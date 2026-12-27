/* MotionScope recording schema migration, defensive boundary validation & chunking.
 * Zero external dependencies. Fully compliant with Manifest V3 CSP and offline constraints.
 */

export const SCHEMA_VERSION = 1;
export const MAX_FRAMES = 18000;
export const MAX_EVENTS = 3000;
export const MAX_ANIMATIONS = 1000;
export const MAX_MS = 120000;
export const MAX_JSON_BYTES = 8000000;

export const ALLOWED_EVENT_KINDS = Object.freeze(new Set([
  'scroll',
  'pointer',
  'keyboard',
  'visibility',
  'resize',
  'longtask',
  'layout-shift',
  'event-timing',
  'record-start',
  'loaf',
  'dpr'
]));

export const ALLOWED_END_REASONS = Object.freeze(new Set([
  'user',
  'time-limit',
  'demo',
  'manual',
  'error'
]));

/**
 * Deep clones an object while stripping prototype pollution vectors (__proto__, constructor, prototype).
 */
export function safeClone(val, depth = 0, maxDepth = 64) {
  if (depth > maxDepth) {
    throw new Error('Maximum clone depth exceeded');
  }
  if (val === null || typeof val !== 'object') {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map(item => safeClone(item, depth + 1, maxDepth));
  }
  const clean = {};
  for (const key of Object.getOwnPropertyNames(val)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    clean[key] = safeClone(val[key], depth + 1, maxDepth);
  }
  return clean;
}

/**
 * Strips dangerous control characters and bounds string length.
 */
export function sanitizeString(val, maxLen = 256) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').slice(0, maxLen);
}

/**
 * Verifies that a URL starts with http://, https://, chrome-extension://, or is 'local file'.
 * Strictly rejects javascript:, data:, vbscript:, and XSS payloads.
 */
export function sanitizeUrl(urlStr) {
  if (typeof urlStr !== 'string') return 'local file';
  const trimmed = urlStr.trim();
  if (
    trimmed === 'local file' ||
    trimmed === 'Synthetic demo · not a measured website' ||
    trimmed === 'Synthetic baseline · unoptimized build'
  ) {
    return trimmed;
  }
  if (/^(javascript|data|vbscript|file):/i.test(trimmed) || /<[^>]*>/i.test(trimmed)) {
    throw new Error(`Unsafe or disallowed URL protocol in MotionScope report: ${trimmed.slice(0, 32)}`);
  }
  if (!/^https?:\/\//i.test(trimmed) && !/^chrome-extension:\/\//i.test(trimmed)) {
    throw new Error(`Invalid URL scheme in MotionScope report: ${trimmed.slice(0, 32)}`);
  }
  return sanitizeString(trimmed, 512);
}

const UNSAFE_SCRIPT_URL_RE = /^(data|blob|javascript|vbscript):/i;
const INVISIBLE_CTRL_RE = /[\x00-\x1F\x7F\u200B-\u200D\uFEFF]/g;

/**
 * Strips query parameters, hash fragments, control/zero-width chars, and redacts data:/blob:/javascript:/vbscript: URLs from LoAF script URLs.
 */
export function sanitizeScriptUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return '';
  const noQuery = rawUrl.split('?')[0].split('#')[0];
  const clean = noQuery.replace(INVISIBLE_CTRL_RE, '').trim();
  if (!clean) return '';
  if (UNSAFE_SCRIPT_URL_RE.test(clean)) {
    return 'inline-script';
  }
  return clean.slice(0, 512);
}

/**
 * Strips query parameters, hash fragments, control/zero-width chars, and sensitive DOM element IDs from LoAF script/callback invokers.
 */
export function sanitizeInvoker(rawInvoker) {
  if (typeof rawInvoker !== 'string' || !rawInvoker) return 'script';
  let str = rawInvoker.replace(INVISIBLE_CTRL_RE, '').trim();
  if (!str) return 'script';

  // 1. Strip query parameters (?...)
  str = str.split('?')[0].trim();

  // 2. Inline / data / blob scripts
  if (UNSAFE_SCRIPT_URL_RE.test(str)) {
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
 * Returns a canonical default MotionScope report.
 */
export function defaults() {
  return {
    schemaVersion: SCHEMA_VERSION,
    recordedAt: new Date().toISOString(),
    page: 'local file',
    durationMs: 0,
    viewport: { width: 1440, height: 900, dpr: 1 },
    frames: [],
    events: [],
    animations: [],
    support: {},
    truncated: false,
    endReason: null
  };
}

/**
 * Validates a MotionScope report strictly against defensive invariants and safety caps.
 * Throws an Error with a descriptive explanation on any violation.
 */
export function validate(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    throw new Error('Invalid MotionScope report: report must be a non-null object.');
  }

  // Detect prototype pollution attempts
  if (Object.prototype.hasOwnProperty.call(report, '__proto__') ||
      (Object.prototype.hasOwnProperty.call(report, 'constructor') && typeof report.constructor !== 'function')) {
    throw new Error('Prototype pollution vector detected in MotionScope report.');
  }

  // Schema version verification
  if (report.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Unsupported MotionScope schema version: ${report.schemaVersion}. Expected ${SCHEMA_VERSION}.`);
  }

  // Duration
  if (typeof report.durationMs !== 'number' || !Number.isFinite(report.durationMs) || report.durationMs < 0 || report.durationMs > MAX_MS) {
    throw new Error(`Invalid durationMs: ${report.durationMs}. Must be a finite number in [0, ${MAX_MS}].`);
  }

  // RecordedAt (if present, must be valid ISO string)
  if ('recordedAt' in report && report.recordedAt !== undefined) {
    if (typeof report.recordedAt !== 'string' || Number.isNaN(Date.parse(report.recordedAt))) {
      throw new Error(`Invalid recordedAt timestamp: ${report.recordedAt}. Must be a valid ISO date string.`);
    }
  }

  // Page URL (if present, must be safe valid URL)
  if ('page' in report && report.page !== undefined) {
    if (typeof report.page !== 'string' || report.page.length === 0 || report.page.length > 512) {
      throw new Error('Invalid page URL: must be a non-empty string <= 512 characters.');
    }
    sanitizeUrl(report.page);
  }

  // Viewport (if present, must be valid dimensions)
  if ('viewport' in report && report.viewport !== undefined) {
    if (report.viewport === null || typeof report.viewport !== 'object' || Array.isArray(report.viewport)) {
      throw new Error('Invalid viewport: must be an object.');
    }
    const { width, height, dpr } = report.viewport;
    if (!Number.isFinite(width) || width < 1 || width > 15360 ||
        !Number.isFinite(height) || height < 1 || height > 8640 ||
        !Number.isFinite(dpr) || dpr < 0.1 || dpr > 10) {
      throw new Error(`Invalid viewport dimensions: width=${width}, height=${height}, dpr=${dpr}.`);
    }
  }

  // Frames
  if (!Array.isArray(report.frames)) {
    throw new Error('Invalid frames: must be an array.');
  }
  if (report.frames.length > MAX_FRAMES) {
    throw new Error(`Frames limit exceeded: ${report.frames.length} > ${MAX_FRAMES}.`);
  }
  let lastTime = -1;
  for (let i = 0; i < report.frames.length; i++) {
    const f = report.frames[i];
    if (!f || typeof f !== 'object') {
      throw new Error(`Invalid frame at index ${i}: frame must be an object.`);
    }
    if (!Number.isFinite(f.time) || f.time < 0) {
      throw new Error(`Invalid frame time at index ${i}: ${f.time}. Must be finite and non-negative.`);
    }
    if (!Number.isFinite(f.dt) || f.dt < 0) {
      throw new Error(`Invalid frame dt at index ${i}: ${f.dt}. Must be finite and non-negative.`);
    }
    if (f.time < lastTime) {
      throw new Error(`Non-monotonic frame timestamp at index ${i}: ${f.time} < ${lastTime}.`);
    }
    lastTime = f.time;
  }

  // Events
  if (!Array.isArray(report.events)) {
    throw new Error('Invalid events: must be an array.');
  }
  if (report.events.length > MAX_EVENTS) {
    throw new Error(`Events limit exceeded: ${report.events.length} > ${MAX_EVENTS}.`);
  }
  for (let i = 0; i < report.events.length; i++) {
    const e = report.events[i];
    if (!e || typeof e !== 'object') {
      throw new Error(`Invalid event at index ${i}: event must be an object.`);
    }
    if (typeof e.kind !== 'string' || !ALLOWED_EVENT_KINDS.has(e.kind)) {
      throw new Error(`Invalid event kind at index ${i}: '${e.kind}'.`);
    }
    if (!Number.isFinite(e.time) || e.time < 0) {
      throw new Error(`Invalid event time at index ${i}: ${e.time}. Must be finite and non-negative.`);
    }
    if (e.kind === 'layout-shift') {
      if (!Number.isFinite(e.value) || e.value < 0 || e.value > 100) {
        throw new Error(`Invalid layout-shift value at index ${i}: ${e.value}.`);
      }
      if (e.hadRecentInput != null && typeof e.hadRecentInput !== 'boolean') {
        throw new Error(`Invalid layout-shift hadRecentInput at index ${i}: must be boolean.`);
      }
    } else if (e.kind === 'longtask' || e.kind === 'loaf') {
      if (!Number.isFinite(e.duration) || e.duration < 0 || e.duration > MAX_MS) {
        throw new Error(`Invalid ${e.kind} duration at index ${i}: ${e.duration}.`);
      }
      if (e.kind === 'loaf') {
        if (e.blockingDuration != null && (!Number.isFinite(e.blockingDuration) || e.blockingDuration < 0 || e.blockingDuration > MAX_MS)) {
          throw new Error(`Invalid loaf blockingDuration at index ${i}: ${e.blockingDuration}.`);
        }
        if (e.renderStart != null && (!Number.isFinite(e.renderStart) || e.renderStart < 0 || e.renderStart > MAX_MS)) {
          throw new Error(`Invalid loaf renderStart at index ${i}: ${e.renderStart}.`);
        }
        if (e.styleAndLayoutStart != null && (!Number.isFinite(e.styleAndLayoutStart) || e.styleAndLayoutStart < 0 || e.styleAndLayoutStart > MAX_MS)) {
          throw new Error(`Invalid loaf styleAndLayoutStart at index ${i}: ${e.styleAndLayoutStart}.`);
        }
        if (e.firstUIEventTimestamp != null && (!Number.isFinite(e.firstUIEventTimestamp) || e.firstUIEventTimestamp < 0 || e.firstUIEventTimestamp > MAX_MS)) {
          throw new Error(`Invalid loaf firstUIEventTimestamp at index ${i}: ${e.firstUIEventTimestamp}.`);
        }
        if (e.scripts != null) {
          if (!Array.isArray(e.scripts) || e.scripts.length > 20) {
            throw new Error(`Invalid loaf scripts at index ${i}: must be an array <= 20.`);
          }
          for (const s of e.scripts) {
            if (typeof s === 'string') {
              if (s.length > 512) throw new Error(`Invalid script entry string length in loaf at index ${i}.`);
              if (UNSAFE_SCRIPT_URL_RE.test(s.replace(INVISIBLE_CTRL_RE, '').trim())) throw new Error(`Invalid script entry URL protocol in loaf at index ${i}: unredacted data:/blob:/javascript:/vbscript: URL.`);
            } else if (s && typeof s === 'object' && !Array.isArray(s)) {
              if (s.sourceURL != null) {
                if (typeof s.sourceURL !== 'string') throw new Error(`Invalid script sourceURL in loaf at index ${i}.`);
                if (UNSAFE_SCRIPT_URL_RE.test(s.sourceURL.replace(INVISIBLE_CTRL_RE, '').trim())) throw new Error(`Invalid script sourceURL protocol in loaf at index ${i}: unredacted data:/blob:/javascript:/vbscript: URL.`);
              }
              if (s.invoker != null) {
                if (typeof s.invoker !== 'string') throw new Error(`Invalid script invoker in loaf at index ${i}.`);
                if (UNSAFE_SCRIPT_URL_RE.test(s.invoker.replace(INVISIBLE_CTRL_RE, '').trim())) throw new Error(`Invalid script invoker protocol in loaf at index ${i}: unredacted data:/blob:/javascript:/vbscript: URL.`);
              }
              if (s.sourceCharPosition != null && (!Number.isFinite(s.sourceCharPosition) || s.sourceCharPosition < 0)) {
                throw new Error(`Invalid script sourceCharPosition in loaf at index ${i}.`);
              }
              if (s.duration != null && (!Number.isFinite(s.duration) || s.duration < 0)) throw new Error(`Invalid script duration in loaf at index ${i}.`);
              if (s.executionStart != null && (!Number.isFinite(s.executionStart) || s.executionStart < 0 || s.executionStart > MAX_MS)) {
                throw new Error(`Invalid script executionStart in loaf at index ${i}.`);
              }
              if (s.forcedStyleAndLayoutDuration != null && (!Number.isFinite(s.forcedStyleAndLayoutDuration) || s.forcedStyleAndLayoutDuration < 0 || s.forcedStyleAndLayoutDuration > MAX_MS)) {
                throw new Error(`Invalid script forcedStyleAndLayoutDuration in loaf at index ${i}.`);
              }
              if (s.pauseDuration != null && (!Number.isFinite(s.pauseDuration) || s.pauseDuration < 0 || s.pauseDuration > MAX_MS)) {
                throw new Error(`Invalid script pauseDuration in loaf at index ${i}.`);
              }
            } else {
              throw new Error(`Invalid script entry in loaf at index ${i}: expected string or object.`);
            }
          }
        }
      }
    } else if (e.kind === 'dpr') {
      if (e.dpr == null || !Number.isFinite(e.dpr) || e.dpr < 0.1 || e.dpr > 10) {
        throw new Error(`Invalid dpr value at index ${i}: ${e.dpr}.`);
      }
      if (e.width != null && (!Number.isFinite(e.width) || e.width < 1 || e.width > 15360)) {
        throw new Error(`Invalid dpr width at index ${i}: ${e.width}.`);
      }
      if (e.height != null && (!Number.isFinite(e.height) || e.height < 1 || e.height > 8640)) {
        throw new Error(`Invalid dpr height at index ${i}: ${e.height}.`);
      }
    } else if (e.kind === 'event-timing') {
      if (typeof e.name !== 'string' || e.name.length > 64) {
        throw new Error(`Invalid event-timing name at index ${i}.`);
      }
      if (!Number.isFinite(e.duration) || e.duration < 0 || e.duration > MAX_MS) {
        throw new Error(`Invalid event-timing duration at index ${i}: ${e.duration}.`);
      }
      if (e.inputDelay != null && (!Number.isFinite(e.inputDelay) || e.inputDelay < 0 || e.inputDelay > MAX_MS)) {
        throw new Error(`Invalid event-timing inputDelay at index ${i}: ${e.inputDelay}.`);
      }
    } else if (e.kind === 'scroll') {
      if ((e.x != null && !Number.isFinite(e.x)) || (e.y != null && !Number.isFinite(e.y))) {
        throw new Error(`Invalid scroll coordinates at index ${i}.`);
      }
    } else if (e.kind === 'pointer') {
      if (e.target != null && typeof e.target !== 'string') {
        throw new Error(`Invalid pointer target at index ${i}.`);
      }
    }
  }

  // Animations
  if (!Array.isArray(report.animations)) {
    throw new Error('Invalid animations: must be an array.');
  }
  if (report.animations.length > MAX_ANIMATIONS) {
    throw new Error(`Animations limit exceeded: ${report.animations.length} > ${MAX_ANIMATIONS}.`);
  }
  for (let i = 0; i < report.animations.length; i++) {
    const a = report.animations[i];
    if (!a || typeof a !== 'object') {
      throw new Error(`Invalid animation at index ${i}: animation must be an object.`);
    }
    if (typeof a.name !== 'string' || a.name.length > 100) {
      throw new Error(`Invalid animation name at index ${i}.`);
    }
    if (!Number.isFinite(a.start) || a.start < 0) {
      throw new Error(`Invalid animation start time at index ${i}: ${a.start}.`);
    }
    if (a.end != null && (!Number.isFinite(a.end) || a.end < a.start)) {
      throw new Error(`Invalid animation end time at index ${i}: ${a.end} < ${a.start}.`);
    }
    if (a.duration != null && (!Number.isFinite(a.duration) || a.duration < 0)) {
      throw new Error(`Invalid animation duration at index ${i}: ${a.duration}.`);
    }
    if (a.timeline != null && (typeof a.timeline !== 'string' || a.timeline.length > 32)) {
      throw new Error(`Invalid animation timeline at index ${i}.`);
    }
    if (a.axis != null && (typeof a.axis !== 'string' || a.axis.length > 16)) {
      throw new Error(`Invalid animation axis at index ${i}.`);
    }
    if (a.timelineSource != null && (typeof a.timelineSource !== 'string' || a.timelineSource.length > 64)) {
      throw new Error(`Invalid animation timelineSource at index ${i}.`);
    }
    if (a.progress != null && !Number.isFinite(a.progress)) {
      throw new Error(`Invalid animation progress at index ${i}: ${a.progress}.`);
    }
  }

  // Support
  if ('support' in report && report.support !== undefined) {
    if (report.support === null || typeof report.support !== 'object' || Array.isArray(report.support)) {
      throw new Error('Invalid support: must be an object.');
    }
  }

  // Truncated
  if (report.truncated != null && typeof report.truncated !== 'boolean') {
    throw new Error('Invalid truncated flag: must be a boolean.');
  }

  // Overhead
  if ('overhead' in report && report.overhead !== undefined) {
    if (report.overhead === null || typeof report.overhead !== 'object' || Array.isArray(report.overhead)) {
      throw new Error('Invalid overhead: must be an object.');
    }
    const { instrumentationMs, avgFrameOverheadMs, p95FrameOverheadMs, maxFrameOverheadMs, overheadPercent, sampleCount } = report.overhead;
    if (instrumentationMs != null && (!Number.isFinite(instrumentationMs) || instrumentationMs < 0)) {
      throw new Error(`Invalid overhead instrumentationMs: ${instrumentationMs}.`);
    }
    if (avgFrameOverheadMs != null && (!Number.isFinite(avgFrameOverheadMs) || avgFrameOverheadMs < 0)) {
      throw new Error(`Invalid overhead avgFrameOverheadMs: ${avgFrameOverheadMs}.`);
    }
    if (p95FrameOverheadMs != null && (!Number.isFinite(p95FrameOverheadMs) || p95FrameOverheadMs < 0)) {
      throw new Error(`Invalid overhead p95FrameOverheadMs: ${p95FrameOverheadMs}.`);
    }
    if (maxFrameOverheadMs != null && (!Number.isFinite(maxFrameOverheadMs) || maxFrameOverheadMs < 0)) {
      throw new Error(`Invalid overhead maxFrameOverheadMs: ${maxFrameOverheadMs}.`);
    }
    if (overheadPercent != null && (!Number.isFinite(overheadPercent) || overheadPercent < 0)) {
      throw new Error(`Invalid overhead overheadPercent: ${overheadPercent}.`);
    }
    if (sampleCount != null && (!Number.isInteger(sampleCount) || sampleCount < 0)) {
      throw new Error(`Invalid overhead sampleCount: ${sampleCount}. Must be a non-negative integer.`);
    }
  }

  // EndReason
  if (report.endReason != null && (typeof report.endReason !== 'string' || !ALLOWED_END_REASONS.has(report.endReason))) {
    throw new Error(`Invalid endReason: '${report.endReason}'.`);
  }

  // Serialized size budget
  const jsonLen = JSON.stringify(report).length;
  if (jsonLen > MAX_JSON_BYTES) {
    throw new Error(`MotionScope report exceeds safety limit: ${jsonLen} bytes > ${MAX_JSON_BYTES} bytes.`);
  }

  return report;
}

/**
 * Migrates a legacy unversioned or schema 0 report to schema 1, applying defensive sanitization.
 */
export function migrate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults();
  }

  if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > SCHEMA_VERSION) {
    throw new Error(`Unsupported MotionScope schema version: ${raw.schemaVersion}. Current supported version is ${SCHEMA_VERSION}.`);
  }
  if (typeof raw.schemaVersion === 'number' && raw.schemaVersion < 0) {
    throw new Error(`Invalid negative schema version: ${raw.schemaVersion}.`);
  }

  const clean = safeClone(raw);

  let recordedAt = typeof clean.recordedAt === 'string' && !Number.isNaN(Date.parse(clean.recordedAt))
    ? clean.recordedAt
    : new Date().toISOString();

  let page = 'local file';
  if (typeof clean.page === 'string' && clean.page.trim().length > 0) {
    try {
      page = sanitizeUrl(clean.page);
    } catch {
      page = 'local file';
    }
  }

  let durationMs = Number.isFinite(clean.durationMs) && clean.durationMs >= 0
    ? Math.min(clean.durationMs, MAX_MS)
    : 0;

  const vp = clean.viewport && typeof clean.viewport === 'object' ? clean.viewport : {};
  const viewport = {
    width: Number.isFinite(vp.width) && vp.width >= 1 && vp.width <= 15360 ? Math.round(vp.width) : 1440,
    height: Number.isFinite(vp.height) && vp.height >= 1 && vp.height <= 8640 ? Math.round(vp.height) : 900,
    dpr: Number.isFinite(vp.dpr) && vp.dpr >= 0.1 && vp.dpr <= 10 ? Math.round(vp.dpr * 100) / 100 : 1
  };

  const frames = [];
  if (Array.isArray(clean.frames)) {
    for (const f of clean.frames) {
      if (frames.length >= MAX_FRAMES) break;
      if (!f || typeof f !== 'object') continue;
      const time = Number.isFinite(f.time) && f.time >= 0 ? Math.round(f.time * 100) / 100 : null;
      const dt = Number.isFinite(f.dt) && f.dt >= 0 ? Math.round(f.dt * 100) / 100 : null;
      if (time !== null && dt !== null) {
        frames.push({ time, dt });
      }
    }
    frames.sort((a, b) => a.time - b.time);
  }

  const events = [];
  if (Array.isArray(clean.events)) {
    for (const e of clean.events) {
      if (events.length >= MAX_EVENTS) break;
      if (!e || typeof e !== 'object' || typeof e.kind !== 'string') continue;
      if (!ALLOWED_EVENT_KINDS.has(e.kind)) continue;
      const time = Number.isFinite(e.time) && e.time >= 0 ? Math.round(e.time * 100) / 100 : null;
      if (time === null) continue;

      const normEvent = { kind: e.kind, time };
      if (e.kind === 'layout-shift') {
        normEvent.value = Number.isFinite(e.value) && e.value >= 0 ? Math.min(100, Math.round(e.value * 1000000) / 1000000) : 0;
        normEvent.hadRecentInput = Boolean(e.hadRecentInput);
      } else if (e.kind === 'longtask' || e.kind === 'loaf') {
        normEvent.duration = Number.isFinite(e.duration) && e.duration >= 0 ? Math.min(MAX_MS, Math.round(e.duration * 100) / 100) : 50;
        if (e.kind === 'loaf') {
          if (Number.isFinite(e.blockingDuration) && e.blockingDuration >= 0) normEvent.blockingDuration = Math.min(MAX_MS, Math.round(e.blockingDuration * 100) / 100);
          if (Number.isFinite(e.renderStart) && e.renderStart >= 0) normEvent.renderStart = Math.min(MAX_MS, Math.round(e.renderStart * 100) / 100);
          if (Number.isFinite(e.styleAndLayoutStart) && e.styleAndLayoutStart >= 0) normEvent.styleAndLayoutStart = Math.min(MAX_MS, Math.round(e.styleAndLayoutStart * 100) / 100);
          if (Number.isFinite(e.firstUIEventTimestamp) && e.firstUIEventTimestamp >= 0) normEvent.firstUIEventTimestamp = Math.min(MAX_MS, Math.round(e.firstUIEventTimestamp * 100) / 100);
          if (Array.isArray(e.scripts)) {
            normEvent.scripts = e.scripts.slice(0, 10).map(s => {
              if (typeof s === 'string') return sanitizeScriptUrl(s);
              if (s && typeof s === 'object' && !Array.isArray(s)) {
                const cleanS = {};
                if (typeof s.invoker === 'string' && s.invoker.length > 0) cleanS.invoker = sanitizeInvoker(s.invoker);
                if (typeof s.invokerType === 'string' && s.invokerType.length > 0) cleanS.invokerType = sanitizeString(s.invokerType, 64);
                if (typeof s.sourceURL === 'string' && s.sourceURL.length > 0) cleanS.sourceURL = sanitizeScriptUrl(s.sourceURL);
                if (typeof s.sourceFunctionName === 'string' && s.sourceFunctionName.length > 0) cleanS.sourceFunctionName = sanitizeString(s.sourceFunctionName, 100);
                if (Number.isFinite(s.sourceCharPosition) && s.sourceCharPosition >= 0) cleanS.sourceCharPosition = Math.round(s.sourceCharPosition);
                if (Number.isFinite(s.duration) && s.duration >= 0) cleanS.duration = Math.min(MAX_MS, Math.round(s.duration * 100) / 100);
                if (Number.isFinite(s.executionStart) && s.executionStart >= 0) cleanS.executionStart = Math.min(MAX_MS, Math.round(s.executionStart * 100) / 100);
                if (Number.isFinite(s.forcedStyleAndLayoutDuration) && s.forcedStyleAndLayoutDuration >= 0) cleanS.forcedStyleAndLayoutDuration = Math.min(MAX_MS, Math.round(s.forcedStyleAndLayoutDuration * 100) / 100);
                if (Number.isFinite(s.pauseDuration) && s.pauseDuration >= 0) cleanS.pauseDuration = Math.min(MAX_MS, Math.round(s.pauseDuration * 100) / 100);
                return cleanS;
              }
              return 'script';
            });
          }
        }
      } else if (e.kind === 'dpr') {
        normEvent.dpr = Number.isFinite(e.dpr) && e.dpr >= 0.1 && e.dpr <= 10 ? Math.round(e.dpr * 100) / 100 : 1;
        if (Number.isFinite(e.width)) normEvent.width = Math.round(e.width);
        if (Number.isFinite(e.height)) normEvent.height = Math.round(e.height);
      } else if (e.kind === 'event-timing') {
        normEvent.name = sanitizeString(e.name || 'event', 64);
        normEvent.duration = Number.isFinite(e.duration) && e.duration >= 0 ? Math.min(MAX_MS, Math.round(e.duration * 100) / 100) : 0;
        if (e.inputDelay != null) {
          normEvent.inputDelay = Number.isFinite(e.inputDelay) && e.inputDelay >= 0 ? Math.min(MAX_MS, Math.round(e.inputDelay * 100) / 100) : 0;
        }
      } else if (e.kind === 'scroll') {
        normEvent.x = Number.isFinite(e.x) ? Math.round(e.x) : 0;
        normEvent.y = Number.isFinite(e.y) ? Math.round(e.y) : 0;
      } else if (e.kind === 'pointer') {
        normEvent.target = sanitizeString(e.target || 'element', 64);
      } else if (e.kind === 'visibility') {
        normEvent.state = sanitizeString(e.state || 'visible', 32);
      } else if (e.kind === 'resize') {
        normEvent.width = Number.isFinite(e.width) ? Math.round(e.width) : viewport.width;
        normEvent.height = Number.isFinite(e.height) ? Math.round(e.height) : viewport.height;
      }
      events.push(normEvent);
    }
    events.sort((a, b) => a.time - b.time);
  }

  const animations = [];
  if (Array.isArray(clean.animations)) {
    for (const a of clean.animations) {
      if (animations.length >= MAX_ANIMATIONS) break;
      if (!a || typeof a !== 'object') continue;
      const start = Number.isFinite(a.start) && a.start >= 0 ? Math.round(a.start * 100) / 100 : 0;
      const end = Number.isFinite(a.end) && a.end >= start ? Math.round(a.end * 100) / 100 : null;
      const name = sanitizeString(a.name || 'Web Animation', 100);
      const target = sanitizeString(a.target || 'element', 64);
      const item = {
        id: typeof a.id === 'number' && Number.isFinite(a.id) ? a.id : animations.length,
        name,
        target,
        start,
        end,
        duration: Number.isFinite(a.duration) && a.duration >= 0 ? Math.round(a.duration * 100) / 100 : null,
        iterations: Number.isFinite(a.iterations) ? a.iterations : null,
        easing: typeof a.easing === 'string' ? sanitizeString(a.easing, 100) : null,
        state: typeof a.state === 'string' ? sanitizeString(a.state, 32) : 'running'
      };
      if (typeof a.timeline === 'string') item.timeline = sanitizeString(a.timeline, 32);
      if (typeof a.axis === 'string') item.axis = sanitizeString(a.axis, 16);
      if (typeof a.timelineSource === 'string') item.timelineSource = sanitizeString(a.timelineSource, 64);
      if (Number.isFinite(a.progress)) item.progress = Math.round(a.progress * 100) / 100;
      animations.push(item);
    }
  }

  const support = {};
  if (clean.support && typeof clean.support === 'object') {
    for (const [k, v] of Object.entries(clean.support)) {
      if (typeof k === 'string' && k.length <= 64) {
        support[sanitizeString(k, 64)] = Boolean(v);
      }
    }
  }

  let endReason = null;
  if (typeof clean.endReason === 'string' && ALLOWED_END_REASONS.has(clean.endReason)) {
    endReason = clean.endReason;
  }

  if (durationMs === 0 && frames.length > 0) {
    durationMs = Math.min(MAX_MS, frames[frames.length - 1].time);
  }

  let overhead = null;
  if (clean.overhead && typeof clean.overhead === 'object' && !Array.isArray(clean.overhead)) {
    const o = {};
    if (Number.isFinite(clean.overhead.instrumentationMs) && clean.overhead.instrumentationMs >= 0) {
      o.instrumentationMs = Math.round(clean.overhead.instrumentationMs * 1000) / 1000;
    }
    if (Number.isFinite(clean.overhead.avgFrameOverheadMs) && clean.overhead.avgFrameOverheadMs >= 0) {
      o.avgFrameOverheadMs = Math.round(clean.overhead.avgFrameOverheadMs * 1000) / 1000;
    }
    if (Number.isFinite(clean.overhead.overheadPercent) && clean.overhead.overheadPercent >= 0) {
      o.overheadPercent = Math.round(clean.overhead.overheadPercent * 100) / 100;
    }
    if (Number.isInteger(clean.overhead.sampleCount) && clean.overhead.sampleCount >= 0) {
      o.sampleCount = clean.overhead.sampleCount;
    }
    if (Number.isFinite(clean.overhead.p95FrameOverheadMs) && clean.overhead.p95FrameOverheadMs >= 0) {
      o.p95FrameOverheadMs = Math.round(clean.overhead.p95FrameOverheadMs * 1000) / 1000;
    }
    if (Number.isFinite(clean.overhead.maxFrameOverheadMs) && clean.overhead.maxFrameOverheadMs >= 0) {
      o.maxFrameOverheadMs = Math.round(clean.overhead.maxFrameOverheadMs * 1000) / 1000;
    }
    if (Object.keys(o).length > 0) {
      overhead = o;
    }
  }

  const result = {
    schemaVersion: SCHEMA_VERSION,
    recordedAt,
    page,
    durationMs,
    viewport,
    frames,
    events,
    animations,
    support,
    truncated: Boolean(clean.truncated || (Array.isArray(clean.frames) && clean.frames.length > MAX_FRAMES)),
    endReason
  };

  if (overhead) {
    result.overhead = overhead;
  }

  if (clean.synthetic) {
    result.synthetic = true;
  }

  return validate(result);
}

/**
 * Splits a full MotionScope report into partitioned chunks bounded by byte size for MV3 storage.
 */
export function chunkReport(report, maxChunkBytes = 500000) {
  validate(report);
  const targetBytes = typeof maxChunkBytes === 'number' && maxChunkBytes > 0 ? maxChunkBytes : 500000;
  const frameBatch = Math.max(50, Math.min(2500, Math.floor(targetBytes / 40)));
  const eventBatch = Math.max(10, Math.min(500, Math.floor(targetBytes / 100)));
  const animBatch = Math.max(5, Math.min(200, Math.floor(targetBytes / 150)));

  const totalFrames = report.frames.length;
  const totalEvents = report.events.length;
  const totalAnimations = report.animations.length;

  const chunks = [];
  let frameIdx = 0;
  let eventIdx = 0;
  let animIdx = 0;
  let chunkIndex = 0;

  while (frameIdx < totalFrames || eventIdx < totalEvents || animIdx < totalAnimations || chunks.length === 0) {
    const chunkFrames = report.frames.slice(frameIdx, frameIdx + frameBatch);
    const chunkEvents = report.events.slice(eventIdx, eventIdx + eventBatch);
    const chunkAnims = report.animations.slice(animIdx, animIdx + animBatch);

    chunks.push({
      chunkIndex,
      frames: chunkFrames,
      events: chunkEvents,
      animations: chunkAnims
    });

    frameIdx += chunkFrames.length;
    eventIdx += chunkEvents.length;
    animIdx += chunkAnims.length;
    chunkIndex++;
    if (frameIdx >= totalFrames && eventIdx >= totalEvents && animIdx >= totalAnimations) break;
  }

  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    recordedAt: report.recordedAt,
    page: report.page,
    durationMs: report.durationMs,
    viewport: { ...report.viewport },
    totalFrames,
    totalEvents,
    totalAnimations,
    totalChunks: chunks.length,
    support: { ...report.support },
    truncated: report.truncated,
    endReason: report.endReason,
    ...(report.overhead ? { overhead: { ...report.overhead } } : {}),
    ...(report.synthetic ? { synthetic: true } : {})
  };

  return { manifest, chunks };
}

/**
 * Reconstructs a full MotionScope report from partitioned chunks and manifest.
 */
export function assembleReport(manifest, chunks) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('Invalid manifest: must be an object.');
  }
  if (!Array.isArray(chunks) || chunks.length !== manifest.totalChunks) {
    throw new Error(`Chunk count mismatch: expected ${manifest.totalChunks}, got ${chunks?.length}.`);
  }

  const sorted = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].chunkIndex !== i) {
      throw new Error(`Corrupted or missing chunk index at position ${i}.`);
    }
  }

  const frames = [];
  const events = [];
  const animations = [];

  for (const c of sorted) {
    if (Array.isArray(c.frames)) frames.push(...c.frames);
    if (Array.isArray(c.events)) events.push(...c.events);
    if (Array.isArray(c.animations)) animations.push(...c.animations);
  }

  if (frames.length !== manifest.totalFrames) {
    throw new Error(`Frame count mismatch: expected ${manifest.totalFrames}, got ${frames.length}.`);
  }
  if (events.length !== manifest.totalEvents) {
    throw new Error(`Event count mismatch: expected ${manifest.totalEvents}, got ${events.length}.`);
  }
  if (animations.length !== manifest.totalAnimations) {
    throw new Error(`Animation count mismatch: expected ${manifest.totalAnimations}, got ${animations.length}.`);
  }

  const report = {
    schemaVersion: SCHEMA_VERSION,
    recordedAt: manifest.recordedAt,
    page: manifest.page,
    durationMs: manifest.durationMs,
    viewport: { ...manifest.viewport },
    frames,
    events,
    animations,
    support: { ...manifest.support },
    truncated: manifest.truncated,
    endReason: manifest.endReason,
    ...(manifest.overhead ? { overhead: { ...manifest.overhead } } : {}),
    ...(manifest.synthetic ? { synthetic: true } : {})
  };

  return validate(report);
}

export const MotionScopeSchema = {
  SCHEMA_VERSION,
  MAX_FRAMES,
  MAX_EVENTS,
  MAX_ANIMATIONS,
  MAX_MS,
  MAX_JSON_BYTES,
  ALLOWED_EVENT_KINDS,
  ALLOWED_END_REASONS,
  safeClone,
  sanitizeString,
  sanitizeUrl,
  sanitizeScriptUrl,
  sanitizeInvoker,
  defaults,
  validate,
  migrate,
  chunkReport,
  assembleReport
};

export default MotionScopeSchema;
