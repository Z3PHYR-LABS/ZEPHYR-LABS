# KB-0004 — Reality Physics Schema, Finite-State Rejection & Safe Migration

- **ID:** `KB-0004`
- **Product:** `reality`
- **Task:** `reality-1`
- **Date:** 2026-12-23
- **Status:** Verified with deterministic falsification suite (`reality/schema.test.cjs`)

## Problem
Reality simulates 2D and 3D physical systems (mass-spring networks, elastic collisions, harmonic oscillators, and gravitational orbital mechanics). Previously:
1. `reality/spatial-core.js` had no `migrate()` or `normalize()` methods. Scenes were unversioned and lacked a canonical `schema: 1` property.
2. The simulation engine lacked explicit schema version tracking, allowing untested future structures or unvalidated inputs to be accepted.
3. Untrusted experiment JSON deserialization did not protect against prototype pollution (`__proto__`, `constructor`, `prototype`), malicious string IDs, or dangling spring references.
4. Physical boundary conditions required strict bounding: non-positive mass ($m \le 0$), negative radius ($r \le 0$), self-connecting springs ($a = b$), and non-finite numbers (`NaN`, `Infinity`, `-Infinity`) could cause zero-division or catastrophic state divergence.
5. In explicit numerical integration, stiff springs or excessive time steps could cause numerical blow-up; explicit finite-state guards were needed to catch and cleanly report instabilities rather than silently poisoning state with NaNs.

## Primary Sources (3+ Independent)
1. **Hairer, Lubich, Wanner — Geometric Numerical Integration: Structure-Preserving Algorithms for Ordinary Differential Equations (Springer, 2nd ed. 2006):** https://link.springer.com/book/10.1007/3-540-30666-8
   - Formulates Hamiltonian energy conservation, symplectic structure preservation, and phase-space volume preservation under symplectic Euler and Verlet schemes.
   - Proves that non-symplectic or unbounded explicit integrators lead to rapid artificial energy growth in oscillatory systems, whereas symplectic schemes exhibit bounded Hamiltonian oscillations over thousands of cycles when step sizes are within the stability limit.
2. **David Baraff & Andrew Witkin — Large Steps in Cloth Simulation (ACM SIGGRAPH 1998):** https://www.cs.cmu.edu/~baraff/papers/sig98.pdf
   - Analyzes numerical instability and stiffness in elastic spring-mass systems. Shows that when $k \cdot \Delta t^2 / m > 1$, explicit integration diverts towards catastrophic exponential explosion without finite-state guards and parameter bounds.
   - Recommends strict upper bounds on spring stiffness $k$ and validation of mass $m > 0$ and step size $\Delta t$ to ensure numerical well-posedness.
3. **OWASP — Prototype Pollution Prevention Cheat Sheet:** https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html
   - Outlines vulnerability vectors in recursive object cloning and JSON parsing where keys like `__proto__`, `constructor`, and `prototype` modify the global Object prototype.
   - Enforces key-stripping and using pure object dictionaries (`Object.create(null)`) during sanitization.
4. **NIST Special Publication 800-95 — Guide to Secure Web Applications:** https://csrc.nist.gov/publications/detail/sp/800-95/final
   - Establishes input validation standards: reject input containing non-canonical, denormalized, or non-finite floating-point representations (`NaN`, `Infinity`).

## Alternatives Compared (2+)
| Approach | Bundle Overhead | Offline / CSP Compliance | Security & Stability | Verdict |
|---|---|---|---|---|
| **A. Pure JS `migrate()`, `normalize()`, `safeClone()` & Finite Guards** | 0 external bytes, zero dependencies | 100% offline, strict CSP, no eval | Strips pollution keys, bounds physical parameters, catches NaN/Infinity immediately | **Selected** |
| **B. Third-party schema validator (Ajv / Zod)** | ~50–100 KB | Requires external module loading and bundler setup | Added supply-chain surface and lockfile maintenance | **Rejected** |
| **C. Clamping NaNs to zero in physics loop** | 0 external bytes | Offline | Masks numerical divergence; produces unphysical zombie simulations | **Rejected** |

## Invariants & Guardrails
- **Schema Migration:** Legacy fixtures lacking `schema` or having `schema: 0` are canonically upgraded to `schema: 1`. Unsupported future versions (`schema > 1`) are rejected.
- **Prototype Pollution Defense:** `safeClone()` recursively removes `__proto__`, `constructor`, and `prototype` property keys.
- **Top-Level Experiment Bounds:**
  - `schema`: strictly integer `1`.
  - `gravity`: finite number in $[-50, 50]\,\text{m/s}^2$.
  - `bounce` (coefficient of restitution): finite number in $[0, 1]$.
  - `bodies`: array of 1 to 32 bodies.
  - `springs`: array of 0 to 64 springs.
- **Body Invariants:**
  - `id`: alphanumeric with `_` and `-`, 1 to 64 characters (`^[a-zA-Z0-9_-]{1,64}$`), unique within the experiment.
  - `p` (position): 3-element vector, each component finite in $[-100, 100]\,\text{m}$.
  - `v` (velocity): 3-element vector, each component finite in $[-100, 100]\,\text{m/s}$.
  - `m` (mass): strictly positive finite number in $[0.01, 100]\,\text{kg}$.
  - `r` (radius): strictly positive finite number in $[0.02, 2.0]\,\text{m}$.
  - `fixed`: boolean. If `true`, velocity is clamped to $[0, 0, 0]$.
  - `color`: 6-character hex `#rrggbb`.
- **Spring Invariants:**
  - `a` and `b`: non-negative integers referencing distinct bodies ($0 \le a, b < \text{bodies.length}$, $a \ne b$).
  - Legacy spring resolution: if legacy experiments reference string body IDs for `a` and `b`, they are automatically resolved to corresponding body array indices during `migrate()`.
  - `length` (rest length): finite number in $[0.05, 20]\,\text{m}$.
  - `k` (stiffness): finite number in $[0, 500]\,\text{N/m}$.
  - `damping`: finite number in $[0, 50]\,\text{N}\cdot\text{s/m}$.
  - Coupled mass/damping stability: for every spring, $c \le 240 / u_{eff}$ where $u_{eff} = (a.fixed ? 0 : 1/m_a) + (b.fixed ? 0 : 1/m_b)$, preventing explicit damping overshoot at nominal 240 Hz. In `migrate()`, excessive damping is clamped to this stability ceiling.
- **Finite-State Rejection & Numerical Stability:**
  - Step size $\Delta t$: must be finite, strictly positive, and $\le 0.1\,\text{s}$.
  - Quasi-implicit dissipative damping: $q_{damp} = \frac{c}{1 + c \cdot u_{eff} \cdot \Delta t} \cdot ((v_b - v_a) \cdot n)$ unconditionally guarantees monotonic kinetic energy dissipation without reversal or amplification under stiff dampers or light masses.
  - If any body position, velocity, force, or energy evaluates to non-finite (`NaN` or `Infinity`), the engine immediately throws `Error("Numerical instability")`.
  - Conservative Hamiltonian oscillator: relative energy drift remains $< 0.03$ over 2,400 steps ($10\,\text{s}$ simulated at $240\,\text{Hz}$).
