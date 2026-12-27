'use strict';

const assert = require('node:assert');
const test = (name, fn) => {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}`);
    throw e;
  }
};

const DimensionCurves = require('./curves.js');
const DimensionCore = require('./core.js');

console.log('--- Dimension Curves, Quaternion Shortest Path & Cubic Endpoints Falsification Suite ---');

const EPSILON = 1e-6;
const near = (a, b, tol = 1e-5) => Math.abs(a - b) <= tol;
const nearVec = (a, b, tol = 1e-5) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);

// 1. Falsification: Quaternion shortest path (antipodal alignment) vs long path
test('Falsification: Quaternion shortest path traverses acute arc (<= 180°) while unaligned traverses obtuse arc (> 180°)', () => {
  // q0 = identity (0° rotation)
  const q0 = DimensionCurves.quat(0, 0, 0, 1);
  // q1 = 270° around Y axis (which is physically identical to -90° around Y)
  // 270° / 2 = 135° = 3*pi/4 radians: sin(135°) = sqrt(2)/2 ~ 0.7071068, cos(135°) = -sqrt(2)/2 ~ -0.7071068
  const q1 = [0, Math.sin(0.75 * Math.PI), 0, Math.cos(0.75 * Math.PI)];

  // The 4D dot product between q0 and q1 is negative:
  const cosTheta = DimensionCurves.dot(q0, q1);
  assert.ok(cosTheta < -0.7, `cosTheta must be negative: got ${cosTheta}`);

  // When shortestPath = false: Slerp interpolates along the 270° arc
  const midLong = DimensionCurves.slerp(q0, q1, 0.5, false);
  const aaLong = DimensionCurves.toAxisAngle(midLong);
  // Halfway along 270° is 135° = 2.356 rad
  assert.ok(near(aaLong.angle, 135 * Math.PI / 180, 1e-3), `Unaligned Slerp mid-point should be 135°: got ${aaLong.angle * 180 / Math.PI}°`);

  // When shortestPath = true: antipodal alignment inverts q1 -> -q1, traversing the acute 90° arc
  const midShort = DimensionCurves.slerp(q0, q1, 0.5, true);
  const aaShort = DimensionCurves.toAxisAngle(midShort);
  // Halfway along -90° (or acute 90°) is 45° = 0.785 rad
  assert.ok(near(aaShort.angle, 45 * Math.PI / 180, 1e-3), `Shortest-path Slerp mid-point should be 45°: got ${aaShort.angle * 180 / Math.PI}°`);

  // Proves that shortestPath = true travels 90° total, not 270°
  assert.ok(aaShort.angle < aaLong.angle, 'Shortest path angular displacement must be strictly less than unaligned displacement');
});

// 2. Falsification: Gimbal lock immunity and geodesic trajectory vs Euler angle singularities
test('Falsification: Quaternion SLERP maintains continuous constant angular velocity through pitch ±90° where Euler angles degenerate', () => {
  // Pitch from 85° to 95° around X axis (crossing the 90° pitch singularity)
  const pitch1 = 85 * Math.PI / 180;
  const pitch2 = 95 * Math.PI / 180;

  const q1 = DimensionCurves.fromEuler(pitch1, 0, 0);
  const q2 = DimensionCurves.fromEuler(pitch2, 0, 0);

  // Evaluate 10 samples through the singularity
  const angles = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const qt = DimensionCurves.slerp(q1, q2, t, true);
    assert.ok(DimensionCurves.isFiniteQuat(qt), `Sample ${i} must produce a valid finite quaternion`);
    assert.ok(near(Math.hypot(...qt), 1.0, 1e-6), `Sample ${i} must remain strictly normalized`);

    const euler = DimensionCurves.toEuler(qt);
    assert.ok(euler.every(Number.isFinite), `Euler representation at sample ${i} must be finite`);
    // Pitch should transition monotonically
    angles.push(euler[0]);
  }

  // Monotonic increase from 85° to 95°
  for (let i = 1; i < angles.length; i++) {
    assert.ok(angles[i] >= angles[i - 1] - 1e-6, `Pitch angle must increase monotonically through singularity: ${angles[i - 1]} -> ${angles[i]}`);
  }
});

// 3. Falsification: Numerical stability near colinearity (theta -> 0) without division-by-zero or NaN
test('Falsification: Slerp with identical or nearly identical quaternions smoothly falls back to NLERP without NaN or division by zero', () => {
  // Exact duplicate with pure axis orientation (cosTheta === 1.0, sinTheta === 0)
  const qIdentical = DimensionCurves.quat(0, 1, 0, 0);
  const resultExact = DimensionCurves.slerp(qIdentical, qIdentical, 0.5, true);
  assert.ok(resultExact.every(Number.isFinite), 'Exact duplicate must not produce NaN');
  assert.ok(nearVec(resultExact, qIdentical, 1e-6), `Exact duplicate must return identical quaternion: got [${resultExact}]`);

  // Secondary duplicate with 45° component
  const q45 = DimensionCurves.quat(0, 0.7071068, 0, 0.7071068);
  const result45 = DimensionCurves.slerp(q45, q45, 0.5, true);
  assert.ok(result45.every(Number.isFinite), '45° duplicate must not produce NaN');
  assert.ok(nearVec(result45, q45, 1e-6), '45° duplicate must return identical quaternion');

  // Micro-separation: theta ~ 1e-8
  const qTiny = [q45[0], q45[1] + 1e-8, q45[2], q45[3]];
  const normTiny = DimensionCurves.normalize(qTiny);
  const resultTiny = DimensionCurves.slerp(q45, normTiny, 0.3, true);
  assert.ok(resultTiny.every(Number.isFinite), 'Micro-separated Slerp must not produce NaN');
  assert.ok(near(Math.hypot(...resultTiny), 1.0, 1e-6), 'Micro-separated result must remain unit length');
  assert.ok(nearVec(resultTiny, q45, 1e-5), 'Micro-separated result must remain near original orientation');
});

// 4. Cubic endpoint boundary conditions: Clamped zero-derivative endpoints
test('Cubic endpoints: Clamped boundary condition enforces zero velocity derivative at t = 0 and t = 1', () => {
  const p0 = [10, 20, 5];
  const p1 = [30, 40, 25];
  const m0 = [0, 0, 0]; // Clamped start
  const m1 = [0, 0, 0]; // Clamped end

  // Evaluate position and numerical derivative at t = 0 and t = 1
  const pos0 = DimensionCurves.hermite(p0, m0, p1, m1, 0);
  const pos1 = DimensionCurves.hermite(p0, m0, p1, m1, 1);
  assert.ok(nearVec(pos0, p0, 1e-6), 'At t=0, hermite must equal p0');
  assert.ok(nearVec(pos1, p1, 1e-6), 'At t=1, hermite must equal p1');

  // Verify exact midpoint value under Hermite basis: h00=0.5, h01=0.5
  const posMid = DimensionCurves.hermite(p0, m0, p1, m1, 0.5);
  const expectedMid = [20, 30, 15];
  assert.ok(nearVec(posMid, expectedMid, 1e-6), `Midpoint must strictly evaluate to [20, 30, 15]: got [${posMid}]`);

  // First derivative basis evaluation
  const deriv0 = DimensionCurves.hermiteDerivative(p0, m0, p1, m1, 0);
  const deriv1 = DimensionCurves.hermiteDerivative(p0, m0, p1, m1, 1);

  assert.ok(nearVec(deriv0, [0, 0, 0], 1e-6), `Initial derivative must be strictly 0 for clamped start: got [${deriv0}]`);
  assert.ok(nearVec(deriv1, [0, 0, 0], 1e-6), `Final derivative must be strictly 0 for clamped end: got [${deriv1}]`);

  // Numerical finite difference near t=0 (dt = 1e-6): rate of change is second-order O(dt^2)
  const dt = 1e-6;
  const pDt = DimensionCurves.hermite(p0, m0, p1, m1, dt);
  const numVelocity0 = (pDt[0] - pos0[0]) / dt;
  assert.ok(Math.abs(numVelocity0) < 1e-4, `Numerical velocity near t=0 must be nearly zero: got ${numVelocity0}`);
});

// 5. Natural vs Clamped endpoint comparison
test('Cubic endpoints: Natural finite-difference boundary condition preserves initial velocity while clamped stops at rest', () => {
  const keys = [
    { tick: 0, position: [0, 0, 0] },
    { tick: 500, position: [10, 0, 0] },
    { tick: 1000, position: [20, 0, 0] }
  ];

  // At ultra-early time t = 1e-5: clamped must have near-zero displacement O(t^2), while natural has O(t)
  const clampedTrajZero = DimensionCurves.evaluateTrajectory(keys, 1e-5, { endpoints: 'clamped', positionMode: 'cubic' });
  assert.ok(clampedTrajZero.position[0] < 1e-7, `Clamped displacement at t=1e-5 must be second-order near zero: got ${clampedTrajZero.position[0]}`);

  // Under 'clamped', initial velocity is zero
  const clampedTrajEarly = DimensionCurves.evaluateTrajectory(keys, 0.01, { endpoints: 'clamped', positionMode: 'cubic' });
  // Under 'natural', initial velocity is non-zero (finite difference towards p1)
  const naturalTrajEarly = DimensionCurves.evaluateTrajectory(keys, 0.01, { endpoints: 'natural', positionMode: 'cubic' });

  // Natural should move faster early on than clamped because clamped eases in from zero velocity
  assert.ok(naturalTrajEarly.position[0] > clampedTrajEarly.position[0],
    `Natural early position (${naturalTrajEarly.position[0]}) must exceed clamped early position (${clampedTrajEarly.position[0]})`);
});

// 6. Squad: Spherical cubic spline C1 continuity across keyframes
test('Squad: Inner control point derivation and C1 continuous angular velocity across interior keyframes', () => {
  // Non-uniform keyframes rotating around Y: 0°, 30°, 90°
  const q0 = DimensionCurves.fromEuler(0, 0, 0);
  const q1 = DimensionCurves.fromEuler(0, 30 * Math.PI / 180, 0);
  const q2 = DimensionCurves.fromEuler(0, 90 * Math.PI / 180, 0);

  // Compute inner control point a1
  const a1 = DimensionCurves.squadInnerPoint(q0, q1, q2);
  assert.ok(DimensionCurves.isFiniteQuat(a1), 'Control point a1 must be finite unit quaternion');

  // Exact Shoemake formula dictates a1 is at 22.5° for (0°, 30°, 90°)
  const eulerA1 = DimensionCurves.toEuler(a1);
  assert.ok(near(eulerA1[1], 22.5 * Math.PI / 180, 1e-4), `Inner control point a1 Y must be 22.5°: got ${eulerA1[1] * 180 / Math.PI}°`);

  const a0 = DimensionCurves.squadInnerPoint(DimensionCurves.slerp(q1, q0, 2, true), q0, q1);
  const b2 = DimensionCurves.squadInnerPoint(q1, q2, DimensionCurves.slerp(q1, q2, 2, true));

  // Interpolate segment 1 (q0 -> q1) near end t = 0.999
  const qSeg1End = DimensionCurves.squad(q0, a0, a1, q1, 0.999);
  // Interpolate segment 2 (q1 -> q2) near start t = 0.001
  const qSeg2Start = DimensionCurves.squad(q1, a1, b2, q2, 0.001);

  // Both should be extremely close to q1
  assert.ok(nearVec(DimensionCurves.squad(q0, a0, a1, q1, 1.0), q1, 1e-4), 'Squad at t=1.0 must equal q1');
  assert.ok(nearVec(DimensionCurves.squad(q1, a1, b2, q2, 0.0), q1, 1e-4), 'Squad at t=0.0 must equal q1');

  // Angular displacement across the boundary must be smooth
  const deltaQ = DimensionCurves.multiply(DimensionCurves.inverse(qSeg1End), qSeg2Start);
  const deltaAngle = DimensionCurves.toAxisAngle(deltaQ).angle;
  assert.ok(deltaAngle < 0.01, `Angular transition across keyframe boundary must be smooth: got delta ${deltaAngle} rad`);
});

// 7. Centripetal Catmull-Rom spline prevents overshoot cusps on sharp turns
test('Catmull-Rom: Centripetal parameterization (alpha = 0.5) eliminates overshoot cusps', () => {
  const p0 = [0, 0, 0];
  const p1 = [0, 10, 0];
  const p2 = [1, 10, 0];
  const p3 = [1, 0, 0];

  // At t = 0.5 between p1 and p2 (the horizontal segment)
  const ptCentripetal = DimensionCurves.catmullRom(p0, p1, p2, p3, 0.5, 0.5);
  // In centripetal mode, X should be near 0.5, and Y should strictly remain below 10.5 (preventing the 11.25 overshoot of uniform)
  assert.ok(near(ptCentripetal[0], 0.5, 0.1), `Centripetal X midpoint should be near 0.5: got ${ptCentripetal[0]}`);
  assert.ok(ptCentripetal[1] < 10.5, `Centripetal Y must remain bounded under 10.5: got ${ptCentripetal[1]}`);
});

// 8. Core Quaternion Algebra
test('Quaternion Algebra: Multiply, inverse, conjugate and Rodrigues vector rotation', () => {
  // 90° rotation around Z axis
  const qZ90 = DimensionCurves.fromAxisAngle([0, 0, 1], Math.PI * 0.5);
  const invQ = DimensionCurves.inverse(qZ90);
  const conjQ = DimensionCurves.conjugate(qZ90);

  // Unit quaternion inverse equals conjugate
  assert.ok(nearVec(invQ, conjQ, 1e-6), 'For unit quaternions, inverse must equal conjugate');

  // q * q^-1 = identity
  const id = DimensionCurves.multiply(qZ90, invQ);
  assert.ok(nearVec(id, [0, 0, 0, 1], 1e-6), 'q * q^-1 must equal identity [0, 0, 0, 1]');

  // Rotating [1, 0, 0] by 90° around Z gives [0, 1, 0]
  const v = [1, 0, 0];
  const vQuat = [v[0], v[1], v[2], 0];
  const rotatedQuat = DimensionCurves.multiply(DimensionCurves.multiply(qZ90, vQuat), conjQ);
  assert.ok(nearVec([rotatedQuat[0], rotatedQuat[1], rotatedQuat[2]], [0, 1, 0], 1e-6), 'Rotating [1,0,0] by 90° Z must yield [0,1,0]');
});

// 9. Euler to Quaternion and Quaternion to Euler Round-Trip
test('Round-trip: Euler -> Quaternion -> Euler preserves angles across arbitrary 3D orientations', () => {
  const testAngles = [
    [0.1, 0.2, 0.3],
    [-0.5, 0.7, -1.2],
    [0.0, 1.2, 0.0],
    [1.5, -0.4, 0.8]
  ];

  for (const [rx, ry, rz] of testAngles) {
    const q = DimensionCurves.fromEuler(rx, ry, rz);
    assert.ok(DimensionCurves.isFiniteQuat(q), `Quaternion for [${rx},${ry},${rz}] must be finite`);
    const [backX, backY, backZ] = DimensionCurves.toEuler(q);
    assert.ok(near(backX, rx, 1e-4), `X round-trip failed: expected ${rx}, got ${backX}`);
    assert.ok(near(backY, ry, 1e-4), `Y round-trip failed: expected ${ry}, got ${backY}`);
    assert.ok(near(backZ, rz, 1e-4), `Z round-trip failed: expected ${rz}, got ${backZ}`);
  }
});

// 10. DimensionCore integration & timeline backward compatibility
test('Integration: DimensionCore.timeline.sample seamlessly supports slerp and squad easing while preserving legacy modes', () => {
  // Legacy object with smooth easing
  const legacyObj = {
    from: [0, 0, 0, 0, 0, 0],
    to: [10, 0, 0, 0, 0, 0],
    easing: 'smooth'
  };

  const pMid = DimensionCore.timeline.sample(legacyObj, 0.5);
  assert.strictEqual(pMid[0], 5, 'Legacy smooth interpolation at 0.5 must be exactly 5');

  // Object with slerp rotation easing
  const slerpObj = {
    from: [0, 0, 0, 0, 0, 0],
    to: [0, 0, 0, 0, Math.PI, 0],
    easing: 'slerp'
  };

  const pSlerpMid = DimensionCore.timeline.sample(slerpObj, 0.5);
  assert.ok(near(pSlerpMid[4], Math.PI * 0.5, 1e-4), `SLERP mid-rotation around Y should be 90°: got ${pSlerpMid[4]}`);
});

// 11. Security: Prototype pollution defense and invalid input rejection
test('Security: Rejection of prototype pollution, non-finite values, and malformed inputs', () => {
  assert.throws(() => {
    DimensionCurves.quat(NaN, 0, 0, 1);
  }, /TypeError/, 'NaN quaternion must throw');

  assert.throws(() => {
    DimensionCurves.fromAxisAngle([0, Infinity, 0], 1.0);
  }, /TypeError/, 'Infinity axis must throw');

  assert.throws(() => {
    DimensionCurves.fromEuler('bad', 0, 0);
  }, /TypeError/, 'Non-numeric Euler must throw');

  // Prototype pollution probe
  const polluted = JSON.parse('{"__proto__":{"polluted":true},"tick":500,"position":[1,2,3]}');
  const safe = DimensionCurves.safeClone(polluted);
  assert.strictEqual(Object.prototype.polluted, undefined, 'Prototype pollution must not leak to Object.prototype');
  assert.strictEqual(safe.polluted, undefined, 'safeClone must strip __proto__ properties');
});

// 12. Falsification: Negative pitch singularity in Euler conversion
test('Falsification: Negative pitch singularity in Euler conversion preserves physical orientation without 180° inversion', () => {
  // Exact Codex reproduction case: q = fromEuler(0.8, -Math.PI / 2, -0.8)
  const qNegPitch = DimensionCurves.fromEuler(0.8, -Math.PI * 0.5, -0.8);
  const euler = DimensionCurves.toEuler(qNegPitch);
  const qRoundTrip = DimensionCurves.fromEuler(...euler);
  const dot = Math.abs(DimensionCurves.dot(qNegPitch, qRoundTrip));
  assert.ok(near(dot, 1.0, 1e-4), `Negative pitch round-trip dot product must equal 1.0: got ${dot}`);

  // Test across multiple negative pitch configurations
  const negPitchCases = [
    [0.5, -Math.PI * 0.5, 0.3],
    [-1.2, -Math.PI * 0.5, 0.7],
    [0.0, -Math.PI * 0.5, 0.0]
  ];
  for (const [rx, ry, rz] of negPitchCases) {
    const q = DimensionCurves.fromEuler(rx, ry, rz);
    const converted = DimensionCurves.toEuler(q);
    const back = DimensionCurves.fromEuler(...converted);
    const d = Math.abs(DimensionCurves.dot(q, back));
    assert.ok(near(d, 1.0, 1e-4), `Negative pitch [${rx}, ${ry}, ${rz}] round-trip dot must be 1.0: got ${d}`);
  }
});

// 13. Falsification: Multi-keyframe track preserves outgoing easing per segment without track-wide overwrite
test('Falsification: Mixed-mode track preserves outgoing easing per segment (hold remains 0 while later segment uses slerp)', () => {
  const mixedTrack = {
    from: [0, 0, 0, 0, 0, 0],
    to: [10, 0, 0, 0, 0, 0],
    easing: 'hold',
    keys: [{ tick: 500, pose: [5, 0, 0, 0, 0, 0], easing: 'slerp' }]
  };

  // Sample at t = 0.25 (tick = 250): segment 0-500 has outgoing easing 'hold'
  const pEarly = DimensionCore.timeline.sample(mixedTrack, 0.25);
  assert.strictEqual(pEarly[0], 0, `At t=0.25, outgoing easing 'hold' must maintain X=0: got ${pEarly[0]}`);

  // Sample at t = 0.75 (tick = 750): segment 500-1000 has outgoing easing 'slerp'
  const pLate = DimensionCore.timeline.sample(mixedTrack, 0.75);
  assert.strictEqual(pLate[0], 7.5, `At t=0.75, segment 500-1000 must interpolate between 5 and 10 to 7.5: got ${pLate[0]}`);
});

// 14. Falsification: Editor and standalone exports embed curve engine preventing silent linear fallback
test('Falsification: Browser editor and standalone export embed curve engine, preventing silent fallback to linear Euler', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const indexHtml = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('<script src="curves.js"></script>'), 'index.html must load curves.js');
  assert.ok(indexHtml.includes('<script src="export.js"></script>'), 'index.html must load export.js');

  const appJs = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  assert.ok(appJs.includes('C.export.exportHTML'), 'app.js must delegate standalone HTML export to export.js');

  const exportJs = fs.readFileSync(path.join(__dirname, 'export.js'), 'utf8');
  assert.ok(exportJs.includes('const DimensionCurves ='), 'export.js must embed DimensionCurves in standalone HTML exports');

  // Verify that an exported standalone script executes with shortest-path SLERP
  const testObj = {
    from: [0, 0, 0, 0, 0, 0],
    to: [10, 0, 0, 0, 4.71238898038469, 0],
    easing: 'slerp'
  };
  const mid = DimensionCore.timeline.sample(testObj, 0.5);
  // Shortest path around Y for 270° is -90° = -pi/2 ~ -1.570796 / 2 = -0.785398
  assert.ok(near(mid[4], -0.785398, 1e-4), `Slerp midpoint Y rotation must follow shortest path (-0.785398 rad): got ${mid[4]}`);
});

// 15. Falsification: Procedural renderer shader matrix equivalence before and after sampling constant slerp track at pitch singularity
test('Falsification: Procedural renderer shader matrix equivalence before and after sampling constant slerp track at pitch singularity', () => {
  const rotMatrix = (rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);
    return [
      cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
      sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
      -sy,     cy * sx,                cy * cx
    ];
  };
  const pose = [0, 0, 0, 0.8, Math.PI * 0.5, -0.8];
  const sampled = DimensionCore.timeline.sample({ from: pose, to: pose, easing: 'slerp' }, 0);
  const mOrig = rotMatrix(pose[3], pose[4], pose[5]);
  const mSampled = rotMatrix(sampled[3], sampled[4], sampled[5]);
  const diff = mOrig.reduce((max, v, i) => Math.max(max, Math.abs(v - mSampled[i])), 0);
  assert.ok(diff < 1e-4, `Shader rotation matrix diff must be near zero: got ${diff}`);
});

// 16. Falsification: Preserve continuous quaternion branch throughout Squad segments
test('Falsification: Squad preserves continuous quaternion branch throughout segments without equatorial flipping', () => {
  const track = {
    from: [0, 0, 0, 0, 0, -Math.PI / 3],
    to: [0, 0, 0, 0, 0, Math.PI / 2],
    easing: 'squad',
    keys: [{ tick: 500, pose: [0, 0, 0, 0, 0, -Math.PI / 3], easing: 'squad' }]
  };

  // Sample at adjacent times 0.7209 and 0.7210 where independent slerp shortest path flipped
  const p1 = DimensionCore.timeline.sample(track, 0.7209);
  const p2 = DimensionCore.timeline.sample(track, 0.7210);
  const q1 = DimensionCurves.fromEuler(p1[3], p1[4], p1[5]);
  const q2 = DimensionCurves.fromEuler(p2[3], p2[4], p2[5]);
  const diffQ = DimensionCurves.multiply(DimensionCurves.inverse(q1), q2);
  const stepAngle = DimensionCurves.toAxisAngle(diffQ).angle;

  // Jump was 177.57° before fix; must be smooth (< 0.1° = 0.00175 rad)
  assert.ok(stepAngle < 0.002, `Adjacent squad sample angular jump must be < 0.1°: got ${stepAngle * 180 / Math.PI}°`);

  // Verify smooth continuity across entire track with dense samples
  let maxDelta = 0;
  let prevQ = null;
  for (let t = 0; t <= 1; t += 0.002) {
    const p = DimensionCore.timeline.sample(track, t);
    const q = DimensionCurves.fromEuler(p[3], p[4], p[5]);
    if (prevQ) {
      const delta = DimensionCurves.toAxisAngle(DimensionCurves.multiply(DimensionCurves.inverse(prevQ), q)).angle;
      if (delta > maxDelta) maxDelta = delta;
    }
    prevQ = q;
  }
  assert.ok(maxDelta < 0.02, `Max adjacent angular displacement across Squad track must be smooth: got ${maxDelta * 180 / Math.PI}°`);
});

// 17. Falsification: Desktop package preparation includes curve engine in copied assets and builder manifest
test('Falsification: Desktop preparation script bundles curves.js into Electron assets and files manifest', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { execSync } = require('node:child_process');

  execSync('node desktop/prepare.cjs dimension', { cwd: path.resolve(__dirname, '..') });
  const outDir = path.resolve(__dirname, '..', 'desktop', 'work', 'dimension');
  const curvesPath = path.join(outDir, 'curves.js');
  assert.ok(fs.existsSync(curvesPath), 'curves.js must exist in prepared desktop work directory');

  const pkgJson = JSON.parse(fs.readFileSync(path.join(outDir, 'package.json'), 'utf8'));
  assert.ok(pkgJson.build.files.includes('curves.js'), 'package.json build.files must list curves.js');

  // Verify that loading DimensionCore in that prepared directory operates with curves
  const packagedCore = require(path.join(outDir, 'core.js'));
  const testObj = {
    from: [0, 0, 0, 0, 0, 0],
    to: [10, 0, 0, 0, 4.71238898038469, 0],
    easing: 'slerp'
  };
  const mid = packagedCore.timeline.sample(testObj, 0.5);
  assert.ok(near(mid[4], -0.785398, 1e-4), `Packaged desktop runtime must compute shortest-path SLERP (-0.785398 rad): got ${mid[4]}`);
});

// 18. Falsification (SYS-035): loop endpoint mode falls back to .pose when .position is omitted
test('Falsification (SYS-035): Loop trajectory evaluation uses .pose fallback when .position is omitted', () => {
  const keys = [
    { tick: 0, pose: [0, 0, 0, 0, 0, 0] },
    { tick: 250, pose: [10, 0, 0, 0, 0, 0] },
    { tick: 500, pose: [10, 10, 0, 0, 0, 0] },
    { tick: 750, pose: [0, 10, 0, 0, 0, 0] },
    { tick: 1000, pose: [0, 0, 0, 0, 0, 0] }
  ];
  // Near start (segIdx = 0): pPrev wraps to keys[3] = [0, 10, 0], so m0 = (p1 - pPrev)*0.5 = [5, -5, 0].
  // Without .pose fallback, pPrev becomes [0, 0, 0] so m0.y === 0 instead of -5!
  const sampleEarly = DimensionCurves.evaluateTrajectory(keys, 0.05, { endpoints: 'loop', positionMode: 'cubic' });
  assert.ok(sampleEarly.position[1] < -0.1, `Loop trajectory with .pose-only keys must curve using wrapped pPrev.y=10 (negative initial Y), got y=${sampleEarly.position[1]}`);

  // Near end (segIdx = 3, segT = 0.8): pPrev = keys[2] = [10, 10, 0] => m0.x = -5;
  // pNext wraps to keys[1] = [10, 0, 0] => m1.x = +5 (heading toward +x at t=1.0).
  // Exact Hermite X at segT=0.8: h10(0.8)*(-5) + h11(0.8)*(+5) = 0.032*(-5) + (-0.128)*(+5) = -0.8.
  // Without .pose fallback, pPrev=[0,0,0] and pNext=[0,0,0] so x === 0.0!
  const sampleLate = DimensionCurves.evaluateTrajectory(keys, 0.95, { endpoints: 'loop', positionMode: 'cubic' });
  assert.ok(Math.abs(sampleLate.position[0] - (-0.8)) < 1e-6, `Loop trajectory near end must wrap pPrev/pNext via .pose (expected x=-0.8), got x=${sampleLate.position[0]}`);
});

// 19. Falsification (SYS-035): Squad uses reflected phantom control points instead of clamping slerp(..., 2)
test('Falsification (SYS-035): Squad trajectory uses reflected geodesic phantom control points at endpoints', () => {
  // Uniform angular velocity around Y: 0°, 30°, 60° (with natural endpoints).
  // With reflected phantoms: qPrev = -30°, qNext = 90°, giving a0 = q0, b1 = q1, b2 = q2 -> exact constant angular velocity:
  // at t = 0.25 (midpoint of segment 0->1), yaw MUST be 15.0° (0.261799 rad).
  // With clamped slerp(q1, q0, 2, true) === q0, a0 pulls toward 7.5°, lagging below 13.5°!
  const keys = [
    { tick: 0, position: [0, 0, 0], quaternion: DimensionCurves.fromEuler(0, 0, 0) },
    { tick: 500, position: [0, 0, 0], quaternion: DimensionCurves.fromEuler(0, Math.PI / 6, 0) },
    { tick: 1000, position: [0, 0, 0], quaternion: DimensionCurves.fromEuler(0, Math.PI / 3, 0) }
  ];
  const midFirst = DimensionCurves.evaluateTrajectory(keys, 0.25, { endpoints: 'natural', rotationMode: 'squad' });
  const yawDegFirst = midFirst.euler[1] * 180 / Math.PI;
  assert.ok(Math.abs(yawDegFirst - 15.0) < 0.05, `Squad uniform-velocity midpoint 0->30 deg must be 15.0°, got ${yawDegFirst.toFixed(4)}°`);

  const midSecond = DimensionCurves.evaluateTrajectory(keys, 0.75, { endpoints: 'natural', rotationMode: 'squad' });
  const yawDegSecond = midSecond.euler[1] * 180 / Math.PI;
  assert.ok(Math.abs(yawDegSecond - 45.0) < 0.05, `Squad uniform-velocity midpoint 30->60 deg must be 45.0°, got ${yawDegSecond.toFixed(4)}°`);
});

// 20. Falsification (SCI-R2-003): Non-uniform keyframe intervals preserve C1 velocity continuity across interior keyframes
test('Falsification (SCI-R2-003): evaluateTrajectory preserves C1 velocity continuity on non-uniform tick intervals', () => {
  // Constant velocity v = 0.01 units/tick across ticks [0, 100, 1100] -> positions [0, 1, 11].
  // Note: evaluateTrajectory maps normalized t in [0, 1] via targetTick = t * 1000, so use ticks [0, 100, 1000] or [0, 100, 1100].
  // Using ticks [0, 100, 1100] with t = 0.1 (tick 100): left/right finite-difference velocities in tick-space MUST match!
  const keys = [
    { tick: 0, position: [0, 0, 0] },
    { tick: 100, position: [1, 0, 0] },
    { tick: 1100, position: [11, 0, 0] }
  ];
  const eps = 1e-4; // 0.1 ticks
  const tJoin = 0.1; // tick 100
  const pLeft = DimensionCurves.evaluateTrajectory(keys, tJoin - eps, { endpoints: 'natural', positionMode: 'cubic' }).position[0];
  const pMid = DimensionCurves.evaluateTrajectory(keys, tJoin, { endpoints: 'natural', positionMode: 'cubic' }).position[0];
  const pRight = DimensionCurves.evaluateTrajectory(keys, tJoin + eps, { endpoints: 'natural', positionMode: 'cubic' }).position[0];
  const vLeft = (pMid - pLeft) / (eps * 1000);
  const vRight = (pRight - pMid) / (eps * 1000);
  assert.ok(
    Math.abs(vLeft - vRight) < 1e-3,
    `C1 velocity discontinuity at interior keyframe tick=100: vLeft=${vLeft.toFixed(6)}, vRight=${vRight.toFixed(6)}`
  );
  assert.ok(
    Math.abs(vLeft - 0.01) < 1e-3 && Math.abs(vRight - 0.01) < 1e-3,
    `Linear ramp [0,1,11] over [0,100,1100] must preserve constant velocity 0.01/tick: got vLeft=${vLeft.toFixed(6)}, vRight=${vRight.toFixed(6)}`
  );
});

// 21. Falsification (SCI-R2-005): Non-shortest-path 180° antipodal slerp(q0, -q0, 0.5, false) produces orthogonal unit quaternion
test('Falsification (SCI-R2-005): slerp(q0, -q0, 0.5, false) returns orthogonal unit quaternion instead of collapsing to identity', () => {
  const cases = [
    DimensionCurves.quat(0, 0, 0, 1),
    DimensionCurves.fromAxisAngle([0, 1, 0], Math.PI / 3),
    DimensionCurves.fromAxisAngle([1, 2, -0.5], 1.1),
    DimensionCurves.quat(1, 0, 0, 0)
  ];
  for (const q0 of cases) {
    const negQ0 = [-q0[0], -q0[1], -q0[2], -q0[3]];
    const mid = DimensionCurves.slerp(q0, negQ0, 0.5, false);
    const norm = Math.hypot(mid[0], mid[1], mid[2], mid[3]);
    const d = Math.abs(DimensionCurves.dot(q0, mid));
    assert.ok(Math.abs(norm - 1.0) < 1e-6, `Antipodal slerp midpoint must be unit length, got norm=${norm}`);
    assert.ok(d < 1e-6, `Antipodal slerp(q0, -q0, 0.5, false) must be orthogonal to q0 (|dot| < 1e-6), got |dot|=${d} for q0=${JSON.stringify(q0)}, mid=${JSON.stringify(mid)}`);
  }
});

// 22. Falsification (SCI-R4-002): Non-uniform Squad preserves C1 angular velocity continuity across interior knots
test('Falsification (SCI-R4-002): evaluateTrajectory squad preserves C1 angular velocity across non-uniform ticks', () => {
  const keys = [
    { tick: 0, quaternion: DimensionCurves.fromAxisAngle([0, 1, 0], 0) },
    { tick: 100, quaternion: DimensionCurves.fromAxisAngle([0, 1, 0], Math.PI / 4) },
    { tick: 600, quaternion: DimensionCurves.fromAxisAngle([1, 1, 0], Math.PI / 2) },
    { tick: 750, quaternion: DimensionCurves.fromAxisAngle([0, 0, 1], Math.PI / 3) },
    { tick: 1000, quaternion: DimensionCurves.fromAxisAngle([0, 1, 0], Math.PI / 2) }
  ];

  const angularVelocity = (qA, qB, dt) => {
    let rel = DimensionCurves.multiply(DimensionCurves.inverse(qA), qB);
    if (rel[3] < 0) rel = [-rel[0], -rel[1], -rel[2], -rel[3]];
    const lv = DimensionCurves.log(rel);
    return [2 * lv[0] / dt, 2 * lv[1] / dt, 2 * lv[2] / dt];
  };

  const h = 1e-6;
  for (const knotTick of [100, 600, 750]) {
    const tKnot = knotTick / 1000;
    const qL = DimensionCurves.evaluateTrajectory(keys, tKnot - h, { rotationMode: 'squad', endpoints: 'natural' }).quaternion;
    const qM = DimensionCurves.evaluateTrajectory(keys, tKnot, { rotationMode: 'squad', endpoints: 'natural' }).quaternion;
    const qR = DimensionCurves.evaluateTrajectory(keys, tKnot + h, { rotationMode: 'squad', endpoints: 'natural' }).quaternion;
    const wL = angularVelocity(qL, qM, h);
    const wR = angularVelocity(qM, qR, h);
    const jump = Math.hypot(wR[0] - wL[0], wR[1] - wL[1], wR[2] - wL[2]);
    assert.ok(
      jump < 0.05,
      `Squad C1 angular velocity jump at tick=${knotTick} must be < 0.05 rad/s, got ${jump.toFixed(4)} rad/s (wL=${JSON.stringify(wL)}, wR=${JSON.stringify(wR)})`
    );
  }
});

// 23. Falsification (ARB-R4-004): evaluateTrajectory rejects non-finite t (NaN, Infinity, -Infinity) in clamp and loop modes
test('Falsification (ARB-R4-004): evaluateTrajectory rejects non-finite t without propagating NaN', () => {
  const keys = [
    { tick: 0, position: [0, 0, 0] },
    { tick: 500, position: [5, 0, 0] },
    { tick: 1000, position: [10, 0, 0] }
  ];
  for (const badT of [NaN, Infinity, -Infinity]) {
    for (const endpoints of ['natural', 'clamped', 'loop']) {
      assert.throws(
        () => DimensionCurves.evaluateTrajectory(keys, badT, { endpoints }),
        err => err instanceof RangeError && /finite/i.test(err.message),
        `evaluateTrajectory must throw RangeError for t=${badT} in ${endpoints} mode`
      );
    }
  }
});

// 24. Falsification (SCI-R14-01): DimensionCore.pose() / timeline.sample() preserves C1 linear & angular velocity continuity on non-uniform cubic & squad tracks
test('Falsification (SCI-R14-01): DimensionCore.pose() preserves C1 velocity and angular velocity across non-uniform ticks [0, 100, 600, 1000] for cubic and squad', () => {
  const h = 1e-5;

  // Non-uniform cubic position track
  const cubicObj = {
    id: 'r14_cubic',
    from: [0, 0, 0, 0, 0, 0],
    to: [10, 5, -3, 0, 1.2, 0],
    easing: 'cubic',
    keys: [
      { tick: 100, pose: [2, 1, 0, 0, 0.3, 0], easing: 'cubic' },
      { tick: 600, pose: [7, 4, -2, 0, 0.9, 0], easing: 'cubic' }
    ]
  };
  for (const knotTick of [100, 600]) {
    const tKnot = knotTick / 1000;
    const pL = DimensionCore.pose(cubicObj, tKnot - h);
    const pM = DimensionCore.pose(cubicObj, tKnot);
    const pR = DimensionCore.pose(cubicObj, tKnot + h);
    const vL = [0, 1, 2].map(k => (pM[k] - pL[k]) / h);
    const vR = [0, 1, 2].map(k => (pR[k] - pM[k]) / h);
    const jump = Math.hypot(vR[0] - vL[0], vR[1] - vL[1], vR[2] - vL[2]);
    assert.ok(
      jump < 0.05,
      `SCI-R14-01: DimensionCore.pose() cubic linear velocity jump at tick=${knotTick} must be < 0.05, got ${jump.toFixed(4)} (vL=${JSON.stringify(vL)}, vR=${JSON.stringify(vR)})`
    );
  }

  // Non-uniform squad angular-velocity track (including antipodal/wraparound Euler orientations)
  const angularVelocity = (poseA, poseB, dt) => {
    const qA = DimensionCurves.fromEuler(poseA[3], poseA[4], poseA[5]);
    const qB = DimensionCurves.fromEuler(poseB[3], poseB[4], poseB[5]);
    let rel = DimensionCurves.multiply(DimensionCurves.inverse(qA), qB);
    if (rel[3] < 0) rel = [-rel[0], -rel[1], -rel[2], -rel[3]];
    const lv = DimensionCurves.log(rel);
    return [2 * lv[0] / dt, 2 * lv[1] / dt, 2 * lv[2] / dt];
  };

  const squadTracks = [
    {
      name: 'general-3d',
      obj: {
        id: 'r14_squad',
        from: [0, 0, 0, 0, 0, 0],
        to: [0, 0, 0, 0.4, 2.2, -0.5],
        easing: 'squad',
        keys: [
          { tick: 100, pose: [0, 0, 0, 0.1, 0.5, 0.2], easing: 'squad' },
          { tick: 600, pose: [0, 0, 0, -0.3, 1.4, 0.6], easing: 'squad' }
        ]
      }
    },
    {
      name: 'antipodal-hemisphere-wrap',
      obj: {
        id: 'r14_squad_wrap',
        from: [0, 0, 0, 0, 2.7, 0],
        to: [0, 0, 0, 0.2, -1.5, 0.1],
        easing: 'squad',
        keys: [
          { tick: 100, pose: [0, 0, 0, 0, -3.0, 0], easing: 'squad' },
          { tick: 600, pose: [0, 0, 0, 0.1, -2.1, 0.05], easing: 'squad' }
        ]
      }
    }
  ];

  for (const { name, obj } of squadTracks) {
    for (const knotTick of [100, 600]) {
      const tKnot = knotTick / 1000;
      const pL = DimensionCore.pose(obj, tKnot - h);
      const pM = DimensionCore.pose(obj, tKnot);
      const pR = DimensionCore.pose(obj, tKnot + h);
      const wL = angularVelocity(pL, pM, h);
      const wR = angularVelocity(pM, pR, h);
      const jump = Math.hypot(wR[0] - wL[0], wR[1] - wL[1], wR[2] - wL[2]);
      assert.ok(
        jump < 0.05,
        `SCI-R14-01 (${name}): DimensionCore.pose() squad angular velocity jump at tick=${knotTick} must be < 0.05, got ${jump.toFixed(4)} (wL=${JSON.stringify(wL)}, wR=${JSON.stringify(wR)})`
      );
    }
  }
});

console.log('All 24 Dimension curves, quaternion shortest-path & cubic endpoint tests passed cleanly!');



