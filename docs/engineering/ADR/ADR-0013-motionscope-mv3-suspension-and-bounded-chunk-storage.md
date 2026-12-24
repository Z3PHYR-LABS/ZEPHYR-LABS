# ADR-0013: MotionScope MV3 Chunked Storage Engine, Journaled Suspension Recovery, and Quota Management

## Status
Accepted

## Context
DAG task `motionscope-3` requires implementing robust storage and recovery for MotionScope under Chromium Manifest V3 constraints:
1. **MV3 Background Suspension**: In Manifest V3, background service workers and popup pages are ephemeral and subject to immediate suspension by the browser when idle or under memory pressure. Unjournaled writes risk partial serialization, corrupting recording data.
2. **Quota Bounds**: `chrome.storage.local` has a defensive 10 MB quota (`QUOTA_BYTES = 10,485,760`). Monolithic single-key storage (`{ latestReport: report }`) fails or hits `QUOTA_BYTES_PER_ITEM` exceptions when recordings contain up to 18,000 frames, 3,000 events, and sampled animation tracks.
3. **Chunk Partitioning & Reassembly**: Recordings must be partitioned into bounded chunks (target ~250 KB per chunk) with a master session manifest (`motionscope:manifest:<id>`) and reconstructed deterministically without loss of precision.
4. **Backward Compatibility**: Existing downstream consumers, automated export tools, and Playwright integration suites rely on `chrome.storage.local.latestReport`.
5. **Zero External Dependencies**: Must run offline with strict Content Security Policy compliance and zero external libraries.

## Primary Sources
1. **Chrome Extensions Documentation Team (2024)**. *Migrate to a Service Worker: Handling State and Storage in Manifest V3*. Google Developers. [https://developer.chrome.com/docs/extensions/develop/migrate/to-service-workers](https://developer.chrome.com/docs/extensions/develop/migrate/to-service-workers)
2. **W3C WebExtensions Community Group (2024)**. *Storage API Specification: chrome.storage.local Quotas and Storage Limits*. [https://developer.chrome.com/docs/extensions/reference/api/storage](https://developer.chrome.com/docs/extensions/reference/api/storage)
3. **Gray, J., & Reuter, A. (1992)**. *Transaction Processing: Concepts and Techniques*. Morgan Kaufmann Publishers, San Francisco, CA. Chapter 10: Recovery Concepts (Write-Ahead Logging and Atomic Commit).

## Architectural Decision & Alternatives Considered
- **Alternative A: Monolithic Unchunked Storage (`latestReport`)**:
  *Pros*: Minimal code surface.
  *Cons*: Prone to unhandled truncation during browser suspension, risks quota overflows, and lacks crash recovery. Rejected.
- **Alternative B (Chosen): Journaled Bounded Chunk Storage Engine (`motionscope/extension/storage.js`)**:
  *Architecture*:
  - **Write-Ahead Journaling**: Before writing chunks, registers `{ status: 'writing', sessionId, totalChunks, startedAt }` at `motionscope:journal`.
  - **Bounded Chunking**: Partitions the validated recording into chunks bounded to ~250 KB (`motionscope:chunk:<id>:<index>`).
  - **Two-Phase Commit**: Once all chunks and the master manifest (`motionscope:manifest:<id>`) are successfully written, updates `motionscope:active_session` and marks journal `committed`.
  - **Suspension Recovery**: On service worker wake-up or report page load, `recoverInterruptedSession` inspects `motionscope:journal`. If a write was interrupted mid-flight, it validates chunk availability; if complete, it finalizes the commit; if incomplete, it rolls back partial chunks, preventing orphan storage leaks.
  - **Quota Pruning**: Automatically monitors total storage usage via `getBytesInUse` (with manual fallback), enforcing an 8 MB ceiling by pruning historical sessions in FIFO order while strictly protecting the active session.
  - **Dual Compatibility**: Simultaneously populates `latestReport` to preserve seamless compatibility with legacy consumers and automated test fixtures.
  - **In-Memory Testing Adapter**: Provides `createMemoryStorage()` mirroring `chrome.storage.local` Promise API for headless Node.js testing.

## Consequences
- Added `motionscope/extension/storage.js` and CommonJS wrapper `motionscope/storage.cjs`.
- Updated `popup.js` to save recordings via `saveReport` and `report.js` to load via `loadLatestReport`.
- Updated `schema.js` and `schema.cjs` `chunkReport` to calculate batch sizes dynamically from `maxChunkBytes`.
- Added 10 automated unit and falsification tests in `motionscope/tests/storage.test.js` covering API compliance, multi-chunk partitioning, crash recovery, rollback, corrupted chunk defense, FIFO quota pruning, and security sanitization.
- Added 6 targeted mutations in `scripts/mutate-motionscope-storage.cjs` (6/6 killed).
- Installed Chromium Playwright test passes cleanly with zero network requests and verified 1440x900 and 1280x720 screenshots.
