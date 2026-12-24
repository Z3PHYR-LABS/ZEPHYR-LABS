import assert from 'node:assert/strict';
import test from 'node:test';

import {
  compareReports,
  exportComparisonCSV,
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
