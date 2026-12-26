'use strict';

/**
 * Unit & Security Falsification Tests for Phase 5 Milestone 2 (release-linux-x64):
 * - prepareProduct() Linux AppImage & DEB config, dist:linux script, artifactName, and Windows preservation
 * - desktop/after-pack.cjs Linux ELF binary resolution, fuse hardening, and HD-07 ASAR exclusion
 * - desktop/packaged-smoke.cjs Linux artifact discovery, binary/ASAR resolution, symlink escape rejection,
 *   and live Linux binary smoke runner with temp-dir cleanup
 * - Static security & policy audit of build-linux-x64 and publish-release in .github/workflows/zephyr-release.yml
 * - Documentation completeness in desktop/README.md (AppImage, --appimage-extract, .deb, SHA-256)
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const prepare = require('./prepare.cjs');
const afterPack = require('./after-pack.cjs');
const smoke = require('./packaged-smoke.cjs');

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
  await test('prepareProduct() configures Linux AppImage & DEB targets, dist:linux script, and preserves Windows config', () => {
    const tmp = makeTempDir('zephyr-rel-linux-prep-');
    const prevEnv = process.env.ZEPHYR_RELEASE_VERSION;
    try {
      process.env.ZEPHYR_RELEASE_VERSION = '1.3.0-rc.2';
      for (const product of ['foundry', 'dimension', 'reality']) {
        const outDir = path.join(tmp, product);
        const res = prepare.prepareProduct(product, { outDir });
        assert.equal(res.version, '1.3.0-rc.2');
        assert.equal(res.verification.ok, true);

        const pkg = JSON.parse(fs.readFileSync(path.join(outDir, 'package.json'), 'utf8'));
        assert(typeof pkg.homepage === 'string' && /^https:\/\/\S+/.test(pkg.homepage), `${product} package.json must specify https:// homepage for electron-builder FpmTarget (.deb)`);
        assert.equal(pkg.scripts.dist, 'electron-builder --win portable --x64 --publish never');
        assert.equal(pkg.scripts['dist:win'], 'electron-builder --win portable --x64 --publish never');
        assert.equal(pkg.scripts['dist:linux'], 'electron-builder --linux AppImage deb --x64 --publish never');

        assert.deepEqual(pkg.build.win.target, ['portable']);
        assert.equal(pkg.build.win.signAndEditExecutable, false);
        assert.equal(pkg.build.win.artifactName, `Zephyr-${product}-\${version}-win-\${arch}.\${ext}`);

        assert(pkg.build.linux && typeof pkg.build.linux === 'object', `${product} missing build.linux config`);
        assert.deepEqual(pkg.build.linux.target, ['AppImage', 'deb']);
        assert.equal(pkg.build.linux.category, 'Science');
        assert.equal(pkg.build.linux.maintainer, 'Zephyr Labs <opensource@zephyrlabs.org>');
        assert.equal(pkg.build.linux.synopsis, `${prepare.PRODUCT_NAMES[product]} — Offline Desktop Studio`);
        assert.equal(pkg.build.linux.description, 'Zero-cost, offline-first scientific and engineering studio by Zephyr Labs.');
        assert.equal(pkg.build.linux.artifactName, `Zephyr-${product}-\${version}-linux-\${arch}.\${ext}`);
      }
    } finally {
      if (prevEnv === undefined) delete process.env.ZEPHYR_RELEASE_VERSION;
      else process.env.ZEPHYR_RELEASE_VERSION = prevEnv;
      rmrf(tmp);
    }
  });

  await test('after-pack.cjs resolves Linux ELF binary, hardens Electron fuses, and rejects waived packages in app.asar', async () => {
    const tmp = makeTempDir('zephyr-rel-linux-afterpack-');
    try {
      const appOutDir = path.join(tmp, 'linux-unpacked');
      fs.mkdirSync(path.join(appOutDir, 'resources'), { recursive: true });
      const elfPath = path.join(appOutDir, 'zephyr-foundry');
      fs.writeFileSync(elfPath, Buffer.from('\x7fELFmock-linux-binary'));
      buildSyntheticAsar(path.join(appOutDir, 'resources', 'app.asar'), {
        files: {
          'main.cjs': { size: 100, offset: '0' },
          'index.html': { size: 200, offset: '100' },
          'app.js': { size: 300, offset: '300' }
        }
      });

      const ctx = {
        electronPlatformName: 'linux',
        appOutDir,
        packager: {
          executableName: 'zephyr-foundry',
          appInfo: { name: 'zephyr-foundry', productFilename: 'Zephyr Foundry' }
        }
      };
      assert.equal(afterPack.resolveTargetBinary(ctx), elfPath);

      // Fallback when executableName is absent
      const fallbackCtx = {
        electronPlatformName: 'linux',
        appOutDir,
        packager: {
          appInfo: { name: 'zephyr-foundry', productFilename: 'Zephyr Foundry' }
        }
      };
      assert.equal(afterPack.resolveTargetBinary(fallbackCtx), elfPath);

      let flippedTarget = null;
      let flippedConfig = null;
      const mockFuses = {
        FuseVersion: { V1: '1' },
        FuseV1Options: afterPack.FUSE_V1_INDICES,
        async flipFuses(target, cfg) {
          flippedTarget = target;
          flippedConfig = cfg;
        },
        async getCurrentFuseWire() {
          return {
            [afterPack.FUSE_V1_INDICES.RunAsNode]: 48,
            [afterPack.FUSE_V1_INDICES.EnableCookieEncryption]: 49,
            [afterPack.FUSE_V1_INDICES.EnableNodeOptionsEnvironmentVariable]: 48,
            [afterPack.FUSE_V1_INDICES.EnableNodeCliInspectArguments]: 48,
            [afterPack.FUSE_V1_INDICES.OnlyLoadAppFromAsar]: 49
          };
        }
      };

      const check = await afterPack(ctx, { fusesModule: mockFuses });
      assert.equal(check.ok, true);
      assert.equal(flippedTarget, elfPath);
      assert.equal(flippedConfig[afterPack.FUSE_V1_INDICES.RunAsNode], false);
      assert.equal(flippedConfig[afterPack.FUSE_V1_INDICES.OnlyLoadAppFromAsar], true);

      // NEGATIVE: waived package inside Linux app.asar fails closed
      buildSyntheticAsar(path.join(appOutDir, 'resources', 'app.asar'), {
        files: {
          'main.cjs': { size: 100, offset: '0' },
          'tar': { files: { 'index.js': { size: 10, offset: '100' } } }
        }
      });
      await assert.rejects(() => afterPack(ctx, { fusesModule: mockFuses }), /containment check FAILED/i);

      // NEGATIVE: missing Linux ELF binary fails closed
      fs.unlinkSync(elfPath);
      await assert.rejects(() => afterPack(ctx, { fusesModule: mockFuses }), /not found/i);
    } finally {
      rmrf(tmp);
    }
  });

  await test('packaged-smoke.cjs Linux artifact & binary discovery enforces non-empty regular files and symlink containment', () => {
    const tmp = makeTempDir('zephyr-rel-linux-smoke-helpers-');
    try {
      const distDir = path.join(tmp, 'dist');
      fs.mkdirSync(distDir, { recursive: true });

      // Missing both -> throws
      assert.throws(() => smoke.findLinuxArtifacts(distDir, { minBytes: 10 }), /No \.AppImage artifact/);

      // Only AppImage -> throws missing .deb
      const appImg = path.join(distDir, 'Zephyr-foundry-1.0.0-linux-x86_64.AppImage');
      fs.writeFileSync(appImg, 'x'.repeat(64));
      assert.throws(() => smoke.findLinuxArtifacts(distDir, { minBytes: 10 }), /No \.deb artifact/);

      // Both present and >= minBytes -> succeeds
      const deb = path.join(distDir, 'Zephyr-foundry-1.0.0-linux-amd64.deb');
      fs.writeFileSync(deb, 'y'.repeat(64));
      const found = smoke.findLinuxArtifacts(distDir, { minBytes: 10 });
      assert.equal(found.appImagePath, appImg);
      assert.equal(found.debPath, deb);
      assert.equal(found.appImageSize, 64);
      assert.equal(found.debSize, 64);

      // NEGATIVE: undersized .deb fails
      fs.writeFileSync(deb, 'tiny');
      assert.throws(() => smoke.findLinuxArtifacts(distDir, { minBytes: 10 }), /suspiciously small/i);
      fs.writeFileSync(deb, 'y'.repeat(64));

      // NEGATIVE: symlinked artifact fails
      const outside = path.join(tmp, 'outside.deb');
      fs.writeFileSync(outside, 'z'.repeat(64));
      fs.unlinkSync(deb);
      fs.symlinkSync(outside, deb);
      assert.throws(() => smoke.findLinuxArtifacts(distDir, { minBytes: 10 }), /regular file/i);

      // Binary discovery in extracted .deb layout (opt/Zephyr Foundry/zephyr-foundry + resources/app.asar)
      const debRoot = path.join(tmp, 'deb-extract');
      const optAppDir = path.join(debRoot, 'opt', 'Zephyr Foundry');
      fs.mkdirSync(path.join(optAppDir, 'resources'), { recursive: true });
      const optBin = path.join(optAppDir, 'zephyr-foundry');
      fs.writeFileSync(optBin, 'elf');
      fs.writeFileSync(path.join(optAppDir, 'resources', 'app.asar'), 'asar');
      const debFound = smoke.findLinuxBinaryInDir(debRoot, 'foundry');
      assert.equal(debFound.binaryPath, fs.realpathSync(optBin));
      assert.equal(debFound.resourcesDir, path.join(optAppDir, 'resources'));

      // Binary discovery in extracted AppImage layout (squashfs-root/zephyr-reality + resources/app.asar)
      const sqRoot = path.join(tmp, 'squashfs-root');
      fs.mkdirSync(path.join(sqRoot, 'resources'), { recursive: true });
      const sqBin = path.join(sqRoot, 'zephyr-reality');
      fs.writeFileSync(sqBin, 'elf');
      fs.writeFileSync(path.join(sqRoot, 'resources', 'app.asar'), 'asar');
      const sqFound = smoke.findLinuxBinaryInDir(sqRoot, 'reality');
      assert.equal(sqFound.binaryPath, fs.realpathSync(sqBin));

      // NEGATIVE: symlink escaping extraction root is rejected
      const escRoot = path.join(tmp, 'esc-extract');
      fs.mkdirSync(path.join(escRoot, 'resources'), { recursive: true });
      fs.writeFileSync(path.join(escRoot, 'resources', 'app.asar'), 'asar');
      fs.symlinkSync(outside, path.join(escRoot, 'zephyr-foundry'));
      assert.throws(() => smoke.findLinuxBinaryInDir(escRoot, 'foundry'), /escapes extraction root/i);
    } finally {
      rmrf(tmp);
    }
  });

  if (process.platform === 'linux') {
    await test('packaged-smoke.cjs runLinuxBinarySmoke executes binary, verifies report, and rejects failing exit', async () => {
      const tmp = makeTempDir('zephyr-rel-linux-bin-smoke-');
      try {
        const mockBin = path.join(tmp, 'zephyr-foundry');
        const script = `#!/usr/bin/env node
const fs = require('node:fs');
const hasNoSandbox = process.argv.includes('--no-sandbox');
if (!hasNoSandbox || process.env.ZEPHYR_SMOKE_MODE !== '1' || process.env.ZEPHYR_SMOKE_PRODUCT !== 'foundry') {
  process.exit(2);
}
const report = {
  product: 'foundry',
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
  functionalCheck: { ok: true, product: 'foundry', watertight: true, stlBytes: 1024 },
  offlineBlocking: {
    handlerAllBlocked: true,
    rendererFetchBlocked: true,
    probeInterceptedByWebRequest: true,
    allBlocked: true,
    blockedRequestsObserved: ['${smoke.OFFLINE_PROBE_URL}']
  }
};
fs.writeFileSync(process.env.ZEPHYR_SMOKE_REPORT, JSON.stringify(report));
process.exit(0);
`;
        fs.writeFileSync(mockBin, script, { mode: 0o755 });
        const res = await smoke.runLinuxBinarySmoke(mockBin, 'foundry', { timeoutMs: 10000 });
        assert.equal(res.rendererSmokePassed, true);
        assert.equal(res.offlineBlockingVerified, true);
        assert.equal(res.functionalCheck.ok, true);

        // NEGATIVE: binary that crashes without writing report fails closed
        const crashBin = path.join(tmp, 'zephyr-foundry-crash');
        fs.writeFileSync(crashBin, '#!/usr/bin/env node\nprocess.exit(1);\n', { mode: 0o755 });
        await assert.rejects(() => smoke.runLinuxBinarySmoke(crashBin, 'foundry', { timeoutMs: 5000 }), /exited after/i);
      } finally {
        rmrf(tmp);
      }
    });
  }

  await test('Static security & policy audit of build-linux-x64 in .github/workflows/zephyr-release.yml', () => {
    const wfPath = path.join(ROOT, '.github', 'workflows', 'zephyr-release.yml');
    const yml = fs.readFileSync(wfPath, 'utf8');

    // Every uses: line must be pinned to a 40-char hex commit SHA
    const usesMatches = [...yml.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map(m => m[1]);
    assert(usesMatches.length >= 7, `Expected >=7 pinned GitHub Actions uses: entries, found ${usesMatches.length}`);
    for (const ref of usesMatches) {
      assert(/^[^@]+@[0-9a-f]{40}$/.test(ref), `Unpinned Action in zephyr-release.yml: ${ref}`);
    }

    // Top-level permissions must remain contents: read
    const beforeJobs = yml.split(/^jobs:/m)[0];
    assert(/permissions:\s*\n\s+contents:\s*read\b/.test(beforeJobs), 'Top-level workflow permissions must be contents: read');
    assert(!/contents:\s*write\b/.test(beforeJobs), 'Top-level workflow permissions must NOT grant contents: write');

    // build-linux-x64 job checks
    const linuxSection = yml.split(/^\s{2}build-linux-x64:/m)[1]?.split(/^\s{2}(?:build-macos-x64-dmg|build-macos-dmg|publish-release):/m)[0] || '';
    assert(linuxSection.length > 0, 'Missing build-linux-x64 job in .github/workflows/zephyr-release.yml');
    assert(/needs:\s*preflight\b/.test(linuxSection), 'build-linux-x64 must need preflight');
    assert(/runs-on:\s*ubuntu-latest\b/.test(linuxSection), 'build-linux-x64 must run on ubuntu-latest');
    assert(/product:\s*\[foundry,\s*dimension,\s*reality\]/.test(linuxSection), 'build-linux-x64 must build [foundry, dimension, reality]');
    assert(!/contents:\s*write\b/.test(linuxSection), 'build-linux-x64 must NOT request contents: write');
    assert(linuxSection.includes('npm run dist:linux'), 'build-linux-x64 must run npm run dist:linux');
    assert(linuxSection.includes("CSC_IDENTITY_AUTO_DISCOVERY: 'false'"), 'build-linux-x64 must disable paid code signing');
    assert(linuxSection.includes('xvfb-run -a node desktop/packaged-smoke.cjs'), 'build-linux-x64 must run xvfb-run packaged-smoke.cjs');
    assert(linuxSection.includes('.AppImage') && linuxSection.includes('.deb'), 'build-linux-x64 must verify and upload both .AppImage and .deb');
    assert(linuxSection.includes('if-no-files-found: error'), 'build-linux-x64 upload-artifact must fail on missing files');

    // publish-release needs must include both build-win-x64 and build-linux-x64
    const publishSection = yml.split(/^\s{2}publish-release:/m)[1] || '';
    assert(
      /needs:\s*\[[^\]]*preflight[^\]]*build-win-x64[^\]]*build-linux-x64[^\]]*\]/.test(publishSection),
      'publish-release needs must include preflight, build-win-x64, and build-linux-x64'
    );
  });

  await test('desktop/README.md documents Linux AppImage, --appimage-extract, DEB install, and SHA-256 verification', () => {
    const readme = fs.readFileSync(path.join(ROOT, 'desktop', 'README.md'), 'utf8');
    assert(readme.includes('.AppImage'), 'desktop/README.md must document .AppImage');
    assert(readme.includes('--appimage-extract'), 'desktop/README.md must document --appimage-extract FUSE-free fallback');
    assert(readme.includes('sudo apt install'), 'desktop/README.md must document .deb installation via sudo apt install');
    assert(readme.includes('SHA256SUMS.txt'), 'desktop/README.md must document SHA256SUMS.txt verification');
    assert(readme.includes('npm run dist:linux'), 'desktop/README.md must document local Linux build command');
  });

  console.log(`\nRelease Linux x64 tests finished: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    console.error('Failed tests:', failures.join(', '));
    process.exitCode = 1;
  }
}

main();
