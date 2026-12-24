'use strict';
const { chromium } = require('playwright');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..', '..');
const EXT_DIR = path.resolve(__dirname, '..', 'extension');
const DEMO_HTML_PATH = path.resolve(__dirname, 'demo.html');

function computeUnpackedExtensionId(dirPath) {
  const real = fs.realpathSync(dirPath);
  const digest = crypto.createHash('sha256').update(real).digest('hex').slice(0, 32);
  return [...digest].map(ch => String.fromCharCode(97 + parseInt(ch, 16))).join('');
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
  // Verify minimal MV3 permissions statically before launching browser
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3, 'MotionScope must remain Manifest V3');
  assert.deepEqual(
    [...(manifest.permissions || [])].sort(),
    ['activeTab', 'scripting', 'storage'],
    'MotionScope must retain strictly minimal MV3 permissions'
  );
  assert(!manifest.host_permissions || manifest.host_permissions.length === 0, 'MotionScope must not request host_permissions');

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

  const extId = computeUnpackedExtensionId(EXT_DIR);
  const userDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'zephyr-motionscope-mv3-'));
  await fsp.mkdir(path.join(ROOT, 'screenshots'), { recursive: true });

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    args: [
      `--disable-extensions-except=${EXT_DIR}`,
      `--load-extension=${EXT_DIR}`,
      '--no-sandbox'
    ]
  });

  const extensionNetworkRequests = [];
  const pageErrors = [];
  context.on('request', req => {
    const url = req.url();
    const frameUrl = req.frame()?.url() || '';
    if (frameUrl.startsWith(`chrome-extension://${extId}`) && /^https?:/i.test(url)) {
      extensionNetworkRequests.push({ from: frameUrl, to: url });
    }
  });

  try {
    const demoPage = context.pages()[0] || await context.newPage();
    demoPage.on('pageerror', e => pageErrors.push(`demo: ${e}`));
    await demoPage.goto(demoUrl, { waitUntil: 'load' });
    await demoPage.bringToFront();

    const browserCdp = await context.browser().newBrowserCDPSession();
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

    // 4. Verify real chrome-extension://<id>/report.html opens and loads latestReport from chrome.storage.local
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

    // Inspect raw stored report from chrome.storage.local directly inside extension origin
    const storedReport = await reportPage.evaluate(async () => {
      const { latestReport } = await chrome.storage.local.get('latestReport');
      return latestReport;
    });
    assert(storedReport && storedReport.schemaVersion === 1, 'Missing schemaVersion 1 latestReport in chrome.storage.local');
    assert(!storedReport.synthetic, 'Stored report must not be marked synthetic');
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
    server.close();
    await fsp.rm(userDataDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
