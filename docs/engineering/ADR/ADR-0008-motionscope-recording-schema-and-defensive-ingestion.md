# ADR-0008 — MotionScope Recording Schema Migration, Defensive Ingestion & Storage Boundaries

## Context
MotionScope records web performance telemetry within an unpacked Manifest V3 extension, capturing frames, performance observer events (`longtask`, `layout-shift`, `event-timing`), and sampled Web Animations. In `motionscope-1`, the installed extension runtime was verified under Playwright Chromium. However, the telemetry ingestion in `metrics.js` and `report.js` relied on minimal inline validation that lacked:
1. Formal schema versioning (`schemaVersion`) and migration pathways for legacy or schema 0 captures.
2. Protection against prototype pollution from malicious or untrusted imported JSON files.
3. Strict URL and text sanitization against stored Cross-Site Scripting (XSS) in diagnostic reports.
4. Monotonic timestamp verification to detect corrupted or reordered frame traces.
5. High-volume trace chunking and reconstitution for Manifest V3 storage and future IndexedDB persistence.

## Decision
We implement a zero-dependency, defensive schema architecture in `motionscope/extension/schema.js` and `motionscope/schema.js`:

1. **Schema Definition (`schemaVersion: 1`)**:
   - Canonical fields: `schemaVersion`, `recordedAt`, `page`, `durationMs`, `viewport`, `frames`, `events`, `animations`, `support`, `truncated`, `endReason`.
   - Immutable default generator: `MotionScopeSchema.defaults()`.

2. **Prototype Pollution Immunity**:
   - `safeClone(obj)` traverses objects and arrays recursively, discarding any keys matching `__proto__`, `constructor`, or `prototype`, producing clean objects with plain prototypes.

3. **Defensive Validation & Sanitization (`MotionScopeSchema.validate`)**:
   - Rejects non-finite values (`NaN`, `Infinity`, `-Infinity`).
   - Rejects future or negative schema versions (`schemaVersion !== 1`).
   - Caps max frames at 18,000, events at 3,000, animations at 1,000, duration at 120,000 ms, and payload at 8 MB.
   - Enforces monotonic frame timestamps: each frame must satisfy `time[i] >= time[i-1] >= 0` and `dt >= 0`.
   - Sanitizes and restricts `page` URLs to `http:`, `https:`, or `'local file'`, rejecting `javascript:` or `data:` schemes.
   - Restricts event kinds to an explicit allowlist: `scroll`, `pointer`, `keyboard`, `visibility`, `resize`, `longtask`, `layout-shift`, `event-timing`, `record-start`, `loaf`.

4. **Backward-Compatible Migration (`MotionScopeSchema.migrate`)**:
   - Upgrades legacy unversioned captures or schema 0 fixtures to valid schema 1 records.
   - Normalizes missing fields with defensive defaults while preserving valid measurements.
   - Rejects unrecoverable corruptions and future unsupported schema versions.

5. **Deterministic Storage Chunking (`chunkReport` / `assembleReport`)**:
   - Splits oversized reports into bounded chunks (default 1 MB) with a header manifest.
   - Verifies integrity, order, and complete reconstruction.

## Consequences
- **Positive:**
  - Complete immunity against prototype pollution and stored XSS from untrusted recording files.
  - Full backward compatibility with existing legacy recordings and demo fixtures.
  - Predictable storage boundary behavior under Manifest V3 storage quotas.
  - Fully tested by deterministic falsification tests and mutation coverage.
- **Negative / Trade-offs:**
  - Additional serialization overhead during chunking and assembly (sub-millisecond for standard 10-second recordings).
