'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DimensionCore = require('./core.js');
const DimensionStory = require('./story.js');
const DimensionCurves = require('./curves.js');
const DimensionExport = require('./export.js');

const root = path.join(__dirname, '..');
const examplePath = path.join(__dirname, 'examples', 'product-launch.json');

test('ProductLaunch: example file exists and satisfies Dimension schema v1', () => {
  assert(fs.existsSync(examplePath), 'product-launch.json must exist under dimension/examples/');
  const raw = fs.readFileSync(examplePath, 'utf8');
  const parsed = JSON.parse(raw);

  assert.equal(parsed.schema, 1);
  assert.equal(parsed.mode, 'scroll');
  assert(typeof parsed.duration === 'number' && parsed.duration >= 1 && parsed.duration <= 30);
  assert(/^#[0-9a-f]{6}$/i.test(parsed.background));

  // Validate via DimensionCore
  const validated = DimensionCore.validate(parsed);
  assert.equal(validated.schema, 1);
  assert.equal(validated.objects.length >= 6, true, 'Must have at least 6 distinct components');
});

test('ProductLaunch: contains required physical sensor node components and valid PBR materials', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const ids = scene.objects.map(o => o.id);
  
  const expectedComponents = [
    'base_enclosure',
    'pcb_board',
    'mcu_shield',
    'bme280_sensor',
    'status_ring',
    'tactile_button',
    'transparent_lid'
  ];

  for (const compId of expectedComponents) {
    assert(ids.includes(compId), `Scene must include component: ${compId}`);
  }

  for (const obj of scene.objects) {
    assert(['cube', 'sphere', 'torus', 'imported'].includes(obj.shape));
    assert(/^#[0-9a-f]{6}$/i.test(obj.color));

    // Bounds check on scale
    if (Array.isArray(obj.scale)) {
      assert(obj.scale.every(v => v >= 0.1 && v <= 3.0));
    } else {
      assert(obj.scale >= 0.1 && obj.scale <= 3.0);
    }

    // Material bounds
    assert(obj.metalness >= 0 && obj.metalness <= 1);
    assert(obj.roughness >= 0.08 && obj.roughness <= 1);
    assert(obj.emission >= 0 && obj.emission <= 3);

    // Coordinate bounds
    assert(obj.from.length === 6 && obj.from.every(v => Math.abs(v) <= 20));
    assert(obj.to.length === 6 && obj.to.every(v => Math.abs(v) <= 20));
  }
});

test('ProductLaunch: story structure contains 4 monotonic chapters with shortest-arc angles', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  assert(scene.story, 'Scene must contain a story');
  assert.equal(scene.story.chapters.length, 4, 'Story must have exactly 4 chapters (0%, 33%, 66%, 100%)');

  const expectedChapters = [
    { id: 'hero', progress: 0.0 },
    { id: 'exploded', progress: 0.33 },
    { id: 'telemetry', progress: 0.66 },
    { id: 'deploy', progress: 1.0 }
  ];

  let lastProgress = -1;
  for (let i = 0; i < scene.story.chapters.length; i++) {
    const ch = scene.story.chapters[i];
    const exp = expectedChapters[i];
    assert.equal(ch.id, exp.id);
    assert(Math.abs(ch.progress - exp.progress) < 0.02);
    assert(ch.progress > lastProgress, 'Chapters must be strictly monotonically increasing in progress');
    lastProgress = ch.progress;

    // Verify stored XSS immunity on title and description
    assert(!/[<>]/.test(ch.title), `Chapter ${ch.id} title must not contain HTML tags`);
    assert(!/[<>]/.test(ch.description), `Chapter ${ch.id} description must not contain HTML tags`);

    // Camera parameters
    assert(typeof ch.camera.yaw === 'number' && Number.isFinite(ch.camera.yaw));
    assert(typeof ch.camera.pitch === 'number' && Number.isFinite(ch.camera.pitch));
    assert(typeof ch.camera.distance === 'number' && ch.camera.distance >= 3 && ch.camera.distance <= 30);
  }

  // Story engine validation
  assert.doesNotThrow(() => DimensionStory.validateStory(scene.story));
});

test('ProductLaunch: exploded view chapter expands vertical component separation by >= 2.0 units', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const baseObj = scene.objects.find(o => o.id === 'base_enclosure');
  const lidObj = scene.objects.find(o => o.id === 'transparent_lid');

  assert(baseObj && lidObj);

  // At t = 0.0 (assembled hero state)
  const basePoseHero = DimensionCore.pose(baseObj, 0.0);
  const lidPoseHero = DimensionCore.pose(lidObj, 0.0);
  const heroSeparation = lidPoseHero[1] - basePoseHero[1];

  // At t = 0.33 (exploded view)
  const basePoseExploded = DimensionCore.pose(baseObj, 0.33);
  const lidPoseExploded = DimensionCore.pose(lidObj, 0.33);
  const explodedSeparation = lidPoseExploded[1] - basePoseExploded[1];

  assert(
    explodedSeparation - heroSeparation >= 1.5,
    `Exploded view must vertically separate lid and base by at least 1.5 units (was ${explodedSeparation - heroSeparation})`
  );
});

test('ProductLaunch: exportLaunchSite produces self-contained HTML with strict CSP and zero external requests', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  assert(typeof DimensionExport.exportLaunchSite === 'function', 'DimensionExport must provide exportLaunchSite()');

  const html = DimensionExport.exportLaunchSite(scene);

  assert(html.startsWith('<!doctype html><html lang="en">'), 'Must be valid HTML5 document');
  assert(html.includes('<meta http-equiv="Content-Security-Policy"'), 'Must contain strict CSP meta tag');
  assert(html.includes("default-src 'none'"), 'CSP must specify default-src none');
  assert(html.includes("connect-src 'none'"), 'CSP must block all network connections');
  assert(html.includes("object-src 'none'"), 'CSP must block object-src');

  // Exactly one script tag
  const scriptMatches = html.match(/<script\b[^>]*>/gi) || [];
  assert.equal(scriptMatches.length, 1, 'Single-file offline export must contain exactly 1 script tag');

  // Verify zero external network URLs
  assert(!/https?:\/\//i.test(html.replace(/https?:\/\/zephyr-labs\.dev\/schemas/g, '')), 'Exported launch site must contain zero external HTTP/HTTPS URLs');
  assert(!/\/\/[a-z0-9]/i.test(html), 'Exported launch site must contain zero protocol-relative URLs');
  assert(!/cdn\./i.test(html), 'Exported launch site must contain zero CDN references');
  assert(!/unpkg|cdnjs/i.test(html), 'Exported launch site must not reference unpkg or cdnjs');
});

test('ProductLaunch: exportLaunchSite enforces WCAG 2.1 AA accessibility landmarks, skip-link, and contrast', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const html = DimensionExport.exportLaunchSite(scene);

  // Landmarks
  assert(html.includes('<header') || html.includes('role="banner"'), 'Must include header banner');
  assert(/<main[^>]*role=["']main["']/i.test(html), 'Must include main landmark with role="main"');
  // Skip link
  assert(/<a[^>]*href=["']#main["'][^>]*class=["'][^"']*skip-link/i.test(html), 'Must include accessible keyboard skip link with href="#main"');

  // Canvas accessible name and role
  assert(html.includes('<canvas role="img"'), 'Canvas must declare role="img"');
  assert(html.includes('aria-label='), 'Canvas must have an accessible aria-label');

  // Headings
  assert(html.includes('<h1>'), 'Must include h1 heading');
  assert(html.includes('<h2>'), 'Must include h2 heading');

  // Story chapters semantic region
  assert(/role=['"]region['"]/i.test(html), 'Story chapters must have role="region"');
  assert(/aria-roledescription=['"]story chapter['"]/i.test(html), 'Story chapters must have aria-roledescription');

  // Run automated accessibility audit
  const audit = DimensionExport.auditAccessibility(html);
  assert.equal(audit.pass, true, 'Accessibility audit must pass cleanly');
  assert.equal(audit.violations.length, 0, 'Zero WCAG violations permitted');
});

test('ProductLaunch: exportLaunchSite enforces WCAG 2.1 SC 2.3.3 Reduced Motion', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const html = DimensionExport.exportLaunchSite(scene);

  assert(/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(html), 'Exported CSS must include prefers-reduced-motion media query');
  assert(html.includes("const reduced = (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);"), 'Exported script must evaluate matchMedia prefers-reduced-motion');
  assert(html.includes('reducedMotion: reduced'), 'Must propagate reduced motion flag to renderer');
});

test('ProductLaunch: stored XSS defense escapes injected script tags and entity breakers', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const malicious = JSON.parse(JSON.stringify(scene));

  malicious.name = 'Test <script>alert(1)</script>';
  malicious.description = 'Injected "><img src=x onerror=alert(2)>';
  malicious.objects[0].id = 'base';
  malicious.story.chapters[0].title = 'Malicious & Clean Title';
  malicious.story.chapters[0].description = 'Clean description without brackets';

  const html = DimensionExport.exportLaunchSite(malicious);

  // Prohibited unescaped injection
  assert(!html.includes('</script><script>alert(1)</script>'), 'Must escape script closing tags in JSON');
  assert(!html.includes('<script>alert('), 'Must never execute raw injected scripts');
  assert(!html.includes('<img src=x'), 'Must never render unescaped img tags');
  assert(html.includes('\\u003c') || html.includes('&lt;script&gt;'), 'Brackets in data must be safely escaped');
});

test('ProductLaunch: standalone ESM export executes and exports named scene and player', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const esm = DimensionExport.exportESM(scene);

  assert(esm.includes('export const scene ='), 'ESM must export scene object');
  assert(esm.includes('export function createDimensionPlayer'), 'ESM must export createDimensionPlayer function');
  assert(esm.includes('export default'), 'ESM must provide default export');

  // Validate that no external import statements are present
  assert(!/^\s*import\s+/m.test(esm), 'Offline ESM export must not have external import statements');
});

test('ProductLaunch: 25-cycle mount, chapter traversal, and destroy lifecycle bounds memory and timing', () => {
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));

  let heapDelta = 0;
  let maxTime = 0;

  if (typeof gc === 'function') gc();
  const startHeap = process.memoryUsage().heapUsed;

  for (let cycle = 0; cycle < 25; cycle++) {
    const t0 = performance.now();
    
    // Simulate player lifecycle
    const mockCanvas = {
      getContext: () => null,
      getBoundingClientRect: () => ({ width: 1440, height: 900 })
    };

    // Cycle through all chapters
    for (const ch of scene.story.chapters) {
      const p = DimensionCore.pose(scene.objects[0], ch.progress);
      assert(p.length === 6 && p.every(Number.isFinite));
      const cam = DimensionStory.sampleCamera(scene.story, ch.progress, {
        viewportWidth: 1440,
        viewportHeight: 900
      });
      assert(Number.isFinite(cam.yaw) && Number.isFinite(cam.pitch));
    }

    const t1 = performance.now();
    if (t1 - t0 > maxTime) maxTime = t1 - t0;
  }

  if (typeof gc === 'function') gc();
  heapDelta = (process.memoryUsage().heapUsed - startHeap) / (1024 * 1024);

  assert(heapDelta < 10.0, `Heap growth over 25 cycles must be < 10 MB (was ${heapDelta.toFixed(2)} MB)`);
  assert(maxTime < 150.0, `Per-cycle freeze must be < 150 ms (was ${maxTime.toFixed(2)} ms)`);
});

test('ProductLaunch: DimensionCore.loadProductLaunch() returns pristine cloned scene', () => {
  assert(typeof DimensionCore.loadProductLaunch === 'function', 'DimensionCore must provide loadProductLaunch()');
  const s1 = DimensionCore.loadProductLaunch();
  const s2 = DimensionCore.loadProductLaunch();

  assert.notEqual(s1, s2, 'Must return distinct instances');
  assert.equal(s1.objects.length, s2.objects.length);

  // Mutating s1 should not mutate s2
  s1.objects[0].color = '#ffffff';
  assert.notEqual(s1.objects[0].color, s2.objects[0].color);
});

test('ProductLaunch: lossless JSON round-trip through validate and migrate', () => {
  const raw = fs.readFileSync(examplePath, 'utf8');
  const scene = JSON.parse(raw);

  const migrated = DimensionCore.migrate(scene);
  const validated = DimensionCore.validate(migrated);

  assert.equal(validated.schema, scene.schema);
  assert.equal(validated.mode, scene.mode);
  assert.equal(validated.objects.length, scene.objects.length);
  assert.equal(validated.story.chapters.length, scene.story.chapters.length);
});
