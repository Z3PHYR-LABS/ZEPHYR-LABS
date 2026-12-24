# KB-0015: Rigid-Body Contact Resolution, Sequential Impulses, and Joint Solvers

## Metadata
- **ID:** `KB-0015`
- **Product:** `reality`
- **Task ID:** `reality-4`
- **Title:** Rigid-Body Contact Resolution, Projected Gauss-Seidel Sequential Impulses, and Bilateral Joint Constraints
- **Created:** 2026-12-24
- **Author:** `antigravity-gemini-4` (Principal Fast Cloud Builder)
- **Status:** Verified Active Knowledge

## Primary Sources
1. **Catto, E. (2005)**. *Iterative Dynamics with Temporal Coherence*. Game Developers Conference (GDC 2005). [http://box2d.org/files/GDC2005/IterativeDynamics.pdf](http://box2d.org/files/GDC2005/IterativeDynamics.pdf).
2. **Catto, E. (2006)**. *Fast and Simple Physics using Sequential Impulses*. Game Developers Conference (GDC 2006). [http://box2d.org/files/GDC2006/SequentialImpulses.pdf](http://box2d.org/files/GDC2006/SequentialImpulses.pdf).
3. **Baraff, D. (1989)**. *Analytical Methods for Dynamic Simulation of Non-penetrating Rigid Bodies*. Computer Graphics (SIGGRAPH '89 Proceedings), 23(3): 223–232. [https://doi.org/10.1145/74333.74356](https://doi.org/10.1145/74333.74356).
4. **Baraff, D. (1994)**. *Fast Contact Force Computation for Nonpenetrating Rigid Bodies*. Proceedings of the 21st Annual Conference on Computer Graphics and Interactive Techniques (SIGGRAPH '94), 23–34. [https://doi.org/10.1145/192161.192168](https://doi.org/10.1145/192161.192168).
5. **Dimforge (2020–2024)**. *Rapier: 2D and 3D Physics Engines in Rust*. [https://rapier.rs/docs/user_guides/rust/rigid_body_simulation](https://rapier.rs/docs/user_guides/rust/rigid_body_simulation).

---

## 1. Mathematical Formulation

### 1.1 Unilateral Contact Constraints
For two rigid bodies $A$ and $B$ in contact at point $\mathbf{p} \in \mathbb{R}^3$ with contact normal $\mathbf{n}$ pointing from $A$ to $B$, let:
$$\mathbf{r}_A = \mathbf{p} - \mathbf{x}_A, \quad \mathbf{r}_B = \mathbf{p} - \mathbf{x}_B$$
The relative contact point velocity is:
$$\mathbf{v}_{\text{rel}} = (\mathbf{v}_B + \boldsymbol{\omega}_B \times \mathbf{r}_B) - (\mathbf{v}_A + \boldsymbol{\omega}_A \times \mathbf{r}_A)$$
The normal velocity scalar is $v_n = \mathbf{v}_{\text{rel}} \cdot \mathbf{n}$.

The non-penetration constraint requires $v_n \ge -e v_n^-$ after impact, where $e \in [0, 1]$ is the coefficient of restitution.
In velocity-level constraint space:
$$C(\mathbf{v}) = \mathbf{J} \mathbf{v} \ge 0$$
where $\mathbf{J}$ is the Jacobian row vector:
$$\mathbf{J} = \begin{bmatrix} -\mathbf{n}^T & -(\mathbf{r}_A \times \mathbf{n})^T & \mathbf{n}^T & (\mathbf{r}_B \times \mathbf{n})^T \end{bmatrix}$$
The effective inverse mass (generalized inertia) along the constraint normal is:
$$K_n = m_A^{-1} + m_B^{-1} + (\mathbf{I}_A^{-1}(\mathbf{r}_A \times \mathbf{n}) \times \mathbf{r}_A + \mathbf{I}_B^{-1}(\mathbf{r}_B \times \mathbf{n}) \times \mathbf{r}_B) \cdot \mathbf{n}$$
The normal impulse scalar $\lambda_n$ is computed via Projected Gauss-Seidel (PGS):
$$\Delta \lambda_n = -\frac{v_n - v_{\text{bias}}}{K_n}$$
$$\lambda_n^{\text{new}} = \max(0, \lambda_n^{\text{accum}} + \Delta \lambda_n)$$
$$\Delta \lambda_n^{\text{applied}} = \lambda_n^{\text{new}} - \lambda_n^{\text{accum}}$$
where $v_{\text{bias}}$ incorporates restitution for high-speed impacts ($|v_n| > v_{\text{threshold}}$) and Baumgarte / Split-Impulse penetration recovery.

### 1.2 Coulomb Friction Cone
For orthonormal tangent basis vectors $\mathbf{t}_1, \mathbf{t}_2$ orthogonal to $\mathbf{n}$, the friction impulse $\boldsymbol{\lambda}_t = (\lambda_{t1}, \lambda_{t2})$ satisfies the maximum dissipation principle subject to Coulomb's law:
$$\|\boldsymbol{\lambda}_t\| \le \mu \lambda_n$$
PGS clamps each tangent impulse component iteratively to $[-\mu \lambda_n, \mu \lambda_n]$ (or projects radially onto the friction disc).

### 1.3 Bilateral Equality Constraints (Joints)
1. **Spherical (Ball-and-Socket) Joint**:
   Constrains two anchor points $\mathbf{p}_A = \mathbf{x}_A + \mathbf{R}_A \mathbf{r}_{A,\text{local}}$ and $\mathbf{p}_B = \mathbf{x}_B + \mathbf{R}_B \mathbf{r}_{B,\text{local}}$ to remain coincident:
   $$\mathbf{C}(\mathbf{x}) = \mathbf{p}_B - \mathbf{p}_A = \mathbf{0}$$
   Three bilateral constraints: $\lambda_{x,y,z} \in (-\infty, +\infty)$.
2. **Distance Joint (Rigid Link / Distance Constraint)**:
   Constrains distance $\|\mathbf{p}_B - \mathbf{p}_A\| = L_0$.
   $$\mathbf{J} = \begin{bmatrix} -\mathbf{u}^T & -(\mathbf{r}_A \times \mathbf{u})^T & \mathbf{u}^T & (\mathbf{r}_B \times \mathbf{u})^T \end{bmatrix}, \quad \mathbf{u} = \frac{\mathbf{p}_B - \mathbf{p}_A}{\|\mathbf{p}_B - \mathbf{p}_A\|}$$
3. **Revolute (Hinge) Joint**:
   Enforces anchor coincidence plus alignment of rotation to a shared hinge axis $\mathbf{a}_{\text{hinge}}$, eliminating two rotational degrees of freedom.

---

## 2. Comparison of Approaches

| Criteria | Projected Gauss-Seidel (Sequential Impulses) | WASM Rapier Port | Penalty / Spring-Damper |
|---|---|---|---|
| **Zero Runtime Dependencies** | **Yes** (pure JS, 0 dependencies) | No (requires ~1.5 MB WASM blob) | **Yes** |
| **Offline CSP Safety** | **Yes** (no `wasm-eval` needed) | Requires `wasm-eval` or `unsafe-eval` CSP | **Yes** |
| **Resting Stacking Stability** | **High** (warm-starting + PGS iterations) | High | Poor (drifts, sags, oscillations) |
| **Symplectic Lie-Group Parity**| **Exact** (directly updates Lie algebra $\mathbf{L}$) | Divergent (uses own integrators) | Moderate |
| **Memory & Performance** | Extremely lightweight, $O(N)$ per iter | Fast SIMD, but large footprint | Fast, but requires tiny $dt$ |

---

## 3. Implementation Invariants for Zephyr Reality
1. **Energy Conservation**: In elastic collisions ($e = 1, \mu = 0$), total mechanical energy (kinetic + rotational) is preserved within solver tolerance.
2. **Momentum Conservation**: In isolated multi-body impacts, total linear momentum $\sum m_i \mathbf{v}_i$ and total angular momentum $\sum (\mathbf{x}_i \times m_i \mathbf{v}_i + \mathbf{L}_i)$ are conserved to machine precision ($< 10^{-12}$).
3. **Restitution Threshold**: For $|v_n| < 0.25\text{ m/s}$, restitution $e$ is zeroed out to eliminate infinite chattering in resting contacts.
4. **Warm Starting**: Accumulated normal and friction impulses from step $k$ are passed to step $k+1$ as initial guesses, accelerating PGS convergence for stacks.
5. **Finite-State Protection**: All velocities, positions, and impulses are guarded against non-finite values (`NaN`, `Infinity`). Excessive velocities are clamped to safe Courant limits.
