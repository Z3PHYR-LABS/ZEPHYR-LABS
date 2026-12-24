# ADR-0019: Responsive Camera Framing, Spherical Shortest-Arc Interpolation, and WCAG Reduced Motion Story Engine for Dimension

- **Status:** Accepted
- **Date:** 2026-12-24
- **Product:** Dimension
- **Task:** `dimension-5` (Scroll-Driven Story Stages & Responsive Framing)
- **Deciders:** `antigravity-gemini-4` (Principal Autonomous Cloud Builder)
- **Epistemic Status:** Automated CI Verified; Independent AI Review Pending

---

## Context & Problem Statement

Dimension provides a standalone 3D model inspector and glTF editor. Prior to Round 19, camera viewing was limited to manual turntable orbit/pan controls or fixed keyframe interpolations without narrative context. Enabling interactive scrollytelling and guided 3D product presentations requires a dedicated narrative story engine with strict constraints:
1. **Aspect-Ratio Responsive Framing:** Fixed distance viewpoints cause severe model clipping on mobile or vertical portrait displays ($W/H < 1$) where horizontal FOV becomes narrower than vertical FOV.
2. **Spherical Geodesic Continuity:** Interpolating spherical camera coordinates (yaw, pitch) without modular shortest-arc wrapping causes disorienting $350^\circ$ spins across the $\pm \pi$ boundary. Unclamped pitch causes camera inversion past poles.
3. **Accessibility Compliance (WCAG 2.1 SC 2.3.3):** Continuous viewport-scroll-linked 3D rotations induce vestibular distress. Users with `prefers-reduced-motion` must receive immediate discrete stage snapping rather than continuous spatial interpolation.
4. **Offline Export & Stored XSS Security:** The story engine and narrative overlay cards must be exportable into self-contained single-file HTML documents. Untrusted narrative text must be sanitized against stored XSS without violating strict CSP (`style-src 'self'`).
5. **Resource Boundedness:** 25-cycle scrollytelling stress runs must exhibit strictly bounded GPU and memory usage (heap growth $< 10$ MB).

---

## Considered Alternatives

1. **Alternative A: CSS Scroll-Driven Animations or Pure Linear Lerp**
   - *Pros:* Minimal JS code.
   - *Cons:* Fails on canvas aspect ratio changes; cannot adjust perspective projection distance dynamically based on viewport dimensions; prone to gimbal lock and multi-revolution spins across $-\pi / +\pi$; violates WCAG SC 2.3.3 when motion is forced.
2. **Alternative B: Heavy Scrollytelling Library (ScrollMagic / GSAP / Locomotive)**
   - *Pros:* Rich ecosystem of scroll trigger helpers.
   - *Cons:* Introduces hundreds of kilobytes of runtime dependencies; incompatible with zero-dependency offline single-file mandate; licensing overhead; potential Electron IPC/CSP issues.
3. **Selected: Analytical Responsive Story Engine (`dimension/story.js`, `dimension/core/story.js`)**
   - *Pros:* Zero runtime dependencies; pure mathematical camera interpolation; shortest-arc angular wrapping; exact discrete stage snapping at 0%, 50%, and 100% viewport progress; analytical responsive distance clamping based on vertical/horizontal FOV; WCAG 2.1 SC 2.3.3 reduced-motion support; full CSP compliance (class-based styling, zero inline styles); self-contained stringified embedding for standalone offline HTML exports.

---

## Decision

1. **Architecture & Module Separation:**
   - Implement `DimensionStory` in `dimension/story.js` (browser and standalone offline export) and `dimension/core/story.js` (CommonJS bridge for Node.js test runner).
   - Integrate with `DimensionCore`:
     - `DimensionCore.getStory(scene)`: Retrieves sanitized story definition.
     - `DimensionCore.validate(scene)`: Validates story stages, durations, and pose parameters.
     - `DimensionCore.migrate(scene)`: Normalizes legacy scenes by attaching `defaultStory()` when absent.
     - `DimensionCore.draw(scene, time, options)`: Evaluates responsive camera pose when story mode is active.
   - Integrate with `ProceduralRendererAdapter` and `ThreeRendererAdapter` in `dimension/renderer.js` to dynamically frame geometry based on canvas width, height, and focal radius.

2. **Mathematical Invariants:**
   - **Shortest-Arc Yaw:**
     $$\Delta \theta = (\theta_{\text{to}} - \theta_{\text{from}}) \pmod{2\pi}$$
     $$\text{if } \Delta \theta > \pi \implies \Delta \theta -= 2\pi; \quad \text{if } \Delta \theta < -\pi \implies \Delta \theta += 2\pi$$
   - **Pitch Clamping:** Bound pitch strictly to $[-1.49, +1.49]$ radians ($\approx \pm 85.37^\circ$) to avoid pole singularities.
   - **Responsive Framing:**
     $$\gamma = \min\left(\frac{\alpha}{2}, \arctan\left(\tan\left(\frac{\alpha}{2}\right) \cdot \frac{W}{H}\right)\right)$$
     $$d_{\text{eff}} = \max\left(d, \frac{R \cdot 1.15}{\sin\gamma}\right)$$
     Where $\alpha = 45^\circ$, $W/H$ is viewport aspect ratio, and $R$ is bounding sphere radius.
   - **Exact Milestones:**
     - $p = 0.0$: Stage 0 (Overview) — Distance 4.0, Target `[0, 0, 0]`, Yaw 0.0, Pitch 0.2.
     - $p = 0.5$: Stage 1 (Detail) — Distance 3.2, Target `[0, 0.2, 0]`, Yaw 1.2, Pitch 0.35.
     - $p = 1.0$: Stage 2 (Hero) — Distance 2.4, Target `[0, 0.4, 0]`, Yaw 2.8, Pitch 0.1.

3. **Accessibility (WCAG 2.1 SC 2.3.3):**
   - Automatically inspect `options.reducedMotion` or `window.matchMedia('(prefers-reduced-motion: reduce)')`.
   - When active, continuous interpolation is bypassed; the camera snaps directly to the nearest stage keyframe ($k = \text{round}(p \cdot (N - 1))$).

4. **Security & CSP:**
   - Strict entity encoding of all stage titles and descriptions (`&`, `<`, `>`, `"`, `'`).
   - Zero inline styles. Overlay visibility uses `.hidden { display: none !important; }` in `dimension/style.css`.

5. **Offline Export Integration:**
   - Embeds `DimensionStorySource` verbatim inside standalone exported HTML.
   - Generates interactive narrative stage navigation buttons and scrollytelling card sections.

---

## Consequences & Verification

- **Unit Tests:** `dimension/story.test.cjs` verifies all 10 acceptance criteria (schema validation, XSS sanitization, 0/50/100% poses, shortest-arc yaw, pitch clamping, responsive framing, reduced motion, DOM sync, 25-cycle memory boundedness, backward compatibility).
- **Mutation Kill Rate:** `scripts/mutate-dimension-story.cjs` verified 9/9 mutants killed (100% kill rate).
- **Offline Export Tests:** `desktop/offline-export.test.cjs` verified standalone HTML generation, DOM scroll execution, reduced-motion execution, and zero external network requests.
- **Playwright Verification:** `desktop/browser-check.cjs` passed cleanly for Dimension WebGL/editor/GLB/material/export.
