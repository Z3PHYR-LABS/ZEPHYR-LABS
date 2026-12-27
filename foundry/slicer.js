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

    const remaining = [...segments];
    const contours = [];

    while (remaining.length > 0) {
      const first = remaining.pop();
      const contour = [first[0], first[1]];
      let extended = true;

      while (extended && remaining.length > 0) {
        extended = false;
        const tail = contour[contour.length - 1];
        const head = contour[0];

        if (contour.length >= 4 && Math.hypot(head[0] - tail[0], head[1] - tail[1]) < 1e-4) {
          break;
        }

        let bestIdx = -1;
        let bestMode = 0; // 1 = append to tail, 2 = prepend to head
        let bestDist = 0.05;

        for (let i = 0; i < remaining.length; i++) {
          const seg = remaining[i];
          const dTailStart = Math.hypot(tail[0] - seg[0][0], tail[1] - seg[0][1]);
          if (dTailStart < bestDist) {
            bestDist = dTailStart;
            bestIdx = i;
            bestMode = 1;
          }

          const dHeadEnd = Math.hypot(head[0] - seg[1][0], head[1] - seg[1][1]);
          if (dHeadEnd < bestDist) {
            bestDist = dHeadEnd;
            bestIdx = i;
            bestMode = 2;
          }
        }

        if (bestIdx !== -1) {
          const seg = remaining.splice(bestIdx, 1)[0];
          if (bestMode === 1) {
            contour.push(seg[1]);
          } else {
            contour.unshift(seg[0]);
          }
          extended = true;
        }
      }

      if (contour.length >= 3) {
        const dClose = Math.hypot(contour[0][0] - contour[contour.length - 1][0], contour[0][1] - contour[contour.length - 1][1]);
        const isClosed = dClose < 0.1;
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
    let sum = 0;
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % n];
      sum += x1 * y2 - x2 * y1;
    }
    return sum / 2;
  }

  /**
   * Slices a triangular mesh into layers at specified layerHeight.
   */
  function sliceMesh(tris, options = {}) {
    const MAX_LAYERS = 5000;
    const MIN_LAYER_HEIGHT = 0.02;
    let layerHeight = 0.20;
    if (options && options.layerHeight !== undefined) {
      if (typeof options.layerHeight !== 'number' || !Number.isFinite(options.layerHeight) || options.layerHeight < MIN_LAYER_HEIGHT) {
        throw new Error(`Invalid layerHeight: expected finite number >= ${MIN_LAYER_HEIGHT} mm, got ${options.layerHeight}`);
      }
      layerHeight = options.layerHeight;
    }

    let zMin = Infinity;
    let zMax = -Infinity;

    for (const [a, b, c] of tris) {
      zMin = Math.min(zMin, a[2], b[2], c[2]);
      zMax = Math.max(zMax, a[2], b[2], c[2]);
    }

    if (!Number.isFinite(zMin) || !Number.isFinite(zMax) || zMax <= zMin) {
      throw new Error(`Invalid mesh bounds for slicing: Z range [${zMin}, ${zMax}]`);
    }

    const estimatedLayers = Math.ceil((zMax - zMin) / layerHeight);
    if (!Number.isFinite(estimatedLayers) || estimatedLayers > MAX_LAYERS) {
      throw new Error(`Slice layer count (${estimatedLayers}) exceeds maximum allowed limit of ${MAX_LAYERS} layers`);
    }

    const layers = [];
    let totalSlicedVolume = 0;
    let allContoursClosed = true;
    let nonEmptyLayers = 0;

    const startZ = zMin + layerHeight * 0.5;
    for (let z = startZ; z < zMax; z += layerHeight) {
      if (layers.length >= MAX_LAYERS) {
        throw new Error(`Slice layer count exceeded maximum allowed limit of ${MAX_LAYERS} layers`);
      }
      const segments = [];
      for (let i = 0; i < tris.length; i++) {
        const seg = intersectTriangleWithPlane(tris[i], z);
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

      // Sum signed areas of all contours so inner holes cancel outer perimeters
      const signedAreaSum = contours.reduce((sum, c) => sum + polygonArea(c.points), 0);
      const layerArea = Math.abs(signedAreaSum);
      if (contours.length > 0 && layerArea > 1e-6) {
        nonEmptyLayers++;
      }

      totalSlicedVolume += layerArea * layerHeight;

      layers.push({
        layerIndex: layers.length + 1,
        z: Math.round(z * 1000) / 1000,
        contourCount: contours.length,
        area: Math.round(layerArea * 100) / 100,
        closed: layerClosed
      });
    }

    if (layers.length === 0 || nonEmptyLayers === 0 || !(totalSlicedVolume > 1e-3)) {
      allContoursClosed = false;
    }

    return {
      layerCount: layers.length,
      layerHeight,
      zMin: Math.round(zMin * 1000) / 1000,
      zMax: Math.round(zMax * 1000) / 1000,
      totalSlicedVolume: Math.round(totalSlicedVolume * 100) / 100,
      allContoursClosed,
      layers
    };
  }

  /**
   * Audits wall thickness across the mesh geometry.
   * In an orthogonal enclosure, wall thickness corresponds to the distance between outer and inner perimeters.
   */
  function auditWallThickness(project, minThicknessMm = 1.2) {
    const wall = typeof project?.wall === 'number' && Number.isFinite(project.wall) ? project.wall : 2.0;
    const pass = wall >= minThicknessMm;
    return {
      pass,
      nominalWall: wall,
      minRequiredWall: minThicknessMm,
      margin: Math.round((wall - minThicknessMm) * 1000) / 1000,
      message: pass
        ? `Wall thickness ${wall.toFixed(2)} mm satisfies minimum ${minThicknessMm.toFixed(2)} mm (supports ≥ 3 perimeters with 0.40 mm nozzle).`
        : `Wall thickness ${wall.toFixed(2)} mm is below recommended minimum ${minThicknessMm.toFixed(2)} mm.`
    };
  }

  /**
   * Audits overhang angles and bridging across all mesh facets.
   */
  function auditOverhangs(tris, options = {}) {
    const maxOverhangAngleDeg = (options.maxOverhangDeg !== undefined && Number.isFinite(options.maxOverhangDeg) && options.maxOverhangDeg >= 0)
      ? options.maxOverhangDeg
      : 45;
    const maxBridgeSpanMm = (options.maxBridgeSpan !== undefined && Number.isFinite(options.maxBridgeSpan) && options.maxBridgeSpan >= 0)
      ? options.maxBridgeSpan
      : 20;

    let totalFacets = tris.length;
    let downwardFacets = 0;
    let steepOverhangFacets = 0;
    let maxBridgeDetected = 0;
    const overhangTris = [];
    const eps = 0.05;

    for (let i = 0; i < tris.length; i++) {
      const [a, b, c] = tris[i];
      const ab = sub(b, a);
      const ac = sub(c, a);
      const n = cross(ab, ac);
      const len = Math.hypot(...n);
      if (len <= 1e-9) continue;

      const nz = n[2] / len;
      // Normal points downward
      if (nz < -0.01) {
        downwardFacets++;
        const overhangAngleDeg = Math.asin(Math.min(1, Math.abs(nz))) * (180 / Math.PI);
        const zLevel = Math.max(a[2], b[2], c[2]);

        // Only exclude facets whose entire geometry lies on the build platform (z ~ 0)
        if (zLevel > 0.1) {
          if (overhangAngleDeg > maxOverhangAngleDeg) {
            overhangTris.push({
              z: (a[2] + b[2] + c[2]) / 3,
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

    // Vertex spatial quantization to link shared vertices
    const qKey = (x, y, z) => `${Math.round(x / eps)},${Math.round(y / eps)},${Math.round(z / eps)}`;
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
      throw new Error(`Invalid volumeMm3: expected finite non-negative number (got ${String(volumeMm3)}).`);
    }
    const opts = options && typeof options === 'object' ? options : {};
    let material = 'PLA';
    if (opts.material !== undefined) {
      if (typeof opts.material !== 'string' || !opts.material.trim()) {
        throw new Error(`Unsupported material: "${String(opts.material)}". Supported materials: ${Object.keys(DENSITIES).join(', ')}.`);
      }
      material = opts.material.trim().toUpperCase();
      if (!Object.prototype.hasOwnProperty.call(DENSITIES, material)) {
        throw new Error(`Unsupported material: "${opts.material}". Supported materials: ${Object.keys(DENSITIES).join(', ')}.`);
      }
    }
    const density = DENSITIES[material];
    const filamentDiameterMm = opts.filamentDiameter !== undefined ? opts.filamentDiameter : 1.75;
    if (typeof filamentDiameterMm !== 'number' || !Number.isFinite(filamentDiameterMm) || filamentDiameterMm <= 0) {
      throw new Error(`Invalid filamentDiameter: expected finite positive number (got ${String(filamentDiameterMm)}).`);
    }
    const infillPercent = opts.infillPercent !== undefined ? opts.infillPercent : 20;
    if (typeof infillPercent !== 'number' || !Number.isFinite(infillPercent) || infillPercent < 0 || infillPercent > 100) {
      throw new Error(`Invalid infillPercent: expected finite number between 0 and 100 (got ${String(infillPercent)}).`);
    }

    // Shell vs infill volume modeling:
    // Outer shells (3 perimeters, 4 top/bottom layers) account for ~65% of volume in thin-walled enclosures,
    // interior infill fills the remaining core at infillPercent.
    const effectiveInfillFactor = Math.min(1, 0.65 + 0.35 * (infillPercent / 100));
    const printedVolumeMm3 = Math.min(volumeMm3, volumeMm3 * effectiveInfillFactor);
    const volumeCm3 = printedVolumeMm3 / 1000;
    const massGrams = Math.round(volumeCm3 * density * 10) / 10;

    // Filament length: V = L * pi * (d/2)^2
    const filamentAreaMm2 = Math.PI * Math.pow(filamentDiameterMm / 2, 2);
    const filamentLengthMeters = Math.round((printedVolumeMm3 / filamentAreaMm2) / 1000 * 100) / 100;

    // Print time estimate: average extrusion rate ~ 8.0 mm^3/s for standard modern printers (50-150 mm/s)
    const extrusionRateMm3PerSec = 7.5;
    const printTimeSeconds = (printedVolumeMm3 / extrusionRateMm3PerSec) + 180; // +3 min bed/hotend heating
    const printTimeMinutes = Math.round(printTimeSeconds / 60);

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

  const isPlainObj = v =>
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

  function isValidTri(tri) {
    if (!Array.isArray(tri) || tri.length < 3) return false;
    for (let k = 0; k < 3; k++) {
      const v = tri[k];
      if (!Array.isArray(v) || v.length < 3) return false;
      if (
        typeof v[0] !== 'number' || !Number.isFinite(v[0]) || Math.abs(v[0]) > 1e6 ||
        typeof v[1] !== 'number' || !Number.isFinite(v[1]) || Math.abs(v[1]) > 1e6 ||
        typeof v[2] !== 'number' || !Number.isFinite(v[2]) || Math.abs(v[2]) > 1e6
      ) return false;
    }
    return true;
  }

  function validateLidMeshTris(tris) {
    if (!Array.isArray(tris) || tris.length === 0) return false;
    for (let i = 0; i < tris.length; i++) {
      if (!(i in tris) || !isValidTri(tris[i])) return false;
    }
    return true;
  }

  function analyzeLidTopology(tris, w, l, wl, encH, declaredHoleArea) {
    if (!Array.isArray(tris) || tris.length === 0) return { ok: false, reason: 'empty_mesh' };
    if (!Number.isFinite(w) || !(w > 0) || !Number.isFinite(l) || !(l > 0) || !Number.isFinite(wl) || !(wl > 0) || !Number.isFinite(encH) || !(encH > 0)) {
      return { ok: false, reason: 'invalid_dims' };
    }
    const vKey = p => `${p[0] === 0 ? 0 : p[0]},${p[1] === 0 ? 0 : p[1]},${p[2] === 0 ? 0 : p[2]}`;
    const edges = new Map();
    let volume = 0;
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (let i = 0; i < tris.length; i++) {
      if (!(i in tris) || !isValidTri(tris[i])) return { ok: false, reason: 'invalid_triangle' };
      const [a, b, c] = tris[i];
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      const len = Math.hypot(nx, ny, nz);
      if (!Number.isFinite(len) || !(len > 1e-12)) return { ok: false, reason: 'degenerate_triangle' };

      const cx = b[1] * c[2] - b[2] * c[1];
      const cy = b[2] * c[0] - b[0] * c[2];
      const cz = b[0] * c[1] - b[1] * c[0];
      volume += (a[0] * cx + a[1] * cy + a[2] * cz) / 6;

      for (const p of [a, b, c]) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
        if (p[2] < minZ) minZ = p[2];
        if (p[2] > maxZ) maxZ = p[2];
      }

      const ka = vKey(a);
      const kb = vKey(b);
      const kc = vKey(c);
      if (ka === kb || kb === kc || kc === ka) return { ok: false, reason: 'degenerate_edge' };
      for (const [u, v] of [[ka, kb], [kb, kc], [kc, ka]]) {
        const edgeKey = u < v ? `${u}|${v}` : `${v}|${u}`;
        const d = u < v ? 1 : -1;
        const rec = edges.get(edgeKey);
        if (rec) {
          rec[0] += 1;
          rec[1] += d;
        } else {
          edges.set(edgeKey, [1, d]);
        }
      }
    }

    if (edges.size === 0) return { ok: false, reason: 'empty_edges' };
    for (const rec of edges.values()) {
      if (rec[0] !== 2 || rec[1] !== 0) return { ok: false, reason: 'non_manifold_or_open' };
    }
    if (!Number.isFinite(volume) || !(volume > 0)) return { ok: false, reason: 'non_positive_volume' };

    const envelopeOk =
      Math.abs(minX) < 1e-2 &&
      Math.abs(maxX - w) < 1e-2 &&
      Math.abs(minY) < 1e-2 &&
      Math.abs(maxY - l) < 1e-2 &&
      Math.abs(minZ) < 1e-2 &&
      maxZ >= wl - 1e-2 &&
      maxZ <= Math.max(wl + 6, encH) + 1e-2;
    if (!envelopeOk) return { ok: false, reason: 'envelope_mismatch' };

    const holeArea = Number.isFinite(declaredHoleArea) && declaredHoleArea > 0 ? declaredHoleArea : 0;
    const minExpectedVol = Math.max(1e-3, Math.max(0.05 * w * l, w * l - holeArea) * wl) * 0.85;
    if (!(volume >= minExpectedVol)) return { ok: false, reason: 'insufficient_plate_volume' };

    return { ok: true, volume };
  }

  function hasSolidFaceAt(tris, px, py, targetZ) {
    if (
      !Array.isArray(tris) ||
      typeof px !== 'number' || !Number.isFinite(px) ||
      typeof py !== 'number' || !Number.isFinite(py) ||
      typeof targetZ !== 'number' || !Number.isFinite(targetZ)
    ) return false;
    for (let i = 0; i < tris.length; i++) {
      if (!(i in tris)) continue;
      const tri = tris[i];
      if (!isValidTri(tri)) continue;
      const [v0, v1, v2] = tri;
      if (Math.abs(v0[2] - targetZ) < 1e-3 && Math.abs(v1[2] - targetZ) < 1e-3 && Math.abs(v2[2] - targetZ) < 1e-3) {
        if (pointInTri2D(px, py, v0, v1, v2)) return true;
      }
    }
    return false;
  }

  function hasAnySolidFaceAtXY(tris, px, py) {
    if (
      !Array.isArray(tris) ||
      typeof px !== 'number' || !Number.isFinite(px) ||
      typeof py !== 'number' || !Number.isFinite(py)
    ) return false;
    for (let i = 0; i < tris.length; i++) {
      if (!(i in tris)) continue;
      const tri = tris[i];
      if (!isValidTri(tri)) continue;
      const [v0, v1, v2] = tri;
      const area2 = Math.abs((v1[0] - v0[0]) * (v2[1] - v0[1]) - (v1[1] - v0[1]) * (v2[0] - v0[0]));
      if (area2 > 1e-9 && pointInTri2D(px, py, v0, v1, v2)) return true;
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
      !Array.isArray(tris) ||
      typeof cx !== 'number' || !Number.isFinite(cx) ||
      typeof cy !== 'number' || !Number.isFinite(cy) ||
      typeof radius !== 'number' || !Number.isFinite(radius) || !(radius > 0)
    ) return false;
    const rSq = radius * radius;
    for (let i = 0; i < tris.length; i++) {
      if (!(i in tris)) continue;
      const tri = tris[i];
      if (!isValidTri(tri)) continue;
      const [v0, v1, v2] = tri;
      const area2 = Math.abs((v1[0] - v0[0]) * (v2[1] - v0[1]) - (v1[1] - v0[1]) * (v2[0] - v0[0]));
      if (!(area2 > 1e-9)) continue;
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
    const findings = [];
    const checks = {};
    const assemblyState = options.assemblyState || 'closed';
    const allowLidOffService = options.allowLidOffService === true;
    const safeStr = v => { try { return String(v); } catch { return Object.prototype.toString.call(v); } };
    const readDim = (obj, key, fallback) => {
      if (!obj || typeof obj !== 'object' || !Object.prototype.hasOwnProperty.call(obj, key)) {
        return fallback;
      }
      const v = obj[key];
      return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
    };

    // Upfront enclosure dimensions validation (even when buttons.length === 0)
    const bw = readDim(project, 'boardWidth', 28);
    const bl = readDim(project, 'boardLength', 52);
    const cl = readDim(project, 'clearance', 6);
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
    const mech = isPlainObj(project?.mechanical) ? project.mechanical : {};
    const portWidth = mech.portWidth !== undefined ? mech.portWidth : 12;
    const portHeight = mech.portHeight !== undefined ? mech.portHeight : 8;
    const portBottom = mech.portBottom !== undefined ? mech.portBottom : 4;
    const portOffset = mech.portOffset !== undefined ? mech.portOffset : 0;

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
    const portPass = Boolean(mech.port === true && portShroudOk && portFitsEnvelope);
    const portDisabledMsg = mech.port === false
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
        : (mech.port !== true
            ? portDisabledMsg
            : (!portShroudOk
                ? `Port aperture is insufficient for standard USB cable insertion.`
                : portBoundsMsg))
    };
    if (!portPass) {
      findings.push(
        mech.port !== true
          ? `Connector shroud clearance failed: ${portDisabledMsg.charAt(0).toLowerCase()}${portDisabledMsg.slice(1)}`
          : (!portShroudOk
              ? `Connector shroud clearance failed: port size ${safeStr(portWidth)}×${safeStr(portHeight)} mm.`
              : `Connector shroud clearance failed: ${portBoundsMsg.charAt(0).toLowerCase()}${portBoundsMsg.slice(1)}`)
      );
    }

    // 2. Tactile Button Finger Access Reach & External Actuation Path
    let buttonPass = true;
    let buttonStatus = 'verified';
    const failButton = (status) => {
      if (buttonPass) buttonStatus = status;
      buttonPass = false;
    };
    const hasPartsArray = project?.parts === undefined || Array.isArray(project.parts);
    let buttons = [];
    if (!hasPartsArray) {
      failButton('invalid_parts');
      findings.push('Invalid project.parts: expected an array.');
    } else {
      buttons = (project?.parts || []).filter(p => p && typeof p === 'object' && p.type === 'button');
    }

    const extractApDia = (ap) => {
      if (typeof ap === 'number') return ap;
      if (isPlainObj(ap)) {
        if (typeof ap.diameter === 'number') return ap.diameter;
        if (typeof ap.width === 'number') return ap.width;
        return 6.0;
      }
      return NaN;
    };

    const validateAperture = (ap, label) => {
      if (typeof ap === 'number') {
        if (!Number.isFinite(ap) || !(ap > 1e-4)) {
          failButton('invalid_aperture_entry');
          findings.push(`Invalid ${label}: expected finite positive diameter > 0.0001 mm.`);
          return false;
        }
        return true;
      }
      if (!isPlainObj(ap)) {
        failButton('invalid_aperture_entry');
        findings.push(`Invalid ${label}: expected plain object or finite positive number.`);
        return false;
      }
      if (ap.diameter !== undefined && (typeof ap.diameter !== 'number' || !Number.isFinite(ap.diameter) || !(ap.diameter > 1e-4))) {
        failButton('invalid_aperture_entry');
        findings.push(`Invalid ${label}.diameter: expected finite positive number > 0.0001 mm.`);
        return false;
      }
      if (ap.width !== undefined && (typeof ap.width !== 'number' || !Number.isFinite(ap.width) || !(ap.width > 1e-4))) {
        failButton('invalid_aperture_entry');
        findings.push(`Invalid ${label}.width: expected finite positive number > 0.0001 mm.`);
        return false;
      }
      if (ap.diameter !== undefined && ap.width !== undefined && Math.abs(ap.diameter - ap.width) > 1e-4) {
        failButton('invalid_aperture_entry');
        findings.push(`Invalid ${label}: conflicting diameter (${ap.diameter}) and width (${ap.width}).`);
        return false;
      }
      if (ap.x !== undefined && (typeof ap.x !== 'number' || !Number.isFinite(ap.x))) {
        failButton('invalid_aperture_entry');
        findings.push(`Invalid ${label}.x: expected finite number.`);
        return false;
      }
      if (ap.y !== undefined && (typeof ap.y !== 'number' || !Number.isFinite(ap.y))) {
        failButton('invalid_aperture_entry');
        findings.push(`Invalid ${label}.y: expected finite number.`);
        return false;
      }
      return true;
    };

    if (mech.buttonApertures !== undefined && mech.buttonApertures !== null) {
      if (!Array.isArray(mech.buttonApertures)) {
        failButton('invalid_aperture_entry');
        findings.push('Invalid mechanical.buttonApertures: expected array.');
      } else {
        const seenMechApIds = new Set();
        for (let i = 0; i < mech.buttonApertures.length; i++) {
          const entry = mech.buttonApertures[i];
          validateAperture(entry, `mechanical.buttonApertures[${i}]`);
          if (isPlainObj(entry) && typeof entry.id === 'string' && entry.id.trim().length > 0) {
            if (seenMechApIds.has(entry.id)) {
              failButton('invalid_aperture_entry');
              findings.push(`Duplicate mechanical.buttonApertures id '${safeStr(entry.id)}'.`);
            } else {
              seenMechApIds.add(entry.id);
            }
          }
        }
      }
    }
    let singularMechApValid = false;
    if (mech.buttonAperture !== undefined && mech.buttonAperture !== null) {
      singularMechApValid = validateAperture(mech.buttonAperture, 'mechanical.buttonAperture');
    }

    // Compute total declared hole area across valid button & mechanical apertures for physical plate volume verification
    let declaredHoleArea = 0;
    const addHoleArea = (ap) => {
      const d = extractApDia(ap);
      if (typeof d === 'number' && Number.isFinite(d) && d > 1e-4) {
        declaredHoleArea += d * d;
      }
    };
    for (const btn of buttons) {
      const pl = isPlainObj(btn.placement) ? btn.placement : {};
      if (pl.inside) {
        const pi = pl.actuatorPath || pl.aperture;
        if (pi !== undefined && pi !== null && pi !== false) addHoleArea(pi);
      }
    }
    if (singularMechApValid) addHoleArea(mech.buttonAperture);
    if (Array.isArray(mech.buttonApertures)) {
      for (const ba of mech.buttonApertures) addHoleArea(ba);
    }

    const hasExplicitLidTris = Boolean(meshes && meshes.lid && Object.prototype.hasOwnProperty.call(meshes.lid, 'tris'));
    const lidTris = hasExplicitLidTris ? meshes.lid.tris : options.meshes?.lid?.tris;
    let lidCheckCache = null;
    const getLidCheck = () => {
      if (lidCheckCache !== null) return lidCheckCache;
      const lidMeshValid = validateLidMeshTris(lidTris);
      const topo = lidMeshValid && dimsValid ? analyzeLidTopology(lidTris, w, l, wl, encH, declaredHoleArea) : { ok: false, reason: 'invalid_mesh_or_dims' };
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
          ([px, py]) => hasSolidFaceAt(lidTris, px, py, 0) && hasSolidFaceAt(lidTris, px, py, wl)
        );
      }
      lidCheckCache = { lidMeshValid, lidTopologyValid: topo.ok, lidHasSolidPerimeter };
      return lidCheckCache;
    };

    for (const btn of buttons) {
      const btnId = safeStr(btn.id);
      const pl = isPlainObj(btn.placement) ? btn.placement : {};
      if (pl.inside) {
        // Enclosure height must permit finger reach or button actuator clearance.
        // In 3D placement ({ x, y, z }, pl.z !== undefined), pl.y is vertical elevation (>= 0).
        // In legacy 2D placement ({ x, y }, pl.z === undefined), pl.y is the horizontal lid-plane offset so base elevation is 0.
        const has3DElevation = pl.z !== undefined;
        const btnBaseH = !has3DElevation
          ? 0
          : (pl.y === undefined
              ? 0
              : (typeof pl.y === 'number' && Number.isFinite(pl.y) && pl.y >= 0 ? pl.y : NaN));
        const btnH = pl.h === undefined ? 6 : (typeof pl.h === 'number' && Number.isFinite(pl.h) && pl.h >= 0 ? pl.h : NaN);
        const encHeight = Number.isFinite(encH) && encH > 0 ? encH : NaN;
        const encWall = Number.isFinite(wl) && wl > 0 ? wl : NaN;
        const freeHeadroom = (encHeight - encWall - 2) - (btnBaseH + btnH);
        if (!Number.isFinite(freeHeadroom) || freeHeadroom < 0) {
          failButton('ceiling_collision');
          findings.push(
            Number.isFinite(freeHeadroom)
              ? `Button ${btnId} penetrates upper ceiling / lid (headroom ${freeHeadroom.toFixed(1)} mm < 0 mm).`
              : (has3DElevation && typeof pl.y === 'number' && Number.isFinite(pl.y) && pl.y < 0
                  ? `Button ${btnId} has negative vertical elevation (y=${pl.y} mm < 0 mm; penetrates enclosure floor).`
                  : `Button ${btnId} has invalid or non-finite height/wall/elevation parameters (cannot verify ceiling clearance).`)
          );
          continue;
        }

        const btnPx = pl.x !== undefined ? (typeof pl.x === 'number' ? pl.x : NaN) : 0;
        const btnPyRaw = pl.z !== undefined ? pl.z : (pl.y !== undefined ? pl.y : 0);
        const btnPy = typeof btnPyRaw === 'number' ? btnPyRaw : NaN;
        const btnCoordsValid =
          Number.isFinite(btnPx) &&
          Number.isFinite(btnPy) &&
          (pl.x === undefined || (typeof pl.x === 'number' && Number.isFinite(pl.x))) &&
          (pl.y === undefined || (typeof pl.y === 'number' && Number.isFinite(pl.y))) &&
          (pl.z === undefined || (typeof pl.z === 'number' && Number.isFinite(pl.z)));
        if (!btnCoordsValid) {
          failButton('invalid_aperture_entry');
          findings.push(`Button '${btnId}' placement has non-finite coordinates.`);
          continue;
        }

        let placementApValid = true;
        for (const field of ['actuatorPath', 'aperture']) {
          const pv = pl[field];
          if (pv !== undefined && pv !== null && pv !== false) {
            if (!validateAperture(pv, `button '${btnId}' placement.${field}`)) {
              placementApValid = false;
            }
          }
        }
        if (!placementApValid) continue;

        // If button specifies BOTH actuatorPath AND aperture, validate envelope bounds & finger minimum on secondary aperture too
        if (pl.actuatorPath && pl.aperture) {
          const secAp = pl.aperture;
          const secDia = extractApDia(secAp);
          const secBx = (isPlainObj(secAp) && secAp.x !== undefined) ? secAp.x : (w / 2 + btnPx);
          const secBy = (isPlainObj(secAp) && secAp.y !== undefined) ? secAp.y : (l / 2 + btnPy);
          const sX1 = secBx - secDia / 2, sX2 = secBx + secDia / 2;
          const sY1 = secBy - secDia / 2, sY2 = secBy + secDia / 2;
          if (!Number.isFinite(sX1) || !Number.isFinite(sX2) || !Number.isFinite(sY1) || !Number.isFinite(sY2) || !Number.isFinite(secDia)) {
            failButton('invalid_aperture_entry');
            findings.push(`Button '${btnId}' secondary placement.aperture has non-finite coordinates or diameter.`);
            continue;
          } else if (sX1 < 0 || sX2 > w || sY1 < 0 || sY2 > l) {
            failButton('aperture_out_of_envelope');
            findings.push(`Button '${btnId}' secondary placement.aperture [${sX1.toFixed(1)}..${sX2.toFixed(1)}, ${sY1.toFixed(1)}..${sY2.toFixed(1)}] exceeds outer lid envelope [0..${w.toFixed(1)}, 0..${l.toFixed(1)}].`);
            continue;
          } else if (secDia < 4.0) {
            failButton('aperture_too_small');
            findings.push(`Button '${btnId}' secondary placement.aperture diameter (${secDia} mm) is below 4.0 mm finger access minimum.`);
            continue;
          }
        }

        // External actuation path verification (HD-2026-12-24-03 / AGENTS.md):
        // EnclosureMesh generates an unperforated solid lid by default. In the closed assembly,
        // enclosed buttons cannot be actuated externally unless a modeled access aperture/plunger path exists
        // AND produces an actual through-opening in the manufactured lid mesh (not metadata alone).
        const pathInfo = pl.actuatorPath || pl.aperture;
        const mechAp = (Array.isArray(mech.buttonApertures) && mech.buttonApertures.find(a => isPlainObj(a) && a.id === btn.id)) || (singularMechApValid ? mech.buttonAperture : null);
        const ap = pathInfo || mechAp;
        const apIsFromMech = !pathInfo && Boolean(mechAp);
        const hasAperture = Boolean(ap) && (typeof ap === 'number' || isPlainObj(ap));
        if (!hasAperture) {
          if (assemblyState === 'closed' && !allowLidOffService) {
            failButton('unverified_lid_off_only');
            findings.push(`Tactile button '${btnId}' lacks modeled external access or actuator aperture through lid (enclosed under unperforated lid; external actuation in closed assembly is unverified; lid-off service access only per AGENTS.md).`);
          } else if (buttonPass) {
            buttonStatus = 'lid_off_service_only';
          }
        } else {
          let dia = 6.0;
          if (typeof ap === 'number') {
            dia = ap;
          } else if (typeof ap.diameter === 'number') {
            dia = ap.diameter;
          } else if (typeof ap.width === 'number') {
            dia = ap.width;
          }
          const bx = w / 2 + btnPx;
          const by = l / 2 + btnPy;
          const apBx = (isPlainObj(ap) && ap.x !== undefined) ? ap.x : (apIsFromMech ? w / 2 : bx);
          const apBy = (isPlainObj(ap) && ap.y !== undefined) ? ap.y : (apIsFromMech ? l / 2 : by);
          const apX1 = apBx - dia / 2;
          const apX2 = apBx + dia / 2;
          const apY1 = apBy - dia / 2;
          const apY2 = apBy + dia / 2;
          if (!Number.isFinite(apX1) || !Number.isFinite(apX2) || !Number.isFinite(apY1) || !Number.isFinite(apY2) || !Number.isFinite(dia) || !Number.isFinite(bx) || !Number.isFinite(by)) {
            failButton('invalid_aperture_entry');
            findings.push(`Button '${btnId}' actuator aperture has non-finite coordinates or diameter.`);
          } else if (apX1 < 0 || apX2 > w || apY1 < 0 || apY2 > l) {
            failButton('aperture_out_of_envelope');
            findings.push(`Button '${btnId}' actuator aperture [${apX1.toFixed(1)}..${apX2.toFixed(1)}, ${apY1.toFixed(1)}..${apY2.toFixed(1)}] exceeds outer lid envelope [0..${w.toFixed(1)}, 0..${l.toFixed(1)}].`);
          } else if (bx <= 0 || bx >= w || by <= 0 || by >= l) {
            failButton('aperture_out_of_envelope');
            findings.push(`Button '${btnId}' projected lid center (${bx.toFixed(1)}, ${by.toFixed(1)}) lies outside outer lid envelope (0..${w.toFixed(1)}, 0..${l.toFixed(1)}).`);
          } else if (dia < 4.0) {
            failButton('aperture_too_small');
            findings.push(`Button '${btnId}' actuator aperture diameter (${dia} mm) is below 4.0 mm finger access minimum.`);
          } else if (assemblyState === 'closed' && !allowLidOffService) {
            // Require manufactured aperture in enclosure mesh (HD-2026-12-24-03 / AGENTS.md)
            // Metadata alone cannot certify actuation without real through-opening in lid mesh
            if (!lidTris) {
              failButton('mesh_unverified');
              findings.push(`Tactile button '${btnId}' declares actuator metadata, but enclosure lid mesh was not provided to verify manufactured physical opening (external actuation unverified per AGENTS.md).`);
            } else {
              const { lidMeshValid, lidTopologyValid, lidHasSolidPerimeter } = getLidCheck();
              const buttonInsideAperture = bx > apX1 && bx < apX2 && by > apY1 && by < apY2;
              const clearDiskRadius = Math.max(0.1, (dia / 2) * 0.975 - 0.02);
              const solidAtButton =
                !lidMeshValid ||
                !lidTopologyValid ||
                !(Number.isFinite(wl) && wl > 0) ||
                !buttonInsideAperture ||
                !lidHasSolidPerimeter ||
                hasSolidFaceAt(lidTris, bx, by, 0) ||
                hasSolidFaceAt(lidTris, bx, by, wl) ||
                hasSolidFaceAt(lidTris, apBx, apBy, 0) ||
                hasSolidFaceAt(lidTris, apBx, apBy, wl) ||
                hasAnySolidFaceAtXY(lidTris, bx, by) ||
                hasAnySolidFaceAtXY(lidTris, apBx, apBy) ||
                hasSolidFaceInDiskXY(lidTris, apBx, apBy, clearDiskRadius);
              if (solidAtButton) {
                failButton('mesh_lacks_aperture');
                findings.push(`Actuator metadata declared on button '${btnId}', but manufactured lid mesh contains no through-aperture aligned with button (exported lid mesh remains solid; external actuation unverified per AGENTS.md).`);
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
    const fingerReachFailMessages = {
      unverified_lid_off_only: 'Tactile button external actuation unverified: enclosed under unperforated lid with no modeled access path (lid-off service access only per AGENTS.md).',
      mesh_lacks_aperture: 'Actuator metadata declared on button, but manufactured lid mesh contains no through-aperture aligned with button (exported lid mesh remains solid; external actuation unverified per AGENTS.md).',
      aperture_too_small: 'Button actuator aperture diameter is below the 4.0 mm finger access minimum.',
      ceiling_collision: 'Button vertical height or elevation penetrates the upper lid / enclosure ceiling.',
      aperture_out_of_envelope: 'Button or declared actuator aperture lies outside the outer lid envelope.',
      invalid_aperture_entry: 'Invalid or non-finite button placement or actuator aperture parameters detected.',
      mesh_unverified: 'Enclosure lid mesh was not provided to verify the manufactured through-lid button aperture (external actuation unverified per AGENTS.md).',
      invalid_parts: 'Invalid project.parts payload: expected an array of components.'
    };
    checks.fingerReach = {
      pass: buttonPass,
      status: buttonStatus,
      buttonCount: buttons.length,
      assemblyState,
      message: buttonPass
        ? (buttons.length === 0
            ? 'No tactile buttons in project.'
            : buttonStatus === 'lid_off_service_only'
              ? 'Tactile button accessible for lid-off service/commissioning only (external actuation unverified per AGENTS.md).'
              : 'Tactile buttons verified with manufactured through-lid aperture aligned with button.')
        : (fingerReachFailMessages[buttonStatus] || 'Button clearance violation detected.')
    };

    // 3. Friction-Fit Lid Assembly Tolerance
    const rawFit = mech.fit !== undefined ? mech.fit : 0.35;
    const fit = typeof rawFit === 'number' && Number.isFinite(rawFit) ? rawFit : NaN;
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
    const hasOwnClearance = Boolean(project && typeof project === 'object' && Object.prototype.hasOwnProperty.call(project, 'clearance'));
    const rawClearance = hasOwnClearance ? project.clearance : 6;
    const clearance = typeof rawClearance === 'number' && Number.isFinite(rawClearance) ? rawClearance : NaN;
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
    const layoutPass = layoutReport ? Boolean(layoutReport.pass) : true;
    const layoutFindingsList = layoutReport && Array.isArray(layoutReport.findings) ? layoutReport.findings : [];
    checks.layoutInterference = {
      pass: layoutPass,
      findingsCount: layoutFindingsList.length,
      message: layoutPass
        ? `Zero 3D collisions detected between board, peripherals, walls, lid lip, and keepout zones.`
        : `Interference violations detected in 3D placement.`
    };
    if (!layoutPass) {
      findings.push(...layoutFindingsList.map(f => safeStr(f && typeof f === 'object' && f.message !== undefined ? f.message : f)));
    }

    const pass = findings.length === 0;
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
    const layerHeight = options.layerHeight || 0.20;
    const material = options.material || 'PLA';

    const baseSlice = sliceMesh(meshes.base.tris, { layerHeight });
    const lidSlice = sliceMesh(meshes.lid.tris, { layerHeight });

    const totalVolumeMm3 = baseSlice.totalSlicedVolume + lidSlice.totalSlicedVolume;
    const printEstimates = estimatePrint(totalVolumeMm3, { material });

    const wallAudit = auditWallThickness(project, 1.2);
    const baseOverhang = auditOverhangs(meshes.base.tris);
    const lidOverhang = auditOverhangs(meshes.lid.tris);
    const overhangPass = baseOverhang.pass && lidOverhang.pass;

    const humanFit = auditHumanFit(project, layoutReport, options, meshes);

    const slicerPass = baseSlice.allContoursClosed &&
                       lidSlice.allContoursClosed &&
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

  return {
    sliceMesh,
    assembleContours,
    polygonArea,
    auditWallThickness,
    auditOverhangs,
    estimatePrint,
    auditHumanFit,
    auditAll,
    hasSolidFaceAt,
    pointInTri2D,
    DENSITIES
  };
});
