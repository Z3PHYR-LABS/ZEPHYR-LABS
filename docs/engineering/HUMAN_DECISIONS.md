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


