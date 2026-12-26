'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { PRODUCT_NAMES, verifyAssetManifest } = require('./prepare.cjs');
const { verifyNoWaivedPackagesInResources } = require('./after-pack.cjs');

const VALID_PRODUCTS = new Set(['foundry', 'dimension', 'reality']);
const APP_READY_TARGET_MS = 15000;
const EXTRACTION_TIMEOUT_MS = 45000;
const SMOKE_TOTAL_TIMEOUT_MS = EXTRACTION_TIMEOUT_MS + APP_READY_TARGET_MS;
const MIN_EXE_BYTES = 10 * 1024 * 1024;
const OFFLINE_PROBE_URL = 'https://example.invalid/zephyr-offline-smoke';
const FUSE_SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
const FUSE_STATE_DISABLE = 48; // '0'
const FUSE_STATE_ENABLE = 49; // '1'
const FUSE_INDICES = {
  RunAsNode: 0,
  EnableCookieEncryption: 1,
  EnableNodeOptionsEnvironmentVariable: 2,
  EnableNodeCliInspectArguments: 3,
  EnableEmbeddedAsarIntegrityValidation: 4,
  OnlyLoadAppFromAsar: 5
};

function verifyElectronSecurity(mainJsPath) {
  assert(fs.existsSync(mainJsPath), `Missing Electron main entry: ${mainJsPath}`);
  const src = fs.readFileSync(mainJsPath, 'utf8');
  assert(/nodeIntegration\s*:\s*false/.test(src), 'Electron nodeIntegration must be false');
  assert(/contextIsolation\s*:\s*true/.test(src), 'Electron contextIsolation must be true');
  assert(/sandbox\s*:\s*true/.test(src), 'Electron sandbox must be true');
  assert(/webviewTag\s*:\s*false/.test(src), 'Electron webviewTag must be false');
  assert(/webSecurity\s*:\s*true/.test(src), 'Electron webSecurity must be true');
  assert(/setPermissionRequestHandler/.test(src), 'Electron must deny permission requests');
  assert(/onBeforeRequest/.test(src) && /cancel\s*:\s*true/.test(src), 'Electron must block external HTTP(S) requests');
  assert(/setWindowOpenHandler/.test(src) && /action\s*:\s*['"]deny['"]/.test(src), 'Electron must deny popup windows');
}

function readFuseWireFromBuffer(buf) {
  const sentinelBuf = Buffer.from(FUSE_SENTINEL, 'ascii');
  const idx = buf.indexOf(sentinelBuf);
  if (idx === -1) {
    throw new Error('Electron fuse sentinel not found in binary');
  }
  const versionOffset = idx + sentinelBuf.length;
  const lengthOffset = versionOffset + 1;
  if (lengthOffset >= buf.length) {
    throw new Error('Truncated Electron fuse wire header');
  }
  const version = buf[versionOffset];
  const wireLength = buf[lengthOffset];
  const dataStart = lengthOffset + 1;
  if (dataStart + wireLength > buf.length) {
    throw new Error('Truncated Electron fuse wire payload');
  }
  const wire = { version, length: wireLength };
  for (let i = 0; i < wireLength; i++) {
    wire[i] = buf[dataStart + i];
  }
  return wire;
}

function verifyFuseStates(wire) {
  const errors = [];
  if (!wire || wire.version !== 1) {
    return { ok: false, errors: [`Expected Electron fuse wire version 1, found ${wire ? wire.version : 'missing'}`] };
  }
  for (const name of ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments']) {
    const idx = FUSE_INDICES[name];
    if (wire[idx] !== FUSE_STATE_DISABLE) {
      errors.push(`Electron fuse ${name} must be DISABLE (${FUSE_STATE_DISABLE}), found ${wire[idx]}`);
    }
  }
  for (const name of ['EnableCookieEncryption', 'OnlyLoadAppFromAsar']) {
    const idx = FUSE_INDICES[name];
    if (wire[idx] !== FUSE_STATE_ENABLE) {
      errors.push(`Electron fuse ${name} must be ENABLE (${FUSE_STATE_ENABLE}), found ${wire[idx]}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

function verifyElectronFuses(binaryPath) {
  assert(fs.existsSync(binaryPath), `Missing unpacked Electron binary for fuse check: ${binaryPath}`);
  const buf = fs.readFileSync(binaryPath);
  const wire = readFuseWireFromBuffer(buf);
  const check = verifyFuseStates(wire);
  assert(check.ok, `Electron fuse verification failed for ${binaryPath}: ${check.errors.join('; ')}`);
  return { binary: path.basename(binaryPath), fuseWireVersion: wire.version, fuseCount: wire.length, hardened: true };
}

function verifyPreparedBundle(workDir, product) {
  verifyElectronSecurity(path.join(workDir, 'main.cjs'));
  assert(fs.existsSync(path.join(workDir, 'package.json')), 'Missing prepared package.json');
  assert(fs.existsSync(path.join(workDir, 'package-lock.json')), 'Missing prepared package-lock.json');
  assert(fs.existsSync(path.join(workDir, 'index.html')), 'Missing prepared index.html');
  assert(fs.existsSync(path.join(workDir, 'after-pack.cjs')), 'Missing prepared after-pack.cjs');
  const manifest = verifyAssetManifest(product, workDir);
  assert(manifest.ok, `Prepared asset manifest check failed for ${product}:\n - ${manifest.errors.join('\n - ')}`);
  return manifest;
}

function requireEmptyArray(value, label) {
  assert(Array.isArray(value), `Smoke report ${label} must be an array (found ${typeof value})`);
  assert.deepEqual(value, [], `Unexpected ${label}: ${JSON.stringify(value)}`);
}

function validateSmokeReport(report, product) {
  assert(report && typeof report === 'object' && !Array.isArray(report), 'Smoke report must be a JSON object');
  assert.equal(report.passed, true, `Smoke report failed: ${report.error || JSON.stringify(report)}`);
  assert.equal(report.product, product, `Smoke report product mismatch: expected ${product}, got ${report.product}`);
  assert.equal(report.windowCreated, true, 'Smoke report must confirm renderer window creation');
  assert.equal(report.didFinishLoad, true, 'Smoke report must confirm did-finish-load completed');
  assert.equal(report.readyState, 'complete', `Expected document.readyState==='complete', got ${report.readyState}`);
  assert(Number(report.domReadyTextLength) > 0, 'Smoke report must confirm non-empty rendered DOM text');
  requireEmptyArray(report.consoleErrors, 'consoleErrors');
  requireEmptyArray(report.didFailLoadErrors, 'didFailLoadErrors');
  assert.equal(report.renderProcessGone, null, `Renderer process crashed: ${JSON.stringify(report.renderProcessGone)}`);
  assert.equal(report.unresponsive, false, 'Renderer became unresponsive');
  requireEmptyArray(report.missingGlobals, 'missingGlobals');
  requireEmptyArray(report.missingSelectors, 'missingSelectors');
  requireEmptyArray(report.missingLocalScripts, 'missingLocalScripts');
  assert(report.offlineBlocking && typeof report.offlineBlocking === 'object', 'Smoke report missing offlineBlocking object');
  assert.equal(report.offlineBlocking.handlerAllBlocked, true, 'onBeforeRequest handler must block all disallowed schemes');
  assert.equal(report.offlineBlocking.rendererFetchBlocked, true, 'Renderer fetch(https://...) must be blocked offline');
  assert.equal(report.offlineBlocking.probeInterceptedByWebRequest, true, 'Live webRequest.onBeforeRequest must intercept external https:// probe');
  assert(Array.isArray(report.offlineBlocking.blockedRequestsObserved), 'offlineBlocking.blockedRequestsObserved must be an array');
  assert(
    report.offlineBlocking.blockedRequestsObserved.some(u => typeof u === 'string' && u.startsWith(OFFLINE_PROBE_URL)),
    `blockedRequestsObserved must contain live probe URL ${OFFLINE_PROBE_URL}`
  );
  assert.equal(report.offlineBlocking.allBlocked, true, `Offline blocking check failed: ${JSON.stringify(report.offlineBlocking)}`);
  assert(report.functionalCheck && typeof report.functionalCheck === 'object' && !Array.isArray(report.functionalCheck), 'Smoke report missing functionalCheck object');
  assert.equal(report.functionalCheck.ok, true, `Live product functionalCheck failed: ${JSON.stringify(report.functionalCheck)}`);
  assert.equal(report.functionalCheck.product, product, `functionalCheck product mismatch: expected ${product}, got ${report.functionalCheck.product}`);
}

function listWindowsProcesses() {
  try {
    const out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    return out
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => {
        const parts = line.split('","').map(s => s.replace(/^"|"$/g, ''));
        return { name: parts[0] || '', pid: Number(parts[1]) || 0 };
      });
  } catch {
    return [];
  }
}

function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    // Process already exited.
  }
}

async function runWindowsExeSmoke(exePath, product, workDir) {
  const stat = fs.statSync(exePath);
  assert(stat.size >= MIN_EXE_BYTES, `Packaged EXE suspiciously small (${stat.size} bytes): ${exePath}`);

  const winUnpackedDir = path.join(workDir, 'dist', 'win-unpacked');
  const unpackedExe = path.join(winUnpackedDir, `${PRODUCT_NAMES[product]}.exe`);
  const fuseResult = verifyElectronFuses(unpackedExe);

  // HD-2026-12-25-07 Condition 3: prove zero node_modules / zero waived packages in packed app.asar
  const artifactCheck = verifyNoWaivedPackagesInResources(path.join(winUnpackedDir, 'resources'));

  const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), `zephyr-smoke-${product}-`));
  const reportPath = path.join(reportDir, 'report.json');
  const beforePids = new Set(listWindowsProcesses().map(p => p.pid));
  const spawnStart = performance.now();
  const child = spawn(exePath, [], {
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      ZEPHYR_PACKAGED_SMOKE: '1',
      ZEPHYR_SMOKE_MODE: '1',
      ZEPHYR_SMOKE_PRODUCT: product,
      ZEPHYR_SMOKE_REPORT: reportPath,
      ZEPHYR_SMOKE_SETTLE_MS: '1500'
    }
  });

  let exited = null;
  let spawnError = null;
  let unpackedPid = null;
  child.on('error', err => { spawnError = err; });
  child.on('exit', (code, signal) => { exited = { code, signal, atMs: Math.round(performance.now() - spawnStart) }; });

  try {
    let extractedAtMs = null;
    let report = null;
    const deadline = spawnStart + SMOKE_TOTAL_TIMEOUT_MS;

    while (performance.now() < deadline) {
      if (spawnError) throw spawnError;

      if (fs.existsSync(reportPath)) {
        try {
          const text = fs.readFileSync(reportPath, 'utf8').trim();
          if (text) {
            report = JSON.parse(text);
            break;
          }
        } catch {
          // Wait briefly if write is still flushing.
        }
      }

      if (extractedAtMs === null) {
        const procs = listWindowsProcesses();
        const candidate = procs.find(
          p => p.pid && p.pid !== child.pid && !beforePids.has(p.pid) && /zephyr|electron/i.test(p.name)
        );
        if (candidate) {
          extractedAtMs = Math.round(performance.now() - spawnStart);
          unpackedPid = candidate.pid;
        }
      }

      if (exited && !report) {
        await new Promise(r => setTimeout(r, 250));
        if (fs.existsSync(reportPath)) {
          const text = fs.readFileSync(reportPath, 'utf8').trim();
          if (text) {
            report = JSON.parse(text);
            break;
          }
        }
        throw new Error(`Packaged EXE exited after ${exited.atMs}ms without producing a smoke report (code=${exited.code}, signal=${exited.signal})`);
      }

      await new Promise(r => setTimeout(r, 300));
    }

    if (!report) {
      throw new Error(`Timed out after ${SMOKE_TOTAL_TIMEOUT_MS}ms waiting for renderer smoke report (hung or crashed before ready)`);
    }

    validateSmokeReport(report, product);

    const exitWaitDeadline = performance.now() + 5000;
    while (!exited && performance.now() < exitWaitDeadline) {
      await new Promise(r => setTimeout(r, 150));
    }
    if (exited && exited.code !== 0 && exited.code !== null) {
      throw new Error(`Packaged EXE exited with non-zero code ${exited.code} (signal=${exited.signal})`);
    }

    const totalMs = Math.round(performance.now() - spawnStart);
    return {
      product,
      exe: path.basename(exePath),
      sizeBytes: stat.size,
      portableExtractionMs: extractedAtMs,
      unpackedElectronPid: unpackedPid,
      smokeElapsedMs: totalMs,
      appReadyTargetMs: APP_READY_TARGET_MS,
      securityInvariantsPassed: true,
      fuseVerification: fuseResult,
      artifactContainment: artifactCheck,
      rendererSmokePassed: true,
      functionalCheck: report.functionalCheck,
      offlineBlockingVerified: true,
      probeInterceptedByWebRequest: true,
      consoleErrorCount: report.consoleErrors.length,
      didFailLoadCount: report.didFailLoadErrors.length,
      crashed: false
    };
  } finally {
    if (unpackedPid && unpackedPid !== child.pid) {
      killTree(unpackedPid);
    }
    killTree(child.pid);
    try {
      fs.rmSync(reportDir, { recursive: true, force: true });
    } catch {}
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const positional = args.filter(a => !a.startsWith('--'));
  const product = positional[0];
  const distDirArg = positional[1];
  if (!VALID_PRODUCTS.has(product)) {
    throw new Error('Usage: node desktop/packaged-smoke.cjs <foundry|dimension|reality> [distDir] [--dry-run]');
  }

  const workDir = path.join(__dirname, 'work', product);
  const manifest = verifyPreparedBundle(workDir, product);

  if (dryRun) {
    console.log(JSON.stringify({
      product,
      mode: 'dry-run',
      securityInvariantsPassed: true,
      assetManifestOk: manifest.ok,
      checkedFiles: manifest.checkedFiles,
      checkedReferences: manifest.checkedReferences
    }));
    return;
  }

  if (process.platform !== 'win32') {
    throw new Error('Windows EXE launch smoke requires win32 (pass --dry-run on Linux/macOS to verify prepared bundle & security invariants).');
  }

  const distDir = distDirArg ? path.resolve(distDirArg) : path.join(workDir, 'dist');
  assert(fs.existsSync(distDir), `Missing dist directory: ${distDir}`);
  const exes = fs.readdirSync(distDir).filter(f => /\.exe$/i.test(f));
  assert(exes.length >= 1, `No .exe artifact found in ${distDir}`);
  const exePath = path.join(distDir, exes[0]);
  const summary = await runWindowsExeSmoke(exePath, product, workDir);
  console.log(JSON.stringify(summary));
}

module.exports = {
  OFFLINE_PROBE_URL,
  verifyElectronSecurity,
  readFuseWireFromBuffer,
  verifyFuseStates,
  verifyElectronFuses,
  verifyPreparedBundle,
  verifyNoWaivedPackagesInResources,
  validateSmokeReport,
  runWindowsExeSmoke
};

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
