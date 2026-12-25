import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { calculateOverheadMetrics, formatOverheadFinding } from '../extension/compare.js';
import { validate, migrate, defaults, MAX_MS } from '../extension/schema.js';
import {
  createMemoryStorage,
  saveReport,
  loadLatestReport,
  LEGACY_REPORT_KEY,
  MANIFEST_PREFIX,
  CHUNK_PREFIX
} from '../extension/storage.js';
import { MotionScopeRecorder } from '../extension/recorder.js';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COLLECTOR_PATH = path.resolve(__dirname, '../extension/collector.js');

function runCollectorInVm({ tickDurationsMs = [1.5, 2.5, 0.5], frameGapMs = 16.67, stopAfterMs = null } = {}) {
  let nowMs = 1000;
  let rafId = 1;
  let rafCallback = null;
  let timeoutCallback = null;
  const scheduledTimeouts = [];

  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    RegExp,
    JSON,
    Infinity,
    NaN,
    performance: {
      now: () => nowMs
    },
    PerformanceObserver: Object.assign(
      class {
        observe() {}
        takeRecords() { return []; }
        disconnect() {}
      },
      { supportedEntryTypes: ['long-animation-frame', 'longtask', 'layout-shift', 'event'] }
    ),
    document: {
      hidden: false,
      visibilityState: 'visible',
      timeline: {},
      addEventListener() {},
      removeEventListener() {},
      getAnimations: () => {
        // Simulate real collector work duration when sampleAnimations runs
        return [];
      }
    },
    window: null,
    location: { origin: 'https://example.com' },
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    scrollX: 0,
    scrollY: 0,
    matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }),
    visualViewport: { width: 1440, height: 900, scale: 1, addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: fn => {
      rafCallback = fn;
      return rafId++;
    },
    cancelAnimationFrame: () => { rafCallback = null; },
    setTimeout: (fn, ms) => {
      timeoutCallback = fn;
      scheduledTimeouts.push({ fn, ms });
      return scheduledTimeouts.length;
    },
    clearTimeout: () => {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const code = fs.readFileSync(COLLECTOR_PATH, 'utf8');
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'collector.js' });

  const started = sandbox.__motionScope.start();
  assert.equal(started.ok, true);

  let sampleIdx = 0;
  const origGetAnimations = sandbox.document.getAnimations;
  sandbox.document.getAnimations = () => {
    const work = tickDurationsMs[sampleIdx] ?? 0;
    sampleIdx++;
    nowMs += work;
    return origGetAnimations();
  };

  for (let i = 0; i < tickDurationsMs.length; i++) {
    nowMs += frameGapMs;
    const cb = rafCallback;
    rafCallback = null;
    if (cb) cb(nowMs);
  }

  if (stopAfterMs !== null) {
    nowMs = 1000 + stopAfterMs;
    assert.ok(timeoutCallback, 'Collector must arm MAX_MS auto-stop timeout');
    timeoutCallback();
    return sandbox.__motionScope.stop().report;
  }

  return sandbox.__motionScope.stop().report;
}

function createLargeValidReport(targetMinBytes = 5_100_000) {
  const frames = [];
  let t = 0;
  for (let i = 0; i < 18000; i++) {
    t += 6.6;
    frames.push({ time: Math.round(t * 100) / 100, dt: 6.6 });
  }
  const padScriptUrl = 'https://example.com/static/assets/bundle-segment-' + 'x'.repeat(280) + '.js';
  const events = [];
  // Size up with valid LoAF events until serialized report >= targetMinBytes (and < MAX_JSON_BYTES 8 MB)
  let baseReport = {
    ...defaults(),
    page: 'https://example.com/heavy-app',
    durationMs: Math.round(t * 100) / 100,
    frames,
    events,
    support: { loaf: true, longtask: true, 'layout-shift': true },
    endReason: 'user'
  };
  let size = Buffer.byteLength(JSON.stringify(baseReport), 'utf8');
  let i = 0;
  while (size < targetMinBytes && events.length < 3000) {
    const ev = {
      kind: 'loaf',
      time: i * 10,
      duration: 55,
      blockingDuration: 5,
      scripts: [
        {
          invoker: 'https://example.com/app.js',
          invokerType: 'classic-script',
          sourceURL: padScriptUrl,
          sourceFunctionName: 'renderFrame_' + i,
          duration: 20,
          executionStart: i * 10 + 1,
          forcedStyleAndLayoutDuration: 3.5,
          pauseDuration: 0
        },
        {
          invoker: 'https://example.com/app2.js',
          invokerType: 'event-listener',
          sourceURL: padScriptUrl,
          sourceFunctionName: 'updateLayout_' + i,
          duration: 15,
          executionStart: i * 10 + 21,
          forcedStyleAndLayoutDuration: 2.1,
          pauseDuration: 0.5
        },
        {
          invoker: 'https://example.com/app3.js',
          invokerType: 'user-callback',
          sourceURL: padScriptUrl,
          sourceFunctionName: 'commitEffects_' + i,
          duration: 10,
          executionStart: i * 10 + 36,
          forcedStyleAndLayoutDuration: 1.0,
          pauseDuration: 0
        },
        {
          invoker: 'https://example.com/app4.js',
          invokerType: 'user-callback',
          sourceURL: padScriptUrl,
          sourceFunctionName: 'paintLayer_' + i,
          duration: 8,
          executionStart: i * 10 + 46,
          forcedStyleAndLayoutDuration: 0.5,
          pauseDuration: 0
        }
      ]
    };
    events.push(ev);
    size += Buffer.byteLength(JSON.stringify(ev), 'utf8') + 1;
    i++;
  }
  const finalSize = Buffer.byteLength(JSON.stringify(baseReport), 'utf8');
  assert.ok(finalSize >= targetMinBytes && finalSize < 7_800_000, `Expected report size in [${targetMinBytes}, 7.8MB), got ${finalSize}`);
  return baseReport;
}

function createQuotaStorage(maxBytes = 10_000_000) {
  const inner = createMemoryStorage();
  let peakBytes = 0;
  const enc = new TextEncoder();

  const byteSize = (k, v) => enc.encode(k).length + enc.encode(JSON.stringify(v)).length;

  return {
    get: keys => inner.get(keys),
    remove: keys => inner.remove(keys),
    clear: () => inner.clear(),
    getBytesInUse: keys => inner.getBytesInUse(keys),
    _dump: () => inner._dump(),
    getPeakBytes: () => peakBytes,
    async set(items) {
      const current = await inner.get(null);
      const projected = { ...current };
      for (const [k, v] of Object.entries(items)) {
        projected[k] = v;
      }
      let total = 0;
      for (const [k, v] of Object.entries(projected)) {
        total += byteSize(k, v);
      }
      if (total > maxBytes) {
        throw new Error(`QUOTA_BYTES quota exceeded: ${total} > ${maxBytes}`);
      }
      await inner.set(items);
      if (total > peakBytes) peakBytes = total;
    }
  };
}

test('SYS-036 falsification: missing or zero-sample overhead reports explicit unmeasured (never 0ms / negligible)', () => {
  for (const input of [undefined, null, {}, { instrumentationMs: 0, sampleCount: 0 }, { instrumentationMs: 5, sampleCount: 0 }]) {
    const res = calculateOverheadMetrics(input, 5000);
    assert.equal(res.status, 'unmeasured', `Expected status 'unmeasured' for ${JSON.stringify(input)}, got '${res.status}'`);
    assert.equal(res.measured, false);
    assert.equal(res.avgFrameOverheadMs, null);
    assert.equal(res.withinBudget, null);

    const copy = formatOverheadFinding(res);
    assert.match(copy, /unmeasured/i, `Unmeasured copy must say 'unmeasured': ${copy}`);
    assert.doesNotMatch(copy, /Well within the <0\.2ms budget/i, `Unmeasured copy must NOT claim <0.2ms pass: ${copy}`);
    assert.doesNotMatch(copy, /0\.000\s*ms\/frame/i, `Unmeasured copy must NOT fabricate 0.000 ms/frame: ${copy}`);
  }
});

test('SYS-036 falsification: 5ms/frame overhead does NOT claim Well within <0.2ms budget and flags elevated overhead', () => {
  // Even when total duration is long (10000ms) so overheadPercent is only 0.5%, 5ms/frame exceeds 0.2ms/frame!
  const res = calculateOverheadMetrics({ instrumentationMs: 50, sampleCount: 10 }, 10000);
  assert.equal(res.measured, true);
  assert.equal(res.avgFrameOverheadMs, 5);
  assert.equal(res.withinBudget, false);
  assert.notEqual(res.status, 'negligible');

  const copy = formatOverheadFinding(res);
  assert.doesNotMatch(copy, /Well within the <0\.2ms budget/i, `Elevated overhead must NOT print pass claim: ${copy}`);
  assert.match(copy, /exceed|elevated/i, `Elevated overhead must warn honestly: ${copy}`);
  assert.match(copy, /5\.000\s*ms\/frame/i);

  // Within-budget telemetry still reports cleanly
  const okRes = calculateOverheadMetrics({ instrumentationMs: 1.5, p95FrameOverheadMs: 0.04, maxFrameOverheadMs: 0.08, sampleCount: 60 }, 1000);
  assert.equal(okRes.status, 'negligible');
  assert.equal(okRes.withinBudget, true);
  assert.equal(okRes.p95FrameOverheadMs, 0.04);
  assert.equal(okRes.maxFrameOverheadMs, 0.08);
});

test('SYS-036 falsification: live collector.js emits real finite mean/p95/max overhead telemetry', () => {
  // Space frames >= 120ms apart so sampleAnimations() runs on each tick simulating measurable collector work
  const report = runCollectorInVm({
    tickDurationsMs: [1.5, 3.0, 0.5, 2.0, 1.0],
    frameGapMs: 120
  });

  assert.ok(report.overhead && typeof report.overhead === 'object', 'collector.js must emit report.overhead');
  assert.equal(report.overhead.sampleCount, 5, `Expected 5 overhead samples, got ${report.overhead.sampleCount}`);
  assert.ok(Number.isFinite(report.overhead.instrumentationMs) && report.overhead.instrumentationMs >= 7.5,
    `Expected real instrumentationMs >= 7.5, got ${report.overhead.instrumentationMs}`);
  assert.ok(Number.isFinite(report.overhead.avgFrameOverheadMs) && report.overhead.avgFrameOverheadMs >= 1.5,
    `Expected real avgFrameOverheadMs >= 1.5, got ${report.overhead.avgFrameOverheadMs}`);
  assert.ok(Number.isFinite(report.overhead.p95FrameOverheadMs) && report.overhead.p95FrameOverheadMs >= 2.5,
    `Expected real p95FrameOverheadMs >= 2.5, got ${report.overhead.p95FrameOverheadMs}`);
  assert.ok(Number.isFinite(report.overhead.maxFrameOverheadMs) && report.overhead.maxFrameOverheadMs >= 3.0,
    `Expected real maxFrameOverheadMs >= 3.0, got ${report.overhead.maxFrameOverheadMs}`);

  // Must validate cleanly against schema
  assert.doesNotThrow(() => validate(report));
  const migrated = migrate(report);
  assert.equal(migrated.overhead.p95FrameOverheadMs, report.overhead.p95FrameOverheadMs);
  assert.equal(migrated.overhead.maxFrameOverheadMs, report.overhead.maxFrameOverheadMs);
});

test('SYS-037 falsification: 5.1MB report saves cleanly under 10MB quota without double-storage or post-write pruning failure', async () => {
  const quotaStorage = createQuotaStorage(10_000_000);
  const report1 = createLargeValidReport(5_050_000);
  const report2 = createLargeValidReport(5_150_000);

  // First 5.05MB report MUST NOT double-store (old code wrote 10.1MB and threw QUOTA_BYTES immediately!)
  const save1 = await saveReport(report1, {
    engine: quotaStorage,
    quotaBytes: 10_000_000,
    sessionId: 'large_s1'
  });
  assert.equal(save1.ok, true);
  const dump1 = quotaStorage._dump();
  assert.equal(dump1[LEGACY_REPORT_KEY], undefined, 'saveReport must NOT write a duplicate latestReport copy');

  // Second 5.15MB report MUST prune large_s1 BEFORE writing new chunks so peak bytes stay <= 10MB!
  const save2 = await saveReport({ ...report2, recordedAt: '2026-12-25T13:00:00Z' }, {
    engine: quotaStorage,
    quotaBytes: 10_000_000,
    sessionId: 'large_s2'
  });
  assert.equal(save2.ok, true);
  assert.ok(quotaStorage.getPeakBytes() <= 10_000_000, `Peak storage exceeded 10MB: ${quotaStorage.getPeakBytes()}`);

  const dump2 = quotaStorage._dump();
  assert.equal(dump2[LEGACY_REPORT_KEY], undefined, 'saveReport must NOT leave a duplicate latestReport copy');
  assert.equal(dump2[`${MANIFEST_PREFIX}large_s1`], undefined, 'Old session large_s1 must be pruned before writing large_s2');
  assert.ok(dump2[`${MANIFEST_PREFIX}large_s2`], 'New session large_s2 manifest must exist');
  assert.ok(dump2[`${CHUNK_PREFIX}large_s2:0`], 'New session chunks must exist');

  const loaded = await loadLatestReport({ engine: quotaStorage });
  assert.equal(loaded.frames.length, report2.frames.length);
  assert.equal(loaded.events.length, report2.events.length);
});

test('SYS-037 falsification: migrate() preserves full LoAF timing/attribution fields and redacts data:/blob: URLs', () => {
  const report = {
    ...defaults(),
    durationMs: 1000,
    events: [
      {
        kind: 'loaf',
        time: 250,
        duration: 85.35,
        blockingDuration: 35.12,
        renderStart: 300.22,
        styleAndLayoutStart: 320.11,
        firstUIEventTimestamp: 245.5,
        scripts: [
          {
            invoker: 'data:text/javascript;base64,U0VDUkVUX1BBWUxPQUQ=',
            invokerType: 'classic-script',
            sourceURL: 'data:text/javascript;base64,U0VDUkVUX1NPVVJDRQ==',
            sourceFunctionName: 'inlineEval',
            sourceCharPosition: 42,
            duration: 45.68,
            executionStart: 255.12,
            forcedStyleAndLayoutDuration: 12.34,
            pauseDuration: 4.5
          },
          {
            invoker: 'blob:https://example.com/11112222-3333-4444-5555-666677778888',
            invokerType: 'event-listener',
            sourceURL: 'blob:https://example.com/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
            sourceFunctionName: 'handleBlob',
            duration: 20,
            executionStart: 270.0,
            forcedStyleAndLayoutDuration: 6.75,
            pauseDuration: 0
          },
          'data:text/javascript;base64,U1RSSU5HX1BJSQ==',
          'blob:https://example.com/string-uuid-9999'
        ]
      }
    ]
  };

  const migrated = migrate(report);
  const loaf = migrated.events[0];
  assert.equal(loaf.blockingDuration, 35.12);
  assert.equal(loaf.renderStart, 300.22);
  assert.equal(loaf.styleAndLayoutStart, 320.11);
  assert.equal(loaf.firstUIEventTimestamp, 245.5);

  const s0 = loaf.scripts[0];
  assert.equal(s0.invoker, 'inline-script');
  assert.equal(s0.sourceURL, 'inline-script');
  assert.equal(s0.sourceCharPosition, 42);
  assert.equal(s0.executionStart, 255.12);
  assert.equal(s0.forcedStyleAndLayoutDuration, 12.34);
  assert.equal(s0.pauseDuration, 4.5);

  const s1 = loaf.scripts[1];
  assert.equal(s1.invoker, 'inline-script');
  assert.equal(s1.sourceURL, 'inline-script');
  assert.equal(s1.forcedStyleAndLayoutDuration, 6.75);

  assert.equal(loaf.scripts[2], 'inline-script');
  assert.equal(loaf.scripts[3], 'inline-script');

  const serialized = JSON.stringify(migrated);
  assert.ok(!serialized.includes('U0VDUkVUX1NPVVJDRQ'));
  assert.ok(!serialized.includes('U0VDUkVUX1BBWUxPQUQ'));
  assert.ok(!serialized.includes('U1RSSU5HX1BJSQ'));
  assert.ok(!serialized.includes('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'));
  assert.ok(!serialized.includes('string-uuid-9999'));

  // validate() directly rejects unredacted data:/blob: URLs if migrate() is bypassed
  assert.throws(() => validate(report), /sourceURL|invoker|data:|blob:/i);
});

test('SYS-037 falsification: time-limit captures >= 120000ms clamp cleanly so validate() succeeds', () => {
  // 1. Live collector.js stopping slightly late at 120045ms
  const collectorReport = runCollectorInVm({
    tickDurationsMs: [0.2, 0.2],
    frameGapMs: 500,
    stopAfterMs: 120045.5
  });
  assert.equal(collectorReport.endReason, 'time-limit');
  assert.equal(collectorReport.durationMs, MAX_MS);
  assert.equal(collectorReport.truncated, true);
  assert.doesNotThrow(() => validate(collectorReport));

  // 2. MotionScopeRecorder stopping slightly late at 120050ms
  let perfNow = 500;
  let timeoutFn = null;
  const mockWin = {
    location: { origin: 'https://example.com' },
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  try {
    globalThis.setTimeout = fn => { timeoutFn = fn; return 1; };
    globalThis.clearTimeout = () => {};
    const recorder = new MotionScopeRecorder({
      env: {
        window: mockWin,
        document: { hidden: false, getAnimations: () => [], addEventListener: () => {}, removeEventListener: () => {} },
        performance: { now: () => perfNow },
        PerformanceObserver: class { observe() {} takeRecords() { return []; } disconnect() {} }
      }
    });
    recorder.start();
    perfNow = 500 + 120050.8;
    timeoutFn();
    const recReport = recorder.getReport();
    assert.equal(recReport.endReason, 'time-limit');
    assert.equal(recReport.durationMs, MAX_MS);
    assert.doesNotThrow(() => validate(recReport));
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }

  // 3. migrate() clamps over-limit durationMs cleanly
  const migrated = migrate({ ...defaults(), durationMs: 120042.5, endReason: 'time-limit' });
  assert.equal(migrated.durationMs, MAX_MS);
  assert.doesNotThrow(() => validate(migrated));

  // 4. validate() still rejects un-clamped > MAX_MS durations
  assert.throws(() => validate({ ...defaults(), durationMs: 120000.1 }), /durationMs/i);
});

test('SYS-037 falsification: installed.test.cjs supports Windows UTF-16LE path hash and live CDP extension ID discovery', async () => {
  const installed = require('./installed.test.cjs');
  assert.equal(typeof installed.computeUnpackedExtensionId, 'function', 'computeUnpackedExtensionId must be exported');
  assert.equal(typeof installed.discoverExtensionId, 'function', 'discoverExtensionId must be exported');

  // Windows path MUST hash UTF-16LE bytes, NOT UTF-8 bytes
  const winPath = 'C:\\Users\\runner\\motionscope\\extension';
  const expectedWinHex = crypto.createHash('sha256').update(Buffer.from(winPath, 'utf16le')).digest('hex').slice(0, 32);
  const expectedWinId = [...expectedWinHex].map(ch => String.fromCharCode(97 + parseInt(ch, 16))).join('');
  const wrongUtf8Hex = crypto.createHash('sha256').update(Buffer.from(winPath, 'utf8')).digest('hex').slice(0, 32);
  const wrongUtf8Id = [...wrongUtf8Hex].map(ch => String.fromCharCode(97 + parseInt(ch, 16))).join('');
  assert.notEqual(expectedWinId, wrongUtf8Id);
  assert.equal(installed.computeUnpackedExtensionId(winPath, 'win32'), expectedWinId);

  // POSIX path hashes UTF-8 bytes
  const posixPath = fs.realpathSync.native(path.resolve(__dirname, '../extension'));
  const expectedPosixHex = crypto.createHash('sha256').update(Buffer.from(posixPath, 'utf8')).digest('hex').slice(0, 32);
  const expectedPosixId = [...expectedPosixHex].map(ch => String.fromCharCode(97 + parseInt(ch, 16))).join('');
  assert.equal(installed.computeUnpackedExtensionId(posixPath, 'linux'), expectedPosixId);

  // Live CDP target discovery prefers actual Chromium service_worker/page target ID over computed path hash
  const liveId = 'abcdefghijklmnopabcdefghijklmnop';
  const mockCdp = {
    async send(method) {
      if (method === 'Target.getTargets') {
        return {
          targetInfos: [
            { type: 'page', url: 'https://example.com/' },
            { type: 'service_worker', url: `chrome-extension://${liveId}/sw.js` }
          ]
        };
      }
      return {};
    }
  };
  const discovered = await installed.discoverExtensionId(mockCdp, winPath, { platform: 'win32' });
  assert.equal(discovered, liveId, 'discoverExtensionId must prefer live Chromium extension target ID');

  // Falls back cleanly to UTF-16LE hash when no extension target is live
  const emptyCdp = {
    async send() { return { targetInfos: [{ type: 'page', url: 'https://example.com/' }] }; }
  };
  const fallback = await installed.discoverExtensionId(emptyCdp, winPath, { platform: 'win32' });
  assert.equal(fallback, expectedWinId);
});
