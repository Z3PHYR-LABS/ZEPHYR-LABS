'use strict';

/**
 * Deterministic unit & negative falsification tests for HD-2026-12-25-06 Stage 5:
 * - SYS-007: desktop/prepare.cjs asset completeness & HTML/Worker/example manifest verifier
 * - SYS-018: scripts/audit-compliance.cjs full lockfile scan, SPDX parser, GPL blocker, SBOM/notices
 * - SYS-019: desktop/browser-check.cjs strict HTTP >= 400 / console.error failure & no insecure dimension/app.js fallback
 * - SYS-020: desktop/packaged-smoke.cjs + desktop/main.cjs smoke report validation & offline blocking
 * - SYS-060: Electron fuses configuration/binary wire verifier & unsigned Windows SmartScreen caveat
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const FUSE_SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmrf(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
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
    console.error(`FAIL: ${name}\n  -> ${err && err.stack ? err.stack.split('\n').slice(0, 3).join('\n     ') : err}`);
    failed += 1;
    failures.push(name);
  }
}

async function main() {
  // ── SYS-007: desktop/prepare.cjs asset manifest completeness ───────────────
  await test('SYS-007: prepare.cjs packages all Reality scripts/workers/examples and Dimension launch JSON', () => {
    const prepare = require('./prepare.cjs');
    assert.equal(typeof prepare.verifyAssetManifest, 'function', 'prepare.cjs must export verifyAssetManifest');
    assert.equal(typeof prepare.prepareProduct, 'function', 'prepare.cjs must export prepareProduct');

    const tmp = makeTempDir('zephyr-s5-prep-');
    try {
      for (const product of ['reality', 'dimension', 'foundry']) {
        const outDir = path.join(tmp, product);
        prepare.prepareProduct(product, { outDir });
        const check = prepare.verifyAssetManifest(product, outDir);
        assert.equal(check.ok, true, `${product} manifest failed: ${check.errors.join('; ')}`);
      }
      for (const reqFile of [
        'ghost.js',
        'sweep.js',
        'sweep-worker.js',
        'verification.js',
        'examples/verification-lab.json',
        'DESKTOP_README.md',
        'after-pack.cjs'
      ]) {
        assert.equal(fs.existsSync(path.join(tmp, 'reality', reqFile)), true, `reality missing ${reqFile}`);
      }
      assert.equal(
        fs.existsSync(path.join(tmp, 'dimension', 'examples', 'product-launch.json')),
        true,
        'dimension missing examples/product-launch.json'
      );
      for (const reqFile of ['csg.js', 'csg.cjs', 'csg-worker.cjs', 'core/csg.js', 'core/csg-worker.js']) {
        assert.equal(fs.existsSync(path.join(tmp, 'foundry', reqFile)), true, `foundry missing ${reqFile}`);
      }
      const realityPkg = JSON.parse(fs.readFileSync(path.join(tmp, 'reality', 'package.json'), 'utf8'));
      assert.equal(realityPkg.build.afterPack, './after-pack.cjs', 'build.afterPack must configure after-pack.cjs');
      assert(realityPkg.build.files.includes('ghost.js'), 'build.files must include ghost.js');
      assert(realityPkg.build.files.includes('sweep-worker.js'), 'build.files must include sweep-worker.js');
      assert(realityPkg.build.files.includes('verification.js'), 'build.files must include verification.js');
      assert(realityPkg.build.files.includes('DESKTOP_README.md'), 'build.files must include DESKTOP_README.md');
    } finally {
      rmrf(tmp);
    }
  });

  await test('SYS-007 NEGATIVE: omitting any <script src> or worker file fails verifyAssetManifest', () => {
    const prepare = require('./prepare.cjs');
    const tmp = makeTempDir('zephyr-s5-prep-neg-');
    try {
      const outDir = path.join(tmp, 'reality');
      prepare.prepareProduct('reality', { outDir });

      // Remove <script src="verification.js">
      fs.unlinkSync(path.join(outDir, 'verification.js'));
      const res1 = prepare.verifyAssetManifest('reality', outDir);
      assert.equal(res1.ok, false, 'Removing verification.js must fail verifyAssetManifest');
      assert(res1.missing.some(m => m.includes('verification.js')), 'Missing list must name verification.js');

      // Restore verification.js, remove sweep-worker.js (Worker reference)
      fs.copyFileSync(path.join(ROOT, 'reality', 'verification.js'), path.join(outDir, 'verification.js'));
      fs.unlinkSync(path.join(outDir, 'sweep-worker.js'));
      const res2 = prepare.verifyAssetManifest('reality', outDir);
      assert.equal(res2.ok, false, 'Removing sweep-worker.js must fail verifyAssetManifest');
      assert(res2.missing.some(m => m.includes('sweep-worker.js')), 'Missing list must name sweep-worker.js');

      // Dimension example JSON removal
      const dimDir = path.join(tmp, 'dimension');
      prepare.prepareProduct('dimension', { outDir: dimDir });
      fs.unlinkSync(path.join(dimDir, 'examples', 'product-launch.json'));
      const res3 = prepare.verifyAssetManifest('dimension', dimDir);
      assert.equal(res3.ok, false, 'Removing product-launch.json must fail verifyAssetManifest');
      assert(res3.missing.some(m => m.includes('product-launch.json')), 'Missing list must name product-launch.json');
    } finally {
      rmrf(tmp);
    }
  });

  // ── SYS-019: browser-check.cjs strictness & dimension/app.js no insecure fallback ──
  await test('SYS-019: browser-check server serves export.js, launch JSON, Reality workers & blocks traversal', async () => {
    const bc = require('./browser-check.cjs');
    assert.equal(typeof bc.createProductServer, 'function', 'browser-check.cjs must export createProductServer');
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

      const okPaths = [
        '/dimension/export.js',
        '/dimension/examples/product-launch.json',
        '/reality/ghost.js',
        '/reality/sweep.js',
        '/reality/sweep-worker.js',
        '/reality/verification.js',
        '/reality/examples/verification-lab.json',
        '/foundry/index.html'
      ];
      for (const p of okPaths) {
        const res = await fetchStatus(p);
        assert.equal(res.status, 200, `Expected HTTP 200 for ${p}, got ${res.status}`);
      }
      assert((await fetchStatus('/dimension/examples/product-launch.json')).contentType.includes('application/json'));

      for (const badPath of [
        '/dimension/../package.json',
        '/dimension/%2e%2e/package.json',
        '/scripts/audit-compliance.cjs',
        '/dimension/export.test.cjs',
        '/dimension/does-not-exist.js'
      ]) {
        const res = await fetchStatus(badPath);
        assert(res.status === 403 || res.status === 404, `Expected 403/404 for ${badPath}, got ${res.status}`);
      }
    } finally {
      server.close();
    }
  });

  await test('SYS-019 NEGATIVE: missing script / HTTP 404 fails browser-check error gate', async () => {
    const bc = require('./browser-check.cjs');
    assert.equal(typeof bc.assertCleanPageDiagnostics, 'function', 'browser-check.cjs must export assertCleanPageDiagnostics');
    assert.throws(
      () => bc.assertCleanPageDiagnostics({ pageErrors: [], consoleErrors: [], httpErrors: [{ status: 404, url: '/dimension/export.js' }], requestFailures: [] }),
      /404/
    );
    assert.throws(
      () => bc.assertCleanPageDiagnostics({ pageErrors: [], consoleErrors: ['Failed to load resource: 404'], httpErrors: [], requestFailures: [] }),
      /console/i
    );

    // End-to-end negative check via real Chromium when Playwright is installed
    const tmp = makeTempDir('zephyr-s5-bc-neg-');
    try {
      const dimDir = path.join(tmp, 'dimension');
      fs.mkdirSync(dimDir, { recursive: true });
      fs.writeFileSync(
        path.join(dimDir, 'index.html'),
        '<!doctype html><meta charset="utf-8"><script src="missing.js"></script><p>test</p>'
      );
      const server = bc.createProductServer(tmp);
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${server.address().port}`;
      try {
        await assert.rejects(
          () => bc.checkSinglePageForErrors(base + '/dimension/index.html'),
          /404|console|HTTP/i,
          'checkSinglePageForErrors must reject HTTP 404 / missing script'
        );
      } finally {
        server.close();
      }
    } finally {
      rmrf(tmp);
    }
  });

  await test('SYS-019: dimension/app.js removes insecure inline export fallback', () => {
    const src = fs.readFileSync(path.join(ROOT, 'dimension', 'app.js'), 'utf8');
    assert(!src.includes('DimensionFactorySource'), 'dimension/app.js must not contain inline DimensionFactorySource HTML export fallback');
    assert(!src.includes('<!doctype html>'), 'dimension/app.js must not construct inline HTML documents');
    assert(src.includes('C.export.exportHTML'), 'dimension/app.js must delegate to C.export.exportHTML');
    assert(/export\.js.*not loaded/i.test(src), 'dimension/app.js must fail explicitly when export.js is missing');
  });

  // ── SYS-020: packaged-smoke.cjs & main.cjs real verification ───────────────
  await test('SYS-020 NEGATIVE: removing verification.js from desktop/work/reality fails packaged-smoke.cjs', () => {
    const prepare = require('./prepare.cjs');
    const workDir = path.join(ROOT, 'desktop', 'work', 'reality');
    const backupExists = fs.existsSync(workDir);
    const tmpBackup = backupExists ? makeTempDir('zephyr-s5-bk-') : null;
    try {
      if (backupExists) {
        fs.cpSync(workDir, path.join(tmpBackup, 'reality'), { recursive: true });
      }
      prepare.prepareProduct('reality', { outDir: workDir });
      // First dry-run passes when complete
      const okRun = spawnSync(process.execPath, [path.join(ROOT, 'desktop', 'packaged-smoke.cjs'), 'reality', '--dry-run'], {
        cwd: ROOT,
        encoding: 'utf8'
      });
      assert.equal(okRun.status, 0, `Complete reality dry-run must exit 0: ${okRun.stderr}`);

      // Remove verification.js -> MUST FAIL
      fs.unlinkSync(path.join(workDir, 'verification.js'));
      const badRun = spawnSync(process.execPath, [path.join(ROOT, 'desktop', 'packaged-smoke.cjs'), 'reality', '--dry-run'], {
        cwd: ROOT,
        encoding: 'utf8'
      });
      assert.notEqual(badRun.status, 0, 'Removing verification.js must cause packaged-smoke.cjs to exit non-zero');
      assert(badRun.stderr.includes('verification.js'), `stderr must mention verification.js: ${badRun.stderr}`);
    } finally {
      rmrf(workDir);
      if (backupExists && tmpBackup) {
        fs.cpSync(path.join(tmpBackup, 'reality'), workDir, { recursive: true });
        rmrf(tmpBackup);
      }
    }
  });

  await test('SYS-020: validateSmokeReport rejects hanging/console-error/missing-global/offline-bypass reports', () => {
    const smoke = require('./packaged-smoke.cjs');
    assert.equal(typeof smoke.validateSmokeReport, 'function', 'packaged-smoke.cjs must export validateSmokeReport');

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
      offlineBlocking: {
        handlerAllBlocked: true,
        rendererFetchBlocked: true,
        allBlocked: true
      }
    };
    assert.doesNotThrow(() => smoke.validateSmokeReport(good, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, passed: false }, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, consoleErrors: ['Uncaught ReferenceError: x'] }, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, didFailLoadErrors: [{ errorCode: -6, url: 'file:///verification.js' }] }, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, missingGlobals: ['RealityVerification'] }, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, offlineBlocking: { handlerAllBlocked: true, rendererFetchBlocked: false, allBlocked: false } }, 'reality'));
    assert.throws(() => smoke.validateSmokeReport({ ...good, didFinishLoad: false }, 'reality'));
  });

  await test('SYS-020: desktop/main.cjs smoke mode handles console-message (Electron 45 object & legacy args) and exits cleanly', async () => {
    const vm = require('node:vm');
    const { pathToFileURL } = require('node:url');
    const tmp = makeTempDir('zephyr-s5-main-');
    const reportPath = path.join(tmp, 'smoke-report.json');
    try {
      const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.cjs'), 'utf8');
      const listeners = {};
      let capturedCb = null;
      let exitCode = null;
      let loaded = false;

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
        BrowserWindow: function () {
          this.on = (ev, fn) => { listeners['win:' + ev] = fn; };
          this.webContents = {
            setWindowOpenHandler: () => {},
            on: (ev, fn) => { listeners[ev] = fn; },
            executeJavaScript: async code => {
              if (code.includes('zephyr-offline-smoke')) return true;
              return {
                readyState: 'complete',
                domReadyTextLength: 200,
                missingGlobals: [],
                missingSelectors: [],
                missingLocalScripts: []
              };
            }
          };
          this.loadFile = () => {
            loaded = true;
            setImmediate(() => {
              if (listeners['did-finish-load']) listeners['did-finish-load']();
            });
          };
        }
      };

      const fakeProc = {
        env: {
          ZEPHYR_PACKAGED_SMOKE: '1',
          ZEPHYR_SMOKE_PRODUCT: 'reality',
          ZEPHYR_SMOKE_REPORT: reportPath,
          ZEPHYR_SMOKE_SETTLE_MS: '5'
        }
      };
      const fakeRequire = m => (m === 'electron' ? mockElectron : require(m));
      vm.runInNewContext(mainSrc, {
        require: fakeRequire,
        __dirname: path.join(ROOT, 'desktop'),
        URL,
        Promise,
        Set,
        console,
        process: fakeProc,
        setTimeout,
        clearTimeout,
        setImmediate
      });

      await new Promise(r => setTimeout(r, 80));
      assert.equal(loaded, true, 'main.cjs must call loadFile');
      assert.equal(typeof capturedCb, 'function');
      assert.equal(fs.existsSync(reportPath), true, 'main.cjs smoke mode must write ZEPHYR_SMOKE_REPORT');
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      assert.equal(report.passed, true, `Expected smoke report passed=true, got ${JSON.stringify(report)}`);
      assert.equal(exitCode, 0, 'main.cjs smoke mode must exit 0 when clean');

      // Verify Electron 45 console-message object with error fails smoke mode
      let blockRes = null;
      capturedCb({ url: 'wss://evil.example/socket' }, r => { blockRes = r; });
      assert.equal(blockRes.cancel, true);
      let allowRes = null;
      capturedCb({ url: pathToFileURL(path.join(ROOT, 'desktop', 'index.html')).href }, r => { allowRes = r; });
      assert.equal(allowRes.cancel, false);

      // Re-run with simulated Electron 45 error console-message
      const reportPath2 = path.join(tmp, 'smoke-report-err.json');
      let exitCode2 = null;
      const mockElectron2 = {
        ...mockElectron,
        app: { ...mockElectron.app, exit: code => { exitCode2 = code; } },
        BrowserWindow: function () {
          this.on = (ev, fn) => { listeners['win2:' + ev] = fn; };
          this.webContents = {
            setWindowOpenHandler: () => {},
            on: (ev, fn) => { listeners['wc2:' + ev] = fn; },
            executeJavaScript: async code => code.includes('zephyr-offline-smoke') ? true : { readyState: 'complete', domReadyTextLength: 200, missingGlobals: [], missingSelectors: [], missingLocalScripts: [] }
          };
          this.loadFile = () => {
            setImmediate(() => {
              listeners['wc2:console-message']({ level: 'error', message: 'Uncaught ReferenceError: boom' });
              listeners['wc2:did-finish-load']();
            });
          };
        }
      };
      vm.runInNewContext(mainSrc, {
        require: m => (m === 'electron' ? mockElectron2 : require(m)),
        __dirname: path.join(ROOT, 'desktop'),
        URL,
        Promise,
        Set,
        console,
        process: { env: { ...fakeProc.env, ZEPHYR_SMOKE_REPORT: reportPath2 } },
        setTimeout,
        clearTimeout,
        setImmediate
      });
      await new Promise(r => setTimeout(r, 80));
      const report2 = JSON.parse(fs.readFileSync(reportPath2, 'utf8'));
      assert.equal(report2.passed, false, 'console-message error must set passed=false');
      assert.equal(exitCode2, 1, 'console-message error must exit 1');
    } finally {
      rmrf(tmp);
    }
  });

  // ── SYS-018: scripts/audit-compliance.cjs ──────────────────────────────────
  await test('SYS-018: audit-compliance.cjs scans root + desktop lockfiles, verifies LICENSE/NOTICES/SBOM', () => {
    const audit = require(path.join(ROOT, 'scripts', 'audit-compliance.cjs'));
    assert.equal(typeof audit.auditCompliance, 'function', 'audit-compliance.cjs must export auditCompliance');
    assert.equal(typeof audit.parseSpdxExpression, 'function', 'audit-compliance.cjs must export parseSpdxExpression');

    const res = audit.auditCompliance({ repoDir: ROOT, checkArtifacts: true });
    assert.equal(res.ok, true, `auditCompliance failed: ${res.errors.join('; ')}`);
    assert(res.totalPackagesAudited >= 286, `Expected >=286 packages audited (root + desktop), got ${res.totalPackagesAudited}`);
    assert(fs.existsSync(path.join(ROOT, 'LICENSE')), 'Root LICENSE missing');
    assert(fs.existsSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md')), 'THIRD_PARTY_NOTICES.md missing');
    assert(fs.existsSync(path.join(ROOT, 'SBOM.spdx.json')), 'SBOM.spdx.json missing');

    const sbom = JSON.parse(fs.readFileSync(path.join(ROOT, 'SBOM.spdx.json'), 'utf8'));
    assert.equal(sbom.spdxVersion, 'SPDX-2.3');
    assert(Array.isArray(sbom.packages) && sbom.packages.length >= 286);

    const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    assert(notices.includes('HD-2026-12-25-06'), 'THIRD_PARTY_NOTICES.md must cite HD-2026-12-25-06 waiver');
    assert(notices.includes('BlueOak-1.0.0') && notices.includes('Python-2.0') && notices.includes('0BSD') && notices.includes('WTFPL'));

    // Verify SPDX compound expression evaluation
    assert.equal(audit.evaluateSpdxForPolicy('(MIT OR CC0-1.0)', { isDev: false }).ok, true);
    assert.equal(audit.evaluateSpdxForPolicy('WTFPL OR ISC', { isDev: false }).ok, true);
    assert.equal(audit.evaluateSpdxForPolicy('MIT AND GPL-3.0-only', { isDev: true }).ok, false);
    assert.equal(audit.evaluateSpdxForPolicy('GPL-3.0-only', { isDev: true }).ok, false);
    assert.equal(audit.evaluateSpdxForPolicy('LGPL-2.1-only', { isDev: false }).ok, false);
    assert.equal(audit.evaluateSpdxForPolicy('BlueOak-1.0.0', { isDev: false }).ok, false);
    assert.equal(audit.evaluateSpdxForPolicy('BlueOak-1.0.0', { isDev: true, allowBuildWaiver: true }).ok, true);
    assert.equal(audit.evaluateSpdxForPolicy('CC-BY-NC-4.0', { isDev: true, allowBuildWaiver: true }).ok, false);
    assert.equal(audit.evaluateSpdxForPolicy('SSPL-1.0', { isDev: true, allowBuildWaiver: true }).ok, false);
  });

  await test('SYS-018 NEGATIVE: injecting GPL-3.0-only dev dependency into desktop/package-lock.json exits 1', () => {
    const tmp = makeTempDir('zephyr-s5-gpl-');
    try {
      // Copy minimal structure required by audit-compliance.cjs
      for (const p of ['foundry', 'dimension', 'reality', 'motionscope']) {
        fs.mkdirSync(path.join(tmp, p), { recursive: true });
        fs.copyFileSync(path.join(ROOT, p, 'LICENSE'), path.join(tmp, p, 'LICENSE'));
      }
      fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(tmp, 'LICENSE'));
      fs.mkdirSync(path.join(tmp, 'docs', 'engineering'), { recursive: true });
      for (const f of ['ROADMAP_DAG.json', 'LEDGER.json', 'METRICS.json', 'REMEDIATION_REGISTER_HD06.json']) {
        fs.copyFileSync(path.join(ROOT, 'docs', 'engineering', f), path.join(tmp, 'docs', 'engineering', f));
      }
      fs.copyFileSync(path.join(ROOT, 'package-lock.json'), path.join(tmp, 'package-lock.json'));
      fs.mkdirSync(path.join(tmp, 'desktop'), { recursive: true });
      const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package-lock.json'), 'utf8'));
      lock.packages['node_modules/evil-gpl-tool'] = {
        version: '1.0.0',
        resolved: 'https://registry.npmjs.org/evil-gpl-tool/-/evil-gpl-tool-1.0.0.tgz',
        integrity: 'sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
        dev: true,
        license: 'GPL-3.0-only'
      };
      fs.writeFileSync(path.join(tmp, 'desktop', 'package-lock.json'), JSON.stringify(lock, null, 2));

      const res = spawnSync(
        process.execPath,
        [path.join(ROOT, 'scripts', 'audit-compliance.cjs'), '--repo-dir', tmp, '--no-git', '--skip-artifacts'],
        { encoding: 'utf8' }
      );
      assert.equal(res.status, 1, `Expected exit 1 on GPL-3.0-only dev dep, got ${res.status} stdout=${res.stdout} stderr=${res.stderr}`);
      assert((res.stderr + res.stdout).includes('GPL-3.0-only') || (res.stderr + res.stdout).includes('evil-gpl-tool'));
    } finally {
      rmrf(tmp);
    }
  });

  // ── SYS-060: Electron fuses hardening & SmartScreen caveat ─────────────────
  await test('SYS-060: fuse wire verifier checks RunAsNode/NodeOptions/NodeCliInspect disabled & SmartScreen documented', () => {
    const afterPack = require('./after-pack.cjs');
    const smoke = require('./packaged-smoke.cjs');
    assert.equal(typeof smoke.readFuseWireFromBuffer, 'function');
    assert.equal(typeof smoke.verifyElectronFuses, 'function');
    assert.equal(afterPack.FUSE_CONFIG[0], false, 'RunAsNode must be false');
    assert.equal(afterPack.FUSE_CONFIG[2], false, 'EnableNodeOptionsEnvironmentVariable must be false');
    assert.equal(afterPack.FUSE_CONFIG[3], false, 'EnableNodeCliInspectArguments must be false');

    // Synthetic hardened binary buffer
    const buildBuf = states => Buffer.concat([Buffer.from('PREFIX'), Buffer.from(FUSE_SENTINEL), Buffer.from([1, states.length, ...states]), Buffer.from('SUFFIX')]);
    const hardened = buildBuf([48, 49, 48, 48, 48, 49, 48, 49]); // RunAsNode=0, Cookie=1, NodeOpts=0, Inspect=0, AsarIntegrity=0, OnlyAsar=1
    const wire = smoke.readFuseWireFromBuffer(hardened);
    assert.deepEqual(smoke.verifyFuseStates(wire), { ok: true, errors: [] });

    // Negative falsification: RunAsNode enabled (49) MUST fail!
    const unhardened = buildBuf([49, 49, 48, 48, 48, 49, 48, 49]);
    const badWire = smoke.readFuseWireFromBuffer(unhardened);
    const badCheck = smoke.verifyFuseStates(badWire);
    assert.equal(badCheck.ok, false, 'RunAsNode=ENABLE must fail fuse verification');
    assert(badCheck.errors.some(e => e.includes('RunAsNode')));

    // SmartScreen caveat documented in desktop/README.md
    const readme = fs.readFileSync(path.join(ROOT, 'desktop', 'README.md'), 'utf8');
    assert(/SmartScreen/i.test(readme), 'desktop/README.md must document SmartScreen caveat');
    assert(/unsigned/i.test(readme), 'desktop/README.md must explain unsigned Windows builds');
    assert(/fuses/i.test(readme), 'desktop/README.md must document Electron Fuses hardening');
    assert(readme.includes('Zephyr CI and Smoke'), 'desktop/README.md must reference Zephyr CI and Smoke (not legacy workflow name)');
  });

  console.log(`\nStage 5 tests finished: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    console.error('Failed tests:', failures.join(', '));
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
