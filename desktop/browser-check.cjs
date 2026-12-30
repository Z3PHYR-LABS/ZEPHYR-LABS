'use strict';

const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const ALLOWED_PRODUCTS = new Set(['reality', 'foundry', 'dimension']);
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm'
};

function resolveSafeProductFile(baseRoot, rawUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(String(rawUrl || '/').split('?')[0].split('#')[0]);
  } catch {
    return { status: 400, filePath: null };
  }
  if (pathname.includes('\0') || pathname.includes('\\')) {
    return { status: 403, filePath: null };
  }
  if (pathname === '/favicon.ico') {
    return { status: 204, filePath: null };
  }
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    return { status: 404, filePath: null };
  }
  const product = segments[0];
  if (!ALLOWED_PRODUCTS.has(product)) {
    return { status: 404, filePath: null };
  }
  if (segments.some(s => s === '..' || s === '.' || s.startsWith('.'))) {
    return { status: 403, filePath: null };
  }
  const fileName = segments[segments.length - 1];
  if (fileName === 'test.cjs' || fileName.endsWith('.test.cjs')) {
    return { status: 404, filePath: null };
  }
  const ext = path.extname(fileName).toLowerCase();
  if (!Object.hasOwn(CONTENT_TYPES, ext)) {
    return { status: 404, filePath: null };
  }
  const productRoot = path.resolve(baseRoot, product);
  const resolved = path.resolve(baseRoot, ...segments);
  if (!resolved.startsWith(productRoot + path.sep)) {
    return { status: 403, filePath: null };
  }
  return { status: 200, filePath: resolved, contentType: CONTENT_TYPES[ext] };
}

function createProductServer(baseRoot = DEFAULT_ROOT) {
  return http.createServer(async (req, res) => {
    try {
      const target = resolveSafeProductFile(baseRoot, req.url);
      if (target.status !== 200) {
        res.writeHead(target.status);
        return res.end();
      }
      const stat = await fs.lstat(target.filePath).catch(() => null);
      if (!stat) {
        res.writeHead(404);
        return res.end();
      }
      const productRoot = path.resolve(baseRoot, target.filePath.slice(path.resolve(baseRoot).length + 1).split(path.sep)[0]);
      const realProductRoot = await fs.realpath(productRoot).catch(() => null);
      const realTarget = await fs.realpath(target.filePath).catch(() => null);
      if (!realProductRoot || !realTarget || !realTarget.startsWith(realProductRoot + path.sep)) {
        res.writeHead(403);
        return res.end();
      }
      const realStat = await fs.stat(realTarget).catch(() => null);
      if (!realStat || !realStat.isFile()) {
        res.writeHead(404);
        return res.end();
      }
      const data = await fs.readFile(realTarget);
      res.writeHead(200, { 'Content-Type': target.contentType });
      res.end(data);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
}

function resolveChromiumPath() {
  return process.env.CHROMIUM_PATH || (fsSync.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
}

function assertCleanPageDiagnostics({ pageErrors = [], consoleErrors = [], httpErrors = [], requestFailures = [] }) {
  assert.deepEqual(httpErrors, [], `Unexpected HTTP >= 400 responses: ${JSON.stringify(httpErrors)}`);
  assert.deepEqual(consoleErrors, [], `Unexpected console.error messages: ${JSON.stringify(consoleErrors)}`);
  assert.deepEqual(pageErrors, [], `Unexpected uncaught pageerror exceptions: ${JSON.stringify(pageErrors)}`);
  assert.deepEqual(requestFailures, [], `Unexpected failed network requests: ${JSON.stringify(requestFailures)}`);
}

function attachStrictListeners(page, diagnostics) {
  page.on('pageerror', err => diagnostics.pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') {
      diagnostics.consoleErrors.push(msg.text());
    }
  });
  page.on('response', res => {
    if (res.status() >= 400) {
      diagnostics.httpErrors.push({ status: res.status(), url: res.url() });
    }
  });
  page.on('requestfailed', req => {
    diagnostics.requestFailures.push({
      url: req.url(),
      errorText: req.failure() ? req.failure().errorText : 'failed'
    });
  });
}

async function checkSinglePageForErrors(url) {
  const { chromium } = require('playwright');
  let browser;
  const diagnostics = { pageErrors: [], consoleErrors: [], httpErrors: [], requestFailures: [] };
  try {
    browser = await chromium.launch({
      executablePath: resolveChromiumPath(),
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    attachStrictListeners(page, diagnostics);
    await page.goto(url, { waitUntil: 'networkidle' });
    assertCleanPageDiagnostics(diagnostics);
    return diagnostics;
  } finally {
    if (browser) await browser.close();
  }
}

async function runBrowserChecks(root = DEFAULT_ROOT) {
  const __r40PageErrors = [];
  const attachR40Listeners = (p, label) => {
    p.on('pageerror', e => __r40PageErrors.push(`${label}: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error') __r40PageErrors.push(`${label} console: ${m.text()}`); });
    p.on('requestfailed', r => __r40PageErrors.push(`${label} reqfail: ${r.url()}`));
    p.on('response', res => { if (res.status() >= 400 && !res.url().startsWith('file:')) __r40PageErrors.push(`${label} http ${res.status()}: ${res.url()}`); });
  };
  const { chromium } = require('playwright');
  const server = createProductServer(root);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: resolveChromiumPath(),
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    await fs.mkdir(path.join(root, 'screenshots'), { recursive: true });
    const diagnostics = { pageErrors: [], consoleErrors: [], httpErrors: [], requestFailures: [] };
    attachStrictListeners(page, diagnostics);

    const download = async selector => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
      return fs.readFile(await d.path(), 'utf8');
    };
    const downloadBytes = async selector => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
      return fs.readFile(await d.path());
    };

    // Reality 2D workbench + Verification Lab + Sweep Worker reachability
    await page.goto(base + '/reality/index.html');
    await page.waitForFunction(() => parseFloat(document.querySelector('#clock').textContent) > 0.1);
    // UX-0602 falsification: spatial.html link must have WCAG AA contrast >= 4.5:1 on dark background (not default browser blue)
    const spatialLinkContrast = await page.evaluate(() => {
      const link = document.querySelector('a[href="spatial.html"]');
      if (!link) return { found: false };
      const fgStr = getComputedStyle(link).color;
      const bgStr = getComputedStyle(document.body).backgroundColor;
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
      const fg = parseRgb(fgStr);
      const bg = parseRgb(bgStr);
      const l1 = relLum(fg), l2 = relLum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      return { found: true, fgStr, bgStr, ratio };
    });
    assert.equal(spatialLinkContrast.found, true, 'UX-0602: a[href="spatial.html"] must exist in reality/index.html');
    assert.notEqual(spatialLinkContrast.fgStr, 'rgb(0, 0, 238)', 'UX-0602: spatial.html link must not render default browser blue rgb(0, 0, 238)');
    assert.ok(
      spatialLinkContrast.ratio >= 4.5,
      `UX-0602: a[href="spatial.html"] contrast must be >= 4.5:1, got ${spatialLinkContrast.ratio.toFixed(2)}:1 (${spatialLinkContrast.fgStr} on ${spatialLinkContrast.bgStr})`
    );
    const workerRes = (await page.request.get(base + '/reality/sweep-worker.js')).status();
    assert.equal(workerRes, 200, 'reality/sweep-worker.js must be served with HTTP 200');
    await page.click('#play');
    await page.selectOption('#preset', 'collision');
    await page.click('#step');
    assert((await page.locator('#te').textContent()).includes('J'));
    assert(JSON.parse(await download('#save')).bodies.length === 2);
    await page.click('#add');
    await page.locator('#view').click({ position: { x: 100, y: 100 } });
    assert(JSON.parse(await download('#save')).bodies.length === 3);
    await page.click('#run-verification');
    await page.waitForFunction(() => document.querySelector('#verification-status').textContent.includes('PASSED'));
    assert((await page.locator('#verification-status').textContent()).includes('11/11 benchmarks compliant'));
    assert((await page.locator('#verification-summary').textContent()).includes('PASS'), 'Reality verification summary must render benchmark rows');
    // Stage 6A (SYS-031): exercise wired integrator selector, 3D rotation/contacts diagnostics, and eval-free SI AST
    await page.selectOption('#integrator', 'yoshida4');
    assert((await page.locator('#integrator-status').textContent()).includes('Yoshida 4th-order'), 'Integrator status must update');
    await page.click('#step');
    assert((await page.locator('#te').textContent()).includes('J'));
    await page.selectOption('#integrator', 'rk4');
    await page.click('#step');
    await page.selectOption('#integrator', 'verlet');
    await page.click('#step');
    await page.click('#run-contacts-diag');
    assert((await page.locator('#contacts-diag-status').textContent()).includes('OK'), '3D rotation/contacts diagnostic must report OK invariants');
    await page.click('#expr-eval');
    assert((await page.locator('#expr-output').textContent()).includes('9 J'), 'SI AST evaluator must compute 9 J for kinetic energy');
    await page.locator('#expr-input').fill('1[m] + 2[kg]');
    await page.click('#expr-eval');
    assert((await page.locator('#expr-output').textContent()).includes('error'), 'SI AST evaluator must reject dimensional mismatch');
    const verifMd = await download('#export-verif-report');
    assert(
      verifMd.includes('# Zephyr Reality Physical Verification Laboratory Report') &&
      verifMd.includes('11 / 11 benchmarks verified'),
      'Exported verification report must contain 11/11 summary'
    );
    assertCleanPageDiagnostics(diagnostics);
    console.log('Reality browser controls/export passed');

    // Reality 3D Spatial Lab + CSP + Electron main.cjs onBeforeRequest policy check
    await page.goto(base + '/reality/spatial.html');
    const spCheck = await page.evaluate(() => {
      const smalls = Array.from(document.querySelectorAll('small')).filter(el => getComputedStyle(el).display !== 'none').map(el => parseFloat(getComputedStyle(el).fontSize));
      const err = document.getElementById('error');
      const canvas = document.getElementById('view');
      return {
        minSmall: smalls.length ? Math.min(...smalls) : 12,
        errBeforeCanvas: Boolean(err && canvas && (err.compareDocumentPosition(canvas) & Node.DOCUMENT_POSITION_FOLLOWING)),
        errInMain: Boolean(document.querySelector('main #error'))
      };
    });
    assert.ok(spCheck.minSmall >= 12, `R42 #14: spatial.html small must be >= 12px (got ${spCheck.minSmall})`);
    assert.equal(spCheck.errBeforeCanvas, true, 'R42 #14: spatial.html #error must sit above canvas fold');
    assert.equal(spCheck.errInMain, true, 'R44 #11: spatial.html #error must sit inside <main> landmark');
    await page.setViewportSize({ width: 390, height: 844 });
    const spMobErrBottom = await page.evaluate(() => {
      const e = document.getElementById('error');
      const prev = e.textContent;
      e.textContent = 'Test fault alert';
      const bot = e.getBoundingClientRect().bottom;
      e.textContent = prev;
      return bot;
    });
    assert.ok(spMobErrBottom > 0 && spMobErrBottom <= 844, `R43 #12: spatial.html 390x844 #error must sit above fold (bottom=${spMobErrBottom})`);
    // R45 #11: scrolled sticky #error visibility, mobile left padding parity, and malformed JSON rejections
    const spPadParity = await page.evaluate(() => {
      const hdrPad = getComputedStyle(document.querySelector('header')).paddingLeft;
      const errPad = getComputedStyle(document.getElementById('error')).paddingLeft;
      return { hdrPad, errPad };
    });
    assert.equal(spPadParity.errPad, spPadParity.hdrPad, `R45 #11: spatial.html mobile #error paddingLeft (${spPadParity.errPad}) must equal header (${spPadParity.hdrPad})`);
    const spSticky = await page.evaluate(() => {
      const load = document.getElementById('load');
      const err = document.getElementById('error');
      const prev = err.textContent;
      err.textContent = 'Sticky fault alert';
      load.scrollIntoView({ behavior: 'instant', block: 'center' });
      const rect = err.getBoundingClientRect();
      err.textContent = prev;
      return { top: rect.top, bottom: rect.bottom };
    });
    assert.ok(spSticky.bottom > 0 && spSticky.top >= 0, `R45 #11: spatial.html 390x844 sticky #error must stay in viewport when scrolled (top=${spSticky.top}, bottom=${spSticky.bottom})`);
    const extractStruct = (txt) => { const m = txt.match(/\|\s*\d+\s*bod(?:y|ies)\s*\|\s*\d+\s*elastic link[s]?/); return m ? m[0] : txt; };
    const spMetricsBefore = extractStruct(await page.locator('#metrics').textContent());
    for (const badPayload of ['{"bodies":[null]}', '{"bodies":[null,"junk",123]}', '{"bodies":[{}]}', '{"bodies":[]}', '{"gravity":999,"bodies":[{"p":[0,0,0]}]}', '{"bounce":5,"bodies":[{"p":[0,0,0]}]}', '{"bodies":[{"id":"__proto__","p":[0,0,0]}]}']) {
      await page.setInputFiles('#load', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(badPayload) });
      await page.waitForFunction(() => document.getElementById('error').textContent.trim().length > 0);
      const errTxt = await page.locator('#error').textContent();
      assert.match(errTxt, /Invalid/i, `R46 #12: spatial.html must reject ${badPayload} (got "${errTxt}")`);
      assert.equal(extractStruct(await page.locator('#metrics').textContent()), spMetricsBefore, `R46 #12: malformed ${badPayload} must leave #metrics bodies/links unchanged`);
      await page.evaluate(() => { document.getElementById('error').textContent = ''; });
    }
    const spPresetScroll = await page.evaluate(() => {
      const err = document.getElementById('error');
      const prev = err.textContent;
      err.textContent = 'Sticky scroll check';
      const el = document.getElementById('preset') || document.getElementById('load');
      el.scrollIntoView({ behavior: 'instant', block: 'start' });
      const rEl = el.getBoundingClientRect();
      const rErr = err.getBoundingClientRect();
      err.textContent = prev;
      return { elTop: rEl.top, errBot: rErr.bottom };
    });
    assert.ok(spPresetScroll.elTop >= spPresetScroll.errBot - 1, `R46 #12: spatial.html scrollIntoView(start) must keep #preset below sticky #error (${spPresetScroll.elTop} < ${spPresetScroll.errBot})`);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForFunction(() => document.querySelector('#metrics').textContent.includes('bodies'));
    assert.equal(await page.locator('#error').textContent(), '');
    const spatialCsp = await page.evaluate(
      () => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || ''
    );
    const cspMap = Object.fromEntries(
      spatialCsp
        .split(';')
        .map(s => s.trim())
        .filter(Boolean)
        .map(p => {
          const [k, ...v] = p.split(/\s+/);
          return [k.toLowerCase(), v];
        })
    );
    assert.deepEqual(cspMap['default-src'], ["'self'"], 'spatial.html CSP default-src must be self');
    assert.deepEqual(cspMap['script-src'], ["'self'"], 'spatial.html CSP script-src must be self only (no unsafe-inline or unsafe-eval)');
    assert.deepEqual(cspMap['style-src'], ["'self'"], 'spatial.html CSP style-src must be self only (no unsafe-inline)');
    assert.deepEqual(cspMap['connect-src'], ["'none'"], 'spatial.html CSP connect-src must be none');
    assert.deepEqual(cspMap['object-src'], ["'none'"], 'spatial.html CSP object-src must be none');
    assert.deepEqual(cspMap['base-uri'], ["'none'"], 'spatial.html CSP base-uri must be none');
    assert.deepEqual(cspMap['form-action'], ["'none'"], 'spatial.html CSP form-action must be none');
    assert(!spatialCsp.includes("'unsafe-eval'"), 'spatial.html CSP must never include unsafe-eval');
    assert(!spatialCsp.includes("'unsafe-inline'"), 'spatial.html CSP must never include unsafe-inline');

    const desktopDir = path.join(root, 'desktop');
    const mainSrc = await fs.readFile(path.join(desktopDir, 'main.cjs'), 'utf8');
    let capturedFilter = null;
    let capturedCb = null;
    const mockSes = {
      setPermissionRequestHandler: () => {},
      setPermissionCheckHandler: () => {},
      webRequest: {
        onBeforeRequest: (a, b) => {
          if (typeof a === 'function') {
            capturedFilter = null;
            capturedCb = a;
          } else {
            capturedFilter = a;
            capturedCb = b;
          }
        }
      }
    };
    const mockElectron = {
      app: { whenReady: () => Promise.resolve(), on: () => {}, quit: () => {} },
      session: { defaultSession: mockSes },
      BrowserWindow: function () {
        this.webContents = { setWindowOpenHandler: () => {}, on: () => {} };
        this.loadFile = () => {};
      }
    };
    const fakeRequire = m => (m === 'electron' ? mockElectron : require(m));
    vm.runInNewContext(mainSrc, { require: fakeRequire, __dirname: desktopDir, URL, Promise, Set, console });
    await new Promise(r => setImmediate(r));
    assert.equal(capturedFilter, null, 'desktop/main.cjs onBeforeRequest must be unfiltered default-deny across all schemes');
    assert.equal(typeof capturedCb, 'function', 'desktop/main.cjs must register onBeforeRequest callback');
    const testReq = u => {
      let res = null;
      capturedCb({ url: u }, r => { res = r; });
      return res && res.cancel;
    };
    const bundleIdx = pathToFileURL(path.join(desktopDir, 'index.html')).href;
    const bundleSpatial = pathToFileURL(path.join(desktopDir, 'spatial.html')).href;
    const evilSibling = pathToFileURL(desktopDir + '-evil').href + '/x.html';
    const traversal = pathToFileURL(path.join(desktopDir, '..', 'package.json')).href;
    for (const blocked of [
      'http://example.com/a',
      'https://example.com/a',
      'ws://example.com/s',
      'wss://example.com/s',
      'ftp://example.com/f',
      'gopher://example.com/g',
      'file:///etc/passwd',
      evilSibling,
      traversal,
      'blob:https://evil.com/uuid',
      'data:text/html,<script>1</script>'
    ]) {
      assert.equal(testReq(blocked), true, `desktop/main.cjs must cancel ${blocked}`);
    }
    for (const okUrl of [bundleIdx, bundleSpatial, 'blob:file:///test-uuid', 'blob:null/test-uuid']) {
      assert.equal(testReq(okUrl), false, `desktop/main.cjs must allow ${okUrl}`);
    }

    await page.selectOption('#preset', 'chain');
    await page.waitForFunction(() => document.querySelector('#metrics').textContent.includes('5 elastic links'));
    await page.click('#play');
    const spatial = JSON.parse(await download('#save'));
    assert.equal(spatial.springs.length, 5);
    assert.equal(spatial.bodies.length, 6);
    assert(spatial.bodies[0].fixed);
    await page.locator('#load').setInputFiles({ name: 'experiment.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(spatial)) });
    await page.waitForFunction(() => document.querySelector('#metrics').textContent.includes('5 elastic links'));
    assert.equal(await page.locator('#error').textContent(), '');
    // UX-R4-002: invalid JSON import must report error and preserve active 3D experiment
    await page.locator('#load').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ unexpected: 123, parts: 'not-an-array' }))
    });
    await page.waitForFunction(() => document.querySelector('#error').textContent.length > 0);
    assert((await page.locator('#error').textContent()).includes('bodies'), 'UX-R4-002: Reality 3D invalid JSON import must report error in #error');
    assert((await page.locator('#metrics').textContent()).includes('5 elastic links') && (await page.locator('#metrics').textContent()).includes('6 bodies'), 'UX-R4-002: Reality 3D invalid JSON import must preserve active experiment');
    await page.screenshot({ path: path.join(root, 'screenshots/reality-3d.png') });
    assertCleanPageDiagnostics(diagnostics);

    // Foundry validation & exports
    await page.goto(base + '/foundry/index.html');
    await page.waitForSelector('#assembly-view[data-ready=true]');
    await page.locator('#assembly-view').screenshot({ path: path.join(root, 'screenshots/foundry-3d.png') });
    assert.equal(await page.locator('#valid').textContent(), 'RULE CHECK PASSED');
    assert((await download('#ino')).includes('Wire.begin(21, 22)'));
    assert((await download('#scad')).includes('enclosure_base'));
    assert((await page.locator('#mesh-check').textContent()).includes('Closed mesh edge checks passed'));
    assert((await page.locator('#slicer-check').textContent()).includes('Slicer & fit audit passed'), 'UX-PR73-001: Fresh-loaded Foundry #slicer-check must pass without requiring port toggle');
    assert.equal(await page.locator('#slicer-check').getAttribute('class'), 'ok', 'UX-PR73-001: Fresh-loaded Foundry #slicer-check must have class ok (not warning)');
    for (const id of ['#stl-base', '#stl-lid']) {
      const bytes = await downloadBytes(id);
      assert.equal(bytes.length, 84 + 50 * bytes.readUInt32LE(80));
      assert(bytes.length > 84);
    }
    const mfBytes = await downloadBytes('#mf-package');
    assert.equal(mfBytes.readUInt32LE(0), 0x04034b50);
    assert((await download('#kicad')).includes('(kicad_pcb'));
    const glbBytes = await downloadBytes('#glb');
    assert.equal(glbBytes.readUInt32LE(0), 0x46546c67);
    // Stage 6A (SYS-029): verify downloaded GLB declares min/max on all POSITION accessors and alphaMode BLEND
    const glbJsonLen = glbBytes.readUInt32LE(12);
    const glbDoc = JSON.parse(glbBytes.subarray(20, 20 + glbJsonLen).toString('utf8'));
    assert(glbDoc.accessors[0].min && glbDoc.accessors[0].max && glbDoc.accessors[3].min && glbDoc.accessors[3].max, 'Downloaded GLB must include min/max on base and lid POSITION accessors');
    assert.equal(glbDoc.materials[1].alphaMode, 'BLEND', 'Downloaded GLB lid material must set alphaMode: BLEND');
    const couponBytes = await downloadBytes('#coupon');
    assert.equal(couponBytes.length, 84 + 50 * couponBytes.readUInt32LE(80));
    // Stage 6A (SYS-031): verify ERC summary, CSG volume check, keepout toggle, and Rotate 90° checkbox
    assert((await page.locator('#erc-summary').textContent()).includes('ERC PASS'), 'Foundry ERC summary must report ERC PASS');
    await page.click('#csg-check');
    assert((await page.locator('#csg-status').textContent()).includes('EnclosureMesh solid-volume parity verified'), 'Foundry solid-volume parity check must verify analytic EnclosureMesh volume');
    await page.locator('#mech-portBottom').fill('0');
    await page.locator('#mech-portBottom').press('Tab');
    assert(await page.locator('#stl-base').isDisabled());
    // Unified FoundryCore/EnclosureMesh validation: portBottom=0 must also fail ERC rule check!
    assert.equal(await page.locator('#valid').textContent(), 'CHECK REQUIRED');
    await page.locator('#reset').click();
    assert(!(await page.locator('#stl-base').isDisabled()));
    assert.equal(await page.locator('#valid').textContent(), 'RULE CHECK PASSED');
    await page.locator('#inside-led1').check();
    await page.locator('#turn-led1').check();
    assert((await page.locator('#fit-result').textContent()).includes('1 rotated'), 'Rotate 90° checkbox must rotate component OBB');
    await page.locator('#fit-enableRfKeepout').check();
    assert((await page.locator('#fit-result').textContent()).includes('1 keep-outs'), 'RF keepout checkbox must enable RF keepout zone');
    await page.locator('#fit-led1-y').fill('4');
    await page.locator('#fit-led1-y').press('Tab');
    assert((await page.locator('#fit-findings').textContent()).includes('Envelope interference'));
    await page.locator('#fit-led1-w').fill('3');
    await page.locator('#fit-led1-w').press('Tab');
    await page.locator('#pack').click();
    const fit = JSON.parse(await download('#fit-export'));
    assert(fit.pass);
    assert.equal(fit.boxes.length, 2);
    await page.screenshot({ path: path.join(root, 'screenshots/foundry-fit.png'), fullPage: true });
    await page.selectOption('#type', 'i2c');
    await page.click('#add');
    // UX-R4-001: adding an i2c part must auto-select next unused 7-bit address and keep ERC passing
    assert.equal(await page.locator('#valid').textContent(), 'RULE CHECK PASSED', 'UX-R4-001: adding i2c part must auto-select non-colliding address and keep ERC passing');
    assert(!(await page.locator('#ino').isDisabled()), 'UX-R4-001: #ino must stay enabled when adding i2c part with auto-selected address');
    const savedAfterI2c = JSON.parse(await download('#save'));
    const addedI2c = savedAfterI2c.parts[savedAfterI2c.parts.length - 1];
    assert.equal(addedI2c.type, 'i2c');
    assert.notEqual(addedI2c.address, 60, 'UX-R4-001: new i2c part must not collide with default address 60');
    // Explicitly setting a duplicate address (60) must still fail ERC and disable firmware/KiCad exports
    const lastI2cInput = page.locator('#parts .part').last().locator('input[type="number"]');
    await lastI2cInput.fill('60');
    await lastI2cInput.press('Tab');
    assert.equal(await page.locator('#valid').textContent(), 'CHECK REQUIRED');
    assert(await page.locator('#ino').isDisabled());
    assert(await page.locator('#kicad').isDisabled());
    // ARB-PR73-R2-001 / UX-PR73-002: importing valid project JSON with partial mechanical: { portWidth: 14 } (omitting port)
    // must keep #port-enabled checked and #slicer-check passing ('ok'), while malformed mechanical imports remain rejected.
    const partialMechProject = {
      schema: 1,
      board: 'esp32-devkit-classic',
      boardWidth: 28,
      boardLength: 52,
      clearance: 6,
      wall: 2,
      height: 22,
      mechanical: { portWidth: 14 },
      parts: [
        { id: 'led1', type: 'led', pin: 18, resistance: 330 },
        { id: 'btn1', type: 'button', pin: 19 },
        { id: 'sensor1', type: 'i2c', address: 60 }
      ]
    };
    await page.locator('#import').setInputFiles({
      name: 'partial-mech.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(partialMechProject))
    });
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Project loaded'));
    assert.equal(await page.locator('#port-enabled').isChecked(), true, 'UX-PR73-002: partial mechanical import omitting port must keep #port-enabled checked');
    assert.equal(await page.locator('#mech-portWidth').inputValue(), '14', 'UX-PR73-002: partial mechanical import must apply portWidth=14');
    assert((await page.locator('#slicer-check').textContent()).includes('Slicer & fit audit passed'), 'UX-PR73-002: partial mechanical import omitting port must pass #slicer-check');
    assert.equal(await page.locator('#slicer-check').getAttribute('class'), 'ok', 'UX-PR73-002: partial mechanical import must set #slicer-check class to ok');
    const slicerReportPartial = JSON.parse(await download('#slicer-report'));
    assert.equal(slicerReportPartial.pass, true, 'UX-PR73-002: #slicer-report JSON must pass for partial mechanical import');
    assert.equal(slicerReportPartial.humanFit.checks.connectorShroud.pass, true, 'UX-PR73-002: #slicer-report connectorShroud must pass');
    assert.equal(slicerReportPartial.humanFit.checks.connectorShroud.portWidth, 14, 'UX-PR73-002: #slicer-report portWidth must equal 14');
    // Malformed mechanical import must still be rejected with message citing 'mechanical' and preserve active valid project
    await page.locator('#import').setInputFiles({
      name: 'malformed-mech.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...partialMechProject, mechanical: 'not-an-object' }))
    });
    await page.waitForFunction(() => /mechanical/i.test(document.querySelector('#status').textContent));
    assert.equal(await page.locator('#slicer-check').getAttribute('class'), 'ok', 'UX-PR73-002: rejected malformed mechanical import must preserve active valid project');
    // UX-PR73-R3-001: omitted-mechanical invalid-aperture JSON must be rejected without mutating active project or localStorage autosave
    const autosaveBeforeBadAp = await page.evaluate(() => localStorage.getItem('zephyr.foundry.autosave.v1'));
    const partsCountBeforeBadAp = await page.locator('#parts .part').count();
    const badOmittedMechProject = {
      schema: 1,
      board: 'esp32-devkit-classic',
      boardWidth: 28,
      boardLength: 52,
      clearance: 6,
      wall: 2,
      height: 22,
      parts: [
        { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 1e-5 } }
      ]
    };
    await page.locator('#import').setInputFiles({
      name: 'bad-omitted-mech.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(badOmittedMechProject))
    });
    await page.waitForFunction(() => /actuatorPath|aperture|0\.0001/i.test(document.querySelector('#status').textContent));
    assert(!((await page.locator('#status').textContent()).includes('Project loaded')), 'UX-PR73-R3-001: rejected omitted-mechanical invalid-aperture import must not report Project loaded');
    assert.equal(await page.locator('#parts .part').count(), partsCountBeforeBadAp, 'UX-PR73-R3-001: rejected import must preserve active parts');
    assert.equal(await page.evaluate(() => localStorage.getItem('zephyr.foundry.autosave.v1')), autosaveBeforeBadAp, 'UX-PR73-R3-001: rejected import must not overwrite localStorage autosave');
    // UX-PR73-R3-003: #kicad must stay disabled whenever #mesh-check is in error state (even if ERC has 0 errors)
    await page.evaluate(() => {
      const origBuild = globalThis.EnclosureMesh.build;
      globalThis.EnclosureMesh.build = () => { throw new Error('Simulated mesh failure for UX-PR73-R3-003'); };
      try {
        render();
      } finally {
        globalThis.EnclosureMesh.build = origBuild;
      }
    });
    assert.equal(await page.locator('#valid').textContent(), 'RULE CHECK PASSED', 'UX-PR73-R3-003 setup: ERC must be passing during simulated mesh error');
    assert.equal(await page.locator('#mesh-check').getAttribute('class'), 'error', 'UX-PR73-R3-003 setup: #mesh-check must be in error state');
    assert.equal(await page.locator('#kicad').isDisabled(), true, 'UX-PR73-R3-003: #kicad must remain disabled while #mesh-check is in error state');
    await page.locator('#reset').click();
    assert.equal(await page.locator('#kicad').isDisabled(), false, 'UX-PR73-R3-003: #kicad re-enables once mesh and ERC pass');
    // UX-PR73-R4-002: verify ESP32 SVG chip rect/text uses WCAG AA compliant #8aa197 / #0a1510
    const svgChipColors = await page.evaluate(() => {
      const texts = Array.from(document.querySelectorAll('#diagram text'));
      const chipText = texts.find(t => /ESP32 \/ MCU/.test(t.textContent || ''));
      const rects = Array.from(document.querySelectorAll('#diagram rect'));
      const chipRect = rects.find(r => r.getAttribute('x') === '75' && r.getAttribute('y') === '80');
      return { rectFill: chipRect?.getAttribute('fill'), textFill: chipText?.getAttribute('fill') };
    });
    assert.equal(svgChipColors.rectFill, '#8aa197', 'UX-PR73-R4-002: ESP32 SVG chip rect fill must be #8aa197');
    assert.equal(svgChipColors.textFill, '#0a1510', 'UX-PR73-R4-002: ESP32 SVG chip text fill must be #0a1510');
    // UX-PR73-R4-001: out-of-range caliperScale must disable scaled fabrication export buttons
    await page.locator('#cal-x').fill('1.5');
    await page.locator('#cal-x').press('Tab');
    assert.equal(await page.locator('#stl-base').isDisabled(), true, 'UX-PR73-R4-001: out-of-range caliperScale must disable #stl-base');
    assert.equal(await page.locator('#glb').isDisabled(), true, 'UX-PR73-R4-001: out-of-range caliperScale must disable #glb');
    await page.locator('#reset').click();
    assert.equal(await page.locator('#stl-base').isDisabled(), false, 'UX-PR73-R4-001: reset must re-enable #stl-base');
    // UX-PR73-R4-003: corrupt autosave draft shows explicit recovery notice and resets to valid defaults
    await page.evaluate(() => {
      localStorage.setItem('zephyr.foundry.autosave.v1', JSON.stringify({
        schema: 1, board: 'esp32-devkit-classic', boardWidth: 28, boardLength: 52, clearance: 6, wall: 2, height: 22, parts: [], mechanical: 'corrupt'
      }));
    });
    await page.reload();
    await page.waitForSelector('#assembly-view[data-ready=true]');
    assert((await page.locator('#status').textContent()).includes('Recovered from corrupted autosave draft.'), 'UX-PR73-R4-003: corrupt autosave draft must display recovery notice in #status');
    // UX-PR73-R4-003: verify 390x844 mobile viewport has zero horizontal overflow after checkbox target sizing
    await page.setViewportSize({ width: 390, height: 844 });
    const foundryMobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(foundryMobileOverflow <= 1, `UX-PR73-R4-003: Foundry mobile 390x844 must have zero horizontal overflow, got ${foundryMobileOverflow}px`);
    await page.setViewportSize({ width: 1440, height: 900 });
    // UX-PR73-R5-002 / UX-PR73-R6-002 / UX-PR73-R6-003 / ARB-PR73-R6-009(3):
    // #pack and #fit-export catch handlers must set #fit-result class to 'error'
    await page.evaluate(() => {
      const origPack = globalThis.FoundryLayout.pack;
      globalThis.FoundryLayout.pack = () => { throw new Error('Simulated pack failure'); };
      try { document.getElementById('pack').click(); } finally { globalThis.FoundryLayout.pack = origPack; }
    });
    assert.equal(await page.locator('#fit-result').getAttribute('class'), 'error', 'UX-PR73-R5-002: #pack error must set #fit-result class to error');
    await page.evaluate(() => {
      const origInspect = globalThis.FoundryLayout.inspect;
      globalThis.FoundryLayout.inspect = () => { throw new Error('Simulated fit-export failure'); };
      try { document.getElementById('fit-export').click(); } finally { globalThis.FoundryLayout.inspect = origInspect; }
    });
    assert.equal(await page.locator('#fit-result').getAttribute('class'), 'error', 'ARB-PR73-R6-009(3): #fit-export error must set #fit-result class to error');
    // UX-PR73-R6-001 / UX-PR73-R6-003: importing invalid lipDepth/lipWidth must fail with #status class='error' and keep autosave intact; #reset clears stale #status
    const autosaveBeforeBadLip = await page.evaluate(() => localStorage.getItem('zephyr.foundry.autosave.v1'));
    await page.locator('#import').setInputFiles({
      name: 'bad-lip.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...partialMechProject, layoutSettings: { lipDepth: -5, lipWidth: 'bad' } }))
    });
    await page.waitForFunction(() => /lipDepth|lipWidth/i.test(document.querySelector('#status').textContent));
    assert.equal(await page.locator('#status').getAttribute('class'), 'error', 'UX-PR73-R6-003: failed #import must set #status class to error');
    assert.equal(await page.evaluate(() => localStorage.getItem('zephyr.foundry.autosave.v1')), autosaveBeforeBadLip, 'UX-PR73-R6-001: rejected lipDepth/lipWidth import must not overwrite autosave');
    await page.locator('#reset').click();
    assert.equal(await page.locator('#status').textContent(), '', 'UX-PR73-R6-003: #reset must clear stale #status text');
    assert.equal(await page.locator('#status').getAttribute('class') || '', '', 'UX-PR73-R6-003: #reset must clear #status error class');
    // UX-PR73-R7-002 & UX-PR73-R7-003: #add clears stale #status error text; #reset and #sensor-node clear stale #csg-status
    await page.locator('#csg-check').click();
    assert((await page.locator('#csg-status').textContent()).includes('solid-volume parity verified'), 'CSG status populates before reset');
    await page.locator('#import').setInputFiles({
      name: 'bad-lip2.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...partialMechProject, layoutSettings: { lipDepth: 1e-7 } }))
    });
    await page.waitForFunction(() => /lipDepth/i.test(document.querySelector('#status').textContent));
    await page.locator('#add').click();
    assert.equal(await page.locator('#status').textContent(), '', 'UX-PR73-R7-002: #add must clear stale #status error text');
    assert.equal(await page.locator('#status').getAttribute('class') || '', '', 'UX-PR73-R7-002: #add must clear #status error class');
    await page.locator('#csg-check').click();
    assert((await page.locator('#csg-status').textContent()).includes('solid-volume parity verified'), 'R11 Item 8: CSG status populates before #sensor-node');
    await page.locator('#sensor-node').click();
    assert.equal(await page.locator('#csg-status').textContent(), '', 'UX-PR73-R7-003: #sensor-node must clear stale #csg-status');
    assert.equal(await page.locator('#csg-status').getAttribute('class') || '', '', 'R11 Item 8: #sensor-node must clear #csg-status class');
    await page.locator('#csg-check').click();
    assert((await page.locator('#csg-status').textContent()).includes('solid-volume parity verified'), 'R11 Item 8: CSG status populates before #reset');
    await page.locator('#reset').click();
    assert.equal(await page.locator('#csg-status').textContent(), '', 'UX-PR73-R7-003: #reset must clear stale #csg-status');
    assert.equal(await page.locator('#csg-status').getAttribute('class') || '', '', 'R11 Item 8: #reset must clear #csg-status class');
    // R9 Item 7 / R10 Item 10: toggling #port-enabled, undo, and redo clear stale #csg-status (text & class); part Remove clears stale #status error
    await page.locator('#csg-check').click();
    assert((await page.locator('#csg-status').textContent()).includes('solid-volume parity verified'), 'CSG status populates before port toggle');
    await page.locator('#port-enabled').click();
    assert.equal(await page.locator('#csg-status').textContent(), '', 'R9 Item 7: toggling #port-enabled must clear stale #csg-status');
    assert.equal(await page.locator('#csg-status').getAttribute('class') || '', '', 'R10 Item 10: toggling #port-enabled must clear #csg-status class');
    await page.locator('#csg-check').click();
    assert((await page.locator('#csg-status').textContent()).includes('solid-volume parity verified'), 'R10 Item 10: CSG status populates before undo');
    await page.locator('#undo').click();
    assert.equal(await page.locator('#csg-status').textContent(), '', 'R9 Item 7: #undo must clear stale #csg-status');
    assert.equal(await page.locator('#csg-status').getAttribute('class') || '', '', 'R10 Item 10: #undo must clear #csg-status class');
    await page.locator('#csg-check').click();
    assert((await page.locator('#csg-status').textContent()).includes('solid-volume parity verified'), 'R10 Item 10: CSG status populates before redo');
    await page.locator('#redo').click();
    assert.equal(await page.locator('#csg-status').textContent(), '', 'R9 Item 7: #redo must clear stale #csg-status');
    assert.equal(await page.locator('#csg-status').getAttribute('class') || '', '', 'R10 Item 10: #redo must clear #csg-status class');
    await page.locator('#reset').click();
    await page.locator('#import').setInputFiles({
      name: 'bad-remove-status.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...partialMechProject, layoutSettings: { lipDepth: -2 } }))
    });
    await page.waitForFunction(() => /lipDepth/i.test(document.querySelector('#status').textContent));
    assert.equal(await page.locator('#status').getAttribute('class'), 'error', 'Invalid import sets #status error before Remove');
    await page.locator('#parts .part button').first().click();
    assert.equal(await page.locator('#status').textContent(), '', 'R9 Item 7: part Remove must clear stale #status text');
    assert.equal(await page.locator('#status').getAttribute('class') || '', '', 'R9 Item 7: part Remove must clear stale #status error class');
    // UX-PR73-R9-001: editing #dim-boardWidth then clicking #dim-boardLength preserves focus on #dim-boardLength (INPUT)
    await page.locator('#reset').click();
    await page.locator('#dim-boardWidth').fill('32');
    await page.locator('#dim-boardLength').click();
    const activeAfterDimEdit = await page.evaluate(() => ({ id: document.activeElement?.id, tag: document.activeElement?.tagName }));
    assert.equal(activeAfterDimEdit.id, 'dim-boardLength', `UX-PR73-R9-001: focus must stay on #dim-boardLength, got ${JSON.stringify(activeAfterDimEdit)}`);
    assert.equal(activeAfterDimEdit.tag, 'INPUT');
    // UX-PR73-R11-001 & UX-PR73-R12-001: no-op numeric edits across ALL panels preserve #redo, #csg-status, and #status.error
    await page.locator('#reset').click();
    await page.locator('#part-led1-resistance').fill('470');
    await page.locator('#part-led1-resistance').dispatchEvent('change');
    await page.locator('#undo').click();
    assert.equal(await page.locator('#redo').isDisabled(), false, 'UX-PR73-R11-001: #redo enabled after undo');
    await page.locator('#csg-check').click();
    const csgBeforeNoop = await page.locator('#csg-status').textContent();
    assert.match(csgBeforeNoop, /verified/i);
    await page.locator('#import').setInputFiles({
      name: 'bad-noop.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{bad', 'utf8')
    });
    await page.waitForFunction(() => document.querySelector('#status').className === 'error');
    assert.equal(await page.locator('#status').getAttribute('class'), 'error');
    for (const [sel, val] of [['#part-led1-resistance', '330.0'], ['#mech-portWidth', '12.0'], ['#cal-x', '1.0'], ['#fit-gap', '1.0']]) {
      await page.locator(sel).fill(val);
      await page.locator(sel).press('Tab');
      assert.equal(await page.locator('#redo').isDisabled(), false, `UX-PR73-R12-001: no-op ${sel}=${val} must preserve #redo`);
      assert.equal(await page.locator('#csg-status').textContent(), csgBeforeNoop, `UX-PR73-R12-001: no-op ${sel}=${val} must preserve #csg-status`);
      assert.equal(await page.locator('#status').getAttribute('class'), 'error', `UX-PR73-R12-001: no-op ${sel}=${val} must preserve #status.error`);
    }
    await page.locator('#sensor-node').click();
    await page.locator('#dim-boardWidth').fill('35');
    await page.locator('#dim-boardWidth').dispatchEvent('change');
    await page.locator('#undo').click();
    assert.equal(await page.locator('#redo').isDisabled(), false);
    await page.locator('#fit-bme280_sensor-w').fill('12.0');
    await page.locator('#fit-bme280_sensor-w').press('Tab');
    assert.equal(await page.locator('#redo').isDisabled(), false, 'UX-PR73-R12-001: sensor-node no-op #fit-bme280_sensor-w=12.0 must preserve #redo');
    // UX-PR73-R9-003: invalid import sets #status.error, then editing #dim-boardWidth clears #status text & class
    await page.locator('#import').setInputFiles({
      name: 'bad-dim-edit.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...partialMechProject, layoutSettings: { lipDepth: -3 } }))
    });
    await page.waitForFunction(() => /lipDepth/i.test(document.querySelector('#status').textContent));
    assert.equal(await page.locator('#status').getAttribute('class'), 'error');
    await page.locator('#dim-boardWidth').fill('30');
    await page.locator('#dim-boardWidth').dispatchEvent('change');
    assert.equal(await page.locator('#status').textContent(), '', 'UX-PR73-R9-003: editing #dim-boardWidth must clear stale #status.error text');
    assert.equal(await page.locator('#status').getAttribute('class') || '', '', 'UX-PR73-R9-003: editing #dim-boardWidth must clear stale #status.error class');
    // UX-PR73-R9-004 & R11 Item 7: setting #cal-x to 1.5 disables #stl-base and sets #mesh-check class 'warning'; combined calBad + fitBad shows BOTH warnings
    await page.locator('#cal-x').fill('1.5');
    await page.locator('#cal-x').dispatchEvent('change');
    assert.equal(await page.locator('#stl-base').isDisabled(), true, 'UX-PR73-R9-004: out-of-range caliper scale must disable #stl-base');
    assert.equal(await page.locator('#mesh-check').getAttribute('class'), 'warning', 'UX-PR73-R9-004: out-of-range caliper scale must set #mesh-check class to warning');
    assert((await page.locator('#mesh-check').textContent()).includes('Caliper scale'), 'UX-PR73-R9-004: #mesh-check must mention Caliper scale warning');
    await page.locator('#fit-gap').fill('-5');
    await page.locator('#fit-gap').dispatchEvent('change');
    const combinedMeshText = await page.locator('#mesh-check').textContent();
    assert(combinedMeshText.includes('Caliper scale') && combinedMeshText.includes('Layout fit error'), `R11 Item 7: combined calBad && fitBad must show BOTH warnings, got: ${combinedMeshText}`);
    // R11 Item 7: duplicate part IDs in autosave trigger recovery notice
    await page.evaluate(() => {
      localStorage.setItem('zephyr.foundry.autosave.v1', JSON.stringify({
        schema: 1, board: 'esp32-devkit-classic', boardWidth: 28, boardLength: 52, clearance: 6, wall: 2, height: 22,
        parts: [{ id: 'led1', type: 'led', pin: 18, resistance: 330 }, { id: 'led1', type: 'button', pin: 19 }]
      }));
    });
    await page.reload();
    await page.waitForSelector('#assembly-view[data-ready=true]');
    assert((await page.locator('#status').textContent()).includes('Recovered from corrupted autosave draft.'), 'R11 Item 7: duplicate part IDs in autosave must trigger recovery notice');
    // UX-PR73-R6-002: corrupt parts[0].placement string in autosave triggers explicit recovery notice
    await page.evaluate(() => {
      localStorage.setItem('zephyr.foundry.autosave.v1', JSON.stringify({
        schema: 1, board: 'esp32-devkit-classic', boardWidth: 28, boardLength: 52, clearance: 6, wall: 2, height: 22,
        parts: [{ id: 'btn1', type: 'button', pin: 19, placement: 'corrupt' }]
      }));
    });
    await page.reload();
    await page.waitForSelector('#assembly-view[data-ready=true]');
    assert((await page.locator('#status').textContent()).includes('Recovered from corrupted autosave draft.'), 'UX-PR73-R6-002: corrupt parts[0].placement autosave must trigger recovery notice');
    assertCleanPageDiagnostics(diagnostics);
    console.log('Foundry browser validation/export passed');

    // Dimension WebGL/editor/GLB/material/real export.js path + example JSON reachability
    await page.goto(base + '/dimension/index.html');
    await page.waitForFunction(() => parseFloat(document.querySelector('#position').textContent) > 0.1);
    assert.equal(await page.locator('#status').textContent(), '');
    const dimExportLoaded = await page.evaluate(() => typeof globalThis.DimensionExport === 'object' && typeof globalThis.DimensionExport.exportHTML === 'function');
    assert.equal(dimExportLoaded, true, 'dimension/export.js must be served and loaded (never silently fall back)');
    const launchJsonStatus = (await page.request.get(base + '/dimension/examples/product-launch.json')).status();
    assert.equal(launchJsonStatus, 200, 'dimension/examples/product-launch.json must be served with HTTP 200');
    assert(await page.locator('#view').evaluate(c => !!c.getContext('webgl')));
    await page.locator('#timeline').fill('500');
    await page.click('#key-add');
    assert.equal(await page.locator('#key-editor h3').textContent(), 'orb / 50.0%');
    await page.getByLabel('Key Y', { exact: true }).fill('2');
    await page.getByLabel('Key Y', { exact: true }).press('Tab');
    await page.selectOption('#key-easing', 'hold');
    const keyed = JSON.parse(await download('#save'));
    assert.equal(keyed.objects[0].keys[0].tick, 500);
    assert.equal(keyed.objects[0].keys[0].pose[1], 2);
    assert.equal(keyed.objects[0].keys[0].easing, 'hold');
    await page.screenshot({ path: path.join(root, 'screenshots/dimension.png') });
    await page.click('#key-delete');
    assert.equal(JSON.parse(await download('#save')).objects[0].keys.length, 0);
    await page.click('#key-add');
    const keyDotRect = await page.locator('.key-dot').first().boundingBox();
    assert.ok(keyDotRect && keyDotRect.width >= 24 && keyDotRect.height >= 24, `UX-PR73-R12-002: Dimension .key-dot target must be >= 24x24, got ${JSON.stringify(keyDotRect)}`);
    await page.click('#add');
    assert.equal(JSON.parse(await download('#save')).objects.length, 3);
    assert.equal(await page.locator('#shape').getAttribute('aria-label'), 'Primitive shape', 'Primitive shape select must expose aria-label="Primitive shape" (UX-R1-005)');
    await page.selectOption('#mode', 'scroll');
    // UX-R8-02: verify #story-eyebrow ::placeholder meets >= 4.5:1 WCAG AA contrast against input background
    const placeholderContrast = await page.evaluate(() => {
      const el = document.querySelector('#story-eyebrow');
      const parseRgb = (str) => {
        const m = String(str || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
      };
      const lum = ([r, g, b]) => {
        const c = [r, g, b].map(v => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const bgStyle = getComputedStyle(el).backgroundColor;
      const phStyle = getComputedStyle(el, '::placeholder').color;
      const bg = parseRgb(bgStyle);
      const ph = parseRgb(phStyle);
      if (!bg || !ph) return { ratio: 0, bgStyle, phStyle };
      const l1 = Math.max(lum(bg), lum(ph));
      const l2 = Math.min(lum(bg), lum(ph));
      return { ratio: (l1 + 0.05) / (l2 + 0.05), bgStyle, phStyle };
    });
    assert(
      placeholderContrast.ratio >= 4.5,
      `UX-R8-02: Dimension #story-eyebrow ::placeholder contrast must be >= 4.5:1 WCAG AA, got ${placeholderContrast.ratio.toFixed(2)}:1 (${placeholderContrast.phStyle} on ${placeholderContrast.bgStyle})`
    );
    await page.locator('#story-eyebrow').fill('ACT 01 · "HERO" & CORE');
    await page.locator('#story-title-input').fill('Authored & Safe Stage');
    await page.locator('#story-body').fill("No-code 'scrollytelling' copy.");
    await page.click('#story-set-camera');
    assert((await page.locator('#status').textContent()).includes('Camera waypoint captured'));
    await page.click('#story-add-stage');
    assert.equal(await page.locator('#story-stage-buttons button').count(), 4, 'Adding a chapter must yield 4 stage buttons');
    await page.click('#story-remove-stage');
    assert.equal(await page.locator('#story-stage-buttons button').count(), 3, 'Removing a chapter must yield 3 stage buttons');
    const html = await download('#export');
    assert(html.includes('240vh') && html.includes('requestAnimationFrame') && html.includes('"keys":[{"tick":500'));
    assert(html.includes('ACT 01 · &quot;HERO&quot; &amp; CORE') && html.includes('Authored &amp; Safe Stage') && html.includes('No-code &#39;scrollytelling&#39; copy.'), 'Exported HTML must contain XSS-escaped authored chapter copy');
    assert.equal(await page.locator('#status').textContent(), 'Standalone HTML exported.');
    const launchHtml = await download('#export-launch');
    const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
    attachR40Listeners(mobilePage, 'mobilePage');
    let mobileWidths;
    try {
      await mobilePage.setContent(launchHtml, { waitUntil: 'domcontentloaded' });
      mobileWidths = await mobilePage.evaluate(() => ({
        docScrollWidth: document.documentElement.scrollWidth,
        navRight: document.querySelector('nav[aria-label="Product navigation"]')?.getBoundingClientRect().right || 0
      }));
    } finally {
      await mobilePage.close();
    }
    assert(mobileWidths.docScrollWidth <= 390 && mobileWidths.navRight <= 390.5, `Launch site must not overflow 390px viewport (UX-R1-006): ${JSON.stringify(mobileWidths)}`);

    const glb = (function fixture() {
      const json = {
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
        buffers: [{ byteLength: 44 }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
        materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0.25, 0, 1], metallicFactor: 0.8, roughnessFactor: 0.2 } }]
      };
      const bytes = Array.from(JSON.stringify(json), c => c.charCodeAt(0));
      const len = Math.ceil(bytes.length / 4) * 4;
      const b = new ArrayBuffer(12 + 8 + len + 8 + 44);
      const d = new DataView(b);
      const u = new Uint8Array(b);
      d.setUint32(0, 0x46546c67, true);
      d.setUint32(4, 2, true);
      d.setUint32(8, b.byteLength, true);
      d.setUint32(12, len, true);
      d.setUint32(16, 0x4e4f534a, true);
      u.fill(32, 20, 20 + len);
      u.set(bytes, 20);
      let at = 20 + len;
      d.setUint32(at, 44, true);
      d.setUint32(at + 4, 0x004e4942, true);
      at += 8;
      [0, 0, 0, 2, 0, 0, 0, 2, 0].forEach((v, i) => d.setFloat32(at + i * 4, v, true));
      [0, 1, 2].forEach((v, i) => d.setUint16(at + 36 + i * 2, v, true));
      return b;
    })();
    await page.locator('#glb-import').setInputFiles({ name: 'triangle.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(glb) });
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('GLB imported'));
    await page.getByRole('button', { name: 'Gold', exact: true }).click();
    const imported = JSON.parse(await download('#save')).objects.find(o => o.shape === 'imported');
    assert.equal(imported.mesh.indices.length, 3);
    assert.equal(imported.metalness, 1);
    assert.equal(imported.roughness, 0.23);
    const exported = await download('#export');
    assert(exported.includes('"shape":"imported"') && exported.includes('"metalness":1'));
    // UX-R4-003: invalid JSON import must report error in #status and preserve active Dimension scene
    const objCountBeforeBadImport = await page.locator('#objects .object').count();
    await page.locator('#import').setInputFiles({
      name: 'bad-scene.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ unexpected: 123, parts: 'not-an-array' }))
    });
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Invalid scene'));
    assert.notEqual(await page.locator('#status').textContent(), 'Imported.', 'UX-R4-003: Dimension must not report Imported. on invalid JSON');
    assert.equal(await page.locator('#objects .object').count(), objCountBeforeBadImport, 'UX-R4-003: Dimension invalid JSON import must preserve active scene objects');
    await page.screenshot({ path: path.join(root, 'screenshots/dimension-materials.png') });
    // UX-R9-001: hovering button#export.primary in Dimension must preserve WCAG AA contrast >= 4.5:1
    await page.locator('button#export.primary').hover();
    const primaryHoverContrast = await page.evaluate(() => {
      const btn = document.querySelector('button#export.primary');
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
      const l1 = relLum(fg), l2 = relLum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      return { found: true, fgStr: cs.color, bgStr: cs.backgroundColor, ratio };
    });
    assert.equal(primaryHoverContrast.found, true, 'UX-R9-001: button#export.primary must exist in dimension/index.html');
    assert.ok(
      primaryHoverContrast.ratio >= 4.5,
      `UX-R9-001: hovered button#export.primary contrast must be >= 4.5:1, got ${primaryHoverContrast.ratio.toFixed(2)}:1 (${primaryHoverContrast.fgStr} on ${primaryHoverContrast.bgStr})`
    );
    console.log('Dimension WebGL/editor/GLB/material/export passed');

    // UX-R2-001: Cross-product Undo/Redo & crash-recovery localStorage autosave E2E tests
    // 1. Foundry Undo/Redo + Autosave + Corrupted Draft Recovery
    await page.goto(base + '/foundry/index.html');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('#assembly-view[data-ready=true]');
    assert.equal(await page.locator('#undo').getAttribute('aria-label'), 'Undo');
    assert.equal(await page.locator('#redo').getAttribute('aria-label'), 'Redo');
    assert.equal(await page.locator('#undo').isDisabled(), true, 'Foundry #undo must start disabled');
    assert.equal(await page.locator('#redo').isDisabled(), true, 'Foundry #redo must start disabled');
    assert.equal(await page.locator('#parts .part').count(), 3);
    await page.selectOption('#type', 'led');
    await page.click('#add');
    assert.equal(await page.locator('#parts .part').count(), 4);
    assert.equal(await page.locator('#undo').isDisabled(), false);
    await page.click('#undo');
    assert.equal(await page.locator('#parts .part').count(), 3);
    assert.equal(await page.locator('#redo').isDisabled(), false);
    await page.click('#redo');
    assert.equal(await page.locator('#parts .part').count(), 4);
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('#parts .part').count(), 3);
    await page.keyboard.press('Control+y');
    assert.equal(await page.locator('#parts .part').count(), 4);
    assert(await page.evaluate(() => Boolean(localStorage.getItem('zephyr.foundry.autosave.v1'))), 'Foundry must autosave to localStorage');
    await page.reload();
    await page.waitForSelector('#assembly-view[data-ready=true]');
    assert.equal(await page.locator('#parts .part').count(), 4, 'Foundry must recover autosaved draft after reload');
    // ARB-PR61-001 / SCI-002 / UX-PR61-001: transient ERC error (duplicate I2C address 60) must survive reload
    await page.selectOption('#type', 'i2c');
    await page.click('#add');
    assert.equal(await page.locator('#parts .part').count(), 5);
    assert.equal(await page.locator('#valid').textContent(), 'RULE CHECK PASSED', 'UX-R4-001: new i2c part auto-selects unused address');
    const reloadI2cInput = page.locator('#parts .part').last().locator('input[type="number"]');
    await reloadI2cInput.fill('60');
    await reloadI2cInput.press('Tab');
    assert.equal(await page.locator('#valid').textContent(), 'CHECK REQUIRED');
    await page.reload();
    await page.waitForSelector('#assembly-view[data-ready=true]');
    assert.equal(await page.locator('#parts .part').count(), 5, 'Foundry must preserve in-progress draft with transient ERC errors across reload');
    await page.evaluate(() => localStorage.setItem('zephyr.foundry.autosave.v1', '{bad json'));
    await page.reload();
    await page.waitForSelector('#assembly-view[data-ready=true]');
    assert.equal(await page.locator('#parts .part').count(), 3, 'Foundry must recover cleanly to defaults on corrupted autosave');
    await page.evaluate(() => localStorage.clear());

    // 2. Dimension Undo/Redo + Autosave + Corrupted Draft Recovery
    await page.goto(base + '/dimension/index.html');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(() => parseFloat(document.querySelector('#position').textContent) > 0.1);
    assert.equal(await page.locator('#undo').getAttribute('aria-label'), 'Undo');
    assert.equal(await page.locator('#redo').getAttribute('aria-label'), 'Redo');
    assert.equal(await page.locator('#undo').isDisabled(), true, 'Dimension #undo must start disabled');
    assert.equal(await page.locator('#redo').isDisabled(), true, 'Dimension #redo must start disabled');
    assert.equal(await page.locator('#objects .object').count(), 2);
    await page.click('#add');
    assert.equal(await page.locator('#objects .object').count(), 3);
    assert.equal(await page.locator('#undo').isDisabled(), false);
    await page.click('#undo');
    assert.equal(await page.locator('#objects .object').count(), 2);
    assert.equal(await page.locator('#redo').isDisabled(), false);
    await page.click('#redo');
    assert.equal(await page.locator('#objects .object').count(), 3);
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('#objects .object').count(), 2);
    await page.keyboard.press('Control+y');
    assert.equal(await page.locator('#objects .object').count(), 3);
    assert(await page.evaluate(() => Boolean(localStorage.getItem('zephyr.dimension.autosave.v1'))), 'Dimension must autosave to localStorage');
    await page.reload();
    await page.waitForFunction(() => parseFloat(document.querySelector('#position').textContent) > 0.1);
    assert.equal(await page.locator('#objects .object').count(), 3, 'Dimension must recover autosaved draft after reload');
    // ARB-PR61-003: typing in #story-title-input must push one undo snapshot per focus session, not per keystroke
    await page.selectOption('#mode', 'scroll');
    const origStoryTitle = await page.locator('#story-title-input').inputValue();
    await page.locator('#story-title-input').click();
    await page.locator('#story-title-input').fill('');
    await page.locator('#story-title-input').pressSequentially('HelloWorld');
    await page.locator('#story-title-input').blur();
    assert.equal(await page.locator('#story-title-input').inputValue(), 'HelloWorld');
    await page.click('#undo');
    assert.equal(await page.locator('#story-title-input').inputValue(), origStoryTitle, 'ARB-PR61-003: single Undo must revert entire story-title editing session');
    await page.evaluate(() => localStorage.setItem('zephyr.dimension.autosave.v1', '{bad json'));
    await page.reload();
    await page.waitForFunction(() => parseFloat(document.querySelector('#position').textContent) > 0.1);
    assert.equal(await page.locator('#objects .object').count(), 2, 'Dimension must recover cleanly to defaults on corrupted autosave');
    await page.evaluate(() => localStorage.clear());

    // 3. Reality Undo/Redo + Autosave + Corrupted Draft Recovery
    await page.goto(base + '/reality/index.html');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(() => parseFloat(document.querySelector('#clock').textContent) > 0.1);
    assert.equal(await page.locator('#undo').getAttribute('aria-label'), 'Undo');
    assert.equal(await page.locator('#redo').getAttribute('aria-label'), 'Redo');
    assert.equal(await page.locator('#undo').isDisabled(), true, 'Reality #undo must start disabled');
    assert.equal(await page.locator('#redo').isDisabled(), true, 'Reality #redo must start disabled');
    await page.click('#play');
    await page.selectOption('#preset', 'collision');
    assert.equal(JSON.parse(await download('#save')).bodies.length, 2);
    await page.click('#add');
    await page.locator('#view').click({ position: { x: 100, y: 100 } });
    assert.equal(JSON.parse(await download('#save')).bodies.length, 3);
    assert.equal(await page.locator('#undo').isDisabled(), false);
    await page.click('#undo');
    assert.equal(JSON.parse(await download('#save')).bodies.length, 2);
    assert.equal(await page.locator('#redo').isDisabled(), false);
    await page.click('#redo');
    assert.equal(JSON.parse(await download('#save')).bodies.length, 3);
    await page.keyboard.press('Control+z');
    assert.equal(JSON.parse(await download('#save')).bodies.length, 2);
    await page.keyboard.press('Control+y');
    assert.equal(JSON.parse(await download('#save')).bodies.length, 3);
    assert(await page.evaluate(() => Boolean(localStorage.getItem('zephyr.reality.autosave.v1'))), 'Reality must autosave to localStorage');
    await page.reload();
    await page.waitForFunction(() => parseFloat(document.querySelector('#clock').textContent) > 0.1);
    assert.equal(await page.locator('#preset').inputValue(), 'collision', 'Reality must recover autosaved preset after reload');
    assert.equal(JSON.parse(await download('#save')).bodies.length, 3, 'Reality must recover autosaved bodies after reload');
    await page.evaluate(() => localStorage.setItem('zephyr.reality.autosave.v1', '{bad json'));
    await page.reload();
    await page.waitForFunction(() => parseFloat(document.querySelector('#clock').textContent) > 0.1);
    assert.equal(await page.locator('#preset').inputValue(), 'pendulum', 'Reality must recover cleanly to defaults on corrupted autosave');
    assert.equal(JSON.parse(await download('#save')).bodies.length, 2, 'Reality must recover default bodies on corrupted autosave');
    // SCI-001 / ARB-PR61-002: focus #gravity without editing -> switch #preset to collision -> edit #bounce -> #undo restores collision & bounce=1
    await page.locator('#gravity').focus();
    await page.selectOption('#preset', 'collision');
    await page.locator('#bounce').fill('0.5');
    await page.locator('#bounce').dispatchEvent('input');
    await page.locator('#bounce').dispatchEvent('change');
    assert.equal(await page.locator('#bounce').inputValue(), '0.5');
    await page.click('#undo');
    assert.equal(await page.locator('#preset').inputValue(), 'collision', 'SCI-001/ARB-PR61-002: Undo after #bounce edit must stay on collision preset');
    assert.equal(Number(await page.locator('#bounce').inputValue()), 1, 'SCI-001/ARB-PR61-002: Undo after #bounce edit must restore bounce=1');
    // UX-PR61-002: mobile 390x844 header must not clip #undo/#redo buttons
    const mobileRealityPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
    attachR40Listeners(mobileRealityPage, 'mobileRealityPage');
    let realityHeaderBox;
    try {
      await mobileRealityPage.goto(base + '/reality/index.html');
      realityHeaderBox = await mobileRealityPage.evaluate(() => {
        const h = document.querySelector('header').getBoundingClientRect();
        const u = document.querySelector('#undo').getBoundingClientRect();
        const r = document.querySelector('#redo').getBoundingClientRect();
        const st = document.querySelector('main #status');
        let stBot = 0, stTop = -1, stScrolledTop = -1, stScrolledBot = 0;
        if (st) {
          const prev = st.textContent;
          st.textContent = 'Test status';
          const rect0 = st.getBoundingClientRect();
          stTop = rect0.top; stBot = rect0.bottom;
          const load = document.getElementById('load');
          if (load) load.scrollIntoView({ behavior: 'instant', block: 'center' });
          const rect1 = st.getBoundingClientRect();
          stScrolledTop = rect1.top; stScrolledBot = rect1.bottom;
          st.textContent = prev;
        }
        return { hTop: h.top, hBottom: h.bottom, uTop: u.top, uBottom: u.bottom, rTop: r.top, rBottom: r.bottom, stInMain: Boolean(st), stTop, stBot, stScrolledTop, stScrolledBot };
      });
    } finally {
      await mobileRealityPage.close();
    }
    assert.equal(realityHeaderBox.stInMain, true, 'R44 #11: reality/index.html #status must sit inside <main>');
    assert.ok(realityHeaderBox.stBot > 0 && realityHeaderBox.stBot <= 844, `R44 #11: reality/index.html 390x844 #status must sit above fold (bottom=${realityHeaderBox.stBot})`);
    assert.ok(realityHeaderBox.stScrolledBot > 0 && realityHeaderBox.stScrolledTop >= 0, `R45 #11: reality/index.html 390x844 sticky #status must stay visible when scrolled to #load (top=${realityHeaderBox.stScrolledTop}, bot=${realityHeaderBox.stScrolledBot})`);
    const deskRealitySticky = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    attachR40Listeners(deskRealitySticky, 'reality-desktop-sticky');
    try {
      await deskRealitySticky.goto(base + '/reality/index.html');
      const dst = await deskRealitySticky.evaluate(() => {
        const st = document.querySelector('main #status');
        const prev = st.textContent;
        st.textContent = 'Sticky desktop alert';
        document.getElementById('load').scrollIntoView({ behavior: 'instant', block: 'center' });
        const rect = st.getBoundingClientRect();
        st.textContent = prev;
        return { top: rect.top, bottom: rect.bottom };
      });
      assert.ok(dst.bottom > 0 && dst.top >= 0, `R45 #11: reality/index.html 1280x720 sticky #status must stay visible when scrolled (top=${dst.top}, bot=${dst.bottom})`);
      // R46 #12: real #load import error triggers sticky #status + #status-alert only (not #status-polite), scroll-padding keeps #preset clear, #reset clears #status-alert
      await deskRealitySticky.setInputFiles('#load', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"bodies":[]}') });
      await deskRealitySticky.waitForFunction(() => document.getElementById('status-alert').textContent.trim().length > 0);
      const liveCheck = await deskRealitySticky.evaluate(() => {
        const st = document.getElementById('status');
        const pol = document.getElementById('status-polite');
        const al = document.getElementById('status-alert');
        const preset = document.getElementById('preset');
        preset.scrollIntoView({ behavior: 'instant', block: 'start' });
        return {
          stHasRole: st.hasAttribute('role') || st.hasAttribute('aria-live'),
          polTxt: pol.textContent,
          alTxt: al.textContent,
          stBot: st.getBoundingClientRect().bottom,
          presetTop: preset.getBoundingClientRect().top
        };
      });
      assert.equal(liveCheck.stHasRole, false, 'R46 #12: visible #status must not duplicate live-region role/aria-live');
      assert.equal(liveCheck.polTxt, '', 'R46 #12: error must clear #status-polite');
      assert.ok(liveCheck.alTxt.length > 0, 'R46 #12: error must populate #status-alert');
      assert.ok(liveCheck.presetTop >= liveCheck.stBot - 1, `R46 #12: scrollIntoView(start) keeps #preset below sticky #status (${liveCheck.presetTop} < ${liveCheck.stBot})`);
      await deskRealitySticky.click('#reset');
      await deskRealitySticky.waitForFunction(() => document.getElementById('status-alert').textContent === '');
      assert.equal(await deskRealitySticky.locator('#status-alert').textContent(), '', 'R46 #12: #reset clears #status-alert');
    } finally {
      await deskRealitySticky.close();
    }
    assert(
      realityHeaderBox.uTop >= realityHeaderBox.hTop - 0.5 &&
      realityHeaderBox.uBottom <= realityHeaderBox.hBottom + 0.5 &&
      realityHeaderBox.rTop >= realityHeaderBox.hTop - 0.5 &&
      realityHeaderBox.rBottom <= realityHeaderBox.hBottom + 0.5,
      `UX-PR61-002: Reality mobile header must contain #undo/#redo without clipping: ${JSON.stringify(realityHeaderBox)}`
    );
    await page.evaluate(() => localStorage.clear());
    console.log('Cross-product Undo/Redo & autosave recovery passed (Foundry, Dimension, Reality)');

    // UX-3001: MotionScope report.html A/B comparison table at 390x844 must scroll inside #comparison with zero page overflow
    const msRoot = path.join(root, 'motionscope', 'extension');
    const msServer = http.createServer((req, res) => {
      const rel = String(req.url || '/').split('?')[0].replace(/^\/+/, '') || 'report.html';
      if (rel === 'favicon.ico') {
        res.statusCode = 204;
        res.end();
        return;
      }
      const resolved = path.resolve(msRoot, rel);
      if (!resolved.startsWith(msRoot + path.sep) || !fsSync.existsSync(resolved)) {
        res.statusCode = 404;
        res.end();
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.setHeader('Content-Type', CONTENT_TYPES[ext] || 'application/octet-stream');
      fsSync.createReadStream(resolved).pipe(res);
    });
    await new Promise(r => msServer.listen(0, '127.0.0.1', r));
    try {
      const msPort = msServer.address().port;
      const msPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
      attachR40Listeners(msPage, 'msPage');
      try {
        await msPage.goto(`http://127.0.0.1:${msPort}/report.html`, { waitUntil: 'networkidle' });
        await msPage.click('#demo');
        await msPage.click('#compareDemo');
        await msPage.waitForSelector('#comparison table');
        const msOverflow = await msPage.evaluate(() => ({
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          compOverflowX: getComputedStyle(document.getElementById('comparison')).overflowX
        }));
        assert(
          msOverflow.scrollWidth <= msOverflow.innerWidth,
          `UX-3001: MotionScope report.html at 390x844 must not horizontally overflow page: ${JSON.stringify(msOverflow)}`
        );
        assert.equal(
          msOverflow.compOverflowX,
          'auto',
          `UX-3001: #comparison must use overflow-x: auto, got ${msOverflow.compOverflowX}`
        );
        // UX-R4-004: invalid JSON import on #import and #baseline must report Import failed in #notice and preserve active report
        const beforeMetrics = await msPage.locator('#metrics').textContent();
        await msPage.locator('#import').setInputFiles({
          name: 'bad-report.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify({ unexpected: 123, parts: 'not-an-array' }))
        });
        await msPage.waitForFunction(() => document.querySelector('#notice').textContent.includes('Import failed'));
        assert.equal(await msPage.locator('#metrics').textContent(), beforeMetrics, 'UX-R4-004: MotionScope invalid #import JSON must preserve active report');
        await msPage.locator('#baseline').setInputFiles({
          name: 'bad-baseline.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify({ unexpected: 123, frames: 'not-an-array' }))
        });
        await msPage.waitForFunction(() => document.querySelector('#notice').textContent.includes('Import failed'));
        assert.equal(await msPage.locator('#metrics').textContent(), beforeMetrics, 'UX-R4-004: MotionScope invalid #baseline JSON must preserve active report');

        // UX-R9-002: motionscope/extension/popup.html must have a <main> ARIA landmark containing primary controls
        await msPage.goto(`http://127.0.0.1:${msPort}/popup.html`, { waitUntil: 'domcontentloaded' });
        const popupLandmark = await msPage.evaluate(() => {
          const mains = document.querySelectorAll('main, [role="main"]');
          const main = mains[0] || null;
          return {
            mainCount: mains.length,
            hasControlsInsideMain: Boolean(
              main &&
              main.querySelector('#status') &&
              main.querySelector('#start') &&
              main.querySelector('#stop') &&
              main.querySelector('#report') &&
              main.querySelector('.hint')
            )
          };
        });
        assert.ok(popupLandmark.mainCount >= 1, `UX-R9-002: popup.html must include a <main> landmark (got ${popupLandmark.mainCount})`);
        assert.equal(popupLandmark.hasControlsInsideMain, true, 'UX-R9-002: popup.html <main> landmark must contain #status, #start, #stop, #report, and .hint');
      } finally {
        await msPage.close();
      }
    } finally {
      msServer.close();
    }
    console.log('UX-3001 MotionScope mobile 390x844 A/B comparison overflow check passed');

    // UX-R5-001: WCAG 2.1 AA 2.4.7 Focus Visible on hidden <input type="file"> inside <label class="button">
    for (const [appName, relPath, inputSelector] of [
      ['Foundry', '/foundry/index.html', '#import'],
      ['Dimension', '/dimension/index.html', '#glb-import'],
      ['Reality', '/reality/index.html', '#load']
    ]) {
      await page.goto(base + relPath);
      await page.locator(inputSelector).focus();
      const focusInfo = await page.evaluate(sel => {
        const input = document.querySelector(sel);
        const label = input ? input.closest('label.button') : null;
        if (!label) return { found: false };
        const cs = getComputedStyle(label);
        return {
          found: true,
          matchesFocusWithin: label.matches(':focus-within'),
          outlineStyle: cs.outlineStyle,
          outlineWidth: parseFloat(cs.outlineWidth) || 0
        };
      }, inputSelector);
      assert.equal(focusInfo.found, true, `UX-R5-001: ${appName} must enclose ${inputSelector} in label.button`);
      assert.equal(focusInfo.matchesFocusWithin, true, `UX-R5-001: ${appName} label.button must match :focus-within when ${inputSelector} is focused`);
      assert.notEqual(
        focusInfo.outlineStyle,
        'none',
        `UX-R5-001: ${appName} label.button must render visible non-none outline-style via :focus-within (got ${JSON.stringify(focusInfo)})`
      );
      assert(
        focusInfo.outlineWidth >= 1,
        `UX-R5-001: ${appName} label.button must render outline-width >= 1px via :focus-within (got ${JSON.stringify(focusInfo)})`
      );
    }
    console.log('UX-R5-001 label.button:focus-within focus-visible check passed (Foundry, Dimension, Reality)');

    // UX-R7-002: reality/spatial.html must set color-scheme: dark and high-contrast :focus-visible outlines on controls
    await page.goto(base + '/reality/spatial.html');
    const spatialScheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    assert(
      spatialScheme.includes('dark'),
      `UX-R7-002: reality/spatial.html :root must declare color-scheme: dark (got "${spatialScheme}")`
    );
    await page.keyboard.press('Tab');
    const spatialFocus1 = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = el ? getComputedStyle(el) : null;
      return {
        tag: el ? el.tagName : null,
        id: el ? el.id : null,
        matchesFocusVisible: el ? el.matches(':focus-visible') : false,
        outlineStyle: cs ? cs.outlineStyle : 'none',
        outlineWidth: cs ? parseFloat(cs.outlineWidth) || 0 : 0,
        outlineColor: cs ? cs.outlineColor : ''
      };
    });
    assert.equal(spatialFocus1.matchesFocusVisible, true, `UX-R7-002: Tabbed control in spatial.html must match :focus-visible (${JSON.stringify(spatialFocus1)})`);
    assert.notEqual(spatialFocus1.outlineStyle, 'none', `UX-R7-002: spatial.html control must have non-none outlineStyle (${JSON.stringify(spatialFocus1)})`);
    assert(spatialFocus1.outlineWidth >= 2, `UX-R7-002: spatial.html control must have outlineWidth >= 2px (${JSON.stringify(spatialFocus1)})`);
    assert.equal(spatialFocus1.outlineColor, 'rgb(116, 235, 203)', `UX-R7-002: spatial.html control must use #74ebcb focus outline (${JSON.stringify(spatialFocus1)})`);

    await page.keyboard.press('Tab');
    const spatialFocus2 = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = el ? getComputedStyle(el) : null;
      return {
        tag: el ? el.tagName : null,
        id: el ? el.id : null,
        matchesFocusVisible: el ? el.matches(':focus-visible') : false,
        outlineStyle: cs ? cs.outlineStyle : 'none',
        outlineWidth: cs ? parseFloat(cs.outlineWidth) || 0 : 0,
        outlineColor: cs ? cs.outlineColor : ''
      };
    });
    assert.equal(spatialFocus2.matchesFocusVisible, true, `UX-R7-002: Second tabbed control in spatial.html must match :focus-visible (${JSON.stringify(spatialFocus2)})`);
    assert.equal(spatialFocus2.outlineColor, 'rgb(116, 235, 203)', `UX-R7-002: spatial.html button must use #74ebcb focus outline (${JSON.stringify(spatialFocus2)})`);
    console.log('UX-R7-002 reality/spatial.html color-scheme & :focus-visible check passed');

    // UX-R7-003: foundry/style.css and dimension/style.css must set color-scheme: dark and :focus-visible on select/input/textarea
    for (const [appName, relPath, controlSelector, expectedColor] of [
      ['Foundry', '/foundry/index.html', 'select', 'rgb(255, 197, 125)'],
      ['Foundry input', '/foundry/index.html', 'input[type="number"], input[type="text"], input:not([type="file"]):not([type="hidden"])', 'rgb(255, 197, 125)'],
      ['Dimension', '/dimension/index.html', 'select', 'rgb(197, 178, 255)'],
      ['Dimension input', '/dimension/index.html', 'input[type="number"], input[type="text"], input[type="range"]', 'rgb(197, 178, 255)']
    ]) {
      await page.goto(base + relPath);
      const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
      assert(
        scheme.includes('dark'),
        `UX-R7-003: ${appName} :root must declare color-scheme: dark (got "${scheme}")`
      );
      await page.locator(controlSelector).first().focus();
      // Trigger keyboard modality so :focus-visible is guaranteed active on all control types
      await page.keyboard.press('Shift');
      const info = await page.evaluate(sel => {
        const el = document.querySelector(sel);
        if (!el) return { found: false };
        el.focus();
        const cs = getComputedStyle(el);
        return {
          found: true,
          tag: el.tagName,
          matchesFocusVisible: el.matches(':focus-visible'),
          outlineStyle: cs.outlineStyle,
          outlineWidth: parseFloat(cs.outlineWidth) || 0,
          outlineColor: cs.outlineColor
        };
      }, controlSelector);
      assert.equal(info.found, true, `UX-R7-003: ${appName} control ${controlSelector} must exist`);
      assert.notEqual(info.outlineStyle, 'none', `UX-R7-003: ${appName} ${controlSelector} must have visible outline (${JSON.stringify(info)})`);
      assert(info.outlineWidth >= 2, `UX-R7-003: ${appName} ${controlSelector} must have outlineWidth >= 2px (${JSON.stringify(info)})`);
      assert.equal(info.outlineColor, expectedColor, `UX-R7-003: ${appName} ${controlSelector} must use ${expectedColor} focus outline (${JSON.stringify(info)})`);
    }
    console.log('UX-R7-003 Foundry & Dimension color-scheme & input/select :focus-visible check passed');

    // PR #73 R14/R15: Dimension prefers-reduced-motion: reduce, canvas SHA-256, UX/a11y, corrupted autosave, and Foundry empty-input guard
    const crypto = require('node:crypto');
    const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
    let rmCtx;
    try {
      rmCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
      const rmPage = await rmCtx.newPage();
      const rmDiag = { pageErrors: [], consoleErrors: [], httpErrors: [], requestFailures: [] };
      attachStrictListeners(rmPage, rmDiag);
      await rmPage.goto(base + '/dimension/index.html', { waitUntil: 'networkidle' });
      assert.equal(await rmPage.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
      assert.equal(await rmPage.locator('#play').textContent(), 'Play', 'R15: Dimension #play must start paused ("Play")');
      assert.equal(await rmPage.locator('#play').getAttribute('aria-pressed'), null, 'R31: label-swapping #play must not carry aria-pressed');
      const rafWait = (n) => rmPage.evaluate(cnt => new Promise(res => {
        let i = 0; const step = () => { if (++i >= cnt) res(); else requestAnimationFrame(step); }; requestAnimationFrame(step);
      }), n);
      await rafWait(3);
      const hashInit = sha256(await rmPage.locator('#view').screenshot());
      await rafWait(6);
      assert.equal(await rmPage.locator('#timeline').inputValue(), '0', 'R15: #timeline must remain at 0');
      assert.equal(await rmPage.locator('#position').textContent(), '0.00 s', 'R15: #position must remain at 0.00 s');
      const hashAfterWait = sha256(await rmPage.locator('#view').screenshot());
      assert.equal(hashAfterWait, hashInit, 'R15: canvas PNG hash must stay identical over 6 rAFs under prefers-reduced-motion: reduce');

      // Clicking #play must keep paused + no aria-pressed + status notice + identical canvas
      await rmPage.locator('#play').click();
      await rafWait(4);
      assert.equal(await rmPage.locator('#play').textContent(), 'Play', 'R15: clicking #play under reducedMotion must keep Play');
      assert.equal(await rmPage.locator('#play').getAttribute('aria-pressed'), null, 'R31: clicking #play under reducedMotion must keep aria-pressed absent');
      assert.match(await rmPage.locator('#status').textContent(), /prefers-reduced-motion/i, 'R15: clicking #play must display reduced-motion notice');
      assert.equal(sha256(await rmPage.locator('#view').screenshot()), hashInit, 'R15: canvas must remain frozen after clicking #play');

      // Scrubbing #timeline to 500 genuinely changes WebGL canvas screenshot hash
      await rmPage.locator('#timeline').fill('500');
      await rmPage.locator('#timeline').dispatchEvent('input');
      await rafWait(3);
      assert.equal(await rmPage.locator('#timeline').inputValue(), '500');
      assert.ok(parseFloat(await rmPage.locator('#position').textContent()) > 2.5);
      const hashScrub500 = sha256(await rmPage.locator('#view').screenshot());
      assert.notEqual(hashScrub500, hashInit, 'R15: manual #timeline scrub to 500 must update WebGL canvas render under reducedMotion');

      // Clicking .key-dot at tick 1000 updates canvas & timeline
      await rmPage.locator('.key-dot[aria-label$="key 1000"]').first().click();
      await rafWait(3);
      assert.equal(await rmPage.locator('#timeline').inputValue(), '1000');
      const hashDot1000 = sha256(await rmPage.locator('#view').screenshot());
      assert.notEqual(hashDot1000, hashInit, 'R15: clicking .key-dot 1000 must update WebGL canvas render under reducedMotion');

      // No-op field() edit keeps #undo disabled (skip empty pushHistory)
      assert.equal(await rmPage.locator('#undo').isDisabled(), true, 'R15: #undo starts disabled');
      const scaleInput = rmPage.locator('#inspector input[aria-label="Scale"], #inspector input[aria-label="Scale X"]').first();
      const origScaleVal = await scaleInput.inputValue();
      await scaleInput.fill(origScaleVal);
      await scaleInput.dispatchEvent('change');
      assert.equal(await rmPage.locator('#undo').isDisabled(), true, 'R15: no-op field() edit must keep #undo disabled');

      // Dimension remove '×' button target size >= 24x24 CSS px
      const rmBtnBox = await rmPage.locator('.object button[aria-label^="Remove "]').first().boundingBox();
      assert.ok(rmBtnBox && rmBtnBox.width >= 24 && rmBtnBox.height >= 24, `R15: remove button must be >= 24x24 px (${JSON.stringify(rmBtnBox)})`);

      // R16: material range sliders show real initial values & measure >= 24px height
      const metalSlider = rmPage.locator('#inspector input[aria-label="Metalness"]');
      const roughSlider = rmPage.locator('#inspector input[aria-label="Roughness"]');
      const metalBox = await metalSlider.boundingBox();
      assert.ok(metalBox && metalBox.height >= 24, `R16: Metalness range slider must be >= 24px tall (${JSON.stringify(metalBox)})`);
      assert.ok(Number(await roughSlider.inputValue()) >= 0.08, 'R16: Roughness slider must reflect >= 0.08 initial value');

      // R16/R17: export buttons must exist and have vertical gap
      const eb1 = await rmPage.locator('#export-launch').boundingBox();
      const eb2 = await rmPage.locator('#export-esm').boundingBox();
      assert.ok(eb1 && eb2, 'R17: #export-launch and #export-esm bounding boxes must exist');
      assert.ok(eb2.y >= eb1.y + eb1.height + 6 || eb1.y >= eb2.y + eb2.height + 6, `R16: export buttons must have vertical gap (${JSON.stringify({ eb1, eb2 })})`);

      // R17/R18: live range slider input previews without pushing undo; returning to original commits 0 undo steps;
      // dragging to a new value commits 1 undo restoring pre-drag; uncommitted input + undo + redo never leaks preview
      const initMetal = await metalSlider.inputValue();
      await metalSlider.evaluate(el => { el.value = '0.75'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      assert.equal(await rmPage.locator('#undo').isDisabled(), true, 'R17: live slider input preview must not push undo before change');
      await metalSlider.evaluate((el, orig) => {
        el.value = orig;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, initMetal);
      assert.equal(await rmPage.locator('#undo').isDisabled(), true, 'R17: dragging slider back to original value must commit 0 undo steps');
      // Drag to 0.75 and commit
      await metalSlider.evaluate(el => {
        el.value = '0.75';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      assert.equal(await rmPage.locator('#undo').isDisabled(), false, 'R18: committed slider drag must push 1 undo step');
      // Uncommitted preview to 0.33 followed by #undo then #redo must restore committed 0.75 (NOT 0.33)
      await metalSlider.evaluate(el => { el.value = '0.33'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await rmPage.locator('#undo').click();
      await rafWait(2);
      assert.equal(Number(await rmPage.locator('#inspector input[aria-label="Metalness"]').inputValue()), Number(initMetal), 'R18: undo after uncommitted slider preview must restore pre-drag value');
      await rmPage.locator('#redo').click();
      await rafWait(2);
      assert.equal(Number(await rmPage.locator('#inspector input[aria-label="Metalness"]').inputValue()), 0.75, 'R18: redo after uncommitted slider preview must restore committed 0.75 (not 0.33)');
      await rmPage.locator('#undo').click();
      await rafWait(2);
      assert.equal(await rmPage.locator('#undo').isDisabled(), true, 'R18: undoing single committed drag must empty undo stack');

      // R19: uncommitted slider preview reverted when clicking #add (never persisted into undoStack/redoStack)
      const preAddMetal = Number(await rmPage.locator('#inspector input[aria-label="Metalness"]').inputValue());
      await rmPage.locator('#inspector input[aria-label="Metalness"]').evaluate(el => { el.value = '0.91'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await rmPage.locator('#add').click();
      await rafWait(2);
      await rmPage.locator('#undo').click();
      await rafWait(2);
      assert.equal(Number(await rmPage.locator('#inspector input[aria-label="Metalness"]').inputValue()), preAddMetal, 'R19: uncommitted slider preview must revert before #add pushHistory');

      // R16: empty #duration restores value; no-op #duration/#mode/easing keep #undo disabled
      const origDur = await rmPage.locator('#duration').inputValue();
      await rmPage.locator('#duration').fill('');
      await rmPage.locator('#duration').dispatchEvent('change');
      assert.equal(await rmPage.locator('#duration').inputValue(), origDur, 'R16: empty #duration must restore value');
      await rmPage.locator('#duration').dispatchEvent('change');
      await rmPage.locator('#mode').dispatchEvent('change');
      await rmPage.locator('#inspector select').first().dispatchEvent('change');
      assert.equal(await rmPage.locator('#undo').isDisabled(), true, 'R16: no-op #duration/#mode/easing must keep #undo disabled');

      // Switching #mode to 'scroll' then clicking #undo hides #story-preview
      await rmPage.locator('#mode').selectOption('scroll');
      await rafWait(2);
      assert.equal(await rmPage.locator('#story-preview').evaluate(el => el.classList.contains('hidden')), false);
      await rmPage.locator('#undo').click();
      await rafWait(2);
      assert.equal(await rmPage.locator('#story-preview').evaluate(el => el.classList.contains('hidden')), true, 'R15: #story-preview must hide after undoing scroll mode');

      // R16: deleting an object keeps focus on remaining object button (or #add), never document.body
      await rmPage.locator('.object button[aria-label^="Remove "]').first().click();
      await rafWait(2);
      const activeTag = await rmPage.evaluate(() => document.activeElement && document.activeElement.tagName);
      assert.equal(activeTag, 'BUTTON', `R16: focus after deleting object must land on a BUTTON, got ${activeTag}`);

      assertCleanPageDiagnostics(rmDiag);
    } finally {
      if (rmCtx) await rmCtx.close();
    }

    // Corrupted autosave drafts (including bad camera.yaw and bad story.chapters) display recovery status in Dimension
    for (const badDraft of ['{broken-json', 'null', '{"objects":"oops"}', '{"objects":[],"camera":{"yaw":"bad"}}', '{"objects":[],"story":{"chapters":[1]}}']) {
      let recCtx;
      try {
        recCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const recPage = await recCtx.newPage();
        const recDiag = { pageErrors: [], consoleErrors: [], httpErrors: [], requestFailures: [] };
        attachStrictListeners(recPage, recDiag);
        await recPage.addInitScript((val) => {
          try { localStorage.setItem('zephyr.dimension.autosave.v1', val); } catch {}
        }, badDraft);
        await recPage.goto(base + '/dimension/index.html', { waitUntil: 'networkidle' });
        assert.match(await recPage.locator('#status').textContent(), /recovered.*autosave/i, `R17: Dimension must recover from draft ${badDraft}`);
        assertCleanPageDiagnostics(recDiag);
      } finally {
        if (recCtx) await recCtx.close();
      }
    }

    // R17/R18/R19: exported Launch Site layout checks for 6- & 12-chapter long descriptions at 1280x720 and 390x844
    const DimCoreMod = require('../dimension/core.js');
    const DimExpMod = require('../dimension/export.js');
    const longDesc = 'Detailed spatial engineering telemetry and parametric manufacturing verification showcase. '.repeat(3).slice(0, 298);
    for (const chCount of [6, 12]) {
      const storyScene = DimCoreMod.loadProductLaunch();
      storyScene.name = 'Extended Flagship Telemetry Hardware Enclosure Showcase';
      storyScene.description = 'Offline-first parametric WebGL2 launch experience with verified chapter alignment across desktop and mobile.';
      storyScene.story.chapters = Array.from({ length: chCount }, (_, idx) => ({
        id: `ch-${idx + 1}`,
        progress: chCount === 1 ? 0 : idx / (chCount - 1),
        title: `Chapter ${idx + 1} Long Title`,
        description: longDesc,
        camera: { yaw: (idx * 0.4) % 3, pitch: 0.2, distance: 8, fov: 45, target: [0, 0, 0] },
        overlayAlign: 'left',
        easing: 'smooth'
      }));
      const launchHtmlR18 = DimExpMod.exportLaunchSite(storyScene);
      for (const vp of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
        const lCtx = await browser.newContext({ viewport: vp, reducedMotion: 'reduce' });
        try {
          const lPage = await lCtx.newPage();
          attachR40Listeners(lPage, 'lPage');
          await lPage.setContent(launchHtmlR18, { waitUntil: 'load' });
          await lPage.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
          const layout = await lPage.evaluate(() => {
            const hdr = document.querySelector('header.site-header').getBoundingClientRect();
            const cnv = document.querySelector('canvas').getBoundingClientRect();
            const hero = document.querySelector('.hero-banner').getBoundingClientRect();
            const cards = Array.from(document.querySelectorAll('.story-card')).map(el => el.getBoundingClientRect());
            const specsTop = document.getElementById('specs').getBoundingClientRect().top;
            const nav = document.querySelector('.stage-nav');
            const navRect = nav.getBoundingClientRect();
            const firstBtn = nav.querySelector('.stage-btn').getBoundingClientRect();
            let cardOverlap = false;
            for (let i = 1; i < cards.length; i++) {
              if (cards[i].top < cards[i - 1].bottom - 1) cardOverlap = true;
            }
            return {
              hdrBottom: hdr.bottom, cnvTop: cnv.top,
              heroBottom: hero.bottom, card1Top: cards[0].top, card1Bottom: cards[0].bottom,
              navTop: navRect.top,
              lastCardBottom: cards[cards.length - 1].bottom,
              specsTop,
              cardOverlap,
              scrollLeft: nav.scrollLeft,
              firstBtnVisible: firstBtn.left >= navRect.left - 1 && firstBtn.left >= -1
            };
          });
          assert.ok(layout.cnvTop >= layout.hdrBottom - 1, `R18 (${chCount}ch ${vp.width}x${vp.height}): canvas must start below header`);
          assert.ok(layout.card1Top >= layout.heroBottom - 1, `R18 (${chCount}ch ${vp.width}x${vp.height}): first story card must clear hero banner`);
          assert.ok(layout.card1Bottom <= layout.navTop + 1, `R19 (${chCount}ch ${vp.width}x${vp.height}): first story card must clear stage-nav (${JSON.stringify(layout)})`);
          assert.equal(layout.cardOverlap, false, `R18 (${chCount}ch ${vp.width}x${vp.height}): adjacent cards must not overlap`);
          assert.ok(layout.lastCardBottom <= layout.specsTop + 1, `R18 (${chCount}ch ${vp.width}x${vp.height}): last card must clear #specs`);
          assert.equal(layout.scrollLeft, 0, `R17 (${vp.width}x${vp.height}): stage-nav must open at scrollLeft 0`);
          assert.equal(layout.firstBtnVisible, true, `R17 (${vp.width}x${vp.height}): first stage button must not left-clip`);
          // Test jumpToStage across ALL chapters (6 & 12) incl. auto-scroll of .stage-nav on 390x844
          for (let idx = 0; idx < chCount; idx++) {
            await lPage.evaluate((i) => { if (typeof window.jumpToStage === 'function') window.jumpToStage(i); }, idx);
            await lPage.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const actState = await lPage.evaluate((i) => {
              const btn = document.querySelector(`[data-stage-idx="${i}"]`);
              const nav = document.querySelector('.stage-nav');
              const bRect = btn.getBoundingClientRect();
              const nRect = nav.getBoundingClientRect();
              const card = document.querySelectorAll('.story-card')[i].getBoundingClientRect();
              const cardEl = document.querySelectorAll('[data-story-chapter]')[i];
              const hdr = document.querySelector('header.site-header').getBoundingClientRect();
              return {
                hasActive: btn.classList.contains('active'),
                ariaCur: btn.getAttribute('aria-current'),
                cardAriaCur: cardEl.getAttribute('aria-current'),
                btnVisible: bRect.left >= nRect.left - 2 && bRect.right <= nRect.right + 2,
                cardTop: card.top, cardBottom: card.bottom, hdrBottom: hdr.bottom, navTop: nRect.top
              };
            }, idx);
            assert.equal(actState.hasActive, true, `R19 jumpToStage(${idx}): active class missing`);
            assert.equal(actState.ariaCur, 'step', `R19 jumpToStage(${idx}): stage-btn aria-current="step" missing`);
            assert.equal(actState.cardAriaCur, 'step', `R19 jumpToStage(${idx}): story-card aria-current="step" out of sync`);
            assert.equal(actState.btnVisible, true, `R19 jumpToStage(${idx} ${vp.width}x${vp.height}): active button must auto-scroll into view inside .stage-nav`);
            assert.ok(actState.cardTop >= actState.hdrBottom - 1, `R19 jumpToStage(${idx} ${vp.width}x${vp.height}): card clipped by header (${JSON.stringify(actState)})`);
            assert.ok(actState.cardBottom <= actState.navTop + 1, `R19 jumpToStage(${idx} ${vp.width}x${vp.height}): card clipped by stage-nav (${JSON.stringify(actState)})`);
          }
        } finally {
          await lCtx.close();
        }
      }
    }

    // R19: non-uniform progress [0, 0.85, 0.9, 1.0] active sync parity & unbroken 296-char wrap on 390x844
    const nonUni = DimCoreMod.loadProductLaunch();
    nonUni.story.chapters = [0, 0.85, 0.9, 1.0].map((prog, idx) => ({
      id: `nu-${idx + 1}`, progress: prog, title: `Beat ${idx + 1}`,
      description: 'A'.repeat(296),
      camera: { yaw: idx * 0.4, pitch: 0.2, distance: 8, fov: 45, target: [0, 0, 0] },
      overlayAlign: 'left', easing: 'smooth'
    }));
    const nuCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    try {
      const nuPage = await nuCtx.newPage();
      attachR40Listeners(nuPage, 'nuPage');
      await nuPage.setContent(DimExpMod.exportLaunchSite(nonUni), { waitUntil: 'load' });
      const sw = await nuPage.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(sw <= 390, `R19: unbroken 296-char description must not overflow 390px viewport (got scrollWidth=${sw})`);
      await nuPage.evaluate(() => window.jumpToStage(1));
      await nuPage.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const sync = await nuPage.evaluate(() => ({
        btn: document.querySelector('[data-stage-idx="1"]').getAttribute('aria-current'),
        card: document.querySelectorAll('[data-story-chapter]')[1].getAttribute('aria-current')
      }));
      assert.deepEqual(sync, { btn: 'step', card: 'step' }, 'R19: non-uniform chapters must keep btn and card aria-current in sync');
    } finally {
      await nuCtx.close();
    }

    // R20: #import rejects invalid/XSS story without overwriting active scene, plus unbroken 296-char hero/spec wrap on 390x844
    const impCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const impPage = await impCtx.newPage();
      attachR40Listeners(impPage, 'impPage');
      await impPage.goto(base + '/dimension/index.html', { waitUntil: 'networkidle' });
      const badJson = JSON.stringify({ ...DimCoreMod.defaults(), mode: 'scroll', story: { chapters: [{ id: 'a', progress: 0, title: '<script>alert(1)</script>', camera: { yaw: 0, pitch: 0, distance: 8 } }, { id: 'b', progress: 1, title: 'Ok', camera: { yaw: 1, pitch: 0, distance: 8 } }] } });
      await impPage.locator('#import').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(badJson, 'utf8') });
      await impPage.waitForTimeout(100);
      assert.match(await impPage.locator('#status').textContent(), /prohibited HTML markup/i, 'R20: #import must reject XSS story cleanly');
      assert.equal(await impPage.locator('#mode').inputValue(), 'time', 'R20: rejected #import must leave active scene untouched');
    } finally {
      await impCtx.close();
    }
    const wrapScene = DimCoreMod.loadProductLaunch();
    wrapScene.name = 'H'.repeat(80);
    wrapScene.description = 'D'.repeat(200);
    wrapScene.specs = [{ label: 'L'.repeat(40), value: 'V'.repeat(120) }];
    const wrapCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    try {
      const wPage = await wrapCtx.newPage();
      attachR40Listeners(wPage, 'wPage');
      await wPage.setContent(DimExpMod.exportLaunchSite(wrapScene), { waitUntil: 'load' });
      const wMetrics = await wPage.evaluate(() => {
        const els = ['.hero-banner', '.hero-banner h1', '.hero-banner p', ...Array.from(document.querySelectorAll('.spec-card')).map((_, i) => `.spec-card:nth-of-type(${i + 1})`)];
        const bad = [];
        for (const sel of els) {
          const el = document.querySelector(sel);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (el.scrollWidth > el.clientWidth + 1 || r.right > 390.5) bad.push({ sel, sw: el.scrollWidth, cw: el.clientWidth, right: r.right });
        }
        return { docSw: document.documentElement.scrollWidth, bad };
      });
      assert.ok(wMetrics.docSw <= 390, `R20: unbroken hero/spec text must not overflow 390px viewport (got scrollWidth=${wMetrics.docSw})`);
      assert.deepEqual(wMetrics.bad, [], `R21: element-level overflow on 390x844: ${JSON.stringify(wMetrics.bad)}`);
    } finally {
      await wrapCtx.close();
    }

    // R21: 375x667 short mobile Launch Site clearance + non-uniform [0,0.85,0.9,1.0] no-preference jumpToStage->onScroll sync
    const seScene = DimCoreMod.loadProductLaunch();
    seScene.name = 'Extended Flagship Telemetry Hardware Enclosure Showcase';
    seScene.description = 'Offline-first parametric WebGL2 launch experience with verified chapter alignment across desktop and mobile.';
    seScene.story.chapters[0].description = longDesc;
    const seCtx = await browser.newContext({ viewport: { width: 375, height: 667 }, reducedMotion: 'reduce' });
    try {
      const sePage = await seCtx.newPage();
      attachR40Listeners(sePage, 'sePage');
      await sePage.setContent(DimExpMod.exportLaunchSite(seScene), { waitUntil: 'load' });
      await sePage.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const se = await sePage.evaluate(() => {
        const hero = document.querySelector('.hero-banner').getBoundingClientRect();
        const card = document.querySelectorAll('.story-card')[0].getBoundingClientRect();
        const nav = document.querySelector('.stage-nav').getBoundingClientRect();
        return { sw: document.documentElement.scrollWidth, heroBottom: hero.bottom, cardTop: card.top, cardBottom: card.bottom, navTop: nav.top };
      });
      assert.ok(se.sw <= 375, `R21 375x667: scrollWidth=${se.sw}`);
      assert.ok(se.cardTop >= se.heroBottom - 1, `R21 375x667: card1 must clear hero (${JSON.stringify(se)})`);
      assert.ok(se.cardBottom <= se.navTop + 1, `R21 375x667: card1 must clear stage-nav (${JSON.stringify(se)})`);
    } finally {
      await seCtx.close();
    }
    const nuNpCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' });
    try {
      const npPage = await nuNpCtx.newPage();
      attachR40Listeners(npPage, 'npPage');
      await npPage.setContent(DimExpMod.exportLaunchSite(nonUni), { waitUntil: 'load' });
      await npPage.evaluate(() => window.jumpToStage(1));
      await npPage.waitForFunction(() => {
        const secs = document.querySelectorAll('.story-chapter-section');
        const hdr = document.querySelector('header.site-header');
        const hdrH = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 60;
        const r = secs[1].getBoundingClientRect();
        return r.top <= hdrH + 40 && r.bottom > hdrH + 40;
      }, { timeout: 5000 });
      await npPage.evaluate(() => window.dispatchEvent(new Event('scroll')));
      await npPage.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const npSync = await npPage.evaluate(() => ({
        btn: document.querySelector('[data-stage-idx="1"]').getAttribute('aria-current'),
        card: document.querySelectorAll('[data-story-chapter]')[1].getAttribute('aria-current')
      }));
      assert.deepEqual(npSync, { btn: 'step', card: 'step' }, 'R21: no-preference non-uniform jumpToStage->onScroll must stay on chapter 1');
    } finally {
      await nuNpCtx.close();
    }
    // R21/R22: #import rejects invalid schema/bg/dur/shape/dup-id (race-free wait) & #story-title-input Enter restores persisted title with honest status
    const r21ImpCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const ip = await r21ImpCtx.newPage();
      attachR40Listeners(ip, 'ip');
      await ip.goto(base + '/dimension/index.html', { waitUntil: 'networkidle' });
      const baseObj = DimCoreMod.defaults().objects[0];
      for (const [lbl, patch] of [
        ['bad schema', { schema: 2 }],
        ['bad bg', { background: 'red' }],
        ['bad dur', { duration: 999 }],
        ['bad shape', { objects: [{ ...baseObj, shape: 'teapot' }] }],
        ['dup id', { objects: [{ ...baseObj, id: 'dup' }, { ...baseObj, id: 'dup' }] }]
      ]) {
        await ip.evaluate(() => { document.getElementById('status').textContent = ''; });
        const json = JSON.stringify({ ...DimCoreMod.defaults(), ...patch });
        await ip.locator('#import').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(json, 'utf8') });
        await ip.waitForFunction(() => /Invalid|Duplicate/i.test(document.getElementById('status')?.textContent || ''), { timeout: 5000 });
        assert.match(await ip.locator('#status').textContent(), /Invalid|Duplicate/i, `R21/R22 #import ${lbl}`);
      }
      await ip.locator('#mode').selectOption('scroll');
      const origTitle = await ip.locator('#story-title-input').inputValue();
      await ip.locator('#story-title-input').fill('');
      await ip.locator('#story-title-input').dispatchEvent('input');
      assert.equal(await ip.locator('#story-title-input').getAttribute('aria-invalid'), 'true');
      await ip.locator('#story-title-input').press('Enter');
      assert.equal(await ip.locator('#story-title-input').inputValue(), origTitle, 'R21/R22: Enter on blank title must restore persisted value');
      assert.match(await ip.locator('#status').textContent(), /restored/i, 'R22: Enter on blank title must report restored status');
    } finally {
      await r21ImpCtx.close();
    }
    // R22: 320x568 extreme mobile clearance + LaunchSite #specs hides .stage-nav + zero CSP errors under hash-pinned style-src
    const tinyCtx = await browser.newContext({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });
    try {
      const tp = await tinyCtx.newPage();
      attachR40Listeners(tp, 'tiny-csp-page');
      const cspErrs = [];
      tp.on('console', m => {
        if (m.type() === 'error') {
          if (/content security policy|csp/i.test(m.text())) cspErrs.push(m.text());
          else __r40PageErrors.push('tp console: ' + m.text());
        }
      });
      tp.on('pageerror', e => cspErrs.push(e.message));
      tp.on('requestfailed', r => __r40PageErrors.push('tp reqfail: ' + r.url()));
      await tp.setContent(DimExpMod.exportLaunchSite(seScene), { waitUntil: 'load' });
      await tp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const tm = await tp.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        heroB: document.querySelector('.hero-banner').getBoundingClientRect().bottom,
        cardT: document.querySelectorAll('.story-card')[0].getBoundingClientRect().top
      }));
      assert.ok(tm.sw <= 320, `R22 320x568: scrollWidth=${tm.sw}`);
      assert.ok(tm.cardT >= tm.heroB - 1, `R22 320x568: card1 clears hero (${JSON.stringify(tm)})`);
      await tp.evaluate(() => { document.getElementById('specs').scrollIntoView(); window.dispatchEvent(new Event('scroll')); });
      await tp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      assert.equal(await tp.locator('.stage-nav').getAttribute('aria-hidden'), 'true', 'R22: .stage-nav must hide when #specs enters viewport');
      assert.deepEqual(cspErrs, [], `R22: zero CSP/page errors under hash-pinned style-src: ${JSON.stringify(cspErrs)}`);
    } finally {
      await tinyCtx.close();
    }
    // R23: 160-char unbroken footnote wrapping (all 3 exporters), desktop .skip-link:focus inside 61px header, stress-unbroken-12ch card0/nav clearance, and aria-hidden-focus blur+inert on #specs
    const r23Ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    try {
      const longFoot = 'X'.repeat(160);
      for (const [label, html] of [
        ['exportHTML', DimExpMod.exportHTML(seScene, { footnote: longFoot })],
        ['exportESMHTML', DimExpMod.exportESMHTML(seScene, { footnote: longFoot })],
        ['exportLaunchSite', DimExpMod.exportLaunchSite(seScene, { footnote: longFoot })]
      ]) {
        const rp = await r23Ctx.newPage();
        attachR40Listeners(rp, 'rp');
        try {
          await rp.setContent(html, { waitUntil: 'load' });
          const sw = await rp.evaluate(() => document.documentElement.scrollWidth);
          assert.ok(sw <= 1280, `R23 ${label}: 160-char unbroken footnote must not overflow 1280px (got ${sw})`);
        } finally {
          await rp.close();
        }
      }
      const lp = await r23Ctx.newPage();
      attachR40Listeners(lp, 'lp');
      try {
        await lp.setContent(DimExpMod.exportLaunchSite(seScene), { waitUntil: 'load' });
        await lp.locator('.skip-link').focus();
        const sk = await lp.evaluate(() => {
          const hdr = document.querySelector('header.site-header').getBoundingClientRect();
          const link = document.querySelector('.skip-link').getBoundingClientRect();
          return { hdrB: hdr.bottom, linkB: link.bottom + 5 };
        });
        assert.ok(sk.linkB <= sk.hdrB + 1, `R23: .skip-link:focus outer outline (${sk.linkB}) must fit inside header (${sk.hdrB})`);
        await lp.locator('[data-stage-idx="0"]').focus();
        await lp.evaluate(() => { document.getElementById('specs').scrollIntoView(); window.dispatchEvent(new Event('scroll')); });
        await lp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const navFocus = await lp.evaluate(() => ({
          hidden: document.querySelector('.stage-nav').getAttribute('aria-hidden'),
          inert: document.querySelector('.stage-nav').inert,
          containsActive: document.querySelector('.stage-nav').contains(document.activeElement)
        }));
        assert.deepEqual(navFocus, { hidden: 'true', inert: true, containsActive: false }, 'R23: hiding .stage-nav must blur focused button and set inert');
      } finally {
        await lp.close();
      }
      const sp = await r23Ctx.newPage();
      attachR40Listeners(sp, 'sp');
      try {
        const stress12 = DimCoreMod.loadProductLaunch();
        stress12.name = 'A'.repeat(120);
        stress12.description = 'B'.repeat(240);
        stress12.story.chapters[0].description = 'C'.repeat(240);
        await sp.setContent(DimExpMod.exportLaunchSite(stress12), { waitUntil: 'load' });
        await sp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const stClear = await sp.evaluate(() => ({
          cardB: document.querySelectorAll('.story-card')[0].getBoundingClientRect().bottom,
          navT: document.querySelector('.stage-nav').getBoundingClientRect().top
        }));
        assert.ok(stClear.cardB <= stClear.navT + 1, `R23 stress-unbroken-12ch: card0 must clear stage-nav (${JSON.stringify(stClear)})`);
      } finally {
        await sp.close();
      }
    } finally {
      await r23Ctx.close();
    }

    // R18/R19: exportHTML & exportESMHTML 8-chapter long-description at 1280x720 and 390x844
    const eightScene = {
      ...DimCoreMod.defaults(),
      mode: 'scroll',
      story: {
        focalRadius: 2,
        easing: 'smooth',
        chapters: Array.from({ length: 8 }, (_, idx) => ({
          id: `e-${idx + 1}`,
          progress: idx / 7,
          title: `Section ${idx + 1}`,
          description: longDesc,
          camera: { yaw: idx * 0.3, pitch: 0.2, distance: 8, fov: 45, target: [0, 0, 0] }
        }))
      }
    };
    for (const vp of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
      for (const [label, html] of [['exportHTML', DimExpMod.exportHTML(eightScene)], ['exportESMHTML', DimExpMod.exportESMHTML(eightScene)]]) {
        const eCtx = await browser.newContext({ viewport: vp });
        try {
          const ePage = await eCtx.newPage();
          attachR40Listeners(ePage, 'ePage');
          await ePage.setContent(html, { waitUntil: 'load' });
          const check = await ePage.evaluate(() => {
            const cards = Array.from(document.querySelectorAll('.story-card')).map(el => el.getBoundingClientRect());
            const mainBottom = document.getElementById('main').getBoundingClientRect().bottom;
            let overlap = false;
            for (let i = 1; i < cards.length; i++) if (cards[i].top < cards[i - 1].bottom - 1) overlap = true;
            return { overlap, lastBottom: cards[cards.length - 1].bottom, mainBottom };
          });
          assert.equal(check.overlap, false, `R19 ${label} (${vp.width}x${vp.height}): 8-chapter cards must not overlap`);
          assert.ok(check.lastBottom <= check.mainBottom - 30, `R19 ${label} (${vp.width}x${vp.height}): final card must have footnote clearance inside <main> (${JSON.stringify(check)})`);
        } finally {
          await eCtx.close();
        }
      }
    }

    // R17: Reality range sliders meet >= 24px height
    for (const rPath of ['/reality/index.html', '/reality/spatial.html']) {
      await page.goto(base + rPath, { waitUntil: 'networkidle' });
      const rsBox = await page.locator('input[type="range"]').first().boundingBox();
      assert.ok(rsBox && rsBox.height >= 24, `R17: ${rPath} range slider must be >= 24px tall (${JSON.stringify(rsBox)})`);
    }

    // Foundry clearing #dim-wall to '' restores previous valid value instead of coercing to 0 + range slider height >= 24px
    await page.goto(base + '/foundry/index.html', { waitUntil: 'networkidle' });
    const origWall = await page.locator('#dim-wall').inputValue();
    await page.locator('#dim-wall').fill('');
    await page.locator('#dim-wall').dispatchEvent('change');
    assert.equal(await page.locator('#dim-wall').inputValue(), origWall, 'R15: clearing #dim-wall must restore previous valid value');
    const fSliderBox = await page.locator('.assembly-controls input[type="range"]').first().boundingBox();
    assert.ok(fSliderBox && fSliderBox.height >= 24, `R16: Foundry assembly range slider must be >= 24px tall (${JSON.stringify(fSliderBox)})`);
    // R33: Foundry #case SVG has role="img" (UX-R32-005)
    assert.equal(await page.locator('#case').getAttribute('role'), 'img', 'UX-R32-005: Foundry #case SVG must have role="img"');

    // R33: Reality 2D paused/reduced-motion yields 0 idle rAF & 0 clearRect over 550ms (UX-R32-003)
    for (const [label, reduced] of [['paused', false], ['reduced-motion', true]]) {
      const rCtx = await browser.newContext({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
      try {
        const rPage = await rCtx.newPage();
        attachR40Listeners(rPage, 'rPage');
        await rPage.addInitScript(() => {
          window.__rafCount = 0; window.__clearCount = 0;
          const origRaf = window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame = (cb) => { window.__rafCount++; return origRaf(cb); };
          const origClear = CanvasRenderingContext2D.prototype.clearRect;
          CanvasRenderingContext2D.prototype.clearRect = function(...args) {
            if (this.canvas && this.canvas.id === 'view') window.__clearCount++;
            return origClear.apply(this, args);
          };
        });
        await rPage.goto(base + '/reality/index.html', { waitUntil: 'networkidle' });
        if (!reduced) {
          assert.equal(await rPage.locator('#play').textContent(), 'Pause');
          await rPage.locator('#play').click();
        }
        assert.equal(await rPage.locator('#play').textContent(), 'Run');
        await rPage.waitForTimeout(150);
        const before = await rPage.evaluate(() => ({ r: window.__rafCount, c: window.__clearCount }));
        await rPage.waitForTimeout(550);
        const after = await rPage.evaluate(() => ({ r: window.__rafCount, c: window.__clearCount }));
        assert.equal(after.r - before.r, 0, `UX-R32-003 (${label}): Reality 2D must schedule 0 rAFs when idle`);
        assert.equal(after.c - before.c, 0, `UX-R32-003 (${label}): Reality 2D must perform 0 clearRects when idle`);
      } finally {
        await rCtx.close();
      }
    }

    // R35: Foundry idle rAF === 0 over 500ms (UX-R34-007)
    {
      const fIdleCtx = await browser.newContext();
      try {
        const fIdlePage = await fIdleCtx.newPage();
        attachR40Listeners(fIdlePage, 'fIdlePage');
        await fIdlePage.addInitScript(() => {
          window.__fRafCount = 0;
          const orig = window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame = (cb) => { window.__fRafCount++; return orig(cb); };
        });
        await fIdlePage.goto(base + '/foundry/index.html', { waitUntil: 'networkidle' });
        await fIdlePage.waitForTimeout(150);
        const rBefore = await fIdlePage.evaluate(() => window.__fRafCount);
        await fIdlePage.waitForTimeout(500);
        const rAfter = await fIdlePage.evaluate(() => window.__fRafCount);
        assert.equal(rAfter - rBefore, 0, `UX-R34-007: Foundry must schedule 0 idle rAFs over 500ms (got ${rAfter - rBefore})`);
      } finally {
        await fIdleCtx.close();
      }
    }

    // R33/R35: Spatial Lab #add/#reset update #metrics synchronously and singular '1 elastic link' (UX-R32-007, UX-R34-012)
    {
      const spCtx = await browser.newContext();
      try {
        const spPage = await spCtx.newPage();
        attachR40Listeners(spPage, 'spPage');
        await spPage.goto(base + '/reality/spatial.html', { waitUntil: 'networkidle' });
        const initMetrics = await spPage.locator('#metrics').textContent();
        const initCount = Number(initMetrics.match(/(\d+) bodies/)[1]);
        const afterAddImmediate = await spPage.evaluate(() => {
          document.getElementById('add').click();
          return document.getElementById('metrics').textContent;
        });
        assert.match(afterAddImmediate, new RegExp(`\\| ${initCount + 1} bodies \\|`), 'UX-R32-007: #add must update #metrics synchronously');
        const syncResetText = await spPage.evaluate(() => {
          document.getElementById('reset').click();
          return document.getElementById('metrics').textContent;
        });
        assert.match(syncResetText, new RegExp(`^0\\.00 s \\| ${initCount} bodies \\|`), `UX-R32-007: #reset must update #metrics synchronously before rAF (got "${syncResetText}")`);
        await spPage.selectOption('#preset', 'oscillator');
        const springMetrics = await spPage.locator('#metrics').textContent();
        assert.match(springMetrics, /\| 1 elastic link \|/, `UX-R34-012: oscillator preset must display singular "1 elastic link" (got "${springMetrics}")`);
      } finally {
        await spCtx.close();
      }
    }

    // R33/R35: Launch Site destroy() removes EXACT listener refs, deletes window.jumpToStage, and toolbar Arrow keys rove focus (UX-R32-004, UX-R34-008, UX-R34-011, ARB-R34-017)
    {
      const lsCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      try {
        const lsPage = await lsCtx.newPage();
        attachR40Listeners(lsPage, 'lsDestroyPage');
        await lsPage.addInitScript(() => {
          window.__addedListeners = [];
          window.__removedExactCount = 0;
          const origAdd = EventTarget.prototype.addEventListener;
          const origRemove = EventTarget.prototype.removeEventListener;
          EventTarget.prototype.addEventListener = function(type, listener, opts) {
            if (type === 'click' && this instanceof Element && this.hasAttribute('data-stage-idx')) {
              window.__addedListeners.push({ el: this, type, listener });
            }
            return origAdd.call(this, type, listener, opts);
          };
          EventTarget.prototype.removeEventListener = function(type, listener, opts) {
            if (type === 'click' && this instanceof Element && this.hasAttribute('data-stage-idx')) {
              const hit = window.__addedListeners.some(r => r.el === this && r.type === type && r.listener === listener);
              if (hit) window.__removedExactCount++;
            }
            return origRemove.call(this, type, listener, opts);
          };
        });
        const osMod = require('node:os');
        const fsMod = require('node:fs');
        const tmpDir = fsMod.mkdtempSync(path.join(osMod.tmpdir(), 'zephyr-ls-'));
        try {
          const tmpLsPath = path.join(tmpDir, 'launch.html');
          const lsHtml = DimExpMod.exportLaunchSite(DimCoreMod.loadProductLaunch());
          fsMod.writeFileSync(tmpLsPath, lsHtml, 'utf8');
          await lsPage.goto('file://' + tmpLsPath, { waitUntil: 'load' });
          const navFocus = await lsPage.evaluate(() => {
            const btns = document.querySelectorAll('.stage-nav [data-stage-idx]');
            btns[0].focus();
            btns[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
            const afterRight = document.activeElement.getAttribute('data-stage-idx');
            const sections = document.querySelectorAll('.story-chapter-section');
            const hdrH = Math.ceil((document.querySelector('header.site-header') || { getBoundingClientRect: () => ({ height: 60 }) }).getBoundingClientRect().height);
            window.scrollTo({ top: Math.max(0, window.scrollY + sections[2].getBoundingClientRect().top - hdrH + 60), behavior: 'instant' });
            window.dispatchEvent(new Event('scroll'));
            const rovingTabAfterScroll = Array.from(btns).map(b => b.tabIndex);
            const activeAriaAfterScroll = Array.from(btns).findIndex(b => b.getAttribute('aria-current') === 'step');
            btns[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
            const afterLeft = document.activeElement.getAttribute('data-stage-idx');
            const gapPx = parseFloat(getComputedStyle(btns[0]).columnGap || getComputedStyle(btns[0]).gap) || 0;
            return { afterRight, afterLeft, rovingTabAfterScroll, activeAriaAfterScroll, gapPx };
          });
          assert.equal(navFocus.afterRight, '1', 'UX-R34-008: ArrowRight in .stage-nav must move focus to button 1');
          assert.equal(navFocus.activeAriaAfterScroll, 2, 'R37-UX-08: scroll must advance aria-current="step" to distinct stage 2');
          assert.deepEqual(navFocus.rovingTabAfterScroll, [-1, 0, -1, -1], 'ARB-R35-009/R37-UX-08: roving tabIndex must remain on focused button 1');
          assert.equal(navFocus.afterLeft, '0', 'UX-R34-008: ArrowLeft in .stage-nav must move focus back to button 0');
          assert.ok(navFocus.gapPx >= 3, `UX-R35-001: .stage-btn gap must be >= 3px (got ${navFocus.gapPx})`);
          const destroyCheck = await lsPage.evaluate(() => {
            let calls = 0;
            const origScrollTo = window.scrollTo;
            window.scrollTo = () => { calls++; };
            const savedJump = window.jumpToStage;
            window.__dimensionPlayer.destroy();
            const jumpDeleted = window.jumpToStage === undefined;
            calls = 0;
            savedJump(2);
            const afterJump = calls;
            document.querySelector('[data-stage-idx="1"]').click();
            const afterClick = calls;
            window.scrollTo = origScrollTo;
            return { afterJump, afterClick, jumpDeleted, removedExact: window.__removedExactCount, addedCount: window.__addedListeners.length };
          });
          assert.equal(destroyCheck.addedCount, 4, 'ARB-R34-017: expected 4 captured stage-btn click listeners');
          assert.equal(destroyCheck.removedExact, 4, `ARB-R34-017: destroy() must remove exact listener refs for all 4 buttons (got ${destroyCheck.removedExact})`);
          assert.equal(destroyCheck.jumpDeleted, true, 'UX-R34-011: destroy() must delete window.jumpToStage');
          assert.equal(destroyCheck.afterJump, 0, 'UX-R32-004: saved jumpToStage() must be a no-op after destroy()');
          assert.equal(destroyCheck.afterClick, 0, 'UX-R32-004: stage button listeners must be removed on destroy()');
        } finally {
          fsMod.rmSync(tmpDir, { recursive: true, force: true });
        }
      } finally {
        await lsCtx.close();
      }
    }

    // R35/R36/R37: Launch Site expanded viewport + 240x300 + 280x653/400 + 440x240..1000x100 + 40-char badge + 8-ch 280x653 focus preservation
    {
      const lsHtml = DimExpMod.exportLaunchSite(DimCoreMod.loadProductLaunch());
      const badge40Html = DimExpMod.exportLaunchSite(DimCoreMod.loadProductLaunch(), { badge: 'W'.repeat(40) });
      const ch8Base = DimCoreMod.loadProductLaunch();
      ch8Base.story.chapters = Array.from({ length: 8 }, (_, idx) => ({
        id: `ch${idx + 1}`,
        progress: idx / 7,
        title: `Chapter ${idx + 1}`,
        label: `Chapter ${idx + 1}`,
        badge: `STAGE 0${idx + 1}`,
        description: `Chapter ${idx + 1} summary.`,
        camera: { yaw: 0.4 + idx * 0.3, pitch: -0.25, distance: 10, target: [0, 0, 0], fov: 45 },
        mobileCamera: { yaw: 0.4 + idx * 0.3, pitch: -0.25, distance: 18, target: [0, -2, 0], fov: 45 }
      }));
      const ch8Html = DimExpMod.exportLaunchSite(ch8Base);
      const customScene = {
        schema: 1,
        name: 'A'.repeat(80),
        description: 'B'.repeat(295),
        duration: 6,
        mode: 'scroll',
        background: '#0a0b14',
        objects: [{ id: 'box', shape: 'cube', color: '#5eead4', scale: [2, 1, 1], from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }],
        story: {
          focalRadius: 3.0,
          chapters: [
            { id: 'c1', progress: 0, title: 'Overview of Systems', badge: 'STAGE 01', description: 'Short line.', camera: { yaw: 0.4, pitch: -0.2, distance: 9, target: [0, 0, 0], fov: 45 } },
            { id: 'c2', progress: 1, title: 'Long Chapter Title Test', badge: 'STAGE 02', description: 'C'.repeat(295), camera: { yaw: 1.2, pitch: -0.3, distance: 10, target: [0, 0, 0], fov: 45 } }
          ]
        }
      };
      const customHtml = DimExpMod.exportLaunchSite(customScene);
      const lsCtx = await browser.newContext();
      try {
        for (const [vw, vh] of [[1440, 900], [1024, 1024], [1000, 261], [769, 360], [769, 261], [768, 768], [769, 770], [768, 241], [768, 150], [600, 250], [560, 320], [560, 241], [480, 320], [440, 230], [440, 216], [400, 211], [400, 150], [320, 320], [440, 430], [440, 360], [280, 653], [280, 520], [280, 400], [280, 300], [280, 241], [279, 241], [270, 400], [260, 400], [260, 241], [259, 241], [240, 300], [240, 241], [240, 150], [440, 240], [440, 200], [320, 240], [280, 240], [640, 240], [1000, 150], [1000, 100]]) {
          const lsPage = await lsCtx.newPage();
          attachR40Listeners(lsPage, 'ls-matrix');
          const pageErrs = [];
          const consoleErrs = [];
          const reqFails = [];
          lsPage.on('pageerror', e => pageErrs.push(e.message));
          lsPage.on('console', m => { if (m.type() === 'error') consoleErrs.push(m.text()); });
          lsPage.on('requestfailed', r => reqFails.push(r.url()));
          try {
            await lsPage.setViewportSize({ width: vw, height: vh });
            await lsPage.setContent(lsHtml, { waitUntil: 'load' });
            const m = await lsPage.evaluate(() => {
              const nav = document.querySelector('.stage-nav');
              const cards = Array.from(document.querySelectorAll('.story-card'));
              const h2 = cards[0].querySelector('h2');
              const btn = nav.querySelector('.stage-btn');
              const badge = cards[0].querySelector('.story-badge');
              const range = document.createRange();
              let mwb = 0;
              if (h2 && h2.firstChild && h2.firstChild.nodeType === 3) {
                for (const wm of h2.firstChild.textContent.matchAll(/\S+/g)) {
                  range.setStart(h2.firstChild, wm.index);
                  range.setEnd(h2.firstChild, wm.index + wm[0].length);
                  if (range.getClientRects().length > 1) mwb++;
                }
              }
              const cRect = cards[0].getBoundingClientRect();
              const nRect = nav.getBoundingClientRect();
              const centerDelta = Math.abs((cRect.left + cRect.right) / 2 - window.innerWidth / 2);
              const cardsRect = cards.map((c, ci) => {
                const secs = document.querySelectorAll('.story-chapter-section');
                const hdr = document.querySelector('header.site-header');
                const hdrH = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 60;
                if (secs[ci]) {
                  window.scrollTo({ top: ci === 0 ? 0 : Math.max(0, window.scrollY + secs[ci].getBoundingClientRect().top - hdrH), behavior: 'instant' });
                  window.dispatchEvent(new Event('scroll'));
                }
                return { bot: c.getBoundingClientRect().bottom, navTop: nav.getBoundingClientRect().top, cl: c.clientHeight, sc: c.scrollHeight };
              });
              window.scrollTo({ top: 0, behavior: 'instant' });
              return {
                hOv: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
                hdrNavOv: (() => { const hn = document.querySelector('header nav'); return hn ? Math.max(0, hn.scrollWidth - hn.clientWidth) : 0; })(),
                navOverflow: nav ? Math.max(0, nav.scrollWidth - nav.clientWidth) : 0,
                mwb,
                centerDelta,
                btnFs: btn ? parseFloat(getComputedStyle(btn).fontSize) : 0,
                badgeFs: badge && getComputedStyle(badge).display !== 'none' ? parseFloat(getComputedStyle(badge).fontSize) : 12,
                cardsRect
              };
            });
            assert.equal(pageErrs.length, 0, `R38-UX-05: ${vw}x${vh} pageerrors: ${pageErrs.join('; ')}`);
            assert.equal(consoleErrs.length, 0, `R40 #10: ${vw}x${vh} console errors: ${consoleErrs.join('; ')}`);
            assert.equal(reqFails.length, 0, `R40 #10: ${vw}x${vh} requestfailed: ${reqFails.join('; ')}`);
            assert.equal(m.hOv, 0, `R39-UX-01/UX-05: ${vw}x${vh} horizontal overflow ${m.hOv}`);
            assert.equal(m.hdrNavOv, 0, `R41 #12: ${vw}x${vh} header nav overflow ${m.hdrNavOv}`);
            assert.equal(m.mwb, 0, `R38-UX-05: ${vw}x${vh} h2 mid-word break`);
            assert.ok(m.badgeFs >= 12, `R40 #6: ${vw}x${vh} .story-badge must be >= 12px (got ${m.badgeFs})`);
            for (let ci = 0; ci < m.cardsRect.length; ci++) {
              assert.ok(m.cardsRect[ci].bot <= m.cardsRect[ci].navTop + 1, `R39-UX-05: ${vw}x${vh} ch${ci} overlapped nav (${m.cardsRect[ci].bot} > ${m.cardsRect[ci].navTop})`);
            }
            if ((vw === 280 && vh === 653) || (vw === 240 && vh === 300)) assert.equal(m.navOverflow, 0, `UX-R34-006/R38-UX-04: ${vw}x${vh} .stage-nav must fit without overflow (got ${m.navOverflow})`);
            if (vw === 1024 && vh === 1024) assert.ok(m.centerDelta <= 2, `UX-R35-010: 1024x1024 .story-card must be horizontally centered (delta=${m.centerDelta})`);
            assert.ok(m.btnFs >= 12, `R37-UX-05/R38-UX-04: ${vw}x${vh} .stage-btn must be >= 12px (got ${m.btnFs})`);
            if ((vw === 280 && vh === 653) || (vw === 320 && vh === 320) || (vw === 440 && vh === 360) || (vw === 280 && vh === 400) || (vw === 480 && vh === 320) || (vw === 440 && vh === 240) || (vw === 440 && vh === 230) || (vw === 440 && vh === 216) || (vw === 640 && vh === 240) || (vw === 440 && vh === 200) || (vw === 240 && vh === 300) || (vw === 560 && vh === 320) || (vw === 1000 && vh === 100) || (vw === 240 && vh === 241) || (vw === 259 && vh === 241) || (vw === 260 && vh === 241) || (vw === 279 && vh === 241) || (vw === 400 && vh === 211) || (vw === 560 && vh === 241) || (vw === 600 && vh === 250) || (vw === 768 && vh === 241) || (vw === 769 && vh === 261) || (vw === 1000 && vh === 261)) {
              for (let ci = 0; ci < m.cardsRect.length; ci++) {
                const cc = m.cardsRect[ci];
                assert.ok(cc.cl >= cc.sc - 1, `R42 #14: ${vw}x${vh} ch${ci} clipped (${cc.cl} < ${cc.sc})`);
              }
            }
          } finally {
            await lsPage.close();
          }
        }
        // R39-UX-02: clicking "04 Deploy" under reducedMotion keeps .stage-nav visible & focused AND #specs at navTop+13 hides .stage-nav
        for (const [vw, vh] of [[240, 240], [240, 300], [280, 240], [280, 241], [320, 240], [320, 320], [440, 240], [440, 360], [480, 320], [640, 240], [1280, 720]]) {
          let rmCtx;
          let rmPage;
          const rmErrs = [];
          try {
            rmCtx = await browser.newContext({ reducedMotion: 'reduce' });
            rmPage = await rmCtx.newPage();
            attachR40Listeners(rmPage, 'ls-reduced-motion');
            rmPage.on('pageerror', e => rmErrs.push(e.message));
            rmPage.on('console', m => { if (m.type() === 'error') rmErrs.push('console: ' + m.text()); });
            rmPage.on('requestfailed', r => rmErrs.push('reqfail: ' + r.url()));
            await rmPage.setViewportSize({ width: vw, height: vh });
            await rmPage.setContent(lsHtml, { waitUntil: 'load' });
            const deployRes = await rmPage.evaluate(() => {
              const btns = document.querySelectorAll('.stage-nav .stage-btn');
              btns[3].focus();
              btns[3].click();
              window.dispatchEvent(new Event('scroll'));
              const nav = document.querySelector('.stage-nav');
              const keepInert = Boolean(nav.inert);
              const activeIdx = document.activeElement ? document.activeElement.getAttribute('data-stage-idx') : null;
              let specsHideInert = null;
              const specs = document.getElementById('specs');
              const nr = nav.getBoundingClientRect();
              const sr = specs.getBoundingClientRect();
              window.scrollTo({ top: Math.max(0, window.scrollY + sr.top - (nr.top + 13)), behavior: 'instant' });
              window.dispatchEvent(new Event('scroll'));
              specsHideInert = Boolean(nav.inert);
              return { keepInert, activeIdx, specsHideInert };
            });
            assert.equal(rmErrs.length, 0, `R39-UX-05: rmPage ${vw}x${vh} errors: ${rmErrs.join('; ')}`);
            assert.equal(deployRes.keepInert, false, `R39-UX-02: ${vw}x${vh} clicking Deploy must keep .stage-nav non-inert`);
            assert.equal(deployRes.activeIdx, '3', `R39-UX-02: ${vw}x${vh} focus must remain on Deploy button 3`);
            assert.equal(deployRes.specsHideInert, true, `R39-UX-02: ${vw}x${vh} #specs at navTop+13 must hide .stage-nav`);
          } finally {
            if (rmPage) await rmPage.close();
            if (rmCtx) await rmCtx.close();
          }
        }
        // R37-UX-02 / R43 #12 / R44 #11 / R45 #11 / R46 #12: 40-char unbroken badge causes 0px horizontal overflow (fresh page per viewport)
        for (const [vw, vh] of [[1440, 900], [900, 581], [800, 581], [769, 621], [769, 600], [769, 581], [769, 580], [769, 500], [769, 461], [769, 450], [769, 381], [769, 360], [390, 844], [360, 640], [320, 640], [320, 581], [320, 568], [280, 653], [280, 581], [280, 360], [240, 360], [240, 300], [240, 150], [560, 320], [640, 240], [768, 700]]) {
          const b40Page = await lsCtx.newPage();
          attachR40Listeners(b40Page, `b40-${vw}x${vh}`);
          const bErrs = [];
          const bConErrs = [];
          const bReqFails = [];
          b40Page.on('pageerror', e => bErrs.push(e.message));
          b40Page.on('console', m => { if (m.type() === 'error') bConErrs.push(m.text()); });
          b40Page.on('requestfailed', r => bReqFails.push(r.url()));
          try {
            await b40Page.setViewportSize({ width: vw, height: vh });
            await b40Page.setContent(badge40Html, { waitUntil: 'load' });
            await b40Page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const bInfo = await b40Page.evaluate(() => {
              const hdr = document.querySelector('header.site-header');
              const bdg = document.querySelector('header .badge');
              const lead = document.querySelector('#specs .specs-lead');
              return {
                hOv: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
                hdrPct: hdr ? hdr.getBoundingClientRect().height / window.innerHeight * 100 : 0,
                bdgH: bdg && getComputedStyle(bdg).display !== 'none' ? bdg.getBoundingClientRect().height : 0,
                bdgTitle: bdg ? bdg.getAttribute('title') : '',
                hasLead: Boolean(lead && lead.textContent.trim().length > 0)
              };
            });
            assert.equal(bErrs.length, 0, `R38-UX-05: badge40 ${vw}x${vh} pageerrors: ${bErrs.join('; ')}`);
            assert.equal(bConErrs.length, 0, `R40 #10: badge40 ${vw}x${vh} console errors: ${bConErrs.join('; ')}`);
            assert.equal(bReqFails.length, 0, `R40 #10: badge40 ${vw}x${vh} requestfailed: ${bReqFails.join('; ')}`);
            assert.equal(bInfo.hOv, 0, `R37-UX-02: 40-char badge overflowed at ${vw}x${vh} (${bInfo.hOv}px)`);
            assert.equal(bInfo.hasLead, true, `R42 #14: #specs .specs-lead must be present at ${vw}x${vh}`);
            assert.equal(bInfo.bdgTitle.length, 40, `R42 #14: header .badge title tooltip must preserve full 40-char badge`);
            if (vw === 1440 && vh === 900) assert.ok(bInfo.bdgH <= 28, `R41 #12: 1440x900 badge40 must stay 1 line (got ${bInfo.bdgH}px)`);
            if (vh >= 360 && vh <= 653 && (vw === 769 || vw === 800 || vw === 900 || vw === 320 || vw === 280)) assert.ok(bInfo.hdrPct <= 16, `R43 #12 / R45 #11: ${vw}x${vh} badge40 header must be <= 16% (got ${bInfo.hdrPct.toFixed(1)}%)`);
          } finally {
            await b40Page.close();
          }
        }
        // R37-UX-03 / R39-UX-05: 8-chapter 280x653 keeps focused button in view & nav non-inert across page scroll (sections[7])
        const ch8Page = await lsCtx.newPage();
        attachR40Listeners(ch8Page, 'ch8Page');
        ch8Page.on('pageerror', e => __r40PageErrors.push('ch8Page: ' + e.message));
        ch8Page.on('console', m => { if (m.type() === 'error') __r40PageErrors.push('ch8Page console: ' + m.text()); });
        ch8Page.on('requestfailed', r => __r40PageErrors.push('ch8Page reqfail: ' + r.url()));
        const ch8Errs = [];
        ch8Page.on('pageerror', e => ch8Errs.push(e.message));
        try {
          await ch8Page.setViewportSize({ width: 280, height: 653 });
          await ch8Page.setContent(ch8Html, { waitUntil: 'load' });
          const ch8Focus = await ch8Page.evaluate(() => {
            const nav = document.querySelector('.stage-nav');
            const btns = Array.from(nav.querySelectorAll('.stage-btn'));
            btns[0].focus();
            const beforeSL = nav.scrollLeft;
            const sections = document.querySelectorAll('.story-chapter-section');
            const hdrH = Math.ceil((document.querySelector('header.site-header') || { getBoundingClientRect: () => ({ height: 60 }) }).getBoundingClientRect().height);
            window.scrollTo({ top: Math.max(0, window.scrollY + sections[7].getBoundingClientRect().top - hdrH), behavior: 'instant' });
            window.dispatchEvent(new Event('scroll'));
            const navRect = nav.getBoundingClientRect();
            const btnRect = btns[0].getBoundingClientRect();
            return {
              beforeSL,
              afterSL: nav.scrollLeft,
              navInert: Boolean(nav.inert),
              activeElIdx: document.activeElement ? document.activeElement.getAttribute('data-stage-idx') : null,
              ariaCurrentIdx: btns.findIndex(b => b.getAttribute('aria-current') === 'step'),
              navScrollW: nav.scrollWidth,
              navClientW: nav.clientWidth,
              btnVisible: btnRect.left >= navRect.left - 1 && btnRect.right <= navRect.right + 1
            };
          });
          assert.equal(ch8Errs.length, 0, `R39-UX-05: ch8Page pageerrors: ${ch8Errs.join('; ')}`);
          assert.equal(ch8Focus.navInert, false, 'R38-UX-05: 8-ch 280x653 nav must remain non-inert');
          assert.equal(ch8Focus.activeElIdx, '0', 'R38-UX-05: focused button 0 must keep focus');
          assert.ok(ch8Focus.ariaCurrentIdx >= 7, `R39-UX-05: aria-current must reach 7 (got ${ch8Focus.ariaCurrentIdx})`);
          assert.ok(ch8Focus.navScrollW > ch8Focus.navClientW + 1, `R37-UX-03: 8-ch 280x653 nav must actually overflow horizontally (${ch8Focus.navScrollW} vs ${ch8Focus.navClientW})`);
          assert.equal(ch8Focus.afterSL, ch8Focus.beforeSL, 'R37-UX-03: scroll must not auto-scroll focused button out of view on 8-ch 280x653');
          assert.equal(ch8Focus.btnVisible, true, 'R37-UX-03: focused button 0 must remain visible inside .stage-nav');
        } finally {
          await ch8Page.close();
        }

        const custPage = await lsCtx.newPage();
        attachR40Listeners(custPage, 'custPage');
        custPage.on('pageerror', e => __r40PageErrors.push('custPage: ' + e.message));
        custPage.on('console', m => { if (m.type() === 'error') __r40PageErrors.push('custPage console: ' + m.text()); });
        custPage.on('requestfailed', r => __r40PageErrors.push('custPage reqfail: ' + r.url()));
        const custErrs = [];
        custPage.on('pageerror', e => custErrs.push(e.message));
        try {
          await custPage.setViewportSize({ width: 390, height: 844 });
          await custPage.setContent(customHtml, { waitUntil: 'load' });
          const customCheck = await custPage.evaluate(() => {
            const hero = document.querySelector('.hero-banner').getBoundingClientRect();
            const card = document.querySelector('.story-card').getBoundingClientRect();
            const nav = document.querySelector('.stage-nav').getBoundingClientRect();
            return { heroBottom: hero.bottom, cardBottom: card.bottom, navTop: nav.top, ih: window.innerHeight };
          });
          assert.equal(custErrs.length, 0, `R39-UX-05: custPage pageerrors: ${custErrs.join('; ')}`);
          assert.ok(customCheck.cardBottom <= customCheck.navTop + 1, `UX-R34-004: custom scene card (${customCheck.cardBottom}) must stay above nav (${customCheck.navTop})`);
          assert.ok(customCheck.heroBottom <= customCheck.ih * 0.45, `UX-R34-004: custom scene hero banner must stay bounded (${customCheck.heroBottom} vs ${customCheck.ih})`);
        } finally {
          await custPage.close();
        }
        // R44 #11 / R45 #11 / R46 #12 / R47 #10: flagship narrow 240..280x150..166 single-row header, .brand unclipped, ch0/ch1 unclipped & hdrH<=32
        for (const [vw, vh] of [[240, 150], [240, 160], [240, 166], [250, 150], [250, 160], [250, 166], [260, 160], [260, 161], [260, 166], [266, 150], [266, 160], [266, 166], [267, 160], [268, 160], [269, 160], [270, 150], [270, 160], [270, 161], [270, 166], [280, 150], [280, 160], [280, 161], [280, 166]]) {
          const ep = await lsCtx.newPage();
          attachR40Listeners(ep, `edge-${vw}x${vh}`);
          try {
            await ep.setViewportSize({ width: vw, height: vh });
            await ep.setContent(lsHtml, { waitUntil: 'load' });
            await ep.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const ov = await ep.evaluate(() => {
              const cards = Array.from(document.querySelectorAll('.story-card'));
              const br = document.querySelector('header .brand');
              return {
                hdrH: document.querySelector('header.site-header').getBoundingClientRect().height,
                hOv: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
                brOv: br ? Math.max(0, br.scrollWidth - br.clientWidth) : 0,
                navOv: (() => { const hn = document.querySelector('header nav'); return hn ? Math.max(0, hn.scrollWidth - hn.clientWidth) : 0; })(),
                ch0Clip: cards[0] ? cards[0].scrollHeight > cards[0].clientHeight : false,
                ch1Clip: cards[1] ? cards[1].scrollHeight > cards[1].clientHeight : false
              };
            });
            assert.equal(ov.hOv, 0, `R47 #10: ${vw}x${vh} hOv=${ov.hOv}`);
            assert.equal(ov.brOv, 0, `R47 #10: ${vw}x${vh} .brand truncated (brOv=${ov.brOv})`);
            assert.equal(ov.navOv, 0, `R47 #10: ${vw}x${vh} navOv=${ov.navOv}`);
            assert.ok(ov.hdrH <= 32, `R47 #10: ${vw}x${vh} header must stay single-row <= 32px (got ${ov.hdrH})`);
            assert.equal(ov.ch0Clip, false, `R47 #10: ${vw}x${vh} ch0 must be unclipped`);
            assert.equal(ov.ch1Clip, false, `R47 #10: ${vw}x${vh} ch1 must be unclipped`);
          } finally {
            await ep.close();
          }
        }
        // R47 #10 / R48 #5 / R49 #7: narrow 240..277 x 186..620 navOv=0 & hdrPct<=16%
        for (const [vw, vh] of [[240, 266], [240, 360], [249, 266], [249, 301], [249, 302], [250, 360], [266, 360], [267, 360], [268, 360], [269, 360], [275, 186], [275, 200], [275, 265], [276, 186], [277, 186], [289, 360], [250, 620], [266, 620], [360, 640], [390, 844], [768, 700]]) {
          const ep = await lsCtx.newPage();
          attachR40Listeners(ep, `narrow-${vw}x${vh}`);
          try {
            await ep.setViewportSize({ width: vw, height: vh });
            await ep.setContent(lsHtml, { waitUntil: 'load' });
            await ep.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const ov = await ep.evaluate(() => {
              const hdr = document.querySelector('header.site-header');
              const hn = document.querySelector('header nav');
              return {
                hdrPct: hdr.getBoundingClientRect().height / window.innerHeight * 100,
                hOv: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
                navOv: hn ? Math.max(0, hn.scrollWidth - hn.clientWidth) : 0
              };
            });
            assert.equal(ov.hOv, 0, `R47 #10: ${vw}x${vh} hOv=${ov.hOv}`);
            assert.equal(ov.navOv, 0, `R47 #10: ${vw}x${vh} navOv=${ov.navOv}`);
            assert.ok(ov.hdrPct <= 16.0, `R47 #10: ${vw}x${vh} hdrPct=${ov.hdrPct.toFixed(2)}% > 16%`);
          } finally {
            await ep.close();
          }
        }
        const cp260 = await lsCtx.newPage();
        attachR40Listeners(cp260, 'flagship-260x400');
        try {
          await cp260.setViewportSize({ width: 260, height: 400 });
          await cp260.setContent(lsHtml, { waitUntil: 'load' });
          await cp260.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
          const chInfo = await cp260.evaluate(() => ({
            hOv: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
            cards: Array.from(document.querySelectorAll('.story-card')).map(c => ({ cl: c.clientHeight, sc: c.scrollHeight }))
          }));
          assert.equal(chInfo.hOv, 0, `R45 #11: flagship 260x400 hOv=${chInfo.hOv}`);
          for (let ci = 0; ci < chInfo.cards.length; ci++) {
            assert.ok(chInfo.cards[ci].cl >= chInfo.cards[ci].sc, `R45 #11: flagship 260x400 ch${ci} must be unclipped (${chInfo.cards[ci].cl} < ${chInfo.cards[ci].sc})`);
          }
        } finally {
          await cp260.close();
        }
        // R43 polish #4 / R44 #11 / R45 #11: pairwise monotonic .story-card width assertions
        for (const [wLo, wHi, vh] of [[294, 295, 150], [399, 400, 240], [399, 400, 241], [399, 400, 265], [440, 441, 266], [440, 441, 320], [440, 441, 360], [480, 560, 320], [440, 769, 360], [559, 560, 450], [559, 560, 520], [768, 769, 520], [768, 769, 700], [768, 769, 701], [861, 1080, 900]]) {
          const mp = await lsCtx.newPage();
          attachR40Listeners(mp, `mono-${wLo}-${wHi}x${vh}`);
          try {
            await mp.setViewportSize({ width: wLo, height: vh });
            await mp.setContent(lsHtml, { waitUntil: 'load' });
            const loW = await mp.evaluate(() => document.querySelector('.story-card').getBoundingClientRect().width);
            await mp.setViewportSize({ width: wHi, height: vh });
            await mp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const hiW = await mp.evaluate(() => document.querySelector('.story-card').getBoundingClientRect().width);
            assert.ok(hiW >= loW - 0.01, `R43 polish #4 / R44 #11 / R45 #11: .story-card width must be monotonic ${wLo}->${wHi} at vh=${vh} (${loW} -> ${hiW})`);
          } finally {
            await mp.close();
          }
        }

        // R43 polish #4 (SEC-R42-008 / ARB-R42-010): file:// Launch Site sanity matrix (4 variants x 4 viewports)
        const osMat = require('node:os');
        const fsMat = require('node:fs');
        const matDir = fsMat.mkdtempSync(path.join(osMat.tmpdir(), 'zephyr-ls-mat-'));
        try {
          const variants = [
            ['flagship', lsHtml],
            ['badge40', badge40Html],
            ['customScene', customHtml],
            ['ch8', ch8Html]
          ];
          const matVps = [[1440, 900], [769, 360], [390, 844], [280, 653]];
          for (const [vName, vHtml] of variants) {
            const fp = path.join(matDir, `${vName}.html`);
            fsMat.writeFileSync(fp, vHtml, 'utf8');
            const fUrl = pathToFileURL(fp).href;
            for (const [vw, vh] of matVps) {
              const mp = await lsCtx.newPage();
              attachR40Listeners(mp, `file-mat-${vName}-${vw}x${vh}`);
              const mErrs = [];
              mp.on('pageerror', e => mErrs.push('pageerror: ' + e.message));
              mp.on('console', m => { if (m.type() === 'error') mErrs.push('console: ' + m.text()); });
              mp.on('requestfailed', r => mErrs.push('reqfail: ' + r.url()));
              try {
                await mp.setViewportSize({ width: vw, height: vh });
                await mp.goto(fUrl, { waitUntil: 'load' });
                await mp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
                const ov = await mp.evaluate(() => ({
                  hOv: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
                  hdrNavOv: (() => { const hn = document.querySelector('header nav'); return hn ? Math.max(0, hn.scrollWidth - hn.clientWidth) : 0; })()
                }));
                assert.equal(mErrs.length, 0, `R43 polish #4 file:// ${vName} ${vw}x${vh} errors: ${mErrs.join('; ')}`);
                assert.equal(ov.hOv, 0, `R43 polish #4 file:// ${vName} ${vw}x${vh} hOv=${ov.hOv}`);
                assert.equal(ov.hdrNavOv, 0, `R43 polish #4 file:// ${vName} ${vw}x${vh} hdrNavOv=${ov.hdrNavOv}`);
              } finally {
                await mp.close();
              }
            }
          }
        } finally {
          fsMat.rmSync(matDir, { recursive: true, force: true });
        }
      } finally {
        await lsCtx.close();
      }
    }

    assert.equal(__r40PageErrors.length, 0, "R40 #10 uncaught pageerrors: " + __r40PageErrors.join("; "));
    console.log('R14/R15/R16/R17 Dimension reduced-motion/canvas/UX, Launch Site layout, Reality/Foundry slider checks passed');

    assertCleanPageDiagnostics(diagnostics);
    await page.close();
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

module.exports = {
  resolveSafeProductFile,
  createProductServer,
  assertCleanPageDiagnostics,
  checkSinglePageForErrors,
  runBrowserChecks
};

if (require.main === module) {
  runBrowserChecks().catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
