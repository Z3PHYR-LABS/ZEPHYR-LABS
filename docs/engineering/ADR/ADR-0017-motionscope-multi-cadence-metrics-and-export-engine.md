# ADR-0017: MotionScope Multi-Cadence Metrics, Hidden Gap Segregation, and Sanitized Export Engine

## Status
Accepted

## Context
DAG task `motionscope-4` ("metrics") requires implementing a comprehensive performance analysis and export engine for MotionScope:
1. Multi-cadence display refresh rate classification (60 Hz, 75 Hz, 90 Hz, 120 Hz, 144 Hz, 165 Hz, 240 Hz).
2. Quantifying multi-vsync dropped frames relative to nominal display refresh intervals.
3. Segregating inactive background intervals (hidden gaps) to prevent tab switching from depressing visible rAF rate calculations.
4. Variable Refresh Rate (VRR / ProMotion) detection with explicit diagnostic caveats differentiating panel power adaptation from jank.
5. Long Animation Frame (LoAF) and Long Task temporal overlap correlation with strict non-causal attribution (adhering to the rule that main-thread rAF measurements do not prove compositor causality).
6. Sanitized RFC 4180 CSV export with formula injection (CSV/Excel DDE injection) protection, and streaming newline-delimited JSON (NDJSON) round-trip serialization under zero external dependencies.

## Primary Sources
1. **W3C Long Animation Frames (LoAF) API Specification** — W3C Working Draft (2024–2026), `https://www.w3.org/TR/long-animation-frames/`
2. **Chromium Rendering Pipeline & Stutter Metrics Architecture** — Chromium Speed Team, `https://chromium.googlesource.com/chromium/src/+/main/docs/speed/rendering/`
3. **RFC 4180 Common Format and MIME Type for Comma-Separated Values (CSV)** — IETF RFC 4180, `https://datatracker.ietf.org/doc/html/rfc4180`
4. **OWASP CSV Formula Injection Prevention Guide** — OWASP Foundation, `https://cheatsheetseries.owasp.org/cheatsheets/CSV_Injection_Cheat_Sheet.html`

## Architectural Decision & Alternatives Considered
- **Alternative A: Fixed 60 Hz (16.67 ms) Thresholding**:
  *Pros*: Minimal computational logic.
  *Cons*: Fails to detect dropped frames on 90 Hz, 120 Hz, and 144 Hz displays (where a 14 ms frame drops a vsync but passes a 25 ms check), and incorrectly flags idle 30–48 Hz VRR throttling as jank. Rejected.
- **Alternative B: Global Wall-Clock Inactivity Averaging**:
  *Pros*: Uses simple global time division.
  *Cons*: When a user backgrounds a tab for 10 seconds during a 12-second capture, average FPS collapses from 60 Hz to 5 Hz, falsely indicating catastrophic stutters on a smooth page. Rejected.
- **Alternative C (Chosen): Multi-Cadence Classification, Visible Interval Segmentation, and Sanitized Streaming Export**:
  *Selection*: Implemented in `motionscope/extension/metrics.js` and `motionscope/metrics.cjs`:
  - `detectCadence()` identifies target display cadence ($c \in \{60, 75, 90, 120, 144, 165, 240\}\text{ Hz}$) based on median frame interval clustering and computes missed vsync cycles ($\max(0, \text{round}(dt / \tau) - 1)$).
  - Variable Refresh Rate (VRR) heuristic evaluates fractional harmonic deviation ($\bar{\delta}_{\text{harmonic}} > 0.16$) and flags adaptive sync panels with mandatory diagnostic caveats.
  - `segmentVisibleIntervals()` segregates explicit `visibilitychange` events and implicit inter-frame gaps ($> 500\text{ ms}$), isolating contiguous visible segments and computing rAF rate strictly over active rendering spans.
  - `correlateLongTasks()` identifies temporal overlap with Long Tasks and LoAF entries, providing script attribution and explicitly stating that main-thread overlap does not prove compositor causality.
  - `exportFramesCSV()` and `exportSummaryCSV()` implement RFC 4180 compliance and prefix leading `=, +, -, @, \t, \r` characters with single quotes (`'`) to neutralize Excel DDE formula execution.
  - `exportNDJSON()` and `parseNDJSON()` provide lossless streaming line-by-line round-trip serialization.

## Consequences
- Zero-dependency pure JavaScript implementation adhering to Manifest V3 sandboxing and strict CSP.
- Comprehensive 16-test suite in `motionscope/tests/metrics.test.js` validating cadence detection, hidden gaps, VRR, LoAF correlation, and formula injection defenses.
- 8/8 targeted mutants killed by `scripts/mutate-motionscope-metrics.cjs`.
- Report UI updated with dynamic cadence display, diagnostic findings, and one-click CSV and NDJSON export buttons.
- Real installed Chromium MV3 extension test verified with Playwright, zero PII leaks, and zero external network requests.
