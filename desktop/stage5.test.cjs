'use strict';

/**
 * Deterministic unit & negative falsification tests for HD-2026-12-25-06 Stage 5
 * and HD-2026-12-25-07 (R2 remediation):
 * - SYS-007 / AUD-PR36-003 / AUD-PR36-005: desktop/prepare.cjs asset completeness,
 *   two-statement Worker URL discovery, stale-file cleanup, symlink containment, build.files check
 * - SYS-018 / HD-2026-12-25-07 / AUD-PR36-001 / AUD-PR36-002 / AUD-PR36-004:
 *   exact 12 package-pinned build-only waivers, HUMAN_DECISIONS.md cross-check,
 *   SPDX WITH fail-closed, sha512/sha256 integrity (sha1 rejected), non-hyphenated copyleft,
 *   lockfileVersion >= 2, SBOM/notices accuracy (zero fabricated citations)
 * - SYS-019 / AUD-PR36-005: browser-check.cjs strict HTTP >= 400 / console.error / symlink 403
 *   & no insecure dimension/app.js fallback
 * - SYS-020 / AUD-PR36-006 / Windows 8.3 CI bug: main.cjs canonical file:// (~ vs %7E),
 *   live webRequest probe interception, strict validateSmokeReport array/probe checks
 * - SYS-060 / AUD-PR36-007: afterPack() fuse hardening + error handling + ASAR exclusion proof
 * - AUD-PR36-008: --core-only mode runs without Playwright/Chromium
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const FUSE_SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
const CORE_ONLY = process.argv.includes('--core-only');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmrf(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function buildSyntheticAsar(asarPath, treeObj) {
  const jsonBuf = Buffer.from(JSON.stringify(treeObj), 'utf8');
  const padding = (4 - (jsonBuf.length % 4)) % 4;
  const paddedLen = jsonBuf.length + padding;
  const headerBuf = Buffer.alloc(16 + paddedLen);
  headerBuf.writeUInt32LE(4, 0);
  headerBuf.writeUInt32LE(8 + paddedLen, 4);
  headerBuf.writeUInt32LE(4 + paddedLen, 8);
  headerBuf.writeUInt32LE(jsonBuf.length, 12);
  jsonBuf.copy(headerBuf, 16);
  fs.mkdirSync(path.dirname(asarPath), { recursive: true });
  fs.writeFileSync(asarPath, headerBuf);
}

function setupMinimalComplianceFixture(tmp) {
  for (const p of ['foundry', 'dimension', 'reality', 'motionscope']) {
    fs.mkdirSync(path.join(tmp, p), { recursive: true });
    fs.copyFileSync(path.join(ROOT, p, 'LICENSE'), path.join(tmp, p, 'LICENSE'));
  }
  fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(tmp, 'LICENSE'));
  fs.mkdirSync(path.join(tmp, 'docs', 'engineering'), { recursive: true });
  for (const f of ['ROADMAP_DAG.json', 'LEDGER.json', 'METRICS.json', 'REMEDIATION_REGISTER_HD06.json', 'HUMAN_DECISIONS.md']) {
    fs.copyFileSync(path.join(ROOT, 'docs', 'engineering', f), path.join(tmp, 'docs', 'engineering', f));
  }
  fs.copyFileSync(path.join(ROOT, 'package-lock.json'), path.join(tmp, 'package-lock.json'));
  fs.mkdirSync(path.join(tmp, 'desktop'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'desktop', 'package-lock.json'), path.join(tmp, 'desktop', 'package-lock.json'));
}

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}\n  -> ${err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n     ') : err}`);
    failed += 1;
    failures.push(name);
  }
}

async function main() {
  // ── SYS-007 / AUD-PR36-003 / AUD-PR36-005: desktop/prepare.cjs ──────────────
  await test('SYS-007: prepare.cjs packages all Reality/Dimension/Foundry assets, shims, workers & cleans stale files', () => {
    const prepare = require('./prepare.cjs');
    const tmp = makeTempDir('zephyr-s5-prep-');
    try {
      for (const product of ['reality', 'dimension', 'foundry']) {
        const outDir = path.join(tmp, product);
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, 'stale-obsolete.js'), '// stale');
        prepare.prepareProduct(product, { outDir });
        assert.equal(fs.existsSync(path.join(outDir, 'stale-obsolete.js')), false, `${product} must remove stale files`);
        const check = prepare.verifyAssetManifest(product, outDir);
        assert.equal(check.ok, true, `${product} manifest failed: ${check.errors.join('; ')}`);
      }
      for (const reqFile of ['ghost.js', 'sweep.js', 'sweep-worker.js', 'verification.js', 'examples/verification-lab.json', 'DESKTOP_README.md', 'THIRD_PARTY_NOTICES.md', 'after-pack.cjs']) {
        assert.equal(fs.existsSync(path.join(tmp, 'reality', reqFile)), true, `reality missing ${reqFile}`);
      }
      for (const reqFile of ['examples/product-launch.json', 'core/curves.js', 'core/story.js', 'core/export.js', 'core/gltf.js']) {
        assert.equal(fs.existsSync(path.join(tmp, 'dimension', reqFile)), true, `dimension missing ${reqFile}`);
      }
      for (const reqFile of ['csg.js', 'csg.cjs', 'csg-worker.cjs', 'core/csg.js', 'core/csg-worker.js', 'board-rules.cjs']) {
        assert.equal(fs.existsSync(path.join(tmp, 'foundry', reqFile)), true, `foundry missing ${reqFile}`);
      }
    } finally {
      rmrf(tmp);
    }
  });

  await test('AUD-PR36-003: parseJsAssetReferences discovers two-statement Worker URLs from real sweep.js & csg.js', () => {
    const prepare = require('./prepare.cjs');
    const sweepSrc = fs.readFileSync(path.join(ROOT, 'reality', 'sweep.js'), 'utf8');
    const sweepRefs = prepare.parseJsAssetReferences(sweepSrc);
    assert(sweepRefs.some(r => r.kind === 'worker' && r.ref === './sweep-worker.js'), `sweep.js must detect ./sweep-worker.js, got ${JSON.stringify(sweepRefs)}`);

    const csgSrc = fs.readFileSync(path.join(ROOT, 'foundry', 'csg.js'), 'utf8');
    const csgRefs = prepare.parseJsAssetReferences(csgSrc);
    assert(csgRefs.some(r => r.kind === 'worker' && r.ref === './csg-worker.cjs'), `csg.js must detect ./csg-worker.cjs, got ${JSON.stringify(csgRefs)}`);
    assert(csgRefs.some(r => r.kind === 'worker' && r.ref === './core/csg-worker.js'), `csg.js must detect ./core/csg-worker.js, got ${JSON.stringify(csgRefs)}`);

    // AUD-PR36-R2-004 / ARB-PR36-N3: parent ../ dynamic import() and require() detected
    const parentRefs = prepare.parseJsAssetReferences("const x = require('../curves.js'); const y = import('../story.js');");
    assert(parentRefs.some(r => r.kind === 'require' && r.ref === '../curves.js'), `Must detect require('../curves.js'), got ${JSON.stringify(parentRefs)}`);
    assert(parentRefs.some(r => r.kind === 'dynamic-import' && r.ref === '../story.js'), `Must detect import('../story.js'), got ${JSON.stringify(parentRefs)}`);
  });

  await test('SYS-007 / AUD-PR36-005 NEGATIVE: missing script/worker/example, escaping symlink, and omitted build.files fail verifyAssetManifest', () => {
    const prepare = require('./prepare.cjs');
    const tmp = makeTempDir('zephyr-s5-prep-neg-');
    try {
      const outDir = path.join(tmp, 'reality');
      prepare.prepareProduct('reality', { outDir });

      fs.unlinkSync(path.join(outDir, 'verification.js'));
      assert.equal(prepare.verifyAssetManifest('reality', outDir).ok, false);
      fs.copyFileSync(path.join(ROOT, 'reality', 'verification.js'), path.join(outDir, 'verification.js'));

      fs.unlinkSync(path.join(outDir, 'sweep-worker.js'));
      assert.equal(prepare.verifyAssetManifest('reality', outDir).ok, false);
      fs.copyFileSync(path.join(ROOT, 'reality', 'sweep-worker.js'), path.join(outDir, 'sweep-worker.js'));

      // Symlink escaping bundle root
      const outside = path.join(tmp, 'secret.js');
      fs.writeFileSync(outside, '// outside');
      fs.unlinkSync(path.join(outDir, 'ghost.js'));
      fs.symlinkSync(outside, path.join(outDir, 'ghost.js'));
      const symRes = prepare.verifyAssetManifest('reality', outDir);
      assert.equal(symRes.ok, false, 'Symlink escaping bundle root must fail');
      assert(symRes.errors.some(e => /symlink escapes/i.test(e)), `Expected symlink escape error, got ${symRes.errors.join('; ')}`);
      fs.unlinkSync(path.join(outDir, 'ghost.js'));
      fs.copyFileSync(path.join(ROOT, 'reality', 'ghost.js'), path.join(outDir, 'ghost.js'));

      // Asset missing from package.json build.files
      const pkgPath = path.join(outDir, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      pkg.build.files = pkg.build.files.filter(f => f !== 'verification.js');
      fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
      const bfRes = prepare.verifyAssetManifest('reality', outDir);
      assert.equal(bfRes.ok, false, 'Asset omitted from build.files must fail');
      assert(bfRes.errors.some(e => e.includes('build.files') && e.includes('verification.js')));

      // Dimension example JSON missing
      const dimDir = path.join(tmp, 'dimension');
      prepare.prepareProduct('dimension', { outDir: dimDir });
      fs.unlinkSync(path.join(dimDir, 'examples', 'product-launch.json'));
      assert.equal(prepare.verifyAssetManifest('dimension', dimDir).ok, false);
    } finally {
      rmrf(tmp);
    }
  });

  // ── SYS-019 / AUD-PR36-005: browser-check.cjs & dimension/app.js ────────────
  await test('SYS-019 / AUD-PR36-005: browser-check server serves valid assets, blocks traversal & escaping symlinks', async () => {
    const bc = require('./browser-check.cjs');
    const tmp = makeTempDir('zephyr-s5-bc-sym-');
    try {
      fs.mkdirSync(path.join(tmp, 'dimension'), { recursive: true });
      const outside = path.join(tmp, 'outside.js');
      fs.writeFileSync(outside, 'secret');
      fs.symlinkSync(outside, path.join(tmp, 'dimension', 'escape.js'));
      const symServer = bc.createProductServer(tmp);
      await new Promise(r => symServer.listen(0, '127.0.0.1', r));
      try {
        const res = await new Promise((resolve, reject) => {
          http.get(`http://127.0.0.1:${symServer.address().port}/dimension/escape.js`, r => { r.resume(); r.on('end', () => resolve(r.statusCode)); }).on('error', reject);
        });
        assert.equal(res, 403, `Expected 403 for symlink escaping productRoot, got ${res}`);
      } finally {
        symServer.close();
      }
    } finally {
      rmrf(tmp);
    }

    const server = bc.createProductServer(ROOT);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const fetchStatus = urlPath =>
        new Promise((resolve, reject) => {
          http.get(base + urlPath, res => {
            res.resume();
            res.on('end', () => resolve({ status: res.statusCode, contentType: res.headers['content-type'] || '' }));
          }).on('error', reject);
        });

      for (const p of ['/dimension/export.js', '/dimension/examples/product-launch.json', '/reality/ghost.js', '/reality/sweep.js', '/reality/sweep-worker.js', '/reality/verification.js', '/reality/examples/verification-lab.json', '/foundry/index.html']) {
        assert.equal((await fetchStatus(p)).status, 200, `Expected HTTP 200 for ${p}`);
      }
      assert((await fetchStatus('/dimension/examples/product-launch.json')).contentType.includes('application/json'));
      for (const badPath of ['/dimension/../package.json', '/dimension/%2e%2e/package.json', '/scripts/audit-compliance.cjs', '/dimension/export.test.cjs', '/dimension/does-not-exist.js']) {
        const st = (await fetchStatus(badPath)).status;
        assert(st === 403 || st === 404, `Expected 403/404 for ${badPath}, got ${st}`);
      }
    } finally {
      server.close();
    }
  });

  await test('SYS-019 NEGATIVE: missing script / HTTP 404 fails browser-check error gate', async () => {
    const bc = require('./browser-check.cjs');
    assert.throws(() => bc.assertCleanPageDiagnostics({ pageErrors: [], consoleErrors: [], httpErrors: [{ status: 404, url: '/dimension/export.js' }], requestFailures: [] }), /404/);
    assert.throws(() => bc.assertCleanPageDiagnostics({ pageErrors: [], consoleErrors: ['Failed to load resource: 404'], httpErrors: [], requestFailures: [] }), /console/i);

    if (CORE_ONLY) {
      console.log('  (skipping live Chromium launch under --core-only)');
      return;
    }

    const tmp = makeTempDir('zephyr-s5-bc-neg-');
    try {
      const dimDir = path.join(tmp, 'dimension');
      fs.mkdirSync(dimDir, { recursive: true });
      fs.writeFileSync(path.join(dimDir, 'index.html'), '<!doctype html><meta charset="utf-8"><script src="missing.js"></script><p>test</p>');
      const server = bc.createProductServer(tmp);
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${server.address().port}`;
      try {
        await assert.rejects(() => bc.checkSinglePageForErrors(base + '/dimension/index.html'), /404|console|HTTP/i);
      } finally {
        server.close();
      }
    } finally {
      rmrf(tmp);
    }
  });

  await test('SYS-019: dimension/app.js removes insecure inline export fallback', () => {
    const src = fs.readFileSync(path.join(ROOT, 'dimension', 'app.js'), 'utf8');
    assert(!src.includes('DimensionFactorySource'));
    assert(!src.includes('<!doctype html>'));
    assert(src.includes('C.export.exportHTML'));
    assert(/export\.js.*not loaded/i.test(src));
  });

  // ── SYS-020 / Windows 8.3 bug / AUD-PR36-006: main.cjs & packaged-smoke.cjs ──
  await test('Windows CI Regression: main.cjs allows 8.3 short-path tilde (~ and %7E) and blocks traversal/sibling/UNC', () => {
    const vm = require('node:vm');
    const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.cjs'), 'utf8');
    const mod = { exports: {} };
    vm.runInNewContext(mainSrc, {
      require: m => (m === 'electron' ? { app: null, BrowserWindow: function () {}, session: {} } : require(m)),
      module: mod,
      __dirname: path.join(ROOT, 'desktop'),
      URL,
      Promise,
      Set,
      console,
      process: { platform: 'win32', env: {} }
    });
    const { isAllowedAppFileUrl, isAllowedNavigationUrl, shouldBlockRequest } = mod.exports;
    const winBundle = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\3NxVxswu\\resources\\app.asar';

    // Positive: literal ~, %7E, lowercase drive letter, nested asset
    assert.equal(isAllowedAppFileUrl('file:///C:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar/index.html', winBundle, 'win32'), true);
    assert.equal(isAllowedAppFileUrl('file:///C:/Users/RUNNER%7E1/AppData/Local/Temp/3NxVxswu/resources/app.asar/index.html', winBundle, 'win32'), true);
    assert.equal(isAllowedAppFileUrl('file:///c:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar/sweep-worker.js', winBundle, 'win32'), true);
    assert.equal(shouldBlockRequest('file:///C:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar/index.html', winBundle, 'win32'), false);
    assert.equal(isAllowedNavigationUrl('file:///C:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar/spatial.html', winBundle, ['index.html', 'spatial.html'], 'win32'), true);

    // Negative: sibling prefix, traversal, UNC hostname, encoded slash, external schemes
    assert.equal(isAllowedAppFileUrl('file:///C:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar-evil/index.html', winBundle, 'win32'), false);
    assert.equal(isAllowedAppFileUrl('file:///C:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar/../secret.txt', winBundle, 'win32'), false);
    assert.equal(isAllowedAppFileUrl('file://evil-host/C:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar/index.html', winBundle, 'win32'), false);
    assert.equal(isAllowedAppFileUrl('file:///C:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar%2f..%2fsecret.txt', winBundle, 'win32'), false);
    assert.equal(isAllowedAppFileUrl('file:///C:/etc/passwd', winBundle, 'win32'), false);
    assert.equal(shouldBlockRequest('wss://evil.example/socket', winBundle, 'win32'), true);
    assert.equal(isAllowedNavigationUrl('file:///C:/Users/RUNNER~1/AppData/Local/Temp/3NxVxswu/resources/app.asar/other.html', winBundle, ['index.html', 'spatial.html'], 'win32'), false);
  });

  await test('SYS-020 NEGATIVE: removing verification.js from desktop/work/reality fails packaged-smoke.cjs', () => {
    const prepare = require('./prepare.cjs');
    const workDir = path.join(ROOT, 'desktop', 'work', 'reality');
    const backupExists = fs.existsSync(workDir);
    const tmpBackup = backupExists ? makeTempDir('zephyr-s5-bk-') : null;
    try {
      if (backupExists) fs.cpSync(workDir, path.join(tmpBackup, 'reality'), { recursive: true });
      prepare.prepareProduct('reality', { outDir: workDir });
      const okRun = spawnSync(process.execPath, [path.join(ROOT, 'desktop', 'packaged-smoke.cjs'), 'reality', '--dry-run'], { cwd: ROOT, encoding: 'utf8' });
      assert.equal(okRun.status, 0, okRun.stderr);

      fs.unlinkSync(path.join(workDir, 'verification.js'));
      const badRun = spawnSync(process.execPath, [path.join(ROOT, 'desktop', 'packaged-smoke.cjs'), 'reality', '--dry-run'], { cwd: ROOT, encoding: 'utf8' });
      assert.notEqual(badRun.status, 0);
      assert(badRun.stderr.includes('verification.js'));
    } finally {
      rmrf(workDir);
      if (backupExists && tmpBackup) {
        fs.cpSync(path.join(tmpBackup, 'reality'), workDir, { recursive: true });
        rmrf(tmpBackup);
      }
    }
  });

  await test('SYS-020 / AUD-PR36-006: validateSmokeReport enforces strict arrays and live webRequest probe interception', () => {
    const smoke = require('./packaged-smoke.cjs');
    const good = {
      product: 'reality',
      passed: true,
      windowCreated: true,
      didFinishLoad: true,
      readyState: 'complete',
      domReadyTextLength: 120,
      consoleErrors: [],
      didFailLoadErrors: [],
      renderProcessGone: null,
      unresponsive: false,
      missingGlobals: [],
      missingSelectors: [],
      missingLocalScripts: [],
      functionalCheck: { ok: true, product: 'reality', initialEnergy: 38.48, finalEnergy: 38.48, energyDrift: 0.001 },
      offlineBlocking: {
        handlerAllBlocked: true,
        rendererFetchBlocked: true,
        probeInterceptedByWebRequest: true,
        allBlocked: true,
        blockedRequestsObserved: [smoke.OFFLINE_PROBE_URL]
      }
    };
    assert.doesNotThrow(() => smoke.validateSmokeReport(good, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, consoleErrors: undefined }, 'reality'), /array/i);
    assert.throws(() => smoke.validateSmokeReport({ ...good, missingGlobals: null }, 'reality'), /array/i);
    assert.throws(() => smoke.validateSmokeReport({ ...good, offlineBlocking: { ...good.offlineBlocking, probeInterceptedByWebRequest: false } }, 'reality'), /webRequest/i);
    assert.throws(() => smoke.validateSmokeReport({ ...good, offlineBlocking: { ...good.offlineBlocking, blockedRequestsObserved: [] } }, 'reality'), /probe URL/i);
    assert.throws(() => smoke.validateSmokeReport({ ...good, didFailLoadErrors: [{ errorCode: -20, url: 'file:///index.html' }] }, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, didFinishLoad: false }, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, functionalCheck: null }, 'reality'), /functionalCheck/i);
    assert.throws(() => smoke.validateSmokeReport({ ...good, functionalCheck: { ok: false, product: 'reality', error: 'boom' } }, 'reality'), /functionalCheck/i);
  });

  await test('SYS-020: desktop/main.cjs smoke mode uses dedicated about:blank probe window for live webRequest interception and handles console-message errors', async () => {
    const vm = require('node:vm');
    const tmp = makeTempDir('zephyr-s5-main-');
    const runScenario = async ({ triggerError = false, fireWebRequestProbe = true, reportFile }) => {
      const listeners = {};
      let capturedCb = null;
      let exitCode = null;
      let windowCount = 0;
      let probeWindowDestroyed = false;
      let probeLoadedAboutBlank = false;
      let probeWindowOptions = null;
      let probeWillNavigateDenied = false;
      let mainLoadedFile = null;
      const mockElectron = {
        app: {
          whenReady: () => Promise.resolve(),
          on: () => {},
          quit: () => { exitCode = 0; },
          exit: code => { exitCode = code; }
        },
        session: {
          defaultSession: {
            setPermissionRequestHandler: () => {},
            setPermissionCheckHandler: () => {},
            webRequest: { onBeforeRequest: cb => { capturedCb = cb; } }
          }
        },
        BrowserWindow: function (opts) {
          const id = ++windowCount;
          if (id === 2) probeWindowOptions = opts;
          this.on = () => {};
          this.destroy = () => { if (id === 2) probeWindowDestroyed = true; };
          this.loadURL = async u => { if (id === 2 && u === 'about:blank') probeLoadedAboutBlank = true; };
          this.webContents = {
            setWindowOpenHandler: () => {},
            on: (ev, fn) => {
              if (id === 1) listeners[ev] = fn;
              if (id === 2 && ev === 'will-navigate') {
                let prevented = false;
                fn({ preventDefault: () => { prevented = true; } }, 'https://evil.example/');
                probeWillNavigateDenied = prevented;
              }
            },
            executeJavaScript: async code => {
              if (code.includes('zephyr-offline-smoke')) {
                // Only the dedicated about:blank probe window (id === 2) triggers webRequest (product window is blocked by <meta> CSP first)
                if (id === 2 && fireWebRequestProbe && capturedCb) {
                  capturedCb({ url: 'https://example.invalid/zephyr-offline-smoke' }, () => {});
                }
                return true;
              }
              return {
                readyState: 'complete',
                domReadyTextLength: 200,
                missingGlobals: [],
                missingSelectors: [],
                missingLocalScripts: [],
                functionalCheck: { ok: true, product: 'reality', initialEnergy: 38.48, finalEnergy: 38.48, energyDrift: 0.001 }
              };
            }
          };
          this.loadFile = filePath => {
            if (id === 1) mainLoadedFile = filePath;
            setImmediate(() => {
              if (triggerError && listeners['console-message']) {
                listeners['console-message']({ level: 'error', message: 'Uncaught ReferenceError: boom' });
              }
              if (listeners['did-finish-load']) listeners['did-finish-load']();
            });
          };
        }
      };
      const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.cjs'), 'utf8');
      vm.runInNewContext(mainSrc, {
        require: m => (m === 'electron' ? mockElectron : require(m)),
        __dirname: path.join(ROOT, 'desktop'),
        URL,
        Promise,
        Set,
        console,
        process: { platform: 'linux', env: { ZEPHYR_PACKAGED_SMOKE: '1', ZEPHYR_SMOKE_PRODUCT: 'reality', ZEPHYR_SMOKE_REPORT: reportFile, ZEPHYR_SMOKE_SETTLE_MS: '5' } },
        setTimeout,
        clearTimeout,
        setImmediate
      });
      await new Promise(r => setTimeout(r, 80));
      return { exitCode, mainLoadedFile, probeLoadedAboutBlank, probeWindowDestroyed, probeWindowOptions, probeWillNavigateDenied, report: JSON.parse(fs.readFileSync(reportFile, 'utf8')) };
    };

    try {
      const ok = await runScenario({ reportFile: path.join(tmp, 'ok.json') });
      const expectedRoot = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(path.join(ROOT, 'desktop')) : fs.realpathSync(path.join(ROOT, 'desktop'));
      assert.equal(ok.report.passed, true);
      assert.equal(ok.mainLoadedFile, path.join(expectedRoot, 'index.html'), 'window.loadFile must use canonical appRoot');
      assert.equal(ok.probeLoadedAboutBlank, true, 'Must probe webRequest from dedicated about:blank BrowserWindow');
      assert.equal(ok.probeWindowDestroyed, true, 'Hidden about:blank probe window must be destroyed in finally');
      assert.equal(ok.probeWillNavigateDenied, true, 'probeWin must deny will-navigate');
      assert.equal(ok.probeWindowOptions.show, false);
      assert.equal(ok.probeWindowOptions.webPreferences.nodeIntegration, false);
      assert.equal(ok.probeWindowOptions.webPreferences.contextIsolation, true);
      assert.equal(ok.probeWindowOptions.webPreferences.sandbox, true);
      assert.equal(ok.probeWindowOptions.webPreferences.webviewTag, false);
      assert.equal(ok.probeWindowOptions.webPreferences.webSecurity, true);
      assert.equal(ok.report.offlineBlocking.rendererFetchBlocked, true);
      assert.equal(ok.report.offlineBlocking.probeFetchBlocked, true);
      assert.equal(ok.report.offlineBlocking.probeInterceptedByWebRequest, true);
      assert.equal(ok.exitCode, 0);

      // Verify root README.md references zephyr-ci-and-smoke.yml (no retired creative-tools.yml)
      const rootReadme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
      assert(rootReadme.includes('zephyr-ci-and-smoke.yml'), 'README.md must link zephyr-ci-and-smoke.yml');
      assert(!rootReadme.includes('creative-tools.yml'), 'README.md must not link retired creative-tools.yml');

      const err = await runScenario({ triggerError: true, reportFile: path.join(tmp, 'err.json') });
      assert.equal(err.report.passed, false);
      assert.equal(err.exitCode, 1);

      const noProbe = await runScenario({ fireWebRequestProbe: false, reportFile: path.join(tmp, 'noprobe.json') });
      assert.equal(noProbe.report.passed, false, 'Without live webRequest probe interception, smoke check must fail');
      assert.equal(noProbe.exitCode, 1);
    } finally {
      rmrf(tmp);
    }
  });

  // ── SYS-018 / HD-2026-12-25-07 / AUD-PR36-001,002,004: audit-compliance.cjs ──
  await test('SYS-018 / HD-2026-12-25-07: exact 12 pinned waivers, verified decisionRef, zero fabricated refs, strict SPDX & integrity', () => {
    const audit = require(path.join(ROOT, 'scripts', 'audit-compliance.cjs'));
    const afterPack = require('./after-pack.cjs');

    assert.equal(audit.HD07_PINNED_BUILD_WAIVERS.length, 12, 'Must pin exact 12 HD-2026-12-25-07 entries');
    const uniqueNames = [...new Set(audit.HD07_PINNED_BUILD_WAIVERS.map(w => w.name))].sort();
    assert.deepEqual([...afterPack.HD07_WAIVED_PACKAGE_NAMES].sort(), uniqueNames, 'after-pack.cjs waived names must match audit-compliance.cjs exactly');

    assert.deepEqual(audit.verifyDecisionRefsInHumanDecisions(ROOT), []);
    const res = audit.auditCompliance({ repoDir: ROOT, checkArtifacts: true });
    assert.equal(res.ok, true, res.errors.join('; '));
    assert.equal(res.totalPackagesAudited, 286);
    assert.equal(res.buildDevWaiverPackages, 12);

    // Zero references to non-existent HD-2026-12-25-06 §9 anywhere in Stage 5 artifacts/scripts
    for (const rel of ['THIRD_PARTY_NOTICES.md', 'SBOM.spdx.json', 'desktop/README.md', 'scripts/audit-compliance.cjs']) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert(!text.includes('HD-2026-12-25-06 §9'), `${rel} must not cite non-existent HD-2026-12-25-06 §9`);
      assert(text.includes('HD-2026-12-25-07'), `${rel} must cite HD-2026-12-25-07`);
    }

    // Check graceful-fs dual provenance (electron downloader + electron-builder)
    const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    assert(notices.includes('electron@45.8.2 -> @electron/get@5.1.1 -> graceful-fs@4.2.12'));

    // SPDX WITH exceptions fail closed (AUD-PR36-002 / ARB-PR36-002 / ARB-PR36-N2)
    assert.equal(audit.evaluateSpdxForPolicy('MIT WITH GPL-3.0-linking-exception', { isDev: true }).ok, false);
    assert.equal(audit.evaluateSpdxForPolicy('MIT WITH NonCommercial-Restriction', { isDev: false }).ok, false);
    const someExc = audit.evaluateSpdxForPolicy('MIT WITH Some-Exception', { isDev: true });
    assert.equal(someExc.ok, false, 'Unapproved SPDX WITH exception must return ok=false');
    assert.deepEqual(someExc.selected, ['MIT WITH Some-Exception']);

    // Non-hyphenated copyleft blocked (AUD-PR36-004)
    for (const badLic of ['GPLv3', 'LGPLv3', 'AGPLv3', 'SSPLv1', 'GPL-3.0-only', 'CC-BY-NC-4.0']) {
      assert.equal(audit.isForbiddenLicenseId(badLic), true, `Must forbid ${badLic}`);
    }

    // Integrity hash validation rejects garbage, sha1, truncated sha512, and multi-token with any invalid/sha1 token (AUD-PR36-R2-002 / ARB-PR36-N1)
    assert.equal(audit.integrityToSpdxChecksum('not-a-hash'), null);
    assert.equal(audit.integrityToSpdxChecksum('sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk='), null);
    assert.equal(audit.integrityToSpdxChecksum('sha512-AAAA'), null);
    const validSha256 = 'sha256-' + Buffer.alloc(32, 7).toString('base64');
    const validSha512 = 'sha512-' + Buffer.alloc(64, 9).toString('base64');
    assert.equal(audit.integrityToSpdxChecksum(validSha256).algorithm, 'SHA256');
    assert.equal(audit.integrityToSpdxChecksum(`${validSha512} sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk=`), null, 'Multi-token SRI containing sha1 must be rejected');
    assert.equal(audit.integrityToSpdxChecksum(`${validSha512} garbage`), null, 'Multi-token SRI containing malformed token must be rejected');
    assert.equal(audit.integrityToSpdxChecksum(`${validSha256} ${validSha512}`).algorithm, 'SHA512', 'Multi-token valid SRI should pass and prefer SHA512');
  });

  await test('SYS-018 / HD-2026-12-25-07 NEGATIVE: GPL, 13th BlueOak/0BSD/WTFPL/Python-2.0, version bump, sha1, and lockfileVersion 1 all exit 1', () => {
    const tmp = makeTempDir('zephyr-s5-comp-neg-');
    try {
      const runWithDesktopLockMutator = mutator => {
        const sub = path.join(tmp, String(Math.random()).slice(2));
        setupMinimalComplianceFixture(sub);
        const lockPath = path.join(sub, 'desktop', 'package-lock.json');
        const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        mutator(lock);
        fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2));
        return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'audit-compliance.cjs'), '--repo-dir', sub, '--no-git', '--skip-artifacts'], { encoding: 'utf8' });
      };
      const fakeSha512 = 'sha512-' + Buffer.alloc(64, 1).toString('base64');

      // 1. GPL-3.0-only dev dep
      const rGpl = runWithDesktopLockMutator(l => {
        l.packages['node_modules/evil-gpl'] = { version: '1.0.0', integrity: fakeSha512, dev: true, license: 'GPL-3.0-only' };
      });
      assert.equal(rGpl.status, 1);

      // 2. 13th BlueOak-1.0.0 / WTFPL / 0BSD / Python-2.0 unpinned package MUST FAIL (no blanket waiver!)
      for (const lic of ['BlueOak-1.0.0', '0BSD', 'Python-2.0', 'WTFPL']) {
        const r13 = runWithDesktopLockMutator(l => {
          l.packages[`node_modules/unpinned-${lic.toLowerCase().replace(/[^a-z0-9]/g, '')}`] = { version: '1.0.0', integrity: fakeSha512, dev: true, license: lic };
        });
        assert.equal(r13.status, 1, `13th unpinned ${lic} package must exit 1`);
      }

      // 3. Version bump on pinned package (argparse 2.0.1 -> 2.0.2) MUST FAIL
      const rBump = runWithDesktopLockMutator(l => {
        l.packages['node_modules/argparse'].version = '2.0.2';
      });
      assert.equal(rBump.status, 1, 'Version bump on HD-07 pinned package must exit 1');

      // 4. sha1 integrity hash MUST FAIL
      const rSha1 = runWithDesktopLockMutator(l => {
        l.packages['node_modules/electron'].integrity = 'sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk=';
      });
      assert.equal(rSha1.status, 1, 'sha1 integrity must exit 1');

      // 5. Garbage integrity hash MUST FAIL
      const rBadHash = runWithDesktopLockMutator(l => {
        l.packages['node_modules/electron'].integrity = 'not-a-hash';
      });
      assert.equal(rBadHash.status, 1, 'Malformed integrity must exit 1');

      // 6. lockfileVersion 1 MUST FAIL
      const rOldLock = runWithDesktopLockMutator(l => {
        l.lockfileVersion = 1;
      });
      assert.equal(rOldLock.status, 1, 'lockfileVersion 1 must exit 1');

      // 7. Empty packages map MUST FAIL
      const rEmpty = runWithDesktopLockMutator(l => {
        l.packages = { '': l.packages[''] };
      });
      assert.equal(rEmpty.status, 1, 'Empty packages map must exit 1');

      // 8. ARB-PR75-002: dev: true with bundled: true or inBundle: true must be classified as non-dev (waiver denied)
      for (const flag of ['bundled', 'inBundle']) {
        const rBundled = runWithDesktopLockMutator(l => {
          l.packages['node_modules/argparse'][flag] = true;
        });
        assert.equal(rBundled.status, 1, `dev:true with ${flag}:true must fail runtime allowlist`);
        assert.match(
          `${rBundled.stdout}\n${rBundled.stderr}`,
          /Non-allowlisted license in runtime\/bundled dependency/i,
          `dev:true with ${flag}:true must deny HD-07 dev waiver`
        );
      }
    } finally {
      rmrf(tmp);
    }
  });

  // ── SYS-060 / HD-2026-12-25-07 / AUD-PR36-007: fuses & ASAR exclusion proof ──
  await test('SYS-060 / AUD-PR36-007: afterPack() fuse hardening, error paths & ASAR waived-package exclusion proof', async () => {
    const afterPack = require('./after-pack.cjs');
    const smoke = require('./packaged-smoke.cjs');
    const tmp = makeTempDir('zephyr-s5-asar-');
    try {
      // Synthetic fuse wire checks
      const buildBuf = states => Buffer.concat([Buffer.from('PREFIX'), Buffer.from(FUSE_SENTINEL), Buffer.from([1, states.length, ...states]), Buffer.from('SUFFIX')]);
      assert.deepEqual(smoke.verifyFuseStates(smoke.readFuseWireFromBuffer(buildBuf([48, 49, 48, 48, 48, 49, 48, 49]))), { ok: true, errors: [] });
      assert.equal(smoke.verifyFuseStates(smoke.readFuseWireFromBuffer(buildBuf([49, 49, 48, 48, 48, 49, 48, 49]))).ok, false);

      // Missing binary error path
      await assert.rejects(
        () => afterPack({ electronPlatformName: 'win32', appOutDir: tmp, packager: { appInfo: { productFilename: 'Missing' } } }),
        /not found/i
      );

      // Create mock packed app output with clean app.asar
      const appOut = path.join(tmp, 'win-unpacked');
      const exePath = path.join(appOut, 'Zephyr Reality.exe');
      fs.mkdirSync(path.join(appOut, 'resources'), { recursive: true });
      fs.writeFileSync(exePath, 'mock-exe');
      const cleanAsar = path.join(appOut, 'resources', 'app.asar');
      buildSyntheticAsar(cleanAsar, { files: { 'index.html': {}, 'main.cjs': {}, 'verification.js': {} } });

      const mockFuses = {
        FuseVersion: { V1: '1' },
        FuseV1Options: { RunAsNode: 0, EnableCookieEncryption: 1, EnableNodeOptionsEnvironmentVariable: 2, EnableNodeCliInspectArguments: 3, OnlyLoadAppFromAsar: 5 },
        flipFuses: async () => 1,
        getCurrentFuseWire: async () => ({ 0: 48, 1: 49, 2: 48, 3: 48, 5: 49 })
      };
      const cleanRes = await afterPack(
        { electronPlatformName: 'win32', appOutDir: appOut, packager: { appInfo: { productFilename: 'Zephyr Reality' } } },
        { fusesModule: mockFuses }
      );
      assert.equal(cleanRes.ok, true);
      assert.equal(cleanRes.asarEntryCount, 3);

      // Unhardened fuse wire fails afterPack
      const badFuses = { ...mockFuses, getCurrentFuseWire: async () => ({ 0: 49, 1: 49, 2: 48, 3: 48, 5: 49 }) };
      await assert.rejects(
        () => afterPack({ electronPlatformName: 'win32', appOutDir: appOut, packager: { appInfo: { productFilename: 'Zephyr Reality' } } }, { fusesModule: badFuses }),
        /RunAsNode/
      );

      // Injecting a waived package (graceful-fs) into app.asar MUST FAIL artifact check
      buildSyntheticAsar(cleanAsar, { files: { 'index.html': {}, 'graceful-fs': { files: { 'index.js': {} } } } });
      assert.throws(() => afterPack.verifyNoWaivedPackagesInResources(path.join(appOut, 'resources')), /graceful-fs/);

      // Injecting node_modules/ into app.asar MUST FAIL artifact check
      buildSyntheticAsar(cleanAsar, { files: { 'index.html': {}, node_modules: { files: { 'foo': { files: { 'index.js': {} } } } } } });
      assert.throws(() => afterPack.verifyNoWaivedPackagesInResources(path.join(appOut, 'resources')), /node_modules/);

      // SmartScreen & workflow docs
      const readme = fs.readFileSync(path.join(ROOT, 'desktop', 'README.md'), 'utf8');
      assert(/SmartScreen/i.test(readme) && /unsigned/i.test(readme) && /fuses/i.test(readme) && readme.includes('Zephyr CI and Smoke'));
    } finally {
      rmrf(tmp);
    }
  });

  console.log(`\nStage 5 tests finished${CORE_ONLY ? ' (--core-only)' : ''}: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    console.error('Failed tests:', failures.join(', '));
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
