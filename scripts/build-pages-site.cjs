'use strict';

/**
 * Zephyr Labs — Offline-First Static Site & PWA Builder for Free GitHub Pages
 *
 * Stages a deterministic, zero-dependency, offline-capable static site in
 * `dist-pages/` for iPhone, iPad, and desktop browsers:
 *  - Portal (`index.html`, `style.css`, `portal.js`, `manifest.webmanifest`,
 *    `sw.js`, `icon.svg`, `.nojekyll`) with strict CSP and zero external CDNs.
 *  - Verified runtime assets for Foundry, Dimension, and Reality sourced
 *    directly from `desktop/prepare.cjs`'s `PRODUCT_ASSETS` (no tests, no
 *    symlinks, no `node_modules`).
 *  - MotionScope Report Studio static viewer (`motionscope/report.html` and
 *    its referenced JS/CSS/icon modules).
 *  - Deterministic `SITE_MANIFEST.json` with SHA-256 hashes of every staged file.
 *
 * License: MIT
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const {
  PRODUCT_ASSETS,
  parseHtmlReferences,
  parseJsAssetReferences
} = require('../desktop/prepare.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, 'dist-pages');

const PORTAL_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";

const MOTIONSCOPE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const MOTIONSCOPE_STUDIO_ASSETS = [
  'report.html',
  'report.css',
  'report.js',
  'metrics.js',
  'schema.js',
  'storage.js',
  'compare.js',
  'portable-zip.js',
  'icon48.png',
  'icon128.png'
];

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function assertSafeSourceFile(srcPath, allowedRoot) {
  const realRoot = fs.realpathSync(allowedRoot);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing source asset: ${srcPath}`);
  }
  const lstat = fs.lstatSync(srcPath);
  if (lstat.isSymbolicLink()) {
    throw new Error(`Symlink rejected in static site source: ${srcPath}`);
  }
  if (!lstat.isFile()) {
    throw new Error(`Source asset is not a regular file: ${srcPath}`);
  }
  const realSrc = fs.realpathSync(srcPath);
  if (realSrc !== realRoot && !realSrc.startsWith(realRoot + path.sep)) {
    throw new Error(`Source asset escapes repository root: ${srcPath}`);
  }
}

function copySafeFile(srcPath, destPath, allowedRoot) {
  assertSafeSourceFile(srcPath, allowedRoot);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(srcPath, destPath);
}

function listStagedFiles(baseDir, relPrefix = '') {
  const out = [];
  if (!fs.existsSync(baseDir)) return out;
  const entries = fs.readdirSync(baseDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  for (const entry of entries) {
    const full = path.join(baseDir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      throw new Error(`Symlink rejected in staged site: ${rel}`);
    }
    if (entry.isDirectory()) {
      out.push(...listStagedFiles(full, rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

function verifyMotionScopeStudioAssets(studioDir) {
  const realRoot = fs.realpathSync(studioDir);
  const errors = [];
  const checkRef = (fromRel, kind, ref) => {
    const resolved = path.resolve(path.dirname(path.join(studioDir, fromRel)), ref);
    if (resolved !== studioDir && !resolved.startsWith(studioDir + path.sep)) {
      errors.push(`MotionScope Studio reference escapes root: ${fromRel} -> ${ref}`);
      return;
    }
    if (!fs.existsSync(resolved)) {
      errors.push(`Missing MotionScope Studio ${kind} asset "${ref}" referenced by ${fromRel}`);
      return;
    }
    if (fs.lstatSync(resolved).isSymbolicLink()) {
      errors.push(`Symlink rejected in MotionScope Studio: ${ref}`);
      return;
    }
    const realTarget = fs.realpathSync(resolved);
    if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
      errors.push(`MotionScope Studio asset escapes canonical root: ${ref}`);
    }
  };

  for (const rel of listStagedFiles(studioDir)) {
    const full = path.join(studioDir, rel);
    const ext = path.extname(rel).toLowerCase();
    if (ext === '.html') {
      const html = fs.readFileSync(full, 'utf8');
      for (const { kind, ref } of parseHtmlReferences(html)) {
        checkRef(rel, kind, ref);
      }
    } else if (ext === '.js' || ext === '.mjs') {
      const js = fs.readFileSync(full, 'utf8');
      for (const { kind, ref } of parseJsAssetReferences(js)) {
        checkRef(rel, kind, ref);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`MotionScope Studio verification failed:\n - ${errors.join('\n - ')}`);
  }
}

function renderIconSvg() {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="Zephyr Labs">',
    '  <rect width="512" height="512" rx="112" fill="#0b1018"/>',
    '  <rect x="28" y="28" width="456" height="456" rx="88" fill="none" stroke="#243548" stroke-width="10"/>',
    '  <path d="M132 152h248v44L204 316h176v44H132v-44l176-120H132z" fill="#68e1bd"/>',
    '  <circle cx="376" cy="144" r="20" fill="#7ab8ff"/>',
    '</svg>',
    ''
  ].join('\n');
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB (strictly opaque)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function renderIconPng(size, { fullBleed = false, maskable = false } = {}) {
  const rgb = Buffer.alloc(size * size * 3);
  const scale = maskable ? 0.62 : 1.0;
  const inRoundedBorder = (gx, gy) => {
    const cx = Math.abs(gx - 256) - (228 - 88);
    const cy = Math.abs(gy - 256) - (228 - 88);
    const ox = Math.max(cx, 0);
    const oy = Math.max(cy, 0);
    const dist = Math.hypot(ox, oy) + Math.min(Math.max(cx, cy), 0) - 88;
    return Math.abs(dist) <= 5;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx0 = ((x + 0.5) / size) * 512;
      const gy0 = ((y + 0.5) / size) * 512;
      const gx = (gx0 - 256) / scale + 256;
      const gy = (gy0 - 256) / scale + 256;
      let r = 11;
      let g = 16;
      let b = 24;
      if (!fullBleed && !maskable && inRoundedBorder(gx0, gy0)) {
        r = 36;
        g = 53;
        b = 72;
      }
      const inTopBar = gx >= 132 && gx <= 380 && gy >= 152 && gy <= 196;
      const inBotBar = gx >= 132 && gx <= 380 && gy >= 316 && gy <= 360;
      let inDiag = false;
      if (gy >= 196 && gy <= 316) {
        const t = (gy - 196) / 120;
        const left = 308 - 176 * t;
        const right = 380 - 176 * t;
        inDiag = gx >= left && gx <= right;
      }
      if (inTopBar || inBotBar || inDiag) {
        r = 104;
        g = 225;
        b = 189;
      }
      if (Math.hypot(gx - 376, gy - 144) <= 20) {
        r = 122;
        g = 184;
        b = 255;
      }
      const idx = (y * size + x) * 3;
      rgb[idx] = r;
      rgb[idx + 1] = g;
      rgb[idx + 2] = b;
    }
  }
  return encodeRgbPng(size, size, rgb);
}

function renderManifest() {
  return JSON.stringify(
    {
      name: 'Zephyr Labs — Offline Studio Suite',
      short_name: 'Zephyr Labs',
      description:
        'Offline-first engineering, 3D scene, physics, and motion analysis tools for iPhone, iPad, and desktop browsers.',
      start_url: './index.html',
      scope: './',
      display: 'standalone',
      orientation: 'any',
      background_color: '#0b1018',
      theme_color: '#0b1018',
      icons: [
        {
          src: './icon.svg',
          sizes: 'any',
          type: 'image/svg+xml',
          purpose: 'any'
        },
        {
          src: './icon-192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any'
        },
        {
          src: './icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any'
        },
        {
          src: './icon-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable'
        }
      ]
    },
    null,
    2
  ) + '\n';
}

function renderPortalCss() {
  return `*, *::before, *::after {
  box-sizing: border-box;
}

:root {
  color-scheme: dark;
  --bg: #0b1018;
  --surface: #121a26;
  --surface-alt: #182333;
  --border: #2a3a50;
  --text: #edf3fa;
  --muted: #a6b7ca;
  --accent: #68e1bd;
  --accent-ink: #07221b;
  --link: #8ec5ff;
  --warn-bg: #241e12;
  --warn-border: #634d22;
  --warn-text: #f3d28b;
}

html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  line-height: 1.5;
  -webkit-text-size-adjust: 100%;
}

.skip-link {
  position: fixed;
  top: -60px;
  left: 12px;
  z-index: 100;
  padding: 8px 14px;
  border-radius: 6px;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 700;
  text-decoration: none;
}

.skip-link:focus {
  top: 10px;
  outline: 2px solid var(--text);
  outline-offset: 2px;
}

.topbar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: max(14px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) 14px max(20px, env(safe-area-inset-left));
  background: rgba(11, 16, 24, 0.94);
  border-bottom: 1px solid var(--border);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-decoration: none;
  color: var(--text);
}

.brand img {
  width: 28px;
  height: 28px;
  border-radius: 6px;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--accent);
  font-size: 0.82rem;
  font-weight: 600;
}

.container {
  max-width: 1120px;
  margin: 0 auto;
  padding: 24px max(18px, env(safe-area-inset-right)) max(40px, env(safe-area-inset-bottom)) max(18px, env(safe-area-inset-left));
}

.hero {
  padding: 20px 0 24px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 24px;
}

.eyebrow {
  margin: 0 0 8px;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--accent);
}

h1 {
  margin: 0 0 10px;
  font-size: clamp(1.75rem, 4vw, 2.5rem);
  line-height: 1.15;
}

.lead {
  margin: 0;
  max-width: 68ch;
  color: var(--muted);
  font-size: 1rem;
}

h2 {
  margin: 0 0 14px;
  font-size: 1.25rem;
}

.grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
  margin-bottom: 28px;
}

.card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
  padding: 18px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface);
}

.card-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.card h3 {
  margin: 0;
  font-size: 1.15rem;
}

.badge {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  color: var(--muted);
  white-space: nowrap;
}

.card p {
  margin: 0;
  color: var(--muted);
  font-size: 0.94rem;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 4px;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 8px;
  font-weight: 600;
  font-size: 0.94rem;
  text-decoration: none;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  color: var(--text);
}

.btn-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}

.btn:focus-visible, a:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

.panel {
  padding: 18px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface);
  margin-bottom: 20px;
}

.panel-warn {
  background: var(--warn-bg);
  border-color: var(--warn-border);
}

.panel-warn h2 {
  color: var(--warn-text);
}

.panel ul {
  margin: 8px 0 0;
  padding-left: 20px;
  color: var(--muted);
}

.panel li {
  margin: 6px 0;
}

.panel a:not(.btn) {
  color: var(--link);
}

.release-links {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}

.footer {
  margin-top: 28px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.85rem;
}

@media (min-width: 720px) {
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (prefers-reduced-motion: reduce) {
  * {
    scroll-behavior: auto !important;
    transition: none !important;
    animation: none !important;
  }
}
`;
}

function renderPortalHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta http-equiv="Content-Security-Policy" content="${PORTAL_CSP}">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="Zephyr Labs">
  <meta name="theme-color" content="#0b1018">
  <title>Zephyr Labs — Offline Web Suite</title>
  <link rel="manifest" href="./manifest.webmanifest">
  <link rel="icon" href="./icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png">
  <link rel="stylesheet" href="./style.css">
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="topbar">
    <a class="brand" href="./index.html">
      <img src="./icon.svg" alt="" width="28" height="28">
      <span>ZEPHYR LABS</span>
    </a>
    <span id="offline-status" class="status-pill" role="status" aria-live="polite">Checking offline cache…</span>
  </header>

  <main id="main" class="container" tabindex="-1">
    <section class="hero">
      <p class="eyebrow">OFFLINE-FIRST · ZERO ACCOUNTS · ZERO TELEMETRY · MIT LICENSED</p>
      <h1>Zephyr Labs Web Suite</h1>
      <p class="lead">
        Standalone scientific, electronics, 3D scene, and motion analysis tools designed to run
        locally in Safari on iPhone and iPad as well as desktop browsers, cached offline via Service Worker.
      </p>
    </section>

    <section aria-labelledby="apps-heading">
      <h2 id="apps-heading">Launch Web Applications</h2>
      <div class="grid">
        <article class="card">
          <div>
            <div class="card-header">
              <h3>Zephyr Foundry</h3>
              <span class="badge">Electronics &amp; 3D CAD</span>
            </div>
            <p>Parametric ESP32/MCU electronics, ERC rules, OBB layout, CSG enclosures, and STL/3MF/SCAD/KiCad export.</p>
          </div>
          <div class="card-actions">
            <a class="btn btn-primary" href="./foundry/index.html">Open Foundry</a>
          </div>
        </article>

        <article class="card">
          <div>
            <div class="card-header">
              <h3>Zephyr Dimension</h3>
              <span class="badge">WebGL 1.0 3D Studio</span>
            </div>
            <p>WebGL 1.0 scene studio with approximate untextured PBR shading, glTF 2.0 import, quaternion &amp; cubic animation curves, scroll stories, and offline HTML/ESM export.</p>
          </div>
          <div class="card-actions">
            <a class="btn btn-primary" href="./dimension/index.html">Open Dimension</a>
          </div>
        </article>

        <article class="card">
          <div>
            <div class="card-header">
              <h3>Zephyr Reality</h3>
              <span class="badge">2D / 3D Physics</span>
            </div>
            <p>Symplectic &amp; adaptive integrators, 3D rotation/contacts, eval-free SI expression AST, and verification labs.</p>
          </div>
          <div class="card-actions">
            <a class="btn btn-primary" href="./reality/index.html">Open Reality 2D</a>
            <a class="btn" href="./reality/spatial.html">Open Spatial 3D Lab</a>
          </div>
        </article>

        <article class="card">
          <div>
            <div class="card-header">
              <h3>MotionScope Report Studio</h3>
              <span class="badge">Offline Viewer</span>
            </div>
            <p>Inspect MotionScope JSON traces, scrub frame intervals, run A/B regression comparisons, and export portable ZIPs offline.</p>
          </div>
          <div class="card-actions">
            <a class="btn btn-primary" href="./motionscope/report.html">Open Report Studio</a>
          </div>
        </article>
      </div>
    </section>

    <section class="panel" aria-labelledby="releases-heading">
      <h2 id="releases-heading">Desktop Apps &amp; Chromium Extension (Free GitHub Releases)</h2>
      <p>
        Need native desktop packaging or live MotionScope MV3 tab capture? Download prebuilt, zero-cost artifacts directly from GitHub Releases:
      </p>
      <ul>
        <li><strong>Windows x64:</strong> Portable unsigned <code>.exe</code> builds for Foundry, Dimension, and Reality.</li>
        <li><strong>macOS Intel (x64) &amp; Apple Silicon (arm64):</strong> Unsigned / ad-hoc-signed <code>.dmg</code> builds (no paid Apple Developer notarization).</li>
        <li><strong>Linux x64:</strong> <code>.AppImage</code> and <code>.deb</code> packages.</li>
        <li><strong>MotionScope MV3 Extension:</strong> Cross-platform Chromium unpacked <code>.zip</code> for live tab recording.</li>
      </ul>
      <div class="release-links">
        <a class="btn btn-primary" href="https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/releases" rel="noopener noreferrer">Download from GitHub Releases</a>
      </div>
    </section>

    <section class="panel panel-warn" aria-labelledby="ios-notes-heading">
      <h2 id="ios-notes-heading">iPhone &amp; iPad Offline Guide &amp; WebKit Limitations</h2>
      <ul>
        <li><strong>Add to Home Screen:</strong> In iOS/iPadOS Safari, tap <em>Share</em> &rarr; <em>Add to Home Screen</em> for standalone full-screen launch and more durable offline cache retention.</li>
        <li><strong>7-Day ITP Cache Eviction:</strong> Regular Safari tabs that are not added to the Home Screen may have Service Worker caches and script-writable storage cleared by WebKit after 7 days without user interaction.</li>
        <li><strong>WebGL &amp; Memory Bounds:</strong> iPhone and iPad GPUs enforce tighter WebGL memory limits than desktop GPUs; very large meshes in Foundry or Dimension may reduce frame rate or trigger context loss on older devices.</li>
        <li><strong>File Exports on iOS:</strong> Exports use standard Blob downloads saved to the iOS Files app rather than the desktop File System Access API.</li>
        <li><strong>MotionScope Scope on iOS:</strong> The Report Studio viewer, demo data, JSON import, and A/B comparison work fully offline on iOS/iPadOS, while live Manifest V3 tab capture is only available on desktop Chromium (iOS Safari extensions require a paid Apple Developer membership and Xcode wrapper).</li>
      </ul>
    </section>

    <footer class="footer">
      Zephyr Labs · MIT Licensed · Hosted on free GitHub Pages · Zero tracking, zero external CDNs, zero required accounts.
    </footer>
  </main>

  <script src="./portal.js" defer></script>
</body>
</html>
`;
}

function renderPortalJs() {
  return `'use strict';

(function initZephyrPortal() {
  const statusEl = document.getElementById('offline-status');

  function setStatus(text) {
    if (statusEl) {
      statusEl.textContent = text;
    }
  }

  function updateConnectivityLabel(swReady) {
    const online = typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
    if (!online) {
      setStatus(swReady ? 'Offline mode · Cached locally' : 'Offline mode');
      return;
    }
    setStatus(swReady ? 'Offline ready · Service Worker active' : 'Online · Local static suite');
  }

  let swReady = false;
  updateConnectivityLabel(false);

  window.addEventListener('online', () => updateConnectivityLabel(swReady));
  window.addEventListener('offline', () => updateConnectivityLabel(swReady));

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then(registration => {
        if (registration.active) {
          swReady = true;
          updateConnectivityLabel(true);
        }
        return navigator.serviceWorker.ready;
      })
      .then(() => {
        swReady = true;
        updateConnectivityLabel(true);
      })
      .catch(() => {
        updateConnectivityLabel(false);
      });
  }
})();
`;
}

function renderSwRegisterJs() {
  return `'use strict';

(function registerZephyrServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const proto = window.location && window.location.protocol;
  if (proto !== 'http:' && proto !== 'https:') return;
  const scriptSrc = (document.currentScript && document.currentScript.src) || '';
  const swUrl = scriptSrc ? new URL('./sw.js', scriptSrc) : new URL('../sw.js', window.location.href);
  const scopeUrl = new URL('./', swUrl);
  navigator.serviceWorker.register(swUrl.href, { scope: scopeUrl.pathname }).catch(() => {});
})();
`;
}

function injectPwaIntoStagedHtml(html, { csp = null } = {}) {
  const headTags = [
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
    '<link rel="manifest" href="../manifest.webmanifest">',
    '<link rel="apple-touch-icon" sizes="180x180" href="../apple-touch-icon.png">'
  ].join('');
  const swTag = '<script src="../sw-register.js" defer></script>';
  let out = html;
  if (csp && !/http-equiv=["']Content-Security-Policy["']/i.test(out)) {
    const cspTag = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
    if (/<meta\s+charset=["'][^"']+["'][^>]*>/i.test(out)) {
      out = out.replace(/(<meta\s+charset=["'][^"']+["'][^>]*>)/i, '$1' + cspTag);
    } else if (/<head\b[^>]*>/i.test(out)) {
      out = out.replace(/(<head\b[^>]*>)/i, '$1' + cspTag);
    } else {
      out = cspTag + out;
    }
  }
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, headTags + '</head>');
  } else if (/<link\b[^>]*rel=["']stylesheet["'][^>]*>/i.test(out)) {
    out = out.replace(/(<link\b[^>]*rel=["']stylesheet["'][^>]*>)/i, '$1' + headTags);
  }
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, swTag + '</body>');
  } else if (/<\/html>/i.test(out)) {
    out = out.replace(/<\/html>/i, swTag + '</html>');
  } else {
    out += swTag;
  }
  return out;
}

function renderServiceWorker(cacheName, precacheAssets) {
  const assetsJson = JSON.stringify(precacheAssets, null, 2);
  return `'use strict';

const CACHE_NAME = ${JSON.stringify(cacheName)};
const PRECACHE_ASSETS = ${assetsJson};

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key.startsWith('zephyr-pages-') && key !== CACHE_NAME)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  const scopePathname = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePathname)) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(cache =>
      cache.match(request, { ignoreSearch: true }).then(cached => {
        if (cached) {
          return cached;
        }
        const indexLookup =
          request.mode === 'navigate' || url.pathname.endsWith('/')
            ? cache.match(
                new URL(
                  url.pathname.endsWith('/')
                    ? url.pathname + 'index.html'
                    : url.pathname + '/index.html',
                  url.origin
                ),
                { ignoreSearch: true }
              )
            : Promise.resolve(undefined);
        return indexLookup.then(dirCached => {
          if (dirCached) {
            return dirCached;
          }
          return fetch(request)
            .then(response => {
              if (response && response.status === 200 && response.type === 'basic') {
                const copy = response.clone();
                cache.put(request, copy).catch(() => {});
              }
              return response;
            })
            .catch(() => {
              if (request.mode === 'navigate') {
                return cache.match('./index.html');
              }
              return new Response('Offline resource unavailable', {
                status: 503,
                statusText: 'Service Unavailable',
                headers: { 'Content-Type': 'text/plain; charset=utf-8' }
              });
            });
        });
      })
    )
  );
});
`;
}

function buildPagesSite({ repoRoot = REPO_ROOT, outDir = DEFAULT_OUT_DIR } = {}) {
  const absRepo = path.resolve(repoRoot);
  const absOut = path.resolve(outDir);

  if (fs.existsSync(absOut)) {
    fs.rmSync(absOut, { recursive: true, force: true });
  }
  fs.mkdirSync(absOut, { recursive: true });

  // 1. Copy verified runtime assets for Foundry, Dimension, and Reality from desktop/prepare.cjs
  for (const product of ['foundry', 'dimension', 'reality']) {
    const assets = PRODUCT_ASSETS[product];
    if (!Array.isArray(assets) || assets.length === 0) {
      throw new Error(`PRODUCT_ASSETS missing entries for ${product}`);
    }
    for (const rel of assets) {
      const src = path.join(absRepo, product, rel);
      const dest = path.join(absOut, product, rel);
      copySafeFile(src, dest, absRepo);
    }
  }

  // 2. Copy MotionScope Report Studio static files
  const motionScopeDest = path.join(absOut, 'motionscope');
  for (const rel of MOTIONSCOPE_STUDIO_ASSETS) {
    const src = path.join(absRepo, 'motionscope', 'extension', rel);
    const dest = path.join(motionScopeDest, rel);
    copySafeFile(src, dest, absRepo);
  }
  // UX-R8-01: Stage motionscope/index.html from report.html so trailing-slash /motionscope/ resolves online & offline
  copySafeFile(
    path.join(absRepo, 'motionscope', 'extension', 'report.html'),
    path.join(motionScopeDest, 'index.html'),
    absRepo
  );
  verifyMotionScopeStudioAssets(motionScopeDest);

  // 3. Write Portal static files & PNG icons (before sw.js so we can hash them deterministically)
  fs.writeFileSync(path.join(absOut, '.nojekyll'), '');
  fs.writeFileSync(path.join(absOut, 'icon.svg'), renderIconSvg(), 'utf8');
  fs.writeFileSync(path.join(absOut, 'apple-touch-icon.png'), renderIconPng(180, { fullBleed: true }));
  fs.writeFileSync(path.join(absOut, 'icon-192.png'), renderIconPng(192));
  fs.writeFileSync(path.join(absOut, 'icon-512.png'), renderIconPng(512));
  fs.writeFileSync(path.join(absOut, 'icon-maskable-512.png'), renderIconPng(512, { fullBleed: true, maskable: true }));
  fs.writeFileSync(path.join(absOut, 'manifest.webmanifest'), renderManifest(), 'utf8');
  fs.writeFileSync(path.join(absOut, 'style.css'), renderPortalCss(), 'utf8');
  fs.writeFileSync(path.join(absOut, 'index.html'), renderPortalHtml(), 'utf8');
  fs.writeFileSync(path.join(absOut, 'portal.js'), renderPortalJs(), 'utf8');
  fs.writeFileSync(path.join(absOut, 'sw-register.js'), renderSwRegisterJs(), 'utf8');

  // Inject PWA metadata & sw-register.js into staged app HTML copies only (source HTML stays pure for file:///Electron/MV3)
  const stagedAppEntries = [
    { rel: 'foundry/index.html' },
    { rel: 'dimension/index.html' },
    { rel: 'reality/index.html' },
    { rel: 'reality/spatial.html' },
    { rel: 'motionscope/index.html', csp: MOTIONSCOPE_CSP },
    { rel: 'motionscope/report.html', csp: MOTIONSCOPE_CSP }
  ];
  for (const { rel, csp } of stagedAppEntries) {
    const stagedHtmlPath = path.join(absOut, rel);
    if (fs.existsSync(stagedHtmlPath)) {
      const origHtml = fs.readFileSync(stagedHtmlPath, 'utf8');
      fs.writeFileSync(stagedHtmlPath, injectPwaIntoStagedHtml(origHtml, { csp }), 'utf8');
    }
  }

  // 4. Compute deterministic precache list & versioned cache name
  const preSwFiles = listStagedFiles(absOut).filter(
    rel => rel !== '.nojekyll' && rel !== 'sw.js' && rel !== 'SITE_MANIFEST.json'
  );
  const versionHasher = crypto.createHash('sha256');
  for (const rel of preSwFiles) {
    const buf = fs.readFileSync(path.join(absOut, rel));
    versionHasher.update(rel);
    versionHasher.update('\0');
    versionHasher.update(sha256Buffer(buf));
    versionHasher.update('\n');
  }
  const cacheName = `zephyr-pages-${versionHasher.digest('hex').slice(0, 12)}`;
  const precacheAssets = ['./', ...preSwFiles.map(rel => `./${rel}`)];

  fs.writeFileSync(
    path.join(absOut, 'sw.js'),
    renderServiceWorker(cacheName, precacheAssets),
    'utf8'
  );

  // 5. Generate deterministic SITE_MANIFEST.json covering every staged file
  const allStagedFiles = listStagedFiles(absOut).filter(rel => rel !== 'SITE_MANIFEST.json');
  const manifestEntries = allStagedFiles.map(rel => {
    const buf = fs.readFileSync(path.join(absOut, rel));
    return {
      path: rel,
      size: buf.length,
      sha256: sha256Buffer(buf)
    };
  });

  const siteManifest = {
    schemaVersion: 1,
    generator: 'scripts/build-pages-site.cjs',
    cacheName,
    fileCount: manifestEntries.length,
    files: manifestEntries
  };

  fs.writeFileSync(
    path.join(absOut, 'SITE_MANIFEST.json'),
    JSON.stringify(siteManifest, null, 2) + '\n',
    'utf8'
  );

  return {
    outDir: absOut,
    cacheName,
    fileCount: manifestEntries.length,
    precacheCount: precacheAssets.length,
    manifest: siteManifest
  };
}

module.exports = {
  DEFAULT_OUT_DIR,
  PORTAL_CSP,
  MOTIONSCOPE_CSP,
  MOTIONSCOPE_STUDIO_ASSETS,
  buildPagesSite,
  listStagedFiles,
  verifyMotionScopeStudioAssets
};

if (require.main === module) {
  let outDir = DEFAULT_OUT_DIR;
  const outIdx = process.argv.indexOf('--out');
  if (outIdx !== -1 && process.argv[outIdx + 1]) {
    outDir = path.resolve(process.argv[outIdx + 1]);
  }
  const result = buildPagesSite({ outDir });
  console.log(
    JSON.stringify({
      ok: true,
      outDir: result.outDir,
      cacheName: result.cacheName,
      fileCount: result.fileCount,
      precacheCount: result.precacheCount
    })
  );
}
