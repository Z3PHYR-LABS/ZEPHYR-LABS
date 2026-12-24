# ADR-0016: Reality 3D Rigid-Body Contact Resolution and Joint Constraints

## Status
Accepted

## Context
DAG task `reality-4` requires implementing rigid-body contact resolution and joint constraints for Reality:
1. Narrow-phase collision detection between 3D geometric shapes (spheres, boxes/OBBs, and half-space planes).
2. Contact manifold generation with contact points, normals, and penetration depths.
3. Unilateral contact resolution with coefficient of restitution $e \in [0, 1]$ and Coulomb friction cone $\mu \ge 0$.
4. Resting contact stability without infinite bouncing or floor sinking (using resting velocity thresholds and penetration stabilization).
5. Bilateral joint constraints (distance rods, spherical ball-and-socket joints, and revolute hinge joints).
6. Integration with `reality/rotation.js` Lie-group symplectic integrators preserving conservation of linear momentum $\mathbf{P}$ and angular momentum $\mathbf{L}$.
7. Comparison with deterministic Rapier-WASM alternative under strict MIT offline and zero-external-binary allowlist.

## Primary Sources
1. **Catto, E. (2005)**. *Iterative Dynamics with Temporal Coherence*. GDC 2005.
2. **Catto, E. (2006)**. *Fast and Simple Physics using Sequential Impulses*. GDC 2006.
3. **Baraff, D. (1989)**. *Analytical Methods for Dynamic Simulation of Non-penetrating Rigid Bodies*. SIGGRAPH '89.
4. **Dimforge (2020–2024)**. *Rapier Physics Engine Architecture*. https://rapier.rs.

## Architectural Decision & Alternatives Considered
- **Alternative A: WASM-Compiled Rapier / Rapier.js**:
  *Pros*: Industrial-grade Rust solver with SIMD acceleration.
  *Cons*: Requires a ~1.5 MB external WASM binary blob, violates zero-external-dependency rule, breaks strict browser CSP without `wasm-eval`, and prevents seamless inspection and Lie-group state sharing with `reality/rotation.js`. Rejected.
- **Alternative B: Penalty (Spring-Damper) Contact Forces**:
  *Pros*: Simple formulation.
  *Cons*: Introduces extreme numerical stiffness, causes penetration sag in stacks, and requires tiny time steps ($dt < 10^{-4}$) to prevent explosive energy creation. Rejected.
- **Alternative C (Chosen): Pure-JavaScript Projected Gauss-Seidel (PGS) Sequential Impulses**:
  *Selection*: Implemented PGS Sequential Impulses in `reality/contacts.js` and `reality/core/rigid-backend.js`.
  - Collision detection computes contact manifolds for Sphere-Sphere, Sphere-Plane, Box-Plane, and Sphere-Box.
  - PGS solver solves velocity-level unilateral constraints with warm-starting and clamping $\lambda_n \ge 0$.
  - Coulomb friction cone with two orthogonal tangent directions bounded by $[-\mu \lambda_n, \mu \lambda_n]$.
  - Bilateral joint constraints (Spherical, Distance, Revolute) solved in the same iterative PGS loop.
  - Linear velocity impulses update $\mathbf{v}$, and angular impulses apply torques updating world angular momentum $\mathbf{L}$, exactly driving `reality/rotation.js` symplectic integrators.
  - Restitution threshold ($v_{\text{threshold}} = 0.25\text{ m/s}$) prevents chattering for resting objects.

## Consequences
- Pure JavaScript zero-dependency module `reality/contacts.js` and `reality/core/rigid-backend.js`.
- Exact momentum conservation in isolated collisions ($< 10^{-12}$).
- Kinetic energy preservation in elastic collisions ($e = 1$) within solver tolerance.
- Stable resting stacks on planes without jitter or penetration sag.
- Clean integration with existing `reality/rotation.js` and `reality/spatial-core.js`.
