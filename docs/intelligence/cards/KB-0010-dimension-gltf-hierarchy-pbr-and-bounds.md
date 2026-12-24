# KB-0010: Dimension glTF 2.0 Hierarchy, Transforms, PBR Materials, and Security Bounds

## Metadata
- **ID**: `KB-0010`
- **Product**: `dimension`
- **Task**: `dimension-3`
- **Round**: 10
- **Keywords**: glTF 2.0, GLB, scene hierarchy, TRS, quaternion, normal matrix, PBR metallic-roughness, texture bounds, XSS defense, prototype pollution

## Context & Primary Sources
1. **Khronos glTF 2.0 Specification**:
   - Node transformations can be defined via 16-element column-major matrix or decomposed translation $[T_x, T_y, T_z]$, rotation quaternion $[q_x, q_y, q_z, q_w]$, and scale $[S_x, S_y, S_z]$.
   - Normal vectors must be transformed by the inverse transpose $(M^{-1})^T$ of the upper $3 \times 3$ submatrix to preserve orthogonality under non-uniform scaling.
   - Primitive attributes use accessor indices into bufferViews referencing embedded binary buffers.
2. **WebGL & Image Specifications**:
   - PNG images feature an 8-byte magic header `\x89PNG\r\n\x1a\n` followed immediately by the `IHDR` chunk containing 4-byte big-endian width and height.
   - JPEG images start with `0xFFD8` and encode frame dimensions in `SOF0` / `SOF2` (`0xFFC0` / `0xFFC2`) segments.
3. **Application Security & Hardening**:
   - JSON parsing must defend against prototype pollution (`__proto__`, `constructor`, `prototype`).
   - Node and asset names imported from untrusted GLBs must be sanitized against stored XSS before embedding into HTML export files.
   - Bounded allocation guards prevent memory exhaustion (DoS).

## Implementation Pattern
- Dedicated module `dimension/core/gltf.js` exportable to Node and browser environments.
- Math helpers for $4 \times 4$ matrices, quaternion rotation, and $3 \times 3$ cofactor normal matrices.
- Single composite mesh flattening preserving bounding extents and vertex records $[x, y, z, nx, ny, nz]$.
- Falsification test suite `dimension/gltf.test.cjs` validating hierarchy transforms, normal matrix behavior, extension rejection, texture parsing, and resource caps.
