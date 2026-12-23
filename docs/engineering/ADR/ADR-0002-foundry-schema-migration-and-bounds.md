# ADR-0002 — Foundry Schema Normalization, Dimension Boundaries & Pin Safety

- **Date:** 2026-12-23
- **Status:** Accepted
- **Related:** `foundry-1`, `KB-0002`, `foundry/core.js`, `foundry/schema.test.cjs`

## Context
Foundry projects define physical enclosure dimensions (`boardWidth`, `boardLength`, `clearance`, `wall`, `height`), MCU board configurations (`esp32-devkit-classic`), and component wiring lists (`parts`). Previously, `foundry/core.js` had no explicit schema migration path for legacy fixtures (unversioned or `schema: 0`), did not reject corrupted, non-finite, or out-of-range enclosure dimensions, did not check ESP32 hardware pin rules (e.g. attempting to drive an LED from input-only GPIOs 34, 35, 36, 39), and did not validate optional mechanical or layout settings against enclosure inner heights.

## Decision
1. Implement `FoundryCore.migrate(project)` to canonicalize legacy or unversioned project payloads to `schema: 1` with safe fallback dimensions, rejecting future unsupported versions (`schema > 1`).
2. Implement `FoundryCore.normalize(project)` with defensive prototype-pollution defense (`safeClone()` omitting `__proto__`, `constructor`, `prototype`).
3. Enforce strict physical dimension bounds in `inspect(p)`:
   - `boardWidth`: [15, 100] mm
   - `boardLength`: [20, 150] mm
   - `clearance`: [3, 30] mm
   - `wall`: [1.2, 5] mm
   - `height`: [12, 70] mm
   Reject `NaN`, `Infinity`, strings, negatives, and out-of-range values.
4. Enforce ESP32 hardware safety rules:
   - Input-only GPIOs (34, 35, 36, 39) rejected for output components (`led`) and for circuits requiring internal pull-up resistors (`button` without external pull-up).
   - Strapping GPIOs (0, 2, 5, 12, 15) trigger boot-mode sensitivity warnings.
   - Resistor bounds [220, 10000] Ω integer.
   - I2C address bounds [8, 119] integer with uniqueness checks.
   - Validate optional `mechanical` connector openings against enclosure inner ceiling.
5. Create deterministic falsification test suite `foundry/schema.test.cjs` (11 checks) and integrate it into `package.json` `test:core` and CI workflows.

## Consequences
- Prevents invalid fabrication files, physical print failures, and MCU strapping/driver hazards.
- Guarantees backward-compatible round-trip serialization and safe schema migration with zero runtime dependencies.
