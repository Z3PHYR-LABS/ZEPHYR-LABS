# ADR-0005: Independent Raw STL Topology Parsing, Directed Half-Edge Manifold Verification, and Divergence Theorem Volume

## Status
Accepted

## Context
In Zephyr Foundry (`foundry/`), 3D enclosures are exported as binary STL models for manufacturing. To comply with `GEMINI.md` and `AGENTS.md` verification gates:
- STL models must be independently parsed from raw binary byte streams without external dependencies.
- Models must be proven 2-manifold (watertight): no open boundary holes, no non-manifold edges ($> 2$ faces), no degenerate faces (zero area), and strictly consistent right-hand winding (no flipped faces).
- Signed closed volume must be computed directly from raw facet vertices via the Divergence Theorem and verified against exact analytical solid geometry.
- Buffer tampering (truncation, trailing garbage, non-finite floats, overflow facet counts) must be rejected deterministically.

## Decision
1. **Raw STL Binary Parser (`EnclosureMesh.parseSTL`)**:
   - Accept `ArrayBuffer`, `Uint8Array`, Node `Buffer`, or ASCII string.
   - For binary STL: verify length is at least 84 bytes. Read uint32 little-endian triangle count $N$ at byte offset 80. Strictly require `buffer.byteLength === 84 + 50 * N`. Reject truncated buffers, buffer overflow, and trailing garbage bytes.
   - For each facet: read float32 normal $(n_x, n_y, n_z)$ and three vertices $v_0, v_1, v_2$. Require all 12 coordinates to be finite numbers (`Number.isFinite`).
2. **Degenerate Triangle Rejection**:
   - Compute geometric normal via vector cross product: $\mathbf{N}_{geom} = (\mathbf{v}_1 - \mathbf{v}_0) \times (\mathbf{v}_2 - \mathbf{v}_0)$.
   - Compute area: $A = \frac{1}{2} \|\mathbf{N}_{geom}\|$.
   - Reject facet if $A \le 10^{-9}$ or if any pair of vertices within the triangle have identical quantized coordinates.
3. **Quantized Spatial Hashing & Directed Half-Edge Topology**:
   - Quantize vertices to spatial keys with precision $\epsilon = 10^{-5}$ mm (`${Math.round(x/eps)},${Math.round(y/eps)},${Math.round(z/eps)}`) to deduplicate vertices across floating-point representations.
   - For every facet with quantized vertices $(A, B, C)$, record three directed half-edges: $A \to B$, $B \to C$, and $C \to A$.
   - Canonicalize undirected edge key as $U < V \,?\, U|V \,:\, V|U$.
   - Track count and orientation sign ($+1$ if $U \to V$, $-1$ if $V \to U$).
   - Manifold Acceptance Criteria:
     - For every edge: `count === 2` (no open edges where `count === 1`, no non-manifold edges where `count > 2`).
     - For every edge: `orientationSum === 0` (guarantees opposing directions, rejecting flipped or inverted triangles).
4. **Volume via Divergence Theorem**:
   - Compute total signed volume: $V = \frac{1}{6} \sum_{i=0}^{N-1} \mathbf{v}_{i,0} \cdot (\mathbf{v}_{i,1} \times \mathbf{v}_{i,2})$.
   - Require $V > 0$ for outward-oriented watertight geometry.
5. **Deterministic Falsification Test Suite (`foundry/mesh.test.cjs`)**:
   - Provide comprehensive test coverage for valid base & lid STL, truncated headers, trailing bytes, non-finite coordinates, degenerate triangles, flipped winding, open holes, non-manifold edges, and analytical volume verification.

## Consequences
- **Positive**: Complete independent verification of binary STL exports before sending to 3D slicers or physical printers. Catches mesh corruptions, flipped triangles, and dimension errors without external dependencies.
- **Negative**: Adds ~60 lines of zero-dependency JavaScript to `foundry/enclosure-mesh.js` and a comprehensive test suite.
