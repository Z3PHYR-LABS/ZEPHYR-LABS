# KB-0013: Foundry 3D Oriented Bounding Box (OBB) Collision Detection, Parametric Keep-Outs, and Compact Layout Packing

**Product:** Foundry  
**Task:** `foundry-4` (Placement & Interference)  
**Date:** 2026-12-24  
**Primary Sources:**
1. Gottschalk, S., Lin, M. C., & Manocha, D. (1996). *OBBTree: A Hierarchical Representation for Rapid Interference Detection*. In Proceedings of the 23rd Annual Conference on Computer Graphics and Interactive Techniques (SIGGRAPH '96), pp. 171–180. [https://doi.org/10.1145/237170.237244](https://doi.org/10.1145/237170.237244)
2. Jylänki, J. (2010). *A Thousand Ways to Pack the Bin - A Practical Approach to Two-Dimensional Rectangle Bin Packing*. [http://clb.confined.space/dump/packing_paper.pdf](http://clb.confined.space/dump/packing_paper.pdf)
3. Espressif Systems (2023). *ESP32 Hardware Design Guidelines*, Section 3.1 "Antenna Clearance Keep-Out" and Section 3.2 "Component Placement". [https://www.espressif.com/sites/default/files/documentation/esp32_hardware_design_guidelines_en.pdf](https://www.espressif.com/sites/default/files/documentation/esp32_hardware_design_guidelines_en.pdf)

---

## 1. Mathematical Foundation: 3D Separating Axis Theorem (SAT) for OBBs

An Oriented Bounding Box (OBB) $B$ in $\mathbb{R}^3$ is defined by:
- Center $\mathbf{c} \in \mathbb{R}^3$
- Half-extents $\mathbf{e} = (e_0, e_1, e_2) \in \mathbb{R}_{>0}^3$
- Orthonormal basis vectors (axes) $\mathbf{u}_0, \mathbf{u}_1, \mathbf{u}_2 \in \mathbb{R}^3$ forming rotation matrix $\mathbf{R} = [\mathbf{u}_0, \mathbf{u}_1, \mathbf{u}_2] \in \mathrm{SO}(3)$

### 1.1 The 15 Potential Separating Axes
By Gottschalk et al. (1996), two convex polyhedra in 3D are disjoint if and only if there exists a separating axis parallel to either a face normal of one polyhedron or an edge cross-product. For two OBBs $A$ and $B$, there are at most 15 candidate separating axes:
1. $3$ face normals of box $A$: $\mathbf{u}_{A,0}, \mathbf{u}_{A,1}, \mathbf{u}_{A,2}$
2. $3$ face normals of box $B$: $\mathbf{u}_{B,0}, \mathbf{u}_{B,1}, \mathbf{u}_{B,2}$
3. $9$ cross products of pairs of edges: $\mathbf{u}_{A,i} \times \mathbf{u}_{B,j}$ for $i, j \in \{0, 1, 2\}$

Let the displacement vector between centers be $\mathbf{T} = \mathbf{c}_B - \mathbf{c}_A$.  
Express rotation matrix $\mathbf{R} \in \mathbb{R}^{3 \times 3}$ where $R_{ij} = \mathbf{u}_{A,i} \cdot \mathbf{u}_{B,j}$.  
To guard against degenerate near-parallel edges where cross products vanish, Gottschalk applies a numerical guard $\varepsilon \approx 10^{-7}$:
$$Q_{ij} = |R_{ij}| + \varepsilon$$

Along any candidate separating axis $\mathbf{L}$, the half-projected radii are:
$$r_A(\mathbf{L}) = \sum_{i=0}^2 e_{A,i} |\mathbf{u}_{A,i} \cdot \mathbf{L}|, \quad r_B(\mathbf{L}) = \sum_{j=0}^2 e_{B,j} |\mathbf{u}_{B,j} \cdot \mathbf{L}|$$

The two OBBs are separated along axis $\mathbf{L}$ if:
$$|\mathbf{T} \cdot \mathbf{L}| > r_A(\mathbf{L}) + r_B(\mathbf{L})$$

If this inequality holds for *any* of the 15 axes, the OBBs are disjoint. If all 15 tests fail (overlap on all 15 axes), the OBBs intersect.

### 1.2 Quantitative Separation Distance and Penetration Depth
The signed clearance $g_k$ along candidate axis $\mathbf{L}_k$ is:
$$g_k = \frac{|\mathbf{T} \cdot \mathbf{L}_k| - (r_A(\mathbf{L}_k) + r_B(\mathbf{L}_k))}{\|\mathbf{L}_k\|}$$
- If $g_k > 0$ for any axis $k$, the boxes are separated by at least $g_k$. The greatest positive $g_k$ over all 15 axes gives a rigorous lower bound on the true Euclidean separation distance.
- If $g_k \le 0$ for all 15 axes, the penetration depth is $\min_k |g_k|$.

---

## 2. Parametric Keep-Out Zones for Electronic Enclosures

Physical device engineering requires reserved volumetric keep-outs beyond rigid component bodies:
1. **Connector / Plug Insertion Keep-Out:**
   - Plugs (e.g. USB-C, micro-USB, barrel jacks) require insertion clearance outward from the connector face (typically 12–15 mm forward, matching plug overmold and strain relief).
   - If an enclosure wall has an aligned port aperture of sufficient cross-section, the plug insertion path is permitted to pass through the wall cutout. If no port exists or the port is undersized/misaligned, an interference error is flagged.
2. **RF Antenna Keep-Out:**
   - ESP32 meandered inverted-F PCB antennas (MIFA) require an unobstructed clearance zone (minimum 15 mm keep-out) free from copper ground planes, battery cells, fasteners, and metallic or dense component bodies.
3. **Thermal Chimney Keep-Out:**
   - Regulators (e.g. AMS1117 3.3V LDO) and power FETs dissipate heat into the air cavity. A convection clearance zone (minimum 3–5 mm above the heat tab) prevents thermal softening of thin enclosure lids or overheating of adjacent sensors.
4. **Lid Locating Lip & Base Parting Line:**
   - Snap-fit and friction-fit lids feature a perimeter locating lip (typically 1.5–2.0 mm thick and 2.0 mm deep). Components positioned near the enclosure perimeter must not intersect the downward lip volume, even when clearing the main inner ceiling.

---

## 3. Compact Multi-Angle Layout Packing

The layout solver extends 2D floor packing (Jylänki 2010) into multi-angle OBB space:
- Explores 4 orthogonal orientations ($0^\circ, 90^\circ, 180^\circ, 270^\circ$) or fine angular steps.
- Prioritizes parts by bounding volume and connectivity constraints (largest first).
- Auto-orients connectors toward the nearest enclosure perimeter wall to ensure exterior access.
- Validates every candidate coordinate and orientation against:
  1. Base enclosure floor and wall limits ($x \in [-w/2 + \mathrm{gap}, w/2 - \mathrm{gap}]$, $z \in [-l/2 + \mathrm{gap}, l/2 - \mathrm{gap}]$).
  2. Lid ceiling and locating lip perimeter bounds.
  3. ESP32 board envelope and mounting standoffs.
  4. All previously placed component OBBs.
  5. All active keep-out zones (connector plug path, RF antenna zone, thermal envelope).
- Retains 100% determinism with zero mutable side effects on input project objects.
