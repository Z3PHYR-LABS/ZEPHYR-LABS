/**
 * Zephyr Reality — Ghost Overlays, Work-Energy Conservation & Parameter Sweeps Test Suite
 *
 * Deterministic falsification tests for DAG milestone `reality-6`.
 *
 * License: MIT
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const RealityCore = require('./core.js');
const RealityGhost = require('./ghost.js');
const RealitySweeps = require('./sweep.js');
const RealityApp = require('./app.js');

// Helper to construct a mock Canvas 2D context for render testing
function createMockContext() {
  const calls = [];
  return {
    calls,
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    clearRect: (...args) => calls.push(['clearRect', ...args]),
    beginPath: () => calls.push('beginPath'),
    moveTo: (...args) => calls.push(['moveTo', ...args]),
    lineTo: (...args) => calls.push(['lineTo', ...args]),
    stroke: () => calls.push('stroke'),
    fill: () => calls.push('fill'),
    arc: (...args) => calls.push(['arc', ...args]),
    rect: (...args) => calls.push(['rect', ...args]),
    fillRect: (...args) => calls.push(['fillRect', ...args]),
    fillText: (...args) => calls.push(['fillText', ...args]),
    setLineDash: (dash) => calls.push(['setLineDash', dash]),
    lineWidth: 1,
    strokeStyle: '#000',
    fillStyle: '#000',
    globalAlpha: 1.0,
    font: '10px monospace'
  };
}

test('GhostTrail: initialization, bounds clamping, and default options', () => {
  const trail = RealityGhost.createGhostTrail({
    maxGhosts: 100, // should clamp to 60
    interval: 200,  // should clamp to 120
    baseOpacity: 1.5 // should clamp to 1.0
  });

  assert.equal(trail.maxGhosts, 60);
  assert.equal(trail.interval, 120);
  assert.equal(trail.baseOpacity, 1.0);
  assert.equal(trail.enabled, true);
  assert.deepEqual(trail.getGhosts(), []);
});

test('GhostTrail: capture at intervals and FIFO ring buffer eviction', () => {
  const trail = RealityGhost.createGhostTrail({
    maxGhosts: 3,
    interval: 5
  });

  const scene = RealityCore.preset('pendulum');

  // Step 1: not a multiple of 5 -> false
  assert.equal(trail.capture(scene, 0.01, 1), false);
  assert.equal(trail.getGhosts().length, 0);

  // Step 5: multiple of 5 -> true
  assert.equal(trail.capture(scene, 0.05, 5), true);
  assert.equal(trail.getGhosts().length, 1);
  assert.equal(trail.getGhosts()[0].step, 5);

  // Step 10 & 15: captures up to maxGhosts (3)
  trail.capture(scene, 0.10, 10);
  trail.capture(scene, 0.15, 15);
  assert.equal(trail.getGhosts().length, 3);
  assert.equal(trail.getGhosts()[0].step, 5);

  // Step 20: FIFO eviction drops step 5
  trail.capture(scene, 0.20, 20);
  const ghosts = trail.getGhosts();
  assert.equal(ghosts.length, 3);
  assert.equal(ghosts[0].step, 10);
  assert.equal(ghosts[1].step, 15);
  assert.equal(ghosts[2].step, 20);

  // Clear empties snapshots
  trail.clear();
  assert.equal(trail.getGhosts().length, 0);
});

test('GhostTrail: rendering ghost bodies, springs, and sweep trails on canvas context', () => {
  const trail = RealityGhost.createGhostTrail({ maxGhosts: 5, interval: 1, showVectors: true });
  const scene = RealityCore.preset('spring');
  trail.capture(scene, 0.01, 1);
  trail.capture(scene, 0.02, 2);

  const mockCtx = createMockContext();
  trail.render(mockCtx, 75);

  // Verify that save, restore, arc/rect, and stroke/fill were called
  assert(mockCtx.calls.includes('save'));
  assert(mockCtx.calls.includes('restore'));
  assert(mockCtx.calls.some(c => Array.isArray(c) && c[0] === 'arc'));

  // Test sweep trails
  trail.setSweepTrails([
    {
      label: 'k=100',
      paramValue: 100,
      color: '#74ebcb',
      points: [{ x: 1, y: 2, t: 0 }, { x: 2, y: 3, t: 0.1 }]
    }
  ]);
  assert.equal(trail.getSweepTrails().length, 1);

  const mockSweepCtx = createMockContext();
  trail.renderSweepTrails(mockSweepCtx, 75);
  assert(mockSweepCtx.calls.includes('save'));
  assert(mockSweepCtx.calls.includes('restore'));
  assert(mockSweepCtx.calls.some(c => Array.isArray(c) && c[0] === 'lineTo'));

  trail.clearSweepTrails();
  assert.equal(trail.getSweepTrails().length, 0);
});

test('Work-Energy Theorem: conservative spring oscillator satisfies exact energy conservation (W_diss = 0)', () => {
  // Undamped oscillator with bounce = 1 (purely conservative Hamiltonian system)
  const scene = {
    gravity: 0,
    G: 0,
    bounce: 1,
    wall: false,
    bodies: [
      { id: 'anchor', x: 6, y: 4, vx: 0, vy: 0, m: 10, r: 0.2, fixed: true },
      { id: 'bob', x: 8, y: 4, vx: 0, vy: 2, m: 1, r: 0.2, fixed: false }
    ],
    springs: [
      { a: 'anchor', b: 'bob', length: 2.0, k: 50, damping: 0 }
    ]
  };

  const initialE = RealityGhost.computeSceneEnergy(scene).total;
  let totalWork = 0;

  for (let step = 0; step < 240; step++) {
    const res = RealityGhost.stepWithWorkEnergy(scene, 1 / 240);
    totalWork += res.stepDissipatedWork;
  }

  // Work dissipated must be exactly 0
  assert.equal(totalWork, 0, 'Conservative system must have zero dissipated work');

  const finalE = RealityGhost.computeSceneEnergy(scene).total;
  const energyDrift = Math.abs(finalE - initialE) / initialE;
  assert(energyDrift < 0.02, `Conservative energy drift should remain bounded: ${energyDrift}`);
});

test('Work-Energy Theorem: damped spring oscillator strictly satisfies E(t) - W_diss(t) = E(0)', () => {
  // Damped oscillator where viscous damping removes mechanical energy
  const scene = {
    gravity: 0,
    G: 0,
    bounce: 1,
    wall: false,
    bodies: [
      { id: 'anchor', x: 6, y: 4, vx: 0, vy: 0, m: 10, r: 0.2, fixed: true },
      { id: 'bob', x: 8.5, y: 4, vx: 0, vy: 1.5, m: 1, r: 0.2, fixed: false }
    ],
    springs: [
      { a: 'anchor', b: 'bob', length: 2.0, k: 60, damping: 0.8 }
    ]
  };

  const initialE = RealityGhost.computeSceneEnergy(scene).total;
  let totalWork = 0;

  for (let step = 0; step < 480; step++) {
    const res = RealityGhost.stepWithWorkEnergy(scene, 1 / 240);
    totalWork += res.stepDissipatedWork;
    assert(res.stepDissipatedWork <= 1e-12, 'Damping power must be non-positive');
  }

  const finalE = RealityGhost.computeSceneEnergy(scene).total;

  // Mechanical energy must decrease due to damping
  assert(finalE < initialE, 'Damped mechanical energy must decay');
  assert(totalWork < -0.1, `Dissipated work must be negative: got ${totalWork}`);

  // Work-Energy Theorem: E(t) - W_diss(t) == E(0)
  const balance = finalE - totalWork;
  const balanceError = Math.abs(balance - initialE);
  const relativeDrift = balanceError / initialE;

  assert(relativeDrift < 0.05, `Work-Energy theorem balance error must be bounded: relativeDrift=${relativeDrift}`);
});

test('Work-Energy Theorem: inelastic collision dissipates kinetic energy into heat (Delta K < 0)', () => {
  const scene = {
    gravity: 0,
    G: 0,
    bounce: 0.5, // restitution e = 0.5 < 1 (inelastic)
    wall: false,
    bodies: [
      { id: 'A', x: 4, y: 4, vx: 3, vy: 0, m: 1, r: 0.4, fixed: false },
      { id: 'B', x: 6, y: 4, vx: -3, vy: 0, m: 1, r: 0.4, fixed: false }
    ],
    springs: []
  };

  const initialK = RealityGhost.computeSceneEnergy(scene).kinetic;
  let collisionWork = 0;

  for (let step = 0; step < 120; step++) {
    const res = RealityGhost.stepWithWorkEnergy(scene, 1 / 240);
    collisionWork += res.workInelasticBody;
  }

  const finalK = RealityGhost.computeSceneEnergy(scene).kinetic;
  assert(finalK < initialK, 'Inelastic collision must reduce kinetic energy');
  assert(collisionWork < 0, `Inelastic collision dissipated work must be negative: ${collisionWork}`);

  // Energy balance holds: K_final - W_collision approx K_initial
  const balance = finalK - collisionWork;
  assert(Math.abs(balance - initialK) / initialK < 0.05, 'Inelastic impact work-energy balance must hold');
});

test('Work-Energy Theorem: inelastic wall bounce dissipates kinetic energy', () => {
  const scene = {
    gravity: 0,
    G: 0,
    bounce: 0.7, // restitution 0.7
    wall: true,
    bodies: [
      { id: 'ball', x: 1, y: 4, vx: -4, vy: 0, m: 1, r: 0.3, fixed: false }
    ],
    springs: []
  };

  const initialK = RealityGhost.computeSceneEnergy(scene).kinetic;
  let wallWork = 0;

  for (let step = 0; step < 60; step++) {
    const res = RealityGhost.stepWithWorkEnergy(scene, 1 / 240);
    wallWork += res.workInelasticWall;
  }

  const finalK = RealityGhost.computeSceneEnergy(scene).kinetic;
  assert(finalK < initialK, 'Inelastic wall bounce must dissipate kinetic energy');
  assert(wallWork < 0, `Wall collision dissipated work must be negative: ${wallWork}`);
});

test('WorkEnergyTracker: recording history, invariant audit, and CSV/JSON exports', () => {
  const scene = RealityCore.preset('pendulum');
  const tracker = RealityGhost.createWorkEnergyTracker(scene, { maxHistory: 50 });

  assert.equal(tracker.maxHistory, 50);
  assert(tracker.initialEnergy > 0);

  // Record 10 steps with damping work
  let totalStepWork = 0;
  for (let i = 0; i < 10; i++) {
    const res = RealityGhost.stepWithWorkEnergy(scene, 1 / 240);
    totalStepWork += res.stepDissipatedWork;
    const pt = tracker.record(scene, (i + 1) * (1 / 240), res.stepDissipatedWork);
    assert(Math.abs(pt.balance - (pt.total - totalStepWork)) < 1e-9, 'Point balance must equal total - accumulatedWork');
  }

  assert.equal(tracker.getHistory().length, 10);

  // Audit report
  const audit = tracker.audit(scene);
  assert.equal(typeof audit.initialEnergy, 'number');
  assert.equal(typeof audit.currentEnergy, 'number');
  assert.equal(typeof audit.totalWorkDissipated, 'number');
  assert(Math.abs(audit.balance - (audit.currentEnergy - audit.totalWorkDissipated)) < 1e-9, 'Audit balance must equal currentEnergy - totalWorkDissipated');
  assert.equal(typeof audit.workEnergyTheoremHolds, 'boolean');

  // CSV export
  const csv = tracker.exportCSV();
  assert(csv.includes('time_s,kinetic_J,potential_J,total_J,work_dissipated_J,energy_balance_J,relative_drift'));
  assert(csv.split('\r\n').length >= 11);

  // JSON export
  const jsonStr = tracker.exportJSON();
  const parsed = JSON.parse(jsonStr);
  assert(parsed.audit && Array.isArray(parsed.history));
  assert.equal(parsed.history.length, 10);

  // Plot render on mock context
  const mockCtx = createMockContext();
  tracker.renderPlot(mockCtx, 900, 120, { mode: 'work-energy' });
  assert(mockCtx.calls.some(c => Array.isArray(c) && c[0] === 'clearRect'));
  assert(mockCtx.calls.some(c => Array.isArray(c) && c[0] === 'fillText'));
});

test('RealitySweeps: validateSweepConfig bounds, parameter allowlist, and rejection', () => {
  // Valid config
  const valid = RealitySweeps.validateSweepConfig({
    parameter: 'spring.k',
    min: 20,
    max: 200,
    samples: 10,
    duration: 3.0
  });
  assert.equal(valid.parameter, 'spring.k');
  assert.equal(valid.samples, 10);
  assert.equal(valid.duration, 3.0);

  // Rejection of unsupported parameter
  assert.throws(() => {
    RealitySweeps.validateSweepConfig({ parameter: 'invalid.param', min: 1, max: 10 });
  }, /Unsupported sweep parameter/);

  // Rejection of non-finite bounds
  assert.throws(() => {
    RealitySweeps.validateSweepConfig({ parameter: 'spring.k', min: NaN, max: 100 });
  }, /Invalid sweep range/);

  // Rejection of min > max
  assert.throws(() => {
    RealitySweeps.validateSweepConfig({ parameter: 'spring.k', min: 200, max: 50 });
  }, /min \(200\) cannot exceed max \(50\)/);
});

test('RealitySweeps: analyzeTrajectory harmonic oscillation period T and frequency f', () => {
  // Generate synthetic sinusoidal oscillator trajectory with T = 1.0s (f = 1 Hz)
  const dt = 1 / 60;
  const samples = [];
  for (let i = 0; i < 180; i++) {
    const t = i * dt;
    const x = 5 * Math.sin(2 * Math.PI * 1.0 * t);
    samples.push({ t, x, y: 0, vx: 0, vy: 0, total: 10 });
  }

  const analysis = RealitySweeps.analyzeTrajectory(samples, dt);
  assert.equal(analysis.stable, true);
  assert.equal(Math.round(analysis.period), 1);
  assert.equal(Math.round(analysis.frequency), 1);
  assert(Math.abs(analysis.amplitude - 5) < 0.1);
});

test('RealitySweeps: runParameterSweep executes trials and obeys period T ~ 1/sqrt(k)', async () => {
  const scene = {
    gravity: 0,
    G: 0,
    bounce: 1,
    wall: false,
    bodies: [
      { id: 'anchor', x: 6, y: 4, vx: 0, vy: 0, m: 10, r: 0.2, fixed: true },
      { id: 'bob', x: 8.5, y: 4, vx: 0, vy: 0, m: 1, r: 0.2, fixed: false }
    ],
    springs: [
      { a: 'anchor', b: 'bob', length: 1.5, k: 36, damping: 0 }
    ]
  };

  const progressEvents = [];
  const handle = RealitySweeps.runParameterSweep(scene, {
    parameter: 'spring.k',
    min: 36,
    max: 144,
    samples: 3,
    duration: 2.0
  }, {
    onProgress: ev => progressEvents.push(ev)
  });

  const result = await handle.promise;

  assert.equal(result.config.parameter, 'spring.k');
  assert.equal(result.results.length, 3);
  assert(progressEvents.length >= 3);

  // For k1 = 36: T1 = 2*pi * sqrt(m/k) = 2*pi * sqrt(1/36) = 2*pi / 6 approx 1.05s
  // For k3 = 144: T3 = 2*pi * sqrt(1/144) = 2*pi / 12 approx 0.52s
  // Period must decrease as stiffness k increases
  const run1 = result.results[0]; // k = 36
  const run3 = result.results[2]; // k = 144

  assert(run1.period !== null && run3.period !== null);
  assert(run3.period < run1.period, `Period should decrease with higher stiffness: T(k=36)=${run1.period}, T(k=144)=${run3.period}`);
  assert(Math.abs(run1.period / run3.period - 2.0) < 0.2, 'Period ratio between k=36 and k=144 should be close to 2.0');
});

test('RealitySweeps: runParameterSweep cancellation aborts execution', async () => {
  const scene = RealityCore.preset('spring');
  const handle = RealitySweeps.runParameterSweep(scene, {
    parameter: 'spring.k',
    min: 10,
    max: 500,
    samples: 20,
    duration: 5.0
  });

  // Cancel immediately
  const cancelled = handle.cancel();
  assert.equal(cancelled, true);

  await assert.rejects(async () => {
    await handle.promise;
  }, /Parameter sweep cancelled/);
});

test('Security & Prototype Pollution: safeClone and parameter injection resistance', () => {
  const polluted = JSON.parse('{"__proto__": {"isAdmin": true}, "gravity": 9.8}');
  const cloned = RealitySweeps.applySweepParameter(polluted, 'gravity', 15);

  assert.equal(Object.prototype.isAdmin, undefined, 'Must not pollute prototype');
  assert.equal(cloned.gravity, 15);
});

test('RealitySweeps: parseBound and getDefaultParamBounds preserve valid zero-valued bounds', () => {
  assert.deepEqual(RealitySweeps.getDefaultParamBounds('gravity'), { min: 0, max: 20 });
  assert.deepEqual(RealitySweeps.getDefaultParamBounds('spring.damping'), { min: 0.05, max: 1.5 });
  assert.deepEqual(RealitySweeps.getDefaultParamBounds('bounce'), { min: 0.1, max: 1.0 });

  // Zero preservation: must return 0, not fallback
  assert.equal(RealitySweeps.parseBound('0', 25), 0);
  assert.equal(RealitySweeps.parseBound(0, 25), 0);
  assert.equal(RealitySweeps.parseBound('0.0', 250), 0);

  // Negative values: must return negative number, not fallback
  assert.equal(RealitySweeps.parseBound('-5', 10), -5);

  // Fallbacks: empty or non-numeric inputs
  assert.equal(RealitySweeps.parseBound('', 25), 25);
  assert.equal(RealitySweeps.parseBound(null, 25), 25);
  assert.equal(RealitySweeps.parseBound(undefined, 25), 25);
  assert.equal(RealitySweeps.parseBound('invalid', 25), 25);
  assert.equal(RealitySweeps.parseBound(NaN, 25), 25);
});

test('RealityApp UI Controller: default gravity sweep dispatches exact bounds [0, 20] without fallback corruption', async () => {
  const elements = new Map();
  function getOrCreate(id, initialProps = {}) {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        value: initialProps.value || '',
        textContent: '',
        checked: true,
        disabled: false,
        classList: {
          add() {},
          remove() {},
          toggle() {}
        },
        onclick: null,
        onchange: null,
        oninput: null
      });
    }
    return elements.get(id);
  }

  const mockDoc = {
    getElementById: id => getOrCreate(id)
  };

  // Pre-seed elements
  const sweepParam = getOrCreate('sweep-param', { value: 'spring.k' });
  const sweepMin = getOrCreate('sweep-min', { value: '25' });
  const sweepMax = getOrCreate('sweep-max', { value: '250' });
  const sweepSamples = getOrCreate('sweep-samples', { value: '4' });
  const sweepRun = getOrCreate('sweep-run');
  const sweepCancel = getOrCreate('sweep-cancel');
  const sweepProgress = getOrCreate('sweep-progress');
  const sweepStatus = getOrCreate('sweep-status');
  const sweepGhostsToggle = getOrCreate('sweep-ghosts-toggle');

  let dispatchedConfig = null;
  const mockEngine = {
    getDefaultParamBounds: RealitySweeps.getDefaultParamBounds,
    parseBound: RealitySweeps.parseBound,
    parseSamples: RealitySweeps.parseSamples,
    runParameterSweep: (scene, config, callbacks) => {
      dispatchedConfig = config;
      // Trigger one progress event
      if (callbacks && callbacks.onProgress) {
        callbacks.onProgress({
          completed: 1,
          total: config.samples,
          percent: 25,
          currentResult: { period: null, paramValue: config.min }
        });
      }
      return {
        promise: Promise.resolve({
          jobId: 'test-job',
          config,
          results: [],
          summary: { stableCount: 0, samples: config.samples, avgPeriod: null }
        }),
        cancel: () => {}
      };
    }
  };

  const scene = {
    gravity: 9.8,
    G: 0,
    bounce: 1,
    bodies: [{ id: 'b1', x: 0, y: 0, vx: 0, vy: 0, m: 1, r: 0.5 }]
  };

  let statusMessage = '';
  const controller = RealityApp.createSweepUIController(
    mockDoc,
    mockEngine,
    () => scene,
    msg => { statusMessage = msg; }
  );

  // 1. Simulate changing dropdown to 'gravity'
  sweepParam.value = 'gravity';
  sweepParam.onchange();

  // Inputs should now reflect gravity defaults [0, 20]
  assert.equal(sweepMin.value, '0');
  assert.equal(sweepMax.value, '20');

  // 2. Click "Run sweep"
  await sweepRun.onclick();

  // 3. Assert dispatched config preserves 0 and 20 exactly (not corrupted to 25 by Number('0') || 25)
  assert.notEqual(dispatchedConfig, null, 'Sweep should have dispatched');
  assert.equal(dispatchedConfig.parameter, 'gravity');
  assert.equal(dispatchedConfig.min, 0, 'dispatched min must be strictly 0, not corrupted to default 25');
  assert.equal(dispatchedConfig.max, 20, 'dispatched max must be strictly 20');
  assert.equal(dispatchedConfig.samples, 4);

  // 4. Assert zero-damping and zero-restitution control trials are also preserved
  sweepParam.value = 'spring.damping';
  sweepParam.onchange();
  sweepMin.value = '0'; // User enters 0 damping
  sweepMax.value = '1.0';
  await sweepRun.onclick();
  assert.equal(dispatchedConfig.parameter, 'spring.damping');
  assert.equal(dispatchedConfig.min, 0, 'zero damping must be preserved');
  assert.equal(dispatchedConfig.max, 1.0);

  sweepParam.value = 'bounce';
  sweepParam.onchange();
  sweepMin.value = '0'; // User enters 0 restitution
  sweepMax.value = '0.8';
  await sweepRun.onclick();
  assert.equal(dispatchedConfig.parameter, 'bounce');
  assert.equal(dispatchedConfig.min, 0, 'zero restitution must be preserved');
  assert.equal(dispatchedConfig.max, 0.8);
});

test('RealityApp UI Controller: parameter change rebases work-energy tracking on current scene preserving zero balance error', () => {
  const scene = RealityCore.preset('spring');
  const initial = RealityCore.validate(scene);
  const tracker = RealityGhost.createWorkEnergyTracker(initial);

  // Advance 480 steps (2.0 seconds at nominal 240 Hz)
  const dt = 1 / 240;
  for (let i = 0; i < 480; i++) {
    const res = RealityGhost.stepWithWorkEnergy(scene, dt);
    tracker.record(scene, res.stepDissipatedWork, (i + 1) * dt);
  }

  // Verify spring oscillation has evolved and tracker has history
  assert(tracker.getHistory().length > 0);

  // Setup mock DOM for physical parameter sliders
  const elements = new Map();
  function getOrCreate(id, val = '') {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        value: val,
        textContent: '',
        oninput: null
      });
    }
    return elements.get(id);
  }

  const mockDoc = { getElementById: id => getOrCreate(id) };
  getOrCreate('gravity', String(scene.gravity));
  getOrCreate('gval');
  getOrCreate('attraction', String(scene.G));
  getOrCreate('aval');
  getOrCreate('bounce', String(scene.bounce));
  getOrCreate('bval');

  RealityApp.bindParameterInputs(mockDoc, scene, initial, tracker);

  // User sets gravity to 0 via slider
  const gravityInput = getOrCreate('gravity');
  gravityInput.value = '0';
  gravityInput.oninput();

  // Assertions:
  // 1. Scene gravity is updated to 0
  assert.equal(scene.gravity, 0);
  // 2. Initial scene gravity is updated for future resets
  assert.equal(initial.gravity, 0);
  // 3. Work-energy tracker is re-anchored to the CURRENT scene state, NOT initial state from t=0
  const auditAfter = tracker.audit(scene);
  assert.equal(auditAfter.totalWorkDissipated, 0, 'Work dissipated must be reset to 0');
  assert.equal(Math.abs(auditAfter.balanceError) < 1e-6, true, `Balance error must be 0 immediately after parameter change, got ${auditAfter.balanceError}`);
  assert.equal(auditAfter.relativeDrift < 1e-4, true, `Relative drift must be 0 immediately after parameter change, got ${auditAfter.relativeDrift}`);
  assert.equal(auditAfter.balance, auditAfter.currentEnergy, 'Balance must strictly equal current energy');

  // 4. Initial scene retains t=0 body positions for full resetScene restoration
  const bodyInitial = initial.bodies.find(b => !b.fixed);
  const bodyCurrent = scene.bodies.find(b => !b.fixed);
  assert.notEqual(bodyInitial.y, bodyCurrent.y, 'Initial scene must retain t=0 positions for restoration');
});

test('RealityApp integration: preset selection rebinds parameter handlers dynamically, asserting restitution becomes 0.5 and tracker has zero balance error', () => {
  const elements = new Map();
  function getOrCreate(id, initialProps = {}) {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        value: initialProps.value || '',
        textContent: '',
        checked: true,
        disabled: false,
        classList: {
          add() {},
          remove() {},
          toggle() {}
        },
        onclick: null,
        onchange: null,
        oninput: null
      });
    }
    return elements.get(id);
  }

  const mockDoc = {
    getElementById: id => getOrCreate(id)
  };

  // Pre-seed controls
  const presetSelect = getOrCreate('preset', { value: 'pendulum' });
  const bounceInput = getOrCreate('bounce', { value: '1.0' });
  getOrCreate('bval');
  getOrCreate('gravity', { value: '9.8' });
  getOrCreate('gval');
  getOrCreate('attraction', { value: '0' });
  getOrCreate('aval');
  getOrCreate('sweep-param', { value: 'gravity' });
  getOrCreate('sweep-min', { value: '0' });
  getOrCreate('sweep-max', { value: '20' });
  getOrCreate('sweep-samples', { value: '10' });

  // Initialize app with mock DOM
  const app = RealityApp.initApp(mockDoc);
  assert(app !== null, 'initApp must initialize');

  // Initial scene is pendulum (default)
  const initialPendulum = app.getScene();
  const initialPendulumEnergy = RealityGhost.computeSceneEnergy(initialPendulum).total;
  assert(initialPendulumEnergy > 100, `Pendulum baseline energy should be > 100 J, got ${initialPendulumEnergy}`);

  // 1. User selects 'collision' preset
  presetSelect.value = 'collision';
  presetSelect.onchange();

  const collisionScene = app.getScene();
  assert.equal(collisionScene.bounce, 1, 'Collision preset default restitution is 1.0');
  const collisionEnergy = RealityGhost.computeSceneEnergy(collisionScene).total;
  assert(Math.abs(collisionEnergy - 15) < 1e-4, `Collision preset baseline should be 15 J, got ${collisionEnergy}`);

  // 2. User sets restitution to 0.5 via bounce slider
  bounceInput.value = '0.5';
  bounceInput.oninput();

  // 3. Assert active scene restitution becomes exactly 0.5 (not left at 1.0 on abandoned scene)
  assert.equal(app.getScene().bounce, 0.5, 'Active scene restitution must be updated to 0.5');
  assert.equal(app.getInitial().bounce, 0.5, 'Initial scene restitution must be updated to 0.5');
  assert.notEqual(app.getScene(), initialPendulum, 'Active scene must not be the abandoned startup pendulum scene');

  // 4. Assert tracker has zero balance error immediately after the edit (re-anchored to 15 J, not 117.72 J)
  const tracker = app.getTracker();
  const auditImmediate = tracker.audit(app.getScene());
  assert.equal(Math.abs(auditImmediate.balanceError) < 1e-6, true, `Balance error must be 0 immediately after edit, got ${auditImmediate.balanceError}`);
  assert.equal(auditImmediate.relativeDrift < 1e-4, true, `Relative drift must be 0 immediately after edit, got ${auditImmediate.relativeDrift}`);
  assert.equal(auditImmediate.initialEnergy, collisionEnergy, `Tracker baseline must match collision scene energy (15 J), got ${auditImmediate.initialEnergy}`);

  // 5. Advance 480 steps (2 seconds at 240 Hz)
  for (let i = 0; i < 480; i++) {
    app.advance();
  }

  // 6. Assert active scene still has restitution 0.5 and work-energy balance holds without false 87.26% drift
  assert.equal(app.getScene().bounce, 0.5, 'Active scene must retain restitution 0.5 after simulation advance');
  const auditAfter = tracker.audit(app.getScene());
  assert.equal(auditAfter.workEnergyTheoremHolds, true, `Work-energy theorem must hold across collisions: relativeDrift=${auditAfter.relativeDrift}`);
  assert(auditAfter.relativeDrift < 0.05, `Relative drift must not report 87% drift, got ${auditAfter.relativeDrift * 100}%`);
});

test('RealityApp integration: mid-interval parameter edit clears pending interval work, maintaining 3.75 J balance without 300% false drift', () => {
  const elements = new Map();
  function getOrCreate(id, initialProps = {}) {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        value: initialProps.value || '',
        textContent: '',
        checked: true,
        disabled: false,
        classList: {
          add() {},
          remove() {},
          toggle() {}
        },
        onclick: null,
        onchange: null,
        oninput: null
      });
    }
    return elements.get(id);
  }

  const mockDoc = {
    getElementById: id => getOrCreate(id)
  };

  const presetSelect = getOrCreate('preset', { value: 'pendulum' });
  const bounceInput = getOrCreate('bounce', { value: '1.0' });
  getOrCreate('bval');
  getOrCreate('gravity', { value: '9.8' });
  getOrCreate('gval');
  getOrCreate('attraction', { value: '0' });
  getOrCreate('aval');
  getOrCreate('sweep-param', { value: 'gravity' });
  getOrCreate('sweep-min', { value: '0' });
  getOrCreate('sweep-max', { value: '20' });
  getOrCreate('sweep-samples', { value: '10' });

  const app = RealityApp.initApp(mockDoc);
  assert(app !== null, 'initApp must initialize');

  // 1. Select 'collision' preset
  presetSelect.value = 'collision';
  presetSelect.onchange();

  // 2. Set restitution to 0.5
  bounceInput.value = '0.5';
  bounceInput.oninput();

  // 3. Advance 252 steps (the impact occurs within steps 241..252, leaving 3.75 J)
  for (let i = 0; i < 252; i++) {
    app.advance();
  }

  const energyAt252 = RealityGhost.computeSceneEnergy(app.getScene()).total;
  assert(Math.abs(energyAt252 - 3.75) < 0.1, `Post-collision energy at step 252 should be ~3.75 J, got ${energyAt252}`);
  assert(app.getAccumulatedStepWork() < -10, `Pending interval work before parameter edit must have accumulated negative collision work, got ${app.getAccumulatedStepWork()}`);

  // 4. Mid-interval parameter edit: user changes restitution to 0.6
  bounceInput.value = '0.6';
  bounceInput.oninput();

  // Assert pending interval work is cleared to 0
  assert.equal(app.getAccumulatedStepWork(), 0, 'accumulatedStepWork must be cleared to 0 on parameter edit');

  // Immediate audit reports zero error anchored to the new baseline (3.75 J)
  const tracker = app.getTracker();
  const auditImmediate = tracker.audit(app.getScene());
  assert.equal(Math.abs(auditImmediate.balanceError) < 1e-6, true, 'Immediate balance error must be zero');
  assert(Math.abs(auditImmediate.balance - 3.75) < 0.1, `Immediate balance must be ~3.75 J, got ${auditImmediate.balance}`);

  // 5. Advance 12 more steps (bringing stepCount to 264, which is a multiple of 24)
  for (let i = 0; i < 12; i++) {
    app.advance();
  }

  // 6. Assert balance remains 3.75 J and zero false drift is recorded at the sampling boundary
  const auditAt264 = tracker.audit(app.getScene());
  assert(Math.abs(auditAt264.balance - 3.75) < 0.1, `Balance after sampling boundary must remain ~3.75 J, got ${auditAt264.balance}`);
  assert.equal(auditAt264.workEnergyTheoremHolds, true, 'Work-energy theorem must hold without false drift');
  assert(auditAt264.relativeDrift < 0.05, `Relative drift must not report false 300% drift, got ${auditAt264.relativeDrift * 100}%`);
});

test('RealityApp integration: HUD audit includes pending interval work mid-interval asserting correct values at step 252 without waiting for sampling boundary', () => {
  const elements = new Map();
  function getOrCreate(id, initialProps = {}) {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        value: initialProps.value || '',
        textContent: '',
        checked: true,
        disabled: false,
        classList: {
          add() {},
          remove() {},
          toggle() {}
        },
        onclick: null,
        onchange: null,
        oninput: null
      });
    }
    return elements.get(id);
  }

  const mockDoc = {
    getElementById: id => getOrCreate(id)
  };

  const presetSelect = getOrCreate('preset', { value: 'pendulum' });
  const bounceInput = getOrCreate('bounce', { value: '1.0' });
  const dissEl = getOrCreate('we-diss');
  const balEl = getOrCreate('we-bal');
  const driftEl = getOrCreate('we-drift');
  const stepBtn = getOrCreate('step');
  const playBtn = getOrCreate('play');

  getOrCreate('bval');
  getOrCreate('gravity', { value: '9.8' });
  getOrCreate('gval');
  getOrCreate('attraction', { value: '0' });
  getOrCreate('aval');
  getOrCreate('sweep-param', { value: 'gravity' });
  getOrCreate('sweep-min', { value: '0' });
  getOrCreate('sweep-max', { value: '20' });
  getOrCreate('sweep-samples', { value: '10' });

  const app = RealityApp.initApp(mockDoc);
  assert(app !== null, 'initApp must initialize');

  // 1. Select Collision preset
  presetSelect.value = 'collision';
  presetSelect.onchange();

  // 2. Set restitution to 0.5
  bounceInput.value = '0.5';
  bounceInput.oninput();

  // 3. Invoke Step button 252 times (pausing execution at step 252 between sampling boundaries)
  for (let i = 0; i < 252; i++) {
    stepBtn.onclick();
  }

  // 4. Assert HUD readouts at step 252 reflect pending dissipated work (-11.25 J), correct balance (15.00 J), and 0.00% drift
  assert.equal(dissEl.textContent, '-11.25 J', `Dissipated readout must include pending work (-11.25 J), got ${dissEl.textContent}`);
  assert.equal(balEl.textContent, '15.00 J', `Balance readout must be 15.00 J, got ${balEl.textContent}`);
  assert.equal(driftEl.textContent, '0.00%', `Drift readout must be 0.00%, got ${driftEl.textContent}`);

  // 5. Advance 12 more steps through the step 264 sampling boundary
  for (let i = 0; i < 12; i++) {
    stepBtn.onclick();
  }

  // 6. Assert HUD readouts at step 264 do NOT double-count work: still -11.25 J dissipated, 15.00 J balance, 0.00% drift
  assert.equal(dissEl.textContent, '-11.25 J', `Dissipated readout at sampling boundary must remain -11.25 J without double counting, got ${dissEl.textContent}`);
  assert.equal(balEl.textContent, '15.00 J', `Balance readout at sampling boundary must remain 15.00 J, got ${balEl.textContent}`);
  assert.equal(driftEl.textContent, '0.00%', `Drift readout at sampling boundary must remain 0.00%, got ${driftEl.textContent}`);
});

function createMockRealityAppDoc() {
  const elements = new Map();
  function getOrCreate(id, initialProps = {}) {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        value: '',
        textContent: '',
        checked: true,
        disabled: false,
        ...initialProps,
        classList: { add() {}, remove() {}, toggle() {} },
        replaceChildren(...nodes) { this.children = nodes; this.textContent = nodes.map(n => n.textContent || '').join('\n'); },
        onclick: null,
        onchange: null,
        oninput: null
      });
    }
    return elements.get(id);
  }
  const mockDoc = {
    getElementById: id => getOrCreate(id),
    createElement: tag => ({ tag, textContent: '' })
  };
  getOrCreate('preset', { value: 'pendulum' });
  getOrCreate('integrator', { value: 'semi-implicit' });
  getOrCreate('integrator-status');
  getOrCreate('bounce', { value: '1.0' });
  getOrCreate('gravity', { value: '9.8' });
  getOrCreate('attraction', { value: '0' });
  getOrCreate('sweep-param', { value: 'gravity' });
  getOrCreate('sweep-min', { value: '0' });
  getOrCreate('sweep-max', { value: '20' });
  getOrCreate('sweep-samples', { value: '10' });
  getOrCreate('we-diss');
  getOrCreate('we-bal');
  getOrCreate('we-drift');
  getOrCreate('step');
  getOrCreate('play');
  getOrCreate('run-contacts-diag');
  getOrCreate('contacts-diag-status');
  return { mockDoc, getOrCreate };
}

test('AUD-PR37-001 / ARB-PR37-006 falsification: #run-contacts-diag uses anisotropic I_body, q, omega, m, and plane offset', () => {
  const { mockDoc, getOrCreate } = createMockRealityAppDoc();
  const app = RealityApp.initApp(mockDoc);
  assert(app !== null);
  getOrCreate('run-contacts-diag').onclick();
  const status = getOrCreate('contacts-diag-status').textContent;
  assert(status.includes('OK'), `Contacts/rotation diagnostic must report OK, got: ${status}`);
  assert(status.includes('aniso=true'), `Diagnostic must explicitly confirm anisotropic |omega x L| > 0.5 precession (got: ${status})`);
  assert(status.includes('contacts=4'), `Box resting at y=0.49 on offset:0 plane must detect 4 corner contacts (got: ${status})`);
});

test('ARB-PR37-001 falsification: stepWithSelectedIntegrator must NOT reverse outward-moving bodies at walls or fabricate dissWork', () => {
  const { mockDoc, getOrCreate } = createMockRealityAppDoc();
  const app = RealityApp.initApp(mockDoc);
  const integratorSelect = getOrCreate('integrator');
  integratorSelect.value = 'yoshida4';
  integratorSelect.onchange();

  const cases = [
    { name: 'left wall moving right', body: { id: 'b', x: 0.05, y: 4, vx: 1.0, vy: 0, m: 1, r: 0.2, fixed: false }, check: b => b.vx > 0 && b.x >= 0.2 },
    { name: 'right wall moving left', body: { id: 'b', x: 11.95, y: 4, vx: -1.0, vy: 0, m: 1, r: 0.2, fixed: false }, check: b => b.vx < 0 && b.x <= 11.8 },
    { name: 'top wall moving down', body: { id: 'b', x: 6, y: 0.05, vx: 0, vy: 1.0, m: 1, r: 0.2, fixed: false }, check: b => b.vy > 0 && b.y >= 0.2 },
    { name: 'bottom wall moving up', body: { id: 'b', x: 6, y: 7.95, vx: 0, vy: -1.0, m: 1, r: 0.2, fixed: false }, check: b => b.vy < 0 && b.y <= 7.8 }
  ];

  for (const tc of cases) {
    app.resetScene({ gravity: 0, G: 0, bounce: 0.5, wall: true, bodies: [tc.body], springs: [] });
    app.advance();
    const b = app.getScene().bodies[0];
    assert(tc.check(b), `${tc.name}: outward-moving body must be clamped without reversing velocity (got x=${b.x}, y=${b.y}, vx=${b.vx}, vy=${b.vy})`);
    assert.equal(app.getAccumulatedStepWork(), 0, `${tc.name}: outward-moving body must NOT fabricate wall dissWork (got ${app.getAccumulatedStepWork()})`);
  }
});

test('ARB-PR37-002 / AUD-PR37-005 falsification: orbit preset conserves Plummer-softened energy under verlet, yoshida4, and rk4', () => {
  const RealityCore = require('./core.js');
  for (const method of ['verlet', 'yoshida4', 'rk4']) {
    const { mockDoc, getOrCreate } = createMockRealityAppDoc();
    const app = RealityApp.initApp(mockDoc);
    getOrCreate('preset').value = 'orbit';
    getOrCreate('preset').onchange();
    getOrCreate('integrator').value = method;
    getOrCreate('integrator').onchange();
    const e0 = RealityCore.energy(app.getScene()).total;
    for (let i = 0; i < 240; i++) app.advance();
    const e1 = RealityCore.energy(app.getScene()).total;
    const relDrift = Math.abs(e1 - e0) / Math.abs(e0);
    assert(relDrift < 1e-4, `orbit preset under ${method} must conserve Plummer-softened energy (< 1e-4 drift), got ${relDrift.toExponential(3)} (e0=${e0}, e1=${e1})`);
  }
});

test('ARB-PR37-003 falsification: damped spring preset under verlet and yoshida4 matches quasi-implicit dissWork', () => {
  for (const method of ['verlet', 'yoshida4']) {
    const { mockDoc, getOrCreate } = createMockRealityAppDoc();
    const app = RealityApp.initApp(mockDoc);
    app.resetScene({
      gravity: 3,
      G: 0,
      bounce: 0.75,
      wall: true,
      bodies: [
        { id: 'anchor', x: 6, y: 1, vx: 0, vy: 0, m: 1, r: 0.16, fixed: true },
        { id: 'mass', x: 7, y: 5, vx: 0, vy: -3, m: 1, r: 0.23, fixed: false }
      ],
      springs: [{ a: 'anchor', b: 'mass', length: 2.5, k: 25, damping: 12 }]
    });
    getOrCreate('integrator').value = method;
    getOrCreate('integrator').onchange();
    for (let i = 0; i < 240; i++) app.advance();
    const audit = app.getTracker().audit(app.getScene(), app.getAccumulatedStepWork());
    assert(
      audit.relativeDrift < 1e-2,
      `high-damping spring under ${method} must track quasi-implicit dissWork (< 1%), got ${(audit.relativeDrift * 100).toFixed(4)}%`
    );
  }
});

test('ARB-PR37-R2-001 falsification: damped-spring work-energy balance holds for substeps=1 (Case A) and substeps>1 (Case B) across verlet, yoshida4, and rk4', () => {
  const RealityCore = require('./core.js');

  // Case A (substeps=1): fixed anchor + m=1, k=0, damping=20, v0=1, h=1/240 (1 step and 240 steps)
  for (const method of ['verlet', 'yoshida4', 'rk4']) {
    const tol = method === 'verlet' ? 1e-3 : 1e-2;
    for (const steps of [1, 240]) {
      const { mockDoc, getOrCreate } = createMockRealityAppDoc();
      const app = RealityApp.initApp(mockDoc);
      app.resetScene({
        gravity: 0, G: 0, bounce: 1, wall: false,
        bodies: [
          { id: 'anchor', x: 5, y: 4, vx: 0, vy: 0, m: 1, r: 0.1, fixed: true },
          { id: 'mass', x: 7, y: 4, vx: 1, vy: 0, m: 1, r: 0.1, fixed: false }
        ],
        springs: [{ a: 'anchor', b: 'mass', length: 2, k: 0, damping: 20 }]
      });
      getOrCreate('integrator').value = method;
      getOrCreate('integrator').onchange();
      const e0 = RealityCore.energy(app.getScene()).total;
      for (let i = 0; i < steps; i++) app.advance();
      const audit = app.getTracker().audit(app.getScene(), app.getAccumulatedStepWork());
      assert(
        audit.relativeDrift < tol,
        `Case A (${method}, ${steps} steps): drift ${audit.relativeDrift.toExponential(3)} exceeds ${tol} (E0=${e0}, balance=${audit.balance}, diss=${audit.totalWorkDissipated})`
      );
    }
  }

  // Case B (substeps>1): two free bodies m=0.01 at x=5,7 with vx=+0.5,-0.5, k=0, damping=20, h=1/240
  for (const method of ['verlet', 'yoshida4', 'rk4']) {
    const { mockDoc, getOrCreate } = createMockRealityAppDoc();
    const app = RealityApp.initApp(mockDoc);
    app.resetScene({
      gravity: 0, G: 0, bounce: 1, wall: false,
      bodies: [
        { id: 'a', x: 5, y: 4, vx: 0.5, vy: 0, m: 0.01, r: 0.1, fixed: false },
        { id: 'b', x: 7, y: 4, vx: -0.5, vy: 0, m: 0.01, r: 0.1, fixed: false }
      ],
      springs: [{ a: 'a', b: 'b', length: 2, k: 0, damping: 20 }]
    });
    getOrCreate('integrator').value = method;
    getOrCreate('integrator').onchange();
    app.advance();
    const audit = app.getTracker().audit(app.getScene(), app.getAccumulatedStepWork());
    assert(
      audit.relativeDrift < 1e-2,
      `Case B (${method}, substeps>1): drift ${audit.relativeDrift.toExponential(3)} exceeds 1e-2 (balance=${audit.balance}, diss=${audit.totalWorkDissipated})`
    );
  }
});

test('ARB-MAIN-01360490-001 / ARB-MAIN-01360490-002: WorkEnergyTracker rejects invalid tolerance and non-finite/overflowing audit pendingWork', () => {
  const scene = RealityCore.preset('pendulum');
  assert.doesNotThrow(() => RealityGhost.createWorkEnergyTracker(scene, {}));
  assert.doesNotThrow(() => RealityGhost.createWorkEnergyTracker(scene, { tolerance: undefined }));

  for (const badTol of [0, -1, -1e-6, NaN, Infinity, -Infinity, '1e-4', null]) {
    assert.throws(
      () => RealityGhost.createWorkEnergyTracker(scene, { tolerance: badTol }),
      /tolerance/i,
      `Must reject invalid tolerance=${String(badTol)}`
    );
  }

  const tracker = RealityGhost.createWorkEnergyTracker(scene, { tolerance: 1e-4 });
  assert.doesNotThrow(() => tracker.audit(scene));
  assert.doesNotThrow(() => tracker.audit(scene, undefined));

  for (const badWork of [NaN, Infinity, -Infinity, null, '0']) {
    assert.throws(
      () => tracker.audit(scene, badWork),
      /pendingWork/i,
      `Must reject non-finite pendingWork=${String(badWork)}`
    );
  }

  tracker.record(scene, 0.1, 1e308);
  assert.throws(
    () => tracker.audit(scene, 1e308),
    /overflow/i,
    'Must reject accumulatedWork + pendingWork overflow'
  );
});

test('ARB-PR76-001 / ARB-PR76-002: computeSceneEnergy rejects NaN/non-finite body fields and audit rejects overflow balance/drift', () => {
  const base = () => RealityCore.preset('collision');
  const tracker = RealityGhost.createWorkEnergyTracker(base());

  for (const [label, mutate] of [
    ['NaN vx', s => { s.bodies[0].vx = NaN; }],
    ['Infinity vy', s => { s.bodies[0].vy = Infinity; }],
    ['NaN x', s => { s.bodies[0].x = NaN; }],
    ['Infinity y', s => { s.bodies[0].y = -Infinity; }],
    ['NaN m', s => { s.bodies[0].m = NaN; }],
    ['negative m', s => { s.bodies[0].m = -1; }]
  ]) {
    const bad = base();
    mutate(bad);
    assert.throws(() => RealityGhost.computeSceneEnergy(bad), /energy input/i, `computeSceneEnergy must reject ${label}`);
    assert.throws(() => tracker.audit(bad), /energy input/i, `audit must reject ${label}`);
  }

  const undefVel = base();
  delete undefVel.bodies[0].vx;
  delete undefVel.bodies[0].vy;
  assert.doesNotThrow(() => RealityGhost.computeSceneEnergy(undefVel), 'undefined vx/vy default to 0');

  const balTracker = RealityGhost.createWorkEnergyTracker(base());
  balTracker.record(base(), 0.1, -1e308);
  const hugeE = base();
  hugeE.bodies[0].m = 2;
  hugeE.bodies[0].vx = 1e154;
  assert.throws(() => balTracker.audit(hugeE), /balance|drift|non-finite/i, 'audit must reject overflowing balance');

  const overflowE = base();
  overflowE.bodies[0].vx = 1e200;
  assert.throws(() => tracker.audit(overflowE), /non-finite energy/i, 'audit must reject overflowing currentEnergy');
});

