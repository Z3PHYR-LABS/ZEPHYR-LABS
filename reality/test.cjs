const c=require("./core.js");console.log("Passed",(function checks(c){const ok=(v,m)=>{if(!v)throw Error(m);};const throws=(fn,m)=>{let threw=false;try{fn();}catch{threw=true;}if(!threw)throw Error(m);};let s=c.preset("collision");const p=s.bodies.reduce((a,b)=>a+b.m*b.vx,0),e=c.energy(s).total;for(let i=0;i<300;i++)c.step(s);ok(Math.abs(s.bodies.reduce((a,b)=>a+b.m*b.vx,0)-p)<1e-9,"momentum");ok(Math.abs(c.energy(s).total-e)<1e-9,"elastic energy");s=c.preset("spring");for(let i=0;i<2400;i++)c.step(s);ok(s.bodies[0].x===6&&s.bodies[0].y===1,"fixed anchor");ok(Number.isFinite(c.energy(s).total),"finite energy");s=c.preset("orbit");for(let i=0;i<240;i++)c.step(s);ok(s.bodies[1].y>4,"orbit advances");let invalid=false;try{c.validate({...s,gravity:Infinity})}catch{invalid=true}ok(invalid,"reject invalid");for(const badDt of [0,-0.01,NaN,Infinity,2]){throws(()=>c.step(c.preset("collision"),badDt),"reject bad dt "+badDt);}for(const badM of [0,-1,NaN,Infinity]){const sc=c.preset("collision");sc.bodies[0].m=badM;throws(()=>c.step(sc,1/240),"reject bad mass "+badM);}const baseSpring=c.preset("spring");const evilJson=JSON.stringify(baseSpring).replace("{",'{"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad","extraJunk":123,').replace('"id":"anchor"','"__proto__":{"p2":1},"extraJunk":"x","id":"anchor"').replace('"a":"anchor"','"__proto__":{"p3":1},"extraJunk":"y","a":"anchor"');const v=c.validate(JSON.parse(evilJson));ok(Object.hasOwn(v,"__proto__")===false,"SEC-PR61-001: strip scene __proto__");ok(Object.hasOwn(v,"constructor")===false,"SEC-PR61-001: strip scene constructor");ok(Object.hasOwn(v,"prototype")===false,"SEC-PR61-001: strip scene prototype");ok(Object.hasOwn(v,"extraJunk")===false,"SEC-PR61-001: strip scene extraJunk");ok(Object.hasOwn(v.bodies[0],"__proto__")===false,"SEC-PR61-001: strip body __proto__");ok(Object.hasOwn(v.bodies[0],"extraJunk")===false,"SEC-PR61-001: strip body extraJunk");ok(Object.hasOwn(v.springs[0],"__proto__")===false,"SEC-PR61-001: strip spring __proto__");ok(Object.hasOwn(v.springs[0],"extraJunk")===false,"SEC-PR61-001: strip spring extraJunk");return 9;})(c),"checks");
// R43 #10: real RealityGhost + atomic workEnergyTracker.record() + atomic undo/redo + kill all 10 ARB-R42-007 survivors & SCI-R42-016 v.slice()
(async function testClockLogic() {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const assert = require('node:assert/strict');
  const RG = require('./ghost.js');

  const extractFn = (src, signature) => {
    const start = src.indexOf(signature);
    assert.ok(start >= 0, `${signature} not found`);
    let depth = 0, i = src.indexOf('{', start);
    for (; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
    }
    throw new Error(`Unclosed ${signature}`);
  };
  const extractBlockAfter = (src, marker) => {
    const start = src.indexOf(marker);
    assert.ok(start >= 0, `${marker} not found`);
    const open = src.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
    }
    throw new Error(`Unclosed ${marker}`);
  };

  // --- real RealityGhost workEnergyTracker.record() atomicity, finiteness & restoreCheckpoint clamp ---
  {
    const baseScene = c.preset('spring');
    const tracker = RG.createWorkEnergyTracker(baseScene);
    const badScene = { get bodies() { throw new Error('energy-boom'); }, springs: [] };
    let recordThrew = false;
    try { tracker.record(badScene, 0.1, 5.0); } catch { recordThrew = true; }
    assert.equal(recordThrew, true, 'R43 #8: throwing scene propagates from record()');
    assert.equal(tracker.accumulatedWork, 0, 'R43 #8: record() fault must not mutate accumulatedWork');
    assert.equal(tracker.audit(baseScene, 0).totalWorkDissipated, 0, 'R43 #8: totalWorkDissipated stays 0 on record() fault');

    // R45 #9/#10: non-finite initialEnergy in constructor & reset(), non-finite t & workInStep in record()
    const badInitScene = c.preset('spring');
    badInitScene.bodies[1].m = NaN;
    assert.throws(() => RG.createWorkEnergyTracker(badInitScene), /Non-finite initial energy/i, 'R45: constructor rejects NaN initialEnergy');
    assert.throws(() => tracker.reset(badInitScene), /Non-finite initial energy/i, 'R45: reset() rejects NaN initialEnergy');
    assert.throws(() => tracker.record(baseScene, NaN, 0), /Non-finite time/i, 'R45: record() rejects NaN t');
    assert.throws(() => tracker.record(baseScene, Infinity, 0), /Non-finite time/i, 'R45: record() rejects Infinity t');
    assert.throws(() => tracker.record(baseScene, 0.1, NaN), /Non-finite workInStep/i, 'R45: record() rejects NaN workInStep');
    assert.throws(() => tracker.record(baseScene, 0.1, -Infinity), /Non-finite workInStep/i, 'R45: record() rejects -Infinity workInStep');

    // R44 #10: non-finite energy & 1e308 twice overflow must throw pre-mutation
    const nanScene = c.preset('spring');
    nanScene.bodies[1].m = NaN;
    assert.throws(() => tracker.record(nanScene, 0.2, 1.0), /Non-finite energy/i, 'R44: NaN energy rejected');
    assert.equal(tracker.audit(baseScene, 0).totalWorkDissipated, 0, 'R44: NaN energy must not mutate accumulatedWork');
    assert.equal(tracker.getHistory().length, 0, 'R44: NaN energy must not push history');

    const overflowTracker = RG.createWorkEnergyTracker(baseScene);
    overflowTracker.record(baseScene, 0.1, 1e308);
    assert.equal(overflowTracker.getHistory().length, 1);
    assert.equal(overflowTracker.audit(baseScene, 0).totalWorkDissipated, 1e308);
    assert.throws(() => overflowTracker.record(baseScene, 0.2, 1e308), /overflow/i, 'R44: 1e308 twice overflows');
    assert.equal(overflowTracker.audit(baseScene, 0).totalWorkDissipated, 1e308, 'R44: overflow preserves prior accumulatedWork');
    assert.equal(overflowTracker.getHistory().length, 1, 'R44: overflow must not push history');

    // R45 #10 (kills SCI-R44-011 balance/drift finiteness guard AND accumulatedWork = prevWork rollback!)
    const balTracker = RG.createWorkEnergyTracker(baseScene);
    balTracker.record(baseScene, 0.1, -1e308);
    const hugeE = c.preset('spring');
    hugeE.bodies[1].vx = 1e154; // KE = 0.5 * m * 1e308 (finite!) while balance = KE - (-1e308) = Infinity!
    hugeE.bodies[1].m = 2.0;
    assert.throws(() => balTracker.record(hugeE, 0.2, 0), /balance|drift|overflow|Non-finite/i, 'R45: non-finite balance rejected');
    assert.equal(balTracker.audit(baseScene, 0).totalWorkDissipated, -1e308, 'R45: accumulatedWork rolled back to prevWork on balance fault');
    const balTracker2 = RG.createWorkEnergyTracker(baseScene);
    balTracker2.record(baseScene, 0.1, 5.0);
    assert.throws(() => balTracker2.record(hugeE, 0.2, -1e308), /balance|drift|Non-finite/i, 'R45: balance=1e308+1e308=Infinity rejected');
    assert.equal(balTracker2.audit(baseScene, 0).totalWorkDissipated, 5.0, 'R45: accumulatedWork rolled back strictly to prevWork=5.0');

    // R44 #10 + R45 #10 (kills truncateSnapshots(1)/(0) mutants + tests restoreCheckpoint maxGhosts clamp)
    const fifo = RG.createGhostTrail({ interval: 1, maxGhosts: 3 });
    const sc = c.preset('spring');
    fifo.capture(sc, 0.1, 1);
    fifo.capture(sc, 0.2, 2);
    fifo.capture(sc, 0.3, 3);
    const cp = fifo.captureCheckpoint();
    fifo.capture(sc, 0.4, 4);
    assert.deepEqual(fifo.getGhosts().map(g => g.step), [2, 3, 4], 'R44: FIFO evicted step 1');
    fifo.restoreCheckpoint(cp);
    assert.deepEqual(fifo.getGhosts().map(g => g.step), [1, 2, 3], 'R44: restoreCheckpoint recovers evicted step 1');
    fifo.restoreCheckpoint([...cp, { step: 99, t: 9.9, bodies: [], springs: [] }, { step: 100, t: 10.0, bodies: [], springs: [] }]);
    assert.equal(fifo.getSnapshotCount(), 3, 'R45: restoreCheckpoint clamps oldest snapshots to maxGhosts');
    assert.deepEqual(fifo.getGhosts().map(g => g.step), [3, 99, 100], 'R45: restoreCheckpoint keeps newest maxGhosts entries');
    fifo.truncateSnapshots(99);
    assert.equal(fifo.getSnapshotCount(), 3, 'R44: truncateSnapshots(99) upper bound no-op');
    fifo.truncateSnapshots(-1);
    assert.equal(fifo.getSnapshotCount(), 3, 'R44: truncateSnapshots(-1) no-op');
    fifo.truncateSnapshots(1.5);
    assert.equal(fifo.getSnapshotCount(), 3, 'R44: truncateSnapshots(1.5) no-op');
    fifo.truncateSnapshots(1);
    assert.equal(fifo.getSnapshotCount(), 1, 'R45: truncateSnapshots(1) shrinks to 1');
    fifo.truncateSnapshots(0);
    assert.equal(fifo.getSnapshotCount(), 0, 'R45: truncateSnapshots(0) shrinks to 0');
  }

  // --- R45/R46 #9/#11: spatial-core.js & core.js strict malformed/non-object/reserved-ID/case-dup rejection ---
  {
    const SP = require('./spatial-core.js');
    const arrBody = [0];
    arrBody.p = [0, 0, 0];
    for (const bad of [
      null, [], 'foo', 42,
      { bodies: [null] },
      { bodies: [null, 'junk', 123] },
      { bodies: [arrBody] },
      { bodies: [{}] },
      { gravity: 'abc', bodies: [{ p: [0, 0, 0] }] },
      { gravity: Infinity, bodies: [{ p: [0, 0, 0] }] },
      { bounce: 1.5, bodies: [{ p: [0, 0, 0] }] },
      { bodies: Array.from({ length: 33 }, () => ({ p: [0, 0, 0] })) },
      { bodies: [{ p: [0, 0, 0], m: -1 }] },
      { bodies: [{ p: [0, 0, 0], r: 0 }] },
      { bodies: [{ p: [0, 0, 0], v: ['x', 0, 0] }] },
      { bodies: [{ p: [0, 0, 0], color: 'red' }] },
      { bodies: [{ p: [0, 0, 0] }, { p: [1, 0, 0] }], springs: [null] },
      { bodies: [{ p: [0, 0, 0] }, { p: [1, 0, 0] }], springs: [{ a: 0, b: 0 }] },
      { bodies: [{ id: '__proto__', p: [0, 0, 0] }] },
      { bodies: [{ id: 'constructor', p: [0, 0, 0] }] },
      { bodies: [{ id: 'toString', p: [0, 0, 0] }] },
      { bodies: [{ id: 'valueOf', p: [0, 0, 0] }] },
      { bodies: [{ id: 'hasOwnProperty', p: [0, 0, 0] }] },
      { bodies: [{ id: '__defineGetter__', p: [0, 0, 0] }] }
    ]) {
      assert.throws(() => SP.migrate(bad), /Invalid/i, `R46: SpatialCore.migrate rejects ${typeof bad === 'object' && bad ? Object.keys(bad).join(',') : String(bad)}`);
    }
    for (const badId of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', '__lookupSetter__']) {
      const sc = SP.preset('oscillator');
      sc.bodies[0].id = badId;
      assert.throws(() => SP.validate(sc), /Invalid body ID/i, `R46: SpatialCore.validate rejects reserved ID ${badId}`);
    }
    {
      const caseDup = SP.preset('oscillator');
      caseDup.bodies[0].id = 'Orb';
      caseDup.bodies[1].id = 'orb';
      assert.throws(() => SP.validate(caseDup), /Invalid body ID/i, 'R46: SpatialCore.validate rejects case-insensitive duplicate IDs');
    }
    // RealityCore.validate rejects empty bodies & reserved prototype IDs
    const rcEmpty = c.preset('spring'); rcEmpty.bodies = []; rcEmpty.springs = [];
    assert.throws(() => c.validate(rcEmpty), /Invalid scene/i, 'R46: RealityCore.validate rejects empty bodies');
    for (const badId of ['__proto__', 'constructor', 'prototype', 'toString']) {
      const rcBad = c.preset('spring'); rcBad.bodies[0].id = badId;
      assert.throws(() => c.validate(rcBad), /Invalid body/i, `R46: RealityCore.validate rejects ${badId}`);
    }
    // Legacy valid schema-0 migration still works + undefined/{} fallback
    assert.equal(SP.migrate(undefined).schema, 1);
    assert.equal(SP.migrate({}).schema, 1);
    const leg = SP.migrate({ gravity: 0, bounce: 1, bodies: [{ p: [0, 0, 0] }] });
    assert.equal(leg.schema, 1);
    assert.equal(leg.bodies.length, 1);

    // R46/R47 #12/#10: Kill M14 (ghost floor), M15 (ghost ceiling), M16 (ghost pair), X-wall left/right, plus G=-5, fixed KE=0, damping rescale round-trip, case-insensitive migrate, 80-body G=10 160-spring O(N^2+S)
    for (const [label, sc] of [
      ['M14 ghost floor', { gravity: 9.8, G: 0, bounce: 1, wall: true, springs: [], bodies: [{ id: 'a', x: 6, y: 7.7, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }] }],
      ['M15 ghost ceiling', { gravity: 9.8, G: 0, bounce: 1, wall: true, springs: [], bodies: [{ id: 'a', x: 6, y: 0.3, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }] }],
      ['M16 ghost pair', { gravity: 9.8, G: 0, bounce: 1, wall: false, springs: [], bodies: [{ id: 'a', x: 6, y: 4.0, vx: 0, vy: 0, m: 1, r: 0.5, fixed: true }, { id: 'b', x: 6, y: 4.8, vx: 0, vy: 0, m: 2, r: 0.5, fixed: false }] }],
      ['ghost left X-wall G=10', { gravity: 0, G: 10, bounce: 1, wall: true, springs: [], bodies: [{ id: 'a', x: 0.25, y: 4, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'b', x: 1.5, y: 4, vx: 0, vy: 0, m: 3, r: 0.4, fixed: true }] }],
      ['ghost right X-wall G=10', { gravity: 0, G: 10, bounce: 1, wall: true, springs: [], bodies: [{ id: 'a', x: 11.75, y: 4, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'b', x: 10.5, y: 4, vx: 0, vy: 0, m: 3, r: 0.4, fixed: true }] }],
      ['ghost G=10 overlap', { gravity: 0, G: 10, bounce: 1, wall: false, springs: [], bodies: [{ id: 'a', x: 5.8, y: 4, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'b', x: 6.2, y: 4, vx: 0, vy: 0, m: 3, r: 0.4, fixed: false }] }],
      ['ghost G=-5 overlap', { gravity: 0, G: -5, bounce: 1, wall: false, springs: [], bodies: [{ id: 'a', x: 5.8, y: 4, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'b', x: 6.2, y: 4, vx: 0, vy: 0, m: 3, r: 0.4, fixed: false }] }],
      ['ghost k=100 overlap', { gravity: 0, G: 0, bounce: 1, wall: false, springs: [{ a: 'a', b: 'b', length: 2, k: 100, damping: 0 }], bodies: [{ id: 'a', x: 5.8, y: 4, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'b', x: 6.2, y: 4, vx: 0, vy: 0, m: 3, r: 0.4, fixed: false }] }]
    ]) {
      const e0 = RG.computeSceneEnergy(sc).total;
      const r = RG.stepWithWorkEnergy(JSON.parse(JSON.stringify(sc)), 1e-6);
      const res = Math.abs((RG.computeSceneEnergy(r.scene).total - r.stepDissipatedWork) - e0);
      assert.ok(res < 1e-4, `R47 SCI-R46-009: ${label} residual must be < 1e-4 J (got ${res.toExponential(3)})`);
    }
    // Fixed body KE === 0 in RealityCore.energy & SpatialCore damping/case-insensitive round-trip
    assert.equal(c.energy({ gravity: 0, G: 0, bounce: 1, wall: false, springs: [], bodies: [{ id: 'f', x: 0, y: 0, vx: 10, vy: 10, m: 5, r: 0.3, fixed: true }] }).kinetic, 0, 'R47: fixed body KE must be 0');
    assert.throws(() => c.validate({ gravity: 0, G: 0, bounce: 1, wall: false, springs: [], bodies: [{ id: 'Orb', x: 0, y: 0, vx: 0, vy: 0, m: 1, r: 0.3, fixed: false }, { id: 'orb', x: 1, y: 0, vx: 0, vy: 0, m: 1, r: 0.3, fixed: false }] }), /Invalid body/i, 'R47: RealityCore case-insensitive dup ID rejected');
    assert.throws(() => c.validate({ gravity: 0, G: 0, bounce: 1, wall: false, springs: [], bodies: [{ id: 'bad id', x: 0, y: 0, vx: 0, vy: 0, m: 1, r: 0.3, fixed: false }] }), /Invalid body/i, 'R47: RealityCore bad charset ID rejected');
    assert.throws(() => SP.migrate({ bodies: [{ p: [0, 0, 0], fixed: 'false' }] }), /fixed must be a boolean/i, 'R47: non-boolean fixed rejected');
    assert.throws(() => SP.migrate({ bodies: [{ p: [0, 0, 0], id: 123 }] }), /id must be a string/i, 'R47: non-string id rejected');
    assert.throws(() => SP.validate({ ...SP.preset('oscillator'), springs: null }), /Invalid experiment/i, 'R47: springs:null rejected');
    const ciMig = SP.migrate({ bodies: [{ id: 'Orb', p: [0, 0, 0] }, { id: 'orb', p: [1, 0, 0] }], springs: [{ a: 'ORB', b: 'orb-1', length: 1, k: 10, damping: 0 }] });
    assert.doesNotThrow(() => SP.validate(ciMig), 'R47: case-insensitive migrate round-trips through validate');
    const dampRt = SP.migrate({ bodies: [{ id: 'a', p: [0, 0, 0], m: 0.01 }, { id: 'b', p: [1, 0, 0], m: 1, fixed: true }, { id: 'c', p: [2, 0, 0], m: 1, fixed: true }, { id: 'd', p: [3, 0, 0], m: 1, fixed: true }], springs: [{ a: 0, b: 1, k: 1, damping: 10 }, { a: 0, b: 2, k: 1, damping: 10 }, { a: 0, b: 3, k: 1, damping: 10 }] });
    assert.doesNotThrow(() => SP.validate(dampRt), 'R47: damping rescale (1-1e-12) round-trips cleanly');
    const bs80 = Array.from({ length: 80 }, (_, i) => ({ id: 'b' + i, x: 5.5 + (i % 8) * 0.1, y: 3.5 + Math.floor(i / 8) * 0.1, vx: 0.1, vy: 0, m: 1, r: 0.25, fixed: false }));
    const sp160 = Array.from({ length: 160 }, (_, i) => ({ a: 'b' + (i % 80), b: 'b' + ((i + 1 + (i >= 80 ? 2 : 0)) % 80), length: 0.5, k: 20, damping: 0 }));
    const t80 = performance.now();
    RG.stepWithWorkEnergy({ gravity: 0, G: 10, bounce: 1, wall: true, bodies: bs80, springs: sp160 }, 1 / 240);
    assert.ok(performance.now() - t80 < 500, `R47: 80-body G=10 160-spring O(N^2+S) took ${performance.now() - t80}ms`);

    // R48 #1/#7/#8: RealityCore exact-case spring lookup, SpatialCore fixed KE=0 / non-plain / array spring / non-array bodies, and M14/M16/M23 mutant killers
    const colSc = c.preset('collision');
    colSc.springs = [{ a: 'A', b: 'B', length: 1, k: 50, damping: 0 }];
    assert.doesNotThrow(() => c.validate(colSc), 'R48 #1: collision uppercase spring {a:A,b:B} validates');
    assert.ok(c.energy(colSc).potential > 0, 'R48 #1: spring potential preserved');
    colSc.springs = [{ a: 'a', b: 'b', length: 1, k: 50, damping: 0 }];
    assert.throws(() => c.validate(colSc), /Invalid spring/i, 'R48 #1: lowercase mismatch throws Invalid spring');
    colSc.springs = [{ a: 'A', b: 'a', length: 1, k: 50, damping: 0 }];
    assert.throws(() => c.validate(colSc), /Invalid spring/i, 'R48 #1: case-insensitive self-loop rejected');
    assert.throws(() => c.validate({ gravity: 0, G: 0, bounce: 1, wall: false, springs: [], bodies: [{ id: 'orb', x: 0, y: 0, vx: 0, vy: 0, m: 1, r: 0.3, fixed: false }, { id: 'Orb', x: 1, y: 0, vx: 0, vy: 0, m: 1, r: 0.3, fixed: false }] }), /Invalid body/i, 'R48 M16: [orb, Orb] duplicate rejected');
    assert.equal(SP.energy({ gravity: 0, bounce: 1, springs: [], bodies: [{ id: 'f', p: [0, 0, 0], v: [5, 5, 5], m: 3, r: 0.3, fixed: true, color: '#ffffff' }] }).kinetic, 0, 'R48 #7: SpatialCore fixed body KE === 0');
    class CustomBody {}
    const cb = Object.assign(new CustomBody(), SP.preset('oscillator').bodies[0]);
    const nonPlainSc = SP.preset('oscillator'); nonPlainSc.bodies[0] = cb;
    assert.throws(() => SP.validate(nonPlainSc), /Invalid body/i, 'R48 M23: class instance body rejected');
    const arrSpSc = SP.preset('oscillator'); arrSpSc.springs = [Object.assign([], { a: 0, b: 1, length: 1, k: 10, damping: 0 })];
    assert.throws(() => SP.validate(arrSpSc), /Invalid spring/i, 'R48 #7: Array spring entry rejected');
    assert.throws(() => SP.migrate({ bodies: 'not-an-array' }), /bodies must be an array/i, 'R48 #7: distinct non-array bodies message');
    assert.throws(() => RG.stepWithWorkEnergy({ gravity: 9.8, G: 0, bounce: 1, wall: false, bodies: [{ id: 'a', x: 5.8, y: 4, vx: 0, vy: 0, m: 1, r: 0.4, fixed: false }, { id: 'b', x: 6.2, y: 4, vx: 0, vy: 0, m: 1, r: 0.4, fixed: false }], springs: [{ a: 'a', b: 'b', length: 1, k: NaN, damping: 0 }] }, 1e-4), /Non-finite spring/i, 'R48 M14: ghost non-finite k throws');

    // R49 #9: SpatialCore fixed-anchor zero velocity, 64-spring Courant stability & extreme stiffness throw, RealityCore/SpatialCore non-plain/Array
    const fxSc = { schema: 1, gravity: 9.8, bounce: 1, springs: [], bodies: [{ id: 'f', p: [0, 2, 0], v: [5, -3, 2], m: 1, r: 0.3, fixed: true, color: '#fff' }] };
    SP.step(fxSc, 1 / 60);
    assert.deepEqual(fxSc.bodies[0].v, [0, 0, 0], 'R49 #9: SpatialCore.step zeroes fixed body velocity before substepping');
    const stBodies = Array.from({ length: 16 }, (_, i) => ({ id: 'b' + i, p: [(i % 4 - 1.5) * 0.8, (Math.floor(i / 4) - 1.5) * 0.6, 0], v: [0, 0, 0], m: 0.01, r: 0.1, fixed: i === 0, color: '#fff' }));
    const stSprings = Array.from({ length: 64 }, (_, i) => {
      const a = i % 16, b = (i + 1 + Math.floor(i / 16)) % 16;
      const len = Math.max(0.05, Math.min(20, Math.hypot(stBodies[b].p[0] - stBodies[a].p[0], stBodies[b].p[1] - stBodies[a].p[1], stBodies[b].p[2] - stBodies[a].p[2])));
      return { a, b, length: len, k: 500, damping: 0 };
    });
    const stiffSc = { schema: 1, gravity: 0, bounce: 1, bodies: stBodies, springs: stSprings };
    stiffSc.bodies[1].p[0] += 0.05;
    const dampedSc = { schema: 1, gravity: 0, bounce: 1, bodies: [{ id: 'a', p: [0, 2, 0], v: [0, 0, 0], m: 0.01, r: 0.2, fixed: false, color: '#fff' }, { id: 'b', p: [1, 2, 0], v: [0, 0, 0], m: 1, r: 0.2, fixed: true, color: '#fff' }], springs: [{ a: 0, b: 1, length: 1, k: 500, damping: 50 }, { a: 0, b: 1, length: 1, k: 500, damping: 50 }] };
    assert.throws(() => SP.step(dampedSc, 0.1), /unstable|Courant/i, 'R49 #9: extreme Courant rate > maxSubsteps throws honestly');
    const modSc = JSON.parse(JSON.stringify(stiffSc));
    const eM0 = SP.energy(modSc).total;
    SP.step(modSc, 0.1);
    assert.ok(Math.abs(SP.energy(modSc).total / eM0 - 1) < 0.05, 'R49 #9: Courant-substepped 64-spring (k=500, m=0.01, dt=0.1) energy drift < 5%');
    const npB = SP.preset('oscillator'); npB.bodies[0] = Object.assign(new CustomBody(), npB.bodies[0]);
    assert.throws(() => SP.migrate(npB), /plain object/i, 'R49 #9: SpatialCore.migrate rejects non-plain body before safeClone');
    const npS = SP.preset('oscillator'); npS.springs[0] = Object.assign(new CustomBody(), npS.springs[0]);
    assert.throws(() => SP.migrate(npS), /plain object/i, 'R49 #9: SpatialCore.migrate rejects non-plain spring before safeClone');
    assert.throws(() => c.validate(Object.assign(new CustomBody(), c.preset('spring'))), /Invalid scene/i, 'R49 #9: RealityCore.validate rejects non-plain scene');
    const rcNpB = c.preset('spring'); rcNpB.bodies[0] = Object.assign(new CustomBody(), rcNpB.bodies[0]);
    assert.throws(() => c.validate(rcNpB), /Invalid body/i, 'R49 #9: RealityCore.validate rejects non-plain body');
    const rcNpS = c.preset('spring'); rcNpS.springs[0] = Object.assign([], { a: rcNpS.springs[0].a, b: rcNpS.springs[0].b, length: 1, k: 10, damping: 0 });
    assert.throws(() => c.validate(rcNpS), /Invalid spring/i, 'R49 #9: RealityCore.validate rejects Array spring');

    // R50 #4: tightened isPlain (reject Object.prototype, null-proto subclass, double-wrapped null-proto; accept {}, Object.create(null), vm JSON.parse) + SpatialCore.step guards/damping
    const vmMod = require('node:vm');
    class BareNull extends null { constructor() { return Object.create(new.target.prototype); } }
    const doubleNull = Object.create(Object.create(null));
    const bareInst = new BareNull();
    const vmProto = vmMod.runInNewContext('Object.prototype');
    const vmPlain = vmMod.runInNewContext('JSON.parse("{}")');
    for (const bad of [Object.prototype, vmProto, bareInst, doubleNull]) {
      assert.throws(() => c.validate(bad), /Invalid scene/i, 'R50 #4: RealityCore rejects non-plain scene');
      const rcBad = c.preset('spring');
      const pBad = (bad === Object.prototype || bad === vmProto) ? bad : Object.assign(Object.create(Object.getPrototypeOf(bad)), rcBad.bodies[0]);
      assert.throws(() => c.validate(Object.assign({}, rcBad, { bodies: [pBad] })), /Invalid body/i, 'R50 #4: RealityCore rejects non-plain body');
      assert.throws(() => SP.validate(pBad), /Invalid experiment/i, 'R50 #4: SpatialCore.validate rejects non-plain root');
      assert.throws(() => SP.migrate(pBad), /plain object/i, 'R50 #4: SpatialCore.migrate rejects non-plain root');
    }
    const rcFromNull = Object.assign(Object.create(null), c.preset('spring'));
    assert.ok(c.validate(rcFromNull), 'R50 #4: RealityCore accepts Object.create(null)');
    const rcFromVm = Object.assign(vmPlain, c.preset('spring'));
    assert.ok(c.validate(rcFromVm), 'R50 #4: RealityCore accepts cross-realm vm JSON.parse("{}")');
    const spFromVm = Object.assign(vmMod.runInNewContext('JSON.parse("{}")'), SP.preset('oscillator'));
    assert.ok(SP.validate(spFromVm), 'R50 #4: SpatialCore accepts cross-realm vm JSON.parse("{}")');
    const spFromNull = Object.assign(Object.create(null), SP.preset('oscillator'));
    assert.ok(SP.validate(spFromNull), 'R50 #4: SpatialCore accepts Object.create(null)');

    const spBase = () => ({ schema: 1, gravity: 0, bounce: 1, bodies: [{ id: 'a', p: [0, 2, 0], v: [0, 0, 0], m: 0.01, r: 0.2, fixed: false, color: '#fff' }, { id: 'b', p: [1, 2, 0], v: [0, 0, 0], m: 1, r: 0.2, fixed: true, color: '#fff' }], springs: [{ a: 0, b: 1, length: 1, k: 250, damping: 20 }] });
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0, b: 1, length: 1, k: NaN, damping: 0 }] }, 0.01), /Non-finite spring parameter/i, 'R50 #4: non-finite j.k throws');
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0, b: 1, length: 1, k: 10, damping: Infinity }] }, 0.01), /Non-finite spring parameter/i, 'R50 #4: non-finite j.damping throws');
    const nanM = spBase(); nanM.bodies[0].m = NaN;
    assert.throws(() => SP.step(nanM, 0.01), /Non-finite body mass/i, 'R50 #4: non-finite b.m throws');
    assert.throws(() => SP.step({ ...spBase(), springs: Array.from({ length: 65 }, () => ({ a: 0, b: 1, length: 1, k: 1, damping: 0 })) }, 0.01), /Too many springs/i, 'R50 #4: >64 springs throws');
    const modDamped = spBase(); modDamped.bodies[0].p[0] = -0.2;
    SP.step(modDamped, 0.1);
    assert.ok(modDamped.bodies[0].p.every(Number.isFinite) && modDamped.bodies[0].v.every(Number.isFinite), 'R50 #4: m=0.01, k=250, damping=20, dt=0.1 steps cleanly');

    // R51 ARB-R50-003, UX-R50-04/05, ARB-R50-004: Symbol.toStringTag throwing getter, FakeObj bypass, explicit step() errors & endpoint guards
    function FakeObj() {} Object.defineProperty(FakeObj, 'name', { value: 'Object' });
    const fakePr = Object.create(null); Object.defineProperty(fakePr, 'constructor', { value: FakeObj, enumerable: false });
    const fakeInst = Object.create(fakePr);
    const boomTagProto = Object.create(null);
    Object.defineProperty(boomTagProto, 'constructor', { value: vmMod.runInNewContext('Object'), enumerable: false });
    Object.defineProperty(boomTagProto, Symbol.toStringTag, { get() { throw Error('boom'); } });
    const boomOnPr = Object.create(boomTagProto);
    const boomOnObj = vmMod.runInNewContext('JSON.parse("{}")');
    Object.defineProperty(boomOnObj, Symbol.toStringTag, { get() { throw Error('boom'); } });
    for (const bad of [fakeInst, boomOnPr, boomOnObj]) {
      assert.throws(() => c.validate(bad), /Invalid scene/i, 'R51 ARB-R50-003: RealityCore rejects without throwing boom');
      assert.throws(() => SP.validate(bad), /Invalid experiment/i, 'R51 ARB-R50-003: SpatialCore.validate rejects without throwing boom');
      assert.throws(() => SP.migrate(bad), /plain object/i, 'R51 ARB-R50-003: SpatialCore.migrate rejects without throwing boom');
    }
    assert.throws(() => SP.step({ ...spBase(), springs: Array.from({ length: 65 }, () => ({ a: 0, b: 1, length: 1, k: 1, damping: 0 })) }, 0.01), /Too many springs \(max 64\)\./, 'R51 UX-R50-04: max 64 message');
    assert.throws(() => SP.step({ ...spBase(), bodies: [] }, 0.01), /bodies array must not be empty/i, 'R51 ARB-R50-004: empty bodies rejected cleanly');
    const nullM = spBase(); nullM.bodies[0].m = null;
    assert.throws(() => SP.step(nullM, 0.01), /non-numeric mass/i, 'R51 UX-R50-05: null mass distinguished from non-finite');
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0, b: 1, length: 1, k: null, damping: 0 }] }, 0.01), /k must be a number/i, 'R51 UX-R50-05: null k distinguished from non-finite');
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0, b: 1, length: 1, k: -1, damping: 0 }] }, 0.01), /k must be non-negative/i, 'R51 UX-R50-04: negative k named');
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0, b: 1, length: 1, k: 1, damping: -1 }] }, 0.01), /damping must be non-negative/i, 'R51 UX-R50-04: negative damping named');
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0, b: 1, length: -1, k: 1, damping: 0 }] }, 0.01), /length must be non-negative/i, 'R51 ARB-R50-004: negative length rejected and named');
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0, b: 9, length: 1, k: 1, damping: 0 }] }, 0.01), /in-range integers/i, 'R51 ARB-R50-004: out-of-range spring endpoint rejected cleanly');
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0.5, b: 1, length: 1, k: 1, damping: 0 }] }, 0.01), /in-range integers/i, 'R51 ARB-R50-004: non-integer spring endpoint rejected cleanly');

    // R52 SEC-R51-001/SCI-R51-002/ARB-R51-003: forged native-name Object, vm class Object, same-realm/null-proto throwing getters
    const fakeObj2 = Object.defineProperty(function Object() { /* [native code] */ }, 'name', { value: 'Object' });
    const fakePr2 = Object.create(null);
    Object.defineProperty(fakePr2, 'constructor', { value: fakeObj2, enumerable: false });
    const fakeInst2 = Object.create(fakePr2);
    const vmClassInst = vmMod.runInNewContext('class Object {} new Object()');
    const sameTagBoom = {};
    Object.defineProperty(sameTagBoom, Symbol.toStringTag, { get() { throw Error('boom'); } });
    const sameCtorBoom = {};
    Object.defineProperty(sameCtorBoom, 'constructor', { get() { throw Error('boom'); } });
    const nullTagBoom = Object.create(null);
    Object.defineProperty(nullTagBoom, Symbol.toStringTag, { get() { throw Error('boom'); } });
    const nullCtorBoom = Object.create(null);
    Object.defineProperty(nullCtorBoom, 'constructor', { get() { throw Error('boom'); } });
    for (const bad of [fakeInst2, vmClassInst, sameTagBoom, sameCtorBoom, nullTagBoom, nullCtorBoom]) {
      assert.throws(() => c.validate(bad), /Invalid scene/i, 'R52: RealityCore rejects forged/throwing object without throwing boom');
      assert.throws(() => SP.validate(bad), /Invalid experiment/i, 'R52: SpatialCore.validate rejects forged/throwing object without throwing boom');
      assert.throws(() => SP.migrate(bad), /plain object/i, 'R52: SpatialCore.migrate rejects forged/throwing object without throwing boom');
    }

    // R52 SEC-R51-002/UX-R51-03/SCI-R51-003/SCI-R51-004: SpatialCore.step fixed boolean, max 80 bodies, vector msg, self-spring, overflow msg, atomic rollback
    const badFixed = spBase(); badFixed.bodies[0].fixed = 'yes';
    assert.throws(() => SP.step(badFixed, 0.01), /fixed flag|boolean/i, 'R52: rejects non-boolean fixed');
    const tooMany81 = { schema: 1, gravity: 0, bounce: 1, bodies: Array.from({ length: 81 }, (_, i) => ({ id: 'b' + i, p: [0, 0, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: true, color: '#fff' })), springs: [] };
    assert.throws(() => SP.step(tooMany81, 0.01), /Too many bodies \(max 80\)\./, 'R52: rejects >80 bodies');
    const badVec = spBase(); badVec.bodies[0].p = [0, 0];
    assert.throws(() => SP.step(badVec, 0.01), /Invalid body position\/velocity vector\./, 'R52: wrong-length vector gets distinct message');
    const strVec = spBase(); strVec.bodies[0].v = ['x', 0, 0];
    assert.throws(() => SP.step(strVec, 0.01), /Invalid body position\/velocity vector\./, 'R52: non-numeric vector gets distinct message');
    assert.throws(() => SP.step({ ...spBase(), springs: [{ a: 0, b: 0, length: 1, k: 10, damping: 0 }] }, 0.01), /Invalid spring: self-spring not allowed\./, 'R52: rejects self-spring before stepping');
    const tinyM = spBase(); tinyM.bodies[0].m = 1e-320;
    assert.throws(() => SP.step(tinyM, 0.01), /Body mass\/spring ratio overflowed\./, 'R52: tiny mass overflow reports distinct message');
    const atomicSc = { schema: 1, gravity: 0, bounce: 1, bodies: [{ id: 'a', p: [0, 0, 0], v: [1e308, 0, 0], m: 1, r: 0.2, fixed: false, color: '#fff' }, { id: 'b', p: [0.1, 0, 0], v: [-1e308, 0, 0], m: 1, r: 0.2, fixed: false, color: '#fff' }], springs: [{ a: 0, b: 1, length: 1, k: 100, damping: 10 }] };
    assert.throws(() => SP.step(atomicSc, 0.01), /Numerical instability/i, 'R52: failing substep throws');
    assert.deepEqual(atomicSc.bodies[0].p, [0, 0, 0], 'R52: atomic rollback preserves caller p');
    assert.deepEqual(atomicSc.bodies[0].v, [1e308, 0, 0], 'R52: atomic rollback preserves caller v');
  }

  // --- reality/app.js ---
  {
    const src = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
    const setStatusSrc = extractFn(src, 'function setStatus(');
    const capTxSrc = extractFn(src, 'function captureUiTransaction(');
    const resTxSrc = extractFn(src, 'function restoreUiTransaction(');
    const resetSceneSrc = extractFn(src, 'function resetScene(');
    const applyHistSrc = extractFn(src, 'function applyHistorySnapshot(');
    const undoSrc = extractFn(src, 'function undo()');
    const redoSrc = extractFn(src, 'function redo()');
    const advanceSrc = extractFn(src, 'function advance()');
    const drawSrc = extractFn(src, 'function draw()');
    const loopSrc = extractFn(src, 'function loop(now)');
    const stepIntSrc = extractFn(src, 'function stepWithSelectedIntegrator(');
    const pauseSrc = extractBlockAfter(src, 'playBtn.onclick = () =>');
    const rmSrc = extractBlockAfter(src, "rmMq.addEventListener('change', e =>");
    const loadSrc = extractBlockAfter(src, 'loadInput.onchange = async e =>');
    let stepsDone = 0, stepMode = 'ok', recordThrows = false, clearThrows = false, applyThrows = false;
    let resetThrows = false, trackerResetThrows = false, saveDraftThrows = false, snapshotThrows = false;
    let syncHistCalls = 0, lastUndoLenSeen = -1, lastRedoLenSeen = -1, saveDraftCalls = 0, syncIntCalls = 0;
    let energyObj = { kinetic: 1, potential: 2, total: 3 }, energyThrows = false;
    let auditObj = { totalWorkDissipated: 0, balance: 0, relativeDrift: 0 }, auditThrows = false;
    let statusMsg = '', statusErr = false;
    const clsSet = new Set();
    const realGhost = RG.createGhostTrail({ interval: 1, maxGhosts: 3 });
    const realTracker = RG.createWorkEnergyTracker(c.preset('spring'));
    const els = {
      status: {
        textContent: '',
        classList: { toggle: (k, on) => { if (on) clsSet.add(k); else clsSet.delete(k); } }
      },
      'status-polite': { textContent: '' },
      'status-alert': { textContent: '' },
      ke: { textContent: '1.00 J' }, pe: { textContent: '2.00 J' }, te: { textContent: '3.00 J' }, clock: { textContent: '' },
      'we-diss': { textContent: '1.00 J' }, 'we-bal': { textContent: '0.00 J' }, 'we-drift': { textContent: '0.00%' }
    };
    const playEl = { textContent: 'Pause' };
    const presetSelectEl = { value: 'pendulum' };
    const validSceneJson = JSON.stringify(c.preset('spring'));
    const histSnap = JSON.stringify({ scene: c.preset('orbit'), preset: 'orbit', integrator: 'verlet' });
    const ctx = vm.createContext({
      rafId: null, last: null, running: true, acc: 0, dt: 1 / 240, t: 0, stepCount: 0, accumulatedStepWork: 0,
      pendingParamSnapshot: null, undoStack: ['u0'], redoStack: ['r0'], MAX_HISTORY: 20,
      currentPreset: 'pendulum', integratorMethod: 'semi-implicit',
      VALID_PRESETS: new Set(['pendulum', 'orbit', 'spring', 'collision']),
      INTEGRATOR_LABELS: { 'semi-implicit': 'Euler', verlet: 'Verlet', yoshida4: 'Y4', rk4: 'RK4' },
      presetSelect: presetSelectEl,
      syncControls: () => {},
      syncIntegratorUI: () => { syncIntCalls++; },
      saveDraft: () => { if (saveDraftThrows) throw new Error('draft-fault'); saveDraftCalls++; },
      syncHistoryButtons: () => { syncHistCalls++; lastUndoLenSeen = ctx.undoStack.length; lastRedoLenSeen = ctx.redoStack.length; },
      snapshotState: () => { if (snapshotThrows) throw new Error('corrupt-live'); return 'cur'; },
      scene: c.preset('spring'),
      initial: c.preset('spring'),
      viewCanvas: { width: 600, height: 400 },
      gc: null, graphCanvas: null, graphMode: 'we',
      ctx: {
        clearRect: () => { if (clearThrows) throw new Error('clear-fault'); },
        beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {}, fillRect: () => {}, arc: () => {}, fill: () => {}, fillText: () => {}, rect: () => {},
        save: () => {}, restore: () => {}, setLineDash: () => {}
      },
      C: { validate: (x) => c.validate(x), energy: () => { if (energyThrows) throw new Error('energy-fault'); return energyObj; } },
      INT: require('./integrators.js'),
      G: RG,
      ghostTrail: realGhost,
      workEnergyTracker: {
        reset: (s) => { if (trackerResetThrows) throw new Error('tracker-reset-fault'); realTracker.reset(s); },
        record: (s, tt, w) => { if (recordThrows) throw new Error('record-fault'); return realTracker.record(s, tt, w); },
        audit: () => { if (auditThrows) throw new Error('audit-fault'); return auditObj; },
        captureCheckpoint: () => realTracker.captureCheckpoint(),
        restoreCheckpoint: (cp) => realTracker.restoreCheckpoint(cp),
        getHistory: () => realTracker.getHistory(),
        renderPlot: () => {}
      },
      playBtn: playEl,
      stepWithSelectedIntegrator: () => {
        if (stepMode === 'throw') throw new Error('step-fault');
        if (stepMode === 'nan') return NaN;
        if (stepMode === 'huge') return 1e308;
        ctx.scene.bodies[0].x = 99;
        stepsDone++;
        return stepMode === 'nonzero' ? 2.5 : 0;
      },
      scheduleFrame: () => {}, $: (id) => els[id] || null
    });
    vm.runInContext(`${setStatusSrc}; const __origSetStatus = setStatus; setStatus = (m, e) => { __setStatusHook(m, e); return __origSetStatus(m, e); }; ${capTxSrc}; ${resTxSrc}; ${resetSceneSrc}; const __origResetScene = resetScene; resetScene = (s) => { if (__shouldResetThrow()) throw new Error('reset-fault'); return __origResetScene(s); }; ${applyHistSrc}; const __origApplyHist = applyHistorySnapshot; applyHistorySnapshot = (r) => { if (__shouldApplyThrow()) throw new Error('hist-fault'); return __origApplyHist(r); }; ${undoSrc}; ${redoSrc}; ${advanceSrc}; ${drawSrc}; ${loopSrc}; ${stepIntSrc.replace('function stepWithSelectedIntegrator(', 'function realStepInt(')}; this.setStatus = setStatus; this.resetScene = resetScene; this.realResetScene = __origResetScene; this.applyHistorySnapshot = applyHistorySnapshot; this.undo = undo; this.redo = redo; this.advance = advance; this.draw = draw; this.loop = loop; this.realStepInt = realStepInt; this.pauseClick = () => ${pauseSrc}; this.rmChange = (e) => ${rmSrc}; this.loadChange = async (e) => ${loadSrc};`, Object.assign(ctx, { __setStatusHook: (m, e) => { statusMsg = m; statusErr = Boolean(e); }, __shouldApplyThrow: () => applyThrows, __shouldResetThrow: () => resetThrows }));

    // R46 #12: duplicate-free live regions + forced re-announcement on consecutive identical errors
    ctx.setStatus('Info', false);
    assert.equal(els['status-polite'].textContent, 'Info');
    assert.equal(els['status-alert'].textContent, '');
    ctx.setStatus('Boom', true);
    assert.equal(els['status-polite'].textContent, '');
    assert.equal(els['status-alert'].textContent, 'Boom');
    ctx.setStatus('Boom', true);
    assert.equal(els['status-alert'].textContent, 'Boom\u00a0', 'R46: consecutive identical error forces re-announcement');

    // R49 #9 SCI-R48-009: direct app.js stepWithSelectedIntegrator non-finite spring k/length & non-finite stepDampingWork guards
    {
      const savedIntStep = ctx.INT.step;
      ctx.integratorMethod = 'rk4';
      ctx.INT.step = (st, _h, opts) => { if (opts && opts.outMetrics) opts.outMetrics.stepDampingWork = 0; return { bodies: st.bodies }; };
      for (const badSp of [{ a: 'a', b: 'b', length: 1, k: NaN, damping: 0 }, { a: 'a', b: 'b', length: Infinity, k: 10, damping: 0 }]) {
        assert.throws(() => ctx.realStepInt({ schema: 1, gravity: 0, G: 0, bounce: 1, wall: false, bodies: [{ id: 'a', x: 5.8, y: 4, vx: 0, vy: 0, m: 1, r: 0.4, fixed: false }, { id: 'b', x: 6.2, y: 4, vx: 0, vy: 0, m: 1, r: 0.4, fixed: false }], springs: [badSp] }, 1 / 240), /Non-finite spring parameter/i, 'R49 SCI-R48-009: app.js non-finite spring throws');
      }
      ctx.INT.step = (st, _h, opts) => { if (opts && opts.outMetrics) opts.outMetrics.stepDampingWork = NaN; return { bodies: st.bodies }; };
      assert.throws(() => ctx.realStepInt({ schema: 1, gravity: 0, G: 0, bounce: 1, wall: false, bodies: [{ id: 'a', x: 5, y: 4, vx: 0, vy: 0, m: 1, r: 0.4, fixed: false }], springs: [] }, 1 / 240), /Simulation became unstable/i, 'R49 SCI-R48-009: app.js non-finite dissWork throws');
      ctx.INT.step = savedIntStep;
    }

    // R45/R46 #10/#12: floor + ceiling (M13!) + 2-body fixed-obstacle + N-body G=10 + spring k=100 overlap delta-U
    for (const method of ['semi-implicit', 'verlet', 'yoshida4', 'rk4']) {
      ctx.integratorMethod = method;
      const sc = { schema: 1, gravity: 9.8, G: 0, bounce: 0.7, wall: true, bodies: [{ id: 'ball', x: 6, y: 7.5, vx: 0, vy: 2.0, m: 1.5, r: 0.4, fixed: false, color: '#fff' }], springs: [] };
      const e0 = c.energy(sc).total;
      let totalDiss = 0;
      for (let step = 0; step < 240; step++) totalDiss += ctx.realStepInt(sc, 1 / 240);
      const residual = Math.abs((c.energy(sc).total - totalDiss) - e0);
      const limit = method === 'semi-implicit' ? 0.35 : 1e-11;
      assert.ok(residual < limit, `R46: ${method} floor bounce residual < ${limit} J (got ${residual.toExponential(3)})`);
      if (method !== 'semi-implicit') {
        const ceilSc = { schema: 1, gravity: 9.8, G: 0, bounce: 0.8, wall: true, springs: [], bodies: [{ id: 'c', x: 6, y: 0.3, vx: 0, vy: -1.0, m: 2.0, r: 0.4, fixed: false, color: '#fff' }] };
        const ce0 = c.energy(ceilSc).total;
        const cDiss = ctx.realStepInt(ceilSc, 1 / 240);
        const cRes = Math.abs((c.energy(ceilSc).total - cDiss) - ce0);
        assert.ok(cRes < 1e-11, `R46 M13: ${method} ceiling bounce residual < 1e-11 J (got ${cRes.toExponential(3)})`);
        const leftSc = { schema: 1, gravity: 0, G: 10, bounce: 1, wall: true, springs: [], bodies: [{ id: 'l', x: 0.25, y: 4, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'o', x: 1.5, y: 4, vx: 0, vy: 0, m: 3, r: 0.4, fixed: true }] };
        const le0 = c.energy(leftSc).total;
        const lDiss = ctx.realStepInt(leftSc, 1e-5);
        assert.ok(Math.abs((c.energy(leftSc).total - lDiss) - le0) < 1e-4, `R47 SCI-R46-009: ${method} left X-wall G=10 residual < 1e-4 J`);
        const rightSc = { schema: 1, gravity: 0, G: 10, bounce: 1, wall: true, springs: [], bodies: [{ id: 'r', x: 11.75, y: 4, vx: 0, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'o', x: 10.5, y: 4, vx: 0, vy: 0, m: 3, r: 0.4, fixed: true }] };
        const re0 = c.energy(rightSc).total;
        const rDiss = ctx.realStepInt(rightSc, 1e-5);
        assert.ok(Math.abs((c.energy(rightSc).total - rDiss) - re0) < 1e-4, `R47 SCI-R46-009: ${method} right X-wall G=10 residual < 1e-4 J`);
        const pairSc = { schema: 1, gravity: 9.8, G: 0, bounce: 0.8, wall: false, springs: [], bodies: [{ id: 'a', x: 6, y: 4.0, vx: 0, vy: 0.0, m: 1.0, r: 0.5, fixed: true, color: '#fff' }, { id: 'b', x: 6, y: 4.8, vx: 0, vy: -0.5, m: 2.0, r: 0.5, fixed: false, color: '#fff' }] };
        const pe0 = c.energy(pairSc).total;
        const pDiss = ctx.realStepInt(pairSc, 1 / 240);
        assert.ok(Math.abs((c.energy(pairSc).total - pDiss) - pe0) < 1e-11, `R46: ${method} 2-body vertical overlap residual < 1e-11 J`);
        if (method === 'rk4' || method === 'yoshida4') {
          const nbSc = { gravity: 0, G: 10, bounce: 1, wall: false, springs: [], bodies: [{ id: 'a', x: 5.8, y: 4, vx: 0.5, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'b', x: 6.2, y: 4, vx: -0.5, vy: 0, m: 3, r: 0.4, fixed: false }] };
          const ne0 = c.energy(nbSc).total;
          const nDiss = ctx.realStepInt(nbSc, 1 / 240);
          assert.ok(Math.abs((c.energy(nbSc).total - nDiss) - ne0) < 1e-4, `R46 SCI-R45-008: ${method} G=10 residual < 1e-4 J`);
          const spSc = { gravity: 0, G: 0, bounce: 1, wall: false, springs: [{ a: 'a', b: 'b', length: 2, k: 100, damping: 0 }], bodies: [{ id: 'a', x: 5.8, y: 4, vx: 0.5, vy: 0, m: 2, r: 0.4, fixed: false }, { id: 'b', x: 6.2, y: 4, vx: -0.5, vy: 0, m: 3, r: 0.4, fixed: false }] };
          const se0 = c.energy(spSc).total;
          const sDiss = ctx.realStepInt(spSc, 1 / 240);
          assert.ok(Math.abs((c.energy(spSc).total - sDiss) - se0) < 1e-6, `R46 SCI-R45-008: ${method} k=100 residual < 1e-6 J`);
        }
      }
    }

    // Minimal setStatus mock without classList + stable live-region check (#status-alert)
    const origStatus = els.status;
    els.status = { textContent: '' };
    assert.doesNotThrow(() => ctx.setStatus('ok', true), 'R42 #1: minimal setStatus mock must not throw');
    ctx.loop(0); assert.equal(ctx.last, 0);
    ctx.loop(16); assert.ok(stepsDone >= 3);
    els.status = origStatus;
    const prevSteps = stepsDone;
    ctx.loop(NaN); assert.equal(ctx.last, 16);
    ctx.loop(Infinity); assert.equal(ctx.last, 16);
    ctx.loop(10); assert.equal(ctx.last, 16); assert.equal(stepsDone, prevSteps);
    ctx.loop(50000); assert.equal(ctx.last, 50000);
    const postSpike = stepsDone;
    ctx.loop(50); assert.equal(ctx.last, 50); assert.equal(stepsDone, postSpike);
    ctx.loop(66); assert.ok(stepsDone > postSpike);

    ctx.acc = 0.004; ctx.pauseClick(); assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    ctx.pauseClick(); const beforeResume = stepsDone; ctx.loop(100); ctx.loop(101); assert.equal(stepsDone, beforeResume);
    ctx.acc = 0.004; ctx.rmChange({ matches: true }); assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);

    // R45 #10: resetScene(invalid) preserves pendingParamSnapshot; tracker.reset throwing rolls back ghost/scene/t
    ctx.pendingParamSnapshot = 'keep-invalid';
    assert.throws(() => ctx.realResetScene({ gravity: Infinity }));
    assert.equal(ctx.pendingParamSnapshot, 'keep-invalid', 'R45: resetScene(invalid) preserves pendingParamSnapshot');
    realGhost.clear(); realGhost.capture(ctx.scene, 0.1, 1);
    const beforeT = 4.2; ctx.t = beforeT; ctx.stepCount = 9; ctx.accumulatedStepWork = 2.0;
    trackerResetThrows = true;
    assert.throws(() => ctx.realResetScene(c.preset('orbit')), /tracker-reset-fault/);
    assert.equal(ctx.t, beforeT, 'R45: tracker.reset throw rolls back t');
    assert.equal(ctx.stepCount, 9, 'R45: tracker.reset throw rolls back stepCount');
    assert.equal(ctx.accumulatedStepWork, 2.0, 'R45: tracker.reset throw rolls back work');
    assert.equal(realGhost.getSnapshotCount(), 1, 'R45: tracker.reset throw restores ghost checkpoint');
    assert.equal(ctx.pendingParamSnapshot, 'keep-invalid', 'R45: tracker.reset throw preserves pendingParamSnapshot');
    trackerResetThrows = false;

    // Atomic undo() & redo() preserve stacks, pendingParamSnapshot, and mirror errors to #status-alert
    applyThrows = true; ctx.pendingParamSnapshot = 'keep-me'; els['status-alert'].textContent = '';
    ctx.undo();
    assert.deepEqual(Array.from(ctx.undoStack), ['u0']); assert.deepEqual(Array.from(ctx.redoStack), ['r0']);
    assert.equal(ctx.pendingParamSnapshot, 'keep-me', 'R44: failed undo preserves pendingParamSnapshot');
    assert.equal(statusErr, true); assert.equal(els['status-alert'].textContent, 'hist-fault'); assert.equal(clsSet.has('is-error'), true);
    statusErr = false; els['status-alert'].textContent = '';
    ctx.redo();
    assert.deepEqual(Array.from(ctx.undoStack), ['u0']); assert.deepEqual(Array.from(ctx.redoStack), ['r0']);
    assert.equal(ctx.pendingParamSnapshot, 'keep-me', 'R44: failed redo preserves pendingParamSnapshot');
    assert.equal(statusErr, true); assert.equal(els['status-alert'].textContent, 'hist-fault');
    applyThrows = false;

    // R45 #10: applyHistorySnapshot atomicity when resetScene OR saveDraft throws
    resetThrows = true; syncIntCalls = 0; saveDraftCalls = 0;
    ctx.currentPreset = 'pendulum'; ctx.integratorMethod = 'semi-implicit'; presetSelectEl.value = 'pendulum';
    assert.throws(() => ctx.applyHistorySnapshot(histSnap), /reset-fault/);
    assert.equal(ctx.currentPreset, 'pendulum'); assert.equal(ctx.integratorMethod, 'semi-implicit');
    assert.equal(presetSelectEl.value, 'pendulum'); assert.equal(syncIntCalls, 1); assert.equal(saveDraftCalls, 0);
    resetThrows = false;
    saveDraftThrows = true; ctx.t = 7.0;
    assert.throws(() => ctx.applyHistorySnapshot(histSnap), /draft-fault/);
    assert.equal(ctx.currentPreset, 'pendulum', 'R45: saveDraft throw rolls back currentPreset');
    assert.equal(ctx.integratorMethod, 'semi-implicit', 'R45: saveDraft throw rolls back integratorMethod');
    assert.equal(ctx.t, 7.0, 'R45: saveDraft throw rolls back t');
    saveDraftThrows = false;

    // R45 #10: symmetric undo/redo snapshotState() faults report honest warning instead of silent drop or uncaught crash
    ctx.undoStack = [histSnap]; ctx.redoStack = []; syncHistCalls = 0; lastUndoLenSeen = -1; ctx.pendingParamSnapshot = 'clear-me';
    snapshotThrows = true;
    ctx.undo();
    assert.equal(ctx.undoStack.length, 0);
    assert.equal(ctx.redoStack.length, 0);
    assert.equal(ctx.pendingParamSnapshot, null);
    assert.ok(syncHistCalls >= 1 && lastUndoLenSeen === 0);
    assert.match(statusMsg, /could not be saved for redo/i, 'R45: undo reports honest snapshotState warning');
    ctx.redoStack = [histSnap]; syncHistCalls = 0; lastRedoLenSeen = -1; ctx.pendingParamSnapshot = 'clear-me-2';
    ctx.redo();
    assert.equal(ctx.redoStack.length, 0);
    assert.equal(ctx.undoStack.length, 0);
    assert.equal(ctx.pendingParamSnapshot, null);
    assert.ok(syncHistCalls >= 1 && lastRedoLenSeen === 0);
    assert.match(statusMsg, /could not be saved for undo/i, 'R45: redo symmetrically handles snapshotState fault');
    snapshotThrows = false;

    // R44 #10 + R45 #10: loadInput.onchange atomic resetScene() and saveDraft() throw rollback
    ctx.undoStack = ['orig']; ctx.redoStack = ['rOrig']; syncHistCalls = 0; saveDraftCalls = 0; resetThrows = true; statusErr = false;
    const loadEv = { target: { files: [{ size: 100, text: async () => validSceneJson }], value: 'x.json' } };
    await ctx.loadChange(loadEv);
    assert.deepEqual(Array.from(ctx.undoStack), ['orig']);
    assert.deepEqual(Array.from(ctx.redoStack), ['rOrig']);
    assert.equal(syncHistCalls, 1); assert.equal(saveDraftCalls, 0);
    assert.equal(statusErr, true); assert.equal(statusMsg, 'reset-fault');
    resetThrows = false;
    // R46 #12: full MAX_HISTORY=20 shift preservation + tracker history checkpoint rollback on loadInput saveDraft throw
    realTracker.reset(ctx.scene);
    realTracker.record(ctx.scene, 0.1, 1.5);
    const fullUndo = Array.from({ length: 20 }, (_, i) => `h${i}`);
    ctx.undoStack = fullUndo.slice(); ctx.redoStack = ['rOrig'];
    saveDraftThrows = true; ctx.t = 3.5;
    await ctx.loadChange(loadEv);
    assert.deepEqual(Array.from(ctx.undoStack), fullUndo, 'R46: MAX_HISTORY=20 shift rolled back including h0');
    assert.deepEqual(Array.from(ctx.redoStack), ['rOrig'], 'R46: loadInput saveDraft throw rolls back redoStack');
    assert.equal(realTracker.getHistory().length, 1, 'R46: tracker history preserved across saveDraft rollback');
    assert.equal(ctx.t, 3.5, 'R45: loadInput saveDraft throw rolls back t');
    assert.equal(statusErr, true); assert.equal(statusMsg, 'draft-fault');
    saveDraftThrows = false;

    // REAL RealityGhost FIFO rollback (maxGhosts: 3) + ctx.t rollback when workEnergyTracker.record() throws on step 24
    realGhost.clear();
    realGhost.capture(ctx.scene, 0.01, 1);
    realGhost.capture(ctx.scene, 0.02, 2);
    realGhost.capture(ctx.scene, 0.03, 3);
    ctx.scene.bodies = [{ id: 'a', x: 1, y: 2, vx: 0, vy: 0, m: 1 }];
    ctx.t = 1.5; ctx.stepCount = 23; ctx.accumulatedStepWork = 3.0; stepMode = 'nonzero'; recordThrows = true;
    playEl.textContent = 'Pause'; ctx.running = true; ctx.last = 100; ctx.acc = 0.02;
    ctx.advance();
    assert.deepEqual(realGhost.getGhosts().map(g => g.step), [1, 2, 3], 'R44 #8/#10: real RealityGhost FIFO ring buffer rolled back on record() throw');
    assert.equal(ctx.t, 1.5, 'R44 #10: advance() rolls back ctx.t on record() throw');
    assert.equal(ctx.scene.bodies[0].x, 1, 'app.js: body position rolled back');
    assert.equal(ctx.stepCount, 23); assert.equal(ctx.accumulatedStepWork, 3.0);
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    assert.equal(playEl.textContent, 'Run', 'ARB-R42-007: advance() error resets playBtn to Run');
    assert.equal(statusMsg, 'record-fault'); assert.equal(statusErr, true);
    recordThrows = false;

    // Non-finite stepWork and overflowed accumulatedStepWork + stepWork
    stepMode = 'nan'; ctx.running = true; ctx.last = 100; ctx.acc = 0.02; playEl.textContent = 'Pause'; ctx.advance();
    assert.equal(ctx.running, false); assert.equal(playEl.textContent, 'Run'); assert.equal(statusMsg, 'Non-finite step work detected.');
    stepMode = 'huge'; ctx.accumulatedStepWork = 1e308; ctx.running = true; ctx.last = 100; ctx.acc = 0.02; ctx.advance();
    assert.equal(ctx.running, false); assert.equal(ctx.accumulatedStepWork, 1e308); assert.equal(statusMsg, 'Accumulated step work overflowed finite bounds.');

    // loop() returns immediately on advance() fault without calling draw() to overwrite statusMsg
    stepMode = 'throw'; clearThrows = true; ctx.running = true; ctx.last = 100; ctx.acc = 0.02;
    ctx.loop(120);
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    assert.equal(statusMsg, 'step-fault');
    stepMode = 'ok'; clearThrows = false;

    // Real draw() faults reset ALL 6 readouts to '—' and set playBtn='Run', statusErr=true, #status-alert populated
    const resetReadouts = () => { for (const k of ['ke', 'pe', 'te', 'we-diss', 'we-bal', 'we-drift']) els[k].textContent = '1.00 J'; };
    for (const [setup, expectMsg] of [
      [() => { clearThrows = true; }, 'clear-fault'],
      [() => { clearThrows = false; energyThrows = true; }, 'energy-fault'],
      [() => { energyThrows = false; energyObj = { kinetic: NaN, potential: 2, total: 3 }; }, 'Non-finite energy readout detected.'],
      [() => { energyObj = { kinetic: 1, potential: NaN, total: 3 }; }, 'Non-finite energy readout detected.'],
      [() => { energyObj = { kinetic: 1, potential: 2, total: Infinity }; }, 'Non-finite energy readout detected.'],
      [() => { energyObj = { kinetic: 1, potential: 2, total: 3 }; auditThrows = true; }, 'audit-fault'],
      [() => { auditThrows = false; auditObj = { totalWorkDissipated: NaN, balance: 0, relativeDrift: 0 }; }, 'Non-finite work-energy audit readout detected.'],
      [() => { auditObj = { totalWorkDissipated: 0, balance: Infinity, relativeDrift: 0 }; }, 'Non-finite work-energy audit readout detected.'],
      [() => { auditObj = { totalWorkDissipated: 0, balance: 0, relativeDrift: NaN }; }, 'Non-finite work-energy audit readout detected.']
    ]) {
      setup(); resetReadouts(); statusErr = false; playEl.textContent = 'Pause'; els['status-alert'].textContent = '';
      ctx.running = true; ctx.last = 100; ctx.acc = 0.004;
      ctx.draw();
      assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
      assert.equal(playEl.textContent, 'Run'); assert.equal(els['status-alert'].textContent, expectMsg); assert.equal(statusMsg, expectMsg); assert.equal(statusErr, true);
      for (const k of ['ke', 'pe', 'te', 'we-diss', 'we-bal', 'we-drift']) assert.equal(els[k].textContent, '—');
    }
  }

  // --- reality/spatial.js ---
  {
    const src = fs.readFileSync(path.join(__dirname, 'spatial.js'), 'utf8');
    const syncAddSrc = extractFn(src, 'function syncAddBtn()');
    const loopSrc = extractFn(src, 'function loop(now)');
    const readoutsSrc = extractFn(src, 'function renderReadouts()');
    const pauseSrc = extractBlockAfter(src, '$("play").onclick=()=>');
    const rmSrc = extractBlockAfter(src, 'rmMq.addEventListener("change",e=>');
    const addSrc = extractBlockAfter(src, '$("add").onclick=()=>');
    const loadSpSrc = extractBlockAfter(src, '$("load").onchange=async e=>');
    const setErrSrc = extractFn(src, 'function setErr(');
    let stepsDone = 0, stepFaultAfter = false, shouldThrow = false, energyObj = { kinetic: 1, gravity: 2, elastic: 3, total: 6 }, energyThrows = false, linkThrows = false, drawThrows = false, drawCalls = 0, resetCalls = 0;
    const els = { add: { disabled: false }, 'add-hint': { textContent: '' }, play: { textContent: 'Pause' }, error: { textContent: '' }, metrics: { textContent: 'ok' }, kinetic: { textContent: '1 J' }, gravity: { textContent: '2 J' }, elastic: { textContent: '3 J' }, total: { textContent: '6 J' } };
    const ctx = vm.createContext({
      rafId: null, last: null, running: true, acc: 0, t: 0, steps: 0, history: [], camera: {},
      s: { bodies: [{ p: [0, 0, 0], v: [0, 0, 0], r: 1, color: '#fff', id: 'a' }, { p: [1, 0, 0], v: [0, 0, 0], r: 1, color: '#fff', id: 'b' }], springs: [{ a: 0, b: 1 }] },
      P: {
        step: (st) => { st.bodies[0].p[0] = 77; st.bodies[0].v[0] = 88; if (shouldThrow) throw new Error('sp-step-fault'); stepsDone++; },
        body: (id, p, v) => ({ id: 'body-' + id, p, v, r: 0.3, color: '#fff' }),
        validate: (x) => x, migrate: (x) => x,
        linkPose: () => { if (linkThrows) throw new Error('sp-link-fault'); return { length: 1, pose: [0, 0, 0, 0, 0, 0] }; },
        energy: () => { if (energyThrows) throw new Error('sp-energy-fault'); if (stepFaultAfter) throw new Error('sp-post-step-energy'); return energyObj; }
      },
      reset: () => { resetCalls++; },
      mesh: () => ({}),
      draw: () => { drawCalls++; if (drawThrows) throw new Error('sp-draw-fault'); },
      graph: () => {}, scheduleFrame: () => {}, requestAnimationFrame: () => 1,
      $: (id) => els[id]
    });
    vm.runInContext(`${syncAddSrc}; ${readoutsSrc}; ${loopSrc}; ${setErrSrc}; this.syncAddBtn = syncAddBtn; this.renderReadouts = renderReadouts; this.loop = loop; this.pauseClick = () => ${pauseSrc}; this.rmChange = (e) => ${rmSrc}; this.addClick = () => ${addSrc}; this.loadChange = async (e) => ${loadSpSrc};`, ctx);

    ctx.loop(0); assert.equal(ctx.last, 0);
    ctx.loop(16); assert.ok(stepsDone >= 3);
    // R45 #10: NaN/Infinity, exact 0.05s clamp (kills Math.min(.054,...)), and <=1000ms backward-clock threshold
    const spPreNan = stepsDone; const spPreAcc = ctx.acc;
    ctx.loop(NaN); assert.equal(ctx.last, 16); assert.equal(stepsDone, spPreNan); assert.equal(ctx.acc, spPreAcc);
    ctx.loop(Infinity); assert.equal(ctx.last, 16); assert.equal(stepsDone, spPreNan); assert.equal(ctx.acc, spPreAcc);
    ctx.loop(10); assert.equal(ctx.last, 16); assert.equal(stepsDone, spPreNan);
    ctx.acc = 0; ctx.last = 0; const spPreSpike = stepsDone;
    ctx.loop(10000);
    assert.equal(stepsDone - spPreSpike, 12, `R45: exact 0.05s clamp runs 12 steps at 240Hz (got ${stepsDone - spPreSpike})`);
    assert.ok(ctx.acc < 0.001, `R45: exact 0.05s clamp leaves acc < 0.001 (got ${ctx.acc}), killing 0.054 mutant`);
    assert.equal(ctx.last, 10000);
    // Backward clock exact threshold: 10000->9000 (1000ms <= 1000) keeps last=10000; 10000->8999 (1001ms > 1000) resets last=8999
    ctx.loop(9000); assert.equal(ctx.last, 10000, 'R45: backward 1000ms keeps last=10000');
    ctx.loop(8999); assert.equal(ctx.last, 8999, 'R45: backward 1001ms resets last=8999');

    ctx.acc = 0.004; ctx.pauseClick(); assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    ctx.running = true; ctx.acc = 0.004; ctx.rmChange({ matches: true }); assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);

    // R44 #10: spatial.js #add-hint at body limit 32 & empty bodies rejection
    const origBodies = ctx.s.bodies;
    ctx.s.bodies = Array.from({ length: 32 }, (_, idx) => ({ id: 'b' + idx, p: [0, 0, 0], v: [0, 0, 0], r: 0.3, color: '#fff' }));
    ctx.syncAddBtn();
    assert.equal(els.add.disabled, true);
    assert.equal(els['add-hint'].textContent, 'Body limit (32) reached.');
    els['add-hint'].textContent = ''; els.add.disabled = false;
    ctx.addClick();
    assert.equal(els.add.disabled, true);
    assert.equal(els['add-hint'].textContent, 'Body limit (32) reached.');
    ctx.s.bodies = origBodies;
    ctx.syncAddBtn();
    assert.equal(els.add.disabled, false);
    assert.equal(els['add-hint'].textContent, '');

    await ctx.loadChange({ target: { files: [{ size: 50, text: async () => JSON.stringify({ bodies: [] }) }], value: 'empty.json' } });
    assert.equal(resetCalls, 0, 'R44: empty bodies must not call reset');
    assert.equal(els.error.textContent, 'Invalid spatial experiment: bodies array must not be empty.');
    await ctx.loadChange({ target: { files: [{ size: 50, text: async () => JSON.stringify({ bodies: [] }) }], value: 'empty2.json' } });
    assert.equal(els.error.textContent, 'Invalid spatial experiment: bodies array must not be empty.\u00a0', 'R47 #9: consecutive identical #error toggles NBSP');

    // step() fault rolls back t/steps/p/v, resets metrics & all 4 energy readouts, play='Run', skips draw()
    ctx.s.bodies[0].p[0] = 5; ctx.s.bodies[0].v[0] = 6; const spT = ctx.t, spSt = ctx.steps, spDc = drawCalls;
    els.play.textContent = 'Pause'; ctx.running = true; ctx.last = 100; ctx.acc = 0.02; shouldThrow = true;
    ctx.loop(120);
    assert.equal(ctx.t, spT); assert.equal(ctx.steps, spSt);
    assert.equal(ctx.s.bodies[0].p[0], 5); assert.equal(ctx.s.bodies[0].v[0], 6, 'SCI-R42-016: v.slice() rolled back');
    assert.equal(drawCalls, spDc); assert.equal(els.play.textContent, 'Run');
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    assert.equal(els.error.textContent, 'sp-step-fault');
    for (const k of ['metrics', 'kinetic', 'gravity', 'elastic', 'total']) assert.equal(els[k].textContent, '—');
    shouldThrow = false;

    // Throw AFTER P.step() increments t and steps (step 24 energy fault) -> rolls back t AND steps!
    ctx.steps = 23; ctx.t = 1.25; ctx.history = []; stepFaultAfter = true;
    ctx.running = true; ctx.last = 100; ctx.acc = 0.02;
    ctx.loop(120);
    assert.equal(ctx.t, 1.25, 'ARB-R42-007: post-step throw rolls back t');
    assert.equal(ctx.steps, 23, 'ARB-R42-007: post-step throw rolls back steps');
    assert.equal(ctx.history.length, 0);
    stepFaultAfter = false;

    // steps%24===0 kinetic:NaN guard
    ctx.steps = 23; ctx.history = []; energyObj = { kinetic: NaN, gravity: 0, elastic: 0, total: 0 };
    ctx.running = true; ctx.last = 100; ctx.acc = 0.02;
    ctx.loop(120);
    assert.equal(ctx.history.length, 0); assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);

    // renderReadouts() individual NaN fields + throw reset metrics & all 4 energy readouts
    for (const [setup, expectMsg] of [
      [() => { energyThrows = true; }, 'sp-energy-fault'],
      [() => { energyThrows = false; energyObj = { kinetic: NaN, gravity: 1, elastic: 1, total: 1 }; }, 'Non-finite energy readout detected.'],
      [() => { energyObj = { kinetic: 1, gravity: NaN, elastic: 1, total: 1 }; }, 'Non-finite energy readout detected.'],
      [() => { energyObj = { kinetic: 1, gravity: 1, elastic: NaN, total: 1 }; }, 'Non-finite energy readout detected.'],
      [() => { energyObj = { kinetic: 1, gravity: 1, elastic: 1, total: Infinity }; }, 'Non-finite energy readout detected.']
    ]) {
      setup();
      for (const k of ['metrics', 'kinetic', 'gravity', 'elastic', 'total']) els[k].textContent = '1 J';
      els.play.textContent = 'Pause'; ctx.running = true; ctx.last = 120; ctx.acc = 0.004;
      ctx.renderReadouts();
      assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0); assert.equal(els.play.textContent, 'Run');
      for (const k of ['metrics', 'kinetic', 'gravity', 'elastic', 'total']) assert.equal(els[k].textContent, '—');
      assert.equal(els.error.textContent, expectMsg);
    }

    // loop() linkPose and draw() faults reset play='Run' + ALL 5 readouts and preserve sp-draw-fault
    energyThrows = false; energyObj = { kinetic: 1, gravity: 2, elastic: 3, total: 6 };
    for (const k of ['metrics', 'kinetic', 'gravity', 'elastic', 'total']) els[k].textContent = '1 J';
    els.play.textContent = 'Pause'; linkThrows = true; ctx.running = true; ctx.last = 120; ctx.acc = 0.002;
    ctx.loop(121);
    assert.equal(els.play.textContent, 'Run'); assert.equal(els.error.textContent, 'sp-link-fault');
    for (const k of ['metrics', 'kinetic', 'gravity', 'elastic', 'total']) assert.equal(els[k].textContent, '—');

    for (const k of ['metrics', 'kinetic', 'gravity', 'elastic', 'total']) els[k].textContent = '1 J';
    els.play.textContent = 'Pause'; linkThrows = false; drawThrows = true; energyThrows = true; ctx.running = true; ctx.last = 120; ctx.acc = 0.002;
    ctx.loop(121);
    assert.equal(els.play.textContent, 'Run'); assert.equal(els.error.textContent, 'sp-draw-fault');
    for (const k of ['metrics', 'kinetic', 'gravity', 'elastic', 'total']) assert.equal(els[k].textContent, '—');
  }
  {
    // R53 ARB-PR73-R52-001: cross-realm plain object accepts Firefox/WebKit native Object toString whitespace variants, rejects spoofed
    const vmMod = require('node:vm');
    const fsMod = require('node:fs');
    const pathMod = require('node:path');
    const loadWithCrossObjStr = (file, fmt) => {
      const modObj = { exports: {} };
      const ctx = vmMod.createContext({ module: modObj, exports: modObj.exports, console });
      ctx.globalThis = ctx;
      const other = vmMod.createContext({});
      ctx.__otherObject = vmMod.runInContext('Object', other);
      vmMod.runInContext(`const __orig = Function.prototype.toString; Function.prototype.toString = function(){ return this === globalThis.__otherObject ? ${JSON.stringify(fmt)} : __orig.call(this); };`, ctx);
      vmMod.runInContext(fsMod.readFileSync(pathMod.join(__dirname, file), 'utf8'), ctx);
      return { api: modObj.exports, other };
    };
    const coreJson = '({gravity:9.8,G:0,bounce:0.5,wall:true,bodies:[{id:"a",x:0,y:0,vx:0,vy:0,m:1,r:0.2,fixed:false}],springs:[]})';
    const spatialJson = '({gravity:0,bounce:0.5,bodies:[{p:[0,0,0],v:[0,0,0],m:1,r:0.2,fixed:false}],springs:[]})';
    for (const fmt of ['function Object() {\n    [native code]\n}', 'function Object() {\n[native code]\n}', 'function Object() { [native code] }']) {
      const c1 = loadWithCrossObjStr('core.js', fmt);
      const c2 = loadWithCrossObjStr('spatial-core.js', fmt);
      assert.doesNotThrow(() => c1.api.validate(vmMod.runInContext(coreJson, c1.other)), fmt);
      assert.doesNotThrow(() => c2.api.migrate(vmMod.runInContext(spatialJson, c2.other)), fmt);
    }
    const cBad1 = loadWithCrossObjStr('core.js', 'function Object() { return 1; }');
    const cBad2 = loadWithCrossObjStr('spatial-core.js', 'function Object() { return 1; }');
    assert.throws(() => cBad1.api.validate(vmMod.runInContext(coreJson, cBad1.other)));
    assert.throws(() => cBad2.api.migrate(vmMod.runInContext(spatialJson, cBad2.other)));

    // R53 SCI-R52-001: degenerate zero spring (k=0, damping=0) with subnormal mass m=1e-320 stays finite
    const rscMod = require('./spatial-core.js');
    const zeroSp = { gravity: 0, bounce: 0.5, bodies: [{ p: [0, 0, 0], v: [0, 0, 0], m: 1e-320, r: 0.1, fixed: false }, { p: [1, 0, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }], springs: [{ a: 0, b: 1, length: 1, k: 0, damping: 0 }] };
    rscMod.step(zeroSp, 1 / 60);
    assert.ok([...zeroSp.bodies[0].p, ...zeroSp.bodies[0].v].every(Number.isFinite), 'R53 SCI-R52-001: finite state');
    assert.deepEqual(zeroSp.bodies[0].v, [0, 0, 0], 'R53 SCI-R52-001: zero velocity');

    // R53 ARB-PR73-R52-003: frozen / non-writable bs[1].p or bs[1].v throws BEFORE mutating bs[0]
    const sFrozen = { gravity: 9.8, bounce: 0.5, bodies: [{ p: [0, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }, { p: [2, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }], springs: [] };
    Object.freeze(sFrozen.bodies[1].p);
    assert.throws(() => rscMod.step(sFrozen, 1 / 60));
    assert.deepEqual(sFrozen.bodies[0].p, [0, 1, 0], 'R53 ARB-PR73-R52-003: bs[0].p untouched on frozen bs[1].p');
    assert.deepEqual(sFrozen.bodies[0].v, [0, 0, 0], 'R53 ARB-PR73-R52-003: bs[0].v untouched on frozen bs[1].p');

    const sReadOnly = { gravity: 9.8, bounce: 0.5, bodies: [{ p: [0, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }, { p: [2, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }], springs: [] };
    Object.defineProperty(sReadOnly.bodies[1].v, 1, { value: 0, writable: false });
    assert.throws(() => rscMod.step(sReadOnly, 1 / 60));
    assert.deepEqual(sReadOnly.bodies[0].p, [0, 1, 0], 'R53 ARB-PR73-R52-003: bs[0].p untouched on non-writable bs[1].v[1]');
    assert.deepEqual(sReadOnly.bodies[0].v, [0, 0, 0], 'R53 ARB-PR73-R52-003: bs[0].v untouched on non-writable bs[1].v[1]');
    assert.deepEqual(sReadOnly.bodies[1].p, [2, 1, 0], 'R53 ARB-PR73-R52-003: bs[1].p untouched on non-writable bs[1].v[1]');
  
    // R54 SCI-R53-001 / ARB-PR73-R53-001: subnormal m=1e-320, k=1e-320, damping=0 stays finite (no 0*Infinity=NaN)
    const subSp = { gravity: 0, bounce: 0.5, bodies: [{ p: [0, 0, 0], v: [0, 0, 0], m: 1e-320, r: 0.1, fixed: false }, { p: [2, 0, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }], springs: [{ a: 0, b: 1, length: 1, k: 1e-320, damping: 0 }] };
    rscMod.step(subSp, 1 / 60);
    assert.ok([...subSp.bodies[0].p, ...subSp.bodies[0].v].every(Number.isFinite), 'R54 SCI-R53-001: subnormal spring finite');

    // R54 ARB-PR73-R53-002: reject U+00A0 in Object native code string
    const nbspFmt = 'function Object() {\u00a0[native code]\u00a0}';
    const cNbsp1 = loadWithCrossObjStr('core.js', nbspFmt);
    const cNbsp2 = loadWithCrossObjStr('spatial-core.js', nbspFmt);
    assert.throws(() => cNbsp1.api.validate(vmMod.runInContext(coreJson, cNbsp1.other)), 'R54 ARB-PR73-R53-002: core rejects U+00A0');
    assert.throws(() => cNbsp2.api.migrate(vmMod.runInContext(spatialJson, cNbsp2.other)), 'R54 ARB-PR73-R53-002: spatial rejects U+00A0');

    // R54 ARB-PR73-R53-003: Proxy set:false / throwing setter rolls back bs[0]; accessor with setter & writable:false allowed
    const baseP = [2, 1, 0];
    const proxyP = new Proxy([...baseP], { set(t, prop, val) { if (prop === '0') return false; t[prop] = val; return true; } });
    const sProxy = { gravity: 9.8, bounce: 0.5, bodies: [{ p: [0, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }, { p: proxyP, v: [0, 0, 0], m: 1, r: 0.1, fixed: false }], springs: [] };
    assert.throws(() => rscMod.step(sProxy, 1 / 60), 'R54 ARB-PR73-R53-003: Proxy set:false throws');
    assert.deepEqual(sProxy.bodies[0].p, [0, 1, 0], 'R54 ARB-PR73-R53-003: bs[0].p rolled back on Proxy set:false');
    assert.deepEqual(sProxy.bodies[0].v, [0, 0, 0], 'R54 ARB-PR73-R53-003: bs[0].v rolled back on Proxy set:false');
    const sThrow = { gravity: 9.8, bounce: 0.5, bodies: [{ p: [0, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }, { p: [2, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }], springs: [] };
    let v0 = 0;
    Object.defineProperty(sThrow.bodies[1].v, 0, { configurable: true, enumerable: true, get() { return v0; }, set() { throw new Error('boom'); } });
    assert.throws(() => rscMod.step(sThrow, 1 / 60), /boom/, 'R54 ARB-PR73-R53-003: throwing setter throws');
    assert.deepEqual(sThrow.bodies[0].p, [0, 1, 0], 'R54 ARB-PR73-R53-003: bs[0].p rolled back on throwing setter');
    assert.deepEqual(sThrow.bodies[0].v, [0, 0, 0], 'R54 ARB-PR73-R53-003: bs[0].v rolled back on throwing setter');
    assert.deepEqual(sThrow.bodies[1].p, [2, 1, 0], 'R54 ARB-PR73-R53-003: bs[1].p rolled back on throwing setter');
    const sAcc = { gravity: 0, bounce: 0.5, bodies: [{ p: [0, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }], springs: [] };
    let p0 = 0;
    Object.defineProperty(sAcc.bodies[0].p, 0, { configurable: true, enumerable: true, get() { return p0; }, set(v) { p0 = v; } });
    assert.doesNotThrow(() => rscMod.step(sAcc, 1 / 60), 'R54 ARB-PR73-R53-003: valid accessor setter allowed');
    const sGetOnly = { gravity: 0, bounce: 0.5, bodies: [{ p: [0, 1, 0], v: [0, 0, 0], m: 1, r: 0.1, fixed: false }], springs: [] };
    Object.defineProperty(sGetOnly.bodies[0].p, 0, { configurable: true, enumerable: true, get() { return 0; } });
    assert.throws(() => rscMod.step(sGetOnly, 1 / 60), 'R54 ARB-PR73-R53-003: getter-only accessor rejected');

    // R15 SCI-R15-001: legacy RealityCore.step Courant/stiff-spring guard
    const rcStiff = c.preset('spring');
    rcStiff.bodies[1].m = 0.01;
    rcStiff.springs[0].k = 250;
    assert.throws(() => c.step(rcStiff, 1 / 60), /unstable|stiffness/i, 'SCI-R15-001: legacy core.step rejects omega*dt >= 2');

    // R15 SCI-R15-002: directional wall bounce must not flip velocity already pointing away from wall
    const rcWall = { gravity: 0, G: 0, bounce: 1, wall: true, springs: [], bodies: [{ id: 'w', x: 0.1, y: 4, vx: 1, vy: 0, m: 1, r: 0.3, fixed: false }] };
    c.step(rcWall, 0.01);
    assert.ok(rcWall.bodies[0].x >= rcWall.bodies[0].r && rcWall.bodies[0].vx > 0, 'SCI-R15-002: wall bounce must not invert velocity already moving inward');

    // R15 ARB-R15-001: SpatialCore.step validates b.r, s.bounce, and s.gravity upfront
    const spValid = () => ({ gravity: 0, bounce: 0.5, bodies: [{ p: [0, 1, 0], v: [0, 0, 0], m: 1, r: 0.2, fixed: false }], springs: [] });
    for (const badR of [0, -0.2, NaN, Infinity, '0.2', 3.5, 4, 1e308]) {
      const sc = spValid(); sc.bodies[0].r = badR;
      assert.throws(() => rscMod.step(sc, 1 / 60), /radius/i, 'ARB-R15-001/SCI-PR74-001: reject bad b.r=' + badR);
    }
    for (const badBounce of [-0.1, 1.1, NaN, Infinity, '0.5']) {
      const sc = spValid(); sc.bounce = badBounce;
      assert.throws(() => rscMod.step(sc, 1 / 60), /bounce/i, 'ARB-R15-001: reject bad s.bounce=' + badBounce);
    }
    for (const badG of [NaN, Infinity, -Infinity, '9.8']) {
      const sc = spValid(); sc.gravity = badG;
      assert.throws(() => rscMod.step(sc, 1 / 60), /gravity/i, 'ARB-R15-001: reject bad s.gravity=' + badG);
    }

    // R2 ARB-PR74-003: RealityCore.step rejects non-array s.springs
    for (const badSp of [null, {}, '[]', 42]) {
      const sc = c.preset('collision'); sc.springs = badSp;
      assert.throws(() => c.step(sc, 1 / 240), /springs/i, 'ARB-PR74-003: reject non-array s.springs');
    }
    const scUndefSp = c.preset('collision'); delete scUndefSp.springs;
    assert.doesNotThrow(() => c.step(scUndefSp, 1 / 240), 'ARB-PR74-003: allow undefined s.springs');

    // R17 SCI-MAIN-01360490-001: RealityCore.step validates bounce, G, gravity, and b.r upfront
    for (const badBounce of [-0.1, 1.1, NaN, Infinity, '0.5', undefined]) {
      const sc = c.preset('collision'); sc.bounce = badBounce;
      assert.throws(() => c.step(sc, 1 / 240), /bounce/i, 'SCI-MAIN-01360490-001: reject bad s.bounce=' + badBounce);
    }
    for (const badGConst of [-1, NaN, Infinity, '4', undefined]) {
      const sc = c.preset('collision'); sc.G = badGConst;
      assert.throws(() => c.step(sc, 1 / 240), /Invalid G/i, 'SCI-MAIN-01360490-001: reject bad s.G=' + badGConst);
    }
    for (const badGrav of [NaN, Infinity, -Infinity, '9.8', undefined]) {
      const sc = c.preset('collision'); sc.gravity = badGrav;
      assert.throws(() => c.step(sc, 1 / 240), /gravity/i, 'SCI-MAIN-01360490-001: reject bad s.gravity=' + badGrav);
    }
    for (const badR of [0, -0.1, NaN, Infinity, 4, 4.5, '0.3', undefined]) {
      const sc = c.preset('collision'); sc.bodies[0].r = badR;
      assert.throws(() => c.step(sc, 1 / 240), /radius/i, 'SCI-MAIN-01360490-001: reject bad b.r=' + badR);
    }

    // R17 SCI-MAIN-01360490-002: SpatialCore.step enforces gravity in [-50, 50]
    for (const badG of [51, -51]) {
      const sc = spValid(); sc.gravity = badG;
      assert.throws(() => rscMod.step(sc, 1 / 60), /gravity/i, 'SCI-MAIN-01360490-002: reject out-of-range s.gravity=' + badG);
    }
    for (const okG of [-50, 50]) {
      const sc = spValid(); sc.gravity = okG;
      assert.doesNotThrow(() => rscMod.step(sc, 1 / 60), 'SCI-MAIN-01360490-002: allow boundary s.gravity=' + okG);
    }

    // R2 ARB-PR76-003: RealityCore.step gates b.r < 4 on s.wall
    {
      const noWall = c.preset('collision'); noWall.wall = false; noWall.bodies[0].r = 5;
      assert.doesNotThrow(() => c.step(noWall, 1 / 240), 'ARB-PR76-003: allow wall:false, r:5');
      const withWall = c.preset('collision'); withWall.wall = true; withWall.bodies[0].r = 4;
      assert.throws(() => c.step(withWall, 1 / 240), /radius/i, 'ARB-PR76-003: reject wall:true, r:4');
    }
}
  console.log('Passed R45 comprehensive real RealityGhost + atomic rollback + projectionDeltaUg + mutant checks');
})().catch(err => { console.error(err); process.exit(1); });
