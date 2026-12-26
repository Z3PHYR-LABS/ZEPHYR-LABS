'use strict';

/**
 * Zephyr Labs — Zero-Dependency MotionScope Chromium MV3 Extension Packager & Verifier
 *
 * Packages `motionscope/extension/` (excluding hidden files, symlinks, and tests)
 * together with `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `docs/engineering/MOTIONSCOPE_INSTALLATION.md`
 * into a deterministic, uncompressed PKZIP Store archive with IEEE 802.3 CRC-32 using
 * `motionscope/portable-zip.cjs` (zero new npm dependencies).
 *
 * Strictly validates `manifest.json` before writing and during `--verify` / `--extract`.
 *
 * Usage:
 *   node motionscope/package-extension.cjs [--out <dir>] [--version <semver>] [--ext-dir <dir>]
 *   node motionscope/package-extension.cjs --verify <zipPath>
 *   node motionscope/package-extension.cjs --extract <zipPath> <outDir>
 *
 * License: MIT
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { encodeZip, readPortableZip, validateZipEntryName } = require('./portable-zip.cjs');
const { validateReleaseVersion, DEFAULT_RELEASE_VERSION } = require('../desktop/prepare.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_EXT_DIR = path.resolve(__dirname, 'extension');
const DEFAULT_OUT_DIR = path.resolve(__dirname, 'dist');

const EXACT_PERMISSIONS = Object.freeze(['activeTab', 'scripting', 'storage']);
const REQUIRED_FILES = Object.freeze([
  'manifest.json',
  'popup.html',
  'popup.js',
  'report.html',
  'report.js',
  'collector.js',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'MOTIONSCOPE_INSTALLATION.md'
]);

const EXTRA_ROOT_DOCS = Object.freeze([
  { zipName: 'LICENSE', repoRelPath: 'LICENSE' },
  { zipName: 'THIRD_PARTY_NOTICES.md', repoRelPath: 'THIRD_PARTY_NOTICES.md' },
  { zipName: 'MOTIONSCOPE_INSTALLATION.md', repoRelPath: path.join('docs', 'engineering', 'MOTIONSCOPE_INSTALLATION.md') }
]);

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function isExcludedExtensionPath(relPosixPath) {
  const segments = relPosixPath.split('/');
  for (const seg of segments) {
    if (!seg || seg.startsWith('.')) return true;
    if (seg === 'tests' || seg === '__tests__' || seg === 'node_modules') return true;
  }
  const base = segments[segments.length - 1];
  if (/\.(?:test|spec)\.[a-z0-9]+$/i.test(base)) return true;
  return false;
}

function validateManifest(manifest, packagedFiles = null) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('Invalid manifest.json: must be a JSON object');
  }
  if (manifest.manifest_version !== 3) {
    throw new Error(`Invalid manifest.json: manifest_version must be 3 (got ${JSON.stringify(manifest.manifest_version)})`);
  }
  if (typeof manifest.name !== 'string' || manifest.name.trim().length === 0) {
    throw new Error('Invalid manifest.json: name must be a non-empty string');
  }
  if (typeof manifest.version !== 'string' || !/^\d+(?:\.\d+){0,3}$/.test(manifest.version)) {
    throw new Error(`Invalid manifest.json: version must match Chrome MV3 numeric format (got ${JSON.stringify(manifest.version)})`);
  }

  if (!Array.isArray(manifest.permissions)) {
    throw new Error('Invalid manifest.json: permissions must be an array');
  }
  const perms = manifest.permissions.map(String);
  const uniquePerms = [...new Set(perms)].sort();
  if (
    perms.length !== EXACT_PERMISSIONS.length ||
    uniquePerms.length !== EXACT_PERMISSIONS.length ||
    !EXACT_PERMISSIONS.every((p, idx) => uniquePerms[idx] === p)
  ) {
    throw new Error(
      `Invalid manifest.json: permissions must be exact set ${JSON.stringify(EXACT_PERMISSIONS)} (got ${JSON.stringify(manifest.permissions)})`
    );
  }

  if (manifest.host_permissions !== undefined) {
    if (!Array.isArray(manifest.host_permissions) || manifest.host_permissions.length > 0) {
      throw new Error('Invalid manifest.json: host_permissions must be omitted or empty');
    }
  }
  if (manifest.optional_host_permissions !== undefined) {
    if (!Array.isArray(manifest.optional_host_permissions) || manifest.optional_host_permissions.length > 0) {
      throw new Error('Invalid manifest.json: optional_host_permissions must be omitted or empty');
    }
  }
  if (manifest.optional_permissions !== undefined) {
    if (!Array.isArray(manifest.optional_permissions) || manifest.optional_permissions.length > 0) {
      throw new Error('Invalid manifest.json: optional_permissions must be omitted or empty');
    }
  }

  const csp = manifest.content_security_policy?.extension_pages;
  if (typeof csp !== 'string' || csp.trim().length === 0) {
    throw new Error('Invalid manifest.json: content_security_policy.extension_pages must be explicitly set');
  }
  const directives = new Map();
  for (const part of csp.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const key = tokens[0].toLowerCase();
    if (directives.has(key)) {
      throw new Error(`Invalid manifest.json CSP: duplicate directive "${key}"`);
    }
    directives.set(key, tokens.slice(1));
  }
  const mustHave = [
    ['default-src', "'self'"],
    ['script-src', "'self'"],
    ['object-src', "'none'"],
    ['connect-src', "'none'"]
  ];
  for (const [dir, expectedVal] of mustHave) {
    const vals = directives.get(dir);
    if (!vals || vals.length !== 1 || vals[0] !== expectedVal) {
      throw new Error(`Invalid manifest.json CSP: ${dir} must be strictly ${expectedVal} (got ${JSON.stringify(vals || null)})`);
    }
  }
  if (/unsafe-eval|unsafe-inline|https?:|wss?:|\*/i.test(csp)) {
    throw new Error(`Invalid manifest.json CSP: forbidden directive token in "${csp}"`);
  }

  if (Array.isArray(packagedFiles)) {
    const fileSet = new Set(packagedFiles);
    if (manifest.action?.default_popup && !fileSet.has(manifest.action.default_popup)) {
      throw new Error(`Invalid manifest.json: action.default_popup "${manifest.action.default_popup}" missing from package`);
    }
    if (manifest.icons && typeof manifest.icons === 'object') {
      for (const iconPath of Object.values(manifest.icons)) {
        if (typeof iconPath !== 'string' || !fileSet.has(iconPath)) {
          throw new Error(`Invalid manifest.json: icon "${iconPath}" missing from package`);
        }
      }
    }
  }

  return manifest;
}

function collectExtensionEntries(extDir = DEFAULT_EXT_DIR, options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : REPO_ROOT;
  const resolvedExtDir = path.resolve(extDir);
  if (!fs.existsSync(resolvedExtDir) || !fs.statSync(resolvedExtDir).isDirectory()) {
    throw new Error(`Extension directory not found: ${resolvedExtDir}`);
  }
  const realExtRoot = fs.realpathSync(resolvedExtDir);
  const entries = [];
  const seenNames = new Set();

  function walk(currentDir, relPrefix) {
    const dirents = fs.readdirSync(currentDir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const dirent of dirents) {
      if (dirent.isSymbolicLink()) continue;
      const relPosix = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;
      if (isExcludedExtensionPath(relPosix)) continue;

      const fullPath = path.join(currentDir, dirent.name);
      const lstat = fs.lstatSync(fullPath);
      if (lstat.isSymbolicLink()) continue;

      if (lstat.isDirectory()) {
        walk(fullPath, relPosix);
      } else if (lstat.isFile()) {
        const realFile = fs.realpathSync(fullPath);
        if (realFile !== realExtRoot && !realFile.startsWith(realExtRoot + path.sep)) {
          throw new Error(`Extension file escapes extension directory: ${fullPath}`);
        }
        validateZipEntryName(relPosix);
        if (seenNames.has(relPosix)) {
          throw new Error(`Duplicate extension entry: ${relPosix}`);
        }
        seenNames.add(relPosix);
        entries.push({
          name: relPosix,
          data: new Uint8Array(fs.readFileSync(realFile))
        });
      }
    }
  }

  walk(realExtRoot, '');

  for (const doc of EXTRA_ROOT_DOCS) {
    const docPath = path.resolve(repoRoot, doc.repoRelPath);
    if (!fs.existsSync(docPath)) {
      throw new Error(`Required release compliance/documentation file missing: ${docPath}`);
    }
    const stat = fs.lstatSync(docPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`Required release file must be a regular non-symlink file: ${docPath}`);
    }
    if (seenNames.has(doc.zipName)) {
      throw new Error(`Extension directory already contains reserved root entry: ${doc.zipName}`);
    }
    seenNames.add(doc.zipName);
    entries.push({
      name: doc.zipName,
      data: new Uint8Array(fs.readFileSync(docPath))
    });
  }

  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return entries;
}

function verifyExtensionZip(zipPath) {
  const resolvedZip = path.resolve(zipPath);
  if (!fs.existsSync(resolvedZip)) {
    throw new Error(`Extension ZIP not found: ${resolvedZip}`);
  }
  const stat = fs.lstatSync(resolvedZip);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error(`Extension ZIP must be a regular non-symlink file: ${resolvedZip}`);
  }

  const bytes = new Uint8Array(fs.readFileSync(resolvedZip));
  const parsed = readPortableZip(bytes);

  for (const fileName of parsed.files) {
    validateZipEntryName(fileName);
    if (isExcludedExtensionPath(fileName)) {
      throw new Error(`Extension ZIP contains forbidden hidden or test entry: ${fileName}`);
    }
  }

  for (const reqFile of REQUIRED_FILES) {
    if (!parsed.entries.has(reqFile)) {
      throw new Error(`Extension ZIP is missing required entry: ${reqFile}`);
    }
  }

  const manifestBytes = parsed.entries.get('manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(utf8Decoder.decode(manifestBytes));
  } catch (err) {
    throw new Error(`Failed to parse manifest.json inside ZIP: ${err.message}`);
  }
  validateManifest(manifest, parsed.files);

  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  return {
    ok: true,
    zipPath: resolvedZip,
    sha256,
    totalBytes: bytes.length,
    entryCount: parsed.files.length,
    files: parsed.files,
    manifest,
    entries: parsed.entries
  };
}

function packageExtension(options = {}) {
  const rawVersion = options.version || process.env.ZEPHYR_RELEASE_VERSION || DEFAULT_RELEASE_VERSION;
  const version = validateReleaseVersion(rawVersion);
  const extDir = options.extDir ? path.resolve(options.extDir) : DEFAULT_EXT_DIR;
  const outDir = options.outDir ? path.resolve(options.outDir) : DEFAULT_OUT_DIR;
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : REPO_ROOT;

  const entries = collectExtensionEntries(extDir, { repoRoot });
  const fileNames = entries.map(e => e.name);

  const manifestEntry = entries.find(e => e.name === 'manifest.json');
  if (!manifestEntry) {
    throw new Error(`manifest.json not found in ${extDir}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(utf8Decoder.decode(manifestEntry.data));
  } catch (err) {
    throw new Error(`Invalid manifest.json JSON in ${extDir}: ${err.message}`);
  }
  validateManifest(manifest, fileNames);

  for (const reqFile of REQUIRED_FILES) {
    if (!fileNames.includes(reqFile)) {
      throw new Error(`Required file missing from extension package: ${reqFile}`);
    }
  }

  const zipBytes = encodeZip(entries);
  fs.mkdirSync(outDir, { recursive: true });
  const zipFilename = `Zephyr-motionscope-${version}-chromium-mv3.zip`;
  const zipPath = path.join(outDir, zipFilename);
  fs.writeFileSync(zipPath, zipBytes);

  const verified = verifyExtensionZip(zipPath);
  return {
    ok: true,
    version,
    zipFilename,
    zipPath: verified.zipPath,
    sha256: verified.sha256,
    totalBytes: verified.totalBytes,
    entryCount: verified.entryCount,
    files: verified.files
  };
}

function extractExtensionZip(zipPath, outDir) {
  const verified = verifyExtensionZip(zipPath);
  const resolvedOutDir = path.resolve(outDir);
  fs.mkdirSync(resolvedOutDir, { recursive: true });
  const realOutDir = fs.realpathSync(resolvedOutDir);

  for (const [name, data] of verified.entries.entries()) {
    validateZipEntryName(name);
    const targetPath = path.resolve(realOutDir, ...name.split('/'));
    if (targetPath !== realOutDir && !targetPath.startsWith(realOutDir + path.sep)) {
      throw new Error(`Refusing to extract entry outside target directory: ${name}`);
    }
    const parentDir = path.dirname(targetPath);
    fs.mkdirSync(parentDir, { recursive: true });
    const realParent = fs.realpathSync(parentDir);
    if (realParent !== realOutDir && !realParent.startsWith(realOutDir + path.sep)) {
      throw new Error(`Refusing to extract through symlinked parent directory: ${name}`);
    }
    const existing = fs.lstatSync(targetPath, { throwIfNoEntry: false });
    if (existing && (existing.isSymbolicLink() || !existing.isFile())) {
      throw new Error(`Refusing to overwrite symlink or non-regular file at extraction target: ${targetPath}`);
    }
    fs.writeFileSync(targetPath, data);
  }

  return {
    ok: true,
    zipPath: verified.zipPath,
    outDir: realOutDir,
    sha256: verified.sha256,
    entryCount: verified.entryCount,
    files: verified.files
  };
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let mode = 'package';
  let outDir = DEFAULT_OUT_DIR;
  let extDir = DEFAULT_EXT_DIR;
  let version = null;
  let zipPath = null;
  let extractOutDir = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--verify') {
      mode = 'verify';
      zipPath = args[++i];
    } else if (a === '--extract') {
      mode = 'extract';
      zipPath = args[++i];
      extractOutDir = args[++i];
    } else if (a === '--out') {
      outDir = args[++i];
    } else if (a === '--ext-dir') {
      extDir = args[++i];
    } else if (a === '--version') {
      version = args[++i];
    } else {
      throw new Error(`Unknown CLI argument: ${a}`);
    }
  }

  return { mode, outDir, extDir, version, zipPath, extractOutDir };
}

module.exports = {
  EXACT_PERMISSIONS,
  REQUIRED_FILES,
  isExcludedExtensionPath,
  validateManifest,
  collectExtensionEntries,
  packageExtension,
  verifyExtensionZip,
  extractExtensionZip
};

if (require.main === module) {
  try {
    const opts = parseCliArgs(process.argv);
    if (opts.mode === 'verify') {
      if (!opts.zipPath) throw new Error('Usage: node motionscope/package-extension.cjs --verify <zipPath>');
      const res = verifyExtensionZip(opts.zipPath);
      console.log(JSON.stringify({
        ok: res.ok,
        mode: 'verify',
        zipPath: res.zipPath,
        sha256: res.sha256,
        totalBytes: res.totalBytes,
        entryCount: res.entryCount,
        manifestVersion: res.manifest.manifest_version,
        permissions: res.manifest.permissions,
        files: res.files
      }));
    } else if (opts.mode === 'extract') {
      if (!opts.zipPath || !opts.extractOutDir) {
        throw new Error('Usage: node motionscope/package-extension.cjs --extract <zipPath> <outDir>');
      }
      const res = extractExtensionZip(opts.zipPath, opts.extractOutDir);
      console.log(JSON.stringify({
        ok: res.ok,
        mode: 'extract',
        zipPath: res.zipPath,
        outDir: res.outDir,
        sha256: res.sha256,
        entryCount: res.entryCount,
        files: res.files
      }));
    } else {
      const res = packageExtension({
        outDir: opts.outDir,
        extDir: opts.extDir,
        version: opts.version
      });
      console.log(JSON.stringify(res));
    }
  } catch (err) {
    console.error(`MotionScope extension packager failed: ${err && err.message ? err.message : err}`);
    process.exit(1);
  }
}
