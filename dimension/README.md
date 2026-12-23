# Zephyr Dimension · 0.1 experimental

An offline WebGL scene editor for creating simple interactive web experiences. Add procedural cubes, spheres and toruses, edit position/rotation keyframes, scale, color and easing, orbit the camera, preview the timeline, save/import JSON, and export a standalone HTML page with time-loop or scroll-controlled animation. No external runtime libraries or API keys. Export respects reduced-motion preferences.

Open index.html in a WebGL-enabled browser. Run node test.cjs for eight geometry, interpolation and validation checks. This is not yet a full website builder: no asset import, node shaders, collision physics, text layout, multi-page publishing or arbitrary GSAP integration. Visual browser rendering and Windows executable installation are not yet verified.

## 0.2 multi-keyframe timeline
The dope sheet supports 62 intermediate transform keys per object (plus two endpoints), a normalized 0–100% playhead, selectable markers, per-segment linear/smooth/hold/ease-in/ease-out curves, and key deletion. Scrub, add a key, then change its six transform fields. JSON and standalone HTML exports include the same sampling logic. Legacy scenes without intermediate keys remain compatible. Camera animation, model import, real PBR materials and arbitrary shader graphs remain future work. Rotation interpolation is Euler-component interpolation, not quaternion interpolation.
