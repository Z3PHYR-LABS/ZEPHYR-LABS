# KB-0001 — Real Installed Chromium Manifest V3 Extension Verification

- **ID:** `KB-0001`
- **Product:** `motionscope`
- **Task:** `motionscope-1`
- **Date:** 2026-12-23
- **Status:** Verified in local Playwright Chromium (v1260 / Chrome for Testing 161)

## Problem
`motionscope/tests/browser_test.py` previously injected `extension/collector.js` via `page.add_script_tag()` into the page's main world and opened `report.html` via `page.set_content()`. That bypassed Manifest V3 packaging, `activeTab` permission grants, `chrome.scripting.executeScript` isolated-world execution, `popup.html` action triggers, and `chrome.storage.local` persistence.

## Primary Sources (3+ Independent)
1. **Chrome for Developers — Permissions (`activeTab`, `scripting`, `storage`):** https://developer.chrome.com/docs/extensions/reference/permissions-list
   - Confirms `activeTab` grants temporary tab access strictly on explicit user action invocation without host permission warnings or broad `<all_urls>` access.
2. **Playwright Documentation — Chrome Extensions (`launchPersistentContext` + `channel: 'chromium'`):** https://playwright.dev/docs/chrome-extensions
   - Documents loading unpacked extensions in headless Chromium using `channel: 'chromium'` with `--disable-extensions-except` and `--load-extension`.
3. **W3C / web.dev — Layout Instability & CLS Session Windows:** https://web.dev/articles/cls
   - Defines session window grouping (gaps < 1 s, max window 5 s, `hadRecentInput` exclusion) and background-tab caveats for honest client-side motion telemetry.

## Alternatives Compared (2+)
| Approach | Permission Minimalism | Real `activeTab` + Isolated World | Headless Linux CI Compatibility | Verdict |
|---|---|---|---|---|
| **A. Playwright `launchPersistentContext` (`channel: 'chromium'`) + CDP `Extensions.triggerAction` on tab target** | Preserves exact `["activeTab","scripting","storage"]` with zero `host_permissions` | Full real popup -> `chrome.scripting.executeScript` (isolated world) -> `chrome.storage.local` -> `report.html` | Runs natively in headless Linux CI without Xvfb | **Selected** |
| **B. Synthetic `addScriptTag` + `page.set_content` (`browser_test.py`)** | N/A (skips manifest) | Fails: injects into MAIN world, never exercises `popup.js` or `chrome.storage.local` | Runs in CI | Retained only as legacy smoke; insufficient for MV3 verification |
| **C. Add `host_permissions: ["http://127.0.0.1/*"]` for testing** | Violates minimal-permission privacy law | Bypasses `activeTab` grant path | Runs in CI | **Rejected** |

## Deterministic Extension ID & Key Invariants
- Chromium derives unpacked extension IDs deterministically from the first 32 hex nibbles of `SHA256(realpath(extDir))` mapped `0..f -> a..p`.
- `Extensions.triggerAction` requires the Chromium `tab` target ID (from `Target.getTargets({ filter: [{ type: 'tab' }] })`), not the `page` target ID.
- Verified invariants:
  - Isolated world: `typeof window.__motionScope === 'undefined'` in page main world.
  - Zero PII/keystroke values: typing a secret token into `<input>` produces only `{ kind: 'keyboard', time }` entries with zero key/value characters.
  - Zero extension-originated network requests.

## Remaining Limitations
- Headless Chrome for Testing (`channel: 'chromium'`) keeps tabs in `document.visibilityState === 'visible'` across tab switches and window minimization; hidden-tab occlusion gap exclusion (`s.last = null` on `visibilitychange`) therefore requires headed/desktop verification or dedicated synthetic visibility testing (`motionscope-4`).
- `installed.test.cjs` verifies single-navigation capture in Chromium; service-worker/IndexedDB cross-reload persistence is deferred to `motionscope-3`.
- Measurements remain visible `rAF` intervals, not compositor FPS or GPU frame timings.
