# ADR-0010: Foundry CSG Engine, Coordinate-Compressed Orthogonal Booleans, Worker Cancellation, and Volume Verification

## Status
Accepted

## Context
In Zephyr Foundry (`foundry/`), parametric enclosure design requires constructive solid geometry (CSG) operations to perform wall cutouts, mounting bosses, screw holes, and connector pockets.
Per `GEMINI.md`, `AGENTS.md`, and DAG task `foundry-3`:
- Foundry must support boolean operations (union, difference, intersection) for enclosure modification.
- Geometries must be strictly watertight 2-manifold without open edges, non-manifold edges ($> 2$ faces), flipped triangles, or degenerate zero-area facets.
- Operations must run asynchronously in background Web Workers / Node worker threads with cooperative job cancellation tokens to prevent UI locking during complex polyhedral operations.
- Discrete volume computed via the Divergence Theorem must be verified against exact closed-form analytical volumes (box, cylinder, regular n-gon prism, sphere) within strict relative tolerances.
- Raw float32 STL exports of boolean solids must round-trip cleanly through the independent binary STL parser (`EnclosureMesh.parseSTL`).

## Decision
1. **Hybrid Solid Modeling Architecture**:
   - **Coordinate-Compressed Orthogonal CSG (`OrthogonalCSG`)**: For orthogonal mechanical features (mounting bosses, enclosure wall ports, rectangular cutouts, interior pockets), partition space via unique sorted cutplanes ($x_s, y_s, z_s$). Cell evaluation emits only faces separating occupied and empty space. This mathematically guarantees 100% 2-manifold watertight topology (`edge.count === 2 && edge.dir === 0`) with zero T-junctions or floating-point seam tears.
   - **Polyhedral BSP CSG (`CSG`, `BSPNode`, `Polygon`, `Plane`)**: For arbitrary polyhedra (cylindrical bores, chamfers, spherical domes), implement Naylor's binary space partitioning tree algorithm with hyperplane clipping, front/back polygon splitting, and boolean recombination.
2. **Analytical vs. Discrete Volume Verification (`meshVolume`, `analyticVolume`, `compareVolume`)**:
   - Compute discrete mesh volume via the Divergence Theorem:
     $$V = \frac{1}{6} \sum_{i=0}^{N-1} \mathbf{v}_{i,0} \cdot (\mathbf{v}_{i,1} \times \mathbf{v}_{i,2})$$
   - Implement exact closed-form analytical equations for primitives:
     - Box: $w \cdot l \cdot h$
     - Regular $N$-gon cylinder prism: $\frac{N}{2} r^2 \sin\left(\frac{2\pi}{N}\right) \cdot h$
     - Sphere: $\frac{4}{3} \pi r^3$
   - Compare discrete mesh volume against analytical expectation with configurable relative tolerance ($0.005$ for polygonal approximations, $10^{-6}$ for orthogonal solids).
3. **Cooperative Cancellation & Worker Management (`CSGJobManager`, `csg-worker.js`, `csg-worker.cjs`)**:
   - `CSGJobManager` creates tracked jobs with unique IDs, manages job lifecycle (`pending`, `running`, `completed`, `cancelled`, `failed`), and checks cancellation points prior to and between boolean operand evaluation.
   - Background worker dispatchers (`foundry/core/csg-worker.js`, `foundry/csg-worker.cjs`, and `foundry/csg.cjs`) handle incoming message jobs and cancellation events (`{ type: 'cancel', jobId }`), executing cooperatively via `executeAsync` and `defaultYield` without blocking worker message queues or UI threads.
   - `runCSGOperation` returns the cancellable task handle synchronously prior to background execution, enabling immediate cancellation while jobs are pending or running.
4. **Topological Audit & STL Round-Trip**:
   - `auditManifold(tris)` checks quantized edge connectivity, orientation sign sums, degenerate triangles ($\|N\| < 10^{-12}$), bounding extents, surface area, and signed volume.
   - Export boolean solids to raw binary STL via `EnclosureMesh.stl(tris)` and independently parse via `EnclosureMesh.parseSTL(buffer)` to verify 100% watertight 2-manifold integrity.

## Consequences
- **Positive**: Enables rigorous, verifiable mechanical CAD booleans with zero runtime dependencies. Eliminates non-manifold slicer defects and provides cooperative worker job cancellation for responsive offline UI.
- **Negative**: Adds modular CSG engine (`foundry/csg.js`, `foundry/csg.cjs`, `foundry/core/csg.js`, `foundry/core/csg-worker.js`, `foundry/csg-worker.cjs`) and comprehensive falsification test suite.
