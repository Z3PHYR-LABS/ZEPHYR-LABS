# KB-0018 — Dimension Scroll-Driven Narrative Stages, Responsive Camera Framing, and WCAG Reduced Motion

- **ID:** `KB-0018`
- **Product:** `dimension`
- **Task:** `dimension-5`
- **Date:** 2026-12-24
- **Status:** Verified with local falsification suite (`dimension/story.test.cjs`), mutation checks (`scripts/mutate-dimension-story.cjs`), and Playwright offline export tests (`desktop/offline-export.test.cjs`)

## Problem
In interactive 3D WebGL presentations and product showcases, rigid manual orbit/pan controls fail to guide users through structured spatial narratives. Adding scroll-driven camera paths introduces critical failure modes:
1. **Viewport Aspect Ratio Clipping:** Fixed camera distances calibrated on landscape viewports clip models or bounding envelopes on narrow mobile or vertical portrait displays ($W/H < 1$).
2. **Euler Discontinuity & Multi-Revolution Spinning:** Interpolating yaw angles across $\pm \pi$ boundaries without spherical shortest-arc modulo logic causes the camera to spin $350^\circ$ rather than stepping $10^\circ$. Pitch angles beyond $\pm \frac{\pi}{2}$ invert camera orientation (gimbal flip).
3. **Vestibular Disorientation & Accessibility Violations:** Continuous scroll-linked spatial transforms trigger vestibular dysfunction for users with motion sensitivity, violating WCAG 2.1 SC 2.3.3 (Animation from Interactions).
4. **Stored XSS via Narrative Payloads:** Untrusted story stage titles and markdown narrative text injected into DOM stage cards or HTML export documents can execute arbitrary scripts if not strictly sanitized.
5. **Memory Leaks Across Scrollytelling Cycles:** Continuously evaluating intermediate poses and recreating DOM cards across 25+ scroll cycles can cause unbounded memory growth and GPU buffer leaks.
6. **Strict CSP Violation:** Using inline `element.style.display = "none"` violates Electron/browser strict Content Security Policy (`style-src 'self'`).

## Primary Sources (3+ Independent)
1. **W3C — Web Content Accessibility Guidelines (WCAG) 2.1 (SC 2.3.3: Animation from Interactions):** https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions.html
   - Motion animation triggered by interaction can be disabled unless the animation is essential to the functionality or the information being conveyed.
   - Requires honoring the CSS `@media (prefers-reduced-motion: reduce)` user setting by avoiding continuous camera flying and immediately presenting discrete target states.
2. **Khronos Group — WebGL 1.0 Specification & Perspective Projection Mathematics:** https://registry.khronos.org/webgl/specs/latest/1.0/
   - Defines standard pinhole perspective projection frustum mapping.
   - For vertical field of view $\alpha$ and aspect ratio $A = W / H$, horizontal half-angle satisfies $\tan(\theta_h) = \tan(\alpha / 2) \cdot A$. The limiting half-frustum angle is $\gamma = \min(\alpha / 2, \arctan(\tan(\alpha / 2) \cdot A))$.
   - Bounding sphere of radius $R$ fits inside frustum without near/far clipping when distance satisfies $d \ge \frac{R}{\sin(\gamma)}$.
3. **Ken Shoemake — Animating Rotation with Quaternion Curves (ACM SIGGRAPH 1985):** https://doi.org/10.1145/325334.325242
   - Demonstrates shortest-arc geodesic interpolation on $S^2$ and $S^3$.
   - For angular representations, shortest angular distance requires wrapping differences to $[-\pi, +\pi]$.
4. **OWASP — Cross-Site Scripting Prevention Cheat Sheet:** https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html
   - Context-aware HTML entity encoding for dynamic text injection into DOM elements. All narrative titles and descriptions must be sanitized prior to innerHTML or DOM assignment.

## Alternatives Compared (2+)
| Approach | Viewport Responsiveness | WCAG SC 2.3.3 Compliance | Spherical Continuity | Security & CSP | Verdict |
|---|---|---|---|---|---|
| **A. Modular Story Engine (`dimension/story.js`) with responsive framing and discrete snapping** | High (analytical $d_{\text{eff}} = \max(d, \frac{R \cdot 1.15}{\sin\gamma})$) | Full (snaps to discrete chapter poses under `prefers-reduced-motion`) | Guaranteed ($[-\pi, \pi]$ wrapping, $[-\frac{\pi}{2} + \epsilon, \frac{\pi}{2} - \epsilon]$ pitch clamping) | Full (HTML entity encoding, class-based `.hidden` toggles, strict CSP) | **Selected** |
| **B. Unbounded CSS Scroll-Driven Animations or pure linear lerp** | Low (ignores canvas aspect ratio, clips on portrait) | Fails (continuous rotation forces motion illness) | Fails (linear interpolation spins around boundary) | Moderate | **Rejected** |
| **C. Heavy Third-Party Scrollytelling Library (ScrollMagic / GSAP)** | Moderate | Variable | Variable | Fails (violates zero-runtime-dependency and offline single-file constraints) | **Rejected** |

## Key Invariants & Hardening
- **Exact Poses at Progress Milestones:**
  - `sampleCamera(story, 0.0)` strictly yields Stage 0 parameters (Distance 4.0, Target `[0, 0, 0]`, Yaw 0.0, Pitch 0.2).
  - `sampleCamera(story, 0.5)` strictly yields Stage 1 parameters (Distance 3.2, Target `[0, 0.2, 0]`, Yaw 1.2, Pitch 0.35).
  - `sampleCamera(story, 1.0)` strictly yields Stage 2 parameters (Distance 2.4, Target `[0, 0.4, 0]`, Yaw 2.8, Pitch 0.1).
- **Spherical Shortest-Arc Yaw:** Yaw deltas wrap strictly within $[-\pi, +\pi]$ using remainder-modulo math:
  $$\Delta \theta = (\theta_{\text{to}} - \theta_{\text{from}}) \pmod{2\pi}$$
  $$\text{if } \Delta \theta > \pi \implies \Delta \theta -= 2\pi; \quad \text{if } \Delta \theta < -\pi \implies \Delta \theta += 2\pi$$
- **Pitch Clamping:** Pitch is strictly bounded within $[-1.49, +1.49]$ radians ($\approx \pm 85.37^\circ$) to eliminate camera gimbal inversion.
- **Responsive Framing:**
  $$\gamma = \min\left(\frac{\alpha}{2}, \arctan\left(\tan\left(\frac{\alpha}{2}\right) \cdot \frac{W}{H}\right)\right)$$
  $$d_{\text{eff}} = \max\left(d, \frac{R \cdot 1.15}{\sin\gamma}\right)$$
  Guarantees model never clips on narrow screens.
- **WCAG Reduced Motion:** When `options.reducedMotion` is true or `prefers-reduced-motion: reduce` is detected, `sampleCamera` snaps immediately to the nearest discrete stage without continuous motion interpolation.
- **Stored XSS Sanitization:** `validateStory` enforces string length limits and entity-encodes narrative text (`&`, `<`, `>`, `"`, `'`).
- **Strict CSP Compliance:** No inline `style="display:none"`; DOM visibility is controlled strictly via `.hidden` class toggling.
- **Memory Boundedness:** 25-cycle scrollytelling stress loop verifies heap growth strictly $< 10$ MB.
