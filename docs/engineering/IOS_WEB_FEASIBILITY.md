# Zephyr Labs — iPhone & iPad Offline Web Feasibility Assessment (`release-ios-web`)

**Decision Reference:** `HD-2026-12-24-01`, `HD-2026-12-26-01` (Phase 5 Cross-Platform Release, strictly zero-cost policy)  
**Target Hosting:** Free GitHub Pages (`https://z3phyr-labs.github.io/ZEPHYR-LABS/`) via `.github/workflows/zephyr-pages.yml`  
**Build Tool:** `scripts/build-pages-site.cjs` (zero additional npm dependencies, deterministic SHA-256 `SITE_MANIFEST.json`)  
**Verification Suite:** `scripts/test-ios-web.cjs` (unit + Playwright iPhone `390x844` / iPad `820x1180` + Service Worker offline reload)

---

## 1. Executive Summary

Under Zephyr Labs' strict **zero-cost** and **zero-account** policy, native iOS/iPadOS App Store distribution is **not feasible** because Apple requires a paid Apple Developer Program membership (\$99/year) and Xcode signing/review. Instead, Zephyr Labs delivers **offline-capable Progressive Web Applications (PWAs)** hosted on free GitHub Pages:

| Product | iPhone / iPad Offline Web Status | Notes & Boundaries |
|---|---|---|
| **Zephyr Foundry** (`./foundry/index.html`) | **Supported (Offline PWA)** | Parametric ESP32/MCU electronics, ERC, OBB layout, CSG, and Blob exports (STL/3MF/SCAD/Python/KiCad/GLB/INO/BOM) run locally without network. Large CSG meshes are constrained by iOS WebGL/GPU and RAM limits. |
| **Zephyr Dimension** (`./dimension/index.html`) | **Supported (Offline PWA)** | WebGL PBR glTF 2.0 scene studio, quaternion/cubic curves, scroll story, and XSS-safe offline HTML/ESM export run locally. Complex scenes are bounded by iOS GPU memory limits. |
| **Zephyr Reality** (`./reality/index.html`, `./reality/spatial.html`) | **Supported (Offline PWA)** | 2D & 3D numerical physics workbench, eval-free SI AST, and verification labs run offline. Touch orbit/drag supported via `touch-action: none`. |
| **MotionScope Report Studio** (`./motionscope/report.html`) | **Viewer Supported Offline; Live Capture Unsupported on iOS** | Demo data, JSON trace import, timeline scrubbing, A/B comparison, and CSV/NDJSON/ZIP exports work offline. **Live MV3 tab recording is unavailable on iOS/iPadOS** because iOS Safari Web Extensions require a paid Apple Developer membership and a native Xcode wrapper app. |

---

## 2. Zero-Cost Static Architecture & Security Controls

1. **Deterministic Staging (`scripts/build-pages-site.cjs`):**
   - Copies verified runtime assets for `foundry/`, `dimension/`, and `reality/` directly from `desktop/prepare.cjs`'s `PRODUCT_ASSETS` (no tests, no `node_modules`, no symlinks).
   - Copies MotionScope Report Studio static files (`report.html`, `report.css`, `report.js`, `metrics.js`, `schema.js`, `storage.js`, `compare.js`, `portable-zip.js`, `icon48.png`, `icon128.png`) and verifies all local HTML/JS references resolve inside the staged directory.
   - Emits `.nojekyll`, `manifest.webmanifest`, `icon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `index.html`, `style.css`, `portal.js`, `sw-register.js`, `sw.js`, and `SITE_MANIFEST.json` (SHA-256 hash of every staged file).
2. **Strict Content Security Policy & Zero External Requests:**
   - Portal CSP: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'`.
   - Zero inline scripts, zero inline styles, zero external CDNs, zero analytics or telemetry.
   - Service Worker (`sw.js`) strictly restricts interception to same-origin `GET` requests (`url.origin === self.location.origin`), precaches every staged file with relative paths (`./...`) under a content-hashed cache name, cleans up stale caches on `activate`, and serves cache-first with same-origin network fallback.
3. **Free GitHub Pages Deployment (`.github/workflows/zephyr-pages.yml`):**
   - Uses pinned 40-character commit SHAs for every GitHub Action (`checkout`, `setup-node`, `configure-pages`, `upload-pages-artifact`, `deploy-pages`).
   - Top-level `permissions: contents: read`; `deploy` job uses least-privilege `pages: write` and `id-token: write` scoped to the `github-pages` environment.
   - Runs `node scripts/build-pages-site.cjs` and `node scripts/test-ios-web.cjs` in CI before uploading `dist-pages/`.

---

## 3. Real iOS / iPadOS Safari & WebKit Technical Constraints

Users on iPhone and iPad should be aware of genuine platform constraints in iOS/iPadOS WebKit (all browsers on iOS use WebKit):

1. **7-Day ITP Script-Writable Storage Eviction:**
   - In standard Safari browser tabs, Intelligent Tracking Prevention (ITP) may evict Service Worker caches, `CacheStorage`, `IndexedDB`, and `localStorage` after **7 days of no user interaction** with the origin.
   - **Mitigation:** Adding the portal to the Home Screen (*Share* → *Add to Home Screen*) launches Zephyr Labs in standalone web-app mode (`apple-mobile-web-app-capable`), which receives more durable cache retention on iOS/iPadOS.
2. **WebGL Memory & Context Limits (WebGL 1.0 Contexts / WebGL2 Browser Support):**
   - Mobile Safari enforces stricter GPU texture/buffer memory caps and concurrent WebGL context limits than desktop Chromium/Electron. Foundry, Dimension, and Reality create standard WebGL 1.0 (`getContext('webgl')`) contexts; heavy 3D meshes in Foundry or Dimension may drop frames or trigger WebGL context loss on older iPhones/iPads.
3. **File Downloads vs. File System Access API:**
   - iOS Safari does not implement the desktop File System Access API (`showSaveFilePicker`). All Zephyr exports (STL, 3MF, glTF/HTML, JSON, CSV, NDJSON, ZIP) use standard in-memory `Blob` downloads routed through Safari's download manager into the iOS **Files** app.
4. **MotionScope Live Capture Boundary:**
   - On desktop Chromium (Windows, macOS, Linux), MotionScope runs as an unpacked Manifest V3 extension distributed via free GitHub Releases (`release-motionscope-chromium`).
   - On iPhone and iPad, Chrome/Edge/Firefox on iOS do not support MV3 extensions, and Safari Web Extensions require a signed native iOS container app built in Xcode with a paid Apple Developer account. Therefore, iOS/iPadOS honestly offers **MotionScope Report Studio** (offline trace inspection and A/B comparison) only.
5. **Automated Test Engine Honesty:**
   - Automated CI runs Playwright Chromium across iPhone (`390x844`) and iPad (`820x1180`) viewports, testing zero `pageerror`, zero console errors, zero 404s, zero external requests, and real Service Worker registration + `context.setOffline(true)` reload.
   - If Playwright WebKit is installed on the runner, `scripts/test-ios-web.cjs` also executes a WebKit viewport check and reports `{ chromium: true, webkit: true|false }` honestly without fabricating WebKit or physical-iPhone test results.
