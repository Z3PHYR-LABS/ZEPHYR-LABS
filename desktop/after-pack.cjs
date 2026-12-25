'use strict';

/**
 * electron-builder afterPack hook for Electron Fuses hardening (SYS-060).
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
 * Deliberately preserves defaults for:
 *   - EnableEmbeddedAsarIntegrityValidation (requires PE INTEGRITY resource,
 *     omitted under zero-cost win.signAndEditExecutable=false)
 *   - GrantFileProtocolExtraPrivileges (required for file:// Web Workers such
 *     as reality/sweep-worker.js until a custom app:// protocol is adopted)
 */

const fs = require('node:fs');
const path = require('node:path');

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

const FUSE_CONFIG = {
  version: '1',
  [FUSE_V1_INDICES.RunAsNode]: false,
  [FUSE_V1_INDICES.EnableCookieEncryption]: true,
  [FUSE_V1_INDICES.EnableNodeOptionsEnvironmentVariable]: false,
  [FUSE_V1_INDICES.EnableNodeCliInspectArguments]: false,
  [FUSE_V1_INDICES.OnlyLoadAppFromAsar]: true
};

function resolveTargetBinary(context) {
  const platform = context.electronPlatformName;
  const appOutDir = context.appOutDir;
  const productFilename = context.packager.appInfo.productFilename;
  if (platform === 'win32') {
    return path.join(appOutDir, `${productFilename}.exe`);
  }
  if (platform === 'darwin') {
    return path.join(appOutDir, `${productFilename}.app`);
  }
  return path.join(appOutDir, context.packager.executableName || productFilename);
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

async function afterPack(context) {
  const targetPath = resolveTargetBinary(context);
  if (!fs.existsSync(targetPath)) {
    throw new Error(`afterPack: expected packed Electron binary not found: ${targetPath}`);
  }
  const { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } = require('@electron/fuses');
  const config = {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true
  };
  await flipFuses(targetPath, config);
  const wire = await getCurrentFuseWire(targetPath);
  const check = verifyAppliedFuseWire(wire);
  if (!check.ok) {
    throw new Error(`afterPack: Electron fuse hardening verification failed for ${targetPath}: ${check.errors.join('; ')}`);
  }
  console.log(`[afterPack] Verified hardened Electron fuses on ${path.basename(targetPath)}`);
}

afterPack.FUSE_CONFIG = FUSE_CONFIG;
afterPack.FUSE_V1_INDICES = FUSE_V1_INDICES;
afterPack.verifyAppliedFuseWire = verifyAppliedFuseWire;
afterPack.resolveTargetBinary = resolveTargetBinary;
afterPack.default = afterPack;

module.exports = afterPack;
