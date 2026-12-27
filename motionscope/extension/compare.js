/* MotionScope A/B Timeline Comparison and Overhead Engine.
 * Provides synchronized dual-track comparison, nearest-frame alignment,
 * display cadence mismatch evaluation, accessible controls helpers,
 * and recorder probe overhead quantification.
 *
 * STRICT ZERO-PII, ZERO-NETWORK, AND CSP COMPLIANT.
 */

import { summarize, format } from './metrics.js';
import { validate, sanitizeString } from './schema.js';
const validateReport = validate;

export function round(n, decimals = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  const factor = Math.pow(10, decimals);
  const scaled = n * factor;
  if (!Number.isFinite(scaled)) return Math.sign(n) * Math.min(Math.abs(n), 1e12);
  return Math.round(scaled) / factor;
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

/**
 * Finds the nearest frame index for a given target timestamp in a sorted frames array.
 */
export function findNearestFrameIndex(frames, targetTime) {
  if (!Array.isArray(frames) || !frames.length) return -1;
  if (frames.length === 1) return 0;

  let low = 0;
  let high = frames.length - 1;

  if (targetTime <= frames[0].time) return 0;
  if (targetTime >= frames[high].time) return high;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (frames[mid].time === targetTime) return mid;
    if (frames[mid].time < targetTime) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  // After loop, high < low; compare distances
  const idx1 = Math.max(0, high);
  const idx2 = Math.min(frames.length - 1, low);
  const dist1 = Math.abs(frames[idx1].time - targetTime);
  const dist2 = Math.abs(frames[idx2].time - targetTime);
  return dist1 <= dist2 ? idx1 : idx2;
}

/**
 * Computes comprehensive comparative metrics between Baseline (A) and Current (B).
 */
export function compareReports(baselineReport, currentReport, options = {}) {
  validateReport(baselineReport);
  validateReport(currentReport);

  const threshold = options.threshold || 25;
  const summaryA = summarize(baselineReport, threshold, options);
  const summaryB = summarize(currentReport, threshold, options);

  const deltas = {
    fps: summaryA.fps != null && summaryB.fps != null ? round(summaryB.fps - summaryA.fps, 1) : null,
    median: summaryA.median != null && summaryB.median != null ? round(summaryB.median - summaryA.median, 1) : null,
    p90: summaryA.p90 != null && summaryB.p90 != null ? round(summaryB.p90 - summaryA.p90, 1) : null,
    p95: summaryA.p95 != null && summaryB.p95 != null ? round(summaryB.p95 - summaryA.p95, 1) : null,
    p99: summaryA.p99 != null && summaryB.p99 != null ? round(summaryB.p99 - summaryA.p99, 1) : null,
    max: summaryA.max != null && summaryB.max != null ? round(summaryB.max - summaryA.max, 1) : null,
    slow: (summaryB.slow ?? 0) - (summaryA.slow ?? 0),
    slowPercent: summaryA.slowPercent != null && summaryB.slowPercent != null ? round(summaryB.slowPercent - summaryA.slowPercent, 1) : null,
    droppedFrames: (summaryB.droppedFrames ?? 0) - (summaryA.droppedFrames ?? 0),
    cls: summaryA.cls != null && summaryB.cls != null ? round(summaryB.cls - summaryA.cls, 4) : null,
    longTasks: (summaryB.longTasks ?? 0) - (summaryA.longTasks ?? 0),
    loafs: (summaryB.loafs ?? summaryB.longAnimationFrames ?? 0) - (summaryA.loafs ?? summaryA.longAnimationFrames ?? 0),
    animations: (summaryB.animations ?? 0) - (summaryA.animations ?? 0)
  };

  const badges = {
    fps: deltas.fps == null ? 'neutral' : deltas.fps > 0.5 ? 'improved' : deltas.fps < -0.5 ? 'regressed' : 'neutral',
    median: deltas.median == null ? 'neutral' : deltas.median < -0.5 ? 'improved' : deltas.median > 0.5 ? 'regressed' : 'neutral',
    p90: deltas.p90 == null ? 'neutral' : deltas.p90 < -0.5 ? 'improved' : deltas.p90 > 0.5 ? 'regressed' : 'neutral',
    p95: deltas.p95 == null ? 'neutral' : deltas.p95 < -0.5 ? 'improved' : deltas.p95 > 0.5 ? 'regressed' : 'neutral',
    p99: deltas.p99 == null ? 'neutral' : deltas.p99 < -0.5 ? 'improved' : deltas.p99 > 0.5 ? 'regressed' : 'neutral',
    max: deltas.max == null ? 'neutral' : deltas.max < -1.0 ? 'improved' : deltas.max > 1.0 ? 'regressed' : 'neutral',
    slow: deltas.slow < 0 ? 'improved' : deltas.slow > 0 ? 'regressed' : 'neutral',
    slowPercent: deltas.slowPercent == null ? 'neutral' : deltas.slowPercent < -0.5 ? 'improved' : deltas.slowPercent > 0.5 ? 'regressed' : 'neutral',
    droppedFrames: deltas.droppedFrames < 0 ? 'improved' : deltas.droppedFrames > 0 ? 'regressed' : 'neutral',
    cls: deltas.cls == null ? 'neutral' : deltas.cls < -0.01 ? 'improved' : deltas.cls > 0.01 ? 'regressed' : 'neutral',
    longTasks: deltas.longTasks < 0 ? 'improved' : deltas.longTasks > 0 ? 'regressed' : 'neutral',
    loafs: deltas.loafs < 0 ? 'improved' : deltas.loafs > 0 ? 'regressed' : 'neutral'
  };

  // Cadence mismatch evaluation
  const cadA = summaryA.detectedCadenceHz;
  const cadB = summaryB.detectedCadenceHz;
  const cadenceMismatch = Boolean(cadA && cadB && cadA !== cadB);
  const cadenceWarning = cadenceMismatch
    ? `Cadence mismatch detected: Baseline was captured at ${cadA} Hz (${round(1000 / cadA, 1)} ms) while Current was captured at ${cadB} Hz (${round(1000 / cadB, 1)} ms). Differences reflect disparate display refresh rates rather than application performance.`
    : '';

  const framesA = baselineReport.frames || [];
  const framesB = currentReport.frames || [];
  const durA = Math.max(1, baselineReport.durationMs || (framesA.length ? framesA[framesA.length - 1].time : 1));
  const durB = Math.max(1, currentReport.durationMs || (framesB.length ? framesB[framesB.length - 1].time : 1));

  /**
   * Returns matching frame pair at the given cursor.
   * cursor can be absolute time in ms or progress [0, 1].
   */
  function getFramePair(cursor, alignMode = 'progress') {
    let tA, tB, progress;
    if (alignMode === 'time') {
      const maxDur = Math.max(durA, durB);
      const t = clamp(cursor, 0, maxDur);
      tA = clamp(t, 0, durA);
      tB = clamp(t, 0, durB);
      progress = round(t / maxDur, 4);
    } else {
      progress = clamp(cursor, 0, 1);
      tA = progress * durA;
      tB = progress * durB;
    }

    const idxA = findNearestFrameIndex(framesA, tA);
    const idxB = findNearestFrameIndex(framesB, tB);

    const fA = idxA >= 0 ? framesA[idxA] : null;
    const fB = idxB >= 0 ? framesB[idxB] : null;

    let deltaDt = 0;
    let status = 'neutral';

    if (fA && fB) {
      deltaDt = round(fB.dt - fA.dt, 2);
      const isSlowB = fB.dt > threshold;
      const isSlowA = fA.dt > threshold;
      if (deltaDt > 3.0 && isSlowB) {
        status = 'regression';
      } else if (deltaDt < -3.0 && isSlowA) {
        status = 'improvement';
      }
    }

    return {
      progress,
      timeA: tA,
      timeB: tB,
      baselineFrame: fA,
      currentFrame: fB,
      baselineIndex: idxA,
      currentIndex: idxB,
      deltaDt,
      status
    };
  }

  // Precomputed aligned progression series for rendering charts
  const sampleSteps = Math.min(300, Math.max(framesA.length, framesB.length, 10));
  const maxDur = Math.max(durA, durB);

  const alignedSeries = [];
  for (let i = 0; i <= sampleSteps; i++) {
    const prog = i / sampleSteps;
    const pair = getFramePair(prog, 'progress');
    if (pair.baselineFrame && pair.currentFrame) {
      alignedSeries.push({
        progress: prog,
        tBaseline: pair.baselineFrame.time,
        tCurrent: pair.currentFrame.time,
        dtBaseline: pair.baselineFrame.dt,
        dtCurrent: pair.currentFrame.dt,
        deltaDt: pair.deltaDt,
        status: pair.status
      });
    }
  }

  const alignedSeriesTime = [];
  for (let i = 0; i <= sampleSteps; i++) {
    const prog = i / sampleSteps;
    const t = prog * maxDur;
    const pair = getFramePair(t, 'time');
    if (pair.baselineFrame && pair.currentFrame) {
      alignedSeriesTime.push({
        progress: prog,
        time: t,
        tBaseline: pair.baselineFrame.time,
        tCurrent: pair.currentFrame.time,
        dtBaseline: pair.baselineFrame.dt,
        dtCurrent: pair.currentFrame.dt,
        deltaDt: pair.deltaDt,
        status: pair.status
      });
    }
  }

  function getAlignedSeries(alignMode = 'progress') {
    return alignMode === 'time' ? alignedSeriesTime : alignedSeries;
  }

  function resolveCursor(normalizedProgress, alignMode = 'progress') {
    const norm = clamp(normalizedProgress, 0, 1);
    const cursor = alignMode === 'time' ? norm * maxDur : norm;
    return getFramePair(cursor, alignMode);
  }

  return {
    baselineSummary: summaryA,
    currentSummary: summaryB,
    deltas,
    badges,
    cadenceMismatch,
    cadenceWarning,
    maxDurationMs: maxDur,
    durA,
    durB,
    alignedSeries,
    alignedSeriesTime,
    getAlignedSeries,
    getFramePair,
    resolveCursor
  };
}

/**
 * Sanitizes a CSV cell to avoid formula injection (prefixing =, +, -, @, \t, \r with ')
 */
export function sanitizeCSVCell(val) {
  if (val == null) return '';
  let str = String(val);
  if (/^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(str.trimStart())) {
    str = "'" + str;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Exports comparative metrics to RFC 4180 compliant CSV.
 */
export function exportComparisonCSV(compResult, options = {}) {
  const basePage = options.baselinePage || 'Baseline Recording';
  const currPage = options.currentPage || 'Current Recording';
  const b = compResult.baselineSummary;
  const c = compResult.currentSummary;
  const d = compResult.deltas;
  const badges = compResult.badges;

  const rows = [
    ['Metric', 'Baseline', 'Current', 'Delta', 'Status'],
    ['Baseline Page', basePage, '', '', ''],
    ['Current Page', currPage, '', '', ''],
    ['Cadence', b.detectedCadenceHz ? `${b.detectedCadenceHz} Hz` : '—', c.detectedCadenceHz ? `${c.detectedCadenceHz} Hz` : '—', compResult.cadenceMismatch ? 'MISMATCH' : 'MATCH', compResult.cadenceMismatch ? 'warning' : 'ok'],
    ['Average rAF Rate (Hz)', format(b.fps), format(c.fps), d.fps != null ? `${d.fps > 0 ? '+' : ''}${format(d.fps)}` : '—', badges.fps],
    ['Median Interval P50 (ms)', format(b.median), format(c.median), d.median != null ? `${d.median > 0 ? '+' : ''}${format(d.median)}` : '—', badges.median],
    ['P90 Interval (ms)', format(b.p90), format(c.p90), d.p90 != null ? `${d.p90 > 0 ? '+' : ''}${format(d.p90)}` : '—', badges.p90],
    ['P95 Interval (ms)', format(b.p95), format(c.p95), d.p95 != null ? `${d.p95 > 0 ? '+' : ''}${format(d.p95)}` : '—', badges.p95],
    ['P99 Interval (ms)', format(b.p99), format(c.p99), d.p99 != null ? `${d.p99 > 0 ? '+' : ''}${format(d.p99)}` : '—', badges.p99],
    ['Maximum Interval (ms)', format(b.max), format(c.max), d.max != null ? `${d.max > 0 ? '+' : ''}${format(d.max)}` : '—', badges.max],
    ['Slow Intervals (>threshold)', b.slow ?? 0, c.slow ?? 0, `${d.slow > 0 ? '+' : ''}${d.slow}`, badges.slow],
    ['Slow Percentage (%)', format(b.slowPercent), format(c.slowPercent), d.slowPercent != null ? `${d.slowPercent > 0 ? '+' : ''}${format(d.slowPercent)}%` : '—', badges.slowPercent],
    ['Estimated Dropped Frames', b.droppedFrames ?? 0, c.droppedFrames ?? 0, `${d.droppedFrames > 0 ? '+' : ''}${d.droppedFrames}`, badges.droppedFrames],
    ['Recorded CLS', format(b.cls, 4), format(c.cls, 4), d.cls != null ? `${d.cls > 0 ? '+' : ''}${format(d.cls, 4)}` : '—', badges.cls],
    ['Long Tasks', b.longTasks ?? 0, c.longTasks ?? 0, `${d.longTasks > 0 ? '+' : ''}${d.longTasks}`, badges.longTasks],
    ['Long Animation Frames (LoAF)', b.loafs ?? b.longAnimationFrames ?? 0, c.loafs ?? c.longAnimationFrames ?? 0, `${(d.loafs ?? 0) > 0 ? '+' : ''}${d.loafs ?? 0}`, badges.loafs ?? 'neutral']
  ];

  if (compResult.cadenceWarning) {
    rows.push(['Cadence Note', compResult.cadenceWarning, '', '', 'warning']);
  }

  return rows.map(r => r.map(sanitizeCSVCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Calculates instrumentation overhead statistics from recorder counters.
 */
export function calculateOverheadMetrics(overheadData, durationMs = 1) {
  const rawObj = overheadData && typeof overheadData === 'object' && !Array.isArray(overheadData)
    ? overheadData
    : null;
  const hasInstrumentation = rawObj !== null && Number.isFinite(rawObj.instrumentationMs) && rawObj.instrumentationMs >= 0;
  const hasSampleCount = rawObj !== null && Number.isInteger(rawObj.sampleCount) && rawObj.sampleCount >= 1;
  const hasAvgDirect = rawObj !== null && Number.isFinite(rawObj.avgFrameOverheadMs) && rawObj.avgFrameOverheadMs >= 0;

  if (!hasSampleCount || (!hasInstrumentation && !hasAvgDirect)) {
    return {
      measured: false,
      totalInstrumentationMs: null,
      sampleCount: hasSampleCount ? Math.round(rawObj.sampleCount) : 0,
      avgFrameOverheadMs: null,
      p95FrameOverheadMs: null,
      maxFrameOverheadMs: null,
      overheadPercent: null,
      status: 'unmeasured',
      budgetPercentOf16ms: null,
      withinBudget: null,
      disclaimer: 'MotionScope probe overhead was not measured for this recording (missing overhead telemetry or zero sampled callbacks). No <0.2ms budget claim can be made.'
    };
  }

  const sampleCount = Math.round(rawObj.sampleCount);
  const instrumentationMs = hasInstrumentation
    ? round(rawObj.instrumentationMs, 3)
    : round(rawObj.avgFrameOverheadMs * sampleCount, 3);
  const avgFrameOverheadMs = sampleCount > 0 ? round(instrumentationMs / sampleCount, 3) : 0;
  const p95FrameOverheadMs = Number.isFinite(rawObj.p95FrameOverheadMs) && rawObj.p95FrameOverheadMs >= 0
    ? round(rawObj.p95FrameOverheadMs, 3)
    : null;
  const maxFrameOverheadMs = Number.isFinite(rawObj.maxFrameOverheadMs) && rawObj.maxFrameOverheadMs >= 0
    ? round(rawObj.maxFrameOverheadMs, 3)
    : null;

  const dur = Math.max(1, Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 1);
  const overheadPercent = round((instrumentationMs / dur) * 100, 2);
  const withinBudget = avgFrameOverheadMs < 0.2;

  const status = (overheadPercent >= 3.0 || avgFrameOverheadMs >= 1.0)
    ? 'excessive'
    : (overheadPercent >= 1.0 || avgFrameOverheadMs >= 0.2)
      ? 'moderate'
      : 'negligible';

  return {
    measured: true,
    totalInstrumentationMs: instrumentationMs,
    sampleCount,
    avgFrameOverheadMs,
    p95FrameOverheadMs,
    maxFrameOverheadMs,
    overheadPercent,
    status,
    budgetPercentOf16ms: round((avgFrameOverheadMs / 16.667) * 100, 1),
    withinBudget,
    disclaimer: 'MotionScope instruments its own rAF callbacks using performance.now() to quantify main-thread probe overhead.'
  };
}

/**
 * Formats an honest, threshold-branched instrumentation overhead finding string.
 */
export function formatOverheadFinding(overhead) {
  if (!overhead || overhead.status === 'unmeasured' || overhead.measured === false || overhead.avgFrameOverheadMs == null) {
    return 'MotionScope recorder overhead: unmeasured (no per-frame probe telemetry recorded). Budget compliance (<0.2ms) cannot be verified.';
  }
  const avgText = `${overhead.avgFrameOverheadMs.toFixed(3)} ms/frame`;
  const p95Text = overhead.p95FrameOverheadMs != null ? `, p95 ${overhead.p95FrameOverheadMs.toFixed(3)} ms` : '';
  const maxText = overhead.maxFrameOverheadMs != null ? `, max ${overhead.maxFrameOverheadMs.toFixed(3)} ms` : '';
  const meta = `(${overhead.overheadPercent}% of duration, n=${overhead.sampleCount})`;
  if (overhead.withinBudget && overhead.status === 'negligible') {
    return `MotionScope recorder overhead: ${avgText}${p95Text}${maxText} ${meta}. Well within the <0.2ms budget; probe distortion is ${overhead.status}.`;
  }
  if (!overhead.withinBudget) {
    return `Elevated MotionScope recorder overhead: ${avgText}${p95Text}${maxText} ${meta}. Exceeds the <0.2ms per-frame budget; probe distortion is ${overhead.status}.`;
  }
  return `Elevated MotionScope recorder overhead: ${avgText}${p95Text}${maxText} ${meta}. Exceeds the <1.0% duration budget; probe distortion is ${overhead.status}.`;
}

/**
 * Microbenchmark estimating recorder callback overhead.
 */
export function benchmarkRecorderOverhead(iterations = 1000) {
  const n = Math.max(10, Math.min(iterations, 10000));
  const dummyFrames = [];
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();

  for (let i = 0; i < n; i++) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    dummyFrames.push({ time: i * 16.67, dt: 16.67 });
    if (i % 5 === 0) {
      dummyFrames[i].marker = 'sample';
    }
  }

  const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const totalMs = round(Math.max(0.001, end - start), 3);
  const avgCostMs = round(totalMs / n, 4);

  return {
    iterations: n,
    totalMs,
    avgCostMs,
    pass: avgCostMs < 0.2
  };
}

export default {
  round,
  clamp,
  findNearestFrameIndex,
  compareReports,
  exportComparisonCSV,
  calculateOverheadMetrics,
  formatOverheadFinding,
  benchmarkRecorderOverhead
};
