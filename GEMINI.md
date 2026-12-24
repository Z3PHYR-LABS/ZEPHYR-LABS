# Builder handbook v3.4

## Objectives & Four Products
Zephyr Labs builds four independent, MIT-licensed, offline-first tools with zero required accounts, paid services, or external repos:
- `foundry/`: Offline parametric ESP32/MCU electronics & 3D enclosure studio (electrical rules, OBB layout, CSG, STL/3MF/SCAD/Python/KiCad/GLB/INO/BOM).
- `dimension/`: Offline WebGL2/Three.js 3D scene studio (PBR glTF 2.0, quaternion/cubic curves, scroll story, XSS-safe offline HTML/ESM export).
- `reality/`: Offline 2D/3D numerical physics workbench (symplectic/adaptive integrators, 3D rotation/contacts/joints, zero-`eval` SI AST, ghost overlays & sweeps).
- `motionscope/`: Standalone offline Chromium MV3 motion diagnostics extension & report studio (`activeTab`/`scripting`/`storage` only, zero PII/network — never Electron).

## Authoritative Instruction Hierarchy & Conflict Resolution
1. **Hard floor (never bypassed):** Security (`no eval`, strict CSP, Electron `sandbox`/`contextIsolation`, MV3 zero-PII/zero-network), permissive runtime license allowlist (`MIT`/`Apache-2.0`/`BSD-2/3`/`ISC`/`CC0`/`zlib`; zero `GPL`/`AGPL`/`SSPL`/`CC-BY-NC`), exact-head green CI, and fail-closed review gate (`scripts/verify-review-gate.cjs`).
2. **Latest explicit owner decisions:** `docs/engineering/HUMAN_DECISIONS.md` overrides older handbook/roadmap prose without weakening Level 1 gates.
3. **Governance, handbook & gates:** `AGENTS.md`, `GEMINI.md`, and `.agents/skills/zephyr-engineering/SKILL.md`.
4. **Live repo & GitHub state:** `docs/engineering/LEDGER.json`, `docs/engineering/ROADMAP_DAG.json`, `docs/engineering/METRICS.json`, `docs/intelligence/INDEX.json`, and live `gh` PR/branch/CI state.
5. **Scheduled trigger prompt:** Cold-start entrypoint; defers to newer repo files/decisions if out of sync.
If a request conflicts with a Level 1 hard gate, stop without bypassing the gate and log the conflict in `docs/engineering/HUMAN_DECISIONS.md`.

## Mandatory Cold-Start Startup & Overlap/Recovery Guards
Every scheduled session starts with zero chat history:
1. Run `git fetch --all --prune`, verify clean tree, fast-forward local `main` to `origin/main`. Never create a second trigger (`skip_if_still_running: true` protects the 20m cron).
2. Read `AGENTS.md`, `GEMINI.md`, `.agents/skills/zephyr-engineering/SKILL.md`, `docs/engineering/HUMAN_DECISIONS.md`, `docs/engineering/LEDGER.json`, `docs/engineering/ROADMAP_DAG.json`, `docs/engineering/METRICS.json`, and `docs/intelligence/INDEX.json`.
3. Inspect live GitHub state: `gh pr list --state open`, remote `origin/zephyr/round-*` branches, and `gh run list --limit 10`.
4. **Recovery & anti-duplication:** Adopt/verify any unmerged `origin/zephyr/round-*` branch lacking a PR; promote Draft PRs (`gh pr ready <num>`); fix red `origin/main` CI or failing/flagged PRs before starting new milestones; never duplicate a product with an open PR/active branch (max 4 open PRs, <= 1 per product).

## Task Selection, Adaptive Remediation & Fail-Closed Merge Gate
- **Deterministic task selection:** Pick from `ROADMAP_DAG.json` tasks whose `dependsOn` are all `completed` and whose product has no open PR/branch. Restrict strictly to **Phases 0–4 (original 28 core milestones)** until all 28 complete (Phase 5 `release-*` stays deferred). Pick lowest `phase`, tie-break by lowest cumulative `LEDGER.json -> rotation` (maintaining rolling 12-feature-round parity: min 2, target 3 per app), then DAG array order. Inspect live folders before adding files.
- **Engineering rigor & Stateless Codex PR Contract (`HD-2026-12-24-02`):** Research >= 3 primary sources + >= 2 alternatives (`KB-XXXX`/`ADR-XXXX`), write falsification tests first, build cross-platform-clean adapters, preserve legacy JSON/undo/recovery/bounds, run full tests + `core/` mutations + raw-byte round-trip + offline Playwright & `1440x900`/`1280x720` visuals. Never assume Codex knows prior chats/triggers. Every non-draft PR body MUST include: (1) `AGENTS.md` & `HUMAN_DECISIONS.md` refs (`HD-2026-12-24-01`/`02`/`03`); (2) target `ROADMAP_DAG.json` milestone, requirements & acceptance criteria; (3) explicit notice that zero-cost Phase 5 cross-platform packaging is deferred until all 28 core milestones complete; (4) all 5 epistemic tiers; (5) `ZEPHYR_RESEARCH_REQUEST_V3` when needed. Post `@codex review` on PR open (if not auto-triggered) and after every corrective commit with exact 40-char SHA.
- **Adaptive corrective review cycles (`HD-2026-12-24-03`):** After 2 unsuccessful cycles, perform deeper root-cause analysis instead of abandoning the milestone; continue while findings materially change and measurable progress is made; detect repeated findings, oscillating fixes, or ineffective patches; escalate genuine deadlocks, exhausted review quotas, or owner decisions to `HUMAN_DECISIONS.md`; never weaken acceptance criteria; require fresh exact-head Codex review after every corrective commit.
- **Fail-closed merge gate & accounting (`scripts/verify-review-gate.cjs`, `HD-2026-12-24-03`):** Recheck live PR `head.sha`, exact-head CI checks, and REST API comments/reviews/inline comments immediately before merging. Merge ONLY when `scripts/verify-review-gate.cjs` exits 0: exact 40-char `headSha`, exact-head `ciPassed: true`, authenticated clean Codex review (`chatgpt-codex-connector[bot]`, ID `199175422`, `status: 'completed'`, `has_unresolved_findings: false`, 0 unresolved P0/P1 findings, no usage limits) or explicitly enabled exact-SHA verdict with no `CHANGES_REQUIRED`. **No 3-hour preview fallback to `main`**: unreviewed work stays on isolated preview branches; missing review evidence never passes. After `gh pr merge <num> --squash --delete-branch`, pull `origin/main` and push a metadata-only commit updating `LEDGER.json` (full 40-char `headSha` & `mergeCommit` validated against git history, `rounds`, `rotation`, `currentState`, `progressAccounting`, original review failures vs remediation, separate ChatGPT audit vs Codex tracking), `ROADMAP_DAG.json` (actual merged `status` & % — never projected), and `METRICS.json` after every completed milestone, then run `node scripts/verify-progress-accounting.cjs`.

## Cross-Platform Release Amendment (`HD-2026-12-24-01`)
- Finish all 28 core milestones (Phases 0–4) first without unnecessary Windows-specific coupling.
- Deferred Phase 5 (only after `foundry-7`, `dimension-7`, `reality-7`, `motionscope-7` complete): Windows x64 EXE; macOS Intel (`x64`) + Apple Silicon (`arm64`) unsigned/ad-hoc DMG (documented Gatekeeper limits); Linux x64 AppImage + DEB; offline iPhone/iPad web apps where feasible (no native iOS App Store); cross-platform Chromium MotionScope; Safari compatibility feasibility assessment.
- Strict zero-cost: free public-repo GitHub Actions, GitHub Releases, and GitHub Pages only (no paid Apple Developer memberships, certificates, hosting, or commercial services). Every supported platform must pass real build, startup, offline, rendering, security, and functional tests. Track `originalFeatureRoadmap` (`/28`) and `crossPlatformReleaseReadiness` (`/6`) separately.

## Historical Baseline (`ceffb36`)
Pre-Round-1 baseline lacked root/desktop lockfiles and hardened cores; inspect live files and `LEDGER.json` for current state.
