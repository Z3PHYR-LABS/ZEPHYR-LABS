---
id: "KB-0027"
product: "reality"
taskId: "reality-7"
title: "Physical Verification Laboratory: Analytical Benchmarks, Constrained Dynamics & Contact Tolerances"
path: "docs/intelligence/cards/KB-0027-reality-analytical-constrained-contact-verification.md"
sources:
  - "https://doi.org/10.1007/3-540-30666-8"
  - "https://doi.org/10.1145/192161.192168"
  - "https://box2d.org/files/ErinCatto_SequentialImpulses_GDC2006.pdf"
  - "https://dlmf.nist.gov/19.8"
verifiedAt: "2026-12-24"
---

# Physical Verification Laboratory: Analytical Benchmarks, Constrained Dynamics & Contact Tolerances

## Overview
Milestone `reality-7` establishes a self-contained, offline physical verification laboratory for Zephyr Reality, providing mathematical and algorithmic guarantees across three core mechanical disciplines:
1. **Analytical Closed-Form Trajectories**: Validating numerical integrators against exact mathematical solutions (Verlet, Yoshida4, RK4).
2. **Constrained Multi-Body Systems**: Verifying bilateral holonomic and non-holonomic constraints with Baumgarte stabilization and non-linear Gauss-Seidel position projection.
3. **Contact & Non-Smooth Impact Mechanics**: Enforcing Newton's restitution law, Coulomb friction stick-slip boundaries, and vertical stacking reaction force equilibria.

## Benchmark Verification Matrix

| Benchmark ID | Category | Integrator / Solver | Analytical Truth / Invariant | Tolerance |
|---|---|---|---|---|
| `harmonic-oscillator` | Analytical | Velocity Verlet | $x(t) = x_0 \cos(\omega_0 t)$, $E = \text{const}$ | $\text{atol} \le 5\times 10^{-4}\text{ m}$, $\Delta E/E_0 \le 10^{-4}$ |
| `damped-oscillator` | Analytical | Runge-Kutta 4 | $x(t) = e^{-\gamma t}(C_1 \cos \omega_d t + \dots)$, $E(t) + W_{\text{diss}}(t) \equiv E_0$ | $\text{atol} \le 8\times 10^{-4}\text{ m}$, $\text{balance} \le 10^{-4}$ |
| `ballistic-drag` | Analytical | Runge-Kutta 4 | $v(t) = v_{\text{term}} \tanh(g t / v_{\text{term}})$ | $\text{atol} \le 10^{-3}\text{ m/s}$, $v_{\text{term}} \le 5\times 10^{-4}$ |
| `kepler-orbit` | Invariant | Yoshida 4th-order | Specific energy $\epsilon$, specific momentum $h$, Laplace-Runge-Lenz vector | $\Delta E/E_0 \le 5\times 10^{-5}$, $\Delta h/h_0 \le 10^{-6}$ |
| `rigid-top-precession` | Invariant | Symplectic Lie-group | Precession frequency $\Omega_p = \frac{I_3 - I_1}{I_1}\omega_3$, $T_{\text{rot}} = \text{const}$, $\|L\| = \text{const}$ | $\Delta T/T_0 \le 5\times 10^{-5}$, $\Delta L/L_0 \le 10^{-6}$ |
| `simple-pendulum-large-amplitude` | Semi-Analytical | Velocity Verlet | Exact Jacobi elliptic period $T = 4\sqrt{\frac{L}{g}}K(\sin^2(\theta_0/2))$ | $\text{rtol} \le 1.5\times 10^{-3}$ ($0.15\%$) |
| `double-pendulum-baumgarte` | Constraint | Baumgarte + NGS | Bilateral distance constraint $\|\mathbf{p}_2 - \mathbf{p}_1\| = L_2$ | $\text{maxDrift} \le 10^{-4}\text{ m}$, $\text{rmsDrift} \le 2\times 10^{-5}\text{ m}$ |
| `revolute-joint-hinge` | Constraint | Projector | Transverse angular velocity locking $\omega_\perp \equiv 0$ | $\text{maxTransverseDrift} \le 10^{-4}\text{ rad/s}$ |
| `oblique-elastic-impact` | Contact | PGS / Newton Impact | $v_{\text{rel}}^+ = -e v_{\text{rel}}^-$, linear momentum $\mathbf{P} = \text{const}$ | $u_n \text{ error} \le 10^{-4}$, $\Delta P \le 10^{-6}$ |
| `coulomb-incline-plane` | Friction | Coulomb Cone | Critical slip angle $\theta_c = \arctan(\mu_s)$, downhill acceleration $a = g(\sin\theta - \mu_k\cos\theta)$ | $\text{drift}_{\text{sub}} \le 10^{-5}\text{ m}$, $\text{accTol} \le 10^{-3}\text{ m/s}^2$ |
| `stacking-equilibrium` | Equilibrium | PGS Rigid Scene | Normal reaction force $\sum F_N = M_{\text{total}} g$, non-penetration depth | $F_N \text{ error} \le 10^{-3}$, $d_{\text{pen}} \le 5\times 10^{-4}\text{ m}$ |

## Mathematical Implementation: Complete Elliptic Integral via AGM
The Arithmetic-Geometric Mean (AGM) algorithm computes $K(m) = \int_0^{\pi/2} \frac{d\theta}{\sqrt{1 - m \sin^2\theta}}$ quadratically:
$$a_0 = 1, \quad b_0 = \sqrt{1 - m}$$
$$a_{n+1} = \frac{a_n + b_n}{2}, \quad b_{n+1} = \sqrt{a_n b_n}$$
$$K(m) = \frac{\pi}{2 \lim_{n\to\infty} a_n}$$
In double-precision IEEE 754 floating point arithmetic, convergence is attained in $\le 5$ iterations with residual difference $|a_n - b_n| < 10^{-15}$.

## Zero-Cost & Offline Architecture
The verification laboratory runs completely offline with zero external network access, zero CDNs, and zero third-party dependencies. Embedded fallbacks ensure instantaneous benchmark execution directly within browser client environments.
