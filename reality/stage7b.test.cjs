'use strict';

/**
 * Zephyr Reality — HD-2026-12-25-06 Stage 7B Deterministic Falsification Suite
 *
 * Covers P2/P3 remediation defects:
 * - SYS-049: Multi-plane warm-start key collision, dt<=0.1 & finite guards, iterations option
 * - SYS-050: Negative e0.total drift sign, minDt toleranceExceeded flag, unfabricated rkErrorCurves,
 *            consistent routeDampedToRK4 across RealityIntegrators & RealityRotation
 * - SYS-051: RealityRotation.step dt>0 guard, full 3x3 symmetric spectral bound, MAX_ANGULAR_SPEED in Verlet/RK4
 * - SYS-052: Revolute joint localAxisB storage & angular Baumgarte axis-alignment stabilization
 * - SYS-053: parseCompoundUnit('1/s') inverse units & unified sqrt even-integer exponent policy
 * - SYS-054: Sweep timeout vs cancelled distinction; ghost.js Courant substepping & overlap projection delta-Ug
 * - SYS-062: µA alias, MAX_TOKENS on [unit] tokens, stale '240 Hz substepped' copy in reality/index.html
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RealityContacts = require('./contacts.js');
const RealityRotation = require('./rotation.js');
const RealityIntegrators = require('./integrators.js');
const RealityExpressions = require('./expressions.js');
const RealityGhost = require('./ghost.js');
const RealitySweeps = require('./sweep.js');

// ---------------------------------------------------------------------------
// SYS-049: Multi-plane warm-start keys, dt<=0.1 & finite guards
// ---------------------------------------------------------------------------

test('SYS-049: multi-plane contacts preserve distinct warm-start cache keys without collision', () => {
  const sphere = RealityContacts.createColliderBody({
    id: 'multi_s',
    shape: { type: 'sphere', radius: 0.5 },
    p: [0.4, 0.4, 0],
    v: [-1, -2, 0],
    m: 1.0,
    restitution: 0.2,
    friction: 0.3
  });
  const box = RealityContacts.createColliderBody({
    id: 'multi_b',
    shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] },
    p: [0.4, 0.4, 0],
    v: [-1, -2, 0],
    m: 1.0,
    restitution: 0.2,
    friction: 0.3
  });
  const planes = [
    { normal: [0, 1, 0], offset: 0 },
    { normal: [1, 0, 0], offset: 0 }
  ];

  const sphereScene = { bodies: [sphere], planes, joints: [], gravity: [0, -9.81, 0] };
  RealityContacts.stepRigidScene(sphereScene, 1 / 120, { iterations: 15, warmStarting: true });
  assert.ok(sphereScene._lastContacts.length >= 2, 'Sphere must contact both planes');
  const sphereIds = new Set(sphereScene._lastContacts.map(c => c.id));
  assert.equal(sphereIds.size, sphereScene._lastContacts.length, 'Multi-plane sphere contact IDs must be unique');
  assert.equal(sphereScene._warmMap.size, sphereScene._lastContacts.length, 'Warm-start map must retain distinct entry per plane contact');

  const boxScene = { bodies: [box], planes, joints: [], gravity: [0, -9.81, 0] };
  RealityContacts.stepRigidScene(boxScene, 1 / 120, { iterations: 15, warmStarting: true });
  assert.ok(boxScene._lastContacts.length >= 8, 'Box must generate contacts across both planes');
  const boxIds = new Set(boxScene._lastContacts.map(c => c.id));
  assert.equal(boxIds.size, boxScene._lastContacts.length, 'Multi-plane box contact IDs must be unique');
  assert.equal(boxScene._warmMap.size, boxScene._lastContacts.length, 'Warm-start map must retain distinct entry per box-plane contact');
});

test('SYS-049: stepRigidScene rejects dt > 0.1 and non-finite body state', () => {
  const sphere = RealityContacts.createColliderBody({
    id: 'guard_s',
    shape: { type: 'sphere', radius: 0.5 },
    p: [0, 2, 0],
    v: [0, 0, 0],
    m: 1.0
  });
  const scene = { bodies: [sphere], planes: [], joints: [], gravity: [0, -9.81, 0] };

  assert.throws(
    () => RealityContacts.stepRigidScene(scene, 10),
    /0\.1|positive finite/i,
    'dt = 10 must throw'
  );
  assert.deepEqual(sphere.p, [0, 2, 0], 'Rejected dt=10 must leave position untouched');

  assert.throws(
    () => RealityContacts.stepRigidScene(scene, 0.2),
    /0\.1|positive finite/i,
    'dt = 0.2 must throw'
  );

  // Non-finite state guard
  sphere.v = [NaN, 0, 0];
  assert.throws(
    () => RealityContacts.stepRigidScene(scene, 1 / 120),
    /non-finite|Numerical instability/i,
    'NaN body velocity must throw'
  );
});

// ---------------------------------------------------------------------------
// SYS-050: negative e0.total drift, minDt flag, rkErrorCurves, routeDampedToRK4
// ---------------------------------------------------------------------------

test('SYS-050: negative e0.total yields non-negative relativeEnergyDrift', () => {
  const before = {
    gravity: 0,
    G: 1.0,
    bodies: [
      { id: 'star', p: [0, 0, 0], v: [0, 0, 0], m: 100.0, fixed: false },
      { id: 'planet', p: [5, 0, 0], v: [0, 4.0, 0], m: 1.0, fixed: false }
    ],
    springs: []
  };
  const after = RealityIntegrators.safeClone(before);
  RealityIntegrators.semiImplicitEuler(after, 0.05, { damping: false });
  const audit = RealityIntegrators.workEnergyAudit(before, after);
  assert.ok(audit.initialEnergy.total < 0, `Expected negative total energy, got ${audit.initialEnergy.total}`);
  assert.ok(audit.deltaEnergy !== 0, 'Expected non-zero energy delta for Euler step');
  assert.ok(audit.relativeEnergyDrift > 0, `relativeEnergyDrift must be > 0 when e0.total < 0, got ${audit.relativeEnergyDrift}`);
});

test('SYS-050: adaptiveStep flags toleranceExceeded when minDt prevents reaching tolerance', () => {
  const s = {
    gravity: 0,
    G: 0,
    bodies: [
      { id: 'a', p: [0, 0, 0], v: [0, 0, 0], m: 1.0, fixed: true },
      { id: 'b', p: [2, 0, 0], v: [0, 0, 0], m: 1.0, fixed: false }
    ],
    springs: [{ a: 0, b: 1, length: 1.0, k: 200, damping: 0 }]
  };
  const metrics = { stepDampingWork: 0 };
  RealityIntegrators.adaptiveStep(s, 0.01, {
    method: 'verlet',
    tolerance: 1e-12,
    minDt: 0.005,
    outMetrics: metrics
  });
  assert.equal(metrics.toleranceExceeded, true, 'minDt acceptance with err > tol must set toleranceExceeded=true');
  assert.equal(metrics.converged, false, 'minDt acceptance with err > tol must set converged=false');
  assert.ok(metrics.maxExceededError > 1e-12, 'maxExceededError must exceed requested tolerance');
});

test('SYS-050: rkErrorCurves never fabricates ratios on degenerate diff23 === 0', () => {
  const curves = RealityIntegrators.rkErrorCurves({ x0: 0, v0: 0 });
  for (const key of ['order2', 'order4Yoshida', 'order4RK4']) {
    const entry = curves.stepHalving[key];
    assert.equal(entry.ratio, null, `${key} ratio must be null (not fabricated) when diff23 === 0`);
    assert.equal(entry.verified, false, `${key} verified must be false when diff23 === 0`);
  }
});

test('SYS-050: routeDampedToRK4 default policy is consistent across Integrators and Rotation', () => {
  const dampedState = {
    gravity: 0,
    G: 0,
    bodies: [
      { id: 'a', p: [0, 0, 0], v: [0, 0, 0], m: 1.0, fixed: true },
      { id: 'b', p: [1, 0, 0], v: [1, 0, 0], m: 1.0, fixed: false }
    ],
    springs: [{ a: 0, b: 1, length: 1.0, k: 0, damping: 2.0 }]
  };
  const dampedBody = RealityRotation.createRigidBody({
    principalMoments: [2, 2, 2],
    omega: [10, 0, 0],
    damping: 0.5
  });

  // Omitted method: BOTH auto-route damped systems to RK4 (order 4)
  const riAuto = RealityIntegrators.stepHalving(dampedState, 0.01);
  const rrAuto = RealityRotation.stepHalving(dampedBody, 0.01);
  assert.equal(riAuto.method, 'rk4', 'Integrators default damped method must route to rk4');
  assert.equal(riAuto.order, 4);
  assert.equal(rrAuto.method, 'rk4', 'Rotation default damped method must route to rk4');
  assert.equal(rrAuto.order, 4);

  // Explicit symplectic method without routeDampedToRK4: BOTH honor explicit method with order 1
  const riExplicit = RealityIntegrators.stepHalving(dampedState, 0.01, { method: 'yoshida4' });
  const rrExplicit = RealityRotation.stepHalving(dampedBody, 0.01, { method: 'yoshida4' });
  assert.equal(riExplicit.method, 'yoshida4', 'Integrators must honor explicit yoshida4');
  assert.equal(riExplicit.order, 1);
  assert.equal(rrExplicit.method, 'yoshida4', 'Rotation must honor explicit yoshida4');
  assert.equal(rrExplicit.order, 1);

  // Explicit routeDampedToRK4: true overrides explicit method in BOTH
  const riOptIn = RealityIntegrators.stepHalving(dampedState, 0.01, { method: 'yoshida4', routeDampedToRK4: true });
  const rrOptIn = RealityRotation.stepHalving(dampedBody, 0.01, { method: 'yoshida4', routeDampedToRK4: true });
  assert.equal(riOptIn.method, 'rk4');
  assert.equal(rrOptIn.method, 'rk4');
});

// ---------------------------------------------------------------------------
// SYS-051: Rotation dt>0 guard, non-diagonal invI spectral bound, RK4 speed guard
// ---------------------------------------------------------------------------

test('SYS-051: RealityRotation.step rejects non-positive/non-finite dt', () => {
  const b = RealityRotation.createRigidBody({ principalMoments: [1, 1, 1], omega: [1, 0, 0] });
  for (const badDt of [-0.01, 0, NaN, Infinity]) {
    assert.throws(
      () => RealityRotation.step({ bodies: [b] }, badDt),
      /positive finite/i,
      `RealityRotation.step must reject dt=${badDt}`
    );
  }
});

test('SYS-051: RealityRotation.step accounts for off-diagonal SPD invI_body eigenvalues', () => {
  // Principal moments [0.002, 0.01, 0.01] rotated 45 deg around Z -> invI_body has diag 300, off-diag 200, lambda_max = 500
  const I_body = [
    0.006, -0.004, 0,
    -0.004, 0.006, 0,
    0, 0, 0.01
  ];
  const b = RealityRotation.createRigidBody({
    I_body,
    omega: [0.1, 0, 0],
    damping: 10
  });
  // Verify off-diagonal invI_body exists and diagonal max < true lambda_max
  assert.ok(Math.abs(b.invI_body[1]) > 150, `Expected strong off-diagonal invI_body, got ${b.invI_body[1]}`);
  const maxDiag = Math.max(b.invI_body[0], b.invI_body[4], b.invI_body[8]);
  assert.ok(maxDiag < 350, `Diagonal max should be ~300 (< true lambda_max 500), got ${maxDiag}`);

  // With damping=10, dt=0.1: diag bound gives ceil(10*300*0.1/0.5)=600 <= 800,
  // while true spectral bound gives ceil(10*500*0.1/0.5)=1000 > 800.
  assert.throws(
    () => RealityRotation.step({ bodies: [b] }, 0.1, { maxSubsteps: 800 }),
    /exceeding maximum limit/i,
    'Non-diagonal SPD inertia with lambda_max=500 must require >800 substeps (diag bound underestimated at 600)'
  );
});

test('SYS-051: stepRK4 and stepVerlet enforce MAX_ANGULAR_SPEED on initial and post-step omega', () => {
  const fastBody = RealityRotation.createRigidBody({ principalMoments: [1, 1, 1], omega: [0, 600, 0] });
  assert.throws(
    () => RealityRotation.stepRK4(fastBody, 0.01),
    /exceeds limit/i,
    'stepRK4 must reject initial omega exceeding MAX_ANGULAR_SPEED'
  );

  // Body starts under limit (490 rad/s) but torque pushes omega_new above 500 rad/s
  const accelBodyR = RealityRotation.createRigidBody({ principalMoments: [1, 1, 1], omega: [0, 490, 0] });
  assert.throws(
    () => RealityRotation.stepRK4(accelBodyR, 0.1, () => [0, 200, 0]),
    /exceeds limit/i,
    'stepRK4 must reject post-step omega exceeding MAX_ANGULAR_SPEED'
  );
  assert.equal(accelBodyR.omega[1], 490, 'Rejected stepRK4 must not mutate body omega');

  const accelBodyV = RealityRotation.createRigidBody({ principalMoments: [1, 1, 1], omega: [0, 490, 0] });
  assert.throws(
    () => RealityRotation.stepVerlet(accelBodyV, 0.1, () => [0, 200, 0]),
    /exceeds limit/i,
    'stepVerlet must reject omega_new exceeding MAX_ANGULAR_SPEED'
  );
  assert.equal(accelBodyV.omega[1], 490, 'Rejected stepVerlet must not mutate body omega');
});

// ---------------------------------------------------------------------------
// SYS-052: Revolute joint localAxisB & angular Baumgarte drift stabilization
// ---------------------------------------------------------------------------

test('SYS-052: revolute joint stores localAxisB and bounds hinge-axis orientation drift over 1000 steps', () => {
  const anchor = RealityContacts.createColliderBody({
    id: 'hinge_anchor',
    fixed: true,
    p: [0, 0, 0],
    shape: { type: 'sphere', radius: 0.05 }
  });
  const arm = RealityContacts.createColliderBody({
    id: 'hinge_arm',
    m: 1.0,
    p: [0, -1, 0],
    q: RealityContacts.Quaternion.fromAxisAngle([1, 0, 0], 0.15), // slight initial tilt
    omega: [2.0, 1.5, 1.0],
    shape: { type: 'box', halfExtents: [0.2, 1.0, 0.2] }
  });
  const joint = RealityContacts.createRevoluteJoint(anchor, arm, {
    localAnchorA: [0, 0, 0],
    localAnchorB: [0, 1, 0],
    localAxisA: [0, 0, 1]
  });
  assert.ok(Array.isArray(joint.localAxisB) && joint.localAxisB.length === 3, 'Revolute joint must store localAxisB');

  // Construct an aligned joint with localAxisB === [0,0,1], then perturb arm with tilt + transverse impulse
  const arm2 = RealityContacts.createColliderBody({
    id: 'hinge_arm2',
    m: 1.0,
    p: [0, -1, 0],
    q: RealityContacts.Quaternion.fromAxisAngle([1, 0, 0], 0.15),
    omega: [2.0, 1.5, 1.0],
    shape: { type: 'box', halfExtents: [0.2, 1.0, 0.2] }
  });
  const joint2 = RealityContacts.createRevoluteJoint(anchor, arm2, {
    localAnchorA: [0, 0, 0],
    localAnchorB: [0, 1, 0],
    localAxisA: [0, 0, 1],
    localAxisB: [0, 0, 1]
  });
  const scene = {
    gravity: [0, -9.81, 0],
    bodies: [anchor, arm2],
    planes: [],
    joints: [joint2]
  };
  for (let i = 0; i < 1000; i++) {
    RealityContacts.stepRigidScene(scene, 1 / 120, { iterations: 20, baumgarte: 0.2 });
    if (i === 500) {
      // Apply a transverse angular perturbation mid-run
      arm2.omega = RealityContacts.Vec3.add(arm2.omega, [3.0, -2.0, 0]);
      const Iw = RealityContacts.Inertia.transformTensor(arm2.I_body, arm2.q);
      arm2.L = RealityContacts.Inertia.transformVector(Iw, arm2.omega);
    }
  }
  const axisA = RealityContacts.Quaternion.rotateVector(anchor.q, joint2.localAxisA);
  const axisB = RealityContacts.Quaternion.rotateVector(arm2.q, joint2.localAxisB);
  const dot = Math.max(-1, Math.min(1, RealityContacts.Vec3.dot(axisA, axisB)));
  const tiltRad = Math.acos(dot);
  assert.ok(tiltRad < 0.05, `Hinge axis tilt must remain stabilized (< 0.05 rad) after 1000 steps + transverse impulse, got ${tiltRad.toExponential(4)} rad`);
});

// ---------------------------------------------------------------------------
// SYS-053: Inverse compound units '1/s' & unified sqrt dimensional policy
// ---------------------------------------------------------------------------

test('SYS-053: parseCompoundUnit supports inverse units like 1/s, 1/ms, 1/s^2, 1/m', () => {
  const { parseCompoundUnit, parse, evaluate, dimsEqual, DIM_FREQUENCY } = RealityExpressions;
  const invS = parseCompoundUnit('1/s');
  assert.equal(invS.scale, 1.0);
  assert.ok(dimsEqual(invS.dimensions, DIM_FREQUENCY), '1/s must have frequency dimensions s^-1');

  const invMs = parseCompoundUnit('1/ms');
  assert.ok(Math.abs(invMs.scale - 1000) < 1e-9, `1/ms scale must be 1000, got ${invMs.scale}`);
  assert.ok(dimsEqual(invMs.dimensions, DIM_FREQUENCY));

  const invS2 = parseCompoundUnit('1/s^2');
  assert.equal(invS2.scale, 1.0);
  assert.equal(invS2.dimensions[2], -2);

  const invM = parseCompoundUnit('1/m');
  assert.equal(invM.scale, 1.0);
  assert.equal(invM.dimensions[1], -1);

  assert.equal(evaluate(parse('5[1/s]')), 5);
});

test('SYS-053: sqrt rejects fractional and odd integer exponents while allowing even integers', () => {
  const { parse, typeCheck, evaluate } = RealityExpressions;
  assert.equal(evaluate(parse('sqrt(9[m^2])')), 3);
  const okCheck = typeCheck(parse('sqrt(4[1/s^2])'), {});
  assert.equal(okCheck.valid, true);

  for (const expr of ['sqrt(2[m^0.5])', 'sqrt(2[m^2.5])', 'sqrt(2[m])', 'sqrt(2[1/s])']) {
    assert.throws(
      () => typeCheck(parse(expr), {}),
      /even dimension exponents/i,
      `${expr} must be rejected by sqrt dimensional check`
    );
  }
});

// ---------------------------------------------------------------------------
// SYS-054: Sweep timeout vs cancelled; ghost.js Courant substepping & delta-Ug
// ---------------------------------------------------------------------------

test('SYS-054: runParameterSweep distinguishes timeout status from user cancellation', async () => {
  const heavyScene = {
    gravity: 0,
    G: 0,
    bounce: 1,
    wall: false,
    bodies: [
      { id: 'a', x: 6, y: 4, vx: 0, vy: 0, m: 10, r: 0.2, fixed: true },
      { id: 'b', x: 8, y: 4, vx: 0, vy: 1, m: 1, r: 0.2, fixed: false }
    ],
    springs: [{ a: 'a', b: 'b', length: 2, k: 20, damping: 0.1 }]
  };

  const timeoutHandle = RealitySweeps.runParameterSweep(heavyScene, {
    parameter: 'spring.k',
    min: 10,
    max: 100,
    samples: 30,
    duration: 20
  }, { timeoutMs: 25 });

  let timeoutErr = null;
  try {
    await timeoutHandle.promise;
  } catch (err) {
    timeoutErr = err;
  }
  assert.ok(timeoutErr, 'Short-timeout sweep must reject');
  assert.match(timeoutErr.message, /timed out/i, `Timeout error message must say timed out, got: ${timeoutErr.message}`);
  assert.equal(timeoutErr.status, 'timeout', 'Timeout error must carry status="timeout"');
  assert.equal(timeoutHandle.getStatus(), 'timeout', 'Sweep handle getStatus() must return "timeout"');

  const cancelHandle = RealitySweeps.runParameterSweep(heavyScene, {
    parameter: 'spring.k',
    min: 10,
    max: 100,
    samples: 30,
    duration: 20
  }, { timeoutMs: 5000 });
  assert.equal(cancelHandle.cancel(), true);
  let cancelErr = null;
  try {
    await cancelHandle.promise;
  } catch (err) {
    cancelErr = err;
  }
  assert.ok(cancelErr, 'Cancelled sweep must reject');
  assert.match(cancelErr.message, /cancelled/i);
  assert.equal(cancelErr.status, 'cancelled', 'Cancel error must carry status="cancelled"');
  assert.equal(cancelHandle.getStatus(), 'cancelled', 'Sweep handle getStatus() must return "cancelled"');
});

test('SYS-054: ghost.js stepWithWorkEnergy applies Courant substepping on stiff springs', () => {
  const stiffScene = {
    gravity: 0,
    G: 0,
    bounce: 1,
    wall: false,
    bodies: [
      { id: 'anchor', x: 6, y: 4, vx: 0, vy: 0, m: 10, r: 0.2, fixed: true },
      { id: 'bob', x: 8.5, y: 4, vx: 0, vy: 0, m: 1, r: 0.2, fixed: false }
    ],
    springs: [{ a: 'anchor', b: 'bob', length: 2.0, k: 20000, damping: 0 }]
  };
  const e0 = RealityGhost.computeSceneEnergy(stiffScene).total;
  const res = RealityGhost.stepWithWorkEnergy(stiffScene, 1 / 60);
  assert.ok(res.substeps > 1, `Expected Courant substepping (substeps > 1) for k=20000, dt=1/60, got ${res.substeps}`);
  const e1 = RealityGhost.computeSceneEnergy(stiffScene).total;
  assert.ok(Number.isFinite(e1), 'Stiff scene must remain finite');
  assert.ok(Math.abs(e1 - e0) / e0 < 0.1, `Stiff scene energy must remain bounded, drift=${Math.abs(e1 - e0) / e0}`);
});

test('SYS-054: ghost.js stepWithWorkEnergy tracks collision overlap projection delta-Ug', () => {
  const scene = {
    gravity: 9.81,
    G: 0,
    bounce: 1.0,
    wall: true,
    bodies: [
      { id: 'ball', x: 6, y: 7.75, vx: 0, vy: 0, m: 2.0, r: 0.5, fixed: false }
    ],
    springs: []
  };
  const e0 = RealityGhost.computeSceneEnergy(scene).total;
  const res = RealityGhost.stepWithWorkEnergy(scene, 1 / 240);
  const e1 = RealityGhost.computeSceneEnergy(scene).total;
  assert.ok(typeof res.projectionDeltaUg === 'number' && res.projectionDeltaUg > 0, `Expected positive projectionDeltaUg when floor overlap lifts body, got ${res.projectionDeltaUg}`);
  assert.ok(Math.abs((e1 - res.stepDissipatedWork) - e0) < 0.05, `Balance must include projection delta-Ug (e0=${e0}, e1=${e1}, work=${res.stepDissipatedWork})`);
});

// ---------------------------------------------------------------------------
// SYS-062: µA alias, MAX_TOKENS on [unit] tokens, stale index.html copy
// ---------------------------------------------------------------------------

test('SYS-062: µA alias, MAX_TOKENS on UNIT tokens, and aligned reality/index.html caption', () => {
  const { parse, evaluate, typeCheck, dimsEqual, DIM_CURRENT } = RealityExpressions;
  const ast = parse('5[µA]');
  assert.ok(dimsEqual(typeCheck(ast, {}).dimensions, DIM_CURRENT), '5[µA] must have current dimensions');
  assert.ok(Math.abs(evaluate(ast) - 5e-6) < 1e-18, `5[µA] must evaluate to ~5e-6 A, got ${evaluate(ast)}`);
  assert.equal(evaluate(parse('5[µA]')), evaluate(parse('5[uA]')), 'µA and uA must match');

  // 520 unit tokens (1560 chars < MAX_EXPRESSION_LENGTH 4096) exceeds MAX_TOKENS (512)
  const unitFlood = '[m]'.repeat(520);
  assert.throws(
    () => parse(unitFlood),
    /exceeds maximum token count/i,
    'Oversized [unit] token stream must throw MAX_TOKENS error'
  );

  // Operator flood also bounded by MAX_TOKENS
  const opFlood = '('.repeat(520);
  assert.throws(
    () => parse(opFlood),
    /exceeds maximum token count/i,
    'Oversized operator token stream must throw MAX_TOKENS error'
  );

  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(!html.includes('240 Hz substepped'), 'reality/index.html must not contain stale "240 Hz substepped" copy');
});
