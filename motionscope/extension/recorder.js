/* MotionScope modular signals recorder engine.
 * Captures visible rAF frame intervals, feature-detected LoAF, ScrollTimeline,
 * dynamic DPR via matchMedia, and passive interaction markers.
 *
 * STRICT ZERO-PII AND ZERO-NETWORK INVARIANTS:
 * - No typed keys or form input values.
 * - LoAF script URLs stripped of query parameters and hash fragments.
 * - Pointer targets record lowercased tag names only.
 * - Zero external network calls (no fetch, XHR, WebSocket, sendBeacon).
 */

export const SCHEMA_VERSION = 1;
export const MAX_FRAMES = 18000;
export const MAX_EVENTS = 3000;
export const MAX_ANIMATIONS = 1000;
export const MAX_MS = 120000;

export function round(n, decimals = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(n * factor) / factor;
}

/**
 * Extracts sanitized tag name from element (strictly lowercased, stripped of IDs, classes, text, or values).
 */
export function targetName(el) {
  if (!el || typeof el !== 'object') return 'element';
  const tag = el.tagName || el.nodeName;
  if (typeof tag !== 'string' || !tag) return 'element';
  return tag.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'element';
}

/**
 * Strips query parameters (?.*) and hash fragments (#.*) from script URLs to prevent leaking auth tokens or user PII.
 */
export function sanitizeScriptUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return '';
  const noQuery = rawUrl.split('?')[0].split('#')[0];
  const clean = noQuery.replace(/[\x00-\x1F\x7F\u200B-\u200D\uFEFF]/g, '').trim();
  if (/^(data|blob|javascript|vbscript):/i.test(clean)) {
    return 'inline-script';
  }
  return clean.slice(0, 512);
}

/**
 * Strips query parameters, hash fragments, and sensitive DOM element IDs from LoAF script/callback invokers.
 */
export function sanitizeInvoker(rawInvoker) {
  if (typeof rawInvoker !== 'string' || !rawInvoker) return 'script';
  let str = rawInvoker.replace(/[\x00-\x1F\x7F\u200B-\u200D\uFEFF]/g, '').trim();
  if (!str) return 'script';

  // 1. Strip query parameters (?...)
  str = str.split('?')[0].trim();

  // 2. Inline / data / blob scripts
  if (/^(data|blob|javascript|vbscript):/i.test(str)) {
    return 'inline-script';
  }

  // 3. URLs with protocol or script paths: strip hash fragment completely
  if (str.includes('://') || /^\.?\//.test(str) || /\.(js|mjs|cjs|ts|wasm|html)($|\?|#)/i.test(str)) {
    str = str.split('#')[0].trim();
    return str.slice(0, 100) || 'script';
  }

  // 4. DOM event listener invokers: e.g. "BUTTON#secret-id.onclick" -> "BUTTON.onclick"
  if (str.includes('#')) {
    str = str.replace(/#[^.]*(\.[a-zA-Z0-9_-]+)$/, '$1');
    str = str.replace(/#[^.]*$/, '');
    if (str.startsWith('.')) {
      str = 'element' + str;
    }
    if (!str) {
      str = 'element';
    }
  }

  if (str.includes('#')) {
    str = str.split('#')[0].trim();
  }

  return str.slice(0, 100) || 'script';
}

/**
 * Sanitizes a Long Animation Frame (LoAF) performance entry into a defensive, PII-free record.
 */
export function sanitizeLoafEntry(entry, origin = 0) {
  if (!entry || typeof entry !== 'object') return null;
  const time = Math.max(0, round(entry.startTime - origin));
  const duration = Math.max(0, round(entry.duration));
  const loaf = {
    kind: 'loaf',
    time,
    duration
  };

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
}

/**
 * Inspects an animation timeline safely, feature-detecting ScrollTimeline and ViewTimeline without throwing on CSSUnitValues.
 */
export function extractScrollTimeline(anim, env = globalThis) {
  if (!anim || typeof anim !== 'object') return { timeline: 'document', axis: null, progress: null };
  const tl = anim.timeline;
  const doc = env.document;
  if (!tl || tl === doc?.timeline) {
    return { timeline: 'document', axis: null, progress: null };
  }

  let timeline = 'document';
  let axis = null;
  let source = null;

  try {
    const isScroll = (typeof env.ScrollTimeline !== 'undefined' && tl instanceof env.ScrollTimeline) ||
      (tl.source && tl.axis !== undefined && !tl.subject);
    const isView = (typeof env.ViewTimeline !== 'undefined' && tl instanceof env.ViewTimeline) ||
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
      if (typeof ct === 'object' && Number.isFinite(ct.value)) {
        progress = round(ct.value);
      } else if (typeof ct === 'number' && Number.isFinite(ct)) {
        progress = round(ct);
      }
    }
  } catch {}

  return { timeline, axis, source, progress };
}

/**
 * Feature-detects available browser motion and signal APIs.
 */
export function detectSignalsSupport(env = globalThis) {
  const perfObs = env.PerformanceObserver;
  const supportedTypes = Array.isArray(perfObs?.supportedEntryTypes) ? perfObs.supportedEntryTypes : [];
  const doc = env.document;
  const win = env.window || env;
  return {
    longtask: supportedTypes.includes('longtask'),
    loaf: supportedTypes.includes('long-animation-frame'),
    'long-animation-frame': supportedTypes.includes('long-animation-frame'),
    'layout-shift': supportedTypes.includes('layout-shift'),
    event: supportedTypes.includes('event'),
    animations: typeof doc?.getAnimations === 'function',
    scrollTimeline: typeof win?.ScrollTimeline !== 'undefined' || 'ScrollTimeline' in win,
    viewTimeline: typeof win?.ViewTimeline !== 'undefined' || 'ViewTimeline' in win,
    matchMedia: typeof win?.matchMedia === 'function',
    visualViewport: typeof win?.visualViewport !== 'undefined'
  };
}

/**
 * Core MotionScope Recorder class.
 */
export class MotionScopeRecorder {
  constructor(options = {}) {
    this.env = options.env || globalThis;
    this.maxFrames = options.maxFrames || MAX_FRAMES;
    this.maxEvents = options.maxEvents || MAX_EVENTS;
    this.maxAnimations = options.maxAnimations || MAX_ANIMATIONS;
    this.maxMs = options.maxMs || MAX_MS;
    this.sampleIntervalMs = options.sampleIntervalMs || 100;

    this.active = false;
    this.origin = 0;
    this.last = null;
    this.raf = 0;
    this.timeout = 0;
    this.observers = [];
    this.removers = [];
    this.known = new WeakMap();
    this.nextAnimation = 0;
    this.live = new Map();
    this.lastScan = -Infinity;
    this.currentDpr = 1;
    this.mediaQueryCleanup = null;
    this.overheadTotalMs = 0;
    this.overheadMaxMs = 0;
    this.overheadSampleCount = 0;
    this.overheadSamples = [];

    this.data = this.createEmptyData();
  }

  createEmptyData() {
    const win = this.env.window || this.env;
    const doc = this.env.document;
    const originUrl = win.location?.origin;
    const page = !originUrl || originUrl === 'null' ? 'local file' : originUrl;
    const dpr = typeof win.devicePixelRatio === 'number' && Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0 ? win.devicePixelRatio : 1;
    this.currentDpr = round(dpr);

    return {
      schemaVersion: SCHEMA_VERSION,
      recordedAt: new Date().toISOString(),
      page,
      durationMs: 0,
      viewport: {
        width: typeof win.innerWidth === 'number' ? win.innerWidth : 1440,
        height: typeof win.innerHeight === 'number' ? win.innerHeight : 900,
        dpr: this.currentDpr
      },
      frames: [],
      events: [],
      animations: [],
      support: detectSignalsSupport(this.env),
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
    };
  }

  now() {
    const perf = this.env.performance;
    return round((perf ? perf.now() : Date.now()) - this.origin);
  }

  emit(kind, detail = {}, time = this.now()) {
    if (!this.active || time < 0) return;
    if (this.data.events.length >= this.maxEvents) {
      this.data.truncated = true;
      return;
    }
    this.data.events.push({ kind, time: round(time), ...detail });
  }

  listen(obj, event, fn, options) {
    if (!obj || typeof obj.addEventListener !== 'function') return;
    obj.addEventListener(event, fn, options);
    this.removers.push(() => {
      try { obj.removeEventListener(event, fn, options); } catch {}
    });
  }

  observe(type, handler, observeOptions = {}) {
    const PerfObs = this.env.PerformanceObserver;
    if (!PerfObs) {
      this.data.support[type] = false;
      return;
    }
    try {
      if (Array.isArray(PerfObs.supportedEntryTypes) && !PerfObs.supportedEntryTypes.includes(type)) {
        this.data.support[type] = false;
        return;
      }
      const o = new PerfObs(list => {
        for (const e of list.getEntries()) {
          if (e.startTime >= this.origin) handler(e);
        }
      });
      o.observe({ type, buffered: false, ...observeOptions });
      this.observers.push({ o, handler });
      this.data.support[type] = true;
    } catch {
      this.data.support[type] = false;
    }
  }

  setupDprObserver() {
    const win = this.env.window || this.env;
    if (typeof win.matchMedia !== 'function') return;

    const arm = () => {
      if (!this.active) return;
      const dpr = typeof win.devicePixelRatio === 'number' && Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0 ? win.devicePixelRatio : 1;
      this.currentDpr = round(dpr);
      const mq = win.matchMedia(`(resolution: ${this.currentDpr}dppx)`);

      const onChange = () => {
        if (!this.active) return;
        const newDpr = typeof win.devicePixelRatio === 'number' && Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0 ? win.devicePixelRatio : 1;
        const roundedDpr = round(newDpr);
        if (roundedDpr !== this.currentDpr && roundedDpr >= 0.1 && roundedDpr <= 10) {
          this.currentDpr = roundedDpr;
          this.data.viewport.dpr = roundedDpr;
          this.emit('dpr', {
            dpr: roundedDpr,
            width: typeof win.innerWidth === 'number' ? win.innerWidth : this.data.viewport.width,
            height: typeof win.innerHeight === 'number' ? win.innerHeight : this.data.viewport.height
          });
        }
        cleanup();
        arm();
      };

      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onChange);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(onChange);
      }

      const cleanup = () => {
        try {
          if (typeof mq.removeEventListener === 'function') {
            mq.removeEventListener('change', onChange);
          } else if (typeof mq.removeListener === 'function') {
            mq.removeListener(onChange);
          }
        } catch {}
      };
      this.mediaQueryCleanup = cleanup;
      this.removers.push(cleanup);
    };

    arm();
  }

  sampleAnimations(t) {
    const doc = this.env.document;
    if (typeof doc?.getAnimations !== 'function') return;
    let list;
    try {
      list = doc.getAnimations();
    } catch {
      return;
    }
    if (!Array.isArray(list)) return;

    const seen = new Set();
    const cappedList = list.slice(0, 250);

    for (const a of cappedList) {
      let id = this.known.get(a);
      if (id === undefined) {
        if (this.data.animations.length >= this.maxAnimations) {
          this.data.truncated = true;
          continue;
        }
        id = this.nextAnimation++;
        this.known.set(a, id);

        const timing = a.effect?.getTiming?.() || {};
        const { timeline, axis, source, progress } = extractScrollTimeline(a, this.env);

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

        this.data.animations.push(item);
        this.live.set(id, item);
      }

      seen.add(id);
      const item = this.live.get(id);
      if (item) {
        item.state = typeof a.playState === 'string' ? a.playState : 'running';
        if (a.playState === 'finished' || a.playState === 'idle') {
          item.end = round(t);
          this.live.delete(id);
        }
      }
    }

    for (const [id, item] of this.live) {
      if (!seen.has(id)) {
        item.end = round(t);
        this.live.delete(id);
      }
    }

    if (list.length > 250) this.data.truncated = true;
  }

  start() {
    if (this.active) return { ok: false, error: 'A recording is already running.' };
    const perf = this.env.performance;
    this.origin = perf ? perf.now() : Date.now();
    this.active = true;
    this.last = null;
    this.observers = [];
    this.removers = [];
    this.known = new WeakMap();
    this.nextAnimation = 0;
    this.live = new Map();
    this.lastScan = -Infinity;
    this.overheadTotalMs = 0;
    this.overheadMaxMs = 0;
    this.overheadSampleCount = 0;
    this.overheadSamples = [];
    this.data = this.createEmptyData();

    const win = this.env.window || this.env;
    const doc = this.env.document;

    // 1. Long Animation Frames (LoAF) observer (feature-detected)
    this.observe('long-animation-frame', e => {
      const loaf = sanitizeLoafEntry(e, this.origin);
      if (loaf) {
        if (this.data.events.length >= this.maxEvents) {
          this.data.truncated = true;
          return;
        }
        this.data.events.push(loaf);
      }
    });

    // 2. Fallback longtask observer
    this.observe('longtask', e => {
      this.emit('longtask', { duration: round(e.duration) }, e.startTime - this.origin);
    });

    // 3. Layout Shift observer
    this.observe('layout-shift', e => {
      this.emit('layout-shift', {
        value: round(e.value * 1000000) / 1000000,
        hadRecentInput: Boolean(e.hadRecentInput)
      }, e.startTime - this.origin);
    });

    // 4. Event timing observer
    this.observe('event', e => {
      const detail = {
        name: typeof e.name === 'string' ? e.name.slice(0, 64) : 'event',
        duration: round(e.duration)
      };
      if (Number.isFinite(e.processingStart) && Number.isFinite(e.startTime)) {
        detail.inputDelay = round(Math.max(0, e.processingStart - e.startTime));
      }
      this.emit('event-timing', detail, e.startTime - this.origin);
    }, { durationThreshold: 16 });

    // 5. Scroll listener (throttled 180 ms)
    let lastScroll = -Infinity;
    this.listen(doc, 'scroll', () => {
      const t = this.now();
      if (t - lastScroll > 180) {
        this.emit('scroll', {
          x: typeof win.scrollX === 'number' ? round(win.scrollX) : 0,
          y: typeof win.scrollY === 'number' ? round(win.scrollY) : 0
        }, t);
        lastScroll = t;
      }
    }, { capture: true, passive: true });

    // 6. Pointer listener (sanitized tag only, zero user content)
    this.listen(doc, 'pointerdown', e => {
      this.emit('pointer', { target: targetName(e.target) });
    }, { capture: true, passive: true });

    // 7. Keyboard listener (strictly anonymized, zero keys or typed values)
    this.listen(doc, 'keydown', () => {
      this.emit('keyboard');
    }, { capture: true, passive: true });

    // 8. Visibility change listener (resets last frame to prevent gap pollution)
    this.listen(doc, 'visibilitychange', () => {
      this.last = null;
      this.emit('visibility', { state: doc.visibilityState || 'visible' });
    });

    // 9. Resize listener
    this.listen(win, 'resize', () => {
      const dpr = typeof win.devicePixelRatio === 'number' && Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0 ? win.devicePixelRatio : 1;
      this.emit('resize', {
        width: typeof win.innerWidth === 'number' ? win.innerWidth : 1440,
        height: typeof win.innerHeight === 'number' ? win.innerHeight : 900,
        dpr: round(dpr)
      });
    }, { passive: true });

    // 10. Dynamic DPR observer via matchMedia
    this.setupDprObserver();

    // 11. Visual Viewport observer if supported (throttled)
    if (win.visualViewport && typeof win.visualViewport.addEventListener === 'function') {
      let lastVp = -Infinity;
      const onVpResize = () => {
        const t = this.now();
        if (t - lastVp > 200) {
          const dpr = typeof win.devicePixelRatio === 'number' && Number.isFinite(win.devicePixelRatio) ? win.devicePixelRatio : 1;
          this.emit('dpr', {
            dpr: round(dpr),
            width: round(win.visualViewport.width || win.innerWidth),
            height: round(win.visualViewport.height || win.innerHeight),
            scale: round(win.visualViewport.scale || 1)
          }, t);
          lastVp = t;
        }
      };
      this.listen(win.visualViewport, 'resize', onVpResize, { passive: true });
    }

    // 12. Main rAF loop with visible frame intervals and hidden tab protection
    const tick = ts => {
      if (!this.active) return;
      if (!doc?.hidden) {
        const t0 = perf ? perf.now() : 0;
        const t = ts - this.origin;
        if (this.last !== null && ts >= this.last && this.data.frames.length < this.maxFrames) {
          this.data.frames.push({
            time: round(Math.max(0, t)),
            dt: round(ts - this.last)
          });
        } else if (this.data.frames.length >= this.maxFrames) {
          this.data.truncated = true;
        }
        this.last = ts;

        if (t - this.lastScan >= this.sampleIntervalMs) {
          this.sampleAnimations(t);
          this.lastScan = t;
        }
        if (perf) {
          const workMs = Math.max(0, perf.now() - t0);
          this.overheadTotalMs += workMs;
          this.overheadSampleCount++;
          if (workMs > this.overheadMaxMs) this.overheadMaxMs = workMs;
          if (this.overheadSamples.length < this.maxFrames) this.overheadSamples.push(workMs);
        }
      } else {
        this.last = null;
      }
      this.raf = win.requestAnimationFrame ? win.requestAnimationFrame(tick) : setTimeout(() => tick(perf ? perf.now() : Date.now()), 16);
    };

    this.raf = win.requestAnimationFrame ? win.requestAnimationFrame(tick) : setTimeout(() => tick(perf ? perf.now() : Date.now()), 16);

    // 13. Auto-stop at MAX_MS limit
    this.timeout = setTimeout(() => this.stop('time-limit'), this.maxMs);

    this.emit('record-start');
    return { ok: true };
  }

  stop(reason = 'user') {
    if (!this.active) return { ok: true, report: this.data };

    for (const { o, handler } of this.observers) {
      try {
        for (const e of o.takeRecords()) {
          if (e.startTime >= this.origin) handler(e);
        }
        o.disconnect();
      } catch {}
    }
    this.observers = [];

    this.active = false;
    const win = this.env.window || this.env;
    if (win.cancelAnimationFrame && typeof this.raf === 'number') {
      win.cancelAnimationFrame(this.raf);
    } else {
      clearTimeout(this.raf);
    }
    clearTimeout(this.timeout);

    for (const remove of this.removers) {
      try { remove(); } catch {}
    }
    this.removers = [];

    const perf = this.env.performance;
    const endNow = perf ? perf.now() : Date.now();
    const rawElapsed = Math.max(0, round(endNow - this.origin));
    const maxCap = Math.min(MAX_MS, this.maxMs);
    if (rawElapsed > maxCap) this.data.truncated = true;
    this.data.durationMs = Math.min(maxCap, rawElapsed);
    this.data.endReason = reason;
    this.data.events.sort((a, b) => a.time - b.time);

    let p95Ms = 0;
    if (this.overheadSamples.length === 1) {
      p95Ms = this.overheadSamples[0];
    } else if (this.overheadSamples.length > 1) {
      const sorted = [...this.overheadSamples].sort((a, b) => a - b);
      const idx = (sorted.length - 1) * 0.95;
      const lo = Math.floor(idx);
      const hi = Math.ceil(idx);
      p95Ms = sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
    }
    const sampleCount = this.overheadSampleCount;
    this.data.overhead = {
      instrumentationMs: round(this.overheadTotalMs, 3),
      avgFrameOverheadMs: sampleCount > 0 ? round(this.overheadTotalMs / sampleCount, 3) : 0,
      p95FrameOverheadMs: round(p95Ms, 3),
      maxFrameOverheadMs: round(this.overheadMaxMs, 3),
      overheadPercent: this.data.durationMs > 0 ? round((this.overheadTotalMs / this.data.durationMs) * 100, 2) : 0,
      sampleCount
    };

    return { ok: true, report: this.data };
  }

  status() {
    const perf = this.env.performance;
    const elapsed = this.active ? round((perf ? perf.now() : Date.now()) - this.origin) : this.data.durationMs;
    return {
      active: !!this.active,
      available: !!this.data.frames.length || !!this.data.events.length,
      elapsed
    };
  }

  getReport() {
    return this.data;
  }
}

/**
 * Creates and returns an isolated recorder instance.
 */
export function createRecorder(options = {}) {
  return new MotionScopeRecorder(options);
}
