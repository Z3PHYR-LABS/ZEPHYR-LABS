# Knowledge Card KB-0020: MotionScope Dynamic Signal Collection: Feature-Detected LoAF, Scroll-Driven Timelines, Dynamic DPR, and Zero-PII Invariant Protection

## Metadata
- **ID:** `KB-0020`
- **Product:** `motionscope`
- **Task ID:** `motionscope-5`
- **Title:** MotionScope Dynamic Signal Collection: Feature-Detected Long Animation Frames (LoAF), CSS Scroll-Driven Timelines, Dynamic Device Pixel Ratio (DPR), and Zero-PII Invariant Protection
- **Primary Sources:**
  1. *W3C Long Animation Frames API Specification* — W3C Working Draft (2024–2026), `https://www.w3.org/TR/long-animation-frames/`
  2. *W3C CSS Scroll-Driven Animations Module Level 1* — W3C Working Draft (2023–2026), `https://www.w3.org/TR/scroll-animations-1/`
  3. *W3C CSSOM View Module & Device Pixel Ratio* — W3C Working Draft / MDN CSSOM View, `https://www.w3.org/TR/cssom-view-1/`
  4. *Chromium Content Scripts & Isolated World Architecture* — Chromium Extensions Developer Documentation, `https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts`
  5. *OWASP User Privacy & Telemetry Leak Prevention Guide* — OWASP Foundation, `https://cheatsheetseries.owasp.org/cheatsheets/User_Privacy_Protection_Cheat_Sheet.html`
- **Verified At:** 2026-12-24

---

## 1. Problem Statement & Epistemic Boundaries
Diagnosing client-side motion stutters and animation smoothness requires passive, non-intrusive runtime signals. In modern web runtimes (Chromium 115+), naive performance probes introduce serious failures across three fronts:
1. **Long Animation Frames (LoAF) vs Legacy Long Tasks:** The legacy `longtask` API reports only total task duration ($>50\text{ ms}$) without insight into render overhead, style/layout recalculations, or script invokers. The modern `long-animation-frame` API provides fine-grained sub-task breakdown (`renderStart`, `styleAndLayoutStart`, `blockingDuration`, and `scripts`), but requires robust feature detection because older or alternative Chromium builds lack support. Crucially, script attribution poses a severe **PII leakage vector**: script URLs (`sourceURL`) in web applications frequently contain access tokens, session IDs, user IDs, or email parameters (e.g., `?token=...`, `#auth=...`). An offline diagnostics tool must sanitize and redact all URL queries and hashes before trace storage.
2. **CSS Scroll-Driven Animations (`ScrollTimeline` / `ViewTimeline`):** In CSS Scroll-Driven Animations, animations link their progression to a scroll container or element visibility rather than wall-clock time. Standard animation inspection routines calling `document.getAnimations()` assume numeric millisecond durations and throw or record corrupt `NaN` / `[object CSSUnitValue]` when encountering `ScrollTimeline` instances where `currentTime` is a `CSSUnitValue` (e.g. `{ value: 45, unit: 'percent' }`) and `duration` is `'auto'`. Passive collectors must feature-detect `ScrollTimeline`/`ViewTimeline`, normalize progression percentages, resolve container axes (`block`, `inline`, `x`, `y`), and protect against non-numeric exceptions.
3. **Dynamic Device Pixel Ratio (DPR) & Display Scaling:** A browser session's pixel density is not static. Moving a browser window between heterogeneous displays (e.g., a $1.0\times$ 1080p monitor and a $2.0\times$ Retina/4K display), adjusting browser zoom (`Ctrl+` / `Ctrl-`), or altering OS display scaling dynamically alters `window.devicePixelRatio`. Recording DPR only once at session initiation leaves traces blind to sudden fill-rate and rasterization cost spikes. Because polling DPR in `requestAnimationFrame` wastes CPU cycles, an event-driven `window.matchMedia('(resolution: ' + dpr + 'dppx)')` listener must track resolution transitions dynamically.
4. **Strict MV3 Zero-PII and Zero-Network Invariant:** MotionScope is an offline-first tool. Content scripts execute in Chrome's isolated world and must strictly observe:
   - Zero typed values, key codes, or input field values (keyboard listeners record only anonymized event occurrence `{ kind: 'keyboard', time }`).
   - Zero element text, IDs, or classes (pointer listeners capture only lowercased `tagName`).
   - Zero outbound network requests (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, or dynamic elements).

---

## 2. Technical Architecture & Invariant Specifications

### 2.1 Feature-Detected LoAF & PII-Stripping Sanitizer
The collector feature-detects `long-animation-frame` via:
```javascript
const supportsLoaf = typeof PerformanceObserver !== 'undefined' &&
  Array.isArray(PerformanceObserver.supportedEntryTypes) &&
  PerformanceObserver.supportedEntryTypes.includes('long-animation-frame');
```
When supported, the observer listens to `long-animation-frame` with `buffered: false`. For each entry:
1. Normalize timestamps relative to session origin: $t = \text{round}(e.\text{startTime} - \text{origin})$.
2. Extract durations: `duration`, `renderStart`, `styleAndLayoutStart`, `blockingDuration`.
3. Sanitize the `scripts` attribution array:
   - Strip all query parameters (`\?.*$`) and hash fragments (`#.*$`) from `sourceURL`.
   - Disallow non-HTTP(S) / non-extension schemes (reject `data:`, `blob:`, `javascript:`).
   - Strip ASCII control characters (`[\x00-\x1F\x7F]`) and cap string lengths (`sourceURL` $\le 512$, `sourceFunctionName` $\le 100$, `invoker` $\le 100$).
   - Bound the number of script timings per LoAF entry to $\le 10$ to prevent unbounded memory amplification.
4. Record `support['long-animation-frame'] = true` (or `false` if unsupported / throws).

### 2.2 ScrollTimeline & ViewTimeline Animation Sampling
When inspecting `document.getAnimations()` during periodic sampling ($100\text{ ms}$ interval):
1. Detect whether `a.timeline` is an instance of `ScrollTimeline` or `ViewTimeline`, or if `a.timeline.source` is present.
2. Resolve timeline classification:
   - `'scroll'`: if `ScrollTimeline` or container scroll-linked.
   - `'view'`: if `ViewTimeline` or subject visibility-linked.
   - `'document'`: standard wall-clock time timeline.
3. Handle non-numeric durations and progress:
   - If `timing.duration` is `'auto'` or non-numeric, record `duration: null`.
   - If `a.currentTime` is a `CSSNumericValue` / `CSSUnitValue` with percentage unit, convert to numeric progression $[0, 100]$.
   - Extract timeline axis: `'block'`, `'inline'`, `'x'`, `'y'` if defined.
4. Record `support.scrollTimeline = typeof window.ScrollTimeline !== 'undefined'` and `support.viewTimeline = typeof window.ViewTimeline !== 'undefined'`.

### 2.3 Dynamic DPR and Resolution Tracking
To detect display scaling transitions with zero per-frame polling:
1. Query initial DPR: $d_0 = \text{round}(\text{window.devicePixelRatio} \cdot 100) / 100$.
2. Construct dynamic media query: $M = \text{window.matchMedia}(\text{`}(resolution: \${d_0}dppx)\text{`})$.
3. Register `'change'` event listener. When triggered:
   - Read new DPR $d_1 = \text{round}(\text{window.devicePixelRatio} \cdot 100) / 100$.
   - Bound $d_1 \in [0.1, 10.0]$ against corrupt or non-finite readings.
   - Emit `{ kind: 'dpr', time: now(), dpr: d_1, width: innerWidth, height: innerHeight }`.
   - Detach previous media query listener and attach a new listener parameterized with $d_1$.
4. Listen to `window.visualViewport` `'resize'` events (throttled) to capture mobile/pinch zoom factor changes without polling.

---

## 3. Epistemic Verification Strategy
1. **Falsification Test 1 (LoAF PII Sanitization):** Ingest synthetic LoAF entry with secret query tokens (`?token=SECRET_KEY#private`). Assert stored report completely excludes secret strings, bounds script array, and retains valid numeric durations.
2. **Falsification Test 2 (ScrollTimeline Compatibility):** Ingest synthetic animations backed by mock `ScrollTimeline` with `currentTime` as `CSSUnitValue` (`{ value: 72, unit: 'percent' }`) and `duration: 'auto'`. Assert zero exceptions, correct timeline identification, and normalized progression.
3. **Falsification Test 3 (Dynamic DPR Transition):** Trigger resolution change event. Assert new `dpr` event emitted, media query re-armed, and schema validation passes.
4. **Falsification Test 4 (Installed Chromium Verification):** Run installed extension under real Chromium Playwright harness; verify popup start/stop, isolated world containment, zero PII, and zero outbound network calls.
5. **Mutation Testing:** 4 targeted mutation kills verifying that removing query stripping, disabling CSSUnitValue safety, removing DPR bounds, or dropping feature detection fails CI immediately.
