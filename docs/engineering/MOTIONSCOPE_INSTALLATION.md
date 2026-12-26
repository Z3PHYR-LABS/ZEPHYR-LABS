# MotionScope Installation Guide (Chromium MV3 — Zero-Cost Unpacked Release)

**MotionScope** is a standalone, offline-first **Manifest V3 (MV3)** browser extension for recording and inspecting website motion, main-thread `requestAnimationFrame` (`rAF`) intervals, layout shifts (CLS), Long Tasks, Long Animation Frames (LoAF), and CSS/Web Animations locally.

Under Zephyr Labs' strict zero-cost policy (`HD-2026-12-24-01`, `HD-2026-12-25-06`, `HD-2026-12-26-01`), MotionScope is distributed directly via free **GitHub Releases** as a verified `.zip` archive (`Zephyr-motionscope-<version>-chromium-mv3.zip`) rather than through the paid Chrome Web Store.

## Supported Chromium Browsers (Windows, macOS, Linux)

- **Google Chrome** (desktop)
- **Microsoft Edge** (desktop)
- **Brave** (desktop)
- **Chromium** (desktop)

MotionScope's packaged release ZIP is verified automatically across **Linux (`ubuntu-latest`)**, **Windows (`windows-latest`)**, and **macOS (`macos-15-intel`)** runners by extracting the exact release ZIP and running the live installed MV3 lifecycle test (`motionscope/tests/installed.test.cjs`).

## 1. Download & Verify SHA-256 Checksum

Download `Zephyr-motionscope-<version>-chromium-mv3.zip` and `SHA256SUMS.txt` from the GitHub Release, then verify the SHA-256 digest before extracting:

```bash
# Linux / Git Bash / WSL
sha256sum -c --ignore-missing SHA256SUMS.txt

# macOS
shasum -a 256 -c --ignore-missing SHA256SUMS.txt
```

```powershell
# Windows PowerShell
Get-FileHash .\Zephyr-motionscope-1.0.0-chromium-mv3.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

Do **not** extract or load the archive if its SHA-256 digest does not match `SHA256SUMS.txt`.

Optional: if you have Node.js 22+ and a local checkout of this repository, you can also verify the archive's IEEE 802.3 CRC-32 integrity and MV3 manifest security policy directly:

```bash
node motionscope/package-extension.cjs --verify Zephyr-motionscope-1.0.0-chromium-mv3.zip
```

## 2. Extract the Release ZIP

Extract `Zephyr-motionscope-<version>-chromium-mv3.zip` into a permanent local folder (for example, `~/Applications/MotionScope` or `C:\Tools\MotionScope`). Do not delete or move this folder while the extension is loaded.

Verify that `manifest.json` sits directly inside the extracted folder.

## 3. Load Unpacked in Your Chromium Browser

1. Open your browser's Extensions management page:
   - **Chrome / Chromium:** `chrome://extensions`
   - **Microsoft Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
2. Enable **Developer mode** (toggle in the top-right corner on Chrome/Brave or left sidebar on Edge).
3. Click **Load unpacked**.
4. Select the extracted folder containing `manifest.json`.
5. (Optional) Pin **MotionScope** to the browser toolbar so you can click it to start and stop recordings on the active tab.

> **Note:** Because this is an unpacked local installation (zero paid Chrome Web Store registration), Chromium may occasionally show a standard developer-mode banner on browser startup. Keep the extracted directory intact and never disable browser security settings.

## 4. Strict Privacy & Security Guarantees

MotionScope is engineered to be strictly local, minimal-privilege, and offline-only:

- **Minimal MV3 permissions only:** `["activeTab", "scripting", "storage"]`.
  - No `host_permissions` and no `optional_host_permissions`.
  - MotionScope only accesses a tab after you explicitly click the toolbar icon and start a recording.
- **Strict Content Security Policy (`extension_pages`):**
  - `default-src 'self'; script-src 'self'; object-src 'none'; connect-src 'none'`
- **Zero network requests:** MotionScope never makes outbound HTTP/HTTPS/WebSocket requests. All recordings and exports (JSON, CSV, NDJSON, and portable report `.zip`) stay strictly on your machine.
- **Zero PII & zero typed keystroke values:** Keyboard interaction markers record only anonymized timestamps (`{ kind: 'keyboard', time }`) — never typed characters, input values, form data, cookies, or credentials.
- **Isolated world execution:** The recording collector runs in Chrome's isolated script world and does not pollute the target page's `window` global.

## 5. Honest Measurement Caveats

MotionScope reports accurate, bounded diagnostics without overclaiming:

- **`rAF` is not compositor or display FPS:** `requestAnimationFrame` (`rAF`) intervals measure main-thread animation callback timing, **not** GPU compositor frame rate or physical display refresh output. Displays running at 60/90/120/144 Hz or Variable Refresh Rate (VRR / ProMotion / FreeSync / G-Sync) can exhibit cadence variations independent of main-thread jank.
- **`LoAF` & Long Tasks show correlation, not causality:** Overlap between slow `rAF` frames and Long Animation Frames (`LoAF`) or Long Tasks indicates temporal correlation, not guaranteed causal root cause.
- **Hidden-tab gaps excluded:** When a tab is backgrounded or occluded, browsers throttle or pause `rAF`. MotionScope detects visibility transitions and excludes hidden-tab gaps from visible `rAF` percentiles (`median`, `p95`, `p99`) so background pauses do not distort jank statistics.

## 6. Build Locally from Source (Optional)

With Node.js 22+ installed:

```bash
ZEPHYR_RELEASE_VERSION=1.0.0 node motionscope/package-extension.cjs --out motionscope/dist
node motionscope/package-extension.cjs --verify motionscope/dist/Zephyr-motionscope-1.0.0-chromium-mv3.zip
```
