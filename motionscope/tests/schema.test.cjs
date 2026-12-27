'use strict';
const assert = require('node:assert/strict');
const MotionScopeSchema = require('../schema.cjs');

console.log('--- MotionScope Schema & Falsification Tests ---');

// 1. Schema migration from unversioned / schema: 0 to schema: 1
{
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

  assert.equal(typeof MotionScopeSchema.migrate, 'function', 'MotionScopeSchema.migrate must be a function');
  const migrated = MotionScopeSchema.migrate(legacy0);
  assert.equal(migrated.schemaVersion, 1, 'Legacy report must migrate to schemaVersion 1');
  assert.equal(migrated.page, 'https://example.com/app', 'Page URL preserved');
  assert.equal(migrated.durationMs, 5000, 'Duration preserved');
  assert.equal(migrated.frames.length, 3, 'Frames preserved');
  assert.equal(migrated.events.length, 3, 'Events preserved');
  assert.ok(migrated.viewport && migrated.viewport.width > 0, 'Default viewport injected');

  const validated = MotionScopeSchema.validate(migrated);
  assert.equal(validated.schemaVersion, 1, 'Migrated report must pass validation');

  // Blank input migration fallback
  const blankMigrated = MotionScopeSchema.migrate({});
  assert.equal(blankMigrated.schemaVersion, 1, 'Blank input gets schemaVersion 1');
  assert.equal(blankMigrated.page, 'local file', 'Blank input gets safe default page');
  assert.doesNotThrow(() => MotionScopeSchema.validate(blankMigrated), 'Blank migrated must validate');
}

// 2. Rejection of future unsupported schema versions
{
  const def = MotionScopeSchema.defaults();
  for (const badSchema of [2, 3, -1, 1.5, '1', null, NaN, Infinity]) {
    assert.throws(
      () => MotionScopeSchema.validate({ ...def, schemaVersion: badSchema }),
      /schemaVersion|Unsupported/i,
      `Schema version ${badSchema} must be rejected by validate`
    );
  }

  assert.throws(
    () => MotionScopeSchema.migrate({ ...def, schemaVersion: 2 }),
    /schemaVersion|unsupported/i,
    'Future schema 2 must be rejected by migrate'
  );

  assert.throws(
    () => MotionScopeSchema.migrate({ ...def, schemaVersion: -1 }),
    /negative|schema/i,
    'Negative schema must be rejected by migrate'
  );
}

// 3. Top-level duration bounds
{
  const def = MotionScopeSchema.defaults();
  for (const badDur of [-1, -0.01, 120000.1, 200000, NaN, Infinity, -Infinity, '5000', null]) {
    assert.throws(
      () => MotionScopeSchema.validate({ ...def, durationMs: badDur }),
      /durationMs/i,
      `durationMs ${badDur} must be rejected`
    );
  }
}

// 4. Page URL sanitization and XSS rejection
{
  const def = MotionScopeSchema.defaults();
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
    assert.throws(
      () => MotionScopeSchema.validate({ ...def, page: evilUrl }),
      /URL|page/i,
      `Evil page URL '${evilUrl.slice(0, 32)}' must be rejected`
    );
  }

  // Safe valid URLs must be accepted
  for (const goodUrl of [
    'http://localhost:8080/test',
    'https://example.com/app?q=1#main',
    'chrome-extension://jbpolfjilpojommiddllffpcaakicgkm/report.html',
    'local file'
  ]) {
    assert.doesNotThrow(
      () => MotionScopeSchema.validate({ ...def, page: goodUrl }),
      `Safe page URL '${goodUrl}' must be accepted`
    );
  }
}

// 5. Viewport bounds validation
{
  const def = MotionScopeSchema.defaults();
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
    assert.throws(
      () => MotionScopeSchema.validate({ ...def, viewport: badVp }),
      /viewport/i,
      `Viewport ${JSON.stringify(badVp)} must be rejected`
    );
  }
}

// 6. Oversized payload caps (DoS protection)
{
  const def = MotionScopeSchema.defaults();

  // Too many frames (> 18000)
  const tooManyFrames = Array.from({ length: 18001 }, (_, i) => ({ time: i * 16.6, dt: 16.6 }));
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, frames: tooManyFrames }),
    /Frames limit exceeded/i,
    'Frames exceeding 18,000 must be rejected'
  );

  // Too many events (> 3000)
  const tooManyEvents = Array.from({ length: 3001 }, (_, i) => ({ kind: 'scroll', time: i }));
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, events: tooManyEvents }),
    /Events limit exceeded/i,
    'Events exceeding 3,000 must be rejected'
  );

  // Too many animations (> 1000)
  const tooManyAnims = Array.from({ length: 1001 }, (_, i) => ({ id: i, name: `anim-${i}`, start: 0 }));
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, animations: tooManyAnims }),
    /Animations limit exceeded/i,
    'Animations exceeding 1,000 must be rejected'
  );
}

// 7. Defensive frame validation & monotonic timestamps
{
  const def = MotionScopeSchema.defaults();

  // Non-monotonic timestamps (reordered frames)
  const nonMonotonic = {
    ...def,
    frames: [
      { time: 0, dt: 16.6 },
      { time: 100, dt: 16.6 },
      { time: 50, dt: 16.6 }
    ]
  };
  assert.throws(
    () => MotionScopeSchema.validate(nonMonotonic),
    /Non-monotonic frame timestamp/i,
    'Reordered frame timestamps must be rejected'
  );

  // Negative time or dt
  for (const badFrame of [
    { time: -1, dt: 16.6 },
    { time: 0, dt: -0.1 },
    { time: NaN, dt: 16.6 },
    { time: 0, dt: Infinity },
    null,
    'not a frame'
  ]) {
    assert.throws(
      () => MotionScopeSchema.validate({ ...def, frames: [badFrame] }),
      /Invalid frame/i,
      `Bad frame ${JSON.stringify(badFrame)} must be rejected`
    );
  }
}

// 8. Defensive event validation and allowlist
{
  const def = MotionScopeSchema.defaults();

  // Disallowed event kind
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, events: [{ kind: 'malicious-eval', time: 100 }] }),
    /Invalid event kind/i,
    'Disallowed event kind must be rejected'
  );

  // Negative event time
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, events: [{ kind: 'scroll', time: -5 }] }),
    /Invalid event time/i,
    'Negative event time must be rejected'
  );

  // Negative layout shift value
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, events: [{ kind: 'layout-shift', time: 10, value: -0.01, hadRecentInput: false }] }),
    /Invalid layout-shift/i,
    'Negative layout shift value must be rejected'
  );

  // Oversized layout shift value
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, events: [{ kind: 'layout-shift', time: 10, value: 101, hadRecentInput: false }] }),
    /Invalid layout-shift/i,
    'Excessive layout shift value must be rejected'
  );

  // Longtask duration bounds
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, events: [{ kind: 'longtask', time: 10, duration: -10 }] }),
    /Invalid longtask duration/i,
    'Negative longtask duration must be rejected'
  );

  // LoAF support lookahead
  assert.doesNotThrow(
    () => MotionScopeSchema.validate({ ...def, events: [{ kind: 'loaf', time: 50, duration: 65 }] }),
    'LoAF event kind must be supported'
  );
}

// 9. Defensive animation tracking bounds
{
  const def = MotionScopeSchema.defaults();

  // Negative start
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, animations: [{ name: 'fade', start: -1 }] }),
    /Invalid animation start/i,
    'Negative animation start time must be rejected'
  );

  // End before start
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, animations: [{ name: 'fade', start: 100, end: 50 }] }),
    /Invalid animation end/i,
    'Animation end before start must be rejected'
  );

  // Oversized name
  assert.throws(
    () => MotionScopeSchema.validate({ ...def, animations: [{ name: 'x'.repeat(101), start: 0 }] }),
    /Invalid animation name/i,
    'Animation name exceeding 100 chars must be rejected'
  );
}

// 10. Prototype pollution defense in safeClone, validate, and migrate
{
  assert.equal(typeof MotionScopeSchema.safeClone, 'function', 'safeClone must be a function');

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

  const cloned = MotionScopeSchema.safeClone(evil);
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must not be polluted by safeClone');
  assert.equal(Object.hasOwn(cloned, '__proto__'), false, '__proto__ key stripped by safeClone');
  assert.equal(Object.hasOwn(cloned, 'constructor'), false, 'constructor key stripped by safeClone');

  const migrated = MotionScopeSchema.migrate(evil);
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must not be polluted by migrate');
  assert.equal(Object.hasOwn(migrated, '__proto__'), false, '__proto__ stripped by migrate');
}

// 11. Chunking and assembly round-trip verification
{
  const report = MotionScopeSchema.defaults();
  report.durationMs = 60000;
  report.page = 'https://example.com/stress-test';
  report.frames = Array.from({ length: 6000 }, (_, i) => ({ time: Math.round(i * 16.66 * 100) / 100, dt: 16.66 }));
  report.events = Array.from({ length: 1200 }, (_, i) => ({ kind: 'scroll', time: i * 50, x: 0, y: i * 2 }));
  report.animations = Array.from({ length: 50 }, (_, i) => ({ id: i, name: `anim-${i}`, target: 'div', start: i * 100, duration: 500 }));

  const { manifest, chunks } = MotionScopeSchema.chunkReport(report);
  assert.ok(chunks.length >= 3, 'High-volume report split into multiple chunks');
  assert.equal(manifest.totalFrames, 6000, 'Manifest tracks total frames');
  assert.equal(manifest.totalEvents, 1200, 'Manifest tracks total events');
  assert.equal(manifest.totalChunks, chunks.length, 'Manifest tracks total chunks');

  // Reassemble report
  const reassembled = MotionScopeSchema.assembleReport(manifest, chunks);
  assert.equal(reassembled.frames.length, report.frames.length, 'Reassembled frame count matches');
  assert.equal(reassembled.events.length, report.events.length, 'Reassembled event count matches');
  assert.equal(reassembled.animations.length, report.animations.length, 'Reassembled animation count matches');
  assert.deepEqual(reassembled.frames[100], report.frames[100], 'Frame data preserved exactly');
  assert.deepEqual(reassembled.events[50], report.events[50], 'Event data preserved exactly');

  // Corrupted chunk assembly detection
  const corruptChunks = chunks.slice(0, chunks.length - 1);
  assert.throws(
    () => MotionScopeSchema.assembleReport(manifest, corruptChunks),
    /Chunk count mismatch/i,
    'Missing chunk must be detected during assembly'
  );
}

// 12. Golden synthetic demo fixture verification
{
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

  assert.doesNotThrow(() => MotionScopeSchema.validate(demoReport), 'Demo report passes validation');
  const migratedDemo = MotionScopeSchema.migrate(demoReport);
  assert.equal(migratedDemo.synthetic, true, 'Synthetic flag preserved through migration');
  assert.equal(migratedDemo.endReason, 'demo', 'EndReason preserved');
}

// 13. Falsification & golden migration: layout-shift precision preservation under small values (CLS stability)
{
  const fixture = {
    ...MotionScopeSchema.defaults(),
    durationMs: 5000,
    support: { 'layout-shift': true },
    events: Array.from({ length: 3000 }, (_, i) => ({
      kind: 'layout-shift',
      time: i,
      value: 0.000049,
      hadRecentInput: false
    }))
  };

  const migrated = MotionScopeSchema.migrate(fixture);
  assert.equal(migrated.events[0].value, 0.000049, `Event value must preserve 6-decimal precision: expected 0.000049, got ${migrated.events[0].value}`);

  function computeCls(r) {
    const shifts = r.events.filter(e => e.kind === 'layout-shift' && !e.hadRecentInput && Number.isFinite(e.value));
    let cls = 0, windowStart = -Infinity, last = -Infinity, sum = 0;
    for (const e of [...shifts].sort((a, b) => a.time - b.time)) {
      if (e.time - last >= 1000 || e.time - windowStart >= 5000) {
        sum = 0;
        windowStart = e.time;
      }
      sum += e.value;
      last = e.time;
      cls = Math.max(cls, sum);
    }
    return cls;
  }

  const rawCls = computeCls(fixture);
  const migratedCls = computeCls(migrated);
  assert.ok(Math.abs(rawCls - 0.147) < 0.001, `Expected raw CLS ~0.147, got ${rawCls}`);
  assert.equal(migratedCls, rawCls, `Migrated CLS (${migratedCls}) must match raw CLS (${rawCls})`);
}

// 14. SEC-R3-003 falsification: safeClone enforces recursion depth guard
{
  let deep = { leaf: 1 };
  for (let i = 0; i < 200; i++) {
    deep = { nested: deep };
  }
  assert.throws(
    () => MotionScopeSchema.safeClone(deep),
    err => err instanceof Error && !(err instanceof RangeError) && /depth/i.test(err.message),
    'MotionScopeSchema.safeClone must throw a clean depth-guard Error on 200-level nested payload'
  );
}

// 15. SEC-R4-001..003 falsification (CJS metrics.cjs): parseNDJSON bounds, prototype-pollution stripping, and null/primitive guards
{
  const MotionScopeMetrics = require('../metrics.cjs');
  const oversized = '{"type":"metadata"}\n' + 'a'.repeat(8_000_100);
  assert.throws(
    () => MotionScopeMetrics.parseNDJSON(oversized),
    err => err instanceof Error && /size|limit|bytes|8/i.test(err.message),
    'CJS parseNDJSON must reject oversized (>8MB) payloads'
  );
  const tooManyLines = '{}\n'.repeat(250_005);
  assert.throws(
    () => MotionScopeMetrics.parseNDJSON(tooManyLines),
    err => err instanceof Error && /line|limit|exceed/i.test(err.message),
    'CJS parseNDJSON must reject payloads exceeding MAX_NDJSON_LINES'
  );

  const ndjson = [
    JSON.stringify({
      type: 'metadata',
      schemaVersion: 1,
      page: 'https://example.com',
      recordedAt: '2026-12-27T00:00:00.000Z',
      durationMs: 1000,
      viewport: { width: 1440, height: 900, dpr: 1 }
    }),
    '{"type":"frame","time":16.67,"dt":16.67}',
    '{"type":"event","index":0,"kind":"scroll","time":100,"y":50,"__proto__":{"polluted":true},"constructor":{"bad":1}}',
    '{"type":"animation","index":0,"id":0,"name":"a","target":"div","start":0,"duration":500,"__proto__":{"polluted":true}}'
  ].join('\n') + '\n';
  const r = MotionScopeMetrics.parseNDJSON(ndjson);
  assert.equal(Object.prototype.polluted, undefined, 'CJS Object.prototype must not be polluted');
  assert.equal(Object.prototype.hasOwnProperty.call(r.events[0], '__proto__'), false, 'CJS event must not retain own __proto__');
  assert.equal(Object.prototype.hasOwnProperty.call(r.events[0], 'constructor'), false, 'CJS event must not retain own constructor');
  assert.equal(Object.prototype.hasOwnProperty.call(r.animations[0], '__proto__'), false, 'CJS animation must not retain own __proto__');

  for (const payload of ['null\n', '42\n', '[]\n']) {
    assert.throws(
      () => MotionScopeMetrics.parseNDJSON(payload),
      err => err instanceof Error && !(err instanceof TypeError) && /record|object|invalid/i.test(err.message),
      `CJS parseNDJSON(${JSON.stringify(payload)}) must throw controlled Error (not TypeError)`
    );
  }
}

// 16. ARB-R7-001 falsification: migrate() rejects non-integer, NaN, string, and out-of-range schemaVersion values
{
  for (const badVersion of ['2', '1', 0.5, NaN, 'invalid', -1, 2, Infinity, true, {}]) {
    assert.throws(
      () => MotionScopeSchema.migrate({ schemaVersion: badVersion }),
      /schema|version/i,
      `ARB-R7-001: migrate must reject invalid schemaVersion ${JSON.stringify(badVersion)}`
    );
  }
  for (const okVersion of [undefined, null, 0, 1]) {
    const res = MotionScopeSchema.migrate(okVersion === undefined ? {} : { schemaVersion: okVersion });
    assert.equal(res.schemaVersion, 1, `ARB-R7-001: migrate must accept schemaVersion=${String(okVersion)} and output 1`);
  }
}

console.log('Passed 16 MotionScope schema & NDJSON falsification checks.');
