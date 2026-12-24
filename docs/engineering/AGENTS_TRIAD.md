# ZEPHYR LABS — Single-Orchestrator Three-Agent Architecture (`HD-2026-12-24-04`, `HD-2026-12-25-05`)

## 1. Architecture Summary
- **Single Autonomous Orchestrator Trigger:** `a9fa2f09-ddf4-508c-902a-ca8e55dbc978` (`cron "*/20 * * * *" UTC`, `model_tier: "flash_lite"`, zero duplicate triggers).
- **Persistent Repository State:** [`docs/engineering/ORCHESTRATION_STATE.json`](ORCHESTRATION_STATE.json) updated via `node scripts/orchestrator.cjs sync-state` so every fresh scheduled conversation resumes reliably without prior chat history.
- **Zero-Token Control Plane:** [`scripts/orchestrator.cjs`](../../scripts/orchestrator.cjs) + [`.github/workflows/zephyr-orchestrator-monitor.yml`](../../.github/workflows/zephyr-orchestrator-monitor.yml).

## 2. Canonical Three-Agent Definitions (Recreated in Every Fresh Session via `define_subagent`)
| Role | Subagent Name | `enable_write_tools` | Model Tier | Output Artifact |
| :--- | :--- | :--- | :--- | :--- |
| **Agent A — Principal Builder** | `zephyr-principal-builder` | `true` | `pro` / `flash` | `ZEPHYR_BUILDER_HANDOFF_V1` (never self-certifies) |
| **Agent B — Principal Adversarial Auditor** | `zephyr-adversarial-auditor` | `false` (**strict read-only**) | `pro` | Separate PR comment `<!-- ZEPHYR_AUDIT_REPORT_V1 -->` |
| **Agent C — Final Independent Arbiter** | `zephyr-final-arbiter` | `false` (**strict read-only**) | `pro` | Separate PR comment `<!-- ZEPHYR_AI_VERDICT_V3 -->` |

## 3. Mandatory Independent Dual-Audit, Deterministic Gated Merge & State Persistence
1. **Parallel Independent Initial Assessment:** Whenever a PR has green exact-head CI and lacks verified reports for its current `headSha`, invoke **Agent B** and **Agent C** in **separate isolated read-only sessions BEFORE sharing findings**.
2. **Two Separate PR Comments:** Post Agent B's `<!-- ZEPHYR_AUDIT_REPORT_V1 -->` and Agent C's `<!-- ZEPHYR_AI_VERDICT_V3 -->` as **two separate GitHub PR comments** (never combined), each with exact `prNumber`, exact 40-char `reviewedHeadSha`, unique `reportId` / `verdictId`, and honest `attestationType: "same_account_attestation"`. Agent C's embedded claims about Agent B **never** substitute for Agent B's separate `ZEPHYR_AUDIT_REPORT_V1` comment.
3. **Remediation & Dual Reverification:** If either Agent B (`status: "findings_raised"`) or Agent C (`verdict: "CHANGES_REQUIRED"`) raises any P0/P1 finding, invoke Agent A (`zephyr-principal-builder`) to write falsification tests, fix root causes, push a new commit, wait for exact-head CI, and have **BOTH Agent B and Agent C independently re-verify the new exact `headSha`** in two new separate comments.
4. **Deterministic Gated Merge & Repository Branch Protection (`HD-2026-12-25-05`):** Raw `gh pr merge` is forbidden. Merge ONLY via `node scripts/orchestrator.cjs merge --pr <n> --allow-triad`, which refuses to merge unless `verify-review-gate.cjs` exits 0 (live exact `currentHeadSha` match, ALL required non-skipped CI checks `core`, `accounting`, `browser`, `unit`, `monitor` + executed checks `completed` & `success`, BOTH separate exact-head auditor comments valid, zero unresolved P0/P1 findings). GitHub branch protection on `main` additionally enforces required status checks (`enforce_admins: true`, no force pushes or deletions).
5. **Cross-Session State & Accounting:** After every audit/merge cycle, persist coordination state via `node scripts/orchestrator.cjs sync-state` and run `node scripts/verify-progress-accounting.cjs --require-full-history`.
