/* Pure metrics, shared by report, export engines, and tests. */
import { validate, migrate, MotionScopeSchema } from './schema.js';

export const SUPPORTED_CADENCES = [60, 75, 90, 120, 144, 165, 240];

export const CADENCE_INTERVALS = {
  60: 1000 / 60,       // 16.667 ms
  75: 1000 / 75,       // 13.333 ms
  90: 1000 / 90,       // 11.111 ms
  120: 1000 / 120,     // 8.333 ms
  144: 1000 / 144,     // 6.944 ms
  165: 1000 / 165,     // 6.061 ms
  240: 1000 / 240      // 4.167 ms
};

/**
 * Standard NIST / R-7 linear interpolation percentile calculation.
 * Safe against non-finite values, empty arrays, and out-of-range p values.
 */
export function percentile(values, p) {
  if (!Array.isArray(values) || !values.length) return null;
  if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) return null;

  const valid = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      valid.push(v);
    }
  }
  if (!valid.length) return null;
  if (valid.length === 1) return valid[0];

  valid.sort((x, y) => x - y);
  const index = (valid.length - 1) * p;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  const raw = valid[lo] + (valid[hi] - valid[lo]) * (index - lo);
  return Math.round(raw * 1e6) / 1e6;
}

/**
 * Computes multiple percentiles in a single O(N log N) sort pass.
 */
export function percentiles(values, pList = [0.5, 0.75, 0.9, 0.95, 0.99]) {
  if (!Array.isArray(values) || !values.length) return {};
  const valid = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      valid.push(v);
    }
  }
  if (!valid.length) return {};
  valid.sort((x, y) => x - y);

  const result = {};
  for (const p of pList) {
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) continue;
    const key = `p${Math.round(p * 100)}`;
    if (valid.length === 1) {
      result[key] = valid[0];
      continue;
    }
    const index = (valid.length - 1) * p;
    const lo = Math.floor(index);
    const hi = Math.ceil(index);
    const raw = valid[lo] + (valid[hi] - valid[lo]) * (index - lo);
    result[key] = Math.round(raw * 1e6) / 1e6;
  }
  return result;
}

/**
 * Detects display refresh rate cadence (60, 75, 90, 120, 144, 165, 240 Hz),
 * evaluates discrete vsync harmonic alignment, and identifies Variable Refresh Rate (VRR).
 */
export function detectCadence(framesOrIntervals, options = {}) {
  const items = Array.isArray(framesOrIntervals) ? framesOrIntervals : [];
  const intervals = [];
  for (let i = 0; i < items.length; i++) {
    const val = typeof items[i] === 'number' ? items[i] : items[i]?.dt;
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      intervals.push(val);
    }
  }

  if (!intervals.length) {
    return {
      cadenceHz: null,
      nominalIntervalMs: null,
      confidence: 0,
      isLikelyVRR: false,
      vrrCaveat: ''
    };
  }

  const med = percentile(intervals, 0.5);

  // Group observed intervals into clusters to identify discrete harmonic peaks
  const sorted = [...intervals].sort((a, b) => a - b);
  const clusters = [];
  let cur = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const val = sorted[i];
    const prev = sorted[i - 1];
    if (val - prev <= Math.max(1.0, prev * 0.08)) {
      cur.push(val);
    } else {
      clusters.push(cur);
      cur = [val];
    }
  }
  clusters.push(cur);

  const clusterSummaries = clusters.map(c => ({
    center: percentile(c, 0.5),
    count: c.length,
    weight: c.length / intervals.length
  }));

  // Filter significant clusters: at least 3% of intervals or at least 2 frames
  const minCount = intervals.length >= 10 ? Math.max(2, Math.floor(intervals.length * 0.03)) : 1;
  const sigClusters = clusterSummaries.filter(c => c.count >= minCount);
  const activeClusters = sigClusters.length > 0 ? sigClusters : clusterSummaries;

  // Fit fundamental cadence across supported cadences
  // Criteria:
  // 1. No significant cluster should have k = center / nominal < 0.72 (sub-harmonic faster than display)
  // 2. Fundamental interval (m = 1) should be represented among clusters
  // 3. Minimize weighted harmonic deviation: sum(weight * |k - round(k)|)
  let bestCadence = 60;
  let lowestHarmonicError = Infinity;
  let bestHasFundamental = false;

  for (const cad of SUPPORTED_CADENCES) {
    const nominal = CADENCE_INTERVALS[cad];

    // Check for sub-harmonics significantly faster than candidate nominal interval
    let hasSubHarmonic = false;
    for (let j = 0; j < activeClusters.length; j++) {
      if (activeClusters[j].center < nominal * 0.72) {
        hasSubHarmonic = true;
        break;
      }
    }
    if (hasSubHarmonic) continue;

    let hasFundamental = false;
    let weightedDev = 0;

    for (let j = 0; j < activeClusters.length; j++) {
      const cl = activeClusters[j];
      const k = cl.center / nominal;
      const m = Math.round(k);
      const dev = Math.abs(k - m);
      weightedDev += cl.weight * dev;
      if (m === 1 && dev <= 0.2) {
        hasFundamental = true;
      }
    }

    let isBetter = false;
    if (hasFundamental && !bestHasFundamental) {
      isBetter = true;
    } else if (hasFundamental === bestHasFundamental) {
      if (weightedDev < lowestHarmonicError - 0.02) {
        isBetter = true;
      } else if (Math.abs(weightedDev - lowestHarmonicError) <= 0.02) {
        const diffCurrent = Math.abs(med - nominal);
        const diffBest = Math.abs(med - CADENCE_INTERVALS[bestCadence]);
        if (diffCurrent < diffBest) {
          isBetter = true;
        }
      }
    }

    if (isBetter) {
      lowestHarmonicError = weightedDev;
      bestHasFundamental = hasFundamental;
      bestCadence = cad;
    }
  }

  if (lowestHarmonicError === Infinity) {
    let minDiff = Infinity;
    for (const cad of SUPPORTED_CADENCES) {
      const nominal = CADENCE_INTERVALS[cad];
      const diff = Math.abs(med - nominal);
      if (diff < minDiff) {
        minDiff = diff;
        bestCadence = cad;
      }
    }
  }

  const nominalIntervalMs = CADENCE_INTERVALS[bestCadence];

  // Evaluate VRR: check whether intervals continuously deviate from integer vsync harmonics
  let harmonicDevSum = 0;
  let count = 0;
  let varianceSum = 0;
  for (let i = 0; i < intervals.length; i++) {
    const dt = intervals[i];
    const k = dt / nominalIntervalMs;
    const dev = Math.abs(k - Math.round(k));
    harmonicDevSum += dev;
    varianceSum += Math.abs(dt - med);
    count++;
  }

  const avgDev = count > 0 ? harmonicDevSum / count : 0;
  const avgVariance = count > 0 ? varianceSum / count : 0;
  const isLikelyVRR = count >= 30 && avgDev > 0.16 && avgVariance > 1.0;

  const vrrCaveat = isLikelyVRR
    ? 'Variable Refresh Rate (VRR) / ProMotion display detected: frame intervals vary dynamically without fixed vsync locking. Frame intervals between 8.3ms and 16.7ms reflect adaptive display timing rather than dropped compositor frames.'
    : '';

  const confidence = lowestHarmonicError !== Infinity
    ? Math.max(0, Math.min(1, Math.round((1 - lowestHarmonicError / 0.5) * 1000) / 1000))
    : Math.max(0, 1 - Math.abs(med - nominalIntervalMs) / nominalIntervalMs);

  return {
    cadenceHz: bestCadence,
    nominalIntervalMs: Math.round(nominalIntervalMs * 1000) / 1000,
    confidence,
    isLikelyVRR,
    vrrCaveat
  };
}

/**
 * Isolates contiguous visible frame intervals and segregates hidden tab pauses.
 * Prevents inactive background intervals from depressing visible rAF rate.
 */
export function segmentVisibleIntervals(report, options = {}) {
  const gapThresholdMs = options.gapThresholdMs || 500;
  const frames = Array.isArray(report?.frames) ? report.frames : [];
  const events = Array.isArray(report?.events) ? report.events : [];

  const hiddenGaps = [];
  const visibleSegments = [];

  // 1. Process explicit visibilitychange events
  const visEvents = events
    .filter(e => e.kind === 'visibility')
    .sort((a, b) => a.time - b.time);

  let currentlyHidden = false;
  let hideStart = null;

  for (const v of visEvents) {
    if (v.state === 'hidden' && !currentlyHidden) {
      currentlyHidden = true;
      hideStart = v.time;
    } else if (v.state === 'visible' && currentlyHidden) {
      currentlyHidden = false;
      hiddenGaps.push({
        start: hideStart,
        end: v.time,
        durationMs: Math.max(0, v.time - hideStart),
        reason: 'visibility-event'
      });
      hideStart = null;
    }
  }
  if (currentlyHidden && hideStart !== null) {
    const end = report?.durationMs || hideStart;
    hiddenGaps.push({
      start: hideStart,
      end,
      durationMs: Math.max(0, end - hideStart),
      reason: 'visibility-event'
    });
  }

  // Snapshot explicit visibilitychange gaps before adding implicit inactivity gaps
  const visHiddenGaps = hiddenGaps.filter(g => Number.isFinite(g.start) && Number.isFinite(g.end) && g.end > g.start);
  const visibleFrames = visHiddenGaps.length > 0
    ? frames.filter(f => {
        const fStart = f.time - f.dt;
        const fEnd = f.time;
        return !visHiddenGaps.some(g => fStart < g.end && fEnd > g.start);
      })
    : frames;

  // 2. Identify implicit gaps between frames (inactivity/pause without explicit event)
  let currentSegment = null;

  for (let i = 0; i < visibleFrames.length; i++) {
    const f = visibleFrames[i];
    if (i === 0) {
      currentSegment = {
        startIndex: 0,
        endIndex: 0,
        start: f.time,
        end: f.time,
        frameCount: 1,
        sumDt: f.dt
      };
      continue;
    }

    const prev = visibleFrames[i - 1];
    const interFrameGap = f.time - (prev.time + f.dt);
    const insideKnownGap = hiddenGaps.some(g => prev.time < g.end && f.time > g.start);
    const fullyCoveredByKnownGap = hiddenGaps.some(g => g.start <= prev.time + 20 && g.end >= f.time - 20);

    if (interFrameGap > gapThresholdMs || insideKnownGap) {
      if (!fullyCoveredByKnownGap && interFrameGap > gapThresholdMs) {
        hiddenGaps.push({
          start: prev.time,
          end: f.time - f.dt,
          durationMs: interFrameGap,
          reason: 'inactivity-gap'
        });
      }

      if (currentSegment) {
        currentSegment.durationMs = currentSegment.sumDt;
        currentSegment.fps = currentSegment.durationMs > 0 ? (1000 * currentSegment.frameCount) / currentSegment.durationMs : null;
        visibleSegments.push(currentSegment);
      }

      currentSegment = {
        startIndex: i,
        endIndex: i,
        start: f.time,
        end: f.time,
        frameCount: 1,
        sumDt: f.dt
      };
    } else {
      currentSegment.endIndex = i;
      currentSegment.end = f.time;
      currentSegment.frameCount++;
      currentSegment.sumDt += f.dt;
    }
  }

  if (currentSegment) {
    currentSegment.durationMs = currentSegment.sumDt;
    currentSegment.fps = currentSegment.durationMs > 0 ? (1000 * currentSegment.frameCount) / currentSegment.durationMs : null;
    visibleSegments.push(currentSegment);
  }

  // Merge overlapping hidden gaps so totalHiddenDuration never double-counts
  const sortedGaps = [...hiddenGaps]
    .filter(g => Number.isFinite(g.start) && Number.isFinite(g.end) && g.end >= g.start)
    .sort((a, b) => a.start - b.start);
  const mergedGaps = [];
  for (const g of sortedGaps) {
    const prevGap = mergedGaps[mergedGaps.length - 1];
    if (prevGap && g.start <= prevGap.end) {
      prevGap.end = Math.max(prevGap.end, g.end);
      prevGap.durationMs = Math.max(0, prevGap.end - prevGap.start);
      if (prevGap.reason !== g.reason) prevGap.reason = 'combined';
    } else {
      mergedGaps.push({ ...g, durationMs: Math.max(0, g.end - g.start) });
    }
  }

  const totalHiddenDuration = mergedGaps.reduce((sum, g) => sum + g.durationMs, 0);
  const totalVisibleDuration = visibleFrames.reduce((sum, f) => sum + f.dt, 0);

  return {
    visibleDurationMs: totalVisibleDuration,
    hiddenDurationMs: totalHiddenDuration,
    hiddenGaps: mergedGaps,
    visibleSegments,
    visibleFrames,
    excludedHiddenFramesCount: frames.length - visibleFrames.length
  };
}

/**
 * Correlates slow rAF intervals with overlapping Long Tasks and LoAF entries.
 * Adheres strictly to the correlation-not-causality rule.
 */
export function correlateLongTasks(frames, events, options = {}) {
  const threshold = options.threshold || 25;
  const list = [];
  if (!Array.isArray(frames) || !Array.isArray(events)) return list;

  const candidateTasks = events.filter(e => e.kind === 'longtask' || e.kind === 'loaf');

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f.dt <= threshold) continue;

    const frameStart = Math.max(0, f.time - f.dt);
    const frameEnd = f.time;

    const correlated = [];
    let maxOverlap = 0;

    for (let j = 0; j < candidateTasks.length; j++) {
      const task = candidateTasks[j];
      const taskStart = task.time;
      const taskDuration = (typeof task.duration === 'number' && Number.isFinite(task.duration) && task.duration >= 0) ? task.duration : 0;
      const taskEnd = task.time + taskDuration;

      // Check overlap: max(start1, start2) <= min(end1, end2)
      const overlapStart = Math.max(frameStart, taskStart);
      const overlapEnd = Math.min(frameEnd, taskEnd);
      if (overlapStart < overlapEnd) {
        const overlap = overlapEnd - overlapStart;
        maxOverlap = Math.max(maxOverlap, overlap);
        correlated.push({
          kind: task.kind,
          time: task.time,
          duration: task.duration,
          scripts: task.scripts || [],
          overlapMs: Math.round(overlap * 100) / 100
        });
      }
    }

    if (correlated.length > 0) {
      list.push({
        frameIndex: i,
        time: f.time,
        dt: f.dt,
        correlatedEvents: correlated,
        overlapDurationMs: Math.round(maxOverlap * 100) / 100,
        disclaimer: 'Correlated main-thread task: long task / LoAF overlaps the frame interval. Main-thread execution correlates with the observed interval, but this indicates correlation not causality (GPU contention, style/layout, and compositor scheduling may contribute).'
      });
    }
  }

  return list;
}

/**
 * Sanitizes a CSV cell against Formula Injection (CSV / Excel DDE Injection)
 * and wraps according to RFC 4180 rules.
 */
export function sanitizeCSVCell(val) {
  if (val == null) return '';
  let str = String(val);

  // Formula injection defense: prefix with single quote if starting with =, +, -, @, \t, \r
  // or if leading-whitespace-stripped value starts with =, +, -, @ (e.g. ' =1+1', '\n=1+1')
  if (/^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(str.trimStart())) {
    str = "'" + str;
  }

  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Exports frame records to RFC 4180 compliant, formula-injection-safe CSV.
 */
export function exportFramesCSV(report, options = {}) {
  const frames = Array.isArray(report?.frames) ? report.frames : [];
  const cad = detectCadence(frames);
  const threshold = options.threshold || 25;
  const correlations = correlateLongTasks(frames, report?.events || [], { threshold });
  const correlatedIndices = new Set(correlations.map(c => c.frameIndex));

  const rows = [
    ['frame_index', 'timestamp_ms', 'interval_dt_ms', 'target_cadence_hz', 'is_slow', 'is_dropped', 'correlated_longtask'].join(',')
  ];

  const dropBaseMs = cad.nominalIntervalMs
    ? (cad.isLikelyVRR ? Math.max(cad.nominalIntervalMs, 16.7) : cad.nominalIntervalMs)
    : null;
  const dropThresholdMs = dropBaseMs ? dropBaseMs * 1.5 : null;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const isSlow = f.dt > threshold;
    const isDropped = dropThresholdMs !== null ? f.dt > dropThresholdMs : false;
    const hasCorrelated = correlatedIndices.has(i);

    rows.push([
      i,
      f.time,
      f.dt,
      cad.cadenceHz || '—',
      isSlow ? 'true' : 'false',
      isDropped ? 'true' : 'false',
      hasCorrelated ? 'true' : 'false'
    ].map(sanitizeCSVCell).join(','));
  }

  return rows.join('\r\n') + '\r\n';
}

/**
 * Exports summary diagnostic metrics to RFC 4180 compliant CSV.
 */
export function exportSummaryCSV(summary, options = {}) {
  const page = options.page || 'MotionScope Recording';
  const rows = [
    ['Metric', 'Value', 'Unit', 'Notes'],
    ['Page', page, '', ''],
    ['Total Frames', summary.frames ?? '—', 'frames', 'Visible main-thread rAF frames'],
    ['Average rAF Rate', format(summary.fps), 'Hz', 'Visible intervals only; not compositor FPS'],
    ['Detected Cadence', summary.detectedCadenceHz ?? '—', 'Hz', 'Nominal display refresh rate'],
    ['Estimated Dropped Frames', summary.droppedFrames ?? 0, 'frames', 'Missed vsync intervals'],
    ['Median (P50)', format(summary.median), 'ms', 'Frame interval'],
    ['90th Percentile (P90)', format(summary.p90), 'ms', 'Frame interval'],
    ['95th Percentile (P95)', format(summary.p95), 'ms', 'Frame interval'],
    ['99th Percentile (P99)', format(summary.p99), 'ms', 'Frame interval'],
    ['Maximum Interval', format(summary.max), 'ms', 'Worst observed frame interval'],
    ['Slow Intervals', summary.slow ?? 0, 'intervals', `Intervals > threshold ms`],
    ['Slow Percent', format(summary.slowPercent), '%', 'Slow frame percentage'],
    ['Hidden Gaps', summary.hiddenGapsCount ?? 0, 'gaps', 'Paused background/hidden spans'],
    ['Hidden Duration', format(summary.hiddenDurationMs), 'ms', 'Excluded from rAF rate calculation'],
    ['Visible Duration', format(summary.visibleDurationMs), 'ms', 'Active recording span'],
    ['Long Tasks', summary.longTasks ?? 0, 'entries', 'Main-thread longtask entries >= 50ms'],
    ['Long Animation Frames (LoAF)', summary.longAnimationFrames ?? summary.loafs ?? 0, 'entries', 'Main-thread LoAF entries >= 50ms'],
    ['Correlated Slow Frames', summary.correlatedSlowFramesCount ?? 0, 'frames', 'Slow frames overlapping long tasks'],
    ['Recorded CLS', format(summary.cls, 4), '', 'Layout shift in capture window'],
    ['VRR Active', summary.isLikelyVRR ? 'true' : 'false', '', summary.vrrCaveat || 'Fixed display cadence']
  ];

  return rows.map(r => r.map(sanitizeCSVCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Streaming NDJSON serializer: converts report to newline-delimited JSON records.
 */
export function exportNDJSON(report) {
  validateReport(report);
  const lines = [];

  // Metadata record
  lines.push(JSON.stringify({
    type: 'metadata',
    schemaVersion: report.schemaVersion,
    page: report.page,
    recordedAt: report.recordedAt,
    durationMs: report.durationMs,
    viewport: report.viewport,
    support: report.support,
    truncated: !!report.truncated,
    endReason: report.endReason || null
  }));

  // Frame records
  for (let i = 0; i < report.frames.length; i++) {
    const f = report.frames[i];
    lines.push(JSON.stringify({
      type: 'frame',
      index: i,
      time: f.time,
      dt: f.dt
    }));
  }

  // Event records
  for (let i = 0; i < report.events.length; i++) {
    const e = report.events[i];
    lines.push(JSON.stringify({
      type: 'event',
      index: i,
      ...e
    }));
  }

  // Animation records
  for (let i = 0; i < report.animations.length; i++) {
    const a = report.animations[i];
    lines.push(JSON.stringify({
      type: 'animation',
      index: i,
      ...a
    }));
  }

  return lines.join('\n') + '\n';
}

/**
 * Streaming NDJSON deserializer: parses NDJSON string back to exact report schema.
 */
export function parseNDJSON(ndjson) {
  if (typeof ndjson !== 'string' || !ndjson.trim()) {
    throw new Error('Invalid NDJSON payload: string expected');
  }

  const MAX_JSON_BYTES = 8_000_000;
  const MAX_NDJSON_LINES = 250_000;
  const byteLen = typeof Buffer !== 'undefined'
    ? Buffer.byteLength(ndjson, 'utf8')
    : (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(ndjson).length : ndjson.length * 2);
  if (byteLen > MAX_JSON_BYTES) {
    throw new Error(`NDJSON payload exceeds ${MAX_JSON_BYTES} byte limit`);
  }

  const lines = ndjson.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('Empty NDJSON content');
  if (lines.length > MAX_NDJSON_LINES) {
    throw new Error(`NDJSON payload exceeds ${MAX_NDJSON_LINES} line limit`);
  }

  const sanitizeRecord = (val, depth = 0) => {
    if (depth > 64) throw new Error('NDJSON record exceeds maximum nesting depth');
    if (val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map(item => sanitizeRecord(item, depth + 1));
    const out = Object.create(null);
    for (const k of Object.keys(val)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = sanitizeRecord(val[k], depth + 1);
    }
    return Object.assign({}, out);
  };

  let metadata = null;
  const frames = [];
  const events = [];
  const animations = [];

  for (let i = 0; i < lines.length; i++) {
    const parsed = JSON.parse(lines[i], (key, val) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
      return val;
    });
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Invalid NDJSON record at line ${i + 1}: expected JSON object`);
    }
    const record = sanitizeRecord(parsed);
    if (record.type === 'metadata') {
      metadata = record;
    } else if (record.type === 'frame') {
      frames.push({ time: record.time, dt: record.dt });
    } else if (record.type === 'event') {
      const { type, index, ...rest } = record;
      events.push(rest);
    } else if (record.type === 'animation') {
      const { type, index, ...rest } = record;
      animations.push(rest);
    }
  }

  if (!metadata) {
    throw new Error('NDJSON missing metadata header');
  }

  const assembled = {
    schemaVersion: metadata.schemaVersion || 1,
    page: metadata.page,
    recordedAt: metadata.recordedAt,
    durationMs: metadata.durationMs,
    viewport: metadata.viewport,
    frames,
    events,
    animations,
    support: metadata.support || {},
    truncated: !!metadata.truncated,
    endReason: metadata.endReason || null
  };

  validateReport(assembled);
  return assembled;
}

export function validateReport(r) {
  return validate(r);
}

/**
 * Computes comprehensive performance metrics across visible intervals.
 */
export function summarize(r, threshold = 25, options = {}) {
  validateReport(r);

  // Segment visible intervals and exclude frames overlapping recorded [hidden, visible] gaps
  const segments = segmentVisibleIntervals(r, options);
  const visibleFrames = segments.visibleFrames || [];
  const d = new Array(visibleFrames.length);
  let total = 0;
  let maxInterval = -Infinity;

  for (let i = 0; i < visibleFrames.length; i++) {
    const dt = visibleFrames[i].dt;
    d[i] = dt;
    total += dt;
    if (dt > maxInterval) maxInterval = dt;
  }

  const visibleDuration = segments.visibleDurationMs > 0 ? segments.visibleDurationMs : total;

  // Cadence detection (60, 75, 90, 120, 144, 165, 240 Hz)
  const cad = detectCadence(visibleFrames, options);

  // Dropped frame estimation based on cadence nominal interval (VRR-aware floor at 60Hz/16.7ms)
  let droppedFrames = 0;
  if (cad.nominalIntervalMs) {
    const dropBaseMs = cad.isLikelyVRR ? Math.max(cad.nominalIntervalMs, 16.7) : cad.nominalIntervalMs;
    const dropThresholdMs = dropBaseMs * 1.5;
    for (let i = 0; i < d.length; i++) {
      if (d[i] > dropThresholdMs) {
        droppedFrames += Math.max(0, Math.round(d[i] / dropBaseMs) - 1);
      }
    }
  }

  // Correlation with long tasks and LoAF
  const correlations = correlateLongTasks(visibleFrames, r.events || [], { threshold });

  // CLS session window: maximum sum, gaps <1s, window <5s.
  const shifts = (r.events || []).filter(e => e.kind === 'layout-shift' && !e.hadRecentInput && Number.isFinite(e.value));
  let cls = 0;
  let windowStart = -Infinity;
  let last = -Infinity;
  let sum = 0;

  for (const e of [...shifts].sort((a, b) => a.time - b.time)) {
    if (e.time - last >= 1000 || e.time - windowStart >= 5000) {
      sum = 0;
      windowStart = e.time;
    }
    sum += e.value;
    last = e.time;
    cls = Math.max(cls, sum);
  }

  let slow = 0;
  for (let i = 0; i < d.length; i++) {
    if (d[i] > threshold) slow++;
  }

  const ps = percentiles(d, [0.5, 0.9, 0.95, 0.99]);
  const events = r.events || [];
  const longTasksCount = events.filter(e => e.kind === 'longtask').length;
  const loafsCount = events.filter(e => e.kind === 'loaf').length;

  return {
    frames: d.length,
    fps: visibleDuration > 0 && d.length > 0 ? (1000 * d.length) / visibleDuration : null,
    median: ps.p50 ?? null,
    p90: ps.p90 ?? null,
    p95: ps.p95 ?? null,
    p99: ps.p99 ?? null,
    max: d.length ? maxInterval : null,
    slow,
    slowPercent: d.length ? (100 * slow) / d.length : null,
    detectedCadenceHz: cad.cadenceHz,
    nominalIntervalMs: cad.nominalIntervalMs,
    droppedFrames,
    isLikelyVRR: cad.isLikelyVRR,
    vrrCaveat: cad.vrrCaveat,
    hiddenGapsCount: segments.hiddenGaps.length,
    hiddenDurationMs: segments.hiddenDurationMs,
    visibleDurationMs: visibleDuration,
    longTasks: longTasksCount,
    longAnimationFrames: loafsCount,
    loafs: loafsCount,
    correlatedSlowFramesCount: correlations.length,
    causalityDisclaimer: 'Correlated main-thread tasks indicate temporal overlap, not compositor causality. Hardware and GPU compositor metrics cannot be directly inferred from main-thread rAF measurements.',
    cls: r.support?.['layout-shift'] ? cls : null,
    animations: (r.animations || []).length
  };
}

export function format(n, d = 1) {
  return n == null || !Number.isFinite(n) ? '—' : n.toFixed(d);
}

export { validate, migrate, MotionScopeSchema };
