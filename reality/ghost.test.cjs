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
