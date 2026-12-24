/* MotionScope MV3 chunked storage engine, journaled suspension recovery & quota management.
 * Zero external dependencies. Fully compliant with Manifest V3 CSP and offline constraints.
 */

import { MotionScopeSchema, validate, migrate, chunkReport, assembleReport } from './schema.js';

export const STORAGE_PREFIX = 'motionscope:';
export const JOURNAL_KEY = 'motionscope:journal';
export const ACTIVE_SESSION_KEY = 'motionscope:active_session';
export const MANIFEST_PREFIX = 'motionscope:manifest:';
export const CHUNK_PREFIX = 'motionscope:chunk:';
export const LEGACY_REPORT_KEY = 'latestReport';

export const DEFAULT_CHUNK_SIZE_BYTES = 250000; // ~250 KB per chunk
export const DEFAULT_QUOTA_BYTES = 8000000;      // 8 MB defensive quota under 10 MB limit
export const MAX_CHUNKS_PER_SESSION = 64;
export const MAX_STORED_SESSIONS = 10;

/**
 * Creates an in-memory storage adapter matching the chrome.storage.local Promise API.
 * Suitable for headless Node.js unit tests and environments without web extensions.
 */
export function createMemoryStorage(initialData = {}) {
  const store = new Map(Object.entries(initialData));

  function calculateBytes(val) {
    if (val === undefined) return 0;
    try {
      return new TextEncoder().encode(JSON.stringify(val)).length;
    } catch {
      return 0;
    }
  }

  return {
    async get(keys) {
      const res = {};
      if (keys === null || keys === undefined) {
        for (const [k, v] of store.entries()) res[k] = v;
      } else if (typeof keys === 'string') {
        if (store.has(keys)) res[keys] = store.get(keys);
      } else if (Array.isArray(keys)) {
        for (const k of keys) {
          if (store.has(k)) res[k] = store.get(k);
        }
      } else if (typeof keys === 'object') {
        for (const [k, defaultVal] of Object.entries(keys)) {
          res[k] = store.has(k) ? store.get(k) : defaultVal;
        }
      }
      return res;
    },

    async set(items) {
      if (!items || typeof items !== 'object') {
        throw new Error('Items must be an object');
      }
      for (const [k, v] of Object.entries(items)) {
        // Enforce JSON serializability
        JSON.stringify(v);
        store.set(k, v);
      }
    },

    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        if (typeof k === 'string') store.delete(k);
      }
    },

    async clear() {
      store.clear();
    },

    async getBytesInUse(keys) {
      let total = 0;
      if (keys === null || keys === undefined) {
        for (const [k, v] of store.entries()) {
          total += new TextEncoder().encode(k).length + calculateBytes(v);
        }
      } else {
        const list = Array.isArray(keys) ? keys : [keys];
        for (const k of list) {
          if (store.has(k)) {
            total += new TextEncoder().encode(k).length + calculateBytes(store.get(k));
          }
        }
      }
      return total;
    },

    _dump() {
      return Object.fromEntries(store.entries());
    }
  };
}

/**
 * Resolves the active storage backend (chrome.storage.local or in-memory fallback).
 */
export function getStorageEngine(customEngine = null) {
  if (customEngine && typeof customEngine.get === 'function' && typeof customEngine.set === 'function') {
    return customEngine;
  }
  if (globalThis.chrome?.storage?.local) {
    return globalThis.chrome.storage.local;
  }
  return createMemoryStorage();
}

/**
 * Generates a unique, sortable session ID.
 */
export function generateSessionId() {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `ms_${ts}_${rand}`;
}

/**
 * Computes storage bytes currently used by MotionScope items.
 */
export async function getStorageUsage(engine = getStorageEngine()) {
  if (typeof engine.getBytesInUse === 'function') {
    try {
      const total = await engine.getBytesInUse(null);
      return total;
    } catch {
      // Fallback to manual calculation
    }
  }
  const all = await engine.get(null);
  let bytes = 0;
  for (const [k, v] of Object.entries(all)) {
    try {
      bytes += new TextEncoder().encode(k).length + new TextEncoder().encode(JSON.stringify(v)).length;
    } catch {
      // Ignore unmeasurable
    }
  }
  return bytes;
}

/**
 * Prunes historical sessions when total storage exceeds quota limit.
 * Keeps the most recent sessions, never deletes the active session or uncommitted journal.
 */
export async function pruneOldSessions(engine = getStorageEngine(), quotaBytes = DEFAULT_QUOTA_BYTES) {
  const all = await engine.get(null);
  const activeSessionId = all[ACTIVE_SESSION_KEY];

  // Discover all session manifests
  const manifests = [];
  for (const [key, val] of Object.entries(all)) {
    if (key.startsWith(MANIFEST_PREFIX) && val && typeof val === 'object') {
      const sessionId = key.slice(MANIFEST_PREFIX.length);
      manifests.push({
        sessionId,
        key,
        manifest: val,
        recordedAt: val.recordedAt ? Date.parse(val.recordedAt) : 0
      });
    }
  }

  // Sort manifests oldest first
  manifests.sort((a, b) => a.recordedAt - b.recordedAt);

  let currentBytes = await getStorageUsage(engine);
  const prunedSessionIds = [];

  for (const entry of manifests) {
    // Never prune the active session or exceed max sessions if within quota
    if (entry.sessionId === activeSessionId) continue;
    if (currentBytes <= quotaBytes && manifests.length - prunedSessionIds.length <= MAX_STORED_SESSIONS) {
      break;
    }

    const keysToRemove = [entry.key];
    const totalChunks = entry.manifest.totalChunks || 0;
    for (let c = 0; c < totalChunks; c++) {
      keysToRemove.push(`${CHUNK_PREFIX}${entry.sessionId}:${c}`);
    }

    await engine.remove(keysToRemove);
    prunedSessionIds.push(entry.sessionId);
    currentBytes = await getStorageUsage(engine);
  }

  return { prunedCount: prunedSessionIds.length, prunedSessionIds };
}

/**
 * Recovers from an interrupted or uncommitted session write following service worker suspension or crash.
 */
export async function recoverInterruptedSession(engine = getStorageEngine()) {
  const journalResult = await engine.get([JOURNAL_KEY, ACTIVE_SESSION_KEY]);
  const journal = journalResult[JOURNAL_KEY];

  if (!journal || typeof journal !== 'object') {
    return { recovered: false, action: 'none', reason: 'No journal found' };
  }

  if (journal.status === 'committed') {
    return { recovered: false, action: 'none', reason: 'Journal already committed' };
  }

  if (journal.status === 'writing') {
    const { sessionId, totalChunks } = journal;
    if (!sessionId || !Number.isInteger(totalChunks) || totalChunks <= 0) {
      // Corrupt journal, clear it
      await engine.remove(JOURNAL_KEY);
      return { recovered: false, action: 'cleared_invalid', reason: 'Invalid journal payload' };
    }

    const manifestKey = `${MANIFEST_PREFIX}${sessionId}`;
    const chunkKeys = Array.from({ length: totalChunks }, (_, i) => `${CHUNK_PREFIX}${sessionId}:${i}`);

    const neededKeys = [manifestKey, ...chunkKeys];
    const stored = await engine.get(neededKeys);

    const hasManifest = Boolean(stored[manifestKey]);
    const hasAllChunks = chunkKeys.every(k => stored[k] !== undefined);

    if (hasManifest && hasAllChunks) {
      // All chunks and manifest were written before suspension: finalize commit!
      await engine.set({
        [ACTIVE_SESSION_KEY]: sessionId,
        [JOURNAL_KEY]: { status: 'committed', sessionId, timestamp: Date.now() }
      });
      return { recovered: true, action: 'committed', sessionId };
    } else {
      // Partial write: roll back orphaned chunks to prevent quota leaks
      await engine.remove([...neededKeys, JOURNAL_KEY]);
      return { recovered: false, action: 'rolled_back', sessionId, missingChunks: !hasAllChunks };
    }
  }

  return { recovered: false, action: 'none', reason: `Unknown journal status: ${journal.status}` };
}

/**
 * Saves a full MotionScope report into partitioned bounded chunks with journaled crash resilience.
 * Maintains full backward compatibility with chrome.storage.local.latestReport.
 */
export async function saveReport(rawReport, options = {}) {
  const engine = getStorageEngine(options.engine);
  const maxChunkBytes = options.maxChunkBytes || DEFAULT_CHUNK_SIZE_BYTES;
  const quotaBytes = options.quotaBytes || DEFAULT_QUOTA_BYTES;

  if (!rawReport || typeof rawReport !== 'object') {
    throw new Error('Report must be a non-null object');
  }

  if (rawReport.schemaVersion !== undefined && (rawReport.schemaVersion < 0 || rawReport.schemaVersion > 1)) {
    throw new Error(`Unsupported schemaVersion: ${rawReport.schemaVersion}`);
  }

  if (typeof rawReport.page === 'string' && /^(javascript|data|vbscript|file):/i.test(rawReport.page.trim())) {
    throw new Error(`Unsafe or disallowed URL protocol in MotionScope report: ${rawReport.page.slice(0, 32)}`);
  }

  // 1. Defensively migrate and validate report
  const cleanReport = validate(migrate(rawReport));

  // 2. Partition report into bounded chunks and manifest
  const { manifest, chunks } = chunkReport(cleanReport, maxChunkBytes);
  if (chunks.length > MAX_CHUNKS_PER_SESSION) {
    throw new Error(`Report exceeds maximum chunk limit: ${chunks.length} chunks generated (max: ${MAX_CHUNKS_PER_SESSION}).`);
  }

  const sessionId = options.sessionId || generateSessionId();

  // 3. Write-Ahead Journaling: recover any pending interrupted session before acquiring journal
  await recoverInterruptedSession(engine);

  await engine.set({
    [JOURNAL_KEY]: {
      status: 'writing',
      sessionId,
      totalChunks: chunks.length,
      startedAt: Date.now()
    }
  });

  // 4. Write all partitioned chunks
  const chunkPayload = {};
  for (const chunk of chunks) {
    chunkPayload[`${CHUNK_PREFIX}${sessionId}:${chunk.chunkIndex}`] = chunk;
  }
  await engine.set(chunkPayload);

  // 5. Write manifest and active pointer
  const manifestKey = `${MANIFEST_PREFIX}${sessionId}`;
  const commitPayload = {
    [manifestKey]: manifest,
    [ACTIVE_SESSION_KEY]: sessionId,
    // Maintain backward compatibility for external consumers and installed test
    [LEGACY_REPORT_KEY]: cleanReport,
    [JOURNAL_KEY]: {
      status: 'committed',
      sessionId,
      timestamp: Date.now()
    }
  };
  await engine.set(commitPayload);

  // 6. Enforce quota limits via LRU session pruning
  await pruneOldSessions(engine, quotaBytes);

  return {
    ok: true,
    sessionId,
    totalChunks: chunks.length,
    manifest
  };
}

/**
 * Loads and reassembles a specific report by its sessionId from chunked storage.
 */
export async function loadReport(sessionId, options = {}) {
  const engine = getStorageEngine(options.engine);
  if (!sessionId || typeof sessionId !== 'string') {
    throw new Error('Valid sessionId string is required.');
  }

  const manifestKey = `${MANIFEST_PREFIX}${sessionId}`;
  const manifestResult = await engine.get(manifestKey);
  const manifest = manifestResult[manifestKey];

  if (!manifest || typeof manifest !== 'object') {
    throw new Error(`Session manifest not found for session: ${sessionId}`);
  }

  const totalChunks = manifest.totalChunks;
  if (!Number.isInteger(totalChunks) || totalChunks <= 0) {
    throw new Error(`Invalid totalChunks in manifest: ${totalChunks}`);
  }

  const chunkKeys = Array.from({ length: totalChunks }, (_, i) => `${CHUNK_PREFIX}${sessionId}:${i}`);
  const chunksResult = await engine.get(chunkKeys);

  const chunks = [];
  for (let i = 0; i < totalChunks; i++) {
    const key = `${CHUNK_PREFIX}${sessionId}:${i}`;
    const chunk = chunksResult[key];
    if (!chunk) {
      throw new Error(`Corrupted storage: missing chunk ${i} for session ${sessionId}`);
    }
    chunks.push(chunk);
  }

  // Reconstruct full report from manifest and chunks
  const reassembled = assembleReport(manifest, chunks);
  return reassembled;
}

/**
 * Loads the latest active report, performing crash recovery and falling back to legacy format if needed.
 */
export async function loadLatestReport(options = {}) {
  const engine = getStorageEngine(options.engine);

  // Attempt recovery of any pending suspended session first
  await recoverInterruptedSession(engine);

  const activeRes = await engine.get([ACTIVE_SESSION_KEY, LEGACY_REPORT_KEY]);
  const activeSessionId = activeRes[ACTIVE_SESSION_KEY];

  if (activeSessionId && typeof activeSessionId === 'string') {
    try {
      const report = await loadReport(activeSessionId, { engine });
      if (report) return report;
    } catch {
      // Chunk retrieval failed, attempt legacy fallback
    }
  }

  // Legacy fallback
  const legacyReport = activeRes[LEGACY_REPORT_KEY];
  if (legacyReport && typeof legacyReport === 'object') {
    try {
      return validate(migrate(legacyReport));
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Clears all MotionScope recordings, manifests, chunks, journals, and legacy data.
 */
export async function clearAllRecordings(options = {}) {
  const engine = getStorageEngine(options.engine);
  const all = await engine.get(null);
  const keysToRemove = [];

  for (const k of Object.keys(all)) {
    if (k.startsWith(STORAGE_PREFIX) || k === LEGACY_REPORT_KEY) {
      keysToRemove.push(k);
    }
  }

  if (keysToRemove.length > 0) {
    await engine.remove(keysToRemove);
  }

  return { clearedCount: keysToRemove.length };
}

export const MotionScopeStorage = {
  STORAGE_PREFIX,
  JOURNAL_KEY,
  ACTIVE_SESSION_KEY,
  MANIFEST_PREFIX,
  CHUNK_PREFIX,
  LEGACY_REPORT_KEY,
  DEFAULT_CHUNK_SIZE_BYTES,
  DEFAULT_QUOTA_BYTES,
  MAX_CHUNKS_PER_SESSION,
  MAX_STORED_SESSIONS,
  createMemoryStorage,
  getStorageEngine,
  generateSessionId,
  getStorageUsage,
  pruneOldSessions,
  recoverInterruptedSession,
  saveReport,
  loadReport,
  loadLatestReport,
  clearAllRecordings
};

export default MotionScopeStorage;
