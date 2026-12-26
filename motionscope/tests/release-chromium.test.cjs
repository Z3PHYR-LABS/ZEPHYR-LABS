'use strict';

/**
 * Unit & Security Falsification Tests for Phase 5 Milestone 4 (release-motionscope-chromium):
 * - Zero-dependency packaging (`motionscope/package-extension.cjs`) with IEEE 802.3 CRC-32 PKZIP Store
 * - Deterministic ZIP output, `--verify`, `--extract`, byte-for-byte round-trip fidelity
 * - Exclusion of hidden files, symlinks, and test files
 * - Tampered-ZIP rejection (CRC-32 mismatch) before any extraction writes
 * - Path-traversal ZIP rejection (`../evil.txt`)
 * - Strict MV3 manifest validation (manifest_version 3, exact permissions, no host_permissions /
 *   optional_host_permissions, explicit strict CSP with connect-src 'none', no unsafe-eval)
 * - `MOTIONSCOPE_EXTENSION_DIR` wiring in `motionscope/tests/installed.test.cjs`
 * - `docs/engineering/MOTIONSCOPE_INSTALLATION.md` zero-cost unpacked install, privacy & caveats
 * - Static security & policy audit of `build-motionscope-chromium` and `publish-release` in
 *   `.github/workflows/zephyr-release.yml`
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const packager = require('../package-extension.cjs');
const installedTest = require('./installed.test.cjs');
const { encodeZip } = require('../portable-zip.cjs');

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
    console.error(`FAIL: ${name}\n  -> ${err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n     ') : err}`);
    failed += 1;
    failures.push(name);
  }
}

async function main() {
  await test('packageExtension() creates deterministic ZIP, passes --verify & --extract with byte-for-byte fidelity', () => {
    const tmp = makeTempDir('zephyr-ms-pkg-');
    try {
      const outDir1 = path.join(tmp, 'dist1');
      const outDir2 = path.join(tmp, 'dist2');
      const res1 = packager.packageExtension({ outDir: outDir1, version: '1.2.3-rc.1' });
      const res2 = packager.packageExtension({ outDir: outDir2, version: '1.2.3-rc.1' });

      assert.equal(res1.ok, true);
      assert.equal(res1.zipFilename, 'Zephyr-motionscope-1.2.3-rc.1-chromium-mv3.zip');
      assert.equal(res1.sha256, res2.sha256, 'Packaging must be deterministic (identical SHA-256)');
      assert(fs.existsSync(res1.zipPath), 'ZIP file must exist on disk');
      assert(res1.files.includes('manifest.json'), 'ZIP must contain manifest.json at root');
      assert(res1.files.includes('LICENSE'), 'ZIP must contain LICENSE');
      assert(res1.files.includes('THIRD_PARTY_NOTICES.md'), 'ZIP must contain THIRD_PARTY_NOTICES.md');
      assert(res1.files.includes('MOTIONSCOPE_INSTALLATION.md'), 'ZIP must contain MOTIONSCOPE_INSTALLATION.md');
      assert(res1.files.includes('popup.html') && res1.files.includes('report.html') && res1.files.includes('collector.js'));

      // CLI --verify passes
      const scriptPath = path.join(ROOT, 'motionscope', 'package-extension.cjs');
      const verCli = spawnSync(process.execPath, [scriptPath, '--verify', res1.zipPath], { encoding: 'utf8' });
      assert.equal(verCli.status, 0, `--verify CLI failed: ${verCli.stderr}`);
      const verOut = JSON.parse(verCli.stdout);
      assert.equal(verOut.ok, true);
      assert.equal(verOut.manifestVersion, 3);
      assert.deepEqual([...verOut.permissions].sort(), ['activeTab', 'scripting', 'storage']);

      // CLI --extract passes and matches original files byte-for-byte
      const extractDir = path.join(tmp, 'extracted');
      const extCli = spawnSync(process.execPath, [scriptPath, '--extract', res1.zipPath, extractDir], { encoding: 'utf8' });
      assert.equal(extCli.status, 0, `--extract CLI failed: ${extCli.stderr}`);
      const origManifest = fs.readFileSync(path.join(ROOT, 'motionscope', 'extension', 'manifest.json'));
      const extractedManifest = fs.readFileSync(path.join(extractDir, 'manifest.json'));
      assert(origManifest.equals(extractedManifest), 'Extracted manifest.json must match source byte-for-byte');
      const origLicense = fs.readFileSync(path.join(ROOT, 'LICENSE'));
      const extractedLicense = fs.readFileSync(path.join(extractDir, 'LICENSE'));
      assert(origLicense.equals(extractedLicense), 'Extracted LICENSE must match repo root LICENSE byte-for-byte');
    } finally {
      rmrf(tmp);
    }
  });

  await test('packageExtension() excludes hidden files, symlinks, and test files', () => {
    const tmp = makeTempDir('zephyr-ms-excl-');
    try {
      const fixtureExt = path.join(tmp, 'ext');
      fs.cpSync(path.join(ROOT, 'motionscope', 'extension'), fixtureExt, { recursive: true });
      fs.writeFileSync(path.join(fixtureExt, '.DS_Store'), 'junk');
      fs.writeFileSync(path.join(fixtureExt, '.env'), 'SECRET=1');
      fs.writeFileSync(path.join(fixtureExt, 'extra.test.js'), 'test();');
      fs.writeFileSync(path.join(fixtureExt, 'extra.spec.cjs'), 'spec();');
      fs.mkdirSync(path.join(fixtureExt, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(fixtureExt, 'tests', 'fixture.js'), 'fixture();');
      const outside = path.join(tmp, 'outside.txt');
      fs.writeFileSync(outside, 'secret-outside');
      fs.symlinkSync(outside, path.join(fixtureExt, 'linked.js'));

      const outDir = path.join(tmp, 'dist');
      const res = packager.packageExtension({ extDir: fixtureExt, outDir, version: '1.0.0' });
      for (const forbidden of ['.DS_Store', '.env', 'extra.test.js', 'extra.spec.cjs', 'tests/fixture.js', 'linked.js']) {
        assert(!res.files.includes(forbidden), `Forbidden file was packaged into ZIP: ${forbidden}`);
      }
    } finally {
      rmrf(tmp);
    }
  });

  await test('Tampered ZIP is rejected by --verify and --extract before writing any files', () => {
    const tmp = makeTempDir('zephyr-ms-tamper-');
    try {
      const outDir = path.join(tmp, 'dist');
      const res = packager.packageExtension({ outDir, version: '1.0.0' });
      const raw = Buffer.from(fs.readFileSync(res.zipPath));
      // Flip a payload byte near the middle of the ZIP archive
      const flipIdx = Math.floor(raw.length / 3);
      raw[flipIdx] ^= 0xff;
      const tamperedPath = path.join(tmp, 'tampered.zip');
      fs.writeFileSync(tamperedPath, raw);

      assert.throws(() => packager.verifyExtensionZip(tamperedPath), /CRC-32|Invalid|mismatch|Truncated/i);

      const extractDir = path.join(tmp, 'should-not-populate');
      assert.throws(() => packager.extractExtensionZip(tamperedPath, extractDir), /CRC-32|Invalid|mismatch|Truncated/i);
      assert(!fs.existsSync(extractDir), 'Failed extraction must not create output directory');
    } finally {
      rmrf(tmp);
    }
  });

  await test('Path-traversal ZIP entry is rejected by verifyExtensionZip and extractExtensionZip', () => {
    const tmp = makeTempDir('zephyr-ms-traversal-');
    try {
      // Build a valid ZIP and rewrite an entry filename in both LFH and CD to ../evil.txt
      const valid = encodeZip([{ name: 'abcdefghij.txt', data: 'payload' }]);
      const mutated = Buffer.from(valid);
      const needle = Buffer.from('abcdefghij.txt', 'utf8');
      const replacement = Buffer.from('../evil123.txt', 'utf8');
      assert.equal(needle.length, replacement.length);
      let idx = mutated.indexOf(needle);
      let replacedCount = 0;
      while (idx !== -1) {
        replacement.copy(mutated, idx);
        replacedCount += 1;
        idx = mutated.indexOf(needle, idx + needle.length);
      }
      assert.equal(replacedCount, 2, 'Expected filename in both LFH and CD');

      const evilZip = path.join(tmp, 'evil.zip');
      fs.writeFileSync(evilZip, mutated);
      assert.throws(() => packager.verifyExtensionZip(evilZip), /unsafe path segment/i);
      assert.throws(() => packager.extractExtensionZip(evilZip, path.join(tmp, 'out')), /unsafe path segment/i);
    } finally {
      rmrf(tmp);
    }
  });

  await test('Strict MV3 manifest & version falsification tests reject missing/over-privileged/weak-CSP manifests', () => {
    const baseManifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'motionscope', 'extension', 'manifest.json'), 'utf8')
    );
    assert.doesNotThrow(() => packager.validateManifest(baseManifest));

    // Wrong manifest_version
    assert.throws(
      () => packager.validateManifest({ ...baseManifest, manifest_version: 2 }),
      /manifest_version must be 3/i
    );

    // Over-privileged permissions
    assert.throws(
      () => packager.validateManifest({ ...baseManifest, permissions: ['activeTab', 'scripting', 'storage', 'tabs'] }),
      /exact set/i
    );
    assert.throws(
      () => packager.validateManifest({ ...baseManifest, permissions: ['activeTab', 'storage'] }),
      /exact set/i
    );

    // Non-empty host_permissions / optional_host_permissions / optional_permissions
    assert.throws(
      () => packager.validateManifest({ ...baseManifest, host_permissions: ['<all_urls>'] }),
      /host_permissions/i
    );
    assert.throws(
      () => packager.validateManifest({ ...baseManifest, optional_host_permissions: ['https://*/*'] }),
      /optional_host_permissions/i
    );
    assert.throws(
      () => packager.validateManifest({ ...baseManifest, optional_permissions: ['cookies'] }),
      /optional_permissions/i
    );

    // Missing or weakened CSP
    assert.throws(
      () => packager.validateManifest({ ...baseManifest, content_security_policy: {} }),
      /extension_pages/i
    );
    assert.throws(
      () => packager.validateManifest({
        ...baseManifest,
        content_security_policy: {
          extension_pages: "default-src 'self'; script-src 'self'; object-src 'none'"
        }
      }),
      /connect-src/i
    );
    assert.throws(
      () => packager.validateManifest({
        ...baseManifest,
        content_security_policy: {
          extension_pages: "default-src 'self'; script-src 'self' 'unsafe-eval'; object-src 'none'; connect-src 'none'"
        }
      }),
      /script-src|forbidden/i
    );

    // Missing manifest.json during packaging
    const tmp = makeTempDir('zephyr-ms-nomani-');
    try {
      const noManiDir = path.join(tmp, 'ext');
      fs.cpSync(path.join(ROOT, 'motionscope', 'extension'), noManiDir, { recursive: true });
      fs.unlinkSync(path.join(noManiDir, 'manifest.json'));
      assert.throws(() => packager.packageExtension({ extDir: noManiDir, outDir: path.join(tmp, 'dist') }), /manifest\.json not found/i);

      // Invalid release version
      assert.throws(() => packager.packageExtension({ outDir: path.join(tmp, 'dist'), version: '1.0.0;rm -rf /' }), /Invalid ZEPHYR_RELEASE_VERSION/i);
    } finally {
      rmrf(tmp);
    }
  });

  await test('AUD-PR49-001 falsification: extractExtensionZip rejects pre-existing dangling symlink without creating outside target', () => {
    const tmp = makeTempDir('zephyr-ms-dangling-');
    try {
      const distDir = path.join(tmp, 'dist');
      const res = packager.packageExtension({ outDir: distDir, version: '1.0.0' });
      const extractDir = path.join(tmp, 'extracted');
      fs.mkdirSync(extractDir, { recursive: true });
      const outsideNonExistent = path.join(tmp, 'outside-never-create.json');
      fs.symlinkSync(outsideNonExistent, path.join(extractDir, 'manifest.json'));

      assert.throws(
        () => packager.extractExtensionZip(res.zipPath, extractDir),
        /symlink/i
      );
      assert.equal(
        fs.existsSync(outsideNonExistent),
        false,
        'Dangling symlink target outside extractDir must never be created'
      );
    } finally {
      rmrf(tmp);
    }
  });

  await test('AUD-PR49-002 falsification: validateManifest rejects duplicate CSP directives (W3C first-wins bypass)', () => {
    const baseManifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'motionscope', 'extension', 'manifest.json'), 'utf8')
    );
    assert.throws(
      () => packager.validateManifest({
        ...baseManifest,
        content_security_policy: {
          extension_pages: "default-src 'self'; script-src 'self'; object-src 'none'; connect-src 'self'; connect-src 'none'"
        }
      }),
      /duplicate/i
    );
  });

  await test('installed.test.cjs resolves MOTIONSCOPE_EXTENSION_DIR override and defaults to motionscope/extension', () => {
    const defaultDir = installedTest.resolveExtensionDir({});
    assert.equal(defaultDir, path.resolve(ROOT, 'motionscope', 'extension'));

    const customDir = installedTest.resolveExtensionDir({ MOTIONSCOPE_EXTENSION_DIR: './motionscope/dist/extracted' });
    assert.equal(customDir, path.resolve('./motionscope/dist/extracted'));

    const blankDir = installedTest.resolveExtensionDir({ MOTIONSCOPE_EXTENSION_DIR: '   ' });
    assert.equal(blankDir, path.resolve(ROOT, 'motionscope', 'extension'));
  });

  await test('docs/engineering/MOTIONSCOPE_INSTALLATION.md covers unpacked Chromium install, SHA-256, privacy, and caveats', () => {
    const docPath = path.join(ROOT, 'docs', 'engineering', 'MOTIONSCOPE_INSTALLATION.md');
    assert(fs.existsSync(docPath), 'Missing docs/engineering/MOTIONSCOPE_INSTALLATION.md');
    const doc = fs.readFileSync(docPath, 'utf8');

    assert(doc.includes('chrome://extensions'), 'Guide must document chrome://extensions');
    assert(doc.includes('edge://extensions') && doc.includes('brave://extensions'), 'Guide must document Edge and Brave');
    assert(doc.includes('Load unpacked') && doc.includes('Developer mode'), 'Guide must document Developer mode + Load unpacked');
    assert(doc.includes('SHA256SUMS.txt'), 'Guide must document SHA256SUMS.txt verification');
    assert(doc.includes('activeTab') && doc.includes('scripting') && doc.includes('storage'), 'Guide must document minimal permissions');
    assert(/connect-src 'none'/.test(doc), 'Guide must document connect-src none CSP');
    assert(/zero PII/i.test(doc) && /zero network/i.test(doc), 'Guide must document zero PII and zero network');
    assert(/compositor/i.test(doc) && /LoAF/i.test(doc) && /hidden-tab/i.test(doc), 'Guide must document rAF/compositor/LoAF/hidden-tab caveats');
    assert(/zero-cost/i.test(doc) && /Chrome Web Store/i.test(doc), 'Guide must disclose zero-cost GitHub Releases distribution vs paid Chrome Web Store');
  });

  await test('Static security & policy audit of build-motionscope-chromium in .github/workflows/zephyr-release.yml', () => {
    const wfPath = path.join(ROOT, '.github', 'workflows', 'zephyr-release.yml');
    const yml = fs.readFileSync(wfPath, 'utf8');

    // All uses: lines must be pinned to 40-char commit SHAs
    const usesMatches = [...yml.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map(m => m[1]);
    assert(usesMatches.length >= 13, `Expected >=13 pinned GitHub Actions uses: entries, found ${usesMatches.length}`);
    for (const ref of usesMatches) {
      assert(/^[^@]+@[0-9a-f]{40}$/.test(ref), `Unpinned Action in zephyr-release.yml: ${ref}`);
    }

    // Top-level permissions must remain contents: read
    const beforeJobs = yml.split(/^jobs:/m)[0];
    assert(/permissions:\s*\n\s+contents:\s*read\b/.test(beforeJobs), 'Top-level workflow permissions must be contents: read');
    assert(!/contents:\s*write\b/.test(beforeJobs), 'Top-level workflow permissions must NOT grant contents: write');

    // build-motionscope-chromium job checks
    const msSection = yml.split(/^\s{2}build-motionscope-chromium:/m)[1]?.split(/^\s{2}publish-release:/m)[0] || '';
    assert(msSection.length > 0, 'Missing build-motionscope-chromium job in .github/workflows/zephyr-release.yml');
    assert(/needs:\s*preflight\b/.test(msSection), 'build-motionscope-chromium must need preflight');
    assert(/timeout-minutes:\s*20\b/.test(msSection), 'build-motionscope-chromium must set timeout-minutes: 20');
    assert(/fail-fast:\s*false\b/.test(msSection), 'build-motionscope-chromium must set fail-fast: false');
    assert(msSection.includes('ubuntu-latest'), 'build-motionscope-chromium must test on ubuntu-latest');
    assert(msSection.includes('windows-latest'), 'build-motionscope-chromium must test on windows-latest');
    assert(msSection.includes('macos-15-intel'), 'build-motionscope-chromium must test on macos-15-intel');
    assert(!/contents:\s*write\b/.test(msSection), 'build-motionscope-chromium must NOT request contents: write');
    assert(msSection.includes('motionscope/package-extension.cjs'), 'build-motionscope-chromium must run package-extension.cjs');
    assert(msSection.includes("'--verify'") || msSection.includes('--verify'), 'build-motionscope-chromium must run --verify');
    assert(msSection.includes("'--extract'") || msSection.includes('--extract'), 'build-motionscope-chromium must run --extract');
    assert(msSection.includes('MOTIONSCOPE_EXTENSION_DIR'), 'build-motionscope-chromium must set MOTIONSCOPE_EXTENSION_DIR');
    assert(msSection.includes('motionscope/tests/installed.test.cjs'), 'build-motionscope-chromium must run installed.test.cjs');
    assert(msSection.includes('if-no-files-found: error'), 'build-motionscope-chromium upload-artifact must fail on missing files');

    // Zero Chrome Web Store paid/publishing secrets anywhere in workflow
    for (const secret of ['CHROME_CLIENT_ID', 'CHROME_CLIENT_SECRET', 'CHROME_REFRESH_TOKEN', 'CHROME_EXTENSION_ID', 'WEBSTORE_API_KEY']) {
      assert(!yml.includes(secret), `Workflow must not reference Chrome Web Store secret ${secret}`);
    }

    // publish-release needs must include build-motionscope-chromium and stage MOTIONSCOPE_INSTALLATION.md
    const publishSection = yml.split(/^\s{2}publish-release:/m)[1] || '';
    assert(
      /needs:\s*\[[^\]]*preflight[^\]]*build-win-x64[^\]]*build-linux-x64[^\]]*build-macos-x64-dmg[^\]]*build-macos-arm64-dmg[^\]]*build-motionscope-chromium[^\]]*\]/.test(publishSection),
      'publish-release needs must include preflight, build-win-x64, build-linux-x64, build-macos-x64-dmg, build-macos-arm64-dmg, and build-motionscope-chromium'
    );
    assert(publishSection.includes('MOTIONSCOPE_INSTALLATION.md'), 'publish-release must stage MOTIONSCOPE_INSTALLATION.md');
  });

  console.log(`\nRelease MotionScope Chromium tests finished: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    console.error('Failed tests:', failures.join(', '));
    process.exitCode = 1;
  }
}

main();
