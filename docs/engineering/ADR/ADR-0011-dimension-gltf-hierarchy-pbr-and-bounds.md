# ADR-0011: Dimension glTF 2.0 Scene Hierarchy, PBR Materials, Matrix Accumulation, and Bounded Resource Ingestion

## Status
Accepted

## Context
Zephyr Dimension (`dimension/`) provides a lightweight, offline-first WebGL 3D motion design environment.
At baseline, `dimension/core.js` provided a minimal `parseGLB()` helper limited to:
- A single scene containing exactly one node, with no transforms (`node.matrix`, `node.translation`, `node.rotation`, `node.scale` all disallowed).
- Exactly one mesh with exactly one primitive, no vertex colors, no textures, and no node hierarchy (`node.children` disallowed).
- Disallowing any glTF extensions (`extensionsRequired` or `extensions`).

Per DAG task `dimension-3` and `GEMINI.md`:
- Dimension must support glTF 2.0 scene hierarchies with arbitrary node trees, TRS transformations (translation, quaternion rotation, scale), and 4x4 transform matrices.
- Mesh primitives must support multiple primitives, multi-mesh scene aggregation, non-indexed geometry, and automatic normal generation when `NORMAL` attributes are omitted.
- PBR material properties (`baseColorFactor`, `metallicFactor`, `roughnessFactor`, `emissiveFactor`) and embedded textures (PNG / JPEG embedded bufferViews or sanitized data URIs) must be parsed.
- Strict security boundaries: defense against JSON prototype pollution (`__proto__`, `constructor`), stored XSS in node names and metadata, rejection of unsupported `extensionsRequired`, safe graceful pass-through of non-critical optional extensions (`extensionsUsed`), and memory bounds (max 12 MB buffer, max 360,000 vertices, max 180,000 triangles, max 2048x2048 texture resolution).
- Backward compatibility: preserve existing `DimensionCore.assets.parseGLB` return schema for single-mesh imports while providing comprehensive multi-primitive and composite scene graph access.

## Decision
1. **Dedicated Modular Engine (`dimension/core/gltf.js` & `dimension/gltf.js`)**:
   Implement a clean, zero-dependency, MIT-licensed glTF 2.0 processor exposing:
   - `GLTFParser`: Binary GLB unpacker and JSON glTF validator.
   - `Matrix4`: Column-major $4 \times 4$ transformation matrix operations including $M = T \cdot R(q) \cdot S$, matrix inversion, transposition, and vector transformation.
   - `NormalMatrix`: $3 \times 3$ cofactor / inverse-transpose transformation ensuring non-uniform scaling preserves perpendicular surface normals.
   - `SceneGraphFlattener`: Recursive tree traversal accumulating hierarchical world matrices down to leaf primitives with cycle detection.
   - `TextureValidator`: Header validation for embedded PNG (IHDR chunk) and JPEG (SOF0 marker) verifying dimensional bounds without heavy native decoders.

2. **Hierarchical Transform Accumulation**:
   For each node $i$:
   - If `node.matrix` is present, validate 16 finite numbers.
   - Else, compute $M_{local} = T(t) \cdot R(q) \cdot S(s)$, where quaternion $q$ is normalized: $\|q\| = \sqrt{x^2 + y^2 + z^2 + w^2}$.
   - Accumulate world transformation:
     $$M_{world} = M_{parent} \times M_{local}$$
   - Transformed vertex positions:
     $$\mathbf{p}' = M_{world} \begin{bmatrix} \mathbf{p} \\ 1 \end{bmatrix}$$
   - Transformed vertex normals:
     $$\mathbf{n}' = \text{normalize}\left( (M_{world}^{-1})^T \mathbf{n} \right)$$

3. **Multi-Primitive & Multi-Mesh Composite Unification**:
   - Traverse all active nodes in `scene.nodes`.
   - Concatenate vertex streams with running index offsets into a single composite interleaved buffer `[x, y, z, nx, ny, nz]` suitable for Dimension's WebGL shaders.
   - Calculate collective bounding extents $[\mathbf{min}, \mathbf{max}]$ and compute normalized positions spanning $[-1, 1]$.
   - Extract primary / blended PBR material properties (`color`, `metalness`, `roughness`, `emission`) while preserving detailed per-submesh definitions for advanced multi-material renderers.

4. **Security & Validation Rules**:
   - Reject any GLB with `extensionsRequired` containing unrecognized extensions (fail-closed).
   - Ignore optional extensions in `extensionsUsed` or `extensions` without throwing, while stripping dangerous HTML characters (`<`, `>`, `"`, `'`, `&`) from all string properties.
   - Detect graph cycles during node traversal using a visited node set.
   - Cap maximum vertex count at 360,000 and triangle count at 180,000.

## Consequences
- **Positive**: Enables importing complex CAD assemblies and multi-part 3D models with transforms and materials into Dimension scenes without external heavy dependencies.
- **Negative**: Adds modular glTF processor files (`dimension/core/gltf.js`, `dimension/gltf.js`, and `dimension/gltf.test.cjs`).
