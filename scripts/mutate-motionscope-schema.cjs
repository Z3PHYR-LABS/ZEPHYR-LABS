'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'motionscope/schema.cjs');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Disable schemaVersion requirement check',
    find: 'if (report.schemaVersion !== SCHEMA_VERSION) {',
    replace: 'if (false && report.schemaVersion !== SCHEMA_VERSION) {'
  },
  {
    name: 'Disable max frames safety cap',
    find: 'if (report.frames.length > MAX_FRAMES) {',
    replace: 'if (false && report.frames.length > MAX_FRAMES) {'
  },
  {
    name: 'Disable monotonic frame timestamp verification',
    find: 'if (f.time < lastTime) {',
    replace: 'if (false && f.time < lastTime) {'
  },
  {
    name: 'Disable dangerous URL protocol rejection (XSS vector)',
    find: "if (/^(javascript|data|vbscript|file):/i.test(trimmed) || /<[^>]*>/i.test(trimmed)) {",
    replace: 'if (false) {'
  },
  {
    name: 'Disable prototype pollution vector stripping in safeClone',
    find: "if (key === '__proto__' || key === 'constructor' || key === 'prototype') {",
    replace: "if (false) {"
  },
  {
    name: 'Truncate layout-shift precision from 6 decimal places to 4 decimal places during migration',
    find: "Math.round(e.value * 1000000) / 1000000",
    replace: "Math.round(e.value * 10000) / 10000"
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
      execSync('node motionscope/tests/schema.test.cjs', { stdio: 'pipe' });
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
