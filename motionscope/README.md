# MotionScope

**Every frame counts.** A local-first browser motion diagnostics workbench for creative developers, by Zephyr Labs.

MotionScope records visible requestAnimationFrame intervals, main-thread long tasks, layout shifts, input timing and browser-managed animation activity. Inspect the timeline, export measurements and compare recordings. No backend, API keys, analytics or mandatory AI.

> Version 0.1.0: initial developer preview. Not a Chrome Web Store release or replacement for Chrome Performance tools.

## Quick start

1. Download or clone this repository.
2. Open chrome://extensions (Edge: edge://extensions). Enable Developer mode.
3. Select **Load unpacked** and choose the motionscope/extension directory.
4. Visit a regular HTTP(S) website, click the extension icon and select **Start recording**.
5. Scroll or interact with the page. Open the extension again and choose **Stop & inspect**. Captures are limited to two minutes.
6. Inspect the timeline, filter events, change the slow interval threshold, export JSON or import a baseline.

To explore the report without installing the extension, run npm run demo from the motionscope folder and open http://localhost:8080/report.html. The demo uses explicitly labeled synthetic data.

## Measurements and limitations

- Visible-page rAF intervals, not compositor FPS or GPU timing.
- Long Task, Layout Instability and Event Timing entries where supported.
- Browser-managed CSS animations, transitions and WAAPI sampled about every 100 ms; short animations may be missed. GSAP and custom render loops are not directly enumerated.
- Capture-window CLS session metric, not full page-lifetime field CLS.
- Top-level document only. Navigation/reload can discard active capture. Bounded to 120 seconds, 18,000 frames, 3,000 events and 1,000 animation tracks. Recording adds some overhead.
- Comparisons are descriptive; use comparable device and interaction conditions. No exact call-stack attribution or guarantee of visual quality.

## Privacy

User-triggered active-tab access, scripting and local storage only. No network transmission. Most recent report retained locally. Captures include page origin, timing, viewport, tag names, animation names and interaction types, never typed keys or input values. Inspect exports for sensitive metadata before sharing.

## Tests

Node 20+; no runtime dependencies. Run npm test from this folder. An optional Python Playwright smoke test is in tests/browser_test.py. Actual installed extension integration is not yet verified. See [verification notes](docs/verification.md).

## Support

Contributions, reproducible bug reports and stars are welcome. Sponsorship is optional and verified payment links will be added when available. MIT licensed.
