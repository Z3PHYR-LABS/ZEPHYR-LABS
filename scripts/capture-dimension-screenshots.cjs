'use strict';

/**
 * Captures actual multi-resolution and chapter screenshots for the
 * Zephyr Dimension Product Launch experience (dimension-7).
 *
 * Targets:
 * - screenshots/dimension-launch-1440x900.png (Desktop Launch Editor)
 * - screenshots/dimension-launch-1280x720.png (Standard HD Launch Editor)
 * - screenshots/dimension-export-launch-1440x900.png (Exported Launch Site Hero)
 * - screenshots/dimension-export-launch-1280x720.png (Exported Launch Site HD)
 * - screenshots/dimension-launch-stage-exploded.png (Exploded Component Inspection)
 */

const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const DimensionExport = require('../dimension/export.js');
const DimensionCore = require('../dimension/core.js');

const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8'
};

async function run() {
  const launchScene = DimensionCore.loadProductLaunch();
  const exportedHTML = DimensionExport.exportLaunchSite(launchScene);

  // Serve dimension files and exported standalone launch page
  const server = http.createServer(async (req, res) => {
    try {
      const urlPath = req.url.split('?')[0];
      if (urlPath === '/exported-launch.html') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; object-src 'none';"
        });
        return res.end(exportedHTML);
      }

      const parts = urlPath.split('/').filter(Boolean);
      if (parts.length === 2 && parts[0] === 'dimension') {
        const filePath = path.join(root, 'dimension', parts[1]);
        const ext = parts[1].split('.').pop();
        const data = await fs.readFile(filePath);
        res.writeHead(200, { 'Content-Type': types[ext] || 'text/plain' });
        return res.end(data);
      }

      res.writeHead(404);
      res.end('Not Found');
    } catch {
      res.writeHead(500);
      res.end('Internal Error');
    }
  });

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  await fs.mkdir(path.join(root, 'screenshots'), { recursive: true });

  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || (require('node:fs').existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']
    });

    // 1. Capture Dimension Editor with Product Launch Loaded at 1440x900
    {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));

      await page.goto(`${base}/dimension/index.html`);
      await page.waitForFunction(() => parseFloat(document.querySelector('#position').textContent) > 0.05);

      // Load Product Launch Scene
      await page.click('#load-launch');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Product launch scene loaded'));

      // Wait 300ms for WebGL rendering to stabilize
      await page.waitForTimeout(300);

      const screenshotPath = path.join(root, 'screenshots/dimension-launch-1440x900.png');
      await page.screenshot({ path: screenshotPath });
      assert.deepEqual(errors, [], 'Zero page errors allowed in 1440x900 editor');
      console.log('✓ Captured screenshots/dimension-launch-1440x900.png');
      await page.close();
    }

    // 2. Capture Dimension Editor at 1280x720
    {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));

      await page.goto(`${base}/dimension/index.html`);
      await page.waitForFunction(() => parseFloat(document.querySelector('#position').textContent) > 0.05);

      await page.click('#load-launch');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Product launch scene loaded'));
      await page.waitForTimeout(300);

      const screenshotPath = path.join(root, 'screenshots/dimension-launch-1280x720.png');
      await page.screenshot({ path: screenshotPath });
      assert.deepEqual(errors, [], 'Zero page errors allowed in 1280x720 editor');
      console.log('✓ Captured screenshots/dimension-launch-1280x720.png');
      await page.close();
    }

    // 3. Capture Exploded View Inspection Stage
    {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));

      await page.goto(`${base}/dimension/index.html`);
      await page.waitForFunction(() => parseFloat(document.querySelector('#position').textContent) > 0.05);

      await page.click('#load-launch');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Product launch scene loaded'));

      // Pause and seek to exploded stage (tick 330 = 33%)
      await page.click('#play'); // pause playback
      await page.locator('#timeline').fill('330');
      await page.locator('#timeline').dispatchEvent('input');
      await page.waitForTimeout(300);

      const screenshotPath = path.join(root, 'screenshots/dimension-launch-stage-exploded.png');
      await page.screenshot({ path: screenshotPath });
      assert.deepEqual(errors, [], 'Zero page errors allowed in exploded stage view');
      console.log('✓ Captured screenshots/dimension-launch-stage-exploded.png');
      await page.close();
    }

    // 4. Capture Standalone Exported Launch Site at 1440x900
    {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));

      await page.goto(`${base}/exported-launch.html`);
      await page.waitForSelector('canvas[role="img"]');
      await page.waitForTimeout(400);

      const screenshotPath = path.join(root, 'screenshots/dimension-export-launch-1440x900.png');
      await page.screenshot({ path: screenshotPath });
      assert.deepEqual(errors, [], 'Zero page errors allowed in exported launch site at 1440x900');
      console.log('✓ Captured screenshots/dimension-export-launch-1440x900.png');
      await page.close();
    }

    // 5. Capture Standalone Exported Launch Site at 1280x720
    {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));

      await page.goto(`${base}/exported-launch.html`);
      await page.waitForSelector('canvas[role="img"]');
      await page.waitForTimeout(400);

      const screenshotPath = path.join(root, 'screenshots/dimension-export-launch-1280x720.png');
      await page.screenshot({ path: screenshotPath });
      assert.deepEqual(errors, [], 'Zero page errors allowed in exported launch site at 1280x720');
      console.log('✓ Captured screenshots/dimension-export-launch-1280x720.png');
      await page.close();
    }

    console.log('All 5 dimension product launch screenshots verified and saved.');
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

run().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
