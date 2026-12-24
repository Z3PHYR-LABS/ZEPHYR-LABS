# KB-0012: MotionScope MV3 Chunked Storage Engine, Journaled Suspension Recovery, and Quota Bounds

## Abstract
Manifest V3 introduces an ephemeral execution model where background service workers and popup pages are subject to abrupt termination and suspension by the browser runtime when idle or under memory constraints. Additionally, `chrome.storage.local` imposes strict quota limits (10 MB total quota, potential item size bottlenecks). This knowledge card details the architecture and formal invariants for partitioned chunk storage, two-phase write-ahead logging (WAL), crash recovery with automatic orphan rollback, dynamic batch chunking, and FIFO session pruning under active-session immunity.

## 1. MV3 Service Worker Lifecycle & Storage Challenges
Under Manifest V3:
- Service workers terminate after ~30 seconds of inactivity, or immediately upon user dismissal of popup interfaces.
- Uncoordinated or monolithic writes (`chrome.storage.local.set({ latestReport: bigBlob })`) run a critical failure mode: if suspension occurs mid-serialization or mid-IPC transfer, storage state is left corrupted or half-written.
- High-frequency profiling traces (up to 18,000 rAF frames, 3,000 DOM events, and sampled animation timelines) easily exceed single-item serialization limits and risk `QUOTA_BYTES_PER_ITEM` / `QUOTA_BYTES` exceptions.

## 2. Partitioned Storage Architecture
Recordings are structured into discrete, bounded keys:
1. **Journal Key** (`motionscope:journal`):
   ```json
   {
     "status": "writing" | "committed",
     "sessionId": "session-1735000000000-abcd1234",
     "totalChunks": 4,
     "startedAt": 1735000000000,
     "updatedAt": 1735000001200
   }
   ```
2. **Chunk Keys** (`motionscope:chunk:<sessionId>:<index>`):
   Bounded data partitions containing at most `maxChunkBytes` (~250 KB target, 50 to 2,500 frames per chunk).
3. **Session Manifest** (`motionscope:manifest:<sessionId>`):
   Metadata header containing summary metrics, total frames, event counts, chunk indices, and verification hashes.
4. **Active Session Pointer** (`motionscope:active_session`):
   Points to current committed session ID.
5. **Legacy Backward Compatibility Key** (`latestReport`):
   Mirrored on commit to support legacy downstream tooling, automated export scripts, and Playwright verification suites.

## 3. Two-Phase Write-Ahead Logging & Crash Recovery

### Write Protocol:
1. **Phase 1 (Journal Pending)**:
   Persist `motionscope:journal` with `status: 'writing'`, target `sessionId`, and planned `totalChunks`.
2. **Phase 2 (Chunk & Manifest Write)**:
   Persist all $N$ chunks in parallel or sequential batches, followed by the session manifest `motionscope:manifest:<sessionId>`.
3. **Phase 3 (Commit Finalization)**:
   Update `motionscope:active_session = sessionId`, write legacy `latestReport`, and update journal `status: 'committed'`.

### Recovery Protocol (`recoverInterruptedSession`):
On service worker initialization, popup mount, or report view bootstrap:
- Read `motionscope:journal`.
- If journal is null or `status === 'committed'`, proceed normally.
- If journal has `status === 'writing'`:
  - Inspect if all chunks $0 \dots (totalChunks - 1)$ and manifest `motionscope:manifest:<sessionId>` are present in storage.
  - **Case A (All Chunks Present)**: Finalize commit by marking `status: 'committed'` and updating `active_session`.
  - **Case B (Missing Chunks / Incomplete Write)**: Roll back write transaction by removing partial chunks and corrupt manifest, then purge journal to prevent quota leaks.

## 4. Quota Management & FIFO Pruning
- Storage quota ceiling: bounded defensively at 8 MB (`DEFAULT_MAX_STORAGE_BYTES = 8 * 1024 * 1024`).
- Storage usage estimation via `chrome.storage.local.getBytesInUse` with fallback to `JSON.stringify(data).length`.
- When total bytes exceed maximum storage:
  - Enumerate all session manifests.
  - Sort sessions chronologically by `startedAt` / timestamp ascending (oldest first).
  - Protect the currently active session (`activeSessionId`) from eviction regardless of age.
  - Evict oldest sessions, removing manifests and all associated chunks `motionscope:chunk:<id>:*` until usage drops below the limit.

## 5. Primary References
1. Chrome Extensions Documentation Team (2024). *Migrate to a Service Worker: Handling State and Storage in Manifest V3*. Google Developers.
2. W3C WebExtensions Community Group (2024). *Storage API Specification: chrome.storage.local Quotas and Storage Limits*.
3. Gray, J., & Reuter, A. (1992). *Transaction Processing: Concepts and Techniques*. Morgan Kaufmann Publishers, San Francisco, CA. Chapter 10: Recovery Concepts.
