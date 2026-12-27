'use strict';

/**
 * Unit & Security Falsification Tests for Phase 5 Milestone 3 (release-macos-dmg):
 * - prepareProduct() macOS arm64 & x64 DMG config (identity: null, hardenedRuntime: false,
 *   gatekeeperAssess: false, artifactName, dist:mac:arm64, dist:mac:x64) while preserving Windows & Linux
 * - desktop/after-pack.cjs darwin .app bundle resolution, Contents/MacOS/<Product> check,
 *   resetAdHocDarwinSignature, ad-hoc codesign re-signing, and HD-07 app.asar containment
 * - desktop/packaged-smoke.cjs darwin DMG discovery, .app bundle & Electron Framework fuse binary
 *   resolution, symlink escape rejection, and binary smoke runner
 * - Static security & policy audit of build-macos-dmg and publish-release in .github/workflows/zephyr-release.yml
 * - Honest unsigned/ad-hoc installation & Gatekeeper documentation in docs/engineering/MACOS_INSTALLATION.md and desktop/README.md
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
  await test('prepareProduct() configures macOS unsigned/ad-hoc arm64 & x64 DMG targets and preserves Windows/Linux', () => {
    const tmp = makeTempDir('zephyr-rel-mac-prep-');
    const prevEnv = process.env.ZEPHYR_RELEASE_VERSION;
    try {
      process.env.ZEPHYR_RELEASE_VERSION = '1.4.0-rc.1';
      for (const product of ['foundry', 'dimension', 'reality']) {
        const outDir = path.join(tmp, product);
        const res = prepare.prepareProduct(product, { outDir });
        assert.equal(res.version, '1.4.0-rc.1');
        assert.equal(res.verification.ok, true);

        const pkg = JSON.parse(fs.readFileSync(path.join(outDir, 'package.json'), 'utf8'));
        assert.equal(pkg.scripts.dist, 'electron-builder --win portable --x64 --publish never');
        assert.equal(pkg.scripts['dist:win'], 'electron-builder --win portable --x64 --publish never');
        assert.equal(pkg.scripts['dist:linux'], 'electron-builder --linux AppImage deb --x64 --publish never');
        assert.equal(pkg.scripts['dist:mac:arm64'], 'electron-builder --mac dmg --arm64 --publish never');
        assert.equal(pkg.scripts['dist:mac:x64'], 'electron-builder --mac dmg --x64 --publish never');

        assert(pkg.build.mac && typeof pkg.build.mac === 'object', `${product} missing build.mac config`);
        assert.deepEqual(pkg.build.mac.target, [{ target: 'dmg', arch: ['arm64', 'x64'] }]);
        assert.equal(pkg.build.mac.category, 'public.app-category.developer-tools');
        assert.equal(pkg.build.mac.identity, null, 'mac.identity must be null (strict zero-cost unsigned/ad-hoc)');
        assert.equal(pkg.build.mac.hardenedRuntime, false);
        assert.equal(pkg.build.mac.gatekeeperAssess, false);
        assert.equal(pkg.build.mac.artifactName, `Zephyr-${product}-\${version}-macos-\${arch}.\${ext}`);
      }
    } finally {
      if (prevEnv === undefined) delete process.env.ZEPHYR_RELEASE_VERSION;
      else process.env.ZEPHYR_RELEASE_VERSION = prevEnv;
      rmrf(tmp);
    }
  });

  await test('after-pack.cjs handles darwin .app bundle, flips fuses with resetAdHocDarwinSignature, ad-hoc re-signs, and verifies Contents/Resources/app.asar', async () => {
    const tmp = makeTempDir('zephyr-rel-mac-afterpack-');
    try {
      const appOutDir = path.join(tmp, 'mac-arm64');
      const appBundle = path.join(appOutDir, 'Zephyr Foundry.app');
      const macOsDir = path.join(appBundle, 'Contents', 'MacOS');
      const resourcesDir = path.join(appBundle, 'Contents', 'Resources');
      fs.mkdirSync(macOsDir, { recursive: true });
      fs.mkdirSync(resourcesDir, { recursive: true });
      const execPath = path.join(macOsDir, 'Zephyr Foundry');
      fs.writeFileSync(execPath, Buffer.from('\xcf\xfa\xed\xfemock-macho'));
      buildSyntheticAsar(path.join(resourcesDir, 'app.asar'), {
        files: {
          'main.cjs': { size: 100, offset: '0' },
          'index.html': { size: 200, offset: '100' },
          'app.js': { size: 300, offset: '300' }
        }
      });

      const ctx = {
        electronPlatformName: 'darwin',
        appOutDir,
        packager: {
          appInfo: { name: 'zephyr-foundry', productFilename: 'Zephyr Foundry' }
        }
      };

      assert.equal(afterPack.resolveTargetBinary(ctx), appBundle);
      assert.equal(afterPack.resolveResourcesDir(ctx), resourcesDir);
      assert.equal(afterPack.resolveDarwinExecutable(ctx), execPath);

      let flippedTarget = null;
      let flippedConfig = null;
      const codesignCalls = [];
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
      const mockExecFileSync = (cmd, args) => {
        codesignCalls.push({ cmd, args });
      };

      const check = await afterPack(ctx, { fusesModule: mockFuses, execFileSync: mockExecFileSync });
      assert.equal(check.ok, true);
      assert.equal(flippedTarget, appBundle);
      assert.equal(flippedConfig.resetAdHocDarwinSignature, true);
      assert.equal(flippedConfig[afterPack.FUSE_V1_INDICES.RunAsNode], false);
      assert.equal(flippedConfig[afterPack.FUSE_V1_INDICES.OnlyLoadAppFromAsar], true);
      assert.equal(codesignCalls.length, 1);
      assert.equal(codesignCalls[0].cmd, 'codesign');
      assert.deepEqual(codesignCalls[0].args, ['--force', '--deep', '--sign', '-', appBundle]);

      // NEGATIVE: waived HD-07 package inside Contents/Resources/app.asar fails closed
      buildSyntheticAsar(path.join(resourcesDir, 'app.asar'), {
        files: {
          'main.cjs': { size: 100, offset: '0' },
          'node_modules': { files: { 'tar': { files: { 'index.js': { size: 10, offset: '100' } } } } }
        }
      });
      await assert.rejects(() => afterPack(ctx, { fusesModule: mockFuses, execFileSync: mockExecFileSync }), /containment check FAILED/i);

      // NEGATIVE: missing Contents/MacOS/<Product> executable fails closed
      fs.unlinkSync(execPath);
      await assert.rejects(() => afterPack(ctx, { fusesModule: mockFuses, execFileSync: mockExecFileSync }), /macOS app executable not found/i);
    } finally {
      rmrf(tmp);
    }
  });

  await test('packaged-smoke.cjs darwin DMG and .app bundle helpers enforce arch matching, size, and symlink containment', () => {
    const tmp = makeTempDir('zephyr-rel-mac-smoke-helpers-');
    try {
      const distDir = path.join(tmp, 'dist');
      fs.mkdirSync(distDir, { recursive: true });

      // Missing DMG -> throws
      assert.throws(() => smoke.findMacDmgArtifact(distDir, { arch: 'arm64', minBytes: 10 }), /No \.dmg artifact/);

      // Two DMGs (arm64 + x64) -> selects matching arch
      const armDmg = path.join(distDir, 'Zephyr-foundry-1.0.0-macos-arm64.dmg');
      const x64Dmg = path.join(distDir, 'Zephyr-foundry-1.0.0-macos-x64.dmg');
      fs.writeFileSync(armDmg, 'a'.repeat(64));
      fs.writeFileSync(x64Dmg, 'x'.repeat(64));
      assert.equal(smoke.findMacDmgArtifact(distDir, { arch: 'arm64', minBytes: 10 }).dmgPath, armDmg);
      assert.equal(smoke.findMacDmgArtifact(distDir, { arch: 'x64', minBytes: 10 }).dmgPath, x64Dmg);

      // NEGATIVE: undersized DMG fails
      fs.writeFileSync(armDmg, 'tiny');
      assert.throws(() => smoke.findMacDmgArtifact(distDir, { arch: 'arm64', minBytes: 10 }), /suspiciously small/i);
      fs.writeFileSync(armDmg, 'a'.repeat(64));

      // NEGATIVE: symlinked DMG fails
      const outside = path.join(tmp, 'outside.dmg');
      fs.writeFileSync(outside, 'z'.repeat(64));
      fs.unlinkSync(armDmg);
      fs.symlinkSync(outside, armDmg);
      assert.throws(() => smoke.findMacDmgArtifact(distDir, { arch: 'arm64', minBytes: 10 }), /regular file/i);

      // Mounted .app bundle discovery with Electron Framework fuse binary
      const mountDir = path.join(tmp, 'mnt');
      const appBundle = path.join(mountDir, 'Zephyr Dimension.app');
      const macExec = path.join(appBundle, 'Contents', 'MacOS', 'Zephyr Dimension');
      const fwBin = path.join(appBundle, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework');
      const asarPath = path.join(appBundle, 'Contents', 'Resources', 'app.asar');
      fs.mkdirSync(path.dirname(macExec), { recursive: true });
      fs.mkdirSync(path.dirname(fwBin), { recursive: true });
      fs.mkdirSync(path.dirname(asarPath), { recursive: true });
      fs.writeFileSync(macExec, 'launcher');
      fs.writeFileSync(fwBin, 'framework-with-fuses');
      fs.writeFileSync(asarPath, 'asar');

      const found = smoke.findMacAppInDir(mountDir, 'dimension');
      assert.equal(found.appName, 'Zephyr Dimension.app');
      assert.equal(found.executablePath, fs.realpathSync(macExec));
      assert.equal(found.fuseBinaryPath, fs.realpathSync(fwBin));
      assert.equal(found.resourcesDir, path.join(fs.realpathSync(appBundle), 'Contents', 'Resources'));

      // NEGATIVE: symlinked executable escaping .app bundle is rejected
      fs.unlinkSync(macExec);
      fs.symlinkSync(outside, macExec);
      assert.throws(() => smoke.findMacAppInDir(mountDir, 'dimension'), /escapes \.app bundle/i);
    } finally {
      rmrf(tmp);
    }
  });

  await test('ARB-R1-003 falsification: Mach-O architecture & codesign verification closes Rosetta 2 blind spot', () => {
    assert.equal(typeof smoke.assertMacBinaryArchOutput, 'function', 'packaged-smoke.cjs must export assertMacBinaryArchOutput');
    assert.equal(typeof smoke.verifyMacBinaryArch, 'function', 'packaged-smoke.cjs must export verifyMacBinaryArch');
    assert.equal(typeof smoke.verifyMacAppCodesign, 'function', 'packaged-smoke.cjs must export verifyMacAppCodesign');
    assert.equal(typeof smoke.parseCliArgs, 'function', 'packaged-smoke.cjs must export parseCliArgs');

    // x86_64-only MUST fail when arm64 is expected (Rosetta 2 blind spot!)
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('x86_64\n', 'arm64', 'Zephyr Foundry'),
      /arm64|mismatch|rosetta/i
    );
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('Zephyr Foundry: Mach-O 64-bit executable x86_64\n', 'arm64', 'Zephyr Foundry'),
      /arm64|mismatch|rosetta/i
    );

    // arm64-only passes arm64 and fails x64
    const armRes = smoke.assertMacBinaryArchOutput('arm64\n', 'arm64', 'Zephyr Foundry');
    assert.equal(armRes.expectedArch, 'arm64');
    assert.deepEqual(armRes.detectedArchs, ['arm64']);
    assert.equal(armRes.universal, false);
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('arm64\n', 'x64', 'Zephyr Foundry'),
      /x86_64|mismatch/i
    );

    // universal (x86_64 arm64) passes both arm64 and x64
    const uniArm = smoke.assertMacBinaryArchOutput('x86_64 arm64\n', 'arm64', 'Electron Framework');
    assert.equal(uniArm.universal, true);
    assert(uniArm.detectedArchs.includes('arm64') && uniArm.detectedArchs.includes('x86_64'));
    const uniX64 = smoke.assertMacBinaryArchOutput('x86_64 arm64\n', 'x64', 'Electron Framework');
    assert.equal(uniX64.expectedArch, 'x86_64');
    assert.equal(uniX64.universal, true);

    // Empty / unrecognized output fails closed
    assert.throws(() => smoke.assertMacBinaryArchOutput('', 'arm64', 'bad'), /unrecognized|no mach-o|mismatch/i);
    assert.throws(() => smoke.assertMacBinaryArchOutput('ASCII text', 'arm64', 'bad'), /unrecognized|no mach-o|mismatch/i);
    assert.throws(() => smoke.assertMacBinaryArchOutput('arm64', 'ppc64', 'bad'), /unsupported/i);

    // verifyMacBinaryArch uses lipo -archs first, falls back to file if lipo fails
    const calls = [];
    const resLipo = smoke.verifyMacBinaryArch('/tmp/Zephyr Foundry', 'arm64', {
      execFileSync(cmd, args) {
        calls.push({ cmd, args });
        return 'arm64\n';
      }
    });
    assert.equal(resLipo.tool, 'lipo');
    assert.equal(calls[0].cmd, 'lipo');
    assert.deepEqual(calls[0].args, ['-archs', '/tmp/Zephyr Foundry']);

    // ARB-PR56-002 / SCI-PR56-001: path containing mac-arm64 MUST NOT spoof x86_64-only or non-Mach-O binary
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('/tmp/mac-arm64/Zephyr Foundry: Mach-O 64-bit executable x86_64\n', 'arm64', 'Zephyr Foundry'),
      /arm64|mismatch|rosetta/i
    );
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('/tmp/mac-arm64/Zephyr Foundry: ASCII text\n', 'arm64', 'Zephyr Foundry'),
      /mach-o|unrecognized/i
    );
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('not a macho arm64 text file\n', 'arm64', 'bad'),
      /mach-o|unrecognized/i
    );

    const fallbackCalls = [];
    const resFile = smoke.verifyMacBinaryArch('/tmp/Electron Framework', 'arm64', {
      execFileSync(cmd, args) {
        fallbackCalls.push({ cmd, args });
        if (cmd === 'lipo') {
          const e = new Error('spawnSync lipo ENOENT');
          e.code = 'ENOENT';
          throw e;
        }
        return 'Mach-O 64-bit dynamically linked shared library arm64\n';
      }
    });
    assert.equal(resFile.tool, 'file');
    assert.equal(fallbackCalls.length, 2);
    assert.equal(fallbackCalls[1].cmd, 'file');
    assert.deepEqual(fallbackCalls[1].args, ['-b', '/tmp/Electron Framework']);

    // SEC-R3-002: Crafted script `#!/usr/bin/env Mach-O arm64` must be rejected by assertMacBinaryArchOutput
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('a Mach-O arm64 script, ASCII text executable\n', 'arm64', 'crafted-script'),
      /mach-o|unrecognized/i
    );
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('Mach-O arm64 script, ASCII text executable\n', 'arm64', 'crafted-script'),
      /mach-o|unrecognized/i
    );
    // Valid Mach-O 64-bit and universal binary strings still pass
    const valid64 = smoke.assertMacBinaryArchOutput('Mach-O 64-bit executable arm64\n', 'arm64', 'Zephyr Foundry');
    assert.equal(valid64.expectedArch, 'arm64');
    const validUni = smoke.assertMacBinaryArchOutput(
      'Mach-O universal binary with 2 architectures: [x86_64:Mach-O 64-bit executable x86_64] [arm64:Mach-O 64-bit executable arm64]\n',
      'arm64',
      'Zephyr Foundry'
    );
    assert.equal(validUni.universal, true);

    // SEC-R3-002: Non-ENOENT lipo failure (e.g. non-Mach-O file rejected by lipo) must NOT fall back to file -b
    const nonEnoentCalls = [];
    assert.throws(
      () => smoke.verifyMacBinaryArch('/tmp/fake-script', 'arm64', {
        execFileSync(cmd, args) {
          nonEnoentCalls.push({ cmd, args });
          if (cmd === 'lipo') {
            const e = new Error('lipo exited with status 1');
            e.status = 1;
            e.stderr = "fatal error: lipo: can't figure out the architecture type of: /tmp/fake-script";
            throw e;
          }
          return 'Mach-O 64-bit executable arm64\n';
        }
      }),
      /lipo|mach-o|architecture/i
    );
    assert.equal(nonEnoentCalls.length, 1, 'verifyMacBinaryArch must NOT fall back to file -b on non-ENOENT lipo failure');
    assert.equal(nonEnoentCalls[0].cmd, 'lipo');

    // SEC-PR62-001 / ARB-PR62-001: colon-spoofed script descriptors & trailing script text MUST be rejected
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('a /x:Mach-O 64-bit executable arm64 script, ASCII text executable\n', 'arm64', 'crafted'),
      /mach-o|unrecognized/i
    );
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('a x: Mach-O 64-bit arm64 script, ASCII text executable\n', 'arm64', 'crafted'),
      /mach-o|unrecognized/i
    );
    assert.throws(
      () => smoke.assertMacBinaryArchOutput('Mach-O 64-bit executable arm64 script, ASCII text executable\n', 'arm64', 'crafted'),
      /mach-o|unrecognized/i
    );

    // Real temp-file verifyMacBinaryArch test with crafted shebang script when lipo returns ENOENT
    const tmpScriptDir = makeTempDir('zephyr-sec-pr62-001-');
    try {
      const spoofScript = path.join(tmpScriptDir, 'spoof-macho');
      fs.writeFileSync(spoofScript, '#!/usr/bin/env x: Mach-O 64-bit arm64\necho pwn\n', { mode: 0o755 });
      const { execFileSync: realExecFileSync } = require('node:child_process');
      assert.throws(
        () => smoke.verifyMacBinaryArch(spoofScript, 'arm64', {
          execFileSync(cmd, args, opts) {
            if (cmd === 'lipo') {
              const e = new Error('spawnSync lipo ENOENT');
              e.code = 'ENOENT';
              throw e;
            }
            return realExecFileSync(cmd, args, opts);
          }
        }),
        /mach-o|unrecognized/i
      );
    } finally {
      rmrf(tmpScriptDir);
    }

    // verifyMacAppCodesign runs codesign --verify --deep --strict and fails closed on non-zero exit
    const csCalls = [];
    const csOk = smoke.verifyMacAppCodesign('/Volumes/Zephyr/Zephyr Foundry.app', {
      execFileSync(cmd, args) {
        csCalls.push({ cmd, args });
        return '';
      }
    });
    assert.equal(csOk.verified, true);
    assert.equal(csCalls[0].cmd, 'codesign');
    assert.deepEqual(csCalls[0].args, ['--verify', '--deep', '--strict', '/Volumes/Zephyr/Zephyr Foundry.app']);

    assert.throws(
      () => smoke.verifyMacAppCodesign('/Volumes/Zephyr/Zephyr Foundry.app', {
        execFileSync() {
          const err = new Error('code object is not signed at all');
          err.status = 1;
          throw err;
        }
      }),
      /codesign verification failed/i
    );

    // CLI argument parsing supports both --app/--macos-dmg/--arch flags and legacy positional args
    const flagParsed = smoke.parseCliArgs(['--app', 'foundry', '--macos-dmg', '--arch', 'arm64']);
    assert.equal(flagParsed.product, 'foundry');
    assert.equal(flagParsed.forceMacDmg, true);
    assert.equal(flagParsed.arch, 'arm64');
    const posParsed = smoke.parseCliArgs(['dimension', 'desktop/work/dimension/dist', '--dry-run']);
    assert.equal(posParsed.product, 'dimension');
    assert.equal(posParsed.distDirArg, 'desktop/work/dimension/dist');
    assert.equal(posParsed.dryRun, true);
  });

  await test('Static security & policy audit of build-macos-x64-dmg, build-macos-arm64-dmg & publish-release in .github/workflows/zephyr-release.yml', () => {
    const wfPath = path.join(ROOT, '.github', 'workflows', 'zephyr-release.yml');
    const yml = fs.readFileSync(wfPath, 'utf8');

    // Every uses: line must be pinned to a 40-char hex commit SHA
    const usesMatches = [...yml.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map(m => m[1]);
    assert(usesMatches.length >= 12, `Expected >=12 pinned GitHub Actions uses: entries, found ${usesMatches.length}`);
    for (const ref of usesMatches) {
      assert(/^[^@]+@[0-9a-f]{40}$/.test(ref), `Unpinned Action in zephyr-release.yml: ${ref}`);
    }

    // Top-level permissions must remain contents: read, include_macos_arm64 must default to true, and macos_arm64_runner choice must be present
    const beforeJobs = yml.split(/^jobs:/m)[0];
    assert(/permissions:\s*\n\s+contents:\s*read\b/.test(beforeJobs), 'Top-level workflow permissions must be contents: read');
    assert(!/contents:\s*write\b/.test(beforeJobs), 'Top-level workflow permissions must NOT grant contents: write');
    assert(/include_macos_arm64:\s*\n(?:[^\n]*\n){1,4}\s+default:\s*true\b/.test(beforeJobs), 'workflow_dispatch input include_macos_arm64 must default to true');
    assert(/macos_arm64_runner:\s*\n/.test(beforeJobs), 'workflow_dispatch must define macos_arm64_runner choice input');
    assert(beforeJobs.includes('macos-15') && beforeJobs.includes('macos-26') && beforeJobs.includes('xcode-27'), 'macos_arm64_runner must offer macos-15, macos-26, and xcode-27 options');
    assert(/arm64_only:\s*\n(?:[^\n]*\n){1,4}\s+default:\s*false\b/.test(beforeJobs), 'workflow_dispatch must define arm64_only boolean input defaulting to false');
    assert(!/\bmacos-14\b/.test(yml), 'zephyr-release.yml must NOT use retired macos-14 runner');

    // Split build-macos-x64-dmg job checks (always required on full releases, skipped only on arm64_only probe)
    const macX64Section = yml.split(/^\s{2}build-macos-x64-dmg:/m)[1]?.split(/^\s{2}build-macos-arm64-dmg:/m)[0] || '';
    assert(macX64Section.length > 0, 'Missing build-macos-x64-dmg job in .github/workflows/zephyr-release.yml');
    assert(/needs:\s*preflight\b/.test(macX64Section), 'build-macos-x64-dmg must need preflight');
    assert(/if:\s*github\.event_name\s*!=\s*'workflow_dispatch'\s*\|\|\s*inputs\.arm64_only\s*!=\s*true\b/.test(macX64Section), 'build-macos-x64-dmg must only skip when workflow_dispatch arm64_only=true');
    assert(/timeout-minutes:\s*25\b/.test(macX64Section), 'build-macos-x64-dmg must set timeout-minutes: 25');
    assert(/fail-fast:\s*false\b/.test(macX64Section), 'build-macos-x64-dmg must set fail-fast: false');
    assert(macX64Section.includes('os: macos-15-intel') && macX64Section.includes('arch: x64'), 'build-macos-x64-dmg must include macos-15-intel x64');
    assert(!/\bmacos-14\b/.test(macX64Section), 'build-macos-x64-dmg must NOT use retired macos-14 runner');
    for (const product of ['foundry', 'dimension', 'reality']) {
      assert(macX64Section.includes(`product: ${product}`), `build-macos-x64-dmg matrix missing product: ${product}`);
    }
    assert(!/contents:\s*write\b/.test(macX64Section), 'build-macos-x64-dmg must NOT request contents: write');
    assert(macX64Section.includes("CSC_IDENTITY_AUTO_DISCOVERY: 'false'"), 'build-macos-x64-dmg must disable paid code signing');
    assert(macX64Section.includes('npm run dist:mac:${{ matrix.arch }}'), 'build-macos-x64-dmg must run npm run dist:mac:${{ matrix.arch }}');
    assert(macX64Section.includes('node desktop/packaged-smoke.cjs'), 'build-macos-x64-dmg must run live packaged-smoke.cjs');
    assert(macX64Section.includes('.dmg'), 'build-macos-x64-dmg must verify and upload .dmg artifacts');
    assert(macX64Section.includes('if-no-files-found: error'), 'build-macos-x64-dmg upload-artifact must fail on missing files');

    // ARB-R1-004: Consolidated sequential 1-slot build-macos-arm64-dmg job checks (decoupled from Intel runner)
    const macArm64Section = yml.split(/^\s{2}build-macos-arm64-dmg:/m)[1]?.split(/^\s{2}(?:build-motionscope-chromium|publish-release):/m)[0] || '';
    assert(macArm64Section.length > 0, 'Missing build-macos-arm64-dmg job in .github/workflows/zephyr-release.yml');
    assert(/needs:\s*\[\s*preflight\s*\]/.test(macArm64Section), 'build-macos-arm64-dmg must need [preflight] so Intel runner cancellations never block arm64');
    assert(
      /if:\s*github\.event_name\s*!=\s*'workflow_dispatch'\s*\|\|\s*inputs\.arm64_only\s*==\s*true\s*\|\|\s*inputs\.include_macos_arm64\s*==\s*true\b/.test(macArm64Section),
      'build-macos-arm64-dmg must run on tags, arm64_only=true, or include_macos_arm64=true'
    );
    assert(macArm64Section.includes("runs-on: ${{ inputs.macos_arm64_runner || 'macos-15' }}"), 'build-macos-arm64-dmg must use inputs.macos_arm64_runner with macos-15 default');
    assert(/timeout-minutes:\s*45\b/.test(macArm64Section), 'build-macos-arm64-dmg must set timeout-minutes: 45');
    assert(!/^\s{4}strategy:/m.test(macArm64Section) && !/^\s{6}matrix:/m.test(macArm64Section), 'build-macos-arm64-dmg must be a single sequential 1-slot job (no matrix)');
    assert(!/\bmacos-14\b/.test(macArm64Section), 'build-macos-arm64-dmg must NOT use retired macos-14 runner');
    assert(!/contents:\s*write\b/.test(macArm64Section), 'build-macos-arm64-dmg must NOT request contents: write');
    assert(macArm64Section.includes("CSC_IDENTITY_AUTO_DISCOVERY: 'false'") || macArm64Section.includes('CSC_IDENTITY_AUTO_DISCOVERY=false'), 'build-macos-arm64-dmg must disable paid code signing');
    assert(macArm64Section.includes('foundry') && macArm64Section.includes('dimension') && macArm64Section.includes('reality'), 'build-macos-arm64-dmg must build foundry, dimension, and reality sequentially');
    assert(!/working-directory:\s*desktop\s*$/m.test(macArm64Section), 'ARB-PR56-001: build-macos-arm64-dmg must NOT run npm ci in working-directory: desktop (no desktop/package.json)');
    assert(/working-directory:\s*desktop\/work\/foundry\b/.test(macArm64Section), 'ARB-PR56-001: build-macos-arm64-dmg must install desktop deps in desktop/work/foundry');
    assert(macArm64Section.includes('node_modules/.bin/electron-builder'), 'ARB-PR56-001: build-macos-arm64-dmg must verify electron-builder presence before dist:mac:arm64');
    assert(macArm64Section.includes('npm run dist:mac:arm64'), 'build-macos-arm64-dmg must run npm run dist:mac:arm64');
    assert(macArm64Section.includes('node desktop/packaged-smoke.cjs --app') && macArm64Section.includes('--macos-dmg') && macArm64Section.includes('--arch arm64'), 'build-macos-arm64-dmg must run live packaged-smoke.cjs with --app --macos-dmg --arch arm64');
    assert(macArm64Section.includes('.dmg'), 'build-macos-arm64-dmg must verify and upload .dmg artifacts');
    assert(macArm64Section.includes('if-no-files-found: error'), 'build-macos-arm64-dmg upload-artifact must fail on missing files');

    // Zero Apple signing secrets anywhere in workflow
    for (const secret of ['APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID', 'CSC_LINK', 'CSC_KEY_PASSWORD']) {
      assert(!yml.includes(secret), `Workflow must not reference paid signing secret ${secret}`);
    }

    // publish-release needs must include both split macOS jobs and fail closed if build-macos-arm64-dmg fails/cancels
    const publishSection = yml.split(/^\s{2}publish-release:/m)[1] || '';
    assert(
      /needs:\s*\[[^\]]*preflight[^\]]*build-win-x64[^\]]*build-linux-x64[^\]]*build-macos-x64-dmg[^\]]*build-macos-arm64-dmg[^\]]*build-motionscope-chromium[^\]]*\]/.test(publishSection),
      'publish-release needs must include preflight, build-win-x64, build-linux-x64, build-macos-x64-dmg, build-macos-arm64-dmg, and build-motionscope-chromium'
    );
    assert(publishSection.includes("always()"), 'publish-release if guard must use always() to allow explicitly skipped arm64 job');
    assert(
      publishSection.includes('inputs.arm64_only != true'),
      'ARB-PR60-001: publish-release if guard must exclude workflow_dispatch arm64_only=true probes via inputs.arm64_only != true'
    );
    assert(publishSection.includes("needs.preflight.result == 'success'"), 'publish-release must require preflight success');
    assert(publishSection.includes("needs.build-win-x64.result == 'success'"), 'publish-release must require build-win-x64 success');
    assert(publishSection.includes("needs.build-linux-x64.result == 'success'"), 'publish-release must require build-linux-x64 success');
    assert(publishSection.includes("needs.build-macos-x64-dmg.result == 'success'"), 'publish-release must require build-macos-x64-dmg success');
    assert(publishSection.includes("needs.build-motionscope-chromium.result == 'success'"), 'publish-release must require build-motionscope-chromium success');
    assert(
      publishSection.includes("(needs.build-macos-arm64-dmg.result == 'success' || needs.build-macos-arm64-dmg.result == 'skipped')"),
      'publish-release must fail closed if build-macos-arm64-dmg fails or is cancelled'
    );
    assert(
      publishSection.includes('-macos-arm64.dmg') && publishSection.includes('RELEASE_NOTES.md'),
      'publish-release must verify staged -macos-arm64.dmg completeness and generate honest RELEASE_NOTES.md'
    );
  });

  await test('docs/engineering/MACOS_INSTALLATION.md and desktop/README.md honestly document unsigned/ad-hoc DMG, Gatekeeper steps, and arm64 release availability', () => {
    const macDocPath = path.join(ROOT, 'docs', 'engineering', 'MACOS_INSTALLATION.md');
    assert(fs.existsSync(macDocPath), 'Missing docs/engineering/MACOS_INSTALLATION.md');
    const macDoc = fs.readFileSync(macDocPath, 'utf8');
    assert(/unsigned/i.test(macDoc) && /ad-hoc/i.test(macDoc), 'MACOS_INSTALLATION.md must disclose unsigned / ad-hoc signing');
    assert(macDoc.includes('xattr -dr com.apple.quarantine'), 'MACOS_INSTALLATION.md must document xattr -dr com.apple.quarantine');
    assert(macDoc.includes('Privacy & Security') && macDoc.includes('Open Anyway'), 'MACOS_INSTALLATION.md must document System Settings -> Privacy & Security -> Open Anyway');
    assert(macDoc.includes('shasum -a 256'), 'MACOS_INSTALLATION.md must document shasum -a 256 checksum verification');
    assert(macDoc.includes('arm64') && macDoc.includes('x64'), 'MACOS_INSTALLATION.md must document both arm64 and x64 builds');
    assert(macDoc.includes('RELEASE_NOTES.md') && macDoc.includes('build-macos-arm64-dmg'), 'MACOS_INSTALLATION.md must honestly disclose that arm64 DMGs are included only when build-macos-arm64-dmg succeeded');

    const readme = fs.readFileSync(path.join(ROOT, 'desktop', 'README.md'), 'utf8');
    assert(readme.includes('MACOS_INSTALLATION.md'), 'desktop/README.md must link to MACOS_INSTALLATION.md');
    assert(readme.includes('dist:mac:arm64') && readme.includes('dist:mac:x64'), 'desktop/README.md must document dist:mac:arm64 and dist:mac:x64');
    assert(readme.includes('RELEASE_NOTES.md') && readme.includes('build-macos-arm64-dmg'), 'desktop/README.md must honestly note arm64 DMG availability per RELEASE_NOTES.md and SHA256SUMS.txt');
  });

  await test('SEC-R13-001 falsification: runMacDmgSmoke rejects escaping Electron Framework symlink outside .app bundle before invoking lipo/file', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-sec-r13-001-'));
    try {
      const distDir = path.join(tmp, 'dist');
      fs.mkdirSync(distDir, { recursive: true });
      const dmgPath = path.join(distDir, 'Zephyr Foundry-1.0.0-macos-arm64.dmg');
      fs.writeFileSync(dmgPath, Buffer.alloc(1));
      fs.truncateSync(dmgPath, 10 * 1024 * 1024);

      const outsideTarget = path.join(tmp, 'outside-binary');
      fs.writeFileSync(outsideTarget, 'outside-binary-payload');

      const archToolCalls = [];
      const mockExecFileSync = (cmd, args) => {
        if (cmd === 'hdiutil' && args[0] === 'attach') {
          const mpIdx = args.indexOf('-mountpoint');
          const mountDir = args[mpIdx + 1];
          const appBundle = path.join(mountDir, 'Zephyr Foundry.app');
          const macExec = path.join(appBundle, 'Contents', 'MacOS', 'Zephyr Foundry');
          const resourcesDir = path.join(appBundle, 'Contents', 'Resources');
          const fwVersionsA = path.join(appBundle, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework');
          const fwExplicit = path.join(appBundle, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework');
          fs.mkdirSync(path.dirname(macExec), { recursive: true });
          fs.mkdirSync(resourcesDir, { recursive: true });
          fs.mkdirSync(path.dirname(fwVersionsA), { recursive: true });
          fs.writeFileSync(macExec, 'exec-bin');
          fs.writeFileSync(path.join(resourcesDir, 'app.asar'), 'asar-stub');
          fs.writeFileSync(fwVersionsA, 'fw-bin');
          // Escaping symlink at frameworkExplicit pointing outside .app bundle
          fs.symlinkSync(outsideTarget, fwExplicit);
          return '';
        }
        if (cmd === 'hdiutil' && args[0] === 'detach') {
          return '';
        }
        if (cmd === 'lipo' || cmd === 'file') {
          archToolCalls.push({ cmd, args });
          return 'arm64\n';
        }
        throw new Error(`Unexpected execFileSync call: ${cmd} ${args.join(' ')}`);
      };

      await assert.rejects(
        () => smoke.runMacDmgSmoke(distDir, 'foundry', { arch: 'arm64', execFileSync: mockExecFileSync }),
        /escapes \.app bundle|bundle.*escape|outside.*bundle/i,
        'SEC-R13-001: runMacDmgSmoke must reject escaping Electron Framework symlink outside .app bundle'
      );
      assert.equal(
        archToolCalls.length,
        0,
        `SEC-R13-001: lipo/file must NOT be invoked on escaping symlink target (calls: ${JSON.stringify(archToolCalls)})`
      );
    } finally {
      rmrf(tmp);
    }
  });

  console.log(`\nRelease macOS DMG tests finished: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    console.error('Failed tests:', failures.join(', '));
    process.exitCode = 1;
  }
}

main();
