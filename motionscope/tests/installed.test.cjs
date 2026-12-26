'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { readPortableZip } = require('../portable-zip.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_EXT_DIR = path.resolve(__dirname, '..', 'extension');
const DEMO_HTML_PATH = path.resolve(__dirname, 'demo.html');

function resolveExtensionDir(env = process.env) {
  const raw = env && typeof env.MOTIONSCOPE_EXTENSION_DIR === 'string'
    ? env.MOTIONSCOPE_EXTENSION_DIR.trim()
    : '';
  return raw ? path.resolve(raw) : DEFAULT_EXT_DIR;
}

function computeUnpackedExtensionId(dirPath, platform = process.platform) {
  let real = dirPath;
  if (platform === process.platform) {
    real = typeof fs.realpathSync.native === 'function'
      ? fs.realpathSync.native(dirPath)
      : fs.realpathSync(dirPath);
  }
  const bytes = platform === 'win32'
    ? Buffer.from(real, 'utf16le')
    : Buffer.from(real, 'utf8');
  const digest = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 32);
  return [...digest].map(ch => String.fromCharCode(97 + parseInt(ch, 16))).join('');
}

async function discoverExtensionId(browserCdp, dirPath, options = {}) {
  const platform = options.platform || process.platform;
  const userDataDir = options.userDataDir || null;

  // 1. Prefer live Chromium extension target (service worker, background page, or extension page)
  if (browserCdp && typeof browserCdp.send === 'function') {
    try {
      const { targetInfos = [] } = await browserCdp.send('Target.getTargets');
      for (const t of targetInfos) {
        const m = typeof t?.url === 'string' && t.url.match(/^chrome-extension:\/\/([a-p]{32})(?:\/|$)/);
        if (m) return m[1];
      }
    } catch {}
  }

  // 2. Fallback: inspect Chromium Preferences / Secure Preferences if present
  if (userDataDir) {
    const resolvePath = platform === 'win32' ? path.win32.resolve : path.resolve;
    const normalizePath = p => {
      const cleaned = resolvePath(String(p || '')).replace(/[\\/]+$/, '');
      return platform === 'win32' ? cleaned.toLowerCase() : cleaned;
    };
    const expected = normalizePath(dirPath);
    for (const prefName of ['Preferences', 'Secure Preferences']) {
      try {
        const prefPath = path.join(userDataDir, 'Default', prefName);
        if (!fs.existsSync(prefPath)) continue;
        const prefs = JSON.parse(fs.readFileSync(prefPath, 'utf8'));
        const settings = prefs?.extensions?.settings;
        if (settings && typeof settings === 'object') {
          for (const [id, entry] of Object.entries(settings)) {
            if (/^[a-p]{32}$/.test(id) && entry?.path && normalizePath(entry.path) === expected) {
              return id;
            }
          }
        }
      } catch {}
    }
  }

  // 3. Fallback: platform-aware path hash (UTF-16LE on win32, UTF-8 on POSIX)
  return computeUnpackedExtensionId(dirPath, platform);
}

function createPopupMessenger(browserCdp) {
  let msgId = 1;
  const pending = new Map();
  browserCdp.on('Target.receivedMessageFromTarget', ({ sessionId, message }) => {
    let parsed;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    const key = `${sessionId}:${parsed.id}`;
    const entry = pending.get(key);
    if (entry) {
      pending.delete(key);
      if (parsed.error) entry.reject(new Error(parsed.error.message || JSON.stringify(parsed.error)));
      else entry.resolve(parsed.result);
    }
  });

  async function sendToTarget(sessionId, method, params = {}) {
    const id = msgId++;
    const key = `${sessionId}:${id}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(key);
        reject(new Error(`CDP timeout waiting for ${method} on ${sessionId}`));
      }, 10000);
      pending.set(key, {
        resolve: val => { clearTimeout(timer); resolve(val); },
        reject: err => { clearTimeout(timer); reject(err); }
      });
      browserCdp.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method, params })
      }).catch(err => {
        clearTimeout(timer);
        pending.delete(key);
        reject(err);
      });
    });
  }

  async function evalInTarget(sessionId, expression) {
    const res = await sendToTarget(sessionId, 'Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(`Popup eval exception: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  return { sendToTarget, evalInTarget };
}

async function openActionPopup(browserCdp, extId, tabTargetId) {
  await browserCdp.send('Extensions.triggerAction', { id: extId, targetId: tabTargetId });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const { targetInfos } = await browserCdp.send('Target.getTargets');
    const popupTarget = targetInfos.find(
      t => t.url === `chrome-extension://${extId}/popup.html`
    );
    if (popupTarget) {
      const { sessionId } = await browserCdp.send('Target.attachToTarget', {
        targetId: popupTarget.targetId,
        flatten: false
      });
      return { targetId: popupTarget.targetId, sessionId };
    }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Timed out waiting for MotionScope action popup target to open');
}

async function waitForPopupCondition(evalInTarget, sessionId, expression, label, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  let lastVal;
  while (Date.now() < deadline) {
    lastVal = await evalInTarget(sessionId, expression);
    if (lastVal) return lastVal;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for popup condition (${label}); last=${JSON.stringify(lastVal)}`);
}

async function main() {
  const { chromium } = require('playwright');
  const extDir = resolveExtensionDir(process.env);
  assert(fs.existsSync(extDir) && fs.statSync(extDir).isDirectory(), `MotionScope extension directory not found: ${extDir}`);
  // Verify minimal MV3 permissions statically before launching browser
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3, 'MotionScope must remain Manifest V3');
  assert.deepEqual(
    [...(manifest.permissions || [])].sort(),
    ['activeTab', 'scripting', 'storage'],
    'MotionScope must retain strictly minimal MV3 permissions'
  );
  assert(!manifest.host_permissions || manifest.host_permissions.length === 0, 'MotionScope must not request host_permissions');
  assert(!manifest.optional_host_permissions || manifest.optional_host_permissions.length === 0, 'MotionScope must not request optional_host_permissions');
  const extCsp = manifest.content_security_policy?.extension_pages || '';
  assert.match(extCsp, /default-src 'self'/, 'MV3 extension_pages CSP must declare default-src self');
  assert.match(extCsp, /script-src 'self'/, 'MV3 extension_pages CSP must declare script-src self');
  assert.match(extCsp, /object-src 'none'/, 'MV3 extension_pages CSP must declare object-src none');
  assert.match(extCsp, /connect-src 'none'/, 'MV3 extension_pages CSP must block network via connect-src none');

  // Serve demo page with an additional text input to test zero typed-value / PII capture
  const baseDemoHtml = fs.readFileSync(DEMO_HTML_PATH, 'utf8');
  const testHtml = baseDemoHtml.replace(
    '<h1>MotionScope test fixture</h1>',
    '<h1>MotionScope test fixture</h1><label>Privacy test input <input id="secret-input" type="text"></label>'
  );
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(testHtml);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const demoUrl = `http://127.0.0.1:${server.address().port}/demo.html`;

  const userDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'zephyr-motionscope-mv3-'));
  await fsp.mkdir(path.join(ROOT, 'screenshots'), { recursive: true });

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--no-sandbox'
    ]
  });

  let extId = computeUnpackedExtensionId(extDir);
  const extensionNetworkRequests = [];
  const pageErrors = [];
  context.on('request', req => {
    const url = req.url();
    const frameUrl = req.frame()?.url() || '';
    if (frameUrl.startsWith(`chrome-extension://${extId}`) && /^(https?|wss?|ftp):/i.test(url)) {
      extensionNetworkRequests.push({ from: frameUrl, to: url });
    }
  });

  try {
    const demoPage = context.pages()[0] || await context.newPage();
    demoPage.on('pageerror', e => pageErrors.push(`demo: ${e}`));
    await demoPage.goto(demoUrl, { waitUntil: 'load' });
    await demoPage.bringToFront();

    const browserCdp = await context.browser().newBrowserCDPSession();
    extId = await discoverExtensionId(browserCdp, extDir, { userDataDir });
    const { evalInTarget } = createPopupMessenger(browserCdp);

    const { targetInfos } = await browserCdp.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const demoTab = targetInfos.find(t => t.type === 'tab' && t.url === demoUrl);
    assert(demoTab, `Could not find Chromium tab target for ${demoUrl}`);

    // 1. Trigger real extension toolbar action -> grants activeTab & opens popup.html
    const popup1 = await openActionPopup(browserCdp, extId, demoTab.targetId);
    await waitForPopupCondition(
      evalInTarget,
      popup1.sessionId,
      `document.getElementById('status')?.textContent === 'Ready to record this tab.' && !document.getElementById('start')?.disabled`,
      'popup ready to record'
    );

    // Click Start recording inside the real installed popup
    await evalInTarget(popup1.sessionId, `document.getElementById('start').click(); true`);
    await demoPage.waitForTimeout(300);

    // Verify collector stays in Chrome's isolated world (never leaks onto page main world)
    const leakedToMainWorld = await demoPage.evaluate(() => typeof window.__motionScope !== 'undefined');
    assert.equal(leakedToMainWorld, false, 'Collector must remain in isolated world and not pollute window.__motionScope');

    // 2. Interact with the page: animation, main-thread stall, layout shift, scroll, and typed secret text
    const SECRET_SENTINEL = 'ZEPHYR_SECRET_PII_TOKEN_84729';
    await demoPage.click('#secret-input');
    await demoPage.keyboard.type(SECRET_SENTINEL);
    await demoPage.click('#stall');
    await demoPage.click('#shiftButton');
    await demoPage.evaluate(() => window.scrollTo(0, 320));
    await demoPage.waitForTimeout(1150);

    // 3. Reopen the real extension popup and click Stop & inspect
    const reportPagePromise = context.waitForEvent('page', {
      predicate: p => p.url() === `chrome-extension://${extId}/report.html`,
      timeout: 10000
    });
    const popup2 = await openActionPopup(browserCdp, extId, demoTab.targetId);
    await waitForPopupCondition(
      evalInTarget,
      popup2.sessionId,
      `!document.getElementById('stop')?.disabled && document.getElementById('status')?.textContent?.startsWith('Recording')`,
      'popup active recording state'
    );
    await evalInTarget(popup2.sessionId, `document.getElementById('stop').click(); true`);

    // 4. Verify real chrome-extension://<id>/report.html opens and loads single-store chunked report from chrome.storage.local
    const reportPage = await reportPagePromise;
    reportPage.on('pageerror', e => pageErrors.push(`report: ${e}`));
    await reportPage.waitForLoadState('domcontentloaded');
    await reportPage.waitForFunction(() => {
      const content = document.getElementById('content');
      return content && !content.hidden && document.querySelectorAll('#metrics .metric').length === 6;
    });

    const noticeText = await reportPage.locator('#notice').textContent();
    assert(noticeText.includes('Recording loaded'), `Expected real recording notice, got: ${noticeText}`);
    assert(!noticeText.includes('Synthetic'), `Report unexpectedly fell back to synthetic demo: ${noticeText}`);

    // Inspect raw stored report from chunked chrome.storage.local and verify no duplicate latestReport copy exists
    const storageCheck = await reportPage.evaluate(async () => {
      const all = await chrome.storage.local.get(null);
      const activeSessionId = all['motionscope:active_session'];
      const manifest = activeSessionId ? all[`motionscope:manifest:${activeSessionId}`] : null;
      const frames = [];
      const events = [];
      const animations = [];
      if (manifest && Number.isInteger(manifest.totalChunks)) {
        for (let i = 0; i < manifest.totalChunks; i++) {
          const c = all[`motionscope:chunk:${activeSessionId}:${i}`];
          if (c) {
            if (Array.isArray(c.frames)) frames.push(...c.frames);
            if (Array.isArray(c.events)) events.push(...c.events);
            if (Array.isArray(c.animations)) animations.push(...c.animations);
          }
        }
      }
      return {
        hasLegacyDuplicate: Object.prototype.hasOwnProperty.call(all, 'latestReport'),
        report: manifest ? {
          schemaVersion: manifest.schemaVersion,
          synthetic: Boolean(manifest.synthetic),
          overhead: manifest.overhead,
          frames,
          events,
          animations
        } : null
      };
    });
    assert.equal(storageCheck.hasLegacyDuplicate, false, 'chrome.storage.local must NOT store duplicate latestReport copy');
    const storedReport = storageCheck.report;
    assert(storedReport && storedReport.schemaVersion === 1, 'Missing schemaVersion 1 chunked report in chrome.storage.local');
    assert(!storedReport.synthetic, 'Stored report must not be marked synthetic');
    assert(storedReport.overhead && storedReport.overhead.sampleCount > 0, 'Live collector must emit measured overhead sampleCount > 0');
    assert(Number.isFinite(storedReport.overhead.p95FrameOverheadMs), 'Live collector must emit finite p95FrameOverheadMs');
    assert(Number.isFinite(storedReport.overhead.maxFrameOverheadMs), 'Live collector must emit finite maxFrameOverheadMs');
    assert(storedReport.frames.length >= 15, `Expected >= 15 real visible rAF frames, got ${storedReport.frames.length}`);
    const maxDtMs = Math.max(...storedReport.frames.map(f => f.dt));
    assert(maxDtMs >= 70, `Expected recorded stall spike >= 70 ms in frame intervals, got ${maxDtMs}`);
    assert(
      storedReport.events.some(e => e.kind === 'longtask' && e.duration >= 90),
      `Expected longtask >= 90 ms in events: ${JSON.stringify(storedReport.events)}`
    );
    assert(
      storedReport.events.some(e => e.kind === 'layout-shift' && !e.hadRecentInput),
      `Expected non-recent-input layout-shift in events: ${JSON.stringify(storedReport.events)}`
    );
    assert(
      storedReport.animations.some(a => a.name === 'rotate'),
      `Expected sampled CSS rotate animation: ${JSON.stringify(storedReport.animations)}`
    );
    const findingsText = await reportPage.locator('#findings').textContent();
    assert(findingsText.includes(`n=${storedReport.overhead.sampleCount}`), `Expected live overhead sample count in findings: ${findingsText}`);
    assert(!/unmeasured/i.test(findingsText), `Live capture findings must not report unmeasured overhead: ${findingsText}`);
    assert(
      storedReport.events.some(e => e.kind === 'keyboard'),
      'Expected anonymized keyboard event marker without key values'
    );

    // Privacy invariant: zero typed characters or input values in stored report
    const serialized = JSON.stringify(storedReport);
    assert(!serialized.includes(SECRET_SENTINEL), 'PRIVACY VIOLATION: typed input text leaked into stored report');
    for (const ev of storedReport.events.filter(e => e.kind === 'keyboard')) {
      assert.deepEqual(
        Object.keys(ev).sort(),
        ['kind', 'time'],
        `Keyboard event must not capture key/code/value properties: ${JSON.stringify(ev)}`
      );
    }

    // Verify JSON export download works from installed extension report page
    const [download] = await Promise.all([
      reportPage.waitForEvent('download'),
      reportPage.click('#export')
    ]);
    assert.equal(download.suggestedFilename(), 'motionscope-report.json');
    const exportedJson = await fsp.readFile(await download.path(), 'utf8');
    assert(!exportedJson.includes(SECRET_SENTINEL), 'PRIVACY VIOLATION: typed text leaked into exported JSON');
    const parsedExport = JSON.parse(exportedJson);
    assert.equal(parsedExport.frames.length, storedReport.frames.length);

    // Verify CSV export download works
    const [csvDownload] = await Promise.all([
      reportPage.waitForEvent('download'),
      reportPage.click('#exportCsv')
    ]);
    assert.equal(csvDownload.suggestedFilename(), 'motionscope-frames.csv');
    const exportedCsv = await fsp.readFile(await csvDownload.path(), 'utf8');
    assert(exportedCsv.includes('frame_index,timestamp_ms,interval_dt_ms'));

    // Verify NDJSON export download works
    const [ndjsonDownload] = await Promise.all([
      reportPage.waitForEvent('download'),
      reportPage.click('#exportNdjson')
    ]);
    assert.equal(ndjsonDownload.suggestedFilename(), 'motionscope-report.ndjson');
    const exportedNdjson = await fsp.readFile(await ndjsonDownload.path(), 'utf8');
    assert(exportedNdjson.includes('"type":"metadata"'));

    // Verify portable report ZIP download works with valid CRC-32 and zero PII leak
    const [zipDownload] = await Promise.all([
      reportPage.waitForEvent('download'),
      reportPage.click('#exportZip')
    ]);
    assert.equal(zipDownload.suggestedFilename(), 'motionscope-portable-report.zip');
    const zipBytes = new Uint8Array(await fsp.readFile(await zipDownload.path()));
    const parsedZip = readPortableZip(zipBytes);
    assert.deepEqual(
      parsedZip.files,
      ['manifest.json', 'report.json', 'frames.csv', 'report.ndjson', 'summary.html']
    );
    const zipDecoder = new TextDecoder('utf-8', { fatal: true });
    for (const [name, data] of parsedZip.entries.entries()) {
      const text = zipDecoder.decode(data);
      assert(!text.includes(SECRET_SENTINEL), `PRIVACY VIOLATION: typed text leaked into ZIP entry ${name}`);
    }
    const zipSummaryHtml = zipDecoder.decode(parsedZip.entries.get('summary.html'));
    assert.match(zipSummaryHtml, /connect-src 'none'/);
    assert.match(zipSummaryHtml, /script-src 'none'/);

    // Verify A/B comparison ZIP export via #demo -> #compareDemo -> #exportZip (AUD-PR31-03)
    await reportPage.click('#demo');
    await reportPage.click('#compareDemo');
    await reportPage.waitForFunction(() => !document.getElementById('compareWorkspace')?.classList.contains('hidden'));
    const [abZipDownload] = await Promise.all([
      reportPage.waitForEvent('download'),
      reportPage.click('#exportZip')
    ]);
    assert.equal(abZipDownload.suggestedFilename(), 'motionscope-portable-report.zip');
    const abZipBytes = new Uint8Array(await fsp.readFile(await abZipDownload.path()));
    const parsedAbZip = readPortableZip(abZipBytes);
    assert.deepEqual(
      parsedAbZip.files,
      [
        'manifest.json',
        'report.json',
        'frames.csv',
        'report.ndjson',
        'baseline.json',
        'comparison.json',
        'comparison.csv',
        'summary.html'
      ]
    );

    // Verify 1440x900 and 1280x720 screenshots and no horizontal clipping
    for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
      await reportPage.setViewportSize(vp);
      await reportPage.waitForTimeout(150);
      const overflow = await reportPage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));
      assert(
        overflow.scrollWidth <= overflow.innerWidth + 1,
        `MotionScope report overflows at ${vp.width}x${vp.height}: ${overflow.scrollWidth} > ${overflow.innerWidth}`
      );
      await reportPage.screenshot({
        path: path.join(ROOT, 'screenshots', `motionscope-installed-${vp.width}x${vp.height}.png`),
        fullPage: false
      });
    }

    assert.deepEqual(extensionNetworkRequests, [], `Extension originated network requests: ${JSON.stringify(extensionNetworkRequests)}`);
    assert.deepEqual(pageErrors, [], `Page errors occurred: ${pageErrors.join('; ')}`);

    console.log(JSON.stringify({
      pass: true,
      platform: process.platform,
      extensionDir: extDir,
      extensionId: extId,
      frames: storedReport.frames.length,
      maxDtMs: Math.max(...storedReport.frames.map(f => f.dt)),
      events: storedReport.events.length,
      animations: storedReport.animations.length,
      extensionNetworkRequests: 0,
      piiLeaks: 0
    }));
  } finally {
    await context.close();
    await new Promise(resolve => server.close(() => resolve()));
    await fsp.rm(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

module.exports = {
  resolveExtensionDir,
  computeUnpackedExtensionId,
  discoverExtensionId
};

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
