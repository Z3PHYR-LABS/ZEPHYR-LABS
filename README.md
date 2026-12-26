# ZEPHYR LABS

**Design in 3D. Build real hardware. Explore physics. Inspect web motion.**

Free, MIT-licensed, offline-first creative and engineering tools. Build parametric electronics enclosures, author PBR 3D web scenes, run 2D/3D numerical physics experiments, or diagnose browser frame timing — with zero required accounts, zero telemetry, and zero paid services.

[Launch Offline Web App (GitHub Pages PWA)](https://z3phyr-labs.github.io/ZEPHYR-LABS/) · [GitHub Releases](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/releases) · [CI & Smoke](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/actions/workflows/zephyr-ci-and-smoke.yml) · [Download source ZIP](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/archive/refs/heads/main.zip) · [Report a bug](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/issues/new/choose)

## Pick a project

| Project | Shipped capabilities | Distribution |
|---|---|---|
| [Foundry](foundry/) | Parametric ESP32/MCU electronics & 3D enclosure studio: ERC/pin rules, OBB layout & keep-outs, CSG mesh validation, STL/3MF/OpenSCAD/Python/KiCad/GLB/INO/BOM exports | Web/PWA, Windows x64, Linux x64, macOS DMG |
| [Dimension](dimension/) | WebGL2 3D scene studio: PBR glTF 2.0 / GLB import, quaternion & cubic animation curves, scroll-driven stories, XSS-safe offline HTML & ESM exports | Web/PWA, Windows x64, Linux x64, macOS DMG |
| [Reality](reality/) | 2D/3D numerical physics workbench: symplectic & adaptive integrators, 3D rigid-body rotation/contacts/joints, eval-free SI expression AST, ghost overlays & parameter sweeps | Web/PWA, Windows x64, Linux x64, macOS DMG |
| [MotionScope](motionscope/) | Standalone Chromium MV3 motion diagnostics extension & report studio: visible rAF percentiles, hidden-tab gap detection, LoAF correlation, zero PII & zero extension network (`activeTab`/`scripting`/`storage` only) | Unpacked Chromium MV3 ZIP (Chrome, Edge, Brave) |

## Try it in two minutes

- **Browser / iOS & iPadOS / Offline PWA:** Open the live [Zephyr Labs Offline Web App](https://z3phyr-labs.github.io/ZEPHYR-LABS/) (supports offline service-worker caching and Add to Home Screen), or download the source ZIP and open `foundry/index.html`, `dimension/index.html`, or `reality/index.html` directly.
- **Desktop Apps (Windows x64, Linux x64 AppImage & DEB, macOS DMG):** Download unsigned/ad-hoc packages and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/releases). See [Desktop Installation Guide](desktop/README.md) and [macOS Installation Guide](docs/engineering/MACOS_INSTALLATION.md) (check each release's `RELEASE_NOTES.md` and `SHA256SUMS.txt` for native Apple Silicon `arm64` DMG availability).
- **MotionScope Chromium MV3 Extension:** Download `Zephyr-motionscope-<version>-chromium-mv3.zip` from [GitHub Releases](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/releases) and follow the [MotionScope Installation Guide](docs/engineering/MOTIONSCOPE_INSTALLATION.md).

## Why support this?

We build standalone tools that let independent creators and engineers work locally and export their own artifacts without subscription lock-in. Contributions welcome: real hardware measurements, reproducible bug reports, scene/physics examples, performance tests, accessibility improvements, and documentation. You never need to pay to use this software.

[Contribute](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Desktop Guide](desktop/README.md) · [macOS Guide](docs/engineering/MACOS_INSTALLATION.md) · [MotionScope Guide](docs/engineering/MOTIONSCOPE_INSTALLATION.md) · [Open an issue](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/issues)

## Honest scope

Zephyr Labs ships verified offline-first tools under a strict zero-cost policy (unsigned Windows EXE / Linux AppImage & DEB / ad-hoc-signed macOS DMG; no paid code-signing certificates or store fees). Foundry hardware fit, electrical clearances, and generated firmware require independent physical validation and carry no regulatory certification claims; Reality's numerical integrators have documented timestep/stiffness bounds; MotionScope reports rAF frame timing and LoAF correlation rather than compositor FPS or causality; and native Apple Silicon (`arm64`) `.dmg` binaries are included only in releases where GitHub's hosted ARM64 runner job (`build-macos-arm64-dmg`) succeeded (see each release's `RELEASE_NOTES.md`). Each project includes its own MIT license, SBOM/notices, and automated verification suite.
