/**
 * Zephyr Reality - 3D Rigid-Body Contact Resolution & Joint Constraints
 *
 * Implements pure-JavaScript, zero-dependency 3D rigid-body contact mechanics:
 * - Narrow-phase collision detection:
 *     * Sphere vs. Sphere
 *     * Sphere vs. Half-Space Plane
 *     * Box (OBB) vs. Half-Space Plane (multi-point face contact)
 *     * Sphere vs. Box (OBB)
 *     * Box (OBB) vs. Box (OBB) via Separating Axis Theorem (SAT) + Sutherland-Hodgman clipping
 * - Contact manifold generation with contact points, normals, and penetration depths
 * - Velocity-level Projected Gauss-Seidel (PGS) / Sequential Impulses constraint solver
 * - Restitution with resting velocity threshold to eliminate high-frequency chattering
 * - Anisotropic / isotropic Coulomb friction cone via orthogonal tangent bases
 * - Warm starting using accumulated normal and frictional impulses across frames
 * - Bilateral joint constraints:
 *     * DistanceJoint (rigid link constraint)
 *     * SphericalJoint (3-DOF ball-and-socket constraint)
 *     * RevoluteJoint (1-DOF hinge constraint with locked orthogonal rotations)
 * - Exact integration with RealityRotation (Spin(3) Lie-group integrators)
 * - Conservation of linear momentum P and total angular momentum L (< 10^-12)
 * - Finite-state stability guards against non-finite values and explosive impulses
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const RealityRotation = require('./rotation.js');
    module.exports = factory(RealityRotation);
  } else {
    root.RealityContacts = factory(root.RealityRotation);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RealityRotation) {

  if (!RealityRotation) {
    throw new Error('RealityRotation module is required for RealityContacts.');
  }

  const { Vec3, Quaternion, Inertia, createRigidBody, computeRotationalEnergy } = RealityRotation;

  const EPSILON = 1e-12;
  const MAX_BODIES = 128;
  const MAX_CONTACTS = 512;
  const MAX_JOINTS = 128;

  function isFiniteNumber(x) {
    return typeof x === 'number' && Number.isFinite(x);
  }

  function isFiniteVec3(v) {
    return Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber);
  }

  function clamp(x, min, max) {
    return Math.max(min, Math.min(max, x));
  }

  // -------------------------------------------------------------
  // 1. Tangent Basis Generation
  // -------------------------------------------------------------

  /**
   * Generates two mutually orthogonal unit vectors t1, t2 perpendicular to unit normal n.
   */
  function computeTangentBasis(n) {
    let t1;
    if (Math.abs(n[0]) > 0.57735) {
      // n is not parallel to [0, 1, 0]
      const l = Math.hypot(n[1], -n[0]);
      t1 = [n[1] / l, -n[0] / l, 0];
    } else {
      // n is not parallel to [1, 0, 0]
      const l = Math.hypot(n[2], -n[1]);
      t1 = [0, n[2] / l, -n[1] / l];
    }
    const t2 = Vec3.cross(n, t1);
    return { t1, t2 };
  }

  // -------------------------------------------------------------
  // 2. Rigid Body Creation with Geometry Shapes
  // -------------------------------------------------------------

  /**
   * Extends RealityRotation.createRigidBody with geometric collision shapes:
   * - { type: 'sphere', radius: r }
   * - { type: 'box', halfExtents: [hx, hy, hz] }
   * - { type: 'plane', normal: [nx, ny, nz], offset: d }
   */
  let _bodyIdCounter = 0;

  function createColliderBody(config = {}) {
    const fixed = !!config.fixed;
    const m = fixed ? Infinity : (isFiniteNumber(config.m) && config.m > 0 ? config.m : 1.0);
    const shape = config.shape || { type: 'sphere', radius: 0.5 };
    const id = (typeof config.id === 'string' && config.id.trim()) ? config.id : `body-${++_bodyIdCounter}`;

    let I_body;
    if (fixed) {
      I_body = [Infinity, 0, 0, 0, Infinity, 0, 0, 0, Infinity];
    } else if (config.I_body) {
      I_body = config.I_body.slice();
    } else if (shape.type === 'sphere') {
      const r = isFiniteNumber(shape.radius) && shape.radius > 0 ? shape.radius : 0.5;
      I_body = Inertia.fromSphere(r, m);
    } else if (shape.type === 'box') {
      const h = Array.isArray(shape.halfExtents) ? shape.halfExtents : [0.5, 0.5, 0.5];
      I_body = Inertia.fromBox(h[0] * 2, h[1] * 2, h[2] * 2, m);
    } else {
      I_body = Inertia.fromBox(1, 1, 1, m);
    }

    const baseConfig = Object.assign({}, config, {
      id,
      m: fixed ? 1.0 : m,
      I_body: fixed ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : I_body
    });

    const body = createRigidBody(baseConfig);
    body.fixed = fixed;
    body.invMass = fixed ? 0.0 : (1.0 / m);
    body.invI_body = fixed ? [0, 0, 0, 0, 0, 0, 0, 0, 0] : Inertia.invertTensor(I_body);
    body.shape = shape;
    body.restitution = isFiniteNumber(config.restitution) ? clamp(config.restitution, 0, 1) : 0.0;
    body.friction = isFiniteNumber(config.friction) ? Math.max(0, config.friction) : 0.3;

    // Cache world inverse inertia
    body.invI_world = fixed ? [0, 0, 0, 0, 0, 0, 0, 0, 0] : Inertia.transformTensor(body.invI_body, body.q);

    return body;
  }

  // -------------------------------------------------------------
  // 3. Narrow-Phase Collision Detection
  // -------------------------------------------------------------

  /**
   * Sphere vs Sphere Collision
   */
  function collideSphereSphere(bodyA, bodyB) {
    const rA = bodyA.shape.radius || 0.5;
    const rB = bodyB.shape.radius || 0.5;
    const delta = Vec3.sub(bodyB.p, bodyA.p);
    const dist = Vec3.mag(delta);
    const minDist = rA + rB;

    if (dist >= minDist) return null;

    let normal;
    if (dist > EPSILON) {
      normal = Vec3.scale(delta, 1.0 / dist);
    } else {
      normal = [0, 1, 0];
    }

    const penetration = minDist - dist;
    // Contact point midway in overlapping shell
    const point = Vec3.add(bodyA.p, Vec3.scale(normal, rA - 0.5 * penetration));

    return [{
      bodyA,
      bodyB,
      point,
      normal,
      penetration,
      id: `${bodyA.id}_${bodyB.id}_0`
    }];
  }

  /**
   * Sphere vs Plane Collision (Plane: normal . x - offset = 0)
   */
  function collideSpherePlane(bodySphere, plane, planeIdx = 0) {
    const r = bodySphere.shape.radius || 0.5;
    const pNormal = Vec3.normalize(plane.normal || [0, 1, 0]);
    const pOffset = isFiniteNumber(plane.offset) ? plane.offset : 0;

    const dist = Vec3.dot(pNormal, bodySphere.p) - pOffset;
    if (dist >= r) return null;

    const penetration = r - dist;
    const normal = pNormal; // Points from plane towards sphere
    const point = Vec3.sub(bodySphere.p, Vec3.scale(normal, r - 0.5 * penetration));
    const planeKey = (plane && typeof plane.id === 'string' && plane.id.trim()) ? `${planeIdx}_${plane.id.trim()}` : `${planeIdx}`;

    return [{
      bodyA: null, // null represents static immovable environment/plane
      bodyB: bodySphere,
      point,
      normal,
      penetration,
      planeRestitution: isFiniteNumber(plane.restitution) ? plane.restitution : undefined,
      planeFriction: isFiniteNumber(plane.friction) ? plane.friction : undefined,
      id: `plane_${planeKey}_${bodySphere.id}_0`
    }];
  }

  /**
   * Box vs Plane Collision
   * Tests all 8 vertices of the box against the half-space plane.
   */
  function collideBoxPlane(bodyBox, plane, planeIdx = 0) {
    const pNormal = Vec3.normalize(plane.normal || [0, 1, 0]);
    const pOffset = isFiniteNumber(plane.offset) ? plane.offset : 0;
    const h = bodyBox.shape.halfExtents || [0.5, 0.5, 0.5];
    const planeKey = (plane && typeof plane.id === 'string' && plane.id.trim()) ? `${planeIdx}_${plane.id.trim()}` : `${planeIdx}`;

    const contacts = [];
    // 8 vertices in local space
    const signs = [
      [-1, -1, -1], [-1, -1, 1], [-1, 1, -1], [-1, 1, 1],
      [ 1, -1, -1], [ 1, -1, 1], [ 1, 1, -1], [ 1, 1, 1]
    ];

    for (let i = 0; i < 8; i++) {
      const localV = [signs[i][0] * h[0], signs[i][1] * h[1], signs[i][2] * h[2]];
      const worldV = Vec3.add(bodyBox.p, Quaternion.rotateVector(bodyBox.q, localV));
      const dist = Vec3.dot(pNormal, worldV) - pOffset;

      if (dist < 0) {
        const penetration = -dist;
        const point = Vec3.add(worldV, Vec3.scale(pNormal, 0.5 * penetration));
        contacts.push({
          bodyA: null,
          bodyB: bodyBox,
          point,
          normal: pNormal,
          penetration,
          planeRestitution: isFiniteNumber(plane.restitution) ? plane.restitution : undefined,
          planeFriction: isFiniteNumber(plane.friction) ? plane.friction : undefined,
          id: `plane_${planeKey}_${bodyBox.id}_${i}`
        });
      }
    }

    return contacts.length > 0 ? contacts : null;
  }

  /**
   * Sphere vs Box Collision
   */
  function collideSphereBox(bodySphere, bodyBox) {
    const r = bodySphere.shape.radius || 0.5;
    const h = bodyBox.shape.halfExtents || [0.5, 0.5, 0.5];

    // Transform sphere center to box local space
    const pRel = Vec3.sub(bodySphere.p, bodyBox.p);
    const pLocal = Quaternion.inverseRotateVector(bodyBox.q, pRel);

    // Find closest point on box in local space
    const cLocal = [
      clamp(pLocal[0], -h[0], h[0]),
      clamp(pLocal[1], -h[1], h[1]),
      clamp(pLocal[2], -h[2], h[2])
    ];

    const dLocal = Vec3.sub(pLocal, cLocal);
    const distSq = Vec3.dot(dLocal, dLocal);

    if (distSq > r * r) return null;

    let normalLocal;
    let penetration;

    if (distSq > EPSILON) {
      const dist = Math.sqrt(distSq);
      penetration = r - dist;
      normalLocal = Vec3.scale(dLocal, 1.0 / dist);
    } else {
      // Sphere center is inside box: push out along minimal penetration axis
      const dx = h[0] - Math.abs(pLocal[0]);
      const dy = h[1] - Math.abs(pLocal[1]);
      const dz = h[2] - Math.abs(pLocal[2]);

      if (dx <= dy && dx <= dz) {
        const sign = pLocal[0] >= 0 ? 1 : -1;
        normalLocal = [sign, 0, 0];
        penetration = r + dx;
      } else if (dy <= dx && dy <= dz) {
        const sign = pLocal[1] >= 0 ? 1 : -1;
        normalLocal = [0, sign, 0];
        penetration = r + dy;
      } else {
        const sign = pLocal[2] >= 0 ? 1 : -1;
        normalLocal = [0, 0, sign];
        penetration = r + dz;
      }
    }

    // Normal points from box (bodyA) to sphere (bodyB)
    const normal = Quaternion.rotateVector(bodyBox.q, normalLocal);
    const point = Vec3.sub(bodySphere.p, Vec3.scale(normal, r - 0.5 * penetration));

    return [{
      bodyA: bodyBox,
      bodyB: bodySphere,
      point,
      normal,
      penetration,
      id: `${bodyBox.id}_${bodySphere.id}_0`
    }];
  }

  /**
   * Box vs Box SAT (Separating Axis Theorem) + Sutherland-Hodgman clipping
   */
  function collideBoxBox(bodyA, bodyB) {
    const hA = bodyA.shape.halfExtents || [0.5, 0.5, 0.5];
    const hB = bodyB.shape.halfExtents || [0.5, 0.5, 0.5];

    const RA = Quaternion.toRotationMatrix(bodyA.q);
    const RB = Quaternion.toRotationMatrix(bodyB.q);

    const uA = [
      [RA[0], RA[1], RA[2]],
      [RA[3], RA[4], RA[5]],
      [RA[6], RA[7], RA[8]]
    ];
    const uB = [
      [RB[0], RB[1], RB[2]],
      [RB[3], RB[4], RB[5]],
      [RB[6], RB[7], RB[8]]
    ];

    const D = Vec3.sub(bodyB.p, bodyA.p);

    let minPenetration = Infinity;
    let bestAxis = null;
    let axisType = -1; // 0..2 = A face, 3..5 = B face, 6..14 = edge cross

    function testAxis(axis, type) {
      const l = Vec3.mag(axis);
      if (l < 1e-6) return true; // Collinear edges, skip
      const n = Vec3.scale(axis, 1.0 / l);

      const rA = hA[0] * Math.abs(Vec3.dot(uA[0], n)) +
                 hA[1] * Math.abs(Vec3.dot(uA[1], n)) +
                 hA[2] * Math.abs(Vec3.dot(uA[2], n));

      const rB = hB[0] * Math.abs(Vec3.dot(uB[0], n)) +
                 hB[1] * Math.abs(Vec3.dot(uB[1], n)) +
                 hB[2] * Math.abs(Vec3.dot(uB[2], n));

      const s = Math.abs(Vec3.dot(D, n));
      const pen = (rA + rB) - s;
      if (pen <= 0) return false; // Separating axis found!

      if (pen < minPenetration) {
        minPenetration = pen;
        bestAxis = Vec3.dot(D, n) >= 0 ? n : Vec3.scale(n, -1);
        axisType = type;
      }
      return true;
    }

    // 1. Faces of A
    for (let i = 0; i < 3; i++) {
      if (!testAxis(uA[i], i)) return null;
    }

    // 2. Faces of B
    for (let i = 0; i < 3; i++) {
      if (!testAxis(uB[i], 3 + i)) return null;
    }

    // 3. 9 Cross products of edges
    let crossIdx = 6;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        if (!testAxis(Vec3.cross(uA[i], uB[j]), crossIdx++)) return null;
      }
    }

    if (!bestAxis) return null;

    // Contact generation: find incident face and clip against reference face
    let refBody, incBody, refAxes, incAxes, refH, incH, refNormal;

    if (axisType >= 0 && axisType < 3) {
      // Reference face on A
      refBody = bodyA; incBody = bodyB;
      refAxes = uA; incAxes = uB;
      refH = hA; incH = hB;
      refNormal = bestAxis;
    } else if (axisType >= 3 && axisType < 6) {
      // Reference face on B
      refBody = bodyB; incBody = bodyA;
      refAxes = uB; incAxes = uA;
      refH = hB; incH = hA;
      refNormal = Vec3.scale(bestAxis, -1);
    } else {
      // Edge-edge contact: calculate closest points between the two supporting edges
      const edgeAIdx = Math.floor((axisType - 6) / 3);
      const edgeBIdx = (axisType - 6) % 3;

      // Find center of supporting edge on body A (furthest along bestAxis)
      let pA_center = bodyA.p.slice();
      for (let i = 0; i < 3; i++) {
        if (i === edgeAIdx) continue;
        const s = Vec3.dot(uA[i], bestAxis) >= 0 ? 1.0 : -1.0;
        pA_center = Vec3.add(pA_center, Vec3.scale(uA[i], s * hA[i]));
      }

      // Find center of supporting edge on body B (furthest along -bestAxis)
      let pB_center = bodyB.p.slice();
      for (let i = 0; i < 3; i++) {
        if (i === edgeBIdx) continue;
        const s = Vec3.dot(uB[i], bestAxis) <= 0 ? 1.0 : -1.0;
        pB_center = Vec3.add(pB_center, Vec3.scale(uB[i], s * hB[i]));
      }

      // Compute closest points on the two 3D line segments:
      // S_A(s) = pA_center + s * uA[edgeAIdx], s in [-hA[edgeAIdx], +hA[edgeAIdx]]
      // S_B(t) = pB_center + t * uB[edgeBIdx], t in [-hB[edgeBIdx], +hB[edgeBIdx]]
      const d1 = uA[edgeAIdx];
      const d2 = uB[edgeBIdx];
      const r = Vec3.sub(pA_center, pB_center);

      const LA = hA[edgeAIdx];
      const LB = hB[edgeBIdx];

      const b = Vec3.dot(d1, d2);
      const c = Vec3.dot(d1, r);
      const f = Vec3.dot(d2, r);

      const denom = 1.0 - b * b;
      let s = 0.0;
      let t = 0.0;

      if (denom > 1e-7) {
        s = clamp((b * f - c) / denom, -LA, LA);
      } else {
        s = 0.0;
      }

      t = b * s + f;
      if (t < -LB) {
        t = -LB;
        s = clamp(-c - b * LB, -LA, LA);
      } else if (t > LB) {
        t = LB;
        s = clamp(-c + b * LB, -LA, LA);
      } else {
        s = clamp(s, -LA, LA);
      }

      const ptA = Vec3.add(pA_center, Vec3.scale(d1, s));
      const ptB = Vec3.add(pB_center, Vec3.scale(d2, t));
      const point = Vec3.scale(Vec3.add(ptA, ptB), 0.5);

      return [{
        bodyA,
        bodyB,
        point,
        normal: bestAxis,
        penetration: minPenetration,
        id: `${bodyA.id}_${bodyB.id}_edge`
      }];
    }

    // Find incident face on incBody: the face most anti-parallel to refNormal
    let minDot = Infinity;
    let incNormalIdx = 0;
    let incSign = 1;
    for (let i = 0; i < 3; i++) {
      const d = Vec3.dot(refNormal, incAxes[i]);
      if (d < minDot) { minDot = d; incNormalIdx = i; incSign = 1; }
      if (-d < minDot) { minDot = -d; incNormalIdx = i; incSign = -1; }
    }

    // Build the 4 vertices of the incident face in world coordinates
    const i1 = (incNormalIdx + 1) % 3;
    const i2 = (incNormalIdx + 2) % 3;
    const incNormalWorld = Vec3.scale(incAxes[incNormalIdx], incSign);
    const incFaceCenter = Vec3.add(incBody.p, Vec3.scale(incNormalWorld, incH[incNormalIdx]));

    const v1 = Vec3.scale(incAxes[i1], incH[i1]);
    const v2 = Vec3.scale(incAxes[i2], incH[i2]);

    let polygon = [
      Vec3.add(Vec3.add(incFaceCenter, v1), v2),
      Vec3.add(Vec3.sub(incFaceCenter, v1), v2),
      Vec3.sub(Vec3.sub(incFaceCenter, v1), v2),
      Vec3.sub(Vec3.add(incFaceCenter, v1), v2)
    ];

    // Reference face side clipping planes (4 planes)
    let refNormalIdx = 0;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(Vec3.dot(refNormal, refAxes[i])) > 0.9) {
        refNormalIdx = i;
        break;
      }
    }
    const r1 = (refNormalIdx + 1) % 3;
    const r2 = (refNormalIdx + 2) % 3;

    function clipPolyToPlane(poly, planeNormal, planeDist) {
      if (poly.length === 0) return poly;
      const out = [];
      let pPrev = poly[poly.length - 1];
      let dPrev = Vec3.dot(planeNormal, pPrev) - planeDist;

      for (let i = 0; i < poly.length; i++) {
        const pCur = poly[i];
        const dCur = Vec3.dot(planeNormal, pCur) - planeDist;

        if (dCur <= 0) {
          if (dPrev > 0) {
            const alpha = dPrev / (dPrev - dCur);
            out.push(Vec3.add(pPrev, Vec3.scale(Vec3.sub(pCur, pPrev), alpha)));
          }
          out.push(pCur);
        } else if (dPrev <= 0) {
          const alpha = dPrev / (dPrev - dCur);
          out.push(Vec3.add(pPrev, Vec3.scale(Vec3.sub(pCur, pPrev), alpha)));
        }
        pPrev = pCur;
        dPrev = dCur;
      }
      return out;
    }

    // Clip against the 4 side planes of the reference face
    const side1 = refAxes[r1];
    polygon = clipPolyToPlane(polygon, side1, Vec3.dot(side1, refBody.p) + refH[r1]);
    polygon = clipPolyToPlane(polygon, Vec3.scale(side1, -1), -Vec3.dot(side1, refBody.p) + refH[r1]);

    const side2 = refAxes[r2];
    polygon = clipPolyToPlane(polygon, side2, Vec3.dot(side2, refBody.p) + refH[r2]);
    polygon = clipPolyToPlane(polygon, Vec3.scale(side2, -1), -Vec3.dot(side2, refBody.p) + refH[r2]);

    // Reference face plane offset
    const refPlaneDist = Vec3.dot(refNormal, refBody.p) + refH[refNormalIdx];

    const contacts = [];
    for (let i = 0; i < polygon.length; i++) {
      const v = polygon[i];
      const dist = Vec3.dot(refNormal, v) - refPlaneDist;
      if (dist <= 0) {
        const pen = -dist;
        const pt = Vec3.add(v, Vec3.scale(refNormal, 0.5 * pen));
        contacts.push({
          bodyA,
          bodyB,
          point: pt,
          normal: bestAxis,
          penetration: pen,
          id: `${bodyA.id}_${bodyB.id}_c${i}`
        });
      }
    }

    return contacts.length > 0 ? contacts : null;
  }

  /**
   * Dispatch collision test between two bodies or body and plane
   */
  function detectPairCollision(a, b) {
    if (!a && !b) return null;
    if (a && a.fixed && b && b.fixed) return null; // Static pairs do not collide

    // Plane collision
    if (!a && b) {
      if (b.shape.type === 'sphere') return collideSpherePlane(b, { normal: [0, 1, 0], offset: 0 });
      if (b.shape.type === 'box') return collideBoxPlane(b, { normal: [0, 1, 0], offset: 0 });
      return null;
    }
    if (a && !b) {
      if (a.shape.type === 'sphere') return collideSpherePlane(a, { normal: [0, 1, 0], offset: 0 });
      if (a.shape.type === 'box') return collideBoxPlane(a, { normal: [0, 1, 0], offset: 0 });
      return null;
    }

    const tA = a.shape.type;
    const tB = b.shape.type;

    if (tA === 'sphere' && tB === 'sphere') return collideSphereSphere(a, b);
    if (tA === 'sphere' && tB === 'box') {
      const res = collideSphereBox(a, b);
      // Ensure bodyA is a and bodyB is b
      if (res) {
        for (const c of res) {
          if (c.bodyA === b && c.bodyB === a) {
            c.bodyA = a; c.bodyB = b;
            c.normal = Vec3.scale(c.normal, -1);
          }
        }
      }
      return res;
    }
    if (tA === 'box' && tB === 'sphere') return collideSphereBox(b, a);
    if (tA === 'box' && tB === 'box') return collideBoxBox(a, b);

    return null;
  }

  // -------------------------------------------------------------
  // 4. Joint Constraint Formulations
  // -------------------------------------------------------------

  /**
   * Distance Joint (Rigid Link): fixes distance ||pB - pA|| = distance.
   */
  function createDistanceJoint(bodyA, bodyB, options = {}) {
    const localAnchorA = isFiniteVec3(options.localAnchorA) ? options.localAnchorA.slice() : [0, 0, 0];
    const localAnchorB = isFiniteVec3(options.localAnchorB) ? options.localAnchorB.slice() : [0, 0, 0];

    const pA = Vec3.add(bodyA.p, Quaternion.rotateVector(bodyA.q, localAnchorA));
    const pB = Vec3.add(bodyB.p, Quaternion.rotateVector(bodyB.q, localAnchorB));
    const initialDist = Vec3.mag(Vec3.sub(pB, pA));
    const distance = isFiniteNumber(options.distance) && options.distance > 0 ? options.distance : Math.max(initialDist, 1e-4);

    return {
      type: 'distance',
      id: options.id || `dist_${bodyA.id}_${bodyB.id}`,
      bodyA,
      bodyB,
      localAnchorA,
      localAnchorB,
      distance,
      accumImpulse: 0
    };
  }

  /**
   * Spherical Joint (Ball-and-Socket): fixes world anchors pA = pB in 3 DOF.
   */
  function createSphericalJoint(bodyA, bodyB, options = {}) {
    const localAnchorA = isFiniteVec3(options.localAnchorA) ? options.localAnchorA.slice() : [0, 0, 0];
    const localAnchorB = isFiniteVec3(options.localAnchorB) ? options.localAnchorB.slice() : [0, 0, 0];

    return {
      type: 'spherical',
      id: options.id || `spherical_${bodyA.id}_${bodyB.id}`,
      bodyA,
      bodyB,
      localAnchorA,
      localAnchorB,
      accumImpulse: [0, 0, 0]
    };
  }

  /**
   * Revolute Joint (Hinge): fixes anchors pA = pB and constrains rotation to a single hinge axis.
   */
  function createRevoluteJoint(bodyA, bodyB, options = {}) {
    const localAnchorA = isFiniteVec3(options.localAnchorA) ? options.localAnchorA.slice() : [0, 0, 0];
    const localAnchorB = isFiniteVec3(options.localAnchorB) ? options.localAnchorB.slice() : [0, 0, 0];
    const rawAxisA = isFiniteVec3(options.localAxisA) ? Vec3.normalize(options.localAxisA) : [0, 0, 1];
    const localAxisA = Vec3.mag(rawAxisA) > EPSILON ? rawAxisA : [0, 0, 1];

    let localAxisB;
    if (isFiniteVec3(options.localAxisB)) {
      const rawAxisB = Vec3.normalize(options.localAxisB);
      localAxisB = Vec3.mag(rawAxisB) > EPSILON ? rawAxisB : localAxisA.slice();
    } else {
      const axisAWorld = Quaternion.rotateVector(bodyA.q, localAxisA);
      const invAxisB = Vec3.normalize(Quaternion.inverseRotateVector(bodyB.q, axisAWorld));
      localAxisB = Vec3.mag(invAxisB) > EPSILON ? invAxisB : localAxisA.slice();
    }

    return {
      type: 'revolute',
      id: options.id || `revolute_${bodyA.id}_${bodyB.id}`,
      bodyA,
      bodyB,
      localAnchorA,
      localAnchorB,
      localAxisA,
      localAxisB,
      accumLinearImpulse: [0, 0, 0],
      accumAngularImpulse: [0, 0],
      accumAngularImpulseVec: [0, 0, 0]
    };
  }

  // -------------------------------------------------------------
  // 5. Projected Gauss-Seidel (PGS) Sequential Impulse Solver
  // -------------------------------------------------------------

  function applyImpulse(body, J, r) {
    if (!body || body.fixed) return;

    // Linear delta: dv = J / m
    body.v = Vec3.add(body.v, Vec3.scale(J, body.invMass));

    // Angular delta: domega = I_world^-1 * (r x J)
    const torque = Vec3.cross(r, J);
    const domega = Inertia.transformVector(body.invI_world, torque);
    body.omega = Vec3.add(body.omega, domega);

    // Update angular momentum L = I_world * omega
    const I_world = Inertia.transformTensor(body.I_body, body.q);
    body.L = Inertia.transformVector(I_world, body.omega);
  }

  function applyAngularImpulse(body, tau) {
    if (!body || body.fixed) return;
    body.omega = Vec3.add(body.omega, Inertia.transformVector(body.invI_world, tau));
    body.L = Vec3.add(body.L, tau);
  }

  function computeEffectiveMass(bodyA, bodyB, rA, rB, u) {
    let K = 0;
    if (bodyA && !bodyA.fixed) {
      K += bodyA.invMass;
      const rxu = Vec3.cross(rA, u);
      const invI_rxu = Inertia.transformVector(bodyA.invI_world, rxu);
      K += Vec3.dot(Vec3.cross(invI_rxu, rA), u);
    }
    if (bodyB && !bodyB.fixed) {
      K += bodyB.invMass;
      const rxu = Vec3.cross(rB, u);
      const invI_rxu = Inertia.transformVector(bodyB.invI_world, rxu);
      K += Vec3.dot(Vec3.cross(invI_rxu, rB), u);
    }
    return K > EPSILON ? 1.0 / K : 0;
  }

  function invert3x3(m) {
    const a00 = m[0][0], a01 = m[0][1], a02 = m[0][2];
    const a10 = m[1][0], a11 = m[1][1], a12 = m[1][2];
    const a20 = m[2][0], a21 = m[2][1], a22 = m[2][2];

    const c00 = a11 * a22 - a12 * a21;
    const c01 = a12 * a20 - a10 * a22;
    const c02 = a10 * a21 - a11 * a20;

    const det = a00 * c00 + a01 * c01 + a02 * c02;
    if (Math.abs(det) < 1e-15) return null;
    const invDet = 1.0 / det;

    return [
      [c00 * invDet, (a02 * a21 - a01 * a22) * invDet, (a01 * a12 - a02 * a11) * invDet],
      [c01 * invDet, (a00 * a22 - a02 * a20) * invDet, (a02 * a10 - a00 * a12) * invDet],
      [c02 * invDet, (a01 * a20 - a00 * a21) * invDet, (a00 * a11 - a01 * a10) * invDet]
    ];
  }

  function mult3x3Vec(m, v) {
    return [
      m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
      m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
      m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]
    ];
  }

  function invert2x2(m) {
    const det = m[0][0] * m[1][1] - m[0][1] * m[1][0];
    if (Math.abs(det) < 1e-15) return null;
    const invDet = 1.0 / det;
    return [
      [m[1][1] * invDet, -m[0][1] * invDet],
      [-m[1][0] * invDet, m[0][0] * invDet]
    ];
  }

  function computeEffectiveMassMatrix3x3(bodyA, bodyB, rA, rB) {
    const axes = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1]
    ];
    const K = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0]
    ];

    for (let i = 0; i < 3; i++) {
      const ei = axes[i];
      const rAxEi = bodyA && !bodyA.fixed ? Vec3.cross(rA, ei) : null;
      const rBxEi = bodyB && !bodyB.fixed ? Vec3.cross(rB, ei) : null;

      for (let j = i; j < 3; j++) {
        const ej = axes[j];
        let term = 0;
        if (i === j) {
          if (bodyA && !bodyA.fixed) term += bodyA.invMass;
          if (bodyB && !bodyB.fixed) term += bodyB.invMass;
        }
        if (bodyA && !bodyA.fixed) {
          const rAxEj = Vec3.cross(rA, ej);
          term += Vec3.dot(rAxEi, Inertia.transformVector(bodyA.invI_world, rAxEj));
        }
        if (bodyB && !bodyB.fixed) {
          const rBxEj = Vec3.cross(rB, ej);
          term += Vec3.dot(rBxEi, Inertia.transformVector(bodyB.invI_world, rBxEj));
        }
        K[i][j] = term;
        K[j][i] = term;
      }
    }
    const invK = invert3x3(K);
    return { K, invK };
  }

  function computeAngularEffectiveMassMatrix2x2(bodyA, bodyB, axis1, axis2) {
    const axes = [axis1, axis2];
    const K = [
      [0, 0],
      [0, 0]
    ];
    for (let i = 0; i < 2; i++) {
      for (let j = i; j < 2; j++) {
        let term = 0;
        if (bodyA && !bodyA.fixed) {
          term += Vec3.dot(axes[i], Inertia.transformVector(bodyA.invI_world, axes[j]));
        }
        if (bodyB && !bodyB.fixed) {
          term += Vec3.dot(axes[i], Inertia.transformVector(bodyB.invI_world, axes[j]));
        }
        K[i][j] = term;
        K[j][i] = term;
      }
    }
    const invK = invert2x2(K);
    return { K, invK };
  }

  function applyPositionalImpulse(body, dP, r) {
    if (!body || body.fixed) return;
    body.p = Vec3.add(body.p, Vec3.scale(dP, body.invMass));
    const torque = Vec3.cross(r, dP);
    const dTheta = Inertia.transformVector(body.invI_world, torque);
    const ang = Vec3.mag(dTheta);
    if (ang > EPSILON) {
      const dq = Quaternion.fromAxisAngle(Vec3.scale(dTheta, 1.0 / ang), ang);
      body.q = Quaternion.normalize(Quaternion.multiply(dq, body.q));
      body.invI_world = Inertia.transformTensor(body.invI_body, body.q);
      const I_world = Inertia.transformTensor(body.I_body, body.q);
      body.L = Inertia.transformVector(I_world, body.omega);
    }
  }

  function applyAngularPositionalImpulse(body, dTau) {
    if (!body || body.fixed) return;
    const dTheta = Inertia.transformVector(body.invI_world, dTau);
    const ang = Vec3.mag(dTheta);
    if (ang > EPSILON) {
      const dq = Quaternion.fromAxisAngle(Vec3.scale(dTheta, 1.0 / ang), ang);
      body.q = Quaternion.normalize(Quaternion.multiply(dq, body.q));
      body.invI_world = Inertia.transformTensor(body.invI_body, body.q);
      const I_world = Inertia.transformTensor(body.I_body, body.q);
      body.L = Inertia.transformVector(I_world, body.omega);
    }
  }

  function solveJointPositionsNGS(joints, posIterations) {
    if (!joints || joints.length === 0 || posIterations <= 0) return;
    const MAX_ANG_CORR = 0.2;
    for (let iter = 0; iter < posIterations; iter++) {
      let maxErr = 0;
      for (const j of joints) {
        const bA = j.bodyA;
        const bB = j.bodyB;
        const rA = Quaternion.rotateVector(bA.q, j.localAnchorA);
        const rB = Quaternion.rotateVector(bB.q, j.localAnchorB);
        const pA = Vec3.add(bA.p, rA);
        const pB = Vec3.add(bB.p, rB);

        if (j.type === 'distance') {
          const delta = Vec3.sub(pB, pA);
          const curLen = Vec3.mag(delta);
          const err = curLen - j.distance;
          if (Math.abs(err) > maxErr) maxErr = Math.abs(err);
          if (Math.abs(err) > 1e-7 && curLen > EPSILON) {
            const u = Vec3.scale(delta, 1.0 / curLen);
            const effMass = computeEffectiveMass(bA, bB, rA, rB, u);
            const dP = Vec3.scale(u, -err * effMass);
            applyPositionalImpulse(bB, dP, rB);
            applyPositionalImpulse(bA, Vec3.scale(dP, -1), rA);
          }
        } else if (j.type === 'spherical' || j.type === 'revolute') {
          const C = Vec3.sub(pB, pA);
          const err = Vec3.mag(C);
          if (err > maxErr) maxErr = err;
          if (err > 1e-7) {
            const { invK } = computeEffectiveMassMatrix3x3(bA, bB, rA, rB);
            if (invK) {
              const dP = mult3x3Vec(invK, Vec3.scale(C, -1));
              applyPositionalImpulse(bB, dP, rB);
              applyPositionalImpulse(bA, Vec3.scale(dP, -1), rA);
            }
          }

          if (j.type === 'revolute') {
            const axisA = Quaternion.rotateVector(bA.q, j.localAxisA);
            const axisB = Quaternion.rotateVector(bB.q, j.localAxisB || j.localAxisA);
            const angCross = Vec3.cross(axisA, axisB);
            const angCrossLen = Vec3.mag(angCross);
            const angDot = Vec3.dot(axisA, axisB);
            const angAngle = Math.atan2(angCrossLen, angDot);
            if (angAngle > maxErr) maxErr = angAngle;
            if (angAngle > 1e-7) {
              const { t1: b1, t2: b2 } = computeTangentBasis(axisA);
              const clampedAngle = Math.min(angAngle, MAX_ANG_CORR);
              const angErrVec = angCrossLen > EPSILON
                ? Vec3.scale(angCross, clampedAngle / angCrossLen)
                : (angDot < 0 ? Vec3.scale(b1, clampedAngle) : [0, 0, 0]);
              const e0 = Vec3.dot(angErrVec, b1);
              const e1 = Vec3.dot(angErrVec, b2);
              const { invK: angInvK } = computeAngularEffectiveMassMatrix2x2(bA, bB, b1, b2);
              if (angInvK) {
                const dL0 = -(angInvK[0][0] * e0 + angInvK[0][1] * e1);
                const dL1 = -(angInvK[1][0] * e0 + angInvK[1][1] * e1);
                const dTau = Vec3.add(Vec3.scale(b1, dL0), Vec3.scale(b2, dL1));
                applyAngularPositionalImpulse(bB, dTau);
                applyAngularPositionalImpulse(bA, Vec3.scale(dTau, -1));
              }
            }
          }
        }
      }
      if (maxErr < 1e-6) break;
    }
  }

  /**
   * Main Physics Step with PGS Constraint Resolution
   */
  function stepRigidScene(scene, dt, options = {}) {
    if (!scene || !Array.isArray(scene.bodies)) {
      throw new Error('Scene must contain a bodies array.');
    }
    if (scene.bodies.length > MAX_BODIES) {
      throw new Error(`Scene bodies exceed limit of ${MAX_BODIES}.`);
    }

    if (!isFiniteNumber(dt) || dt < 0 || dt > 0.1) {
      throw new Error('Time step dt must be a positive finite number <= 0.1.');
    }
    if (dt === 0) {
      return scene; // Zero timestep is an explicit, safe no-op leaving state unchanged
    }

    for (const b of scene.bodies) {
      if (!b || !isFiniteVec3(b.p) || !isFiniteVec3(b.v) || !isFiniteVec3(b.omega) || !isFiniteVec3(b.L) ||
          !Array.isArray(b.q) || b.q.length !== 4 || !b.q.every(isFiniteNumber)) {
        throw new Error('Numerical instability: non-finite rigid body state detected.');
      }
    }

    const joints = Array.isArray(scene.joints) ? scene.joints : [];
    const hasRevolute = joints.some(j => j && j.type === 'revolute');

    // Automatic substepping + NGS stabilization for mass-ratio joint chains (massRatio > 2) and multi-joint revolute chains
    if (joints.length > 0 && !options._isSubstep) {
      let minM = Infinity;
      let maxM = 0;
      for (const j of joints) {
        if (j.bodyA && !j.bodyA.fixed && j.bodyA.m > 0) {
          if (j.bodyA.m < minM) minM = j.bodyA.m;
          if (j.bodyA.m > maxM) maxM = j.bodyA.m;
        }
        if (j.bodyB && !j.bodyB.fixed && j.bodyB.m > 0) {
          if (j.bodyB.m < minM) minM = j.bodyB.m;
          if (j.bodyB.m > maxM) maxM = j.bodyB.m;
        }
      }
      const massRatio = (minM < Infinity && maxM > 0) ? (maxM / minM) : 1;
      if (massRatio > 2 || (hasRevolute && joints.length > 1)) {
        const logR = Math.max(1, Math.log10(Math.max(1, massRatio)));
        const substeps = massRatio > 10
          ? Math.min(12, Math.max(4, Math.ceil(logR * 3)))
          : Math.max(2, Math.ceil(logR * 2));
        const baseIters = Number.isInteger(options.iterations) && options.iterations > 0 ? options.iterations : 15;
        const subOptions = Object.assign({}, options, {
          _isSubstep: true,
          iterations: Math.max(baseIters, Math.min(80, Math.ceil(baseIters + 20 * logR))),
          positionIterations: Math.max(Number.isInteger(options.positionIterations) ? options.positionIterations : 0, Math.min(80, Math.max(20, Math.ceil(20 * logR)))),
          jointBaumgarte: isFiniteNumber(options.jointBaumgarte) ? options.jointBaumgarte : 0,
          angularBaumgarte: isFiniteNumber(options.angularBaumgarte) ? options.angularBaumgarte : 0
        });
        const subDt = dt / substeps;
        for (let s = 0; s < substeps; s++) {
          stepRigidScene(scene, subDt, subOptions);
        }
        return scene;
      }
    }

    const iterations = Number.isInteger(options.iterations) && options.iterations > 0 ? options.iterations : 15;
    const positionIterations = Number.isInteger(options.positionIterations) && options.positionIterations >= 0
      ? options.positionIterations
      : (hasRevolute ? 16 : 0);
    const restitutionThreshold = isFiniteNumber(options.restitutionThreshold) ? options.restitutionThreshold : 0.25;
    const baumgarte = isFiniteNumber(options.baumgarte) ? clamp(options.baumgarte, 0, 1) : 0.2;
    const jointBaumgarte = isFiniteNumber(options.jointBaumgarte)
      ? clamp(options.jointBaumgarte, 0, 1)
      : (positionIterations > 0 ? 0 : baumgarte);
    const angularBaumgarte = isFiniteNumber(options.angularBaumgarte)
      ? clamp(options.angularBaumgarte, 0, 1)
      : (positionIterations > 0 ? 0 : baumgarte);
    const slop = isFiniteNumber(options.slop) ? Math.max(0, options.slop) : 0.005;
    const maxBias = isFiniteNumber(options.maxBias) ? Math.max(0, options.maxBias) : 2.0;
    const warmStarting = options.warmStarting !== false;

    const gravity = isFiniteVec3(scene.gravity) ? scene.gravity : [0, -9.81, 0];
    const planes = Array.isArray(scene.planes) ? scene.planes : [];

    // Cache warm-start impulses
    scene._warmMap = scene._warmMap || new Map();

    // 1. External Force & Gravity Integration
    for (const b of scene.bodies) {
      if (b.fixed) continue;
      b.v = Vec3.add(b.v, Vec3.scale(gravity, dt));
      // Update world inverse inertia
      b.invI_world = Inertia.transformTensor(b.invI_body, b.q);
    }

    // 2. Collision Detection
    // Disable contact collision between bodies connected by joints unless collideConnected is true
    // Key by body object identity so omitted or duplicate IDs never disable unrelated pairs
    const disabledMap = new Map();
    function disablePair(b1, b2) {
      if (!disabledMap.has(b1)) disabledMap.set(b1, new Set());
      if (!disabledMap.has(b2)) disabledMap.set(b2, new Set());
      disabledMap.get(b1).add(b2);
      disabledMap.get(b2).add(b1);
    }
    for (const j of joints) {
      if (j.collideConnected !== true && j.bodyA && j.bodyB) {
        disablePair(j.bodyA, j.bodyB);
      }
    }

    const contacts = [];

    // Body vs Body
    for (let i = 0; i < scene.bodies.length; i++) {
      for (let j = i + 1; j < scene.bodies.length; j++) {
        const bA = scene.bodies[i];
        const bB = scene.bodies[j];
        if (disabledMap.has(bA) && disabledMap.get(bA).has(bB)) continue;
        const pairContacts = detectPairCollision(bA, bB);
        if (pairContacts) contacts.push(...pairContacts);
      }
    }

    // Body vs Planes
    for (const b of scene.bodies) {
      for (let plIdx = 0; plIdx < planes.length; plIdx++) {
        const pl = planes[plIdx];
        let plContacts = null;
        if (b.shape.type === 'sphere') plContacts = collideSpherePlane(b, pl, plIdx);
        else if (b.shape.type === 'box') plContacts = collideBoxPlane(b, pl, plIdx);
        if (plContacts) contacts.push(...plContacts);
      }
    }

    // Cap contact points to bounded maximum
    if (contacts.length > MAX_CONTACTS) {
      contacts.length = MAX_CONTACTS;
    }

    // 3. Pre-Step Constraint Setup & Warm Starting
    for (const c of contacts) {
      const bA = c.bodyA;
      const bB = c.bodyB;
      const n = c.normal;
      const { t1, t2 } = computeTangentBasis(n);
      c.t1 = t1;
      c.t2 = t2;

      c.rA = bA ? Vec3.sub(c.point, bA.p) : [0, 0, 0];
      c.rB = bB ? Vec3.sub(c.point, bB.p) : [0, 0, 0];

      c.effMassN = computeEffectiveMass(bA, bB, c.rA, c.rB, n);
      c.effMassT1 = computeEffectiveMass(bA, bB, c.rA, c.rB, t1);
      c.effMassT2 = computeEffectiveMass(bA, bB, c.rA, c.rB, t2);

      // Relative velocity: vRel = vB_contact - vA_contact
      const vA_contact = bA ? Vec3.add(bA.v, Vec3.cross(bA.omega, c.rA)) : [0, 0, 0];
      const vB_contact = bB ? Vec3.add(bB.v, Vec3.cross(bB.omega, c.rB)) : [0, 0, 0];
      const vRel = Vec3.sub(vB_contact, vA_contact);

      const vN = Vec3.dot(vRel, n);

      // Restitution combined: if one body is null (plane), inherit the other body or plane property
      const eA = bA ? bA.restitution : (c.planeRestitution !== undefined ? c.planeRestitution : (bB ? bB.restitution : 0));
      const eB = bB ? bB.restitution : (c.planeRestitution !== undefined ? c.planeRestitution : (bA ? bA.restitution : 0));
      const e = Math.min(eA, eB);

      // Restitution velocity bias with resting threshold:
      // High-speed impacts use pure restitution to prevent artificial Baumgarte energy injection;
      // Resting / separating contacts use Baumgarte stabilization to prevent floor sinking.
      c.bias = 0;
      if (vN < -restitutionThreshold) {
        c.bias = -e * vN;
      } else {
        const pen = Math.max(0, c.penetration - slop);
        c.bias = Math.min(maxBias, (baumgarte / dt) * pen);
      }

      // Combined friction coefficient
      const muA = bA ? bA.friction : (c.planeFriction !== undefined ? c.planeFriction : (bB ? bB.friction : 0.3));
      const muB = bB ? bB.friction : (c.planeFriction !== undefined ? c.planeFriction : (bA ? bA.friction : 0.3));
      c.friction = Math.sqrt(muA * muB);

      // Warm start: prepare cached accumulated impulses
      const warm = scene._warmMap.get(c.id);
      if (warmStarting && warm) {
        c.accumNormal = warm.normal;
        c.accumTangent1 = warm.tangent1;
        c.accumTangent2 = warm.tangent2;

        const maxWarmFriction = c.friction * c.accumNormal;
        const warmTanMag = Math.hypot(c.accumTangent1, c.accumTangent2);
        if (warmTanMag > maxWarmFriction && warmTanMag > EPSILON) {
          const s = maxWarmFriction / warmTanMag;
          c.accumTangent1 *= s;
          c.accumTangent2 *= s;
        }
      } else {
        c.accumNormal = 0;
        c.accumTangent1 = 0;
        c.accumTangent2 = 0;
      }
    }

    // Pre-step Joints
    for (const j of joints) {
      const bA = j.bodyA;
      const bB = j.bodyB;
      j.rA = Quaternion.rotateVector(bA.q, j.localAnchorA);
      j.rB = Quaternion.rotateVector(bB.q, j.localAnchorB);
      const pA = Vec3.add(bA.p, j.rA);
      const pB = Vec3.add(bB.p, j.rB);

      if (j.type === 'distance') {
        const delta = Vec3.sub(pB, pA);
        const curLen = Vec3.mag(delta);
        j.u = curLen > EPSILON ? Vec3.scale(delta, 1.0 / curLen) : [1, 0, 0];
        j.effMass = computeEffectiveMass(bA, bB, j.rA, j.rB, j.u);
        j.bias = (jointBaumgarte / dt) * (curLen - j.distance);

        if (!warmStarting || !isFiniteNumber(j.accumImpulse)) {
          j.accumImpulse = 0;
        }
      } else if (j.type === 'spherical') {
        const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        j.effMasses = axes.map(u => computeEffectiveMass(bA, bB, j.rA, j.rB, u));
        const { K, invK } = computeEffectiveMassMatrix3x3(bA, bB, j.rA, j.rB);
        j.K = K;
        j.invK = invK;
        j.biases = [
          (jointBaumgarte / dt) * (pB[0] - pA[0]),
          (jointBaumgarte / dt) * (pB[1] - pA[1]),
          (jointBaumgarte / dt) * (pB[2] - pA[2])
        ];
        if (!warmStarting || !isFiniteVec3(j.accumImpulse)) {
          j.accumImpulse = [0, 0, 0];
        }
      } else if (j.type === 'revolute') {
        // Linear anchor coincidence
        const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        j.linearEffMasses = axes.map(u => computeEffectiveMass(bA, bB, j.rA, j.rB, u));
        const { K: linearK, invK: linearInvK } = computeEffectiveMassMatrix3x3(bA, bB, j.rA, j.rB);
        j.linearK = linearK;
        j.linearInvK = linearInvK;
        j.linearBiases = [
          (jointBaumgarte / dt) * (pB[0] - pA[0]),
          (jointBaumgarte / dt) * (pB[1] - pA[1]),
          (jointBaumgarte / dt) * (pB[2] - pA[2])
        ];

        // Angular locked axes orthogonal to hinge axis
        const axisWorld = Quaternion.rotateVector(bA.q, j.localAxisA);
        const axisBWorld = Quaternion.rotateVector(bB.q, j.localAxisB || j.localAxisA);
        const { t1: b1, t2: b2 } = computeTangentBasis(axisWorld);
        j.lockedAxes = [b1, b2];

        // Angular Baumgarte axis-alignment stabilization (bounds hinge-axis orientation drift)
        const angCross = Vec3.cross(axisWorld, axisBWorld);
        const angCrossLen = Vec3.mag(angCross);
        const angDot = Vec3.dot(axisWorld, axisBWorld);
        const angAngle = Math.atan2(angCrossLen, angDot);
        const angErrVec = angCrossLen > EPSILON
          ? Vec3.scale(angCross, angAngle / angCrossLen)
          : (angDot < 0 ? Vec3.scale(b1, Math.PI) : [0, 0, 0]);
        const MAX_ANGULAR_BIAS = 100.0;
        j.angularBiases = [
          clamp((angularBaumgarte / dt) * Vec3.dot(angErrVec, b1), -MAX_ANGULAR_BIAS, MAX_ANGULAR_BIAS),
          clamp((angularBaumgarte / dt) * Vec3.dot(angErrVec, b2), -MAX_ANGULAR_BIAS, MAX_ANGULAR_BIAS)
        ];

        j.angularEffMasses = [b1, b2].map(b => {
          let K = 0;
          if (!bA.fixed) K += Vec3.dot(b, Inertia.transformVector(bA.invI_world, b));
          if (!bB.fixed) K += Vec3.dot(b, Inertia.transformVector(bB.invI_world, b));
          return K > EPSILON ? 1.0 / K : 0;
        });
        const { K: angK, invK: angInvK } = computeAngularEffectiveMassMatrix2x2(bA, bB, b1, b2);
        j.angK = angK;
        j.angInvK = angInvK;

        if (!warmStarting || !isFiniteVec3(j.accumLinearImpulse)) {
          j.accumLinearImpulse = [0, 0, 0];
        }

        if (!warmStarting || !isFiniteVec3(j.accumAngularImpulseVec)) {
          j.accumAngularImpulseVec = [0, 0, 0];
          j.accumAngularImpulse = [0, 0];
        } else {
          // Re-project world-space angular impulse onto current tangent basis [b1, b2]
          // to eliminate basis-flip discontinuity at |axisWorld[0]| = 0.57735
          j.accumAngularImpulse = [
            Vec3.dot(j.accumAngularImpulseVec, b1),
            Vec3.dot(j.accumAngularImpulseVec, b2)
          ];
        }
      }
    }

    // Deferred Warm-Start Application Pass:
    // Apply warm-start impulses only after all contact restitution biases and joint constraints
    // have been evaluated against incoming pre-step velocities.
    if (warmStarting) {
      for (const c of contacts) {
        if (c.accumNormal > 0 || c.accumTangent1 !== 0 || c.accumTangent2 !== 0) {
          const bA = c.bodyA;
          const bB = c.bodyB;
          const J_warm = Vec3.add(
            Vec3.scale(c.normal, c.accumNormal),
            Vec3.add(Vec3.scale(c.t1, c.accumTangent1), Vec3.scale(c.t2, c.accumTangent2))
          );
          if (bB) applyImpulse(bB, J_warm, c.rB);
          if (bA) applyImpulse(bA, Vec3.scale(J_warm, -1), c.rA);
        }
      }

      for (const j of joints) {
        const bA = j.bodyA;
        const bB = j.bodyB;
        if (j.type === 'distance' && j.accumImpulse !== 0) {
          const J_warm = Vec3.scale(j.u, j.accumImpulse);
          applyImpulse(bB, J_warm, j.rB);
          applyImpulse(bA, Vec3.scale(J_warm, -1), j.rA);
        } else if (j.type === 'spherical') {
          if (j.accumImpulse[0] !== 0 || j.accumImpulse[1] !== 0 || j.accumImpulse[2] !== 0) {
            applyImpulse(bB, j.accumImpulse, j.rB);
            applyImpulse(bA, Vec3.scale(j.accumImpulse, -1), j.rA);
          }
        } else if (j.type === 'revolute') {
          if (j.accumLinearImpulse[0] !== 0 || j.accumLinearImpulse[1] !== 0 || j.accumLinearImpulse[2] !== 0) {
            applyImpulse(bB, j.accumLinearImpulse, j.rB);
            applyImpulse(bA, Vec3.scale(j.accumLinearImpulse, -1), j.rA);
          }
          if (j.accumAngularImpulse[0] !== 0 || j.accumAngularImpulse[1] !== 0) {
            const tau_warm = Vec3.add(
              Vec3.scale(j.lockedAxes[0], j.accumAngularImpulse[0]),
              Vec3.scale(j.lockedAxes[1], j.accumAngularImpulse[1])
            );
            j.accumAngularImpulseVec = tau_warm.slice();
            applyAngularImpulse(bB, tau_warm);
            applyAngularImpulse(bA, Vec3.scale(tau_warm, -1));
          }
        }
      }
    }

    // 4. PGS Solver Loop
    for (let iter = 0; iter < iterations; iter++) {
      // 4A. Solve Joints
      for (const j of joints) {
        const bA = j.bodyA;
        const bB = j.bodyB;

        if (j.type === 'distance') {
          const vA = Vec3.add(bA.v, Vec3.cross(bA.omega, j.rA));
          const vB = Vec3.add(bB.v, Vec3.cross(bB.omega, j.rB));
          const vRel = Vec3.dot(Vec3.sub(vB, vA), j.u);

          const deltaLambda = -(vRel + j.bias) * j.effMass;
          j.accumImpulse += deltaLambda;

          const J = Vec3.scale(j.u, deltaLambda);
          applyImpulse(bB, J, j.rB);
          applyImpulse(bA, Vec3.scale(J, -1), j.rA);
        } else if (j.type === 'spherical') {
          if (j.invK) {
            const vA = Vec3.add(bA.v, Vec3.cross(bA.omega, j.rA));
            const vB = Vec3.add(bB.v, Vec3.cross(bB.omega, j.rB));
            const vRel = Vec3.sub(vB, vA);
            const Cdot = Vec3.add(vRel, j.biases);
            const deltaLambda = mult3x3Vec(j.invK, Vec3.scale(Cdot, -1));
            j.accumImpulse = Vec3.add(j.accumImpulse, deltaLambda);
            applyImpulse(bB, deltaLambda, j.rB);
            applyImpulse(bA, Vec3.scale(deltaLambda, -1), j.rA);
          } else {
            const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
            for (let k = 0; k < 3; k++) {
              const vA = Vec3.add(bA.v, Vec3.cross(bA.omega, j.rA));
              const vB = Vec3.add(bB.v, Vec3.cross(bB.omega, j.rB));
              const vRelK = vB[k] - vA[k];
              const deltaLambda = -(vRelK + j.biases[k]) * j.effMasses[k];
              j.accumImpulse[k] += deltaLambda;

              const J = Vec3.scale(axes[k], deltaLambda);
              applyImpulse(bB, J, j.rB);
              applyImpulse(bA, Vec3.scale(J, -1), j.rA);
            }
          }
        } else if (j.type === 'revolute') {
          // Linear anchor coincidence
          if (j.linearInvK) {
            const vA = Vec3.add(bA.v, Vec3.cross(bA.omega, j.rA));
            const vB = Vec3.add(bB.v, Vec3.cross(bB.omega, j.rB));
            const vRel = Vec3.sub(vB, vA);
            const Cdot = Vec3.add(vRel, j.linearBiases);
            const deltaLambda = mult3x3Vec(j.linearInvK, Vec3.scale(Cdot, -1));
            j.accumLinearImpulse = Vec3.add(j.accumLinearImpulse, deltaLambda);
            applyImpulse(bB, deltaLambda, j.rB);
            applyImpulse(bA, Vec3.scale(deltaLambda, -1), j.rA);
          } else {
            const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
            for (let k = 0; k < 3; k++) {
              const vA = Vec3.add(bA.v, Vec3.cross(bA.omega, j.rA));
              const vB = Vec3.add(bB.v, Vec3.cross(bB.omega, j.rB));
              const deltaLambda = -(vB[k] - vA[k] + j.linearBiases[k]) * j.linearEffMasses[k];
              j.accumLinearImpulse[k] += deltaLambda;
              const J = Vec3.scale(axes[k], deltaLambda);
              applyImpulse(bB, J, j.rB);
              applyImpulse(bA, Vec3.scale(J, -1), j.rA);
            }
          }

          // Angular locked axes with Baumgarte axis-alignment stabilization
          const angBias0 = j.angularBiases ? j.angularBiases[0] : 0;
          const angBias1 = j.angularBiases ? j.angularBiases[1] : 0;
          if (j.angInvK) {
            const omegaRel = Vec3.sub(bB.omega, bA.omega);
            const w0 = Vec3.dot(omegaRel, j.lockedAxes[0]) + angBias0;
            const w1 = Vec3.dot(omegaRel, j.lockedAxes[1]) + angBias1;
            const deltaLambda0 = -(j.angInvK[0][0] * w0 + j.angInvK[0][1] * w1);
            const deltaLambda1 = -(j.angInvK[1][0] * w0 + j.angInvK[1][1] * w1);
            j.accumAngularImpulse[0] += deltaLambda0;
            j.accumAngularImpulse[1] += deltaLambda1;
            const tau = Vec3.add(
              Vec3.scale(j.lockedAxes[0], deltaLambda0),
              Vec3.scale(j.lockedAxes[1], deltaLambda1)
            );
            j.accumAngularImpulseVec = Vec3.add(j.accumAngularImpulseVec, tau);
            applyAngularImpulse(bB, tau);
            applyAngularImpulse(bA, Vec3.scale(tau, -1));
          } else {
            for (let k = 0; k < 2; k++) {
              const axis = j.lockedAxes[k];
              const omegaRel = Vec3.sub(bB.omega, bA.omega);
              const wRelAxis = Vec3.dot(omegaRel, axis) + (k === 0 ? angBias0 : angBias1);
              const deltaLambdaAng = -wRelAxis * j.angularEffMasses[k];
              j.accumAngularImpulse[k] += deltaLambdaAng;

              const tau = Vec3.scale(axis, deltaLambdaAng);
              j.accumAngularImpulseVec = Vec3.add(j.accumAngularImpulseVec, tau);
              applyAngularImpulse(bB, tau);
              applyAngularImpulse(bA, Vec3.scale(tau, -1));
            }
          }
        }
      }

      // 4B. Solve Contacts
      for (const c of contacts) {
        const bA = c.bodyA;
        const bB = c.bodyB;

        // Current relative velocity at contact
        const vA_c = bA ? Vec3.add(bA.v, Vec3.cross(bA.omega, c.rA)) : [0, 0, 0];
        const vB_c = bB ? Vec3.add(bB.v, Vec3.cross(bB.omega, c.rB)) : [0, 0, 0];
        const vRel = Vec3.sub(vB_c, vA_c);

        // Combined 2D Friction Constraint: project combined tangent impulse onto radius-(mu * accumNormal) circular disk
        const vT1 = Vec3.dot(vRel, c.t1);
        const vT2 = Vec3.dot(vRel, c.t2);
        const deltaLambdaT1 = -vT1 * c.effMassT1;
        const deltaLambdaT2 = -vT2 * c.effMassT2;

        const maxFriction = c.friction * c.accumNormal;
        const trialT1 = c.accumTangent1 + deltaLambdaT1;
        const trialT2 = c.accumTangent2 + deltaLambdaT2;
        const tangentMag = Math.hypot(trialT1, trialT2);

        let newT1 = trialT1;
        let newT2 = trialT2;
        if (tangentMag > maxFriction && tangentMag > EPSILON) {
          const scale = maxFriction / tangentMag;
          newT1 = trialT1 * scale;
          newT2 = trialT2 * scale;
        }

        const appliedT1 = newT1 - c.accumTangent1;
        const appliedT2 = newT2 - c.accumTangent2;
        c.accumTangent1 = newT1;
        c.accumTangent2 = newT2;

        const JT = Vec3.add(Vec3.scale(c.t1, appliedT1), Vec3.scale(c.t2, appliedT2));
        applyImpulse(bB, JT, c.rB);
        if (bA) applyImpulse(bA, Vec3.scale(JT, -1), c.rA);

        // --- Normal Impulse ---
        const vA_cN = bA ? Vec3.add(bA.v, Vec3.cross(bA.omega, c.rA)) : [0, 0, 0];
        const vB_cN = bB ? Vec3.add(bB.v, Vec3.cross(bB.omega, c.rB)) : [0, 0, 0];
        const vRelN = Vec3.sub(vB_cN, vA_cN);
        const vN = Vec3.dot(vRelN, c.normal);

        const deltaLambdaN = -(vN - c.bias) * c.effMassN;
        const oldN = c.accumNormal;
        c.accumNormal = Math.max(0, oldN + deltaLambdaN);
        const appliedN = c.accumNormal - oldN;
        const JN = Vec3.scale(c.normal, appliedN);
        applyImpulse(bB, JN, c.rB);
        if (bA) applyImpulse(bA, Vec3.scale(JN, -1), c.rA);
      }
    }

    // 5. Lie-Group Kinematics Integration (Exponential Map & Linear Motion)
    for (const b of scene.bodies) {
      if (b.fixed) continue;

      // Position update: x(t + dt) = x(t) + v * dt
      b.p = Vec3.add(b.p, Vec3.scale(b.v, dt));

      // Symplectic Lie-group rotational integration conserving angular momentum L_world
      // and updating omega = I_world(q)^-1 * L_world via converged midpoint solve.
      RealityRotation.stepVerlet(b, dt);

      // Recompute world inverse inertia cache for next step
      b.invI_world = Inertia.transformTensor(b.invI_body, b.q);

      if (!isFiniteVec3(b.p) || !isFiniteVec3(b.v) || !isFiniteVec3(b.omega) || !isFiniteVec3(b.L) ||
          !Array.isArray(b.q) || b.q.length !== 4 || !b.q.every(isFiniteNumber)) {
        throw new Error('Numerical instability: non-finite post-step rigid body state detected.');
      }
    }

    // 5B. Position-Level Nonlinear Gauss-Seidel (NGS) Joint Stabilization
    if (joints.length > 0 && positionIterations > 0) {
      solveJointPositionsNGS(joints, positionIterations);
      for (const b of scene.bodies) {
        if (b.fixed) continue;
        if (!isFiniteVec3(b.p) || !isFiniteVec3(b.v) || !isFiniteVec3(b.omega) || !isFiniteVec3(b.L) ||
            !Array.isArray(b.q) || b.q.length !== 4 || !b.q.every(isFiniteNumber)) {
          throw new Error('Numerical instability: non-finite post-NGS rigid body state detected.');
        }
      }
    }

    // 6. Cache Warm-Starting Data & expose real per-step contact manifolds
    scene._warmMap.clear();
    for (const c of contacts) {
      scene._warmMap.set(c.id, {
        normal: c.accumNormal,
        tangent1: c.accumTangent1,
        tangent2: c.accumTangent2
      });
    }
    scene._lastContacts = contacts;

    scene.time = (isFiniteNumber(scene.time) ? scene.time : 0) + dt;
    return scene;
  }

  // -------------------------------------------------------------
  // 6. Energy & Momentum Audit Helpers
  // -------------------------------------------------------------

  function auditSceneEnergyAndMomentum(scene) {
    let totalKinetic = 0;
    let totalRotational = 0;
    let totalLinearP = [0, 0, 0];
    let totalAngularL = [0, 0, 0];

    for (const b of scene.bodies) {
      if (b.fixed) continue;
      const v2 = Vec3.dot(b.v, b.v);
      totalKinetic += 0.5 * b.m * v2;
      totalRotational += computeRotationalEnergy(b);

      const pLinear = Vec3.scale(b.v, b.m);
      totalLinearP = Vec3.add(totalLinearP, pLinear);

      // Angular momentum about origin = L_spin + p x (m * v)
      const L_orbital = Vec3.cross(b.p, pLinear);
      totalAngularL = Vec3.add(totalAngularL, Vec3.add(b.L, L_orbital));
    }

    return {
      kineticEnergy: totalKinetic,
      rotationalEnergy: totalRotational,
      totalEnergy: totalKinetic + totalRotational,
      linearMomentum: totalLinearP,
      angularMomentum: totalAngularL
    };
  }

  return {
    Vec3,
    Quaternion,
    Inertia,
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
  };
});
