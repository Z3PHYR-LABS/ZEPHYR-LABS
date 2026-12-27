/* MotionScope Portable Report ZIP Builder & Strict Reader (ESM).
 * Zero external dependencies. Standard PKZIP Store (method 0) with IEEE 802.3 CRC-32.
 */

import { summarize, exportFramesCSV, exportNDJSON, format } from './metrics.js';
import { compareReports, exportComparisonCSV, calculateOverheadMetrics } from './compare.js';
import { validate } from './schema.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

const MAX_ZIP_ENTRIES = 64;
const MAX_ENTRY_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

// Precomputed IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function validateZipEntryName(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 255) {
    throw new Error(`Invalid ZIP entry name: ${String(name)}`);
  }
  if (name.includes('\0') || /[\x00-\x1f\x7f]/.test(name)) {
    throw new Error(`ZIP entry name contains control characters: ${name}`);
  }
  if (name.startsWith('/') || name.startsWith('\\') || name.includes('\\') || /^[a-zA-Z]:/.test(name)) {
    throw new Error(`ZIP entry name must be a safe relative POSIX path: ${name}`);
  }
  const segments = name.split('/');
  if (segments.some(seg => seg === '' || seg === '.' || seg === '..')) {
    throw new Error(`ZIP entry name contains unsafe path segment: ${name}`);
  }
}

export function encodeZip(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('ZIP archive must contain at least one entry');
  }
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP archive exceeds maximum entry count (${MAX_ZIP_ENTRIES})`);
  }

  const seen = new Set();
  const prepared = [];
  let localTotal = 0;
  let centralTotal = 0;
  let payloadTotal = 0;

  for (const entry of entries) {
    validateZipEntryName(entry?.name);
    if (seen.has(entry.name)) {
      throw new Error(`Duplicate ZIP entry name: ${entry.name}`);
    }
    seen.add(entry.name);

    const nameBytes = encoder.encode(entry.name);
    const dataBytes = entry.data instanceof Uint8Array
      ? entry.data
      : encoder.encode(String(entry.data ?? ''));

    if (dataBytes.length > MAX_ENTRY_BYTES) {
      throw new Error(`ZIP entry "${entry.name}" exceeds maximum size`);
    }
    payloadTotal += dataBytes.length;
    if (payloadTotal > MAX_TOTAL_BYTES) {
      throw new Error('ZIP archive exceeds maximum total uncompressed size');
    }

    const checksum = crc32(dataBytes);
    const offset = localTotal;
    localTotal += 30 + nameBytes.length + dataBytes.length;
    centralTotal += 46 + nameBytes.length;
    prepared.push({ nameBytes, dataBytes, checksum, offset });
  }

  const totalSize = localTotal + centralTotal + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // Fixed deterministic DOS timestamp: 2026-01-01 00:00:00
  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  // Write Local File Headers + Data
  for (const item of prepared) {
    const p = item.offset;
    view.setUint32(p, 0x04034b50, true);      // Local file header signature
    view.setUint16(p + 4, 20, true);          // Version needed (2.0)
    view.setUint16(p + 6, 0x0800, true);      // General purpose bit flag (UTF-8)
    view.setUint16(p + 8, 0, true);           // Compression method (0 = Store)
    view.setUint16(p + 10, dosTime, true);    // Mod time
    view.setUint16(p + 12, dosDate, true);    // Mod date
    view.setUint32(p + 14, item.checksum, true);
    view.setUint32(p + 18, item.dataBytes.length, true);
    view.setUint32(p + 22, item.dataBytes.length, true);
    view.setUint16(p + 26, item.nameBytes.length, true);
    view.setUint16(p + 28, 0, true);          // Extra field length
    out.set(item.nameBytes, p + 30);
    out.set(item.dataBytes, p + 30 + item.nameBytes.length);
  }

  // Write Central Directory Headers
  let cdPos = localTotal;
  for (const item of prepared) {
    view.setUint32(cdPos, 0x02014b50, true);  // Central directory signature
    view.setUint16(cdPos + 4, 20, true);      // Version made by
    view.setUint16(cdPos + 6, 20, true);      // Version needed
    view.setUint16(cdPos + 8, 0x0800, true);  // UTF-8 flag
    view.setUint16(cdPos + 10, 0, true);      // Compression method (0 = Store)
    view.setUint16(cdPos + 12, dosTime, true);
    view.setUint16(cdPos + 14, dosDate, true);
    view.setUint32(cdPos + 16, item.checksum, true);
    view.setUint32(cdPos + 20, item.dataBytes.length, true);
    view.setUint32(cdPos + 24, item.dataBytes.length, true);
    view.setUint16(cdPos + 28, item.nameBytes.length, true);
    view.setUint16(cdPos + 30, 0, true);      // Extra length
    view.setUint16(cdPos + 32, 0, true);      // Comment length
    view.setUint16(cdPos + 34, 0, true);      // Disk number
    view.setUint16(cdPos + 36, 0, true);      // Internal attrs
    view.setUint32(cdPos + 38, 0, true);      // External attrs
    view.setUint32(cdPos + 42, item.offset, true);
    out.set(item.nameBytes, cdPos + 46);
    cdPos += 46 + item.nameBytes.length;
  }

  // Write End of Central Directory Record (EOCD)
  view.setUint32(cdPos, 0x06054b50, true);    // EOCD signature
  view.setUint16(cdPos + 4, 0, true);         // Disk number
  view.setUint16(cdPos + 6, 0, true);         // CD start disk
  view.setUint16(cdPos + 8, prepared.length, true);
  view.setUint16(cdPos + 10, prepared.length, true);
  view.setUint32(cdPos + 12, centralTotal, true);
  view.setUint32(cdPos + 16, localTotal, true);
  view.setUint16(cdPos + 20, 0, true);        // Comment length

  return out;
}

export function readPortableZip(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) {
    throw new Error('Invalid ZIP buffer: too small');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate EOCD signature from the end (max comment length = 65535)
  const minEocd = Math.max(0, bytes.length - 22 - 65535);
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) {
    throw new Error('Invalid ZIP buffer: EOCD record not found');
  }

  const diskNum = view.getUint16(eocdPos + 4, true);
  const cdDisk = view.getUint16(eocdPos + 6, true);
  const entriesOnDisk = view.getUint16(eocdPos + 8, true);
  const totalEntries = view.getUint16(eocdPos + 10, true);
  const cdSize = view.getUint32(eocdPos + 12, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  const eocdCommentLen = view.getUint16(eocdPos + 20, true);

  if (diskNum !== 0 || cdDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new Error('Unsupported multi-disk ZIP archive');
  }
  if (eocdPos + 22 + eocdCommentLen !== bytes.length) {
    throw new Error('Invalid ZIP buffer: trailing bytes after EOCD record');
  }
  if (totalEntries === 0 || totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`Invalid ZIP entry count: ${totalEntries}`);
  }
  if (cdOffset + cdSize > eocdPos) {
    throw new Error('Invalid ZIP central directory bounds');
  }

  const entries = new Map();
  let pos = cdOffset;
  let totalPayload = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (pos + 46 > cdOffset + cdSize || view.getUint32(pos, true) !== 0x02014b50) {
      throw new Error('Invalid ZIP central directory header');
    }
    const versionMadeBy = view.getUint16(pos + 4, true);
    const cdFlags = view.getUint16(pos + 8, true);
    if ((cdFlags & ~0x0800) !== 0) {
      throw new Error(`Unsupported ZIP general purpose flags: 0x${cdFlags.toString(16)}`);
    }
    const method = view.getUint16(pos + 10, true);
    if (method !== 0) {
      throw new Error(`Unsupported ZIP compression method: ${method}`);
    }
    const expectedCrc = view.getUint32(pos + 16, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    if (compSize !== uncompSize || uncompSize > MAX_ENTRY_BYTES) {
      throw new Error('Invalid or oversized ZIP entry');
    }
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const externalAttr = view.getUint32(pos + 38, true);
    const creatorOs = versionMadeBy >> 8;
    if ((creatorOs === 3 || creatorOs === 19) && ((externalAttr >>> 16) & 0o170000) === 0o120000) {
      throw new Error('Unsafe ZIP entry: UNIX/macOS symlinks are not allowed');
    }
    const localOffset = view.getUint32(pos + 42, true);

    if (pos + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw new Error('Truncated ZIP central directory entry');
    }
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    validateZipEntryName(name);
    if (entries.has(name)) {
      throw new Error(`Duplicate ZIP entry: ${name}`);
    }

    if (localOffset + 30 > cdOffset || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid local file header for ${name}`);
    }
    const lfhFlags = view.getUint16(localOffset + 6, true);
    if ((lfhFlags & ~0x0800) !== 0 || lfhFlags !== cdFlags) {
      throw new Error(`Unsupported or mismatched ZIP local header flags for ${name}: 0x${lfhFlags.toString(16)}`);
    }
    const lfhMethod = view.getUint16(localOffset + 8, true);
    if (lfhMethod !== 0) {
      throw new Error(`Unsupported ZIP local header compression method for ${name}: ${lfhMethod}`);
    }
    const lfhCrc = view.getUint32(localOffset + 14, true);
    const lfhCompSize = view.getUint32(localOffset + 18, true);
    const lfhUncompSize = view.getUint32(localOffset + 22, true);
    if (lfhCrc !== expectedCrc || lfhCompSize !== compSize || lfhUncompSize !== uncompSize) {
      throw new Error(`ZIP local header mismatch with central directory for ${name}`);
    }
    const lfhNameLen = view.getUint16(localOffset + 26, true);
    const lfhExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lfhNameLen + lfhExtraLen;
    if (dataStart + uncompSize > cdOffset) {
      throw new Error(`Truncated data for ZIP entry ${name}`);
    }
    const lfhName = decoder.decode(bytes.subarray(localOffset + 30, localOffset + 30 + lfhNameLen));
    if (lfhName !== name) {
      throw new Error(`ZIP filename mismatch between CD and LFH: ${name}`);
    }

    totalPayload += uncompSize;
    if (totalPayload > MAX_TOTAL_BYTES) {
      throw new Error('ZIP archive exceeds maximum total uncompressed size');
    }

    const data = bytes.slice(dataStart, dataStart + uncompSize);
    const actualCrc = crc32(data);
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC-32 mismatch for ZIP entry ${name}: expected ${expectedCrc.toString(16)}, got ${actualCrc.toString(16)}`);
    }

    entries.set(name, data);
    pos += 46 + nameLen + extraLen + commentLen;
  }

  if (pos !== cdOffset + cdSize || cdOffset + cdSize !== eocdPos) {
    throw new Error('Invalid ZIP central directory: unconsumed trailing bytes');
  }

  return { entries, files: [...entries.keys()] };
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPortableSummaryHtml(currentReport, comparison = null, options = {}) {
  const threshold = options.threshold || 25;
  const sum = summarize(currentReport, threshold);
  const overhead = calculateOverheadMetrics(currentReport.overhead, currentReport.durationMs);
  const overheadText = overhead.status === 'unmeasured'
    ? 'Unmeasured (no collector overhead samples recorded)'
    : `${format(overhead.avgFrameOverheadMs, 3)} ms/frame (${format(overhead.overheadPercent, 2)}%, n=${overhead.sampleCount}, status=${overhead.status})`;

  let compareSection = '';
  if (comparison) {
    const base = comparison.baselineSummary || {};
    const curr = comparison.currentSummary || {};
    const rows = [
      ['Visible rAF rate (Hz)', base.fps, curr.fps, comparison.deltas.fps, comparison.badges.fps],
      ['Median interval (ms)', base.median, curr.median, comparison.deltas.median, comparison.badges.median],
      ['p95 interval (ms)', base.p95, curr.p95, comparison.deltas.p95, comparison.badges.p95],
      ['Slow intervals', base.slow, curr.slow, comparison.deltas.slow, comparison.badges.slow],
      ['Dropped frames (est.)', base.droppedFrames, curr.droppedFrames, comparison.deltas.droppedFrames, comparison.badges.droppedFrames],
      ['Long tasks', base.longTasks, curr.longTasks, comparison.deltas.longTasks, comparison.badges.longTasks],
      ['CLS', base.cls, curr.cls, comparison.deltas.cls, comparison.badges.cls]
    ].map(([label, a, b, d, badge]) =>
      `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(a ?? '—')}</td><td>${escapeHtml(b ?? '—')}</td><td>${escapeHtml(d ?? '—')}</td><td>${escapeHtml(badge)}</td></tr>`
    ).join('\n');

    const cadenceNote = comparison.cadenceMismatch
      ? `<p class="warn">${escapeHtml(comparison.cadenceWarning)}</p>`
      : '';

    compareSection = `
    <section>
      <h2>Before / After Comparison</h2>
      ${cadenceNote}
      <table>
        <thead><tr><th>Metric</th><th>Baseline (Before)</th><th>Current (After)</th><th>Delta</th><th>Status</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src 'none'; connect-src 'none';">
  <title>MotionScope Portable Report Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 32px; line-height: 1.5; }
    main { max-width: 900px; margin: 0 auto; }
    h1 { color: #38bdf8; margin-bottom: 4px; }
    h2 { color: #e2e8f0; margin-top: 28px; }
    .meta { color: #94a3b8; font-size: 0.92rem; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; background: #1e293b; }
    th, td { border: 1px solid #334155; padding: 8px 12px; text-align: left; }
    th { background: #0f172a; }
    .caveats { background: #1e293b; border-left: 4px solid #38bdf8; padding: 14px 18px; margin-top: 24px; }
    .warn { background: #451a03; border-left: 4px solid #f59e0b; padding: 10px 14px; }
  </style>
</head>
<body>
  <main>
    <h1>MotionScope Portable Report</h1>
    <div class="meta">Page: ${escapeHtml(currentReport.page || 'Local capture')} · Duration: ${escapeHtml(format(currentReport.durationMs / 1000, 2))} s · Probe overhead: ${escapeHtml(overheadText)}</div>
    <section>
      <h2>Visible Main-Thread rAF Summary</h2>
      <table>
        <thead><tr><th>Metric</th><th>Value</th></tr></thead>
        <tbody>
          <tr><td>Visible frames</td><td>${escapeHtml(sum.frames)}</td></tr>
          <tr><td>Visible rAF rate (Hz)</td><td>${escapeHtml(sum.fps ?? '—')}</td></tr>
          <tr><td>Median / p95 / p99 interval (ms)</td><td>${escapeHtml(sum.median ?? '—')} / ${escapeHtml(sum.p95 ?? '—')} / ${escapeHtml(sum.p99 ?? '—')}</td></tr>
          <tr><td>Slow intervals (&gt; ${escapeHtml(threshold)} ms)</td><td>${escapeHtml(sum.slow)}</td></tr>
          <tr><td>Dropped frames (est.)</td><td>${escapeHtml(sum.droppedFrames ?? 0)}</td></tr>
          <tr><td>Hidden-tab gaps excluded</td><td>${escapeHtml(sum.hiddenGapsCount ?? 0)} (${escapeHtml(format(sum.hiddenDurationMs || 0, 1))} ms)</td></tr>
          <tr><td>Long tasks / CLS</td><td>${escapeHtml(sum.longTasks ?? 0)} / ${escapeHtml(sum.cls ?? 0)}</td></tr>
        </tbody>
      </table>
    </section>
    ${compareSection}
    <section class="caveats">
      <h2>Measurement Caveats &amp; Privacy</h2>
      <ul>
        <li>rAF intervals measure main-thread animation callbacks, not compositor or physical display FPS (60/90/120/144 Hz and VRR caveats apply).</li>
        <li>LoAF and Long Task overlap indicates temporal correlation, not causal root cause.</li>
        <li>Hidden-tab intervals are excluded from visible rAF percentiles.</li>
        <li>Zero PII, zero typed keystroke values, and zero network requests.</li>
      </ul>
    </section>
  </main>
</body>
</html>
`;
}

export function buildPortableReportZip(currentReport, options = {}) {
  validate(currentReport);
  const threshold = options.threshold || 25;
  const baselineReport = options.baselineReport || null;
  if (baselineReport) {
    validate(baselineReport);
  }

  const comparison = baselineReport
    ? compareReports(baselineReport, currentReport, { threshold })
    : null;

  const entries = [
    { name: 'report.json', data: JSON.stringify(currentReport, null, 2) },
    { name: 'frames.csv', data: exportFramesCSV(currentReport, { threshold }) },
    { name: 'report.ndjson', data: exportNDJSON(currentReport) }
  ];

  if (baselineReport && comparison) {
    entries.push(
      { name: 'baseline.json', data: JSON.stringify(baselineReport, null, 2) },
      { name: 'comparison.json', data: JSON.stringify(comparison, null, 2) },
      {
        name: 'comparison.csv',
        data: exportComparisonCSV(comparison, {
          baselinePage: baselineReport.page,
          currentPage: currentReport.page
        })
      }
    );
  }

  entries.push({
    name: 'summary.html',
    data: buildPortableSummaryHtml(currentReport, comparison, { threshold })
  });

  const manifest = {
    format: 'motionscope-portable-report',
    schemaVersion: 1,
    exportedAt: options.exportedAt || new Date().toISOString(),
    mode: baselineReport ? 'comparison' : 'single',
    thresholdMs: threshold,
    files: ['manifest.json', ...entries.map(e => e.name)],
    privacy: {
      zeroPII: true,
      zeroNetwork: true,
      zeroTypedKeyValues: true
    },
    caveats: [
      'rAF intervals measure main-thread animation callbacks, not compositor or display FPS.',
      'LoAF and LongTask overlap indicates temporal correlation, not causal root cause.',
      'Hidden-tab gaps are excluded from visible rAF percentiles.'
    ]
  };

  const allEntries = [
    { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    ...entries
  ];

  const bytes = encodeZip(allEntries);
  return {
    bytes,
    files: allEntries.map(e => e.name),
    manifest
  };
}

export default {
  crc32,
  validateZipEntryName,
  encodeZip,
  readPortableZip,
  escapeHtml,
  buildPortableSummaryHtml,
  buildPortableReportZip
};
