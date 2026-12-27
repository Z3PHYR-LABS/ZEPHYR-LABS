import assert from 'node:assert/strict';
import test from 'node:test';

import {
  compareReports,
  exportComparisonCSV,
  sanitizeCSVCell,
  benchmarkRecorderOverhead,
  calculateOverheadMetrics
} from '../extension/compare.js';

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

test('compareReports computes accurate summary deltas and directional badges (ESM)', () => {
  const baseline = createMockReport({
    frames: [
      { time: 16.7, dt: 16.7 },
      { time: 66.7, dt: 50.0 },
      { time: 83.3, dt: 16.6 },
      { time: 150.0, dt: 66.7 }
    ],
    durationMs: 150
  });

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
  assert(comparison);
  assert(comparison.deltas.fps > 0);
  assert.equal(comparison.badges.fps, 'improved');
  assert(comparison.deltas.slow < 0);
  assert.equal(comparison.badges.slow, 'improved');
  assert(comparison.deltas.p95 < 0);
  assert.equal(comparison.badges.p95, 'improved');
  assert(comparison.deltas.droppedFrames < 0);
  assert.equal(comparison.badges.droppedFrames, 'improved');
  assert.equal(comparison.cadenceMismatch, false);
});

test('compareReports detects and warns on display cadence mismatch (ESM)', () => {
  const report60 = createMockReport({
    frames: Array.from({ length: 60 }, (_, i) => ({ time: (i + 1) * 16.67, dt: 16.67 })),
    durationMs: 1000
  });
  const report120 = createMockReport({
    frames: Array.from({ length: 120 }, (_, i) => ({ time: (i + 1) * 8.33, dt: 8.33 })),
    durationMs: 1000
  });

  const comparison = compareReports(report60, report120);
  assert.equal(comparison.cadenceMismatch, true);
  assert(comparison.cadenceWarning.includes('60 Hz') && comparison.cadenceWarning.includes('120 Hz'));
});

test('getFramePair supports both time and progress alignment (ESM)', () => {
  const reportA = createMockReport({
    frames: [
      { time: 100, dt: 16.6 },
      { time: 200, dt: 100.0 },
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
  const pairTime = comp.getFramePair(200, 'time');
  assert.equal(pairTime.baselineFrame.time, 200);
  assert.equal(pairTime.baselineFrame.dt, 100.0);
  assert.equal(pairTime.currentFrame.time, 200);
  assert.equal(pairTime.currentFrame.dt, 16.7);
  assert.equal(pairTime.status, 'improvement');

  const pairProg = comp.getFramePair(0.5, 'progress');
  assert(pairProg.baselineFrame);
  assert(pairProg.currentFrame);
  assert.equal(typeof pairProg.deltaDt, 'number');

  const pairMid = comp.getFramePair(450, 'time');
  assert.equal(pairMid.currentIndex, 1);
});

test('exportComparisonCSV produces RFC 4180 output and protects against Formula Injection (ESM)', () => {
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
    baselinePage: '+12345-inject',
    currentPage: '=cmd|"/c calc"!A0'
  });

  assert(csv.includes('\r\n'));
  assert(csv.includes("Baseline Page,'+12345-inject"));
  assert(csv.includes('Current Page,"\'=cmd'));
  assert(csv.includes('Metric,Baseline,Current,Delta,Status'));
});

test('calculateOverheadMetrics and benchmarkRecorderOverhead bound instrumentation cost (ESM)', () => {
  const overhead = calculateOverheadMetrics({
    instrumentationMs: 10.0,
    sampleCount: 500
  }, 8000);

  assert.equal(overhead.sampleCount, 500);
  assert.equal(overhead.totalInstrumentationMs, 10.0);
  assert(overhead.avgFrameOverheadMs < 0.05);
  assert.equal(overhead.status, 'negligible');

  const bench = benchmarkRecorderOverhead(200);
  assert.equal(bench.iterations, 200);
  assert(bench.avgCostMs < 0.2);
  assert.equal(bench.pass, true);
});

test('controller-level frame selection at 50% for equal- and unequal-duration captures across time and progress alignments (ESM)', () => {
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

test('Falsification (SEC-R1-004): compare sanitizeCSVCell neutralizes leading-whitespace formula payloads (ESM)', () => {
  assert.equal(sanitizeCSVCell(' =1+1'), "' =1+1");
  assert.equal(sanitizeCSVCell('\n=1+1'), '"\'\n=1+1"');
});

test('Falsification (SCI-0605): compareReports and exportComparisonCSV include LoAF deltas, badges, and CSV row (ESM)', () => {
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
  assert.equal(cmp.deltas.loafs, -3, 'ESM deltas.loafs must equal 1 - 4 = -3');
  assert.equal(cmp.badges.loafs, 'improved', 'ESM badges.loafs must be improved when LoAF count decreases');
  const csv = exportComparisonCSV(cmp);
  assert.match(csv, /Long Animation Frames \(LoAF\),4,1,'-3,improved/, 'ESM exportComparisonCSV must include LoAF row with baseline, current, delta, and badge');
});
