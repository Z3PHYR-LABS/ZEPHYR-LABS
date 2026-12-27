/**
 * Zephyr Reality - SI Expressions & Bounded AST Falsification Suite
 *
 * Verifies strict eval-free Pratt parsing, dimensional type-checking,
 * SI base dimension arithmetic, and closure compilation.
 *
 * License: MIT
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RealityExpressions = require('./expressions.js');
const DirectCore = require('./core/expressions.js');
const SpatialCore = require('./spatial-core.js');
const RealityCore = require('./core.js');

console.log('--- Reality SI Expressions & Bounded AST Falsification Suite ---');

// Check 1: Module export parity across root, core, and core getters
{
  assert.equal(typeof RealityExpressions, 'object', 'RealityExpressions must export an object');
  assert.equal(RealityExpressions, DirectCore, 'reality/core/expressions.js forwards to reality/expressions.js');
  assert.equal(SpatialCore.Expressions, RealityExpressions, 'SpatialCore.Expressions binds to RealityExpressions');
  assert.equal(RealityCore.Expressions, RealityExpressions, 'RealityCore.Expressions binds to RealityExpressions');

  const requiredMethods = [
    'createDimensions', 'isDimensionless', 'dimsEqual', 'dimAdd', 'dimSub', 'dimScale', 'formatDimensions',
    'parseCompoundUnit', 'tokenize', 'parse', 'typeCheck', 'evaluate', 'compile', 'formatAST', 'toLaTeX'
  ];
  for (const m of requiredMethods) {
    assert.equal(typeof RealityExpressions[m], 'function', `Method ${m} must be exported as a function`);
  }
  console.log('PASS: Check 1 - Module exports and cross-module parity');
}

// Check 2: Absolute zero-eval and code generation audit
{
  const sourceCode = fs.readFileSync(path.join(__dirname, 'expressions.js'), 'utf8');
  assert(!sourceCode.includes('eval('), 'Source code must NEVER call eval()');
  assert(!sourceCode.includes('new Function'), 'Source code must NEVER use new Function()');
  assert(!sourceCode.includes('Function('), 'Source code must NEVER use Function() constructor');
  assert(!sourceCode.includes('setTimeout('), 'Source code must NEVER use setTimeout()');
  assert(!sourceCode.includes('setInterval('), 'Source code must NEVER use setInterval()');

  // Verify that AST parsing rejects code-injection attempts
  const dangerousInputs = [
    'eval("1+1")',
    'Function("return 1")()',
    'constructor.prototype',
    '__proto__.polluted = 1',
    'import("fs")',
    'require("child_process")',
    'process.exit(1)',
    'window.location',
    '1; alert(1)'
  ];

  for (const malicious of dangerousInputs) {
    assert.throws(
      () => RealityExpressions.parse(malicious),
      /(Forbidden identifier|Illegal character|Unexpected token)/i,
      `Malicious input "${malicious}" must be rejected by parser`
    );
  }

  // Bare forbidden identifiers in tokenizer
  for (const badId of ['__proto__', 'constructor', 'prototype', 'eval', 'Function', 'require', 'import']) {
    assert.throws(
      () => RealityExpressions.tokenize(badId),
      new RegExp(`Forbidden identifier "${badId}" rejected for security`),
      `Tokenizer must reject forbidden identifier "${badId}"`
    );
  }
  console.log('PASS: Check 2 - Zero-eval and anti-injection security');
}

// Check 3: SI Base Dimension Vector algebra & canonical formatting
{
  const {
    DIM_NONE, DIM_MASS, DIM_LENGTH, DIM_TIME, DIM_FORCE, DIM_ENERGY,
    DIM_VELOCITY, DIM_ACCELERATION, DIM_SPRING_K, DIM_DAMPING_C,
    createDimensions, isDimensionless, dimsEqual, dimAdd, dimSub, dimScale, formatDimensions
  } = RealityExpressions;

  assert(isDimensionless(DIM_NONE), 'DIM_NONE must be dimensionless');
  assert(!isDimensionless(DIM_MASS), 'DIM_MASS is not dimensionless');
  assert(dimsEqual(DIM_FORCE, createDimensions(1, 1, -2, 0, 0, 0, 0)), 'Force is M^1 L^1 T^-2');
  assert(dimsEqual(DIM_ENERGY, createDimensions(1, 2, -2, 0, 0, 0, 0)), 'Energy is M^1 L^2 T^-2');

  // Vector multiplication and division
  // Force * Length = Energy: [1, 1, -2] + [0, 1, 0] = [1, 2, -2]
  assert(dimsEqual(dimAdd(DIM_FORCE, DIM_LENGTH), DIM_ENERGY), 'Force * Length = Energy');
  // Energy / Time = Power: [1, 2, -2] - [0, 0, 1] = [1, 2, -3]
  assert(dimsEqual(dimSub(DIM_ENERGY, DIM_TIME), RealityExpressions.DIM_POWER), 'Energy / Time = Power');
  // Length / Time = Velocity
  assert(dimsEqual(dimSub(DIM_LENGTH, DIM_TIME), DIM_VELOCITY), 'Length / Time = Velocity');
  // Velocity / Time = Acceleration
  assert(dimsEqual(dimSub(DIM_VELOCITY, DIM_TIME), DIM_ACCELERATION), 'Velocity / Time = Acceleration');
  // Mass * Acceleration = Force
  assert(dimsEqual(dimAdd(DIM_MASS, DIM_ACCELERATION), DIM_FORCE), 'Mass * Acceleration = Force');
  // Spring constant k = Force / Length: [1, 1, -2] - [0, 1, 0] = [1, 0, -2]
  assert(dimsEqual(dimSub(DIM_FORCE, DIM_LENGTH), DIM_SPRING_K), 'Force / Length = Spring constant');
  // Damping coefficient c = Force / Velocity: [1, 1, -2] - [0, 1, -1] = [1, 0, -1]
  assert(dimsEqual(dimSub(DIM_FORCE, DIM_VELOCITY), DIM_DAMPING_C), 'Force / Velocity = Damping coefficient');

  // Formatting
  assert.equal(formatDimensions(DIM_NONE), '1');
  assert.equal(formatDimensions(DIM_FORCE), 'N');
  assert.equal(formatDimensions(DIM_ENERGY), 'J');
  assert.equal(formatDimensions(DIM_MASS), 'kg');
  assert.equal(formatDimensions(DIM_LENGTH), 'm');
  assert.equal(formatDimensions(DIM_TIME), 's');
  assert.equal(formatDimensions(DIM_VELOCITY), 'm/s');
  assert.equal(formatDimensions(DIM_ACCELERATION), 'm/s^2');
  assert.equal(formatDimensions(DIM_SPRING_K), 'N/m');
  assert.equal(formatDimensions(DIM_DAMPING_C), 'N*s/m');

  console.log('PASS: Check 3 - SI Base Dimension vector algebra and symbols');
}

// Check 4: Compound Unit Parsing & Prefix Scaling
{
  const { parseCompoundUnit, dimsEqual, DIM_FORCE, DIM_ENERGY, DIM_VELOCITY, DIM_ACCELERATION } = RealityExpressions;

  // Single base units
  const m = parseCompoundUnit('m');
  assert.equal(m.scale, 1.0);
  assert(dimsEqual(m.dimensions, RealityExpressions.DIM_LENGTH));

  const km = parseCompoundUnit('km');
  assert.equal(km.scale, 1000.0);
  assert(dimsEqual(km.dimensions, RealityExpressions.DIM_LENGTH));

  const ms = parseCompoundUnit('ms');
  assert.equal(ms.scale, 0.001);
  assert(dimsEqual(ms.dimensions, RealityExpressions.DIM_TIME));

  const kN = parseCompoundUnit('kN');
  assert.equal(kN.scale, 1000.0);
  assert(dimsEqual(kN.dimensions, DIM_FORCE));

  // Compound units
  const vel = parseCompoundUnit('m/s');
  assert.equal(vel.scale, 1.0);
  assert(dimsEqual(vel.dimensions, DIM_VELOCITY));

  const acc = parseCompoundUnit('m/s^2');
  assert.equal(acc.scale, 1.0);
  assert(dimsEqual(acc.dimensions, DIM_ACCELERATION));

  const forceCompound = parseCompoundUnit('kg*m/s^2');
  assert.equal(forceCompound.scale, 1.0);
  assert(dimsEqual(forceCompound.dimensions, DIM_FORCE));

  const springK = parseCompoundUnit('N/m');
  assert.equal(springK.scale, 1.0);
  assert(dimsEqual(springK.dimensions, RealityExpressions.DIM_SPRING_K));

  const dampingC = parseCompoundUnit('N*s/m');
  assert.equal(dampingC.scale, 1.0);
  assert(dimsEqual(dampingC.dimensions, RealityExpressions.DIM_DAMPING_C));

  // Invalid compound units rejected
  assert.throws(() => parseCompoundUnit('m/s/s'), /multiple division slashes/i);
  assert.throws(() => parseCompoundUnit('foo*bar'), /Unrecognized unit/i);
  assert.throws(() => parseCompoundUnit('m^invalid'), /Invalid unit term/i);

  console.log('PASS: Check 4 - Compound unit parsing and SI scaling');
}

// Check 5: Pratt Parser operator precedence and associativity
{
  const { parse, formatAST } = RealityExpressions;

  // Exponentiation is right-associative: 2 ^ 3 ^ 2 == 2 ^ (3 ^ 2) == 2 ^ 9
  const astExp = parse('2 ^ 3 ^ 2');
  assert.equal(astExp.type, 'BinaryOp');
  assert.equal(astExp.op, '^');
  assert.equal(astExp.left.value, 2);
  assert.equal(astExp.right.type, 'BinaryOp');
  assert.equal(astExp.right.left.value, 3);
  assert.equal(astExp.right.right.value, 2);

  // Multiplication binds tighter than addition: 2 + 3 * 4 == 2 + (3 * 4)
  const astMult = parse('2 + 3 * 4');
  assert.equal(astMult.op, '+');
  assert.equal(astMult.left.value, 2);
  assert.equal(astMult.right.op, '*');

  // Unary minus binds tighter than multiplication: -x * y == (-x) * y
  const astUnary = parse('-x * y');
  assert.equal(astUnary.op, '*');
  assert.equal(astUnary.left.type, 'UnaryOp');
  assert.equal(astUnary.left.op, '-');

  // Unary minus vs exponentiation (Codex finding 5044269670): -2^2 == -(2^2) == -4
  const { evaluate, compile } = RealityExpressions;
  const astUnaryPow = parse('-2^2');
  assert.equal(astUnaryPow.type, 'UnaryOp');
  assert.equal(astUnaryPow.argument.type, 'BinaryOp');
  assert.equal(astUnaryPow.argument.op, '^');
  assert.equal(evaluate(astUnaryPow), -4);
  assert.equal(compile(astUnaryPow)(), -4);
  assert.equal(evaluate(parse('(-2)^2')), 4);
  assert.equal(compile(parse('(-2)^2'))(), 4);
  assert.equal(evaluate(parse('2^-2')), 0.25);
  assert.equal(compile(parse('2^-2'))(), 0.25);
  assert.equal(evaluate(parse('-x^2'), { x: 3 }), -9);
  assert.equal(compile(parse('-x^2'), { x: '' })({ x: 3 }), -9);

  // Parentheses override precedence
  const astParens = parse('(2 + 3) * 4');
  assert.equal(astParens.op, '*');
  assert.equal(astParens.left.op, '+');

  // Multi-argument function call
  const astFn = parse('clamp(x, 0, 10)');
  assert.equal(astFn.type, 'FunctionCall');
  assert.equal(astFn.name, 'clamp');
  assert.equal(astFn.args.length, 3);

  // Ternary conditional
  const astCond = parse('x > 0 ? 1 : -1');
  assert.equal(astCond.type, 'Conditional');
  assert.equal(astCond.test.op, '>');
  assert.equal(astCond.consequent.value, 1);
  assert.equal(astCond.alternate.type, 'UnaryOp');

  console.log('PASS: Check 5 - Pratt parser precedence and associativity');
}

// Check 6: Bounded AST resources & DoS defenses
{
  const { parse } = RealityExpressions;

  // 1. String length bound (> 4096)
  const longStr = 'x + '.repeat(1100) + '1';
  assert(longStr.length > 4096);
  assert.throws(() => parse(longStr), /maximum length/i);

  // 2. Maximum nesting depth (> 32)
  let deepParens = 'x';
  for (let i = 0; i < 40; i++) deepParens = `(${deepParens})`;
  assert.throws(() => parse(deepParens), /maximum expression nesting depth/i);

  // 3. Maximum token count (> 512)
  const manyTokens = Array.from({ length: 300 }, (_, i) => `x${i}`).join(' + ');
  assert.throws(() => parse(manyTokens), /maximum (token count|AST node count)/i);

  console.log('PASS: Check 6 - Bounded AST length, depth, and node count guards');
}

// Check 7: Dimensional Mismatch Rejection (FALSIFICATION SUITE)
{
  const { parse, typeCheck, DIM_FORCE, DIM_ENERGY } = RealityExpressions;

  // 1. Adding length and time: 5[m] + 3[s] -> REJECTED
  assert.throws(
    () => typeCheck(parse('5[m] + 3[s]'), {}),
    /Dimensional mismatch in "\+": cannot combine m and s/i,
    'Cannot add length and time'
  );

  // 2. Subtracting force and mass: 10[N] - 2[kg] -> REJECTED
  assert.throws(
    () => typeCheck(parse('10[N] - 2[kg]'), {}),
    /Dimensional mismatch in "-": cannot combine N and kg/i,
    'Cannot subtract force and mass'
  );

  // 3. Trigonometric functions require dimensionless arguments: sin(5[m]) -> REJECTED
  assert.throws(
    () => typeCheck(parse('sin(5[m])'), {}),
    /function "sin" requires dimensionless argument, got m/i,
    'sin() must reject dimensional argument'
  );
  assert.throws(
    () => typeCheck(parse('exp(2.5[s])'), {}),
    /function "exp" requires dimensionless argument, got s/i,
    'exp() must reject dimensional argument'
  );

  // 4. Exponent must be dimensionless: 2 ^ 3[kg] -> REJECTED
  assert.throws(
    () => typeCheck(parse('2 ^ 3[kg]'), {}),
    /exponent must be dimensionless, got kg/i,
    'Exponent cannot possess physical units'
  );

  // 5. Base with physical dimensions raised to non-constant exponent -> REJECTED
  assert.throws(
    () => typeCheck(parse('x ^ y'), { x: 'm', y: '1' }),
    /Base with physical dimensions can only be raised to a constant scalar power/i,
    'Variable exponent on physical dimension base is invalid'
  );

  // 6. Square root of odd dimension: sqrt(2[m]) -> produces m^0.5 consistent with (2[m])^0.5
  {
    const sqrtOdd = typeCheck(parse('sqrt(2[m])'), {});
    const powHalf = typeCheck(parse('(2[m])^0.5'), {});
    assert(sqrtOdd.valid, 'sqrt(2[m]) must type-check consistently with (2[m])^0.5');
    assert(RealityExpressions.dimsEqual(sqrtOdd.dimensions, powHalf.dimensions), 'sqrt(2[m]) dimensions must equal (2[m])^0.5');
  }

  // 7. Comparison of mismatched dimensions: 5[m] > 3[s] -> REJECTED
  assert.throws(
    () => typeCheck(parse('5[m] > 3[s]'), {}),
    /Dimensional mismatch in comparison ">"/i,
    'Cannot compare length and time'
  );

  // 8. Conditional with mismatched branches: cond ? 5[N] : 2[m] -> REJECTED
  assert.throws(
    () => typeCheck(parse('c ? 5[N] : 2[m]'), { c: '1' }),
    /Conditional branches must have identical dimensions/i,
    'Conditional branches must match dimensions'
  );

  console.log('PASS: Check 7 - Deterministic dimensional mismatch rejections');
}

// Check 8: Valid physical equations and dimensional verification
{
  const { parse, typeCheck, dimsEqual, DIM_FORCE, DIM_ENERGY, DIM_POWER, DIM_VELOCITY } = RealityExpressions;

  // Newton's Second Law: F = m * a
  const newtonAst = parse('m * a');
  const newtonCheck = typeCheck(newtonAst, { m: 'kg', a: 'm/s^2' });
  assert(newtonCheck.valid);
  assert(dimsEqual(newtonCheck.dimensions, DIM_FORCE), 'm * a produces Force (N)');
  assert.equal(newtonCheck.formattedDimensions, 'N');

  // Damped Harmonic Oscillator Force: F = -k * x - c * v
  const oscAst = parse('-k * x - c * v');
  const oscCheck = typeCheck(oscAst, { k: 'N/m', x: 'm', c: 'N*s/m', v: 'm/s' });
  assert(oscCheck.valid);
  assert(dimsEqual(oscCheck.dimensions, DIM_FORCE), '-k*x - c*v produces Force (N)');

  // Kinetic Energy: E = 0.5 * m * v^2
  const keAst = parse('0.5 * m * v^2');
  const keCheck = typeCheck(keAst, { m: 'kg', v: 'm/s' });
  assert(keCheck.valid);
  assert(dimsEqual(keCheck.dimensions, DIM_ENERGY), '0.5 * m * v^2 produces Energy (J)');
  assert.equal(keCheck.formattedDimensions, 'J');

  // Gravitational Potential: U = -G * m1 * m2 / r
  const gravAst = parse('-G * m1 * m2 / r');
  const gravCheck = typeCheck(gravAst, { m1: 'kg', m2: 'kg', r: 'm' });
  assert(gravCheck.valid);
  assert(dimsEqual(gravCheck.dimensions, DIM_ENERGY), 'Gravitational potential produces Energy (J)');

  // Mechanical Power: P = F * v
  const powerAst = parse('F * v');
  const powerCheck = typeCheck(powerAst, { F: 'N', v: 'm/s' });
  assert(powerCheck.valid);
  assert(dimsEqual(powerCheck.dimensions, DIM_POWER), 'F * v produces Power (W)');
  assert.equal(powerCheck.formattedDimensions, 'W');

  // Square root of even dimensions: velocity from specific kinetic energy sqrt(2 * E / m)
  const sqrtAst = parse('sqrt(2 * E / m)');
  const sqrtCheck = typeCheck(sqrtAst, { E: 'J', m: 'kg' });
  assert(sqrtCheck.valid);
  assert(dimsEqual(sqrtCheck.dimensions, DIM_VELOCITY), 'sqrt(2*E/m) produces Velocity (m/s)');

  console.log('PASS: Check 8 - Physical equations and dimensional homogeneity verification');
}

// Check 9: Runtime Evaluator & Numerical Guardrails
{
  const { parse, evaluate, compile } = RealityExpressions;

  // Basic arithmetic
  const val1 = evaluate(parse('2 + 3 * 4'));
  assert.equal(val1, 14);

  // Exponentiation
  const val2 = evaluate(parse('2 ^ 3 ^ 2'));
  assert.equal(val2, 512);

  // Unit conversion at runtime: 1[km] + 500[m] = 1500
  const val3 = evaluate(parse('1[km] + 500[m]'));
  assert.equal(val3, 1500);

  // Kinetic energy calculation with context variables
  const keAst = parse('0.5 * m * v^2');
  const keVal = evaluate(keAst, { m: 2.0, v: 3.0 });
  assert.equal(keVal, 9.0); // 0.5 * 2 * 9 = 9 J

  // Numerical guards: Division by zero throws
  assert.throws(() => evaluate(parse('10 / 0')), /Division by zero/i);
  assert.throws(() => evaluate(parse('5 / (x - 2)'), { x: 2 }), /Division by zero/i);

  // Falsification (Codex finding 5044349448): Small SI denominators (e.g. 1[ns]^2 = 1e-18) must succeed
  const smallEval = evaluate(parse('1 / (1[ns]^2)'));
  assert(Math.abs(smallEval - 1e18) < 1e10, `Expected 1e18, got ${smallEval}`);
  const smallEvalVar = evaluate(parse('1 / dt'), { dt: 1e-18 });
  assert(Math.abs(smallEvalVar - 1e18) < 1e10, `Expected 1e18, got ${smallEvalVar}`);

  const compiledSmallConst = compile(parse('1 / (1[ns]^2)'))();
  assert(Math.abs(compiledSmallConst - 1e18) < 1e10, `Expected 1e18 in compiled, got ${compiledSmallConst}`);
  const compiledSmallVar = compile(parse('1 / dt'), { dt: 's' });
  const smallVarRes = compiledSmallVar({ dt: 1e-18 });
  assert(Math.abs(smallVarRes - 1e18) < 1e10, `Expected 1e18 in compiled var, got ${smallVarRes}`);

  // Division by actual zero in compile throws
  assert.throws(() => compile(parse('10 / 0'))(), /division by zero/i);
  assert.throws(() => compiledSmallVar({ dt: 0 }), /Division by zero/i);

  // Modulo by zero throws
  assert.throws(() => evaluate(parse('10 % 0')), /Modulo by zero/i);

  // Sqrt of negative number throws
  assert.throws(() => evaluate(parse('sqrt(-4)')), /negative value/i);

  // Log of non-positive number throws
  assert.throws(() => evaluate(parse('log(0)')), /non-positive value/i);
  assert.throws(() => evaluate(parse('log(-2)')), /non-positive value/i);

  // Prototype pollution protection on context
  const pollutedContext = Object.create(null);
  assert.throws(() => evaluate(parse('__proto__ + 1'), pollutedContext), /Forbidden identifier/i);

  // Falsification (Codex finding 5044408749): Intermediate arithmetic overflow (Infinity / NaN) must throw in evaluate and compile
  const overflowAst = parse('(x*x - x*x) > 0 ? 1[N] : 0[N]');
  assert.throws(
    () => evaluate(overflowAst, { x: 1e200 }),
    /Multiplication produced non-finite or overflowing result|Subtraction produced non-finite/i,
    'evaluate must reject intermediate overflow in (x*x - x*x)'
  );
  const compiledOverflow = compile(overflowAst, { x: '1' });
  assert.throws(
    () => compiledOverflow({ x: 1e200 }),
    /Multiplication produced non-finite or overflowing result|Subtraction produced non-finite/i,
    'compile must reject intermediate overflow in (x*x - x*x)'
  );

  const mulOverflowAst = parse('(x * x) > 0 ? 1 : 0');
  assert.throws(
    () => evaluate(mulOverflowAst, { x: 1e200 }),
    /Multiplication produced non-finite or overflowing result/i,
    'evaluate must reject standalone intermediate multiplication overflow'
  );
  assert.throws(
    () => compile(mulOverflowAst, { x: '1' })({ x: 1e200 }),
    /Multiplication produced non-finite or overflowing result/i,
    'compile must reject standalone intermediate multiplication overflow'
  );

  console.log('PASS: Check 9 - Runtime evaluation and numerical guardrails');
}

// Check 10: High-Performance Closure Compiler (No eval)
{
  const { parse, evaluate, compile } = RealityExpressions;

  // Compile damped spring force: F = -k * x - c * v
  const ast = parse('-k * x - c * v');
  const compiledForce = compile(ast, { k: 'N/m', x: 'm', c: 'N*s/m', v: 'm/s' });

  assert.equal(typeof compiledForce, 'function');
  assert.equal(compiledForce.formattedDimensions, 'N');

  // Verify numerical correctness
  const f1 = compiledForce({ k: 100, x: 0.2, c: 5, v: 1.5 });
  // F = -100 * 0.2 - 5 * 1.5 = -20 - 7.5 = -27.5 N
  assert.equal(f1, -27.5);

  // Verify high execution throughput: 50,000 steps without eval
  const t0 = performance.now();
  let dummySum = 0;
  for (let i = 0; i < 50000; i++) {
    dummySum += compiledForce({ k: 100, x: 0.001 * i, c: 5, v: 0.1 });
  }
  const elapsed = performance.now() - t0;
  assert(Number.isFinite(dummySum));
  assert(elapsed < 200, `50,000 compiled steps took ${elapsed.toFixed(2)} ms (expected < 200 ms)`);

  // Falsification: Reject non-finite context values (NaN, Infinity, -Infinity) in compiled evaluation
  const compiledCond = compile(parse('x > 0 ? 1 : 0'), { x: '1' });
  for (const badVal of [NaN, Infinity, -Infinity, 'invalid', null, undefined]) {
    assert.throws(
      () => compiledCond({ x: badVal }),
      /Variable "x" is missing or not a finite number/i,
      `Compiled expression must reject ${badVal} for variable "x"`
    );
  }
  assert.throws(
    () => compiledCond({ x: { value: NaN } }),
    /Variable "x" is missing or not a finite number/i,
    'Compiled expression must reject { value: NaN }'
  );
  // Falsification (Codex finding 5044477093): Unit-conversion overflow in evaluate and compile must throw
  const unitOverflowAst = parse('x[km] > 0[m] ? 1[N] : 0[N]');
  assert.throws(
    () => evaluate(unitOverflowAst, { x: 1e308 }),
    /scaling produced non-finite or overflowing result/i,
    'evaluate must reject unit attachment overflow in x[km]'
  );
  const compiledUnitOverflow = compile(unitOverflowAst, { x: '1' });
  assert.throws(
    () => compiledUnitOverflow({ x: 1e308 }),
    /scaling produced non-finite or overflowing result/i,
    'compile must reject unit attachment overflow in x[km]'
  );

  // Falsification (Codex finding 5044477103): Reject context units incompatible with compiled signature
  const sigUnitAst = parse('x + 1[m]');
  const compiledSigUnit = compile(sigUnitAst, { x: 'm' });
  assert.throws(
    () => compiledSigUnit({ x: { value: 1, unit: 's' } }),
    /does not match signature dimensions/i,
    'compile must reject context unit incompatible with signature dimensions'
  );
  // Compatible unit conversion succeeds
  const compatibleRes = compiledSigUnit({ x: { value: 100, unit: 'cm' } });
  assert.equal(compatibleRes, 2); // 100cm (1m) + 1m = 2m

  // Falsification (Codex finding 5044269684): Signature object unit conversion scale
  // { x: { unit: 'cm' } } must scale values identically to { x: 'cm' } and evaluate()
  const objSigAst = parse('x');
  const compiledObjSig = compile(objSigAst, { x: { unit: 'cm' } });
  const compiledStrSig = compile(objSigAst, { x: 'cm' });
  const evalObjSig = evaluate(objSigAst, { x: { value: 100, unit: 'cm' } });
  assert.equal(compiledObjSig({ x: 100 }), 1); // 100 cm = 1 m
  assert.equal(compiledStrSig({ x: 100 }), 1);
  assert.equal(evalObjSig, 1);

  console.log(`PASS: Check 10 - Closure compiler throughput (${(50000 / (elapsed / 1000)).toFixed(0)} evals/sec)`);
}

// Check 11: Non-linear force and potential energy simulation integration
{
  const { parse, compile } = RealityExpressions;

  // Duffing oscillator non-linear restoring force: F = -alpha * x - beta * x^3
  const duffingAst = parse('-alpha * x - beta * x^3');
  const duffingForce = compile(duffingAst, {
    alpha: 'N/m',
    beta: 'N/m^3',
    x: 'm'
  });
  assert.equal(duffingForce.formattedDimensions, 'N');

  const fDuff = duffingForce({ alpha: 10, beta: 50, x: 0.1 });
  // -10 * 0.1 - 50 * 0.001 = -1 - 0.05 = -1.05 N
  assert.equal(Math.round(fDuff * 1e6) / 1e6, -1.05);

  // Time-dependent driven harmonic force: F(t) = F0 * cos(omega * t)
  const drivenAst = parse('F0 * cos(omega * t)');
  const drivenForce = compile(drivenAst, {
    F0: 'N',
    omega: 'rad/s',
    t: 's'
  });
  assert.equal(drivenForce.formattedDimensions, 'N');

  const fDrive = drivenForce({ F0: 10, omega: Math.PI, t: 0.5 });
  // 10 * cos(0.5 * pi) = 0
  assert(Math.abs(fDrive) < 1e-14, 'cos(pi/2) is 0');

  console.log('PASS: Check 11 - Nonlinear and time-dependent force expressions');
}

// Check 12: Formatting & LaTeX Generation
{
  const { parse, formatAST, toLaTeX } = RealityExpressions;

  const ast1 = parse('0.5 * m * v^2');
  assert.equal(formatAST(ast1), '((0.5 * m) * (v ^ 2))');
  const latex1 = toLaTeX(ast1);
  assert(latex1.includes('\\cdot') && latex1.includes('^{2}'));

  const ast2 = parse('sqrt(k / m)');
  assert.equal(formatAST(ast2), 'sqrt((k / m))');
  const latex2 = toLaTeX(ast2);
  assert.equal(latex2, '\\sqrt{\\frac{k}{m}}');

  console.log('PASS: Check 12 - AST formatting and LaTeX representations');
}

// Check 13: SCI-R1-003 falsification — fractional dimension exponent precision & sqrt consistency
{
  const { parse, typeCheck, evaluate, dimsEqual, DIM_LENGTH } = RealityExpressions;

  const astCbrt = parse('cbrt(8[m])^3 + 1[m]');
  const chkCbrt = typeCheck(astCbrt, {});
  assert(chkCbrt.valid, 'cbrt(8[m])^3 + 1[m] must pass dimensional analysis');
  assert(dimsEqual(chkCbrt.dimensions, DIM_LENGTH), 'cbrt(8[m])^3 + 1[m] must have dimension m');
  assert(Math.abs(evaluate(astCbrt, {}) - 9) < 1e-9, 'cbrt(8[m])^3 + 1[m] must evaluate to 9');

  const astProd = parse('(1[m])^(1/3)*(1[m])^(1/3)*(1[m])^(1/3) + 1[m]');
  const chkProd = typeCheck(astProd, {});
  assert(chkProd.valid, '(1[m])^(1/3)^3 product + 1[m] must pass dimensional analysis');
  assert(dimsEqual(chkProd.dimensions, DIM_LENGTH), '(1[m])^(1/3)*(1[m])^(1/3)*(1[m])^(1/3) + 1[m] must have dimension m');
  assert(Math.abs(evaluate(astProd, {}) - 2) < 1e-9, '(1[m])^(1/3)*(1[m])^(1/3)*(1[m])^(1/3) + 1[m] must evaluate to 2');

  const astSqrt = parse('sqrt(4[m])');
  const chkSqrt = typeCheck(astSqrt, {});
  const chkPow = typeCheck(parse('(4[m])^0.5'), {});
  assert(chkSqrt.valid && dimsEqual(chkSqrt.dimensions, chkPow.dimensions), 'sqrt(4[m]) must match (4[m])^0.5');
  assert(Math.abs(evaluate(astSqrt, {}) - 2) < 1e-12, 'sqrt(4[m]) must evaluate to 2');

  console.log('PASS: Check 13 - SCI-R1-003 fractional dimension precision & sqrt consistency');
}

// Check 14: SCI-R1-005 falsification — malformed scientific notation literals rejected
{
  const { parse } = RealityExpressions;
  for (const badExpr of ['1e', '1e+', '1e-', '1.5E+', '2E-', '0.5e + 1']) {
    assert.throws(
      () => parse(badExpr),
      /Invalid numeric literal|exponent/i,
      `Malformed scientific literal "${badExpr}" must be rejected`
    );
  }
  console.log('PASS: Check 14 - SCI-R1-005 malformed scientific notation rejection');
}

// Check 15: SEC-R8-004 falsification — compiled expression must not read prototype-chain variables and must throw controlled Error (not TypeError) on null context
{
  const { parse, compile } = RealityExpressions;
  const fnUnit1 = compile(parse('x + 1'), { x: { unit: '1' } });
  assert.equal(fnUnit1({ x: 41 }), 42);

  // Prototype-chain variable must be rejected as missing
  assert.throws(
    () => fnUnit1(Object.create({ x: 42 })),
    err => err instanceof Error && !(err instanceof TypeError) && /missing|variable/i.test(err.message),
    'compile() must reject inherited prototype-chain variable x'
  );

  // null / non-object context must throw controlled Error (NOT TypeError)
  assert.throws(
    () => fnUnit1(null),
    err => err instanceof Error && !(err instanceof TypeError) && /context/i.test(err.message),
    'compile() must throw controlled Error (not TypeError) on null context'
  );

  // Also verify non-unit-scale signature path (sigScale !== 1.0)
  const fnCm = compile(parse('x + 1[m]'), { x: { unit: 'cm' } });
  assert(Math.abs(fnCm({ x: 100 }) - 2) < 1e-12);
  assert.throws(
    () => fnCm(Object.create({ x: 100 })),
    err => err instanceof Error && !(err instanceof TypeError) && /missing|variable/i.test(err.message),
    'compile() (scaled) must reject inherited prototype-chain variable x'
  );
  assert.throws(
    () => fnCm(null),
    err => err instanceof Error && !(err instanceof TypeError) && /context/i.test(err.message),
    'compile() (scaled) must throw controlled Error (not TypeError) on null context'
  );

  console.log('PASS: Check 15 - SEC-R8-004 compile() own-property lookup & null-context guard');
}

// Check 16: SCI-R9-02 falsification — evaluate() and compile() must agree when object context variable supplies both unit and scale
{
  const { parse, evaluate, compile } = RealityExpressions;
  const ast = parse('x + 1[m]');
  const ctx = { x: { value: 5, unit: 'mm', scale: 0.01 } };
  const evalRes = evaluate(ast, ctx);
  const compRes = compile(ast, { x: 'm' })(ctx);
  assert.strictEqual(evalRes, 1.05, `evaluate() must give scale precedence over unit (expected 1.05, got ${evalRes})`);
  assert.strictEqual(compRes, evalRes, `compile() must match evaluate() when both unit and scale are supplied (eval=${evalRes}, compile=${compRes})`);

  console.log('PASS: Check 16 - SCI-R9-02 evaluate() vs compile() scale/unit precedence parity');
}

// Check 17: SCI-R10-002 falsification — evaluate() and compile() must reject non-positive or non-finite entry.scale identically (with and without unit)
{
  const { parse, evaluate, compile } = RealityExpressions;
  const ast = parse('0.5 * m * v^2');
  const compiledWithUnit = compile(ast, { m: 'kg', v: 'm/s' });
  const compiledUnitless = compile(parse('x + 1'), { x: { unit: '1' } });

  for (const badScale of [-1, 0, NaN, Infinity, -Infinity, '0.001']) {
    const ctxWithUnit = {
      m: { value: 500, unit: 'g', scale: badScale },
      v: { value: 10, unit: 'm/s' }
    };
    assert.throws(
      () => evaluate(ast, ctxWithUnit),
      /Invalid scale/i,
      `evaluate() must throw invalid scale error for scale=${String(badScale)} with unit`
    );
    assert.throws(
      () => compiledWithUnit(ctxWithUnit),
      /Invalid scale/i,
      `compile() must throw invalid scale error for scale=${String(badScale)} with unit`
    );

    const ctxWithoutUnit = {
      x: { value: 5, scale: badScale }
    };
    assert.throws(
      () => evaluate(parse('x + 1'), ctxWithoutUnit),
      /Invalid scale/i,
      `evaluate() must throw invalid scale error for scale=${String(badScale)} without unit`
    );
    assert.throws(
      () => compiledUnitless(ctxWithoutUnit),
      /Invalid scale/i,
      `compile() must throw invalid scale error for scale=${String(badScale)} without unit`
    );
  }

  console.log('PASS: Check 17 - SCI-R10-002 evaluate() & compile() reject non-positive/non-finite entry.scale identically');
}

// Check 18: SEC-R11-002 falsification — evaluate(), typeCheck(), and compile() reject prototype-chain & unknown function names with controlled Error (not TypeError)
{
  const { evaluate, typeCheck, compile, DIM_NONE } = RealityExpressions;
  const fns = { evaluate, typeCheck, compile };
  for (const apiName of ['evaluate', 'typeCheck', 'compile']) {
    for (const fnName of ['toString', 'constructor', '__proto__', 'nonexistent']) {
      const syntheticAst = {
        type: 'FunctionCall',
        name: fnName,
        args: [{ type: 'Number', value: 1, scale: 1, dimensions: DIM_NONE }]
      };
      assert.throws(
        () => fns[apiName](syntheticAst, {}),
        err => err instanceof Error && !(err instanceof TypeError) && /Unknown or disallowed function/i.test(err.message),
        `SEC-R11-002: ${apiName}() must throw controlled Error (not TypeError) for function "${fnName}"`
      );
    }
  }
  console.log('PASS: Check 18 - SEC-R11-002 own-property guard & null-prototype ALLOWED_FUNCTIONS');
}

// Check 19: SCI-R11-01 falsification — normalizeSignature() rejects non-positive/non-finite/non-numeric scale and malformed dimensions arrays
{
  const { parse, compile } = RealityExpressions;
  const ast = parse('x');
  const badSigs = [
    { x: { scale: -2 } },
    { x: { scale: 0 } },
    { x: { scale: NaN } },
    { x: { scale: Infinity } },
    { x: { scale: 'bad' } },
    { x: { dimensions: [1, 0] } },
    { x: { dimensions: [1, 0, 0, 0, 0, 0, NaN] } },
    { x: { dimensions: 'invalid' } }
  ];
  for (const badSig of badSigs) {
    assert.throws(
      () => compile(ast, badSig),
      err => err instanceof Error && !(err instanceof TypeError),
      `SCI-R11-01: compile() must reject malformed signature ${JSON.stringify(badSig)}`
    );
  }
  console.log('PASS: Check 19 - SCI-R11-01 normalizeSignature rejects invalid scale & malformed dimensions');
}

// Check 20: SCI-R11-02 falsification — evaluate() validates entry.unit even when entry.scale is supplied (parity with compile())
{
  const { parse, evaluate, compile } = RealityExpressions;
  const ast = parse('x + 2 [m]');
  assert.throws(
    () => compile(ast, { x: { scale: 2, unit: 'not_a_unit' } }),
    /Unrecognized unit identifier/i,
    'SCI-R11-02: compile() must reject unrecognized unit even with scale'
  );
  assert.throws(
    () => evaluate(ast, { x: { value: 5, scale: 2, unit: 'not_a_unit' } }),
    /Unrecognized unit identifier/i,
    'SCI-R11-02: evaluate() must reject unrecognized unit even when entry.scale is supplied'
  );
  console.log('PASS: Check 20 - SCI-R11-02 evaluate() validates entry.unit even when entry.scale is defined');
}

// Check 21: SCI-R12-001 falsification — normalizeSignature() must reject conflicting val.unit and val.dimensions
{
  const { parse, typeCheck, compile } = RealityExpressions;
  const ast = parse('x');
  const conflictingSig = { x: { unit: 'km', dimensions: [1, 0, 0, 0, 0, 0, 0] } };
  assert.throws(
    () => typeCheck(ast, conflictingSig),
    /Dimensional mismatch|conflict/i,
    'SCI-R12-001: typeCheck() must throw on conflicting unit (km) and dimensions (mass)'
  );
  assert.throws(
    () => compile(ast, conflictingSig),
    /Dimensional mismatch|conflict/i,
    'SCI-R12-001: compile() must throw on conflicting unit (km) and dimensions (mass)'
  );

  const consistentSig = { x: { unit: 'km', dimensions: [0, 1, 0, 0, 0, 0, 0] } };
  const tc = typeCheck(ast, consistentSig);
  assert.strictEqual(tc.valid, true, 'SCI-R12-001: typeCheck() must accept consistent unit and dimensions');
  const fn = compile(ast, consistentSig);
  assert.strictEqual(fn({ x: 2 }), 2000, 'SCI-R12-001: compile() must preserve km scale (1000) for consistent signature');
  console.log('PASS: Check 21 - SCI-R12-001 normalizeSignature() rejects conflicting unit & dimensions');
}

// Check 22: SCI-R12-002 falsification — compile() and evaluate() must validate entry.dimensions even when entry.unit is also present
{
  const { parse, compile, evaluate } = RealityExpressions;
  const ast = parse('d / t');
  const fn = compile(ast, { d: 'm', t: 's' });
  const badCtx = { d: { value: 10, unit: 'm', dimensions: [1, 0, 0, 0, 0, 0, 0] }, t: 2 };
  assert.throws(
    () => fn(badCtx),
    /dimensions|mismatch|conflict/i,
    'SCI-R12-002: compile() must throw dimensional mismatch when entry.dimensions conflicts with entry.unit/signature'
  );
  assert.throws(
    () => evaluate(ast, badCtx),
    /dimensions|mismatch|conflict/i,
    'SCI-R12-002: evaluate() must throw dimensional mismatch when entry.dimensions conflicts with entry.unit'
  );

  const goodCtx = { d: { value: 10, unit: 'm', dimensions: [0, 1, 0, 0, 0, 0, 0] }, t: 2 };
  assert.strictEqual(fn(goodCtx), 5, 'SCI-R12-002: compile() must succeed when entry.unit and entry.dimensions agree');
  assert.strictEqual(evaluate(ast, goodCtx), 5, 'SCI-R12-002: evaluate() must succeed when entry.unit and entry.dimensions agree');
  console.log('PASS: Check 22 - SCI-R12-002 compile() & evaluate() validate entry.dimensions alongside entry.unit');
}

// Check 23: SEC-R13-002 falsification — parseCompoundUnit() rejects unit scale overflow, underflow, and NaN
{
  const { parse, compile, parseCompoundUnit } = RealityExpressions;
  for (const badUnit of ['km^10000', 'mm^10000', 'km^10000/km^10000']) {
    assert.throws(
      () => parseCompoundUnit(badUnit),
      /overflow|underflow|finite|scale/i,
      `SEC-R13-002: parseCompoundUnit('${badUnit}') must throw on scale overflow/underflow/NaN`
    );
  }
  assert.throws(
    () => compile(parse('x'), { x: 'mm^10000' }),
    /overflow|underflow|finite|scale/i,
    "SEC-R13-002: compile(parse('x'), { x: 'mm^10000' }) must throw on unit scale underflow"
  );
  console.log('PASS: Check 23 - SEC-R13-002 parseCompoundUnit() rejects scale overflow/underflow/NaN');
}

// Check 24: SCI-R13-03 falsification — typeCheck(), evaluate(), and compile() reject defined non-string unit fields
{
  const { parse, typeCheck, evaluate, compile } = RealityExpressions;
  const ast = parse('x');
  for (const badUnit of [123, {}, [], true]) {
    assert.throws(
      () => typeCheck(ast, { x: { unit: badUnit } }),
      /unit.*string/i,
      `SCI-R13-03: typeCheck() must reject non-string unit=${JSON.stringify(badUnit)}`
    );
    assert.throws(
      () => evaluate(ast, { x: { value: 5, unit: badUnit } }),
      /unit.*string/i,
      `SCI-R13-03: evaluate() must reject non-string unit=${JSON.stringify(badUnit)}`
    );
    const fn = compile(ast, { x: 'm' });
    assert.throws(
      () => fn({ x: { value: 5, unit: badUnit } }),
      /unit.*string/i,
      `SCI-R13-03: compile() must reject non-string unit=${JSON.stringify(badUnit)}`
    );
  }
  console.log('PASS: Check 24 - SCI-R13-03 typeCheck(), evaluate(), and compile() reject non-string unit fields');
}

console.log('ALL 24 REALITY EXPRESSIONS & SI AST FALSIFICATION TESTS PASSED.');


