# KB-0005: Raw STL Topology, Directed Half-Edge Manifold Verification, and Divergence Theorem Volume

## Context & Problem Statement
In Zephyr Foundry (`foundry/`), parametric 3D enclosures are exported as binary STL and OpenSCAD for physical 3D printing. Per `GEMINI.md` and `AGENTS.md`:
> "Foundry: independently parse float32 STL and 3MF topology, winding, volume, wall thickness; test OBB base/lid and connector, bend, RF, thermal keep-outs; verify MCU strap/input-only/voltage/current rules; no physical certification claims."
> DAG Task `foundry-2`: "Independent raw STL parser rejects flipped and degenerate triangles"

Previously, `EnclosureMesh.audit(tris)` evaluated in-memory triangle coordinate tuples, but did not provide an independent raw binary/ASCII STL parser capable of reading raw byte arrays (`ArrayBuffer`, `Uint8Array`, or `Buffer`) directly from disk or network export, verifying binary file structure, validating float32 IEEE-754 representation, detecting degenerate geometry, verifying 2-manifold topological integrity via directed half-edges, catching flipped/reversed facet winding, and calculating closed volume via the divergence theorem.

## Primary Sources
1. **3D Systems Corporation (1989/1994).** *Stereolithography Interface Specification*.
   - Specifies binary STL layout: 80-byte header, uint32 little-endian facet count $N$, followed by $N \times 50$-byte facet records (each consisting of twelve 32-bit IEEE-754 floats: 3 for normal vector, 9 for vertices $v_0, v_1, v_2$, plus a 16-bit attribute byte count).
   - Specifies vertex ordering rule: vertices must be ordered in right-hand rule counter-clockwise order when viewed from outside the solid mass, and normal vector must point outward.
2. **Eberly, David (2002).** *Polyhedral Mass Properties (Revisited)*. Geometric Tools.
   - Rigorously derives polyhedral volume calculation using the Divergence Theorem:
     $$\int_{\Omega} \nabla \cdot \mathbf{F} \, dV = \int_{\partial \Omega} \mathbf{F} \cdot \mathbf{n} \, dA$$
     Choosing $\mathbf{F}(\mathbf{x}) = \frac{1}{3} \mathbf{x}$, $\nabla \cdot \mathbf{F} = 1$, yielding:
     $$V = \frac{1}{6} \sum_{i=0}^{N-1} \mathbf{v}_{i,0} \cdot (\mathbf{v}_{i,1} \times \mathbf{v}_{i,2})$$
   - Proves that signed volume is positive for consistently outward-oriented surfaces and negative if the surface is inverted.
3. **Botsch, Mario; Kobbelt, Leif; Pauly, Mark; Alliez, Pierre; Lévy, Bruno (2010).** *Polygon Mesh Processing*. CRC Press.
   - Chapter 2: Mesh Data Structures & Chapter 3: Surface Analysis.
   - Formulates the exact conditions for a 2-manifold closed surface:
     1. Every edge is incident to exactly two faces.
     2. Adjacent faces along an edge must have opposing half-edge orientations ($u \to v$ and $v \to u$), ensuring global orientability.
     3. The set of faces incident to any vertex forms a single closed umbrella (no self-touching non-manifold pinch vertices).
4. **Mäkelä, Ilkka; Dolenc, Alois (1996).** *Some Efficient Procedures for Correcting Triangulated Surface Models on Computers*. Rapid Prototyping Journal, 2(1), 32-41.
   - Evaluates vertex welding and spatial hashing tolerance ($\epsilon \approx 10^{-5}$) to resolve floating point quantization artifacts without quadratic time complexity.

## Alternative Comparisons
| Criterion | Alternative A: Naive Float Equality & Normal Dot Product | Alternative B: Spatial Key Quantization & Directed Half-Edge Map (Adopted) |
| :--- | :--- | :--- |
| **Edge Manifold Verification** | Counts undirected edge occurrences; cannot detect flipped winding if normals are $(0,0,0)$ or inconsistent | Tracks signed directed half-edges: net orientation sum must equal 0, absolute count must equal 2 |
| **Float Tolerances** | Strict `===` fails on IEEE-754 float32 roundoff ($10^{-7}$) across adjacent polygons | Quantized spatial hashing ($10^{-5}$) cleanly welds shared vertices without quadratic distance loops |
| **Degenerate Triangle Detection** | Only catches identical points $(v_0 == v_1)$ | Checks cross product magnitude $\|(v_1 - v_0) \times (v_2 - v_0)\| \le \epsilon$ and duplicate vertex indices |
| **Corrupt / Truncated Buffers** | May read past end of buffer or throw unhandled exceptions | Exact byte length validation ($84 + 50N$ bytes) with finite float32 inspection |
| **Volume Calculation** | Axis-aligned box approximations | Exact Divergence Theorem integration $V = \frac{1}{6} \sum v_0 \cdot (v_1 \times v_2)$ |

## Verification Architecture
- `EnclosureMesh.parseSTL(buffer, options)`: Independent parser supporting `ArrayBuffer`, `Uint8Array`, `Buffer`, and ASCII STL strings.
- Rejects:
  - Buffer length mismatch ($< 84$ bytes, or byteLength $\ne 84 + 50N$).
  - `NaN`, `Infinity`, or subnormal non-finite coordinates.
  - Degenerate triangles (zero area, colinear points, or identical vertices).
  - Open boundary edges (edge count $< 2$).
  - Non-manifold edges (edge count $> 2$).
  - Flipped/inverted triangles (edge count $= 2$ but both traverse in the same direction, net orientation $\ne 0$).
  - Inverted or non-positive closed volume ($V \le 0$).
- Validates:
  - Base and lid binary STLs generated by `EnclosureMesh.stl()`.
  - Analytical volume matching theoretical enclosure geometry ($V_{base} = w \cdot l \cdot h - (w - 2t)(l - 2t)(h - t) - \text{portVol}$).
