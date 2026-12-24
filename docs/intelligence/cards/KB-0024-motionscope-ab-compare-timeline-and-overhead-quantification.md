# KB-0024: MotionScope A/B Timeline Comparison, Accessible Controls & Recorder Overhead Quantification

## Context & Objectives
DAG task `motionscope-6` requires extending MotionScope's standalone Chromium Manifest V3 motion diagnostics extension with:
1. **A/B Timeline Comparison**: Synchronized comparative analysis of two motion captures (Baseline A vs Current B), supporting dual alignment (time elapsed vs normalized execution progress), multi-mode visualization (Overlay, Split dual-track, and Delta differences), discrete display cadence mismatch guards, and per-frame regression/improvement attribution.
2. **Accessible Controls (WCAG 2.1 AA)**: Full keyboard scrubbing and navigation across comparative timelines, ARIA live regions for screen-reader assistive technology, high-contrast visual differentiation (independent of color alone), and strict compliance with `prefers-reduced-motion` and strict CSP (`style-src 'self'`).
3. **Measured Overhead Quantification**: Direct measurement and transparent reporting of MotionScope's own runtime probe effect (instrumentation execution time per rAF tick, observer dispatch, and animation scan), ensuring the diagnostics engine itself does not induce the jank it measures, bounded to $< 0.2\text{ms}$ per frame ($< 1.5\%$ of a 16.7ms frame budget).

## Primary Sources
1. **W3C Web Content Accessibility Guidelines (WCAG) 2.1** (2018):
   - *Guideline 1.4.1 (Use of Color)*: Visual cues must use shape, contrast, and text markers, not color alone, to indicate regressions vs improvements.
   - *Guideline 2.1 (Keyboard Accessible)*: All timeline scrub and frame inspection controls must be fully operable using keyboard interfaces (ArrowLeft, ArrowRight, PageUp, PageDown, Home, End).
   - *Guideline 4.1.2 (Name, Role, Value)*: Accessible names, roles, values (`aria-valuenow`, `aria-valuemin`, `aria-valuemax`, `aria-valuetext`) on custom canvas scrub interfaces and view selectors.
2. **Chromium Compositor and Blink Rendering Architecture** (The Chromium Project):
   - *Main-thread rAF scheduling vs vsync ticks*: Frame intervals captured via `requestAnimationFrame` reflect main-thread frame generation timing. Discrete vsync harmonics (60Hz, 75Hz, 90Hz, 120Hz, 144Hz) must be checked across baseline and comparison to prevent false regression reporting when displays differ.
3. **Ferrari, D. (1978)**. *Computer Systems Performance Evaluation*. Prentice-Hall:
   - *Software Probe Effect & Instrumentation Overhead*: Any measurement harness introduces perturbation. Precise quantification of probe overhead ($T_{\text{overhead}}$) and duty cycle ($\frac{T_{\text{overhead}}}{T_{\text{total}}}$) is required to guarantee measurement fidelity and establish an acceptable measurement error bound.
4. **W3C High Resolution Time Level 3** (2023):
   - Use of monotonic sub-millisecond timestamps (`performance.now()`) for measuring internal callback durations without system clock skew or epoch jumps.
5. **OWASP Formula Injection Defense & RFC 4180**:
   - Defensive CSV export sanitization for comparative metric dumps: escaping leading `=`, `+`, `-`, `@`, `\t`, or `\r` tokens to prevent spreadsheet macro execution.

## Architectural Design

### 1. Synchronized A/B Timeline Comparison (`motionscope/compare.cjs` and `motionscope/extension/compare.js`)
Comparing two rAF recordings requires solving three key challenges:
- **Duration and Frame Count Asymmetry**: Baseline and Current recordings rarely have identical lengths or identical frame counts. We provide two alignment modes:
  * `time`: Aligns frames by absolute elapsed timestamp ($t \in [0, \max(D_A, D_B)]$).
  * `progress`: Aligns frames by normalized execution progress ($p = \frac{t}{D} \in [0, 1]$).
- **Nearest-Neighbor Frame Matching**: To compare without introducing synthetic interpolation artifacts into discrete vsync timings, for any cursor position, we locate the exact corresponding frame in each recording via binary search or monotonic step, and compute exact deltas:
  $$\Delta dt = dt_B - dt_A$$
- **Cadence Mismatch Detection**:
  If Baseline was recorded at 60Hz ($T_A \approx 16.67\text{ms}$) and Current at 120Hz ($T_B \approx 8.33\text{ms}$), raw $dt$ subtraction would report false "improvements" or "regressions". The comparator checks `cadenceA !== cadenceB` and alerts the user that recordings were captured across disparate display refresh rates.

### 2. Multi-Mode Visualization Architecture
The comparison canvas supports three distinct view modes:
- **Overlay Mode**: Both Baseline (cyan dashed/semi-transparent) and Current (purple/orange bars) plotted on a shared time axis, showing where current frames spike above baseline.
- **Split Mode**: Stacked dual tracks (Track A: Baseline, Track B: Current) with a unified vertical scrub bar spanning both tracks.
- **Delta Mode**: Plots $\Delta dt = dt_B - dt_A$ relative to a zero centerline. Spikes above zero indicate regressions (current was slower); valleys below zero indicate optimizations (current was faster). High-contrast patterns and directional badges prevent reliance on color alone.

### 3. Accessible Controls & WCAG Compliance
- Keyboard interactions:
  * Left / Right arrows: step cursor by 1 frame.
  * PageUp / PageDown: step cursor by 10 frames.
  * Home / End: jump to start / end of recording.
- Sliders and buttons equipped with `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, `aria-live="polite"`.
- Zero inline styles (`style="..."`) in HTML templates or dynamically inserted DOM nodes — all styled via CSS classes and canvas rendering to uphold strict CSP `style-src 'self'`.

### 4. Instrumentation Overhead Quantification
- MotionScope instruments its own rAF tick handler:
  ```javascript
  const t0 = perf ? perf.now() : 0;
  // internal recorder tick logic
  const cost = perf ? perf.now() - t0 : 0;
  this.overhead.totalMs += cost;
  this.overhead.sampleCount++;
  ```
- Exposes:
  * Cumulative instrumentation time ($\text{ms}$)
  * Average per-frame overhead ($\text{ms/frame}$)
  * Overhead percentage relative to total recording duration and 16.7ms frame budget
  * Microbenchmark function `benchmarkRecorderOverhead(iterations)` validating that average frame instrumentation cost is $< 0.1\text{ms}$ on standard hardware.

## Verification & Epistemic Status
- **Deterministic Falsification Tests**: `motionscope/tests/compare.test.cjs` and `motionscope/tests/compare.test.js` validating:
  * A/B summary delta calculation (fps, p95, slowPercent, dropped, cls).
  * Cadence mismatch detection (e.g. 60Hz vs 120Hz).
  * Time and progress nearest-frame alignment.
  * Overhead tracker accuracy and microbenchmark bounds.
  * RFC 4180 CSV comparative export with formula injection defense.
  * Keyboard navigation and ARIA attribute parity.
- **Mutation Testing**: `scripts/mutate-motionscope-compare.cjs` requiring 100% kill rate on comparison logic and overhead math.
- **End-to-End Installed Extension Verification**: `motionscope/tests/installed.test.cjs` loading real recordings and verifying the interactive compare UI in Chromium.
