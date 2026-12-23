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

console.log('Passed all 11 Reality numerical integrators & error curves falsification checks.');
