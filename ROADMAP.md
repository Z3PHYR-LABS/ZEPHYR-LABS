# Roadmap

## Flagship creation tools
- Reality: numerical core and four experiments → rigid constraints, editable spring graph, deterministic replay, richer visualization, quantitative validation.
- Foundry: validated classic ESP32 starter projects → real board/component catalog with datasheet references, firmware compilation tests, connector/mounting geometry, physical fit checks, circuit simulation research.
- Dimension: WebGL primitives and two-keyframe motion → multi-keyframe timeline, asset import, materials/shader graph, richer standalone code export, responsive scenes.
- MotionScope: verify installed Chromium extension, extend motion regression measurements.

## Distribution

Independent folders, licenses, versioned packages and tests. Core 28-milestone feature development (Phases 0–4 in `docs/engineering/ROADMAP_DAG.json`) completes first without Windows-specific coupling.

Completed cross-platform release phase (Phase 5, `HD-2026-12-24-01` / `HD-2026-12-26-01`, 6/6 milestones complete; continuous final audit program `HD-2026-12-26-02` active; strictly zero-cost via public GitHub Actions, GitHub Releases, and GitHub Pages; native Apple Silicon `arm64` gated pending native verification):
- Windows x64 EXE distribution
- macOS Intel (`x64`) and Apple Silicon (`arm64`) unsigned or ad-hoc-signed DMG distribution with documented installation limitations
- Linux x64 AppImage and DEB distribution
- Offline-capable iPhone and iPad web applications where technically feasible (no native iOS App Store requirement)
- Cross-platform Chromium extension compatibility for MotionScope
- Safari compatibility feasibility assessment

Every advertised platform must pass real build, startup, offline, rendering, security, and functional tests before being claimed as supported.

Earlier utility concepts (StackRescue, ProofBuild, ContextBridge, RepoAtlas, MCP Forge, DependencyTimeMachine) remain parked, not released. Focus on tools for creating real things.

No project is considered stable merely because source or a preview was published.
