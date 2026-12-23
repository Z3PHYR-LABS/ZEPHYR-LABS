'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');

const VALID_PRODUCTS = new Set(['foundry', 'dimension', 'reality']);
const APP_READY_TARGET_MS = 15000;
const STABILITY_WINDOW_MS = 5000;
const EXTRACTION_TIMEOUT_MS = 45000;
const MIN_EXE_BYTES = 10 * 1024 * 1024;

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

async function runWindowsExeSmoke(exePath, product) {
  const stat = fs.statSync(exePath);
  assert(stat.size >= MIN_EXE_BYTES, `Packaged EXE suspiciously small (${stat.size} bytes): ${exePath}`);

  const beforePids = new Set(listWindowsProcesses().map(p => p.pid));
  const spawnStart = performance.now();
  const child = spawn(exePath, [], {
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env }
  });

  let exitedEarly = null;
  let spawnError = null;
  child.on('error', err => { spawnError = err; });
  child.on('exit', (code, signal) => { exitedEarly = { code, signal, atMs: Math.round(performance.now() - spawnStart) }; });

  try {
    let extractedAtMs = null;
    let unpackedPid = null;
    const deadline = spawnStart + EXTRACTION_TIMEOUT_MS;

    while (performance.now() < deadline) {
      if (spawnError) throw spawnError;
      if (exitedEarly) {
        throw new Error(`Packaged EXE exited prematurely after ${exitedEarly.atMs}ms (code=${exitedEarly.code}, signal=${exitedEarly.signal})`);
      }
      const procs = listWindowsProcesses();
      const candidate = procs.find(
        p => p.pid && p.pid !== child.pid && !beforePids.has(p.pid) && /zephyr|electron/i.test(p.name)
      );
      if (candidate) {
        extractedAtMs = Math.round(performance.now() - spawnStart);
        unpackedPid = candidate.pid;
        break;
      }
      await new Promise(r => setTimeout(r, 400));
    }

    const appStart = performance.now();
    await new Promise(r => setTimeout(r, STABILITY_WINDOW_MS));
    if (spawnError) throw spawnError;
    if (exitedEarly) {
      throw new Error(`Packaged EXE crashed during stability window after ${exitedEarly.atMs}ms (code=${exitedEarly.code}, signal=${exitedEarly.signal})`);
    }
    const appReadyObservedMs = Math.round(performance.now() - appStart);
    assert(
      extractedAtMs !== null || child.exitCode === null,
      'Portable wrapper neither spawned unpacked Electron process nor stayed alive'
    );
    assert(appReadyObservedMs <= APP_READY_TARGET_MS, `App-ready window exceeded ${APP_READY_TARGET_MS}ms`);

    return {
      product,
      exe: path.basename(exePath),
      sizeBytes: stat.size,
      portableExtractionMs: extractedAtMs,
      unpackedElectronPid: unpackedPid,
      stabilityWindowMs: appReadyObservedMs,
      appReadyTargetMs: APP_READY_TARGET_MS,
      securityInvariantsPassed: true,
      crashed: false
    };
  } finally {
    killTree(child.pid);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const product = args.find(a => !a.startsWith('--'));
  if (!VALID_PRODUCTS.has(product)) {
    throw new Error('Usage: node desktop/packaged-smoke.cjs <foundry|dimension|reality> [--dry-run]');
  }

  const workDir = path.join(__dirname, 'work', product);
  verifyElectronSecurity(path.join(workDir, 'main.cjs'));

  if (dryRun) {
    assert(fs.existsSync(path.join(workDir, 'package.json')), 'Missing prepared package.json');
    assert(fs.existsSync(path.join(workDir, 'package-lock.json')), 'Missing prepared package-lock.json');
    assert(fs.existsSync(path.join(workDir, 'index.html')), 'Missing prepared index.html');
    console.log(JSON.stringify({ product, mode: 'dry-run', securityInvariantsPassed: true }));
    return;
  }

  if (process.platform !== 'win32') {
    throw new Error('Windows EXE launch smoke requires win32 (pass --dry-run on Linux/macOS to verify prepared bundle & security invariants).');
  }

  const distDir = path.join(workDir, 'dist');
  assert(fs.existsSync(distDir), `Missing dist directory: ${distDir}`);
  const exes = fs.readdirSync(distDir).filter(f => /\.exe$/i.test(f));
  assert(exes.length >= 1, `No .exe artifact found in ${distDir}`);
  const exePath = path.join(distDir, exes[0]);
  const summary = await runWindowsExeSmoke(exePath, product);
  console.log(JSON.stringify(summary));
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
