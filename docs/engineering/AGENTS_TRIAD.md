# ZEPHYR LABS — Single-Orchestrator Three-Agent Architecture (`HD-2026-12-24-04`)

## 1. Architecture Summary
- **Single Autonomous Orchestrator Trigger:** `a9fa2f09-ddf4-508c-902a-ca8e55dbc978` (`cron "*/20 * * * *" UTC`, `model_tier: "flash_lite"`, zero duplicate triggers).
- **Persistent Repository State:** [`docs/engineering/ORCHESTRATION_STATE.json`](ORCHESTRATION_STATE.json) stores provider status, SHA audit cache, active round steps, and structured handoffs so every fresh scheduled conversation resumes reliably without prior chat history.
- **Zero-Token Control Plane:** [`scripts/orchestrator.cjs`](../../scripts/orchestrator.cjs) + [`.github/workflows/zephyr-orchestrator-monitor.yml`](../../.github/workflows/zephyr-orchestrator-monitor.yml).

## 2. Canonical Three-Agent Definitions (Recreated in Every Fresh Session via `define_subagent`)
| Role | Subagent Name | `enable_write_tools` | Model Tier | Output Artifact |
| :--- | :--- | :--- | :--- | :--- |
| **Agent A — Principal Builder** | `zephyr-principal-builder` | `true` | `pro` / `flash` | `ZEPHYR_BUILDER_HANDOFF_V1` (never self-certifies) |
| **Agent B — Principal Adversarial Auditor** | `zephyr-adversarial-auditor` | `false` (**strict read-only**) | `pro` | Separate PR comment `<!-- ZEPHYR_AUDIT_REPORT_V1 -->` |
| **Agent C — Final Independent Arbiter** | `zephyr-final-arbiter` | `false` (**strict read-only**) | `pro` | Separate PR comment `<!-- ZEPHYR_AI_VERDICT_V3 -->` |

## 3. Mandatory Independent Initial Assessment & Dual-Artifact Gate
1. **Parallel Independent Initial Assessment:** Whenever a PR has green exact-head CI and lacks verified reports for its current `headSha`, the orchestrator invokes **Agent B** and **Agent C** in **separate isolated subagent sessions BEFORE sharing findings between them**.
2. **Two Separate PR Comments:** Post Agent B's `<!-- ZEPHYR_AUDIT_REPORT_V1 -->` and Agent C's `<!-- ZEPHYR_AI_VERDICT_V3 -->` as **two separate GitHub PR comments** (never combined in one comment), each with:
   - Exact `prNumber`, exact 40-char `reviewedHeadSha`, unique `reportId` / `verdictId`, honest `attestationType` (`"same_account_attestation"` for same-account owner comments vs `"authenticated_external"` for distinct external accounts).
   - Agent C's embedded claims about Agent B **never** substitute for Agent B's separate `ZEPHYR_AUDIT_REPORT_V1` comment.
3. **Remediation & Dual Reverification:** If either Agent B (`status: "findings_raised"`) or Agent C (`verdict: "CHANGES_REQUIRED"`) raises any P0/P1 finding, invoke Agent A (`zephyr-principal-builder`) to write falsification tests, fix root causes, push a new commit, wait for exact-head CI, and have **BOTH Agent B and Agent C independently re-verify the new exact `headSha`** in separate fresh comments.
4. **Fail-Closed Merge Gate:** Run `node scripts/orchestrator.cjs check-gate --pr <n> --allow-triad`. Merge ONLY when exit 0 (exact-head CI 100% green + separate valid Agent B `clean` comment + separate valid Agent C `VERIFIED` comment + zero unresolved exact-head findings + all prior Codex findings enumerated in `clearedFindingIds`).
