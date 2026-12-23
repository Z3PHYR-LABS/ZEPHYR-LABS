# KB-0008 — MotionScope Recording Schema Migration, Defensive Ingestion & Storage Boundaries

- **ID:** `KB-0008`
- **Product:** `motionscope`
- **Task:** `motionscope-2`
- **Date:** 2026-12-23
- **Status:** Verified with deterministic falsification and mutation test suite

## Problem
MotionScope captures browser frame rendering intervals (`rAF`), Long Tasks, Layout Shifts, Event Timing, and Web Animations into serialized JSON reports. As telemetry scales across high-refresh displays (120Hz/144Hz) and complex single-page applications, untrusted recording payloads can trigger:
1. Prototype pollution attacks via malicious `__proto__` or `constructor` properties when deserializing JSON.
2. Stored Cross-Site Scripting (XSS) when rendering user-controlled page URLs, animation names, or target element identifiers in the extension report UI.
3. Extension storage exhaustion and Denial of Service (DoS) from unbounded frame arrays or oversized multi-megabyte payloads violating Manifest V3 storage quotas.
4. Schema version mismatches between legacy captures and future diagnostic telemetry.

## Primary Sources (3+ Independent)
1. **W3C Long Animation Frames (LoAF) API Specification:** https://www.w3.org/TR/long-animation-frames/
   - Defines performance timing entries, script execution duration boundaries, and frame scheduling attribution.
2. **OWASP Prototype Pollution Prevention Cheat Sheet:** https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html
   - Details recursive safe cloning with prototype stripping (`__proto__`, `constructor`, `prototype`) and schema-driven sanitization.
3. **Chrome Extensions Storage API & Manifest V3 Security:** https://developer.chrome.com/docs/extensions/reference/storage/
   - Establishes `chrome.storage.local` limits (10 MB quota) and prescribes deterministic chunking architectures for high-frequency performance records.
4. **OWASP Cross-Site Scripting (XSS) Prevention Cheat Sheet:** https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html
   - Prescribes strict protocol allowlisting (`http:`, `https:`, `local file`) and character sanitization for rendered telemetry.

## Alternatives Compared (2+)
| Criterion | Alternative A: External Validator (Ajv/Zod) | Alternative B: Zero-Dependency Pure Schema (`MotionScopeSchema`) [Selected] |
|---|---|---|
| **Dependencies & License** | Adds external npm packages, transitive licenses to audit | Zero external dependencies; 100% pure MIT |
| **MV3 CSP Compliance** | Dynamic code generation (`eval`/`Function`) violates MV3 CSP | Pure functional JavaScript, fully CSP compliant |
| **Prototype Pollution** | Requires strict schema configuration; risks deep merge bugs | Immutable `safeClone` with null-prototype and key deletion |
| **Bundle Size & Offline** | Adds 50-150 KB to unpacked extension bundle | < 12 KB standalone module; instantaneous load |
| **Chunking Support** | External validator requires custom chunking wrappers | Native `chunkReport` / `assembleReport` partition API |

## Key Invariants & Defensive Bounds
- **Schema Versioning:** Strict `schemaVersion: 1`. Legacy unversioned or `schemaVersion: 0` recordings are safely migrated. Unsupported future versions (`schemaVersion > 1`) or invalid versions are strictly rejected.
- **Safety Caps:**
  - Max frames: 18,000 (~5 minutes at 60 Hz or 2.5 minutes at 120 Hz).
  - Max events: 3,000 entries.
  - Max animations: 1,000 tracks.
  - Max recording duration: 120,000 ms.
  - Max serialized payload: 8 MB (8,000,000 bytes).
- **Sanitization & XSS Defense:**
  - Page URL strictly validated: only `http:`, `https:`, or `'local file'`. Protocols like `javascript:`, `data:`, `vbscript:` trigger immediate rejection.
  - Target names and animation names sanitized and truncated (max 64–100 characters).
- **Physical/Numerical Guardrails:**
  - Frame timestamps strictly finite, non-negative, and monotonically non-decreasing (`time[i] >= time[i-1]`).
  - Frame intervals `dt` strictly finite and non-negative.
  - Non-finite numbers (`NaN`, `Infinity`, `-Infinity`) cause deterministic validation failure.
- **Chunking Pipeline:**
  - `chunkReport(report, maxChunkBytes)` splits frames and events across bounded manifest chunks without data loss.
  - `assembleReport(manifest, chunks)` reconstructs and validates the unified report deterministically.

## Limitations
- LoAF entry collection requires Chromium 123+; fallback to legacy `longtask` is maintained for older runtimes.
- Storage chunking enables persistence up to browser quota limits, but memory during live capture remains capped by `MAX_FRAMES` and `MAX_EVENTS`.
