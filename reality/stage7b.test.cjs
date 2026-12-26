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

test('SYS-053 / SCI-R1-003: sqrt scales dimension exponents by 0.5 consistently with ^0.5 for even, odd, and fractional exponents', () => {
  const { parse, typeCheck, evaluate, dimsEqual } = RealityExpressions;
  assert.equal(evaluate(parse('sqrt(9[m^2])')), 3);
  const okCheck = typeCheck(parse('sqrt(4[1/s^2])'), {});
  assert.equal(okCheck.valid, true);

  for (const [sqrtExpr, powExpr] of [
    ['sqrt(2[m^0.5])', '(2[m^0.5])^0.5'],
    ['sqrt(2[m^2.5])', '(2[m^2.5])^0.5'],
    ['sqrt(4[m])', '(4[m])^0.5'],
    ['sqrt(2[1/s])', '(2[1/s])^0.5']
  ]) {
    const sChk = typeCheck(parse(sqrtExpr), {});
    const pChk = typeCheck(parse(powExpr), {});
    assert.equal(sChk.valid, true, `${sqrtExpr} must be dimensionally valid`);
    assert.equal(dimsEqual(sChk.dimensions, pChk.dimensions), true, `${sqrtExpr} must match ${powExpr}`);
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

// ---------------------------------------------------------------------------
// PR #41 Round 2 Remediation Falsification Tests (AUD-PR41-001..007)
// ---------------------------------------------------------------------------

test('AUD-PR41-001: RealityIntegrators.step routes damped systems to RK4 via resolveMethodAndOrder across all modes', () => {
  const makeDamped = () => ({
    gravity: 0,
    G: 0,
    bodies: [
      { id: 'a', p: [0, 0, 0], v: [0, 0, 0], m: 1.0, fixed: true },
      { id: 'b', p: [1, 0, 0], v: [1, 0, 0], m: 1.0, fixed: false }
    ],
    springs: [{ a: 0, b: 1, length: 1.0, k: 0, damping: 2.0 }]
  });
  const dt = 0.05;
  const exactV = Math.exp(-2 * dt);

  // Reference RK4 step (order 4 accuracy < 1e-8)
  const sRef = makeDamped();
  RealityIntegrators.rk4(sRef, dt);
  const rk4V = sRef.bodies[1].v[0];

  // 1. Omitted options.method on damped state auto-routes to RK4
  const sAuto = makeDamped();
  RealityIntegrators.step(sAuto, dt);
  assert.ok(Math.abs(sAuto.bodies[1].v[0] - rk4V) < 1e-12, `step(damped) with omitted method must match RK4 (got ${sAuto.bodies[1].v[0]}, expected ${rk4V})`);

  // 2. Explicit { method: 'yoshida4', routeDampedToRK4: true } routes to RK4
  const sOptIn = makeDamped();
  RealityIntegrators.step(sOptIn, dt, { method: 'yoshida4', routeDampedToRK4: true });
  assert.ok(Math.abs(sOptIn.bodies[1].v[0] - rk4V) < 1e-12, `step(damped, yoshida4, routeDampedToRK4:true) must match RK4`);

  // 3. { method: 'step-halving' } strips outer 'step-halving' and auto-routes inner solve to RK4
  const sHalve = makeDamped();
  const sHalveOut = RealityIntegrators.step(sHalve, dt, { method: 'step-halving' });
  const shDirect = RealityIntegrators.stepHalving(makeDamped(), dt);
  assert.equal(shDirect.method, 'rk4');
  assert.ok(Math.abs(sHalveOut.bodies[1].v[0] - shDirect.state.bodies[1].v[0]) < 1e-12, `step(step-halving) must route damped system to RK4`);
  assert.ok(Math.abs(sHalveOut.bodies[1].v[0] - exactV) < 1e-8, `step(step-halving) error ${Math.abs(sHalveOut.bodies[1].v[0] - exactV)} must achieve RK4 accuracy < 1e-8`);

  // 4. { method: 'adaptive', tolerance: 1e-8 } strips outer 'adaptive' and auto-routes inner solve to RK4
  const sAdapt = makeDamped();
  const mAdapt = {};
  RealityIntegrators.step(sAdapt, dt, { method: 'adaptive', tolerance: 1e-8, outMetrics: mAdapt });
  const sAdaptRef = makeDamped();
  RealityIntegrators.adaptiveStep(sAdaptRef, dt, { tolerance: 1e-8 });
  assert.ok(Math.abs(sAdapt.bodies[1].v[0] - sAdaptRef.bodies[1].v[0]) < 1e-12, `step(adaptive) must match adaptiveStep() auto-routed to RK4`);
  assert.ok(Math.abs(sAdapt.bodies[1].v[0] - exactV) < 1e-8, `step(adaptive) must achieve RK4 accuracy < 1e-8`);

  // 5. Explicit { method: 'verlet' } without routeDampedToRK4 still honors explicit 'verlet'
  const sVerlet = makeDamped();
  const sVerletDirect = makeDamped();
  RealityIntegrators.step(sVerlet, dt, { method: 'verlet' });
  RealityIntegrators.verlet(sVerletDirect, dt);
  assert.ok(Math.abs(sVerlet.bodies[1].v[0] - sVerletDirect.bodies[1].v[0]) < 1e-12, 'Explicit verlet without routeDampedToRK4 must remain verlet');
});

test('AUD-PR41-002: runParameterSweep preserves cancelled status when onProgress cancels on final sample', async () => {
  const scene = {
    gravity: 0,
    G: 0,
    bounce: 1,
    wall: false,
    bodies: [
      { id: 'a', x: 6, y: 4, vx: 0, vy: 0, m: 10, r: 0.2, fixed: true },
      { id: 'b', x: 8, y: 4, vx: 0, vy: 1, m: 1, r: 0.2, fixed: false }
    ],
    springs: [{ a: 'a', b: 'b', length: 2, k: 25, damping: 0 }]
  };
  let handle = null;
  let cancelResult = false;
  handle = RealitySweeps.runParameterSweep(scene, {
    parameter: 'spring.k',
    min: 10,
    max: 50,
    samples: 3,
    duration: 0.5
  }, {
    onProgress: ev => {
      if (ev.completed === ev.total) {
        cancelResult = handle.cancel();
      }
    }
  });

  let caught = null;
  try {
    await handle.promise;
  } catch (err) {
    caught = err;
  }
  assert.equal(cancelResult, true, 'handle.cancel() inside final onProgress must return true');
  assert.ok(caught, 'Promise must reject when cancelled inside final onProgress');
  assert.equal(caught.status, 'cancelled', `Expected status='cancelled', got ${caught.status}`);
  assert.equal(handle.getStatus(), 'cancelled', `Expected handle.getStatus()='cancelled', got ${handle.getStatus()}`);
});

test('AUD-PR41-003: ghost.js stepWithWorkEnergy keeps overdamped spring work-energy error < 1e-3 or rejects unstable cap', () => {
  const makeOverdamped = damping => ({
    gravity: 0,
    G: 0,
    bounce: 1,
    wall: false,
    bodies: [
      { id: 'a', x: 4, y: 4, vx: 0, vy: 0, m: 1, r: 0.2, fixed: true },
      { id: 'b', x: 6, y: 4, vx: 2, vy: 0, m: 0.01, r: 0.2, fixed: false }
    ],
    springs: [{ a: 'a', b: 'b', length: 2, k: 0, damping }]
  });

  const s20 = makeOverdamped(20);
  const e0 = RealityGhost.computeSceneEnergy(s20).total;
  let w20 = 0;
  for (let i = 0; i < 10; i++) {
    w20 += RealityGhost.stepWithWorkEnergy(s20, 0.1).stepDissipatedWork;
  }
  const e1 = RealityGhost.computeSceneEnergy(s20).total;
  const relErr20 = Math.abs((e1 - w20) - e0) / e0;
  assert.ok(relErr20 < 1e-3, `Overdamped damping=20 balance error must be < 1e-3, got ${relErr20}`);

  const s40 = makeOverdamped(40);
  const e40_0 = RealityGhost.computeSceneEnergy(s40).total;
  let w40 = 0;
  let threw40 = false;
  try {
    for (let i = 0; i < 10; i++) {
      w40 += RealityGhost.stepWithWorkEnergy(s40, 0.1).stepDissipatedWork;
    }
  } catch (err) {
    threw40 = /unstable|maxSubsteps/i.test(err.message);
  }
  if (!threw40) {
    const e40_1 = RealityGhost.computeSceneEnergy(s40).total;
    const relErr40 = Math.abs((e40_1 - w40) - e40_0) / e40_0;
    assert.ok(relErr40 < 0.05, `Overdamped damping=40 must either throw or keep balance error < 0.05, got ${relErr40}`);
  }

  // Explicit small maxSubsteps cap that violates stability must throw rather than return huge balance error
  assert.throws(
    () => RealityGhost.stepWithWorkEnergy(makeOverdamped(20), 0.1, { maxSubsteps: 256 }),
    /unstable|maxSubsteps/i
  );
});

test('AUD-PR41-004: revolute joint clamps angular bias for PI misalignment and maintains continuous world-space warm-start across basis flip', () => {
  const anchor = RealityContacts.createColliderBody({ id: 'a_pi', fixed: true, p: [0, 0, 0] });
  const arm = RealityContacts.createColliderBody({
    id: 'b_pi',
    m: 1.0,
    p: [0, 0, 0],
    q: RealityContacts.Quaternion.fromAxisAngle([1, 0, 0], Math.PI),
    omega: [0, 0, 0],
    shape: { type: 'box', halfExtents: [0.2, 0.5, 0.2] }
  });
  const jPi = RealityContacts.createRevoluteJoint(anchor, arm, {
    localAnchorA: [0, 0, 0],
    localAnchorB: [0, 0, 0],
    localAxisA: [0, 0, 1],
    localAxisB: [0, 0, 1]
  });
  assert.doesNotThrow(() => {
    RealityContacts.stepRigidScene({ gravity: [0, 0, 0], bodies: [anchor, arm], planes: [], joints: [jPi] }, 0.001, { iterations: 15, baumgarte: 0.2 });
  }, 'PI-misaligned revolute joint at dt=0.001 must clamp angular bias and not throw Rotational instability');

  // Basis discontinuity test: axisWorld crosses |axisWorld[0]| = 0.57735
  const bodyA = RealityContacts.createColliderBody({ id: 'ba_flip', fixed: true, p: [0, 0, 0], q: RealityContacts.Quaternion.fromAxisAngle([0, 1, 0], Math.asin(0.577)) });
  const bodyB = RealityContacts.createColliderBody({ id: 'bb_flip', m: 1.0, p: [0, 0, 0], q: bodyA.q.slice(), shape: { type: 'sphere', radius: 0.5 } });
  const jFlip = RealityContacts.createRevoluteJoint(bodyA, bodyB, {
    localAnchorA: [0, 0, 0],
    localAnchorB: [0, 0, 0],
    localAxisA: [0, 0, 1]
  });
  const sceneFlip = { gravity: [0, 0, 0], bodies: [bodyA, bodyB], planes: [], joints: [jFlip] };
  // Seed a world-space angular impulse perpendicular to axisWorld
  const seedAxis = RealityContacts.Quaternion.rotateVector(bodyA.q, jFlip.localAxisA);
  const seedTorque = RealityContacts.Vec3.normalize(RealityContacts.Vec3.cross(seedAxis, [0, 1, 0]));
  jFlip.accumAngularImpulseVec = seedTorque.slice();

  // Cross |axisWorld[0]| threshold to 0.578 (keep bodyB aligned and set equilibrium omega = -invI * seedTorque)
  bodyA.q = RealityContacts.Quaternion.fromAxisAngle([0, 1, 0], Math.asin(0.578));
  bodyB.q = bodyA.q.slice();
  const invIw = RealityContacts.Inertia.transformTensor(bodyB.invI_body, bodyB.q);
  bodyB.omega = RealityContacts.Vec3.scale(RealityContacts.Inertia.transformVector(invIw, seedTorque), -1);
  const Iw = RealityContacts.Inertia.transformTensor(bodyB.I_body, bodyB.q);
  bodyB.L = RealityContacts.Inertia.transformVector(Iw, bodyB.omega);
  RealityContacts.stepRigidScene(sceneFlip, 1 / 120, { iterations: 1, warmStarting: true });
  assert.ok(Array.isArray(jFlip.accumAngularImpulseVec) && jFlip.accumAngularImpulseVec.length === 3, 'Must persist world-space accumAngularImpulseVec');
  // Re-projected warm-start torque preserves direction with dot > 0.99 (never flipped 90 deg)
  const expectedTau = RealityContacts.Vec3.add(
    RealityContacts.Vec3.scale(jFlip.lockedAxes[0], jFlip.accumAngularImpulse[0]),
    RealityContacts.Vec3.scale(jFlip.lockedAxes[1], jFlip.accumAngularImpulse[1])
  );
  const alignDot = RealityContacts.Vec3.dot(RealityContacts.Vec3.normalize(expectedTau), seedTorque);
  assert.ok(alignDot > 0.99, `Warm-start torque must remain continuous across basis flip (dot=${alignDot})`);
});

test('AUD-PR41-005: RealityRotation.step honors options.damping === false and conserves angular momentum', () => {
  const b = RealityRotation.createRigidBody({
    principalMoments: [1, 2, 3],
    omega: [1, 2, 3],
    damping: 5.0
  });
  const L0 = b.L.slice();
  const L0Mag = RealityRotation.Vec3.mag(L0);
  RealityRotation.step({ bodies: [b] }, 0.1, { damping: false });
  const drift = RealityRotation.Vec3.mag(RealityRotation.Vec3.sub(b.L, L0)) / L0Mag;
  assert.ok(drift < 1e-12, `RealityRotation.step with damping:false must conserve L (< 1e-12), got ${drift}`);

  // Also verify stepRK4 honors options.damping === false
  const bRK = RealityRotation.createRigidBody({
    principalMoments: [1, 2, 3],
    omega: [1, 2, 3],
    damping: 5.0
  });
  const L0RK = bRK.L.slice();
  RealityRotation.step({ bodies: [bRK] }, 0.1, { method: 'rk4', damping: false });
  const driftRK = RealityRotation.Vec3.mag(RealityRotation.Vec3.sub(bRK.L, L0RK)) / RealityRotation.Vec3.mag(L0RK);
  assert.ok(driftRK < 1e-12, `RealityRotation.step(rk4, damping:false) must conserve L (< 1e-12), got ${driftRK}`);
});

test('AUD-PR41-006: parseCompoundUnit rejects malformed empty numerator, denominator, and multiplication segments', () => {
  for (const bad of ['/s', 'm/', 'm**s', '*m', 'm*']) {
    assert.throws(
      () => RealityExpressions.parseCompoundUnit(bad),
      /Invalid unit/i,
      `parseCompoundUnit("${bad}") must throw Invalid unit error`
    );
  }
});

test('AUD-PR41-007: runParameterSweep treats timeoutMs:0 as 10ms minimum instead of coercing to 15000ms', async () => {
  const scene = {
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
  const t0 = Date.now();
  const handle = RealitySweeps.runParameterSweep(scene, {
    parameter: 'spring.k',
    min: 10,
    max: 100,
    samples: 30,
    duration: 20
  }, { timeoutMs: 0 });
  let err = null;
  try {
    await handle.promise;
  } catch (e) {
    err = e;
  }
  const elapsed = Date.now() - t0;
  assert.ok(err, 'timeoutMs:0 sweep must time out promptly');
  assert.equal(err.status, 'timeout');
  assert.match(err.message, /10ms/);
  assert.ok(elapsed < 2000, `Expected prompt timeout (~10ms), took ${elapsed}ms`);
});
