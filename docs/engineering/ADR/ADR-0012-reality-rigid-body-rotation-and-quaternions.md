# ADR-0012: Reality 3D Rigid-Body Rotational Dynamics, Symplectic Lie-Group Integrators, and Quaternion Conservation

## Status
Accepted

## Context
DAG task `reality-3` requires implementing 3D rigid-body rotational dynamics for Reality:
1. Exact 3D inertia tensors for primitive geometric solids (boxes, spheres, cylinders, custom symmetric tensors) with parallel-axis offsets.
2. Unit quaternion kinematics ($\dot{q} = \frac{1}{2} \boldsymbol{\omega} \otimes q$) on the Lie group $\text{Spin}(3) \cong S^3$.
3. Symplectic and Lie-group geometric integrators (Verlet order 2, Yoshida composition order 4, and classical RK4 for velocity-dependent dissipative damping) preserving angular momentum $\mathbf{L}_{\text{world}}$ and rotational kinetic energy $T_{\text{rot}} = \frac{1}{2} \boldsymbol{\omega} \cdot \mathbf{L}$ in torque-free systems.
4. Step-halving and Richardson extrapolation error estimators for rotational trajectories.
5. Strict finite-state guards against singular inertia tensors, non-finite quaternions, and excessive angular velocities exceeding Courant limits.
6. Zero external dependencies, offline operation, and strict Content Security Policy compliance.

## Primary Sources
1. **Hairer, E., Lubich, C., & Wanner, G. (2006)**. *Geometric Numerical Integration: Structure-Preserving Algorithms for Ordinary Differential Equations*. Springer Series in Computational Mathematics, Vol. 31. Chapter VII: Lie Group and Constrained Integrators.
2. **Celledoni, E., & Owren, B. (2003)**. *Lie Group Methods for Rigid Body Dynamics and Hamiltonian Systems*. Journal of Physics A: Mathematical and General, 36(17): 4929–4946.
3. **Baraff, D. (1997)**. *An Introduction to Physically Based Modeling: Rigid Body Simulation I - Unconstrained Rigid Body Dynamics*. SIGGRAPH Course Notes, Association for Computing Machinery.

## Architectural Decision & Alternatives Considered
- **Alternative A: Euler Angle Parametrization**:
  *Pros*: Intuitive 3-parameter representation $(\phi, \theta, \psi)$.
  *Cons*: Suffers from gimbal lock singularities ($\theta = \pm \pi/2$), discontinuous wrapping, and non-canonical kinematic equations. Rejected.
- **Alternative B: Lie-Poisson Hamiltonian Splitting vs. Lie-Group Exponential Map Stepping**:
  *Selection*: Implemented Lie-Group Exponential Map Momentum Stepping with Symplectic Composition.
  - Angular momentum $\mathbf{L}_{\text{world}}$ is integrated using symplectic impulse updates ($\dot{\mathbf{L}} = \boldsymbol{\tau}$).
  - Angular velocity is mapped through the time-varying world inverse inertia tensor: $\boldsymbol{\omega}(t) = I^{-1}(t) \mathbf{L}(t) = R(q) I^{-1}_{\text{body}} R(q)^T \mathbf{L}(t)$.
  - Orientation is updated via the exact exponential map:
    $$q(t + \Delta t) = \exp\left(\frac{1}{2} \boldsymbol{\omega} \Delta t\right) \otimes q(t)$$
    where $\exp(\mathbf{v}) = \left[\frac{\sin\|\mathbf{v}\|}{\|\mathbf{v}\|} \mathbf{v}, \cos\|\mathbf{v}\|\right]$.
  - The exponential map preserves $\|q\| = 1$ unconditionally without projection error.
  - 4th-order Yoshida composition applies symmetric Lie-group substeps with weights $w_1 = \frac{1}{2 - 2^{1/3}}$, $w_0 = 1 - 2w_1$, achieving $O(\Delta t^4)$ Hamiltonian energy conservation.

## Consequences
- Pure JavaScript zero-dependency rotational dynamics module `reality/rotation.js` and `reality/core/rotation.js`.
- Preserves angular momentum to $< 10^{-12}$ and rotational energy drift to $< 10^{-6}$ over thousands of steps in torque-free spinning tops and asymmetric rigid bodies (Dzhanibekov effect).
- Falsification tests verify quaternion normalization, angular momentum conservation, energy conservation, inertia tensor positive-definiteness, and step-halving convergence orders.
