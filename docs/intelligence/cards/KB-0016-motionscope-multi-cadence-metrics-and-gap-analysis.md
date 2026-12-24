# Knowledge Card KB-0016: MotionScope Multi-Cadence Metrics, Hidden Gap Segregation, LoAF Temporal Correlation, and Sanitized Export

## Metadata
- **ID:** `KB-0016`
- **Product:** `motionscope`
- **Task ID:** `motionscope-4`
- **Title:** MotionScope Multi-Cadence Display Metrics, Hidden Interval Segregation, LoAF Non-Causal Correlation, and RFC 4180 / Streaming NDJSON Sanitized Export
- **Primary Sources:**
  1. *W3C Long Animation Frames (LoAF) API Specification* — W3C Working Draft (2024–2026), `https://www.w3.org/TR/long-animation-frames/`
  2. *Chromium Rendering Pipeline & Stutter Metrics Architecture* — Chromium Speed Team, `https://chromium.googlesource.com/chromium/src/+/main/docs/speed/rendering/`
  3. *RFC 4180 Common Format and MIME Type for Comma-Separated Values (CSV)* — IETF RFC 4180, `https://datatracker.ietf.org/doc/html/rfc4180`
  4. *OWASP CSV Formula Injection Prevention Guide* — OWASP Foundation, `https://cheatsheetseries.owasp.org/cheatsheets/CSV_Injection_Cheat_Sheet.html`
- **Verified At:** 2026-12-24

---

## 1. Problem Statement & Epistemic Boundaries
In web performance engineering, quantifying smoothness requires analyzing main-thread `requestAnimationFrame` (rAF) callbacks without confusing main-thread timing with compositor rendering or hardware scanout. Four critical defects commonly invalidate browser motion metrics:
1. **Fixed 60 Hz Threshold Assumption:** Traditional performance audits flag frame intervals $> 25\text{ ms}$ or $> 50\text{ ms}$. On modern displays operating at $90\text{ Hz}$ ($\tau = 11.11\text{ ms}$), $120\text{ Hz}$ ($\tau = 8.33\text{ ms}$), or $144\text{ Hz}$ ($\tau = 6.94\text{ ms}$), a $14\text{ ms}$ frame misses an entire vsync cycle (a dropped frame), yet escapes detection under static $25\text{ ms}$ thresholds. Conversely, on Variable Refresh Rate (VRR / ProMotion) panels, idle throttle to $30\text{–}48\text{ Hz}$ represents power-saving panel adaptation rather than jank.
2. **Hidden Tab Interval Contamination:** When a user switches tabs or minimizes a browser window, the document enters `document.hidden = true`. Browsers throttle or pause `requestAnimationFrame` callbacks entirely. Naive wall-clock calculation ($\text{FPS} = 1000 \cdot N / \Delta t_{\text{wall}}$) averages background pauses into active rendering, corrupting a 60 Hz session down to 5 Hz and skewing P95/max interval calculations.
3. **LoAF / Long Task Causality Fallacy:** Long main-thread execution tasks (`longtask` or `loaf` $\ge 50\text{ ms}$) often overlap slow animation frames. However, attributing frame stutters exclusively to main-thread JavaScript commits a false cause fallacy: GPU contention, style recalcs, layout thrashing, and compositor scheduling contention frequently drive frame delivery delays. Metrics must strictly report *temporal overlap correlation*, not definitive causality.
4. **Export Formula Injection (DDE) Vulnerability:** Exporting performance traces to CSV exposes users to formula injection (CSV/Excel DDE injection) if malicious page titles, event target selectors, or injected performance marks begin with `=, +, -, @, \t, \r`.

---

## 2. Mathematical Architecture

### 2.1 Multi-Cadence Classification & Discrete Vsync Estimation
Supported standard display refresh cadences:
$$\mathcal{C} = \{60, 75, 90, 120, 144, 165, 240\}\text{ Hz}$$
Nominal interval for cadence $c \in \mathcal{C}$:
$$\tau_c = \frac{1000}{c}\text{ ms}$$
Given a sorted sequence of measured active frame intervals $\{dt_i\}_{i=1}^N$:
1. Compute median interval $\tilde{\tau} = \text{percentile}(\{dt_i\}, 0.5)$.
2. Select target cadence $c^* = \arg\min_{c \in \mathcal{C}} |\tilde{\tau} - \tau_c|$.
3. For each frame $i$, estimate vsync cycles:
   $$k_i = \frac{dt_i}{\tau_{c^*}}, \quad \text{dropped}_i = \max\left(0, \text{round}(k_i) - 1\right) \quad \text{if } dt_i > 1.5 \tau_{c^*}$$

### 2.2 Variable Refresh Rate (VRR) Heuristics
On fixed-refresh displays, frame intervals cluster tightly at integer vsync multiples ($1\tau, 2\tau, 3\tau$). On VRR/adaptive sync displays, interval lengths vary continuously across non-harmonic intermediate values. We compute the average harmonic fractional deviation:
$$\bar{\delta}_{\text{harmonic}} = \frac{1}{N} \sum_{i=1}^N \left| \frac{dt_i}{\tau_{c^*}} - \text{round}\left(\frac{dt_i}{\tau_{c^*}}\right) \right|$$
If $N \ge 30$, $\bar{\delta}_{\text{harmonic}} > 0.16$, and mean absolute deviation $\text{MAD} > 1.0\text{ ms}$, the trace is flagged as `isLikelyVRR = true` with the mandatory disclosure that interval variability reflects panel adaptation rather than compositor stutters.

### 2.3 Hidden Gap Segregation & Active Visible Interval Segmentation
To segregate paused background spans:
1. Parse explicit `visibilitychange` events: $[t_{\text{hidden}}, t_{\text{visible}}]$.
2. Parse implicit inactivity gaps where $t_i - (t_{i-1} + dt_i) > \tau_{\text{threshold}}$ ($500\text{ ms}$).
3. Segment contiguous visible frame sequences $\mathcal{S}_k = [f_{start}, f_{end}]$.
4. Compute visible rAF rate exclusively over active visible time:
   $$\text{FPS}_{\text{visible}} = \frac{1000 \cdot N_{\text{frames}}}{\sum_{i=1}^N dt_i}$$

### 2.4 LoAF and Long Task Overlap Correlation
For each slow frame $f$ spanning $[t_f - dt_f, t_f]$ and candidate task $T$ spanning $[t_T, t_T + d_T]$:
$$\text{Overlap}(f, T) = \max\left(0, \min(t_f, t_T + d_T) - \max(t_f - dt_f, t_T)\right)$$
If $\text{Overlap}(f, T) > 0$, the task is registered as temporally correlated. Reports accompany all correlated findings with:
> "Correlated main-thread task: long task / LoAF overlaps the frame interval. Main-thread execution correlates with the observed interval, but this indicates correlation not causality (GPU contention, style/layout, and compositor scheduling may contribute)."

### 2.5 RFC 4180 CSV & Streaming NDJSON Sanitization
All CSV cell values undergo formula injection sanitization:
$$\text{sanitize}(v) = \begin{cases}
"'" + v & \text{if } v \text{ starts with } \{=, +, -, @, \backslash t, \backslash r\} \\
v & \text{otherwise}
\end{cases}$$
Fields containing commas, double quotes, or newlines are enclosed in double quotes with internal quotes doubled (`""`).
Streaming NDJSON structures records into header metadata (`type: 'metadata'`), frame streams (`type: 'frame'`), event records (`type: 'event'`), and animation records (`type: 'animation'`) guaranteeing $O(1)$ streaming memory overhead and exact lossless round-trip parse parity.

---

## 3. Verification & Falsification
- **16 Analytical & Falsification Unit Tests (`motionscope/tests/metrics.test.js`)**:
  - Hidden gap isolation ensures visible 60 Hz rAF rate remains 60 Hz when interrupted by an 8-second hidden tab pause.
  - Multi-cadence detection successfully classifies 60 Hz, 90 Hz, 120 Hz, and 144 Hz fixtures and quantifies multi-vsync dropped frames.
  - VRR variance detection flags adaptive sync profiles with explicit caveats.
  - RFC 4180 CSV sanitization neutralizes leading `=, +, -, @` formula triggers.
  - Lossless NDJSON round-trip deserialization verified against golden fixtures.
  - Linear interpolation percentiles (P50, P90, P95, P99) pass floating-point and edge-case guards.
- **8 Targeted Mutation Tests (`scripts/mutate-motionscope-metrics.cjs`)**: 100% kill rate (8/8) verifying all core metrics invariants.
- **Playwright Installed Chromium Extension Integration**: Real MV3 extension execution with verified CSV and NDJSON export downloads and zero PII leaks.
