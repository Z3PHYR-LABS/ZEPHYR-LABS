/**
 * Zephyr Reality - SI Expressions & Bounded AST Engine
 *
 * Implements a strict, eval-free Pratt parser, dimensional type-checker,
 * and high-performance closure compiler for physical expressions with SI units.
 *
 * Primary References:
 * - BIPM SI Brochure (9th Edition) & NIST SP 330: 7 SI Base Quantities [M, L, T, I, Theta, N, J]
 * - Buckingham, E. (1914): Dimensional Homogeneity & Pi Theorem
 * - Pratt, V. R. (1973): Top Down Operator Precedence (No eval, O(N), stack-bounded)
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RealityExpressions = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // --- 1. SI Base Dimensions & Vectors ---
  // Indices: 0: Mass (kg), 1: Length (m), 2: Time (s), 3: Current (A),
  //          4: Temperature (K), 5: Amount (mol), 6: Luminosity (cd)
  const DIM_NAMES = Object.freeze(['M', 'L', 'T', 'I', 'Theta', 'N', 'J']);
  const DIM_COUNT = 7;
  const EPSILON = 1e-9;

  function createDimensions(m = 0, l = 0, t = 0, i = 0, th = 0, n = 0, j = 0) {
    return Object.freeze([m, l, t, i, th, n, j]);
  }

  const DIM_NONE = createDimensions(0, 0, 0, 0, 0, 0, 0); // Dimensionless / scalar
  const DIM_MASS = createDimensions(1, 0, 0, 0, 0, 0, 0); // kg
  const DIM_LENGTH = createDimensions(0, 1, 0, 0, 0, 0, 0); // m
  const DIM_TIME = createDimensions(0, 0, 1, 0, 0, 0, 0); // s
  const DIM_CURRENT = createDimensions(0, 0, 0, 1, 0, 0, 0); // A
  const DIM_TEMPERATURE = createDimensions(0, 0, 0, 0, 1, 0, 0); // K
  const DIM_AMOUNT = createDimensions(0, 0, 0, 0, 0, 1, 0); // mol
  const DIM_LUMINOSITY = createDimensions(0, 0, 0, 0, 0, 0, 1); // cd

  // Derived dimensions
  const DIM_VELOCITY = createDimensions(0, 1, -1, 0, 0, 0, 0); // m/s
  const DIM_ACCELERATION = createDimensions(0, 1, -2, 0, 0, 0, 0); // m/s^2
  const DIM_FORCE = createDimensions(1, 1, -2, 0, 0, 0, 0); // N = kg*m/s^2
  const DIM_ENERGY = createDimensions(1, 2, -2, 0, 0, 0, 0); // J = N*m
  const DIM_POWER = createDimensions(1, 2, -3, 0, 0, 0, 0); // W = J/s
  const DIM_PRESSURE = createDimensions(1, -1, -2, 0, 0, 0, 0); // Pa = N/m^2
  const DIM_FREQUENCY = createDimensions(0, 0, -1, 0, 0, 0, 0); // Hz = 1/s
  const DIM_SPRING_K = createDimensions(1, 0, -2, 0, 0, 0, 0); // N/m = kg/s^2
  const DIM_DAMPING_C = createDimensions(1, 0, -1, 0, 0, 0, 0); // N*s/m = kg/s
  const DIM_INERTIA = createDimensions(1, 2, 0, 0, 0, 0, 0); // kg*m^2
  const DIM_TORQUE = createDimensions(1, 2, -2, 0, 0, 0, 0); // N*m
  const DIM_ANGULAR_MOMENTUM = createDimensions(1, 2, -1, 0, 0, 0, 0); // J*s
  const DIM_GRAVITATIONAL_G = createDimensions(-1, 3, -2, 0, 0, 0, 0); // m^3/(kg*s^2)

  function isDimensionless(d) {
    if (!Array.isArray(d) || d.length !== DIM_COUNT) return false;
    for (let i = 0; i < DIM_COUNT; i++) {
      if (Math.abs(d[i]) > EPSILON) return false;
    }
    return true;
  }

  function dimsEqual(d1, d2) {
    if (!Array.isArray(d1) || !Array.isArray(d2) || d1.length !== DIM_COUNT || d2.length !== DIM_COUNT) {
      return false;
    }
    for (let i = 0; i < DIM_COUNT; i++) {
      if (Math.abs(d1[i] - d2[i]) > EPSILON) return false;
    }
    return true;
  }

  function snapDim(v) {
    const nearest = Math.round(v);
    if (Math.abs(v - nearest) <= EPSILON) return nearest === 0 ? 0 : nearest;
    return Math.round(v * 1e12) / 1e12;
  }

  function dimAdd(d1, d2) {
    const res = new Array(DIM_COUNT);
    for (let i = 0; i < DIM_COUNT; i++) {
      res[i] = snapDim(d1[i] + d2[i]);
    }
    return Object.freeze(res);
  }

  function dimSub(d1, d2) {
    const res = new Array(DIM_COUNT);
    for (let i = 0; i < DIM_COUNT; i++) {
      res[i] = snapDim(d1[i] - d2[i]);
    }
    return Object.freeze(res);
  }

  function dimScale(d, s) {
    if (!Number.isFinite(s)) throw new Error('Dimension scale factor must be a finite number');
    const res = new Array(DIM_COUNT);
    for (let i = 0; i < DIM_COUNT; i++) {
      res[i] = snapDim(d[i] * s);
    }
    return Object.freeze(res);
  }

  // Formatting dimensions into human-readable SI symbols
  function formatDimensions(d) {
    if (isDimensionless(d)) return '1';

    // Check against standard physical dimensions
    if (dimsEqual(d, DIM_FORCE)) return 'N';
    if (dimsEqual(d, DIM_ENERGY)) return 'J';
    if (dimsEqual(d, DIM_POWER)) return 'W';
    if (dimsEqual(d, DIM_PRESSURE)) return 'Pa';
    if (dimsEqual(d, DIM_FREQUENCY)) return 'Hz';
    if (dimsEqual(d, DIM_SPRING_K)) return 'N/m';
    if (dimsEqual(d, DIM_DAMPING_C)) return 'N*s/m';
    if (dimsEqual(d, DIM_VELOCITY)) return 'm/s';
    if (dimsEqual(d, DIM_ACCELERATION)) return 'm/s^2';
    if (dimsEqual(d, DIM_MASS)) return 'kg';
    if (dimsEqual(d, DIM_LENGTH)) return 'm';
    if (dimsEqual(d, DIM_TIME)) return 's';
    if (dimsEqual(d, DIM_CURRENT)) return 'A';
    if (dimsEqual(d, DIM_TEMPERATURE)) return 'K';
    if (dimsEqual(d, DIM_AMOUNT)) return 'mol';
    if (dimsEqual(d, DIM_LUMINOSITY)) return 'cd';

    const numSymbols = ['kg', 'm', 's', 'A', 'K', 'mol', 'cd'];
    const numerators = [];
    const denominators = [];

    for (let idx = 0; idx < DIM_COUNT; idx++) {
      const exp = d[idx];
      if (Math.abs(exp) < EPSILON) continue;
      const sym = numSymbols[idx];
      if (exp > 0) {
        numerators.push(exp === 1 ? sym : `${sym}^${exp}`);
      } else {
        const absExp = Math.abs(exp);
        denominators.push(absExp === 1 ? sym : `${sym}^${absExp}`);
      }
    }

    if (numerators.length === 0 && denominators.length === 0) return '1';
    const numPart = numerators.length > 0 ? numerators.join('*') : '1';
    if (denominators.length === 0) return numPart;
    const denPart = denominators.join('*');
    return `${numPart}/${denPart}`;
  }

  // --- 2. Unit Dictionary & Unit Parsing ---
  const BASE_UNITS = Object.freeze({
    // Dimensionless
    '': { scale: 1.0, dimensions: DIM_NONE },
    '1': { scale: 1.0, dimensions: DIM_NONE },
    'rad': { scale: 1.0, dimensions: DIM_NONE },
    'deg': { scale: Math.PI / 180, dimensions: DIM_NONE },

    // Length (m)
    'm': { scale: 1.0, dimensions: DIM_LENGTH },
    'km': { scale: 1000.0, dimensions: DIM_LENGTH },
    'dm': { scale: 0.1, dimensions: DIM_LENGTH },
    'cm': { scale: 0.01, dimensions: DIM_LENGTH },
    'mm': { scale: 0.001, dimensions: DIM_LENGTH },
    'um': { scale: 1e-6, dimensions: DIM_LENGTH },
    'µm': { scale: 1e-6, dimensions: DIM_LENGTH },
    'nm': { scale: 1e-9, dimensions: DIM_LENGTH },

    // Mass (kg)
    'kg': { scale: 1.0, dimensions: DIM_MASS },
    'g': { scale: 0.001, dimensions: DIM_MASS },
    'mg': { scale: 1e-6, dimensions: DIM_MASS },
    't': { scale: 1000.0, dimensions: DIM_MASS },

    // Time (s)
    's': { scale: 1.0, dimensions: DIM_TIME },
    'ms': { scale: 0.001, dimensions: DIM_TIME },
    'us': { scale: 1e-6, dimensions: DIM_TIME },
    'µs': { scale: 1e-6, dimensions: DIM_TIME },
    'ns': { scale: 1e-9, dimensions: DIM_TIME },
    'min': { scale: 60.0, dimensions: DIM_TIME },
    'h': { scale: 3600.0, dimensions: DIM_TIME },

    // Current (A)
    'A': { scale: 1.0, dimensions: DIM_CURRENT },
    'mA': { scale: 0.001, dimensions: DIM_CURRENT },
    'uA': { scale: 1e-6, dimensions: DIM_CURRENT },
    'µA': { scale: 1e-6, dimensions: DIM_CURRENT },

    // Temperature (K)
    'K': { scale: 1.0, dimensions: DIM_TEMPERATURE },

    // Amount (mol)
    'mol': { scale: 1.0, dimensions: DIM_AMOUNT },

    // Luminosity (cd)
    'cd': { scale: 1.0, dimensions: DIM_LUMINOSITY },

    // Derived units
    'N': { scale: 1.0, dimensions: DIM_FORCE },
    'kN': { scale: 1000.0, dimensions: DIM_FORCE },
    'mN': { scale: 0.001, dimensions: DIM_FORCE },

    'J': { scale: 1.0, dimensions: DIM_ENERGY },
    'kJ': { scale: 1000.0, dimensions: DIM_ENERGY },
    'mJ': { scale: 0.001, dimensions: DIM_ENERGY },

    'W': { scale: 1.0, dimensions: DIM_POWER },
    'kW': { scale: 1000.0, dimensions: DIM_POWER },
    'mW': { scale: 0.001, dimensions: DIM_POWER },

    'Pa': { scale: 1.0, dimensions: DIM_PRESSURE },
    'kPa': { scale: 1000.0, dimensions: DIM_PRESSURE },
    'MPa': { scale: 1e6, dimensions: DIM_PRESSURE },
    'bar': { scale: 1e5, dimensions: DIM_PRESSURE },

    'Hz': { scale: 1.0, dimensions: DIM_FREQUENCY },
    'kHz': { scale: 1000.0, dimensions: DIM_FREQUENCY },
    'MHz': { scale: 1e6, dimensions: DIM_FREQUENCY }
  });

  function parseCompoundUnit(rawUnitStr) {
    if (!rawUnitStr || typeof rawUnitStr !== 'string') {
      return { scale: 1.0, dimensions: DIM_NONE };
    }
    const str = rawUnitStr.trim();
    if (!str || str === '1' || str === '-') return { scale: 1.0, dimensions: DIM_NONE };

    // Direct lookup in known units
    if (Object.prototype.hasOwnProperty.call(BASE_UNITS, str)) {
      return BASE_UNITS[str];
    }

    // Parse product/division: e.g. "kg*m/s^2", "m/s", "N/m", "N*s/m", "kg*m^2"
    // Split on '/' to get numerator and denominator
    const parts = str.split('/');
    if (parts.length > 2) {
      throw new Error(`Invalid unit expression with multiple division slashes: "${str}"`);
    }

    function parseFactors(factorStr) {
      if (typeof factorStr !== 'string' || !factorStr.trim()) {
        throw new Error(`Invalid unit expression: empty factor in unit "${str}"`);
      }
      const rawTerms = factorStr.split('*');
      let totalScale = 1.0;
      let totalDims = DIM_NONE;

      for (const rawTerm of rawTerms) {
        const term = rawTerm.trim();
        if (!term) {
          throw new Error(`Invalid unit expression: empty multiplication term in unit "${str}"`);
        }
        if (term === '1') continue;
        // Match unit and optional exponent: e.g. "m^2" or "s^3" or "s"
        const m = term.match(/^([a-zA-Zµ_][a-zA-Z0-9µ_]*)(?:\^([+-]?[0-9]+(?:\.[0-9]+)?))?$/);
        if (!m) {
          throw new Error(`Invalid unit term: "${term}" in unit "${str}"`);
        }
        const unitName = m[1];
        const exponent = m[2] !== undefined ? parseFloat(m[2]) : 1.0;
        if (!Number.isFinite(exponent)) {
          throw new Error(`Invalid exponent in unit term: "${term}"`);
        }

        if (!Object.prototype.hasOwnProperty.call(BASE_UNITS, unitName)) {
          throw new Error(`Unrecognized unit identifier: "${unitName}"`);
        }
        const def = BASE_UNITS[unitName];
        const termScale = Math.pow(def.scale, exponent);
        if (!Number.isFinite(termScale) || termScale <= 0) {
          throw new Error(`Unit scale overflow or underflow in term "${term}" of unit "${str}".`);
        }
        totalScale *= Math.pow(def.scale, exponent);
        if (!Number.isFinite(totalScale) || totalScale <= 0) {
          throw new Error(`Unit scale overflow or underflow in unit "${str}".`);
        }
        totalDims = dimAdd(totalDims, dimScale(def.dimensions, exponent));
      }
      return { scale: totalScale, dimensions: totalDims };
    }

    const num = parseFactors(parts[0]);
    if (parts.length === 1) return num;

    const den = parseFactors(parts[1]);
    if (den.scale === 0) {
      throw new Error(`Unit scale zero in denominator: "${str}"`);
    }

    const finalScale = num.scale / den.scale;
    if (!Number.isFinite(finalScale) || finalScale <= 0) {
      throw new Error(`Unit scale overflow or underflow in compound unit "${str}".`);
    }

    return {
      scale: finalScale,
      dimensions: dimSub(num.dimensions, den.dimensions)
    };
  }

  // --- 3. Physical Constants & Functions Allowlist ---
  const CONSTANTS = Object.freeze({
    'pi': { value: Math.PI, dimensions: DIM_NONE },
    'e': { value: Math.E, dimensions: DIM_NONE },
    'g0': { value: 9.80665, dimensions: DIM_ACCELERATION },
    'g_0': { value: 9.80665, dimensions: DIM_ACCELERATION },
    'c': { value: 299792458, dimensions: DIM_VELOCITY },
    'c_0': { value: 299792458, dimensions: DIM_VELOCITY },
    'G': { value: 6.67430e-11, dimensions: DIM_GRAVITATIONAL_G },
    'eps0': { value: 8.8541878128e-12, dimensions: createDimensions(-1, -3, 4, 2, 0, 0, 0) }
  });

  const ALLOWED_FUNCTIONS = Object.freeze(Object.assign(Object.create(null), {
    // Trigonometric / transcendental: argument must be dimensionless, return is dimensionless
    'sin': { minArgs: 1, maxArgs: 1, fn: Math.sin, typeRule: 'transcendental' },
    'cos': { minArgs: 1, maxArgs: 1, fn: Math.cos, typeRule: 'transcendental' },
    'tan': { minArgs: 1, maxArgs: 1, fn: Math.tan, typeRule: 'transcendental' },
    'asin': { minArgs: 1, maxArgs: 1, fn: Math.asin, typeRule: 'transcendental' },
    'acos': { minArgs: 1, maxArgs: 1, fn: Math.acos, typeRule: 'transcendental' },
    'atan': { minArgs: 1, maxArgs: 1, fn: Math.atan, typeRule: 'transcendental' },
    'sinh': { minArgs: 1, maxArgs: 1, fn: Math.sinh, typeRule: 'transcendental' },
    'cosh': { minArgs: 1, maxArgs: 1, fn: Math.cosh, typeRule: 'transcendental' },
    'tanh': { minArgs: 1, maxArgs: 1, fn: Math.tanh, typeRule: 'transcendental' },
    'exp': { minArgs: 1, maxArgs: 1, fn: Math.exp, typeRule: 'transcendental' },
    'log': { minArgs: 1, maxArgs: 1, fn: Math.log, typeRule: 'transcendental' },
    'ln': { minArgs: 1, maxArgs: 1, fn: Math.log, typeRule: 'transcendental' },
    'log10': { minArgs: 1, maxArgs: 1, fn: Math.log10, typeRule: 'transcendental' },
    'log2': { minArgs: 1, maxArgs: 1, fn: Math.log2, typeRule: 'transcendental' },
    'floor': { minArgs: 1, maxArgs: 1, fn: Math.floor, typeRule: 'preserve' },
    'ceil': { minArgs: 1, maxArgs: 1, fn: Math.ceil, typeRule: 'preserve' },
    'round': { minArgs: 1, maxArgs: 1, fn: Math.round, typeRule: 'preserve' },
    'sign': { minArgs: 1, maxArgs: 1, fn: Math.sign, typeRule: 'dimensionless' },

    // Dimensional power / roots
    'sqrt': { minArgs: 1, maxArgs: 1, fn: Math.sqrt, typeRule: 'sqrt' },
    'cbrt': { minArgs: 1, maxArgs: 1, fn: Math.cbrt, typeRule: 'cbrt' },
    'abs': { minArgs: 1, maxArgs: 1, fn: Math.abs, typeRule: 'preserve' },

    // Multi-arg functions
    'min': { minArgs: 2, maxArgs: 8, fn: Math.min, typeRule: 'homogenous' },
    'max': { minArgs: 2, maxArgs: 8, fn: Math.max, typeRule: 'homogenous' },
    'hypot': { minArgs: 2, maxArgs: 6, fn: Math.hypot, typeRule: 'homogenous' },
    'atan2': { minArgs: 2, maxArgs: 2, fn: Math.atan2, typeRule: 'atan2' },
    'clamp': {
      minArgs: 3,
      maxArgs: 3,
      fn: (x, a, b) => Math.max(a, Math.min(b, x)),
      typeRule: 'homogenous'
    }
  }));

  // --- 4. Tokenizer (Lexer) ---
  const MAX_EXPRESSION_LENGTH = 4096;
  const MAX_TOKENS = 512;
  const MAX_AST_DEPTH = 32;
  const MAX_AST_NODES = 512;

  const FORBIDDEN_IDENTIFIERS = new Set(['__proto__', 'constructor', 'prototype', 'eval', 'Function', 'window', 'document', 'process', 'global', 'globalThis', 'require', 'import']);

  function tokenize(input) {
    if (typeof input !== 'string') {
      throw new Error(`Expression must be a string, got ${typeof input}`);
    }
    if (input.length > MAX_EXPRESSION_LENGTH) {
      throw new Error(`Expression string exceeds maximum length of ${MAX_EXPRESSION_LENGTH} characters`);
    }

    const tokens = [];
    const len = input.length;
    let pos = 0;

    while (pos < len) {
      const ch = input[pos];

      // Whitespace
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        pos++;
        continue;
      }

      // Numbers: digits with optional decimal and scientific notation (e.g. 1.25e-3)
      if ((ch >= '0' && ch <= '9') || (ch === '.' && pos + 1 < len && input[pos + 1] >= '0' && input[pos + 1] <= '9')) {
        const start = pos;
        let hasDot = ch === '.';
        let hasExp = false;
        pos++;

        while (pos < len) {
          const c = input[pos];
          if (c >= '0' && c <= '9') {
            pos++;
          } else if (c === '.' && !hasDot && !hasExp) {
            hasDot = true;
            pos++;
          } else if ((c === 'e' || c === 'E') && !hasExp) {
            hasExp = true;
            pos++;
            if (pos < len && (input[pos] === '+' || input[pos] === '-')) {
              pos++;
            }
            if (pos >= len || input[pos] < '0' || input[pos] > '9') {
              throw new Error(`Invalid numeric literal: "${input.slice(start, pos)}" (missing exponent digits)`);
            }
          } else {
            break;
          }
        }

        const numStr = input.slice(start, pos);
        const val = parseFloat(numStr);
        if (!Number.isFinite(val)) {
          throw new Error(`Invalid numeric literal: "${numStr}"`);
        }

        tokens.push({ type: 'NUMBER', value: val, raw: numStr, pos: start });
        if (tokens.length > MAX_TOKENS) {
          throw new Error(`Expression exceeds maximum token count of ${MAX_TOKENS}`);
        }
        continue;
      }

      // Bracketed unit: [kg*m/s^2]
      if (ch === '[') {
        const start = pos;
        pos++;
        const end = input.indexOf(']', pos);
        if (end === -1) {
          throw new Error(`Unterminated unit bracket '[' at position ${start}`);
        }
        const unitContent = input.slice(pos, end).trim();
        pos = end + 1;
        tokens.push({ type: 'UNIT', value: unitContent, pos: start });
        if (tokens.length > MAX_TOKENS) {
          throw new Error(`Expression exceeds maximum token count of ${MAX_TOKENS}`);
        }
        continue;
      }

      // Identifiers: variables, constants, functions
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
        const start = pos;
        pos++;
        while (pos < len) {
          const c = input[pos];
          if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_') {
            pos++;
          } else {
            break;
          }
        }
        const name = input.slice(start, pos);
        if (FORBIDDEN_IDENTIFIERS.has(name)) {
          throw new Error(`Forbidden identifier "${name}" rejected for security.`);
        }
        tokens.push({ type: 'IDENTIFIER', value: name, pos: start });
        if (tokens.length > MAX_TOKENS) {
          throw new Error(`Expression exceeds maximum token count of ${MAX_TOKENS}`);
        }
        continue;
      }

      // Multi-character operators
      const two = input.slice(pos, pos + 2);
      if (two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '**') {
        tokens.push({ type: 'OPERATOR', value: two, pos });
        if (tokens.length > MAX_TOKENS) {
          throw new Error(`Expression exceeds maximum token count of ${MAX_TOKENS}`);
        }
        pos += 2;
        continue;
      }

      // Single-character punctuation and operators
      if ('+-*/%^(),?:<>'.includes(ch)) {
        tokens.push({ type: ch === '(' ? 'LPAREN' : ch === ')' ? 'RPAREN' : ch === ',' ? 'COMMA' : 'OPERATOR', value: ch, pos });
        if (tokens.length > MAX_TOKENS) {
          throw new Error(`Expression exceeds maximum token count of ${MAX_TOKENS}`);
        }
        pos++;
        continue;
      }

      throw new Error(`Illegal character "${ch}" at position ${pos}`);
    }

    tokens.push({ type: 'EOF', value: '', pos: len });
    return tokens;
  }

  // --- 5. Pratt Parser ---
  // Binding powers:
  const BP_CONDITIONAL = 10;
  const BP_EQUALITY = 20;
  const BP_RELATIONAL = 30;
  const BP_ADDITIVE = 40;
  const BP_MULTIPLICATIVE = 50;
  const BP_UNARY = 60;
  const BP_EXPONENT = 70;
  const BP_UNIT = 80;

  function getInfixBindingPower(token) {
    if (!token || token.type !== 'OPERATOR') return 0;
    const op = token.value;
    if (op === '?') return BP_CONDITIONAL;
    if (op === '==' || op === '!=') return BP_EQUALITY;
    if (op === '<' || op === '<=' || op === '>' || op === '>=') return BP_RELATIONAL;
    if (op === '+' || op === '-') return BP_ADDITIVE;
    if (op === '*' || op === '/' || op === '%') return BP_MULTIPLICATIVE;
    if (op === '^' || op === '**') return BP_EXPONENT;
    return 0;
  }

  function parseExpression(input) {
    const tokens = tokenize(input);
    let tokenIdx = 0;
    let nodeCount = 0;

    function peek() {
      return tokens[tokenIdx];
    }

    function consume(expectedType, expectedValue) {
      const tok = tokens[tokenIdx];
      if (expectedType && tok.type !== expectedType) {
        throw new Error(`Expected token type ${expectedType} but got ${tok.type} ("${tok.value}") at position ${tok.pos}`);
      }
      if (expectedValue !== undefined && tok.value !== expectedValue) {
        throw new Error(`Expected "${expectedValue}" but got "${tok.value}" at position ${tok.pos}`);
      }
      tokenIdx++;
      return tok;
    }

    function parsePrefix(depth) {
      if (depth > MAX_AST_DEPTH) {
        throw new Error(`Maximum expression nesting depth of ${MAX_AST_DEPTH} exceeded`);
      }
      if (++nodeCount > MAX_AST_NODES) {
        throw new Error(`Maximum AST node count of ${MAX_AST_NODES} exceeded`);
      }

      const tok = peek();

      // Parenthesized expression: (expr)
      if (tok.type === 'LPAREN') {
        consume('LPAREN');
        const expr = parseSubExpr(0, depth + 1);
        consume('RPAREN', ')');
        return expr;
      }

      // Unary operators: + or -
      if (tok.type === 'OPERATOR' && (tok.value === '+' || tok.value === '-')) {
        consume('OPERATOR');
        const argument = parseSubExpr(BP_UNARY, depth + 1);
        return Object.freeze({
          type: 'UnaryOp',
          op: tok.value,
          argument
        });
      }

      // Number literal, possibly followed by [unit]
      if (tok.type === 'NUMBER') {
        consume('NUMBER');
        let unitDef = { scale: 1.0, dimensions: DIM_NONE };
        let rawUnit = '';
        if (peek().type === 'UNIT') {
          const unitTok = consume('UNIT');
          rawUnit = unitTok.value;
          unitDef = parseCompoundUnit(rawUnit);
        }
        return Object.freeze({
          type: 'Number',
          value: tok.value,
          rawUnit,
          dimensions: unitDef.dimensions,
          scale: unitDef.scale
        });
      }

      // Identifier or Function call
      if (tok.type === 'IDENTIFIER') {
        consume('IDENTIFIER');
        const name = tok.value;

        // Function call: name(args)
        if (peek().type === 'LPAREN') {
          consume('LPAREN');
          const args = [];
          if (peek().type !== 'RPAREN') {
            args.push(parseSubExpr(0, depth + 1));
            while (peek().type === 'COMMA') {
              consume('COMMA');
              args.push(parseSubExpr(0, depth + 1));
            }
          }
          consume('RPAREN', ')');

          if (!Object.prototype.hasOwnProperty.call(ALLOWED_FUNCTIONS, name)) {
            throw new Error(`Unknown or disallowed function: "${name}"`);
          }
          const fnSpec = ALLOWED_FUNCTIONS[name];
          if (args.length < fnSpec.minArgs || args.length > fnSpec.maxArgs) {
            throw new Error(`Function "${name}" expects between ${fnSpec.minArgs} and ${fnSpec.maxArgs} arguments, got ${args.length}`);
          }

          return Object.freeze({
            type: 'FunctionCall',
            name,
            args: Object.freeze(args)
          });
        }

        // Variable or constant identifier
        return Object.freeze({
          type: 'Identifier',
          name
        });
      }

      throw new Error(`Unexpected token ${tok.type} ("${tok.value}") at position ${tok.pos}`);
    }

    function parseSubExpr(minBp, depth) {
      if (depth > MAX_AST_DEPTH) {
        throw new Error(`Maximum expression nesting depth of ${MAX_AST_DEPTH} exceeded`);
      }

      let left = parsePrefix(depth);

      // Unit attachment to identifier or parenthesis: expr[unit]
      if (peek().type === 'UNIT') {
        const uTok = consume('UNIT');
        const unitDef = parseCompoundUnit(uTok.value);
        left = Object.freeze({
          type: 'UnitAttachment',
          argument: left,
          rawUnit: uTok.value,
          scale: unitDef.scale,
          dimensions: unitDef.dimensions
        });
      }

      while (true) {
        const tok = peek();
        if (tok.type !== 'OPERATOR') break;

        const bp = getInfixBindingPower(tok);
        if (bp <= 0 || bp < minBp) break;

        // Exponentiation ^ or ** is right-associative: recurse with bp
        const isRightAssoc = tok.value === '^' || tok.value === '**';
        const nextMinBp = isRightAssoc ? bp : bp + 1;

        // Conditional ternary: cond ? then : else
        if (tok.value === '?') {
          consume('OPERATOR', '?');
          const consequent = parseSubExpr(0, depth + 1);
          consume('OPERATOR', ':');
          const alternate = parseSubExpr(bp, depth + 1);
          left = Object.freeze({
            type: 'Conditional',
            test: left,
            consequent,
            alternate
          });
          continue;
        }

        consume('OPERATOR');
        const right = parseSubExpr(nextMinBp, depth + 1);

        if (++nodeCount > MAX_AST_NODES) {
          throw new Error(`Maximum AST node count of ${MAX_AST_NODES} exceeded`);
        }

        left = Object.freeze({
          type: 'BinaryOp',
          op: tok.value,
          left,
          right
        });
      }

      return left;
    }

    const ast = parseSubExpr(0, 1);
    if (peek().type !== 'EOF') {
      const remaining = peek();
      throw new Error(`Unexpected extra tokens starting at position ${remaining.pos}: "${remaining.value}"`);
    }

    return ast;
  }

  // --- 6. Dimensional Type Checking ---
  function normalizeSignature(sig) {
    const res = Object.create(null);
    if (!sig || typeof sig !== 'object') return res;

    for (const key of Object.keys(sig)) {
      if (FORBIDDEN_IDENTIFIERS.has(key)) continue;
      const val = sig[key];
      if (Array.isArray(val)) {
        if (val.length !== DIM_COUNT || !val.every(Number.isFinite)) {
          throw new Error(`Invalid dimensions for signature variable "${key}": expected array of ${DIM_COUNT} finite numbers.`);
        }
        res[key] = { dimensions: Object.freeze([...val]), scale: 1.0 };
      } else if (typeof val === 'string') {
        const u = parseCompoundUnit(val);
        res[key] = { dimensions: u.dimensions, scale: u.scale };
      } else if (val && typeof val === 'object') {
        if (val.unit !== undefined && val.unit !== null && typeof val.unit !== 'string') {
          throw new Error(`Invalid unit for signature variable "${key}": Unit must be a string.`);
        }
        const parsed = typeof val.unit === 'string' ? parseCompoundUnit(val.unit) : null;
        if (val.dimensions !== undefined) {
          if (!Array.isArray(val.dimensions) || val.dimensions.length !== DIM_COUNT || !val.dimensions.every(Number.isFinite)) {
            throw new Error(`Invalid dimensions for signature variable "${key}": expected array of ${DIM_COUNT} finite numbers.`);
          }
          if (parsed && !dimsEqual(parsed.dimensions, val.dimensions)) {
            throw new Error(`Dimensional mismatch for signature variable "${key}": unit [${val.unit}] has dimensions [${formatDimensions(parsed.dimensions)}], which conflicts with explicit dimensions [${formatDimensions(val.dimensions)}].`);
          }
        }
        if (val.scale !== undefined) {
          if (typeof val.scale !== 'number' || !Number.isFinite(val.scale) || val.scale <= 0) {
            throw new Error(`Invalid scale factor for signature variable "${key}": expected finite positive number, got ${String(val.scale)}.`);
          }
        }
        const d = val.dimensions !== undefined ? val.dimensions : (parsed ? parsed.dimensions : DIM_NONE);
        const s = val.scale !== undefined ? val.scale : (parsed ? parsed.scale : 1.0);
        res[key] = { dimensions: Object.freeze([...d]), scale: s };
      }
    }
    return res;
  }

  function typeCheck(ast, signature) {
    const sig = normalizeSignature(signature);

    function checkNode(node) {
      if (!node || typeof node !== 'object') {
        throw new Error('Invalid AST node in typeCheck');
      }

      switch (node.type) {
        case 'Number': {
          return { dimensions: node.dimensions, isConstant: true, constValue: node.value * node.scale };
        }

        case 'Identifier': {
          const name = node.name;
          if (Object.prototype.hasOwnProperty.call(sig, name)) {
            return { dimensions: sig[name].dimensions, isConstant: false };
          }
          if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) {
            const c = CONSTANTS[name];
            return { dimensions: c.dimensions, isConstant: true, constValue: c.value };
          }
          throw new Error(`Dimensional check failed: undefined variable "${name}" not found in context signature.`);
        }

        case 'UnaryOp': {
          const arg = checkNode(node.argument);
          return {
            dimensions: arg.dimensions,
            isConstant: arg.isConstant,
            constValue: arg.isConstant ? (node.op === '-' ? -arg.constValue : arg.constValue) : undefined
          };
        }

        case 'UnitAttachment': {
          const arg = checkNode(node.argument);
          if (!isDimensionless(arg.dimensions)) {
            throw new Error(`Cannot attach unit [${node.rawUnit}] to expression that already has dimensions [${formatDimensions(arg.dimensions)}]`);
          }
          return {
            dimensions: node.dimensions,
            isConstant: arg.isConstant,
            constValue: arg.isConstant ? arg.constValue * node.scale : undefined
          };
        }

        case 'BinaryOp': {
          const left = checkNode(node.left);
          const right = checkNode(node.right);
          const op = node.op;

          // Addition and subtraction require identical physical dimensions
          if (op === '+' || op === '-') {
            if (!dimsEqual(left.dimensions, right.dimensions)) {
              throw new Error(
                `Dimensional mismatch in "${op}": cannot combine ${formatDimensions(left.dimensions)} and ${formatDimensions(right.dimensions)}`
              );
            }
            return {
              dimensions: left.dimensions,
              isConstant: left.isConstant && right.isConstant,
              constValue: left.isConstant && right.isConstant ? (op === '+' ? left.constValue + right.constValue : left.constValue - right.constValue) : undefined
            };
          }

          // Multiplication adds dimension vectors
          if (op === '*') {
            return {
              dimensions: dimAdd(left.dimensions, right.dimensions),
              isConstant: left.isConstant && right.isConstant,
              constValue: left.isConstant && right.isConstant ? left.constValue * right.constValue : undefined
            };
          }

          // Division subtracts dimension vectors
          if (op === '/') {
            if (right.isConstant && right.constValue === 0) {
              throw new Error('Compile-time division by zero detected in expression');
            }
            return {
              dimensions: dimSub(left.dimensions, right.dimensions),
              isConstant: left.isConstant && right.isConstant,
              constValue: left.isConstant && right.isConstant ? left.constValue / right.constValue : undefined
            };
          }

          // Modulo requires identical dimensions (and preserves them)
          if (op === '%') {
            if (right.isConstant && right.constValue === 0) {
              throw new Error('Compile-time modulo by zero detected in expression');
            }
            if (!dimsEqual(left.dimensions, right.dimensions)) {
              throw new Error(`Dimensional mismatch in modulo "%": operands must have identical dimensions`);
            }
            return {
              dimensions: left.dimensions,
              isConstant: left.isConstant && right.isConstant,
              constValue: left.isConstant && right.isConstant ? left.constValue % right.constValue : undefined
            };
          }

          // Exponentiation ^ or **
          if (op === '^' || op === '**') {
            if (!isDimensionless(right.dimensions)) {
              throw new Error(
                `Dimensional mismatch in exponentiation: exponent must be dimensionless, got ${formatDimensions(right.dimensions)}`
              );
            }
            if (isDimensionless(left.dimensions)) {
              return {
                dimensions: DIM_NONE,
                isConstant: left.isConstant && right.isConstant,
                constValue: left.isConstant && right.isConstant ? Math.pow(left.constValue, right.constValue) : undefined
              };
            }
            // If base has dimensions, the exponent must be a constant number
            if (!right.isConstant || typeof right.constValue !== 'number' || !Number.isFinite(right.constValue)) {
              throw new Error('Base with physical dimensions can only be raised to a constant scalar power.');
            }
            return {
              dimensions: dimScale(left.dimensions, right.constValue),
              isConstant: left.isConstant,
              constValue: left.isConstant ? Math.pow(left.constValue, right.constValue) : undefined
            };
          }

          // Comparisons (<, <=, >, >=, ==, !=) require identical dimensions and return dimensionless boolean
          if (['<', '<=', '>', '>=', '==', '!='].includes(op)) {
            if (!dimsEqual(left.dimensions, right.dimensions)) {
              throw new Error(`Dimensional mismatch in comparison "${op}": cannot compare ${formatDimensions(left.dimensions)} with ${formatDimensions(right.dimensions)}`);
            }
            return { dimensions: DIM_NONE, isConstant: left.isConstant && right.isConstant };
          }

          throw new Error(`Unsupported binary operator: "${op}"`);
        }

        case 'Conditional': {
          const test = checkNode(node.test);
          const cons = checkNode(node.consequent);
          const alt = checkNode(node.alternate);

          if (!isDimensionless(test.dimensions)) {
            throw new Error(`Conditional test expression must be dimensionless, got ${formatDimensions(test.dimensions)}`);
          }
          if (!dimsEqual(cons.dimensions, alt.dimensions)) {
            throw new Error(`Conditional branches must have identical dimensions, got ${formatDimensions(cons.dimensions)} and ${formatDimensions(alt.dimensions)}`);
          }
          return { dimensions: cons.dimensions, isConstant: false };
        }

        case 'FunctionCall': {
          if (!Object.prototype.hasOwnProperty.call(ALLOWED_FUNCTIONS, node.name)) {
            throw new Error(`Unknown or disallowed function: "${node.name}"`);
          }
          const spec = ALLOWED_FUNCTIONS[node.name];
          const argChecks = node.args.map(a => checkNode(a));

          if (spec.typeRule === 'transcendental') {
            const arg = argChecks[0];
            if (!isDimensionless(arg.dimensions)) {
              throw new Error(
                `Dimensional mismatch: function "${node.name}" requires dimensionless argument, got ${formatDimensions(arg.dimensions)}`
              );
            }
            return {
              dimensions: DIM_NONE,
              isConstant: arg.isConstant,
              constValue: arg.isConstant ? spec.fn(arg.constValue) : undefined
            };
          }

          if (spec.typeRule === 'sqrt') {
            const arg = argChecks[0];
            return {
              dimensions: dimScale(arg.dimensions, 0.5),
              isConstant: arg.isConstant,
              constValue: arg.isConstant ? Math.sqrt(arg.constValue) : undefined
            };
          }

          if (spec.typeRule === 'cbrt') {
            const arg = argChecks[0];
            return {
              dimensions: dimScale(arg.dimensions, 1 / 3),
              isConstant: arg.isConstant,
              constValue: arg.isConstant ? Math.cbrt(arg.constValue) : undefined
            };
          }

          if (spec.typeRule === 'preserve') {
            const arg = argChecks[0];
            return {
              dimensions: arg.dimensions,
              isConstant: arg.isConstant,
              constValue: arg.isConstant ? spec.fn(arg.constValue) : undefined
            };
          }

          if (spec.typeRule === 'dimensionless') {
            const arg = argChecks[0];
            return {
              dimensions: DIM_NONE,
              isConstant: arg.isConstant,
              constValue: arg.isConstant ? spec.fn(arg.constValue) : undefined
            };
          }

          if (spec.typeRule === 'homogenous') {
            const first = argChecks[0];
            for (let i = 1; i < argChecks.length; i++) {
              if (!dimsEqual(first.dimensions, argChecks[i].dimensions)) {
                throw new Error(
                  `Dimensional mismatch: all arguments to "${node.name}" must have identical dimensions, got ${formatDimensions(first.dimensions)} and ${formatDimensions(argChecks[i].dimensions)}`
                );
              }
            }
            return {
              dimensions: first.dimensions,
              isConstant: argChecks.every(a => a.isConstant),
              constValue: argChecks.every(a => a.isConstant) ? spec.fn(...argChecks.map(a => a.constValue)) : undefined
            };
          }

          if (spec.typeRule === 'atan2') {
            const y = argChecks[0];
            const x = argChecks[1];
            if (!dimsEqual(y.dimensions, x.dimensions)) {
              throw new Error(
                `Dimensional mismatch in atan2(y, x): y (${formatDimensions(y.dimensions)}) and x (${formatDimensions(x.dimensions)}) must have identical dimensions`
              );
            }
            return {
              dimensions: DIM_NONE,
              isConstant: y.isConstant && x.isConstant,
              constValue: y.isConstant && x.isConstant ? Math.atan2(y.constValue, x.constValue) : undefined
            };
          }

          throw new Error(`Unhandled function typeRule: "${spec.typeRule}"`);
        }

        default:
          throw new Error(`Unknown AST node type: "${node.type}"`);
      }
    }

    const result = checkNode(ast);
    return {
      valid: true,
      dimensions: result.dimensions,
      formattedDimensions: formatDimensions(result.dimensions)
    };
  }

  // --- 7. Evaluator (No eval, Step-Bounded Interpreter) ---
  const MAX_EVAL_STEPS = 10000;

  function evaluate(ast, context = {}) {
    let steps = 0;

    function getVarValue(name) {
      if (FORBIDDEN_IDENTIFIERS.has(name)) {
        throw new Error(`Access to forbidden identifier "${name}" rejected.`);
      }
      if (context && Object.prototype.hasOwnProperty.call(context, name)) {
        const entry = context[name];
        if (typeof entry === 'number' && Number.isFinite(entry)) {
          return entry;
        }
        if (entry && typeof entry === 'object' && typeof entry.value === 'number' && Number.isFinite(entry.value)) {
          if (entry.scale !== undefined) {
            if (typeof entry.scale !== 'number' || !Number.isFinite(entry.scale) || entry.scale <= 0) {
              throw new Error(`Invalid scale factor for context variable "${name}": expected finite positive number, got ${String(entry.scale)}.`);
            }
          }
          if (entry.unit !== undefined && entry.unit !== null && typeof entry.unit !== 'string') {
            throw new Error(`Invalid unit for context variable "${name}": Unit must be a string.`);
          }
          // Validate unit string even when explicit scale is provided (parity with compile())
          const parsedUnit = typeof entry.unit === 'string' ? parseCompoundUnit(entry.unit) : null;
          if (entry.dimensions !== undefined) {
            if (!Array.isArray(entry.dimensions) || entry.dimensions.length !== DIM_COUNT || !entry.dimensions.every(Number.isFinite)) {
              throw new Error(`Invalid dimensions for context variable "${name}": expected array of ${DIM_COUNT} finite numbers.`);
            }
            if (parsedUnit && !dimsEqual(parsedUnit.dimensions, entry.dimensions)) {
              throw new Error(`Dimensional mismatch for context variable "${name}": unit [${entry.unit}] has dimensions [${formatDimensions(parsedUnit.dimensions)}], which conflicts with explicit dimensions [${formatDimensions(entry.dimensions)}].`);
            }
          }
          const scale = entry.scale !== undefined ? entry.scale : (parsedUnit ? parsedUnit.scale : 1.0);
          const res = entry.value * scale;
          if (!Number.isFinite(res)) {
            throw new Error(`Context variable "${name}" scaled value produced non-finite or overflowing result: ${res}`);
          }
          return res;
        }
      }
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) {
        return CONSTANTS[name].value;
      }
      throw new Error(`Runtime evaluation error: variable "${name}" is undefined or non-finite in context.`);
    }

    function evalNode(node) {
      if (++steps > MAX_EVAL_STEPS) {
        throw new Error(`Maximum evaluation step limit of ${MAX_EVAL_STEPS} exceeded.`);
      }

      switch (node.type) {
        case 'Number': {
          return node.value * node.scale;
        }

        case 'Identifier': {
          return getVarValue(node.name);
        }

        case 'UnaryOp': {
          const val = evalNode(node.argument);
          return node.op === '-' ? -val : +val;
        }

        case 'UnitAttachment': {
          const val = evalNode(node.argument);
          const res = val * node.scale;
          if (!Number.isFinite(res)) {
            throw new Error(`Unit attachment [${node.rawUnit}] scaling produced non-finite or overflowing result: ${res}`);
          }
          return res;
        }

        case 'BinaryOp': {
          const left = evalNode(node.left);
          const right = evalNode(node.right);
          const op = node.op;

          if (op === '+') {
            const res = left + right;
            if (!Number.isFinite(res)) throw new Error('Addition produced non-finite or overflowing result.');
            return res;
          }
          if (op === '-') {
            const res = left - right;
            if (!Number.isFinite(res)) throw new Error('Subtraction produced non-finite or overflowing result.');
            return res;
          }
          if (op === '*') {
            const res = left * right;
            if (!Number.isFinite(res)) throw new Error('Multiplication produced non-finite or overflowing result.');
            return res;
          }
          if (op === '/') {
            if (right === 0) throw new Error('Division by zero in physical expression evaluation.');
            const res = left / right;
            if (!Number.isFinite(res)) throw new Error('Division produced non-finite or overflowing result.');
            return res;
          }
          if (op === '%') {
            if (right === 0) throw new Error('Modulo by zero in physical expression evaluation.');
            const res = left % right;
            if (!Number.isFinite(res)) throw new Error('Modulo produced non-finite result.');
            return res;
          }
          if (op === '^' || op === '**') {
            const res = Math.pow(left, right);
            if (!Number.isFinite(res)) throw new Error('Exponentiation produced non-finite or imaginary result.');
            return res;
          }
          if (op === '==') return left === right ? 1 : 0;
          if (op === '!=') return left !== right ? 1 : 0;
          if (op === '<') return left < right ? 1 : 0;
          if (op === '<=') return left <= right ? 1 : 0;
          if (op === '>') return left > right ? 1 : 0;
          if (op === '>=') return left >= right ? 1 : 0;

          throw new Error(`Unsupported binary operator: "${op}"`);
        }

        case 'Conditional': {
          const test = evalNode(node.test);
          return test ? evalNode(node.consequent) : evalNode(node.alternate);
        }

        case 'FunctionCall': {
          if (!Object.prototype.hasOwnProperty.call(ALLOWED_FUNCTIONS, node.name)) {
            throw new Error(`Unknown or disallowed function: "${node.name}"`);
          }
          const spec = ALLOWED_FUNCTIONS[node.name];
          const argVals = node.args.map(a => evalNode(a));

          if (node.name === 'sqrt' && argVals[0] < 0) {
            throw new Error(`Invalid argument for sqrt: negative value (${argVals[0]})`);
          }
          if ((node.name === 'log' || node.name === 'ln' || node.name === 'log10' || node.name === 'log2') && argVals[0] <= 0) {
            throw new Error(`Invalid argument for logarithm: non-positive value (${argVals[0]})`);
          }

          const res = spec.fn(...argVals);
          if (!Number.isFinite(res)) {
            throw new Error(`Function "${node.name}" produced non-finite result (${res})`);
          }
          return res;
        }

        default:
          throw new Error(`Unknown node type: "${node.type}"`);
      }
    }

    const value = evalNode(ast);
    if (!Number.isFinite(value)) {
      throw new Error(`Expression evaluated to non-finite numerical result: ${value}`);
    }
    return value;
  }

  // --- 8. High-Performance Closure Compiler (NO eval, JIT-Friendly Closures) ---
  function compile(ast, signature = {}) {
    // 1. Run static dimensional type-check to prove physical correctness
    const check = typeCheck(ast, signature);
    const dimensions = check.dimensions;
    const sig = normalizeSignature(signature);

    // 2. Build recursive closure tree
    function compileNode(node) {
      switch (node.type) {
        case 'Number': {
          const val = node.value * node.scale;
          return () => val;
        }

        case 'Identifier': {
          const name = node.name;
          if (Object.prototype.hasOwnProperty.call(sig, name)) {
            const sigEntry = sig[name];
            const sigScale = sigEntry.scale;
            const sigDims = sigEntry.dimensions;

            function resolveObjectValue(entry) {
              let sc = sigScale;
              const hasExplicitScale = entry.scale !== undefined;
              if (hasExplicitScale) {
                if (typeof entry.scale !== 'number' || !Number.isFinite(entry.scale) || entry.scale <= 0) {
                  throw new Error(`Invalid scale factor for context variable "${name}": expected finite positive number, got ${String(entry.scale)}.`);
                }
              }
              if (entry.unit !== undefined && entry.unit !== null && typeof entry.unit !== 'string') {
                throw new Error(`Invalid unit for context variable "${name}": Unit must be a string.`);
              }
              if (typeof entry.unit === 'string') {
                const u = parseCompoundUnit(entry.unit);
                if (!dimsEqual(u.dimensions, sigDims)) {
                  throw new Error(`Context variable "${name}" supplied unit [${entry.unit}] with dimensions [${formatDimensions(u.dimensions)}], which does not match signature dimensions [${formatDimensions(sigDims)}].`);
                }
                sc = hasExplicitScale ? entry.scale : u.scale;
              } else if (hasExplicitScale) {
                sc = entry.scale;
              }
              if (entry.dimensions !== undefined) {
                if (!Array.isArray(entry.dimensions) || entry.dimensions.length !== DIM_COUNT || !entry.dimensions.every(Number.isFinite)) {
                  throw new Error(`Invalid dimensions for context variable "${name}": expected array of ${DIM_COUNT} finite numbers.`);
                }
                if (!dimsEqual(entry.dimensions, sigDims)) {
                  throw new Error(`Context variable "${name}" supplied dimensions [${formatDimensions(entry.dimensions)}], which does not match signature dimensions [${formatDimensions(sigDims)}].`);
                }
              }
              const res = entry.value * sc;
              if (!Number.isFinite(res)) {
                throw new Error(`Context variable "${name}" value scaled to SI produced non-finite or overflowing result: ${res}`);
              }
              return res;
            }

            if (sigScale === 1.0) {
              return (ctx) => {
                if (!ctx || typeof ctx !== 'object') {
                  throw new Error('Evaluation context must be an object.');
                }
                if (!Object.prototype.hasOwnProperty.call(ctx, name)) {
                  throw new Error(`Variable "${name}" is missing or not a finite number.`);
                }
                const v = ctx[name];
                if (typeof v === 'number' && Number.isFinite(v)) return v;
                if (v && typeof v === 'object' && typeof v.value === 'number' && Number.isFinite(v.value)) {
                  return resolveObjectValue(v);
                }
                throw new Error(`Variable "${name}" is missing or not a finite number.`);
              };
            }
            return (ctx) => {
              if (!ctx || typeof ctx !== 'object') {
                throw new Error('Evaluation context must be an object.');
              }
              if (!Object.prototype.hasOwnProperty.call(ctx, name)) {
                throw new Error(`Variable "${name}" is missing or not a finite number.`);
              }
              const v = ctx[name];
              if (typeof v === 'number' && Number.isFinite(v)) {
                const res = v * sigScale;
                if (!Number.isFinite(res)) {
                  throw new Error(`Context variable "${name}" value scaled to SI produced non-finite or overflowing result: ${res}`);
                }
                return res;
              }
              if (v && typeof v === 'object' && typeof v.value === 'number' && Number.isFinite(v.value)) {
                return resolveObjectValue(v);
              }
              throw new Error(`Variable "${name}" is missing or not a finite number.`);
            };
          }
          if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) {
            const val = CONSTANTS[name].value;
            return () => val;
          }
          throw new Error(`Variable "${name}" is undefined in signature.`);
        }

        case 'UnaryOp': {
          const arg = compileNode(node.argument);
          if (node.op === '-') return (ctx) => -arg(ctx);
          return (ctx) => +arg(ctx);
        }

        case 'UnitAttachment': {
          const arg = compileNode(node.argument);
          const sc = node.scale;
          return (ctx) => {
            const v = arg(ctx);
            const res = v * sc;
            if (!Number.isFinite(res)) {
              throw new Error(`Unit attachment [${node.rawUnit}] scaling produced non-finite or overflowing result: ${res}`);
            }
            return res;
          };
        }

        case 'BinaryOp': {
          const left = compileNode(node.left);
          const right = compileNode(node.right);
          const op = node.op;

          if (op === '+') {
            return (ctx) => {
              const res = left(ctx) + right(ctx);
              if (!Number.isFinite(res)) throw new Error('Addition produced non-finite or overflowing result.');
              return res;
            };
          }
          if (op === '-') {
            return (ctx) => {
              const res = left(ctx) - right(ctx);
              if (!Number.isFinite(res)) throw new Error('Subtraction produced non-finite or overflowing result.');
              return res;
            };
          }
          if (op === '*') {
            return (ctx) => {
              const res = left(ctx) * right(ctx);
              if (!Number.isFinite(res)) throw new Error('Multiplication produced non-finite or overflowing result.');
              return res;
            };
          }
          if (op === '/') {
            return (ctx) => {
              const d = right(ctx);
              if (d === 0) throw new Error('Division by zero in compiled expression.');
              const res = left(ctx) / d;
              if (!Number.isFinite(res)) throw new Error('Division produced non-finite or overflowing result.');
              return res;
            };
          }
          if (op === '%') {
            return (ctx) => {
              const d = right(ctx);
              if (d === 0) throw new Error('Modulo by zero in compiled expression.');
              const res = left(ctx) % d;
              if (!Number.isFinite(res)) throw new Error('Modulo produced non-finite result.');
              return res;
            };
          }
          if (op === '^' || op === '**') {
            return (ctx) => {
              const res = Math.pow(left(ctx), right(ctx));
              if (!Number.isFinite(res)) throw new Error('Exponentiation produced non-finite or imaginary result.');
              return res;
            };
          }
          if (op === '==') return (ctx) => left(ctx) === right(ctx) ? 1 : 0;
          if (op === '!=') return (ctx) => left(ctx) !== right(ctx) ? 1 : 0;
          if (op === '<') return (ctx) => left(ctx) < right(ctx) ? 1 : 0;
          if (op === '<=') return (ctx) => left(ctx) <= right(ctx) ? 1 : 0;
          if (op === '>') return (ctx) => left(ctx) > right(ctx) ? 1 : 0;
          if (op === '>=') return (ctx) => left(ctx) >= right(ctx) ? 1 : 0;

          throw new Error(`Unsupported binary operator: "${op}"`);
        }

        case 'Conditional': {
          const test = compileNode(node.test);
          const cons = compileNode(node.consequent);
          const alt = compileNode(node.alternate);
          return (ctx) => test(ctx) ? cons(ctx) : alt(ctx);
        }

        case 'FunctionCall': {
          if (!Object.prototype.hasOwnProperty.call(ALLOWED_FUNCTIONS, node.name)) {
            throw new Error(`Unknown or disallowed function: "${node.name}"`);
          }
          const spec = ALLOWED_FUNCTIONS[node.name];
          const argFns = node.args.map(a => compileNode(a));
          const fn = spec.fn;

          if (node.name === 'sqrt') {
            const arg = argFns[0];
            return (ctx) => {
              const v = arg(ctx);
              if (v < 0) throw new Error(`Invalid argument for sqrt: negative value (${v})`);
              return Math.sqrt(v);
            };
          }
          if (node.name === 'log' || node.name === 'ln' || node.name === 'log10' || node.name === 'log2') {
            const arg = argFns[0];
            return (ctx) => {
              const v = arg(ctx);
              if (v <= 0) throw new Error(`Invalid argument for logarithm: non-positive value (${v})`);
              return fn(v);
            };
          }
          if (argFns.length === 1) {
            const a0 = argFns[0];
            return (ctx) => {
              const res = fn(a0(ctx));
              if (!Number.isFinite(res)) throw new Error(`Function "${node.name}" produced non-finite result (${res})`);
              return res;
            };
          }
          if (argFns.length === 2) {
            const a0 = argFns[0], a1 = argFns[1];
            return (ctx) => {
              const res = fn(a0(ctx), a1(ctx));
              if (!Number.isFinite(res)) throw new Error(`Function "${node.name}" produced non-finite result (${res})`);
              return res;
            };
          }
          if (argFns.length === 3) {
            const a0 = argFns[0], a1 = argFns[1], a2 = argFns[2];
            return (ctx) => {
              const res = fn(a0(ctx), a1(ctx), a2(ctx));
              if (!Number.isFinite(res)) throw new Error(`Function "${node.name}" produced non-finite result (${res})`);
              return res;
            };
          }
          return (ctx) => {
            const res = fn(...argFns.map(f => f(ctx)));
            if (!Number.isFinite(res)) throw new Error(`Function "${node.name}" produced non-finite result (${res})`);
            return res;
          };
        }

        default:
          throw new Error(`Cannot compile unknown AST node type: "${node.type}"`);
      }
    }

    const compiledFn = compileNode(ast);

    // Return decorated function with metadata
    const runner = function (context = {}) {
      if (!context || typeof context !== 'object') {
        throw new Error('Evaluation context must be an object.');
      }
      const res = compiledFn(context);
      if (!Number.isFinite(res)) {
        throw new Error(`Compiled expression evaluated to non-finite number: ${res}`);
      }
      return res;
    };

    runner.dimensions = dimensions;
    runner.formattedDimensions = check.formattedDimensions;
    runner.ast = ast;

    return runner;
  }

  // --- 9. Canonical Formatting (toString / toLaTeX) ---
  function formatAST(node) {
    if (!node || typeof node !== 'object') return '';

    switch (node.type) {
      case 'Number': {
        const u = node.rawUnit ? ` [${node.rawUnit}]` : '';
        return `${node.value}${u}`;
      }
      case 'Identifier':
        return node.name;
      case 'UnaryOp':
        return `${node.op}${formatAST(node.argument)}`;
      case 'UnitAttachment':
        return `(${formatAST(node.argument)}) [${node.rawUnit}]`;
      case 'BinaryOp':
        return `(${formatAST(node.left)} ${node.op} ${formatAST(node.right)})`;
      case 'Conditional':
        return `(${formatAST(node.test)} ? ${formatAST(node.consequent)} : ${formatAST(node.alternate)})`;
      case 'FunctionCall':
        return `${node.name}(${node.args.map(formatAST).join(', ')})`;
      default:
        return '';
    }
  }

  function toLaTeX(node) {
    if (!node || typeof node !== 'object') return '';

    switch (node.type) {
      case 'Number': {
        const u = node.rawUnit ? `\\,\\mathrm{${node.rawUnit.replace(/\*/g, '\\cdot ')}}` : '';
        return `${node.value}${u}`;
      }
      case 'Identifier': {
        if (node.name === 'pi') return '\\pi';
        if (node.name === 'g0' || node.name === 'g_0') return 'g_0';
        if (node.name === 'c_0') return 'c_0';
        return node.name;
      }
      case 'UnaryOp':
        return `${node.op}${toLaTeX(node.argument)}`;
      case 'UnitAttachment':
        return `\\left(${toLaTeX(node.argument)}\\right)\\,\\mathrm{${node.rawUnit}}`;
      case 'BinaryOp': {
        if (node.op === '/') {
          return `\\frac{${toLaTeX(node.left)}}{${toLaTeX(node.right)}}`;
        }
        if (node.op === '*' || node.op === '·') {
          return `${toLaTeX(node.left)} \\cdot ${toLaTeX(node.right)}`;
        }
        if (node.op === '^' || node.op === '**') {
          return `{${toLaTeX(node.left)}}^{${toLaTeX(node.right)}}`;
        }
        return `\\left(${toLaTeX(node.left)} ${node.op} ${toLaTeX(node.right)}\\right)`;
      }
      case 'Conditional':
        return `\\left(${toLaTeX(node.test)} \\;?\\; ${toLaTeX(node.consequent)} \\;:\\; ${toLaTeX(node.alternate)}\\right)`;
      case 'FunctionCall': {
        if (node.name === 'sqrt') {
          return `\\sqrt{${toLaTeX(node.args[0])}}`;
        }
        return `\\${node.name}\\left(${node.args.map(toLaTeX).join(', ')}\\right)`;
      }
      default:
        return '';
    }
  }

  // --- 10. Public API Exports ---
  return Object.freeze({
    // Dimension vectors & constants
    DIM_NAMES,
    DIM_NONE,
    DIM_MASS,
    DIM_LENGTH,
    DIM_TIME,
    DIM_CURRENT,
    DIM_TEMPERATURE,
    DIM_AMOUNT,
    DIM_LUMINOSITY,
    DIM_VELOCITY,
    DIM_ACCELERATION,
    DIM_FORCE,
    DIM_ENERGY,
    DIM_POWER,
    DIM_PRESSURE,
    DIM_FREQUENCY,
    DIM_SPRING_K,
    DIM_DAMPING_C,
    DIM_INERTIA,
    DIM_TORQUE,
    DIM_ANGULAR_MOMENTUM,
    DIM_GRAVITATIONAL_G,

    // Dimension vector operations
    createDimensions,
    isDimensionless,
    dimsEqual,
    dimAdd,
    dimSub,
    dimScale,
    formatDimensions,

    // Units
    BASE_UNITS,
    parseCompoundUnit,

    // Parser & Evaluator
    tokenize,
    parse: parseExpression,
    typeCheck,
    evaluate,
    compile,
    formatAST,
    toLaTeX,

    // Bounds & constants
    MAX_EXPRESSION_LENGTH,
    MAX_TOKENS,
    MAX_AST_DEPTH,
    MAX_AST_NODES,
    CONSTANTS,
    ALLOWED_FUNCTIONS
  });
});
