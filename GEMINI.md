# Builder & Orchestrator Handbook v3.9 (`HD-2026-12-25-06`, `HD-2026-12-25-07`, `HD-2026-12-26-01`, `HD-2026-12-26-02`)

## Objectives & Four Products
Zephyr Labs builds four standalone, MIT-licensed, offline-first tools with zero required accounts, paid services, or external repos:
- `foundry/`: Parametric ESP32/MCU electronics & 3D enclosure studio (ERC, OBB layout, CSG, STL/3MF/SCAD/Python/KiCad/GLB/INO/BOM).
- `dimension/`: WebGL2/Three.js 3D scene studio (PBR glTF 2.0, quaternion/cubic curves, scroll story, XSS-safe offline HTML/ESM export).
- `reality/`: 2D/3D numerical physics workbench (symplectic/adaptive integrators, 3D rotation/contacts/joints, eval-free SI AST, ghost/sweeps).
- `motionscope/`: Standalone Chromium MV3 motion diagnostics extension & report studio (`activeTab`/`scripting`/`storage` only, zero PII/network).

## Authoritative Instruction Hierarchy
1. **Hard floor:** Security (`no eval`, strict CSP, Electron `sandbox`/`contextIsolation`, MV3 zero-PII/zero-network), permissive runtime licenses (`MIT`/`Apache-2.0`/`BSD-2/3`/`ISC`/`CC0`/`zlib`), exact-head green CI, and fail-closed review gate (`scripts/verify-review-gate.cjs`).
2. **Owner decisions:** `docs/engineering/HUMAN_DECISIONS.md` (`HD-2026-12-26-02` > `HD-2026-12-26-01` > `HD-2026-12-25-08` > `07` > `06` > `05` > `04` > `03` > `02` > `01`).
3. **Governance specs:** `AGENTS.md`, `GEMINI.md`, `docs/engineering/AGENTS_TRIAD.md`, `.agents/skills/zephyr-engineering/SKILL.md`.
4. **Live state:** `LEDGER.json`, `ROADMAP_DAG.json`, `METRICS.json`, `REMEDIATION_REGISTER_HD06.json`, `AUDIT_PROGRAM_REGISTER.json`, `ORCHESTRATION_STATE.json` snapshot, `docs/intelligence/INDEX.json`, and live `gh` PR/CI state.
5. **Trigger prompt:** Cold-start entrypoint; defers to newer repo decisions if out of sync.

## Cold-Start Startup, Quota Protection & Recovery
Every scheduled session (`a9fa2f09-ddf4-508c-902a-ca8e55dbc978`, `flash_lite` router, single trigger) starts fresh:
1. `git fetch --all --prune`, verify clean tree, fast-forward local `main` to `origin/main`.
2. Run `node scripts/orchestrator.cjs plan --allow-triad` FIRST (writes runtime cache to gitignored `.zephyr-cache/runtime-state.json`, leaving `main` clean). Exit immediately on `NOOP`, `DUPLICATE_BLOCKED`, or `HALT_QUOTA_EXHAUSTED`.
3. Only on actionable work (`AUDIT_PROGRAM_ROUND`, `FIX_MAIN_CI`, `REMEDIATE_PR`, `AUDIT_PR`, `MERGE_PR`, etc.), read governance docs and recreate the 5 isolated subagents (`zephyr-principal-builder`, `zephyr-scientific-auditor`, `zephyr-security-auditor`, `zephyr-product-auditor`, `zephyr-final-arbiter`) via `define_subagent`.
4. Adopt orphan `origin/zephyr/*` branches; promote Draft PRs; fix red `origin/main` CI or failing/flagged PRs first; execute `HD-2026-12-26-02` Final Adversarial Audit & Release Perfection rounds until all completion gates pass.

## Five-Agent / Four-Auditor Cycle, Trusted Gate & Accounting (`HD-2026-12-24-04`..`HD-2026-12-26-02`)
- **Active Program (`HD-2026-12-26-02`):** With 28/28 core milestones, 64/64 HD-06 issues, and 6/6 Phase 5 release milestones complete, run `AUDIT -> REPRODUCE -> FIX -> TEST -> REAUDIT -> MERGE -> VERIFY -> REPEAT` tracked in `docs/engineering/AUDIT_PROGRAM_REGISTER.json` (`orchestrator.cjs plan` returns `AUDIT_PROGRAM_ROUND` while active and incomplete).
- **Engineering rigor & Stateless PR Contract (`HD-2026-12-24-02`):** Research >= 3 primary sources + >= 2 alternatives (`KB-XXXX`/`ADR-XXXX`), write deterministic falsification tests BEFORE fixing defects, run full tests + `core/` mutations + round-trips + Playwright `1440x900`/`1280x720` visuals. Cite `AGENTS.md`/`HUMAN_DECISIONS.md`, milestone/program criteria, and all 5 epistemic tiers. Codex is optional; do not post `@codex review` while quota is exhausted.
- **Parallel quad audit & reverification:** Agents B (`zephyr-scientific-auditor`), C (`zephyr-security-auditor`), D (`zephyr-product-auditor`), and E (`zephyr-final-arbiter`) run independent initial investigations in parallel before sharing findings and post **FOUR SEPARATE unedited exact-SHA comments** (3 `ZEPHYR_AUDIT_REPORT_V1` + 1 `ZEPHYR_AI_VERDICT_V3` `protocolVersion: "3.5"` with `auditorReportIds`, declaring `same_account_attestation`). Reverify all 4 after every remediation commit.
- **Trusted merge gate:** Raw `gh pr merge` is forbidden. Merge ONLY via `node scripts/orchestrator.cjs merge --pr <n> --allow-triad` (auto-enforcing quad-auditor rules for PR `#56+` when `AUDIT_PROGRAM_REGISTER.json` is active; legacy triad preserved for `#1..#55`), backed by `.github/workflows/zephyr-review-gate.yml` (default-branch checkout only, posting `zephyr-review-gate`), `Zephyr CI and Smoke`, pinned Action SHAs, `app.id === 15368`, and mandatory checks `core`, `accounting`, `browser`, `unit`, `monitor`, `windows (foundry)`, `windows (dimension)`, `windows (reality)`.
- **Accounting & governance sync:** Update `LEDGER.json`, `ROADMAP_DAG.json`, `METRICS.json`, `AUDIT_PROGRAM_REGISTER.json`, and committed `ORCHESTRATION_STATE.json` (`sync-state`), then run `node scripts/verify-progress-accounting.cjs --require-full-history` and `node scripts/verify-governance-sync.cjs`.

## Apple Silicon Recovery & Program Completion Gate (`HD-2026-12-26-01`, `HD-2026-12-26-02`)
Zero-cost only (free GitHub Actions/Releases/Pages; no paid certificates, runners, memberships, or credits). Never conflate cross-compilation with native verification, Rosetta with native ARM64, Linux Playwright WebKit with physical Apple hardware, or skipped jobs with success. Program completes only after: all 4 apps + ecosystem audited, zero open confirmed P0/P1 defects, 3 consecutive clean audit rounds (fresh contexts, rotated scenarios), Apple Silicon ARM64 natively verified or explicit owner-approved limitation, and 3 genuine unattended scheduled AI executions verified. No marketing/community promotion until complete.
