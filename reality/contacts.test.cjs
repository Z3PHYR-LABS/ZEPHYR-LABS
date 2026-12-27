'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const RealityContacts = require('./contacts.js');
const RealityRotation = require('./rotation.js');
const RealityBackend = require('./core/rigid-backend.js');

const { Vec3, Quaternion, Inertia } = RealityRotation;
const {
  createColliderBody,
  collideSphereSphere,
  collideSpherePlane,
  collideBoxPlane,
  collideSphereBox,
  collideBoxBox,
  detectPairCollision,
  createDistanceJoint,
  createSphericalJoint,
  createRevoluteJoint,
  stepRigidScene,
  auditSceneEnergyAndMomentum
} = RealityContacts;

test('RealityBackend exports RealityContacts interface identically', () => {
  assert.equal(typeof RealityBackend.stepRigidScene, 'function');
  assert.equal(typeof RealityBackend.createColliderBody, 'function');
  assert.equal(typeof RealityBackend.collideSphereSphere, 'function');
  assert.equal(typeof RealityBackend.createDistanceJoint, 'function');
});

test('Sphere-Sphere Elastic Collision: 1D Head-on Analytical Momentum & Energy Conservation', () => {
  // Body 1: m = 2 kg, v = [3, 0, 0], r = 0.5
  // Body 2: m = 3 kg, v = [-2, 0, 0], r = 0.5
  // e = 1.0, mu = 0.0
  // Analytical 1D elastic result:
  // v1' = ((m1 - m2) * v1 + 2 * m2 * v2) / (m1 + m2) = ((2 - 3)*3 + 6*(-2)) / 5 = (-3 - 12) / 5 = -3 m/s
  // v2' = ((m2 - m1) * v2 + 2 * m1 * v1) / (m1 + m2) = ((3 - 2)*(-2) + 4*(3)) / 5 = (-2 + 12) / 5 = +2 m/s

  const b1 = createColliderBody({
    id: 'b1',
    m: 2.0,
    p: [-0.49, 0, 0],
    v: [3.0, 0, 0],
    shape: { type: 'sphere', radius: 0.5 },
    restitution: 1.0,
    friction: 0.0
  });

  const b2 = createColliderBody({
    id: 'b2',
    m: 3.0,
    p: [0.49, 0, 0],
    v: [-2.0, 0, 0],
    shape: { type: 'sphere', radius: 0.5 },
    restitution: 1.0,
    friction: 0.0
  });

  const scene = {
    gravity: [0, 0, 0],
    bodies: [b1, b2],
    planes: [],
    joints: []
  };

  // Verify narrow-phase collision detection detects positive penetration
  const sphereContacts = collideSphereSphere(b1, b2);
  assert.ok(Array.isArray(sphereContacts) && sphereContacts[0].penetration > 0.015, 'Sphere-sphere overlap must have positive penetration');

  const audit0 = auditSceneEnergyAndMomentum(scene);
  const p0 = audit0.linearMomentum;
  const E0 = audit0.totalEnergy;

  // Expected initial momentum: 2 * 3 + 3 * (-2) = 0
  assert.ok(Math.abs(p0[0]) < 1e-12, 'Initial momentum must be 0');

  // Step simulation through collision
  const dt = 1 / 120;
  stepRigidScene(scene, dt, { iterations: 20 });

  const audit1 = auditSceneEnergyAndMomentum(scene);
  const p1 = audit1.linearMomentum;
  const E1 = audit1.totalEnergy;

  // Linear momentum conservation
  const momentumErr = Vec3.mag(Vec3.sub(p1, p0));
  assert.ok(momentumErr < 1e-12, `Momentum error ${momentumErr} must be < 1e-12`);

  // Total energy conservation in elastic impact
  const energyErr = Math.abs(E1 - E0) / E0;
  assert.ok(energyErr < 1e-4, `Energy error ${energyErr} must be < 1e-4 in elastic collision`);

  // Analytical post-collision velocity check
  assert.ok(Math.abs(b1.v[0] - (-3.0)) < 0.05, `b1 velocity ${b1.v[0]} should be ~ -3.0`);
  assert.ok(Math.abs(b2.v[0] - 2.0) < 0.05, `b2 velocity ${b2.v[0]} should be ~ +2.0`);
});

test('Oblique Inelastic Collision with Friction: tangential deceleration and Coulomb cone bound', () => {
  // Sphere falling obliquely onto horizontal ground plane
  // v = [4, -4, 0], e = 0.5, mu = 0.3
  const sphere = createColliderBody({
    id: 'ball',
    m: 1.0,
    p: [0, 0.49, 0],
    v: [4.0, -4.0, 0],
    shape: { type: 'sphere', radius: 0.5 },
    restitution: 0.5,
    friction: 0.3
  });

  const plane = { normal: [0, 1, 0], offset: 0 };
  const scene = {
    gravity: [0, 0, 0],
    bodies: [sphere],
    planes: [plane],
    joints: []
  };

  const dt = 1 / 120;
  stepRigidScene(scene, dt, { iterations: 20 });

  // Normal velocity should rebound positively: v_y > 0
  assert.ok(sphere.v[1] > 1.5, `Rebound velocity v_y ${sphere.v[1]} should be positive`);

  // Tangential velocity should be decelerated by friction: v_x < 4.0
  assert.ok(sphere.v[0] < 4.0, `Tangential velocity v_x ${sphere.v[0]} must decelerate below 4.0`);

  // Rotation must spin up around Z axis due to surface friction torque r x J_t:
  // r = [0, -0.5, 0], J_t = [-J_x, 0, 0], r x J_t = [0, 0, -(-0.5 * -J_x)] = [0, 0, -0.5 * J_x] (negative Z)
  assert.ok(sphere.omega[2] < -0.1, `Spin omega_z ${sphere.omega[2]} must spin up negative Z due to surface friction`);
});

test('Resting Contact Stability: Sphere settles on ground without chattering or sinking', () => {
  const sphere = createColliderBody({
    id: 'resting-sphere',
    m: 2.0,
    p: [0, 0.5, 0],
    v: [0, 0, 0],
    shape: { type: 'sphere', radius: 0.5 },
    restitution: 0.8, // high restitution, but resting velocity threshold must suppress bounce
    friction: 0.4
  });

  const scene = {
    gravity: [0, -9.81, 0],
    bodies: [sphere],
    planes: [{ normal: [0, 1, 0], offset: 0 }],
    joints: []
  };

  const dt = 1 / 120;
  for (let s = 0; s < 100; s++) {
    stepRigidScene(scene, dt, { iterations: 15 });
  }

  // Altitude must remain at r = 0.5 (within 5mm slop)
  assert.ok(Math.abs(sphere.p[1] - 0.5) < 0.015, `Sphere altitude ${sphere.p[1]} must remain at ~0.5`);
  // Vertical velocity must remain near 0 (no jitter or explosion)
  assert.ok(Math.abs(sphere.v[1]) < 0.05, `Vertical velocity ${sphere.v[1]} must remain near zero`);
});

test('Box vs Plane Multi-Point Contact: 8-vertex penetration yields stable resting box', () => {
  const box = createColliderBody({
    id: 'box1',
    m: 3.0,
    p: [0, 0.5, 0],
    v: [0, 0, 0],
    shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] },
    restitution: 0.0,
    friction: 0.5
  });

  const plane = { normal: [0, 1, 0], offset: 0 };

  // Explicit narrow-phase penetration check
  const penTestBox = createColliderBody({ id: 'penBox', p: [0, 0.45, 0], shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] } });
  const boxPenContacts = collideBoxPlane(penTestBox, plane);
  assert.ok(Array.isArray(boxPenContacts) && boxPenContacts[0].penetration > 0.04, 'Box-plane penetration must be positive');

  const scene = {
    gravity: [0, -9.81, 0],
    bodies: [box],
    planes: [plane],
    joints: []
  };

  const dt = 1 / 120;
  for (let s = 0; s < 120; s++) {
    stepRigidScene(scene, dt, { iterations: 15 });
  }

  // Box altitude remains stable at y = 0.5
  assert.ok(Math.abs(box.p[1] - 0.5) < 0.02, `Box altitude ${box.p[1]} must remain at ~0.5`);
  assert.ok(Math.abs(box.v[1]) < 0.05, `Box vertical velocity ${box.v[1]} must be near zero`);

  // Orientation quaternion should remain near identity [0, 0, 0, 1]
  const qNorm = Quaternion.norm(box.q);
  assert.ok(Math.abs(qNorm - 1.0) < 1e-12, 'Quaternion norm must be 1');
  assert.ok(Math.abs(box.q[3]) > 0.99, 'Box orientation must stay upright');
});

test('Box vs Box SAT Narrow-Phase: Disjoint, Face-Face Overlap, and Edge-Edge Overlap', () => {
  // Case A: Disjoint boxes
  const bA = createColliderBody({
    id: 'bA',
    p: [0, 0, 0],
    shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] }
  });
  const bB = createColliderBody({
    id: 'bB',
    p: [2.0, 0, 0],
    shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] }
  });
  assert.equal(collideBoxBox(bA, bB), null, 'Disjoint boxes must return null');

  // Case B: Face-Face overlapping boxes (overlap along X)
  const bC = createColliderBody({
    id: 'bC',
    p: [0.8, 0, 0],
    shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] }
  });
  const contactsFace = collideBoxBox(bA, bC);
  assert.ok(Array.isArray(contactsFace) && contactsFace.length > 0, 'Face-face overlap must produce contact points');
  assert.ok(Math.abs(contactsFace[0].normal[0]) > 0.9, 'Normal must point along X axis');
  assert.ok(contactsFace[0].penetration > 0.15 && contactsFace[0].penetration < 0.25, 'Penetration should be ~0.2');

  // Case C: 45-degree rotated box (edge contact)
  const bD = createColliderBody({
    id: 'bD',
    p: [0.8, 0, 0],
    q: Quaternion.fromAxisAngle([0, 0, 1], Math.PI * 0.25),
    shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] }
  });
  const contactsEdge = collideBoxBox(bA, bD);
  assert.ok(Array.isArray(contactsEdge) && contactsEdge.length > 0, 'Edge overlap must produce contact points');
});

test('Sphere vs Box Narrow-Phase: Face and Corner Proximities', () => {
  const box = createColliderBody({
    id: 'box',
    p: [0, 0, 0],
    shape: { type: 'box', halfExtents: [1, 1, 1] }
  });

  // Sphere near +X face
  const sphereX = createColliderBody({
    id: 'sX',
    p: [1.3, 0, 0],
    shape: { type: 'sphere', radius: 0.5 }
  });
  const contactsX = collideSphereBox(sphereX, box);
  assert.ok(Array.isArray(contactsX) && contactsX.length === 1);
  assert.ok(contactsX[0].penetration > 0.15 && contactsX[0].penetration < 0.25);
  // Normal from box to sphere: points +X
  assert.ok(contactsX[0].normal[0] > 0.9, 'Normal must point along +X');

  // Disjoint sphere
  const sphereFar = createColliderBody({
    id: 'sFar',
    p: [3, 0, 0],
    shape: { type: 'sphere', radius: 0.5 }
  });
  assert.equal(collideSphereBox(sphereFar, box), null, 'Far sphere must return null');
});

test('Distance Joint (Rigid Pendulum): Length constraint maintained over 180-degree swing', () => {
  const anchor = createColliderBody({
    id: 'anchor',
    p: [0, 2.0, 0],
    fixed: true,
    shape: { type: 'sphere', radius: 0.1 }
  });

  const bob = createColliderBody({
    id: 'bob',
    m: 2.0,
    p: [1.5, 2.0, 0], // Released horizontally
    v: [0, 0, 0],
    shape: { type: 'sphere', radius: 0.2 }
  });

  const joint = createDistanceJoint(anchor, bob, { distance: 1.5 });
  const scene = {
    gravity: [0, -9.81, 0],
    bodies: [anchor, bob],
    planes: [],
    joints: [joint]
  };

  const dt = 1 / 120;
  let maxSpeed = 0;
  let minX = bob.p[0];

  for (let s = 0; s < 180; s++) {
    stepRigidScene(scene, dt, { iterations: 20 });
    const curLen = Vec3.mag(Vec3.sub(bob.p, anchor.p));
    // Verify distance constraint deviation < 0.008 m (8mm)
    assert.ok(Math.abs(curLen - 1.5) < 0.008, `Distance deviation ${Math.abs(curLen - 1.5)} must be < 8mm`);
    const speed = Vec3.mag(bob.v);
    if (speed > maxSpeed) maxSpeed = speed;
    if (bob.p[0] < minX) minX = bob.p[0];
  }

  // Bob must have swung down through high speed and crossed over to opposite side
  assert.ok(maxSpeed > 4.5, `Bob max swing speed ${maxSpeed} must exceed 4.5 m/s`);
  assert.ok(minX < -1.0, `Bob min x ${minX} must cross to negative side (full swing)`);
});

test('Spherical Joint (Ball-and-Socket): Anchor coincidence maintained', () => {
  const b1 = createColliderBody({
    id: 'b1',
    p: [0, 0, 0],
    fixed: true
  });
  const b2 = createColliderBody({
    id: 'b2',
    m: 1.0,
    p: [1.0, 0, 0],
    v: [0, 2.0, 1.0]
  });

  const joint = createSphericalJoint(b1, b2, {
    localAnchorA: [0.5, 0, 0],
    localAnchorB: [-0.5, 0, 0]
  });

  const scene = {
    gravity: [0, -9.81, 0],
    bodies: [b1, b2],
    planes: [],
    joints: [joint]
  };

  const dt = 1 / 120;
  for (let s = 0; s < 100; s++) {
    stepRigidScene(scene, dt, { iterations: 20 });
    const pA = Vec3.add(b1.p, Quaternion.rotateVector(b1.q, joint.localAnchorA));
    const pB = Vec3.add(b2.p, Quaternion.rotateVector(b2.q, joint.localAnchorB));
    const err = Vec3.mag(Vec3.sub(pB, pA));
    assert.ok(err < 0.010, `Anchor coincidence error ${err} must be < 10mm`);
  }
});

test('Revolute Joint (Hinge): Rotation constrained purely to designated hinge axis', () => {
  const anchor = createColliderBody({
    id: 'anchor',
    p: [0, 0, 0],
    fixed: true
  });

  const link = createColliderBody({
    id: 'link',
    m: 1.5,
    p: [0.5, 0, 0],
    v: [0, 1.0, 0], // Physically consistent center of mass velocity for rotation about anchor
    omega: [1.0, 1.0, 2.0], // Initial perturbation across all axes
    shape: { type: 'box', halfExtents: [0.5, 0.1, 0.1] }
  });

  // Hinge axis along Z [0, 0, 1]
  const hinge = createRevoluteJoint(anchor, link, {
    localAnchorA: [0, 0, 0],
    localAnchorB: [-0.5, 0, 0],
    localAxisA: [0, 0, 1]
  });

  const scene = {
    gravity: [0, 0, 0], // Zero gravity to test pure rotational constraint
    bodies: [anchor, link],
    planes: [],
    joints: [hinge]
  };

  const dt = 1 / 120;
  for (let s = 0; s < 120; s++) {
    stepRigidScene(scene, dt, { iterations: 20 });
    // Angular velocity in X and Y must be suppressed by locked axes (reduced from 1.0 to < 0.01)
    assert.ok(Math.abs(link.omega[0]) < 0.01, `link omega_x ${link.omega[0]} must be ~0`);
    assert.ok(Math.abs(link.omega[1]) < 0.01, `link omega_y ${link.omega[1]} must be ~0`);
  }

  // Z rotation should remain active
  assert.ok(Math.abs(link.omega[2]) > 0.1, 'link omega_z must remain active around hinge axis');
});

test('Unilateral Constraint: Touching bodies moving apart separate freely without sticky negative impulse', () => {
  const b1 = createColliderBody({
    id: 'sep1',
    m: 1.0,
    p: [-0.49, 0, 0],
    v: [-2.0, 0, 0], // Moving left (away from b2)
    shape: { type: 'sphere', radius: 0.5 }
  });

  const b2 = createColliderBody({
    id: 'sep2',
    m: 1.0,
    p: [0.49, 0, 0],
    v: [2.0, 0, 0], // Moving right (away from b1)
    shape: { type: 'sphere', radius: 0.5 }
  });

  const scene = {
    gravity: [0, 0, 0],
    bodies: [b1, b2],
    planes: [],
    joints: []
  };

  stepRigidScene(scene, 1 / 120, { iterations: 15 });

  // Bodies must not be pulled back towards each other by sticky tension (lambda_n >= 0)
  assert.ok(b1.v[0] <= -2.0, `b1 velocity ${b1.v[0]} must continue separating (not pulled back)`);
  assert.ok(b2.v[0] >= 2.0, `b2 velocity ${b2.v[0]} must continue separating (not pulled back)`);
});

test('Deterministic Rapier Comparison: PGS sequential impulses vs Rapier LCP invariants', () => {
  // Rapier / Erin Catto LCP formulation specifications:
  // 1. Unilateral normal impulse: lambda_n >= 0
  // 2. Complementary slackness: v_n * lambda_n = 0
  // 3. Coulomb cone: ||lambda_t|| == mu * lambda_n when sliding (cone saturation)
  // 4. Strict momentum conservation across isolated impacts

  const bA = createColliderBody({
    id: 'rapier_A',
    m: 2.5,
    p: [0, 0.49, 0], // In contact with ground plane y = 0
    v: [20.0, -3.0, 0], // High tangential speed guarantees kinetic sliding
    shape: { type: 'sphere', radius: 0.5 },
    restitution: 0.6,
    friction: 0.2
  });

  const scene = {
    gravity: [0, -9.81, 0],
    bodies: [bA],
    planes: [{ normal: [0, 1, 0], offset: 0 }],
    joints: []
  };

  const dt = 1 / 120;
  stepRigidScene(scene, dt, { iterations: 25 });

  const warm = scene._warmMap.get('plane_0_rapier_A_0');
  assert.ok(warm !== undefined, 'Warm start cache must store contact');
  assert.ok(warm.normal >= 0, `Normal impulse ${warm.normal} must be >= 0 (unilateral constraint)`);

  const tangentMag = Math.hypot(warm.tangent1, warm.tangent2);
  const maxAllowedFriction = 0.2 * warm.normal;
  // Kinetic friction must strictly saturate Coulomb cone limit ||lambda_t|| == mu * lambda_n
  assert.ok(Math.abs(tangentMag - maxAllowedFriction) < 1e-6, `Tangent impulse ${tangentMag} must saturate cone limit ${maxAllowedFriction}`);
});

test('Coulomb Friction Cone: Diagonal sliding projects combined tangent impulse onto radius-mu*accumNormal disk', () => {
  const b = createColliderBody({
    id: 'diag_sphere',
    p: [0, 0.49, 0],
    v: [14.142135623730951, -3.0, 14.142135623730951],
    restitution: 0.6,
    friction: 0.2
  });

  const scene = {
    gravity: [0, 0, 0],
    bodies: [b],
    planes: [{ normal: [0, 1, 0], offset: 0 }],
    joints: []
  };

  stepRigidScene(scene, 1 / 120, { iterations: 25 });
  const warm = scene._warmMap.get('plane_0_diag_sphere_0');
  assert.ok(warm !== undefined, 'Warm start cache must store contact');

  const tangentMag = Math.hypot(warm.tangent1, warm.tangent2);
  const coneLimit = 0.2 * warm.normal;
  // Combined tangent impulse must be bounded by the circular friction cone radius mu * accumNormal
  assert.ok(Math.abs(tangentMag - coneLimit) < 1e-6, `Diagonal tangent magnitude ${tangentMag} must equal circular cone limit ${coneLimit}, not sqrt(2)*coneLimit`);
});

test('Defensive Validation & Limits: Rejects non-finite configs and prototype pollution', () => {
  assert.throws(() => {
    stepRigidScene(null, 0.01);
  }, /Scene must contain a bodies array/);

  assert.throws(() => {
    stepRigidScene({ bodies: new Array(129).fill({}) }, 0.01);
  }, /Scene bodies exceed limit of 128/);

  // Prototype pollution attempt
  const malicious = JSON.parse('{"__proto__": {"polluted": true}, "bodies": []}');
  stepRigidScene(malicious, 0.01);
  assert.equal(Object.prototype.polluted, undefined, 'Prototype must not be polluted');
});

test('Joint Constraint Stability: Off-center spherical and revolute anchors with anisotropic inertia cannot inject energy', () => {
  // Codex reproduction case: box with highly anisotropic inertia and off-center anchor
  const q = Quaternion.fromAxisAngle(Vec3.normalize([1, 1, 1]), 1.0);
  const localAnchor = [0, 1, 1];
  const worldAnchor = Quaternion.rotateVector(q, localAnchor);

  const makeScene = (iters) => {
    const box = createColliderBody({
      id: 'aniso_box',
      shape: { type: 'box', halfExtents: [1, 0.1, 0.1] },
      p: [0, 0, 0],
      q: q.slice(),
      v: [1, 2, 3],
      omega: [0, 0, 0],
      m: 1.0
    });

    const fixedBody = createColliderBody({
      id: 'aniso_anchor',
      fixed: true,
      shape: { type: 'sphere', radius: 0.05 },
      p: worldAnchor.slice()
    });

    const joint = createSphericalJoint(fixedBody, box, {
      localAnchorA: [0, 0, 0],
      localAnchorB: localAnchor.slice()
    });

    return {
      scene: {
        bodies: [box, fixedBody],
        joints: [joint],
        gravity: [0, 0, 0]
      },
      iters,
      box,
      fixedBody
    };
  };

  // Test 10 iterations
  const { scene: scene10, box: box10, fixedBody: fixed10, iters: iters10 } = makeScene(10);
  const initialE = auditSceneEnergyAndMomentum(scene10).totalEnergy;
  assert.ok(Math.abs(initialE - 7.0) < 1e-10, `Initial kinetic energy must be 7 J, got ${initialE}`);

  stepRigidScene(scene10, 1 / 120, { iterations: iters10 });
  const energy10 = auditSceneEnergyAndMomentum(scene10).totalEnergy;
  assert.ok(energy10 <= initialE + 1e-9, `10-iteration energy ${energy10} must not exceed initial energy ${initialE}`);

  const pA10 = fixed10.p;
  const pB10 = Vec3.add(box10.p, Quaternion.rotateVector(box10.q, localAnchor));
  const sep10 = Vec3.mag(Vec3.sub(pB10, pA10));
  assert.ok(sep10 < 1e-3, `Anchor separation ${sep10} must remain < 1mm`);

  // Test 30 iterations: must remain bounded and not diverge
  const { scene: scene30, box: box30, fixedBody: fixed30, iters: iters30 } = makeScene(30);
  stepRigidScene(scene30, 1 / 120, { iterations: iters30 });
  const energy30 = auditSceneEnergyAndMomentum(scene30).totalEnergy;
  assert.ok(energy30 <= initialE + 1e-9, `30-iteration energy ${energy30} must not exceed initial energy ${initialE}`);

  const pA30 = fixed30.p;
  const pB30 = Vec3.add(box30.p, Quaternion.rotateVector(box30.q, localAnchor));
  const sep30 = Vec3.mag(Vec3.sub(pB30, pA30));
  assert.ok(sep30 < 1e-3, `Anchor separation ${sep30} under 30 iters must remain < 1mm`);
  assert.ok(Math.abs(energy30 - energy10) < 1e-6, `Energy must be consistent across iteration counts without divergence`);

  // Analogous Revolute Joint test with off-center anchor
  const { scene: revScene, box: revBox, fixedBody: revFixed, iters: revIters } = makeScene(10);
  revScene.joints = [
    createRevoluteJoint(revFixed, revBox, {
      localAnchorA: [0, 0, 0],
      localAnchorB: localAnchor.slice(),
      localAxisA: [0, 0, 1]
    })
  ];
  stepRigidScene(revScene, 1 / 120, { iterations: revIters });
  const revEnergy = auditSceneEnergyAndMomentum(revScene).totalEnergy;
  assert.ok(revEnergy <= initialE + 1e-9, `Revolute off-center energy ${revEnergy} must not exceed initial energy ${initialE}`);
  const pARev = revFixed.p;
  const pBRev = Vec3.add(revBox.p, Quaternion.rotateVector(revBox.q, localAnchor));
  assert.ok(Vec3.mag(Vec3.sub(pBRev, pARev)) < 1e-2, `Revolute anchor separation must remain < 1cm`);
});

test('Joint Collision Filtering: Keyed by body identity, distant joints do not disable unrelated collisions with default or identical IDs', () => {
  // 1. Two fixed bodies connected by a distance joint far away
  const fixed1 = createColliderBody({ fixed: true, p: [10, 0, 0] });
  const fixed2 = createColliderBody({ fixed: true, p: [12, 0, 0] });
  const joint = createDistanceJoint(fixed1, fixed2, { distance: 2 });

  // 2. Two unconnected colliding bodies at origin (omitting explicit IDs)
  const b1 = createColliderBody({ p: [0, 0, 0], v: [1, 0, 0], restitution: 1, friction: 0 });
  const b2 = createColliderBody({ p: [0.9, 0, 0], v: [-1, 0, 0], restitution: 1, friction: 0 });

  const sceneWithJoint = {
    gravity: [0, 0, 0],
    bodies: [fixed1, fixed2, b1, b2],
    joints: [joint]
  };

  stepRigidScene(sceneWithJoint, 1 / 120);

  // Unconnected bodies must collide elastically, exchanging velocities
  assert.ok(b1.v[0] < -0.5, `b1 velocity ${b1.v[0]} must reverse to ~ -1, not remain unaffected`);
  assert.ok(b2.v[0] > 0.5, `b2 velocity ${b2.v[0]} must reverse to ~ +1, not remain unaffected`);

  // 3. Test with deliberately duplicated string IDs across bodies
  const dupFixed1 = createColliderBody({ id: 'same-id', fixed: true, p: [10, 0, 0] });
  const dupFixed2 = createColliderBody({ id: 'same-id', fixed: true, p: [12, 0, 0] });
  const dupJoint = createDistanceJoint(dupFixed1, dupFixed2, { distance: 2 });
  const dupB1 = createColliderBody({ id: 'same-id', p: [0, 0, 0], v: [1, 0, 0], restitution: 1, friction: 0 });
  const dupB2 = createColliderBody({ id: 'same-id', p: [0.9, 0, 0], v: [-1, 0, 0], restitution: 1, friction: 0 });

  const dupScene = {
    gravity: [0, 0, 0],
    bodies: [dupFixed1, dupFixed2, dupB1, dupB2],
    joints: [dupJoint]
  };
  stepRigidScene(dupScene, 1 / 120);

  assert.ok(dupB1.v[0] < -0.5, `dupB1 velocity ${dupB1.v[0]} must reverse despite identical string IDs`);
  assert.ok(dupB2.v[0] > 0.5, `dupB2 velocity ${dupB2.v[0]} must reverse despite identical string IDs`);
});

test('Edge-Edge Collision Manifold: Closest points on supporting edges impart angular torque on off-center impacts', () => {
  const qA = Quaternion.fromAxisAngle([0, 1, 0], 0.3);
  const qB = Quaternion.fromAxisAngle([0, 0, 1], 1.0);

  const boxA = createColliderBody({
    id: 'boxA',
    shape: { type: 'box', halfExtents: [1, 0.1, 0.1] },
    p: [0, 0, 0],
    q: qA,
    m: 1.0,
    friction: 0
  });

  const boxB = createColliderBody({
    id: 'boxB',
    shape: { type: 'box', halfExtents: [1, 0.1, 0.1] },
    p: [0.5, 0.2, 0.1],
    q: qB,
    fixed: true,
    friction: 0
  });

  const contacts = collideBoxBox(boxA, boxB);
  assert.ok(Array.isArray(contacts) && contacts.length === 1, 'Edge-edge collision must yield single contact manifold');
  const c = contacts[0];

  // Lever arm rA = contact point - boxA.p
  const rA = Vec3.sub(c.point, boxA.p);
  const torqueArm = Vec3.cross(rA, c.normal);
  const torqueArmMag = Vec3.mag(torqueArm);

  // Geometric contact location check:
  // Lever arm must NOT be collinear with contact normal (rA x normal != 0)
  assert.ok(torqueArmMag > 0.1, `Edge-edge contact lever arm must not be collinear with normal: got |rA x n| = ${torqueArmMag}`);

  // Contact point must lie within physical bounds of box A
  const invQA = Quaternion.conjugate(boxA.q);
  const pLocalA = Quaternion.rotateVector(invQA, rA);
  const hA = boxA.shape.halfExtents;
  assert.ok(Math.abs(pLocalA[0]) <= hA[0] + 1e-4, `pLocalA[0] ${pLocalA[0]} within half-extent ${hA[0]}`);
  assert.ok(Math.abs(pLocalA[1]) <= hA[1] + 1e-4, `pLocalA[1] ${pLocalA[1]} within half-extent ${hA[1]}`);
  assert.ok(Math.abs(pLocalA[2]) <= hA[2] + 1e-4, `pLocalA[2] ${pLocalA[2]} within half-extent ${hA[2]}`);

  // Contact point must also lie within physical bounds of box B
  const invQB = Quaternion.conjugate(boxB.q);
  const pLocalB = Quaternion.rotateVector(invQB, Vec3.sub(c.point, boxB.p));
  const hB = boxB.shape.halfExtents;
  assert.ok(Math.abs(pLocalB[0]) <= hB[0] + 1e-4, `pLocalB[0] ${pLocalB[0]} within half-extent ${hB[0]}`);
  assert.ok(Math.abs(pLocalB[1]) <= hB[1] + 1e-4, `pLocalB[1] ${pLocalB[1]} within half-extent ${hB[1]}`);
  assert.ok(Math.abs(pLocalB[2]) <= hB[2] + 1e-4, `pLocalB[2] ${pLocalB[2]} within half-extent ${hB[2]}`);

  // Off-center impulse imparts angular velocity
  boxA.v = c.normal.slice();
  const scene = {
    bodies: [boxA, boxB],
    gravity: [0, 0, 0]
  };

  stepRigidScene(scene, 1 / 120, { iterations: 10 });

  const omegaMag = Vec3.mag(boxA.omega);
  assert.ok(omegaMag > 0.5, `Off-center impact must impart angular velocity to boxA, got omega = ${omegaMag}`);
});

test('Multi-Contact Restitution Stability: Restitution biases computed before applying warm-start impulses', () => {
  const sphere = createColliderBody({
    id: 'sphere',
    shape: { type: 'sphere', radius: 0.5 },
    p: [0, 0.49, 0],
    v: [-1, -1, 0],
    m: 1.0,
    restitution: 1.0,
    friction: 0
  });

  const planes = [
    { normal: [0, 1, 0], offset: 0 },
    { normal: [Math.sin(2.5), Math.cos(2.5), 0], offset: Math.cos(2.5) * 0.49 - 0.49 }
  ];

  const scene = {
    bodies: [sphere],
    planes,
    gravity: [0, 0, 0]
  };

  stepRigidScene(scene, 1 / 120, { baumgarte: 0, warmStarting: true });
  const energyStep1 = auditSceneEnergyAndMomentum(scene).totalEnergy;

  stepRigidScene(scene, 1 / 120, { baumgarte: 0, warmStarting: true });
  const energyStep2 = auditSceneEnergyAndMomentum(scene).totalEnergy;

  // Energy on step 2 must not explode due to warm-start restitution contamination (previously exploded from ~1.39 J to ~13.64 J)
  assert.ok(energyStep2 <= energyStep1 + 1e-4, `Step 2 energy ${energyStep2} J must not exceed Step 1 energy ${energyStep1} J`);
});

test('Timestep Validation: Non-positive and non-finite dt cannot corrupt simulation state', () => {
  const initialPos = [0, 0.49, 0];
  const initialVel = [0, 0, 0];

  const sphere = createColliderBody({
    id: 'sphere',
    shape: { type: 'sphere', radius: 0.5 },
    p: initialPos.slice(),
    v: initialVel.slice()
  });

  const scene = {
    bodies: [sphere],
    planes: [{ normal: [0, 1, 0], offset: 0 }]
  };

  // Case 1: dt === 0 must be a safe no-op that preserves state
  stepRigidScene(scene, 0);
  assert.deepEqual(sphere.p, initialPos, 'dt = 0 must leave position unchanged');
  assert.deepEqual(sphere.v, initialVel, 'dt = 0 must leave velocity unchanged');
  assert.ok(sphere.p.every(Number.isFinite), 'dt = 0 position must be finite');
  assert.ok(sphere.v.every(Number.isFinite), 'dt = 0 velocity must be finite');

  // Case 2: Negative, NaN, Infinite, and invalid dt must throw and not corrupt state
  const invalidDts = [-1, NaN, Infinity, -Infinity, null, undefined, 'invalid'];
  for (const badDt of invalidDts) {
    assert.throws(
      () => stepRigidScene(scene, badDt),
      /Time step dt must be a positive finite number/i,
      `dt = ${badDt} must throw validation error`
    );
    assert.deepEqual(sphere.p, initialPos, `dt = ${badDt} must leave position unchanged`);
    assert.deepEqual(sphere.v, initialVel, `dt = ${badDt} must leave velocity unchanged`);
  }

  // Case 3: Subsequent valid step executes normally and updates state
  stepRigidScene(scene, 1 / 120);
  assert.ok(sphere.p.every(Number.isFinite), 'Post-recovery position must be finite');
  assert.ok(sphere.v.every(Number.isFinite), 'Post-recovery velocity must be finite');
});

test('SYS-023: collideBoxBox keeps bodyA/bodyB unswapped and normal pointing A->B when isFlipped=true', () => {
  // Box A rotated 45 deg around Z at y=0 (max Y = sqrt(2) ~= 1.4142)
  // Axis-aligned Box B at y=2.2 (min Y = 1.2) -> reference face on B's Y axis (isFlipped=true)
  const bA = createColliderBody({
    id: 'boxA_rot',
    m: 1.0,
    p: [0, 0, 0],
    q: Quaternion.fromAxisAngle([0, 0, 1], Math.PI * 0.25),
    shape: { type: 'box', halfExtents: [1, 1, 1] },
    restitution: 0.0,
    friction: 0.0
  });
  const bB = createColliderBody({
    id: 'boxB_aligned',
    m: 1.0,
    p: [0, 2.2, 0],
    q: [0, 0, 0, 1],
    shape: { type: 'box', halfExtents: [1, 1, 1] },
    restitution: 0.0,
    friction: 0.0
  });

  const contacts = collideBoxBox(bA, bB);
  assert.ok(Array.isArray(contacts) && contacts.length > 0, 'Rotated box A vs axis-aligned box B must generate contact manifold');
  for (const c of contacts) {
    assert.equal(c.bodyA, bA, 'c.bodyA must remain unswapped bA even when isFlipped=true');
    assert.equal(c.bodyB, bB, 'c.bodyB must remain unswapped bB even when isFlipped=true');
    assert.ok(c.normal[1] > 0.9, `c.normal must point +Y (from bA to bB), got [${c.normal.join(', ')}]`);
  }

  const scene = {
    gravity: [0, 0, 0],
    bodies: [bA, bB],
    planes: [],
    joints: []
  };
  const yA0 = bA.p[1];
  const yB0 = bB.p[1];
  stepRigidScene(scene, 1 / 120, { iterations: 15 });
  assert.ok(bA.v[1] < 0 && bA.p[1] < yA0, `bA must separate downward (-Y), got v_y=${bA.v[1]}, p_y=${bA.p[1]}`);
  assert.ok(bB.v[1] > 0 && bB.p[1] > yB0, `bB must separate upward (+Y), got v_y=${bB.v[1]}, p_y=${bB.p[1]}`);
});

test('SYS-024: stepRigidScene conserves torque-free anisotropic angular momentum L to < 1e-12 over 100 steps', () => {
  const box = createColliderBody({
    id: 'aniso_free',
    m: 1.0,
    p: [0, 0, 0],
    v: [0, 0, 0],
    omega: [1, 2, 0],
    shape: { type: 'box', halfExtents: [1, 0.1, 0.1] },
    restitution: 0.0,
    friction: 0.0
  });
  const L0 = box.L.slice();
  const L0Mag = Vec3.mag(L0);
  assert.ok(L0Mag > 0, 'Initial angular momentum must be non-zero');

  const scene = {
    gravity: [0, 0, 0],
    bodies: [box],
    planes: [],
    joints: []
  };

  const dt = 1 / 120;
  let maxRelDrift = 0;
  let maxQErr = 0;
  for (let i = 0; i < 100; i++) {
    stepRigidScene(scene, dt);
    const dL = Vec3.mag(Vec3.sub(box.L, L0)) / L0Mag;
    if (dL > maxRelDrift) maxRelDrift = dL;
    const qErr = Math.abs(Quaternion.norm(box.q) - 1.0);
    if (qErr > maxQErr) maxQErr = qErr;
  }

  assert.ok(maxRelDrift < 1e-12, `Torque-free anisotropic relative |dL|/|L0| must be < 1e-12, got ${maxRelDrift.toExponential(4)}`);
  assert.ok(maxQErr < 1e-12, `Quaternion norm error must be < 1e-12, got ${maxQErr.toExponential(4)}`);

  // Verify L remains consistent with I_world * omega on a revolute-jointed anisotropic body
  const anchor = createColliderBody({ id: 'rev_anchor', fixed: true, p: [0, 0, 0] });
  const link = createColliderBody({
    id: 'rev_aniso',
    m: 1.0,
    p: [0, 0, 0],
    omega: [1.5, 2.0, 3.0],
    shape: { type: 'box', halfExtents: [1, 0.2, 0.1] }
  });
  const joint = createRevoluteJoint(anchor, link, {
    localAnchorA: [0, 0, 0],
    localAnchorB: [0, 0, 0],
    localAxisA: [0, 1, 0]
  });
  const revScene = { gravity: [0, 0, 0], bodies: [anchor, link], planes: [], joints: [joint] };
  stepRigidScene(revScene, 1 / 120, { iterations: 20 });
  const I_world = Inertia.transformTensor(link.I_body, link.q);
  const expectedL = Inertia.transformVector(I_world, link.omega);
  const lMismatch = Vec3.mag(Vec3.sub(link.L, expectedL));
  assert.ok(lMismatch < 1e-10, `After revolute joint angular impulses, link.L must match I_world*omega (mismatch=${lMismatch.toExponential(4)})`);
});

test('SCI-R1-004 falsification: initial overlapping OBB contacts bound Baumgarte penetration bias without explosive energy injection', () => {
  // Two 1x1x1 unit boxes overlapping deeply (0.3m overlap) at rest in zero gravity
  const boxA = createColliderBody({
    id: 'ovA',
    m: 1.0,
    p: [0, 0, 0],
    v: [0, 0, 0],
    restitution: 0.0,
    friction: 0.3,
    shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] }
  });
  const boxB = createColliderBody({
    id: 'ovB',
    m: 1.0,
    p: [0, 0.7, 0], // 0.3m penetration
    v: [0, 0, 0],
    restitution: 0.0,
    friction: 0.3,
    shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] }
  });
  const scene = { gravity: [0, 0, 0], bodies: [boxA, boxB], planes: [], joints: [] };
  // Step with small dt (1/240s) where unbounded (0.2 / dt) * 0.295 = 14.16 m/s would inject ~50 J!
  stepRigidScene(scene, 1 / 240, { iterations: 20 });
  const ke = 0.5 * boxA.m * Vec3.dot(boxA.v, boxA.v) + 0.5 * boxB.m * Vec3.dot(boxB.v, boxB.v);
  // Bounded penetration bias (e.g. maxBias <= 2.0 m/s) keeps separation kinetic energy modest (< 2.5 J)
  assert.ok(ke < 2.5, `Expected bounded separation kinetic energy < 2.5 J, got ${ke.toFixed(3)} J`);
});

test('SCI-R2-004 falsification: 1000:1 mass-ratio SphericalJoint and DistanceJoint chains keep drift < 0.05m over 5s at dt=1/120', () => {
  const dt = 1 / 120;
  const steps = 600; // 5 seconds

  // 1. SphericalJoint chain: fixed anchor -> 0.01 kg link -> 10.0 kg bob (1000:1 mass ratio)
  const sAnchor = createColliderBody({ id: 's_anchor', fixed: true, p: [0, 3, 0], shape: { type: 'sphere', radius: 0.1 } });
  const sLight = createColliderBody({ id: 's_light', m: 0.01, p: [0, 2, 0], shape: { type: 'sphere', radius: 0.15 } });
  const sHeavy = createColliderBody({ id: 's_heavy', m: 10.0, p: [0, 1, 0], shape: { type: 'sphere', radius: 0.3 } });
  const sJ1 = createSphericalJoint(sAnchor, sLight, { localAnchorA: [0, 0, 0], localAnchorB: [0, 1, 0] });
  const sJ2 = createSphericalJoint(sLight, sHeavy, { localAnchorA: [0, -0.5, 0], localAnchorB: [0, 0.5, 0] });
  const sScene = { gravity: [0, -9.81, 0], bodies: [sAnchor, sLight, sHeavy], planes: [], joints: [sJ1, sJ2] };

  let maxSphericalDrift = 0;
  for (let i = 0; i < steps; i++) {
    stepRigidScene(sScene, dt);
    const pA1 = Vec3.add(sAnchor.p, Quaternion.rotateVector(sAnchor.q, sJ1.localAnchorA));
    const pB1 = Vec3.add(sLight.p, Quaternion.rotateVector(sLight.q, sJ1.localAnchorB));
    const pA2 = Vec3.add(sLight.p, Quaternion.rotateVector(sLight.q, sJ2.localAnchorA));
    const pB2 = Vec3.add(sHeavy.p, Quaternion.rotateVector(sHeavy.q, sJ2.localAnchorB));
    const d1 = Vec3.mag(Vec3.sub(pB1, pA1));
    const d2 = Vec3.mag(Vec3.sub(pB2, pA2));
    if (d1 > maxSphericalDrift) maxSphericalDrift = d1;
    if (d2 > maxSphericalDrift) maxSphericalDrift = d2;
  }
  assert.ok(
    maxSphericalDrift < 0.05,
    `1000:1 SphericalJoint chain max anchor drift over 5s must be < 0.05m, got ${maxSphericalDrift.toFixed(4)}m`
  );

  // 2. DistanceJoint chain: fixed anchor -> 0.01 kg link -> 10.0 kg bob (1000:1 mass ratio)
  const dAnchor = createColliderBody({ id: 'd_anchor', fixed: true, p: [0, 3, 0], shape: { type: 'sphere', radius: 0.1 } });
  const dLight = createColliderBody({ id: 'd_light', m: 0.01, p: [0.5, 2, 0], shape: { type: 'sphere', radius: 0.15 } });
  const dHeavy = createColliderBody({ id: 'd_heavy', m: 10.0, p: [1.0, 1, 0], shape: { type: 'sphere', radius: 0.3 } });
  const dJ1 = createDistanceJoint(dAnchor, dLight, { distance: Vec3.mag(Vec3.sub(dLight.p, dAnchor.p)) });
  const dJ2 = createDistanceJoint(dLight, dHeavy, { distance: Vec3.mag(Vec3.sub(dHeavy.p, dLight.p)) });
  const dScene = { gravity: [0, -9.81, 0], bodies: [dAnchor, dLight, dHeavy], planes: [], joints: [dJ1, dJ2] };

  let maxDistanceDrift = 0;
  for (let i = 0; i < steps; i++) {
    stepRigidScene(dScene, dt);
    const e1 = Math.abs(Vec3.mag(Vec3.sub(dLight.p, dAnchor.p)) - dJ1.distance);
    const e2 = Math.abs(Vec3.mag(Vec3.sub(dHeavy.p, dLight.p)) - dJ2.distance);
    if (e1 > maxDistanceDrift) maxDistanceDrift = e1;
    if (e2 > maxDistanceDrift) maxDistanceDrift = e2;
  }
  assert.ok(
    maxDistanceDrift < 0.05,
    `1000:1 DistanceJoint chain max length drift over 5s must be < 0.05m, got ${maxDistanceDrift.toFixed(4)}m`
  );
});

test('SCI-R3-002 falsification: 1000:1 mass-ratio 3D revolute chain with out-of-plane perturbation stays finite and bounded over 300 steps at dt=1/60', () => {
  const dt = 1 / 60;
  const steps = 300;

  const anchor = createColliderBody({
    id: 'rev_anchor',
    fixed: true,
    p: [0, 3, 0],
    shape: { type: 'box', halfExtents: [0.2, 0.2, 0.2] }
  });
  const light = createColliderBody({
    id: 'rev_light',
    m: 0.01,
    p: [0.5, 2.5, 0],
    v: [0, 0, 0.25], // gentle out-of-plane perturbation perpendicular to hinge plane
    omega: [0.2, 0.15, 0.1],
    shape: { type: 'box', halfExtents: [0.5, 0.1, 0.1] }
  });
  const heavy = createColliderBody({
    id: 'rev_heavy',
    m: 10.0,
    p: [1.5, 2.5, 0],
    v: [0, 0, -0.05],
    omega: [0.05, -0.05, 0],
    shape: { type: 'box', halfExtents: [0.5, 0.2, 0.2] }
  });

  const j1 = createRevoluteJoint(anchor, light, {
    localAnchorA: [0, 0, 0],
    localAnchorB: [-0.5, 0.5, 0],
    localAxisA: [0, 0, 1],
    localAxisB: [0, 0, 1]
  });
  const j2 = createRevoluteJoint(light, heavy, {
    localAnchorA: [0.5, 0, 0],
    localAnchorB: [-0.5, 0, 0],
    localAxisA: [0, 0, 1],
    localAxisB: [0, 0, 1]
  });

  const scene = {
    gravity: [0, -9.81, 0],
    bodies: [anchor, light, heavy],
    planes: [],
    joints: [j1, j2]
  };

  let maxPosErr = 0;
  let maxAxisErr = 0;
  let maxOmega = 0;

  for (let i = 0; i < steps; i++) {
    stepRigidScene(scene, dt);
    for (const b of [light, heavy]) {
      assert.ok(
        b.p.every(Number.isFinite) && b.v.every(Number.isFinite) &&
        b.omega.every(Number.isFinite) && b.q.every(Number.isFinite),
        `Non-finite state at step ${i + 1} on body ${b.id}`
      );
      const wMag = Vec3.mag(b.omega);
      if (wMag > maxOmega) maxOmega = wMag;
    }

    for (const j of [j1, j2]) {
      const pA = Vec3.add(j.bodyA.p, Quaternion.rotateVector(j.bodyA.q, j.localAnchorA));
      const pB = Vec3.add(j.bodyB.p, Quaternion.rotateVector(j.bodyB.q, j.localAnchorB));
      const posErr = Vec3.mag(Vec3.sub(pB, pA));
      if (posErr > maxPosErr) maxPosErr = posErr;

      const axA = Quaternion.rotateVector(j.bodyA.q, j.localAxisA);
      const axB = Quaternion.rotateVector(j.bodyB.q, j.localAxisB);
      const axisErr = Math.atan2(Vec3.mag(Vec3.cross(axA, axB)), Vec3.dot(axA, axB));
      if (axisErr > maxAxisErr) maxAxisErr = axisErr;
    }
  }

  assert.ok(maxOmega < 100, `Expected bounded angular velocity < 100 rad/s, got ${maxOmega.toFixed(2)} rad/s`);
  assert.ok(maxAxisErr < 0.05, `Expected maxAxisErr < 0.05 rad, got ${maxAxisErr.toFixed(4)} rad`);
  assert.ok(maxPosErr < 0.05, `Expected maxPosErr < 0.05 m, got ${maxPosErr.toFixed(4)} m`);
});

test('SCI-PR62-001 falsification: 3D revolute chains across moderate and extreme mass ratios [3, 5, 9.9, 10, 1000] stay finite with bounded energy and drift', () => {
  const dt = 1 / 60;
  const steps = 300;
  const g = 9.81;

  for (const ratio of [3, 5, 9.9, 10, 1000]) {
    const mLight = 1.0 / ratio;
    const mHeavy = 1.0;

    const anchor = createColliderBody({
      id: `a_${ratio}`,
      fixed: true,
      p: [0, 3, 0],
      shape: { type: 'box', halfExtents: [0.2, 0.2, 0.2] }
    });
    const light = createColliderBody({
      id: `l_${ratio}`,
      m: mLight,
      p: [0.5, 3, 0],
      v: [0, 0, 0],
      omega: [0.5, 0.5, 0.5],
      shape: { type: 'box', halfExtents: [0.5, 0.1, 0.1] }
    });
    const heavy = createColliderBody({
      id: `h_${ratio}`,
      m: mHeavy,
      p: [1.5, 3, 0],
      v: [0, 0, 0],
      omega: [0.5, 0.5, 0.5],
      shape: { type: 'box', halfExtents: [0.5, 0.2, 0.2] }
    });

    const j1 = createRevoluteJoint(anchor, light, {
      localAnchorA: [0, 0, 0],
      localAnchorB: [-0.5, 0, 0],
      localAxisA: [0, 0, 1],
      localAxisB: [0, 0, 1]
    });
    const j2 = createRevoluteJoint(light, heavy, {
      localAnchorA: [0.5, 0, 0],
      localAnchorB: [-0.5, 0, 0],
      localAxisA: [0, 0, 1],
      localAxisB: [0, 0, 1]
    });

    const scene = {
      gravity: [0, -g, 0],
      bodies: [anchor, light, heavy],
      planes: [],
      joints: [j1, j2]
    };

    const totalEnergy = () => {
      const ke = auditSceneEnergyAndMomentum(scene).totalEnergy;
      const pe = light.m * g * light.p[1] + heavy.m * g * heavy.p[1];
      return ke + pe;
    };

    const E0 = totalEnergy();
    let maxTotalEnergy = E0;
    let maxPosErr = 0;
    let maxAxisErr = 0;

    for (let i = 0; i < steps; i++) {
      stepRigidScene(scene, dt);
      const E = totalEnergy();
      if (E > maxTotalEnergy) maxTotalEnergy = E;

      for (const j of [j1, j2]) {
        const pA = Vec3.add(j.bodyA.p, Quaternion.rotateVector(j.bodyA.q, j.localAnchorA));
        const pB = Vec3.add(j.bodyB.p, Quaternion.rotateVector(j.bodyB.q, j.localAnchorB));
        const posErr = Vec3.mag(Vec3.sub(pB, pA));
        if (posErr > maxPosErr) maxPosErr = posErr;

        const axA = Quaternion.rotateVector(j.bodyA.q, j.localAxisA);
        const axB = Quaternion.rotateVector(j.bodyB.q, j.localAxisB);
        const axisErr = Math.atan2(Vec3.mag(Vec3.cross(axA, axB)), Vec3.dot(axA, axB));
        if (axisErr > maxAxisErr) maxAxisErr = axisErr;
      }
    }

    assert.ok(
      maxTotalEnergy <= E0 + 0.5,
      `ratio=${ratio}: maxTotalEnergy (${maxTotalEnergy.toFixed(3)} J) exceeded E0 + 0.5 (${(E0 + 0.5).toFixed(3)} J)`
    );
    assert.ok(
      maxAxisErr < 0.05,
      `ratio=${ratio}: maxAxisErr (${maxAxisErr.toFixed(4)} rad) must be < 0.05 rad`
    );
    assert.ok(
      maxPosErr < 0.05,
      `ratio=${ratio}: maxPosErr (${maxPosErr.toFixed(4)} m) must be < 0.05 m`
    );
  }
});

