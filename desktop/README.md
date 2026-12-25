# Portable Windows apps

Each product (`reality`, `foundry`, `dimension`) has an independent Electron desktop wrapper bundled with its own offline HTML/JS/CSS, Web Workers, and example JSON fixtures. No external network access is needed. The desktop shell blocks all outbound network requests (`http:`, `https:`, `ws:`, `wss:`, `ftp:`, and out-of-bundle `file:` URLs) and popups, disables Node integration in the renderer, and enables `contextIsolation`, `sandbox`, and `webSecurity`.

## Download experimental builds

Open the repository's **Actions** tab, select a successful **Zephyr CI and Smoke** workflow run, and download the desired Windows artifact (`zephyr-foundry-preview`, `zephyr-dimension-preview`, or `zephyr-reality-preview`). Extract the artifact ZIP, then launch the EXE. Build artifacts may require a GitHub login and expire after 7 days; they are not signed GitHub Release assets. Phase 5 multi-platform release distribution remains paused until `HD-2026-12-25-06` containment closes and all 28 core milestones complete.

## Unsigned Windows SmartScreen caveat

Because Zephyr Labs operates strictly under a zero-cost policy (`HD-2026-12-24-01`, `HD-2026-12-25-06`) with no paid Authenticode code-signing certificate, Windows builds are packaged **unsigned** (`win.signAndEditExecutable: false`).

- Microsoft Defender **SmartScreen** may display *"Windows protected your PC — Unknown publisher"* on launch.
- Do **not** disable Windows Defender, SmartScreen, or OS security protections globally.
- Inspect the source code, verify artifact hashes against the CI workflow logs, and prefer building locally from source when higher provenance is required.
- Note that Electron's bundled Chromium runtime makes the portable EXE substantially larger than the standalone web files.

## Electron Fuses hardening

During packaging, `desktop/after-pack.cjs` uses `@electron/fuses` (MIT, pinned in `desktop/package-lock.json`) to harden the unpacked Electron binary before portable wrapping, and `desktop/packaged-smoke.cjs` re-reads the binary fuse wire directly:

- `RunAsNode`: **disabled**
- `EnableNodeOptionsEnvironmentVariable`: **disabled**
- `EnableNodeCliInspectArguments`: **disabled**
- `EnableCookieEncryption`: **enabled**
- `OnlyLoadAppFromAsar`: **enabled**

Two fuses intentionally remain at defaults under the current zero-cost unsigned `file://` architecture:

- `EnableEmbeddedAsarIntegrityValidation`: requires embedding a Windows PE `INTEGRITY` resource, which is skipped when `signAndEditExecutable: false`.
- `GrantFileProtocolExtraPrivileges`: required by `file://` Web Workers (such as `reality/sweep-worker.js`) until a custom privileged `app://` protocol replaces `file://`.

## Build locally on Windows x64

Install Node 22 or newer. From the repository root:

```bash
node desktop/prepare.cjs reality
cd desktop/work/reality
npm ci
npm run dist
```

Repeat using `foundry` or `dimension` for separate builds. Run `npm start` to launch the development desktop window.

Dependencies are lockfile-pinned via `desktop/package-lock.json` and audited by `node scripts/audit-compliance.cjs`, with generated notices in `THIRD_PARTY_NOTICES.md` and `SBOM.spdx.json`. All runtime/bundled npm dependencies follow the strict permissive allowlist (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `CC0-1.0`, `zlib`); the exact 12 package-pinned unbundled `dev: true` build-time transitives (`electron-builder@26.18.0` and, for `graceful-fs@4.2.12`, also `electron@45.8.2 -> @electron/get@5.1.1`) are documented under `HD-2026-12-25-07` and verified absent from `resources/app.asar` by both `desktop/after-pack.cjs` and `desktop/packaged-smoke.cjs`.
