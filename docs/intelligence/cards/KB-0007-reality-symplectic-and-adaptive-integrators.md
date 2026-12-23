# KB-0007 — Reality Symplectic Integrators, Yoshida 4th-Order Composition & Step-Halving Error Analysis

- **ID:** `KB-0007`
- **Product:** `reality`
- **Task:** `reality-2`
- **Date:** 2026-12-23
- **Status:** Verified with deterministic falsification suite (`reality/integrators.test.cjs`) & mutation suite (`scripts/mutate-reality-integrators.cjs`)

## Problem
In multi-body dynamics and spatial physics simulation, numerical integration is the core mechanism that propagates state forward in time. Conventional fixed-step low-order integrators present critical limitations:
1. **Hamiltonian Energy Drift:** Standard explicit Runge-Kutta methods (such as RK4) are non-symplectic. When applied to conservative oscillatory systems (e.g., undamped springs, planetary orbits), they introduce artificial numerical damping or secular energy growth, causing orbits to decay or explode over extended runtimes.
2. **Low-Order Phase Error:** Standard first-order (Euler) and second-order (Verlet) integrators accumulate significant phase error over long trajectories, requiring prohibitively small step sizes to maintain acceptable trajectory fidelity.
3. **Absence of Step-Halving Verification:** Without a rigorous local truncation error estimator based on step-halving (Richardson extrapolation), simulations cannot verify their mathematical convergence order or dynamically adapt step sizes near stiff interactions.
4. **Lack of Analytical Error Verification:** Empirical convergence slopes must be validated against closed-form analytical solutions to guarantee that the mathematical implementation achieves its theoretical order of accuracy.

## Primary Sources (4 Independent)
1. **Haruo Yoshida (1990) — "Construction of higher order symplectic integrators"**, Physics Letters A, 150(5-7): 262-268. https://doi.org/10.1016/0375-9601(90)90092-3
   - Demonstrates that any 2nd-order time-reversible symmetric symplectic integrator $S_2(\tau)$ can be composed into a 4th-order symplectic integrator $S_4(\Delta t) = S_2(w_1 \Delta t) \circ S_2(w_0 \Delta t) \circ S_2(w_1 \Delta t)$ using real weights $w_1 = (2 - 2^{1/3})^{-1} \approx 1.35120719$ and $w_0 = 1 - 2w_1 \approx -1.70241438$.
   - Proves that symmetry eliminates all odd error powers ($E_3 = 0, E_5 = 0$), while the algebraic constraint $2 w_1^3 + w_0^3 = 0$ eliminates the leading 3rd-order commutator bracket, achieving global $O(\Delta t^4)$ convergence.
2. **Ernst Hairer, Christian Lubich, Gerhard Wanner (2006) — "Geometric Numerical Integration: Structure-Preserving Algorithms for Ordinary Differential Equations"**, Springer Series in Computational Mathematics, Vol. 31 (2nd ed.). https://link.springer.com/book/10.1007/3-540-30666-8
   - Rigorously establishes backward error analysis: symplectic integrators do not solve the original Hamiltonian $H$, but instead follow the exact trajectory of a perturbed modified Hamiltonian $\tilde{H} = H + h^p H_p + \dots$. Consequently, energy error remains strictly bounded without secular drift for exponentially long times.
   - Formulates the work-energy theorem for non-Hamiltonian systems and proves phase-space volume preservation under symplectic maps.
3. **Hairer, Nørsett, Wanner (1993) — "Solving Ordinary Differential Equations I: Nonstiff Problems"**, Springer Series in Computational Mathematics, Vol. 8. https://doi.org/10.1007/978-3-540-56670-0
   - Comprehensive formulation of Runge-Kutta order conditions, Butcher tableaus, Richardson extrapolation, and local error estimation via step-halving.
   - Derives the exact error estimate $E = \frac{y_{fine} - y_{coarse}}{2^p - 1}$ for an order-$p$ method and establishes step size adaptation heuristics.
4. **L. F. Shampine & M. K. Gordon (1975) — "Computer Solution of Ordinary Differential Equations: The Initial Value Problem"**, W.H. Freeman & Co.
   - Formalizes step size control, order ratios across successive halvings ($E(h)/E(h/2) \to 2^p$), and defensive finite-state verification under floating-point precision constraints.

## Alternatives Compared (3)
| Approach | Computational Cost | Symplectic Phase Preservation | Order of Convergence | Handling of Damping & Non-Conservative Forces | Verdict |
|---|---|---|---|---|---|
| **A. Modular Suite (Verlet, Yoshida-4, RK4, Step-Halving & Curves)** | 1 force eval (Verlet), 3 evals (Yoshida), 4 evals (RK4) | Strictly preserved for Verlet & Yoshida-4 | Order 1, 2, 4 selectable with Richardson extrapolation | Seamless: quasi-implicit dissipative damping in Verlet/Yoshida, general stage evaluation in RK4 | **Selected** |
| **B. Third-Party ODE Library (numericjs / odex / mathjs)** | High (~50–200 KB bundle) | Typically non-symplectic (standard RK or BDF only) | Variable | Requires external module loading, bundler changes, and supply-chain review | **Rejected** |
| **C. Implicit Backward Euler for all steps** | Expensive: requires matrix inversion / Newton-Raphson per step | Artificial numerical dissipation; destroys oscillator energy | Order 1 only | Excessive damping of physical oscillations | **Rejected** |

## Invariants & Guardrails
- **Exact Convergence Orders Verified:**
  - Semi-Implicit Euler: empirical log-log error slope $\approx 1.0$ (order 1).
  - Velocity Verlet: empirical log-log error slope $\approx 2.0$ (order 2).
  - Yoshida 4th-Order: empirical log-log error slope $\approx 4.0$ (order 4).
  - Classical RK4: empirical log-log error slope $\approx 4.0$ (order 4).
- **Step-Halving Error Ratios:**
  - Order 2 (Verlet): ratio $\frac{E(h)}{E(h/2)} = 4.0 \pm 0.25$.
  - Order 4 (Yoshida & RK4): ratio $\frac{E(h)}{E(h/2)} = 16.0 \pm 0.8$.
- **Hamiltonian Preservation on Undamped Harmonic Oscillator (2,400 steps):**
  - Verlet relative energy drift: $< 0.002$ ($< 0.2\%$).
  - Yoshida-4 relative energy drift: $< 0.00002$ ($< 0.002\%$, $> 50\times$ more precise than Verlet).
  - RK4 demonstrates monotonic artificial energy decay (proving necessity of symplectic integrators).
- **Physical Conservation Invariants:**
  - Isolated collision systems strictly conserve total linear momentum: $\|\Delta \vec{P}\| < 10^{-12}$.
  - Viscously damped systems strictly obey the Work-Energy Theorem: total mechanical energy is monotonically non-increasing ($\Delta E \le 0$).
- **Defensive Finite Guards:**
  - $\Delta t$ must be a positive finite number $\le 0.1\,\text{s}$.
  - Any non-finite input (`NaN`, `Infinity`) throws `Error("Numerical instability")`.
  - Fixed bodies strictly maintain constant position and zero velocity.
