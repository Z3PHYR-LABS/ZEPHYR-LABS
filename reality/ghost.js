/**
 * Zephyr Reality — Ghost Overlays & Work-Energy Conservation Engine
 *
 * Implements:
 * 1. Ghost Trail Manager:
 *    - Bounded FIFO ring buffer of past scene state snapshots.
 *    - Stroboscopic and continuous decay alpha rendering.
 *    - Swept parameter ensemble trajectory overlays.
 * 2. Work-Energy Conservation Tracker:
 *    - Real-time work-energy theorem tracking: W_net = Delta K.
 *    - Viscous spring damping power integration: P_diss = -gamma (v_rel . n)^2 <= 0.
 *    - Inelastic collision kinetic energy loss: Delta K_coll = -0.5 * ((1 - e^2)/(1/m_a + 1/m_b)) * (v_rel . n)^2 <= 0.
 *    - Inelastic wall bounce kinetic energy loss: Delta K_wall = -0.5 * m * v_n^2 * (1 - e^2) <= 0.
 *    - Work-energy balance verification: E(t) - W_diss(t) == E(0).
 *    - Multi-series canvas plot with high contrast, axes, zero baseline, and legend.
 *    - RFC 4180 CSV and JSON audit export.
 *
 * Strict zero-eval, CSP-compliant, offline-first architecture.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RealityGhost = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  function isFiniteNumber(x) {
    return typeof x === 'number' && Number.isFinite(x);
  }

  function clamp(x, min, max) {
    return Math.max(min, Math.min(max, x));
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

  // ---------------------------------------------------------------------------
  // 1. GHOST TRAIL MANAGER
  // ---------------------------------------------------------------------------

  /**
   * Creates a Ghost Trail Manager for stroboscopic motion visualization
   * and parameter sweep ensemble overlays.
   */
  function createGhostTrail(options = {}) {
    let maxGhosts = Math.floor(clamp(Number(options.maxGhosts) || 15, 1, 60));
    let interval = Math.floor(clamp(Number(options.interval) || 12, 1, 120));
    let enabled = options.enabled !== false;
    let baseOpacity = clamp(Number(options.baseOpacity) || 0.35, 0.05, 1.0);
    let minOpacity = clamp(Number(options.minOpacity) || 0.04, 0.01, 0.5);
    let showVectors = !!options.showVectors;

    let snapshots = [];
    let sweepTrails = []; // Ensemble runs from parameter sweeps

    function capture(scene, t = 0, stepCount = 0) {
      if (!enabled || !scene || !Array.isArray(scene.bodies)) return false;
      if (stepCount % interval !== 0) return false;

      const bodySnapshots = scene.bodies.map(b => ({
        id: b.id,
        x: b.x,
        y: b.y,
        vx: b.vx || 0,
        vy: b.vy || 0,
        r: b.r,
        m: b.m,
        fixed: !!b.fixed,
        color: b.color || (b.fixed ? '#dfb36f' : '#74ebcb')
      }));

      const springSnapshots = (scene.springs || []).map(s => ({
        a: s.a,
        b: s.b,
        k: s.k,
        length: s.length
      }));

      snapshots.push({
        t: Number(t) || 0,
        step: stepCount,
        bodies: bodySnapshots,
        springs: springSnapshots
      });

      while (snapshots.length > maxGhosts) {
        snapshots.shift();
      }

      return true;
    }

    function clear() {
      snapshots = [];
    }

    function getGhosts() {
      return snapshots.map(s => ({
        t: s.t,
        step: s.step,
        bodies: s.bodies.map(b => ({ ...b })),
        springs: s.springs.map(sp => ({ ...sp }))
      }));
    }

    function setSweepTrails(trails) {
      if (!Array.isArray(trails)) {
        sweepTrails = [];
        return;
      }
      sweepTrails = trails.slice(0, 32).map(tr => ({
        label: String(tr.label || ''),
        paramValue: Number(tr.paramValue) || 0,
        color: typeof tr.color === 'string' ? tr.color : '#74ebcb',
        points: Array.isArray(tr.points) ? tr.points.slice(0, 200).map(p => ({
          x: clamp(Number(p.x) || 0, -20, 20),
          y: clamp(Number(p.y) || 0, -20, 20),
          t: Number(p.t) || 0
        })) : []
      }));
    }

    function clearSweepTrails() {
      sweepTrails = [];
    }

    function getSweepTrails() {
      return sweepTrails.map(tr => ({
        label: tr.label,
        paramValue: tr.paramValue,
        color: tr.color,
        points: tr.points.map(p => ({ ...p }))
      }));
    }

    function render(ctx, scale = 75, renderOptions = {}) {
      if (!ctx || !enabled || snapshots.length === 0) return;

      const n = snapshots.length;
      ctx.save();

      for (let i = 0; i < n; i++) {
        const snap = snapshots[i];
        // Calculate smooth alpha progression from oldest to newest
        const progress = (i + 1) / n;
        const alpha = minOpacity + (baseOpacity - minOpacity) * Math.pow(progress, 1.2);

        ctx.globalAlpha = alpha;

        // Render ghost springs
        const bodyMap = new Map(snap.bodies.map(b => [b.id, b]));
        for (const sp of snap.springs) {
          const ba = bodyMap.get(sp.a);
          const bb = bodyMap.get(sp.b);
          if (ba && bb) {
            ctx.strokeStyle = '#a3c4cb';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(ba.x * scale, ba.y * scale);
            ctx.lineTo(bb.x * scale, bb.y * scale);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // Render ghost bodies
        for (const b of snap.bodies) {
          const bx = b.x * scale;
          const by = b.y * scale;
          const br = b.r * scale;

          ctx.fillStyle = b.fixed ? '#f3b76a' : (b.color || '#74ebcb');
          ctx.beginPath();
          if (b.fixed) {
            ctx.rect(bx - br, by - br, br * 2, br * 2);
          } else {
            ctx.arc(bx, by, br, 0, Math.PI * 2);
          }
          ctx.fill();

          // Optional velocity vector on ghosts
          if (showVectors && !b.fixed && (b.vx !== 0 || b.vy !== 0)) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + b.vx * scale * 0.08, by + b.vy * scale * 0.08);
            ctx.stroke();
          }
        }
      }

      ctx.restore();
    }

    function renderSweepTrails(ctx, scale = 75) {
      if (!ctx || sweepTrails.length === 0) return;

      ctx.save();
      for (const tr of sweepTrails) {
        if (!tr.points || tr.points.length < 2) continue;

        ctx.strokeStyle = tr.color;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();

        tr.points.forEach((pt, i) => {
          const px = pt.x * scale;
          const py = pt.y * scale;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();

        // Marker at final point
        const end = tr.points[tr.points.length - 1];
        ctx.fillStyle = tr.color;
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.arc(end.x * scale, end.y * scale, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    return {
      get maxGhosts() { return maxGhosts; },
      set maxGhosts(v) { maxGhosts = Math.floor(clamp(Number(v) || 15, 1, 60)); while (snapshots.length > maxGhosts) snapshots.shift(); },
      get interval() { return interval; },
      set interval(v) { interval = Math.floor(clamp(Number(v) || 12, 1, 120)); },
      get enabled() { return enabled; },
      set enabled(v) { enabled = !!v; },
      get baseOpacity() { return baseOpacity; },
      set baseOpacity(v) { baseOpacity = clamp(Number(v) || 0.35, 0.05, 1.0); },
      get minOpacity() { return minOpacity; },
      set minOpacity(v) { minOpacity = clamp(Number(v) || 0.04, 0.01, 0.5); },
      get showVectors() { return showVectors; },
      set showVectors(v) { showVectors = !!v; },
      capture,
      clear,
      getGhosts,
      getSnapshotCount: () => snapshots.length,
      truncateSnapshots: (n) => { if (Number.isInteger(n) && n >= 0 && n < snapshots.length) snapshots.length = n; },
      captureCheckpoint: () => snapshots.slice(),
      restoreCheckpoint: (cp) => { if (Array.isArray(cp)) { const start = Math.max(0, cp.length - maxGhosts); snapshots.length = 0; for (let k = start; k < cp.length; k++) snapshots.push(cp[k]); } },
      setSweepTrails,
      clearSweepTrails,
      getSweepTrails,
      render,
      renderSweepTrails
    };
  }

  // ---------------------------------------------------------------------------
  // 2. WORK-ENERGY THEOREM TRACKER
  // ---------------------------------------------------------------------------

  /**
   * Computes instantaneous physical energy components of a 2D scene:
   * - Kinetic: sum(0.5 * m * v^2)
   * - Gravitational potential: sum(m * g * (8 - y))
   * - Spring elastic potential: sum(0.5 * k * (d - l_0)^2)
   * - Gravitational attraction potential: -sum(G * m1 * m2 / sqrt(r^2 + 0.01))
   */
  function computeSceneEnergy(scene) {
    if (!scene || !Array.isArray(scene.bodies)) {
      throw new Error('Invalid scene: bodies array required for energy calculation');
    }

    let kinetic = 0;
    let gravityPotential = 0;
    let springPotential = 0;
    let attractionPotential = 0;

    const g = isFiniteNumber(scene.gravity) ? scene.gravity : 0;
    const G = isFiniteNumber(scene.G) ? scene.G : 0;

    for (const b of scene.bodies) {
      if (!b || typeof b !== 'object') throw new Error('Invalid energy input: body object required.');
      if (!isFiniteNumber(b.x) || !isFiniteNumber(b.y)) throw new Error('Non-finite energy input: body position must be finite.');
      const vx = b.vx === undefined ? 0 : b.vx;
      const vy = b.vy === undefined ? 0 : b.vy;
      if (!isFiniteNumber(vx) || !isFiniteNumber(vy)) throw new Error('Non-finite energy input: body velocity must be finite.');
      if (!b.fixed) {
        if (!isFiniteNumber(b.m) || b.m < 0) throw new Error(isFiniteNumber(b.m) ? 'Invalid energy input: body mass must be non-negative.' : 'Non-finite energy input: body mass must be finite.');
        kinetic += 0.5 * b.m * (vx * vx + vy * vy);
      } else if (b.m !== undefined && !isFiniteNumber(b.m)) {
        throw new Error('Non-finite energy input: fixed body mass must be finite.');
      }
      // Height from bottom y = 8 (ground)
      gravityPotential += b.m * g * (8 - b.y);
    }

    const bodyMap = new Map(scene.bodies.map(b => [b.id, b]));
    for (const sp of (scene.springs || [])) {
      const a = bodyMap.get(sp.a);
      const b = bodyMap.get(sp.b);
      if (a && b) {
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const l0 = isFiniteNumber(sp.length) ? sp.length : d;
        const k = isFiniteNumber(sp.k) ? sp.k : 0;
        springPotential += 0.5 * k * Math.pow(d - l0, 2);
      }
    }

    if (G !== 0) {
      const bs = scene.bodies;
      for (let i = 0; i < bs.length; i++) {
        for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i];
          const b = bs[j];
          const d2 = Math.pow(b.x - a.x, 2) + Math.pow(b.y - a.y, 2) + 0.01;
          attractionPotential -= G * a.m * b.m / Math.sqrt(d2);
        }
      }
    }

    const potential = gravityPotential + springPotential + attractionPotential;
    const total = kinetic + potential;

    return {
      kinetic,
      gravityPotential,
      springPotential,
      attractionPotential,
      potential,
      total
    };
  }

  /**
   * Performs an exact single integration step on `scene` while integrating
   * dissipated work from viscous damping, inelastic body-body impacts,
   * and inelastic wall collisions.
   *
   * Adheres strictly to the Work-Energy Theorem:
   *   Delta(Kinetic + Potential) = W_dissipated
   *   Total Mechanical Energy E(t) - W_dissipated(t) = E(0) (constant)
   */
  function computeGhostCourantRate(scene, dt) {
    const bs = scene.bodies;
    const ix = new Map(bs.map((b, i) => [b.id, i]));
    let maxRate = 0;
    const omegaSqSums = new Array(bs.length).fill(0);
    const gammaSums = new Array(bs.length).fill(0);

    for (const l of (scene.springs || [])) {
      const i = ix.get(l.a);
      const j = ix.get(l.b);
      if (i === undefined || j === undefined || i === j) continue;
      const a = bs[i];
      const b = bs[j];
      const k = isFiniteNumber(l.k) && l.k > 0 ? l.k : 0;
      const c = isFiniteNumber(l.damping) && l.damping > 0 ? l.damping : 0;
      const invA = a.fixed || !isFiniteNumber(a.m) || a.m <= 0 ? 0 : 1 / a.m;
      const invB = b.fixed || !isFiniteNumber(b.m) || b.m <= 0 ? 0 : 1 / b.m;
      const massFactor = invA + invB;
      if (!a.fixed) {
        omegaSqSums[i] += k * massFactor;
        gammaSums[i] += c * massFactor;
      }
      if (!b.fixed) {
        omegaSqSums[j] += k * massFactor;
        gammaSums[j] += c * massFactor;
      }
    }

    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (b.fixed) continue;
      const springRate = (gammaSums[i] + Math.sqrt(omegaSqSums[i])) * dt;
      if (springRate > maxRate) maxRate = springRate;
    }
    return maxRate;
  }

  function stepWithWorkEnergy(scene, dt = 1 / 240, options = {}) {
    if (!isFiniteNumber(dt) || dt <= 0 || dt > 0.1) {
      throw new Error('Invalid dt: must be a positive finite number <= 0.1');
    }

    const bs = scene.bodies;
    const ix = new Map(bs.map((b, i) => [b.id, i]));
    const g = isFiniteNumber(scene.gravity) ? scene.gravity : 0;
    const bounce = clamp(isFiniteNumber(scene.bounce) ? scene.bounce : 1, 0, 1);

    const maxSubsteps = Number.isInteger(options.maxSubsteps) && options.maxSubsteps > 0 ? options.maxSubsteps : 4096;
    const courantRate = computeGhostCourantRate(scene, dt);
    let substeps = 1;
    if (options.substepping !== false && courantRate > 0.1) {
      substeps = Math.ceil(courantRate / 0.1);
      if (substeps > maxSubsteps) {
        if ((courantRate / maxSubsteps) > 0.5) {
          throw new Error(`Simulation became unstable; Courant rate ${courantRate.toFixed(2)} exceeds stability limit for maxSubsteps=${maxSubsteps}.`);
        }
        substeps = maxSubsteps;
      }
    }
    const subDt = dt / substeps;

    let workDamping = 0;
    let workInelasticBody = 0;
    let workInelasticWall = 0;
    let projectionDeltaUg = 0;

    for (let stepIdx = 0; stepIdx < substeps; stepIdx++) {
      const f = bs.map(b => ({ x: 0, y: b.m * g }));
      const dampedSprings = [];

      // 1. Gravitational N-body attraction
      if (scene.G) {
        for (let i = 0; i < bs.length; i++) {
          for (let j = i + 1; j < bs.length; j++) {
            const a = bs[i];
            const b = bs[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d2 = dx * dx + dy * dy + 0.01;
            const q = scene.G * a.m * b.m / Math.pow(d2, 1.5);
            f[i].x += q * dx;
            f[i].y += q * dy;
            f[j].x -= q * dx;
            f[j].y -= q * dy;
          }
        }
      }

      // 2. Conservative Spring Forces (collect viscous dampers for exact operator-split step 3b)
      for (const l of (scene.springs || [])) {
        const i = ix.get(l.a);
        const j = ix.get(l.b);
        const a = bs[i];
        const b = bs[j];
        if (!a || !b) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < 1e-8) continue;

        const nx = dx / d;
        const ny = dy / d;
        const springForce = (isFiniteNumber(l.k) ? l.k : 0) * (d - l.length);
        f[i].x += springForce * nx;
        f[i].y += springForce * ny;
        f[j].x -= springForce * nx;
        f[j].y -= springForce * ny;

        const dampingCoeff = isFiniteNumber(l.damping) ? l.damping : 0;
        if (dampingCoeff > 0) {
          dampedSprings.push({ a, b, nx, ny, dampingCoeff });
        }
      }

      // 3a. Conservative velocity update (Semi-implicit Euler)
      bs.forEach((b, i) => {
        if (b.fixed) return;
        b.vx += (f[i].x / b.m) * subDt;
        b.vy += (f[i].y / b.m) * subDt;
      });

      // 3b. Viscous damping velocity update with exact midpoint work accounting (strictly <= 0)
      for (const ds of dampedSprings) {
        const relVPre = (ds.b.vx - ds.a.vx) * ds.nx + (ds.b.vy - ds.a.vy) * ds.ny;
        if (Math.abs(relVPre) <= 1e-12) continue;
        const dampingForce = ds.dampingCoeff * relVPre;
        const jx = dampingForce * ds.nx * subDt;
        const jy = dampingForce * ds.ny * subDt;
        if (!ds.a.fixed) {
          ds.a.vx += jx / ds.a.m;
          ds.a.vy += jy / ds.a.m;
        }
        if (!ds.b.fixed) {
          ds.b.vx -= jx / ds.b.m;
          ds.b.vy -= jy / ds.b.m;
        }
        const relVPost = (ds.b.vx - ds.a.vx) * ds.nx + (ds.b.vy - ds.a.vy) * ds.ny;
        const relVMid = 0.5 * (relVPre + relVPost);
        workDamping -= dampingForce * relVMid * subDt;
      }

      // 3c. Position drift
      bs.forEach(b => {
        if (b.fixed) return;
        b.x += b.vx * subDt;
        b.y += b.vy * subDt;
      });

      // 4. Body-to-body contacts & Inelastic impulse dissipation (+ O(N^2+S) overlap projection delta-U)
      const Gval = Number.isFinite(scene.G) ? scene.G : 0;
      const projSprings = Array.isArray(scene.springs) ? scene.springs : [];
      const projIdx = new Map(bs.map((b, idx) => [b.id, idx]));
      const computeProjectionU = () => {
        let u = 0;
        if (g !== 0) {
          for (let bi = 0; bi < bs.length; bi++) u += bs[bi].m * g * (8 - bs[bi].y);
        }
        if (projSprings.length > 0) {
          for (let si = 0; si < projSprings.length; si++) {
            const l = projSprings[si];
            if (!isFiniteNumber(l.k) || !isFiniteNumber(l.length)) throw new Error('Non-finite spring parameter.');
            const ai = projIdx.get(l.a), bj = projIdx.get(l.b);
            if (ai === undefined || bj === undefined) continue;
            const sa = bs[ai], sb = bs[bj];
            u += 0.5 * l.k * (Math.hypot(sb.x - sa.x, sb.y - sa.y) - l.length) ** 2;
          }
        }
        if (Gval !== 0) {
          for (let i = 0; i < bs.length; i++) {
            for (let j = i + 1; j < bs.length; j++) {
              const sa = bs[i], sb = bs[j];
              u -= (Gval * sa.m * sb.m) / Math.sqrt((sa.x - sb.x) ** 2 + (sa.y - sb.y) ** 2 + 0.01);
            }
          }
        }
        return u;
      };
      const hasAnyPotential = g !== 0 || Gval !== 0 || projSprings.length > 0;
      const uBeforeProj = hasAnyPotential ? computeProjectionU() : 0;
      let anyProjected = false;
      for (let i = 0; i < bs.length; i++) {
        for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i];
          const b = bs[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const rr = a.r + b.r;
          if (d >= rr) continue;

          const nx = d > 1e-8 ? dx / d : 1;
          const ny = d > 1e-8 ? dy / d : 0;
          const ia = a.fixed ? 0 : 1 / a.m;
          const ib = b.fixed ? 0 : 1 / b.m;
          const sum = ia + ib;
          if (!sum) continue;

          const overlap = rr - d;
          a.x -= (nx * overlap * ia) / sum;
          a.y -= (ny * overlap * ia) / sum;
          b.x += (nx * overlap * ib) / sum;
          b.y += (ny * overlap * ib) / sum;
          anyProjected = true;

          const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rel < 0) {
            const impulse = (-(1 + bounce) * rel) / sum;
            a.vx -= impulse * nx * ia;
            a.vy -= impulse * ny * ia;
            b.vx += impulse * nx * ib;
            b.vy += impulse * ny * ib;

            // Inelastic kinetic energy dissipation: Delta K = -0.5 * ((1 - e^2)/(ia + ib)) * rel^2 <= 0
            if (bounce < 1) {
              const deltaK = -0.5 * ((1 - bounce * bounce) / sum) * rel * rel;
              workInelasticBody += deltaK;
            }
          }
        }
      }

      // 5. Boundary wall collisions & Wall inelastic dissipation (+ O(N^2+S) overlap projection delta-U)
      if (scene.wall) {
        for (const b of bs) {
          if (b.fixed) continue;

          // X boundaries [b.r, 12 - b.r]
          if (b.x < b.r) {
            b.x = b.r;
            anyProjected = true;
            if (b.vx < 0) {
              const vBefore = b.vx;
              b.vx = -b.vx * bounce;
              if (bounce < 1) {
                workInelasticWall -= 0.5 * b.m * vBefore * vBefore * (1 - bounce * bounce);
              }
            }
          } else if (b.x > 12 - b.r) {
            b.x = 12 - b.r;
            anyProjected = true;
            if (b.vx > 0) {
              const vBefore = b.vx;
              b.vx = -b.vx * bounce;
              if (bounce < 1) {
                workInelasticWall -= 0.5 * b.m * vBefore * vBefore * (1 - bounce * bounce);
              }
            }
          }

          // Y boundaries [b.r, 8 - b.r]
          if (b.y < b.r) {
            b.y = b.r;
            anyProjected = true;
            if (b.vy < 0) {
              const vBefore = b.vy;
              b.vy = -b.vy * bounce;
              if (bounce < 1) {
                workInelasticWall -= 0.5 * b.m * vBefore * vBefore * (1 - bounce * bounce);
              }
            }
          } else if (b.y > 8 - b.r) {
            b.y = 8 - b.r;
            anyProjected = true;
            if (b.vy > 0) {
              const vBefore = b.vy;
              b.vy = -b.vy * bounce;
              if (bounce < 1) {
                workInelasticWall -= 0.5 * b.m * vBefore * vBefore * (1 - bounce * bounce);
              }
            }
          }
        }
      }
      if (anyProjected && hasAnyPotential) {
        projectionDeltaUg += (computeProjectionU() - uBeforeProj);
      }

      if (bs.some(b => ![b.x, b.y, b.vx, b.vy].every(Number.isFinite))) {
        throw new Error('Simulation became unstable; reset or lower stiffness.');
      }
    }

    const stepDissipatedWork = workDamping + workInelasticBody + workInelasticWall + projectionDeltaUg;

    return {
      scene,
      stepDissipatedWork,
      workDamping,
      workInelasticBody,
      workInelasticWall,
      projectionDeltaUg,
      projectionDeltaU: projectionDeltaUg,
      substeps
    };
  }

  /**
   * Creates a Work-Energy Conservation Tracker for recording and plotting
   * kinetic, potential, total, dissipated work, and energy balance.
   */
  function createWorkEnergyTracker(initialScene, options = {}) {
    const maxHistory = Math.floor(clamp(Number(options.maxHistory) || 180, 30, 720));
    const tolerance = options.tolerance === undefined ? 1e-4 : options.tolerance;
    if (!isFiniteNumber(tolerance) || tolerance <= 0) {
      throw new Error('Invalid tolerance in work-energy tracker: must be a positive finite number.');
    }

    function computeInitialEnergy(scene, label) {
      if (!scene) return 0;
      let total;
      try { total = computeSceneEnergy(scene).total; }
      catch (err) { throw /non-finite/i.test(err.message) ? new Error(`Non-finite initial energy in ${label}: ${err.message}`) : err; }
      if (!isFiniteNumber(total)) throw new Error(`Non-finite initial energy in ${label}.`);
      return total;
    }

    let initialEnergy = computeInitialEnergy(initialScene, 'work-energy tracker');
    let accumulatedWork = 0;
    let history = [];

    function reset(scene) {
      initialEnergy = computeInitialEnergy(scene, 'work-energy tracker reset');
      accumulatedWork = 0;
      history = [];
    }

    function record(scene, t = 0, workInStep = 0) {
      if (!scene) return null;
      if (!isFiniteNumber(t)) {
        throw new Error('Non-finite time in work-energy record.');
      }
      if (!isFiniteNumber(workInStep)) {
        throw new Error('Non-finite workInStep in work-energy record.');
      }
      const energy = computeSceneEnergy(scene);
      if (!energy || !isFiniteNumber(energy.kinetic) || !isFiniteNumber(energy.potential) || !isFiniteNumber(energy.total)) {
        throw new Error('Non-finite energy detected in work-energy record.');
      }
      const prevWork = accumulatedWork;
      const nextWork = accumulatedWork + workInStep;
      if (!Number.isFinite(nextWork)) {
        throw new Error('Accumulated work overflowed finite bounds in work-energy record.');
      }
      accumulatedWork = nextWork;
      const balance = energy.total - accumulatedWork;
      const denom = Math.abs(initialEnergy) > 1e-6 ? Math.abs(initialEnergy) : 1.0;
      const drift = Math.abs(balance - initialEnergy) / denom;
      if (!Number.isFinite(balance) || !Number.isFinite(drift)) {
        accumulatedWork = prevWork;
        throw new Error('Non-finite work-energy balance or drift detected.');
      }

      const recordPoint = {
        t: Number(t) || 0,
        kinetic: energy.kinetic,
        potential: energy.potential,
        gravityPotential: energy.gravityPotential,
        springPotential: energy.springPotential,
        attractionPotential: energy.attractionPotential,
        total: energy.total,
        workDissipated: accumulatedWork,
        balance,
        drift
      };

      history.push(recordPoint);
      while (history.length > maxHistory) {
        history.shift();
      }

      return recordPoint;
    }

    function audit(currentScene, pendingWork = 0) {
      if (!isFiniteNumber(pendingWork)) {
        throw new Error('Non-finite pendingWork in work-energy audit.');
      }
      const extraWork = pendingWork;
      const totalDissipated = accumulatedWork + extraWork;
      if (!Number.isFinite(totalDissipated)) {
        throw new Error('Total dissipated work overflowed finite bounds in work-energy audit.');
      }
      const currentEnergy = currentScene ? computeSceneEnergy(currentScene).total : (history.length ? history[history.length - 1].total : 0);
      if (!isFiniteNumber(currentEnergy)) {
        throw new Error('Non-finite energy detected in work-energy audit.');
      }
      const balance = currentEnergy - totalDissipated;
      const denom = Math.abs(initialEnergy) > 1e-6 ? Math.abs(initialEnergy) : 1.0;
      const balanceError = Math.abs(balance - initialEnergy);
      const relativeDrift = balanceError / denom;
      if (!isFiniteNumber(balance) || !isFiniteNumber(balanceError) || !isFiniteNumber(relativeDrift)) {
        throw new Error('Non-finite work-energy balance or drift detected in audit.');
      }
      const isConservative = Math.abs(totalDissipated) < 1e-9;

      return {
        initialEnergy,
        currentEnergy,
        totalWorkDissipated: totalDissipated,
        balance,
        balanceError,
        relativeDrift,
        isConservative,
        workEnergyTheoremHolds: relativeDrift < tolerance
      };
    }

    function renderPlot(ctx, width = 900, height = 120, plotOptions = {}) {
      if (!ctx || history.length === 0) return;

      const mode = plotOptions.mode || 'work-energy'; // 'work-energy' or 'classic'
      ctx.clearRect(0, 0, width, height);

      // Collect values based on mode
      const seriesConfigs = mode === 'work-energy' ? [
        { key: 'kinetic', color: '#74ebcb', label: 'Kinetic (K)', width: 2 },
        { key: 'potential', color: '#f3b76a', label: 'Potential (U)', width: 2 },
        { key: 'total', color: '#75baff', label: 'Total (E)', width: 2 },
        { key: 'workDissipated', color: '#ff7b90', label: 'Dissipated (W_diss)', width: 1.5, dash: [4, 4] },
        { key: 'balance', color: '#eafff9', label: 'Balance (E - W)', width: 2 }
      ] : [
        { key: 'kinetic', color: '#74ebcb', label: 'Kinetic', width: 2 },
        { key: 'potential', color: '#f3b76a', label: 'Potential', width: 2 },
        { key: 'total', color: '#d6e7ff', label: 'Total', width: 2 }
      ];

      const allValues = history.flatMap(pt => seriesConfigs.map(s => pt[s.key]));
      let minVal = Math.min(0, ...allValues);
      let maxVal = Math.max(1, ...allValues);
      const span = Math.max(1e-6, maxVal - minVal);

      // Pad range by 5%
      const lo = minVal - span * 0.05;
      const hi = maxVal + span * 0.05;
      const range = hi - lo;

      // Draw zero baseline if visible
      if (lo <= 0 && hi >= 0) {
        const yZero = height - 10 - ((0 - lo) / range) * (height - 20);
        ctx.strokeStyle = '#344b56';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(0, yZero);
        ctx.lineTo(width, yZero);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw grid lines
      ctx.strokeStyle = '#1b2a33';
      ctx.lineWidth = 1;
      for (let step = 1; step <= 3; step++) {
        const y = height - 10 - (step / 4) * (height - 20);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Plot series curves
      const maxPts = maxHistory - 1;
      for (const s of seriesConfigs) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        if (s.dash) ctx.setLineDash(s.dash);
        else ctx.setLineDash([]);

        ctx.beginPath();
        history.forEach((pt, i) => {
          const x = (i / maxPts) * width;
          const y = height - 10 - ((pt[s.key] - lo) / range) * (height - 20);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Legend overlay in top right
      ctx.font = '10px monospace';
      let legendX = width - (mode === 'work-energy' ? 440 : 250);
      const legendY = 14;

      for (const s of seriesConfigs) {
        const lastVal = history[history.length - 1][s.key];
        ctx.fillStyle = s.color;
        ctx.fillRect(legendX, legendY - 8, 8, 8);
        ctx.fillStyle = '#cfdee6';
        const txt = `${s.key.toUpperCase()}: ${lastVal.toFixed(1)}J`;
        ctx.fillText(txt, legendX + 12, legendY);
        legendX += mode === 'work-energy' ? 88 : 80;
      }
    }

    function exportCSV() {
      const headers = ['time_s', 'kinetic_J', 'potential_J', 'total_J', 'work_dissipated_J', 'energy_balance_J', 'relative_drift'];
      const rows = history.map(h => [
        h.t.toFixed(4),
        h.kinetic.toFixed(6),
        h.potential.toFixed(6),
        h.total.toFixed(6),
        h.workDissipated.toFixed(6),
        h.balance.toFixed(6),
        h.drift.toExponential(4)
      ].join(','));
      return [headers.join(','), ...rows].join('\r\n');
    }

    function exportJSON() {
      return JSON.stringify({
        audit: audit(),
        history
      }, null, 2);
    }

    return {
      get maxHistory() { return maxHistory; },
      get initialEnergy() { return initialEnergy; },
      get accumulatedWork() { return accumulatedWork; },
      getHistory() { return history.map(h => ({ ...h })); },
      reset,
      record,
      audit,
      renderPlot,
      captureCheckpoint: () => ({
        initialEnergy,
        accumulatedWork,
        history: history.map(h => ({ ...h }))
      }),
      restoreCheckpoint: (cp) => {
        if (!cp || typeof cp !== 'object') return;
        if (isFiniteNumber(cp.initialEnergy)) initialEnergy = cp.initialEnergy;
        if (isFiniteNumber(cp.accumulatedWork)) accumulatedWork = cp.accumulatedWork;
        if (Array.isArray(cp.history)) history = cp.history.map(h => ({ ...h }));
      },
      exportCSV,
      exportJSON
    };
  }

  return {
    createGhostTrail,
    createWorkEnergyTracker,
    computeSceneEnergy,
    stepWithWorkEnergy
  };
});
