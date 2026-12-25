# ZEPHYR LABS

**Design in 3D. Build real hardware. Explore physics.**

Free, open-source, offline-first creative and engineering tools. Make a scroll-driven 3D web scene, generate a parametric electronics enclosure for slicing, or experiment with numerical physics. No required account, paid AI API or hosted service.

[Download source ZIP](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/archive/refs/heads/main.zip) · [Windows builds](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/actions/workflows/zephyr-ci-and-smoke.yml) · [Report a bug](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/issues/new/choose)

## Pick a project

| Project | Make something with it | Status |
|---|---|---|
| [Foundry](foundry/) | ESP32 wiring plans, orbitable hardware assembly, adjustable connector openings and direct enclosure STL/OpenSCAD exports | Experimental |
| [Dimension](dimension/) | WebGL scenes, multi-keyframe animation, scroll-linked and time-based standalone HTML export | Experimental |
| [Reality](reality/) | 2D and 3D sphere dynamics, elastic links, pendulums, energy measurement and JSON experiments | Experimental |
| [MotionScope](motionscope/) | Record and inspect website frame intervals, browser animations and performance signals | Developer preview |

## Try it in two minutes

Download the source ZIP, extract it, and open `foundry/index.html`, `dimension/index.html` or `reality/index.html` in a WebGL-capable browser. No build step is required for these source versions. MotionScope has separate extension installation instructions.

**Windows:** open a successful [Zephyr CI and Smoke workflow run](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/actions/workflows/zephyr-ci-and-smoke.yml) and download the corresponding Windows x64 artifact. Extract the ZIP and inspect or launch the unsigned experimental EXE. Artifact downloads may require GitHub login and expire. See [desktop instructions](desktop/README.md). No stable release or signature is claimed.

**Real screenshots:** [CI run with actual browser captures and Windows artifacts](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/actions/runs/51367912598) (earlier revision). Look for the Actual-browser-screenshots artifact; no concept renders are used as evidence. For current screenshots, use the latest successful workflow.

## Why support this?

We are building tools that let independent creators experiment locally and export their own work, instead of locking it into a subscription service. Useful contributions include real hardware measurements, reproducible bug reports, scene examples, performance tests, accessibility fixes, and documentation. Financial sponsorship information will be added only once a verified payment profile exists. You do not need to pay to use the software.

[Contribute](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Open an issue](https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/issues)

## Honest scope

Early experimental software, not a replacement for professional CAD, circuit simulation, 3D content creation or engineering analysis. Foundry hardware fit and generated firmware need independent validation; Reality's numerical approximations have limitations; Dimension lacks general asset import and full PBR; Windows launch and installed extension compatibility are not yet fully verified. Each project includes its own MIT license and documented tests.
