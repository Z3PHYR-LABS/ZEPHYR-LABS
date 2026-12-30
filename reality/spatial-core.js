'use strict';

const SpatialCore = (function spatialCore() {
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const mag = a => Math.hypot(...a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const colors = ['#75e4c1', '#c3a6ff', '#f5bc76', '#75baff'];

  const f = (x, a, b) => typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b;
  const vec = (x, lim) => Array.isArray(x) && x.length === 3 && x.every(v => f(v, -lim, lim));
  const hex = x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
  const RESERVED_BODY_IDS = new Set([
    '__proto__', 'constructor', 'prototype',
    'tostring', 'valueof', 'hasownproperty', 'isprototypeof',
    'propertyisenumerable', 'tolocalestring',
    '__definegetter__', '__definesetter__', '__lookupgetter__', '__lookupsetter__'
  ]);
  const isReservedBodyId = id => typeof id === 'string' && RESERVED_BODY_IDS.has(id.toLowerCase());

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

  function body(i, p, v = [0, 0, 0], fixed = false, r = 0.42) {
    const isFixed = !!fixed;
    return {
      id: 'body-' + i,
      p: [...p],
      v: isFixed ? [0, 0, 0] : [...v],
      m: 1,
      r,
      fixed: isFixed,
      color: isFixed ? '#dfb36f' : colors[i % 4]
    };
  }

  function preset(name) {
    if (name === 'pendulum') {
      return {
        schema: 1,
        gravity: 9.8,
        bounce: 0.75,
        bodies: [
          body(0, [0, 3.5, 0], [0, 0, 0], true, 0.22),
          body(1, [2, 1.2, 0.8], [0, 0, 1.5], false, 0.45)
        ],
        springs: [{ a: 0, b: 1, length: 3.1, k: 180, damping: 0.08 }]
      };
    }
    if (name === 'chain') {
      const bs = [body(0, [-2.6, 3.6, 0], [0, 0, 0], true, 0.2)];
      for (let i = 1; i <= 5; i++) {
        bs.push(body(i, [-2.6 + i * 0.85, 3.6 - i * 0.78, i * 0.22], [0, 0, i * 0.25], false, 0.26));
      }
      return {
        schema: 1,
        gravity: 9.8,
        bounce: 0.75,
        bodies: bs,
        springs: bs.slice(1).map((_, i) => ({ a: i, b: i + 1, length: 1.18, k: 220, damping: 0.15 }))
      };
    }
    if (name === 'oscillator') {
      return {
        schema: 1,
        gravity: 0,
        bounce: 1,
        bodies: [
          body(0, [-2, 0, 0], [0, 0, 0], true, 0.22),
          body(1, [1, 0, 0], [0, 0, 0], false, 0.45)
        ],
        springs: [{ a: 0, b: 1, length: 2, k: 12, damping: 0 }]
      };
    }
    if (name === 'collision') {
      return {
        schema: 1,
        gravity: 0,
        bounce: 1,
        bodies: [
          body(0, [-0.5, 0, -0.1], [1, 0, 0], false, 0.6),
          body(1, [0.5, 0, 0.1], [-1, 0, 0], false, 0.6)
        ],
        springs: []
      };
    }
    return {
      schema: 1,
      gravity: 9.8,
      bounce: 0.8,
      bodies: Array.from({ length: 8 }, (_, i) =>
        body(
          i,
          [(i % 4 - 1.5) * 1.35, 1 + Math.floor(i / 4) * 1.1, ((i * 3) % 5 - 2) * 0.65],
          [Math.sin(i) * 1.8, 0, Math.cos(i) * 1.8]
        )
      ),
      springs: []
    };
  }

  function defaults(name = 'pendulum') {
    return preset(name);
  }

  function isPlainObject(o) {
    try {
      if (!o || typeof o !== 'object' || Array.isArray(o) || o === Object.prototype) return false;
      const pr = Object.getPrototypeOf(o);
      if (pr === null) {
        const cd = Object.getOwnPropertyDescriptor(o, 'constructor');
        const td = Object.getOwnPropertyDescriptor(o, Symbol.toStringTag);
        return !(td && (td.get || td.set)) && !(cd && (cd.get || cd.set)) && !(cd && cd.value && cd.value.prototype === o);
      }
      if (pr === Object.prototype) {
        const cd = Object.getOwnPropertyDescriptor(o, 'constructor');
        const td = Object.getOwnPropertyDescriptor(o, Symbol.toStringTag);
        return !(td && (td.get || td.set)) && !(cd && (cd.get || cd.set));
      }
      if (Object.getPrototypeOf(pr) !== null) return false;
      const cd = Object.getOwnPropertyDescriptor(pr, 'constructor');
      const cdO = Object.getOwnPropertyDescriptor(o, 'constructor');
      return !(cdO && (cdO.get || cdO.set)) && !!cd && cd.enumerable === false && typeof cd.value === 'function' && cd.value.name === 'Object' && cd.value.prototype === pr && /^function Object\(\) \{[ \t\r\n]*\[native code\][ \t\r\n]*\}$/.test(Function.prototype.toString.call(cd.value)) && !Object.getOwnPropertyDescriptor(pr, Symbol.toStringTag) && !Object.getOwnPropertyDescriptor(o, Symbol.toStringTag) && Object.prototype.toString.call(o) === '[object Object]';
    } catch {
      return false;
    }
  }

  function migrate(s) {
    if (s === undefined) return defaults();
    if (!isPlainObject(s)) {
      throw Error('Invalid experiment: top-level value must be a plain object.');
    }
    if (Object.keys(s).length === 0) return defaults();
    const isPlainObjEarly = isPlainObject;
    if (Array.isArray(s.bodies)) {
      for (let i = 0; i < s.bodies.length; i++) {
        if (!isPlainObjEarly(s.bodies[i])) {
          throw Error('Invalid experiment: body ' + i + ' must be a plain object.');
        }
      }
    }
    if (Array.isArray(s.springs)) {
      for (let i = 0; i < s.springs.length; i++) {
        if (!isPlainObjEarly(s.springs[i])) {
          throw Error('Invalid spring: spring entry must be a plain object.');
        }
      }
    }
    const cloned = safeClone(s);
    const base = defaults();

    const rawSchema = cloned.schema;
    if (rawSchema !== undefined && rawSchema !== null && rawSchema !== 0 && rawSchema !== 1) {
      throw Error('Unsupported schema version ' + rawSchema);
    }
    const schema = 1;

    if (cloned.gravity !== undefined && !f(cloned.gravity, -50, 50)) {
      throw Error('Invalid experiment: gravity must be a finite number in [-50, 50].');
    }
    if (cloned.bounce !== undefined && !f(cloned.bounce, 0, 1)) {
      throw Error('Invalid experiment: bounce must be a finite number in [0, 1].');
    }
    const gravity = cloned.gravity !== undefined ? cloned.gravity : base.gravity;
    const bounce = cloned.bounce !== undefined ? cloned.bounce : base.bounce;

    if (cloned.bodies !== undefined) {
      if (!Array.isArray(cloned.bodies)) {
        throw Error('Invalid experiment: bodies must be an array.');
      }
      if (cloned.bodies.length === 0) {
        throw Error('Invalid experiment: bodies array must not be empty.');
      }
    }
    const rawBodies = cloned.bodies === undefined ? base.bodies : cloned.bodies;
    if (rawBodies.length > 32) {
      throw Error('Invalid experiment: bodies array exceeds maximum length of 32.');
    }
    const bodyIdToIndex = new Map();
    const bodies = [];
    const usedIds = new Set();
    const reservedIds = new Set();
    const bodyLimit = rawBodies.length;

    const validIdRe = /^[a-zA-Z0-9_-]{1,64}$/;
    for (let idx = 0; idx < bodyLimit; idx++) {
      const b = rawBodies[idx];
      if (!b || typeof b !== 'object' || Array.isArray(b)) {
        throw Error('Invalid experiment: body ' + idx + ' must be an object.');
      }
      if (!vec(b.p, 100)) {
        throw Error('Invalid experiment: body ' + idx + ' requires a finite 3-element position p.');
      }
      if (b.v !== undefined && !vec(b.v, 100)) {
        throw Error('Invalid experiment: body ' + idx + ' has invalid velocity v.');
      }
      if (b.m !== undefined && !f(b.m, 0.01, 100)) {
        throw Error('Invalid experiment: body ' + idx + ' has invalid mass m.');
      }
      if (b.r !== undefined && !f(b.r, 0.02, 2.0)) {
        throw Error('Invalid experiment: body ' + idx + ' has invalid radius r.');
      }
      if (b.color !== undefined && !hex(b.color)) {
        throw Error('Invalid experiment: body ' + idx + ' has invalid color.');
      }
      if (b.id !== undefined && typeof b.id !== 'string') {
        throw Error('Invalid experiment: body ' + idx + ' id must be a string.');
      }
      if (b.fixed !== undefined && typeof b.fixed !== 'boolean') {
        throw Error('Invalid experiment: body ' + idx + ' fixed must be a boolean.');
      }
      if (isReservedBodyId(b.id)) {
        throw Error('Invalid body ID ' + b.id);
      }
      if (typeof b.id === 'string' && validIdRe.test(b.id)) {
        reservedIds.add(b.id.toLowerCase());
      }
    }

    for (let idx = 0; idx < bodyLimit; idx++) {
      const b = rawBodies[idx];

      const hasExplicitValidId = typeof b.id === 'string' && validIdRe.test(b.id) && !isReservedBodyId(b.id);
      const baseId = hasExplicitValidId ? b.id : 'body-' + idx;
      let id = baseId;
      if (usedIds.has(id.toLowerCase()) || (!hasExplicitValidId && reservedIds.has(id.toLowerCase()))) {
        let suffix = 1;
        do {
          const suffixStr = '-' + suffix;
          id = baseId.slice(0, Math.max(1, 64 - suffixStr.length)) + suffixStr;
          suffix++;
        } while (usedIds.has(id.toLowerCase()) || reservedIds.has(id.toLowerCase()));
      }
      usedIds.add(id.toLowerCase());

      const fixed = b.fixed === true;
      const p = [...b.p];
      const v = fixed ? [0, 0, 0] : (b.v !== undefined ? [...b.v] : [0, 0, 0]);
      const m = b.m !== undefined ? b.m : 1.0;
      const r = b.r !== undefined ? b.r : 0.42;
      const color = b.color !== undefined ? b.color : (fixed ? '#dfb36f' : colors[idx % 4]);

      bodyIdToIndex.set(id.toLowerCase(), bodies.length);
      if (b.id && typeof b.id === 'string' && !bodyIdToIndex.has(b.id.toLowerCase())) {
        bodyIdToIndex.set(b.id.toLowerCase(), bodies.length);
      }

      bodies.push({ id, p, v, m, r, fixed, color });
    }

    if (bodies.length === 0) {
      throw Error('Invalid experiment: bodies array must not be empty.');
    }

    if (cloned.springs !== undefined && !Array.isArray(cloned.springs)) {
      throw Error('Invalid experiment: springs must be an array.');
    }
    const rawSprings = cloned.springs === undefined ? [] : cloned.springs;
    if (rawSprings.length > 64) {
      throw Error('Invalid experiment: springs array exceeds maximum length of 64.');
    }
    const springs = [];

    for (const j of rawSprings) {
      if (!j || typeof j !== 'object' || Array.isArray(j)) {
        throw Error('Invalid spring: spring entry must be an object.');
      }

      let a = j.a;
      let b = j.b;

      if (typeof a === 'string') {
        if (!bodyIdToIndex.has(a.toLowerCase())) throw Error('Invalid spring: dangling body ID ' + a);
        a = bodyIdToIndex.get(a.toLowerCase());
      }
      if (typeof b === 'string') {
        if (!bodyIdToIndex.has(b.toLowerCase())) throw Error('Invalid spring: dangling body ID ' + b);
        b = bodyIdToIndex.get(b.toLowerCase());
      }

      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= bodies.length || b >= bodies.length || a === b) {
        throw Error('Invalid spring: invalid endpoint indices.');
      }
      if (j.k !== undefined && !f(j.k, 0, 500)) {
        throw Error('Invalid spring: invalid stiffness k.');
      }
      if (j.damping !== undefined && !f(j.damping, 0, 50)) {
        throw Error('Invalid spring: invalid damping.');
      }
      if (j.length !== undefined && !f(j.length, 0.05, 20)) {
        throw Error('Invalid spring: invalid rest length.');
      }

      const defaultLen = mag(sub(bodies[b].p, bodies[a].p)) || 1.0;
      const length = j.length !== undefined ? j.length : Math.max(0.05, Math.min(20, defaultLen));
      const k = j.k !== undefined ? j.k : 100;
      const damping = j.damping !== undefined ? j.damping : 0.1;

      springs.push({ a, b, length, k, damping });
    }

    const dampingOnBody = new Float64Array(bodies.length);
    for (const j of springs) {
      dampingOnBody[j.a] += j.damping;
      dampingOnBody[j.b] += j.damping;
    }
    for (const j of springs) {
      const capA = bodies[j.a].fixed ? 1.0 : Math.min(1.0, (240 * bodies[j.a].m) / Math.max(1e-9, dampingOnBody[j.a]));
      const capB = bodies[j.b].fixed ? 1.0 : Math.min(1.0, (240 * bodies[j.b].m) / Math.max(1e-9, dampingOnBody[j.b]));
      const rawScale = Math.min(capA, capB);
      j.damping *= rawScale < 1.0 ? rawScale * (1 - 1e-12) : 1.0;
    }

    return {
      schema,
      gravity,
      bounce,
      bodies,
      springs
    };
  }

  function normalize(s) {
    return migrate(s);
  }

  function validate(s) {
    if (!isPlainObject(s)) throw Error('Invalid experiment');

    const rawSchema = s.schema;
    if (rawSchema !== undefined) {
      if (typeof rawSchema !== 'number' || !Number.isInteger(rawSchema) || rawSchema !== 1) {
        throw Error('Invalid experiment: unsupported schema version ' + rawSchema);
      }
    }

    if (s.springs !== undefined && !Array.isArray(s.springs)) throw Error('Invalid experiment');
    if (!f(s.gravity, -50, 50) || !f(s.bounce, 0, 1) || !Array.isArray(s.bodies) || s.bodies.length < 1 || s.bodies.length > 32 || (s.springs ?? []).length > 64) {
      throw Error('Invalid experiment');
    }

    const ids = new Set();
    const isPlainObj = isPlainObject;
    for (let i = 0; i < s.bodies.length; i++) {
      const b = s.bodies[i];
      if (!isPlainObj(b)) throw Error('Invalid body ' + i);
      if (b.id === null || (b.id !== undefined && (typeof b.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(b.id) || isReservedBodyId(b.id)))) {
        throw Error('Invalid body ID ' + b.id);
      }
      const id = b.id ?? ('body-' + i);
      const idLow = id.toLowerCase();
      if (ids.has(idLow)) {
        throw Error('Invalid body ID ' + id);
      }
      ids.add(idLow);

      if (!vec(b.p, 100) || !vec(b.v, 100) || !f(b.m, 0.01, 100) || !f(b.r, 0.02, 2.0) || !(b.fixed === undefined || typeof b.fixed === 'boolean') || !hex(b.color)) {
        throw Error('Invalid body ' + i);
      }
    }

    const dampingOnBody = new Float64Array(s.bodies.length);
    for (const j of s.springs ?? []) {
      if (!isPlainObj(j) || !Number.isInteger(j.a) || !Number.isInteger(j.b) || j.a < 0 || j.b < 0 || j.a >= s.bodies.length || j.b >= s.bodies.length || j.a === j.b || !f(j.length, 0.05, 20) || !f(j.k, 0, 500) || !f(j.damping, 0, 50)) {
        throw Error('Invalid spring');
      }
      dampingOnBody[j.a] += j.damping;
      dampingOnBody[j.b] += j.damping;
    }
    for (let i = 0; i < s.bodies.length; i++) {
      const b = s.bodies[i];
      if (!b.fixed && dampingOnBody[i] * (1 / 240) / b.m > 1.0) {
        throw Error('Invalid spring: cumulative damping exceeds stability limit for connected body mass');
      }
    }

    return {
      schema: 1,
      gravity: s.gravity,
      bounce: s.bounce,
      bodies: s.bodies.map((b, i) => ({
        id: b.id ?? 'body-' + i,
        fixed: !!b.fixed,
        p: [...b.p],
        v: b.fixed ? [0, 0, 0] : [...b.v],
        m: b.m,
        r: b.r,
        color: b.color
      })),
      springs: (s.springs ?? []).map(j => ({
        a: j.a,
        b: j.b,
        length: j.length,
        k: j.k,
        damping: j.damping
      }))
    };
  }

  function step(s, dt = 1 / 240) {
    if (typeof dt !== 'number' || !Number.isFinite(dt) || dt <= 0 || dt > 0.1) {
      throw Error('Invalid dt: must be a positive finite number <= 0.1');
    }
    if (!s || !Array.isArray(s.bodies) || !s.bodies.length) {
      throw Error('Invalid experiment: bodies array must not be empty.');
    }
    if (s.bodies.length > 80) {
      throw Error('Too many bodies (max 80).');
    }
    if (s.springs !== undefined && !Array.isArray(s.springs)) {
      throw Error('Invalid spring: springs must be an array.');
    }
    if ((s.springs?.length ?? 0) > 64) {
      throw Error('Too many springs (max 64).');
    }

    if (typeof s.gravity !== 'number' || !Number.isFinite(s.gravity) || s.gravity < -50 || s.gravity > 50) {
      throw Error('Invalid gravity: must be a finite number in [-50, 50].');
    }
    if (typeof s.bounce !== 'number' || !Number.isFinite(s.bounce) || s.bounce < 0 || s.bounce > 1) {
      throw Error('Invalid bounce: must be a finite number in [0, 1].');
    }

    const bs = s.bodies;
    for (const b of bs) {
      if (!b || typeof b !== 'object') {
        throw Error('Invalid experiment: body must be an object.');
      }
      if (b.fixed !== undefined && typeof b.fixed !== 'boolean') {
        throw Error('Invalid body fixed flag: must be a boolean.');
      }
      if (typeof b.r !== 'number' || !Number.isFinite(b.r) || b.r <= 0 || b.r >= 3.5) {
        throw Error('Invalid body radius: must be a positive finite number < 3.5.');
      }
      if (!b.fixed) {
        if (typeof b.m !== 'number') {
          throw Error('Invalid body mass: non-numeric mass.');
        }
        if (!Number.isFinite(b.m)) {
          throw Error('Non-finite body mass.');
        }
        if (b.m <= 0) {
          throw Error('Invalid body mass: non-fixed body mass must be a positive finite number');
        }
      }
      if (!Array.isArray(b.p) || b.p.length !== 3 || !Array.isArray(b.v) || b.v.length !== 3 || ![...b.p, ...b.v].every(v => typeof v === 'number')) {
        throw Error('Invalid body position/velocity vector.');
      }
      if (![...b.p, ...b.v].every(Number.isFinite)) {
        throw Error('Numerical instability');
      }
    }

    for (const j of s.springs ?? []) {
      if (!j || typeof j !== 'object') {
        throw Error('Invalid spring: spring entry must be an object.');
      }
      if (!Number.isInteger(j.a) || !Number.isInteger(j.b) || j.a < 0 || j.b < 0 || j.a >= bs.length || j.b >= bs.length) {
        throw Error('Invalid spring: endpoint indices a and b must be in-range integers.');
      }
      if (j.a === j.b) {
        throw Error('Invalid spring: self-spring not allowed.');
      }
      for (const field of ['k', 'damping', 'length']) {
        const val = j[field];
        if (typeof val !== 'number') {
          throw Error(`Invalid spring parameter: ${field} must be a number.`);
        }
        if (!Number.isFinite(val)) {
          throw Error(`Non-finite spring parameter: ${field}.`);
        }
        if (val < 0) {
          throw Error(`Invalid spring parameter: ${field} must be non-negative.`);
        }
      }
    }

    let maxCourant = 1;
    let maxSub = 1;
    for (let i = 0; i < bs.length; i++) {
      if (bs[i].fixed) continue;
      let cTotal = 0;
      let kTotal = 0;
      for (const j of s.springs ?? []) {
        if (j.a === i || j.b === i) {
          cTotal += j.damping;
          kTotal += j.k;
        }
      }
      const cRate = (cTotal / bs[i].m) * dt;
      const kRate = Math.sqrt(kTotal / bs[i].m) * dt;
      const rate = cRate + kRate;
      const sub = cRate * 2 + kRate * 16;
      if (!Number.isFinite(cTotal) || !Number.isFinite(kTotal) || !Number.isFinite(rate) || !Number.isFinite(sub)) {
        throw Error('Body mass/spring ratio overflowed.');
      }
      if (rate > maxCourant) maxCourant = rate;
      if (sub > maxSub) maxSub = sub;
    }
    if (!Number.isFinite(maxCourant) || !Number.isFinite(maxSub)) {
      throw Error('Body mass/spring ratio overflowed.');
    }
    const MAX_SUBSTEPS = 2048;
    const neededSubsteps = Math.max(1, Math.ceil(maxSub));
    if (neededSubsteps > MAX_SUBSTEPS) {
      throw Error(`Simulation became unstable; Courant rate ${maxCourant.toFixed(2)} exceeds stability limit for maxSubsteps=${MAX_SUBSTEPS}.`);
    }
    const substeps = neededSubsteps;
    const subDt = dt / substeps;
    const work = bs.map(b => ({
      p: [b.p[0], b.p[1], b.p[2]],
      v: b.fixed ? [0, 0, 0] : [b.v[0], b.v[1], b.v[2]],
      m: b.m,
      r: b.r,
      fixed: Boolean(b.fixed)
    }));

    for (let stepIdx = 0; stepIdx < substeps; stepIdx++) {
      const forces = work.map(b => [0, -s.gravity * b.m, 0]);

      for (const j of s.springs ?? []) {
        if (j.k === 0 && j.damping === 0) continue;
        const a = work[j.a];
        const b = work[j.b];
        const d = sub(b.p, a.p);
        const l = mag(d);
        if (l < 1e-9) continue;
        const n = d.map(x => x / l);
        const invM = (a.fixed ? 0 : 1 / a.m) + (b.fixed ? 0 : 1 / b.m);
        const effDamping = (j.damping > 0 && invM > 0) ? (j.damping / (1 + j.damping * invM * subDt)) : 0;
        const q = j.k * (l - j.length) + effDamping * dot(sub(b.v, a.v), n);
        for (let i = 0; i < 3; i++) {
          forces[j.a][i] += q * n[i];
          forces[j.b][i] -= q * n[i];
        }
      }

      work.forEach((b, i) => {
        if (b.fixed) {
          b.v = [0, 0, 0];
          return;
        }
        for (let k = 0; k < 3; k++) {
          b.v[k] += forces[i][k] / b.m * subDt;
          b.p[k] += b.v[k] * subDt;
        }
      });

      for (let i = 0; i < work.length; i++) {
        for (let j = i + 1; j < work.length; j++) {
          const a = work[i];
          const b = work[j];
          const d = sub(b.p, a.p);
          const l = mag(d);
          const r = a.r + b.r;
          if (l >= r) continue;
          const n = l > 1e-9 ? d.map(x => x / l) : [1, 0, 0];
          const u = a.fixed ? 0 : 1 / a.m;
          const v = b.fixed ? 0 : 1 / b.m;
          if (!u && !v) continue;
          const q = dot(sub(b.v, a.v), n);
          const imp = q < 0 ? -(1 + s.bounce) * q / (u + v) : 0;
          for (let k = 0; k < 3; k++) {
            a.p[k] -= n[k] * (r - l) * u / (u + v);
            b.p[k] += n[k] * (r - l) * v / (u + v);
            a.v[k] -= n[k] * imp * u;
            b.v[k] += n[k] * imp * v;
          }
        }
      }

      for (const b of work) {
        if (b.fixed) {
          b.v = [0, 0, 0];
          continue;
        }
        for (let k = 0; k < 3; k++) {
          const lo = k === 1 ? -2 + b.r : -4 + b.r;
          const hi = k === 1 ? 5 - b.r : 4 - b.r;
          if (b.p[k] < lo) {
            b.p[k] = lo;
            if (b.v[k] < 0) b.v[k] *= -s.bounce;
          }
          if (b.p[k] > hi) {
            b.p[k] = hi;
            if (b.v[k] > 0) b.v[k] *= -s.bounce;
          }
        }
        if (![...b.p, ...b.v].every(Number.isFinite)) {
          throw Error('Numerical instability');
        }
      }
    }

    for (let i = 0; i < bs.length; i++) {
      for (const arr of [bs[i].p, bs[i].v]) {
        if (Object.isFrozen(arr)) throw new TypeError('Body vector is frozen or read-only.');
        for (let k = 0; k < 3; k++) {
          const desc = Object.getOwnPropertyDescriptor(arr, k);
          if (desc ? (typeof desc.set === 'function' ? false : (desc.get || desc.set || desc.writable === false)) : !Object.isExtensible(arr)) {
            throw new TypeError('Body vector element is not writable.');
          }
        }
      }
    }

    const prev = [];
    try {
      for (let i = 0; i < bs.length; i++) {
        for (const prop of ['p', 'v']) {
          const arr = bs[i][prop];
          const next = work[i][prop];
          for (let k = 0; k < 3; k++) {
            prev.push([arr, k, arr[k]]);
            arr[k] = next[k];
          }
        }
      }
    } catch (err) {
      for (let j = prev.length - 1; j >= 0; j--) {
        try {
          prev[j][0][prev[j][1]] = prev[j][2];
        } catch {}
      }
      throw err;
    }

    return s;
  }

  function energy(s) {
    let kinetic = 0;
    let gravity = 0;
    let elastic = 0;
    for (const b of s.bodies) {
      if (!b.fixed) kinetic += 0.5 * b.m * dot(b.v, b.v);
      gravity += b.m * s.gravity * (b.p[1] + 2);
    }
    for (const j of s.springs ?? []) {
      elastic += 0.5 * j.k * (mag(sub(s.bodies[j.a].p, s.bodies[j.b].p)) - j.length) ** 2;
    }
    const total = kinetic + gravity + elastic;
    if (![kinetic, gravity, elastic, total].every(Number.isFinite)) {
      throw Error('Numerical instability in energy calculation');
    }
    return { kinetic, gravity, elastic, total };
  }

  function linkPose(a, b) {
    const d = sub(b, a);
    const l = mag(d);
    return {
      length: l,
      pose: [
        ...a.map((v, i) => (v + b[i]) / 2),
        0,
        -Math.asin(clamp(d[2] / Math.max(l, 1e-9), -1, 1)),
        Math.atan2(d[1], d[0])
      ]
    };
  }

  return {
    preset,
    defaults,
    safeClone,
    migrate,
    normalize,
    validate,
    step,
    energy,
    linkPose,
    body,
    get Integrators() {
      if (typeof RealityIntegrators !== 'undefined') return RealityIntegrators;
      if (typeof require === 'function') {
        try { return require('./integrators.js'); } catch {}
      }
      return null;
    },
    get Expressions() {
      if (typeof RealityExpressions !== 'undefined') return RealityExpressions;
      if (typeof require === 'function') {
        try { return require('./expressions.js'); } catch {}
      }
      return null;
    },
    get Ghost() {
      if (typeof RealityGhost !== 'undefined') return RealityGhost;
      if (typeof require === 'function') {
        try { return require('./ghost.js'); } catch {}
      }
      return null;
    },
    get Sweeps() {
      if (typeof RealitySweeps !== 'undefined') return RealitySweeps;
      if (typeof require === 'function') {
        try { return require('./sweep.js'); } catch {}
      }
      return null;
    },
    get Verification() {
      if (typeof RealityVerification !== 'undefined') return RealityVerification;
      if (typeof require === 'function') {
        try { return require('./verification.js'); } catch {}
      }
      return null;
    }
  };
})();

if (typeof module === 'object') module.exports = SpatialCore;
else globalThis.SpatialCore = SpatialCore;
