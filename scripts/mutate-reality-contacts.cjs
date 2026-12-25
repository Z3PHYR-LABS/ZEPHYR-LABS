'use strict';

const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'reality/contacts.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Bypass unilateral contact normal constraint clamping (allow sticky negative impulse)',
    find: 'c.accumNormal = Math.max(0, oldN + deltaLambdaN);',
    replace: 'c.accumNormal = oldN + deltaLambdaN;'
  },
  {
    name: 'Bypass restitution threshold (causes resting chatter / energy inflation)',
    find: 'if (vN < -restitutionThreshold) {',
    replace: 'if (false && vN < -restitutionThreshold) {'
  },
  {
    name: 'Bypass Coulomb friction cone bound',
    find: 'const maxFriction = c.friction * c.accumNormal;',
    replace: 'const maxFriction = 100000.0;'
  },
  {
    name: 'Corrupt effective mass inverse calculation',
    find: 'return K > EPSILON ? 1.0 / K : 0;',
    replace: 'return K > EPSILON ? K : 0;'
  },
  {
    name: 'Invert sphere-sphere penetration depth',
    find: 'const penetration = minDist - dist;',
    replace: 'const penetration = dist - minDist;'
  },
  {
    name: 'Invert box-plane penetration depth',
    find: 'const penetration = -dist;',
    replace: 'const penetration = dist;'
  },
  {
    name: 'Corrupt distance joint constraint direction',
    find: 'j.u = curLen > EPSILON ? Vec3.scale(delta, 1.0 / curLen) : [1, 0, 0];',
    replace: 'j.u = [0, 1, 0];'
  },
  {
    name: 'Disable revolute joint angular locked axes torque',
    find: 'const tau = Vec3.add(\n              Vec3.scale(j.lockedAxes[0], deltaLambda0),\n              Vec3.scale(j.lockedAxes[1], deltaLambda1)\n            );',
    replace: 'const tau = [0, 0, 0];'
  },
  {
    name: 'Corrupt surface impulse torque cross product',
    find: 'const torque = Vec3.cross(r, J);',
    replace: 'const torque = [0, 0, 0];'
  },
  {
    name: 'Wipe body orientation to identity during kinematic integration',
    find: 'RealityRotation.stepVerlet(b, dt);',
    replace: 'b.q = [0, 0, 0, 1];'
  },
  {
    name: 'Corrupt edge-edge contact point by reverting to collinear fabricated lever arm',
    find: 'const point = Vec3.scale(Vec3.add(ptA, ptB), 0.5);',
    replace: 'const point = Vec3.add(bodyA.p, Vec3.scale(bestAxis, (hA[0] + hA[1] + hA[2]) * 0.3));'
  },
  {
    name: 'Prematurely apply warm-start impulse before completing multi-contact bias evaluation',
    find: 'c.accumTangent2 *= s;\n        }',
    replace: 'c.accumTangent2 *= s;\n        }\n        if (bB) applyImpulse(bB, Vec3.scale(n, c.accumNormal), c.rB);'
  },
  {
    name: 'Bypass timestep non-positive and non-finite validation in stepRigidScene',
    find: 'if (!isFiniteNumber(dt) || dt < 0 || dt > 0.1) {',
    replace: 'if (false && (!isFiniteNumber(dt) || dt < 0 || dt > 0.1)) {'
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
      execSync('node reality/contacts.test.cjs', { stdio: 'pipe' });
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

console.log(`\nAll ${killedCount}/${mutations.length} reality contacts mutations killed cleanly.`);
