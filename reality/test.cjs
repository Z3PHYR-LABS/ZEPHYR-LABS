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

  // --- real RealityGhost workEnergyTracker.record() atomicity & finiteness ---
  {
    const baseScene = c.preset('spring');
    const tracker = RG.createWorkEnergyTracker(baseScene);
    const badScene = { get bodies() { throw new Error('energy-boom'); }, springs: [] };
    let recordThrew = false;
    try { tracker.record(badScene, 0.1, 5.0); } catch { recordThrew = true; }
    assert.equal(recordThrew, true, 'R43 #8: throwing scene propagates from record()');
    assert.equal(tracker.accumulatedWork, 0, 'R43 #8: record() fault must not mutate accumulatedWork');
    assert.equal(tracker.audit(baseScene, 0).totalWorkDissipated, 0, 'R43 #8: totalWorkDissipated stays 0 on record() fault');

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

    // R44 #10: full FIFO ring-buffer checkpoint rollback & truncateSnapshots bounds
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
    fifo.truncateSnapshots(99);
    assert.equal(fifo.getSnapshotCount(), 3, 'R44: truncateSnapshots(99) upper bound no-op');
    fifo.truncateSnapshots(-1);
    assert.equal(fifo.getSnapshotCount(), 3, 'R44: truncateSnapshots(-1) no-op');
    fifo.truncateSnapshots(1.5);
    assert.equal(fifo.getSnapshotCount(), 3, 'R44: truncateSnapshots(1.5) no-op');
  }

  // --- reality/app.js ---
  {
    const src = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
    const setStatusSrc = extractFn(src, 'function setStatus(');
    const applyHistSrc = extractFn(src, 'function applyHistorySnapshot(');
    const undoSrc = extractFn(src, 'function undo()');
    const redoSrc = extractFn(src, 'function redo()');
    const advanceSrc = extractFn(src, 'function advance()');
    const drawSrc = extractFn(src, 'function draw()');
    const loopSrc = extractFn(src, 'function loop(now)');
    const pauseSrc = extractBlockAfter(src, 'playBtn.onclick = () =>');
    const rmSrc = extractBlockAfter(src, "rmMq.addEventListener('change', e =>");
    const loadSrc = extractBlockAfter(src, 'loadInput.onchange = async e =>');
    let stepsDone = 0, stepMode = 'ok', recordThrows = false, clearThrows = false, applyThrows = false;
    let resetThrows = false, snapshotThrows = false, syncHistCalls = 0, lastUndoLenSeen = -1, lastRedoLenSeen = -1, saveDraftCalls = 0, syncIntCalls = 0;
    let energyObj = { kinetic: 1, potential: 2, total: 3 }, energyThrows = false;
    let auditObj = { totalWorkDissipated: 0, balance: 0, relativeDrift: 0 }, auditThrows = false;
    let statusMsg = '', statusErr = false, roleAttr = 'status';
    const clsSet = new Set();
    const realGhost = RG.createGhostTrail({ interval: 1, maxGhosts: 3 });
    const els = {
      status: {
        textContent: '',
        classList: { toggle: (k, on) => { if (on) clsSet.add(k); else clsSet.delete(k); } },
        setAttribute: (k, v) => { if (k === 'role') roleAttr = v; }
      },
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
      syncIntegratorUI: () => { syncIntCalls++; },
      saveDraft: () => { saveDraftCalls++; },
      resetScene: () => { if (resetThrows) throw new Error('reset-fault'); },
      syncHistoryButtons: () => { syncHistCalls++; lastUndoLenSeen = ctx.undoStack.length; lastRedoLenSeen = ctx.redoStack.length; },
      snapshotState: () => { if (snapshotThrows) throw new Error('corrupt-live'); return 'cur'; },
      scene: { bodies: [{ id: 'a', x: 1, y: 2, vx: 0, vy: 0, m: 1 }], springs: [] },
      viewCanvas: { width: 600, height: 400 },
      gc: null, graphCanvas: null, graphMode: 'we',
      ctx: {
        clearRect: () => { if (clearThrows) throw new Error('clear-fault'); },
        beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {}, fillRect: () => {}, arc: () => {}, fill: () => {}, fillText: () => {}, rect: () => {},
        save: () => {}, restore: () => {}, setLineDash: () => {}
      },
      C: { validate: (x) => c.validate(x), energy: () => { if (energyThrows) throw new Error('energy-fault'); return energyObj; } },
      ghostTrail: realGhost,
      workEnergyTracker: {
        record: () => { if (recordThrows) throw new Error('record-fault'); },
        audit: () => { if (auditThrows) throw new Error('audit-fault'); return auditObj; },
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
    vm.runInContext(`${setStatusSrc}; const __origSetStatus = setStatus; setStatus = (m, e) => { __setStatusHook(m, e); return __origSetStatus(m, e); }; ${applyHistSrc}; const __origApplyHist = applyHistorySnapshot; applyHistorySnapshot = (r) => { if (__shouldApplyThrow()) throw new Error('hist-fault'); return __origApplyHist(r); }; ${undoSrc}; ${redoSrc}; ${advanceSrc}; ${drawSrc}; ${loopSrc}; this.setStatus = setStatus; this.applyHistorySnapshot = applyHistorySnapshot; this.undo = undo; this.redo = redo; this.advance = advance; this.draw = draw; this.loop = loop; this.pauseClick = () => ${pauseSrc}; this.rmChange = (e) => ${rmSrc}; this.loadChange = async (e) => ${loadSrc};`, Object.assign(ctx, { __setStatusHook: (m, e) => { statusMsg = m; statusErr = Boolean(e); }, __shouldApplyThrow: () => applyThrows }));

    // Minimal setStatus mock without classList/setAttribute + full classList/role verification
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

    // Atomic undo() & redo() preserve stacks and pendingParamSnapshot on fault
    applyThrows = true; ctx.pendingParamSnapshot = 'keep-me';
    ctx.undo();
    assert.deepEqual(Array.from(ctx.undoStack), ['u0']); assert.deepEqual(Array.from(ctx.redoStack), ['r0']);
    assert.equal(ctx.pendingParamSnapshot, 'keep-me', 'R44: failed undo preserves pendingParamSnapshot');
    assert.equal(statusErr, true); assert.equal(roleAttr, 'alert'); assert.equal(clsSet.has('is-error'), true);
    statusErr = false; roleAttr = 'status';
    ctx.redo();
    assert.deepEqual(Array.from(ctx.undoStack), ['u0']); assert.deepEqual(Array.from(ctx.redoStack), ['r0']);
    assert.equal(ctx.pendingParamSnapshot, 'keep-me', 'R44: failed redo preserves pendingParamSnapshot');
    assert.equal(statusErr, true); assert.equal(roleAttr, 'alert');
    applyThrows = false;

    // R44 #9/#10: real applyHistorySnapshot atomicity when resetScene throws
    resetThrows = true; syncIntCalls = 0; saveDraftCalls = 0;
    ctx.currentPreset = 'pendulum'; ctx.integratorMethod = 'semi-implicit'; presetSelectEl.value = 'pendulum';
    assert.throws(() => ctx.applyHistorySnapshot(histSnap), /reset-fault/);
    assert.equal(ctx.currentPreset, 'pendulum', 'R44: resetScene throw must not mutate currentPreset');
    assert.equal(ctx.integratorMethod, 'semi-implicit', 'R44: resetScene throw must not mutate integratorMethod');
    assert.equal(presetSelectEl.value, 'pendulum', 'R44: resetScene throw must not mutate presetSelect.value');
    assert.equal(syncIntCalls, 0, 'R44: resetScene throw must not call syncIntegratorUI');
    assert.equal(saveDraftCalls, 0, 'R44: resetScene throw must not call saveDraft');
    resetThrows = false;

    // R44 #9/#10: succeeding undo/redo calls syncHistoryButtons & clears pendingParamSnapshot; undo recovers corrupt live scene
    ctx.undoStack = [histSnap]; ctx.redoStack = []; syncHistCalls = 0; ctx.pendingParamSnapshot = 'clear-me';
    snapshotThrows = true;
    ctx.undo();
    assert.equal(ctx.undoStack.length, 0, 'R44: undo recovers even when snapshotState throws');
    assert.equal(ctx.redoStack.length, 0, 'R44: corrupt live snapshot is not pushed to redoStack');
    assert.equal(ctx.pendingParamSnapshot, null, 'R44: succeeding undo clears pendingParamSnapshot');
    assert.ok(syncHistCalls >= 1 && lastUndoLenSeen === 0, 'R44: succeeding undo calls syncHistoryButtons after popping undoStack');
    snapshotThrows = false;
    ctx.redoStack = [histSnap]; syncHistCalls = 0; lastRedoLenSeen = -1; ctx.pendingParamSnapshot = 'clear-me-2';
    ctx.redo();
    assert.equal(ctx.redoStack.length, 0);
    assert.equal(ctx.undoStack.length, 1);
    assert.equal(ctx.pendingParamSnapshot, null);
    assert.ok(syncHistCalls >= 1 && lastRedoLenSeen === 0, 'R44: succeeding redo calls syncHistoryButtons after popping redoStack');

    // R44 #10: loadInput.onchange atomic resetScene() throw leaves stacks/draft untouched
    ctx.undoStack = ['orig']; ctx.redoStack = ['rOrig']; syncHistCalls = 0; saveDraftCalls = 0; resetThrows = true; statusErr = false;
    const loadEv = { target: { files: [{ size: 100, text: async () => validSceneJson }], value: 'x.json' } };
    await ctx.loadChange(loadEv);
    assert.deepEqual(Array.from(ctx.undoStack), ['orig']);
    assert.deepEqual(Array.from(ctx.redoStack), ['rOrig']);
    assert.equal(syncHistCalls, 0); assert.equal(saveDraftCalls, 0);
    assert.equal(statusErr, true); assert.equal(statusMsg, 'reset-fault');
    resetThrows = false;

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

    // Real draw() faults reset ALL 6 readouts to '—' and set playBtn='Run', statusErr=true, role='alert'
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
      setup(); resetReadouts(); statusErr = false; playEl.textContent = 'Pause'; roleAttr = 'status';
      ctx.running = true; ctx.last = 100; ctx.acc = 0.004;
      ctx.draw();
      assert.equal(ctx.running, false); assert.equal(ctx.last, null); assert.equal(ctx.acc, 0);
      assert.equal(playEl.textContent, 'Run'); assert.equal(roleAttr, 'alert'); assert.equal(statusMsg, expectMsg); assert.equal(statusErr, true);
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
    vm.runInContext(`${syncAddSrc}; ${readoutsSrc}; ${loopSrc}; this.syncAddBtn = syncAddBtn; this.renderReadouts = renderReadouts; this.loop = loop; this.pauseClick = () => ${pauseSrc}; this.rmChange = (e) => ${rmSrc}; this.addClick = () => ${addSrc}; this.loadChange = async (e) => ${loadSpSrc};`, ctx);

    ctx.loop(0); assert.equal(ctx.last, 0);
    ctx.loop(16); assert.ok(stepsDone >= 3);
    // R44 #10: spatial.js NaN/Infinity, acc<=0.05 clamp, backward clock guard
    const spPreNan = stepsDone; const spPreAcc = ctx.acc;
    ctx.loop(NaN); assert.equal(ctx.last, 16); assert.equal(stepsDone, spPreNan); assert.equal(ctx.acc, spPreAcc, 'R44: NaN now leaves acc finite & unchanged');
    ctx.loop(Infinity); assert.equal(ctx.last, 16); assert.equal(stepsDone, spPreNan); assert.equal(ctx.acc, spPreAcc, 'R44: Infinity now leaves acc finite & unchanged');
    ctx.loop(10); assert.equal(ctx.last, 16); assert.equal(stepsDone, spPreNan, 'R44: backward clock <=1000ms keeps last & skips steps');
    const spPreSpike = stepsDone;
    ctx.loop(10000); assert.ok(stepsDone - spPreSpike <= 13, `R44: acc clamped to 0.05s (got ${stepsDone - spPreSpike} steps)`);
    assert.equal(ctx.last, 10000);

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

    // renderReadouts() individual NaN fields + throw reset metrics & all 4 energy readouts (incl. fresh elastic!)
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
  console.log('Passed R44 comprehensive real RealityGhost + atomic undo/redo + fault & rollback checks');
})().catch(err => { console.error(err); process.exit(1); });
