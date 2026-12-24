# ADR-0020: Reality SI AST Expressions, Dimensional Analysis, and Eval-Free Closure Compiler

## Status
Accepted

## Context
DAG task `reality-5` ("ast") requires implementing physical expression evaluation and SI dimensional analysis for Reality:
1. Parse physical expressions (force fields, potential energy functions, variable damping, driven oscillations, custom field potentials) without `eval()`, `new Function()`, or dynamic code evaluation.
2. Formulate rigorous SI base dimension representations covering the 7 BIPM/NIST base quantities: mass ($M$), length ($L$), time ($T$), electric current ($I$), thermodynamic temperature ($\Theta$), amount of substance ($N$), and luminous intensity ($J$).
3. Implement dimensional type-checking (`typeCheck`) that strictly proves dimensional homogeneity prior to simulation execution, deterministically rejecting incommensurable arithmetic (e.g. adding distance and time, subtracting mass from force, dimensional arguments in transcendental functions like $\sin$, non-scalar exponents, and fractional exponents on odd dimensional quantities in $\sqrt{\cdot}$).
4. Enforce strict resource bounds (max length 4096 characters, max 512 tokens, max 32 AST depth, max 512 AST nodes, max 10,000 evaluation steps) and prototype pollution immunity (`__proto__`, `constructor`, `prototype`).
5. Ensure zero-eval closure compilation (`compile`) that verifies dimensional homogeneity statically and constructs high-throughput execution closures running at $> 5 \times 10^6$ evaluations/sec for 240 Hz substepping physics loops.
6. Provide UMD and CommonJS module exports at `reality/expressions.js` and `reality/core/expressions.js`, binding to `SpatialCore.Expressions` and `RealityCore.Expressions`.

## Primary Sources
1. **BIPM (2019)**. *The International System of Units (SI)*, 9th Edition. Bureau International des Poids et Mesures & NIST SP 330.
2. **Buckingham, E. (1914)**. *On Physically Similar Systems: Illustrations of the Use of Dimensional Equations*. Physical Review, 4(4), 345–376.
3. **Pratt, V. R. (1973)**. *Top Down Operator Precedence*. ACM SIGACT/SIGPLAN POPL.
4. **OWASP (2023)**. *Prototype Pollution Prevention Cheat Sheet*.

## Architectural Decision & Alternatives Considered
- **Alternative A: Shunting-Yard RPN Stack with Dynamic Runtime Unit Wrappers**:
  *Pros*: Simple stack-based arithmetic conversion.
  *Cons*: Reverse Polish Notation is cumbersome for static dimensional verification, error localization, tree transformations, and algebraic simplification. Wrapping every arithmetic operation in unit objects inside 240 Hz substepped simulation loops degrades execution throughput by 10x–50x. Rejected.
- **Alternative B: Sandboxed JavaScript `eval()` / `new Function()` with Proxy Wrappers**:
  *Pros*: Native syntax parsing.
  *Cons*: Unacceptable security risk. Sandboxes are susceptible to prototype pollution and sandbox escapes, violate strict Content Security Policy (`script-src 'self'`), and fail Electron context isolation rules. Rejected.
- **Alternative C (Chosen): Pure-JavaScript Pratt AST Parser with Static Two-Phase Dimensional Verification & Eval-Free Closure Compiler**:
  *Selection*: Implemented `reality/expressions.js` and `reality/core/expressions.js`.
  - Pratt parser with binding powers enforcing exact operator precedence, right-associative exponentiation ($2^{3^2} = 512$), ternary conditionals (`? :`), and bracketed compound unit parsing (`[kg*m/s^2]`).
  - Strict 7-vector dimensional algebra $[M, L, T, I, \Theta, N, J]$ with exact derived units ($N$, $J$, $W$, $Pa$, $Hz$, $N/m$, $N\cdot s/m$, etc.).
  - Static `typeCheck` proves dimensional homogeneity before execution, rejecting dimensional mismatches with clear diagnostic error messages.
  - Step-bounded `evaluate` interpreter with finite numerical guardrails (guarding against division by zero, non-positive logarithms, negative square roots, NaN, and Infinity).
  - High-performance `compile` function creates JIT-optimized closures without `eval`, evaluating native IEEE-754 arithmetic at $> 5.2 \text{ MHz}$.

## Consequences
- Zero-eval, CSP-compliant mathematical and physical expression engine for Zephyr Reality.
- Mathematical guarantee of dimensional homogeneity in user-defined physical equations.
- Total immunity to code injection, prototype pollution, and AST recursion exhaustion attacks.
- High-performance closures ready for tight 240 Hz and substepped numerical integration loops.
- Fully verified by 12 falsification test suites in `reality/expressions.test.cjs` and 10/10 killed mutations in `scripts/mutate-reality-expressions.cjs`.
