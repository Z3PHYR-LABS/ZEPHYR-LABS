# KB-0022: Dimension Offline Single-File HTML/ESM Export Engine, Stored XSS Defense, and WCAG AA / Reduced Motion Accessibility

- **ID:** `KB-0022`
- **Product:** `dimension`
- **Task ID:** `dimension-6`
- **Title:** Dimension Offline HTML/ESM Export, Stored XSS Immunity, WCAG AA Semantic Landmarks & Reduced-Motion Architecture
- **Date:** 2026-12-24
- **Primary Sources:**
  1. *W3C Web Content Accessibility Guidelines (WCAG) 2.1 / 2.2*: Success Criterion 2.3.3 (Animation from Interactions - Level AAA), SC 1.4.3 (Contrast Minimum - Level AA), SC 2.1.1 (Keyboard Navigation - Level A), SC 2.4.1 (Bypass Blocks - Level A), SC 4.1.2 (Name, Role, Value - Level A). [https://www.w3.org/WAI/WCAG21/quickref/](https://www.w3.org/WAI/WCAG21/quickref/) and [https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions.html](https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions.html).
  2. *OWASP Cross-Site Scripting (XSS) Prevention Cheat Sheet & W3C Content Security Policy (CSP) Level 3*: Context-aware serialization, JSON escaping in `<script>` tags (`\u003c`, `\u003e`, `\u0026`, `\u2028`, `\u2029`), HTML attribute and text encoding, strict offline CSP. [https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html) and [https://www.w3.org/TR/CSP3/](https://www.w3.org/TR/CSP3/).
  3. *TC39 ECMAScript Module Specification (ECMA-262) & WHATWG HTML Living Standard §8.1.3*: Self-contained offline ESM modules, named exports (`export const scene`, `export function createDimensionPlayer`), zero external runtime CDNs or remote imports, deterministic lifecycle control (`createPlayer`, `destroy`). [https://tc39.es/ecma262/#sec-modules](https://tc39.es/ecma262/#sec-modules) and [https://html.spec.whatwg.org/multipage/webappapis.html#module-script](https://html.spec.whatwg.org/multipage/webappapis.html#module-script).
  4. *Khronos Group WebGL 1.0 Specification & MDN WebGL Best Practices*: Deterministic buffer and shader disposal (`deleteBuffer`, `deleteShader`, `deleteProgram`), context lifecycle control with `WEBGL_lose_context`, and bounded heap/GPU resources across 25 mount/unmount cycles. [https://registry.khronos.org/webgl/specs/latest/1.0/](https://registry.khronos.org/webgl/specs/latest/1.0/) and [https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices).

---

## 1. Architectural Problem & Offline Export Requirements

Zephyr Dimension enables parametric 3D scene composition, quaternion curve interpolation, glTF 2.0 PBR asset inspection, and scrollytelling narrative staging. Standalone export is a central pillar of offline-first creative freedom: users must be able to export their 3D scenes either as:
1. **Self-Contained Offline HTML Document:** A zero-dependency single HTML file runnable directly from disk (`file:///`), air-gapped workstations, or static web hosting, containing embedded WebGL shaders, math solvers, and scene metadata.
2. **Offline ECMAScript Module (ESM):** A portable `.js` / `.mjs` module exportable into modern web applications, static site generators, and bundlers without relying on npm registries, CDN links, or external servers.

### Critical Engineering Invariants:
- **Stored XSS & Injection Immunity:** User-supplied metadata (scene backgrounds, object names, chapter titles, descriptions, custom properties) must never be able to break out of HTML tags, attribute quotes, or inline script contexts. In particular, closing script tag breakouts (`</script>`), HTML entity injection, and Unicode line/paragraph separators (`\u2028`, `\u2029` which cause syntax errors in JS strings) must be systematically sanitized.
- **Strict Content Security Policy (CSP):** Exported HTML documents must declare strict offline CSP forbidding outbound connections (`connect-src 'none'`), untrusted object embeds (`object-src 'none'`), and external resources.
- **Axe-Core & WCAG 2.1 AA Accessibility:**
  - Proper document structure: `<!doctype html>`, `<html lang="en">`, `<head>`, `<meta charset="utf-8">`, `<meta name="viewport">`, non-empty `<title>`.
  - Landmarks and hierarchy: `<main id="main" role="main">`, proper heading levels (`<h1>` for title, `<h2>` for narrative chapters), visible keyboard skip link (`<a href="#main" class="skip-link">Skip to 3D scene</a>`).
  - Screen reader naming: `<canvas role="img" aria-label="...">` with dynamic accessible descriptions.
  - Interactive cards: Focusable with `tabindex="0"`, `role="region"`, `aria-roledescription="story chapter"`, `aria-current="step"`, high contrast ratios ($\ge 4.5:1$).
- **WCAG 2.1 SC 2.3.3 Reduced Motion Invariant:**
  - When `prefers-reduced-motion: reduce` is detected or configured:
    - Time-mode: Continuous rotational and translational loops must be paused or stopped at initial resting frame $t = 0$.
    - Scroll-mode: Continuous spherical camera fly-through and object interpolations must be clamped/snapped to discrete chapter keyframes ($p_k \in \{0.0, 0.5, 1.0\}$), completely eliminating vestibulo-ocular disorientation.
- **Bounded Resource Lifecycle (25 Load / Render / Teardown Cycles):**
  - Explicit teardown API (`player.destroy()`) must cancel `requestAnimationFrame`, remove DOM listeners (`scroll`, `resize`), delete WebGL buffers (`gl.deleteBuffer`), shaders (`gl.deleteShader`), and program (`gl.deleteProgram`), and trigger `WEBGL_lose_context` when available.
  - Across 25 consecutive mount/unmount cycles, sustained heap growth must remain $< 10$ MB, and main-thread freeze must remain $< 150$ ms.

---

## 2. Alternatives Analysis

| Architecture Alternative | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- |
| **Alternative A: Remote CDN Script Tags (`https://cdn...`)** | Minimal exported file size. | Violates offline-first requirement; fails under air-gap; vulnerable to CDN outages, tampering, and supply-chain attacks; violates strict CSP `script-src 'self'`. | **REJECTED** |
| **Alternative B: String Eval / Data URL Web Workers (`eval()`, `new Function()`)** | Dynamic execution of arbitrary shader blocks. | Violates Level 1 security floor (`no eval`); blocked by strict CSP; impossible to audit or sandbox; susceptible to prototype pollution and code injection. | **REJECTED** |
| **Alternative C: Universal Offline Export Engine (`DimensionExport`)** | 100% offline, zero network requests; strict CSP; embedded self-contained math and WebGL runtime; dual HTML and ESM generation; axe-compliant WCAG AA semantics; WCAG 2.1 SC 2.3.3 reduced motion; explicit `destroy()` lifecycle with zero leaks over 25 cycles. | Slightly larger exported single-file size (~40-60 KB uncompressed), but thoroughly self-contained, cacheable, and immutable. | **ACCEPTED** |

---

## 3. Mathematical & Implementation Invariants

1. **JSON Script Escaping Invariant:**
   $$\text{safeScriptJSON}(S) = \text{JSON.stringify}(S)
   .replace(/</g, \text{"\\u003c"})
   .replace(/>/g, \text{"\\u003e"})
   .replace(/&/g, \text{"\\u0026"})
   .replace(/\u2028/g, \text{"\\u2028"})
   .replace(/\u2029/g, \text{"\\u2029"})$$
   Guarantees that no substring `</script>` can ever appear inside `<script>...</script>`.

2. **HTML Entity Encoding:**
   $$\text{escapeHTML}(x) = \text{String}(x)
   .replace(/&/g, \text{"&amp;"})
   .replace(/</g, \text{"&lt;"})
   .replace(/>/g, \text{"&gt;"})
   .replace(/"/g, \text{"&quot;"})
   .replace(/'/g, \text{"&#39;"})$$

3. **Lifecycle Teardown & Resource Disposal Invariant:**
   Every player instance created via `createPlayer(canvas, options)` returns a teardown function:
   $$\text{destroy}() \implies \begin{cases}
   \text{cancelAnimationFrame}(\text{animId}) \\
   \text{window.removeEventListener}(\text{"scroll"}, \text{onScroll}) \\
   \text{window.removeEventListener}(\text{"resize"}, \text{onResize}) \\
   \text{gl.deleteBuffer}(b) \quad \forall b \in \text{buffers} \\
   \text{gl.deleteProgram}(\text{prog}), \; \text{gl.deleteShader}(s) \\
   \text{loseContextExtension}?.loseContext()
   \end{cases}$$
