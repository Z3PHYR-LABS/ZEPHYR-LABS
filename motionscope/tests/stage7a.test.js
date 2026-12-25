/**
 * Deterministic falsification tests for HD-2026-12-25-06 Stage 7A (MotionScope):
 * - SYS-057 (P2): MV3 CSP connect-src 'none', hidden-gap overlap merge (no double counting),
 *                 remove task.duration || 50 fabrication, LoAF UI script details,
 *                 slider keydown preventDefault, Node engine >=22.12.0.
 * - SYS-064 (P3): Replace non-portable 'python' demo script with portable Node HTTP server.
 * - AUD-PR39-R2-001: round() overflow guard for extreme finite overhead values (>=1.8e305).
 * - AUD-PR39-R2-002: capture-time MAX_MS clamps on loaf/longtask/event-timing durations.
 * - AUD-PR39-R2-003: saveReport uses nullish coalescing (??) for quotaBytes/maxChunkBytes.
 * - AUD-PR39-R2-004: recoverInterruptedSession caps corrupted journal.totalChunks at MAX_CHUNKS_PER_SESSION.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import http from 'node:http';

import { segmentVisibleIntervals, correlateLongTasks } from '../extension/metrics.js';
import { round, calculateOverheadMetrics } from '../extension/compare.js';
import { saveReport, recoverInterruptedSession, MAX_CHUNKS_PER_SESSION, JOURNAL_KEY } from '../extension/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MS_ROOT = path.resolve(__dirname, '..');
const EXT_DIR = path.join(MS_ROOT, 'extension');

function makeMemEngine() {
  const data = {};
  return {
    _data: data,
    async get(keys) {
      if (keys == null) return { ...data };
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in data) out[k] = data[k];
      return out;
    },
    async set(obj) { Object.assign(data, obj); },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) delete data[k];
    },
    async getBytesInUse() {
      return new TextEncoder().encode(JSON.stringify(data)).length;
    }
  };
}

test('SYS-057: manifest.json declares explicit extension_pages CSP with connect-src none', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  const csp = manifest.content_security_policy?.extension_pages || '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /connect-src 'none'/);
});

test('SYS-057: segmentVisibility merges overlapping hidden gaps instead of double-counting', () => {
  const report = {
    durationMs: 10000,
    frames: [
      { time: 1000, dt: 16.7 },
      { time: 1016.7, dt: 16.7 },
      { time: 5000, dt: 16.7 },
      { time: 5016.7, dt: 16.7 }
    ],
    events: [
      { kind: 'visibility', time: 1000, state: 'hidden' },
      { kind: 'visibility', time: 3000, state: 'visible' },
      { kind: 'visibility', time: 2500, state: 'visible' }
    ]
  };
  const seg = segmentVisibleIntervals(report);
  // Visibility gap [1000, 2500] overlaps frame pause [1016.7, 5000]; exact merged union is [1000, 5000] = 4000ms (neither 1500ms nor 5483ms double-counted)
  assert.equal(seg.hiddenGaps.length, 1, 'Overlapping hidden gaps must merge into a single interval');
  assert.ok(seg.hiddenDurationMs >= 3950 && seg.hiddenDurationMs <= 4050, `Expected merged union ~4000ms, got ${seg.hiddenDurationMs}`);
});

test('SYS-057: correlateLongTasks does not fabricate 50ms overlap when task.duration is 0', () => {
  const frames = [{ time: 1000, dt: 60 }];
  const events = [
    { kind: 'longtask', time: 970, duration: 0 },
    { kind: 'loaf', time: 975, duration: 0 }
  ];
  const correlated = correlateLongTasks(frames, events, { threshold: 25 });
  assert.equal(correlated.length, 0, '0ms task must not fabricate a 50ms duration overlap');
});

test('SYS-057: report.js renders LoAF script attribution details and prevents slider keydown double-step', () => {
  const reportSrc = fs.readFileSync(path.join(EXT_DIR, 'report.js'), 'utf8');
  assert.match(reportSrc, /e\.scripts/, 'report.js must display LoAF script attribution details');
  const keydownBlock = reportSrc.slice(reportSrc.indexOf("$('compareCursor').onkeydown"));
  const body = keydownBlock.slice(0, keydownBlock.indexOf('};'));
  assert.match(body, /e\.preventDefault\s*\(\s*\)/, 'compareCursor keydown handler must call e.preventDefault()');
});

test('SYS-057 & SYS-064: package.json specifies Node >=22.12.0 and portable non-python demo script', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(MS_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.engines?.node, '>=22.12.0');
  assert.ok(pkg.scripts?.demo && !/\bpython3?\b/i.test(pkg.scripts.demo), `Demo script must not depend on python: ${pkg.scripts?.demo}`);
  assert.match(pkg.scripts.demo, /\bnode\b/);

  // Smoke-test the demo server boots cleanly on an ephemeral port and serves report.html
  const child = spawn(process.execPath, [path.join(MS_ROOT, 'demo-server.mjs')], {
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('demo-server startup timeout')), 5000);
      let out = '';
      child.stdout.on('data', chunk => {
        out += chunk.toString('utf8');
        const m = out.match(/127\.0\.0\.1:(\d+)/);
        if (m) {
          clearTimeout(timer);
          resolve(Number(m[1]));
        }
      });
      child.once('exit', code => {
        clearTimeout(timer);
        reject(new Error(`demo-server exited prematurely with code ${code}`));
      });
    });
    const res = await fetch(`http://127.0.0.1:${port}/report.html`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /MotionScope/);
    // Path traversal blocked (use node:http so literal /../ is sent without fetch URL normalization)
    const travStatus = await new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/%2e%2e/package.json' }, r => {
        r.resume();
        resolve(r.statusCode);
      });
      req.on('error', reject);
    });
    assert.equal(travStatus, 403);
  } finally {
    child.kill('SIGTERM');
  }
});

test('AUD-PR39-R2-001: compare.js round() and calculateOverheadMetrics guard extreme finite values', () => {
  assert.ok(Number.isFinite(round(1e307, 3)), 'round(1e307, 3) must remain finite');
  const res = calculateOverheadMetrics({ instrumentationMs: 1e307, sampleCount: 1 }, 1000);
  assert.ok(Number.isFinite(res.totalInstrumentationMs));
  assert.ok(Number.isFinite(res.avgFrameOverheadMs));
});

test('AUD-PR39-R2-002: collector.js clamps raw loaf/longtask/event-timing durations to MAX_MS at capture time', () => {
  const src = fs.readFileSync(path.join(EXT_DIR, 'collector.js'), 'utf8');
  assert.match(src, /const duration\s*=\s*Math\.min\(MAX_MS,\s*Math\.max\(0,\s*round\(entry\.duration\)\)\)/);
  assert.match(src, /observe\('longtask',[\s\S]*Math\.min\(MAX_MS,\s*Math\.max\(0,\s*round\(e\.duration\)\)\)/);
  assert.match(src, /observe\('event',[\s\S]*Math\.min\(MAX_MS,\s*Math\.max\(0,\s*round\(e\.duration\)\)\)/);
});

test('AUD-PR39-R2-003: saveReport uses nullish coalescing so quotaBytes:0 / maxChunkBytes:0 do not silently default', async () => {
  const engine = makeMemEngine();
  const report = { schemaVersion: 1, durationMs: 1000, frames: [{ time: 16.7, dt: 16.7 }], events: [], animations: [] };
  await assert.rejects(() => saveReport(report, { engine, quotaBytes: 0 }), /quota|positive|invalid/i);
  await assert.rejects(() => saveReport(report, { engine, maxChunkBytes: 0 }), /chunk|positive|invalid/i);
});

test('AUD-PR39-R2-004: recoverInterruptedSession clears corrupted journal with totalChunks > MAX_CHUNKS_PER_SESSION', async () => {
  const engine = makeMemEngine();
  await engine.set({
    [JOURNAL_KEY]: { status: 'writing', sessionId: 'corrupt-1', totalChunks: (MAX_CHUNKS_PER_SESSION || 100) + 1000000 }
  });
  const res = await recoverInterruptedSession(engine);
  assert.equal(res.action, 'cleared_invalid');
  assert.equal((await engine.get(JOURNAL_KEY))[JOURNAL_KEY], undefined);
});

import { validate as validateSchema, migrate as migrateSchema } from '../extension/schema.js';
import { createRequire } from 'node:module';
const requireCjs = createRequire(import.meta.url);
const SchemaCjs = requireCjs('../schema.cjs');
import { loadReport, pruneOldSessions, MANIFEST_PREFIX } from '../extension/storage.js';

test('ARB-PR40-002 / AUD-PR40-004: demo-server blocks null bytes, POST, directories, symlinks, and emits CSP header', async () => {
  const linkPath = path.join(EXT_DIR, '__tmp_r2_escape_link');
  const dirPath = path.join(EXT_DIR, '__tmp_r3_dir');
  try {
    fs.symlinkSync(path.join(MS_ROOT, 'package.json'), linkPath);
    fs.mkdirSync(dirPath, { recursive: true });
    const child = spawn(process.execPath, [path.join(MS_ROOT, 'demo-server.mjs')], {
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    try {
      const port = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('demo-server startup timeout')), 5000);
        let out = '';
        child.stdout.on('data', chunk => {
          out += chunk.toString('utf8');
          const m = out.match(/127\.0\.0\.1:(\d+)/);
          if (m) { clearTimeout(timer); resolve(Number(m[1])); }
        });
        child.once('exit', code => { clearTimeout(timer); reject(new Error(`exit ${code}`)); });
      });
      const okRes = await fetch(`http://127.0.0.1:${port}/report.html`);
      assert.equal(okRes.status, 200);
      assert.match(okRes.headers.get('content-security-policy') || '', /connect-src 'none'/);

      const postRes = await fetch(`http://127.0.0.1:${port}/report.html`, { method: 'POST' });
      assert.equal(postRes.status, 405);

      const nullStatus = await new Promise((resolve, reject) => {
        const req = http.get({ host: '127.0.0.1', port, path: '/report.html%00.js' }, r => { r.resume(); resolve(r.statusCode); });
        req.on('error', reject);
      });
      assert.equal(nullStatus, 400);

      const dirRes = await fetch(`http://127.0.0.1:${port}/__tmp_r3_dir/`);
      assert.equal(dirRes.status, 403);

      const symRes = await fetch(`http://127.0.0.1:${port}/__tmp_r2_escape_link`);
      assert.equal(symRes.status, 403);
    } finally {
      child.kill('SIGTERM');
    }
  } finally {
    if (fs.existsSync(linkPath)) fs.unlinkSync(linkPath);
    if (fs.existsSync(dirPath)) fs.rmdirSync(dirPath);
  }
});

test('AUD-PR40-002: inactivity-gap spans [prev.time, f.time - f.dt] so active frame duration is not double-counted', () => {
  const report = {
    durationMs: 5000,
    frames: [
      { time: 1000, dt: 20 },
      { time: 3000, dt: 20 }
    ],
    events: []
  };
  const seg = segmentVisibleIntervals(report);
  assert.equal(seg.hiddenGaps.length, 1);
  assert.equal(seg.hiddenGaps[0].start, 1000);
  assert.equal(seg.hiddenGaps[0].end, 2980);
  assert.equal(seg.hiddenDurationMs, 1980);
});

test('AUD-PR40-003: schema validate() rejects non-string/non-object and array entries in loaf e.scripts', () => {
  for (const badEntry of [null, []]) {
    const bad = {
      schemaVersion: 1,
      durationMs: 1000,
      frames: [{ time: 16.7, dt: 16.7 }],
      events: [{ kind: 'loaf', time: 10, duration: 60, scripts: [badEntry] }],
      animations: []
    };
    assert.throws(() => validateSchema(bad), /script/i);
  }
});

test('AUD-PR40-005: recoverInterruptedSession rejects non-string sessionId and loadReport/pruneOldSessions enforce MAX_CHUNKS_PER_SESSION', async () => {
  const engine = makeMemEngine();
  await engine.set({ [JOURNAL_KEY]: { status: 'writing', sessionId: 12345, totalChunks: 1 } });
  assert.equal((await recoverInterruptedSession(engine)).action, 'cleared_invalid');

  await engine.set({
    [`${MANIFEST_PREFIX}oversize`]: { sessionId: 'oversize', totalChunks: MAX_CHUNKS_PER_SESSION + 500000, recordedAt: 1 }
  });
  await assert.rejects(() => loadReport('oversize', { engine }), /totalChunks|limit|invalid|max/i);

  // pruneOldSessions must cap chunk key generation without hanging
  const pruneRes = await pruneOldSessions(engine, 1);
  assert.equal(pruneRes.prunedCount, 1);
});

test('AUD-PR40-R3-P2-004: migrate() does not coerce array entries in loaf e.scripts into empty objects', () => {
  const input = {
    schemaVersion: 1,
    durationMs: 1000,
    frames: [{ time: 16.7, dt: 16.7 }],
    events: [{ kind: 'loaf', time: 10, duration: 60, scripts: [['bad-array'], { invoker: 'fn', duration: 25 }] }],
    animations: []
  };
  const mEsm = migrateSchema(input);
  assert.equal(mEsm.events[0].scripts[0], 'script', 'ESM migrate() must treat array script entry as non-object fallback');
  assert.deepEqual(mEsm.events[0].scripts[1], { invoker: 'fn', duration: 25 });

  const mCjs = SchemaCjs.migrate(input);
  assert.equal(mCjs.events[0].scripts[0], 'script', 'CJS migrate() must treat array script entry as non-object fallback');
  assert.deepEqual(mCjs.events[0].scripts[1], { invoker: 'fn', duration: 25 });
});

