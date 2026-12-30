'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const ALLOWED_DIRS = new Set(['reality', 'foundry', 'dimension']);
const ALLOWED_FILES = new Set([
  'index.html', 'core.js', 'app.js', 'style.css',
  'spatial.html', 'spatial.css', 'spatial.js', 'spatial-renderer.js', 'spatial-core.js', 'integrators.js', 'rotation.js', 'contacts.js', 'expressions.js',
  'ghost.js', 'sweep.js', 'sweep-worker.js', 'verification.js',
  'assembly.js', 'assembly-renderer.js', 'enclosure-mesh.js', 'layout.js', 'csg.js', 'board-rules.js', 'fabrication.js', 'slicer.js', 'renderer.js', 'gltf.js', 'curves.js', 'story.js', 'export.js'
]);
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };

function createStaticServer() {
  return http.createServer(async (req, res) => {
    try {
      const parts = (req.url || '/').split('?')[0].split('/').filter(Boolean);
      const isExample = parts.length === 3 && parts[0] === 'dimension' && parts[1] === 'examples' && parts[2] === 'product-launch.json';
      if (!isExample && (parts.length !== 2 || !ALLOWED_DIRS.has(parts[0]) || !ALLOWED_FILES.has(parts[1]))) {
        res.writeHead(404);
        return res.end();
      }
      const data = await fs.readFile(path.join(ROOT, ...parts));
      res.writeHead(200, { 'Content-Type': MIME[parts[1].split('.').pop()] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
}

async function sampleCanvasColorVariance(page, selector) {
  const loc = page.locator(selector);
  const box = await loc.boundingBox();
  if (!box || box.width < 150 || box.height < 120) {
    return { ok: false, reason: `canvas missing or too small: ${JSON.stringify(box)}` };
  }
  const pngBuffer = await loc.screenshot();
  const base64 = pngBuffer.toString('base64');
  return page.evaluate(async ({ b64, width, height }) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const probe = document.createElement('canvas');
    probe.width = 64;
    probe.height = 64;
    const ctx = probe.getContext('2d');
    ctx.drawImage(bmp, 0, 0, 64, 64);
    bmp.close();
    const pixels = ctx.getImageData(0, 0, 64, 64).data;
    const colors = new Set();
    let nonZeroAlpha = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 0) nonZeroAlpha++;
      colors.add(((pixels[i] >> 3) << 10) | ((pixels[i + 1] >> 3) << 5) | (pixels[i + 2] >> 3));
    }
    return {
      ok: nonZeroAlpha > 0 && colors.size >= 4,
      width: Math.round(width),
      height: Math.round(height),
      distinctBuckets: colors.size,
      pngBytes: bytes.length
    };
  }, { b64: base64, width: box.width, height: box.height });
}

async function verifyViewportAndOfflineZeroExternal(browser, baseUrl, routePath, canvasSelector, screenshotPrefix) {
  const viewports = [
    { width: 1440, height: 900, label: '1440x900' },
    { width: 1280, height: 720, label: '1280x720' }
  ];
  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    const errors = [];
    const externalRequests = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('request', req => {
      const u = req.url();
      if (!u.startsWith(baseUrl) && !u.startsWith('data:') && !u.startsWith('blob:')) {
        externalRequests.push(u);
      }
    });

    await page.goto(baseUrl + routePath, { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);

    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    assert(
      layout.scrollWidth <= layout.innerWidth + 1,
      `${routePath} at ${vp.label} overflows horizontally (${layout.scrollWidth} > ${layout.innerWidth})`
    );

    const visual = await sampleCanvasColorVariance(page, canvasSelector);
    assert(visual.ok, `${routePath} at ${vp.label} canvas check failed: ${JSON.stringify(visual)}`);
    assert.deepEqual(externalRequests, [], `${routePath} made external requests: ${externalRequests.join(', ')}`);
    assert.deepEqual(errors, [], `${routePath} page/console errors: ${errors.join('; ')}`);

    await page.screenshot({ path: path.join(ROOT, 'screenshots', `${screenshotPrefix}-${vp.label}.png`) });
    await context.close();
  }
}

async function verifyDimensionOfflineExport(browser, baseUrl, tmpDir) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));

  await page.goto(baseUrl + '/dimension/index.html', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => parseFloat(document.querySelector('#position').textContent) > 0.05);

  // Verify schema rejects XSS breakout in object IDs before export
  const xssRejected = await page.evaluate(() => {
    const bad = window.DimensionCore.defaults();
    bad.objects[0].id = '</script><img src=x onerror=alert(1)>';
    try {
      window.DimensionCore.validate(bad);
      return false;
    } catch {
      return true;
    }
  });
  assert.equal(xssRejected, true, 'DimensionCore.validate must reject XSS breakout in object IDs');

  // Export time-mode standalone HTML
  const [timeDownload] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const timeHtml = await fs.readFile(await timeDownload.path(), 'utf8');
  assert(!/https?:\/\//i.test(timeHtml), 'Standalone HTML export must contain zero external HTTP(S) URLs');
  assert(!/<\/script>[\s\S]*<\/script>/i.test(timeHtml), 'Standalone HTML export must contain only one script closing tag');

  // Export scroll-mode standalone HTML
  await page.selectOption('#mode', 'scroll');
  const [scrollDownload] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const scrollHtml = await fs.readFile(await scrollDownload.path(), 'utf8');
  assert(scrollHtml.includes('240vh'), 'Scroll export must include scroll container height');
  assert(!/https?:\/\//i.test(scrollHtml), 'Scroll standalone HTML export must contain zero external HTTP(S) URLs');

  // Import an off-origin story scene (cube at [20,0,0], camera target [20,0,0]) and export standalone HTML
  const offOriginScene = {
    schema: 1,
    duration: 6,
    mode: 'scroll',
    background: '#000000',
    camera: { yaw: 0, pitch: 0, distance: 8 },
    objects: [{
      id: 'off-origin-cube',
      shape: 'cube',
      color: '#5eead4',
      scale: 1,
      emission: 1.5,
      from: [20, 0, 0, 0, 0, 0],
      to: [20, 0, 0, 0, 0, 0],
      easing: 'linear'
    }],
    story: {
      focalRadius: 1.5,
      chapters: [
        { id: 'c0', progress: 0, title: 'Off-Origin Start', camera: { yaw: 0, pitch: 0, distance: 8, fov: 45, target: [20, 0, 0] } },
        { id: 'c1', progress: 1, title: 'Off-Origin End', camera: { yaw: 0, pitch: 0, distance: 8, fov: 45, target: [20, 0, 0] } }
      ]
    }
  };
  const offOriginJsonPath = path.join(tmpDir, 'off-origin-scene.json');
  await fs.writeFile(offOriginJsonPath, JSON.stringify(offOriginScene), 'utf8');
  await page.setInputFiles('#import', offOriginJsonPath);
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Imported'));
  const [offOriginDownload] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const offOriginHtml = await fs.readFile(await offOriginDownload.path(), 'utf8');

  // Export standalone ESM
  const [esmDownload] = await Promise.all([page.waitForEvent('download'), page.click('#export-esm')]);
  const esmContent = await fs.readFile(await esmDownload.path(), 'utf8');
  assert(!/https?:\/\//i.test(esmContent), 'Standalone ESM export must contain zero external HTTP(S) URLs');
  assert(esmContent.includes('export const scene ='), 'ESM export must export scene');
  assert(esmContent.includes('export function createDimensionPlayer('), 'ESM export must export createDimensionPlayer');
  assert(esmContent.includes('export default createDimensionPlayer;'), 'ESM export must default export createDimensionPlayer');

  // Verify accessibility audit on exported HTML documents
  const DimensionExport = require('../dimension/export.js');
  const auditTime = DimensionExport.auditAccessibility(timeHtml);
  assert.equal(auditTime.passed, true, `timeHtml failed accessibility audit: ${JSON.stringify(auditTime.violations)}`);
  const auditScroll = DimensionExport.auditAccessibility(scrollHtml);
  assert.equal(auditScroll.passed, true, `scrollHtml failed accessibility audit: ${JSON.stringify(auditScroll.violations)}`);
  const auditOffOrigin = DimensionExport.auditAccessibility(offOriginHtml);
  assert.equal(auditOffOrigin.passed, true, `offOriginHtml failed accessibility audit: ${JSON.stringify(auditOffOrigin.violations)}`);

  assert.deepEqual(errors, [], `Dimension export errors: ${errors.join('; ')}`);
  await ctx.close();

  // Open exported standalone HTML in strictly offline Playwright context (setOffline(true))
  const timeFile = path.join(tmpDir, 'dimension-time-export.html');
  const scrollFile = path.join(tmpDir, 'dimension-scroll-export.html');
  const offOriginFile = path.join(tmpDir, 'dimension-off-origin-export.html');
  const esmFile = path.join(tmpDir, 'dimension-esm-export.html');
  const launchFile = path.join(tmpDir, 'dimension-launch-export.html');
  const esmHtml = DimensionExport.exportESMHTML(offOriginScene, { title: 'ESM Offline Test' });
  const productLaunchScene = JSON.parse(await fs.readFile(path.join(ROOT, 'dimension', 'examples', 'product-launch.json'), 'utf8'));
  const launchHtml = DimensionExport.exportLaunchSite(productLaunchScene);

  // SYS-055: every exported HTML must use hash-based script-src CSP with zero 'unsafe-inline'
  for (const [label, doc] of [['timeHtml', timeHtml], ['scrollHtml', scrollHtml], ['offOriginHtml', offOriginHtml], ['esmHtml', esmHtml], ['launchHtml', launchHtml]]) {
    const cspMatch = doc.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    assert(cspMatch, `${label} must include CSP meta tag`);
    const scriptSrc = (cspMatch[1].match(/script-src\s+([^;]+)/i) || [])[1] || '';
    assert(scriptSrc.includes("'sha256-"), `${label} script-src must use SHA-256 hash: ${scriptSrc}`);
    assert(!scriptSrc.includes("'unsafe-inline'"), `${label} script-src must NOT contain 'unsafe-inline': ${scriptSrc}`);
  }

  await fs.writeFile(timeFile, timeHtml, 'utf8');
  await fs.writeFile(scrollFile, scrollHtml, 'utf8');
  await fs.writeFile(offOriginFile, offOriginHtml, 'utf8');
  await fs.writeFile(esmFile, esmHtml, 'utf8');
  await fs.writeFile(launchFile, launchHtml, 'utf8');

  const offlineCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await offlineCtx.setOffline(true);
  const offlinePage = await offlineCtx.newPage();
  const offlineErrors = [];
  const offlineRequests = [];
  offlinePage.on('pageerror', e => offlineErrors.push(String(e)));
  offlinePage.on('console', msg => { if (msg.type() === 'error') offlineErrors.push(msg.text()); });
  offlinePage.on('request', req => {
    if (/^https?:/i.test(req.url())) offlineRequests.push(req.url());
  });

  await offlinePage.goto(pathToFileURL(timeFile).href, { waitUntil: 'load' });
  await offlinePage.waitForTimeout(300);
  const frame1 = await sampleCanvasColorVariance(offlinePage, 'canvas');
  assert(frame1.ok, `Offline exported time HTML rendered blank canvas: ${JSON.stringify(frame1)}`);
  await offlinePage.screenshot({ path: path.join(ROOT, 'screenshots', 'dimension-offline-export.png') });

  // Verify off-origin target projects cube to viewport center in offline WebGL export
  await offlinePage.goto(pathToFileURL(offOriginFile).href, { waitUntil: 'load' });
  await offlinePage.waitForTimeout(250);
  const offOriginPng = await offlinePage.locator('canvas').screenshot();
  const centerPixel = await offlinePage.evaluate(async (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const probe = document.createElement('canvas');
    probe.width = bmp.width;
    probe.height = bmp.height;
    const c = probe.getContext('2d');
    c.drawImage(bmp, 0, 0);
    bmp.close();
    const d = c.getImageData(Math.floor(probe.width / 2), Math.floor(probe.height / 2), 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] };
  }, offOriginPng.toString('base64'));
  assert(
    centerPixel.r + centerPixel.g + centerPixel.b > 100,
    `Off-origin target cube must render at viewport center, got center pixel ${JSON.stringify(centerPixel)}`
  );

  // Verify exported scroll story cards align with viewport across progress 0.0, 0.5, and 1.0
  await offlinePage.goto(pathToFileURL(scrollFile).href, { waitUntil: 'load' });
  await offlinePage.waitForTimeout(250);

  const checkCardAtProgress = async (targetProgress, expectedChapterId) => {
    return offlinePage.evaluate(({ p, id }) => {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo(0, p * max);
      const cards = Array.from(document.querySelectorAll('.story-card'));
      const results = {};
      for (const card of cards) {
        const r = card.getBoundingClientRect();
        const inVp = r.bottom > 0 && r.top < window.innerHeight;
        results[card.getAttribute('data-story-chapter')] = inVp;
      }
      return {
        scrollY: window.scrollY,
        max,
        results,
        targetInViewport: results[id] === true
      };
    }, { p: targetProgress, id: expectedChapterId });
  };

  const p0 = await checkCardAtProgress(0.0, 'stage-hero');
  assert(p0.targetInViewport, `At progress 0.0, stage-hero must intersect viewport: ${JSON.stringify(p0)}`);
  assert.equal(p0.results['stage-mechanics'], false, 'At progress 0.0, stage-mechanics must not intersect viewport');
  assert.equal(p0.results['stage-showcase'], false, 'At progress 0.0, stage-showcase must not intersect viewport');

  const p05 = await checkCardAtProgress(0.5, 'stage-mechanics');
  assert(p05.targetInViewport, `At progress 0.5, stage-mechanics must intersect viewport: ${JSON.stringify(p05)}`);
  assert.equal(p05.results['stage-hero'], false, 'At progress 0.5, stage-hero must not intersect viewport');
  assert.equal(p05.results['stage-showcase'], false, 'At progress 0.5, stage-showcase must not intersect viewport');

  const p1 = await checkCardAtProgress(1.0, 'stage-showcase');
  assert(p1.targetInViewport, `At progress 1.0, stage-showcase must intersect viewport: ${JSON.stringify(p1)}`);
  assert.equal(p1.results['stage-hero'], false, 'At progress 1.0, stage-hero must not intersect viewport');
  assert.equal(p1.results['stage-mechanics'], false, 'At progress 1.0, stage-mechanics must not intersect viewport');

  // Verify prefers-reduced-motion works cleanly offline with zero errors and stage-snaps object transforms
  await offlinePage.emulateMedia({ reducedMotion: 'reduce' });
  await offlinePage.goto(pathToFileURL(scrollFile).href, { waitUntil: 'load' });
  await offlinePage.waitForTimeout(250);
  const reducedFrame = await sampleCanvasColorVariance(offlinePage, 'canvas');
  assert(reducedFrame.ok, `Offline reduced-motion export failed to render: ${JSON.stringify(reducedFrame)}`);

  // Assert unchanged object transforms at progress 0.1 and 0.2 within stage 0 (continuous motion suppressed)
  const reducedPoses = await offlinePage.evaluate(() => {
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo(0, 0.1 * max);
    const t01 = window.scrollY / max;
    const cam01 = DimensionStory.sampleCamera(s.story, t01, { reducedMotion: true });
    const orbPose01 = C.pose(s.objects[0], s.story.chapters[cam01.activeChapterIndex].progress);
    const corePose01 = C.pose(s.objects[1], s.story.chapters[cam01.activeChapterIndex].progress);

    window.scrollTo(0, 0.2 * max);
    const t02 = window.scrollY / max;
    const cam02 = DimensionStory.sampleCamera(s.story, t02, { reducedMotion: true });
    const orbPose02 = C.pose(s.objects[0], s.story.chapters[cam02.activeChapterIndex].progress);
    const corePose02 = C.pose(s.objects[1], s.story.chapters[cam02.activeChapterIndex].progress);

    return {
      t01, t02,
      cam01Yaw: cam01.yaw, cam02Yaw: cam02.yaw,
      orbPose01, orbPose02,
      corePose01, corePose02
    };
  });

  assert.equal(reducedPoses.cam01Yaw, reducedPoses.cam02Yaw, 'Exported camera yaw must stay stage-snapped at 0.1 and 0.2');
  assert.deepEqual(reducedPoses.orbPose01, reducedPoses.orbPose02, 'Exported orb transform must stay stage-snapped at 0.1 and 0.2');
  assert.deepEqual(reducedPoses.corePose01, reducedPoses.corePose02, 'Exported sphere transform must stay stage-snapped at 0.1 and 0.2');

  // SYS-055: Verify offline exported launch site keeps sticky canvas visible at stage 04
  await offlinePage.emulateMedia({ reducedMotion: 'no-preference' });
  await offlinePage.goto(pathToFileURL(launchFile).href, { waitUntil: 'load' });
  await offlinePage.waitForTimeout(250);
  const launchStageInfo = await offlinePage.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('[data-stage-idx]'));
    const fallback = document.querySelector('.webgl-fallback');
    const mainEl = document.getElementById('main') || document.querySelector('main');
    if (mainEl) {
      const start = window.scrollY + mainEl.getBoundingClientRect().top;
      const max = Math.max(1, mainEl.offsetHeight - window.innerHeight);
      window.scrollTo({ top: start + max, behavior: 'auto' });
    } else {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' });
    }
    window.dispatchEvent(new Event('scroll'));
    const c = document.querySelector('canvas');
    const rect = c ? c.getBoundingClientRect() : null;
    const gl = c ? (c.getContext('webgl') || c.getContext('experimental-webgl')) : null;
    return {
      buttonCount: btns.length,
      hasFallback: Boolean(fallback),
      rect: rect ? { top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height } : null,
      innerHeight: window.innerHeight,
      drawingBufferWidth: gl ? gl.drawingBufferWidth : 0,
      drawingBufferHeight: gl ? gl.drawingBufferHeight : 0,
      hasIP67: document.body.textContent.includes('IP67')
    };
  });
  await offlinePage.waitForTimeout(150);
  assert.equal(launchStageInfo.buttonCount, 4, `Launch site must render 4 dynamic stage buttons, got ${launchStageInfo.buttonCount}`);
  assert.equal(launchStageInfo.hasFallback, true, 'Launch site must contain real .webgl-fallback element');
  assert.equal(launchStageInfo.hasIP67, false, 'Launch site must not contain unverified IP67 claim');
  assert(launchStageInfo.rect && launchStageInfo.rect.top >= -1 && launchStageInfo.rect.bottom <= launchStageInfo.innerHeight + 1 && launchStageInfo.rect.height >= 300,
    `Stage 04 sticky canvas must stay visible in viewport: ${JSON.stringify(launchStageInfo)}`);
  assert(launchStageInfo.drawingBufferWidth >= 320 && launchStageInfo.drawingBufferHeight >= 240,
    `Launch site canvas drawing buffer too small at stage 04: ${JSON.stringify(launchStageInfo)}`);
  const launchVisual = await sampleCanvasColorVariance(offlinePage, 'canvas');
  assert(launchVisual.ok, `Offline launch site stage 04 rendered blank canvas: ${JSON.stringify(launchVisual)}`);
  await offlinePage.screenshot({ path: path.join(ROOT, 'screenshots', 'dimension-launch-stage04.png') });

  // Verify offline exported ESM HTML renders and runs cleanly
  await offlinePage.goto(pathToFileURL(esmFile).href, { waitUntil: 'load' });
  await offlinePage.waitForTimeout(250);
  const esmFrame = await sampleCanvasColorVariance(offlinePage, 'canvas');
  assert(esmFrame.ok, `Offline exported ESM HTML rendered blank canvas: ${JSON.stringify(esmFrame)}`);

  // Verify 25 actual load/render/destroy cycles in offline browser context with canvas kept in layout (>= 320x240)
  const cyclePerf = await offlinePage.evaluate(() => {
    // Teardown initial page player instance
    if (window.__dimensionPlayer && typeof window.__dimensionPlayer.destroy === 'function') {
      window.__dimensionPlayer.destroy();
      window.__dimensionPlayer = null;
    }

    const durations = [];
    const playerFactory = window.createDimensionPlayer || window.__createDimensionPlayer;
    if (typeof playerFactory !== 'function') {
      throw new Error('createDimensionPlayer factory is not exposed on window');
    }
    const testScene = window.scene || window.__dimensionScene;

    {
      const wc = document.createElement('canvas');
      wc.width = 320; wc.height = 240;
      wc.style.cssText = 'width:320px;height:240px;position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;';
      document.body.appendChild(wc);
      const wp = playerFactory(wc, { scene: testScene, autoPlay: false });
      wp.draw(0.5); wp.destroy(); wc.remove();
    }
    const initialHeap = (performance.memory && performance.memory.usedJSHeapSize) || 0;
    let minDrawingBufferWidth = Infinity;
    let minDrawingBufferHeight = Infinity;

    for (let i = 0; i < 25; i++) {
      const t0 = performance.now();
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      canvas.style.width = '320px';
      canvas.style.height = '240px';
      canvas.style.position = 'fixed';
      canvas.style.left = '0';
      canvas.style.top = '0';
      canvas.style.visibility = 'hidden';
      canvas.style.pointerEvents = 'none';
      document.body.appendChild(canvas);

      const player = playerFactory(canvas, { scene: testScene, autoPlay: false });
      player.draw(0.5);

      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl) {
        if (gl.drawingBufferWidth < minDrawingBufferWidth) minDrawingBufferWidth = gl.drawingBufferWidth;
        if (gl.drawingBufferHeight < minDrawingBufferHeight) minDrawingBufferHeight = gl.drawingBufferHeight;
      }

      player.destroy();
      canvas.remove();
      durations.push(performance.now() - t0);
    }

    const finalHeap = (performance.memory && performance.memory.usedJSHeapSize) || 0;
    const heapGrowthMB = initialHeap > 0 ? (finalHeap - initialHeap) / (1024 * 1024) : 0;

    return {
      maxDuration: Math.max(...durations),
      cycleCount: durations.length,
      heapGrowthMB,
      minDrawingBufferWidth,
      minDrawingBufferHeight
    };
  });
  assert.equal(cyclePerf.cycleCount, 25, 'Must complete exactly 25 lifecycle iterations');
  assert(cyclePerf.minDrawingBufferWidth >= 320 && cyclePerf.minDrawingBufferHeight >= 240,
    `25-cycle canvas must remain in layout (>= 320x240): got ${cyclePerf.minDrawingBufferWidth}x${cyclePerf.minDrawingBufferHeight}`);
  assert(cyclePerf.maxDuration <= 150, `Cycle creation, render, and teardown must be <= 150ms: got ${cyclePerf.maxDuration}ms`);
  assert(cyclePerf.heapGrowthMB <= 10.0, `Browser heap growth over 25 cycles must be <= 10MB: got ${cyclePerf.heapGrowthMB}MB`);

  // Falsification check: verify that player.destroy() explicitly loses WebGL context
  const contextCheck = await offlinePage.evaluate(() => {
    const playerFactory = window.createDimensionPlayer || window.__createDimensionPlayer;
    const testScene = window.scene || window.__dimensionScene;
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 120;
    document.body.appendChild(canvas);

    const player = playerFactory(canvas, { scene: testScene, autoPlay: false });
    player.draw(0.5);
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    const lostBefore = gl ? gl.isContextLost() : false;

    player.destroy();
    const lostAfter = gl ? gl.isContextLost() : true;
    canvas.remove();

    return { lostBefore, lostAfter };
  });
  assert.equal(contextCheck.lostBefore, false, 'WebGL context must be active before player.destroy()');
  assert.equal(contextCheck.lostAfter, true, 'WebGL context must be lost after player.destroy()');

  assert.deepEqual(offlineRequests, [], `Offline export attempted network requests: ${offlineRequests.join(', ')}`);
  assert.deepEqual(offlineErrors, [], `Offline export errors: ${offlineErrors.join('; ')}`);
  await offlineCtx.close();
}

async function main() {
  const server = createStaticServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zephyr-offline-export-'));
  await fs.mkdir(path.join(ROOT, 'screenshots'), { recursive: true });

  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || (require('node:fs').existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']
    });

    await verifyDimensionOfflineExport(browser, baseUrl, tmpDir);
    await verifyViewportAndOfflineZeroExternal(browser, baseUrl, '/foundry/index.html', '#assembly-view', 'foundry');
    await verifyViewportAndOfflineZeroExternal(browser, baseUrl, '/dimension/index.html', '#view', 'dimension');
    await verifyViewportAndOfflineZeroExternal(browser, baseUrl, '/reality/index.html', '#view', 'reality');
    await verifyViewportAndOfflineZeroExternal(browser, baseUrl, '/reality/spatial.html', '#view', 'reality-spatial');

    console.log('PASS offline-export: Dimension standalone offline HTML (time + scroll + reduced-motion + XSS rejection) and 1440x900 / 1280x720 zero-external-request visual checks passed');
  } finally {
    if (browser) await browser.close();
    server.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
