# ADR-0003 — Dimension Scene Normalization, Bounded Imports & Safe Migration

- **Date:** 2026-12-23
- **Status:** Accepted
- **Related:** `dimension-1`, `KB-0003`, `dimension/core.js`, `dimension/schema.test.cjs`

## Context
Dimension is an offline 3D storytelling and product showcase editor built with pure WebGL. Scenes are serialized to JSON containing camera orientation, animation duration, timeline mode, and object tracks with keyframed 6D poses (position + Euler rotation) and PBR materials.
Prior to this ADR, `dimension/core.js` had no migration function for scenes authored in earlier versions or lacking `schema: 1`. Missing fields threw generic validation errors. Non-uniform 3D scales (`[sx, sy, sz]`) were rejected by `validate()` despite being supported by the renderer's `uScale` uniform. Objects were susceptible to prototype pollution if untrusted JSON was ingested, and GLB/scene bounds needed explicit test assertions.

## Decision
1. Implement `DimensionCore.migrate(scene)`:
   - Accept legacy unversioned or `schema: 0` scenes and upgrade to `schema: 1`.
   - Provide safe fallback values for missing fields (`duration: 6`, `mode: "time"`, `background: "#10101d"`, camera presets, and safe object transforms).
   - Reject unsupported future schema versions (`schema > 1`).
2. Implement `DimensionCore.normalize(scene)`:
   - Defend against prototype pollution using recursive `safeClone()` stripping `__proto__`, `constructor`, and `prototype`.
   - Canonicalize non-uniform scales and intermediate keyframe sequences.
3. Relax and sharpen object scale bounds in `validate()`:
   - Allow scalar number in [0.1, 3] OR 3-element vector `[sx, sy, sz]` with each component in [0.1, 3].
4. Enforce strict bounding on scene objects and assets:
   - Max 24 objects per scene.
   - Max 62 intermediate keyframes per object.
   - Total vertex budget <= 720,000 vertices across all imported meshes.
   - GLB import bounds: 28 B to 12 MB, JSON chunk <= 2 MB, max 60,000 positions, max 180,000 indices.
5. Create deterministic falsification suite `dimension/schema.test.cjs` with 12 checks and integrate it into `package.json` (`test:core`) and CI workflows.
6. Wire `DimensionCore.migrate()` into `dimension/app.js` file import handler so legacy files load gracefully.

## Consequences
- Guarantees backward compatibility for legacy Dimension 0.5 project fixtures.
- Protects against prototype pollution and out-of-memory crashes on untrusted JSON/GLB imports.
- Zero runtime dependencies added, preserving strict CSP and offline operation.
