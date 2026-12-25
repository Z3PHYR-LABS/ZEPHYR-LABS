import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemoryStorage,
  saveReport,
  loadReport,
  loadLatestReport,
  recoverInterruptedSession,
  pruneOldSessions,
  clearAllRecordings,
  getStorageUsage,
  JOURNAL_KEY,
  ACTIVE_SESSION_KEY,
  MANIFEST_PREFIX,
  CHUNK_PREFIX,
  LEGACY_REPORT_KEY,
  DEFAULT_CHUNK_SIZE_BYTES
} from '../extension/storage.js';
import { defaults } from '../extension/schema.js';

function createSyntheticReport(numFrames = 600, numEvents = 50) {
  const frames = [];
  let time = 0;
  for (let i = 0; i < numFrames; i++) {
    const dt = i % 50 === 0 ? 45.5 : 16.67;
    time += dt;
    frames.push({ time: Number(time.toFixed(2)), dt: Number(dt.toFixed(2)) });
  }

  const events = [];
  for (let i = 0; i < numEvents; i++) {
    if (i % 2 === 0) {
      events.push({ kind: 'scroll', time: Math.round(i * 100), x: 0, y: 0 });
    } else {
      events.push({ kind: 'longtask', time: Math.round(i * 100), duration: 60 });
    }
  }

  return {
    ...defaults(),
    page: 'https://example.com/test-storage',
    durationMs: Number(time.toFixed(2)),
    frames,
    events,
    support: { 'layout-shift': true, longtask: true }
  };
}

test('MemoryStorage: API compliance (get, set, remove, clear, getBytesInUse)', async () => {
  const storage = createMemoryStorage();

  await storage.set({ foo: 'bar', num: 42, nested: { a: [1, 2, 3] } });

  const single = await storage.get('foo');
  assert.equal(single.foo, 'bar');

  const multiple = await storage.get(['foo', 'num', 'absent']);
  assert.equal(multiple.foo, 'bar');
  assert.equal(multiple.num, 42);
  assert.equal(multiple.absent, undefined);

  const defaults = await storage.get({ num: 0, absent: 'default_val' });
  assert.equal(defaults.num, 42);
  assert.equal(defaults.absent, 'default_val');

  const all = await storage.get(null);
  assert.equal(Object.keys(all).length, 3);

  const bytes = await storage.getBytesInUse(null);
  assert.ok(bytes >= 30, `Expected bytes >= 30, got ${bytes}`);

  await storage.remove('foo');
  const afterRemove = await storage.get('foo');
  assert.equal(afterRemove.foo, undefined);

  await storage.clear();
  const afterClear = await storage.get(null);
  assert.equal(Object.keys(afterClear).length, 0);
});

test('saveReport: bounded chunking, manifest creation, and latestReport backward-compatibility', async () => {
  const storage = createMemoryStorage();
  const report = createSyntheticReport(1200, 100);

  // Force small chunks of 15KB to verify multi-chunk partitioning
  const res = await saveReport(report, {
    engine: storage,
    maxChunkBytes: 15000,
    sessionId: 'session_test_01'
  });

  assert.equal(res.ok, true);
  assert.equal(res.sessionId, 'session_test_01');
  assert.ok(res.totalChunks > 1, `Expected multiple chunks, got ${res.totalChunks}`);

  const all = await storage.get(null);
  assert.equal(all[ACTIVE_SESSION_KEY], 'session_test_01');

  // Verify manifest
  const manifest = all[`${MANIFEST_PREFIX}session_test_01`];
  assert.ok(manifest);
  assert.equal(manifest.totalFrames, report.frames.length);
  assert.equal(manifest.totalEvents, report.events.length);
  assert.equal(manifest.totalChunks, res.totalChunks);

  // Verify all chunk keys exist and are bounded
  for (let i = 0; i < res.totalChunks; i++) {
    const chunkKey = `${CHUNK_PREFIX}session_test_01:${i}`;
    assert.ok(all[chunkKey], `Missing chunk key ${chunkKey}`);
    assert.equal(all[chunkKey].chunkIndex, i);
  }

  // Verify journal committed
  assert.deepEqual(all[JOURNAL_KEY].status, 'committed');
  assert.equal(all[JOURNAL_KEY].sessionId, 'session_test_01');

  // Verify single-store invariant: no duplicate full report stored under LEGACY_REPORT_KEY
  assert.equal(all[LEGACY_REPORT_KEY], undefined, 'saveReport must NOT duplicate full report under LEGACY_REPORT_KEY');
});

test('loadReport & loadLatestReport: exact report reassembly from partitioned chunks', async () => {
  const storage = createMemoryStorage();
  const report = createSyntheticReport(800, 60);

  const { sessionId } = await saveReport(report, {
    engine: storage,
    maxChunkBytes: 20000
  });

  // 1. Direct load by session ID
  const loaded = await loadReport(sessionId, { engine: storage });
  assert.equal(loaded.page, report.page);
  assert.equal(loaded.durationMs, report.durationMs);
  assert.equal(loaded.frames.length, report.frames.length);
  assert.equal(loaded.events.length, report.events.length);
  assert.deepEqual(loaded.frames[100], report.frames[100]);
  assert.deepEqual(loaded.events[10], report.events[10]);

  // 2. Load latest report via pointer
  const latest = await loadLatestReport({ engine: storage });
  assert.ok(latest);
  assert.equal(latest.frames.length, report.frames.length);
  assert.deepEqual(latest.frames[250], report.frames[250]);
});

test('Crash/Suspension recovery: completed write with uncommitted journal recovers to committed', async () => {
  const storage = createMemoryStorage();
  const report = createSyntheticReport(300, 20);

  await saveReport(report, {
    engine: storage,
    sessionId: 'session_uncommitted'
  });

  // Simulate suspension right before final journal commit: set status back to 'writing'
  await storage.set({
    [JOURNAL_KEY]: {
      status: 'writing',
      sessionId: 'session_uncommitted',
      totalChunks: 1
    }
  });

  // Recovery should detect that all chunks and manifest exist, and complete the commit
  const recovery = await recoverInterruptedSession(storage);
  assert.equal(recovery.recovered, true);
  assert.equal(recovery.action, 'committed');
  assert.equal(recovery.sessionId, 'session_uncommitted');

  const journal = (await storage.get(JOURNAL_KEY))[JOURNAL_KEY];
  assert.equal(journal.status, 'committed');

  const loaded = await loadLatestReport({ engine: storage });
  assert.ok(loaded);
  assert.equal(loaded.frames.length, 300);
});

test('Crash/Suspension recovery: partial/interrupted write rolls back cleanly without orphan leaks', async () => {
  const storage = createMemoryStorage();

  // Simulate incomplete write interrupted by suspension:
  // Journal says 3 chunks, but only chunk 0 was written, manifest unwritten
  const partialSessionId = 'session_crashed';
  await storage.set({
    [JOURNAL_KEY]: {
      status: 'writing',
      sessionId: partialSessionId,
      totalChunks: 3
    },
    [`${CHUNK_PREFIX}${partialSessionId}:0`]: { chunkIndex: 0, frames: [] }
  });

  const recovery = await recoverInterruptedSession(storage);
  assert.equal(recovery.recovered, false);
  assert.equal(recovery.action, 'rolled_back');
  assert.equal(recovery.sessionId, partialSessionId);

  // Orphaned chunk and invalid journal must be purged
  const all = await storage.get(null);
  assert.equal(all[`${CHUNK_PREFIX}${partialSessionId}:0`], undefined);
  assert.equal(all[JOURNAL_KEY], undefined);
});

test('Corrupted chunk defense: missing chunk throws error and falls back gracefully', async () => {
  const storage = createMemoryStorage();
  const report = createSyntheticReport(600, 30);

  const { sessionId } = await saveReport(report, {
    engine: storage,
    maxChunkBytes: 5000 // Multiple chunks
  });

  // Corrupt storage by deleting chunk 1
  await storage.remove(`${CHUNK_PREFIX}${sessionId}:1`);

  // Direct load must throw descriptive error
  await assert.rejects(
    () => loadReport(sessionId, { engine: storage }),
    /missing chunk 1/i
  );

  // Single-store session without legacy blob must fail gracefully (return null) instead of crashing
  const missingFallback = await loadLatestReport({ engine: storage });
  assert.equal(missingFallback, null);

  // If a pre-existing legacy report exists from an older version, loadLatestReport still falls back to it
  await storage.set({ [LEGACY_REPORT_KEY]: report });
  const fallback = await loadLatestReport({ engine: storage });
  assert.ok(fallback);
  assert.equal(fallback.frames.length, report.frames.length);
});

test('Quota management: pruneOldSessions evicts oldest sessions in FIFO order and bounds bytes', async () => {
  const storage = createMemoryStorage();

  // Save 3 sessions with distinct timestamps
  const report1 = createSyntheticReport(400, 10);
  const report2 = createSyntheticReport(400, 10);
  const report3 = createSyntheticReport(400, 10);

  await saveReport({ ...report1, recordedAt: '2026-01-01T10:00:00Z' }, { engine: storage, sessionId: 's1' });
  await saveReport({ ...report2, recordedAt: '2026-01-01T11:00:00Z' }, { engine: storage, sessionId: 's2' });
  await saveReport({ ...report3, recordedAt: '2026-01-01T12:00:00Z' }, { engine: storage, sessionId: 's3' });

  const totalBytesBefore = await getStorageUsage(storage);
  assert.ok(totalBytesBefore > 30000, `Expected totalBytesBefore > 30000, got ${totalBytesBefore}`);

  // Prune with a tight quota that forces eviction of older sessions
  const pruneRes = await pruneOldSessions(storage, 30000);
  assert.ok(pruneRes.prunedCount >= 1);
  assert.ok(pruneRes.prunedSessionIds.includes('s1'), 'Oldest session s1 should be pruned first');

  // Active session s3 must NEVER be pruned
  const all = await storage.get(null);
  assert.equal(all[ACTIVE_SESSION_KEY], 's3');
  assert.ok(all[`${MANIFEST_PREFIX}s3`]);

  // Under extreme quota pressure (100 bytes), active session s3 must STILL be preserved
  await pruneOldSessions(storage, 100);
  const remaining = await storage.get(null);
  assert.ok(remaining[`${MANIFEST_PREFIX}s3`], 'Active session s3 must never be pruned regardless of quota pressure');
});

test('clearAllRecordings: cleanly wipes all manifests, chunks, journals, and legacy data', async () => {
  const storage = createMemoryStorage();
  const report = createSyntheticReport(200, 10);

  await saveReport(report, { engine: storage });
  const beforeClear = await storage.get(null);
  assert.ok(Object.keys(beforeClear).length > 2);

  const clearRes = await clearAllRecordings({ engine: storage });
  assert.ok(clearRes.clearedCount > 0);

  const afterClear = await storage.get(null);
  assert.equal(Object.keys(afterClear).length, 0);

  const latest = await loadLatestReport({ engine: storage });
  assert.equal(latest, null);
});

test('Security & bounds: safeClone and validate prevent prototype pollution and unbounded payloads', async () => {
  const storage = createMemoryStorage();
  const evilReport = {
    ...defaults(),
    __proto__: { admin: true },
    constructor: { prototype: { poll: true } },
    page: 'javascript:alert(1)' // Malicious URL
  };

  // Must reject unsafe URL and prototype pollution
  await assert.rejects(
    () => saveReport(evilReport, { engine: storage }),
    /Unsafe or disallowed URL protocol/i
  );

  const after = await storage.get(null);
  assert.equal(Object.keys(after).length, 0);
  assert.equal({}.admin, undefined);
});

test('Write-ahead journal invariant: journal must be in writing status during chunk persistence', async () => {
  const storage = createMemoryStorage();
  let verifiedWritingDuringChunkSet = false;

  const originalSet = storage.set.bind(storage);
  storage.set = async (items) => {
    const hasChunk = Object.keys(items).some(k => k.startsWith(CHUNK_PREFIX));
    if (hasChunk) {
      const journalRes = await storage.get(JOURNAL_KEY);
      if (journalRes[JOURNAL_KEY]?.status === 'writing') {
        verifiedWritingDuringChunkSet = true;
      }
    }
    return originalSet(items);
  };

  const report = createSyntheticReport(300, 10);
  await saveReport(report, { engine: storage });
  assert.equal(verifiedWritingDuringChunkSet, true, 'Journal must be set to status: writing before chunk write');
});

test('falsification: interrupted write followed by new saveReport must recover and clean up previous journal', async () => {
  const storage = createMemoryStorage();
  const report1 = createSyntheticReport(300, 10);
  const report2 = createSyntheticReport(300, 10);

  // Simulate an interrupted save: chunks were written, journal says 'writing', but manifest was not committed
  const interruptedSessionId = 'interrupted_sess';
  await storage.set({
    [JOURNAL_KEY]: {
      status: 'writing',
      sessionId: interruptedSessionId,
      totalChunks: 2
    },
    [`${CHUNK_PREFIX}${interruptedSessionId}:0`]: { chunkIndex: 0, frames: [] },
    [`${CHUNK_PREFIX}${interruptedSessionId}:1`]: { chunkIndex: 1, frames: [] }
  });

  // Now, user performs a new saveReport
  await saveReport(report2, { engine: storage, sessionId: 'next_sess' });

  // Verify that the orphaned chunks from interrupted_sess were purged, not abandoned
  const all = await storage.get(null);
  assert.equal(all[`${CHUNK_PREFIX}${interruptedSessionId}:0`], undefined, 'Orphaned chunk 0 from interrupted session must be removed');
  assert.equal(all[`${CHUNK_PREFIX}${interruptedSessionId}:1`], undefined, 'Orphaned chunk 1 from interrupted session must be removed');
});

