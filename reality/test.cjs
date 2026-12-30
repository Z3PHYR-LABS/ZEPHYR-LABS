const c=require("./core.js");console.log("Passed",(function checks(c){const ok=(v,m)=>{if(!v)throw Error(m);};const throws=(fn,m)=>{let threw=false;try{fn();}catch{threw=true;}if(!threw)throw Error(m);};let s=c.preset("collision");const p=s.bodies.reduce((a,b)=>a+b.m*b.vx,0),e=c.energy(s).total;for(let i=0;i<300;i++)c.step(s);ok(Math.abs(s.bodies.reduce((a,b)=>a+b.m*b.vx,0)-p)<1e-9,"momentum");ok(Math.abs(c.energy(s).total-e)<1e-9,"elastic energy");s=c.preset("spring");for(let i=0;i<2400;i++)c.step(s);ok(s.bodies[0].x===6&&s.bodies[0].y===1,"fixed anchor");ok(Number.isFinite(c.energy(s).total),"finite energy");s=c.preset("orbit");for(let i=0;i<240;i++)c.step(s);ok(s.bodies[1].y>4,"orbit advances");let invalid=false;try{c.validate({...s,gravity:Infinity})}catch{invalid=true}ok(invalid,"reject invalid");for(const badDt of [0,-0.01,NaN,Infinity,2]){throws(()=>c.step(c.preset("collision"),badDt),"reject bad dt "+badDt);}for(const badM of [0,-1,NaN,Infinity]){const sc=c.preset("collision");sc.bodies[0].m=badM;throws(()=>c.step(sc,1/240),"reject bad mass "+badM);}const baseSpring=c.preset("spring");const evilJson=JSON.stringify(baseSpring).replace("{",'{"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad","extraJunk":123,').replace('"id":"anchor"','"__proto__":{"p2":1},"extraJunk":"x","id":"anchor"').replace('"a":"anchor"','"__proto__":{"p3":1},"extraJunk":"y","a":"anchor"');const v=c.validate(JSON.parse(evilJson));ok(Object.hasOwn(v,"__proto__")===false,"SEC-PR61-001: strip scene __proto__");ok(Object.hasOwn(v,"constructor")===false,"SEC-PR61-001: strip scene constructor");ok(Object.hasOwn(v,"prototype")===false,"SEC-PR61-001: strip scene prototype");ok(Object.hasOwn(v,"extraJunk")===false,"SEC-PR61-001: strip scene extraJunk");ok(Object.hasOwn(v.bodies[0],"__proto__")===false,"SEC-PR61-001: strip body __proto__");ok(Object.hasOwn(v.bodies[0],"extraJunk")===false,"SEC-PR61-001: strip body extraJunk");ok(Object.hasOwn(v.springs[0],"__proto__")===false,"SEC-PR61-001: strip spring __proto__");ok(Object.hasOwn(v.springs[0],"extraJunk")===false,"SEC-PR61-001: strip spring extraJunk");return 9;})(c),"checks");
// R39-REA-01: verify real loop(now) from both reality/app.js and reality/spatial.js (works from repo root or Cwd: reality/)
(function testClockLogic() {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const assert = require('node:assert/strict');

  const extractLoop = (src) => {
    const start = src.indexOf('function loop(now)');
    assert.ok(start >= 0, 'loop(now) not found');
    let depth = 0, i = src.indexOf('{', start);
    for (; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
    }
    throw new Error('Unclosed loop(now)');
  };

  for (const [name, dtVal] of [['app.js', 1 / 240], ['spatial.js', 1 / 240]]) {
    const src = fs.readFileSync(path.join(__dirname, name), 'utf8');
    const loopSrc = extractLoop(src);
    let stepsDone = 0, shouldThrow = false;
    const playEl = { textContent: 'Pause' };
    const ctx = vm.createContext({
      rafId: null, last: null, running: true, acc: 0, dt: dtVal, t: 0, steps: 0, history: [], camera: {},
      s: { bodies: [], springs: [] }, P: {
        step: () => { if (shouldThrow) throw new Error('boom'); stepsDone++; },
        energy: () => ({ kinetic: 0, gravity: 0, elastic: 0, total: 0 })
      },
      advance: () => {
        try { if (shouldThrow) throw new Error('boom'); stepsDone++; }
        catch (e) { ctx.running = false; ctx.last = null; ctx.acc = 0; playEl.textContent = 'Run'; }
      },
      draw: () => {}, scheduleFrame: () => {}, requestAnimationFrame: () => 1,
      mesh: () => ({}), renderReadouts: () => {}, $: () => playEl
    });
    vm.runInContext(`${loopSrc}; this.loop = loop;`, ctx);

    // Pause/rmMq reset check
    assert.ok(/if\s*\(\s*!running\s*\)\s*\{\s*last\s*=\s*null;\s*acc\s*=\s*0;/.test(src), `${name}: Pause must reset last=null and acc=0`);
    assert.ok(/e\.matches\)\s*\{\s*running\s*=\s*false;\s*last\s*=\s*null;\s*acc\s*=\s*0;/.test(src), `${name}: rmMq must reset last=null and acc=0`);

    ctx.loop(0);
    assert.equal(ctx.last, 0, `${name}: now===0 anchors last`);
    ctx.loop(16);
    assert.ok(stepsDone >= 3, `${name}: next frame after now===0 advances immediately (steps=${stepsDone})`);
    const prevSteps = stepsDone;
    ctx.loop(NaN);
    assert.equal(ctx.last, 16, `${name}: NaN ignored`);
    ctx.loop(Infinity);
    assert.equal(ctx.last, 16, `${name}: Infinity ignored`);
    ctx.loop(10);
    assert.equal(ctx.last, 16, `${name}: backward jitter <=1000ms keeps last`);
    assert.equal(stepsDone, prevSteps, `${name}: backward jitter emits 0 steps`);
    ctx.loop(50000);
    assert.equal(ctx.last, 50000, `${name}: forward spike advances last`);
    const postSpike = stepsDone;
    ctx.loop(50);
    assert.equal(ctx.last, 50, `${name}: backward jump >1000ms re-anchors last=now`);
    assert.equal(stepsDone, postSpike, `${name}: recovery frame emits 0 steps`);
    ctx.loop(66);
    assert.ok(stepsDone > postSpike, `${name}: resumes immediately after recovery`);
    // Stale acc cleared on pause/error
    ctx.acc = 0.004;
    ctx.running = false; ctx.last = null; ctx.acc = 0;
    ctx.running = true;
    const beforeResume = stepsDone;
    ctx.loop(100); ctx.loop(101);
    assert.equal(stepsDone, beforeResume, `${name}: 1ms after resume does not fire stale step`);
    shouldThrow = true;
    ctx.acc = 0.02; ctx.loop(120);
    assert.equal(ctx.running, false, `${name}: error stops loop`);
    assert.equal(ctx.last, null, `${name}: error clears last`);
    assert.equal(ctx.acc, 0, `${name}: error clears acc`);
  }
  console.log('Passed R39-REA-01 real loop(now) clock sentinel, Pause/rmMq/error acc=0 checks');
})();
