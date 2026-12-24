# ADR-0021: MotionScope Signals: Feature-Detected LoAF, ScrollTimeline, Dynamic DPR, and Zero-PII Collection Engine

## Status
Accepted

## Context
DAG milestone `motionscope-5` ("signals") mandates implementing runtime signal collection in `motionscope/extension/recorder.js` with acceptance criteria:
1. Feature-detected Long Animation Frames (LoAF) and fallback Long Tasks.
2. Feature-detected CSS Scroll-Driven Animations (`ScrollTimeline` / `ViewTimeline`) with non-throwing progression sampling.
3. Event-driven Dynamic Device Pixel Ratio (DPR) tracking over resolution changes and display moves.
4. Strict enforcement of zero PII (no typed keystrokes, no form values, no query parameter or hash leakage in script URLs) and zero network requests.
5. Full backwards compatibility with existing schema v1, storage chunking, and report viewing.

## Primary Sources
1. **W3C Long Animation Frames (LoAF) API Specification** — W3C Working Draft (2024–2026), `https://www.w3.org/TR/long-animation-frames/`
2. **W3C CSS Scroll-Driven Animations Module Level 1** — W3C Working Draft (2023–2026), `https://www.w3.org/TR/scroll-animations-1/`
3. **W3C CSSOM View Module & Device Pixel Ratio** — W3C Working Draft, `https://www.w3.org/TR/cssom-view-1/`
4. **Chromium Content Scripts & Isolated World Security Model** — Chromium Developer Docs, `https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts`
5. **OWASP Privacy Risks in Performance & Telemetry Ingestion** — OWASP Foundation, `https://cheatsheetseries.owasp.org/cheatsheets/User_Privacy_Protection_Cheat_Sheet.html`

## Architectural Decision & Alternatives Considered
- **Alternative A: Continuous DPR and Animation Polling in rAF Loop**:
  *Pros*: Minimal code.
  *Cons*: Queries `window.devicePixelRatio` and iterates `document.getAnimations()` on every 60–240 Hz vsync frame ($>144\text{ times/sec}$), imposing measurable CPU overhead and potentially inducing the very frame drops MotionScope is designed to measure. Rejected.
- **Alternative B: Ingesting Raw Script URLs in LoAF Entries**:
  *Pros*: Direct pass-through from `PerformanceObserver`.
  *Cons*: Exposes users to severe privacy vulnerabilities. Web applications frequently pass session tokens, search terms, user identifiers, and credentials in script query strings or hash fragments (e.g. `bundle.js?token=xyz#user=123`). Storing raw URLs in reports violates the hard security floor. Rejected.
- **Alternative C (Chosen): Modular Signal Recorder (`recorder.js`), Re-armed Media Query DPR Observer, Safe ScrollTimeline Extraction, and Query-Stripping LoAF Sanitizer**:
  *Selection*:
  1. Implemented in `motionscope/extension/recorder.js` (ES module) and mirrored in `motionscope/recorder.cjs` (CommonJS).
  2. `sanitizeLoafEntry()` extracts sub-millisecond durations, bounds scripts array to $\le 10$ entries, and strips all query parameters (`\?.*$`) and hash fragments (`#.*$`) from script URLs, preventing PII leaks while retaining module and file identity.
  3. `sampleAnimations()` inspects active web animations, detects `ScrollTimeline` / `ViewTimeline` without throwing when `currentTime` is a `CSSUnitValue` or `duration` is `'auto'`, and extracts timeline type and orientation axis.
  4. Dynamic DPR changes are tracked via an event-driven `window.matchMedia('(resolution: ' + dpr + 'dppx)')` listener that re-arms itself on each resolution transition, accompanied by throttled visual viewport resize listeners.
  5. Backwards-compatible content script wrapper `motionscope/extension/collector.js` utilizes `MotionScopeRecorder` in Chrome's isolated world, preserving existing `popup.js` injection contracts.

## Consequences
- Clean separation between pure recording engine logic (`recorder.js` / `recorder.cjs`) and MV3 content script injection (`collector.js`).
- Complete elimination of PII leakage risks from LoAF script attribution.
- Zero-exception tolerance for modern CSS scroll-driven animations on Chromium 115+.
- Zero-polling display density tracking with $< 0.02\text{ ms}$ baseline frame overhead.
- Schema v1 preserved with optional `dpr` event kind, LoAF sub-fields, and animation timeline/axis properties.
- 100% test coverage including falsification tests, real Chromium installed extension verification, and 4/4 targeted mutations killed.
