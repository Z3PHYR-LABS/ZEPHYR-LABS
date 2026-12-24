# KB-0011: Reality 3D Rigid-Body Rotational Dynamics, Symplectic Lie-Group Integrators, and Quaternion Invariants

## Abstract
Rigid body rotation in three dimensions is governed by non-linear dynamics with angular momentum $\mathbf{L} = I(t)\boldsymbol{\omega}$ and Euler's equations of motion. This knowledge card documents the mathematical formulation, Lie-group symplectic integration algorithms, quaternion algebra, inertia tensor properties, and physical invariant audit procedures implemented in Reality.

## 1. Kinematics on $\text{SO}(3)$ and $\text{Spin}(3)$
Rotational orientation is parameterized by a unit quaternion $q = [x, y, z, w] \in S^3$ satisfying $\|q\|^2 = x^2 + y^2 + z^2 + w^2 = 1$. The rotation matrix $R(q) \in \text{SO}(3)$ mapping body coordinates to world coordinates is:
$$R(q) = \begin{pmatrix} 1 - 2(y^2 + z^2) & 2(xy - wz) & 2(xz + wy) \\ 2(xy + wz) & 1 - 2(x^2 + z^2) & 2(yz - wx) \\ 2(xz - wy) & 2(yz + wx) & 1 - 2(x^2 + y^2) \end{pmatrix}$$

The kinematic differential equation for angular velocity $\boldsymbol{\omega}$ in world coordinates is:
$$\dot{q} = \frac{1}{2} \boldsymbol{\omega} \otimes q$$
where $\boldsymbol{\omega} = [\omega_x, \omega_y, \omega_z, 0]$.

### Exact Exponential Map
For a constant angular velocity over step $\Delta t$, the exact solution is given by the exponential map on the Lie algebra $\mathfrak{so}(3)$:
$$\Delta q = \exp\left(\frac{1}{2} \boldsymbol{\omega} \Delta t\right) = \left[ \frac{\sin(\theta/2)}{\theta} \boldsymbol{\omega} \Delta t, \cos(\theta/2) \right]$$
where $\theta = \|\boldsymbol{\omega}\| \Delta t$. For $\theta < 10^{-6}$, the small-angle sinc expansion $\frac{\sin(\theta/2)}{\theta} \approx \frac{1}{2} - \frac{\theta^2}{48}$ avoids catastrophic numerical cancellation.

## 2. 3D Inertia Tensors
For a rigid body with continuous density $\rho(\mathbf{r})$ or discrete elements:
$$I = \begin{pmatrix} I_{xx} & I_{xy} & I_{xz} \\ I_{xy} & I_{yy} & I_{yz} \\ I_{xz} & I_{yz} & I_{zz} \end{pmatrix}, \quad I_{xx} = \int (y^2 + z^2) dm, \quad I_{xy} = -\int xy \, dm$$

### Canonical Moments of Inertia:
- **Solid Box** $(dx, dy, dz, m)$: $I_{xx} = \frac{1}{12} m (dy^2 + dz^2)$, $I_{yy} = \frac{1}{12} m (dx^2 + dz^2)$, $I_{zz} = \frac{1}{12} m (dx^2 + dy^2)$
- **Solid Sphere** $(r, m)$: $I_{xx} = I_{yy} = I_{zz} = \frac{2}{5} m r^2$
- **Hollow Sphere** $(r, m)$: $I_{xx} = I_{yy} = I_{zz} = \frac{2}{3} m r^2$
- **Solid Cylinder** along Y axis $(r, h, m)$: $I_{xx} = I_{zz} = \frac{1}{12} m (3r^2 + h^2)$, $I_{yy} = \frac{1}{2} m r^2$

### Frame Transformation:
In body frame, $I_{\text{body}}$ is constant. In world frame:
$$I_{\text{world}} = R(q) I_{\text{body}} R(q)^T, \quad I^{-1}_{\text{world}} = R(q) I^{-1}_{\text{body}} R(q)^T$$

## 3. Physical Invariants in Torque-Free Motion
In the absence of external torque ($\boldsymbol{\tau} = \mathbf{0}$):
1. **Total Angular Momentum Vector**:
   $$\frac{d\mathbf{L}_{\text{world}}}{dt} = \mathbf{0} \implies \mathbf{L}(t) = \text{const}$$
2. **Rotational Kinetic Energy**:
   $$T_{\text{rot}} = \frac{1}{2} \boldsymbol{\omega} \cdot \mathbf{L} = \frac{1}{2} \mathbf{L}^T I_{\text{world}}^{-1} \mathbf{L} = \text{const}$$
3. **Unit Quaternion Norm**:
   $$\|q(t)\| = 1 \quad \forall t$$
4. **Intermediate Axis Instability (Dzhanibekov Effect)**:
   For an asymmetric body with principal moments $I_1 > I_2 > I_3$:
   - Perturbed rotation about $I_1$ or $I_3$ is Lyapunov stable.
   - Perturbed rotation about $I_2$ is unstable, resulting in periodic $180^\circ$ orientation flips along the angular momentum invariant sphere.

## 4. Symplectic Lie-Group Integrators
- **Order 2 (Lie-Group Verlet)**:
  1. $\mathbf{L}_{1/2} = \mathbf{L}_n + \frac{\Delta t}{2} \boldsymbol{\tau}(q_n)$
  2. $\boldsymbol{\omega}_{1/2} = I^{-1}(q_n) \mathbf{L}_{1/2}$
  3. $q_{n+1} = \exp(\frac{\Delta t}{2} \boldsymbol{\omega}_{1/2}) \otimes \exp(\frac{\Delta t}{2} \boldsymbol{\omega}_{1/2}) \otimes q_n$
  4. $\mathbf{L}_{n+1} = \mathbf{L}_{1/2} + \frac{\Delta t}{2} \boldsymbol{\tau}(q_{n+1})$
  5. $\boldsymbol{\omega}_{n+1} = I^{-1}(q_{n+1}) \mathbf{L}_{n+1}$
- **Order 4 (Yoshida Symplectic Composition)**:
  Composes 3 symmetric second-order steps with Yoshida weights $w_1 = \frac{1}{2 - 2^{1/3}}$ and $w_0 = 1 - 2w_1$.
