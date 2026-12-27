'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'foundry/slicer.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Disable unclosed contour detection in sliceMesh',
    find: '!c.closed',
    replace: 'false'
  },
  {
    name: 'Corrupt minimum wall thickness check',
    find: 'const pass = wall >= minThicknessMm;',
    replace: 'const pass = true;'
  },
  {
    name: 'Corrupt overhang steep angle check',
    find: 'const pass = steepOverhangRegions === 0;',
    replace: 'const pass = true;'
  },
  {
    name: 'Corrupt connector shroud width clearance check',
    find: 'portWidthMargin >= 0.5',
    replace: 'true'
  },
  {
    name: 'Corrupt friction fit tolerance acceptance window',
    find: 'fit >= 0.20 && fit <= 0.50',
    replace: 'true'
  },
  {
    name: 'Corrupt wire routing clearance threshold',
    find: 'const wireRoutingPass = clearance >= 4.0;',
    replace: 'const wireRoutingPass = true;'
  },
  {
    name: 'Corrupt signed area polygon loop calculation',
    find: 'x1 * y2 - x2 * y1',
    replace: 'x1 + y2'
  },
  {
    name: 'Corrupt material density PLA multiplier in print estimate',
    find: 'const density = DENSITIES[material];',
    replace: 'const density = 0.01;'
  },
  {
    name: 'Bypass closed assembly unperforated lid external actuation check',
    find: "if (assemblyState === 'closed' && !allowLidOffService) {",
    replace: "if (false) {"
  },
  {
    name: 'Corrupt regional overhang connected bbox accumulation (subdivision bypass vulnerability)',
    find: 'r.minX = Math.min(r.minX, t.minX);',
    replace: 'r.minX = t.minX; r.maxX = t.maxX; r.minY = t.minY; r.maxY = t.maxY; //'
  },
  {
    name: 'Bypass physical lid mesh aperture verification (metadata alone bypass vulnerability)',
    find: 'if (solidAtButton) {',
    replace: 'if (false) {'
  },
  {
    name: 'Bypass undersized button aperture check (< 4.0 mm finger access minimum)',
    find: 'if (dia < 4.0) {',
    replace: 'if (false) {'
  },
  {
    name: 'Bypass aperture out-of-envelope check',
    find: 'if (apX1 < 0 || apX2 > w || apY1 < 0 || apY2 > l) {',
    replace: 'if (false) {'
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
      execSync('node foundry/sensor-node.test.cjs', { stdio: 'pipe' });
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

console.log(`\nFoundry Sensor Node Mutation Score: ${killedCount}/${mutations.length} mutants killed.`);
if (killedCount !== mutations.length) {
  process.exitCode = 1;
}
