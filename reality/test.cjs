const c=require("./core.js");console.log("Passed",(function checks(c){const ok=(v,m)=>{if(!v)throw Error(m);};const throws=(fn,m)=>{let threw=false;try{fn();}catch{threw=true;}if(!threw)throw Error(m);};let s=c.preset("collision");const p=s.bodies.reduce((a,b)=>a+b.m*b.vx,0),e=c.energy(s).total;for(let i=0;i<300;i++)c.step(s);ok(Math.abs(s.bodies.reduce((a,b)=>a+b.m*b.vx,0)-p)<1e-9,"momentum");ok(Math.abs(c.energy(s).total-e)<1e-9,"elastic energy");s=c.preset("spring");for(let i=0;i<2400;i++)c.step(s);ok(s.bodies[0].x===6&&s.bodies[0].y===1,"fixed anchor");ok(Number.isFinite(c.energy(s).total),"finite energy");s=c.preset("orbit");for(let i=0;i<240;i++)c.step(s);ok(s.bodies[1].y>4,"orbit advances");let invalid=false;try{c.validate({...s,gravity:Infinity})}catch{invalid=true}ok(invalid,"reject invalid");for(const badDt of [0,-0.01,NaN,Infinity,2]){throws(()=>c.step(c.preset("collision"),badDt),"reject bad dt "+badDt);}for(const badM of [0,-1,NaN,Infinity]){const sc=c.preset("collision");sc.bodies[0].m=badM;throws(()=>c.step(sc,1/240),"reject bad mass "+badM);}const baseSpring=c.preset("spring");const evilJson=JSON.stringify(baseSpring).replace("{",'{"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad","extraJunk":123,').replace('"id":"anchor"','"__proto__":{"p2":1},"extraJunk":"x","id":"anchor"').replace('"a":"anchor"','"__proto__":{"p3":1},"extraJunk":"y","a":"anchor"');const v=c.validate(JSON.parse(evilJson));ok(Object.hasOwn(v,"__proto__")===false,"SEC-PR61-001: strip scene __proto__");ok(Object.hasOwn(v,"constructor")===false,"SEC-PR61-001: strip scene constructor");ok(Object.hasOwn(v,"prototype")===false,"SEC-PR61-001: strip scene prototype");ok(Object.hasOwn(v,"extraJunk")===false,"SEC-PR61-001: strip scene extraJunk");ok(Object.hasOwn(v.bodies[0],"__proto__")===false,"SEC-PR61-001: strip body __proto__");ok(Object.hasOwn(v.bodies[0],"extraJunk")===false,"SEC-PR61-001: strip body extraJunk");ok(Object.hasOwn(v.springs[0],"__proto__")===false,"SEC-PR61-001: strip spring __proto__");ok(Object.hasOwn(v.springs[0],"extraJunk")===false,"SEC-PR61-001: strip spring extraJunk");return 9;})(c),"checks");
// R41 #9: execute REAL loop(now), advance() (with rollback), draw() (clearRect/energy/NaN/audit), play.onclick, rmMq change, and spatial.js linkPose/draw/renderReadouts fault guards
(function testClockLogic() {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const assert = require('node:assert/strict');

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

  // --- reality/app.js ---
  {
    const src = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
    const advanceSrc = extractFn(src, 'function advance()');
    const drawSrc = extractFn(src, 'function draw()');
    const loopSrc = extractFn(src, 'function loop(now)');
    const pauseSrc = extractBlockAfter(src, 'playBtn.onclick = () =>');
    const rmSrc = extractBlockAfter(src, "rmMq.addEventListener('change', e =>");
    let stepsDone = 0, shouldThrow = false, ghostThrow = false, clearThrows = false, energyMode = 'ok', auditThrows = false, statusMsg = '', statusErr = false;
    const els = {
      ke: { textContent: '' }, pe: { textContent: '' }, te: { textContent: '' }, clock: { textContent: '' },
      'we-diss': { textContent: '1.00 J' }, 'we-bal': { textContent: '0.00 J' }, 'we-drift': { textContent: '0.00%' }
    };
    const playEl = { textContent: 'Pause' };
    const ctx = vm.createContext({
      rafId: null, last: null, running: true, acc: 0, dt: 1 / 240, t: 0, stepCount: 0, accumulatedStepWork: 0,
      scene: { bodies: [], springs: [] },
      viewCanvas: { width: 600, height: 400 },
      gc: null, graphCanvas: null, graphMode: 'we',
      ctx: {
        clearRect: () => { if (clearThrows) throw new Error('clear-fault'); },
        beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {}, fillRect: () => {}, arc: () => {}, fill: () => {}, fillText: () => {}, rect: () => {}
      },
      C: {
        energy: () => {
          if (energyMode === 'throw') throw new Error('energy-fault');
          if (energyMode === 'nan') return { kinetic: NaN, potential: 0, total: NaN };
          return { kinetic: 1, potential: 2, total: 3 };
        }
      },
      ghostTrail: {
        capture: () => { if (ghostThrow) throw new Error('ghost-fault'); },
        render: () => {}, renderSweepTrails: () => {}
      },
      workEnergyTracker: {
        record: () => {},
        audit: () => {
          if (auditThrows) throw new Error('audit-fault');
          return { totalWorkDissipated: 0, balance: 0, relativeDrift: 0 };
        },
        renderPlot: () => {}
      },
      playBtn: playEl,
      stepWithSelectedIntegrator: () => { if (shouldThrow) throw new Error('step-fault'); stepsDone++; return 0; },
      setStatus: (m, isErr) => { statusMsg = m; statusErr = Boolean(isErr); },
      scheduleFrame: () => {}, $: (id) => els[id] || null
    });
    vm.runInContext(`${advanceSrc}; ${drawSrc}; ${loopSrc}; this.advance = advance; this.draw = draw; this.loop = loop; this.pauseClick = () => ${pauseSrc}; this.rmChange = (e) => ${rmSrc};`, ctx);

    ctx.loop(0); assert.equal(ctx.last, 0);
    ctx.loop(16); assert.ok(stepsDone >= 3);
    const prevSteps = stepsDone;
    ctx.loop(NaN); assert.equal(ctx.last, 16);
    ctx.loop(Infinity); assert.equal(ctx.last, 16);
    ctx.loop(10); assert.equal(ctx.last, 16); assert.equal(stepsDone, prevSteps);
    ctx.loop(50000); assert.equal(ctx.last, 50000);
    const postSpike = stepsDone;
    ctx.loop(50); assert.equal(ctx.last, 50); assert.equal(stepsDone, postSpike);
    ctx.loop(66); assert.ok(stepsDone > postSpike);

    ctx.acc = 0.004; ctx.pauseClick();
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    ctx.pauseClick();
    const beforeResume = stepsDone;
    ctx.loop(100); ctx.loop(101);
    assert.equal(stepsDone, beforeResume);

    ctx.acc = 0.004; ctx.rmChange({ matches: true });
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);

    // Real advance() direct fault + ghostTrail.capture() rollback
    const preT = ctx.t, preSc = ctx.stepCount, preW = ctx.accumulatedStepWork;
    ctx.running = true; ctx.last = 100; ctx.acc = 0.02; ghostThrow = true;
    ctx.advance();
    assert.equal(ctx.t, preT, 'app.js: ghostTrail fault rolls back t');
    assert.equal(ctx.stepCount, preSc, 'app.js: ghostTrail fault rolls back stepCount');
    assert.equal(ctx.accumulatedStepWork, preW, 'app.js: ghostTrail fault rolls back work');
    assert.equal(ctx.running, false); assert.equal(ctx.last, null, 'app.js: advance() error clears last'); assert.equal(ctx.acc, 0, 'app.js: advance() error clears acc');
    assert.equal(statusMsg, 'ghost-fault'); assert.equal(statusErr, true);
    ghostThrow = false;

    // Real advance() step fault via loop()
    ctx.running = true; ctx.last = 100; ctx.acc = 0.02; shouldThrow = true;
    ctx.loop(120);
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    assert.equal(statusMsg, 'step-fault');
    shouldThrow = false;

    // Real draw() faults: clearRect, energy throw, energy NaN, audit throw -> resets #we-diss to '—'
    for (const [setup, expectMsg] of [
      [() => { clearThrows = true; }, 'clear-fault'],
      [() => { clearThrows = false; energyMode = 'throw'; }, 'energy-fault'],
      [() => { energyMode = 'nan'; }, 'Non-finite energy readout detected.'],
      [() => { energyMode = 'ok'; auditThrows = true; }, 'audit-fault']
    ]) {
      setup();
      ctx.running = true; ctx.last = 100; ctx.acc = 0.004;
      els['we-diss'].textContent = '1.00 J';
      ctx.draw();
      assert.equal(ctx.running, false, `app.js draw(${expectMsg}): stops`);
      assert.equal(ctx.last, null, `app.js draw(${expectMsg}): clears last`);
      assert.equal(ctx.acc, 0, `app.js draw(${expectMsg}): clears acc`);
      assert.equal(els['we-diss'].textContent, '—', `app.js draw(${expectMsg}): resets #we-diss`);
      assert.equal(statusMsg, expectMsg);
    }
  }

  // --- reality/spatial.js ---
  {
    const src = fs.readFileSync(path.join(__dirname, 'spatial.js'), 'utf8');
    const loopSrc = extractFn(src, 'function loop(now)');
    const readoutsSrc = extractFn(src, 'function renderReadouts()');
    const pauseSrc = extractBlockAfter(src, '$("play").onclick=()=>');
    const rmSrc = extractBlockAfter(src, 'rmMq.addEventListener("change",e=>');
    let stepsDone = 0, shouldThrow = false, energyThrows = false, linkThrows = false, drawThrows = false;
    const els = { play: { textContent: 'Pause' }, error: { textContent: '' }, metrics: { textContent: '' }, kinetic: { textContent: '' }, gravity: { textContent: '' }, elastic: { textContent: '' }, total: { textContent: '' } };
    const ctx = vm.createContext({
      rafId: null, last: null, running: true, acc: 0, t: 0, steps: 0, history: [], camera: {},
      s: { bodies: [], springs: [{ a: 0, b: 1 }] },
      P: {
        step: () => { if (shouldThrow) throw new Error('sp-step-fault'); stepsDone++; },
        linkPose: () => { if (linkThrows) throw new Error('sp-link-fault'); return { length: 1, pose: [0, 0, 0, 0, 0, 0] }; },
        energy: () => { if (energyThrows) throw new Error('sp-energy-fault'); return { kinetic: 0, gravity: 0, elastic: 0, total: 0 }; }
      },
      mesh: () => ({}),
      draw: () => { if (drawThrows) throw new Error('sp-draw-fault'); },
      graph: () => {}, scheduleFrame: () => {}, requestAnimationFrame: () => 1,
      $: (id) => els[id]
    });
    // Override bodies for linkPose only when testing linkPose
    vm.runInContext(`${readoutsSrc}; ${loopSrc}; this.renderReadouts = renderReadouts; this.loop = loop; this.pauseClick = () => ${pauseSrc}; this.rmChange = (e) => ${rmSrc};`, ctx);
    ctx.s.bodies = [{ p: [0, 0, 0], r: 1, color: '#fff', id: 'a' }, { p: [1, 0, 0], r: 1, color: '#fff', id: 'b' }];

    ctx.loop(0); assert.equal(ctx.last, 0);
    ctx.loop(16); assert.ok(stepsDone >= 3);
    ctx.acc = 0.004; ctx.pauseClick();
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    ctx.running = true; ctx.acc = 0.004; ctx.rmChange({ matches: true });
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    ctx.running = true; ctx.last = 100; ctx.acc = 0.02; shouldThrow = true;
    ctx.loop(120);
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    assert.equal(els.error.textContent, 'sp-step-fault');

    // renderReadouts() fault clears acc=0 and last=null
    shouldThrow = false; energyThrows = true; ctx.running = true; ctx.last = 120; ctx.acc = 0.004;
    ctx.renderReadouts();
    assert.equal(ctx.running, false); assert.equal(ctx.last, null, 'spatial.js: renderReadouts fault clears last'); assert.equal(ctx.acc, 0, 'spatial.js: renderReadouts fault clears acc');
    assert.equal(els.error.textContent, 'sp-energy-fault');

    // loop() linkPose and draw() faults stop cleanly
    energyThrows = false; linkThrows = true; ctx.running = true; ctx.last = 120; ctx.acc = 0.002;
    ctx.loop(121);
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    assert.equal(els.error.textContent, 'sp-link-fault');
    linkThrows = false; drawThrows = true; ctx.running = true; ctx.last = 120; ctx.acc = 0.002;
    ctx.loop(121);
    assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
    assert.equal(els.error.textContent, 'sp-draw-fault');
  }
  console.log('Passed R41 #9 real advance()/draw()/loop()/play.onclick/rmMq/renderReadouts/linkPose fault checks');
})();
