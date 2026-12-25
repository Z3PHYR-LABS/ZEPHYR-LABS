/* MotionScope: user-triggered, isolated-world collector. No network access. */
(() => {
  'use strict';
  if (globalThis.__motionScope) return;

  const MAX_FRAMES = 18000, MAX_EVENTS = 3000, MAX_MS = 120000, MAX_ANIMATIONS = 1000;
  let current = null;

  const round = (n, decimals = 2) => {
    if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
    const factor = Math.pow(10, decimals);
    return Math.round(n * factor) / factor;
  };

  const targetName = el => {
    if (!el || typeof el !== 'object') return 'element';
    const tag = el.tagName || el.nodeName;
    if (typeof tag !== 'string' || !tag) return 'element';
    return tag.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'element';
  };

  const stripInvisible = str => str.replace(/[\x00-\x1F\x7F\u200B-\u200D\uFEFF]/g, '');

  const sanitizeScriptUrl = rawUrl => {
    if (typeof rawUrl !== 'string' || !rawUrl) return '';
    const noQuery = rawUrl.split('?')[0].split('#')[0];
    const clean = stripInvisible(noQuery).trim();
    if (/^(data|blob|javascript|vbscript):/i.test(clean)) return 'inline-script';
    return clean.slice(0, 512);
  };

  const sanitizeInvoker = rawInvoker => {
    if (typeof rawInvoker !== 'string' || !rawInvoker) return 'script';
    let str = stripInvisible(rawInvoker).trim();
    if (!str) return 'script';
    str = str.split('?')[0].trim();
    if (/^(data|blob|javascript|vbscript):/i.test(str)) return 'inline-script';
    if (str.includes('://') || /^\.?\//.test(str) || /\.(js|mjs|cjs|ts|wasm|html)($|\?|#)/i.test(str)) {
      str = str.split('#')[0].trim();
      return str.slice(0, 100) || 'script';
    }
    if (str.includes('#')) {
      str = str.replace(/#[^.]*(\.[a-zA-Z0-9_-]+)$/, '$1');
      str = str.replace(/#[^.]*$/, '');
      if (str.startsWith('.')) str = 'element' + str;
      if (!str) str = 'element';
    }
    if (str.includes('#')) str = str.split('#')[0].trim();
    return str.slice(0, 100) || 'script';
  };

  const sanitizeLoafEntry = (entry, origin = 0) => {
    if (!entry || typeof entry !== 'object') return null;
    const time = Math.max(0, round(entry.startTime - origin));
    const duration = Math.min(MAX_MS, Math.max(0, round(entry.duration)));
    const loaf = { kind: 'loaf', time, duration };
    if (Number.isFinite(entry.blockingDuration) && entry.blockingDuration >= 0) {
      loaf.blockingDuration = Math.min(MAX_MS, round(entry.blockingDuration));
    }
    if (Number.isFinite(entry.renderStart) && entry.renderStart > 0) {
      loaf.renderStart = Math.min(MAX_MS, round(Math.max(0, entry.renderStart - origin)));
    }
    if (Number.isFinite(entry.styleAndLayoutStart) && entry.styleAndLayoutStart > 0) {
      loaf.styleAndLayoutStart = Math.min(MAX_MS, round(Math.max(0, entry.styleAndLayoutStart - origin)));
    }
    if (Number.isFinite(entry.firstUIEventTimestamp) && entry.firstUIEventTimestamp > 0) {
      loaf.firstUIEventTimestamp = Math.min(MAX_MS, round(Math.max(0, entry.firstUIEventTimestamp - origin)));
    }
    if (Array.isArray(entry.scripts)) {
      loaf.scripts = entry.scripts.slice(0, 10).map(s => {
        if (!s || typeof s !== 'object') return { invoker: 'script', duration: 0 };
        const item = {
          invoker: sanitizeInvoker(s.invoker),
          invokerType: typeof s.invokerType === 'string' ? s.invokerType.replace(/[\x00-\x1F\x7F]/g, '').slice(0, 64) : 'user-callback',
          sourceURL: sanitizeScriptUrl(s.sourceURL),
          sourceFunctionName: typeof s.sourceFunctionName === 'string' ? s.sourceFunctionName.replace(/[\x00-\x1F\x7F]/g, '').slice(0, 100) : '',
          duration: Number.isFinite(s.duration) && s.duration >= 0 ? Math.min(MAX_MS, round(s.duration)) : 0
        };
        if (Number.isFinite(s.sourceCharPosition) && s.sourceCharPosition >= 0) {
          item.sourceCharPosition = Math.round(s.sourceCharPosition);
        }
        if (Number.isFinite(s.executionStart) && s.executionStart > 0) {
          item.executionStart = Math.min(MAX_MS, round(Math.max(0, s.executionStart - origin)));
        }
        if (Number.isFinite(s.forcedStyleAndLayoutDuration) && s.forcedStyleAndLayoutDuration >= 0) {
          item.forcedStyleAndLayoutDuration = Math.min(MAX_MS, round(s.forcedStyleAndLayoutDuration));
        }
        if (Number.isFinite(s.pauseDuration) && s.pauseDuration >= 0) {
          item.pauseDuration = Math.min(MAX_MS, round(s.pauseDuration));
        }
        return item;
      });
    }
    return loaf;
  };

  const extractScrollTimeline = anim => {
    if (!anim || typeof anim !== 'object') return { timeline: 'document', axis: null, progress: null };
    const tl = anim.timeline;
    if (!tl || tl === document.timeline) return { timeline: 'document', axis: null, progress: null };

    let timeline = 'document';
    let axis = null;
    let source = null;
    try {
      const isScroll = (typeof ScrollTimeline !== 'undefined' && tl instanceof ScrollTimeline) ||
        (tl.source && tl.axis !== undefined && !tl.subject);
      const isView = (typeof ViewTimeline !== 'undefined' && tl instanceof ViewTimeline) ||
        (tl.subject !== undefined);
      if (isView) {
        timeline = 'view';
        axis = typeof tl.axis === 'string' ? tl.axis : 'block';
        source = targetName(tl.subject || tl.source);
      } else if (isScroll) {
        timeline = 'scroll';
        axis = typeof tl.axis === 'string' ? tl.axis : 'block';
        source = targetName(tl.source);
      } else if (tl.source) {
        timeline = 'scroll';
        axis = typeof tl.axis === 'string' ? tl.axis : null;
      }
    } catch {
      timeline = 'scroll';
    }

    let progress = null;
    try {
      const ct = anim.currentTime;
      if (ct != null) {
        if (typeof ct === 'object' && Number.isFinite(ct.value)) progress = round(ct.value);
        else if (typeof ct === 'number' && Number.isFinite(ct)) progress = round(ct);
      }
    } catch {}

    return { timeline, axis, source, progress };
  };

  function detectSupport() {
    const supported = Array.isArray(PerformanceObserver.supportedEntryTypes) ? PerformanceObserver.supportedEntryTypes : [];
    return {
      longtask: supported.includes('longtask'),
      loaf: supported.includes('long-animation-frame'),
      'long-animation-frame': supported.includes('long-animation-frame'),
      'layout-shift': supported.includes('layout-shift'),
      event: supported.includes('event'),
      animations: typeof document.getAnimations === 'function',
      scrollTimeline: typeof ScrollTimeline !== 'undefined' || 'ScrollTimeline' in window,
      viewTimeline: typeof ViewTimeline !== 'undefined' || 'ViewTimeline' in window,
      matchMedia: typeof window.matchMedia === 'function',
      visualViewport: typeof window.visualViewport !== 'undefined'
    };
  }

  function start() {
    if (current?.active) return { ok: false, error: 'A recording is already running.' };
    const origin = performance.now();
    const dpr = typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;

    const s = {
      active: true,
      origin,
      last: null,
      raf: 0,
      timeout: 0,
      observers: [],
      removers: [],
      known: new WeakMap(),
      nextAnimation: 0,
      live: new Map(),
      lastScan: -Infinity,
      currentDpr: round(dpr),
      overheadTotalMs: 0,
      overheadMaxMs: 0,
      overheadSampleCount: 0,
      overheadSamples: [],
      data: {
        schemaVersion: 1,
        recordedAt: new Date().toISOString(),
        page: location.origin === 'null' ? 'local file' : location.origin,
        durationMs: 0,
        viewport: { width: innerWidth, height: innerHeight, dpr: round(dpr) },
        frames: [],
        events: [],
        animations: [],
        support: detectSupport(),
        overhead: {
          instrumentationMs: 0,
          avgFrameOverheadMs: 0,
          p95FrameOverheadMs: 0,
          maxFrameOverheadMs: 0,
          overheadPercent: 0,
          sampleCount: 0
        },
        truncated: false,
        endReason: null
      }
    };
    current = s;

    const now = () => round(performance.now() - origin);
    const emit = (kind, detail = {}, time = now()) => {
      if (!s.active || time < 0) return;
      if (s.data.events.length >= MAX_EVENTS) {
        s.data.truncated = true;
        return;
      }
      s.data.events.push({ kind, time: round(time), ...detail });
    };

    const listen = (obj, event, fn, options) => {
      if (!obj || typeof obj.addEventListener !== 'function') return;
      obj.addEventListener(event, fn, options);
      s.removers.push(() => {
        try { obj.removeEventListener(event, fn, options); } catch {}
      });
    };

    function observe(type, handler, observeOptions = {}) {
      try {
        if (!PerformanceObserver.supportedEntryTypes?.includes(type)) {
          s.data.support[type] = false;
          return;
        }
        const o = new PerformanceObserver(list => {
          for (const e of list.getEntries()) {
            if (e.startTime >= origin) handler(e);
          }
        });
        o.observe({ type, buffered: false, ...observeOptions });
        s.observers.push({ o, handler });
        s.data.support[type] = true;
      } catch {
        s.data.support[type] = false;
      }
    }

    // 1. Long Animation Frames (LoAF)
    observe('long-animation-frame', e => {
      const loaf = sanitizeLoafEntry(e, origin);
      if (loaf) {
        if (s.data.events.length >= MAX_EVENTS) { s.data.truncated = true; return; }
        s.data.events.push(loaf);
      }
    });

    // 2. Fallback long tasks
    observe('longtask', e => emit('longtask', { duration: Math.min(MAX_MS, Math.max(0, round(e.duration))) }, e.startTime - origin));

    // 3. Layout Shifts
    observe('layout-shift', e => emit('layout-shift', {
      value: round(e.value * 1000000) / 1000000,
      hadRecentInput: Boolean(e.hadRecentInput)
    }, e.startTime - origin));

    // 4. Event timing
    observe('event', e => {
      const detail = {
        name: typeof e.name === 'string' ? e.name.slice(0, 64) : 'event',
        duration: Math.min(MAX_MS, Math.max(0, round(e.duration)))
      };
      if (Number.isFinite(e.processingStart) && Number.isFinite(e.startTime)) {
        detail.inputDelay = Math.min(MAX_MS, round(Math.max(0, e.processingStart - e.startTime)));
      }
      emit('event-timing', detail, e.startTime - origin);
    }, { durationThreshold: 16 });

    // 5. Throttled scroll
    let lastScroll = -Infinity;
    listen(document, 'scroll', () => {
      const t = now();
      if (t - lastScroll > 180) {
        emit('scroll', { x: round(scrollX), y: round(scrollY) }, t);
        lastScroll = t;
      }
    }, { capture: true, passive: true });

    // 6. Pointer & Keyboard (zero typed text / values)
    listen(document, 'pointerdown', e => emit('pointer', { target: targetName(e.target) }), { capture: true, passive: true });
    listen(document, 'keydown', () => emit('keyboard'), { capture: true, passive: true });

    // 7. Visibility change
    listen(document, 'visibilitychange', () => {
      s.last = null;
      emit('visibility', { state: document.visibilityState });
    });

    // 8. Window resize
    listen(window, 'resize', () => {
      const liveDpr = typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1;
      emit('resize', { width: innerWidth, height: innerHeight, dpr: round(liveDpr) });
    }, { passive: true });

    // 9. Dynamic DPR observer via matchMedia
    if (typeof window.matchMedia === 'function') {
      const armDpr = () => {
        if (!s.active) return;
        const cur = typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1;
        s.currentDpr = round(cur);
        const mq = window.matchMedia(`(resolution: ${s.currentDpr}dppx)`);
        const onDprChange = () => {
          if (!s.active) return;
          const next = typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1;
          const roundedNext = round(next);
          if (roundedNext !== s.currentDpr && roundedNext >= 0.1 && roundedNext <= 10) {
            s.currentDpr = roundedNext;
            s.data.viewport.dpr = roundedNext;
            emit('dpr', { dpr: roundedNext, width: innerWidth, height: innerHeight });
          }
          cleanup();
          armDpr();
        };
        if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onDprChange);
        else if (typeof mq.addListener === 'function') mq.addListener(onDprChange);
        const cleanup = () => {
          try {
            if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onDprChange);
            else if (typeof mq.removeListener === 'function') mq.removeListener(onDprChange);
          } catch {}
        };
        s.removers.push(cleanup);
      };
      armDpr();
    }

    // 10. Visual Viewport listener
    if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
      let lastVp = -Infinity;
      listen(window.visualViewport, 'resize', () => {
        const t = now();
        if (t - lastVp > 200) {
          const liveDpr = typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1;
          emit('dpr', {
            dpr: round(liveDpr),
            width: round(window.visualViewport.width || innerWidth),
            height: round(window.visualViewport.height || innerHeight),
            scale: round(window.visualViewport.scale || 1)
          }, t);
          lastVp = t;
        }
      }, { passive: true });
    }

    // 11. Sample animations with ScrollTimeline protection
    function sampleAnimations(t) {
      if (typeof document.getAnimations !== 'function') return;
      let list;
      try { list = document.getAnimations(); } catch { return; }
      if (!Array.isArray(list)) return;

      const seen = new Set();
      for (const a of list.slice(0, 250)) {
        let id = s.known.get(a);
        if (id === undefined) {
          if (s.data.animations.length >= MAX_ANIMATIONS) { s.data.truncated = true; continue; }
          id = s.nextAnimation++;
          s.known.set(a, id);

          const timing = a.effect?.getTiming?.() || {};
          const { timeline, axis, source, progress } = extractScrollTimeline(a);

          let duration = null;
          if (typeof timing.duration === 'number' && Number.isFinite(timing.duration) && timing.duration >= 0) {
            duration = round(timing.duration);
          }

          const item = {
            id,
            name: String(a.animationName || a.transitionProperty || 'Web Animation').slice(0, 100),
            target: targetName(a.effect?.target),
            start: round(t),
            end: null,
            duration,
            iterations: Number.isFinite(timing.iterations) ? timing.iterations : null,
            easing: typeof timing.easing === 'string' ? timing.easing.slice(0, 100) : null,
            state: typeof a.playState === 'string' ? a.playState : 'running'
          };

          if (timeline && timeline !== 'document') {
            item.timeline = timeline;
            if (axis) item.axis = axis;
            if (source) item.timelineSource = source;
            if (progress != null) item.progress = progress;
          }

          s.data.animations.push(item);
          s.live.set(id, item);
        }

        seen.add(id);
        const item = s.live.get(id);
        if (item) {
          item.state = typeof a.playState === 'string' ? a.playState : 'running';
          if (a.playState === 'finished' || a.playState === 'idle') {
            item.end = round(t);
            s.live.delete(id);
          }
        }
      }

      for (const [id, item] of s.live) {
        if (!seen.has(id)) {
          item.end = round(t);
          s.live.delete(id);
        }
      }
      if (list.length > 250) s.data.truncated = true;
    }

    function tick(ts) {
      if (!s.active) return;
      if (!document.hidden) {
        const t0 = performance.now();
        const t = ts - origin;
        if (s.last !== null && ts >= s.last && s.data.frames.length < MAX_FRAMES) {
          s.data.frames.push({ time: round(Math.max(0, t)), dt: round(ts - s.last) });
        } else if (s.data.frames.length >= MAX_FRAMES) {
          s.data.truncated = true;
        }
        s.last = ts;
        if (t - s.lastScan >= 100) {
          sampleAnimations(t);
          s.lastScan = t;
        }
        const workMs = Math.max(0, performance.now() - t0);
        s.overheadTotalMs += workMs;
        s.overheadSampleCount++;
        if (workMs > s.overheadMaxMs) s.overheadMaxMs = workMs;
        if (s.overheadSamples.length < MAX_FRAMES) s.overheadSamples.push(workMs);
      } else {
        s.last = null;
      }
      s.raf = requestAnimationFrame(tick);
    }

    s.raf = requestAnimationFrame(tick);
    s.timeout = setTimeout(() => finish('time-limit'), MAX_MS);
    emit('record-start');
    return { ok: true };
  }

  function finish(reason = 'user') {
    const s = current;
    if (!s) return { ok: false, error: 'No recording found in this page.' };
    if (s.active) {
      for (const { o, handler } of s.observers) {
        try {
          for (const e of o.takeRecords()) {
            if (e.startTime >= s.origin) handler(e);
          }
          o.disconnect();
        } catch {}
      }
      s.active = false;
      cancelAnimationFrame(s.raf);
      clearTimeout(s.timeout);
      for (const remove of s.removers) {
        try { remove(); } catch {}
      }
      const rawElapsed = Math.max(0, round(performance.now() - s.origin));
      if (rawElapsed > MAX_MS) s.data.truncated = true;
      s.data.durationMs = Math.min(MAX_MS, rawElapsed);
      s.data.endReason = reason;
      s.data.events.sort((a, b) => a.time - b.time);

      let p95Ms = 0;
      if (s.overheadSamples.length === 1) {
        p95Ms = s.overheadSamples[0];
      } else if (s.overheadSamples.length > 1) {
        const sorted = [...s.overheadSamples].sort((a, b) => a - b);
        const idx = (sorted.length - 1) * 0.95;
        const lo = Math.floor(idx);
        const hi = Math.ceil(idx);
        p95Ms = sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
      }
      const sampleCount = s.overheadSampleCount;
      s.data.overhead = {
        instrumentationMs: round(s.overheadTotalMs, 3),
        avgFrameOverheadMs: sampleCount > 0 ? round(s.overheadTotalMs / sampleCount, 3) : 0,
        p95FrameOverheadMs: round(p95Ms, 3),
        maxFrameOverheadMs: round(s.overheadMaxMs, 3),
        overheadPercent: s.data.durationMs > 0 ? round((s.overheadTotalMs / s.data.durationMs) * 100, 2) : 0,
        sampleCount
      };
    }
    return { ok: true, report: s.data };
  }

  globalThis.__motionScope = {
    start,
    stop: () => finish(),
    status: () => ({
      active: !!current?.active,
      available: !!current,
      elapsed: current ? round(current.active ? performance.now() - current.origin : current.data.durationMs) : 0
    })
  };
})();
