import { summarize, validateReport, format, migrate, exportFramesCSV, exportNDJSON } from './metrics.js';
import { loadLatestReport } from './storage.js';
import { compareReports, exportComparisonCSV, calculateOverheadMetrics, formatOverheadFinding } from './compare.js';
import { buildPortableReportZip } from './portable-zip.js';

const $ = id => document.getElementById(id);
let report = null;
let baseline = null;
let summary = null;
let comparison = null;
let selected = 0;
let compareCursorProgress = 0;
let compareMode = 'overlay'; // 'overlay' | 'split' | 'delta'
let compareAlign = 'progress'; // 'progress' | 'time'

const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

function demo() {
  let time = 0;
  const frames = [];
  for (let i = 0; i < 580; i++) {
    const dt = i % 137 === 0 ? 95 : i % 61 === 0 ? 42 : 16.67 + Math.sin(i * 2.37) * 1.4;
    time += dt;
    frames.push({ time, dt });
  }
  return {
    schemaVersion: 1,
    synthetic: true,
    page: 'Synthetic demo · not a measured website',
    durationMs: time,
    recordedAt: '2026-01-01T00:00:00Z',
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames,
    events: [
      { kind: 'scroll', time: 1000, y: 440 },
      { kind: 'longtask', time: 2330, duration: 92 },
      { kind: 'layout-shift', time: 2630, value: 0.09, hadRecentInput: false },
      { kind: 'longtask', time: 4810, duration: 73 },
      { kind: 'layout-shift', time: 5010, value: 0.03, hadRecentInput: false },
      { kind: 'event-timing', time: 6900, name: 'click', duration: 64, inputDelay: 22 }
    ],
    animations: [
      { name: 'hero-reveal', target: 'h1', start: 100, end: 1750, duration: 1650 },
      { name: 'card-enter', target: 'div', start: 1900, end: 2700, duration: 800 },
      { name: 'orb-spin', target: 'svg', start: 450, end: null, duration: 5000 }
    ],
    support: { 'layout-shift': true, longtask: true, event: true, animations: true },
    overhead: {
      instrumentationMs: 14.2,
      avgFrameOverheadMs: 0.024,
      overheadPercent: 0.15,
      sampleCount: 580
    },
    endReason: 'demo'
  };
}

function demoBaseline() {
  let time = 0;
  const frames = [];
  for (let i = 0; i < 520; i++) {
    const dt = i % 43 === 0 ? 112 : i % 21 === 0 ? 56 : 16.67 + Math.sin(i * 1.9) * 2.5;
    time += dt;
    frames.push({ time, dt });
  }
  return {
    schemaVersion: 1,
    synthetic: true,
    page: 'Synthetic baseline · unoptimized build',
    durationMs: time,
    recordedAt: '2025-12-31T23:50:00Z',
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames,
    events: [
      { kind: 'scroll', time: 700, y: 250 },
      { kind: 'longtask', time: 1500, duration: 130 },
      { kind: 'layout-shift', time: 2100, value: 0.15, hadRecentInput: false },
      { kind: 'longtask', time: 3400, duration: 85 }
    ],
    animations: [
      { name: 'legacy-hero', target: 'header', start: 50, end: 1800, duration: 1750 }
    ],
    support: { 'layout-shift': true, longtask: true, event: true, animations: true },
    overhead: {
      instrumentationMs: 12.8,
      avgFrameOverheadMs: 0.025,
      overheadPercent: 0.14,
      sampleCount: 520
    },
    endReason: 'demo'
  };
}

function setReport(r) {
  validateReport(r);
  report = r;
  selected = 0;
  $('content').hidden = false;
  $('export').disabled = false;
  if ($('exportCsv')) $('exportCsv').disabled = false;
  if ($('exportNdjson')) $('exportNdjson').disabled = false;
  if ($('exportZip')) $('exportZip').disabled = false;

  const overhead = calculateOverheadMetrics(r.overhead, r.durationMs);
  const overheadLabel = overhead.status === 'unmeasured'
    ? 'unmeasured'
    : `${format(overhead.avgFrameOverheadMs, 3)} ms/frame`;
  $('subtitle').textContent = `${r.page || 'Imported recording'} · ${format(r.durationMs / 1000, 2)} s · ${r.viewport?.width || '—'} × ${r.viewport?.height || '—'} · Probe overhead: ${overheadLabel}`;
  $('notice').textContent = r.synthetic
    ? 'Synthetic example. These measurements are illustrative, not a real audit.'
    : `Recording loaded. ${r.truncated ? 'Some measurements were capped. ' : ''}${r.endReason === 'time-limit' ? 'Stopped at the recording limit. ' : ''}All processing stays local.`;
  render();
}

function render() {
  if (!report) return;
  summary = summarize(report, Number($('threshold').value));

  // Exactly 6 overview metric cards to maintain test & layout contract
  const metrics = [
    ['Average rAF rate', format(summary.fps) + ' Hz', 'Visible intervals only'],
    ['Cadence', summary.detectedCadenceHz ? summary.detectedCadenceHz + ' Hz' : '—', summary.isLikelyVRR ? 'VRR dynamic sync' : 'Nominal display cadence'],
    ['Estimated dropped', String(summary.droppedFrames || 0), 'Missed vsync intervals'],
    ['95th percentile', format(summary.p95) + ' ms', 'Frame interval'],
    ['Slow intervals', format(summary.slowPercent) + '% ', `${summary.slow} intervals above threshold`],
    ['Recorded CLS', format(summary.cls, 3), 'Within capture window']
  ];

  $('metrics').replaceChildren(...metrics.map(([name, value, sub]) => {
    const x = el('div', undefined, 'metric');
    x.append(el('span', name), el('strong', value), el('small', sub));
    return x;
  }));

  $('cursor').max = Math.max(0, report.frames.length - 1);
  $('cursor').value = selected;
  $('cursor').setAttribute('aria-valuemax', String(Math.max(0, report.frames.length - 1)));
  $('cursor').setAttribute('aria-valuenow', String(selected));
  $('cursor').setAttribute('aria-valuetext', `Frame ${selected + 1}`);

  renderFindings();
  renderTracks();
  renderEvents();
  renderComparison();
  draw();
}

function draw() {
  if (!report) return;
  const c = $('trace');
  const r = c.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  c.width = Math.round(r.width * dpr);
  c.height = Math.round(r.height * dpr);
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);

  const w = r.width;
  const h = r.height;
  const px = 42;
  const py = 14;
  const plotW = Math.max(1, w - px - 12);
  const plotH = Math.max(1, h - py - 24);
  const limit = Number($('threshold').value);
  const max = Math.max(50, limit * 1.15, summary.max || 0);
  const duration = Math.max(report.durationMs, 1);

  const x = t => px + clamp(t / duration, 0, 1) * plotW;
  const y = v => py + (1 - clamp(v / max, 0, 1)) * plotH;

  ctx.font = '10px ui-monospace,monospace';
  ctx.strokeStyle = '#343949';
  ctx.fillStyle = '#a0a6ba';

  for (let i = 0; i <= 4; i++) {
    const v = (max * i) / 4;
    const yy = y(v);
    ctx.beginPath();
    ctx.moveTo(px, yy);
    ctx.lineTo(w - 12, yy);
    ctx.stroke();
    ctx.fillText(`${Math.round(v)}ms`, 0, yy + 3);
  }

  for (let i = 0; i <= 4; i++) {
    const t = (duration * i) / 4;
    ctx.fillText(`${(t / 1000).toFixed(1)}s`, Math.min(w - 31, x(t)), h - 5);
  }

  ctx.strokeStyle = '#f2aa82';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(px, y(limit));
  ctx.lineTo(w - 12, y(limit));
  ctx.stroke();
  ctx.setLineDash([]);

  for (const f of report.frames) {
    ctx.fillStyle = f.dt > limit ? '#ffad85' : '#9e8ce6';
    ctx.fillRect(x(f.time), y(f.dt), Math.max(1, plotW / Math.max(1, report.frames.length)), Math.max(1, py + plotH - y(f.dt)));
  }

  const f = report.frames[selected];
  if (f) {
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(x(f.time), py);
    ctx.lineTo(x(f.time), py + plotH);
    ctx.stroke();
    $('traceInfo').textContent = `Frame ${selected + 1} / ${report.frames.length} · ${format(f.time / 1000, 3)} s · interval ${format(f.dt, 2)} ms`;
  } else {
    $('traceInfo').textContent = 'No visible frame intervals captured.';
  }
}

function renderFindings() {
  const list = [];
  if (!summary.frames) {
    list.push(['No frame data', 'Keep the recorded page visible while interacting.']);
  } else if (summary.slowPercent > 5) {
    list.push(['Frequent slow intervals', 'Inspect expensive rendering, layout work and main-thread activity near spikes.']);
  } else {
    list.push(['Few slow intervals at this threshold', 'This does not rule out compositor or visual defects.']);
  }

  if (summary.isLikelyVRR && summary.vrrCaveat) {
    list.push(['Variable Refresh Rate (VRR)', summary.vrrCaveat]);
  }
  if (summary.correlatedSlowFramesCount > 0) {
    list.push(['Correlated main-thread tasks', `${summary.correlatedSlowFramesCount} slow interval(s) overlap a Long Task or Long Animation Frame (LoAF). Correlation indicates timing overlap, not compositor causality.`]);
  }
  if (summary.hiddenGapsCount > 0) {
    list.push(['Background hidden gaps', `Tab paused across ${summary.hiddenGapsCount} gap(s) (${format(summary.hiddenDurationMs)} ms total). Excluded from rAF rate.`]);
  }
  if (summary.longTasks > 0) {
    list.push([`${summary.longTasks} long task(s)`, 'Use Chrome Performance recordings to identify the exact call stacks.']);
  }
  const loafCount = summary.longAnimationFrames ?? summary.loafs ?? 0;
  if (loafCount > 0) {
    list.push([`${loafCount} Long Animation Frame(s) (LoAF)`, 'Inspect LoAF script attribution in the event list; timing overlap indicates correlation, not compositor causality.']);
  }
  if (summary.cls != null && summary.cls > 0.1) {
    list.push(['Layout instability', 'Inspect image dimensions, late content insertion and font changes.']);
  }
  if (!report.support?.['layout-shift']) {
    list.push(['Layout shift API unavailable', 'No layout shift conclusion can be drawn.']);
  }

  // Instrumentation overhead quantification finding
  const overhead = calculateOverheadMetrics(report.overhead, report.durationMs);
  list.push([
    'Instrumentation overhead',
    formatOverheadFinding(overhead)
  ]);

  list.push(['Capture limits', 'Browser-managed animations sampled every ~100 ms. GSAP and custom rendering are not directly enumerated.']);

  $('findings').replaceChildren(...list.map(([a, b]) => {
    const x = el('div', undefined, 'finding');
    x.append(el('b', a), el('p', b));
    return x;
  }));
}

function renderTracks() {
  const d = Math.max(report.durationMs, 1);
  $('animCount').textContent = `${report.animations.length} observed`;
  $('animations').replaceChildren(...report.animations.slice(0, 200).map(a => {
    const row = el('div', undefined, 'track');
    const name = el('div', a.name, 'trackname');
    const rail = el('div', undefined, 'trackrail');
    const bar = el('div', undefined, 'bar');
    name.append(el('small', a.timeline && a.timeline !== 'document' ? `${a.target || 'element'} · ${a.timeline}${a.axis ? ':' + a.axis : ''}${a.progress != null ? ' (' + a.progress + '%)' : ''}` : a.target || 'element'));
    bar.style.left = `${clamp((a.start / d) * 100, 0, 100)}%`;
    bar.style.width = `${clamp((((a.end ?? d) - a.start) / d) * 100, 0, 100 - clamp((a.start / d) * 100, 0, 100))}%`;
    bar.title = `${format(a.start / 1000, 2)} s to ${a.end == null ? 'capture end' : format(a.end / 1000, 2) + ' s'} (sampled)`;
    rail.append(bar);
    row.append(name, rail);
    return row;
  }));
  if (!report.animations.length) $('animations').append(el('p', 'No browser-managed animations observed.'));
  if (report.animations.length > 200) $('animations').append(el('p', 'Showing first 200 tracks. Export contains all recorded tracks.'));
}

function renderEvents() {
  if (!report) return;
  const filter = $('filter').value;
  const events = report.events.filter(e => filter === 'all' || e.kind === filter);
  $('events').replaceChildren(...events.slice(0, 500).map(e => {
    const row = el('div', undefined, 'event');
    const detail = el('div', e.kind);
    detail.append(el('small', e.kind === 'loaf' ? `${format(e.duration)} ms${e.blockingDuration ? ' · block ' + format(e.blockingDuration) + 'ms' : ''}${e.renderStart != null ? ' · render ' + format(e.renderStart) + 'ms' : ''}${e.styleAndLayoutStart != null ? ' · layout ' + format(e.styleAndLayoutStart) + 'ms' : ''}` : e.kind === 'dpr' ? `DPR ${format(e.dpr, 2)}${e.scale ? ' (scale ' + format(e.scale, 2) + ')' : ''}` : e.duration != null ? `${format(e.duration)} ms` : e.value != null ? `Shift ${format(e.value, 4)}${e.hadRecentInput ? ' · recent input' : ''}` : e.name || e.state || e.target || ''));
    if (e.kind === 'loaf' && Array.isArray(e.scripts) && e.scripts.length > 0) {
      for (const s of e.scripts.slice(0, 5)) {
        if (typeof s !== 'string' && (!s || typeof s !== 'object')) continue;
        const label = typeof s === 'string'
          ? s
          : [
              s.invoker || 'script',
              s.sourceFunctionName ? `fn:${s.sourceFunctionName}` : '',
              s.sourceURL || '',
              s.duration != null ? `${format(s.duration)}ms` : '',
              s.forcedStyleAndLayoutDuration ? `layout:${format(s.forcedStyleAndLayoutDuration)}ms` : '',
              s.pauseDuration ? `pause:${format(s.pauseDuration)}ms` : ''
            ].filter(Boolean).join(' · ');
        detail.append(el('small', `↳ ${label}`, 'loaf-script'));
      }
    }
    row.append(el('time', format(e.time / 1000, 2) + ' s'), detail);
    return row;
  }));
  if (!events.length) $('events').append(el('p', 'No matching events.'));
  if (events.length > 500) $('events').append(el('p', 'Showing first 500 events.'));
}

function drawComparisonTrace() {
  if (!comparison || !baseline || !report) return;
  const c = $('compareTrace');
  const r = c.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  c.width = Math.round(r.width * dpr);
  c.height = Math.round(r.height * dpr);
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);

  const w = r.width;
  const h = r.height;
  const px = 42;
  const py = 14;
  const plotW = Math.max(1, w - px - 12);
  const plotH = Math.max(1, h - py - 24);
  const limit = Number($('threshold').value);
  const maxDur = Math.max(baseline.durationMs || 1, report.durationMs || 1);

  ctx.font = '10px ui-monospace,monospace';

  if (compareMode === 'delta') {
    // Delta visualization: centerline at 0 ms, bars up for regression, down for improvement
    const series = (compareAlign === 'time' && comparison.alignedSeriesTime)
      ? comparison.alignedSeriesTime
      : comparison.alignedSeries;
    const maxDelta = Math.max(40, ...series.map(s => Math.abs(s.deltaDt)));
    const zeroY = py + plotH / 2;
    const yDelta = d => py + (1 - (d + maxDelta) / (2 * maxDelta)) * plotH;

    ctx.strokeStyle = '#343949';
    ctx.fillStyle = '#a0a6ba';

    // Grid lines: +maxDelta, 0, -maxDelta
    for (const v of [maxDelta, maxDelta / 2, 0, -maxDelta / 2, -maxDelta]) {
      const yy = yDelta(v);
      ctx.beginPath();
      ctx.moveTo(px, yy);
      ctx.lineTo(w - 12, yy);
      ctx.stroke();
      ctx.fillText(`${v > 0 ? '+' : ''}${Math.round(v)}ms`, 0, yy + 3);
    }

    // Parity band: +/- 3ms
    ctx.fillStyle = 'rgba(160, 166, 186, 0.08)';
    ctx.fillRect(px, yDelta(3), plotW, yDelta(-3) - yDelta(3));

    // Zero line
    ctx.strokeStyle = '#6b7280';
    ctx.beginPath();
    ctx.moveTo(px, zeroY);
    ctx.lineTo(w - 12, zeroY);
    ctx.stroke();

    const barW = Math.max(1, plotW / Math.max(1, series.length));
    for (let i = 0; i < series.length; i++) {
      const s = series[i];
      const bx = px + s.progress * plotW;
      const by = yDelta(s.deltaDt);
      ctx.fillStyle = s.deltaDt > 3 ? '#f87171' : s.deltaDt < -3 ? '#34d399' : '#a0a6ba';
      if (s.deltaDt >= 0) {
        ctx.fillRect(bx, by, barW, zeroY - by);
      } else {
        ctx.fillRect(bx, zeroY, barW, by - zeroY);
      }
    }

    // Cursor line
    const curX = px + compareCursorProgress * plotW;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(curX, py);
    ctx.lineTo(curX, py + plotH);
    ctx.stroke();

    for (let i = 0; i <= 4; i++) {
      ctx.fillStyle = '#a0a6ba';
      const label = compareAlign === 'time' ? `${Math.round((i / 4) * maxDur)}ms` : `${(i * 25)}%`;
      ctx.fillText(label, Math.min(w - 30, px + (i / 4) * plotW), h - 5);
    }
  } else if (compareMode === 'split') {
    // Split track visualization: Baseline on top half, Current on bottom half
    const trackH = Math.max(20, (plotH - 16) / 2);
    const maxVal = Math.max(50, limit * 1.15, comparison.baselineSummary.max || 0, comparison.currentSummary.max || 0);

    // Track A: Baseline
    ctx.fillStyle = '#a0a6ba';
    ctx.fillText('A: Baseline', px + 4, py + 12);
    const yA = v => py + (1 - clamp(v / maxVal, 0, 1)) * trackH;
    for (const f of baseline.frames) {
      const prog = compareAlign === 'time'
        ? clamp(f.time / maxDur, 0, 1)
        : clamp(f.time / Math.max(1, baseline.durationMs), 0, 1);
      const frameW = compareAlign === 'time'
        ? Math.max(1, (f.dt / maxDur) * plotW)
        : Math.max(1, plotW / baseline.frames.length);
      ctx.fillStyle = f.dt > limit ? '#ffad85' : '#60a5fa';
      ctx.fillRect(px + prog * plotW, yA(f.dt), frameW, Math.max(1, py + trackH - yA(f.dt)));
    }

    // Track divider
    const midY = py + trackH + 8;
    ctx.strokeStyle = '#343949';
    ctx.beginPath();
    ctx.moveTo(px, midY);
    ctx.lineTo(w - 12, midY);
    ctx.stroke();

    // Track B: Current
    ctx.fillStyle = '#a0a6ba';
    ctx.fillText('B: Current', px + 4, midY + 14);
    const startB = midY + 10;
    const yB = v => startB + (1 - clamp(v / maxVal, 0, 1)) * trackH;
    for (const f of report.frames) {
      const prog = compareAlign === 'time'
        ? clamp(f.time / maxDur, 0, 1)
        : clamp(f.time / Math.max(1, report.durationMs), 0, 1);
      const frameW = compareAlign === 'time'
        ? Math.max(1, (f.dt / maxDur) * plotW)
        : Math.max(1, plotW / report.frames.length);
      ctx.fillStyle = f.dt > limit ? '#ffad85' : '#b7a3ff';
      ctx.fillRect(px + prog * plotW, yB(f.dt), frameW, Math.max(1, startB + trackH - yB(f.dt)));
    }

    // Synchronized scrub cursor spanning both tracks
    const curX = px + compareCursorProgress * plotW;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(curX, py);
    ctx.lineTo(curX, py + plotH);
    ctx.stroke();

    for (let i = 0; i <= 4; i++) {
      ctx.fillStyle = '#a0a6ba';
      const label = compareAlign === 'time' ? `${Math.round((i / 4) * maxDur)}ms` : `${(i * 25)}%`;
      ctx.fillText(label, Math.min(w - 30, px + (i / 4) * plotW), h - 5);
    }
  } else {
    // Overlay mode: shared axis with distinct high-contrast colors
    const maxVal = Math.max(50, limit * 1.15, comparison.baselineSummary.max || 0, comparison.currentSummary.max || 0);
    const y = v => py + (1 - clamp(v / maxVal, 0, 1)) * plotH;

    ctx.strokeStyle = '#343949';
    ctx.fillStyle = '#a0a6ba';
    for (let i = 0; i <= 4; i++) {
      const v = (maxVal * i) / 4;
      const yy = y(v);
      ctx.beginPath();
      ctx.moveTo(px, yy);
      ctx.lineTo(w - 12, yy);
      ctx.stroke();
      ctx.fillText(`${Math.round(v)}ms`, 0, yy + 3);
    }

    // Limit line
    ctx.strokeStyle = '#f2aa82';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(px, y(limit));
    ctx.lineTo(w - 12, y(limit));
    ctx.stroke();
    ctx.setLineDash([]);

    // 1. Draw baseline frames (translucent cool cyan)
    ctx.fillStyle = 'rgba(96, 165, 250, 0.45)';
    for (const f of baseline.frames) {
      const prog = compareAlign === 'time'
        ? clamp(f.time / maxDur, 0, 1)
        : clamp(f.time / Math.max(1, baseline.durationMs), 0, 1);
      const frameW = compareAlign === 'time'
        ? Math.max(1, (f.dt / maxDur) * plotW)
        : Math.max(1, plotW / baseline.frames.length);
      ctx.fillRect(px + prog * plotW, y(f.dt), frameW, Math.max(1, py + plotH - y(f.dt)));
    }

    // 2. Draw current frames (purple/orange bars)
    for (const f of report.frames) {
      const prog = compareAlign === 'time'
        ? clamp(f.time / maxDur, 0, 1)
        : clamp(f.time / Math.max(1, report.durationMs), 0, 1);
      const frameW = compareAlign === 'time'
        ? Math.max(1, (f.dt / maxDur) * plotW)
        : Math.max(1, plotW / report.frames.length);
      ctx.fillStyle = f.dt > limit ? '#ffad85' : '#b7a3ff';
      ctx.fillRect(px + prog * plotW, y(f.dt), frameW, Math.max(1, py + plotH - y(f.dt)));
    }

    // Synchronized cursor
    const curX = px + compareCursorProgress * plotW;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(curX, py);
    ctx.lineTo(curX, py + plotH);
    ctx.stroke();

    for (let i = 0; i <= 4; i++) {
      ctx.fillStyle = '#a0a6ba';
      const label = compareAlign === 'time' ? `${Math.round((i / 4) * maxDur)}ms` : `${(i * 25)}%`;
      ctx.fillText(label, Math.min(w - 30, px + (i / 4) * plotW), h - 5);
    }
  }

  // Update readouts with proper domain mapping
  const cursorArg = compareAlign === 'time' ? compareCursorProgress * maxDur : compareCursorProgress;
  const pair = comparison.resolveCursor
    ? comparison.resolveCursor(compareCursorProgress, compareAlign)
    : comparison.getFramePair(cursorArg, compareAlign);

  if (pair.baselineFrame && pair.currentFrame) {
    const alignLabel = compareAlign === 'time'
      ? `Time ${format(cursorArg)} ms (${(pair.progress * 100).toFixed(1)}%)`
      : `Progress ${(pair.progress * 100).toFixed(1)}%`;
    $('compareTraceInfo').textContent = `${alignLabel} · Baseline A: ${format(pair.baselineFrame.dt)} ms (Frame ${pair.baselineIndex + 1}) · Current B: ${format(pair.currentFrame.dt)} ms (Frame ${pair.currentIndex + 1}) · Delta: ${pair.deltaDt > 0 ? '+' : ''}${format(pair.deltaDt)} ms [${pair.status.toUpperCase()}]`;
  }
  syncCompareCursorAria();
}

function renderComparison() {
  const root = $('comparison');
  root.replaceChildren();

  if (!baseline || !report) {
    $('compareWorkspace').classList.add('hidden');
    $('exportCompareCsv').disabled = true;
    $('clearBaseline').disabled = true;
    $('cadenceAlert').classList.add('hidden');
    return;
  }

  $('compareWorkspace').classList.remove('hidden');
  $('exportCompareCsv').disabled = false;
  $('clearBaseline').disabled = false;

  comparison = compareReports(baseline, report, { threshold: Number($('threshold').value) });

  if (comparison.cadenceMismatch) {
    $('cadenceAlert').textContent = comparison.cadenceWarning;
    $('cadenceAlert').classList.remove('hidden');
  } else {
    $('cadenceAlert').classList.add('hidden');
  }

  const b = comparison.baselineSummary;
  const c = comparison.currentSummary;
  const d = comparison.deltas;
  const badges = comparison.badges;

  const table = el('table');
  const header = el('tr');
  for (const v of ['Metric', 'Baseline', 'Current', 'Change', 'Status']) {
    header.append(el('th', v));
  }
  table.append(header);

  const rows = [
    ['Average rAF rate', format(b.fps) + ' Hz', format(c.fps) + ' Hz', d.fps != null ? `${d.fps > 0 ? '+' : ''}${format(d.fps)} Hz` : '—', badges.fps],
    ['P95 frame interval', format(b.p95) + ' ms', format(c.p95) + ' ms', d.p95 != null ? `${d.p95 > 0 ? '+' : ''}${format(d.p95)} ms` : '—', badges.p95],
    ['Slow intervals (>thr)', String(b.slow ?? 0), String(c.slow ?? 0), `${d.slow > 0 ? '+' : ''}${d.slow}`, badges.slow],
    ['Slow percentage', format(b.slowPercent) + '%', format(c.slowPercent) + '%', d.slowPercent != null ? `${d.slowPercent > 0 ? '+' : ''}${format(d.slowPercent)}%` : '—', badges.slowPercent],
    ['Estimated dropped', String(b.droppedFrames ?? 0), String(c.droppedFrames ?? 0), `${d.droppedFrames > 0 ? '+' : ''}${d.droppedFrames}`, badges.droppedFrames],
    ['Recorded CLS', format(b.cls, 3), format(c.cls, 3), d.cls != null ? `${d.cls > 0 ? '+' : ''}${format(d.cls, 3)}` : '—', badges.cls],
    ['Long Tasks', String(b.longTasks ?? 0), String(c.longTasks ?? 0), `${d.longTasks > 0 ? '+' : ''}${d.longTasks}`, badges.longTasks]
  ];

  for (const [metric, bVal, cVal, deltaVal, badge] of rows) {
    const tr = el('tr');
    tr.append(el('td', metric));
    tr.append(el('td', bVal));
    tr.append(el('td', cVal));
    tr.append(el('td', deltaVal));
    const badgeTd = el('td');
    const badgeSpan = el('span', badge.toUpperCase(), `badge badge-${badge}`);
    badgeTd.append(badgeSpan);
    tr.append(badgeTd);
    table.append(tr);
  }

  root.append(
    el('p', `Baseline: ${baseline.page || 'Imported report'}${baseline.synthetic ? ' (synthetic)' : ''} · ${format(baseline.durationMs / 1000, 2)} s`),
    table
  );

  drawComparisonTrace();
}

async function readFile(input, callback) {
  try {
    const f = input.files[0];
    if (!f) return;
    if (f.size > 8_000_000) throw new Error('File exceeds 8 MB limit.');
    const raw = JSON.parse(await f.text());
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.frames)) {
      throw new Error('Invalid recording JSON: expected object with frames array.');
    }
    callback(migrate(raw));
  } catch (e) {
    $('notice').textContent = `Import failed: ${e.message}`;
  } finally {
    input.value = '';
  }
}

// Event listeners
$('demo').onclick = () => setReport(demo());
$('import').onchange = e => readFile(e.target, setReport);
$('baseline').onchange = e => readFile(e.target, r => {
  baseline = r;
  renderComparison();
});
$('compareDemo').onclick = () => {
  try {
    baseline = demoBaseline();
    renderComparison();
  } catch (err) {
    baseline = null;
    comparison = null;
    $('notice').textContent = `Could not load demo baseline: ${err.message}`;
  }
};
$('clearBaseline').onclick = () => {
  baseline = null;
  comparison = null;
  renderComparison();
};
$('threshold').onchange = render;
$('filter').onchange = renderEvents;

// Timeline cursor scrub
$('cursor').oninput = e => {
  selected = Number(e.target.value);
  $('cursor').setAttribute('aria-valuenow', String(selected));
  $('cursor').setAttribute('aria-valuetext', `Frame ${selected + 1}`);
  draw();
};

$('trace').onclick = e => {
  if (!report?.frames.length) return;
  const r = e.target.getBoundingClientRect();
  const t = clamp((e.clientX - r.left - 42) / Math.max(1, r.width - 54), 0, 1) * report.durationMs;
  let best = 0;
  for (let i = 1; i < report.frames.length; i++) {
    if (Math.abs(report.frames[i].time - t) < Math.abs(report.frames[best].time - t)) best = i;
  }
  selected = best;
  $('cursor').value = best;
  $('cursor').setAttribute('aria-valuenow', String(best));
  $('cursor').setAttribute('aria-valuetext', `Frame ${best + 1}`);
  draw();
};

// Compare View Mode Tab switching
for (const btn of document.querySelectorAll('.tabs [data-mode]')) {
  btn.onclick = e => {
    for (const b of document.querySelectorAll('.tabs [data-mode]')) {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    }
    e.target.classList.add('active');
    e.target.setAttribute('aria-selected', 'true');
    compareMode = e.target.dataset.mode;
    drawComparisonTrace();
  };
}

function syncCompareCursorAria() {
  const slider = $('compareCursor');
  if (!slider) return;
  const maxDur = (baseline && report) ? Math.max(baseline.durationMs || 1, report.durationMs || 1) : 1000;
  if (compareAlign === 'time') {
    const elapsed = Math.round(compareCursorProgress * maxDur);
    slider.setAttribute('aria-valuemin', '0');
    slider.setAttribute('aria-valuemax', String(Math.round(maxDur)));
    slider.setAttribute('aria-valuenow', String(elapsed));
    slider.setAttribute('aria-valuetext', `${elapsed} ms elapsed (${(compareCursorProgress * 100).toFixed(1)}%)`);
  } else {
    slider.setAttribute('aria-valuemin', '0');
    slider.setAttribute('aria-valuemax', '100');
    slider.setAttribute('aria-valuenow', String(Math.round(compareCursorProgress * 100)));
    slider.setAttribute('aria-valuetext', `${(compareCursorProgress * 100).toFixed(1)}% progress`);
  }
}

// Compare Alignment Selector
$('compareAlign').onchange = e => {
  compareAlign = e.target.value;
  drawComparisonTrace();
};

// Compare Timeline Cursor scrub with full keyboard accessibility
$('compareCursor').oninput = e => {
  compareCursorProgress = Number(e.target.value) / 1000;
  drawComparisonTrace();
};

$('compareCursor').onkeydown = e => {
  let step = 0;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') step = -1;
  else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') step = 1;
  else if (e.key === 'PageDown') step = -50;
  else if (e.key === 'PageUp') step = 50;
  else if (e.key === 'Home') {
    e.preventDefault();
    compareCursorProgress = 0;
    $('compareCursor').value = 0;
    drawComparisonTrace();
    return;
  } else if (e.key === 'End') {
    e.preventDefault();
    compareCursorProgress = 1;
    $('compareCursor').value = 1000;
    drawComparisonTrace();
    return;
  }
  if (step !== 0) {
    e.preventDefault();
    const val = clamp(Number($('compareCursor').value) + step, 0, 1000);
    $('compareCursor').value = val;
    compareCursorProgress = val / 1000;
    drawComparisonTrace();
  }
};

$('compareTrace').onclick = e => {
  if (!comparison) return;
  const r = e.target.getBoundingClientRect();
  const prog = clamp((e.clientX - r.left - 42) / Math.max(1, r.width - 54), 0, 1);
  compareCursorProgress = prog;
  $('compareCursor').value = Math.round(prog * 1000);
  drawComparisonTrace();
};

window.addEventListener('resize', () => {
  draw();
  drawComparisonTrace();
});

// Export handlers
$('export').onclick = () => {
  if (!report) return;
  const u = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const a = el('a');
  a.href = u;
  a.download = 'motionscope-report.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
};

if ($('exportCsv')) {
  $('exportCsv').onclick = () => {
    if (!report) return;
    const u = URL.createObjectURL(new Blob([exportFramesCSV(report)], { type: 'text/csv;charset=utf-8' }));
    const a = el('a');
    a.href = u;
    a.download = 'motionscope-frames.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
}

if ($('exportNdjson')) {
  $('exportNdjson').onclick = () => {
    if (!report) return;
    const u = URL.createObjectURL(new Blob([exportNDJSON(report)], { type: 'application/x-ndjson;charset=utf-8' }));
    const a = el('a');
    a.href = u;
    a.download = 'motionscope-report.ndjson';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
}

if ($('exportZip')) {
  $('exportZip').onclick = () => {
    if (!report) return;
    try {
      const { bytes } = buildPortableReportZip(report, {
        baselineReport: baseline || undefined,
        threshold: Number($('threshold').value)
      });
      const u = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
      const a = el('a');
      a.href = u;
      a.download = 'motionscope-portable-report.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1000);
    } catch (err) {
      $('notice').textContent = `ZIP export failed: ${err.message}`;
    }
  };
}

if ($('exportCompareCsv')) {
  $('exportCompareCsv').onclick = () => {
    if (!comparison || !baseline || !report) return;
    const csvStr = exportComparisonCSV(comparison, {
      baselinePage: baseline.page,
      currentPage: report.page
    });
    const u = URL.createObjectURL(new Blob([csvStr], { type: 'text/csv;charset=utf-8' }));
    const a = el('a');
    a.href = u;
    a.download = 'motionscope-comparison.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
}

$('copy').onclick = async () => {
  try {
    const overhead = calculateOverheadMetrics(report.overhead, report.durationMs);
    const overheadCopy = overhead.status === 'unmeasured'
      ? 'unmeasured'
      : `${format(overhead.avgFrameOverheadMs, 3)} ms/frame (${overhead.overheadPercent}%, ${overhead.status})`;
    await navigator.clipboard.writeText(
      `MotionScope ${report.synthetic ? 'SYNTHETIC DEMO' : 'recording'}\nPage: ${report.page}\nCapture: ${format(report.durationMs / 1000)}s\nCadence: ${summary.detectedCadenceHz || '—'}Hz (Dropped: ${summary.droppedFrames || 0})\nProbe Overhead: ${overheadCopy}\n${JSON.stringify(summary, null, 2)}\nThreshold: ${$('threshold').value}ms\nInvestigate slow intervals and correlate with browser Performance traces. Measurements do not identify exact call stacks.`
    );
    $('notice').textContent = 'Diagnostic summary copied.';
  } catch {
    $('notice').textContent = 'Clipboard unavailable. Export JSON instead.';
  }
};

(async () => {
  try {
    const r = await loadLatestReport();
    if (r) setReport(r);
  } catch (e) {
    $('notice').textContent = `Could not open stored report: ${e.message}`;
  }
})();
