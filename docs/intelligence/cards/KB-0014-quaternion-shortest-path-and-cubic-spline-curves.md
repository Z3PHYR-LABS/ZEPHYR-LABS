# KB-0014: Quaternion Shortest-Path SLERP, Spherical Cubic Spline (Squad), and Cubic Endpoint Boundary Conditions

## 1. Problem Statement & Mathematical Context
In keyframed 3D animation and camera motion, smooth interpolation across orientations and spatial trajectories is fundamental. Euler angles ($\alpha, \beta, \gamma$) suffer from severe mathematical pathologies:
1. **Gimbal Lock**: Loss of one rotational degree of freedom when pitch reaches $\pm 90^\circ$, causing infinite angular velocities and non-invertible Jacobian matrices.
2. **Coordinate Singularity & Path Dependence**: Independent interpolation across Euler axes produces non-geodesic, wobble-prone trajectories and artificial $2\pi$ wrap-around spinning.
3. **Discontinuous Derivatives**: Linear interpolation yields angular velocity discontinuities ($C^0$) at keyframe boundaries, creating jarring visual snaps.

Unit quaternions $\mathbf{q} \in \mathbb{S}^3 \subset \mathbb{R}^4$ with $\|\mathbf{q}\| = 1$ form a double cover of the special orthogonal group $\mathrm{SO}(3)$ ($\mathbf{q}$ and $-\mathbf{q}$ represent the exact same 3D spatial rotation). However, naïve interpolation between $\mathbf{q}_0$ and $\mathbf{q}_1$ without antipodal alignment can traverse the "long way" ($> 180^\circ$) around the 4D hypersphere. Furthermore, spherical cubic splines (Squad) and Euclidean cubic splines (Hermite / Catmull-Rom) require well-defined endpoint boundary conditions ($C^1$ continuity, clamped zero-derivative endpoints, or natural finite differences).

## 2. Primary Sources & Algorithms

### Primary Source 1: Ken Shoemake (1985), "Animating Rotation with Quaternion Curves" (ACM SIGGRAPH)
- **Spherical Linear Interpolation (SLERP)**:
  $$\mathrm{Slerp}(\mathbf{q}_0, \mathbf{q}_1, t) = \frac{\sin((1-t)\theta)}{\sin \theta} \mathbf{q}_0 + \frac{\sin(t\theta)}{\sin \theta} \mathbf{q}_1$$
  where $\cos \theta = \mathbf{q}_0 \cdot \mathbf{q}_1$.
- **Shortest Path Antipodal Alignment**:
  Because $\mathbf{q}$ and $-\mathbf{q}$ represent identical physical orientations, if $\cos \theta = \mathbf{q}_0 \cdot \mathbf{q}_1 < 0$, we substitute $\mathbf{q}_1 \leftarrow -\mathbf{q}_1$ and $\cos \theta \leftarrow -\cos \theta$. This guarantees the interpolation traverses the acute angle $\theta \in [0, \pi]$ ($0^\circ \le \theta \le 180^\circ$), following the geodesic shortest path on $\mathbb{S}^3$.
- **Numerical Stability (NLERP Fallback)**:
  When $1 - |\cos \theta| < 10^{-6}$ ($\theta \to 0$), direct evaluation of $\sin((1-t)\theta) / \sin \theta$ yields numerical $0/0$ cancellation and $\mathrm{NaN}$. Here, normalized linear interpolation (NLERP) must be substituted:
  $$\mathrm{Nlerp}(\mathbf{q}_0, \mathbf{q}_1, t) = \frac{(1-t)\mathbf{q}_0 + t \mathbf{q}_1}{\|(1-t)\mathbf{q}_0 + t \mathbf{q}_1\|}$$

### Primary Source 2: Ken Shoemake (1987), "Quaternion Calculus and Fast Animation" (SIGGRAPH Course Notes)
- **Spherical and Quadrangle (Squad) Cubic Spline on $\mathbb{S}^3$**:
  Extends de Casteljau cubic Bézier construction to spherical Riemannian manifolds:
  $$\mathrm{Squad}(\mathbf{q}_i, \mathbf{a}_i, \mathbf{b}_{i+1}, \mathbf{q}_{i+1}, t) = \mathrm{Slerp}\Big(\mathrm{Slerp}(\mathbf{q}_i, \mathbf{q}_{i+1}, t),\, \mathrm{Slerp}(\mathbf{a}_i, \mathbf{b}_{i+1}, t),\, 2t(1-t)\Big)$$
  where $\mathbf{a}_i$ and $\mathbf{b}_i$ are inner quadrangle control points chosen to ensure $C^1$ continuity of angular velocity across keyframe boundaries:
  $$\mathbf{a}_i = \mathbf{q}_i \exp\left( -\frac{\ln(\mathbf{q}_i^{-1} \mathbf{q}_{i-1}) + \ln(\mathbf{q}_i^{-1} \mathbf{q}_{i+1})}{4} \right), \quad \mathbf{b}_i = \mathbf{q}_i \exp\left( \frac{\ln(\mathbf{q}_i^{-1} \mathbf{q}_{i-1}) + \ln(\mathbf{q}_i^{-1} \mathbf{q}_{i+1})}{4} \right) = \mathbf{a}_i^{-1} \mathbf{q}_i^2$$
- **Quaternion Logarithm and Exponential Maps**:
  For unit quaternion $\mathbf{q} = [\mathbf{v}, w] = [\sin \theta \, \mathbf{u}, \cos \theta]$:
  $$\ln(\mathbf{q}) = \begin{cases} [0, 0, 0] & \|\mathbf{v}\| < 10^{-7} \\ \frac{\theta}{\sin \theta} \mathbf{v} & \text{otherwise} \end{cases}$$
  For 3D tangent vector $\boldsymbol{\omega} \in \mathfrak{so}(3)$ with $\theta = \|\boldsymbol{\omega}\|$:
  $$\exp(\boldsymbol{\omega}) = \begin{cases} [0, 0, 0, 1] & \theta < 10^{-7} \\ \left[ \frac{\sin \theta}{\theta} \boldsymbol{\omega},\, \cos \theta \right] & \text{otherwise} \end{cases}$$

### Primary Source 3: Catmull & Rom (1974), "A class of local interpolating splines", and Yuksel et al. (2011), "On the Parameterization of Catmull-Rom Curves"
- **Cubic Hermite Spline for Euclidean Channels (Position $\mathbf{p} \in \mathbb{R}^3$, Scale $\mathbf{s} \in \mathbb{R}^3$)**:
  $$\mathbf{p}(t) = h_{00}(t)\mathbf{p}_0 + h_{10}(t)\mathbf{m}_0 + h_{01}(t)\mathbf{p}_1 + h_{11}(t)\mathbf{m}_1$$
  with cubic basis functions:
  $$h_{00}(t) = 2t^3 - 3t^2 + 1, \quad h_{10}(t) = t^3 - 2t^2 + t, \quad h_{01}(t) = -2t^3 + 3t^2, \quad h_{11}(t) = t^3 - t^2$$
- **Cubic Endpoint Boundary Conditions**:
  1. `clamped`: Boundary tangents $\mathbf{m}_0 = \mathbf{0}, \mathbf{m}_n = \mathbf{0}$. Guarantees smooth ease-in from rest and ease-out to stop without velocity discontinuity.
  2. `natural` / `finite-difference`: $\mathbf{m}_0 = \mathbf{p}_1 - \mathbf{p}_0, \mathbf{m}_n = \mathbf{p}_n - \mathbf{p}_{n-1}$. Preserves continuous linear velocity when motion starts with momentum.
  3. `periodic` / `loop`: Wraps around $\mathbf{p}_{-1} = \mathbf{p}_{n-1}, \mathbf{p}_{n+1} = \mathbf{p}_1$ for seamless looping animations.
- **Centripetal Catmull-Rom ($\alpha = 0.5$)**:
  Eliminates self-intersections and cusps when points are spaced irregularly.

## 3. Comparison of Alternatives

| Dimension | Option A: Euler Angles ($C^0$ / smoothstep) | Option B: Quaternion SLERP (Linear $\mathbb{S}^3$) | Option C: Quaternion Squad + Cubic Hermite (Recommended) |
|---|---|---|---|
| **Gimbal Lock Immunity** | ❌ Fails at pitch $\pm 90^\circ$ | ✅ Full $\mathrm{SO}(3)$ immunity | ✅ Full $\mathrm{SO}(3)$ immunity |
| **Shortest Path** | ❌ Can spin $350^\circ$ instead of $10^\circ$ | ✅ Geodesic $\le 180^\circ$ with sign flip | ✅ Geodesic $\le 180^\circ$ with sign flip |
| **Angular Velocity** | ❌ Non-uniform, jumps at keys | ⚠️ Constant per segment ($C^0$) | ✅ Continuous $C^1$ across keyframes |
| **Endpoint Derivatives** | ⚠️ Flat smoothstep only | ⚠️ Linear only | ✅ Configurable `clamped`, `natural`, `loop` |
| **Position Trajectories** | ⚠️ Linear piecewise segments | ⚠️ Linear piecewise segments | ✅ Centripetal $C^1$ cubic Hermite |
| **Computational Cost** | $O(1)$ scalar math | $O(1)$ trigonometric/hypot | $O(1)$ closed-form Slerp/Squad |

## 4. Acceptance Criteria & Falsification Checklist
1. **Antipodal Inversion Test**: When $\mathbf{q}_0 = [0, 0, 0, 1]$ and $\mathbf{q}_1 = [0, \sin(0.75\pi), 0, \cos(0.75\pi)]$ (i.e. $270^\circ$ around Y, where $\mathbf{q}_0 \cdot \mathbf{q}_1 < 0$), shortest-path SLERP must interpolate through the acute $90^\circ$ arc (traversing $\theta \in [0, \pi/2]$ with angular displacement $90^\circ$) rather than the long $270^\circ$ path.
2. **Gimbal Lock Singularity Test**: Interpolating between pitch $85^\circ$ and pitch $95^\circ$ via Euler angles produces a coordinate jump and erratic yaw/roll wobble; quaternion SLERP must maintain strictly planar, monotonic pitch rotation without yaw/roll deviations.
3. **Small Angle NLERP Test**: When $\mathbf{q}_0$ and $\mathbf{q}_1$ are identical or within $10^{-8}$ radians, SLERP must return finite, non-NaN unit quaternions matching input without division by zero.
4. **Cubic Endpoint Boundary Clamping**: At $t = 0$ and $t = 1$, the first derivative $d\mathbf{p}/dt$ of clamped Hermite spline must be zero within $10^{-9}$.
5. **Squad $C^1$ Continuity Test**: The incoming and outgoing angular velocity vectors at interior keyframes must be equal ($\boldsymbol{\omega}^-(t_i) = \boldsymbol{\omega}^+(t_i)$), verifying no velocity shock or cornering artifacts.
6. **Backward Compatibility**: Legacy `timeline.sample(o, t)` with modes `linear`, `smooth`, `hold`, `ease-in`, `ease-out` must return exact golden values.
