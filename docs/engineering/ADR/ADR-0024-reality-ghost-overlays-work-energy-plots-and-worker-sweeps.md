# ADR-0024: Reality Ghost Overlays, Work-Energy Conservation Theorem & Background Worker Sweeps

## Status
Accepted

## Context
DAG milestone `reality-6` ("ghost") requires extending the offline Reality physics workbench with:
1. **Ghost Overlays**: Stroboscopic and continuous motion trajectory visualization displaying translucent ghost snapshots of bodies, springs, and velocity vectors along past simulation intervals without unbounded memory growth or frame drops.
2. **Work-Energy Conservation Plots**: Real-time tracking of the physical Work-Energy Theorem ($W_{\text{net}} = \Delta K \iff \Delta (K + U) = W_{\text{diss}}$), strictly accounting for non-conservative dissipated work $W_{\text{diss}}$ across viscous spring damping ($P_{\text{damp}} = -\gamma (\mathbf{v}_{\text{rel}} \cdot \hat{\mathbf{n}})^2 \le 0$), inelastic particle collisions ($\Delta K_{\text{coll}} = -\frac{1}{2} \frac{1 - e^2}{1/m_a + 1/m_b} (\mathbf{v}_{\text{rel}} \cdot \hat{\mathbf{n}})^2 \le 0$), and inelastic boundary wall impacts ($\Delta K_{\text{wall}} = -\frac{1}{2} m v_n^2 (1 - e^2) \le 0$). Verifying invariant energy balance $E(t) - W_{\text{diss}}(t) \equiv E(0)$ within numerical integrator tolerances.
3. **Background Worker Parameter Sweeps**: Multi-trial physical parameter sweep engine exploring physical behavior across varying stiffness $k$, damping $\gamma$, gravity $g$, restitution $e$, attraction $G$, and body mass $m$, dispatched to background Web Workers (or Node.js `worker_threads` / cooperative chunked fallback) with immediate job cancellation handles (`cancel()`), live progress reporting, spectral trajectory analysis (period $T$, natural frequency $f = 1/T$, amplitude $A_{\text{max}}$, decay rate $\lambda$), and ensemble sweep trajectory overlays.
4. **Strict Architectural Hard Floors**: Zero external dependencies, permissive MIT licensing, zero `eval` or dynamic code evaluation, strict CSP (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; object-src 'none'`), no inline style attribute violations, zero PII or network requests, interaction freeze $\le 150\text{ms}$, and responsive layout supporting 1440x900 and 1280x720 viewports.

## Primary Sources
1. **Goldstein, H., Poole, C., & Safko, J. (2002)**. *Classical Mechanics* (3rd ed.). Addison-Wesley. (Work-energy theorem, Hamiltonian dynamics, dissipative phase-space trajectories).
2. **Hairer, E., Lubich, C., & Wanner, G. (2006)**. *Geometric Numerical Integration: Structure-Preserving Algorithms for Ordinary Differential Equations*. Springer. (Symplectic structure preservation, energy drift quantification, dissipative work balance).
3. **W3C (2021)**. *Web Workers Specification*. W3C Recommendation. (Dedicated workers, message passing, thread isolation, structured clone, and cooperative cancellation).
4. **Baraff, D., & Witkin, A. (1998)**. *Large Steps in Cloth Simulation*. ACM SIGGRAPH 98. (Damped mass-spring mechanics and viscous dissipation power).

## Architectural Decision & Alternatives Considered
- **Alternative A: Persistent Canvas Accumulation Without State Snapshots**:
  *Pros*: Minimal memory overhead.
  *Cons*: Cannot adjust ghost opacity, interval, or count retroactively; ghosts accumulate indefinitely, creating visual clutter; cannot clear ghosts without wiping active bodies; impossible to extract trajectory data or render parameter sweep comparisons. Rejected.
- **Alternative B: Main-Thread Synchronous Execution for Parameter Sweeps**:
  *Pros*: Avoids Web Worker message-passing overhead and serialization.
  *Cons*: Running 10–50 simulation trials sequentially on the main UI thread freezes the browser for several seconds, severely violating the 150ms interaction freeze threshold and failing WCAG accessibility guidelines. Cannot be cancelled cleanly if user adjusts parameters mid-sweep. Rejected.
- **Alternative C (Chosen): Decoupled Snapshot Ghost Ring Buffer + Exact Work-Energy Theorem Tracking + Cancellable Web Worker Parameter Sweeper**:
  *Selection*: Implemented `reality/ghost.js`, `reality/sweep.js`, `reality/sweep-worker.js`, `reality/core/ghost.js`, `reality/core/sweep.js`, and upgraded `reality/app.js` and `reality/index.html`.
  - **Ghost Trail Manager (`createGhostTrail`)**: Bounded FIFO ring buffer holding up to 60 snapshots with configurable interval and decaying alpha transparency. Supports rendering both stroboscopic past motion and multi-trial parameter sweep ensemble trajectories.
  - **Work-Energy Conservation Engine (`createWorkEnergyTracker`, `stepWithWorkEnergy`)**: Computes exact instantaneous kinetic energy $K$, gravitational potential $U_g$, spring potential $U_s$, attraction potential $U_G$, and integrates dissipated work $W_{\text{diss}}$ across all damping forces and inelastic impacts. Multi-series canvas plot renders $K$, $U$, $E$, $W_{\text{diss}}$, and Energy Balance $E - W_{\text{diss}}$ with zero baseline and dynamic scaling. Exposes RFC 4180 CSV and JSON audit exports.
  - **Parameter Sweep Engine (`runParameterSweep`)**: Dispatches parameter sweeps to `reality/sweep-worker.js` with progress events and immediate cancellation (`cancel()`). Features trajectory spectral analysis detecting zero-crossings, turning points, oscillation period $T$, and decay envelopes.
  - **Zero Inline Styles**: Progress tracking uses semantic HTML5 `<progress class="progress-bar hidden">` and CSS classes (`.hidden`) to maintain strict compliance with CSP `style-src 'self'`.

## Consequences
- High-precision physical diagnostics and visualization workbench for Zephyr Reality.
- Mathematical verification that $E(t) - W_{\text{diss}}(t) \equiv E(0)$ across complex mass-spring-damper and inelastic collision systems.
- Zero-freeze parameter exploration running in background threads without blocking user interaction.
- Verified by 13 unit and falsification tests in `reality/ghost.test.cjs` and 8/8 mutations killed in `scripts/mutate-reality-ghost.cjs`.
- 100% clean offline Playwright checks across 1440x900 and 1280x720 viewports with zero CSP errors and zero external requests.
