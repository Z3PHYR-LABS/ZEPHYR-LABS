'use strict';

/**
 * DimensionCurves — Quaternion shortest-path SLERP, spherical cubic splines (Squad),
 * and centripetal cubic Hermite splines with configurable endpoint boundary conditions.
 *
 * Implements:
 * 1. Shoemake (1985): Spherical linear interpolation with antipodal alignment (q . q' < 0 => -q')
 *    and NLERP fallback near colinearity (1 - |cos θ| < 1e-6).
 * 2. Shoemake (1987): Spherical and Quadrangle (Squad) cubic splines on S³ with automated
 *    inner control points (a_i, b_i) ensuring C¹ continuous angular velocity.
 * 3. Catmull-Rom (1974) & Hermite (Fritsch-Carlson 1980): Piecewise cubic spatial trajectories
 *    with clamped (zero derivative), natural (finite difference), and periodic (loop) endpoints.
 *
 * Strictly offline, MIT licensed, zero runtime dependencies.
 */

function createDimensionCurves() {
  const EPSILON = 1e-7;
  const NLERP_THRESHOLD = 1e-6;

  // --- Type and Safety Guards ---
  function isFiniteNumber(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  function isFiniteVec3(v) {
    return Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber);
  }

  function isFiniteQuat(q) {
    return Array.isArray(q) && q.length === 4 && q.every(isFiniteNumber) && Math.hypot(...q) > EPSILON;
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

  // --- Quaternion Mathematics [x, y, z, w] ---

  function quat(x = 0, y = 0, z = 0, w = 1) {
    if (![x, y, z, w].every(isFiniteNumber)) {
      throw new TypeError('Quaternion components must be finite numbers');
    }
    const len = Math.hypot(x, y, z, w);
    if (len < EPSILON) return [0, 0, 0, 1];
    return [x / len, y / len, z / len, w / len];
  }

  function normalize(q) {
    if (!isFiniteQuat(q)) return [0, 0, 0, 1];
    const len = Math.hypot(q[0], q[1], q[2], q[3]);
    if (len < EPSILON) return [0, 0, 0, 1];
    return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
  }

  function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  }

  function conjugate(q) {
    return [-q[0], -q[1], -q[2], q[3]];
  }

  function inverse(q) {
    const n2 = dot(q, q);
    if (n2 < EPSILON) return [0, 0, 0, 1];
    return [-q[0] / n2, -q[1] / n2, -q[2] / n2, q[3] / n2];
  }

  function multiply(a, b) {
    const ax = a[0], ay = a[1], az = a[2], aw = a[3];
    const bx = b[0], by = b[1], bz = b[2], bw = b[3];
    return [
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz
    ];
  }

  function fromAxisAngle(axis, angle) {
    if (!isFiniteVec3(axis) || !isFiniteNumber(angle)) {
      throw new TypeError('Axis must be a 3D vector and angle must be finite');
    }
    const len = Math.hypot(axis[0], axis[1], axis[2]);
    if (len < EPSILON) return [0, 0, 0, 1];
    const half = angle * 0.5;
    const s = Math.sin(half) / len;
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(half)];
  }

  function toAxisAngle(q) {
    const nq = normalize(q);
    const w = Math.max(-1, Math.min(1, nq[3]));
    const angle = 2 * Math.acos(w);
    const s = Math.sqrt(Math.max(0, 1 - w * w));
    if (s < EPSILON) {
      return { axis: [0, 1, 0], angle: 0 };
    }
    return {
      axis: [nq[0] / s, nq[1] / s, nq[2] / s],
      angle
    };
  }

  function fromEuler(rx = 0, ry = 0, rz = 0) {
    if (![rx, ry, rz].every(isFiniteNumber)) {
      throw new TypeError('Euler angles must be finite numbers');
    }
    const c1 = Math.cos(rx * 0.5), s1 = Math.sin(rx * 0.5);
    const c2 = Math.cos(ry * 0.5), s2 = Math.sin(ry * 0.5);
    const c3 = Math.cos(rz * 0.5), s3 = Math.sin(rz * 0.5);

    // Aligns with Dimension procedural renderer shader:
    // mat3 model = rz(uRot.z) * ry(uRot.y) * rx(uRot.x);
    // Corresponding quaternion composition is q = qz * qy * qx:
    return [
      s1 * c2 * c3 - c1 * s2 * s3,
      c1 * s2 * c3 + s1 * c2 * s3,
      c1 * c2 * s3 - s1 * s2 * c3,
      c1 * c2 * c3 + s1 * s2 * s3
    ];
  }

  function toEuler(q) {
    const nq = normalize(q);
    const x = nq[0], y = nq[1], z = nq[2], w = nq[3];

    // Decompose quaternion into Euler angles matching shader model = rz * ry * rx:
    // M20 = -sin(ry) = 2*(xz - yw) => sin(ry) = 2*(yw - xz)
    const sinRy = 2 * (w * y - x * z);
    const clamped = Math.max(-1, Math.min(1, sinRy));
    let rx, ry, rz;

    if (clamped >= 0.999999) {
      // Gimbal lock singularity at positive pitch ry = +pi/2: rz - rx = delta
      ry = Math.PI * 0.5;
      rx = Math.atan2(-2 * (y * z - x * w), 1 - 2 * (x * x + z * z));
      rz = 0;
    } else if (clamped <= -0.999999) {
      // Gimbal lock singularity at negative pitch ry = -pi/2: rz + rx = sigma
      ry = -Math.PI * 0.5;
      rx = Math.atan2(2 * (z * w - x * y), 1 - 2 * (x * x + z * z));
      rz = 0;
    } else {
      ry = Math.asin(clamped);
      rx = Math.atan2(2 * (y * z + x * w), 1 - 2 * (x * x + y * y));
      rz = Math.atan2(2 * (x * y + z * w), 1 - 2 * (y * y + z * z));
    }
    return [rx, ry, rz];
  }

  // --- Shortest-Path SLERP and NLERP ---

  function nlerp(q0, q1, t, shortestPath = true) {
    let q1x = q1[0], q1y = q1[1], q1z = q1[2], q1w = q1[3];
    let cosTheta = dot(q0, q1);
    if (shortestPath && cosTheta < 0) {
      q1x = -q1x; q1y = -q1y; q1z = -q1z; q1w = -q1w;
    }
    const u = 1 - t;
    return normalize([
      u * q0[0] + t * q1x,
      u * q0[1] + t * q1y,
      u * q0[2] + t * q1z,
      u * q0[3] + t * q1w
    ]);
  }

  function slerp(q0, q1, t, shortestPath = true) {
    if (!isFiniteQuat(q0) || !isFiniteQuat(q1)) {
      throw new TypeError('Invalid non-finite quaternion in slerp');
    }
    const n0 = normalize(q0);
    let n1 = normalize(q1);

    if (t <= 0) return n0;
    if (t >= 1) return n1;

    let cosTheta = dot(n0, n1);

    // Shortest-path antipodal alignment: if dot < 0, negate q1 to interpolate acute angle <= 180°
    if (shortestPath && cosTheta < 0) {
      n1 = [-n1[0], -n1[1], -n1[2], -n1[3]];
      cosTheta = -cosTheta;
    }

    // Non-shortest-path 180° antipodal case: cosTheta ~ -1 (n1 ~ -n0)
    // Construct a deterministic unit quaternion orthogonal to n0 on S³ so t=0.5 does not collapse via NLERP cancellation.
    if (!shortestPath && cosTheta < -1 + NLERP_THRESHOLD) {
      const a0 = Math.abs(n0[0]), a1 = Math.abs(n0[1]), a2 = Math.abs(n0[2]), a3 = Math.abs(n0[3]);
      let basis = [1, 0, 0, 0];
      if (a1 <= a0 && a1 <= a2 && a1 <= a3) basis = [0, 1, 0, 0];
      else if (a2 <= a0 && a2 <= a1 && a2 <= a3) basis = [0, 0, 1, 0];
      else if (a3 <= a0 && a3 <= a1 && a3 <= a2) basis = [0, 0, 0, 1];
      const proj = dot(basis, n0);
      const qPerp = normalize([
        basis[0] - proj * n0[0],
        basis[1] - proj * n0[1],
        basis[2] - proj * n0[2],
        basis[3] - proj * n0[3]
      ]);
      const angle = t * Math.PI;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      return normalize([
        c * n0[0] + s * qPerp[0],
        c * n0[1] + s * qPerp[1],
        c * n0[2] + s * qPerp[2],
        c * n0[3] + s * qPerp[3]
      ]);
    }

    // Numerical stability fallback: when cosTheta ~ 1, sinTheta ~ 0, use NLERP
    if (1 - Math.abs(cosTheta) < NLERP_THRESHOLD) {
      return nlerp(n0, n1, t, false);
    }

    const clampedCos = Math.max(-1, Math.min(1, cosTheta));
    const theta = Math.acos(clampedCos);
    const sinTheta = Math.sin(theta);
    if (sinTheta < EPSILON) {
      return nlerp(n0, n1, t, false);
    }

    const w0 = Math.sin((1 - t) * theta) / sinTheta;
    const w1 = Math.sin(t * theta) / sinTheta;

    return normalize([
      w0 * n0[0] + w1 * n1[0],
      w0 * n0[1] + w1 * n1[1],
      w0 * n0[2] + w1 * n1[2],
      w0 * n0[3] + w1 * n1[3]
    ]);
  }

  // --- Lie Algebra Log / Exp and Spherical Cubic Spline (Squad) ---

  function log(q) {
    const nq = normalize(q);
    const w = Math.max(-1, Math.min(1, nq[3]));
    const theta = Math.acos(w);
    const s = Math.sin(theta);
    if (s < EPSILON || theta < EPSILON) {
      return [0, 0, 0];
    }
    const scale = theta / s;
    return [nq[0] * scale, nq[1] * scale, nq[2] * scale];
  }

  function exp(v) {
    const theta = Math.hypot(v[0], v[1], v[2]);
    if (theta < EPSILON) {
      return [0, 0, 0, 1];
    }
    const s = Math.sin(theta) / theta;
    return [v[0] * s, v[1] * s, v[2] * s, Math.cos(theta)];
  }

  function squadInnerPoint(qPrev, qCurr, qNext, options) {
    const qInv = inverse(qCurr);

    let pPrev = multiply(qInv, qPrev);
    if (pPrev[3] < 0) pPrev = [-pPrev[0], -pPrev[1], -pPrev[2], -pPrev[3]];

    let pNext = multiply(qInv, qNext);
    if (pNext[3] < 0) pNext = [-pNext[0], -pNext[1], -pNext[2], -pNext[3]];

    const logPrev = log(pPrev);
    const logNext = log(pNext);

    let v;
    if (options && typeof options === 'object') {
      const dtPrev = isFiniteNumber(options.dtPrev) && options.dtPrev > EPSILON ? options.dtPrev : 1;
      const dtNext = isFiniteNumber(options.dtNext) && options.dtNext > EPSILON ? options.dtNext : 1;
      const segSpan = isFiniteNumber(options.segSpan) && options.segSpan > EPSILON
        ? options.segSpan
        : (options.incoming ? dtPrev : dtNext);
      const scale = segSpan / (dtPrev + dtNext);
      if (options.incoming) {
        // Incoming control point b1 for segment ending at qCurr (duration segSpan):
        // preserves physical half-angular-velocity v_curr = (logNext - logPrev) / (dtPrev + dtNext)
        v = [
          -0.5 * ((logNext[0] - logPrev[0]) * scale + logPrev[0]),
          -0.5 * ((logNext[1] - logPrev[1]) * scale + logPrev[1]),
          -0.5 * ((logNext[2] - logPrev[2]) * scale + logPrev[2])
        ];
      } else {
        // Outgoing control point a0 for segment starting at qCurr (duration segSpan)
        v = [
          0.5 * ((logNext[0] - logPrev[0]) * scale - logNext[0]),
          0.5 * ((logNext[1] - logPrev[1]) * scale - logNext[1]),
          0.5 * ((logNext[2] - logPrev[2]) * scale - logNext[2])
        ];
      }
    } else {
      v = [
        -(logPrev[0] + logNext[0]) * 0.25,
        -(logPrev[1] + logNext[1]) * 0.25,
        -(logPrev[2] + logNext[2]) * 0.25
      ];
    }

    return normalize(multiply(qCurr, exp(v)));
  }

  function squad(q0, a0, b1, q1, t) {
    let alignedQ1 = q1;
    if (dot(q0, alignedQ1) < 0) {
      alignedQ1 = [-alignedQ1[0], -alignedQ1[1], -alignedQ1[2], -alignedQ1[3]];
    }
    let alignedA0 = a0;
    if (dot(q0, alignedA0) < 0) {
      alignedA0 = [-alignedA0[0], -alignedA0[1], -alignedA0[2], -alignedA0[3]];
    }
    let alignedB1 = b1;
    if (dot(alignedQ1, alignedB1) < 0) {
      alignedB1 = [-alignedB1[0], -alignedB1[1], -alignedB1[2], -alignedB1[3]];
    }

    const slerpP = slerp(q0, alignedQ1, t, false);
    const slerpQ = slerp(alignedA0, alignedB1, t, false);
    return slerp(slerpP, slerpQ, 2 * t * (1 - t), false);
  }

  // --- Euclidean Cubic Splines (Hermite, Catmull-Rom) & Derivatives ---

  function cubicHermiteBasis(t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return {
      h00: 2 * t3 - 3 * t2 + 1,
      h10: t3 - 2 * t2 + t,
      h01: -2 * t3 + 3 * t2,
      h11: t3 - t2
    };
  }

  function cubicHermiteDerivativeBasis(t) {
    const t2 = t * t;
    return {
      dh00: 6 * t2 - 6 * t,
      dh10: 3 * t2 - 4 * t + 1,
      dh01: -6 * t2 + 6 * t,
      dh11: 3 * t2 - 2 * t
    };
  }

  function hermite(p0, m0, p1, m1, t) {
    const clampedT = Math.max(0, Math.min(1, t));
    const b = cubicHermiteBasis(clampedT);

    if (Array.isArray(p0)) {
      return p0.map((v, i) => b.h00 * v + b.h10 * m0[i] + b.h01 * p1[i] + b.h11 * m1[i]);
    }
    return b.h00 * p0 + b.h10 * m0 + b.h01 * p1 + b.h11 * m1;
  }

  function hermiteDerivative(p0, m0, p1, m1, t) {
    const clampedT = Math.max(0, Math.min(1, t));
    const db = cubicHermiteDerivativeBasis(clampedT);

    if (Array.isArray(p0)) {
      return p0.map((v, i) => db.dh00 * v + db.dh10 * m0[i] + db.dh01 * p1[i] + db.dh11 * m1[i]);
    }
    return db.dh00 * p0 + db.dh10 * m0 + db.dh01 * p1 + db.dh11 * m1;
  }

  function catmullRom(p0, p1, p2, p3, t, alpha = 0.5) {
    const clampedT = Math.max(0, Math.min(1, t));

    if (alpha === 0) {
      // Standard uniform Catmull-Rom
      const m1 = Array.isArray(p1) ? p2.map((v, i) => (v - p0[i]) * 0.5) : (p2 - p0) * 0.5;
      const m2 = Array.isArray(p2) ? p3.map((v, i) => (v - p1[i]) * 0.5) : (p3 - p1) * 0.5;
      return hermite(p1, m1, p2, m2, clampedT);
    }

    // Centripetal parameterization (alpha = 0.5) preventing self-intersections and cusps
    const dist = (a, b) => Array.isArray(a) ? Math.hypot(...a.map((v, i) => v - b[i])) : Math.abs(a - b);
    const d01 = Math.pow(Math.max(EPSILON, dist(p0, p1)), alpha);
    const d12 = Math.pow(Math.max(EPSILON, dist(p1, p2)), alpha);
    const d23 = Math.pow(Math.max(EPSILON, dist(p2, p3)), alpha);

    const t0 = 0;
    const t1 = t0 + d01;
    const t2 = t1 + d12;
    const t3 = t2 + d23;

    const u = t1 + clampedT * (t2 - t1);

    const lerpPoint = (pa, pb, ta, tb, time) => {
      const f = (time - ta) / (tb - ta);
      if (Array.isArray(pa)) return pa.map((v, i) => v + (pb[i] - v) * f);
      return pa + (pb - pa) * f;
    };

    const a1 = lerpPoint(p0, p1, t0, t1, u);
    const a2 = lerpPoint(p1, p2, t1, t2, u);
    const a3 = lerpPoint(p2, p3, t2, t3, u);

    const b1 = lerpPoint(a1, a2, t0, t2, u);
    const b2 = lerpPoint(a2, a3, t1, t3, u);

    return lerpPoint(b1, b2, t1, t2, u);
  }

  // --- CurveTrack Multi-Keyframe Trajectory Engine ---

  /**
   * Evaluates keyframed spatial position and quaternion orientation trajectories.
   * Supports endpoint boundary conditions:
   * - 'clamped': Zero velocity derivative at start and end.
   * - 'natural': One-sided finite difference extrapolation.
   * - 'loop': Seamless periodic cyclic wrapping.
   */
  function evaluateTrajectory(keys, t, options = {}) {
    if (!Array.isArray(keys) || keys.length === 0) {
      throw new Error('Keyframes array cannot be empty');
    }

    const opts = {
      endpoints: options.endpoints || 'clamped',
      quaternionShortestPath: options.quaternionShortestPath !== false,
      rotationMode: options.rotationMode || 'slerp', // 'slerp', 'squad', 'linear'
      positionMode: options.positionMode || 'cubic', // 'cubic', 'linear'
      ...options
    };

    // Sort and validate keys
    const sorted = keys
      .map(k => safeClone(k))
      .sort((a, b) => a.tick - b.tick);

    const count = sorted.length;
    if (count === 1) return sorted[0];

    const minTick = sorted[0].tick;
    const maxTick = sorted[count - 1].tick;
    const span = maxTick - minTick;

    if (!isFiniteNumber(t)) {
      throw new RangeError('evaluateTrajectory requires finite t');
    }

    let targetTick;
    if (span < EPSILON) {
      targetTick = minTick;
    } else if (opts.endpoints === 'loop') {
      const norm = ((t * 1000 - minTick) % span + span) % span;
      targetTick = minTick + norm;
    } else {
      targetTick = Math.max(minTick, Math.min(maxTick, t * 1000));
    }

    // Locate segment [i, i+1]
    let segIdx = 0;
    while (segIdx < count - 2 && sorted[segIdx + 1].tick < targetTick) {
      segIdx++;
    }

    const k0 = sorted[segIdx];
    const k1 = sorted[segIdx + 1];
    const segSpan = k1.tick - k0.tick;
    const segT = segSpan < EPSILON ? 0 : Math.max(0, Math.min(1, (targetTick - k0.tick) / segSpan));

    // 1. Position evaluation (3D Vector [x, y, z])
    let pos;
    const p0 = k0.position || k0.pose?.slice(0, 3) || [0, 0, 0];
    const p1 = k1.position || k1.pose?.slice(0, 3) || [0, 0, 0];

    if (opts.positionMode === 'linear') {
      pos = p0.map((v, i) => v + (p1[i] - v) * segT);
    } else {
      // Time-interval-aware Cubic Hermite tangents preserving C¹ velocity continuity across non-uniform tick intervals
      const getPos = k => k.position || k.pose?.slice(0, 3) || [0, 0, 0];
      const scaleTangent = (pA, pB, dtTotal) => {
        if (dtTotal < EPSILON) return [0, 0, 0];
        const factor = segSpan / dtTotal;
        return pB.map((v, i) => (v - pA[i]) * factor);
      };

      let m0, m1;
      if (opts.endpoints === 'clamped') {
        // Clamped: boundary endpoints have zero velocity derivative
        if (segIdx === 0) {
          m0 = [0, 0, 0];
        } else {
          const kPrev = sorted[segIdx - 1];
          const pPrev = getPos(kPrev);
          m0 = scaleTangent(pPrev, p1, k1.tick - kPrev.tick);
        }

        if (segIdx + 1 === count - 1) {
          m1 = [0, 0, 0];
        } else {
          const kNext = sorted[segIdx + 2];
          const pNext = getPos(kNext);
          m1 = scaleTangent(p0, pNext, kNext.tick - k0.tick);
        }
      } else if (opts.endpoints === 'loop') {
        const kPrev = segIdx === 0 ? sorted[count - 2] : sorted[segIdx - 1];
        const kNext = segIdx + 2 >= count ? sorted[1] : sorted[segIdx + 2];
        const pPrev = getPos(kPrev);
        const pNext = getPos(kNext);
        const dtPrev = segIdx === 0 ? (sorted[count - 1].tick - sorted[count - 2].tick) : (k0.tick - kPrev.tick);
        const dtNext = segIdx + 2 >= count ? (sorted[1].tick - sorted[0].tick) : (kNext.tick - k1.tick);
        m0 = scaleTangent(pPrev, p1, dtPrev + segSpan);
        m1 = scaleTangent(p0, pNext, segSpan + dtNext);
      } else {
        // Natural: one-sided finite difference at boundaries, time-scaled central difference at interior knots
        if (segIdx === 0) {
          m0 = p1.map((v, i) => v - p0[i]);
        } else {
          const kPrev = sorted[segIdx - 1];
          const pPrev = getPos(kPrev);
          m0 = scaleTangent(pPrev, p1, k1.tick - kPrev.tick);
        }

        if (segIdx + 1 === count - 1) {
          m1 = p1.map((v, i) => v - p0[i]);
        } else {
          const kNext = sorted[segIdx + 2];
          const pNext = getPos(kNext);
          m1 = scaleTangent(p0, pNext, kNext.tick - k0.tick);
        }
      }
      pos = hermite(p0, m0, p1, m1, segT);
    }

    // 2. Rotation evaluation (Quaternion [x, y, z, w])
    let q0 = k0.quaternion || (k0.pose?.length === 6 ? fromEuler(k0.pose[3], k0.pose[4], k0.pose[5]) : [0, 0, 0, 1]);
    let q1 = k1.quaternion || (k1.pose?.length === 6 ? fromEuler(k1.pose[3], k1.pose[4], k1.pose[5]) : [0, 0, 0, 1]);

    let rotQuat;
    if (opts.rotationMode === 'squad' && count >= 3) {
      // Geodesic reflection of qFrom across qMirror on S^3 (phantom endpoint control point)
      const reflectQuat = (qFrom, qMirror) => {
        let a = normalize(qFrom);
        const b = normalize(qMirror);
        if (dot(a, b) < 0) a = [-a[0], -a[1], -a[2], -a[3]];
        return normalize(multiply(multiply(b, inverse(a)), b));
      };
      // Squad spherical cubic spline
      const qPrev = segIdx > 0
        ? (sorted[segIdx - 1].quaternion || fromEuler(...(sorted[segIdx - 1].pose?.slice(3) || [0, 0, 0])))
        : (opts.endpoints === 'loop' ? (sorted[count - 2].quaternion || fromEuler(...(sorted[count - 2].pose?.slice(3) || [0, 0, 0]))) : reflectQuat(q1, q0));

      const qNext = segIdx + 2 < count
        ? (sorted[segIdx + 2].quaternion || fromEuler(...(sorted[segIdx + 2].pose?.slice(3) || [0, 0, 0])))
        : (opts.endpoints === 'loop' ? (sorted[1].quaternion || fromEuler(...(sorted[1].pose?.slice(3) || [0, 0, 0]))) : reflectQuat(q0, q1));

      const dtPrev = segIdx > 0
        ? (k0.tick - sorted[segIdx - 1].tick)
        : (opts.endpoints === 'loop' ? (sorted[count - 1].tick - sorted[count - 2].tick) : segSpan);

      const dtNext = segIdx + 2 < count
        ? (sorted[segIdx + 2].tick - k1.tick)
        : (opts.endpoints === 'loop' ? (sorted[1].tick - sorted[0].tick) : segSpan);

      const a0 = squadInnerPoint(qPrev, q0, q1, { dtPrev, dtNext: segSpan, segSpan, incoming: false });
      const b1 = squadInnerPoint(q0, q1, qNext, { dtPrev: segSpan, dtNext, segSpan, incoming: true });
      rotQuat = squad(q0, a0, b1, q1, segT);
    } else {
      // SLERP with shortest-path antipodal alignment
      rotQuat = slerp(q0, q1, segT, opts.quaternionShortestPath);
    }

    const euler = toEuler(rotQuat);

    return {
      tick: targetTick,
      position: pos,
      quaternion: rotQuat,
      euler,
      pose: [...pos, ...euler]
    };
  }

  return {
    EPSILON,
    NLERP_THRESHOLD,
    isFiniteNumber,
    isFiniteVec3,
    isFiniteQuat,
    quat,
    normalize,
    dot,
    conjugate,
    inverse,
    multiply,
    fromAxisAngle,
    toAxisAngle,
    fromEuler,
    toEuler,
    nlerp,
    slerp,
    log,
    exp,
    squadInnerPoint,
    squad,
    cubicHermiteBasis,
    cubicHermiteDerivativeBasis,
    hermite,
    hermiteDerivative,
    catmullRom,
    evaluateTrajectory,
    safeClone
  };
}

const DimensionCurves = createDimensionCurves();
const DimensionCurvesSource = createDimensionCurves.toString();

if (typeof globalThis !== 'undefined') {
  globalThis.DimensionCurves = DimensionCurves;
  globalThis.DimensionCurvesSource = DimensionCurvesSource;
}

if (typeof module === 'object' && module.exports) {
  DimensionCurves.DimensionCurvesSource = DimensionCurvesSource;
  module.exports = DimensionCurves;
}
