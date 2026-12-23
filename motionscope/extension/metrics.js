/* Pure metrics, shared by report and tests. */
import { validate, migrate, MotionScopeSchema } from './schema.js';

export function percentile(values, p) {
  if (!values.length) return null;
  const a = [...values].sort((x, y) => x - y);
  const index = (a.length - 1) * p;
  const lo = Math.floor(index), hi = Math.ceil(index);
  return a[lo] + (a[hi] - a[lo]) * (index - lo);
}

export function validateReport(r) {
  return validate(r);
}

export function summarize(r, threshold = 25) {
  validateReport(r);
  const d = r.frames.map(f => f.dt), total = d.reduce((a, b) => a + b, 0);
  const shifts = r.events.filter(e => e.kind === 'layout-shift' && !e.hadRecentInput && Number.isFinite(e.value));
  // CLS session window: maximum sum, gaps <1s, window <5s.
  let cls = 0, windowStart = -Infinity, last = -Infinity, sum = 0;
  for (const e of [...shifts].sort((a, b) => a.time - b.time)) {
    if (e.time - last >= 1000 || e.time - windowStart >= 5000) {
      sum = 0;
      windowStart = e.time;
    }
    sum += e.value;
    last = e.time;
    cls = Math.max(cls, sum);
  }
  const slow = d.filter(x => x > threshold).length;
  return {
    frames: d.length,
    fps: total > 0 ? 1000 * d.length / total : null,
    median: percentile(d, 0.5),
    p95: percentile(d, 0.95),
    max: d.length ? Math.max(...d) : null,
    slow,
    slowPercent: d.length ? 100 * slow / d.length : null,
    longTasks: r.events.filter(e => e.kind === 'longtask' || e.kind === 'loaf').length,
    cls: r.support?.['layout-shift'] ? cls : null,
    animations: r.animations.length
  };
}

export function format(n, d = 1) {
  return n == null || !Number.isFinite(n) ? '—' : n.toFixed(d);
}

export { validate, migrate, MotionScopeSchema };
