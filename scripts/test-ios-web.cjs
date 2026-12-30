'use strict';

/**
 * Zephyr Labs — Offline PWA, iPhone/iPad Viewport & Security Verification Suite
 *
 * Modes:
 *  - `--unit-only`: Zero-Playwright deterministic build, manifest SHA-256,
 *    strict CSP, zero external asset URLs, valid Web App Manifest, Service
 *    Worker precache & syntax check, symlink rejection, and static workflow
 *    pinning/permissions audit.
 *  - Default (full): Runs all unit checks PLUS a canonical-contained local
 *    127.0.0.1 HTTP server and Playwright checks across iPhone (390x844) and
 *    iPad (820x1180) viewports, real Service Worker registration + offline
 *    reload (`context.setOffline(true)`), and optional WebKit viewport checks
 *    (reported honestly as `{ chromium: true, webkit: true|false }`).
 *
 * License: MIT
 */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const {
  PORTAL_CSP,
  MOTIONSCOPE_CSP,
  MOTIONSCOPE_STUDIO_ASSETS,
  buildPagesSite,
  listStagedFiles
} = require('./build-pages-site.cjs');
const { PRODUCT_ASSETS } = require('../desktop/prepare.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'zephyr-pages.yml');
const FEASIBILITY_DOC_PATH = path.join(REPO_ROOT, 'docs', 'engineering', 'IOS_WEB_FEASIBILITY.md');

const VIEWPORTS = [
  { name: 'iphone', width: 390, height: 844, isMobile: true, hasTouch: true },
  { name: 'ipad', width: 820, height: 1180, isMobile: true, hasTouch: true }
];

const APP_ROUTES = [
  '/',
  '/foundry/index.html',
  '/dimension/index.html',
  '/reality/index.html',
  '/reality/spatial.html',
  '/motionscope/report.html'
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8'
};

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function assertNoExternalTags(html, relPath) {
  const externalScriptRe = /<script\b[^>]*\bsrc\s*=\s*(?:"(https?:\/\/|\/\/)[^"]*"|'(https?:\/\/|\/\/)[^']*')/gi;
  const externalLinkRe = /<link\b[^>]*\bhref\s*=\s*(?:"(https?:\/\/|\/\/)[^"]*"|'(https?:\/\/|\/\/)[^']*')/gi;
  assert.equal(
    externalScriptRe.test(html),
    false,
    `External <script src> found in ${relPath}`
  );
  assert.equal(
    externalLinkRe.test(html),
    false,
    `External <link href> found in ${relPath}`
  );
}

function verifyWorkflowStatic() {
  assert.ok(fs.existsSync(WORKFLOW_PATH), 'Missing .github/workflows/zephyr-pages.yml');
  const yml = fs.readFileSync(WORKFLOW_PATH, 'utf8');

  const usesMatches = [...yml.matchAll(/uses:\s*([^\s#]+)/g)];
  assert.ok(usesMatches.length >= 5, 'Expected at least 5 pinned GitHub Actions in zephyr-pages.yml');
  for (const m of usesMatches) {
    const spec = m[1].trim();
    assert.match(
      spec,
      /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*@[0-9a-f]{40}$/,
      `GitHub Action must be pinned to a 40-char commit SHA: ${spec}`
    );
  }

  assert.match(yml, /^permissions:\s*\n\s+contents:\s*read\b/m, 'Top-level permissions must be contents: read');
  assert.ok(!/write-all/i.test(yml), 'Workflow must never use write-all permissions');
  assert.match(yml, /\bdeploy:\s*\n[\s\S]*?needs:\s*build\b/, 'deploy job must depend on build');
  assert.match(yml, /\bpages:\s*write\b/, 'deploy job must request pages: write');
  assert.match(yml, /\bid-token:\s*write\b/, 'deploy job must request id-token: write');
  assert.match(yml, /name:\s*github-pages\b/, 'deploy job must target github-pages environment');
  assert.match(yml, /node scripts\/build-pages-site\.cjs/, 'build job must run build-pages-site.cjs');
  assert.match(yml, /node scripts\/test-ios-web\.cjs/, 'build job must run test-ios-web.cjs');
  assert.match(yml, /actions\/configure-pages@[0-9a-f]{40}/, 'workflow must use pinned actions/configure-pages');
  assert.match(yml, /actions\/upload-pages-artifact@[0-9a-f]{40}/, 'workflow must use pinned actions/upload-pages-artifact');
  assert.match(yml, /actions\/deploy-pages@[0-9a-f]{40}/, 'workflow must use pinned actions/deploy-pages');
}

function verifyFeasibilityDoc() {
  assert.ok(fs.existsSync(FEASIBILITY_DOC_PATH), 'Missing docs/engineering/IOS_WEB_FEASIBILITY.md');
  const doc = fs.readFileSync(FEASIBILITY_DOC_PATH, 'utf8');
  assert.match(doc, /7-day|7 days/i, 'Feasibility doc must mention Safari ITP 7-day storage eviction');
  assert.match(doc, /WebGL2/i, 'Feasibility doc must mention WebGL2 memory limits');
  assert.match(doc, /Blob/i, 'Feasibility doc must mention Blob downloads vs File System Access API');
  assert.match(doc, /MotionScope/i, 'Feasibility doc must document MotionScope Report Studio vs live MV3 boundary');
  assert.match(doc, /Apple Developer/i, 'Feasibility doc must mention zero-cost / no paid Apple Developer account');
}

function verifySymlinkRejection() {
  const tmpFake = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-pages-symlink-'));
  const tmpOut = path.join(tmpFake, 'out');
  try {
    const fakeRepo = path.join(tmpFake, 'repo');
    for (const product of ['foundry', 'dimension', 'reality']) {
      for (const rel of PRODUCT_ASSETS[product]) {
        const dest = path.join(fakeRepo, product, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, '// stub\n', 'utf8');
      }
    }
    for (const rel of MOTIONSCOPE_STUDIO_ASSETS) {
      const dest = path.join(fakeRepo, 'motionscope', 'extension', rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, '// stub\n', 'utf8');
    }
    // Replace one source asset with a symlink
    const targetFile = path.join(tmpFake, 'outside.txt');
    fs.writeFileSync(targetFile, 'outside', 'utf8');
    const symlinkedAsset = path.join(fakeRepo, 'foundry', 'index.html');
    fs.unlinkSync(symlinkedAsset);
    fs.symlinkSync(targetFile, symlinkedAsset);

    assert.throws(
      () => buildPagesSite({ repoRoot: fakeRepo, outDir: tmpOut }),
      /Symlink rejected/i,
      'buildPagesSite must reject symlinked source assets'
    );
  } finally {
    fs.rmSync(tmpFake, { recursive: true, force: true });
  }
}

function runUnitVerification(outDir) {
  const firstBuild = buildPagesSite({ repoRoot: REPO_ROOT, outDir });
  const firstManifestRaw = fs.readFileSync(path.join(outDir, 'SITE_MANIFEST.json'), 'utf8');

  // Verify deterministic rebuild produces identical SITE_MANIFEST.json
  const secondDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-ios-web-det-'));
  try {
    buildPagesSite({ repoRoot: REPO_ROOT, outDir: secondDir });
    const secondManifestRaw = fs.readFileSync(path.join(secondDir, 'SITE_MANIFEST.json'), 'utf8');
    assert.equal(firstManifestRaw, secondManifestRaw, 'SITE_MANIFEST.json must be deterministic across builds');
  } finally {
    fs.rmSync(secondDir, { recursive: true, force: true });
  }

  // 1. Verify required portal files & .nojekyll
  for (const required of [
    '.nojekyll',
    'index.html',
    'style.css',
    'portal.js',
    'manifest.webmanifest',
    'sw.js',
    'icon.svg',
    'SITE_MANIFEST.json'
  ]) {
    assert.ok(fs.existsSync(path.join(outDir, required)), `Missing staged portal file: ${required}`);
  }

  // 2. Verify SITE_MANIFEST.json covers every staged file with exact SHA-256
  const manifest = JSON.parse(firstManifestRaw);
  const actualFiles = listStagedFiles(outDir).filter(f => f !== 'SITE_MANIFEST.json');
  assert.equal(manifest.fileCount, actualFiles.length, 'SITE_MANIFEST.json fileCount mismatch');
  assert.equal(manifest.files.length, actualFiles.length, 'SITE_MANIFEST.json files length mismatch');

  const manifestMap = new Map(manifest.files.map(entry => [entry.path, entry]));
  for (const rel of actualFiles) {
    const entry = manifestMap.get(rel);
    assert.ok(entry, `SITE_MANIFEST.json missing staged file: ${rel}`);
    const full = path.join(outDir, rel);
    assert.equal(entry.sha256, sha256File(full), `SHA-256 mismatch for ${rel}`);
    assert.equal(entry.size, fs.statSync(full).size, `Byte size mismatch for ${rel}`);
  }

  // 3. Verify Portal index.html CSP, zero inline scripts/styles, iOS meta tags & links
  const portalHtml = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  assert.ok(portalHtml.includes(`content="${PORTAL_CSP}"`), 'index.html must include exact strict PORTAL_CSP');
  assert.ok(!/unsafe-inline|unsafe-eval/i.test(portalHtml), 'index.html CSP must not allow unsafe-inline or unsafe-eval');
  assert.ok(!/<style\b/i.test(portalHtml), 'index.html must not contain inline <style> blocks');
  assert.ok(!/\sstyle\s*=/i.test(portalHtml), 'index.html must not contain inline style="..." attributes');
  const scriptTags = [...portalHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptTags.length >= 1, 'index.html must load portal.js');
  for (const [, attrs, body] of scriptTags) {
    assert.match(attrs, /\bsrc\s*=\s*"\.\/portal\.js"/, 'index.html script must only reference ./portal.js');
    assert.equal(body.trim(), '', 'index.html must not contain inline script bodies');
  }
  assert.ok(portalHtml.includes('apple-mobile-web-app-capable'), 'Missing apple-mobile-web-app-capable');
  assert.ok(portalHtml.includes('apple-mobile-web-app-status-bar-style'), 'Missing apple-mobile-web-app-status-bar-style');
  assert.ok(portalHtml.includes('viewport-fit=cover'), 'Missing viewport-fit=cover');
  assert.ok(portalHtml.includes('./manifest.webmanifest'), 'Missing manifest link');
  for (const href of [
    './foundry/index.html',
    './dimension/index.html',
    './reality/index.html',
    './reality/spatial.html',
    './motionscope/report.html',
    'https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/releases'
  ]) {
    assert.ok(portalHtml.includes(href), `index.html missing expected link: ${href}`);
  }

  // 4. Verify zero external <script>/<link> tags across ALL staged HTML files
  for (const rel of actualFiles.filter(f => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(outDir, rel), 'utf8');
    assertNoExternalTags(html, rel);
  }

  // 4b. ARB-CR2-001 & ARB-CR2-002: Verify staged MotionScope HTML carries strict CSP & PWA metadata without viewport-fit=cover
  for (const msRel of ['motionscope/index.html', 'motionscope/report.html']) {
    const msHtml = fs.readFileSync(path.join(outDir, msRel), 'utf8');
    assert.ok(msHtml.includes(`<meta http-equiv="Content-Security-Policy" content="${MOTIONSCOPE_CSP}">`), `${msRel} must include strict MOTIONSCOPE_CSP`);
    assert.ok(!/unsafe-inline|unsafe-eval/i.test(msHtml), `${msRel} CSP must not allow unsafe-inline or unsafe-eval`);
    assert.ok(msHtml.includes('rel="manifest" href="../manifest.webmanifest"'), `${msRel} missing manifest link`);
    assert.ok(msHtml.includes('rel="apple-touch-icon" sizes="180x180" href="../apple-touch-icon.png"'), `${msRel} missing apple-touch-icon link`);
    assert.ok(msHtml.includes('apple-mobile-web-app-capable'), `${msRel} missing apple-mobile-web-app-capable`);
    assert.ok(msHtml.includes('apple-mobile-web-app-status-bar-style'), `${msRel} missing apple-mobile-web-app-status-bar-style`);
    assert.ok(msHtml.includes('<script src="../sw-register.js" defer></script>'), `${msRel} missing ../sw-register.js`);
    assert.ok(!/viewport-fit\s*=\s*cover/i.test(msHtml), `${msRel} must not set viewport-fit=cover without safe-area-inset padding`);
  }

  // 5. Verify valid manifest.webmanifest
  const webManifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.webmanifest'), 'utf8'));
  assert.equal(webManifest.display, 'standalone', 'manifest.webmanifest display must be standalone');
  assert.equal(webManifest.start_url, './index.html', 'manifest.webmanifest start_url must be ./index.html');
  assert.equal(webManifest.scope, './', 'manifest.webmanifest scope must be ./');
  assert.ok(Array.isArray(webManifest.icons) && webManifest.icons.length >= 1, 'manifest.webmanifest must declare icons');
  assert.ok(
    fs.existsSync(path.join(outDir, webManifest.icons[0].src.replace(/^\.\//, ''))),
    'manifest icon must exist in staged site'
  );

  // 6. Verify sw.js syntax, relative precache coverage, and same-origin GET guard
  const swPath = path.join(outDir, 'sw.js');
  execFileSync(process.execPath, ['--check', swPath], { stdio: 'pipe' });
  const swSource = fs.readFileSync(swPath, 'utf8');
  const precacheMatch = swSource.match(/const PRECACHE_ASSETS = (\[[\s\S]*?\]);/);
  assert.ok(precacheMatch, 'sw.js must define PRECACHE_ASSETS array');
  const precacheList = JSON.parse(precacheMatch[1]);
  const precacheSet = new Set(precacheList);
  assert.ok(precacheSet.has('./'), 'sw.js must precache ./');
  for (const item of precacheList) {
    assert.ok(item.startsWith('./'), `sw.js precache entry must be relative (./...): ${item}`);
  }
  for (const rel of actualFiles) {
    if (rel === '.nojekyll' || rel === 'sw.js') continue;
    const ext = path.extname(rel).toLowerCase();
    if (['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.png'].includes(ext)) {
      assert.ok(precacheSet.has(`./${rel}`), `sw.js PRECACHE_ASSETS missing staged asset: ./${rel}`);
    }
  }
  assert.ok(swSource.includes("request.method !== 'GET'"), 'sw.js must ignore non-GET requests');
  assert.ok(swSource.includes('url.origin !== self.location.origin'), 'sw.js must enforce same-origin only');
  assert.ok(
    swSource.includes("key.startsWith('zephyr-pages-') && key !== CACHE_NAME"),
    'sw.js activate cleanup must be scoped strictly to zephyr-pages-* caches'
  );
  // SEC-R2-003: Scoped cache reads, registration scope prefix check, and strict 200 basic response guard
  assert.ok(
    !swSource.includes('caches.match('),
    'sw.js must scope cache reads via caches.open(CACHE_NAME).then(c => c.match(...)) instead of global caches.match()'
  );
  assert.ok(
    swSource.includes('new URL(self.registration.scope).pathname'),
    'sw.js must restrict runtime caching to requests within self.registration.scope pathname'
  );
  assert.ok(
    swSource.includes("response.status === 200 && response.type === 'basic'"),
    'sw.js must require response.status === 200 && response.type === "basic" before caching'
  );

  // 7. Verify no tests or node_modules staged
  for (const rel of actualFiles) {
    assert.ok(!rel.includes('node_modules/'), `node_modules leaked into staged site: ${rel}`);
    assert.ok(!/\.test\.c?js$/i.test(rel) && !/(^|\/)test\.cjs$/i.test(rel), `Test file leaked into staged site: ${rel}`);
  }

  // 8. Symlink rejection, workflow static audit, feasibility doc audit
  verifySymlinkRejection();
  verifyWorkflowStatic();
  verifyFeasibilityDoc();

  return {
    cacheName: firstBuild.cacheName,
    fileCount: firstBuild.fileCount,
    precacheCount: firstBuild.precacheCount
  };
}

function startContainedStaticServer(rootDir) {
  const realRoot = fs.realpathSync(rootDir);

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const candidate = path.resolve(realRoot, relPath);
      if (candidate !== realRoot && !candidate.startsWith(realRoot + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(candidate)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      let realTarget;
      try {
        realTarget = fs.realpathSync(candidate);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      let filePath = realTarget;
      if (fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
        if (!fs.existsSync(filePath)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const body = fs.readFileSync(filePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': body.length,
        'Cache-Control': 'no-cache'
      });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(body);
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        origin: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise(resClose => server.close(() => resClose()))
      });
    });
  });
}

async function auditRoutesInBrowser(browser, origin, engineName) {
  const results = [];
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.hasTouch,
      isMobile: engineName === 'chromium' ? vp.isMobile : false
    });
    const page = await context.newPage();

    const pageErrors = [];
    const consoleErrors = [];
    const badResponses = [];
    const externalRequests = [];

    page.on('pageerror', err => pageErrors.push(String(err)));
    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('response', resp => {
      if (resp.status() >= 400) {
        badResponses.push(`${resp.status()} ${resp.url()}`);
      }
    });
    page.on('request', req => {
      const url = req.url();
      if (url.startsWith('data:') || url.startsWith('blob:')) return;
      const reqOrigin = new URL(url).origin;
      if (reqOrigin !== origin) {
        externalRequests.push(url);
      }
    });

    for (const route of APP_ROUTES) {
      pageErrors.length = 0;
      consoleErrors.length = 0;
      badResponses.length = 0;
      externalRequests.length = 0;

      const resp = await page.goto(`${origin}${route}`, { waitUntil: 'load', timeout: 20000 });
      assert.ok(resp && resp.status() === 200, `[${engineName} ${vp.name}] ${route} did not return 200`);
      await page.waitForTimeout(150);

      const textLen = await page.evaluate(() => (document.body?.innerText || '').trim().length);
      assert.ok(textLen > 20, `[${engineName} ${vp.name}] ${route} rendered empty body`);

      if (route === '/') {
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        );
        assert.ok(
          overflow <= 2,
          `[${engineName} ${vp.name}] portal has horizontal overflow of ${overflow}px`
        );

        // UX-0601 falsification: primary CTA button inside .panel must retain high-contrast dark ink on teal accent
        const ctaCheck = await page.evaluate(() => {
          const btn = document.querySelector('.panel a.btn-primary');
          if (!btn) return { found: false };
          const cs = getComputedStyle(btn);
          const parseRgb = s => {
            const m = String(s).match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i);
            return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
          };
          const relLum = ([r, g, b]) => {
            const toLin = c => {
              const v = c / 255;
              return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
            };
            return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
          };
          const fg = parseRgb(cs.color);
          const bg = parseRgb(cs.backgroundColor);
          let ratio = 0;
          if (fg && bg) {
            const l1 = relLum(fg);
            const l2 = relLum(bg);
            ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          }
          return { found: true, color: cs.color, backgroundColor: cs.backgroundColor, ratio };
        });
        assert.equal(ctaCheck.found, true, `[${engineName} ${vp.name}] portal .panel a.btn-primary must exist`);
        assert.equal(
          ctaCheck.color,
          'rgb(7, 34, 27)',
          `[${engineName} ${vp.name}] UX-0601: portal .panel a.btn-primary color must be rgb(7, 34, 27), got ${ctaCheck.color}`
        );
        assert.ok(
          ctaCheck.ratio >= 4.5,
          `[${engineName} ${vp.name}] UX-0601: portal .panel a.btn-primary contrast ratio must be >= 4.5:1, got ${ctaCheck.ratio.toFixed(2)}:1 (${ctaCheck.color} on ${ctaCheck.backgroundColor})`
        );
      }

      assert.deepEqual(pageErrors, [], `[${engineName} ${vp.name}] ${route} pageerror: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `[${engineName} ${vp.name}] ${route} console.error: ${consoleErrors.join('; ')}`);
      assert.deepEqual(badResponses, [], `[${engineName} ${vp.name}] ${route} 4xx/5xx: ${badResponses.join('; ')}`);
      assert.deepEqual(externalRequests, [], `[${engineName} ${vp.name}] ${route} external requests: ${externalRequests.join('; ')}`);

      results.push({ engine: engineName, viewport: vp.name, route, ok: true });
    }

    await context.close();
  }
  return results;
}

async function verifyServiceWorkerOfflineReload(browser, origin) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'allow'
  });
  const page = await context.newPage();

  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];
  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', resp => {
    if (resp.status() >= 400) badResponses.push(`${resp.status()} ${resp.url()}`);
  });

  // 1. Load portal online and wait for Service Worker registration + active controller
  await page.goto(`${origin}/`, { waitUntil: 'load', timeout: 20000 });
  const swActive = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false;
    const reg = await navigator.serviceWorker.ready;
    return Boolean(reg && reg.active);
  });
  assert.equal(swActive, true, 'Service Worker failed to reach active state');

  // Ensure controller is attached to the page
  const hasController = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  if (!hasController) {
    await page.reload({ waitUntil: 'load', timeout: 20000 });
  }
  const controllerNow = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  assert.equal(controllerNow, true, 'Service Worker controller did not attach to portal page');

  // Verify cache actually populated
  const cachedCount = await page.evaluate(async () => {
    const keys = await caches.keys();
    let total = 0;
    for (const k of keys) {
      const c = await caches.open(k);
      const reqs = await c.keys();
      total += reqs.length;
    }
    return total;
  });
  assert.ok(cachedCount >= 20, `Expected >= 20 precached assets, found ${cachedCount}`);

  // 2. Switch context OFFLINE and reload portal + navigate to every app!
  pageErrors.length = 0;
  consoleErrors.length = 0;
  badResponses.length = 0;
  await context.setOffline(true);

  await page.reload({ waitUntil: 'load', timeout: 20000 });
  const portalTitle = await page.title();
  assert.match(portalTitle, /Zephyr Labs/i, 'Portal failed to render after offline reload');
  const statusText = await page.textContent('#offline-status');
  assert.match(statusText || '', /Offline/i, `Expected offline status text, got: ${statusText}`);

  // UX-R7-001 & UX-R8-01: Offline trailing-slash directory navigation must resolve to the app's index.html (not Portal HTML)
  for (const { route, titleRe } of [
    { route: '/foundry/', titleRe: /Zephyr Foundry/i },
    { route: '/dimension/', titleRe: /Zephyr Dimension/i },
    { route: '/reality/', titleRe: /Zephyr Reality/i },
    { route: '/motionscope/', titleRe: /MotionScope · Report/i }
  ]) {
    await page.goto(`${origin}${route}`, { waitUntil: 'load', timeout: 20000 });
    await page.waitForTimeout(150);
    const title = await page.title();
    assert.match(
      title,
      titleRe,
      `UX-R7-001/UX-R8-01: Offline trailing-slash route ${route} resolved to wrong document title "${title}" (expected ${titleRe})`
    );
    const bodyLen = await page.evaluate(() => (document.body?.innerText || '').trim().length);
    assert.ok(bodyLen > 20, `UX-R7-001/UX-R8-01: Offline trailing-slash route ${route} rendered empty body`);
  }

  for (const route of APP_ROUTES.filter(r => r !== '/')) {
    await page.goto(`${origin}${route}`, { waitUntil: 'load', timeout: 20000 });
    await page.waitForTimeout(150);
    const bodyLen = await page.evaluate(() => (document.body?.innerText || '').trim().length);
    assert.ok(bodyLen > 20, `Offline route ${route} rendered empty body`);
  }

  // Exercise MotionScope Report Studio demo offline
  await page.click('#demo');
  await page.waitForSelector('#content:not([hidden])', { timeout: 10000 });
  const metricsText = await page.textContent('#metrics');
  assert.ok((metricsText || '').trim().length > 10, 'MotionScope Report Studio demo failed to render offline');

  assert.deepEqual(pageErrors, [], `Offline SW reload pageerror: ${pageErrors.join('; ')}`);
  assert.deepEqual(consoleErrors, [], `Offline SW reload console.error: ${consoleErrors.join('; ')}`);
  assert.deepEqual(badResponses, [], `Offline SW reload 4xx/5xx responses: ${badResponses.join('; ')}`);

  await context.close();
  return { cachedCount, offlineRoutesVerified: APP_ROUTES.length + 4 };
}

async function main() {
  const unitOnly = process.argv.includes('--unit-only');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-ios-web-'));

  try {
    const unitStats = runUnitVerification(tmpDir);
    if (unitOnly) {
      console.log(
        JSON.stringify({
          ok: true,
          mode: 'unit-only',
          ...unitStats
        })
      );
      return;
    }

    // Lazy require playwright so --unit-only has zero browser dependency
    const playwright = require('playwright');
    const srv = await startContainedStaticServer(tmpDir);

    const engines = { chromium: false, webkit: false };
    let chromiumRoutes = 0;
    let webkitRoutes = 0;
    let offlineStats = null;

    try {
      const chromiumBrowser = await playwright.chromium.launch({ headless: true });
      try {
        const res = await auditRoutesInBrowser(chromiumBrowser, srv.origin, 'chromium');
        chromiumRoutes = res.length;
        offlineStats = await verifyServiceWorkerOfflineReload(chromiumBrowser, srv.origin);
        engines.chromium = true;
      } finally {
        await chromiumBrowser.close();
      }

      // Honest optional WebKit verification (only if WebKit binary is installed locally)
      if (playwright.webkit && typeof playwright.webkit.executablePath === 'function') {
        const wkPath = playwright.webkit.executablePath();
        if (wkPath && fs.existsSync(wkPath)) {
          const wkBrowser = await playwright.webkit.launch({ headless: true });
          try {
            const wkRes = await auditRoutesInBrowser(wkBrowser, srv.origin, 'webkit');
            webkitRoutes = wkRes.length;
            engines.webkit = true;
          } finally {
            await wkBrowser.close();
          }
        }
      }
    } finally {
      await srv.close();
    }

    console.log(
      JSON.stringify({
        ok: true,
        mode: 'full',
        engines,
        chromiumRoutes,
        webkitRoutes,
        ...unitStats,
        ...offlineStats
      })
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});
