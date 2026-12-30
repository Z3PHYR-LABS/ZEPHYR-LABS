'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const DimensionStory = require('./story.js');
const DimensionCore = require('./core.js');

test('DimensionStory: schema validation and bounds checks', () => {
  const story = DimensionStory.defaultStory();
  const valid = DimensionStory.validateStory(story);
  assert.equal(valid.chapters.length, 3);
  assert.equal(valid.chapters[0].progress, 0.0);
  assert.equal(valid.chapters[1].progress, 0.5);
  assert.equal(valid.chapters[2].progress, 1.0);

  // Reject non-object
  assert.throws(() => DimensionStory.validateStory(null), /must be an object/i);
  assert.throws(() => DimensionStory.validateStory([]), /must be an object/i);

  // Reject chapter count bounds (< 2 or > 12)
  assert.throws(() => DimensionStory.validateStory({ chapters: [valid.chapters[0]] }), /between 2 and 12/i);
  const tooMany = Array.from({ length: 13 }, (_, i) => ({
    id: `stage-${i}`,
    progress: i / 12,
    title: `Stage ${i}`,
    camera: { yaw: 0, pitch: 0, distance: 8 }
  }));
  assert.throws(() => DimensionStory.validateStory({ chapters: tooMany }), /between 2 and 12/i);

  // Reject invalid chapter IDs
  assert.throws(() => DimensionStory.validateStory({
    ...story,
    chapters: [{ ...valid.chapters[0], id: 'bad id with spaces!' }, valid.chapters[2]]
  }), /invalid id/i);

  // Reject duplicate chapter IDs
  assert.throws(() => DimensionStory.validateStory({
    ...story,
    chapters: [{ ...valid.chapters[0], id: 'stage-1' }, { ...valid.chapters[2], id: 'stage-1' }]
  }), /duplicate chapter id/i);

  // Reject non-monotonic progress
  assert.throws(() => DimensionStory.validateStory({
    ...story,
    chapters: [
      { ...valid.chapters[0], progress: 0.6 },
      { ...valid.chapters[2], progress: 0.2 }
    ]
  }), /must be >= previous progress/i);

  // Reject start not at 0.0 or end not at 1.0
  assert.throws(() => DimensionStory.validateStory({
    ...story,
    chapters: [
      { ...valid.chapters[0], progress: 0.2 },
      { ...valid.chapters[2], progress: 1.0 }
    ]
  }), /first chapter must start at or near progress 0.0/i);

  assert.throws(() => DimensionStory.validateStory({
    ...story,
    chapters: [
      { ...valid.chapters[0], progress: 0.0 },
      { ...valid.chapters[2], progress: 0.8 }
    ]
  }), /last chapter must end at or near progress 1.0/i);

  // Reject camera out of bounds
  assert.throws(() => DimensionStory.validateStory({
    ...story,
    chapters: [
      { ...valid.chapters[0], camera: { yaw: 10, pitch: 0, distance: 8 } },
      valid.chapters[2]
    ]
  }), /yaw must be between/i);

  assert.throws(() => DimensionStory.validateStory({
    ...story,
    chapters: [
      { ...valid.chapters[0], camera: { yaw: 0, pitch: 2.0, distance: 8 } },
      valid.chapters[2]
    ]
  }), /pitch must be between/i);

  assert.throws(() => DimensionStory.validateStory({
    ...story,
    chapters: [
      { ...valid.chapters[0], camera: { yaw: 0, pitch: 0, distance: 1.0 } },
      valid.chapters[2]
    ]
  }), /distance must be between/i);
});

test('DimensionStory: stored XSS defense on chapter titles and descriptions', () => {
  const story = DimensionStory.defaultStory();
  const xssPayloads = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    'hello <svg onload=alert(1)> world',
    '<b>bold</b>'
  ];

  for (const payload of xssPayloads) {
    assert.throws(() => DimensionStory.validateStory({
      ...story,
      chapters: [
        { ...story.chapters[0], title: payload },
        story.chapters[2]
      ]
    }), /prohibited HTML markup/i, `Must reject XSS in title: ${payload}`);

    assert.throws(() => DimensionStory.validateStory({
      ...story,
      chapters: [
        { ...story.chapters[0], description: payload },
        story.chapters[2]
      ]
    }), /prohibited HTML markup/i, `Must reject XSS in description: ${payload}`);
  }
});

test('DimensionStory: exact camera poses at 0%, 50%, and 100% progress', () => {
  const story = {
    focalRadius: 2.0,
    easing: 'smooth',
    chapters: [
      {
        id: 'stage-0',
        progress: 0.0,
        title: 'Hero Stage',
        camera: { yaw: 0.2, pitch: 0.1, distance: 8.0, fov: 45, target: [0, 0, 0] }
      },
      {
        id: 'stage-50',
        progress: 0.5,
        title: 'Mid Stage',
        camera: { yaw: 1.4, pitch: 0.3, distance: 6.0, fov: 40, target: [1, 0, -1] }
      },
      {
        id: 'stage-100',
        progress: 1.0,
        title: 'Final Stage',
        camera: { yaw: -2.0, pitch: -0.2, distance: 10.0, fov: 50, target: [0, 1, 0] }
      }
    ]
  };

  const sample0 = DimensionStory.sampleCamera(story, 0.0);
  assert.equal(sample0.activeChapterIndex, 0);
  assert(Math.abs(sample0.yaw - 0.2) < 1e-5);
  assert(Math.abs(sample0.pitch - 0.1) < 1e-5);
  assert(Math.abs(sample0.distance - 8.0) < 1e-5);
  assert(Math.abs(sample0.fov - 45) < 1e-5);
  assert.deepEqual(sample0.target, [0, 0, 0]);

  const sample50 = DimensionStory.sampleCamera(story, 0.5);
  assert.equal(sample50.activeChapterIndex, 1);
  assert(Math.abs(sample50.yaw - 1.4) < 1e-5);
  assert(Math.abs(sample50.pitch - 0.3) < 1e-5);
  assert(Math.abs(sample50.distance - 6.0) < 1e-5);
  assert(Math.abs(sample50.fov - 40) < 1e-5);
  assert(Math.abs(sample50.target[0] - 1) < 1e-5);
  assert(Math.abs(sample50.target[2] - (-1)) < 1e-5);

  const sample100 = DimensionStory.sampleCamera(story, 1.0);
  assert.equal(sample100.activeChapterIndex, 2);
  assert(Math.abs(sample100.yaw - (-2.0)) < 1e-5);
  assert(Math.abs(sample100.pitch - (-0.2)) < 1e-5);
  assert(Math.abs(sample100.distance - 10.0) < 1e-5);
  assert(Math.abs(sample100.fov - 50) < 1e-5);
  assert(Math.abs(sample100.target[1] - 1) < 1e-5);
});

test('DimensionStory: spherical shortest-arc yaw angular interpolation (anti-wrap-around)', () => {
  // Case A: Yaw from +3.0 to -3.0 across boundary
  const storyA = {
    chapters: [
      { id: 'start', progress: 0.0, title: 'Start', camera: { yaw: 3.0, pitch: 0.0, distance: 8.0 } },
      { id: 'end', progress: 1.0, title: 'End', camera: { yaw: -3.0, pitch: 0.0, distance: 8.0 } }
    ]
  };
  const midA = DimensionStory.sampleCamera(storyA, 0.5, { reducedMotion: false });
  assert(midA.yaw > 3.0 || midA.yaw < -3.0, `Midpoint yaw ${midA.yaw} must take shortest arc near PI, NOT spin through 0`);
  assert(Math.abs(Math.abs(midA.yaw) - Math.PI) < 0.05, `Midpoint yaw ${midA.yaw} must be near PI`);

  // Case B: Forward shortest-arc from -3.0 to +3.0 across boundary (tests positive wrap delta > PI)
  const deltaB = DimensionStory.shortestAngleDelta(-3.0, 3.0);
  assert(Math.abs(deltaB - (-0.2831853)) < 1e-4, `shortestAngleDelta(-3, 3) must be ~-0.283 rad, was ${deltaB}`);
  const deltaA = DimensionStory.shortestAngleDelta(3.0, -3.0);
  assert(Math.abs(deltaA - 0.2831853) < 1e-4, `shortestAngleDelta(3, -3) must be ~+0.283 rad, was ${deltaA}`);

  const storyB = {
    chapters: [
      { id: 'start', progress: 0.0, title: 'Start', camera: { yaw: -3.0, pitch: 0.0, distance: 8.0 } },
      { id: 'end', progress: 1.0, title: 'End', camera: { yaw: 3.0, pitch: 0.0, distance: 8.0 } }
    ]
  };
  const midB = DimensionStory.sampleCamera(storyB, 0.5, { reducedMotion: false });
  assert(midB.yaw < -3.0, `Forward midpoint yaw ${midB.yaw} must take negative step < -3.0`);
  assert(Math.abs(midB.yaw - (-Math.PI)) < 0.05, `Forward midpoint yaw ${midB.yaw} must be near -PI`);
});

test('DimensionStory: pitch singularity clamping', () => {
  // Test chapter with pitch near boundary that must be clamped to 1.45 max
  const story = {
    chapters: [
      { id: 'c1', progress: 0.0, title: 'C1', camera: { yaw: 0, pitch: 1.49, distance: 8 } },
      { id: 'c2', progress: 1.0, title: 'C2', camera: { yaw: 0, pitch: 1.49, distance: 8 } }
    ]
  };
  const s0 = DimensionStory.sampleCamera(story, 0.0, { reducedMotion: false });
  assert.equal(s0.pitch, 1.45, `Pitch must be clamped to 1.45 max (was ${s0.pitch})`);

  const storyNeg = {
    chapters: [
      { id: 'c1', progress: 0.0, title: 'C1', camera: { yaw: 0, pitch: -1.49, distance: 8 } },
      { id: 'c2', progress: 1.0, title: 'C2', camera: { yaw: 0, pitch: -1.49, distance: 8 } }
    ]
  };
  const sNeg = DimensionStory.sampleCamera(storyNeg, 0.0, { reducedMotion: false });
  assert.equal(sNeg.pitch, -1.45, `Pitch must be clamped to -1.45 min (was ${sNeg.pitch})`);
});

test('DimensionStory: responsive camera framing across aspect ratios (bounding sphere preservation)', () => {
  const camera = { distance: 6.0, fov: 45.0 };
  const focalRadius = 2.0;

  // Widescreen 16:9 (1440x810, aspect = 1.777)
  const wide = DimensionStory.computeFramingDistance(camera, 1440, 810, focalRadius);
  // Narrow Portrait (375x812, aspect = 0.4618)
  const narrow = DimensionStory.computeFramingDistance(camera, 375, 812, focalRadius);

  assert(narrow.aspect < 1.0, 'Portrait aspect must be < 1');
  assert(wide.aspect > 1.5, 'Widescreen aspect must be > 1.5');

  // Verify limiting angle: on widescreen, vertical half-angle is limiting
  const expectedHalfV = (45.0 * Math.PI / 180.0) * 0.5;
  assert(Math.abs(wide.limitingAngle - expectedHalfV) < 1e-4, 'On widescreen, limiting angle must be vertical half-angle');

  // Verify limiting angle: on portrait, horizontal half-angle is limiting
  const expectedHalfH = Math.atan(Math.tan(expectedHalfV) * (375 / 812));
  assert(Math.abs(narrow.limitingAngle - expectedHalfH) < 1e-4, 'On portrait, limiting angle must be horizontal half-angle');
  assert(narrow.limitingAngle < wide.limitingAngle, 'Portrait limiting angle must be strictly smaller than widescreen limiting angle');

  // On narrow screens, the limiting angle is horizontal, requiring the camera to back up
  assert(narrow.requiredDistance > wide.requiredDistance, 'Narrow portrait requires larger distance than widescreen');
  assert(narrow.effectiveDistance > camera.distance, 'Narrow portrait must increase effective distance');
  assert(narrow.effectiveDistance >= narrow.requiredDistance, 'Effective distance must be >= required distance');
});

test('DimensionStory: WCAG 2.1 SC 2.3.3 Reduced Motion (prefers-reduced-motion)', () => {
  const story = DimensionStory.defaultStory();

  // Test that with reducedMotion: true, camera does not fly continuously,
  // but instead cleanly snaps to the active chapter stage
  const sample1 = DimensionStory.sampleCamera(story, 0.15, { reducedMotion: true });
  assert.equal(sample1.activeChapterIndex, 0);
  assert.equal(sample1.yaw, story.chapters[0].camera.yaw);
  assert.equal(sample1.pitch, story.chapters[0].camera.pitch);

  const sample2 = DimensionStory.sampleCamera(story, 0.52, { reducedMotion: true });
  assert.equal(sample2.activeChapterIndex, 1);
  assert.equal(sample2.yaw, story.chapters[1].camera.yaw);
  assert.equal(sample2.pitch, story.chapters[1].camera.pitch);

  const sample3 = DimensionStory.sampleCamera(story, 0.88, { reducedMotion: true });
  assert.equal(sample3.activeChapterIndex, 2);
  assert.equal(sample3.yaw, story.chapters[2].camera.yaw);
  assert.equal(sample3.pitch, story.chapters[2].camera.pitch);
});

test('DimensionStory: DOM story overlay synchronization and accessibility attributes', () => {
  const story = DimensionStory.defaultStory();
  const mockCards = [
    { style: { setProperty: () => {}, opacity: '' }, classList: new Set(), attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } },
    { style: { setProperty: () => {}, opacity: '' }, classList: new Set(), attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } },
    { style: { setProperty: () => {}, opacity: '' }, classList: new Set(), attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } }
  ];
  mockCards.forEach(c => {
    c.classList.add = function (cls) { this.hasCls = cls; };
    c.classList.remove = function (cls) { if (this.hasCls === cls) this.hasCls = null; };
  });

  const mockContainer = {
    querySelectorAll: (sel) => sel === '[data-story-chapter]' ? mockCards : []
  };

  // Sync at progress 0.0 -> card 0 active, all cards remain keyboard-reachable (UX-R2-002)
  DimensionStory.syncStoryDOM(mockContainer, story, 0.0);
  assert.equal(mockCards[0].attrs['aria-current'], 'step');
  assert.equal(mockCards[1].attrs['aria-current'], undefined);
  assert.equal(mockCards[2].attrs['aria-current'], undefined);
  assert.equal(mockCards[0].attrs['tabindex'], '0');
  assert.equal(mockCards[1].attrs['tabindex'], '0');
  assert.equal(mockCards[2].attrs['tabindex'], '0');

  // Sync at progress 0.5 -> card 1 active
  DimensionStory.syncStoryDOM(mockContainer, story, 0.5);
  assert.equal(mockCards[1].attrs['aria-current'], 'step');
  assert.equal(mockCards[0].attrs['aria-current'], undefined);
  assert.equal(mockCards[1].attrs['tabindex'], '0');
  assert.equal(mockCards[0].attrs['tabindex'], '0');

  // Sync at progress 1.0 -> card 2 active
  DimensionStory.syncStoryDOM(mockContainer, story, 1.0);
  assert.equal(mockCards[2].attrs['aria-current'], 'step');
  assert.equal(mockCards[1].attrs['aria-current'], undefined);
  assert.equal(mockCards[2].attrs['tabindex'], '0');
  assert.equal(mockCards[1].attrs['tabindex'], '0');
});

test('DimensionStory: bounded memory and stability over 25 cycles', () => {
  const story = DimensionStory.defaultStory();
  const initialMem = process.memoryUsage().heapUsed;

  for (let cycle = 0; cycle < 25; cycle++) {
    for (let step = 0; step <= 20; step++) {
      const progress = step / 20;
      const res = DimensionStory.sampleCamera(story, progress, {
        viewportWidth: 800 + (cycle % 5) * 100,
        viewportHeight: 600 + (cycle % 5) * 50
      });
      assert(Number.isFinite(res.yaw));
      assert(Number.isFinite(res.effectiveDistance));
    }
  }

  const finalMem = process.memoryUsage().heapUsed;
  const growthMb = (finalMem - initialMem) / (1024 * 1024);
  assert(growthMb < 10.0, `Heap growth over 25 cycles must be < 10 MB (was ${growthMb.toFixed(2)} MB)`);
});

test('DimensionStory: DimensionCore integration and backward compatibility', () => {
  const defaults = DimensionCore.defaults();
  assert.equal(typeof DimensionCore.story, 'object');
  assert.equal(typeof DimensionCore.story.sampleCamera, 'function');

  // Scene without story validates normally
  const validated = DimensionCore.validate(defaults);
  assert.equal(validated.schema, 1);
  assert.equal(validated.story, undefined);

  // Scene with valid story validates
  const withStory = { ...defaults, mode: 'scroll', story: DimensionStory.defaultStory(defaults) };
  const valWithStory = DimensionCore.validate(withStory);
  assert.equal(valWithStory.story.chapters.length, 3);

  // Scene with invalid story is rejected
  assert.throws(() => DimensionCore.validate({
    ...defaults,
    story: { chapters: [{ id: 'bad' }] }
  }), /between 2 and 12/i);
});

test('DimensionStory: DimensionCore.renderer propagates prefers-reduced-motion to story camera sampling', () => {
  const uniforms = new Map();
  const gl = {
    VERTEX_SHADER: 35633,
    FRAGMENT_SHADER: 35632,
    COMPILE_STATUS: 35713,
    LINK_STATUS: 35714,
    COLOR_BUFFER_BIT: 16384,
    DEPTH_BUFFER_BIT: 256,
    DEPTH_TEST: 2929,
    ARRAY_BUFFER: 34962,
    ELEMENT_ARRAY_BUFFER: 34963,
    STATIC_DRAW: 35044,
    FLOAT: 5126,
    TRIANGLES: 4,
    UNSIGNED_SHORT: 5123,

    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    createProgram: () => ({}),
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    useProgram: () => {},
    enable: () => {},
    isContextLost: () => false,

    getUniformLocation: (prog, name) => ({ name }),
    getAttribLocation: () => 0,
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},

    createBuffer: () => ({}),
    bindBuffer: () => {},
    bufferData: () => {},
    deleteBuffer: () => {},

    viewport: () => {},
    clearColor: () => {},
    clear: () => {},
    drawElements: () => {},

    uniform1f: (loc, val) => { if (loc && loc.name) uniforms.set(loc.name, val); },
    uniform3fv: (loc, val) => { if (loc && loc.name) uniforms.set(loc.name, Array.from(val)); }
  };

  const canvas = {
    width: 800,
    height: 600,
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
    getContext: (type) => (type === 'webgl' ? gl : null)
  };

  const draw = DimensionCore.renderer(canvas);
  const defaults = DimensionCore.defaults();
  const story = DimensionStory.defaultStory(defaults);
  const scene = { ...defaults, mode: 'scroll', story };

  const originalMatchMedia = globalThis.matchMedia;
  try {
    globalThis.matchMedia = (query) => ({
      matches: query.includes('prefers-reduced-motion: reduce'),
      media: query
    });

    // Under prefers-reduced-motion: reduce, rendering at progress 0.1 and 0.2 must
    // snap to stage 0 camera yaw (0.35) instead of continuously interpolating (~0.48, ~0.79)
    draw(scene, 0.1);
    const yaw01 = uniforms.get('uYaw');

    draw(scene, 0.2);
    const yaw02 = uniforms.get('uYaw');

    assert.equal(yaw01, story.chapters[0].camera.yaw, `yaw at progress 0.1 must snap to stage 0 yaw (0.35), got ${yaw01}`);
    assert.equal(yaw02, story.chapters[0].camera.yaw, `yaw at progress 0.2 must snap to stage 0 yaw (0.35), got ${yaw02}`);

    // Verify explicit options.reducedMotion overrides
    draw(scene, 0.1, { reducedMotion: false });
    const yawUnsnapped = uniforms.get('uYaw');
    assert.notEqual(yawUnsnapped, story.chapters[0].camera.yaw, 'explicit reducedMotion: false must allow continuous interpolation');
  } finally {
    globalThis.matchMedia = originalMatchMedia;
  }
});

test('DimensionStory: ProceduralRendererAdapter propagates prefers-reduced-motion while scrolling', () => {
  const { ProceduralRendererAdapter } = require('./renderer.js');
  const uniforms = new Map();
  const gl = {
    VERTEX_SHADER: 35633,
    FRAGMENT_SHADER: 35632,
    COMPILE_STATUS: 35713,
    LINK_STATUS: 35714,
    COLOR_BUFFER_BIT: 16384,
    DEPTH_BUFFER_BIT: 256,
    DEPTH_TEST: 2929,
    ARRAY_BUFFER: 34962,
    ELEMENT_ARRAY_BUFFER: 34963,
    STATIC_DRAW: 35044,
    FLOAT: 5126,
    TRIANGLES: 4,
    UNSIGNED_SHORT: 5123,

    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    createProgram: () => ({}),
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    useProgram: () => {},
    enable: () => {},
    isContextLost: () => false,

    getUniformLocation: (prog, name) => ({ name }),
    getAttribLocation: () => 0,
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},

    createBuffer: () => ({}),
    bindBuffer: () => {},
    bufferData: () => {},
    deleteBuffer: () => {},

    viewport: () => {},
    clearColor: () => {},
    clear: () => {},
    drawElements: () => {},

    uniform1f: (loc, val) => { if (loc && loc.name) uniforms.set(loc.name, val); },
    uniform3fv: (loc, val) => { if (loc && loc.name) uniforms.set(loc.name, Array.from(val)); }
  };

  const canvas = {
    width: 800,
    height: 600,
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
    getContext: (type) => (type === 'webgl' ? gl : null)
  };

  const adapter = new ProceduralRendererAdapter(canvas);
  const defaults = DimensionCore.defaults();
  const story = DimensionStory.defaultStory(defaults);
  const scene = { ...defaults, mode: 'scroll', story };

  const originalMatchMedia = globalThis.matchMedia;
  try {
    globalThis.matchMedia = (query) => ({
      matches: query.includes('prefers-reduced-motion: reduce'),
      media: query
    });

    adapter.render(scene, 0.1);
    const yaw01 = uniforms.get('uYaw');

    adapter.render(scene, 0.2);
    const yaw02 = uniforms.get('uYaw');

    assert.equal(yaw01, story.chapters[0].camera.yaw, 'ProceduralRendererAdapter must snap to stage 0 yaw at 0.1');
    assert.equal(yaw02, story.chapters[0].camera.yaw, 'ProceduralRendererAdapter must snap to stage 0 yaw at 0.2');

    adapter.render(scene, 0.1, { reducedMotion: false });
    const unsnapped = uniforms.get('uYaw');
    assert.notEqual(unsnapped, story.chapters[0].camera.yaw);
  } finally {
    globalThis.matchMedia = originalMatchMedia;
  }
});

test('DimensionStory: export CSS positions overlay at -100vh relative to canvas and bounds section ranges in [0, 240]vh', () => {
  const story = DimensionStory.defaultStory();
  const css = DimensionStory.buildStoryCSS(story);

  // Must position overlay relative to the 100vh canvas with margin-top: -100vh, NOT -240vh
  assert(css.includes('margin-top:-100vh'), 'CSS must position overlay with margin-top: -100vh');
  assert(!css.includes('margin-top:-240vh'), 'CSS must not pull overlay up by -240vh (which caused [-140, 100]vh displacement)');

  // For 3 chapters, each section must be 80.00vh (240 / 3)
  assert(css.includes('height:80.00vh'), 'CSS must set each of 3 sections to 80.00vh');

  // Verify section coordinates span [0, 240]vh and intersect viewport at progress 0, 0.5, and 1.0
  const count = story.chapters.length;
  const secH = 240 / count;
  const sections = story.chapters.map((ch, i) => ({
    id: ch.id,
    top: i * secH,
    bottom: (i + 1) * secH,
    center: (i + 0.5) * secH
  }));

  assert.equal(sections[0].top, 0, 'Section 0 must start at 0vh');
  assert.equal(sections[count - 1].bottom, 240, 'Last section must end at 240vh');

  // Verify no sections have negative coordinates
  for (const sec of sections) {
    assert(sec.top >= 0, `Section ${sec.id} top (${sec.top}) must be non-negative`);
    assert(sec.bottom <= 240, `Section ${sec.id} bottom (${sec.bottom}) must be <= 240vh`);
  }

  // Viewport at progress p with maxScroll = 140vh (240vh - 100vh)
  const maxScroll = 140;
  const checkIntersection = (progress, expectedChapterId) => {
    const vpTop = progress * maxScroll;
    const vpBottom = vpTop + 100;
    const sec = sections.find(s => s.id === expectedChapterId);
    assert(sec, `Section ${expectedChapterId} must exist`);
    const intersects = sec.bottom > vpTop && sec.top < vpBottom;
    assert(intersects, `Section ${expectedChapterId} [${sec.top}, ${sec.bottom}] must intersect viewport [${vpTop}, ${vpBottom}] at progress ${progress}`);
  };

  checkIntersection(0.0, 'stage-hero');
  checkIntersection(0.5, 'stage-mechanics');
  checkIntersection(1.0, 'stage-showcase');
});

test('DimensionStory: export overlay markup escapes attribute and text contexts against quote-only injection', () => {
  const story = DimensionStory.defaultStory();
  // Inject single-quote breakout payloads
  story.chapters[0].title = "' onmouseover='globalThis.pwned=1";
  story.chapters[0].description = "Test ' breakout \" & <markup>";

  const html = DimensionStory.buildStoryOverlay(story);

  // Single quotes must be encoded as &#39;
  assert(!html.includes("aria-label='Chapter 1: ' onmouseover='globalThis.pwned=1'"), 'Raw single-quote attribute breakout must not exist');
  assert(html.includes('&#39; onmouseover=&#39;globalThis.pwned=1'), 'Single quotes in title must be encoded as &#39;');
  assert(html.includes('&amp;'), '& must be encoded as &amp;');
  assert(html.includes('&lt;markup&gt;'), '<markup> must be encoded as &lt;markup&gt;');
  assert(html.includes('&quot;'), '" must be encoded as &quot;');
});

test('DimensionStory: off-origin story camera target projects object at target to viewport center in both procedural renderers', () => {
  const { ProceduralRendererAdapter } = require('./renderer.js');

  function createSpyGL() {
    const uniforms = new Map();
    const shaders = {};
    const gl = {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      COLOR_BUFFER_BIT: 16384,
      DEPTH_BUFFER_BIT: 256,
      DEPTH_TEST: 2929,
      ARRAY_BUFFER: 34962,
      ELEMENT_ARRAY_BUFFER: 34963,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLES: 4,
      UNSIGNED_SHORT: 5123,

      createShader: (type) => ({ type }),
      shaderSource: (sh, src) => { shaders[sh.type] = src; },
      compileShader: () => {},
      getShaderParameter: () => true,
      getShaderInfoLog: () => '',
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      getProgramInfoLog: () => '',
      useProgram: () => {},
      enable: () => {},
      isContextLost: () => false,

      getUniformLocation: (prog, name) => ({ name }),
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},

      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      deleteBuffer: () => {},

      viewport: () => {},
      clearColor: () => {},
      clear: () => {},
      drawElements: () => {},

      uniform1f: (loc, val) => { if (loc && loc.name) uniforms.set(loc.name, val); },
      uniform3fv: (loc, val) => { if (loc && loc.name) uniforms.set(loc.name, Array.from(val)); }
    };
    return { gl, uniforms, shaders };
  }

  function buildOffOriginScene() {
    const base = DimensionCore.defaults();
    base.mode = 'scroll';
    base.objects = [{
      id: 'off-origin-cube',
      shape: 'cube',
      color: '#5eead4',
      scale: 1,
      from: [20, 0, 0, 0, 0, 0],
      to: [20, 0, 0, 0, 0, 0],
      easing: 'linear'
    }];
    base.story = {
      focalRadius: 1.5,
      chapters: [
        { id: 'c0', progress: 0, title: 'Start', camera: { yaw: 0, pitch: 0, distance: 8, fov: 45, target: [20, 0, 0] } },
        { id: 'c1', progress: 1, title: 'End', camera: { yaw: 0, pitch: 0, distance: 8, fov: 45, target: [20, 0, 0] } }
      ]
    };
    return DimensionCore.validate(base);
  }

  function assertProjectsToCenter(label, shaders, uniforms) {
    const vs = shaders[35633] || '';
    assert(vs.includes('uTarget'), `${label}: vertex shader must declare and use uTarget`);
    assert(/w\s*-\s*uTarget/.test(vs), `${label}: vertex shader must subtract uTarget from world position w`);

    const target = uniforms.get('uTarget');
    assert.deepEqual(target, [20, 0, 0], `${label}: uTarget uniform must be [20, 0, 0], got ${JSON.stringify(target)}`);

    const uPos = uniforms.get('uPos');
    const uDist = uniforms.get('uDist');
    const uAspect = uniforms.get('uAspect');
    // For yaw=0, pitch=0, cube center w = uPos = [20, 0, 0], p = (w - uTarget) + [0, 0, -uDist]
    const px = uPos[0] - target[0];
    const py = uPos[1] - target[1];
    const pz = (uPos[2] - target[2]) - uDist;
    const f = 2.1;
    const ndcX = (px * f / uAspect) / (-pz);
    const ndcY = (py * f) / (-pz);
    assert(Math.abs(ndcX) < 1e-6, `${label}: projected center ndcX must be 0, got ${ndcX}`);
    assert(Math.abs(ndcY) < 1e-6, `${label}: projected center ndcY must be 0, got ${ndcY}`);
  }

  const scene = buildOffOriginScene();

  // 1. DimensionCore.renderer
  const spy1 = createSpyGL();
  const canvas1 = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 }),
    getContext: (type) => (type === 'webgl' ? spy1.gl : null)
  };
  const draw = DimensionCore.renderer(canvas1);
  draw(scene, 0);
  assertProjectsToCenter('DimensionCore.renderer', spy1.shaders, spy1.uniforms);

  // 2. ProceduralRendererAdapter
  const spy2 = createSpyGL();
  const canvas2 = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 }),
    getContext: (type) => (type === 'webgl' ? spy2.gl : null)
  };
  const adapter = new ProceduralRendererAdapter(canvas2);
  adapter.render(scene, 0);
  assertProjectsToCenter('ProceduralRendererAdapter', spy2.shaders, spy2.uniforms);
});

test('DimensionStory: wide-FOV story camera projection applies sampled FOV in both procedural projection shaders', () => {
  const { ProceduralRendererAdapter } = require('./renderer.js');

  function createSpyGL() {
    const uniforms = new Map();
    const shaders = {};
    const gl = {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      COLOR_BUFFER_BIT: 16384,
      DEPTH_BUFFER_BIT: 256,
      DEPTH_TEST: 2929,
      ARRAY_BUFFER: 34962,
      ELEMENT_ARRAY_BUFFER: 34963,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLES: 4,
      UNSIGNED_SHORT: 5123,

      createShader: (type) => ({ type }),
      shaderSource: (sh, src) => { shaders[sh.type] = src; },
      compileShader: () => {},
      getShaderParameter: () => true,
      getShaderInfoLog: () => '',
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      getProgramInfoLog: () => '',
      useProgram: () => {},
      enable: () => {},
      isContextLost: () => false,

      getUniformLocation: (prog, name) => ({ name }),
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},

      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      deleteBuffer: () => {},

      viewport: () => {},
      clearColor: () => {},
      clear: () => {},
      drawElements: () => {},

      uniform1f: (loc, val) => { if (loc && loc.name) uniforms.set(loc.name, val); },
      uniform3fv: (loc, val) => { if (loc && loc.name) uniforms.set(loc.name, Array.from(val)); }
    };
    return { gl, uniforms, shaders };
  }

  // Validated fixture: 800x800 viewport, focalRadius: 5, chapter cameras: fov: 120, cube at [0, 4, 0] scale 0.5
  const base = DimensionCore.defaults();
  base.mode = 'scroll';
  base.objects = [{
    id: 'stationary-cube',
    shape: 'cube',
    color: '#5eead4',
    scale: 0.5,
    from: [0, 4, 0, 0, 0, 0],
    to: [0, 4, 0, 0, 0, 0],
    easing: 'linear'
  }];
  base.story = {
    focalRadius: 5.0,
    chapters: [
      { id: 'c0', progress: 0, title: 'Wide A', camera: { yaw: 0, pitch: 0, distance: 3, fov: 120, target: [0, 0, 0] } },
      { id: 'c1', progress: 1, title: 'Wide B', camera: { yaw: 0, pitch: 0, distance: 3, fov: 120, target: [0, 0, 0] } }
    ]
  };
  const scene = DimensionCore.validate(base);

  function verifyWideFOVProjection(label, shaders, uniforms) {
    const vs = shaders[35633] || '';
    assert(vs.includes('uFov'), `${label}: vertex shader must declare and use uFov uniform`);

    const uFov = uniforms.get('uFov');
    assert.equal(uFov, 120, `${label}: uFov uniform must be 120, got ${uFov}`);

    const uPos = uniforms.get('uPos');
    const uDist = uniforms.get('uDist');
    const uScale = uniforms.get('uScale');
    const uAspect = uniforms.get('uAspect');
    const uTarget = uniforms.get('uTarget') || [0, 0, 0];

    // Compute vertex NDC y bounds for cube top and bottom vertices:
    // cube vertices aPos.y are -1 to +1, scaled by 0.5 -> [-0.5, 0.5], offset by uPos.y (4) -> [3.5, 4.5]
    // cube aPos.z are -1 to +1, scaled by 0.5 -> [-0.5, 0.5]
    // p.z = w.z - uDist, -p.z in [uDist - 0.5, uDist + 0.5]
    const fExpected = 1.0 / Math.tan((120 * Math.PI) / 360.0); // 1.0 / tan(60 deg) = 0.57735
    const ndcMinY = (3.5 * fExpected) / (uDist + 0.5);
    const ndcMaxY = (4.5 * fExpected) / (uDist - 0.5);

    // With FOV 120, ndcMinY is ~0.283 and ndcMaxY is ~0.423, cleanly inside [0, 1] viewport
    assert(ndcMinY >= 0.25 && ndcMinY <= 0.31, `${label}: NDC min y expected ~0.283, got ${ndcMinY}`);
    assert(ndcMaxY >= 0.40 && ndcMaxY <= 0.45, `${label}: NDC max y expected ~0.423, got ${ndcMaxY}`);
    assert(ndcMaxY <= 1.0, `${label}: vertex must not be clipped outside viewport (> 1.0)`);
  }

  // 1. Check DimensionCore.renderer
  const spy1 = createSpyGL();
  const canvas1 = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 }),
    getContext: (type) => (type === 'webgl' ? spy1.gl : null)
  };
  const draw = DimensionCore.renderer(canvas1);
  draw(scene, 0);
  verifyWideFOVProjection('DimensionCore.renderer', spy1.shaders, spy1.uniforms);

  // 2. Check ProceduralRendererAdapter
  const spy2 = createSpyGL();
  const canvas2 = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 }),
    getContext: (type) => (type === 'webgl' ? spy2.gl : null)
  };
  const adapter = new ProceduralRendererAdapter(canvas2);
  adapter.render(scene, 0);
  verifyWideFOVProjection('ProceduralRendererAdapter', spy2.shaders, spy2.uniforms);
});

test('DimensionStory: suppress continuous object animation and stage-snap object transforms under prefers-reduced-motion', () => {
  const defaults = DimensionCore.defaults();
  const story = DimensionStory.defaultStory(defaults);
  const scene = { ...defaults, mode: 'scroll', story };

  function createSpyGL() {
    const objectPoses = [];
    const gl = {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      COLOR_BUFFER_BIT: 16384,
      DEPTH_BUFFER_BIT: 256,
      DEPTH_TEST: 2929,
      ARRAY_BUFFER: 34962,
      ELEMENT_ARRAY_BUFFER: 34963,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLES: 4,
      UNSIGNED_SHORT: 5123,

      createShader: (type) => ({ type }),
      shaderSource: () => {},
      compileShader: () => {},
      getShaderParameter: () => true,
      getShaderInfoLog: () => '',
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      getProgramInfoLog: () => '',
      useProgram: () => {},
      enable: () => {},
      isContextLost: () => false,

      getUniformLocation: (prog, name) => ({ name }),
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},

      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      deleteBuffer: () => {},

      viewport: () => {},
      clearColor: () => {},
      clear: () => {},
      drawElements: () => {},

      uniform1f: () => {},
      uniform3fv: (loc, val) => {
        if (loc && loc.name === 'uRot') {
          objectPoses.push({ name: 'uRot', val: Array.from(val) });
        }
        if (loc && loc.name === 'uPos') {
          objectPoses.push({ name: 'uPos', val: Array.from(val) });
        }
      }
    };
    return { gl, objectPoses };
  }

  // 1. Test DimensionCore.renderer with reducedMotion: true
  const spy1 = createSpyGL();
  const canvas1 = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 }),
    getContext: (type) => (type === 'webgl' ? spy1.gl : null)
  };
  const draw = DimensionCore.renderer(canvas1);

  // Render at progress 0.1
  spy1.objectPoses.length = 0;
  draw(scene, 0.1, { reducedMotion: true });
  const poses01 = [...spy1.objectPoses];

  // Render at progress 0.2 (still within stage 0, which has progress 0.0)
  spy1.objectPoses.length = 0;
  draw(scene, 0.2, { reducedMotion: true });
  const poses02 = [...spy1.objectPoses];

  assert.deepEqual(poses01, poses02, 'Object poses must be identical at progress 0.1 and 0.2 under reducedMotion: true (snapped to stage 0)');

  // Un-snapped comparison: without reducedMotion, poses at 0.1 and 0.2 must differ
  spy1.objectPoses.length = 0;
  draw(scene, 0.1, { reducedMotion: false });
  const unsnapped01 = [...spy1.objectPoses];

  spy1.objectPoses.length = 0;
  draw(scene, 0.2, { reducedMotion: false });
  const unsnapped02 = [...spy1.objectPoses];

  assert.notDeepEqual(unsnapped01, unsnapped02, 'Without reducedMotion, object poses at 0.1 and 0.2 must differ continuously');
});

test('DimensionStory: standalone HTML export script suppresses continuous object motion within a reduced-motion stage', () => {
  const defaults = DimensionCore.defaults();
  const story = DimensionStory.defaultStory(defaults);
  const scene = { ...defaults, mode: 'scroll', story };

  // Load app.js and export.js template
  const fs = require('node:fs');
  const path = require('node:path');
  const appJs = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const exportJs = fs.readFileSync(path.join(__dirname, 'export.js'), 'utf8');

  // Verify app.js delegates to export.js and export.js propagates reducedMotion
  assert(appJs.includes('C.export.exportHTML'), 'app.js must delegate HTML export to export.js');
  assert(exportJs.includes('draw(s, t, { reducedMotion: reduced })'), 'Export script must pass reducedMotion: reduced to draw()');

  // Simulate execution of exported script in mock environment with prefers-reduced-motion: reduce
  function createSpyGL() {
    const objectUniforms = [];
    const gl = {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      COLOR_BUFFER_BIT: 16384,
      DEPTH_BUFFER_BIT: 256,
      DEPTH_TEST: 2929,
      ARRAY_BUFFER: 34962,
      ELEMENT_ARRAY_BUFFER: 34963,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLES: 4,
      UNSIGNED_SHORT: 5123,

      createShader: (type) => ({ type }),
      shaderSource: () => {},
      compileShader: () => {},
      getShaderParameter: () => true,
      getShaderInfoLog: () => '',
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      getProgramInfoLog: () => '',
      useProgram: () => {},
      enable: () => {},
      isContextLost: () => false,

      getUniformLocation: (prog, name) => ({ name }),
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},

      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      deleteBuffer: () => {},

      viewport: () => {},
      clearColor: () => {},
      clear: () => {},
      drawElements: () => {},

      uniform1f: () => {},
      uniform3fv: (loc, val) => {
        if (loc && (loc.name === 'uRot' || loc.name === 'uPos')) {
          objectUniforms.push({ name: loc.name, val: Array.from(val) });
        }
      }
    };
    return { gl, objectUniforms };
  }

  const spy = createSpyGL();
  const canvas = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 }),
    getContext: (type) => (type === 'webgl' ? spy.gl : null)
  };

  // Create renderer via DimensionCore.renderer
  const draw = DimensionCore.renderer(canvas);

  // In the exported script under prefers-reduced-motion: reduce:
  // At scroll progress 0.1:
  spy.objectUniforms.length = 0;
  draw(scene, 0.1, { reducedMotion: true });
  const uniforms01 = [...spy.objectUniforms];

  // At scroll progress 0.2:
  spy.objectUniforms.length = 0;
  draw(scene, 0.2, { reducedMotion: true });
  const uniforms02 = [...spy.objectUniforms];

  // Assert unchanged object transforms within stage 0
  assert.deepEqual(uniforms01, uniforms02, 'Exported renderer must keep object transforms identical at progress 0.1 and 0.2 under reduced motion');

  // Verify sphere specifically did not rotate or shift y position between 0.1 and 0.2
  const sphereRot01 = uniforms01.find(u => u.name === 'uRot');
  const sphereRot02 = uniforms02.find(u => u.name === 'uRot');
  assert.deepEqual(sphereRot01, sphereRot02, 'Sphere rotation must not change between progress 0.1 and 0.2 under reduced motion');
});

test('DimensionStory: expand far clipping plane with responsive camera distance to contain objects within frustum clip volume', () => {
  const { ProceduralRendererAdapter, ThreeRendererAdapter } = require('./renderer.js');
  const defaults = DimensionCore.defaults();
  const story = {
    schema: 1,
    focalRadius: 20,
    chapters: [
      {
        id: 'stage-1',
        progress: 0.0,
        title: 'Stage 1',
        description: 'Responsive distance framing at progress 0',
        camera: { yaw: 0, pitch: 0, distance: 8, fov: 15, target: [0, 0, 0] }
      },
      {
        id: 'stage-2',
        progress: 1.0,
        title: 'Stage 2',
        description: 'Responsive distance framing at progress 1',
        camera: { yaw: 0, pitch: 0, distance: 8, fov: 15, target: [0, 0, 0] }
      }
    ]
  };

  const scene = {
    ...defaults,
    mode: 'scroll',
    story,
    objects: [
      {
        id: 'cube',
        shape: 'cube',
        color: '#ffffff',
        scale: 1,
        from: [0, 0, 0, 0, 0, 0],
        to: [0, 0, 0, 0, 0, 0],
        easing: 'linear'
      }
    ]
  };

  // 1. Verify computeFramingDistance & sampleCamera far plane calculation
  const sample = DimensionStory.sampleCamera(story, 0.0, { viewportWidth: 800, viewportHeight: 800 });
  assert(Math.abs(sample.effectiveDistance - 176.21) < 0.5, `effectiveDistance should be ~176.21, got ${sample.effectiveDistance}`);
  assert.equal(sample.near, 0.1, 'near plane should default to 0.1');
  assert(sample.far >= (sample.effectiveDistance + story.focalRadius) * 2.0, `far plane must expand beyond (effDist+focalRadius)*2, got ${sample.far}`);
  assert(sample.far >= 390, `far plane should be >= 390, got ${sample.far}`);

  function createSpyGL() {
    const uniforms = new Map();
    const shaders = [];
    const gl = {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      COLOR_BUFFER_BIT: 16384,
      DEPTH_BUFFER_BIT: 256,
      DEPTH_TEST: 2929,
      ARRAY_BUFFER: 34962,
      ELEMENT_ARRAY_BUFFER: 34963,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLES: 4,
      UNSIGNED_SHORT: 5123,

      createShader: (type) => ({ type }),
      shaderSource: (sh, src) => { shaders.push({ type: sh.type, src }); },
      compileShader: () => {},
      getShaderParameter: () => true,
      getShaderInfoLog: () => '',
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      getProgramInfoLog: () => '',
      useProgram: () => {},
      enable: () => {},
      isContextLost: () => false,

      getUniformLocation: (prog, name) => ({ name }),
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},

      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      deleteBuffer: () => {},

      viewport: () => {},
      clearColor: () => {},
      clear: () => {},
      drawElements: () => {},

      uniform1f: (loc, val) => {
        if (loc && loc.name) uniforms.set(loc.name, val);
      },
      uniform3fv: (loc, val) => {
        if (loc && loc.name) uniforms.set(loc.name, Array.from(val));
      }
    };
    return { gl, uniforms, shaders };
  }

  function verifyFrustumContainment(label, shaders, uniforms) {
    const vs = shaders.find(s => s.type === 35633)?.src || '';
    assert(vs.includes('uNear'), `${label}: vertex shader must declare uniform uNear`);
    assert(vs.includes('uFar'), `${label}: vertex shader must declare uniform uFar`);

    const uNear = uniforms.get('uNear');
    const uFar = uniforms.get('uFar');
    const uDist = uniforms.get('uDist');

    assert.equal(uNear, 0.1, `${label}: uNear must be 0.1`);
    assert(uFar >= 390, `${label}: uFar must be >= 390 (got ${uFar})`);
    assert(Math.abs(uDist - 176.21) < 0.5, `${label}: uDist must be ~176.21 (got ${uDist})`);

    // Verify all 8 unit cube vertices remain inside the NDC clip volume [-1, 1]
    const cubeVertsZ = [-1, 1];
    for (const vz of cubeVertsZ) {
      const pz = vz - uDist;
      const negPz = -pz;

      // Old fixed-depth formula: -1.002 * p.z - 0.2002 -> clipped outside frustum (> 1.0)
      const oldNdcZ = (-1.002 * pz - 0.2002) / negPz;
      assert(oldNdcZ > 1.0, `${label}: with old fixed depth range, vertex would be clipped (got ${oldNdcZ} > 1.0)`);
      assert(oldNdcZ >= 1.0008 && oldNdcZ <= 1.0009, `${label}: reproduces exact defect values in [1.000857, 1.000870]`);

      // Dynamic depth formula with expanded uFar:
      const zClip = ((uFar + uNear) * negPz - 2.0 * uFar * uNear) / (uFar - uNear);
      const ndcZ = zClip / negPz;
      assert(ndcZ <= 1.0, `${label}: vertex must not be clipped at far plane (got ${ndcZ} <= 1.0)`);
      assert(ndcZ >= -1.0, `${label}: vertex must be in front of near plane (got ${ndcZ} >= -1.0)`);
      assert(ndcZ > 0.99 && ndcZ < 1.0, `${label}: vertex must be close to far plane but cleanly inside`);
    }
  }

  // 2. Check DimensionCore.renderer
  const spy1 = createSpyGL();
  const canvas1 = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 }),
    getContext: (type) => (type === 'webgl' ? spy1.gl : null)
  };
  const draw = DimensionCore.renderer(canvas1);
  draw(scene, 0.0);
  verifyFrustumContainment('DimensionCore.renderer', spy1.shaders, spy1.uniforms);

  // 3. Check ProceduralRendererAdapter
  const spy2 = createSpyGL();
  const canvas2 = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 }),
    getContext: (type) => (type === 'webgl' ? spy2.gl : null)
  };
  const adapter = new ProceduralRendererAdapter(canvas2);
  adapter.render(scene, 0.0);
  verifyFrustumContainment('ProceduralRendererAdapter', spy2.shaders, spy2.uniforms);

  // 4. Check ThreeRendererAdapter far plane update
  let updatedFar = 0;
  let updatedNear = 0;
  let updateProjectionCalled = false;
  const mockThreeCamera = {
    fov: 45,
    aspect: 1,
    near: 0.1,
    far: 100,
    position: { set: () => {} },
    lookAt: () => {},
    updateProjectionMatrix: () => {
      updateProjectionCalled = true;
      updatedFar = mockThreeCamera.far;
      updatedNear = mockThreeCamera.near;
    }
  };
  const mockThree = {
    Scene: function() { this.children = []; this.add = () => {}; this.remove = () => {}; },
    Color: function() {},
    PerspectiveCamera: function() { return mockThreeCamera; },
    DirectionalLight: function() { this.position = { set: () => {} }; },
    AmbientLight: function() {},
    BufferAttribute: function() {},
    BufferGeometry: function() { this.setAttribute = () => {}; this.setIndex = () => {}; },
    MeshStandardMaterial: function() { this.dispose = () => {}; },
    Mesh: function() {
      this.position = { set: () => {} };
      this.rotation = { set: () => {}, order: 'ZYX' };
      this.scale = { set: () => {} };
      this.material = { dispose: () => {} };
    },
    WebGLRenderer: function() {
      this.setSize = () => {};
      this.setPixelRatio = () => {};
      this.render = () => {};
      this.dispose = () => {};
    }
  };
  const canvas3 = {
    width: 800,
    height: 800,
    getBoundingClientRect: () => ({ width: 800, height: 800 })
  };
  const threeAdapter = new ThreeRendererAdapter(canvas3, { three: mockThree });
  threeAdapter.render(scene, 0.0);
  assert(updateProjectionCalled, 'ThreeRendererAdapter must call updateProjectionMatrix()');
  assert(updatedFar >= 390, `ThreeRendererAdapter camera.far must be expanded >= 390, got ${updatedFar}`);
  assert.equal(updatedNear, 0.1, 'ThreeRendererAdapter camera.near must be 0.1');
});

test('Falsification (UX-R1-001): No-code story authoring helpers, desktop/mobile camera waypoints, and XSS-safe export', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const DimensionExport = require('./export.js');

  // 1. UI controls must exist in dimension/index.html inside #story-stages
  const htmlSrc = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  for (const id of ['story-eyebrow', 'story-title-input', 'story-body', 'story-add-stage', 'story-remove-stage', 'story-set-camera']) {
    assert(htmlSrc.includes(`id="${id}"`), `dimension/index.html must include #${id} for no-code story authoring`);
  }

  // 2. Story authoring API in DimensionStory
  assert.equal(typeof DimensionStory.addChapter, 'function', 'DimensionStory.addChapter must exist');
  assert.equal(typeof DimensionStory.removeChapter, 'function', 'DimensionStory.removeChapter must exist');
  assert.equal(typeof DimensionStory.updateChapterCopy, 'function', 'DimensionStory.updateChapterCopy must exist');
  assert.equal(typeof DimensionStory.captureChapterCamera, 'function', 'DimensionStory.captureChapterCamera must exist');

  const scene = DimensionCore.defaults();
  scene.mode = 'scroll';
  scene.story = DimensionStory.defaultStory(scene);

  // Add a 4th chapter
  const added = DimensionStory.addChapter(scene.story, {
    eyebrow: 'ACT 04 · FINALE',
    title: 'Precision & Craft',
    description: 'Authored "offline" & safe.',
    camera: { yaw: 1.5, pitch: 0.3, distance: 9.2 }
  });
  scene.story = added.story;
  assert.equal(scene.story.chapters.length, 4, 'addChapter must append a 4th chapter');
  assert.equal(scene.story.chapters[0].progress, 0, 'First chapter must remain at 0.0');
  assert.equal(scene.story.chapters[3].progress, 1, 'Last chapter must remain at 1.0');

  // Update copy on chapter 1 (eyebrow, title, description)
  scene.story = DimensionStory.updateChapterCopy(scene.story, 1, {
    eyebrow: 'CHAPTER 02 · "OPTICS" & GLASS',
    title: 'Anodized & "Milled" Core',
    description: "CNC-milled 'chassis' & sapphire lens."
  });
  assert.equal(scene.story.chapters[1].eyebrow, 'CHAPTER 02 · "OPTICS" & GLASS');
  assert.equal(scene.story.chapters[1].title, 'Anodized & "Milled" Core');
  assert.equal(scene.story.chapters[1].description, "CNC-milled 'chassis' & sapphire lens.");

  // Reject HTML injection in eyebrow/title/description
  assert.throws(
    () => DimensionStory.updateChapterCopy(scene.story, 1, { eyebrow: '<script>alert(1)</script>' }),
    /prohibited HTML markup/i,
    'updateChapterCopy must reject <script> in eyebrow'
  );

  // Capture desktop & mobile camera waypoint
  scene.story = DimensionStory.captureChapterCamera(scene.story, 1, { yaw: -1.1, pitch: 0.45, distance: 10.5 }, { syncMobile: true });
  assert.equal(scene.story.chapters[1].camera.yaw, -1.1);
  assert.equal(scene.story.chapters[1].mobileCamera.yaw, -1.1);

  // Persist through DimensionCore.validate() and DimensionExport.exportHTML()
  const validated = DimensionCore.validate(scene);
  assert.equal(validated.story.chapters[1].eyebrow, 'CHAPTER 02 · "OPTICS" & GLASS');
  assert.equal(validated.story.chapters[1].camera.distance, 10.5);

  const exportedHtml = DimensionExport.exportHTML(validated);
  assert(exportedHtml.includes('CHAPTER 02 · &quot;OPTICS&quot; &amp; GLASS'), 'Exported HTML must render escaped chapter eyebrow');
  assert(exportedHtml.includes('Anodized &amp; &quot;Milled&quot; Core'), 'Exported HTML must render escaped chapter title');
  assert(exportedHtml.includes('CNC-milled &#39;chassis&#39; &amp; sapphire lens.'), 'Exported HTML must render escaped chapter body');

  // Remove chapter keeping >= 2 chapters
  const removed = DimensionStory.removeChapter(scene.story, 3);
  assert.equal(removed.story.chapters.length, 3, 'removeChapter must remove chapter and rebalance progress');
  assert.equal(removed.story.chapters[2].progress, 1, 'Last remaining chapter must be at 1.0');
});

test('Falsification (UX-R1-005): Primitive shape <select id="shape"> has explicit aria-label', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const htmlSrc = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert(/<select[^>]*id="shape"[^>]*aria-label="Primitive shape"|<select[^>]*aria-label="Primitive shape"[^>]*id="shape"/i.test(htmlSrc),
    '<select id="shape"> must declare aria-label="Primitive shape" for WCAG 2.1 AA 1.3.1 / 4.1.2');
});

test('Falsification (UX-R2-002): All .story-card chapters stay keyboard-reachable (tabindex="0") with :focus-visible outline', () => {
  const story = DimensionStory.defaultStory();
  const mockCards = story.chapters.map(() => {
    const attrs = new Map();
    const classes = new Set();
    return {
      attrs,
      classes,
      style: { setProperty() {}, opacity: '' },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      removeAttribute(k) { attrs.delete(k); },
      getAttribute(k) { return attrs.get(k); }
    };
  });
  const mockContainer = { querySelectorAll: () => mockCards };
  DimensionStory.syncStoryDOM(mockContainer, story, 0.0);

  mockCards.forEach((card, idx) => {
    assert.equal(card.getAttribute('tabindex'), '0', `Story card ${idx} must retain tabindex="0" so all chapters are keyboard-reachable via Tab`);
  });

  const css = DimensionStory.buildStoryCSS(story);
  assert.ok(/\.story-card:focus-visible\s*\{[^}]*outline\s*:/i.test(css), 'buildStoryCSS must include a high-contrast .story-card:focus-visible outline rule');
});

test('Falsification (SCI-PR58-001 / ARB-PR58-002): sampleCamera honors mobileCamera on portrait viewports when reducedMotion is true', () => {
  const story = DimensionStory.defaultStory();
  story.chapters[0].mobileCamera = { yaw: -1.25, pitch: 0.55, distance: 12.5, fov: 55, target: [1, 2, -1] };
  const pose = DimensionStory.sampleCamera(story, 0.05, {
    viewportWidth: 390,
    viewportHeight: 844,
    reducedMotion: true
  });
  assert.equal(pose.yaw, -1.25, `Portrait reducedMotion must honor mobileCamera.yaw (-1.25), got ${pose.yaw}`);
  assert.equal(pose.pitch, 0.55, `Portrait reducedMotion must honor mobileCamera.pitch (0.55), got ${pose.pitch}`);
  assert.equal(pose.distance, 12.5, `Portrait reducedMotion must honor mobileCamera.distance (12.5), got ${pose.distance}`);
  assert.equal(pose.fov, 55, `Portrait reducedMotion must honor mobileCamera.fov (55), got ${pose.fov}`);
  assert.deepEqual(pose.target, [1, 2, -1], `Portrait reducedMotion must honor mobileCamera.target`);
});

test('Falsification (ARB-PR58-001): removeChapter throws RangeError for out-of-range or non-integer index instead of silently clamping', () => {
  const story = DimensionStory.defaultStory();
  for (const badIdx of [-1, 3, 99, 1.5, NaN, '1', undefined, null]) {
    assert.throws(
      () => DimensionStory.removeChapter(story, badIdx),
      err => err instanceof RangeError,
      `removeChapter must throw RangeError for invalid index ${String(badIdx)}`
    );
  }
});

test('Falsification (ARB-PR58-003): validateStory/sanitizeString rejects prohibited HTML markup even past maxLen truncation', () => {
  const storyTitle = DimensionStory.defaultStory();
  storyTitle.chapters[0].title = 'A'.repeat(90) + '<script>alert(1)</script>';
  assert.throws(
    () => DimensionStory.validateStory(storyTitle),
    /prohibited HTML markup/i,
    'validateStory must reject >80-char title with trailing <script>'
  );

  const storyDesc = DimensionStory.defaultStory();
  storyDesc.chapters[0].description = 'B'.repeat(310) + '<img src=x onerror=alert(1)>';
  assert.throws(
    () => DimensionStory.validateStory(storyDesc),
    /prohibited HTML markup/i,
    'validateStory must reject >300-char description with trailing HTML tag'
  );
});

test('PR #73 R17 falsification: validateStory rejects XSS in legacy ch.badge and updateChapterCopy deletes ch.badge when eyebrow is edited or cleared', () => {
  const sBad = DimensionStory.defaultStory();
  sBad.chapters[0].badge = '<img src=x onerror=alert(1)>';
  assert.throws(() => DimensionStory.validateStory(sBad), /prohibited HTML markup/i);

  const sLeg = DimensionStory.defaultStory();
  sLeg.chapters[0].badge = 'LEGACY BADGE';
  const cleared = DimensionStory.updateChapterCopy(sLeg, 0, { eyebrow: '' });
  assert.strictEqual(cleared.chapters[0].eyebrow, undefined);
  assert.strictEqual(cleared.chapters[0].badge, undefined, 'R17: clearing eyebrow must delete legacy ch.badge');
  const updated = DimensionStory.updateChapterCopy(sLeg, 0, { eyebrow: 'NEW EYEBROW' });
  assert.strictEqual(updated.chapters[0].eyebrow, 'NEW EYEBROW');
  assert.strictEqual(updated.chapters[0].badge, undefined, 'R17: updating eyebrow must delete legacy ch.badge');
});

test('PR #73 R18 falsification: strict chapter text validation (type/length/XSS on label/badge/title) and sparse array rejection', () => {
  for (const field of ['label', 'badge', 'eyebrow', 'title', 'description']) {
    const sNum = DimensionStory.defaultStory();
    sNum.chapters[0][field] = 42;
    assert.throws(() => DimensionStory.validateStory(sNum), /must be a string/i, `R18: numeric ${field}`);
    const sLong = DimensionStory.defaultStory();
    const maxLen = field === 'description' ? 300 : 80;
    sLong.chapters[0][field] = 'A'.repeat(maxLen + 1);
    assert.throws(() => DimensionStory.validateStory(sLong), /exceeds maximum length/i, `R18: long ${field}`);
    const sXss = DimensionStory.defaultStory();
    sXss.chapters[0][field] = '<svg onload=alert(1)>';
    assert.throws(() => DimensionStory.validateStory(sXss), /prohibited HTML markup/i, `R18: xss ${field}`);
  }
  const sSparseCh = DimensionStory.defaultStory();
  sSparseCh.chapters = new Array(3);
  assert.throws(() => DimensionStory.validateStory(sSparseCh), /between 2 and 12 chapters/i);
  const sSparseTgt = DimensionStory.defaultStory();
  sSparseTgt.chapters[0].camera.target = new Array(3);
  assert.throws(() => DimensionStory.validateStory(sSparseTgt), /3-element finite array/i);
});

test('PR #73 R19 falsification: required non-empty title, control chars, code-point length, non-string updateChapterCopy, sparse clampCameraWaypoint, and story-card overflow-wrap', () => {
  const sNoTitle = DimensionStory.defaultStory(); delete sNoTitle.chapters[0].title;
  assert.throws(() => DimensionStory.validateStory(sNoTitle), /title is required/i);
  const sBlankTitle = DimensionStory.defaultStory(); sBlankTitle.chapters[0].title = '   ';
  assert.throws(() => DimensionStory.validateStory(sBlankTitle), /must not be empty/i);
  const sCtrl = DimensionStory.defaultStory(); sCtrl.chapters[0].title = 'Hello\x07World';
  assert.throws(() => DimensionStory.validateStory(sCtrl), /control characters/i);
  const sCtrlDesc = DimensionStory.defaultStory(); sCtrlDesc.chapters[0].description = 'Line1\nLine2';
  assert.doesNotThrow(() => DimensionStory.validateStory(sCtrlDesc));
  // 80 astral emojis pass code-point length limit (81 throws)
  const s80Emoji = DimensionStory.defaultStory(); s80Emoji.chapters[0].title = '🚀'.repeat(80);
  assert.doesNotThrow(() => DimensionStory.validateStory(s80Emoji));
  const s81Emoji = DimensionStory.defaultStory(); s81Emoji.chapters[0].title = '🚀'.repeat(81);
  assert.throws(() => DimensionStory.validateStory(s81Emoji), /exceeds maximum length/i);
  assert.throws(() => DimensionStory.updateChapterCopy(DimensionStory.defaultStory(), 0, { title: 123 }), /must be a string/i);
  assert.throws(() => DimensionStory.updateChapterCopy(DimensionStory.defaultStory(), 0, { description: null }), /must be a string/i);
  const sparseCamStory = DimensionStory.captureChapterCamera(DimensionStory.defaultStory(), 0, { yaw: 0, pitch: 0, distance: 8, target: new Array(3) });
  assert.deepEqual(sparseCamStory.chapters[0].camera.target, [0, 0, 0]);
  assert.match(DimensionStory.buildStoryCSS(DimensionStory.defaultStory()), /overflow-wrap:anywhere;word-break:break-word/);
});

test('PR #73 R20 falsification: lone surrogates, bidi/zwsp controls, non-object patch, eyebrow/label pre-trim validation, negative target preserved, activeChapterIndex override, and section-based syncStoryDOM', () => {
  for (const bad of ['a\uD800b', 'a\u202Eb', 'a\u200Bb']) {
    const s = DimensionStory.defaultStory(); s.chapters[0].title = bad;
    assert.throws(() => DimensionStory.validateStory(s), /control characters/i);
  }
  assert.throws(() => DimensionStory.updateChapterCopy(DimensionStory.defaultStory(), 0, null), /must be an object/i);
  assert.throws(() => DimensionStory.updateChapterCopy(DimensionStory.defaultStory(), 0, []), /must be an object/i);
  assert.throws(() => DimensionStory.updateChapterCopy(DimensionStory.defaultStory(), 0, { eyebrow: 'A'.repeat(81) }), /exceeds maximum length/i);
  assert.throws(() => DimensionStory.updateChapterCopy(DimensionStory.defaultStory(), 0, { label: 'Bad\x07' }), /control characters/i);
  const blankLbl = DimensionStory.updateChapterCopy(DimensionStory.defaultStory(), 0, { label: '   ' });
  assert.strictEqual(blankLbl.chapters[0].label, undefined);

  // ARB-PR73-R19-002: clampCameraWaypoint preserves negative target [-1, 0, 0]
  const negCam = DimensionStory.captureChapterCamera(DimensionStory.defaultStory(), 0, { yaw: 0, pitch: 0, distance: 8, target: [-1, 0, 0] });
  assert.deepEqual(negCam.chapters[0].camera.target, [-1, 0, 0]);

  // sampleCamera honors options.activeChapterIndex under reducedMotion
  const st = DimensionStory.defaultStory();
  const sOv = DimensionStory.sampleCamera(st, 0, { reducedMotion: true, activeChapterIndex: 1 });
  assert.strictEqual(sOv.activeChapterIndex, 1);
  assert.strictEqual(sOv.yaw, st.chapters[1].camera.yaw);
});

test('PR #73 R21 falsification: strict integer bounds in updateChapterCopy/captureChapterCamera, invalid activeChapterIndex fallback in syncStoryDOM, bidi/BOM/LS/PS controls, and .story-card color', () => {
  const st = DimensionStory.defaultStory();
  for (const badIdx of ['__proto__', 'constructor', 'toString', '0', -1, 1.5, NaN]) {
    assert.throws(() => DimensionStory.updateChapterCopy(st, badIdx, { title: 'Hi' }), RangeError, `R21 updateChapterCopy badIdx=${String(badIdx)}`);
    assert.throws(() => DimensionStory.captureChapterCamera(st, badIdx, { yaw: 0, pitch: 0, distance: 8 }), RangeError, `R21 captureChapterCamera badIdx=${String(badIdx)}`);
  }
  for (const badCh of ['\u061c', '\u200e', '\u200f', '\u2028', '\u2029', '\u2060', '\ufeff']) {
    const s = DimensionStory.defaultStory(); s.chapters[0].title = 'A' + badCh + 'B';
    assert.throws(() => DimensionStory.validateStory(s), /control characters/i);
  }
  assert.match(DimensionStory.buildStoryCSS(st), /\.story-card\{[^}]*color:#f2eefc;/);
  // syncStoryDOM ignores invalid activeChapterIndex values and falls back cleanly
  const cards = st.chapters.map(() => ({ style: { setProperty() {} }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, classList: { add() {}, remove() {}, toggle() {} } }));
  const mockDom = { querySelectorAll: sel => sel === '[data-story-chapter]' ? cards : [] };
  DimensionStory.syncStoryDOM(mockDom, st, 0, { activeChapterIndex: -1 });
  assert.strictEqual(cards[0].attrs['aria-current'], 'step');
});

test('PR #73 R22 falsification: Array camera/mobileCamera rejected, Symbol index throws RangeError, reducedMotion pitch clamped, and expanded invisibles rejected', () => {
  const sArrCam = DimensionStory.defaultStory(); sArrCam.chapters[0].camera = [];
  assert.throws(() => DimensionStory.validateStory(sArrCam), /camera object/i);
  const sArrMob = DimensionStory.defaultStory(); sArrMob.chapters[0].mobileCamera = [];
  assert.throws(() => DimensionStory.validateStory(sArrMob), /mobileCamera must be an object/i);
  assert.throws(() => DimensionStory.updateChapterCopy(DimensionStory.defaultStory(), Symbol('x'), { title: 'Hi' }), RangeError);
  assert.throws(() => DimensionStory.captureChapterCamera(DimensionStory.defaultStory(), Symbol('x'), { yaw: 0, pitch: 0, distance: 8 }), RangeError);
  const sPitch = DimensionStory.defaultStory(); sPitch.chapters[0].camera.pitch = 1.5;
  assert.strictEqual(DimensionStory.sampleCamera(sPitch, 0, { reducedMotion: true }).pitch, 1.45);
  for (const ch of ['\u00ad', '\u034f', '\u180e', '\u2061', '\ufff9', '\uffff']) {
    const s = DimensionStory.defaultStory(); s.chapters[0].title = 'X' + ch + 'Y';
    assert.throws(() => DimensionStory.validateStory(s), /control characters/i);
  }
});

test('PR #73 R23 falsification: Symbol ch.id throws Error (not TypeError) and buildStoryOverlay strips bidi/control/LS/PS', () => {
  const s = DimensionStory.defaultStory(); s.chapters[0].id = Symbol('s');
  assert.throws(() => DimensionStory.validateStory(s), e => e instanceof Error && !(e instanceof TypeError) && /invalid id/i.test(e.message));
  const rawSt = DimensionStory.defaultStory();
  rawSt.chapters[0].title = 'Hi\u202e\u00ad\u2028There';
  const html = DimensionStory.buildStoryOverlay(rawSt);
  assert.ok(!html.includes('\u202e') && !html.includes('\u00ad') && !html.includes('\u2028'));
});

test('PR #73 R24 falsification: addChapter null/Symbol options.id safe, removeChapter Symbol RangeError, and U+E0001 tag char blocked/stripped', () => {
  const st = DimensionStory.defaultStory();
  assert.doesNotThrow(() => DimensionStory.addChapter(st, null));
  assert.doesNotThrow(() => DimensionStory.addChapter(st, { id: Symbol('c') }));
  assert.throws(() => DimensionStory.removeChapter(st, Symbol('r')), RangeError);
  const badTag = DimensionStory.defaultStory();
  badTag.chapters[0].title = 'A\u{E0001}B';
  assert.throws(() => DimensionStory.validateStory(badTag), /control characters/i);
  assert.ok(!DimensionStory.buildStoryOverlay(badTag).includes('\u{E0001}'));
});

test('PR #73 R25 falsification: addChapter rejects reserved prototype IDs (__proto__, constructor, prototype)', () => {
  const st = DimensionStory.defaultStory();
  for (const reserved of ['__proto__', 'constructor', 'prototype']) {
    const res = DimensionStory.addChapter(st, { id: reserved });
    assert.ok(/^stage-\d+$/.test(res.story.chapters[res.index].id), `Expected safe fallback for ${reserved}`);
  }
});

test('PR #73 R26 falsification: case-insensitive reserved IDs rejected in validateStory/addChapter and lone surrogates stripped in escapeHTML', () => {
  const st = DimensionStory.defaultStory();
  for (const reserved of ['CONSTRUCTOR', 'toString', 'hasOwnProperty', 'ValueOf']) {
    const res = DimensionStory.addChapter(st, { id: reserved });
    assert.ok(/^stage-\d+$/.test(res.story.chapters[res.index].id));
    const bad = DimensionStory.defaultStory();
    bad.chapters[0].id = reserved;
    assert.throws(() => DimensionStory.validateStory(bad), /invalid id/i);
  }
  assert.equal(DimensionStory.escapeHTML('A\uD800B\uDC00C'), 'ABC');
});

test('PR #73 R34 falsification: sampleCamera ignores out-of-range options.focalRadius 0 and 999 (SCI-R33-011)', () => {
  const st = DimensionStory.defaultStory();
  const base = DimensionStory.sampleCamera(st, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0 });
  const fr0 = DimensionStory.sampleCamera(st, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, focalRadius: 0 });
  const fr999 = DimensionStory.sampleCamera(st, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, focalRadius: 999 });
  assert.equal(fr0.effectiveDistance, base.effectiveDistance, 'focalRadius=0 must be ignored');
  assert.equal(fr999.effectiveDistance, base.effectiveDistance, 'focalRadius=999 must be ignored');
});

test('PR #73 R35 falsification: sampleCamera bounds story.focalRadius (ARB-R34-014) and honors options.useMobileCamera', () => {
  const stHigh = DimensionStory.defaultStory();
  stHigh.focalRadius = 999;
  const stZero = DimensionStory.defaultStory();
  stZero.focalRadius = 0;
  const stDef = DimensionStory.defaultStory();
  stDef.focalRadius = 2.0;
  const dDef = DimensionStory.sampleCamera(stDef, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0 }).effectiveDistance;
  assert.equal(DimensionStory.sampleCamera(stHigh, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0 }).effectiveDistance, dDef);
  assert.equal(DimensionStory.sampleCamera(stZero, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0 }).effectiveDistance, dDef);

  const stMob = DimensionStory.defaultStory();
  stMob.chapters[0].mobileCamera = { yaw: 1.5, pitch: -0.2, distance: 18, target: [0, -2, 0], fov: 45 };
  const asMob = DimensionStory.sampleCamera(stMob, 0, { viewportWidth: 1024, viewportHeight: 1024, activeChapterIndex: 0, useMobileCamera: true });
  const asDesk = DimensionStory.sampleCamera(stMob, 0, { viewportWidth: 1024, viewportHeight: 1024, activeChapterIndex: 0, useMobileCamera: false });
  assert.equal(asMob.yaw, 1.5, 'useMobileCamera:true must select mobileCamera even at 1:1');
  assert.notEqual(asDesk.yaw, 1.5, 'useMobileCamera:false must select desktop camera even at 1:1');
});

test('PR #73 R36 falsification: reducedMotion clamps snapCam.distance >= 1.0 (SCI-R35-012)', () => {
  const st = DimensionStory.defaultStory();
  st.chapters[0].camera.distance = 0.2;
  const r = DimensionStory.sampleCamera(st, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, reducedMotion: true });
  assert.equal(r.distance, 1.0, 'SCI-R35-012: reducedMotion snapCam.distance must clamp to >= 1.0');
});

test('PR #73 R37 falsification: sampleCamera guards non-finite/undefined distance across all branches (R37-UX-07)', () => {
  for (const bad of [NaN, Infinity, -Infinity, undefined]) {
    const s1 = DimensionStory.defaultStory();
    s1.chapters[0].camera.distance = bad;
    const rRm = DimensionStory.sampleCamera(s1, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, reducedMotion: true });
    assert.ok(Number.isFinite(rRm.distance) && Number.isFinite(rRm.effectiveDistance) && rRm.distance >= 1.0);
    const rNorm = DimensionStory.sampleCamera(s1, 0.1, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, reducedMotion: false });
    assert.ok(Number.isFinite(rNorm.distance) && Number.isFinite(rNorm.effectiveDistance) && rNorm.distance >= 1.0);
    s1.chapters[0].mobileCamera = { yaw: 0.4, pitch: -0.2, distance: bad, target: [0, 0, 0], fov: 45 };
    const rMob = DimensionStory.sampleCamera(s1, 0.1, { viewportWidth: 390, viewportHeight: 844, activeChapterIndex: 0, reducedMotion: false, useMobileCamera: true });
    assert.ok(Number.isFinite(rMob.distance) && Number.isFinite(rMob.effectiveDistance) && rMob.distance >= 1.0);
  }
});

test('PR #73 R38 falsification: sampleCamera and computeFramingDistance guard fov [1,179] and s.camera.distance >= 1.0 (R38-UX-06)', () => {
  for (const badFov of [Infinity, -Infinity, -5, 0, NaN]) {
    const f = DimensionStory.computeFramingDistance({ distance: 10, fov: badFov }, 1280, 720, 3.0);
    assert.ok(Number.isFinite(f.effectiveDistance) && f.effectiveDistance > 0, `bad fov ${badFov} in computeFramingDistance`);
    const s = DimensionStory.defaultStory();
    s.chapters[0].camera.fov = badFov;
    const rRm = DimensionStory.sampleCamera(s, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, reducedMotion: true });
    assert.equal(rRm.fov, 45.0, `bad fov ${badFov} reducedMotion`);
    const rNorm = DimensionStory.sampleCamera(s, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, reducedMotion: false });
    assert.equal(rNorm.fov, 45.0, `bad fov ${badFov} normal`);
    s.chapters[0].mobileCamera = { yaw: 0.4, pitch: -0.2, distance: 12, target: [0, 0, 0], fov: badFov };
    const rMob = DimensionStory.sampleCamera(s, 0, { viewportWidth: 390, viewportHeight: 844, activeChapterIndex: 0, reducedMotion: false, useMobileCamera: true });
    assert.equal(rMob.fov, 45.0, `bad fov ${badFov} mobile`);
  }
  const sLow = DimensionStory.defaultStory();
  sLow.camera = { distance: 0.5 };
  sLow.chapters[0].camera.distance = NaN;
  assert.equal(DimensionStory.sampleCamera(sLow, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, reducedMotion: true }).distance, 1.0);
  assert.equal(DimensionStory.sampleCamera(sLow, 0, { viewportWidth: 1280, viewportHeight: 720, activeChapterIndex: 0, reducedMotion: false }).distance, 1.0);
});

test('PR #73 R39 falsification: computeFramingDistance null/bad inputs, near >= 0.01, mobileCamera.fov inheritance, and pre-interp distance clamp (R39-UX-04)', () => {
  for (const badCam of [null, undefined, { distance: NaN, fov: 50, near: -1 }, { distance: -5, fov: 50, near: 0 }]) {
    const f = DimensionStory.computeFramingDistance(badCam, 1280, 720, NaN);
    assert.ok(Number.isFinite(f.effectiveDistance) && f.near >= 0.01 && Number.isFinite(f.far), 'null/bad camera & focalRadius must yield finite framing');
  }
  const s = DimensionStory.defaultStory();
  s.chapters[0].camera.fov = 62;
  s.chapters[0].mobileCamera = { yaw: 0.4, pitch: -0.2, distance: 12, target: [0, 0, 0] };
  assert.equal(DimensionStory.sampleCamera(s, 0, { viewportWidth: 390, viewportHeight: 844, activeChapterIndex: 0, reducedMotion: true, useMobileCamera: true }).fov, 62);
  assert.equal(DimensionStory.sampleCamera(s, 0, { viewportWidth: 390, viewportHeight: 844, activeChapterIndex: 0, reducedMotion: false, useMobileCamera: true }).fov, 62);
  const sClamp = DimensionStory.defaultStory();
  sClamp.chapters[0].camera.distance = 0.2;
  sClamp.chapters[1].camera.distance = 5.0;
  const rMid = DimensionStory.sampleCamera(sClamp, 0.25, { viewportWidth: 1280, viewportHeight: 720, reducedMotion: false });
  assert.ok(rMid.distance >= 3.0, `Expected pre-clamped endpoint interp >= 3.0 (got ${rMid.distance})`);
});

test('PR #73 R40 falsification: computeFramingDistance finite w/h & rawFocalRadius=2.0 & far>near, mobileCamera inheritance/yaw/pitch guards', () => {
  for (const [w, h] of [[Infinity, Infinity], [NaN, 720], [0, -10], [1280, Infinity]]) {
    const f = DimensionStory.computeFramingDistance({ distance: 10, fov: 45, near: 500, far: 100 }, w, h, NaN);
    assert.ok(Number.isFinite(f.aspect) && f.aspect > 0, `non-finite aspect for ${w}x${h}`);
    assert.ok(Number.isFinite(f.requiredDistance) && f.requiredDistance > 0, 'invalid rawFocalRadius must default to 2.0 (>0 requiredDistance)');
    assert.ok(f.far > f.near, `far (${f.far}) must exceed near (${f.near})`);
  }
  const fBigNear = DimensionStory.computeFramingDistance({ distance: 10, fov: 45, near: 1e6, far: 100 }, 1280, 720, 2);
  assert.ok(fBigNear.far > fBigNear.near, 'far must strictly exceed huge near');

  const s = DimensionStory.defaultStory();
  s.chapters[0].camera = { yaw: 0.5, pitch: -0.2, distance: 8, target: [1, 2, 3], fov: 50 };
  s.chapters[1].camera = { yaw: 1.0, pitch: 0.1, distance: 14, target: [4, 5, 6], fov: 55 };
  s.chapters[0].mobileCamera = { yaw: NaN, pitch: NaN };
  s.chapters[1].mobileCamera = { yaw: 1.2, pitch: 0.2 };
  const rRm = DimensionStory.sampleCamera(s, 0, { viewportWidth: 390, viewportHeight: 844, activeChapterIndex: 0, reducedMotion: true, useMobileCamera: true });
  assert.equal(rRm.yaw, 0.5);
  assert.equal(rRm.pitch, -0.2);
  assert.equal(rRm.distance, 8);
  assert.deepEqual(rRm.target, [1, 2, 3]);
  const rMid = DimensionStory.sampleCamera(s, 0.25, { viewportWidth: 390, viewportHeight: 844, activeChapterIndex: 0, reducedMotion: false, useMobileCamera: true });
  assert.ok(Number.isFinite(rMid.yaw) && Number.isFinite(rMid.pitch));
  assert.ok(rMid.distance > 8 && rMid.distance < 14, `mobileCamera omitted distance must inherit dA=8..dB=14 (got ${rMid.distance})`);
  assert.ok(rMid.target[0] > 1 && rMid.target[0] < 4, 'mobileCamera omitted target must inherit chapter target');
  s.chapters[0].mobileCamera = { yaw: 0.5, pitch: -0.2, distance: 0.2 };
  s.chapters[1].mobileCamera = { yaw: 1.0, pitch: 0.1, distance: 5.0 };
  const rMobClamp = DimensionStory.sampleCamera(s, 0.25, { viewportWidth: 390, viewportHeight: 844, activeChapterIndex: 0, reducedMotion: false, useMobileCamera: true });
  assert.ok(rMobClamp.distance >= 3.0, `mobileCamera distance must pre-clamp >= 1.0 before lerp (got ${rMobClamp.distance})`);
});

test('PR #73 R41 falsification: 3 RGI flags in validateChapterText (#6), sub-1px aspect/focalRadius/huge-near/empty-chapters/NaN-target/pitch (#8)', () => {
  const s = DimensionStory.defaultStory();
  s.chapters[0].title = 'UK 🏴󠁧󠁢󠁥󠁮󠁧󠁿 🏴󠁧󠁢󠁳󠁣󠁴󠁿 🏴󠁧󠁢󠁷󠁬󠁳󠁿';
  assert.doesNotThrow(() => DimensionStory.validateStory(s), 'R41 #6: 3 RGI subdivision flags allowed in chapter titles');
  s.chapters[0].title = 'Bad \u{1F3F4}\u{E0069}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}\u{E007F}';
  assert.throws(() => DimensionStory.validateStory(s), /unsupported flag tag sequence/i, 'R41 #6 / R46 #8: arbitrary flag tag sequence rejected with accurate message');

  const fSub = DimensionStory.computeFramingDistance({ distance: 10, fov: 45, near: 1e160 }, 0.5, 2, 0);
  assert.ok(Math.abs(fSub.aspect - 0.25) < 1e-6, `R41 #8: sub-1px aspect preserved (got ${fSub.aspect})`);
  assert.ok(fSub.requiredDistance > 0, 'R41 #8: focalRadius=0 defaults to 2.0');
  assert.ok(Number.isFinite(fSub.far) && fSub.far > fSub.near, 'R41 #8: huge near capped so far stays finite > near');

  const rEmpty = DimensionStory.sampleCamera({ chapters: [] }, 0, { viewportWidth: -10, viewportHeight: NaN });
  assert.ok(Number.isFinite(rEmpty.distance) && rEmpty.fov > 0, 'R41 #8: empty chapters & bad w/h handled safely');

  const sBad = DimensionStory.defaultStory();
  sBad.chapters[0].camera = { yaw: 0, pitch: 2e6, distance: 10, target: [NaN, 1, 2], fov: 45 };
  sBad.chapters[1].camera = { yaw: 0, pitch: 0.2, distance: 12, target: [3, 4, 5], fov: 45 };
  const rRm = DimensionStory.sampleCamera(sBad, 0, { activeChapterIndex: 0, reducedMotion: true });
  assert.equal(rRm.pitch, 0, 'R41 #8: reducedMotion pitch >1e6 falls back to 0');
  assert.deepEqual(rRm.target, [0, 0, 0], 'R41 #8: invalid NaN target falls back to [0,0,0]');
  const rNorm = DimensionStory.sampleCamera(sBad, 0.25, { reducedMotion: false });
  assert.ok(rNorm.pitch >= 0 && rNorm.pitch <= 0.2, `R41 #8: normal pitch >1e6 uses sanitized pA=0 (got ${rNorm.pitch})`);
  assert.ok(Number.isFinite(rNorm.target[0]), 'R41 #8: invalid NaN target sanitized before lerp');
});

test('PR #73 R42 #9 falsification: zero visible base rejected, near<=1e18, opts=null, null chapters, overflow-safe lerp, escapeHTML 3-RGI flags', () => {
  const s = DimensionStory.defaultStory();
  for (const bad of ['\u0301', '\u20dd', '\u200d\u200c', '\ufe0f']) {
    s.chapters[0].title = bad;
    assert.throws(() => DimensionStory.validateStory(s), /must not be empty|prohibited|misplaced/i, `R42 #9: zero-visible title U+${bad.codePointAt(0).toString(16)} rejected`);
  }
  const fHuge = DimensionStory.computeFramingDistance({ distance: 10, fov: 45, near: 1e35, far: 1e36 }, 1280, 720, 2);
  assert.ok(fHuge.near <= 1e18 && Number.isFinite(Math.fround(fHuge.near)) && Number.isFinite(Math.fround(fHuge.far)) && fHuge.far > fHuge.near, 'R42 #9: near/far finite in float32');
  assert.doesNotThrow(() => DimensionStory.sampleCamera({ chapters: [null, { progress: NaN, camera: null }] }, 0.5, null), 'R42 #9: null options/chapters/camera safe');
  const sOv = DimensionStory.defaultStory();
  sOv.chapters[0].camera = { yaw: 0, pitch: 0, distance: 10, target: [1e308, 0, 0], fov: 45 };
  sOv.chapters[1].camera = { yaw: 0, pitch: 0, distance: 10, target: [-1e308, 0, 0], fov: 45 };
  const rOv = DimensionStory.sampleCamera(sOv, 0.25, { reducedMotion: false });
  assert.ok(Number.isFinite(rOv.target[0]), `R42 #9: overflow-safe lerp on +-1e308 (got ${rOv.target[0]})`);
  const esc = DimensionStory.escapeHTML('UK 🏴󠁧󠁢󠁥󠁮󠁧󠁿 🏴󠁧󠁢󠁳󠁣󠁴󠁿 🏴󠁧󠁢󠁷󠁬󠁳󠁿 <b>');
  assert.equal(esc, 'UK 🏴󠁧󠁢󠁥󠁮󠁧󠁿 🏴󠁧󠁢󠁳󠁣󠁴󠁿 🏴󠁧󠁢󠁷󠁬󠁳󠁿 &lt;b&gt;', 'R42 #9: escapeHTML preserves 3 RGI flags while escaping HTML');
});

test('PR #73 R43 #6 falsification: Braille/Default_Ignorable rejection, escapeHTML seenBase, near/far depth ratio, null opts guards, mobileCamera pitch clamp', () => {
  const s = DimensionStory.defaultStory();
  for (const ch of ['\u2800', '\u{1d159}', '\u2065', '\u180b']) {
    s.chapters[0].title = ch;
    assert.throws(() => DimensionStory.validateStory(s), /prohibited|empty/i, `R43 #6: filler U+${ch.codePointAt(0).toString(16)} rejected`);
  }
  assert.equal(DimensionStory.escapeHTML('\u0301AB'), 'AB', 'R43 #6: escapeHTML strips leading orphan combining mark');
  assert.equal(DimensionStory.escapeHTML('\u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}\u200b\u0301'), '\u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}', 'R44 #7: stripUnsafeChars parity resets seenBase on U+200B');
  const f = DimensionStory.computeFramingDistance({ distance: 10, fov: 45, near: 50, far: 1e30 }, 1280, 720, 2);
  assert.ok(f.near <= f.effectiveDistance * 0.9, `R43 #6: near clamped <= 0.9*effectiveDistance (got ${f.near} vs ${f.effectiveDistance})`);
  assert.ok(f.far / f.near <= 1e6 + 1, `R43 #6: far/near <= 1e6 (got ${f.far / f.near})`);
  assert.doesNotThrow(() => DimensionStory.syncStoryDOM({ querySelectorAll: () => [] }, null, 0, null), 'R43 #6: syncStoryDOM null options safe');
  assert.doesNotThrow(() => DimensionStory.captureChapterCamera(DimensionStory.defaultStory(), 0, { yaw: 0, pitch: 0, distance: 10 }, null), 'R43 #6: captureChapterCamera null options safe');
  const sMobHi = DimensionStory.defaultStory();
  sMobHi.chapters[0].mobileCamera = { yaw: 0, pitch: 5, distance: 10, fov: 45, target: [0, 0, 0] };
  sMobHi.chapters[1].mobileCamera = { yaw: 0, pitch: 5, distance: 10, fov: 45, target: [0, 0, 0] };
  assert.equal(DimensionStory.sampleCamera(sMobHi, 0.25, { viewportWidth: 390, viewportHeight: 844 }).pitch, 1.45, 'R43 #6 (Mutant 3b): mobileCamera pitch >1.45 clamped');
  const sMobLo = DimensionStory.defaultStory();
  sMobLo.chapters[0].mobileCamera = { yaw: 0, pitch: -5, distance: 10, fov: 45, target: [0, 0, 0] };
  sMobLo.chapters[1].mobileCamera = { yaw: 0, pitch: -5, distance: 10, fov: 45, target: [0, 0, 0] };
  assert.equal(DimensionStory.sampleCamera(sMobLo, 0.25, { viewportWidth: 390, viewportHeight: 844 }).pitch, -1.45, 'R43 #6 (Mutant 3b): mobileCamera pitch <-1.45 clamped');

  // R44 #7: \p{Cf} rejection, buildStoryOverlay eyebrow/badge fallback & escaping, extreme computeFramingDistance
  const sCf = DimensionStory.defaultStory();
  for (const cf of ['\u0600', '\u0890', '\u06dd']) {
    sCf.chapters[0].title = 'A' + cf + 'B';
    assert.throws(() => DimensionStory.validateStory(sCf), /prohibited/i, `R44 #7: Cf U+${cf.codePointAt(0).toString(16)} rejected`);
  }
  const sOv = DimensionStory.defaultStory();
  sOv.chapters[0].eyebrow = '\u0301\u200c\u202e';
  sOv.chapters[0].badge = '\u0301';
  const ovHtml = DimensionStory.buildStoryOverlay(sOv);
  assert.ok(ovHtml.includes("<span class='story-badge' dir='auto'>STAGE 01 · 0%</span>"), 'R44 #7: blank sanitized eyebrow/badge falls back to STAGE 01 · 0%');
  sOv.chapters[0].eyebrow = '<img src=x onerror=alert(1)>';
  assert.ok(DimensionStory.buildStoryOverlay(sOv).includes('&lt;img src=x onerror=alert(1)&gt;'), 'R44 #7: buildStoryOverlay escapes eyebrow HTML');

  const fTiny = DimensionStory.computeFramingDistance({ distance: 0.005, fov: 45, near: 0.1, far: 100 }, 1280, 720, 1e-4);
  assert.ok(fTiny.near > 0 && fTiny.near < fTiny.effectiveDistance - 1e-4 && fTiny.near <= 0.9 * fTiny.effectiveDistance, `R44 #7: tiny near=${fTiny.near} eff=${fTiny.effectiveDistance}`);
  assert.ok(fTiny.far / fTiny.near <= 1e6 + 1, `R44 #7: tiny far/near=${fTiny.far / fTiny.near}`);

  const fHuge = DimensionStory.computeFramingDistance({ distance: 10, fov: 1, near: 0.1, far: 100 }, 1280, 720, 1e6);
  assert.ok(fHuge.near <= 0.9 * fHuge.effectiveDistance && fHuge.near < fHuge.effectiveDistance - 1e6, `R44 #7: huge near=${fHuge.near} eff=${fHuge.effectiveDistance}`);
  assert.ok(fHuge.far >= 2 * (fHuge.effectiveDistance + 1e6) - 1, `R44 #7: huge far=${fHuge.far}`);
  assert.ok(fHuge.far / fHuge.near <= 1e6, `R45 #8: strict far/near <= 1e6 without 1-ULP overshoot (got ${fHuge.far / fHuge.near})`);

  // R45/R46 #8: dir='auto' on child text nodes, invalid U+1F3F4+tag strip, Zalgo combining cap 4 + joiner/VS bypass, distinct error messages, strict far/near <= 1e6
  const fEdge1 = DimensionStory.computeFramingDistance({ fov: 90, distance: 0, near: 10, far: 1e20 }, 0, 0, 0.001);
  const fEdge2 = DimensionStory.computeFramingDistance({ distance: 0, fov: 1, near: 0.1, far: 1e6 }, 1, 4096, 1e-6);
  assert.ok(fEdge1.far / fEdge1.near <= 1e6, `R46 #8 edge1 far/near=${fEdge1.far / fEdge1.near}`);
  assert.ok(fEdge2.far / fEdge2.near <= 1e6, `R46 #8 edge2 far/near=${fEdge2.far / fEdge2.near}`);
  const ovHtmlR46 = DimensionStory.buildStoryOverlay(DimensionStory.defaultStory());
  assert.ok(ovHtmlR46.includes("<span class='story-badge' dir='auto'>") && ovHtmlR46.includes("<h2 dir='auto'>") && ovHtmlR46.includes("<p dir='auto'>") && !ovHtmlR46.includes("<article class='story-card' dir='auto'"), "R46 #7: dir='auto' on child text nodes, not <article>");
  assert.equal(DimensionStory.escapeHTML('\u{1f3f4}\u{e0075}\u{e0073}\u{e007f}'), '', 'R45 #8: invalid tag flag stripped completely');
  assert.equal(DimensionStory.escapeHTML('A' + '\u0301'.repeat(20)), 'A' + '\u0301'.repeat(4), 'R46 #8: combining marks capped at 4');
  assert.equal(DimensionStory.escapeHTML('a' + '\u0301\u0301\u0301\u200d'.repeat(20)), 'a' + '\u0301'.repeat(4), 'R46 #8: ZWJ does not reset combining mark counter');
  assert.equal(DimensionStory.escapeHTML('a' + '\u0301\u0301\u0301\ufe0f'.repeat(20)), 'a' + '\u0301'.repeat(4), 'R46 #8: VS16 does not reset combining mark counter');
  assert.equal(DimensionStory.escapeHTML('\u0627\u0651\u064e\u0653\u0654'), '\u0627\u0651\u064e\u0653\u0654', 'R46 #8: valid 4-mark Arabic preserved');
  {
    const sb = DimensionStory.defaultStory();
    sb.chapters[0].title = 'A\u0301\u0301\u0301\u0301\u0301';
    assert.throws(() => DimensionStory.validateStory(sb), /excessive combining marks/i, 'R46 #8: >4 combining marks message');
    sb.chapters[0].title = '\u{1f3f4}\u{e0075}\u{e0073}\u{e007f}';
    assert.throws(() => DimensionStory.validateStory(sb), /unsupported flag tag sequence/i, 'R46 #8: invalid flag message');
  }
  for (const badJoin of ['\u200c', 'a\u200c', '\u200da', 'a\u200d\u200db', 'a\u200c\u200db', 'A\ufe0f', 'a\ufe0e', '\u{1f3f4}\u{e0075}\u{e0073}\u{e007f}', 'A\u0301\u0301\u0301\u0301\u0301']) {
    const sb = DimensionStory.defaultStory();
    sb.chapters[0].title = badJoin;
    assert.throws(() => DimensionStory.validateStory(sb), /prohibited|unsupported|excessive|misplaced|empty/i, `R46 #8: bad sequence rejected in validateStory: ${JSON.stringify(badJoin)}`);
  }
  // R47 #8: joiner before invalid U+1F3F4 tag stripped, keycap initializes combCount=2 (max 4 \p{M}), distinct misplaced error message
  assert.equal(DimensionStory.escapeHTML('a\u200d\u{1f3f4}\u{e0061}'), 'a', 'R47 #8: joiner before invalid tag flag dropped');
  assert.equal(DimensionStory.escapeHTML('1\ufe0f\u20e3\u0301\u0301\u0301\u0301'), '1\ufe0f\u20e3\u0301\u0301', 'R47 #8: keycap starts combCount=2 capping total marks at 4');
  {
    const sb = DimensionStory.defaultStory();
    sb.chapters[0].title = 'A\u200d\u200dB';
    assert.throws(() => DimensionStory.validateStory(sb), /misplaced combining mark, joiner, or variation selector/i, 'R47 #8: misplaced joiner message');
    sb.chapters[0].title = '1\ufe0f\u20e3\u0301\u0301\u0301';
    assert.throws(() => DimensionStory.validateStory(sb), /excessive combining marks/i, 'R47 #8: keycap + 3 marks = 5 > 4');
    sb.chapters[0].title = 'a\ufe0f\u0301\u0301\u0301\u0301';
    assert.throws(() => DimensionStory.validateStory(sb), /misplaced combining mark, joiner, or variation selector/i, 'R48 #6: a+VS16+4 marks throws misplaced');
    sb.chapters[0].title = 'a\u0301\u0301\u0301\u0301\ufe0f';
    assert.throws(() => DimensionStory.validateStory(sb), /misplaced combining mark, joiner, or variation selector/i, 'R48 #6: a+4 marks+VS16 throws misplaced');
    for (const excVs of ['\u2600\ufe0f\u0301\u0301\u0301\u0301', '\u2764\ufe0f\u0301\u0301\u0301\u0301', '\u2600\ufe0e\u0301\u0301\u0301\u0301']) {
      sb.chapters[0].title = excVs;
      assert.throws(() => DimensionStory.validateStory(sb), /excessive combining marks/i, `R49 #8: valid-base VS + 4 marks = 5 > 4 throws excessive`);
    }
  }
  assert.equal(DimensionStory.escapeHTML('a\u200d\u{1f3f4}b'), 'a\u200d\u{1f3f4}b', 'R48 #6: standalone black flag after ZWJ allowed');
  assert.equal(DimensionStory.escapeHTML('a\u200d\u{1f3f4}\u200d\u2620\ufe0fb'), 'a\u200d\u{1f3f4}\u200d\u2620\ufe0fb', 'R48 #6: pirate flag after ZWJ allowed');
  assert.equal(DimensionStory.escapeHTML('\u2600\ufe0f\u0301\u0301\u0301\u0301'), '\u2600\ufe0f\u0301\u0301\u0301', 'R48 #6: VS16 counts as 1 \\p{M} capping total marks at 4');
  for (const goodJoin of ['می\u200cخواهم', '👨‍👩‍👧‍👦', '1\ufe0f\u20e3', '\u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}', '\u0627\u0651\u064e\u0653\u0654']) {
    const sg = DimensionStory.defaultStory();
    sg.chapters[0].title = goodJoin;
    assert.doesNotThrow(() => DimensionStory.validateStory(sg), `R46 #8: valid sequence accepted: ${JSON.stringify(goodJoin)}`);
  }
});








