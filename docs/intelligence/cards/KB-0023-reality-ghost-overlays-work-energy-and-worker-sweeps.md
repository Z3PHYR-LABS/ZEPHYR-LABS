---
id: KB-0023
product: reality
taskId: reality-6
title: "Reality Ghost Overlays, Work-Energy Conservation Balance, and Multi-Threaded Parameter Sweeps"
sources:
  - "https://doi.org/10.1007/978-3-540-56670-0"
  - "https://html.spec.whatwg.org/multipage/workers.html"
  - "https://www.cs.cmu.edu/~baraff/papers/sig98.pdf"
  - "https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html"
verifiedAt: "2026-12-24"
---

# Reality Ghost Overlays, Work-Energy Conservation Balance, and Multi-Threaded Parameter Sweeps

## 1. Physical Principle & Mathematical Foundation

### Work-Energy Theorem for Non-Conservative Mechanical Systems
In conservative Newtonian systems, mechanical energy $E = K + U$ is an invariant of motion ($dE/dt = 0$). However, physical engineering systems frequently include non-conservative forces, such as viscous fluid damping in springs ($\mathbf{F}_{\text{damp}} = -\gamma (\mathbf{v}_{\text{rel}} \cdot \hat{\mathbf{n}}) \hat{\mathbf{n}}$) and restitution loss in inelastic collisions ($e < 1$).

By the Work-Energy Theorem:
$$W_{\text{net}} = \Delta K$$
Dividing net work into conservative work $W_{\text{cons}} = -\Delta U$ and non-conservative dissipated work $W_{\text{diss}}$:
$$-\Delta U + W_{\text{diss}} = \Delta K \implies \Delta (K + U) = W_{\text{diss}}$$
$$E(t) - W_{\text{diss}}(t) \equiv E(0)$$

#### Rate of Viscous Damping Dissipation
For a spring link connecting body $a$ and body $b$ with damping coefficient $\gamma$, relative normal velocity $v_{\text{rel}} = (\mathbf{v}_b - \mathbf{v}_a) \cdot \hat{\mathbf{n}}$:
$$P_{\text{damp}} = \mathbf{F}_{\text{damp}, a} \cdot \mathbf{v}_a + \mathbf{F}_{\text{damp}, b} \cdot \mathbf{v}_b = -\gamma v_{\text{rel}}^2 \le 0$$
$$\Delta W_{\text{damp}} = P_{\text{damp}} \Delta t = -\gamma v_{\text{rel}}^2 \Delta t \le 0$$

#### Inelastic Collision Kinetic Loss
For two colliding bodies with restitution $e \in [0, 1]$, normal relative velocity $v_{\text{rel}} < 0$, and effective inverse mass $\sum = 1/m_a + 1/m_b$:
$$J = -\frac{1 + e}{\sum} v_{\text{rel}}$$
$$\Delta K_{\text{coll}} = -\frac{1}{2} \frac{1 - e^2}{\sum} v_{\text{rel}}^2 \le 0$$
When $e = 1$ (elastic), $\Delta K_{\text{coll}} = 0$. When $e < 1$, mechanical energy converts to internal heat.

### Trajectory Spectral Estimation for Parameter Sweeps
For harmonic and weakly damped systems governed by $m \ddot{x} + \gamma \dot{x} + k x = 0$:
- Natural frequency: $\omega_0 = \sqrt{k/m}$
- Damped frequency: $\omega_d = \omega_0 \sqrt{1 - \zeta^2}$ where $\zeta = \frac{\gamma}{2 \sqrt{k m}}$
- Oscillation period: $T = 2\pi / \omega_d \propto 1/\sqrt{k}$

Peak and zero-crossing detection with sub-timestep linear interpolation determines $T$ and natural frequency $f = 1/T$ from discrete simulation trajectories.

---

## 2. Architecture & Concurrency Model

```
+--------------------------------------------------------------+
|                    Browser Main Thread                       |
|  - RealityCore (Simulation step & validation)                |
|  - RealityGhost (GhostTrail ring buffer & WorkEnergyTracker) |
|  - RealitySweeps (Sweep dispatcher & Trajectory Analyzer)    |
|  - HTML5 Canvas (600x900 viewport + 120x900 Work-Energy plot)|
+------------------------------+-------------------------------+
                               |
                   postMessage | (cancellable jobId, scene, config)
                               v
+--------------------------------------------------------------+
|               Dedicated Web Worker / Thread                 |
|                   (reality/sweep-worker.js)                  |
|  - Runs N simulation trials asynchronously                    |
|  - Integrates trajectories & computes work dissipation       |
|  - Extracts period T, frequency, amplitude & ghost samples   |
|  - Emits real-time progress events                           |
|  - Handles immediate termination on 'cancel'                 |
+--------------------------------------------------------------+
```

---

## 3. Security, CSP & Accessibility Invariants

1. **Strict CSP & Zero Inline Styles**:
   - `style-src 'self'` forbids inline `style="..."` attributes on elements. All UI state changes (e.g. progress bar visibility and progress percentage) use CSS classes (`.hidden`) and native HTML5 `<progress>` elements (`progress.value = percent`), preventing CSP violations in secure Chromium environments.
2. **Prototype Pollution Immunity**:
   - `safeClone` eliminates `__proto__`, `constructor`, and `prototype` keys during scene serialization and parameter injection.
3. **Bounded Memory & Performance**:
   - Ghost trail ring buffer enforces a hard ceiling of 60 snapshots with automatic FIFO eviction.
   - Parameter sweeps are bounded to $N \le 50$ samples and duration $t \le 10$s with a 15-second execution timeout guard.
   - Guaranteed UI interaction freeze $\le 150\text{ms}$ through off-thread worker execution.
