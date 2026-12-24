# Human decisions

## Standing Governance & Open Items
- Native ChatGPT PR event subscription not configured.
- Same-account reviewer provenance requires independent verification.
- Root npm lockfile/bootstrap and Windows smoke infrastructure completed in Round 1 (PR #1); ongoing release audits remain required.
- Physical sensor-node validation and stable-release audits pending.

## HD-2026-12-24-01 — Cross-Platform Release Amendment (Owner Decision, 2026-12-24)
Durable owner directive inherited by every scheduled builder and auditor session:

1. **Development priority**
   - Continue the original 28-milestone feature roadmap (Phases 0–4) in its existing order.
   - Preserve equal 4-product rotation (`foundry/`, `dimension/`, `reality/`, `motionscope/`) and independent Codex review.
   - Do not prioritize cross-platform packaging over unfinished core functionality, and do not begin the deferred release phase prematurely.
   - Avoid unnecessary Windows-specific dependencies and architecture decisions during core feature development.

2. **Deferred final cross-platform release phase (Phase 5 — after all 28 original feature milestones complete)**
   - Windows x64 EXE distribution.
   - macOS Intel (`x64`) and Apple Silicon (`arm64`) DMG distribution.
   - Linux x64 AppImage and DEB distribution.
   - Offline-capable iPhone and iPad web applications where technically feasible.
   - Cross-platform Chromium extension compatibility for MotionScope.
   - Safari compatibility feasibility assessment.

3. **Strict zero-cost requirement**
   - Use only free public-repository GitHub Actions, GitHub Releases, and GitHub Pages.
   - Do not purchase Apple Developer memberships, certificates, hosting, subscriptions, or commercial services.
   - Provide unsigned or ad-hoc-signed macOS builds with documented installation/Gatekeeper limitations.
   - Do not require native iOS App Store distribution.

4. **Quality gates**
   - Every supported platform must pass actual build, startup, offline, rendering, security, and functional tests before being advertised as supported.
   - Preserve all existing independent review (`scripts/verify-review-gate.cjs`) and engineering requirements.

5. **Progress accounting**
   - Track original 28-milestone feature completion (`core-features`, Phases 0–4) separately from cross-platform release readiness (`cross-platform-release`, Phase 5).
   - Never reset or artificially reduce existing original roadmap completion percentages.

6. **Persistent execution & conflict resolution**
   - Persisted across `AGENTS.md`, `GEMINI.md`, `.agents/skills/zephyr-engineering/SKILL.md`, `docs/engineering/HUMAN_DECISIONS.md`, `docs/engineering/ROADMAP_DAG.json`, `docs/engineering/LEDGER.json`, `ROADMAP.md`, and the existing scheduled builder trigger (`a9fa2f09-ddf4-508c-902a-ca8e55dbc978`).
   - Every new scheduled session must read these repository instructions before selecting work.
   - **Conflict resolution rule:** The latest dated explicit owner decision in `HUMAN_DECISIONS.md` overrides older handbook/roadmap prose, but may never silently bypass hard security (`no eval`, strict CSP, Electron `sandbox`/`contextIsolation`, MV3 zero-PII/zero-network), permissive license allowlist, green CI, or fail-closed independent review gates (`scripts/verify-review-gate.cjs`). Any apparent conflict with a hard gate must pause and be logged here for explicit owner decision.

## HD-2026-12-24-02 — Stateless Codex PR Context & Exact-SHA Re-Review (Owner Decision, 2026-12-24)
- Never assume Codex (`chatgpt-codex-connector[bot]`) knows previous conversations or scheduled trigger instructions.
- Every PR description MUST explicitly communicate:
  1. Relevant `AGENTS.md` and `docs/engineering/HUMAN_DECISIONS.md` references (including `HD-2026-12-24-01` and `HD-2026-12-24-02`).
  2. The target `docs/engineering/ROADMAP_DAG.json` milestone requirements and acceptance criteria.
  3. That zero-cost cross-platform packaging (Phase 5) is deferred until all 28 original core feature milestones (Phases 0–4) are complete.
- After every corrective commit pushed to an open PR, explicitly request Codex review (`@codex review` with the exact 40-char commit SHA) and verify via `scripts/verify-review-gate.cjs` against live GitHub REST API metadata that the completed review matches the exact latest `headSha`.
- Preserve independent review and fail-closed merge requirements at all times.

## HD-2026-12-24-03 — Governance Hardening: Adaptive Remediation, Strict No-Fallback Merge Gate, Authority & Progress Accounting (Owner Decision, 2026-12-24)
Durable governance amendment strengthening orchestration, review gates, continuity, and accounting without expanding product scope:

1. **Adaptive corrective review cycles**
   - Replace the rigid 2-cycle remediation limit with an adaptive remediation protocol.
   - After 2 unsuccessful cycles, perform deeper root-cause analysis rather than abandoning the milestone.
   - Continue remediation while findings materially change and measurable progress is being made.
   - Actively detect repeated findings, oscillating fixes, and ineffective patches.
   - Escalate genuine deadlocks, exhausted review quotas, or decisions requiring owner approval to `docs/engineering/HUMAN_DECISIONS.md`.
   - Never weaken acceptance criteria merely to obtain a successful review.
   - Require fresh exact-head Codex review after every corrective commit.

2. **Strict fail-closed independent review gate (no 3-hour fallback to `main`)**
   - Remove the 3-hour preview fallback permitting externally unreviewed changes to merge into `main` (`scripts/verify-review-gate.cjs`).
   - Unreviewed implementations may remain on isolated preview branches until authenticated review completes.
   - Require authenticated independent review, successful exact-head CI (`ciPassed === true`, matching `ciHeadSha`/`ciChecks`), and resolution of all P0/P1 findings before merging.
   - Recheck the live PR `headSha`, review state, and CI immediately before merging.
   - Never treat missing review evidence as successful verification.

3. **Authoritative instruction hierarchy & continuity**
   - Explicitly include `AGENTS.md` alongside `GEMINI.md` and `.agents/skills/zephyr-engineering/SKILL.md` in Level 3 of the authoritative instruction hierarchy (below Level 1 hard security/license/CI/review gates and Level 2 dated owner decisions in `HUMAN_DECISIONS.md`).
   - Every fresh builder session must be able to reconstruct complete operating state from repository files and live GitHub evidence alone.

4. **Strengthened progress accounting**
   - Record full 40-character `headSha` and `mergeCommit` SHAs on all new completed milestones and validate recorded commits against actual git/GitHub history (`scripts/verify-progress-accounting.cjs`).
   - Update `LEDGER.json`, `ROADMAP_DAG.json`, and `METRICS.json` after every completed milestone.
   - Distinguish original review failures from subsequent remediation.
   - Report only actual merged milestone completion percentages, never projected completion.
   - Track independent ChatGPT audits separately from Codex (`chatgpt-codex-connector[bot]`) verification.

5. **Roadmap & zero-cost preservation**
   - Complete all 28 original core milestones (Phases 0–4) before starting the 6 deferred cross-platform release milestones (Phase 5, `HD-2026-12-24-01`).
   - Preserve all 4 products, free open-source commitments, zero-cost infrastructure, and builder/auditor independence.

## HD-2026-12-24-04 — Provider-Independent Three-Agent Review Architecture & Dual-Artifact Gate (Owner Decision — AUTHORIZED, 2026-12-24)
Explicitly authorized by owner directive on 2026-12-24 following confirmed Codex weekly quota exhaustion:

1. **Three-Agent Structure (Antigravity / Gemini Permitted)**
   - Exactly **1 developer** (`zephyr-principal-builder`, write-enabled) and **2 independent read-only auditors** (`zephyr-adversarial-auditor` and `zephyr-final-arbiter`).
   - All three may use Antigravity/Gemini in isolated subagent contexts; cross-vendor independence is not required. Authenticated external identities must still be explicitly distinguished from `same_account_attestation`.

2. **Mandatory Dual-Artifact Review Gate (`scripts/verify-review-gate.cjs` Path C)**
   - Codex (`chatgpt-codex-connector[bot]`) is optional when available rather than a mandatory dependency.
   - Merging under Path C (`allowTriadArbiterAttestation: true`) requires ALL of the following on the exact current 40-char `headSha`:
     1. Exact-head CI 100% green (`ciPassed === true`, `ciHeadSha === headSha`, non-empty `requiredCiChecks` all `completed`/`success`).
     2. **Two separately retrieved and independently validated PR comments** (never combined in one comment; distinct comment IDs):
        - **Agent B (`<!-- ZEPHYR_AUDIT_REPORT_V1 -->`):** `auditorIdentity: "zephyr-adversarial-auditor"`, `prNumber`, exact `reviewedHeadSha`, `status: "clean"`, zero blocking findings, honest `attestationType`, unique `reportId`.
        - **Agent C (`<!-- ZEPHYR_AI_VERDICT_V3 -->`):** `reviewerIdentity: "zephyr-final-arbiter"`, `builderIdentity: "zephyr-principal-builder"`, `auditorIdentity: "zephyr-adversarial-auditor"`, `prNumber`, exact `reviewedHeadSha`, `verdict: "VERIFIED"`, zero blocking findings, honest `attestationType` & `modelProvider`/`modelFamily`/`independenceLevel`, unique `verdictId`, explicit `clearedFindingIds` for any prior-commit unresolved Codex findings.
     3. Agent C's embedded claims about Agent B **never** substitute for Agent B's separate `ZEPHYR_AUDIT_REPORT_V1` comment.
     4. Self-approval, fabricated auditor identities, stale verdicts, replayed `reportId`/`verdictId` or cross-PR reports, malformed JSON, conflicting exact-head reports, and modified code without renewed verification from BOTH auditors fail closed.

3. **Independent Initial Assessment & Dual Reverification Protocol**
   - Both Agent B and Agent C conduct **independent initial assessments** on the exact `headSha` before sharing findings.
   - After any Agent A remediation commit, **both** Agent B and Agent C independently re-verify the new exact `headSha` and post fresh separate PR comments.

4. **Fresh-Session Autonomous Dispatch & Antigravity Quota Protection**
   - Single scheduled trigger `a9fa2f09-ddf4-508c-902a-ca8e55dbc978` (`cron "*/20 * * * *" UTC`, `model_tier: "flash_lite"`, zero duplicates) runs `node scripts/orchestrator.cjs plan` first, exits immediately on `NOOP`, and recreates the 3 isolated subagents from `docs/engineering/AGENTS_TRIAD.md` whenever actionable work exists.
   - Preserves all 28 original core milestones (Phases 0–4) before deferred Phase 5 zero-cost cross-platform packaging (`HD-2026-12-24-01`), equal 4-product rotation, and strict full-history progress accounting (`HD-2026-12-24-03`).

## HD-2026-12-25-05 — Unified Coordination, Repository-Level Gate Enforcement, Deterministic Gated Merge & Honest Reconciliation (Owner Decision — AUTHORIZED, 2026-12-25)
Authoritative owner decision superseding contradictory Codex-only prose in `AGENTS.md`/`GEMINI.md` while preserving all Level 1 security, license, CI, and roadmap hard floors:

1. **Synchronized Governance:** `AGENTS.md`, `GEMINI.md`, `HUMAN_DECISIONS.md`, `AGENTS_TRIAD.md`, and single trigger `a9fa2f09-ddf4-508c-902a-ca8e55dbc978` are synchronized with zero Codex-only contradictions. Exactly 1 orchestrator, 1 developer (`zephyr-principal-builder`), and 2 independent read-only auditors (`zephyr-adversarial-auditor`, `zephyr-final-arbiter`) remain active with zero additional triggers and zero paid services.
2. **Repository-Level Protection & Deterministic Gated Merge CLI:**
   - GitHub branch protection enabled on `main` (`required_status_checks`: `core`, `accounting`, `browser`, `unit`, `monitor`; `enforce_admins: true`; `allow_force_pushes: false`; `allow_deletions: false`).
   - Limitation explicitly noted: GitHub native `required_pull_request_reviews` cannot be enabled on a single-owner GitHub account (`Z3PHYR-LABS`) due to HTTP 422 self-approval restrictions; dual-auditor exact-head comment enforcement is therefore enforced deterministically by `node scripts/orchestrator.cjs merge --pr <n> --allow-triad` (raw `gh pr merge` is forbidden).
   - Missing, pending, failed, or outdated required checks OR missing/stale/conflicting Agent B (`ZEPHYR_AUDIT_REPORT_V1`) or Agent C (`ZEPHYR_AI_VERDICT_V3`) comments ALWAYS block merges.
3. **Honest Failed-Merge History & Remediation:**
   - PR #29 (`reality-7`, `6566755`/`74d7e90`) recorded honestly as `MERGED_WITH_FAILED_CI` (browser CI failed due to missing `contacts.js` in `reality/index.html`, repaired in PR #32).
   - PR #28 (`dimension-7`, `cd6ab52b`/`d60e4238`) recorded honestly as `MERGED_WITH_STALE_AUDIT_AND_FAILED_CI` (preserving original stale audit comments on `efd888c` and retrospective dual-auditor P1 findings `#issuecomment-8049487658` & `#issuecomment-8049488070`, never retroactively labeled `VERIFIED`).
   - Governance-only PRs (#25, #30, #32) remain in `governanceMerges[]`, strictly excluded from product milestone counts and product rotation.
4. **Cross-Session State Persistence & Quota Conservation:**
   - `node scripts/orchestrator.cjs sync-state` persists live repository/PR coordination state to `docs/engineering/ORCHESTRATION_STATE.json`.
   - `flash_lite` remains the default orchestration router tier; deterministic scripts perform preflight, gate checking, merge gating, and accounting reconciliation at zero AI token cost.






