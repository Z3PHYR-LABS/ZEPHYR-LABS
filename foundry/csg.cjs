/**
 * Zephyr Foundry — CSG CommonJS Module
 *
 * Exposes Constructive Solid Geometry math, solids, volume verification,
 * and job cancellation for Node.js workflows.
 *
 * License: MIT
 */

'use strict';

const EPSILON = 1e-5;

function isFiniteNumber(x) {
  return typeof x === 'number' && Number.isFinite(x);
}

function range(...args) {
  const flat = [];
  for (const a of args) {
    if (Array.isArray(a)) flat.push(...a);
    else flat.push(a);
  }
  const sorted = flat.filter(isFiniteNumber).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    const v = sorted[i];
    if (!out.length || v - out[out.length - 1] > EPSILON) {
      out.push(v);
    }
  }
  return out;
}

class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {
      throw new Error(`Invalid Vector3 components: [${x}, ${y}, ${z}]. All must be finite numbers.`);
    }
    this.x = x;
    this.y = y;
    this.z = z;
  }

  clone() {
    return new Vector3(this.x, this.y, this.z);
  }

  negated() {
    return new Vector3(-this.x, -this.y, -this.z);
  }

  plus(v) {
    return new Vector3(this.x + v.x, this.y + v.y, this.z + v.z);
  }

  minus(v) {
    return new Vector3(this.x - v.x, this.y - v.y, this.z - v.z);
  }

  times(s) {
    if (!isFiniteNumber(s)) throw new Error(`Scalar must be a finite number, got ${s}`);
    return new Vector3(this.x * s, this.y * s, this.z * s);
  }

  dividedBy(s) {
    if (!isFiniteNumber(s) || Math.abs(s) < 1e-15) {
      throw new Error(`Division by zero or non-finite scalar: ${s}`);
    }
    return new Vector3(this.x / s, this.y / s, this.z / s);
  }

  dot(v) {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }

  cross(v) {
    return new Vector3(
      this.y * v.z - this.z * v.y,
      this.z * v.x - this.x * v.z,
      this.x * v.y - this.y * v.x
    );
  }

  length() {
    return Math.hypot(this.x, this.y, this.z);
  }

  unit() {
    const len = this.length();
    if (len < 1e-15) {
      throw new Error('Cannot normalize zero-length vector');
    }
    return this.dividedBy(len);
  }

  lerp(v, t) {
    return this.plus(v.minus(this).times(t));
  }

  toArray() {
    return [this.x, this.y, this.z];
  }

  static fromArray(arr) {
    if (!Array.isArray(arr) || arr.length < 3) {
      throw new Error('Vector3.fromArray requires an array with at least 3 elements');
    }
    return new Vector3(arr[0], arr[1], arr[2]);
  }
}

class Vertex {
  constructor(pos, normal = null) {
    this.pos = pos instanceof Vector3 ? pos : Vector3.fromArray(pos);
    this.normal = normal instanceof Vector3 ? normal : (normal ? Vector3.fromArray(normal) : null);
  }

  clone() {
    return new Vertex(this.pos.clone(), this.normal ? this.normal.clone() : null);
  }

  flip() {
    if (this.normal) {
      this.normal = this.normal.negated();
    }
  }

  interpolate(other, t) {
    return new Vertex(
      this.pos.lerp(other.pos, t),
      this.normal && other.normal ? this.normal.lerp(other.normal, t).unit() : null
    );
  }
}

class Plane {
  constructor(normal, w) {
    if (!isFiniteNumber(w)) throw new Error(`Plane offset w must be finite, got ${w}`);
    this.normal = normal.unit();
    this.w = w;
  }

  clone() {
    return new Plane(this.normal.clone(), this.w);
  }

  flip() {
    this.normal = this.normal.negated();
    this.w = -this.w;
  }

  static fromPoints(a, b, c) {
    const va = a instanceof Vector3 ? a : a.pos;
    const vb = b instanceof Vector3 ? b : b.pos;
    const vc = c instanceof Vector3 ? c : c.pos;
    const raw = vb.minus(va).cross(vc.minus(va));
    const len = raw.length();
    if (!isFiniteNumber(len) || len <= 1e-12) {
      throw new Error('Degenerate or collinear points cannot define a CSG plane');
    }
    const n = raw.dividedBy(len);
    return new Plane(n, n.dot(va));
  }

  splitPolygon(polygon, coplanarFront, coplanarBack, front, back) {
    const COPLANAR = 0;
    const FRONT = 1;
    const BACK = 2;
    const SPANNING = 3;

    let polygonType = 0;
    const types = [];

    for (let i = 0; i < polygon.vertices.length; i++) {
      const t = this.normal.dot(polygon.vertices[i].pos) - this.w;
      const type = t < -EPSILON ? BACK : (t > EPSILON ? FRONT : COPLANAR);
      polygonType |= type;
      types.push(type);
    }

    switch (polygonType) {
      case COPLANAR: {
        const d = this.normal.dot(polygon.plane.normal);
        if (d > 0) {
          coplanarFront.push(polygon);
        } else {
          coplanarBack.push(polygon);
        }
        break;
      }
      case FRONT:
        front.push(polygon);
        break;
      case BACK:
        back.push(polygon);
        break;
      case SPANNING: {
        const f = [];
        const b = [];
        for (let i = 0; i < polygon.vertices.length; i++) {
          const j = (i + 1) % polygon.vertices.length;
          const ti = types[i];
          const tj = types[j];
          const vi = polygon.vertices[i];
          const vj = polygon.vertices[j];

          if (ti !== BACK) f.push(vi);
          if (ti !== FRONT) b.push(ti !== BACK ? vi.clone() : vi);

          if ((ti | tj) === SPANNING) {
            const denom = this.normal.dot(vj.pos.minus(vi.pos));
            const t = Math.abs(denom) > 1e-15 ? (this.w - this.normal.dot(vi.pos)) / denom : 0.5;
            const clampedT = Math.max(0, Math.min(1, t));
            const v = vi.interpolate(vj, clampedT);
            f.push(v);
            b.push(v.clone());
          }
        }
        const hasValidNormal = verts => {
          if (verts.length < 3) return false;
          const v0 = verts[0].pos;
          const v1 = verts[1].pos;
          const v2 = verts[2].pos;
          return v1.minus(v0).cross(v2.minus(v0)).length() > 1e-12;
        };
        if (hasValidNormal(f)) front.push(new Polygon(f, polygon.shared));
        if (hasValidNormal(b)) back.push(new Polygon(b, polygon.shared));
        break;
      }
    }
  }
}

class Polygon {
  constructor(vertices, shared = null) {
    if (!Array.isArray(vertices) || vertices.length < 3) {
      throw new Error(`Polygon must have at least 3 vertices, got ${vertices ? vertices.length : 0}`);
    }
    this.vertices = vertices;
    this.shared = shared;
    this.plane = Plane.fromPoints(vertices[0], vertices[1], vertices[2]);
  }

  clone() {
    return new Polygon(this.vertices.map(v => v.clone()), this.shared);
  }

  flip() {
    this.vertices.reverse().map(v => v.flip());
    this.plane.flip();
  }

  toTriangles() {
    const tris = [];
    for (let i = 1; i < this.vertices.length - 1; i++) {
      tris.push([
        this.vertices[0].pos.toArray(),
        this.vertices[i].pos.toArray(),
        this.vertices[i + 1].pos.toArray()
      ]);
    }
    return tris;
  }
}

class BSPNode {
  constructor(polygons = null, checkCancelled = null) {
    this.plane = null;
    this.front = null;
    this.back = null;
    this.polygons = [];
    if (polygons) this.build(polygons, checkCancelled);
  }

  clone() {
    const node = new BSPNode();
    node.plane = this.plane && this.plane.clone();
    node.front = this.front && this.front.clone();
    node.back = this.back && this.back.clone();
    node.polygons = this.polygons.map(p => p.clone());
    return node;
  }

  invert() {
    for (let i = 0; i < this.polygons.length; i++) {
      this.polygons[i].flip();
    }
    if (this.plane) this.plane.flip();
    if (this.front) this.front.invert();
    if (this.back) this.back.invert();
    const temp = this.front;
    this.front = this.back;
    this.back = temp;
  }

  clipPolygons(polygons, checkCancelled) {
    if (!this.plane) return polygons.slice();
    let front = [];
    let back = [];
    for (let i = 0; i < polygons.length; i++) {
      if (checkCancelled && (i & 31) === 0) checkCancelled();
      this.plane.splitPolygon(polygons[i], front, back, front, back);
    }
    if (this.front) front = this.front.clipPolygons(front, checkCancelled);
    if (this.back) back = this.back.clipPolygons(back, checkCancelled);
    else back = [];
    return front.concat(back);
  }

  clipTo(bsp, checkCancelled) {
    if (checkCancelled) checkCancelled();
    this.polygons = bsp.clipPolygons(this.polygons, checkCancelled);
    if (this.front) this.front.clipTo(bsp, checkCancelled);
    if (this.back) this.back.clipTo(bsp, checkCancelled);
  }

  allPolygons() {
    let list = this.polygons.slice();
    if (this.front) list = list.concat(this.front.allPolygons());
    if (this.back) list = list.concat(this.back.allPolygons());
    return list;
  }

  build(polygons, checkCancelled) {
    if (!polygons.length) return;
    if (!this.plane) this.plane = polygons[0].plane.clone();
    const front = [];
    const back = [];
    for (let i = 0; i < polygons.length; i++) {
      if (checkCancelled && (i & 31) === 0) checkCancelled();
      this.plane.splitPolygon(polygons[i], this.polygons, this.polygons, front, back);
    }
    if (front.length) {
      if (!this.front) this.front = new BSPNode();
      this.front.build(front, checkCancelled);
    }
    if (back.length) {
      if (!this.back) this.back = new BSPNode();
      this.back.build(back, checkCancelled);
    }
  }
}

class OrthogonalCSG {
  constructor(boxes = []) {
    this.boxes = [];
    for (const b of boxes) {
      this.addBox(b.min, b.max);
    }
  }

  addBox(min, max) {
    const minX = Math.min(min[0], max[0]), maxX = Math.max(min[0], max[0]);
    const minY = Math.min(min[1], max[1]), maxY = Math.max(min[1], max[1]);
    const minZ = Math.min(min[2], max[2]), maxZ = Math.max(min[2], max[2]);

    if (!isFiniteNumber(minX) || !isFiniteNumber(maxX) ||
        !isFiniteNumber(minY) || !isFiniteNumber(maxY) ||
        !isFiniteNumber(minZ) || !isFiniteNumber(maxZ)) {
      throw new Error(`Invalid box coordinates: [${minX}, ${minY}, ${minZ}] to [${maxX}, ${maxY}, ${maxZ}]`);
    }

    if (maxX > minX && maxY > minY && maxZ > minZ) {
      this.boxes.push({ min: [minX, minY, minZ], max: [maxX, maxY, maxZ] });
    }
  }

  static box(options = {}) {
    let size = options.size || [1, 1, 1];
    if (typeof size === 'number') size = [size, size, size];
    const center = options.center || [0, 0, 0];

    const [w, l, h] = size;
    const [cx, cy, cz] = center;

    if (!isFiniteNumber(w) || w <= 0 || !isFiniteNumber(l) || l <= 0 || !isFiniteNumber(h) || h <= 0) {
      throw new Error(`Invalid box size: [${w}, ${l}, ${h}]. All dimensions must be positive finite numbers.`);
    }

    const min = [cx - w / 2, cy - l / 2, cz - h / 2];
    const max = [cx + w / 2, cy + l / 2, cz + h / 2];
    const solid = new OrthogonalCSG();
    solid.addBox(min, max);
    return solid;
  }

  containsPoint(p) {
    const [x, y, z] = p;
    for (const b of this.boxes) {
      if (x >= b.min[0] && x <= b.max[0] &&
          y >= b.min[1] && y <= b.max[1] &&
          z >= b.min[2] && z <= b.max[2]) {
        return true;
      }
    }
    return false;
  }

  toPolygons(checkCancelled) {
    const tris = this.toTriangles(checkCancelled);
    const polys = [];
    for (const [a, b, c] of tris) {
      const va = new Vector3(a[0], a[1], a[2]);
      const vb = new Vector3(b[0], b[1], b[2]);
      const vc = new Vector3(c[0], c[1], c[2]);
      const raw = vb.minus(va).cross(vc.minus(va));
      const len = raw.length();
      if (!isFiniteNumber(len) || len <= 1e-12) continue;
      const n = raw.dividedBy(len);
      polys.push(new Polygon([new Vertex(va, n), new Vertex(vb, n), new Vertex(vc, n)]));
    }
    return polys;
  }

  toCSG(checkCancelled) {
    return CSG.fromPolygons(this.toPolygons(checkCancelled));
  }

  union(other, checkCancelled) {
    if (!other || !Array.isArray(other.boxes)) {
      return this.toCSG(checkCancelled).union(other, checkCancelled);
    }
    return this._combine(other, (inA, inB) => inA || inB, checkCancelled);
  }

  subtract(other, checkCancelled) {
    if (!other || !Array.isArray(other.boxes)) {
      return this.toCSG(checkCancelled).subtract(other, checkCancelled);
    }
    return this._combine(other, (inA, inB) => inA && !inB, checkCancelled);
  }

  intersect(other, checkCancelled) {
    if (!other || !Array.isArray(other.boxes)) {
      return this.toCSG(checkCancelled).intersect(other, checkCancelled);
    }
    return this._combine(other, (inA, inB) => inA && inB, checkCancelled);
  }

  _combine(other, booleanPredicate, checkCancelled) {
    const allBoxes = [...this.boxes, ...other.boxes];
    const xs = range(allBoxes.flatMap(b => [b.min[0], b.max[0]]));
    const ys = range(allBoxes.flatMap(b => [b.min[1], b.max[1]]));
    const zs = range(allBoxes.flatMap(b => [b.min[2], b.max[2]]));

    const resultBoxes = [];
    const nx = xs.length - 1;
    const ny = ys.length - 1;
    const nz = zs.length - 1;
    let iter = 0;

    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        for (let k = 0; k < nz; k++) {
          if (checkCancelled && (iter++ & 15) === 0) checkCancelled();
          const mid = [
            (xs[i] + xs[i + 1]) / 2,
            (ys[j] + ys[j + 1]) / 2,
            (zs[k] + zs[k + 1]) / 2
          ];
          const inA = this.containsPoint(mid);
          const inB = other.containsPoint(mid);
          if (booleanPredicate(inA, inB)) {
            resultBoxes.push({
              min: [xs[i], ys[j], zs[k]],
              max: [xs[i + 1], ys[j + 1], zs[k + 1]]
            });
          }
        }
      }
    }

    const out = new OrthogonalCSG();
    out.boxes = resultBoxes;
    return out;
  }

  toTriangles(checkCancelled) {
    if (this.boxes.length === 0) return [];

    const xs = range(this.boxes.flatMap(b => [b.min[0], b.max[0]]));
    const ys = range(this.boxes.flatMap(b => [b.min[1], b.max[1]]));
    const zs = range(this.boxes.flatMap(b => [b.min[2], b.max[2]]));

    const nx = xs.length - 1;
    const ny = ys.length - 1;
    const nz = zs.length - 1;

    const filled = (i, j, k) => {
      if (i < 0 || i >= nx || j < 0 || j >= ny || k < 0 || k >= nz) return false;
      const mid = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2];
      return this.containsPoint(mid);
    };

    const tris = [];
    const quad = (a, b, c, d) => {
      tris.push([a, b, c], [a, c, d]);
    };

    let iter = 0;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        for (let k = 0; k < nz; k++) {
          if (checkCancelled && (iter++ & 15) === 0) checkCancelled();
          if (!filled(i, j, k)) continue;

          const a = xs[i], b = xs[i + 1];
          const c = ys[j], d = ys[j + 1];
          const e = zs[k], f = zs[k + 1];

          const A = [a, c, e], B = [b, c, e], C = [b, d, e], D = [a, d, e];
          const E = [a, c, f], F = [b, c, f], G = [b, d, f], H = [a, d, f];

          if (!filled(i - 1, j, k)) quad(A, E, H, D);
          if (!filled(i + 1, j, k)) quad(B, C, G, F);
          if (!filled(i, j - 1, k)) quad(A, B, F, E);
          if (!filled(i, j + 1, k)) quad(D, H, G, C);
          if (!filled(i, j, k - 1)) quad(A, D, C, B);
          if (!filled(i, j, k + 1)) quad(E, F, G, H);
        }
      }
    }
    return tris;
  }
}

function stitchBSPPolygons(polygons, tol = 1e-4, checkCancelled = null) {
  if (!polygons || polygons.length === 0) return [];
  const points = [];
  const key = p => `${Math.round(p[0] * 1e4) / 1e4},${Math.round(p[1] * 1e4) / 1e4},${Math.round(p[2] * 1e4) / 1e4}`;
  const pointMap = new Map();

  for (let pIdx = 0; pIdx < polygons.length; pIdx++) {
    if (checkCancelled && (pIdx & 31) === 0) checkCancelled();
    const poly = polygons[pIdx];
    for (const v of poly.vertices) {
      const arr = [v.pos.x, v.pos.y, v.pos.z];
      const k = key(arr);
      if (!pointMap.has(k)) {
        pointMap.set(k, arr);
        points.push(arr);
      }
    }
  }

  function pointOnSegment(p, a, b) {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const lenSq = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    if (lenSq < tol * tol) return -1;
    const t = (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / lenSq;
    if (t <= tol || t >= 1 - tol) return -1;
    const proj = [a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]];
    const distSq = (p[0] - proj[0]) ** 2 + (p[1] - proj[1]) ** 2 + (p[2] - proj[2]) ** 2;
    if (distSq < tol * tol) return t;
    return -1;
  }

  const allTris = [];
  for (let pIdx = 0; pIdx < polygons.length; pIdx++) {
    if (checkCancelled && (pIdx & 15) === 0) checkCancelled();
    const poly = polygons[pIdx];
    const verts = poly.vertices.map(v => [v.pos.x, v.pos.y, v.pos.z]);
    const stitchedVerts = [];
    const n = verts.length;
    for (let i = 0; i < n; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % n];
      stitchedVerts.push(a);

      const splits = [];
      for (const p of points) {
        const t = pointOnSegment(p, a, b);
        if (t > 0) {
          splits.push({ p, t });
        }
      }
      splits.sort((x, y) => x.t - y.t);
      for (const s of splits) {
        stitchedVerts.push(s.p);
      }
    }

    const cleanVerts = [];
    for (let i = 0; i < stitchedVerts.length; i++) {
      const cur = stitchedVerts[i];
      const next = stitchedVerts[(i + 1) % stitchedVerts.length];
      const dist = Math.hypot(cur[0] - next[0], cur[1] - next[1], cur[2] - next[2]);
      if (dist > tol) {
        cleanVerts.push(cur);
      }
    }

    if (cleanVerts.length < 3) continue;

    if (cleanVerts.length === verts.length && cleanVerts.length <= 4) {
      for (let i = 1; i < cleanVerts.length - 1; i++) {
        allTris.push([cleanVerts[0], cleanVerts[i], cleanVerts[i + 1]]);
      }
    } else {
      let cx = 0, cy = 0, cz = 0;
      for (const v of cleanVerts) {
        cx += v[0]; cy += v[1]; cz += v[2];
      }
      const c = [cx / cleanVerts.length, cy / cleanVerts.length, cz / cleanVerts.length];
      const m = cleanVerts.length;
      for (let i = 0; i < m; i++) {
        const p1 = cleanVerts[i];
        const p2 = cleanVerts[(i + 1) % m];
        allTris.push([c, p1, p2]);
      }
    }
  }
  return allTris;
}

class CSG {
  constructor() {
    this.polygons = [];
  }

  clone() {
    const csg = new CSG();
    csg.polygons = this.polygons.map(p => p.clone());
    return csg;
  }

  toPolygons() {
    return this.polygons;
  }

  static fromPolygons(polygons) {
    const csg = new CSG();
    csg.polygons = polygons;
    return csg;
  }

  toTriangles(checkCancelled) {
    return stitchBSPPolygons(this.polygons, 1e-4, checkCancelled);
  }

  _asCSG(solid, checkCancelled) {
    if (solid instanceof CSG || Array.isArray(solid?.polygons)) return solid;
    if (solid instanceof OrthogonalCSG || (Array.isArray(solid?.boxes) && typeof solid.toPolygons === 'function')) {
      return CSG.fromPolygons(solid.toPolygons(checkCancelled));
    }
    throw new TypeError('Invalid CSG operand: expected CSG or OrthogonalCSG instance');
  }

  union(other, checkCancelled) {
    const rhs = this._asCSG(other, checkCancelled);
    if (this.polygons.length === 0) return rhs.clone();
    if (rhs.polygons.length === 0) return this.clone();
    const a = new BSPNode(this.clone().polygons, checkCancelled);
    const b = new BSPNode(rhs.clone().polygons, checkCancelled);
    a.clipTo(b, checkCancelled);
    b.clipTo(a, checkCancelled);
    b.invert();
    b.clipTo(a, checkCancelled);
    b.invert();
    a.build(b.allPolygons(), checkCancelled);
    return CSG.fromPolygons(a.allPolygons());
  }

  subtract(other, checkCancelled) {
    const rhs = this._asCSG(other, checkCancelled);
    if (this.polygons.length === 0) return CSG.fromPolygons([]);
    if (rhs.polygons.length === 0) return this.clone();
    const a = new BSPNode(this.clone().polygons, checkCancelled);
    const b = new BSPNode(rhs.clone().polygons, checkCancelled);
    a.invert();
    a.clipTo(b, checkCancelled);
    b.clipTo(a, checkCancelled);
    b.invert();
    b.clipTo(a, checkCancelled);
    b.invert();
    a.build(b.allPolygons(), checkCancelled);
    a.invert();
    return CSG.fromPolygons(a.allPolygons());
  }

  intersect(other, checkCancelled) {
    const rhs = this._asCSG(other, checkCancelled);
    if (this.polygons.length === 0 || rhs.polygons.length === 0) {
      return CSG.fromPolygons([]);
    }
    const a = new BSPNode(this.clone().polygons, checkCancelled);
    const b = new BSPNode(rhs.clone().polygons, checkCancelled);
    a.invert();
    b.clipTo(a, checkCancelled);
    b.invert();
    a.clipTo(b, checkCancelled);
    b.clipTo(a, checkCancelled);
    a.build(b.allPolygons(), checkCancelled);
    a.invert();
    return CSG.fromPolygons(a.allPolygons());
  }

  static cube(options = {}) {
    let size = options.size || [1, 1, 1];
    if (typeof size === 'number') size = [size, size, size];
    const center = options.center || [0, 0, 0];

    const [w, l, h] = size;
    const [cx, cy, cz] = center;

    if (!isFiniteNumber(w) || w <= 0 || !isFiniteNumber(l) || l <= 0 || !isFiniteNumber(h) || h <= 0) {
      throw new Error(`Invalid cube size: [${w}, ${l}, ${h}]. All dimensions must be positive finite numbers.`);
    }

    const x0 = cx - w / 2, x1 = cx + w / 2;
    const y0 = cy - l / 2, y1 = cy + l / 2;
    const z0 = cz - h / 2, z1 = cz + h / 2;

    const v = [
      new Vertex([x0, y0, z0]),
      new Vertex([x1, y0, z0]),
      new Vertex([x1, y1, z0]),
      new Vertex([x0, y1, z0]),
      new Vertex([x0, y0, z1]),
      new Vertex([x1, y0, z1]),
      new Vertex([x1, y1, z1]),
      new Vertex([x0, y1, z1])
    ];

    const faces = [
      [v[0], v[3], v[2], v[1]],
      [v[4], v[5], v[6], v[7]],
      [v[0], v[1], v[5], v[4]],
      [v[2], v[3], v[7], v[6]],
      [v[0], v[4], v[7], v[3]],
      [v[1], v[2], v[6], v[5]]
    ];

    return CSG.fromPolygons(faces.map(f => new Polygon(f.map(p => p.clone()))));
  }

  static cylinder(options = {}) {
    const r = options.radius ?? options.r ?? 1;
    const h = options.height ?? options.h ?? 1;
    const segments = Math.max(8, Math.min(128, options.segments ?? 16));
    const center = options.center || [0, 0, 0];
    const [cx, cy, cz] = center;

    if (!isFiniteNumber(r) || r <= 0 || !isFiniteNumber(h) || h <= 0) {
      throw new Error(`Invalid cylinder dimensions: radius=${r}, height=${h}`);
    }

    const z0 = cz - h / 2;
    const z1 = cz + h / 2;
    const polygons = [];

    const bottomVertices = [];
    const topVertices = [];

    for (let i = 0; i < segments; i++) {
      const angle = (i * 2 * Math.PI) / segments;
      const x = cx + r * Math.cos(angle);
      const y = cy + r * Math.sin(angle);
      bottomVertices.push(new Vertex([x, y, z0]));
      topVertices.push(new Vertex([x, y, z1]));
    }

    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      polygons.push(new Polygon([
        bottomVertices[i].clone(),
        bottomVertices[next].clone(),
        topVertices[next].clone(),
        topVertices[i].clone()
      ]));
    }

    polygons.push(new Polygon(bottomVertices.slice().reverse().map(v => v.clone())));
    polygons.push(new Polygon(topVertices.slice().map(v => v.clone())));

    return CSG.fromPolygons(polygons);
  }

  static sphere(options = {}) {
    const r = options.radius ?? options.r ?? 1;
    const slices = Math.max(8, Math.min(64, options.slices ?? 16));
    const stacks = Math.max(4, Math.min(32, options.stacks ?? 8));
    const [cx, cy, cz] = options.center || [0, 0, 0];

    if (!isFiniteNumber(r) || r <= 0) {
      throw new Error(`Invalid sphere radius: ${r}`);
    }

    const polygons = [];

    for (let i = 0; i < stacks; i++) {
      const theta1 = (i * Math.PI) / stacks;
      const theta2 = ((i + 1) * Math.PI) / stacks;

      for (let j = 0; j < slices; j++) {
        const phi1 = (j * 2 * Math.PI) / slices;
        const phi2 = ((j + 1) * 2 * Math.PI) / slices;

        const p1 = new Vertex([
          cx + r * Math.sin(theta1) * Math.cos(phi1),
          cy + r * Math.sin(theta1) * Math.sin(phi1),
          cz + r * Math.cos(theta1)
        ]);
        const p2 = new Vertex([
          cx + r * Math.sin(theta2) * Math.cos(phi1),
          cy + r * Math.sin(theta2) * Math.sin(phi1),
          cz + r * Math.cos(theta2)
        ]);
        const p3 = new Vertex([
          cx + r * Math.sin(theta2) * Math.cos(phi2),
          cy + r * Math.sin(theta2) * Math.sin(phi2),
          cz + r * Math.cos(theta2)
        ]);
        const p4 = new Vertex([
          cx + r * Math.sin(theta1) * Math.cos(phi2),
          cy + r * Math.sin(theta1) * Math.sin(phi2),
          cz + r * Math.cos(theta1)
        ]);

        if (i === 0) {
          polygons.push(new Polygon([p1, p2, p3]));
        } else if (i === stacks - 1) {
          polygons.push(new Polygon([p1, p3, p4]));
        } else {
          polygons.push(new Polygon([p1, p2, p3, p4]));
        }
      }
    }

    return CSG.fromPolygons(polygons);
  }
}

function meshVolume(tris) {
  if (!Array.isArray(tris)) throw new Error('Expected array of triangles');
  let vol = 0;
  for (const [a, b, c] of tris) {
    const cross = [
      b[1] * c[2] - b[2] * c[1],
      b[2] * c[0] - b[0] * c[2],
      b[0] * c[1] - b[1] * c[0]
    ];
    vol += a[0] * cross[0] + a[1] * cross[1] + a[2] * cross[2];
  }
  return vol / 6;
}

function analyticVolume(shape, params) {
  switch (shape) {
    case 'box':
    case 'cube': {
      const [w, l, h] = Array.isArray(params.size) ? params.size : [params.size, params.size, params.size];
      return w * l * h;
    }
    case 'cylinder': {
      const r = params.radius ?? params.r;
      const h = params.height ?? params.h;
      const segments = params.segments;
      if (segments) {
        const baseArea = (segments / 2) * r * r * Math.sin((2 * Math.PI) / segments);
        return baseArea * h;
      }
      return Math.PI * r * r * h;
    }
    case 'sphere': {
      const r = params.radius ?? params.r;
      return (4 / 3) * Math.PI * r * r * r;
    }
    default:
      throw new Error(`Unknown shape for analytic volume: ${shape}`);
  }
}

function compareVolume(discreteVol, targetVol, maxRelativeTolerance = 0.005) {
  if (!isFiniteNumber(discreteVol) || !isFiniteNumber(targetVol) || targetVol <= 0) {
    throw new Error(`Invalid volumes for comparison: discrete=${discreteVol}, target=${targetVol}`);
  }
  const diff = Math.abs(discreteVol - targetVol);
  const relativeError = diff / targetVol;
  return {
    discreteVolume: discreteVol,
    analyticVolume: targetVol,
    absoluteDifference: diff,
    relativeError,
    pass: relativeError <= maxRelativeTolerance
  };
}

function auditManifold(tris) {
  if (!Array.isArray(tris)) {
    throw new Error('Triangles array cannot be empty');
  }

  if (tris.length === 0) {
    return {
      watertight: true,
      volume: 0,
      area: 0,
      bounds: [
        [0, 0, 0],
        [0, 0, 0]
      ],
      triangleCount: 0,
      edgeCount: 0
    };
  }

  const edges = new Map();
  let volume = 0;
  let area = 0;
  const bounds = [
    [Infinity, Infinity, Infinity],
    [-Infinity, -Infinity, -Infinity]
  ];

  const key = p => `${Math.round(p[0] * 1e4) / 1e4},${Math.round(p[1] * 1e4) / 1e4},${Math.round(p[2] * 1e4) / 1e4}`;

  for (let i = 0; i < tris.length; i++) {
    const [a, b, c] = tris[i];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0]
    ];
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-12) {
      throw new Error(`Degenerate triangle at index ${i}`);
    }
    area += len / 2;

    const cross = [
      b[1] * c[2] - b[2] * c[1],
      b[2] * c[0] - b[0] * c[2],
      b[0] * c[1] - b[1] * c[0]
    ];
    volume += (a[0] * cross[0] + a[1] * cross[1] + a[2] * cross[2]) / 6;

    for (const p of [a, b, c]) {
      for (let k = 0; k < 3; k++) {
        bounds[0][k] = Math.min(bounds[0][k], p[k]);
        bounds[1][k] = Math.max(bounds[1][k], p[k]);
      }
    }

    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const U = key(u);
      const V = key(v);
      const edgeKey = U < V ? `${U}|${V}` : `${V}|${U}`;
      const old = edges.get(edgeKey) || [0, 0];
      old[0]++;
      old[1] += U < V ? 1 : -1;
      edges.set(edgeKey, old);
    }
  }

  const watertight = [...edges.values()].every(([count, dir]) => count === 2 && dir === 0) && volume > 0;

  return {
    watertight,
    volume,
    area,
    bounds,
    triangleCount: tris.length,
    edgeCount: edges.size
  };
}

const defaultYield = () => new Promise(resolve => {
  if (typeof setImmediate === 'function') setImmediate(resolve);
  else setTimeout(resolve, 0);
});

function serializeSolid(solid) {
  if (!solid || typeof solid !== 'object') return solid;
  if (solid instanceof OrthogonalCSG || Array.isArray(solid.boxes)) {
    return {
      type: 'orthogonal_serialized',
      boxes: solid.boxes.map(b => ({ min: [...b.min], max: [...b.max] }))
    };
  }
  if (solid instanceof CSG || Array.isArray(solid.polygons)) {
    return {
      type: 'csg_serialized',
      polygons: solid.polygons.map(p => ({
        vertices: p.vertices.map(v => (v.pos && typeof v.pos.toArray === 'function') ? v.pos.toArray() : (Array.isArray(v.pos) ? [...v.pos] : (v.pos ? [v.pos.x, v.pos.y, v.pos.z] : [v.x, v.y, v.z]))),
        shared: p.shared
      }))
    };
  }
  return solid;
}

function resolveSolid(s) {
  if (!s || typeof s !== 'object') {
    throw new Error(`Invalid solid operand: ${s}`);
  }
  if (s instanceof OrthogonalCSG) return s;
  if (s instanceof CSG) return s;
  if (s.type === 'orthogonal_serialized' || Array.isArray(s.boxes)) {
    return new OrthogonalCSG(s.boxes);
  }
  if (s.type === 'csg_serialized' || Array.isArray(s.polygons)) {
    const polygons = s.polygons.map(p => {
      const vertices = p.vertices.map(v => {
        if (Array.isArray(v)) return new Vertex(v);
        if (v && v.pos) {
          const pt = Array.isArray(v.pos) ? v.pos : [v.pos.x, v.pos.y, v.pos.z];
          return new Vertex(pt);
        }
        return new Vertex([v.x, v.y, v.z]);
      });
      return new Polygon(vertices, p.shared);
    });
    return CSG.fromPolygons(polygons);
  }
  if (s.type === 'orthogonal') return OrthogonalCSG.box(s);
  if (s.type === 'cube' || s.type === 'box') return CSG.cube(s);
  if (s.type === 'cylinder') return CSG.cylinder(s);
  if (s.type === 'sphere') return CSG.sphere(s);
  throw new Error(`Unknown solid type: ${s.type}`);
}

class CSGJobManager {
  constructor() {
    this.jobs = new Map();
    this.cancelledJobs = new Set();
  }

  createJob(op, solidA, solidB, options = {}) {
    const jobId = options.jobId || `job_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const job = {
      jobId,
      op,
      solidA,
      solidB,
      options,
      status: 'pending',
      result: null,
      error: null,
      createdAt: new Date().toISOString()
    };
    this.jobs.set(jobId, job);
    return job;
  }

  cancelJob(jobId) {
    this.cancelledJobs.add(jobId);
    if (!this.jobs.has(jobId)) {
      return true;
    }
    const job = this.jobs.get(jobId);
    if (job.status === 'completed' || job.status === 'failed') {
      return false;
    }
    job.status = 'cancelled';
    if (job.options && job.options.cancelBuffer) {
      const buf = job.options.cancelBuffer;
      if (typeof Atomics !== 'undefined' && buf instanceof Int32Array) {
        Atomics.store(buf, 0, 1);
      } else {
        buf[0] = 1;
      }
    }
    return true;
  }

  isCancelled(jobId) {
    if (this.cancelledJobs.has(jobId)) return true;
    const job = this.jobs.get(jobId);
    if (job) {
      if (job.status === 'cancelled') return true;
      if (job.options && job.options.cancelBuffer) {
        const buf = job.options.cancelBuffer;
        if (typeof Atomics !== 'undefined' && buf instanceof Int32Array) {
          if (Atomics.load(buf, 0) === 1) return true;
        } else if (buf[0] === 1) {
          return true;
        }
      }
    }
    return false;
  }

  execute(job) {
    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    job.status = 'running';

    let a;
    let b;

    a = resolveSolid(job.solidA);

    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    b = resolveSolid(job.solidB);

    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    const checkCancelled = () => {
      if (this.isCancelled(job.jobId)) {
        job.status = 'cancelled';
        throw new Error(`Job cancelled: ${job.jobId}`);
      }
    };
    let resultSolid;
    switch (job.op) {
      case 'union':
        resultSolid = a.union(b, checkCancelled);
        break;
      case 'subtract':
      case 'difference':
        resultSolid = a.subtract(b, checkCancelled);
        break;
      case 'intersect':
      case 'intersection':
        resultSolid = a.intersect(b, checkCancelled);
        break;
      default:
        throw new Error(`Unknown CSG operation: ${job.op}`);
    }

    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    const tris = resultSolid.toTriangles(checkCancelled);
    if (tris.length === 0) {
      job.result = {
        triangles: [],
        audit: {
          watertight: true,
          volume: 0,
          area: 0,
          bounds: [
            [0, 0, 0],
            [0, 0, 0]
          ],
          triangleCount: 0,
          edgeCount: 0
        },
        triangleCount: 0
      };
      job.status = 'completed';
      return job.result;
    }

    const audit = auditManifold(tris);

    job.result = {
      triangles: tris,
      audit,
      triangleCount: tris.length
    };
    job.status = 'completed';
    return job.result;
  }

  async executeAsync(job, yieldFn = defaultYield) {
    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    job.status = 'running';

    await yieldFn();
    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    let a;
    let b;

    a = resolveSolid(job.solidA);

    await yieldFn();
    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    b = resolveSolid(job.solidB);

    await yieldFn();
    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    const checkCancelled = () => {
      if (this.isCancelled(job.jobId)) {
        job.status = 'cancelled';
        throw new Error(`Job cancelled: ${job.jobId}`);
      }
    };
    let resultSolid;
    switch (job.op) {
      case 'union':
        resultSolid = a.union(b, checkCancelled);
        break;
      case 'subtract':
      case 'difference':
        resultSolid = a.subtract(b, checkCancelled);
        break;
      case 'intersect':
      case 'intersection':
        resultSolid = a.intersect(b, checkCancelled);
        break;
      default:
        throw new Error(`Unknown CSG operation: ${job.op}`);
    }

    await yieldFn();
    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    const tris = resultSolid.toTriangles(checkCancelled);

    await yieldFn();
    if (this.isCancelled(job.jobId)) {
      job.status = 'cancelled';
      throw new Error(`Job cancelled: ${job.jobId}`);
    }

    if (tris.length === 0) {
      job.result = {
        triangles: [],
        audit: {
          watertight: true,
          volume: 0,
          area: 0,
          bounds: [
            [0, 0, 0],
            [0, 0, 0]
          ],
          triangleCount: 0,
          edgeCount: 0
        },
        triangleCount: 0
      };
      job.status = 'completed';
      return job.result;
    }

    const audit = auditManifold(tris);

    job.result = {
      triangles: tris,
      audit,
      triangleCount: tris.length
    };
    job.status = 'completed';
    return job.result;
  }
}

const defaultWorkerJobManager = new CSGJobManager();

function handleMessage(data, postReply, manager = defaultWorkerJobManager) {
  if (!data || typeof data !== 'object') {
    postReply({ ok: false, error: 'Invalid worker message: payload must be an object' });
    return;
  }

  const { type, jobId, op, solidA, solidB, options } = data;

  if (type === 'cancel' || data.cancel) {
    if (!jobId) {
      postReply({ ok: false, error: 'Cannot cancel job without jobId' });
      return;
    }
    const cancelled = manager.cancelJob(jobId);
    postReply({ ok: true, jobId, type: 'cancelled', cancelled });
    return;
  }

  if (!jobId || !op || !solidA || !solidB) {
    postReply({ ok: false, jobId, error: 'Missing required CSG job parameters: jobId, op, solidA, solidB' });
    return;
  }

  const job = manager.createJob(op, solidA, solidB, options);
  job.jobId = jobId;
  manager.jobs.set(jobId, job);

  // Yield to allow any pending cancel message in the queue to be handled first
  defaultYield().then(async () => {
    try {
      if (manager.isCancelled(jobId)) {
        postReply({
          ok: false,
          jobId,
          cancelled: true,
          error: `Job cancelled: ${jobId}`
        });
        return;
      }

      const result = await manager.executeAsync(job, defaultYield);

      if (manager.isCancelled(jobId)) {
        postReply({
          ok: false,
          jobId,
          cancelled: true,
          error: `Job cancelled: ${jobId}`
        });
        return;
      }

      postReply({ ok: true, jobId, result });
    } catch (err) {
      const isCancelled = manager.isCancelled(jobId);
      postReply({
        ok: false,
        jobId,
        cancelled: isCancelled,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  });
}

function runCSGOperation(op, solidA, solidB, options = {}) {
  const jobId = options.jobId || `job_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  let isDone = false;
  let isCancelled = false;
  let worker = null;
  let fallbackManager = null;

  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  function cancel() {
    if (isDone || isCancelled) return false;
    isCancelled = true;
    if (fallbackManager) {
      fallbackManager.cancelJob(jobId);
    }
    if (worker) {
      try {
        worker.postMessage({ type: 'cancel', jobId });
        setTimeout(() => {
          try { worker.terminate(); } catch {}
        }, 50);
      } catch {}
    }
    rejectPromise(new Error(`Job cancelled: ${jobId}`));
    return true;
  }

  try {
    const { Worker } = require('node:worker_threads');
    const path = require('node:path');
    const workerPath = path.resolve(__dirname, 'csg-worker.cjs');

    worker = new Worker(workerPath);

    worker.on('message', reply => {
      if (!reply || reply.jobId !== jobId) return;
      if (isDone || isCancelled) return;
      if (reply.ok) {
        isDone = true;
        resolvePromise(reply.result);
      } else {
        isDone = true;
        rejectPromise(new Error(reply.error || 'CSG worker execution failed'));
      }
      try { worker.terminate(); } catch {}
    });

    worker.on('error', err => {
      if (isDone || isCancelled) return;
      isDone = true;
      rejectPromise(err);
      try { worker.terminate(); } catch {}
    });

    worker.postMessage({
      jobId,
      op,
      solidA: serializeSolid(solidA),
      solidB: serializeSolid(solidB),
      options
    });
  } catch (workerErr) {
    fallbackManager = new CSGJobManager();
    const job = fallbackManager.createJob(op, solidA, solidB, options);
    job.jobId = jobId;
    fallbackManager.jobs.set(jobId, job);

    defaultYield().then(async () => {
      if (isCancelled || fallbackManager.isCancelled(jobId)) {
        isDone = true;
        rejectPromise(new Error(`Job cancelled: ${jobId}`));
        return;
      }
      try {
        const result = await fallbackManager.executeAsync(job, defaultYield);
        if (isCancelled || fallbackManager.isCancelled(jobId)) {
          isDone = true;
          rejectPromise(new Error(`Job cancelled: ${jobId}`));
          return;
        }
        isDone = true;
        resolvePromise(result);
      } catch (e) {
        isDone = true;
        rejectPromise(e);
      }
    });
  }

  return {
    jobId,
    cancel,
    promise
  };
}

module.exports = {
  Vector3,
  Vertex,
  Plane,
  Polygon,
  BSPNode,
  CSG,
  OrthogonalCSG,
  meshVolume,
  analyticVolume,
  compareVolume,
  auditManifold,
  CSGJobManager,
  handleMessage,
  runCSGOperation,
  defaultYield
};
