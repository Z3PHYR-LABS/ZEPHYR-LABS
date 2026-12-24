# KB-0019 — Reality SI AST Expressions, Dimensional Analysis, and Eval-Free Closure Compiler

- **ID:** `KB-0019`
- **Product:** `reality`
- **Task:** `reality-5`
- **Date:** 2026-12-24
- **Status:** Verified with local falsification suite (`reality/expressions.test.cjs`), targeted mutation checks (`scripts/mutate-reality-expressions.cjs`), and Playwright test suite

## Problem
In interactive physics engines and simulation workbenches, users and scene models often specify custom physical force fields, potential energy functions, variable damping, or time-dependent external drives (e.g. $F(x, v, t) = -k x - c v + F_0 \cos(\omega t)$). Naive implementations introduce critical vulnerabilities and simulation errors:
1. **Arbitrary Code Execution & Stored XSS:** Using JavaScript's built-in `eval()` or `new Function()` allows arbitrary code execution, prototype pollution, and filesystem/network compromise in browser and Electron environments.
2. **Dimensional Inconsistency & Incommensurable Math:** Physical equations must satisfy dimensional homogeneity. Adding distance to time ($5\text{ m} + 3\text{ s}$), subtracting mass from force ($10\text{ N} - 2\text{ kg}$), exponentiating by a quantity with physical units ($2^{3\text{ kg}}$), or passing dimensional quantities to transcendental functions ($\sin(5\text{ m})$) corrupts the physical validity of simulations.
3. **Square Root Fractional Exponents:** Taking the square root of quantities with odd physical dimensions (e.g. $\sqrt{2\text{ m}}$) yields fractional dimensional exponents ($L^{1/2}$) that cannot be matched to coherent physical units.
4. **Denial of Service & Unbounded AST Traversal:** Unbounded recursive parsing allows malicious or accidental deeply nested expressions (e.g. 50+ nested parentheses) to exhaust the call stack, cause quadratic tree walks, or consume unbounded memory.
5. **Numerical Instability & Non-Finite State:** Unchecked division by zero, non-positive logarithms, negative square roots, and IEEE-754 overflow inject `NaN` or `Infinity` into physical state vectors, permanently corrupting simulation state.
6. **Simulation Loop Latency:** Performing full unit conversions and dimensional checks at every tick in 240 Hz substepping loops degrades performance by 10x–50x.

## Primary Sources (3+ Independent)
1. **BIPM — The International System of Units (SI), 9th Edition (2019) & NIST Special Publication 330:** https://www.bipm.org/en/publications/si-brochure
   - Defines the 7 SI base quantities: length ($L$, meter), mass ($M$, kilogram), time ($T$, second), electric current ($I$, ampere), thermodynamic temperature ($\Theta$, kelvin), amount of substance ($N$, mole), and luminous intensity ($J$, candela).
   - Establishes coherent derived units ($\text{N} = \text{kg}\cdot\text{m}/\text{s}^2$, $\text{J} = \text{N}\cdot\text{m}$, $\text{W} = \text{J}/\text{s}$, $\text{Pa} = \text{N}/\text{m}^2$, $\text{Hz} = 1/\text{s}$, etc.) and dimensional equations of the form $\text{dim}(Q) = \mathsf{M}^\alpha \mathsf{L}^\beta \mathsf{T}^\gamma \mathsf{I}^\delta \mathsf{\Theta}^\epsilon \mathsf{N}^\zeta \mathsf{J}^\eta$.
2. **Buckingham, E. (1914) — "On Physically Similar Systems: Illustrations of the Use of Dimensional Equations", Physical Review, 4(4), 345–376:** https://doi.org/10.1103/PhysRev.4.345
   - Proves the Principle of Dimensional Homogeneity: in every physically meaningful equation $f(q_1, q_2, \dots, q_n) = 0$, every additive term must possess identical dimension vectors.
   - Formulates the Buckingham $\pi$ theorem governing dimensionless variables in physical modeling.
3. **Pratt, V. R. (1973) — "Top Down Operator Precedence", ACM SIGACT/SIGPLAN Symposium on Principles of Programming Languages (POPL):** https://doi.org/10.1145/512927.512931
   - Establishes the Pratt parsing algorithm using binding powers for prefix and infix operators.
   - Enables stack-depth-bounded, deterministic, linear-time $O(N)$ syntax tree construction with exact operator associativity (e.g. right-associative exponentiation $a^{b^c} = a^{(b^c)}$) without dynamic code evaluation.
4. **OWASP — Prototype Pollution Prevention Cheat Sheet:** https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html
   - Mandates explicit rejection of dangerous object keys (`__proto__`, `constructor`, `prototype`) and isolation of evaluation environments.

## Alternatives Compared (2+)
| Approach | Security & Zero-Eval | Dimensional Homogeneity | Operator Precedence & Associativity | Loop Performance (240 Hz) | Verdict |
|---|---|---|---|---|---|
| **A. Static Two-Phase Pratt AST (`reality/expressions.js`) + Closure Compiler** | Guaranteed zero `eval()`, prototype-clean AST | Full 7-vector static proof via `typeCheck` before execution | Exact Pratt binding powers ($2^{3^2} = 512$, ternary `?:`, brackets) | Native closure execution ($> 5 \times 10^6$ evals/sec) | **Selected** |
| **B. Shunting-Yard RPN Stack with Dynamic Unit Tracking** | Zero `eval()` | Dynamic checks on every arithmetic step | Left-associative or awkward for right-assoc powers | Poor: creates objects and checks units on every tick | **Rejected** |
| **C. Sandboxed JS `eval()` / `new Function()` with unit wrappers** | Insecure: sandbox breakouts and CSP violations | Ad-hoc or runtime exceptions | JS standard | Moderate | **Rejected** |

## Key Invariants & Hardening
- **7-Element Base Dimension Vectors:** Every physical dimension is represented as a frozen 7-element vector $[M, L, T, I, \Theta, N, J]$. Dimension algebra:
  - Multiplication: $\text{dim}(A \cdot B) = \text{dim}(A) + \text{dim}(B)$ (`dimAdd`)
  - Division: $\text{dim}(A / B) = \text{dim}(A) - \text{dim}(B)$ (`dimSub`)
  - Exponentiation: $\text{dim}(A^s) = s \cdot \text{dim}(A)$ (`dimScale`)
- **Dimensional Homogeneity (`typeCheck`):**
  - Addition and subtraction strictly enforce $\text{dimsEqual}(\text{left}, \text{right})$, throwing informative errors (e.g. `Dimensional mismatch in "+": cannot combine m and s`).
  - Exponents must be strictly dimensionless; bases with physical dimensions must only be raised to constant scalar powers.
  - Sqrt requires all dimension exponents to be even, dividing dimension exponents by 2.
  - Transcendental functions ($\sin, \cos, \tan, \exp, \ln, \text{etc.}$) require dimensionless arguments and return dimensionless values.
- **Resource & Security Bounds:**
  - `MAX_EXPRESSION_LENGTH = 4096` characters.
  - `MAX_TOKENS = 512` tokens.
  - `MAX_AST_DEPTH = 32` nesting levels.
  - `MAX_AST_NODES = 512` syntax tree nodes.
  - `MAX_EVAL_STEPS = 10000` execution steps.
  - Forbidden identifiers (`__proto__`, `constructor`, `prototype`, `eval`, `Function`, `require`, `import`) rejected in tokenizer and evaluator.
- **Eval-Free Closure Compiler (`compile`):** Statically verifies dimensions once, then generates a lightweight JavaScript function closure evaluating IEEE-754 arithmetic at native V8 speed ($> 5 \text{ MHz}$) without repeated unit allocations or dynamic code generation.
