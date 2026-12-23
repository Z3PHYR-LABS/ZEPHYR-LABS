# KB-0006: Dimension Modular Three.js Renderer Adapter, PBR Mapping & Headless Pixel Diffing

## Metadata
- **ID:** `KB-0006`
- **Product:** `dimension`
- **Task ID:** `dimension-2`
- **Title:** Dimension Modular Three.js Renderer Adapter, PBR Mapping & Headless Pixel Diffing
- **Verified Date:** 2026-12-23
- **Primary Sources:**
  1. Three.js Documentation: *WebGLRenderer & MeshStandardMaterial Specifications*, https://threejs.org/docs/#api/en/materials/MeshStandardMaterial and https://threejs.org/docs/#api/en/renderers/WebGLRenderer
  2. Khronos Group: *glTF 2.0 Specification: Appendix B - BRDF Implementation & Metallic-Roughness Material*, https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#metallic-roughness-material
  3. Walter, B., Marschner, S. R., Li, H., & Torrance, K. E. (2007): *Microfacet Models for Refraction through Rough Surfaces*, Eurographics Symposium on Rendering, https://www.cs.cornell.edu/~srm/publications/EGSR07-btdf.pdf
  4. Wang, Z., Bovik, A. C., Sheikh, H. R., & Simoncelli, E. P. (2004): *Image Quality Assessment: From Error Visibility to Structural Similarity*, IEEE Transactions on Image Processing, 13(4), 600–612. https://doi.org/10.1109/TIP.2003.819861
- **Status:** Verified

---

## 1. Problem Statement & Architectural Context
Dimension provides an offline, self-contained 3D keyframe motion design editor. At baseline, rendering was implemented as a monolithic procedural WebGL 1.0 draw loop embedded inside `dimension/core.js`. While this achieved zero external dependencies and a sub-10KB footprint, it lacked:
1. A modular adapter abstraction allowing seamless interchange between the procedural WebGL pipeline and industry-standard Three.js scene graphs (r128–r170+).
2. Explicit GPU resource lifecycle management (disposal of textures, vertex array buffers, shaders, and materials) to guarantee that long-running sessions or exports do not leak VRAM over 25+ scene change cycles.
3. A deterministic offline pixel diffing engine capable of comparing frames rendered across different backends (procedural WebGL vs Three.js) using RMSE, PSNR, silhouette Intersection-over-Union (IoU), and color histogram correlation.

## 2. Alternatives Evaluated
- **Alternative A: Monolithic Three.js Hard-Bundling.** Bundle a full minified `three.min.js` (~600 KB) directly into every Dimension export.
  - *Disadvantages:* Massively inflates offline export HTML size (from ~25 KB to >650 KB), increases cold-start parse/eval latency on mobile devices, and creates CSP frictions with dynamic shader compilation.
- **Alternative B (Chosen): Dual-Pipeline Adapter Architecture (`IRendererAdapter`) with Headless Pixel Diffing.**
  - Keep the compact procedural WebGL engine as the default, lightweight offline runner.
  - Provide a standardized `ThreeRendererAdapter` that maps Dimension scenes, materials, lights, and orbit cameras to Three.js equivalents (`THREE.Scene`, `THREE.PerspectiveCamera`, `THREE.MeshStandardMaterial`, `THREE.DirectionalLight`).
  - Implement `PixelDiffEngine` for offline verification, bounding box IoU calculation, and perceptual pixel comparison.
  - *Advantages:* 100% backward compatible, zero runtime dependencies for offline standalone exports, robust automated regression verification, and clean forward path for WebGPU.

## 3. PBR Mathematical Mapping & Shading Parity
Dimension's procedural shader implements a Cook-Torrance microfacet specular BRDF:
$$f_r = \frac{D \cdot F \cdot G}{4 (\mathbf{n} \cdot \mathbf{v})(\mathbf{n} \cdot \mathbf{l})} + (1 - F)(1 - \text{metal})\frac{\text{base}}{\pi}$$
Where:
- $D$ is the Trowbridge-Reitz GGX distribution:
  $$D(\mathbf{h}) = \frac{\alpha^2}{\pi ((\mathbf{n} \cdot \mathbf{h})^2(\alpha^2 - 1) + 1)^2}, \quad \alpha = \text{roughness}^2$$
- $G$ is the Schlick-GGX geometric shadowing factor:
  $$G(\mathbf{n}, \mathbf{v}, \mathbf{l}) = G_1(\mathbf{n}, \mathbf{v}) \cdot G_1(\mathbf{n}, \mathbf{l}), \quad k = \frac{(\text{roughness} + 1)^2}{8}$$
- $F$ is the Schlick Fresnel approximation:
  $$F(\mathbf{v}, \mathbf{h}) = F_0 + (1 - F_0)(1 - (\mathbf{v} \cdot \mathbf{h}))^5, \quad F_0 = \text{mix}(0.04, \text{base}, \text{metal})$$

Three.js's `MeshStandardMaterial` implements the same Khronos PBR metallic-roughness formulation. The adapter maps:
- `baseColorFactor`: mapped to `material.color.setHex()`
- `metalness`: mapped directly to `material.metalness` (clamped $[0, 1]$)
- `roughness`: mapped to `material.roughness = Math.max(0.08, o.roughness)` (preventing specular singularity at zero roughness)
- `emission`: mapped to `material.emissive` and `material.emissiveIntensity`
- Orbit camera: field of view $2 \arctan(1 / 2.1) \text{ rad} \approx 50.91^\circ$.

## 4. Headless Pixel Diffing & Error Bounds
The `PixelDiffEngine` computes:
1. Root-Mean-Square Error (RMSE) across non-alpha channels:
   $$\text{RMSE} = \sqrt{\frac{1}{3 N} \sum_{i=1}^N \sum_{c \in \{R,G,B\}} (I_{A}(i, c) - I_{B}(i, c))^2}$$
2. Peak Signal-to-Noise Ratio (PSNR):
   $$\text{PSNR} = 20 \log_{10}\left(\frac{255}{\text{RMSE}}\right) \text{ dB}$$
3. Silhouette Intersection-over-Union (IoU):
   $$\text{IoU} = \frac{|\mathcal{M}_A \cap \mathcal{M}_B|}{|\mathcal{M}_A \cup \mathcal{M}_B|}$$
   where $\mathcal{M}_k = \{ (x, y) \mid I_k(x, y) \ne \text{background} \}$.

Tolerance criteria for renderer equivalence across rasterizers:
- Silhouette IoU $\ge 0.92$ (accounting for anti-aliasing boundary differences).
- Color histogram correlation $r \ge 0.90$.
- PSNR $\ge 24.0 \text{ dB}$ on canonical test fixtures.

## 5. Verification & Epistemic Boundaries
- Deterministic falsification tests (`dimension/renderer.test.cjs`) verify negative edge cases (zero/negative canvas dimensions, detached TypedArrays, corrupt scenes, memory disposal cycles).
- Offline exports verified with Playwright Chromium across 1440x900 and 1280x720 viewports.
- No external network fetches; zero third-party telemetry.
