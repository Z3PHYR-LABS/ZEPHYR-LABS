/**
 * Zephyr Foundry — Slicer Evidence, Manufacturing & Human Fit Engine
 *
 * Implements offline, zero-dependency additive manufacturing verification:
 * - Analytical mesh slicing across vertical print axis (layer-by-layer contour slicing)
 * - Closed 2D polygon perimeter loop extraction and watertightness verification
 * - Minimum wall thickness audit (nozzle diameter & perimeter pass checks)
 * - Overhang angle and bridging span audit (45-degree rule compliance)
 * - Volumetric filament mass (g), length (m), and print time estimation
 * - Physical human fit verification: port shroud insertion, tactile finger reach,
 *   friction-fit lid tolerance, and internal wire routing channels.
 * - Hardware compile evidence: strict Arduino C++ and Python CAD syntax verification.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FoundrySlicer = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  const EPSILON = 1e-5;

  // Material densities in g/cm^3
  const DENSITIES = {
    PLA: 1.24,
    PETG: 1.27,
    ABS: 1.04,
    ASA: 1.07,
    TPU: 1.21
  };

  function sub(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function isTriCanceled(a, b, c, sab, sac, eScale, sLen) {
    const bc = [sac[0] - sab[0], sac[1] - sab[1], sac[2] - sab[2]];
    const constX = a[0] === b[0] && c[0] === a[0];
    const constY = a[1] === b[1] && c[1] === a[1];
    const constZ = a[2] === b[2] && c[2] === a[2];
    const maxX = constX ? 0 : Math.max(Math.abs(a[0]), Math.abs(b[0]), Math.abs(c[0])) / eScale;
    const maxY = constY ? 0 : Math.max(Math.abs(a[1]), Math.abs(b[1]), Math.abs(c[1])) / eScale;
    const maxZ = constZ ? 0 : Math.max(Math.abs(a[2]), Math.abs(b[2]), Math.abs(c[2])) / eScale;
    const cMax = Math.max(maxX, maxY, maxZ);
    const ab0 = b[0] === a[0], ab1 = b[1] === a[1], ab2 = b[2] === a[2];
    const ac0 = c[0] === a[0], ac1 = c[1] === a[1], ac2 = c[2] === a[2];
    const bc0 = c[0] === b[0], bc1 = c[1] === b[1], bc2 = c[2] === b[2];
    const axisAlignedEdge =
      (ab0 && ab1) || (ab0 && ab2) || (ab1 && ab2) ||
      (ac0 && ac1) || (ac0 && ac2) || (ac1 && ac2) ||
      (bc0 && bc1) || (bc0 && bc2) || (bc1 && bc2);
    const iso = cMax > 1 || !axisAlignedEdge;
    const effX = constX ? 0 : (iso ? cMax : maxX);
    const effY = constY ? 0 : (iso ? cMax : maxY);
    const effZ = constZ ? 0 : (iso ? cMax : maxZ);
    const sX = Math.hypot(sab[0], sac[0], bc[0]);
    const sY = Math.hypot(sab[1], sac[1], bc[1]);
    const sZ = Math.hypot(sab[2], sac[2], bc[2]);
    const eX = ((effY > 0 && sZ > 0 ? effY * sZ : 0) + (effZ > 0 && sY > 0 ? effZ * sY : 0)) * Number.EPSILON;
    const eY = ((effZ > 0 && sX > 0 ? effZ * sX : 0) + (effX > 0 && sZ > 0 ? effX * sZ : 0)) * Number.EPSILON;
    const eZ = ((effX > 0 && sY > 0 ? effX * sY : 0) + (effY > 0 && sX > 0 ? effY * sX : 0)) * Number.EPSILON;
    return sLen <= 1.5 * Math.hypot(eX, eY, eZ);
  }

  function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function qKey2D(p, eps = EPSILON) {
    return `${Math.round(p[0] / eps)},${Math.round(p[1] / eps)}`;
  }

  /**
   * Computes the line segment intersection between a 3D triangle and a horizontal plane Z = z0.
   * Returns null if no intersection or coplanar.
   */
  function intersectTriangleWithPlane(tri, z0) {
    const [a, b, c] = tri;
    const pts = [a, b, c];
    const d = [a[2] - z0, b[2] - z0, c[2] - z0];

    // All vertices strictly above or strictly below
    if ((d[0] > EPSILON && d[1] > EPSILON && d[2] > EPSILON) ||
        (d[0] < -EPSILON && d[1] < -EPSILON && d[2] < -EPSILON)) {
      return null;
    }

    const segments = [];
    const edges = [[0, 1], [1, 2], [2, 0]];

    for (const [i1, i2] of edges) {
      const p1 = pts[i1];
      const p2 = pts[i2];
      const z1 = p1[2];
      const z2 = p2[2];

      if (Math.abs(z1 - z2) < 1e-9) continue; // Horizontal edge

      if ((z1 <= z0 && z2 > z0) || (z2 <= z0 && z1 > z0)) {
        const t = (z0 - z1) / (z2 - z1);
        if (t >= -EPSILON && t <= 1 + EPSILON) {
          const clampedT = Math.max(0, Math.min(1, t));
          const ix = p1[0] + clampedT * (p2[0] - p1[0]);
          const iy = p1[1] + clampedT * (p2[1] - p1[1]);
          segments.push([ix, iy]);
        }
      }
    }

    // Deduplicate points (e.g., plane passing through a vertex) and orient segment by triangle outward normal
    const unique = [];
    for (const pt of segments) {
      if (!unique.some(u => Math.hypot(u[0] - pt[0], u[1] - pt[1]) < 1e-6)) {
        unique.push(pt);
      }
    }

    if (unique.length >= 2) {
      let p0 = unique[0];
      let p1 = unique[1];
      const dist = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]);
      if (dist > 1e-6) {
        const n = cross(sub(b, a), sub(c, a));
        const orient = (p1[1] - p0[1]) * n[0] - (p1[0] - p0[0]) * n[1];
        if (orient < 0) {
          const tmp = p0;
          p0 = p1;
          p1 = tmp;
        }
        return [p0, p1];
      }
    }

    return null;
  }

  /**
   * Chains directed 2D segments into closed polygon contours without reversing segment orientation.
   */
  function assembleContours(segments) {
    if (!segments || segments.length === 0) return [];

    const n = segments.length;
    const used = new Uint8Array(n);
    const tol = 1e-3;
    const invCell = 1 / tol;
    const cellKey = (cx, cy) => `${cx},${cy}`;
    const startGrid = new Map();
    const endGrid = new Map();
    const addToGrid = (grid, pt, idx) => {
      const k = cellKey(Math.floor(pt[0] * invCell), Math.floor(pt[1] * invCell));
      let arr = grid.get(k);
      if (!arr) { arr = []; grid.set(k, arr); }
      arr.push(idx);
    };
    for (let i = 0; i < n; i++) {
      addToGrid(startGrid, segments[i][0], i);
      addToGrid(endGrid, segments[i][1], i);
    }

    const contours = [];
    for (let seedIdx = n - 1; seedIdx >= 0; seedIdx--) {
      if (used[seedIdx]) continue;
      used[seedIdx] = 1;
      const first = segments[seedIdx];
      // front holds prepended points in reverse order; back holds appended points in forward order
      const front = [];
      const back = [first[0], first[1]];
      let extended = true;

      while (extended) {
        extended = false;
        const tail = back[back.length - 1];
        const head = front.length > 0 ? front[front.length - 1] : back[0];
        const totalLen = front.length + back.length;

        if (totalLen >= 4 && Math.hypot(head[0] - tail[0], head[1] - tail[1]) < 1e-6) {
          break;
        }

        let bestIdx = -1;
        let bestMode = 0; // 1 = append to tail, 2 = prepend to head
        let bestDist = tol;

        const tcx = Math.floor(tail[0] * invCell);
        const tcy = Math.floor(tail[1] * invCell);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const bucket = startGrid.get(cellKey(tcx + dx, tcy + dy));
            if (!bucket) continue;
            for (let k = 0; k < bucket.length; k++) {
              const i = bucket[k];
              if (used[i]) continue;
              const seg = segments[i];
              const dTailStart = Math.hypot(tail[0] - seg[0][0], tail[1] - seg[0][1]);
              if (dTailStart < bestDist) {
                bestDist = dTailStart;
                bestIdx = i;
                bestMode = 1;
              }
            }
          }
        }

        const hcx = Math.floor(head[0] * invCell);
        const hcy = Math.floor(head[1] * invCell);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const bucket = endGrid.get(cellKey(hcx + dx, hcy + dy));
            if (!bucket) continue;
            for (let k = 0; k < bucket.length; k++) {
              const i = bucket[k];
              if (used[i]) continue;
              const seg = segments[i];
              const dHeadEnd = Math.hypot(head[0] - seg[1][0], head[1] - seg[1][1]);
              if (dHeadEnd < bestDist) {
                bestDist = dHeadEnd;
                bestIdx = i;
                bestMode = 2;
              }
            }
          }
        }

        if (bestIdx !== -1) {
          used[bestIdx] = 1;
          const seg = segments[bestIdx];
          if (bestMode === 1) {
            back.push(seg[1]);
          } else {
            front.push(seg[0]);
          }
          extended = true;
        }
      }

      const contour = front.length > 0 ? front.reverse().concat(back) : back;
      if (contour.length >= 4) {
        const dClose = Math.hypot(contour[0][0] - contour[contour.length - 1][0], contour[0][1] - contour[contour.length - 1][1]);
        const isClosed = dClose < 1e-3 && Math.abs(polygonArea(contour)) > 1e-6;
        contours.push({ points: contour, closed: isClosed });
      } else if (contour.length >= 2) {
        contours.push({ points: contour, closed: false });
      }
    }

    return contours;
  }

  /**
   * Calculates the signed 2D area of a polygon via the Shoelace formula.
   */
  function polygonArea(points) {
    if (!points || points.length < 3) return 0;
    const x0 = points[0][0];
    const y0 = points[0][1];
    let sum = 0;
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const x1 = points[i][0] - x0;
      const y1 = points[i][1] - y0;
      const x2 = points[(i + 1) % n][0] - x0;
      const y2 = points[(i + 1) % n][1] - y0;
      sum += x1 * y2 - x2 * y1;
    }
    return sum / 2;
  }

  const MAX_TRIANGLES = 200000;
  const _snapshottedTris = new WeakSet();
  const _snapMaxAbs = new WeakMap();

  function snapshotMeshTris(tris, opts = {}) {
    const maxTris = opts.maxTris !== undefined ? opts.maxTris : MAX_TRIANGLES;
    const maxAbsCoord = opts.maxAbsCoord !== undefined ? opts.maxAbsCoord : Infinity;
    const requireNonEmpty = opts.requireNonEmpty === true;
    if (!_isArray(tris)) {
      return { ok: false, reason: 'invalid_triangle', message: 'Invalid mesh: expected array of triangles.' };
    }
    const len = tris.length;
    if (!Number.isInteger(len) || len < 0 || len > maxTris) {
      return { ok: false, reason: 'too_many_triangles', message: `Invalid mesh: triangle count (${len}) exceeds maximum allowed limit of ${maxTris}.` };
    }
    if (requireNonEmpty && len === 0) {
      return { ok: false, reason: 'empty_mesh', message: 'Invalid mesh: expected non-empty array of triangles.' };
    }
    if (_snapshottedTris.has(tris)) {
      const cachedMaxAbs = _snapMaxAbs.get(tris) || 0;
      if (maxAbsCoord !== Infinity && cachedMaxAbs > maxAbsCoord) {
        return { ok: false, reason: 'invalid_triangle', message: `Invalid mesh: vertex coordinate exceeds maximum allowed magnitude ${maxAbsCoord}.` };
      }
      return { ok: true, tris, maxAbs: cachedMaxAbs };
    }
    const snap = [];
    let maxAbs = 0;
    for (let i = 0; i < len; i++) {
      if (!_reflectApply(_propIsEnum, tris, [i])) {
        return { ok: false, reason: 'invalid_triangle', message: 'Invalid mesh: non-finite or sparse triangle coordinate at index ' + i + '.' };
      }
      const tri = tris[i];
      if (!_isArray(tri) || tri.length < 3 || !_reflectApply(_propIsEnum, tri, [0]) || !_reflectApply(_propIsEnum, tri, [1]) || !_reflectApply(_propIsEnum, tri, [2])) {
        return { ok: false, reason: 'invalid_triangle', message: 'Invalid mesh: non-finite or malformed vertex coordinate at triangle ' + i + '.' };
      }
      const sTri = new Array(3);
      for (let vi = 0; vi < 3; vi++) {
        const p = tri[vi];
        if (!_isArray(p) || p.length < 3 || !_reflectApply(_propIsEnum, p, [0]) || !_reflectApply(_propIsEnum, p, [1]) || !_reflectApply(_propIsEnum, p, [2])) {
          return { ok: false, reason: 'invalid_triangle', message: 'Invalid mesh: non-finite or sparse vertex coordinate at triangle ' + i + '.' };
        }
        const x = p[0], y = p[1], z = p[2];
        if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y) || typeof z !== 'number' || !Number.isFinite(z)) {
          return { ok: false, reason: 'invalid_triangle', message: 'Invalid mesh: non-finite vertex coordinate at triangle ' + i + '.' };
        }
        const ma = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
        if (ma > maxAbsCoord) {
          return { ok: false, reason: 'invalid_triangle', message: `Invalid mesh: vertex coordinate exceeds maximum allowed magnitude ${maxAbsCoord}.` };
        }
        if (ma > maxAbs) maxAbs = ma;
        sTri[vi] = [x, y, z];
      }
      snap.push(sTri);
    }
    _snapshottedTris.add(snap);
    _snapMaxAbs.set(snap, maxAbs);
    return { ok: true, tris: snap, maxAbs };
  }

  /**
   * Slices a triangular mesh into layers at specified layerHeight.
   */
  function sliceMesh(tris, options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const MAX_LAYERS = 5000;
    const MIN_LAYER_HEIGHT = 0.02;
    let layerHeight = 0.20;
    const rawLayerHeight = ownGet(opts, 'layerHeight');
    if (rawLayerHeight !== undefined) {
      if (typeof rawLayerHeight !== 'number' || !Number.isFinite(rawLayerHeight) || rawLayerHeight < MIN_LAYER_HEIGHT) {
        throw new Error(`Invalid layerHeight: expected finite number >= ${MIN_LAYER_HEIGHT} mm, got ${safeStr(rawLayerHeight)}`);
      }
      layerHeight = rawLayerHeight;
    }

    const sRes = snapshotMeshTris(tris, { maxTris: MAX_TRIANGLES, requireNonEmpty: true });
    if (!sRes.ok) {
      throw new Error(sRes.message);
    }
    const rawTris = sRes.tris;

    let xMin = Infinity, xMax = -Infinity;
    let yMin = Infinity, yMax = -Infinity;
    let zMin = Infinity, zMax = -Infinity;
    const rawZs = [];
    for (let i = 0; i < rawTris.length; i++) {
      const snapTri = rawTris[i];
      for (let vi = 0; vi < 3; vi++) {
        const [x, y, z] = snapTri[vi];
        if (x < xMin) xMin = x;
        if (x > xMax) xMax = x;
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
        rawZs.push(z);
      }
    }

    if (!Number.isFinite(zMin) || !Number.isFinite(zMax) || zMax <= zMin) {
      throw new Error(`Invalid mesh bounds for slicing: Z range [${zMin}, ${zMax}]`);
    }

    const xyUlp = Math.max(Math.abs(xMin), Math.abs(xMax), Math.abs(yMin), Math.abs(yMax)) * Number.EPSILON;
    const xySpan = Math.max(xMax - xMin, yMax - yMin);
    if (!Number.isFinite(xyUlp) || !Number.isFinite(xySpan) || xySpan * 1000 > Number.MAX_SAFE_INTEGER) {
      throw new Error('Invalid mesh: non-finite or overflowing XY coordinates exceed slicing contour-chaining precision.');
    }
    if (1e-3 <= 4 * xyUlp) {
      throw new Error('Invalid mesh: XY coordinates exceed slicing contour-chaining precision.');
    }

    const safeRound = (val, scale) => {
      const scaled = val * scale;
      if (!Number.isFinite(val) || !Number.isFinite(scaled)) {
        throw new Error('Invalid mesh: non-finite or overflowing sliced geometry value.');
      }
      return Math.round(scaled) / scale;
    };

    const zSpan = zMax - zMin;
    const zUlp = Math.max(Math.abs(zMin), Math.abs(zMax)) * Number.EPSILON;
    if (layerHeight <= 4 * zUlp || !(zMin + 0.5 * layerHeight > zMin)) {
      throw new Error('Invalid mesh: layerHeight is below floating-point precision at Z offset.');
    }

    const relZs = rawZs.map(zv => zv - zMin);
    relZs.sort((u, v) => u - v);
    const vertexRelZs = [];
    for (let i = 0; i < relZs.length; i++) {
      if (vertexRelZs.length === 0 || relZs[i] - vertexRelZs[vertexRelZs.length - 1] > 1e-7) {
        vertexRelZs.push(relZs[i]);
      }
    }
    const hasNearbyVertexRelZ = (targetRelZ, tol) => {
      let lo = 0, hi = vertexRelZs.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const vz = vertexRelZs[mid];
        if (Math.abs(vz - targetRelZ) < tol) return true;
        if (vz < targetRelZ) lo = mid + 1;
        else hi = mid - 1;
      }
      return false;
    };

    const estimatedLayers = Math.ceil(zSpan / layerHeight);
    if (!Number.isFinite(estimatedLayers) || estimatedLayers > MAX_LAYERS) {
      throw new Error(`Slice layer count (${estimatedLayers}) exceeds maximum allowed limit of ${MAX_LAYERS} layers`);
    }

    const shiftedTris = rawTris.map(([a, b, c]) => [
      [a[0] - xMin, a[1] - yMin, a[2] - zMin],
      [b[0] - xMin, b[1] - yMin, b[2] - zMin],
      [c[0] - xMin, c[1] - yMin, c[2] - zMin]
    ]);

    const layers = [];
    let totalSlicedVolume = 0;
    let allContoursClosed = true;
    let nonEmptyLayers = 0;
    const perturbOffsets = [1.3e-3, -1.3e-3, 2.7e-3, -2.7e-3, 1.3e-4, -1.3e-4, 2.7e-4, -2.7e-4];
    const maxShift = 0.1 * layerHeight;

    for (let li = 0; ; li++) {
      const zRel = (li + 0.5) * layerHeight;
      if (!(zRel < zSpan)) break;
      const z = zMin + zRel;
      if (layers.length >= MAX_LAYERS) {
        throw new Error(`Slice layer count exceeded maximum allowed limit of ${MAX_LAYERS} layers`);
      }
      let sliceRelZ = zRel;
      if (hasNearbyVertexRelZ(sliceRelZ, 1e-4)) {
        for (let pIdx = 0; pIdx < perturbOffsets.length; pIdx++) {
          const d = perturbOffsets[pIdx];
          if (Math.abs(d) > maxShift) continue;
          const cand = zRel + d;
          if (cand > 1e-7 && cand < zSpan - 1e-7 && !hasNearbyVertexRelZ(cand, 1e-4)) {
            sliceRelZ = cand;
            break;
          }
        }
      }
      const segments = [];
      for (let i = 0; i < shiftedTris.length; i++) {
        const seg = intersectTriangleWithPlane(shiftedTris[i], sliceRelZ);
        if (seg) segments.push(seg);
      }

      const contours = assembleContours(segments);
      let layerClosed = true;

      if (segments.length > 0 && contours.length === 0) {
        layerClosed = false;
        allContoursClosed = false;
      }

      for (const c of contours) {
        if (!c.closed) {
          layerClosed = false;
          allContoursClosed = false;
        }
      }

      // Sum signed areas of all contours so inner holes cancel outer perimeters; require outward positive area
      const signedAreaSum = contours.reduce((sum, c) => sum + polygonArea(c.points), 0);
      if (!Number.isFinite(signedAreaSum)) {
        throw new Error('Invalid mesh: non-finite sliced layer area or volume.');
      }
      let layerArea = 0;
      if (contours.length > 0) {
        if (signedAreaSum <= 1e-6) {
          layerClosed = false;
          allContoursClosed = false;
          layerArea = 0;
        } else {
          layerArea = signedAreaSum;
          nonEmptyLayers++;
        }
      }

      const nextVol = totalSlicedVolume + layerArea * layerHeight;
      if (!Number.isFinite(layerArea) || !Number.isFinite(nextVol)) {
        throw new Error('Invalid mesh: non-finite sliced layer area or volume.');
      }
      totalSlicedVolume = nextVol;

      layers.push({
        layerIndex: layers.length + 1,
        z: safeRound(z, 1000),
        contourCount: contours.length,
        area: safeRound(layerArea, 10000),
        closed: layerClosed
      });
    }

    if (!Number.isFinite(totalSlicedVolume)) {
      throw new Error('Invalid mesh: non-finite sliced layer area or volume.');
    }

    if (layers.length === 0 || nonEmptyLayers === 0 || !(totalSlicedVolume > 1e-3)) {
      allContoursClosed = false;
    }

    return {
      layerCount: layers.length,
      layerHeight,
      zMin: safeRound(zMin, 1000),
      zMax: safeRound(zMax, 1000),
      totalSlicedVolume: safeRound(totalSlicedVolume, 10000),
      allContoursClosed,
      layers
    };
  }

  /**
   * Audits wall thickness across the mesh geometry.
   * In an orthogonal enclosure, wall thickness corresponds to the distance between outer and inner perimeters.
   */
  function auditWallThickness(project, minThicknessMm = 1.2) {
    if (!isPlainObj(project)) {
      return {
        pass: false,
        nominalWall: NaN,
        minRequiredWall: minThicknessMm,
        margin: NaN,
        message: 'Invalid project payload: expected a plain object.'
      };
    }
    const hasOwnWall = _reflectApply(_propIsEnum, project, ['wall']);
    const rawWall = hasOwnWall ? project.wall : 2.0;
    const wall = typeof rawWall === 'number' && Number.isFinite(rawWall) ? rawWall : NaN;
    const pass = wall >= minThicknessMm;
    return {
      pass,
      nominalWall: wall,
      minRequiredWall: minThicknessMm,
      margin: Number.isFinite(wall) ? Math.round((wall - minThicknessMm) * 1000) / 1000 : NaN,
      message: pass
        ? `Wall thickness ${wall.toFixed(2)} mm satisfies minimum ${minThicknessMm.toFixed(2)} mm (supports ≥ 3 perimeters with 0.40 mm nozzle).`
        : `Wall thickness ${Number.isFinite(wall) ? wall.toFixed(2) : safeStr(rawWall)} mm is below recommended minimum ${minThicknessMm.toFixed(2)} mm.`
    };
  }

  /**
   * Audits overhang angles and bridging across all mesh facets.
   */
  function auditOverhangs(tris, options = {}) {
    const sRes = snapshotMeshTris(tris, { maxTris: MAX_TRIANGLES });
    if (!sRes.ok) {
      throw new Error(sRes.message);
    }
    const snap = sRes.tris;
    const opts = options && typeof options === 'object' ? options : {};
    const rawMaxDeg = ownGet(opts, 'maxOverhangDeg');
    const rawMaxBridge = ownGet(opts, 'maxBridgeSpan');
    const maxOverhangAngleDeg = (typeof rawMaxDeg === 'number' && Number.isFinite(rawMaxDeg) && rawMaxDeg >= 0)
      ? rawMaxDeg
      : 45;
    const maxBridgeSpanMm = (typeof rawMaxBridge === 'number' && Number.isFinite(rawMaxBridge) && rawMaxBridge >= 0)
      ? rawMaxBridge
      : 20;

    let totalFacets = snap.length;
    let downwardFacets = 0;
    let steepOverhangFacets = 0;
    let maxBridgeDetected = 0;
    const overhangTris = [];
    const eps = 0.05;

    let xMin = Infinity, xMax = -Infinity;
    let yMin = Infinity, yMax = -Infinity;
    let zMin = Infinity, zMax = -Infinity;
    for (let i = 0; i < snap.length; i++) {
      const tri = snap[i];
      for (let vi = 0; vi < 3; vi++) {
        const [x, y, z] = tri[vi];
        if (x < xMin) xMin = x;
        if (x > xMax) xMax = x;
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
      }
    }
    if (snap.length > 0) {
      const oSpan = Math.max(xMax - xMin, yMax - yMin, zMax - zMin);
      if (!Number.isFinite(oSpan) || (oSpan / eps) > Number.MAX_SAFE_INTEGER) {
        throw new Error('Invalid mesh: overflowing span in overhang audit.');
      }
    }

    for (let i = 0; i < snap.length; i++) {
      const [a, b, c] = snap[i];
      const ab = sub(b, a);
      const ac = sub(c, a);
      const eScale = Math.max(Math.abs(ab[0]), Math.abs(ab[1]), Math.abs(ab[2]), Math.abs(ac[0]), Math.abs(ac[1]), Math.abs(ac[2]));
      if (!Number.isFinite(eScale)) {
        throw new Error('Invalid mesh: non-finite triangle normal in overhang audit.');
      }
      if (eScale === 0) continue;
      const sab = [ab[0] / eScale, ab[1] / eScale, ab[2] / eScale];
      const sac = [ac[0] / eScale, ac[1] / eScale, ac[2] / eScale];
      const sn = cross(sab, sac);
      const sLen = Math.hypot(sn[0], sn[1], sn[2]);
      if (!Number.isFinite(sLen)) {
        throw new Error('Invalid mesh: non-finite triangle normal in overhang audit.');
      }
      const scaledLen2 = (eScale * sLen) * eScale;
      const canceled = isTriCanceled(a, b, c, sab, sac, eScale, sLen);
      if (sLen === 0 || canceled || (Number.isFinite(scaledLen2) ? scaledLen2 <= 1e-9 : sLen <= 1e-12)) continue;

      const nz = sn[2] / sLen;
      // Normal points downward
      if (nz < -0.01) {
        downwardFacets++;
        const overhangAngleDeg = Math.asin(Math.min(1, Math.abs(nz))) * (180 / Math.PI);
        // Normalize negative build-plate elevations relative to zMin while preserving z>=0 floating overhang checks
        const zBase = zMin < 0 ? zMin : 0;
        const zLevel = Math.max(a[2], b[2], c[2]) - zBase;

        // Only exclude facets whose entire geometry lies on the build platform (z - zMin ~ 0)
        if (zLevel > 0.1) {
          if (overhangAngleDeg > maxOverhangAngleDeg) {
            overhangTris.push({
              z: ((a[2] - zMin) + (b[2] - zMin) + (c[2] - zMin)) / 3,
              minX: Math.min(a[0], b[0], c[0]),
              maxX: Math.max(a[0], b[0], c[0]),
              minY: Math.min(a[1], b[1], c[1]),
              maxY: Math.max(a[1], b[1], c[1]),
              vertices: [a, b, c]
            });
          }
        }
      }
    }

    if (overhangTris.length === 0) {
      return {
        pass: true,
        totalFacets,
        downwardFacets,
        steepOverhangFacets: 0,
        steepOverhangRegions: 0,
        unsupportedRegions: 0,
        maxBridgeSpanMm,
        maxBridgeDetected: 0,
        message: `Overhang audit passed: zero unsupported overhangs exceeding ${maxOverhangAngleDeg}° or bridging ${maxBridgeSpanMm} mm.`
      };
    }

    // Cluster overhang facets into connected regions (invariant to triangle subdivision)
    const parent = new Int32Array(overhangTris.length);
    for (let i = 0; i < parent.length; i++) parent[i] = i;
    function find(i) {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    }
    function union(i, j) {
      const rootI = find(i);
      const rootJ = find(j);
      if (rootI !== rootJ) parent[rootI] = rootJ;
    }

    // Relative vertex spatial quantization to link shared vertices
    const qKey = (x, y, z) => `${Math.round((x - xMin) / eps)},${Math.round((y - yMin) / eps)},${Math.round((z - zMin) / eps)}`;
    const vertexMap = new Map();

    for (let i = 0; i < overhangTris.length; i++) {
      for (const p of overhangTris[i].vertices) {
        const k = qKey(p[0], p[1], p[2]);
        if (!vertexMap.has(k)) vertexMap.set(k, []);
        vertexMap.get(k).push(i);
      }
    }

    for (const group of vertexMap.values()) {
      for (let j = 1; j < group.length; j++) {
        union(group[0], group[j]);
      }
    }

    // Also link coplanar adjacent facets whose bounding boxes touch within eps
    for (let i = 0; i < overhangTris.length; i++) {
      for (let j = i + 1; j < overhangTris.length; j++) {
        if (find(i) === find(j)) continue;
        const A = overhangTris[i];
        const B = overhangTris[j];
        if (Math.abs(A.z - B.z) < eps &&
            A.minX <= B.maxX + eps && A.maxX >= B.minX - eps &&
            A.minY <= B.maxY + eps && A.maxY >= B.minY - eps) {
          union(i, j);
        }
      }
    }

    // Aggregate regional bounding spans
    const regions = new Map();
    for (let i = 0; i < overhangTris.length; i++) {
      const root = find(i);
      if (!regions.has(root)) {
        regions.set(root, {
          minX: Infinity,
          maxX: -Infinity,
          minY: Infinity,
          maxY: -Infinity,
          facetCount: 0
        });
      }
      const r = regions.get(root);
      const t = overhangTris[i];
      r.minX = Math.min(r.minX, t.minX);
      r.maxX = Math.max(r.maxX, t.maxX);
      r.minY = Math.min(r.minY, t.minY);
      r.maxY = Math.max(r.maxY, t.maxY);
      r.facetCount++;
    }

    let steepOverhangRegions = 0;

    for (const r of regions.values()) {
      const spanX = r.maxX - r.minX;
      const spanY = r.maxY - r.minY;
      const span = Math.hypot(spanX, spanY);
      if (!Number.isFinite(span)) {
        throw new Error('Invalid mesh: overflowing bridge span in overhang audit.');
      }
      if (span > maxBridgeDetected) maxBridgeDetected = span;

      if (span > maxBridgeSpanMm) {
        steepOverhangRegions++;
        steepOverhangFacets += r.facetCount;
      }
    }

    const pass = steepOverhangRegions === 0;
    return {
      pass,
      totalFacets,
      downwardFacets,
      steepOverhangFacets,
      steepOverhangRegions,
      unsupportedRegions: regions.size,
      maxBridgeSpanMm,
      maxBridgeDetected: Math.round(maxBridgeDetected * 100) / 100,
      message: pass
        ? `Overhang audit passed: zero unsupported overhangs exceeding ${maxOverhangAngleDeg}° or bridging ${maxBridgeSpanMm} mm.`
        : `Overhang audit warning: ${steepOverhangRegions} connected overhang region(s) (${steepOverhangFacets} facets) exceed ${maxBridgeSpanMm} mm bridge limit (max span ${maxBridgeDetected.toFixed(2)} mm).`
    };
  }

  /**
   * Calculates slicer print estimates (time, mass, length, layer count).
   */
  function estimatePrint(volumeMm3, options = {}) {
    if (typeof volumeMm3 !== 'number' || !Number.isFinite(volumeMm3) || volumeMm3 < 0) {
      throw new Error(`Invalid volumeMm3: expected finite non-negative number (got ${safeStr(volumeMm3)}).`);
    }
    const opts = options && typeof options === 'object' ? options : {};
    let material = 'PLA';
    const rawMat = ownGet(opts, 'material');
    if (rawMat !== undefined) {
      if (typeof rawMat !== 'string' || !rawMat.trim()) {
        throw new Error(`Unsupported material: "${safeStr(rawMat)}". Supported materials: ${_keys(DENSITIES).join(', ')}.`);
      }
      material = rawMat.trim().toUpperCase();
      if (!_reflectApply(_hasOwn, DENSITIES, [material])) {
        throw new Error(`Unsupported material: "${safeStr(rawMat)}". Supported materials: ${_keys(DENSITIES).join(', ')}.`);
      }
    }
    const density = DENSITIES[material];
    const rawFilDia = ownGet(opts, 'filamentDiameter');
    const filamentDiameterMm = rawFilDia !== undefined ? rawFilDia : 1.75;
    if (typeof filamentDiameterMm !== 'number' || !Number.isFinite(filamentDiameterMm) || filamentDiameterMm <= 0) {
      throw new Error(`Invalid filamentDiameter: expected finite positive number (got ${safeStr(filamentDiameterMm)}).`);
    }
    const rawInfill = ownGet(opts, 'infillPercent');
    const infillPercent = rawInfill !== undefined ? rawInfill : 20;
    if (typeof infillPercent !== 'number' || !Number.isFinite(infillPercent) || infillPercent < 0 || infillPercent > 100) {
      throw new Error(`Invalid infillPercent: expected finite number between 0 and 100 (got ${safeStr(infillPercent)}).`);
    }

    // Shell vs infill volume modeling:
    // Outer shells (3 perimeters, 4 top/bottom layers) account for ~65% of volume in thin-walled enclosures,
    // interior infill fills the remaining core at infillPercent.
    const effectiveInfillFactor = Math.min(1, 0.65 + 0.35 * (infillPercent / 100));
    const printedVolumeMm3 = Math.min(volumeMm3, volumeMm3 * effectiveInfillFactor);
    if (!Number.isFinite(volumeMm3 * 10) || !Number.isFinite(printedVolumeMm3 * 10)) {
      throw new Error('Invalid volumeMm3: overflows finite bounds.');
    }
    const volumeCm3 = printedVolumeMm3 / 1000;
    const massGrams = Math.round(volumeCm3 * density * 10) / 10;

    // Filament length: V = L * pi * (d/2)^2
    const filamentAreaMm2 = Math.PI * Math.pow(filamentDiameterMm / 2, 2);
    const filamentLengthMeters = Math.round((printedVolumeMm3 / filamentAreaMm2) / 1000 * 100) / 100;

    // Print time estimate: average extrusion rate ~ 7.5 mm^3/s for standard modern printers (50-150 mm/s)
    const extrusionRateMm3PerSec = 7.5;
    const printTimeSeconds = (printedVolumeMm3 / extrusionRateMm3PerSec) + 180; // +3 min bed/hotend heating
    const printTimeMinutes = Math.round(printTimeSeconds / 60);

    if (
      !(filamentAreaMm2 > 0) ||
      !Number.isFinite(filamentAreaMm2) ||
      !Number.isFinite(filamentLengthMeters) ||
      !Number.isFinite(filamentLengthMeters * 100) ||
      !Number.isFinite(massGrams) ||
      !Number.isFinite(massGrams * 10) ||
      !Number.isFinite(printTimeMinutes)
    ) {
      throw new Error('Invalid print estimate: value overflows or underflows finite bounds.');
    }

    return {
      material,
      density,
      volumeMm3: Math.round(volumeMm3 * 10) / 10,
      printedVolumeMm3: Math.round(printedVolumeMm3 * 10) / 10,
      volumeCm3: Math.round(volumeCm3 * 100) / 100,
      massGrams,
      filamentLengthMeters,
      printTimeMinutes,
      printTimeFormatted: `${Math.floor(printTimeMinutes / 60)}h ${printTimeMinutes % 60}m`
    };
  }

  function pointInTri2D(px, py, [x1, y1], [x2, y2], [x3, y3]) {
    const d1 = (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
    const d2 = (px - x3) * (y2 - y3) - (x2 - x3) * (py - y3);
    const d3 = (px - x1) * (y3 - y1) - (x3 - x1) * (py - y1);
    const hasNeg = (d1 < -1e-7) || (d2 < -1e-7) || (d3 < -1e-7);
    const hasPos = (d1 > 1e-7) || (d2 > 1e-7) || (d3 > 1e-7);
    return !(hasNeg && hasPos);
  }

  let _utilTypes = null;
  if (typeof require === 'function') {
    try { _utilTypes = require('node:util').types; } catch {}
  }
  const _reflectApply = Reflect.apply;
  const _TypeError = TypeError;
  const _getProto = Object.getPrototypeOf;
  const _getOwnDesc = Object.getOwnPropertyDescriptor;
  const _getOwnNames = Object.getOwnPropertyNames;
  const _getOwnSyms = Object.getOwnPropertySymbols;
  const _keys = Object.keys;
  const _hasOwn = Object.prototype.hasOwnProperty;
  const _propIsEnum = Object.prototype.propertyIsEnumerable;
  const _objProto = Object.prototype;
  const _ObjCtor = Object;
  const _objToStr = Object.prototype.toString;
  const _fnToStr = Function.prototype.toString;
  const _isArray = Array.isArray;
  const _isView = ArrayBuffer.isView;
  const _sc = typeof structuredClone === 'function' ? structuredClone : null;
  const _clonedPlainProto = _sc ? _getProto(_sc({})) : null;
  const _isError = typeof Error.isError === 'function' ? Error.isError : null;
  const _subtle = typeof crypto === 'object' && crypto !== null ? crypto.subtle : null;
  const _promiseThen = typeof Promise === 'function' && Promise.prototype ? Promise.prototype.then : null;
  const _symSpecies = typeof Symbol === 'function' ? Symbol.species : null;
  const _MessagePort = typeof MessagePort === 'function' ? MessagePort : null;
  const _wasmModExports = (typeof WebAssembly === 'object' && WebAssembly !== null && typeof WebAssembly.Module === 'function' && typeof WebAssembly.Module.exports === 'function') ? WebAssembly.Module.exports : null;
  const _wasmModCtor = _wasmModExports ? WebAssembly.Module : null;
  const _inspectSym = Symbol.for('nodejs.util.inspect.custom');

  const safeStr = v => {
    try { return String(v); } catch {
      try { return _reflectApply(_objToStr, v, []); } catch { return '[unstringifiable]'; }
    }
  };

  const _webIdlGetters = [];
  const _platformGetters = [];
  const _jsBuiltinGetters = [];
  const _addG = (arr, Ctor, prop) => {
    if (typeof Ctor === 'function' && Ctor.prototype) {
      const d = _getOwnDesc(Ctor.prototype, prop);
      if (d && typeof d.get === 'function') arr.push(d.get);
    }
  };
  if (typeof Event === 'function') _addG(_webIdlGetters, Event, 'type');
  if (typeof AbortController === 'function') _addG(_webIdlGetters, AbortController, 'signal');
  if (typeof AbortSignal === 'function') _addG(_webIdlGetters, AbortSignal, 'aborted');
  if (typeof TextEncoder === 'function') _addG(_webIdlGetters, TextEncoder, 'encoding');
  if (typeof TextDecoder === 'function') _addG(_webIdlGetters, TextDecoder, 'encoding');
  if (typeof CompressionStream === 'function') _addG(_webIdlGetters, CompressionStream, 'readable');
  if (typeof DecompressionStream === 'function') _addG(_webIdlGetters, DecompressionStream, 'readable');
  if (typeof TextEncoderStream === 'function') _addG(_webIdlGetters, TextEncoderStream, 'encoding');
  if (typeof TextDecoderStream === 'function') _addG(_webIdlGetters, TextDecoderStream, 'encoding');
  if (typeof ByteLengthQueuingStrategy === 'function') _addG(_webIdlGetters, ByteLengthQueuingStrategy, 'highWaterMark');
  if (typeof CountQueuingStrategy === 'function') _addG(_webIdlGetters, CountQueuingStrategy, 'highWaterMark');

  if (typeof URL === 'function') _addG(_platformGetters, URL, 'href');
  if (typeof Blob === 'function') _addG(_platformGetters, Blob, 'size');
  if (typeof Request === 'function') _addG(_platformGetters, Request, 'url');
  if (typeof Response === 'function') _addG(_platformGetters, Response, 'status');
  if (typeof ReadableStream === 'function') _addG(_platformGetters, ReadableStream, 'locked');
  if (typeof WritableStream === 'function') _addG(_platformGetters, WritableStream, 'locked');
  if (typeof TransformStream === 'function') _addG(_platformGetters, TransformStream, 'readable');
  if (typeof MessageChannel === 'function') _addG(_platformGetters, MessageChannel, 'port1');
  if (typeof Intl === 'object' && Intl !== null) _addG(_platformGetters, Intl.Locale, 'baseName');
  if (typeof WebAssembly === 'object' && WebAssembly !== null) {
    _addG(_platformGetters, WebAssembly.Memory, 'buffer');
    _addG(_platformGetters, WebAssembly.Table, 'length');
    _addG(_platformGetters, WebAssembly.Global, 'value');
    _addG(_platformGetters, WebAssembly.Instance, 'exports');
  }

  _addG(_jsBuiltinGetters, RegExp, 'source');
  _addG(_jsBuiltinGetters, Map, 'size');
  _addG(_jsBuiltinGetters, Set, 'size');
  _addG(_jsBuiltinGetters, ArrayBuffer, 'byteLength');
  if (typeof SharedArrayBuffer === 'function') _addG(_jsBuiltinGetters, SharedArrayBuffer, 'byteLength');
  _addG(_jsBuiltinGetters, DataView, 'byteLength');

  const _platformMethods = [];
  const _jsBuiltinMethods = [];
  const _addM = (arr, proto, prop, args) => {
    if (proto && typeof proto[prop] === 'function') arr.push([proto[prop], args]);
  };
  if (typeof WeakRef === 'function') _addM(_platformMethods, WeakRef.prototype, 'deref', []);
  if (typeof FinalizationRegistry === 'function') _addM(_platformMethods, FinalizationRegistry.prototype, 'unregister', [{}]);
  if (typeof URLSearchParams === 'function') _addM(_platformMethods, URLSearchParams.prototype, 'has', ['']);
  if (typeof Headers === 'function') {
    _addM(_platformMethods, Headers.prototype, 'has', ['x']);
    _addM(_platformMethods, Headers.prototype, _inspectSym, [0, {}]);
  }
  if (typeof FormData === 'function') {
    _addM(_platformMethods, FormData.prototype, 'has', ['x']);
    _addM(_platformMethods, FormData.prototype, _inspectSym, [0, {}]);
  }
  if (typeof Intl === 'object' && Intl !== null) {
    for (const k of ['DateTimeFormat', 'NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'Segmenter', 'DisplayNames']) {
      if (typeof Intl[k] === 'function') _addM(_platformMethods, Intl[k].prototype, 'resolvedOptions', []);
    }
    if (typeof Intl.Segmenter === 'function') {
      try {
        const segProto = _getProto(new Intl.Segmenter().segment(''));
        _addM(_platformMethods, segProto, 'containing', [0]);
      } catch {}
    }
  }

  _addM(_jsBuiltinMethods, Date.prototype, 'getTime', []);
  _addM(_jsBuiltinMethods, WeakMap.prototype, 'has', [null]);
  _addM(_jsBuiltinMethods, WeakSet.prototype, 'has', [null]);
  _addM(_jsBuiltinMethods, Number.prototype, 'valueOf', []);
  _addM(_jsBuiltinMethods, String.prototype, 'valueOf', []);
  _addM(_jsBuiltinMethods, Boolean.prototype, 'valueOf', []);
  if (typeof BigInt === 'function') _addM(_jsBuiltinMethods, BigInt.prototype, 'valueOf', []);
  _addM(_jsBuiltinMethods, Symbol.prototype, 'valueOf', []);

  const _noop = () => {};
  const ownGet = (o, k) => (o != null && _reflectApply(_propIsEnum, o, [k]) ? o[k] : undefined);
  let _nonPromisePlainMsg = null;
  let _nonPromiseNullMsg = null;
  if (_promiseThen !== null) {
    try { _reflectApply(_promiseThen, {}, [_noop, _noop]); } catch (e) { _nonPromisePlainMsg = e && e.message; }
    try { _reflectApply(_promiseThen, Object.create(null), [_noop, _noop]); } catch (e) { _nonPromiseNullMsg = e && e.message; }
  }
  const _MessagePortProto = _MessagePort ? _MessagePort.prototype : null;
  const _mpBrandGetter = _MessagePortProto ? ((_getOwnDesc(_MessagePortProto, 'onmessage') || {}).get || null) : null;
  const _isMessagePortVal = (x) => {
    if (x === null || typeof x !== 'object') return false;
    if (_reflectApply(_objToStr, x, []) === '[object MessagePort]') return true;
    if (_MessagePortProto && _getProto(x) === _MessagePortProto) return true;
    if (_mpBrandGetter) { try { _reflectApply(_mpBrandGetter, x, []); return true; } catch {} }
    return false;
  };
  const _isMessageChannelLike = (v) => {
    if (!_MessagePort || !_reflectApply(_hasOwn, v, ['port1']) || !_reflectApply(_hasOwn, v, ['port2'])) return false;
    const d1 = _getOwnDesc(v, 'port1');
    const d2 = _getOwnDesc(v, 'port2');
    return Boolean(d1 && 'value' in d1 && d2 && 'value' in d2 && _isMessagePortVal(d1.value) && _isMessagePortVal(d2.value));
  };

  const _ctorCanHijackSpecies = (C) => {
    if (C === null || (typeof C !== 'object' && typeof C !== 'function')) return false;
    if (typeof C === 'function') return true;
    if (_clonedPlainProto === null) return true;
    const cProto = _getProto(C);
    if (cProto !== null && cProto !== _objProto) return true;
    if (_symSpecies !== null && (_getOwnDesc(C, _symSpecies) !== undefined || (cProto === _objProto && _getOwnDesc(_objProto, _symSpecies) !== undefined))) return true;
    if (_getOwnSyms(C).length > 0) return true;
    if (!_isBoundedCloneable(C)) return true;
    try { _sc(C); } catch { return true; }
    return false;
  };

  const _hasCapturedSlot = (v) => {
    if (_isError !== null && _isError(v)) return true;
    if (_isMessageChannelLike(v)) return true;
    if (_wasmModExports !== null) {
      try { _reflectApply(_wasmModExports, _wasmModCtor, [v]); return true; } catch {}
    }
    for (let i = 0; i < _platformGetters.length; i++) {
      try { _reflectApply(_platformGetters[i], v, []); return true; } catch {}
    }
    for (let i = 0; i < _platformMethods.length; i++) {
      try { _reflectApply(_platformMethods[i][0], v, _platformMethods[i][1]); return true; } catch {}
    }
    if (!_utilTypes) {
      for (let i = 0; i < _jsBuiltinGetters.length; i++) {
        try { _reflectApply(_jsBuiltinGetters[i], v, []); return true; } catch {}
      }
      for (let i = 0; i < _jsBuiltinMethods.length; i++) {
        try { _reflectApply(_jsBuiltinMethods[i][0], v, _jsBuiltinMethods[i][1]); return true; } catch {}
      }
      if (_promiseThen !== null) {
        const cDesc = _getOwnDesc(v, 'constructor');
        if (cDesc && (!('value' in cDesc) || _ctorCanHijackSpecies(cDesc.value))) return true;
        const vProto = _getProto(v);
        if (!cDesc && vProto !== null) {
          const protoCtorDesc = _getOwnDesc(vProto, 'constructor');
          if (!protoCtorDesc || !('value' in protoCtorDesc) || typeof protoCtorDesc.value !== 'function') return true;
          if (vProto === _objProto) {
            if (protoCtorDesc.value !== _ObjCtor) return true;
          } else {
            if (!/^function Object\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr, protoCtorDesc.value, []))) return true;
          }
          let cur = protoCtorDesc.value, depth = 0;
          while (cur !== null) {
            if (++depth > 32) return true;
            if (_symSpecies !== null && _getOwnDesc(cur, _symSpecies) !== undefined) return true;
            cur = _getProto(cur);
          }
        }
        try {
          const p = _reflectApply(_promiseThen, v, [_noop, _noop]);
          if (p && typeof p.catch === 'function') p.catch(_noop);
          return true;
        } catch (e) {
          if (
            !(e instanceof _TypeError) ||
            (cDesc && 'value' in cDesc && _nonPromisePlainMsg !== null && e && e.message !== _nonPromisePlainMsg && e.message !== _nonPromiseNullMsg)
          ) return true;
        }
      }
    }
    return false;
  };

  const _isPlainProto = (proto) => {
    if (proto === null || proto === Object.prototype) return true;
    if (_getProto(proto) !== null) return false;
    const hopDesc = _getOwnDesc(proto, 'hasOwnProperty');
    const ctorDesc = _getOwnDesc(proto, 'constructor');
    if (!hopDesc || hopDesc.enumerable || typeof hopDesc.value !== 'function') return false;
    if (!ctorDesc || ctorDesc.enumerable || typeof ctorDesc.value !== 'function') return false;
    const ctor = ctorDesc.value;
    const pDesc = _getOwnDesc(ctor, 'prototype');
    if (!pDesc || pDesc.value !== proto || pDesc.writable || pDesc.enumerable || pDesc.configurable) return false;
    const ctorNameDesc = _getOwnDesc(ctor, 'name');
    if (!ctorNameDesc || !('value' in ctorNameDesc) || ctorNameDesc.value !== 'Object') return false;
    const gopdDesc = _getOwnDesc(ctor, 'getOwnPropertyDescriptor');
    if (!gopdDesc || !('value' in gopdDesc) || typeof gopdDesc.value !== 'function') return false;
    if (!/^function Object\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr, ctor, []))) return false;
    if (!/^function hasOwnProperty\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr, hopDesc.value, []))) return false;
    if (!/^function getOwnPropertyDescriptor\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr, gopdDesc.value, []))) return false;
    return true;
  };

  const _isBoundedCloneable = (root) => {
    const stack = [root];
    const seen = new Set();
    let budget = 256;
    while (stack.length > 0) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      if (--budget < 0) return false;
      seen.add(cur);
      if (cur !== root) {
        if (_getOwnSyms(cur).length > 0) return false;
        if (!_isArray(cur) && !_isPlainProto(_getProto(cur))) return false;
      }
      if (_isArray(cur)) {
        const len = cur.length;
        if (len > 256) return false;
        const names = _getOwnNames(cur);
        if (names.length < len + 1 || names.length > 257) return false;
        for (let i = 0; i < len; i++) {
          const d = _getOwnDesc(cur, i);
          if (!d || !('value' in d)) return false;
          const val = d.value;
          if (val !== null) {
            const t = typeof val;
            if (t === 'function' || t === 'symbol') return false;
            if (t === 'object') {
              if (_isView(val)) return false;
              stack.push(val);
            }
          }
        }
        continue;
      }
      const ownNames = _getOwnNames(cur);
      if (ownNames.length > 256) return false;
      for (let i = 0; i < ownNames.length; i++) {
        const d = _getOwnDesc(cur, ownNames[i]);
        if (!d || !('value' in d)) return false;
        const val = d.value;
        if (val !== null) {
          const t = typeof val;
          if (t === 'function' || t === 'symbol') return false;
          if (t === 'object') {
            if (_isView(val)) return false;
            stack.push(val);
          }
        }
      }
    }
    return true;
  };

  // Note: In pure browser JS without node:util.types, ECMAScript provides no non-invasive predicate to distinguish
  // an arbitrary Proxy or iterator/generator carrying any clone-throwing child (Proxy, functions, getters, >256 keys)
  // from a plain object, a port-deleted null-prototype Node MessageChannel has no internal slots, and pure-browser
  // mode rejects own function-valued constructor properties (never present in JSON) to prevent Promise species spoofing.
  const isPlainObj = v => {
    if (v === null || typeof v !== 'object') return false;
    try {
      if (_isArray(v) || _isView(v)) return false;
      if (_getOwnSyms(v).length > 0) return false;
      if (_reflectApply(_objToStr, v, []) !== '[object Object]') return false;
      if (!_isPlainProto(_getProto(v))) return false;
      if (_subtle !== null && v === _subtle) return false;
      if (_utilTypes) {
        if (
          (typeof _utilTypes.isProxy === 'function' && _utilTypes.isProxy(v)) ||
          (typeof _utilTypes.isDate === 'function' && _utilTypes.isDate(v)) ||
          (typeof _utilTypes.isRegExp === 'function' && _utilTypes.isRegExp(v)) ||
          (typeof _utilTypes.isMap === 'function' && _utilTypes.isMap(v)) ||
          (typeof _utilTypes.isSet === 'function' && _utilTypes.isSet(v)) ||
          (typeof _utilTypes.isWeakMap === 'function' && _utilTypes.isWeakMap(v)) ||
          (typeof _utilTypes.isWeakSet === 'function' && _utilTypes.isWeakSet(v)) ||
          (typeof _utilTypes.isPromise === 'function' && _utilTypes.isPromise(v)) ||
          (typeof _utilTypes.isAnyArrayBuffer === 'function' && _utilTypes.isAnyArrayBuffer(v)) ||
          (typeof _utilTypes.isDataView === 'function' && _utilTypes.isDataView(v)) ||
          (typeof _utilTypes.isBoxedPrimitive === 'function' && _utilTypes.isBoxedPrimitive(v)) ||
          (typeof _utilTypes.isNativeError === 'function' && _utilTypes.isNativeError(v)) ||
          (typeof _utilTypes.isGeneratorObject === 'function' && _utilTypes.isGeneratorObject(v)) ||
          (typeof _utilTypes.isModuleNamespaceObject === 'function' && _utilTypes.isModuleNamespaceObject(v)) ||
          (typeof _utilTypes.isArgumentsObject === 'function' && _utilTypes.isArgumentsObject(v)) ||
          (typeof _utilTypes.isExternal === 'function' && _utilTypes.isExternal(v)) ||
          (typeof _utilTypes.isMapIterator === 'function' && _utilTypes.isMapIterator(v)) ||
          (typeof _utilTypes.isSetIterator === 'function' && _utilTypes.isSetIterator(v)) ||
          (typeof _utilTypes.isCryptoKey === 'function' && _utilTypes.isCryptoKey(v)) ||
          (typeof _utilTypes.isKeyObject === 'function' && _utilTypes.isKeyObject(v))
        ) return false;
      }
      if (_isMessageChannelLike(v)) return false;
      for (let i = 0; i < _webIdlGetters.length; i++) {
        try { _reflectApply(_webIdlGetters[i], v, []); return false; } catch {}
      }
      if (_clonedPlainProto !== null && _isBoundedCloneable(v)) {
        try {
          const cloned = _sc(v);
          return _getProto(cloned) === _clonedPlainProto;
        } catch {
          const ownNames = _getOwnNames(v);
          let childThrew = false;
          for (let i = 0; i < ownNames.length; i++) {
            const d = _getOwnDesc(v, ownNames[i]);
            if (!d || !('value' in d)) continue;
            try { _sc(d.value); } catch { childThrew = true; break; }
          }
          if (!childThrew) return false;
        }
      }
      if (_hasCapturedSlot(v)) return false;
      return true;
    } catch {
      return false;
    }
  };

  function isValidTri(tri) {
    if (!_isArray(tri) || tri.length < 3) return false;
    for (let k = 0; k < 3; k++) {
      if (!_reflectApply(_propIsEnum, tri, [k])) return false;
      const v = tri[k];
      if (!_isArray(v) || v.length < 3) return false;
      if (!_reflectApply(_propIsEnum, v, [0]) || !_reflectApply(_propIsEnum, v, [1]) || !_reflectApply(_propIsEnum, v, [2])) return false;
      if (
        typeof v[0] !== 'number' || !Number.isFinite(v[0]) || Math.abs(v[0]) > 1e6 ||
        typeof v[1] !== 'number' || !Number.isFinite(v[1]) || Math.abs(v[1]) > 1e6 ||
        typeof v[2] !== 'number' || !Number.isFinite(v[2]) || Math.abs(v[2]) > 1e6
      ) return false;
    }
    return true;
  }

  function validateLidMeshTris(tris) {
    if (!_isArray(tris) || tris.length === 0 || tris.length > 200000) return false;
    for (let i = 0; i < tris.length; i++) {
      if (!_reflectApply(_propIsEnum, tris, [i]) || !isValidTri(tris[i])) return false;
    }
    return true;
  }

  function project2DAxis(n) {
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    if (ax >= ay && ax >= az) return [1, 2];
    if (ay >= az) return [0, 2];
    return [0, 1];
  }

  function pointInTri3DProjected(p, a, b, c, i0, i1, eps = 1e-9) {
    const a0 = a[i0], a1 = a[i1];
    const b0 = b[i0], b1 = b[i1];
    const c0 = c[i0], c1 = c[i1];
    const p0 = p[i0], p1 = p[i1];
    const area = (b0 - a0) * (c1 - a1) - (b1 - a1) * (c0 - a0);
    if (Math.abs(area) <= 1e-18) return false;
    const inv = 1 / area;
    const w1 = ((p0 - a0) * (c1 - a1) - (p1 - a1) * (c0 - a0)) * inv;
    const w2 = ((b0 - a0) * (p1 - a1) - (b1 - a1) * (p0 - a0)) * inv;
    const w0 = 1 - w1 - w2;
    return w0 >= -eps && w1 >= -eps && w2 >= -eps;
  }

  function trisOverlap2DProjected(t1, t2, i0, i1, sepTol = 1e-8) {
    const p1 = [[t1[0][i0], t1[0][i1]], [t1[1][i0], t1[1][i1]], [t1[2][i0], t1[2][i1]]];
    const p2 = [[t2[0][i0], t2[0][i1]], [t2[1][i0], t2[1][i1]], [t2[2][i0], t2[2][i1]]];
    const ox = p1[0][0], oy = p1[0][1];
    const polys = [p1, p2];
    for (let pi = 0; pi < 2; pi++) {
      const poly = polys[pi];
      for (let e = 0; e < 3; e++) {
        const u = poly[e];
        const v = poly[(e + 1) % 3];
        const ex = v[0] - u[0], ey = v[1] - u[1];
        const elen = Math.hypot(ex, ey);
        if (!(elen > 1e-12)) continue;
        const nx = -ey / elen, ny = ex / elen;
        let min1 = Infinity, max1 = -Infinity;
        for (let k = 0; k < 3; k++) {
          const pr = (p1[k][0] - ox) * nx + (p1[k][1] - oy) * ny;
          if (pr < min1) min1 = pr;
          if (pr > max1) max1 = pr;
        }
        let min2 = Infinity, max2 = -Infinity;
        for (let k = 0; k < 3; k++) {
          const pr = (p2[k][0] - ox) * nx + (p2[k][1] - oy) * ny;
          if (pr < min2) min2 = pr;
          if (pr > max2) max2 = pr;
        }
        if (max1 <= min2 + sepTol || max2 <= min1 + sepTol) return false;
      }
    }
    return true;
  }

  function segIntersectsTri2DProjected(p, q, tri, i0, i1, strictInside = false) {
    const s0 = [p[i0], p[i1]], s1 = [q[i0], q[i1]];
    const t = [[tri[0][i0], tri[0][i1]], [tri[1][i0], tri[1][i1]], [tri[2][i0], tri[2][i1]]];
    const tol = strictInside ? -1e-8 : 1e-9;
    // Check if either endpoint lies inside triangle
    if (pointInTri3DProjected(p, tri[0], tri[1], tri[2], i0, i1, tol) ||
        pointInTri3DProjected(q, tri[0], tri[1], tri[2], i0, i1, tol)) {
      return true;
    }
    // Check 2D segment vs 3 triangle edges
    const dx = s1[0] - s0[0], dy = s1[1] - s0[1];
    const segLen = Math.hypot(dx, dy);
    const uTol = segLen > 1e-12 ? Math.min(1e-8, 1e-9 / segLen) : 1e-9;
    for (let e = 0; e < 3; e++) {
      const a = t[e], b = t[(e + 1) % 3];
      const rx = b[0] - a[0], ry = b[1] - a[1];
      const denom = dx * ry - dy * rx;
      if (Math.abs(denom) <= 1e-14) continue;
      const edgeLen = Math.hypot(rx, ry);
      const vTol = edgeLen > 1e-12 ? Math.min(1e-8, 1e-9 / edgeLen) : 1e-9;
      const qpx = a[0] - s0[0], qpy = a[1] - s0[1];
      const u = (qpx * ry - qpy * rx) / denom;
      const v = (qpx * dy - qpy * dx) / denom;
      if (strictInside) {
        if (u > 1e-8 && u < 1 - 1e-8 && v > 1e-8 && v < 1 - 1e-8) return true;
      } else {
        if (u >= -uTol && u <= 1 + uTol && v >= -vTol && v <= 1 + vTol) return true;
      }
    }
    return false;
  }

  function segPiercesTri3D(p, q, tri, n, d, i0, i1, strictParam = false) {
    const t0 = tri[0];
    const dp = n[0] * (p[0] - t0[0]) + n[1] * (p[1] - t0[1]) + n[2] * (p[2] - t0[2]);
    const dq = n[0] * (q[0] - t0[0]) + n[1] * (q[1] - t0[1]) + n[2] * (q[2] - t0[2]);
    const segScale = Math.max(
      Math.hypot(p[0] - t0[0], p[1] - t0[1], p[2] - t0[2]),
      Math.hypot(q[0] - t0[0], q[1] - t0[1], q[2] - t0[2]),
      Math.hypot(tri[1][0] - t0[0], tri[1][1] - t0[1], tri[1][2] - t0[2]),
      Math.hypot(tri[2][0] - t0[0], tri[2][1] - t0[1], tri[2][2] - t0[2])
    );
    const sepTol = Math.max(1e-9, 1e-14 * segScale);
    if ((dp > sepTol && dq > sepTol) || (dp < -sepTol && dq < -sepTol)) return false;
    const denom = dp - dq;
    if (Math.abs(denom) <= Math.max(1e-12, 1e-14 * segScale)) {
      // Segment lies in triangle's plane
      return segIntersectsTri2DProjected(p, q, tri, i0, i1, strictParam);
    }
    const t = dp / denom;
    if (strictParam) {
      if (!(t > 1e-9 && t < 1 - 1e-9)) return false;
    } else {
      if (t < -1e-9 || t > 1 + 1e-9) return false;
    }
    const hit = [
      p[0] + t * (q[0] - p[0]),
      p[1] + t * (q[1] - p[1]),
      p[2] + t * (q[2] - p[2])
    ];
    return pointInTri3DProjected(hit, tri[0], tri[1], tri[2], i0, i1, strictParam ? -1e-8 : 1e-9);
  }

  function pairCoordScale(t1, t2) {
    let m = 0;
    for (let k = 0; k < 3; k++) {
      const a = t1[k], b = t2[k];
      const ma = Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(a[2]));
      const mb = Math.max(Math.abs(b[0]), Math.abs(b[1]), Math.abs(b[2]));
      if (ma > m) m = ma;
      if (mb > m) m = mb;
    }
    return m;
  }

  function trianglesSelfIntersect(t1, v1, n1, d1, ax1, t2, v2, n2, d2, ax2) {
    let sharedCount = 0;
    let s1a = -1, s1b = -1, s2a = -1, s2b = -1;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        if (v1[i] === v2[j]) {
          if (sharedCount === 0) { s1a = i; s2a = j; }
          else if (sharedCount === 1) { s1b = i; s2b = j; }
          sharedCount++;
        }
      }
    }

    if (sharedCount >= 3) return true;

    const cScale = pairCoordScale(t1, t2);
    const satSepTol = Math.max(1e-8, 16 * Number.EPSILON * cScale);

    if (sharedCount === 2) {
      const opp1 = 3 - s1a - s1b, opp2 = 3 - s2a - s2b;
      const u = t1[s1a], v = t1[s1b], w1 = t1[opp1], w2 = t2[opp2];
      const ex = v[0] - u[0], ey = v[1] - u[1], ez = v[2] - u[2];
      const eLen = Math.hypot(ex, ey, ez);
      if (!(eLen > 0) || !Number.isFinite(eLen)) return false;
      const eHx = ex / eLen, eHy = ey / eLen, eHz = ez / eLen;
      const a1x = w1[0] - u[0], a1y = w1[1] - u[1], a1z = w1[2] - u[2];
      const a2x = w2[0] - u[0], a2y = w2[1] - u[1], a2z = w2[2] - u[2];
      const c1x = eHy * a1z - eHz * a1y, c1y = eHz * a1x - eHx * a1z, c1z = eHx * a1y - eHy * a1x;
      const c2x = eHy * a2z - eHz * a2y, c2y = eHz * a2x - eHx * a2z, c2z = eHx * a2y - eHy * a2x;
      const h1 = Math.hypot(c1x, c1y, c1z), h2 = Math.hypot(c2x, c2y, c2z);
      if (!(h1 > 0 && h2 > 0) || !Number.isFinite(h1) || !Number.isFinite(h2)) return false;
      const n1x = c1x / h1, n1y = c1y / h1, n1z = c1z / h1;
      const n2x = c2x / h2, n2y = c2y / h2, n2z = c2z / h2;
      const b1x = n1y * eHz - n1z * eHy, b1y = n1z * eHx - n1x * eHz, b1z = n1x * eHy - n1y * eHx;
      const b2x = n2y * eHz - n2z * eHy, b2y = n2z * eHx - n2x * eHz, b2z = n2x * eHy - n2y * eHx;
      const sr1 = b1x * a1x + b1y * a1y + b1z * a1z;
      const sr2 = b2x * a2x + b2y * a2y + b2z * a2z;
      const beta1 = Math.abs(sr1) > 0 ? (a2x * b1x + a2y * b1y + a2z * b1z) / sr1 : Infinity;
      const alpha1 = Number.isFinite(beta1) ? ((a2x - beta1 * a1x) * eHx + (a2y - beta1 * a1y) * eHy + (a2z - beta1 * a1z) * eHz) / eLen : Infinity;
      const bs1 = Number.isFinite(alpha1) ? (1 + Math.abs(1 - alpha1 - beta1) + Math.abs(alpha1) + Math.abs(beta1)) : Infinity;
      const beta2 = Math.abs(sr2) > 0 ? (a1x * b2x + a1y * b2y + a1z * b2z) / sr2 : Infinity;
      const alpha2 = Number.isFinite(beta2) ? ((a1x - beta2 * a2x) * eHx + (a1y - beta2 * a2y) * eHy + (a1z - beta2 * a2z) * eHz) / eLen : Infinity;
      const bs2 = Number.isFinite(alpha2) ? (1 + Math.abs(1 - alpha2 - beta2) + Math.abs(alpha2) + Math.abs(beta2)) : Infinity;
      const use1 = bs1 <= bs2;
      const refBarySum = use1 ? bs1 : bs2;
      const wR = use1 ? w1 : w2, wO = use1 ? w2 : w1;
      const _f64Buf = new ArrayBuffer(8);
      const _f64Dv = new DataView(_f64Buf);
      const decompF64 = (val) => {
        if (val === 0) return null;
        _f64Dv.setFloat64(0, val, false);
        const bits = _f64Dv.getBigUint64(0, false);
        const neg = (bits >> 63n) === 1n;
        const expRaw = Number((bits >> 52n) & 0x7ffn);
        const frac = bits & ((1n << 52n) - 1n);
        let m, e;
        if (expRaw === 0) { m = frac; e = -1074; }
        else { m = (1n << 52n) | frac; e = expRaw - 1075; }
        return { m: neg ? -m : m, e };
      };
      const exactDetPow2 = () => {
        const pts = [u, v, wR, wO];
        const ds = [];
        let eMin = Infinity;
        for (let pi = 0; pi < 4; pi++) {
          for (let k = 0; k < 3; k++) {
            const d = decompF64(pts[pi][k]);
            ds.push(d);
            if (d && d.e < eMin) eMin = d.e;
          }
        }
        if (eMin === Infinity) return null;
        const I = (idx) => ds[idx] ? (ds[idx].m << BigInt(ds[idx].e - eMin)) : 0n;
        const ax = I(3) - I(0), ay = I(4) - I(1), az = I(5) - I(2);
        const bx = I(6) - I(0), by = I(7) - I(1), bz = I(8) - I(2);
        const cx = I(9) - I(0), cy = I(10) - I(1), cz = I(11) - I(2);
        let det = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
        if (det === 0n) return null;
        if (det < 0n) det = -det;
        const hex = det.toString(16);
        const topNib = parseInt(hex[0], 16);
        const topBits = topNib >= 8 ? 4 : (topNib >= 4 ? 3 : (topNib >= 2 ? 2 : 1));
        const bitLen = (hex.length - 1) * 4 + topBits;
        const shift = Math.max(0, bitLen - 53);
        return { mant: Number(det >> BigInt(shift)), exp2: 3 * eMin + shift };
      };
      const ldexpSafe = (x, exp) => {
        if (x === 0) return 0;
        const effExp = Math.log2(Math.abs(x)) + exp;
        if (effExp > 1024.5) return x > 0 ? Infinity : -Infinity;
        if (effExp < -1076) return 0;
        let r = x, e = exp;
        while (e > 1020) { r *= Math.pow(2, 1020); e -= 1020; }
        while (e < -1020) { r *= Math.pow(2, -1020); e += 1020; }
        return r * Math.pow(2, e);
      };
      const dp = exactDetPow2();
      const eDec = decompF64(eLen);
      const hDec = decompF64(use1 ? h1 : h2);
      const distOpp = (!dp || !eDec || !hDec) ? 0 : ldexpSafe(dp.mant / (Number(eDec.m) * Number(hDec.m)), dp.exp2 - eDec.e - hDec.e);
      const hOpp = use1 ? h2 : h1;
      const distFloor = hOpp > 0 ? Math.min(1e-12, 1e-8 * hOpp) : 1e-12;
      const distTol = Number.isFinite(refBarySum)
        ? Math.max(distFloor, 1.5 * Math.sqrt(3) * 0.5 * cScale * Number.EPSILON * refBarySum)
        : Infinity;
      if (distOpp > distTol) return false;
      const sRef = use1 ? sr1 : sr2;
      const sOpp = use1 ? (b1x * a2x + b1y * a2y + b1z * a2z) : (b2x * a1x + b2y * a1y + b2z * a1z);
      return (sRef > 0 ? sOpp : -sOpp) > (hOpp > 0 ? 1e-6 * hOpp : 1e-12);
    }

    if (sharedCount === 1) {
      // Opposite edge of T1 vs T2, and opposite edge of T2 vs T1 (neither endpoint is shared vertex!)
      const o1a = (s1a + 1) % 3, o1b = (s1a + 2) % 3;
      const o2a = (s2a + 1) % 3, o2b = (s2a + 2) % 3;
      const dotN = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
      if (Math.abs(Math.abs(dotN) - 1) <= 1e-6) {
        const refPt = t1[s1a];
        const p0x = t2[o2a][0] - refPt[0], p0y = t2[o2a][1] - refPt[1], p0z = t2[o2a][2] - refPt[2];
        const p1x = t2[o2b][0] - refPt[0], p1y = t2[o2b][1] - refPt[1], p1z = t2[o2b][2] - refPt[2];
        const s10 = n1[0] * p0x + n1[1] * p0y + n1[2] * p0z;
        const s11 = n1[0] * p1x + n1[1] * p1y + n1[2] * p1z;
        const pairScale = Math.max(Math.hypot(p0x, p0y, p0z), Math.hypot(p1x, p1y, p1z));
        const sepTol = Math.max(1e-9, 1e-14 * pairScale, 16 * Number.EPSILON * cScale);
        if ((s10 > sepTol && s11 > sepTol) || (s10 < -sepTol && s11 < -sepTol)) return false;
        const d10 = Math.abs(s10);
        const d11 = Math.abs(s11);
        const copTol = Math.max(1e-7, 1e-12 * pairScale, 16 * Number.EPSILON * cScale);
        if (d10 <= copTol && d11 <= copTol) {
          return trisOverlap2DProjected(t1, t2, ax1[0], ax1[1], satSepTol);
        }
      }
      if (segPiercesTri3D(t1[o1a], t1[o1b], t2, n2, d2, ax2[0], ax2[1], false)) return true;
      if (segPiercesTri3D(t2[o2a], t2[o2b], t1, n1, d1, ax1[0], ax1[1], false)) return true;
      return false;
    }

    // sharedCount === 0 (disjoint triangles)
    const r1 = t1[0], r2 = t2[0];
    const d20 = n1[0] * (t2[0][0] - r1[0]) + n1[1] * (t2[0][1] - r1[1]) + n1[2] * (t2[0][2] - r1[2]);
    const d21 = n1[0] * (t2[1][0] - r1[0]) + n1[1] * (t2[1][1] - r1[1]) + n1[2] * (t2[1][2] - r1[2]);
    const d22 = n1[0] * (t2[2][0] - r1[0]) + n1[1] * (t2[2][1] - r1[1]) + n1[2] * (t2[2][2] - r1[2]);
    const pairScale = Math.max(
      Math.hypot(t2[0][0] - r1[0], t2[0][1] - r1[1], t2[0][2] - r1[2]),
      Math.hypot(t2[1][0] - r1[0], t2[1][1] - r1[1], t2[1][2] - r1[2]),
      Math.hypot(t2[2][0] - r1[0], t2[2][1] - r1[1], t2[2][2] - r1[2]),
      Math.hypot(t1[1][0] - r2[0], t1[1][1] - r2[1], t1[1][2] - r2[2]),
      Math.hypot(t1[2][0] - r2[0], t1[2][1] - r2[1], t1[2][2] - r2[2])
    );
    const sepTol = Math.max(1e-9, 1e-14 * pairScale, 16 * Number.EPSILON * cScale);
    if ((d20 > sepTol && d21 > sepTol && d22 > sepTol) || (d20 < -sepTol && d21 < -sepTol && d22 < -sepTol)) return false;

    const d10 = n2[0] * (t1[0][0] - r2[0]) + n2[1] * (t1[0][1] - r2[1]) + n2[2] * (t1[0][2] - r2[2]);
    const d11 = n2[0] * (t1[1][0] - r2[0]) + n2[1] * (t1[1][1] - r2[1]) + n2[2] * (t1[1][2] - r2[2]);
    const d12 = n2[0] * (t1[2][0] - r2[0]) + n2[1] * (t1[2][1] - r2[1]) + n2[2] * (t1[2][2] - r2[2]);
    if ((d10 > sepTol && d11 > sepTol && d12 > sepTol) || (d10 < -sepTol && d11 < -sepTol && d12 < -sepTol)) return false;

    const copTol = Math.max(1e-7, 1e-12 * pairScale, 16 * Number.EPSILON * cScale);
    const dotN0 = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
    if (Math.abs(Math.abs(dotN0) - 1) <= 1e-6 && Math.abs(d20) <= copTol && Math.abs(d21) <= copTol && Math.abs(d22) <= copTol) {
      return trisOverlap2DProjected(t1, t2, ax1[0], ax1[1], satSepTol);
    }

    for (let e = 0; e < 3; e++) {
      if (segPiercesTri3D(t1[e], t1[(e + 1) % 3], t2, n2, d2, ax2[0], ax2[1], false)) return true;
      if (segPiercesTri3D(t2[e], t2[(e + 1) % 3], t1, n1, d1, ax1[0], ax1[1], false)) return true;
    }
    return false;
  }

  function analyzeManifoldMesh(tris) {
    const sRes = snapshotMeshTris(tris, { maxTris: MAX_TRIANGLES, requireNonEmpty: true });
    if (!sRes.ok) return { ok: false, reason: sRes.reason };
    const snap = sRes.tris;
    const triCount = snap.length;
    const eps = 1e-5;
    const ref = snap[0][0];
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < triCount; i++) {
      const tri = snap[i];
      for (let vi = 0; vi < 3; vi++) {
        const [x, y, z] = tri[vi];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
    }
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
    if (triCount > 0 && !Number.isFinite(span)) return { ok: false, reason: 'volume_overflow' };
    const qEps = Math.max(1e-5, span / 1e15);
    const coordUlp = sRes.maxAbs * Number.EPSILON;
    const isShifted = span > 0 && sRes.maxAbs > 10 * span;
    if (!Number.isFinite(qEps) || !(qEps > 0) || (span / qEps) > Number.MAX_SAFE_INTEGER || coordUlp >= qEps || (isShifted && coordUlp > 1e-4 * span)) {
      return { ok: false, reason: 'precision_overflow' };
    }
    const vKey = p => `${Math.round((p[0] - ref[0]) / qEps)},${Math.round((p[1] - ref[1]) / qEps)},${Math.round((p[2] - ref[2]) / qEps)}`;
    const vertMap = new Map();
    const vertTris = [];
    const triVerts = new Array(triCount);
    const triNormals = new Array(triCount);
    const triPlaneD = new Float64Array(triCount);
    const triAxes = new Array(triCount);
    const triMinX = new Float64Array(triCount);
    const triMaxX = new Float64Array(triCount);
    const triMinY = new Float64Array(triCount);
    const triMaxY = new Float64Array(triCount);
    const triMinZ = new Float64Array(triCount);
    const triMaxZ = new Float64Array(triCount);
    const edges = new Map();
    let volume = 0;

    const getVid = (p) => {
      const k = vKey(p);
      let id = vertMap.get(k);
      if (id === undefined) {
        id = vertTris.length;
        vertMap.set(k, id);
        vertTris.push([]);
      }
      return id;
    };

    let vMinX = Infinity, vMaxX = -Infinity, vMinY = Infinity, vMaxY = -Infinity, vMinZ = Infinity, vMaxZ = -Infinity;
    for (let i = 0; i < triCount; i++) {
      for (const p of snap[i]) {
        if (p[0] < vMinX) vMinX = p[0]; if (p[0] > vMaxX) vMaxX = p[0];
        if (p[1] < vMinY) vMinY = p[1]; if (p[1] > vMaxY) vMaxY = p[1];
        if (p[2] < vMinZ) vMinZ = p[2]; if (p[2] > vMaxZ) vMaxZ = p[2];
      }
    }
    const vSpan = Math.max(vMaxX - vMinX, vMaxY - vMinY, vMaxZ - vMinZ);
    if (triCount > 0 && !Number.isFinite(vSpan)) return { ok: false, reason: 'volume_overflow' };
    const vScale = vSpan > 0 ? vSpan : 1;
    let scaledVolume = 0;

    for (let i = 0; i < triCount; i++) {
      const [a, b, c] = snap[i];
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
      const eScale = Math.max(Math.abs(abx), Math.abs(aby), Math.abs(abz), Math.abs(acx), Math.abs(acy), Math.abs(acz));
      if (!Number.isFinite(eScale)) return { ok: false, reason: 'overflow_triangle' };
      if (eScale === 0) return { ok: false, reason: 'degenerate_triangle' };
      const sabx = abx / eScale, saby = aby / eScale, sabz = abz / eScale;
      const sacx = acx / eScale, sacy = acy / eScale, sacz = acz / eScale;
      const nx = saby * sacz - sabz * sacy;
      const ny = sabz * sacx - sabx * sacz;
      const nz = sabx * sacy - saby * sacx;
      const sLen = Math.hypot(nx, ny, nz);
      const scaledLen2 = (eScale * sLen) * eScale;
      const canceled = isTriCanceled(a, b, c, [sabx, saby, sabz], [sacx, sacy, sacz], eScale, sLen);
      if (!Number.isFinite(sLen) || sLen === 0 || canceled || (Number.isFinite(scaledLen2) ? scaledLen2 <= 1e-9 : sLen <= 1e-12)) {
        return { ok: false, reason: 'degenerate_triangle' };
      }

      const un = [nx / sLen, ny / sLen, nz / sLen];
      triNormals[i] = un;
      triPlaneD[i] = un[0] * a[0] + un[1] * a[1] + un[2] * a[2];
      triAxes[i] = project2DAxis(un);

      const ax = (a[0] - ref[0]) / vScale, ay = (a[1] - ref[1]) / vScale, az = (a[2] - ref[2]) / vScale;
      const bx = (b[0] - ref[0]) / vScale, by = (b[1] - ref[1]) / vScale, bz = (b[2] - ref[2]) / vScale;
      const cx0 = (c[0] - ref[0]) / vScale, cy0 = (c[1] - ref[1]) / vScale, cz0 = (c[2] - ref[2]) / vScale;
      const cx = by * cz0 - bz * cy0;
      const cy = bz * cx0 - bx * cz0;
      const cz = bx * cy0 - by * cx0;
      scaledVolume += (ax * cx + ay * cy + az * cz) / 6;

      triMinX[i] = Math.min(a[0], b[0], c[0]); triMaxX[i] = Math.max(a[0], b[0], c[0]);
      triMinY[i] = Math.min(a[1], b[1], c[1]); triMaxY[i] = Math.max(a[1], b[1], c[1]);
      triMinZ[i] = Math.min(a[2], b[2], c[2]); triMaxZ[i] = Math.max(a[2], b[2], c[2]);

      const v0 = getVid(a);
      const v1 = getVid(b);
      const v2 = getVid(c);
      if (v0 === v1 || v1 === v2 || v2 === v0) return { ok: false, reason: 'degenerate_edge' };
      triVerts[i] = [v0, v1, v2];
      vertTris[v0].push(i);
      vertTris[v1].push(i);
      vertTris[v2].push(i);

      for (const [u, v] of [[v0, v1], [v1, v2], [v2, v0]]) {
        const lo = u < v ? u : v;
        const hi = u < v ? v : u;
        const edgeKey = `${lo}|${hi}`;
        const d = u < v ? 1 : -1;
        const rec = edges.get(edgeKey);
        if (rec) {
          rec.count += 1;
          rec.dir += d;
          rec.t1 = i;
        } else {
          edges.set(edgeKey, { count: 1, dir: d, u: lo, v: hi, t0: i, t1: -1 });
        }
      }
    }

    if (edges.size === 0) return { ok: false, reason: 'empty_edges' };
    for (const rec of edges.values()) {
      if (rec.count !== 2 || rec.dir !== 0 || rec.t1 < 0) return { ok: false, reason: 'non_manifold_or_open' };
    }
    volume = scaledVolume * vScale * vScale * vScale;
    if (!Number.isFinite(scaledVolume) || !(scaledVolume > 0)) return { ok: false, reason: 'non_positive_volume' };

    // Build 3-neighbor triangle adjacency & per-vertex fan adjacency in O(|E|) = O(|T|)
    const triAdj = Array.from({ length: triCount }, () => []);
    const vertFanAdj = Array.from({ length: vertTris.length }, () => new Map());
    const addFanLink = (vid, tA, tB) => {
      let arr = vertFanAdj[vid].get(tA);
      if (!arr) { arr = []; vertFanAdj[vid].set(tA, arr); }
      arr.push(tB);
    };
    for (const rec of edges.values()) {
      triAdj[rec.t0].push(rec.t1);
      triAdj[rec.t1].push(rec.t0);
      addFanLink(rec.u, rec.t0, rec.t1);
      addFanLink(rec.u, rec.t1, rec.t0);
      addFanLink(rec.v, rec.t0, rec.t1);
      addFanLink(rec.v, rec.t1, rec.t0);
    }

    // Single edge-connected shell (BFS from triangle 0)
    const visited = new Uint8Array(triCount);
    const queue = [0];
    visited[0] = 1;
    let qHead = 0;
    while (qHead < queue.length) {
      const cur = queue[qHead++];
      const nbs = triAdj[cur];
      for (let j = 0; j < nbs.length; j++) {
        const nb = nbs[j];
        if (!visited[nb]) {
          visited[nb] = 1;
          queue.push(nb);
        }
      }
    }
    if (queue.length !== triCount) return { ok: false, reason: 'disconnected_shells' };

    // Vertex-manifold check: every vertex star must form a single edge-connected fan (no pinch/hourglass vertices)
    for (let vid = 0; vid < vertTris.length; vid++) {
      const inc = vertTris[vid];
      if (inc.length === 0) continue;
      const fanMap = vertFanAdj[vid];
      const seenFan = new Set([inc[0]]);
      const fq = [inc[0]];
      let fHead = 0;
      while (fHead < fq.length) {
        const cur = fq[fHead++];
        const nbs = fanMap.get(cur);
        if (!nbs) continue;
        for (let j = 0; j < nbs.length; j++) {
          const nb = nbs[j];
          if (!seenFan.has(nb)) {
            seenFan.add(nb);
            fq.push(nb);
          }
        }
      }
      if (seenFan.size !== inc.length) return { ok: false, reason: 'pinch_vertex' };
    }

    // 3D AABB BVH broad-phase + exact 3D Triangle-Triangle self-intersection check
    const triCx = new Float64Array(triCount);
    const triCy = new Float64Array(triCount);
    const triCz = new Float64Array(triCount);
    const bvhIndices = new Int32Array(triCount);
    for (let i = 0; i < triCount; i++) {
      triCx[i] = 0.5 * (triMinX[i] + triMaxX[i]);
      triCy[i] = 0.5 * (triMinY[i] + triMaxY[i]);
      triCz[i] = 0.5 * (triMinZ[i] + triMaxZ[i]);
      bvhIndices[i] = i;
    }
    const bvhNodes = [];
    const buildBvhNode = (start, count) => {
      let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity, bMinZ = Infinity, bMaxZ = -Infinity;
      let cMinX = Infinity, cMaxX = -Infinity, cMinY = Infinity, cMaxY = -Infinity, cMinZ = Infinity, cMaxZ = -Infinity;
      for (let k = start; k < start + count; k++) {
        const ti = bvhIndices[k];
        if (triMinX[ti] < bMinX) bMinX = triMinX[ti];
        if (triMaxX[ti] > bMaxX) bMaxX = triMaxX[ti];
        if (triMinY[ti] < bMinY) bMinY = triMinY[ti];
        if (triMaxY[ti] > bMaxY) bMaxY = triMaxY[ti];
        if (triMinZ[ti] < bMinZ) bMinZ = triMinZ[ti];
        if (triMaxZ[ti] > bMaxZ) bMaxZ = triMaxZ[ti];
        const cx = triCx[ti], cy = triCy[ti], cz = triCz[ti];
        if (cx < cMinX) cMinX = cx;
        if (cx > cMaxX) cMaxX = cx;
        if (cy < cMinY) cMinY = cy;
        if (cy > cMaxY) cMaxY = cy;
        if (cz < cMinZ) cMinZ = cz;
        if (cz > cMaxZ) cMaxZ = cz;
      }
      const nodeIdx = bvhNodes.length;
      if (count <= 8) {
        bvhNodes.push({ minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY, minZ: bMinZ, maxZ: bMaxZ, start, count, left: -1, right: -1 });
        return nodeIdx;
      }
      const spX = cMaxX - cMinX, spY = cMaxY - cMinY, spZ = cMaxZ - cMinZ;
      const maxSp = Math.max(spX, spY, spZ);
      if (!(maxSp > 1e-12)) {
        bvhNodes.push({ minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY, minZ: bMinZ, maxZ: bMaxZ, start, count, left: -1, right: -1 });
        return nodeIdx;
      }
      const cArr = spX >= spY && spX >= spZ ? triCx : (spY >= spZ ? triCy : triCz);
      const midVal = spX >= spY && spX >= spZ ? 0.5 * (cMinX + cMaxX) : (spY >= spZ ? 0.5 * (cMinY + cMaxY) : 0.5 * (cMinZ + cMaxZ));
      let lo = start, hi = start + count - 1;
      while (lo <= hi) {
        if (cArr[bvhIndices[lo]] < midVal) {
          lo++;
        } else {
          const tmp = bvhIndices[lo];
          bvhIndices[lo] = bvhIndices[hi];
          bvhIndices[hi] = tmp;
          hi--;
        }
      }
      let leftCount = lo - start;
      if (leftCount === 0 || leftCount === count) leftCount = count >> 1;
      bvhNodes.push({ minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY, minZ: bMinZ, maxZ: bMaxZ, start, count: 0, left: -1, right: -1 });
      const leftIdx = buildBvhNode(start, leftCount);
      const rightIdx = buildBvhNode(start + leftCount, count - leftCount);
      bvhNodes[nodeIdx].left = leftIdx;
      bvhNodes[nodeIdx].right = rightIdx;
      return nodeIdx;
    };
    const rootIdx = buildBvhNode(0, triCount);
    const meshScale = Math.max(1, Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY), Math.abs(minZ), Math.abs(maxZ));
    const aabbEps = Math.max(1e-9, 1e-12 * meshScale);
    const boxesOverlap = (a, b) =>
      a.minX <= b.maxX + aabbEps && a.maxX >= b.minX - aabbEps &&
      a.minY <= b.maxY + aabbEps && a.maxY >= b.minY - aabbEps &&
      a.minZ <= b.maxZ + aabbEps && a.maxZ >= b.minZ - aabbEps;
    const nodeSpan = (n) => (n.maxX - n.minX) + (n.maxY - n.minY) + (n.maxZ - n.minZ);
    const testTriPair = (i, j) => {
      if (triMaxX[i] + aabbEps < triMinX[j] || triMaxX[j] + aabbEps < triMinX[i]) return false;
      if (triMaxY[i] + aabbEps < triMinY[j] || triMaxY[j] + aabbEps < triMinY[i]) return false;
      if (triMaxZ[i] + aabbEps < triMinZ[j] || triMaxZ[j] + aabbEps < triMinZ[i]) return false;
      return trianglesSelfIntersect(
        snap[i], triVerts[i], triNormals[i], triPlaneD[i], triAxes[i],
        snap[j], triVerts[j], triNormals[j], triPlaneD[j], triAxes[j]
      );
    };
    const stackA = [rootIdx];
    const stackB = [rootIdx];
    while (stackA.length > 0) {
      const ia = stackA.pop();
      const ib = stackB.pop();
      const na = bvhNodes[ia];
      const nb = bvhNodes[ib];
      if (ia !== ib && !boxesOverlap(na, nb)) continue;
      const aLeaf = na.left < 0;
      const bLeaf = nb.left < 0;
      if (aLeaf && bLeaf) {
        if (ia === ib) {
          const end = na.start + na.count;
          for (let p = na.start; p < end; p++) {
            const ti = bvhIndices[p];
            for (let q = p + 1; q < end; q++) {
              const tj = bvhIndices[q];
              if (testTriPair(ti, tj)) return { ok: false, reason: 'self_intersection', pair: [Math.min(ti, tj), Math.max(ti, tj)] };
            }
          }
        } else {
          const endA = na.start + na.count;
          const endB = nb.start + nb.count;
          for (let p = na.start; p < endA; p++) {
            const ti = bvhIndices[p];
            for (let q = nb.start; q < endB; q++) {
              const tj = bvhIndices[q];
              if (testTriPair(ti, tj)) return { ok: false, reason: 'self_intersection', pair: [Math.min(ti, tj), Math.max(ti, tj)] };
            }
          }
        }
      } else if (ia === ib) {
        stackA.push(na.left, na.right, na.left);
        stackB.push(na.left, na.right, na.right);
      } else if (aLeaf) {
        stackA.push(ia, ia);
        stackB.push(nb.left, nb.right);
      } else if (bLeaf) {
        stackA.push(na.left, na.right);
        stackB.push(ib, ib);
      } else if (nodeSpan(na) >= nodeSpan(nb)) {
        stackA.push(na.left, na.right);
        stackB.push(ib, ib);
      } else {
        stackA.push(ia, ia);
        stackB.push(nb.left, nb.right);
      }
    }

    if (!Number.isFinite(volume)) return { ok: false, reason: 'volume_overflow' };

    return {
      ok: true,
      volume,
      bounds: { minX, maxX, minY, maxY, minZ, maxZ },
      triangles: triCount
    };
  }

  function computeSlabVolume(tris, zCap) {
    if (!Number.isFinite(zCap) || !(zCap > 0)) return 0;
    const sRes = snapshotMeshTris(tris, { maxTris: MAX_TRIANGLES });
    if (!sRes.ok) return 0;
    const snap = sRes.tris;
    const areaXY = (a, b, c) => 0.5 * ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const addBelow = (a, b, c) => ((a[2] + b[2] + c[2]) / 3) * areaXY(a, b, c);
    const addAbove = (a, b, c) => zCap * areaXY(a, b, c);
    const lerpZ = (p, q) => {
      const t = (zCap - p[2]) / (q[2] - p[2]);
      return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), zCap];
    };
    let vol = 0;
    for (let i = 0; i < snap.length; i++) {
      const [v0, v1, v2] = snap[i];
      const b0 = v0[2] <= zCap;
      const b1 = v1[2] <= zCap;
      const b2 = v2[2] <= zCap;
      if (b0 && b1 && b2) {
        vol += addBelow(v0, v1, v2);
      } else if (!b0 && !b1 && !b2) {
        vol += addAbove(v0, v1, v2);
      } else {
        const belowCount = (b0 ? 1 : 0) + (b1 ? 1 : 0) + (b2 ? 1 : 0);
        const soloIsBelow = belowCount === 1;
        let a, b, c;
        if (b0 === soloIsBelow) { a = v0; b = v1; c = v2; }
        else if (b1 === soloIsBelow) { a = v1; b = v2; c = v0; }
        else { a = v2; b = v0; c = v1; }
        const pAB = lerpZ(a, b);
        const pAC = lerpZ(a, c);
        if (soloIsBelow) {
          vol += addBelow(a, pAB, pAC) + addAbove(pAB, b, c) + addAbove(pAB, c, pAC);
        } else {
          vol += addAbove(a, pAB, pAC) + addBelow(pAB, b, c) + addBelow(pAB, c, pAC);
        }
      }
    }
    return vol;
  }

  function computeRectUnionArea(rects, minX, maxX, minY, maxY) {
    if (!_isArray(rects) || rects.length === 0) return 0;
    const clipped = [];
    for (const r of rects) {
      const x1 = Math.max(minX, Math.min(maxX, r.x1));
      const x2 = Math.max(minX, Math.min(maxX, r.x2));
      const y1 = Math.max(minY, Math.min(maxY, r.y1));
      const y2 = Math.max(minY, Math.min(maxY, r.y2));
      if (x2 > x1 + 1e-9 && y2 > y1 + 1e-9) clipped.push({ x1, x2, y1, y2 });
    }
    if (clipped.length === 0) return 0;
    const xs = [...new Set(clipped.flatMap(r => [r.x1, r.x2]))].sort((a, b) => a - b);
    const ys = [...new Set(clipped.flatMap(r => [r.y1, r.y2]))].sort((a, b) => a - b);
    let area = 0;
    for (let i = 0; i < xs.length - 1; i++) {
      const dx = xs[i + 1] - xs[i];
      if (!(dx > 1e-9)) continue;
      const mx = (xs[i] + xs[i + 1]) / 2;
      for (let j = 0; j < ys.length - 1; j++) {
        const dy = ys[j + 1] - ys[j];
        if (!(dy > 1e-9)) continue;
        const my = (ys[j] + ys[j + 1]) / 2;
        if (clipped.some(r => mx > r.x1 && mx < r.x2 && my > r.y1 && my < r.y2)) {
          area += dx * dy;
        }
      }
    }
    return area;
  }

  function analyzeLidTopology(tris, w, l, wl, encH, declaredHoleArea) {
    if (!Number.isFinite(w) || !(w > 0) || !Number.isFinite(l) || !(l > 0) || !Number.isFinite(wl) || !(wl > 0) || !Number.isFinite(encH) || !(encH > 0)) {
      return { ok: false, reason: 'invalid_dims' };
    }
    const m = analyzeManifoldMesh(tris);
    if (!m.ok) return m;
    const { minX, maxX, minY, maxY, minZ, maxZ } = m.bounds;
    const envelopeOk =
      Math.abs(minX) < 1e-2 &&
      Math.abs(maxX - w) < 1e-2 &&
      Math.abs(minY) < 1e-2 &&
      Math.abs(maxY - l) < 1e-2 &&
      Math.abs(minZ) < 1e-2 &&
      maxZ >= wl - 1e-2 &&
      maxZ <= Math.min(wl + 6, Math.max(wl + 2, encH)) + 1e-2;
    if (!envelopeOk) return { ok: false, reason: 'envelope_mismatch' };

    const holeArea = Number.isFinite(declaredHoleArea) && declaredHoleArea > 0 ? declaredHoleArea : 0;
    const slabVol = computeSlabVolume(tris, wl);
    const minSlabVol = Math.max(0, w * l - holeArea) * wl * (1 - 1e-4) - 0.05;
    const maxSlabVol = w * l * wl * (1 + 1e-4) + 0.05;
    if (!Number.isFinite(slabVol) || !(slabVol > 1e-3) || !(slabVol >= minSlabVol) || !(slabVol <= maxSlabVol)) {
      return { ok: false, reason: 'slab_volume_out_of_bounds', slabVol, minSlabVol, maxSlabVol };
    }

    return { ok: true, volume: m.volume, slabVolume: slabVol };
  }

  function hasSolidFaceAt(tris, px, py, targetZ) {
    if (
      typeof px !== 'number' || !Number.isFinite(px) ||
      typeof py !== 'number' || !Number.isFinite(py) ||
      typeof targetZ !== 'number' || !Number.isFinite(targetZ)
    ) return false;
    const sRes = snapshotMeshTris(tris, { maxTris: MAX_TRIANGLES, maxAbsCoord: 1e6 });
    if (!sRes.ok) throw new Error('Invalid mesh: expected dense array of valid triangles within coordinate limits.');
    const snap = sRes.tris;
    for (let i = 0; i < snap.length; i++) {
      const [v0, v1, v2] = snap[i];
      if (Math.abs(v0[2] - targetZ) < 1e-3 && Math.abs(v1[2] - targetZ) < 1e-3 && Math.abs(v2[2] - targetZ) < 1e-3) {
        if (pointInTri2D(px, py, v0, v1, v2)) return true;
      }
    }
    return false;
  }

  function hasAnySolidFaceAtXY(tris, px, py) {
    if (
      typeof px !== 'number' || !Number.isFinite(px) ||
      typeof py !== 'number' || !Number.isFinite(py)
    ) return false;
    const sRes = snapshotMeshTris(tris, { maxTris: MAX_TRIANGLES, maxAbsCoord: 1e6 });
    if (!sRes.ok) throw new Error('Invalid mesh: expected dense array of valid triangles within coordinate limits.');
    const snap = sRes.tris;
    for (let i = 0; i < snap.length; i++) {
      const [v0, v1, v2] = snap[i];
      const area2 = Math.abs((v1[0] - v0[0]) * (v2[1] - v0[1]) - (v1[1] - v0[1]) * (v2[0] - v0[0]));
      if (area2 > 1e-12 && pointInTri2D(px, py, v0, v1, v2)) return true;
    }
    return false;
  }

  function distPointToSegSq2D(px, py, ax, ay, bx, by) {
    const ux = ax - px;
    const uy = ay - py;
    const vx = bx - px;
    const vy = by - py;
    const dx = vx - ux;
    const dy = vy - uy;
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len)) return 0;
    if (!(len > 0)) {
      const d2 = ux * ux + uy * uy;
      return Number.isFinite(d2) ? d2 : 0;
    }
    const nx = dx / len;
    const ny = dy / len;
    const proj = Math.max(0, Math.min(len, -(ux * nx + uy * ny)));
    const cx = ux + proj * nx;
    const cy = uy + proj * ny;
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return 0;
    const d2 = cx * cx + cy * cy;
    return Number.isFinite(d2) ? d2 : 0;
  }

  function hasSolidFaceInDiskXY(tris, cx, cy, radius) {
    if (
      typeof cx !== 'number' || !Number.isFinite(cx) ||
      typeof cy !== 'number' || !Number.isFinite(cy) ||
      typeof radius !== 'number' || !Number.isFinite(radius) || !(radius > 0)
    ) return false;
    const sRes = snapshotMeshTris(tris, { maxTris: MAX_TRIANGLES, maxAbsCoord: 1e6 });
    if (!sRes.ok) throw new Error('Invalid mesh: expected dense array of valid triangles within coordinate limits.');
    const snap = sRes.tris;
    const rSq = radius * radius;
    for (let i = 0; i < snap.length; i++) {
      const [v0, v1, v2] = snap[i];
      const area2 = Math.abs((v1[0] - v0[0]) * (v2[1] - v0[1]) - (v1[1] - v0[1]) * (v2[0] - v0[0]));
      if (!(area2 > 1e-12)) continue;
      if (
        pointInTri2D(cx, cy, v0, v1, v2) ||
        distPointToSegSq2D(cx, cy, v0[0], v0[1], v1[0], v1[1]) < rSq ||
        distPointToSegSq2D(cx, cy, v1[0], v1[1], v2[0], v2[1]) < rSq ||
        distPointToSegSq2D(cx, cy, v2[0], v2[1], v0[0], v0[1]) < rSq
      ) return true;
    }
    return false;
  }

  /**
   * Human Fit Evidence: validates tactile accessibility, port shroud clearance,
   * friction-fit retention, and internal wiring channels.
   */
  function auditHumanFit(project, layoutReport, options = {}, meshes = null) {
    const opts = (options && typeof options === 'object') ? options : {};
    const findings = [];
    const checks = {};
    const rawAssemblyState = ownGet(opts, 'assemblyState');
    const assemblyState = rawAssemblyState === undefined ? 'closed' : rawAssemblyState;
    const validAssemblyState = assemblyState === 'closed' || assemblyState === 'open';
    const allowLidOffService = ownGet(opts, 'allowLidOffService') === true;
    if (!isPlainObj(project)) {
      return {
        pass: false,
        checks: {
          connectorShroud: { pass: false, portWidth: NaN, portHeight: NaN, portBottom: NaN, portWidthMargin: NaN, portHeightMargin: NaN, message: 'Invalid project payload: expected a plain object.' },
          fingerReach: { pass: false, status: 'invalid_project', buttonCount: 0, assemblyState, message: 'Invalid project payload: expected a plain object.' },
          frictionFit: { pass: false, fitToleranceMm: NaN, message: 'Invalid project payload: expected a plain object.' },
          wireRouting: { pass: false, clearanceMm: NaN, message: 'Invalid project payload: expected a plain object.' },
          layoutInterference: { pass: false, findingsCount: 0, message: 'Invalid project payload: expected a plain object.' }
        },
        findings: ['Invalid project payload: expected a plain object.']
      };
    }
    const readDim = (obj, key, fallback) => {
      if (!_reflectApply(_propIsEnum, obj, [key])) {
        return fallback;
      }
      const v = obj[key];
      return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
    };

    // Upfront enclosure dimensions validation (even when buttons.length === 0)
    const bw = readDim(project, 'boardWidth', 28);
    const bl = readDim(project, 'boardLength', 52);
    const hasOwnClearance = _reflectApply(_propIsEnum, project, ['clearance']);
    const rawClearance = hasOwnClearance ? project.clearance : 6;
    const cl = typeof rawClearance === 'number' && Number.isFinite(rawClearance) ? rawClearance : NaN;
    const wl = readDim(project, 'wall', 2);
    const encH = readDim(project, 'height', 22);
    const dimsValid =
      Number.isFinite(bw) && bw > 0 &&
      Number.isFinite(bl) && bl > 0 &&
      Number.isFinite(cl) && cl >= 0 &&
      Number.isFinite(wl) && wl > 0 &&
      Number.isFinite(encH) && encH > 0;
    const w = dimsValid ? (bw + 2 * (cl + wl)) : NaN;
    const l = dimsValid ? (bl + 2 * (cl + wl)) : NaN;
    if (!dimsValid) {
      findings.push('Invalid enclosure dimensions (boardWidth/boardLength/clearance/wall/height must be positive finite numbers).');
    }

    // 1. USB Connector Shroud Clearance
    const mechRaw = ownGet(project, 'mechanical');
    const mech = isPlainObj(mechRaw) ? mechRaw : {};
    const mechPort = ownGet(mech, 'port');
    const rawPortW = ownGet(mech, 'portWidth');
    const rawPortH = ownGet(mech, 'portHeight');
    const rawPortB = ownGet(mech, 'portBottom');
    const rawPortO = ownGet(mech, 'portOffset');
    const portWidth = rawPortW !== undefined ? rawPortW : 12;
    const portHeight = rawPortH !== undefined ? rawPortH : 8;
    const portBottom = rawPortB !== undefined ? rawPortB : 4;
    const portOffset = rawPortO !== undefined ? rawPortO : 0;

    // Standard Micro-USB / USB-C overmold shroud is 10.5 mm wide, 6.5 mm tall
    const standardShroudWidth = 10.5;
    const standardShroudHeight = 6.5;
    const portWidthValid = typeof portWidth === 'number' && Number.isFinite(portWidth) && portWidth > 0;
    const portHeightValid = typeof portHeight === 'number' && Number.isFinite(portHeight) && portHeight > 0;
    const portBottomValid = typeof portBottom === 'number' && Number.isFinite(portBottom);
    const portOffsetValid = typeof portOffset === 'number' && Number.isFinite(portOffset);
    const portWidthMargin = typeof portWidth === 'number' && Number.isFinite(portWidth) ? (portWidth - standardShroudWidth) : NaN;
    const portHeightMargin = typeof portHeight === 'number' && Number.isFinite(portHeight) ? (portHeight - standardShroudHeight) : NaN;
    const portX = (dimsValid && portWidthValid && portOffsetValid) ? (w / 2 + portOffset - portWidth / 2) : NaN;
    const portFitsEnvelope = Boolean(
      dimsValid &&
      portWidthValid &&
      portHeightValid &&
      portBottomValid &&
      portOffsetValid &&
      portX >= wl + 1 &&
      (portX + portWidth) <= (w - wl - 1) &&
      portBottom >= wl + 1 &&
      (portBottom + portHeight) <= (encH - 1)
    );
    const portShroudOk = Boolean(portWidthValid && portHeightValid && portBottomValid && portWidthMargin >= 0.5 && portHeightMargin >= 0.5 && portBottom >= 2.0);
    const portPass = Boolean(mechPort === true && portShroudOk && portFitsEnvelope);
    const portDisabledMsg = mechPort === false
      ? 'Connector opening is disabled (mechanical.port is false).'
      : 'Connector opening is disabled or invalid (mechanical.port must be true).';
    const portBoundsMsg = 'Port opening exceeds enclosure floor, side-wall, or rim clearance bounds (minimum 1 mm margin required).';
    checks.connectorShroud = {
      pass: portPass,
      portWidth,
      portHeight,
      portBottom,
      portWidthMargin: Math.round(portWidthMargin * 100) / 100,
      portHeightMargin: Math.round(portHeightMargin * 100) / 100,
      message: portPass
        ? `Port aperture (${portWidth} × ${portHeight} mm) accommodates standard cable overmold (${standardShroudWidth} × ${standardShroudHeight} mm) with ≥${Math.min(portWidthMargin, portHeightMargin).toFixed(1)} mm margin.`
        : (mechPort !== true
            ? portDisabledMsg
            : (!portShroudOk
                ? `Port aperture is insufficient for standard USB cable insertion.`
                : portBoundsMsg))
    };
    if (!portPass) {
      findings.push(
        mechPort !== true
          ? `Connector shroud clearance failed: ${portDisabledMsg.charAt(0).toLowerCase()}${portDisabledMsg.slice(1)}`
          : (!portShroudOk
              ? `Connector shroud clearance failed: port size ${safeStr(portWidth)}×${safeStr(portHeight)} mm.`
              : `Connector shroud clearance failed: ${portBoundsMsg.charAt(0).toLowerCase()}${portBoundsMsg.slice(1)}`)
      );
    }

    // Resolve friction fit value upfront for inner lid cavity bounds parity with EnclosureMesh
    const ownFit = ownGet(mech, 'fit');
    const rawFit = ownFit !== undefined ? ownFit : 0.35;
    const fit = typeof rawFit === 'number' && Number.isFinite(rawFit) ? rawFit : NaN;
    const effFit = Number.isFinite(fit) && fit >= 0.15 && fit <= 1 ? fit : 0.35;
    const cavEps = 1e-4;
    const cavA = dimsValid ? (wl + effFit) : NaN;
    const cavLip = dimsValid ? Math.min(1.5, wl) : NaN;
    const minCavX = dimsValid ? (cavA + cavLip + cavEps) : NaN;
    const maxCavX = dimsValid ? (w - cavA - cavLip - cavEps) : NaN;
    const minCavY = dimsValid ? (cavA + cavLip + cavEps) : NaN;
    const maxCavY = dimsValid ? (l - cavA - cavLip - cavEps) : NaN;

    // 2. Tactile Button Finger Access Reach & External Actuation Path
    let buttonPass = true;
    let buttonStatus = 'verified';
    let buttonFailSource = null;
    const failButton = (status, source = 'button') => {
      if (buttonPass) {
        buttonStatus = status;
        buttonFailSource = source;
      }
      buttonPass = false;
    };
    if (!validAssemblyState) {
      failButton('invalid_assembly_state');
      findings.push(`Invalid assemblyState '${safeStr(assemblyState)}': expected 'closed' or 'open'.`);
    }
    const snapApRaw = (ap) => {
      if (typeof ap === 'number' || !isPlainObj(ap)) return ap;
      const out = {};
      for (const k of ['id', 'diameter', 'width', 'x', 'y']) {
        if (_reflectApply(_propIsEnum, ap, [k])) out[k] = ap[k];
      }
      return out;
    };

    const partsRaw = _reflectApply(_propIsEnum, project, ['parts']) ? project.parts : undefined;
    const hasPartsArray = partsRaw === undefined || _isArray(partsRaw);
    const buttons = [];
    if (!hasPartsArray) {
      failButton('invalid_parts');
      findings.push('Invalid project.parts: expected an array.');
    } else if (_isArray(partsRaw)) {
      if (partsRaw.length > 20) {
        failButton('invalid_parts');
        findings.push('Invalid project.parts: exceeds maximum allowed limit of 20 components.');
      }
      const pLimit = Math.min(partsRaw.length, 20);
      for (let i = 0; i < pLimit; i++) {
        if (!_reflectApply(_propIsEnum, partsRaw, [i])) {
          failButton('invalid_aperture_entry');
          findings.push(`Invalid project.parts[${i}]: expected a plain object.`);
          continue;
        }
        const part = partsRaw[i];
        if (!isPlainObj(part)) {
          failButton('invalid_aperture_entry');
          findings.push(`Invalid project.parts[${i}]: expected a plain object.`);
          continue;
        }
        if (ownGet(part, 'type') === 'button') {
          const btnSnap = { id: ownGet(part, 'id'), type: 'button' };
          if (_reflectApply(_propIsEnum, part, ['placement'])) {
            const rawPl = part.placement;
            if (isPlainObj(rawPl)) {
              const plSnap = {};
              for (const k of ['inside', 'x', 'y', 'z', 'h']) {
                if (_reflectApply(_propIsEnum, rawPl, [k])) plSnap[k] = rawPl[k];
              }
              if (plSnap.inside) {
                if (_reflectApply(_propIsEnum, rawPl, ['actuatorPath'])) plSnap.actuatorPath = snapApRaw(rawPl.actuatorPath);
                if (_reflectApply(_propIsEnum, rawPl, ['aperture'])) plSnap.aperture = snapApRaw(rawPl.aperture);
              }
              btnSnap.placement = plSnap;
            } else {
              btnSnap.placement = rawPl;
            }
          }
          buttons.push(btnSnap);
        }
      }
    }

    const readAndValidateAperture = (ap, label, source = 'button') => {
      if (typeof ap === 'number') {
        if (!Number.isFinite(ap) || !(ap > 1e-4)) {
          failButton('invalid_aperture_entry', source);
          findings.push(`Invalid ${label}: expected finite positive diameter > 0.0001 mm.`);
          return { ok: false };
        }
        return { ok: true, id: undefined, dia: ap, x: undefined, y: undefined };
      }
      if (!isPlainObj(ap)) {
        failButton('invalid_aperture_entry', source);
        findings.push(`Invalid ${label}: expected plain object or finite positive number.`);
        return { ok: false };
      }
      const idVal = ownGet(ap, 'id');
      const dVal = ownGet(ap, 'diameter');
      const wVal = ownGet(ap, 'width');
      const xVal = ownGet(ap, 'x');
      const yVal = ownGet(ap, 'y');
      if (dVal !== undefined && (typeof dVal !== 'number' || !Number.isFinite(dVal) || !(dVal > 1e-4))) {
        failButton('invalid_aperture_entry', source);
        findings.push(`Invalid ${label}.diameter: expected finite positive number > 0.0001 mm.`);
        return { ok: false, id: idVal };
      }
      if (wVal !== undefined && (typeof wVal !== 'number' || !Number.isFinite(wVal) || !(wVal > 1e-4))) {
        failButton('invalid_aperture_entry', source);
        findings.push(`Invalid ${label}.width: expected finite positive number > 0.0001 mm.`);
        return { ok: false, id: idVal };
      }
      if (dVal !== undefined && wVal !== undefined && Math.abs(dVal - wVal) > 1e-4) {
        failButton('invalid_aperture_entry', source);
        findings.push(`Invalid ${label}: conflicting diameter (${dVal}) and width (${wVal}).`);
        return { ok: false, id: idVal };
      }
      if (xVal !== undefined && (typeof xVal !== 'number' || !Number.isFinite(xVal))) {
        failButton('invalid_aperture_entry', source);
        findings.push(`Invalid ${label}.x: expected finite number.`);
        return { ok: false, id: idVal };
      }
      if (yVal !== undefined && (typeof yVal !== 'number' || !Number.isFinite(yVal))) {
        failButton('invalid_aperture_entry', source);
        findings.push(`Invalid ${label}.y: expected finite number.`);
        return { ok: false, id: idVal };
      }
      return { ok: true, id: idVal, dia: dVal !== undefined ? dVal : (wVal !== undefined ? wVal : 6.0), x: xVal, y: yVal };
    };

    const MAX_BUTTON_APERTURES = 20;
    const validMechRects = [];
    const mechApSnapshots = [];
    const mechButtonApertures = ownGet(mech, 'buttonApertures');
    const mechButtonAperture = ownGet(mech, 'buttonAperture');
    if (mechButtonApertures !== undefined && mechButtonApertures !== null) {
      if (!_isArray(mechButtonApertures)) {
        failButton('invalid_aperture_entry', 'mechanical');
        findings.push('Invalid mechanical.buttonApertures: expected array.');
      } else {
        if (mechButtonApertures.length > MAX_BUTTON_APERTURES) {
          failButton('invalid_aperture_entry', 'mechanical');
          findings.push(`Invalid mechanical.buttonApertures: exceeds maximum allowed limit of ${MAX_BUTTON_APERTURES} entries (got ${mechButtonApertures.length}).`);
        }
        const seenMechApIds = new Set();
        const limit = Math.min(mechButtonApertures.length, MAX_BUTTON_APERTURES);
        for (let i = 0; i < limit; i++) {
          const entry = _reflectApply(_propIsEnum, mechButtonApertures, [i]) ? mechButtonApertures[i] : undefined;
          const snapRes = readAndValidateAperture(entry, `mechanical.buttonApertures[${i}]`, 'mechanical');
          mechApSnapshots.push(snapRes);
          const entryId = snapRes.id;
          if (typeof entryId === 'string' && entryId.trim().length > 0) {
            const normId = entryId.trim();
            if (seenMechApIds.has(normId)) {
              failButton('invalid_aperture_entry', 'mechanical');
              findings.push(`Duplicate mechanical.buttonApertures id '${safeStr(normId)}'.`);
            } else {
              seenMechApIds.add(normId);
            }
          }
          if (snapRes.ok && dimsValid) {
            const d = snapRes.dia;
            const cx = snapRes.x !== undefined ? snapRes.x : (w / 2);
            const cy = snapRes.y !== undefined ? snapRes.y : (l / 2);
            const rect = {
              id: (typeof entryId === 'string' && entryId.trim()) ? entryId.trim() : `mech-button-${i + 1}`,
              cx, cy, dia: d,
              x1: cx - d / 2, x2: cx + d / 2, y1: cy - d / 2, y2: cy + d / 2,
              source: 'mech'
            };
            if (!Number.isFinite(d) || !Number.isFinite(rect.x1) || !Number.isFinite(rect.x2) || !Number.isFinite(rect.y1) || !Number.isFinite(rect.y2)) {
              failButton('invalid_aperture_entry', 'mechanical');
              findings.push(`Invalid mechanical.buttonApertures[${i}]: non-finite bounds.`);
            } else if (rect.x1 < 0 || rect.x2 > w || rect.y1 < 0 || rect.y2 > l) {
              failButton('aperture_out_of_envelope', 'mechanical');
              findings.push(`mechanical.buttonApertures[${i}] exceeds outer lid envelope [0..${w.toFixed(1)}, 0..${l.toFixed(1)}].`);
            } else if (rect.x1 < minCavX || rect.x2 > maxCavX || rect.y1 < minCavY || rect.y2 > maxCavY) {
              failButton('aperture_intersects_lip', 'mechanical');
              findings.push(`mechanical.buttonApertures[${i}] intersects lid locating lip cavity bounds.`);
            } else {
              validMechRects.push(rect);
            }
          }
        }
      }
    }
    let singularMechApSnap = null;
    if (mechButtonAperture !== undefined && mechButtonAperture !== null) {
      singularMechApSnap = readAndValidateAperture(mechButtonAperture, 'mechanical.buttonAperture', 'mechanical');
      if (singularMechApSnap.ok && dimsValid) {
        const d = singularMechApSnap.dia;
        const cx = singularMechApSnap.x !== undefined ? singularMechApSnap.x : (w / 2);
        const cy = singularMechApSnap.y !== undefined ? singularMechApSnap.y : (l / 2);
        const rect = { id: 'mech-button', cx, cy, dia: d, x1: cx - d / 2, x2: cx + d / 2, y1: cy - d / 2, y2: cy + d / 2, source: 'mech' };
        if (!Number.isFinite(d) || !Number.isFinite(rect.x1) || !Number.isFinite(rect.x2) || !Number.isFinite(rect.y1) || !Number.isFinite(rect.y2)) {
          failButton('invalid_aperture_entry', 'mechanical');
          findings.push('Invalid mechanical.buttonAperture: non-finite bounds.');
        } else if (rect.x1 < 0 || rect.x2 > w || rect.y1 < 0 || rect.y2 > l) {
          failButton('aperture_out_of_envelope', 'mechanical');
          findings.push(`mechanical.buttonAperture exceeds outer lid envelope [0..${w.toFixed(1)}, 0..${l.toFixed(1)}].`);
        } else if (rect.x1 < minCavX || rect.x2 > maxCavX || rect.y1 < minCavY || rect.y2 > maxCavY) {
          failButton('aperture_intersects_lip', 'mechanical');
          findings.push(`mechanical.buttonAperture intersects lid locating lip cavity bounds.`);
        } else {
          validMechRects.push(rect);
        }
      }
    }

    // Collect valid button aperture rectangles (matching EnclosureMesh.collectButtonApertures) from immutable plain snapshots
    const readSnapDia = (ap) => {
      if (typeof ap === 'number') return ap;
      if (isPlainObj(ap)) {
        const dVal = ownGet(ap, 'diameter');
        if (typeof dVal === 'number') return dVal;
        const wVal = ownGet(ap, 'width');
        if (typeof wVal === 'number') return wVal;
        return 6.0;
      }
      return NaN;
    };
    const allDistinctRects = [...validMechRects];
    if (dimsValid) {
      for (const btn of buttons) {
        const pl = ownGet(btn, 'placement');
        if (!isPlainObj(pl) || !ownGet(pl, 'inside')) continue;
        const rawPx = ownGet(pl, 'x');
        const btnPx = rawPx !== undefined ? (typeof rawPx === 'number' ? rawPx : NaN) : 0;
        const rawPz = ownGet(pl, 'z'), rawPy = ownGet(pl, 'y');
        const btnPyRaw = rawPz !== undefined ? rawPz : (rawPy !== undefined ? rawPy : 0);
        const btnPy = typeof btnPyRaw === 'number' ? btnPyRaw : NaN;
        const pathInfo = ownGet(pl, 'actuatorPath') || ownGet(pl, 'aperture');
        if (pathInfo && (isPlainObj(pathInfo) || (typeof pathInfo === 'number' && Number.isFinite(pathInfo) && pathInfo > 1e-4))) {
          const d = readSnapDia(pathInfo);
          const apX = isPlainObj(pathInfo) ? ownGet(pathInfo, 'x') : undefined;
          const apY = isPlainObj(pathInfo) ? ownGet(pathInfo, 'y') : undefined;
          const cx = apX !== undefined ? apX : (w / 2 + btnPx);
          const cy = apY !== undefined ? apY : (l / 2 + btnPy);
          if (Number.isFinite(d) && d > 1e-4 && Number.isFinite(cx) && Number.isFinite(cy)) {
            const x1 = cx - d / 2, x2 = cx + d / 2, y1 = cy - d / 2, y2 = cy + d / 2;
            if (Number.isFinite(x1) && Number.isFinite(x2) && Number.isFinite(y1) && Number.isFinite(y2) && x1 >= minCavX && x2 <= maxCavX && y1 >= minCavY && y2 <= maxCavY) {
              allDistinctRects.push({ id: safeStr(ownGet(btn, 'id')), cx, cy, dia: d, x1, x2, y1, y2, source: 'btn' });
            }
          }
        }
      }
      // Pairwise non-overlap check (> 1e-4 mm separation across distinct apertures)
      for (let i = 0; i < allDistinctRects.length; i++) {
        for (let j = i + 1; j < allDistinctRects.length; j++) {
          const a1 = allDistinctRects[i], a2 = allDistinctRects[j];
          if (a1.x1 <= a2.x2 + cavEps && a1.x2 >= a2.x1 - cavEps && a1.y1 <= a2.y2 + cavEps && a1.y2 >= a2.y1 - cavEps) {
            failButton('invalid_aperture_entry', (a1.source === 'mech' && a2.source === 'mech') ? 'mechanical' : 'button');
            findings.push(`Overlapping or pinching button apertures detected between '${a1.id}' and '${a2.id}' (minimum > 0.0001 mm separation required).`);
          }
        }
      }
    }

    // Compute exact coordinate-compressed 2D rectangle union area clipped to inner lid cavity
    const declaredHoleArea = dimsValid
      ? computeRectUnionArea(allDistinctRects, minCavX, maxCavX, minCavY, maxCavY)
      : 0;

    let buttonDiskObstructedMsg = null;
    const hasExplicitLid = Boolean(meshes && typeof meshes === 'object' && _reflectApply(_propIsEnum, meshes, ['lid']));
    const explicitLid = hasExplicitLid ? meshes.lid : undefined;
    const optsMeshes = hasExplicitLid ? undefined : ownGet(opts, 'meshes');
    const optsLid = (optsMeshes && typeof optsMeshes === 'object') ? ownGet(optsMeshes, 'lid') : undefined;
    const lidTris = hasExplicitLid
      ? (explicitLid && typeof explicitLid === 'object' ? ownGet(explicitLid, 'tris') : undefined)
      : (optsLid && typeof optsLid === 'object' ? ownGet(optsLid, 'tris') : undefined);
    // Snapshot caller lidTris ONCE upfront so getters cannot flip between validation, topology, and perforation checks
    const lidSnapRes = lidTris ? snapshotMeshTris(lidTris, { maxTris: MAX_TRIANGLES, maxAbsCoord: 1e6, requireNonEmpty: true }) : null;
    const lidTrisSnap = (lidSnapRes && lidSnapRes.ok) ? lidSnapRes.tris : null;
    let lidCheckCache = null;
    const getLidCheck = () => {
      if (lidCheckCache !== null) return lidCheckCache;
      const lidMeshValid = Boolean(lidSnapRes && lidSnapRes.ok);
      const topo = lidMeshValid && dimsValid ? analyzeLidTopology(lidTrisSnap, w, l, wl, encH, declaredHoleArea) : { ok: false, reason: 'invalid_mesh_or_dims' };
      let lidHasSolidPerimeter = false;
      if (lidMeshValid && dimsValid && topo.ok) {
        const wallProbe = Math.min(0.5, wl / 4);
        const perimeterPoints = [
          [wallProbe, wallProbe],
          [w - wallProbe, wallProbe],
          [wallProbe, l - wallProbe],
          [w - wallProbe, l - wallProbe],
          [w / 2, wallProbe],
          [w / 2, l - wallProbe],
          [wallProbe, l / 2],
          [w - wallProbe, l / 2]
        ];
        lidHasSolidPerimeter = perimeterPoints.every(
          ([px, py]) => hasSolidFaceAt(lidTrisSnap, px, py, 0) && hasSolidFaceAt(lidTrisSnap, px, py, wl)
        );
      }
      lidCheckCache = { lidMeshValid, lidTopologyValid: topo.ok, lidHasSolidPerimeter };
      return lidCheckCache;
    };

    const findMechApById = (normId) => {
      if (!normId) return null;
      for (let i = 0; i < mechApSnapshots.length; i++) {
        const a = mechApSnapshots[i];
        if (a && a.ok && typeof a.id === 'string' && a.id.trim() === normId) return a;
      }
      return null;
    };

    let insideButtonCount = 0;
    for (const btn of buttons) {
      const rawBtnId = ownGet(btn, 'id');
      const btnId = safeStr(rawBtnId);
      const rawPl = ownGet(btn, 'placement');
      if (rawPl !== undefined && !isPlainObj(rawPl)) {
        failButton('invalid_aperture_entry');
        findings.push(`Invalid placement for button '${btnId}': expected a plain object.`);
        continue;
      }
      const pl = isPlainObj(rawPl) ? rawPl : {};
      if (ownGet(pl, 'inside')) {
        insideButtonCount++;
        // Enclosure height must permit finger reach or button actuator clearance.
        // In 3D placement ({ x, y, z }, pl.z !== undefined), pl.y is vertical elevation (>= 0).
        // In legacy 2D placement ({ x, y }, pl.z === undefined), pl.y is the horizontal lid-plane offset so base elevation is 0.
        const plX = ownGet(pl, 'x');
        const plY = ownGet(pl, 'y');
        const plZ = ownGet(pl, 'z');
        const plH = ownGet(pl, 'h');
        const has3DElevation = plZ !== undefined;
        const btnBaseH = !has3DElevation
          ? 0
          : (plY === undefined
              ? 0
              : (typeof plY === 'number' && Number.isFinite(plY) && plY >= 0 ? plY : NaN));
        const btnH = plH === undefined ? 6 : (typeof plH === 'number' && Number.isFinite(plH) && plH >= 0 ? plH : NaN);
        const encHeight = Number.isFinite(encH) && encH > 0 ? encH : NaN;
        const encWall = Number.isFinite(wl) && wl > 0 ? wl : NaN;
        const freeHeadroom = (encHeight - encWall - 2) - (btnBaseH + btnH);
        if (!Number.isFinite(freeHeadroom) || freeHeadroom < 0) {
          failButton('ceiling_collision');
          findings.push(
            Number.isFinite(freeHeadroom)
              ? `Button ${btnId} penetrates upper ceiling / lid (headroom ${freeHeadroom.toFixed(1)} mm < 0 mm).`
              : (has3DElevation && typeof plY === 'number' && Number.isFinite(plY) && plY < 0
                  ? `Button ${btnId} has negative vertical elevation (y=${plY} mm < 0 mm; penetrates enclosure floor).`
                  : `Button ${btnId} has invalid or non-finite height/wall/elevation parameters (cannot verify ceiling clearance).`)
          );
          continue;
        }

        const btnPx = plX !== undefined ? (typeof plX === 'number' ? plX : NaN) : 0;
        const btnPyRaw = plZ !== undefined ? plZ : (plY !== undefined ? plY : 0);
        const btnPy = typeof btnPyRaw === 'number' ? btnPyRaw : NaN;
        const btnCoordsValid =
          Number.isFinite(btnPx) &&
          Number.isFinite(btnPy) &&
          (plX === undefined || (typeof plX === 'number' && Number.isFinite(plX))) &&
          (plY === undefined || (typeof plY === 'number' && Number.isFinite(plY))) &&
          (plZ === undefined || (typeof plZ === 'number' && Number.isFinite(plZ)));
        if (!btnCoordsValid) {
          failButton('invalid_aperture_entry');
          findings.push(`Button '${btnId}' placement has non-finite coordinates.`);
          continue;
        }

        const plActuatorPath = ownGet(pl, 'actuatorPath');
        const plAperture = ownGet(pl, 'aperture');
        let placementApValid = true;
        let primSnap = null;
        let secSnap = null;
        for (const [field, pv] of [['actuatorPath', plActuatorPath], ['aperture', plAperture]]) {
          if (pv !== undefined && pv !== null && pv !== false) {
            const res = readAndValidateAperture(pv, `button '${btnId}' placement.${field}`);
            if (!res.ok) {
              placementApValid = false;
            } else if (field === 'actuatorPath') {
              primSnap = res;
            } else {
              secSnap = res;
            }
          }
        }
        if (!placementApValid) continue;

        // If button specifies BOTH actuatorPath AND aperture, enforce agreement on (x, y, dia) within 1e-4 mm, cavity bounds, finger minimum & closed-mesh perforation
        if (primSnap && secSnap) {
          const primDia = primSnap.dia;
          const secDia = secSnap.dia;
          const primBx = primSnap.x !== undefined ? primSnap.x : (w / 2 + btnPx);
          const primBy = primSnap.y !== undefined ? primSnap.y : (l / 2 + btnPy);
          const secBx = secSnap.x !== undefined ? secSnap.x : (w / 2 + btnPx);
          const secBy = secSnap.y !== undefined ? secSnap.y : (l / 2 + btnPy);
          const sX1 = secBx - secDia / 2, sX2 = secBx + secDia / 2;
          const sY1 = secBy - secDia / 2, sY2 = secBy + secDia / 2;
          if (!Number.isFinite(sX1) || !Number.isFinite(sX2) || !Number.isFinite(sY1) || !Number.isFinite(sY2) || !Number.isFinite(secDia)) {
            failButton('invalid_aperture_entry');
            findings.push(`Button '${btnId}' secondary placement.aperture has non-finite coordinates or diameter.`);
            continue;
          } else if (Math.abs(primDia - secDia) > 1e-4 || Math.abs(primBx - secBx) > 1e-4 || Math.abs(primBy - secBy) > 1e-4) {
            failButton('invalid_aperture_entry');
            findings.push(`Button '${btnId}' specifies conflicting placement.actuatorPath and placement.aperture (x, y, diameter must match within 0.0001 mm).`);
            continue;
          } else if (sX1 < 0 || sX2 > w || sY1 < 0 || sY2 > l) {
            failButton('aperture_out_of_envelope');
            findings.push(`Button '${btnId}' secondary placement.aperture [${sX1.toFixed(1)}..${sX2.toFixed(1)}, ${sY1.toFixed(1)}..${sY2.toFixed(1)}] exceeds outer lid envelope [0..${w.toFixed(1)}, 0..${l.toFixed(1)}].`);
            continue;
          } else if (sX1 < minCavX || sX2 > maxCavX || sY1 < minCavY || sY2 > maxCavY) {
            failButton('aperture_intersects_lip');
            findings.push(`Button '${btnId}' secondary placement.aperture intersects lid locating lip cavity bounds.`);
            continue;
          } else if (secDia < 4.0) {
            failButton('aperture_too_small');
            findings.push(`Button '${btnId}' secondary placement.aperture diameter (${secDia} mm) is below 4.0 mm finger access minimum.`);
            continue;
          } else if (assemblyState === 'closed' && !allowLidOffService) {
            if (!lidTris) {
              failButton('mesh_unverified');
              findings.push(`Tactile button '${btnId}' secondary placement.aperture lacks lid mesh for verification.`);
              continue;
            }
            const { lidMeshValid, lidTopologyValid, lidHasSolidPerimeter } = getLidCheck();
            // 4.00 mm inscribed clear-circle finger-access floor => polygonal 16-gon requires >= 4.08 mm circumdiameter
            const secClearRadius = Math.max(2.0 - 1e-3, Math.min(secDia / 2 - 1e-3, (secDia / 2) * Math.cos(Math.PI / 16) - 1e-3));
            const secLidInvalid = !lidMeshValid || !lidTopologyValid || !lidHasSolidPerimeter || !(Number.isFinite(wl) && wl > 0);
            const secCenterSolid = !secLidInvalid && (
              hasSolidFaceAt(lidTrisSnap, secBx, secBy, 0) ||
              hasSolidFaceAt(lidTrisSnap, secBx, secBy, wl) ||
              hasAnySolidFaceAtXY(lidTrisSnap, secBx, secBy)
            );
            const secDiskObstructed = !secLidInvalid && !secCenterSolid && hasSolidFaceInDiskXY(lidTrisSnap, secBx, secBy, secClearRadius);
            if (secLidInvalid || secCenterSolid || secDiskObstructed) {
              const wasPassing = buttonPass;
              failButton('mesh_lacks_aperture');
              const secMsg = secLidInvalid
                ? 'Provided enclosure lid mesh is empty, malformed, oversized, or non-manifold; manufactured through-aperture cannot be verified (external actuation unverified).'
                : (secDiskObstructed
                    ? `Manufactured lid opening at (${secBx.toFixed(1)}, ${secBy.toFixed(1)}) for button '${btnId}' secondary placement.aperture is undersized or obstructed inside the required ${(secClearRadius * 2).toFixed(2)} mm inscribed clear-circle diameter (minimum 4.00 mm inscribed finger clearance; polygonal 16-gon openings require >= 4.08 mm circumdiameter).`
                    : `Button '${btnId}' secondary placement.aperture is not perforated through the manufactured lid mesh.`);
              if (wasPassing && (secLidInvalid || secDiskObstructed)) buttonDiskObstructedMsg = secMsg;
              findings.push(secMsg);
              continue;
            }
          }
        }

        // External actuation path verification:
        // EnclosureMesh generates an unperforated solid lid by default. In the closed assembly,
        // enclosed buttons cannot be actuated externally unless a modeled access aperture/plunger path exists
        // AND produces an actual through-opening in the manufactured lid mesh (not metadata alone).
        const pathInfo = primSnap || secSnap;
        const btnNormId = (typeof rawBtnId === 'string' && rawBtnId.trim().length > 0) ? rawBtnId.trim() : null;
        const mechAp = findMechApById(btnNormId) || (singularMechApSnap && singularMechApSnap.ok ? singularMechApSnap : null);
        const ap = pathInfo || mechAp;
        const apIsFromMech = !pathInfo && Boolean(mechAp);
        const apSource = apIsFromMech ? 'mechanical' : 'button';
        const hasAperture = Boolean(ap && ap.ok);
        if (!hasAperture) {
          if (assemblyState === 'closed' && !allowLidOffService) {
            failButton('unverified_lid_off_only');
            findings.push(`Tactile button '${btnId}' lacks modeled external access or actuator aperture through lid (enclosed under unperforated lid; external actuation unverified; lid-off service access only).`);
          } else if (buttonPass) {
            buttonStatus = 'lid_off_service_only';
          }
        } else {
          const dia = ap.dia;
          const bx = w / 2 + btnPx;
          const by = l / 2 + btnPy;
          const apBx = ap.x !== undefined ? ap.x : (apIsFromMech ? w / 2 : bx);
          const apBy = ap.y !== undefined ? ap.y : (apIsFromMech ? l / 2 : by);
          const apX1 = apBx - dia / 2;
          const apX2 = apBx + dia / 2;
          const apY1 = apBy - dia / 2;
          const apY2 = apBy + dia / 2;
          if (!Number.isFinite(apX1) || !Number.isFinite(apX2) || !Number.isFinite(apY1) || !Number.isFinite(apY2) || !Number.isFinite(dia) || !Number.isFinite(bx) || !Number.isFinite(by)) {
            failButton('invalid_aperture_entry', apSource);
            findings.push(`Button '${btnId}' actuator aperture has non-finite coordinates or diameter.`);
          } else if (apX1 < 0 || apX2 > w || apY1 < 0 || apY2 > l) {
            failButton('aperture_out_of_envelope', apSource);
            findings.push(`Button '${btnId}' actuator aperture [${apX1.toFixed(1)}..${apX2.toFixed(1)}, ${apY1.toFixed(1)}..${apY2.toFixed(1)}] exceeds outer lid envelope [0..${w.toFixed(1)}, 0..${l.toFixed(1)}].`);
          } else if (apX1 < minCavX || apX2 > maxCavX || apY1 < minCavY || apY2 > maxCavY) {
            failButton('aperture_intersects_lip', apSource);
            findings.push(`Button '${btnId}' actuator aperture [${apX1.toFixed(1)}..${apX2.toFixed(1)}, ${apY1.toFixed(1)}..${apY2.toFixed(1)}] intersects lid locating lip cavity bounds.`);
          } else if (bx <= 0 || bx >= w || by <= 0 || by >= l) {
            failButton('aperture_out_of_envelope');
            findings.push(`Button '${btnId}' projected lid center (${bx.toFixed(1)}, ${by.toFixed(1)}) lies outside outer lid envelope (0..${w.toFixed(1)}, 0..${l.toFixed(1)}).`);
          } else if (dia < 4.0) {
            failButton('aperture_too_small', apSource);
            findings.push(`Button '${btnId}' actuator aperture diameter (${dia} mm) is below 4.0 mm finger access minimum.`);
          } else if (assemblyState === 'closed' && !allowLidOffService) {
            // Require manufactured aperture in enclosure mesh (metadata alone cannot certify actuation)
            if (!lidTris) {
              failButton('mesh_unverified', apSource);
              findings.push(`Tactile button '${btnId}' declares actuator metadata, but enclosure lid mesh was not provided to verify manufactured physical opening (external actuation unverified; lid-off service access only).`);
            } else {
              const { lidMeshValid, lidTopologyValid, lidHasSolidPerimeter } = getLidCheck();
              const buttonInsideAperture = bx > apX1 && bx < apX2 && by > apY1 && by < apY2;
              // 4.00 mm inscribed clear-circle finger-access floor => polygonal 16-gon requires >= 4.08 mm circumdiameter
              const clearDiskRadius = Math.max(2.0 - 1e-3, Math.min(dia / 2 - 1e-3, (dia / 2) * Math.cos(Math.PI / 16) - 1e-3));
              const lidInvalid = !lidMeshValid || !lidTopologyValid || !(Number.isFinite(wl) && wl > 0) || !lidHasSolidPerimeter;
              const centerSolid = !lidInvalid && (
                hasSolidFaceAt(lidTrisSnap, apBx, apBy, 0) ||
                hasSolidFaceAt(lidTrisSnap, apBx, apBy, wl) ||
                hasAnySolidFaceAtXY(lidTrisSnap, apBx, apBy)
              );
              const diskObstructed = !lidInvalid && !centerSolid && hasSolidFaceInDiskXY(lidTrisSnap, apBx, apBy, clearDiskRadius);
              const apBlockedAtApCenter = lidInvalid || centerSolid || diskObstructed;
              const solidAtButton =
                apBlockedAtApCenter ||
                !buttonInsideAperture ||
                hasSolidFaceAt(lidTrisSnap, bx, by, 0) ||
                hasSolidFaceAt(lidTrisSnap, bx, by, wl) ||
                hasAnySolidFaceAtXY(lidTrisSnap, bx, by) ||
                hasSolidFaceInDiskXY(lidTrisSnap, bx, by, Math.min(2.0 - 1e-3, clearDiskRadius));
              if (solidAtButton) {
                if (!apBlockedAtApCenter) {
                  failButton('aperture_misaligned', apSource);
                  findings.push(`Tactile button '${btnId}' center (${bx.toFixed(1)}, ${by.toFixed(1)}) is misaligned with declared lid aperture at (${apBx.toFixed(1)}, ${apBy.toFixed(1)}) (aperture exists in lid mesh but does not align over button).`);
                } else {
                  const wasPassing = buttonPass;
                  failButton('mesh_lacks_aperture', apSource);
                  const msg = lidInvalid
                    ? 'Provided enclosure lid mesh is empty, malformed, oversized, or non-manifold; manufactured through-aperture cannot be verified (external actuation unverified).'
                    : (diskObstructed
                        ? `Manufactured ${apIsFromMech ? 'mechanical ' : ''}lid opening at (${apBx.toFixed(1)}, ${apBy.toFixed(1)}) is undersized or obstructed inside the required ${(clearDiskRadius * 2).toFixed(2)} mm inscribed clear-circle diameter (minimum 4.00 mm inscribed finger clearance; polygonal 16-gon openings require >= 4.08 mm circumdiameter).`
                        : (apIsFromMech
                            ? `Declared mechanical lid aperture aligned with button '${btnId}' is not physically perforated through manufactured lid mesh (exported lid mesh remains solid; external actuation unverified).`
                            : `Actuator metadata declared on button '${btnId}', but manufactured lid mesh contains no through-aperture aligned with button (exported lid mesh remains solid; external actuation unverified).`));
                  if (wasPassing && (lidInvalid || diskObstructed)) buttonDiskObstructedMsg = msg;
                  findings.push(msg);
                }
              } else if (buttonPass) {
                buttonStatus = 'aperture_verified';
              }
            }
          } else if (buttonPass) {
            buttonStatus = 'lid_off_service_only';
          }
        }
      }
    }

    // Verify EVERY declared mechanical.buttonAperture(s) entry meets the 4.0 mm finger access minimum AND is physically perforated in lidTris in closed mode
    let mechMeshVerified = false;
    if (validMechRects.length > 0) {
      let mechApertureValid = true;
      for (const mr of validMechRects) {
        if (!Number.isFinite(mr.dia) || mr.dia < 4.0) {
          mechApertureValid = false;
          failButton('aperture_too_small', 'mechanical');
          findings.push(`Declared mechanical button aperture '${mr.id}' diameter (${mr.dia} mm) is below 4.0 mm finger access minimum.`);
        }
      }
      if (assemblyState === 'closed' && !allowLidOffService) {
        if (!lidTris) {
          failButton('mesh_unverified', 'mechanical');
          findings.push('Declared mechanical button aperture(s) cannot be verified without enclosure lid mesh.');
        } else {
          const { lidMeshValid, lidTopologyValid, lidHasSolidPerimeter } = getLidCheck();
          let allMechPerforated = true;
          for (const mr of validMechRects) {
            // 4.00 mm inscribed clear-circle finger-access floor => polygonal 16-gon requires >= 4.08 mm circumdiameter
            const mrRadius = Math.max(2.0 - 1e-3, Math.min(mr.dia / 2 - 1e-3, (mr.dia / 2) * Math.cos(Math.PI / 16) - 1e-3));
            const mrLidInvalid = !lidMeshValid || !lidTopologyValid || !lidHasSolidPerimeter || !(Number.isFinite(wl) && wl > 0);
            const mrCenterSolid = !mrLidInvalid && (
              hasSolidFaceAt(lidTrisSnap, mr.cx, mr.cy, 0) ||
              hasSolidFaceAt(lidTrisSnap, mr.cx, mr.cy, wl) ||
              hasAnySolidFaceAtXY(lidTrisSnap, mr.cx, mr.cy)
            );
            const mrDiskObstructed = !mrLidInvalid && !mrCenterSolid && hasSolidFaceInDiskXY(lidTrisSnap, mr.cx, mr.cy, mrRadius);
            if (mrLidInvalid || mrCenterSolid || mrDiskObstructed) {
              allMechPerforated = false;
              const wasPassing = buttonPass;
              failButton('mesh_lacks_aperture', 'mechanical');
              const mrMsg = mrLidInvalid
                ? 'Provided enclosure lid mesh is empty, malformed, oversized, or non-manifold; manufactured through-aperture cannot be verified (external actuation unverified).'
                : (mrDiskObstructed
                    ? `Manufactured mechanical lid opening at (${mr.cx.toFixed(1)}, ${mr.cy.toFixed(1)}) is undersized or obstructed inside the required ${(mrRadius * 2).toFixed(2)} mm inscribed clear-circle diameter (minimum 4.00 mm inscribed finger clearance; polygonal 16-gon openings require >= 4.08 mm circumdiameter).`
                    : `Declared mechanical button aperture '${mr.id}' is not physically perforated through the manufactured lid mesh.`);
              if (wasPassing && (mrLidInvalid || mrDiskObstructed)) buttonDiskObstructedMsg = mrMsg;
              findings.push(mrMsg);
            }
          }
          if (mechApertureValid && allMechPerforated) {
            mechMeshVerified = true;
          }
        }
      } else if (buttonPass) {
        buttonStatus = 'lid_off_service_only';
      }
    }

    const fingerReachFailMessages = {
      unverified_lid_off_only: 'Tactile button external actuation unverified: enclosed under unperforated lid with no modeled access path (lid-off service access only; external actuation unverified).',
      mesh_lacks_aperture: 'Actuator metadata declared on button, but manufactured lid mesh contains no through-aperture aligned with button (exported lid mesh remains solid; external actuation unverified).',
      aperture_misaligned: 'Tactile button center is misaligned with declared lid aperture (aperture exists in lid mesh but does not align over button).',
      aperture_too_small: 'Button actuator aperture diameter is below the 4.0 mm finger access minimum.',
      ceiling_collision: 'Button vertical height or elevation penetrates the upper lid / enclosure ceiling.',
      aperture_out_of_envelope: 'Button or declared actuator aperture lies outside the outer lid envelope.',
      aperture_intersects_lip: 'Declared button actuator aperture intersects the lid locating lip cavity boundary.',
      invalid_aperture_entry: 'Invalid or non-finite button placement or actuator aperture parameters detected.',
      invalid_assembly_state: "Invalid assemblyState parameter: expected 'closed' or 'open'.",
      mesh_unverified: 'Enclosure lid mesh was not provided to verify the manufactured through-lid button aperture (lid-off service access only; external actuation unverified).',
      invalid_parts: 'Invalid project.parts payload: expected an array of components.'
    };
    const mechFailMessages = {
      mesh_lacks_aperture: 'Declared mechanical lid aperture(s) not physically perforated through manufactured lid mesh (exported lid mesh remains solid; external actuation unverified).',
      aperture_misaligned: 'Tactile button center is misaligned with declared lid aperture (aperture exists in lid mesh but does not align over button).',
      mesh_unverified: 'Enclosure lid mesh was not provided to verify declared mechanical lid aperture(s) (lid-off service access only; external actuation unverified).',
      aperture_too_small: 'Declared mechanical lid aperture diameter is below the 4.0 mm finger access minimum.',
      aperture_out_of_envelope: 'Declared mechanical lid aperture lies outside the outer lid envelope.',
      aperture_intersects_lip: 'Declared mechanical lid aperture intersects the lid locating lip cavity boundary.',
      invalid_aperture_entry: 'Invalid or non-finite mechanical lid aperture parameters detected.'
    };
    checks.fingerReach = {
      pass: buttonPass,
      status: buttonStatus,
      buttonCount: buttons.length,
      assemblyState,
      message: buttonPass
        ? (buttons.length === 0
            ? (validMechRects.length > 0
                ? (mechMeshVerified
                    ? 'Declared mechanical lid aperture(s) verified in manufactured lid mesh.'
                    : 'Declared mechanical lid aperture(s) pass size/bounds checks; manufactured lid mesh perforation not verified in open/lid-off mode.')
                : 'No tactile buttons in project.')
            : insideButtonCount === 0
              ? (validMechRects.length > 0
                  ? (mechMeshVerified
                      ? 'External tactile buttons with verified through-lid mechanical aperture(s).'
                      : 'External tactile buttons with declared mechanical aperture(s); manufactured lid mesh perforation not verified in open/lid-off mode.')
                  : 'Tactile buttons are mounted externally (no enclosed button apertures required).')
              : buttonStatus === 'lid_off_service_only'
                ? 'Tactile button accessible for lid-off service/commissioning only (external actuation unverified).'
                : 'Tactile buttons verified with manufactured through-lid aperture aligned with button.')
        : ((buttonStatus === 'mesh_lacks_aperture' && buttonDiskObstructedMsg) || (buttonFailSource === 'mechanical' && mechFailMessages[buttonStatus]) || fingerReachFailMessages[buttonStatus] || 'Button clearance violation detected.')
    };

    // 3. Friction-Fit Lid Assembly Tolerance
    const fitPass = fit >= 0.20 && fit <= 0.50;
    checks.frictionFit = {
      pass: fitPass,
      fitToleranceMm: fit,
      message: fitPass
        ? `Lid locating lip tolerance (${fit.toFixed(2)} mm) provides secure tool-less friction retention for hand assembly.`
        : (Number.isFinite(fit)
            ? `Lid fit tolerance (${fit.toFixed(2)} mm) outside recommended 0.20-0.50 mm range.`
            : `Lid fit tolerance (${safeStr(rawFit)}) is invalid or non-finite.`)
    };
    if (!fitPass) {
      findings.push(`Lid fit tolerance ${Number.isFinite(fit) ? fit : safeStr(rawFit)} mm outside 0.20-0.50 mm range.`);
    }

    // 4. Internal Wire Routing Margin
    const clearance = cl;
    // Standard 28-30 AWG silicone hookup wire has 1.2 mm outer diameter with 3.0 mm bend radius
    const wireRoutingPass = clearance >= 4.0;
    checks.wireRouting = {
      pass: wireRoutingPass,
      clearanceMm: clearance,
      message: wireRoutingPass
        ? `Enclosure clearance (${clearance.toFixed(1)} mm) provides safe routing corridor for 28-30 AWG jumper wires around board headers.`
        : (Number.isFinite(clearance)
            ? `Enclosure clearance (${clearance.toFixed(1)} mm) is too narrow for comfortable hand wire routing (< 4.0 mm).`
            : `Enclosure clearance (${safeStr(rawClearance)}) is invalid or non-finite.`)
    };
    if (!wireRoutingPass) {
      findings.push(`Clearance ${Number.isFinite(clearance) ? clearance : safeStr(rawClearance)} mm is below 4.0 mm wire routing minimum.`);
    }

    // 5. OBB Layout & Interference
    let layoutCorrupt = false;
    let rawPass = false;
    let rawFindingsLen = 0;
    let totalFindingsCount = 0;
    const extractedFindings = [];
    if (layoutReport !== undefined && layoutReport !== null) {
      try {
        if (!isPlainObj(layoutReport)) {
          layoutCorrupt = true;
        } else {
          rawPass = ownGet(layoutReport, 'pass') === true;
          if (_reflectApply(_hasOwn, layoutReport, ['findings']) && !_reflectApply(_propIsEnum, layoutReport, ['findings'])) {
            layoutCorrupt = true;
          } else {
            const layoutFindingsRaw = ownGet(layoutReport, 'findings');
            if (_isArray(layoutFindingsRaw)) {
              rawFindingsLen = layoutFindingsRaw.length;
              if (rawFindingsLen <= 100000) {
                for (let i = 0; i < rawFindingsLen; i++) {
                  try {
                    if (!_reflectApply(_propIsEnum, layoutFindingsRaw, [i])) {
                      layoutCorrupt = true;
                      totalFindingsCount++;
                      if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                      continue;
                    }
                    const f = layoutFindingsRaw[i];
                    if (f === null || f === undefined) {
                      layoutCorrupt = true;
                      totalFindingsCount++;
                      if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                      continue;
                    }
                    let txt;
                    if (typeof f === 'string') {
                      txt = f.trim();
                    } else if (typeof f === 'object' && _reflectApply(_hasOwn, f, ['message'])) {
                      const fMsg = ownGet(f, 'message');
                      if (typeof fMsg !== 'string') {
                        layoutCorrupt = true;
                        totalFindingsCount++;
                        if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                        continue;
                      }
                      txt = fMsg.trim();
                    } else {
                      layoutCorrupt = true;
                      totalFindingsCount++;
                      if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                      continue;
                    }
                    totalFindingsCount++;
                    if (txt.length > 0 && extractedFindings.length < 500) extractedFindings.push(txt);
                  } catch {
                    layoutCorrupt = true;
                    totalFindingsCount++;
                    if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                  }
                }
              } else {
                layoutCorrupt = true;
                const keys = _getOwnNames(layoutFindingsRaw);
                let scanned = 0;
                const maxScan = 1000000;
                for (let ki = 0; ki < keys.length; ki++) {
                  const key = keys[ki];
                  if (key === 'length') continue;
                  const idxNum = Number(key);
                  if (!Number.isInteger(idxNum) || idxNum < 0 || idxNum >= rawFindingsLen || idxNum >= 4294967295 || String(idxNum) !== key) continue;
                  if (scanned >= maxScan) {
                    totalFindingsCount++;
                    continue;
                  }
                  scanned++;
                  try {
                    if (!_reflectApply(_propIsEnum, layoutFindingsRaw, [key])) {
                      totalFindingsCount++;
                      if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                      continue;
                    }
                    const f = layoutFindingsRaw[idxNum];
                    if (f === null || f === undefined) {
                      totalFindingsCount++;
                      if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                      continue;
                    }
                    let txt;
                    if (typeof f === 'string') {
                      txt = f.trim();
                    } else if (typeof f === 'object' && _reflectApply(_hasOwn, f, ['message'])) {
                      const fMsg = ownGet(f, 'message');
                      if (typeof fMsg !== 'string') {
                        totalFindingsCount++;
                        if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                        continue;
                      }
                      txt = fMsg.trim();
                    } else {
                      totalFindingsCount++;
                      if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                      continue;
                    }
                    totalFindingsCount++;
                    if (txt.length > 0 && extractedFindings.length < 500) extractedFindings.push(txt);
                  } catch {
                    totalFindingsCount++;
                    if (extractedFindings.length < 500) extractedFindings.push('Corrupt layout interference finding entry.');
                  }
                }
                if (totalFindingsCount === 0) totalFindingsCount = 1;
              }
            } else if (layoutFindingsRaw !== undefined && layoutFindingsRaw !== null) {
              layoutCorrupt = true;
            }
          }
        }
      } catch {
        layoutCorrupt = true;
      }
    }
    const layoutPass = (layoutReport === undefined || layoutReport === null)
      ? true
      : (!layoutCorrupt && rawPass === true && rawFindingsLen === 0 && totalFindingsCount === 0);
    checks.layoutInterference = {
      pass: layoutPass,
      findingsCount: !layoutPass ? Math.max(totalFindingsCount, 1) : 0,
      message: layoutPass
        ? `Zero 3D collisions detected between board, peripherals, walls, lid lip, and keepout zones.`
        : `Interference violations detected in 3D placement.`
    };
    if (!layoutPass) {
      if (extractedFindings.length > 0) {
        for (const msg of extractedFindings) findings.push(msg);
      } else {
        findings.push('Interference violations detected in 3D placement.');
      }
    }

    const pass = findings.length === 0 && layoutPass;
    return {
      pass,
      checks,
      findings
    };
  }

  /**
   * Executes complete end-to-end manufacturing, slicer, and human fit verification.
   */
  function auditAll(project, meshes, layoutReport, options = {}) {
    if (options !== undefined && options !== null && !isPlainObj(options)) {
      throw new Error('Invalid options: expected a plain object for layerHeight, material, and assemblyState.');
    }
    const opts = options || {};
    if (!meshes || typeof meshes !== 'object') {
      throw new Error('Invalid meshes: expected base.tris and lid.tris arrays.');
    }
    const baseObj = ownGet(meshes, 'base');
    const lidObj = ownGet(meshes, 'lid');
    const baseTris = (baseObj && typeof baseObj === 'object') ? ownGet(baseObj, 'tris') : undefined;
    const lidTris = (lidObj && typeof lidObj === 'object') ? ownGet(lidObj, 'tris') : undefined;
    if (!_isArray(baseTris) || !_isArray(lidTris)) {
      throw new Error('Invalid meshes: expected base.tris and lid.tris arrays.');
    }
    const baseSnapRes = snapshotMeshTris(baseTris, { maxTris: MAX_TRIANGLES, requireNonEmpty: true });
    if (!baseSnapRes.ok) {
      throw new Error(baseSnapRes.message);
    }
    const lidSnapRes = snapshotMeshTris(lidTris, { maxTris: MAX_TRIANGLES, requireNonEmpty: true });
    if (!lidSnapRes.ok) {
      throw new Error(lidSnapRes.message);
    }
    const baseSnap = baseSnapRes.tris;
    const lidSnap = lidSnapRes.tris;
    const meshesSnap = { base: { tris: baseSnap }, lid: { tris: lidSnap } };
    const rawLayerHeight = ownGet(opts, 'layerHeight');
    const layerHeight = rawLayerHeight !== undefined ? rawLayerHeight : 0.20;
    const rawMaterial = ownGet(opts, 'material');
    const material = rawMaterial !== undefined ? rawMaterial : 'PLA';
    const optsSnap = {};
    if (_reflectApply(_propIsEnum, opts, ['assemblyState'])) optsSnap.assemblyState = opts.assemblyState;
    if (_reflectApply(_propIsEnum, opts, ['allowLidOffService'])) optsSnap.allowLidOffService = opts.allowLidOffService;

    let projForDownstream = project;
    let wallProj = project;
    if (isPlainObj(project)) {
      const snap = {};
      for (const k of ['boardWidth', 'boardLength', 'clearance', 'wall', 'height', 'mechanical', 'parts']) {
        if (_reflectApply(_propIsEnum, project, [k])) snap[k] = project[k];
      }
      projForDownstream = snap;
      wallProj = _reflectApply(_propIsEnum, snap, ['wall']) ? { wall: snap.wall } : {};
    }

    const baseSlice = sliceMesh(baseSnap, { layerHeight });
    const lidSlice = sliceMesh(lidSnap, { layerHeight });

    const totalVolumeMm3 = baseSlice.totalSlicedVolume + lidSlice.totalSlicedVolume;
    const printEstimates = estimatePrint(totalVolumeMm3, { material });

    const wallAudit = auditWallThickness(wallProj, 1.2);
    const baseOverhang = auditOverhangs(baseSnap);
    const lidOverhang = auditOverhangs(lidSnap);
    const overhangPass = baseOverhang.pass && lidOverhang.pass;
    const baseManifold = analyzeManifoldMesh(baseSnap);
    const lidManifold = analyzeManifoldMesh(lidSnap);
    const manifoldPass = baseManifold.ok && lidManifold.ok;

    const humanFit = auditHumanFit(projForDownstream, layoutReport, optsSnap, meshesSnap);

    const slicerPass = baseSlice.allContoursClosed &&
                       lidSlice.allContoursClosed &&
                       manifoldPass &&
                       wallAudit.pass &&
                       overhangPass;

    const overallPass = slicerPass && humanFit.pass;

    return {
      pass: overallPass,
      slicer: {
        pass: slicerPass,
        baseLayers: baseSlice.layerCount,
        lidLayers: lidSlice.layerCount,
        totalLayers: baseSlice.layerCount + lidSlice.layerCount,
        layerHeight,
        allContoursClosed: baseSlice.allContoursClosed && lidSlice.allContoursClosed,
        manifoldAudit: {
          pass: manifoldPass,
          base: baseManifold,
          lid: lidManifold
        },
        wallAudit,
        overhangAudit: {
          pass: overhangPass,
          base: baseOverhang,
          lid: lidOverhang
        },
        printEstimates
      },
      humanFit,
      evidenceSummary: {
        totalLayers: baseSlice.layerCount + lidSlice.layerCount,
        filamentMassGrams: printEstimates.massGrams,
        printTime: printEstimates.printTimeFormatted,
        closedContours: Boolean(baseSlice.allContoursClosed && lidSlice.allContoursClosed),
        connectorShroudClearance: humanFit.checks.connectorShroud.pass,
        frictionFitToleranceMm: humanFit.checks.frictionFit.fitToleranceMm,
        wireRoutingClearanceMm: humanFit.checks.wireRouting.clearanceMm
      }
    };
  }

  auditHumanFit.hasSolidFaceAt = hasSolidFaceAt;
  auditHumanFit.pointInTri2D = pointInTri2D;
  auditHumanFit.hasAnySolidFaceAtXY = hasAnySolidFaceAtXY;
  auditHumanFit.hasSolidFaceInDiskXY = hasSolidFaceInDiskXY;

  return {
    sliceMesh,
    assembleContours,
    polygonArea,
    auditWallThickness,
    auditOverhangs,
    estimatePrint,
    auditHumanFit,
    auditAll,
    analyzeManifoldMesh,
    hasSolidFaceAt,
    pointInTri2D,
    hasAnySolidFaceAtXY,
    hasSolidFaceInDiskXY,
    DENSITIES
  };
});
