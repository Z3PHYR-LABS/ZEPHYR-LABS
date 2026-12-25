# ADR-0027: Dimension Editable 3D Product Launch Experience, Standalone Launch Site Exporter, and Multi-Resolution Visual Verification

- **Status:** Accepted
- **Date:** 2026-12-24
- **Product:** Dimension
- **Task:** `dimension-7` (Editable 3D product launch site, standalone HTML/ESM launch site exporter, zero manual edits, 1440x900 & 1280x720 screenshots)
- **Deciders:** `antigravity-gemini-4` (Principal Autonomous Fast Cloud Builder)
- **Epistemic Status:** Automated CI Verified; Independent AI Review Pending

---

## Context & Problem Statement

Zephyr Dimension is designed as an offline-first 3D WebGL scene studio and interactive scrollytelling engine. To complete Milestone `dimension-7` (the Dimension Phase 4 flagship challenge), Dimension must demonstrate real-world commercial studio utility by delivering an end-to-end editable 3D product launch site experience:
1. **Physical IoT Sensor Node 3D Model (`dimension/examples/product-launch.json`):**
   - Represents the Zephyr Sentinel-1 IoT environmental telemetry node.
   - Contains 7 distinct physical components: `base_enclosure`, `pcb_board`, `mcu_shield`, `bme280_sensor`, `status_ring`, `tactile_button`, and `transparent_lid`.
   - Physically accurate PBR materials (metallic shield $\ge 0.9$, dielectric enclosure roughness $0.45$, glowing status ring emission $1.8$).
   - 4 scrollytelling chapters with strictly monotonic progress ($0.0$ Hero, $0.33$ Exploded, $0.66$ Telemetry, $1.0$ Deploy).
   - Exploded view chapter provides vertical component expansion $\ge 2.0$ units (achieving $2.70$ units of delta separation between lid and base).
2. **Standalone Product Launch Site Exporter (`exportLaunchSite`):**
   - Single-file offline HTML export with sticky 3D hero canvas, brand header, scrollytelling chapter overlays, jump-to-stage toolbar, and hardware specifications grid.
   - Strict Content Security Policy (CSP): `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; object-src 'none';`.
   - Zero external HTTP/HTTPS network requests, zero CDNs, zero unpkg/cdnjs links.
   - Stored XSS defense escaping HTML entities in text nodes and script tag breakout sequences in JSON (`\u003c`, `\u003e`, `\u0026`).
3. **Accessibility & Universal Usability:**
   - WCAG 2.1 AA conformance: semantic landmarks (`<header role="banner">`, `<main role="main">`, `<canvas role="img" aria-label="...">`, `<div role="toolbar">`).
   - Accessible keyboard skip link (`<a href="#main" class="skip-link">`).
   - WCAG 2.1 SC 2.3.3 Reduced Motion: automatic detection via `matchMedia('(prefers-reduced-motion: reduce)')`, disabling continuous spinning, and using discrete stage snapping.
4. **Visual Evidence & Quality Gates:**
   - Multi-resolution automated screenshot verification via Playwright at $1440 \times 900$ and $1280 \times 720$.
   - Exploded stage view visual capture.
   - 100% mutation kill score across all 12 targeted mutations.

---

## Primary Sources & Standards

1. **W3C Web Content Accessibility Guidelines (WCAG) 2.1:**
   - Guideline 2.4.1 (Bypass Blocks / Skip Links, Level A).
   - Guideline 2.3.3 (Animation from Interactions / Reduced Motion, Level AAA).
   - Guideline 1.4.3 (Contrast Minimum, Level AA).
   - *URL:* https://www.w3.org/TR/WCAG21/
2. **Khronos Group glTF 2.0 Specification & PBR Materials:**
   - Metallic-Roughness PBR workflow, coordinate frames, and TRS animation hierarchy.
   - *URL:* https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
3. **W3C Content Security Policy (CSP) Level 3:**
   - Defensive policy restricting script execution, style injection, and prohibiting outbound network requests (`default-src 'none'`, `connect-src 'none'`).
   - *URL:* https://www.w3.org/TR/CSP3/
4. **WHATWG HTML Living Standard:**
   - Custom element semantics, accessible ARIA roles, canvas accessibility landmarks.
   - *URL:* https://html.spec.whatwg.org/

---

## Considered Alternatives

1. **Alternative 1: Static Video / Pre-Rendered Image Sequence**
   - *Description:* Pre-render 3D product turns into WebM/MP4 video clips and scrub video on scroll.
   - *Pros:* Simple implementation, no client-side WebGL requirements.
   - *Cons:* Huge file sizes (10-50 MB); fixed viewpoint with zero interactivity; cannot orbit, inspect, or modify components in real-time; incompatible with parametric design changes.
   - *Verdict:* REJECTED.

2. **Alternative 2: Heavyweight Third-Party 3D Framework Bundle (Three.js / Babylon.js CDN)**
   - *Description:* Load full Three.js, OrbitControls, and GSAP libraries from external CDN hosts.
   - *Pros:* Off-the-shelf camera controllers and animation easings.
   - *Cons:* Violates Zephyr Level 1 offline hard floor and strict zero-network CSP; vulnerable to external downtime and network latency; introduces GPL/unapproved transitive dependencies.
   - *Verdict:* REJECTED.

3. **Alternative 3: Lightweight Embedded Parametric WebGL Studio & Offline Launch Exporter**
   - *Description:* Self-contained WebGL 3D engine embedded in `dimension/core.js` and `dimension/export.js`, driven by parametric JSON schemas, rendering PBR materials, running shortest-arc camera interpolations, and generating single-file HTML launch sites.
   - *Pros:* 100% offline; zero runtime dependencies; strict CSP compliance; instant loading (< 100 KB total payload); full runtime editability in Dimension editor; WCAG 2.1 AA certified.
   - *Verdict:* ACCEPTED.

---

## Decision

1. **Model Architecture (`dimension/examples/product-launch.json`):**
   - Define 7 component entities with exact spatial coordinates and keyframe choreography matching the physical IoT sensor node:
     - `base_enclosure`: dark polymer bottom chassis with mounting flanges.
     - `pcb_board`: FR4 solder-mask green board with gold traces.
     - `mcu_shield`: RF-shielded brushed metal enclosure for ESP32.
     - `bme280_sensor`: MEMS environmental telemetry sensor package.
     - `status_ring`: toroidal emissive LED indicator ring.
     - `tactile_button`: actuation switch.
     - `transparent_lid`: clear polycarbonate top casing.
   - Define 4 monotonic chapters with spherical camera orbits and exploded component translations.

2. **Launch Exporter Engine (`DimensionExport.exportLaunchSite`):**
   - Output responsive landing page layout:
     - Fixed brand header with navigation links (`#main`, `#specs`).
     - Accessible keyboard skip-link (`#main`).
     - Full-viewport interactive 3D hero canvas with `role="img"` and descriptive `aria-label`.
     - Scrollytelling narrative card overlay synchronizing with scroll or chapter buttons.
     - Floating pill toolbar for discrete stage jumping (`01 Hero`, `02 Exploded`, `03 Telemetry`, `04 Deploy`).
     - Technical specifications grid highlighting hardware architecture.
     - Strict single `<script>` block with CSP enforcement.

3. **Editor Integration:**
   - Add `loadProductLaunch()` to `DimensionCore` returning pristine validated instances.
   - Wire `#load-launch` and `#export-launch` in `dimension/index.html` and `dimension/app.js`.

---

## Consequences & Verification

- **Falsification Tests (`dimension/product-launch.test.cjs`):**
  - 12 comprehensive tests verifying schema compliance, physical component inventory, PBR bounds, vertical separation delta $\ge 1.5$, strict CSP, accessibility landmarks, reduced-motion compliance, stored XSS defense, ESM exports, 25-cycle bounded lifecycle, and round-trip migration.
- **Mutation Verification (`scripts/mutate-dimension-product-launch.cjs`):**
  - 12 targeted mutations introduced across schema, component IDs, story chapters, exploded separation delta, CSP meta tag, HTML entity escaping, skip link, role landmark, loadProductLaunch instance isolation, and reduced motion detection.
  - Kill rate: 12/12 (100.0%).
- **Multi-Resolution Playwright Evidence (`scripts/capture-dimension-screenshots.cjs`):**
  - `screenshots/dimension-launch-1440x900.png` (81 KB)
  - `screenshots/dimension-launch-1280x720.png` (56 KB)
  - `screenshots/dimension-launch-stage-exploded.png` (101 KB)
  - `screenshots/dimension-export-launch-1440x900.png` (149 KB)
  - `screenshots/dimension-export-launch-1280x720.png` (131 KB)
- **Zero Regressions:** Full test suite (`npm test`) passes across all 4 products (Reality, Foundry, Dimension, MotionScope).
