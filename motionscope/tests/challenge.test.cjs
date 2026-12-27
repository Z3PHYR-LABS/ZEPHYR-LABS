'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { summarize } = require('../metrics.cjs');
const { validate } = require('../schema.cjs');
const { compareReports, exportComparisonCSV } = require('../compare.cjs');
const {
  encodeZip,
  readPortableZip,
  escapeHtml,
  buildPortableReportZip
} = require('../portable-zip.cjs');

const decoder = new TextDecoder('utf-8', { fatal: true });

function makeBeforeAfterReports() {
  // Controlled "before" (janky run with 120ms longtask, layout-shift, and a hidden-tab gap)
  const jankyFrames = [];
  for (let i = 0; i < 60; i++) {
    const time = i < 30 ? (i + 1) * 33.3 : 4000 + (i - 29) * 33.3;
    jankyFrames.push({
      time: Math.round(time * 100) / 100,
      dt: i % 2 === 0 ? 16.7 : 50.0
    });
  }
  const jankyReport = {
    schemaVersion: 1,
    page: 'http://127.0.0.1/jank.html?mode=before',
    recordedAt: '2026-12-25T12:00:00.000Z',
    durationMs: 6000,
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames: jankyFrames,
    events: [
      { kind: 'longtask', time: 500, duration: 120 },
      { kind: 'loaf', time: 500, duration: 120, blockingDuration: 70, scripts: [{ sourceURL: 'http://127.0.0.1/jank.html', duration: 115 }] },
      { kind: 'layout-shift', time: 800, value: 0.25, hadRecentInput: false },
      { kind: 'visibility', time: 1100, state: 'hidden' },
      { kind: 'visibility', time: 3900, state: 'visible' }
    ],
    animations: [],
    support: { longtask: true, 'layout-shift': true, loaf: true },
    truncated: false,
    endReason: 'user',
    overhead: {
      instrumentationMs: 1.8,
      avgFrameOverheadMs: 0.03,
      p95FrameOverheadMs: 0.05,
      maxFrameOverheadMs: 0.09,
      overheadPercent: 0.03,
      sampleCount: 60
    }
  };

  // Controlled "after" (optimized run: steady 60Hz, zero long tasks, zero CLS)
  const optimizedReport = {
    schemaVersion: 1,
    page: 'http://127.0.0.1/jank.html?mode=after',
    recordedAt: '2026-12-25T12:01:00.000Z',
    durationMs: 2000,
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames: Array.from({ length: 120 }, (_, i) => ({
      time: Math.round((i + 1) * 16.67 * 100) / 100,
      dt: 16.67
    })),
    events: [],
    animations: [],
    support: { longtask: true, 'layout-shift': true, loaf: true },
    truncated: false,
    endReason: 'user',
    overhead: {
      instrumentationMs: 2.4,
      avgFrameOverheadMs: 0.02,
      p95FrameOverheadMs: 0.04,
      maxFrameOverheadMs: 0.06,
      overheadPercent: 0.12,
      sampleCount: 120
    }
  };

  return { jankyReport, optimizedReport };
}

test('MotionScope Challenge Fixture (motionscope-7): jank.html exists, is offline-safe, has strict CSP, and zero eval/PII', () => {
  const fixturePath = path.join(__dirname, 'fixtures', 'jank.html');
  assert(fs.existsSync(fixturePath), 'jank.html fixture must exist');
  const content = fs.readFileSync(fixturePath, 'utf8');

  assert(content.includes('MotionScope Challenge Fixture'), 'Fixture must contain title');
  assert(content.includes('btn-jank-heavy'), 'Fixture must contain heavy jank control');
  assert(content.includes('btn-jank-mild'), 'Fixture must contain mild jank control');
  assert(content.includes('btn-smooth'), 'Fixture must contain smooth control');
  assert(content.includes('btn-thrash'), 'Fixture must contain layout thrashing control');
  assert(content.includes('btn-thrash-optimized'), 'Fixture must contain optimized batch layout control');
  assert(content.includes('btn-toggle-anim'), 'Fixture must contain animation toggle control');

  // Offline / security invariants
  assert.match(content, /Content-Security-Policy/i, 'jank.html must declare a Content-Security-Policy meta tag');
  assert.match(content, /connect-src\s+'none'/i, 'jank.html CSP must block network via connect-src none');
  assert(!/https?:\/\//i.test(content), 'jank.html must not reference external http/https resources');
  assert(!/\beval\s*\(|new\s+Function\s*\(/i.test(content), 'jank.html must not use eval or new Function');
  assert(!/<input\b/i.test(content), 'jank.html must not contain PII text inputs');
});

test('MotionScope Challenge Falsification: controlled before/after capture comparison, hidden-gap exclusion, and CSV export', () => {
  const { jankyReport, optimizedReport } = makeBeforeAfterReports();

  // Both reports must pass strict schema validation
  assert.doesNotThrow(() => validate(jankyReport));
  assert.doesNotThrow(() => validate(optimizedReport));

  const jankySummary = summarize(jankyReport);
  const optimizedSummary = summarize(optimizedReport);

  assert(jankySummary.hiddenGapsCount >= 1, 'Hidden-tab gap must be detected and excluded from visible percentiles');
  assert(jankySummary.hiddenDurationMs >= 2700, `Expected hidden gap >= 2700ms, got ${jankySummary.hiddenDurationMs}`);
  assert(jankySummary.slow > optimizedSummary.slow, 'Janky report must have more slow intervals than optimized');
  assert(jankySummary.droppedFrames > optimizedSummary.droppedFrames, 'Janky report must have more dropped frames');
  assert(jankySummary.longTasks > optimizedSummary.longTasks, 'Janky report must have more long tasks');
  assert(jankySummary.cls > optimizedSummary.cls, 'Janky report must have higher CLS');

  const comparison = compareReports(jankyReport, optimizedReport);
  assert(comparison, 'Comparison object must be generated');
  assert.equal(comparison.badges.fps, 'improved');
  assert.equal(comparison.badges.p95, 'improved');
  assert.equal(comparison.badges.slow, 'improved');
  assert.equal(comparison.badges.droppedFrames, 'improved');
  assert.equal(comparison.badges.longTasks, 'improved');
  assert.equal(comparison.badges.cls, 'improved');

  const csv = exportComparisonCSV(comparison, {
    baselinePage: jankyReport.page,
    currentPage: optimizedReport.page
  });
  assert(typeof csv === 'string' && csv.length > 0, 'Exported CSV report must be non-empty');
  assert(csv.includes('Metric'), 'CSV must contain Metric header');
  assert(csv.includes('improved'), 'CSV must record improved badges');
});

test('MotionScope Challenge Portable Report ZIP: single & A/B comparison round-trip, CRC-32, XSS escaping, and honest caveats', () => {
  const { jankyReport, optimizedReport } = makeBeforeAfterReports();

  // 1. Single-report portable ZIP
  const single = buildPortableReportZip(optimizedReport, {
    exportedAt: '2026-12-25T12:05:00.000Z'
  });
  const view = new DataView(single.bytes.buffer, single.bytes.byteOffset, single.bytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50, 'ZIP must start with PKZIP local file header magic');
  const parsedSingle = readPortableZip(single.bytes);
  assert.deepEqual(
    parsedSingle.files,
    ['manifest.json', 'report.json', 'frames.csv', 'report.ndjson', 'summary.html']
  );
  const singleManifest = JSON.parse(decoder.decode(parsedSingle.entries.get('manifest.json')));
  assert.equal(singleManifest.format, 'motionscope-portable-report');
  assert.equal(singleManifest.mode, 'single');
  assert.equal(singleManifest.privacy.zeroPII, true);
  assert.equal(singleManifest.privacy.zeroNetwork, true);

  // 2. Before/After A/B comparison portable ZIP with unmeasured overhead check
  const unmeasuredCurrent = {
    ...optimizedReport,
    page: 'http://127.0.0.1/jank.html?mode=after&a=1&b=2',
    overhead: undefined
  };
  const bundle = buildPortableReportZip(unmeasuredCurrent, {
    baselineReport: jankyReport,
    threshold: 25,
    exportedAt: '2026-12-25T12:06:00.000Z'
  });
  const parsed = readPortableZip(bundle.bytes);
  assert.deepEqual(
    parsed.files,
    [
      'manifest.json',
      'report.json',
      'frames.csv',
      'report.ndjson',
      'baseline.json',
      'comparison.json',
      'comparison.csv',
      'summary.html'
    ]
  );

  const manifest = JSON.parse(decoder.decode(parsed.entries.get('manifest.json')));
  assert.equal(manifest.mode, 'comparison');

  const compJson = JSON.parse(decoder.decode(parsed.entries.get('comparison.json')));
  assert.equal(compJson.badges.fps, 'improved');
  assert.equal(compJson.badges.droppedFrames, 'improved');

  const summaryHtml = decoder.decode(parsed.entries.get('summary.html'));
  assert.match(summaryHtml, /script-src 'none'/, 'summary.html must forbid script execution via CSP');
  assert.match(summaryHtml, /connect-src 'none'/, 'summary.html must forbid network connections via CSP');
  assert(summaryHtml.includes('mode=after&amp;a=1&amp;b=2'), 'Query ampersands must be HTML-escaped in summary.html');
  assert(summaryHtml.includes('Unmeasured'), 'Missing overhead must render explicit Unmeasured (Stage 6C SYS-036)');
  assert(/not compositor/i.test(summaryHtml), 'summary.html must state rAF intervals are not compositor FPS');
  assert(/temporal correlation, not causal/i.test(summaryHtml), 'summary.html must state LoAF correlation not causality');
  assert(/Hidden-tab intervals are excluded/i.test(summaryHtml), 'summary.html must state hidden-tab exclusion');

  // Defense-in-depth XSS check: schema rejects <script> in page URL, and escapeHtml escapes all HTML entities
  assert.throws(
    () => buildPortableReportZip({ ...optimizedReport, page: 'http://127.0.0.1/jank.html?<script>alert(1)</script>' }),
    /Unsafe|disallowed/i
  );
  assert.equal(
    escapeHtml('<script>alert("xss") & \'test\'</script>'),
    '&lt;script&gt;alert(&quot;xss&quot;) &amp; &#39;test&#39;&lt;/script&gt;'
  );
});

test('MotionScope Portable ZIP Falsification: rejects CRC-32 tampering, path traversal, invalid buffers, and invalid reports', () => {
  const { optimizedReport } = makeBeforeAfterReports();
  const { bytes } = buildPortableReportZip(optimizedReport);

  // Tamper one payload byte inside the ZIP -> CRC-32 check must reject
  const tampered = new Uint8Array(bytes);
  tampered[60] ^= 0xff;
  assert.throws(() => readPortableZip(tampered), /CRC-32 mismatch/i);

  // Path traversal entry names must be rejected
  assert.throws(() => encodeZip([{ name: '../escape.txt', data: 'nope' }]), /unsafe path segment/i);
  assert.throws(() => encodeZip([{ name: '/etc/passwd', data: 'nope' }]), /safe relative POSIX path/i);
  assert.throws(() => encodeZip([{ name: 'a\0b.txt', data: 'nope' }]), /control characters/i);

  // Invalid/truncated buffers must be rejected
  assert.throws(() => readPortableZip(new Uint8Array(10)), /too small/i);
  assert.throws(() => readPortableZip(new Uint8Array(64)), /EOCD/i);

  // Invalid report schema must be rejected before ZIP creation
  assert.throws(() => buildPortableReportZip({ schemaVersion: 999, frames: [] }));
});

test('MotionScope Portable ZIP ESM/CJS parity and report UI wiring', async () => {
  const { jankyReport, optimizedReport } = makeBeforeAfterReports();
  const esmMod = await import(pathToFileURL(path.join(__dirname, '..', 'extension', 'portable-zip.js')).href);

  const cjsBundle = buildPortableReportZip(optimizedReport, {
    baselineReport: jankyReport,
    exportedAt: '2026-12-25T12:10:00.000Z'
  });
  const esmBundle = esmMod.buildPortableReportZip(optimizedReport, {
    baselineReport: jankyReport,
    exportedAt: '2026-12-25T12:10:00.000Z'
  });

  assert.deepEqual(esmBundle.files, cjsBundle.files, 'ESM and CJS portable ZIP entry lists must match');
  assert.equal(esmBundle.bytes.length, cjsBundle.bytes.length, 'ESM and CJS portable ZIP byte lengths must match');
  assert.deepEqual(
    esmMod.readPortableZip(cjsBundle.bytes).files,
    readPortableZip(esmBundle.bytes).files,
    'ESM and CJS ZIP readers must cross-verify each other'
  );

  // Verify UI wiring in extension/report.html and extension/report.js
  const reportHtml = fs.readFileSync(path.join(__dirname, '..', 'extension', 'report.html'), 'utf8');
  const reportJs = fs.readFileSync(path.join(__dirname, '..', 'extension', 'report.js'), 'utf8');
  assert(reportHtml.includes('id="exportZip"'), 'report.html must expose #exportZip button');
  assert(reportJs.includes('buildPortableReportZip'), 'report.js must import and use buildPortableReportZip');
});

test('AUD-PR31-01 falsification: buildPortableReportZip passes custom threshold to frames.csv', () => {
  const reportWith35ms = {
    schemaVersion: 1,
    page: 'http://127.0.0.1/jank.html',
    recordedAt: '2026-12-25T12:00:00.000Z',
    durationMs: 1000,
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames: [
      { time: 16.67, dt: 16.67 },
      { time: 51.67, dt: 35.0 },
      { time: 111.67, dt: 60.0 }
    ],
    events: [],
    animations: []
  };

  const { bytes } = buildPortableReportZip(reportWith35ms, { threshold: 50 });
  const parsed = readPortableZip(bytes);
  const framesCsv = decoder.decode(parsed.entries.get('frames.csv'));
  const lines = framesCsv.trim().split(/\r?\n/);
  const rows = lines.slice(1).map(l => l.split(','));
  // Columns: frame_index,timestamp_ms,interval_dt_ms,instant_fps,is_slow,has_long_task,is_hidden_gap
  const row35 = rows.find(cols => Number(cols[2]) === 35);
  assert(row35, `Expected 35ms row in frames.csv: ${framesCsv}`);
  assert.equal(row35[4], 'false', `35ms frame must be marked is_slow=false at threshold=50, got: ${row35.join(',')}`);
  const row60 = rows.find(cols => Number(cols[2]) === 60);
  assert(row60, `Expected 60ms row in frames.csv: ${framesCsv}`);
  assert.equal(row60[4], 'true', `60ms frame must be marked is_slow=true at threshold=50, got: ${row60.join(',')}`);
});

test('AUD-PR31-02 falsification: readPortableZip rejects trailing bytes, mutated LFH method/CRC/flags, and unconsumed CD', () => {
  const { optimizedReport } = makeBeforeAfterReports();
  const { bytes } = buildPortableReportZip(optimizedReport);

  // (a) 16 trailing polyglot bytes appended to a valid ZIP -> must reject
  const withTrailer = new Uint8Array(bytes.length + 16);
  withTrailer.set(bytes, 0);
  withTrailer.fill(0x41, bytes.length);
  assert.throws(() => readPortableZip(withTrailer), /trailing|polyglot|comment|bounds/i);

  // (b) LFH compression method mutated to 8 (Deflate) -> must reject
  const badLfhMethod = new Uint8Array(bytes);
  new DataView(badLfhMethod.buffer).setUint16(8, 8, true);
  assert.throws(() => readPortableZip(badLfhMethod), /method|compression/i);

  // (c) LFH CRC-32 mutated to 0xdeadbeef -> must reject
  const badLfhCrc = new Uint8Array(bytes);
  new DataView(badLfhCrc.buffer).setUint32(14, 0xdeadbeef, true);
  assert.throws(() => readPortableZip(badLfhCrc), /CRC|header|mismatch/i);

  // (d) LFH encryption bit (bit 0) or data-descriptor bit (bit 3) mutated -> must reject
  const badLfhEncrypt = new Uint8Array(bytes);
  new DataView(badLfhEncrypt.buffer).setUint16(6, 0x0801, true);
  assert.throws(() => readPortableZip(badLfhEncrypt), /flag|encrypt|unsupported/i);

  const badLfhDesc = new Uint8Array(bytes);
  new DataView(badLfhDesc.buffer).setUint16(6, 0x0808, true);
  assert.throws(() => readPortableZip(badLfhDesc), /flag|descriptor|unsupported/i);
});

test('SEC-R5-002 falsification: readPortableZip rejects UNIX symlink entries in both CJS and ESM', async () => {
  const { optimizedReport } = makeBeforeAfterReports();
  const { bytes } = buildPortableReportZip(optimizedReport);
  const symlinkZip = new Uint8Array(bytes);
  const view = new DataView(symlinkZip.buffer, symlinkZip.byteOffset, symlinkZip.byteLength);
  let cdPos = -1;
  for (let i = 0; i <= symlinkZip.length - 46; i++) {
    if (view.getUint32(i, true) === 0x02014b50) { cdPos = i; break; }
  }
  assert(cdPos > 0, 'Central directory header must exist');
  view.setUint16(cdPos + 4, (3 << 8) | 20, true); // versionMadeBy: UNIX (3)
  view.setUint32(cdPos + 38, (0o120777 << 16) >>> 0, true); // externalAttr: S_IFLNK

  assert.throws(() => readPortableZip(symlinkZip), /symlink/i, 'CJS readPortableZip must reject UNIX symlink entry');
  const esmMod = await import('../extension/portable-zip.js');
  assert.throws(() => esmMod.readPortableZip(symlinkZip), /symlink/i, 'ESM readPortableZip must reject UNIX symlink entry');
});

test('SEC-R6-002 falsification: readPortableZip rejects macOS/Darwin (OS=19) symlink entries in both CJS and ESM', async () => {
  const { optimizedReport } = makeBeforeAfterReports();
  const { bytes } = buildPortableReportZip(optimizedReport);
  const macSymZip = new Uint8Array(bytes);
  const view = new DataView(macSymZip.buffer, macSymZip.byteOffset, macSymZip.byteLength);
  let cdPos = -1;
  for (let i = 0; i <= macSymZip.length - 46; i++) {
    if (view.getUint32(i, true) === 0x02014b50) { cdPos = i; break; }
  }
  assert(cdPos > 0, 'Central directory header must exist');
  view.setUint16(cdPos + 4, (19 << 8) | 20, true); // versionMadeBy: OS X / Darwin (19)
  view.setUint32(cdPos + 38, (0o120777 << 16) >>> 0, true); // externalAttr: POSIX S_IFLNK

  assert.throws(() => readPortableZip(macSymZip), /symlink/i, 'CJS readPortableZip must reject macOS/Darwin symlink entry');
  const esmMod = await import('../extension/portable-zip.js');
  assert.throws(() => esmMod.readPortableZip(macSymZip), /symlink/i, 'ESM readPortableZip must reject macOS/Darwin symlink entry');
});

test('AUD-PR31-03 falsification: schema allowlists Synthetic baseline label and A/B demo ZIP exports cleanly', () => {
  const { jankyReport, optimizedReport } = makeBeforeAfterReports();
  const syntheticBaseline = {
    ...jankyReport,
    synthetic: true,
    page: 'Synthetic baseline · unoptimized build'
  };
  const syntheticDemo = {
    ...optimizedReport,
    synthetic: true,
    page: 'Synthetic demo · not a measured website'
  };

  assert.doesNotThrow(() => validate(syntheticBaseline));
  const bundle = buildPortableReportZip(syntheticDemo, { baselineReport: syntheticBaseline });
  const parsed = readPortableZip(bundle.bytes);
  assert.equal(parsed.files.length, 8, 'A/B synthetic demo ZIP must contain all 8 files');
});

test('AUD-PR31-04 falsification: summary.html slow-interval label uses strict > threshold (not >=)', () => {
  const { optimizedReport } = makeBeforeAfterReports();
  const { bytes } = buildPortableReportZip(optimizedReport, { threshold: 25 });
  const parsed = readPortableZip(bytes);
  const summaryHtml = decoder.decode(parsed.entries.get('summary.html'));
  assert(summaryHtml.includes('(&gt; 25 ms)'), 'summary.html must label slow intervals as strictly > 25 ms');
  assert(!summaryHtml.includes('&gt;= 25 ms'), 'summary.html must NOT label slow intervals as >= 25 ms');
});

test('AUD-PR31-05 falsification: jank.html #btn-thrash genuinely forces layout reflow on every iteration', () => {
  const fixturePath = path.join(__dirname, 'fixtures', 'jank.html');
  const content = fs.readFileSync(fixturePath, 'utf8');
  const thrashIdx = content.indexOf("getElementById('btn-thrash').onclick");
  const nextIdx = content.indexOf("getElementById('btn-thrash-optimized').onclick");
  assert(thrashIdx > 0 && nextIdx > thrashIdx, 'btn-thrash handler must exist');
  const handler = content.slice(thrashIdx, nextIdx);
  // Must mutate width/style using loop variable `i` and read offsetWidth/offsetHeight to force a real reflow each iteration
  assert.match(handler, /target\.style\.width\s*=\s*[^;]*\bi\b/, 'btn-thrash must vary target.style.width per iteration using loop index i');
  assert.match(handler, /target\.offset(Width|Height)/, 'btn-thrash must read offsetWidth or offsetHeight inside loop to force reflow');
});

test('SEC-R8-002 falsification: readPortableZip rejects unparsed gap bytes between Central Directory end and EOCD in both CJS and ESM', async () => {
  const { optimizedReport } = makeBeforeAfterReports();
  const { bytes } = buildPortableReportZip(optimizedReport);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocdPos = i; break; }
  }
  assert(eocdPos > 0, 'EOCD must exist');

  // Insert 32 arbitrary bytes between end of Central Directory and EOCD without changing cdSize
  const gap = new Uint8Array(32).fill(0xaa);
  const mutated = new Uint8Array(bytes.length + gap.length);
  mutated.set(bytes.subarray(0, eocdPos), 0);
  mutated.set(gap, eocdPos);
  mutated.set(bytes.subarray(eocdPos), eocdPos + gap.length);

  assert.throws(
    () => readPortableZip(mutated),
    /central directory|trailing|unconsumed|gap|eocd/i,
    'CJS readPortableZip must reject gap bytes between Central Directory end and EOCD'
  );
  const esmMod = await import('../extension/portable-zip.js');
  assert.throws(
    () => esmMod.readPortableZip(mutated),
    /central directory|trailing|unconsumed|gap|eocd/i,
    'ESM readPortableZip must reject gap bytes between Central Directory end and EOCD'
  );
});

