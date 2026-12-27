'use strict';

/**
 * Zephyr Labs — Zero-Dependency Release Checksum & Manifest Generator
 *
 * Pure Node.js (node:crypto, node:fs, node:path) CLI & module that hashes all
 * release files in an input directory (sorted deterministically by basename,
 * rejecting symlinks, subdirectories, non-regular files, and empty files),
 * writes standard GNU-format SHA256SUMS.txt (`<sha256>  <filename>`) and
 * release-manifest.json, and verifies checksums against disk in --verify mode.
 *
 * Usage:
 *   node scripts/generate-release-checksums.cjs <inputDir> [--version <v>] [--tag <t>] [--commit <sha>] [--out-sums <path>] [--out-manifest <path>]
 *   node scripts/generate-release-checksums.cjs <inputDir> --verify [--sums <path>] [--manifest <path>]
 *
 * License: MIT
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SUMS_FILENAME = 'SHA256SUMS.txt';
const DEFAULT_MANIFEST_FILENAME = 'release-manifest.json';
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256File(filePath) {
  const lst = fs.lstatSync(filePath);
  if (lst.isSymbolicLink()) {
    throw new Error(`Refusing to hash symlink: ${filePath}`);
  }
  if (!lst.isFile()) {
    throw new Error(`Refusing to hash non-regular file: ${filePath}`);
  }
  if (lst.size === 0) {
    throw new Error(`Refusing to hash empty file (0 bytes): ${filePath}`);
  }
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return { sha256: hash.digest('hex'), sizeBytes: lst.size };
}

const SAFE_RELEASE_FILENAME_RE = /^[A-Za-z0-9._-]+$/;

function assertSafeFilename(filename) {
  if (
    typeof filename !== 'string' ||
    !filename ||
    filename === '.' ||
    filename === '..' ||
    !SAFE_RELEASE_FILENAME_RE.test(filename) ||
    path.basename(filename) !== filename
  ) {
    throw new Error(`Unsafe or invalid release filename: "${filename}"`);
  }
}

function assertNotSymlinkIfPresent(filePath, label) {
  let lst;
  try {
    lst = fs.lstatSync(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  if (lst.isSymbolicLink()) {
    throw new Error(`Refusing to use symlinked ${label}: ${filePath}`);
  }
  if (!lst.isFile()) {
    throw new Error(`${label} must be a regular non-symlink file: ${filePath}`);
  }
  return lst;
}

function generateChecksums(inputDir, options = {}) {
  if (!inputDir) {
    throw new Error('Input directory is required');
  }
  const absDir = path.resolve(inputDir);
  if (!fs.existsSync(absDir)) {
    throw new Error(`Input directory does not exist: ${absDir}`);
  }
  const dirStat = fs.lstatSync(absDir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error(`Input path must be a real directory (not symlink/file): ${absDir}`);
  }

  const outSumsPath = path.resolve(options.outSums || path.join(absDir, DEFAULT_SUMS_FILENAME));
  const outManifestPath = path.resolve(options.outManifest || path.join(absDir, DEFAULT_MANIFEST_FILENAME));
  assertNotSymlinkIfPresent(outSumsPath, 'checksum output file');
  assertNotSymlinkIfPresent(outManifestPath, 'manifest output file');
  const skipSet = new Set([outSumsPath, outManifestPath]);

  const rawNames = fs.readdirSync(absDir).sort(compareAscii);
  const files = [];

  for (const name of rawNames) {
    assertSafeFilename(name);
    const fullPath = path.join(absDir, name);
    if (skipSet.has(fullPath)) continue;

    const lst = fs.lstatSync(fullPath);
    if (lst.isSymbolicLink()) {
      throw new Error(`Release directory contains forbidden symlink: ${name}`);
    }
    if (lst.isDirectory()) {
      throw new Error(`Release directory contains forbidden subdirectory: ${name}`);
    }
    if (!lst.isFile()) {
      throw new Error(`Release directory contains non-regular file: ${name}`);
    }
    if (lst.size === 0) {
      throw new Error(`Release directory contains empty file (0 bytes): ${name}`);
    }

    const { sha256, sizeBytes } = sha256File(fullPath);
    files.push({ filename: name, sizeBytes, sha256 });
  }

  if (files.length === 0) {
    throw new Error(`No release files found in ${absDir}`);
  }

  const sumsContent = files.map(f => `${f.sha256}  ${f.filename}`).join('\n') + '\n';
  fs.mkdirSync(path.dirname(outSumsPath), { recursive: true });
  fs.writeFileSync(outSumsPath, sumsContent, 'utf8');

  const manifest = {
    schemaVersion: 1,
    generatedAt: options.generatedAt || new Date().toISOString(),
    version: options.version || null,
    tag: options.tag || null,
    commit: options.commit || null,
    algorithm: 'sha256',
    fileCount: files.length,
    files
  };
  fs.mkdirSync(path.dirname(outManifestPath), { recursive: true });
  fs.writeFileSync(outManifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  return {
    ok: true,
    inputDir: absDir,
    sumsPath: outSumsPath,
    manifestPath: outManifestPath,
    fileCount: files.length,
    files,
    manifest
  };
}

function parseSumsContent(content) {
  const lines = String(content || '')
    .split(/\r?\n/)
    .filter(line => line.length > 0);
  if (lines.length === 0) {
    throw new Error('SHA256SUMS.txt is empty');
  }
  const entries = [];
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    if (!match) {
      throw new Error(`Malformed SHA256SUMS.txt line ${i + 1}: "${line}"`);
    }
    const sha256 = match[1];
    const filename = match[2];
    assertSafeFilename(filename);
    if (seen.has(filename)) {
      throw new Error(`Duplicate filename in SHA256SUMS.txt: ${filename}`);
    }
    seen.add(filename);
    entries.push({ filename, sha256 });
  }
  return entries;
}

function verifyChecksums(inputDir, options = {}) {
  if (!inputDir) {
    throw new Error('Input directory is required');
  }
  const absDir = path.resolve(inputDir);
  if (!fs.existsSync(absDir)) {
    throw new Error(`Input directory does not exist: ${absDir}`);
  }
  const dirStat = fs.lstatSync(absDir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error(`Input path must be a real directory (not symlink/file): ${absDir}`);
  }

  const sumsPath = path.resolve(options.sums || path.join(absDir, DEFAULT_SUMS_FILENAME));
  const manifestPath = path.resolve(options.manifest || path.join(absDir, DEFAULT_MANIFEST_FILENAME));

  const sumsStat = assertNotSymlinkIfPresent(sumsPath, 'checksum file');
  if (!sumsStat) {
    throw new Error(`Missing checksum file: ${sumsPath}`);
  }
  const manifestStat = assertNotSymlinkIfPresent(manifestPath, 'manifest file');
  if (options.manifest && !manifestStat) {
    throw new Error(`Missing manifest file: ${manifestPath}`);
  }

  const expectedEntries = parseSumsContent(fs.readFileSync(sumsPath, 'utf8'));
  const expectedByName = new Map(expectedEntries.map(e => [e.filename, e]));
  const skipSet = new Set([sumsPath, manifestPath]);

  // AUD-PR46-002: Reject any symlink, subdirectory, non-regular file, or unlisted extra file in inputDir
  for (const name of fs.readdirSync(absDir).sort(compareAscii)) {
    assertSafeFilename(name);
    const fullPath = path.join(absDir, name);
    if (skipSet.has(fullPath)) continue;
    const lst = fs.lstatSync(fullPath);
    if (lst.isSymbolicLink()) {
      throw new Error(`Release directory contains forbidden symlink: ${name}`);
    }
    if (lst.isDirectory()) {
      throw new Error(`Release directory contains forbidden subdirectory: ${name}`);
    }
    if (!lst.isFile()) {
      throw new Error(`Release directory contains non-regular file: ${name}`);
    }
    if (!expectedByName.has(name)) {
      throw new Error(`Release directory contains unlisted extra file not in SHA256SUMS.txt: ${name}`);
    }
  }

  const verifiedFiles = [];

  for (const entry of expectedEntries) {
    const targetPath = path.join(absDir, entry.filename);
    if (!fs.existsSync(targetPath)) {
      throw new Error(`Missing release file listed in SHA256SUMS.txt: ${entry.filename}`);
    }
    const { sha256, sizeBytes } = sha256File(targetPath);
    if (!SHA256_HEX_RE.test(entry.sha256) || sha256 !== entry.sha256) {
      throw new Error(`SHA-256 mismatch for ${entry.filename}: expected ${entry.sha256}, actual ${sha256}`);
    }
    verifiedFiles.push({ filename: entry.filename, sizeBytes, sha256 });
  }

  if (manifestStat) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!manifest || !Array.isArray(manifest.files)) {
      throw new Error('Malformed release-manifest.json: missing files array');
    }
    if (manifest.schemaVersion !== 1) {
      throw new Error(`Unsupported release-manifest.json schemaVersion: expected 1, got ${JSON.stringify(manifest.schemaVersion)}`);
    }
    if (manifest.algorithm !== 'sha256') {
      throw new Error(`Unsupported release-manifest.json algorithm: expected "sha256", got ${JSON.stringify(manifest.algorithm)}`);
    }
    if (manifest.fileCount !== verifiedFiles.length) {
      throw new Error(`release-manifest.json fileCount (${manifest.fileCount}) does not match SHA256SUMS.txt (${verifiedFiles.length})`);
    }
    if (manifest.files.length !== verifiedFiles.length) {
      throw new Error(`release-manifest.json file count (${manifest.files.length}) does not match SHA256SUMS.txt (${verifiedFiles.length})`);
    }
    const byName = new Map(verifiedFiles.map(f => [f.filename, f]));
    const seenManifestFiles = new Set();
    for (const mf of manifest.files) {
      if (!mf || typeof mf.filename !== 'string') {
        throw new Error('Malformed release-manifest.json entry: missing filename');
      }
      if (seenManifestFiles.has(mf.filename)) {
        throw new Error(`Duplicate filename in release-manifest.json: ${mf.filename}`);
      }
      seenManifestFiles.add(mf.filename);
      const actual = byName.get(mf.filename);
      if (!actual) {
        throw new Error(`release-manifest.json contains unlisted file: ${mf.filename}`);
      }
      if (mf.sha256 !== actual.sha256) {
        throw new Error(`release-manifest.json hash mismatch for ${mf.filename}`);
      }
      if (mf.sizeBytes !== actual.sizeBytes) {
        throw new Error(`release-manifest.json size mismatch for ${mf.filename}`);
      }
    }
  }

  return {
    ok: true,
    verifiedCount: verifiedFiles.length,
    files: verifiedFiles
  };
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let inputDir = null;
  let verify = false;
  const opts = {};

  const requireFlagValue = (flag, next) => {
    if (next === undefined || next === '' || next.startsWith('--')) {
      throw new Error(`Flag ${flag} requires a value`);
    }
    return next;
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--verify') {
      verify = true;
    } else if (a === '--version') {
      opts.version = requireFlagValue(a, args[++i]);
    } else if (a === '--tag') {
      opts.tag = requireFlagValue(a, args[++i]);
    } else if (a === '--commit') {
      opts.commit = requireFlagValue(a, args[++i]);
    } else if (a === '--out-sums') {
      opts.outSums = requireFlagValue(a, args[++i]);
    } else if (a === '--out-manifest') {
      opts.outManifest = requireFlagValue(a, args[++i]);
    } else if (a === '--sums') {
      opts.sums = requireFlagValue(a, args[++i]);
    } else if (a === '--manifest') {
      opts.manifest = requireFlagValue(a, args[++i]);
    } else if (!a.startsWith('--') && !inputDir) {
      inputDir = a;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }

  if (!inputDir) {
    throw new Error('Usage: node scripts/generate-release-checksums.cjs <inputDir> [--verify] [--version <v>] [--tag <t>] [--commit <sha>]');
  }
  return { inputDir, verify, opts };
}

module.exports = {
  DEFAULT_SUMS_FILENAME,
  DEFAULT_MANIFEST_FILENAME,
  SAFE_RELEASE_FILENAME_RE,
  assertSafeFilename,
  sha256File,
  parseSumsContent,
  generateChecksums,
  verifyChecksums,
  parseCliArgs
};

if (require.main === module) {
  try {
    const { inputDir, verify, opts } = parseCliArgs(process.argv);
    const result = verify ? verifyChecksums(inputDir, opts) : generateChecksums(inputDir, opts);
    console.log(JSON.stringify(result));
  } catch (err) {
    console.error(err && err.message ? err.message : String(err));
    process.exitCode = 1;
  }
}
