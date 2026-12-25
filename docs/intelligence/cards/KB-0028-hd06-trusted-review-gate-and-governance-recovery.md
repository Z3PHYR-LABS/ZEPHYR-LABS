# KB-0028 — Trusted Repository-Enforced Review Gate, SHA-Pinned Workflows & Durable Coordination (`HD-2026-12-25-06`)

- **ID:** `KB-0028`
- **Product:** `infra`
- **Task:** `HD-2026-12-25-06-stage2-stage3`
- **Date:** 2026-12-25
- **Status:** Implemented in PR #34; awaiting exact-head CI, dual audit, branch-protection update, and merge.

## Problem
Following the post-`HD-2026-12-25-05` independent adversarial audit (`8edc7abbbf2713db358746114041e29c64bd2d91`), multiple infrastructure gaps allowed bypasses or governance drift:
1. Policy-only ban on raw `gh pr merge` without a server-side `zephyr-review-gate` required commit status (`SYS-001`).
2. Legacy `creative-tools.yml` emitted duplicate `core`/`browser`/`windows` names with unpinned `npm install playwright`, while `check_run.app.id === 15368` and all three `windows (*)` smoke checks were not enforced (`SYS-003`, `SYS-004`).
3. `verify-review-gate.cjs` trusted mutable `updated_at`, allowed `same_account_attestation` to claim `cross_provider_verified`, matched inline severities case-sensitively, left `hasUsageLimitHit` sticky across resets, left `prHeadSha`/`currentHeadSha` optional, and lacked strict `protocolVersion`/`clearedFindingIds` validation (`SYS-009`..`SYS-013`, `SYS-042`, `SYS-043`).
4. Mutable runtime state in tracked `ORCHESTRATION_STATE.json` dirtied `main`, `codex.quotaExhausted` cleared when `openPrs` was empty, `parsePrCommentsSnapshot` used last-write-wins, and `SKILL.md` retained obsolete `@codex review` mandates (`SYS-008`, `SYS-014`, `SYS-015`, `SYS-045`, `SYS-058`).

## Primary Sources (3+ Independent)
1. **GitHub Docs — Security hardening for GitHub Actions (`pull_request_target`, SHA pinning, permissions):** https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions
   - Mandates pinning third-party actions to full 40-char commit SHAs, least-privilege `permissions`, and never checking out or executing untrusted PR head code inside `pull_request_target` / `workflow_run` workflows with `statuses: write`.
2. **GitHub Docs — About protected branches & required status checks:** https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
   - Documents required status checks pinned by GitHub App ID (`15368` for GitHub Actions) and Commit Statuses API (`zephyr-review-gate`) to prevent raw merge API bypasses.
3. **GitHub REST API Docs — Commit Statuses & Check Runs:** https://docs.github.com/en/rest/commits/statuses
   - Defines exact-SHA commit status posting (`state: success|failure`, `context: zephyr-review-gate`, `description <= 140 chars`) and combined status evaluation alongside check-runs.
4. **GitHub Security Lab — Preventing pwn requests:** https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/
   - Demonstrates why event payload fields must be consumed through `GITHUB_EVENT_PATH` rather than shell interpolation inside privileged workflows.

## Alternatives Compared (2+)
| Approach | Security / Bypass Resistance | Zero-Cost Single-Owner Fit | Verdict |
| :--- | :--- | :--- | :--- |
| **A. Trusted default-branch `zephyr-review-gate.yml` + pinned SHA workflows + `.zephyr-cache/` runtime state** | Blocks raw `gh pr merge` once required on `main`; avoids pwn-request execution; keeps `main` clean during `plan` | 100% free GitHub Actions, works on single-owner `Z3PHYR-LABS` where native PR approvals return HTTP 422 | **Selected** |
| **B. CLI-only ban on raw `gh pr merge`** | Policy-only; any API client or script bypasses dual-auditor verification (`SYS-001`) | Free | **Rejected** |
| **C. Paid GitHub Team/Enterprise rulesets or separate bot account** | Stronger native review enforcement | Violates strict zero-cost rule (`HD-2026-12-24-01`) | **Rejected** |

## Key Invariants & Caveats
- `zephyr-review-gate.yml` strictly checks out `ref: ${{ github.event.repository.default_branch }}` (`persist-credentials: false`) and reads event payloads exclusively via `node` + `GITHUB_EVENT_PATH`.
- `verify-review-gate.cjs` requires exact 40-char `prHeadSha` and `currentHeadSha`, `baseRefName === 'main'`, `app.id === 15368`, zero skipped required checks, immutable `created_at` with `updated_at === created_at`, `authenticated_external` for `cross_provider_verified`, case-insensitive blocking inline severities, temporally bound quota overrides, exact `protocolVersion === '3.4'`, and array `clearedFindingIds`.
- **Owner post-merge step:** Because `workflow_run` / `pull_request_target` execute from `main`, `zephyr-review-gate` commit statuses activate after PR #34 merges, at which point branch protection on `main` should require `zephyr-review-gate`, `windows (foundry)`, `windows (dimension)`, `windows (reality)` alongside existing 5 contexts and enable `required_conversation_resolution: true`.
