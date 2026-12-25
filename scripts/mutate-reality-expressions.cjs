'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'reality/expressions.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Corrupt dimension addition in multiplication',
    find: 'res[i] = Math.round((d1[i] + d2[i]) * 1e6) / 1e6;',
    replace: 'res[i] = Math.round((d1[i] - d2[i]) * 1e6) / 1e6;'
  },
  {
    name: 'Disable dimensional mismatch check in addition/subtraction',
    find: 'if (!dimsEqual(left.dimensions, right.dimensions)) {\n              throw new Error(\n                `Dimensional mismatch in "${op}": cannot combine ${formatDimensions(left.dimensions)} and ${formatDimensions(right.dimensions)}`\n              );',
    replace: 'if (false) {\n              throw new Error(\n                `Dimensional mismatch in "${op}": cannot combine ${formatDimensions(left.dimensions)} and ${formatDimensions(right.dimensions)}`\n              );'
  },
  {
    name: 'Corrupt exponent dimension check in typeCheck',
    find: 'if (!isDimensionless(right.dimensions)) {\n              throw new Error(\n                `Dimensional mismatch in exponentiation: exponent must be dimensionless, got ${formatDimensions(right.dimensions)}`\n              );',
    replace: 'if (false) {\n              throw new Error(\n                `Dimensional mismatch in exponentiation: exponent must be dimensionless, got ${formatDimensions(right.dimensions)}`\n              );'
  },
  {
    name: 'Disable division by zero check in runtime evaluate',
    find: 'if (right === 0) throw new Error(\'Division by zero in physical expression evaluation.\');',
    replace: 'if (false) throw new Error(\'Division by zero in physical expression evaluation.\');'
  },
  {
    name: 'Corrupt sqrt dimensional exponent parity check',
    find: 'if (Math.abs(Math.round(exp) - exp) > EPSILON || Math.abs(Math.round(exp) % 2) !== 0) {',
    replace: 'if (false) {'
  },
  {
    name: 'Corrupt right-associativity of exponentiation in Pratt parser',
    find: 'const isRightAssoc = tok.value === \'^\' || tok.value === \'**\';',
    replace: 'const isRightAssoc = false;'
  },
  {
    name: 'Disable nesting depth limit in parser',
    find: 'const MAX_AST_DEPTH = 32;',
    replace: 'const MAX_AST_DEPTH = 32000;'
  },
  {
    name: 'Disable forbidden identifiers security check',
    find: 'if (FORBIDDEN_IDENTIFIERS.has(name)) {\n          throw new Error(`Forbidden identifier "${name}" rejected for security.`);\n        }',
    replace: 'if (false) {\n          throw new Error(`Forbidden identifier "${name}" rejected for security.`);\n        }'
  },
  {
    name: 'Corrupt transcendental function dimensionless argument check',
    find: 'if (!isDimensionless(arg.dimensions)) {\n              throw new Error(\n                `Dimensional mismatch: function "${node.name}" requires dimensionless argument, got ${formatDimensions(arg.dimensions)}`\n              );',
    replace: 'if (false) {\n              throw new Error(\n                `Dimensional mismatch: function "${node.name}" requires dimensionless argument, got ${formatDimensions(arg.dimensions)}`\n              );'
  },
  {
    name: 'Corrupt compound unit scale calculation',
    find: 'totalScale *= Math.pow(def.scale, exponent);',
    replace: 'totalScale += def.scale;'
  },
  {
    name: 'Disable finite check for compiled variables',
    find: 'if (typeof v === \'number\' && Number.isFinite(v)) return v;',
    replace: 'if (typeof v === \'number\') return v;'
  },
  {
    name: 'Corrupt division by small denominator with absolute epsilon cutoff',
    find: 'if (right === 0) throw new Error(\'Division by zero in physical expression evaluation.\');',
    replace: 'if (Math.abs(right) < 1e-15) throw new Error(\'Division by zero in physical expression evaluation.\');'
  },
  {
    name: 'Disable finite check on intermediate multiplication in evaluate',
    find: 'if (!Number.isFinite(res)) throw new Error(\'Multiplication produced non-finite or overflowing result.\');',
    replace: 'if (false) throw new Error(\'Multiplication produced non-finite or overflowing result.\');'
  },
  {
    name: 'Disable unit attachment finite check in compile',
    find: 'if (!Number.isFinite(res)) {\n              throw new Error(`Unit attachment [${node.rawUnit}] scaling produced non-finite or overflowing result: ${res}`);\n            }',
    replace: 'if (false) {}'
  },
  {
    name: 'Disable context unit dimension validation in compiled closure',
    find: 'if (!dimsEqual(u.dimensions, sigDims)) {\n                  throw new Error(`Context variable "${name}" supplied unit [${entry.unit}] with dimensions [${formatDimensions(u.dimensions)}], which does not match signature dimensions [${formatDimensions(sigDims)}].`);\n                }',
    replace: 'if (false) {}'
  },
  {
    name: 'Corrupt unary operator binding power in parsePrefix',
    find: 'const argument = parseSubExpr(BP_UNARY, depth + 1);',
    replace: 'const argument = parsePrefix(depth + 1);'
  },
  {
    name: 'Discard unit scale in object signature normalization',
    find: 'const s = (typeof val.scale === \'number\' && Number.isFinite(val.scale)) ? val.scale : (parsed ? parsed.scale : 1.0);',
    replace: 'const s = typeof val.scale === \'number\' ? val.scale : 1.0;'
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
      execSync('node reality/expressions.test.cjs', { stdio: 'pipe' });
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
