# Spatial laboratory

Open spatial.html from Reality or from the desktop application. Choose collision chamber, spatial pendulum, suspended chain or spring oscillator. Adjust gravity, restitution and spring stiffness, orbit the 3D view, and export/import JSON. Energy history separates kinetic, gravitational and elastic contributions. Fixed anchors remain stationary. Existing sphere-only exported scenes are accepted.

The solver uses a fixed 240 Hz semi-implicit Euler integrator, sphere impulse contacts and Hooke-law spring forces with damping. Links are elastic and rendered as straight rods; they are not rigid constraints. No angular rigid-body dynamics, fluid dynamics, general mesh collisions or engineering certification. Energy drift is expected, particularly with stiff springs or impacts. Twenty-five numerical checks are available in spatial.test.cjs. Browser and Windows packaging verification is tracked in CI.
