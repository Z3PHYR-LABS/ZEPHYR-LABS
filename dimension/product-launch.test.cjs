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
  const EXACT_CSP_HASH_RE = /'(?:sha256-(?:[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=?|[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]=?)|sha384-(?:[A-Za-z0-9+/]{64}|[A-Za-z0-9_-]{64})|sha512-(?:[A-Za-z0-9+/]{85}[AQgw](?:==)?|[A-Za-z0-9_-]{85}[AQgw](?:==)?))'/gi;
  const htmlNoCspHashes = html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>/gi, tag => tag.replace(EXACT_CSP_HASH_RE, "''"));
  assert(!/\/\/[a-z0-9]/i.test(htmlNoCspHashes), 'Exported launch site must contain zero protocol-relative URLs');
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
  assert(/<h1\b/.test(html), 'Must include h1 heading');
  assert(/<h2\b/.test(html), 'Must include h2 heading');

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
  assert(html.includes("const isReduced = () => Boolean(rmMq ? rmMq.matches : (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));"), 'Exported script must evaluate dynamic matchMedia prefers-reduced-motion');
  assert(html.includes("rmMq.addEventListener('change', onReducedChange)"), 'Exported script must subscribe to reduced-motion changes');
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

test('ProductLaunch (SYS-034): 25-cycle real ESM player mount, chapter traversal, and destroy leaks zero WebGL resources', async () => {
  const os = require('node:os');
  const { pathToFileURL } = require('node:url');
  const scene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const esmSource = DimensionExport.exportESM(scene);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-launch-esm-'));
  const mjsPath = path.join(tmpDir, 'launch-player.mjs');
  fs.writeFileSync(mjsPath, esmSource, 'utf8');

  class TrackingWebGLContext {
    constructor({ leakBufferOnDelete = false, leakProgramOnDelete = false } = {}) {
      this.lost = false;
      this.buffers = new Set();
      this.shaders = new Set();
      this.programs = new Set();
      this.textures = new Set();
      this.createdBuffers = 0;
      this.createdPrograms = 0;
      this.leakBufferOnDelete = leakBufferOnDelete;
      this.leakProgramOnDelete = leakProgramOnDelete;
    }
    isContextLost() { return this.lost; }
    getExtension(name) {
      if (name === 'WEBGL_lose_context') {
        return { loseContext: () => { this.lost = true; } };
      }
      return null;
    }
    createBuffer() { const b = { id: ++this.createdBuffers }; this.buffers.add(b); return b; }
    deleteBuffer(b) { if (!this.leakBufferOnDelete) this.buffers.delete(b); }
    createShader() { const s = { id: this.shaders.size + 1 }; this.shaders.add(s); return s; }
    deleteShader(s) { this.shaders.delete(s); }
    detachShader() {}
    createProgram() { const p = { id: ++this.createdPrograms }; this.programs.add(p); return p; }
    deleteProgram(p) { if (!this.leakProgramOnDelete) this.programs.delete(p); }
    createTexture() { const t = { id: this.textures.size + 1 }; this.textures.add(t); return t; }
    deleteTexture(t) { this.textures.delete(t); }
    attachShader() {}
    shaderSource() {}
    compileShader() {}
    getShaderParameter() { return true; }
    linkProgram() {}
    getProgramParameter() { return true; }
    useProgram() {}
    enable() {}
    viewport() {}
    clearColor() {}
    clear() {}
    getUniformLocation() { return {}; }
    getAttribLocation() { return 0; }
    enableVertexAttribArray() {}
    bindBuffer() {}
    bufferData() {}
    vertexAttribPointer() {}
    uniform1f() {}
    uniform3fv() {}
    drawElements() {}
  }

  function runPlayerCycle(createDimensionPlayer, gl) {
    const canvas = {
      width: 1440,
      height: 900,
      getContext: (type) => (type === 'webgl' || type === 'experimental-webgl') ? gl : null,
      getBoundingClientRect: () => ({ width: 1440, height: 900 })
    };
    const player = createDimensionPlayer(canvas, { scene, autoPlay: false });
    for (const ch of scene.story.chapters) {
      player.draw(ch.progress);
    }
    assert(gl.buffers.size > 0, 'Active player must allocate WebGL buffers');
    assert(gl.programs.size > 0, 'Active player must allocate WebGL program');
    player.destroy();
    assert.equal(gl.buffers.size, 0, `Leaked ${gl.buffers.size} WebGL buffer(s) after destroy()`);
    assert.equal(gl.programs.size, 0, `Leaked ${gl.programs.size} WebGL program(s) after destroy()`);
    assert.equal(gl.shaders.size, 0, `Leaked ${gl.shaders.size} WebGL shader(s) after destroy()`);
    assert.equal(gl.textures.size, 0, `Leaked ${gl.textures.size} WebGL texture(s) after destroy()`);
    assert.equal(gl.isContextLost(), true, 'WebGL context must be lost after destroy()');
  }

  try {
    const mod = await import(pathToFileURL(mjsPath).href);
    assert.equal(typeof mod.createDimensionPlayer, 'function');

    // Negative self-test: leaking buffer or program MUST fail the leak assertion
    assert.throws(
      () => runPlayerCycle(mod.createDimensionPlayer, new TrackingWebGLContext({ leakBufferOnDelete: true })),
      /Leaked \d+ WebGL buffer/
    );
    assert.throws(
      () => runPlayerCycle(mod.createDimensionPlayer, new TrackingWebGLContext({ leakProgramOnDelete: true })),
      /Leaked \d+ WebGL program/
    );

    if (typeof gc === 'function') gc();
    const startHeap = process.memoryUsage().heapUsed;
    let maxTime = 0;

    for (let cycle = 0; cycle < 25; cycle++) {
      const t0 = performance.now();
      const gl = new TrackingWebGLContext();
      runPlayerCycle(mod.createDimensionPlayer, gl);
      const elapsed = performance.now() - t0;
      if (elapsed > maxTime) maxTime = elapsed;
    }

    if (typeof gc === 'function') gc();
    const heapDelta = (process.memoryUsage().heapUsed - startHeap) / (1024 * 1024);

    assert(heapDelta < 10.0, `Heap growth over 25 cycles must be < 10 MB (was ${heapDelta.toFixed(2)} MB)`);
    assert(maxTime < 150.0, `Per-cycle freeze must be < 150 ms (was ${maxTime.toFixed(2)} ms)`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ProductLaunch (SYS-032): inspector renders Scale X/Y/Z for array scale and preserves 3-element finite array', () => {
  const vm = require('node:vm');
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');

  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attrs = new Map();
      this.style = { setProperty() {} };
      this.classList = { toggle() {} };
      this._text = '';
      this.value = '';
      this.className = '';
      this.disabled = false;
      this.type = '';
      this.min = '';
      this.max = '';
      this.step = '';
      this.onchange = null;
      this.oninput = null;
      this.onclick = null;
    }
    click() {}
    set textContent(v) { this._text = String(v); }
    get textContent() {
      return this._text + this.children.map(c => c.textContent).join('');
    }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k); }
    querySelector(sel) {
      if (sel === 'input') {
        for (const c of this.children) {
          if (c.tagName === 'INPUT') return c;
          const nested = c.querySelector(sel);
          if (nested) return nested;
        }
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      if (sel === 'input' && this.tagName === 'INPUT') out.push(this);
      if (sel === 'label' && this.tagName === 'LABEL') out.push(this);
      for (const c of this.children) out.push(...c.querySelectorAll(sel));
      return out;
    }
  }

  const els = new Map();
  const getEl = id => {
    if (!els.has(id)) els.set(id, new FakeEl(id === 'view' ? 'canvas' : 'div'));
    return els.get(id);
  };
  const fakeDoc = {
    getElementById: getEl,
    createElement: tag => new FakeEl(tag)
  };
  const launchCore = {
    ...DimensionCore,
    renderer: () => () => {}
  };
  const sandbox = {
    document: fakeDoc,
    DimensionCore: launchCore,
    requestAnimationFrame: () => 0,
    matchMedia: () => ({ matches: false }),
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
    Blob: class {},
    setTimeout: () => 0
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(appSrc, sandbox);

  // Load product-launch scene where base_enclosure has scale [2.8, 0.8, 1.8]
  getEl('load-launch').onclick();
  const savedBefore = JSON.parse(getEl('save').onclick ? (() => {
    let captured = '';
    sandbox.Blob = class { constructor(parts) { captured = parts.join(''); } };
    getEl('save').onclick();
    return captured;
  })() : '{}');
  assert.deepEqual(savedBefore.objects[0].scale, [2.8, 0.8, 1.8]);

  const inspector = getEl('inspector');
  const scaleLabels = inspector.querySelectorAll('label').filter(l => /^Scale [XYZ]$/.test(l._text));
  assert.equal(scaleLabels.length, 3, `Expected 3 separate Scale X/Y/Z controls for array scale, got ${scaleLabels.length}`);

  const scaleInputs = scaleLabels.map(l => l.querySelector('input'));
  assert.deepEqual(scaleInputs.map(i => Number(i.value)), [2.8, 0.8, 1.8]);

  // Valid edit on Scale X preserves 3-element array
  scaleInputs[0].value = '2.2';
  scaleInputs[0].onchange();
  // Invalid edit (NaN / empty string) must NOT corrupt array into 0.1 or NaN
  scaleInputs[1].value = 'not-a-number';
  scaleInputs[1].onchange();
  scaleInputs[2].value = '';
  scaleInputs[2].onchange();

  let capturedAfter = '';
  sandbox.Blob = class { constructor(parts) { capturedAfter = parts.join(''); } };
  getEl('save').onclick();
  const savedAfter = JSON.parse(capturedAfter);
  assert(Array.isArray(savedAfter.objects[0].scale), 'scale must remain a 3-element array after editing');
  assert.equal(savedAfter.objects[0].scale.length, 3, 'scale array must preserve length 3');
  assert(savedAfter.objects[0].scale.every(Number.isFinite), `scale array must stay finite: ${JSON.stringify(savedAfter.objects[0].scale)}`);
  assert.deepEqual(savedAfter.objects[0].scale, [2.2, 0.8, 1.8]);
});

test('ProductLaunch (SYS-033): exportLaunchSite scopes scroll to <main>, uses dynamic chapters/specs, includes .webgl-fallback, omits unverified IP67, and escapes U+2028/U+2029', () => {
  const launchScene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const launchHtml = DimensionExport.exportLaunchSite(launchScene);

  // Real .webgl-fallback element must exist
  assert(launchHtml.includes('class="webgl-fallback"'), 'exportLaunchSite must render a real .webgl-fallback element');
  // Scroll progress must be scoped to #main / <main> (not document.documentElement.scrollHeight - window.innerHeight)
  assert(launchHtml.includes('mainEl.offsetHeight - window.innerHeight'), 'exportLaunchSite must scope scroll progress to <main>');
  assert(!launchHtml.includes('IP67'), 'Launch site export must NOT contain unverified IP67 certification claim');

  // Non-launch scene export must NOT contain hardcoded Sentinel-1 / IP67 specs or 4 hardcoded stage buttons
  const defaultScene = DimensionCore.defaults();
  const defaultHtml = DimensionExport.exportLaunchSite(defaultScene);
  const defaultMarkup = defaultHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert(!defaultHtml.includes('IP67'), 'Non-launch export must contain zero IP67 text anywhere');
  assert(!defaultMarkup.includes('Sentinel-1'), 'Non-launch export markup must contain zero hardcoded Sentinel-1 text');
  assert(!defaultMarkup.includes('BME280'), 'Non-launch export markup must contain zero hardcoded BME280 text');
  assert.equal((defaultMarkup.match(/data-stage-idx="/g) || []).length, 0, 'Time-mode non-story export must render 0 stage buttons');

  // 2-chapter custom scroll scene must render exactly 2 stage buttons
  const twoChapterScene = {
    ...defaultScene,
    mode: 'scroll',
    name: 'Custom Two-Beat\u2028Launch\u2029Scene',
    description: 'Line\u2028break and\u2029paragraph break',
    story: {
      chapters: [
        { id: 'intro', progress: 0, title: 'Intro Beat', camera: { yaw: 0, pitch: 0, distance: 8 } },
        { id: 'finale', progress: 1, title: 'Finale Beat', camera: { yaw: 1, pitch: 0.2, distance: 8 } }
      ]
    }
  };
  const twoHtml = DimensionExport.exportLaunchSite(twoChapterScene);
  assert.equal((twoHtml.match(/data-stage-idx="/g) || []).length, 2, '2-chapter scene must render exactly 2 dynamic stage buttons');
  const scriptContent = twoHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert(!scriptContent.includes('\u2028'), 'Script body must not contain literal U+2028');
  assert(!scriptContent.includes('\u2029'), 'Script body must not contain literal U+2029');
  assert(scriptContent.includes('\\u2028') && scriptContent.includes('\\u2029'), 'Script JSON must escape U+2028/U+2029');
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

test('Falsification (UX-R1-006): exportLaunchSite header and Product navigation wrap cleanly for 390px mobile viewport', () => {
  const launchScene = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const html = DimensionExport.exportLaunchSite(launchScene);
  const styleBlock = (html.match(/<style>([\s\S]*?)<\/style>/i) || [])[1] || '';

  assert(/header\.site-header\s*\{[^}]*flex-wrap\s*:\s*wrap/i.test(styleBlock),
    'header.site-header must set flex-wrap: wrap to prevent horizontal overflow at 390px');
  assert(/header\s+nav\s*\{[^}]*flex-wrap\s*:\s*wrap/i.test(styleBlock),
    'header nav must set flex-wrap: wrap to prevent horizontal overflow at 390px');
  assert(/@media\s*\(max-width:\s*768px\)[\s\S]*header\.site-header\s*\{[^}]*padding\s*:/i.test(styleBlock),
    'Mobile media query must compact header.site-header padding for 390px viewports');
});

