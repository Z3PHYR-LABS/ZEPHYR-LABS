# Builder & Orchestrator Handbook v3.5 (`HD-2026-12-25-05`)

## Objectives & Four Products
Zephyr Labs builds four independent, MIT-licensed, offline-first tools with zero required accounts, paid services, or external repos:
- `foundry/`: Offline parametric ESP32/MCU electronics & 3D enclosure studio (electrical rules, OBB layout, CSG, STL/3MF/SCAD/Python/KiCad/GLB/INO/BOM).
- `dimension/`: Offline WebGL2/Three.js 3D scene studio (PBR glTF 2.0, quaternion/cubic curves, scroll story, XSS-safe offline HTML/ESM export).
- `reality/`: Offline 2D/3D numerical physics workbench (symplectic/adaptive integrators, 3D rotation/contacts/joints, zero-`eval` SI AST, ghost overlays & sweeps).
- `motionscope/`: Standalone offline Chromium MV3 motion diagnostics extension & report studio (`activeTab`/`scripting`/`storage` only, zero PII/network — never Electron).

## Authoritative Instruction Hierarchy & Conflict Resolution
1. **Hard floor (never bypassed):** Security (`no eval`, strict CSP, Electron `sandbox`/`contextIsolation`, MV3 zero-PII/zero-network), permissive runtime license allowlist (`MIT`/`Apache-2.0`/`BSD-2/3`/`ISC`/`CC0`/`zlib`; zero `GPL`/`AGPL`/`SSPL`/`CC-BY-NC`), exact-head green CI, and fail-closed review gate (`scripts/verify-review-gate.cjs`).
2. **Latest explicit owner decisions:** `docs/engineering/HUMAN_DECISIONS.md` (`HD-2026-12-25-05` > `04` > `03` > `02` > `01`) overrides older prose without weakening Level 1 gates.
3. **Governance, handbook & triad specs:** `AGENTS.md`, `GEMINI.md`, `docs/engineering/AGENTS_TRIAD.md`, and `.agents/skills/zephyr-engineering/SKILL.md`.
4. **Live repo & GitHub state:** `LEDGER.json`, `ROADMAP_DAG.json`, `METRICS.json`, `ORCHESTRATION_STATE.json`, `docs/intelligence/INDEX.json`, and live `gh` PR/branch/CI state.
5. **Scheduled trigger prompt:** Cold-start entrypoint; defers to newer repo files/decisions if out of sync.
If any directive conflicts with a Level 1 hard gate, stop without bypassing the gate and log it in `docs/engineering/HUMAN_DECISIONS.md`.

## Mandatory Cold-Start Startup, Quota Protection & Recovery
Every scheduled session (`a9fa2f09-ddf4-508c-902a-ca8e55dbc978`, `flash_lite` router, single trigger — never create duplicates) starts with zero chat history:
1. Run `git fetch --all --prune`, verify clean tree, fast-forward local `main` to `origin/main`.
2. Run `node scripts/orchestrator.cjs plan --allow-triad` FIRST. If `plan.action` is `NOOP`, `DUPLICATE_BLOCKED`, or `HALT_QUOTA_EXHAUSTED`, exit immediately without invoking heavier models.
3. Only on actionable work, read `AGENTS.md`, `GEMINI.md`, `docs/engineering/AGENTS_TRIAD.md`, `docs/engineering/HUMAN_DECISIONS.md`, `LEDGER.json`, `ROADMAP_DAG.json`, `METRICS.json`, and `ORCHESTRATION_STATE.json`, and recreate the 3 isolated roles (`zephyr-principal-builder`, `zephyr-adversarial-auditor`, `zephyr-final-arbiter`) via `define_subagent`.
4. **Recovery & anti-duplication:** Adopt any unmerged `origin/zephyr/round-*` branch lacking a PR; promote Draft PRs (`gh pr ready <num>`); fix red `origin/main` CI or failing/flagged PRs before new milestones; never duplicate a product with an open PR/active branch (max 4 open PRs, <= 1 per product).

## Three-Agent Cycle, Deterministic Gated Merge & Accounting (`HD-2026-12-24-04`, `HD-2026-12-25-05`)
- **Deterministic task selection:** Pick from `ROADMAP_DAG.json` tasks whose `dependsOn` are all `completed` and whose product has no open PR/branch. Restrict strictly to **Phases 0–4 (original 28 core milestones)** until all 28 complete (Phase 5 `release-*` stays deferred). Pick lowest `phase`, tie-break by lowest cumulative `LEDGER.json -> rotation`, then DAG array order.
- **Engineering rigor & Stateless PR Contract (`HD-2026-12-24-02`):** Research >= 3 primary sources + >= 2 alternatives (`KB-XXXX`/`ADR-XXXX`), write falsification tests first, build cross-platform-clean adapters, preserve legacy JSON/undo/recovery/bounds, run full tests + `core/` mutations + raw-byte round-trip + offline Playwright & `1440x900`/`1280x720` visuals. Every non-draft PR body must include `AGENTS.md`/`HUMAN_DECISIONS.md` refs, target milestone acceptance criteria, deferred Phase 5 notice, and all 5 epistemic tiers. Codex is optional when available — do NOT spam `@codex review` while Codex quota is exhausted.
- **Independent dual audit & adaptive remediation:** Both read-only auditors (`zephyr-adversarial-auditor` and `zephyr-final-arbiter`) run independent initial assessments in parallel before sharing findings and post TWO SEPARATE exact-SHA PR comments (`ZEPHYR_AUDIT_REPORT_V1` and `ZEPHYR_AI_VERDICT_V3`, honestly declaring `same_account_attestation`). After any remediation commit by `zephyr-principal-builder`, BOTH auditors independently re-verify the new exact `headSha` in two new separate comments.
- **Deterministic gated merge & repository branch protection:** Raw `gh pr merge` is forbidden. Merge ONLY via `node scripts/orchestrator.cjs merge --pr <n> --allow-triad`, which refuses to merge unless `verify-review-gate.cjs` exits 0 (exact live `currentHeadSha` match, ALL required non-skipped CI checks `core`, `accounting`, `browser`, `unit`, `monitor` + executed checks `completed` & `success`, BOTH separate exact-head auditor comments valid, zero unresolved P0/P1 findings). GitHub branch protection on `main` additionally enforces required status checks (`enforce_admins: true`).
- **Post-merge accounting & state persistence:** After every merge, update `LEDGER.json` (full 40-char `headSha` & `mergeCommit`, keeping governance PRs in `governanceMerges[]` excluded from product counts, preserving any failed-merge history honestly), `ROADMAP_DAG.json`, `METRICS.json`, and `ORCHESTRATION_STATE.json` (`node scripts/orchestrator.cjs sync-state`), and verify `node scripts/verify-progress-accounting.cjs --require-full-history` exits 0 (reconciling every merged PR commit since baseline `ceffb36`).

## Cross-Platform Release Amendment (`HD-2026-12-24-01`)
- Finish all 28 core milestones (Phases 0–4) first without unnecessary Windows-specific coupling.
- Deferred Phase 5 (only after `foundry-7`, `dimension-7`, `reality-7`, `motionscope-7` complete): Windows x64 EXE; macOS Intel (`x64`) + Apple Silicon (`arm64`) unsigned/ad-hoc DMG (documented Gatekeeper limits); Linux x64 AppImage + DEB; offline iPhone/iPad web apps where feasible (no native iOS App Store); cross-platform Chromium MotionScope; Safari compatibility feasibility assessment.
- Strict zero-cost: free public-repo GitHub Actions, GitHub Releases, and GitHub Pages only. Every supported platform must pass real build, startup, offline, rendering, security, and functional tests. Track `originalFeatureRoadmap` (`/28`) and `crossPlatformReleaseReadiness` (`/6`) separately.
