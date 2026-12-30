# Zephyr Reality · 1.0.0

An offline interactive 2D and 3D numerical physics workbench with symplectic and adaptive integrators, 3D rotation/contacts/joints, an eval-free SI expression AST, energy/momentum diagnostics, ghost comparisons, parameter sweeps, and JSON scene import/export. Open `index.html` directly in a browser (or launch `spatial.html` for the Spatial 3D Lab). Run `node --test test.cjs` and `node spatial.test.cjs` for automated checks.

This is an educational and prototyping numerical solver, not a general finite-element solver, fluid simulation, or certified safety-critical engineering tool. The elastic pendulum uses a stiff spring rather than an exact rigid constraint; numerical integration introduces error bounded by step-size and stiffness guards. Orbital gravity is softened.

Packaging & offline access: desktop builds target Windows x64, Linux x64 (`.AppImage` / `.deb`), and macOS Intel x64 (`.dmg`; Apple Silicon arm64 gated pending native verification), plus the offline GitHub Pages web suite. No server, account, or paid API required.

## Spatial 3D Laboratory
Use the link in the main page to open `spatial.html`, the separate XYZ particle/sphere spring-damper & impulse-contact laboratory (Courant-substepped elastic rod links, no angular rigid-body dynamics). See [SPATIAL.md](SPATIAL.md).
