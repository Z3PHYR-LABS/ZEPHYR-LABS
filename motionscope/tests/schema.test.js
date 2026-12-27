import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionScopeSchema, validate, migrate, defaults, safeClone, chunkReport, assembleReport } from '../extension/schema.js';
import { summarize } from '../extension/metrics.js';

test('schema migration from unversioned/schema 0 to schema 1', () => {
  const legacy0 = {
    page: 'https://example.com/app',
    durationMs: 5000,
    frames: [
      { time: 0, dt: 16.6 },
      { time: 16.6, dt: 16.7 },
      { time: 33.3, dt: 16.7 }
    ],
    events: [
      { kind: 'record-start', time: 0 },
      { kind: 'scroll', time: 100, x: 0, y: 150 },
      { kind: 'longtask', time: 500, duration: 85 }
    ]
  };

  const migrated = migrate(legacy0);
  assert.equal(migrated.schemaVersion, 1);
  assert.equal(migrated.page, 'https://example.com/app');
  assert.equal(migrated.durationMs, 5000);
  assert.equal(migrated.frames.length, 3);
  assert.equal(migrated.events.length, 3);
  assert.ok(migrated.viewport && migrated.viewport.width > 0);

  const validated = validate(migrated);
  assert.equal(validated.schemaVersion, 1);

  const blank = migrate({});
  assert.equal(blank.schemaVersion, 1);
  assert.equal(blank.page, 'local file');
  assert.doesNotThrow(() => validate(blank));
});

test('rejection of unsupported or negative schema versions', () => {
  const def = defaults();
  for (const badSchema of [2, 3, -1, 1.5, '1', null, NaN, Infinity]) {
    assert.throws(() => validate({ ...def, schemaVersion: badSchema }), /schemaVersion|Unsupported/i);
  }
  assert.throws(() => migrate({ ...def, schemaVersion: 2 }), /schemaVersion|unsupported/i);
  assert.throws(() => migrate({ ...def, schemaVersion: -1 }), /negative|schema/i);
});

test('duration bounds validation', () => {
  const def = defaults();
  for (const badDur of [-1, -0.01, 120000.1, 200000, NaN, Infinity, -Infinity, '5000', null]) {
    assert.throws(() => validate({ ...def, durationMs: badDur }), /durationMs/i);
  }
});

test('URL protocol sanitization and XSS rejection', () => {
  const def = defaults();
  for (const evilUrl of [
    'javascript:alert(1)',
    'JAVASCRIPT:fetch("https://evil.com")',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '<script>alert("xss")</script>',
    'https://example.com/search?q=<script>alert(1)</script>',
    'file:///etc/passwd',
    '',
    'a'.repeat(513)
  ]) {
    assert.throws(() => validate({ ...def, page: evilUrl }), /URL|page/i);
  }

  for (const goodUrl of [
    'http://localhost:8080/test',
    'https://example.com/app?q=1#main',
    'chrome-extension://jbpolfjilpojommiddllffpcaakicgkm/report.html',
    'local file'
  ]) {
    assert.doesNotThrow(() => validate({ ...def, page: goodUrl }));
  }
});

test('viewport dimension bounds validation', () => {
  const def = defaults();
  for (const badVp of [
    { width: 0, height: 900, dpr: 1 },
    { width: 15361, height: 900, dpr: 1 },
    { width: 1440, height: 0, dpr: 1 },
    { width: 1440, height: 8641, dpr: 1 },
    { width: 1440, height: 900, dpr: 0.05 },
    { width: 1440, height: 900, dpr: 10.1 },
    { width: NaN, height: 900, dpr: 1 },
    { width: 1440, height: Infinity, dpr: 1 },
    'not an object',
    null
  ]) {
    assert.throws(() => validate({ ...def, viewport: badVp }), /viewport/i);
  }
});

test('oversized payload caps', () => {
  const def = defaults();
  const tooManyFrames = Array.from({ length: 18001 }, (_, i) => ({ time: i * 16.6, dt: 16.6 }));
  assert.throws(() => validate({ ...def, frames: tooManyFrames }), /Frames limit exceeded/i);

  const tooManyEvents = Array.from({ length: 3001 }, (_, i) => ({ kind: 'scroll', time: i }));
  assert.throws(() => validate({ ...def, events: tooManyEvents }), /Events limit exceeded/i);

  const tooManyAnims = Array.from({ length: 1001 }, (_, i) => ({ id: i, name: `anim-${i}`, start: 0 }));
  assert.throws(() => validate({ ...def, animations: tooManyAnims }), /Animations limit exceeded/i);
});

test('monotonic frame timestamp enforcement', () => {
  const def = defaults();
  const nonMonotonic = {
    ...def,
    frames: [
      { time: 0, dt: 16.6 },
      { time: 100, dt: 16.6 },
      { time: 50, dt: 16.6 }
    ]
  };
  assert.throws(() => validate(nonMonotonic), /Non-monotonic frame timestamp/i);

  for (const badFrame of [
    { time: -1, dt: 16.6 },
    { time: 0, dt: -0.1 },
    { time: NaN, dt: 16.6 },
    { time: 0, dt: Infinity },
    null,
    'not a frame'
  ]) {
    assert.throws(() => validate({ ...def, frames: [badFrame] }), /Invalid frame/i);
  }
});

test('event validation and allowlist', () => {
  const def = defaults();
  assert.throws(() => validate({ ...def, events: [{ kind: 'malicious-eval', time: 100 }] }), /Invalid event kind/i);
  assert.throws(() => validate({ ...def, events: [{ kind: 'scroll', time: -5 }] }), /Invalid event time/i);
  assert.throws(() => validate({ ...def, events: [{ kind: 'layout-shift', time: 10, value: -0.01, hadRecentInput: false }] }), /Invalid layout-shift/i);
  assert.throws(() => validate({ ...def, events: [{ kind: 'layout-shift', time: 10, value: 101, hadRecentInput: false }] }), /Invalid layout-shift/i);
  assert.throws(() => validate({ ...def, events: [{ kind: 'longtask', time: 10, duration: -10 }] }), /Invalid longtask duration/i);
  assert.doesNotThrow(() => validate({ ...def, events: [{ kind: 'loaf', time: 50, duration: 65 }] }));
});

test('animation tracking bounds', () => {
  const def = defaults();
  assert.throws(() => validate({ ...def, animations: [{ name: 'fade', start: -1 }] }), /Invalid animation start/i);
  assert.throws(() => validate({ ...def, animations: [{ name: 'fade', start: 100, end: 50 }] }), /Invalid animation end/i);
  assert.throws(() => validate({ ...def, animations: [{ name: 'x'.repeat(101), start: 0 }] }), /Invalid animation name/i);
});

test('prototype pollution defense', () => {
  const evil = {
    schemaVersion: 1,
    page: 'local file',
    durationMs: 1000,
    viewport: { width: 1440, height: 900, dpr: 1 }
  };
  Object.defineProperty(evil, '__proto__', {
    value: { polluted: true },
    enumerable: true,
    configurable: true
  });
  evil.constructor = { polluted: true };

  const cloned = safeClone(evil);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.hasOwn(cloned, '__proto__'), false);
  assert.equal(Object.hasOwn(cloned, 'constructor'), false);

  const migrated = migrate(evil);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.hasOwn(migrated, '__proto__'), false);
});

test('storage chunking and reconstruction round-trip', () => {
  const report = defaults();
  report.durationMs = 60000;
  report.page = 'https://example.com/stress-test';
  report.frames = Array.from({ length: 6000 }, (_, i) => ({ time: Math.round(i * 16.66 * 100) / 100, dt: 16.66 }));
  report.events = Array.from({ length: 1200 }, (_, i) => ({ kind: 'scroll', time: i * 50, x: 0, y: i * 2 }));
  report.animations = Array.from({ length: 50 }, (_, i) => ({ id: i, name: `anim-${i}`, target: 'div', start: i * 100, duration: 500 }));

  const { manifest, chunks } = chunkReport(report);
  assert.ok(chunks.length >= 3);
  assert.equal(manifest.totalFrames, 6000);
  assert.equal(manifest.totalEvents, 1200);
  assert.equal(manifest.totalChunks, chunks.length);

  const reassembled = assembleReport(manifest, chunks);
  assert.equal(reassembled.frames.length, report.frames.length);
  assert.equal(reassembled.events.length, report.events.length);
  assert.equal(reassembled.animations.length, report.animations.length);
  assert.deepEqual(reassembled.frames[100], report.frames[100]);
  assert.deepEqual(reassembled.events[50], report.events[50]);

  const corruptChunks = chunks.slice(0, chunks.length - 1);
  assert.throws(() => assembleReport(manifest, corruptChunks), /Chunk count mismatch/i);
});

test('golden synthetic demo fixture verification', () => {
  const demoReport = {
    schemaVersion: 1,
    synthetic: true,
    page: 'Synthetic demo · not a measured website',
    durationMs: 9668.6,
    recordedAt: '2026-01-01T00:00:00Z',
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames: Array.from({ length: 580 }, (_, i) => ({ time: i * 16.67, dt: 16.67 })),
    events: [
      { kind: 'scroll', time: 1000, y: 440 },
      { kind: 'longtask', time: 2330, duration: 92 },
      { kind: 'layout-shift', time: 2630, value: 0.09, hadRecentInput: false },
      { kind: 'longtask', time: 4810, duration: 73 },
      { kind: 'layout-shift', time: 5010, value: 0.03, hadRecentInput: false },
      { kind: 'event-timing', time: 6900, name: 'click', duration: 64, inputDelay: 22 }
    ],
    animations: [
      { id: 0, name: 'hero-reveal', target: 'h1', start: 100, end: 1750, duration: 1650 },
      { id: 1, name: 'card-enter', target: 'div', start: 1900, end: 2700, duration: 800 },
      { id: 2, name: 'orb-spin', target: 'svg', start: 450, end: null, duration: 5000 }
    ],
    support: { 'layout-shift': true, longtask: true, event: true, animations: true },
    endReason: 'demo'
  };

  assert.doesNotThrow(() => validate(demoReport));
  const migratedDemo = migrate(demoReport);
  assert.equal(migratedDemo.synthetic, true);
  assert.equal(migratedDemo.endReason, 'demo');
});

test('falsification: preserve recorded layout-shift precision during migration and maintain CLS stability', () => {
  const fixture = {
    ...defaults(),
    durationMs: 5000,
    support: { 'layout-shift': true },
    events: Array.from({ length: 3000 }, (_, i) => ({
      kind: 'layout-shift',
      time: i,
      value: 0.000049,
      hadRecentInput: false
    }))
  };

  const rawSummary = summarize(fixture);
  const migrated = migrate(fixture);
  const migratedSummary = summarize(migrated);

  assert.ok(Math.abs(rawSummary.cls - 0.147) < 0.001, `Expected raw CLS ~0.147, got ${rawSummary.cls}`);
  assert.equal(migratedSummary.cls, rawSummary.cls, `Migrated CLS (${migratedSummary.cls}) must match raw CLS (${rawSummary.cls})`);
  assert.equal(migrated.events[0].value, 0.000049, `Event value must preserve 6-decimal precision: expected 0.000049, got ${migrated.events[0].value}`);
});

test('ARB-R7-001 falsification: migrate rejects non-integer, NaN, string, and out-of-range schemaVersion values', () => {
  for (const badVersion of ['2', '1', 0.5, NaN, 'invalid', -1, 2, Infinity, true, {}]) {
    assert.throws(
      () => migrate({ schemaVersion: badVersion }),
      /schema|version/i,
      `ARB-R7-001: ESM migrate must reject invalid schemaVersion ${JSON.stringify(badVersion)}`
    );
  }
  for (const okVersion of [undefined, null, 0, 1]) {
    const res = migrate(okVersion === undefined ? {} : { schemaVersion: okVersion });
    assert.equal(res.schemaVersion, 1, `ARB-R7-001: ESM migrate must accept schemaVersion=${String(okVersion)} and output 1`);
  }
});

