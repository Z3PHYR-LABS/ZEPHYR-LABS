# ADR-0023: Dimension Offline Standalone HTML and ESM Export Engine, Stored XSS Defense, and WCAG AA Accessibility

- **Status:** Accepted
- **Date:** 2026-12-24
- **Product:** Dimension
- **Task:** `dimension-6` (Offline HTML/ESM Export, XSS Defense, WCAG AA, Reduced Motion, 25 Load Cycles)
- **Deciders:** `antigravity-gemini-4` (Principal Autonomous Fast Cloud Builder)
- **Epistemic Status:** Automated CI Verified; Independent AI Review Pending

---

## Context & Problem Statement

Zephyr Dimension allows engineers and creative designers to create animated 3D WebGL scenes, evaluate spherical quaternion trajectories, inspect glTF 2.0 PBR assets, and author scrollytelling narratives. Prior to Round 23, export was implemented via an inline string concatenation snippet inside `dimension/app.js` generating an offline HTML file. However, expanding Dimension to full production delivery requires a robust, modular export engine fulfilling several rigorous engineering criteria:
1. **Dual Export Formats (HTML and ESM):** Users must be able to export their work as a self-contained single-file HTML document (playable directly from disk or static hosting) AND as an offline ECMAScript Module (`.js` / `.mjs`) with named exports (`scene`, `createDimensionPlayer`) that can be integrated into modern web applications and bundlers without npm or CDN dependencies.
2. **Stored XSS & Script Tag Breakout Immunity:** Scene metadata (names, titles, descriptions, custom parameters) must be safely escaped against HTML entity injection, attribute breakout, and inline `<script>` tag closing breakout (`</script>`), and Unicode line/paragraph separators (`\u2028`, `\u2029`).
3. **Strict Content Security Policy (CSP):** Exported single-file HTML must declare a strict CSP: `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; object-src 'none';`.
4. **WCAG 2.1 AA & Axe-Core Accessibility:**
   - Landmark roles (`<main role="main">`, `<canvas role="img" aria-label="...">`).
   - Accessible heading hierarchy (`<h1>`, `<h2>`).
   - Keyboard accessible skip navigation link (`<a href="#main" class="skip-link">`).
   - High text contrast ($\ge 4.5:1$).
   - Focusable story cards with `role="region"`, `aria-roledescription="story chapter"`, and `aria-current="step"`.
5. **WCAG 2.1 SC 2.3.3 Reduced-Motion Enforcement:** Continuous animation in time mode is suppressed or paused at $t = 0$; scroll mode snaps camera and object transforms to discrete chapter keyframes.
6. **Bounded GPU/Memory Lifecycle (25 Load Cycles):** The player must provide an explicit `destroy()` method that releases WebGL buffers, shaders, programs, and context via `WEBGL_lose_context`, cancels `requestAnimationFrame`, and detaches DOM listeners, guaranteeing heap growth $< 10$ MB and freeze $< 150$ ms over 25 consecutive cycles.

---

## Considered Alternatives

1. **Alternative 1: External CDN Bundling (`unpkg.com`, `cdnjs.cloudflare.com`)**
   - *Pros:* Small generated file size (~5 KB).
   - *Cons:* Complete violation of offline-first principles; fails under air-gap, local disk `file:///`, or offline field environments; vulnerable to CDN downtime and supply-chain attacks.
   - *Verdict:* REJECTED.

2. **Alternative 2: String Eval / Function Constructor (`eval()`, `new Function()`)**
   - *Pros:* Simple dynamic code execution.
   - *Cons:* Directly violates Level 1 security hard floor (`no eval`); blocked by strict CSP; risks prototype pollution and remote code execution.
   - *Verdict:* REJECTED.

3. **Alternative 3: Universal Offline Standalone Export Engine (`dimension/export.js`, `dimension/core/export.js`)**
   - *Pros:* 100% offline, zero external requests; strict CSP; embedded self-contained math, geometry, and WebGL runtime; generates both single-file HTML and portable ESM; axe-compliant semantic markup; WCAG 2.1 SC 2.3.3 reduced motion; explicit `destroy()` lifecycle with zero leaks over 25 cycles.
   - *Cons:* Export file size is ~40-60 KB, which is well within performance budgets for 3D web applications.
   - *Verdict:* ACCEPTED.

---

## Decision

1. **Module Architecture:**
   - Create `dimension/export.js` and `dimension/core/export.js` exposing:
     - `exportHTML(scene, options)`: Generates single-file standalone HTML document.
     - `exportESM(scene, options)`: Generates standalone ECMAScript Module (`.js` / `.mjs`).
     - `exportESMHTML(scene, options)`: Generates HTML page that runs the standalone ESM export via `<script type="module">`.
     - `validateExportScene(scene)`: Validates and sanitizes scene structure before export.
     - `createScenePlayer(canvas, scene, options)`: Universal player engine providing `play()`, `pause()`, `seek(progress)`, `destroy()`.
   - Re-export `DimensionExport` via `DimensionCore.export`.
   - Attach export buttons in `dimension/index.html` and `dimension/app.js` (`#export` for HTML, `#export-esm` for ESM).

2. **Stored XSS Sanitization Invariants:**
   - In HTML context: Encode `&`, `<`, `>`, `"`, `'`.
   - In JSON `<script>` context: Encode `<` as `\u003c`, `>` as `\u003e`, `&` as `\u0026`, `\u2028` as `\u2028`, `\u2029` as `\u2029`.
   - Exactly one `<script>` tag in standalone HTML exports (conforming to `desktop/offline-export.test.cjs`).

3. **Lifecycle Management:**
   - `destroy()` cancels rAF, removes listeners, calls `gl.deleteBuffer`, `gl.deleteShader`, `gl.deleteProgram`, and triggers `WEBGL_lose_context` when available.

---

## Consequences & Verification

- **Falsification Tests (`dimension/export.test.cjs`):**
  - Falsification 1: Reject stored XSS injection in titles, descriptions, object IDs, and custom fields across HTML and ESM exports.
  - Falsification 2: Validate strict CSP headers and zero external URLs in exported HTML.
  - Falsification 3: Validate WCAG 2.1 AA accessibility (landmarks, skip link, headings, canvas role/label, card ARIA attributes).
  - Falsification 4: Validate WCAG 2.1 SC 2.3.3 reduced motion in both time mode and scroll mode.
  - Falsification 5: Validate standalone ESM exports execute cleanly without external dependencies.
  - Falsification 6: Validate 25 load/render/destroy cycles maintain heap growth $< 10$ MB and freeze $< 150$ ms.
- **Mutation Kill Rate:** Verify 100% kill rate in `scripts/mutate-dimension-export.cjs`.
- **E2E & Offline Playwright:** Verify offline export checks in `desktop/offline-export.test.cjs`.
