/**
 * Zephyr Reality - 3D Rigid-Body Rotational Dynamics & Symplectic Lie-Group Integrators
 *
 * Implements pure-JavaScript, zero-dependency 3D rigid-body rotational mechanics:
 * - Unit quaternion kinematics (Spin(3) Lie group, Rodrigues vector rotations)
 * - Exact Lie-algebra exponential map preserving ||q|| = 1 to machine precision
 * - 3D symmetric positive-definite inertia tensors for geometric solids (box, sphere, cylinder)
 * - Parallel Axis Theorem (Steiner's theorem) for offset centers of mass
 * - Dynamic frame transformation of inertia and inverse inertia tensors
 * - Symplectic Lie-group integrators (Verlet order 2, Yoshida composition order 4)
 * - Classical Lie-group RK4 for velocity-dependent viscous rotational damping
 * - Step-halving and Richardson extrapolation error estimation (order 2 and 4)
 * - Strict conservation of angular momentum vector L_world and rotational kinetic energy T_rot
 * - Finite-state stability guards against singular tensors and excessive Courant angular rates
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RealityRotation = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // -------------------------------------------------------------
  // 1. Numerical Constants & Validation Guards
  // -------------------------------------------------------------

  const EPSILON = 1e-12;
  const MAX_ANGULAR_SPEED = 500.0; // rad/s maximum angular speed
  const MAX_BODIES = 128;

  function isFiniteNumber(x) {
    return typeof x === 'number' && Number.isFinite(x);
  }

  function isFiniteVec3(v) {
    return Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber);
  }

  function isFiniteQuat(q) {
    return Array.isArray(q) && q.length === 4 && q.every(isFiniteNumber);
  }

  function isFiniteMat3(m) {
    return Array.isArray(m) && m.length === 9 && m.every(isFiniteNumber);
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

  // -------------------------------------------------------------
  // 2. Vector3 Helpers
  // -------------------------------------------------------------

  const Vec3 = {
    dot(a, b) {
      return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    },

    cross(a, b) {
      return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0]
      ];
    },

    mag(a) {
      return Math.hypot(a[0], a[1], a[2]);
    },

    normalize(a) {
      const l = Math.hypot(a[0], a[1], a[2]);
      if (l > EPSILON) {
        return [a[0] / l, a[1] / l, a[2] / l];
      }
      return [0, 0, 0];
    },

    add(a, b) {
      return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    },

    sub(a, b) {
      return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    },

    scale(a, s) {
      return [a[0] * s, a[1] * s, a[2] * s];
    }
  };

  // -------------------------------------------------------------
  // 3. Quaternion Module (Spin(3) Lie Group)
  // -------------------------------------------------------------

  const Quaternion = {
    identity() {
      return [0, 0, 0, 1];
    },

    clone(q) {
      return [q[0], q[1], q[2], q[3]];
    },

    norm(q) {
      return Math.hypot(q[0], q[1], q[2], q[3]);
    },

    normalize(q) {
      if (!isFiniteQuat(q)) throw new Error('Invalid non-finite quaternion');
      const len = Math.hypot(q[0], q[1], q[2], q[3]);
      if (len > EPSILON) {
        return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
      }
      return [0, 0, 0, 1];
    },

    conjugate(q) {
      return [-q[0], -q[1], -q[2], q[3]];
    },

    inverse(q) {
      const n2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
      if (n2 < EPSILON) return [0, 0, 0, 1];
      return [-q[0] / n2, -q[1] / n2, -q[2] / n2, q[3] / n2];
    },

    multiply(a, b) {
      const ax = a[0], ay = a[1], az = a[2], aw = a[3];
      const bx = b[0], by = b[1], bz = b[2], bw = b[3];
      return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz
      ];
    },

    /**
     * Efficiently rotates vector v by unit quaternion q using Rodrigues form:
     * v' = v + 2 * q_v x (q_v x v + q_w * v)
     */
    rotateVector(q, v) {
      const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
      const vx = v[0], vy = v[1], vz = v[2];

      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);

      return [
        vx + qw * tx + (qy * tz - qz * ty),
        vy + qw * ty + (qz * tx - qx * tz),
        vz + qw * tz + (qx * ty - qy * tx)
      ];
    },

    /**
     * Inverse rotation (rotates world vector to body frame):
     * v_body = R(q)^T * v_world = conjugate(q) * v_world
     */
    inverseRotateVector(q, v) {
      return this.rotateVector(this.conjugate(q), v);
    },

    fromAxisAngle(axis, angle) {
      if (!isFiniteVec3(axis) || !isFiniteNumber(angle)) {
        throw new Error('Invalid axis-angle parameters');
      }
      const l = Math.hypot(axis[0], axis[1], axis[2]);
      if (l < EPSILON) return [0, 0, 0, 1];
      const half = angle * 0.5;
      const s = Math.sin(half) / l;
      return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(half)];
    },

    toAxisAngle(q) {
      const nq = this.normalize(q);
      const angle = 2 * Math.acos(Math.max(-1, Math.min(1, nq[3])));
      const s = Math.sqrt(Math.max(0, 1 - nq[3] * nq[3]));
      if (s < 1e-8) {
        return { axis: [1, 0, 0], angle: 0 };
      }
      return {
        axis: [nq[0] / s, nq[1] / s, nq[2] / s],
        angle
      };
    },

    fromEuler(roll, pitch, yaw) {
      // Extrinsic XYZ / Intrinsic ZYX
      const c1 = Math.cos(roll * 0.5), s1 = Math.sin(roll * 0.5);
      const c2 = Math.cos(pitch * 0.5), s2 = Math.sin(pitch * 0.5);
      const c3 = Math.cos(yaw * 0.5), s3 = Math.sin(yaw * 0.5);

      return [
        s1 * c2 * c3 - c1 * s2 * s3,
        c1 * s2 * c3 + s1 * c2 * s3,
        c1 * c2 * s3 - s1 * s2 * c3,
        c1 * c2 * c3 + s1 * s2 * s3
      ];
    },

    toRotationMatrix(q) {
      // Column-major 3x3 orthonormal rotation matrix [c0, c1, c2]
      const x = q[0], y = q[1], z = q[2], w = q[3];
      const x2 = x + x, y2 = y + y, z2 = z + z;
      const xx = x * x2, xy = x * y2, xz = x * z2;
      const yy = y * y2, yz = y * z2, zz = z * z2;
      const wx = w * x2, wy = w * y2, wz = w * z2;

      return [
        1 - (yy + zz), xy + wz, xz - wy,  // Column 0
        xy - wz, 1 - (xx + zz), yz + wx,  // Column 1
        xz + wy, yz - wx, 1 - (xx + yy)   // Column 2
      ];
    },

    fromRotationMatrix(m) {
      // m is 9-float column-major array
      const m00 = m[0], m10 = m[1], m20 = m[2];
      const m01 = m[3], m11 = m[4], m21 = m[5];
      const m02 = m[6], m12 = m[7], m22 = m[8];

      const trace = m00 + m11 + m22;
      let q;
      if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1.0);
        q = [
          (m21 - m12) * s,
          (m02 - m20) * s,
          (m10 - m01) * s,
          0.25 / s
        ];
      } else if (m00 > m11 && m00 > m22) {
        const s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
        q = [
          0.25 * s,
          (m01 + m10) / s,
          (m02 + m20) / s,
          (m21 - m12) / s
        ];
      } else if (m11 > m22) {
        const s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
        q = [
          (m01 + m10) / s,
          0.25 * s,
          (m12 + m21) / s,
          (m02 - m20) / s
        ];
      } else {
        const s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
        q = [
          (m02 + m20) / s,
          (m12 + m21) / s,
          0.25 * s,
          (m10 - m01) / s
        ];
      }
      return this.normalize(q);
    },

    /**
     * Exact Lie algebra so(3) -> Lie group Spin(3) exponential map:
     * v = 0.5 * omega * dt
     * exp(v) = [ (sin theta / theta) * v, cos theta ]
     */
    exp(v) {
      if (!isFiniteVec3(v)) throw new Error('Invalid rotational vector for exponential map');
      const theta = Math.hypot(v[0], v[1], v[2]);
      if (theta < 1e-7) {
        // Taylor series expansion for sinc(theta) avoiding 0/0 division:
        // sin(theta)/theta = 1 - theta^2 / 6 + theta^4 / 120
        const sinc = 1.0 - (theta * theta) / 6.0;
        const cosTheta = 1.0 - (theta * theta) * 0.5;
        return [v[0] * sinc, v[1] * sinc, v[2] * sinc, cosTheta];
      }
      const s = Math.sin(theta) / theta;
      return [v[0] * s, v[1] * s, v[2] * s, Math.cos(theta)];
    },

    /**
     * Inverse of exponential map: Spin(3) -> so(3) Lie algebra vector
     */
    log(q) {
      const nq = this.normalize(q);
      const vLen = Math.hypot(nq[0], nq[1], nq[2]);
      if (vLen < 1e-7) {
        return [0, 0, 0];
      }
      const theta = Math.atan2(vLen, nq[3]);
      const factor = theta / vLen;
      return [nq[0] * factor, nq[1] * factor, nq[2] * factor];
    },

    slerp(a, b, t) {
      let bx = b[0], by = b[1], bz = b[2], bw = b[3];
      let cosOmega = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;

      // Always choose shortest spherical path
      if (cosOmega < 0.0) {
        cosOmega = -cosOmega;
        bx = -bx; by = -by; bz = -bz; bw = -bw;
      }

      let k0, k1;
      if (cosOmega > 0.9999) {
        k0 = 1.0 - t;
        k1 = t;
      } else {
        const sinOmega = Math.sqrt(1.0 - cosOmega * cosOmega);
        const omega = Math.atan2(sinOmega, cosOmega);
        const oneOverSinOmega = 1.0 / sinOmega;
        k0 = Math.sin((1.0 - t) * omega) * oneOverSinOmega;
        k1 = Math.sin(t * omega) * oneOverSinOmega;
      }

      return this.normalize([
        k0 * a[0] + k1 * bx,
        k0 * a[1] + k1 * by,
        k0 * a[2] + k1 * bz,
        k0 * a[3] + k1 * bw
      ]);
    }
  };

  // -------------------------------------------------------------
  // 4. 3D Inertia Tensor Module
  // -------------------------------------------------------------

  const Inertia = {
    /**
     * Creates a 3x3 diagonal tensor from principal moments:
     * [Ix, 0, 0,  0, Iy, 0,  0, 0, Iz] (column-major)
     */
    fromPrincipalMoments(Ix, Iy, Iz) {
      if (!isFiniteNumber(Ix) || !isFiniteNumber(Iy) || !isFiniteNumber(Iz) ||
          Ix <= 0 || Iy <= 0 || Iz <= 0) {
        throw new Error('Principal moments of inertia must be strictly positive finite numbers.');
      }
      // Triangle inequality for physical rigid bodies
      if (Ix + Iy < Iz - EPSILON || Ix + Iz < Iy - EPSILON || Iy + Iz < Ix - EPSILON) {
        throw new Error('Principal moments violate rigid-body triangle inequality (I_i + I_j >= I_k).');
      }
      return [
        Ix, 0, 0,
        0, Iy, 0,
        0, 0, Iz
      ];
    },

    fromBox(dx, dy, dz, mass) {
      if (!isFiniteNumber(dx) || !isFiniteNumber(dy) || !isFiniteNumber(dz) || !isFiniteNumber(mass) ||
          dx <= 0 || dy <= 0 || dz <= 0 || mass <= 0) {
        throw new Error('Box dimensions and mass must be positive finite numbers.');
      }
      const c = mass / 12.0;
      const Ix = c * (dy * dy + dz * dz);
      const Iy = c * (dx * dx + dz * dz);
      const Iz = c * (dx * dx + dy * dy);
      return this.fromPrincipalMoments(Ix, Iy, Iz);
    },

    fromSphere(radius, mass) {
      if (!isFiniteNumber(radius) || !isFiniteNumber(mass) || radius <= 0 || mass <= 0) {
        throw new Error('Sphere radius and mass must be positive finite numbers.');
      }
      const I = 0.4 * mass * radius * radius;
      return this.fromPrincipalMoments(I, I, I);
    },

    fromHollowSphere(radius, mass) {
      if (!isFiniteNumber(radius) || !isFiniteNumber(mass) || radius <= 0 || mass <= 0) {
        throw new Error('Hollow sphere radius and mass must be positive finite numbers.');
      }
      const I = (2.0 / 3.0) * mass * radius * radius;
      return this.fromPrincipalMoments(I, I, I);
    },

    fromCylinder(radius, height, mass) {
      if (!isFiniteNumber(radius) || !isFiniteNumber(height) || !isFiniteNumber(mass) ||
          radius <= 0 || height <= 0 || mass <= 0) {
        throw new Error('Cylinder radius, height, and mass must be positive finite numbers.');
      }
      // Axis along Y
      const Iy = 0.5 * mass * radius * radius;
      const Ixz = (1.0 / 12.0) * mass * (3.0 * radius * radius + height * height);
      return this.fromPrincipalMoments(Ixz, Iy, Ixz);
    },

    validateTensor(I) {
      if (!isFiniteMat3(I)) throw new Error('Inertia tensor must be a 9-element finite matrix.');
      const Ixx = I[0], Iyy = I[4], Izz = I[8];
      const Ixy = I[1], Ixz = I[2], Iyz = I[5];

      const diagScale = Math.max(Math.abs(Ixx), Math.abs(Iyy), Math.abs(Izz));
      if (diagScale <= 0 || !isFiniteNumber(diagScale)) {
        throw new Error('Inertia tensor diagonal scale must be strictly positive.');
      }

      // Symmetry check (relative to diagonal scale)
      const d01 = Math.abs(I[1] - I[3]); // c0_r1 vs c1_r0
      const d02 = Math.abs(I[2] - I[6]); // c0_r2 vs c2_r0
      const d12 = Math.abs(I[5] - I[7]); // c1_r2 vs c2_r1
      if (d01 / diagScale > 1e-7 || d02 / diagScale > 1e-7 || d12 / diagScale > 1e-7) {
        throw new Error('Inertia tensor must be symmetric.');
      }

      if (Ixx <= 0 || Iyy <= 0 || Izz <= 0) {
        throw new Error('Diagonal entries of inertia tensor must be strictly positive.');
      }

      // Sylvester's criterion for positive definiteness (scale-relative)
      const det2 = Ixx * Iyy - Ixy * Ixy;
      if (det2 <= 0) {
        throw new Error('Inertia tensor principal subminor 2x2 must be strictly positive.');
      }

      const det3 = Ixx * (Iyy * Izz - Iyz * Iyz) - Ixy * (Ixy * Izz - Ixz * Iyz) + Ixz * (Ixy * Iyz - Ixz * Iyy);
      const detScale = diagScale * diagScale * diagScale;
      if (det3 <= 0 || (det3 / detScale) <= 1e-12) {
        throw new Error(`Inertia tensor determinant ${det3} must be strictly positive and well-conditioned.`);
      }

      // Principal eigenvalues of real symmetric 3x3 tensor (Smith 1961 closed-form)
      // Enforce physical rigid-body triangle inequality: λ1 + λ2 >= λ3
      let eig;
      const p1 = Ixy * Ixy + Ixz * Ixz + Iyz * Iyz;
      if (p1 <= 1e-24 * diagScale * diagScale) {
        eig = [Ixx, Iyy, Izz];
      } else {
        const q = (Ixx + Iyy + Izz) / 3;
        const p2 = (Ixx - q) * (Ixx - q) + (Iyy - q) * (Iyy - q) + (Izz - q) * (Izz - q) + 2 * p1;
        const p = Math.sqrt(p2 / 6);
        const b00 = (Ixx - q) / p, b11 = (Iyy - q) / p, b22 = (Izz - q) / p;
        const b01 = Ixy / p, b02 = Ixz / p, b12 = Iyz / p;
        const detB = b00 * (b11 * b22 - b12 * b12) - b01 * (b01 * b22 - b02 * b12) + b02 * (b01 * b12 - b02 * b11);
        const r = Math.max(-1, Math.min(1, detB / 2));
        const phi = Math.acos(r) / 3;
        const eig1 = q + 2 * p * Math.cos(phi);
        const eig3 = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
        const eig2 = 3 * q - eig1 - eig3;
        eig = [eig1, eig2, eig3];
      }
      eig.sort((u, v) => u - v);
      const tol = 1e-7 * diagScale;
      if (eig[0] <= 0 || eig[0] + eig[1] < eig[2] - tol) {
        throw new Error(`Inertia tensor violates physical rigid-body triangle inequality (eigenvalues: ${eig.map(v => v.toFixed(4)).join(', ')}).`);
      }

      return true;
    },

    invertTensor(I) {
      this.validateTensor(I);
      const a00 = I[0], a10 = I[1], a20 = I[2];
      const a01 = I[3], a11 = I[4], a21 = I[5];
      const a02 = I[6], a12 = I[7], a22 = I[8];

      const c00 = a11 * a22 - a12 * a21;
      const c01 = -(a10 * a22 - a12 * a20);
      const c02 = a10 * a21 - a11 * a20;

      const c10 = -(a01 * a22 - a02 * a21);
      const c11 = a00 * a22 - a02 * a20;
      const c12 = -(a00 * a21 - a01 * a20);

      const c20 = a01 * a12 - a02 * a11;
      const c21 = -(a00 * a12 - a02 * a10);
      const c22 = a00 * a11 - a01 * a10;

      const det = a00 * c00 + a10 * c10 + a20 * c20;
      const diagScale = Math.max(Math.abs(a00), Math.abs(a11), Math.abs(a22));
      const detScale = diagScale * diagScale * diagScale;
      if (det <= 0 || (det / detScale) <= 1e-12) {
        throw new Error('Cannot invert singular inertia tensor.');
      }

      const invDet = 1.0 / det;
      // Invert symmetric matrix (transpose of cofactor matrix divided by det)
      return [
        c00 * invDet, c10 * invDet, c20 * invDet,
        c01 * invDet, c11 * invDet, c21 * invDet,
        c02 * invDet, c12 * invDet, c22 * invDet
      ];
    },

    /**
     * Parallel Axis Theorem (Steiner's theorem):
     * I'_ij = I_ij + m * (||d||^2 * delta_ij - d_i * d_j)
     */
    parallelAxis(I, mass, offset) {
      this.validateTensor(I);
      if (!isFiniteNumber(mass) || mass <= 0 || !isFiniteVec3(offset)) {
        throw new Error('Invalid mass or offset for parallel axis theorem');
      }
      const x = offset[0], y = offset[1], z = offset[2];
      const d2 = x * x + y * y + z * z;

      const deltaI = [
        mass * (d2 - x * x), -mass * (x * y),      -mass * (x * z),
        -mass * (x * y),     mass * (d2 - y * y),  -mass * (y * z),
        -mass * (x * z),     -mass * (y * z),      mass * (d2 - z * z)
      ];

      return [
        I[0] + deltaI[0], I[1] + deltaI[1], I[2] + deltaI[2],
        I[3] + deltaI[3], I[4] + deltaI[4], I[5] + deltaI[5],
        I[6] + deltaI[6], I[7] + deltaI[7], I[8] + deltaI[8]
      ];
    },

    /**
     * Transforms inertia tensor from body frame to world frame:
     * I_world = R * I_body * R^T
     */
    transformTensor(I_body, q) {
      const R = Quaternion.toRotationMatrix(q);
      // R is column-major 3x3: columns are R[0..2], R[3..5], R[6..8]
      // Multiply: T = I_body * R^T (or R * I_body)
      // Since I_world = R * I_body * R^T:
      // Compute A = I_body * R^T
      const r00 = R[0], r10 = R[1], r20 = R[2];
      const r01 = R[3], r11 = R[4], r21 = R[5];
      const r02 = R[6], r12 = R[7], r22 = R[8];

      const i00 = I_body[0], i10 = I_body[1], i20 = I_body[2];
      const i01 = I_body[3], i11 = I_body[4], i21 = I_body[5];
      const i02 = I_body[6], i12 = I_body[7], i22 = I_body[8];

      // Row-by-column product for M = R * I_body:
      const m00 = r00 * i00 + r01 * i10 + r02 * i20;
      const m01 = r00 * i01 + r01 * i11 + r02 * i21;
      const m02 = r00 * i02 + r01 * i12 + r02 * i22;

      const m10 = r10 * i00 + r11 * i10 + r12 * i20;
      const m11 = r10 * i01 + r11 * i11 + r12 * i21;
      const m12 = r10 * i02 + r11 * i12 + r12 * i22;

      const m20 = r20 * i00 + r21 * i10 + r22 * i20;
      const m21 = r20 * i01 + r21 * i11 + r22 * i21;
      const m22 = r20 * i02 + r21 * i12 + r22 * i22;

      // Now compute I_world = M * R^T (where R^T has elements (r_ji)):
      // I_world_ij = sum_k M_ik * (R^T)_kj = sum_k M_ik * R_jk
      const w00 = m00 * r00 + m01 * r01 + m02 * r02;
      const w01 = m00 * r10 + m01 * r11 + m02 * r12;
      const w02 = m00 * r20 + m01 * r21 + m02 * r22;

      const w10 = m10 * r00 + m11 * r01 + m12 * r02;
      const w11 = m10 * r10 + m11 * r11 + m12 * r12;
      const w12 = m10 * r20 + m11 * r21 + m12 * r22;

      const w20 = m20 * r00 + m21 * r01 + m22 * r02;
      const w21 = m20 * r10 + m21 * r11 + m22 * r12;
      const w22 = m20 * r20 + m21 * r21 + m22 * r22;

      return [
        w00, w10, w20,
        w01, w11, w21,
        w02, w12, w22
      ];
    },

    transformVector(M, v) {
      // M is 3x3 column-major, v is 3-vector
      return [
        M[0] * v[0] + M[3] * v[1] + M[6] * v[2],
        M[1] * v[0] + M[4] * v[1] + M[7] * v[2],
        M[2] * v[0] + M[5] * v[1] + M[8] * v[2]
      ];
    }
  };

  // -------------------------------------------------------------
  // 5. Rotational Dynamics & Symplectic Lie-Group Integrators
  // -------------------------------------------------------------

  const YOSHIDA_W1 = 1.0 / (2.0 - Math.cbrt(2.0));
  const YOSHIDA_W0 = 1.0 - 2.0 * YOSHIDA_W1;
  const YOSHIDA_WEIGHTS = [YOSHIDA_W1, YOSHIDA_W0, YOSHIDA_W1];

  function createRigidBody(config = {}) {
    const id = typeof config.id === 'string' ? config.id : 'body-0';
    const m = isFiniteNumber(config.m) && config.m > 0 ? config.m : 1.0;
    const p = isFiniteVec3(config.p) ? [config.p[0], config.p[1], config.p[2]] : [0, 0, 0];
    const v = isFiniteVec3(config.v) ? [config.v[0], config.v[1], config.v[2]] : [0, 0, 0];
    const q = isFiniteQuat(config.q) ? Quaternion.normalize(config.q) : Quaternion.identity();

    let I_body;
    if (config.I_body) {
      Inertia.validateTensor(config.I_body);
      I_body = config.I_body.slice();
    } else if (config.principalMoments) {
      I_body = Inertia.fromPrincipalMoments(...config.principalMoments);
    } else {
      I_body = Inertia.fromBox(1, 1, 1, m);
    }

    const invI_body = Inertia.invertTensor(I_body);

    let omega = [0, 0, 0];
    let L = [0, 0, 0];

    if (isFiniteVec3(config.omega)) {
      omega = [config.omega[0], config.omega[1], config.omega[2]];
      const I_world = Inertia.transformTensor(I_body, q);
      L = Inertia.transformVector(I_world, omega);
    } else if (isFiniteVec3(config.L)) {
      L = [config.L[0], config.L[1], config.L[2]];
      const invI_world = Inertia.transformTensor(invI_body, q);
      omega = Inertia.transformVector(invI_world, L);
    }

    const damping = isFiniteNumber(config.damping) && config.damping >= 0 ? config.damping : 0.0;

    return {
      id,
      m,
      p,
      v,
      q,
      omega,
      L,
      I_body,
      invI_body,
      damping
    };
  }

  /**
   * Computes rotational kinetic energy:
   * T_rot = 0.5 * omega . L = 0.5 * L^T * I_world^-1 * L
   */
  function computeRotationalEnergy(body) {
    return 0.5 * Vec3.dot(body.omega, body.L);
  }

  /**
   * Order 2 Symplectic Lie-Group Velocity Verlet step for rotation.
   *
   * Preserves angular momentum L_world exactly in torque-free motion,
   * preserves ||q|| = 1 via Lie-group exponential map updates,
   * and conserves Hamiltonian energy to O(dt^2).
   */
  function stepVerlet(body, dt, torqueFn = null, t = 0, options = {}) {
    if (!isFiniteNumber(dt) || Math.abs(dt) < 1e-15) throw new Error('Time step dt must be a non-zero finite number.');

    const applyDamping = body.damping > 0 && (!options || options.damping !== false);
    const initialTorque = torqueFn ? torqueFn(body, t) : [0, 0, 0];
    let extTorque = initialTorque;

    // Optional viscous rotational damping: tau_damp = -damping * omega
    if (applyDamping) {
      extTorque = Vec3.sub(extTorque, Vec3.scale(body.omega, body.damping));
    }

    // 1. Half-step momentum: L_{1/2} = L_0 + 0.5 * dt * tau_0
    const L_half = Vec3.add(body.L, Vec3.scale(extTorque, 0.5 * dt));

    // 2. Symmetric midpoint orientation iteration: q_{1/2}
    const invI_world0 = Inertia.transformTensor(body.invI_body, body.q);
    let omega_half = Inertia.transformVector(invI_world0, L_half);

    const speed0 = Vec3.mag(omega_half);
    if (speed0 > MAX_ANGULAR_SPEED) {
      throw new Error(`Rotational instability: angular velocity ${speed0.toFixed(2)} rad/s exceeds limit of ${MAX_ANGULAR_SPEED}.`);
    }

    // Converge time-symmetric Lie-group midpoint iteration to residual tolerance:
    const MIDPOINT_TOLERANCE = 1e-12;
    const MAX_MIDPOINT_ITERATIONS = 30;
    let converged = false;
    for (let it = 0; it < MAX_MIDPOINT_ITERATIONS; it++) {
      const q_mid = Quaternion.normalize(Quaternion.multiply(Quaternion.exp(Vec3.scale(omega_half, 0.25 * dt)), body.q));
      const invI_mid = Inertia.transformTensor(body.invI_body, q_mid);
      const next_omega = Inertia.transformVector(invI_mid, L_half);
      const diff = Vec3.mag(Vec3.sub(next_omega, omega_half));
      const scale = Math.max(Vec3.mag(next_omega), 1.0);
      omega_half = next_omega;
      if (diff / scale < MIDPOINT_TOLERANCE) {
        converged = true;
        break;
      }
    }

    if (!converged) {
      throw new Error(`Rotational midpoint solve failed to converge within ${MAX_MIDPOINT_ITERATIONS} iterations (dt=${dt}). Timestep may exceed stability limit.`);
    }

    // 3. Full orientation update using converged symmetric midpoint angular velocity:
    const deltaQ = Quaternion.exp(Vec3.scale(omega_half, 0.5 * dt));
    const q_new = Quaternion.normalize(Quaternion.multiply(deltaQ, body.q));

    // 4. Evaluate torque at new orientation and endpoint time t + dt
    const invI_world1 = Inertia.transformTensor(body.invI_body, q_new);
    let finalTorque = torqueFn ? torqueFn({ ...body, q: q_new }, t + dt) : [0, 0, 0];
    if (applyDamping) {
      const predOmega = Inertia.transformVector(invI_world1, L_half);
      finalTorque = Vec3.sub(finalTorque, Vec3.scale(predOmega, body.damping));
    }

    // 5. Complete momentum step: L_new = L_{1/2} + 0.5 * dt * tau_new
    const L_new = Vec3.add(L_half, Vec3.scale(finalTorque, 0.5 * dt));

    // 6. Final angular velocity: omega_new = I_world(q_new)^-1 * L_new
    const omega_new = Inertia.transformVector(invI_world1, L_new);
    const speedNew = Vec3.mag(omega_new);
    if (!isFiniteVec3(omega_new) || !isFiniteVec3(L_new) || !isFiniteQuat(q_new) || speedNew > MAX_ANGULAR_SPEED) {
      throw new Error(`Rotational instability: angular velocity ${Number.isFinite(speedNew) ? speedNew.toFixed(2) : String(speedNew)} rad/s exceeds limit of ${MAX_ANGULAR_SPEED}.`);
    }

    body.q = q_new;
    body.L = L_new;
    body.omega = omega_new;
    return body;
  }

  /**
   * Order 4 Symplectic Lie-Group Yoshida Composition.
   * Composes 3 symmetric Verlet steps with weights w1, w0, w1:
   * w1 = 1 / (2 - 2^(1/3)), w0 = 1 - 2*w1
   * Achieves O(dt^4) Hamiltonian rotational energy conservation.
   */
  function stepYoshida4(body, dt, torqueFn = null, t = 0, options = {}) {
    if (!isFiniteNumber(dt) || dt <= 0) throw new Error('Time step dt must be positive finite number.');
    let currT = t;
    for (const w of YOSHIDA_WEIGHTS) {
      const subDt = dt * w;
      stepVerlet(body, subDt, torqueFn, currT, options);
      currT += subDt;
    }
    return body;
  }

  /**
   * Classical 4th-order Runge-Kutta on coupled (q, L) dynamics.
   * Integrates quaternion kinematics dq/dt = 0.5 * [omega, 0] * q and torque dL/dt = tau
   * with genuine O(dt^4) accuracy for non-conservative, time-dependent, and dissipative systems.
   */
  function stepRK4(body, dt, torqueFn = null, t = 0, options = {}) {
    if (!isFiniteNumber(dt) || dt <= 0) throw new Error('Time step dt must be positive finite number.');
    const applyDamping = body.damping > 0 && (!options || options.damping !== false);

    function evalDeriv(q, L, stageTime) {
      const normQ = Quaternion.normalize(q);
      const invI = Inertia.transformTensor(body.invI_body, normQ);
      const w = Inertia.transformVector(invI, L);
      const wMag = Vec3.mag(w);
      if (!isFiniteVec3(w) || wMag > MAX_ANGULAR_SPEED) {
        throw new Error(`Rotational instability: angular velocity ${Number.isFinite(wMag) ? wMag.toFixed(2) : String(wMag)} rad/s exceeds limit of ${MAX_ANGULAR_SPEED}.`);
      }
      let tau = torqueFn ? torqueFn({ ...body, q: normQ, L, omega: w }, stageTime) : [0, 0, 0];
      if (applyDamping) {
        tau = Vec3.sub(tau, Vec3.scale(w, body.damping));
      }
      const dq = [
        0.5 * (w[0] * normQ[3] + w[1] * normQ[2] - w[2] * normQ[1]),
        0.5 * (w[1] * normQ[3] + w[2] * normQ[0] - w[0] * normQ[2]),
        0.5 * (w[2] * normQ[3] + w[0] * normQ[1] - w[1] * normQ[0]),
        -0.5 * (w[0] * normQ[0] + w[1] * normQ[1] + w[2] * normQ[2])
      ];
      return { dq, dL: tau };
    }

    // Stage 1 (t)
    const k1 = evalDeriv(body.q, body.L, t);

    // Stage 2 (t + 0.5*dt)
    const q2 = [
      body.q[0] + 0.5 * dt * k1.dq[0],
      body.q[1] + 0.5 * dt * k1.dq[1],
      body.q[2] + 0.5 * dt * k1.dq[2],
      body.q[3] + 0.5 * dt * k1.dq[3]
    ];
    const L2 = Vec3.add(body.L, Vec3.scale(k1.dL, 0.5 * dt));
    const k2 = evalDeriv(q2, L2, t + 0.5 * dt);

    // Stage 3 (t + 0.5*dt)
    const q3 = [
      body.q[0] + 0.5 * dt * k2.dq[0],
      body.q[1] + 0.5 * dt * k2.dq[1],
      body.q[2] + 0.5 * dt * k2.dq[2],
      body.q[3] + 0.5 * dt * k2.dq[3]
    ];
    const L3 = Vec3.add(body.L, Vec3.scale(k2.dL, 0.5 * dt));
    const k3 = evalDeriv(q3, L3, t + 0.5 * dt);

    // Stage 4 (t + dt)
    const q4 = [
      body.q[0] + dt * k3.dq[0],
      body.q[1] + dt * k3.dq[1],
      body.q[2] + dt * k3.dq[2],
      body.q[3] + dt * k3.dq[3]
    ];
    const L4 = Vec3.add(body.L, Vec3.scale(k3.dL, dt));
    const k4 = evalDeriv(q4, L4, t + dt);

    const newQ = [
      body.q[0] + (dt / 6.0) * (k1.dq[0] + 2 * k2.dq[0] + 2 * k3.dq[0] + k4.dq[0]),
      body.q[1] + (dt / 6.0) * (k1.dq[1] + 2 * k2.dq[1] + 2 * k3.dq[1] + k4.dq[1]),
      body.q[2] + (dt / 6.0) * (k1.dq[2] + 2 * k2.dq[2] + 2 * k3.dq[2] + k4.dq[2]),
      body.q[3] + (dt / 6.0) * (k1.dq[3] + 2 * k2.dq[3] + 2 * k3.dq[3] + k4.dq[3])
    ];
    const newL = [
      body.L[0] + (dt / 6.0) * (k1.dL[0] + 2 * k2.dL[0] + 2 * k3.dL[0] + k4.dL[0]),
      body.L[1] + (dt / 6.0) * (k1.dL[1] + 2 * k2.dL[1] + 2 * k3.dL[1] + k4.dL[1]),
      body.L[2] + (dt / 6.0) * (k1.dL[2] + 2 * k2.dL[2] + 2 * k3.dL[2] + k4.dL[2])
    ];

    const finalQ = Quaternion.normalize(newQ);
    const invI_final = Inertia.transformTensor(body.invI_body, finalQ);
    const finalOmega = Inertia.transformVector(invI_final, newL);
    const finalSpeed = Vec3.mag(finalOmega);
    if (!isFiniteVec3(finalOmega) || !isFiniteVec3(newL) || !isFiniteQuat(finalQ) || finalSpeed > MAX_ANGULAR_SPEED) {
      throw new Error(`Rotational instability: angular velocity ${Number.isFinite(finalSpeed) ? finalSpeed.toFixed(2) : String(finalSpeed)} rad/s exceeds limit of ${MAX_ANGULAR_SPEED}.`);
    }

    body.q = finalQ;
    body.L = newL;
    body.omega = finalOmega;

    return body;
  }

  function resolveMethodAndOrder(body, options = {}) {
    const dampingPresent = (isFiniteNumber(body.damping) && body.damping > 0) && (options.damping !== false);
    const hasExplicitMethod = typeof options.method === 'string' && options.method.length > 0;
    const shouldRouteDamped = dampingPresent && (
      options.routeDampedToRK4 === true ||
      (options.routeDampedToRK4 !== false && !hasExplicitMethod)
    );
    let method = options.method || (shouldRouteDamped ? 'rk4' : 'yoshida4');
    if (shouldRouteDamped && (method === 'verlet' || method === 'yoshida' || method === 'yoshida4')) {
      method = 'rk4';
    }
    let order;
    if (options.order !== undefined) {
      order = options.order;
    } else if (method === 'rk4') {
      order = 4;
    } else if (dampingPresent) {
      // Symplectic splitting with explicit damping drops to 1st order
      order = 1;
    } else if (method === 'yoshida4' || method === 'yoshida') {
      order = 4;
    } else {
      order = 2; // verlet
    }
    return { method, order, dampingPresent };
  }

  /**
   * Step-Halving & Richardson Extrapolation for rotational dynamics.
   * Compares 1 step of dt with 2 steps of dt/2 to estimate truncation error.
   */
  function stepHalving(body, dt, options = {}, torqueFn = null, t = 0) {
    let opts = options;
    if (typeof options === 'string') {
      opts = { method: options };
    } else if (typeof options !== 'object' || options === null) {
      opts = {};
    }
    const fn = opts.torqueFn || torqueFn || null;
    const initialT = isFiniteNumber(opts.t) ? opts.t : (isFiniteNumber(t) ? t : 0);

    const { method, order, dampingPresent } = resolveMethodAndOrder(body, opts);

    const stepFn = (b, h, time) => {
      if (method === 'rk4') return stepRK4(b, h, fn, time, opts);
      if (method === 'verlet') return stepVerlet(b, h, fn, time, opts);
      return stepYoshida4(b, h, fn, time, opts);
    };

    const coarseBody = safeClone(body);
    const fineBody = safeClone(body);

    // Coarse: 1 step of dt
    stepFn(coarseBody, dt, initialT);

    // Fine: 2 steps of dt / 2
    stepFn(fineBody, dt * 0.5, initialT);
    stepFn(fineBody, dt * 0.5, initialT + dt * 0.5);

    // Angular momentum discrepancy
    const deltaL = Vec3.sub(fineBody.L, coarseBody.L);
    const divisor = Math.pow(2, order) - 1.0;
    const errorL = Vec3.mag(deltaL) / divisor;

    // Orientation discrepancy (angular geodesic metric on SO(3))
    const diffQ = Quaternion.multiply(fineBody.q, Quaternion.conjugate(coarseBody.q));
    const vMag = Math.hypot(diffQ[0], diffQ[1], diffQ[2]);
    const angleDiff = 2.0 * Math.atan2(vMag, Math.abs(diffQ[3]));
    const errorQ = angleDiff / divisor;

    return {
      coarse: coarseBody,
      fine: fineBody,
      errorL,
      errorQ,
      order,
      method,
      dampingPresent
    };
  }

  /**
   * Evaluates physical conservation invariants across time for torque-free spin.
   */
  function auditRotationalInvariants(initialBody, currentBody) {
    const L0_mag = Vec3.mag(initialBody.L);
    const L1_mag = Vec3.mag(currentBody.L);
    const L_drift = Math.abs(L1_mag - L0_mag) / (L0_mag + EPSILON);

    // Vector directional drift in world coordinates
    const L_vector_error = Vec3.mag(Vec3.sub(currentBody.L, initialBody.L)) / (L0_mag + EPSILON);

    const E0 = computeRotationalEnergy(initialBody);
    const E1 = computeRotationalEnergy(currentBody);
    const E_drift = Math.abs(E1 - E0) / (E0 + EPSILON);

    const q_norm_err = Math.abs(Quaternion.norm(currentBody.q) - 1.0);

    return {
      L_vector_error,
      L_drift,
      E_drift,
      q_norm_err,
      initialEnergy: E0,
      currentEnergy: E1,
      initialAngularMomentum: initialBody.L.slice(),
      currentAngularMomentum: currentBody.L.slice()
    };
  }

  /**
   * Driver for advancing multi-body rotational state with optional substepping.
   */
  function step(state, dt, options = {}) {
    if (!state || !Array.isArray(state.bodies)) {
      throw new Error('Simulation state must have a bodies array.');
    }
    if (!isFiniteNumber(dt) || dt <= 0) {
      throw new Error('Time step dt must be positive finite number.');
    }
    if (state.bodies.length > MAX_BODIES) {
      throw new Error(`Simulation body count ${state.bodies.length} exceeds maximum limit of ${MAX_BODIES}.`);
    }

    const dampingPresent = options.damping !== false && state.bodies.some(b => isFiniteNumber(b.damping) && b.damping > 0);
    const hasExplicitMethod = typeof options.method === 'string' && options.method.length > 0;
    const shouldRouteDamped = dampingPresent && (
      options.routeDampedToRK4 === true ||
      (options.routeDampedToRK4 !== false && !hasExplicitMethod)
    );
    let method = options.method || (shouldRouteDamped ? 'rk4' : 'yoshida4');
    if (shouldRouteDamped && (method === 'verlet' || method === 'yoshida' || method === 'yoshida4')) {
      method = 'rk4';
    }
    const torqueFn = options.torqueFn || null;
    let t = isFiniteNumber(state.time) ? state.time : 0;

    // Detect maximum dynamic rate considering both angular speed and damping decay rate (damping * lambda_max(invI_body))
    let maxRate = 0;
    for (const b of state.bodies) {
      const w = Vec3.mag(b.omega);
      if (w > maxRate) maxRate = w;
      if (options.damping !== false && isFiniteNumber(b.damping) && b.damping > 0 && Array.isArray(b.invI_body) && b.invI_body.length === 9) {
        const invI = b.invI_body;
        const g0 = Math.abs(invI[0]) + Math.abs(invI[3]) + Math.abs(invI[6]);
        const g1 = Math.abs(invI[1]) + Math.abs(invI[4]) + Math.abs(invI[7]);
        const g2 = Math.abs(invI[2]) + Math.abs(invI[5]) + Math.abs(invI[8]);
        const trace = Math.max(0, invI[0]) + Math.max(0, invI[4]) + Math.max(0, invI[8]);
        const maxInvEigBound = Math.min(trace, Math.max(g0, g1, g2));
        const lambdaDamp = b.damping * maxInvEigBound;
        if (lambdaDamp > maxRate) maxRate = lambdaDamp;
      }
    }

    const courantRate = maxRate * dt;
    const maxSubsteps = Number.isInteger(options.maxSubsteps) && options.maxSubsteps > 0 ? options.maxSubsteps : 256;
    let substeps = 1;
    if (options.substepping !== false && courantRate > 0.5) {
      substeps = Math.max(1, Math.ceil(courantRate / 0.5));
      if (substeps > maxSubsteps) {
        throw new Error(`Rotational instability: damping stiffness or angular velocity requires ${substeps} substeps, exceeding maximum limit of ${maxSubsteps}. Reduce dt.`);
      }
    }

    const subDt = dt / substeps;
    const stepFn = method === 'verlet' ? stepVerlet :
                   method === 'rk4' ? stepRK4 : stepYoshida4;

    for (let s = 0; s < substeps; s++) {
      const curSubT = t + s * subDt;
      for (const b of state.bodies) {
        stepFn(b, subDt, torqueFn, curSubT, options);
      }
    }

    state.time = t + dt;
    return state;
  }

  return {
    Vec3,
    Quaternion,
    Inertia,
    createRigidBody,
    computeRotationalEnergy,
    stepVerlet,
    stepYoshida4,
    stepRK4,
    resolveMethodAndOrder,
    stepHalving,
    auditRotationalInvariants,
    step,
    safeClone
  };
});
