# KB-0003 — Dimension Scene Schema Normalization, Bounded Imports & Safe Migration

- **ID:** `KB-0003`
- **Product:** `dimension`
- **Task:** `dimension-1`
- **Date:** 2026-12-23
- **Status:** Verified with deterministic falsification suite (`dimension/schema.test.cjs`)

## Problem
Zephyr Dimension scenes describe interactive 3D camera motion, background color, timeline modes (`time`, `scroll`), keyframed object tracks, PBR material properties, and embedded static GLB meshes. Previously:
1. `dimension/core.js` had no `migrate()` or `normalize()` methods. Legacy scenes from prior versions lacking `schema` or having `schema: 0` were rejected outright by `validate()`.
2. Object scale validation only accepted scalar numbers, rejecting non-uniform 3D scale vectors `[sx, sy, sz]` even though the WebGL shader and renderer supported `vec3 uScale`.
3. Object and camera inputs did not defend against prototype pollution (`__proto__`, `constructor`, `prototype`) or missing fields during import.
4. Intermediate keyframes and GLB binary buffers required strict upper bounding to guarantee bounded GPU memory allocation and prevent WebGL context loss over repeated imports.

## Primary Sources (3+ Independent)
1. **Khronos Group — glTF 2.0 Specification:** https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
   - Outlines 4-byte chunk boundary alignment (0x4E4F534A JSON and 0x004E4942 BIN), accessor component types (5126 FLOAT, 5123 UNSIGNED_SHORT, 5125 UNSIGNED_INT), and vertex attribute requirements.
   - Recommends strict bounding on accessor counts and buffer lengths to guard against memory exhaustion during untrusted file loading.
2. **Khronos Group — WebGL 1.0 Specification & Resource Management:** https://registry.khronos.org/webgl/specs/latest/1.0/
   - Limits single attribute buffer allocation and index buffer types (UNSIGNED_SHORT for WebGL 1.0 without OES_element_index_uint).
   - Context loss (`gl.isContextLost()`) mitigation requires explicit GPU buffer deletion and strict allocation limits (e.g. 720,000 vertex ceiling across all scene meshes).
3. **OWASP — Prototype Pollution Prevention Cheat Sheet:** https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html
   - Enforces stripping dangerous keys (`__proto__`, `constructor`, `prototype`) during deserialization and recursive object cloning before ingestion into runtime data structures.
4. **W3C — WCAG 2.1 Guideline 2.3 (Seizures and Physical Reactions):** https://www.w3.org/WAI/WCAG21/quickref/#seizures-and-physical-reactions
   - Requires respecting `prefers-reduced-motion` in animations, clamping duration between 1 and 30 seconds, and ensuring user controls remain responsive.

## Alternatives Compared (2+)
| Approach | Bundle Overhead | Offline / CSP Compliance | Security & Stability | Verdict |
|---|---|---|---|---|
| **A. Pure JS `migrate()`, `normalize()` & `safeClone()`** | 0 external bytes, zero dependencies | 100% offline, strict CSP, no eval | Strips pollution keys, bounded numerical ranges, backward-compatible migration | **Selected** |
| **B. Third-party schema validator (Ajv / Zod)** | ~50–100 KB | Requires external module loading and bundler setup | Added supply-chain surface and lockfile maintenance | **Rejected** |
| **C. In-place mutation with `Object.assign()`** | 0 external bytes | Offline | Vulnerable to prototype pollution; does not sanitize nested structures | **Rejected** |

## Invariants & Guardrails
- **Schema Migration:** Legacy fixtures lacking `schema` or having `schema: 0` are canonically upgraded to `schema: 1`. Unsupported future versions (`schema > 1`) are rejected.
- **Prototype Pollution Defense:** `safeClone()` recursively removes `__proto__`, `constructor`, and `prototype` property keys.
- **Top-Level Scene Bounds:**
  - `duration`: [1, 30] seconds
  - `mode`: `"time"` or `"scroll"`
  - `background`: 6-character hex `#rrggbb`
  - `camera.yaw`: [-6.29, 6.29] rad
  - `camera.pitch`: [-1.5, 1.5] rad
  - `camera.distance`: [3, 30] units
  - `objects`: array with 0 to 24 objects
- **Object Invariants:**
  - `id`: alphanumeric with `_` and `-`, 1 to 32 characters, unique per scene.
  - `shape`: `"cube"`, `"sphere"`, `"torus"`, or `"imported"` with valid mesh.
  - `color`: 6-character hex `#rrggbb`.
  - `scale`: scalar number [0.1, 3] OR 3-element vector `[sx, sy, sz]` each in [0.1, 3].
  - `from` & `to`: 6-element numeric vectors, each component in [-20, 20].
  - `keys`: 0 to 62 intermediate keyframes, sorted strictly increasing `tick` in (0, 1000).
  - `material`: `metalness` in [0, 1], `roughness` in [0.08, 1], `emission` in [0, 3].
- **Geometry Budget:**
  - Total imported mesh vertices bounded to <= 720,000 vertices (<= 120,000 triangles).
  - GLB file size bounded to [28 bytes, 12 MB], JSON chunk <= 2 MB.
