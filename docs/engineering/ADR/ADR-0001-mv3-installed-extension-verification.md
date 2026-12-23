# ADR-0001 — Real Installed MV3 Verification & Audited Lockfiles for CI

- **Date:** 2026-12-23
- **Status:** Accepted
- **Related:** `motionscope-1`, `KB-0001`, `.github/workflows/zephyr-ci-and-smoke.yml`

## Context
Baseline `.github/workflows/zephyr-ci-and-smoke.yml` requires `npm ci`, `desktop/offline-export.test.cjs`, `motionscope/tests/installed.test.cjs`, and Windows `desktop/packaged-smoke.cjs` plus `npm ci` inside `desktop/work/<product>`. None of those files or lockfiles existed on `main`, and MotionScope's MV3 packaging/permission lifecycle had never been verified in an installed browser.

## Decision
1. Pin `playwright@1.66.1` strictly as a `devDependency` in root `package.json` + audited `package-lock.json` (zero runtime dependencies).
2. Add an audited `desktop/package-lock.json` (`electron@45.8.2`, `electron-builder@26.18.0` as `devDependencies`) and have `desktop/prepare.cjs` copy and adapt it into `desktop/work/<product>/package-lock.json` so `npm ci` works deterministically in Windows packaging jobs.
3. Implement `motionscope/tests/installed.test.cjs` using Playwright `launchPersistentContext` (`channel: 'chromium'`) and CDP `Extensions.triggerAction` against the active tab target so `motionscope/extension/manifest.json` keeps strictly minimal `["activeTab", "scripting", "storage"]` permissions with zero `host_permissions`.
4. Implement `desktop/offline-export.test.cjs` (testing Dimension standalone HTML under `context.setOffline(true)` with composited screenshot pixel verification, XSS rejection, and `prefers-reduced-motion`) and `desktop/packaged-smoke.cjs` (verifying Electron security invariants and real Windows EXE launch/stability).

## Consequences
- All three jobs in `zephyr-ci-and-smoke.yml` (`core`, `browser`, `windows`) can execute cleanly without expanding runtime permissions or adding runtime npm dependencies.
- MotionScope's MV3 privacy and isolated-world invariants are continuously falsification-tested on every PR.
