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
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        process.kill(pid, 'SIGTERM');
      }
    }
  } catch {
    // Process already exited.
  }
}

function findLinuxArtifacts(distDir, { minBytes = MIN_EXE_BYTES } = {}) {
  assert(fs.existsSync(distDir), `Missing dist directory: ${distDir}`);
  const entries = fs.readdirSync(distDir);
  const appImages = entries.filter(f => /\.AppImage$/i.test(f)).sort();
  const debs = entries.filter(f => /\.deb$/i.test(f)).sort();

  assert(appImages.length >= 1, `No .AppImage artifact found in ${distDir}`);
  assert(debs.length >= 1, `No .deb artifact found in ${distDir}`);

  const appImagePath = path.join(distDir, appImages[0]);
  const debPath = path.join(distDir, debs[0]);

  const appImgLstat = fs.lstatSync(appImagePath);
  assert(!appImgLstat.isSymbolicLink() && appImgLstat.isFile(), `AppImage artifact must be a regular file: ${appImagePath}`);
  assert(appImgLstat.size >= minBytes, `Packaged AppImage suspiciously small (${appImgLstat.size} bytes): ${appImagePath}`);

  const debLstat = fs.lstatSync(debPath);
  assert(!debLstat.isSymbolicLink() && debLstat.isFile(), `DEB artifact must be a regular file: ${debPath}`);
  assert(debLstat.size >= minBytes, `Packaged DEB suspiciously small (${debLstat.size} bytes): ${debPath}`);

  return {
    appImagePath,
    appImageName: appImages[0],
    appImageSize: appImgLstat.size,
    debPath,
    debName: debs[0],
    debSize: debLstat.size
  };
}

function findLinuxBinaryInDir(rootDir, product) {
  const realRoot = fs.realpathSync(rootDir);
  const expectedNames = new Set([`zephyr-${product}`, PRODUCT_NAMES[product]].filter(Boolean));
  const queue = [rootDir];

  while (queue.length > 0) {
    const dir = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const resourcesDir = path.join(dir, 'resources');
    const asarPath = path.join(resourcesDir, 'app.asar');
    if (fs.existsSync(asarPath)) {
      for (const entry of entries) {
        if (!expectedNames.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        let realFull;
        try {
          realFull = fs.realpathSync(full);
        } catch {
          continue;
        }
        if (realFull !== realRoot && !realFull.startsWith(realRoot + path.sep)) {
          throw new Error(`Extracted Linux binary symlink escapes extraction root: ${full}`);
        }
        if (fs.statSync(realFull).isFile()) {
          return { binaryPath: realFull, appDir: dir, resourcesDir };
        }
      }
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        queue.push(path.join(dir, entry.name));
      }
    }
  }
  throw new Error(`Could not locate extracted Linux binary (${[...expectedNames].join(' or ')}) alongside resources/app.asar under ${rootDir}`);
}

async function runLinuxBinarySmoke(binaryPath, product, { extraArgs = ['--no-sandbox'], timeoutMs = SMOKE_TOTAL_TIMEOUT_MS } = {}) {
  const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), `zephyr-linux-smoke-${product}-`));
  const reportPath = path.join(reportDir, 'report.json');
  const spawnStart = performance.now();
  // Note: --no-sandbox is passed only to bypass Ubuntu 24.04 AppArmor unprivileged userns
  // restrictions on extracted CI test binaries; desktop/main.cjs still enforces BrowserWindow
  // sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true, and hardened fuses.
  const child = spawn(binaryPath, extraArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    env: {
      ...process.env,
      ZEPHYR_PACKAGED_SMOKE: '1',
      ZEPHYR_SMOKE_MODE: '1',
      ZEPHYR_SMOKE_PRODUCT: product,
      ZEPHYR_SMOKE_REPORT: reportPath,
      ZEPHYR_SMOKE_SETTLE_MS: '1500'
    }
  });

  let stderrTail = '';
  if (child.stderr) {
    child.stderr.on('data', chunk => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
    });
  }
  let exited = null;
  let spawnError = null;
  child.on('error', err => { spawnError = err; });
  child.on('exit', (code, signal) => { exited = { code, signal, atMs: Math.round(performance.now() - spawnStart) }; });

  try {
    let report = null;
    const deadline = spawnStart + timeoutMs;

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

      if (exited && !report) {
        await new Promise(r => setTimeout(r, 250));
        if (fs.existsSync(reportPath)) {
          const text = fs.readFileSync(reportPath, 'utf8').trim();
          if (text) {
            report = JSON.parse(text);
            break;
          }
        }
        throw new Error(
          `Packaged Linux binary (${path.basename(binaryPath)}) exited after ${exited.atMs}ms without producing a smoke report ` +
          `(code=${exited.code}, signal=${exited.signal})${stderrTail ? `\nstderr: ${stderrTail.trim()}` : ''}`
        );
      }

      await new Promise(r => setTimeout(r, 250));
    }

    if (!report) {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for Linux renderer smoke report from ${path.basename(binaryPath)}` +
        `${stderrTail ? `\nstderr: ${stderrTail.trim()}` : ''}`
      );
    }

    validateSmokeReport(report, product);

    const exitWaitDeadline = performance.now() + 5000;
    while (!exited && performance.now() < exitWaitDeadline) {
      await new Promise(r => setTimeout(r, 150));
    }
    if (exited && exited.code !== 0 && exited.code !== null) {
      throw new Error(`Packaged Linux binary exited with non-zero code ${exited.code} (signal=${exited.signal})`);
    }

    return {
      binary: path.basename(binaryPath),
      smokeElapsedMs: Math.round(performance.now() - spawnStart),
      rendererSmokePassed: true,
      functionalCheck: report.functionalCheck,
      offlineBlockingVerified: true,
      probeInterceptedByWebRequest: true,
      consoleErrorCount: report.consoleErrors.length,
      didFailLoadCount: report.didFailLoadErrors.length,
      crashed: false
    };
  } finally {
    killTree(child.pid);
    try {
      fs.rmSync(reportDir, { recursive: true, force: true });
    } catch {}
  }
}

async function runLinuxDebSmoke(debPath, product) {
  const debInfo = execFileSync('dpkg-deb', ['--info', debPath], { encoding: 'utf8', timeout: EXTRACTION_TIMEOUT_MS });
  assert(
    new RegExp(`Package:\\s*zephyr-${product}\\b`, 'i').test(debInfo),
    `dpkg-deb --info missing Package: zephyr-${product} in ${path.basename(debPath)}`
  );

  const debContents = execFileSync('dpkg-deb', ['--contents', debPath], { encoding: 'utf8', timeout: EXTRACTION_TIMEOUT_MS });
  assert(debContents.includes('resources/app.asar'), `dpkg-deb --contents missing resources/app.asar in ${path.basename(debPath)}`);
  assert(debContents.includes(`zephyr-${product}`), `dpkg-deb --contents missing zephyr-${product} binary in ${path.basename(debPath)}`);

  const tmpDebDir = fs.mkdtempSync(path.join(os.tmpdir(), `zephyr-deb-extract-${product}-`));
  try {
    execFileSync('dpkg-deb', ['-x', debPath, tmpDebDir], { stdio: 'pipe', timeout: EXTRACTION_TIMEOUT_MS });
    const { binaryPath, resourcesDir } = findLinuxBinaryInDir(tmpDebDir, product);
    const fuseVerification = verifyElectronFuses(binaryPath);
    const artifactContainment = verifyNoWaivedPackagesInResources(resourcesDir);
    const smoke = await runLinuxBinarySmoke(binaryPath, product);
    return {
      format: 'deb',
      artifact: path.basename(debPath),
      sizeBytes: fs.statSync(debPath).size,
      fuseVerification,
      artifactContainment,
      ...smoke
    };
  } finally {
    try {
      fs.rmSync(tmpDebDir, { recursive: true, force: true });
    } catch {}
  }
}

async function runLinuxAppImageSmoke(appImagePath, product) {
  fs.chmodSync(appImagePath, 0o755);
  const tmpAppImgDir = fs.mkdtempSync(path.join(os.tmpdir(), `zephyr-appimage-extract-${product}-`));
  try {
    execFileSync(appImagePath, ['--appimage-extract'], {
      cwd: tmpAppImgDir,
      stdio: 'pipe',
      timeout: EXTRACTION_TIMEOUT_MS
    });
    const squashfsRoot = path.join(tmpAppImgDir, 'squashfs-root');
    assert(fs.existsSync(squashfsRoot), `AppImage --appimage-extract did not create squashfs-root for ${path.basename(appImagePath)}`);
    const { binaryPath, resourcesDir } = findLinuxBinaryInDir(squashfsRoot, product);
    const fuseVerification = verifyElectronFuses(binaryPath);
    const artifactContainment = verifyNoWaivedPackagesInResources(resourcesDir);
    const smoke = await runLinuxBinarySmoke(binaryPath, product);
    return {
      format: 'AppImage',
      artifact: path.basename(appImagePath),
      sizeBytes: fs.statSync(appImagePath).size,
      fuseVerification,
      artifactContainment,
      ...smoke
    };
  } finally {
    try {
      fs.rmSync(tmpAppImgDir, { recursive: true, force: true });
    } catch {}
  }
}

async function runLinuxSmoke(distDir, product) {
  const { appImagePath, debPath } = findLinuxArtifacts(distDir);
  const debResult = await runLinuxDebSmoke(debPath, product);
  const appImageResult = await runLinuxAppImageSmoke(appImagePath, product);
  return {
    product,
    platform: 'linux',
    securityInvariantsPassed: true,
    rendererSmokePassed: true,
    offlineBlockingVerified: true,
    probeInterceptedByWebRequest: true,
    deb: debResult,
    appImage: appImageResult
  };
}

function findMacDmgArtifact(distDir, { arch = process.arch, minBytes = MIN_EXE_BYTES } = {}) {
  assert(fs.existsSync(distDir), `Missing dist directory: ${distDir}`);
  const dmgs = fs.readdirSync(distDir).filter(f => /\.dmg$/i.test(f)).sort();
  assert(dmgs.length >= 1, `No .dmg artifact found in ${distDir}`);

  let selected = null;
  if (arch) {
    const archSuffixRe = new RegExp(`macos-${String(arch).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.dmg$`, 'i');
    selected = dmgs.find(f => archSuffixRe.test(f)) || null;
  }
  if (!selected) {
    assert(dmgs.length === 1, `Multiple .dmg artifacts found in ${distDir} (${dmgs.join(', ')}) and none matched macos-${arch}.dmg`);
    selected = dmgs[0];
  }

  const dmgPath = path.join(distDir, selected);
  const dmgLstat = fs.lstatSync(dmgPath);
  assert(!dmgLstat.isSymbolicLink() && dmgLstat.isFile(), `DMG artifact must be a regular file: ${dmgPath}`);
  assert(dmgLstat.size >= minBytes, `Packaged DMG suspiciously small (${dmgLstat.size} bytes): ${dmgPath}`);

  return {
    dmgPath,
    dmgName: selected,
    dmgSize: dmgLstat.size
  };
}

function findMacAppInDir(mountDir, product) {
  assert(fs.existsSync(mountDir), `Mounted DMG directory does not exist: ${mountDir}`);
  const realRoot = fs.realpathSync(mountDir);
  const productName = PRODUCT_NAMES[product];
  assert(productName, `Unknown product for macOS .app discovery: ${product}`);

  const entries = fs.readdirSync(mountDir, { withFileTypes: true });
  const expectedAppName = `${productName}.app`;
  let appEntry = entries.find(e => e.name === expectedAppName);
  if (!appEntry) {
    const appEntries = entries.filter(e => /\.app$/i.test(e.name)).sort((a, b) => a.name.localeCompare(b.name));
    assert(appEntries.length === 1, `Expected ${expectedAppName} inside mounted DMG ${mountDir}, found: ${appEntries.map(e => e.name).join(', ') || 'none'}`);
    appEntry = appEntries[0];
  }

  const rawAppPath = path.join(mountDir, appEntry.name);
  const appLstat = fs.lstatSync(rawAppPath);
  assert(!appLstat.isSymbolicLink() && appLstat.isDirectory(), `Mounted .app bundle must be a real directory: ${rawAppPath}`);
  const appBundlePath = fs.realpathSync(rawAppPath);
  if (appBundlePath !== realRoot && !appBundlePath.startsWith(realRoot + path.sep)) {
    throw new Error(`Mounted macOS .app bundle escapes mount root: ${rawAppPath}`);
  }

  const rawExecPath = path.join(appBundlePath, 'Contents', 'MacOS', productName);
  assert(fs.existsSync(rawExecPath), `Missing macOS app executable inside bundle: ${rawExecPath}`);
  const executablePath = fs.realpathSync(rawExecPath);
  if (executablePath !== appBundlePath && !executablePath.startsWith(appBundlePath + path.sep)) {
    throw new Error(`macOS app executable symlink escapes .app bundle: ${rawExecPath}`);
  }
  assert(fs.statSync(executablePath).isFile(), `macOS app executable is not a regular file: ${executablePath}`);

  const resourcesDir = path.join(appBundlePath, 'Contents', 'Resources');
  assert(fs.existsSync(path.join(resourcesDir, 'app.asar')), `Missing Contents/Resources/app.asar inside ${appBundlePath}`);

  const frameworkCandidates = [
    path.join(appBundlePath, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework'),
    path.join(appBundlePath, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework'),
    executablePath
  ];
  let fuseBinaryPath = null;
  for (const candidate of frameworkCandidates) {
    if (!fs.existsSync(candidate)) continue;
    const realCandidate = fs.realpathSync(candidate);
    if (realCandidate !== appBundlePath && !realCandidate.startsWith(appBundlePath + path.sep)) {
      throw new Error(`macOS fuse binary candidate escapes .app bundle: ${candidate}`);
    }
    if (fs.statSync(realCandidate).isFile()) {
      fuseBinaryPath = realCandidate;
      break;
    }
  }
  assert(fuseBinaryPath, `Could not locate macOS fuse binary inside ${appBundlePath}`);

  return {
    appBundlePath,
    appName: appEntry.name,
    executablePath,
    resourcesDir,
    fuseBinaryPath
  };
}

async function runMacBinarySmoke(executablePath, product, { extraArgs = [], timeoutMs = SMOKE_TOTAL_TIMEOUT_MS } = {}) {
  const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), `zephyr-mac-smoke-${product}-`));
  const reportPath = path.join(reportDir, 'report.json');
  const spawnStart = performance.now();
  const child = spawn(executablePath, extraArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    env: {
      ...process.env,
      ZEPHYR_PACKAGED_SMOKE: '1',
      ZEPHYR_SMOKE_MODE: '1',
      ZEPHYR_SMOKE_PRODUCT: product,
      ZEPHYR_SMOKE_REPORT: reportPath,
      ZEPHYR_SMOKE_SETTLE_MS: '1500'
    }
  });

  let stderrTail = '';
  if (child.stderr) {
    child.stderr.on('data', chunk => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
    });
  }
  let exited = null;
  let spawnError = null;
  child.on('error', err => { spawnError = err; });
  child.on('exit', (code, signal) => { exited = { code, signal, atMs: Math.round(performance.now() - spawnStart) }; });

  try {
    let report = null;
    const deadline = spawnStart + timeoutMs;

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

      if (exited && !report) {
        await new Promise(r => setTimeout(r, 250));
        if (fs.existsSync(reportPath)) {
          const text = fs.readFileSync(reportPath, 'utf8').trim();
          if (text) {
            report = JSON.parse(text);
            break;
          }
        }
        throw new Error(
          `Packaged macOS binary (${path.basename(executablePath)}) exited after ${exited.atMs}ms without producing a smoke report ` +
          `(code=${exited.code}, signal=${exited.signal})${stderrTail ? `\nstderr: ${stderrTail.trim()}` : ''}`
        );
      }

      await new Promise(r => setTimeout(r, 250));
    }

    if (!report) {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for macOS renderer smoke report from ${path.basename(executablePath)}` +
        `${stderrTail ? `\nstderr: ${stderrTail.trim()}` : ''}`
      );
    }

    validateSmokeReport(report, product);

    const exitWaitDeadline = performance.now() + 5000;
    while (!exited && performance.now() < exitWaitDeadline) {
      await new Promise(r => setTimeout(r, 150));
    }
    if (exited && exited.code !== 0 && exited.code !== null) {
      throw new Error(`Packaged macOS binary exited with non-zero code ${exited.code} (signal=${exited.signal})`);
    }

    return {
      binary: path.basename(executablePath),
      smokeElapsedMs: Math.round(performance.now() - spawnStart),
      rendererSmokePassed: true,
      functionalCheck: report.functionalCheck,
      offlineBlockingVerified: true,
      probeInterceptedByWebRequest: true,
      consoleErrorCount: report.consoleErrors.length,
      didFailLoadCount: report.didFailLoadErrors.length,
      crashed: false
    };
  } finally {
    killTree(child.pid);
    try {
      fs.rmSync(reportDir, { recursive: true, force: true });
    } catch {}
  }
}

function normalizeExpectedMacArch(expectedArch) {
  const raw = String(expectedArch || '').trim().toLowerCase();
  if (raw === 'arm64' || raw === 'arm64e') return 'arm64';
  if (raw === 'x64' || raw === 'x86_64' || raw === 'x86_64h') return 'x86_64';
  throw new Error(`Unsupported expected macOS architecture: ${expectedArch}`);
}

function assertMacBinaryArchOutput(output, expectedArch, label = 'macOS binary') {
  const expectedToken = normalizeExpectedMacArch(expectedArch);
  const raw = String(output || '').trim();
  const isPureLipoTokens = /^(?:arm64e?|x86_64h?|i386|ppc(?:64)?|armv7s?)(?:\s+(?:arm64e?|x86_64h?|i386|ppc(?:64)?|armv7s?))*$/i.test(raw);
  const body = raw;
  if (!isPureLipoTokens) {
    const machTypePattern = '(?:executable|dynamically linked shared library|bundle|object|kext bundle|dSYM companion file)';
    const archTokenPattern = '(?:arm64e?|x86_64h?|i386|ppc(?:64)?|armv7s?)';
    const singleMachORe = new RegExp(`^Mach-O\\s+64-bit\\s+${machTypePattern}\\s+${archTokenPattern}$`, 'i');
    const universalHeaderRe = new RegExp(
      `^Mach-O\\s+universal\\s+binary\\s+with\\s+\\d+\\s+architectures?(?::\\s*(?:\\[${archTokenPattern}:Mach-O\\s+(?:64-bit\\s+)?${machTypePattern}\\s+${archTokenPattern}\\]\\s*)+)?$`,
      'i'
    );
    const universalSliceRe = new RegExp(
      `^\\(for architecture ${archTokenPattern}\\):\\s*Mach-O\\s+(?:64-bit\\s+)?${machTypePattern}\\s+${archTokenPattern}$`,
      'i'
    );

    const lines = body.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let validMachO = false;
    if (lines.length === 1 && singleMachORe.test(lines[0])) {
      validMachO = true;
    } else if (lines.length >= 1 && universalHeaderRe.test(lines[0])) {
      const hasInlineBrackets = lines[0].includes('[');
      const sliceLines = lines.slice(1);
      if ((hasInlineBrackets || sliceLines.length > 0) && sliceLines.every(l => universalSliceRe.test(l))) {
        validMachO = true;
      }
    }

    if (!validMachO) {
      throw new Error(`Unrecognized non-Mach-O architecture output for ${label} (expected ${expectedToken}): ${JSON.stringify(raw)}`);
    }
  }
  const detected = new Set();
  if (/\barm64e?\b/i.test(body)) detected.add('arm64');
  if (/\bx86_64h?\b/i.test(body)) detected.add('x86_64');

  const detectedList = [...detected];
  if (detectedList.length === 0) {
    throw new Error(`Unrecognized Mach-O architecture output for ${label}: ${JSON.stringify(raw)}`);
  }
  if (!detected.has(expectedToken)) {
    const rosettaNote = expectedToken === 'arm64' && detected.has('x86_64')
      ? ' (refusing Rosetta 2 x86_64-only execution on arm64 verification)'
      : '';
    throw new Error(
      `Mach-O architecture mismatch for ${label}: expected ${expectedToken}, found [${detectedList.join(', ')}]${rosettaNote}`
    );
  }
  return {
    expectedArch: expectedToken,
    detectedArchs: detectedList,
    universal: detectedList.length > 1
  };
}

function verifyMacBinaryArch(binaryPath, expectedArch, { execFileSync: execFn = execFileSync } = {}) {
  const label = path.basename(binaryPath);
  let tool = 'lipo';
  let output = '';
  try {
    output = execFn('lipo', ['-archs', binaryPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15000
    });
  } catch (lipoErr) {
    if (!lipoErr || lipoErr.code !== 'ENOENT') {
      const stderr = lipoErr && lipoErr.stderr ? String(lipoErr.stderr).trim() : '';
      throw new Error(
        `lipo failed to inspect Mach-O architecture for ${label}: ${stderr || (lipoErr && lipoErr.message) || String(lipoErr)}`
      );
    }
    tool = 'file';
    try {
      output = execFn('file', ['-b', binaryPath], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 15000
      });
    } catch (fileErr) {
      throw new Error(
        `Failed to inspect Mach-O architecture for ${label} via lipo (${lipoErr.message}) or file (${fileErr.message})`
      );
    }
  }
  const verified = assertMacBinaryArchOutput(output, expectedArch, label);
  return {
    binary: label,
    tool,
    ...verified
  };
}

function verifyMacAppCodesign(appBundlePath, { execFileSync: execFn = execFileSync } = {}) {
  try {
    execFn('codesign', ['--verify', '--deep', '--strict', appBundlePath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30000
    });
  } catch (err) {
    const stderr = err && err.stderr ? String(err.stderr).trim() : '';
    throw new Error(
      `codesign verification failed for ${path.basename(appBundlePath)} (--verify --deep --strict): ` +
      `${stderr || (err && err.message) || String(err)}`
    );
  }
  return {
    verified: true,
    appBundle: path.basename(appBundlePath)
  };
}

async function runMacDmgSmoke(distDir, product, { arch = process.arch, execFileSync: execFn = execFileSync } = {}) {
  const { dmgPath, dmgName, dmgSize } = findMacDmgArtifact(distDir, { arch });
  const tmpMountDir = fs.mkdtempSync(path.join(os.tmpdir(), `zephyr-dmg-mount-${product}-`));
  let mounted = false;
  try {
    execFn('hdiutil', ['attach', dmgPath, '-nobrowse', '-readonly', '-mountpoint', tmpMountDir], {
      stdio: 'pipe',
      timeout: EXTRACTION_TIMEOUT_MS
    });
    mounted = true;

    const { appBundlePath, appName, executablePath, resourcesDir, fuseBinaryPath } = findMacAppInDir(tmpMountDir, product);
    const realBundle = fs.realpathSync(appBundlePath);
    const archTargets = [executablePath];
    const frameworkExplicit = path.join(appBundlePath, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework');
    for (const candidate of [frameworkExplicit, fuseBinaryPath]) {
      if (!candidate || !fs.existsSync(candidate)) continue;
      const realCandidate = fs.realpathSync(candidate);
      if (realCandidate !== realBundle && !realCandidate.startsWith(realBundle + path.sep)) {
        throw new Error(`Security violation: macOS binary target escapes .app bundle (${candidate} -> ${realCandidate})`);
      }
      if (!archTargets.includes(realCandidate)) {
        archTargets.push(realCandidate);
      }
    }
    const archVerification = archTargets.map(target => verifyMacBinaryArch(target, arch, { execFileSync: execFn }));
    const codesignVerification = verifyMacAppCodesign(appBundlePath, { execFileSync: execFn });
    const fuseVerification = verifyElectronFuses(fuseBinaryPath);
    const artifactContainment = verifyNoWaivedPackagesInResources(resourcesDir);
    const smoke = await runMacBinarySmoke(executablePath, product);
    return {
      product,
      platform: 'darwin',
      arch,
      format: 'dmg',
      artifact: dmgName,
      sizeBytes: dmgSize,
      appBundle: appName,
      securityInvariantsPassed: true,
      archVerification,
      codesignVerification,
      fuseVerification,
      artifactContainment,
      ...smoke
    };
  } finally {
    if (mounted) {
      try {
        execFn('hdiutil', ['detach', tmpMountDir, '-force'], { stdio: 'ignore', timeout: 15000 });
      } catch {}
    }
    try {
      fs.rmSync(tmpMountDir, { recursive: true, force: true });
    } catch {}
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

function parseCliArgs(argv) {
  let product = null;
  let distDirArg = null;
  let arch = null;
  let dryRun = false;
  let forceMacDmg = false;
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--macos-dmg') {
      forceMacDmg = true;
    } else if (arg === '--app' && i + 1 < argv.length) {
      product = argv[++i];
    } else if (arg === '--dist' && i + 1 < argv.length) {
      distDirArg = argv[++i];
    } else if (arg === '--arch' && i + 1 < argv.length) {
      arch = argv[++i];
    } else if (!arg.startsWith('--')) {
      positional.push(arg);
    }
  }

  if (!product && positional.length > 0) product = positional[0];
  if (!distDirArg && positional.length > 1) distDirArg = positional[1];

  return { product, distDirArg, arch, dryRun, forceMacDmg };
}

async function main() {
  const { product, distDirArg, arch, dryRun, forceMacDmg } = parseCliArgs(process.argv.slice(2));
  if (!VALID_PRODUCTS.has(product)) {
    throw new Error('Usage: node desktop/packaged-smoke.cjs <foundry|dimension|reality> [distDir] [--dry-run] [--arch <arm64|x64>] | --app <product> [--macos-dmg] [--arch <arm64|x64>]');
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

  const distDir = distDirArg ? path.resolve(distDirArg) : path.join(workDir, 'dist');
  assert(fs.existsSync(distDir), `Missing dist directory: ${distDir}`);

  if (forceMacDmg) {
    assert(process.platform === 'darwin', `--macos-dmg requires darwin platform (found ${process.platform})`);
    const summary = await runMacDmgSmoke(distDir, product, { arch: arch || process.arch });
    console.log(JSON.stringify(summary));
    return;
  }

  if (process.platform === 'win32') {
    const exes = fs.readdirSync(distDir).filter(f => /\.exe$/i.test(f));
    assert(exes.length >= 1, `No .exe artifact found in ${distDir}`);
    const exePath = path.join(distDir, exes[0]);
    const summary = await runWindowsExeSmoke(exePath, product, workDir);
    console.log(JSON.stringify(summary));
    return;
  }

  if (process.platform === 'linux') {
    const summary = await runLinuxSmoke(distDir, product);
    console.log(JSON.stringify(summary));
    return;
  }

  if (process.platform === 'darwin') {
    const summary = await runMacDmgSmoke(distDir, product, { arch: arch || process.arch });
    console.log(JSON.stringify(summary));
    return;
  }

  throw new Error(`Live packaged smoke is supported on win32, linux, and darwin (found ${process.platform}; pass --dry-run to verify prepared bundle & security invariants).`);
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
  findLinuxArtifacts,
  findLinuxBinaryInDir,
  runLinuxBinarySmoke,
  runLinuxDebSmoke,
  runLinuxAppImageSmoke,
  runLinuxSmoke,
  findMacDmgArtifact,
  findMacAppInDir,
  assertMacBinaryArchOutput,
  verifyMacBinaryArch,
  verifyMacAppCodesign,
  runMacBinarySmoke,
  runMacDmgSmoke,
  runWindowsExeSmoke,
  parseCliArgs
};

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
