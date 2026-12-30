'use strict';

/**
 * electron-builder afterPack hook for Electron Fuses hardening (SYS-060)
 * and HD-2026-12-25-07 packaged artifact exclusion proof.
 *
 * Uses @electron/fuses (MIT, already pinned via electron-builder/app-builder-lib
 * in desktop/package-lock.json) to flip security fuses on the unpacked binary
 * before portable/installer wrapping:
 *   - RunAsNode = false
 *   - EnableCookieEncryption = true
 *   - EnableNodeOptionsEnvironmentVariable = false
 *   - EnableNodeCliInspectArguments = false
 *   - OnlyLoadAppFromAsar = true
 *
 * Also parses resources/app.asar directly (pure Node pickle reader) and fails
 * closed if any node_modules/ directory or any of the 12 HD-2026-12-25-07
 * build-time-only waived packages is present in the distributed app artifact.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const FUSE_V1_INDICES = {
  RunAsNode: 0,
  EnableCookieEncryption: 1,
  EnableNodeOptionsEnvironmentVariable: 2,
  EnableNodeCliInspectArguments: 3,
  EnableEmbeddedAsarIntegrityValidation: 4,
  OnlyLoadAppFromAsar: 5,
  LoadBrowserProcessSpecificV8Snapshot: 6,
  GrantFileProtocolExtraPrivileges: 7
};

const FUSE_STATE_DISABLE = 48; // ASCII '0'
const FUSE_STATE_ENABLE = 49; // ASCII '1'

// Must match exact package names in scripts/audit-compliance.cjs HD07_PINNED_BUILD_WAIVERS
const HD07_WAIVED_PACKAGE_NAMES = [
  'argparse',
  'chownr',
  'graceful-fs',
  'isexe',
  'minimatch',
  'minipass',
  'sax',
  'tar',
  'yallist',
  'truncate-utf8-bytes',
  'tslib'
];

const FUSE_CONFIG = {
  version: '1',
  [FUSE_V1_INDICES.RunAsNode]: false,
  [FUSE_V1_INDICES.EnableCookieEncryption]: true,
  [FUSE_V1_INDICES.EnableNodeOptionsEnvironmentVariable]: false,
  [FUSE_V1_INDICES.EnableNodeCliInspectArguments]: false,
  [FUSE_V1_INDICES.OnlyLoadAppFromAsar]: true
};

function validateSafeFilenameSegment(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`afterPack: invalid ${label}: must be a non-empty string`);
  }
  if (value === '.' || value === '..' || value.includes('..') || value.includes('/') || value.includes('\\') || value.includes('\0')) {
    throw new Error(`afterPack: invalid ${label} "${value}": path separators and traversal segments are forbidden`);
  }
  return value;
}

function assertInsideAppOutDir(appOutDir, targetPath, label) {
  const absOut = path.resolve(appOutDir);
  const absTarget = path.resolve(targetPath);
  if (absTarget === absOut || !absTarget.startsWith(absOut + path.sep)) {
    throw new Error(`afterPack: resolved ${label} escapes appOutDir (${absOut}): ${absTarget}`);
  }
  const rel = path.relative(absOut, absTarget);
  const parts = rel.split(path.sep).filter(Boolean);
  let cur = absOut;
  for (const part of parts) {
    cur = path.join(cur, part);
    let lst;
    try {
      lst = fs.lstatSync(cur);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        break;
      }
      throw err;
    }
    if (lst.isSymbolicLink()) {
      throw new Error(`afterPack: refusing symlinked ${label} component: ${cur}`);
    }
  }
  if (fs.existsSync(absOut) && fs.existsSync(absTarget)) {
    const realOut = fs.realpathSync(absOut);
    const realTarget = fs.realpathSync(absTarget);
    if (realTarget === realOut || !realTarget.startsWith(realOut + path.sep)) {
      throw new Error(`afterPack: realpath ${label} escapes appOutDir (${realOut}): ${realTarget}`);
    }
  }
  return targetPath;
}

function resolveTargetBinary(context) {
  const platform = context.electronPlatformName;
  const appOutDir = context.appOutDir;
  const productFilename = validateSafeFilenameSegment(context.packager.appInfo.productFilename, 'productFilename');
  if (platform === 'win32') {
    return assertInsideAppOutDir(appOutDir, path.join(appOutDir, `${productFilename}.exe`), 'win32 target binary');
  }
  if (platform === 'darwin') {
    return assertInsideAppOutDir(appOutDir, path.join(appOutDir, `${productFilename}.app`), 'darwin app bundle');
  }
  const rawCandidates = [
    ['executableName', context.packager.executableName],
    ['name', context.packager.appInfo && context.packager.appInfo.name],
    ['productFilename', productFilename]
  ];
  const candidates = [];
  for (const [label, val] of rawCandidates) {
    if (val !== undefined && val !== null && val !== '') {
      candidates.push(validateSafeFilenameSegment(val, label));
    }
  }
  for (const candidate of candidates) {
    const full = assertInsideAppOutDir(appOutDir, path.join(appOutDir, candidate), 'linux target binary');
    if (fs.existsSync(full)) return full;
  }
  return assertInsideAppOutDir(appOutDir, path.join(appOutDir, candidates[0] || productFilename), 'linux target binary');
}

function resolveResourcesDir(context) {
  if (context.electronPlatformName === 'darwin') {
    const productFilename = validateSafeFilenameSegment(context.packager.appInfo.productFilename, 'productFilename');
    return assertInsideAppOutDir(
      context.appOutDir,
      path.join(context.appOutDir, `${productFilename}.app`, 'Contents', 'Resources'),
      'darwin resources dir'
    );
  }
  return assertInsideAppOutDir(context.appOutDir, path.join(context.appOutDir, 'resources'), 'resources dir');
}

function resolveDarwinExecutable(context) {
  const productFilename = validateSafeFilenameSegment(context.packager.appInfo.productFilename, 'productFilename');
  return assertInsideAppOutDir(
    context.appOutDir,
    path.join(context.appOutDir, `${productFilename}.app`, 'Contents', 'MacOS', productFilename),
    'darwin executable'
  );
}

const MAX_ASAR_DEPTH = 64;
const MAX_ASAR_HEADER_BYTES = 64 * 1024 * 1024;

function safeFormatAsarValue(value) {
  try {
    return String(value);
  } catch {
    try {
      return Object.prototype.toString.call(value);
    } catch {
      return '[unstringifiable]';
    }
  }
}

function readExactBytes(fd, buf, length, position, asarPath) {
  let offset = 0;
  while (offset < length) {
    const n = fs.readSync(fd, buf, offset, length - offset, position + offset);
    if (n <= 0) {
      throw new Error(`Truncated ASAR header in ${asarPath}`);
    }
    offset += n;
  }
}

function readAsarFileList(asarPath) {
  const noFollow = fs.constants && typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0;
  const nonBlock = fs.constants && typeof fs.constants.O_NONBLOCK === 'number' ? fs.constants.O_NONBLOCK : 0;
  if (!noFollow) {
    let preStat;
    try {
      preStat = fs.lstatSync(asarPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        throw new Error(`Missing packaged ASAR archive: ${asarPath}`);
      }
      throw err;
    }
    if (preStat.isSymbolicLink()) {
      throw new Error(`Symlink not permitted for packaged ASAR archive: ${asarPath}`);
    }
    if (!preStat.isFile()) {
      throw new Error(`Packaged ASAR archive must be a regular file: ${asarPath}`);
    }
  }
  let fd;
  try {
    fd = fs.openSync(asarPath, fs.constants.O_RDONLY | noFollow | nonBlock);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new Error(`Missing packaged ASAR archive: ${asarPath}`);
    }
    if (err && err.code === 'ELOOP') {
      throw new Error(`Symlink not permitted for packaged ASAR archive: ${asarPath}`);
    }
    throw err;
  }
  let jsonBuf;
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      throw new Error(`Packaged ASAR archive must be a regular file: ${asarPath}`);
    }
    if (stat.size < 16) {
      throw new Error(`Truncated ASAR header in ${asarPath}`);
    }
    const hdrBuf = Buffer.alloc(16);
    readExactBytes(fd, hdrBuf, 16, 0, asarPath);
    // Standard Chromium Pickle ASAR header: [uint32(4), uint32(headerSize), uint32(headerSize-4), uint32(jsonLen), utf8 json...]
    const pickleMagic = hdrBuf.readUInt32LE(0);
    const headerPickleSize = hdrBuf.readUInt32LE(4);
    const payloadPickleSize = hdrBuf.readUInt32LE(8);
    const jsonLen = hdrBuf.readUInt32LE(12);
    const paddedJsonLen = jsonLen + ((4 - (jsonLen % 4)) % 4);
    const jsonStart = 16;
    const jsonEnd = jsonStart + jsonLen;
    if (
      pickleMagic !== 4 ||
      headerPickleSize < 8 ||
      payloadPickleSize !== headerPickleSize - 4 ||
      payloadPickleSize < 4 ||
      jsonLen > payloadPickleSize - 4 ||
      paddedJsonLen !== payloadPickleSize - 4 ||
      paddedJsonLen > MAX_ASAR_HEADER_BYTES ||
      8 + headerPickleSize > stat.size ||
      jsonEnd > stat.size
    ) {
      throw new Error(`Invalid ASAR pickle header bounds in ${asarPath}`);
    }
    jsonBuf = Buffer.alloc(jsonLen);
    if (jsonLen > 0) {
      readExactBytes(fd, jsonBuf, jsonLen, jsonStart, asarPath);
    }
  } finally {
    fs.closeSync(fd);
  }
  const tree = JSON.parse(jsonBuf.toString('utf8'));
  if (!tree || typeof tree !== 'object' || Array.isArray(tree)) {
    throw new Error(`Invalid ASAR header: missing files object in ${asarPath}`);
  }
  if (Object.prototype.hasOwnProperty.call(tree, 'link')) {
    throw new Error(`ASAR internal symlink entry not permitted: <root> -> ${safeFormatAsarValue(tree.link)}`);
  }
  if (!tree.files || typeof tree.files !== 'object' || Array.isArray(tree.files)) {
    throw new Error(`Invalid ASAR header: missing files object in ${asarPath}`);
  }
  const entries = [];
  const stack = [{ node: tree, prefix: '', depth: 0 }];
  while (stack.length > 0) {
    const { node, prefix, depth } = stack.pop();
    if (depth > MAX_ASAR_DEPTH) {
      throw new Error(`ASAR header exceeds maximum nesting depth (${MAX_ASAR_DEPTH}) in ${asarPath}`);
    }
    const nextDirs = [];
    for (const [name, child] of Object.entries(node.files)) {
      const rel = prefix ? `${prefix}/${name}` : name;
      if (!child || typeof child !== 'object' || Array.isArray(child)) {
        throw new Error(`Invalid ASAR header entry at ${rel}: expected plain object in ${asarPath}`);
      }
      if (Object.prototype.hasOwnProperty.call(child, 'link')) {
        throw new Error(`ASAR internal symlink entry not permitted: ${rel} -> ${safeFormatAsarValue(child.link)}`);
      }
      entries.push(rel);
      if (Object.prototype.hasOwnProperty.call(child, 'files')) {
        if (!child.files || typeof child.files !== 'object' || Array.isArray(child.files)) {
          throw new Error(`Invalid ASAR header: missing files object at ${rel} in ${asarPath}`);
        }
        if (depth + 1 > MAX_ASAR_DEPTH) {
          throw new Error(`ASAR header exceeds maximum nesting depth (${MAX_ASAR_DEPTH}) in ${asarPath}`);
        }
        nextDirs.push({ node: child, prefix: rel, depth: depth + 1 });
      }
    }
    for (let i = nextDirs.length - 1; i >= 0; i--) {
      stack.push(nextDirs[i]);
    }
  }
  return entries;
}

function listRelativeTree(dirPath, prefix = '') {
  const out = [];
  let rootStat;
  try {
    rootStat = fs.lstatSync(dirPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return out;
    throw err;
  }
  if (rootStat.isSymbolicLink()) {
    throw new Error(`Symlink not permitted inside packaged resources: ${prefix || path.basename(dirPath)}`);
  }
  if (!rootStat.isDirectory()) return out;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isSymbolicLink() || fs.lstatSync(fullPath).isSymbolicLink()) {
      throw new Error(`Symlink not permitted inside packaged resources: ${rel}`);
    }
    out.push(rel);
    if (entry.isDirectory()) {
      out.push(...listRelativeTree(fullPath, rel));
    }
  }
  return out;
}

function findForbiddenArtifactEntries(entries, waivedNames = HD07_WAIVED_PACKAGE_NAMES) {
  const waivedSet = new Set(waivedNames.map(n => n.toLowerCase()));
  const violations = [];
  for (const rawEntry of entries) {
    const norm = String(rawEntry || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = norm.split('/').filter(Boolean);
    if (parts.some(p => p.toLowerCase() === 'node_modules')) {
      violations.push(`Forbidden node_modules entry in packaged artifact: ${norm}`);
      continue;
    }
    if (parts.some(p => waivedSet.has(p.toLowerCase()))) {
      violations.push(`Forbidden HD-2026-12-25-07 waived package entry in packaged artifact: ${norm}`);
    }
  }
  return violations;
}

function verifyNoWaivedPackagesInResources(resourcesDir, waivedNames = HD07_WAIVED_PACKAGE_NAMES) {
  let resStat;
  try {
    resStat = fs.lstatSync(resourcesDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new Error(`Missing packaged resources directory: ${resourcesDir}`);
    }
    throw err;
  }
  if (resStat.isSymbolicLink()) {
    throw new Error(`Symlink not permitted for packaged resources directory: ${resourcesDir}`);
  }
  if (!resStat.isDirectory()) {
    throw new Error(`Packaged resources path must be a directory: ${resourcesDir}`);
  }
  const asarPath = path.join(resourcesDir, 'app.asar');
  const asarEntries = readAsarFileList(asarPath);
  const unpackedDir = path.join(resourcesDir, 'app.asar.unpacked');
  const unpackedEntries = listRelativeTree(unpackedDir).map(e => `app.asar.unpacked/${e}`);
  const appDir = path.join(resourcesDir, 'app');
  const appDirEntries = listRelativeTree(appDir).map(e => `app/${e}`);

  const allEntries = [...asarEntries, ...unpackedEntries, ...appDirEntries];
  const violations = findForbiddenArtifactEntries(allEntries, waivedNames);
  if (violations.length > 0) {
    throw new Error(`Packaged artifact containment check FAILED:\n - ${violations.slice(0, 20).join('\n - ')}`);
  }
  return { ok: true, asarEntryCount: asarEntries.length, unpackedEntryCount: unpackedEntries.length, appDirEntryCount: appDirEntries.length };
}

function verifyAppliedFuseWire(wire) {
  const errors = [];
  if (!wire || typeof wire !== 'object') {
    return { ok: false, errors: ['Missing fuse wire object'] };
  }
  for (const [name, idx] of [
    ['RunAsNode', FUSE_V1_INDICES.RunAsNode],
    ['EnableNodeOptionsEnvironmentVariable', FUSE_V1_INDICES.EnableNodeOptionsEnvironmentVariable],
    ['EnableNodeCliInspectArguments', FUSE_V1_INDICES.EnableNodeCliInspectArguments]
  ]) {
    if (wire[idx] !== FUSE_STATE_DISABLE) {
      errors.push(`Fuse ${name} (index ${idx}) must be DISABLE (${FUSE_STATE_DISABLE}), found ${wire[idx]}`);
    }
  }
  for (const [name, idx] of [
    ['EnableCookieEncryption', FUSE_V1_INDICES.EnableCookieEncryption],
    ['OnlyLoadAppFromAsar', FUSE_V1_INDICES.OnlyLoadAppFromAsar]
  ]) {
    if (wire[idx] !== FUSE_STATE_ENABLE) {
      errors.push(`Fuse ${name} (index ${idx}) must be ENABLE (${FUSE_STATE_ENABLE}), found ${wire[idx]}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

async function afterPack(context, options = {}) {
  const isDarwin = context.electronPlatformName === 'darwin';
  const targetPath = resolveTargetBinary(context);
  if (!fs.existsSync(targetPath)) {
    throw new Error(`afterPack: expected packed Electron binary not found: ${targetPath}`);
  }
  if (isDarwin) {
    const darwinExec = resolveDarwinExecutable(context);
    if (!fs.existsSync(darwinExec)) {
      throw new Error(`afterPack: expected macOS app executable not found: ${darwinExec}`);
    }
  }
  const fusesMod = options.fusesModule || require('@electron/fuses');
  const { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } = fusesMod;
  const config = {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true
  };
  if (isDarwin) {
    config.resetAdHocDarwinSignature = true;
  }
  assertInsideAppOutDir(context.appOutDir, targetPath, isDarwin ? 'darwin app bundle' : 'target binary');
  await flipFuses(targetPath, config);
  const wire = await getCurrentFuseWire(targetPath);
  const check = verifyAppliedFuseWire(wire);
  if (!check.ok) {
    throw new Error(`afterPack: Electron fuse hardening verification failed for ${targetPath}: ${check.errors.join('; ')}`);
  }

  if (isDarwin) {
    // Apple Silicon (arm64) requires a valid ad-hoc signature after modifying binary bytes with @electron/fuses;
    // otherwise macOS kills the process with SIGKILL (Code Signature Invalid).
    const execFn = options.execFileSync || (process.platform === 'darwin' ? execFileSync : null);
    if (execFn) {
      assertInsideAppOutDir(context.appOutDir, targetPath, 'darwin app bundle');
      execFn('codesign', ['--force', '--deep', '--sign', '-', targetPath], { stdio: 'pipe' });
    }
  }

  const resourcesDir = resolveResourcesDir(context);
  const artifactCheck = verifyNoWaivedPackagesInResources(resourcesDir);
  console.log(`[afterPack] Verified hardened Electron fuses on ${path.basename(targetPath)} and excluded all HD-2026-12-25-07 build-only deps (${artifactCheck.asarEntryCount} app.asar entries)`);
  return artifactCheck;
}

afterPack.FUSE_CONFIG = FUSE_CONFIG;
afterPack.FUSE_V1_INDICES = FUSE_V1_INDICES;
afterPack.HD07_WAIVED_PACKAGE_NAMES = HD07_WAIVED_PACKAGE_NAMES;
afterPack.readAsarFileList = readAsarFileList;
afterPack.findForbiddenArtifactEntries = findForbiddenArtifactEntries;
afterPack.verifyNoWaivedPackagesInResources = verifyNoWaivedPackagesInResources;
afterPack.verifyAppliedFuseWire = verifyAppliedFuseWire;
afterPack.resolveTargetBinary = resolveTargetBinary;
afterPack.resolveResourcesDir = resolveResourcesDir;
afterPack.resolveDarwinExecutable = resolveDarwinExecutable;
afterPack.default = afterPack;

module.exports = afterPack;
