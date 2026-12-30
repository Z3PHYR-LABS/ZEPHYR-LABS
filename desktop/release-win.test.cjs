'use strict';

/**
 * Unit & Security Falsification Tests for Phase 5 Milestone 1 (release-win-x64):
 * - Semver validation for ZEPHYR_RELEASE_VERSION (accepts valid semver, rejects injection/traversal)
 * - prepareProduct() version propagation, description, dist:win script, win-arch artifactName & manifest
 * - Live product functional probe snippets for Foundry, Dimension, and Reality
 * - scripts/generate-release-checksums.cjs generation, --verify pass, tamper fail, symlink/empty/subdir rejection
 * - Static security & policy audit of .github/workflows/zephyr-release.yml (40-char pinned SHAs,
 *   phase5Authorized preflight, packaged-smoke.cjs, checksum verify, zero paid signing secrets)
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const prepare = require('./prepare.cjs');
const smoke = require('./packaged-smoke.cjs');
const checksums = require(path.join(ROOT, 'scripts', 'generate-release-checksums.cjs'));

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmrf(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}\n  -> ${err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n     ') : err}`);
    failed += 1;
    failures.push(name);
  }
}

test('Semver validation accepts valid release versions and rejects path/command injection', () => {
  assert.equal(prepare.validateReleaseVersion('1.0.0'), '1.0.0');
  assert.equal(prepare.validateReleaseVersion('1.0.0-rc.1'), '1.0.0-rc.1');
  assert.equal(prepare.validateReleaseVersion('2.14.3-beta.2026'), '2.14.3-beta.2026');

  for (const bad of ['', '   ', '../bad', '1.0', 'v1.0.0', '1.0.0; rm -rf /', '1.0.0$(whoami)', '1.0.0/evil', '1.0.0\\evil', '1.0.0-..', '1.0.0-.', '1.0.0-rc..1']) {
    assert.throws(
      () => prepare.validateReleaseVersion(bad),
      /Invalid ZEPHYR_RELEASE_VERSION/,
      `Expected validateReleaseVersion(${JSON.stringify(bad)}) to throw`
    );
  }
});

test('prepareProduct() propagates ZEPHYR_RELEASE_VERSION, Studio description, dist:win, and win-arch artifactName', () => {
  const tmp = makeTempDir('zephyr-rel-win-prep-');
  const prevEnv = process.env.ZEPHYR_RELEASE_VERSION;
  try {
    process.env.ZEPHYR_RELEASE_VERSION = '1.2.3-rc.4';
    for (const product of ['foundry', 'dimension', 'reality']) {
      const outDir = path.join(tmp, product);
      const res = prepare.prepareProduct(product, { outDir });
      assert.equal(res.version, '1.2.3-rc.4');
      assert.equal(res.verification.ok, true);

      const pkg = JSON.parse(fs.readFileSync(path.join(outDir, 'package.json'), 'utf8'));
      assert.equal(pkg.version, '1.2.3-rc.4');
      assert.equal(pkg.description, `${prepare.PRODUCT_NAMES[product]} — Offline Desktop Studio`);
      assert.equal(pkg.scripts.dist, 'electron-builder --win portable --x64 --publish never');
      assert.equal(pkg.scripts['dist:win'], 'electron-builder --win portable --x64 --publish never');
      assert.deepEqual(pkg.build.win.target, ['portable']);
      assert.equal(pkg.build.win.signAndEditExecutable, false);
      assert.equal(pkg.build.win.artifactName, `Zephyr-${product}-\${version}-win-\${arch}.\${ext}`);
      assert.equal(pkg.build.artifactName, `Zephyr-${product}-\${version}-win-\${arch}.\${ext}`);

      const lock = JSON.parse(fs.readFileSync(path.join(outDir, 'package-lock.json'), 'utf8'));
      assert.equal(lock.version, '1.2.3-rc.4');
      assert.equal(lock.packages[''].version, '1.2.3-rc.4');
    }

    // Default version when ZEPHYR_RELEASE_VERSION is unset
    delete process.env.ZEPHYR_RELEASE_VERSION;
    const defDir = path.join(tmp, 'default-foundry');
    const defRes = prepare.prepareProduct('foundry', { outDir: defDir });
    assert.equal(defRes.version, '1.0.0');
    assert.equal(JSON.parse(fs.readFileSync(path.join(defDir, 'package.json'), 'utf8')).version, '1.0.0');

    // Invalid ZEPHYR_RELEASE_VERSION fails closed
    process.env.ZEPHYR_RELEASE_VERSION = '1.0.0; rm -rf /';
    assert.throws(() => prepare.prepareProduct('foundry', { outDir: path.join(tmp, 'bad') }), /Invalid ZEPHYR_RELEASE_VERSION/);
  } finally {
    if (prevEnv === undefined) delete process.env.ZEPHYR_RELEASE_VERSION;
    else process.env.ZEPHYR_RELEASE_VERSION = prevEnv;
    rmrf(tmp);
  }
});

test('desktop/main.cjs live functional probe snippets pass against real Foundry, Dimension, and Reality runtimes', () => {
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
    process: { platform: 'linux', env: {} }
  });
  const { buildFunctionalProbeSnippet, PRODUCT_SMOKE_SPECS } = mod.exports;
  assert(PRODUCT_SMOKE_SPECS.foundry.globals.includes('FoundrySlicer'), 'Foundry smoke spec must require FoundrySlicer');

  // Foundry live functional check
  const foundryCtx = {
    FoundryCore: require(path.join(ROOT, 'foundry', 'core.js')),
    EnclosureMesh: require(path.join(ROOT, 'foundry', 'enclosure-mesh.js')),
    FoundryFabrication: require(path.join(ROOT, 'foundry', 'fabrication.js')),
    FoundrySlicer: require(path.join(ROOT, 'foundry', 'slicer.js'))
  };
  foundryCtx.globalThis = foundryCtx;
  const fRes = vm.runInNewContext(buildFunctionalProbeSnippet('foundry'), foundryCtx);
  assert.equal(fRes.ok, true, `Foundry functional check failed: ${JSON.stringify(fRes)}`);
  assert.equal(fRes.watertight, true);
  assert(fRes.stlBytes > 84);

  // Dimension live functional check
  const dimCtx = {
    DimensionCore: require(path.join(ROOT, 'dimension', 'core.js')),
    DimensionExport: require(path.join(ROOT, 'dimension', 'export.js'))
  };
  dimCtx.globalThis = dimCtx;
  const dRes = vm.runInNewContext(buildFunctionalProbeSnippet('dimension'), dimCtx);
  assert.equal(dRes.ok, true, `Dimension functional check failed: ${JSON.stringify(dRes)}`);
  assert.equal(dRes.hasStrictSha256Csp, true);

  // Reality live functional check
  const realCtx = {
    RealityCore: require(path.join(ROOT, 'reality', 'core.js')),
    RealityIntegrators: require(path.join(ROOT, 'reality', 'integrators.js')),
    RealityVerification: require(path.join(ROOT, 'reality', 'verification.js'))
  };
  realCtx.globalThis = realCtx;
  const rRes = vm.runInNewContext(buildFunctionalProbeSnippet('reality'), realCtx);
  assert.equal(rRes.ok, true, `Reality functional check failed: ${JSON.stringify(rRes)}`);
  assert(Number.isFinite(rRes.energyDrift) && rRes.energyDrift < 0.05);

  // Negative: missing globals returns ok:false
  const emptyCtx = {};
  emptyCtx.globalThis = emptyCtx;
  assert.equal(vm.runInNewContext(buildFunctionalProbeSnippet('foundry'), emptyCtx).ok, false);
  assert.equal(vm.runInNewContext(buildFunctionalProbeSnippet('dimension'), emptyCtx).ok, false);
  assert.equal(vm.runInNewContext(buildFunctionalProbeSnippet('reality'), emptyCtx).ok, false);

  // validateSmokeReport rejects product mismatch in functionalCheck
  const baseReport = {
    product: 'foundry',
    passed: true,
    windowCreated: true,
    didFinishLoad: true,
    readyState: 'complete',
    domReadyTextLength: 100,
    consoleErrors: [],
    didFailLoadErrors: [],
    renderProcessGone: null,
    unresponsive: false,
    missingGlobals: [],
    missingSelectors: [],
    missingLocalScripts: [],
    functionalCheck: fRes,
    offlineBlocking: {
      handlerAllBlocked: true,
      rendererFetchBlocked: true,
      probeInterceptedByWebRequest: true,
      allBlocked: true,
      blockedRequestsObserved: [smoke.OFFLINE_PROBE_URL]
    }
  };
  assert.doesNotThrow(() => smoke.validateSmokeReport(baseReport, 'foundry'));
  assert.throws(() => smoke.validateSmokeReport({ ...baseReport, functionalCheck: { ...fRes, product: 'dimension' } }, 'foundry'), /mismatch/i);
});

test('generate-release-checksums.cjs generates deterministic sums/manifest, passes --verify, and fails on tamper/symlink/empty/subdir', () => {
  const tmp = makeTempDir('zephyr-rel-sums-');
  const scriptPath = path.join(ROOT, 'scripts', 'generate-release-checksums.cjs');
  try {
    const dir = path.join(tmp, 'assets');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'Zephyr-reality-1.0.0-win-x64.exe'), 'mock-reality-binary-payload');
    fs.writeFileSync(path.join(dir, 'Zephyr-foundry-1.0.0-win-x64.exe'), 'mock-foundry-binary-payload');
    fs.writeFileSync(path.join(dir, 'LICENSE'), 'MIT License\n');

    const genCli = spawnSync(
      process.execPath,
      [scriptPath, dir, '--version', '1.0.0', '--tag', 'v1.0.0', '--commit', 'a'.repeat(40)],
      { encoding: 'utf8' }
    );
    assert.equal(genCli.status, 0, `Generator CLI failed: ${genCli.stderr}`);

    const sumsText = fs.readFileSync(path.join(dir, 'SHA256SUMS.txt'), 'utf8');
    const lines = sumsText.trim().split('\n');
    assert.equal(lines.length, 3);
    // Deterministic ASCII basename sort: LICENSE, Zephyr-foundry-..., Zephyr-reality-...
    assert(lines[0].endsWith('  LICENSE'));
    assert(lines[1].endsWith('  Zephyr-foundry-1.0.0-win-x64.exe'));
    assert(lines[2].endsWith('  Zephyr-reality-1.0.0-win-x64.exe'));

    const expectedFoundryHash = crypto.createHash('sha256').update('mock-foundry-binary-payload').digest('hex');
    assert.equal(lines[1], `${expectedFoundryHash}  Zephyr-foundry-1.0.0-win-x64.exe`);

    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'release-manifest.json'), 'utf8'));
    assert.equal(manifest.version, '1.0.0');
    assert.equal(manifest.tag, 'v1.0.0');
    assert.equal(manifest.fileCount, 3);

    // --verify passes on untampered directory
    const verOk = spawnSync(process.execPath, [scriptPath, dir, '--verify'], { encoding: 'utf8' });
    assert.equal(verOk.status, 0, `Verify CLI should pass: ${verOk.stderr}`);

    // NEGATIVE: 1-byte tamper causes --verify to fail
    fs.writeFileSync(path.join(dir, 'Zephyr-foundry-1.0.0-win-x64.exe'), 'mock-foundry-binary-payloaX');
    const verTamper = spawnSync(process.execPath, [scriptPath, dir, '--verify'], { encoding: 'utf8' });
    assert.notEqual(verTamper.status, 0, 'Tampered file must fail --verify');
    assert(/mismatch/i.test(verTamper.stderr));
    // Restore
    fs.writeFileSync(path.join(dir, 'Zephyr-foundry-1.0.0-win-x64.exe'), 'mock-foundry-binary-payload');

    // NEGATIVE: Symlink in release directory is rejected during generation
    const symDir = path.join(tmp, 'sym-assets');
    fs.mkdirSync(symDir, { recursive: true });
    const outside = path.join(tmp, 'outside.txt');
    fs.writeFileSync(outside, 'secret');
    fs.symlinkSync(outside, path.join(symDir, 'evil.exe'));
    assert.throws(() => checksums.generateChecksums(symDir), /symlink/i);

    // NEGATIVE: Empty file is rejected
    const emptyDir = path.join(tmp, 'empty-assets');
    fs.mkdirSync(emptyDir, { recursive: true });
    fs.writeFileSync(path.join(emptyDir, 'empty.exe'), '');
    assert.throws(() => checksums.generateChecksums(emptyDir), /empty file/i);

    // NEGATIVE: Subdirectory is rejected
    const subDir = path.join(tmp, 'sub-assets');
    fs.mkdirSync(path.join(subDir, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(subDir, 'ok.txt'), 'ok');
    assert.throws(() => checksums.generateChecksums(subDir), /subdirectory/i);

    // AUD-PR46-001 NEGATIVE: Filenames with control chars (\n, \r) or leading/trailing whitespace rejected
    assert.equal(typeof checksums.assertSafeFilename, 'function', 'assertSafeFilename must be exported');
    for (const badName of ['evil\nfile.exe', 'evil\rfile.exe', ' leading.exe', 'trailing.exe ', 'has space.exe', '.', '..']) {
      assert.throws(() => checksums.assertSafeFilename(badName), /unsafe|invalid/i, `Expected assertSafeFilename(${JSON.stringify(badName)}) to throw`);
    }

    // AUD-PR46-002 NEGATIVE (a): Extra unlisted file in dir fails verifyChecksums
    const extraPath = path.join(dir, 'extra-unlisted.exe');
    fs.writeFileSync(extraPath, 'unlisted-payload');
    assert.throws(() => checksums.verifyChecksums(dir), /unlisted|unexpected/i);
    fs.unlinkSync(extraPath);

    // AUD-PR46-002 NEGATIVE (b): Extra symlink or subdirectory in dir fails verifyChecksums
    const extraSym = path.join(dir, 'sneaky-link.exe');
    fs.symlinkSync(outside, extraSym);
    assert.throws(() => checksums.verifyChecksums(dir), /symlink/i);
    fs.unlinkSync(extraSym);
    const extraSub = path.join(dir, 'sneaky-sub');
    fs.mkdirSync(extraSub);
    assert.throws(() => checksums.verifyChecksums(dir), /subdirectory/i);
    fs.rmdirSync(extraSub);

    // AUD-PR46-002 NEGATIVE (c): Duplicate filename entry in release-manifest.json fails verifyChecksums
    const manifestPath = path.join(dir, 'release-manifest.json');
    const origManifestText = fs.readFileSync(manifestPath, 'utf8');
    const dupManifest = JSON.parse(origManifestText);
    dupManifest.files = [dupManifest.files[0], { ...dupManifest.files[0] }, dupManifest.files[1]];
    fs.writeFileSync(manifestPath, JSON.stringify(dupManifest, null, 2));
    assert.throws(() => checksums.verifyChecksums(dir), /duplicate/i);
    fs.writeFileSync(manifestPath, origManifestText);
    assert.equal(checksums.verifyChecksums(dir).ok, true);

    // SEC-R3-001 NEGATIVE: live and dangling symlinks for SHA256SUMS.txt and release-manifest.json
    // must be rejected in BOTH generateChecksums and verifyChecksums
    const secDir = path.join(tmp, 'sec-r3-001');
    fs.mkdirSync(secDir, { recursive: true });
    fs.writeFileSync(path.join(secDir, 'artifact.bin'), 'real-release-binary');
    const victimFile = path.join(tmp, 'victim.txt');
    fs.writeFileSync(victimFile, 'untouched-victim');
    const danglingTarget = path.join(tmp, 'does-not-exist.txt');

    // 1. Live symlinked SHA256SUMS.txt rejected by generateChecksums (no overwrite of victim)
    fs.symlinkSync(victimFile, path.join(secDir, 'SHA256SUMS.txt'));
    assert.throws(() => checksums.generateChecksums(secDir), /symlink/i);
    assert.equal(fs.readFileSync(victimFile, 'utf8'), 'untouched-victim', 'Victim file must not be overwritten via symlinked SHA256SUMS.txt');
    fs.unlinkSync(path.join(secDir, 'SHA256SUMS.txt'));

    // 2. Live symlinked release-manifest.json rejected by generateChecksums (no overwrite of victim)
    fs.symlinkSync(victimFile, path.join(secDir, 'release-manifest.json'));
    assert.throws(() => checksums.generateChecksums(secDir), /symlink/i);
    assert.equal(fs.readFileSync(victimFile, 'utf8'), 'untouched-victim', 'Victim file must not be overwritten via symlinked release-manifest.json');
    fs.unlinkSync(path.join(secDir, 'release-manifest.json'));

    // 3. Dangling symlinked SHA256SUMS.txt rejected by generateChecksums and verifyChecksums
    fs.symlinkSync(danglingTarget, path.join(secDir, 'SHA256SUMS.txt'));
    assert.throws(() => checksums.generateChecksums(secDir), /symlink/i);
    assert.throws(() => checksums.verifyChecksums(secDir), /symlink/i);
    fs.unlinkSync(path.join(secDir, 'SHA256SUMS.txt'));

    // 4. Generate valid checksums, then replace release-manifest.json with dangling symlink -> verifyChecksums must reject
    checksums.generateChecksums(secDir);
    fs.unlinkSync(path.join(secDir, 'release-manifest.json'));
    fs.symlinkSync(danglingTarget, path.join(secDir, 'release-manifest.json'));
    assert.throws(() => checksums.verifyChecksums(secDir), /symlink/i);
    fs.unlinkSync(path.join(secDir, 'release-manifest.json'));

    // 5. Dangling symlinked release-manifest.json also rejected by generateChecksums
    fs.symlinkSync(danglingTarget, path.join(secDir, 'release-manifest.json'));
    assert.throws(() => checksums.generateChecksums(secDir), /symlink/i);
    fs.unlinkSync(path.join(secDir, 'release-manifest.json'));
  } finally {
    rmrf(tmp);
  }
});

test('Static security & policy audit of .github/workflows/zephyr-release.yml', () => {
  const wfPath = path.join(ROOT, '.github', 'workflows', 'zephyr-release.yml');
  assert(fs.existsSync(wfPath), 'Missing .github/workflows/zephyr-release.yml');
  const yml = fs.readFileSync(wfPath, 'utf8');

  // Every uses: line must be pinned to a 40-char hex commit SHA
  const usesMatches = [...yml.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map(m => m[1]);
  assert(usesMatches.length >= 4, `Expected >=4 GitHub Actions uses: entries, found ${usesMatches.length}`);
  for (const ref of usesMatches) {
    assert(
      /^[^@]+@[0-9a-f]{40}$/.test(ref),
      `Unpinned Action in zephyr-release.yml (must be 40-char commit SHA): ${ref}`
    );
  }

  // Required preflight, smoke, checksum, and zero-cost invariants
  assert(yml.includes('phase5Authorized'), 'Workflow must enforce phase5Authorized preflight check');
  assert(yml.includes('verify-progress-accounting.cjs --require-full-history'), 'Workflow must run full-history progress accounting');
  assert(yml.includes('verify-governance-sync.cjs'), 'Workflow must run governance sync check');
  assert(yml.includes('audit-compliance.cjs'), 'Workflow must run compliance audit');
  assert(yml.includes('desktop/packaged-smoke.cjs'), 'Workflow must run live packaged-smoke.cjs');
  assert(yml.includes('scripts/generate-release-checksums.cjs'), 'Workflow must generate SHA-256 checksums');
  assert(yml.includes('--verify'), 'Workflow must verify generated checksums');
  assert(yml.includes("CSC_IDENTITY_AUTO_DISCOVERY: 'false'"), 'Workflow must disable paid code-signing auto-discovery');

  // AUD-PR46-003 / ARB-PR46-P2-001: Least-privilege permissions (top-level contents: read, write only on publish-release)
  const beforeJobs = yml.split(/^jobs:/m)[0];
  assert(/permissions:\s*\n\s+contents:\s*read\b/.test(beforeJobs), 'Top-level workflow permissions must be contents: read');
  assert(!/contents:\s*write\b/.test(beforeJobs), 'Top-level workflow permissions must NOT grant contents: write');
  const publishJobSection = yml.split(/^\s{2}publish-release:/m)[1] || '';
  assert(/permissions:\s*\n\s+contents:\s*write\b/.test(publishJobSection), 'publish-release job must scope permissions: contents: write');

  // AUD-PR46-003: Pass preflight outputs to generate-release-checksums.cjs via env (no inline ${{ needs.preflight.outputs.* }} in run:)
  const checksumStep = yml.split(/Generate deterministic SHA256SUMS\.txt/)[1]?.split(/- name:/)[0] || '';
  assert(!/\$\{\{\s*needs\.preflight\.outputs\./.test(checksumStep.split(/run:/)[1] || ''), 'generate-release-checksums.cjs run: must use env vars instead of inline ${{ needs.preflight.outputs.* }}');

  // AUD-PR46-004: gh release create must pin --target "$GITHUB_SHA"
  assert(yml.includes('--target "$GITHUB_SHA"'), 'gh release create must pass --target "$GITHUB_SHA"');

  // AUD-PR46-005: Strict semver tag regex in workflow rejects empty prerelease identifiers like v1.0.0-..
  assert(yml.includes('[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*'), 'Workflow tag regex must reject empty dotted prerelease segments');

  // Zero paid signing secrets
  for (const forbiddenSecret of ['CSC_LINK', 'CSC_KEY_PASSWORD', 'WIN_CSC_LINK', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD']) {
    assert(!yml.includes(forbiddenSecret), `Workflow must not reference paid signing secret ${forbiddenSecret}`);
  }
});

test('SEC-R2-001 falsification: prepareProduct rejects symlinked source assets and escaping canonical paths', () => {
  const tmp = makeTempDir('zephyr-sec-r2-001-');
  try {
    const fakeRepo = path.join(tmp, 'repo');
    const fakeDesktop = path.join(fakeRepo, 'desktop');
    const outDir = path.join(tmp, 'out');
    const outsideSecret = path.join(tmp, 'outside-secret.txt');
    fs.writeFileSync(outsideSecret, 'TOP_SECRET', 'utf8');

    // Copy minimal desktop files and reality files into fakeRepo
    fs.mkdirSync(fakeDesktop, { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'desktop', 'main.cjs'), path.join(fakeDesktop, 'main.cjs'));
    fs.copyFileSync(path.join(ROOT, 'desktop', 'after-pack.cjs'), path.join(fakeDesktop, 'after-pack.cjs'));
    fs.copyFileSync(path.join(ROOT, 'desktop', 'README.md'), path.join(fakeDesktop, 'README.md'));
    fs.copyFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), path.join(fakeRepo, 'THIRD_PARTY_NOTICES.md'));

    for (const rel of prepare.getProductAssets('dimension')) {
      const src = path.join(ROOT, 'dimension', rel);
      const dst = path.join(fakeRepo, 'dimension', rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }

    // Replace one asset with a symlink pointing outside repoRoot
    const targetAsset = path.join(fakeRepo, 'dimension', 'LICENSE');
    fs.unlinkSync(targetAsset);
    fs.symlinkSync(outsideSecret, targetAsset);

    assert.throws(
      () => prepare.prepareProduct('dimension', { repoRoot: fakeRepo, desktopDir: fakeDesktop, outDir, version: '1.0.0' }),
      /symlink/i,
      'prepareProduct must reject symlinked source assets before copying'
    );
    assert.equal(fs.existsSync(path.join(outDir, 'LICENSE')), false, 'Symlinked outside secret must not be copied into outDir');
  } finally {
    rmrf(tmp);
  }
});

test('SEC-R2-002 falsification: after-pack.cjs rejects path traversal in productFilename/executableName/name', () => {
  const afterPack = require('./after-pack.cjs');
  const tmp = makeTempDir('zephyr-sec-r2-002-');
  try {
    const appOutDir = path.join(tmp, 'win-unpacked');
    fs.mkdirSync(appOutDir, { recursive: true });

    const badNames = ['../evil', '..\\evil', 'sub/evil', 'sub\\evil', '..'];
    for (const bad of badNames) {
      assert.throws(
        () => afterPack.resolveTargetBinary({
          electronPlatformName: 'win32',
          appOutDir,
          packager: { appInfo: { productFilename: bad, name: 'ok' }, executableName: 'ok' }
        }),
        /invalid|traversal|escape|separator/i,
        `resolveTargetBinary(win32) must reject ${JSON.stringify(bad)}`
      );
      assert.throws(
        () => afterPack.resolveTargetBinary({
          electronPlatformName: 'linux',
          appOutDir,
          packager: { appInfo: { productFilename: 'ok', name: 'ok' }, executableName: bad }
        }),
        /invalid|traversal|escape|separator/i,
        `resolveTargetBinary(linux) must reject executableName=${JSON.stringify(bad)}`
      );
      assert.throws(
        () => afterPack.resolveResourcesDir({
          electronPlatformName: 'darwin',
          appOutDir,
          packager: { appInfo: { productFilename: bad } }
        }),
        /invalid|traversal|escape|separator/i,
        `resolveResourcesDir(darwin) must reject ${JSON.stringify(bad)}`
      );
      assert.throws(
        () => afterPack.resolveDarwinExecutable({
          electronPlatformName: 'darwin',
          appOutDir,
          packager: { appInfo: { productFilename: bad } }
        }),
        /invalid|traversal|escape|separator/i,
        `resolveDarwinExecutable must reject ${JSON.stringify(bad)}`
      );
    }
  } finally {
    rmrf(tmp);
  }
});

test('ARB-CR1-002 falsification: after-pack.cjs rejects symlinked binaries, app bundles, and darwin executables', async () => {
  const afterPack = require('./after-pack.cjs');
  const tmp = makeTempDir('zephyr-arb-cr1-002-');
  try {
    const appOutDir = path.join(tmp, 'out');
    const outsideFile = path.join(tmp, 'outside-bin');
    const outsideDir = path.join(tmp, 'outside-app');
    fs.mkdirSync(appOutDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(outsideFile, 'outside');

    // Symlinked win32 .exe
    const winSym = path.join(appOutDir, 'Zephyr.exe');
    fs.symlinkSync(outsideFile, winSym);
    assert.throws(
      () => afterPack.resolveTargetBinary({ electronPlatformName: 'win32', appOutDir, packager: { appInfo: { productFilename: 'Zephyr' } } }),
      /symlink/i,
      'win32 symlinked binary must be rejected'
    );
    fs.unlinkSync(winSym);

    // Symlinked darwin .app bundle
    const appSym = path.join(appOutDir, 'Zephyr.app');
    fs.symlinkSync(outsideDir, appSym, 'dir');
    assert.throws(
      () => afterPack.resolveTargetBinary({ electronPlatformName: 'darwin', appOutDir, packager: { appInfo: { productFilename: 'Zephyr' } } }),
      /symlink/i,
      'darwin symlinked .app bundle must be rejected'
    );
    fs.unlinkSync(appSym);

    // Symlinked darwin executable inside real .app bundle
    const macosDir = path.join(appOutDir, 'Zephyr.app', 'Contents', 'MacOS');
    fs.mkdirSync(macosDir, { recursive: true });
    fs.symlinkSync(outsideFile, path.join(macosDir, 'Zephyr'));
    assert.throws(
      () => afterPack.resolveDarwinExecutable({ electronPlatformName: 'darwin', appOutDir, packager: { appInfo: { productFilename: 'Zephyr' } } }),
      /symlink/i,
      'darwin symlinked executable must be rejected'
    );
  } finally {
    rmrf(tmp);
  }
});

test('SEC-R8-003 falsification: verifyNoWaivedPackagesInResources fails closed on symlinked directories inside resources/app.asar.unpacked', () => {
  const afterPack = require('./after-pack.cjs');
  const tmp = makeTempDir('zephyr-sec-r8-003-');
  try {
    const resourcesDir = path.join(tmp, 'resources');
    const unpackedDir = path.join(resourcesDir, 'app.asar.unpacked');
    const outsideDir = path.join(tmp, 'outside-waived');
    fs.mkdirSync(unpackedDir, { recursive: true });
    fs.mkdirSync(path.join(outsideDir, 'node_modules', 'tar'), { recursive: true });
    fs.writeFileSync(path.join(outsideDir, 'node_modules', 'tar', 'index.js'), 'module.exports = {};\n', 'utf8');

    // Build minimal valid ASAR header
    const jsonBuf = Buffer.from(JSON.stringify({ files: { 'main.cjs': { size: 10, offset: '0' } } }), 'utf8');
    const paddedLen = (jsonBuf.length + 3) & ~3;
    const header = Buffer.alloc(16 + paddedLen);
    header.writeUInt32LE(4, 0);
    header.writeUInt32LE(paddedLen + 8, 4);
    header.writeUInt32LE(paddedLen + 4, 8);
    header.writeUInt32LE(jsonBuf.length, 12);
    jsonBuf.copy(header, 16);
    fs.writeFileSync(path.join(resourcesDir, 'app.asar'), header);

    // Symlink a directory containing node_modules/tar/index.js inside app.asar.unpacked
    fs.symlinkSync(outsideDir, path.join(unpackedDir, 'linked-vendor'), 'dir');

    assert.throws(
      () => afterPack.verifyNoWaivedPackagesInResources(resourcesDir),
      /symlink/i,
      'verifyNoWaivedPackagesInResources must reject symlinked directories inside resources/app.asar.unpacked'
    );
  } finally {
    rmrf(tmp);
  }
});

test('SEC-R9-001 falsification: readAsarFileList and verifyNoWaivedPackagesInResources fail closed on symlinked app.asar and symlinked resourcesDir', () => {
  const afterPack = require('./after-pack.cjs');
  const tmp = makeTempDir('zephyr-sec-r9-001-');
  try {
    // Build a minimal valid ASAR archive outside the resources directory
    const outsideDir = path.join(tmp, 'outside');
    fs.mkdirSync(outsideDir, { recursive: true });
    const jsonBuf = Buffer.from(JSON.stringify({ files: { 'main.cjs': { size: 10, offset: '0' } } }), 'utf8');
    const paddedLen = (jsonBuf.length + 3) & ~3;
    const header = Buffer.alloc(16 + paddedLen);
    header.writeUInt32LE(4, 0);
    header.writeUInt32LE(paddedLen + 8, 4);
    header.writeUInt32LE(paddedLen + 4, 8);
    header.writeUInt32LE(jsonBuf.length, 12);
    jsonBuf.copy(header, 16);
    const outsideAsar = path.join(outsideDir, 'app.asar');
    fs.writeFileSync(outsideAsar, header);

    // (a) Symlinked resources/app.asar pointing to valid ASAR outside
    const resWithSymAsar = path.join(tmp, 'resources-sym-asar');
    fs.mkdirSync(resWithSymAsar, { recursive: true });
    const symAsarPath = path.join(resWithSymAsar, 'app.asar');
    fs.symlinkSync(outsideAsar, symAsarPath);

    assert.throws(
      () => afterPack.readAsarFileList(symAsarPath),
      /symlink/i,
      'readAsarFileList must reject symlinked app.asar'
    );
    assert.throws(
      () => afterPack.verifyNoWaivedPackagesInResources(resWithSymAsar),
      /symlink/i,
      'verifyNoWaivedPackagesInResources must reject symlinked resources/app.asar'
    );

    // (b) Symlinked resources/ directory pointing to valid resources directory outside
    const symResourcesDir = path.join(tmp, 'resources-symlink');
    fs.symlinkSync(outsideDir, symResourcesDir, 'dir');

    assert.throws(
      () => afterPack.verifyNoWaivedPackagesInResources(symResourcesDir),
      /symlink/i,
      'verifyNoWaivedPackagesInResources must reject symlinked resources directory'
    );
  } finally {
    rmrf(tmp);
  }
});

test('SEC-R8-005 falsification: verifyChecksums rejects tampered schemaVersion, algorithm, and fileCount in release-manifest.json', () => {
  const tmp = makeTempDir('zephyr-sec-r8-005-');
  try {
    const dir = path.join(tmp, 'release');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'zephyr-foundry-1.0.0-win-x64.zip'), 'mock-zip-content', 'utf8');
    checksums.generateChecksums(dir, { version: '1.0.0', tag: 'v1.0.0', commit: 'a'.repeat(40) });
    assert.equal(checksums.verifyChecksums(dir).ok, true);

    const manifestPath = path.join(dir, 'release-manifest.json');
    const origManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    for (const [field, badVal, pattern] of [
      ['schemaVersion', 2, /schemaVersion/i],
      ['algorithm', 'md5', /algorithm/i],
      ['fileCount', 99, /fileCount/i]
    ]) {
      const tampered = { ...origManifest, [field]: badVal };
      fs.writeFileSync(manifestPath, JSON.stringify(tampered, null, 2) + '\n', 'utf8');
      assert.throws(
        () => checksums.verifyChecksums(dir),
        pattern,
        `verifyChecksums must reject tampered release-manifest.json ${field}=${JSON.stringify(badVal)}`
      );
    }
  } finally {
    rmrf(tmp);
  }
});

test('SEC-R11-001 falsification: verifyChecksums rejects missing explicit manifest and parseCliArgs rejects missing flag values', () => {
  const tmp = makeTempDir('zephyr-sec-r11-001-');
  try {
    const dir = path.join(tmp, 'release');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'zephyr-foundry-1.0.0-win-x64.zip'), 'mock-zip-content', 'utf8');
    checksums.generateChecksums(dir, { version: '1.0.0', tag: 'v1.0.0', commit: 'a'.repeat(40) });

    const missingManifest = path.join(tmp, 'does-not-exist-manifest.json');
    assert.throws(
      () => checksums.verifyChecksums(dir, { manifest: missingManifest }),
      /Missing manifest file/i,
      'verifyChecksums must throw when explicit options.manifest does not exist'
    );

    for (const flag of ['--manifest', '--sums', '--out-sums', '--out-manifest', '--version', '--tag', '--commit']) {
      assert.throws(
        () => checksums.parseCliArgs(['node', 's', dir, '--verify', flag]),
        /missing|requires/i,
        `parseCliArgs must throw when ${flag} lacks a value`
      );
      assert.throws(
        () => checksums.parseCliArgs(['node', 's', dir, flag, '--verify']),
        /missing|requires/i,
        `parseCliArgs must throw when ${flag} is followed by another flag`
      );
    }
  } finally {
    rmrf(tmp);
  }
});

test('SEC-R14-001 falsification: readAsarFileList and verifyNoWaivedPackagesInResources reject ASAR internal symlink entries (child.link)', () => {
  const afterPack = require('./after-pack.cjs');
  const tmp = makeTempDir('zephyr-sec-r14-001-');
  try {
    const buildAsar = (treeObj) => {
      const jsonBuf = Buffer.from(JSON.stringify(treeObj), 'utf8');
      const paddedLen = (jsonBuf.length + 3) & ~3;
      const header = Buffer.alloc(16 + paddedLen + 1);
      header.writeUInt32LE(4, 0);
      header.writeUInt32LE(paddedLen + 8, 4);
      header.writeUInt32LE(paddedLen + 4, 8);
      header.writeUInt32LE(jsonBuf.length, 12);
      jsonBuf.copy(header, 16);
      return header;
    };

    // Case 1: Top-level ASAR internal symlink entry
    const resDir1 = path.join(tmp, 'res1');
    fs.mkdirSync(resDir1, { recursive: true });
    const asar1 = path.join(resDir1, 'app.asar');
    fs.writeFileSync(asar1, buildAsar({
      files: {
        'index.html': { size: 1, offset: '0' },
        escape: { link: '../../../etc/passwd' }
      }
    }));

    assert.throws(
      () => afterPack.readAsarFileList(asar1),
      /symlink|link/i,
      'SEC-R14-001: readAsarFileList must reject top-level ASAR internal symlink entry'
    );
    assert.throws(
      () => afterPack.verifyNoWaivedPackagesInResources(resDir1),
      /symlink|link/i,
      'SEC-R14-001: verifyNoWaivedPackagesInResources must reject top-level ASAR internal symlink entry'
    );

    // Case 2: Nested ASAR internal symlink entry
    const resDir2 = path.join(tmp, 'res2');
    fs.mkdirSync(resDir2, { recursive: true });
    const asar2 = path.join(resDir2, 'app.asar');
    fs.writeFileSync(asar2, buildAsar({
      files: {
        'index.html': { size: 1, offset: '0' },
        assets: { files: { sneaky: { link: '../../outside' } } }
      }
    }));

    assert.throws(
      () => afterPack.verifyNoWaivedPackagesInResources(resDir2),
      /symlink|link/i,
      'SEC-R14-001: verifyNoWaivedPackagesInResources must reject nested ASAR internal symlink entry'
    );
  } finally {
    rmrf(tmp);
  }
});

test('PR73 Advisory C falsification: readAsarFileList and verifyNoWaivedPackagesInResources fail closed when root ASAR header lacks a plain-object files map', () => {
  const afterPack = require('./after-pack.cjs');
  const tmp = makeTempDir('zephyr-adv-c-asar-');
  try {
    const buildAsar = (treeObj) => {
      const jsonBuf = Buffer.from(JSON.stringify(treeObj), 'utf8');
      const paddedLen = (jsonBuf.length + 3) & ~3;
      const header = Buffer.alloc(16 + paddedLen + 1);
      header.writeUInt32LE(4, 0);
      header.writeUInt32LE(paddedLen + 8, 4);
      header.writeUInt32LE(paddedLen + 4, 8);
      header.writeUInt32LE(jsonBuf.length, 12);
      jsonBuf.copy(header, 16);
      return header;
    };

    const badRoots = [{}, null, [], { files: null }, { files: [] }, { files: 'not-an-object' }];
    for (let i = 0; i < badRoots.length; i++) {
      const resDir = path.join(tmp, `res-${i}`);
      fs.mkdirSync(resDir, { recursive: true });
      const asarPath = path.join(resDir, 'app.asar');
      fs.writeFileSync(asarPath, buildAsar(badRoots[i]));

      assert.throws(
        () => afterPack.readAsarFileList(asarPath),
        /Invalid ASAR header: missing files object/i,
        `Advisory C: readAsarFileList must fail closed for root=${JSON.stringify(badRoots[i])}`
      );
      assert.throws(
        () => afterPack.verifyNoWaivedPackagesInResources(resDir),
        /Invalid ASAR header: missing files object/i,
        `Advisory C: verifyNoWaivedPackagesInResources must fail closed for root=${JSON.stringify(badRoots[i])}`
      );
    }
  } finally {
    rmrf(tmp);
  }
});

test('SEC-PR73-R3-005 / ARB-PR73-R3-004 falsification: readAsarFileList validates all 4 Pickle header uint32s, rejects any own link property, non-plain children, and >64 nesting depth', () => {
  const afterPack = require('./after-pack.cjs');
  const tmp = makeTempDir('zephyr-sec-pr73-r3-005-');
  try {
    const buildValidAsar = (treeObj) => {
      const jsonBuf = Buffer.from(JSON.stringify(treeObj), 'utf8');
      const paddedLen = jsonBuf.length + ((4 - (jsonBuf.length % 4)) % 4);
      const header = Buffer.alloc(16 + paddedLen);
      header.writeUInt32LE(4, 0);
      header.writeUInt32LE(paddedLen + 8, 4);
      header.writeUInt32LE(paddedLen + 4, 8);
      header.writeUInt32LE(jsonBuf.length, 12);
      jsonBuf.copy(header, 16);
      return header;
    };

    // Baseline valid ASAR succeeds
    const validPath = path.join(tmp, 'valid.asar');
    fs.writeFileSync(validPath, buildValidAsar({ files: { 'index.html': { size: 1, offset: '0' }, sub: { files: { 'a.js': { size: 2, offset: '1' } } } } }));
    const validList = afterPack.readAsarFileList(validPath);
    assert.deepEqual(validList, ['index.html', 'sub', 'sub/a.js']);

    // 1. Corrupt Pickle header fields
    const baseValid = buildValidAsar({ files: { 'index.html': { size: 1, offset: '0' } } });
    const corruptCases = [
      { name: 'p0 !== 4', mutate: (b) => b.writeUInt32LE(5, 0) },
      { name: 'p2 !== p1 - 4', mutate: (b) => b.writeUInt32LE(b.readUInt32LE(4) - 8, 8) },
      { name: 'headerPickleSize > buf.length', mutate: (b) => { b.writeUInt32LE(999999, 4); b.writeUInt32LE(999995, 8); } },
      { name: 'paddedJsonLen mismatch (jsonLen - 4)', mutate: (b) => { b.writeUInt32LE(b.readUInt32LE(12) - 4, 12); } },
      { name: 'non-4-byte-aligned payloadPickleSize', mutate: (b) => { b.writeUInt32LE(13, 4); b.writeUInt32LE(9, 8); b.writeUInt32LE(5, 12); } }
    ];
    for (const c of corruptCases) {
      const mut = Buffer.from(baseValid);
      c.mutate(mut);
      const p = path.join(tmp, `corrupt-${c.name.replace(/[^a-z0-9]+/gi, '_')}.asar`);
      fs.writeFileSync(p, mut);
      assert.throws(
        () => afterPack.readAsarFileList(p),
        /Invalid ASAR pickle header bounds/i,
        `SEC-PR73-R3-005: readAsarFileList must reject ${c.name}`
      );
    }

    // 2. Own 'link' property regardless of value (null, false, 0, '', { toString: null })
    for (const [idx, badLink] of [null, false, 0, '', { toString: null }].entries()) {
      const p = path.join(tmp, `link-${idx}.asar`);
      fs.writeFileSync(p, buildValidAsar({ files: { escape: { link: badLink } } }));
      assert.throws(
        () => afterPack.readAsarFileList(p),
        err => !(err instanceof TypeError) && /ASAR internal symlink entry not permitted/i.test(err.message),
        `SEC-PR73-R3-005: readAsarFileList must reject own link=${JSON.stringify(badLink)} without TypeError`
      );
    }

    // 3. Non-plain-object child entries (null, 123, [])
    for (const [idx, badChild] of [null, 123, []].entries()) {
      const p = path.join(tmp, `badchild-${idx}.asar`);
      fs.writeFileSync(p, buildValidAsar({ files: { bad: badChild } }));
      assert.throws(
        () => afterPack.readAsarFileList(p),
        /Invalid ASAR header entry|plain object/i,
        `SEC-PR73-R3-005: readAsarFileList must reject non-plain child ${JSON.stringify(badChild)}`
      );
    }

    // 4. 70-level deep nesting throws explicit depth error (not RangeError)
    let deep = { files: { 'leaf.txt': { size: 1, offset: '0' } } };
    for (let d = 0; d < 70; d++) {
      deep = { files: { [`d${d}`]: deep } };
    }
    const deepPath = path.join(tmp, 'deep70.asar');
    fs.writeFileSync(deepPath, buildValidAsar(deep));
    assert.throws(
      () => afterPack.readAsarFileList(deepPath),
      err => !(err instanceof RangeError) && /maximum nesting depth/i.test(err.message),
      'SEC-PR73-R3-005: 70-level nested ASAR must fail with maximum nesting depth error (not RangeError)'
    );

    // 5. SEC-PR73-R7-003 / ARB-PR73-R7-010: POSIX FIFO fails immediately (O_NONBLOCK) as non-regular file
    if (process.platform !== 'win32') {
      const { spawnSync } = require('node:child_process');
      const fifoPath = path.join(tmp, 'fifo.asar');
      const mk = spawnSync('mkfifo', [fifoPath], { encoding: 'utf8' });
      if (mk.status === 0) {
        const t0 = performance.now();
        assert.throws(
          () => afterPack.readAsarFileList(fifoPath),
          /regular file/i,
          'SEC-PR73-R7-003: POSIX FIFO must fail closed as non-regular file'
        );
        const elapsed = performance.now() - t0;
        assert.ok(elapsed < 500, `SEC-PR73-R7-003: FIFO rejection must not block (took ${elapsed.toFixed(1)} ms)`);
      }
    }
  } finally {
    rmrf(tmp);
  }
});

console.log(`\nRelease Windows x64 tests finished: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  console.error('Failed tests:', failures.join(', '));
  process.exitCode = 1;
}



