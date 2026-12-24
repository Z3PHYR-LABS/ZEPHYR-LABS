# ZEPHYR LABS — Multi-Agent Orchestration & Provider-Independent Review Architecture

## 1. Verified Capabilities & Honesty About Models/Providers
- **Antigravity Model Tiers (verified via `antigravity-guide`):**
  - **Gemini 4 Neon / Carbon (`pro` tier):** High-reasoning planner, Principal Builder (complex architecture/math), Principal Adversarial Auditor, and Final Independent Arbiter.
  - **Gemini 4 Hydrogen (`flash` tier):** Fast executor for routine fixes, documentation, and mechanical remediation.
  - **Lite Router (`flash_lite` tier):** Ultra-lightweight scheduled trigger preflight router.
  - **Antigravity Orchestrator:** Pairs a planner model (Neon/Carbon) with a faster executor model (Hydrogen) via isolated subagents (`define_subagent` / `invoke_subagent`).
- **Deterministic Control Plane (0 AI Tokens):**
  - `scripts/orchestrator.cjs` + `.github/workflows/zephyr-orchestrator-monitor.yml` (free public-repo GitHub Actions) perform repository monitoring, SHA digest caching (`NOOP` fast exit), duplicate-execution locking, interrupted-round recovery, provider quota tracking, and fail-closed review-gate execution without invoking Antigravity models.
- **Model-Family Independence Honesty:**
  - When `chatgpt-codex-connector[bot]` (OpenAI Codex) is available, Zephyr Labs achieves **`cross_provider_verified`** independence (OpenAI Codex + Google Antigravity).
  - While Codex's weekly quota is exhausted (confirmed live on PR #27, PR #28, and PR #29 on 2026-12-24; weekly reset Sunday, 2026-12-27 01:04 AM Saudi time) and no other external vendor API key is configured in the VM, the 3-agent triad runs on Google Antigravity in **strictly isolated contexts** (`independenceLevel: "same_provider_isolated_context"`).
  - **Hard Rule:** No agent or script may ever claim `cross_provider_verified` when `builderModelProvider === arbiterModelProvider`. `scripts/verify-review-gate.cjs` enforces this programmatically.

## 2. Three Independent AI Agents
| Agent | Identity | Tool Permissions | Default Model Tier | Authority & Constraints |
| :--- | :--- | :--- | :--- | :--- |
| **Agent A — Principal Builder** | `zephyr-principal-builder` | Read + Write + Shell | `pro` (complex) / `flash` (fixes) | Researches, implements, tests, and repairs confirmed defects. **Cannot** issue `VERIFIED` verdicts or merge own work. |
| **Agent B — Principal Adversarial Auditor** | `zephyr-adversarial-auditor` | **Strict Read-Only** | `pro` | Isolated challenger; actively falsifies math, geometry, physics, WebGL/glTF, MV3 privacy, security, offline execution, licenses, and tests. Outputs `ZEPHYR_AUDIT_REPORT_V1`. |
| **Agent C — Final Independent Arbiter** | `zephyr-final-arbiter` | **Strict Read-Only** | `pro` | Isolated final evaluator at round end; evaluates implementation + Auditor findings + fixes + actual CI evidence. Has authority to issue `CHANGES_REQUIRED` even when Builder and Auditor agree. Issues SHA-bound `ZEPHYR_AI_VERDICT_V3`. |

## 3. Mandatory 11-Step Engineering Cycle
1. `1_select_milestone`: Deterministic orchestrator selects next unblocked core milestone (Phases 0–4 before Phase 5, equal 4-product rotation).
2. `2_builder_implement`: Agent A researches (>= 3 primary sources, >= 2 alternatives), writes falsification tests first, and implements cleanly.
3. `3_automated_ci`: Automated unit, mutation, browser/offline, accounting, and Windows CI execute on exact `headSha`.
4. `4_auditor_challenge`: Agent B independently challenges the exact `headSha` in isolated read-only context.
5. `5_builder_remediate`: Agent A writes falsification tests for confirmed findings, repairs root causes, pushes new commit.
6. `6_auditor_reverify`: Agent B re-verifies fixes on the new exact `headSha`.
7. `7_arbiter_evaluate`: Agent C independently evaluates the complete round (implementation + audit + fixes + CI) and issues SHA-bound `VERIFIED` or `CHANGES_REQUIRED` (`ZEPHYR_AI_VERDICT_V3`). If `CHANGES_REQUIRED`, return to step 5 (adaptive remediation per `HD-2026-12-24-03`).
8. `8_governance_gate_validate`: `scripts/verify-review-gate.cjs` validates exact-SHA CI, zero unresolved P0/P1 findings, 3-role separation, honest provenance, and authorization policy.
9. `9_merge_verified_pr`: Squash-merge ONLY after gate exits 0.
10. `10_update_ledger_roadmap_metrics`: Update `LEDGER.json`, `ROADMAP_DAG.json`, `METRICS.json`, and run `node scripts/verify-progress-accounting.cjs --require-full-history`.
11. `11_prepare_next_round`: Cache state digest and prepare next eligible round.

## 4. Antigravity Quota Protection
- **Event-driven & SHA-cached `NOOP`:** `scripts/orchestrator.cjs plan` hashes `(mainSha, openPrs@headSha, ciState, reviewState)`. Unchanged polls exit immediately (`ACTION: NOOP`, `invokeAi: false`), eliminating >83% of daily quota burn compared to legacy 20-minute heavy polling.
- **Tiered routing:** `flash_lite` for trigger preflight -> `flash` for mechanical fixes -> `pro` strictly for core feature design, adversarial auditing, and final arbitration.
- **Zero-cost rule preserved:** No paid credits, no commercial services, free public-repo GitHub Actions/Releases/Pages only.
