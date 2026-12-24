# ADR-0028: Reality Physical Verification Laboratory: Analytical Benchmarks, Constrained Multi-Body Dynamics & Contact Tolerances

## Status
Accepted

## Context
DAG milestone `reality-7` ("challenge") requires demonstrating comprehensive physical verification evidence across the entire Reality simulation stack:
1. **Verification Laboratory Specification (`reality/examples/verification-lab.json`)**:
   - Golden multi-suite physical benchmark document adhering to schemaVersion 1 with explicit SI unit compliance.
   - 11 benchmark experiments grouped across 3 primary mechanical regimes:
     * **Analytical Closed-Form Suite**: Undamped harmonic oscillator, viscous damped harmonic oscillator, ballistic fall with quadratic aerodynamic drag, Kepler two-body central force orbit, and torque-free symmetrical rigid body precession.
     * **Constrained Multi-Body Suite**: Large-angle simple pendulum with exact Jacobi complete elliptic integral period $T = 4\sqrt{L/g}K(\sin^2(\theta_0/2))$, constrained double pendulum with Baumgarte stabilization drift bounds ($|\Phi(q)| \le 0.1$ mm), and revolute hinge joint orthogonality locking.
     * **Contact & Impact Mechanics Suite**: 3D oblique elastic impact verifying Newton's restitution law ($v_{rel}^+ = -e v_{rel}^-$) and linear momentum conservation, Coulomb friction inclined plane stick-slip transition at critical angle $\theta_c = \arctan(\mu_s)$, and 3-box vertical stacking equilibrium verifying normal force reaction balance and resting velocity bounds.
2. **Analytical Verification Engine (`reality/verification.js`, `reality/core/verification.js`)**:
   - Zero-dependency mathematical solver computing exact closed-form trajectories, elliptic integrals via Arithmetic-Geometric Mean (AGM), and energy/momentum invariant audits.
   - Evaluates simulation states against explicit tolerances: `atol`, `rtol`, `energyDriftMax`, `angularMomentumDriftMax`, and `maxJointDrift`.
   - Exports formatted Markdown verification reports and structured JSON summaries.
3. **Core & UI Integration**:
   - Re-exports `RealityCore.Verification` and `SpatialCore.Verification` with universal UMD packaging.
   - Embedded `DEFAULT_LAB_SPEC` fallback providing 100% offline functionality in browsers where Node.js filesystem `require` is unavailable.
   - Reality Studio UI controls (`#run-verification`, `#export-verif-report`) with live status feedback in `reality/index.html` and `reality/app.js`.

## Primary Sources
1. **Hairer, E., Lubich, C., & Wanner, G. (2006)**. *Geometric Numerical Integration: Structure-Preserving Algorithms for Ordinary Differential Equations*. Springer Series in Computational Mathematics, Vol. 31. (Symplectic integration, invariant preservation, and Hamiltonian energy bounds).
2. **Goldstein, H., Poole, C., & Safko, J. (2002)**. *Classical Mechanics* (3rd ed.). Addison-Wesley. (Harmonic and damped oscillators, central force Kepler problem, Euler equations for symmetrical top precession, and large-angle pendulum elliptic integrals).
3. **Baraff, D. (1994)**. *Fast Contact Force Computation for Nonpenetrating Rigid Bodies*. ACM SIGGRAPH. (Non-penetration constraints, normal force equilibrium, and Coulomb friction stick-slip conditions).
4. **Catto, E. (2006–2011)**. *Iterative Dynamics with Temporal Coherence* & *Modeling and Solving Constraints*. GDC Proceedings. (Projected Gauss-Seidel constraint solver, Baumgarte velocity stabilization, and split-impulse position correction).
5. **Abramowitz, M., & Stegun, I. A. (1964)**. *Handbook of Mathematical Functions*. National Bureau of Standards. (Complete elliptic integral of the first kind $K(m)$ and Arithmetic-Geometric Mean algorithm).

## Architectural Decision & Alternatives Considered
- **Alternative A: Ad-Hoc Assertion Checks Inside Unit Test Files Alone**:
  * *Pros*: Minimal new files.
  * *Cons*: Fails DAG requirement for an exportable, standalone `reality/examples/verification-lab.json` specification; inaccessible to UI users; cannot be exported as independent audit artifacts; lacks structured tolerance thresholds. Rejected.
- **Alternative B: External Physics Benchmark Frameworks (e.g., PyBullet, MuJoCo, ODE)**:
  * *Pros*: Pre-existing benchmark suites.
  * *Cons*: Incompatible with zero-cost, zero-external-install offline JavaScript requirements; introduces non-permissive or complex dependencies violating Level 1 runtime license allowlists; does not verify Reality's native integrators. Rejected.
- **Alternative C (Chosen): Self-Contained Verification Lab Specification + AGM Elliptic Integral Solver + Exact Closed-Form Reference Engine + Browser-Safe Fallbacks**:
  * *Selection*: Implemented `reality/examples/verification-lab.json`, `reality/verification.js`, `reality/core/verification.js`, `reality/verification-lab.test.cjs`, and `scripts/mutate-reality-verification.cjs`.
  * Fully integrated into `RealityCore`, `SpatialCore`, and `RealityApp`.
  * Verified 100% pass across all 11 benchmarks and 12/12 mutations killed.

## Consequences
- Completes the core physics verification challenge for Zephyr Reality (Milestone `reality-7`).
- Establishes mathematical confidence in symplectic, constrained, and contact solvers.
- Clean integration with existing test harness and CI workflows.
- Fully offline and zero-dependency, preserving strict CSP and permissive MIT licensing.
