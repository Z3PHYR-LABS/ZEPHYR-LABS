import test from 'node:test';
import assert from 'node:assert/strict';
import {
  percentile,
  percentiles,
  detectCadence,
  segmentVisibleIntervals,
  correlateLongTasks,
  exportFramesCSV,
  exportSummaryCSV,
  exportNDJSON,
  parseNDJSON,
  summarize,
  validateReport,
  format,
  sanitizeCSVCell,
  SUPPORTED_CADENCES
} from '../extension/metrics.js';

const sample = (frames = [], events = [], support = {}, extra = {}) => ({
  schemaVersion: 1,
  durationMs: extra.durationMs || 10000,
  page: extra.page || 'https://example.com/app',
  recordedAt: '2026-12-24T00:00:00.000Z',
  viewport: { width: 1440, height: 900, dpr: 2 },
  frames: frames.map((dt, i) => ({ time: i * 100, dt })),
  events,
  animations: extra.animations || [],
  support,
  ...extra
});

// Original suite regression tests
test('percentile interpolation', () => {
  assert.equal(percentile([40, 10, 20, 30], 0.5), 25);
  assert.equal(percentile([], 0.5), null);
});

test('average rate and configurable slow intervals', () => {
  const r = sample([10, 20, 30, 40]);
  const m = summarize(r, 25);
  assert.equal(m.fps, 40);
  assert.equal(m.slow, 2);
  assert.equal(m.slowPercent, 50);
  assert.equal(m.p95, 38.5);
  assert.equal(summarize(r, 40).slow, 0);
});

test('empty capture is not a zero FPS reading', () => {
  const m = summarize(sample());
  assert.equal(m.fps, null);
  assert.equal(m.cls, null);
  assert.equal(m.slowPercent, null);
});

test('CLS windows and recent input exclusion', () => {
  const r = sample([], [
    { kind: 'layout-shift', time: 100, value: 0.1 },
    { kind: 'layout-shift', time: 500, value: 0.2 },
    { kind: 'layout-shift', time: 600, value: 0.9, hadRecentInput: true },
    { kind: 'layout-shift', time: 2000, value: 0.25 }
  ], { 'layout-shift': true });
  assert.ok(Math.abs(summarize(r).cls - 0.3) < 1e-9);
});

test('CLS five second session maximum', () => {
  const r = sample([], Array.from({ length: 8 }, (_, i) => ({
    kind: 'layout-shift',
    time: i * 900,
    value: 0.1
  })), { 'layout-shift': true });
  assert.ok(Math.abs(summarize(r).cls - 0.6) < 1e-9);
});

test('invalid schema or measurement rejected', () => {
  assert.throws(() => validateReport({}));
  assert.throws(() => validateReport(sample([NaN])));
  assert.throws(() => validateReport(sample([-1])));
});

// Falsification & Advanced Metric Tests

test('Falsification: hidden tab interval must not depress visible rAF rate or inflate slow frames', () => {
  // 60 frames at 16.67ms (visible span 1: ~1000ms), followed by 8-second hidden gap,
  // then 60 frames at 16.67ms (visible span 2: ~1000ms).
  const visibleFrames1 = Array.from({ length: 60 }, (_, i) => ({
    time: Math.round(i * 16.6667),
    dt: 16.67
  }));
  const hiddenGapTime = 1000;
  const resumeTime = 9000;
  const visibleFrames2 = Array.from({ length: 60 }, (_, i) => ({
    time: Math.round(resumeTime + i * 16.6667),
    dt: 16.67
  }));
  const events = [
    { kind: 'visibility', time: hiddenGapTime, state: 'hidden' },
    { kind: 'visibility', time: resumeTime, state: 'visible' }
  ];
  const r = {
    schemaVersion: 1,
    durationMs: 10000,
    page: 'https://example.com/test',
    recordedAt: '2026-12-24T00:00:00.000Z',
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames: [...visibleFrames1, ...visibleFrames2],
    events,
    animations: [],
    support: { 'layout-shift': true, longtask: true }
  };

  const segments = segmentVisibleIntervals(r);
  assert.equal(segments.hiddenGaps.length, 1, 'Must identify exactly 1 hidden gap');
  assert.equal(segments.hiddenGaps[0].reason, 'visibility-event', 'Explicit visibility gap must not be duplicated as inactivity-gap');
  assert.ok(segments.hiddenGaps[0].durationMs >= 7900, 'Hidden gap duration should be ~8000ms');
  assert.equal(segments.visibleSegments.length, 2, 'Must isolate two contiguous visible segments');

  const m = summarize(r, 25);
  // Total visible active duration is ~2000 ms, across 120 frames.
  // Visible rAF rate should be ~60 Hz (58 - 62), NOT 120 / 10000 = 12 Hz!
  assert.ok(m.fps >= 58 && m.fps <= 62, `Visible rAF rate was ${m.fps}, expected ~60 Hz`);
  assert.equal(m.slow, 0, 'No frames took > 25ms');
  assert.equal(m.hiddenGapsCount, 1, 'Must report hidden gaps count');
  assert.ok(m.hiddenDurationMs >= 7900, 'Must record hidden duration');
});

test('Falsification: 60/90/120/144 Hz display cadence detection and multi-vsync dropped frame quantification', () => {
  // Test 144 Hz fixture (~6.94 ms per vsync)
  const f144 = Array.from({ length: 144 }, () => 6.94);
  f144[30] = 14.2; // 1 dropped vsync (2 vsync intervals: ~13.89ms)
  f144[70] = 21.0; // 2 dropped vsyncs (3 vsync intervals: ~20.83ms)
  const r144 = sample(f144);
  const cad144 = detectCadence(r144.frames);
  assert.equal(cad144.cadenceHz, 144, 'Should detect 144 Hz cadence');
  assert.ok(Math.abs(cad144.nominalIntervalMs - 6.944) < 0.05);

  const m144 = summarize(r144, 25);
  assert.equal(m144.detectedCadenceHz, 144);
  // Note: f144[30] is 14.2ms. Under legacy fixed 25ms threshold, it would NOT be marked slow!
  // But under 144 Hz cadence, 14.2ms is a dropped vsync!
  assert.ok(m144.droppedFrames >= 3, `Expected at least 3 dropped frames at 144Hz, got ${m144.droppedFrames}`);

  // Test 120 Hz fixture (~8.33 ms per vsync)
  const f120 = Array.from({ length: 120 }, () => 8.33);
  f120[50] = 17.0; // 1 dropped vsync (2 vsyncs = 16.67ms)
  const cad120 = detectCadence(f120);
  assert.equal(cad120.cadenceHz, 120, 'Should detect 120 Hz cadence');

  // Test 90 Hz fixture (~11.11 ms per vsync)
  const f90 = Array.from({ length: 90 }, () => 11.11);
  const cad90 = detectCadence(f90);
  assert.equal(cad90.cadenceHz, 90, 'Should detect 90 Hz cadence');

  // Test 60 Hz fixture (~16.67 ms per vsync)
  const f60 = Array.from({ length: 60 }, () => 16.67);
  f60[20] = 33.4; // 1 dropped vsync
  const cad60 = detectCadence(f60);
  assert.equal(cad60.cadenceHz, 60, 'Should detect 60 Hz cadence');
  const m60 = summarize(sample(f60), 25);
  assert.equal(m60.detectedCadenceHz, 60);
  assert.equal(m60.droppedFrames, 1);
});

test('Falsification: Variable Refresh Rate (VRR) / ProMotion detection and diagnostic caveat', () => {
  // VRR profile: intervals vary continuously between 8.3ms and 16.6ms without discrete vsync locking
  const vrrFrames = [];
  for (let i = 0; i < 120; i++) {
    vrrFrames.push(8.33 + (i % 9) * 0.95);
  }
  const r = sample(vrrFrames);
  const cad = detectCadence(r.frames);
  assert.equal(cad.isLikelyVRR, true, 'Should detect VRR characteristics');
  assert.ok(cad.vrrCaveat.includes('Variable Refresh Rate'), 'Must include VRR caveat text');

  const m = summarize(r, 25);
  assert.equal(m.isLikelyVRR, true);
  assert.ok(m.vrrCaveat.length > 10);
});

test('Falsification: LoAF & Longtask correlation with strict non-causality attribution', () => {
  // Frame at time=2080 with dt=80ms (interval [2000, 2080])
  // Overlapping longtask: time=2010, duration=60ms (interval [2010, 2070])
  // Overlapping LoAF: time=2010, duration=60ms
  const frames = [
    { time: 1000, dt: 16.67 },
    { time: 2080, dt: 80.0 }, // slow frame
    { time: 2097, dt: 16.67 }
  ];
  const events = [
    { kind: 'longtask', time: 2010, duration: 60 },
    { kind: 'loaf', time: 2010, duration: 60, scripts: ['https://cdn.example.com/vendor.js:12:4'] }
  ];
  const correlations = correlateLongTasks(frames, events, { threshold: 25 });
  assert.equal(correlations.length, 1, 'Must correlate exactly 1 slow frame');
  assert.equal(correlations[0].frameIndex, 1);
  assert.equal(correlations[0].correlatedEvents.length, 2);
  assert.ok(correlations[0].disclaimer.includes('correlation not causality'), 'Must explicitly state correlation not causality');

  const r = {
    schemaVersion: 1,
    durationMs: 3000,
    page: 'https://example.com',
    recordedAt: '2026-12-24T00:00:00Z',
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames,
    events,
    animations: [],
    support: { longtask: true, loaf: true }
  };
  const m = summarize(r, 25);
  assert.equal(m.correlatedSlowFramesCount, 1);
  assert.ok(m.causalityDisclaimer.includes('compositor'));
});

test('Falsification: RFC 4180 CSV export with formula injection sanitization', () => {
  const r = sample([16.67, 33.33], [
    { kind: 'event-timing', time: 50, name: '=CMD|"/C calc"!A0', duration: 40, inputDelay: 10 },
    { kind: 'pointer', time: 80, target: '+@SUM(1+1)' }
  ], {}, { page: 'https://example.com/app?q=test' });

  const csv = exportFramesCSV(r);
  assert.ok(csv.includes('frame_index,timestamp_ms,interval_dt_ms'), 'CSV header present');
  assert.ok(csv.includes('0,0,16.67') || csv.includes('0,0,16.7'));

  const summary = summarize(r, 25);
  const maliciousPageName = '-MALICIOUS_PAGE_TITLE';
  const summaryCsv = exportSummaryCSV(summary, { page: maliciousPageName });
  // Verify formula injection protection: characters =, +, -, @ at the beginning of fields must be apostrophe-prefixed
  assert.ok(summaryCsv.includes("'-MALICIOUS_PAGE_TITLE") || summaryCsv.includes("\"'-MALICIOUS_PAGE_TITLE\""), 'Page title with leading minus must be sanitized');
});

test('Falsification: lossless streaming NDJSON round-trip parsing', () => {
  const original = sample([16.67, 8.33, 11.11, 24.5], [
    { kind: 'longtask', time: 200, duration: 55 },
    { kind: 'layout-shift', time: 300, value: 0.04, hadRecentInput: false }
  ], { 'layout-shift': true, longtask: true });

  const ndjson = exportNDJSON(original);
  assert.ok(typeof ndjson === 'string');
  const lines = ndjson.trim().split('\n');
  assert.ok(lines.length >= 7, 'Metadata + 4 frames + 2 events');

  const reconstructed = parseNDJSON(ndjson);
  assert.equal(reconstructed.schemaVersion, original.schemaVersion);
  assert.equal(reconstructed.frames.length, original.frames.length);
  assert.equal(reconstructed.events.length, original.events.length);
  assert.deepEqual(reconstructed.viewport, original.viewport);
  for (let i = 0; i < original.frames.length; i++) {
    assert.equal(reconstructed.frames[i].dt, original.frames[i].dt);
    assert.equal(reconstructed.frames[i].time, original.frames[i].time);
  }
});

test('multi-percentile helper and robustness on edge cases', () => {
  const data = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  const ps = percentiles(data, [0.5, 0.75, 0.9, 0.95, 0.99]);
  assert.equal(ps.p50, 55);
  assert.equal(ps.p75, 77.5);
  assert.equal(ps.p90, 91);
  assert.equal(ps.p95, 95.5);
  assert.equal(ps.p99, 99.1);

  // Edge cases
  assert.equal(percentile([5], 0.5), 5);
  assert.equal(percentile([5], 0), 5);
  assert.equal(percentile([5], 1), 5);
  assert.equal(percentile([1, 2], -0.1), null);
  assert.equal(percentile([1, 2], 1.1), null);
  assert.equal(percentile([1, NaN, 2], 0.5), 1.5);
});

test('bounded execution without call stack overflow on large traces', () => {
  // Test schema-bounded maximum frame collection
  const largeFrames = new Array(18000).fill(16.67);
  const r = sample(largeFrames);
  const m = summarize(r, 25);
  assert.equal(m.frames, 18000);
  assert.equal(m.slow, 0);
  assert.equal(m.max, 16.67);

  // Direct percentile computation on arbitrarily large dataset without stack overflow
  const hugeArray = new Array(80000).fill(16.67);
  assert.equal(percentile(hugeArray, 0.95), 16.67);
});

test('supported cadences constant completeness', () => {
  assert.ok(SUPPORTED_CADENCES.includes(60));
  assert.ok(SUPPORTED_CADENCES.includes(90));
  assert.ok(SUPPORTED_CADENCES.includes(120));
  assert.ok(SUPPORTED_CADENCES.includes(144));
  assert.ok(SUPPORTED_CADENCES.includes(240));
});

test('format utility edge cases', () => {
  assert.equal(format(null), '—');
  assert.equal(format(undefined), '—');
  assert.equal(format(NaN), '—');
  assert.equal(format(Infinity), '—');
  assert.equal(format(12.3456, 2), '12.35');
});

test('Falsification: harmonic cluster cadence detection on 120Hz display with sustained dropped frames', () => {
  // 49 intervals of 8.333 ms (1 vsync) and 51 intervals of 16.667 ms (2 vsyncs / 1 dropped vsync each).
  // Total 100 intervals.
  // The median interval is 16.667 ms (since 51 > 49).
  // A naive median approach selects 60 Hz, yielding droppedFrames: 0 and misdiagnosing as VRR.
  // Harmonic clustering must correctly identify 120 Hz, count 51 dropped frames, and not flag VRR.
  const intervals = [
    ...Array.from({ length: 49 }, () => 8.333),
    ...Array.from({ length: 51 }, () => 16.667)
  ];
  let currTime = 0;
  const frames = intervals.map(dt => {
    currTime += dt;
    return { time: Math.round(currTime * 1000) / 1000, dt };
  });

  const cad = detectCadence(frames);
  assert.equal(cad.cadenceHz, 120, `Cadence should be 120 Hz, got ${cad.cadenceHz}`);
  assert.equal(cad.isLikelyVRR, false, 'Discrete harmonics must not be classified as VRR');

  const r = {
    schemaVersion: 1,
    durationMs: Math.round(currTime),
    page: 'https://example.com/test',
    recordedAt: '2026-12-24T00:00:00.000Z',
    viewport: { width: 1440, height: 900, dpr: 2 },
    frames,
    events: [],
    animations: [],
    support: {}
  };

  const m = summarize(r, 25);
  assert.equal(m.detectedCadenceHz, 120, `Summarize must detect 120 Hz, got ${m.detectedCadenceHz}`);
  assert.equal(m.droppedFrames, 51, `Expected 51 dropped frames, got ${m.droppedFrames}`);
  assert.equal(m.isLikelyVRR, false, 'Discrete harmonic pattern must not be flagged as VRR');
  assert.equal(m.vrrCaveat, '', 'VRR caveat should be empty');
});

test('Falsification (UX-R1-003): summarize must NOT double-count overlapping longtask and loaf entries as longTasks', () => {
  const r = sample(
    [16.67, 16.67, 90, 16.67, 85, 16.67],
    [
      { kind: 'longtask', time: 200, duration: 90 },
      { kind: 'loaf', time: 200, duration: 90, blockingDuration: 40 },
      { kind: 'longtask', time: 400, duration: 85 },
      { kind: 'loaf', time: 400, duration: 85, blockingDuration: 35 }
    ],
    { longtask: true, 'long-animation-frame': true }
  );
  const m = summarize(r, 25);
  assert.equal(m.longTasks, 2, `Expected 2 longTasks (not 4 from summing longtask+loaf), got ${m.longTasks}`);
  assert.equal(m.longAnimationFrames, 2, `Expected 2 longAnimationFrames, got ${m.longAnimationFrames}`);
  assert.equal(m.loafs, 2, `Expected 2 loafs, got ${m.loafs}`);

  // LoAF-only report must not inflate longTasks
  const loafOnly = sample(
    [16.67, 90, 16.67],
    [
      { kind: 'loaf', time: 100, duration: 90, blockingDuration: 40 },
      { kind: 'loaf', time: 250, duration: 70, blockingDuration: 20 }
    ],
    { 'long-animation-frame': true }
  );
  const mLoafOnly = summarize(loafOnly, 25);
  assert.equal(mLoafOnly.longTasks, 0, 'LoAF-only report must report 0 longTasks');
  assert.equal(mLoafOnly.loafs, 2, 'LoAF-only report must report 2 loafs');
});

test('Falsification (SCI-R1-008): summarize excludes frames overlapping recorded [hidden, visible] visibility gaps', () => {
  const frames = [];
  let t = 0;
  // 60 frames at 60Hz before tab hidden (0..1000ms)
  for (let i = 0; i < 60; i++) {
    t += 16.667;
    frames.push({ time: Math.round(t * 1000) / 1000, dt: 16.667 });
  }
  const hiddenAt = Math.round(t * 1000) / 1000;
  const visibleAt = hiddenAt + 10000;
  // Spanning frame whose interval [f.time - f.dt, f.time] overlaps the 10,000 ms hidden gap
  t = visibleAt + 16.667;
  frames.push({ time: Math.round(t * 1000) / 1000, dt: 10016.667 });
  // 60 more frames at 60Hz after tab becomes visible
  for (let i = 0; i < 60; i++) {
    t += 16.667;
    frames.push({ time: Math.round(t * 1000) / 1000, dt: 16.667 });
  }

  const r = {
    schemaVersion: 1,
    durationMs: Math.round(t),
    page: 'https://example.com/hidden-gap',
    recordedAt: '2026-12-26T00:00:00.000Z',
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames,
    events: [
      { kind: 'visibility', time: hiddenAt, state: 'hidden' },
      { kind: 'visibility', time: visibleAt, state: 'visible' }
    ],
    animations: [],
    support: {}
  };

  const m = summarize(r, 25);
  assert(m.fps >= 58 && m.fps <= 62, `Visible rAF fps must remain ~60 Hz (got ${m.fps})`);
  assert(m.visibleDurationMs < 2500, `visibleDurationMs must exclude 10,000 ms hidden span (got ${m.visibleDurationMs})`);
  assert(m.max < 50, `max visible frame interval must exclude spanning hidden frame (got ${m.max})`);
  assert.equal(m.droppedFrames, 0, `droppedFrames must exclude spanning hidden frame (got ${m.droppedFrames})`);
});

test('Falsification (SEC-R1-004): sanitizeCSVCell neutralizes leading-whitespace formula payloads', () => {
  assert.equal(sanitizeCSVCell(' =1+1'), "' =1+1", 'Space-prefixed formula must be neutralized with leading single quote');
  assert.equal(sanitizeCSVCell('\n=1+1'), '"\'\n=1+1"', 'Newline-prefixed formula must be neutralized with leading single quote and RFC 4180 quoted');
  assert.equal(sanitizeCSVCell('  +cmd'), "'  +cmd", 'Space-prefixed + payload must be neutralized');
  assert.equal(sanitizeCSVCell(' -2+3'), "' -2+3", 'Space-prefixed - payload must be neutralized');
  assert.equal(sanitizeCSVCell('\n@SUM(A1)'), '"\'\n@SUM(A1)"', 'Newline-prefixed @ payload must be neutralized');
});

test('Falsification (SEC-R4-001): parseNDJSON rejects oversized (>8MB) payloads and excessive line counts', () => {
  const oversized = '{"type":"metadata"}\n' + 'a'.repeat(8_000_100);
  assert.throws(
    () => parseNDJSON(oversized),
    err => err instanceof Error && /size|limit|bytes|8/i.test(err.message),
    'parseNDJSON must reject payloads exceeding MAX_JSON_BYTES (8,000,000 bytes)'
  );
  const tooManyLines = '{}\n'.repeat(250_005);
  assert.throws(
    () => parseNDJSON(tooManyLines),
    err => err instanceof Error && /line|limit|exceed/i.test(err.message),
    'parseNDJSON must reject payloads exceeding MAX_NDJSON_LINES'
  );
});

test('Falsification (SEC-R4-002): parseNDJSON strips prototype pollution keys from event and animation records', () => {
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
    '{"type":"event","index":0,"kind":"scroll","time":100,"y":50,"__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2}}',
    '{"type":"animation","index":0,"id":0,"name":"a","target":"div","start":0,"duration":500,"__proto__":{"polluted":true}}'
  ].join('\n') + '\n';
  const r = parseNDJSON(ndjson);
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must not be polluted');
  assert.equal(Object.prototype.hasOwnProperty.call(r.events[0], '__proto__'), false, 'event must not retain own __proto__');
  assert.equal(Object.prototype.hasOwnProperty.call(r.events[0], 'constructor'), false, 'event must not retain own constructor');
  assert.equal(Object.prototype.hasOwnProperty.call(r.events[0], 'prototype'), false, 'event must not retain own prototype');
  assert.equal(Object.prototype.hasOwnProperty.call(r.animations[0], '__proto__'), false, 'animation must not retain own __proto__');
});

test('Falsification (SEC-R4-003): parseNDJSON rejects null and primitive JSON lines with controlled Error (not TypeError)', () => {
  for (const payload of ['null\n', '42\n', '"hello"\n', '[]\n']) {
    assert.throws(
      () => parseNDJSON(payload),
      err => err instanceof Error && !(err instanceof TypeError) && /record|object|invalid/i.test(err.message),
      `parseNDJSON(${JSON.stringify(payload)}) must throw a controlled Error (not TypeError)`
    );
  }
});

test('Falsification (SCI-R5-003): VRR adaptive intervals (8.333..16.5ms) are not counted as droppedFrames in summarize() or exportFramesCSV(), while 40ms stalls are caught (ESM + CJS)', async () => {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const cjsMetrics = req('../metrics.cjs');

  // 60-frame 120Hz VRR stream stepping between 8.333ms and 16.5ms
  let t = 0;
  const vrrFrames = [];
  for (let i = 0; i < 60; i++) {
    const dt = i < 35
      ? Number((8.333 + (9.6 - 8.333) * (i / 34)).toFixed(3))
      : (i === 59 ? 16.5 : Number((12.6 + (14.8 - 12.6) * ((i - 35) / 23)).toFixed(3)));
    t += dt;
    vrrFrames.push({ time: Number(t.toFixed(3)), dt });
  }
  const vrrReport = {
    schemaVersion: 1,
    durationMs: Math.round(t),
    page: 'https://example.com/vrr',
    recordedAt: '2026-12-27T00:00:00.000Z',
    viewport: { width: 1440, height: 900, dpr: 2 },
    frames: vrrFrames,
    events: [],
    animations: [],
    support: {}
  };

  // VRR stream with one genuine 40ms stall
  const vrrWithStallFrames = vrrFrames.map(f => ({ ...f }));
  t += 40;
  vrrWithStallFrames.push({ time: Number(t.toFixed(3)), dt: 40 });
  const vrrStallReport = {
    ...vrrReport,
    durationMs: Math.round(t),
    frames: vrrWithStallFrames
  };

  for (const [label, mod] of [['ESM', { summarize, exportFramesCSV }], ['CJS', cjsMetrics]]) {
    const s = mod.summarize(vrrReport, 25);
    assert.equal(s.isLikelyVRR, true, `${label}: adaptive 8.333..16.5ms stream must be detected as VRR`);
    assert.equal(s.droppedFrames, 0, `${label}: VRR adaptive intervals <= 16.7ms must report droppedFrames === 0 (got ${s.droppedFrames})`);

    const csv = mod.exportFramesCSV(vrrReport, 25);
    const dataRows = csv.trim().split(/\r?\n/).slice(1).map(line => line.split(','));
    const droppedCsvRows = dataRows.filter(cols => cols[5] === 'true');
    assert.equal(droppedCsvRows.length, 0, `${label}: VRR adaptive intervals <= 16.7ms must have zero is_dropped=true CSV rows (got ${droppedCsvRows.length})`);

    const sStall = mod.summarize(vrrStallReport, 25);
    assert.equal(sStall.isLikelyVRR, true, `${label}: VRR stream with single 40ms stall must still be detected as VRR`);
    assert.ok(sStall.droppedFrames >= 1, `${label}: genuine 40ms stall in VRR stream must be counted as dropped (got ${sStall.droppedFrames})`);

    const csvStall = mod.exportFramesCSV(vrrStallReport, 25);
    const stallRows = csvStall.trim().split(/\r?\n/).slice(1).map(line => line.split(','));
    const stallRow = stallRows.find(cols => Number(cols[2]) === 40);
    assert.ok(stallRow, `${label}: 40ms stall row must exist in CSV`);
    assert.equal(stallRow[5], 'true', `${label}: 40ms stall row must be marked is_dropped=true in CSV`);
  }
});


