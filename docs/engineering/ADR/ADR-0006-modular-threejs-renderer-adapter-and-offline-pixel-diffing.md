# ADR-0006: Modular Three.js Renderer Adapter and Headless Pixel Diffing Architecture

## Status
Accepted

## Context
Dimension 0.5 implements a procedural WebGL 1.0 rendering loop directly within `dimension/core.js`. While lightweight and self-contained, this tightly coupled architecture presented several challenges for the roadmap milestones (`dimension-2` renderer comparison, `dimension-3` full glTF hierarchy, and `dimension-6` particles/shadows):
1. No unified renderer interface abstraction to decouple scene state management from graphics API calls.
2. Inability to seamlessly toggle between the lightweight procedural pipeline and a Three.js scene graph.
3. Lack of explicit GPU buffer/material disposal semantics leading to potential resource leaks in long-running sessions or automated batch exports.
4. Absence of an offline, headless pixel verification system to detect visual regressions across rendering backends without manual human inspection.

## Decision
1. **Define a Unified Renderer Adapter Interface (`IRendererAdapter`)**:
   - `init(canvas, options)`: Initializes the rendering context, viewport, and shader/material caches.
   - `render(scene, progress)`: Performs scene updates, camera positioning, object transform synchronization, and draw calls.
   - `resize(width, height, dpr)`: Handles canvas resolution and perspective matrix adjustments.
   - `readPixels()`: Extracts raw RGBA framebuffer bytes for headless testing.
   - `getStats()`: Reports draw calls, triangle counts, geometry counts, and estimated VRAM footprint in bytes.
   - `dispose()`: Explicitly destroys WebGL buffers, textures, shader programs, and materials.

2. **Implement Dual Backends**:
   - `ProceduralRendererAdapter`: Preserves Dimension's bespoke Cook-Torrance GGX procedural WebGL pipeline with zero dependencies, maintaining 100% backward compatibility for ultra-lightweight standalone HTML exports.
   - `ThreeRendererAdapter`: Maps Dimension scene objects, PBR materials, lights, and orbit cameras to Three.js `THREE.Scene`, `THREE.PerspectiveCamera`, `THREE.BufferGeometry`, and `THREE.MeshStandardMaterial`.

3. **Implement Headless Pixel Diffing Engine (`PixelDiffEngine`)**:
   - Computes RMSE, PSNR (dB), silhouette Intersection-over-Union (IoU), and color histogram Pearson correlation between rendered frame buffers.
   - Provides deterministic pass/fail gates for visual regressions.

4. **Preserve Offline Self-Containment**:
   - Zero required runtime npm packages; `ThreeRendererAdapter` gracefully interfaces with ambient `globalThis.THREE`, injected Three instances, or bundled adapters.
   - Exports remain completely self-contained with no external CDN or asset downloads.

## Consequences
- **Positive:**
  - Clear separation of concerns between scene definition, animation interpolation, and GPU rasterization.
  - Memory leaks eliminated through systematic `.dispose()` lifecycle management.
  - Automated visual regression testing enabled in CI via `PixelDiffEngine`.
- **Negative / Trade-offs:**
  - Two rendering implementations require ongoing parity maintenance for material and lighting nuances.
  - Procedural GGX shader and Three.js `MeshStandardMaterial` have minor perceptual differences due to tone-mapping curves, requiring statistical similarity tolerances (IoU $\ge 0.92$, PSNR $\ge 24\text{ dB}$) rather than strict byte-for-byte pixel identity.
