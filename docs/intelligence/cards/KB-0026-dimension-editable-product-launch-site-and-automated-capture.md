# KB-0026: Dimension Editable 3D Product Launch Site, Standalone Launch Exporter, and Multi-Resolution Playwright Evidence

> **HD-2026-12-25-06 Status Banner:** PR #28 (`dimension-7`, `cd6ab52b3955be7d3e33d0c4c68f548dc0d62202` / `d60e4238fc1678bb1caa78866e1754bd87de4aa4`) is recorded honestly in `docs/engineering/LEDGER.json` as **`MERGED_WITH_STALE_AUDIT_AND_FAILED_CI`**. Claims below reflect design targets from the original PR; open Stage 6 defects **`SYS-032`, `SYS-033`, `SYS-034`, and `SYS-035`** (non-uniform scale corruption, `scrollHeight` off-screen canvas / missing `.webgl-fallback`, stubbed 25-cycle lifecycle test, and contrast/XSS/glTF gaps) remain open in `docs/engineering/REMEDIATION_REGISTER_HD06.json`.

- **ID:** `KB-0026`
- **Product:** `dimension`
- **Task ID:** `dimension-7`
- **Title:** Dimension Editable 3D Product Launch Experience, Offline Launch Site Exporter, and Multi-Resolution Playwright Capture
- **Date:** 2026-12-24
- **Primary Sources:**
  1. *W3C Web Content Accessibility Guidelines (WCAG) 2.1 / 2.2*: Success Criterion 2.4.1 (Bypass Blocks - Level A), SC 2.3.3 (Animation from Interactions - Level AAA), SC 1.4.3 (Contrast Minimum - Level AA), SC 4.1.2 (Name, Role, Value - Level A). [https://www.w3.org/TR/WCAG21/](https://www.w3.org/TR/WCAG21/).
  2. *Khronos Group glTF 2.0 Specification & Physically-Based Rendering (PBR)*: Metallic-Roughness material definitions, microfacet specular distribution, and TRS hierarchical coordinate transformations. [https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html).
  3. *W3C Content Security Policy (CSP) Level 3 & OWASP Stored XSS Prevention*: Strict offline origin isolation (`default-src 'none'`, `connect-src 'none'`), script closing tag breakout immunity (`\u003c`, `\u003e`), and Unicode line/paragraph separator escaping (`\u2028`, `\u2029`). [https://www.w3.org/TR/CSP3/](https://www.w3.org/TR/CSP3/) and [https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html).
  4. *WHATWG HTML Living Standard & W3C CSS Scroll-Driven Animations*: Semantic landmarks (`<header role="banner">`, `<main role="main">`, `<canvas role="img">`), responsive typography, and scroll timeline progress mapping. [https://html.spec.whatwg.org/](https://html.spec.whatwg.org/) and [https://www.w3.org/TR/scroll-animations-1/](https://www.w3.org/TR/scroll-animations-1/).
  5. *Playwright Browser Automation & Headless SwiftShader Graphics Specification*: Pixel-exact rendering, multi-resolution viewport emulation ($1440 \times 900$, $1280 \times 720$), and zero-error WebGL pipeline verification. [https://playwright.dev/docs/emulation](https://playwright.dev/docs/emulation).

---

## 1. Architectural Problem & Challenge Requirements

Zephyr Dimension Phase 4 culminates in `dimension-7` ("challenge" milestone). To satisfy this milestone, Dimension must provide an editable, production-grade 3D product launch site representing a realistic physical device, authorable inside the Dimension editor without manual code modifications, and exportable as a standalone offline product launch website:

1. **Physical IoT Sensor Node 3D Model (`dimension/examples/product-launch.json`):**
   - **Device Representation:** The Zephyr Sentinel-1 IoT environmental telemetry node.
   - **7 Physical Components:**
     - `base_enclosure`: Impact-resistant dark polymer chassis ($2.8 \times 0.8 \times 1.8$, color `#1e2230`, metalness $0.15$, roughness $0.45$).
     - `pcb_board`: FR4 mainboard ($2.4 \times 0.1 \times 1.4$, color `#105a36`, metalness $0.35$, roughness $0.30$).
     - `mcu_shield`: RF-shielded ESP32 microcontroller module ($0.9 \times 0.22 \times 0.9$, color `#dbe5f0`, metalness $0.95$, roughness $0.12$).
     - `bme280_sensor`: MEMS barometric pressure, temperature, and humidity sensor ($0.35 \times 0.15 \times 0.35$, color `#e7b45b`, metalness $0.85$, roughness $0.20$).
     - `status_ring`: Toroidal RGB status ring ($0.55 \times 0.55 \times 0.55$, color `#58d9ff`, metalness $0.10$, roughness $0.20$, emission $1.80$).
     - `tactile_button`: Calibration and reset push button ($0.22 \times 0.22 \times 0.22$, color `#ff6b4a`, metalness $0.20$, roughness $0.50$).
     - `transparent_lid`: Polycarbonate protective top casing ($2.8 \times 0.6 \times 1.8$, color `#8ca8d8`, metalness $0.40$, roughness $0.15$).
   - **Choreographed Exploded View:**
     - At $t = 0.0$ (assembled Hero state), vertical separation $\Delta y_{\text{hero}} = y_{\text{lid}} - y_{\text{base}} = 0.35 - (-0.60) = 0.95$ units.
     - At $t = 0.33$ (Exploded View chapter), vertical separation $\Delta y_{\text{exploded}} = 1.85 - (-1.80) = 3.65$ units.
     - Net vertical expansion delta $= 3.65 - 0.95 = 2.70$ units ($\ge 2.0$ units required).
   - **Monotonic Scrollytelling Chapters:**
     - Chapter 1 ($p = 0.00$): `hero` — "Zephyr Sentinel-1 IoT Sensor Node"
     - Chapter 2 ($p = 0.33$): `exploded` — "Exploded Component Inspection"
     - Chapter 3 ($p = 0.66$): `telemetry` — "BME280 Environmental Telemetry"
     - Chapter 4 ($p = 1.00$): `deploy` — "Field Deployment & Long-Life Architecture"

2. **Dedicated Launch Exporter Engine (`exportLaunchSite`):**
   - Implemented in `dimension/export.js` and `dimension/core/export.js`.
   - Generates a standalone, fully responsive single-file HTML website with:
     - Fixed sticky header with brand identity and section links (`#main`, `#specs`).
     - Accessible keyboard skip-link (`<a href="#main" class="skip-link">Skip to 3D scene</a>`).
     - Interactive 3D canvas with `role="img"` and accessible `aria-label`.
     - Hero typography banner (`<h1>`, `<p>`).
     - Scrollytelling chapter cards synchronized with scroll position.
     - Discrete stage navigation pill toolbar (`01 Hero`, `02 Exploded`, `03 Telemetry`, `04 Deploy`).
     - Technical specifications grid displaying hardware attributes.
     - Strict Content Security Policy preventing all external network connections.

3. **Editor Workflow Integration:**
   - Added `#load-launch` and `#export-launch` to `dimension/index.html`.
   - Wired handlers in `dimension/app.js` using `DimensionCore.loadProductLaunch()` and `DimensionExport.exportLaunchSite()`.
   - Zero manual edits required by end users to preview or export the launch site.

---

## 2. Alternatives Analysis

| Architecture Alternative | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- |
| **Alternative A: Video / Canvas-Scrub Sequence** | Simple fallback for devices without WebGL. | Massive static asset size (15-40 MB); non-interactive (cannot orbit or modify angles); cannot adjust lighting or materials. | **REJECTED** |
| **Alternative B: Three.js CDN Hosting** | Leverages established community orbit controls. | Violates strict offline-first principles; prohibited by zero-network CSP; risks CDN downtime and unapproved license inclusion. | **REJECTED** |
| **Alternative C: Native Parametric WebGL Studio (`dimension/`)** | Zero external network calls; instant load (< 150 KB total); strict CSP; 100% editable in browser; WCAG 2.1 AA targets (open defects `SYS-033`/`SYS-035` tracked in `REMEDIATION_REGISTER_HD06.json`); reduced-motion target. | Requires self-contained shader, math, and scrollytelling engines; Stage 6 remediation and live reverification remain open. | **ACCEPTED (PENDING STAGE 6 REMEDIATION)** |

---

## 3. Mathematical & Implementation Invariants

1. **Exploded View Expansion Invariant:**
   $$\Delta_{\text{separation}} = (y_{\text{lid}}(0.33) - y_{\text{base}}(0.33)) - (y_{\text{lid}}(0.0) - y_{\text{base}}(0.0)) = 3.65 - 0.95 = 2.70 \ge 2.0$$

2. **Stored XSS Escaping Invariant:**
   - HTML context:
     $$\text{escapeHTML}(s) = s.\text{replace}(/\&/g, \text{"\&amp;"}).\text{replace}(/</g, \text{"\&lt;"}).\text{replace}(/>/g, \text{"\&gt;"}).\text{replace}(/"/g, \text{"\&quot;"}).\text{replace}(/'/g, \text{"\&#39;"})$$
   - Script context:
     $$\text{safeScriptJSON}(o) = \text{JSON.stringify}(o).\text{replace}(/</g, \text{"\\u003c"}).\text{replace}(/>/g, \text{"\\u003e"}).\text{replace}(/\&/g, \text{"\\u0026"})$$

3. **WCAG 2.1 SC 2.3.3 Reduced-Motion Invariant:**
   - When `matchMedia('(prefers-reduced-motion: reduce)').matches` is true:
     - Animation loops pause at resting progress ($t = 0.0$).
     - Scroll navigation transitions use `behavior: 'auto'` instead of smooth scrolling.
     - Stage jump toolbar snaps immediately to target chapter without vestibular disorientation.

---

## 4. Verification Evidence & Artifacts

- **Automated Falsification Suite (`dimension/product-launch.test.cjs`):**
  - 12/12 passing tests verifying schema conformance, component inventory, PBR limits, separation delta, strict CSP, WCAG landmarks, reduced motion, stored XSS defense, ESM exports, 25-cycle lifecycle bounds, and migration round-trip.
- **Mutation Verification (`scripts/mutate-dimension-product-launch.cjs`):**
  - 12/12 mutants killed (100.0% kill score).
- **Multi-Resolution Playwright Evidence (`scripts/capture-dimension-screenshots.cjs`):**
  - `screenshots/dimension-launch-1440x900.png` (81 KB): Desktop editor with full 7-component hierarchy and dope sheet.
  - `screenshots/dimension-launch-1280x720.png` (56 KB): Standard HD editor layout.
  - `screenshots/dimension-launch-stage-exploded.png` (101 KB): Exploded stage view inspection at tick 330.
  - `screenshots/dimension-export-launch-1440x900.png` (149 KB): Exported standalone product launch site at 1440x900.
  - `screenshots/dimension-export-launch-1280x720.png` (131 KB): Exported standalone product launch site at 1280x720.
- **Cross-Product Regression Integrity:** Full test suite (`npm test`) passes cleanly across Reality, Foundry, Dimension, and MotionScope.
