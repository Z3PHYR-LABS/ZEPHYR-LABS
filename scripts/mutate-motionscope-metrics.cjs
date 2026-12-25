'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'motionscope/extension/metrics.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Disable percentile linear interpolation (return un-interpolated lo index)',
    find: 'const raw = valid[lo] + (valid[hi] - valid[lo]) * (index - lo);',
    replace: 'const raw = valid[lo];'
  },
  {
    name: 'Disable display cadence detection by hardcoding 60 Hz',
    find: 'bestCadence = cad;',
    replace: 'bestCadence = 60;'
  },
  {
    name: 'Disable hidden gap segregation between frames',
    find: 'const fullyCoveredByKnownGap = hiddenGaps.some(g => g.start <= prev.time + 20 && g.end >= f.time - 20);',
    replace: 'const fullyCoveredByKnownGap = false;'
  },
  {
    name: 'Disable formula injection protection in CSV export',
    find: "str = \"'\" + str;",
    replace: '// formula injection defense removed'
  },
  {
    name: 'Corrupt streaming NDJSON round-trip deserialization',
    find: "assembled = {\n    schemaVersion: metadata.schemaVersion || 1,",
    replace: "assembled = {\n    schemaVersion: 999,"
  },
  {
    name: 'Disable CLS session window reset at 5000ms threshold',
    find: 'if (e.time - last >= 1000 || e.time - windowStart >= 5000) {',
    replace: 'if (false) {'
  },
  {
    name: 'Corrupt LoAF and Long Task temporal overlap correlation window',
    find: 'if (overlapStart < overlapEnd) {',
    replace: 'if (false) {'
  },
  {
    name: 'Disable Variable Refresh Rate (VRR) detection heuristic',
    find: 'const isLikelyVRR = count >= 30 && avgDev > 0.16 && avgVariance > 1.0;',
    replace: 'const isLikelyVRR = false;'
  },
  {
    name: 'Disable overlapping hidden gap merge (SYS-057)',
    find: 'if (prevGap && g.start <= prevGap.end) {',
    replace: 'if (false) {'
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
      execSync('node --test motionscope/tests/metrics.test.js motionscope/tests/stage7a.test.js', { stdio: 'pipe' });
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
