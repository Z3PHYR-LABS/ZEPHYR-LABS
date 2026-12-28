'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'dimension/gltf.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Bypass GLB magic check',
    find: 'if (magic !== GLB_MAGIC) {',
    replace: 'if (false) {'
  },
  {
    name: 'Bypass unsupported required extension check',
    find: 'if (!SUPPORTED_REQUIRED_EXTENSIONS.has(ext)) {',
    replace: 'if (false) {',
    all: true
  },
  {
    name: 'Disable cyclic node hierarchy detection',
    find: 'if (this.visitedNodes.has(nodeIndex)) {',
    replace: 'if (false) {'
  },
  {
    name: 'Corrupt cofactor normal matrix computation',
    find: 'const c00 = a11 * a22 - a12 * a21;',
    replace: 'const c00 = (a11 * a22 - a12 * a21) * 0.5;'
  },
  {
    name: 'Disable prototype pollution filter in safeJsonParse',
    find: 'if (key === \'__proto__\' || key === \'constructor\' || key === \'prototype\') {',
    replace: 'if (false) {'
  },
  {
    name: 'Disable XSS sanitization in sanitizeString',
    find: 'return str\n      .replace(/&/g, \'&amp;\')',
    replace: 'return str;\n    return str\n      .replace(/&/g, \'&amp;\')'
  },
  {
    name: 'Transpose normal matrix multiplication in transformNormal (row-major bug)',
    find: 'const rx = nMat[0] * nx + nMat[3] * ny + nMat[6] * nz;',
    replace: 'const rx = nMat[0] * nx + nMat[1] * ny + nMat[2] * nz;'
  },
  {
    name: 'Relax vertex budget in MAX_TOTAL_VERTICES',
    find: 'const MAX_TOTAL_VERTICES = 60000;',
    replace: 'const MAX_TOTAL_VERTICES = 70000;'
  }
];

let killedCount = 0;

for (const m of mutations) {
  try {
    if (!originalCode.includes(m.find)) {
      throw new Error(`Target snippet not found for mutation: ${m.name}`);
    }
    const mutated = m.all ? originalCode.replaceAll(m.find, m.replace) : originalCode.replace(m.find, m.replace);
    fs.writeFileSync(targetFile, mutated, 'utf8');

    let testFailed = false;
    try {
      execSync('node dimension/gltf.test.cjs', { stdio: 'pipe' });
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
