# ADR-0014: 3D Oriented Bounding Box (OBB) SAT Collision Detection, Keep-Out Envelopes, and Parametric Layout Packing for Foundry

- **Status:** Accepted
- **Date:** 2026-12-24
- **Product:** Foundry
- **Task:** `foundry-4` (Placement & Interference)
- **Deciders:** `antigravity-gemini-4` (Principal Autonomous Cloud Builder)
- **Epistemic Status:** Automated CI Verified; Independent AI Review Pending

---

## Context & Problem Statement

At baseline, Foundry utilized axis-aligned bounding boxes (AABBs) with a binary `turn` boolean (allowing only 0° and 90° swaps of X/Z dimensions). Real-world electronics and 3D enclosures present critical physical constraints that AABB models fail to address:
1. **Rotated Components at Arbitrary Angles:** Diagonal component mounting (e.g. 45° orientation to fit corner spaces or optimize connector routing) inflated AABB bounding boxes by up to 141%–200%, falsely reporting collisions when clear, or masking internal diagonal corner penetrations.
2. **Missing Keep-Out Volumetric Envelopes:** Real PCBs require clear volumetric exclusion zones:
   - External plug insertion clearances for USB/power cables.
   - RF antenna keep-out clearances (preventing metal or copper traces near the ESP32 MIFA antenna).
   - Thermal dissipation chimneys around hot voltage regulators.
3. **Lid Locating Lip Intrusion:** Enclosure lids incorporate a downward perimeter locating lip (2 mm depth) that reduces usable vertical height along the perimeter while preserving full height in the center cavity.

## Considered Alternatives

1. **Alternative A: Loose AABB Hierarchies with Discretized Orientation Swaps**
   - *Pros:* Trivial implementation; $O(1)$ coordinate comparisons.
   - *Cons:* Severe geometric overestimation for non-axis-aligned rotations; cannot detect true diagonal clearances; lacks directional keep-out orientation.
2. **Alternative B: Polyhedral CSG Mesh Clipping at Every Candidate Position**
   - *Pros:* Exact mesh boundaries.
   - *Cons:* Extremely high computational complexity ($O(N \cdot M)$ polygon intersections) prohibitive for interactive layout searches across thousands of candidate positions in JavaScript; prone to floating-point coplanar degenerate errors.
3. **Selected: Exact 3D Oriented Bounding Box (OBB) using Separating Axis Theorem (SAT) + Parametric Keep-Outs**
   - *Pros:* Exact mathematical separation along 15 canonical axes (Gottschalk et al. 1996); $O(1)$ constant time per box-pair check; robust numerical $\varepsilon$ stabilization; handles arbitrary 3D rotation; supports directional keep-out extrusion; fast enough to evaluate thousands of candidate positions per second in pure JavaScript.

---

## Decision

1. **Implement 3D OBB SAT Engine:**
   - Define OBB by center $\mathbf{c} \in \mathbb{R}^3$, half-extents $\mathbf{e} \in \mathbb{R}_{>0}^3$, and orthonormal rotation matrix $\mathbf{R} \in \mathrm{SO}(3)$.
   - Evaluate all 15 potential separating axes (3 from box A, 3 from box B, 9 cross products) with $\varepsilon = 10^{-7}$ parallel edge protection.
   - Provide quantitative separation distance and penetration depth.
   - Guarantee backward compatibility by maintaining `.min` and `.max` enclosing AABBs on all component boxes.
2. **Parametric Keep-Out Zones:**
   - Attach typed keep-out volumes (`plug`/`connector`, `rf`, `thermal`, `bend`) to components and the base ESP32 board.
   - Validate plug insertion paths against enclosure perimeter walls, permitting penetration only where matched port cutouts exist.
   - Flag body interference as `severity: "error"`, connector obstruction as `severity: "error"`, and RF/thermal clearance proximity as `severity: "warning"`.
3. **Lid & Base Separation:**
   - Model the lid locating lip perimeter keep-out to prevent components from colliding with the lid insertion rim.
4. **Deterministic Multi-Angle Packing:**
   - Extend `FoundryLayout.pack` to evaluate 4 orthogonal yaw orientations ($0^\circ, 90^\circ, 180^\circ, 270^\circ$) or fine steps with keep-out awareness, orienting connectors outward.

---

## Consequences & Verification

- **Positive:** Accurate 3D interference checking, elimination of false AABB overlap positives, automated detection of obstructed USB ports and compromised RF antennas.
- **Negative:** Slightly higher arithmetic cost per candidate comparison during auto-placement (15 SAT dot products vs 3 AABB interval checks); mitigated by early-exit on the first separating axis.
- **Falsification Suite:** Predeclared tests in `foundry/placement.test.cjs` verifying 45° OBB clearance vs AABB false collision, edge-edge SAT separation, connector wall obstruction, RF keep-out violation, and packing determinism.
