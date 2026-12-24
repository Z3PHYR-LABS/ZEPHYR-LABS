'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'reality/rotation.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Corrupt Yoshida w1 weight',
    find: 'const YOSHIDA_W1 = 1.0 / (2.0 - Math.cbrt(2.0));',
    replace: 'const YOSHIDA_W1 = 1.0;'
  },
  {
    name: 'Corrupt Lie-group exponential map vector scaling',
    find: 'const s = Math.sin(theta) / theta;',
    replace: 'const s = 1.0;'
  },
  {
    name: 'Corrupt Lie-group exponential map scalar component',
    find: 'return [v[0] * s, v[1] * s, v[2] * s, Math.cos(theta)];',
    replace: 'return [v[0] * s, v[1] * s, v[2] * s, 1.0];'
  },
  {
    name: 'Bypass rigid-body triangle inequality',
    find: 'if (Ix + Iy < Iz - EPSILON || Ix + Iz < Iy - EPSILON || Iy + Iz < Ix - EPSILON) {',
    replace: 'if (false) {'
  },
  {
    name: 'Bypass Sylvester positive-definiteness determinant guard',
    find: 'if (det3 <= 0 || (det3 / detScale) <= 1e-12) {',
    replace: 'if (false) {'
  },
  {
    name: 'Bypass Sylvester subminor 2x2 check',
    find: 'if (det2 <= 0) {',
    replace: 'if (false && det2 <= 0) {'
  },
  {
    name: 'Corrupt parallel axis theorem Steiner offset',
    find: 'mass * (d2 - x * x)',
    replace: 'mass * d2'
  },
  {
    name: 'Bypass maximum angular speed guard',
    find: 'if (speed0 > MAX_ANGULAR_SPEED) {',
    replace: 'if (false && speed0 > MAX_ANGULAR_SPEED) {'
  },
  {
    name: 'Corrupt RK4 stage time propagation',
    find: 'const k2 = evalDeriv(q2, L2, t + 0.5 * dt);',
    replace: 'const k2 = evalDeriv(q2, L2, 0);'
  },
  {
    name: 'Corrupt damped order selection in resolveMethodAndOrder',
    find: `} else if (dampingPresent) {
      // Symplectic splitting with explicit damping drops to 1st order
      order = 1;`,
    replace: `} else if (dampingPresent) {
      order = 4;`
  },
  {
    name: 'Bypass damping stiffness in substep stability calculation',
    find: 'if (lambdaDamp > maxRate) maxRate = lambdaDamp;',
    replace: 'if (false) maxRate = lambdaDamp;'
  },
  {
    name: 'Truncate Lie-group midpoint solve convergence tolerance',
    find: 'const MIDPOINT_TOLERANCE = 1e-12;',
    replace: 'const MIDPOINT_TOLERANCE = 1e-2;'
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
      execSync('node reality/rotation.test.cjs', { stdio: 'pipe' });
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
