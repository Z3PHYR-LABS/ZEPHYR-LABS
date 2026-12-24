'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const { summarize, validateReport } = require('../metrics.cjs');
const { compareReports, exportComparisonCSV } = require('../compare.cjs');

test('MotionScope Challenge Fixture (motionscope-7): jank.html exists and is valid HTML', () => {
  const fixturePath = path.join(__dirname, 'fixtures', 'jank.html');
  assert(fs.existsSync(fixturePath), 'jank.html fixture must exist');
  const content = fs.readFileSync(fixturePath, 'utf8');
  assert(content.includes('MotionScope Challenge Fixture'), 'Fixture must contain title');
  assert(content.includes('btn-jank-heavy'), 'Fixture must contain heavy jank control');
  assert(content.includes('btn-thrash'), 'Fixture must contain layout thrashing control');
});

test('MotionScope Challenge Falsification: before/after capture comparison and portable reporting', () => {
  // Baseline (janky run)
  const jankyReport = {
    schemaVersion: 1,
    page: 'http://localhost/jank.html',
    recordedAt: new Date().toISOString(),
    durationMs: 2000,
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames: Array.from({ length: 60 }, (_, i) => ({
      time: i * 33.3,
      dt: i % 2 === 0 ? 16.7 : 50.0 // dropped frames & jank
    })),
    events: [
      { kind: 'longtask', time: 500, duration: 120 },
      { kind: 'layout-shift', time: 800, value: 0.25 }
    ],
    animations: [],
    support: { longtask: true, 'layout-shift': true },
    truncated: false,
    endReason: 'user',
    overhead: { instrumentationMs: 0.2, avgFrameOverheadMs: 0.03, overheadPercent: 0.1, sampleCount: 60 }
  };

  // Optimized (after fix run)
  const optimizedReport = {
    schemaVersion: 1,
    page: 'http://localhost/jank.html',
    recordedAt: new Date().toISOString(),
    durationMs: 2000,
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames: Array.from({ length: 120 }, (_, i) => ({
      time: i * 16.67,
      dt: 16.67 // steady 60Hz
    })),
    events: [],
    animations: [],
    support: { longtask: true, 'layout-shift': true },
    truncated: false,
    endReason: 'user',
    overhead: { instrumentationMs: 0.15, avgFrameOverheadMs: 0.02, overheadPercent: 0.08, sampleCount: 120 }
  };

  const jankySummary = summarize(jankyReport);
  const optimizedSummary = summarize(optimizedReport);

  assert(jankySummary.slow > optimizedSummary.slow, 'Janky report should have more slow intervals');
  assert(jankySummary.droppedFrames > optimizedSummary.droppedFrames, 'Janky report should have more dropped frames');

  const comparison = compareReports(jankyReport, optimizedReport);
  assert(comparison, 'Comparison object must be generated');
  assert.equal(comparison.badges.fps, 'improved');
  assert.equal(comparison.badges.droppedFrames, 'improved');

  const csv = exportComparisonCSV(comparison);
  assert(typeof csv === 'string' && csv.length > 0, 'Exported CSV report must be non-empty');
  assert(csv.includes('Metric'), 'CSV must contain Metric header');
});
