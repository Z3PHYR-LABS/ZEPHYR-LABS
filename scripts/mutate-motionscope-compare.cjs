'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'motionscope/compare.cjs');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Disable display cadence mismatch detection by hardcoding false',
    find: 'const cadenceMismatch = Boolean(cadA && cadB && cadA !== cadB);',
    replace: 'const cadenceMismatch = false;'
  },
  {
    name: 'Corrupt deltaFps calculation by reversing sign',
    find: 'fps: summaryA.fps != null && summaryB.fps != null ? round(summaryB.fps - summaryA.fps, 1) : null,',
    replace: 'fps: summaryA.fps != null && summaryB.fps != null ? round(summaryA.fps - summaryB.fps, 1) : null,'
  },
  {
    name: 'Disable Formula Injection sanitization in comparative CSV export',
    find: "str = \"'\" + str;",
    replace: '// removed formula injection defense'
  },
  {
    name: 'Corrupt nearest-frame search by always returning index 0',
    find: 'return dist1 <= dist2 ? idx1 : idx2;',
    replace: 'return 0;'
  },
  {
    name: 'Disable overhead calculation by corrupting avgFrameOverheadMs',
    find: 'const avgFrameOverheadMs = sampleCount > 0 ? round(instrumentationMs / sampleCount, 3) : 0;',
    replace: 'const avgFrameOverheadMs = 999.0;'
  },
  {
    name: 'Corrupt delta frame status classification by marking improvements as regression',
    find: "} else if (deltaDt < -3.0 && isSlowA) {\n        status = 'improvement';",
    replace: "} else if (deltaDt < -3.0 && isSlowA) {\n        status = 'regression';"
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
      execSync('node motionscope/tests/compare.test.cjs', {
        stdio: 'pipe',
        cwd: path.resolve(__dirname, '..')
      });
    } catch {
      testFailed = true;
    }

    if (!testFailed) {
      console.error(`SURVIVED MUTATION: ${m.name}`);
      process.exitCode = 1;
    } else {
      killedCount++;
    }
  } finally {
    fs.writeFileSync(targetFile, originalCode, 'utf8');
  }
}

console.log(`MotionScope Compare Mutations: ${killedCount}/${mutations.length} killed`);
if (killedCount !== mutations.length) {
  process.exitCode = 1;
}
