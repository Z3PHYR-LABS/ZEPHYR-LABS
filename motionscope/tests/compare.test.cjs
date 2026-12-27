'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');

// Target module to falsify
const {
  compareReports,
  exportComparisonCSV,
  benchmarkRecorderOverhead,
  calculateOverheadMetrics
} = require('../compare.cjs');

const { summarize, validateReport } = require('../metrics.cjs');

function createMockReport(overrides = {}) {
  const frames = overrides.frames || [
    { time: 16.7, dt: 16.7 },
    { time: 33.3, dt: 16.6 },
    { time: 50.0, dt: 16.7 },
    { time: 66.7, dt: 16.7 },
    { time: 83.3, dt: 16.6 },
    { time: 100.0, dt: 16.7 }
  ];
  return {
    schemaVersion: 1,
    page: overrides.page || 'https://example.com/app',
    recordedAt: '2026-12-24T12:00:00Z',
    durationMs: overrides.durationMs || 100.0,
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames,
    events: overrides.events || [],
    animations: overrides.animations || [],
    support: { longtask: true, 'layout-shift': true },
    truncated: false,
    endReason: 'user',
    overhead: overrides.overhead || {
      instrumentationMs: 0.15,
      avgFrameOverheadMs: 0.025,
      overheadPercent: 0.15,
      sampleCount: 6
    }
  };
}

test('Falsification 1: compareReports computes accurate summary deltas and directional badges', () => {
  // Baseline: slower, more dropped frames and slow intervals
  const baseline = createMockReport({
    frames: [
      { time: 16.7, dt: 16.7 },
      { time: 66.7, dt: 50.0 }, // slow & dropped
      { time: 83.3, dt: 16.6 },
      { time: 150.0, dt: 66.7 } // slow & dropped
    ],
    durationMs: 150
  });

  // Current: optimized, steady 60Hz
  const current = createMockReport({
    frames: [
      { time: 16.7, dt: 16.7 },
      { time: 33.3, dt: 16.6 },
      { time: 50.0, dt: 16.7 },
      { time: 66.7, dt: 16.7 },
      { time: 83.3, dt: 16.6 },
      { time: 100.0, dt: 16.7 },
      { time: 116.7, dt: 16.7 },
      { time: 133.3, dt: 16.6 },
      { time: 150.0, dt: 16.7 }
    ],
    durationMs: 150
  });

  const comparison = compareReports(baseline, current, { threshold: 25 });
  assert(comparison, 'Comparison result must be generated');
  assert.equal(typeof comparison.deltas, 'object');

  // Average rAF rate should increase (positive delta is improved)
  assert(comparison.deltas.fps > 0, `Expected positive deltaFps, got ${comparison.deltas.fps}`);
  assert.equal(comparison.badges.fps, 'improved');

  // Slow intervals should decrease (negative delta is improved)
  assert(comparison.deltas.slow < 0, `Expected negative deltaSlow, got ${comparison.deltas.slow}`);
  assert.equal(comparison.badges.slow, 'improved');

  // P95 should decrease
  assert(comparison.deltas.p95 < 0, `Expected negative deltaP95, got ${comparison.deltas.p95}`);
  assert.equal(comparison.badges.p95, 'improved');

  // Dropped frames should decrease
  assert(comparison.deltas.droppedFrames < 0, `Expected negative deltaDroppedFrames, got ${comparison.deltas.droppedFrames}`);
  assert.equal(comparison.badges.droppedFrames, 'improved');

  assert.equal(comparison.cadenceMismatch, false, 'Same 60Hz cadence should not report mismatch');
});

test('Falsification 2: compareReports detects and warns on display cadence mismatch (e.g. 60Hz vs 120Hz)', () => {
  // 60 Hz recording (~16.7ms nominal)
  const report60 = createMockReport({
    frames: Array.from({ length: 60 }, (_, i) => ({ time: (i + 1) * 16.67, dt: 16.67 })),
    durationMs: 1000
  });

  // 120 Hz recording (~8.33ms nominal)
  const report120 = createMockReport({
    frames: Array.from({ length: 120 }, (_, i) => ({ time: (i + 1) * 8.33, dt: 8.33 })),
    durationMs: 1000
  });

  const comparison = compareReports(report60, report120);
  assert.equal(comparison.cadenceMismatch, true, 'Must detect mismatch between 60Hz and 120Hz');
  assert(comparison.cadenceWarning.includes('60 Hz') && comparison.cadenceWarning.includes('120 Hz'),
    `Warning must state both cadences: ${comparison.cadenceWarning}`);
});

test('Falsification 3: getFramePair supports both time and progress alignment without synthetic resampling', () => {
  const reportA = createMockReport({
    frames: [
      { time: 100, dt: 16.6 },
      { time: 200, dt: 100.0 }, // spike at 200ms
      { time: 300, dt: 16.7 }
    ],
    durationMs: 300
  });

  const reportB = createMockReport({
    frames: [
      { time: 200, dt: 16.7 },
      { time: 400, dt: 16.6 },
      { time: 600, dt: 16.7 }
    ],
    durationMs: 600
  });

  const comp = compareReports(reportA, reportB);

  // Time alignment at t = 200ms
  const pairTime = comp.getFramePair(200, 'time');
  assert.equal(pairTime.baselineFrame.time, 200);
  assert.equal(pairTime.baselineFrame.dt, 100.0);
  assert.equal(pairTime.currentFrame.time, 200);
  assert.equal(pairTime.currentFrame.dt, 16.7);
  // Current was much faster than baseline: delta = 16.7 - 100.0 = -83.3
  assert.equal(pairTime.status, 'improvement');

  // Progress alignment: at progress = 0.5 (50%)
  const pairProg = comp.getFramePair(0.5, 'progress');
  assert(pairProg.baselineFrame, 'Must return baseline frame');
  assert(pairProg.currentFrame, 'Must return current frame');
  assert.equal(typeof pairProg.deltaDt, 'number');

  // Verify non-exact timestamp nearest neighbor (t=450ms in reportB should match frame at 400ms, index 1)
  const pairMid = comp.getFramePair(450, 'time');
  assert.equal(pairMid.currentIndex, 1, 'Target 450ms in reportB must match index 1 (400ms)');
});

test('Falsification 4: exportComparisonCSV produces RFC 4180 output and protects against Formula Injection', () => {
  const reportA = createMockReport({
    page: 'https://example.com/baseline',
    frames: [{ time: 16.7, dt: 16.7 }]
  });
  const reportB = createMockReport({
    page: 'https://example.com/current',
    frames: [{ time: 16.7, dt: 16.7 }]
  });

  const comp = compareReports(reportA, reportB);
  const csv = exportComparisonCSV(comp, {
    baselinePage: '=cmd|"/c calc"!A0',
    currentPage: '+12345-inject'
  });

  assert(csv.includes('\r\n'), 'CSV must use RFC 4180 CRLF line endings');
  assert(csv.includes('Baseline Page,"\'=cmd'), 'Formula injection attack must be neutralized with leading single quote');
  assert(csv.includes("Current Page,'+12345-inject"), 'Current page formula token must also be escaped');
  assert(csv.includes('Metric,Baseline,Current,Delta,Status'));
});

test('Falsification 5: calculateOverheadMetrics and benchmarkRecorderOverhead bound instrumentation cost', () => {
  const overhead = calculateOverheadMetrics({
    instrumentationMs: 12.5,
    sampleCount: 600
  }, 10000);

  assert.equal(overhead.sampleCount, 600);
  assert.equal(overhead.totalInstrumentationMs, 12.5);
  // Avg frame overhead = 12.5 / 600 ≈ 0.021 ms
  assert(overhead.avgFrameOverheadMs < 0.05, `Avg overhead should be < 0.05ms, got ${overhead.avgFrameOverheadMs}`);
  assert.equal(overhead.status, 'negligible');

  // Benchmark harness
  const bench = benchmarkRecorderOverhead(200);
  assert.equal(bench.iterations, 200);
  assert(bench.avgCostMs < 0.2, `Harness benchmark average cost must be < 0.2ms, got ${bench.avgCostMs}`);
  assert.equal(bench.pass, true);
});

test('Falsification 6: alignedSeries generates complete progression data for comparative canvas', () => {
  const baseline = createMockReport({
    frames: [
      { time: 16.7, dt: 16.7 },
      { time: 33.3, dt: 16.6 },
      { time: 50.0, dt: 45.0 } // spike
    ],
    durationMs: 50.0
  });
  const current = createMockReport({
    frames: [
      { time: 16.7, dt: 16.7 },
      { time: 33.3, dt: 16.6 },
      { time: 50.0, dt: 16.7 } // fixed
    ],
    durationMs: 50.0
  });

  const comp = compareReports(baseline, current);
  assert(Array.isArray(comp.alignedSeries), 'alignedSeries must be an array');
  assert(comp.alignedSeries.length >= 3, `Expected >= 3 series points, got ${comp.alignedSeries.length}`);

  const lastPoint = comp.alignedSeries[comp.alignedSeries.length - 1];
  assert.equal(lastPoint.dtBaseline, 45.0);
  assert.equal(lastPoint.dtCurrent, 16.7);
  assert.equal(lastPoint.deltaDt, -28.3);
  assert.equal(lastPoint.status, 'improvement');
});

test('Falsification 7: controller-level frame selection at 50% for equal- and unequal-duration captures across time and progress alignments', () => {
  // Equal duration: both 1000ms at 60Hz (60 frames at ~16.666ms intervals)
  const repEqualA = createMockReport({
    frames: Array.from({ length: 60 }, (_, i) => ({ time: (i + 1) * 16.666, dt: 16.67 })),
    durationMs: 1000
  });
  const repEqualB = createMockReport({
    frames: Array.from({ length: 60 }, (_, i) => ({ time: (i + 1) * 16.666, dt: 16.67 })),
    durationMs: 1000
  });

  const compEqual = compareReports(repEqualA, repEqualB);
  // At 50% normalized scrub in progress mode:
  const pairProgEqual = compEqual.resolveCursor(0.5, 'progress');
  assert.equal(pairProgEqual.baselineIndex, 29, '50% progress in equal duration must select frame 30 (index 29) for baseline');
  assert.equal(pairProgEqual.currentIndex, 29, '50% progress in equal duration must select frame 30 (index 29) for current');

  // At 50% normalized scrub in time mode: mapped to 0.5 * 1000ms = 500ms
  const pairTimeEqual = compEqual.resolveCursor(0.5, 'time');
  assert.equal(pairTimeEqual.baselineIndex, 29, '50% time in equal duration must select frame 30 (index 29 at 500ms) for baseline');
  assert.equal(pairTimeEqual.currentIndex, 29, '50% time in equal duration must select frame 30 (index 29 at 500ms) for current');

  // Unequal duration: Baseline is 500ms (30 frames), Current is 1000ms (60 frames)
  const repUnequalA = createMockReport({
    frames: Array.from({ length: 30 }, (_, i) => ({ time: (i + 1) * 16.666, dt: 16.67 })),
    durationMs: 500
  });
  const repUnequalB = createMockReport({
    frames: Array.from({ length: 60 }, (_, i) => ({ time: (i + 1) * 16.666, dt: 16.67 })),
    durationMs: 1000
  });

  const compUnequal = compareReports(repUnequalA, repUnequalB);
  assert.equal(compUnequal.maxDurationMs, 1000, 'Shared domain max duration must be 1000ms');

  // Progress mode at 50%: baseline at 250ms (index 14, frame 15), current at 500ms (index 29, frame 30)
  const pairProgUnequal = compUnequal.resolveCursor(0.5, 'progress');
  assert.equal(pairProgUnequal.baselineIndex, 14, '50% progress in unequal duration must select frame 15 (index 14 at 250ms) for baseline');
  assert.equal(pairProgUnequal.currentIndex, 29, '50% progress in unequal duration must select frame 30 (index 29 at 500ms) for current');

  // Time mode at 50%: mapped to 500ms. Baseline at 500ms selects final frame (index 29, frame 30), Current at 500ms selects frame 30 (index 29)!
  const pairTimeUnequal = compUnequal.resolveCursor(0.5, 'time');
  assert.equal(pairTimeUnequal.baselineIndex, 29, '50% time in unequal duration must select frame 30 (index 29 at 500ms) for baseline');
  assert.equal(pairTimeUnequal.currentIndex, 29, '50% time in unequal duration must select frame 30 (index 29 at 500ms) for current');

  // Also verify time-aligned series presence
  assert(Array.isArray(compUnequal.alignedSeriesTime), 'Must generate alignedSeriesTime array');
  assert.equal(compUnequal.alignedSeriesTime.length, compUnequal.alignedSeries.length);
  assert(compUnequal.alignedSeriesTime[Math.floor(compUnequal.alignedSeriesTime.length / 2)].time != null, 'Time-aligned series entries must contain elapsed time');
});

test('Falsification (UX-R1-003, SCI-R1-008, SEC-R1-004): CJS metrics.cjs and compare.cjs parity', () => {
  // UX-R1-003: 2 longtask + 2 loaf -> longTasks === 2, loafs === 2
  const rTasks = createMockReport({
    events: [
      { kind: 'longtask', time: 20, duration: 60 },
      { kind: 'loaf', time: 20, duration: 60 },
      { kind: 'longtask', time: 70, duration: 55 },
      { kind: 'loaf', time: 70, duration: 55 }
    ],
    support: { longtask: true, 'long-animation-frame': true }
  });
  const sTasks = summarize(rTasks, 25);
  assert.equal(sTasks.longTasks, 2);
  assert.equal(sTasks.loafs, 2);

  // SCI-R1-008: hidden-gap spanning frame excluded from fps/visibleDurationMs/max/droppedFrames
  const frames = [];
  let t = 0;
  for (let i = 0; i < 30; i++) { t += 16.667; frames.push({ time: Math.round(t * 1000) / 1000, dt: 16.667 }); }
  const hiddenAt = Math.round(t * 1000) / 1000;
  const visibleAt = hiddenAt + 10000;
  t = visibleAt + 16.667;
  frames.push({ time: Math.round(t * 1000) / 1000, dt: 10016.667 });
  for (let i = 0; i < 30; i++) { t += 16.667; frames.push({ time: Math.round(t * 1000) / 1000, dt: 16.667 }); }
  const rHidden = createMockReport({
    frames,
    durationMs: Math.round(t),
    events: [
      { kind: 'visibility', time: hiddenAt, state: 'hidden' },
      { kind: 'visibility', time: visibleAt, state: 'visible' }
    ]
  });
  const sHidden = summarize(rHidden, 25);
  assert(sHidden.fps >= 58 && sHidden.fps <= 62, `CJS fps must stay ~60Hz, got ${sHidden.fps}`);
  assert(sHidden.visibleDurationMs < 2000, `CJS visibleDurationMs must exclude hidden span, got ${sHidden.visibleDurationMs}`);
  assert.equal(sHidden.droppedFrames, 0);

  // SEC-R1-004: leading-whitespace formula payloads in exportComparisonCSV
  const comp = compareReports(createMockReport(), createMockReport());
  const csv = exportComparisonCSV(comp, { baselinePage: ' =1+1', currentPage: '\n=1+1' });
  assert(csv.includes("Baseline Page,' =1+1,"), `Expected space-prefixed formula neutralized in CSV, got:\n${csv}`);
  assert(csv.includes('Current Page,"\'\n=1+1",'), `Expected newline-prefixed formula neutralized in CSV, got:\n${csv}`);
});

test('Falsification (ARB-PR58-004): motionscope/compare.cjs exports sanitizeCSVCell matching ESM compare.js', () => {
  const compareMod = require('../compare.cjs');
  assert.equal(typeof compareMod.sanitizeCSVCell, 'function', 'compare.cjs must export sanitizeCSVCell');
  assert.equal(compareMod.sanitizeCSVCell('=1+1'), "'=1+1");
  assert.equal(compareMod.sanitizeCSVCell(' =1+1'), "' =1+1");
  assert.equal(compareMod.sanitizeCSVCell('a,b'), '"a,b"');
  assert.equal(compareMod.sanitizeCSVCell(null), '');
});

test('Falsification (SCI-0605): compareReports and exportComparisonCSV include LoAF deltas, badges, and CSV row (CJS)', () => {
  const before = createMockReport({
    events: [
      { kind: 'loaf', time: 100, duration: 80 },
      { kind: 'loaf', time: 200, duration: 70 },
      { kind: 'loaf', time: 300, duration: 60 },
      { kind: 'loaf', time: 400, duration: 90 }
    ]
  });
  const after = createMockReport({
    events: [
      { kind: 'loaf', time: 100, duration: 80 }
    ]
  });
  const cmp = compareReports(before, after);
  assert.equal(cmp.deltas.loafs, -3, 'deltas.loafs must equal 1 - 4 = -3');
  assert.equal(cmp.badges.loafs, 'improved', 'badges.loafs must be improved when LoAF count decreases');
  const csv = exportComparisonCSV(cmp);
  assert.match(csv, /Long Animation Frames \(LoAF\),4,1,'-3,improved/, 'exportComparisonCSV must include LoAF row with baseline, current, delta, and badge');
});


