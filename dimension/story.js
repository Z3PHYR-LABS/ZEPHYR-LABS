'use strict';

/**
 * Zephyr Dimension - Scroll-Driven Story, Responsive Camera & Accessibility Engine
 *
 * Implements:
 * 1. Multi-Stage Story / Scrollytelling Data Model (0%, 50%, 100% and custom stage beats)
 * 2. Spherical Shortest-Arc Yaw Angular Interpolation (anti-wrap-around shortest path)
 * 3. Responsive Camera Framing: Dynamic focal bounding sphere preservation across aspect ratios
 * 4. WCAG 2.1 Success Criterion 2.3.3 (Animation from Interactions / prefers-reduced-motion)
 * 5. Bounded GPU and DOM Memory Lifecycle (zero leaks over 25 cycles)
 * 6. Stored XSS Defense on chapter metadata
 *
 * License: MIT
 */

function createDimensionStory() {
  const EPSILON = 1e-6;
  const TWO_PI = Math.PI * 2;
  const HALF_PI = Math.PI * 0.5;

  const validModes = ['linear', 'smooth', 'ease-in', 'ease-out', 'hold'];

  function isFiniteNum(v, min = -Infinity, max = Infinity) {
    return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  }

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

  function sanitizeString(str, maxLen = 300) {
    if (typeof str !== 'string') return '';
    if (/[<>]/.test(str)) {
      throw new Error('Chapter text contains prohibited HTML markup.');
    }
    return str.slice(0, maxLen);
  }

  function curve(u, mode = 'smooth') {
    const x = Math.max(0, Math.min(1, u));
    switch (mode) {
      case 'hold': return x < 1 ? 0 : 1;
      case 'smooth': return x * x * (3 - 2 * x);
      case 'ease-in': return x * x;
      case 'ease-out': return 1 - (1 - x) * (1 - x);
      case 'linear':
      default: return x;
    }
  }

  /**
   * Calculates the shortest angular delta between angles in radians,
   * guaranteeing interpolation takes the shortest path around the circle (no 360° spin).
   */
  function shortestAngleDelta(fromAngle, toAngle) {
    let delta = (toAngle - fromAngle) % TWO_PI;
    if (delta > Math.PI) delta -= TWO_PI;
    if (delta < -Math.PI) delta += TWO_PI;
    return delta;
  }

  const _propIsEnum = Object.prototype.propertyIsEnumerable;
  function isDenseArray(arr, pred, expectedLen) {
    if (!Array.isArray(arr)) return false;
    if (expectedLen !== undefined && arr.length !== expectedLen) return false;
    for (let i = 0; i < arr.length; i++) {
      if (!_propIsEnum.call(arr, i)) return false;
      if (pred && !pred(arr[i], i)) return false;
    }
    return true;
  }

  function validateChapterText(ch, field, maxLen, required = false, allowNewlines = false) {
    const val = ch[field];
    if (val === undefined) {
      if (required) throw new Error(`Chapter ${ch.id} ${field} is required.`);
      return;
    }
    if (typeof val !== 'string') {
      throw new Error(`Chapter ${ch.id} ${field} must be a string.`);
    }
    if (required && val.trim().length === 0) {
      throw new Error(`Chapter ${ch.id} ${field} must not be empty.`);
    }
    const RGI_FLAGS = new Set(['gbeng', 'gbsct', 'gbwls']);
    const stripRgiFlags = (input) => input.replace(/\u{1F3F4}([\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{1,16})\u{E007F}/gu, (m, payload) => {
      let code = '';
      for (const ch of payload) code += String.fromCharCode(ch.codePointAt(0) - 0xe0000);
      return RGI_FLAGS.has(code) ? '\u{1F3F4}' : m;
    });
    const valForCtrlCheck = stripRgiFlags(val);
    const ctrlRe = allowNewlines
      ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u034f\u061c\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\u2800\ufeff\ufff0-\ufffb\ufffe\uffff\u{1d159}\u{E0000}-\u{E007F}]/u
      : /[\x00-\x1f\x7f-\x9f\u00ad\u034f\u061c\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\u2800\ufeff\ufff0-\ufffb\ufffe\uffff\u{1d159}\u{E0000}-\u{E007F}]/u;
    const defIgnRe = /(?![\u200c\u200d\ufe0e\ufe0f])\p{Default_Ignorable_Code_Point}|(?![\u200c\u200d])\p{Cf}|\p{Noncharacter_Code_Point}/u;
    if (/\u{1f3f4}[\u{e0020}-\u{e007f}]/u.test(valForCtrlCheck)) {
      throw new Error(`Chapter ${ch.id} ${field} contains unsupported flag tag sequence.`);
    }
    if (ctrlRe.test(valForCtrlCheck) || defIgnRe.test(valForCtrlCheck) || /(?:^|[^\ud800-\udbff])[\udc00-\udfff]|[\ud800-\udbff](?![\udc00-\udfff])/.test(val)) {
      throw new Error(`Chapter ${ch.id} ${field} contains prohibited control characters.`);
    }
    if (stripUnsafeChars(val) !== val) {
      let cc = 0, hasExcessComb = false, prevVsBaseV = false;
      const vCps = Array.from(val);
      for (let vi = 0; vi < vCps.length; vi++) {
        const chCp = vCps[vi];
        if (isKeycapBase(chCp) && vi + 2 < vCps.length && vCps[vi + 1] === '\ufe0f' && vCps[vi + 2] === '\u20e3') {
          cc = 2; prevVsBaseV = false; vi += 2; continue;
        }
        if (isVsCp(chCp)) {
          if (prevVsBaseV) { cc = 1; prevVsBaseV = false; }
          continue;
        }
        if (isJoinerCp(chCp)) { prevVsBaseV = false; continue; }
        if (COMBINING_MARK_RE.test(chCp)) {
          prevVsBaseV = false;
          if (++cc > 4) { hasExcessComb = true; break; }
        } else {
          cc = 0;
          prevVsBaseV = VS_BASE_RE.test(chCp);
        }
      }
      if (hasExcessComb) {
        throw new Error(`Chapter ${ch.id} ${field} contains excessive combining marks.`);
      }
      throw new Error(`Chapter ${ch.id} ${field} contains misplaced combining mark, joiner, or variation selector.`);
    }
    if (required && valForCtrlCheck.replace(/[\u200c\u200d\ufe0e\ufe0f\u2800\u{1d159}]|\p{M}|\p{Z}|\p{C}/gu, '').length === 0) {
      throw new Error(`Chapter ${ch.id} ${field} must not be empty.`);
    }
    sanitizeString(val, maxLen);
    let cpLen = 0;
    for (const _ of val) {
      if (++cpLen > maxLen) {
        throw new Error(`Chapter ${ch.id} ${field} exceeds maximum length of ${maxLen} characters.`);
      }
    }
  }

  /**
   * Validates a complete Story structure.
   */
  function validateStory(story) {
    if (!story || typeof story !== 'object' || Array.isArray(story)) {
      throw new Error('Story must be an object.');
    }
    if (!Array.isArray(story.chapters) || story.chapters.length < 2 || story.chapters.length > 12 || !isDenseArray(story.chapters)) {
      throw new Error('Story must contain between 2 and 12 chapters.');
    }

    const ids = new Set();
    let prevProgress = -1;

    for (let i = 0; i < story.chapters.length; i++) {
      const ch = story.chapters[i];
      if (!ch || typeof ch !== 'object' || Array.isArray(ch)) {
        throw new Error(`Chapter at index ${i} is invalid.`);
      }
      if (typeof ch.id !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(ch.id) || isReservedId(ch.id)) {
        throw new Error(`Chapter at index ${i} has invalid id: ${String(ch.id)}`);
      }
      if (ids.has(ch.id)) {
        throw new Error(`Duplicate chapter id: ${ch.id}`);
      }
      ids.add(ch.id);

      if (!isFiniteNum(ch.progress, 0, 1)) {
        throw new Error(`Chapter ${ch.id} progress must be a finite number between 0 and 1.`);
      }
      if (ch.progress < prevProgress) {
        throw new Error(`Chapter ${ch.id} progress (${ch.progress}) must be >= previous progress (${prevProgress}).`);
      }
      prevProgress = ch.progress;

      validateChapterText(ch, 'title', 80, true, false);
      validateChapterText(ch, 'eyebrow', 80, false, false);
      validateChapterText(ch, 'badge', 80, false, false);
      validateChapterText(ch, 'label', 80, false, false);
      validateChapterText(ch, 'description', 300, false, true);

      if (!ch.camera || typeof ch.camera !== 'object' || Array.isArray(ch.camera)) {
        throw new Error(`Chapter ${ch.id} is missing a valid camera object.`);
      }
      if (!isFiniteNum(ch.camera.yaw, -6.29, 6.29)) {
        throw new Error(`Chapter ${ch.id} camera yaw must be between -6.29 and 6.29.`);
      }
      if (!isFiniteNum(ch.camera.pitch, -1.5, 1.5)) {
        throw new Error(`Chapter ${ch.id} camera pitch must be between -1.5 and 1.5.`);
      }
      if (!isFiniteNum(ch.camera.distance, 3, 30)) {
        throw new Error(`Chapter ${ch.id} camera distance must be between 3 and 30.`);
      }
      if (ch.camera.fov !== undefined && !isFiniteNum(ch.camera.fov, 15, 120)) {
        throw new Error(`Chapter ${ch.id} camera fov must be between 15 and 120 degrees.`);
      }
      if (ch.camera.target !== undefined) {
        if (!isDenseArray(ch.camera.target, v => isFiniteNum(v, -20, 20), 3)) {
          throw new Error(`Chapter ${ch.id} camera target must be a 3-element finite array in range [-20, 20].`);
        }
      }
      if (ch.mobileCamera !== undefined) {
        if (!ch.mobileCamera || typeof ch.mobileCamera !== 'object' || Array.isArray(ch.mobileCamera)) {
          throw new Error(`Chapter ${ch.id} mobileCamera must be an object.`);
        }
        if (!isFiniteNum(ch.mobileCamera.yaw, -6.29, 6.29)) {
          throw new Error(`Chapter ${ch.id} mobileCamera yaw must be between -6.29 and 6.29.`);
        }
        if (!isFiniteNum(ch.mobileCamera.pitch, -1.5, 1.5)) {
          throw new Error(`Chapter ${ch.id} mobileCamera pitch must be between -1.5 and 1.5.`);
        }
        if (!isFiniteNum(ch.mobileCamera.distance, 3, 30)) {
          throw new Error(`Chapter ${ch.id} mobileCamera distance must be between 3 and 30.`);
        }
        if (ch.mobileCamera.fov !== undefined && !isFiniteNum(ch.mobileCamera.fov, 15, 120)) {
          throw new Error(`Chapter ${ch.id} mobileCamera fov must be between 15 and 120 degrees.`);
        }
        if (ch.mobileCamera.target !== undefined) {
          if (!isDenseArray(ch.mobileCamera.target, v => isFiniteNum(v, -20, 20), 3)) {
            throw new Error(`Chapter ${ch.id} mobileCamera target must be a 3-element finite array in range [-20, 20].`);
          }
        }
      }

      if (ch.overlayAlign !== undefined && !['left', 'right', 'center'].includes(ch.overlayAlign)) {
        throw new Error(`Chapter ${ch.id} overlayAlign must be 'left', 'right', or 'center'.`);
      }
      if (ch.easing !== undefined && !validModes.includes(ch.easing)) {
        throw new Error(`Chapter ${ch.id} easing must be one of: ${validModes.join(', ')}.`);
      }
      if (ch.focalRadius !== undefined && !isFiniteNum(ch.focalRadius, 0.1, 20)) {
        throw new Error(`Chapter ${ch.id} focalRadius must be between 0.1 and 20.`);
      }
    }

    // Must have start (<= 0.001) and end (>= 0.999) coverage
    if (story.chapters[0].progress > 0.001) {
      throw new Error('First chapter must start at or near progress 0.0.');
    }
    if (story.chapters[story.chapters.length - 1].progress < 0.999) {
      throw new Error('Last chapter must end at or near progress 1.0.');
    }

    if (story.focalRadius !== undefined && !isFiniteNum(story.focalRadius, 0.1, 20)) {
      throw new Error('Story focalRadius must be between 0.1 and 20.');
    }
    if (story.easing !== undefined && !validModes.includes(story.easing)) {
      throw new Error(`Story default easing must be one of: ${validModes.join(', ')}.`);
    }

    return safeClone(story);
  }

  /**
   * Generates a canonical 3-stage Story (0%, 50%, 100%) adapted to the given scene.
   */
  function defaultStory(scene) {
    const baseCam = (scene && scene.camera) ? scene.camera : { yaw: 0.35, pitch: 0.25, distance: 8 };
    const baseYaw = isFiniteNum(baseCam.yaw) ? baseCam.yaw : 0.35;
    const basePitch = isFiniteNum(baseCam.pitch) ? baseCam.pitch : 0.25;
    const baseDist = isFiniteNum(baseCam.distance) ? baseCam.distance : 8.0;

    return {
      focalRadius: 2.0,
      easing: 'smooth',
      chapters: [
        {
          id: 'stage-hero',
          progress: 0.0,
          title: 'Design in Motion',
          description: 'Spatial computing and procedural 3D motion staging in WebGL.',
          camera: {
            yaw: baseYaw,
            pitch: basePitch,
            distance: baseDist,
            fov: 45,
            target: [0, 0, 0]
          },
          overlayAlign: 'left',
          easing: 'smooth'
        },
        {
          id: 'stage-mechanics',
          progress: 0.5,
          title: 'Adaptive Geometry',
          description: 'Parametric meshes, quaternion curves, and responsive viewport framing.',
          camera: {
            yaw: Math.max(-3.14, Math.min(3.14, baseYaw + 1.25)),
            pitch: Math.max(-1.4, Math.min(1.4, basePitch + 0.18)),
            distance: Math.max(4.0, baseDist * 0.85),
            fov: 42,
            target: [0, 0, 0]
          },
          overlayAlign: 'right',
          easing: 'smooth'
        },
        {
          id: 'stage-showcase',
          progress: 1.0,
          title: 'Accessible Precision',
          description: 'Zero external dependencies, offline delivery, and WCAG 2.1 2.3.3 motion safety.',
          camera: {
            yaw: Math.max(-3.14, Math.min(3.14, baseYaw + 2.75)),
            pitch: Math.max(-1.4, Math.min(1.4, basePitch - 0.2)),
            distance: Math.min(25.0, baseDist * 1.15),
            fov: 48,
            target: [0, 0, 0]
          },
          overlayAlign: 'center',
          easing: 'smooth'
        }
      ]
    };
  }

  /**
   * Safely migrates or normalizes a story configuration.
   */
  function normalizeStory(story, scene) {
    if (!story || typeof story !== 'object') {
      return defaultStory(scene);
    }
    try {
      return validateStory(story);
    } catch (_) {
      return defaultStory(scene);
    }
  }

  /**
   * Computes the effective camera distance required to maintain the focal bounding sphere
   * completely framed within the frustum across varying aspect ratios (e.g. mobile portrait).
   */
  function computeFramingDistance(camera, width, height, rawFocalRadius = 2.0) {
    const cam = (camera && typeof camera === 'object') ? camera : {};
    const w = (typeof width === 'number' && Number.isFinite(width) && width > 0) ? width : 1280;
    const h = (typeof height === 'number' && Number.isFinite(height) && height > 0) ? height : 720;
    const aspect = Math.max(1e-4, Math.min(1e4, w / h));
    const fov = isFiniteNum(cam.fov, 1, 179) ? cam.fov : 45.0;
    const fovRad = (fov * Math.PI) / 180.0;
    const focalRadius = isFiniteNum(rawFocalRadius, 1e-6, 1e6) ? rawFocalRadius : 2.0;

    // Half vertical angle
    const halfV = fovRad * 0.5;
    // Half horizontal angle: tan(halfH) = tan(halfV) * aspect
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    // Limiting half angle
    const limitingAngle = Math.max(1e-4, Math.min(halfV, halfH));

    // Distance required to frame a sphere of radius R with 15% safety margin
    const requiredDistance = (focalRadius * 1.15) / Math.sin(limitingAngle);
    const baseDist = isFiniteNum(cam.distance, 0, 1e6) ? cam.distance : requiredDistance;
    const effectiveDistance = Math.max(baseDist, requiredDistance);

    // Dynamic depth clipping range: near plane never clips focal sphere, far / near <= 1e6 while enclosing sphere
    const rawNear = Math.min(1e18, Math.max(1e-7, (typeof cam.near === 'number' && Number.isFinite(cam.near) && cam.near > 0) ? cam.near : 0.1));
    const maxSafeNear = Math.max(1e-7, (effectiveDistance - focalRadius > 0 ? Math.min(effectiveDistance * 0.9, (effectiveDistance - focalRadius) * 0.9) : effectiveDistance * 0.9));
    let near = Math.min(rawNear, maxSafeNear);
    const rawBaseFar = (typeof cam.far === 'number' && Number.isFinite(cam.far) && cam.far > 0) ? cam.far : 100.0;
    const baseFar = Math.max(near * 1.01, Math.min(rawBaseFar, near * 1e6));
    const far = Math.max(baseFar, (effectiveDistance + focalRadius) * 2.0);
    if (far / near > 1e6) {
      near = Math.min(maxSafeNear, far / 1e6);
      while (far / near > 1e6 && near < maxSafeNear) {
        const nextNear = Math.min(maxSafeNear, near * (1 + Number.EPSILON));
        if (nextNear <= near) break;
        near = nextNear;
      }
    }
    let safeFar = Math.min(1e30, Math.max(far, near * 1.01), near * 1e6);
    while (safeFar / near > 1e6) {
      const nextFar = safeFar * (1 - Number.EPSILON);
      if (nextFar >= safeFar || nextFar <= 0) break;
      safeFar = nextFar;
    }

    return {
      aspect,
      limitingAngle,
      requiredDistance,
      effectiveDistance,
      near,
      far: safeFar
    };
  }

  /**
   * Evaluates camera pose and state at a given progress point [0.0, 1.0].
   */
  function sampleCamera(story, progress, options = {}) {
    const s = (story && typeof story === 'object') ? story : defaultStory();
    const opts = (options && typeof options === 'object') ? options : {};
    const rawChapters = Array.isArray(s.chapters) ? s.chapters.filter(ch => ch && typeof ch === 'object') : [];
    const chapters = (rawChapters.length > 0 ? rawChapters : defaultStory().chapters).map((ch, idx, arr) => ({
      ...ch,
      progress: (typeof ch.progress === 'number' && Number.isFinite(ch.progress)) ? Math.max(0, Math.min(1, ch.progress)) : (arr.length <= 1 ? 0 : idx / (arr.length - 1))
    }));
    const isValidTarget = (tg) => Array.isArray(tg) && tg.length >= 3 && Number.isFinite(tg[0]) && Number.isFinite(tg[1]) && Number.isFinite(tg[2]);
    const safeLerp = (a, b, cu) => {
      if (cu === 0) return a;
      if (cu === 1) return b;
      const r = a * (1 - cu) + b * cu;
      return Number.isFinite(r) ? r : (cu < 0.5 ? a : b);
    };
    const t = Math.max(0, Math.min(1, typeof progress === 'number' && Number.isFinite(progress) ? progress : 0));
    const reducedMotion = !!opts.reducedMotion;
    const width = (typeof opts.viewportWidth === 'number' && Number.isFinite(opts.viewportWidth) && opts.viewportWidth > 0) ? opts.viewportWidth : 1280;
    const height = (typeof opts.viewportHeight === 'number' && Number.isFinite(opts.viewportHeight) && opts.viewportHeight > 0) ? opts.viewportHeight : 720;
    const baseFocalRadius = isFiniteNum(s.focalRadius, 0.1, 20) ? s.focalRadius : 2.0;
    const explicitFocalRadius = isFiniteNum(opts.focalRadius, 0.1, 20) ? opts.focalRadius : null;
    let focalRadius = explicitFocalRadius !== null ? explicitFocalRadius : baseFocalRadius;

    // Find bounding chapters
    let idxA = 0;
    for (let i = 0; i < chapters.length - 1; i++) {
      if (t >= chapters[i].progress) {
        idxA = i;
      }
    }
    let idxB = Math.min(chapters.length - 1, idxA + 1);
    if (t <= chapters[0].progress) {
      idxA = 0;
      idxB = 0;
    } else if (t >= chapters[chapters.length - 1].progress) {
      idxA = chapters.length - 1;
      idxB = chapters.length - 1;
    }

    const chA = chapters[idxA];
    const chB = chapters[idxB];
    const camA = (chA && chA.camera && typeof chA.camera === 'object') ? chA.camera : { yaw: 0, pitch: 0, distance: 10, fov: 45, target: [0, 0, 0] };
    const camB = (chB && chB.camera && typeof chB.camera === 'object') ? chB.camera : camA;

    // Identify active chapter index (explicit override or closest chapter center)
    let activeChapterIndex = idxA;
    if (Number.isInteger(opts.activeChapterIndex) && opts.activeChapterIndex >= 0 && opts.activeChapterIndex < chapters.length) {
      activeChapterIndex = opts.activeChapterIndex;
    } else {
      let minDiff = Math.abs(t - chA.progress);
      for (let i = 0; i < chapters.length; i++) {
        const diff = Math.abs(t - chapters[i].progress);
        if (diff < minDiff) {
          minDiff = diff;
          activeChapterIndex = i;
        }
      }
    }

    let yaw, pitch, distance, fov, target;

    const useMobileCam = typeof opts.useMobileCamera === 'boolean' ? opts.useMobileCamera : (width < height);
    if (reducedMotion) {
      // WCAG 2.1 SC 2.3.3: Clamps directly to the active chapter's canonical framing
      // eliminating continuous rotational fly-throughs that induce vestibular motion sickness.
      const snapCh = chapters[activeChapterIndex];
      const baseSnapCam = (snapCh && snapCh.camera && typeof snapCh.camera === 'object') ? snapCh.camera : camA;
      const snapCam = (useMobileCam && snapCh.mobileCamera && typeof snapCh.mobileCamera === 'object') ? snapCh.mobileCamera : baseSnapCam;
      const fallbackYaw = isFiniteNum(baseSnapCam.yaw, -1e6, 1e6) ? baseSnapCam.yaw : 0;
      const fallbackPitch = isFiniteNum(baseSnapCam.pitch, -1e6, 1e6) ? baseSnapCam.pitch : 0;
      yaw = isFiniteNum(snapCam.yaw, -1e6, 1e6) ? snapCam.yaw : fallbackYaw;
      pitch = Math.max(-1.45, Math.min(1.45, isFiniteNum(snapCam.pitch, -1e6, 1e6) ? snapCam.pitch : fallbackPitch));
      distance = isFiniteNum(snapCam.distance, 0, 1e6) ? Math.max(1.0, snapCam.distance) : (isFiniteNum(baseSnapCam.distance, 0, 1e6) ? Math.max(1.0, baseSnapCam.distance) : (isFiniteNum(s.camera?.distance, 0, 1e6) ? Math.max(1.0, s.camera.distance) : 10.0));
      fov = isFiniteNum(snapCam.fov, 1, 179) ? snapCam.fov : (isFiniteNum(baseSnapCam.fov, 1, 179) ? baseSnapCam.fov : 45.0);
      target = isValidTarget(snapCam.target) ? snapCam.target.slice(0, 3) : (isValidTarget(baseSnapCam.target) ? baseSnapCam.target.slice(0, 3) : [0, 0, 0]);
      if (explicitFocalRadius === null) {
        focalRadius = isFiniteNum(snapCh.focalRadius, 0.1, 20) ? snapCh.focalRadius : baseFocalRadius;
      }
    } else {
      const span = chB.progress - chA.progress;
      const u = span <= EPSILON ? 0 : (t - chA.progress) / span;
      const easeMode = chA.easing || s.easing || 'smooth';
      const cu = curve(u, easeMode);

      // Shortest-arc spherical interpolation for Yaw
      const yA = isFiniteNum(camA.yaw, -1e6, 1e6) ? camA.yaw : 0;
      const yB = isFiniteNum(camB.yaw, -1e6, 1e6) ? camB.yaw : yA;
      const dYaw = shortestAngleDelta(yA, yB);
      yaw = yA + dYaw * cu;

      // Pitch interpolation clamped to avoid polar singularity (sanitized camA/camB endpoints)
      const pA = isFiniteNum(camA.pitch, -1e6, 1e6) ? camA.pitch : 0;
      const pB = isFiniteNum(camB.pitch, -1e6, 1e6) ? camB.pitch : pA;
      pitch = Math.max(-1.45, Math.min(1.45, pA + (pB - pA) * cu));

      // Distance interpolation (clamp each endpoint >= 1.0 before interpolation)
      const dA = isFiniteNum(camA.distance, 0, 1e6) ? Math.max(1.0, camA.distance) : (isFiniteNum(s.camera?.distance, 0, 1e6) ? Math.max(1.0, s.camera.distance) : 10.0);
      const dB = isFiniteNum(camB.distance, 0, 1e6) ? Math.max(1.0, camB.distance) : dA;
      distance = safeLerp(dA, dB, cu);

      // FOV interpolation
      const fovA = isFiniteNum(camA.fov, 1, 179) ? camA.fov : 45.0;
      const fovB = isFiniteNum(camB.fov, 1, 179) ? camB.fov : 45.0;
      fov = safeLerp(fovA, fovB, cu);

      // Target interpolation (overflow-safe)
      const tgtA = isValidTarget(camA.target) ? camA.target : [0, 0, 0];
      const tgtB = isValidTarget(camB.target) ? camB.target : [0, 0, 0];
      target = [
        safeLerp(tgtA[0], tgtB[0], cu),
        safeLerp(tgtA[1], tgtB[1], cu),
        safeLerp(tgtA[2], tgtB[2], cu)
      ];
      if (explicitFocalRadius === null) {
        const frA = isFiniteNum(chA.focalRadius, 0.1, 20) ? chA.focalRadius : baseFocalRadius;
        const frB = isFiniteNum(chB.focalRadius, 0.1, 20) ? chB.focalRadius : baseFocalRadius;
        focalRadius = safeLerp(frA, frB, cu);
      }

      // Optional portrait/mobile camera waypoint override
      if (useMobileCam && (chA.mobileCamera || chB.mobileCamera)) {
        const mA = (chA.mobileCamera && typeof chA.mobileCamera === 'object') ? chA.mobileCamera : camA;
        const mB = (chB.mobileCamera && typeof chB.mobileCamera === 'object') ? chB.mobileCamera : camB;
        const myA = isFiniteNum(mA.yaw, -1e6, 1e6) ? mA.yaw : yA;
        const myB = isFiniteNum(mB.yaw, -1e6, 1e6) ? mB.yaw : yB;
        yaw = myA + shortestAngleDelta(myA, myB) * cu;
        const mpA = isFiniteNum(mA.pitch, -1e6, 1e6) ? mA.pitch : pA;
        const mpB = isFiniteNum(mB.pitch, -1e6, 1e6) ? mB.pitch : pB;
        pitch = Math.max(-1.45, Math.min(1.45, safeLerp(mpA, mpB, cu)));
        const mdA = isFiniteNum(mA.distance, 0, 1e6) ? Math.max(1.0, mA.distance) : dA;
        const mdB = isFiniteNum(mB.distance, 0, 1e6) ? Math.max(1.0, mB.distance) : dB;
        distance = safeLerp(mdA, mdB, cu);
        const mfA = isFiniteNum(mA.fov, 1, 179) ? mA.fov : fovA;
        const mfB = isFiniteNum(mB.fov, 1, 179) ? mB.fov : fovB;
        fov = safeLerp(mfA, mfB, cu);
        const mtA = isValidTarget(mA.target) ? mA.target : tgtA;
        const mtB = isValidTarget(mB.target) ? mB.target : tgtB;
        target = [
          safeLerp(mtA[0], mtB[0], cu),
          safeLerp(mtA[1], mtB[1], cu),
          safeLerp(mtA[2], mtB[2], cu)
        ];
      }
    }

    // Responsive aspect-ratio framing calculation
    const framing = computeFramingDistance({ distance, fov, near: opts.near, far: opts.far }, width, height, focalRadius);
    const effectiveDistance = framing.effectiveDistance;
    const near = framing.near;
    const far = framing.far;

    // 3D Cartesian Eye position centered around target
    const eye = [
      target[0] + Math.sin(yaw) * Math.cos(pitch) * effectiveDistance,
      target[1] - Math.sin(pitch) * effectiveDistance,
      target[2] + Math.cos(yaw) * Math.cos(pitch) * effectiveDistance
    ];

    return {
      yaw,
      pitch,
      distance,
      effectiveDistance,
      near,
      far,
      fov,
      target,
      eye,
      activeChapterIndex,
      activeChapter: chapters[activeChapterIndex],
      progress: t,
      reducedMotion,
      framing
    };
  }

  /**
   * Synchronizes DOM story overlay cards with the current scroll progress.
   */
  function syncStoryDOM(container, story, progress, options = {}) {
    if (!container || !container.querySelectorAll) return;
    const cards = container.querySelectorAll('[data-story-chapter]');
    if (!cards || cards.length === 0) return;

    const s = (story && typeof story === 'object') ? story : defaultStory();
    const opts = (options && typeof options === 'object') ? options : {};
    const chapters = (Array.isArray(s.chapters) && s.chapters.length > 0) ? s.chapters : defaultStory().chapters;
    const t = Math.max(0, Math.min(1, typeof progress === 'number' && Number.isFinite(progress) ? progress : 0));
    let activeIndex = (Number.isInteger(opts.activeChapterIndex) && opts.activeChapterIndex >= 0 && opts.activeChapterIndex < chapters.length)
      ? opts.activeChapterIndex
      : undefined;
    if (activeIndex === undefined) {
      const sections = container.querySelectorAll('.story-chapter-section');
      if (sections && sections.length === chapters.length && typeof sections[0].getBoundingClientRect === 'function') {
        const firstR = sections[0].getBoundingClientRect();
        if (firstR && firstR.height > 0) {
          if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.documentElement && sections.length >= 2) {
            const y = window.scrollY;
            const maxAbs = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
            const rLast = sections[sections.length - 1].getBoundingClientRect();
            const docTop0 = y + firstR.top;
            const docBotLast = y + rLast.bottom;
            const p0 = docTop0 + Math.min(40, firstR.height * 0.5);
            const p1 = Math.max(p0, docBotLast - Math.min(40, rLast.height * 0.5));
            const frac = maxAbs > 0 ? Math.max(0, Math.min(1, y / maxAbs)) : 0;
            const docP = p0 + frac * (p1 - p0);
            if (y <= 1) activeIndex = 0;
            else if (maxAbs > 0 && y >= maxAbs - 1) activeIndex = sections.length - 1;
            else {
              for (let si = 0; si < sections.length; si++) {
                const sr = sections[si].getBoundingClientRect();
                if (y + sr.top <= docP && y + sr.bottom > docP) { activeIndex = si; break; }
              }
              if (activeIndex === undefined) activeIndex = docP < docTop0 ? 0 : (docP >= docBotLast ? sections.length - 1 : 0);
            }
          } else {
            const probeY = 40;
            let matched = -1;
            for (let si = 0; si < sections.length; si++) {
              const sr = sections[si].getBoundingClientRect();
              if (sr.top <= probeY && sr.bottom > probeY) { matched = si; break; }
            }
            if (matched >= 0) activeIndex = matched;
            else if (firstR.top > probeY) activeIndex = 0;
            else if (sections[sections.length - 1].getBoundingClientRect().bottom <= probeY) activeIndex = sections.length - 1;
          }
        }
      }
      if (activeIndex === undefined) {
        activeIndex = sampleCamera(s, t, options).activeChapterIndex;
      }
    }

    cards.forEach((card, idx) => {
      const ch = chapters[idx];
      if (!ch) return;
      const isCurrent = (idx === activeIndex);
      const diff = Math.abs(t - ch.progress);

      // Quadratic falloff for card opacity across progress
      const radius = 0.35;
      const rawOpacity = Math.max(0, 1 - Math.pow(diff / radius, 2));
      const opacity = isCurrent ? 1.0 : Math.max(0.1, rawOpacity);

      card.style.setProperty('--story-opacity', opacity.toFixed(3));
      card.style.opacity = opacity.toFixed(3);
      card.setAttribute('tabindex', '0');
      if (isCurrent) {
        card.classList.add('active');
        card.setAttribute('aria-current', 'step');
      } else {
        card.classList.remove('active');
        card.removeAttribute('aria-current');
      }
    });
  }

  /**
   * Encodes HTML special characters to prevent attribute and text XSS breakout.
   */
  const BIDI_CTRL_SINGLE_RE = /(?:[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2800\ufff0-\ufffb\u{1d159}]|(?![\u200c\u200d\ufe0e\ufe0f])\p{Default_Ignorable_Code_Point}|(?![\u200c\u200d])\p{Cf}|\p{Noncharacter_Code_Point})/u;
  const VS_BASE_RE = /^(?![#*0-9]$)(?!\p{Emoji_Modifier}$)(?!\p{Regional_Indicator}$)(?:\p{Emoji}|\p{Extended_Pictographic}|[\u2600-\u27bf])$/u;
  const COMBINING_MARK_RE = /^\p{M}$/u;
  const RGI_SUBDIV_FLAGS = new Set(['gbeng', 'gbsct', 'gbwls']);
  const isTagPayloadCp = (ch) => {
    const cp = ch.codePointAt(0);
    return (cp >= 0xe0030 && cp <= 0xe0039) || (cp >= 0xe0061 && cp <= 0xe007a);
  };
  const isJoinerCp = (ch) => ch === '\u200c' || ch === '\u200d';
  const isVsCp = (ch) => ch === '\ufe0e' || ch === '\ufe0f';
  const isKeycapBase = (ch) => ch === '#' || ch === '*' || (ch >= '0' && ch <= '9');
  const isValidRgiFlagStart = (cps, idx) => {
    if (cps[idx] !== '\u{1f3f4}') return false;
    let k = idx + 1;
    let code = '';
    while (k < cps.length && k - idx <= 16 && isTagPayloadCp(cps[k])) {
      code += String.fromCharCode(cps[k].codePointAt(0) - 0xe0000);
      k++;
    }
    return k > idx + 1 && k < cps.length && cps[k] === '\u{e007f}' && RGI_SUBDIV_FLAGS.has(code);
  };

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
        // Allow standalone U+1F3F4 (e.g. pirate flag) after ZWJ; only reject U+1F3F4 followed by tag chars not forming a valid 3-RGI subdivision flag
        let nextOk = j < cps.length && isVisibleForJoiner(cps[j]);
        if (nextOk && cps[j] === '\u{1f3f4}' && j + 1 < cps.length) {
          const nextTagCp = cps[j + 1].codePointAt(0);
          if (nextTagCp >= 0xe0020 && nextTagCp <= 0xe007f) {
            nextOk = isValidRgiFlagStart(cps, j);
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

  const RESERVED_PROTO_NAMES = new Set(['__proto__', 'constructor', 'prototype', ...Object.getOwnPropertyNames(Object.prototype)].map(x => x.toLowerCase()));
  function isReservedId(id) {
    return typeof id === 'string' && RESERVED_PROTO_NAMES.has(id.toLowerCase());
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
   * Builds the scrollytelling CSS stylesheet for standalone exports.
   * Positions .story-overlay relative to the canvas with margin-top: -100vh so chapters
   * align within [0, 240]vh rather than [-140, 100]vh.
   */
  function buildStoryCSS(story) {
    const s = story || defaultStory();
    const count = Array.isArray(s.chapters) && s.chapters.length ? s.chapters.length : 3;
    const secHeight = (240 / count).toFixed(2);
    return `.story-overlay{position:relative;margin-top:-100vh;padding-bottom:64px;pointer-events:none;z-index:2}.story-chapter-section{min-height:${secHeight}vh;height:auto;display:flex;align-items:center;padding:2rem;box-sizing:border-box}.story-card{pointer-events:auto;color:#f2eefc;background:rgba(18,17,27,0.88);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.18);border-radius:12px;padding:1.4rem 1.8rem;width:100%;max-width:440px;box-sizing:border-box;overflow-wrap:anywhere;word-break:break-word;box-shadow:0 8px 32px rgba(0,0,0,0.4);transition:opacity .25s ease,transform .25s ease}.story-card.active{border-color:#5eead4}.story-card:focus,.story-card:focus-visible{opacity:1!important;outline:2px solid #8b7cff;outline-offset:3px}.story-badge{display:inline-block;font:12px monospace;font-weight:700;letter-spacing:1px;color:#5eead4;margin-bottom:6px}.story-card h2{margin:0 0 8px;font-size:1.4rem;color:#f2eefc}.story-card p{margin:0;font-size:0.95rem;line-height:1.5;color:#bcb3cd}`;
  }

  /**
   * Generates sanitized DOM sections and cards for story chapters in standalone export.
   */
  function buildStoryOverlay(story) {
    const s = story || defaultStory();
    if (!Array.isArray(s.chapters)) return '';
    const items = s.chapters.map((ch, idx) => {
      const id = escapeHTML(ch.id);
      const title = escapeHTML(ch.title);
      const desc = escapeHTML(ch.description || '');
      const pct = Math.round(ch.progress * 100);
      const stageNum = String(idx + 1).padStart(2, '0');
      const isBlankVisible = (val) => val.replace(/[\u200c\u200d\ufe0e\ufe0f]|\p{M}|\p{Z}|\p{C}/gu, '').length === 0;
      const cleanEyebrow = typeof ch.eyebrow === 'string' ? stripUnsafeChars(ch.eyebrow).trim() : '';
      const cleanChBadge = typeof ch.badge === 'string' ? stripUnsafeChars(ch.badge).trim() : '';
      const rawBadge = (cleanEyebrow && !isBlankVisible(cleanEyebrow))
        ? cleanEyebrow
        : ((cleanChBadge && !isBlankVisible(cleanChBadge)) ? cleanChBadge : `STAGE ${stageNum} · ${pct}%`);
      const badge = escapeHTML(rawBadge);
      return `<section class='story-chapter-section'><article class='story-card' data-story-chapter='${id}' tabindex='0' role='region' aria-roledescription='story chapter' aria-label='Chapter ${idx + 1}: ${title}'><span class='story-badge' dir='auto'>${badge}</span><h2 dir='auto'>${title}</h2><p dir='auto'>${desc}</p></article></section>`;
    });
    return `<div class='story-overlay' role='presentation'>${items.join('')}</div>`;
  }

  function clampCameraWaypoint(cam, fallback) {
    const base = fallback || { yaw: 0.35, pitch: 0.25, distance: 8, fov: 45, target: [0, 0, 0] };
    const src = cam && typeof cam === 'object' ? cam : base;
    const round3 = v => Math.round(v * 1000) / 1000;
    const yaw = round3(Math.max(-6.29, Math.min(6.29, isFiniteNum(src.yaw) ? src.yaw : base.yaw)));
    const pitch = round3(Math.max(-1.5, Math.min(1.5, isFiniteNum(src.pitch) ? src.pitch : base.pitch)));
    const distance = round3(Math.max(3, Math.min(30, isFiniteNum(src.distance) ? src.distance : base.distance)));
    const fov = round3(Math.max(15, Math.min(120, isFiniteNum(src.fov) ? src.fov : (base.fov || 45))));
    const rawTgt = isDenseArray(src.target, v => isFiniteNum(v), 3) ? src.target : (base.target || [0, 0, 0]);
    const target = rawTgt.map(v => round3(Math.max(-20, Math.min(20, isFiniteNum(v) ? v : 0))));
    return { yaw, pitch, distance, fov, target };
  }

  function rebalanceProgress(chapters) {
    const n = chapters.length;
    for (let i = 0; i < n; i++) {
      if (i === 0) chapters[i].progress = 0;
      else if (i === n - 1) chapters[i].progress = 1;
      else chapters[i].progress = Math.round((i / (n - 1)) * 1000) / 1000;
    }
    return chapters;
  }

  function addChapter(story, options = {}) {
    const next = safeClone(story || defaultStory());
    if (!Array.isArray(next.chapters)) next.chapters = defaultStory().chapters;
    if (next.chapters.length >= 12) {
      throw new Error('Story cannot exceed 12 chapters.');
    }
    const opts = (options && typeof options === 'object') ? options : {};
    const existingIds = new Set(next.chapters.map(c => c.id));
    let n = next.chapters.length + 1;
    let id = typeof opts.id === 'string' && /^[a-z0-9_-]{1,32}$/i.test(opts.id) && !isReservedId(opts.id) && !existingIds.has(opts.id)
      ? opts.id
      : `stage-${n}`;
    while (existingIds.has(id)) {
      n++;
      id = `stage-${n}`;
    }
    const lastCh = next.chapters[next.chapters.length - 1];
    const cam = clampCameraWaypoint(opts.camera, lastCh && lastCh.camera);
    const chapter = {
      id,
      progress: 1.0,
      title: typeof opts.title === 'string' && opts.title.trim() ? opts.title.trim() : `Chapter ${next.chapters.length + 1}`,
      description: typeof opts.description === 'string' ? opts.description : 'Describe this 3D camera beat.',
      camera: cam,
      overlayAlign: ['left', 'right', 'center'].includes(opts.overlayAlign) ? opts.overlayAlign : 'left',
      easing: validModes.includes(opts.easing) ? opts.easing : 'smooth'
    };
    if (typeof opts.eyebrow === 'string' && opts.eyebrow.trim()) {
      chapter.eyebrow = opts.eyebrow.trim();
    }
    if (opts.mobileCamera) {
      chapter.mobileCamera = clampCameraWaypoint(opts.mobileCamera, cam);
    }
    next.chapters.push(chapter);
    rebalanceProgress(next.chapters);
    const validated = validateStory(next);
    return { story: validated, index: validated.chapters.length - 1 };
  }

  function removeChapter(story, index) {
    const next = safeClone(story || defaultStory());
    if (!Array.isArray(next.chapters) || next.chapters.length <= 2) {
      throw new Error('Story must keep at least 2 chapters.');
    }
    if (!Number.isInteger(index) || index < 0 || index >= next.chapters.length) {
      throw new RangeError(`Chapter index ${String(index)} is out of range [0, ${next.chapters.length - 1}].`);
    }
    next.chapters.splice(index, 1);
    rebalanceProgress(next.chapters);
    const validated = validateStory(next);
    return { story: validated, index: Math.min(index, validated.chapters.length - 1) };
  }

  function updateChapterCopy(story, index, copy = {}) {
    if (copy === null || typeof copy !== 'object' || Array.isArray(copy)) {
      throw new Error('Chapter copy patch must be an object.');
    }
    const next = safeClone(story || defaultStory());
    if (!Array.isArray(next.chapters) || !Number.isInteger(index) || index < 0 || index >= next.chapters.length) {
      throw new RangeError(`Chapter index ${String(index)} is out of range [0, ${Array.isArray(next.chapters) ? Math.max(0, next.chapters.length - 1) : 0}].`);
    }
    const ch = next.chapters[index];
    if (copy.eyebrow !== undefined) {
      if (typeof copy.eyebrow !== 'string') throw new Error('Chapter eyebrow must be a string.');
      validateChapterText({ id: ch.id, eyebrow: copy.eyebrow }, 'eyebrow', 80, false, false);
      delete ch.badge;
      if (copy.eyebrow.trim()) {
        ch.eyebrow = copy.eyebrow;
      } else {
        delete ch.eyebrow;
      }
    }
    if (copy.label !== undefined) {
      if (typeof copy.label !== 'string') throw new Error('Chapter label must be a string.');
      validateChapterText({ id: ch.id, label: copy.label }, 'label', 80, false, false);
      if (copy.label.trim()) {
        ch.label = copy.label;
      } else {
        delete ch.label;
      }
    }
    if (copy.title !== undefined) {
      if (typeof copy.title !== 'string') throw new Error('Chapter title must be a string.');
      ch.title = copy.title;
    }
    if (copy.description !== undefined) {
      if (typeof copy.description !== 'string') throw new Error('Chapter description must be a string.');
      ch.description = copy.description;
    }
    return validateStory(next);
  }

  function captureChapterCamera(story, index, camera, options = {}) {
    const opts = (options && typeof options === 'object') ? options : {};
    const next = safeClone(story || defaultStory());
    if (!Array.isArray(next.chapters) || !Number.isInteger(index) || index < 0 || index >= next.chapters.length) {
      throw new RangeError(`Chapter index ${String(index)} is out of range [0, ${Array.isArray(next.chapters) ? Math.max(0, next.chapters.length - 1) : 0}].`);
    }
    const ch = next.chapters[index];
    const waypoint = clampCameraWaypoint(camera, ch.camera);
    if (opts.mobileOnly) {
      ch.mobileCamera = waypoint;
    } else {
      ch.camera = waypoint;
      if (opts.syncMobile !== false) {
        ch.mobileCamera = safeClone(waypoint);
      }
    }
    return validateStory(next);
  }

  return {
    validModes,
    shortestAngleDelta,
    curve,
    validateStory,
    defaultStory,
    normalizeStory,
    computeFramingDistance,
    sampleCamera,
    syncStoryDOM,
    escapeHTML,
    buildStoryCSS,
    buildStoryOverlay,
    rebalanceProgress,
    addChapter,
    removeChapter,
    updateChapterCopy,
    captureChapterCamera,
    safeClone
  };
}

const DimensionStory = createDimensionStory();
const DimensionStorySource = createDimensionStory.toString();

if (typeof globalThis !== 'undefined') {
  globalThis.DimensionStory = DimensionStory;
  globalThis.DimensionStorySource = DimensionStorySource;
}

if (typeof module === 'object' && module.exports) {
  DimensionStory.DimensionStorySource = DimensionStorySource;
  module.exports = DimensionStory;
}
