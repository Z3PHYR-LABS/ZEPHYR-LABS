# ADR-0007 — Reality Symplectic, Yoshida 4th-Order, Classical RK4 & Step-Halving Integrators

- **Date:** 2026-12-23
- **Status:** Accepted
- **Related:** `reality-2`, `KB-0007`, `reality/integrators.js`, `reality/core/integrators.js`, `reality/integrators.test.cjs`

## Context
Reality simulates 2D and 3D physical systems, including multi-body elastic networks, gravitational orbital mechanics, harmonic oscillators, and contact collisions. Prior to this ADR, `reality/spatial-core.js` relied exclusively on a fixed-step semi-implicit Euler / Verlet solver with Courant-based substepping.

While suitable for interactive game loops, long-duration or high-precision physical simulation revealed fundamental constraints:
1. First- and second-order integrators without higher-order symplectic alternatives suffer secular phase drift or artificial energy growth/decay over extended simulations.
2. Standard non-symplectic integrators (such as classical Runge-Kutta) violate phase space volume conservation (Liouville's theorem), artificially draining energy from conservative Hamiltonian systems.
3. Lack of a rigorous step-halving Richardson extrapolation mechanism prevented empirical verification of local truncation error and adaptive time stepping.
4. No standardized error curve benchmark existed to mathematically verify convergence rates ($O(\Delta t)$, $O(\Delta t^2)$, $O(\Delta t^4)$) against exact analytical solutions.

## Decision
1. Implement `RealityIntegrators` (`reality/integrators.js` and `reality/core/integrators.js`):
   - **Velocity Verlet (Order 2 Symplectic):** Time-reversible, phase-space volume-preserving integrator for separable Hamiltonian systems $H(p, q) = T(p) + V(q)$, exhibiting bounded Hamiltonian oscillations with zero secular energy growth over millions of cycles.
   - **Yoshida 4th-Order (Order 4 Symplectic):** Symmetric 3-stage composition of Velocity Verlet steps using Haruo Yoshida's coefficients $w_1 = (2 - 2^{1/3})^{-1}$ and $w_0 = 1 - 2w_1$, achieving exact 4th-order global convergence ($O(\Delta t^4)$) while strictly preserving the symplectic 2-form.
   - **Classical Runge-Kutta 4 (RK4, Order 4 General):** Four-stage explicit integrator for non-conservative and velocity-dependent systems (e.g. viscous dampers, air drag, and time-dependent forcing).
   - **Semi-Implicit Euler (Order 1 Symplectic):** Standard baseline for fast low-overhead updates.
2. Implement **Step-Halving & Richardson Extrapolation** (`stepHalving(state, dt, options)`):
   - Compares 1 coarse step of size $\Delta t$ with 2 half-steps of size $\Delta t / 2$.
   - Computes local truncation error norm $E = \|y_{fine} - y_{coarse}\| / (2^p - 1)$ where $p = 2$ for Verlet and $p = 4$ for Yoshida / RK4.
   - Generates Richardson extrapolated state $y_{extrap} = y_{fine} + (y_{fine} - y_{coarse}) / (2^p - 1)$ which cancels the leading-order error term and boosts accuracy by several orders of magnitude.
   - Confirms interval convergence ratio: $\frac{E(h)}{E(h/2)} \approx 2^p$ (4.0 for order 2, 16.0 for order 4).
3. Implement **RK Error Curves Benchmark** (`rkErrorCurves(options)`):
   - Evaluates trajectory against exact analytical harmonic oscillator solution $x(t) = x_0 \cos(\omega t) + (v_0/\omega) \sin(\omega t)$ over step sizes $h \in [0.08, 0.04, 0.02, 0.01, 0.005]$.
   - Performs log-log linear regression to empirically extract convergence slopes: Euler $\approx 1.0$, Verlet $\approx 2.0$, Yoshida $\approx 4.0$, and RK4 $\approx 4.0$.
4. Implement **Work-Energy & Momentum Physical Invariant Audit** (`workEnergyAudit(before, after)`):
   - Enforces linear momentum conservation ($\|\Delta \vec{P}\| < 10^{-12}$) on isolated systems.
   - Enforces the Work-Energy theorem on damped systems: total mechanical energy must monotonically dissipate or conserve ($\Delta E \le 0$).
5. Finite-State Guards & Defensive Safety:
   - Rejects non-finite numbers (`NaN`, `Infinity`, `-Infinity`) in any coordinate, velocity, or force term with `Error("Numerical instability")`.
   - Bounds step size $\Delta t \in (0, 0.1]\,\text{s}$.
   - Enforces fixed body invariance: anchors remain strictly motionless with zero velocity across all substages.
   - Preserves offline execution, strict CSP, and zero external dependencies.

## Consequences
- Empirical mathematical proof of order 2 and order 4 convergence and step-halving ratios integrated into automated test suites.
- Long-duration Hamiltonian stability with $>50\times$ precision advantage for Yoshida-4 over Verlet at identical step sizes.
- Full backward compatibility with existing `SpatialCore` presets, UI controls, and desktop packaging (`desktop/prepare.cjs`).
- Zero supply chain additions or runtime license contamination.
