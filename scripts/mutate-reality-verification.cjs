/**
 * Zephyr Reality — Physical Verification Laboratory Mutation Verification
 *
 * Verifies that the falsification test suite strictly kills physical, algorithmic,
 * and mathematical mutations across `reality/verification.js`.
 *
 * License: MIT
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const verificationFile = path.resolve(__dirname, '..', 'reality/verification.js');
const originalVerification = fs.readFileSync(verificationFile, 'utf8');

const mutations = [
  {
    name: 'Invert harmonic oscillator velocity sign in analytical solution',
    find: 'const v = -x0 * omega0 * Math.sin(omega0 * t) + v0 * Math.cos(omega0 * t);',
    replace: 'const v = x0 * omega0 * Math.sin(omega0 * t) + v0 * Math.cos(omega0 * t);'
  },
  {
    name: 'Disable exponential decay damping factor in dampedOscillator',
    find: 'const expDecay = Math.exp(-gamma * t);',
    replace: 'const expDecay = 1.0;'
  },
  {
    name: 'Corrupt terminal velocity formula in ballisticDrag (multiply instead of divide)',
    find: 'const vTerm = Math.sqrt((m * g) / kDrag);',
    replace: 'const vTerm = Math.sqrt((m * g) * kDrag);'
  },
  {
    name: 'Corrupt Arithmetic-Geometric Mean (AGM) geometric mean step in completeEllipticIntegralK',
    find: 'const bNext = Math.sqrt(a * b);',
    replace: 'const bNext = a * b;'
  },
  {
    name: 'Disable elliptic integral parameter domain validation',
    find: 'if (!isFiniteNum(m) || m < 0 || m >= 1.0) {',
    replace: 'if (false) {'
  },
  {
    name: 'Invert Euler rigid top precession frequency direction',
    find: 'const omegaP = ((I3 - I1) / I1) * omega3_0;',
    replace: 'const omegaP = ((I1 - I3) / I1) * omega3_0;'
  },
  {
    name: 'Invert restitution law sign in obliqueImpact impulse',
    find: 'const jn = (-(1.0 + e) * un) / (invM1 + invM2);',
    replace: 'const jn = (-(1.0 - e) * un) / (invM1 + invM2);'
  },
  {
    name: 'Corrupt inclined plane critical slip angle (asin instead of atan)',
    find: 'const criticalAngleRad = Math.atan(muS);',
    replace: 'const criticalAngleRad = Math.asin(muS);'
  },
  {
    name: 'Disable Baumgarte distance joint solving in double pendulum verification',
    find: 'RealityContacts.stepRigidScene(scene, subDt, { iterations: 25, baumgarte: beta });',
    replace: 'scene.bodies.forEach(b => { if (!b.fixed) b.p[1] -= 0.01; });'
  },
  {
    name: 'Invert harmonic oscillator tolerance pass check',
    find: 'const passed = (maxPosError <= tol.atol) &&\n                   (maxVelError <= (tol.vtol || 0.002)) &&\n                   (maxEnergyDrift <= tol.energyDriftMax);',
    replace: 'const passed = (maxPosError > tol.atol) && (maxEnergyDrift <= tol.energyDriftMax);'
  },
  {
    name: 'Disable revolute joint constraint solve in revolute joint verification',
    find: 'RealityContacts.stepRigidScene(scene, dt, { iterations: 20 });',
    replace: '/* disabled revolute joint solver */'
  },
  {
    name: 'Corrupt simple pendulum elliptic period formula factor (2 instead of 4)',
    find: 'const exactPeriod = 4.0 * Math.sqrt(length / g) * K;',
    replace: 'const exactPeriod = 2.0 * Math.sqrt(length / g) * K;'
  }
];

let killedCount = 0;

try {
  for (const m of mutations) {
    if (!originalVerification.includes(m.find)) {
      throw new Error(`Target snippet not found for mutation: "${m.name}"`);
    }

    const mutated = originalVerification.replace(m.find, m.replace);
    fs.writeFileSync(verificationFile, mutated, 'utf8');

    let failed = false;
    try {
      execSync('node --test reality/verification-lab.test.cjs', { stdio: 'pipe' });
    } catch {
      failed = true;
    }

    if (!failed) {
      throw new Error(`MUTATION SURVIVED: "${m.name}"`);
    } else {
      console.log(`PASS: Mutation killed: ${m.name}`);
      killedCount++;
    }

    // Restore immediately after test
    fs.writeFileSync(verificationFile, originalVerification, 'utf8');
  }
} finally {
  fs.writeFileSync(verificationFile, originalVerification, 'utf8');
}

console.log(`All ${killedCount}/${mutations.length} verification mutations killed successfully.`);
