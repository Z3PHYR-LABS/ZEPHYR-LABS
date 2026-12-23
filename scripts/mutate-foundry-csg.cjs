'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'foundry/csg.cjs');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Corrupt divergence theorem meshVolume divisor',
    find: 'return vol / 6;',
    replace: 'return vol / 5;'
  },
  {
    name: 'Corrupt n-gon cylinder analytic volume formula',
    find: 'const baseArea = (segments / 2) * r * r * Math.sin((2 * Math.PI) / segments);',
    replace: 'const baseArea = Math.PI * r * r;'
  },
  {
    name: 'Disable degenerate triangle check in auditManifold',
    find: 'if (len < 1e-12) {',
    replace: 'if (false && len < 1e-12) {'
  },
  {
    name: 'Disable finite vector component check in Vector3',
    find: 'if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {',
    replace: 'if (false) {'
  },
  {
    name: 'Disable job cancellation recording in CSGJobManager',
    find: 'this.cancelledJobs.add(jobId);',
    replace: '/* cancelledJobs.add(jobId) disabled */'
  },
  {
    name: 'Bypass watertight 2-manifold topological check in auditManifold',
    find: 'const watertight = [...edges.values()].every(([count, dir]) => count === 2 && dir === 0) && volume > 0;',
    replace: 'const watertight = true;'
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
      execSync('node foundry/csg.test.cjs', { stdio: 'pipe' });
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
