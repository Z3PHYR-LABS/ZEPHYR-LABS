# Offline Desktop Apps (Windows x64, Linux x64 & macOS DMG)

Each product (`reality`, `foundry`, `dimension`) has an independent Electron desktop wrapper bundled with its own offline HTML/JS/CSS, Web Workers, and example JSON fixtures. No external network access is needed. The desktop shell blocks all outbound network requests (`http:`, `https:`, `ws:`, `wss:`, `ftp:`, and out-of-bundle `file:` URLs) and popups, disables Node integration in the renderer, and enables `contextIsolation`, `sandbox`, and `webSecurity`.

## Download Windows x64, Linux x64 & macOS releases

Phase 5 cross-platform release distribution is authorized under `HD-2026-12-26-01` via free GitHub Releases:

1. Open the repository's **Releases** page and select the desired release tag (`vX.Y.Z`).
2. Download the package for your platform together with `SHA256SUMS.txt`:
   - **Windows x64 (portable EXE):** `Zephyr-foundry-<version>-win-x64.exe`, `Zephyr-dimension-<version>-win-x64.exe`, or `Zephyr-reality-<version>-win-x64.exe`.
   - **Linux x64 (AppImage):** `Zephyr-foundry-<version>-linux-x86_64.AppImage`, `Zephyr-dimension-<version>-linux-x86_64.AppImage`, or `Zephyr-reality-<version>-linux-x86_64.AppImage` (architecture suffix as emitted by `electron-builder`).
   - **Linux x64 (Debian/Ubuntu DEB):** `Zephyr-foundry-<version>-linux-amd64.deb`, `Zephyr-dimension-<version>-linux-amd64.deb`, or `Zephyr-reality-<version>-linux-amd64.deb`.
   - **macOS Apple Silicon (`arm64` DMG — included only in releases where `build-macos-arm64-dmg` succeeded; verify in `RELEASE_NOTES.md` and `SHA256SUMS.txt`):** `Zephyr-foundry-<version>-macos-arm64.dmg`, `Zephyr-dimension-<version>-macos-arm64.dmg`, or `Zephyr-reality-<version>-macos-arm64.dmg`.
   - **macOS Intel (`x64` DMG):** `Zephyr-foundry-<version>-macos-x64.dmg`, `Zephyr-dimension-<version>-macos-x64.dmg`, or `Zephyr-reality-<version>-macos-x64.dmg`.
3. For pre-release CI previews, open the **Actions** tab, select a successful **Zephyr CI and Smoke** workflow run, and download the Windows artifact (`zephyr-foundry-preview`, `zephyr-dimension-preview`, or `zephyr-reality-preview`).

## Verify SHA-256 checksums before running

Always verify downloaded executables and packages against the published `SHA256SUMS.txt` (and `release-manifest.json`):

```powershell
# PowerShell (Windows)
Get-FileHash .\Zephyr-foundry-1.0.0-win-x64.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

```bash
# Linux / Git Bash / WSL
sha256sum -c --ignore-missing SHA256SUMS.txt

# macOS
shasum -a 256 -c --ignore-missing SHA256SUMS.txt
```

Do not run or install an artifact if its SHA-256 digest does not match `SHA256SUMS.txt`.

## Linux x64 installation (AppImage & DEB)

### AppImage (portable, distro-independent)

After verifying the SHA-256 digest:

```bash
chmod +x ./Zephyr-foundry-1.0.0-linux-*.AppImage
./Zephyr-foundry-1.0.0-linux-*.AppImage
```

- **FUSE-free fallback:** On minimal containers or systems without `libfuse2`, extract and run without FUSE:

```bash
./Zephyr-foundry-1.0.0-linux-*.AppImage --appimage-extract
./squashfs-root/AppRun
```

### Debian / Ubuntu `.deb` package

After verifying the SHA-256 digest:

```bash
sudo apt install ./Zephyr-foundry-1.0.0-linux-*.deb
```

- Launches from your desktop application menu under **Science**, or via `zephyr-foundry`, `zephyr-dimension`, or `zephyr-reality`.
- Note for Ubuntu 24.04+ AppArmor environments: unprivileged extracted AppImages may require `--no-sandbox` if AppArmor restricts unprivileged user namespaces; `.deb` installs configure the standard Electron binary layout under `/opt/`. Electron's renderer `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, and hardened Electron Fuses remain enabled in all builds.

## Unsigned Windows SmartScreen caveat

Because Zephyr Labs operates strictly under a zero-cost policy (`HD-2026-12-24-01`, `HD-2026-12-25-06`, `HD-2026-12-26-01`) with no paid Authenticode code-signing certificate, Windows builds are packaged **unsigned** (`win.signAndEditExecutable: false`).

- On first launch, Microsoft Defender **SmartScreen** may display *"Windows protected your PC — Unknown publisher"*.
- After verifying the SHA-256 checksum against `SHA256SUMS.txt`, you can launch the unsigned portable app by clicking **More info** -> **Run anyway**.
- Do **not** disable Windows Defender, SmartScreen, or OS security protections globally.
- Prefer building locally from source when higher provenance is required.
- Note that Electron's bundled Chromium runtime makes the portable EXE and Linux packages substantially larger than the standalone web files.

## Unsigned / ad-hoc-signed macOS DMG (Apple Silicon `arm64` & Intel `x64`)

Because Zephyr Labs operates strictly under a zero-cost policy with no paid Apple Developer membership or notarization, macOS `.dmg` builds are **unsigned / ad-hoc-signed** (`mac.identity: null`, `hardenedRuntime: false`, `gatekeeperAssess: false`). After hardening Electron Fuses, `desktop/after-pack.cjs` re-applies an ad-hoc signature (`codesign --force --deep --sign -`) so Apple Silicon (`arm64`) can run the bundle cleanly.

- Verify the `.dmg` with `shasum -a 256 -c --ignore-missing SHA256SUMS.txt`, mount it, and drag the `.app` into `/Applications`.
- Clear quarantine on that specific app with `xattr -dr com.apple.quarantine "/Applications/Zephyr <Product>.app"` or allow it via **System Settings -> Privacy & Security -> Open Anyway**.
- See [`docs/engineering/MACOS_INSTALLATION.md`](../docs/engineering/MACOS_INSTALLATION.md) for complete macOS Gatekeeper and architecture instructions.

## Electron Fuses hardening

During packaging, `desktop/after-pack.cjs` uses `@electron/fuses` (MIT, pinned in `desktop/package-lock.json`) to harden the unpacked Electron binary (Windows `.exe`, Linux ELF, and macOS `.app` bundle with ad-hoc re-signing) before portable/AppImage/DEB/DMG wrapping, and `desktop/packaged-smoke.cjs` re-reads the binary fuse wire directly:

- `RunAsNode`: **disabled**
- `EnableNodeOptionsEnvironmentVariable`: **disabled**
- `EnableNodeCliInspectArguments`: **disabled**
- `EnableCookieEncryption`: **enabled**
- `OnlyLoadAppFromAsar`: **enabled**

Two fuses intentionally remain at defaults under the current zero-cost unsigned `file://` architecture:

- `EnableEmbeddedAsarIntegrityValidation`: requires embedding a Windows PE `INTEGRITY` resource, which is skipped when `signAndEditExecutable: false`.
- `GrantFileProtocolExtraPrivileges`: required by `file://` Web Workers (such as `reality/sweep-worker.js`) until a custom privileged `app://` protocol replaces `file://`.

## Build locally (Windows x64, Linux x64 & macOS)

Install Node 22 or newer. From the repository root:

```bash
ZEPHYR_RELEASE_VERSION=1.0.0 node desktop/prepare.cjs reality
cd desktop/work/reality
npm ci
# On Windows x64:
npm run dist:win
# On Linux x64 (produces both .AppImage and .deb):
npm run dist:linux
# On macOS Apple Silicon (arm64):
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac:arm64
# On macOS Intel (x64):
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac:x64
```

Repeat using `foundry` or `dimension` for separate builds (`npm run dist` is preserved as an alias for `npm run dist:win`). Run `npm start` to launch the development desktop window.

Dependencies are lockfile-pinned via `desktop/package-lock.json` and audited by `node scripts/audit-compliance.cjs`, with generated notices in `THIRD_PARTY_NOTICES.md` and `SBOM.spdx.json`. All runtime/bundled npm dependencies follow the strict permissive allowlist (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `CC0-1.0`, `zlib`); the exact 12 package-pinned unbundled `dev: true` build-time transitives (`electron-builder@26.18.0` and, for `graceful-fs@4.2.12`, also `electron@45.8.2 -> @electron/get@5.1.1`) are documented under `HD-2026-12-25-07` and verified absent from `resources/app.asar` by both `desktop/after-pack.cjs` and `desktop/packaged-smoke.cjs`.
