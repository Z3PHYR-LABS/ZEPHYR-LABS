'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'reality/integrators.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Corrupt Yoshida w1 weight',
    find: 'const YOSHIDA_W1 = 1 / (2 - Math.cbrt(2));',
    replace: 'const YOSHIDA_W1 = 1.0;'
  },
  {
    name: 'Corrupt Verlet half-step coefficient',
    find: 'applyKickWithWork(state, accOpts, 0.5 * dt, trackDamping, outMetrics);',
    replace: 'applyKickWithWork(state, accOpts, 0.4 * dt, trackDamping, outMetrics);'
  },
  {
    name: 'Corrupt RK4 stage 2 coefficient',
    find: '0.5 * dt * k1_p[i][0]',
    replace: '0.3 * dt * k1_p[i][0]'
  },
  {
    name: 'Disable finite guard on position/velocity',
    find: 'if (!b || !isFiniteVec3(b.p) || !isFiniteVec3(b.v) || !isFiniteNumber(b.m) || b.m <= 0) {',
    replace: 'if (!b) {'
  },
  {
    name: 'Corrupt step-halving order divisor for order 4',
    find: 'const divisor = Math.pow(2, order) - 1;',
    replace: 'const divisor = Math.pow(2, order);'
  },
  {
    name: 'Disable Courant stability guard',
    find: 'if (rate > limit) {',
    replace: 'if (false) {'
  },
  {
    name: 'Corrupt damped order selection',
    find: '} else if (dampingPresent) {\n      order = 1;',
    replace: '} else if (dampingPresent) {\n      order = 4;'
  }
];

let killedCount = 0;

for (const m of mutations) {
  try {
    if (!originalCode.includes(m.find)) {
      throw new Error(`Target snippet not found for mutation: ${m.name}`);
    }
    const mutated = originalCode.replace(m.find, m.replace);
    fs.writeFileSync(targetFile, mutated, 'utf8');

    let testFailed = false;
    try {
      execSync('node reality/integrators.test.cjs', { stdio: 'pipe' });
    } catch {
      testFailed = true;
    }

    if (!testFailed) {
      throw new Error(`MUTATION SURVIVED: ${m.name}`);
    } else {
      console.log(`PASS: Mutation killed: ${m.name}`);
      killedCount++;
    }
  } finally {
    fs.writeFileSync(targetFile, originalCode, 'utf8');
  }
}

console.log(`All ${killedCount}/${mutations.length} mutations killed successfully.`);
