'use strict';

/**
 * RealityIntegrators - Advanced Numerical Integration & Verification Suite
 *
 * Provides symplectic and general high-order integrators for Reality physical simulations:
 * - Velocity Verlet (Order 2 Symplectic, phase-space and Hamiltonian energy-preserving)
 * - Yoshida (Order 4 Symplectic composition, O(dt^4) Hamiltonian accuracy)
 * - Classical RK4 (Order 4 Runge-Kutta for non-conservative / velocity-dependent systems)
 * - Semi-Implicit Euler (Order 1 Symplectic baseline)
 * - Step-Halving & Richardson Extrapolation (Order 2 and 4 local error estimation and extrapolation)
 * - RK Error Curves Benchmark (Analytical convergence rate verification on harmonic oscillators)
 * - Work-Energy & Momentum Audit (Strict physical invariant validation)
 *
 * Conforms to Zephyr v3.4 zero-external-dependency, strict-CSP, offline architecture.
 */
const RealityIntegrators = (function makeIntegrators() {
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const mag = a => Math.hypot(a[0], a[1], a[2]);

  function isFiniteNumber(x) {
    return typeof x === 'number' && Number.isFinite(x);
  }

  function isFiniteVec3(v) {
    return Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber);
  }

  function safeClone(obj, depth = 0, maxDepth = 64) {
    if (depth > maxDepth) {
      throw new Error('Maximum clone depth exceeded');
    }
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(item => safeClone(item, depth + 1, maxDepth));
    const out = Object.create(null);
    for (const key of Object.keys(obj)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = safeClone(obj[key], depth + 1, maxDepth);
    }
    return Object.assign({}, out);
  }

  // Coefficients for Yoshida 4th-order symplectic integrator
  // Reference: Haruo Yoshida (1990), Phys. Lett. A 150(5-7): 262-268
  const YOSHIDA_W1 = 1 / (2 - Math.cbrt(2));
  const YOSHIDA_W0 = 1 - 2 * YOSHIDA_W1;
  const YOSHIDA_WEIGHTS = [YOSHIDA_W1, YOSHIDA_W0, YOSHIDA_W1];

  /**
   * Computes accelerations for all bodies in the state.
   * Separates conservative potential forces (gravity, linear spring tension)
   * from dissipative damping forces.
   */
  function computeAccelerations(state, options = {}) {
    if (!state || !Array.isArray(state.bodies)) {
      throw Error('Invalid simulation state: bodies array required');
    }

    const bs = state.bodies;
    const n = bs.length;
    const gravity = isFiniteNumber(state.gravity) ? state.gravity : 0;
    const includeDamping = options.damping !== false;
    const forces = [];

    for (let i = 0; i < n; i++) {
      const b = bs[i];
      if (!b || !isFiniteVec3(b.p) || !isFiniteVec3(b.v) || !isFiniteNumber(b.m) || b.m <= 0) {
        throw Error('Numerical instability: invalid or non-finite body parameters');
      }
      // Gravity points downwards along Y-axis in spatial coordinates
      const fx = 0;
      const fy = -gravity * b.m;
      const fz = 0;
      const kDrag = isFiniteNumber(b.drag) && b.drag > 0 ? b.drag : 0;
      if (includeDamping && kDrag > 0) {
        const speed = Math.hypot(b.v[0], b.v[1], b.v[2]);
        forces.push([
          fx - kDrag * speed * b.v[0],
          fy - kDrag * speed * b.v[1],
          fz - kDrag * speed * b.v[2]
        ]);
      } else {
        forces.push([fx, fy, fz]);
      }
    }

    const gravG = isFiniteNumber(state.G) && state.G > 0 ? state.G : 0;
    const softeningSq = isFiniteNumber(options.softeningSq) && options.softeningSq >= 0 ? options.softeningSq : 0;
    if (gravG > 0) {
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = bs[i];
          const b = bs[j];
          const dx = b.p[0] - a.p[0];
          const dy = b.p[1] - a.p[1];
          const dz = b.p[2] - a.p[2];
          const distSq = dx * dx + dy * dy + dz * dz;
          const denomSq = distSq + softeningSq;
          const denom = Math.sqrt(denomSq);
          if (denom <= 0 || (!softeningSq && denom < 1e-9)) continue;
          const fMag = (gravG * a.m * b.m) / (denomSq * denom);
          if (!Number.isFinite(fMag)) {
            throw Error('Numerical instability: non-finite gravitational force');
          }
          forces[i][0] += fMag * dx;
          forces[i][1] += fMag * dy;
          forces[i][2] += fMag * dz;
          forces[j][0] -= fMag * dx;
          forces[j][1] -= fMag * dy;
          forces[j][2] -= fMag * dz;
        }
      }
    }

    for (const j of state.springs ?? []) {
      if (!j || !Number.isInteger(j.a) || !Number.isInteger(j.b) || j.a < 0 || j.b < 0 || j.a >= n || j.b >= n || j.a === j.b) {
        continue;
      }
      const a = bs[j.a];
      const b = bs[j.b];
      const dx = b.p[0] - a.p[0];
      const dy = b.p[1] - a.p[1];
      const dz = b.p[2] - a.p[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-9) continue; // Singularity avoidance

      const nx = dx / d;
      const ny = dy / d;
      const nz = dz / d;

      const restLen = isFiniteNumber(j.length) ? j.length : d;
      const k = isFiniteNumber(j.k) ? j.k : 0;
      const c = isFiniteNumber(j.damping) ? j.damping : 0;

      // Conservative elastic spring force: F_spring = k * (d - restLen)
      let tension = k * (d - restLen);

      // Dissipative viscous damping along spring axis: F_damping = c * (v_rel . n)
      if (includeDamping && c > 0) {
        const dvx = b.v[0] - a.v[0];
        const dvy = b.v[1] - a.v[1];
        const dvz = b.v[2] - a.v[2];
        const relVel = dvx * nx + dvy * ny + dvz * nz;

        // Quasi-implicit damping attenuation when requested for high stiffness/damping
        if (options.quasiImplicit && options.dt && options.dt > 0) {
          const invM = (a.fixed ? 0 : 1 / a.m) + (b.fixed ? 0 : 1 / b.m);
          const factor = invM > 0 ? (1 / (1 + c * invM * options.dt)) : 1.0;
          tension += c * factor * relVel;
        } else {
          tension += c * relVel;
        }
      }

      if (!Number.isFinite(tension)) {
        throw Error('Numerical instability: non-finite spring tension');
      }

      forces[j.a][0] += tension * nx;
      forces[j.a][1] += tension * ny;
      forces[j.a][2] += tension * nz;

      forces[j.b][0] -= tension * nx;
      forces[j.b][1] -= tension * ny;
      forces[j.b][2] -= tension * nz;
    }

    const accelerations = [];
    for (let i = 0; i < n; i++) {
      const b = bs[i];
      if (b.fixed) {
        accelerations.push([0, 0, 0]);
      } else {
        const ax = forces[i][0] / b.m;
        const ay = forces[i][1] / b.m;
        const az = forces[i][2] / b.m;
        if (!isFiniteNumber(ax) || !isFiniteNumber(ay) || !isFiniteNumber(az)) {
          throw Error('Numerical instability: non-finite acceleration detected');
        }
        accelerations.push([ax, ay, az]);
      }
    }

    return accelerations;
  }

  function validateDt(dt) {
    if (!isFiniteNumber(dt) || dt <= 0 || dt > 0.1) {
      throw Error('Invalid dt: must be a positive finite number <= 0.1');
    }
  }

  function computeCourantRate(state, dt) {
    const bs = state.bodies;
    const n = bs.length;
    let maxRate = 0;
    for (let i = 0; i < n; i++) {
      const b = bs[i];
      if (b.fixed || !isFiniteNumber(b.m) || b.m <= 0) continue;
      let omegaSqSum = 0;
      let gammaSum = 0;
      for (const j of state.springs ?? []) {
        if (!j || !Number.isInteger(j.a) || !Number.isInteger(j.b)) continue;
        if (j.a === i || j.b === i) {
          const otherIdx = j.a === i ? j.b : j.a;
          const other = bs[otherIdx];
          if (!other || !isFiniteNumber(other.m) || other.m <= 0) continue;
          const massFactor = (1 / b.m) + (other.fixed ? 0 : (1 / Math.sqrt(b.m * other.m)));
          if (isFiniteNumber(j.k) && j.k > 0) omegaSqSum += j.k * massFactor;
          if (isFiniteNumber(j.damping) && j.damping > 0) gammaSum += j.damping * massFactor;
        }
      }
      if (isFiniteNumber(b.drag) && b.drag > 0 && isFiniteVec3(b.v)) {
        gammaSum += (2 * b.drag * Math.hypot(b.v[0], b.v[1], b.v[2])) / b.m;
      }
      const rate = (gammaSum + Math.sqrt(omegaSqSum)) * dt;
      if (rate > maxRate) maxRate = rate;
    }
    return maxRate;
  }

  function getStabilityLimit(method) {
    if (method === 'yoshida' || method === 'yoshida4') return 1.4; // exact linear stability limit ~1.57
    if (method === 'rk4') return 2.5; // exact linear stability limit ~2.785 real / ~2.828 imag
    return 1.8; // verlet / semi-implicit-euler exact limit 2.0
  }

  function getSubstepTarget(method) {
    if (method === 'yoshida' || method === 'yoshida4') return 0.75;
    if (method === 'rk4') return 1.0;
    return 0.9;
  }

  function assertStability(state, dt, method = 'verlet', options = {}) {
    if (options.strictStability === false) return;
    const limit = getStabilityLimit(method);
    const rate = computeCourantRate(state, dt);
    if (rate > limit) {
      throw Error(`Unstable timestep/stiffness combination: Courant rate ${rate.toFixed(2)} exceeds stability limit ${limit.toFixed(2)} for ${method}. Reduce dt or use RealityIntegrators.step() with substepping.`);
    }
  }

  function hasViscousDamping(state) {
    return (state.springs ?? []).some(j => isFiniteNumber(j.damping) && j.damping > 0) ||
           (state.bodies ?? []).some(b => !b.fixed && isFiniteNumber(b.drag) && b.drag > 0);
  }

  function resolveMethodAndOrder(state, options = {}) {
    const dampingPresent = options.damping !== false && hasViscousDamping(state);
    const hasExplicitMethod = typeof options.method === 'string' && options.method.length > 0;
    const shouldRouteDamped = dampingPresent && (
      options.routeDampedToRK4 === true ||
      (options.routeDampedToRK4 !== false && !hasExplicitMethod)
    );
    let method = options.method || (shouldRouteDamped ? 'rk4' : 'verlet');
    if (shouldRouteDamped && (method === 'verlet' || method === 'yoshida' || method === 'yoshida4')) {
      method = 'rk4';
    }
    let order;
    if (options.order !== undefined) {
      order = options.order;
    } else if (method === 'rk4') {
      order = 4;
    } else if (dampingPresent) {
      order = 1;
    } else if (method === 'yoshida' || method === 'yoshida4') {
      order = 4;
    } else if (method === 'euler' || method === 'semi-implicit-euler') {
      order = 1;
    } else {
      order = 2;
    }
    return { method, order, dampingPresent };
  }

  function applyKickWithWork(state, accOpts, kickDt, trackDamping, outMetrics) {
    const aTotal = computeAccelerations(state, accOpts);
    const aCons = trackDamping ? computeAccelerations(state, { ...accOpts, damping: false }) : null;
    let kickDampWork = 0;
    for (let i = 0; i < state.bodies.length; i++) {
      const b = state.bodies[i];
      if (b.fixed) {
        b.v = [0, 0, 0];
        continue;
      }
      if (trackDamping) {
        const vxMid = b.v[0] + 0.5 * aTotal[i][0] * kickDt;
        const vyMid = b.v[1] + 0.5 * aTotal[i][1] * kickDt;
        const vzMid = b.v[2] + 0.5 * aTotal[i][2] * kickDt;
        const adx = aTotal[i][0] - aCons[i][0];
        const ady = aTotal[i][1] - aCons[i][1];
        const adz = aTotal[i][2] - aCons[i][2];
        kickDampWork += b.m * (vxMid * adx + vyMid * ady + vzMid * adz) * kickDt;
      }
      for (let k = 0; k < 3; k++) {
        b.v[k] += aTotal[i][k] * kickDt;
      }
    }
    if (trackDamping && outMetrics) {
      outMetrics.stepDampingWork += kickDampWork;
    }
  }

  /**
   * Semi-Implicit Euler (Order 1 Symplectic)
   * v(t + dt) = v(t) + a(q(t)) * dt
   * q(t + dt) = q(t) + v(t + dt) * dt
   */
  function semiImplicitEuler(state, dt, options = {}) {
    validateDt(dt);
    assertStability(state, dt, 'euler', options);
    const outMetrics = options.outMetrics && typeof options.outMetrics === 'object' ? options.outMetrics : null;
    const trackDamping = !!(outMetrics && options.damping !== false && hasViscousDamping(state));
    if (outMetrics && typeof outMetrics.stepDampingWork !== 'number') outMetrics.stepDampingWork = 0;
    applyKickWithWork(state, { dt, quasiImplicit: true, ...options }, dt, trackDamping, outMetrics);
    for (let i = 0; i < state.bodies.length; i++) {
      const b = state.bodies[i];
      if (b.fixed) {
        b.v = [0, 0, 0];
        continue;
      }
      for (let k = 0; k < 3; k++) {
        b.p[k] += b.v[k] * dt;
      }
    }
    return state;
  }

  /**
   * Velocity Verlet (Order 2 Symplectic)
   * v(t + dt/2) = v(t) + 0.5 * a(q(t)) * dt
   * q(t + dt)   = q(t) + v(t + dt/2) * dt
   * v(t + dt)   = v(t + dt/2) + 0.5 * a(q(t + dt)) * dt
   *
   * Exactly preserves phase-space symplectic structure and modified Hamiltonian.
   */
  function verlet(state, dt, options = {}) {
    validateDt(dt);
    assertStability(state, dt, 'verlet', options);
    const bs = state.bodies;
    const n = bs.length;
    const outMetrics = options.outMetrics && typeof options.outMetrics === 'object' ? options.outMetrics : null;
    const trackDamping = !!(outMetrics && options.damping !== false && hasViscousDamping(state));
    if (outMetrics && typeof outMetrics.stepDampingWork !== 'number') outMetrics.stepDampingWork = 0;
    const accOpts = { dt, quasiImplicit: true, ...options };

    // 1. Initial velocity half-step a(q_0)
    applyKickWithWork(state, accOpts, 0.5 * dt, trackDamping, outMetrics);

    // 2. Position full-step
    for (let i = 0; i < n; i++) {
      const b = bs[i];
      if (b.fixed) {
        b.v = [0, 0, 0];
        continue;
      }
      for (let k = 0; k < 3; k++) {
        b.p[k] += b.v[k] * dt;
      }
    }

    // 3. Final velocity half-step a(q_{n+1})
    applyKickWithWork(state, accOpts, 0.5 * dt, trackDamping, outMetrics);

    for (let i = 0; i < n; i++) {
      const b = bs[i];
      if (b.fixed) continue;
      if (!b.p.every(isFiniteNumber) || !b.v.every(isFiniteNumber)) {
        throw Error('Numerical instability');
      }
    }

    return state;
  }

  /**
   * Yoshida 4th-Order Symplectic Integrator
   * Composes 3 Velocity Verlet substeps with weights [w1, w0, w1] such that
   * 2*w1 + w0 = 1 and 2*w1^3 + w0^3 = 0.
   * Cancels all 2nd and 3rd order error terms, achieving 4th order symplectic accuracy.
   */
  function yoshida4(state, dt, options = {}) {
    validateDt(dt);
    assertStability(state, dt, 'yoshida4', options);
    const outMetrics = options.outMetrics && typeof options.outMetrics === 'object' ? options.outMetrics : null;
    const trackDamping = !!(outMetrics && options.damping !== false && hasViscousDamping(state));
    if (outMetrics && typeof outMetrics.stepDampingWork !== 'number') outMetrics.stepDampingWork = 0;

    for (let stage = 0; stage < 3; stage++) {
      const subDt = YOSHIDA_WEIGHTS[stage] * dt;
      const bs = state.bodies;
      const n = bs.length;
      const accOpts = { dt: Math.abs(subDt), quasiImplicit: true, ...options };

      applyKickWithWork(state, accOpts, 0.5 * subDt, trackDamping, outMetrics);

      for (let i = 0; i < n; i++) {
        const b = bs[i];
        if (b.fixed) {
          b.v = [0, 0, 0];
          continue;
        }
        for (let k = 0; k < 3; k++) {
          b.p[k] += b.v[k] * subDt;
        }
      }

      applyKickWithWork(state, accOpts, 0.5 * subDt, trackDamping, outMetrics);

      for (let i = 0; i < n; i++) {
        const b = bs[i];
        if (b.fixed) continue;
        if (!b.p.every(isFiniteNumber) || !b.v.every(isFiniteNumber)) {
          throw Error('Numerical instability');
        }
      }
    }
    return state;
  }

  /**
   * Classical 4th-Order Runge-Kutta (RK4)
   * General non-symplectic 4th-order integrator for ODE system dy/dt = f(t, y).
   * Computes 4 intermediate stage evaluations per step.
   */
  function rk4(state, dt, options = {}) {
    validateDt(dt);
    assertStability(state, dt, 'rk4', options);
    const bs = state.bodies;
    const n = bs.length;
    const outMetrics = options.outMetrics && typeof options.outMetrics === 'object' ? options.outMetrics : null;
    const trackDamping = !!(outMetrics && options.damping !== false && hasViscousDamping(state));
    if (outMetrics && typeof outMetrics.stepDampingWork !== 'number') outMetrics.stepDampingWork = 0;

    // Helper to evaluate accelerations and optional damping acceleration vector for arbitrary positions & velocities
    function evalState(positions, velocities) {
      const tempState = {
        gravity: state.gravity,
        G: state.G,
        springs: state.springs,
        bodies: bs.map((b, i) => ({
          p: [...positions[i]],
          v: [...velocities[i]],
          m: b.m,
          drag: b.drag,
          fixed: b.fixed
        }))
      };
      const aTotal = computeAccelerations(tempState, options);
      let aDamp = null;
      if (trackDamping) {
        const aCons = computeAccelerations(tempState, { ...options, damping: false });
        aDamp = aTotal.map((a, i) => [a[0] - aCons[i][0], a[1] - aCons[i][1], a[2] - aCons[i][2]]);
      }
      return { a: aTotal, aDamp };
    }

    const p0 = bs.map(b => [...b.p]);
    const v0 = bs.map(b => (b.fixed ? [0, 0, 0] : [...b.v]));

    // Stage 1: k1 = f(y0)
    const k1_p = v0.map(v => [...v]);
    const s1 = evalState(p0, v0);
    const k1_v = s1.a;

    // Stage 2: k2 = f(y0 + 0.5 * dt * k1)
    const p1 = bs.map((b, i) => b.fixed ? [...p0[i]] : [
      p0[i][0] + 0.5 * dt * k1_p[i][0],
      p0[i][1] + 0.5 * dt * k1_p[i][1],
      p0[i][2] + 0.5 * dt * k1_p[i][2]
    ]);
    const v1 = bs.map((b, i) => b.fixed ? [0, 0, 0] : [
      v0[i][0] + 0.5 * dt * k1_v[i][0],
      v0[i][1] + 0.5 * dt * k1_v[i][1],
      v0[i][2] + 0.5 * dt * k1_v[i][2]
    ]);
    const k2_p = v1.map(v => [...v]);
    const s2 = evalState(p1, v1);
    const k2_v = s2.a;

    // Stage 3: k3 = f(y0 + 0.5 * dt * k2)
    const p2 = bs.map((b, i) => b.fixed ? [...p0[i]] : [
      p0[i][0] + 0.5 * dt * k2_p[i][0],
      p0[i][1] + 0.5 * dt * k2_p[i][1],
      p0[i][2] + 0.5 * dt * k2_p[i][2]
    ]);
    const v2 = bs.map((b, i) => b.fixed ? [0, 0, 0] : [
      v0[i][0] + 0.5 * dt * k2_v[i][0],
      v0[i][1] + 0.5 * dt * k2_v[i][1],
      v0[i][2] + 0.5 * dt * k2_v[i][2]
    ]);
    const k3_p = v2.map(v => [...v]);
    const s3 = evalState(p2, v2);
    const k3_v = s3.a;

    // Stage 4: k4 = f(y0 + dt * k3)
    const p3 = bs.map((b, i) => b.fixed ? [...p0[i]] : [
      p0[i][0] + dt * k3_p[i][0],
      p0[i][1] + dt * k3_p[i][1],
      p0[i][2] + dt * k3_p[i][2]
    ]);
    const v3 = bs.map((b, i) => b.fixed ? [0, 0, 0] : [
      v0[i][0] + dt * k3_v[i][0],
      v0[i][1] + dt * k3_v[i][1],
      v0[i][2] + dt * k3_v[i][2]
    ]);
    const k4_p = v3.map(v => [...v]);
    const s4 = evalState(p3, v3);
    const k4_v = s4.a;

    // Accumulate weighted stages
    let stepDampWork = 0;
    for (let i = 0; i < n; i++) {
      const b = bs[i];
      if (b.fixed) {
        b.v = [0, 0, 0];
        continue;
      }
      const dv0 = (dt / 6) * (k1_v[i][0] + 2 * k2_v[i][0] + 2 * k3_v[i][0] + k4_v[i][0]);
      const dv1 = (dt / 6) * (k1_v[i][1] + 2 * k2_v[i][1] + 2 * k3_v[i][1] + k4_v[i][1]);
      const dv2 = (dt / 6) * (k1_v[i][2] + 2 * k2_v[i][2] + 2 * k3_v[i][2] + k4_v[i][2]);
      if (trackDamping) {
        stepDampWork += (dt / 6) * b.m * (
          dot(v0[i], s1.aDamp[i]) +
          2 * dot(v1[i], s2.aDamp[i]) +
          2 * dot(v2[i], s3.aDamp[i]) +
          dot(v3[i], s4.aDamp[i])
        );
      }
      for (let k = 0; k < 3; k++) {
        b.p[k] += (dt / 6) * (k1_p[i][k] + 2 * k2_p[i][k] + 2 * k3_p[i][k] + k4_p[i][k]);
      }
      b.v[0] += dv0;
      b.v[1] += dv1;
      b.v[2] += dv2;
      if (!b.p.every(isFiniteNumber) || !b.v.every(isFiniteNumber)) {
        throw Error('Numerical instability');
      }
    }
    if (trackDamping && outMetrics) {
      outMetrics.stepDampingWork += stepDampWork;
    }

    return state;
  }

  function dispatchSingleStep(state, dt, method, options = {}) {
    if (method === 'yoshida' || method === 'yoshida4') {
      return yoshida4(state, dt, options);
    }
    if (method === 'rk4') {
      return rk4(state, dt, options);
    }
    if (method === 'euler' || method === 'semi-implicit-euler') {
      return semiImplicitEuler(state, dt, options);
    }
    // Default: verlet
    return verlet(state, dt, options);
  }

  /**
   * Step-Halving & Richardson Extrapolation
   * Compares 1 coarse step of size dt against 2 fine steps of size dt/2.
   *
   * Truncation error estimate:
   * E = |y_fine - y_coarse| / (2^p - 1)
   * where p is the order of the method (p=2 for Verlet, p=4 for Yoshida and RK4).
   *
   * For systems with velocity-dependent viscous damping, Verlet and Yoshida
   * updates drop to 1st-order convergence (p=1), whereas classical RK4 preserves p=4.
   *
   * Richardson extrapolated state:
   * y_extrap = y_fine + (y_fine - y_coarse) / (2^p - 1)
   */
  function stepHalving(state, dt, options = {}) {
    validateDt(dt);
    const { method, order } = resolveMethodAndOrder(state, options);
    assertStability(state, dt, method, options);

    const divisor = Math.pow(2, order) - 1;

    const { outMetrics: callerMetrics, _suppressCallerMetrics, ...trialOpts } = options;

    // 1. Coarse step (1 step with dt) — never accumulates into callerMetrics
    const coarseState = safeClone(state);
    dispatchSingleStep(coarseState, dt, method, trialOpts);

    // 2. Fine steps (2 steps with dt/2) — tracked in isolated fineMetrics
    const fineState = safeClone(state);
    const halfDt = dt / 2;
    const fineMetrics = { stepDampingWork: 0 };
    const fineOpts = { ...trialOpts, outMetrics: fineMetrics };
    dispatchSingleStep(fineState, halfDt, method, fineOpts);
    dispatchSingleStep(fineState, halfDt, method, fineOpts);

    if (!_suppressCallerMetrics && callerMetrics && typeof callerMetrics === 'object') {
      callerMetrics.stepDampingWork = (typeof callerMetrics.stepDampingWork === 'number' ? callerMetrics.stepDampingWork : 0) + fineMetrics.stepDampingWork;
    }

    // 3. Compute local error norm and Richardson extrapolation
    let maxPosErr = 0;
    let maxVelErr = 0;
    const extrapolatedState = safeClone(fineState);

    for (let i = 0; i < fineState.bodies.length; i++) {
      const fb = fineState.bodies[i];
      const cb = coarseState.bodies[i];
      const eb = extrapolatedState.bodies[i];

      if (fb.fixed) {
        eb.v = [0, 0, 0];
        continue;
      }

      let dPosSq = 0;
      let dVelSq = 0;
      for (let k = 0; k < 3; k++) {
        const diffP = (fb.p[k] - cb.p[k]) / divisor;
        const diffV = (fb.v[k] - cb.v[k]) / divisor;
        eb.p[k] += diffP;
        eb.v[k] += diffV;
        dPosSq += diffP * diffP;
        dVelSq += diffV * diffV;
      }
      const posErr = Math.sqrt(dPosSq);
      const velErr = Math.sqrt(dVelSq);
      if (posErr > maxPosErr) maxPosErr = posErr;
      if (velErr > maxVelErr) maxVelErr = velErr;
    }

    const error = Math.max(maxPosErr, maxVelErr);

    return {
      state: fineState,
      extrapolated: extrapolatedState,
      coarse: coarseState,
      error,
      errorPos: maxPosErr,
      errorVel: maxVelErr,
      order,
      dt,
      method,
      stepDampingWork: fineMetrics.stepDampingWork
    };
  }

  /**
   * Adaptive step size integrator using step-halving error control.
   */
  function adaptiveStep(state, dt, options = {}) {
    validateDt(dt);
    const tol = isFiniteNumber(options.tolerance) && options.tolerance > 0 ? options.tolerance : 1e-5;
    const minDt = isFiniteNumber(options.minDt) && options.minDt > 0 ? options.minDt : 1e-5;
    const maxIterations = Number.isInteger(options.maxIterations) && options.maxIterations > 0 ? options.maxIterations : 10000;
    const { method, order } = resolveMethodAndOrder(state, options);
    const { outMetrics: callerMetrics, ...trialOpts } = options;
    if (callerMetrics && typeof callerMetrics === 'object') {
      if (typeof callerMetrics.stepDampingWork !== 'number') callerMetrics.stepDampingWork = 0;
      callerMetrics.rejectedSteps = 0;
      callerMetrics.toleranceExceeded = false;
      callerMetrics.converged = true;
      callerMetrics.maxExceededError = 0;
      callerMetrics.maxError = 0;
    }

    const ratePerSec = computeCourantRate(state, 1.0);
    const maxStableH = ratePerSec > 0 ? getSubstepTarget(method) / ratePerSec : dt;
    if (options.strictStability !== false && ratePerSec > 0 && minDt > getStabilityLimit(method) / ratePerSec) {
      throw Error(`Unstable timestep/stiffness combination: minDt ${minDt} exceeds stability limit ${(getStabilityLimit(method) / ratePerSec).toExponential(2)} for ${method}.`);
    }

    let t = 0;
    let curH = Math.min(dt, 1 / 120, maxStableH);
    let iterations = 0;
    let rejectedSteps = 0;
    let toleranceExceeded = false;
    let maxExceededError = 0;
    let maxError = 0;

    while (t < dt - 1e-12) {
      if (++iterations > maxIterations) {
        throw Error(`Adaptive integration exceeded maxIterations (${maxIterations}) without reaching target dt.`);
      }
      const remaining = dt - t;
      let h = Math.min(curH, remaining, maxStableH);
      if (h < minDt) h = Math.min(remaining, minDt);

      const halving = stepHalving(state, h, { ...trialOpts, method, order, _suppressCallerMetrics: true });
      const err = halving.error;
      if (err > maxError) maxError = err;

      if (err <= tol || h <= minDt) {
        if (err > tol && h <= minDt) {
          toleranceExceeded = true;
          if (err > maxExceededError) maxExceededError = err;
          if (callerMetrics && typeof callerMetrics === 'object') {
            callerMetrics.toleranceExceeded = true;
            callerMetrics.converged = false;
            callerMetrics.maxExceededError = maxExceededError;
          }
          if (options.strictTolerance === true) {
            throw Error(`Adaptive integration hit minDt (${minDt}) with error ${err.toExponential(3)} exceeding tolerance ${tol.toExponential(3)}.`);
          }
        }
        // Accept step (use extrapolated solution for higher accuracy if requested)
        const chosen = options.extrapolate ? halving.extrapolated : halving.state;
        for (let i = 0; i < state.bodies.length; i++) {
          state.bodies[i].p = [...chosen.bodies[i].p];
          state.bodies[i].v = [...chosen.bodies[i].v];
        }
        if (callerMetrics && typeof callerMetrics === 'object') {
          callerMetrics.stepDampingWork += halving.stepDampingWork;
          callerMetrics.maxError = maxError;
        }
        t += h;
        // Adjust step size up for next step: h_new = h * safety * (tol / err)^(1/(order+1))
        const factor = err > 1e-15 ? Math.max(0.2, Math.min(2.0, 0.9 * Math.pow(tol / err, 1 / (order + 1)))) : 2.0;
        curH = Math.min(maxStableH, Math.max(minDt, h * factor));
      } else {
        // Reject and shrink step size (do not accumulate rejected work into callerMetrics)
        rejectedSteps += 1;
        if (callerMetrics && typeof callerMetrics === 'object') {
          callerMetrics.rejectedSteps = rejectedSteps;
          callerMetrics.maxError = maxError;
        }
        const factor = Math.max(0.1, Math.min(0.5, 0.9 * Math.pow(tol / err, 1 / (order + 1))));
        curH = Math.min(maxStableH, Math.max(minDt, h * factor));
      }
    }

    return state;
  }

  /**
   * RK Error Curves & Convergence Analysis Benchmark
   * Evaluates empirical convergence slopes for Euler, Verlet, Yoshida, and RK4
   * on a harmonic oscillator with known exact analytical solution.
   */
  function rkErrorCurves(options = {}) {
    const m = isFiniteNumber(options.m) ? options.m : 1.0;
    const k = isFiniteNumber(options.k) ? options.k : 16.0;
    const omega = Math.sqrt(k / m);
    const x0 = isFiniteNumber(options.x0) ? options.x0 : 1.0;
    const v0 = isFiniteNumber(options.v0) ? options.v0 : 0.0;
    const T = (2 * Math.PI) / omega; // 1 full oscillator period

    function exactSolution(t) {
      return {
        x: x0 * Math.cos(omega * t) + (v0 / omega) * Math.sin(omega * t),
        v: -x0 * omega * Math.sin(omega * t) + v0 * Math.cos(omega * t)
      };
    }

    function createOscillatorState() {
      return {
        gravity: 0,
        bounce: 1,
        bodies: [
          { id: 'anchor', p: [0, 0, 0], v: [0, 0, 0], m: 1.0, r: 0.2, fixed: true, color: '#dfb36f' },
          { id: 'mass', p: [x0, 0, 0], v: [v0, 0, 0], m, r: 0.3, fixed: false, color: '#75e4c1' }
        ],
        springs: [
          { a: 0, b: 1, length: 0, k, damping: 0 }
        ]
      };
    }

    function runTrajectory(method, h) {
      const s = createOscillatorState();
      let t = 0;
      let maxErr = 0;

      while (t < T - 1e-12) {
        const dt = Math.min(h, T - t);
        dispatchSingleStep(s, dt, method, { damping: false });
        t += dt;

        const ex = exactSolution(t);
        const actualX = s.bodies[1].p[0];
        const actualV = s.bodies[1].v[0];
        const err = Math.hypot(actualX - ex.x, (actualV - ex.v) / omega);
        if (err > maxErr) maxErr = err;
      }
      return maxErr;
    }

    const testStepSizes = options.stepSizes || [0.08, 0.04, 0.02, 0.01, 0.005];
    const methods = ['euler', 'verlet', 'yoshida', 'rk4'];
    const results = {};

    for (const meth of methods) {
      const errors = testStepSizes.map(h => runTrajectory(meth, h));

      // Linear regression on log(h) vs log(error)
      const logH = testStepSizes.map(h => Math.log(h));
      const logE = errors.map(e => Math.log(Math.max(1e-16, e)));
      const N = logH.length;
      const sumH = logH.reduce((a, b) => a + b, 0);
      const sumE = logE.reduce((a, b) => a + b, 0);
      const sumHE = logH.reduce((s, h, i) => s + h * logE[i], 0);
      const sumHH = logH.reduce((s, h) => s + h * h, 0);
      const slope = (N * sumHE - sumH * sumE) / (N * sumHH - sumH * sumH);

      const expectedOrder = meth === 'euler' ? 1 : (meth === 'verlet' ? 2 : 4);
      const tolerance = meth === 'euler' ? 0.15 : (meth === 'verlet' ? 0.15 : 0.25);
      const orderVerified = Math.abs(slope - expectedOrder) < tolerance;

      results[meth] = {
        stepSizes: testStepSizes,
        errors,
        slope,
        expectedOrder,
        orderVerified
      };
    }

    // Step-Halving Convergence Ratio Verification over interval
    const intervalDt = 0.4;
    function runInterval(method, h) {
      const s = createOscillatorState();
      let t = 0;
      while (t < intervalDt - 1e-12) {
        const dt = Math.min(h, intervalDt - t);
        dispatchSingleStep(s, dt, method, { damping: false });
        t += dt;
      }
      return { x: s.bodies[1].p[0], v: s.bodies[1].v[0] };
    }

    // Order 2 (Verlet): h, h/2, h/4 -> ratio diff(h, h/2) / diff(h/2, h/4) -> ~4.0
    const v1 = runInterval('verlet', 0.04);
    const v2 = runInterval('verlet', 0.02);
    const v3 = runInterval('verlet', 0.01);
    const diffV12 = Math.hypot(v1.x - v2.x, (v1.v - v2.v) / omega);
    const diffV23 = Math.hypot(v2.x - v3.x, (v2.v - v3.v) / omega);
    const verletHalvingRatio = diffV23 > 1e-14 ? diffV12 / diffV23 : null;

    // Order 4 (Yoshida & RK4): h, h/2, h/4 -> ratio diff(h, h/2) / diff(h/2, h/4) -> ~16.0
    const y1 = runInterval('yoshida', 0.04);
    const y2 = runInterval('yoshida', 0.02);
    const y3 = runInterval('yoshida', 0.01);
    const diffY12 = Math.hypot(y1.x - y2.x, (y1.v - y2.v) / omega);
    const diffY23 = Math.hypot(y2.x - y3.x, (y2.v - y3.v) / omega);
    const yoshidaHalvingRatio = diffY23 > 1e-14 ? diffY12 / diffY23 : null;

    const r1 = runInterval('rk4', 0.04);
    const r2 = runInterval('rk4', 0.02);
    const r3 = runInterval('rk4', 0.01);
    const diffR12 = Math.hypot(r1.x - r2.x, (r1.v - r2.v) / omega);
    const diffR23 = Math.hypot(r2.x - r3.x, (r2.v - r3.v) / omega);
    const rk4HalvingRatio = diffR23 > 1e-14 ? diffR12 / diffR23 : null;

    return {
      methods: results,
      stepHalving: {
        order2: {
          method: 'verlet',
          ratio: verletHalvingRatio,
          expectedRatio: 4.0,
          verified: verletHalvingRatio !== null && Math.abs(verletHalvingRatio - 4.0) < 0.25
        },
        order4Yoshida: {
          method: 'yoshida',
          ratio: yoshidaHalvingRatio,
          expectedRatio: 16.0,
          verified: yoshidaHalvingRatio !== null && Math.abs(yoshidaHalvingRatio - 16.0) < 0.8
        },
        order4RK4: {
          method: 'rk4',
          ratio: rk4HalvingRatio,
          expectedRatio: 16.0,
          verified: rk4HalvingRatio !== null && Math.abs(rk4HalvingRatio - 16.0) < 0.8
        }
      }
    };
  }

  /**
   * Work-Energy & Momentum Physical Invariant Audit
   * Validates Hamiltonian conservation on conservative systems and
   * monotonic energy dissipation on damped systems.
   */
  function workEnergyAudit(stateBefore, stateAfter, options = {}) {
    function computeEnergy(s) {
      let kinetic = 0;
      let gravity = 0;
      let elastic = 0;
      let px = 0, py = 0, pz = 0;

      for (const b of s.bodies) {
        if (!b.fixed) {
          kinetic += 0.5 * b.m * dot(b.v, b.v);
          px += b.m * b.v[0];
          py += b.m * b.v[1];
          pz += b.m * b.v[2];
        }
        gravity += b.m * (isFiniteNumber(s.gravity) ? s.gravity : 0) * (b.p[1] + 2);
      }

      for (const j of s.springs ?? []) {
        const a = s.bodies[j.a];
        const b = s.bodies[j.b];
        const d = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]);
        elastic += 0.5 * (j.k ?? 0) * Math.pow(d - (j.length ?? d), 2);
      }

      const gravG = isFiniteNumber(s.G) && s.G > 0 ? s.G : 0;
      const softeningSq = isFiniteNumber(options.softeningSq) && options.softeningSq >= 0 ? options.softeningSq : 0;
      if (gravG > 0) {
        for (let i = 0; i < s.bodies.length; i++) {
          for (let j = i + 1; j < s.bodies.length; j++) {
            const a = s.bodies[i];
            const b = s.bodies[j];
            const dx = b.p[0] - a.p[0];
            const dy = b.p[1] - a.p[1];
            const dz = b.p[2] - a.p[2];
            const denom = Math.sqrt(dx * dx + dy * dy + dz * dz + softeningSq);
            if (denom <= 0 || (!softeningSq && denom < 1e-9)) continue;
            gravity -= (gravG * a.m * b.m) / denom;
          }
        }
      }

      const total = kinetic + gravity + elastic;
      return {
        kinetic,
        gravity,
        elastic,
        total,
        momentum: [px, py, pz],
        momentumNorm: Math.hypot(px, py, pz)
      };
    }

    const e0 = computeEnergy(stateBefore);
    const e1 = computeEnergy(stateAfter);
    const deltaE = e1.total - e0.total;
    const hasDamping = hasViscousDamping(stateBefore);

    const isConservative = !hasDamping && Math.abs(e0.total) > 1e-9;
    const relativeEnergyDrift = isConservative ? Math.abs(deltaE) / Math.abs(e0.total) : 0;

    // Linear momentum conservation for isolated systems (zero gravity, all bodies free, and zero external fluid drag)
    const g = isFiniteNumber(stateBefore.gravity) ? stateBefore.gravity : 0;
    const isIsolated = (g === 0) && stateBefore.bodies.every(b => !b.fixed && !(b.drag > 0));
    const deltaP = Math.hypot(
      e1.momentum[0] - e0.momentum[0],
      e1.momentum[1] - e0.momentum[1],
      e1.momentum[2] - e0.momentum[2]
    );

    return {
      initialEnergy: e0,
      finalEnergy: e1,
      deltaEnergy: deltaE,
      relativeEnergyDrift,
      hasDamping,
      isDissipative: hasDamping ? (deltaE <= 1e-11) : null,
      isIsolated,
      momentumConserved: isIsolated ? (deltaP < 1e-11) : null,
      deltaMomentum: deltaP
    };
  }

  /**
   * Universal step interface supporting method selection, stiffness stability, and contact resolution
   */
  function step(state, dt = 1 / 240, options = {}) {
    validateDt(dt);
    if (options.outMetrics && typeof options.outMetrics === 'object') {
      options.outMetrics.stepDampingWork = 0;
    }

    if (options.method === 'adaptive') {
      const { method: _outer, subMethod, ...innerOpts } = options;
      return adaptiveStep(state, dt, subMethod !== undefined ? { ...innerOpts, method: subMethod } : innerOpts);
    }
    if (options.method === 'step-halving') {
      const { method: _outer, subMethod, ...innerOpts } = options;
      const res = stepHalving(state, dt, subMethod !== undefined ? { ...innerOpts, method: subMethod } : innerOpts);
      return options.extrapolate ? res.extrapolated : res.state;
    }

    const { method } = resolveMethodAndOrder(state, options);

    const rate = computeCourantRate(state, dt);
    const target = method === 'rk4' && options.damping !== false && hasViscousDamping(state)
      ? 0.2
      : getSubstepTarget(method);
    const limit = getStabilityLimit(method);
    if (rate > target) {
      if (options.substepping === false) {
        if (rate > limit) {
          throw Error(`Unstable timestep/stiffness combination: Courant rate ${rate.toFixed(2)} exceeds stability limit ${limit.toFixed(2)} for ${method}.`);
        }
        return dispatchSingleStep(state, dt, method, options);
      }
      const maxSubsteps = Number.isInteger(options.maxSubsteps) && options.maxSubsteps > 0 ? options.maxSubsteps : 256;
      const needed = Math.max(1, Math.ceil(rate / target));
      if (needed > maxSubsteps && (rate / maxSubsteps) > limit) {
        throw Error(`Unstable timestep/stiffness combination: required substeps (${needed}) exceeds maxSubsteps (${maxSubsteps}) and substep rate ${(rate / maxSubsteps).toFixed(2)} exceeds stability limit ${limit.toFixed(2)} for ${method}.`);
      }
      const substeps = Math.min(maxSubsteps, needed);
      const subDt = dt / substeps;
      for (let s = 0; s < substeps; s++) {
        dispatchSingleStep(state, subDt, method, options);
      }
      return state;
    }

    return dispatchSingleStep(state, dt, method, options);
  }

  return {
    computeAccelerations,
    computeCourantRate,
    semiImplicitEuler,
    verlet,
    yoshida4,
    rk4,
    stepHalving,
    adaptiveStep,
    rkErrorCurves,
    workEnergyAudit,
    step,
    safeClone
  };
})();

if (typeof module === 'object') module.exports = RealityIntegrators;
else globalThis.RealityIntegrators = RealityIntegrators;
