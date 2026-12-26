'use strict';

/**
 * Zephyr Labs — Safari / WebKit Compatibility Probe & Assessment Validator
 *
 * Modes:
 *  - `--unit-only`: Zero-Playwright validation of
 *    `docs/engineering/SAFARI_COMPATIBILITY_ASSESSMENT.md` covering all
 *    mandatory evidence sections (WebKit rendering/WebGL2, offline storage &
 *    7-day ITP eviction, performance APIs rAF/longtask/LoAF, Safari Web
 *    Extension Xcode/.app/$99 Apple Developer zero-cost constraint, honest
 *    epistemic distinction between Playwright WebKit vs physical macOS/iOS
 *    Safari hardware, and zero unsupported Safari claims).
 *  - Default (probe): Runs unit validation, builds the static site via
 *    `scripts/build-pages-site.cjs` in a temp directory, serves it over a
 *    canonical-contained 127.0.0.1 HTTP server, and runs a real Playwright
 *    WebKit probe across all 6 routes. If WebKit binary or OS libraries are
 *    unavailable, reports `{ webkitAvailable: false, reason }` honestly
 *    without fabricating results.
 *
 * License: MIT
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { buildPagesSite } = require('./build-pages-site.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const ASSESSMENT_DOC_PATH = path.join(
  REPO_ROOT,
  'docs',
  'engineering',
  'SAFARI_COMPATIBILITY_ASSESSMENT.md'
);

const PROBE_ROUTES = [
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

function verifyAssessmentDoc(docPath = ASSESSMENT_DOC_PATH) {
  assert.ok(
    fs.existsSync(docPath),
    `Missing Safari compatibility assessment document: ${docPath}`
  );
  const doc = fs.readFileSync(docPath, 'utf8');
  assert.ok(doc.length >= 1500, 'SAFARI_COMPATIBILITY_ASSESSMENT.md is unexpectedly short');

  // 1. Governance & zero-cost references
  assert.match(doc, /HD-2026-12-24-01/, 'Assessment must cite HD-2026-12-24-01');
  assert.match(doc, /HD-2026-12-26-01/, 'Assessment must cite HD-2026-12-26-01');
  assert.match(doc, /zero-cost/i, 'Assessment must document zero-cost policy');

  // 2. WebKit rendering & WebGL2
  assert.match(doc, /WebGL2/i, 'Assessment must cover WebGL2 rendering & limits');
  assert.match(doc, /WebKit/i, 'Assessment must cover WebKit rendering engine');

  // 3. Offline storage & Safari 7-day ITP eviction + Home Screen PWA + Blob vs File System Access
  assert.match(doc, /Service Worker/i, 'Assessment must cover Service Worker offline support');
  assert.match(doc, /CacheStorage/i, 'Assessment must cover CacheStorage');
  assert.match(doc, /IndexedDB/i, 'Assessment must cover IndexedDB');
  assert.match(doc, /7-day|7 days/i, 'Assessment must cover Safari 7-day ITP storage eviction');
  assert.match(doc, /ITP|Intelligent Tracking Prevention/i, 'Assessment must cite ITP');
  assert.match(doc, /Home Screen/i, 'Assessment must discuss Home Screen PWA persistence');
  assert.match(doc, /Blob/i, 'Assessment must cover Blob downloads');
  assert.match(doc, /File System Access/i, 'Assessment must cover absent File System Access API');

  // 4. Performance APIs for MotionScope: rAF, longtask, long-animation-frame (LoAF)
  assert.match(doc, /requestAnimationFrame|\brAF\b/i, 'Assessment must cover requestAnimationFrame');
  assert.match(doc, /PerformanceObserver/i, 'Assessment must cover PerformanceObserver.supportedEntryTypes');
  assert.match(doc, /long-animation-frame/i, 'Assessment must cover long-animation-frame (LoAF) absence in WebKit');
  assert.match(doc, /longtask/i, 'Assessment must cover longtask behavior in WebKit');

  // 5. Safari Web Extension constraints (.app / Xcode / $99 Apple Developer Program)
  assert.match(doc, /Xcode/i, 'Assessment must document Xcode wrapper app requirement');
  assert.match(doc, /safari-web-extension-converter/i, 'Assessment must cite xcrun safari-web-extension-converter');
  assert.match(doc, /Apple Developer Program/i, 'Assessment must cite Apple Developer Program');
  assert.match(doc, /\$99/, 'Assessment must cite $99/year Apple Developer Program cost');
  assert.match(
    doc,
    /NOT supported|unsupported/i,
    'Assessment must state live MotionScope Safari extension distribution is not supported'
  );
  assert.match(
    doc,
    /MotionScope Report Studio/i,
    'Assessment must distinguish offline MotionScope Report Studio web app feasibility'
  );

  // 6. Honest epistemic distinction: Playwright WebKit vs physical macOS/iOS Safari hardware
  assert.match(doc, /Playwright WebKit/i, 'Assessment must cite Playwright WebKit');
  assert.match(
    doc,
    /physical.*(macOS|iOS|Apple).*hardware|unverified.*physical/i,
    'Assessment must explicitly distinguish Playwright WebKit from physical macOS/iOS Safari hardware'
  );
  assert.match(doc, /Epistemic/i, 'Assessment must include an epistemic honesty section/table');

  // 7. Reject unsupported Safari claims
  assert.ok(
    !/verified on physical (iphone|ipad|mac)/i.test(doc),
    'Assessment must NOT claim verification on physical iPhone/iPad/Mac hardware'
  );
  assert.ok(
    !/safari extension.*supported for distribution/i.test(doc),
    'Assessment must NOT claim Safari extension distribution is supported'
  );

  return {
    docPath: path.relative(REPO_ROOT, docPath),
    bytes: Buffer.byteLength(doc, 'utf8'),
    sectionsVerified: 7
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

async function runWebKitProbe(siteDir) {
  let playwright;
  try {
    playwright = require('playwright');
  } catch (err) {
    return {
      webkitAvailable: false,
      reason: `playwright module unavailable: ${err && err.message ? err.message : String(err)}`
    };
  }

  if (!playwright.webkit || typeof playwright.webkit.executablePath !== 'function') {
    return {
      webkitAvailable: false,
      reason: 'playwright.webkit API unavailable'
    };
  }

  const executablePath = playwright.webkit.executablePath();
  if (!executablePath || !fs.existsSync(executablePath)) {
    return {
      webkitAvailable: false,
      reason: `Playwright WebKit binary not installed at ${executablePath || '(unknown)'}`
    };
  }

  let browser;
  try {
    browser = await playwright.webkit.launch({ headless: true });
  } catch (err) {
    return {
      webkitAvailable: false,
      reason: `Playwright WebKit failed to launch (likely missing OS shared libraries): ${err && err.message ? err.message.split('\n')[0] : String(err)}`
    };
  }

  const srv = await startContainedStaticServer(siteDir);
  try {
    const webkitVersion = typeof browser.version === 'function' ? browser.version() : 'unknown';
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 }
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
      if (reqOrigin !== srv.origin) {
        externalRequests.push(url);
      }
    });

    const routeReports = [];
    for (const route of PROBE_ROUTES) {
      pageErrors.length = 0;
      consoleErrors.length = 0;
      badResponses.length = 0;
      externalRequests.length = 0;

      const resp = await page.goto(`${srv.origin}${route}`, {
        waitUntil: 'load',
        timeout: 20000
      });
      assert.ok(resp && resp.status() === 200, `[webkit] ${route} did not return HTTP 200`);
      await page.waitForTimeout(150);

      const probe = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        let gl = null;
        let webgl2Error = null;
        try {
          gl = canvas.getContext('webgl2');
        } catch (e) {
          webgl2Error = String(e);
        }
        const webgl2Info = gl
          ? {
              available: true,
              version: gl.getParameter(gl.VERSION),
              maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE)
            }
          : { available: false, error: webgl2Error };

        const entryTypes =
          typeof PerformanceObserver === 'function' &&
          Array.isArray(PerformanceObserver.supportedEntryTypes)
            ? Array.from(PerformanceObserver.supportedEntryTypes)
            : [];

        return {
          title: document.title,
          bodyTextLength: (document.body?.innerText || '').trim().length,
          userAgent: navigator.userAgent,
          webgl2: webgl2Info,
          serviceWorker: 'serviceWorker' in navigator,
          caches: 'caches' in window,
          indexedDB: 'indexedDB' in window,
          fileSystemAccess: typeof window.showSaveFilePicker === 'function',
          requestAnimationFrame: typeof window.requestAnimationFrame === 'function',
          performanceObserverEntryTypes: entryTypes,
          hasLoaf: entryTypes.includes('long-animation-frame'),
          hasLongtask: entryTypes.includes('longtask')
        };
      });

      assert.ok(probe.bodyTextLength > 20, `[webkit] ${route} rendered empty body`);
      assert.deepEqual(pageErrors, [], `[webkit] ${route} pageerror: ${pageErrors.join('; ')}`);
      assert.deepEqual(
        consoleErrors,
        [],
        `[webkit] ${route} console.error: ${consoleErrors.join('; ')}`
      );
      assert.deepEqual(
        badResponses,
        [],
        `[webkit] ${route} 4xx/5xx responses: ${badResponses.join('; ')}`
      );
      assert.deepEqual(
        externalRequests,
        [],
        `[webkit] ${route} external requests: ${externalRequests.join('; ')}`
      );

      routeReports.push({
        route,
        status: resp.status(),
        title: probe.title,
        bodyTextLength: probe.bodyTextLength,
        webgl2: probe.webgl2,
        serviceWorker: probe.serviceWorker,
        caches: probe.caches,
        indexedDB: probe.indexedDB,
        fileSystemAccess: probe.fileSystemAccess,
        requestAnimationFrame: probe.requestAnimationFrame,
        hasLoaf: probe.hasLoaf,
        hasLongtask: probe.hasLongtask,
        consoleErrors: [...consoleErrors],
        pageErrors: [...pageErrors],
        externalRequests: [...externalRequests]
      });

      // Keep one shared copy of userAgent and supportedEntryTypes at top level
      if (route === '/') {
        routeReports.meta = {
          userAgent: probe.userAgent,
          performanceObserverEntryTypes: probe.performanceObserverEntryTypes
        };
      }
    }

    await context.close();
    return {
      webkitAvailable: true,
      webkitVersion,
      userAgent: routeReports.meta ? routeReports.meta.userAgent : null,
      performanceObserverEntryTypes: routeReports.meta
        ? routeReports.meta.performanceObserverEntryTypes
        : [],
      routesVerified: routeReports.length,
      routes: routeReports
    };
  } finally {
    await browser.close();
    await srv.close();
  }
}

async function main() {
  const unitOnly = process.argv.includes('--unit-only');
  const unitStats = verifyAssessmentDoc();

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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-safari-webkit-'));
  try {
    const buildInfo = buildPagesSite({ repoRoot: REPO_ROOT, outDir: tmpDir });
    const probeResult = await runWebKitProbe(tmpDir);
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: 'probe',
          ...unitStats,
          stagedFileCount: buildInfo.fileCount,
          cacheName: buildInfo.cacheName,
          ...probeResult
        },
        null,
        2
      )
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error(err && err.stack ? err.stack : String(err));
    process.exit(1);
  });
}

module.exports = {
  ASSESSMENT_DOC_PATH,
  PROBE_ROUTES,
  verifyAssessmentDoc,
  runWebKitProbe
};
