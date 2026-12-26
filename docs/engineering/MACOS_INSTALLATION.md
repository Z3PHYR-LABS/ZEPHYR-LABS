# macOS Installation Guide (Unsigned / Ad-Hoc-Signed DMG)

Zephyr Labs distributes standalone offline desktop apps for **Foundry**, **Dimension**, and **Reality** as macOS `.dmg` disk images for both **Apple Silicon (`arm64`)** and **Intel (`x64`)** Macs via free GitHub Releases.

## Honest Security & Signing Disclosure (Zero-Cost Policy)

Under Zephyr Labs' strict zero-cost policy (`HD-2026-12-24-01`, `HD-2026-12-25-06`, `HD-2026-12-26-01`), Zephyr Labs does **not** hold a paid Apple Developer Program membership, Developer ID Application certificate, or Apple notarization ticket:

- Every macOS `.dmg` is built with `mac.identity: null`, `hardenedRuntime: false`, `gatekeeperAssess: false`, and `CSC_IDENTITY_AUTO_DISCOVERY=false`.
- During packaging, `desktop/after-pack.cjs` hardens all 5 Electron Fuses (`RunAsNode=false`, `EnableNodeOptionsEnvironmentVariable=false`, `EnableNodeCliInspectArguments=false`, `EnableCookieEncryption=true`, `OnlyLoadAppFromAsar=true`) and re-applies an **ad-hoc signature** (`codesign --force --deep --sign -`) so Apple Silicon (`arm64`) macOS can execute the hardened bundle without `SIGKILL (Code Signature Invalid)`.
- Because the bundle is **not** notarized by Apple, macOS **Gatekeeper** will quarantine downloaded `.dmg` files and block first launch until you explicitly verify and allow the app.

## 1. Choose the Right Architecture

- **Apple Silicon (M1, M2, M3, M4 — `arm64`, included only in releases where `build-macos-arm64-dmg` succeeded):**
  - `Zephyr-foundry-<version>-macos-arm64.dmg`
  - `Zephyr-dimension-<version>-macos-arm64.dmg`
  - `Zephyr-reality-<version>-macos-arm64.dmg`
- **Intel Mac (`x64`):**
  - `Zephyr-foundry-<version>-macos-x64.dmg`
  - `Zephyr-dimension-<version>-macos-x64.dmg`
  - `Zephyr-reality-<version>-macos-x64.dmg`

> **Release availability notice:** Always check the release's `RELEASE_NOTES.md` and `SHA256SUMS.txt` first. Native Apple Silicon (`arm64`) `.dmg` binaries are attached only to releases where the `build-macos-arm64-dmg` job succeeded on GitHub's hosted ARM64 runner pool. For releases where `arm64` was omitted (such as `v1.0.0`), only Intel `x64` `.dmg` binaries were published; Apple Silicon users can either build native `arm64` locally from source (Step 5) or use the offline web app directly in Safari/Chrome.

You can check your Mac's architecture in Terminal with `uname -m` (`arm64` = Apple Silicon, `x86_64` = Intel `x64`).

## 2. Verify SHA-256 Checksum Before Installing

Download the `.dmg` and `SHA256SUMS.txt` from the GitHub Release, then verify the digest in Terminal:

```bash
shasum -a 256 -c --ignore-missing SHA256SUMS.txt
```

Or check a single file (replace `<version>` and `<arch>` with the exact asset listed in `SHA256SUMS.txt`, e.g. `macos-x64.dmg` or `macos-arm64.dmg` when present):

```bash
shasum -a 256 Zephyr-foundry-<version>-macos-<arch>.dmg
grep Zephyr-foundry-<version>-macos-<arch>.dmg SHA256SUMS.txt
```

Do **not** open or install a `.dmg` if its SHA-256 digest does not match `SHA256SUMS.txt`.

## 3. Install from `.dmg`

1. Double-click the verified `.dmg` file to mount it.
2. Drag **`Zephyr Foundry.app`**, **`Zephyr Dimension.app`**, or **`Zephyr Reality.app`** into your **`Applications`** folder (`/Applications`).
3. Eject the mounted `.dmg` volume.

## 4. First Launch (Gatekeeper & Quarantine)

Because the app is unsigned / ad-hoc-signed, macOS Gatekeeper may report that the app *"cannot be opened because the developer cannot be verified"* or *"is damaged and can't be opened"* (macOS's standard message for quarantined ad-hoc-signed bundles).

After verifying the SHA-256 checksum in Step 2, choose one of the two supported per-app options:

### Option A — Remove Quarantine Attribute from That Specific App (Recommended)

```bash
xattr -dr com.apple.quarantine "/Applications/Zephyr Foundry.app"
xattr -dr com.apple.quarantine "/Applications/Zephyr Dimension.app"
xattr -dr com.apple.quarantine "/Applications/Zephyr Reality.app"
```

Then open the app normally from `/Applications`.

### Option B — System Settings -> Privacy & Security

1. Attempt to open the app once from `/Applications` and dismiss the Gatekeeper dialog.
2. Open **System Settings -> Privacy & Security**.
3. Scroll to the **Security** section and click **Open Anyway** next to the blocked Zephyr app notice.
4. Confirm with your macOS administrator password or Touch ID.

> **Security note:** Never disable Gatekeeper globally (`spctl --master-disable`). Only allow the specific app whose SHA-256 checksum you verified against `SHA256SUMS.txt`, or build locally from source.

## 5. Build Locally from Source (Optional)

On macOS with Node.js 22+:

```bash
ZEPHYR_RELEASE_VERSION=1.0.0 node desktop/prepare.cjs foundry
cd desktop/work/foundry
npm ci
# Apple Silicon (arm64):
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac:arm64
# Intel (x64):
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac:x64
```
