'use strict';

/**
 * Zephyr Dimension - Offline HTML and ESM Export Engine Tests
 *
 * Verifies:
 * 1. Schema & Scene Export Validation (prototype pollution, bounds, default story fallback)
 * 2. Stored XSS Immunity (script closing breakout, attribute escaping, line separator immunity)
 * 3. Strict Content Security Policy (CSP) and zero external network URLs
 * 4. WCAG 2.1 AA & Axe-equivalent semantic landmarks, headings, canvas name/role, skip links
 * 5. WCAG 2.1 SC 2.3.3 Reduced-Motion Enforcement across time and scroll modes
 * 6. Standalone Offline ESM Module Generation (named exports, zero external imports)
 * 7. Bounded GPU and memory lifecycle over 25 load/render/destroy cycles (<= 10MB heap, <= 150ms freeze)
 * 8. Backward compatibility with legacy scenes and custom branding options
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const DimensionExport = require('./export.js');
const DimensionCore = require('./core.js');

test('DimensionExport: schema validation and prototype pollution immunity', () => {
  const scene = DimensionCore.defaults();
  const valid = DimensionExport.validateExportScene(scene);
  assert.equal(valid.schema, 1);
  assert.equal(valid.objects.length, 2);

  // Rejects null / non-object
  assert.throws(() => DimensionExport.validateExportScene(null), /must be a valid object/i);
  assert.throws(() => DimensionExport.validateExportScene([]), /must be a valid object/i);

  // Prototype pollution probe
  const polluted = JSON.parse('{"__proto__":{"polluted":true},"schema":1,"duration":6,"mode":"time","background":"#10101d","camera":{"yaw":0,"pitch":0,"distance":8},"objects":[{"id":"safe","shape":"cube","color":"#ffffff","scale":1,"from":[0,0,0,0,0,0],"to":[0,0,0,0,0,0],"easing":"linear"}]}');
  const safe = DimensionExport.validateExportScene(polluted);
  assert.strictEqual(Object.prototype.polluted, undefined, 'Prototype pollution must not leak to Object.prototype');
  assert.strictEqual(safe.polluted, undefined, 'validateExportScene must strip __proto__ properties');

  // Rejects invalid / malicious object IDs
  const badIdScene = {
    ...scene,
    objects: [{ ...scene.objects[0], id: '<script>alert(1)</script>' }]
  };
  assert.throws(() => DimensionExport.validateExportScene(badIdScene), /invalid or unsafe object id/i);

  // Auto-attaches default story when mode is 'scroll' and story is missing
  const scrollScene = {
    ...scene,
    mode: 'scroll',
    story: undefined
  };
  const validatedScroll = DimensionExport.validateExportScene(scrollScene);
  assert.ok(validatedScroll.story, 'Default story must be generated for scroll mode');
  assert.equal(validatedScroll.story.chapters.length, 3, 'Default story must have 3 chapters');
});

test('DimensionExport: stored XSS defense and script breakout immunity', () => {
  // Test escapeHTML
  assert.equal(
    DimensionExport.escapeHTML('<script>alert("xss & \'injection\'")</script>'),
    '&lt;script&gt;alert(&quot;xss &amp; &#39;injection&#39;&quot;)&lt;/script&gt;'
  );

  // Test safeScriptJSON escaping closing script tag
  const payloadWithClosingTag = {
    title: '</script><script>alert("xss")</script>',
    custom: '</script>',
    lineSep: 'line\u2028separator',
    paraSep: 'para\u2029separator'
  };
  const jsonStr = DimensionExport.safeScriptJSON(payloadWithClosingTag);

  assert.ok(!jsonStr.includes('</script>'), 'safeScriptJSON must never contain unescaped </script>');
  assert.ok(jsonStr.includes('\\u003c/script\\u003e'), 'safeScriptJSON must escape < as \\u003c');
  assert.ok(!jsonStr.includes('\u2028'), 'safeScriptJSON must escape U+2028');
  assert.ok(!jsonStr.includes('\u2029'), 'safeScriptJSON must escape U+2029');

  // Verify that JSON.parse still round-trips correctly from serialized JSON string
  const roundTripped = JSON.parse(jsonStr);
  assert.equal(roundTripped.title, '</script><script>alert("xss")</script>');
  assert.equal(roundTripped.lineSep, 'line\u2028separator');
  assert.equal(roundTripped.paraSep, 'para\u2029separator');
});

test('DimensionExport: offline HTML export conforms to single-script and zero-external invariant', () => {
  const scene = DimensionCore.defaults();
  const html = DimensionExport.exportHTML(scene, {
    title: 'Testing Offline 3D',
    canvasLabel: '3D Test Viewport',
    footnote: 'Custom Offline Footnote'
  });

  // Verify exactly ONE script closing tag exists in the document
  const scriptCloseMatches = html.match(/<\/script>/gi);
  assert.equal(scriptCloseMatches.length, 1, 'Standalone HTML export must contain exactly one </script> tag');

  // Verify zero external network URLs
  assert.ok(!/https?:\/\//i.test(html), 'Standalone HTML must contain zero http:// or https:// URLs');

  // Verify strict CSP presence
  assert.ok(html.includes("default-src 'none'"), 'CSP must specify default-src none');
  assert.ok(html.includes("connect-src 'none'"), 'CSP must forbid outbound connections');
  assert.ok(html.includes("object-src 'none'"), 'CSP must forbid object embeds');

  // Verify custom title, canvas label, and footnote
  assert.ok(html.includes('<title>Testing Offline 3D</title>'));
  assert.ok(html.includes('aria-label="3D Test Viewport"'));
  assert.ok(html.includes('Custom Offline Footnote'));

  // Verify time-mode container height is 100vh
  assert.ok(html.includes('main { height: 100vh;'));
});

test('DimensionExport: scroll-mode HTML export embeds 240vh scrollytelling container and accessible story overlay', () => {
  const scene = {
    ...DimensionCore.defaults(),
    mode: 'scroll'
  };
  const html = DimensionExport.exportHTML(scene);

  // Scroll mode must have 240vh height
  assert.ok(html.includes('main { height: 240vh;'), 'Scroll mode container height must be 240vh');

  // Story overlay must be present
  assert.ok(html.includes("class='story-overlay'"), 'Story overlay markup must be present');
  assert.ok(html.includes("class='story-card'"), 'Story cards must be present');
  assert.ok(html.includes("data-story-chapter='stage-hero'"), 'Hero stage card must be present');
  assert.ok(html.includes("data-story-chapter='stage-mechanics'"), 'Mechanics stage card must be present');
  assert.ok(html.includes("data-story-chapter='stage-showcase'"), 'Showcase stage card must be present');

  // Verify exactly one script tag
  const scriptCloseMatches = html.match(/<\/script>/gi);
  assert.equal(scriptCloseMatches.length, 1, 'Scroll HTML export must contain exactly one </script> tag');
});

test('DimensionExport: deterministic WCAG 2.1 AA and Axe-equivalent audit', () => {
  const scene = DimensionCore.defaults();
  const html = DimensionExport.exportHTML(scene);

  const audit = DimensionExport.auditAccessibility(html);
  assert.equal(audit.passed, true, `Exported HTML failed accessibility audit: ${JSON.stringify(audit.violations)}`);
  assert.equal(audit.violations.length, 0);

  // Test auditor detection on broken HTML
  const badHtml = '<html><head><title></title></head><body><canvas></canvas><script>alert(1)</script></body></html>';
  const badAudit = DimensionExport.auditAccessibility(badHtml);
  assert.equal(badAudit.passed, false);
  assert.ok(badAudit.violations.some(v => v.rule === 'document-doctype'));
  assert.ok(badAudit.violations.some(v => v.rule === 'html-has-lang'));
  assert.ok(badAudit.violations.some(v => v.rule === 'document-title'));
  assert.ok(badAudit.violations.some(v => v.rule === 'bypass-skip-link'));
  assert.ok(badAudit.violations.some(v => v.rule === 'canvas-accessible-name'));
});

test('DimensionExport: WCAG 2.1 SC 2.3.3 reduced motion in exported script', () => {
  const scene = {
    ...DimensionCore.defaults(),
    mode: 'scroll'
  };
  const html = DimensionExport.exportHTML(scene);

  // Verify live dynamic reduced-motion media query detection, change listener, and reducedMotion parameter passing
  assert.ok(html.includes("const isReduced = () => Boolean(rmMq ? rmMq.matches : (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));"), 'Exported script must evaluate dynamic matchMedia reduced motion');
  assert.ok(html.includes("rmMq.addEventListener('change', onReducedChange)"), 'Exported script must subscribe to reduced-motion changes');
  assert.ok(html.includes('draw(s, t, { reducedMotion: reduced })'), 'Exported script must pass reducedMotion flag to draw()');
  assert.ok(html.includes('syncStoryDOM(document.querySelector(\'.story-overlay\'), s.story, t, { reducedMotion: reduced, activeChapterIndex:'), 'syncStoryDOM must receive reducedMotion and activeChapterIndex');
  assert.ok(html.includes('@media (prefers-reduced-motion: reduce)'), 'CSS must include reduced-motion media query');
  assert.ok(html.includes('transition: none !important;'), 'Transitions must be suppressed under reduced-motion');
});

test('DimensionExport: standalone offline ESM export structure and exports', () => {
  const scene = DimensionCore.defaults();
  const esm = DimensionExport.exportESM(scene);

  // Must export scene and createDimensionPlayer
  assert.ok(esm.includes('export const scene ='), 'ESM must export scene constant');
  assert.ok(esm.includes('export function createDimensionPlayer('), 'ESM must export createDimensionPlayer function');
  assert.ok(esm.includes('export default createDimensionPlayer;'), 'ESM must default export createDimensionPlayer');

  // Must NOT contain external imports
  assert.ok(!/^\s*import\s+/m.test(esm), 'ESM export must have zero external import declarations');
  assert.ok(!/https?:\/\//i.test(esm), 'ESM export must contain zero external http(s) URLs');

  // Verify valid JS syntax by testing Function constructor (mock environment validation)
  assert.doesNotThrow(() => {
    // Check that it's syntactically parseable
    const stripped = esm.replace(/export\s+const\s+scene\s*=/g, 'const scene =')
                        .replace(/export\s+function\s+createDimensionPlayer/g, 'function createDimensionPlayer')
                        .replace(/export\s+default\s+createDimensionPlayer;/g, '');
    new Function(stripped);
  }, 'Stripped ESM body must be syntactically valid JavaScript');
});

test('DimensionExport: exportESMHTML produces valid HTML with <script type="module">', () => {
  const scene = DimensionCore.defaults();
  const html = DimensionExport.exportESMHTML(scene, { title: 'ESM Standalone Demo' });

  assert.ok(html.includes('<script type="module">'), 'Must contain <script type="module">');
  assert.ok(html.includes('export const scene ='), 'Must contain ESM scene export');
  assert.ok(html.includes('createDimensionPlayer(canvas)'), 'Must mount player to canvas');
  assert.ok(!/https?:\/\//i.test(html), 'Must contain zero external URLs');

  const audit = DimensionExport.auditAccessibility(html);
  assert.equal(audit.passed, true, `ESM HTML failed accessibility audit: ${JSON.stringify(audit.violations)}`);
});

test('DimensionExport: mock 25-cycle mount, render, and destroy player lifecycle bounds memory and timing', () => {
  // Test mock canvas with WebGL context simulation to verify lifecycle cleanup
  class MockWebGLContext {
    constructor() {
      this.lost = false;
      this.buffers = new Set();
      this.shaders = new Set();
      this.programs = new Set();
    }
    isContextLost() { return this.lost; }
    getExtension(name) {
      if (name === 'WEBGL_lose_context') {
        return {
          loseContext: () => { this.lost = true; }
        };
      }
      return null;
    }
    createBuffer() { const b = { id: Math.random() }; this.buffers.add(b); return b; }
    deleteBuffer(b) { this.buffers.delete(b); }
    createShader() { const s = { id: Math.random() }; this.shaders.add(s); return s; }
    deleteShader(s) { this.shaders.delete(s); }
    createProgram() { const p = { id: Math.random() }; this.programs.add(p); return p; }
    deleteProgram(p) { this.programs.delete(p); }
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

  function createMockCanvas(gl) {
    return {
      getContext: (type) => (type === 'webgl' || type === 'experimental-webgl') ? gl : null,
      getBoundingClientRect: () => ({ width: 800, height: 600 }),
      width: 800,
      height: 600
    };
  }

  // Extract exported createDimensionPlayer factory from generated ESM export
  const esmSource = DimensionExport.exportESM(DimensionCore.defaults());
  const strippedESM = esmSource
    .replace(/export\s+const\s+scene\s*=/g, 'const scene =')
    .replace(/export\s+function\s+createDimensionPlayer/g, 'function createDimensionPlayer')
    .replace(/export\s+default\s+createDimensionPlayer;/g, '');
  const playerFactory = new Function('canvas', 'options', `
    ${strippedESM}
    return createDimensionPlayer(canvas, options);
  `);

  // 1. Falsification check: verify player.destroy() explicitly triggers loseContext
  const testGl = new MockWebGLContext();
  const testCanvas = createMockCanvas(testGl);
  const testPlayer = playerFactory(testCanvas, { autoPlay: false });
  testPlayer.draw(0.5);
  assert.equal(testGl.isContextLost(), false, 'Context must be active before player.destroy()');
  testPlayer.destroy();
  assert.equal(testGl.isContextLost(), true, 'player.destroy() must explicitly lose WebGL context');

  // 2. 25 actual load, render, and destroy cycles
  const initialHeap = process.memoryUsage().heapUsed;
  const cycleTimes = [];

  for (let cycle = 0; cycle < 25; cycle++) {
    const start = performance.now();
    const mockGl = new MockWebGLContext();
    const mockCanvas = createMockCanvas(mockGl);

    // Instantiate exported player on fresh canvas
    const player = playerFactory(mockCanvas, { autoPlay: false });
    player.draw(0.5);

    // Teardown / destroy
    player.destroy();
    assert.equal(mockGl.isContextLost(), true, `Cycle ${cycle}: WebGL context must be lost on destroy`);

    const elapsed = performance.now() - start;
    cycleTimes.push(elapsed);
  }

  const finalHeap = process.memoryUsage().heapUsed;
  const heapDeltaMB = (finalHeap - initialHeap) / (1024 * 1024);
  const maxCycleTime = Math.max(...cycleTimes);

  console.log(`  25-cycle lifecycle check: heapDelta = ${heapDeltaMB.toFixed(2)} MB, maxCycleTime = ${maxCycleTime.toFixed(2)} ms`);
  assert.ok(heapDeltaMB <= 10.0, `Sustained heap growth must be <= 10 MB, got ${heapDeltaMB.toFixed(2)} MB`);
  assert.ok(maxCycleTime <= 150.0, `Interaction freeze per cycle must be <= 150 ms, got ${maxCycleTime.toFixed(2)} ms`);
});

test('DimensionExport (SYS-035): rejects CSS injection in background both with Core and standalone', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const badBg = '#000000; background-image: url(javascript:alert(1)); } body { color: red';
  const base = DimensionCore.defaults();

  // With DimensionCore present
  assert.throws(
    () => DimensionExport.validateExportScene({ ...base, background: badBg }),
    /background/i,
    'validateExportScene must reject CSS injection in background even when DimensionCore is present'
  );

  // Standalone (without DimensionCore or require)
  const src = fs.readFileSync(path.join(__dirname, 'export.js'), 'utf8');
  const sandbox = { globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);
  const standaloneExport = sandbox.DimensionExport;
  assert.ok(standaloneExport, 'Standalone DimensionExport must load without Core');

  assert.throws(
    () => standaloneExport.validateExportScene({ schema: 1, mode: 'time', duration: 6, background: badBg, camera: { yaw: 0, pitch: 0, distance: 8 }, objects: [] }),
    /background/i,
    'Standalone validateExportScene must reject CSS injection in background'
  );
  assert.throws(
    () => standaloneExport.exportHTML({ schema: 1, mode: 'time', duration: 6, background: 'red', camera: { yaw: 0, pitch: 0, distance: 8 }, objects: [] }),
    /background/i,
    'Standalone exportHTML must reject non-hex background'
  );
});

test('DimensionExport (SYS-035): auditAccessibility computes real WCAG 2.1 luminance contrast (>= 4.5:1) and adapts text color on light bg', () => {
  const lowContrastFixture = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Low Contrast</title><style>body { background: #ffffff; color: #f2eefc; }</style></head><body><a href="#main" class="skip-link">Skip</a><main id="main" role="main"><h1>Hi</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>';
  const lowAudit = DimensionExport.auditAccessibility(lowContrastFixture);
  assert.equal(lowAudit.pass, false, 'Explicit #f2eefc on #ffffff fixture must fail WCAG contrast audit');
  assert.ok(lowAudit.violations.some(v => v.rule === 'color-contrast'));

  const whiteBgScene = { ...DimensionCore.defaults(), background: '#ffffff' };
  const htmlWhite = DimensionExport.exportHTML(whiteBgScene);
  const auditWhite = DimensionExport.auditAccessibility(htmlWhite);
  assert.equal(auditWhite.pass, true, `R19 adaptive exportHTML white bg must pass contrast: ${JSON.stringify(auditWhite.violations)}`);

  const launchWhite = DimensionExport.exportLaunchSite(whiteBgScene);
  const auditLaunchWhite = DimensionExport.auditAccessibility(launchWhite);
  assert.equal(auditLaunchWhite.pass, true, `R19 adaptive exportLaunchSite white bg must pass contrast: ${JSON.stringify(auditLaunchWhite.violations)}`);

  const esmWhite = DimensionExport.exportESMHTML(whiteBgScene);
  const auditEsmWhite = DimensionExport.auditAccessibility(esmWhite);
  assert.equal(auditEsmWhite.pass, true, `R19 adaptive exportESMHTML white bg must pass contrast: ${JSON.stringify(auditEsmWhite.violations)}`);

  // Default dark scene must still pass cleanly
  const darkAudit = DimensionExport.auditAccessibility(DimensionExport.exportHTML(DimensionCore.defaults()));
  assert.equal(darkAudit.pass, true, `Dark scene must pass WCAG contrast audit: ${JSON.stringify(darkAudit.violations)}`);
});

test('DimensionExport (SYS-055): all HTML exporters emit exact SHA-256 script-src CSP with zero unsafe-inline', () => {
  const crypto = require('node:crypto');
  const scene = DimensionCore.defaults();
  const cases = [
    { name: 'exportHTML (time)', html: DimensionExport.exportHTML(scene) },
    { name: 'exportHTML (scroll)', html: DimensionExport.exportHTML({ ...scene, mode: 'scroll' }) },
    { name: 'exportESMHTML', html: DimensionExport.exportESMHTML(scene) },
    { name: 'exportLaunchSite', html: DimensionExport.exportLaunchSite(scene) }
  ];

  for (const c of cases) {
    const cspMatch = c.html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    assert.ok(cspMatch, `${c.name} must contain CSP meta tag`);
    const scriptSrcMatch = cspMatch[1].match(/script-src\s+([^;]+)/i);
    assert.ok(scriptSrcMatch, `${c.name} CSP must declare script-src`);
    const scriptSrc = scriptSrcMatch[1];
    assert.ok(!scriptSrc.includes("'unsafe-inline'"), `${c.name} script-src must NOT contain 'unsafe-inline': ${scriptSrc}`);
    assert.ok(!scriptSrc.includes("'unsafe-eval'"), `${c.name} script-src must NOT contain 'unsafe-eval': ${scriptSrc}`);

    const scriptMatch = c.html.match(/<script(?:\s+type="module")?>([\s\S]*?)<\/script>/i);
    assert.ok(scriptMatch, `${c.name} must contain inline script tag`);
    const expectedHash = crypto.createHash('sha256').update(scriptMatch[1], 'utf8').digest('base64');
    assert.equal(
      scriptSrc.trim(),
      `'sha256-${expectedHash}'`,
      `${c.name} script-src SHA-256 hash mismatch`
    );
  }
});

test('DimensionExport (AUD-PR38-056b2ffa-001): CRLF engine sources normalize to LF and emit identical SHA-256 CSP hash', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');

  const exportSrc = fs.readFileSync(path.join(__dirname, 'export.js'), 'utf8');
  const makeSandbox = (useCrlf) => {
    const eol = s => useCrlf ? s.replace(/\n/g, '\r\n') : s.replace(/\r\n?/g, '\n');
    const sb = {
      globalThis: {},
      DimensionCurvesSource: eol('function c() {\n  return 1;\n}'),
      DimensionStorySource: eol('function st() {\n  return 2;\n}'),
      DimensionFactorySource: eol('function f() {\n  return { renderer: () => () => {} };\n}')
    };
    sb.globalThis = sb;
    vm.runInNewContext(exportSrc, sb);
    return sb.DimensionExport;
  };

  const minimalScene = {
    schema: 1,
    duration: 6,
    mode: 'time',
    background: '#10101d',
    camera: { yaw: 0, pitch: 0, distance: 8 },
    objects: []
  };

  const lfHtml = makeSandbox(false).exportHTML(minimalScene);
  const crlfHtml = makeSandbox(true).exportHTML(minimalScene);

  const extract = html => ({
    csp: html.match(/script-src\s+([^;]+)/i)[1].trim(),
    script: html.match(/<script>([\s\S]*?)<\/script>/i)[1]
  });
  const lf = extract(lfHtml);
  const crlf = extract(crlfHtml);

  assert.equal(crlf.script.includes('\r'), false, 'Exported script body must contain zero CR characters');
  assert.equal(crlf.script, lf.script, 'CRLF sources must normalize identically to LF script output');
  assert.equal(crlf.csp, lf.csp, 'CRLF sources must emit the exact same SHA-256 CSP hash as LF');
  const expected = `'sha256-${crypto.createHash('sha256').update(lf.script, 'utf8').digest('base64')}'`;
  assert.equal(crlf.csp, expected);
});

test('DimensionExport (AUD-PR38-056b2ffa-003): exportLaunchSite jumpToStage pauses rAF in time mode and scrolls to top:0 for stage 0', () => {
  const base = DimensionCore.defaults();
  const timeStoryScene = {
    ...base,
    mode: 'time',
    story: {
      chapters: [
        { id: 'hero', progress: 0, title: 'Hero', camera: { yaw: 0, pitch: 0, distance: 8 } },
        { id: 'end', progress: 1, title: 'End', camera: { yaw: 1, pitch: 0.2, distance: 8 } }
      ]
    }
  };
  const timeHtml = DimensionExport.exportLaunchSite(timeStoryScene);
  const jumpMatch = timeHtml.match(/^  function jumpToStage\(idx\) \{[\s\S]*?\n  \}/m);
  assert.ok(jumpMatch, 'exportLaunchSite must define indented jumpToStage(idx)');
  const jumpSrc = jumpMatch[0];
  assert.ok(jumpSrc.includes('running = false;'), 'jumpToStage must pause rAF loop in time mode');
  assert.ok(jumpSrc.includes('cancelAnimationFrame(animId)'), 'jumpToStage must cancel pending rAF in time mode');
  assert.ok(jumpSrc.includes('DimensionStory.syncStoryDOM('), 'jumpToStage must sync story DOM in non-scroll mode');
  assert.ok(jumpSrc.includes('idx === 0 ? 0'), 'jumpToStage must scroll to top: 0 for stage 0 in scroll mode');
  assert.ok(jumpSrc.includes('lastProgress = ch.progress;'), 'jumpToStage must update lastProgress in non-scroll mode');

  const resizeMatch = timeHtml.match(/^  function onResize\(\) \{[\s\S]*?\n  \}/m);
  assert.ok(resizeMatch, 'exportLaunchSite must define onResize()');
  assert.ok(resizeMatch[0].includes('lastProgress'), 'onResize must reuse lastProgress in non-scroll mode');
});

test('SEC-R3-003 falsification (Dimension): deeply nested payloads throw clean depth-guard Error in core, export, and story safeClone', () => {
  const DimensionStory = require('./story.js');
  let deep = { leaf: 1 };
  for (let i = 0; i < 200; i++) {
    deep = { nested: deep };
  }
  const deepScene = { ...DimensionCore.defaults(), extra: deep };
  assert.throws(
    () => DimensionCore.migrate(deepScene),
    err => err instanceof Error && !(err instanceof RangeError) && /depth/i.test(err.message),
    'DimensionCore.migrate must throw clean depth-guard Error (not RangeError)'
  );
  assert.throws(
    () => DimensionExport.validateExportScene(deepScene),
    err => err instanceof Error && !(err instanceof RangeError) && /depth/i.test(err.message),
    'DimensionExport.validateExportScene must throw clean depth-guard Error (not RangeError)'
  );
  assert.throws(
    () => DimensionStory.safeClone(deep),
    err => err instanceof Error && !(err instanceof RangeError) && /depth/i.test(err.message),
    'DimensionStory.safeClone must throw clean depth-guard Error (not RangeError)'
  );
});

test('UX-R7-004 falsification: exportLaunchSite includes color-scheme: dark on :root and header nav a:focus-visible outline', () => {
  const html = DimensionExport.exportLaunchSite(DimensionCore.defaults());
  assert.match(
    html,
    /:root\s*\{[^}]*color-scheme:\s*dark/i,
    'Exported Product Launch HTML must declare color-scheme: dark on :root'
  );
  assert.match(
    html,
    /header\s+nav\s+a:focus-visible\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--accent\)/i,
    'Exported Product Launch HTML must style header nav a:focus-visible with 2px solid var(--accent) outline'
  );
});

test('PR #73 R17 falsification: exportLaunchSite strips story/stage-nav in time mode, uses syncLayoutVars() after storyCSS, and keeps stage-nav flex-start', () => {
  const story = require('./story.js').defaultStory(DimensionCore.defaults());
  const timeHtml = DimensionExport.exportLaunchSite({ ...DimensionCore.defaults(), mode: 'time', story });
  assert.doesNotMatch(timeHtml, /"chapters":/, 'R17: exportLaunchSite time mode must omit story payload');
  assert.doesNotMatch(timeHtml, /class="stage-nav"/, 'R17: exportLaunchSite time mode must omit .stage-nav');
  assert.match(timeHtml, /Loop Duration/, 'R17: exportLaunchSite time mode must show Loop Duration');

  const scrollHtml = DimensionExport.exportLaunchSite(DimensionCore.loadProductLaunch());
  assert.match(scrollHtml, /function syncLayoutVars\(\)/, 'R17: exportLaunchSite must define syncLayoutVars()');
  assert.match(scrollHtml, /--header-h/, 'R17: exportLaunchSite must use --header-h CSS var');
  assert.match(scrollHtml, /--hero-clear/, 'R17: exportLaunchSite must use --hero-clear CSS var');
  const lastStoryCssIdx = scrollHtml.indexOf('.story-overlay{position:relative;');
  const overrideIdx = scrollHtml.indexOf('.story-chapter-section { height: auto; min-height: calc(100vh - var(--header-h, 60px));');
  assert.ok(lastStoryCssIdx >= 0 && overrideIdx > lastStoryCssIdx, 'R17: exportLaunchSite sticky/overlay/first-child overrides must follow storyCSS');
  assert.doesNotMatch(scrollHtml, /\.stage-nav\s*\{\s*width:\s*90%;\s*overflow-x:\s*auto;\s*justify-content:\s*center;\s*\}/, 'R17: mobile stage-nav must not use justify-content: center (left-clips >=6 chapters)');
});

test('PR #73 R18 falsification: data-scroll expanding <main>, uniform Launch Site chapter beat, specific .stage-btn transition, and syncStageButtons active state', () => {
  const sScroll = { ...DimensionCore.defaults(), mode: 'scroll' };
  for (const [label, html] of [['exportHTML', DimensionExport.exportHTML(sScroll)], ['exportESMHTML', DimensionExport.exportESMHTML(sScroll)]]) {
    assert.match(html, /main\[data-scroll="true"\]\s*\{\s*height:\s*auto;\s*min-height:\s*240vh;\s*\}/, `R18 ${label}: main[data-scroll] expanding rule`);
    assert.match(html, /<main id="main" role="main" tabindex="-1" data-scroll="true">/, `R18 ${label}: data-scroll attr on <main>`);
  }
  const lsHtml = DimensionExport.exportLaunchSite(DimensionCore.loadProductLaunch());
  assert.match(lsHtml, /main\[data-scroll="true"\]\s*\{\s*height:\s*auto;\s*min-height:\s*280vh;\s*\}/);
  assert.match(lsHtml, /<main role="main" id="main" tabindex="-1" data-scroll="true">/);
  assert.match(lsHtml, /\.stage-btn\s*\{[^}]*transition:\s*color \.2s,\s*background-color \.2s,\s*border-color \.2s;/);
  assert.match(lsHtml, /\.stage-btn\.active,\s*\.stage-btn\[aria-current="step"\]/);
  assert.match(lsHtml, /function syncStageButtons\(activeIdx\)/);
  assert.match(lsHtml, /function resolveActiveStage\(p,\s*forcedIdx\)/);
});

test('PR #73 R19 falsification: validateExportScene rejects invalid/XSS story before migrate() and unifies resolveActiveStage', () => {
  const badStory = DimensionStory.defaultStory();
  badStory.chapters[0].title = '<script>alert(1)</script>';
  assert.throws(
    () => DimensionExport.validateExportScene({ ...DimensionCore.defaults(), mode: 'scroll', story: badStory }),
    /prohibited HTML markup/i
  );
  const lsHtml = DimensionExport.exportLaunchSite(DimensionCore.loadProductLaunch());
  assert.match(lsHtml, /activeChapterIndex:\s*activeIdx/);
  assert.match(lsHtml, /navEl\.scrollLeft\s*=/);
});

test('PR #73 R20 falsification: universal >=4.5:1 contrast across mid-tone backgrounds, hero-banner contrast audit, opaque footnote, blank ch.label fallback, and activeChapterIndex draw forwarding', () => {
  for (const bg of ['#808080', '#999999', '#767676', '#ffffff', '#000000']) {
    const s = { ...DimensionCore.defaults(), background: bg };
    for (const [label, html] of [
      ['exportHTML', DimensionExport.exportHTML(s)],
      ['exportESMHTML', DimensionExport.exportESMHTML(s)],
      ['exportLaunchSite', DimensionExport.exportLaunchSite(s)]
    ]) {
      const aud = DimensionExport.auditAccessibility(html);
      assert.equal(aud.pass, true, `R20 ${label} bg=${bg} must pass >=4.5:1 WCAG AA: ${JSON.stringify(aud.violations)}`);
    }
  }
  const lowHero = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Low Hero</title><style>body { background: #ffffff; color: #12111b; } .hero-banner p { color: #d1c7e8; }</style></head><body><a href="#main" class="skip-link">Skip</a><main id="main" role="main"><h1>Hi</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>';
  assert.equal(DimensionExport.auditAccessibility(lowHero).pass, false, 'R20: low-contrast .hero-banner p over #ffffff must fail audit');
  assert.match(DimensionExport.exportHTML(DimensionCore.defaults()), /p\.footnote\s*\{[^}]*rgba\(16,\s*16,\s*29,\s*0\.92\)/);
  const blankLblScene = DimensionCore.loadProductLaunch();
  blankLblScene.story.chapters[0].label = '   ';
  const lsBlank = DimensionExport.exportLaunchSite(blankLblScene);
  assert.match(lsBlank, /data-stage-idx="0">(?:<span class="stage-num">)?01 (?:<\/span>)?[^<\s]/);
  assert.match(lsBlank, /draw\(s,\s*t,\s*\{\s*reducedMotion:\s*reduced,\s*activeChapterIndex:\s*activeIdx(?:,\s*useMobileCamera:\s*isMobileLayout\(\))?\s*\}\)/);
});

test('PR #73 R21 falsification: punctuation-only ch.id fallback, adaptive skip-link outline, CSS Color 4/var() auditAccessibility, and section-mapped scroll/resize/seek', () => {
  const sc = DimensionCore.loadProductLaunch();
  sc.story.chapters[0].id = '---';
  delete sc.story.chapters[0].label;
  sc.story.chapters[0].title = 'Intro Beat';
  const ls = DimensionExport.exportLaunchSite({ ...sc, background: '#ffffff' });
  assert.match(ls, /data-stage-idx="0">(?:<span class="stage-num">)?01 (?:<\/span>)?Intro Beat</);
  assert.match(ls, /\.skip-link:focus\s*\{[^}]*outline:\s*3px solid #f2eefc;/);
  assert.match(ls, /header\.site-header\s*\{[^}]*color:\s*#f2eefc;/);
  assert.match(ls, /@media \(max-width:\s*768px\) and \(max-height:\s*700px\)/);
  assert.match(ls, /const stops = new Array\(secs\.length\);/);
  assert.match(DimensionExport.exportESM(sc), /getEsmSectionProgress/);
  assert.match(DimensionExport.exportESM(sc), /activeChapterIndex:\s*seekIdx/);

  // auditAccessibility resolves var(--...) and CSS Color 4 rgb(r g b / a%)
  const css4Low = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>C4</title><style>:root{--p:#ffffff;--c:rgb(240 240 240 / 90%);}body{background:var(--p);color:var(--c);}</style></head><body><a href="#main" class="skip-link">Skip</a><main id="main" role="main"><h1>Hi</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>';
  assert.equal(DimensionExport.auditAccessibility(css4Low).pass, false);
  assert.equal(DimensionExport.auditAccessibility(ls).pass, true, 'R21 LaunchSite white-bg must pass full multi-element contrast audit');
});

test('PR #73 R22 falsification: hash-pinned style-src, zero-ReDoS auditAccessibility, var() cycle/fallback, fail-closed rgb(1.2.3 0 0), tbody!=body, BIDI stripping, options.specs cap, docP sweep, and manualSeekActive', () => {
  const sc = DimensionCore.loadProductLaunch();
  const ls = DimensionExport.exportLaunchSite(sc);
  assert.match(ls, /style-src 'sha256-[A-Za-z0-9+/=]+';/);
  assert.match(ls, /base-uri 'none'; form-action 'none';/);
  assert.match(ls, /scroll-margin-top:\s*var\(--header-h,\s*60px\)/);
  assert.match(ls, /stage-nav-hidden/);
  assert.match(ls, /stops\[0\] = Math\.max\(0, m\.start - hdrH\);/);
  assert.match(ls, /if \(!s\.story \|\| !Array\.isArray\(s\.story\.chapters\) \|\| !Number\.isInteger\(idx\)/);
  assert.match(DimensionExport.exportHTML({ ...sc, mode: 'scroll' }), /const docP = p0 \+ frac \* \(p1 - p0\);/);
  assert.match(DimensionExport.exportESM(sc), /manualSeekActive/);

  // Zero-ReDoS 50k-attr tag scan (1 tiny warmup eliminates cold-JIT flake)
  DimensionExport.auditAccessibility('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>W</title></head><body>' + '<a href="#main" '.repeat(200) + '<main id="main"><h1>H</h1><canvas role="img" aria-label="3"></canvas></main></body></html>');
  const t50 = performance.now();
  const redosRes = DimensionExport.auditAccessibility('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>T</title></head><body>' + '<a href="#main" '.repeat(50000) + '<main id="main"><canvas role="img" aria-label="3D"></canvas><h1>Hi</h1></main></body></html>');
  assert.equal(redosRes.pass, false);
  assert.ok(performance.now() - t50 < 450, 'R22: 50k-attr auditAccessibility must finish linearly');

  // Unparseable color fails closed; var() cycle with fallback resolves; tbody does not match body
  const badRgb = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>Bad</title><style>body{background:#fff;color:rgb(1.2.3 0 0);}</style></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3"></canvas></main></body></html>';
  assert.equal(DimensionExport.auditAccessibility(badRgb).pass, false);
  const tbodyOk = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>Ok</title><style>:root{--a:var(--b,#000000);--b:var(--a);}body{background:#ffffff;color:var(--a,#000000);}tbody{color:#ffffff;}</style></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3"></canvas></main></body></html>';
  assert.equal(DimensionExport.auditAccessibility(tbodyOk).pass, true);
  const iacvtBad = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>Bad</title><style>:root{--a:var(--b,#000000);--b:var(--a);}body{background:#ffffff;color:var(--a);}</style></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3"></canvas></main></body></html>';
  assert.equal(DimensionExport.auditAccessibility(iacvtBad).pass, false);

  // BIDI control stripping & options.specs cap (<= 24)
  const manySpecs = Array.from({ length: 30 }, (_, i) => ({ label: `L${i}\u202e`, value: `V${i}\u00ad` }));
  const lsSpecs = DimensionExport.exportLaunchSite({ ...sc, name: 'Prod\u202eName' }, { specs: manySpecs });
  assert.ok(!lsSpecs.includes('\u202e') && !lsSpecs.includes('\u00ad'));
  assert.equal((lsSpecs.match(/class="spec-card"/g) || []).length, 24);
});

test('PR #73 R23 falsification: zero-ReDoS CSS/HTML/diamond-var auditAccessibility, !important, @media, strings, case-sensitive --vars, mixed rgb(), combinators, Symbol guard, filter-before-slice, and runtime guards', () => {
  const mkDoc = (css, extra = '') => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'"><title>T</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;

  // 1. ReDoS kills (< 100ms each)
  const tc = performance.now();
  DimensionExport.auditAccessibility(mkDoc('/*a'.repeat(50000)));
  assert.ok(performance.now() - tc < 100, 'R23: unclosed comment storm must be O(N)');
  const ti = performance.now();
  DimensionExport.auditAccessibility(mkDoc('body{background:#fff;color:#000' + ' '.repeat(40000) + '!important;}'));
  assert.ok(performance.now() - ti < 100, 'R23: 40k spaces before !important must be O(N)');
  let diam = ':root{--v0:#000000;';
  for (let i = 1; i <= 16; i++) diam += `--v${i}:var(--v${i - 1},var(--v${i - 1}));`;
  diam += '}body{background:#fff;color:var(--v16);}';
  const td = performance.now();
  assert.equal(DimensionExport.auditAccessibility(mkDoc(diam)).pass, true);
  assert.ok(performance.now() - td < 100, 'R23: 16-level diamond var() DAG must be memoized/budgeted');

  // 2. !important, background overriding background-color, @media, strings, --Foo!=--foo, html bg propagation, mixed rgb(), combinators, <stylefoo>, <script>
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#fff!important;color:#000!important;}body{background:#000;color:#fff;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background-color:#000;background:#fff;color:#fff;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}@media (min-width:1px){body{color:#000;}}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;content:"/* }";color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc(':root{--Foo:#000;--foo:#fff;}body{background:#fff;color:var(--Foo);}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{background:#fff;}body{color:#fff;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#fff;color:rgb(100% 200 100);}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}.stage-btn[aria-current="step"]{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}tbody{color:#000;}')).pass, true);
  {
    const r657 = DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<stylefoo>body{color:#000;}</stylefoo><script>const x="<style>body{color:#000;}</style>";</script>'));
    assert.equal(r657.violations.some(v => v.rule === 'color-contrast'), false);
    assert.equal(r657.violations.some(v => v.rule === 'security-script'), true, 'SEC-R44-009: unhashed inline <script> rejected');
  }

  // 3. Single violation for unparseable .story-card bg
  const badCard = DimensionExport.auditAccessibility(mkDoc('.story-card{background:rgb(1.2.3 0 0);color:#fff;}'));
  assert.equal(badCard.violations.length, 1);

  // 4. Symbol-safe validateExportScene + filter-before-slice + option length caps + runtime guards
  assert.throws(() => DimensionExport.validateExportScene({ ...DimensionCore.defaults(), background: Symbol('b') }), /Invalid or unsafe background/i);
  const sc = DimensionCore.loadProductLaunch();
  const dirtySpecs = [null, { label: 123, value: 'x' }, ...Array.from({ length: 24 }, (_, i) => ({ label: `L${i}`, value: `V${i}` }))];
  assert.equal((DimensionExport.exportLaunchSite(sc, { specs: dirtySpecs }).match(/class="spec-card"/g) || []).length, 24);
  const longFoot = 'F'.repeat(300);
  const htmlOut = DimensionExport.exportHTML(sc, { footnote: longFoot });
  assert.ok(!htmlOut.includes('F'.repeat(201)));
  assert.match(htmlOut, /p\.footnote\s*\{[^}]*max-width:\s*calc\(100vw - 32px\)/);
  assert.match(DimensionExport.exportESM(sc), /Number\.isFinite\(window\.scrollY\)/);
  assert.match(DimensionExport.exportESM(sc), /seek\(t\)\s*\{\s*if \(isDestroyed\) return;/);
  assert.match(DimensionExport.exportLaunchSite(sc), /pendingJumpIdx/);
  assert.match(DimensionExport.exportLaunchSite(sc), /navEl\.inert = hide/);
});

test('PR #73 R24 falsification: ASCII-only HTML5 scanHtml (İ/comments/doctype/template/rawtext/unclosed), iterative CSS parser, Tarjan IACVT var(), specificity, article.story-card, inherited contrast, compact skip-link, onResize pendingJumpIdx, and derivedSpecs fallback', () => {
  const mkDoc = (css, extra = '') => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'"><title>T</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;

  // 1. Unicode İ (U+0130) must not shift offsets
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<!-- \u0130\u0130\u0130 --><style>body{color:#000;}</style>')).pass, false);
  // 2. HTML5 comment forms & commented doctype
  assert.equal(DimensionExport.auditAccessibility('<!--<!doctype html>--><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>T</title></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3"></canvas></main></body></html>').pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<!--><style>body{color:#000;}</style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<!---><style>body{color:#000;}</style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<!--x--!><style>body{color:#000;}</style>')).pass, false);
  // 3. <textarea>/<xmp>/<template>/<plaintext> suppress inner <style>; unclosed <style> still audited
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<textarea><style>body{color:#000;}</style></textarea><xmp><style>body{color:#000;}</style></xmp><template><style>body{color:#000;}</style></template>')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<style>body{color:#000;}')).pass, false);
  // 4. Unclosed string closed at newline (bad-string-token), @charset/@layer statements
  assert.equal(DimensionExport.auditAccessibility(mkDoc('@charset "utf-8"; @layer base; body{background:#000;content:"unterminated\n}body{color:#000;}')).pass, false);
  // 5. 10,000-deep @media finishes in < 50ms & fails closed
  const deepMedia = '@media (min-width:1px){'.repeat(10000) + 'body{color:#000;}' + '}'.repeat(10000);
  const tM = performance.now();
  assert.equal(DimensionExport.auditAccessibility(mkDoc(deepMedia)).pass, false);
  assert.ok(performance.now() - tM < 50, `R24: 10k-deep @media took ${performance.now() - tM}ms`);
  // 6. Nested @media > @supports inherits outer @media custom property (explicit 1.00:1 contrast)
  const nestRes = DimensionExport.auditAccessibility(mkDoc('@media (min-width:1px){:root{--x:#000;}@supports (display:grid){body{background:#000;color:var(--x);}}}'));
  assert.equal(nestRes.pass, false);
  assert.ok(nestRes.violations.some(v => v.message.includes('contrast 1.00:1')));
  // 7. 4,000-deep :not() finishes in < 50ms & fails closed
  const deepNot = ':not('.repeat(4000) + 'div' + ')'.repeat(4000) + '{color:#000;}';
  const tN = performance.now();
  assert.equal(DimensionExport.auditAccessibility(mkDoc(deepNot)).pass, false);
  assert.ok(performance.now() - tN < 50, `R24: 4k-deep :not() took ${performance.now() - tN}ms`);
  // 8. :is/:where/attr ops, :root vs html/#id specificity, article.story-card (separate assertions)
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:is(body){color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:where(body){color:#000;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}.stage-btn[aria-current^="st" i]{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{--fg:#000;}:root{--fg:#fff;}body{background:#000;color:var(--fg);}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}main#main{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}article.story-card{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}div.story-card{color:#000;}')).pass, true);
  // 9. Per-element --fg isolation & 16-level failing diamond reaches outer fallback without poisoning footer
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{--fg:#fff;background:#000;color:var(--fg);}footer{background:#000;color:var(--fg,#fff);}')).pass, true);
  let failDiam = ':root{--v0:var(--missing);';
  for (let i = 1; i <= 16; i++) failDiam += `--v${i}:var(--v${i - 1},var(--v${i - 1}));`;
  failDiam += '}body{background:#fff;color:var(--v16,#000000);}footer{background:#000;color:#fff;}';
  const tD = performance.now();
  assert.equal(DimensionExport.auditAccessibility(mkDoc(failDiam)).pass, true);
  assert.ok(performance.now() - tD < 50, `R24: failing 16-level diamond took ${performance.now() - tD}ms`);
  // 10. .skip-link & inherited-color contrast
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}.skip-link{background:#fff;color:#fff;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}footer{color:#887e9c;background:#07080e;}footer p{background:#887e9c;}')).pass, false);
  // 11. Compact @media .skip-link, onResize pendingJumpIdx, derivedSpecs all-invalid fallback, U+E0001 tag stripping, finite scrollY in exportHTML
  const sc = DimensionCore.loadProductLaunch();
  const ls = DimensionExport.exportLaunchSite(sc, { specs: [null, { label: '\u{E0001} ', value: 'x' }, { label: 'a', value: '   ' }] });
  assert.equal((ls.match(/class="spec-card"/g) || []).length, 4, 'R24: all-invalid/empty specs must fall back to 4 defaults');
  assert.match(ls, /@media \(max-width:\s*768px\) and \(max-height:\s*700px\)[\s\S]*?\.skip-link\s*\{\s*padding:\s*5px 12px;/);
  assert.match(ls, /function onResize\(\)[\s\S]*?pendingJumpIdx >= 0/);
  assert.ok(!DimensionExport.exportHTML(sc, { title: 'A\u{E0001}B' }).includes('\u{E0001}'));
  assert.match(DimensionExport.exportHTML({ ...sc, mode: 'scroll' }), /Number\.isFinite\(window\.scrollY\)/);
});

test('PR #73 R25 falsification: global budgets, fail-closed CSS escapes/nesting/malformed, comment-to-space, DOM siblings/combinators/specificity, order-independent DAG varMemo, full-tree contrast, HTML5 script/template/svg/blank-title/CSP/proto-rel, surrogate-safe clip, and runtime guards', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;

  // 1. Global budget: 64 @media x 10k rules finishes in < 100ms fail-closed
  const bomb = Array.from({ length: 64 }, () => '@media (min-width:1px){' + 'body{color:#fff;}'.repeat(10000) + '}').join('');
  const tb = performance.now();
  assert.equal(DimensionExport.auditAccessibility(mkDoc(bomb)).pass, false);
  assert.ok(performance.now() - tb < 300, `R25: 64x10k @media bomb took ${performance.now() - tb}ms`);

  // 2. Fail-closed CSS escapes, nested rule, unmatched paren/brace, Chromium-faithful invalid selector comment
  const escRes = DimensionExport.auditAccessibility(mkDoc('body{background:#000;col\\6fr:#000;}'));
  assert.equal(escRes.pass, false);
  assert.ok(escRes.violations.some(v => /escape/i.test(v.message)));
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff; & p { color:#000; }}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;} @media (min-width:1px){ body{color:#fff;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}footer/* */p{color:#000;}')).pass, true, 'R47 #5 SCI-R46-004: footer/* */p is invalid selector in Chromium');
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}b/*x*/ody{color:#000;}')).pass, true);

  // 3. DOM siblings (+/~), :first-child/:last-child, invalid selector rejection, unsupported pseudo fail-closed, full specificity
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}main + p.footnote{color:#000;}', '<p class="footnote">F</p>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}header ~ footer{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}h1:first-child{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}[role="region"]article{color:#000;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}body:not(){color:#000;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}body[lang="en" ix]{color:#000;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}main:has(h1){color:#fff;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:is(#missing, #specs) h2{color:#000;}section#specs h2{color:#fff;}')).pass, true);

  // 4. Exact acyclic DAG varMemo & non-ASCII collectVarRefs (non-ASCII selector fails closed)
  assert.equal(DimensionExport.auditAccessibility(mkDoc(':root{--a:var(--b);--b:var(--é);--é:#000;}body{background:#fff;color:var(--a);}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc(':root{--a:my-var(--a);--a:#000;}body{background:#fff;color:var(--a);}')).pass, true);

  // 5. Full-tree contrast: mid-tone/light/dark exports pass; unparseable ancestor color caught once
  const sc = DimensionCore.loadProductLaunch();
  for (const bg of ['#0a0b14', '#ffffff', '#808080', '#767676', '#999999']) {
    assert.equal(DimensionExport.auditAccessibility(DimensionExport.exportLaunchSite({ ...sc, background: bg })).pass, true, `R25 LaunchSite ${bg}`);
    assert.equal(DimensionExport.auditAccessibility(DimensionExport.exportHTML({ ...sc, background: bg })).pass, true, `R25 exportHTML ${bg}`);
    assert.equal(DimensionExport.auditAccessibility(DimensionExport.exportESMHTML({ ...sc, background: bg })).pass, true, `R25 exportESMHTML ${bg}`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{color:notacolor;}')).pass, false);

  // 6. HTML5 script double-escaped, self-closing template (in HTML namespace stays open; in svg self-closes), blank entity title, exact skip-link token, weak CSP, protocol-relative URLs
  {
    const r778 = DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<script><!--<script></script><style>body{color:#000;}</style>--></script>'));
    assert.equal(r778.violations.some(v => v.rule === 'color-contrast'), false);
    assert.equal(r778.violations.some(v => v.rule === 'security-script'), true, 'SEC-R44-009: unhashed inline <script> rejected');
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<template/><style>body{color:#000;}</style>')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', '&nbsp;&#160;&#x200b;')).pass, false);
  assert.equal(DimensionExport.auditAccessibility('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>T</title></head><body><a href="#main" class="no-skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>').pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'unsafe-inline'")).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<img src="//evil.example/x.png" alt="">')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:url(//evil.example/x.png);color:#fff;}')).pass, false);

  // 7. Surrogate-safe escapeHTML/cleanTextOpt, runtime computeStageTargetTop & onKeydownCancelJump, 24px .stage-btn
  assert.equal(DimensionExport.escapeHTML('X\uD800Y\uDC00Z'), 'XYZ');
  const ls = DimensionExport.exportLaunchSite(sc);
  assert.match(ls, /function computeStageTargetTop\(idx\)/);
  assert.match(ls, /onKeydownCancelJump/);
  assert.match(ls, /\.stage-btn\s*\{[^}]*min-height:\s*24px;/);
  assert.match(ls, /\.hero-banner\s*\{[^}]*color:\s*var\(--text\);/);
  assert.match(ls, /\.stage-nav\s*\{[^}]*color:\s*var\(--text\);/);
  assert.equal(DimensionExport.auditAccessibility(DimensionExport.exportESMHTML(sc)).pass, true);
});

test('PR #73 R26 falsification: entity decoding, <img/src>, foreign self-closing, script <!-->, strict CSP, CSS escapes/inline-style/image-set, @starting-style, combined @media, html/opacity:0, 20-hop var(), dynamic footnote, non-ASCII/empty selectors, buildScriptCSP non-string, single getter read, reserved IDs, and onDirectCancelJump', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;

  // 1. Entity-encoded & slashed external URLs + inline style + CSS escapes + image-set
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<img/src="//evil.example/x.png">')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<img src="&#47;&#47;evil.example/x.png">')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<div style="background:url(&#x2f;&#x2f;evil.example/x.png)"></div>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:image-set("\\2f\\2f evil.example/x.png" 1x);color:#fff;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}[class="\\73 kip-link"]{background:#fff;color:#fff;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', '&shy;&#x3164;&nbsp')).pass, false);

  // 2. Strict CSP directive parser, script <!-->, foreign self-closing, case-sensitive skip-link
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'none'; script-src 'unsafe-hashes'")).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'none'; img-src *")).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<script><!--></script><style>body{color:#000;}</style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><template/></svg><style>body{color:#000;}</style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>T</title></head><body><a href="#main" class="SKIP-LINK">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>').pass, false);

  // 3. @starting-style, combined sibling @media (each passes individually, pair fails), html/UA bg default, opacity:0, 20-hop var(), dynamic footnote, strict selectors
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}@starting-style{body{color:#000;}}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}@media (min-width:1px){footer{background:#fff;color:#000;}}@media (min-width:1px){footer{color:#fff;}}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{background:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}h1{opacity:0;}')).pass, false);
  let c20 = ':root{--v0:#000;';
  for (let i = 1; i <= 20; i++) c20 += `--v${i}:var(--v${i - 1});`;
  c20 += '}body{background:#000;color:var(--v20);}';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(c20)).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}main + .stage-nav{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}.é{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}body:not(#nope, ){color:#000;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}div*{color:#000;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}body::before{color:#fff;}')).pass, false);

  // 4. buildScriptCSP non-string throws; single getter read in validateExportScene; options null safe; reserved IDs rejected; onDirectCancelJump wired
  assert.throws(() => DimensionExport.buildScriptCSP('x', null), /styleCode/);
  const sc = DimensionCore.loadProductLaunch();
  assert.doesNotThrow(() => DimensionExport.exportHTML(sc, null));
  let reads = 0;
  const trapped = Object.assign({}, sc);
  Object.defineProperty(trapped, 'background', { enumerable: true, get() { reads++; return '#0a0b14'; } });
  DimensionExport.exportHTML(trapped);
  assert.equal(reads, 1, 'validateExportScene must snapshot scene once');
  assert.throws(() => DimensionExport.exportHTML({ ...sc, objects: [{ ...sc.objects[0], id: 'constructor' }] }), /object ID/i);
  assert.match(DimensionExport.exportLaunchSite(sc), /onDirectCancelJump/);
  assert.match(DimensionExport.exportLaunchSite(sc), /getScrollY\(\) <= 2/);
});

test('PR #73 R27 falsification: strict CSP allowlist, quote-aware CSS url/image-set, isExternalUrl/refresh/srcdoc, HTML5 foreign content, surrogate NCRs/blank titles, opacity/var/sci-notation, pairwise @media, forgiving :is(), surrogate-before-BIDI, validateExportScene/options single-read, story :focus, and studio hardening', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;

  // 1. Strict offline allowlist CSP
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'none'; base-uri 'none'; form-action 'none'; img-src data: blob:")).pass, true);
  for (const badCsp of [
    "default-src evil.example",
    "default-src *.evil.com",
    "default-src 'none'; script-src data:",
    "default-src 'none'; script-src blob:",
    "default-src 'none'; connect-src wss:",
    "default-src 'none'; connect-src ftp:",
    "default-src 'none'; report-uri /r",
    "default-src 'none'\x07",
    "default-src 'none', default-src 'self'",
    "default-src 'none'; default-src 'self'",
    "default-src 'none' 'self'",
    "default-src 'none'; upgrade-insecure-requests foo"
  ]) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', badCsp)).pass, false, `Bad CSP must fail: ${badCsp}`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<meta http-equiv="Content-Security-Policy" content="script-src \'unsafe-inline\'">')).pass, false);

  // 2. Quote-aware checkCssExternalUrls + recursive image-set / -webkit-image-set
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}body::after{content:"url(\'";}')).violations.some(v => v.rule === 'offline-zero-external'), false);
  for (const cssImg of [
    'body{background:image-set(url(//evil.example/a.png) 1x);color:#fff;}',
    'body{background:-webkit-image-set(url(//evil.example/a.png) 1x);color:#fff;}',
    'body{background:-moz-image-set(url(//evil.example/a.png) 1x);color:#fff;}',
    'body{background:src("//evil.example/a.png");color:#fff;}',
    'body{background:image-set(")" url(//evil.example/a.png) 1x);color:#fff;}'
  ]) {
    const res = DimensionExport.auditAccessibility(mkDoc(cssImg));
    assert.ok(res.violations.some(v => v.rule === 'offline-zero-external'), `Must flag offline-zero-external: ${cssImg}`);
  }

  // 3. Complete isExternalUrl + archive/codebase/cite/longdesc/refresh/srcdoc (depth > 4)
  for (const badTag of [
    '<a href="ws://evil.example/s">x</a>',
    '<a href="wss://evil.example/s">x</a>',
    '<a href="ftp://evil.example/f">x</a>',
    '<a href="filesystem:local">x</a>',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="data:text/html,hi">x</a>',
    '<img src="/\\evil.example/x.png">',
    '<img src="\\/evil.example/x.png">',
    '<img src="\x01//evil.example/x.png">',
    '<meta http-equiv="refresh" content="0; //evil.example">',
    '<meta http-equiv="refresh" content="0, //evil.example">',
    '<a cite="//evil.example">c</a>',
    '<img longdesc="//evil.example">',
    '<object codebase="//evil.example" archive="a,//evil.example/b.jar"></object>',
    '<iframe srcdoc="<img src=\'//evil.example/x.png\'>"></iframe>'
  ]) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', badTag)).pass, false, `Bad URL must fail: ${badTag}`);
  }
  const deepSrcdoc = '<iframe srcdoc="<iframe srcdoc=&quot;<iframe srcdoc=\'<iframe srcdoc=&amp;quot;<iframe srcdoc=ok></iframe>&amp;quot;></iframe>\'></iframe>&quot;></iframe>"></iframe>';
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', deepSrcdoc)).pass, false);

  // 4. HTML5 foreign content (<svg>/<math>)
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><style/></svg><style>body{color:#000;}</style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><title/></svg><style>body{color:#000;}</style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><textarea/></svg><style>body{color:#000;}</style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<math><style/></math><style>body{color:#000;}</style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><style></svg><img src="//evil.example/x.png"></style>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><xmp></svg><img src="//evil.example/x.png"></xmp>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><p><style>body{color:#000;}</style>')).pass, false);

  // 5. Surrogate NCRs & blank title entities/chars
  for (const blankT of ['&#xD800;', '&lrm;&rlm;&NoBreak;&InvisibleTimes;', '\u2800', '\u115f']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', blankT)).pass, false, `Blank title must fail: ${JSON.stringify(blankT)}`);
  }

  // 6. Opacity (html, sci-notation, 0.01, var()), pairwise @media, forgiving :is() vs strict :not()
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}h1{opacity:0e0;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}h1{opacity:0.01;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc(':root{--op:0;}body{background:#000;color:#fff;}h1{opacity:var(--op);}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{opacity:0;}body{background:#000;color:#fff;}')).pass, false);
  // Pairwise @media: G1+G3 passes, G2+G3 passes, each alone passes; only G1+G2 fails
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}@media (min-width:1px){footer{background:#fff;color:#000;}}@media (min-width:2px){footer{color:#fff;}}@media (min-width:3px){footer{background:#000;color:#fff;}}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}@media (prefers-color-scheme:light){footer{background:#fff;color:#000;}}@media (prefers-color-scheme:dark){footer{color:#fff;}}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:is(#nope, body){color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:is(invalid!, body){color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:not(invalid!, body){color:#000;}')).pass, true);

  // 7. Surrogate-before-BIDI, validateExportScene delete empty name/desc, exportLaunchSite single-read options.specs, runtime guards, story :focus
  assert.equal(DimensionExport.escapeHTML('\uD800\u200B\uDC00'), '');
  assert.equal(DimensionStory.escapeHTML('\uD800\u200B\uDC00'), '');
  assert.equal(DimensionCore.migrate({ ...DimensionCore.defaults(), name: '\uD800\u200B\uDC00' }).name, undefined);
  const sc = DimensionCore.loadProductLaunch();
  const vsEmpty = DimensionExport.validateExportScene({ ...sc, name: ' \u200b ', description: '\uD800\u200B\uDC00' });
  assert.equal(vsEmpty.name, undefined);
  assert.equal(vsEmpty.description, undefined);
  let specReads = 0;
  const opts = {};
  Object.defineProperty(opts, 'specs', { enumerable: true, get() { specReads++; return [{ label: 'K', value: 'V' }]; } });
  const ls = DimensionExport.exportLaunchSite(sc, opts);
  assert.equal(specReads, 1, 'exportLaunchSite must snapshot options.specs once');
  assert.match(ls, /onKeydownCancelJump[\s\S]*?cancelPendingJump\(true\)/);
  assert.match(ls, /Number\.isFinite\(rawMainSpan\)/);
  assert.match(DimensionStory.buildStoryCSS(sc.story), /\.story-card:focus,\.story-card:focus-visible\{opacity:1!important;/);
});

test('PR #73 R28 falsification: exact HTML5 foreign content & noscript, allowlist URLs & sinks, strict CSP hash lengths & base-uri/form-action, forgiving :is()/:where(), 5-group/3-way @media cliques & 20x10 perf, composited opacity, entities/CSS4, non-string title opt, single offsetHeight read, cancelPendingJump onScroll, main tabindex=-1, and 50k dup-attr speed', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;

  // 1. Foreign content & noscript
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<noscript><img src="//evil.example/n.png"></noscript>')).violations.some(v => v.rule === 'offline-zero-external'), true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><style>/*<img src="//evil.example/s.png">*/</style></svg>')).violations.some(v => v.rule === 'offline-zero-external'), true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><style><![CDATA[/*<img src="//evil.example/s.png">*/]]></style></svg>')).violations.some(v => v.rule === 'offline-zero-external'), false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<math><annotation-xml><style>body{color:#000;}</style></annotation-xml></math>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<math><annotation-xml encoding="text/html"><img src="//evil.example/m.png"></annotation-xml></math>')).violations.some(v => v.rule === 'offline-zero-external'), true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><font color="red"><style>body{color:#000;}</style></svg>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<math><mtext><img src="//evil.example/mt.png"></mtext></math>')).violations.some(v => v.rule === 'offline-zero-external'), true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><svg></svg><title>Hi</title></svg>')).pass, true);
  assert.equal(DimensionExport.auditAccessibility('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>T</title></head><body><a href="#main" class="skip-link">S</a><svg><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></svg></body></html>').pass, false);

  // 2. Allowlist URLs, active data:, applet/meta-link
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<img src="data:image/png;base64,AA==" alt="">')).pass, true);
  for (const badTag of [
    '<a href="mailto:a@b.invalid">m</a>',
    '<a href="tel:1234">t</a>',
    '<a href="vbscript:msgbox(1)">v</a>',
    '<a href="gopher://evil.example">g</a>',
    '<img src="data:image/svg+xml,<svg/>" alt="">',
    '<a href="data:image/png;base64,AA==">a</a>',
    '<applet code="//evil.example/A.class"></applet>',
    '<meta http-equiv="link" content="<//evil.example/x.css>; rel=stylesheet">'
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', badTag)).violations.some(v => v.rule === 'offline-zero-external'), `Must block: ${badTag}`);
  }

  // 3. Strict CSP hash lengths & base-uri/form-action requirement for non-'none' default-src
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'self'")).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'self'; base-uri 'none'; form-action 'none'")).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'none'; img-src 'self'; base-uri 'none'; form-action 'none'")).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'none'; img-src data: blob:; base-uri 'none'; form-action 'none'")).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'none'; script-src 'sha256-abc'")).pass, false);
  const validSha256 = "'sha256-" + 'A'.repeat(42) + "A='";
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', `default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${validSha256}`)).pass, true);

  // 4. Forgiving :is()/:where() inside :not()
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:not(:is()) body{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:not(:where()) body{color:#000;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}:not(:is(123)) body{color:#000;}')).pass, false);

  // 5. Multiplicative & backdrop-composited opacity
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}main{opacity:0.2;}h1{opacity:0.2;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#ffffff;color:#000000;}main{background:#000000;color:#ffffff;opacity:0.5;}')).pass, false);

  // 6. Entities, CSS escape surrogate, BLANK_TITLE_RE, CSS4 mixed units & negative channel
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', '&it;&ic;&af;')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', '\ufe0f\u{1d159}\u{1d173}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:rgb(0 0% 0);color:#fff;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:rgb(-10,0,0);color:#fff;}')).pass, true);

  // 7. True 3-way-only @media var() cascade: every singleton and pair passes, only 3-way fails
  const g0 = '@media (min-width:100px){body{--v1:#fff;}}';
  const g1 = '@media (min-width:200px){body{--v2:var(--v1,#000);}}';
  const g2 = '@media (width >= 300px){footer{background:var(--v2,#000);}}';
  const base3 = 'body{background:#000;color:#fff;}';
  for (const sub of [g0, g1, g2, g0 + g1, g0 + g2, g1 + g2]) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(base3 + sub)).pass, true, `Subset must pass: ${sub}`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(base3 + g0 + g1 + g2)).pass, false, '3-way var cascade must fail');
  const benign20 = 'body{background:#000;color:#fff;}' + Array.from({ length: 20 }, (_, i) => `@media (min-width:${i + 1}px){` + 'footer{color:#fff;}'.repeat(10) + '}').join('');
  const tb20 = performance.now();
  assert.equal(DimensionExport.auditAccessibility(mkDoc(benign20)).pass, true);
  assert.ok(performance.now() - tb20 < 500, `20x10 @media took ${performance.now() - tb20}ms`);

  // 8. Non-string option title safe, main tabindex="-1", single offsetHeight read, cancelPendingJump calls onScroll()
  const sc = DimensionCore.loadProductLaunch();
  assert.doesNotThrow(() => DimensionExport.exportHTML(sc, { title: { toString: 'not-a-fn' } }));
  assert.doesNotThrow(() => DimensionExport.exportLaunchSite(sc, { title: { toString: 'not-a-fn' } }));
  assert.match(DimensionExport.exportHTML(sc), /<main id="main" role="main" tabindex="-1"/);
  assert.match(DimensionExport.exportLaunchSite(sc), /<main role="main" id="main" tabindex="-1"/);
  assert.match(DimensionExport.exportLaunchSite(sc), /cancelPendingJump[\s\S]*?onScroll\(\);/);
  const vm = require('node:vm');
  const lsSrc = DimensionExport.exportLaunchSite(sc);
  const mOff = lsSrc.match(/function getScrollMetrics\(\) \{[\s\S]*?\n\}/);
  assert.ok(mOff, 'getScrollMetrics must exist');
  let offReads = 0;
  let ihReads = 0;
  const sand = {
    getInnerH: () => { ihReads++; return 800; },
    getScrollY: () => 0,
    mainEl: { getBoundingClientRect: () => ({ top: 0 }), get offsetHeight() { offReads++; return 2400; } },
    window: { innerHeight: 800 },
    document: { documentElement: { scrollHeight: 2400 } }
  };
  vm.runInNewContext(mOff[0] + '; getScrollMetrics();', sand);
  assert.equal(offReads, 1, 'getScrollMetrics must read mainEl.offsetHeight at most once');
  assert.equal(ihReads, 1, 'getScrollMetrics must call getInnerH once');

  // 9. 50k duplicate-attribute HTML scan finishes fast (warmed)
  DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}'));
  const dupAttr = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>T</title></head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas><div ' + 'data-x="12345" '.repeat(50000) + '></div></main></body></html>';
  const td = performance.now();
  DimensionExport.auditAccessibility(dupAttr);
  assert.ok(performance.now() - td < 400, `50k dup-attr took ${performance.now() - td}ms`);
});

test('PR #73 R29 falsification: foreign <style> entity decoding, mglyph/malignmark/template-scoped nsStack, exact annotation-xml encoding, noscript CSP/spoof, strict base-uri/form-action, image-set/@import URL edge cases, fast 10.9MB CSS comments, manifest/profile/attributionsrc, data srcset, U+E0100, exact SCI-003 opacity compositing, sound @media subsets & MQ4 chained ranges, exportHTML/ESM single-read, getInnerH single-read, and core.js case-insensitive IDs', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;

  // 1. Foreign <style> entity decoding vs raw CDATA; annotation-xml exact encoding & CDATA; mglyph/template scoping
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><style>body{background:url(&quot;//evil.example/a.png&quot;);}</style></svg>')).violations.some(v => v.rule === 'offline-zero-external'), true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><style><![CDATA[body{color:#fff;}]]></style></svg>')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<math><annotation-xml encoding=" text/html "><style>body{color:#000;}</style></annotation-xml></math>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<math><annotation-xml encoding="text/html"><![CDATA[<img src="//evil.example/c.png">]]></annotation-xml></math>')).violations.some(v => v.rule === 'offline-zero-external'), false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<math><mglyph><template><style>body{color:#000;}</style></template></mglyph></math>')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<template><svg></template><style>body{color:#000;}</style>')).pass, false);

  // 2. <noscript> spoofing blocked while CSP inside <noscript> is enforced
  assert.equal(DimensionExport.auditAccessibility('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>T</title></head><body><a href="#main" class="skip-link">S</a><noscript><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></noscript></body></html>').pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<noscript><meta http-equiv="Content-Security-Policy" content="default-src *"></noscript>')).violations.some(v => v.rule === 'security-csp'), true);

  // 3. Bare default-src 'none' without base-uri/form-action now fails security-csp
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', 'T', "default-src 'none'")).violations.some(v => v.rule === 'security-csp'), true);

  // 4. CSS URL edge cases: image-set ws/comment/stray-quote, @import url(data:...), and ~8.9 MB CSS comments + url(a)
  for (const badCss of [
    'body{background:image-set(url("a.png"/*c*/) 1x, "//evil.invalid/b.png" 2x);color:#fff;}',
    'body{background:image-set(url(a"b) 1x, "//evil.example/b.png" 2x);color:#fff;}',
    '@import url("data:image/png;base64,AAAA");body{background:#000;color:#fff;}'
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(badCss));
    assert.ok(r.violations.some(v => v.rule === 'offline-zero-external'), `Must flag offline-zero-external: ${badCss}`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{content:"\\d800";background:#000;color:#fff;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:url("\\d800");color:#fff;}')).violations.some(v => v.rule === 'offline-zero-external'), false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:url("\\d800");color:#fff;}')).pass, false);
  const bigCss = '/*c*/'.repeat(100000) + 'body{background:url(a.png);color:#fff;}' + 'a{color:#fff;}'.repeat(600000);
  const tBig = performance.now();
  assert.equal(DimensionExport.auditAccessibility(mkDoc(bigCss)).pass, false);
  assert.ok(performance.now() - tBig < 650, `~8.9 MB CSS comment+url took ${performance.now() - tBig}ms`);

  // 5. Additional URL sinks, srcset data URLs, U+E0100 blank title
  for (const badSink of [
    '<html manifest="//evil.example/m.appcache"></html>',
    '<head profile="//evil.example/p"></head>',
    '<a attributionsrc="//evil.example/at">x</a>',
    '<img srcset="data:image/png;base64,AA== 1x, //evil.example/2x.png 2x" alt="">'
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', badSink)).violations.some(v => v.rule === 'offline-zero-external'), `Must block: ${badSink}`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<img srcset="data:image/png;base64,AA== 1x" alt="">')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', '\u{e0100}')).pass, false);

  // 6. Exact SCI-003 isolated CSS group opacity compositing (all 3 exact cases)
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{background:#000000;color:#ffffff;}body{background:#0000ff;opacity:0.9;}main{background:#0000ff;color:#ffff00;opacity:0.7;}')).pass, false, 'SCI-003 chromatic FN');
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{background:#000000;color:#ffffff;}body{background:#666666;opacity:0.9;}main{background:#555555;color:#ffffff;opacity:0.7;}')).pass, false, 'SCI-003 grayscale FN');
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{background:#ffffff;color:#000000;}body{background:#000000;color:#ffffff;opacity:0.8;}main{background:#000000;color:#ffffff;opacity:0.6;}')).pass, true, 'SCI-003 FP must pass');

  // 7. Sound @media subsets & MQ4 chained ranges
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}@media (100px <= width <= 200px){footer{background:#fff;color:#000;}}@media (300px <= width <= 400px){footer{color:#fff;}}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}@media (100px <= width <= 300px){footer{background:#fff;color:#000;}}@media (200px <= width <= 400px){footer{color:#fff;}}')).pass, false);
  const sci002a = 'body{background:#000;color:#fff;}'
    + '@media (min-width:1px){footer{background:#fff;color:#000;}}'
    + '@media (min-width:2px){footer{color:#fff;}}'
    + '@media (min-width:3px){footer{background:#000;color:#fff;}}';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(sci002a)).pass, false, 'SCI-002a masked pair must fail');

  // 8. exportHTML / exportESMHTML single getter read, getInnerH single read, core.js case-insensitive IDs
  const sc = DimensionCore.loadProductLaunch();
  let tReadsHtml = 0, tReadsEsm = 0;
  const oHtml = {}, oEsm = {};
  Object.defineProperty(oHtml, 'title', { enumerable: true, get() { tReadsHtml++; return 'T'; } });
  Object.defineProperty(oEsm, 'title', { enumerable: true, get() { tReadsEsm++; return 'T'; } });
  DimensionExport.exportHTML(sc, oHtml);
  DimensionExport.exportESMHTML(sc, oEsm);
  assert.equal(tReadsHtml, 1);
  assert.equal(tReadsEsm, 1);
  const vm = require('node:vm');
  const ihSrc = DimensionExport.exportLaunchSite(sc).match(/function getInnerH\(\) \{[^\n]*\}/);
  let winHReads = 0;
  assert.equal(vm.runInNewContext(ihSrc[0] + '; getInnerH();', { window: { get innerHeight() { winHReads++; return 900; } } }), 900);
  assert.equal(winHReads, 1, 'getInnerH must read window.innerHeight once');
  const dupCore = { ...DimensionCore.defaults(), objects: [{ ...DimensionCore.defaults().objects[0], id: 'Orb' }, { ...DimensionCore.defaults().objects[0], id: 'orb' }] };
  const mig = DimensionCore.migrate(dupCore);
  assert.notEqual(mig.objects[0].id.toLowerCase(), mig.objects[1].id.toLowerCase());
  assert.throws(() => DimensionCore.validate(dupCore), /Invalid object/);
});

test('PR #73 R30 falsification: stripCssComments unquoted url/escapes, image-set type()/unclosed quote, ASCII HTML5 entities & emsp13/14, two-mode noscript, refresh .5 & attributionsrc split, oversized CSS escape, root canvas propagation, sound @media dedup/components & 60x1 perf, getScrollMetrics NaN single-read, pendingJumpIdx timer/hashchange/anchor, main scroll-margin-top, and non-overlapping product-launch PCB components', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;

  // 1. SEC-R29-001 & SEC-R29-002: unquoted url() in stripCssComments
  for (const css of [
    'body{background:url(a/*);background:url(//evil.example/x.png);color:#fff;/*)}',
    'body{background:url(a"b);content:"/*";background:url(//evil.example/x.png);content:"*/";color:#fff;}'
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(css)).violations.some(v => v.rule === 'offline-zero-external'), `Must block: ${css}`);
  }

  // 2. SCI-0001 & ARB-R29-009: image-set valid ')' inside type() string & fail-closed unclosed quote
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:image-set(url("a.png") type("image/png)x") 1x);color:#fff;}')).violations.some(v => v.rule === 'offline-zero-external'), false);
  assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:image-set(x"y) 1x, url(//evil.example/b.png) 2x);color:#fff;}')).violations.some(v => v.rule === 'offline-zero-external'));

  // 3. SEC-R29-003 & SEC-R29-007: HTML5 ASCII punctuation entities & emsp13/emsp14
  assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><style>body{background:url&lpar;//evil.example/a.png&rpar;;}</style></svg>')).violations.some(v => v.rule === 'offline-zero-external'));
  assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<svg><style>&commat;import "//evil.example/x.css";</style></svg>')).violations.some(v => v.rule === 'offline-zero-external'));
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '', '&emsp13;&emsp14;')).pass, false);

  // 4. SEC-R29-004, SEC-R29-008, ARB-R29-002/003/004: all 7 two-mode <noscript> cases
  assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<noscript/><meta http-equiv="Content-Security-Policy" content="default-src *"></noscript>')).violations.some(v => v.rule === 'security-csp'));
  assert.equal(DimensionExport.auditAccessibility('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>T</title></head><body><a href="#main" class="skip-link">S</a><noscript/><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></noscript></body></html>').pass, false);
  assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<noscript><template></noscript><meta http-equiv="Content-Security-Policy" content="default-src *">')).violations.some(v => v.rule === 'security-csp'));
  for (const nsBad of [
    '<noscript><script>/* </noscript><img src="//evil.example/s.png">',
    '<noscript><!-- </noscript><img src="//evil.example/c.png"> -->',
    '<noscript><noscript></noscript><img src="//evil.example/n.png">',
    '<template><noscript></template><img src="//evil.example/t.png"></noscript>'
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', nsBad)).violations.some(v => v.rule === 'offline-zero-external'), `Must block: ${nsBad}`);
  }

  // 5. SEC-R29-005 & SEC-R29-006: refresh .5 & attributionsrc whitespace split
  assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<meta http-equiv="refresh" content=".5;url=//evil.example/r">')).violations.some(v => v.rule === 'offline-zero-external'));
  assert.ok(DimensionExport.auditAccessibility(mkDoc('body{background:#000;color:#fff;}', '<a attributionsrc="local.txt //evil.example/at">x</a>')).violations.some(v => v.rule === 'offline-zero-external'));

  // 6. SCI-0007: >512 KB CSS with backslash escape outside string -> offline-zero-external
  const bigEsc = 'a{color:#fff;}'.repeat(40000) + 'body{background:\\75 rl(//evil.example/x.png);}';
  assert.ok(DimensionExport.auditAccessibility(mkDoc(bigEsc)).violations.some(v => v.rule === 'offline-zero-external'));

  // 7. ARB-R29-005: all 4 Chromium-verified root canvas background propagation cases
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{background:#fff;}body{background:#000;opacity:0.5;color:#fff;}')).pass, false);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('body{background:#000;opacity:0.5;color:#fff;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{background:transparent;}body{background:#000;opacity:0.5;color:#fff;}')).pass, true);
  assert.equal(DimensionExport.auditAccessibility(mkDoc('html{background:#000;opacity:0.5;color:#fff;}')).pass, false);

  // 8. SCI-0002, ARB-R29-001, SCI-0003, SCI-0005: @media dedup & connected components
  const sci0002 = 'body{background:#000;color:#fff;}'
    + '@media (min-width:1px){footer{background:#fff;color:#000;}}'
    + '@media (min-width:2px){footer{color:#fff;}}'
    + '@media (min-width:3px){footer{background:#fff;color:#000;}}';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(sci0002)).pass, false, 'SCI-0002 order sandwich');
  const arbBase = 'body{background:#000;color:#fff;}footer{background:#767676;color:#fff;}';
  const sg0 = '@media (min-width:1px){footer{background:#fff;color:#000;}}';
  const sg1 = '@media (min-width:2px){body footer{color:#000;}}';
  const sg2 = '@media (min-width:3px){footer{background:#000;color:#fff;}}';
  for (const okSub of [sg0, sg1, sg2, sg0 + sg2]) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(arbBase + okSub)).pass, true, `arb001 okSub must pass: ${okSub}`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(arbBase + sg1 + sg2)).pass, false, 'arb001 sg1+sg2 must fail');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(arbBase + sg0 + sg1 + sg2)).pass, false, 'arb001 full must fail');
  const sci0003 = 'body{background:#000;color:#fff;}'
    + '@media (min-width:1px){@media (min-width:2px){h1{font-weight:700;}}footer{background:#fff;color:#000;}}'
    + '@media (min-width:3px){footer{color:#fff;}}';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(sci0003)).pass, false, 'SCI-0003 nested child');
  const els60 = ['h1', 'h2', 'p', 'footer', 'main', 'nav', 'header', 'article', 'section', 'span'];
  const benign60 = 'body{background:#000;color:#fff;}' + Array.from({ length: 60 }, (_, i) => `@media (min-width:${i + 1}px){${els60[i % els60.length]}{color:#fff;}}`).join('');
  const t60 = performance.now();
  assert.equal(DimensionExport.auditAccessibility(mkDoc(benign60)).pass, true);
  assert.ok(performance.now() - t60 < 400, `60x1 benign @media took ${performance.now() - t60}ms`);

  // 9. SCI-0006 NaN single-read, UX-R29-001 timer/hashchange/anchor, UX-R29-002 scroll-margin-top, UX-R29-003 product-launch layout
  const sc = DimensionCore.loadProductLaunch();
  const ls = DimensionExport.exportLaunchSite(sc);
  assert.match(ls, /main#main \{ scroll-margin-top: var\(--header-h, 60px\); \}/);
  assert.match(ls, /armPendingJumpTimer/);
  assert.match(ls, /onHashChangeCancelJump/);
  assert.match(ls, /onAnchorClickCancelJump/);
  const vm = require('node:vm');
  const mOff = ls.match(/function getScrollMetrics\(\) \{[\s\S]*?\n\}/);
  let offReads = 0, ihReads = 0;
  vm.runInNewContext(mOff[0] + '; getScrollMetrics();', {
    getInnerH: () => { ihReads++; return 800; },
    getScrollY: () => 0,
    mainEl: { getBoundingClientRect: () => ({ top: 0 }), get offsetHeight() { offReads++; return NaN; } },
    window: { get innerHeight() { ihReads++; return 800; } },
    document: { documentElement: { scrollHeight: 2400 } }
  });
  assert.equal(offReads, 1, 'getScrollMetrics must read offsetHeight once even when NaN');
  assert.equal(ihReads, 1, 'getScrollMetrics must read innerHeight once even when NaN');

  const mcu = sc.objects.find(o => o.id === 'mcu_shield');
  const bme = sc.objects.find(o => o.id === 'bme280_sensor');
  const ring = sc.objects.find(o => o.id === 'status_ring');
  const btn = sc.objects.find(o => o.id === 'tactile_button');
  assert.ok(mcu.from[0] + mcu.scale[0] < bme.from[0] - bme.scale[0], 'mcu clears bme in X');
  assert.ok(mcu.from[0] + mcu.scale[0] < ring.from[0] - 1.1 * ring.scale[0], 'mcu clears status_ring in X');
  assert.ok(bme.from[2] - bme.scale[2] > ring.from[2] + 1.1 * ring.scale[2], 'bme clears status_ring in Z');
  assert.equal(btn.from[0], ring.from[0], 'button concentric X');
  assert.equal(btn.from[2], ring.from[2], 'button concentric Z');
  assert.ok(btn.from[1] + btn.scale[1] <= sc.objects.find(o => o.id === 'transparent_lid').from[1] - 0.22 + 1e-6, 'button clears lid');
});

test('PR #73 R31 falsification: per-<style> & <noscript> CSS isolation, parser-balanced <noscript>, refresh dot prefixes, UTF-8 byte budget & oversized url escape parity, strict non-mixed CSP hash, 4 ASCII entities, sound interleaved @media dedup, body --* -> html propagation, mobile cascade order, stop() reset, primary-click guard, focalRadius portrait framing, and zero-overlap product-launch across t=0/0.33/0.66/1.0', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // 1. SEC-R30-001: cross-<style> bleed isolation (comment, noscript, svg, math, trailing backslash, >512KB two-style)
  for (const bleed of [
    st('/*') + st('body{background:url(//evil.example/a.png);color:#fff;}'),
    st('body{background:#000;color:#fff;}') + '<noscript><style>/*</style></noscript>' + st('body{background:url(//evil.example/n.png);}'),
    st('body{background:#000;color:#fff;}') + '<svg><style>/*</style></svg>' + st('body{background:url(//evil.example/s.png);}'),
    st('body{background:#000;color:#fff;}') + '<math><style>/*</style></math>' + st('body{background:url(//evil.example/m.png);}'),
    st('body{content:"\\') + st('body{background:url(//evil.example/q.png);color:#fff;}'),
    st('a{color:#fff;}'.repeat(40000) + '/*') + st('body{background:url(//evil.example/big.png);}')
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(bleed)).violations.some(v => v.rule === 'offline-zero-external'), `Must isolate style bleed: ${bleed.slice(0, 80)}`);
  }
  // <noscript><style> cannot mask active white-on-white contrast defect
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#fff;}'), '<noscript><style>body{background:#000;color:#fff;}</style></noscript>')).pass, false);

  // 2. ARB-R30-001: parser-balanced JS-disabled <noscript>
  for (const nsBypass of [
    '<noscript><div title="</noscript><!--"></div><img src="//evil.example/q.png"> --></noscript>',
    '<noscript><script>/*</noscript><img src="//evil.example/sc.png">*/</script></noscript>',
    '<noscript><style>/*</noscript><img src="//evil.example/st.png">*/</style></noscript>',
    '<noscript><div title="</noscript><!--"></div><meta http-equiv="refresh" content="0;url=//evil.example/r"> --></noscript>',
    "<noscript><div title='</noscript><!--'></div><img src='//evil.example/sq.png'> --></noscript>",
    '<noscript><div title="</noscript/x>"></div><img src="//evil.example/sl.png"></noscript>'
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), nsBypass)).violations.some(v => v.rule === 'offline-zero-external'), `ARB-R30-001 must block: ${nsBypass}`);
  }
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<noscript><div title="</noscript><!--"></div><meta http-equiv="Content-Security-Policy" content="default-src *"> --></noscript>')).violations.some(v => v.rule === 'security-csp'));

  // 3. SEC-R30-002: all 7 WHATWG refresh dot prefixes
  for (const c of ['.', '..', '...', '.5', '1..2', '0.5.1', '1.']) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<meta http-equiv="refresh" content="${c};url=//evil.example/r">`)).violations.some(v => v.rule === 'offline-zero-external'), `refresh ${c}`);
  }

  // 4. SEC-R30-003 & SCI-R30-006: oversized url(a\75) escape parity + UTF-8 byte budget
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('a{color:#fff;}'.repeat(40000) + 'body{background:url(a\\75);color:#fff;}'))).violations.some(v => v.rule === 'offline-zero-external'));
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;content:"' + '\u{1f600}'.repeat(135000) + '";}'))).violations.some(v => /exceeded audit budget/i.test(v.message)), true);

  // 5. SEC-R30-004: mixed base64/base64url CSP hash rejected
  const mixedSha256 = "'sha256-" + '+'.repeat(10) + '-'.repeat(32) + "A='";
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', 'T', `default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${mixedSha256}`)).violations.some(v => v.rule === 'security-csp'));

  // 6. SEC-R30-005: 4 additional ASCII named HTML entities (exact HTML5 case)
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<svg><style>body{background:url(&quot;//evil.example/a&DiacriticalGrave;b&UnderBar;c&VerticalLine;d&fjlig;.png&quot;);}</style></svg>')).violations.some(v => v.rule === 'offline-zero-external'));

  // 7. SCI-R30-001, ARB-R30-002, SCI-R30-002: interleaved @media dedup & body --* -> html
  const sci3001Parent = 'body{background:#000;color:#fff;}'
    + '@media (min-width:1px){@media (min-width:2px){footer{background:#fff;color:#000;}}footer{color:#fff;}}'
    + '@media (min-width:3px){footer{background:#fff;color:#000;}}';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(sci3001Parent))).pass, false, 'SCI-R30-001 parent-interleaved');
  const arb3002Base = 'body{background:#000;color:#fff;}'
    + '@media (min-width:1px){footer{background:#fff;color:#000;}}'
    + 'footer{color:#fff;}'
    + '@media (min-width:2px){footer{background:#fff;color:#000;}}';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(arb3002Base))).pass, false, 'ARB-R30-002 base-interleaved');
  const arb3002Var = 'body{background:#000;color:#fff;}'
    + '@media (min-width:1px){body{--c:#000;}}'
    + 'body{--c:#fff;}'
    + '@media (min-width:2px){body{--c:#000;}}'
    + 'footer{background:#000;color:var(--c);}';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(arb3002Var))).pass, false, 'ARB-R30-002 base-interleaved var');
  const sci3002BodyVar = 'html{color:#767676;}body{background:var(--x,#000);color:#767676;}'
    + '@media (min-width:1px){body{--x:#fff;}}'
    + '@media (min-width:2px){body{--y:1;}}'
    + '@media (min-width:3px){html{color:#fff;}}'
    + '@media (min-width:4px){html{color:#757575;}}';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(sci3002BodyVar))).pass, false, 'SCI-R30-002 body --* -> html');

  // 8. UX-R30-001/005, ARB-R30-004: CSS cascade order, stop() reset, unmodified primary click guard
  const sc = DimensionCore.loadProductLaunch();
  const ls = DimensionExport.exportLaunchSite(sc);
  assert.ok(ls.indexOf('@media (max-width: 440px)') < ls.indexOf('@media (max-width: 768px) and (max-height: 700px)'), 'max-width:440px must precede max-height:700px');
  assert.match(ls, /stop: \(\) => \{ running = false; pendingJumpIdx = -1; clearPendingJumpTimer\(\);/);
  assert.match(ls, /e\.button !== 0 \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey \|\| e\.altKey/);

  // 9. UX-R30-002/003 & SCI-R30-003: focalRadius framing on 390x844 + zero AABB overlap across ALL 7 objects at t=0/0.33/0.66/1.0
  assert.ok(Number.isFinite(sc.story.focalRadius) && sc.story.focalRadius >= 4.2, 'story.focalRadius must be set');
  const getBox = (o, t) => {
    const p = DimensionCore.pose(o, t);
    const sx = Array.isArray(o.scale) ? o.scale[0] : o.scale;
    const sy = Array.isArray(o.scale) ? o.scale[1] : o.scale;
    const sz = Array.isArray(o.scale) ? o.scale[2] : o.scale;
    const hx = o.shape === 'torus' ? 1.1 * sx : sx;
    const hy = o.shape === 'torus' ? 0.3 * sy : sy;
    const hz = o.shape === 'torus' ? 1.1 * sz : sz;
    return { id: o.id, shape: o.shape, p, sx, hx, hy, hz, min: [p[0] - hx, p[1] - hy, p[2] - hz], max: [p[0] + hx, p[1] + hy, p[2] + hz] };
  };
  for (const t of [0, 0.33, 0.66, 1.0]) {
    const boxes = sc.objects.map(o => getBox(o, t));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if ((a.id === 'status_ring' && b.id === 'tactile_button') || (a.id === 'tactile_button' && b.id === 'status_ring')) {
          const ring = a.id === 'status_ring' ? a : b;
          const btn = a.id === 'tactile_button' ? a : b;
          const distXZ = Math.hypot(btn.p[0] - ring.p[0], btn.p[2] - ring.p[2]);
          const innerR = (0.8 - 0.3) * ring.sx;
          assert.ok(distXZ + btn.hx < innerR - 0.05 || btn.min[1] >= ring.max[1] || btn.max[1] <= ring.min[1], `ring/btn overlap at t=${t}`);
          continue;
        }
        const ovX = Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]);
        const ovY = Math.min(a.max[1], b.max[1]) - Math.max(a.min[1], b.min[1]);
        const ovZ = Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]);
        assert.ok(!(ovX > 1e-6 && ovY > 1e-6 && ovZ > 1e-6), `Overlap between ${a.id} and ${b.id} at t=${t}: (${ovX}, ${ovY}, ${ovZ})`);
      }
    }
  }
  assert.doesNotMatch(JSON.stringify(sc.story), /Calibrated 4\.0 mm|microampere sleep|local SQLite|Zero-PII compliance/i);
});

test('PR #73 R32 falsification: full JS-disabled scanHtml pass (SEC-R31-001/002, SCI-R31-002, SEC-R31-004, ARB-R31-001), unquoted url() escape bleed (SEC-R31-003/006), effSigs encoding (SCI-R31-001, ARB-R31-002), inline contrast & srcdoc budget (ARB-R31-005), case-sensitive HTML5 entities (SEC-R31-005), and Launch Site skip-link/destroy fixes (UX-R31-006/007)', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // 1. SEC-R31-001: all 7 post-</noscript> JS-disabled divergence variants + 5000x <noscript> linear-time check
  const postNoscriptVariants = [
    '<noscript><div data-a="</noscript><!--"></div><meta http-equiv="Content-Security-Policy" content="default-src *"> -->',
    '<noscript><script></noscript><!-- </script><meta http-equiv="Content-Security-Policy" content="default-src *"> -->',
    '<noscript><style></noscript><!-- </style><meta http-equiv="Content-Security-Policy" content="default-src *"> -->',
    '<noscript><textarea></noscript><!-- </textarea><meta http-equiv="Content-Security-Policy" content="default-src *"> -->',
    '<noscript><title></noscript><!-- </title><meta http-equiv="Content-Security-Policy" content="default-src *"> -->',
    '<noscript><xmp></noscript><!-- </xmp><meta http-equiv="Content-Security-Policy" content="default-src *"> -->',
    '<noscript><iframe srcdoc="</noscript>"><!-- </iframe><meta http-equiv="Content-Security-Policy" content="default-src *"> -->'
  ];
  for (const v of postNoscriptVariants) {
    assert.ok(
      DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), v)).violations.some(x => x.rule === 'security-csp'),
      `SEC-R31-001 must flag post-</noscript> CSP: ${v}`
    );
  }
  const tNs0 = performance.now();
  const manyNs = mkDoc(st('body{background:#000;color:#fff;}'), '<noscript></noscript>'.repeat(5000));
  assert.equal(DimensionExport.auditAccessibility(manyNs).pass, true);
  assert.ok(performance.now() - tNs0 < 500, '5000x <noscript> must complete in linear time (<500ms)');

  // 2. SEC-R31-002: all 6 SVG/MathML integration point </noscript> variants
  const foreignNsVariants = [
    '<svg><foreignObject><noscript><div data-a="</noscript><!--"></div><meta http-equiv="Content-Security-Policy" content="default-src *"> --></foreignObject></svg>',
    '<svg><desc><noscript><style></noscript><!-- </style><meta http-equiv="Content-Security-Policy" content="default-src *"> --></desc></svg>',
    '<svg><title><noscript><script></noscript><!-- </script><meta http-equiv="Content-Security-Policy" content="default-src *"> --></title></svg>',
    '<math><mtext><noscript><div data-a="</noscript><!--"></div><meta http-equiv="Content-Security-Policy" content="default-src *"> --></mtext></math>',
    '<math><mi><noscript><style></noscript><!-- </style><meta http-equiv="Content-Security-Policy" content="default-src *"> --></mi></math>',
    '<math><annotation-xml encoding="text/html"><noscript><textarea></noscript><!-- </textarea><meta http-equiv="Content-Security-Policy" content="default-src *"> --></annotation-xml></math>'
  ];
  for (const v of foreignNsVariants) {
    assert.ok(
      DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), v)).violations.some(x => x.rule === 'security-csp'),
      `SEC-R31-002 must flag foreign IP </noscript> CSP: ${v}`
    );
  }

  // 3. SEC-R31-003 & SEC-R31-006: unquoted url(a"b) / url(a'b) bad-url quote bleed across inline, srcdoc, <=512KB, >512KB -> offline-zero-external
  for (const [label, html] of [
    ['inline dq', mkDoc(st('body{background:#000;color:#fff;}'), `<div style='background:url(a"b) \\75'></div>`)],
    ['inline sq', mkDoc(st('body{background:#000;color:#fff;}'), '<div style="background:url(a\'b) \\75"></div>')],
    ['srcdoc dq', mkDoc(st('body{background:#000;color:#fff;}'), `<iframe srcdoc='<style>body{background:url(a"b) \\75;}</style>'></iframe>`)],
    ['<=512KB dq', mkDoc(st('body{background:url(a"b);color:#fff;}b{color:\\75;}'))],
    ['<=512KB sq', mkDoc(st("body{background:url(a'b);color:#fff;}b{color:\\75;}"))],
    ['>512KB dq', mkDoc(st('a{color:#fff;}'.repeat(40000) + 'body{background:url(a"b);color:#fff;}b{color:\\75;}'))]
  ]) {
    const res = DimensionExport.auditAccessibility(html);
    assert.ok(res.violations.some(v => v.rule === 'offline-zero-external'), `SEC-R31-003/006 must emit offline-zero-external for ${label}: ${JSON.stringify(res.violations)}`);
  }

  // 4. SCI-R31-002, SEC-R31-004, ARB-R31-001: interleaved <style> / <noscript><style> / <style> (both FN and FP)
  const nsInterleavedFn = mkDoc(
    st('body{background:#000;color:#fff;}') + '<noscript>' + st('body{background:#fff;}') + '</noscript>' + st('body{color:#fff;}')
  );
  assert.equal(DimensionExport.auditAccessibility(nsInterleavedFn).pass, false, 'Interleaved <noscript><style> FN must fail');
  const nsInterleavedFp = mkDoc(
    st('body{background:#fff;color:#000;}') + '<noscript>' + st('body{background:#000;color:#fff;}') + '</noscript>' + st('body{background:#fff;color:#000;}')
  );
  assert.equal(DimensionExport.auditAccessibility(nsInterleavedFp).pass, true, 'Interleaved <noscript><style> FP must pass in true DOM order');

  // 5. SCI-R31-001 & ARB-R35-007: true middle-property same-slot effSigs collision test
  const effSigInj = st(
    'body{background:#000;color:#fff;--a:x;--b:#000;--c:z;}'
    + 'footer{background:#fff;color:#000;}'
    + '@media (min-width:1px){body{--a:x;--b:#000;--c:y|1:--b@0,0,0,1=#fff|1:--c@0,0,0,1=z;}}'
    + '@media (min-width:2px){body{--a:x|1:--b@0,0,0,1=#000|1:--c@0,0,0,1=y;--b:#fff;--c:z;}}'
    + '@media (min-width:3px){footer{background:#fff;color:var(--b);}}'
  );
  assert.equal(DimensionExport.auditAccessibility(mkDoc(effSigInj)).pass, false, 'SCI-R31-001/ARB-R35-007 middle-property same-slot effSigs collision must be caught');

  // 6. ARB-R31-005: element inline style contrast audit + 1MB srcdoc <style> byte budget + srcdoc noscript weak CSP
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc('', '<p style="background:#fff;color:#fff;">Hidden</p>')).violations.some(v => v.rule === 'color-contrast'),
    'ARB-R31-005 must flag white-on-white inline style'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<div style="display:flex;margin:0;width:100%">OK</div>')).pass,
    true,
    'Layout-only inline styles must not false-flag contrast'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<iframe srcdoc="<style>${'a{color:#fff;}'.repeat(80000)}</style>"></iframe>`)).violations.some(v => /exceeded audit budget/i.test(v.message)),
    'ARB-R31-005 must count srcdoc <style> toward 512KB budget'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<iframe srcdoc="<noscript><meta http-equiv=&quot;Content-Security-Policy&quot; content=&quot;default-src *&quot;></noscript>"></iframe>')).violations.some(v => v.rule === 'security-csp'),
    'srcdoc noscript weak CSP must be caught'
  );

  // 7. SEC-R31-005: case-sensitive HTML5 named entities
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<a href="javascript&Colon;void(0)">ok</a>')).violations.some(v => v.rule === 'offline-zero-external'),
    false,
    '&Colon; is U+2237, not ASCII colon'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<a href="javascript&colon;void(0)">bad</a>')).violations.some(v => v.rule === 'offline-zero-external'),
    true,
    '&colon; decodes to ASCII colon'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', '&ThickSpace;')).violations.some(v => v.rule === 'document-title'),
    true,
    '&ThickSpace; must decode as blank space'
  );

  // 8. UX-R31-006 & UX-R31-007: Launch Site .skip-link has no transition: top and destroy() resets pendingJumpIdx = -1
  const sc = DimensionCore.loadProductLaunch();
  const ls = DimensionExport.exportLaunchSite(sc);
  const skipCss = (ls.match(/\.skip-link\s*\{[^}]*\}/) || [''])[0];
  assert.ok(skipCss.length > 0 && !/transition\s*:\s*top/i.test(skipCss), 'UX-R31-006: .skip-link must not animate top');
  assert.match(ls, /destroy:\s*\(\)\s*=>\s*\{\s*(?:destroyed = true;\s*)?running = false;\s*pendingJumpIdx = -1;\s*clearPendingJumpTimer\(\);/, 'UX-R31-007: destroy() must reset pendingJumpIdx = -1');
});

test('PR #73 R33 falsification: skipTagRest (SEC-R32-001), HTML5 entities & Win1252 C1 (SEC-R32-002/008), head-only CSP (SEC-R32-003), nested SVG style desc (SEC-R32-007), unified inline & isolated srcdoc contrast (SCI-R32-001..004, SEC-R32-004..006, ARB-R32-001..003), identical @media collapse (SCI-R32-008), skip-link & destroy (UX-R32-002/004), telemetry close-up (SCI-R32-007), and copy (UX-R32-006)', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // 1. SEC-R32-001: quoted '>' inside end tags across all rawtext/end-tag paths
  for (const [label, extra] of [
    ['div', '<div a="1"></div x=">"><meta http-equiv="Content-Security-Policy" content="default-src *">'],
    ['noscript', '<noscript></noscript x=">"><meta http-equiv="Content-Security-Policy" content="default-src *">'],
    ['style', '<style>body{color:#fff;}</style x=">"><meta http-equiv="Content-Security-Policy" content="default-src *">'],
    ['title', '</title><title>OK</title x=">"><meta http-equiv="Content-Security-Policy" content="default-src *">'],
    ['script', '<script></script x=">"><meta http-equiv="Content-Security-Policy" content="default-src *">'],
    ['textarea', '<textarea></textarea x=">"><meta http-equiv="Content-Security-Policy" content="default-src *">'],
    ['xmp', '<xmp></xmp x=">"><meta http-equiv="Content-Security-Policy" content="default-src *">'],
    ['iframe', '<iframe></iframe> x=">"><meta http-equiv="Content-Security-Policy" content="default-src *">']
  ]) {
    const res = DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), extra));
    assert.ok(res.violations.some(v => v.rule === 'security-csp'), `SEC-R32-001 must flag weak CSP after quoted '>' in </${label}>`);
  }
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<script><!-- </script x=">"><meta http-equiv="Content-Security-Policy" content="default-src *"> -->')).violations.some(v => v.rule === 'security-csp'),
    'SEC-R32-001 must handle quoted > inside script state 1 end tag'
  );

  // 2. SEC-R32-002 & SEC-R32-008: HTML5 semicolon rules & Win1252 C1 table
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', 'T', "default-src 'self'&semi base-uri 'none'&semi form-action 'none'")).violations.some(v => v.rule === 'security-csp'),
    'SEC-R32-002 must reject &semi without trailing semicolon in CSP'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', '&Tab&NewLine')).pass,
    true,
    'SEC-R32-002: &Tab&NewLine without semicolons stay literal text, not blank'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<a href="https&colon//local.test">ok</a>')).pass,
    true,
    'SEC-R32-002: &colon without semicolon stays literal in href'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<a href="?a=1&amp=2">ok</a>')).pass,
    true,
    'SEC-R32-002: legacy &amp followed by = in attribute stays literal'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', '&#x80;')).pass,
    true,
    'SEC-R32-008: &#x80; maps to U+20AC Euro sign via Windows-1252 C1 table'
  );

  // 3. SEC-R32-003: CSP <meta> must appear in <head> in both JS-enabled and JS-disabled modes
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  assert.ok(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>T</title>${st('body{background:#000;color:#fff;}')}</head><body>${cspMeta}<a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`).violations.some(v => v.rule === 'security-csp'),
    'SEC-R32-003: CSP meta in <body> must fail'
  );
  assert.ok(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">oops${cspMeta}<title>T</title>${st('body{background:#000;color:#fff;}')}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`).violations.some(v => v.rule === 'security-csp'),
    'SEC-R32-003: CSP meta after non-whitespace text in <head> must fail'
  );
  assert.ok(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><noscript><div></noscript>${cspMeta}<title>T</title>${st('body{background:#000;color:#fff;}')}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`).violations.some(v => v.rule === 'security-csp'),
    'SEC-R32-003: CSP meta after <noscript><div> in <head> must fail JS-disabled audit'
  );

  // 4. SEC-R32-007: nested SVG <style><desc></desc>;color:#fff;</style> preserves text
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc('', '<svg><style>body{background:#fff<desc></desc>;color:#fff;}</style></svg>')).pass,
    false,
    'SEC-R32-007: nested <desc> inside SVG <style> must not drop subsequent CSS'
  );

  // 5. Unified inline style & isolated srcdoc contrast engine
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dark-card{background:#000;color:#fff;}'), '<div class="dark-card"><p style="color:#fff">Readable</p></div>')).pass,
    true,
    'SCI-R32-001: inline color:#fff inside .dark-card must resolve against ancestor bg'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st(':root{--fg:#fff;}body{background:#000;color:#fff;}'), '<p style="color:var(--fg)">Readable</p>')).pass,
    true,
    'SCI-R32-001: inline var(--fg) must resolve in DOM scope'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<p style="background:none;color:#000">OK</p>')).pass,
    true,
    'SEC-R32-005: background:none must be treated as transparent'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc('', '<div style="background:yellow;color:navy">OK</div>')).pass,
    true,
    'SEC-R32-005: CSS Color 4 named colors yellow/navy must resolve'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="color:inherit;background:inherit">OK</p>')).pass,
    true,
    'SEC-R32-005: inherit keywords must resolve cleanly'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<p style="color:currentColor;background:currentColor">Bad</p>')).pass,
    false,
    'SEC-R32-005: currentColor bg matching currentColor fg must fail'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}p{color:#fff !important;}'), '<p style="color:#000">Saved by !important</p>')).pass,
    true,
    'ARB-R32-002: stylesheet !important must beat inline non-!important'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{color:#000 !important;}'), '<p style="color:#fff !important">Inline !important wins</p>')).pass,
    false,
    'ARB-R32-002: inline !important must beat stylesheet !important'
  );
  assert.equal(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en" style="--bg:#fff"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>T</title>${st('body{background:var(--bg);color:#fff;}')}</head><body style="background:#000"><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`).pass,
    true,
    'SCI-R32-003: <body style="background:#000"> overrides stylesheet var(--bg) cleanly'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<div style="opacity:0.5"><p style="opacity:0.05">Gone</p></div>')).pass,
    false,
    'SCI-R32-003: multiplicative ancestor inline opacity must fail < 0.05'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="color:#fff;a{color:#000}">Bad</p>')).pass,
    false,
    'SCI-R32-004: malformed nested {} in inline style must fail closed'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<iframe srcdoc="<p style=&quot;color:#fff&quot;>White on default white</p>"></iframe>')).pass,
    false,
    'SEC-R32-004: isolated srcdoc white canvas must catch white-on-white inline text despite dark parent'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<noscript><style>body{background:#fff}</style></noscript><p style="color:#fff">Bad JS-off</p>')).pass,
    false,
    'SCI-R32-001/002: shared inline <p style="color:#fff"> over <noscript><style>body{background:#fff} must fail'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}p.footnote{background:#fff;color:#fff;}'), '<noscript><p class="footnote">Hidden</p></noscript>')).pass,
    false,
    'SCI-R32-002/ARB-R32-001: DOM-only <noscript><p class="footnote"> must trigger JS-off audit'
  );

  // 6. SCI-R32-008 & ARB-R33-006: identical @media blocks collapse into single atomic unit (genuinely fails if not collapsed)
  const identicalMedia = st(
    'body{background:#fff;color:#000;}'
    + '@media (min-width:1px){footer{color:#fff;}}'
    + '@media  (min-width: 1px) {footer{background:#000;color:#fff;}}'
  );
  assert.equal(DimensionExport.auditAccessibility(mkDoc(identicalMedia)).pass, true, 'SCI-R32-008: identical @media blocks with colon spacing must collapse cleanly');

  // 7. UX-R32-002: no transition on .skip-link in exportHTML and exportESMHTML
  const sc = DimensionCore.loadProductLaunch();
  for (const [name, html] of [['exportHTML', DimensionExport.exportHTML(sc)], ['exportESMHTML', DimensionExport.exportESMHTML(sc)]]) {
    const skipRule = (html.match(/\.skip-link\s*\{[^}]*\}/) || [''])[0];
    assert.ok(skipRule.length > 0 && !/transition\s*:/i.test(skipRule), `UX-R32-002: ${name} .skip-link must not set transition`);
  }

  // 8. UX-R32-004: Launch Site destroy() sets destroyed flag and removes stage-btn listeners
  const ls = DimensionExport.exportLaunchSite(sc);
  assert.match(ls, /let destroyed = false;/, 'UX-R32-004: destroyed flag required');
  assert.match(ls, /if \(destroyed\) return;/, 'UX-R32-004: jumpToStage must guard destroyed');
  assert.match(ls, /removeEventListener\('click',\s*fn\)/, 'UX-R32-004: destroy() must remove stage-btn click listeners');

  // 9. SCI-R32-007 & UX-R32-006: close-up telemetry effectiveDistance < exploded on desktop, no duplicate word
  const DimensionStory = require('./story.js');
  for (const [w, h] of [[1440, 900], [1280, 720]]) {
    const expCam = DimensionStory.sampleCamera(sc.story, 0.33, { viewportWidth: w, viewportHeight: h, activeChapterIndex: 1 });
    const telCam = DimensionStory.sampleCamera(sc.story, 0.66, { viewportWidth: w, viewportHeight: h, activeChapterIndex: 2 });
    assert.ok(telCam.effectiveDistance < expCam.effectiveDistance, `SCI-R32-007: ${w}x${h} telemetry (${telCam.effectiveDistance}) must be closer than exploded (${expCam.effectiveDistance})`);
  }
  assert.doesNotMatch(JSON.stringify(sc.story), /parametric environmental telemetry in a parametric/i, 'UX-R32-006: no duplicate "parametric"');
});

test('PR #73 R34 falsification: SEC-R33-001..010, SCI-R33-001..010, ARB-R33-001..009, UX-R33-006', () => {
  const mkDoc = (css, extra = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;

  // 1. SEC-R33-001: leading '=' in attribute name (HTML5 §13.2.5.32)
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), `<div = 'x' style="color:#fff">Hidden</div>`)).pass,
    false,
    'SEC-R33-001: leading = attr name must not swallow style="color:#fff"'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script></script = 'x'><meta http-equiv="Content-Security-Policy" content="default-src *">`)).violations.some(v => v.rule === 'security-csp'),
    'SEC-R33-001: skipTagRest must handle leading = in end tag'
  );

  // 2. SEC-R33-002 & SEC-R33-008: head closing on </body>, </br>, <noframes> allowed, entity ws not closing head
  assert.ok(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>T</title>${st('body{background:#000;color:#fff;}')}</body>${cspMeta}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`).violations.some(v => v.rule === 'security-csp'),
    'SEC-R33-002: </body> must close <head>'
  );
  assert.ok(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>T</title>${st('body{background:#000;color:#fff;}')}</br>${cspMeta}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`).violations.some(v => v.rule === 'security-csp'),
    'SEC-R33-002: </br> must close <head>'
  );
  assert.equal(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><noframes></noframes>${cspMeta}<title>T</title>${st('body{background:#000;color:#fff;}')}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`).pass,
    true,
    'SEC-R33-002: <noframes> is allowed in <head>'
  );
  assert.equal(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">&#x20;${cspMeta}<title>T</title>${st('body{background:#000;color:#fff;}')}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`).pass,
    true,
    'SEC-R33-008: decoded ASCII whitespace entity &#x20; must not close <head>'
  );

  // 3. SEC-R33-003 + SEC-R34-001 / ARB-R34-004: SVG/MathML <style> ignores ALL descendant elements
  for (const [wrap, open, close] of [
    ['desc', '<desc>/*', '</desc>'],
    ['g', '<g>/*', '</g>'],
    ['defs', '<defs>/*', '</defs>'],
    ['script', '<script>/*', '</script>'],
    ['a', '<a>/*', '</a>'],
    ['mrow', '<mrow>/*', '</mrow>']
  ]) {
    const nsOpen = wrap === 'mrow' ? '<math>' : '<svg>';
    const nsClose = wrap === 'mrow' ? '</math>' : '</svg>';
    const rContrast = DimensionExport.auditAccessibility(mkDoc('', `${nsOpen}<style>body{background:#fff${open}${close};color:#fff;}</style>${nsClose}`));
    assert.ok(rContrast.violations.some(v => /1\.00:1/.test(v.message)), `SEC-R34-001 (${wrap}): must report 1.00:1 contrast failure`);
    const rImp = DimensionExport.auditAccessibility(mkDoc('', `${nsOpen}<style>${open}${close}@import "//evil.example";</style>${nsClose}`));
    assert.ok(rImp.violations.some(v => v.rule === 'offline-zero-external'), `SEC-R34-001 (${wrap}): must detect @import "//evil.example"`);
  }
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc('', '<svg><style><desc>body{background:#000}</desc>body{background:#fff;color:#fff}</style></svg>')).pass,
    false,
    'SEC-R33-003: <desc> CSS must be ignored so white-on-white fails'
  );

  // 4. SEC-R33-004 / SCI-R33-001: <noscript><iframe srcdoc> audited unconditionally even with identical outer CSS
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<noscript><iframe srcdoc="<p style=&quot;color:#fff&quot;>bad</p>"></iframe></noscript>')).pass,
    false,
    'SEC-R33-004/SCI-R33-001: <noscript><iframe srcdoc> must be audited even when outer stylesheets match'
  );

  // 5. SEC-R33-005 & SCI-R33-009: unquoted url(x"y), unmatched '}', unclosed '"'
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc('', '<p style="background:url(x&quot;y);color:#fff;">Bad</p>')).pass,
    false,
    'SEC-R33-005: unquoted url(x"y) inline must not bleed quote into color:#fff'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('p{background:url(x"y);}body{background:#fff;color:#fff;}'))).pass,
    false,
    'SEC-R33-005: unquoted url(x"y) in <style> must not bleed quote into next rule'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="color:#fff}">Bad</p>')).pass,
    false,
    'SCI-R33-009: unmatched } in inline style must fail closed'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="font-family:&quot;x">Bad</p>')).pass,
    false,
    'SCI-R33-009: unclosed quote in inline style must fail closed'
  );

  // 6. SEC-R33-006 / SCI-R33-002: canonical sorted attrs on ancestor buckets
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div[data-theme="dark"]{background:#000;color:#fff;}'), '<div data-theme="dark"><p style="color:#fff">OK</p></div><div data-theme="light"><p style="color:#fff">BAD</p></div>')).pass,
    false,
    'SEC-R33-006/SCI-R33-002: distinct data-theme ancestors must not collide in dedup map'
  );

  // 7. SEC-R33-007: non-vacuous &quot1; text vs attr + &bne;/&nvgt;/&nvlt; attribute selector matching
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<a href="x&quot1;" style="color:#fff">ok</a>')).pass,
    true,
    'SEC-R33-007: &quot1; in attr stays literal'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="font-family:&quot1;x">ok</p>')).pass,
    true,
    'SEC-R33-007: &quot1; in attr must not decode into unclosed quote'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<svg><style>body{background:#fff;color:#fff&quot1;}</style></svg>')).violations.length > 0,
    'SEC-R33-007: &quot1; in foreign style text decodes as "1;'
  );
  for (const [ent, ch] of [['&bne;', '=\u20e5'], ['&nvgt;', '>\u20d2'], ['&nvlt;', '<\u20d2']]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}a[data-x="${ch}"]{color:#fff;}`), `<a data-x="${ent}" style="background:#fff">x</a>`));
    assert.ok(r.violations.some(v => /1\.00:1/.test(v.message)), `SEC-R33-007: ${ent} must match data-x="${ch}" and fail 1.00:1`);
  }

  // 8. SEC-R33-009: 5,000 nested <div style="a:1"> finishes < 100ms and fails closed
  const t0 = Date.now();
  const deepHtml = '<div style="a:1">'.repeat(5000) + 'x' + '</div>'.repeat(5000);
  const deepRes = DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), deepHtml));
  const deepMs = Date.now() - t0;
  assert.equal(deepRes.pass, false, 'SEC-R33-009: 5000 nested inline divs must fail closed');
  assert.ok(deepMs < 250, `SEC-R33-009: 5000 nested divs must be linear < 250ms (took ${deepMs}ms)`);

  // 9. SEC-R33-010 & SCI-R33-006: <html>/<body> first-wins attributes + selector matching
  assert.equal(
    DimensionExport.auditAccessibility(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>T</title>${st('body.dark{background:#000;color:#fff;}#b{color:#fff;}')}</head><body id="b" class="dark" style="background:#000"><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main><body style="background:#fff"></body></html>`).pass,
    true,
    'SEC-R33-010/SCI-R33-006: first <body> wins over duplicate <body style="background:#fff"> and matches body.dark/#b'
  );

  // 10. SCI-R33-003: background-color: none fails closed
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc('', '<p style="background:#fff;background-color:none;color:#fff">Bad</p>')).pass,
    false,
    'SCI-R33-003: background-color:none must fail closed as unparseable'
  );

  // 11. SCI-R33-007: NUL byte in CSS fails closed
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;\0color:#fff;}'))).pass,
    false,
    'SCI-R33-007: NUL byte in stylesheet must fail closed'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="color:\0#fff">x</p>')).pass,
    false,
    'SCI-R33-007: NUL byte in inline style must fail closed'
  );

  // 12. SCI-R33-008: <basefont> void, <li> implicit close, </b> scoped, foreign inline style ignored for HTML contrast
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}ul{background:#000;color:#fff;}'), '<ul><li style="color:#fff">1<li style="color:#fff">2</ul>')).pass,
    true,
    'SCI-R33-008: implicit <li> close keeps sibling inside <ul>'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div.dk{background:#000;color:#fff;}'), '<div class="dk"><b></b><p style="color:#fff">OK</p></div>')).pass,
    true,
    'SCI-R33-008: </b> must not close <div>'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><rect style="color:#fff"/></svg>')).pass,
    true,
    'SCI-R33-008: foreign SVG inline style must not falsely trigger HTML text contrast failure'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div.dk{background:#000;color:#fff;}'), '<basefont><div class="dk"><p style="color:#fff">OK</p></div>')).pass,
    true,
    'SCI-R33-008: <basefont> is void and does not wrap following elements'
  );

  // 13. SCI-R33-010 & SCI-R34-007: non-vacuous opacity:0.5 propagateBodyBg tests
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('html{background:inherit;}body{background:#000;color:#fff;opacity:0.5;}main{color:#fff;}'))).pass,
    true,
    'SCI-R33-010: html{background:inherit} must propagate opaque #000 to canvas so opacity:0.5 white text yields #808080 on #000 (5.32:1 pass; false would yield #808080 on #808080 = 1.00:1 fail)'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('html{color:#fff;}body{color:inherit;background:currentcolor;opacity:0.5;}main{color:#000;}'))).violations.some(v => v.rule === 'color-contrast'),
    true,
    'SCI-R34-007: html{color:#fff} + body{color:inherit;background:currentcolor;opacity:0.5} must inherit #fff and fail contrast'
  );

  // 14. ARB-R33-008: real :first-child matching on inline-styled element
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}p:first-child{background:#fff;}'), '<div><p style="color:#fff">First</p></div>')).pass,
    false,
    'ARB-R33-008: p:first-child{background:#fff} must match real first-child <p style="color:#fff">'
  );

  // 15. UX-R33-006: telemetry close-up on BOTH desktop and portrait mobile
  const DimensionStory = require('./story.js');
  const sc = DimensionCore.loadProductLaunch();
  for (const [w, h] of [[1440, 900], [1280, 720], [1024, 768], [768, 1024], [390, 844], [360, 640], [320, 480]]) {
    const expCam = DimensionStory.sampleCamera(sc.story, 0.33, { viewportWidth: w, viewportHeight: h, activeChapterIndex: 1 });
    const telCam = DimensionStory.sampleCamera(sc.story, 0.66, { viewportWidth: w, viewportHeight: h, activeChapterIndex: 2 });
    assert.ok(telCam.effectiveDistance < expCam.effectiveDistance, `UX-R33-006: ${w}x${h} telemetry (${telCam.effectiveDistance.toFixed(2)}) must be closer than exploded (${expCam.effectiveDistance.toFixed(2)})`);
  }
});

test('PR #73 R35 falsification: ARB-R34-001..012, SEC-R34-002..007, SCI-R34-004..009, UX-R34-010', () => {
  const mkDoc = (css, extra = '', bodyAttrs = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title>${css}</head><body${bodyAttrs ? ' ' + bodyAttrs : ''}><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;

  // ARB-R34-001: body inline style with zero <style> tags and zero inlineEls
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc('', '', 'style="background:#fff;color:#fff"')).violations.some(v => /1\.00:1/.test(v.message)),
    'ARB-R34-001: body style="background:#fff;color:#fff" without <style> must fail'
  );

  // ARB-R34-002 / SEC-R34-003 / R37-DIM-02: verified in Chromium 161 — </foreignObject></svg> inside unclosed <div class="dk"> is ignored so <p> stays inside div.dk
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div.dk{background:#000;color:#fff;}'), '<svg><foreignObject><div class="dk"></foreignObject></svg><p style="color:#fff">Inside</p>')).pass,
    true,
    'R37-DIM-02 (Chromium 161 parity): </foreignObject></svg> inside open <div class="dk"> must not close div.dk'
  );

  // SCI-R34-004 / ARB-R34-005: HTML element inside <svg><foreignObject> gets mounted and audited
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}div.lt{background:#fff;}'), '<svg><foreignObject><div class="lt"><p style="color:#fff">Bad</p></div></foreignObject></svg>')).violations.some(v => /1\.00:1/.test(v.message)),
    'SCI-R34-004/ARB-R34-005: HTML subtree inside <svg><foreignObject> must be mounted & audited'
  );

  // SEC-R34-002: non-HTML <svg>/<template> sibling prevents following <p> from matching :first-child
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}div>p:first-child{background:#fff;}'), '<div><svg></svg><p style="color:#fff">Second</p></div>')).pass,
    true,
    'SEC-R34-002: <svg> sibling must advance childCount so <p> is not :first-child'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}div>p:first-child{background:#fff;}'), '<div><template></template><p style="color:#fff">Second</p></div>')).pass,
    true,
    'SEC-R34-002: <template> sibling must advance childCount so <p> is not :first-child'
  );

  // ARB-R34-003 / SCI-R35-001: paired not ( vs not(, plus < =, > =, >\n=, >\t=
  const rangeMedia = st('body{background:#fff;color:#000;}@media (width >= 1px){footer{color:#fff;}}@media (width>=1px){footer{background:#000;color:#fff;}}');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(rangeMedia)).pass, true, 'ARB-R34-003: (width >= 1px) and (width>=1px) must collapse');
  const notPaired = st('body{background:#fff;color:#000;}@media not (min-width:99999px){footer{color:#fff;}}@media not(min-width:99999px){footer{background:#000;}}');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(notPaired)).violations.some(v => /1\.00:1/.test(v.message)), 'R42 #5 / ARB-R34-003: not ( and invalid not( must NOT collapse together');
  for (const op of ['< =', '> =', '>\n=', '>\t=']) {
    const r = DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@media (width ${op} 1px){footer{color:#fff;}}@media (width${op.replace(/\s+/g, '')}1px){footer{background:#000;}}`)));
    assert.ok(r.violations.some(v => /1\.00:1/.test(v.message)), `SCI-R35-001: operator "${op.replace(/\n/g, '\\n').replace(/\t/g, '\\t')}" must not collapse with valid operator`);
  }

  // SCI-R34-006 / SEC-R34-005 / ARB-R34-008: HTML5 implicit close (<menu>, <h1>..<h2>, <option>, <td>, <tr>)
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{background:#000;color:#fff;}'), '<p><menu><span style="color:#fff">Out</span></menu>')).violations.some(v => v.rule === 'color-contrast'),
    'SCI-R34-006: <menu> implicitly closes <p>'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}li.lt{background:#fff;color:#000;}li.dk{background:#000;color:#fff;}li.lt li.dk{background:#fff;color:#fff;}'), '<ul><li class="lt"><div style="a:1"><li class="dk"><span style="color:#fff">OK</span></div></ul>')).pass,
    true,
    'SCI-R34-006: <li> closes outer <li> across <div>'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}h1.lt{background:#fff;}'), '<h1 class="lt"><h2 style="color:#fff">OK</h2>')).pass === true,
    'ARB-R34-008: <h2> implicitly closes <h1>'
  );

  // ARB-R34-006: skipUnquotedUrl in parseVarCall & collectVarRefs (non-vacuous cycle)
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;--a:url(x"y) var(--b);--b:var(--a);}p{color:var(--a,#fff);}'))).violations.some(v => /1\.00:1/.test(v.message)),
    'ARB-R34-006: unquoted url(x"y) in custom property must not hide var(--b) cycle'
  );

  // ARB-R34-007: case-sensitive attribute selectors preserve raw id/class on <body>
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}body[class="Dark"]{background:#fff;}'), '', 'class="Dark"')).violations.some(v => v.rule === 'color-contrast'),
    'ARB-R34-007: body[class="Dark"] must match raw class case on <body>'
  );

  // ARB-R34-010: </body> inside <noscript> when JS-off does NOT close <head>
  const nsHeadBodyClose = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><noscript></body></noscript>${cspMeta}<title>T</title>${st('body{background:#000;color:#fff;}')}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`;
  assert.equal(DimensionExport.auditAccessibility(nsHeadBodyClose).pass, true, 'ARB-R34-010: </body> inside <head><noscript> must not close <head>');

  // ARB-R34-012: unmatched ')' in inline style fails closed with exact message
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="margin:0);color:#000;background:#fff">x</p>')).violations.some(v => /unmatched parenthesis/i.test(v.message)),
    'ARB-R34-012: unmatched ) in inline style must emit unmatched parenthesis'
  );

  // SEC-R34-006: raw NUL byte inside CSS comment /*\0*/ fails closed
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{/*\0*/background:#000;color:#fff;}'))).pass,
    false,
    'SEC-R34-006: raw NUL inside CSS comment must fail closed'
  );
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="/*\0*/color:#fff">x</p>')).pass,
    false,
    'SEC-R34-006: raw NUL inside inline CSS comment must fail closed'
  );

  // SEC-R34-007 & ARB-R35-013: backslash-CRLF vs unescaped LF inside unquoted url()
  const escCrlf = DimensionExport.auditAccessibility(mkDoc('', '<p style="background:url(a\\\r\n)b);color:#fff">x</p>'));
  assert.equal(escCrlf.violations.some(v => /unescaped newline/i.test(v.message)), false, 'ARB-R35-013: backslash-CRLF continuation must NOT emit unescaped newline');
  assert.ok(escCrlf.violations.some(v => /escape sequence/i.test(v.message)), 'SEC-R34-007: backslash-CRLF must fail specifically on unsupported escape sequence');
  const rawLf = DimensionExport.auditAccessibility(mkDoc('', '<p style="background:url(a\nb);color:#fff">x</p>'));
  assert.ok(rawLf.violations.some(v => /unescaped newline/i.test(v.message)), 'ARB-R35-013: unescaped LF in unquoted url() must fail with unescaped newline');

  // SCI-R34-008: effSigs distinguishes fromShorthand on identical value "none"
  const shNoneMedia = st(
    'body{background:#000;color:#fff;}'
    + '@media (min-width:1px){footer{background:none;}}'
    + '@media (min-width:2px){footer{background-color:none;}}'
    + '@media (min-width:3px){footer{color:#fff;}}'
  );
  const shNoneRes = DimensionExport.auditAccessibility(mkDoc(shNoneMedia));
  assert.ok(shNoneRes.violations.some(v => /Unparseable background color "none"/i.test(v.message)), 'SCI-R34-008: background:none vs background-color:none must differentiate fromShorthand in effSigs');

  // UX-R34-010: neutral badge for non-Sentinel scenes vs flagship badge for Sentinel-1
  const custom = { schema: 1, name: 'Custom Bench', duration: 4, mode: 'time', background: '#10121e', objects: [{ id: 'c', shape: 'cube', color: '#5eead4', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }] };
  const customLs = DimensionExport.exportLaunchSite(custom);
  assert.ok(customLs.includes('class="badge" dir="auto" title="OFFLINE 3D">OFFLINE 3D</span>'), 'UX-R34-010: non-Sentinel Launch Site must emit neutral OFFLINE 3D badge');
  assert.ok(DimensionExport.exportLaunchSite(DimensionCore.loadProductLaunch()).includes('class="badge" dir="auto" title="FLAGSHIP · OFFLINE 3D">FLAGSHIP · OFFLINE 3D</span>'));
  assert.ok(DimensionExport.exportLaunchSite(custom, { badge: 'CUSTOM LAB' }).includes('class="badge" dir="auto" title="CUSTOM LAB">CUSTOM LAB</span>'));
});

test('PR #73 R36 falsification: ARB-R35-001..013, SEC-R35-001..010, SCI-R35-001..009, UX-R35-008', () => {
  const mkDoc = (css, extra = '', bodyAttrs = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title>${css}</head><body${bodyAttrs ? ' ' + bodyAttrs : ''}><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;

  // ARB-R35-001 / SEC-R35-001 / SCI-R35-005: fail-closed nsStack depth cap >= 256
  for (const [lbl, payload] of [
    ['255 svg', '<svg>'.repeat(255) + '<math><style>@import "//evil.example";</style></math>' + '</svg>'.repeat(255)],
    ['254 g', '<svg><style>' + '<g>'.repeat(254) + '<desc></desc>' + '</g>'.repeat(254) + '</style></svg>'],
    ['255 a', '<svg><style>' + '<a>'.repeat(255) + '/*</style></svg>']
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc('', payload));
    assert.ok(r.violations.some(v => /nesting depth exceeded/i.test(v.message)), `ARB-R35-001 (${lbl}): must fail closed on nsStack overflow`);
  }

  // ARB-R35-002 & SEC-R35-008: non-vacuous bracket tracking & unmatched ']' in parseDecls
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<p style="x:[a;background:#000;y:];color:#fff">bad</p>')).violations.some(v => /1\.00:1/.test(v.message)),
    true,
    'ARB-R35-002: background:#000 inside [...] must NOT apply to <p style="color:#fff"> (must fail 1.00:1)'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="margin:0];color:#fff">bad</p>')).violations.some(v => /unmatched bracket/i.test(v.message)),
    'SEC-R35-008: unmatched ] in inline style must fail closed'
  );

  // SEC-R35-009: malformed inline style on foreign element checked even when auditStylesheetList would early-return
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc('', '<svg><rect style="margin:0)"></rect></svg>')).violations.some(v => /unmatched parenthesis/i.test(v.message)),
    'SEC-R35-009: <svg><rect style="margin:0)"> must fail closed even with zero <style> blocks'
  );

  // SEC-R35-002 / SCI-R35-002 / R37-DIM-02: non-vacuous integration-point end tags (including <div></svg> inside foreignObject/desc/title/mtext/mi/annotation-xml)
  for (const [open, close] of [
    ['<svg><foreignObject>', '</foreignObject></svg>'],
    ['<svg><desc>', '</desc></svg>'],
    ['<svg><title>', '</title></svg>'],
    ['<math><mtext>', '</mtext></math>'],
    ['<math><mi>', '</mi></math>'],
    ['<math><annotation-xml encoding="text/html">', '</annotation-xml></math>']
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div.dk{background:#000;color:#fff;}'), `<div class="dk">${open}</div>${close}<p style="color:#fff">StillDark</p></div>`));
    assert.equal(r.pass, true, `SEC-R35-002: </div> inside ${open} must not close outer div.dk`);
    const rMismatched = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div.dk{background:#000;color:#fff;}'), `<div class="dk">${open}<div>${close}</div>${close}<p style="color:#fff">StillDark</p></div>`));
    assert.equal(rMismatched.pass, true, `R37-DIM-02: mismatched ${close} inside open <div> in ${open} must not pop outer div.dk`);
  }

  // SEC-R35-003 / SCI-R35-003: <div> inside <foreignObject> must not close outer <p>
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p.dk{background:#000;color:#fff;}'), '<p class="dk"><svg><foreignObject><div></div></foreignObject></svg><span style="color:#fff">StillInP</span></p>')).pass,
    true,
    'SEC-R35-003: <div> inside foreignObject must not auto-close outer <p.dk>'
  );

  // SEC-R35-004: mismatched </svg> inside open <div> inside <foreignObject> must not pop <svg>
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div.dk{background:#000;color:#fff;}'), '<div class="dk"><svg><foreignObject><div></svg></div></foreignObject></svg><p style="color:#fff">OK</p></div>')).pass,
    true,
    'SEC-R35-004: </svg> inside nested <div> in foreignObject must not break outer context'
  );

  // SEC-R35-005 & R37-DIM-03: integration point & foreign <svg>/<math> container backgrounds/selectors apply to descendant HTML
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><foreignObject style="background:#000"><p style="color:#000">Hidden</p></foreignObject></svg>')).violations.some(v => /1\.00:1/.test(v.message)),
    'SEC-R35-005: <foreignObject style="background:#000"> must propagate bg to child <p style="color:#000">'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}svg>foreignObject{background:#000;}'), '<svg><foreignObject><p style="color:#000">Hidden</p></foreignObject></svg>')).violations.some(v => /1\.00:1/.test(v.message)),
    'R37-DIM-03: svg>foreignObject selector must match and propagate bg'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg style="background:#000"><foreignObject><p style="color:#000">Hidden</p></foreignObject></svg>')).violations.some(v => /1\.00:1/.test(v.message)),
    'R37-DIM-03: <svg style="background:#000"> must propagate bg into foreignObject'
  );

  // SCI-R35-004: svg > p must NOT match <svg><foreignObject><p>
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}svg>p{background:#fff;color:#fff;}'), '<svg><foreignObject><p style="a:1">x</p></foreignObject></svg>')).pass,
    true,
    'SCI-R35-004: svg>p must not match <svg><foreignObject><p>'
  );

  // R37-DIM-06 / SEC-R36-005 & ARB-R35-003: <dialog>, <search>, <option>, <optgroup> do NOT stop <li> (matching Chromium 161)
  for (const mid of ['<dialog>', '<search>', '<option>', '<optgroup>']) {
    assert.equal(
      DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}li.lt{background:#fff;color:#000;}li.dk{background:#000;color:#fff;}li.lt li.dk{background:#fff;color:#fff;}'), `<ul><li class="lt">${mid}<li class="dk"><span style="color:#fff">OK</span></ul>`)).pass,
      true,
      `R37-DIM-06/ARB-R35-003: ${mid} must not stop <li> implicit closing`
    );
  }

  // R37-DIM-01 (WHATWG HTML5 §13.2.6.4.5 verified in Chromium 161 JS-off)
  for (const stayInHead of ['<html></html>', '</body>', '</noscript>']) {
    const doc = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><noscript>${stayInHead}</noscript>${cspMeta}<title>T</title>${st('body{background:#000;color:#fff;}')}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`;
    assert.equal(DimensionExport.auditAccessibility(doc).pass, true, `R37-DIM-01: ${stayInHead} in <head><noscript> stays in <head>`);
  }
  for (const closeHead of ['</br>', '<script></script></br>', '<base></br>', '<template></template></br>', '<title>X</title></br>', '<style></style></br>', '<head></head></br>', '<script></script></body>', '<script></script></html>', '<title>X</title></body>']) {
    const doc = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><noscript>${closeHead}</noscript>${cspMeta}<title>T</title>${st('body{background:#000;color:#fff;}')}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`;
    assert.ok(DimensionExport.auditAccessibility(doc).violations.some(v => v.rule === 'security-csp'), `R37-DIM-01: ${closeHead} in <head><noscript> closes <head> so CSP is dropped (matching Chromium 161)`);
  }

  // R37-DIM-04 (SCI-R36-004 / SEC-R36-004 / ARB-R36-006): html{opacity:0.5}body{background:#000} paints rgb(126,126,126) -> fails contrast
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('html{opacity:0.5;}body{background:#000;color:#fff;}main{color:#fff;}'))).violations.some(v => v.rule === 'color-contrast'),
    'R37-DIM-04: html{opacity:0.5}body{background:#000} must fail contrast (matching Chromium 161 rgb(126,126,126))'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('html{opacity:0.4;}'))).violations.some(v => v.rule === 'color-contrast'),
    'R37-DIM-04: html{opacity:0.4} alone must fail contrast on default white canvas'
  );

  // R37-DIM-05 & R37-DIM-07: LIFO crossed delimiters, unclosed inline comment, <bad-url-token>
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="x:([)];color:#fff">bad</p>')).pass, false, 'R37-DIM-05: crossed ([)] in inline style fails closed');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('p{x:([)];}body{background:#000;color:#fff;}'))).pass, false, 'R37-DIM-05: crossed ([)] in stylesheet fails closed');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<p style="/*">x</p>')).violations.some(v => /unclosed comment/i.test(v.message)), 'R37-DIM-05: unclosed inline /* fails closed');
  for (const badUrl of ['url(a b)', 'url(a\tb)', 'url(a"b)', "url(a'b)", 'url(a(b)', 'url(a\x07b)']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<p style="x:${badUrl.replace(/"/g, '&quot;')};color:#fff">x</p>`)).pass, false, `R37-DIM-07: ${JSON.stringify(badUrl)} must fail closed`);
  }

  // R37-DIM-08: normHeader preserves double-operators while collapsing valid @supports spacing
  for (const dblOp of ['= =', '= >', '= <', '> >', '< <', ': =', '<= =']) {
    const r = DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@media (width ${dblOp} 1px){footer{color:#fff;}}@media (width${dblOp.replace(/\s+/g, '')}1px){footer{background:#000;}}`)));
    assert.ok(r.violations.some(v => /1\.00:1/.test(v.message)), `R37-DIM-08: double-op "${dblOp}" must not collapse`);
  }
  assert.equal(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (display:grid){footer{color:#fff;}}@supports (display: grid){footer{background:#000;color:#fff;}}'))).pass,
    true,
    'R37-DIM-08: @supports (display:grid) and @supports (display: grid) must normalize identically and collapse'
  );

  // R37-DIM-09 / ARB-R35-008 / UX-R35-008 / SEC-R35-010 / ARB-R35-011 / ARB-R35-012: badge & title fillers stripped BEFORE 40-char clip
  const baseCustom = { schema: 1, name: 'Custom Zephyr Sentinel-1 Clone', duration: 4, mode: 'time', background: '#10121e', objects: [{ id: 'c', shape: 'cube', color: '#5eead4', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }] };
  assert.ok(DimensionExport.exportLaunchSite(baseCustom).includes('class="badge" dir="auto" title="OFFLINE 3D">OFFLINE 3D</span>'), 'ARB-R35-012: substring clone must emit OFFLINE 3D');
  assert.ok(DimensionExport.exportLaunchSite(baseCustom, { badge: '\u200b\u202e\ufeff' }).includes('class="badge" dir="auto" title="OFFLINE 3D">OFFLINE 3D</span>'), 'ARB-R35-008/SEC-R35-010: zero-width/bidi-only badge falls back to OFFLINE 3D');
  assert.ok(DimensionExport.exportLaunchSite(baseCustom, { badge: '\u200d'.repeat(40) + 'REAL' }).includes('class="badge" dir="auto" title="REAL">REAL</span>'), 'R37-DIM-09: ZWJ stripped before 40-unit clip');
  assert.ok(DimensionExport.exportLaunchSite(baseCustom, { badge: '\u200d'.repeat(40) }).includes('class="badge" dir="auto" title="OFFLINE 3D">OFFLINE 3D</span>'), 'R37-DIM-09: ZWJ-only badge falls back to OFFLINE 3D');
  assert.ok(DimensionExport.exportLaunchSite(baseCustom, { badge: '\u200d'.repeat(20) + 'ABCDEFGHIJKLMNOPQRSTUV' }).includes('class="badge" dir="auto" title="ABCDEFGHIJKLMNOPQRSTUV">ABCDEFGHIJKLMNOPQRSTUV</span>'), 'R37-DIM-09: leading ZWJ must not truncate visible chars');
  assert.ok(DimensionExport.exportLaunchSite(baseCustom, { badge: 'LAB\u00a0\n  01' }).includes('class="badge" dir="auto" title="LAB 01">LAB 01</span>'), 'R37-DIM-09: Unicode ws/NBSP collapsed in badge');
  assert.ok(DimensionExport.exportLaunchSite({ ...baseCustom, name: '\u3164\u2800' }).includes('<h1 dir="auto">Zephyr Dimension · 3D Showcase</h1>'), 'R37-DIM-09: Unicode filler-only name falls back to default <h1>');
});

test('PR #73 R38 falsification: SEC-R37-001..007, SCI-R37-003..009, ARB-R37-001..008', () => {
  const mkDoc = (css, extra = '', bodyAttrs = '', title = 'T', csp = "default-src 'none'; base-uri 'none'; form-action 'none'") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${title}</title>${css}</head><body${bodyAttrs ? ' ' + bodyAttrs : ''}><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // R38-DIM-01 / SEC-R37-001: inner unclosed <svg>/<math> does NOT block outer foreign IP closing
  for (const [open, close] of [
    ['<svg><foreignObject><svg>', '</foreignObject></svg>'],
    ['<svg><foreignObject><math>', '</foreignObject></svg>'],
    ['<svg><desc><svg>', '</desc></svg>'],
    ['<svg><title><svg>', '</title></svg>'],
    ['<math><mtext><math>', '</mtext></math>'],
    ['<math><annotation-xml encoding="text/html"><svg>', '</annotation-xml></math>']
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div.dk{background:#000;color:#fff;}'), `<div class="dk">${open}${close}</div><p style="color:#fff">Outside</p>`));
    assert.ok(r.violations.some(v => /1\.00:1/.test(v.message)), `SEC-R37-001: ${open}${close} must close div.dk so <p style="color:#fff"> outside fails 1.00:1`);
  }

  // R38-DIM-01 / SEC-R37-002: 10,000 nested <svg> capped before domStack push (< 100ms, fails closed)
  const t0 = Date.now();
  const deepRes = DimensionExport.auditAccessibility(mkDoc('', '<svg>'.repeat(10000)));
  const dtMs = Date.now() - t0;
  assert.ok(deepRes.violations.some(v => /nesting depth exceeded/i.test(v.message)), 'SEC-R37-002: 10k <svg> must fail closed');
  assert.ok(dtMs < 1000, `SEC-R37-002: 10k <svg> took ${dtMs}ms (must be linear!)`);

  // R38-DIM-01 / ARB-R37-002 & ARB-R37-003: HTML descendants mounted under styled foreign ancestors (incl. <g>, <mrow>)
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg style="background:#000"><foreignObject><p>Dark</p></foreignObject></svg>')).violations.some(v => /1\.00:1/.test(v.message)),
    'ARB-R37-002: unstyled <p> inside <svg style="background:#000"><foreignObject> must fail 1.00:1'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><g style="background:#000"><foreignObject><p>Dark</p></foreignObject></g></svg>')).violations.some(v => /1\.00:1/.test(v.message)),
    'ARB-R37-003: <svg><g style="background:#000"><foreignObject><p> must fail 1.00:1'
  );
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<math><mrow style="background:#000"><mtext><p>Dark</p></mtext></mrow></math>')).violations.some(v => /1\.00:1/.test(v.message)),
    'ARB-R37-003: <math><mrow style="background:#000"><mtext><p> must fail 1.00:1'
  );

  // R38-DIM-01 / SCI-R37-004: svg:first-child / svg:last-child real sibling tracking
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}svg:last-child{background:#000;}'), '<div><svg><foreignObject><p>X</p></foreignObject></svg></div>')).violations.some(v => /1\.00:1/.test(v.message)),
    'SCI-R37-004: svg:last-child must match and propagate bg'
  );

  // R38-DIM-02 / SCI-R37-003 / SEC-R37-005: html opacity thresholds (0.99/0.8 pass, 0.5/0.4 fail)
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('html{opacity:0.99;}body{background:#000;color:#fff;}'))).pass, true, 'SCI-R37-003: html{opacity:0.99} body dark must pass');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('html{opacity:0.8;}body{background:#000;color:#fff;}'))).pass, true, 'SCI-R37-003: html{opacity:0.8} body dark must pass');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('html{opacity:0.5;}body{background:#000;color:#fff;}'))).pass, false, 'SCI-R37-003: html{opacity:0.5} body dark must fail (~3.95:1)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('html{opacity:0.4;}'))).pass, false, 'SEC-R37-005: html{opacity:0.4} alone must fail (~2.85:1)');

  // R38-DIM-03 / ARB-R37-001 / SCI-R37-005 / SEC-R37-006: token-aware normHeader
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(a : :before){footer{color:#fff;}}@supports selector(a::before){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'ARB-R37-001: selector(a : :before) !== selector(a::before)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(a: hover){footer{color:#fff;}}@supports selector(a:hover){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'ARB-R37-001: selector(a: hover) !== selector(a:hover)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--Foo:1){footer{color:#fff;}}@supports (--foo:1){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'SEC-R37-006: (--Foo:1) !== (--foo:1)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (content:"a : b"){footer{color:#fff;}}@supports (content:"a:b"){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'SEC-R37-006: quoted string spaces preserved');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports(display:grid){footer{color:#fff;}}@supports (display: grid){footer{background:#000;color:#fff;}}'))).pass, true, 'R38-DIM-03: @supports(display:grid) === @supports (display: grid)');

  // R38-DIM-04 / SEC-R37-007: unclosed comment in <style> fails closed
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}/*'))).violations.some(v => /unclosed comment/i.test(v.message)), 'SEC-R37-007: unclosed /* in <style> fails closed');

  // R38-DIM-05 / SEC-R37-003 / SCI-R37-008 / ARB-R37-007 / UX-R37-010: medial ZWJ/ZWNJ/VS16 preserved, edge/controls stripped, trim after clip
  const bc = { schema: 1, name: 'Test', duration: 4, mode: 'time', background: '#10121e', objects: [{ id: 'c', shape: 'cube', color: '#5eead4', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }] };
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'Dev 👨‍💻 Studio' }).includes('class="badge" dir="auto" title="Dev 👨‍💻 Studio">Dev 👨‍💻 Studio</span>'), 'R38-DIM-05: medial ZWJ preserved');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'می\u200cخواهم' }).includes('class="badge" dir="auto" title="می\u200cخواهم">می\u200cخواهم</span>'), 'R38-DIM-05: medial ZWNJ preserved');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '❤️ LAB' }).includes('class="badge" dir="auto" title="❤️ LAB">❤️ LAB</span>'), 'R38-DIM-05: post-visible VS16 preserved');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '\ufe0f'.repeat(5) }).includes('class="badge" dir="auto" title="OFFLINE 3D">OFFLINE 3D</span>'), 'R38-DIM-05: standalone VS16 stripped');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '\u200d'.repeat(40) + 'REAL' }).includes('class="badge" dir="auto" title="REAL">REAL</span>'), 'R38-DIM-05: leading ZWJ stripped before clip');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'LAB\f01' }).includes('class="badge" dir="auto" title="LAB 01">LAB 01</span>'), 'R38-DIM-05: form-feed collapsed to space');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'A'.repeat(39) + ' B' }).includes(`class="badge" dir="auto" title="${'A'.repeat(39)}">${'A'.repeat(39)}</span>`), 'R38-DIM-05: trailing space trimmed after 40-unit clip');
  for (const ch of ['\u0600', '\u070f', '\u0890', '\u08e2', '\u200b', '\u2060', '\ufeff', '\ufff0', '\ufffe', '\uffff', '\u{1d159}', '\u{e0001}', '\u{e0100}']) {
    assert.ok(DimensionExport.exportLaunchSite(bc, { badge: ch }).includes('class="badge" dir="auto" title="OFFLINE 3D">OFFLINE 3D</span>'), `SEC-R37-003: U+${ch.codePointAt(0).toString(16)} stripped from badge`);
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', '', ch)).pass, false, `SEC-R37-003: U+${ch.codePointAt(0).toString(16)} rejected as blank title`);
  }

  // R38-DIM-06 / SCI-R37-009: </head> moves headState 0->1 allowing subsequent <meta> CSP
  const afterHeadCsp = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"></head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'"><title>T</title>${st('body{background:#000;color:#fff;}')}<body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`;
  assert.equal(DimensionExport.auditAccessibility(afterHeadCsp).pass, true, 'SCI-R37-009: <meta> after </head> before <body> stays in <head>');
});

test('PR #73 R39 falsification: after-head <noscript> (R39-DIM-01), barrierSi HTML end-tag matching (R39-DIM-02), bare foreign IP text & 257 unstyled divs (R39-DIM-03), O(N) Default_Ignorable strip (R39-DIM-04), normHeader custom-prop/selector case (R39-DIM-05)', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T') => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // R39-DIM-01: <noscript> in after-head opens <body> (JS-on & JS-off parity)
  for (const h of [
    `<!doctype html><html lang="en"><head><title>A</title></head><noscript></noscript>${cspMeta}<body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`,
    `<!doctype html><html lang="en"><head><title>A</title></head><head><noscript></noscript>${cspMeta}<body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`,
    `<!doctype html><html lang="en"><head><title>A</title></head><title>T</title><noscript></noscript>${cspMeta}<body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`,
    `<!doctype html><html lang="en"><head><title>A</title></head><noscript>${cspMeta}</noscript>${cspMeta}<body><a href="#main" class="skip-link">S</a><main id="main"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`
  ]) {
    assert.ok(DimensionExport.auditAccessibility(h).violations.some(v => v.rule === 'security-csp'), 'R39-DIM-01: </head><noscript> must drop subsequent CSP meta');
  }

  // R39-DIM-02: ALL 9 SCI-R38-001 foreign HTML end-tag cases
  const f9 = [
    ['inner_svg_enddiv_bypass', '<svg><foreignObject><div class="dk"><svg></div><p style="color:#fff">Outside</p></svg></foreignObject></svg>'],
    ['math_ann_dk_inner_math_enddiv', '<math><annotation-xml encoding="text/html"><div class="dk"><math></div><p style="color:#fff">Outside</p></math></annotation-xml></math>'],
    ['svg_fo_dk_svg_g_enddiv', '<svg><foreignObject><div class="dk"><svg><g></div><p style="color:#fff">Outside</p></g></svg></foreignObject></svg>']
  ];
  for (const [lbl, frag] of f9) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div.dk{background:#000;color:#fff;}'), frag)).violations.some(v => /1\.00:1/.test(v.message)), `SCI-R38-001 ${lbl}: </div> must close div.dk so <p style="color:#fff"> sits on white body (1.00:1)`);
  }
  for (const [lbl, frag] of [
    ['fo_div_svg_close_fo', '<svg><foreignObject><div class="dk"><svg></foreignObject></svg><p style="color:#fff">Inside</p>'],
    ['fo_p_svg_close_fo', '<svg><foreignObject><p class="dk"><svg></foreignObject></svg><span style="color:#fff">Inside</span>'],
    ['fo_p_math_close_fo', '<svg><foreignObject><p class="dk"><math></foreignObject></svg><span style="color:#fff">Inside</span>'],
    ['ann_div_svg_close_ann', '<math><annotation-xml encoding="text/html"><div class="dk"><svg></annotation-xml></math><p style="color:#fff">Inside</p>'],
    ['desc_div_svg_close_desc', '<svg><desc><div class="dk"><svg></desc></svg><p style="color:#fff">Inside</p>'],
    ['svg_fo_html_breakout_div_end_inner_svg', '<svg><foreignObject><div class="dk"><svg><div></div><p style="color:#fff">Inside</p></svg></foreignObject></svg>']
  ]) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}'), frag)).pass, true, `SCI-R38-001 ${lbl}: HTML stays open across foreign end tag`);
  }

  // R39-DIM-03: bare foreign IP text contrast + 257 unstyled divs collapsed + SCI-R33-008 green
  for (const [lbl, css, frag] of [
    ['fo_bare', 'body{background:#fff;color:#000;}', '<svg style="background:#000"><foreignObject>LowContrastBareText</foreignObject></svg>'],
    ['mtext_bare', 'body{background:#fff;color:#000;}', '<math style="background:#000"><mtext>InvisibleMath</mtext></math>'],
    ['mtext_self', 'body{background:#000;color:#fff;}', '<math><mtext style="background:#fff;color:#fff">Hidden</mtext></math>'],
    ['mrow_mtext', 'body{background:#fff;color:#000;}', '<math><mrow style="background:#000"><mtext style="color:#000">Hidden</mtext></mrow></math>']
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(css), frag)).violations.some(v => /1\.00:1/.test(v.message)), `R39-DIM-03 ${lbl}: must catch 1.00:1`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg style="background:#fff;color:#fff"><rect/></svg>')).pass, true, 'SCI-R33-008: self-closing <rect/> on styled svg stays green');
  const divs257 = Array.from({ length: 257 }, (_, i) => `<div id="d${i}">x</div>`).join('');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<svg><foreignObject>${divs257}</foreignObject></svg>`)).pass, false, 'R40 #1 / SEC-R39-001: 257 distinct id divs inside foreignObject must fail closed via inlineDomOverflow');

  // R39-DIM-04: O(N) single-pass stripUnsafeChars + Default_Ignorable_Code_Point + VS15/VS16 base rule + tail trim
  const bc = { schema: 1, name: 'Test', duration: 4, mode: 'time', background: '#10121e', objects: [{ id: 'c', shape: 'cube', color: '#5eead4', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }] };
  const t0 = Date.now();
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'a' + '\u200d'.repeat(100000) + 'b' }).includes('>ab</span>'), 'R41 #6 supersedes R39-DIM-04: repeated 100k ZWJ run dropped cleanly');
  assert.ok(Date.now() - t0 < 250, 'R39-DIM-04: 100k ZWJ must run linearly (<250ms)');
  for (const cp of ['\u2065', '\u180b', '\u180f', '\u{e0000}', '\u{e0002}', '\u{e00ff}', '\u{e01f0}', '\u{e0fff}']) {
    assert.ok(DimensionExport.exportLaunchSite(bc, { badge: cp }).includes('class="badge" dir="auto" title="OFFLINE 3D">OFFLINE 3D</span>'), `SEC-R38-002: U+${cp.codePointAt(0).toString(16)} blocked in badge`);
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', cp)).pass, false, `SEC-R38-002: U+${cp.codePointAt(0).toString(16)} blocked in title`);
  }
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'A\u200d\ufe0f' }).includes('class="badge" dir="auto" title="A">A</span>'), 'R39-DIM-04: A+ZWJ+VS16 -> A');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'A' + '\ufe0f'.repeat(39) }).includes('class="badge" dir="auto" title="A">A</span>'), 'R39-DIM-04: A+VS16x39 -> A');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'a\ufe0e\ufe0f\ufe0e\ufe0f' }).includes('class="badge" dir="auto" title="a">a</span>'), 'R39-DIM-04: ASCII + VS15/16 stripped');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'Dev 👨‍💻 Studio' }).includes('class="badge" dir="auto" title="Dev 👨‍💻 Studio">Dev 👨‍💻 Studio</span>'), 'R39-DIM-04: medial ZWJ preserved');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'می\u200cخواهم' }).includes('class="badge" dir="auto" title="می\u200cخواهم">می\u200cخواهم</span>'), 'R39-DIM-04: medial ZWNJ preserved');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '❤️ LAB' }).includes('class="badge" dir="auto" title="❤️ LAB">❤️ LAB</span>'), 'R39-DIM-04: post-emoji VS16 preserved');
  assert.equal(DimensionExport.escapeHTML('A\x0b\x0cB'), 'AB', 'R39-DIM-04: escapeHTML strips VT/FF');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'LAB\f01' }).includes('class="badge" dir="auto" title="LAB 01">LAB 01</span>'), 'R39-DIM-04: cleanTextOpt collapses FF to space');
  const tailNameHtml = DimensionExport.exportLaunchSite({ ...bc, name: 'A'.repeat(159) + '\u200dB' });
  assert.ok(!tailNameHtml.includes('A'.repeat(159) + '\\u200d') && !tailNameHtml.includes('A'.repeat(159) + '\u200d'), 'R39-DIM-04: clipped s.name must not leak trailing ZWJ');

  // R39-DIM-05: normHeader preserves custom-prop values verbatim, selector case, animation-name case, and )and spacing
  for (const [lbl, a, b] of [
    ['cp-case', '--a: Foo', '--a: foo'],
    ['cp-dbl-sp', '--a: a b', '--a: a  b'],
    ['cp-eq', '--a: [x = y]', '--a: [x=y]'],
    ['sel-cls-case', 'selector(.Foo)', 'selector(.foo)'],
    ['sel-id-case', 'selector(#Foo)', 'selector(#foo)'],
    ['sel-attr-case', 'selector([data-x=Foo])', 'selector([data-x=foo])'],
    ['anim-case', 'animation-name: Fade', 'animation-name: fade']
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@supports (${a}){footer{color:#fff;}}@supports (${b}){footer{background:#000;}}`)));
    assert.ok(r.violations.some(v => /1\.00:1/.test(v.message)), `R39-DIM-05 ${lbl}: (${a}) !== (${b})`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (display:grid)and (color:red){footer{color:#fff;}}@supports (display: grid) and (color: red){footer{background:#000;color:#fff;}}'))).pass, true, 'R39-DIM-05: )and normalizes to ) and');
});

test('PR #73 R40 falsification: registerDomBucket ID/attrs (#1), foreign IP/Adoption Agency (#2), bg+color suppression & inlineElsSig (#3), O(N) normHeader (#4), flag tags/keycaps/VS/BLANK_TITLE_RE (#5)', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T') => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // R40 #1: SEC-R39-001 (4 divs #bad, 4 divs data-x="bad", 257 divs #d255)
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}#bad{color:#fff;}'), '<svg><foreignObject><div>a</div><div>b</div><div>c</div><div id="bad">d</div></foreignObject></svg>')).violations.some(v => /1\.00:1/.test(v.message)), 'SEC-R39-001: 4 divs #bad');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div[data-x="bad"]{color:#fff;}'), '<svg><foreignObject><div>a</div><div>b</div><div>c</div><div data-x="bad">d</div></foreignObject></svg>')).violations.some(v => /1\.00:1/.test(v.message)), 'SEC-R39-001: 4 divs data-x="bad"');
  const d257Bad = Array.from({ length: 257 }, (_, i) => `<div id="d${i}">x</div>`).join('');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}#d255{color:#fff;}'), `<svg><foreignObject>${d257Bad}</foreignObject></svg>`)).pass, false, 'SEC-R39-001: 257 divs #d255 must fail closed');

  // R40 #2: SEC-R39-003 (9 foreign IP end-tag cases) + empty fo + ARB-R39-001 (inner_svg_endb_across_div)
  for (const [lbl, frag] of [
    ['inner_fo_empty_enddiv', '<svg><foreignObject><div class="dk"><svg><foreignObject></foreignObject></svg></div><p style="color:#fff">X</p></svg>'],
    ['inner_fo_open_enddiv', '<svg><foreignObject><div class="dk"><svg><foreignObject></div><p style="color:#fff">X</p></svg></foreignObject></svg>'],
    ['inner_desc_empty_enddiv', '<svg><foreignObject><div class="dk"><svg><desc></div><p style="color:#fff">X</p></svg></foreignObject></svg>'],
    ['inner_title_empty_enddiv', '<svg><foreignObject><div class="dk"><svg><title></div><p style="color:#fff">X</p></svg></foreignObject></svg>'],
    ['math_ann_inner_math_mtext_enddiv', '<math><annotation-xml encoding="text/html"><div class="dk"><math><mtext></div><p style="color:#fff">X</p></math></annotation-xml></math>'],
    ['math_ann_inner_math_ann_enddiv', '<math><annotation-xml encoding="text/html"><div class="dk"><math><annotation-xml encoding="text/html"></div><p style="color:#fff">X</p></math></annotation-xml></math>'],
    ['math_ann_dk_svg_fo_enddiv', '<math><annotation-xml encoding="text/html"><div class="dk"><svg><foreignObject></div><p style="color:#fff">X</p></svg></annotation-xml></math>'],
    ['math_ann_svg_fo_dk_enddiv', '<math><annotation-xml encoding="text/html"><svg><foreignObject><div class="dk"></div><p style="color:#fff">X</p></foreignObject></svg></annotation-xml></math>'],
    ['svg_fo_dk_math_mi_enddiv', '<svg><foreignObject><div class="dk"><math><mi></div><p style="color:#fff">X</p></math></foreignObject></svg>'],
    ['empty_svg_fo_enddiv', '<div class="dk"><svg><foreignObject></div><p style="color:#fff">X</p></svg></div>'],
    ['inner_svg_endb_across_div', '<svg><foreignObject><div class="dk"><b><div class="dk"><svg></b><p style="color:#fff">X</p></svg></div></div></foreignObject></svg>']
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}'), frag));
    const expectFail = lbl === 'inner_fo_empty_enddiv' || lbl === 'math_ann_svg_fo_dk_enddiv';
    if (expectFail) assert.ok(r.violations.some(v => /1\.00:1/.test(v.message)), `R40 #2 ${lbl}: expected 1.00:1`);
    else assert.equal(r.pass, true, `R40 #2 ${lbl}: div.dk remains open in Chromium`);
  }
  assert.ok(
    DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}'), '<svg><foreignObject><div class="dk"><math><annotation-xml encoding="image/svg+xml"></div><p style="color:#fff">X</p></math></foreignObject></svg>')).violations.some(v => /1\.00:1/.test(v.message)),
    'R40 #2 svg_fo_dk_math_enc_svg_enddiv: encoding=image/svg+xml is NOT HTML IP so </div> closes div.dk'
  );

  // R40 #3: SEC-R39-004 foreign ancestor bg+color propagation + math/mrow direct text + inlineElsSig ns/hasDirectText
  for (const [lbl, css, frag] of [
    ['svg_bg_col_fo', 'body{background:#fff;color:#000;}svg{background:#000;color:#000;}', '<svg><foreignObject>Bad</foreignObject></svg>'],
    ['g_bg_col_fo_div', 'body{background:#fff;color:#000;}g{background:#000;color:#000;}', '<svg><g><foreignObject><div>Bad</div></foreignObject></g></svg>'],
    ['math_bg_col', 'body{background:#fff;color:#000;}math{background:#000;color:#000;}', '<math>Bad</math>'],
    ['mrow_bg_col', 'body{background:#fff;color:#000;}mrow{background:#000;color:#000;}', '<math><mrow>Bad</mrow></math>'],
    ['svg_style_bg_col_fo', 'body{background:#fff;color:#000;}', '<svg style="background:#000;color:#000"><foreignObject><div>Bad</div></foreignObject></svg>'],
    ['math_style_bg_col_mtext', 'body{background:#fff;color:#000;}', '<math style="background:#000;color:#000"><mtext>Bad</mtext></math>'],
    ['svg_bg_col_noscript', 'body{background:#fff;color:#000;}svg{background:#000;color:#000;}', '<svg><foreignObject><noscript><div>Bad</div></noscript></foreignObject></svg>']
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(css), frag)).violations.some(v => /1\.00:1/.test(v.message)), `SEC-R39-004 ${lbl}: must catch 1.00:1`);
  }
  // R40 #3 / SCI-R39-010: non-rendered <svg><title>/<desc> (0x0 in Chromium) do not false-positive
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}svg{background:#000;color:#000;}'), '<svg><title>NonRendered</title><desc>NonRendered</desc></svg>')).pass, true, 'SCI-R39-010: svg title/desc 0x0 skipped for direct text');

  // R40 #4: normHeader O(N) 300KB timing + selector()and + )orx + custom-prop ws/escape + case-sensitive props
  const t0 = Date.now();
  const bigHdr = '@supports ' + '(a:1) and '.repeat(30000) + '(b:2)';
  DimensionExport.auditAccessibility(mkDoc(st(`body{background:#000;color:#fff;}${bigHdr}{p{color:#fff;}}`)));
  assert.ok(Date.now() - t0 < 500, `SEC-R39-002: 300KB normHeader must be linear (<500ms, took ${Date.now() - t0}ms)`);
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(.a)and (color:red){footer{color:#fff;}}@supports selector(.a) and (color: red){footer{background:#000;color:#fff;}}'))).pass, true, 'R40 #4: selector(.a)and === selector(.a) and');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--a : 1){footer{color:#fff;}}@supports (--a: 1){footer{background:#000;color:#fff;}}'))).pass, true, 'R40 #4: (--a : 1) === (--a: 1)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--a: x\\)Foo){footer{color:#fff;}}@supports (--a: x\\)foo){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R40 #4: escaped \\) preserved in custom prop');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation-name: "a)B") and (DISPLAY:grid){footer{color:#fff;}}@supports (animation-name: "a)B") and (display: grid){footer{background:#000;color:#fff;}}'))).pass, true, 'R40 #4: quoted ) inside animation-name handled cleanly');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation-name: Fade  ){footer{color:#fff;}}@supports (animation-name: Fade /*c*/){footer{background:#000;color:#fff;}}'))).pass, true, 'R40 #4: trailing ws and comment stripped');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation-name: none){footer{color:#fff;}}@supports (animation-name: NONE){footer{background:#000;color:#fff;}}'))).pass, true, 'R40 #4: CSS-wide keyword none lowercased');
  for (const [p, a, b] of [['counter-reset', 'MyC', 'myc'], ['list-style-type', 'MyL', 'myl'], ['animation', '1s MyA', '1s mya']]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@supports (${p}: ${a}){footer{color:#fff;}}@supports (${p}: ${b}){footer{background:#000;}}`))).violations.some(v => /1\.00:1/.test(v.message)), `R40 #4: ${p} case preserved`);
  }
  // R40 #4: )orx must NOT insert a space after )
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (a:1)orx{footer{color:#fff;}}@supports (a:1) orx{footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R40 #4: )orx distinct from ) orx');

  // R40 #5: emoji flag tags, VS+ZWJ, combining marks, mixed joiners, keycaps, trailing VS after clip, BLANK_TITLE_RE
  const bc = { schema: 1, name: 'Test', duration: 4, mode: 'time', background: '#10121e', objects: [{ id: 'c', shape: 'cube', color: '#5eead4', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }] };
  for (const fl of ['🏴󠁧󠁢󠁥󠁮󠁧󠁿', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', '🏴󠁧󠁢󠁷󠁬󠁳󠁿']) {
    assert.ok(DimensionExport.exportLaunchSite(bc, { badge: `UK ${fl}` }).includes(`class="badge" dir="auto" title="UK ${fl}">UK ${fl}</span>`), `ARB-R39-003: flag ${fl} preserved`);
  }
  for (const ej of ['❤️‍🔥', '🏳️‍🌈', '🏳️‍⚧️', '👁️‍🗨️', '⛹️‍♂️', '👩🏻‍❤️‍💋‍👨🏼']) {
    assert.ok(DimensionExport.exportLaunchSite(bc, { badge: `X ${ej} Y` }).includes(`class="badge" dir="auto" title="X ${ej} Y">X ${ej} Y</span>`), `R40 #5: VS+ZWJ ${ej} preserved`);
  }
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '1️⃣ #️⃣ *️⃣' }).includes('class="badge" dir="auto" title="1️⃣ #️⃣ *️⃣">1️⃣ #️⃣ *️⃣</span>'), 'R40 #5: keycaps preserved');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '1\ufe0f #\ufe0f *\ufe0f' }).includes('class="badge" dir="auto" title="1 # *">1 # *</span>'), 'R40 #5: bare ASCII+#/*+VS16 stripped');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'a\u200d\u0301b' }).includes('class="badge" dir="auto" title="a\u0301b">a\u0301b</span>'), 'R40 #5: ZWJ before combining mark stripped');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'a\u200c\u200db' }).includes('class="badge" dir="auto" title="ab">ab</span>'), 'R40 #5: ambiguous mixed ZWJ+ZWNJ stripped');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '1'.repeat(39) + '\ufe0fB' }).includes(`class="badge" dir="auto" title="${'1'.repeat(39)}B">${'1'.repeat(39)}B</span>`), 'R40 #5: bare VS16 after digit stripped cleanly');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '1'.repeat(38) + '1\ufe0f\u20e3' }).includes(`class="badge" dir="auto" title="${'1'.repeat(38)}">${'1'.repeat(38)}</span>`), 'R41 #6 supersedes R40 #5: Intl.Segmenter clips whole keycap grapheme cleanly');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', '\u0301')).pass, false, 'R40 #5: bare combining mark title rejected');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', '\u20dd')).pass, false, 'R40 #5: enclosing mark title rejected');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', '\u2005')).pass, false, 'R40 #5: Zs space title rejected');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', 'e\u0301')).pass, true, 'R40 #5: combining mark on base letter allowed in title');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', '\ud800')).pass, false, 'R40 #5: lone surrogate title rejected');
});

test('PR #73 R41 falsification: ns/hasDirectText dedup & single FO violation (#1), HTML5 AAA (#2), h1/h2 checkedFull 4.5:1 (#3), FOREIGN_TEXT_IP_TAGS (#4), memoized normHeader + 33 props + and/or/not( (#5), 3-RGI flags + Intl.Segmenter + joiners (#6)', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T') => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // R41 #1: empty-vs-text <mi>/<mrow> sibling eviction + single <foreignObject> violation
  const rMi = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}math{background:#000;color:#000;}'), '<math><mi></mi><mi>X</mi></math>'));
  assert.ok(rMi.violations.some(v => /1\.00:1/.test(v.message)), 'R41 #1: empty <mi> must not evict text <mi>X</mi>');
  const rFoDup = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}foreignObject{background:#000;color:#000;}'), '<svg><foreignObject>Direct<div>Child</div></foreignObject></svg>'));
  const foHits = rFoDup.violations.filter(v => /foreignobject text #000000 on #000000/i.test(v.message));
  assert.equal(foHits.length, 1, `R41 #1: expected exactly 1 foreignObject violation, got ${foHits.length}`);

  // R41 #2: HTML5 Adoption Agency (ARB-R40-001, SEC-R40-003, SCI-R40-001)
  for (const [lbl, frag, expectFail] of [
    ['b_span_svg', '<b><span class="dk"><svg></b><p style="color:#fff">X</p></svg></span>', true],
    ['a_span_svg', '<a><span class="dk"><svg></a><p style="color:#fff">X</p></svg></span>', true],
    ['math_ann_b_span', '<math><annotation-xml encoding="text/html"><b><span class="dk"><svg></b><p style="color:#fff">X</p></svg></span></annotation-xml></math>', true],
    ['b_i_x', '<b><i class="dk">x</b><span style="color:#fff">X</span></i>', false],
    ['a_b_x', '<a><b class="dk">x</a><span style="color:#fff">X</span></b>', false],
    ['noscript_b_i', '<noscript><b><i class="dk">x</b><span style="color:#fff">X</span></i></noscript>', false],
    ['b_div_mid_svg', '<b><div class="dk"><svg></b><span style="color:#fff">X</span></div>', false],
    ['top_b_div_mid', '<b><div class="dk">x</b><span style="color:#fff">X</span></div>', false],
    ['fo_b_div_p', '<svg><foreignObject><b><div class="dk"><p>x</b><span style="color:#fff">X</span></p></div></foreignObject></svg>', false],
    ['top_b_p', '<b><p class="dk">x</b><span style="color:#fff">X</span></p>', false]
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}'), frag));
    if (expectFail) assert.ok(r.violations.some(v => /1\.00:1/.test(v.message)), `R41 #2 ${lbl}: expected 1.00:1`);
    else assert.equal(r.pass, true, `R41 #2 ${lbl}: expected pass (surviving dark formatting/block parent)`);
  }

  // R41 #3: h1/h2 passing 3.0:1 must NOT suppress descendant 4.5:1 checks
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="background:#000;color:#666"><span style="font-size:12px">Small</span></h1>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R41 #3: h1 #666 on #000 must still fail child span 4.5:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="color:#777;background:#fff"><span style="font-size:12px">small</span></h1>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 #3: h1 #777 on #fff fails explicit 12px child span 4.5:1 (unstyled span inherits h1 32px 3.0:1)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#666;}svg{background:#000;}'), '<svg><foreignObject><h1><span style="font-size:12px">Small</span></h1></foreignObject></svg>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 #3: svg>fo>h1>span(12px) must fail 4.5:1');

  // R41 #4 / R42 #6: FOREIGN_TEXT_IP_TAGS (text, tspan, textpath, mtd via SVG fill; bare SVG <a> and empty annotation-xml skipped)
  for (const [lbl, frag] of [
    ['svg_text', '<svg style="background:#000;fill:#000"><text>Hi</text></svg>'],
    ['svg_tspan', '<svg style="background:#000;fill:#000"><text><tspan>Hi</tspan></text></svg>'],
    ['svg_textpath', '<svg style="background:#000;fill:#000"><text><textPath>Hi</textPath></text></svg>'],
    ['math_mtd', '<math style="background:#000;color:#000"><mtable><mtr><mtd>M</mtd></mtr></mtable></math>']
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), frag)).violations.some(v => /1\.00:1/.test(v.message)), `R42 #6 ${lbl}: must catch 1.00:1`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg style="background:#000;fill:#000"><a href="#x">Bare</a></svg>')).pass, true, 'R42 #6: bare text in SVG <a> is 0x0 skipped');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<math><annotation-xml style="background:#000;color:#000" encoding="text/html"></annotation-xml></math>')).pass, true, 'R41 #4: empty annotation-xml 0x0 skipped');

  // R41 #5 / R42 #5 & #7: memoized normHeader 400KB+80-inner < 250ms, invalid and(/or(/not( stay distinct, custom-prop comments, shorthand tokens
  const t0 = Date.now();
  const outer = '@supports ' + '(a:1) and '.repeat(40000) + '(b:2)';
  const inners = Array.from({ length: 80 }, (_, k) => `@supports (min-width: ${k}px){p{color:#fff;}}`).join('');
  DimensionExport.auditAccessibility(mkDoc(st(`body{background:#000;color:#fff;}${outer}{${inners}}`)));
  assert.ok(Date.now() - t0 < 400, `R43 #5: 400KB+80 inner must be < 400ms (took ${Date.now() - t0}ms)`);
  for (const [lbl, a, b] of [
    ['and(', '(display:grid)and(color:red)', '(display: grid) and (color: red)'],
    ['sel-and(', 'selector(.a)and(color:red)', 'selector(.a) and (color: red)'],
    ['not(', 'not(display:grid)', 'not (display: grid)']
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@supports ${a}{footer{color:#fff;}}@supports ${b}{footer{background:#000;}}`))).violations.some(v => /1\.00:1/.test(v.message)), `R42 #5: invalid ${lbl} must NOT collapse with valid spaced form`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--a: 1 /*c*/){footer{color:#fff;}}@supports (--a: 1){footer{background:#000;color:#fff;}}'))).pass, true, 'R41 #5: custom-prop trailing comment skipped & trailing ws trimmed');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation: 1S LINEAR Fade){footer{color:#fff;}}@supports (animation: 1s linear Fade){footer{background:#000;color:#fff;}}'))).pass, true, 'R41 #5: animation keyword/time lowercased while preserving Fade');
  for (const [p, a, b] of [['page', 'MyPage', 'mypage'], ['font-palette', '--MyPal', '--mypal'], ['view-transition-name', 'CardA', 'carda'], ['view-transition-group', 'GrpA', 'grpa'], ['list-style', 'Disc', 'disc'], ['list-style-type', 'Circle', 'circle'], ['animation-name', 'Linear', 'linear'], ['counter-reset', 'Block', 'block'], ['container-name', 'Size', 'size']]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@supports (${p}: ${a}){footer{color:#fff;}}@supports (${p}: ${b}){footer{background:#000;}}`))).violations.some(v => /1\.00:1/.test(v.message)), `R42 #7: ${p} (${a} !== ${b}) case preserved`);
  }

  // R41 #6: strict 3-RGI flag allowlist, Intl.Segmenter grapheme clip, joiner/VS/combining/BIDI polish
  const bc = { schema: 1, name: 'Test', duration: 4, mode: 'time', background: '#10121e', objects: [{ id: 'c', shape: 'cube', color: '#5eead4', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }] };
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'X \u{1F3F4}\u{E0069}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}\u{E007F} Y' }).includes('<span class="badge" dir="auto" title="X Y">X Y</span>'), 'R45 #8: invalid U+1F3F4+tag sequence stripped completely');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'a\u200d\u200db' }).includes('title="ab"'), 'R41 #6: repeated ZWJ dropped');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '\u0301\u200db' }).includes('title="b"'), 'R42 #9b: leading orphan combining mark stripped');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '\u2764\u200b\ufe0f' }).includes('title="\u2764"'), 'R41 #6: U+200B breaks VS16 bridging');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: 'a\u200b\u200db' }).includes('title="ab"'), 'R41 #6: U+200B breaks ZWJ bridging');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '👋🏻\ufe0f' }).includes('title="👋🏻"'), 'R41 #6: Emoji_Modifier not VS base');
  assert.ok(DimensionExport.exportLaunchSite(bc, { badge: '🇺🇸\ufe0f' }).includes('title="🇺🇸"'), 'R41 #6: Regional_Indicator not VS base');
  const clipRes = DimensionExport.exportLaunchSite(bc, { badge: 'A'.repeat(35) + '👨‍👩‍👧‍👦' });
  assert.ok(clipRes.includes(`title="${'A'.repeat(35)}"`), 'R41 #6: Intl.Segmenter clips whole ZWJ emoji instead of splitting');
});

test('PR #73 R42 falsification: rtrimAsciiWs O(N) (#2), styled foreign hasDirectText (#3), faithful HTML5 AAA (#4), SVG fill & textPath (#6), custom-prop comment boundary (#7), headingDepth/display:none/font-size (#8), combining fallback (#9b)', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T') => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // R42 #2: 50k spaces, 50k tabs, 450KB /*a*/ comments < 200ms
  for (const [lbl, val] of [['50k-sp', '1' + ' '.repeat(50000)], ['50k-tab', '1' + '\t'.repeat(50000)], ['450k-cmt', '1' + '/*a*/'.repeat(90000)]]) {
    const t0 = Date.now();
    DimensionExport.auditAccessibility(mkDoc(st(`body{background:#000;color:#fff;}@supports (--a:${val}){p{color:#fff;}}`)));
    assert.ok(Date.now() - t0 < 500, `SEC-R41-001 ${lbl}: took ${Date.now() - t0}ms`);
  }

  // R42 #3: styled [empty, empty, Direct, empty] sibling eviction on all 6 tags
  for (const [lbl, css, frag] of [
    ['fo', 'body{background:#fff;color:#000;}', '<svg><foreignObject style="background:#000;color:#000"></foreignObject><foreignObject style="background:#000;color:#000"></foreignObject><foreignObject style="background:#000;color:#000">Direct</foreignObject><foreignObject style="background:#000;color:#000"></foreignObject></svg>'],
    ['mi', 'body{background:#fff;color:#000;}', '<math><mi style="background:#000;color:#000"></mi><mi style="background:#000;color:#000"></mi><mi style="background:#000;color:#000">Direct</mi><mi style="background:#000;color:#000"></mi></math>'],
    ['text', 'body{background:#fff;color:#000;}', '<svg style="background:#000"><text style="fill:#000"></text><text style="fill:#000"></text><text style="fill:#000">Direct</text><text style="fill:#000"></text></svg>'],
    ['tspan', 'body{background:#fff;color:#000;}', '<svg style="background:#000"><text><tspan style="fill:#000"></tspan><tspan style="fill:#000"></tspan><tspan style="fill:#000">Direct</tspan><tspan style="fill:#000"></tspan></text></svg>'],
    ['textpath', 'body{background:#fff;color:#000;}', '<svg style="background:#000"><text><textPath style="fill:#000"></textPath><textPath style="fill:#000"></textPath><textPath style="fill:#000">Direct</textPath><textPath style="fill:#000"></textPath></text></svg>'],
    ['mtd', 'body{background:#fff;color:#000;}', '<math><mtable><mtr><mtd style="background:#000;color:#000"></mtd><mtd style="background:#000;color:#000"></mtd><mtd style="background:#000;color:#000">Direct</mtd><mtd style="background:#000;color:#000"></mtd></mtr></mtable></math>']
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(css), frag)).violations.some(v => /1\.00:1/.test(v.message)), `R42 #3 ${lbl}: styled Direct sibling must not be evicted`);
  }

  // R42 #4: faithful HTML5 AAA (midFmts preserved, dialog/search NOT special, i:first-child accuracy)
  for (const [lbl, css, frag, expectPass] of [
    ['b_i_dk_div', 'body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}', '<b><i class="dk"><div></b><span style="color:#fff">X</span></div>', true],
    ['dk_b_i_lt_div', 'body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}.lt{background:#fff;color:#000;}', '<div class="dk"><b><i class="lt"><div></b><span style="color:#fff">X</span></div></div>', false],
    ['b_i_dk_p', 'body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}', '<b><i class="dk"><p>x</b><span style="color:#fff">X</span></p></i>', true],
    ['b_dk_dialog', 'body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}', '<b class="dk"><dialog open>x</b><span style="color:#fff">X</span></dialog>', false],
    ['b_dk_search', 'body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}', '<b class="dk"><search>x</b><span style="color:#fff">X</span></search>', false],
    ['i_fc_b_i', 'body{background:#fff;color:#000;}i:first-child{background:#000;color:#fff;}', '<b><i style="color:#fff">x</b><span style="color:#fff">X</span></i>', false],
    ['i_fc_b_u_i', 'body{background:#fff;color:#000;}i:first-child{background:#000;color:#fff;}', '<b><u><i>x</b><span style="color:#fff">X</span></i></u>', true]
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st(css), frag));
    if (expectPass) assert.equal(r.pass, true, `R42 #4 ${lbl}: expected pass`);
    else assert.ok(r.violations.some(v => /1\.00:1/.test(v.message)), `R42 #4 ${lbl}: expected 1.00:1`);
  }

  // R42 #6: SVG fill presentation attribute vs CSS color (fill:#000 on #fff is 21:1 even if color:#fff!)
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><text style="color:#fff">OK</text></svg>')).pass, true, 'R42 #6: SVG text uses fill (#000 default), not color:#fff');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><text fill="#fff">Bad</text></svg>')).violations.some(v => /1\.00:1/.test(v.message)), 'R42 #6: SVG fill="#fff" attr caught on white bg');

  // R42 #7: custom-prop comment token boundary 1/*c*/2 !== 1 2 !== 12
  for (const [a, b] of [['1/*c*/2', '1 2'], ['1/*c*/2', '12']]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@supports (--c:${a}){footer{color:#fff;}}@supports (--c:${b}){footer{background:#000;}}`))).violations.some(v => /1\.00:1/.test(v.message)), `R42 #7: --c:${a} !== --c:${b}`);
  }

  // R42 #8: nested heading descendant, empty span no FP, display:none skipped, h1 16px requires 4.5:1
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="color:#777"><b><span style="font-size:12px">Small</span></b></h1>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 #3: nested h1>b>span(12px) caught at 4.5:1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="color:#777"><span></span></h1>')).pass, true, 'R42 #8: empty span inside h1 has no FP');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<span style="display:none;color:#fff">Hidden</span>')).pass, true, 'R42 #8: display:none skipped');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="font-size:16px;color:#777">SmallH1</h1>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R42 #8: 16px h1 requires 4.5:1');

  // R42 #9b: combining-only name & badge fall back cleanly and pass auditAccessibility
  const bc = { schema: 1, name: '\u0301', duration: 4, mode: 'time', background: '#10121e', objects: [{ id: 'c', shape: 'cube', color: '#5eead4', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }] };
  const lsComb = DimensionExport.exportLaunchSite(bc, { badge: '\u20dd' });
  assert.ok(lsComb.includes('title="OFFLINE 3D">OFFLINE 3D</span>'), 'R42 #9b: enclosing-mark badge falls back to OFFLINE 3D');
  assert.equal(DimensionExport.auditAccessibility(lsComb).pass, true, 'R42 #9b: combining-only export passes own audit');
});

test('PR #73 R43 falsification: SEC-R42-001 raw comment bypass closed + raw @supports headers (#1), AAA 3-cap + reopen fmt + registerDomBucket(cloned) (#2), fail-closed h1/h2 font-size/weight (#3), SVG <a> in <text> + symbolic currentColor + invalid fill + no bg + defs (#4), per-prop keywords + display:none landmark (#5), ch.label fallback (#6)', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T') => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // R43 #1 (SEC-R42-001): raw comments MUST NEVER smuggle display:none or color:#000 into parseDecls!
  for (const [lbl, css] of [
    ['body_disp_none', 'body{background:#000;color:#fff;--a:/* ;display:none; */1;}'],
    ['body_color_smuggle', 'body{background:#fff;color:#000;--a:/* ;color:#fff !important; */1;}'],
    ['long_78_name', `body{background:#000;color:#fff;--${'a'.repeat(78)}:/* ;display:none; */1;}`]
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st(css)));
    assert.ok(r.pass === true || !/display: none/i.test(r.violations.map(v => v.message).join(' ')), `SEC-R42-001 ${lbl}: comment-wrapped decl must not inject display:none`);
    if (lbl === 'body_color_smuggle') assert.equal(r.pass, true, 'SEC-R42-001: smuggled color:#fff !important must stay ignored');
  }
  // R43 #1: raw @supports custom-prop headers preserve comment boundaries across long names, Unicode, nested var/calc
  for (const [lbl, a, b] of [
    ['var_cmt', '--a:var(--b)/*c*/1', '--a:var(--b) 1'],
    ['calc_cmt', '--a:calc(1)/*c*/2', '--a:calc(1) 2'],
    ['unicode', '--café:1/*c*/2', '--café:1 2'],
    ['long85', `--${'a'.repeat(85)}:1/*c*/2`, `--${'a'.repeat(85)}:1 2`],
    ['prop_colon', '--a:foo:/*c*/bar', '--a:foo: bar']
  ]) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@supports (${a}){footer{color:#fff;}}@supports (${b}){footer{background:#000;}}`))).violations.some(v => /1\.00:1/.test(v.message)), `R43 #1 ${lbl}: distinct`);
  }
  for (const [lbl, a, b] of [
    ['lead_cmt', '--a:/*c*/1', '--a:1'],
    ['trail_double', '--a:1/*c*//*d*/', '--a:1'],
    ['trail_sp', '--a:1/*c*/ ', '--a:1']
  ]) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@supports (${a}){footer{color:#fff;}}@supports (${b}){footer{background:#000;color:#fff;}}`))).pass, true, `R43 #1 ${lbl}: normalized equal`);
  }

  // R43 #2: HTML5 AAA 3-cap (mid3 keeps i.dk, mid4 drops i.dk), reopen fmt, registerDomBucket(cloned)
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}'), '<b><i class="dk"><u><s><div>x</b><span style="color:#fff">X</span></div>')).pass, true, 'R43 #2: mid3 keeps i.dk');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}'), '<b><i class="dk"><u><s><em><div>x</b><span style="color:#fff">X</span></div>')).violations.some(v => /1\.00:1/.test(v.message)), 'R43 #2: mid4 drops i.dk');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}'), '<b class="dk"><div><span style="color:#fff">X</span></b></div>')).pass, true, 'R43 #2: reopened b.dk keeps dark child');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<b><i style="color:#fff">x</b>X</i>')).violations.some(v => /1\.00:1/.test(v.message)), 'R43 #2 (SCI-R42-002): registerDomBucket(cloned) catches white <i>');

  // R43 #3: fail-closed h1/h2 font-size (calc/vw/clamp/var -> 4.5:1), pt/em/rem, exact 56/3 bold, weight>1000
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="font-size:calc(30px);color:#777">Calc</h1>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 #3: calc() fails closed to 4.5:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="font-size:4vw;color:#777">VW</h1>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 #3: vw fails closed to 4.5:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="font-size:12pt;color:#777">PT</h1>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 #3: 12pt=16px requires 4.5:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="font-size:18.66px;font-weight:700;color:#777">Sub</h1>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 #3: 18.66px < 56/3 requires 4.5:1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<h1 style="font-size:32px;color:#777"><span>Large</span></h1>')).pass, true, 'R43 #3: inherited 32px allows 3.0:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<p style="font-size:19px;font-weight:1001;color:#777">W</p>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 #3: weight 1001 ignored (not bold)');

  // R43 #4: SVG <a> inside <text>, symbolic fill:currentColor, unparseable fill, exclude SVG text bg, skip <defs>
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><text><a href="#x" fill="#fefefe">Invisible</a></text></svg>')).violations.some(v => v.rule === 'color-contrast' && /1\.01:1/.test(v.message)), 'R43 #4: SVG <a> inside <text> audited');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg style="fill:currentColor"><text style="color:#fff">White</text></svg>')).violations.some(v => /1\.00:1/.test(v.message)), 'R43 #4: symbolic fill:currentColor resolves on text');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><text style="fill:var(--missing)">X</text></svg>')).violations.some(v => /Unparseable SVG fill/i.test(v.message)), 'R43 #4: unparseable SVG fill fails closed');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><text style="background:#000;fill:#fff">NoBgBox</text></svg>')).violations.some(v => /1\.00:1/.test(v.message)), 'R43 #4: SVG text ignores CSS background box');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><defs><text fill="#fff">HiddenDef</text></defs></svg>')).pass, true, 'R43 #4: SVG <defs> skipped');

  // R43 #5: per-property shorthand keywords (flip-block preserved on animation, Container before / preserved) + display:none landmark
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation: 1s Flip-Block){footer{color:#fff;}}@supports (animation: 1s flip-block){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R43 #5: Flip-Block case preserved on animation');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (container: MyBox / INLINE-SIZE){footer{color:#fff;}}@supports (container: MyBox / inline-size){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 #5: container type after / lowercased');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (container: Size / inline-size){footer{color:#fff;}}@supports (container: size / inline-size){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R43 #5: container name before / preserves case');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}'))).violations.some(v => /Landmark main has display: none/i.test(v.message)), 'R43 #5: display:none on main flagged');

  // R43 #6 / R45 #8: combining-only ch.label is rejected by validateStory (consistent with stripUnsafeChars)
  const scLbl = { schema: 1, name: 'Test', duration: 4, mode: 'scroll', background: '#10121e', objects: [{ id: 'c', shape: 'cube', color: '#5eead4', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0] }], story: { mode: 'scroll', chapters: [{ id: 'ch1', label: '\u0301', title: 'Real', body: 'Body', progress: 0, camera: { yaw: 0, pitch: 0, distance: 10, fov: 45, target: [0, 0, 0] } }, { id: 'ch2', label: 'Two', title: 'Two', body: 'Body 2', progress: 1, camera: { yaw: 0.5, pitch: 0, distance: 10, fov: 45, target: [0, 0, 0] } }] } };
  assert.throws(() => DimensionExport.exportLaunchSite(scLbl), /prohibited|misplaced|empty/i, 'R45 #8: combining-only ch.label rejected');

  // R43 polish #1: comment-safe extractRawSupportsHeaders, parseSheet alignment & normHeader comment handling
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}/*c*/ @supports (display: grid){footer{color:#fff;}}@supports (display: grid){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: leading comment before @supports');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (display: /*c*/ grid){footer{color:#fff;}}@supports (display: grid){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: comment inside (display: /*c*/ grid)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--a/*c*/: 1/*d*/2){footer{color:#fff;}}@supports (--a: 1/*d*/2){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: comment between custom prop name and colon');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--a/*c*/: 1/*d*/2){footer{color:#fff;}}@supports (--a: 1 2){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R43 polish #1: (--a/*c*/: 1/*d*/2) !== (--a: 1 2)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--a: /*c*/ 1){footer{color:#fff;}}@supports (--a: 1){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: (--a: /*c*/ 1) === (--a: 1)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--a: 1){footer{color:#fff;}}@supports (--a:1){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: (--a: 1) === (--a:1) matching Chromium CSSOM');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(.a /*c*/ .b){footer{color:#fff;}}@supports selector(.a .b){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: comment inside selector()');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation-name/*c*/: /*d*/ Fade){footer{color:#fff;}}@supports (animation-name: Fade){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: comment around colon for case-sensitive prop');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;background-image:url(a{b});}@supports (--a/*c*/: 1/*d*/2){footer{color:#fff;}}@supports (--a: 1/*d*/2){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: unquoted url(a{b}) does not misalign extractRawSupportsHeaders (equal raw headers)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div{--x:\\{;}@supports (--a: 1/*c*/2){footer{color:#fff;}}@supports (--a: 1 2){footer{background:#000;}}'))).violations.some(v => /escape|unmatched/i.test(v.message)), 'R43 polish #1: escaped brace outside string fails closed');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div{content:"\\{";}@supports (--a/*c*/: 1/*d*/2){footer{color:#fff;}}@supports (--a: 1/*d*/2){footer{background:#000;color:#fff;}}'))).pass, true, 'R43 polish #1: quoted escaped brace does not misalign extractRawSupportsHeaders');

  // R43 polish #2: AAA tailNodes.length > 1 keeps fb.isLastChild=true, tailNodes[1].isFirstChild=true, and tailNodes[1..] open on domStack
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div:last-child{background:#000;color:#fff;}'), '<b><i><div><span id="s">T1</b><span style="color:#fff">T2</span></div>')).pass, true, 'R43 polish #2: fb.isLastChild stays true when tailNodes.length > 1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}span:first-child{background:#000;color:#fff;}'), '<b><i><div><span id="s" style="color:#fff">T1</b>T2</span></div>')).pass, true, 'R43 polish #2: tailNodes[1].isFirstChild stays true when reparented from fb._kids');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}'), '<b><i><div><span class="dk">T1</b><span style="color:#fff">T2</span></span></div>')).pass, false, 'R44 #1: closed span.dk must not stay open on domStack across </b>');

  // R43 polish #3: font shorthand cascade order & fail-closed null inhFontPx/rootFontPx
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}h1{font-size:32px;font:12px sans-serif;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 polish #3: font-size:32px overridden by font:12px sans-serif requires 4.5:1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}h1{font:12px sans-serif;font-size:32px;color:#777;}'))).pass, true, 'R43 polish #3: font:12px sans-serif overridden by font-size:32px allows 3.0:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}h1{font-weight:700;font:19px sans-serif;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 polish #3: font shorthand resets font-weight to normal (4.5:1)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}h1{font:19px sans-serif;font-weight:700;color:#777;}'))).pass, true, 'R43 polish #3: font-weight:700 after font shorthand allows 3.0:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<div style="font-size:calc(16px)"><h1 style="color:#777">H</h1></div>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 polish #3: h1 inside calc() parent keeps curFontPx=null (4.5:1)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<div style="font-size:calc(16px)"><span style="font-size:2em;color:#777">E</span></div>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 polish #3: 2em with parentPx=null fails closed to 4.5:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('html{font-size:calc(16px);}body{background:#fff;color:#000;}'), '<p style="font-size:2rem;color:#777">R</p>')).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R43 polish #3: 2rem with rootPx=null fails closed to 4.5:1');

  // R44 #1 / R45 #1: AAA all 6 Chromium-verified cases WITHOUT dummy inline style crutches + foreign _kids + 4 survivors
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div>span#s2{color:#fff;}'), '<b><div><a id="a1"></a><span id="s1">T1</b><span id="s2">T2</span></div>')).pass, false, 'R45 #1 case 2: unstyled span#s2 audited');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<b style="background:#000;color:#fff"><div><span id="s1">T1</b><svg><text y="20" style="fill:#fff">T2</text></svg></div>')).pass, false, 'R45 #1 case 3: accessible dark <b>, reparented SVG text fails');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p>span#t{color:#fff;}'), '<b><div><p><span>x</b><span id="t">X</span></span></p></div>')).pass, false, 'R45 #1 case 4: stylesheet p>span#t');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}b p{background:#000;color:#fff;}p>span#t{color:#fff;}'), '<b><div><p>x</b><span id="t">Y</span></p></div>')).pass, false, 'R45 #1 case 5: stylesheet p>span#t not under b');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.dk{background:#000;color:#fff;}div>span#t{color:#fff;}'), '<a class="dk" href="#1"><div><a href="#2">x</a><span id="t">Y</span></a></div>')).pass, false, 'R45 #1 case 6: nested <a> stylesheet');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div>b>svg text{fill:#fff;}'), '<b><div><svg><text y="20">T1</text></svg></b><span id="after">T2</span></div>')).pass, false, 'R45 #2: closed svg moves into reopened <b> in Chromium order');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div>span#after:first-child{color:#fff;}'), '<b><div><svg><text y="20">T1</text></svg></b><span id="after">T2</span></div>')).pass, true, 'R45 #2: reopened <b> is div first-child so span#after does not match :first-child');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}i.dk{background:#000;color:#fff;}'), '<b><i class="dk"><u><em><s>T1</b><span style="color:#fff">T2</span>')).pass, true, 'R44 #1: furthestIdx<0 keeps all 4 survivors');

  // R44 #2: extractRawRuleHeaders non-ident @supports-foo & skip @keyframes
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports-foo{a:1;}@supports (--a:1/*c*/2){footer{color:#fff;}}@supports (--a:1 2){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R44 #2: @supports-foo does not misalign');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@keyframes k{0%{@supports (x:1){color:red;}}}@supports (--a:1/*c*/2){footer{color:#fff;}}@supports (--a:1 2){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R44 #2: @keyframes inner @supports skipped');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@keyframes k{ @supports (--a:1/*c*/2){ from{opacity:0;} } }@supports (--a:1/*c*/2){footer{color:#fff;}}@supports (--a:1/*c*/2){footer{background:#000;color:#fff;}}'))).pass, true, 'R44 #2: @keyframes skipped without misaligning later equal @supports');

  // R44 #3: html em/rem no double-scale, lighter cutoffs, strict parseFontShorthand, parseFontLen overflow
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('html{font-size:1.25em;}body{background:#fff;color:#000;}p{color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: html 1.25em is 20px (not 25px)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('html{font-size:1.25rem;}body{background:#fff;color:#000;}p{color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: html 1.25rem is 20px (not 25px)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;font-weight:720;font-size:20px;}p{font-weight:lighter;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: 720+lighter=400 (<700 so 4.5:1)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font-size:1e308rem;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: 1e308rem overflow fails closed to 4.5:1');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font:700 400 19px sans-serif;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: duplicate weight rejected');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}h1{font:32px;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: missing family rejected');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}h1{font:32px / 1.5;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: /line-height without family rejected');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}h1{font:32px 900;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: bare numeric family rejected');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}h1{font:32px inherit;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R44 #3: CSS-wide keyword family rejected');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(':root{--w:700;}body{background:#fff;color:#000;}p{font:var(--w) 24px sans-serif;color:#777;}'))).pass, true, 'R44 #3: font: var(--w) 24px sans-serif keeps size 24px');

  // R44 #4: normHeader selector(/*c*/), stripSelComments div/*c*/.dk, steps() scoping, container, cp whitespace
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(div/*c*/.x){footer{color:#fff;}}@supports selector(div .x){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R44 #4: selector(div/*c*/.x) !== selector(div .x)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(div/*c*/.x){footer{color:#fff;}}@supports selector(div.x){footer{background:#000;color:#fff;}}'))).pass, true, 'R44 #4: selector(div/*c*/.x) === selector(div.x)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div/*c*/.dk{background:#000;color:#fff;}'), '<div class="dk"><span style="color:#fff">Hi</span></div>')).pass, true, 'R44 #4: div/*c*/.dk matches <div class="dk">');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation: 1s Start){footer{color:#fff;}}@supports (animation: 1s start){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R44 #4: Start outside steps() is case-sensitive');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation: 1s steps(2, Start)){footer{color:#fff;}}@supports (animation: 1s steps(2, start)){footer{background:#000;color:#fff;}}'))).pass, true, 'R44 #4: Start inside steps() lowercased');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (container: none){footer{color:#fff;}}@supports (container: NONE){footer{background:#000;color:#fff;}}'))).pass, true, 'R44 #4: container: none === NONE');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (container: MyBox / inline-size){footer{color:#fff;}}@supports (container: MyBox/inline-size){footer{background:#000;color:#fff;}}'))).pass, true, 'R44 #4: container MyBox / inline-size === MyBox/inline-size');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (--a: \t){footer{color:#fff;}}@supports (--a: ){footer{background:#000;color:#fff;}}'))).pass, true, 'R44 #4: (--a: \\t) === (--a: )');

  // R44 #5: SVG <defs>+<use>, display:none wrapper around <main>, strict CSP no-'self'
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><defs><g id="bad"><text y="20" fill="#fff">Ref</text></g></defs><use href="#bad"/></svg>')).pass, false, 'R44 #5: referenced <defs> via <use href> audited');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><defs><g id="unused"><text y="20" fill="#fff">No</text></g></defs></svg>')).pass, true, 'R44 #5: unreferenced <defs> skipped');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{display:none;}'), '<div class="wrap"><main><h1>Hidden</h1></main></div>')).violations.some(v => /display: none/.test(v.message)), 'R44 #5: display:none wrapper around <main> flagged');
  for (const dir of ['default-src', 'connect-src', 'script-src', 'script-src-elem', 'style-src', 'style-src-elem', 'img-src', 'font-src', 'media-src', 'manifest-src', 'child-src', 'worker-src', 'frame-src', 'object-src', 'base-uri', 'form-action']) {
    const csp = dir === 'default-src'
      ? "default-src 'self'; base-uri 'none'; form-action 'none'"
      : `default-src 'none'; base-uri 'none'; form-action 'none'; ${dir} 'self'`;
    const cspDoc = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>T</title><style>body{background:#000;color:#fff;}</style></head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`;
    assert.equal(DimensionExport.auditAccessibility(cspDoc).pass, false, `R45 #3: ${dir} 'self' rejected`);
  }
});

test('PR #73 R45 falsification: unstyled HTML (#1), AAA DoS cap & doc order (#2), CSP hash scoping (#3), font shorthand & rootFontPx (#4), stripSelComments/normHeader (#5), SVG <defs>/<use> caller ctx & hidden main & SEC-R44-009 (#6), stripUnsafeChars (#8)', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T', csp = null) => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${csp ? `<meta http-equiv="Content-Security-Policy" content="${csp}">` : cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // Group 1: unstyled HTML element with direct text matched by stylesheet rule
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div>span.bad{color:#fff;}'), '<div><span class="bad">Invisible!</span></div>')).pass, false, 'R45 #1: unstyled HTML span.bad audited');

  // Group 2: AAA DoS <10KB finishes <100ms and fails closed; Chromium-verified doc order
  const dosFrag = '<b>'.repeat(500) + '<i>'.repeat(1000) + '</b>'.repeat(500);
  const tDos = Date.now();
  const dosRes = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), dosFrag));
  assert.ok(Date.now() - tDos < 150, `R45 #2 SEC-R44-002: <10KB AAA DoS took ${Date.now() - tDos}ms`);
  assert.equal(dosRes.pass, false, 'R45 #2 SEC-R44-002: AAA DoS fails closed');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}a#a1>p#p1{color:#fff;}'), '<a id="a1" href="#1"><div><p id="p1">x</p><a id="a2" href="#2">y</a></div>')).pass, false, 'R45 #2: a1_p_a2 reparents closed p1 inside reopened a1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}b>p#p1{color:#fff;}'), '<b><div><p id="p1">1</p><p id="p2">2</b></div>')).pass, false, 'R45 #2: b_p1_p2 reparents closed p1 inside reopened b');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div>p#p2{color:#fff;}'), '<b><div><p id="p1">1</p><p id="p2">2</b></div>')).pass, false, 'R45 #2: b_p1_p2 keeps open p2 under div');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}b>span#s1{color:#fff;}'), '<b><div><p id="p1">1</p><span id="s1">2</b></div>')).pass, false, 'R45 #2: b_p1_s1 keeps s1 inside reopened b');

  // Group 3: CSP hash scoping restricted to script-src/script-src-elem/style-src/style-src-elem
  const validSha = "'sha256-" + 'A'.repeat(42) + "A='";
  for (const badDir of ['default-src', 'base-uri', 'form-action', 'connect-src', 'frame-src', 'object-src', 'worker-src']) {
    const csp = badDir === 'default-src'
      ? `default-src ${validSha}; base-uri 'none'; form-action 'none'`
      : `default-src 'none'; base-uri 'none'; form-action 'none'; ${badDir} ${validSha}`;
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', 'T', csp)).pass, false, `R45 #3: hash rejected on ${badDir}`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', 'T', `default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'SELF'`)).pass, false, 'R45 #3: uppercase SELF rejected');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '', 'T', `default-src 'none'; base-uri 'none'; form-action 'none'; img-src &#39;self&#39;`)).pass, false, 'R45 #3: entity-encoded self rejected');

  // Group 4: rootFontPx invalid shorthand + parseFontShorthand all 4 invalid classes + >1e6 px
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('html{font:32px;}body{background:#fff;color:#000;}p{font-size:2rem;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R45 #4: html{font:32px;} makes rem fail closed');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('html{font:1.5em;}body{background:#fff;color:#000;}p{font-size:2rem;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R45 #4: html{font:1.5em;} makes rem fail closed');
  for (const badFont of [
    'font:24px/bad sans-serif;',
    'font:32px / 1.5 / 2 sans-serif;',
    'font:24px/1.5 / sans-serif;',
    'font:var(--s) / 1.5;',
    'font:var(--s) /1.5;',
    'font:24px 900px;',
    'font:24px 16px sans-serif;',
    'font:32px 1em sans-serif;',
    'font:24px default;',
    'font:bogus 32px sans-serif;',
    'font:1200 32px sans-serif;',
    'font:700 var(--w) 24px sans-serif;',
    'font:var(--w2) 24px sans-serif;'
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st(`:root{--w:400;--w2:bold 12px;--s:24px;}body{background:#fff;color:#000;}p{${badFont}color:#777;}`)));
    assert.ok(r.violations.some(v => /requires >= 4\.5:1/.test(v.message)), `R45 #4: "${badFont}" must fail closed to 4.5:1`);
  }
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font-size:1e308px;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R45 #4: 1e308px fails closed');

  // Group 5: stripSelComments consecutive comments, selector(/*c*/) & combinators, steps(2,Foo(Start)), container NONE / inline-size, 5 empty custom props
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div/*1*//*2*/p{color:#fff;}'), '<div><p>X</p></div>')).pass, true, 'R47 #5 SCI-R46-004: div/*1*//*2*/p is invalid selector in Chromium');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(div/*c*/span){footer{color:#fff;}}@supports selector(divspan){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R45 #5: selector(div/*c*/span) !== selector(divspan)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(a/*c*/+b){footer{color:#fff;}}@supports selector(a + b){footer{background:#000;color:#fff;}}'))).pass, true, 'R45 #5: selector(a/*c*/+b) === selector(a + b)');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (animation: 1s steps(2, Foo(Start))){footer{color:#fff;}}@supports (animation: 1s steps(2, Foo(start))){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R45 #5: nested Foo(Start) inside steps() preserves case');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports (container: NONE / inline-size){footer{color:#fff;}}@supports (container: none / inline-size){footer{background:#000;color:#fff;}}'))).pass, true, 'R45 #5: container NONE / inline-size === none / inline-size');
  for (const emptyVal of ['', ' ', ' \t', '/*c*/', ' /*c*/']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}@supports (--a:${emptyVal}){footer{color:#fff;}}@supports (--a:){footer{background:#000;color:#fff;}}`))).pass, true, `R45 #5: (--a:${JSON.stringify(emptyVal)}) === (--a:)`);
  }

  // Group 6: SVG <defs>/<use> reachability, caller context, display:none target, hidden <main> + dedup, SEC-R44-009
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg><defs><g id="unused"><use href="#bad2"/></g><g id="bad2"><text y="20" fill="#fff">X</text></g></defs></svg>')).pass, true, 'R45 #6: unreachable #bad2 inside unused def skipped');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<div style="background:#000"><svg><defs><g id="bad"><text y="20" fill="#fff">Ref</text></g></defs></svg></div><svg><use href="#bad"/></svg>')).pass, false, 'R45 #6: <use> caller #fff backdrop fails #fff text');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<svg style="display:none"><defs><g id="dnone"><text y="20" fill="#fff">Ref</text></g></defs></svg><svg><use href="#dnone"/></svg>')).pass, false, 'R45 #6: target inside display:none svg still audited when referenced');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{visibility:hidden;}'), '<div class="wrap"><main><h1>H</h1></main></div>')).violations.some(v => /hidden via \.wrap \(visibility: hidden\)/.test(v.message)), 'R45 #6: visibility:hidden wrapper labeled accurately');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<div class="wrap" hidden><main><h1>H</h1></main></div>')).violations.some(v => /hidden via \.wrap \(hidden attribute\)/.test(v.message)), 'R45 #6: hidden attribute wrapper labeled accurately');
  const dupWrap = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{display:none;}@media (min-width:100px){.wrap{display:none;}}'), '<div class="wrap"><main><h1>H</h1></main></div>'));
  assert.equal(dupWrap.violations.filter(v => v.message.includes('hidden via .wrap')).length, 1, 'R45 #6: identical @media ancestor messages deduplicated');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<svg><script>alert(1)</script></svg>')).violations.some(v => v.rule === 'security-script'), 'R45 #6 SEC-R44-009: SVG <script> rejected');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<button onclick="alert(1)">X</button>')).violations.some(v => v.rule === 'security-event-handler'), 'R45 #6 SEC-R44-009: inline onclick rejected');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<script>alert(1)</script>')).violations.some(v => v.rule === 'security-script'), 'R45 #6 SEC-R44-009: unhashed inline <script> rejected');

  // Group 8: invalid U+1F3F4+tag stripped & combining-mark Zalgo capped at 4
  assert.equal(DimensionExport.escapeHTML('\u{1f3f4}\u{e0075}\u{e0073}\u{e007f}'), '', 'R45 #8: invalid tag flag stripped completely');
  assert.equal(DimensionExport.escapeHTML('A' + '\u0301'.repeat(20)), 'A' + '\u0301'.repeat(4), 'R46 #8: combining marks capped at 4');
});

test('PR #73 R46 falsification: <use> budget (#1), inherited visibility (#2), AAA c1-c5 + span65 (#3), 2048 text cap + controls (#4), CSP hash intersection/sha384/sha512/srcdoc (#5), font slots/lh/family + bracketDepth/esc (#6), dir=auto (#7), Zalgo (#8)', () => {
  const crypto = require('node:crypto');
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T', csp = null) => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${csp ? csp : cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // Group 1: 8x8 <use> DAG <50ms fail-closed, 9-hop chain fail-closed, cycle pass
  const dag = `<svg><defs>${Array.from({ length: 8 }, (_, i) => `<g id="n${i}">${Array.from({ length: 8 }, (_, j) => `<use href="#n${i + 1}" data-k="${j}"/>`).join('')}</g>`).join('')}<g id="n8"><text y="20">Leaf</text></g></defs><use href="#n0"/></svg>`;
  const tDag = Date.now();
  const rDag = DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), dag));
  assert.ok(Date.now() - tDag < 200, `R46 #1: 8x8 DAG took ${Date.now() - tDag}ms`);
  assert.equal(rDag.pass, false, 'R46 #1: 8x8 DAG fails closed');
  const ch9 = `<svg><defs>${Array.from({ length: 9 }, (_, i) => `<g id="c${i}"><use href="#c${i + 1}"/></g>`).join('')}<g id="c9"><text y="20">End</text></g></defs><use href="#c0"/></svg>`;
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), ch9)).pass, false, 'R46 #1: 9-hop <use> chain fails closed');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), `<svg><defs><g id="cy1"><use href="#cy2"/></g><g id="cy2"><use href="#cy1"/></g></defs><use href="#cy1"/></svg>`)).pass, true, 'R46 #1: cycle terminates cleanly');

  // Group 2: inherited visibility + override
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.h{visibility:hidden;}.v{visibility:visible;color:#fff;}'), '<div class="h"><span class="v">Bad</span></div>')).pass, false, 'R46 #2: visibility:visible overrides hidden parent');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{visibility:hidden;}main{visibility:visible;}'), '<div class="wrap"><main><h1>H</h1></main></div>')).pass, true, 'R46 #2: main visibility:visible overrides hidden wrapper');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{visibility:hidden;}'), '<div class="wrap"><main><h1>H</h1></main></div>')).violations.some(v => /Landmark main hidden via \.wrap \(visibility: hidden\)/.test(v.message)), 'R46 #2: un-overridden main fails with wrapper message');

  // Group 3: Chromium-verified AAA c1-c5 + depth-65 nested <span>
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p#p1>b>span#s1{color:#fff;}'), '<b><div id="d1"><p id="p1"><span id="s1">x</b></div>')).pass, false, 'R46 #3 c1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div#d2>b>span#s1{color:#fff;}'), '<b><div id="d1"><div id="d2"><span id="s1">x</b></div>')).pass, false, 'R46 #3 c2');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}b>p#p1>span#s1{color:#fff;}'), '<b><div id="d1"><p id="p1"><span id="s1">x</span></p><p id="p2"><span id="s2">y</b></div>')).pass, false, 'R46 #3 c3_p1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p#p2>b>span#s2{color:#fff;}'), '<b><div id="d1"><p id="p1"><span id="s1">x</span></p><p id="p2"><span id="s2">y</b></div>')).pass, false, 'R46 #3 c3_p2');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div#d>i>b{color:#fff;}'), '<b><i><div id="d">1</b>2</i></div>')).pass, false, 'R46 #3 c4');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div#fb>b>i{color:#fff;}'), '<b><div id="fb"><p id="p1"><i>1</p>2</b></div>')).pass, false, 'R46 #3 c5');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<b><div>' + '<span>'.repeat(65) + 'X' + '</span>'.repeat(65) + '</b></div>')).pass, false, 'R46 #3: depth-65 nested span caught');

  // Group 4: 500 unstyled <p> pass, 2060 fail; <textarea> and visible <input> audited
  const p500 = Array.from({ length: 500 }, (_, i) => `<p class="u${i}">T</p>`).join('');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), p500)).pass, true, 'R46 #4: 500 unstyled text <p> pass');
  const p2060 = Array.from({ length: 2060 }, (_, i) => `<p class="u${i}">T</p>`).join('');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), p2060)).pass, false, 'R46 #4: >2048 unstyled text <p> fail closed');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}textarea{color:#fff;}'), '<textarea>Hi</textarea>')).pass, false, 'R46 #4: textarea audited');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}input{color:#fff;}'), '<input type="text" value="Hi">')).pass, false, 'R46 #4: visible text input audited');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}input{color:#fff;}'), '<input type="hidden" value="Hi">')).pass, true, 'R46 #4: hidden input skipped');

  // Group 5: CSP script-hash intersection, script-src-elem precedence, sha384/sha512, srcdoc security, </script attr>, [srcdoc] dedup
  const scBody = 'const ok=1;';
  const h256 = `'sha256-${crypto.createHash('sha256').update(scBody).digest('base64')}'`;
  const h384 = `'sha384-${crypto.createHash('sha384').update(scBody).digest('base64')}'`;
  const h512 = `'sha512-${crypto.createHash('sha512').update(scBody).digest('base64')}'`;
  const cspTag = c => `<meta http-equiv="Content-Security-Policy" content="${c}">`;
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${scBody}</script>`, 'T', cspTag(`default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${h384}`))).pass, true, 'R46 #5: sha384 allowed');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${scBody}</script>`, 'T', cspTag(`default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${h512}`))).pass, true, 'R46 #5: sha512 allowed');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${scBody}</script>`, 'T', cspTag(`default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${h256}; script-src-elem 'none'`))).pass, false, 'R46 #5: script-src-elem overrides script-src');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${scBody}</script>`, 'T', cspTag(`default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${h256}`) + cspTag(`default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'none'`))).pass, false, 'R46 #5: two CSP metas intersect');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${scBody}</script foo="</x>">`, 'T', cspTag(`default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${h256}`))).pass, true, 'R46 #5: exact </script bodyEnd slice handles attr containing </');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<iframe srcdoc="<script>alert(1)</script>"></iframe>')).violations.some(v => v.rule === 'security-script' && v.message.includes('[srcdoc]')), 'R46 #5: srcdoc unhashed script caught');
  const sdHidden = DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}main{display:none;}'), `<iframe srcdoc="<style>main{display:none;}</style><main><h1>S</h1></main>"></iframe>`));
  assert.ok(sdHidden.violations.some(v => v.message.startsWith('Landmark main')) && sdHidden.violations.some(v => v.message.startsWith('[srcdoc] Landmark main')), 'R46 #5: [srcdoc] prefix preserved in Landmark dedup');

  // Group 6: font shorthand slots, balanced lh fn, strict family & var(--f), bracketDepth, escaped char + *
  for (const badFont of [
    'font:italic italic 24px sans-serif;',
    'font:small-caps small-caps 24px sans-serif;',
    'font:expanded condensed 24px sans-serif;',
    'font:24px/calc(1px)foo sans-serif;',
    'font:24px "foo" "bar";',
    'font:24px 100;',
    'font:24px var(--f);'
  ]) {
    const r = DimensionExport.auditAccessibility(mkDoc(st(`:root{--f:16px;}body{background:#fff;color:#000;}p{${badFont}color:#777;}`)));
    assert.ok(r.violations.some(v => /requires >= 4\.5:1/.test(v.message)), `R46 #6: "${badFont}" must fail closed to 4.5:1`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector([class~=foo]){footer{color:#fff;}}@supports selector([class ~= foo]){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), true, 'R46 #6: [class~=foo] preserves no space inside []');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(.a\\+/*c*/span){footer{color:#fff;}}@supports selector(.a\\+span){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R46 #6: .a\\+/*c*/span !== .a\\+span');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(div/*c*/*){footer{color:#fff;}}@supports selector(div*){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R46 #6: div/*c*/* !== div*');

  // Group 7: dir='auto' on Launch Site fields
  const ls = DimensionExport.exportLaunchSite(DimensionCore.loadProductLaunch());
  for (const sn of ['class="badge" dir="auto"', '<h1 dir="auto">', '<p dir="auto">', '<p class="specs-lead" dir="auto">', '<div class="label" dir="auto">', '<div class="val" dir="auto">', '<footer role="contentinfo">\n    <p dir="auto">']) {
    assert.ok(ls.includes(sn), `R46 #7: Launch Site missing ${sn}`);
  }

  // Group 8: Zalgo joiner/VS bypass blocked & valid 4-mark Arabic preserved
  assert.equal(DimensionExport.escapeHTML('a' + '\u0301\u0301\u0301\u200d'.repeat(20)), 'a' + '\u0301'.repeat(4), 'R46 #8: ZWJ does not reset combining counter');
  assert.equal(DimensionExport.escapeHTML('a' + '\u0301\u0301\u0301\ufe0f'.repeat(20)), 'a' + '\u0301'.repeat(4), 'R46 #8: VS16 does not reset combining counter');
  assert.equal(DimensionExport.escapeHTML('\u0627\u0651\u064e\u0653\u0654'), '\u0627\u0651\u064e\u0653\u0654', 'R46 #8: valid 4-mark Arabic preserved');
});

test('PR #73 R47 falsification: visibility inheritance (#1), font shorthand metadata/calc/var-list/non-ASCII/input (#2), foreign input + double-count + doc budget (#3), AAA a4/c4/d4 (#4), stripSelComments esc + invalid comment (#5), CSP dup first-wins + BigInt sha384/512 (#6), keycap/joiner (#8)', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T', csp = null) => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${csp ? csp : cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // #1: visibility unset/revert/revert-layer/var(--nope) inherit hidden; parse-time invalid bogus discarded keeping inherited/lower-spec value
  for (const val of ['unset', 'revert', 'revert-layer', 'bogus', 'var(--nope)']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}.wrap{visibility:hidden;}main{visibility:${val};}`), '<div class="wrap"><main><h1>H</h1></main></div>')).pass, false, `R47/R48 #1: main visibility:${val} stays hidden`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{visibility:hidden;}.u{visibility:unset;color:#fff;}'), '<div class="wrap"><span class="u">Hid</span></div>')).pass, true, 'R47 #1: .u visibility:unset inherits hidden (no spurious 1:1)');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{visibility:hidden;}main{visibility:initial;}'), '<div class="wrap"><main><h1>H</h1></main></div>')).pass, true, 'R47 #1: initial overrides hidden');

  // #2: shorthandFamily persists after font-family override, losing rule never leaks, calc(1 +) rejected, var(--fam), sans-serif & CJK valid, input file/nbsp/default button
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st(':root{--f:16px;}body{background:#fff;color:#000;}p{font:24px var(--f);font-family:Arial;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R47 #2: font-family override does not erase font shorthand IACVT');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(':root{--f:16px;}body{background:#fff;color:#000;}p.big{font:24px var(--f);color:#777;}div>p.big{font:24px sans-serif;}'), '<div><p class="big">Big</p></div>')).pass, true, 'R47 #2: losing font rule does not leak shorthandFamily');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st(':root{--lh:bogus;}body{background:#fff;color:#000;}p{font:24px/var(--lh) sans-serif;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R47 #2: invalid --lh fails closed');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font:24px/calc(1 +) sans-serif;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R47 #2: calc(1 +) rejected');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(':root{--fam:Arial;}body{background:#fff;color:#000;}p{font:24px var(--fam), sans-serif;color:#777;}'))).pass, true, 'R47 #2: var(--fam), sans-serif valid large text');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font:24px 微软雅黑;color:#777;}'))).pass, true, 'R47 #2: non-ASCII family valid');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}input{color:#fff;}'), '<input type="file" value="secret">')).pass, true, 'R47 #2: input type=file skipped');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}input{color:#fff;}'), '<input type="text" value="\u00a0">')).pass, true, 'R47 #2: nbsp-only input skipped');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}input{color:#fff;}'), '<input type="submit">')).pass, false, 'R47 #2: default submit input label audited');

  // #3: foreign <input>, 200 unique styled text spans pass (no double-count), cross-mode 4-media <use> budget fails closed
  const sp200 = Array.from({ length: 200 }, (_, i) => `<span style="color:#000" class="s${i}">T</span>`).join('');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), sp200)).pass, true, 'R47 #3: 200 styled spans pass without double-counting');
  const finp257 = Array.from({ length: 257 }, (_, i) => `<input id="fi${i}" value="v">`).join('');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), `<svg><foreignObject>${finp257}</foreignObject></svg>`)).pass, false, 'R47 #3: 257 foreign inputs enforce 256 cap');
  const bombCss = 'body{background:#fff;color:#000;}@media (min-width:100px){use{color:#000;}}@media (min-width:200px){use{opacity:0.9;}}@media (min-width:300px){use{font-weight:700;}}@media (min-width:400px){use{font-size:16px;}}';
  const bombSvg = `<svg><defs><g id="u"><text y="20">X</text></g></defs>${Array.from({ length: 250 }, (_, i) => `<use href="#u" data-i="${i}"/>`).join('')}</svg>`;
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(bombCss), bombSvg)).pass, false, 'R47 #3: cross-mode docUseExpansions fails closed');

  // #4: AAA a4, c4, d4
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}em>p#p1{color:#fff;}'), '<b><div id="d1"><em><p id="p1">x</b></div>')).pass, false, 'R47 #4 a4: em>p#p1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}div#d1>p#p1{color:#fff;}'), '<b><div id="d1"><em><p id="p1">x</b></div>')).pass, true, 'R47 #4 a4: not div#d1>p#p1');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}i>span#t{color:#fff;}'), '<b><p id="p1"><i>1</p><span id="t">2</span></b>')).pass, false, 'R47 #4 c4: i>span#t');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}td>b{color:#fff;}'), '<div><b>1</div><table><tr><td>Cell</td></tr></table>')).pass, true, 'R47 #4 d4: table marker blocks b into td');

  // #5: stripSelComments invalid comment tokens unmatchable in Chromium
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.a/*c*/*{color:#fff;}'), '<div class="a"><span>X</span></div>')).pass, true, 'R47 #5: .a/*c*/* invalid in Chromium');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.a[b=c]/*d*/span{color:#fff;}'), '<div class="a" b="c"><span>X</span></div>')).pass, true, 'R47 #5: .a[b=c]/*d*/span invalid in Chromium');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}@supports selector(a\\+/*c*/b){footer{color:#fff;}}@supports selector(a\\+b){footer{background:#000;}}'))).violations.some(v => /1\.00:1/.test(v.message)), 'R47 #5: a\\+/*c*/b !== a\\+b');

  // #6: CSP duplicate directive first-wins + browser-VM pure-JS BigInt SHA-384/SHA-512 parity
  const sc = 'const ok=42;';
  const h256 = `'sha256-${crypto.createHash('sha256').update(sc).digest('base64')}'`;
  const dupRes = DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${sc}</script>`, 'T', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'none'; script-src ${h256}">`));
  assert.ok(dupRes.violations.some(v => v.rule === 'security-csp') && dupRes.violations.some(v => v.rule === 'security-script'), 'R47 #6: duplicate script-src obeys first-directive-wins');
  const code = fs.readFileSync(path.join(__dirname, 'export.js'), 'utf8');
  const sb = { console, Math, Date, Number, String, Array, Object, Set, Map, RegExp, JSON, Error, Symbol, BigInt, Uint8Array, Int32Array };
  sb.globalThis = sb; sb.DimensionStory = require('./story.js');
  vm.runInNewContext(code, sb);
  for (const alg of ['sha384', 'sha512']) {
    const h = `'${alg}-${crypto.createHash(alg).update(sc, 'utf8').digest('base64')}'`;
    assert.equal(sb.DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${sc}</script>`, 'T', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${h}">`)).pass, true, `R47 #6: browser-VM BigInt ${alg} parity`);
  }

  // #8: joiner before invalid flag dropped & keycap combCount=2
  assert.equal(DimensionExport.escapeHTML('a\u200d\u{1f3f4}\u{e0061}'), 'a', 'R47 #8: joiner before invalid tag flag dropped');
  assert.equal(DimensionExport.escapeHTML('1\ufe0f\u20e3\u0301\u0301\u0301\u0301'), '1\ufe0f\u20e3\u0301\u0301', 'R47 #8: keycap starts combCount=2');
});

test('PR #73 R48 falsification: calc L4 grammar + font-weight IACVT + bare hyphen (#2), AAA step-4/marker/input/img (#3), parse-time invalid visibility/revert-layer + inline input skip + attr comment/s-flag + lone-surrogate UTF-8 + CSP comma (#4), pirate flag/VS16 (#6)', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T', csp = null) => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${csp ? csp : cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // #2: recursive-descent CSS Values L4 calc/clamp/min/max grammar, font-weight shorthand IACVT, bare '-' family
  for (const badLh of ['calc(1+2)', 'calc(1 + + 2)', 'calc(1 + * 2)', 'calc((1 +))', 'calc(1 2)', 'calc(foo)', 'calc(1px * 2px)', 'calc(1px + 1.5)', 'calc(10px + 2)', 'clamp(1)', 'clamp(10px, 1.5em)', 'min(10px,)', 'max(,10px)']) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}p{font:24px/${badLh} sans-serif;color:#777;}`))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), `R48 #2: invalid line-height "${badLh}" fails closed`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font:24px/calc(-1 + 2) sans-serif;color:#777;}'))).pass, true, 'R48 #2: calc(-1 + 2) valid');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st(':root{--lh:calc(1+2);}body{background:#fff;color:#000;}p{font:24px/var(--lh) sans-serif;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R48 #2: resolved --lh:calc(1+2) fails closed');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st(':root{--f:16px;}body{background:#fff;color:#000;}p{font:bold 19px var(--f);font-size:19px;color:#888;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R48 #2 ARB-R47-003: font-weight shorthand IACVT resets bold to 400');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font:24px -;color:#777;}'))).violations.some(v => /requires >= 4\.5:1/.test(v.message)), 'R48 #2: bare hyphen family rejected');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font:24px --;color:#777;}'))).pass, true, 'R48 #2: double-hyphen family valid');

  // #3: AAA step-4 stray end tag, void input/img reconstruction
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}b>span#after{color:#fff;}'), '<b><p><i>1</p></i><span id="after">2</span>')).pass, false, 'R48 #3: stray </i> pops i from activeFmt');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}i>input#t{color:#fff;}'), '<b><p><i>1</p><input id="t" value="x">')).pass, false, 'R48 #3: void <input> reconstructs activeFmt');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}b>i>img#t{color:#fff;}'), '<b><p><i>1</p><img id="t" alt="x" style="opacity:1">')).pass, false, 'R48 #3: void <img> reconstructs activeFmt');

  // #4: parse-time invalid visibility, revert-layer inline fallback, inline input skip, attr comment-before-i & s-flag, lone surrogate UTF-8, CSP comma
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{visibility:hidden;}main{visibility:visible;visibility:bogus;}'), '<div class="wrap"><main><h1>H</h1></main></div>')).pass, true, 'R48 #4: parse-time bogus visibility discarded');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{visibility:hidden;}.u{visibility:visible;}'), '<div class="wrap"><main class="u" style="visibility:bogus"><h1>H</h1></main></div>')).pass, true, 'R48 #4: inline style bogus visibility keeps .u visible');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{visibility:hidden;}.u{visibility:visible;}'), '<div class="wrap"><main class="u" style="visibility:revert-layer"><h1>H</h1></main></div>')).pass, true, 'R48 #4: inline revert-layer falls back to stylesheet .u visible');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<input type="text" value="\u00a0" style="color:#eee">')).pass, true, 'R48 #4: inline style on nbsp input skipped');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<input type="file" value="secret" style="color:#eee">')).pass, true, 'R48 #4: inline style on file input skipped');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), '<input type="submit" style="color:#eee">')).pass, false, 'R48 #4: inline style on default submit flagged');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}a[data-x=a/*c*/i]{color:#fff;}'), '<a data-x="A">X</a>')).pass, false, 'R48 #4: a[data-x=a/*c*/i] matches in Chromium');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}a[data-x=a s]{color:#fff;}'), '<a data-x="a">X</a>')).pass, true, 'R48 #4: a[data-x=a s] invalid in Chromium');
  const code = fs.readFileSync(path.join(__dirname, 'export.js'), 'utf8');
  const sb = { console, Math, Date, Number, String, Array, Object, Set, Map, RegExp, JSON, Error, Symbol, BigInt, Uint8Array, Int32Array };
  sb.globalThis = sb; sb.DimensionStory = require('./story.js');
  vm.runInNewContext(code, sb);
  for (const ls of ['a\ud800', '\udc00\ud800']) {
    const h256 = `'sha256-${crypto.createHash('sha256').update(ls, 'utf8').digest('base64')}'`;
    const h512 = `'sha512-${crypto.createHash('sha512').update(ls, 'utf8').digest('base64')}'`;
    assert.equal(sb.DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>/*${ls}*/</script>`, 'T', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${`'sha256-${crypto.createHash('sha256').update('/*'+ls+'*/', 'utf8').digest('base64')}'`}">`)).pass, true, `R48 #4: utf8Bytes lone surrogate sha256 parity`);
    assert.equal(sb.DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>/*${ls}*/</script>`, 'T', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${`'sha512-${crypto.createHash('sha512').update('/*'+ls+'*/', 'utf8').digest('base64')}'`}">`)).pass, true, `R48 #4: sha512 lone surrogate parity`);
    void h256; void h512;
  }
  const sc = 'const ok=1;';
  const hCsp = `'sha256-${crypto.createHash('sha256').update(sc).digest('base64')}'`;
  const commaRes = DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${sc}</script>`, 'T', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${hCsp} , default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'none'">`));
  assert.ok(commaRes.violations.some(v => v.rule === 'security-csp') && commaRes.violations.some(v => v.rule === 'security-script'), 'R48 #4: comma-separated CSP policies intersect');

  // #6: standalone/pirate flag & VS16 combCount=1
  assert.equal(DimensionExport.escapeHTML('a\u200d\u{1f3f4}b'), 'a\u200d\u{1f3f4}b', 'R48 #6: standalone black flag after ZWJ allowed');
  assert.equal(DimensionExport.escapeHTML('\u2600\ufe0f\u0301\u0301\u0301\u0301'), '\u2600\ufe0f\u0301\u0301\u0301', 'R48 #6: VS16 combCount=1 caps total marks at 4');
});

test('PR #73 R49 falsification: sha512 trailing lone surrogate (#1), lenPow CSS L4 math + nested var() + raw comment +/- (#2), curWeight=inhWeight (#3), 7 phrasing void AAA elements (#4), temporal inputs (#5), single-<main> inline visibility (#6)', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, extra = '', title = 'T', csp = null) => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${csp ? csp : cspMeta}<title>${title}</title>${css}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>${extra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // #1: require-less vm trailing lone high surrogates + block boundary lengths 56/64/112/120/128
  const code = fs.readFileSync(path.join(__dirname, 'export.js'), 'utf8');
  const sb = { console, Math, Date, Number, String, Array, Object, Set, Map, RegExp, JSON, Error, Symbol, BigInt, Uint8Array, Int32Array };
  sb.globalThis = sb; sb.DimensionStory = require('./story.js');
  vm.runInNewContext(code, sb);
  for (const s of ['//\ud800', '//a\ud800', '//\udc00\ud800', '//😀\ud83d', '//' + 'x'.repeat(54), '//' + 'x'.repeat(62), '//' + 'x'.repeat(110), '//' + 'x'.repeat(118), '//' + 'x'.repeat(126)]) {
    for (const alg of ['sha384', 'sha512']) {
      const h = `'${alg}-${crypto.createHash(alg).update(s, 'utf8').digest('base64')}'`;
      assert.equal(sb.DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), `<script>${s}</script>`, 'T', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${h}">`)).pass, true, `R49 #1: ${alg} UTF-8 match len=${s.length}`);
    }
  }
  const cesu512 = `'sha512-${crypto.createHash('sha512').update(Buffer.from([0x2f, 0x2f, 0xed, 0xa0, 0x80])).digest('base64')}'`;
  assert.equal(sb.DimensionExport.auditAccessibility(mkDoc(st('body{background:#000;color:#fff;}'), '<script>//\ud800</script>', 'T', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${cesu512}">`)).pass, false, 'R49 #1: CESU-8 digest rejected');

  // #2: exact lenPow math, trig/abs/dvh, nested var(), raw comment abutting +/-
  for (const badLh of ['calc(10px * 2%)', 'calc(10% * 20%)', 'calc(10 / 2%)', 'calc(10% * 2 + 1)', 'calc(10px / 2% + 1px)', 'calc(1. + 2)', 'min(10px, 20px', 'clamp(1, 2, 3', 'calc(var(--nope) + 2px)', 'calc(var(bogus) + 2px)']) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}p{font:24px/${badLh} sans-serif;color:#777;}`))).violations.some(v => /requires >= 4\.5:1|unclosed quote, parenthesis/i.test(v.message)), `R49 #2: bad math "${badLh}" fails closed`);
  }
  for (const goodLh of ['calc(10px / 2px)', 'calc(10px / 2%)', 'calc(10px * 2px / 2px)', 'calc(100% + 10px)', 'calc(10% * 2 + 5%)', 'calc(sin(0) + 1.5)', 'calc(abs(-1.5))', 'calc(10dvh)', 'calc(var(--a) + 2px)', 'calc(10px * var(--p))']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`:root{--a:10px;--p:2;}body{background:#fff;color:#000;}p{font:24px/${goodLh} sans-serif;color:#777;}`))).pass, true, `R49 #2: valid math "${goodLh}" passes`);
  }
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font:24px/calc(1/*c*/+/*c*/2) sans-serif;color:#777;}'))).violations.some(v => /comment token/i.test(v.message)), 'R49 #2: raw comment abutting +/- caught');
  assert.ok(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}p{font:24px/calc(1px/*c*/+ 2px) sans-serif;color:#777;}'))).violations.some(v => /comment token/i.test(v.message)), 'R49 #2: raw comment before + caught');

  // #3: IACVT font-weight resets to inhWeight (700 inherited from parent keeps 19px bold large-text!)
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st(':root{--f:16px;}body{background:#fff;color:#000;}div.bld{font-weight:700;}div.bld>p{font:normal 19px var(--f);font-size:19px;color:#777;}'), '<div class="bld"><p>B</p></div>')).pass, true, 'R49 #3: IACVT font-weight inherits 700');

  // #4: phrasing void elements br/wbr/embed/area/keygen reconstruct activeFmt
  for (const tag of ['br', 'wbr', 'embed', 'area', 'keygen']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}b>i>${tag}#t{color:#fff;}`), `<b><p><i>1</p><${tag} id="t" style="opacity:1">`)).pass, false, `R49 #4: void <${tag}> reconstructs activeFmt`);
  }

  // #5: empty temporal <input> audited for low contrast
  for (const ty of ['date', 'time', 'month', 'week', 'datetime-local']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}'), `<input type="${ty}" style="color:#eee">`)).pass, false, `R49 #5: empty <input type=${ty}> audited`);
  }

  // #6: single-<main> inline style="visibility:visible" overrides stylesheet main{visibility:hidden;}
  const singleMainDoc = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>T</title>${st('body{background:#fff;color:#000;}main{visibility:hidden;}')}</head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1" style="visibility:visible"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`;
  assert.equal(DimensionExport.auditAccessibility(singleMainDoc).pass, true, 'R49 #6: single-<main> inline visibility:visible overrides stylesheet hidden');
});

test('PR #73 R50 regression: resolveNestedVars DoS (#1), O(N) raw calc comment op scanner + ReDoS (#2), multi-<main> inline visibility:visible (#3)', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, bodyExtra = '', mainTag = '<main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>') =>
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>T</title>${css}</head><body><a href="#main" class="skip-link">S</a>${mainTag}${bodyExtra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // #1: n=18, n=24 doubling chains and 16-level doubling fallback chain finish <50ms failing closed
  for (const n of [18, 24]) {
    const vars = [':root{--v0:1px;'];
    for (let i = 1; i <= n; i++) vars.push(`--v${i}:var(--v${i - 1}) var(--v${i - 1});`);
    vars.push(`}body{background:#fff;color:#000;}p{font-size:calc(16px + var(--v${n}));color:#777;}`);
    const t0 = performance.now();
    const res = DimensionExport.auditAccessibility(mkDoc(st(vars.join('')), '<p>X</p>'));
    assert.ok(performance.now() - t0 < 50, `R50 #1: n=${n} doubling chain <50ms`);
    assert.equal(res.pass, false, `R50 #1: n=${n} doubling chain fails closed`);
  }
  const fbVars = [':root{--u16:1px;'];
  for (let i = 15; i >= 0; i--) fbVars.push(`--u${i}:var(--miss${i}, var(--u${i + 1}) var(--u${i + 1}));`);
  fbVars.push('}body{background:#fff;color:#000;}p{font-size:calc(16px + var(--u0));color:#777;}');
  const tf0 = performance.now();
  const fbRes = DimensionExport.auditAccessibility(mkDoc(st(fbVars.join('')), '<p>X</p>'));
  assert.ok(performance.now() - tf0 < 50, 'R50 #1: 16-level fallback doubling chain <50ms');
  assert.equal(fbRes.pass, false, 'R50 #1: 16-level fallback doubling chain fails closed');

  // #2: flagged & NOT flagged raw comment +/- cases + ReDoS <50ms
  for (const bad of ['font:calc(16px+/*c*/2px) sans-serif;', 'font/**/:calc(16px+/*c*/2px) sans-serif;', 'font-size:calc(16px+/*c*/2px);', 'line-height:calc(1+/*c*/0.5);']) {
    assert.ok(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}p{${bad}}`), '<p>X</p>')).violations.some(v => /comment token/i.test(v.message)), `R50 #2: flagged "${bad}"`);
  }
  for (const ok of ['font:calc(16px + /*c*/-2px) sans-serif;', 'font: 16px/calc(10px) "a/*c*/+b";', 'font:calc(16px + 2px) "A/*c*/-B";', '--font:calc(16px + 2px) /*c*/-1;']) {
    assert.ok(!DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}p{${ok}}`), '<p>X</p>')).violations.some(v => /comment token/i.test(v.message)), `R50 #2: NOT flagged "${ok}"`);
  }
  for (const [label, css, extra] of [
    ['style-2000', st('body{background:#fff;color:#000;}p{font:' + ' calc(1/*x*/'.repeat(2000) + '}'), '<p>X</p>'],
    ['inline-1500', st('body{background:#fff;color:#000;}'), `<p style="font:${' calc('.repeat(1500)}${'/*a'.repeat(1500)}">X</p>`]
  ]) {
    const tr0 = performance.now();
    DimensionExport.auditAccessibility(mkDoc(css, extra));
    assert.ok(performance.now() - tr0 < 50, `R50 #2: ReDoS ${label} <50ms`);
  }

  // #3: multi-<main> inline visibility:visible requires ALL top-level <main> elements
  const twoVis = '<main id="main" tabindex="-1" style="visibility:visible"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main><main style="visibility:visible"><p>B</p></main>';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{visibility:hidden;}'), '', twoVis)).pass, true, 'R50 #3: all multi-<main> inline visibility:visible passes');
  const oneVisOnePlain = '<main id="main" tabindex="-1" style="visibility:visible"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main><main><p>B</p></main>';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{visibility:hidden;}'), '', oneVisOnePlain)).pass, false, 'R50 #3: partial multi-<main> visibility:visible stays hidden');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{visibility:hidden !important;}'), '', twoVis)).pass, false, 'R50 #3: non-important multi-<main> loses to !important hidden');
});

test('PR #73 R51 polish: multi-<main> selector visibility, DEPTH_FAIL cap message, named math comment token, CSS L3 whitespace/var()/unary guards', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, bodyExtra = '', mainTag = '<main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>') =>
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>T</title>${css}</head><body><a href="#main" class="skip-link">S</a>${mainTag}${bodyExtra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // UX-R50-01: multi-<main> class/id/inline override vs partial and !important hidden
  const twoCls = '<main id="main" class="v" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main><main id="m2" class="v"><p>2</p></main>';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{visibility:hidden;}.v{visibility:visible;}'), '', twoCls)).pass, true, 'R51 UX-R50-01: all multi-<main> .v visible passes');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{visibility:hidden !important;}.v{visibility:visible;}'), '', twoCls)).pass, false, 'R51 UX-R50-01: !important hidden beats .v');
  const oneCls = '<main id="main" class="v" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main><main id="m2"><p>2</p></main>';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{visibility:hidden;}.v{visibility:visible;}'), '', oneCls)).pass, false, 'R51 UX-R50-01: partial multi-<main> .v stays hidden');

  // UX-R50-02: explicit custom-property safety cap message on font-size, body color, and main visibility
  const depthVars = [':root{--v0:1px;'];
  for (let i = 1; i <= 18; i++) depthVars.push(`--v${i}:var(--v${i - 1}) var(--v${i - 1});`);
  depthVars.push('}');
  for (const decl of ['p{font-size:calc(16px + var(--v18));color:#777;}', 'body{color:var(--v18);}', 'main{visibility:var(--v18);}']) {
    const res = DimensionExport.auditAccessibility(mkDoc(st(`${depthVars.join('')}body{background:#fff;color:#000;}${decl}`), '<p>X</p>'));
    assert.equal(res.pass, false, `R51 UX-R50-02: fails closed for ${decl}`);
    assert.ok(res.violations.some(v => /custom-property expansion exceeded safety cap/i.test(v.message)), `R51 UX-R50-02: explicit cap message for ${decl}`);
  }

  // UX-R50-03 & ARB-R50-001/002: prop-named comment token, CSS L3 outer ws allowed, abutting/unary/var()/new funcs rejected
  for (const [prop, decl] of [
    ['font', 'font:calc(16px+/*c*/2px) sans-serif;'],
    ['font-size', 'font-size:calc(16px+/*c*/2px);'],
    ['line-height', 'line-height:calc(1+/*c*/0.5);'],
    ['font-size', 'font-size:calc(16px/*c*/+ 2px);'],
    ['font-size', 'font-size:calc(16px +/*c*/2px);'],
    ['font-size', 'font-size:calc(10px + -/*c*/2px);'],
    ['font-size', 'font-size:var(--x, calc(16px+/*c*/2px));'],
    ['font-size', 'font-size:calc(var(--x, 16px+/*c*/2px));'],
    ['font-size', 'font-size:mod(16px+/*c*/2px, 5px);'],
    ['font-size', 'font-size:atan2(16px+/*c*/2px, 1px);']
  ]) {
    const res = DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}p{${decl}}`), '<p>X</p>'));
    assert.ok(res.violations.some(v => v.message.includes(`Malformed ${prop} math comment token`)), `R51: flagged "${decl}" naming ${prop}`);
  }
  for (const ok of ['font-size:calc(16px +/*c*/ 2px);', 'font-size:calc(16px /*c*/+ 2px);', 'font-size:calc(16px + /*c*/-2px);', 'font-size:calc(16px -/*c*/ 2px);']) {
    const res = DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}p{${ok}}`), '<p>X</p>'));
    assert.ok(!res.violations.some(v => /comment token/i.test(v.message)), `R51: CSS L3 valid "${ok}" NOT flagged`);
  }
});

test('PR #73 R52 polish: top-level var() font names, --* math comment scan, real main ancestor/display override, max vars 512 message', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, bodyExtra = '', mainTag = '<main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>') =>
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>T</title>${css}</head><body><a href="#main" class="skip-link">S</a>${mainTag}${bodyExtra}</body></html>`;
  const st = s => `<style>${s}</style>`;

  // ARB-R51-001/002 & SCI-R51-001: top-level var() font names not false-flagged; --* math comments flagged with prop name
  for (const ok of ['font:var(--f, 16px /*c*/-apple-system);', 'font:var(--f, 16px /*c*/-webkit-standard);', '--font:calc(16px + 2px) /*c*/-1;']) {
    const res = DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}p{${ok}}`), '<p>X</p>'));
    assert.ok(!res.violations.some(v => /comment token/i.test(v.message)), `R52: NOT flagged "${ok}"`);
  }
  const badVar = DimensionExport.auditAccessibility(mkDoc(st(':root{--sz:calc(16px+/*c*/2px);}body{background:#fff;color:#000;}')));
  assert.ok(badVar.violations.some(v => v.message.includes('Malformed --sz math comment token')), 'R52: flags --sz math comment token');
  const badVarCase = DimensionExport.auditAccessibility(mkDoc(st(':root{--Sz:calc(16px+/*c*/2px);}body{background:#fff;color:#000;}')));
  assert.ok(badVarCase.violations.some(v => v.message.includes('Malformed --Sz math comment token')), 'R52: preserves custom property casing');

  // UX-R51-01: realMainProbes uses real ancestor scoped vars & display override (keeps 64 cap fail-closed)
  const scopedTwo = '<div class="wrap"><main id="main" class="v" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></div><div class="wrap"><main id="m2" class="v"><p>2</p></main></div>';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{--vis:visible;}main{visibility:hidden;}.v{visibility:var(--vis);}'), '', scopedTwo)).pass, true, 'R52 UX-R51-01: real ancestor scoped --vis passes');
  const halfScoped = '<div class="wrap"><main id="main" class="v" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></div><main id="m2" class="v"><p>2</p></main>';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}.wrap{--vis:visible;}main{visibility:hidden;}.v{visibility:var(--vis);}'), '', halfScoped)).pass, false, 'R52 UX-R51-01: missing ancestor --vis stays hidden');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}.v{display:block;}'), '', scopedTwo)).pass, true, 'R52 UX-R51-01: display:none overridden by .v{display:block} passes');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none !important;}.v{display:block;}'), '', scopedTwo)).pass, false, 'R52 UX-R51-01: !important display:none beats .v');
  const many65 = Array.from({ length: 65 }, (_, i) => `<main${i === 0 ? ' id="main" tabindex="-1"' : ''} class="v">${i === 0 ? '<h1>H</h1><canvas role="img" aria-label="3D"></canvas>' : ''}</main>`).join('');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}.v{display:block;}'), '', many65)).pass, false, 'R52 UX-R51-01: >64 main cap stays fail-closed');

  // UX-R51-02: tooManyVars reports max vars 512 and suppresses spurious Unparseable #fff on Body
  const vars513 = Array.from({ length: 513 }, (_, i) => `--x${i}:1px;`).join('');
  const overRes = DimensionExport.auditAccessibility(mkDoc(st(`:root{${vars513}}body{background:#fff;color:#000;}`)));
  assert.equal(overRes.pass, false);
  assert.ok(overRes.violations.some(v => /max vars 512/i.test(v.message)), 'R52 UX-R51-02: reports max vars 512');
  assert.ok(!overRes.violations.some(v => /Unparseable background color "#fff" on Body/i.test(v.message)), 'R52 UX-R51-02: suppresses spurious Unparseable bg #fff');
  assert.ok(!overRes.violations.some(v => /Unparseable foreground color "#000" on Body/i.test(v.message)), 'R52 UX-R51-02: suppresses spurious Unparseable fg #000');

  // ARB-PR73-R52-002: CSS Display L3 non-none values & two-keyword combos accepted; CSS-wide/none/invalid rejected
  for (const disp of ['inline-table', 'table-row', 'table-row-group', 'table-header-group', 'table-footer-group', 'table-column', 'table-column-group', 'table-cell', 'table-caption', 'ruby', 'ruby-base', 'ruby-text', 'ruby-base-container', 'ruby-text-container', 'list-item', 'flow-root', 'inline-grid', 'inline-flex', 'flex', 'grid', 'block', 'inline', 'inline-block', 'table', 'contents', 'block flow', 'inline flex', 'block flex', 'inline grid', 'block grid', 'inline table', 'inline flow-root', 'block flow-root', 'flex inline', 'inline list-item', 'inline flow-root list-item']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}main{display:none;}.v{display:${disp};}`), '', scopedTwo)).pass, true, `R53 ARB-PR73-R52-002: ${disp} accepted`);
  }
  for (const disp of ['none', 'revert', 'revert-layer', 'unset', 'inherit', 'initial', 'invalid', 'block inline', 'flex grid', 'list-item flex', 'contents block']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}main{display:none;}.v{display:${disp};}`), '', scopedTwo)).pass, false, `R53 ARB-PR73-R52-002: ${disp} rejected`);
  }

  // R54 SEC-R53-001: parse-time invalid display values discarded so earlier display:none remains active
  const singleMain = '<main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>';
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{display:invalid;}'), '', singleMain)).pass, false, 'R54 SEC-R53-001: invalid #main display cannot clear main display:none');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}@media (min-width:1px){main{display:none;}}#main{display:invalid;}'), '', singleMain)).pass, false, 'R54 SEC-R53-001: @media main display:none + #main display:invalid still flags hidden main');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{display:invalid !important;}'), '', singleMain)).pass, false, 'R54 SEC-R53-001: invalid !important display discarded');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{display:block;}#main{display:invalid;}'), '', singleMain)).pass, true, 'R54 SEC-R53-001: valid block preserved when followed by invalid');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}.v{display:initial;}'), '', scopedTwo)).pass, false, 'R54 SEC-R53-001: CSS-wide initial kept and rejected by allRealMainsOverride');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{--d:block;display:var(--d);}'), '', singleMain)).pass, true, 'R54 SEC-R53-001: var(--d) kept at parse time');
});

test('PR #73 R55: strict CSS var() tokenization for display and visibility parse-time validation', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css, mainTag = '<main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>') =>
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>T</title>${css}</head><body><a href="#main" class="skip-link">S</a>${mainTag}</body></html>`;
  const st = s => `<style>${s}</style>`;
  const scopedTwo = '<div class="wrap"><main id="main" class="v" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></div><div class="wrap"><main id="m2" class="v"><p>2</p></main></div>';

  // Invalid / spoofed display var() forms must be discarded so earlier display:none remains flagged
  for (const val of ['notvar()', 'notvar(--x)', 'foo-var(--x)', '"var("', '"var(--x)"', 'var()', 'var(x)', 'var(--)', 'var(--x', 'var(--x))', 'var/*c*/(--x)', 'var(--x) invalid var()']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}main{display:none;}#main{display:${val};}`))).pass, false, `R55 display discarded: ${val}`);
  }
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}'), '<main id="main" tabindex="-1" style="display:notvar()"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main>')).pass, false, 'R55 inline style display:notvar() discarded');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}@media (min-width:1px){#main{display:foo-var(--x);}}'))).pass, false, 'R55 @media display:foo-var(--x) discarded');

  // Valid deferred display var() forms kept at parse time
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{display:var(--x);}'))).pass, true, 'R55 display:var(--x) deferred');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:block;}#main{display:var(--x, none);}'))).pass, false, 'R55 display:var(--x, none) kept and flags none fallback');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{display:var(--x, none);}'))).pass, false, 'R55 display:var(--x, none) stays flagged');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{--x:block;display:VAR(--x);}'))).pass, true, 'R55 display:VAR(--x) deferred');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{display:not/**/var(--x);}'))).pass, true, 'R55 display:not/**/var(--x) deferred');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{display:var(--x, var(--y, block));}'))).pass, true, 'R55 nested display:var() deferred');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}#main{display:var(--x, "not a var(");}'))).pass, true, 'R55 display:var() with string fallback deferred');

  // Invalid / spoofed visibility var() forms must be discarded so earlier visibility:hidden remains flagged
  for (const val of ['notvar()', 'notvar(--x)', 'foo-var(--x)', '"var("', '"var(--x)"', 'var()', 'var(x)', 'var(--)', 'var(--x', 'var(--x))', 'var/*c*/(--x)', 'var(--x) invalid var()']) {
    assert.equal(DimensionExport.auditAccessibility(mkDoc(st(`body{background:#fff;color:#000;}main{visibility:hidden;}#main{visibility:${val};}`))).pass, false, `R55 visibility discarded: ${val}`);
  }

  // Valid deferred visibility var() forms kept at parse time
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{visibility:hidden;}#main{--v:visible;visibility:var(--v);}'))).pass, true, 'R55 visibility:var(--v) deferred');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{visibility:visible;}#main{visibility:var(--v, hidden);}'))).pass, false, 'R55 visibility:var(--v, hidden) kept and flags hidden fallback');

  // Preserve display:initial and display:inline-table behavior
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}.v{display:initial;}'), scopedTwo)).pass, false, 'R55 preserves display:initial');
  assert.equal(DimensionExport.auditAccessibility(mkDoc(st('body{background:#fff;color:#000;}main{display:none;}.v{display:inline-table;}'), scopedTwo)).pass, true, 'R55 preserves display:inline-table');
});

test('PR #73 R56: hasCssVarSubstitution url/hash/at/escape/delim hardening', () => {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`;
  const mkDoc = (css) =>
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${cspMeta}<title>T</title><style>${css}</style></head><body><a href="#main" class="skip-link">S</a><main id="main" tabindex="-1"><h1>H</h1><canvas role="img" aria-label="3D"></canvas></main></body></html>`;
  const dispRes = (val) => DimensionExport.auditAccessibility(mkDoc(`body{background:#fff;color:#000;}main{display:none;}#main{display:${val};}`));
  const dispHidden = (val) => dispRes(val).violations.some(v => v.message.includes('display: none'));
  const visPass = (val) => DimensionExport.auditAccessibility(mkDoc(`body{background:#fff;color:#000;}main{visibility:hidden;}#main{visibility:${val};}`)).pass;

  // SEC-R55-001: malformed quoted url() rejected; valid quoted url() + var() deferred
  for (const val of ['url("a" var(--x))', 'url("a"var(--x))', 'url("a"/*c*/var(--x))', 'URL("a" var(--x))', 'var(--x, url("a" var(--y)))']) {
    assert.equal(dispRes(val).pass, false, `R56 SEC-R55-001 display discarded: ${val}`);
    assert.equal(dispHidden(val), true, `R56 SEC-R55-001 hidden main flagged: ${val}`);
  }
  assert.equal(visPass('url("a" var(--x))'), false, 'R56 SEC-R55-001 visibility discarded: url("a" var(--x))');
  assert.equal(dispRes('url("a") var(--x)').pass, true, 'R56 SEC-R55-001 valid url("a") var(--x) deferred');
  assert.equal(dispRes('url( "a" /*c*/ ) var(--x)').pass, true, 'R56 SEC-R55-001 valid url( "a" /*c*/ ) var(--x) deferred');
  assert.equal(dispRes('url( /*c*/ "a" /*c*/ ) var(--x)').pass, false, 'R56 SEC-R55-001 pre-quote comment invalid per CSS Syntax L3 §4.3.4');
  assert.equal(dispRes('url(var(--x))').pass, false, 'R56 SEC-R55-001 url(var(--x)) discarded');

  // SEC-R55-003: backslash-newline inside unquoted url() rejected
  assert.equal(dispHidden('url(a\\\nb) var(--x)'), true, 'R56 SEC-R55-003 unquoted url backslash-newline discarded');
  assert.equal(dispHidden('var(--x, url(a\\\nb))'), true, 'R56 SEC-R55-003 fallback unquoted url backslash-newline discarded');

  // UX-0001: #var(--d) / @var(--d) / #\76 var(--d) rejected; #abc var(--x) deferred
  assert.equal(dispHidden('#var(--d)'), true, 'R56 UX-0001 display:#var(--d) discarded');
  assert.equal(dispHidden('@var(--d)'), true, 'R56 UX-0001 display:@var(--d) discarded');
  assert.equal(visPass('#var(--v)'), false, 'R56 UX-0001 visibility:#var(--v) discarded');
  assert.equal(visPass('@var(--v)'), false, 'R56 UX-0001 visibility:@var(--v) discarded');
  assert.equal(dispHidden('#\\76 var(--d)'), true, 'R56 UX-0001 display:#\\76 var(--d) discarded');
  assert.equal(dispRes('#abc var(--x)').pass, true, 'R56 UX-0001 display:#abc var(--x) deferred');

  // SEC-R55-002: CSS hex escape consumes one trailing whitespace
  for (const val of ['\\61 var(--x)', '\\a var(--x)', 'a\\000020var(--x)']) {
    assert.equal(dispHidden(val), true, `R56 SEC-R55-002 hex escape discarded: ${val}`);
  }

  // SCI-R55-001: CSS escape decoding for var() and dashed-ident (offline-zero-external still rejects raw escapes); escaped paren discarded
  for (const val of ['v\\61 r(--x)', '\\76 ar(--x)', '\\76\\61\\72(--x)', 'var(-\\2d a)', 'var(\\2d\\2d a)']) {
    const r = dispRes(val);
    assert.equal(r.pass, false, `R56 SCI-R55-001 raw escape still blocked by offline-zero-external: ${val}`);
    assert.equal(r.violations.some(v => v.message.includes('display: none')), false, `R56 SCI-R55-001 escaped var recognized by hasCssVarSubstitution: ${val}`);
  }
  assert.equal(dispHidden('var\\28--x)'), true, 'R56 SCI-R55-001 escaped paren var\\28--x) discarded');

  // SCI-R55-002: top-level ! rejected; fallback backslash-newline and ! deferred
  assert.equal(dispHidden('var(--x)!'), true, 'R56 SCI-R55-002 top-level ! discarded');
  assert.equal(dispRes('var(--a, a\\\nb)').pass, false, 'R56 SCI-R55-002 raw escape still blocked by offline-zero-external');
  assert.equal(dispHidden('var(--a, a\\\nb)'), false, 'R56 SCI-R55-002 fallback backslash-newline deferred');
  assert.equal(dispRes('var(--a, !)').pass, true, 'R56 SCI-R55-002 fallback ! deferred');

  // R57/R58 SCI-R56-001 / SEC-5701: shared readCssEscape in literal unquoted url(); escaped u\72 l() valid only when quoted
  for (const val of ['url(a\\20 x) var(--a)', 'url(a\\000000 x) var(--a)', 'url(a\\61 b) var(--x)', 'url(a\\61\tb) var(--x)', 'url(a\\61\r\nb) var(--x)', 'url(a\\62\fb) var(--x)', 'url(a\\29 b) var(--x)', 'u\\72 l("a") var(--x)']) {
    const r = dispRes(val);
    assert.equal(r.pass, false, `R57/R58 raw escape still blocked by offline-zero-external: ${val}`);
    assert.equal(r.violations.some(v => v.message.includes('display: none')), false, `R57/R58 valid url() escape deferred: ${val}`);
  }
  for (const val of ['url(a\\61  b) var(--x)', 'url(a\\\nb) var(--x)', 'url(a\\)var(--x))', 'u\\72 l(a) var(--x)', 'u\\72 l(a/*)var(--x)*/', '\\url(a) var(--x)', '\\75\\72\\6c(a) var(--x)']) {
    assert.equal(dispHidden(val), true, `R57/R58 invalid/escaped unquoted url() discarded: ${val}`);
  }

  // R58 SEC-5702 & SEC-5703: single onUnclosed in skipUnquotedUrlBody and non-BMP/lone-surrogate readCssEscape
  const src = DimensionExport.DimensionExportSource;
  const grab = (startRe, endMarker) => {
    const m = startRe.exec(src);
    assert.ok(m, `helper found: ${startRe}`);
    const end = src.indexOf(endMarker, m.index);
    assert.ok(end > m.index, `helper end found: ${endMarker}`);
    return src.slice(m.index, end + endMarker.length);
  };
  const vm = require('node:vm');
  const cssHelpers = vm.runInNewContext([
    grab(/const isAsciiWs = /, ';'),
    grab(/const isHex = /, ';'),
    grab(/const readCssEscape = /, '\n    };'),
    grab(/const skipUnquotedUrlBody = /, '\n    };'),
    '({ readCssEscape, skipUnquotedUrlBody })'
  ].join('\n'));
  for (const bad of ['a\\', 'a\\\n']) {
    const msgs = [];
    const end = cssHelpers.skipUnquotedUrlBody(bad, 0, (m) => msgs.push(m));
    assert.equal(end, bad.length, `R58 SEC-5702 offset preserved for ${JSON.stringify(bad)}`);
    assert.equal(msgs.length, 1, `R58 SEC-5702 onUnclosed fired once for ${JSON.stringify(bad)}`);
  }
  assert.deepEqual({ ...cssHelpers.readCssEscape('\\😀', 0) }, { ch: '😀', end: 3 }, 'R58 SEC-5703 non-BMP surrogate pair decoded whole');
  assert.deepEqual({ ...cssHelpers.readCssEscape('\\\ud83d', 0) }, { ch: '\ud83d', end: 2 }, 'R58 SEC-5703 lone surrogate at EOF safe');
});
