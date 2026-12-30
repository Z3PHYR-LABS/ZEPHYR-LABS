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
  const BIDI_CTRL_RE = /(?:[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2800\ufff0-\ufffb\u{1d159}]|(?![\u200c\u200d\ufe0e\ufe0f])\p{Default_Ignorable_Code_Point}|(?![\u200c\u200d])\p{Cf}|\p{Noncharacter_Code_Point})/gu;
  const BIDI_CTRL_SINGLE_RE = /(?:[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2800\ufff0-\ufffb\u{1d159}]|(?![\u200c\u200d\ufe0e\ufe0f])\p{Default_Ignorable_Code_Point}|(?![\u200c\u200d])\p{Cf}|\p{Noncharacter_Code_Point})/u;
  const VS_BASE_RE = /^(?![#*0-9]$)(?!\p{Emoji_Modifier}$)(?!\p{Regional_Indicator}$)(?:\p{Emoji}|\p{Extended_Pictographic}|[\u2600-\u27bf])$/u;
  const COMBINING_MARK_RE = /^\p{M}$/u;
  const RGI_SUBDIV_FLAGS = new Set(['gbeng', 'gbsct', 'gbwls']);
  const GRAPHEME_SEG = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
  const isTagPayloadCp = (ch) => {
    const cp = ch.codePointAt(0);
    return (cp >= 0xe0030 && cp <= 0xe0039) || (cp >= 0xe0061 && cp <= 0xe007a);
  };
  const isKeycapBase = (ch) => ch === '#' || ch === '*' || (ch >= '0' && ch <= '9');

  function stripUnsafeChars(str) {
    const raw = String(str || '');
    const cps = [];
    for (let i = 0; i < raw.length; i++) {
      const c = raw.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff) {
        const nx = raw.charCodeAt(i + 1);
        if (nx >= 0xdc00 && nx <= 0xdfff) { cps.push(raw[i] + raw[i + 1]); i++; }
      } else if (c >= 0xdc00 && c <= 0xdfff) {
        continue;
      } else {
        cps.push(raw[i]);
      }
    }
    const isWs = (ch) => /^\s$/u.test(ch);
    const isJoiner = (ch) => ch === '\u200c' || ch === '\u200d';
    const isVs = (ch) => ch === '\ufe0e' || ch === '\ufe0f';
    const isVisibleForJoiner = (ch) => !isWs(ch) && !isJoiner(ch) && !isVs(ch) && !COMBINING_MARK_RE.test(ch) && !BIDI_CTRL_SINGLE_RE.test(ch);
    const out = [];
    let prevVis = false;
    let prevVsBase = false;
    let seenBase = false;
    let combCount = 0;
    let i = 0;
    while (i < cps.length) {
      const ch = cps[i];
      // Strict 3-RGI subdivision flag allowlist: gbeng, gbsct, gbwls only; strip invalid U+1F3F4+tag sequences
      if (ch === '\u{1f3f4}') {
        let k = i + 1;
        let code = '';
        while (k < cps.length && k - i <= 16 && isTagPayloadCp(cps[k])) {
          code += String.fromCharCode(cps[k].codePointAt(0) - 0xe0000);
          k++;
        }
        if (k > i + 1 && k < cps.length && cps[k] === '\u{e007f}' && RGI_SUBDIV_FLAGS.has(code)) {
          for (let m = i; m <= k; m++) out.push(cps[m]);
          prevVis = true;
          prevVsBase = false;
          seenBase = true;
          combCount = 0;
          i = k + 1;
          continue;
        }
        let tk = i + 1;
        while (tk < cps.length) {
          const tcp = cps[tk].codePointAt(0);
          if (tcp >= 0xe0020 && tcp <= 0xe007f) tk++;
          else break;
        }
        if (tk > i + 1) {
          prevVis = false;
          prevVsBase = false;
          seenBase = false;
          combCount = 0;
          i = tk;
          continue;
        }
      }
      // Preserve complete keycap sequences [#*0-9] + U+FE0F + U+20E3 (initialize combCount=2 for \uFE0F+\u20E3 marks)
      if (isKeycapBase(ch) && cps[i + 1] === '\ufe0f' && cps[i + 2] === '\u20e3') {
        out.push(ch, '\ufe0f', '\u20e3');
        prevVis = true;
        prevVsBase = false;
        seenBase = true;
        combCount = 2;
        i += 3;
        continue;
      }
      if (BIDI_CTRL_SINGLE_RE.test(ch)) {
        prevVis = false;
        prevVsBase = false;
        seenBase = false;
        combCount = 0;
        i++;
        continue;
      }
      if (isJoiner(ch)) {
        let j = i;
        while (j < cps.length && isJoiner(cps[j])) j++;
        let nextOk = j < cps.length && isVisibleForJoiner(cps[j]);
        if (nextOk && cps[j] === '\u{1f3f4}' && j + 1 < cps.length) {
          const nextTagCp = cps[j + 1].codePointAt(0);
          if (nextTagCp >= 0xe0020 && nextTagCp <= 0xe007f) {
            let k = j + 1, code = '';
            while (k < cps.length && k - j <= 16 && isTagPayloadCp(cps[k])) { code += String.fromCharCode(cps[k].codePointAt(0) - 0xe0000); k++; }
            nextOk = k > j + 1 && k < cps.length && cps[k] === '\u{e007f}' && RGI_SUBDIV_FLAGS.has(code);
          }
        }
        if (j - i === 1 && prevVis && nextOk) {
          out.push(ch);
        }
        prevVis = false;
        prevVsBase = false;
        i = j;
        continue;
      }
      if (isVs(ch)) {
        let j = i;
        while (j < cps.length && isVs(cps[j])) j++;
        if (prevVsBase) {
          out.push(ch);
          prevVis = true;
          combCount = 1;
        } else {
          prevVis = false;
        }
        prevVsBase = false;
        i = j;
        continue;
      }
      if (isWs(ch)) {
        out.push(ch);
        prevVis = false;
        prevVsBase = false;
        seenBase = false;
        combCount = 0;
      } else if (COMBINING_MARK_RE.test(ch)) {
        if (!seenBase || combCount >= 4) {
          prevVis = false;
          prevVsBase = false;
        } else {
          out.push(ch);
          combCount++;
          prevVis = true;
          prevVsBase = false;
        }
      } else {
        out.push(ch);
        prevVis = true;
        seenBase = true;
        combCount = 0;
        prevVsBase = VS_BASE_RE.test(ch);
      }
      i++;
    }
    return out.join('');
  }

  function clipUtf16Safe(str, maxUnits) {
    const s = String(str || '');
    if (s.length <= maxUnits) return s;
    if (maxUnits <= 0) return '';
    if (GRAPHEME_SEG) {
      let end = 0;
      for (const seg of GRAPHEME_SEG.segment(s)) {
        const nextEnd = seg.index + seg.segment.length;
        if (nextEnd > maxUnits) break;
        end = nextEnd;
      }
      return s.slice(0, end);
    }
    const hi = s.charCodeAt(maxUnits - 1);
    const lo = s.charCodeAt(maxUnits);
    return (hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff) ? s.slice(0, maxUnits - 1) : s.slice(0, maxUnits);
  }

  function cleanTextOpt(raw, maxUnits) {
    if (raw == null) return '';
    const norm = stripUnsafeChars(String(raw).replace(/\s+/g, ' ')).replace(/\s+/g, ' ').trim();
    let clipped = clipUtf16Safe(norm, maxUnits);
    let end = clipped.length;
    while (end > 0) {
      const ch = clipped[end - 1];
      if (ch === ' ' || ch === '\u200c' || ch === '\u200d' || /\s/u.test(ch)) { end--; continue; }
      if ((ch === '\ufe0e' || ch === '\ufe0f') && end >= 2 && isKeycapBase(clipped[end - 2])) { end--; continue; }
      break;
    }
    clipped = end === clipped.length ? clipped : clipped.slice(0, end);
    const lastFlag = clipped.lastIndexOf('\u{1f3f4}');
    if (lastFlag >= 0) {
      const tail = clipped.slice(lastFlag + 2);
      if (tail.length > 0 && !tail.includes('\u{e007f}') && /^(?:[\u{e0030}-\u{e0039}\u{e0061}-\u{e007a}]+)$/u.test(tail)) {
        clipped = clipped.slice(0, lastFlag + 2);
      }
    }
    if (clipped.replace(/[\u200c\u200d\ufe0e\ufe0f]|\p{M}|\p{Z}|\p{C}/gu, '').length === 0) return '';
    return clipped;
  }

  function escapeHTML(str) {
    return stripUnsafeChars(String(str || ''))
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
      if (c >= 0xd800 && c <= 0xdbff) {
        if (i + 1 < str.length) {
          const c2 = str.charCodeAt(i + 1);
          if (c2 >= 0xdc00 && c2 <= 0xdfff) {
            c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
            i++;
          } else {
            c = 0xfffd;
          }
        } else {
          c = 0xfffd;
        }
      } else if (c >= 0xdc00 && c <= 0xdfff) {
        c = 0xfffd;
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
    if (typeof styleCode !== 'string') {
      throw new Error('buildScriptCSP requires explicit styleCode string.');
    }
    const normalized = String(scriptCode).replace(/\r\n?/g, '\n');
    const styleDirective = `style-src 'sha256-${sha256Base64(styleCode.replace(/\r\n?/g, '\n'))}';`;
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
  const RESERVED_PROTO_NAMES = new Set(['__proto__', 'constructor', 'prototype', ...Object.getOwnPropertyNames(Object.prototype)].map(x => x.toLowerCase()));
  function isReservedId(id) {
    return typeof id === 'string' && RESERVED_PROTO_NAMES.has(id.toLowerCase());
  }

  function validateExportScene(scene) {
    if (!scene || typeof scene !== 'object' || Array.isArray(scene)) {
      throw new Error('Export scene must be a valid object.');
    }
    const snap = safeClone(scene);
    if (snap.background !== undefined && !isSafeHexColor(snap.background)) {
      throw new Error(`Invalid or unsafe background color: ${String(snap.background)}`);
    }
    if (Array.isArray(snap.objects)) {
      for (const obj of snap.objects) {
        if (!obj || typeof obj.id !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(obj.id) || isReservedId(obj.id)) {
          throw new Error(`Invalid or unsafe object ID: ${String(obj ? obj.id : 'undefined')}`);
        }
      }
    }
    const StoryPre = getStory();
    if (snap.story !== undefined && StoryPre && typeof StoryPre.validateStory === 'function') {
      StoryPre.validateStory(snap.story);
    }
    const Core = getCore();
    let validated;
    if (Core && typeof Core.validate === 'function' && typeof Core.migrate === 'function') {
      validated = Core.validate(Core.migrate(snap));
    } else {
      validated = safeClone(snap);
      if (!validated.schema) validated.schema = 1;
      if (!Array.isArray(validated.objects)) validated.objects = [];
      if (!validated.camera) validated.camera = { yaw: 0.35, pitch: 0.25, distance: 8 };
      if (validated.background === undefined) validated.background = '#10101d';
    }
    if (!isSafeHexColor(validated.background)) {
      throw new Error(`Invalid or unsafe background color: ${String(validated.background)}`);
    }
    // Note: U+2028/U+2029 are intentionally preserved through migrate()/validateExportScene()
    // so safeScriptJSON escapes them for JS literals and escapeHTML maps them to ' '.
    if (typeof snap.name === 'string') {
      const nm = cleanTextOpt(snap.name, 160);
      if (nm.length > 0) validated.name = nm;
      else delete validated.name;
    }
    if (typeof snap.description === 'string') {
      const desc = cleanTextOpt(snap.description, 400);
      if (desc.length > 0) validated.description = desc;
      else delete validated.description;
    }
    if (Array.isArray(snap.specs)) {
      const hasOwn = Object.prototype.hasOwnProperty;
      validated.specs = snap.specs
        .filter(item => item && typeof item === 'object' && !Array.isArray(item) && hasOwn.call(item, 'label') && hasOwn.call(item, 'value') && typeof item.label === 'string' && typeof item.value === 'string')
        .map(item => ({
          label: cleanTextOpt(item.label, 80),
          value: cleanTextOpt(item.value, 160)
        }))
        .filter(item => item.label.length > 0 && item.value.length > 0)
        .slice(0, 24);
    }

    // Verify no XSS in object identifiers or properties
    for (const obj of validated.objects) {
      if (typeof obj.id !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(obj.id) || isReservedId(obj.id)) {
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
    options = (options && typeof options === 'object') ? safeClone(options) : {};
    const s = validateExportScene(scene);
    const title = escapeHTML((typeof options.title === 'string' && cleanTextOpt(options.title, 160)) || 'Dimension 3D Experience');
    const canvasLabel = escapeHTML((typeof options.canvasLabel === 'string' && cleanTextOpt(options.canvasLabel, 160)) || 'Interactive 3D animated scene');
    const footnoteDefault = s.mode === 'scroll' ? 'Scroll to explore story chapters' : 'Made with Zephyr Dimension';
    const footnoteText = escapeHTML((typeof options.footnote === 'string' && cleanTextOpt(options.footnote, 200)) || footnoteDefault);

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
      `    const y = (typeof window !== 'undefined' && typeof window.scrollY === 'number' && Number.isFinite(window.scrollY)) ? window.scrollY : 0;`,
      `    const ih = (typeof window !== 'undefined' && typeof window.innerHeight === 'number' && Number.isFinite(window.innerHeight) && window.innerHeight > 0) ? window.innerHeight : 720;`,
      `    const sh = (typeof document !== 'undefined' && document.documentElement && typeof document.documentElement.scrollHeight === 'number' && Number.isFinite(document.documentElement.scrollHeight)) ? document.documentElement.scrollHeight : ih;`,
      `    const maxAbs = Math.max(0, sh - ih);`,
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
      '    .skip-link { position: absolute; top: -50px; left: 16px; background: #5eead4; color: #10101d; padding: 10px 16px; font-weight: 700; border-radius: 6px; z-index: 1000; text-decoration: none; }',
      `    .skip-link:focus { top: 16px; outline: 3px solid ${bodyTextColor}; outline-offset: 2px; }`,
      '    main#main:focus { outline: none; }',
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
      `  <main id="main" role="main" tabindex="-1"${s.mode === 'scroll' ? ' data-scroll="true"' : ''}>`,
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
    options = (options && typeof options === 'object') ? options : {};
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
    options = (options && typeof options === 'object') ? safeClone(options) : {};
    const s = validateExportScene(scene);
    const title = escapeHTML((typeof options.title === 'string' && cleanTextOpt(options.title, 160)) || 'Dimension ESM Experience');
    const canvasLabel = escapeHTML((typeof options.canvasLabel === 'string' && cleanTextOpt(options.canvasLabel, 160)) || 'Interactive 3D animated scene');
    const footnoteDefault = s.mode === 'scroll' ? 'Scroll to explore story chapters' : 'Made with Zephyr Dimension (ESM)';
    const footnoteText = escapeHTML((typeof options.footnote === 'string' && cleanTextOpt(options.footnote, 200)) || footnoteDefault);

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
      '    .skip-link { position: absolute; top: -50px; left: 16px; background: #5eead4; color: #10101d; padding: 10px 16px; font-weight: 700; border-radius: 6px; z-index: 1000; text-decoration: none; }',
      `    .skip-link:focus { top: 16px; outline: 3px solid ${bodyTextColorEsm}; outline-offset: 2px; }`,
      '    main#main:focus { outline: none; }',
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
      `  <main id="main" role="main" tabindex="-1"${s.mode === 'scroll' ? ' data-scroll="true"' : ''}>`,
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
    const hasOwn = Object.prototype.hasOwnProperty;
    const asciiLowerCode = (ch) => (ch >= 65 && ch <= 90 ? ch + 32 : ch);
    const isAsciiAlpha = (ch) => (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122);
    const isAsciiWs = (ch) => ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13;
    const isIdentChar = (ch) => (ch >= 48 && ch <= 57) || (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch === 45 || ch === 95;
    const isCssIdentChar = (ch) => isIdentChar(ch) || ch >= 0x80;
    const toAsciiLower = (str) => {
      let out = '';
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        out += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : str[i];
      }
      return out;
    };
    const matchAsciiAt = (src, idx, kwLower) => {
      if (idx + kwLower.length > src.length) return false;
      for (let k = 0; k < kwLower.length; k++) {
        if (asciiLowerCode(src.charCodeAt(idx + k)) !== kwLower.charCodeAt(k)) return false;
      }
      return true;
    };
    const trimAsciiWs = (str) => {
      let a = 0, b = str.length;
      while (a < b && isAsciiWs(str.charCodeAt(a))) a++;
      while (b > a && isAsciiWs(str.charCodeAt(b - 1))) b--;
      return (a === 0 && b === str.length) ? str : str.slice(a, b);
    };
    const NAMED_HTML_ENTITIES = Object.assign(Object.create(null), {
      AMP: '&', LT: '<', GT: '>', QUOT: '"',
      amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
      nbsp: '\u00a0', NonBreakingSpace: '\u00a0', shy: '\u00ad',
      ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009',
      zwnj: '\u200c', zwj: '\u200d', ZeroWidthSpace: '\u200b',
      lrm: '\u200e', rlm: '\u200f', NoBreak: '\u2060',
      MediumSpace: '\u205f', ThickSpace: '\u205f\u200a', ThinSpace: '\u2009',
      hairsp: '\u200a', VeryThinSpace: '\u200a', numsp: '\u2007',
      puncsp: '\u2008', emsp13: '\u2004', emsp14: '\u2005',
      NegativeThinSpace: '\u200b', NegativeVeryThinSpace: '\u200b',
      NegativeMediumSpace: '\u200b', NegativeThickSpace: '\u200b',
      InvisibleTimes: '\u2062', InvisibleComma: '\u2063', ApplyFunction: '\u2061',
      it: '\u2062', ic: '\u2063', af: '\u2061',
      excl: '!', num: '#', dollar: '$', percnt: '%', lpar: '(', rpar: ')',
      ast: '*', midast: '*', plus: '+', comma: ',', period: '.', semi: ';',
      equals: '=', quest: '?', commat: '@', lsqb: '[', lbrack: '[', rsqb: ']', rbrack: ']',
      Hat: '^', lowbar: '_', UnderBar: '_', grave: '`', DiacriticalGrave: '`',
      lcub: '{', lbrace: '{', vert: '|', verbar: '|', VerticalLine: '|',
      rcub: '}', rbrace: '}', tilde: '\u02dc', DiacriticalTilde: '\u02dc', fjlig: 'fj',
      colon: ':', Colon: '\u2237', Proportion: '\u2237', sol: '/', bsol: '\\', Tab: '\t', NewLine: '\n',
      bne: '=\u20e5', nvgt: '>\u20d2', nvlt: '<\u20d2'
    });
    const WIN1252_C1 = {
      0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
      0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
      0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
      0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
      0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
      0x9e: 0x017e, 0x9f: 0x0178
    };
    const LEGACY_NO_SEMI_ENTITIES = new Set(['AMP', 'LT', 'GT', 'QUOT', 'amp', 'lt', 'gt', 'quot', 'nbsp', 'shy']);
    const LEGACY_NO_SEMI_SORTED = Array.from(LEGACY_NO_SEMI_ENTITIES).sort((a, b) => b.length - a.length);
    const decodeHtmlEntities = (raw, inAttr = false) => {
      if (typeof raw !== 'string' || !raw.includes('&')) return String(raw || '');
      return raw.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*)(;?)/g, (m, ent, semi, offset, full) => {
        if (ent[0] === '#') {
          const cp = (ent[1] === 'x' || ent[1] === 'X') ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
          if (!Number.isSafeInteger(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '\ufffd';
          const mapped = hasOwn.call(WIN1252_C1, cp) ? WIN1252_C1[cp] : cp;
          return String.fromCodePoint(mapped);
        }
        if (semi === ';' && hasOwn.call(NAMED_HTML_ENTITIES, ent)) {
          return NAMED_HTML_ENTITIES[ent];
        }
        const nextCh = semi === ';' ? 59 : full.charCodeAt(offset + m.length);
        const isAttrBlocked = inAttr && (nextCh === 61 || (nextCh >= 48 && nextCh <= 57) || (nextCh >= 65 && nextCh <= 90) || (nextCh >= 97 && nextCh <= 122));
        if (semi !== ';' && LEGACY_NO_SEMI_ENTITIES.has(ent)) {
          return isAttrBlocked ? m : NAMED_HTML_ENTITIES[ent];
        }
        for (const leg of LEGACY_NO_SEMI_SORTED) {
          if (ent.startsWith(leg)) {
            const afterCh = ent.charCodeAt(leg.length);
            if (inAttr && (afterCh === 61 || (afterCh >= 48 && afterCh <= 57) || (afterCh >= 65 && afterCh <= 90) || (afterCh >= 97 && afterCh <= 122))) {
              return m;
            }
            return NAMED_HTML_ENTITIES[leg] + ent.slice(leg.length) + semi;
          }
        }
        return m;
      });
    };
    const BLANK_TITLE_RE = /(?:[\x00-\x20\x7f-\xa0\u2800\ufff0-\ufffd\u{1d159}]|\p{Z}|\p{M}|\p{Default_Ignorable_Code_Point}|\p{Cf}|\p{Noncharacter_Code_Point}|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff])/gu;
    const SAFE_MEDIA_DATA_RE = /^data:(?:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)|font\/(?:woff2?|ttf|otf)|audio\/(?:mpeg|ogg|wav|webm)|video\/(?:mp4|webm|ogg))(?:;[^,]*)?,/i;
    const URI_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
    const isExternalUrl = (raw, allowSafeMediaData = false) => {
      if (typeof raw !== 'string') return false;
      const clean = trimAsciiWs(raw.replace(/[\x00-\x1f\x7f]+/g, ''));
      if (!clean || clean[0] === '#') return false;
      if (clean.startsWith('//') || clean.startsWith('\\\\') || clean.startsWith('/\\') || clean.startsWith('\\/')) return true;
      if (/https?:\/\//i.test(clean)) return true;
      if (URI_SCHEME_RE.test(clean)) {
        if (allowSafeMediaData && SAFE_MEDIA_DATA_RE.test(clean)) return false;
        return true;
      }
      return false;
    };
    const decodeCssEscapes = (str) => {
      if (typeof str !== 'string' || !str.includes('\\')) return String(str || '');
      let out = '';
      for (let i = 0; i < str.length; i++) {
        if (str.charCodeAt(i) === 92 && i + 1 < str.length) {
          const nx = str.charCodeAt(i + 1);
          if (nx === 10 || nx === 12) { i++; continue; }
          if (nx === 13) { i += (str.charCodeAt(i + 2) === 10 ? 2 : 1); continue; }
          if ((nx >= 48 && nx <= 57) || (nx >= 65 && nx <= 70) || (nx >= 97 && nx <= 102)) {
            let j = i + 1;
            while (j < str.length && j < i + 7) {
              const hc = str.charCodeAt(j);
              if (!((hc >= 48 && hc <= 57) || (hc >= 65 && hc <= 70) || (hc >= 97 && hc <= 102))) break;
              j++;
            }
            const cp = parseInt(str.slice(i + 1, j), 16);
            if (j < str.length && isAsciiWs(str.charCodeAt(j))) {
              if (str.charCodeAt(j) === 13 && str.charCodeAt(j + 1) === 10) j += 2;
              else j++;
            }
            out += (cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) ? String.fromCodePoint(cp) : '\ufffd';
            i = j - 1;
          } else {
            out += str[i + 1];
            i++;
          }
        } else {
          out += str[i];
        }
      }
      return out;
    };

    const RAWTEXT_TAGS = new Set(['style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes']);
    const FOREIGN_BREAKOUT_TAGS = new Set([
      'b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em', 'embed',
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta',
      'nobr', 'ol', 'p', 'pre', 'ruby', 's', 'small', 'span', 'strong', 'strike', 'sub', 'sup', 'table',
      'tt', 'u', 'ul', 'var'
    ]);
    const SAFE_MEDIA_SRC_TAGS = new Set(['img', 'source', 'video', 'audio']);
    const SAFE_MEDIA_SRCSET_TAGS = new Set(['img', 'source']);
    const parseSrcsetUrls = (raw) => {
      const urls = [];
      let p = 0;
      const n = raw.length;
      while (p < n) {
        while (p < n && (isAsciiWs(raw.charCodeAt(p)) || raw.charCodeAt(p) === 44)) p++;
        if (p >= n) break;
        const us = p;
        while (p < n && !isAsciiWs(raw.charCodeAt(p))) p++;
        let url = raw.slice(us, p);
        while (url.endsWith(',')) { url = url.slice(0, -1); p--; }
        if (url && !/^data:/i.test(url)) {
          const commaInUrl = url.indexOf(',');
          if (commaInUrl >= 0) {
            urls.push(url.slice(0, commaInUrl));
            p = us + commaInUrl + 1;
            continue;
          }
        }
        if (url) urls.push(url);
        let inParen = 0;
        while (p < n) {
          const ch = raw.charCodeAt(p);
          if (ch === 40) inParen++;
          else if (ch === 41 && inParen > 0) inParen--;
          else if (ch === 44 && inParen === 0) { p++; break; }
          p++;
        }
      }
      return urls;
    };
    const utf8ByteLength = (str) => {
      if (!/[^\x00-\x7f]/.test(str)) return str.length;
      let bytes = 0;
      for (let idx = 0; idx < str.length; idx++) {
        const c = str.charCodeAt(idx);
        if (c < 0x80) bytes += 1;
        else if (c < 0x800) bytes += 2;
        else if (c >= 0xd800 && c <= 0xdbff && idx + 1 < str.length && str.charCodeAt(idx + 1) >= 0xdc00 && str.charCodeAt(idx + 1) <= 0xdfff) { bytes += 4; idx++; }
        else bytes += 3;
      }
      return bytes;
    };
    const sumBytes = (arr) => {
      let total = 0;
      for (let k = 0; k < arr.length; k++) total += utf8ByteLength(arr[k]);
      return total;
    };
    const sumInlineBytes = (arr) => {
      let total = 0;
      for (let k = 0; k < arr.length; k++) total += utf8ByteLength(arr[k].style);
      return total;
    };
    const HAS_NOSCRIPT_RE = /<noscript[\s/>]|<noscript$/i;
    const HEAD_ALLOWED_TAGS = new Set(['html', 'head', 'title', 'base', 'basefont', 'bgsound', 'link', 'meta', 'noframes', 'style', 'script', 'template', 'noscript']);
    const HEAD_NOSCRIPT_ALLOWED_TAGS = new Set(['basefont', 'bgsound', 'html', 'link', 'meta', 'noframes', 'style']);
    const VOID_TAGS = new Set(['area', 'base', 'basefont', 'bgsound', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
    const P_CLOSE_TAGS = new Set(['address', 'article', 'aside', 'blockquote', 'details', 'dialog', 'dd', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'search', 'section', 'table', 'ul']);
    const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
    const TABLE_TAGS = new Set(['table', 'tbody', 'thead', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup']);
    const TABLE_BODY_STOP = new Set(['tbody', 'tfoot', 'thead', 'table', 'template', 'html']);
    const HTML_SPECIAL_NOT_ADP = new Set(['applet', 'area', 'article', 'aside', 'base', 'basefont', 'bgsound', 'blockquote', 'body', 'br', 'button', 'caption', 'center', 'col', 'colgroup', 'dd', 'details', 'dir', 'dl', 'dt', 'embed', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'frame', 'frameset', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'hr', 'html', 'iframe', 'img', 'input', 'keygen', 'li', 'link', 'listing', 'main', 'marquee', 'menu', 'meta', 'nav', 'noembed', 'noframes', 'noscript', 'object', 'ol', 'param', 'plaintext', 'pre', 'script', 'section', 'select', 'source', 'style', 'summary', 'table', 'tbody', 'td', 'template', 'textarea', 'tfoot', 'th', 'thead', 'title', 'tr', 'track', 'ul', 'wbr', 'xmp']);
    const FURTHEST_BLOCK_TAGS = new Set([...HTML_SPECIAL_NOT_ADP, 'address', 'div', 'p']);
    const HTML_SCOPE_STOP = new Set(['applet', 'caption', 'html', 'table', 'td', 'th', 'marquee', 'object', 'template']);
    const BUTTON_SCOPE_STOP = new Set([...HTML_SCOPE_STOP, 'button']);
    const TABLE_CELL_STOP = new Set(['html', 'table', 'template']);
    const BLOCK_CLOSE_GUARD = new Set([
      'address', 'applet', 'article', 'aside', 'blockquote', 'body', 'button', 'caption', 'center', 'colgroup',
      'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form',
      'frame', 'frameset', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'html', 'iframe',
      'li', 'listing', 'main', 'marquee', 'menu', 'nav', 'noembed', 'noframes', 'noscript', 'object', 'ol', 'p',
      'plaintext', 'pre', 'script', 'search', 'section', 'select', 'style', 'summary', 'table', 'tbody', 'td',
      'template', 'textarea', 'tfoot', 'th', 'thead', 'title', 'tr', 'ul', 'xmp'
    ]);
    const INLINE_FMT_TAGS = new Set(['a', 'b', 'big', 'code', 'em', 'font', 'i', 'nobr', 's', 'small', 'strike', 'strong', 'tt', 'u']);
    const getCanonAttrs = (node) => {
      if (node.canonAttrs === null) {
        const keys = Object.keys(node.attrs).filter(k => k !== 'style').sort();
        node.canonAttrs = keys.map(k => [k, node.attrs[k]]);
      }
      return node.canonAttrs;
    };
    const parseClassTokens = (raw) => (typeof raw === 'string' && raw.trim()) ? raw.split(/[ \t\n\f\r]+/).filter(Boolean).map(toAsciiLower) : [];
    const skipTagRest = (src, startIdx) => {
      let p = startIdx;
      const n = src.length;
      while (p < n) {
        let ch = src.charCodeAt(p);
        while (p < n && ch <= 32 && (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13)) ch = src.charCodeAt(++p);
        if (p >= n) return n;
        if (ch === 62) return p + 1;
        if (ch === 47) {
          if (src.charCodeAt(p + 1) === 62) return p + 2;
          p++;
          continue;
        }
        const ks = p;
        while (p < n) {
          const ac = src.charCodeAt(p);
          if (ac <= 32 ? (ac === 32 || ac === 9 || ac === 10 || ac === 12 || ac === 13) : ((ac === 61 && p > ks) || ac === 62 || ac === 47)) break;
          p++;
        }
        ch = src.charCodeAt(p);
        while (p < n && ch <= 32 && (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13)) ch = src.charCodeAt(++p);
        if (p < n && ch === 61) {
          ch = src.charCodeAt(++p);
          while (p < n && ch <= 32 && (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13)) ch = src.charCodeAt(++p);
          if (p < n && (ch === 34 || ch === 39)) {
            const qe = src.indexOf(ch === 34 ? '"' : "'", p + 1);
            p = qe >= 0 ? qe + 1 : n;
          } else {
            while (p < n) {
              const ac = src.charCodeAt(p);
              if (ac === 62 || (ac <= 32 && (ac === 32 || ac === 9 || ac === 10 || ac === 12 || ac === 13))) break;
              p++;
            }
          }
        }
      }
      return n;
    };
    const scanHtml = (src, depth = 0, scriptingDisabled = false) => {
      const tags = new Map();
      const styles = [];
      const srcdocDocs = [];
      let srcdocCssBytes = 0;
      const inlineStyles = [];
      const inlineEls = [];
      const inlineScripts = [];
      const eventHandlerAttrs = [];
      const resourceUrls = [];
      const extraCspMetas = [];
      const headCspMetas = [];
      const htmlNode = { id: '', classes: [], attrs: Object.create(null), style: '' };
      const bodyNode = { id: '', classes: [], attrs: Object.create(null), style: '' };
      const ROOT_KEY = Symbol('ROOT_KEY');
      const parentBucketMap = new Map();
      let distinctInlineBuckets = 0;
      let distinctHtmlTextBuckets = 0;
      let aaaCloneCount = 0;
      const MAX_AAA_CLONES = 256;
      let inlineDomOverflow = false;
      let foreignNestingOverflow = false;
      const activeFmt = [];
      let needsFmtReconstruct = false;
      let bodyChildCount = 0;
      let bodyLastChild = null;
      let titleText = null;
      let hasDoctype = false;
      let sawPreDoctypeContent = false;
      let headState = 0; // 0: in head, 1: after head, 2: in body
      let inHeadNoscript = false;
      const templateFrames = [];
      const nsStack = []; // { ns: 'svg'|'math', tag, ip: 'none'|'html'|'mathml-text', styleBuf: string|null, domStackLen, innerDomMin }
      const pushNsFrame = (frame) => {
        if (nsStack.length >= 256) {
          foreignNestingOverflow = true;
          return false;
        }
        nsStack.push(frame);
        return true;
      };
      const domStack = [];
      const mainEls = [];
      let openP = 0, openLi = 0, openDtDd = 0, openTdTh = 0, openTable = 0, openForeignStyleCount = 0, headingDepth = 0, svgTextDepth = 0;
      const popDomTo = (newLen) => {
        while (domStack.length > newLen) {
          const popped = domStack.pop();
          const dt = popped.tag;
          if (dt === 'p') openP--;
          else if (dt === 'li') openLi--;
          else if (dt === 'dt' || dt === 'dd') openDtDd--;
          else if (dt === 'td' || dt === 'th') openTdTh--;
          if (TABLE_TAGS.has(dt)) openTable--;
          if (popped.ns === 'html' && (dt === 'h1' || dt === 'h2')) headingDepth--;
          if (popped.ns === 'svg' && dt === 'text') svgTextDepth--;
          if (popped.ns === 'html' && INLINE_FMT_TAGS.has(dt) && activeFmt.includes(popped)) needsFmtReconstruct = true;
        }
      };
      const pushDomNode = (nd) => {
        const dt = nd.tag;
        if (dt === 'p') openP++;
        else if (dt === 'li') openLi++;
        else if (dt === 'dt' || dt === 'dd') openDtDd++;
        else if (dt === 'td' || dt === 'th') openTdTh++;
        if (TABLE_TAGS.has(dt)) openTable++;
        if (nd.ns === 'html' && (dt === 'h1' || dt === 'h2')) headingDepth++;
        if (nd.ns === 'svg' && dt === 'text') svgTextDepth++;
        domStack.push(nd);
      };
      const recordNonHtmlSibling = () => {
        if (templateFrames.length !== 0 || headState !== 2) return;
        const pf = domStack.length > 0 ? domStack[domStack.length - 1] : null;
        if (pf) {
          if (pf.lastChild) pf.lastChild.isLastChild = false;
          pf.lastChild = null;
          pf.childCount++;
        } else {
          if (bodyLastChild) bodyLastChild.isLastChild = false;
          bodyLastChild = null;
          bodyChildCount++;
        }
      };
      const FOREIGN_TEXT_IP_TAGS = new Set(['foreignobject', 'math', 'mrow', 'mtext', 'mi', 'mo', 'mn', 'ms', 'text', 'tspan', 'textpath', 'mtd']);
      const registerDomBucket = (node) => {
        if (inlineDomOverflow) return;
        if (node.depth > 64) {
          inlineDomOverflow = true;
          return;
        }
        const pKey = node.parent || ROOT_KEY;
        let bMap = parentBucketMap.get(pKey);
        if (!bMap) { bMap = new Map(); parentBucketMap.set(pKey, bMap); }
        const selfKey = JSON.stringify([node.tag, node.ns || 'html', Boolean(node.hasDirectText), node.id, node.classes, getCanonAttrs(node), node.style]);
        let bucket = bMap.get(selfKey);
        if (!bucket) {
          const isPlainHtmlText = node.ns === 'html' && !node.style && !node._aaaCloned && !node._inForeign;
          if (!node._bucketRegistered) {
            if (isPlainHtmlText) {
              if (++distinctHtmlTextBuckets > 2048) {
                inlineDomOverflow = true;
                return;
              }
            } else if (++distinctInlineBuckets > 256) {
              inlineDomOverflow = true;
              return;
            }
            node._bucketRegistered = true;
          }
          bucket = { first: node.isFirstChild ? node : null, mid: node.isFirstChild ? null : node, last: node };
          bMap.set(selfKey, bucket);
        } else {
          if (node.isFirstChild && !bucket.first) bucket.first = node;
          else if (!node.isFirstChild && !bucket.mid) bucket.mid = node;
          bucket.last = node;
        }
      };
      const attachForeignDomNode = (tagName, attrs, nsName) => {
        if (templateFrames.length !== 0 || inlineDomOverflow) return null;
        if (headState < 2 && nsStack.length === 0) headState = 2;
        const parentFrame = domStack.length > 0 ? domStack[domStack.length - 1] : null;
        let isFirstChild;
        if (parentFrame) {
          isFirstChild = parentFrame.childCount === 0;
          if (parentFrame.lastChild) parentFrame.lastChild.isLastChild = false;
        } else {
          isFirstChild = bodyChildCount === 0;
          if (bodyLastChild) bodyLastChild.isLastChild = false;
        }
        const stVal = (typeof attrs.style === 'string' && attrs.style.trim()) ? attrs.style : '';
        const node = {
          tag: tagName,
          ns: nsName,
          id: typeof attrs.id === 'string' ? trimAsciiWs(attrs.id) : '',
          classes: parseClassTokens(attrs.class),
          attrs: Object.assign(Object.create(null), attrs),
          canonAttrs: null,
          style: stVal,
          parent: parentFrame,
          depth: domStack.length,
          isFirstChild,
          isLastChild: true,
          hasDirectText: false,
          childCount: 0,
          lastChild: null
        };
        if (parentFrame) {
          parentFrame.lastChild = node;
          parentFrame.childCount++;
          if (!parentFrame._kids) parentFrame._kids = [];
          parentFrame._kids.push(node);
        } else {
          bodyLastChild = node;
          bodyChildCount++;
        }
        if (stVal || (nsName === 'svg' && tagName === 'use') || (nsName === 'svg' && node.id && domStack.some(df => df.ns === 'svg' && df.tag === 'defs'))) {
          registerDomBucket(node);
        }
        return node;
      };
      const isForeignForTag = (tagName) => {
        if (nsStack.length === 0) return false;
        const top = nsStack[nsStack.length - 1];
        if (top.ip === 'html') return false;
        if (top.ip === 'mathml-text') return tagName === 'mglyph' || tagName === 'malignmark';
        return true;
      };
      const popNsTo = (newLen) => {
        while (nsStack.length > newLen) {
          const popped = nsStack.pop();
          if (popped.styleBuf !== null) {
            openForeignStyleCount--;
            if (templateFrames.length === 0) styles.push(popped.styleBuf);
          }
          if (typeof popped.domStackLen === 'number' && domStack.length > popped.domStackLen) {
            popDomTo(popped.domStackLen);
          }
        }
      };
      const appendForeignStyleText = (chunk, isCdata = false) => {
        if (foreignNestingOverflow || !chunk || templateFrames.length > 0 || nsStack.length === 0) return;
        const top = nsStack[nsStack.length - 1];
        if (top.styleBuf !== null) {
          top.styleBuf += (!isCdata && chunk.includes('&')) ? decodeHtmlEntities(chunk, false) : chunk;
        }
      };
      const len = src.length;
      let i = 0;
      const pushUrl = (url, allowSafeMediaData) => {
        if (typeof url === 'string') resourceUrls.push({ url, allowSafeMediaData: Boolean(allowSafeMediaData) });
      };
      const pushTag = (name, attrs, isForeignNow) => {
        if (templateFrames.length > 0) return null;
        for (const ak of Object.keys(attrs)) {
          if (/^on[a-z]+$/i.test(ak)) eventHandlerAttrs.push({ tag: name, attr: ak });
        }
        if (isForeignNow && name === 'script') {
          inlineScripts.push({ isForeign: true, hasSrc: hasOwn.call(attrs, 'src'), body: '' });
        }
        if (!isForeignNow) {
          let list = tags.get(name);
          if (!list) { list = []; tags.set(name, list); }
          list.push(attrs);
          if (name === 'meta' && toAsciiLower(attrs['http-equiv'] || '') === 'content-security-policy' && headState < 2 && nsStack.length === 0) {
            headCspMetas.push(attrs);
          }
          if (name === 'html' || name === 'body') {
            const target = name === 'html' ? htmlNode : bodyNode;
            for (const k of Object.keys(attrs)) {
              if (!(k in target.attrs)) target.attrs[k] = attrs[k];
            }
            target.id = typeof target.attrs.id === 'string' ? trimAsciiWs(target.attrs.id) : '';
            target.classes = parseClassTokens(target.attrs.class);
            target.style = (typeof target.attrs.style === 'string' && target.attrs.style.trim()) ? target.attrs.style : '';
          }
        }
        if (typeof attrs.src === 'string') pushUrl(attrs.src, SAFE_MEDIA_SRC_TAGS.has(name));
        if (name === 'video' && typeof attrs.poster === 'string') pushUrl(attrs.poster, true);
        else if (typeof attrs.poster === 'string') pushUrl(attrs.poster, false);
        for (const rk of ['href', 'xlink:href', 'action', 'formaction', 'data', 'background', 'codebase', 'cite', 'longdesc', 'code', 'manifest', 'profile']) {
          if (typeof attrs[rk] === 'string') pushUrl(attrs[rk], false);
        }
        if (typeof attrs.archive === 'string') {
          for (const u of attrs.archive.split(/[\s,]+/)) if (u) pushUrl(u, false);
        }
        for (const wsKey of ['ping', 'attributionsrc']) {
          if (typeof attrs[wsKey] === 'string') {
            for (const u of attrs[wsKey].split(/[ \t\n\f\r]+/)) if (u) pushUrl(u, false);
          }
        }
        for (const sk of ['srcset', 'imagesrcset']) {
          if (typeof attrs[sk] === 'string') {
            const allowMedia = sk === 'srcset' && SAFE_MEDIA_SRCSET_TAGS.has(name);
            for (const u of parseSrcsetUrls(attrs[sk])) pushUrl(u, allowMedia);
          }
        }
        if (name === 'meta' && typeof attrs['http-equiv'] === 'string' && typeof attrs.content === 'string') {
          const he = toAsciiLower(attrs['http-equiv']);
          if (he === 'refresh') {
            const rm = attrs.content.match(/^\s*(?:\d[\d.]*|\.[\d.]*)\s*[;,\s]\s*(?:url\s*=\s*)?(['"]?)([\s\S]+)$/i);
            if (rm) {
              let target = trimAsciiWs(rm[2]);
              if (rm[1] && target.endsWith(rm[1])) target = target.slice(0, -1);
              if (target) pushUrl(target, false);
            }
          } else if (he === 'link') {
            const lre = /<([^>]+)>/g;
            let lm;
            while ((lm = lre.exec(attrs.content)) !== null) {
              const u = trimAsciiWs(lm[1]);
              if (u) pushUrl(u, false);
            }
          }
        }
        if (name === 'iframe' && typeof attrs.srcdoc === 'string') {
          if (depth >= 4) {
            pushUrl('https://srcdoc-depth-exceeded.invalid/', false);
          } else {
            const subOn = scanHtml(attrs.srcdoc, depth + 1, false);
            const subOff = HAS_NOSCRIPT_RE.test(attrs.srcdoc) ? scanHtml(attrs.srcdoc, depth + 1, true) : null;
            srcdocDocs.push({ rawSrcdoc: attrs.srcdoc, docOn: subOn, docOff: subOff });
            const onBytes = sumBytes(subOn.styles) + sumInlineBytes(subOn.inlineStyles) + subOn.srcdocCssBytes;
            const offBytes = subOff ? (sumBytes(subOff.styles) + sumInlineBytes(subOff.inlineStyles) + subOff.srcdocCssBytes) : 0;
            srcdocCssBytes += Math.max(onBytes, offBytes);
            for (const sub of subOff ? [subOn, subOff] : [subOn]) {
              for (const entry of sub.resourceUrls) resourceUrls.push(entry);
              for (const cm of (sub.tags.get('meta') || [])) {
                if (toAsciiLower(cm['http-equiv'] || '') === 'content-security-policy') extraCspMetas.push(cm);
              }
              for (const cm of sub.extraCspMetas) extraCspMetas.push(cm);
            }
          }
        }
        const styleVal = (typeof attrs.style === 'string' && attrs.style.trim()) ? attrs.style : '';
        if (styleVal) {
          inlineStyles.push({ tag: name, style: styleVal });
        }
        const inBodyOrIp = headState === 2 || domStack.length > 0 || nsStack.length > 0;
        if (!isForeignNow && inBodyOrIp && name !== 'html' && name !== 'body' && name !== 'head') {
          if (inlineDomOverflow) return null;
          if (needsFmtReconstruct && nsStack.length === 0 && (name === 'input' || name === 'img' || name === 'br' || name === 'wbr' || name === 'embed' || name === 'area' || name === 'keygen' || (!VOID_TAGS.has(name) && !FURTHEST_BLOCK_TAGS.has(name) && !RAWTEXT_TAGS.has(name)))) {
            reconstructActiveFmt();
            if (inlineDomOverflow) return null;
          }
          const parentFrame = domStack.length > 0 ? domStack[domStack.length - 1] : null;
          let isFirstChild;
          if (parentFrame) {
            isFirstChild = parentFrame.childCount === 0;
            if (parentFrame.lastChild) parentFrame.lastChild.isLastChild = false;
          } else {
            isFirstChild = bodyChildCount === 0;
            if (bodyLastChild) bodyLastChild.isLastChild = false;
          }
          const node = {
            tag: name,
            ns: 'html',
            id: typeof attrs.id === 'string' ? trimAsciiWs(attrs.id) : '',
            classes: parseClassTokens(attrs.class),
            attrs: Object.assign(Object.create(null), attrs),
            canonAttrs: null,
            style: styleVal,
            parent: parentFrame,
            depth: domStack.length,
            isFirstChild,
            isLastChild: true,
            childCount: 0,
            lastChild: null
          };
          if (parentFrame) {
            parentFrame.lastChild = node;
            parentFrame.childCount++;
            if (!parentFrame._kids) parentFrame._kids = [];
            parentFrame._kids.push(node);
          } else {
            bodyLastChild = node;
            bodyChildCount++;
          }
          if (nsStack.length > 0) node._inForeign = true;
          if (name === 'input') {
            const inType = toAsciiLower(trimAsciiWs(attrs.type || 'text'));
            const SKIP_INPUT_TYPES = new Set(['hidden', 'checkbox', 'radio', 'range', 'color', 'image', 'file']);
            const TEMPORAL_INPUT_TYPES = new Set(['date', 'time', 'month', 'week', 'datetime-local']);
            const valStr = typeof attrs.value === 'string' ? attrs.value.trim() : '';
            const isDefaultBtn = (inType === 'submit' || inType === 'reset') && attrs.value === undefined;
            if (!SKIP_INPUT_TYPES.has(inType) && (valStr.length > 0 || isDefaultBtn || TEMPORAL_INPUT_TYPES.has(inType))) {
              node.hasDirectText = true;
              registerDomBucket(node);
            }
          }
          if (name === 'main' && mainEls.length <= 64) mainEls.push(node);
          if (styleVal || (nsStack.length > 0 && !VOID_TAGS.has(name)) || (!isForeignNow && name === 'main' && domStack.length > 0)) {
            registerDomBucket(node);
          }
          return node;
        }
        return null;
      };
      const isNameBound = (ch) => Number.isNaN(ch) || isAsciiWs(ch) || ch === 62 || ch === 47;
      const reconstructActiveFmt = () => {
        if (!needsFmtReconstruct || inlineDomOverflow || activeFmt.length === 0) { needsFmtReconstruct = false; return; }
        needsFmtReconstruct = false;
        const missing = [];
        for (let ai = activeFmt.length - 1; ai >= 0; ai--) {
          const af = activeFmt[ai];
          if (af._marker) break;
          if (domStack.includes(af)) break;
          missing.push(af);
        }
        for (let mi = missing.length - 1; mi >= 0; mi--) {
          if (inlineDomOverflow || ++aaaCloneCount > MAX_AAA_CLONES || domStack.length > 64) {
            inlineDomOverflow = true;
            return;
          }
          const orig = missing[mi];
          const pf = domStack.length > 0 ? domStack[domStack.length - 1] : null;
          let isFc;
          if (pf) { isFc = pf.childCount === 0; if (pf.lastChild) pf.lastChild.isLastChild = false; }
          else { isFc = bodyChildCount === 0; if (bodyLastChild) bodyLastChild.isLastChild = false; }
          const rc = Object.assign(Object.create(null), orig, {
            parent: pf, depth: domStack.length, isFirstChild: isFc, isLastChild: true,
            hasDirectText: false, childCount: 0, lastChild: null, _kids: null, _aaaCloned: true, _bucketRegistered: false
          });
          if (pf) {
            pf.lastChild = rc; pf.childCount++;
            if (!pf._kids) pf._kids = [];
            pf._kids.push(rc);
          } else { bodyLastChild = rc; bodyChildCount++; }
          const idx = activeFmt.indexOf(orig);
          if (idx >= 0) activeFmt[idx] = rc;
          pushDomNode(rc);
          registerDomBucket(rc);
        }
      };
      const markDirectText = () => {
        if (templateFrames.length !== 0 || domStack.length === 0 || inlineDomOverflow) return;
        if (needsFmtReconstruct && nsStack.length === 0) reconstructActiveFmt();
        if (inlineDomOverflow) return;
        const topDom = domStack[domStack.length - 1];
        const wantForeign = topDom.ns !== 'html' && (FOREIGN_TEXT_IP_TAGS.has(topDom.tag) || (topDom.ns === 'svg' && topDom.tag === 'a' && svgTextDepth > 0));
        const wantHtml = topDom.ns === 'html';
        if ((wantForeign || wantHtml) && !topDom.hasDirectText) {
          topDom.hasDirectText = true;
          registerDomBucket(topDom);
        }
      };
      const bumpDepth = (nd, newD) => {
        if (inlineDomOverflow) return;
        if (newD > 64) {
          inlineDomOverflow = true;
          return;
        }
        nd.depth = newD;
        if (Array.isArray(nd._kids)) {
          for (let bi = 0; bi < nd._kids.length; bi++) {
            const ch = nd._kids[bi];
            if (ch.parent === nd) bumpDepth(ch, newD + 1);
          }
        }
      };
      const attachChild = (parent, node, newD) => {
        node.parent = parent;
        if (parent) {
          node.isFirstChild = parent.childCount === 0;
          if (parent.lastChild) parent.lastChild.isLastChild = false;
          node.isLastChild = true;
          parent.lastChild = node;
          parent.childCount++;
          if (!parent._kids) parent._kids = [];
          parent._kids.push(node);
        } else {
          node.isFirstChild = bodyChildCount === 0;
          if (bodyLastChild) bodyLastChild.isLastChild = false;
          node.isLastChild = true;
          bodyLastChild = node;
          bodyChildCount++;
        }
        bumpDepth(node, newD);
      };
      const applyAdoptionAgency = (di) => {
        if (inlineDomOverflow || aaaCloneCount >= MAX_AAA_CLONES || domStack.length > 64) {
          inlineDomOverflow = true;
          return;
        }
        const fmt = domStack[di];
        const fmtParent = fmt.parent;
        const fmtDepth = fmt.depth;
        let furthestIdx = -1;
        for (let k = di + 1; k < domStack.length; k++) {
          if (domStack[k].ns === 'html' && FURTHEST_BLOCK_TAGS.has(domStack[k].tag)) {
            furthestIdx = k;
            break;
          }
        }
        const afIdx = activeFmt.indexOf(fmt);
        if (afIdx >= 0) activeFmt.splice(afIdx, 1);
        const cloneFmtChain = (nodes, attachParent, startDepth) => {
          let prev = attachParent;
          let d = startDepth;
          for (let ni = 0; ni < nodes.length; ni++) {
            if (inlineDomOverflow || ++aaaCloneCount > MAX_AAA_CLONES || d > 64) {
              inlineDomOverflow = true;
              return { prev, d };
            }
            const sv = nodes[ni];
            const cloned = Object.assign(Object.create(null), sv, {
              parent: null, depth: 0, isFirstChild: false, isLastChild: true,
              hasDirectText: false, childCount: 0, lastChild: null, _kids: null, _aaaCloned: true, _bucketRegistered: false
            });
            attachChild(prev, cloned, d++);
            const svAi = activeFmt.indexOf(sv);
            if (svAi >= 0) activeFmt[svAi] = cloned;
            pushDomNode(cloned);
            registerDomBucket(cloned);
            prev = cloned;
          }
          return { prev, d };
        };
        if (furthestIdx < 0) {
          const survivors = [];
          for (let k = domStack.length - 1; k > di; k--) {
            if (domStack[k].ns === 'html' && INLINE_FMT_TAGS.has(domStack[k].tag)) {
              if (survivors.length >= 64) { inlineDomOverflow = true; return; }
              survivors.push(domStack[k]);
            }
          }
          survivors.reverse();
          popDomTo(di);
          cloneFmtChain(survivors, fmtParent, fmtDepth);
          return;
        }
        // HTML5 AAA step 13.3 inner-loop cap: at most 3 formatting nodes walking backward from furthestIdx - 1
        const midFmts = [];
        for (let k = furthestIdx - 1; k > di && midFmts.length < 3; k--) {
          if (domStack[k].ns === 'html' && INLINE_FMT_TAGS.has(domStack[k].tag)) midFmts.push(domStack[k]);
        }
        midFmts.reverse();
        const tailNodes = domStack.slice(furthestIdx);
        const fb = tailNodes[0];
        popDomTo(di);
        const { prev, d } = cloneFmtChain(midFmts, fmtParent, fmtDepth);
        if (inlineDomOverflow || ++aaaCloneCount > MAX_AAA_CLONES || d + 1 > 64) {
          inlineDomOverflow = true;
          return;
        }
        attachChild(prev, fb, d);
        pushDomNode(fb);
        // Reopen cloned fmt inside each open block along tailNodes, moving closed children into reopened in document order
        const openBlocks = [fb];
        for (let ti = 1; ti < tailNodes.length; ti++) {
          const tn = tailNodes[ti];
          if (tn.ns === 'html' && FURTHEST_BLOCK_TAGS.has(tn.tag)) openBlocks.push(tn);
        }
        const openBlockSet = new Set(openBlocks.slice(1));
        for (let bi = 0; bi < openBlocks.length; bi++) {
          if (inlineDomOverflow || ++aaaCloneCount > MAX_AAA_CLONES || d + bi + 1 > 64) {
            inlineDomOverflow = true;
            return;
          }
          const blk = openBlocks[bi];
          const reopened = Object.assign(Object.create(null), fmt, {
            parent: blk, depth: d + bi + 1, isFirstChild: true, isLastChild: true,
            hasDirectText: false, childCount: 0, lastChild: null, _kids: [], _aaaCloned: true, _bucketRegistered: false
          });
          registerDomBucket(reopened);
          const origKids = Array.isArray(blk._kids) ? blk._kids : [];
          const keptBlocks = [];
          const reopenedKids = [];
          for (let ki = 0; ki < origKids.length; ki++) {
            const kid = origKids[ki];
            if (kid !== reopened && kid.parent === blk) {
              if (openBlockSet.has(kid)) {
                bumpDepth(kid, d + bi + 1);
                kid.isFirstChild = false;
                kid.isLastChild = false;
                keptBlocks.push(kid);
              } else {
                kid.parent = reopened;
                bumpDepth(kid, d + bi + 2);
                kid.isFirstChild = reopenedKids.length === 0;
                kid.isLastChild = false;
                reopenedKids.push(kid);
              }
            }
          }
          if (reopenedKids.length > 0) {
            reopenedKids[reopenedKids.length - 1].isLastChild = true;
            reopened.lastChild = reopenedKids[reopenedKids.length - 1];
            reopened.childCount = reopenedKids.length;
            reopened._kids = reopenedKids;
          }
          if (keptBlocks.length > 0) {
            reopened.isLastChild = false;
            keptBlocks[keptBlocks.length - 1].isLastChild = true;
            blk.lastChild = keptBlocks[keptBlocks.length - 1];
            blk.childCount = 1 + keptBlocks.length;
            blk._kids = [reopened, ...keptBlocks];
          } else {
            blk.lastChild = reopened;
            blk.childCount = 1;
            blk._kids = [reopened];
          }
        }
        // Keep openBlocks (fb..lastBlk) on domStack with exact parents and depth, reopening intermediate inline formatting elements (e.g. <em>) around openBlocks
        let curD = d + 1;
        for (let bi = 1; bi < openBlocks.length; bi++) {
          const tn = openBlocks[bi];
          const prevBlk = openBlocks[bi - 1];
          const pIdx = tailNodes.indexOf(prevBlk);
          const tIdx = tailNodes.indexOf(tn);
          let attachParent = prevBlk;
          for (let mi = pIdx + 1; mi < tIdx; mi++) {
            const mid = tailNodes[mi];
            if (mid.ns === 'html' && INLINE_FMT_TAGS.has(mid.tag)) {
              if (inlineDomOverflow || ++aaaCloneCount > MAX_AAA_CLONES || curD > 64) {
                inlineDomOverflow = true;
                return;
              }
              const midClone = Object.assign(Object.create(null), mid, {
                parent: null, depth: 0, isFirstChild: false, isLastChild: true,
                hasDirectText: false, childCount: 0, lastChild: null, _kids: null, _aaaCloned: true, _bucketRegistered: false
              });
              attachChild(attachParent, midClone, curD++);
              pushDomNode(midClone);
              registerDomBucket(midClone);
              attachParent = midClone;
            }
          }
          if (tn.parent !== attachParent) attachChild(attachParent, tn, curD);
          else bumpDepth(tn, curD);
          curD++;
          pushDomNode(tn);
        }
      };
      while (i < len) {
        const lt = src.indexOf('<', i);
        if (lt < 0) {
          const tail = src.slice(i);
          const decodedTail = tail.includes('&') ? decodeHtmlEntities(tail, false) : tail;
          if (trimAsciiWs(decodedTail).length > 0) {
            if (!sawPreDoctypeContent) sawPreDoctypeContent = true;
            if (templateFrames.length === 0 && nsStack.length === 0) { headState = 2; inHeadNoscript = false; }
            markDirectText();
          }
          appendForeignStyleText(tail);
          break;
        }
        if (lt > i) {
          const seg = src.slice(i, lt);
          const decodedSeg = seg.includes('&') ? decodeHtmlEntities(seg, false) : seg;
          if (trimAsciiWs(decodedSeg).length > 0) {
            if (!sawPreDoctypeContent) sawPreDoctypeContent = true;
            if (templateFrames.length === 0 && nsStack.length === 0) { headState = 2; inHeadNoscript = false; }
            markDirectText();
          }
          appendForeignStyleText(seg);
        }
        if (nsStack.length > 0 && nsStack[nsStack.length - 1].ip === 'none' && src.startsWith('<![CDATA[', lt)) {
          const ce = src.indexOf(']]>', lt + 9);
          appendForeignStyleText(ce >= 0 ? src.slice(lt + 9, ce) : src.slice(lt + 9), true);
          i = ce >= 0 ? ce + 3 : len;
          continue;
        }
        if (src.startsWith('<!--', lt)) {
          if (src.charCodeAt(lt + 4) === 62) { i = lt + 5; continue; }
          if (src.charCodeAt(lt + 4) === 45 && src.charCodeAt(lt + 5) === 62) { i = lt + 6; continue; }
          let p = lt + 4;
          let closed = false;
          while (p < len) {
            const d = src.indexOf('--', p);
            if (d < 0) break;
            if (src.charCodeAt(d + 2) === 62) { i = d + 3; closed = true; break; }
            if (src.charCodeAt(d + 2) === 33 && src.charCodeAt(d + 3) === 62) { i = d + 4; closed = true; break; }
            p = d + 1;
          }
          if (!closed) i = len;
          continue;
        }
        const nc = src.charCodeAt(lt + 1);
        if (nc === 33) {
          if (!sawPreDoctypeContent && templateFrames.length === 0 && tags.size === 0 && matchAsciiAt(src, lt + 2, 'doctype')) {
            let p = lt + 9;
            if (p < len && isAsciiWs(src.charCodeAt(p))) {
              while (p < len && isAsciiWs(src.charCodeAt(p))) p++;
              if (matchAsciiAt(src, p, 'html')) {
                p += 4;
                while (p < len && isAsciiWs(src.charCodeAt(p))) p++;
                if (p < len && src.charCodeAt(p) === 62) hasDoctype = true;
              }
            }
          }
          sawPreDoctypeContent = true;
          const gt = src.indexOf('>', lt + 2);
          i = gt >= 0 ? gt + 1 : len;
          continue;
        }
        if (nc === 63) {
          sawPreDoctypeContent = true;
          const gt = src.indexOf('>', lt + 2);
          i = gt >= 0 ? gt + 1 : len;
          continue;
        }
        if (nc === 47) {
          if (isAsciiAlpha(src.charCodeAt(lt + 2))) {
            let p = lt + 2;
            while (p < len && !isNameBound(src.charCodeAt(p))) p++;
            const endName = toAsciiLower(src.slice(lt + 2, p));
            const minFrame = templateFrames.length > 0 ? templateFrames[templateFrames.length - 1] : 0;
            let matchedFrame = -1;
            let hasHtmlBarrier = false;
            let barrierSi = -1;
            for (let si = nsStack.length - 1; si >= minFrame; si--) {
              const fr = nsStack[si];
              if (fr.ip !== 'none') {
                const upper = si + 1 < nsStack.length ? nsStack[si + 1].domStackLen : domStack.length;
                let hasHtmlChild = false;
                for (let dk = fr.innerDomMin; dk < upper; dk++) {
                  if (domStack[dk].ns === 'html') { hasHtmlChild = true; break; }
                }
                if (hasHtmlChild) { hasHtmlBarrier = true; barrierSi = si; break; }
                if (fr.tag === endName) { matchedFrame = si; break; }
                hasHtmlBarrier = true; barrierSi = si; break;
              }
              if (fr.tag === endName) { matchedFrame = si; break; }
            }
            if (matchedFrame >= 0) {
              popNsTo(matchedFrame);
            } else if (endName === 'template' && templateFrames.length > 0) {
              const savedLen = templateFrames.pop();
              popNsTo(savedLen);
            } else if (hasHtmlBarrier && templateFrames.length === 0) {
              const domMin = nsStack[barrierSi].innerDomMin;
              const isInlineFmt = INLINE_FMT_TAGS.has(endName);
              const selfIsStop = HTML_SCOPE_STOP.has(endName);
              if (inlineDomOverflow && isInlineFmt) { popNsTo(barrierSi + 1); break; }
              for (let di = domStack.length - 1; di >= domMin; di--) {
                const dn = domStack[di];
                if (dn.ns !== 'html') continue;
                if (dn.tag === endName) {
                  popNsTo(barrierSi + 1);
                  if (isInlineFmt && di < domStack.length - 1) applyAdoptionAgency(di);
                  else popDomTo(di);
                  break;
                }
                if (isInlineFmt ? HTML_SCOPE_STOP.has(dn.tag) : (!selfIsStop && HTML_SCOPE_STOP.has(dn.tag))) break;
              }
            } else if (!inlineDomOverflow && templateFrames.length === 0 && nsStack.length > 0 && isForeignForTag(endName) && INLINE_FMT_TAGS.has(endName)) {
              for (let di = domStack.length - 1; di >= 0; di--) {
                const dn = domStack[di];
                if (dn.ns !== 'html') continue;
                if (dn.tag === endName) {
                  popNsTo(0);
                  if (di < domStack.length - 1) applyAdoptionAgency(di);
                  else popDomTo(di);
                  break;
                }
                if (HTML_SCOPE_STOP.has(dn.tag)) break;
              }
            } else if (templateFrames.length === 0 && (nsStack.length === 0 || !isForeignForTag(endName))) {
              let ignoreEndTag = false;
              if (nsStack.length === 0 && headState < 2) {
                if (inHeadNoscript && scriptingDisabled) {
                  if (endName === 'noscript') {
                    inHeadNoscript = false;
                    ignoreEndTag = true;
                  } else if (endName === 'br') {
                    inHeadNoscript = false;
                    headState = 2;
                  } else {
                    ignoreEndTag = true;
                  }
                } else if (endName === 'head' && headState === 0) {
                  headState = 1;
                  inHeadNoscript = false;
                  ignoreEndTag = true;
                } else if (endName === 'br' || endName === 'body' || endName === 'html') {
                  headState = 2;
                  inHeadNoscript = false;
                }
              }
              if (!ignoreEndTag) {
                const domMin = (nsStack.length > 0 && typeof nsStack[nsStack.length - 1].innerDomMin === 'number') ? nsStack[nsStack.length - 1].innerDomMin : 0;
                if (INLINE_FMT_TAGS.has(endName)) {
                  if (!inlineDomOverflow) {
                    const recomputeMissingFmt = () => {
                      let stillMissing = false;
                      for (let ak = activeFmt.length - 1; ak >= 0; ak--) {
                        const afe = activeFmt[ak];
                        if (afe._marker) break;
                        if (!domStack.includes(afe)) { stillMissing = true; break; }
                      }
                      needsFmtReconstruct = stillMissing;
                    };
                    let foundOnStack = false;
                    for (let di = domStack.length - 1; di >= domMin; di--) {
                      const dtg = domStack[di].tag;
                      if (dtg === endName) {
                        foundOnStack = true;
                        if (di < domStack.length - 1) applyAdoptionAgency(di);
                        else {
                          const ai = activeFmt.indexOf(domStack[di]);
                          if (ai >= 0) activeFmt.splice(ai, 1);
                          popDomTo(di);
                          recomputeMissingFmt();
                        }
                        break;
                      }
                      if (HTML_SCOPE_STOP.has(dtg)) break;
                    }
                    if (!foundOnStack) {
                      for (let ak = activeFmt.length - 1; ak >= 0; ak--) {
                        const afe = activeFmt[ak];
                        if (afe._marker) break;
                        if (afe.tag === endName) {
                          activeFmt.splice(ak, 1);
                          recomputeMissingFmt();
                          break;
                        }
                      }
                    }
                  }
                } else {
                  const selfIsStop = HTML_SCOPE_STOP.has(endName);
                  for (let di = domStack.length - 1; di >= domMin; di--) {
                    const dtg = domStack[di].tag;
                    if (dtg === endName) {
                      popDomTo(di);
                      if (['table', 'td', 'th', 'caption', 'applet', 'marquee', 'object', 'template'].includes(endName)) {
                        while (activeFmt.length > 0) {
                          const poppedAf = activeFmt.pop();
                          if (poppedAf._marker && poppedAf.tag === endName) break;
                        }
                        let stillMissing = false;
                        for (let ak = activeFmt.length - 1; ak >= 0; ak--) {
                          const afe = activeFmt[ak];
                          if (afe._marker) break;
                          if (!domStack.includes(afe)) { stillMissing = true; break; }
                        }
                        needsFmtReconstruct = stillMissing;
                      }
                      break;
                    }
                    if (!selfIsStop && HTML_SCOPE_STOP.has(dtg)) break;
                  }
                }
              }
            }
            i = skipTagRest(src, p);
          } else {
            const gt = src.indexOf('>', lt + 2);
            i = gt >= 0 ? gt + 1 : len;
          }
          continue;
        }
        if (!isAsciiAlpha(nc)) {
          sawPreDoctypeContent = true;
          if (templateFrames.length === 0 && nsStack.length === 0) { headState = 2; inHeadNoscript = false; }
          appendForeignStyleText('<');
          i = lt + 1;
          continue;
        }
        sawPreDoctypeContent = true;
        let p = lt + 1;
        while (p < len && !isNameBound(src.charCodeAt(p))) p++;
        const tagName = toAsciiLower(src.slice(lt + 1, p));
        const attrs = Object.create(null);
        let selfClosing = false;
        while (p < len) {
          let ch = src.charCodeAt(p);
          while (p < len && ch <= 32 && (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13)) ch = src.charCodeAt(++p);
          if (p >= len) break;
          if (ch === 62) { p++; break; }
          if (ch === 47) {
            if (src.charCodeAt(p + 1) === 62) { selfClosing = true; p += 2; break; }
            p++;
            continue;
          }
          const ks = p;
          let isUpper = false;
          while (p < len) {
            const ac = src.charCodeAt(p);
            if (ac <= 32 ? (ac === 32 || ac === 9 || ac === 10 || ac === 12 || ac === 13) : ((ac === 61 && p > ks) || ac === 62 || ac === 47)) break;
            if (ac >= 65 && ac <= 90) isUpper = true;
            p++;
          }
          const rawAttr = src.slice(ks, p);
          const attrName = isUpper ? toAsciiLower(rawAttr) : rawAttr;
          const isDup = attrName.length > 0 && (attrName in attrs);
          ch = src.charCodeAt(p);
          while (p < len && ch <= 32 && (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13)) ch = src.charCodeAt(++p);
          let val = '';
          if (p < len && ch === 61) {
            ch = src.charCodeAt(++p);
            while (p < len && ch <= 32 && (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13)) ch = src.charCodeAt(++p);
            if (p < len && (ch === 34 || ch === 39)) {
              const vs = ++p;
              const qe = src.indexOf(ch === 34 ? '"' : "'", p);
              p = qe >= 0 ? qe : len;
              if (!isDup) {
                const rawVal = src.slice(vs, p);
                val = rawVal.includes('&') ? decodeHtmlEntities(rawVal, true) : rawVal;
              }
              if (p < len) p++;
            } else {
              const vs = p;
              while (p < len) {
                const ac = src.charCodeAt(p);
                if (ac === 62 || (ac <= 32 && (ac === 32 || ac === 9 || ac === 10 || ac === 12 || ac === 13))) break;
                p++;
              }
              if (!isDup) {
                const rawVal = src.slice(vs, p);
                val = rawVal.includes('&') ? decodeHtmlEntities(rawVal, true) : rawVal;
              }
            }
          }
          if (attrName.length > 0 && !isDup) attrs[attrName] = val;
        }
        const isBreakout = FOREIGN_BREAKOUT_TAGS.has(tagName)
          || (tagName === 'font' && (hasOwn.call(attrs, 'color') || hasOwn.call(attrs, 'face') || hasOwn.call(attrs, 'size')));
        if (isForeignForTag(tagName) && isBreakout) {
          const minFrame = templateFrames.length > 0 ? templateFrames[templateFrames.length - 1] : 0;
          let keep = nsStack.length;
          while (keep > minFrame && nsStack[keep - 1].ip === 'none') keep--;
          popNsTo(keep);
        }
        const isForeignNow = isForeignForTag(tagName);
        if (!isForeignNow && templateFrames.length === 0 && nsStack.length === 0 && headState < 2) {
          if (inHeadNoscript && scriptingDisabled) {
            if (tagName === 'head' || tagName === 'noscript') {
              i = p;
              continue;
            }
            if (!HEAD_NOSCRIPT_ALLOWED_TAGS.has(tagName)) {
              inHeadNoscript = false;
              if (!HEAD_ALLOWED_TAGS.has(tagName)) {
                headState = 2;
              }
            }
          } else {
            if (headState === 1 && tagName === 'noscript') {
              headState = 2;
            } else if (tagName === 'body' || !HEAD_ALLOWED_TAGS.has(tagName)) {
              headState = 2;
            } else if (tagName === 'noscript' && scriptingDisabled) {
              inHeadNoscript = true;
            }
          }
        }
        if (tagName === 'template') {
          if (!isForeignNow) {
            recordNonHtmlSibling();
            templateFrames.push(nsStack.length);
            i = p;
            continue;
          }
          if (!selfClosing && nsStack.length >= 256) { foreignNestingOverflow = true; i = p; continue; }
          const preDomLen = domStack.length;
          const tNode = attachForeignDomNode('template', attrs, nsStack[nsStack.length - 1].ns);
          if (!selfClosing) {
            if (tNode) pushDomNode(tNode);
            pushNsFrame({ ns: nsStack[nsStack.length - 1].ns, tag: 'template', ip: 'none', styleBuf: null, domStackLen: preDomLen, innerDomMin: domStack.length });
          }
          i = p;
          continue;
        }
        if (tagName === 'svg' || tagName === 'math') {
          if (!selfClosing && nsStack.length >= 256) { foreignNestingOverflow = true; i = p; continue; }
          const preDomLen = domStack.length;
          pushTag(tagName, attrs, true);
          const fgNode = attachForeignDomNode(tagName, attrs, tagName);
          if (!selfClosing) {
            if (fgNode) pushDomNode(fgNode);
            pushNsFrame({ ns: tagName, tag: tagName, ip: 'none', styleBuf: null, domStackLen: preDomLen, innerDomMin: domStack.length });
          }
          i = p;
          continue;
        }
        if (isForeignNow) {
          const curNs = nsStack[nsStack.length - 1].ns;
          const ipKind = (curNs === 'svg' && (tagName === 'foreignobject' || tagName === 'desc' || tagName === 'title'))
            ? 'html'
            : ((curNs === 'math' && (tagName === 'mi' || tagName === 'mo' || tagName === 'mn' || tagName === 'ms' || tagName === 'mtext'))
              ? 'mathml-text'
              : ((curNs === 'math' && tagName === 'annotation-xml')
                ? ((toAsciiLower(attrs.encoding || '') === 'text/html' || toAsciiLower(attrs.encoding || '') === 'application/xhtml+xml') ? 'html' : 'none')
                : null));
          if (ipKind === 'html' || ipKind === 'mathml-text') {
            if (!selfClosing && nsStack.length >= 256) { foreignNestingOverflow = true; i = p; continue; }
            const preDomLen = domStack.length;
            pushTag(tagName, attrs, true);
            const ipNode = attachForeignDomNode(tagName, attrs, curNs);
            if (!selfClosing) {
              if (ipNode) pushDomNode(ipNode);
              pushNsFrame({ ns: curNs, tag: tagName, ip: ipKind, styleBuf: null, domStackLen: preDomLen, innerDomMin: domStack.length });
            }
            i = p;
            continue;
          }
          if (selfClosing) {
            attachForeignDomNode(tagName, attrs, curNs);
          } else {
            if (nsStack.length >= 256) { foreignNestingOverflow = true; i = p; continue; }
            const preDomLen = domStack.length;
            const fNode = attachForeignDomNode(tagName, attrs, curNs);
            if (fNode) pushDomNode(fNode);
            if (ipKind === 'none' || (curNs === 'math' && (tagName === 'mglyph' || tagName === 'malignmark'))) {
              pushNsFrame({ ns: curNs, tag: tagName, ip: 'none', styleBuf: null, domStackLen: preDomLen, innerDomMin: domStack.length });
            } else if (tagName === 'style') {
              if (pushNsFrame({ ns: curNs, tag: 'style', ip: 'none', styleBuf: '', domStackLen: preDomLen, innerDomMin: domStack.length })) {
                openForeignStyleCount++;
              }
            } else {
              pushNsFrame({ ns: curNs, tag: tagName, ip: 'none', styleBuf: null, domStackLen: preDomLen, innerDomMin: domStack.length });
            }
          }
        }
        if (!isForeignNow && templateFrames.length === 0) {
          const domMin = (nsStack.length > 0 && typeof nsStack[nsStack.length - 1].innerDomMin === 'number') ? nsStack[nsStack.length - 1].innerDomMin : 0;
          if (openP > 0 && P_CLOSE_TAGS.has(tagName)) {
            for (let di = domStack.length - 1; di >= domMin; di--) {
              const dtg = domStack[di].tag;
              if (dtg === 'p') { popDomTo(di); break; }
              if (BUTTON_SCOPE_STOP.has(dtg)) break;
            }
          }
          if (tagName === 'li' && openLi > 0) {
            for (let di = domStack.length - 1; di >= domMin; di--) {
              const dtg = domStack[di].tag;
              if (dtg === 'li') { popDomTo(di); break; }
              if (HTML_SPECIAL_NOT_ADP.has(dtg)) break;
            }
          } else if ((tagName === 'dt' || tagName === 'dd') && openDtDd > 0) {
            for (let di = domStack.length - 1; di >= domMin; di--) {
              const dtg = domStack[di].tag;
              if (dtg === 'dt' || dtg === 'dd') { popDomTo(di); break; }
              if (HTML_SPECIAL_NOT_ADP.has(dtg)) break;
            }
          } else if (HEADING_TAGS.has(tagName) && domStack.length > domMin && HEADING_TAGS.has(domStack[domStack.length - 1].tag)) {
            popDomTo(domStack.length - 1);
          } else if (tagName === 'optgroup') {
            if (domStack.length > domMin && domStack[domStack.length - 1].tag === 'option') popDomTo(domStack.length - 1);
            if (domStack.length > domMin && domStack[domStack.length - 1].tag === 'optgroup') popDomTo(domStack.length - 1);
          } else if (tagName === 'option' && domStack.length > domMin && domStack[domStack.length - 1].tag === 'option') {
            popDomTo(domStack.length - 1);
          } else if ((tagName === 'td' || tagName === 'th') && openTdTh > 0) {
            for (let di = domStack.length - 1; di >= domMin; di--) {
              const dtg = domStack[di].tag;
              if (dtg === 'td' || dtg === 'th') { popDomTo(di); break; }
              if (TABLE_CELL_STOP.has(dtg)) break;
            }
          } else if (tagName === 'tr' && openTable > 0) {
            let foundBodyStop = -1;
            for (let di = domStack.length - 1; di >= domMin; di--) {
              const dtg = domStack[di].tag;
              if (TABLE_BODY_STOP.has(dtg)) {
                if (dtg !== 'template' && dtg !== 'html') foundBodyStop = di;
                break;
              }
            }
            if (foundBodyStop >= 0) popDomTo(foundBodyStop + 1);
          } else if ((tagName === 'tbody' || tagName === 'thead' || tagName === 'tfoot' || tagName === 'caption' || tagName === 'colgroup') && openTable > 0) {
            let foundTbl = -1;
            for (let di = domStack.length - 1; di >= domMin; di--) {
              const dtg = domStack[di].tag;
              if (dtg === 'table') { foundTbl = di; break; }
              if (dtg === 'template' || dtg === 'html') break;
            }
            if (foundTbl >= 0) popDomTo(foundTbl + 1);
          }
          if (tagName === 'a') {
            for (let di = domStack.length - 1; di >= domMin; di--) {
              const dn = domStack[di];
              if (dn.ns === 'html' && dn.tag === 'a') {
                applyAdoptionAgency(di);
                break;
              }
              if (dn.ns === 'html' && HTML_SCOPE_STOP.has(dn.tag)) break;
            }
          }
        }
        const domNode = pushTag(tagName, attrs, isForeignNow);
        if (isForeignNow) {
          i = p;
          continue;
        }
        if (tagName === 'noscript') {
          if (!scriptingDisabled && templateFrames.length === 0) {
            let sFrom = p, closeIdx = -1, closeEnd = len;
            while (sFrom < len) {
              const cand = src.indexOf('</', sFrom);
              if (cand < 0) break;
              if (matchAsciiAt(src, cand + 2, 'noscript') && isNameBound(src.charCodeAt(cand + 10))) {
                closeIdx = cand;
                closeEnd = skipTagRest(src, cand + 10);
                break;
              }
              sFrom = cand + 2;
            }
            i = closeIdx >= 0 ? closeEnd : len;
            continue;
          }
          if (templateFrames.length === 0 && domNode !== null) {
            pushDomNode(domNode);
          }
          i = p;
          continue;
        }
        if (tagName === 'plaintext') {
          i = len;
          break;
        }
        if (tagName === 'script') {
          let state = 0;
          let sPos = p;
          let closedAt = -1;
          let bodyEnd = len;
          while (sPos < len) {
            const ch = src.charCodeAt(sPos);
            if (state === 0) {
              if (ch === 60) {
                if (src.startsWith('<!--', sPos)) {
                  if (src.charCodeAt(sPos + 4) === 62) { sPos += 5; continue; }
                  if (src.charCodeAt(sPos + 4) === 45 && src.charCodeAt(sPos + 5) === 62) { sPos += 6; continue; }
                  state = 1; sPos += 4; continue;
                }
                if (matchAsciiAt(src, sPos, '</script') && isNameBound(src.charCodeAt(sPos + 8))) {
                  bodyEnd = sPos;
                  closedAt = skipTagRest(src, sPos + 8);
                  break;
                }
              }
              sPos++;
            } else if (state === 1) {
              if (src.startsWith('-->', sPos)) { state = 0; sPos += 3; continue; }
              if (src.charCodeAt(sPos) === 60) {
                if (matchAsciiAt(src, sPos, '</script') && isNameBound(src.charCodeAt(sPos + 8))) {
                  bodyEnd = sPos;
                  closedAt = skipTagRest(src, sPos + 8);
                  break;
                }
                if (matchAsciiAt(src, sPos, '<script') && isNameBound(src.charCodeAt(sPos + 7))) {
                  state = 2; sPos += 7; continue;
                }
              }
              sPos++;
            } else {
              if (src.startsWith('-->', sPos)) { state = 0; sPos += 3; continue; }
              if (matchAsciiAt(src, sPos, '</script') && isNameBound(src.charCodeAt(sPos + 8))) {
                state = 1; sPos += 8; continue;
              }
              sPos++;
            }
          }
          if (templateFrames.length === 0) {
            const rawScriptBody = src.slice(p, Math.max(p, bodyEnd));
            inlineScripts.push({ isForeign: false, hasSrc: hasOwn.call(attrs, 'src'), body: rawScriptBody });
          }
          i = closedAt >= 0 ? closedAt : len;
          continue;
        }
        if (RAWTEXT_TAGS.has(tagName)) {
          let sFrom = p;
          let closeIdx = -1;
          let closeEnd = len;
          while (sFrom < len) {
            const cand = src.indexOf('</', sFrom);
            if (cand < 0) break;
            if (matchAsciiAt(src, cand + 2, tagName) && isNameBound(src.charCodeAt(cand + 2 + tagName.length))) {
              closeIdx = cand;
              closeEnd = skipTagRest(src, cand + 2 + tagName.length);
              break;
            }
            sFrom = cand + 2;
          }
          if (templateFrames.length === 0) {
            const rawInner = closeIdx >= 0 ? src.slice(p, closeIdx) : src.slice(p, len);
            if (tagName === 'style') styles.push(rawInner);
            else if (tagName === 'title' && nsStack.length === 0 && titleText === null) titleText = rawInner;
            else if (tagName === 'textarea' && domNode !== null) {
              const decTa = rawInner.includes('&') ? decodeHtmlEntities(rawInner, false) : rawInner;
              if (trimAsciiWs(decTa).length > 0) {
                domNode.hasDirectText = true;
                registerDomBucket(domNode);
              }
            }
          }
          i = closeIdx >= 0 ? closeEnd : len;
        } else {
          if (domNode !== null && !VOID_TAGS.has(tagName) && tagName !== 'html' && tagName !== 'body' && tagName !== 'head') {
            pushDomNode(domNode);
            if (INLINE_FMT_TAGS.has(tagName) && activeFmt.length < 64) activeFmt.push(domNode);
            else if (['table', 'td', 'th', 'caption', 'applet', 'marquee', 'object', 'template'].includes(tagName) && activeFmt.length < 128) {
              activeFmt.push({ _marker: true, tag: tagName });
            }
          }
          i = p;
        }
      }
      popNsTo(0);
      for (const bMap of parentBucketMap.values()) {
        for (const bucket of bMap.values()) {
          const picks = [];
          for (const nd of [bucket.first, bucket.mid, bucket.last]) {
            if (nd && !picks.includes(nd)) picks.push(nd);
          }
          for (const nd of picks) {
            const ancestors = [];
            let cur = nd.parent;
            while (cur) {
              ancestors.push({
                tag: cur.tag, ns: cur.ns || 'html', id: cur.id, classes: cur.classes, attrs: cur.attrs,
                canonAttrs: getCanonAttrs(cur), style: cur.style,
                hasDirectText: Boolean(cur.hasDirectText),
                isFirstChild: cur.isFirstChild, isLastChild: cur.isLastChild
              });
              cur = cur.parent;
            }
            ancestors.reverse();
            inlineEls.push({
              tag: nd.tag, ns: nd.ns || 'html', id: nd.id, classes: nd.classes, attrs: nd.attrs,
              canonAttrs: getCanonAttrs(nd), style: nd.style,
              hasDirectText: Boolean(nd.hasDirectText),
              isFirstChild: nd.isFirstChild, isLastChild: nd.isLastChild,
              _inForeign: Boolean(nd._inForeign),
              _aaaCloned: Boolean(nd._aaaCloned),
              ancestors
            });
          }
        }
      }
      const mainNodes = mainEls.map(nd => {
        const ancestors = [];
        let cur = nd.parent;
        while (cur) {
          ancestors.push({
            tag: cur.tag, ns: cur.ns || 'html', id: cur.id, classes: cur.classes, attrs: cur.attrs,
            canonAttrs: getCanonAttrs(cur), style: cur.style,
            hasDirectText: Boolean(cur.hasDirectText),
            isFirstChild: cur.isFirstChild, isLastChild: cur.isLastChild
          });
          cur = cur.parent;
        }
        ancestors.reverse();
        return {
          tag: nd.tag, ns: nd.ns || 'html', id: nd.id, classes: nd.classes, attrs: nd.attrs,
          canonAttrs: getCanonAttrs(nd), style: nd.style,
          hasDirectText: Boolean(nd.hasDirectText),
          isFirstChild: nd.isFirstChild, isLastChild: nd.isLastChild,
          ancestors
        };
      });
      return { tags, styles, srcdocDocs, srcdocCssBytes, inlineStyles, inlineEls, inlineScripts, eventHandlerAttrs, htmlNode, bodyNode, inlineDomOverflow, foreignNestingOverflow, titleText, hasDoctype, resourceUrls, extraCspMetas, headCspMetas, mainNodes };
    };

    const parsedDoc = scanHtml(htmlString, 0, false);
    const jsOffDoc = HAS_NOSCRIPT_RE.test(htmlString) ? scanHtml(htmlString, 0, true) : null;
    const getTags = (name) => parsedDoc.tags.get(name) || [];
    const findings = [];

    // 1. DOCTYPE and HTML lang
    if (!parsedDoc.hasDoctype) {
      findings.push({ rule: 'document-doctype', message: 'Missing <!doctype html>' });
    }
    const hasLang = getTags('html').some(a => typeof a.lang === 'string' && /^[a-z]{2}(-[a-z0-9]+)?$/i.test(trimAsciiWs(a.lang)));
    if (!hasLang) {
      findings.push({ rule: 'html-has-lang', message: 'Missing valid lang attribute on <html>' });
    }

    // 2. Viewport and Title
    const metaTags = getTags('meta');
    if (!metaTags.some(a => toAsciiLower(a.name || '') === 'viewport')) {
      findings.push({ rule: 'viewport-meta', message: 'Missing viewport meta tag' });
    }
    const cleanTitle = parsedDoc.titleText !== null
      ? decodeHtmlEntities(parsedDoc.titleText, false).replace(BIDI_CTRL_RE, '').replace(BLANK_TITLE_RE, '')
      : null;
    const titleMatch = cleanTitle !== null ? [cleanTitle, cleanTitle] : null;
    if (!titleMatch || !titleMatch[1].trim()) {
      findings.push({ rule: 'document-title', message: 'Missing or empty <title>' });
    }

    // 3. Skip link (HTML5 ASCII-whitespace-delimited exact case-sensitive token)
    const hasSkipLink = getTags('a').some(a => a.href === '#main' && typeof a.class === 'string' && a.class.split(/[ \t\n\f\r]+/).some(tok => tok === 'skip-link'));
    if (!hasSkipLink) {
      findings.push({ rule: 'bypass-skip-link', message: 'Missing keyboard skip-link to #main' });
    }

    // 4. Landmarks
    const hasMain = getTags('main').some(a => a.id === 'main');
    if (!hasMain) {
      findings.push({ rule: 'landmark-main', message: 'Missing main landmark with id="main"' });
    }

    // 5. Canvas accessible name and role
    const hasCanvas = getTags('canvas').some(a => toAsciiLower(a.role || '') === 'img' && typeof a['aria-label'] === 'string' && trimAsciiWs(a['aria-label']).length > 0);
    if (!hasCanvas) {
      findings.push({ rule: 'canvas-accessible-name', message: 'Canvas must have role="img" and non-empty aria-label' });
    }

    // 6. Heading hierarchy
    if (getTags('h1').length === 0) {
      findings.push({ rule: 'heading-order-h1', message: 'Document must contain at least one <h1>' });
    }

    // 7. Strict offline allowlist CSP verification across ALL CSP meta tags
    const ALLOWED_CSP_DIRS = new Set([
      'default-src', 'script-src', 'script-src-elem', 'style-src', 'style-src-elem',
      'img-src', 'font-src', 'connect-src', 'media-src', 'object-src',
      'child-src', 'frame-src', 'worker-src', 'manifest-src', 'base-uri', 'form-action',
      'upgrade-insecure-requests', 'block-all-mixed-content'
    ]);
    const NO_ARG_CSP_DIRS = new Set(['upgrade-insecure-requests', 'block-all-mixed-content']);
    const DATA_BLOB_DIRS = new Set(['img-src', 'font-src', 'media-src']);
    const HASH_CSP_DIRS = new Set(['script-src', 'script-src-elem', 'style-src', 'style-src-elem']);
    const HASH_SRC_RE = /^'(?:[sS][hH][aA]256-(?:[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=?|[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]=?)|[sS][hH][aA]384-(?:[A-Za-z0-9+/]{64}|[A-Za-z0-9_-]{64})|[sS][hH][aA]512-(?:[A-Za-z0-9+/]{85}[AQgw](?:==)?|[A-Za-z0-9_-]{85}[AQgw](?:==)?))'$/;
    const isStrictOfflineCspMeta = (a) => {
      if (typeof a.content !== 'string' || /[^\x20-\x7e]|,/.test(a.content)) return false;
      const content = trimAsciiWs(a.content);
      if (!content) return false;
      const seenDirs = new Set();
      let defaultSrcVals = null;
      for (const rawDir of content.split(';')) {
        const d = trimAsciiWs(rawDir);
        if (!d) continue;
        const parts = d.split(/[ \t\n\f\r]+/);
        const name = toAsciiLower(parts[0]);
        if (!ALLOWED_CSP_DIRS.has(name) || seenDirs.has(name)) return false;
        seenDirs.add(name);
        const rawSources = parts.slice(1);
        if (NO_ARG_CSP_DIRS.has(name)) {
          if (rawSources.length !== 0) return false;
          continue;
        }
        if (rawSources.length === 0) return false;
        const lowSources = rawSources.map(toAsciiLower);
        if (lowSources.length > 1 && lowSources.includes("'none'")) return false;
        for (let si = 0; si < rawSources.length; si++) {
          const rawSrc = rawSources[si];
          const low = lowSources[si];
          const ok = low === "'none'"
            || (HASH_CSP_DIRS.has(name) && HASH_SRC_RE.test(rawSrc))
            || (DATA_BLOB_DIRS.has(name) && (low === 'data:' || low === 'blob:'));
          if (!ok) return false;
        }
        if (name === 'default-src') defaultSrcVals = lowSources;
      }
      return seenDirs.has('default-src') && seenDirs.has('base-uri') && seenDirs.has('form-action');
    };
    const cspMetas = metaTags.filter(a => toAsciiLower(a['http-equiv'] || '') === 'content-security-policy');
    const jsOffCspMetas = jsOffDoc ? (jsOffDoc.tags.get('meta') || []).filter(a => toAsciiLower(a['http-equiv'] || '') === 'content-security-policy') : [];
    const hasStrongCSP = parsedDoc.headCspMetas.length > 0
      && (!jsOffDoc || jsOffDoc.headCspMetas.length > 0)
      && cspMetas.every(isStrictOfflineCspMeta)
      && jsOffCspMetas.every(isStrictOfflineCspMeta)
      && parsedDoc.extraCspMetas.every(isStrictOfflineCspMeta)
      && (!jsOffDoc || jsOffDoc.extraCspMetas.every(isStrictOfflineCspMeta));
    if (!hasStrongCSP) {
      findings.push({ rule: 'security-csp', message: 'Missing strict Content-Security-Policy meta tag' });
    }

    // 7b. SEC-R44-009 / R46 #5 / R47 #6: CSP3 first-directive-wins, hash intersection, BigInt FIPS 180-4 SHA-384/512 browser fallback
    const nodeCrypto = (typeof require === 'function') ? (() => { try { return require('node:crypto'); } catch { return null; } })() : null;
    const sha512FamilyBase64 = (alg, str) => {
      const bytes = Array.from(utf8Bytes(str));
      const K64 = [
        0x428a2f98d728ae22n,0x7137449123ef65cdn,0xb5c0fbcfec4d3b2fn,0xe9b5dba58189dbbcn,0x3956c25bf348b538n,0x59f111f1b605d019n,0x923f82a4af194f9bn,0xab1c5ed5da6d8118n,
        0xd807aa98a3030242n,0x12835b0145706fben,0x243185be4ee4b28cn,0x550c7dc3d5ffb4e2n,0x72be5d74f27b896fn,0x80deb1fe3b1696b1n,0x9bdc06a725c71235n,0xc19bf174cf692694n,
        0xe49b69c19ef14ad2n,0xefbe4786384f25e3n,0x0fc19dc68b8cd5b5n,0x240ca1cc77ac9c65n,0x2de92c6f592b0275n,0x4a7484aa6ea6e483n,0x5cb0a9dcbd41fbd4n,0x76f988da831153b5n,
        0x983e5152ee66dfabn,0xa831c66d2db43210n,0xb00327c898fb213fn,0xbf597fc7beef0ee4n,0xc6e00bf33da88fc2n,0xd5a79147930aa725n,0x06ca6351e003826fn,0x142929670a0e6e70n,
        0x27b70a8546d22ffcn,0x2e1b21385c26c926n,0x4d2c6dfc5ac42aedn,0x53380d139d95b3dfn,0x650a73548baf63den,0x766a0abb3c77b2a8n,0x81c2c92e47edaee6n,0x92722c851482353bn,
        0xa2bfe8a14cf10364n,0xa81a664bbc423001n,0xc24b8b70d0f89791n,0xc76c51a30654be30n,0xd192e819d6ef5218n,0xd69906245565a910n,0xf40e35855771202an,0x106aa07032bbd1b8n,
        0x19a4c116b8d2d0c8n,0x1e376c085141ab53n,0x2748774cdf8eeb99n,0x34b0bcb5e19b48a8n,0x391c0cb3c5c95a63n,0x4ed8aa4ae3418acbn,0x5b9cca4f7763e373n,0x682e6ff3d6b2b8a3n,
        0x748f82ee5defb2fcn,0x78a5636f43172f60n,0x84c87814a1f0ab72n,0x8cc702081a6439ecn,0x90befffa23631e28n,0xa4506cebde82bde9n,0xbef9a3f7b2c67915n,0xc67178f2e372532bn,
        0xca273eceea26619cn,0xd186b8c721c0c207n,0xeada7dd6cde0eb1en,0xf57d4f7fee6ed178n,0x06f067aa72176fban,0x0a637dc5a2c898a6n,0x113f9804bef90daen,0x1b710b35131c471bn,
        0x28db77f523047d84n,0x32caab7b40c72493n,0x3c9ebe0a15c9bebcn,0x431d67c49c100d4cn,0x4cc5d4becb3e42b6n,0x597f299cfc657e2an,0x5fcb6fab3ad6faecn,0x6c44198c4a475817n
      ];
      const M = 0xffffffffffffffffn;
      const rotr = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M;
      let H = alg === 'sha384'
        ? [0xcbbb9d5dc1059ed8n,0x629a292a367cd507n,0x9159015a3070dd17n,0x152fecd8f70e5939n,0x67332667ffc00b31n,0x8eb44a8768581511n,0xdb0c2e0d64f98fa7n,0x47b5481dbefa4fa4n]
        : [0x6a09e667f3bcc908n,0xbb67ae8584caa73bn,0x3c6ef372fe94f82bn,0xa54ff53a5f1d36f1n,0x510e527fade682d1n,0x9b05688c2b3e6c1fn,0x1f83d9abfb41bd6bn,0x5be0cd19137e2179n];
      const bitLen = BigInt(bytes.length) * 8n;
      bytes.push(0x80);
      while ((bytes.length % 128) !== 112) bytes.push(0);
      for (let i = 0; i < 8; i++) bytes.push(0);
      for (let i = 7; i >= 0; i--) bytes.push(Number((bitLen >> BigInt(i * 8)) & 0xffn));
      const W = new Array(80);
      for (let off = 0; off < bytes.length; off += 128) {
        for (let t = 0; t < 16; t++) {
          let v = 0n;
          for (let j = 0; j < 8; j++) v = (v << 8n) | BigInt(bytes[off + t * 8 + j]);
          W[t] = v;
        }
        for (let t = 16; t < 80; t++) {
          const s0 = rotr(W[t - 15], 1) ^ rotr(W[t - 15], 8) ^ (W[t - 15] >> 7n);
          const s1 = rotr(W[t - 2], 19) ^ rotr(W[t - 2], 61) ^ (W[t - 2] >> 6n);
          W[t] = (W[t - 16] + s0 + W[t - 7] + s1) & M;
        }
        let [a, b, c, d, e, f, g, h] = H;
        for (let t = 0; t < 80; t++) {
          const S1 = rotr(e, 14) ^ rotr(e, 18) ^ rotr(e, 41);
          const ch = (e & f) ^ ((~e & M) & g);
          const T1 = (h + S1 + ch + K64[t] + W[t]) & M;
          const S0 = rotr(a, 28) ^ rotr(a, 34) ^ rotr(a, 39);
          const maj = (a & b) ^ (a & c) ^ (b & c);
          const T2 = (S0 + maj) & M;
          h = g; g = f; f = e; e = (d + T1) & M; d = c; c = b; b = a; a = (T1 + T2) & M;
        }
        H = [(H[0]+a)&M,(H[1]+b)&M,(H[2]+c)&M,(H[3]+d)&M,(H[4]+e)&M,(H[5]+f)&M,(H[6]+g)&M,(H[7]+h)&M];
      }
      const words = alg === 'sha384' ? 6 : 8;
      const digest = [];
      for (let i = 0; i < words; i++) {
        for (let j = 7; j >= 0; j--) digest.push(Number((H[i] >> BigInt(j * 8)) & 0xffn));
      }
      const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      let out = '';
      for (let i = 0; i < digest.length; i += 3) {
        const b0 = digest[i], b1 = i + 1 < digest.length ? digest[i + 1] : 0, b2 = i + 2 < digest.length ? digest[i + 2] : 0;
        out += B64[b0 >> 2] + B64[((b0 & 3) << 4) | (b1 >> 4)];
        out += i + 1 < digest.length ? B64[((b1 & 15) << 2) | (b2 >> 6)] : '=';
        out += i + 2 < digest.length ? B64[b2 & 63] : '=';
      }
      return out;
    };
    const hashBase64 = (alg, str) => {
      if (nodeCrypto && typeof nodeCrypto.createHash === 'function') {
        return nodeCrypto.createHash(alg).update(str, 'utf8').digest('base64');
      }
      if (alg === 'sha256') return sha256Base64(str);
      if (alg === 'sha384' || alg === 'sha512') return sha512FamilyBase64(alg, str);
      return null;
    };
    const computeAllowedScriptHashes = (headCspMetas, inherited) => {
      let eff = inherited ? new Set(inherited) : null;
      for (const cm of (headCspMetas || [])) {
        if (typeof cm.content !== 'string') continue;
        for (const rawPolicy of cm.content.split(',')) {
          const elemHashes = new Set();
          const srcHashes = new Set();
          const seenPolicyDirs = new Set();
          let hasElemDir = false;
          let hasSrcDir = false;
          for (const rawDir of rawPolicy.split(';')) {
            const parts = trimAsciiWs(rawDir).split(/[ \t\n\f\r]+/);
            const dName = toAsciiLower(parts[0] || '');
            if (!dName || seenPolicyDirs.has(dName)) continue;
            seenPolicyDirs.add(dName);
            if (dName !== 'script-src-elem' && dName !== 'script-src') continue;
            if (dName === 'script-src-elem') hasElemDir = true;
            else hasSrcDir = true;
            const targetSet = dName === 'script-src-elem' ? elemHashes : srcHashes;
            for (let si = 1; si < parts.length; si++) {
              if (HASH_SRC_RE.test(parts[si])) {
                targetSet.add(parts[si].slice(0, 8).toLowerCase() + parts[si].slice(8));
              }
            }
          }
          const polSet = hasElemDir ? elemHashes : (hasSrcDir ? srcHashes : new Set());
          if (eff === null) eff = polSet;
          else eff = new Set(Array.from(eff).filter(h => polSet.has(h)));
        }
      }
      return eff || new Set();
    };
    const auditDocSecurity = (doc, inheritedHashes, prefix) => {
      if (!doc) return;
      const allowedHashes = computeAllowedScriptHashes(doc.headCspMetas, inheritedHashes);
      if (doc.eventHandlerAttrs && doc.eventHandlerAttrs.length > 0) {
        findings.push({ rule: 'security-event-handler', message: `${prefix}Inline event handler attribute is prohibited` });
      }
      for (const sc of (doc.inlineScripts || [])) {
        if (sc.isForeign) {
          findings.push({ rule: 'security-script', message: `${prefix}Foreign namespace <script> is prohibited` });
        } else if (sc.hasSrc) {
          findings.push({ rule: 'security-script', message: `${prefix}External/src <script> is prohibited in offline export` });
        } else if (sc.body.trim().length > 0) {
          const normBody = sc.body.replace(/\r\n?/g, '\n');
          let matched = false;
          for (const alg of ['sha256', 'sha384', 'sha512']) {
            const hn = hashBase64(alg, normBody);
            const hr = hashBase64(alg, sc.body);
            if ((hn && allowedHashes.has(`'${alg}-${hn}'`)) || (hr && allowedHashes.has(`'${alg}-${hr}'`))) {
              matched = true;
              break;
            }
          }
          if (!matched) {
            findings.push({ rule: 'security-script', message: `${prefix}Unhashed inline <script> is prohibited` });
          }
        }
      }
      for (const sd of (doc.srcdocDocs || [])) {
        auditDocSecurity(sd.docOn, allowedHashes, `${prefix}[srcdoc] `);
        if (sd.docOff) auditDocSecurity(sd.docOff, allowedHashes, `${prefix}[noscript] [srcdoc] `);
      }
    };
    auditDocSecurity(parsedDoc, null, '');
    if (jsOffDoc) auditDocSecurity(jsOffDoc, null, '[noscript] ');

    // 8. Zero external network requests (strict allowlist + inline style/srcdoc across both JS-enabled and JS-disabled passes)
    const hasExtAttr = parsedDoc.resourceUrls.some(e => isExternalUrl(e.url, e.allowSafeMediaData))
      || (jsOffDoc ? jsOffDoc.resourceUrls.some(e => isExternalUrl(e.url, e.allowSafeMediaData)) : false);
    if (/https?:\/\//i.test(htmlString) || hasExtAttr) {
      findings.push({ rule: 'offline-zero-external', message: 'Document contains prohibited external http(s), scheme, or protocol-relative URLs' });
    }

    const advanceQuote = (src, idx, quote) => {
      const ch = src.charCodeAt(idx);
      if (ch === 92) {
        const next = src.charCodeAt(idx + 1);
        if (next === 13 && src.charCodeAt(idx + 2) === 10) return { i: idx + 3, quote };
        return { i: idx + 2, quote };
      }
      if (ch === 10 || ch === 13 || ch === 12) return { i: idx + 1, quote: 0 };
      if (ch === quote) return { i: idx + 1, quote: 0 };
      return { i: idx + 1, quote };
    };
    const stripCssComments = (src) => {
      if (!src.includes('/*')) return src;
      if (!/["'\\]|url\(/i.test(src)) {
        const fastParts = [];
        let pos = 0, ci;
        while ((ci = src.indexOf('/*', pos)) !== -1) {
          fastParts.push(src.slice(pos, ci), ' ');
          const ce = src.indexOf('*/', ci + 2);
          if (ce < 0) return fastParts.join('');
          pos = ce + 2;
        }
        fastParts.push(src.slice(pos));
        return fastParts.join('');
      }
      const outParts = [];
      let segStart = 0;
      const re = /\/\*|["'\\]|url\(/gi;
      let m;
      while ((m = re.exec(src)) !== null) {
        const tok = m[0];
        if (tok === '/*') {
          outParts.push(src.slice(segStart, m.index), ' ');
          const ce = src.indexOf('*/', m.index + 2);
          if (ce < 0) return outParts.join('');
          segStart = ce + 2;
          re.lastIndex = segStart;
        } else if (tok === '\\') {
          re.lastIndex = m.index + 2;
        } else if (tok.length === 4) {
          if (m.index > 0 && isCssIdentChar(src.charCodeAt(m.index - 1))) {
            re.lastIndex = m.index + 4;
            continue;
          }
          let p = m.index + 4;
          while (p < src.length && isAsciiWs(src.charCodeAt(p))) p++;
          if (p < src.length && (src.charCodeAt(p) === 34 || src.charCodeAt(p) === 39)) {
            re.lastIndex = p;
            continue;
          }
          while (p < src.length) {
            const ch = src.charCodeAt(p);
            if (ch === 92) {
              p += (src.charCodeAt(p + 1) === 13 && src.charCodeAt(p + 2) === 10) ? 3 : 2;
              continue;
            }
            if (ch === 41) { p++; break; }
            p++;
          }
          re.lastIndex = p;
        } else {
          let p = m.index + 1, q = tok.charCodeAt(0);
          while (p < src.length && q !== 0) {
            const nxt = advanceQuote(src, p, q);
            p = nxt.i; q = nxt.quote;
          }
          re.lastIndex = p;
        }
      }
      outParts.push(src.slice(segStart));
      return outParts.join('');
    };
    const isHex = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
    const readCssEscape = (raw, idx) => {
      const len = raw.length;
      if (idx + 1 >= len) return null;
      const next = raw.charCodeAt(idx + 1);
      if (next === 10 || next === 13 || next === 12) return null;
      if (!isHex(next)) {
        const cp = raw.codePointAt(idx + 1);
        return { ch: String.fromCodePoint(cp), end: idx + (cp > 0xffff ? 3 : 2) };
      }
      let p = idx + 1, cp = 0;
      while (p < len && p - (idx + 1) < 6 && isHex(raw.charCodeAt(p))) {
        const hc = raw.charCodeAt(p++);
        cp = (cp << 4) | (hc <= 57 ? hc - 48 : (hc <= 70 ? hc - 55 : hc - 87));
      }
      if (p < len) {
        if (raw.charCodeAt(p) === 13 && raw.charCodeAt(p + 1) === 10) p += 2;
        else if (isAsciiWs(raw.charCodeAt(p))) p++;
      }
      const decoded = (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) ? '\ufffd' : String.fromCodePoint(cp);
      return { ch: decoded, end: p };
    };
    const skipUnquotedUrlBody = (str, start, onUnclosed) => {
      let reported = false;
      const flag = (msg) => { if (!reported && typeof onUnclosed === 'function') { reported = true; onUnclosed(msg); } };
      let p = start;
      while (p < str.length && isAsciiWs(str.charCodeAt(p))) p++;
      if (p < str.length && (str.charCodeAt(p) === 34 || str.charCodeAt(p) === 39)) return -1;
      while (p < str.length) {
        const ch = str.charCodeAt(p);
        if (ch === 92) {
          const esc = readCssEscape(str, p);
          if (!esc) {
            flag('Malformed CSS syntax: invalid escape in unquoted url() token.');
            p += (str.charCodeAt(p + 1) === 13 && str.charCodeAt(p + 2) === 10) ? 3 : 2;
            continue;
          }
          p = esc.end;
          continue;
        }
        if (ch === 41) return p + 1;
        if (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13) {
          let wp = p + 1;
          while (wp < str.length && isAsciiWs(str.charCodeAt(wp))) wp++;
          if (wp < str.length && str.charCodeAt(wp) === 41) return wp + 1;
          flag((ch === 10 || ch === 12 || ch === 13)
            ? 'Malformed CSS syntax: unescaped newline in unquoted url() token.'
            : 'Malformed CSS syntax: invalid whitespace in unquoted url() token.');
          p = wp;
          continue;
        }
        if (ch === 34 || ch === 39 || ch === 40 || ch <= 8 || ch === 11 || (ch >= 14 && ch <= 31) || ch === 127) {
          flag('Malformed CSS syntax: bad-url-token character in unquoted url() token.');
        }
        p++;
      }
      flag('Malformed CSS syntax: unclosed url() token.');
      return str.length;
    };
    const skipUnquotedUrl = (str, idx, onUnclosed) => {
      if (!matchAsciiAt(str, idx, 'url(') || (idx > 0 && isCssIdentChar(str.charCodeAt(idx - 1)))) return -1;
      return skipUnquotedUrlBody(str, idx + 4, onUnclosed);
    };
    const stripLeadingCssCommentsWs = (s) => {
      let p = 0, n = s.length;
      while (p < n) {
        while (p < n && isAsciiWs(s.charCodeAt(p))) p++;
        if (p + 1 < n && s.charCodeAt(p) === 47 && s.charCodeAt(p + 1) === 42) {
          const ce = s.indexOf('*/', p + 2);
          p = ce >= 0 ? ce + 2 : n;
          continue;
        }
        break;
      }
      return trimAsciiWs(s.slice(p));
    };
    const isContainerAtRuleTop = (header) => {
      for (const kw of ['@media', '@supports', '@layer', '@container', '@scope', '@starting-style']) {
        if (matchAsciiAt(header, 0, kw)) {
          const after = header.charCodeAt(kw.length);
          if (Number.isNaN(after) || isAsciiWs(after) || after === 40) return true;
        }
      }
      return false;
    };
    const stripSelComments = (src) => {
      if (!src || !src.includes('/*')) return src;
      const outParts = [];
      let segStart = 0;
      let lastOutCh = 0;
      let prevWasEscaped = false;
      let bracketDepth = 0;
      const re = /\/\*|["'\\\[\]]/g;
      let m;
      while ((m = re.exec(src)) !== null) {
        const tok = m[0];
        if (tok === '[') { bracketDepth++; continue; }
        if (tok === ']') { if (bracketDepth > 0) bracketDepth--; continue; }
        if (tok === '/*') {
          if (m.index > segStart) {
            outParts.push(src.slice(segStart, m.index));
            lastOutCh = src.charCodeAt(m.index - 1);
            let bsCnt = 0, bi = m.index - 2;
            while (bi >= segStart && src.charCodeAt(bi) === 92) { bsCnt++; bi--; }
            prevWasEscaped = (bsCnt % 2) === 1;
          }
          let p = m.index;
          while (p + 1 < src.length && src.charCodeAt(p) === 47 && src.charCodeAt(p + 1) === 42) {
            const ce = src.indexOf('*/', p + 2);
            if (ce < 0) return outParts.join('');
            p = ce + 2;
          }
          const nextCh = p < src.length ? src.charCodeAt(p) : 0;
          const prevIdent = prevWasEscaped || isCssIdentChar(lastOutCh);
          const needsSep = (prevIdent && (isCssIdentChar(nextCh) || nextCh === 40 || nextCh === 92 || nextCh === 42))
            || (lastOutCh === 93 && (isCssIdentChar(nextCh) || nextCh === 42))
            || (lastOutCh >= 48 && lastOutCh <= 57 && nextCh === 46);
          if (needsSep) {
            const sep = bracketDepth > 0 ? ' ' : '\u0001';
            outParts.push(sep); lastOutCh = sep.charCodeAt(0); prevWasEscaped = false;
          }
          segStart = p;
          re.lastIndex = segStart;
        } else if (tok === '\\') {
          lastOutCh = m.index + 1 < src.length ? src.charCodeAt(m.index + 1) : 92;
          prevWasEscaped = true;
          re.lastIndex = m.index + 2;
        } else {
          let p = m.index + 1, q = tok.charCodeAt(0);
          while (p < src.length && q !== 0) {
            const nxt = advanceQuote(src, p, q);
            p = nxt.i; q = nxt.quote;
          }
          lastOutCh = p > 0 ? src.charCodeAt(p - 1) : 0;
          prevWasEscaped = false;
          re.lastIndex = p;
        }
      }
      if (segStart < src.length) outParts.push(src.slice(segStart));
      return outParts.join('');
    };
    const extractRawRuleHeaders = (rawCss) => {
      const supports = [];
      const selectors = [];
      if (!rawCss || !/\/\*|@supports/i.test(rawCss)) return { supports, selectors };
      const len = rawCss.length;
      const re = /\/\*|["'\\()\[\];{}]|url\(/gi;
      let headerStart = 0, depth = 0, m;
      while ((m = re.exec(rawCss)) !== null) {
        const tok = m[0];
        const i = m.index;
        if (tok === '/*') {
          let p = i;
          while (p + 1 < len && rawCss.charCodeAt(p) === 47 && rawCss.charCodeAt(p + 1) === 42) {
            const ce = rawCss.indexOf('*/', p + 2);
            if (ce < 0) { p = len; break; }
            p = ce + 2;
          }
          re.lastIndex = p;
          continue;
        }
        if (tok.length === 4) {
          const uEnd = skipUnquotedUrl(rawCss, i, () => {});
          re.lastIndex = uEnd >= 0 ? uEnd : i + 4;
          continue;
        }
        if (tok === '\\') {
          re.lastIndex = i + ((rawCss.charCodeAt(i + 1) === 13 && rawCss.charCodeAt(i + 2) === 10) ? 3 : 2);
          continue;
        }
        if (tok === '"' || tok === "'") {
          let p = i + 1, q = tok.charCodeAt(0);
          while (p < len && q !== 0) {
            const nxt = advanceQuote(rawCss, p, q);
            p = nxt.i; q = nxt.quote;
          }
          re.lastIndex = p;
          continue;
        }
        if (tok === '(' || tok === '[') { depth++; continue; }
        if (tok === ')' || tok === ']') { if (depth > 0) depth--; continue; }
        if (depth > 0) continue;
        if (tok === ';' || tok === '}') { headerStart = i + 1; continue; }
        // tok === '{'
        const rawH = stripLeadingCssCommentsWs(rawCss.slice(headerStart, i));
        const cleanH = trimAsciiWs(stripCssComments(rawH));
        if (cleanH && cleanH.charCodeAt(0) === 64 && isContainerAtRuleTop(cleanH)) {
          if (matchAsciiAt(rawH, 0, '@supports') && (rawH.length === 9 || !isCssIdentChar(rawH.charCodeAt(9)))) {
            supports.push({ raw: rawH, clean: cleanH });
          }
          headerStart = i + 1;
          continue;
        }
        if (cleanH && cleanH.charCodeAt(0) !== 64) {
          selectors.push({ raw: rawH, clean: cleanH });
        }
        // Skip entire non-container block using regex jump
        let bDepth = 1;
        re.lastIndex = i + 1;
        let bm;
        while (bDepth > 0 && (bm = re.exec(rawCss)) !== null) {
          const bt = bm[0];
          const bi = bm.index;
          if (bt === '/*') {
            const ce = rawCss.indexOf('*/', bi + 2);
            re.lastIndex = ce >= 0 ? ce + 2 : len;
          } else if (bt.length === 4) {
            const buEnd = skipUnquotedUrl(rawCss, bi, () => {});
            re.lastIndex = buEnd >= 0 ? buEnd : bi + 4;
          } else if (bt === '\\') {
            re.lastIndex = bi + ((rawCss.charCodeAt(bi + 1) === 13 && rawCss.charCodeAt(bi + 2) === 10) ? 3 : 2);
          } else if (bt === '"' || bt === "'") {
            let p = bi + 1, q = bt.charCodeAt(0);
            while (p < len && q !== 0) {
              const nxt = advanceQuote(rawCss, p, q);
              p = nxt.i; q = nxt.quote;
            }
            re.lastIndex = p;
          } else if (bt === '{') bDepth++;
          else if (bt === '}') bDepth--;
        }
        headerStart = re.lastIndex;
        if (bDepth > 0) break;
      }
      return { supports, selectors };
    };
    const extractUrlArg = (str, startIdx) => {
      let p = startIdx;
      while (p < str.length && isAsciiWs(str.charCodeAt(p))) p++;
      if (p < str.length && (str.charCodeAt(p) === 34 || str.charCodeAt(p) === 39)) {
        const q = str.charCodeAt(p++);
        const s = p;
        let qState = q;
        while (p < str.length && qState !== 0) {
          const nxt = advanceQuote(str, p, qState);
          p = nxt.i; qState = nxt.quote;
        }
        const rawEnd = qState === 0 ? p - 1 : p;
        return { url: decodeCssEscapes(str.slice(s, Math.max(s, rawEnd))), nextIdx: p };
      }
      const s = p;
      while (p < str.length && str.charCodeAt(p) !== 41) {
        if (str.charCodeAt(p) === 92 && p + 1 < str.length) p += 2;
        else p++;
      }
      return { url: decodeCssEscapes(str.slice(s, p)), nextIdx: p };
    };
    const checkCssExternalUrls = (cssText, depth = 0) => {
      if (depth > 8) return true;
      if (!/url\(|src\(|@import|image-set\(/i.test(cssText)) return false;
      const len = cssText.length;
      const re = /url\(|src\(|@import|(?:-webkit-|-moz-)?image-set\(|["'\\]/gi;
      let m;
      while ((m = re.exec(cssText)) !== null) {
        const i = m.index;
        const tok = toAsciiLower(m[0]);
        if (tok === '"' || tok === "'") {
          let p = i + 1, q = tok.charCodeAt(0);
          while (p < len && q !== 0) {
            const nxt = advanceQuote(cssText, p, q);
            p = nxt.i; q = nxt.quote;
          }
          re.lastIndex = p;
          continue;
        }
        if (tok === '\\') {
          re.lastIndex = i + 2;
          continue;
        }
        const prevCh = i > 0 ? cssText.charCodeAt(i - 1) : 0;
        if (i > 0 && isCssIdentChar(prevCh)) continue;
        if (tok === 'url(' || tok === 'src(') {
          const arg = extractUrlArg(cssText, i + 4);
          if (isExternalUrl(arg.url, true)) return true;
          let np = arg.nextIdx;
          while (np < len && isAsciiWs(cssText.charCodeAt(np))) np++;
          if (np < len && cssText.charCodeAt(np) === 41) np++;
          re.lastIndex = np;
          continue;
        }
        if (tok === '@import') {
          let p = i + 7;
          while (p < len && isAsciiWs(cssText.charCodeAt(p))) p++;
          if (p < len && matchAsciiAt(cssText, p, 'url(')) {
            const arg = extractUrlArg(cssText, p + 4);
            if (isExternalUrl(arg.url, false)) return true;
            let np = arg.nextIdx;
            while (np < len && isAsciiWs(cssText.charCodeAt(np))) np++;
            if (np < len && cssText.charCodeAt(np) === 41) np++;
            re.lastIndex = np;
            continue;
          }
          if (p < len && (cssText.charCodeAt(p) === 34 || cssText.charCodeAt(p) === 39)) {
            const arg = extractUrlArg(cssText, p);
            if (isExternalUrl(arg.url, false)) return true;
            re.lastIndex = arg.nextIdx;
            continue;
          }
          re.lastIndex = p;
          continue;
        }
        // image-set( / -webkit-image-set( / -moz-image-set(
        let p = i + tok.length, d = 1, iq = 0;
        const s = p;
        while (p < len && d > 0) {
          const ic = cssText.charCodeAt(p);
          if (iq) { const nxt = advanceQuote(cssText, p, iq); p = nxt.i; iq = nxt.quote; continue; }
          if (ic === 92) { p += 2; continue; }
          if (ic === 34 || ic === 39) iq = ic;
          else if (matchAsciiAt(cssText, p, 'url(') && (p === 0 || !isCssIdentChar(cssText.charCodeAt(p - 1)))) {
            const arg = extractUrlArg(cssText, p + 4);
            if (isExternalUrl(arg.url, true)) return true;
            p = arg.nextIdx;
            while (p < len && isAsciiWs(cssText.charCodeAt(p))) p++;
            if (p < len && cssText.charCodeAt(p) === 41) p++;
            continue;
          } else if (ic === 40) d++;
          else if (ic === 41) d--;
          p++;
        }
        if (iq !== 0) return true;
        const inner = cssText.slice(s, d === 0 ? p - 1 : p);
        if (checkCssExternalUrls(inner, depth + 1)) return true;
        let j = 0;
        while (j < inner.length) {
          const jc = inner.charCodeAt(j);
          if (jc === 92) { j += 2; continue; }
          if (matchAsciiAt(inner, j, 'url(') && (j === 0 || !isCssIdentChar(inner.charCodeAt(j - 1)))) {
            const arg = extractUrlArg(inner, j + 4);
            if (isExternalUrl(arg.url, true)) return true;
            j = arg.nextIdx;
            while (j < inner.length && isAsciiWs(inner.charCodeAt(j))) j++;
            if (j < inner.length && inner.charCodeAt(j) === 41) j++;
            continue;
          }
          if (jc === 34 || jc === 39) {
            let sq = jc;
            const st = ++j;
            while (j < inner.length && sq !== 0) {
              const nxt = advanceQuote(inner, j, sq);
              j = nxt.i; sq = nxt.quote;
            }
            if (sq !== 0) return true;
            const endPos = j - 1;
            if (isExternalUrl(decodeCssEscapes(inner.slice(st, Math.max(st, endPos))), true)) return true;
            continue;
          }
          j++;
        }
        re.lastIndex = p;
      }
      return false;
    };

    const hasEscapeOutsideQuotedString = (clean) => {
      if (!clean.includes('\\')) return false;
      const re = /["'\\]|url\(/gi;
      let m;
      while ((m = re.exec(clean)) !== null) {
        const tok = m[0];
        if (tok === '\\') return true;
        if (tok.length === 4) {
          if (m.index > 0 && isCssIdentChar(clean.charCodeAt(m.index - 1))) {
            re.lastIndex = m.index + 4;
            continue;
          }
          let p = m.index + 4;
          while (p < clean.length && isAsciiWs(clean.charCodeAt(p))) p++;
          if (p < clean.length && (clean.charCodeAt(p) === 34 || clean.charCodeAt(p) === 39)) {
            re.lastIndex = p;
            continue;
          }
          while (p < clean.length) {
            const ch = clean.charCodeAt(p);
            if (ch === 92) return true;
            if (ch === 41) { p++; break; }
            p++;
          }
          re.lastIndex = p;
          continue;
        }
        let p = m.index + 1, q = tok.charCodeAt(0);
        while (p < clean.length && q !== 0) {
          const nxt = advanceQuote(clean, p, q);
          p = nxt.i; q = nxt.quote;
        }
        re.lastIndex = p;
      }
      return false;
    };
    const stripTrailingImportant = (raw) => {
      const s0 = trimAsciiWs(raw);
      const e = s0.length;
      if (e >= 9 && matchAsciiAt(s0, e - 9, 'important')) {
        let p = e - 9;
        while (p > 0 && isAsciiWs(s0.charCodeAt(p - 1))) p--;
        if (p > 0 && s0.charCodeAt(p - 1) === 33) {
          return { value: trimAsciiWs(s0.slice(0, p - 1)), important: true };
        }
      }
      return { value: s0, important: false };
    };
    const isValidFontFamilyStr = (famStrRaw) => {
      const s = trimAsciiWs(String(famStrRaw || ''));
      if (!s) return false;
      const items = [];
      let curStart = 0, q = 0, pd = 0;
      for (let i = 0; i < s.length; i++) {
        const ch = s.charCodeAt(i);
        if (q) {
          if (ch === 92 && i + 1 < s.length) { i++; continue; }
          if (ch === q) q = 0;
          continue;
        }
        if (ch === 34 || ch === 39) q = ch;
        else if (ch === 40) pd++;
        else if (ch === 41) { if (pd === 0) return false; pd--; }
        else if (ch === 44 && pd === 0) { items.push(trimAsciiWs(s.slice(curStart, i))); curStart = i + 1; }
      }
      if (q !== 0 || pd !== 0) return false;
      items.push(trimAsciiWs(s.slice(curStart)));
      if (items.length === 0) return false;
      for (const item of items) {
        if (!item) return false;
        if (item[0] === '"' || item[0] === "'") {
          const qch = item[0];
          let qi = 1, closedAt = -1;
          while (qi < item.length) {
            if (item[qi] === '\\' && qi + 1 < item.length) { qi += 2; continue; }
            if (item[qi] === qch) { closedAt = qi; break; }
            qi++;
          }
          if (closedAt !== item.length - 1) return false;
          continue;
        }
        // Unquoted: one or more CSS <custom-ident> tokens (no numbers, dimensions, slashes, functions, or CSS-wide/default keywords)
        const parts = item.split(/[ \t\n\f\r]+/);
        if (parts.length === 0) return false;
        for (const pt of parts) {
          if (!pt || pt === '-' || pt.includes('/') || pt.includes('(') || pt.includes(')') || pt.includes('"') || pt.includes("'")) return false;
          if (/^[+-]?(?:\d+\.?\d*|\.\d+)/i.test(pt)) return false;
          if (parts.length === 1 && /^(?:inherit|initial|unset|revert|revert-layer|default)$/i.test(pt)) return false;
          if (!/^(?:[a-zA-Z_\u0080-\uffff-][a-zA-Z0-9_\u0080-\uffff-]*)$/.test(pt)) return false;
        }
      }
      return true;
    };
    const CSS_LEN_UNIT_RE = '(?:%|px|pt|rem|em|ex|ch|ic|cap|lh|rlh|vw|vh|vi|vb|vmin|vmax|svw|svh|lvw|lvh|dvw|dvh|cqw|cqh|cqi|cqb|cqmin|cqmax|cm|mm|q|in|pc)';
    const CSS_LH_NUM_RE = new RegExp(`^[+]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:e[+-]?\\d+)?${CSS_LEN_UNIT_RE}?$`, 'i');
    const CSS_CALC_NUM_RE = new RegExp(`^[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:e[+-]?\\d+)?(${CSS_LEN_UNIT_RE})?`, 'i');
    const isValidCalcExpr = (s) => {
      if (!s || /\bvar\(/i.test(s)) return false;
      let pos = 0;
      const n = s.length;
      const skipWs = () => { while (pos < n && isAsciiWs(s.charCodeAt(pos))) pos++; };
      // Returns integer length-power (0 = number, 1 = length/pct) or null if invalid
      const parseSum = (depth) => {
        if (depth > 32) return null;
        let left = parseProduct(depth);
        if (left === null) return null;
        while (pos < n) {
          const wsBeforeStart = pos;
          skipWs();
          if (pos >= n) break;
          const op = s[pos];
          if (op !== '+' && op !== '-') break;
          const hadWsBefore = pos > wsBeforeStart;
          const afterOp = pos + 1 < n ? s.charCodeAt(pos + 1) : 0;
          if (!hadWsBefore || !isAsciiWs(afterOp)) return null;
          pos++;
          skipWs();
          const right = parseProduct(depth);
          if (right === null || left !== right) return null;
        }
        return left;
      };
      const parseProduct = (depth) => {
        let left = parseValue(depth);
        if (left === null) return null;
        while (pos < n) {
          const savedP = pos;
          skipWs();
          if (pos >= n) break;
          const op = s[pos];
          if (op !== '*' && op !== '/') { pos = savedP; break; }
          pos++;
          skipWs();
          const right = parseValue(depth);
          if (right === null) return null;
          left = op === '*' ? (left + right) : (left - right);
        }
        return left;
      };
      const parseValue = (depth) => {
        skipWs();
        if (pos >= n || depth > 32) return null;
        if (s[pos] === '(') {
          pos++;
          const res = parseSum(depth + 1);
          skipWs();
          if (res === null || s[pos] !== ')') return null;
          pos++;
          return res;
        }
        const fm = s.slice(pos).match(/^(calc|clamp|min|max|abs|sign|round|sin|cos|tan|sqrt|pow|exp|log|hypot)\(/i);
        if (fm) {
          const fn = fm[1].toLowerCase();
          pos += fm[0].length;
          if (fn === 'calc') {
            const inner = parseSum(depth + 1);
            skipWs();
            if (inner === null || s[pos] !== ')') return null;
            pos++;
            return inner;
          }
          const argDims = [];
          let sawCloseParen = false;
          while (pos < n) {
            skipWs();
            if (s[pos] === ',') return null;
            const ad = parseSum(depth + 1);
            if (ad === null) return null;
            argDims.push(ad);
            skipWs();
            if (s[pos] === ')') { pos++; sawCloseParen = true; break; }
            if (s[pos] !== ',') return null;
            pos++;
          }
          if (!sawCloseParen || argDims.length < 1) return null;
          if (fn === 'clamp') {
            if (argDims.length !== 3 || argDims[0] !== argDims[1] || argDims[1] !== argDims[2]) return null;
            return argDims[0];
          }
          if (fn === 'min' || fn === 'max' || fn === 'hypot' || fn === 'round') {
            if (fn === 'round' && argDims.length > 2) return null;
            const d0 = argDims[0];
            for (let ai = 1; ai < argDims.length; ai++) if (argDims[ai] !== d0) return null;
            return d0;
          }
          if (fn === 'abs') return argDims.length === 1 ? argDims[0] : null;
          if (fn === 'sign') return argDims.length === 1 ? 0 : null;
          if (fn === 'pow') return (argDims.length === 2 && argDims[0] === 0 && argDims[1] === 0) ? 0 : null;
          if (fn === 'sin' || fn === 'cos' || fn === 'tan' || fn === 'sqrt' || fn === 'exp' || fn === 'log') {
            return (argDims.length === 1 && argDims[0] === 0) ? 0 : null;
          }
          return null;
        }
        const nm = s.slice(pos).match(CSS_CALC_NUM_RE);
        if (!nm) return null;
        const endAfter = pos + nm[0].length;
        if (endAfter < n && isCssIdentChar(s.charCodeAt(endAfter))) return null;
        pos = endAfter;
        return nm[1] ? 1 : 0;
      };
      skipWs();
      const top = s.slice(pos).match(/^(calc|clamp|min|max|abs|sign|round|sin|cos|tan|sqrt|pow|exp|log|hypot)\(/i);
      if (!top) return false;
      const res = parseValue(0);
      skipWs();
      return (res === 0 || res === 1) && pos === n;
    };
    const isValidLineHeightStr = (lh, allowUnexpandedVar = false) => {
      if (!lh) return false;
      const t = trimAsciiWs(lh);
      if (!t) return false;
      if (/^normal$/i.test(t)) return true;
      if (CSS_LH_NUM_RE.test(t)) return true;
      if (/^(?:var|calc|clamp|min|max|abs|sign|round|sin|cos|tan|sqrt|pow|exp|log|hypot)\(/i.test(t)) {
        const oi = t.indexOf('(');
        if (oi < 0 || !t.endsWith(')')) return false;
        let d = 0, q2 = 0;
        for (let si = oi; si < t.length; si++) {
          const sc = t.charCodeAt(si);
          if (q2) { if (sc === 92 && si + 1 < t.length) { si++; continue; } if (sc === q2) q2 = 0; continue; }
          if (sc === 34 || sc === 39) q2 = sc;
          else if (sc === 40) d++;
          else if (sc === 41) { d--; if (d === 0 && si !== t.length - 1) return false; if (d < 0) return false; }
        }
        if (d !== 0 || q2 !== 0) return false;
        if (allowUnexpandedVar && /\bvar\(/i.test(t)) return true;
        return isValidCalcExpr(t);
      }
      return false;
    };
    const parseFontShorthand = (rawVal) => {
      const out = { weight: 'normal', size: rawVal, family: null, lineHeight: null, unparseable: true };
      if (!rawVal || typeof rawVal !== 'string') return out;
      const trimmed = trimAsciiWs(rawVal);
      if (!trimmed) return out;
      if (toAsciiLower(trimmed) === 'inherit') return { weight: 'inherit', size: 'inherit', family: null, unparseable: false };
      const toks = [];
      let p = 0, parenDepth = 0, q = 0;
      while (p < trimmed.length) {
        while (p < trimmed.length && isAsciiWs(trimmed.charCodeAt(p))) p++;
        if (p >= trimmed.length) break;
        const start = p;
        while (p < trimmed.length) {
          const ch = trimmed.charCodeAt(p);
          if (q) {
            if (ch === 92 && p + 1 < trimmed.length) { p += 2; continue; }
            if (ch === q) q = 0;
            p++; continue;
          }
          if (ch === 34 || ch === 39) { q = ch; p++; continue; }
          if (ch === 40) { parenDepth++; p++; continue; }
          if (ch === 41) { if (parenDepth > 0) parenDepth--; p++; continue; }
          if (parenDepth === 0 && isAsciiWs(ch)) break;
          p++;
        }
        toks.push(trimmed.slice(start, p));
      }
      if (toks.length < 2) return out;
      let weight = null;
      let sawStyle = false, sawVariant = false, sawWeight = false, sawStretch = false, normalCount = 0;
      let weightVar = null, weightVarIdx = -1;
      const STYLE_KWS = new Set(['italic', 'oblique']);
      const VARIANT_KWS = new Set(['small-caps']);
      const STRETCH_KWS = new Set([
        'ultra-condensed', 'extra-condensed', 'condensed', 'semi-condensed',
        'semi-expanded', 'expanded', 'extra-expanded', 'ultra-expanded'
      ]);
      const hasBalancedFn = (s) => {
        const oi = s.indexOf('(');
        if (oi < 0 || !s.endsWith(')')) return false;
        let d = 0, q2 = 0;
        for (let si = oi; si < s.length; si++) {
          const sc = s.charCodeAt(si);
          if (q2) { if (sc === 92 && si + 1 < s.length) { si++; continue; } if (sc === q2) q2 = 0; continue; }
          if (sc === 34 || sc === 39) q2 = sc;
          else if (sc === 40) d++;
          else if (sc === 41) { d--; if (d === 0 && si !== s.length - 1) return false; if (d < 0) return false; }
        }
        return d === 0 && q2 === 0;
      };
      const isValidLineHeight = (lh) => isValidLineHeightStr(lh, true);
      const isValidFamList = (famToks) => {
        if (famToks.length === 0) return null;
        const famStr = trimAsciiWs(famToks.join(' '));
        if (!famStr) return null;
        const items = [];
        let cs = 0, q = 0, pd = 0;
        for (let i = 0; i < famStr.length; i++) {
          const ch = famStr.charCodeAt(i);
          if (q) { if (ch === 92 && i + 1 < famStr.length) { i++; continue; } if (ch === q) q = 0; continue; }
          if (ch === 34 || ch === 39) q = ch;
          else if (ch === 40) pd++;
          else if (ch === 41) { if (pd === 0) return null; pd--; }
          else if (ch === 44 && pd === 0) { items.push(trimAsciiWs(famStr.slice(cs, i))); cs = i + 1; }
        }
        if (q !== 0 || pd !== 0) return null;
        items.push(trimAsciiWs(famStr.slice(cs)));
        if (items.length === 0) return null;
        for (const it of items) {
          if (!it) return null;
          if (/^var\(/i.test(it) && hasBalancedFn(it)) continue;
          if (!isValidFontFamilyStr(it)) return null;
        }
        return famStr;
      };
      const validateSlashAndFamily = (ti, tk, slashIdx) => {
        let famStart = ti + 1;
        let lhVal = null;
        if (slashIdx >= 0) {
          if (slashIdx === tk.length - 1) {
            lhVal = toks[ti + 1];
            if (ti + 1 >= toks.length || !isValidLineHeight(lhVal)) return null;
            famStart = ti + 2;
          } else {
            lhVal = tk.slice(slashIdx + 1);
            if (!isValidLineHeight(lhVal)) return null;
            famStart = ti + 1;
          }
        } else if (toks[ti + 1] === '/') {
          lhVal = toks[ti + 2];
          if (ti + 2 >= toks.length || !isValidLineHeight(lhVal)) return null;
          famStart = ti + 3;
        } else if (toks[ti + 1] && toks[ti + 1].startsWith('/')) {
          const inlineLh = toks[ti + 1].slice(1);
          if (inlineLh) {
            lhVal = inlineLh;
            if (!isValidLineHeight(lhVal)) return null;
            famStart = ti + 2;
          } else {
            lhVal = toks[ti + 2];
            if (ti + 2 >= toks.length || !isValidLineHeight(lhVal)) return null;
            famStart = ti + 3;
          }
        }
        const fam = isValidFamList(toks.slice(famStart));
        return fam ? { fam, lh: lhVal } : null;
      };
      for (let ti = 0; ti < toks.length; ti++) {
        const tk = toks[ti];
        let slashIdx = -1, pd = 0, tq = 0;
        for (let si = 0; si < tk.length; si++) {
          const sc = tk.charCodeAt(si);
          if (tq) {
            if (sc === 92 && si + 1 < tk.length) { si++; continue; }
            if (sc === tq) tq = 0;
            continue;
          }
          if (sc === 34 || sc === 39) tq = sc;
          else if (sc === 40) pd++;
          else if (sc === 41) { if (pd > 0) pd--; }
          else if (sc === 47 && pd === 0) { slashIdx = si; break; }
        }
        const clean = slashIdx >= 0 ? tk.slice(0, slashIdx) : tk;
        const low = toAsciiLower(clean);
        if (!clean) return out;
        if (/^(?:\d+|bold|bolder|lighter)$/i.test(clean)) {
          if (/^\d+$/.test(clean)) {
            const wNum = Number(clean);
            if (!Number.isFinite(wNum) || wNum < 1 || wNum > 1000) return out;
          }
          if (sawWeight || (sawStyle ? 1 : 0) + (sawVariant ? 1 : 0) + 1 + (sawStretch ? 1 : 0) + normalCount > 4) return out;
          sawWeight = true; weight = clean; continue;
        }
        if (low === 'normal') {
          normalCount++;
          if ((sawStyle ? 1 : 0) + (sawVariant ? 1 : 0) + (sawWeight ? 1 : 0) + (sawStretch ? 1 : 0) + normalCount > 4) return out;
          continue;
        }
        if (STYLE_KWS.has(low)) {
          if (sawStyle || 1 + (sawVariant ? 1 : 0) + (sawWeight ? 1 : 0) + (sawStretch ? 1 : 0) + normalCount > 4) return out;
          sawStyle = true; continue;
        }
        if (VARIANT_KWS.has(low)) {
          if (sawVariant || (sawStyle ? 1 : 0) + 1 + (sawWeight ? 1 : 0) + (sawStretch ? 1 : 0) + normalCount > 4) return out;
          sawVariant = true; continue;
        }
        if (STRETCH_KWS.has(low)) {
          if (sawStretch || (sawStyle ? 1 : 0) + (sawVariant ? 1 : 0) + (sawWeight ? 1 : 0) + 1 + normalCount > 4) return out;
          sawStretch = true; continue;
        }
        if (/^[+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:px|pt|rem|em)$/i.test(clean)) {
          const sf = validateSlashAndFamily(ti, tk, slashIdx);
          if (!sf) return out;
          if (sawWeight && weightVar !== null) return out;
          return { weight: weightVar !== null ? weightVar : (weight !== null ? weight : 'normal'), size: clean, family: sf.fam, lineHeight: sf.lh, unparseable: false };
        }
        if (matchAsciiAt(clean, 0, 'var(')) {
          if (slashIdx >= 0 || (toks[ti + 1] && toks[ti + 1].startsWith('/'))) {
            const sf = validateSlashAndFamily(ti, tk, slashIdx);
            if (!sf) return out;
            if (sawWeight && weightVar !== null) return out;
            return { weight: weightVar !== null ? weightVar : (weight !== null ? weight : 'normal'), size: clean, family: sf.fam, lineHeight: sf.lh, unparseable: false };
          }
          if (weightVar === null) { weightVar = clean; weightVarIdx = ti; }
          continue;
        }
        if (/^(?:calc|clamp|min|max)\(/i.test(clean)) {
          return { weight: weight !== null ? weight : 'normal', size: clean, family: null, lineHeight: null, unparseable: true };
        }
        if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:%|vw|vh|vmin|vmax|vi|vb|svw|svh|lvw|lvh|dvw|dvh|ch|ex|ic|cap|lh|rlh|cm|mm|q|in|pc|cqw|cqh|cqi|cqb|cqmin|cqmax)$/i.test(clean)
          || /^(?:xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger|math)$/i.test(clean)) {
          return { weight: weight !== null ? weight : 'normal', size: clean, family: null, lineHeight: null, unparseable: true };
        }
        return out;
      }
      if (weightVar !== null && weightVarIdx >= 0) {
        const fam = isValidFamList(toks.slice(weightVarIdx + 1));
        if (fam) {
          if (sawWeight && weightVarIdx !== toks.length - 2) return out;
          return { weight: weight !== null ? weight : 'normal', size: weightVar, family: fam, lineHeight: null, unparseable: false };
        }
      }
      return out;
    };
    const NON_NONE_DISPLAY = new Set(['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'flow', 'flow-root', 'table', 'inline-table', 'table-row', 'table-row-group', 'table-header-group', 'table-footer-group', 'table-column', 'table-column-group', 'table-cell', 'table-caption', 'ruby', 'ruby-base', 'ruby-text', 'ruby-base-container', 'ruby-text-container', 'list-item', 'contents']);
    const DISPLAY_OUTSIDE = new Set(['block', 'inline']);
    const DISPLAY_INSIDE = new Set(['flow', 'flow-root', 'table', 'flex', 'grid', 'ruby']);
    const CSS_WIDE_DISPLAY = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);
    const isValidNonNoneDisplay = (val) => {
      if (!val) return false;
      const parts = val.split(/[ \t\r\n\f]+/);
      if (parts.length === 1) return NON_NONE_DISPLAY.has(parts[0]);
      if (parts.length > 3) return false;
      let out = 0, inn = 0, li = 0, innVal = '';
      for (const p of parts) {
        if (DISPLAY_OUTSIDE.has(p)) { if (++out > 1) return false; }
        else if (DISPLAY_INSIDE.has(p)) { if (++inn > 1) return false; innVal = p; }
        else if (p === 'list-item') { if (++li > 1) return false; }
        else return false;
      }
      if (li && inn && innVal !== 'flow' && innVal !== 'flow-root') return false;
      return true;
    };
    const hasCssVarSubstitution = (raw) => {
      if (typeof raw !== 'string' || raw.length < 7) return false;
      const len = raw.length;
      const skipWsAndComments = (idx) => {
        let p = idx;
        while (p < len) {
          if (isAsciiWs(raw.charCodeAt(p))) { p++; continue; }
          if (raw.charCodeAt(p) === 47 && raw.charCodeAt(p + 1) === 42) {
            const ce = raw.indexOf('*/', p + 2);
            if (ce < 0) return -1;
            p = ce + 2;
            continue;
          }
          break;
        }
        return p;
      };
      const readIdentAt = (idx) => {
        let p = idx, out = '';
        while (p < len) {
          const c = raw.charCodeAt(p);
          if (isCssIdentChar(c)) { out += raw[p++]; continue; }
          if (c === 92) {
            if (p + 1 < len) {
              const nc = raw.charCodeAt(p + 1);
              if (nc === 10 || nc === 13 || nc === 12) break;
            }
            const esc = readCssEscape(raw, p);
            if (!esc) return null;
            out += esc.ch; p = esc.end; continue;
          }
          break;
        }
        return { name: out, end: p };
      };
      let i = 0, q = 0, hasVar = false, prevBlocked = false, varDepth = 0;
      const stack = [];
      while (i < len) {
        const ch = raw.charCodeAt(i);
        if (q) {
          if (ch === 10 || ch === 13 || ch === 12) return false;
          const nxt = advanceQuote(raw, i, q);
          i = nxt.i; q = nxt.quote;
          if (!q) prevBlocked = false;
          continue;
        }
        if (ch === 47 && raw.charCodeAt(i + 1) === 42) {
          const ce = raw.indexOf('*/', i + 2);
          if (ce < 0) return false;
          i = ce + 2; prevBlocked = false;
          continue;
        }
        if (ch === 34 || ch === 39) { q = ch; i++; prevBlocked = false; continue; }
        if (!prevBlocked && (isCssIdentChar(ch) || ch === 92)) {
          const tok = readIdentAt(i);
          if (!tok) return false;
          if (tok.end > i) {
            if (tok.end < len && raw.charCodeAt(tok.end) === 40) {
              const low = toAsciiLower(tok.name);
              if (low === 'url') {
                let p = tok.end + 1;
                while (p < len && isAsciiWs(raw.charCodeAt(p))) p++;
                if (p >= len) return false;
                const uc = raw.charCodeAt(p);
                if (uc === 34 || uc === 39) {
                  p++;
                  let uq = uc;
                  while (p < len && uq) {
                    const qc = raw.charCodeAt(p);
                    if (qc === 10 || qc === 13 || qc === 12) return false;
                    const nxt = advanceQuote(raw, p, uq);
                    p = nxt.i; uq = nxt.quote;
                  }
                  if (uq) return false;
                  p = skipWsAndComments(p);
                  if (p < 0 || p >= len || raw.charCodeAt(p) !== 41) return false;
                  i = p + 1; prevBlocked = false; continue;
                }
                if (tok.end - 3 !== i) return false;
                let urlBad = false;
                const uEnd = skipUnquotedUrlBody(raw, p, () => { urlBad = true; });
                if (uEnd < 0 || urlBad) return false;
                i = uEnd; prevBlocked = false; continue;
              }
              if (low === 'var') {
                let p = skipWsAndComments(tok.end + 1);
                if (p < 0 || p >= len) return false;
                const nameTok = readIdentAt(p);
                if (!nameTok || nameTok.name.length <= 2 || !nameTok.name.startsWith('--')) return false;
                p = skipWsAndComments(nameTok.end);
                if (p < 0 || p >= len) return false;
                const sep = raw.charCodeAt(p);
                if (sep === 41) {
                  hasVar = true; i = p + 1; prevBlocked = false; continue;
                }
                if (sep === 44) {
                  if (stack.length >= 64) return false;
                  stack.push(-41); varDepth++;
                  hasVar = true; i = p + 1; prevBlocked = false; continue;
                }
                return false;
              }
            }
            i = tok.end; prevBlocked = true; continue;
          }
        }
        if (ch === 92) {
          if (i + 1 < len) {
            const next = raw.charCodeAt(i + 1);
            if (next === 10 || next === 13 || next === 12) {
              // Top-level \\\n intentionally fails closed for display/visibility; var() fallbacks allow <delim '\\'> per CSS Custom Properties L1 <declaration-value>.
              if (varDepth > 0) { i++; prevBlocked = false; continue; }
              return false;
            }
          }
          const esc = readCssEscape(raw, i);
          if (!esc) return false;
          i = esc.end; prevBlocked = true;
          continue;
        }
        if (ch === 33 && stack.length === 0) return false;
        if (ch === 40 || ch === 91 || ch === 123) {
          if (stack.length >= 64) return false;
          stack.push(ch === 40 ? 41 : (ch === 91 ? 93 : 125));
          prevBlocked = false;
        } else if (ch === 41 || ch === 93 || ch === 125) {
          if (stack.length === 0) return false;
          const exp = stack.pop();
          if (exp < 0) { varDepth--; if (-exp !== ch) return false; }
          else if (exp !== ch) return false;
          prevBlocked = false;
        } else {
          prevBlocked = isCssIdentChar(ch) || ch === 35 || ch === 64;
        }
        i++;
      }
      return hasVar && q === 0 && stack.length === 0;
    };
    const parseDecls = (bodyStr, ruleOrder, onMalformed) => {
      const out = Object.create(null);
      if (bodyStr.includes('\0') && onMalformed) onMalformed('Malformed CSS syntax: NUL byte in style block.');
      let i = 0, start = 0, quote = 0;
      const delimStack = [];
      const commit = (seg, declOff) => {
        if (seg.includes('{')) return;
        const ci = seg.indexOf(':');
        if (ci < 0) return;
        const rawKey = trimAsciiWs(seg.slice(0, ci));
        if (!rawKey) return;
        const key = rawKey.startsWith('--') ? rawKey : toAsciiLower(rawKey);
        const parsed = stripTrailingImportant(seg.slice(ci + 1));
        const setSlot = (slot, value, fromShorthand, extra) => {
          const cand = Object.assign({ value, important: parsed.important, order: ruleOrder + declOff * 1e-6, fromShorthand }, extra || null);
          const prev = out[slot];
          if (!prev || (cand.important && !prev.important) || (cand.important === prev.important)) {
            out[slot] = cand;
          }
        };
        const VALID_VIS_DECLS = new Set(['visible', 'hidden', 'collapse', 'initial', 'inherit', 'unset', 'revert', 'revert-layer']);
        if (key === 'visibility') {
          const vl = toAsciiLower(trimAsciiWs(parsed.value));
          if (!hasCssVarSubstitution(parsed.value) && !VALID_VIS_DECLS.has(vl)) return;
          setSlot('visibility', parsed.value, false);
        } else if (key === 'display') {
          const dl = toAsciiLower(trimAsciiWs(parsed.value));
          if (!hasCssVarSubstitution(parsed.value) && dl !== 'none' && !CSS_WIDE_DISPLAY.has(dl) && !isValidNonNoneDisplay(dl)) return;
          setSlot('display', parsed.value, false);
        } else if (key === 'font') {
          const fsh = parseFontShorthand(parsed.value);
          const extra = {};
          if (fsh.unparseable) extra.unparseableShorthand = true;
          if (fsh.family && /var\(/i.test(fsh.family)) extra.shorthandFamily = fsh.family;
          if (fsh.lineHeight && /var\(/i.test(fsh.lineHeight)) extra.shorthandLineHeight = fsh.lineHeight;
          setSlot('font-size', fsh.size, true, extra);
          setSlot('font-weight', fsh.weight, true, extra);
        } else {
          const slot = (key === 'background' || key === 'background-color') ? 'bg' : key;
          setSlot(slot, parsed.value, key === 'background');
        }
      };
      while (i < bodyStr.length) {
        const ch = bodyStr.charCodeAt(i);
        if (quote) {
          const nxt = advanceQuote(bodyStr, i, quote);
          i = nxt.i; quote = nxt.quote;
          continue;
        }
        const uEnd = skipUnquotedUrl(bodyStr, i, onMalformed);
        if (uEnd >= 0) { i = uEnd; continue; }
        if (ch === 34 || ch === 39) quote = ch;
        else if (ch === 40 || ch === 91 || ch === 123) {
          if (ch === 123 && onMalformed) onMalformed('Unsupported nested CSS rule inside style block.');
          if (delimStack.length >= 64) {
            if (onMalformed) onMalformed('Malformed CSS syntax: delimiter nesting exceeded audit budget.');
            break;
          }
          delimStack.push(ch);
        } else if (ch === 41 || ch === 93 || ch === 125) {
          const want = ch === 41 ? 40 : (ch === 93 ? 91 : 123);
          if (delimStack.length > 0 && delimStack[delimStack.length - 1] === want) {
            delimStack.pop();
            if (ch === 125 && delimStack.length === 0) start = i + 1;
          } else if (onMalformed) {
            const kind = ch === 41 ? 'parenthesis' : (ch === 93 ? 'bracket' : 'brace');
            onMalformed(`Malformed CSS syntax: unmatched ${kind} in style block.`);
          }
        } else if (ch === 59 && delimStack.length === 0) {
          commit(bodyStr.slice(start, i), start);
          start = i + 1;
        }
        i++;
      }
      if (quote !== 0 || delimStack.length > 0) {
        if (onMalformed) onMalformed('Malformed CSS syntax: unclosed quote, parenthesis, bracket, or brace in style block.');
      }
      if (start < bodyStr.length && delimStack.length === 0) commit(bodyStr.slice(start), start);
      return out;
    };
    const strictNumRe = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?$/;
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
      const signedRe = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?$/;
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
    const toHex = rgb => '#' + rgb.map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
    const CSS_NAMED_COLORS = Object.assign(Object.create(null), {
      aliceblue: 'f0f8ff', antiquewhite: 'faebd7', aqua: '00ffff', aquamarine: '7fffd4', azure: 'f0ffff',
      beige: 'f5f5dc', bisque: 'ffe4c4', black: '000000', blanchedalmond: 'ffebcd', blue: '0000ff',
      blueviolet: '8a2be2', brown: 'a52a2a', burlywood: 'deb887', cadetblue: '5f9ea0', chartreuse: '7fff00',
      chocolate: 'd2691e', coral: 'ff7f50', cornflowerblue: '6495ed', cornsilk: 'fff8dc', crimson: 'dc143c',
      cyan: '00ffff', darkblue: '00008b', darkcyan: '008b8b', darkgoldenrod: 'b8860b', darkgray: 'a9a9a9',
      darkgreen: '006400', darkgrey: 'a9a9a9', darkkhaki: 'bdb76b', darkmagenta: '8b008b', darkolivegreen: '556b2f',
      darkorange: 'ff8c00', darkorchid: '9932cc', darkred: '8b0000', darksalmon: 'e9967a', darkseagreen: '8fbc8f',
      darkslateblue: '483d8b', darkslategray: '2f4f4f', darkslategrey: '2f4f4f', darkturquoise: '00ced1', darkviolet: '9400d3',
      deeppink: 'ff1493', deepskyblue: '00bfff', dimgray: '696969', dimgrey: '696969', dodgerblue: '1e90ff',
      firebrick: 'b22222', floralwhite: 'fffaf0', forestgreen: '228b22', fuchsia: 'ff00ff', gainsboro: 'dcdcdc',
      ghostwhite: 'f8f8ff', gold: 'ffd700', goldenrod: 'daa520', gray: '808080', green: '008000',
      greenyellow: 'adff2f', grey: '808080', honeydew: 'f0fff0', hotpink: 'ff69b4', indianred: 'cd5c5c',
      indigo: '4b0082', ivory: 'fffff0', khaki: 'f0e68c', lavender: 'e6e6fa', lavenderblush: 'fff0f5',
      lawngreen: '7cfc00', lemonchiffon: 'fffacd', lightblue: 'add8e6', lightcoral: 'f08080', lightcyan: 'e0ffff',
      lightgoldenrodyellow: 'fafad2', lightgray: 'd3d3d3', lightgreen: '90ee90', lightgrey: 'd3d3d3', lightpink: 'ffb6c1',
      lightsalmon: 'ffa07a', lightseagreen: '20b2aa', lightskyblue: '87cefa', lightslategray: '778899', lightslategrey: '778899',
      lightsteelblue: 'b0c4de', lightyellow: 'ffffe0', lime: '00ff00', limegreen: '32cd32', linen: 'faf0e6',
      magenta: 'ff00ff', maroon: '800000', mediumaquamarine: '66cdaa', mediumblue: '0000cd', mediumorchid: 'ba55d3',
      mediumpurple: '9370db', mediumseagreen: '3cb371', mediumslateblue: '7b68ee', mediumspringgreen: '00fa9a', mediumturquoise: '48d1cc',
      mediumvioletred: 'c71585', midnightblue: '191970', mintcream: 'f5fffa', mistyrose: 'ffe4e1', moccasin: 'ffe4b5',
      navajowhite: 'ffdead', navy: '000080', oldlace: 'fdf5e6', olive: '808000', olivedrab: '6b8e23',
      orange: 'ffa500', orangered: 'ff4500', orchid: 'da70d6', palegoldenrod: 'eee8aa', palegreen: '98fb98',
      paleturquoise: 'afeeee', palevioletred: 'db7093', papayawhip: 'ffefd5', peachpuff: 'ffdab9', peru: 'cd853f',
      pink: 'ffc0cb', plum: 'dda0dd', powderblue: 'b0e0e6', purple: '800080', rebeccapurple: '663399',
      red: 'ff0000', rosybrown: 'bc8f8f', royalblue: '4169e1', saddlebrown: '8b4513', salmon: 'fa8072',
      sandybrown: 'f4a460', seagreen: '2e8b57', seashell: 'fff5ee', sienna: 'a0522d', silver: 'c0c0c0',
      skyblue: '87ceeb', slateblue: '6a5acd', slategray: '708090', slategrey: '708090', snow: 'fffafa',
      springgreen: '00ff7f', steelblue: '4682b4', tan: 'd2b48c', teal: '008080', thistle: 'd8bfd8',
      tomato: 'ff6347', turquoise: '40e0d0', violet: 'ee82ee', wheat: 'f5deb3', white: 'ffffff',
      whitesmoke: 'f5f5f5', yellow: 'ffff00', yellowgreen: '9acd32'
    });
    const parseLiteralColor = (val) => {
      const low = toAsciiLower(val);
      if (low === 'transparent') return [0, 0, 0, 0];
      if (hasOwn.call(CSS_NAMED_COLORS, low)) {
        const h = CSS_NAMED_COLORS[low];
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
      }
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
          rgbToks = trimAsciiWs(sp[0]).split(/[ \t\n\f\r]+/);
          if (rgbToks.length !== 3) return null;
          if (sp.length === 2) alphaTok = trimAsciiWs(sp[1]);
        }
        const r = parseChannel(rgbToks[0], !isComma), g = parseChannel(rgbToks[1], !isComma), b = parseChannel(rgbToks[2], !isComma);
        const a = alphaTok !== null ? parseAlpha(alphaTok, !isComma) : 1;
        if (!r || !g || !b || a === null) return null;
        if (isComma) {
          const kinds = [r.kind, g.kind, b.kind].filter(k => k !== 'none');
          if (kinds.length > 1 && !kinds.every(k => k === kinds[0])) return null;
        }
        return [r.v, g.v, b.v, a];
      }
      return null;
    };
    const compositeOverBuf = (srcP, dstP) => {
      const inv = 1 - srcP[3];
      return [srcP[0] + dstP[0] * inv, srcP[1] + dstP[1] * inv, srcP[2] + dstP[2] * inv, srcP[3] + dstP[3] * inv];
    };
    const compositeLayers = (layers, leafFg) => {
      const render = (idx, parentBuf) => {
        if (idx >= layers.length) {
          if (!leafFg) return parentBuf;
          const fa = leafFg[3];
          return compositeOverBuf([(leafFg[0] / 255) * fa, (leafFg[1] / 255) * fa, (leafFg[2] / 255) * fa, fa], parentBuf);
        }
        const L = layers[idx];
        if (L.opacity >= 1) {
          const b = L.bg ? compositeOverBuf([(L.bg[0] / 255) * L.bg[3], (L.bg[1] / 255) * L.bg[3], (L.bg[2] / 255) * L.bg[3], L.bg[3]], parentBuf) : parentBuf;
          return render(idx + 1, b);
        }
        const bgPremul = L.bg ? [(L.bg[0] / 255) * L.bg[3], (L.bg[1] / 255) * L.bg[3], (L.bg[2] / 255) * L.bg[3], L.bg[3]] : [0, 0, 0, 0];
        const inner = render(idx + 1, bgPremul);
        const op = L.opacity;
        return compositeOverBuf([inner[0] * op, inner[1] * op, inner[2] * op, inner[3] * op], parentBuf);
      };
      const out = render(0, [1, 1, 1, 1]);
      return [
        Math.round(Math.max(0, Math.min(1, out[0])) * 255),
        Math.round(Math.max(0, Math.min(1, out[1])) * 255),
        Math.round(Math.max(0, Math.min(1, out[2])) * 255)
      ];
    };

    const cleanCache = new Map();
    const getCleanCss = (raw) => {
      let c = cleanCache.get(raw);
      if (c === undefined) { c = stripCssComments(raw); cleanCache.set(raw, c); }
      return c;
    };
    const seenInlineKeys = new Set();
    let inlineUrlFlagged = false;
    let inlineEscFlagged = false;
    let cssUrlFlagged = false;
    let cssEscFlagged = false;
    let rawCssNulFlagged = false;
    let rawInlineNulFlagged = false;
    let rawInlineCommentFlagged = false;
    const hasUnclosedCssComment = (src) => {
      if (!src.includes('/*')) return false;
      const re = /\/\*|["'\\]|url\(/gi;
      let m;
      while ((m = re.exec(src)) !== null) {
        const tok = m[0];
        if (tok === '/*') {
          const ce = src.indexOf('*/', m.index + 2);
          if (ce < 0) return true;
          re.lastIndex = ce + 2;
        } else if (tok === '\\') {
          re.lastIndex = m.index + 2;
        } else if (tok.length === 4) {
          if (m.index > 0 && isCssIdentChar(src.charCodeAt(m.index - 1))) { re.lastIndex = m.index + 4; continue; }
          let p = m.index + 4;
          while (p < src.length && isAsciiWs(src.charCodeAt(p))) p++;
          if (p < src.length && (src.charCodeAt(p) === 34 || src.charCodeAt(p) === 39)) { re.lastIndex = p; continue; }
          while (p < src.length) {
            const ch = src.charCodeAt(p);
            if (ch === 92) { p += (src.charCodeAt(p + 1) === 13 && src.charCodeAt(p + 2) === 10) ? 3 : 2; continue; }
            if (ch === 41) { p++; break; }
            p++;
          }
          re.lastIndex = p;
        } else {
          let p = m.index + 1, q = tok.charCodeAt(0);
          while (p < src.length && q !== 0) { const nxt = advanceQuote(src, p, q); p = nxt.i; q = nxt.quote; }
          re.lastIndex = p;
        }
      }
      return false;
    };
    const inspectCssSecurity = (raw) => {
      if (!rawCssNulFlagged && raw.includes('\0')) {
        rawCssNulFlagged = true;
        findings.push({ rule: 'color-contrast', message: 'Malformed CSS syntax: NUL byte in stylesheet.' });
      }
      if (!rawInlineCommentFlagged && hasUnclosedCssComment(raw)) {
        rawInlineCommentFlagged = true;
        findings.push({ rule: 'color-contrast', message: 'Malformed CSS syntax: unclosed comment in stylesheet.' });
      }
      const clean = getCleanCss(raw);
      if (!cssUrlFlagged && checkCssExternalUrls(clean)) {
        cssUrlFlagged = true;
        findings.push({ rule: 'offline-zero-external', message: 'Document CSS contains prohibited external or protocol-relative URL.' });
      }
      if (!cssEscFlagged && hasEscapeOutsideQuotedString(clean)) {
        cssEscFlagged = true;
      }
      return clean;
    };
    const inspectDocCssSecurity = (doc, labelPrefix) => {
      if (!doc) return;
      for (const entry of doc.inlineStyles) {
        if (!rawInlineNulFlagged && entry.style.includes('\0')) {
          rawInlineNulFlagged = true;
          findings.push({ rule: 'color-contrast', message: `${labelPrefix}Malformed CSS syntax: NUL byte in style block.` });
        }
        if (!rawInlineCommentFlagged && hasUnclosedCssComment(entry.style)) {
          rawInlineCommentFlagged = true;
          findings.push({ rule: 'color-contrast', message: `${labelPrefix}Malformed CSS syntax: unclosed comment in inline style.` });
        }
        const ik = `${entry.tag}\0${entry.style}`;
        if (seenInlineKeys.has(ik)) continue;
        seenInlineKeys.add(ik);
        const cleaned = getCleanCss(entry.style);
        if (!inlineUrlFlagged && checkCssExternalUrls(cleaned)) {
          inlineUrlFlagged = true;
          findings.push({ rule: 'offline-zero-external', message: `${labelPrefix}Document inline style contains prohibited external URL.` });
        }
        if (!inlineEscFlagged && hasEscapeOutsideQuotedString(cleaned)) {
          inlineEscFlagged = true;
          findings.push({ rule: 'offline-zero-external', message: `${labelPrefix}Unsupported CSS escape sequence in inline style.` });
        }
      }
      for (const s of doc.styles) inspectCssSecurity(s);
      for (const sd of doc.srcdocDocs) {
        inspectDocCssSecurity(sd.docOn, `${labelPrefix}[srcdoc] `);
        if (sd.docOff) inspectDocCssSecurity(sd.docOff, `${labelPrefix}[srcdoc] [noscript] `);
      }
    };
    inspectDocCssSecurity(parsedDoc, '');
    if (jsOffDoc) inspectDocCssSecurity(jsOffDoc, '[noscript] ');

    // 9. Per-<style> isolated, fail-closed CSS parser, UTF-8 byte budget, unified inline-style & isolated srcdoc contrast engine, pre-matched selectors, sound @media cliques, exact DAG var(), and composited opacity/contrast
    const MAX_CSS_BYTES = 512 * 1024;
    const totalCssBytes = Math.max(sumBytes(parsedDoc.styles), jsOffDoc ? sumBytes(jsOffDoc.styles) : 0)
      + Math.max(parsedDoc.srcdocCssBytes, jsOffDoc ? jsOffDoc.srcdocCssBytes : 0)
      + Math.max(sumInlineBytes(parsedDoc.inlineStyles), jsOffDoc ? sumInlineBytes(jsOffDoc.inlineStyles) : 0);

    if (totalCssBytes > MAX_CSS_BYTES) {
      if (cssEscFlagged) {
        findings.push({ rule: 'offline-zero-external', message: 'Oversized CSS contains unsupported escape sequence outside string literal.' });
      }
      findings.push({ rule: 'color-contrast', message: 'CSS stylesheet size exceeded audit budget.' });
    } else {
      let cssMalformedFailed = false;
      const flagCssMalformed = (msg) => {
        if (!cssMalformedFailed) {
          cssMalformedFailed = true;
          findings.push({ rule: 'color-contrast', message: msg });
        }
      };
      if (cssEscFlagged) {
        findings.push({ rule: 'offline-zero-external', message: 'Unsupported CSS escape sequence outside string literal.' });
      }
      const splitTopLevel = (str, sepCode) => {
        const res = [];
        let start = 0, quote = 0;
        const delimStack = [];
        let i = 0;
        while (i < str.length) {
          const ch = str.charCodeAt(i);
          if (quote) {
            const nxt = advanceQuote(str, i, quote);
            i = nxt.i; quote = nxt.quote;
            continue;
          }
          if (ch === 34 || ch === 39) quote = ch;
          else if (ch === 40 || ch === 91) {
            if (delimStack.length >= 64) { flagCssMalformed('Malformed CSS syntax: delimiter nesting exceeded audit budget.'); break; }
            delimStack.push(ch);
          } else if (ch === 41 || ch === 93) {
            const want = ch === 41 ? 40 : 91;
            if (delimStack.length > 0 && delimStack[delimStack.length - 1] === want) delimStack.pop();
            else flagCssMalformed('Malformed CSS syntax: unmatched parenthesis or bracket in selector.');
          } else if (ch === sepCode && delimStack.length === 0) {
            res.push(str.slice(start, i));
            start = i + 1;
          }
          i++;
        }
        if (quote !== 0 || delimStack.length > 0) flagCssMalformed('Malformed CSS syntax: unclosed quote, parenthesis, or bracket in selector.');
        res.push(str.slice(start));
        return res;
      };

      const isContainerAtRule = (header) => {
        for (const kw of ['@media', '@supports', '@layer', '@container', '@scope', '@starting-style']) {
          if (matchAsciiAt(header, 0, kw)) {
            const after = header.charCodeAt(kw.length);
            if (Number.isNaN(after) || isAsciiWs(after) || after === 40) return true;
          }
        }
        return false;
      };

      const parseSimpleMediaCond = (header) => {
        const cond = { colorScheme: null, reducedMotion: null, orientation: null, minW: -Infinity, minOpen: false, maxW: Infinity, maxOpen: false, impossible: false };
        if (!matchAsciiAt(header, 0, '@media')) return cond;
        const body = toAsciiLower(header.slice(6));
        if (body.includes(',') || /\b(?:not|or)\b/.test(body)) return cond;
        const applyEq = (key, val) => {
          if (cond[key] && cond[key] !== val) cond.impossible = true;
          else cond[key] = val;
        };
        const applyMin = (v, open) => {
          if (v > cond.minW) { cond.minW = v; cond.minOpen = open; }
          else if (v === cond.minW && open) cond.minOpen = true;
        };
        const applyMax = (v, open) => {
          if (v < cond.maxW) { cond.maxW = v; cond.maxOpen = open; }
          else if (v === cond.maxW && open) cond.maxOpen = true;
        };
        for (const m of body.matchAll(/\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/g)) applyEq('colorScheme', m[1]);
        for (const m of body.matchAll(/\(\s*prefers-reduced-motion\s*:\s*(reduce|no-preference)\s*\)/g)) applyEq('reducedMotion', m[1]);
        for (const m of body.matchAll(/\(\s*orientation\s*:\s*(portrait|landscape)\s*\)/g)) applyEq('orientation', m[1]);
        for (const m of body.matchAll(/\(\s*min-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)/g)) applyMin(Number(m[1]), false);
        for (const m of body.matchAll(/\(\s*max-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)/g)) applyMax(Number(m[1]), false);
        for (const m of body.matchAll(/\(\s*width\s*(<=?|>=?)\s*(\d+(?:\.\d+)?)px\s*\)/g)) {
          const op = m[1], v = Number(m[2]);
          if (op === '<') applyMax(v, true);
          else if (op === '<=') applyMax(v, false);
          else if (op === '>') applyMin(v, true);
          else if (op === '>=') applyMin(v, false);
        }
        for (const m of body.matchAll(/\(\s*(\d+(?:\.\d+)?)px\s*(<=?|>=?)\s*width\s*\)/g)) {
          const v = Number(m[1]), op = m[2];
          if (op === '<') applyMin(v, true);
          else if (op === '<=') applyMin(v, false);
          else if (op === '>') applyMax(v, true);
          else if (op === '>=') applyMax(v, false);
        }
        for (const m of body.matchAll(/\(\s*(\d+(?:\.\d+)?)px\s*(<=?)\s*width\s*(<=?)\s*(\d+(?:\.\d+)?)px\s*\)/g)) {
          applyMin(Number(m[1]), m[2] === '<');
          applyMax(Number(m[4]), m[3] === '<');
        }
        for (const m of body.matchAll(/\(\s*(\d+(?:\.\d+)?)px\s*(>=?)\s*width\s*(>=?)\s*(\d+(?:\.\d+)?)px\s*\)/g)) {
          applyMax(Number(m[1]), m[2] === '>');
          applyMin(Number(m[4]), m[3] === '>');
        }
        if (cond.minW > cond.maxW || (cond.minW === cond.maxW && (cond.minOpen || cond.maxOpen))) cond.impossible = true;
        return cond;
      };
      const condsCompatible = (a, b) => {
        if (a.impossible || b.impossible) return false;
        if (a.colorScheme && b.colorScheme && a.colorScheme !== b.colorScheme) return false;
        if (a.reducedMotion && b.reducedMotion && a.reducedMotion !== b.reducedMotion) return false;
        if (a.orientation && b.orientation && a.orientation !== b.orientation) return false;
        let lo = -Infinity, loOpen = false;
        if (a.minW > lo) { lo = a.minW; loOpen = a.minOpen; }
        if (b.minW > lo) { lo = b.minW; loOpen = b.minOpen; }
        else if (b.minW === lo && b.minOpen) loOpen = true;
        let hi = Infinity, hiOpen = false;
        if (a.maxW < hi) { hi = a.maxW; hiOpen = a.maxOpen; }
        if (b.maxW < hi) { hi = b.maxW; hiOpen = b.maxOpen; }
        else if (b.maxW === hi && b.maxOpen) hiOpen = true;
        if (lo > hi || (lo === hi && (loOpen || hiOpen))) return false;
        return true;
      };

      const MAX_RULE_DEPTH = 16;
      const MAX_COND_GROUPS = 64;
      const MAX_TOTAL_RULES = 2000;
      const MAX_TOTAL_EVALS = 50000;
      const MAX_DOC_USE_EXPANSIONS = 1024;
      const MAX_DOC_NODE_VISITS = 200000;
      let docUseExpansions = 0;
      let docNodeVisits = 0;
      let docBudgetExceeded = false;
      const INLINE_ORDER = 1e9;
      const seenMalformedInline = new Set();
      const auditStylesheetList = (cleanSheets, modeDoc, modeLabel, rawSheets = null) => {
        for (const entry of modeDoc.inlineStyles) {
          if (seenMalformedInline.has(entry.style)) continue;
          seenMalformedInline.add(entry.style);
          parseDecls(getCleanCss(entry.style), 0, flagCssMalformed);
        }
        if (cleanSheets.length === 0 && modeDoc.inlineEls.length === 0 && !modeDoc.inlineDomOverflow && !(modeDoc.htmlNode && modeDoc.htmlNode.style) && !(modeDoc.bodyNode && modeDoc.bodyNode.style)) return;
        let totalStoredRules = 0;
        let totalEvals = 0;
        let nextRuleOrder = 0;
        const baseRules = [];
        const condGroups = [];
        let cssComplexityFailed = false;
        const flagComplexity = (msg) => {
          if (!cssComplexityFailed) {
            cssComplexityFailed = true;
            findings.push({ rule: 'color-contrast', message: msg });
          }
        };
        const parseSheet = (cleanCss, destBase, destConds, rawSupportsList = [], rawSelectorList = []) => {
          if (cleanCss.includes('\0')) flagCssMalformed('Malformed CSS syntax: NUL byte in stylesheet.');
          const condStack = [];
          let ci = 0, cHeaderStart = 0, cQuote = 0, rawSupIdx = 0, rawSelIdx = 0;
          const cDelimStack = [];
          const cLen = cleanCss.length;
          while (ci < cLen) {
            const ch = cleanCss.charCodeAt(ci);
            if (cQuote) {
              const nxt = advanceQuote(cleanCss, ci, cQuote);
              ci = nxt.i; cQuote = nxt.quote;
              continue;
            }
            const uEnd = skipUnquotedUrl(cleanCss, ci, flagCssMalformed);
            if (uEnd >= 0) { ci = uEnd; continue; }
            if (ch === 34 || ch === 39) { cQuote = ch; ci++; continue; }
            if (ch === 40 || ch === 91) {
              if (cDelimStack.length >= 64) {
                flagCssMalformed('Malformed CSS syntax: delimiter nesting exceeded audit budget.');
                break;
              }
              cDelimStack.push(ch); ci++; continue;
            }
            if (ch === 41 || ch === 93) {
              const want = ch === 41 ? 40 : 91;
              if (cDelimStack.length > 0 && cDelimStack[cDelimStack.length - 1] === want) cDelimStack.pop();
              else flagCssMalformed('Malformed CSS syntax: unmatched parenthesis, bracket, or brace.');
              ci++; continue;
            }
            if (cDelimStack.length > 0) {
              if (ch === 123 || ch === 125 || ch === 59) {
                flagCssMalformed('Malformed CSS syntax: unmatched parenthesis, bracket, or brace.');
                break;
              }
              ci++; continue;
            }
            if (ch === 59) { cHeaderStart = ci + 1; ci++; continue; }
            if (ch === 125) {
              if (condStack.length > 0) condStack.pop();
              else flagCssMalformed('Malformed CSS syntax: unmatched parenthesis, bracket, or brace.');
              cHeaderStart = ci + 1; ci++; continue;
            }
            if (ch === 123) {
              const header = trimAsciiWs(cleanCss.slice(cHeaderStart, ci));
              if (header && header.charCodeAt(0) === 64) {
                if (isContainerAtRule(header)) {
                  if (condStack.length >= MAX_RULE_DEPTH || destConds.length >= MAX_COND_GROUPS) {
                    flagComplexity('CSS nesting or conditional group complexity exceeded audit budget.');
                    break;
                  }
                  let rawHeader = header;
                  if (matchAsciiAt(header, 0, '@supports') && rawSupIdx < rawSupportsList.length) {
                    const cand = rawSupportsList[rawSupIdx];
                    if (cand.clean === header) {
                      rawHeader = cand.raw;
                      rawSupIdx++;
                    }
                  }
                  const parentId = condStack.length > 0 ? condStack[condStack.length - 1] : -1;
                  const nextId = destConds.length;
                  destConds.push({ id: nextId, parentId, header, rawHeader, mediaCond: parseSimpleMediaCond(header), rules: [] });
                  condStack.push(nextId);
                  cHeaderStart = ci + 1;
                  ci++;
                  continue;
                }
              }
              let bDepth = 1, bj = ci + 1, bq = 0;
              while (bj < cLen && bDepth > 0) {
                const bch = cleanCss.charCodeAt(bj);
                if (bq) { const nxt = advanceQuote(cleanCss, bj, bq); bj = nxt.i; bq = nxt.quote; continue; }
                const buEnd = skipUnquotedUrl(cleanCss, bj, flagCssMalformed);
                if (buEnd >= 0) { bj = buEnd; continue; }
                if (bch === 34 || bch === 39) bq = bch;
                else if (bch === 123) bDepth++;
                else if (bch === 125) bDepth--;
                bj++;
              }
              if (bDepth !== 0) flagCssMalformed('Malformed CSS syntax: unmatched parenthesis, bracket, or brace.');
              const inner = cleanCss.slice(ci + 1, bDepth === 0 ? bj - 1 : bj);
              if (header && header.charCodeAt(0) !== 64) {
                let selHeader = header;
                if (rawSelIdx < rawSelectorList.length) {
                  const candSel = rawSelectorList[rawSelIdx];
                  if (candSel.clean === header) {
                    selHeader = stripSelComments(candSel.raw);
                    rawSelIdx++;
                  }
                }
                const order = nextRuleOrder++;
                const decls = parseDecls(inner, order, flagCssMalformed);
                const touches = Object.keys(decls).some(k => k === 'color' || k === 'bg' || k === 'opacity' || k === 'fill' || k === 'font' || k === 'font-size' || k === 'font-weight' || k === 'display' || k === 'visibility' || k.startsWith('--'));
                if (touches) {
                  const dest = condStack.length > 0 ? destConds[condStack[condStack.length - 1]].rules : destBase;
                  for (const rawSel of splitTopLevel(selHeader, 44)) {
                    const sel = trimAsciiWs(rawSel);
                    if (!sel) continue;
                    if (++totalStoredRules > MAX_TOTAL_RULES) {
                      flagComplexity('CSS rule count exceeded audit budget.');
                      ci = cLen;
                      break;
                    }
                    dest.push({ selector: sel, decls, order, matches: null });
                  }
                  if (cssComplexityFailed) break;
                }
              }
              cHeaderStart = bj;
              ci = bj;
              continue;
            }
            ci++;
          }
          if (!cssComplexityFailed && (cDelimStack.length !== 0 || condStack.length !== 0 || cQuote !== 0)) {
            flagCssMalformed('Malformed CSS syntax: unmatched parenthesis, bracket, or brace.');
          }
        };
        const RAW_MATH_PROPS = new Set(['font', 'font-size', 'line-height']);
        const RAW_MATH_FUNCS = new Set(['calc', 'clamp', 'min', 'max', 'abs', 'sign', 'round', 'mod', 'rem', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sqrt', 'pow', 'exp', 'log', 'hypot']);
        const hasRawCalcCommentAbuttingOp = (rawCss) => {
          if (!rawCss || !rawCss.includes('/*') || !rawCss.includes('(')) return null;
          const n = rawCss.length;
          let i = 0;
          let prop = '';
          let propRaw = '';
          let propName = '';
          let inValue = false;
          let inTargetProp = false;
          let quote = 0;
          const parenStack = [];
          let prevKind = 'open';
          let sawComment = false;
          let sawWs = false;
          let lastIdent = '';
          let afterHyphen = false;
          const resetDecl = () => {
            prop = '';
            propRaw = '';
            propName = '';
            inValue = false;
            inTargetProp = false;
            parenStack.length = 0;
            prevKind = 'open';
            sawComment = false;
            sawWs = false;
            lastIdent = '';
            afterHyphen = false;
          };
          while (i < n) {
            const ch = rawCss.charCodeAt(i);
            if (quote) {
              const nxt = advanceQuote(rawCss, i, quote);
              i = nxt.i;
              quote = nxt.quote;
              if (!quote) { prevKind = 'value'; sawComment = false; sawWs = false; lastIdent = ''; afterHyphen = false; }
              continue;
            }
            if (ch === 34 || ch === 39) {
              quote = ch;
              i++;
              continue;
            }
            if (ch === 47 && rawCss.charCodeAt(i + 1) === 42) {
              const ce = rawCss.indexOf('*/', i + 2);
              i = ce < 0 ? n : ce + 2;
              if (!inValue) {
                if (prop.length < 64) { prop += ' '; propRaw += ' '; }
              } else if (parenStack.length > 0 && parenStack[parenStack.length - 1]) {
                sawComment = true;
              }
              lastIdent = '';
              afterHyphen = false;
              continue;
            }
            if (ch === 123 || ch === 125 || ch === 59) {
              resetDecl();
              i++;
              continue;
            }
            if (!inValue) {
              if (ch === 58) {
                propName = trimAsciiWs(prop);
                const isCustom = propName.startsWith('--');
                inTargetProp = RAW_MATH_PROPS.has(propName) || isCustom;
                if (isCustom) propName = trimAsciiWs(propRaw);
                inValue = true;
                prevKind = 'open';
                sawComment = false;
                sawWs = false;
                lastIdent = '';
                afterHyphen = false;
                i++;
                continue;
              }
              if (ch === 40) {
                prop = '';
                propRaw = '';
                i++;
                continue;
              }
              if (isAsciiWs(ch)) {
                if (prop && prop.length < 64) { prop += ' '; propRaw += ' '; }
              } else if (prop.length < 64) {
                prop += (ch >= 65 && ch <= 90) ? String.fromCharCode(ch + 32) : rawCss[i];
                propRaw += rawCss[i];
              }
              i++;
              continue;
            }
            if (!inTargetProp) { i++; continue; }
            if (isAsciiWs(ch)) {
              sawWs = true;
              lastIdent = '';
              afterHyphen = false;
              i++;
              continue;
            }
            const topIsMath = parenStack.length > 0 && parenStack[parenStack.length - 1];
            if (ch === 40) {
              const isMath = RAW_MATH_FUNCS.has(lastIdent) || (topIsMath && (lastIdent === 'var' || (lastIdent === '' && !afterHyphen)));
              parenStack.push(isMath);
              prevKind = 'open';
              sawComment = false;
              sawWs = false;
              lastIdent = '';
              afterHyphen = false;
              i++;
              continue;
            }
            if (ch === 41) {
              if (parenStack.length > 0) parenStack.pop();
              prevKind = 'value';
              sawComment = false;
              sawWs = false;
              lastIdent = '';
              afterHyphen = false;
              i++;
              continue;
            }
            if (ch === 44) {
              prevKind = 'comma';
              sawComment = false;
              sawWs = false;
              lastIdent = '';
              afterHyphen = false;
              i++;
              continue;
            }
            if (ch === 43 || ch === 45) {
              if (topIsMath) {
                if (prevKind === 'value') {
                  let rj = i + 1, sawCR = false, sawWR = false;
                  while (rj < n) {
                    const rc = rawCss.charCodeAt(rj);
                    if (isAsciiWs(rc)) { sawWR = true; rj++; }
                    else if (rc === 47 && rawCss.charCodeAt(rj + 1) === 42) {
                      sawCR = true;
                      const rce = rawCss.indexOf('*/', rj + 2);
                      rj = rce < 0 ? n : rce + 2;
                    } else break;
                  }
                  if ((sawComment || sawCR) && (!sawWs || (!sawWR && rj < n))) return propName;
                } else if (rawCss.charCodeAt(i + 1) === 47 && rawCss.charCodeAt(i + 2) === 42) {
                  return propName;
                }
              }
              afterHyphen = ch === 45 && lastIdent !== '';
              prevKind = 'op';
              sawComment = false;
              sawWs = false;
              lastIdent = '';
              i++;
              continue;
            }
            if (ch === 42 || ch === 47) {
              prevKind = 'op';
              sawComment = false;
              sawWs = false;
              lastIdent = '';
              afterHyphen = false;
              i++;
              continue;
            }
            if (ch === 92 && i + 1 < n) {
              i += 2;
              prevKind = 'value';
              sawComment = false;
              sawWs = false;
              lastIdent = '';
              afterHyphen = false;
              continue;
            }
            if ((ch >= 97 && ch <= 122) || (ch >= 65 && ch <= 90) || (ch >= 48 && ch <= 57) || ch === 95 || ch === 46 || ch === 37) {
              let j = i;
              let id = '';
              while (j < n) {
                const cj = rawCss.charCodeAt(j);
                if ((cj >= 97 && cj <= 122) || (cj >= 65 && cj <= 90) || (cj >= 48 && cj <= 57) || cj === 95 || cj === 46 || cj === 37) {
                  if (id.length < 32) id += (cj >= 65 && cj <= 90) ? String.fromCharCode(cj + 32) : rawCss[j];
                  j++;
                } else break;
              }
              lastIdent = afterHyphen ? '-blocked' : id;
              afterHyphen = false;
              prevKind = 'value';
              sawComment = false;
              sawWs = false;
              i = j;
              continue;
            }
            prevKind = 'other';
            sawComment = false;
            sawWs = false;
            lastIdent = '';
            afterHyphen = false;
            i++;
          }
          return null;
        };
        for (let si = 0; si < cleanSheets.length; si++) {
          if (cssComplexityFailed) break;
          const rawMathBadProp = (rawSheets && rawSheets[si]) ? hasRawCalcCommentAbuttingOp(rawSheets[si]) : null;
          if (rawMathBadProp) {
            findings.push({ rule: 'color-contrast', message: `${modeLabel}Malformed ${rawMathBadProp} math comment token (missing whitespace around +/-)` });
          }
          const rawHdrs = (rawSheets && rawSheets[si] && rawSheets[si].includes('/*')) ? extractRawRuleHeaders(rawSheets[si]) : { supports: [], selectors: [] };
          parseSheet(cleanSheets[si], baseRules, condGroups, rawHdrs.supports, rawHdrs.selectors);
        }
        for (const entry of modeDoc.inlineStyles) {
          const rawMathBadProp = hasRawCalcCommentAbuttingOp(entry.style);
          if (rawMathBadProp) {
            findings.push({ rule: 'color-contrast', message: `${modeLabel}Malformed ${rawMathBadProp} math comment token (missing whitespace around +/-)` });
          }
        }

        const hasFootnoteEl = (modeDoc.tags.get('p') || []).some(a => typeof a.class === 'string' && a.class.split(/[ \t\n\f\r]+/).includes('footnote'));
        const elList = [];
      const mkEl = (tag, id, classes, attrs, parent) => {
        const effAttrs = Object.assign(Object.create(null), attrs || {});
        if (id && !('id' in effAttrs)) effAttrs.id = id;
        if (classes && classes.length > 0 && !('class' in effAttrs)) effAttrs.class = classes.join(' ');
        const el = {
          tag, id: id || '', classes: new Set(classes || []), attrs: effAttrs,
          parent: parent || null, children: [], prevSibling: null, nextSibling: null
        };
        if (parent) {
          const prev = parent.children.length > 0 ? parent.children[parent.children.length - 1] : null;
          if (prev) { prev.nextSibling = el; el.prevSibling = prev; }
          parent.children.push(el);
        }
        elList.push(el);
        return el;
      };
      const elHtml = mkEl('html', '', [], {}, null);
      const elBody = mkEl('body', '', [], {}, elHtml);
      mkEl('a', '', ['skip-link'], { href: '#main' }, elBody);
      const elHeader = mkEl('header', '', ['site-header'], { role: 'banner' }, elBody);
      const elBrand = mkEl('div', '', ['brand'], {}, elHeader);
      mkEl('span', '', ['badge'], {}, elBrand);
      const elNav = mkEl('nav', '', [], {}, elHeader);
      mkEl('a', '', [], { href: '#main' }, elNav);
      const elMain = mkEl('main', 'main', [], { role: 'main', tabindex: '-1' }, elBody);
      const elHero = mkEl('div', '', ['hero-banner'], {}, elMain);
      mkEl('h1', '', [], {}, elHero);
      mkEl('p', '', [], {}, elHero);
      mkEl('p', '', ['webgl-fallback'], { role: 'alert', 'aria-live': 'polite' }, elMain);
      const elOverlay = mkEl('div', '', ['story-overlay'], {}, elMain);
      const elSection = mkEl('section', '', ['story-chapter-section'], {}, elOverlay);
      const elCard = mkEl('article', '', ['story-card'], { tabindex: '0', role: 'region', 'aria-roledescription': 'story chapter' }, elSection);
      mkEl('span', '', ['story-badge'], {}, elCard);
      mkEl('h2', '', [], {}, elCard);
      mkEl('p', '', [], {}, elCard);
      if (hasFootnoteEl) mkEl('p', '', ['footnote'], { role: 'note' }, elBody);
      const elStageNav = mkEl('div', '', ['stage-nav'], { role: 'toolbar' }, elBody);
      mkEl('button', '', ['stage-btn'], { type: 'button' }, elStageNav);
      mkEl('button', '', ['stage-btn', 'active'], { type: 'button', 'aria-current': 'step' }, elStageNav);
      const elSpecs = mkEl('section', 'specs', ['specs-section'], {}, elBody);
      const elSpecsCont = mkEl('div', '', ['specs-container'], {}, elSpecs);
      mkEl('h2', '', [], {}, elSpecsCont);
      const elSpecsGrid = mkEl('div', '', ['specs-grid'], {}, elSpecsCont);
      const elSpecCard = mkEl('div', '', ['spec-card'], {}, elSpecsGrid);
      mkEl('div', '', ['label'], {}, elSpecCard);
      mkEl('div', '', ['val'], {}, elSpecCard);
      const elFooter = mkEl('footer', '', [], { role: 'contentinfo' }, elBody);
      mkEl('p', '', [], {}, elFooter);

      const mergeInlineInto = (el, styleRaw, orderBase) => {
        const decls = parseDecls(getCleanCss(styleRaw), orderBase, flagCssMalformed);
        if (!el.inlineDecls) el.inlineDecls = Object.create(null);
        for (const [k, d] of Object.entries(decls)) {
          const prev = el.inlineDecls[k];
          if (!prev || (d.important && !prev.important) || (d.important === prev.important)) {
            el.inlineDecls[k] = d;
          }
        }
      };
      const applyRootNode = (el, rNode, orderBase) => {
        if (!rNode) return;
        el.id = rNode.id || '';
        el.classes = new Set(rNode.classes || []);
        el.attrs = Object.assign(Object.create(null), rNode.attrs || {});
        if (rNode.style) mergeInlineInto(el, rNode.style, orderBase);
      };
      applyRootNode(elHtml, modeDoc.htmlNode, INLINE_ORDER);
      applyRootNode(elBody, modeDoc.bodyNode, INLINE_ORDER + 1);

      // Mount inline-styled elements (and deduplicated HTML ancestor subtrees) into the DOM
      const realMainProbes = [];
      if (modeDoc.inlineDomOverflow) {
        flagComplexity('Inline style DOM complexity exceeded audit budget.');
      } else {
        const seenInlineElKeys = new Set();
        const uniqueInlineEls = [];
        for (const ie of modeDoc.inlineEls) {
          const ik = JSON.stringify([ie.tag, ie.ns || 'html', Boolean(ie.hasDirectText), ie.id, ie.classes, ie.canonAttrs, ie.style, Boolean(ie.isFirstChild), Boolean(ie.isLastChild), ie.ancestors.map(a => [a.tag, a.ns || 'html', Boolean(a.hasDirectText), a.id, a.classes, a.canonAttrs, a.style, Boolean(a.isFirstChild), Boolean(a.isLastChild)])]);
          if (seenInlineElKeys.has(ik)) continue;
          seenInlineElKeys.add(ik);
          uniqueInlineEls.push(ie);
        }
        let styledInlineCount = 0;
        let plainHtmlTextCount = 0;
        for (const ie of uniqueInlineEls) {
          if ((ie.ns === 'html' || !ie.ns) && !ie.style && !ie._aaaCloned && !ie._inForeign) plainHtmlTextCount++;
          else styledInlineCount++;
        }
        if (styledInlineCount > 256 || plainHtmlTextCount > 2048) {
          flagComplexity('Inline style DOM complexity exceeded audit budget.');
        } else {
          const ancChildMaps = new Map();
          const getOrMountAnc = (parentEl, a, styleOrder = null) => {
            let cmap = ancChildMaps.get(parentEl);
            if (!cmap) { cmap = new Map(); ancChildMaps.set(parentEl, cmap); }
            const ak = JSON.stringify([a.tag, a.ns || 'html', Boolean(a.hasDirectText), a.id, a.classes, a.canonAttrs, a.style, Boolean(a.isFirstChild), Boolean(a.isLastChild)]);
            let child = cmap.get(ak);
            if (!child) {
              child = mkEl(a.tag, a.id, a.classes, a.attrs, parentEl);
              child.ns = a.ns || 'html';
              child.hasDirectText = Boolean(a.hasDirectText);
              child.realFirstChild = a.isFirstChild;
              child.realLastChild = a.isLastChild;
              if (a.style) mergeInlineInto(child, a.style, styleOrder !== null ? styleOrder : (INLINE_ORDER + elList.length));
              cmap.set(ak, child);
            }
            return child;
          };
          const realMains = modeDoc.tags.get('main') || [];
          const realMainCount = realMains.length;
          const realMainNodes = Array.isArray(modeDoc.mainNodes) ? modeDoc.mainNodes : null;
          if (realMainCount >= 1 && realMainCount <= 64) {
            for (let pIdx = 0; pIdx < realMainCount; pIdx++) {
              const mNode = realMainNodes && realMainNodes[pIdx] ? realMainNodes[pIdx] : null;
              const attrs = mNode ? (mNode.attrs || {}) : (realMains[pIdx] || {});
              const id = mNode ? mNode.id : (typeof attrs.id === 'string' ? attrs.id : '');
              const classes = mNode ? mNode.classes : (typeof attrs.class === 'string' ? attrs.class.split(/[ \t\n\f\r]+/).filter(Boolean) : []);
              const effAttrs = Object.assign(Object.create(null), attrs);
              let curParent = elBody;
              if (mNode && Array.isArray(mNode.ancestors)) {
                for (const anc of mNode.ancestors) {
                  curParent = getOrMountAnc(curParent, anc);
                }
              }
              const probe = { tag: 'main', id, classes: new Set(classes), attrs: effAttrs, parent: curParent, children: [], prevSibling: null, nextSibling: null, ns: 'html' };
              if (mNode) {
                probe.realFirstChild = mNode.isFirstChild;
                probe.realLastChild = mNode.isLastChild;
              }
              if (typeof attrs.style === 'string' && attrs.style) {
                probe.inlineDecls = parseDecls(getCleanCss(attrs.style), INLINE_ORDER + 512 + pIdx, () => {});
              }
              realMainProbes.push(probe);
            }
          }
          for (let iei = 0; iei < uniqueInlineEls.length; iei++) {
            const ie = uniqueInlineEls[iei];
            if (realMainCount === 1 && ie.ancestors.length === 0 && ie.tag === 'main' && (ie.ns === 'html' || !ie.ns)) {
              if (ie.style) mergeInlineInto(elMain, ie.style, INLINE_ORDER + iei + 512);
              continue;
            }
            let curParent = elBody;
            for (const anc of ie.ancestors) {
              curParent = getOrMountAnc(curParent, anc);
            }
            getOrMountAnc(curParent, ie, INLINE_ORDER + iei + 512);
          }
        }
      }

      const MAX_SEL_DEPTH = 8;
      let selComplexityFailed = false;
      const flagSelComplexity = (msg) => {
        if (!selComplexityFailed) {
          selComplexityFailed = true;
          findings.push({ rule: 'color-contrast', message: msg || 'CSS selector complexity exceeded audit budget.' });
        }
      };
      const addSpec = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
      const maxSpec = (a, b) => {
        for (let si = 0; si < 4; si++) if (a[si] !== b[si]) return a[si] > b[si] ? a : b;
        return a;
      };
      const cmpSpec = (a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]) || (a[3] - b[3]);
      const matchAttrOp = (actual, op, expected, caseInsensitive) => {
        if (actual === undefined) return false;
        const a = caseInsensitive ? toAsciiLower(actual) : actual;
        const e = caseInsensitive ? toAsciiLower(expected) : expected;
        if (!op) return true;
        if (op === '=') return a === e;
        if (op === '~=') return e.length > 0 && a.split(/[ \t\n\f\r]+/).includes(e);
        if (op === '|=') return a === e || a.startsWith(e + '-');
        if (op === '^=') return e.length > 0 && a.startsWith(e);
        if (op === '$=') return e.length > 0 && a.endsWith(e);
        if (op === '*=') return e.length > 0 && a.includes(e);
        return false;
      };
      const tokenizeSelector = (sel, budget) => {
        const toks = [];
        let i = 0, len = sel.length;
        while (i < len) {
          if (++budget.steps > budget.maxSteps) return null;
          while (i < len && isAsciiWs(sel.charCodeAt(i))) i++;
          if (i >= len) break;
          const c = sel.charCodeAt(i);
          if (c === 62 || c === 43 || c === 126) {
            toks.push({ comb: String.fromCharCode(c) });
            i++;
            continue;
          }
          const s = i;
          let paren = 0, bracket = 0, quote = 0;
          while (i < len) {
            const ch = sel.charCodeAt(i);
            if (quote) {
              const nxt = advanceQuote(sel, i, quote);
              i = nxt.i; quote = nxt.quote;
              continue;
            }
            if (ch === 34 || ch === 39) quote = ch;
            else if (ch === 40) paren++;
            else if (ch === 41 && paren > 0) paren--;
            else if (ch === 91) bracket++;
            else if (ch === 93 && bracket > 0) bracket--;
            else if (paren === 0 && bracket === 0 && (isAsciiWs(ch) || ch === 62 || ch === 43 || ch === 126)) break;
            i++;
          }
          toks.push({ comp: sel.slice(s, i) });
          let sawWs = false;
          while (i < len && isAsciiWs(sel.charCodeAt(i))) { sawWs = true; i++; }
          if (sawWs && i < len) {
            const nc = sel.charCodeAt(i);
            if (nc !== 62 && nc !== 43 && nc !== 126) toks.push({ comb: ' ' });
          }
        }
        return toks;
      };
      const IGNORED_PSEUDOS = new Set(['hover', 'focus', 'focus-visible', 'active']);
      const matchCompound = (comp, el, depth, budget) => {
        if (!comp || depth > MAX_SEL_DEPTH || ++budget.steps > budget.maxSteps) return { ok: false, spec: [0, 0, 0, 0], fail: true, invalid: false };
        let spec = [0, 0, 0, 0];
        let matched = true;
        let sawSimple = false;
        let p = 0;
        const len = comp.length;
        while (p < len) {
          if (++budget.steps > budget.maxSteps) return { ok: false, spec, fail: true, invalid: false };
          const ch = comp.charCodeAt(p);
          if (ch >= 0x80) return { ok: false, spec, fail: true, invalid: false };
          if (ch === 42) {
            if (sawSimple) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
            sawSimple = true;
            p++;
            continue;
          }
          if (ch === 46) {
            sawSimple = true;
            const s = ++p;
            while (p < len && isIdentChar(comp.charCodeAt(p))) p++;
            if (p < len && comp.charCodeAt(p) >= 0x80) return { ok: false, spec, fail: true, invalid: false };
            const cls = toAsciiLower(comp.slice(s, p));
            if (!cls) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
            spec = addSpec(spec, [0, 0, 1, 0]);
            if (matched && (!el || !el.classes.has(cls))) matched = false;
          } else if (ch === 35) {
            sawSimple = true;
            const s = ++p;
            while (p < len && isIdentChar(comp.charCodeAt(p))) p++;
            if (p < len && comp.charCodeAt(p) >= 0x80) return { ok: false, spec, fail: true, invalid: false };
            const idv = toAsciiLower(comp.slice(s, p));
            if (!idv) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
            spec = addSpec(spec, [0, 1, 0, 0]);
            if (matched && (!el || toAsciiLower(el.id) !== idv)) matched = false;
          } else if (ch === 91) {
            sawSimple = true;
            let end = -1, q = 0, k = p + 1;
            while (k < len) {
              const kc = comp.charCodeAt(k);
              if (q) { const nxt = advanceQuote(comp, k, q); k = nxt.i; q = nxt.quote; continue; }
              if (kc === 34 || kc === 39) q = kc;
              else if (kc === 93) { end = k; break; }
              k++;
            }
            if (end < 0) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
            const inner = trimAsciiWs(comp.slice(p + 1, end));
            p = end + 1;
            if (!inner) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
            spec = addSpec(spec, [0, 0, 1, 0]);
            let ai = 0;
            while (ai < inner.length && !isAsciiWs(inner.charCodeAt(ai)) && !'=~|^$*'.includes(inner[ai])) ai++;
            const attrName = toAsciiLower(inner.slice(0, ai));
            if (!attrName) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
            while (ai < inner.length && isAsciiWs(inner.charCodeAt(ai))) ai++;
            if (ai >= inner.length) {
              if (matched && (!el || !hasOwn.call(el.attrs, attrName))) matched = false;
            } else {
              let op = '';
              if (inner[ai] === '=') { op = '='; ai++; }
              else if ('~|^$*'.includes(inner[ai]) && inner[ai + 1] === '=') { op = inner.slice(ai, ai + 2); ai += 2; }
              else return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
              while (ai < inner.length && isAsciiWs(inner.charCodeAt(ai))) ai++;
              let val = '';
              if (ai < inner.length && (inner[ai] === '"' || inner[ai] === "'")) {
                const qc = inner.charCodeAt(ai++);
                const vs = ai;
                while (ai < inner.length && inner.charCodeAt(ai) !== qc) {
                  if (inner.charCodeAt(ai) === 92 && ai + 1 < inner.length) ai += 2;
                  else ai++;
                }
                if (ai >= inner.length) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
                val = decodeCssEscapes(inner.slice(vs, ai));
                ai++;
              } else {
                const vs = ai;
                while (ai < inner.length && !isAsciiWs(inner.charCodeAt(ai))) ai++;
                if (ai === vs) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
                val = inner.slice(vs, ai);
              }
              while (ai < inner.length && isAsciiWs(inner.charCodeAt(ai))) ai++;
              let ciFlag = false;
              if (ai < inner.length) {
                const flag = trimAsciiWs(inner.slice(ai));
                if (flag === 'i' || flag === 'I') ciFlag = true;
                else return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
              }
              if (matched && (!el || !matchAttrOp(el.attrs[attrName], op, val, ciFlag))) matched = false;
            }
          } else if (ch === 58) {
            sawSimple = true;
            if (comp.charCodeAt(p + 1) === 58) {
              let ps = p + 2;
              while (ps < len && isIdentChar(comp.charCodeAt(ps))) ps++;
              if (ps === p + 2) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
              return { ok: false, spec, fail: true, invalid: false };
            }
            const fn = matchAsciiAt(comp, p, ':not(') ? 'not' : (matchAsciiAt(comp, p, ':is(') ? 'is' : (matchAsciiAt(comp, p, ':where(') ? 'where' : null));
            if (fn) {
              const openLen = fn.length + 2;
              let d = 1, k = p + openLen, q = 0;
              while (k < len && d > 0) {
                const kc = comp.charCodeAt(k);
                if (q) { const nxt = advanceQuote(comp, k, q); k = nxt.i; q = nxt.quote; continue; }
                if (kc === 34 || kc === 39) q = kc;
                else if (kc === 40) d++;
                else if (kc === 41) d--;
                k++;
              }
              if (d !== 0) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
              const argStr = trimAsciiWs(comp.slice(p + openLen, k - 1));
              p = k;
              const isForgiving = fn === 'is' || fn === 'where';
              if (!argStr && !isForgiving) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
              if (!argStr && isForgiving) {
                matched = false;
                continue;
              }
              const rawArgs = splitTopLevel(argStr, 44);
              const args = [];
              for (const ra of rawArgs) {
                const tr = trimAsciiWs(ra);
                if (!tr) {
                  if (isForgiving) continue;
                  return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
                }
                args.push(tr);
              }
              if (depth + 1 > MAX_SEL_DEPTH) return { ok: false, spec, fail: true, invalid: false };
              let anyMatch = false;
              let validCount = 0;
              let bestSpec = [0, 0, 0, 0];
              for (const arg of args) {
                const mr = evalSelector(arg, el, depth + 1, budget);
                if (mr.fail) return { ok: false, spec, fail: true, invalid: false };
                if (mr.invalid) {
                  if (isForgiving) continue;
                  return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
                }
                validCount++;
                if (fn !== 'where') bestSpec = maxSpec(bestSpec, mr.spec);
                if (mr.ok) anyMatch = true;
              }
              if (validCount === 0) {
                if (isForgiving) { matched = false; continue; }
                return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
              }
              if (fn !== 'where') spec = addSpec(spec, bestSpec);
              if (matched && (fn === 'not' ? anyMatch : !anyMatch)) matched = false;
            } else {
              const ps = ++p;
              while (p < len && isIdentChar(comp.charCodeAt(p))) p++;
              const pName = toAsciiLower(comp.slice(ps, p));
              if (!pName) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
              if (pName === 'root') {
                spec = addSpec(spec, [0, 0, 1, 0]);
                if (matched && el !== elHtml) matched = false;
              } else if (pName === 'first-child') {
                spec = addSpec(spec, [0, 0, 1, 0]);
                const isFirst = el && (el.realFirstChild !== undefined ? el.realFirstChild : el.prevSibling === null);
                if (matched && !isFirst) matched = false;
              } else if (pName === 'last-child') {
                spec = addSpec(spec, [0, 0, 1, 0]);
                const isLast = el && (el.realLastChild !== undefined ? el.realLastChild : el.nextSibling === null);
                if (matched && !isLast) matched = false;
              } else if (IGNORED_PSEUDOS.has(pName)) {
                spec = addSpec(spec, [0, 0, 1, 0]);
                matched = false;
              } else {
                return { ok: false, spec, fail: true, invalid: false };
              }
            }
          } else if (isAsciiAlpha(ch)) {
            if (sawSimple) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
            sawSimple = true;
            const s = p;
            while (p < len && isIdentChar(comp.charCodeAt(p))) p++;
            if (p < len && comp.charCodeAt(p) >= 0x80) return { ok: false, spec, fail: true, invalid: false };
            const tg = toAsciiLower(comp.slice(s, p));
            spec = addSpec(spec, [0, 0, 0, 1]);
            if (matched && (!el || el.tag !== tg)) matched = false;
          } else {
            return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
          }
        }
        return { ok: matched, spec, fail: false, invalid: false };
      };
      const evalSelector = (sel, el, depth, budget) => {
        if (sel.length > 4096 || depth > MAX_SEL_DEPTH) return { ok: false, spec: [0, 0, 0, 0], fail: true, invalid: false };
        const toks = tokenizeSelector(sel, budget);
        if (!toks) return { ok: false, spec: [0, 0, 0, 0], fail: true, invalid: false };
        if (!toks.length || toks[0].comb || toks[toks.length - 1].comb) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
        let totalSpec = [0, 0, 0, 0];
        for (let ti = 0; ti < toks.length; ti += 2) {
          if (toks[ti].comb) return { ok: false, spec: [0, 0, 0, 0], fail: false, invalid: true };
          const sr = matchCompound(toks[ti].comp, null, depth, budget);
          if (sr.fail || sr.invalid) return sr;
          totalSpec = addSpec(totalSpec, sr.spec);
        }
        if (!el) return { ok: false, spec: totalSpec, fail: false, invalid: false };
        const rec = (ti, node) => {
          if (++budget.steps > budget.maxSteps) return { ok: false, spec: totalSpec, fail: true, invalid: false };
          if (!node) return { ok: false, spec: totalSpec, fail: false, invalid: false };
          const cur = matchCompound(toks[ti].comp, node, depth, budget);
          if (cur.fail || cur.invalid || !cur.ok) return cur;
          if (ti === 0) return { ok: true, spec: totalSpec, fail: false, invalid: false };
          const comb = toks[ti - 1].comb;
          if (comb === '>') return rec(ti - 2, node.parent);
          if (comb === '+') return rec(ti - 2, node.prevSibling);
          if (comb === '~') {
            let sib = node.prevSibling;
            while (sib) {
              const sr = rec(ti - 2, sib);
              if (sr.fail || sr.invalid || sr.ok) return sr;
              sib = sib.prevSibling;
            }
            return { ok: false, spec: totalSpec, fail: false, invalid: false };
          }
          if (comb === ' ') {
            let anc = node.parent;
            while (anc) {
              const pr = rec(ti - 2, anc);
              if (pr.fail || pr.invalid || pr.ok) return pr;
              anc = anc.parent;
            }
            return { ok: false, spec: totalSpec, fail: false, invalid: false };
          }
          return { ok: false, spec: totalSpec, fail: false, invalid: true };
        };
        const out = rec(toks.length - 1, el);
        return out.ok ? { ok: true, spec: totalSpec, fail: false, invalid: false } : out;
      };

      const preMatchRuleList = (rules) => {
        for (const r of rules) {
          if (cssComplexityFailed) break;
          const matches = [];
          for (const el of elList) {
            if (++totalEvals > MAX_TOTAL_EVALS) {
              flagComplexity('CSS rule evaluation budget exceeded.');
              break;
            }
            const mr = evalSelector(r.selector, el, 0, { steps: 0, maxSteps: 512 });
            if (mr.fail) { flagSelComplexity('Unsupported or overly complex CSS selector on color/background rule.'); break; }
            if (mr.invalid) break;
            if (mr.ok) matches.push({ el, spec: mr.spec });
          }
          r.matches = matches;
        }
      };
      preMatchRuleList(baseRules);
      for (const cg of condGroups) {
        if (cssComplexityFailed) break;
        preMatchRuleList(cg.rules);
      }

      const mergeProp = (target, key, decl, spec) => {
        const entry = {
          value: decl.value, important: decl.important, spec, order: decl.order,
          fromShorthand: Boolean(decl.fromShorthand), unparseableShorthand: Boolean(decl.unparseableShorthand),
          shorthandFamily: decl.shorthandFamily || null, shorthandLineHeight: decl.shorthandLineHeight || null
        };
        const prev = target[key];
        if (!prev) { target[key] = entry; return; }
        if (key === 'visibility' && toAsciiLower(trimAsciiWs(entry.value)) === 'revert-layer' && entry.spec[0] > 0 && prev.spec[0] === 0 && (!prev.important || entry.important)) {
          return;
        }
        if (decl.important !== prev.important) {
          if (decl.important) target[key] = entry;
          return;
        }
        const sc = cmpSpec(spec, prev.spec);
        if (sc > 0 || (sc === 0 && decl.order >= prev.order)) {
          target[key] = entry;
        }
      };
      const parseVarCall = (val) => {
        if (!matchAsciiAt(val, 0, 'var(')) return null;
        let depth = 0, commaIdx = -1, q = 0;
        let k = 3;
        while (k < val.length) {
          const ch = val.charCodeAt(k);
          if (q) { const nxt = advanceQuote(val, k, q); k = nxt.i; q = nxt.quote; continue; }
          const uEnd = skipUnquotedUrl(val, k);
          if (uEnd >= 0) { k = uEnd; continue; }
          if (ch === 34 || ch === 39) q = ch;
          else if (ch === 40) depth++;
          else if (ch === 41) {
            depth--;
            if (depth === 0) {
              if (k !== val.length - 1) return null;
              return commaIdx >= 0
                ? { name: trimAsciiWs(val.slice(4, commaIdx)), fallback: trimAsciiWs(val.slice(commaIdx + 1, k)) }
                : { name: trimAsciiWs(val.slice(4, k)), fallback: null };
            }
          } else if (ch === 44 && depth === 1 && commaIdx < 0) commaIdx = k;
          k++;
        }
        return null;
      };
      const collectVarRefs = (raw, outSet) => {
        let i = 0, q = 0;
        while (i < raw.length) {
          const ch = raw.charCodeAt(i);
          if (q) { const nxt = advanceQuote(raw, i, q); i = nxt.i; q = nxt.quote; continue; }
          const uEnd = skipUnquotedUrl(raw, i);
          if (uEnd >= 0) { i = uEnd; continue; }
          if (ch === 34 || ch === 39) { q = ch; i++; continue; }
          if (matchAsciiAt(raw, i, 'var(') && (i === 0 || !isCssIdentChar(raw.charCodeAt(i - 1)))) {
            let p = i + 4;
            while (p < raw.length && isAsciiWs(raw.charCodeAt(p))) p++;
            const ns = p;
            while (p < raw.length && isCssIdentChar(raw.charCodeAt(p))) p++;
            const nm = raw.slice(ns, p);
            if (nm.startsWith('--')) outSet.add(nm);
            i = p;
            continue;
          }
          i++;
        }
      };


      const auditRuleSet = (rules, ctxLabel) => {
        if (cssComplexityFailed) return;
        const stylesByEl = new Map();
        for (const r of rules) {
          if (!r.matches || r.matches.length === 0) continue;
          for (const m of r.matches) {
            let st = stylesByEl.get(m.el);
            if (!st) { st = Object.create(null); stylesByEl.set(m.el, st); }
            for (const [k, d] of Object.entries(r.decls)) mergeProp(st, k, d, m.spec);
          }
        }
        for (const el of elList) {
          if (!el.inlineDecls) continue;
          let st = stylesByEl.get(el);
          if (!st) { st = Object.create(null); stylesByEl.set(el, st); }
          for (const [k, d] of Object.entries(el.inlineDecls)) mergeProp(st, k, d, [1, 0, 0, 0]);
        }
        const styleOf = (el) => stylesByEl.get(el) || Object.create(null);
        const varScopeCache = new Map();
        const resolverCache = new Map();
        const getEffectiveVars = (el) => {
          if (!el) return new Map();
          let m = varScopeCache.get(el);
          if (m) return m;
          m = new Map(getEffectiveVars(el.parent));
          const st = styleOf(el);
          for (const [k, d] of Object.entries(st)) {
            if (k.startsWith('--')) m.set(k, d.value);
          }
          varScopeCache.set(el, m);
          return m;
        };
        const MAX_CSS_VARS = 512;
        const DEPTH_FAIL = Symbol('DEPTH_FAIL');
        let varLimitFlagged = false;
        const flagVarLimit = (reason = 'depth/length/calls') => {
          if (!varLimitFlagged) {
            varLimitFlagged = true;
            const detail = reason === 'count'
              ? `count limit; max vars ${MAX_CSS_VARS}`
              : `${reason} limit; max depth 32, length 4096, calls 128`;
            findings.push({ rule: 'color-contrast', message: `${ctxLabel}Custom-property expansion exceeded safety cap (${detail}).` });
          }
        };
        const getResolver = (el) => {
          let api = resolverCache.get(el);
          if (api) return api;
          const varsMap = getEffectiveVars(el);
          const cyclic = new Set();
          const tooManyVars = varsMap.size > MAX_CSS_VARS;
          if (!tooManyVars && varsMap.size > 0) {
            let nextIdx = 0;
            const indices = new Map(), lowlink = new Map(), onStack = new Set(), tarjanStack = [];
            for (const startKey of varsMap.keys()) {
              if (indices.has(startKey)) continue;
              const dfs = [{ node: startKey, deps: null, di: 0 }];
              while (dfs.length > 0) {
                const top = dfs[dfs.length - 1];
                if (top.deps === null) {
                  indices.set(top.node, nextIdx);
                  lowlink.set(top.node, nextIdx);
                  nextIdx++;
                  tarjanStack.push(top.node);
                  onStack.add(top.node);
                  const refSet = new Set();
                  collectVarRefs(varsMap.get(top.node) || '', refSet);
                  top.deps = Array.from(refSet);
                }
                if (top.di < top.deps.length) {
                  const dep = top.deps[top.di++];
                  if (!varsMap.has(dep)) continue;
                  if (dep === top.node) cyclic.add(top.node);
                  if (!indices.has(dep)) dfs.push({ node: dep, deps: null, di: 0 });
                  else if (onStack.has(dep)) lowlink.set(top.node, Math.min(lowlink.get(top.node), indices.get(dep)));
                } else {
                  if (lowlink.get(top.node) === indices.get(top.node)) {
                    const scc = [];
                    while (true) {
                      const w = tarjanStack.pop();
                      onStack.delete(w);
                      scc.push(w);
                      if (w === top.node) break;
                    }
                    if (scc.length > 1) for (const w of scc) cyclic.add(w);
                  }
                  dfs.pop();
                  if (dfs.length > 0) {
                    const par = dfs[dfs.length - 1];
                    lowlink.set(par.node, Math.min(lowlink.get(par.node), lowlink.get(top.node)));
                  }
                }
              }
            }
          }
          const varMemo = new Map();
          const resolveExpr = (raw) => {
            let cur = raw;
            let inlineSteps = 0;
            while (cur) {
              if (++inlineSteps > 32) { flagVarLimit('depth'); return DEPTH_FAIL; }
              const trimmed = trimAsciiWs(cur);
              const vc = parseVarCall(trimmed);
              if (!vc) return trimmed;
              const res = evalVar(vc.name);
              if (res === DEPTH_FAIL) return DEPTH_FAIL;
              if (res !== null) return res;
              if (vc.fallback === null) return null;
              cur = vc.fallback;
            }
            return null;
          };
          const MAX_NESTED_VAR_CALLS = 128;
          const MAX_NESTED_VAR_LEN = 4096;
          const nestedMemo = new Map();
          let nestedVarCalls = 0;
          const resolveNestedVars = (raw, depth = 0) => {
            if (!raw || typeof raw !== 'string') return raw;
            if (depth > 32) { flagVarLimit('depth'); return DEPTH_FAIL; }
            if (raw.length > MAX_NESTED_VAR_LEN) { flagVarLimit('length'); return DEPTH_FAIL; }
            if (nestedVarCalls > MAX_NESTED_VAR_CALLS) { flagVarLimit('calls'); return DEPTH_FAIL; }
            if (nestedMemo.has(raw)) return nestedMemo.get(raw);
            if (!/var\(/i.test(raw)) return trimAsciiWs(raw);
            if (++nestedVarCalls > MAX_NESTED_VAR_CALLS) { flagVarLimit('calls'); return DEPTH_FAIL; }
            let out = '';
            let i = 0;
            while (i < raw.length) {
              if (matchAsciiAt(raw, i, 'var(')) {
                let d = 1, k = i + 4, comma = -1, q = 0;
                while (k < raw.length && d > 0) {
                  const ch = raw.charCodeAt(k);
                  if (q) { const nxt = advanceQuote(raw, k, q); k = nxt.i; q = nxt.quote; continue; }
                  if (ch === 34 || ch === 39) q = ch;
                  else if (ch === 40) d++;
                  else if (ch === 41) d--;
                  else if (ch === 44 && d === 1 && comma < 0) comma = k;
                  if (d > 0) k++;
                }
                if (d !== 0) return DEPTH_FAIL;
                const vName = trimAsciiWs(raw.slice(i + 4, comma >= 0 ? comma : k));
                if (!vName.startsWith('--') || /\s/.test(vName)) return null;
                let val = evalVar(vName);
                if (val === DEPTH_FAIL) return DEPTH_FAIL;
                if (val === null) {
                  if (comma < 0) return null;
                  val = resolveNestedVars(raw.slice(comma + 1, k), depth + 1);
                  if (val === DEPTH_FAIL || val === null) return val;
                } else {
                  val = resolveNestedVars(val, depth + 1);
                  if (val === DEPTH_FAIL || val === null) return val;
                }
                if (out.length + val.length > MAX_NESTED_VAR_LEN) {
                  flagVarLimit('length');
                  nestedMemo.set(raw, DEPTH_FAIL);
                  return DEPTH_FAIL;
                }
                out += val;
                i = k + 1;
              } else {
                if (out.length >= MAX_NESTED_VAR_LEN) {
                  flagVarLimit('length');
                  nestedMemo.set(raw, DEPTH_FAIL);
                  return DEPTH_FAIL;
                }
                out += raw[i++];
              }
            }
            const res = trimAsciiWs(out);
            if (res.length > MAX_NESTED_VAR_LEN) {
              flagVarLimit('length');
              nestedMemo.set(raw, DEPTH_FAIL);
              return DEPTH_FAIL;
            }
            nestedMemo.set(raw, res);
            return res;
          };
          const evalVar = (name) => {
            if (tooManyVars || cyclic.has(name) || !varsMap.has(name)) return null;
            if (varMemo.has(name)) return varMemo.get(name);
            const raw = varsMap.get(name);
            if (!raw) { varMemo.set(name, null); return null; }
            const res = resolveExpr(raw);
            varMemo.set(name, res);
            return res;
          };
          api = {
            DEPTH_FAIL,
            tooManyVars,
            resolveRaw(raw) {
              if (tooManyVars) { flagVarLimit('count'); return DEPTH_FAIL; }
              const top = resolveExpr(raw);
              if (top === DEPTH_FAIL || !top) return top;
              return /var\(/i.test(top) ? resolveNestedVars(top, 0) : top;
            },
            resolveColor(raw, isBg = false, allowNone = false) {
              if (tooManyVars) return null;
              const out = resolveExpr(raw);
              if (out === DEPTH_FAIL || !out) return null;
              if (isBg && allowNone && toAsciiLower(out) === 'none') return [0, 0, 0, 0];
              return parseLiteralColor(out);
            }
          };
          resolverCache.set(el, api);
          return api;
        };

        const htmlSt = styleOf(elHtml);
        const bodySt = styleOf(elBody);
        const resolveRootFg = (el, st, inhFg) => {
          if (!st.color) return inhFg;
          const res = getResolver(el);
          const raw = res.resolveRaw(st.color.value);
          if (raw === res.DEPTH_FAIL || !raw) return null;
          const low = toAsciiLower(raw);
          if (low === 'inherit' || low === 'currentcolor') return inhFg;
          return parseLiteralColor(raw);
        };
        const resolveRootBg = (el, st, parentBg, resolvedFg) => {
          if (!st.bg) return null;
          const res = getResolver(el);
          const raw = res.resolveRaw(st.bg.value);
          if (raw === res.DEPTH_FAIL || !raw) return null;
          const low = toAsciiLower(raw);
          if (low === 'none') return st.bg.fromShorthand ? [0, 0, 0, 0] : null;
          if (low === 'inherit') return parentBg ? parentBg.slice() : [0, 0, 0, 0];
          if (low === 'currentcolor') return resolvedFg;
          return parseLiteralColor(raw);
        };
        const htmlFgPre = resolveRootFg(elHtml, htmlSt, [0, 0, 0, 1]);
        const bodyFgPre = resolveRootFg(elBody, bodySt, htmlFgPre);
        const htmlBgPre = resolveRootBg(elHtml, htmlSt, null, htmlFgPre);
        const bodyBgPre = resolveRootBg(elBody, bodySt, htmlBgPre, bodyFgPre);
        const propagateBodyBg = (!htmlSt.bg || (htmlBgPre && htmlBgPre[3] === 0)) && Boolean(bodyBgPre);

        const parseFontLen = (rawVal, parentPx, rootPx) => {
          if (!rawVal || typeof rawVal !== 'string') return null;
          const s = trimAsciiWs(rawVal);
          const m = s.match(/^([+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(px|pt|rem|em)$/i);
          if (!m) return null;
          const num = Number(m[1]);
          if (!Number.isFinite(num) || num < 0) return null;
          const unit = toAsciiLower(m[2]);
          if (unit === 'px') return num <= 1e6 ? num : null;
          if (unit === 'pt') { const r = num * 96 / 72; return (Number.isFinite(r) && r <= 1e6) ? r : null; }
          if (unit === 'rem') { if (rootPx === null) return null; const r = num * rootPx; return (Number.isFinite(r) && r <= 1e6) ? r : null; }
          if (parentPx === null) return null;
          const r = num * parentPx;
          return (Number.isFinite(r) && r <= 1e6) ? r : null;
        };
        const resolveNumericWeight = (rawVal, parentWeight) => {
          if (!rawVal || typeof rawVal !== 'string') return null;
          const lw = toAsciiLower(trimAsciiWs(rawVal));
          if (lw === 'normal') return 400;
          if (lw === 'bold') return 700;
          if (lw === 'bolder') return parentWeight < 350 ? 400 : (parentWeight < 550 ? 700 : 900);
          if (lw === 'lighter') return parentWeight < 550 ? 100 : (parentWeight < 750 ? 400 : 700);
          const n = Number(lw);
          return (Number.isFinite(n) && n >= 1 && n <= 1000) ? n : null;
        };
        const SVG_TEXT_TAGS = new Set(['text', 'tspan', 'textpath']);
        const defsById = new Map();
        const collectDefsTargets = (node, inDefsTree) => {
          const nextInDefs = inDefsTree || (node.ns === 'svg' && node.tag === 'defs');
          if (nextInDefs && node.id && !defsById.has(node.id)) {
            defsById.set(node.id, node);
          }
          for (const ch of node.children) collectDefsTargets(ch, nextInDefs);
        };
        collectDefsTargets(elHtml, false);
        const hasHtmlMainDescendant = (node) => {
          for (const ch of node.children) {
            if ((!ch.ns || ch.ns === 'html') && ch.tag === 'main') return true;
            if (hasHtmlMainDescendant(ch)) return true;
          }
          return false;
        };
        const rootFsDecl = htmlSt['font-size'];
        const rootFsRaw = rootFsDecl
          ? ((rootFsDecl.fromShorthand && rootFsDecl.unparseableShorthand) ? null : getResolver(elHtml).resolveRaw(rootFsDecl.value))
          : null;
        const rootFontPx = rootFsDecl
          ? ((rootFsRaw && rootFsRaw !== getResolver(elHtml).DEPTH_FAIL) ? parseFontLen(rootFsRaw, 16, 16) : null)
          : 16;
        let useExpansions = 0;
        const MAX_USE_EXPANSIONS = 256;
        let useBudgetExceeded = false;
        const allRealMainsOverride = (prop) => {
          if (realMainProbes.length === 0) return false;
          for (const probe of realMainProbes) {
            const pst = Object.create(null);
            for (const r of rules) {
              if (cssComplexityFailed) return false;
              const hasRelevant = Boolean(r.decls[prop]) || Object.keys(r.decls).some(k => k.startsWith('--'));
              if (!hasRelevant) continue;
              if (++totalEvals > MAX_TOTAL_EVALS) {
                flagComplexity('CSS rule evaluation budget exceeded.');
                return false;
              }
              const mr = evalSelector(r.selector, probe, 0, { steps: 0, maxSteps: 512 });
              if (mr.fail) {
                flagSelComplexity('Unsupported or overly complex CSS selector on color/background rule.');
                return false;
              }
              if (mr.invalid) continue;
              if (mr.ok) {
                for (const [k, d] of Object.entries(r.decls)) {
                  if (k === prop || k.startsWith('--')) mergeProp(pst, k, d, mr.spec);
                }
              }
            }
            if (probe.inlineDecls) {
              for (const [k, d] of Object.entries(probe.inlineDecls)) {
                if (k === prop || k.startsWith('--')) mergeProp(pst, k, d, [1, 0, 0, 0]);
              }
            }
            if (!pst[prop]) return false;
            stylesByEl.set(probe, pst);
            varScopeCache.delete(probe);
            resolverCache.delete(probe);
            const pRes = getResolver(probe);
            const pvRaw = pRes.resolveRaw(pst[prop].value);
            const pvLow = (pvRaw !== pRes.DEPTH_FAIL && pvRaw) ? toAsciiLower(trimAsciiWs(pvRaw)) : '';
            if (prop === 'visibility') {
              if (pvLow !== 'visible' && pvLow !== 'initial') return false;
            } else if (!isValidNonNoneDisplay(pvLow)) {
              return false;
            }
          }
          return true;
        };
        const walkNode = (el, parentBgValid, inhColor, bgChangedSinceColor, parentOpacity, parentLayers, parentOwnBg, parentOwnOpacity, inhSvgFill, inhWeight, inhFontPx, inSvgTextCtx, inDefs = false, activeUseIds = null, inhVis = 'visible', inhVisSource = '') => {
          if (cssComplexityFailed || docBudgetExceeded) return;
          if (++docNodeVisits > MAX_DOC_NODE_VISITS) {
            docBudgetExceeded = true;
            findings.push({ rule: 'color-contrast', message: `${ctxLabel}DOM contrast traversal complexity exceeded audit budget.` });
            return;
          }
          if (el.ns === 'svg' && el.tag === 'defs') return;
          const st = styleOf(el);
          const resolver = getResolver(el);
          const elLabel = el.tag === 'body' ? 'Body' : (el.classes.size ? '.' + Array.from(el.classes)[0] : el.tag);
          const isHtmlEl = !el.ns || el.ns === 'html';
          const isMainSelf = isHtmlEl && el.tag === 'main';
          const wrapsMain = !isMainSelf && hasHtmlMainDescendant(el);

          if (isHtmlEl && el.attrs && hasOwn.call(el.attrs, 'hidden')) {
            if (el === elHtml || el === elBody || isMainSelf) {
              findings.push({ rule: 'color-contrast', message: `${ctxLabel}Landmark ${elLabel} has hidden attribute (hidden primary content)` });
            } else if (wrapsMain) {
              findings.push({ rule: 'color-contrast', message: `${ctxLabel}Landmark main hidden via ${elLabel} (hidden attribute)` });
            }
            return;
          }

          if (st.display) {
            const dispRaw = resolver.resolveRaw(st.display.value);
            if (dispRaw !== resolver.DEPTH_FAIL && dispRaw && toAsciiLower(trimAsciiWs(dispRaw)) === 'none') {
              if (!(el === elMain && realMainProbes.length > 0 && allRealMainsOverride('display'))) {
                if (el === elHtml || el === elBody || isMainSelf) {
                  findings.push({ rule: 'color-contrast', message: `${ctxLabel}Landmark ${elLabel} has display: none (hidden primary content)` });
                } else if (wrapsMain) {
                  findings.push({ rule: 'color-contrast', message: `${ctxLabel}Landmark main hidden via ${elLabel} (display: none)` });
                }
                return;
              }
            }
          }

          let curVis = inhVis;
          let curVisSource = inhVisSource;
          let hasOwnVis = false;
          if (st.visibility) {
            const visRaw = resolver.resolveRaw(st.visibility.value);
            const visLow = (visRaw !== resolver.DEPTH_FAIL && visRaw) ? toAsciiLower(trimAsciiWs(visRaw)) : '';
            if (visLow === 'visible' || visLow === 'initial') {
              curVis = 'visible'; curVisSource = ''; hasOwnVis = true;
            } else if (visLow === 'hidden' || visLow === 'collapse') {
              curVis = visLow; curVisSource = elLabel; hasOwnVis = true;
            }
            // unset, inherit, revert, revert-layer, IACVT (''), DEPTH_FAIL, invalid -> inherit inhVis/inhVisSource
          }
          if (el === elMain && curVis !== 'visible' && realMainProbes.length > 0 && allRealMainsOverride('visibility')) {
            curVis = 'visible'; curVisSource = ''; hasOwnVis = false;
          }
          if (curVis !== 'visible' && (el === elHtml || el === elBody || isMainSelf)) {
            const msg = hasOwnVis
              ? `${ctxLabel}Landmark ${elLabel} has visibility: ${curVis} (hidden primary content)`
              : `${ctxLabel}Landmark ${elLabel} hidden via ${curVisSource} (visibility: ${curVis})`;
            findings.push({ rule: 'color-contrast', message: msg });
          }

          let ownOpacity = 1;
          if (st.opacity) {
            const opRaw = resolver.resolveRaw(st.opacity.value);
            if (opRaw !== resolver.DEPTH_FAIL && opRaw && toAsciiLower(opRaw) === 'inherit') {
              ownOpacity = parentOwnOpacity;
            } else {
              const ov = (opRaw === resolver.DEPTH_FAIL || !opRaw) ? null : parseAlpha(opRaw, false);
              if (ov === null) {
                if (!resolver.tooManyVars) findings.push({ rule: 'color-contrast', message: `${ctxLabel}Unparseable opacity "${st.opacity.value}" on ${elLabel}` });
              } else {
                ownOpacity = ov;
              }
            }
          }
          const effOpacity = parentOpacity * ownOpacity;
          if (effOpacity < 0.05) {
            findings.push({ rule: 'color-contrast', message: `${ctxLabel}${elLabel} has effective opacity ${effOpacity.toFixed(3)} (< 0.05, invisible text)` });
          }

          let bgValid = parentBgValid;
          let hasOwnBg = false;
          let parsedOwnBg = null;
          let curColor = inhColor;
          let curBgChanged = bgChangedSinceColor;
          const hasOwnColor = Boolean(st.color);
          if (hasOwnColor) {
            const colRaw = resolver.resolveRaw(st.color.value);
            const colLow = (colRaw !== resolver.DEPTH_FAIL && colRaw) ? toAsciiLower(colRaw) : '';
            if (colLow === 'inherit' || colLow === 'currentcolor') {
              curColor = { parsed: inhColor.parsed, raw: st.color.value, explicit: true, valid: inhColor.valid };
            } else {
              const parsedFg = (colRaw !== resolver.DEPTH_FAIL && colRaw) ? parseLiteralColor(colRaw) : null;
              if (!parsedFg && parentBgValid && !resolver.tooManyVars) {
                findings.push({ rule: 'color-contrast', message: `${ctxLabel}Unparseable foreground color "${st.color.value}" on ${elLabel}` });
              }
              curColor = { parsed: parsedFg, raw: st.color.value, explicit: true, valid: Boolean(parsedFg) };
            }
            curBgChanged = false;
          }

          // SVG fill inheritance (symbolic currentColor, fail-closed unparseable fill)
          let curSvgFill = inhSvgFill;
          let hasOwnFill = false;
          const attrFill = (el.ns === 'svg' && el.attrs && typeof el.attrs.fill === 'string' && trimAsciiWs(el.attrs.fill)) ? trimAsciiWs(el.attrs.fill) : null;
          if (el.ns === 'svg' && (st.fill || attrFill)) {
            hasOwnFill = true;
            const fillRaw = st.fill ? st.fill.value : attrFill;
            const fillVal = st.fill ? resolver.resolveRaw(st.fill.value) : attrFill;
            const fillLow = (fillVal !== resolver.DEPTH_FAIL && fillVal) ? toAsciiLower(trimAsciiWs(fillVal)) : '';
            if (fillLow === 'none') {
              curSvgFill = { parsed: null, raw: 'none', valid: false, isCurrentColor: false };
            } else if (fillLow === 'currentcolor') {
              curSvgFill = { parsed: null, raw: 'currentcolor', valid: true, isCurrentColor: true };
            } else if (fillLow === 'inherit') {
              curSvgFill = inhSvgFill;
            } else {
              const pf = (fillVal !== resolver.DEPTH_FAIL && fillVal) ? parseLiteralColor(fillVal) : null;
              if (!pf && parentBgValid && !resolver.tooManyVars) {
                findings.push({ rule: 'color-contrast', message: `${ctxLabel}Unparseable SVG fill "${fillRaw}" on ${elLabel}` });
              }
              curSvgFill = pf ? { parsed: pf, raw: fillVal, valid: true, isCurrentColor: false } : { parsed: null, raw: fillRaw, valid: false, isCurrentColor: false };
            }
          }

          let curWeight = (el.tag === 'h1' || el.tag === 'h2') ? 700 : inhWeight;
          let multiTokFontVar = false;
          if (st['font-weight']) {
            const wRes = resolver.resolveRaw(st['font-weight'].value);
            if (wRes === resolver.DEPTH_FAIL || !wRes) {
              curWeight = 400; // fail closed rather than preserving h1/h2 default bold
            } else if (st['font-weight'].fromShorthand && /\s/.test(trimAsciiWs(wRes))) {
              curWeight = 400;
              multiTokFontVar = true;
            } else if (toAsciiLower(trimAsciiWs(wRes)) === 'inherit') {
              curWeight = inhWeight;
            } else {
              const nw = resolveNumericWeight(wRes, inhWeight);
              curWeight = nw !== null ? nw : 400;
            }
          }
          let curFontPx = (el.tag === 'h1') ? (inhFontPx !== null ? inhFontPx * 2 : null) : ((el.tag === 'h2') ? (inhFontPx !== null ? inhFontPx * 1.5 : null) : inhFontPx);
          if (multiTokFontVar) {
            curFontPx = null;
          } else if (st['font-size']) {
            const fsRes = resolver.resolveRaw(st['font-size'].value);
            if (fsRes === resolver.DEPTH_FAIL || !fsRes) {
              curFontPx = null; // fail closed to 4.5:1
            } else if (toAsciiLower(trimAsciiWs(fsRes)) === 'inherit') {
              curFontPx = inhFontPx;
            } else if (st['font-size'].fromShorthand && st['font-size'].unparseableShorthand) {
              curFontPx = null;
            } else {
              const px = parseFontLen(fsRes, inhFontPx, el === elHtml ? 16 : rootFontPx);
              curFontPx = px !== null ? px : null; // dynamic/unparseable (calc/vw/clamp/var) fails closed to 4.5:1
            }
          }
          const validateShorthandMeta = (decl) => {
            if (!decl || !decl.fromShorthand) return true;
            if (decl.shorthandFamily) {
              const sfStr = decl.shorthandFamily;
              const fItems = [];
              let cs = 0, fq = 0, fpd = 0;
              for (let fi = 0; fi < sfStr.length; fi++) {
                const fc = sfStr.charCodeAt(fi);
                if (fq) { if (fc === 92 && fi + 1 < sfStr.length) { fi++; continue; } if (fc === fq) fq = 0; continue; }
                if (fc === 34 || fc === 39) fq = fc;
                else if (fc === 40) fpd++;
                else if (fc === 41) { if (fpd > 0) fpd--; }
                else if (fc === 44 && fpd === 0) { fItems.push(trimAsciiWs(sfStr.slice(cs, fi))); cs = fi + 1; }
              }
              fItems.push(trimAsciiWs(sfStr.slice(cs)));
              if (fItems.length === 0) return false;
              for (const fi of fItems) {
                const fRes = /var\(/i.test(fi) ? resolver.resolveRaw(fi) : fi;
                if (fRes === resolver.DEPTH_FAIL || !fRes || !isValidFontFamilyStr(fRes)) return false;
              }
            }
            if (decl.shorthandLineHeight) {
              const lhRes = resolver.resolveRaw(decl.shorthandLineHeight);
              if (lhRes === resolver.DEPTH_FAIL || !lhRes || !isValidLineHeightStr(lhRes)) return false;
            }
            return true;
          };
          if (st['font-weight'] && !validateShorthandMeta(st['font-weight'])) curWeight = inhWeight;
          if (st['font-size'] && !validateShorthandMeta(st['font-size'])) curFontPx = null;

          const isSvgText = el.ns === 'svg' && (SVG_TEXT_TAGS.has(el.tag) || (el.tag === 'a' && inSvgTextCtx));
          if (st.bg && !isSvgText) {
            hasOwnBg = true;
            curBgChanged = !hasOwnColor;
            if (parentBgValid) {
              const bgRaw = resolver.resolveRaw(st.bg.value);
              const bgLow = (bgRaw !== resolver.DEPTH_FAIL && bgRaw) ? toAsciiLower(bgRaw) : '';
              if (bgLow === 'none' && st.bg.fromShorthand) {
                parsedOwnBg = [0, 0, 0, 0];
              } else if (bgLow === 'inherit') {
                parsedOwnBg = parentOwnBg ? parentOwnBg.slice() : [0, 0, 0, 0];
              } else if (bgLow === 'currentcolor') {
                parsedOwnBg = (curColor.valid && curColor.parsed) ? curColor.parsed.slice() : null;
              } else {
                parsedOwnBg = (bgRaw !== resolver.DEPTH_FAIL && bgRaw) ? parseLiteralColor(bgRaw) : null;
              }
              if (!parsedOwnBg) {
                if (!resolver.tooManyVars) {
                  findings.push({ rule: 'color-contrast', message: `${ctxLabel}Unparseable background color "${st.bg.value}" on ${elLabel}` });
                }
                bgValid = false;
              }
            } else {
              bgValid = false;
            }
          }

          const layerBg = (el === elHtml && propagateBodyBg) ? bodyBgPre : ((el === elBody && propagateBodyBg) ? null : parsedOwnBg);
          const curLayers = (layerBg || ownOpacity < 1) ? parentLayers.concat([{ bg: layerBg, opacity: ownOpacity }]) : parentLayers;

          const effFg = isSvgText
            ? (curSvgFill.isCurrentColor ? curColor : curSvgFill)
            : curColor;
          let checkedSelf = false;
          let selfMinRatio = 4.5;
          // NOTE (SCI-R47-011): <input type="file"> UA-chrome button label is out of scope because browsers ignore attrs.value.
          if (curVis === 'visible' && bgValid && (!el.ns || el.ns === 'html' || el.hasDirectText) && (el.tag !== 'input' || el.hasDirectText)) {
            const shouldCheck = isSvgText
              ? Boolean(el.hasDirectText)
              : ((el === elHtml
                ? (hasOwnColor || (hasOwnBg && !propagateBodyBg))
                : (hasOwnColor || curBgChanged || ownOpacity < 1 || (el === elBody && effOpacity < 1)))
                || (el !== elHtml && effOpacity < 1 && (hasOwnColor || curBgChanged)));
            if (shouldCheck && effFg.valid && effFg.parsed) {
              checkedSelf = true;
              const isLargeText = curFontPx !== null && (curFontPx >= 24 || (curWeight >= 700 && curFontPx >= (14 * 96 / 72)));
              const minRatio = isLargeText ? 3.0 : 4.5;
              selfMinRatio = minRatio;
              const visBg = compositeLayers(curLayers, null);
              const visFg = compositeLayers(curLayers, effFg.parsed);
              const ratio = contrastRatio(toHex(visBg), toHex(visFg));
              if (ratio !== null && ratio < minRatio) {
                findings.push({
                  rule: 'color-contrast',
                  message: `${ctxLabel}${elLabel} text ${toHex(visFg)} on ${toHex(visBg)} has contrast ${ratio.toFixed(2)}:1 (requires >= ${minRatio}:1)`
                });
              }
            }
          }
          const checkedFull = checkedSelf && selfMinRatio >= 4.5 && !isSvgText;
          const nextBgChanged = checkedFull ? false : (curBgChanged || hasOwnColor || hasOwnBg || hasOwnFill);

          const nextSvgTextCtx = inSvgTextCtx || (el.ns === 'svg' && el.tag === 'text');
          if (el.ns === 'svg' && el.tag === 'use' && el.attrs) {
            const ref = typeof el.attrs.href === 'string' ? trimAsciiWs(el.attrs.href)
              : (typeof el.attrs['xlink:href'] === 'string' ? trimAsciiWs(el.attrs['xlink:href']) : '');
            if (ref.startsWith('#') && ref.length > 1) {
              const targetId = ref.slice(1);
              const target = defsById.get(targetId);
              const used = activeUseIds || new Set();
              if (target && !used.has(targetId)) {
                if (used.size >= 8 || ++useExpansions > MAX_USE_EXPANSIONS || ++docUseExpansions > MAX_DOC_USE_EXPANSIONS) {
                  if (!useBudgetExceeded) {
                    useBudgetExceeded = true;
                    if (docUseExpansions > MAX_DOC_USE_EXPANSIONS) docBudgetExceeded = true;
                    findings.push({ rule: 'color-contrast', message: `${ctxLabel}SVG <use> expansion complexity exceeded audit budget.` });
                  }
                } else {
                  const nextUsed = new Set(used);
                  nextUsed.add(targetId);
                  walkNode(target, bgValid, curColor, nextBgChanged, effOpacity, curLayers, parsedOwnBg, ownOpacity, curSvgFill, curWeight, curFontPx, nextSvgTextCtx, false, nextUsed, curVis, curVisSource);
                }
              }
            }
          }
          for (const child of el.children) {
            walkNode(child, bgValid, curColor, nextBgChanged, effOpacity, curLayers, parsedOwnBg, ownOpacity, curSvgFill, curWeight, curFontPx, nextSvgTextCtx, false, activeUseIds, curVis, curVisSource);
          }
        };

        walkNode(elHtml, true, { parsed: [0, 0, 0, 1], raw: '#000000', explicit: false, valid: true }, false, 1, [], null, 1, { parsed: [0, 0, 0, 1], raw: '#000000', valid: true, isCurrentColor: false }, 400, 16, false, false, null, 'visible', '');
      };

      const runModeAudit = (modeBase, modeConds, modeLabel) => {
        const chainIdsOf = (grp) => {
          const ids = new Set();
          let cur = grp;
          while (cur) { ids.add(cur.id); cur = cur.parentId >= 0 ? modeConds[cur.parentId] : null; }
          return ids;
        };
        const isSelfConsistentChain = (ids) => {
          const arr = Array.from(ids);
          for (let i = 0; i < arr.length; i++) {
            if (modeConds[arr[i]].mediaCond.impossible) return false;
            for (let j = i + 1; j < arr.length; j++) {
              if (!condsCompatible(modeConds[arr[i]].mediaCond, modeConds[arr[j]].mediaCond)) return false;
            }
          }
          return true;
        };
        const chainCompatible = (idsA, idsB) => {
          for (const idA of idsA) {
            for (const idB of idsB) {
              if (!condsCompatible(modeConds[idA].mediaCond, modeConds[idB].mediaCond)) return false;
            }
          }
          return true;
        };

        auditRuleSet(modeBase, modeLabel);
        const activeGroups = modeConds.filter(g => g.rules.length > 0);
        const feasibleActive = activeGroups.filter(g => isSelfConsistentChain(chainIdsOf(g)));
        const auditedKeys = new Set();
        const MAX_AUDIT_SETS = 512;
        const runAuditIds = (idSet, label) => {
          if (cssComplexityFailed) return;
          const sorted = Array.from(idSet).sort((a, b) => a - b);
          const key = sorted.join(',');
          if (auditedKeys.has(key)) return;
          if (auditedKeys.size >= MAX_AUDIT_SETS) {
            flagComplexity('CSS @media combination complexity exceeded audit budget.');
            return;
          }
          auditedKeys.add(key);
          let merged = modeBase.slice();
          for (const id of sorted) merged = merged.concat(modeConds[id].rules);
          auditRuleSet(merged, modeLabel + label);
        };

        const fChains = feasibleActive.map(g => chainIdsOf(g));
        const CASE_SENS_PROP_SET = new Set([
          'animation', 'animation-name', 'animation-timeline', 'counter-increment', 'counter-reset', 'counter-set',
          'list-style', 'list-style-type', 'grid', 'grid-area', 'grid-row', 'grid-row-start', 'grid-row-end', 'grid-column',
          'grid-column-start', 'grid-column-end', 'grid-template', 'grid-template-rows', 'grid-template-columns',
          'container', 'container-name', 'scroll-timeline', 'scroll-timeline-name', 'view-timeline',
          'view-timeline-name', 'timeline-scope', 'view-transition-name', 'view-transition-class', 'view-transition-group',
          'anchor-name', 'position-anchor', 'position-try', 'position-try-fallbacks', 'font-palette', 'page'
        ]);
        const CSS_WIDE_KWS = new Set(['none', 'initial', 'inherit', 'unset', 'revert', 'revert-layer']);
        const ANIM_LOWER_KWS = new Set([
          'none', 'auto', 'normal', 'infinite', 'alternate', 'alternate-reverse', 'reverse', 'forwards', 'backwards',
          'both', 'running', 'paused', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end',
          'steps',
          'initial', 'inherit', 'unset', 'revert', 'revert-layer'
        ]);
        const STEP_LOWER_KWS = new Set(['start', 'end', 'jump-start', 'jump-end', 'jump-none', 'jump-both']);
        const POS_TRY_LOWER_KWS = new Set([
          'none', 'flip-block', 'flip-inline', 'flip-start', 'most-width', 'most-height', 'most-inline-size', 'most-block-size',
          'initial', 'inherit', 'unset', 'revert', 'revert-layer'
        ]);
        const CONTAINER_TYPE_KWS = new Set(['normal', 'size', 'inline-size', 'scroll-state']);
        const TIME_DIM_RE = /^\d*\.?\d+(?:e[+-]?\d+)?(?:ms|s)$/i;
        const rtrimAsciiWs = (s) => {
          let e = s.length;
          while (e > 0) {
            const c = s.charCodeAt(e - 1);
            if (c === 32 || c === 9 || c === 10 || c === 12 || c === 13) e--;
            else break;
          }
          return e === s.length ? s : s.slice(0, e);
        };
        const normHeaderCache = new Map();
        const normHeader = (h) => {
          const cached = normHeaderCache.get(h);
          if (cached !== undefined) return cached;
          if (!matchAsciiAt(h, 0, '@media') && !matchAsciiAt(h, 0, '@supports')) { normHeaderCache.set(h, h); return h; }
          const isPrevOk = (ch) => /[A-Za-z0-9_%\)]/.test(ch);
          const isNextOk = (ch) => /[A-Za-z0-9_+\-(.#"']/.test(ch);
          let raw = trimAsciiWs(h);
          if (matchAsciiAt(raw, 0, '@media(')) raw = '@media (' + raw.slice(7);
          else if (matchAsciiAt(raw, 0, '@supports(')) raw = '@supports (' + raw.slice(10);
          const parts = [];
          let lastCh = '';
          const pushStr = (s) => { if (!s) return; parts.push(s); lastCh = s[s.length - 1]; };
          const trimTrailingSpace = () => {
            while (parts.length > 0 && lastCh === ' ') {
              const tail = parts[parts.length - 1];
              if (tail.length === 1) parts.pop();
              else parts[parts.length - 1] = tail.slice(0, -1);
              lastCh = parts.length > 0 ? parts[parts.length - 1][parts[parts.length - 1].length - 1] : '';
            }
          };
          const maybeSpaceAfterClose = (idx) => {
            if (idx >= raw.length) return;
            const kwLen = matchAsciiAt(raw, idx, 'and') ? 3 : (matchAsciiAt(raw, idx, 'or') ? 2 : 0);
            if (kwLen > 0 && (idx + kwLen >= raw.length || !isCssIdentChar(raw.charCodeAt(idx + kwLen)))) {
              pushStr(' ');
            }
          };
          const normCaseSensValue = (propLow, valRaw) => {
            const isAnim = propLow === 'animation';
            const isPosTry = propLow === 'position-try' || propLow === 'position-try-fallbacks';
            const isContainer = propLow === 'container';
            const trimmedVal = trimAsciiWs(valRaw);
            if (!isAnim && !isPosTry) {
              const lowOnly = toAsciiLower(trimmedVal);
              if (CSS_WIDE_KWS.has(lowOnly)) return lowOnly;
            }
            const outToks = [];
            let k = 0, seenSlash = false;
            const fnStack = [];
            while (k < valRaw.length) {
              const c = valRaw[k];
              if (isAsciiWs(c.charCodeAt(0))) {
                while (k < valRaw.length && isAsciiWs(valRaw.charCodeAt(k))) k++;
                if (k < valRaw.length && outToks.length > 0) outToks.push(' ');
                continue;
              }
              if (c === '/') {
                seenSlash = true;
                if (isContainer) {
                  if (outToks.length > 0 && outToks[outToks.length - 1] === ' ') outToks.pop();
                  outToks.push('/');
                  k++;
                  while (k < valRaw.length && isAsciiWs(valRaw.charCodeAt(k))) k++;
                  continue;
                }
                outToks.push('/');
                k++;
                continue;
              }
              if (c === '(') {
                fnStack.push('paren');
                outToks.push('(');
                k++;
                continue;
              }
              if (c === ')') {
                if (fnStack.length > 0) fnStack.pop();
                outToks.push(')');
                k++;
                continue;
              }
              if (c === '"' || c === "'") {
                const q = c;
                const qs = k++;
                while (k < valRaw.length) {
                  if (valRaw[k] === '\\' && k + 1 < valRaw.length) { k += 2; continue; }
                  if (valRaw[k] === q) { k++; break; }
                  k++;
                }
                outToks.push(valRaw.slice(qs, k));
                continue;
              }
              if (isCssIdentChar(c.charCodeAt(0)) || c === '.') {
                const ts = k;
                let prevChar = '';
                while (k < valRaw.length && (isCssIdentChar(valRaw.charCodeAt(k)) || valRaw[k] === '.' || (valRaw[k] === '+' && (prevChar === 'e' || prevChar === 'E')))) {
                  prevChar = valRaw[k++];
                }
                const s = valRaw.slice(ts, k);
                const low = toAsciiLower(s);
                if (isAnim && k < valRaw.length && valRaw[k] === '(') {
                  const isStepsFn = low === 'steps';
                  fnStack.push(isStepsFn ? 'steps' : 'other');
                  outToks.push(isStepsFn ? 'steps' : s);
                  outToks.push('(');
                  k++;
                  continue;
                }
                const inStepsFn = fnStack.length > 0 && fnStack[fnStack.length - 1] === 'steps';
                if (isAnim && (ANIM_LOWER_KWS.has(low) || (inStepsFn && STEP_LOWER_KWS.has(low)) || TIME_DIM_RE.test(s))) outToks.push(low);
                else if (isPosTry && POS_TRY_LOWER_KWS.has(low)) outToks.push(low);
                else if (isContainer && (seenSlash ? CONTAINER_TYPE_KWS.has(low) : low === 'none')) outToks.push(low);
                else outToks.push(s);
                continue;
              }
              outToks.push(c);
              k++;
            }
            return trimAsciiWs(outToks.join(''));
          };
          const skipWsAndComments = (s, pos) => {
            let p = pos, n = s.length;
            while (p < n) {
              if (isAsciiWs(s.charCodeAt(p))) { p++; continue; }
              if (s.charCodeAt(p) === 47 && s.charCodeAt(p + 1) === 42) {
                const ce = s.indexOf('*/', p + 2);
                p = ce >= 0 ? ce + 2 : n;
                continue;
              }
              break;
            }
            return p;
          };
          let i = 0, quote = 0, selectorDepth = 0, bracketDepth = 0, selPrevEsc = false;
          const parenStack = [];
          while (i < raw.length) {
            const ch = raw[i];
            if (quote) {
              const qs = i;
              while (i < raw.length) {
                const qc = raw[i];
                if (qc === '\\' && i + 1 < raw.length) { i += 2; continue; }
                i++;
                if (qc.charCodeAt(0) === quote) { quote = 0; break; }
              }
              pushStr(raw.slice(qs, i));
              selPrevEsc = false;
              continue;
            }
            if (ch === '"' || ch === "'") { quote = ch.charCodeAt(0); pushStr(ch); selPrevEsc = false; i++; continue; }
            if (selectorDepth > 0) {
              if (ch === '/' && raw[i + 1] === '*') {
                let p = i;
                while (p + 1 < raw.length && raw.charCodeAt(p) === 47 && raw.charCodeAt(p + 1) === 42) {
                  const ce = raw.indexOf('*/', p + 2);
                  p = ce >= 0 ? ce + 2 : raw.length;
                }
                const prevCode = lastCh ? lastCh.charCodeAt(0) : 0;
                const nextCode = p < raw.length ? raw.charCodeAt(p) : 0;
                const prevIdent = selPrevEsc || isCssIdentChar(prevCode);
                const needsSp = (prevIdent && (isCssIdentChar(nextCode) || nextCode === 40 || nextCode === 92 || nextCode === 42))
                  || (prevCode >= 48 && prevCode <= 57 && nextCode === 46);
                if (needsSp && lastCh !== ' ' && lastCh !== '(' && raw[p] !== ')') { pushStr(' '); selPrevEsc = false; }
                i = p;
                continue;
              }
              if (isAsciiWs(ch.charCodeAt(0))) {
                i = skipWsAndComments(raw, i);
                if (i >= raw.length) break;
                if (parts.length > 0 && lastCh !== '(' && raw[i] !== ')') pushStr(' ');
                selPrevEsc = false;
                continue;
              }
              if (ch === '[') { bracketDepth++; pushStr('['); selPrevEsc = false; i++; continue; }
              if (ch === ']') { if (bracketDepth > 0) bracketDepth--; pushStr(']'); selPrevEsc = false; i++; continue; }
              if (bracketDepth === 0 && (ch === '+' || ch === '>' || ch === '~')) {
                trimTrailingSpace();
                if (parts.length > 0 && lastCh !== '(') pushStr(' ');
                pushStr(ch);
                i = skipWsAndComments(raw, i + 1);
                if (i < raw.length && raw[i] !== ')') pushStr(' ');
                selPrevEsc = false;
                continue;
              }
              if (ch === '(') { parenStack.push('paren'); pushStr('('); selPrevEsc = false; i++; continue; }
              if (ch === ')') {
                trimTrailingSpace();
                if (parenStack.length > 0 && parenStack.pop() === 'selector') selectorDepth--;
                pushStr(')');
                selPrevEsc = false;
                i++;
                maybeSpaceAfterClose(i);
                continue;
              }
              const ss = i;
              let endedEsc = false;
              while (i < raw.length) {
                const sc = raw.charCodeAt(i);
                if (sc === 92 && i + 1 < raw.length) { i += 2; endedEsc = true; continue; }
                if (sc === 34 || sc === 39 || sc === 40 || sc === 41 || sc === 91 || sc === 93 || (bracketDepth === 0 && (sc === 43 || sc === 62 || sc === 126)) || isAsciiWs(sc) || (sc === 47 && raw.charCodeAt(i + 1) === 42)) break;
                endedEsc = false;
                i++;
              }
              pushStr(raw.slice(ss, i));
              selPrevEsc = endedEsc;
              continue;
            }
            if (isAsciiWs(ch.charCodeAt(0)) || (ch === '/' && raw[i + 1] === '*')) {
              i = skipWsAndComments(raw, i);
              if (i >= raw.length) break;
              if (parts.length > 0 && lastCh !== '(' && raw[i] !== ')') pushStr(' ');
              continue;
            }
            if (matchAsciiAt(raw, i, 'selector(') && (i === 0 || !isCssIdentChar(raw.charCodeAt(i - 1)))) {
              pushStr('selector(');
              parenStack.push('selector');
              selectorDepth++;
              i += 9; continue;
            }
            if (ch === '(') {
              parenStack.push('paren');
              pushStr('('); i++; continue;
            }
            if (ch === ')') {
              trimTrailingSpace();
              if (parenStack.length > 0 && parenStack.pop() === 'selector') selectorDepth--;
              pushStr(')');
              i++;
              maybeSpaceAfterClose(i);
              continue;
            }
            // Custom property declaration (--name: value) — O(N) trimAsciiWs, preserve /*...*/ token boundary & \) escapes
            if (ch === '-' && raw[i + 1] === '-' && (i === 0 || !isCssIdentChar(raw.charCodeAt(i - 1)))) {
              let j = i + 2;
              while (j < raw.length && isCssIdentChar(raw.charCodeAt(j))) j++;
              pushStr(raw.slice(i, j));
              let k = skipWsAndComments(raw, j);
              if (k < raw.length && raw[k] === ':') {
                pushStr(':');
                i = k + 1;
                const cpParts = [];
                let depth = 0, vq = 0, segStart = i, sawContent = false, lastContentIdx = -1;
                const pushCpContent = (s) => {
                  if (!s) return;
                  cpParts.push(s);
                  if (trimAsciiWs(s).length > 0) { sawContent = true; lastContentIdx = cpParts.length - 1; }
                };
                while (i < raw.length) {
                  const vc = raw[i];
                  if (vq) {
                    sawContent = true;
                    if (vc === '\\' && i + 1 < raw.length) { i += 2; continue; }
                    if (vc.charCodeAt(0) === vq) vq = 0;
                    i++; continue;
                  }
                  if (vc === '/' && raw[i + 1] === '*') {
                    const cmtStart = i;
                    let p = i;
                    while (p + 1 < raw.length && raw.charCodeAt(p) === 47 && raw.charCodeAt(p + 1) === 42) {
                      const ce = raw.indexOf('*/', p + 2);
                      p = ce >= 0 ? ce + 2 : raw.length;
                    }
                    if (cmtStart > segStart) pushCpContent(raw.slice(segStart, cmtStart));
                    if (sawContent) cpParts.push(raw.slice(cmtStart, p));
                    i = p;
                    segStart = i;
                    continue;
                  }
                  if (vc === '\\' && i + 1 < raw.length) { sawContent = true; i += 2; continue; }
                  if (vc === '"' || vc === "'") { sawContent = true; vq = vc.charCodeAt(0); i++; continue; }
                  if (vc === '(') { sawContent = true; depth++; i++; continue; }
                  if (vc === ')') {
                    if (depth === 0) {
                      pushCpContent(raw.slice(segStart, i));
                      const val = (lastContentIdx >= 0 ? cpParts.slice(0, lastContentIdx + 1) : cpParts).join('');
                      const tVal = trimAsciiWs(val);
                      pushStr(tVal.length > 0 ? tVal : '');
                      if (parenStack.length > 0) parenStack.pop();
                      pushStr(')'); i++;
                      maybeSpaceAfterClose(i);
                      segStart = -1;
                      break;
                    }
                    depth--; i++; continue;
                  }
                  if (!isAsciiWs(vc.charCodeAt(0))) sawContent = true;
                  i++;
                }
                if (segStart >= 0 && segStart <= raw.length) {
                  pushCpContent(raw.slice(segStart, i));
                  const val = (lastContentIdx >= 0 ? cpParts.slice(0, lastContentIdx + 1) : cpParts).join('');
                  const tVal = trimAsciiWs(val);
                  pushStr(tVal.length > 0 ? tVal : '');
                }
              } else {
                i = j;
              }
              continue;
            }
            // Case-sensitive <custom-ident> property declarations via O(1) Set
            if ((i === 0 || !isCssIdentChar(raw.charCodeAt(i - 1))) && isCssIdentChar(ch.charCodeAt(0))) {
              let pe = i;
              while (pe < raw.length && isCssIdentChar(raw.charCodeAt(pe))) pe++;
              const identRaw = raw.slice(i, pe);
              const identLow = toAsciiLower(identRaw);
              if (CASE_SENS_PROP_SET.has(identLow)) {
                let j = skipWsAndComments(raw, pe);
                if (j < raw.length && raw[j] === ':') {
                  pushStr(identLow + ':');
                  i = skipWsAndComments(raw, j + 1);
                  const valParts = [];
                  let depth = 0, vq = 0, segStart = i;
                  while (i < raw.length) {
                    const vc = raw[i];
                    if (vq) {
                      if (vc === '\\' && i + 1 < raw.length) { i += 2; continue; }
                      if (vc.charCodeAt(0) === vq) vq = 0;
                      i++; continue;
                    }
                    if (vc === '/' && raw[i + 1] === '*') {
                      valParts.push(raw.slice(segStart, i), ' ');
                      const ce = raw.indexOf('*/', i + 2);
                      i = ce >= 0 ? ce + 2 : raw.length;
                      segStart = i;
                      continue;
                    }
                    if (vc === '\\' && i + 1 < raw.length) { i += 2; continue; }
                    if (vc === '"' || vc === "'") { vq = vc.charCodeAt(0); i++; continue; }
                    if (vc === '(') { depth++; i++; continue; }
                    if (vc === ')') {
                      if (depth === 0) break;
                      depth--; i++; continue;
                    }
                    i++;
                  }
                  if (i > segStart) valParts.push(raw.slice(segStart, i));
                  pushStr(normCaseSensValue(identLow, valParts.join('')));
                  if (i < raw.length && raw[i] === ')') {
                    if (parenStack.length > 0) parenStack.pop();
                    pushStr(')'); i++;
                    maybeSpaceAfterClose(i);
                  }
                  continue;
                }
              }
              pushStr(identLow);
              i = pe;
              continue;
            }
            const two = raw.slice(i, i + 2);
            const op = (two === '<=' || two === '>=') ? two : ((ch === ':' || ch === ',' || ch === '/' || ch === '<' || ch === '>' || ch === '=') ? ch : '');
            if (op) {
              const hadSpaceBefore = lastCh === ' ';
              if (hadSpaceBefore) trimTrailingSpace();
              const prevCh = lastCh;
              let j = skipWsAndComments(raw, i + op.length);
              const nextCh = j < raw.length ? raw[j] : '';
              if (isPrevOk(prevCh) && isNextOk(nextCh)) {
                pushStr(op);
                i = j;
                continue;
              }
              if (hadSpaceBefore) pushStr(' ');
              pushStr(op);
              i += op.length;
              continue;
            }
            const os = i++;
            while (i < raw.length) {
              const c = raw.charCodeAt(i);
              if (isAsciiWs(c) || isCssIdentChar(c) || c === 34 || c === 39 || c === 40 || c === 41 || c === 45 || c === 58 || c === 44 || c === 47 || c === 60 || c === 62 || c === 61) break;
              i++;
            }
            pushStr(toAsciiLower(raw.slice(os, i)));
          }
          const res = trimAsciiWs(parts.join(''));
          normHeaderCache.set(h, res);
          return res;
        };
        const normHeaderIdMap = new Map();
        let nextNhId = 1;
        const normHeaderIdOf = (h) => {
          const nh = normHeader(h);
          let id = normHeaderIdMap.get(nh);
          if (id === undefined) { id = nextNhId++; normHeaderIdMap.set(nh, id); }
          return id;
        };
        const predKeyOf = (g) => {
          const parts = [];
          let cur = g;
          while (cur) { parts.push(normHeaderIdOf(cur.rawHeader || cur.header)); cur = cur.parentId >= 0 ? modeConds[cur.parentId] : null; }
          parts.reverse();
          return parts.join(',');
        };
        const predBucketMap = new Map();
        for (let i = 0; i < feasibleActive.length; i++) {
          const pk = predKeyOf(feasibleActive[i]);
          let bucket = predBucketMap.get(pk);
          if (!bucket) { bucket = []; predBucketMap.set(pk, bucket); }
          bucket.push(i);
        }
        for (const bucket of predBucketMap.values()) {
          if (cssComplexityFailed) break;
          const mergedIds = new Set();
          const hdrs = [];
          for (const bi of bucket) {
            for (const id of fChains[bi]) mergedIds.add(id);
            hdrs.push(feasibleActive[bi].header);
          }
          runAuditIds(mergedIds, `[${hdrs.join(' + ')}] `);
        }

        const fn = feasibleActive.length;
        if (fn > 1 && !cssComplexityFailed) {
          const adj = Array.from({ length: fn }, () => new Set());
          for (let i = 0; i < fn; i++) {
            for (let j = i + 1; j < fn; j++) {
              if (chainCompatible(fChains[i], fChains[j])) { adj[i].add(j); adj[j].add(i); }
            }
          }
          const cliques = [];
          const MAX_CLIQUES = 128;
          const bronKerbosch = (R, P, X) => {
            if (cliques.length >= MAX_CLIQUES) return;
            if (P.size === 0 && X.size === 0) {
              cliques.push(Array.from(R));
              return;
            }
            const unionPX = P.size > 0 ? Array.from(P) : Array.from(X);
            const pivot = unionPX[0];
            const candidates = Array.from(P).filter(v => !adj[pivot].has(v));
            for (const v of candidates) {
              if (cliques.length >= MAX_CLIQUES) return;
              const nP = new Set(), nX = new Set();
              for (const u of P) if (adj[v].has(u)) nP.add(u);
              for (const u of X) if (adj[v].has(u)) nX.add(u);
              R.add(v);
              bronKerbosch(R, nP, nX);
              R.delete(v);
              P.delete(v);
              X.add(v);
            }
          };
          const initP = new Set();
          for (let i = 0; i < fn; i++) initP.add(i);
          bronKerbosch(new Set(), initP, new Set());
          if (cliques.length >= MAX_CLIQUES) {
            flagComplexity('CSS @media clique complexity exceeded audit budget.');
          }

          const elIdxMap = new Map();
          elList.forEach((el, idx) => elIdxMap.set(el, idx));
          const computeEff = (rules) => {
            const perEl = new Map();
            for (const r of rules) {
              if (!r.matches) continue;
              for (const m of r.matches) {
                const ei = elIdxMap.get(m.el);
                let st = perEl.get(ei);
                if (!st) { st = Object.create(null); perEl.set(ei, st); }
                for (const [k, d] of Object.entries(r.decls)) mergeProp(st, k, d, m.spec);
              }
            }
            return perEl;
          };
          const effs = feasibleActive.map(g => computeEff(g.rules));
          const effSlots = effs.map(perEl => {
            const slots = new Set();
            for (const [ei, st] of perEl.entries()) {
              for (const pk of Object.keys(st)) slots.add(`${ei}:${pk}`);
            }
            return slots;
          });
          const effOrders = effs.map(perEl => {
            const om = new Map();
            for (const [ei, st] of perEl.entries()) {
              for (const [pk, d] of Object.entries(st)) om.set(`${ei}:${pk}`, d.order);
            }
            return om;
          });
          const effSigs = effs.map(perEl => {
            const parts = [];
            const eKeys = Array.from(perEl.keys()).sort((a, b) => a - b);
            for (const ei of eKeys) {
              const st = perEl.get(ei);
              const pKeys = Object.keys(st).sort();
              for (const pk of pKeys) parts.push([ei, pk, st[pk].spec, Boolean(st[pk].important), Boolean(st[pk].fromShorthand), st[pk].value]);
            }
            return JSON.stringify(parts);
          });
          const slotRuleIndex = new Map();
          const addSlotRule = (sk, order, ownerId, ownerKey) => {
            let list = slotRuleIndex.get(sk);
            if (!list) { list = []; slotRuleIndex.set(sk, list); }
            list.push({ order, ownerId, ownerKey });
          };
          for (const r of modeBase) {
            if (!r.matches) continue;
            for (const m of r.matches) {
              const ei = elIdxMap.get(m.el);
              for (const [k, d] of Object.entries(r.decls)) addSlotRule(`${ei}:${k}`, d.order, -1, '__base__');
            }
          }
          for (let gIdx = 0; gIdx < feasibleActive.length; gIdx++) {
            const g = feasibleActive[gIdx];
            const ok = `${g.parentId}::${effSigs[gIdx]}`;
            for (const r of g.rules) {
              if (!r.matches) continue;
              for (const m of r.matches) {
                const ei = elIdxMap.get(m.el);
                for (const [k, d] of Object.entries(r.decls)) addSlotRule(`${ei}:${k}`, d.order, g.id, ok);
              }
            }
          }
          const htmlIdx = elIdxMap.get(elHtml);
          const bodyIdx = elIdxMap.get(elBody);
          const isStrictAnc = (eiA, eiB) => {
            let p = elList[eiB].parent;
            const anc = elList[eiA];
            while (p) { if (p === anc) return true; p = p.parent; }
            return false;
          };
          const touchesVar = (st) => {
            for (const k of Object.keys(st)) if (k.startsWith('--')) return true;
            return false;
          };
          const depColorRe = /var\(|inherit|currentcolor/i;
          const pairDirInteracts = (effA, effB) => {
            for (const [ei, stA] of effA.entries()) {
              const stB = effB.get(ei);
              if (stB) {
                if (touchesVar(stA) || touchesVar(stB) || stA.bg || stB.bg || stA.opacity || stB.opacity) return true;
                if (stA.color && stB.color && (stA.color.value !== stB.color.value || depColorRe.test(stA.color.value) || depColorRe.test(stB.color.value))) return true;
              }
              if (ei === bodyIdx && (stA.bg || touchesVar(stA)) && effB.has(htmlIdx)) return true;
              for (const [ej, stEj] of effB.entries()) {
                if (ei === ej || !isStrictAnc(ei, ej)) continue;
                if (touchesVar(stA) || stA.bg || stA.opacity) return true;
                if (stA.color && (stEj.bg || stEj.opacity || (stEj.color && depColorRe.test(stEj.color.value)))) return true;
              }
            }
            return false;
          };
          const groupsInteract = (idxA, idxB) => {
            if (fChains[idxA].has(feasibleActive[idxB].id) || fChains[idxB].has(feasibleActive[idxA].id)) return true;
            return pairDirInteracts(effs[idxA], effs[idxB]) || pairDirInteracts(effs[idxB], effs[idxA]);
          };

          for (const clq of cliques) {
            if (cssComplexityFailed) break;
            const sortedClq = clq.slice().sort((a, b) => feasibleActive[a].id - feasibleActive[b].id);
            const ancestorsInClq = new Set();
            const clqAllGroupIds = new Set();
            for (const idx of sortedClq) {
              const selfId = feasibleActive[idx].id;
              for (const cid of fChains[idx]) {
                clqAllGroupIds.add(cid);
                if (cid !== selfId) ancestorsInClq.add(cid);
              }
            }
            const lastSeenBySig = new Map();
            const uniq = [];
            for (let curPos = 0; curPos < sortedClq.length; curPos++) {
              const idx = sortedClq[curPos];
              const selfId = feasibleActive[idx].id;
              const key = `${feasibleActive[idx].parentId}::${effSigs[idx]}`;
              let redundant = false;
              if (!ancestorsInClq.has(selfId) && lastSeenBySig.has(key)) {
                const prevIdx = sortedClq[lastSeenBySig.get(key)];
                const mySlots = effSlots[idx];
                redundant = true;
                for (const sk of mySlots) {
                  const o1 = effOrders[prevIdx].get(sk);
                  const o2 = effOrders[idx].get(sk);
                  if (o1 === undefined || o2 === undefined) {
                    redundant = false;
                    break;
                  }
                  const lo = o1 < o2 ? o1 : o2;
                  const hi = o1 < o2 ? o2 : o1;
                  const entries = slotRuleIndex.get(sk);
                  if (entries) {
                    for (const e of entries) {
                      if (lo < e.order && e.order < hi && (e.ownerId === -1 || (clqAllGroupIds.has(e.ownerId) && e.ownerKey !== key))) {
                        redundant = false;
                        break;
                      }
                    }
                  }
                  if (!redundant) break;
                }
              }
              if (!redundant) {
                uniq.push(idx);
                lastSeenBySig.set(key, curPos);
              }
            }
            const un = uniq.length;
            const uAdj = Array.from({ length: un }, () => []);
            for (let a = 0; a < un; a++) {
              for (let b = a + 1; b < un; b++) {
                if (groupsInteract(uniq[a], uniq[b])) {
                  uAdj[a].push(b);
                  uAdj[b].push(a);
                }
              }
            }
            const visited = new Uint8Array(un);
            const alwaysOn = [];
            const comps = [];
            for (let a = 0; a < un; a++) {
              if (visited[a]) continue;
              const comp = [];
              const stack = [a];
              visited[a] = 1;
              while (stack.length > 0) {
                const cur = stack.pop();
                comp.push(uniq[cur]);
                for (const nb of uAdj[cur]) {
                  if (!visited[nb]) { visited[nb] = 1; stack.push(nb); }
                }
              }
              if (comp.length === 1) alwaysOn.push(comp[0]);
              else comps.push(comp);
            }
            const baseIds = new Set();
            for (const idx of alwaysOn) for (const id of fChains[idx]) baseIds.add(id);
            if (alwaysOn.length > 0) runAuditIds(baseIds, `[${alwaysOn.map(idx => feasibleActive[idx].header).join(' + ')}] `);
            for (const comp of comps) {
              if (cssComplexityFailed) break;
              const unitMap = new Map();
              const units = [];
              for (const gIdx of comp) {
                const g = feasibleActive[gIdx];
                const uk = (matchAsciiAt(g.header, 0, '@media') || matchAsciiAt(g.header, 0, '@supports'))
                  ? predKeyOf(g)
                  : `__unique_${gIdx}`;
                let bucket = unitMap.get(uk);
                if (!bucket) { bucket = []; unitMap.set(uk, bucket); units.push(bucket); }
                bucket.push(gIdx);
              }
              if (units.length > 9) {
                flagComplexity('CSS @media interacting subset complexity exceeded audit budget.');
                break;
              }
              const totalMasks = 1 << units.length;
              for (let mask = 1; mask < totalMasks && !cssComplexityFailed; mask++) {
                const u = new Set(baseIds);
                const hdrs = alwaysOn.map(idx => feasibleActive[idx].header);
                for (let b = 0; b < units.length; b++) {
                  if (mask & (1 << b)) {
                    for (const gIdx of units[b]) {
                      for (const id of fChains[gIdx]) u.add(id);
                      hdrs.push(feasibleActive[gIdx].header);
                    }
                  }
                }
                runAuditIds(u, `[${hdrs.join(' + ')}] `);
              }
            }
          }
        }
      };

        runModeAudit(baseRules, condGroups, modeLabel);
      };

      const docHasFootnote = (doc) => (doc.tags.get('p') || []).some(a => typeof a.class === 'string' && a.class.split(/[ \t\n\f\r]+/).includes('footnote'));
      const inlineElsSig = (doc) => JSON.stringify({
        html: doc.htmlNode,
        body: doc.bodyNode,
        overflow: Boolean(doc.inlineDomOverflow),
        foreignOverflow: Boolean(doc.foreignNestingOverflow),
        els: doc.inlineEls.map(e => [e.tag, e.ns || 'html', Boolean(e.hasDirectText), e.id, e.classes, e.canonAttrs, e.style, Boolean(e.isFirstChild), Boolean(e.isLastChild), e.ancestors.map(a => [a.tag, a.ns || 'html', Boolean(a.hasDirectText), a.id, a.classes, a.canonAttrs, a.style, Boolean(a.isFirstChild), Boolean(a.isLastChild)])])
      });
      const auditDocContrast = (docOn, docOff, prefix) => {
        if (docOn.foreignNestingOverflow || (docOff && docOff.foreignNestingOverflow)) {
          findings.push({ rule: 'color-contrast', message: `${prefix}Foreign SVG/MathML nesting depth exceeded audit budget.` });
        }
        const onClean = docOn.styles.map(getCleanCss);
        auditStylesheetList(onClean, docOn, prefix, docOn.styles);
        if (docOff) {
          const offClean = docOff.styles.map(getCleanCss);
          const offDiffers = offClean.length !== onClean.length
            || offClean.some((s, idx) => s !== onClean[idx])
            || docHasFootnote(docOn) !== docHasFootnote(docOff)
            || inlineElsSig(docOn) !== inlineElsSig(docOff);
          if (offDiffers) {
            auditStylesheetList(offClean, docOff, `${prefix}[noscript] `, docOff.styles);
          }
        }
        const auditedSrcdocs = new Set();
        for (const sd of docOn.srcdocDocs) {
          auditedSrcdocs.add(sd.rawSrcdoc);
          auditDocContrast(sd.docOn, sd.docOff, `${prefix}[srcdoc] `);
        }
        if (docOff) {
          for (const sd of docOff.srcdocDocs) {
            if (auditedSrcdocs.has(sd.rawSrcdoc)) continue;
            auditedSrcdocs.add(sd.rawSrcdoc);
            auditDocContrast(sd.docOn, sd.docOff, `${prefix}[noscript] [srcdoc] `);
          }
        }
      };
      auditDocContrast(parsedDoc, jsOffDoc, '');
    }

    const deduped = [];
    const seenFindings = new Set();
    for (const f of findings) {
      const coreMsg = /Landmark /.test(f.message) ? f.message.replace(/\[@media [^\]]*\]\s*/g, '') : f.message;
      const fk = `${f.rule}\0${coreMsg}`;
      if (seenFindings.has(fk)) continue;
      seenFindings.add(fk);
      deduped.push(f);
    }
    return {
      pass: deduped.length === 0,
      passed: deduped.length === 0,
      violations: deduped
    };
  }

  /**
   * Generates a fully responsive, standalone 3D product launch landing website.
   * Includes header, interactive hero 3D canvas, scrollytelling chapters,
   * technical specifications grid, strict CSP, WCAG 2.1 AA accessibility,
   * reduced-motion support, and zero external dependencies.
   */
  function exportLaunchSite(scene, options = {}) {
    options = (options && typeof options === 'object') ? safeClone(options) : {};
    const s = validateExportScene(scene);
    options = {
      ...options,
      title: typeof options.title === 'string' ? cleanTextOpt(options.title, 160) : '',
      subtitle: typeof options.subtitle === 'string' ? cleanTextOpt(options.subtitle, 400) : '',
      canvasLabel: typeof options.canvasLabel === 'string' ? cleanTextOpt(options.canvasLabel, 160) : '',
      footnote: typeof options.footnote === 'string' ? cleanTextOpt(options.footnote, 200) : ''
    };
    const title = escapeHTML(cleanTextOpt(options.title, 160) || cleanTextOpt(s.name, 160) || 'Zephyr Dimension · 3D Showcase');
    const subtitle = escapeHTML(cleanTextOpt(options.subtitle || s.description || 'Interactive offline 3D scene exported with strict CSP and zero external dependencies.', 400));
    const canvasLabel = escapeHTML(cleanTextOpt(options.canvasLabel || 'Interactive 3D product view', 160));
    const footnoteText = escapeHTML(
      cleanTextOpt(options.footnote || '100% Offline 3D Showcase · Zero Cloud Required', 200)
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
              ? cleanTextOpt((ch.id.charAt(0).toUpperCase() + ch.id.slice(1)).replace(/[-_]+/g, ' '), 40)
              : '';
            const cleanLbl = typeof ch.label === 'string' ? cleanTextOpt(ch.label, 40) : '';
            const cleanTitle = typeof ch.title === 'string' ? cleanTextOpt(ch.title, 40) : '';
            const rawLabel = cleanLbl || idFallback || cleanTitle || `Stage ${num}`;
            return `    <button class="stage-btn" type="button" data-stage-idx="${idx}"><span class="stage-num">${escapeHTML(num + ' ')}</span>${escapeHTML(rawLabel)}</button>`;
          }),
          '  </div>'
        ].join('\n')
      : '';

    const rawSpecs = Array.isArray(options.specs)
      ? options.specs
      : (Array.isArray(s.specs) ? s.specs : null);
    const hasOwn = Object.prototype.hasOwnProperty;
    const filteredSpecs = rawSpecs
      ? rawSpecs
          .filter(item => item && typeof item === 'object' && !Array.isArray(item) && hasOwn.call(item, 'label') && hasOwn.call(item, 'value') && typeof item.label === 'string' && typeof item.value === 'string')
          .map(item => ({
            label: cleanTextOpt(item.label, 80),
            value: cleanTextOpt(item.value, 160)
          }))
          .filter(item => item.label.length > 0 && item.value.length > 0)
          .slice(0, 24)
      : [];
    const derivedSpecs = filteredSpecs.length > 0
      ? filteredSpecs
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
      `          <div class="label" dir="auto">${escapeHTML(spec.label)}</div>`,
      `          <div class="val" dir="auto">${escapeHTML(spec.value)}</div>`,
      '        </div>'
    ].join('\n')).join('\n');

    const sceneDataJSON = safeScriptJSON(exportSceneObj);
    const mainHeight = isScroll ? '280vh' : '100vh';

    const scriptBody = [
      `'use strict';`,
      curveEngine,
      storyEngine,
      factoryEngine,
      `const s = ${sceneDataJSON};`,
      `const c = document.querySelector('canvas');`,
      `const mainEl = document.getElementById('main') || document.querySelector('main');`,
      `const rmMq = (typeof matchMedia === 'function') ? matchMedia('(prefers-reduced-motion: reduce)') : null;`,
      `const isReduced = () => Boolean(rmMq ? rmMq.matches : (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));`,
      `const MOBILE_LAYOUT_MQ = '(max-width: 559px), (orientation: portrait), (max-width: 768px) and (min-height: 701px)';`,
      `const isMobileLayout = () => Boolean(typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(MOBILE_LAYOUT_MQ).matches);`,
      `function getScrollY() { return (typeof window !== 'undefined' && typeof window.scrollY === 'number' && Number.isFinite(window.scrollY)) ? window.scrollY : 0; }`,
      `function getInnerH() { const h = (typeof window !== 'undefined') ? window.innerHeight : undefined; return (typeof h === 'number' && Number.isFinite(h) && h > 0) ? h : 720; }`,
      `function syncLayoutVars() {`,
      `  const hdr = document.querySelector('header.site-header');`,
      `  const hero = document.querySelector('.hero-banner');`,
      `  const hdrH = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 60;`,
      `  const ih = getInnerH();`,
      `  const gap = ih <= 620 ? 6 : 12;`,
      `  const heroRect = hero ? hero.getBoundingClientRect() : null;`,
      `  const heroHidden = !heroRect || (heroRect.width <= 1 && heroRect.height <= 1);`,
      `  const heroClear = (hero && !heroHidden) ? Math.ceil(hero.offsetTop + hero.offsetHeight + gap) : 0;`,
      `  const nav = document.querySelector('.stage-nav');`,
      `  const navClear = nav && nav.getBoundingClientRect().height > 0 ? Math.ceil(ih - nav.getBoundingClientRect().top + 12) : 96;`,
      `  document.documentElement.style.setProperty('--header-h', hdrH + 'px');`,
      `  document.documentElement.style.setProperty('--hero-clear', heroClear + 'px');`,
      `  document.documentElement.style.setProperty('--nav-clear', navClear + 'px');`,
      `}`,
      `function getScrollMetrics() {`,
      `  const ih = getInnerH();`,
      `  if (!mainEl) {`,
      `    const sh = (typeof document !== 'undefined' && document.documentElement && typeof document.documentElement.scrollHeight === 'number' && Number.isFinite(document.documentElement.scrollHeight)) ? document.documentElement.scrollHeight : ih;`,
      `    return { start: 0, max: Math.max(1, sh - ih) };`,
      `  }`,
      `  const rect = mainEl.getBoundingClientRect();`,
      `  const offH = mainEl.offsetHeight; // single read; replaces raw mainEl.offsetHeight - window.innerHeight`,
      `  const rawMainSpan = (typeof offH === 'number' && Number.isFinite(offH)) ? (offH - ih) : 1;`,
      `  const maxH = Math.max(1, Number.isFinite(rawMainSpan) ? rawMainSpan : 1);`,
      `  return { start: getScrollY() + rect.top, max: maxH };`,
      `}`,
      `function getScrollProgress() {`,
      `  const m = getScrollMetrics();`,
      `  const y = getScrollY();`,
      `  const lin = Math.max(0, Math.min(1, (y - m.start) / m.max));`,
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
      `    const rawTop = y + secs[k].getBoundingClientRect().top - hdrH;`,
      `    stops[k] = Math.max(stops[k - 1], Math.min(maxAbs, rawTop));`,
      `  }`,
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
      `function computeStageTargetTop(idx) {`,
      `  const ch = s.story && s.story.chapters ? s.story.chapters[idx] : null;`,
      `  if (!ch) return 0;`,
      `  const sections = document.querySelectorAll('.story-chapter-section');`,
      `  const m = getScrollMetrics();`,
      `  const hdr = document.querySelector('header.site-header');`,
      `  const hdrH = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 60;`,
      `  const rawTop = sections[idx] ? (getScrollY() + sections[idx].getBoundingClientRect().top - hdrH) : (m.start + ch.progress * m.max);`,
      `  return idx === 0 ? 0 : Math.max(m.start, Math.min(m.start + m.max, rawTop));`,
      `}`,
      `let player = null;`,
      `try {`,
      `  const draw = C.renderer(c);`,
      `  let start = performance.now();`,
      `  let running = true;`,
      `  let animId = null;`,
      `  let currentStage = 0;`,
      `  let lastProgress = 0;`,
      `  let pendingJumpIdx = -1, pendingJumpTarget = 0, pendingJumpUntil = 0, pendingJumpTimer = null;`,
      `  function clearPendingJumpTimer() {`,
      `    if (pendingJumpTimer !== null && typeof clearTimeout === 'function') { clearTimeout(pendingJumpTimer); }`,
      `    pendingJumpTimer = null;`,
      `  }`,
      `  function armPendingJumpTimer() {`,
      `    clearPendingJumpTimer();`,
      `    if (typeof setTimeout === 'function') {`,
      `      pendingJumpTimer = setTimeout(() => {`,
      `        pendingJumpTimer = null;`,
      `        if (pendingJumpIdx >= 0) { pendingJumpIdx = -1; onScroll(); }`,
      `      }, 1850);`,
      `    }`,
      `  }`,
      `  function cancelPendingJump(haltSmooth) {`,
      `    if (pendingJumpIdx < 0) return;`,
      `    pendingJumpIdx = -1;`,
      `    clearPendingJumpTimer();`,
      `    if (haltSmooth && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {`,
      `      window.scrollTo({ top: getScrollY(), behavior: 'auto' });`,
      `    }`,
      `    onScroll();`,
      `  }`,
      `  function onDirectCancelJump() { cancelPendingJump(true); }`,
      `  function onHashChangeCancelJump() { cancelPendingJump(false); }`,
      `  function onAnchorClickCancelJump(e) {`,
      `    if (!e || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;`,
      `    if (e.target && typeof e.target.closest === 'function' && e.target.closest('a[href^="#"]')) cancelPendingJump(false);`,
      `  }`,
      `  function onKeydownCancelJump(e) {`,
      `    const k = e && e.key;`,
      `    if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'PageUp' || k === 'PageDown' || k === 'Home' || k === 'End' || k === ' ' || k === 'Spacebar') cancelPendingJump(true);`,
      `  }`,
      `  function syncStageNavVisibility() {`,
      `    const navEl = document.querySelector('.stage-nav');`,
      `    const specsEl = document.getElementById('specs');`,
      `    if (!navEl || !specsEl || typeof specsEl.getBoundingClientRect !== 'function') return;`,
      `    const navRect = navEl.getBoundingClientRect();`,
      `    const hideLine = navRect.height > 0 ? navRect.bottom + 1 : getInnerH() - 8;`,
      `    const hide = specsEl.getBoundingClientRect().top <= hideLine;`,
      `    if (hide && document.activeElement && navEl.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {`,
      `      document.activeElement.blur();`,
      `    }`,
      `    navEl.classList.toggle('stage-nav-hidden', hide);`,
      `    navEl.inert = hide;`,
      `    const focusIdx = (() => { const ae = document.activeElement; return (ae && navEl.contains(ae) && ae.hasAttribute('data-stage-idx')) ? Number(ae.getAttribute('data-stage-idx')) : currentStage; })();`,
      `    navEl.querySelectorAll('.stage-btn').forEach(b => { b.tabIndex = hide ? -1 : (Number(b.getAttribute('data-stage-idx')) === focusIdx ? 0 : -1); });`,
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
      `      if (getScrollY() <= 2) return 0;`,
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
      `    const navEl = document.querySelector('.stage-nav');`,
      `    const navHidden = Boolean(navEl && navEl.inert);`,
      `    const ae = document.activeElement;`,
      `    const rovingIdx = (!navHidden && ae && navEl && navEl.contains(ae) && ae.hasAttribute('data-stage-idx')) ? Number(ae.getAttribute('data-stage-idx')) : activeIdx;`,
      `    let actBtn = null;`,
      `    btns.forEach(btn => {`,
      `      const bIdx = Number(btn.getAttribute('data-stage-idx'));`,
      `      const isAct = bIdx === activeIdx;`,
      `      btn.classList.toggle('active', isAct);`,
      `      btn.tabIndex = navHidden ? -1 : (bIdx === rovingIdx ? 0 : -1);`,
      `      if (isAct) { btn.setAttribute('aria-current', 'step'); actBtn = btn; }`,
      `      else btn.removeAttribute('aria-current');`,
      `    });`,
      `    if (navEl && actBtn && navEl.scrollWidth > navEl.clientWidth + 1 && (!navEl.contains(document.activeElement) || document.activeElement === actBtn)) {`,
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
      `      draw(s, t, { reducedMotion: reduced, activeChapterIndex: activeIdx, useMobileCamera: isMobileLayout() });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `      }`,
      `      syncStageButtons(activeIdx);`,
      `      syncStageNavVisibility();`,
      `    } else {`,
      `      draw(s, t, { reducedMotion: reduced, useMobileCamera: isMobileLayout() });`,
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
      `        if (Math.abs(getScrollY() - pendingJumpTarget) <= 4 || performance.now() > pendingJumpUntil) {`,
      `          pendingJumpIdx = -1;`,
      `          clearPendingJumpTimer();`,
      `          activeIdx = resolveActiveStage(t);`,
      `        } else {`,
      `          activeIdx = pendingJumpIdx;`,
      `          if (s.story && s.story.chapters && s.story.chapters[activeIdx]) t = s.story.chapters[activeIdx].progress;`,
      `        }`,
      `      } else {`,
      `        activeIdx = resolveActiveStage(t);`,
      `      }`,
      `      lastProgress = t;`,
      `      draw(s, t, { reducedMotion: reduced, activeChapterIndex: activeIdx, useMobileCamera: isMobileLayout() });`,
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
      `    let t = s.mode === 'scroll' ? getScrollProgress() : (reduced ? 0 : lastProgress);`,
      `    if (s.mode === 'scroll') {`,
      `      let activeIdx;`,
      `      if (pendingJumpIdx >= 0 && performance.now() <= pendingJumpUntil) {`,
      `        const nextTarget = computeStageTargetTop(pendingJumpIdx);`,
      `        if (Math.abs(nextTarget - pendingJumpTarget) > 4) {`,
      `          pendingJumpTarget = nextTarget;`,
      `          pendingJumpUntil = performance.now() + 1800;`,
      `          armPendingJumpTimer();`,
      `          window.scrollTo({ top: nextTarget, behavior: reduced ? 'auto' : 'smooth' });`,
      `        }`,
      `        if (Math.abs(getScrollY() - pendingJumpTarget) <= 4) {`,
      `          pendingJumpIdx = -1;`,
      `          clearPendingJumpTimer();`,
      `          activeIdx = resolveActiveStage(t);`,
      `        } else {`,
      `          activeIdx = pendingJumpIdx;`,
      `          if (s.story && s.story.chapters && s.story.chapters[activeIdx]) t = s.story.chapters[activeIdx].progress;`,
      `        }`,
      `      } else {`,
      `        pendingJumpIdx = -1;`,
      `        clearPendingJumpTimer();`,
      `        activeIdx = resolveActiveStage(t);`,
      `      }`,
      `      lastProgress = t;`,
      `      draw(s, t, { reducedMotion: reduced, activeChapterIndex: activeIdx, useMobileCamera: isMobileLayout() });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, t, { reducedMotion: reduced, activeChapterIndex: activeIdx });`,
      `      }`,
      `      syncStageButtons(activeIdx);`,
      `      syncStageNavVisibility();`,
      `    } else {`,
      `      draw(s, t, { reducedMotion: reduced, useMobileCamera: isMobileLayout() });`,
      `    }`,
      `  }`,
      `  function onReducedChange() {`,
      `    const reduced = isReduced();`,
      `    if (s.mode !== 'scroll') {`,
      `      if (reduced) {`,
      `        if (animId) { cancelAnimationFrame(animId); animId = null; }`,
      `        lastProgress = 0;`,
      `        draw(s, 0, { reducedMotion: true, useMobileCamera: isMobileLayout() });`,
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
  `  let destroyed = false;`,
      `  function jumpToStage(idx) {`,
      `    if (destroyed) return;`,
      `    if (!s.story || !Array.isArray(s.story.chapters) || !Number.isInteger(idx) || idx < 0 || idx >= s.story.chapters.length) return;`,
      `    const reduced = isReduced();`,
      `    const ch = s.story.chapters[idx];`,
      `    currentStage = idx;`,
      `    if (s.mode === 'scroll') {`,
      `      const targetTop = idx === 0 ? 0 : computeStageTargetTop(idx);`,
      `      if (!reduced && Math.abs(getScrollY() - targetTop) > 4) {`,
      `        pendingJumpIdx = idx; pendingJumpTarget = targetTop; pendingJumpUntil = performance.now() + 1800;`,
      `        armPendingJumpTimer();`,
      `      } else {`,
      `        pendingJumpIdx = -1;`,
      `        clearPendingJumpTimer();`,
      `      }`,
      `      window.scrollTo({ top: targetTop, behavior: reduced ? 'auto' : 'smooth' });`,
      `      draw(s, ch.progress, { reducedMotion: reduced, activeChapterIndex: idx, useMobileCamera: isMobileLayout() });`,
      `      if (typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(document.querySelector('.story-overlay'), s.story, ch.progress, { reducedMotion: reduced, activeChapterIndex: idx });`,
      `      }`,
      `      syncStageButtons(idx);`,
      `      syncStageNavVisibility();`,
      `    } else {`,
      `      running = false;`,
      `      if (animId) { cancelAnimationFrame(animId); animId = null; }`,
      `      lastProgress = ch.progress;`,
      `      draw(s, ch.progress, { reducedMotion: reduced, activeChapterIndex: idx, useMobileCamera: isMobileLayout() });`,
      `      const overlayEl = document.querySelector('.story-overlay');`,
      `      if (overlayEl && typeof DimensionStory !== 'undefined' && s.story) {`,
      `        DimensionStory.syncStoryDOM(overlayEl, s.story, ch.progress, { reducedMotion: reduced, activeChapterIndex: idx });`,
      `      }`,
      `      syncStageButtons(idx);`,
      `    }`,
      `  }`,
      `  window.jumpToStage = jumpToStage;`,
      `  const stageBtnHandlers = [];`,
      `  document.querySelectorAll('[data-stage-idx]').forEach(btn => {`,
      `    const fn = (e) => {`,
      `      const idx = Number(e.currentTarget.getAttribute('data-stage-idx'));`,
      `      jumpToStage(idx);`,
      `    };`,
      `    btn.addEventListener('click', fn);`,
      `    stageBtnHandlers.push({ btn, fn });`,
      `  });`,
      `  const stageNavEl = document.querySelector('.stage-nav');`,
      `  function onStageNavKeydown(e) {`,
      `    const btns = Array.from(document.querySelectorAll('.stage-nav [data-stage-idx]'));`,
      `    if (!btns.length) return;`,
      `    const cur = btns.indexOf(document.activeElement);`,
      `    if (cur < 0) return;`,
      `    let next = -1;`,
      `    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (cur + 1) % btns.length;`,
      `    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (cur - 1 + btns.length) % btns.length;`,
      `    else if (e.key === 'Home') next = 0;`,
      `    else if (e.key === 'End') next = btns.length - 1;`,
      `    if (next >= 0) {`,
      `      e.preventDefault();`,
      `      btns.forEach((b, bi) => { b.tabIndex = bi === next ? 0 : -1; });`,
      `      btns[next].focus();`,
      `    }`,
      `  }`,
      `  if (stageNavEl) stageNavEl.addEventListener('keydown', onStageNavKeydown);`,
      `  if (s.mode === 'scroll') {`,
      `    window.addEventListener('scroll', onScroll, { passive: true });`,
      `    window.addEventListener('wheel', onDirectCancelJump, { passive: true });`,
      `    window.addEventListener('touchstart', onDirectCancelJump, { passive: true });`,
      `    window.addEventListener('pointerdown', onDirectCancelJump, { passive: true });`,
      `    window.addEventListener('keydown', onKeydownCancelJump, { passive: true });`,
      `    window.addEventListener('hashchange', onHashChangeCancelJump, { passive: true });`,
      `    document.addEventListener('click', onAnchorClickCancelJump, true);`,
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
      `    stop: () => { running = false; pendingJumpIdx = -1; clearPendingJumpTimer(); if (animId) { cancelAnimationFrame(animId); animId = null; } },`,
      `    destroy: () => {`,
      `      destroyed = true;`,
      `      running = false;`,
      `      pendingJumpIdx = -1;`,
      `      clearPendingJumpTimer();`,
      `      if (animId) { cancelAnimationFrame(animId); animId = null; }`,
      `      for (const { btn, fn } of stageBtnHandlers) btn.removeEventListener('click', fn);`,
      `      stageBtnHandlers.length = 0;`,
      `      if (stageNavEl) stageNavEl.removeEventListener('keydown', onStageNavKeydown);`,
      `      if (window.jumpToStage === jumpToStage) delete window.jumpToStage;`,
      `      window.removeEventListener('scroll', onScroll);`,
      `      window.removeEventListener('wheel', onDirectCancelJump);`,
      `      window.removeEventListener('touchstart', onDirectCancelJump);`,
      `      window.removeEventListener('pointerdown', onDirectCancelJump);`,
      `      window.removeEventListener('keydown', onKeydownCancelJump);`,
      `      window.removeEventListener('hashchange', onHashChangeCancelJump);`,
      `      document.removeEventListener('click', onAnchorClickCancelJump, true);`,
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
      '    .skip-link { position: absolute; top: -50px; left: 16px; background: var(--accent); color: #10101d; padding: 8px 14px; font-size: 14px; line-height: 1.2; font-weight: 700; border-radius: 6px; z-index: 1000; text-decoration: none; }',
      '    .skip-link:focus { top: 10px; outline: 3px solid #f2eefc; outline-offset: 2px; }',
      '    main#main { scroll-margin-top: var(--header-h, 60px); }',
      '    main#main:focus { outline: none; }',
      '    header.site-header { position: sticky; top: 0; z-index: 50; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 14px 24px; background: rgba(10, 11, 20, 0.85); color: #f2eefc; backdrop-filter: blur(12px); border-bottom: 1px solid var(--border); box-sizing: border-box; max-width: 100%; }',
      '    header .brand { font-size: 14px; font-weight: 800; letter-spacing: 0.1em; color: var(--accent); display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; max-width: 100%; }',
      '    header .badge { font-size: 12px; padding: 3px 8px; background: rgba(94, 234, 212, 0.15); border: 1px solid var(--border); border-radius: 999px; text-transform: uppercase; color: var(--accent); max-width: min(100%, 200px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-sizing: border-box; }',
      '    @media (min-width: 1024px) { header .badge { max-width: min(100%, 480px); } }',
      '    @media (max-width: 640px) { header .brand { flex-wrap: nowrap; } header .badge { flex: 1 1 auto; min-width: 0; max-width: min(100%, 160px); } }',
      '    header nav { display: flex; flex-wrap: wrap; gap: 16px; min-width: 0; }',
      '    header nav a { color: #bcb3cd; text-decoration: none; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; min-height: 24px; padding: 4px 6px; }',
      '    header nav a:hover { color: var(--accent); }',
      '    header nav a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }',
      `    main { height: ${mainHeight}; position: relative; }`,
      '    canvas { position: sticky; top: 60px; width: 100%; height: calc(100vh - 60px); display: block; outline: none; }',
      '    canvas:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }',
      '    .webgl-fallback { position: absolute; inset: 120px 32px auto 32px; z-index: 25; max-width: 560px; padding: 16px 20px; border-radius: 8px; background: rgba(16, 16, 29, 0.92); border: 1px solid var(--border); color: var(--text); font-size: 14px; }',
      '    .hero-banner { position: absolute; top: 16px; left: 32px; right: 32px; z-index: 20; max-width: 680px; max-height: none; overflow: hidden; pointer-events: auto; background: rgba(16, 16, 29, 0.90); color: var(--text); border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px; backdrop-filter: blur(8px); box-sizing: border-box; overflow-wrap: anywhere; word-break: break-word; }',
      '    .hero-banner h1 { margin: 0 0 6px 0; font-size: clamp(22px, 2.4vw, 30px); font-weight: 900; line-height: 1.18; letter-spacing: -0.02em; color: #ffffff; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }',
      '    .hero-banner p { margin: 0; font-size: 14px; color: #d1c7e8; line-height: 1.38; }',
      '    .stage-nav { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 30; display: flex; gap: 8px; background: var(--card-bg); color: var(--text); padding: 6px 10px; border-radius: 999px; border: 1px solid var(--border); box-shadow: 0 8px 32px rgba(0,0,0,0.6); backdrop-filter: blur(8px); width: max-content; max-width: calc(100vw - 24px); overflow-x: auto; justify-content: flex-start; box-sizing: border-box; transition: opacity .2s ease, visibility .2s ease; }',
      '    .stage-nav.stage-nav-hidden { opacity: 0; visibility: hidden; pointer-events: none; }',
      '    .stage-btn { flex: 0 0 auto; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.35em; min-height: 24px; background: transparent; border: 1px solid transparent; color: #bcb3cd; font-size: 12px; font-weight: 700; padding: 6px 14px; border-radius: 999px; cursor: pointer; transition: color .2s, background-color .2s, border-color .2s; }',
      '    .stage-btn:hover { color: #ffffff; background: rgba(255,255,255,0.08); }',
      '    .stage-btn.active, .stage-btn[aria-current="step"] { color: #ffffff; background: rgba(94, 234, 212, 0.16); border-color: var(--accent); }',
      '    .stage-btn:focus-visible { outline: 2px solid var(--accent); }',
      '    .specs-section { position: relative; z-index: 20; background: rgba(10, 11, 20, 0.95); padding: 64px 32px; border-top: 1px solid var(--border); margin-top: 0; color: #f2eefc; scroll-margin-top: var(--header-h, 60px); }',
      '    .specs-container { max-width: 1000px; margin: 0 auto; }',
      '    .specs-section h2 { font-size: 24px; font-weight: 800; color: #ffffff; margin-top: 0; margin-bottom: 12px; letter-spacing: -0.01em; }',
      '    .specs-lead { margin: 0 0 24px 0; font-size: 14px; line-height: 1.5; color: #d1c7e8; overflow-wrap: anywhere; }',
      '    .specs-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: 18px; }',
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
      '    .story-card { max-height: max(0px, calc(100vh - var(--header-h, 60px) - var(--nav-clear, 44px) - 8px)); overflow-y: auto; }',
      '    .story-chapter-section:first-child .story-card { max-height: max(0px, min(calc(100vh - var(--header-h, 60px) - var(--hero-clear, 160px) - var(--nav-clear, 44px)), calc(100vh - var(--header-h, 60px) - var(--nav-clear, 44px) - 8px))); overflow-y: auto; }',
      '    .story-card h2 { line-height: 1.2; overflow-wrap: break-word; word-break: normal; }',
      '    .story-card p { line-height: 1.3; }',
      '    .hero-banner p { margin: 0; font-size: 14px; color: #d1c7e8; line-height: 1.38; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }',
      '    .hero-banner { max-height: none; overflow: hidden; }',
      '    @media (min-width: 769px) and (orientation: landscape) { .story-card { max-width: 440px; } }',
      '    @media (min-width: 769px) and (max-width: 1080px) and (orientation: landscape) { .story-card { max-width: 440px; padding: 0.72rem 0.85rem; } .story-card h2 { font-size: 1.05rem; line-height: 1.2; } .story-card p { font-size: 0.82rem; line-height: 1.32; } }',
      '    @media (min-width: 769px) and (orientation: landscape) and (max-height: 700px) { .hero-banner { top: 10px; padding: 10px 14px; } .hero-banner h1 { font-size: 20px; line-height: 1.18; margin-bottom: 3px; } .hero-banner p { font-size: 13px; line-height: 1.28; -webkit-line-clamp: 2; } .story-chapter-section { padding: 16px 20px 80px; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 130px); padding-bottom: 80px; } .story-card { padding: 0.75rem 0.9rem; } .story-card h2 { font-size: 1.05rem; line-height: 1.2; margin-bottom: 4px; } .story-card p { font-size: 0.82rem; line-height: 1.3; } .stage-nav { bottom: 14px; padding: 4px 8px; } }',
      '    @media (min-width: 769px) and (max-width: 860px) and (orientation: landscape) { .story-chapter-section { padding-left: 12px; padding-right: 12px; } .story-card { max-width: 440px; padding: 0.6rem 0.68rem; } .story-card h2 { font-size: 0.96rem; line-height: 1.2; } .story-card p { font-size: 0.78rem; line-height: 1.26; } }',
      '    @media (min-width: 560px) and (max-width: 768px) and (orientation: landscape) and (max-height: 700px) { header.site-header { padding: 4px 10px; gap: 2px 6px; } header .brand { font-size: 12px; } header .badge { display: none; } header nav a { font-size: 12px; padding: 2px 4px; } .hero-banner { top: 4px; left: 12px; right: 12px; padding: 4px 8px; } .hero-banner h1 { font-size: 15px; line-height: 1.18; margin-bottom: 1px; -webkit-line-clamp: 1; } .hero-banner p { font-size: 12px; line-height: 1.24; -webkit-line-clamp: 1; } .story-chapter-section { padding: 6px 6px 40px; align-items: center; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 82px); padding-bottom: 40px; align-items: flex-start; } .story-card { max-width: 440px; padding: 0.3rem 0.5rem; } .story-badge { font-size: 12px; margin-bottom: 1px; } .story-card h2 { font-size: 0.86rem; line-height: 1.18; margin-bottom: 2px; } .story-card p { font-size: 0.75rem; line-height: 1.24; } .stage-nav { bottom: 4px; padding: 2px 6px; } .stage-btn { padding: 3px 9px; font-size: 12px; } }',
      '    @media (min-width: 560px) and (orientation: landscape) and (max-height: 450px) { .hero-banner p { -webkit-line-clamp: 1; } .story-chapter-section { padding: 4px 6px 34px; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 64px); padding-bottom: 34px; } .story-card { max-width: 440px; padding: 0.2rem 0.45rem; } .story-badge { font-size: 12px; margin-bottom: 0; } .story-card h2 { font-size: 0.84rem; margin-bottom: 0; } .story-card p { font-size: 0.75rem; line-height: 1.24; } }',
      '    @media (max-height: 620px) { header .badge { display: none; } header.site-header { padding: 2px 6px; gap: 2px 6px; } }',
      '    @media (max-width: 559px), (orientation: portrait), (max-width: 768px) and (min-height: 701px) { header.site-header { padding: 10px 14px; gap: 6px 10px; } header .brand { font-size: 12px; gap: 6px; } header .badge { font-size: 12px; padding: 2px 6px; } header nav { gap: 8px; } header nav a { font-size: 12px; } .hero-banner { top: 10px; left: 14px; right: 14px; max-height: none; overflow: hidden; } .hero-banner h1 { font-size: 19px; line-height: 1.18; margin-bottom: 3px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; } .hero-banner p { font-size: 12px; line-height: 1.28; -webkit-line-clamp: 3; } .stage-nav { bottom: 14px; padding: 4px 8px; } .story-chapter-section { padding: 14px 6px 76px; align-items: flex-end; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 130px); padding-bottom: 76px; align-items: flex-end; } .story-card, .story-chapter-section:first-child .story-card { width: 100%; max-width: 440px; margin-left: auto; margin-right: auto; padding: 0.85rem 1.05rem; max-height: max(0px, min(calc((100vh - var(--header-h, 60px)) * 0.34), calc(100vh - var(--header-h, 60px) - var(--nav-clear, 44px) - 8px))); overflow-y: auto; } .story-card h2 { font-size: 1.1rem; line-height: 1.2; margin-bottom: 5px; } .story-card p { font-size: 0.84rem; line-height: 1.35; } footer { padding: 20px 16px 84px; } }',
      '    @media (max-width: 440px) { .hero-banner { top: 8px; padding: 6px 10px; } .hero-banner h1 { font-size: 17px; line-height: 1.18; margin-bottom: 2px; } .hero-banner p { font-size: 12px; line-height: 1.26; -webkit-line-clamp: 2; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 114px); align-items: flex-end; } .story-card, .story-chapter-section:first-child .story-card { padding: 0.65rem 0.85rem; } .story-card h2 { font-size: 1.0rem; line-height: 1.18; margin-bottom: 3px; } .story-card p { font-size: 0.78rem; line-height: 1.28; } .stage-nav { gap: 4px; padding: 3px 5px; scrollbar-width: thin; } .stage-btn { padding: 4px 7px; font-size: 12px; min-height: 24px; } }',
      '    @media (max-width: 768px) and (max-height: 700px) and (orientation: portrait), (max-width: 559px) and (max-height: 700px) { header.site-header { padding: 6px 12px; gap: 4px 8px; } .skip-link { padding: 5px 12px; font-size: 13px; } .skip-link:focus { top: 6px; } .hero-banner { top: 6px; padding: 6px 10px; } .hero-banner h1 { font-size: 16px; line-height: 1.18; margin-bottom: 2px; } .hero-banner p { font-size: 12px; line-height: 1.25; } .story-chapter-section { padding: 10px 6px 58px; align-items: flex-end; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 102px); padding-bottom: 58px; align-items: flex-end; } .story-card, .story-chapter-section:first-child .story-card { padding: 0.55rem 0.8rem; max-height: max(0px, min(calc((100vh - var(--header-h, 60px)) * 0.30), calc(100vh - var(--header-h, 60px) - var(--nav-clear, 44px) - 8px))); } .story-badge { font-size: 12px; margin-bottom: 2px; } .story-card h2 { font-size: 0.98rem; line-height: 1.18; margin-bottom: 2px; } .story-card p { font-size: 0.75rem; line-height: 1.25; } }',
      '    @media (max-height: 450px) and (orientation: landscape) { .stage-nav { bottom: 4px; padding: 2px 6px; } .stage-btn { padding: 3px 9px; min-height: 24px; font-size: 12px; } }',
      '    @media (max-width: 559px) and (max-height: 620px), (orientation: portrait) and (max-height: 620px) { .hero-banner { padding: 5px 8px; } .hero-banner h1 { font-size: 15px; line-height: 1.18; } .hero-banner p { font-size: 12px; line-height: 1.25; } .story-chapter-section { padding: 8px 6px 48px; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 88px); padding-bottom: 48px; } .story-card, .story-chapter-section:first-child .story-card { padding: 0.45rem 0.65rem; max-height: max(0px, min(calc((100vh - var(--header-h, 60px)) * 0.28), calc(100vh - var(--header-h, 60px) - var(--nav-clear, 44px) - 8px))); } .story-badge { font-size: 12px; margin-bottom: 2px; } .story-card h2 { font-size: 0.94rem; line-height: 1.18; margin-bottom: 2px; } .story-card p { font-size: 0.75rem; line-height: 1.25; } .stage-nav { bottom: 6px; gap: 4px; padding: 3px 5px; } .stage-btn { padding: 3px 6px; font-size: 12px; min-height: 24px; } }',
      '    @media (max-width: 559px) and (max-height: 520px), (orientation: portrait) and (max-height: 520px) { header.site-header { flex-wrap: nowrap; padding: 2px 4px; gap: 2px; } header .brand { font-size: 12px; letter-spacing: 0.02em; white-space: nowrap; } header .badge { display: none; } header nav { gap: 2px; flex-wrap: nowrap; } header nav a { font-size: 12px; padding: 2px 3px; min-height: 24px; white-space: nowrap; } .hero-banner { top: 3px; left: 6px; right: 6px; padding: 3px 6px; max-height: none; overflow: hidden; } .hero-banner h1 { font-size: 14px; line-height: 1.18; margin-bottom: 1px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; } .hero-banner p { font-size: 12px; line-height: 1.25; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; } .story-chapter-section { padding: 4px 6px 36px; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 82px); padding-bottom: 36px; } .story-card, .story-chapter-section:first-child .story-card { padding: 0.2rem 0.45rem; max-height: max(0px, min(calc((100vh - var(--header-h, 60px)) * 0.39), calc(100vh - var(--header-h, 60px) - var(--nav-clear, 44px) - 8px))); } .story-badge { font-size: 12px; line-height: 1.2; margin-bottom: 0; } .story-card h2 { font-size: 0.86rem; line-height: 1.18; margin-bottom: 0; } .story-card p { font-size: 0.75rem; line-height: 1.25; margin: 0; } .stage-nav { bottom: 4px; } }',
      '    @media (max-width: 359px) { .stage-num { display: none; } .stage-nav { gap: 3px; padding: 3px 4px; max-width: calc(100vw - 8px); } .stage-btn { padding: 4px 6px; font-size: 12px; min-height: 24px; } }',
      '    @media (max-width: 289px) { header.site-header { flex-wrap: wrap; padding: 3px 5px; gap: 2px 6px; } header nav { flex-wrap: wrap; gap: 2px 6px; } .story-chapter-section, .story-chapter-section:first-child { padding-left: 6px; padding-right: 6px; padding-bottom: 36px; } .hero-banner { left: 4px; right: 4px; } .story-card, .story-chapter-section:first-child .story-card { padding-left: 0.35rem; padding-right: 0.35rem; } }',
      '    @media (max-width: 289px) and (max-height: 620px) { header.site-header { flex-wrap: nowrap; padding: 2px 3px; gap: 2px; overflow: hidden; } header .brand { flex: 0 0 auto; font-size: 12px; letter-spacing: 0; white-space: nowrap; } header nav { flex: 0 1 auto; min-width: 0; flex-wrap: nowrap; gap: 1px; } header nav a { font-size: 12px; padding: 1px 2px; letter-spacing: -0.02em; min-height: 24px; white-space: nowrap; } }',
      '    @media (max-width: 289px) and (min-height: 451px) { .story-chapter-section, .story-chapter-section:first-child { padding-bottom: 58px; } }',
      '    @media (max-width: 440px) and (max-height: 360px) { .hero-banner p { -webkit-line-clamp: 1; } .hero-banner h1 { -webkit-line-clamp: 1; } .story-chapter-section { padding: 4px 6px 32px; } .story-chapter-section:first-child { padding-top: var(--hero-clear, 68px); padding-bottom: 32px; } .story-card, .story-chapter-section:first-child .story-card { max-height: max(0px, min(108px, calc(100vh - var(--header-h, 58px) - var(--nav-clear, 30px) - 8px))); padding: 0 0.25rem; } .story-chapter-section:first-child .story-card { max-height: max(0px, min(108px, calc(100vh - var(--header-h, 58px) - var(--hero-clear, 68px) - var(--nav-clear, 30px) - 8px))); } .story-card h2 { font-size: 0.84rem; } .stage-nav { bottom: 2px; padding: 1px 4px; } .stage-btn { padding: 2px 6px; font-size: 12px; min-height: 24px; } }',
      '    @media (max-width: 359px) and (max-height: 360px) { .stage-btn { padding: 2px 5px; font-size: 12px; } }',
      '    @media (max-width: 289px) and (max-height: 360px) { .hero-banner { padding: 2px 4px; } .hero-banner h1 { font-size: 13px; -webkit-line-clamp: 1; margin-bottom: 0; } .hero-banner p { font-size: 12px; -webkit-line-clamp: 1; } .story-card { max-height: max(0px, min(126px, calc(100vh - var(--header-h, 58px) - var(--nav-clear, 30px) - 6px))); } .story-chapter-section:first-child .story-card { max-height: max(0px, min(126px, calc(100vh - var(--header-h, 58px) - var(--hero-clear, 68px) - var(--nav-clear, 30px) - 6px))); } }',
      '    @media (max-height: 265px) { header.site-header { padding: 2px 4px; gap: 2px; } header .brand { font-size: 12px; letter-spacing: 0.02em; } header .badge { display: none; } header nav a { font-size: 12px; padding: 2px 3px; } .hero-banner { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); clip-path: inset(50%); white-space: nowrap; border: 0; pointer-events: none; } .story-overlay { margin-top: calc(-100vh + var(--header-h, 32px)); } .story-chapter-section, .story-chapter-section:first-child { min-height: calc(100vh - var(--header-h, 32px)); padding: 2px 6px 34px; align-items: center; } .story-card, .story-chapter-section:first-child .story-card { width: 100%; max-width: min(388px, calc(100vw - 12px)); margin-left: 0; margin-right: auto; padding: 0 0.3rem; max-height: max(0px, calc(100vh - var(--header-h, 32px) - var(--nav-clear, 30px) + 6px)); } .story-badge { font-size: 12px; line-height: 1.15; margin-bottom: 0; } .story-card h2 { font-size: 0.8rem; line-height: 1.15; margin-bottom: 0; } .story-card p { font-size: 0.75rem; line-height: 1.22; margin: 0; } .stage-nav { bottom: 2px; padding: 1px 4px; } .stage-btn { padding: 2px 6px; font-size: 12px; min-height: 24px; } }',
      '    @media (max-width: 279px) { .stage-nav { gap: 1px; padding: 2px 2px; max-width: calc(100vw - 2px); } .stage-btn { padding: 2px 2px; font-size: 12px; letter-spacing: 0; min-height: 24px; } }',
      '    @media (max-width: 399px) and (max-height: 265px) { .story-chapter-section, .story-chapter-section:first-child { padding: 2px 6px 34px; align-items: flex-end; } .story-card, .story-chapter-section:first-child .story-card { width: 100%; max-width: calc(100vw - 12px); margin-left: auto; margin-right: auto; padding: 0.1rem 0.3rem; } }',
      '    @media (min-width: 560px) and (max-height: 360px) { .story-card, .story-chapter-section:first-child .story-card { max-width: 440px; } }',
      '    @media (max-height: 265px) { header.site-header { padding: 1px 3px; gap: 1px 2px; } header nav { gap: 1px 2px; } header nav a { padding: 1px 2px; } }',
      '    @media (min-width: 295px) and (max-height: 265px) { header.site-header { flex-wrap: nowrap; } header nav { flex-wrap: nowrap; } header nav a { white-space: nowrap; } }',
      '    @media (max-width: 294px) and (max-height: 265px) { header.site-header { flex-wrap: nowrap; padding: 1px 2px; gap: 2px; overflow: hidden; } header .brand { flex: 0 0 auto; font-size: 12px; letter-spacing: 0; white-space: nowrap; } header nav { flex: 0 1 auto; min-width: 0; flex-wrap: nowrap; gap: 1px; } header nav a { font-size: 12px; padding: 1px 2px; min-height: 24px; white-space: nowrap; letter-spacing: -0.02em; } .story-badge { display: none; } .story-card h2 { line-height: 1.12; } .story-card p { line-height: 1.18; } }',
      '    @media (max-width: 277px) and (max-height: 620px) { header.site-header { padding: 1px 2px; gap: 1px; } header .brand { font-size: 12px; letter-spacing: -0.04em; } header nav { gap: 2px; } header nav a { font-size: 12px; padding: 1px 1px; letter-spacing: -0.045em; } }',
      '    @media (max-width: 256px) and (max-height: 620px) { header.site-header { padding: 1px 1px; gap: 0; } header .brand { font-size: 12px; letter-spacing: -0.055em; } header nav { gap: 1px; } header nav a { font-size: 12px; padding: 1px 0; letter-spacing: -0.055em; } }',
      '    @media (max-width: 249px) and (min-height: 306px) and (max-height: 620px) { header.site-header { flex-wrap: wrap; padding: 1px 3px; gap: 0 4px; } header nav { flex-wrap: nowrap; gap: 4px; } header nav a { letter-spacing: -0.02em; min-height: 24px; padding: 1px 2px; } }',
      '    @media (max-width: 249px) and (max-height: 305px) { header.site-header { flex-wrap: nowrap; padding: 1px 1px; gap: 2px; overflow: hidden; } header .brand { font-size: 12px; letter-spacing: -0.06em; } header nav { gap: 2px; } header nav a { font-size: 12px; padding: 1px 0; letter-spacing: -0.06em; } }',
      '    @media (max-width: 310px) and (max-height: 158px) { .story-badge { display: none; } .story-card h2 { font-size: 0.78rem; line-height: 1.08; } .story-card p { font-size: 0.75rem; line-height: 1.12; } }',
      '    @media (max-width: 248px) and (max-height: 155px) { .story-card, .story-chapter-section:first-child .story-card { border-width: 0; padding: 0 3px; max-height: max(0px, calc(100vh - var(--header-h, 29px) - var(--nav-clear, 28px) - 2px)); } .story-card h2 { font-size: 0.75rem; line-height: 1.05; } .story-card p { line-height: 1.08; } }',
      '    @media (max-height: 150px) { .story-badge { display: none; } .story-card p { display: none; } .story-card, .story-chapter-section:first-child .story-card { width: 100%; padding: 0 6px; border-width: 0; max-width: min(388px, calc(100vw - 12px)); max-height: max(0px, calc(100vh - var(--header-h, 32px) - var(--nav-clear, 28px) - 4px)); } .story-card h2 { font-size: 0.8rem; line-height: 1.18; white-space: normal; overflow-wrap: break-word; } }',
      '    @media (max-width: 260px) and (max-height: 150px) { .story-card h2 { font-size: 0.75rem; line-height: 1.12; } }',
      '    @media (min-width: 769px) and (max-height: 150px) { .story-card, .story-chapter-section:first-child .story-card { max-width: min(840px, calc(100vw - 24px)); } }',
      '    @media (min-width: 769px) and (min-height: 118px) and (max-height: 150px) { .story-card p { display: block; font-size: 0.75rem; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } }'
    ].join('\n').replace(/\r\n?/g, '\n');
    const csp = buildScriptCSP(scriptBody, styleBodyLs);
    const cleanedBadge = typeof options.badge === 'string' ? cleanTextOpt(options.badge, 40) : '';
    const badgeLabel = escapeHTML(
      cleanedBadge || (String(s.name || '').replace(/^[ \t\n\f\r]+|[ \t\n\f\r]+$/g, '') === 'Zephyr Sentinel-1 IoT Sensor Node Launch' ? 'FLAGSHIP · OFFLINE 3D' : 'OFFLINE 3D')
    );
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
      `      <span class="badge" dir="auto" title="${badgeLabel}">${badgeLabel}</span>`,
      '    </div>',
      '    <nav aria-label="Product navigation">',
      '      <a href="#main">Interactive 3D</a>',
      '      <a href="#specs">Specifications</a>',
      '    </nav>',
      '  </header>',
      `  <main role="main" id="main" tabindex="-1"${isScroll ? ' data-scroll="true"' : ''}>`,
      '    <div class="hero-banner">',
      `      <h1 dir="auto">${title}</h1>`,
      `      <p dir="auto">${subtitle}</p>`,
      '    </div>',
      `    <canvas role="img" aria-label="${canvasLabel}" tabindex="0"></canvas>`,
      '    <p class="webgl-fallback" role="alert" aria-live="polite" hidden></p>',
      `    ${storyOverlayHTML}`,
      '  </main>',
      stageNavHTML,
      '  <section id="specs" class="specs-section" aria-labelledby="specs-heading">',
      '    <div class="specs-container">',
      '      <h2 id="specs-heading">Technical Specifications</h2>',
      `      <p class="specs-lead" dir="auto">${subtitle}</p>`,
      '      <div class="specs-grid">',
      specsCardsHTML,
      '      </div>',
      '    </div>',
      '  </section>',
      '  <footer role="contentinfo">',
      `    <p dir="auto">${footnoteText}</p>`,
      '  </footer>',
      `  <script>${scriptBody}</script>`,
      '</body>',
      '</html>'
    ].filter(Boolean).join('\n');

    return html;
  }

  return {
    escapeHTML,
    buildScriptCSP,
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
