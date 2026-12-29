# Zephyr Labs — Safari & WebKit Compatibility Feasibility Assessment (`release-safari-assessment`)

**Decision References:** `HD-2026-12-24-01`, `HD-2026-12-26-01` (Phase 5 Cross-Platform Release, strictly zero-cost policy)  
**Assessment Scope:** Web applications (`foundry/`, `dimension/`, `reality/`, `motionscope/report.html`) and MotionScope live extension feasibility on Safari / WebKit (macOS, iOS, iPadOS)  
**Verification Tool:** `scripts/test-safari-webkit.cjs` (`--unit-only` doc validator + live Playwright WebKit probe across all 6 static routes)  
**Static Hosting:** Free GitHub Pages (`https://z3phyr-labs.github.io/ZEPHYR-LABS/`) staged by `scripts/build-pages-site.cjs`

---

## 1. Executive Verdict

Under Zephyr Labs' strict **zero-cost** and **zero-account** policy (`HD-2026-12-24-01`, `HD-2026-12-26-01`):

| Deliverable | Safari / WebKit Status | Summary & Rationale |
|---|---|---|
| **Zephyr Foundry** (`/foundry/index.html`) | **Feasible as Offline Web App / PWA** | WebGL 1.0 viewport loads cleanly in Playwright WebKit 27.2 (WebGL2 browser support), with Service Worker, CacheStorage, IndexedDB, zero console/page errors, and zero external requests. Blob downloads replace File System Access API. |
| **Zephyr Dimension** (`/dimension/index.html`) | **Feasible as Offline Web App / PWA** | WebGL studio loads cleanly in Playwright WebKit 27.2 (WebGL2 browser support), zero console/page errors, and offline HTML/ESM Blob export. Complex scenes remain bounded by Apple GPU memory limits on physical hardware. |
| **Zephyr Reality** (`/reality/index.html`, `/reality/spatial.html`) | **Feasible as Offline Web App / PWA** | Both 2D and 3D Spatial Lab routes load cleanly in Playwright WebKit 27.2 with zero console/page errors and zero external requests. |
| **MotionScope Report Studio** (`/motionscope/report.html`) | **Feasible as Offline Web App / PWA** | Static trace viewer, demo dataset, JSON import, A/B regression comparison, and CSV/NDJSON/ZIP Blob exports load cleanly in Playwright WebKit 27.2 without browser extension APIs. |
| **MotionScope Live Extension (Safari Web Extension)** | **NOT SUPPORTED (Blocked by Zero-Cost Policy)** | Safari Web Extensions require packaging inside a native macOS/iOS `.app` bundle via Xcode (`xcrun safari-web-extension-converter`), signed and notarized with a paid **Apple Developer Program** membership (\$99/year). Distribution is therefore unsupported under Zephyr Labs' zero-cost policy; live MV3 tab capture remains desktop Chromium only (`release-motionscope-chromium`). |

---

## 2. Empirical Playwright WebKit Probe Results

Executed locally via `node scripts/test-safari-webkit.cjs` against a fresh `scripts/build-pages-site.cjs` staging build served over `127.0.0.1`:

- **Engine Probed:** Playwright WebKit `27.2` (build `webkit-2413` on Linux Ubuntu 24.04)
- **Reported User-Agent:** `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15`
- **Observed `PerformanceObserver.supportedEntryTypes`:** `["event", "first-input", "largest-contentful-paint", "mark", "measure", "navigation", "paint", "resource"]`

| Route | HTTP | WebGL2 | SW / Cache / IDB | `showSaveFilePicker` | `rAF` | `longtask` / `long-animation-frame` | Errors / Ext. Requests |
|---|---|---|---|---|---|---|---|
| `/` | 200 | `WebGL 2.0` (`maxTextureSize: 16384`) | `true` / `true` / `true` | `false` | `true` | `false` / `false` | `0` / `0` |
| `/foundry/index.html` | 200 | `WebGL 2.0` (`maxTextureSize: 16384`) | `true` / `true` / `true` | `false` | `true` | `false` / `false` | `0` / `0` |
| `/dimension/index.html` | 200 | `WebGL 2.0` (`maxTextureSize: 16384`) | `true` / `true` / `true` | `false` | `true` | `false` / `false` | `0` / `0` |
| `/reality/index.html` | 200 | `WebGL 2.0` (`maxTextureSize: 16384`) | `true` / `true` / `true` | `false` | `true` | `false` / `false` | `0` / `0` |
| `/reality/spatial.html` | 200 | `WebGL 2.0` (`maxTextureSize: 16384`) | `true` / `true` / `true` | `false` | `true` | `false` / `false` | `0` / `0` |
| `/motionscope/report.html` | 200 | `WebGL 2.0` (`maxTextureSize: 16384`) | `true` / `true` / `true` | `false` | `true` | `false` / `false` | `0` / `0` |

> **Important Caveat:** Playwright WebKit on Linux runs the upstream WebKit engine using Linux graphics/software rendering stacks, NOT Apple Metal on physical macOS/iOS Safari hardware. See Section 6 (Epistemic Honesty Table) for exact boundaries.

---

## 3. WebKit Rendering, Offline Storage & Export Constraints

### 3.1 WebKit Rendering & WebGL2
- WebKit supports **WebGL2** (`WebGL 2.0` confirmed in Playwright WebKit 27.2 across all 6 routes), while Foundry, Dimension, and Reality each create standard WebGL 1.0 (`getContext('webgl')`) contexts for Foundry's 3D CAD viewport, Dimension's PBR glTF 2.0 renderer, and Reality's 3D Spatial Lab without external runtime CDNs.
- On physical Apple hardware, Safari translates WebGL/WebGL2 through **ANGLE over Apple Metal**. Compared to desktop Chromium/Electron, iOS/iPadOS Safari enforces tighter per-tab GPU memory budgets, stricter concurrent WebGL context limits, and potential shader precision differences on mobile GPUs. Large meshes in Foundry or Dimension can therefore reduce frame rate or trigger `webglcontextlost` on older iPhones and iPads.

### 3.2 Offline Storage, Service Worker & 7-Day ITP Eviction
- Playwright WebKit 27.2 confirms `'serviceWorker' in navigator`, `'caches' in window` (**CacheStorage**), and `'indexedDB' in window` (**IndexedDB**) are all available on secure contexts (`https://` / `127.0.0.1`).
- **Safari 7-Day ITP Script-Writable Storage Eviction:** Under WebKit's **Intelligent Tracking Prevention (ITP)** policy, regular Safari browser tabs that have no user interaction with an origin for **7 days** may have all script-writable storage—including Service Worker registrations, **CacheStorage**, **IndexedDB**, and `localStorage`—evicted automatically by WebKit.
- **Home Screen PWA Persistence Mitigation:** On iOS/iPadOS, adding the Zephyr Labs portal to the **Home Screen** (*Share* → *Add to Home Screen*, backed by `manifest.webmanifest` and `apple-mobile-web-app-capable`) launches the suite in standalone web-app mode, which receives stronger storage durability than ephemeral Safari tabs. Users should still export critical project JSON/CAD files to local storage via Blob downloads.
- **Origin-Safe Cache Scoping:** The portal's generated `sw.js` scopes `activate` cache deletion strictly to `key.startsWith('zephyr-pages-') && key !== CACHE_NAME`, avoiding eviction of sibling repositories hosted under `z3phyr-labs.github.io`.

### 3.3 File Exports: Blob Downloads vs. Absent File System Access API
- Playwright WebKit 27.2 empirically confirms `typeof window.showSaveFilePicker === 'function'` is **`false`**. WebKit/Safari does not implement the Chromium **File System Access API** for arbitrary local filesystem handles.
- All Zephyr web exports (STL, 3MF, SCAD, Python, KiCad, GLB, INO, BOM, offline HTML/ESM, JSON, CSV, NDJSON, portable ZIP) therefore rely on standard in-memory **`Blob`** + `<a download>` downloads, which Safari routes to the macOS Downloads folder or the iOS/iPadOS **Files** app.

---

## 4. Performance APIs & MotionScope Implications

MotionScope's diagnostic model depends on browser timing APIs:

1. **`requestAnimationFrame` (`rAF`):** Available in WebKit (`requestAnimationFrame: true`). Visible frame-interval timing works in Safari, though WebKit on ProMotion displays (120 Hz iPhone Pro / iPad Pro / MacBook Pro) may throttle `rAF` to 60 Hz by default unless the user disables "Prefer Page Rendering Updates near 60fps" in Safari feature flags.
2. **Absence of `long-animation-frame` (LoAF) and `longtask`:**
   - Playwright WebKit 27.2 reports `PerformanceObserver.supportedEntryTypes = ["event", "first-input", "largest-contentful-paint", "mark", "measure", "navigation", "paint", "resource"]`.
   - **`long-animation-frame` (LoAF):** **`false`** — Chromium-only API; not implemented in WebKit/Safari. MotionScope's LoAF attribution correlation cannot run in Safari.
   - **`longtask`:** **`false`** — Not exposed in WebKit/Safari `PerformanceObserver.supportedEntryTypes`.
3. **Consequence for MotionScope:** Even if a Safari extension wrapper existed, Safari lacks Chromium's `long-animation-frame` and `longtask` attribution signals. Meanwhile, **MotionScope Report Studio** (`/motionscope/report.html`) only parses and visualizes recorded JSON traces offline, so it operates cleanly in Safari/WebKit without needing live capture APIs.

---

## 5. Safari Web Extension Distribution Constraints (Zero-Cost Policy)

Distributing MotionScope as a live **Safari Web Extension** on macOS or iOS/iPadOS is **NOT supported** under Zephyr Labs' zero-cost policy (`HD-2026-12-24-01`, `HD-2026-12-26-01`):

1. **Native Xcode Wrapper App Requirement:** Unlike Chromium, which allows users to load an unpacked Manifest V3 folder directly from a free GitHub Releases `.zip`, Safari requires converting and wrapping a Web Extension inside a native macOS/iOS `.app` container using Xcode (`xcrun safari-web-extension-converter`).
2. **Paid Apple Developer Program Membership (\$99/year):**
   - Distributing a signed and notarized macOS Safari Web Extension `.app` (or any iOS/iPadOS App Store / TestFlight Safari Web Extension) requires an active paid **Apple Developer Program** membership (**\$99/year**).
   - Unsigned Safari extensions are disabled by default in Safari and require enabling Safari's Develop menu and re-enabling "Allow Unsigned Extensions" on **every browser restart** on macOS, and cannot be side-loaded at all on standard iOS/iPadOS devices without paid signing or 7-day expiring Xcode dev profiles.
3. **Zero-Cost Policy Decision:** Zephyr Labs will **not** purchase an Apple Developer Program membership or ship an unsigned broken Safari extension experience. Instead:
   - **Live MV3 capture:** Officially supported on desktop **Chromium** (Windows, macOS, Linux) via free GitHub Releases (`release-motionscope-chromium`).
   - **Safari / iOS / iPadOS:** Officially scoped to the offline **MotionScope Report Studio** web application (`/motionscope/report.html`) hosted on free GitHub Pages (`release-ios-web`).

---

## 6. Epistemic Honesty Table

Zephyr Labs makes **zero unsupported Safari compatibility claims**. Every claim in this assessment is classified strictly by evidence source:

| Claim / Area | Epistemic Classification | Exact Evidence Source | Limitations / Gaps |
|---|---|---|---|
| All 6 static web routes load with HTTP 200, zero `console.error`, zero `pageerror`, zero external requests in WebKit | **Observed (Automated Playwright WebKit)** | `node scripts/test-safari-webkit.cjs` on Playwright WebKit `27.2` (`webkit-2413`, Linux Ubuntu 24.04) | Executed in headless Playwright WebKit on Linux, **not** on physical macOS/iOS Safari hardware. |
| WebGL2 (`WebGL 2.0`), Service Worker, CacheStorage, IndexedDB, and `rAF` are exposed in WebKit; `showSaveFilePicker`, `long-animation-frame`, and `longtask` are absent | **Observed (Automated Playwright WebKit)** | Live DOM/API probe in `scripts/test-safari-webkit.cjs` on Playwright WebKit `27.2` | Reflects WebKit 27.2 Linux build; physical Apple Silicon / iOS Safari feature flags (e.g., ProMotion 60/120 Hz throttling) may differ. |
| Safari 7-day ITP script-writable storage eviction & Home Screen PWA durability | **Specification / Vendor Documentation** | Apple WebKit ITP & Storage Policy documentation (W3C/WebKit documented behavior) | Not empirically simulated across a 7-day wall-clock window in automated CI. |
| Safari Web Extensions require Xcode `.app` wrapper (`xcrun safari-web-extension-converter`) and paid \$99/year Apple Developer Program for signed/notarized distribution | **Vendor Policy / Platform Constraint** | Apple Developer Safari Web Extensions & App Distribution documentation | Hard economic/policy blocker under `HD-2026-12-24-01` & `HD-2026-12-26-01` zero-cost mandate. |
| Physical macOS Safari, iPhone Safari, and iPadOS Safari GPU/Metal rendering, touch ergonomics, and real-device Add-to-Home-Screen UX | **Unverified on Physical Apple Hardware** | None in automated zero-cost CI | Explicitly **not** claimed as physical-hardware verified; requires manual testing on physical Apple devices by end users or future hardware-backed runs. |
