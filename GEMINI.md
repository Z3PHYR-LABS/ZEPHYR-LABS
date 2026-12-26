# Builder & Orchestrator Handbook v3.8 (`HD-2026-12-25-06`, `HD-2026-12-25-07`, `HD-2026-12-26-01`)

## Objectives & Four Products
Zephyr Labs builds four standalone, MIT-licensed, offline-first tools with zero required accounts, paid services, or external repos:
- `foundry/`: Parametric ESP32/MCU electronics & 3D enclosure studio (ERC, OBB layout, CSG, STL/3MF/SCAD/Python/KiCad/GLB/INO/BOM).
- `dimension/`: WebGL2/Three.js 3D scene studio (PBR glTF 2.0, quaternion/cubic curves, scroll story, XSS-safe offline HTML/ESM export).
- `reality/`: 2D/3D numerical physics workbench (symplectic/adaptive integrators, 3D rotation/contacts/joints, eval-free SI AST, ghost/sweeps).
- `motionscope/`: Standalone Chromium MV3 motion diagnostics extension & report studio (`activeTab`/`scripting`/`storage` only, zero PII/network).

## Authoritative Instruction Hierarchy
1. **Hard floor:** Security (`no eval`, strict CSP, Electron `sandbox`/`contextIsolation`, MV3 zero-PII/zero-network), permissive runtime licenses (`MIT`/`Apache-2.0`/`BSD-2/3`/`ISC`/`CC0`/`zlib`), exact-head green CI, and fail-closed review gate (`scripts/verify-review-gate.cjs`).
2. **Owner decisions:** `docs/engineering/HUMAN_DECISIONS.md` (`HD-2026-12-26-01` > `HD-2026-12-25-08` > `07` > `06` > `05` > `04` > `03` > `02` > `01`).
3. **Governance specs:** `AGENTS.md`, `GEMINI.md`, `docs/engineering/AGENTS_TRIAD.md`, `.agents/skills/zephyr-engineering/SKILL.md`.
4. **Live state:** `LEDGER.json`, `ROADMAP_DAG.json`, `METRICS.json`, `REMEDIATION_REGISTER_HD06.json`, `ORCHESTRATION_STATE.json` snapshot, `docs/intelligence/INDEX.json`, and live `gh` PR/CI state.
5. **Trigger prompt:** Cold-start entrypoint; defers to newer repo decisions if out of sync.

## Cold-Start Startup, Quota Protection & Recovery
Every scheduled session (`a9fa2f09-ddf4-508c-902a-ca8e55dbc978`, `flash_lite` router, single trigger) starts fresh:
1. `git fetch --all --prune`, verify clean tree, fast-forward local `main` to `origin/main`.
2. Run `node scripts/orchestrator.cjs plan --allow-triad` FIRST (writes runtime cache to gitignored `.zephyr-cache/runtime-state.json`, leaving `main` clean). Exit immediately on `NOOP`, `DUPLICATE_BLOCKED`, or `HALT_QUOTA_EXHAUSTED`.
3. Only on actionable work, read governance docs and recreate `zephyr-principal-builder`, `zephyr-adversarial-auditor`, and `zephyr-final-arbiter` via `define_subagent`.
4. Adopt orphan `origin/zephyr/round-*` branches; promote Draft PRs; fix red `origin/main` CI or failing/flagged PRs first; execute authorized Phase 5 cross-platform release milestones (`phase5Authorized: true` per `HD-2026-12-26-01`).

## Three-Agent Cycle, Trusted Gate & Accounting (`HD-2026-12-24-04`, `HD-2026-12-25-05`, `HD-2026-12-25-06`, `HD-2026-12-26-01`)
- **Task selection:** With `REMEDIATION_REGISTER_HD06.json` closed (64/64) and 28/28 core milestones complete, execute the 6 authorized Phase 5 release milestones in `ROADMAP_DAG.json` (`phase5Authorized: true`).
- **Engineering rigor & Stateless PR Contract (`HD-2026-12-24-02`):** Research >= 3 primary sources + >= 2 alternatives (`KB-XXXX`/`ADR-XXXX`), write falsification tests first, run full tests + `core/` mutations + round-trips + Playwright `1440x900`/`1280x720` visuals. Cite `AGENTS.md`/`HUMAN_DECISIONS.md`, milestone criteria, deferred Phase 5 notice, and all 5 epistemic tiers. Codex is optional; do not post `@codex review` while quota is exhausted.
- **Parallel dual audit & reverification:** Agent B (`zephyr-adversarial-auditor`) and Agent C (`zephyr-final-arbiter`) run independent initial assessments in parallel (`4a_auditor_initial` + `4b_arbiter_initial`) before sharing findings and post TWO SEPARATE unedited exact-SHA comments (`ZEPHYR_AUDIT_REPORT_V1` and `ZEPHYR_AI_VERDICT_V3`, declaring `same_account_attestation`). Reverify both after every remediation commit.
- **Trusted merge gate:** Raw `gh pr merge` is forbidden. Merge ONLY via `node scripts/orchestrator.cjs merge --pr <n> --allow-triad`, backed by `.github/workflows/zephyr-review-gate.yml` (default-branch checkout only, posting commit status `zephyr-review-gate`), `Zephyr CI and Smoke`, pinned Action SHAs, `app.id === 15368`, and mandatory checks `core`, `accounting`, `browser`, `unit`, `monitor`, `windows (foundry)`, `windows (dimension)`, `windows (reality)`.
- **Accounting & governance sync:** Update `LEDGER.json`, `ROADMAP_DAG.json`, `METRICS.json`, `REMEDIATION_REGISTER_HD06.json`, and committed `ORCHESTRATION_STATE.json` (`sync-state`), then run `node scripts/verify-progress-accounting.cjs --require-full-history` and `node scripts/verify-governance-sync.cjs`.

## Authorized Phase 5 Cross-Platform Release (`HD-2026-12-24-01`, `HD-2026-12-25-06`, `HD-2026-12-26-01`)
Authorized (`phase5Authorized: true`) after 28/28 core milestones + 64/64 HD-06 issues + Stage 9 dual regression audit closed: Windows x64 EXE; macOS Intel + Apple Silicon unsigned/ad-hoc DMG; Linux x64 AppImage + DEB; offline iPhone/iPad web apps where feasible; cross-platform Chromium MotionScope; Safari feasibility assessment. Deliver usable downloadable apps via free GitHub Releases/Pages only; real per-platform tests required. Track `originalFeatureRoadmap` (`/28`) and `crossPlatformReleaseReadiness` (`/6`) separately.
