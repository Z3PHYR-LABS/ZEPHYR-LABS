/**
 * Zephyr Reality — Ghost Overlays, Work-Energy & Parameter Sweeps Mutation Verification
 *
 * Verifies that the falsification test suite strictly kills physical, algorithmic,
 * and security mutations across `reality/ghost.js` and `reality/sweep.js`.
 *
 * License: MIT
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ghostFile = path.resolve(__dirname, '..', 'reality/ghost.js');
const sweepFile = path.resolve(__dirname, '..', 'reality/sweep.js');
const appFile = path.resolve(__dirname, '..', 'reality/app.js');

const originalGhost = fs.readFileSync(ghostFile, 'utf8');
const originalSweep = fs.readFileSync(sweepFile, 'utf8');
const originalApp = fs.readFileSync(appFile, 'utf8');

const mutations = [
  {
    target: 'ghost',
    name: 'Disable FIFO ring buffer eviction in GhostTrail',
    find: 'while (snapshots.length > maxGhosts) {\n        snapshots.shift();\n      }',
    replace: '/* evicted disabled */'
  },
  {
    target: 'ghost',
    name: 'Disable step interval capture check in GhostTrail',
    find: 'if (stepCount % interval !== 0) return false;',
    replace: 'if (false) return false;'
  },
  {
    target: 'ghost',
    name: 'Invert sign of viscous damping work dissipation (producing energy instead of dissipating)',
    find: 'workDamping -= dampingCoeff * relV * relV * subDt;',
    replace: 'workDamping += dampingCoeff * relV * relV * subDt;'
  },
  {
    target: 'ghost',
    name: 'Disable inelastic collision kinetic energy dissipation',
    find: 'const deltaK = -0.5 * ((1 - bounce * bounce) / sum) * rel * rel;',
    replace: 'const deltaK = 0;'
  },
  {
    target: 'ghost',
    name: 'Disable inelastic wall bounce energy dissipation',
    find: 'workInelasticWall -= 0.5 * b.m * vBefore * vBefore * (1 - bounce * bounce);',
    replace: '/* disabled wall dissipation */'
  },
  {
    target: 'ghost',
    name: 'Invert Work-Energy balance theorem (total + accumulatedWork instead of total - accumulatedWork)',
    find: 'const balance = energy.total - accumulatedWork;',
    replace: 'const balance = energy.total + accumulatedWork;'
  },
  {
    target: 'sweep',
    name: 'Disable sweep range min > max validation',
    find: 'if (min > max) {',
    replace: 'if (false) {'
  },
  {
    target: 'sweep',
    name: 'Bypass zero-crossings period calculation in analyzeTrajectory',
    find: 'if (zeroCrossings.length >= 2) {',
    replace: 'if (false) {'
  },
  {
    target: 'sweep',
    name: 'Corrupt zero-valued sweep bounds with fallback falsy coercion (Number(val) || fallback)',
    find: 'function parseBound(val, fallback) {\n    if (val === \'\' || val === null || val === undefined) return fallback;\n    const num = Number(val);\n    return isFiniteNumber(num) ? num : fallback;\n  }',
    replace: 'function parseBound(val, fallback) {\n    return Number(val) || fallback;\n  }'
  },
  {
    target: 'app',
    name: 'Reset work-energy tracker using initial scene instead of current scene on parameter edits',
    find: 'if (tracker) tracker.reset(curScene);',
    replace: 'if (tracker) tracker.reset(curInitial);'
  },
  {
    target: 'app',
    name: 'Bind static scene references instead of dynamic getter functions in initApp',
    find: 'bindParameterInputs(\n    document,\n    () => scene,\n    () => initial,\n    () => workEnergyTracker,\n    () => { accumulatedStepWork = 0; }\n  );',
    replace: 'bindParameterInputs(document, scene, initial, workEnergyTracker);'
  },
  {
    target: 'app',
    name: 'Retain pending interval work upon tracker rebase in initApp',
    find: '() => { accumulatedStepWork = 0; }',
    replace: '() => { /* do not clear accumulatedStepWork */ }'
  },
  {
    target: 'app',
    name: 'Omit accumulatedStepWork in live HUD audit in draw()',
    find: 'const audit = workEnergyTracker.audit(scene, accumulatedStepWork);',
    replace: 'const audit = workEnergyTracker.audit(scene);'
  }
];

let killedCount = 0;

try {
  for (const m of mutations) {
    const file = m.target === 'ghost' ? ghostFile : (m.target === 'sweep' ? sweepFile : appFile);
    const original = m.target === 'ghost' ? originalGhost : (m.target === 'sweep' ? originalSweep : originalApp);

    if (!original.includes(m.find)) {
      throw new Error(`Target snippet not found for mutation: "${m.name}" in ${m.target}`);
    }

    const mutated = original.replace(m.find, m.replace);
    fs.writeFileSync(file, mutated, 'utf8');

    let failed = false;
    try {
      execSync('node reality/ghost.test.cjs', { stdio: 'pipe' });
    } catch {
      failed = true;
    }

    if (!failed) {
      throw new Error(`MUTATION SURVIVED: "${m.name}" in ${m.target}`);
    } else {
      console.log(`PASS: Mutation killed: ${m.name}`);
      killedCount++;
    }

    // Restore immediately after test
    fs.writeFileSync(file, original, 'utf8');
  }
} finally {
  // Always restore originals
  fs.writeFileSync(ghostFile, originalGhost, 'utf8');
  fs.writeFileSync(sweepFile, originalSweep, 'utf8');
  fs.writeFileSync(appFile, originalApp, 'utf8');
}

console.log(`All ${killedCount}/${mutations.length} mutations killed successfully.`);
