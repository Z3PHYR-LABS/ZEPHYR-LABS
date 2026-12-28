'use strict';

/**
 * Zephyr Dimension - Standalone Offline HTML and ECMAScript Module (ESM) Export Engine
 *
 * Implements:
 * 1. Self-contained Offline HTML Export (zero network requests, single-file distribution)
 * 2. Self-contained Offline ESM Module Export (.js/.mjs with named createDimensionPlayer)
 * 3. Stored XSS defense (HTML entity encoding, script context escaping, line separator immunity)
 * 4. Strict Content Security Policy (CSP) header generation
 * 5. WCAG 2.1 AA & Axe-core compliant semantics (landmarks, skip link, headings, canvas name/role)
 * 6. WCAG 2.1 SC 2.3.3 Reduced-Motion Enforcement (stage snapping, continuous motion suppression)
 * 7. Bounded GPU and memory lifecycle (clean destroy, WEBGL_lose_context, <= 10MB heap growth over 25 cycles)
 *
 * License: MIT
 */

function createDimensionExport() {
  const getCore = () => {
    if (typeof DimensionCore !== 'undefined') return DimensionCore;
    if (typeof globalThis !== 'undefined' && globalThis.DimensionCore) return globalThis.DimensionCore;
    if (typeof require === 'function') {
      try { return require('./core.js'); } catch (_) {}
    }
    return null;
  };

  const getCurves = () => {
    if (typeof DimensionCurves !== 'undefined') return DimensionCurves;
    if (typeof globalThis !== 'undefined' && globalThis.DimensionCurves) return globalThis.DimensionCurves;
    if (typeof require === 'function') {
      try { return require('./core/curves.js'); } catch (_) {}
    }
    return null;
  };

  const getStory = () => {
    if (typeof DimensionStory !== 'undefined') return DimensionStory;
    if (typeof globalThis !== 'undefined' && globalThis.DimensionStory) return globalThis.DimensionStory;
    if (typeof require === 'function') {
      try { return require('./core/story.js'); } catch (_) {}
    }
    return null;
  };

  /**
   * HTML Entity encoder protecting against attribute and text-node XSS injection.
   */
  const BIDI_CTRL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u034f\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\ufffe\uffff]/g;

  function escapeHTML(str) {
    return String(str || '')
      .replace(BIDI_CTRL_RE, '')
      .replace(/[\u2028\u2029]/g, ' ')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Strict script-context JSON serializer preventing closing-tag breakout (</script>)
   * and ECMAScript string-literal parsing errors on U+2028 and U+2029.
   */
  function safeScriptJSON(obj) {
    return JSON.stringify(obj)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  /**
   * Synchronous UTF-8 byte encoder + FIPS 180-4 SHA-256 + Base64 helper
   * for hash-based script-src CSP headers without Node-only crypto or async APIs.
   */
  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function utf8Bytes(str) {
    if (typeof TextEncoder === 'function') {
      return new TextEncoder().encode(str);
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        const c2 = str.charCodeAt(i + 1);
        if (c2 >= 0xdc00 && c2 <= 0xdfff) {
          c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
          i++;
        }
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return new Uint8Array(out);
  }

  function bytesToBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i];
      const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
      const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      const triple = (a << 16) | (b << 8) | c;
      out += B64_CHARS[(triple >> 18) & 63];
      out += B64_CHARS[(triple >> 12) & 63];
      out += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 63] : '=';
      out += i + 2 < bytes.length ? B64_CHARS[triple & 63] : '=';
    }
    return out;
  }

  function sha256Base64(input) {
    const src = utf8Bytes(String(input));
    const bitLen = src.length * 8;
    const paddedLen = Math.ceil((src.length + 9) / 64) * 64;
    const buf = new Uint8Array(paddedLen);
    buf.set(src);
    buf[src.length] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));

    for (let off = 0; off < paddedLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }

    const digest = new Uint8Array(32);
    const outView = new DataView(digest.buffer);
    outView.setUint32(0, h0, false); outView.setUint32(4, h1, false);
    outView.setUint32(8, h2, false); outView.setUint32(12, h3, false);
    outView.setUint32(16, h4, false); outView.setUint32(20, h5, false);
    outView.setUint32(24, h6, false); outView.setUint32(28, h7, false);
    return bytesToBase64(digest);
  }

  function buildScriptCSP(scriptCode, styleCode) {
    const normalized = String(scriptCode).replace(/\r\n?/g, '\n');
    const styleDirective = styleCode !== undefined
      ? `style-src 'sha256-${sha256Base64(String(styleCode).replace(/\r\n?/g, '\n'))}';`
      : `style-src 'unsafe-inline';`;
    return `default-src 'none'; ${styleDirective} script-src 'sha256-${sha256Base64(normalized)}'; img-src data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';`;
  }

  function isSafeHexColor(value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  }

  function parseCssHexColor(hex) {
    if (typeof hex !== 'string') return null;
    const m = hex.trim().match(/^#([0-9a-f]{6}|[0-9a-f]{3})$/i);
    if (!m) return null;
    const h = m[1].length === 3
      ? m[1].split('').map(ch => ch + ch).join('')
      : m[1];
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16)
    ];
  }

  function relativeLuminance(rgb) {
    const lin = v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  }

  function contrastRatio(hexA, hexB) {
    const cA = parseCssHexColor(hexA);
    const cB = parseCssHexColor(hexB);
    if (!cA || !cB) return null;
    const l1 = relativeLuminance(cA);
    const l2 = relativeLuminance(cB);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function pickAccessibleBodyText(bgHex) {
    if ((contrastRatio('#f2eefc', bgHex) || 0) >= 4.5) return '#f2eefc';
    if ((contrastRatio('#12111b', bgHex) || 0) >= 4.5) return '#12111b';
    return (contrastRatio('#000000', bgHex) || 0) >= (contrastRatio('#ffffff', bgHex) || 0) ? '#000000' : '#ffffff';
  }

  /**
   * Deep prototype-pollution-safe clone.
   */
  function safeClone(obj, depth = 0, maxDepth = 64) {
    if (depth > maxDepth) {
      throw new Error('Maximum clone depth exceeded');
    }
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(item => safeClone(item, depth + 1, maxDepth));
    const out = Object.create(null);
    for (const key of Object.keys(obj)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = safeClone(obj[key], depth + 1, maxDepth);
    }
    return Object.assign({}, out);
  }

  /**
   * Validates and normalizes scene structure before exporting.
   * Strips unsafe or polluted keys and rejects forbidden markup.
   */
  function validateExportScene(scene) {
    if (!scene || typeof scene !== 'object' || Array.isArray(scene)) {
      throw new Error('Export scene must be a valid object.');
    }
    if (scene.background !== undefined && !isSafeHexColor(scene.background)) {
      throw new Error(`Invalid or unsafe background color: ${String(scene.background)}`);
    }
    if (Array.isArray(scene.objects)) {
      for (const obj of scene.objects) {
        if (!obj || typeof obj.id !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(obj.id)) {
          throw new Error(`Invalid or unsafe object ID: ${String(obj ? obj.id : 'undefined')}`);
        }
      }
    }
    const StoryPre = getStory();
    if (scene.story !== undefined && StoryPre && typeof StoryPre.validateStory === 'function') {
      StoryPre.validateStory(scene.story);
    }
    const Core = getCore();
    let validated;
    if (Core && typeof Core.validate === 'function' && typeof Core.migrate === 'function') {
      validated = Core.validate(Core.migrate(scene));
    } else {
      validated = safeClone(scene);
      if (!validated.schema) validated.schema = 1;
      if (!Array.isArray(validated.objects)) validated.objects = [];
      if (!validated.camera) validated.camera = { yaw: 0.35, pitch: 0.25, distance: 8 };
      if (validated.background === undefined) validated.background = '#10101d';
    }
    if (!isSafeHexColor(validated.background)) {
      throw new Error(`Invalid or unsafe background color: ${String(validated.background)}`);
    }
    if (typeof scene.name === 'string') validated.name = scene.name.replace(BIDI_CTRL_RE, '').slice(0, 160);
    if (typeof scene.description === 'string') validated.description = scene.description.replace(BIDI_CTRL_RE, '').slice(0, 400);
    if (Array.isArray(scene.specs)) {
      validated.specs = scene.specs
        .filter(item => item && typeof item === 'object' && typeof item.label === 'string' && typeof item.value === 'string')
        .slice(0, 24)
        .map(item => ({
          label: item.label.replace(BIDI_CTRL_RE, '').slice(0, 80),
          value: item.value.replace(BIDI_CTRL_RE, '').slice(0, 160)
        }));
    }

    // Verify no XSS in object identifiers or properties
    for (const obj of validated.objects) {
      if (typeof obj.id !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(obj.id)) {
        throw new Error(`Invalid or unsafe object ID: ${String(obj.id)}`);
      }
    }

    // Validate story structure if in scroll mode or story is present
    const Story = getStory();
    if (validated.mode === 'scroll' && !validated.story && Story) {
      validated.story = Story.defaultStory(validated);
    }
    if (validated.story && Story && typeof Story.validateStory === 'function') {
      Story.validateStory(validated.story);
    }

    return safeClone(validated);
  }

  /**
   * Retrieves stringified engine source codes for self-contained inlining.
   */
  function getEngineSources() {
    let curvesSource = '';
    let storySource = '';
    let factorySource = '';

    const C = getCurves();
    if (C && C.DimensionCurvesSource) {
      curvesSource = C.DimensionCurvesSource;
    } else if (typeof globalThis !== 'undefined' && globalThis.DimensionCurvesSource) {
      curvesSource = globalThis.DimensionCurvesSource;
    }

    const S = getStory();
    if (S && S.DimensionStorySource) {
      storySource = S.DimensionStorySource;
    } else if (typeof globalThis !== 'undefined' && globalThis.DimensionStorySource) {
      storySource = globalThis.DimensionStorySource;
    }

    const Core = getCore();
    if (Core && Core.DimensionFactorySource) {
      factorySource = Core.DimensionFactorySource;
    } else if (typeof globalThis !== 'undefined' && globalThis.DimensionFactorySource) {
      factorySource = globalThis.DimensionFactorySource;
    }

    return {
      curves: curvesSource,
      story: storySource,
      factory: factorySource
    };
  }

  /**
   * Generates a self-contained, standalone single-file HTML document.
   * Conforms to WCAG 2.1 AA accessibility, strict CSP, stored XSS defense,
   * WCAG 2.1 SC 2.3.3 reduced motion, and offline-export single-script constraints.
   */
  function exportHTML(scene, options = {}) {
    const s = validateExportScene(scene);
    const title = escapeHTML(String(options.title || 'Dimension 3D Experience').slice(0, 160));
    const canvasLabel = escapeHTML(String(options.canvasLabel || 'Interactive 3D animated scene').slice(0, 160));
    const footnoteText = escapeHTML(
      String(options.footnote || (s.mode === 'scroll' ? 'Scroll to explore story chapters' : 'Made with Zephyr Dimension')).slice(0, 200)
    );

    const engines = getEngineSources();
    const curveEngine = engines.curves ? `const DimensionCurves = (${engines.curves})();` : '';
    const storyEngine = engines.story ? `const DimensionStory = (${engines.story})();` : '';
    const factoryEngine = engines.factory ? `const C = (${engines.factory})();` : 'const C = globalThis.DimensionCore;';

    let storyOverlayHTML = '';
    let storyCSS = '';
    const Story = getStory();
    if (s.mode === 'scroll' && s.story && Story) {
      storyOverlayHTML = Story.buildStoryOverlay(s.story);
      storyCSS = Story.buildStoryCSS(s.story);
    }

    const exportSceneObj = s.mode === 'scroll' ? s : (({ story, ...rest }) => rest)(s);
    const sceneDataJSON = safeScriptJSON(exportSceneObj);
    const mainHeight = s.mode === 'scroll' ? '240vh' : '100vh';

    // Standalone client runtime script (embedded inside exactly ONE script tag)
    const scriptBody = [
      curveEngine,
      storyEngine,
      factoryEngine,
      `const s = ${sceneDataJSON};`,
      `const c = document.querySelector('canvas');`,
      `const rmMq = (typeof matchMedia === 'function') ? matchMedia('(prefers-reduced-motion: reduce)') : null;`,
      `const isReduced = () => Boolean(rmMq ? rmMq.matches : (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));`,
      `let player = null;`,
      `try {`,
      `  const draw = C.renderer(c);`,
      `  let start = performance.now();`,
      `  let currentT = 0;`,
      `  let running = true;`,
      `  let animId = null;`,
      `  function getSectionState(fallbackMax) {`,
      `    const y = window.scrollY;`,
      `    const maxAbs = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);`,
      `    const lin = maxAbs > 0 ? Math.max(0, Math.min(1, y / maxAbs)) : Math.max(0, Math.min(1, y / Math.max(1, fallbackMax)));`,
      `    const chs = s.story && Array.isArray(s.story.chapters) ? s.story.chapters : null;`,
      `    const secs = document.querySelectorAll('.story-chapter-section');`,
      `    if (!chs || chs.length < 2 || secs.length !== chs.length || typeof secs[0].getBoundingClientRect !== 'function') return { t: lin, activeIdx: undefined };`,
      `    const r0 = secs[0].getBoundingClientRect();`,
      `    if (!r0 || !(r0.height > 0)) return { t: lin, activeIdx: undefined };`,
      `    const rLast = secs[secs.length - 1].getBoundingClientRect();`,
      `    const docTop0 = y + r0.top;`,
      `    const docBotLast = y + rLast.bottom;`,
      `    const p0 = docTop0 + Math.min(40, r0.height * 0.5);`,
      `    const p1 = Math.max(p0, docBotLast - Math.min(40, rLast.height * 0.5));`,
      `    const frac = maxAbs > 0 ? Math.max(0, Math.min(1, y / maxAbs)) : 0;`,
      `    const docP = p0 + frac * (p1 - p0);`,
      `    let activeIdx;`,
      `    if (y <= 1) activeIdx = 0;`,
      `    else if (maxAbs > 0 && y >= maxAbs - 1) activeIdx = secs.length - 1;`,
      `    else {`,
      `      for (let si = 0; si < secs.length; si++) {`,
      `        const sr = secs[si].getBoundingClientRect();`,
      `        if (y + sr.top <= docP && y + sr.bottom > docP) { activeIdx = si; break; }`,
      `      }`,
      `      if (activeIdx === undefined) activeIdx = docP < docTop0 ? 0 : (docP >= docBotLast ? secs.length - 1 : 0);`,
      `    }`,
      `    const anchors = new Array(secs.length);`,
      `    anchors[0] = p0;`,
      `    for (let k = 1; k < secs.length - 1; k++) {`,
      `      anchors[k] = Math.max(anchors[k - 1], Math.min(p1, y + secs[k].getBoundingClientRect().top));`,
      `    }`,
      `    anchors[secs.length - 1] = p1;`,
      `    let t = chs[chs.length - 1].progress;`,
      `    if (docP <= anchors[0]) t = chs[0].progress;`,
      `    else if (docP < anchors[anchors.length - 1]) {`,
      `      for (let k = 0; k < anchors.length - 1; k++) {`,
      `        if (docP <= anchors[k + 1]) {`,
      `          const span = anchors[k + 1] - anchors[k];`,
      `          const u = span <= 0 ? 1 : (docP - anchors[k]) / span;`,
      `          t = chs[k].progress + (chs[k + 1].progress - chs[k].progress) * u;`,
      `          break;`,
      `        }`,
      `      }`,
      `    }`,
      `    return { t, activeIdx };`,
      `  }`,
      `  function tick(now) {`,
      `    if (!running) return;`,
      `    const reduced = isReduced();`,
      `    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);`,
      `    const st = s.mode === 'scroll' ? getSectionState(max) : null;`,
      `    const t = st ? st.t : (reduced ? 0 : ((now - start) / 1000 / s.duration) % 1);`,
      `    currentT = t;`,
      `    const activeIdx = st ? st.activeIdx : undefined;`,
      `    draw(s, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `    if (s.mode === 'scroll' && typeof DimensionStory !== 'undefined' && s.story) {`,
      `      DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `    }`,
      `    if (s.mode !== 'scroll' && !reduced) {`,
      `      animId = requestAnimationFrame(tick);`,
      `    } else {`,
      `      animId = null;`,
      `    }`,
      `  }`,
      `  function onScroll() {`,
      `    if (s.mode === 'scroll') {`,
      `      const reduced = isReduced();`,
      `      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);`,
      `      const st = getSectionState(max);`,
      `      const t = st.t;`,
      `      currentT = t;`,
      `      draw(s, t, { reducedMotion: reduced, activeChapterIndex: st.activeIdx });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, t, { reducedMotion: reduced, activeChapterIndex: st.activeIdx });`,
      `      }`,
      `    }`,
      `  }`,
      `  function onResize() {`,
      `    const reduced = isReduced();`,
      `    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);`,
      `    if (s.mode === 'scroll') {`,
      `      const st = getSectionState(max);`,
      `      const t = st.t;`,
      `      currentT = t;`,
      `      draw(s, t, { reducedMotion: reduced, activeChapterIndex: st.activeIdx });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, t, { reducedMotion: reduced, activeChapterIndex: st.activeIdx });`,
      `      }`,
      `    } else {`,
      `      const t = (reduced ? 0 : currentT);`,
      `      draw(s, t, { reducedMotion: reduced });`,
      `    }`,
      `  }`,
      `  function onReducedChange() {`,
      `    const reduced = isReduced();`,
      `    if (s.mode !== 'scroll') {`,
      `      if (reduced) {`,
      `        if (animId) { cancelAnimationFrame(animId); animId = null; }`,
      `        currentT = 0;`,
      `        draw(s, 0, { reducedMotion: true });`,
      `      } else if (running && !animId) {`,
      `        start = performance.now() - (currentT * s.duration * 1000);`,
      `        animId = requestAnimationFrame(tick);`,
      `      }`,
      `    } else {`,
      `      onScroll();`,
      `    }`,
      `  }`,
      `  if (rmMq && typeof rmMq.addEventListener === 'function') rmMq.addEventListener('change', onReducedChange);`,
      `  if (s.mode === 'scroll') {`,
      `    window.addEventListener('scroll', onScroll, { passive: true });`,
      `    onScroll();`,
      `  } else {`,
      `    animId = requestAnimationFrame(tick);`,
      `  }`,
      `  window.addEventListener('resize', onResize, { passive: true });`,
      `  player = {`,
      `    draw,`,
      `    canvas: c,`,
      `    stop: () => { running = false; if (animId) { cancelAnimationFrame(animId); animId = null; } },`,
      `    destroy: () => {`,
      `      running = false;`,
      `      if (animId) { cancelAnimationFrame(animId); animId = null; }`,
      `      window.removeEventListener('scroll', onScroll);`,
      `      window.removeEventListener('resize', onResize);`,
      `      if (rmMq && typeof rmMq.removeEventListener === 'function') rmMq.removeEventListener('change', onReducedChange);`,
      `      if (draw && typeof draw.dispose === 'function') draw.dispose();`,
      `      try {`,
      `        const gl = c.getContext('webgl') || c.getContext('experimental-webgl');`,
      `        if (gl) {`,
      `          const ext = gl.getExtension('WEBGL_lose_context');`,
      `          if (ext && typeof ext.loseContext === 'function') ext.loseContext();`,
      `        }`,
      `      } catch (_) {}`,
      `    }`,
      `  };`,
      `  window.__dimensionPlayer = player;`,
      `} catch (e) {`,
      `  const fn = document.querySelector('p.footnote');`,
      `  if (fn) fn.textContent = e.message;`,
      `}`
    ].join('\n').replace(/\r\n?/g, '\n');

    const bodyTextColor = pickAccessibleBodyText(s.background);
    const styleBody = [
      `    body { margin: 0; background: ${s.background}; color: ${bodyTextColor}; font: 16px system-ui, -apple-system, sans-serif; -webkit-font-smoothing: antialiased; }`,
      '    .skip-link { position: absolute; top: -50px; left: 16px; background: #5eead4; color: #10101d; padding: 10px 16px; font-weight: 700; border-radius: 6px; z-index: 1000; text-decoration: none; transition: top .2s ease; }',
      `    .skip-link:focus { top: 16px; outline: 3px solid ${bodyTextColor}; outline-offset: 2px; }`,
      '    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }',
      `    main { height: ${mainHeight}; position: relative; }`,
      '    main[data-scroll="true"] { height: auto; min-height: 240vh; }',
      '    canvas { position: sticky; top: 0; width: 100%; height: 100vh; display: block; outline: none; }',
      '    canvas:focus-visible { outline: 2px solid #5eead4; outline-offset: -2px; }',
      '    p.footnote { position: fixed; bottom: 12px; left: 16px; max-width: calc(100vw - 32px); box-sizing: border-box; overflow-wrap: anywhere; word-break: break-word; font-size: 12px; color: #e6e0f5; background: rgba(16, 16, 29, 0.92); padding: 4px 10px; border-radius: 4px; z-index: 10; margin: 0; backdrop-filter: blur(4px); }',
      '    @media (prefers-reduced-motion: reduce) {',
      '      .story-card, .skip-link { transition: none !important; }',
      '    }',
      `    ${storyCSS}`
    ].join('\n').replace(/\r\n?/g, '\n');
    const csp = buildScriptCSP(scriptBody, styleBody);
    const html = [
      '<!doctype html>',
      '<html lang="en">',
      '<head>',
      '  <meta charset="utf-8">',
      '  <meta name="viewport" content="width=device-width, initial-scale=1">',
      `  <meta http-equiv="Content-Security-Policy" content="${csp}">`,
      `  <title>${title}</title>`,
      `  <style>${styleBody}</style>`,
      '</head>',
      '<body>',
      '  <a href="#main" class="skip-link">Skip to 3D scene</a>',
      `  <header class="sr-only"><h1>${title}</h1></header>`,
      `  <main id="main" role="main"${s.mode === 'scroll' ? ' data-scroll="true"' : ''}>`,
      `    <canvas role="img" aria-label="${canvasLabel}" tabindex="0"></canvas>`,
      `    ${storyOverlayHTML}`,
      '  </main>',
      `  <p class="footnote" role="note">${footnoteText}</p>`,
      `  <script>${scriptBody}</script>`,
      '</body>',
      '</html>'
    ].join('\n');

    return html;
  }

  /**
   * Generates a self-contained, offline-ready ECMAScript Module (ESM).
   * Exports the sanitized scene object and a createDimensionPlayer factory.
   */
  function exportESM(scene, options = {}) {
    const s = validateExportScene(scene);
    const engines = getEngineSources();
    const curveEngine = engines.curves ? `const DimensionCurves = (${engines.curves})();` : '';
    const storyEngine = engines.story ? `const DimensionStory = (${engines.story})();` : '';
    const factoryEngine = engines.factory ? `const DimensionFactory = (${engines.factory});` : '';

    const exportSceneObj = s.mode === 'scroll' ? s : (({ story, ...rest }) => rest)(s);
    const sceneDataJSON = safeScriptJSON(exportSceneObj);

    const esmSource = [
      '// Zephyr Dimension - Offline ECMAScript Module (ESM) Export',
      '// Self-contained 3D WebGL renderer and story player. Zero external dependencies.',
      '// License: MIT',
      '',
      curveEngine,
      storyEngine,
      factoryEngine,
      '',
      `export const scene = ${sceneDataJSON};`,
      '',
      '/** Sets up and starts an offline interactive player on the given HTML5 canvas. */',
      'export function createDimensionPlayer(canvas, options = {}) {',
      '  if (!canvas) throw new Error("A valid HTML5 canvas element is required.");',
      '  const s = options.scene || scene;',
      '  const C = (typeof DimensionFactory === "function") ? DimensionFactory() : ((typeof globalThis !== "undefined" && globalThis.DimensionCore) || (typeof DimensionCore !== "undefined" ? DimensionCore : null));',
      '  if (!C) throw new Error("Dimension engine core is unavailable.");',
      '  const rmMq = (typeof matchMedia === "function") ? matchMedia("(prefers-reduced-motion: reduce)") : null;',
      '  const getReduced = () => options.reducedMotion !== undefined',
      '    ? Boolean(options.reducedMotion)',
      '    : Boolean(rmMq ? rmMq.matches : (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches));',
      '',
      '  const draw = C.renderer(canvas);',
      '  let running = options.autoPlay !== false;',
      '  let progress = 0;',
      '  let animId = null;',
      '  let startTime = performance.now();',
      '  let isDestroyed = false;',
      '  let manualSeekActive = false;',
      '',
      '  function getEsmSectionProgress(overlay, fallbackMax) {',
      '    const scY = (typeof window !== "undefined" && typeof window.scrollY === "number" && Number.isFinite(window.scrollY)) ? window.scrollY : 0;',
      '    const maxAbs = Math.max(0, fallbackMax);',
      '    const lin = maxAbs > 0 ? Math.max(0, Math.min(1, scY / maxAbs)) : 0;',
      '    const chs = s.story && Array.isArray(s.story.chapters) ? s.story.chapters : null;',
      '    const secs = (overlay && typeof overlay.querySelectorAll === "function") ? overlay.querySelectorAll(".story-chapter-section") : [];',
      '    if (!chs || chs.length < 2 || secs.length !== chs.length || typeof secs[0].getBoundingClientRect !== "function") return { progress: lin, activeIdx: undefined };',
      '    const r0 = secs[0].getBoundingClientRect();',
      '    if (!r0 || !(r0.height > 0)) return { progress: lin, activeIdx: undefined };',
      '    const rLast = secs[secs.length - 1].getBoundingClientRect();',
      '    const docTop0 = scY + r0.top;',
      '    const docBotLast = scY + rLast.bottom;',
      '    const p0 = docTop0 + Math.min(40, r0.height * 0.5);',
      '    const p1 = Math.max(p0, docBotLast - Math.min(40, rLast.height * 0.5));',
      '    const docP = p0 + lin * (p1 - p0);',
      '    let activeIdx;',
      '    if (scY <= 1) activeIdx = 0;',
      '    else if (maxAbs > 0 && scY >= maxAbs - 1) activeIdx = secs.length - 1;',
      '    else {',
      '      for (let si = 0; si < secs.length; si++) { const sr = secs[si].getBoundingClientRect(); if (scY + sr.top <= docP && scY + sr.bottom > docP) { activeIdx = si; break; } }',
      '      if (activeIdx === undefined) activeIdx = docP < docTop0 ? 0 : (docP >= docBotLast ? secs.length - 1 : 0);',
      '    }',
      '    const anchors = new Array(secs.length); anchors[0] = p0;',
      '    for (let k = 1; k < secs.length - 1; k++) { anchors[k] = Math.max(anchors[k - 1], Math.min(p1, scY + secs[k].getBoundingClientRect().top)); }',
      '    anchors[secs.length - 1] = p1;',
      '    let mapped = chs[chs.length - 1].progress;',
      '    if (docP <= anchors[0]) mapped = chs[0].progress;',
      '    else if (docP < anchors[anchors.length - 1]) {',
      '      for (let k = 0; k < anchors.length - 1; k++) { if (docP <= anchors[k + 1]) { const sp = anchors[k + 1] - anchors[k]; mapped = chs[k].progress + (chs[k + 1].progress - chs[k].progress) * (sp <= 0 ? 1 : (docP - anchors[k]) / sp); break; } }',
      '    }',
      '    return { progress: mapped, activeIdx };',
      '  }',
      '',
      '  function renderLoop(now) {',
      '    if (isDestroyed || !running) return;',
      '    const reducedMotion = getReduced();',
      '    const overlay = options.storyOverlay || (typeof document !== "undefined" ? document.querySelector(".story-overlay") : null);',
      '    let esmActiveIdx = undefined;',
      '    if (s.mode === "scroll") {',
      '      const docH = (typeof document !== "undefined" && document.documentElement) ? document.documentElement.scrollHeight : window.innerHeight * 2.4;',
      '      const max = Math.max(1, docH - (typeof window !== "undefined" ? window.innerHeight : 720));',
      '      const res = getEsmSectionProgress(overlay, max);',
      '      progress = res.progress; esmActiveIdx = res.activeIdx;',
      '    } else {',
      '      progress = reducedMotion ? 0 : (((now - startTime) / 1000) / s.duration) % 1;',
      '    }',
      '    draw(s, progress, { reducedMotion, activeChapterIndex: esmActiveIdx });',
      '    if (typeof options.onFrame === "function") options.onFrame(progress);',
      '    if (s.mode === "scroll") {',
      '      if (overlay && typeof DimensionStory !== "undefined" && s.story) {',
      '        DimensionStory.syncStoryDOM(overlay, s.story, progress, { reducedMotion, activeChapterIndex: esmActiveIdx });',
      '      }',
      '    }',
      '    if (s.mode !== "scroll" && !reducedMotion) {',
      '      animId = requestAnimationFrame(renderLoop);',
      '    } else {',
      '      animId = null;',
      '    }',
      '  }',
      '',
      '  function handleScroll() {',
      '    if (isDestroyed || s.mode !== "scroll") return;',
      '    manualSeekActive = false;',
      '    const reducedMotion = getReduced();',
      '    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);',
      '    const overlay = options.storyOverlay || document.querySelector(".story-overlay");',
      '    const res = getEsmSectionProgress(overlay, max);',
      '    progress = res.progress;',
      '    draw(s, progress, { reducedMotion, activeChapterIndex: res.activeIdx });',
      '    if (overlay && typeof DimensionStory !== "undefined" && s.story) {',
      '      DimensionStory.syncStoryDOM(overlay, s.story, progress, { reducedMotion, activeChapterIndex: res.activeIdx });',
      '    }',
      '    if (typeof options.onFrame === "function") options.onFrame(progress);',
      '  }',
      '',
      '  function handleResize() {',
      '    if (isDestroyed) return;',
      '    const reducedMotion = getReduced();',
      '    if (s.mode === "scroll" && manualSeekActive) {',
      '      const seekIdx = (typeof DimensionStory !== "undefined" && s.story) ? DimensionStory.sampleCamera(s.story, progress, { reducedMotion }).activeChapterIndex : undefined;',
      '      draw(s, progress, { reducedMotion, activeChapterIndex: seekIdx });',
      '      const overlay = options.storyOverlay || (typeof document !== "undefined" ? document.querySelector(".story-overlay") : null);',
      '      if (overlay && typeof DimensionStory !== "undefined" && s.story) {',
      '        DimensionStory.syncStoryDOM(overlay, s.story, progress, { reducedMotion, activeChapterIndex: seekIdx });',
      '      }',
      '    } else if (s.mode === "scroll" && typeof document !== "undefined" && document.documentElement) {',
      '      handleScroll();',
      '    } else {',
      '      draw(s, progress, { reducedMotion });',
      '    }',
      '  }',
      '',
      '  function handleReducedChange() {',
      '    if (isDestroyed) return;',
      '    const reducedMotion = getReduced();',
      '    if (s.mode !== "scroll") {',
      '      if (reducedMotion) {',
      '        if (animId) { cancelAnimationFrame(animId); animId = null; }',
      '        progress = 0;',
      '        draw(s, 0, { reducedMotion: true });',
      '      } else if (running && !animId) {',
      '        startTime = performance.now() - (progress * s.duration * 1000);',
      '        animId = requestAnimationFrame(renderLoop);',
      '      }',
      '    } else {',
      '      handleScroll();',
      '    }',
      '  }',
      '',
      '  if (typeof window !== "undefined") {',
      '    if (rmMq && typeof rmMq.addEventListener === "function") rmMq.addEventListener("change", handleReducedChange);',
      '    if (s.mode === "scroll") {',
      '      window.addEventListener("scroll", handleScroll, { passive: true });',
      '      handleScroll();',
      '    } else if (running) {',
      '      animId = requestAnimationFrame(renderLoop);',
      '    }',
      '    window.addEventListener("resize", handleResize, { passive: true });',
      '  } else {',
      '    draw(s, 0, { reducedMotion: getReduced() });',
      '  }',
      '',
      '  return {',
      '    play() {',
      '      if (isDestroyed || running) return;',
      '      const reducedMotion = getReduced();',
      '      running = true;',
      '      startTime = performance.now() - (progress * s.duration * 1000);',
      '      if (s.mode !== "scroll" && !reducedMotion) {',
      '        animId = requestAnimationFrame(renderLoop);',
      '      }',
      '    },',
      '    pause() {',
      '      running = false;',
      '      if (animId) { cancelAnimationFrame(animId); animId = null; }',
      '    },',
      '    seek(t) {',
      '      if (isDestroyed) return;',
      '      manualSeekActive = true;',
      '      progress = Math.max(0, Math.min(1, Number(t) || 0));',
      '      const reducedMotion = getReduced();',
      '      const seekIdx = (s.mode === "scroll" && typeof DimensionStory !== "undefined" && s.story) ? DimensionStory.sampleCamera(s.story, progress, { reducedMotion }).activeChapterIndex : undefined;',
      '      draw(s, progress, { reducedMotion, activeChapterIndex: seekIdx });',
      '      const overlay = options.storyOverlay || (typeof document !== "undefined" ? document.querySelector(".story-overlay") : null);',
      '      if (s.mode === "scroll" && overlay && typeof DimensionStory !== "undefined" && s.story) {',
      '        DimensionStory.syncStoryDOM(overlay, s.story, progress, { reducedMotion, activeChapterIndex: seekIdx });',
      '      }',
      '      if (typeof options.onFrame === "function") options.onFrame(progress);',
      '    },',
      '    draw(t, renderOptions = {}) {',
      '      if (isDestroyed) return;',
      '      const p = t !== undefined ? Math.max(0, Math.min(1, Number(t) || 0)) : progress;',
      '      draw(s, p, { reducedMotion: getReduced(), ...renderOptions });',
      '    },',
      '    getProgress() { return progress; },',
      '    getCanvas() { return canvas; },',
      '    destroy() {',
      '      if (isDestroyed) return;',
      '      isDestroyed = true;',
      '      running = false;',
      '      if (animId) { cancelAnimationFrame(animId); animId = null; }',
      '      if (typeof window !== "undefined") {',
      '        window.removeEventListener("scroll", handleScroll);',
      '        window.removeEventListener("resize", handleResize);',
      '      }',
      '      if (rmMq && typeof rmMq.removeEventListener === "function") rmMq.removeEventListener("change", handleReducedChange);',
      '      if (draw && typeof draw.dispose === "function") draw.dispose();',
      '      try {',
      '        const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");',
      '        if (gl) {',
      '          const ext = gl.getExtension("WEBGL_lose_context");',
      '          if (ext && typeof ext.loseContext === "function") ext.loseContext();',
      '        }',
      '      } catch (_) {}',
      '    }',
      '  };',
      '}',
      '',
      'export default createDimensionPlayer;'
    ].join('\n');

    return esmSource;
  }

  /**
   * Generates an HTML document that embeds the ESM export script via <script type="module">.
   */
  function exportESMHTML(scene, options = {}) {
    const s = validateExportScene(scene);
    const title = escapeHTML(String(options.title || 'Dimension ESM Experience').slice(0, 160));
    const canvasLabel = escapeHTML(String(options.canvasLabel || 'Interactive 3D animated scene').slice(0, 160));
    const footnoteText = escapeHTML(
      String(options.footnote || (s.mode === 'scroll' ? 'Scroll to explore story chapters' : 'Made with Zephyr Dimension (ESM)')).slice(0, 200)
    );

    let storyOverlayHTML = '';
    let storyCSS = '';
    const Story = getStory();
    if (s.mode === 'scroll' && s.story && Story) {
      storyOverlayHTML = Story.buildStoryOverlay(s.story);
      storyCSS = Story.buildStoryCSS(s.story);
    }

    const exportSceneObj = s.mode === 'scroll' ? s : (({ story, ...rest }) => rest)(s);
    const esmCode = exportESM(exportSceneObj, options);
    const mainHeight = s.mode === 'scroll' ? '240vh' : '100vh';

    const runner = [
      esmCode,
      '',
      '// Mount player to canvas',
      'const canvas = document.querySelector("canvas");',
      'if (canvas) {',
      '  const player = createDimensionPlayer(canvas);',
      '  window.__dimensionPlayer = player;',
      '}',
      'window.createDimensionPlayer = createDimensionPlayer;',
      'window.__createDimensionPlayer = createDimensionPlayer;',
      'window.__dimensionScene = scene;',
      'window.scene = scene;'
    ].join('\n').replace(/\r\n?/g, '\n');

    const bodyTextColorEsm = pickAccessibleBodyText(s.background);
    const styleBodyEsm = [
      `    body { margin: 0; background: ${s.background}; color: ${bodyTextColorEsm}; font: 16px system-ui, -apple-system, sans-serif; }`,
      '    .skip-link { position: absolute; top: -50px; left: 16px; background: #5eead4; color: #10101d; padding: 10px 16px; font-weight: 700; border-radius: 6px; z-index: 1000; text-decoration: none; transition: top .2s ease; }',
      `    .skip-link:focus { top: 16px; outline: 3px solid ${bodyTextColorEsm}; outline-offset: 2px; }`,
      '    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }',
      `    main { height: ${mainHeight}; position: relative; }`,
      '    main[data-scroll="true"] { height: auto; min-height: 240vh; }',
      '    canvas { position: sticky; top: 0; width: 100%; height: 100vh; display: block; outline: none; }',
      '    canvas:focus-visible { outline: 2px solid #5eead4; outline-offset: -2px; }',
      '    p.footnote { position: fixed; bottom: 12px; left: 16px; max-width: calc(100vw - 32px); box-sizing: border-box; overflow-wrap: anywhere; word-break: break-word; font-size: 12px; color: #e6e0f5; background: rgba(16, 16, 29, 0.92); padding: 4px 10px; border-radius: 4px; z-index: 10; margin: 0; backdrop-filter: blur(4px); }',
      '    @media (prefers-reduced-motion: reduce) { .story-card, .skip-link { transition: none !important; } }',
      `    ${storyCSS}`
    ].join('\n').replace(/\r\n?/g, '\n');
    const csp = buildScriptCSP(runner, styleBodyEsm);
    const html = [
      '<!doctype html>',
      '<html lang="en">',
      '<head>',
      '  <meta charset="utf-8">',
      '  <meta name="viewport" content="width=device-width, initial-scale=1">',
      `  <meta http-equiv="Content-Security-Policy" content="${csp}">`,
      `  <title>${title}</title>`,
      `  <style>${styleBodyEsm}</style>`,
      '</head>',
      '<body>',
      '  <a href="#main" class="skip-link">Skip to 3D scene</a>',
      `  <header class="sr-only"><h1>${title}</h1></header>`,
      `  <main id="main" role="main"${s.mode === 'scroll' ? ' data-scroll="true"' : ''}>`,
      `    <canvas role="img" aria-label="${canvasLabel}" tabindex="0"></canvas>`,
      `    ${storyOverlayHTML}`,
      '  </main>',
      `  <p class="footnote" role="note">${footnoteText}</p>`,
      `  <script type="module">${runner}</script>`,
      '</body>',
      '</html>'
    ].join('\n');

    return html;
  }

  /**
   * Deterministic WCAG 2.1 AA and Axe-equivalent accessibility auditor.
   * Audits semantic landmarks, headings, canvas name/role, skip links, and color contrast.
   */
  function auditAccessibility(htmlString) {
    const trimAsciiWs = (str) => {
      let a = 0, b = str.length;
      while (a < b && str.charCodeAt(a) <= 32) a++;
      while (b > a && str.charCodeAt(b - 1) <= 32) b--;
      return (a === 0 && b === str.length) ? str : str.slice(a, b);
    };
    const scanHtml = (src) => {
      const tags = new Map();
      const styles = [];
      let titleText = null;
      const len = src.length;
      const lower = src.toLowerCase();
      let i = 0;
      const pushTag = (name, attrs) => {
        let list = tags.get(name);
        if (!list) { list = []; tags.set(name, list); }
        list.push(attrs);
      };
      const isNameBound = (ch) => Number.isNaN(ch) || ch <= 32 || ch === 62 || ch === 47;
      while (i < len) {
        const lt = src.indexOf('<', i);
        if (lt < 0) break;
        if (src.startsWith('<!--', lt)) {
          const ce = src.indexOf('-->', lt + 4);
          i = ce >= 0 ? ce + 3 : len;
          continue;
        }
        const nc = src.charCodeAt(lt + 1);
        if (nc === 33 || nc === 63 || nc === 47) {
          const gt = src.indexOf('>', lt + 2);
          i = gt >= 0 ? gt + 1 : len;
          continue;
        }
        let p = lt + 1;
        while (p < len && !isNameBound(src.charCodeAt(p))) p++;
        const tagName = lower.slice(lt + 1, p);
        if (!tagName) { i = lt + 1; continue; }
        const attrs = Object.create(null);
        while (p < len) {
          while (p < len && src.charCodeAt(p) <= 32) p++;
          if (p >= len) break;
          const ch = src.charCodeAt(p);
          if (ch === 62) { p++; break; }
          if (ch === 47) {
            p++;
            while (p < len && src.charCodeAt(p) !== 62) p++;
            if (p < len) p++;
            break;
          }
          const ks = p;
          while (p < len && src.charCodeAt(p) > 32 && src.charCodeAt(p) !== 61 && src.charCodeAt(p) !== 62 && src.charCodeAt(p) !== 47) p++;
          const attrName = lower.slice(ks, p);
          while (p < len && src.charCodeAt(p) <= 32) p++;
          let val = '';
          if (p < len && src.charCodeAt(p) === 61) {
            p++;
            while (p < len && src.charCodeAt(p) <= 32) p++;
            if (p < len && (src.charCodeAt(p) === 34 || src.charCodeAt(p) === 39)) {
              const q = src.charCodeAt(p++);
              const vs = p;
              while (p < len && src.charCodeAt(p) !== q) p++;
              val = src.slice(vs, p);
              if (p < len) p++;
            } else {
              const vs = p;
              while (p < len && src.charCodeAt(p) > 32 && src.charCodeAt(p) !== 62) p++;
              val = src.slice(vs, p);
            }
          }
          if (attrName && !Object.prototype.hasOwnProperty.call(attrs, attrName)) attrs[attrName] = val;
        }
        pushTag(tagName, attrs);
        if (tagName === 'script' || tagName === 'style' || tagName === 'title') {
          const closeNeedle = '</' + tagName;
          let sFrom = p;
          let closeIdx = -1;
          let closeEnd = len;
          while (sFrom < len) {
            const cand = lower.indexOf(closeNeedle, sFrom);
            if (cand < 0) break;
            const afterC = lower.charCodeAt(cand + closeNeedle.length);
            if (isNameBound(afterC)) {
              closeIdx = cand;
              const gt = src.indexOf('>', cand + closeNeedle.length);
              closeEnd = gt >= 0 ? gt + 1 : len;
              break;
            }
            sFrom = cand + closeNeedle.length;
          }
          if (closeIdx >= 0) {
            const rawInner = src.slice(p, closeIdx);
            if (tagName === 'style') styles.push(rawInner);
            else if (tagName === 'title' && titleText === null) titleText = rawInner;
            i = closeEnd;
          } else {
            i = len;
          }
        } else {
          i = p;
        }
      }
      return { tags, styles, titleText };
    };

    const parsedDoc = scanHtml(htmlString);
    const getTags = (name) => parsedDoc.tags.get(name) || [];
    const findings = [];

    // 1. DOCTYPE and HTML lang
    if (!/<!doctype\s+html>/i.test(htmlString)) {
      findings.push({ rule: 'document-doctype', message: 'Missing <!doctype html>' });
    }
    const hasLang = getTags('html').some(a => typeof a.lang === 'string' && /^[a-z]{2}(-[a-z0-9]+)?$/i.test(trimAsciiWs(a.lang)));
    if (!hasLang) {
      findings.push({ rule: 'html-has-lang', message: 'Missing valid lang attribute on <html>' });
    }

    // 2. Viewport and Title
    const metaTags = getTags('meta');
    if (!metaTags.some(a => (a.name || '').toLowerCase() === 'viewport')) {
      findings.push({ rule: 'viewport-meta', message: 'Missing viewport meta tag' });
    }
    const titleMatch = parsedDoc.titleText !== null ? [parsedDoc.titleText, parsedDoc.titleText] : null;
    if (!titleMatch || !titleMatch[1].trim()) {
      findings.push({ rule: 'document-title', message: 'Missing or empty <title>' });
    }

    // 3. Skip link
    const hasSkipLink = getTags('a').some(a => a.href === '#main' && /\bskip-link\b/i.test(a.class || ''));
    if (!hasSkipLink) {
      findings.push({ rule: 'bypass-skip-link', message: 'Missing keyboard skip-link to #main' });
    }

    // 4. Landmarks
    const hasMain = getTags('main').some(a => a.id === 'main');
    if (!hasMain) {
      findings.push({ rule: 'landmark-main', message: 'Missing main landmark with id="main"' });
    }

    // 5. Canvas accessible name and role
    const hasCanvas = getTags('canvas').some(a => (a.role || '').toLowerCase() === 'img' && typeof a['aria-label'] === 'string' && trimAsciiWs(a['aria-label']).length > 0);
    if (!hasCanvas) {
      findings.push({ rule: 'canvas-accessible-name', message: 'Canvas must have role="img" and non-empty aria-label' });
    }

    // 6. Heading hierarchy
    if (getTags('h1').length === 0) {
      findings.push({ rule: 'heading-order-h1', message: 'Document must contain at least one <h1>' });
    }

    // 7. CSP presence
    if (!metaTags.some(a => (a['http-equiv'] || '').toLowerCase() === 'content-security-policy')) {
      findings.push({ rule: 'security-csp', message: 'Missing Content-Security-Policy meta tag' });
    }

    // 8. Zero external network requests
    if (/https?:\/\//i.test(htmlString)) {
      findings.push({ rule: 'offline-zero-external', message: 'Document contains prohibited external http(s) URLs' });
    }

    // 9. Zero-ReDoS string-aware CSS parser, !important cascade, @media groups, real selector matching, memoized var(), uniform CSS Color 4
    const cssAll = parsedDoc.styles.join('\n');
    if (cssAll.length > 0) {
      const stripCssComments = (src) => {
        let out = '';
        let i = 0, quote = 0, segStart = 0;
        while (i < src.length) {
          const ch = src.charCodeAt(i);
          if (quote) {
            if (ch === 92) { i += 2; continue; }
            if (ch === quote) quote = 0;
            i++;
            continue;
          }
          if (ch === 34 || ch === 39) { quote = ch; i++; continue; }
          if (ch === 47 && src.charCodeAt(i + 1) === 42) {
            out += src.slice(segStart, i);
            const ce = src.indexOf('*/', i + 2);
            i = ce >= 0 ? ce + 2 : src.length;
            segStart = i;
            continue;
          }
          i++;
        }
        return out + src.slice(segStart);
      };
      const stripTrailingImportant = (raw) => {
        const s0 = trimAsciiWs(raw);
        let e = s0.length;
        const low = s0.toLowerCase();
        if (e >= 9 && low.endsWith('important')) {
          let p = e - 9;
          while (p > 0 && s0.charCodeAt(p - 1) <= 32) p--;
          if (p > 0 && s0.charCodeAt(p - 1) === 33) {
            return { value: trimAsciiWs(s0.slice(0, p - 1)), important: true };
          }
        }
        return { value: s0, important: false };
      };
      const parseDecls = (bodyStr) => {
        const out = Object.create(null);
        let i = 0, start = 0, quote = 0, paren = 0;
        const commit = (seg) => {
          const ci = seg.indexOf(':');
          if (ci < 0) return;
          const rawKey = trimAsciiWs(seg.slice(0, ci));
          if (!rawKey) return;
          const key = rawKey.startsWith('--') ? rawKey : rawKey.toLowerCase();
          const parsed = stripTrailingImportant(seg.slice(ci + 1));
          const slot = (key === 'background' || key === 'background-color') ? 'bg' : key;
          const prev = out[slot];
          if (!prev || !prev.important || parsed.important) {
            out[slot] = parsed;
          }
        };
        while (i < bodyStr.length) {
          const ch = bodyStr.charCodeAt(i);
          if (quote) {
            if (ch === 92) { i += 2; continue; }
            if (ch === quote) quote = 0;
          } else if (ch === 34 || ch === 39) {
            quote = ch;
          } else if (ch === 40) {
            paren++;
          } else if (ch === 41 && paren > 0) {
            paren--;
          } else if (ch === 59 && paren === 0) {
            commit(bodyStr.slice(start, i));
            start = i + 1;
          }
          i++;
        }
        if (start < bodyStr.length) commit(bodyStr.slice(start));
        return out;
      };
      const splitTopLevel = (str, sepCode) => {
        const res = [];
        let start = 0, quote = 0, paren = 0, bracket = 0;
        for (let i = 0; i < str.length; i++) {
          const ch = str.charCodeAt(i);
          if (quote) {
            if (ch === 92) { i++; continue; }
            if (ch === quote) quote = 0;
          } else if (ch === 34 || ch === 39) quote = ch;
          else if (ch === 40) paren++;
          else if (ch === 41 && paren > 0) paren--;
          else if (ch === 91) bracket++;
          else if (ch === 93 && bracket > 0) bracket--;
          else if (ch === sepCode && paren === 0 && bracket === 0) {
            res.push(str.slice(start, i));
            start = i + 1;
          }
        }
        res.push(str.slice(start));
        return res;
      };
      const parseRules = (src, outRules, condGroups) => {
        let i = 0;
        while (i < src.length) {
          let ob = -1, quote = 0;
          for (let p = i; p < src.length; p++) {
            const ch = src.charCodeAt(p);
            if (quote) {
              if (ch === 92) { p++; continue; }
              if (ch === quote) quote = 0;
            } else if (ch === 34 || ch === 39) quote = ch;
            else if (ch === 123) { ob = p; break; }
          }
          if (ob < 0) break;
          const header = trimAsciiWs(src.slice(i, ob));
          let depth = 1, j = ob + 1;
          quote = 0;
          while (j < src.length && depth > 0) {
            const ch = src.charCodeAt(j);
            if (quote) {
              if (ch === 92) { j += 2; continue; }
              if (ch === quote) quote = 0;
            } else if (ch === 34 || ch === 39) quote = ch;
            else if (ch === 123) depth++;
            else if (ch === 125) depth--;
            j++;
          }
          const inner = src.slice(ob + 1, depth === 0 ? j - 1 : j);
          i = j;
          if (!header) continue;
          if (header.startsWith('@')) {
            const hLowAt = header.toLowerCase();
            if (hLowAt.startsWith('@media') || hLowAt.startsWith('@supports') || hLowAt.startsWith('@layer') || hLowAt.startsWith('@container') || hLowAt.startsWith('@scope')) {
              const gRules = [];
              parseRules(inner, gRules, condGroups);
              if (gRules.some(r => Object.keys(r.decls).some(k => k === 'color' || k === 'bg' || k.startsWith('--')))) {
                condGroups.push({ header, rules: gRules });
              }
            }
            continue;
          }
          const decls = parseDecls(inner);
          for (const rawSel of splitTopLevel(header, 44)) {
            const sel = trimAsciiWs(rawSel);
            if (sel) outRules.push({ selector: sel, decls });
          }
        }
      };
      const baseRules = [];
      const condGroups = [];
      parseRules(stripCssComments(cssAll), baseRules, condGroups);

      // Virtual element descriptors for exported DOM targets
      const mkEl = (tag, id, classes, attrs, parent) => ({
        tag, id: id || '', classes: new Set(classes || []), attrs: attrs || Object.create(null), parent: parent || null, siblings: []
      });
      const elHtml = mkEl('html', '', [], {}, null);
      const elBody = mkEl('body', '', [], {}, elHtml);
      const elFootnote = mkEl('p', '', ['footnote'], { role: 'note' }, elBody);
      const elHeader = mkEl('header', '', ['site-header'], { role: 'banner' }, elBody);
      const elBrand = mkEl('div', '', ['brand'], {}, elHeader);
      const elHdrBadge = mkEl('span', '', ['badge'], {}, elBrand);
      const elNav = mkEl('nav', '', [], {}, elHeader);
      const elNavA = mkEl('a', '', [], { href: '#main' }, elNav);
      const elMain = mkEl('main', 'main', [], { role: 'main' }, elBody);
      const elHero = mkEl('div', '', ['hero-banner'], {}, elMain);
      const elHeroH1 = mkEl('h1', '', [], {}, elHero);
      const elHeroP = mkEl('p', '', [], {}, elHero);
      const elOverlay = mkEl('div', '', ['story-overlay'], {}, elMain);
      const elSection = mkEl('section', '', ['story-chapter-section'], {}, elOverlay);
      const elCard = mkEl('div', '', ['story-card'], { tabindex: '0' }, elSection);
      const elCardBadge = mkEl('span', '', ['story-badge'], {}, elCard);
      const elCardH2 = mkEl('h2', '', [], {}, elCard);
      const elCardP = mkEl('p', '', [], {}, elCard);
      const elStageNav = mkEl('div', '', ['stage-nav'], { role: 'toolbar' }, elBody);
      const elStageBtn = mkEl('button', '', ['stage-btn'], { type: 'button' }, elStageNav);
      const elStageBtnAct = mkEl('button', '', ['stage-btn', 'active'], { type: 'button', 'aria-current': 'step' }, elStageNav);
      const elSpecs = mkEl('section', 'specs', ['specs-section'], {}, elBody);
      const elSpecsCont = mkEl('div', '', ['specs-container'], {}, elSpecs);
      const elSpecsGrid = mkEl('div', '', ['specs-grid'], {}, elSpecsCont);
      const elSpecCard = mkEl('div', '', ['spec-card'], {}, elSpecsGrid);
      const elSpecLabel = mkEl('div', '', ['label'], {}, elSpecCard);
      const elSpecVal = mkEl('div', '', ['val'], {}, elSpecCard);
      const elFooter = mkEl('footer', '', [], { role: 'contentinfo' }, elBody);

      const matchCompound = (comp, el) => {
        if (!comp) return false;
        let p = 0;
        const len = comp.length;
        while (p < len) {
          const ch = comp.charCodeAt(p);
          if (ch === 42) { p++; continue; }
          if (ch === 46) {
            const s = ++p;
            while (p < len && /[a-z0-9_-]/i.test(comp[p])) p++;
            const cls = comp.slice(s, p).toLowerCase();
            if (!cls || !el.classes.has(cls)) return false;
          } else if (ch === 35) {
            const s = ++p;
            while (p < len && /[a-z0-9_-]/i.test(comp[p])) p++;
            const idv = comp.slice(s, p).toLowerCase();
            if (!idv || el.id.toLowerCase() !== idv) return false;
          } else if (ch === 91) {
            const end = comp.indexOf(']', p + 1);
            if (end < 0) return false;
            const inner = trimAsciiWs(comp.slice(p + 1, end));
            p = end + 1;
            const eq = inner.indexOf('=');
            if (eq < 0) {
              if (!Object.prototype.hasOwnProperty.call(el.attrs, inner.toLowerCase())) return false;
            } else {
              const an = trimAsciiWs(inner.slice(0, eq)).toLowerCase();
              let av = trimAsciiWs(inner.slice(eq + 1));
              if ((av.startsWith('"') && av.endsWith('"')) || (av.startsWith("'") && av.endsWith("'"))) av = av.slice(1, -1);
              if (el.attrs[an] !== av) return false;
            }
          } else if (ch === 58) {
            if (comp.slice(p).toLowerCase().startsWith(':root')) {
              if (el !== elHtml) return false;
              p += 5;
            } else if (comp.slice(p).toLowerCase().startsWith(':not(')) {
              let d = 1, k = p + 5;
              while (k < len && d > 0) { if (comp[k] === '(') d++; else if (comp[k] === ')') d--; k++; }
              const neg = trimAsciiWs(comp.slice(p + 5, d === 0 ? k - 1 : k));
              p = k;
              if (splitTopLevel(neg, 44).some(ns => selectorMatches(trimAsciiWs(ns), el))) return false;
            } else {
              return false;
            }
          } else if (/[a-z0-9-]/i.test(comp[p])) {
            const s = p;
            while (p < len && /[a-z0-9-]/i.test(comp[p])) p++;
            const tg = comp.slice(s, p).toLowerCase();
            if (el.tag !== tg) return false;
          } else {
            return false;
          }
        }
        return true;
      };
      const tokenizeSelector = (sel) => {
        const toks = [];
        let i = 0, len = sel.length;
        while (i < len) {
          while (i < len && sel.charCodeAt(i) <= 32) i++;
          if (i >= len) break;
          const c = sel[i];
          if (c === '>' || c === '+' || c === '~') {
            toks.push({ comb: c });
            i++;
            continue;
          }
          const s = i;
          let paren = 0, bracket = 0, quote = 0;
          while (i < len) {
            const ch = sel.charCodeAt(i);
            if (quote) { if (ch === quote) quote = 0; }
            else if (ch === 34 || ch === 39) quote = ch;
            else if (ch === 40) paren++;
            else if (ch === 41 && paren > 0) paren--;
            else if (ch === 91) bracket++;
            else if (ch === 93 && bracket > 0) bracket--;
            else if (paren === 0 && bracket === 0 && (ch <= 32 || ch === 62 || ch === 43 || ch === 126)) break;
            i++;
          }
          toks.push({ comp: sel.slice(s, i) });
          let sawWs = false;
          while (i < len && sel.charCodeAt(i) <= 32) { sawWs = true; i++; }
          if (sawWs && i < len && sel[i] !== '>' && sel[i] !== '+' && sel[i] !== '~') {
            toks.push({ comb: ' ' });
          }
        }
        return toks;
      };
      const selectorMatches = (sel, el) => {
        const toks = tokenizeSelector(sel);
        if (!toks.length || toks[toks.length - 1].comb) return false;
        const rec = (ti, node) => {
          if (!node || !matchCompound(toks[ti].comp, node)) return false;
          if (ti === 0) return true;
          const comb = toks[ti - 1].comb;
          if (comb === '>') return rec(ti - 2, node.parent);
          if (comb === ' ') {
            let cur = node.parent;
            while (cur) { if (rec(ti - 2, cur)) return true; cur = cur.parent; }
            return false;
          }
          if (comb === '+' || comb === '~') return false;
          return false;
        };
        return rec(toks.length - 1, el);
      };

      const mergeCascade = (target, decls) => {
        for (const [k, d] of Object.entries(decls)) {
          const prev = target[k];
          if (!prev || !prev.important || d.important) target[k] = d;
        }
      };
      const computeElStyle = (rules, el) => {
        const st = Object.create(null);
        for (const r of rules) {
          if (selectorMatches(r.selector, el)) mergeCascade(st, r.decls);
        }
        return st;
      };
      const parseVarCall = (val) => {
        if (!/^var\(/i.test(val)) return null;
        let depth = 0, commaIdx = -1;
        for (let k = 3; k < val.length; k++) {
          const ch = val.charCodeAt(k);
          if (ch === 40) depth++;
          else if (ch === 41) {
            depth--;
            if (depth === 0) {
              if (k !== val.length - 1) return null;
              return commaIdx >= 0
                ? { name: trimAsciiWs(val.slice(4, commaIdx)), fallback: trimAsciiWs(val.slice(commaIdx + 1, k)) }
                : { name: trimAsciiWs(val.slice(4, k)), fallback: null };
            }
          } else if (ch === 44 && depth === 1 && commaIdx < 0) {
            commaIdx = k;
          }
        }
        return null;
      };
      const strictNumRe = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
      const parseChannel = (tok, allowNone) => {
        if (allowNone && tok === 'none') return { v: 0, kind: 'none' };
        if (tok.endsWith('%')) {
          const numStr = tok.slice(0, -1);
          if (!strictNumRe.test(numStr)) return null;
          const n = Number(numStr);
          return Number.isFinite(n) ? { v: Math.max(0, Math.min(255, (n / 100) * 255)), kind: 'pct' } : null;
        }
        if (!strictNumRe.test(tok)) return null;
        const n = Number(tok);
        return Number.isFinite(n) ? { v: Math.max(0, Math.min(255, n)), kind: 'num' } : null;
      };
      const parseAlpha = (tok, allowNone) => {
        if (allowNone && tok === 'none') return 0;
        const signedRe = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/;
        if (tok.endsWith('%')) {
          const numStr = tok.slice(0, -1);
          if (!signedRe.test(numStr)) return null;
          const n = Number(numStr);
          return Number.isFinite(n) ? Math.max(0, Math.min(1, n / 100)) : null;
        }
        if (!signedRe.test(tok)) return null;
        const n = Number(tok);
        return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : null;
      };
      const compositeOver = (fgRgba, bgRgb) => {
        const a = fgRgba[3];
        return [
          Math.round(fgRgba[0] * a + bgRgb[0] * (1 - a)),
          Math.round(fgRgba[1] * a + bgRgb[1] * (1 - a)),
          Math.round(fgRgba[2] * a + bgRgb[2] * (1 - a))
        ];
      };
      const toHex = rgb => '#' + rgb.map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');

      const auditRuleSet = (rules, ctxLabel) => {
        const rootVars = Object.create(null);
        for (const r of rules) {
          if (r.selector.toLowerCase() === ':root' || r.selector.toLowerCase() === 'html') {
            for (const [pk, pd] of Object.entries(r.decls)) {
              if (pk.startsWith('--')) {
                const prev = rootVars[pk];
                if (!prev || !prev.important || pd.important) rootVars[pk] = pd;
              }
            }
          }
        }
        const memo = new Map();
        const budget = { calls: 0, maxCalls: 512 };
        const makeResolver = (elStyle) => {
          const lookupVar = (name) => {
            if (Object.prototype.hasOwnProperty.call(elStyle, name)) return elStyle[name].value;
            if (Object.prototype.hasOwnProperty.call(rootVars, name)) return rootVars[name].value;
            return undefined;
          };
          const resolveRaw = (raw, seen = new Set(), hops = 0) => {
            if (!raw || ++budget.calls > budget.maxCalls) return null;
            const val = trimAsciiWs(raw);
            const vc = parseVarCall(val);
            if (!vc) return val;
            if (hops > 16) return null;
            const mk = seen.size === 0 ? (elStyle === rootVars ? 'R:' : 'L:') + vc.name + ':' + val : null;
            if (mk && memo.has(mk)) return memo.get(mk);
            if (seen.has(vc.name)) {
              return vc.fallback !== null ? resolveRaw(vc.fallback, seen, hops + 1) : null;
            }
            const nextSeen = new Set(seen);
            nextSeen.add(vc.name);
            const def = lookupVar(vc.name);
            let res = null;
            if (def !== undefined && def !== '') res = resolveRaw(def, nextSeen, hops + 1);
            if (res === null && vc.fallback !== null) res = resolveRaw(vc.fallback, seen, hops + 1);
            if (mk) memo.set(mk, res);
            return res;
          };
          return (raw) => {
            const val = resolveRaw(raw);
            if (!val) return null;
            const low = val.toLowerCase();
            if (low === 'transparent') return [0, 0, 0, 0];
            if (low === 'white') return [255, 255, 255, 1];
            if (low === 'black') return [0, 0, 0, 1];
            const hm = low.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
            if (hm) {
              let h = hm[1];
              if (h.length <= 4) h = h.split('').map(c => c + c).join('');
              const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
              const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
              return [r, g, b, a];
            }
            const fnM = low.match(/^rgba?\(([^()]*)\)$/);
            if (fnM) {
              const inner = trimAsciiWs(fnM[1]);
              const isComma = inner.includes(',');
              let rgbToks, alphaTok = null;
              if (isComma) {
                const parts = inner.split(',').map(trimAsciiWs);
                if (parts.length !== 3 && parts.length !== 4) return null;
                rgbToks = parts.slice(0, 3);
                if (parts.length === 4) alphaTok = parts[3];
              } else {
                const sp = inner.split('/');
                if (sp.length > 2) return null;
                rgbToks = trimAsciiWs(sp[0]).split(/\s+/);
                if (rgbToks.length !== 3) return null;
                if (sp.length === 2) alphaTok = trimAsciiWs(sp[1]);
              }
              const r = parseChannel(rgbToks[0], !isComma), g = parseChannel(rgbToks[1], !isComma), b = parseChannel(rgbToks[2], !isComma);
              const a = alphaTok !== null ? parseAlpha(alphaTok, !isComma) : 1;
              if (!r || !g || !b || a === null) return null;
              const kinds = [r.kind, g.kind, b.kind].filter(k => k !== 'none');
              if (kinds.length > 1 && !kinds.every(k => k === kinds[0])) return null;
              return [r.v, g.v, b.v, a];
            }
            return null;
          };
        };
        const styleOf = el => computeElStyle(rules, el);
        const resolveBgRgb = (el, parentRgb, label) => {
          const st = styleOf(el);
          if (!st.bg) return { rgb: parentRgb, valid: true, st };
          const parsed = makeResolver(st)(st.bg.value);
          if (!parsed) {
            findings.push({ rule: 'color-contrast', message: `${ctxLabel}Unparseable background color "${st.bg.value}" on ${label}` });
            return { rgb: null, valid: false, st };
          }
          return { rgb: compositeOver(parsed, parentRgb), valid: true, st };
        };
        const checkEl = (el, bgRgb, label, minRatio, ownBg = false) => {
          const st = styleOf(el);
          let effBg = bgRgb;
          if (ownBg) {
            const br = resolveBgRgb(el, bgRgb, label);
            if (!br.valid) return;
            effBg = br.rgb;
          }
          if (!st.color || !effBg) return;
          const fgParsed = makeResolver(st)(st.color.value);
          if (!fgParsed) {
            findings.push({ rule: 'color-contrast', message: `${ctxLabel}Unparseable foreground color "${st.color.value}" on ${label}` });
            return;
          }
          const fgRgb = compositeOver(fgParsed, effBg);
          const ratio = contrastRatio(toHex(effBg), toHex(fgRgb));
          if (ratio !== null && ratio < minRatio) {
            findings.push({
              rule: 'color-contrast',
              message: `${ctxLabel}${label} text ${toHex(fgRgb)} on ${toHex(effBg)} has contrast ${ratio.toFixed(2)}:1 (requires >= ${minRatio}:1)`
            });
          }
        };

        const htmlBg = resolveBgRgb(elHtml, [255, 255, 255], 'html');
        const bodyBgRes = resolveBgRgb(elBody, htmlBg.valid ? htmlBg.rgb : [255, 255, 255], 'body');
        const bodyRgb = bodyBgRes.valid ? bodyBgRes.rgb : null;
        if (bodyRgb) checkEl(elBody, bodyRgb, 'Body', 4.5, false);
        const baseRgb = bodyRgb || [16, 16, 29];
        checkEl(elFootnote, baseRgb, 'p.footnote', 4.5, true);
        const heroRgb = resolveBgRgb(elHero, baseRgb, '.hero-banner').rgb || baseRgb;
        checkEl(elHeroH1, heroRgb, 'hero h1', 3.0, false);
        checkEl(elHeroP, heroRgb, 'hero p', 4.5, false);
        const cardBgRes = resolveBgRgb(elCard, baseRgb, '.story-card');
        if (cardBgRes.valid) checkEl(elCard, cardBgRes.rgb, '.story-card', 4.5, false);
        const cardRgb = cardBgRes.rgb || baseRgb;
        checkEl(elCardH2, cardRgb, 'story-card h2', 3.0, false);
        checkEl(elCardP, cardRgb, 'story-card p', 4.5, false);
        checkEl(elCardBadge, cardRgb, 'story-badge', 4.5, false);
        const hdrRgb = resolveBgRgb(elHeader, baseRgb, 'header.site-header').rgb || baseRgb;
        checkEl(elBrand, hdrRgb, 'header .brand', 4.5, false);
        checkEl(elHdrBadge, hdrRgb, 'header .badge', 4.5, true);
        checkEl(elNavA, hdrRgb, 'header nav a', 4.5, false);
        const navRgb = resolveBgRgb(elStageNav, baseRgb, '.stage-nav').rgb || baseRgb;
        checkEl(elStageBtn, navRgb, '.stage-btn', 4.5, false);
        checkEl(elStageBtnAct, navRgb, '.stage-btn.active', 4.5, true);
        const specsRgb = resolveBgRgb(elSpecs, baseRgb, '.specs-section').rgb || baseRgb;
        const specCardRgb = resolveBgRgb(elSpecCard, specsRgb, '.spec-card').rgb || specsRgb;
        checkEl(elSpecLabel, specCardRgb, '.spec-card .label', 4.5, false);
        checkEl(elSpecVal, specCardRgb, '.spec-card .val', 4.5, false);
        checkEl(elFooter, baseRgb, 'footer', 4.5, true);
      };

      auditRuleSet(baseRules, '');
      for (const grp of condGroups) {
        auditRuleSet(baseRules.concat(grp.rules), `[${grp.header}] `);
      }
    }

    return {
      pass: findings.length === 0,
      passed: findings.length === 0,
      violations: findings
    };
  }

  /**
   * Generates a fully responsive, standalone 3D product launch landing website.
   * Includes header, interactive hero 3D canvas, scrollytelling chapters,
   * technical specifications grid, strict CSP, WCAG 2.1 AA accessibility,
   * reduced-motion support, and zero external dependencies.
   */
  function exportLaunchSite(scene, options = {}) {
    const s = validateExportScene(scene);
    const title = escapeHTML(String(options.title || s.name || 'Zephyr Dimension · 3D Showcase').slice(0, 160));
    const subtitle = escapeHTML(String(options.subtitle || s.description || 'Interactive offline 3D scene exported with strict CSP and zero external dependencies.').slice(0, 400));
    const canvasLabel = escapeHTML(String(options.canvasLabel || 'Interactive 3D product view').slice(0, 160));
    const footnoteText = escapeHTML(
      String(options.footnote || '100% Offline 3D Showcase · Zero Cloud Required').slice(0, 200)
    );

    const engines = getEngineSources();
    const curveEngine = engines.curves ? `const DimensionCurves = (${engines.curves})();` : '';
    const storyEngine = engines.story ? `const DimensionStory = (${engines.story})();` : '';
    const factoryEngine = engines.factory ? `const C = (${engines.factory})();` : 'const C = globalThis.DimensionCore;';

    let storyOverlayHTML = '';
    let storyCSS = '';
    const Story = getStory();
    if (s.mode === 'scroll' && s.story && Story) {
      storyOverlayHTML = Story.buildStoryOverlay(s.story);
      storyCSS = Story.buildStoryCSS(s.story);
    }

    const isScroll = s.mode === 'scroll';
    const exportSceneObj = isScroll ? s : (({ story, ...rest }) => rest)(s);
    const chapters = (isScroll && s.story && Array.isArray(s.story.chapters)) ? s.story.chapters : [];
    const stageNavHTML = chapters.length > 0
      ? [
          '  <div class="stage-nav" role="toolbar" aria-label="Story chapter controls">',
          ...chapters.map((ch, idx) => {
            const num = String(idx + 1).padStart(2, '0');
            const idFallback = (typeof ch.id === 'string' && ch.id.length > 0)
              ? (ch.id.charAt(0).toUpperCase() + ch.id.slice(1)).replace(/[-_]+/g, ' ').trim()
              : '';
            const rawLabel = (typeof ch.label === 'string' && ch.label.trim())
              ? ch.label.trim()
              : (idFallback || (typeof ch.title === 'string' && ch.title.trim()) || `Stage ${num}`);
            return `    <button class="stage-btn" type="button" data-stage-idx="${idx}">${escapeHTML(num + ' ' + rawLabel)}</button>`;
          }),
          '  </div>'
        ].join('\n')
      : '';

    const rawSpecs = Array.isArray(options.specs)
      ? options.specs
      : (Array.isArray(s.specs) ? s.specs : null);
    const derivedSpecs = rawSpecs && rawSpecs.length > 0
      ? rawSpecs
          .filter(item => item && typeof item === 'object' && typeof item.label === 'string' && typeof item.value === 'string')
          .slice(0, 24)
          .map(item => ({
            label: item.label.replace(BIDI_CTRL_RE, '').slice(0, 80),
            value: item.value.replace(BIDI_CTRL_RE, '').slice(0, 160)
          }))
      : [
          { label: 'Scene Objects', value: `${s.objects.length} ${s.objects.length === 1 ? 'component' : 'components'}` },
          { label: 'Playback Mode', value: isScroll ? 'Scroll-driven story' : 'Time loop' },
          chapters.length > 0
            ? { label: 'Story Chapters', value: `${chapters.length} chapters` }
            : { label: 'Loop Duration', value: `${s.duration} s` },
          { label: 'Data Governance', value: '100% Offline · Zero External Requests · Strict CSP' }
        ];
    const specsCardsHTML = derivedSpecs.map(spec => [
      '        <div class="spec-card">',
      `          <div class="label">${escapeHTML(spec.label)}</div>`,
      `          <div class="val">${escapeHTML(spec.value)}</div>`,
      '        </div>'
    ].join('\n')).join('\n');

    const sceneDataJSON = safeScriptJSON(exportSceneObj);
    const mainHeight = isScroll ? '280vh' : '100vh';

    const scriptBody = [
      curveEngine,
      storyEngine,
      factoryEngine,
      `const s = ${sceneDataJSON};`,
      `const c = document.querySelector('canvas');`,
      `const mainEl = document.getElementById('main') || document.querySelector('main');`,
      `const rmMq = (typeof matchMedia === 'function') ? matchMedia('(prefers-reduced-motion: reduce)') : null;`,
      `const isReduced = () => Boolean(rmMq ? rmMq.matches : (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));`,
      `function syncLayoutVars() {`,
      `  const hdr = document.querySelector('header.site-header');`,
      `  const hero = document.querySelector('.hero-banner');`,
      `  const hdrH = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 60;`,
      `  const gap = window.innerHeight <= 620 ? 6 : 12;`,
      `  const heroClear = hero ? Math.ceil(hero.offsetTop + hero.offsetHeight + gap) : 160;`,
      `  const nav = document.querySelector('.stage-nav');`,
      `  const navClear = nav && nav.getBoundingClientRect().height > 0 ? Math.ceil(window.innerHeight - nav.getBoundingClientRect().top + 12) : 96;`,
      `  document.documentElement.style.setProperty('--header-h', hdrH + 'px');`,
      `  document.documentElement.style.setProperty('--hero-clear', heroClear + 'px');`,
      `  document.documentElement.style.setProperty('--nav-clear', navClear + 'px');`,
      `}`,
      `function getScrollMetrics() {`,
      `  if (!mainEl) return { start: 0, max: Math.max(1, document.documentElement.scrollHeight - window.innerHeight) };`,
      `  const rect = mainEl.getBoundingClientRect();`,
      `  return { start: window.scrollY + rect.top, max: Math.max(1, mainEl.offsetHeight - window.innerHeight) };`,
      `}`,
      `function getScrollProgress() {`,
      `  const m = getScrollMetrics();`,
      `  const lin = Math.max(0, Math.min(1, (window.scrollY - m.start) / m.max));`,
      `  const chs = s.story && Array.isArray(s.story.chapters) ? s.story.chapters : null;`,
      `  const secs = document.querySelectorAll('.story-chapter-section');`,
      `  if (!chs || chs.length < 2 || secs.length !== chs.length || typeof secs[0].getBoundingClientRect !== 'function') return lin;`,
      `  const r0 = secs[0].getBoundingClientRect();`,
      `  if (!r0 || !(r0.height > 0)) return lin;`,
      `  const hdr = document.querySelector('header.site-header');`,
      `  const hdrH = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 60;`,
      `  const maxAbs = m.start + m.max;`,
      `  const stops = new Array(secs.length);`,
      `  stops[0] = Math.max(0, m.start - hdrH);`,
      `  for (let k = 1; k < secs.length; k++) {`,
      `    const rawTop = window.scrollY + secs[k].getBoundingClientRect().top - hdrH;`,
      `    stops[k] = Math.max(stops[k - 1], Math.min(maxAbs, rawTop));`,
      `  }`,
      `  const y = window.scrollY;`,
      `  if (y <= stops[0]) return chs[0].progress;`,
      `  if (y >= stops[stops.length - 1]) return chs[chs.length - 1].progress;`,
      `  for (let k = 0; k < stops.length - 1; k++) {`,
      `    if (y <= stops[k + 1]) {`,
      `      const span = stops[k + 1] - stops[k];`,
      `      const u = span <= 0 ? 1 : (y - stops[k]) / span;`,
      `      return chs[k].progress + (chs[k + 1].progress - chs[k].progress) * u;`,
      `    }`,
      `  }`,
      `  return chs[chs.length - 1].progress;`,
      `}`,
      `let player = null;`,
      `try {`,
      `  const draw = C.renderer(c);`,
      `  let start = performance.now();`,
      `  let running = true;`,
      `  let animId = null;`,
      `  let currentStage = 0;`,
      `  let lastProgress = 0;`,
      `  let pendingJumpIdx = -1, pendingJumpTarget = 0, pendingJumpUntil = 0;`,
      `  function cancelPendingJump() { pendingJumpIdx = -1; }`,
      `  function syncStageNavVisibility() {`,
      `    const navEl = document.querySelector('.stage-nav');`,
      `    const specsEl = document.getElementById('specs');`,
      `    if (!navEl || !specsEl || typeof specsEl.getBoundingClientRect !== 'function') return;`,
      `    const navRect = navEl.getBoundingClientRect();`,
      `    const hideLine = navRect.height > 0 ? navRect.bottom + 2 : window.innerHeight - 8;`,
      `    const hide = specsEl.getBoundingClientRect().top <= hideLine;`,
      `    if (hide && document.activeElement && navEl.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {`,
      `      document.activeElement.blur();`,
      `    }`,
      `    navEl.classList.toggle('stage-nav-hidden', hide);`,
      `    navEl.inert = hide;`,
      `    navEl.querySelectorAll('.stage-btn').forEach(b => { b.tabIndex = hide ? -1 : 0; });`,
      `    if (hide) navEl.setAttribute('aria-hidden', 'true');`,
      `    else navEl.removeAttribute('aria-hidden');`,
      `  }`,
      `  function resolveActiveStage(p, forcedIdx) {`,
      `    if (typeof forcedIdx === 'number') return forcedIdx;`,
      `    const chs = s.story && Array.isArray(s.story.chapters) ? s.story.chapters : null;`,
      `    const btns = document.querySelectorAll('[data-stage-idx]');`,
      `    const sections = document.querySelectorAll('.story-chapter-section');`,
      `    const hdr = document.querySelector('header.site-header');`,
      `    const hdrH = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 60;`,
      `    if (chs && sections.length > 0 && sections.length === chs.length && sections.length === btns.length && s.mode === 'scroll') {`,
      `      const probeY = hdrH + 40;`,
      `      for (let si = 0; si < sections.length; si++) {`,
      `        const r = sections[si].getBoundingClientRect();`,
      `        if (r.top <= probeY && r.bottom > probeY) return si;`,
      `      }`,
      `      if (window.scrollY <= 2) return 0;`,
      `      if (sections[sections.length - 1].getBoundingClientRect().bottom <= probeY) return sections.length - 1;`,
      `    }`,
      `    if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `      const info = DimensionStory.sampleCamera(s.story, p, { reducedMotion: isReduced() });`,
      `      if (typeof info.activeChapterIndex === 'number') return info.activeChapterIndex;`,
      `    }`,
      `    return currentStage;`,
      `  }`,
      `  function syncStageButtons(activeIdx) {`,
      `    const btns = document.querySelectorAll('[data-stage-idx]');`,
      `    if (!btns.length) return;`,
      `    currentStage = activeIdx;`,
      `    let actBtn = null;`,
      `    btns.forEach(btn => {`,
      `      const isAct = Number(btn.getAttribute('data-stage-idx')) === activeIdx;`,
      `      btn.classList.toggle('active', isAct);`,
      `      if (isAct) { btn.setAttribute('aria-current', 'step'); actBtn = btn; }`,
      `      else btn.removeAttribute('aria-current');`,
      `    });`,
      `    const navEl = document.querySelector('.stage-nav');`,
      `    if (navEl && actBtn && navEl.scrollWidth > navEl.clientWidth + 1) {`,
      `      const pad = 12;`,
      `      const bLeft = actBtn.offsetLeft;`,
      `      const bRight = bLeft + actBtn.offsetWidth;`,
      `      if (bLeft < navEl.scrollLeft + pad) navEl.scrollLeft = Math.max(0, bLeft - pad);`,
      `      else if (bRight > navEl.scrollLeft + navEl.clientWidth - pad) navEl.scrollLeft = Math.max(0, bRight - navEl.clientWidth + pad);`,
      `    }`,
      `  }`,
      `  function tick(now) {`,
      `    if (!running) return;`,
      `    const reduced = isReduced();`,
      `    const t = s.mode === 'scroll'`,
      `      ? getScrollProgress()`,
      `      : (reduced ? 0 : ((now - start) / 1000 / s.duration) % 1);`,
      `    lastProgress = t;`,
      `    if (s.mode === 'scroll') {`,
      `      const activeIdx = resolveActiveStage(t);`,
      `      draw(s, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `      }`,
      `      syncStageButtons(activeIdx);`,
      `      syncStageNavVisibility();`,
      `    } else {`,
      `      draw(s, t, { reducedMotion: reduced });`,
      `    }`,
      `    if (s.mode !== 'scroll' && !reduced) {`,
      `      animId = requestAnimationFrame(tick);`,
      `    } else {`,
      `      animId = null;`,
      `    }`,
      `  }`,
      `  function onScroll() {`,
      `    if (s.mode === 'scroll') {`,
      `      const reduced = isReduced();`,
      `      let t = getScrollProgress();`,
      `      let activeIdx;`,
      `      if (pendingJumpIdx >= 0) {`,
      `        if (Math.abs(window.scrollY - pendingJumpTarget) <= 4 || performance.now() > pendingJumpUntil) {`,
      `          pendingJumpIdx = -1;`,
      `          activeIdx = resolveActiveStage(t);`,
      `        } else {`,
      `          activeIdx = pendingJumpIdx;`,
      `          if (s.story && s.story.chapters && s.story.chapters[activeIdx]) t = s.story.chapters[activeIdx].progress;`,
      `        }`,
      `      } else {`,
      `        activeIdx = resolveActiveStage(t);`,
      `      }`,
      `      lastProgress = t;`,
      `      draw(s, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `      }`,
      `      syncStageButtons(activeIdx);`,
      `      syncStageNavVisibility();`,
      `    }`,
      `  }`,
      `  function onResize() {`,
      `    syncLayoutVars();`,
      `    const reduced = isReduced();`,
      `    const t = s.mode === 'scroll' ? getScrollProgress() : (reduced ? 0 : lastProgress);`,
      `    if (s.mode === 'scroll') {`,
      `      const activeIdx = resolveActiveStage(t);`,
      `      draw(s, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `      }`,
      `      syncStageButtons(activeIdx);`,
      `      syncStageNavVisibility();`,
      `    } else {`,
      `      draw(s, t, { reducedMotion: reduced });`,
      `    }`,
      `  }`,
      `  function onReducedChange() {`,
      `    const reduced = isReduced();`,
      `    if (s.mode !== 'scroll') {`,
      `      if (reduced) {`,
      `        if (animId) { cancelAnimationFrame(animId); animId = null; }`,
      `        lastProgress = 0;`,
      `        draw(s, 0, { reducedMotion: true });`,
      `      } else if (running && !animId) {`,
      `        start = performance.now() - (lastProgress * s.duration * 1000);`,
      `        animId = requestAnimationFrame(tick);`,
      `      }`,
      `    } else {`,
      `      onScroll();`,
      `    }`,
      `  }`,
      `  syncLayoutVars();`,
      `  if (rmMq && typeof rmMq.addEventListener === 'function') rmMq.addEventListener('change', onReducedChange);`,
      `  function jumpToStage(idx) {`,
      `    if (!s.story || !Array.isArray(s.story.chapters) || !Number.isInteger(idx) || idx < 0 || idx >= s.story.chapters.length) return;`,
      `    const reduced = isReduced();`,
      `    const ch = s.story.chapters[idx];`,
      `    currentStage = idx;`,
      `    if (s.mode === 'scroll') {`,
      `      const sections = document.querySelectorAll('.story-chapter-section');`,
      `      const m = getScrollMetrics();`,
      `      const hdr = document.querySelector('header.site-header');`,
      `      const hdrH = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 60;`,
      `      const rawTop = sections[idx] ? (window.scrollY + sections[idx].getBoundingClientRect().top - hdrH) : (m.start + ch.progress * m.max);`,
      `      const targetTop = idx === 0 ? 0 : Math.max(m.start, Math.min(m.start + m.max, rawTop));`,
      `      if (!reduced && Math.abs(window.scrollY - targetTop) > 4) {`,
      `        pendingJumpIdx = idx; pendingJumpTarget = targetTop; pendingJumpUntil = performance.now() + 1800;`,
      `      } else {`,
      `        pendingJumpIdx = -1;`,
      `      }`,
      `      window.scrollTo({ top: targetTop, behavior: reduced ? 'auto' : 'smooth' });`,
      `      draw(s, ch.progress, { reducedMotion: reduced, activeChapterIndex: idx });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, ch.progress, { reducedMotion: reduced, activeChapterIndex: idx });`,
      `      }`,
      `      syncStageButtons(idx);`,
      `      syncStageNavVisibility();`,
      `    } else {`,
      `      running = false;`,
      `      if (animId) { cancelAnimationFrame(animId); animId = null; }`,
      `      lastProgress = ch.progress;`,
      `      draw(s, ch.progress, { reducedMotion: reduced, activeChapterIndex: idx });`,
      `      const overlayEl = document.querySelector('.story-overlay');`,
      `      if (overlayEl && typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(overlayEl, s.story, ch.progress, { reducedMotion: reduced, activeChapterIndex: idx });`,
      `      }`,
      `      syncStageButtons(idx);`,
      `    }`,
      `  }`,
      `  window.jumpToStage = jumpToStage;`,
      `  document.querySelectorAll('[data-stage-idx]').forEach(btn => {`,
      `    btn.addEventListener('click', (e) => {`,
      `      const idx = Number(e.currentTarget.getAttribute('data-stage-idx'));`,
      `      jumpToStage(idx);`,
      `    });`,
      `  });`,
      `  if (s.mode === 'scroll') {`,
      `    window.addEventListener('scroll', onScroll, { passive: true });`,
      `    window.addEventListener('wheel', cancelPendingJump, { passive: true });`,
      `    window.addEventListener('touchstart', cancelPendingJump, { passive: true });`,
      `    window.addEventListener('pointerdown', cancelPendingJump, { passive: true });`,
      `    window.addEventListener('keydown', cancelPendingJump, { passive: true });`,
      `    onScroll();`,
      `  } else {`,
      `    animId = requestAnimationFrame(tick);`,
      `  }`,
      `  window.addEventListener('resize', onResize, { passive: true });`,
      `  window.addEventListener('load', syncLayoutVars, { passive: true });`,
      `  player = {`,
      `    draw,`,
      `    canvas: c,`,
      `    jumpToStage,`,
      `    stop: () => { running = false; if (animId) { cancelAnimationFrame(animId); animId = null; } },`,
      `    destroy: () => {`,
      `      running = false;`,
      `      if (animId) { cancelAnimationFrame(animId); animId = null; }`,
      `      window.removeEventListener('scroll', onScroll);`,
      `      window.removeEventListener('wheel', cancelPendingJump);`,
      `      window.removeEventListener('touchstart', cancelPendingJump);`,
      `      window.removeEventListener('pointerdown', cancelPendingJump);`,
      `      window.removeEventListener('keydown', cancelPendingJump);`,
      `      window.removeEventListener('resize', onResize);`,
      `      window.removeEventListener('load', syncLayoutVars);`,
      `      if (rmMq && typeof rmMq.removeEventListener === 'function') rmMq.removeEventListener('change', onReducedChange);`,
      `      if (draw && typeof draw.dispose === 'function') draw.dispose();`,
      `      try {`,
      `        const gl = c.getContext('webgl') || c.getContext('experimental-webgl');`,
      `        if (gl) {`,
      `          const ext = gl.getExtension('WEBGL_lose_context');`,
      `          if (ext && typeof ext.loseContext === 'function') ext.loseContext();`,
      `        }`,
      `      } catch (_) {}`,
      `    }`,
      `  };`,
      `  window.__dimensionPlayer = player;`,
      `} catch (err) {`,
      `  const fallback = document.querySelector('.webgl-fallback');`,
      `  if (fallback) { fallback.hidden = false; fallback.textContent = 'WebGL Unavailable: ' + err.message; }`,
      `}`
    ].join('\n').replace(/\r\n?/g, '\n');

    const bodyTextColorLs = pickAccessibleBodyText(s.background);
    const styleBodyLs = [
      `    :root { color-scheme: dark; --bg: ${s.background}; --text: #f2eefc; --body-text: ${bodyTextColorLs}; --accent: #5eead4; --card-bg: rgba(16, 16, 29, 0.85); --border: rgba(94, 234, 212, 0.2); }`,
      '    body { margin: 0; background: var(--bg); color: var(--body-text); font: 16px/1.6 system-ui, -apple-system, sans-serif; overflow-x: hidden; }',
      '    .skip-link { position: absolute; top: -50px; left: 16px; background: var(--accent); color: #10101d; padding: 8px 14px; font-size: 14px; line-height: 1.2; font-weight: 700; border-radius: 6px; z-index: 1000; text-decoration: none; transition: top .2s ease; }',
      '    .skip-link:focus { top: 10px; outline: 3px solid #f2eefc; outline-offset: 2px; }',
      '    header.site-header { position: sticky; top: 0; z-index: 50; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 14px 24px; background: rgba(10, 11, 20, 0.85); color: #f2eefc; backdrop-filter: blur(12px); border-bottom: 1px solid var(--border); box-sizing: border-box; max-width: 100%; }',
      '    header .brand { font-size: 14px; font-weight: 800; letter-spacing: 0.1em; color: var(--accent); display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }',
      '    header .badge { font-size: 11px; padding: 3px 8px; background: rgba(94, 234, 212, 0.15); border: 1px solid var(--border); border-radius: 999px; text-transform: uppercase; color: var(--accent); }',
      '    header nav { display: flex; flex-wrap: wrap; gap: 16px; min-width: 0; }',
      '    header nav a { color: #bcb3cd; text-decoration: none; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; min-height: 24px; padding: 4px 6px; }',
      '    header nav a:hover { color: var(--accent); }',
      '    header nav a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }',
      `    main { height: ${mainHeight}; position: relative; }`,
      '    canvas { position: sticky; top: 60px; width: 100%; height: calc(100vh - 60px); display: block; outline: none; }',
      '    canvas:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }',
      '    .webgl-fallback { position: absolute; inset: 120px 32px auto 32px; z-index: 25; max-width: 560px; padding: 16px 20px; border-radius: 8px; background: rgba(16, 16, 29, 0.92); border: 1px solid var(--border); color: var(--text); font-size: 14px; }',
      '    .hero-banner { position: absolute; top: 16px; left: 32px; right: 32px; z-index: 20; max-width: 680px; max-height: calc((100vh - var(--header-h, 60px)) * 0.36); overflow-y: auto; pointer-events: auto; background: rgba(16, 16, 29, 0.90); border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px; backdrop-filter: blur(8px); box-sizing: border-box; overflow-wrap: anywhere; word-break: break-word; }',
      '    .hero-banner h1 { margin: 0 0 6px 0; font-size: clamp(22px, 2.4vw, 30px); font-weight: 900; line-height: 1.15; letter-spacing: -0.02em; color: #ffffff; }',
      '    .hero-banner p { margin: 0; font-size: 14px; color: #d1c7e8; line-height: 1.4; }',
      '    .stage-nav { position: fixed; bottom: 48px; left: 50%; transform: translateX(-50%); z-index: 30; display: flex; gap: 8px; background: var(--card-bg); padding: 6px 10px; border-radius: 999px; border: 1px solid var(--border); box-shadow: 0 8px 32px rgba(0,0,0,0.6); backdrop-filter: blur(8px); width: max-content; max-width: calc(100vw - 24px); overflow-x: auto; justify-content: flex-start; box-sizing: border-box; transition: opacity .2s ease, visibility .2s ease; }',
      '    .stage-nav.stage-nav-hidden { opacity: 0; visibility: hidden; pointer-events: none; }',
      '    .stage-btn { flex: 0 0 auto; white-space: nowrap; background: transparent; border: 1px solid transparent; color: #bcb3cd; font-size: 12px; font-weight: 700; padding: 6px 14px; border-radius: 999px; cursor: pointer; transition: color .2s, background-color .2s, border-color .2s; }',
      '    .stage-btn:hover { color: #ffffff; background: rgba(255,255,255,0.08); }',
      '    .stage-btn.active, .stage-btn[aria-current="step"] { color: #ffffff; background: rgba(94, 234, 212, 0.16); border-color: var(--accent); }',
      '    .stage-btn:focus-visible { outline: 2px solid var(--accent); }',
      '    .specs-section { position: relative; z-index: 20; background: rgba(10, 11, 20, 0.95); padding: 64px 32px; border-top: 1px solid var(--border); margin-top: -1px; color: #f2eefc; scroll-margin-top: var(--header-h, 60px); }',
      '    .specs-container { max-width: 1000px; margin: 0 auto; }',
      '    .specs-section h2 { font-size: 24px; font-weight: 800; color: #ffffff; margin-top: 0; margin-bottom: 24px; letter-spacing: -0.01em; }',
      '    .specs-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 18px; }',
      '    .spec-card { background: rgba(22, 24, 38, 0.8); padding: 18px 20px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.08); box-sizing: border-box; min-width: 0; overflow-wrap: anywhere; word-break: break-word; }',
      '    .spec-card .label { font-size: 12px; text-transform: uppercase; color: #9a90b3; letter-spacing: 0.05em; font-weight: 700; }',
      '    .spec-card .val { font-size: 16px; font-weight: 700; color: #ffffff; margin-top: 6px; }',
      '    footer { padding: 32px 32px 116px; text-align: center; font-size: 13px; color: #887e9c; background: #07080e; border-top: 1px solid rgba(255,255,255,0.05); box-sizing: border-box; max-width: 100%; overflow-wrap: anywhere; word-break: break-word; }',
      '    footer p { margin: 0; overflow-wrap: anywhere; word-break: break-word; }',
      '    @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }',
      `    ${storyCSS}`,
      '    main[data-scroll="true"] { height: auto; min-height: 280vh; }',
      '    canvas { position: sticky; top: var(--header-h, 60px); width: 100%; height: calc(100vh - var(--header-h, 60px)); display: block; outline: none; }',
      '    .story-overlay { margin-top: calc(-100vh + var(--header-h, 60px)); padding-bottom: 0; }',
      '    .story-chapter-section { height: auto; min-height: calc(100vh - var(--header-h, 60px)); padding: 24px 2rem 112px; }',
      '    .story-chapter-section:first-child { padding-top: var(--hero-clear, 160px); padding-bottom: 104px; align-items: flex-start; }',
      '    .story-chapter-section:first-child .story-card { max-height: max(120px, calc(100vh - var(--header-h, 60px) - var(--hero-clear, 160px) - var(--nav-clear, 96px))); overflow-y: auto; }',
      '    @media (max-width: 768px) { header.site-header { padding: 10px 14px; gap: 6px 10px; } header .brand { font-size: 13px; gap: 6px; } header .badge { font-size: 10px; padding: 2px 6px; } header nav { gap: 10px; } .hero-banner { top: 10px; left: 14px; right: 14px; } .hero-banner h1 { font-size: 20px; margin-bottom: 4px; } .hero-banner p { font-size: 13px; line-height: 1.35; } .stage-nav { bottom: 16px; padding: 4px 8px; } .story-chapter-section { padding: 16px 14px 104px; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 140px); padding-bottom: 104px; align-items: flex-start; } .story-card { padding: 0.95rem 1.15rem; } .story-card h2 { font-size: 1.15rem; margin-bottom: 6px; } .story-card p { font-size: 0.88rem; line-height: 1.42; } footer { padding: 20px 16px 84px; } }',
      '    @media (max-width: 768px) and (max-height: 700px) { header.site-header { padding: 6px 12px; gap: 4px 8px; } .hero-banner { top: 6px; padding: 8px 12px; } .hero-banner h1 { font-size: 17px; line-height: 1.15; margin-bottom: 2px; } .hero-banner p { font-size: 12px; line-height: 1.25; } .story-chapter-section { padding: 12px 12px 72px; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 110px); padding-bottom: 72px; } .story-card { padding: 0.7rem 0.95rem; } .story-badge { font-size: 10px; margin-bottom: 3px; } .story-card h2 { font-size: 1.02rem; margin-bottom: 4px; } .story-card p { font-size: 0.80rem; line-height: 1.32; } }',
      '    @media (max-width: 360px) and (max-height: 620px) { .hero-banner { padding: 6px 10px; } .hero-banner h1 { font-size: 15px; line-height: 1.12; } .hero-banner p { font-size: 11px; line-height: 1.2; } .story-card { padding: 0.55rem 0.8rem; } .story-card h2 { font-size: 0.94rem; margin-bottom: 2px; } .story-card p { font-size: 0.74rem; line-height: 1.24; } .stage-nav { bottom: 8px; padding: 3px 6px; } .stage-btn { padding: 4px 10px; font-size: 11px; } }'
    ].join('\n').replace(/\r\n?/g, '\n');
    const csp = buildScriptCSP(scriptBody, styleBodyLs);
    const html = [
      '<!doctype html><html lang="en">',
      '<head>',
      '  <meta charset="utf-8">',
      '  <meta name="viewport" content="width=device-width, initial-scale=1">',
      `  <meta http-equiv="Content-Security-Policy" content="${csp}">`,
      `  <title>${title}</title>`,
      `  <style>${styleBodyLs}</style>`,
      '</head>',
      '<body>',
      '  <a href="#main" class="skip-link">Skip to 3D scene</a>',
      '  <header class="site-header" role="banner">',
      '    <div class="brand">',
      '      <span>✳ ZEPHYR</span>',
      '      <span class="badge">FLAGSHIP · OFFLINE 3D</span>',
      '    </div>',
      '    <nav aria-label="Product navigation">',
      '      <a href="#main">Interactive 3D</a>',
      '      <a href="#specs">Specifications</a>',
      '    </nav>',
      '  </header>',
      `  <main role="main" id="main"${isScroll ? ' data-scroll="true"' : ''}>`,
      '    <div class="hero-banner">',
      `      <h1>${title}</h1>`,
      `      <p>${subtitle}</p>`,
      '    </div>',
      `    <canvas role="img" aria-label="${canvasLabel}" tabindex="0"></canvas>`,
      '    <p class="webgl-fallback" role="alert" aria-live="polite" hidden></p>',
      `    ${storyOverlayHTML}`,
      '  </main>',
      stageNavHTML,
      '  <section id="specs" class="specs-section" aria-labelledby="specs-heading">',
      '    <div class="specs-container">',
      '      <h2 id="specs-heading">Technical Specifications</h2>',
      '      <div class="specs-grid">',
      specsCardsHTML,
      '      </div>',
      '    </div>',
      '  </section>',
      '  <footer role="contentinfo">',
      `    <p>${footnoteText}</p>`,
      '  </footer>',
      `  <script>${scriptBody}</script>`,
      '</body>',
      '</html>'
    ].filter(Boolean).join('\n');

    return html;
  }

  return {
    escapeHTML,
    safeScriptJSON,
    safeClone,
    validateExportScene,
    exportHTML,
    exportESM,
    exportESMHTML,
    exportLaunchSite,
    auditAccessibility
  };
}

const DimensionExport = createDimensionExport();
const DimensionExportSource = createDimensionExport.toString();

if (typeof globalThis !== 'undefined') {
  globalThis.DimensionExport = DimensionExport;
  globalThis.DimensionExportSource = DimensionExportSource;
}

if (typeof module === 'object' && module.exports) {
  DimensionExport.DimensionExportSource = DimensionExportSource;
  module.exports = DimensionExport;
}
