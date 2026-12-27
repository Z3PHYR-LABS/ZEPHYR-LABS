'use strict';
const assert = require('node:assert/strict');
const SpatialCore = require('./spatial-core.js');
const RealityIntegrators = require('./core/integrators.js');

console.log('--- Reality Numerical Integrators & Error Curves Falsification Tests ---');

// 1. Module export and parity across root, core, and SpatialCore bindings
{
  assert.equal(typeof RealityIntegrators, 'object', 'RealityIntegrators must export an object');
  const directRoot = require('./integrators.js');
  assert.equal(RealityIntegrators, directRoot, 'reality/core/integrators.js forwards to reality/integrators.js');
  assert.equal(SpatialCore.Integrators, RealityIntegrators, 'SpatialCore.Integrators binds to RealityIntegrators');

  const methods = ['verlet', 'yoshida4', 'rk4', 'semiImplicitEuler', 'stepHalving', 'adaptiveStep', 'rkErrorCurves', 'workEnergyAudit', 'step'];
  for (const m of methods) {
    assert.equal(typeof RealityIntegrators[m], 'function', `Method ${m} must be exported as a function`);
  }
}

// 2. Input validation & defensive finite guards
{
  const def = SpatialCore.preset('oscillator');

  // Non-finite or invalid dt rejected
  for (const badDt of [0, -0.01, NaN, Infinity, -Infinity, 0.15, '0.01', null]) {
    assert.throws(
      () => RealityIntegrators.step(SpatialCore.safeClone(def), badDt),
      /dt|Numerical instability|Invalid/i,
      `Time step ${badDt} must be rejected`
    );
  }

  // Non-finite position injected into integrator triggers numerical instability
  const freeNan = { gravity: 0, bodies: [{ p: [NaN, 0, 0], v: [0, 0, 0], m: 1.0, fixed: false }] };
  assert.throws(
    () => RealityIntegrators.computeAccelerations(freeNan),
    /Numerical instability/i,
    'computeAccelerations must reject NaN position on free body'
  );
  const stateWithNan = SpatialCore.safeClone(def);
  stateWithNan.bodies[1].p[0] = NaN;
  assert.throws(
    () => RealityIntegrators.computeAccelerations(stateWithNan),
    /Numerical instability/i,
    'computeAccelerations must reject NaN position'
  );
  assert.throws(
    () => RealityIntegrators.verlet(stateWithNan, 0.01),
    /Numerical instability/i,
    'NaN position must trigger Numerical instability'
  );

  // Non-finite velocity injected
  const stateWithInf = SpatialCore.safeClone(def);
  stateWithInf.bodies[1].v[1] = Infinity;
  assert.throws(
    () => RealityIntegrators.yoshida4(stateWithInf, 0.01),
    /Numerical instability/i,
    'Infinity velocity must trigger Numerical instability'
  );

  // Invalid state structure
  assert.throws(
    () => RealityIntegrators.computeAccelerations(null),
    /Invalid simulation state/i,
    'Null state rejected'
  );
  assert.throws(
    () => RealityIntegrators.computeAccelerations({ bodies: 'not an array' }),
    /Invalid simulation state/i,
    'Malformed bodies rejected'
  );
}

// 3. Fixed body invariant across all integrators
{
  const def = SpatialCore.preset('pendulum');
  const anchorInitial = [...def.bodies[0].p];

  for (const method of ['verlet', 'yoshida4', 'rk4', 'semiImplicitEuler']) {
    const s = SpatialCore.safeClone(def);
    for (let step = 0; step < 20; step++) {
      RealityIntegrators.step(s, 0.01, { method });
    }
    assert.deepEqual(s.bodies[0].p, anchorInitial, `${method} preserves fixed body position`);
    assert.deepEqual(s.bodies[0].v, [0, 0, 0], `${method} enforces fixed body zero velocity`);
  }
}

// 4. Step-Halving Order 2 Convergence Ratio on Oscillator (Verlet)
{
  const def = SpatialCore.preset('oscillator');
  const h = 0.02;

  // Single step-halving result structure check
  const res = RealityIntegrators.stepHalving(SpatialCore.safeClone(def), h, { method: 'verlet' });
  assert.equal(res.order, 2, 'Verlet step-halving reports order 2');
  assert.ok(Number.isFinite(res.error), 'Step-halving error is finite number');
  assert.ok(res.error > 0, 'Oscillator has non-zero truncation error');
  assert.equal(res.state.bodies.length, 2, 'Resulting state has correct body count');
  assert.equal(res.extrapolated.bodies.length, 2, 'Extrapolated state has correct body count');

  // Verify interval halving convergence ratio: diff(h, h/2) / diff(h/2, h/4) -> 2^2 = 4.0
  const interval = 0.4;
  function integrateTo(stepSize) {
    const s = SpatialCore.safeClone(def);
    let t = 0;
    while (t < interval - 1e-12) {
      const dt = Math.min(stepSize, interval - t);
      RealityIntegrators.verlet(s, dt, { damping: false });
      t += dt;
    }
    return { x: s.bodies[1].p[0], v: s.bodies[1].v[0] };
  }

  const s1 = integrateTo(0.04);
  const s2 = integrateTo(0.02);
  const s3 = integrateTo(0.01);

  const omega = Math.sqrt(12 / 1.0);
  const diff12 = Math.hypot(s1.x - s2.x, (s1.v - s2.v) / omega);
  const diff23 = Math.hypot(s2.x - s3.x, (s2.v - s3.v) / omega);
  const ratio = diff12 / diff23;

  assert.ok(
    Math.abs(ratio - 4.0) < 0.25,
    `Verlet order-2 step-halving ratio ${ratio.toFixed(4)} deviates from theoretical 4.0`
  );
}

// 5. Step-Halving Order 4 Convergence Ratio on Oscillator (Yoshida & RK4)
{
  const def = SpatialCore.preset('oscillator');
  const interval = 0.4;
  const omega = Math.sqrt(12 / 1.0);

  function integrateWith(method, stepSize) {
    const s = SpatialCore.safeClone(def);
    let t = 0;
    while (t < interval - 1e-12) {
      const dt = Math.min(stepSize, interval - t);
      RealityIntegrators.step(s, dt, { method, damping: false });
      t += dt;
    }
    return { x: s.bodies[1].p[0], v: s.bodies[1].v[0] };
  }

  // Yoshida-4
  const y1 = integrateWith('yoshida4', 0.04);
  const y2 = integrateWith('yoshida4', 0.02);
  const y3 = integrateWith('yoshida4', 0.01);
  const diffY12 = Math.hypot(y1.x - y2.x, (y1.v - y2.v) / omega);
  const diffY23 = Math.hypot(y2.x - y3.x, (y2.v - y3.v) / omega);
  const ratioYoshida = diffY12 / diffY23;
  assert.ok(
    Math.abs(ratioYoshida - 16.0) < 0.8,
    `Yoshida order-4 step-halving ratio ${ratioYoshida.toFixed(4)} deviates from theoretical 16.0`
  );

  // RK4
  const r1 = integrateWith('rk4', 0.04);
  const r2 = integrateWith('rk4', 0.02);
  const r3 = integrateWith('rk4', 0.01);
  const diffR12 = Math.hypot(r1.x - r2.x, (r1.v - r2.v) / omega);
  const diffR23 = Math.hypot(r2.x - r3.x, (r2.v - r3.v) / omega);
  const ratioRK4 = diffR12 / diffR23;
  assert.ok(
    Math.abs(ratioRK4 - 16.0) < 0.8,
    `RK4 order-4 step-halving ratio ${ratioRK4.toFixed(4)} deviates from theoretical 16.0`
  );
}

// 6. RK Error Curves Benchmark & Empirical Order Slopes Verification
{
  const curves = RealityIntegrators.rkErrorCurves();

  assert.ok(curves.methods.euler.orderVerified, `Euler slope ${curves.methods.euler.slope.toFixed(3)} must match order 1`);
  assert.ok(curves.methods.verlet.orderVerified, `Verlet slope ${curves.methods.verlet.slope.toFixed(3)} must match order 2`);
  assert.ok(curves.methods.yoshida.orderVerified, `Yoshida slope ${curves.methods.yoshida.slope.toFixed(3)} must match order 4`);
  assert.ok(curves.methods.rk4.orderVerified, `RK4 slope ${curves.methods.rk4.slope.toFixed(3)} must match order 4`);

  assert.ok(curves.stepHalving.order2.verified, 'Order 2 step-halving ratio verified in benchmark');
  assert.ok(curves.stepHalving.order4Yoshida.verified, 'Order 4 Yoshida step-halving ratio verified in benchmark');
  assert.ok(curves.stepHalving.order4RK4.verified, 'Order 4 RK4 step-halving ratio verified in benchmark');
}

// 7. Symplectic Energy Preservation vs Non-Symplectic Secular Drift
{
  const def = SpatialCore.preset('oscillator');
  const e0 = SpatialCore.energy(def).total;

  // Simulate 2400 steps (10 seconds)
  const steps = 2400;
  const dt = 1 / 240;

  // Verlet
  const sVerlet = SpatialCore.safeClone(def);
  let maxVerletDrift = 0;
  for (let i = 0; i < steps; i++) {
    RealityIntegrators.verlet(sVerlet, dt, { damping: false });
    const curE = SpatialCore.energy(sVerlet).total;
    maxVerletDrift = Math.max(maxVerletDrift, Math.abs(curE - e0) / e0);
  }
  assert.ok(maxVerletDrift < 0.002, `Verlet drift ${maxVerletDrift} must stay bounded < 0.002`);

  // Yoshida-4
  const sYoshida = SpatialCore.safeClone(def);
  let maxYoshidaDrift = 0;
  for (let i = 0; i < steps; i++) {
    RealityIntegrators.yoshida4(sYoshida, dt, { damping: false });
    const curE = SpatialCore.energy(sYoshida).total;
    maxYoshidaDrift = Math.max(maxYoshidaDrift, Math.abs(curE - e0) / e0);
  }
  assert.ok(maxYoshidaDrift < 0.00002, `Yoshida-4 drift ${maxYoshidaDrift} must stay bounded < 0.00002`);

  // Prove that Yoshida is at least 50x more accurate than Verlet on the same step size
  assert.ok(
    maxVerletDrift / maxYoshidaDrift > 50,
    `Yoshida-4 precision advantage (${(maxVerletDrift / maxYoshidaDrift).toFixed(1)}x) must exceed 50x over Verlet`
  );
}

// 8. Work-Energy & Linear Momentum Physical Invariant Audit
{
  // A. Isolated 2-body elastic collision (momentum conservation)
  const collisionState = {
    gravity: 0,
    bounce: 1,
    bodies: [
      { id: 'b1', p: [-1, 0, 0], v: [2, 0, 0], m: 2.0, r: 0.4, fixed: false, color: '#75e4c1' },
      { id: 'b2', p: [1, 0, 0], v: [-1, 0, 0], m: 4.0, r: 0.5, fixed: false, color: '#c3a6ff' }
    ],
    springs: [
      { a: 0, b: 1, length: 3.0, k: 50.0, damping: 0 }
    ]
  };

  const beforeCol = SpatialCore.safeClone(collisionState);
  const afterCol = SpatialCore.safeClone(collisionState);
  for (let i = 0; i < 100; i++) {
    RealityIntegrators.verlet(afterCol, 0.01);
  }

  const auditCol = RealityIntegrators.workEnergyAudit(beforeCol, afterCol);
  assert.equal(auditCol.isIsolated, true, 'System is isolated (zero gravity, free bodies)');
  assert.equal(auditCol.momentumConserved, true, 'Linear momentum strictly conserved');
  assert.ok(auditCol.deltaMomentum < 1e-12, 'Momentum change below machine precision');

  // B. Damped oscillator (work-energy theorem: monotonic energy dissipation)
  const dampedState = {
    gravity: 0,
    bounce: 1,
    bodies: [
      { id: 'anchor', p: [0, 0, 0], v: [0, 0, 0], m: 1.0, r: 0.2, fixed: true, color: '#dfb36f' },
      { id: 'mass', p: [1.5, 0, 0], v: [1.0, 0, 0], m: 1.0, r: 0.3, fixed: false, color: '#75e4c1' }
    ],
    springs: [
      { a: 0, b: 1, length: 1.0, k: 50.0, damping: 2.0 }
    ]
  };

  const beforeDamp = SpatialCore.safeClone(dampedState);
  const afterDamp = SpatialCore.safeClone(dampedState);
  for (let i = 0; i < 120; i++) {
    RealityIntegrators.verlet(afterDamp, 0.01);
  }

  const auditDamp = RealityIntegrators.workEnergyAudit(beforeDamp, afterDamp);
  assert.equal(auditDamp.hasDamping, true, 'Spring has non-zero damping');
  assert.equal(auditDamp.isDissipative, true, 'Energy strictly dissipated under viscous damping');
  assert.ok(auditDamp.deltaEnergy < -0.1, 'Significant energy reduction after 120 steps');
}

// 9. Richardson Extrapolation Accuracy Gain
{
  const def = SpatialCore.preset('oscillator');
  const h = 0.04;
  const omega = Math.sqrt(12 / 1.0);
  const x0 = 1.0;
  const exactX = (t) => x0 * Math.cos(omega * t);

  const halving = RealityIntegrators.stepHalving(SpatialCore.safeClone(def), h, { method: 'verlet' });
  const coarseErr = Math.abs(halving.coarse.bodies[1].p[0] - exactX(h));
  const fineErr = Math.abs(halving.state.bodies[1].p[0] - exactX(h));
  const extrapErr = Math.abs(halving.extrapolated.bodies[1].p[0] - exactX(h));

  assert.ok(fineErr < coarseErr, 'Fine solution more accurate than coarse');
  assert.ok(extrapErr < fineErr, 'Richardson extrapolated solution more accurate than fine');
  assert.ok(extrapErr < 0.05 * coarseErr, 'Extrapolation eliminates leading-order error term');
}

// 10. Adaptive Step Size Integration
{
  const def = SpatialCore.preset('oscillator');
  const targetDt = 0.08;

  const s = SpatialCore.safeClone(def);
  const initialEnergy = SpatialCore.energy(s).total;
  RealityIntegrators.adaptiveStep(s, targetDt, { tolerance: 1e-6, method: 'verlet' });

  assert.ok(s.bodies.every(b => b.p.every(Number.isFinite)), 'Adaptive integration produces finite positions');
  assert.ok(s.bodies.every(b => b.v.every(Number.isFinite)), 'Adaptive integration produces finite velocities');
  const finalEnergy = SpatialCore.energy(s).total;
  assert.ok(Math.abs(finalEnergy - initialEnergy) / initialEnergy < 0.001, 'Adaptive step preserves energy within tolerance');
}

// 11. Multi-link chain and 3D pendulum spatial stability
{
  const chain = SpatialCore.preset('chain');
  const initialAnchor = [...chain.bodies[0].p];

  for (let i = 0; i < 480; i++) {
    RealityIntegrators.step(chain, 1 / 240, { method: 'yoshida4' });
  }

  assert.deepEqual(chain.bodies[0].p, initialAnchor, 'Chain fixed anchor remained motionless');
  assert.ok(chain.bodies.every(b => b.p.every(Number.isFinite)), 'All chain links finite after 480 steps');
  assert.ok(chain.bodies.every(b => b.v.every(Number.isFinite)), 'All chain velocities finite after 480 steps');
}

// 12. FALSIFICATION: Spring stiffness stability guard against explosive integration
{
  const s = SpatialCore.preset('oscillator');
  s.springs[0].k = 500;
  s.bodies[1].m = 0.01;
  SpatialCore.validate(s);

  // Direct single step with dt = 0.1 must throw unstable timestep/stiffness error
  assert.throws(
    () => RealityIntegrators.yoshida4(SpatialCore.safeClone(s), 0.1),
    /Unstable timestep\/stiffness combination/i,
    'Direct yoshida4 must reject dt=0.1 with omega=223.6 rad/s'
  );
  assert.throws(
    () => RealityIntegrators.verlet(SpatialCore.safeClone(s), 0.1),
    /Unstable timestep\/stiffness combination/i,
    'Direct verlet must reject dt=0.1 with omega=223.6 rad/s'
  );
  assert.throws(
    () => RealityIntegrators.rk4(SpatialCore.safeClone(s), 0.1),
    /Unstable timestep\/stiffness combination/i,
    'Direct rk4 must reject dt=0.1 with omega=223.6 rad/s'
  );

  // Calling step with substepping disabled must explicitly fail
  assert.throws(
    () => RealityIntegrators.step(SpatialCore.safeClone(s), 0.1, { method: 'yoshida4', substepping: false }),
    /Unstable timestep\/stiffness combination/i,
    'Calling step with substepping: false must fail explicitly'
  );

  // Calling step with automatic substepping must succeed and keep trajectory strictly bounded
  const sStepped = SpatialCore.safeClone(s);
  RealityIntegrators.step(sStepped, 0.1, { method: 'yoshida4' });
  const x = sStepped.bodies[1].p[0];
  const v = sStepped.bodies[1].v[0];
  assert.ok(Math.abs(x) <= 1.05, `Substepped oscillator position must remain bounded <= 1.05m, got ${x}`);
  assert.ok(Math.abs(v) <= 250, `Substepped velocity must remain bounded <= 250 m/s, got ${v}`);
}

// 13. FALSIFICATION: Account for damping in Richardson extrapolation and verify exact analytical decay
{
  // Anchor at [0,0,0], free mass m=1.0 at [1,0,0], v=[1,0,0], spring k=0, damping c=2.0
  const decayState = {
    gravity: 0,
    bounce: 1,
    bodies: [
      { id: 'anchor', p: [0, 0, 0], v: [0, 0, 0], m: 1.0, r: 0.2, fixed: true, color: '#dfb36f' },
      { id: 'mass', p: [1, 0, 0], v: [1, 0, 0], m: 1.0, r: 0.3, fixed: false, color: '#75e4c1' }
    ],
    springs: [
      { a: 0, b: 1, length: 1, k: 0, damping: 2 }
    ]
  };

  const dt = 0.01;
  const exactV = Math.exp(-2 * dt); // e^(-0.02) ~ 0.98019867

  // Case A: Yoshida on damped system drops to order 1 convergence
  const halvingYoshida = RealityIntegrators.stepHalving(decayState, dt, { method: 'yoshida4' });
  assert.equal(halvingYoshida.order, 1, 'Yoshida on damped system must select order 1 for Richardson extrapolation');
  const fineV = halvingYoshida.state.bodies[1].v[0];
  const trueError = Math.abs(fineV - exactV);
  // Reported error must match true truncation error within 20%
  assert.ok(
    Math.abs(halvingYoshida.error - trueError) / trueError < 0.2,
    `Reported error ${halvingYoshida.error} must agree with true truncation error ${trueError}`
  );

  // Case B: Damped system routed to RK4 achieves 4th-order accuracy
  const halvingRK4 = RealityIntegrators.stepHalving(decayState, dt, { method: 'yoshida4', routeDampedToRK4: true });
  assert.equal(halvingRK4.order, 4, 'Routed damped system to RK4 must have order 4');
  const fineVRK4 = halvingRK4.state.bodies[1].v[0];
  const trueErrorRK4 = Math.abs(fineVRK4 - exactV);
  assert.ok(trueErrorRK4 < 1e-11, `RK4 true error must be < 1e-11, got ${trueErrorRK4}`);
  assert.ok(halvingRK4.error < 1e-11, `RK4 reported error must be < 1e-11, got ${halvingRK4.error}`);

  // Successive halving convergence test integrating to 0.1 s:
  function runDecayToT(T, h) {
    const s = {
      gravity: 0,
      bounce: 1,
      bodies: [
        { id: 'anchor', p: [0, 0, 0], v: [0, 0, 0], m: 1.0, r: 0.2, fixed: true, color: '#dfb36f' },
        { id: 'mass', p: [1, 0, 0], v: [1, 0, 0], m: 1.0, r: 0.3, fixed: false, color: '#75e4c1' }
      ],
      springs: [
        { a: 0, b: 1, length: 1, k: 0, damping: 2 }
      ]
    };
    const steps = Math.round(T / h);
    for (let i = 0; i < steps; i++) {
      RealityIntegrators.yoshida4(s, h, { strictStability: false });
    }
    return Math.abs(s.bodies[1].v[0] - Math.exp(-2 * T));
  }

  const errH01 = runDecayToT(0.1, 0.01);
  const errH005 = runDecayToT(0.1, 0.005);
  const ratio = errH01 / errH005;
  // For order 1 global error, ratio err(2h)/err(h) approaches 2 (between 1.8 and 2.1)
  assert.ok(ratio >= 1.8 && ratio <= 2.1, `Damped Yoshida global error ratio must approach 2 (order 1), got ${ratio.toFixed(3)}`);
}

// 14. FALSIFICATION: Method-aware Yoshida4 stability limit rejects omega*dt = 1.8
{
  const s = SpatialCore.preset('oscillator');
  s.springs[0].k = 324; // omega = 18 rad/s -> omega*dt = 1.8 at dt=0.1 (> 1.4 limit for yoshida4, < 2.0)
  s.bodies[1].m = 1.0;

  assert.throws(
    () => RealityIntegrators.yoshida4(SpatialCore.safeClone(s), 0.1),
    /Unstable timestep\/stiffness combination/i,
    'Direct yoshida4 must reject omega*dt = 1.8 (> 1.4 stability limit)'
  );

  const sSub = SpatialCore.safeClone(s);
  for (let i = 0; i < 20; i++) {
    RealityIntegrators.step(sSub, 0.1, { method: 'yoshida4' });
  }
  assert.ok(Math.abs(sSub.bodies[1].p[0]) <= 1.05, `Substepped yoshida4 must remain bounded <= 1.05m, got ${sSub.bodies[1].p[0]}`);
  assert.ok(Math.abs(sSub.bodies[1].v[0]) <= 20, `Substepped yoshida4 velocity must remain bounded <= 20 m/s, got ${sSub.bodies[1].v[0]}`);
}

// 15. FALSIFICATION: Gershgorin Courant bound covers coupled two free equal masses
{
  const twoFree = {
    gravity: 0,
    bounce: 1,
    bodies: [
      { id: 'a', p: [-0.5, 0, 0], v: [0, 0, 0], m: 0.01, r: 0.1, fixed: false },
      { id: 'b', p: [0.5, 0, 0], v: [0, 0, 0], m: 0.01, r: 0.1, fixed: false }
    ],
    springs: [{ a: 0, b: 1, length: 0.5, k: 500, damping: 0 }]
  };
  const expectedMinRate = Math.sqrt((2 * 500) / 0.01) * 0.005; // ~1.5811
  const computedRate = RealityIntegrators.computeCourantRate(twoFree, 0.005);
  assert.ok(computedRate >= expectedMinRate - 1e-9, `Coupled two-body Courant rate ${computedRate} must be >= ${expectedMinRate}`);
  assert.throws(
    () => RealityIntegrators.yoshida4(SpatialCore.safeClone(twoFree), 0.005),
    /Unstable timestep\/stiffness combination/i,
    'Direct yoshida4 must reject coupled two-free-body omega*dt ~ 1.581'
  );
}

// 16. FALSIFICATION: Extreme stiffness exceeding maxSubsteps fails explicitly instead of exploding
{
  const extreme = SpatialCore.preset('oscillator');
  extreme.springs[0].k = 20000;
  extreme.bodies[1].m = 0.001; // omega ~ 4472 rad/s, dt=0.1 -> rate ~ 447.2 (> 256 * 1.4 = 358.4)

  assert.throws(
    () => RealityIntegrators.step(SpatialCore.safeClone(extreme), 0.1, { method: 'yoshida4' }),
    /Unstable timestep\/stiffness combination/i,
    'Extreme stiffness exceeding default maxSubsteps (256) must fail explicitly'
  );

  const moderateExtreme = SpatialCore.preset('oscillator');
  moderateExtreme.springs[0].k = 5000;
  moderateExtreme.bodies[1].m = 0.001; // rate ~ 223.6 (> 64 * 1.4 = 89.6)
  assert.throws(
    () => RealityIntegrators.step(SpatialCore.safeClone(moderateExtreme), 0.1, { method: 'yoshida4', maxSubsteps: 64 }),
    /Unstable timestep\/stiffness combination/i,
    'Stiffness exceeding explicit maxSubsteps (64) must fail explicitly'
  );
}

// 17. FALSIFICATION: adaptiveStep uses resolved damping order (1 for Yoshida4, 4 when routed to RK4)
{
  const decay = {
    gravity: 0,
    bounce: 1,
    bodies: [
      { id: 'a', p: [0, 0, 0], v: [0, 0, 0], m: 1.0, r: 0.2, fixed: true },
      { id: 'b', p: [1, 0, 0], v: [1, 0, 0], m: 1.0, r: 0.3, fixed: false }
    ],
    springs: [{ a: 0, b: 1, length: 1.0, k: 0, damping: 2.0 }]
  };
  const exact = Math.exp(-0.2);

  // Order-1 local error scales as O(h^2), so global error O(h) scales as O(sqrt(tol)) ~ 3.162x per 10x tol
  const sYoshida5 = SpatialCore.safeClone(decay);
  RealityIntegrators.adaptiveStep(sYoshida5, 0.1, { method: 'yoshida4', tolerance: 1e-5 });
  const errYoshida5 = Math.abs(sYoshida5.bodies[1].v[0] - exact);
  assert.ok(errYoshida5 < 4e-4, `Damped adaptiveStep with yoshida4 (tol=1e-5) must stay within 4e-4 (was 1.086e-3 before fix), got ${errYoshida5}`);

  const sYoshida6 = SpatialCore.safeClone(decay);
  RealityIntegrators.adaptiveStep(sYoshida6, 0.1, { method: 'yoshida4', tolerance: 1e-6 });
  const errYoshida6 = Math.abs(sYoshida6.bodies[1].v[0] - exact);
  assert.ok(errYoshida6 < 1.5e-4, `Damped adaptiveStep with yoshida4 (tol=1e-6) must stay within 1.5e-4, got ${errYoshida6}`);
  const tolRatio = errYoshida5 / errYoshida6;
  assert.ok(tolRatio >= 2.5 && tolRatio <= 3.8, `Order-1 adaptive error ratio for 10x tighter tol should approach sqrt(10) ~ 3.16, got ${tolRatio.toFixed(3)}`);

  const sRK4 = SpatialCore.safeClone(decay);
  RealityIntegrators.adaptiveStep(sRK4, 0.1, { method: 'yoshida4', routeDampedToRK4: true, tolerance: 1e-5 });
  const errRK4 = Math.abs(sRK4.bodies[1].v[0] - exact);
  assert.ok(errRK4 < 1e-8, `Damped adaptiveStep routed to RK4 (tol=1e-5, initial h=1/120) must stay within 1e-8 of exact decay, got ${errRK4}`);
}

console.log('Passed all 17 Reality numerical integrators & error curves falsification checks.');

// 18. FALSIFICATION (AUD-PR35-002): state.G potential energy & body.drag damping/Courant/stepHalving parity
{
  // A. Eccentric Kepler 2-body orbit (e = 0.5)
  const keplerBefore = {
    gravity: 0,
    G: 1.0,
    bodies: [
      { id: 'p1', p: [-0.1, 0, 0], v: [0, -0.1, 0], m: 100.0, fixed: false },
      { id: 'p2', p: [9.9, 0, 0], v: [0, 3.8, 0], m: 1.0, fixed: false }
    ],
    springs: []
  };
  const keplerAfter = SpatialCore.safeClone(keplerBefore);
  for (let i = 0; i < 400; i++) {
    RealityIntegrators.yoshida4(keplerAfter, 0.005, { damping: false });
  }
  const keplerAudit = RealityIntegrators.workEnergyAudit(keplerBefore, keplerAfter);
  assert.ok(keplerAudit.initialEnergy.total < 0, 'Bound eccentric Kepler orbit must have negative total energy');
  assert.ok(
    keplerAudit.relativeEnergyDrift >= 0 && keplerAudit.relativeEnergyDrift < 1e-4,
    `Eccentric Kepler workEnergyAudit drift must be in [0, 1e-4), got ${keplerAudit.relativeEnergyDrift}`
  );

  // B. Quadratic body.drag without springs must report hasDamping=true, isDissipative=true, and stepHalving order=1
  const dragState = {
    gravity: 0,
    bodies: [
      { id: 'proj', p: [0, 0, 0], v: [0, -10, 0], m: 2.0, drag: 0.5, fixed: false }
    ],
    springs: []
  };
  const dragAfter = SpatialCore.safeClone(dragState);
  for (let i = 0; i < 50; i++) {
    RealityIntegrators.rk4(dragAfter, 0.01);
  }
  const dragAudit = RealityIntegrators.workEnergyAudit(dragState, dragAfter);
  assert.equal(dragAudit.hasDamping, true, 'workEnergyAudit must detect body.drag as damping');
  assert.equal(dragAudit.isDissipative, true, 'Quadratic drag must strictly dissipate energy');
  assert.ok(dragAudit.deltaEnergy < -1.0, `Expected significant drag energy loss, got ${dragAudit.deltaEnergy}`);

  const dragHalving = RealityIntegrators.stepHalving(dragState, 0.01, { method: 'verlet' });
  assert.equal(dragHalving.order, 1, 'stepHalving with body.drag > 0 and verlet must resolve order === 1');

  // C. Stiff quadratic drag must raise Courant rate and fail direct unstable step
  const stiffDrag = {
    gravity: 0,
    bodies: [
      { id: 'fast', p: [0, 0, 0], v: [0, -50, 0], m: 0.1, drag: 1.0, fixed: false }
    ],
    springs: []
  };
  const dragRate = RealityIntegrators.computeCourantRate(stiffDrag, 0.01);
  assert.ok(dragRate >= 5.0, `Expected stiff drag Courant rate >= 5.0, got ${dragRate}`);
  assert.throws(
    () => RealityIntegrators.yoshida4(stiffDrag, 0.01),
    /Unstable timestep\/stiffness combination/i,
    'Direct yoshida4 must reject unstable quadratic drag Courant rate'
  );
}

console.log('Passed test 18 (AUD-PR35-002 G/drag parity checks).');

// Test 19: ARB-PR37-002 Plummer softeningSq parity between computeAccelerations, step integrators, and workEnergyAudit
{
  const mkSoftOrbit = () => ({
    gravity: 0,
    G: 4,
    bodies: [
      { id: 'star', p: [0, 0, 0], v: [0, 0, 0], m: 15, fixed: true },
      { id: 'probe', p: [0.3, 0, 0], v: [0, 10, 0], m: 1, fixed: false }
    ],
    springs: []
  });
  const s0 = mkSoftOrbit();
  const s1 = JSON.parse(JSON.stringify(s0));
  const softSq = 0.01;
  const aSoft = RealityIntegrators.computeAccelerations(s0, { softeningSq: softSq });
  const aUnsoft = RealityIntegrators.computeAccelerations(s0);
  const expectedAx = 4 * 15 * 0.3 / Math.pow(0.09 + softSq, 1.5);
  assert.ok(Math.abs(aSoft[1][0] - (-expectedAx)) < 1e-10, `softeningSq=0.01 must match Plummer force ${-expectedAx}, got ${aSoft[1][0]}`);
  assert.ok(Math.abs(aSoft[1][0]) < Math.abs(aUnsoft[1][0]), 'Softened force must be strictly smaller in magnitude than unsoftened');
  for (let i = 0; i < 200; i++) {
    RealityIntegrators.yoshida4(s1, 1 / 480, { softeningSq: softSq });
  }
  const auditSoft = RealityIntegrators.workEnergyAudit(s0, s1, { softeningSq: softSq });
  assert.ok(
    auditSoft.relativeEnergyDrift < 1e-5,
    `Softened Yoshida-4 orbit must conserve Plummer Hamiltonian (< 1e-5), got ${auditSoft.relativeEnergyDrift.toExponential(3)}`
  );
  console.log('Passed test 19 (ARB-PR37-002 softeningSq force/energy parity).');
}

// Test 20: AUD-PR37-R3-002 stiff lightly-damped oscillator RK4 4th-order damping-work quadrature (< 0.1% error)
{
  const s0 = {
    gravity: 0,
    G: 0,
    bodies: [
      { id: 'a', p: [0, 0, 0], v: [0, 0, 0], m: 1, fixed: true },
      { id: 'b', p: [2, 0, 0], v: [0, 0, 0], m: 1, fixed: false }
    ],
    springs: [{ a: 0, b: 1, length: 1, k: 10000, damping: 0.5 }]
  };
  const s1 = JSON.parse(JSON.stringify(s0));
  let wTotal = 0;
  for (let i = 0; i < 600; i++) {
    const m = { stepDampingWork: 0 };
    RealityIntegrators.step(s1, 1 / 240, { method: 'rk4', outMetrics: m });
    wTotal += m.stepDampingWork;
  }
  const audit = RealityIntegrators.workEnergyAudit(s0, s1);
  const relErr = Math.abs(wTotal - audit.deltaEnergy) / Math.abs(audit.deltaEnergy);
  assert.ok(
    relErr < 1e-3,
    `Stiff lightly-damped RK4 damping-work quadrature error ${(relErr * 100).toFixed(4)}% must be < 0.1% (w=${wTotal}, dE=${audit.deltaEnergy})`
  );
  console.log('Passed test 20 (AUD-PR37-R3-002 stiff RK4 4th-order quadrature).');
}

// Test 21: ARB-PR37-R3-N01 stepHalving & adaptiveStep isolate outMetrics from coarse and rejected trials
{
  const s0 = {
    gravity: 0,
    G: 0,
    bodies: [
      { id: 'a', p: [0, 0, 0], v: [0, 0, 0], m: 1, fixed: true },
      { id: 'b', p: [2, 0, 0], v: [1, 0, 0], m: 1, fixed: false }
    ],
    springs: [{ a: 0, b: 1, length: 2, k: 0, damping: 20 }]
  };
  const mHalve = { stepDampingWork: 0 };
  const hRes = RealityIntegrators.stepHalving(s0, 1 / 240, { method: 'rk4', outMetrics: mHalve });
  const dEHalve = RealityIntegrators.workEnergyAudit(s0, hRes.state).deltaEnergy;
  assert.ok(
    Math.abs(mHalve.stepDampingWork - dEHalve) / Math.abs(dEHalve) < 1e-3,
    `stepHalving must report fine-only stepDampingWork (got ${mHalve.stepDampingWork}, expected ~${dEHalve}, NOT 2x coarse+fine)`
  );

  const sAdapt = JSON.parse(JSON.stringify(s0));
  const mAdapt = { stepDampingWork: 0 };
  RealityIntegrators.adaptiveStep(sAdapt, 1 / 60, { method: 'rk4', tolerance: 1e-8, outMetrics: mAdapt });
  const dEAdapt = RealityIntegrators.workEnergyAudit(s0, sAdapt).deltaEnergy;
  assert.ok(
    mAdapt.rejectedSteps > 0,
    `adaptiveStep with tolerance=1e-8 must exercise rejection branch (rejectedSteps=${mAdapt.rejectedSteps})`
  );
  assert.ok(
    Math.abs(mAdapt.stepDampingWork - dEAdapt) / Math.abs(dEAdapt) < 1e-3,
    `adaptiveStep must accumulate accepted-only stepDampingWork (got ${mAdapt.stepDampingWork}, expected ~${dEAdapt})`
  );
  console.log('Passed test 21 (ARB-PR37-R3-N01 stepHalving/adaptiveStep outMetrics isolation).');
}

// Test 22: SCI-R7-01 workEnergyAudit classifies external fluid drag as non-isolated and omitted gravity as isolated
{
  // Case A: gravity: 0 with external fluid drag (b.drag > 0) is NOT isolated
  const sDrag0 = {
    gravity: 0,
    G: 0,
    bodies: [
      { id: 'a', p: [0, 0, 0], v: [2, 0, 0], m: 1, fixed: false, drag: 0.5 }
    ],
    springs: []
  };
  const sDrag1 = JSON.parse(JSON.stringify(sDrag0));
  RealityIntegrators.step(sDrag1, 1 / 120, { method: 'rk4' });
  const dragAudit = RealityIntegrators.workEnergyAudit(sDrag0, sDrag1);
  assert.equal(dragAudit.isIsolated, false, 'SCI-R7-01: Body with external fluid drag > 0 must NOT be classified as isolated');
  assert.equal(dragAudit.momentumConserved, null, 'SCI-R7-01: Non-isolated drag system must report momentumConserved === null');

  // Case B: omitted gravity (undefined, defaults to 0) with free bodies + internal damped spring (no drag) IS isolated
  const sOmit0 = {
    G: 0,
    bodies: [
      { id: 'a', p: [-1, 0, 0], v: [1, 0, 0], m: 1, fixed: false },
      { id: 'b', p: [1, 0, 0], v: [-1, 0, 0], m: 1, fixed: false }
    ],
    springs: [{ a: 0, b: 1, length: 1.5, k: 20, damping: 0.5 }]
  };
  const sOmit1 = JSON.parse(JSON.stringify(sOmit0));
  RealityIntegrators.step(sOmit1, 1 / 120, { method: 'rk4' });
  const omitAudit = RealityIntegrators.workEnergyAudit(sOmit0, sOmit1);
  assert.equal(omitAudit.isIsolated, true, 'SCI-R7-01: Omitted gravity with free bodies and internal spring (no drag) must be isolated');
  assert.equal(omitAudit.momentumConserved, true, 'SCI-R7-01: Isolated system with omitted gravity must conserve linear momentum');
  console.log('Passed test 22 (SCI-R7-01 workEnergyAudit drag & omitted-gravity isolation).');
}

// Test 23: SCI-R13-04 falsification — workEnergyAudit treats non-finite gravity (NaN) consistently as 0 (matching computeAccelerations)
{
  const sNan0 = {
    gravity: NaN,
    G: 0,
    bodies: [
      { id: 'a', p: [0, 1, 0], v: [1, 0, 0], m: 2, fixed: false }
    ],
    springs: []
  };
  const sNan1 = JSON.parse(JSON.stringify(sNan0));
  sNan1.gravity = NaN;
  RealityIntegrators.step(sNan1, 1 / 120, { method: 'rk4' });
  const a = RealityIntegrators.workEnergyAudit(sNan0, sNan1);
  assert.ok(Number.isFinite(a.initialEnergy.total), `SCI-R13-04: initialEnergy.total must be finite for gravity: NaN (got ${a.initialEnergy.total})`);
  assert.ok(Number.isFinite(a.finalEnergy.total), `SCI-R13-04: finalEnergy.total must be finite for gravity: NaN (got ${a.finalEnergy.total})`);
  assert.ok(Number.isFinite(a.deltaEnergy), `SCI-R13-04: deltaEnergy must be finite for gravity: NaN (got ${a.deltaEnergy})`);
  assert.equal(a.isIsolated, true, 'SCI-R13-04: gravity: NaN treated as 0 must be isolated when bodies are free and undragged');
  console.log('Passed test 23 (SCI-R13-04 workEnergyAudit finite gravity NaN parity).');
}
