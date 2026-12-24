# ADR-0015: Dimension Quaternion Shortest-Path SLERP, Spherical Cubic Splines (Squad), and Cubic Endpoint Boundary Conditions

## Context & Problem Statement
In Dimension 0.5/0.6, keyframe animation interpolated 6-DOF poses `[x, y, z, rx, ry, rz]` using decoupled scalar channel interpolation. While position `[x, y, z]` works well in Euclidean space, Euler angles `[rx, ry, rz]` suffer from gimbal lock (singularity at pitch $\pm 90^\circ$), path dependence, angular velocity discontinuities ($C^0$), and lack of shortest-path geodesic traversal. Furthermore, camera tracks and transform animation require higher-order $C^1$ continuity and well-defined boundary conditions at trajectory endpoints (clamped zero derivatives, natural finite differences, or seamless periodic looping).

## Decision Drivers
1. **Mathematical Robustness**: Geodesic shortest path on $\mathbb{S}^3$, gimbal lock immunity across all $\mathrm{SO}(3)$, and numerical stability near $\theta \to 0$ without division-by-zero or NaN artifacts.
2. **Smooth Trajectories ($C^1$ Continuity)**: Support spherical cubic spline interpolation (Shoemake Squad) for orientation and centripetal cubic Hermite splines for spatial positions.
3. **Endpoint Boundary Constraints**: Clean support for clamped endpoints (start/stop from rest with zero velocity), natural endpoints (finite difference momentum), and looping tracks.
4. **Backward Compatibility**: Fully preserve existing 6-DOF scene JSON fixtures (`from`, `to`, `keys` with modes `linear`, `smooth`, `hold`, `ease-in`, `ease-out`) while enabling enhanced quaternion curves.
5. **Security & Zero Dependencies**: Strict input validation, prototype pollution defense, bounded execution, and pure MIT runtime without external packages.

## Considered Options
- **Option 1**: Euler angle spline interpolation with wrap-around modulo $2\pi$.
  - *Cons*: Still suffers from gimbal lock at $\pm 90^\circ$, arbitrary intermediate axis wobble, and discontinuous derivatives.
- **Option 2**: Normalized linear interpolation (NLERP) for rotations.
  - *Pros*: Fast, simple.
  - *Cons*: Non-constant angular velocity; velocity accelerates near middle of large rotations; cannot produce $C^1$ cubic splines.
- **Option 3**: Quaternion Shortest-Path SLERP + Squad Spherical Cubic Spline + Centripetal Cubic Hermite with Endpoint Conditions (Chosen).
  - *Pros*: Geodesic shortest-path on $\mathbb{S}^3$; antipodal sign inversion ensures $\theta \le 180^\circ$; NLERP fallback ensures zero numerical division risks; Squad provides continuous angular velocity; Hermite provides smooth spatial trajectories with configurable boundary conditions.

## Decision Outcome
Implement `DimensionCurves` in `dimension/core/curves.js` and `dimension/curves.js`, exposing:
- `slerp(q0, q1, t, shortestPath)`: Spherical linear interpolation with automatic antipodal inversion when $\mathbf{q}_0 \cdot \mathbf{q}_1 < 0$ and robust NLERP fallback when $1 - |\mathbf{q}_0 \cdot \mathbf{q}_1| < 10^{-6}$.
- `squad(q0, a0, b1, q1, t)`: Spherical and Quadrangle cubic spline on $\mathbb{S}^3$ with automated inner control point derivation for $C^1$ angular velocity continuity.
- `hermite(p0, m0, p1, m1, t)` and `catmullRom(p0, p1, p2, p3, t, alpha)`: Euclidean cubic splines for 3D translation and scalar channels.
- `CurveTrack`: High-level timeline track sampler supporting configurable endpoint boundary conditions (`'clamped'`, `'natural'`, `'loop'`) and backward-compatible 6-DOF / quaternion pose sampling.

## Verification
- Comprehensive deterministic falsification tests in `dimension/curves.test.cjs`.
- Targeted mutation checks in `scripts/mutate-dimension-curves.cjs` killing mutants on shortest-path sign flip, NLERP fallback threshold, Squad inner point exponent, and Hermite basis coefficients.
- Offline Playwright browser checks at 1440x900 and 1280x720.
