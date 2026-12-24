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

## HD-2026-12-24-04 — Provider-Independent 3-Agent Review Architecture & Optional Codex Failover (PROPOSED — AWAITING EXPLICIT OWNER AUTHORIZATION)
Triggered by verified Codex weekly quota exhaustion on 2026-12-24 (0% weekly remaining; live `You have reached your Codex usage limits for code reviews` failures confirmed on PR #27, PR #28, and PR #29; reset Sunday 2026-12-27 01:04 AM Saudi time; purchasing credits prohibited):

1. **Status: Fail-Closed Until Owner Authorizes**
   - `scripts/verify-review-gate.cjs` Path C (`allowTriadArbiterAttestation`) defaults to `false` and **remains fail-closed** until the owner explicitly authorizes activating it.
   - No PR may merge via Path C without explicit owner sign-off on this decision.

2. **Provider-Independent Review Gate (Path C — When Authorized)**
   - Codex (`chatgpt-codex-connector[bot]`) becomes an **optional** independent external reviewer when available rather than a single point of failure. When Codex is available and posts findings, unresolved Codex findings still block merge.
   - When Codex is unavailable or quota-exhausted, merges may proceed ONLY when ALL of the following pass on the exact 40-char `headSha`:
     1. Exact-head CI is 100% green (`ciPassed === true`, `ciHeadSha === headSha`, non-empty `requiredCiChecks` all `completed`/`success`).
     2. Isolated Agent B (`zephyr-adversarial-auditor`, read-only) audited exact `headSha` (`auditorReviewedHeadSha === headSha`, `auditorStatus === 'clean'`).
     3. Isolated Agent C (`zephyr-final-arbiter`, read-only) independently evaluated the implementation, Auditor findings, fixes, and CI, and posted an exact-head `ZEPHYR_AI_VERDICT_V3` with `verdict: "VERIFIED"`, strict 3-role separation (`builderIdentity !== auditorIdentity !== reviewerIdentity`), explicit `clearedFindingIds` enumerating every prior-commit unresolved Codex finding, and honest `modelProvider`/`modelFamily`/`independenceLevel` metadata (`same_provider_isolated_context` when running on Google Antigravity, never falsely claiming `cross_provider_verified`).
     4. Zero unresolved exact-head P0/P1 findings from any reviewer, and neither Auditor nor Arbiter quota is exhausted.
   - Any PR merged under `same_provider_isolated_context` while Codex is unavailable must be tagged in `LEDGER.json` for optional retroactive cross-provider audit once Codex resets (before stable `vX.Y.Z` release tags).

3. **Antigravity Quota Protection**
   - Routine polling, SHA digest caching (`NOOP` fast exit), duplicate-execution locking, and CI monitoring are moved to `scripts/orchestrator.cjs` and `.github/workflows/zephyr-orchestrator-monitor.yml`.
   - Scheduled trigger `a9fa2f09-ddf4-508c-902a-ca8e55dbc978` uses `model_tier: "flash_lite"` for preflight routing and invokes heavier `pro` subagents only on actionable state changes.




