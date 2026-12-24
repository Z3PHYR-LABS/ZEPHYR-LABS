'use strict';

/**
 * Mutation verification harness for DimensionStory:
 * Introduces targeted mathematical mutations into core story & camera logic and
 * verifies that the test suite detects and kills every mutant.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const SOURCE_PATH = path.join(__dirname, '../dimension/story.js');
const originalSource = fs.readFileSync(SOURCE_PATH, 'utf8');

const mutants = [
  {
    name: 'Mutant 1: Disable shortest-arc yaw angular delta (naive delta without modulo)',
    mutate: (src) => src.replace(
      'let delta = (toAngle - fromAngle) % TWO_PI;',
      'let delta = (toAngle - fromAngle); return delta;'
    )
  },
  {
    name: 'Mutant 2: Corrupt positive yaw wrap-around correction in shortestAngleDelta',
    mutate: (src) => src.replace(
      'if (delta > Math.PI) delta -= TWO_PI;',
      'if (delta > Math.PI) delta += TWO_PI;'
    )
  },
  {
    name: 'Mutant 3: Disable pitch singularity clamping in sampleCamera',
    mutate: (src) => src.replace(
      'pitch = Math.max(-1.45, Math.min(1.45, chA.camera.pitch + (chB.camera.pitch - chA.camera.pitch) * cu));',
      'pitch = chA.camera.pitch + (chB.camera.pitch - chA.camera.pitch) * cu;'
    )
  },
  {
    name: 'Mutant 4: Invert limiting half-angle in computeFramingDistance (max instead of min)',
    mutate: (src) => src.replace(
      'const limitingAngle = Math.max(1e-4, Math.min(halfV, halfH));',
      'const limitingAngle = Math.max(1e-4, Math.max(halfV, halfH));'
    )
  },
  {
    name: 'Mutant 5: Invert responsive bounding distance framing (multiplication instead of division)',
    mutate: (src) => src.replace(
      'const requiredDistance = (focalRadius * 1.15) / Math.sin(limitingAngle);',
      'const requiredDistance = (focalRadius * 1.15) * Math.sin(limitingAngle);'
    )
  },
  {
    name: 'Mutant 6: Disable WCAG 2.1 SC 2.3.3 reducedMotion discrete stage snapping',
    mutate: (src) => src.replace(
      'if (reducedMotion) {',
      'if (false && reducedMotion) {'
    )
  },
  {
    name: 'Mutant 7: Disable stored XSS angle bracket detection',
    mutate: (src) => src.replace(
      'if (/[<>]/.test(trimmed)) {',
      'if (false && /[<>]/.test(trimmed)) {'
    )
  },
  {
    name: 'Mutant 8: Disable chapter monotonic progress validation',
    mutate: (src) => src.replace(
      'if (ch.progress < prevProgress) {',
      'if (false && ch.progress < prevProgress) {'
    )
  },
  {
    name: 'Mutant 9: Disable start chapter at progress 0.0 validation',
    mutate: (src) => src.replace(
      'if (story.chapters[0].progress > 0.001) {',
      'if (false && story.chapters[0].progress > 0.001) {'
    )
  },
  {
    name: 'Mutant 10: Invert export story-overlay margin-top from -100vh to -240vh',
    mutate: (src) => src.replace(
      'margin-top:-100vh;',
      'margin-top:-240vh;'
    )
  },
  {
    name: 'Mutant 11: Disable HTML entity escaping in buildStoryOverlay',
    mutate: (src) => src.replace(
      'const title = escapeHTML(ch.title);',
      'const title = ch.title;'
    )
  },
  {
    name: 'Mutant 12: Disable responsive far clipping plane expansion in computeFramingDistance',
    mutate: (src) => src.replace(
      'const far = Math.max(baseFar, (effectiveDistance + focalRadius) * 2.0);',
      'const far = 100.0;'
    )
  }
];

let killedCount = 0;
console.log('--- Dimension Story Mutation Verification ---');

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
      execSync('node dimension/story.test.cjs', { stdio: 'pipe' });
      // If tests pass on mutated code, mutant survived (bad!)
      console.error(`  ✗ [Mutant ${idx + 1}] SURVIVED: ${mutant.name}`);
      process.exitCode = 1;
    } catch {
      // Test threw an error as expected: mutant was killed!
      killedCount++;
      console.log(`  ✓ [Mutant ${idx + 1}] KILLED: ${mutant.name}`);
    }
  }

  console.log(`\nMutation Results: ${killedCount}/${mutants.length} mutants killed (${((killedCount / mutants.length) * 100).toFixed(1)}%).`);
  if (killedCount !== mutants.length) {
    process.exitCode = 1;
  }
} finally {
  fs.writeFileSync(SOURCE_PATH, originalSource, 'utf8');
}
