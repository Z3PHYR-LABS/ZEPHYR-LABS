/**
 * Zephyr Reality - 3D Rigid-Body Rotational Dynamics Falsification Suite
 *
 * Verifies mathematical correctness, physical invariants, and stability:
 * - Quaternion algebra, Lie-algebra exponential map, and Rodrigues equivalence
 * - 3D inertia tensors (analytic box/sphere/cylinder, Steiner theorem, Sylvester positive-definiteness)
 * - Torque-free angular momentum vector conservation and kinetic energy conservation
 * - Symplectic Lie-group integrators (Verlet order 2, Yoshida order 4, RK4)
 * - Convergence orders (order 2 and order 4 error scaling)
 * - Intermediate axis instability (Dzhanibekov effect)
 * - Viscous rotational damping energy dissipation
 * - Step-halving and Richardson extrapolation error estimation
 * - Non-finite state rejection, singular tensor guards, and Courant rate substepping
 *
 * License: MIT
 */

'use strict';

const assert = require('node:assert/strict');
const RealityRotation = require('./rotation.js');

const {
  Vec3,
  Quaternion,
  Inertia,
  createRigidBody,
  computeRotationalEnergy,
  stepVerlet,
  stepYoshida4,
  stepRK4,
  stepHalving,
  auditRotationalInvariants,
  step,
  safeClone
} = RealityRotation;

console.log('--- Reality 3D Rigid-Body Rotational Dynamics Falsification Suite ---');

// ---------------------------------------------------------------------------
// 1. Quaternion Algebra & Lie-Algebra Exponential Map
// ---------------------------------------------------------------------------

// Check 1: Quaternion normalization & identity
{
  const qId = Quaternion.identity();
  assert.deepEqual(qId, [0, 0, 0, 1]);
  assert.equal(Quaternion.norm(qId), 1.0);

  const q = Quaternion.normalize([1, 2, 3, 4]);
  assert(Math.abs(Quaternion.norm(q) - 1.0) < 1e-12);
}

// Check 2: Rodrigues vector rotation vs quaternion multiplication equivalence
{
  const axis = Vec3.normalize([1, 2, 3]);
  const angle = Math.PI / 3; // 60 degrees
  const q = Quaternion.fromAxisAngle(axis, angle);
  const v = [4, -5, 6];

  const vRot = Quaternion.rotateVector(q, v);

  // Cross-verify with full quaternion product: q * (v, 0) * q*
  const qv = [v[0], v[1], v[2], 0];
  const qConj = Quaternion.conjugate(q);
  const prod = Quaternion.multiply(Quaternion.multiply(q, qv), qConj);

  assert(Math.abs(vRot[0] - prod[0]) < 1e-12);
  assert(Math.abs(vRot[1] - prod[1]) < 1e-12);
  assert(Math.abs(vRot[2] - prod[2]) < 1e-12);

  // Length preservation
  assert(Math.abs(Vec3.mag(vRot) - Vec3.mag(v)) < 1e-12);

  // Inverse rotation restores original vector
  const vRestored = Quaternion.inverseRotateVector(q, vRot);
  assert(Math.abs(vRestored[0] - v[0]) < 1e-12);
  assert(Math.abs(vRestored[1] - v[1]) < 1e-12);
  assert(Math.abs(vRestored[2] - v[2]) < 1e-12);
}

// Check 3: Exact Lie-algebra exponential map preserving ||q|| = 1
{
  // Small angle (Taylor expansion branch)
  const vSmall = [1e-8, -2e-8, 1.5e-8];
  const qSmall = Quaternion.exp(vSmall);
  assert(Math.abs(Quaternion.norm(qSmall) - 1.0) < 1e-14);

  // General angle
  const vGeneral = [0.5, 0.8, -0.3];
  const qGeneral = Quaternion.exp(vGeneral);
  assert(Math.abs(Quaternion.norm(qGeneral) - 1.0) < 1e-14);

  // Logarithm round-trip
  const vBack = Quaternion.log(qGeneral);
  assert(Math.abs(vBack[0] - vGeneral[0]) < 1e-10);
  assert(Math.abs(vBack[1] - vGeneral[1]) < 1e-10);
  assert(Math.abs(vBack[2] - vGeneral[2]) < 1e-10);
}

// Check 4: Rotation matrix round-trip
{
  const q = Quaternion.normalize([0.2, -0.5, 0.7, 0.4]);
  const R = Quaternion.toRotationMatrix(q);
  const qRecovered = Quaternion.fromRotationMatrix(R);

  // Quaternions q and -q represent the same SO(3) rotation
  const dotQ = Math.abs(q[0]*qRecovered[0] + q[1]*qRecovered[1] + q[2]*qRecovered[2] + q[3]*qRecovered[3]);
  assert(Math.abs(dotQ - 1.0) < 1e-6, `Recovered quaternion dot: ${dotQ}`);
}

// ---------------------------------------------------------------------------
// 2. 3D Inertia Tensors & Geometric Solids
// ---------------------------------------------------------------------------

// Check 5: Box inertia tensor & positive-definiteness
{
  const mass = 12.0;
  const dx = 2.0, dy = 3.0, dz = 4.0;
  const I_box = Inertia.fromBox(dx, dy, dz, mass);
  // Ix = (12/12) * (3^2 + 4^2) = 25
  // Iy = (12/12) * (2^2 + 4^2) = 20
  // Iz = (12/12) * (2^2 + 3^2) = 13
  assert.equal(I_box[0], 25);
  assert.equal(I_box[4], 20);
  assert.equal(I_box[8], 13);
  assert(Inertia.validateTensor(I_box));

  // Invert tensor
  const invI = Inertia.invertTensor(I_box);
  assert(Math.abs(invI[0] - 1 / 25) < 1e-12);
  assert(Math.abs(invI[4] - 1 / 20) < 1e-12);
  assert(Math.abs(invI[8] - 1 / 13) < 1e-12);
}

// Check 6: Sphere and cylinder inertia tensors
{
  const mass = 10.0;
  const r = 2.0;
  const I_sphere = Inertia.fromSphere(r, mass);
  // I = 0.4 * 10 * 4 = 16
  assert.equal(I_sphere[0], 16);
  assert.equal(I_sphere[4], 16);
  assert.equal(I_sphere[8], 16);

  const h = 6.0;
  const I_cyl = Inertia.fromCylinder(r, h, mass);
  // Iy = 0.5 * 10 * 4 = 20
  // Ixz = (10/12) * (3*4 + 36) = (10/12) * 48 = 40
  assert.equal(I_cyl[4], 20);
  assert.equal(I_cyl[0], 40);
  assert.equal(I_cyl[8], 40);
}

// Check 7: Parallel Axis Theorem (Steiner's theorem)
{
  const mass = 2.0;
  const I_cm = Inertia.fromSphere(1.0, mass); // I_cm = 0.4 * 2 * 1 = 0.8
  const offset = [1, 2, 3]; // full 3D offset
  const I_offset = Inertia.parallelAxis(I_cm, mass, offset);

  // d^2 = 1 + 4 + 9 = 14
  // delta_I_xx = m * (d^2 - x^2) = 2 * (14 - 1) = 26 -> I_xx' = 0.8 + 26 = 26.8
  // delta_I_yy = m * (d^2 - y^2) = 2 * (14 - 4) = 20 -> I_yy' = 0.8 + 20 = 20.8
  // delta_I_zz = m * (d^2 - z^2) = 2 * (14 - 9) = 10 -> I_zz' = 0.8 + 10 = 10.8
  // delta_I_xy = -m * x * y = -2 * 1 * 2 = -4 -> I_xy' = -4
  // delta_I_xz = -m * x * z = -2 * 1 * 3 = -6 -> I_xz' = -6
  // delta_I_yz = -m * y * z = -2 * 2 * 3 = -12 -> I_yz' = -12
  assert(Math.abs(I_offset[0] - 26.8) < 1e-12);
  assert(Math.abs(I_offset[4] - 20.8) < 1e-12);
  assert(Math.abs(I_offset[8] - 10.8) < 1e-12);
  assert(Math.abs(I_offset[1] - (-4.0)) < 1e-12);
  assert(Math.abs(I_offset[2] - (-6.0)) < 1e-12);
  assert(Math.abs(I_offset[5] - (-12.0)) < 1e-12);
}

// Check 8: Dynamic frame transformation of inertia tensor
{
  const I_body = Inertia.fromPrincipalMoments(1, 2, 3);
  // 90 deg rotation around Z axis: q = [0, 0, sin(45), cos(45)]
  const q = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
  const I_world = Inertia.transformTensor(I_body, q);

  // Rotating 90 deg around Z swaps X and Y principal axes: I_xx' = 2, I_yy' = 1, I_zz' = 3
  assert(Math.abs(I_world[0] - 2) < 1e-10);
  assert(Math.abs(I_world[4] - 1) < 1e-10);
  assert(Math.abs(I_world[8] - 3) < 1e-10);
}

// ---------------------------------------------------------------------------
// 3. Torque-Free Rigid-Body Dynamics & Invariant Conservation
// ---------------------------------------------------------------------------

// Check 9: Symmetric top torque-free precession: strict L_world and Energy conservation
{
  const body = createRigidBody({
    id: 'gyro-top',
    m: 5.0,
    principalMoments: [3.0, 3.0, 5.0],
    omega: [1.0, 0.5, 10.0]
  });

  const initial = safeClone(body);
  const dt = 0.005;
  const steps = 2000; // 10 seconds of simulation

  for (let s = 0; s < steps; s++) {
    stepYoshida4(body, dt);
  }

  const audit = auditRotationalInvariants(initial, body);

  // Angular momentum vector in world space MUST be conserved to machine precision (< 1e-12)
  assert(audit.L_vector_error < 1e-12, `L vector drift: ${audit.L_vector_error}`);

  // Hamiltonian rotational kinetic energy MUST be conserved to < 1e-4 (< 0.01% over 2000 steps)
  assert(audit.E_drift < 1e-4, `Energy drift: ${audit.E_drift}`);

  // Quaternion norm MUST remain exactly 1
  assert(audit.q_norm_err < 1e-12, `Quaternion norm error: ${audit.q_norm_err}`);
}

// Check 10: Lie-group Verlet vs Yoshida 4th-order convergence on torque-free rotor
{
  const createTestBody = () => createRigidBody({
    id: 'test-rotor',
    m: 3.0,
    principalMoments: [1.5, 2.5, 4.0],
    omega: [0.8, 1.2, 2.0]
  });

  // Run at dt and dt/2
  const dt1 = 0.02;
  const dt2 = 0.01;
  const time = 1.0;

  // Verlet order 2
  const bV1 = createTestBody(), initV = safeClone(bV1);
  for (let t = 0; t < time; t += dt1) stepVerlet(bV1, dt1);
  const errV1 = auditRotationalInvariants(initV, bV1).E_drift;

  const bV2 = createTestBody();
  for (let t = 0; t < time; t += dt2) stepVerlet(bV2, dt2);
  const errV2 = auditRotationalInvariants(initV, bV2).E_drift;

  // Energy error ratio for order 2 should be approx (2)^2 = 4
  const ratioV = errV1 / (errV2 + 1e-15);
  assert(ratioV > 3.0, `Verlet order 2 error ratio: ${ratioV} should be > 3.0`);

  // Yoshida order 4
  const bY1 = createTestBody(), initY = safeClone(bY1);
  for (let t = 0; t < time; t += dt1) stepYoshida4(bY1, dt1);
  const errY1 = auditRotationalInvariants(initY, bY1).E_drift;

  const bY2 = createTestBody();
  for (let t = 0; t < time; t += dt2) stepYoshida4(bY2, dt2);
  const errY2 = auditRotationalInvariants(initY, bY2).E_drift;

  // Energy error ratio for order 4 should be approx (2)^4 = 16
  const ratioY = errY1 / (errY2 + 1e-15);
  assert(ratioY > 12.0, `Yoshida order 4 error ratio: ${ratioY} should be > 12.0`);
}

// Check 11: Dzhanibekov effect (Intermediate Axis Theorem)
// Asymmetric body: I1 = 10, I2 = 5, I3 = 1
// Rotation predominantly around intermediate axis Iy with small perturbation along Ix
{
  const body = createRigidBody({
    id: 'tennis-racket',
    m: 1.0,
    principalMoments: [6.0, 5.0, 2.0],
    omega: [0.01, 5.0, 0.0] // Intermediate axis rotation with tiny perturbation
  });

  const initial = safeClone(body);
  const dt = 0.002;
  const steps = 5000;
  let minOmegaY = Infinity;

  for (let s = 0; s < steps; s++) {
    stepYoshida4(body, dt);
    // Body-frame angular velocity: omega_body = R(q)^T * omega_world
    const wBody = Quaternion.inverseRotateVector(body.q, body.omega);
    if (wBody[1] < minOmegaY) minOmegaY = wBody[1];
  }

  // The intermediate axis should experience a sign flip (wBody[1] becomes negative)
  assert(minOmegaY < -2.0, `Intermediate axis omega_y must flip negative, min was ${minOmegaY}`);

  // Invariants MUST still hold exactly throughout the flip!
  const audit = auditRotationalInvariants(initial, body);
  assert(audit.L_vector_error < 1e-11, `L drift during flip: ${audit.L_vector_error}`);
  assert(audit.E_drift < 1e-7, `Energy drift during flip: ${audit.E_drift}`);
}

// Check 12: Step-Halving & Richardson Extrapolation
{
  const body = createRigidBody({
    id: 'halving-test',
    m: 2.0,
    principalMoments: [2.0, 3.0, 4.0],
    omega: [2.0, 1.0, 3.0]
  });

  const res2 = stepHalving(body, 0.02, 'verlet');
  assert.equal(res2.order, 2);
  assert(res2.errorQ > 0);
  assert(res2.errorQ < 1e-2);

  const res4 = stepHalving(body, 0.02, 'yoshida4');
  assert.equal(res4.order, 4);
  assert(res4.errorQ > 0);
  // 4th order error must be significantly smaller than 2nd order error
  assert(res4.errorQ < res2.errorQ * 0.1, `Order 4 error ${res4.errorQ} vs Order 2 error ${res2.errorQ}`);
}

// Check 13: Viscous rotational damping with RK4
{
  const body = createRigidBody({
    id: 'damped-rotor',
    m: 2.0,
    principalMoments: [2.0, 2.0, 2.0],
    omega: [10.0, 0, 0],
    damping: 0.5
  });

  const E0 = computeRotationalEnergy(body);
  const dt = 0.01;
  let prevE = E0;

  for (let s = 0; s < 200; s++) {
    stepRK4(body, dt);
    const currE = computeRotationalEnergy(body);
    // Kinetic energy must monotonically decrease
    assert(currE <= prevE + 1e-12, `Energy did not monotonically decrease: ${currE} vs ${prevE}`);
    prevE = currE;
  }

  // Final energy must have significantly dissipated (after 2.0s, E(t) = E0 * e^(-1) ~ 0.368 * E0)
  assert(prevE < E0 * 0.5, `Final energy ${prevE} should be < half of initial ${E0}`);
}

// Check 14: Multi-body driver and Courant rate substepping
{
  const state = {
    bodies: [
      createRigidBody({ id: 'b1', omega: [10, 0, 0] }),
      createRigidBody({ id: 'b2', omega: [0, 60, 0] }) // High angular speed triggering substepping
    ]
  };

  step(state, 0.02, { method: 'yoshida4' });
  assert.equal(state.bodies.length, 2);
  assert(Quaternion.norm(state.bodies[0].q) > 0.9999);
  assert(Quaternion.norm(state.bodies[1].q) > 0.9999);
}

// Check 15: Input validation & stiff/finite guards
{
  // 1. Non-finite moment of inertia
  assert.throws(() => Inertia.fromPrincipalMoments(1, NaN, 3), /strictly positive finite/);

  // 2. Triangle inequality violation
  assert.throws(() => Inertia.fromPrincipalMoments(1, 2, 10), /triangle inequality/);

  // 3. Non-symmetric tensor
  assert.throws(() => Inertia.validateTensor([1, 0.5, 0, 0, 1, 0, 0, 0, 1]), /symmetric/);

  // 3b. Non-positive-definite tensor (subminor and near-zero determinant)
  assert.throws(() => Inertia.validateTensor([1, 2, 0, 2, 1, 0, 0, 0, 1]), /principal subminor/);
  assert.throws(() => Inertia.validateTensor([1, 0, 0, 0, 1, 0, 0, 0, 1e-15]), /determinant/);

  // 4. Excessive angular velocity exceeding MAX_ANGULAR_SPEED
  const wildBody = createRigidBody({ id: 'wild', omega: [0, 600, 0] });
  assert.throws(() => stepVerlet(wildBody, 0.1), /exceeds limit/);
}

// Check 16: Genuine 4th-order quaternion RK4 on symmetric top (orientation error ratio approaches 16.0)
{
  function runRK4(dt) {
    const b = createRigidBody({ principalMoments: [2, 2, 3], omega: [1, 2, 3] });
    const steps = Math.round(1.0 / dt);
    for (let s = 0; s < steps; s++) stepRK4(b, dt, null, s * dt);
    return b.q;
  }

  const q1 = runRK4(0.02);
  const q2 = runRK4(0.01);
  const q3 = runRK4(0.005);

  function qDist(a, b) {
    const diff = Quaternion.multiply(a, Quaternion.conjugate(b));
    const vMag = Math.hypot(diff[0], diff[1], diff[2]);
    return 2.0 * Math.atan2(vMag, Math.abs(diff[3]));
  }

  const diff12 = qDist(q1, q2);
  const diff23 = qDist(q2, q3);
  const ratio = diff12 / diff23;

  // Genuine 4th-order convergence on SO(3) must approach (2)^4 = 16
  assert(ratio > 15.0 && ratio < 17.0, `RK4 4th-order orientation convergence ratio: ${ratio} must be ~16`);
}

// Check 17: Linear time-dependent torque stage time propagation in stepRK4 and stepVerlet
{
  const bRK = createRigidBody({ principalMoments: [1, 1, 1] });
  stepRK4(bRK, 0.1, (_body, t) => [t, 0, 0], 0);
  // Integral of t dt from 0 to 0.1 is 0.5 * 0.1^2 = 0.005
  assert(Math.abs(bRK.L[0] - 0.005) < 1e-12, `Single step RK4 L[0]: ${bRK.L[0]} must be 0.005`);

  // Subdivided steps: 2x 0.05
  const bSub = createRigidBody({ principalMoments: [1, 1, 1] });
  stepRK4(bSub, 0.05, (_body, t) => [t, 0, 0], 0.0);
  stepRK4(bSub, 0.05, (_body, t) => [t, 0, 0], 0.05);
  assert(Math.abs(bSub.L[0] - 0.005) < 1e-12, `Subdivided RK4 L[0]: ${bSub.L[0]} must be 0.005`);

  // StepVerlet endpoint time evaluation
  const bVer = createRigidBody({ principalMoments: [1, 1, 1] });
  stepVerlet(bVer, 0.1, (_body, t) => [t, 0, 0], 0);
  assert(Math.abs(bVer.L[0] - 0.005) < 1e-12, `StepVerlet linear torque L[0]: ${bVer.L[0]} must be 0.005`);
}

// Check 18: Damped body order resolution & dissipative convergence
{
  const bDamped = createRigidBody({ principalMoments: [2, 2, 2], omega: [10, 0, 0], damping: 0.5 });
  // Symplectic splitting reports actual order 1 when damping is active without routing
  const halvingY = stepHalving(bDamped, 0.1, { method: 'yoshida4', routeDampedToRK4: false });
  assert.equal(halvingY.order, 1, 'Damped Yoshida without routing must report order 1');

  // Routed to RK4: reports order 4 and achieves 4th-order exponential decay convergence
  const halvingAuto = stepHalving(bDamped, 0.1);
  assert.equal(halvingAuto.order, 4, 'Auto stepHalving for damped body must report order 4');
  assert.equal(halvingAuto.method, 'rk4', 'Auto stepHalving for damped body must route to rk4');

  const wExact = 10.0 * Math.exp(-0.5); // omega(t) = 10 * exp(-gamma/I * t) = 10 * exp(-0.25 * 2) = 10 * exp(-0.5)

  function testDamped(dt) {
    const b = createRigidBody({ principalMoments: [2, 2, 2], omega: [10, 0, 0], damping: 0.5 });
    const steps = Math.round(2.0 / dt);
    for (let s = 0; s < steps; s++) stepRK4(b, dt, null, s * dt);
    return Math.abs(b.omega[0] - wExact);
  }

  const err1 = testDamped(0.1);
  const err2 = testDamped(0.05);
  const dampedRatio = err1 / err2;
  assert(dampedRatio > 15.0, `Damped RK4 error ratio ${dampedRatio} must be ~16 (order 4)`);
}

// Check 19: Scale-independent inertia tensor validation & inversion (small gram/centimeter bodies)
{
  const m = 0.001; // 1 gram
  const r = 0.01;  // 1 cm
  const I_small = Inertia.fromSphere(r, m); // I = 0.4 * 0.001 * 1e-4 = 4e-8
  const body = createRigidBody({ m, I_body: I_small });

  assert(Math.abs(body.I_body[0] - 4e-8) < 1e-15, `I_body[0]: ${body.I_body[0]}`);
  assert(Math.abs(body.invI_body[0] - 2.5e7) < 1e-1, `invI_body[0]: ${body.invI_body[0]} must be ~2.5e7`);
}

// Check 20: Damping stiffness substep stability calculation & rejection of excessive substeps
{
  const body = createRigidBody({ principalMoments: [1, 1, 1], omega: [1, 0, 0], damping: 1000 });
  const E0 = computeRotationalEnergy(body); // 0.5 * 1 * 1^2 = 0.5

  step({ bodies: [body] }, 0.01);

  // After 0.01s with lambda = 1000, omega(0.01) = exp(-10) ~ 4.54e-5
  const expectedW = Math.exp(-10);
  assert(Math.abs(body.omega[0] - expectedW) < 1e-6, `Omega: ${body.omega[0]} vs expected ${expectedW}`);
  // Energy must have dissipated drastically and remain strictly bounded
  const E1 = computeRotationalEnergy(body);
  assert(E1 < E0 * 1e-8, `Energy did not dissipate: ${E1} vs ${E0}`);

  // Rejection when required substeps exceed maxSubsteps
  const extremeBody = createRigidBody({ principalMoments: [0.001, 0.001, 0.001], omega: [1, 0, 0], damping: 100000 });
  assert.throws(() => step({ bodies: [extremeBody] }, 0.1, { maxSubsteps: 256 }), /exceeding maximum limit/);
}

// Check 21: Long-duration torque-free energy-boundedness regression and midpoint convergence rejection
{
  // 1. Long-duration 10,000-step torque-free energy conservation on asymmetric body
  const body = createRigidBody({ principalMoments: [2, 3, 4], omega: [1, 2, 3] });
  const E0 = computeRotationalEnergy(body); // E0 = 25.0

  for (let s = 0; s < 10000; s++) {
    step({ bodies: [body] }, 0.1);
  }

  const E1 = computeRotationalEnergy(body);
  const relEnergyErr = Math.abs(E1 - E0) / E0;
  assert(relEnergyErr < 0.00015, `Long-duration energy error ${relEnergyErr} exceeds 0.00015 threshold (E0=${E0}, E1=${E1})`);

  // 2. Midpoint non-convergence rejection when timestep exceeds stability limit
  const fastAsymmetricBody = createRigidBody({ principalMoments: [1, 2, 3], omega: [50, 50, 50] });
  assert.throws(
    () => stepVerlet(fastAsymmetricBody, 50.0),
    /(failed to converge|Rotational instability)/
  );
}

// Check 22: SCI-R1-006 falsification — Inertia.validateTensor enforces physical triangle inequality
{
  const diagUnphysical = [1, 0, 0, 0, 1, 0, 0, 0, 10];
  assert.throws(
    () => Inertia.validateTensor(diagUnphysical),
    /triangle inequality/i,
    'validateTensor must reject diag(1, 1, 10) violating lambda1 + lambda2 >= lambda3'
  );

  // Rotated unphysical tensor (R * diag(1, 1, 10) * R^T) must also be rejected
  const q = Quaternion.fromAxisAngle([1, 1, 1], 0.7);
  const rotatedUnphysical = Inertia.transformTensor(diagUnphysical, q);
  assert.throws(
    () => Inertia.validateTensor(rotatedUnphysical),
    /triangle inequality/i,
    'validateTensor must reject rotated unphysical inertia tensor'
  );

  // Physical flat-plate limit diag(1, 1, 2) must still be accepted
  assert.strictEqual(Inertia.validateTensor([1, 0, 0, 0, 1, 0, 0, 0, 2]), true);
}

console.log('Passed all 22 Reality 3D rotational dynamics falsification checks cleanly.');
