'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'foundry/fabrication.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Disable 3MF non-manifold edge check',
    find: 'nonManifoldEdges > 0',
    replace: 'false'
  },
  {
    name: 'Disable 3MF flipped triangle winding check',
    find: 'flippedEdges > 0',
    replace: 'false'
  },
  {
    name: 'Disable 3MF open boundary watertight check',
    find: 'openEdges > 0',
    replace: 'false'
  },
  {
    name: 'Disable 3MF degenerate triangle check',
    find: 'len <= 1e-9 || ka === kb || kb === kc || kc === ka',
    replace: 'false'
  },
  {
    name: 'Disable 3MF negative/zero signed volume rejection',
    find: 'objVolume <= 0',
    replace: 'false'
  },
  {
    name: 'Corrupt KiCad RF antenna keepout layer',
    find: 'RF_Antenna_Keepout',
    replace: 'RF_Disabled_NoKeepout'
  },
  {
    name: 'Corrupt caliper scale clamp calculation',
    find: 'Math.max(minScale, Math.min(maxScale, k))',
    replace: 'k'
  },
  {
    name: 'Disable OpenSCAD negative dimension rejection',
    find: '!isFiniteNumber(bw) || bw <= 0',
    replace: 'false'
  }
];

let killedCount = 0;

for (const m of mutations) {
  try {
    if (!originalCode.includes(m.find)) {
      throw new Error(`Target snippet not found for mutation: ${m.name}`);
    }
    const mutated = originalCode.replaceAll(m.find, m.replace);
    fs.writeFileSync(targetFile, mutated, 'utf8');

    let passed = false;
    try {
      execSync('node foundry/fabrication.test.cjs', { stdio: 'pipe' });
      passed = true;
    } catch {
      // Test failed as expected (mutant killed)
      killedCount++;
    }

    if (passed) {
      console.error(`SURVIVED: Mutation "${m.name}" was not detected by the test suite!`);
      process.exitCode = 1;
    } else {
      console.log(`KILLED: "${m.name}"`);
    }
  } finally {
    fs.writeFileSync(targetFile, originalCode, 'utf8');
  }
}

console.log(`\nFoundry Fabrication Mutation Score: ${killedCount}/${mutations.length} mutants killed.`);
if (killedCount !== mutations.length) {
  process.exitCode = 1;
}
