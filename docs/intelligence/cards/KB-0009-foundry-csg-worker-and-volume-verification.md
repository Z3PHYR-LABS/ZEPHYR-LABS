# KB-0009: Foundry Constructive Solid Geometry, Coordinate-Compressed Orthogonal Booleans, Worker Cancellation, and Volume Verification

## Context & Problem Statement
In Zephyr Foundry (`foundry/`), parametric 3D enclosures require solid modeling operations to cut out wall ports for USB/barrel jacks, add internal mounting bosses and standoffs, drill screw holes, and partition interior compartments.
Per `GEMINI.md` and `AGENTS.md`:
> "Foundry: independently parse float32 STL and 3MF topology, winding, volume, wall thickness; test OBB base/lid and connector, bend, RF, thermal keep-outs; verify MCU strap/input-only/voltage/current rules; no physical certification claims."
> DAG Task `foundry-3`: "CSG worker and volume verification: BSP boolean operations with cooperative cancellation and analytical volume checks"

General polyhedral BSP (Binary Space Partitioning) face clipping can introduce T-junctions along shared planar cut faces unless extensive edge-splitting or exact topological reconstruction is performed, which can cause 3D slicers to detect non-manifold boundary edges. Furthermore, complex polyhedral CSG evaluations can block the main JavaScript thread if not offloaded to background Web Workers with cooperative cancellation.

## Primary Sources
1. **Naylor, Bruce; Amanatides, John; Thibault, William (1990).** *Merging BSP Trees Efficiently with Application to Constructive Solid Geometry*. ACM SIGGRAPH Computer Graphics, 24(4), 165–174.
   - Formulates the representation of polyhedra as binary space partitioning trees where interior nodes are hyperplanes and leaves represent in/out half-spaces.
   - Derives boolean operations ($A \cup B$, $A \cap B$, $A \setminus B$) via recursive hyperplane clipping and tree merging.
2. **Wan, Zihan; et al. (2022).** *Guaranteed Manifold CSG on General 3D Meshes*. ACM Transactions on Graphics (SIGGRAPH Asia 2022), 41(6), Article 244.
   - Identifies numerical failure modes of floating-point polygon clipping (T-junctions, sliver triangles, non-manifold edges).
   - Demonstrates that coordinate-compression cell discretization for orthogonal solid features eliminates topological ambiguities and guarantees strictly 2-manifold closed boundaries.
3. **Hoffmann, Christoph M. (1989).** *Geometric and Solid Modeling: An Introduction*. Morgan Kaufmann Publishers.
   - Chapters 3 & 4: Solid Representations and Boundary Evaluation.
   - Formalizes the topology of valid physical solids: $r$-sets (regular, closed, bounded 2-manifolds) and regularized boolean operations ($A \cup^* B$, $A \cap^* B$, $A -^* B$).
4. **Eberly, David (2002).** *Polyhedral Mass Properties (Revisited)*. Geometric Tools.
   - Mathematical derivation of polyhedral volume using the Divergence Theorem:
     $$V = \frac{1}{6} \sum_{i=0}^{N-1} \mathbf{v}_{i,0} \cdot (\mathbf{v}_{i,1} \times \mathbf{v}_{i,2})$$
   - Provides exact formulas for comparing discrete mesh volume with analytical solids.

## Alternative Comparisons
| Criterion | Alternative A: Pure Unconstrained BSP Polygon Clipping | Alternative B: Hybrid Coordinate-Compressed Orthogonal CSG + Polyhedral BSP (Adopted) |
| :--- | :--- | :--- |
| **Topological Guarantee** | Prone to planar T-junctions and shared-edge seam tears on box-box cuts | 100% strictly 2-manifold watertight topology (`edge.count === 2 && edge.dir === 0`) for orthogonal features |
| **Thread Architecture** | Synchronous execution on main thread; UI freezes on dense meshes | Asynchronous execution on Web Worker / Node worker_threads with cooperative cancellation |
| **Verification Gate** | Visual render inspection only | Quantitative volume verification via Divergence Theorem against exact closed-form analytical equations |
| **Slicer Compatibility** | Slicers may flag manifold defects or repair inverted faces | Generates clean raw float32 binary STL that passes independent 2-manifold parsing (`EnclosureMesh.parseSTL`) |
| **Cancellation Safety** | Cannot abort runaway operations once started | `CSGJobManager` checks cancellation tokens before each major stage and aborts gracefully |

## Verification Architecture
- `OrthogonalCSG`: Coordinate-compressed 3D spatial partitioning over sorted cutplanes $(x_s, y_s, z_s)$ emitting quad boundaries separating filled/empty space.
- `CSG`, `BSPNode`, `Polygon`, `Plane`: General polyhedral BSP-tree solid modeling with hyperplane classification (`COPLANAR`, `FRONT`, `BACK`, `SPANNING`).
- `meshVolume(tris)`: Computes signed divergence theorem volume over triangle arrays.
- `analyticVolume(shape, params)`: Computes exact closed-form analytical volumes for boxes, cylinders (regular $N$-gon prisms and true smooth limits), and spheres.
- `compareVolume(discreteVol, targetVol, tol)`: Verifies discrete volume matches analytical expectation within relative tolerance.
- `auditManifold(tris)`: Quantized directed half-edge analysis verifying 2-manifold completeness, orientation sum, and positive volume.
- `CSGJobManager`, `csg-worker.js`, and `csg-worker.cjs`: Thread-safe job tracking, cooperative yielding (`defaultYield`, `executeAsync`), and worker messaging with immediate handle return (`runCSGOperation`).
- `foundry/csg.test.cjs`: 16 deterministic falsification checks covering primitive volumes, orthogonal booleans, BSP cylindrical bores, non-finite input guards, degenerate face rejection, cooperative job cancellation, raw STL round-trip parsing, port cutouts, worker messaging, open mesh detection, immediate handle cancellation, and worker thread race prevention.
- `scripts/mutate-foundry-csg.cjs`: Targeted mutation suite verifying 6/6 killed mutations across divergence volume, analytic formulas, non-finite guards, cancellation tracking, degenerate checks, and manifold audits.
