# Portable Windows apps

Each new project has an independent Electron desktop wrapper, bundled with its own offline HTML/JS/CSS. No external network access is needed by the app. The desktop shell blocks HTTP/HTTPS requests and navigation, disables Node access in the renderer and uses a sandbox.

## Download experimental builds

Open the repository's Actions tab, select a successful **Zephyr creative tools** workflow run, and download the desired Windows artifact. Extract the artifact ZIP, then launch the EXE. Build artifacts may require a GitHub login and expire; they are not GitHub Release assets. Until the workflow finishes, no EXE availability is implied.

## Build locally on Windows x64

Install Node 22 or newer. From the repository root:

    node desktop/prepare.cjs reality
    cd desktop/work/reality
    npm install
    npm run dist

Repeat using foundry or dimension for separate builds. Run npm start to launch the development desktop window. Build dependencies are pinned at the top level; transitive dependencies are not yet lockfile-pinned.

Unsigned developer previews may trigger Windows SmartScreen. Do not disable security protections. Inspect the source and build locally if you need greater provenance. Desktop launch and OS compatibility still need manual validation. Electron's bundled runtime means these are larger than the standalone web files.
