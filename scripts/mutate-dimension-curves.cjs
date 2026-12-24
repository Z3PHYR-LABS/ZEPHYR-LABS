'use strict';

/**
 * Mutation verification harness for DimensionCurves:
 * Introduces targeted mathematical mutations into core/curves logic and
 * verifies that the test suite detects and kills every mutant.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const SOURCE_PATH = path.join(__dirname, '../dimension/curves.js');
const originalSource = fs.readFileSync(SOURCE_PATH, 'utf8');

const mutants = [
  {
    name: 'Mutant 1: Disable shortest-path antipodal alignment in SLERP',
    mutate: (src) => src.replace(
      '// Shortest-path antipodal alignment: if dot < 0, negate q1 to interpolate acute angle <= 180°\n    if (shortestPath && cosTheta < 0) {',
      '// Shortest-path antipodal alignment\n    if (false && cosTheta < 0) {'
    )
  },
  {
    name: 'Mutant 2: Disable NLERP numerical stability fallback near colinearity',
    mutate: (src) => src
      .replace('if (1 - Math.abs(cosTheta) < NLERP_THRESHOLD) {\n      return nlerp(n0, n1, t, false);\n    }', '// no fallback 1')
      .replace('if (sinTheta < EPSILON) {\n      return nlerp(n0, n1, t, false);\n    }', '// no fallback 2')
  },
  {
    name: 'Mutant 3: Corrupt cubic Hermite basis polynomial h00',
    mutate: (src) => src.replace(
      'h00: 2 * t3 - 3 * t2 + 1,',
      'h00: 3 * t3 - 2 * t2 + 1,'
    )
  },
  {
    name: 'Mutant 4: Disable clamped boundary derivative zero condition',
    mutate: (src) => src.replace(
      'if (segIdx === 0) {\n          m0 = [0, 0, 0];',
      'if (segIdx === 0) {\n          m0 = [1, 1, 1];'
    )
  },
  {
    name: 'Mutant 5: Corrupt Squad inner control point factor from 0.25 to 0.5',
    mutate: (src) => src.replace(
      '-(logPrev[1] + logNext[1]) * 0.25,',
      '-(logPrev[1] + logNext[1]) * 0.50,'
    )
  },
  {
    name: 'Mutant 6: Disable centripetal knot parameterization in Catmull-Rom (force alpha = 0)',
    mutate: (src) => src.replace(
      'if (alpha === 0) {',
      'if (true) {'
    )
  },
  {
    name: 'Mutant 7: Corrupt quaternion multiplication Hamilton cross term',
    mutate: (src) => src.replace(
      'aw * bx + ax * bw + ay * bz - az * by,',
      'aw * bx + ax * bw - ay * bz - az * by,'
    )
  },
  {
    name: 'Mutant 8: Corrupt Euler shader matrix element in toEuler',
    mutate: (src) => src.replace(
      'rx = Math.atan2(2 * (y * z + x * w), 1 - 2 * (x * x + y * y));',
      'rx = Math.atan2(-2 * (y * z + x * w), 1 - 2 * (x * x + y * y));'
    )
  },
  {
    name: 'Mutant 9: Force shortest-path flip in Squad inner slerpQ',
    mutate: (src) => src.replace(
      'const slerpQ = slerp(alignedA0, alignedB1, t, false);',
      'const slerpQ = slerp(alignedA0, alignedB1, t, true);'
    )
  }
];

let killedCount = 0;
console.log('--- Dimension Curves Mutation Verification ---');

try {
  for (const [idx, mutant] of mutants.entries()) {
    const mutated = mutant.mutate(originalSource);
    if (mutated === originalSource) {
      console.error(`  ✗ [Mutant ${idx + 1}] FAILED TO APPLY MUTATION: pattern not found!`);
      process.exitCode = 1;
      continue;
    }

    fs.writeFileSync(SOURCE_PATH, mutated, 'utf8');

    try {
      execSync('node dimension/curves.test.cjs', { stdio: 'pipe' });
      // If tests pass on mutated code, mutant survived (bad!)
      console.error(`  ✗ [Mutant ${idx + 1}] SURVIVED: ${mutant.name}`);
      process.exitCode = 1;
    } catch {
      // Tests failed on mutated code, mutant was killed (good!)
      killedCount++;
      console.log(`  ✓ [Mutant ${idx + 1}] KILLED: ${mutant.name}`);
    }
  }
} finally {
  // Always restore original unmutated source
  fs.writeFileSync(SOURCE_PATH, originalSource, 'utf8');
}

if (killedCount === mutants.length) {
  console.log(`\nAll ${killedCount}/${mutants.length} mutants successfully killed!`);
} else {
  console.error(`\nFailed: only ${killedCount}/${mutants.length} mutants were killed.`);
  process.exitCode = 1;
}
