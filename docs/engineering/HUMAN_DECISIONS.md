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
- After every corrective commit pushed to an open PR, explicitly request Codex review (`@codex review` with the exact 40-char commit SHA) and verify via `scripts/verify-review-gate.cjs` against live GitHub REST API metadata that the completed review matches the exact latest `headSha`. *(Mandatory `@codex review` superseded during Codex quota exhaustion by `HD-2026-12-24-04`, `HD-2026-12-25-05`, and `HD-2026-12-25-06` dual-auditor exact-head reverification.)*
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
   - Require fresh exact-head Codex review after every corrective commit. *(Superseded during Codex quota exhaustion by `HD-2026-12-24-04`, `HD-2026-12-25-05`, and `HD-2026-12-25-06`: requires fresh exact-head dual-auditor reverification from BOTH Agent B and Agent C.)*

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

## HD-2026-12-25-06 — Comprehensive System Recovery, Product Remediation and Verified Autonomous Continuation (Owner Decision — AUTHORIZED, 2026-12-25)
Authoritative owner decision establishing containment and staged remediation across all 64 individual findings (`SYS-001` through `SYS-064`: 8 P0, 29 P1, 20 P2, 7 P3) from the post-HD-05 independent adversarial audit against baseline `8edc7abbbf2713db358746114041e29c64bd2d91`:

1. **Containment & Phase 5 Freeze:**
   - Ordinary feature merges (including PR #27 `foundry-7` and PR #31 `motionscope-7`) and Phase 5 cross-platform release activation are **paused** until Stages 1–7 of [`docs/engineering/REMEDIATION_REGISTER_HD06.json`](REMEDIATION_REGISTER_HD06.json) are independently closed under fresh exact-head CI and dual-auditor verification (`phase5Authorized: false`).
   - All prior governance decisions (`HD-2026-12-24-01` through `HD-2026-12-25-05`) and Level 1 hard security, license, CI, and review-gate floors remain strictly preserved. No direct pushes to `main` are permitted.
2. **Non-Circular Accounting Recovery (`SYS-002`, `SYS-016`, `SYS-017`, `SYS-041`):**
   - Eliminate commit-message prefix trust (`chore(metadata|ledger):`) in `scripts/verify-progress-accounting.cjs`; commits are exempt as metadata-only **only** when `git diff-tree` confirms >= 1 changed file and 100% of changed paths belong to the 5-file `METADATA_ONLY_ALLOWLIST`. Support both squash (`(#N)`) and standard (`Merge pull request #N`) merge commits.
   - Eliminate circular squash-merge SHA deadlock for governance PRs by permitting `mergeCommitResolution: "git_history_by_pr_number"` on **at most 1** latest/in-flight `governanceMerges[]` entry (`kind: "governance"`, `excludedFromProductMilestones: true`, positive integer `prNumber`, non-empty `decisionRef`). Older governance entries and **all** product milestone `rounds[]` entries MUST retain verified full 40-char `headSha` and `mergeCommit` SHAs.
   - Reconcile PR #32 (`f87dec22dee678eb03255149b42ece46cf1bf6bf` / `8edc7abbbf2713db358746114041e29c64bd2d91`) and pre-register PR #33 in `governanceMerges[]`, keep historical failed merges PR #28 (`MERGED_WITH_STALE_AUDIT_AND_FAILED_CI`) and PR #29 (`MERGED_WITH_FAILED_CI`) honest and unaltered, and publish honest breakdown counts (`mergedCoreMilestones`, `historicallyAcceptedMilestones`, `currentlyReverifiedMilestones`, `mergedWithOpenDefects`, `triadVerifiedRounds`).
3. **Staged Remediation Scope (Stages 2–9):**
   - **Stage 2 — Repository-Enforced Trusted Review Gate:** Server-side `zephyr-review-gate` required check, unique workflow names, `npm ci`, `check_run.app.id === 15368` pinning, mandatory `windows (foundry)`, `windows (dimension)`, and `windows (reality)` smoke checks, strict `created_at`/un-edited comment checks, `attestationType`/`independenceLevel` validation, case-insensitive severity checks, temporal quota-limit binding, and TOCTOU/`baseRefName`/Commit Status guards.
   - **Stage 3 — Durable Coordination & Synchronized Governance:** Eliminate ephemeral-VM state drift on protected `main`, preserve `codex.quotaExhausted` until `resetAt`, synchronize `.agents/skills/zephyr-engineering/SKILL.md` and intelligence corpus (`KB`/lessons), and align parallel independent initial audit flow.
   - **Stages 4–7 — Scientific, Security, Packaging & Product Remediation:** Fix all P0/P1/P2/P3 defects in `reality/`, `foundry/`, `dimension/`, `motionscope/`, `desktop/`, compliance/SBOM/license auditing, and remaining gate/doc polish. Zero unverified claims, zero hardcoded `passed:true` shortcuts, and deterministic negative falsification tests before fixes.
   - **Stages 8–9 — Honest Accounting & Explicit Phase 5 Gate:** Maintain truthful completion accounting separating merged vs. accepted vs. reverified vs. open-defect milestones; require explicit owner authorization before activating Phase 5 cross-platform release work.

## HD-2026-12-25-07 — Narrowly Scoped Build-Time-Only Unbundled Dependency Exception (Owner Decision — AUTHORIZED, 2026-12-25)
Authoritative owner decision authorizing an exact, **package-pinned**, build-time-only exception strictly for the 12 unbundled `dev: true` transitive dependencies currently locked in `desktop/package-lock.json` (`AUD-PR36-001` / `ARB-PR36-001`). This is **not** a blanket license exception and does **not** expand the runtime/bundled allowlist (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `CC0-1.0`, `zlib`):

1. **Exact Scope (12 Package-Pinned Entries Only — `desktop/package-lock.json`, `dev: true`):**
   - `node_modules/argparse` — `argparse@2.0.1` (`Python-2.0`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> js-yaml@4.3.3 -> argparse@2.0.1`
   - `node_modules/chownr` — `chownr@3.0.0` (`BlueOak-1.0.0`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> tar@7.5.24 -> chownr@3.0.0`
   - `node_modules/graceful-fs` — `graceful-fs@4.2.12` (`BlueOak-1.0.0`) via **both** `electron@45.8.2 -> @electron/get@5.1.1 -> graceful-fs@4.2.12` and `electron-builder@26.18.0 -> fs-extra@10.1.0 -> graceful-fs@4.2.12`
   - `node_modules/isexe` — `isexe@3.1.5` (`BlueOak-1.0.0`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> which@5.0.0 -> isexe@3.1.5`
   - `node_modules/minimatch` — `minimatch@10.2.6` (`BlueOak-1.0.0`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> minimatch@10.2.6`
   - `node_modules/minipass` — `minipass@7.1.3` (`BlueOak-1.0.0`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> tar@7.5.24 -> minipass@7.1.3`
   - `node_modules/node-gyp/node_modules/isexe` — `isexe@4.0.0` (`BlueOak-1.0.0`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> @electron/rebuild@4.2.1 -> node-gyp@12.4.0 -> which@6.0.1 -> isexe@4.0.0`
   - `node_modules/sax` — `sax@1.8.1` (`BlueOak-1.0.0`) via `electron-builder@26.18.0 -> builder-util-runtime@9.7.0 -> sax@1.8.1`
   - `node_modules/tar` — `tar@7.5.24` (`BlueOak-1.0.0`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> tar@7.5.24`
   - `node_modules/tar/node_modules/yallist` — `yallist@5.0.0` (`BlueOak-1.0.0`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> tar@7.5.24 -> yallist@5.0.0`
   - `node_modules/truncate-utf8-bytes` — `truncate-utf8-bytes@1.0.2` (`WTFPL`) via `electron-builder@26.18.0 -> builder-util@26.16.0 -> sanitize-filename@1.6.5 -> truncate-utf8-bytes@1.0.2`
   - `node_modules/tslib` — `tslib@2.9.1` (`0BSD`) via `electron-builder@26.18.0 -> app-builder-lib@26.18.0 -> @peculiar/webcrypto@1.7.2 -> tslib@2.9.1`
2. **Fail-Closed Pinning Enforcement:** `scripts/audit-compliance.cjs` must match exact `lockfile`, exact `lockKey`, exact `name`, exact `version`, exact `license`, and `dev: true`. Any new package, version bump, license change, or unexpected path using `0BSD`, `BlueOak-1.0.0`, `Python-2.0`, or `WTFPL` (or any copyleft/restricted license `GPL*`, `AGPL*`, `SSPL*`, `CC-BY-NC*`, `LGPL*`) must fail closed with exit code `1`.
3. **Packaged Artifact Exclusion Proof:** Both `desktop/after-pack.cjs` and `desktop/packaged-smoke.cjs` must inspect the actual packed `resources/app.asar` (and `resources/app.asar.unpacked` if present) and fail closed if any `node_modules/` entry or any of the 12 waived packages appears inside the distributed application artifact.
4. **Transparency & Re-Review:** `THIRD_PARTY_NOTICES.md`, `SBOM.spdx.json`, and `desktop/README.md` must cite `HD-2026-12-25-07` explicitly with verified provenance chains (never inventing unapproved citations such as `HD-2026-12-25-06 §9`). Any future upgrade, replacement, or bundling of these packages requires fresh owner review.
5. **Hard Floors Preserved:** Strict runtime license allowlist, integrity hash enforcement (`sha512`/`sha256` only; `sha1` rejected), SPDX `WITH` exception fail-closed review, security boundaries, and exact-head dual-auditor merge gates remain strictly unchanged.

## HD-2026-12-25-08 — Autonomous Execution Recovery (Owner Decision — AUTHORIZED, 2026-12-25)
Durable owner directive governing recovery of unattended autonomous execution while preserving all Level 1 hard security, license, CI, and review-gate floors (`HD-2026-12-25-07` > `06` > `05` > `04` > `03` > `02` > `01`):

1. **Evidence-Based Root-Cause Diagnosis:** Diagnose scheduled trigger dispatch, authentication, permissions, and quota exhaustion strictly from verifiable logs and API responses — never record unproven platform claims.
2. **Free Officially Supported Alternatives:** If the existing trigger mechanism (`a9fa2f09-ddf4-508c-902a-ca8e55dbc978`) proves unrepairable, investigate zero-cost, officially supported alternatives (e.g., GitHub Actions scheduled workflows or supported webhook dispatchers) before changing infrastructure.
3. **Architecture & Gate Preservation:** Strictly preserve the 3-agent architecture (`zephyr-principal-builder`, `zephyr-adversarial-auditor`, `zephyr-final-arbiter`), independent read-only dual reviews (`ZEPHYR_AUDIT_REPORT_V1` + `ZEPHYR_AI_VERDICT_V3`), the exact-SHA merge gate (`node scripts/orchestrator.cjs merge --pr <n> --allow-triad`), and `HD-2026-12-25-06` containment.
4. **Zero-Cost, Single-Trigger & Secret Hygiene:** Zero paid services or credits, zero duplicate active triggers, and zero insecure or plaintext secrets.
5. **Consecutive Unattended Execution Proof:** Autonomous recovery may only be declared complete after demonstrating **3 consecutive unattended executions** backed by durable GitHub evidence (`zephyr-state` `executionLog`, check runs, or PR records).
6. **Continuous In-Session Remediation:** Continue executing HD-06 remediation Stages 7–9 in the current session without waiting idle for scheduler repairs.
7. **No Premature Phase 5 Authorization:** Never authorize Phase 5 cross-platform release work prematurely; `phase5Authorized` must remain `false` until Stages 1–7 close under dual-auditor verification and explicit owner authorization is recorded.

## HD-2026-12-26-01 — Phase 5 Cross-Platform Release Authorization (Owner Decision — AUTHORIZED, 2026-12-26)
Explicit owner decision superseding the `HD-2026-12-25-06` §15 / `HD-2026-12-25-08` §7 Phase 5 pause now that all 28/28 core feature milestones (Phases 0–4), all 64/64 `REMEDIATION_REGISTER_HD06.json` issues (Stages 1–7), and the Stage 9 independent dual regression audit (`AUD-STAGE9-f562ef8e-1` / `ARB-STAGE9-f562ef8e-1` on `f562ef8e634a8f7886a8654eedeea0db5fd9f300`, reconciled in PR #44) have passed:

1. **Authorized Scope (All 6 Phase 5 Cross-Platform Release Milestones):**
   - Sets `phase5Authorized: true` (`phase5AuthorizationDecision: "HD-2026-12-26-01"`) and authorizes execution of all 6 Phase 5 milestones in `docs/engineering/ROADMAP_DAG.json`:
     - `release-win-x64` — Windows x64 EXE distribution.
     - `release-macos-dmg` — macOS Intel (`x64`) and Apple Silicon (`arm64`) unsigned/ad-hoc DMG distribution with documented Gatekeeper instructions.
     - `release-linux-x64` — Linux x64 AppImage and DEB distribution.
     - `release-ios-web` — Offline-capable iPhone and iPad web applications (where technically feasible, published via free GitHub Pages).
     - `release-motionscope-chromium` — Cross-platform Chromium MV3 extension packaging and verification for MotionScope.
     - `release-safari-assessment` — Evidence-based Safari compatibility feasibility assessment.
2. **Usable Downloadable Applications (Not Merely Build Scripts):**
   - Deliverables must be real, usable downloadable applications and offline web bundles — not merely packaging scripts — with verified installation/unpacking, startup, offline operation, exports, and core product functionality on supported platforms, distributed exclusively via free **GitHub Releases** and **GitHub Pages**.
3. **Preserved Engineering, Security, Licensing & Review Hard Floors:**
   - Strictly preserves every existing Level 1 security boundary (`no eval`/`new Function`, strict CSP, Electron `sandbox: true` / `contextIsolation: true` / `nodeIntegration: false`, MV3 zero-PII/zero-network), permissive runtime license allowlist (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `CC0-1.0`, `zlib`) with the exact 12 pinned build-only unbundled `dev:true` exceptions under `HD-2026-12-25-07`, independent dual-auditor verification (`ZEPHYR_AUDIT_REPORT_V1` + `ZEPHYR_AI_VERDICT_V3`), mandatory exact-head CI, and fail-closed gated merges (`node scripts/orchestrator.cjs merge --pr <n> --allow-triad`).
4. **Architecture, Zero-Cost & Autonomous Execution Discipline:**
   - Strictly preserves the existing 3-agent architecture (1 orchestrator + 1 developer `zephyr-principal-builder` + 2 read-only auditors `zephyr-adversarial-auditor` and `zephyr-final-arbiter`), zero paid services/certificates/memberships/hosting/credits, zero duplicate AI triggers, and honest separation between unattended GitHub Actions heartbeat monitoring and AI execution.
5. **Honest Compatibility Claims & Escalation:**
   - Never claim platform compatibility, signing, or offline support without live reproducible verification evidence. Escalate only genuine external or platform limitations to `docs/engineering/HUMAN_DECISIONS.md`.

## HD-2026-12-26-02 — Final Adversarial Audit, Autonomous Remediation & Release Perfection Program (Owner Decision — AUTHORIZED, 2026-12-26)
Authoritative owner decision establishing the post-Phase-5 **Final Adversarial Audit, Autonomous Remediation & Release Perfection Program** across all four products (`foundry/`, `dimension/`, `reality/`, `motionscope/`) and the full release/packaging/governance ecosystem, superseding older triad-only review prose while strictly preserving all Level 1 hard security, license, CI, and fail-closed review-gate floors (`HD-2026-12-26-02` > `HD-2026-12-26-01` > `HD-2026-12-25-08` > `07` > `06` > `05` > `04` > `03` > `02` > `01`):

1. **Continuous Autonomous Audit-Remediate-Verify Loop:**
   - Execute `AUDIT -> REPRODUCE -> FIX -> TEST -> REAUDIT -> MERGE -> VERIFY -> REPEAT` across all four products, desktop packaging, release workflows, GitHub Pages, compliance/SBOM, and orchestration scripts until all completion gates are satisfied.
   - Every confirmed defect must have a deterministic falsification test reproducing the bug before implementation changes, followed by root-cause remediation and full fresh-SHA re-audit.
2. **Mandatory 5-Agent / 4-Auditor Architecture & Repository-Enforced Gate:**
   - Single autonomous orchestrator (`a9fa2f09-ddf4-508c-902a-ca8e55dbc978`, `flash_lite` router + `scripts/orchestrator.cjs`) coordinates **5 isolated subagents** (1 write-enabled builder + **4 independent read-only auditors**):
     - **Agent A (`zephyr-principal-builder`):** Write-enabled implementation, falsification tests, and remediation (never self-certifies).
     - **Agent B (`zephyr-scientific-auditor`, role `scientific`):** Strict read-only adversarial audit of numerical physics, geometry/CSG, 3D math/glTF, motion telemetry, and scientific invariants.
     - **Agent C (`zephyr-security-auditor`, role `security`):** Strict read-only adversarial audit of CSP, Electron sandbox/fuses, XSS/injection, MV3 zero-PII/zero-network, supply-chain/SPDX/SBOM, and workflow/gate security.
     - **Agent D (`zephyr-product-auditor`, role `product`):** Strict read-only adversarial audit of UX, WCAG AA, reduced motion, offline PWA/desktop packaging, exports, documentation honesty, and release artifacts.
     - **Agent E (`zephyr-final-arbiter`):** Strict read-only independent initial investigation and final synthesis verdict (`protocolVersion: "3.5"`, `auditorReportIds: { scientific, security, product }`).
   - Enforced at repository level via `scripts/verify-review-gate.cjs`, `.github/workflows/zephyr-review-gate.yml`, and `scripts/orchestrator.cjs`: automatically active for all PRs `>= 56` whenever `docs/engineering/AUDIT_PROGRAM_REGISTER.json` has `active: true` (preserving legacy triad verification for historical PRs `#1..#55`, including PR #55's controlled bootstrap merge).
   - Merging requires **FOUR distinct, unedited (`updated_at === created_at`), non-replayed exact-head PR comments** (3 `ZEPHYR_AUDIT_REPORT_V1` reports for `scientific`, `security`, `product` + 1 `ZEPHYR_AI_VERDICT_V3` `protocolVersion: "3.5"` verdict matching all 3 `reportId`s), honest `same_account_attestation`, zero unresolved P0/P1 findings across any auditor, and 100% passing non-skipped required CI checks (`app.id === 15368`).
3. **Mandatory Apple Silicon ARM64 Recovery Investigation & Native Verification:**
   - Investigate and recover native Apple Silicon (`arm64`) macOS DMG building and smoke verification under strict zero-cost constraints (free GitHub Actions/Releases/Pages only; zero paid runners, memberships, or certificates).
   - Epistemic honesty rules (non-negotiable): **cross-compilation != native verification**; **Rosetta x64 translation != native ARM64**; **Playwright WebKit on Linux != physical Apple hardware**; **skipped CI job != success**.
   - Track live evidence runs (`51882228303`, `51892344205`, `51894217083`, and subsequent runs) in `docs/engineering/AUDIT_PROGRAM_REGISTER.json`.
4. **Durable Audit Program Register:**
   - Persist program state, consecutive clean round counter, Apple Silicon recovery status, per-round audit records, findings, and unattended scheduled AI execution proofs in `docs/engineering/AUDIT_PROGRAM_REGISTER.json` (`baselineSha: "c817fe1f7c485eb174da5fbca2be2959c9045719"`).
   - `scripts/orchestrator.cjs plan` must dispatch `AUDIT_PROGRAM_ROUND` (`invokeAi: true`) whenever `AUDIT_PROGRAM_REGISTER.json` is active and any completion gate remains unsatisfied (instead of returning `NOOP`).
5. **Program Completion Gate & Marketing Hold:**
   - The program completes ONLY when ALL of the following are verified with durable repository/GitHub evidence:
     1. All 4 apps (`foundry/`, `dimension/`, `reality/`, `motionscope/`) and the full release/packaging/governance ecosystem have been comprehensively audited.
     2. Zero open confirmed P0/P1 defects remain.
     3. **3 consecutive comprehensive clean audit rounds** (`consecutiveCleanRounds >= 3`) pass with fresh isolated contexts and rotated adversarial scenarios.
     4. Apple Silicon ARM64 native verification is recovered (`nativeArm64Verified: true`) OR an explicit owner-approved limitation (`ownerAcceptedLimitation: true`) is recorded in `HUMAN_DECISIONS.md`.
     5. **3 genuine unattended scheduled AI executions** are verified with durable GitHub evidence.
   - **No marketing, public announcement, or community promotion** is permitted until all completion gates are satisfied.


