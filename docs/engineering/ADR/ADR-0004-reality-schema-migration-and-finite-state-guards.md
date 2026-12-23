# ADR-0004 — Reality Physics Schema Normalization, Finite-State Guards & Safe Migration

- **Date:** 2026-12-23
- **Status:** Accepted
- **Related:** `reality-1`, `KB-0004`, `reality/spatial-core.js`, `reality/schema.test.cjs`

## Context
Reality is an offline physical simulation platform designed for interactive experimentation across 2D orbital/spring dynamics and 3D spatial multi-body elastic networks. Experiments are serialized to JSON containing simulation parameters (`gravity`, `bounce`), body arrays with spatial coordinates, velocities, masses, and radii, and spring arrays defining elastic links.

Prior to this ADR, `reality/spatial-core.js` had no `migrate()` or `normalize()` methods. Experiments lacked a version field, leaving schemas vulnerable to untested mutations. Untrusted JSON was directly parsed without prototype pollution sanitization. Stiff springs, negative masses, zero radii, self-connecting springs, or out-of-range floats could produce zero-division or silent NaN propagation.

## Decision
1. Implement `SpatialCore.migrate(experiment)`:
   - Accept legacy unversioned or `schema: 0` experiments and upgrade to canonical `schema: 1`.
   - Provide safe physical defaults (`gravity: 9.8`, `bounce: 0.75`, default body palette cycling, fixed body zero velocity).
   - Resolve spring references by string body ID to valid array indices.
   - Reject unsupported future schema versions (`schema > 1`).
2. Implement `SpatialCore.normalize(experiment)`:
   - Strip prototype pollution keys (`__proto__`, `constructor`, `prototype`) using recursive `safeClone()`.
   - Ensure clean deep copies of positions and velocities.
3. Enforce strict physical boundary validation in `SpatialCore.validate(experiment)`:
   - Verify `schema === 1`.
   - Bounded gravity: $[-50, 50]\,\text{m/s}^2$.
   - Bounded restitution: $[0, 1]$.
   - Bounded bodies: 1 to 32 bodies.
   - Strictly positive mass $m \in [0.01, 100]\,\text{kg}$ and radius $r \in [0.02, 2.0]\,\text{m}$.
   - Valid body ID regex `^[a-zA-Z0-9_-]{1,64}$`, enforcing uniqueness.
   - Bounded springs: 0 to 64 springs.
   - Distinct non-loop spring endpoints ($a \ne b$, $0 \le a, b < \text{bodies.length}$).
   - Bounded spring rest length $[0.05, 20]\,\text{m}$, stiffness $k \in [0, 500]\,\text{N/m}$, damping $\in [0, 50]\,\text{N}\cdot\text{s/m}$.
   - Coupled mass/damping stability: require $c \le 240 / u_{eff}$ where $u_{eff} = (a.fixed ? 0 : 1/m_a) + (b.fixed ? 0 : 1/m_b)$ preventing explicit damping overshoot at 240 Hz nominal step.
4. Implement Finite-State Guards in `SpatialCore.step(s, dt)` and `SpatialCore.energy(s)`:
   - Guard against invalid or non-positive time step $\Delta t$.
   - Implement unconditionally dissipative quasi-implicit damping $q_{damp} = \frac{c}{1 + c \cdot u_{eff} \cdot \Delta t} v_{rel}$ ensuring monotonic energy dissipation under stiff dampers.
   - Detect non-finite numbers (`NaN`, `Infinity`, `-Infinity`) in any coordinate, velocity, force, or energy term and throw `Error("Numerical instability")`.
5. Provide golden experiment fixtures (`reality/fixtures/oscillator.json`, `pendulum.json`, `chain.json`, `collision.json`) and verify bit-for-bit round-trip serialization.
6. Create deterministic falsification suite `reality/schema.test.cjs` with 15 checks and integrate into `package.json` and CI workflows.

## Consequences
- Guaranteed backward compatibility for legacy Reality spatial experiments.
- Complete protection against prototype pollution and out-of-memory or zero-division crashes on untrusted JSON imports.
- Explicit finite-state rejection ensures physics engine never silently corrupts simulation state with NaNs.
- Zero runtime dependencies added, preserving offline execution and strict CSP compliance.
