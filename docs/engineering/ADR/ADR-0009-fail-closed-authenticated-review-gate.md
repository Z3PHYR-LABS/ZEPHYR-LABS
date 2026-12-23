# ADR-0009: Fail-Closed Authenticated Review Gate

- **Status**: Proposed (remediation PR #9, pending exact-head verification)
- **Date**: 2026-12-23
- **Products**: All (`foundry/`, `dimension/`, `reality/`, `motionscope/`)
- **Related PRs**: PR #6, PR #7, PR #9

## Context

The retrospective quality audit of merged PRs #1–#8 discovered two critical merge-gate failures:

1. **PR #6 (`dimension-2`, head `8b9abdca0b05b648e5022741667c7148410c123d`)**: Codex (`chatgpt-codex-connector[bot]`, ID `199175422`) posted a comment containing the phrase `"Didn't find any major issues. :tada:"` on the second commit, while its authenticated `<!-- codex-review-state:v1 -->` metadata still recorded `status: "completed"` and `has_unresolved_findings: true`, and finding 1 (`dimension/renderer.js:553` interleaved positions/normals) remained unresolved on `main`.
2. **PR #7 (`reality-2`, head `1cd22edd2b812d10e0079047b59aa943ab65588f`)**: Codex posted a usage-limit notice (`You have reached your Codex usage limits for code reviews.`) and subsequently posted two unresolved P1 inline findings (`reality/integrators.js:147` and `reality/integrators.js:389`) with `has_unresolved_findings: true`. The PR was merged because no GitHub `CHANGES_REQUIRED` review state was submitted.
3. **PR #9 initial commit (`12ea5d4b554526dcad23b272aa1ba2dd91b7640c`)**: Codex identified two P1 flaws in the initial hardened gate:
   - Substring login matching (`login.includes('codex')`) allowed an unauthenticated account such as `attacker-codex` to spoof `codex-review-state:v1` metadata.
   - Exact-head `has_unresolved_findings: true` metadata only set `botReviewSuccess = false`, permitting fallthrough to `allowSameAccountAttestation` or the 3-hour `preview` fallback.

## Alternatives Considered

1. **Regex parsing of human-readable comment phrases** (`"Didn't find any major issues"`): Rejected. Human-facing summary prose can contradict unresolved review threads or metadata, and cannot prove SHA binding or absence of usage limits.
2. **GitHub review `state` field alone (`APPROVED`/`CHANGES_REQUESTED`)**: Rejected. `chatgpt-codex-connector[bot]` submits findings with `state: "COMMENTED"`, never `REQUEST_CHANGES`, and cannot be trusted as an approval signal without inspecting metadata and inline threads.
3. **Authenticated exact-ID metadata + inline thread inspection + fail-closed ordering (Chosen)**: Parse structured `codex-review-state:v1`, `codex-review-receipt:v1`, and `ZEPHYR_AI_VERDICT_V3` ONLY from actors verified by exact login/association AND numeric GitHub user ID (`trustedBotId`, `ownerId`), enforce every fail-closed check BEFORE evaluating any fallback, fail closed on malformed JSON, stale SHAs, usage-limit notices lacking strictly newer clean completion, and unresolved P0/P1 findings, and ignore builder-generated ledger entries completely.

## Decision & Invariants

1. `scripts/verify-review-gate.cjs` requires:
   - Exact 40-hex `headSha` and `ciPassed === true`.
   - Exact trusted bot identity (`chatgpt-codex-connector[bot]` / `chatgpt-codex-connector`, numeric `userId === trustedBotId`, and `type === 'Bot'` when present).
   - Immediate rejection (before any fallback) if exact-head `code_review` or `security_review` metadata has `status !== 'completed'`, `has_unresolved_findings === true`, or non-boolean `has_unresolved_findings`.
   - Immediate rejection on Codex usage-limit notices unless a strictly newer authenticated clean completion on exact `headSha` exists with valid timestamps.
   - Immediate rejection on malformed `codex-review-state:v1` or `ZEPHYR_AI_VERDICT_V3` JSON, exact-head `CHANGES_REQUIRED`, unresolved `independentAuditFindings`, or unresolved blocking inline comments (`P0`/`P1`/`BLOCKER`/`MAJOR`).
   - Prior-SHA inline P0/P1 findings remain blocking unless chronology is strictly established (`rcTs` finite) AND: for trusted-bot findings, exact-head authenticated Codex metadata confirms `status: "completed"`, `has_unresolved_findings: false`, `has_any_findings: false`, and `codexCodeReviewTs > rcTs`; for trusted-human/auditor findings, the thread is resolved (`isResolved === true`) or a strictly newer exact-head `VERIFIED` verdict from the pinned owner/`trustedAuditorId` exists.
   - Exact-head or unattributed unresolved inline P0/P1 findings and `CHANGES_REQUESTED` reviews from EITHER the trusted bot OR trusted human reviewers (owner, `trustedAuditorId`, or any `COLLABORATOR`/`MEMBER` even when `trustedAuditorId` is pinned) always fail closed. Prior-commit `CHANGES_REQUESTED` reviews require a strictly newer exact-head `APPROVED` review from the same reviewer or a pinned `VERIFIED` verdict (or newer clean Codex metadata for bot reviews).
   - Multiple exact-head `codex-review-state:v1` comments require deterministic finite timestamps; same-timestamp contradictory metadata fails closed. Prose `codex-review-receipt:v1` comments never clear usage-limit exhaustion.
   - Builder ledger fields (`ledger`, `ledgerVerdict`, `claimedVerified`) are never consulted for authorization.
2. `scripts/test-review-gate.cjs` (39 regression and falsification tests) runs inside both `npm test` and `.github/workflows/zephyr-ci-and-smoke.yml`.
3. Inputs passed to `scripts/verify-review-gate.cjs` must be fetched from authenticated GitHub REST API endpoints (`issues/<n>/comments`, `pulls/<n>/reviews`, `pulls/<n>/comments`) so numeric `user.id` and `user.type` are preserved.

## Consequences

- Merging on ambiguous prose, spoofed logins, stale commits, usage-limit failures, or contradictory owner attestations is permanently blocked.
- Recovery after a usage-limit notice requires a genuinely completed, timestamped clean review on the exact `headSha`.
- Historical mistakes remain visibly documented in `LEDGER.json` and `FAILURES_AND_LESSONS.jsonl` rather than concealed.
