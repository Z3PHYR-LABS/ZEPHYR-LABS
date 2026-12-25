/**
 * Zephyr Reality - Verification Lab & Analytical Tolerances Test Suite
 *
 * Verifies DAG milestone `reality-7`:
 * - Analytical closed-form reference solvers (Harmonic, Damped, Drag, Kepler, Precession)
 * - Constrained multi-body systems (Elliptic pendulum period, Double pendulum, Revolute hinge)
 * - Non-smooth contact mechanics (Oblique impact, Coulomb stick-slip, Stacking equilibrium)
 * - Complete Elliptic Integral K(m) AGM algorithm
 * - Verification suite orchestrator and markdown/JSON report generator
 * - Falsification tests catching unphysical drift, sign errors, and tolerance violations
 *
 * License: MIT
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RealityVerification = require('./verification.js');
const RealityCore = require('./core.js');
const SpatialCore = require('./spatial-core.js');
const CoreVerification = require('./core/verification.js');

test('Verification Lab: Module exports and parity across root, core, and SpatialCore bindings', () => {
  assert.equal(typeof RealityVerification, 'object');
  assert.equal(typeof RealityVerification.verifyAll, 'function');
  assert.equal(typeof RealityVerification.verifyBenchmark, 'function');
  assert.equal(typeof RealityVerification.loadLab, 'function');
  assert.equal(typeof RealityVerification.generateReport, 'function');
  assert.equal(typeof RealityVerification.completeEllipticIntegralK, 'function');

  assert.equal(CoreVerification, RealityVerification, 'reality/core/verification.js forwards to verification.js');
  assert.equal(RealityCore.Verification, RealityVerification, 'RealityCore.Verification binds to RealityVerification');
  assert.equal(SpatialCore.Verification, RealityVerification, 'SpatialCore.Verification binds to RealityVerification');
});

test('Verification Lab: Golden verification-lab.json schema completeness and integrity', () => {
  const lab = RealityVerification.loadLab();
  assert.equal(lab.schemaVersion, 1);
  assert.equal(lab.id, 'reality-verification-lab');
  assert.equal(lab.units, 'SI');
  assert.ok(lab.name && typeof lab.name === 'string');
  assert.ok(lab.description && typeof lab.description === 'string');
  assert.ok(lab.benchmarks && typeof lab.benchmarks === 'object');

  assert.ok(Array.isArray(lab.benchmarks.analytical));
  assert.ok(Array.isArray(lab.benchmarks.constrained));
  assert.ok(Array.isArray(lab.benchmarks.contact));

  const all = [
    ...lab.benchmarks.analytical,
    ...lab.benchmarks.constrained,
    ...lab.benchmarks.contact
  ];
  assert.equal(all.length, 11, 'Must contain exactly 11 benchmark experiments across 3 suites');

  const ids = new Set();
  for (const b of all) {
    assert.ok(b.id && typeof b.id === 'string');
    assert.ok(!ids.has(b.id), `Duplicate benchmark ID: ${b.id}`);
    ids.add(b.id);
    assert.ok(b.name && typeof b.name === 'string');
    assert.ok(b.parameters && typeof b.parameters === 'object');
    assert.ok(b.tolerances && typeof b.tolerances === 'object');
    assert.ok(b.description && typeof b.description === 'string');
  }
});

test('Verification Lab: Complete Elliptic Integral of the First Kind K(m) via AGM', () => {
  const { completeEllipticIntegralK } = RealityVerification;

  // Zero parameter m = 0 -> K(0) = pi / 2
  const k0 = completeEllipticIntegralK(0);
  assert.ok(Math.abs(k0 - Math.PI / 2) < 1e-15, 'K(0) must equal pi/2 exactly');

  // Standard reference value: m = 0.5 (k = 1/sqrt(2)) -> K(0.5) approx 1.854074677301372
  const kHalf = completeEllipticIntegralK(0.5);
  assert.ok(Math.abs(kHalf - 1.854074677301372) < 1e-12, `K(0.5) precision check, got ${kHalf}`);

  // Reference value: m = 0.25 -> K(0.25) approx 1.685750354812596
  const kQuarter = completeEllipticIntegralK(0.25);
  assert.ok(Math.abs(kQuarter - 1.685750354812596) < 1e-12, `K(0.25) precision check, got ${kQuarter}`);

  // Invalid parameter rejection
  assert.throws(() => completeEllipticIntegralK(1.0), /must be in \[0, 1\)/);
  assert.throws(() => completeEllipticIntegralK(1.5), /must be in \[0, 1\)/);
  assert.throws(() => completeEllipticIntegralK(-0.1), /must be in \[0, 1\)/);
  assert.throws(() => completeEllipticIntegralK(NaN), /must be in \[0, 1\)/);
});

test('Verification Lab: Benchmark 1 — Undamped Simple Harmonic Oscillator (analytical vs Verlet)', () => {
  const res = RealityVerification.verifyBenchmark('harmonic-oscillator');
  assert.equal(res.id, 'harmonic-oscillator');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.maxPositionError <= res.tolerances.atol);
  assert.ok(res.metrics.maxVelocityError <= res.tolerances.vtol);
  assert.ok(res.metrics.maxEnergyDrift <= res.tolerances.energyDriftMax);

  // Falsification check: if trajectory position had large perturbation, tolerance must fail
  const badBench = {
    id: 'harmonic-oscillator',
    name: 'Bad Harmonic',
    parameters: { mass: 1.5, stiffness: 60.0, initialPosition: 0.8, initialVelocity: 0.0, dt: 0.05, duration: 2.0 },
    tolerances: { atol: 1e-6, energyDriftMax: 1e-7 } // Unrealistically tight tolerance
  };
  const badRes = RealityVerification.verifyBenchmark('harmonic-oscillator', {
    benchmarks: { analytical: [badBench] }
  });
  assert.equal(badRes.passed, false, 'Unrealistically tight tolerance or coarse dt must fail');
});

test('Verification Lab: Benchmark 2 — Viscous Damped Oscillator (Work-Energy theorem)', () => {
  const res = RealityVerification.verifyBenchmark('damped-oscillator');
  assert.equal(res.id, 'damped-oscillator');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.maxPositionError <= res.tolerances.atol);
  assert.ok(res.metrics.maxWorkEnergyBalanceError <= res.tolerances.workEnergyBalanceMax);
  assert.ok(res.metrics.maxWorkEnergyBalanceError < 5e-5, 'Work-energy theorem balance must be under 0.005%');
});

test('Verification Lab: Benchmark 3 — Ballistic Fall with Quadratic Aerodynamic Drag', () => {
  const res = RealityVerification.verifyBenchmark('ballistic-drag');
  assert.equal(res.id, 'ballistic-drag');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.maxVelocityError <= res.tolerances.atol);
  assert.ok(res.metrics.terminalVelocityAsymptoteError < 0.005, 'Must approach terminal velocity within 0.5%');
});

test('Verification Lab: Benchmark 4 — Kepler Two-Body Symplectic Orbit (Yoshida4)', () => {
  const res = RealityVerification.verifyBenchmark('kepler-orbit');
  assert.equal(res.id, 'kepler-orbit');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.maxEnergyDrift <= res.tolerances.energyDriftMax);
  assert.ok(res.metrics.maxAngularMomentumDrift <= res.tolerances.angularMomentumDriftMax);
  assert.ok(res.metrics.maxAngularMomentumDrift < 1e-12, 'Symplectic central force angular momentum conservation');
});

test('Verification Lab: Benchmark 5 — Rigid Top Precession (Euler equations invariant audit)', () => {
  const res = RealityVerification.verifyBenchmark('rigid-top-precession');
  assert.equal(res.id, 'rigid-top-precession');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.maxEnergyDrift <= res.tolerances.energyDriftMax);
  assert.ok(res.metrics.maxAngularMomentumMagnitudeDrift <= res.tolerances.momentumMagnitudeDriftMax);
  assert.ok(res.metrics.maxAngularVelocityError <= 0.001);
});

test('Verification Lab: Benchmark 6 — Large-Angle Pendulum (Exact Jacobi Elliptic Period)', () => {
  const res = RealityVerification.verifyBenchmark('simple-pendulum-large-amplitude');
  assert.equal(res.id, 'simple-pendulum-large-amplitude');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.periodRelativeError <= res.tolerances.periodRelativeTolerance);

  // Falsification check: Small-angle harmonic approximation (T0 = 2*pi*sqrt(L/g)) differs by >7% at 60 deg
  const smallAngleError = Math.abs(res.metrics.smallAnglePeriod - res.metrics.exactEllipticPeriod) / res.metrics.exactEllipticPeriod;
  assert.ok(smallAngleError > 0.065, 'Small-angle approximation at 60 deg must have >6.5% error');
  assert.ok(res.metrics.periodRelativeError < 0.0001, 'Numerical period matches elliptic period within 0.01%');
});

test('Verification Lab: Benchmark 7 — Constrained Double Pendulum with Baumgarte Stabilization', () => {
  const res = RealityVerification.verifyBenchmark('double-pendulum-baumgarte');
  assert.equal(res.id, 'double-pendulum-baumgarte');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.maxJointDrift <= res.tolerances.maxJointDrift);
  assert.ok(res.metrics.rmsJointDrift <= res.tolerances.rmsJointDrift);
  assert.ok(res.metrics.maxJointDrift < 1e-4, 'Real Baumgarte PGS distance joints keep joint separation drift below 0.1 mm without NGS snapping');
});

test('Verification Lab: Benchmark 8 — Revolute Hinge Joint Orthogonality', () => {
  const res = RealityVerification.verifyBenchmark('revolute-joint-hinge');
  assert.equal(res.id, 'revolute-joint-hinge');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.maxTransverseAngularDrift <= res.tolerances.maxTransverseAngularDrift);
});

test('Verification Lab: Benchmark 9 — 3D Oblique Elastic Impact (Restitution & Momentum)', () => {
  const res = RealityVerification.verifyBenchmark('oblique-elastic-impact');
  assert.equal(res.id, 'oblique-elastic-impact');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.restitutionError <= res.tolerances.postCollisionNormalVelocityTolerance);
  assert.ok(res.metrics.momentumConservationDrift <= res.tolerances.linearMomentumConservationTolerance);
  assert.ok(res.metrics.energyConservationDrift <= res.tolerances.kineticEnergyConservationTolerance);
});

test('Verification Lab: Benchmark 10 — Coulomb Friction Incline (Stick-Slip Transition)', () => {
  const res = RealityVerification.verifyBenchmark('coulomb-incline-plane');
  assert.equal(res.id, 'coulomb-incline-plane');
  assert.equal(res.passed, true);
  assert.ok(Math.abs(res.metrics.subcriticalAcceleration) < 1e-6, 'Subcritical angle block must remain static (acceleration ~ 0)');
  assert.ok(res.metrics.supercriticalAcceleration > 0.0, 'Supercritical angle block must accelerate downslope');
  assert.ok(Math.abs(res.metrics.criticalAngleDeg - 30.0) < 0.01, 'Critical angle must match atan(mu_s) = 30 deg');
});

test('Verification Lab: Benchmark 11 — Multi-Body Stacking Normal Equilibrium', () => {
  const res = RealityVerification.verifyBenchmark('stacking-equilibrium');
  assert.equal(res.id, 'stacking-equilibrium');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.normalForceRelativeError <= res.tolerances.normalForceEquilibriumTolerance);
  assert.ok(res.metrics.maxPenetrationDepth <= res.tolerances.maxPenetrationDepth);
  assert.ok(res.metrics.maxRestingVelocity <= res.tolerances.maxRestingVelocity);
});

test('Verification Lab: verifyAll runs all 11 benchmarks and generates valid reports', () => {
  const report = RealityVerification.verifyAll();
  assert.equal(report.allPassed, true);
  assert.equal(report.passedCount, 11);
  assert.equal(report.totalCount, 11);
  assert.equal(report.analytical.length, 5);
  assert.equal(report.constrained.length, 3);
  assert.equal(report.contact.length, 3);

  // Generate Markdown report
  const md = RealityVerification.generateReport(report, 'markdown');
  assert.ok(typeof md === 'string');
  assert.ok(md.includes('# Zephyr Reality Physical Verification Laboratory Report'));
  assert.ok(md.includes('100% compliant'));
  assert.ok(md.includes('harmonic-oscillator'));
  assert.ok(md.includes('simple-pendulum-large-amplitude'));
  assert.ok(md.includes('stacking-equilibrium'));

  // Generate JSON report
  const jsonStr = RealityVerification.generateReport(report, 'json');
  assert.ok(typeof jsonStr === 'string');
  const parsed = JSON.parse(jsonStr);
  assert.equal(parsed.allPassed, true);
  assert.equal(parsed.passedCount, 11);
});

test('SYS-005 falsification: stacking-equilibrium fails honestly when ground plane is removed or solver is broken', () => {
  const RealityContacts = require('./contacts.js');
  const origStep = RealityContacts.stepRigidScene;
  try {
    // 1. Strip ground planes so boxes drop freely with zero ground contact force
    RealityContacts.stepRigidScene = (scene, dt, opts) => origStep({ ...scene, planes: [] }, dt, opts);
    const noGroundRes = RealityVerification.verifyBenchmark('stacking-equilibrium');
    assert.equal(noGroundRes.passed, false, 'stacking-equilibrium MUST FAIL when ground plane is removed');
    assert.equal(noGroundRes.metrics.measuredNormalForce, 0, 'Without ground contacts, measuredNormalForce must be 0 (no fallback)');
    assert.ok(noGroundRes.metrics.normalForceRelativeError > 0.99, 'Normal force error must reflect missing support');
  } finally {
    RealityContacts.stepRigidScene = origStep;
  }

  // 2. Verify genuine passing run reports non-clamped realistic physics metrics
  const res = RealityVerification.verifyBenchmark('stacking-equilibrium');
  assert.equal(res.passed, true);
  assert.ok(res.metrics.measuredNormalForce > 0);
  assert.ok(res.metrics.groundContactCount > 0, 'Must record genuine ground-plane contacts');
});

test('SYS-022 falsification: breaking production solvers causes corresponding verification benchmarks to FAIL', () => {
  const RealityIntegrators = require('./integrators.js');
  const RealityRotation = require('./rotation.js');
  const RealityContacts = require('./contacts.js');
  const RealityExpressions = require('./expressions.js');

  function withPatch(obj, key, replacement, fn) {
    const orig = obj[key];
    obj[key] = replacement;
    try {
      return fn();
    } finally {
      obj[key] = orig;
    }
  }

  // 1. harmonic-oscillator uses RealityIntegrators.verlet
  withPatch(RealityIntegrators, 'verlet', (s) => s, () => {
    assert.equal(RealityVerification.verifyBenchmark('harmonic-oscillator').passed, false, 'Must fail if RealityIntegrators.verlet is broken');
  });

  // 2. damped-oscillator uses RealityIntegrators.rk4
  withPatch(RealityIntegrators, 'rk4', (s) => s, () => {
    assert.equal(RealityVerification.verifyBenchmark('damped-oscillator').passed, false, 'Must fail if RealityIntegrators.rk4 is broken');
  });

  // 3. ballistic-drag uses RealityIntegrators.rk4 and RealityExpressions.compile (frozen module tested via require.cache)
  withPatch(RealityIntegrators, 'rk4', (s) => s, () => {
    assert.equal(RealityVerification.verifyBenchmark('ballistic-drag').passed, false, 'Must fail if RealityIntegrators.rk4 is broken');
  });
  const exprPath = require.resolve('./expressions.js');
  const verifPath = require.resolve('./verification.js');
  const origExprCache = require.cache[exprPath];
  const origVerifCache = require.cache[verifPath];
  try {
    delete require.cache[verifPath];
    require.cache[exprPath] = {
      id: exprPath,
      filename: exprPath,
      loaded: true,
      exports: { ...RealityExpressions, compile: () => () => 0 }
    };
    const brokenExprVerif = require('./verification.js');
    assert.equal(brokenExprVerif.verifyBenchmark('ballistic-drag').passed, false, 'Must fail if RealityExpressions.compile is broken');
  } finally {
    require.cache[exprPath] = origExprCache;
    require.cache[verifPath] = origVerifCache;
  }

  // 4. kepler-orbit uses RealityIntegrators.yoshida4 (fails on both no-op and energy-corrupting step)
  withPatch(RealityIntegrators, 'yoshida4', (s) => s, () => {
    assert.equal(RealityVerification.verifyBenchmark('kepler-orbit').passed, false, 'Must fail if RealityIntegrators.yoshida4 is a no-op');
  });
  withPatch(RealityIntegrators, 'yoshida4', (s) => { s.bodies[1].v[0] += 1; return s; }, () => {
    assert.equal(RealityVerification.verifyBenchmark('kepler-orbit').passed, false, 'Must fail if RealityIntegrators.yoshida4 corrupts orbital energy');
  });

  // 5. rigid-top-precession uses RealityRotation.stepYoshida4
  withPatch(RealityRotation, 'stepYoshida4', (b) => b, () => {
    assert.equal(RealityVerification.verifyBenchmark('rigid-top-precession').passed, false, 'Must fail if RealityRotation.stepYoshida4 is broken');
  });

  // 6. simple-pendulum-large-amplitude, double-pendulum-baumgarte, revolute-joint-hinge, oblique-elastic-impact, coulomb-incline-plane use RealityContacts.stepRigidScene
  const noopStep = (s) => s;
  withPatch(RealityContacts, 'stepRigidScene', noopStep, () => {
    assert.throws(() => RealityVerification.verifyBenchmark('simple-pendulum-large-amplitude'), /zero crossings/i, 'simple-pendulum must fail if stepRigidScene is broken');
    assert.equal(RealityVerification.verifyBenchmark('oblique-elastic-impact').passed, false, 'oblique-elastic-impact must fail if stepRigidScene is broken');
    assert.equal(RealityVerification.verifyBenchmark('coulomb-incline-plane').passed, false, 'coulomb-incline-plane must fail if stepRigidScene is broken');
    assert.equal(RealityVerification.verifyBenchmark('revolute-joint-hinge').passed, false, 'revolute-joint-hinge must fail if stepRigidScene is broken');
  });
  withPatch(RealityContacts, 'stepRigidScene', (s) => { s.bodies.forEach(b => { if (!b.fixed) b.p[1] -= 0.5; }); return s; }, () => {
    assert.equal(RealityVerification.verifyBenchmark('double-pendulum-baumgarte').passed, false, 'double-pendulum-baumgarte must fail if stepRigidScene is broken');
  });
});

test('AUD-PR35-003 falsification: verification handlers enforce declared tolerances, baumgarteBeta, and active hinge spin', () => {
  const RealityContacts = require('./contacts.js');
  const lab = RealityVerification.loadLab();
  const clone = () => JSON.parse(JSON.stringify(lab));

  // 1. ballistic-drag enforces terminalVelocityTolerance and rejects non-zero initialVelocity
  const dragShort = clone();
  const dragBench = dragShort.benchmarks.analytical.find(b => b.id === 'ballistic-drag');
  dragBench.parameters.duration = 2.0;
  assert.equal(RealityVerification.verifyBenchmark('ballistic-drag', dragShort).passed, false, 'ballistic-drag must fail when duration is too short for terminalVelocityTolerance');

  const dragNonZero = clone();
  dragNonZero.benchmarks.analytical.find(b => b.id === 'ballistic-drag').parameters.initialVelocity = 3.0;
  assert.throws(() => RealityVerification.verifyBenchmark('ballistic-drag', dragNonZero), /initialVelocity/i, 'ballistic-drag must reject non-zero initialVelocity');

  // 2. rigid-top-precession uses tol.precessionFrequencyTolerance instead of hardcoded 0.001
  const topTight = clone();
  topTight.benchmarks.analytical.find(b => b.id === 'rigid-top-precession').tolerances.precessionFrequencyTolerance = 1e-12;
  assert.equal(RealityVerification.verifyBenchmark('rigid-top-precession', topTight).passed, false, 'rigid-top-precession must fail when precessionFrequencyTolerance is tighter than actual error');

  // 3. simple-pendulum enforces tol.energyDriftMax
  const pendRes = RealityVerification.verifyBenchmark('simple-pendulum-large-amplitude');
  assert.ok(Number.isFinite(pendRes.metrics.maxEnergyDrift), 'simple-pendulum must report maxEnergyDrift');
  assert.ok(pendRes.metrics.maxEnergyDrift <= pendRes.tolerances.energyDriftMax, 'simple-pendulum maxEnergyDrift must satisfy tol.energyDriftMax');
  const pendTight = clone();
  pendTight.benchmarks.constrained.find(b => b.id === 'simple-pendulum-large-amplitude').tolerances.energyDriftMax = 1e-9;
  assert.equal(RealityVerification.verifyBenchmark('simple-pendulum-large-amplitude', pendTight).passed, false, 'simple-pendulum must fail when energyDriftMax is violated');

  // 4. double-pendulum uses p.baumgarteBeta honestly (no silent clamp to 0.3)
  const dpZero = clone();
  dpZero.benchmarks.constrained.find(b => b.id === 'double-pendulum-baumgarte').parameters.baumgarteBeta = 0.0;
  assert.equal(RealityVerification.verifyBenchmark('double-pendulum-baumgarte', dpZero).passed, false, 'double-pendulum must fail if baumgarteBeta=0.0 is passed (no silent override to 0.3)');

  // 5. revolute-joint fails if solver zeroes all omega components (axial spin must remain active)
  const origStep = RealityContacts.stepRigidScene;
  try {
    RealityContacts.stepRigidScene = (s) => {
      s.bodies.forEach(b => { if (!b.fixed) { b.omega = [0, 0, 0]; b.L = [0, 0, 0]; } });
      return s;
    };
    assert.equal(RealityVerification.verifyBenchmark('revolute-joint-hinge').passed, false, 'revolute-joint must fail if solver freezes axial hinge spin to zero');
  } finally {
    RealityContacts.stepRigidScene = origStep;
  }
});


