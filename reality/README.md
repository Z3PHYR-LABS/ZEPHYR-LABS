# Zephyr Reality · 0.1 experimental

An offline interactive 2D physics workbench with four scenes, editable gravitational and collision settings, draggable bodies, real time energy plots, and scene import/export. It solves Newtonian point-body dynamics, soft spring forces and circle collisions with a fixed 240 Hz step. Open index.html directly in a browser. Run node test.cjs for six numerical checks.

This is not a general finite-element solver, fluid simulation, 3D engine or certified engineering tool. The elastic pendulum uses a stiff spring rather than an exact rigid constraint; integration introduces numerical error. Orbital gravity is softened. Use for exploration and education, not safety-critical design.

Windows portable packaging: see the repository's desktop build workflow. No server or paid API required.
