'use strict';

/**
 * ZEPHYR LABS — Deterministic Multi-Agent Orchestrator Control Plane
 *
 * Moves routine repository monitoring, SHA evidence caching, duplicate-execution
 * prevention, interrupted-round recovery, provider quota tracking/failover,
 * model-tier routing, and fail-closed gate invocation out of Antigravity AI turns
 * into a zero-token deterministic Node.js script (invokable locally, from
 * GitHub Actions, or as the 1-call preflight of a lightweight flash_lite trigger).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const verifyReviewGate = require('./verify-review-gate.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_CACHE_DIR = path.join(REPO_ROOT, '.zephyr-cache');
const DEFAULT_STATE_FILE = path.join(REPO_ROOT, 'docs', 'engineering', 'ORCHESTRATION_STATE.json');
const DEFAULT_RUNTIME_STATE_FILE = path.join(DEFAULT_CACHE_DIR, 'runtime-state.json');
const DEFAULT_LOCK_FILE = path.join(DEFAULT_CACHE_DIR, 'orchestrator.lock');

const ENGINEERING_CYCLE_STEPS = [
  '1_select_milestone',
  '2_builder_implement',
  '3_automated_ci',
  '4a_auditor_initial',
  '4b_arbiter_initial',
  '5_builder_remediate',
  '6_auditor_reverify',
  '7_arbiter_evaluate',
  '8_governance_gate_validate',
  '9_merge_verified_pr',
  '10_update_ledger_roadmap_metrics',
  '11_prepare_next_round'
];

const DEFAULT_PROVIDER_REGISTRY = {
  codex: {
    id: 'codex',
    provider: 'openai-codex-github',
    modelFamily: 'codex',
    role: 'optional_external_reviewer',
    available: true,
    quotaExhausted: false,
    resetAt: null
  },
  antigravity_pro: {
    id: 'antigravity_pro',
    provider: 'google-antigravity',
    modelFamily: 'gemini-4-neon-carbon',
    tier: 'pro',
    role: 'builder_auditor_arbiter',
    available: true,
    quotaExhausted: false,
    resetAt: null
  },
  antigravity_flash: {
    id: 'antigravity_flash',
    provider: 'google-antigravity',
    modelFamily: 'gemini-4-hydrogen',
    tier: 'flash',
    role: 'fast_executor',
    available: true,
    quotaExhausted: false,
    resetAt: null
  },
  antigravity_flash_lite: {
    id: 'antigravity_flash_lite',
    provider: 'google-antigravity',
    modelFamily: 'gemini-4-lite',
    tier: 'flash_lite',
    role: 'event_router',
    available: true,
    quotaExhausted: false,
    resetAt: null
  }
};

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function createInitialState() {
  return {
    schemaVersion: 1,
    updatedAt: null,
    lastStateDigest: null,
    providers: JSON.parse(JSON.stringify(DEFAULT_PROVIDER_REGISTRY)),
    auditedShas: {},
    activeRounds: {},
    handoffs: [],
    executionLog: [],
    metrics: {
      totalPolls: 0,
      noopPollsSkipped: 0,
      aiInvocationsTriggered: 0,
      duplicateRunsBlocked: 0
    }
  };
}

function loadState(stateFile = DEFAULT_STATE_FILE) {
  if (!fs.existsSync(stateFile)) {
    return createInitialState();
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const base = createInitialState();
    return {
      ...base,
      ...parsed,
      providers: { ...base.providers, ...(parsed.providers || {}) },
      auditedShas: parsed.auditedShas || {},
      activeRounds: parsed.activeRounds || {},
      handoffs: Array.isArray(parsed.handoffs) ? parsed.handoffs : [],
      executionLog: Array.isArray(parsed.executionLog) ? parsed.executionLog : [],
      metrics: { ...base.metrics, ...(parsed.metrics || {}) }
    };
  } catch {
    return createInitialState();
  }
}

function loadRuntimeState(runtimeFile = DEFAULT_RUNTIME_STATE_FILE, snapshotFile = DEFAULT_STATE_FILE) {
  if (fs.existsSync(runtimeFile)) {
    return loadState(runtimeFile);
  }
  return loadState(snapshotFile);
}

function saveState(state, stateFile = DEFAULT_STATE_FILE) {
  ensureDir(path.dirname(stateFile));
  const next = { ...state, updatedAt: new Date().toISOString() };
  fs.writeFileSync(stateFile, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

function resolveCodexQuotaExhausted(codexProvider, codexLimitDetected, nowMs = Date.now()) {
  if (codexLimitDetected) return true;
  if (!codexProvider || !codexProvider.quotaExhausted) return false;
  if (typeof codexProvider.resetAt === 'string' && codexProvider.resetAt.trim()) {
    const resetMs = Date.parse(codexProvider.resetAt);
    if (Number.isFinite(resetMs)) {
      return nowMs < resetMs;
    }
  }
  return true;
}

/**
 * Prevents duplicate concurrent orchestration executions using an atomic lockfile
 * with stale-lease recovery.
 */
function acquireRunLock(lockFile = DEFAULT_LOCK_FILE, options = {}) {
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : 15 * 60 * 1000;
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const owner = options.owner || `pid:${process.pid}`;
  ensureDir(path.dirname(lockFile));

  if (fs.existsSync(lockFile)) {
    try {
      const existing = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      const expiresAtMs = Number.isFinite(existing.expiresAtMs)
        ? existing.expiresAtMs
        : (Number.isFinite(existing.acquiredAtMs) ? existing.acquiredAtMs + ttlMs : -Infinity);
      // AUD-PR34-R3-006: Check expiresAtMs upper bound only so backward clock skew cannot steal an active lock.
      if (Number.isFinite(expiresAtMs) && nowMs < expiresAtMs) {
        return { acquired: false, reason: 'LOCK_HELD', holder: existing };
      }
    } catch {
      // Corrupt lockfile -> reclaim
    }
    try {
      fs.unlinkSync(lockFile);
    } catch {
      // Ignore race
    }
  }

  const payload = { owner, acquiredAtMs: nowMs, acquiredAt: new Date(nowMs).toISOString(), expiresAtMs: nowMs + ttlMs };
  try {
    const fd = fs.openSync(lockFile, 'wx');
    fs.writeFileSync(fd, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    fs.closeSync(fd);
    return { acquired: true, holder: payload };
  } catch (err) {
    return { acquired: false, reason: 'LOCK_RACE', error: err.message };
  }
}

function releaseRunLock(lockFile = DEFAULT_LOCK_FILE, owner = null) {
  if (!fs.existsSync(lockFile)) return false;
  if (owner) {
    try {
      const existing = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      if (existing.owner !== owner) return false;
    } catch {
      // Ignore
    }
  }
  try {
    fs.unlinkSync(lockFile);
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_STATE_BRANCH = 'zephyr-state';
const STATE_COMMIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'zephyr-orchestrator',
  GIT_AUTHOR_EMAIL: 'orchestrator@zephyr-labs.local',
  GIT_COMMITTER_NAME: 'zephyr-orchestrator',
  GIT_COMMITTER_EMAIL: 'orchestrator@zephyr-labs.local'
};

/**
 * Loads durable orchestration state and active lease from an orphan git ref (e.g. zephyr-state)
 * using plumbing commands only so the working tree and `main` are never modified.
 */
function loadRemoteStateBranch({ repoDir = REPO_ROOT, remote = 'origin', branch = DEFAULT_STATE_BRANCH } = {}) {
  const lsOut = execFileSync('git', ['ls-remote', '--heads', remote, `refs/heads/${branch}`], {
    cwd: repoDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
  if (!lsOut) {
    return { exists: false, parentSha: null, state: null, lease: null };
  }
  execFileSync('git', ['fetch', '--no-tags', remote, `refs/heads/${branch}`], {
    cwd: repoDir,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const parentSha = execFileSync('git', ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'], {
    cwd: repoDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();

  let treeFiles = [];
  try {
    treeFiles = execFileSync('git', ['ls-tree', '--name-only', parentSha], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).split('\n').map(s => s.trim()).filter(Boolean);
  } catch (err) {
    return { exists: true, corrupt: true, parentSha, state: null, lease: null, error: `Failed to inspect ${branch} tree: ${err.message}` };
  }
  const fileSet = new Set(treeFiles);
  let state = null;
  let lease = null;

  if (fileSet.has('state.json')) {
    try {
      const rawState = execFileSync('git', ['show', `${parentSha}:state.json`], {
        cwd: repoDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      });
      const parsedState = JSON.parse(rawState);
      if (!parsedState || typeof parsedState !== 'object' || Array.isArray(parsedState)) {
        return { exists: true, corrupt: true, parentSha, state: null, lease: null, error: `Corrupt state.json on ${branch}: must be a JSON object.` };
      }
      state = parsedState;
    } catch (err) {
      return { exists: true, corrupt: true, parentSha, state: null, lease: null, error: `Corrupt state.json on ${branch}: ${err.message}` };
    }
  }
  if (fileSet.has('lease.json')) {
    try {
      const rawLease = execFileSync('git', ['show', `${parentSha}:lease.json`], {
        cwd: repoDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      });
      const parsedLease = JSON.parse(rawLease);
      if (parsedLease !== null && (typeof parsedLease !== 'object' || Array.isArray(parsedLease))) {
        return { exists: true, corrupt: true, parentSha, state: null, lease: null, error: `Corrupt lease.json on ${branch}: must be a JSON object or null.` };
      }
      lease = parsedLease;
    } catch (err) {
      return { exists: true, corrupt: true, parentSha, state: null, lease: null, error: `Corrupt lease.json on ${branch}: ${err.message}` };
    }
  }
  return { exists: true, corrupt: false, parentSha, state, lease };
}

/**
 * Atomically writes state.json + lease.json to an orphan git branch via commit-tree + non-force push.
 * Git's non-force ref update provides compare-and-swap semantics across concurrent ephemeral VMs.
 */
function syncRemoteStateBranch({
  repoDir = REPO_ROOT,
  remote = 'origin',
  branch = DEFAULT_STATE_BRANCH,
  state,
  lease = null,
  parentSha = undefined,
  message = 'chore(orchestrator): sync durable zephyr-state snapshot'
} = {}) {
  let effectiveParent = parentSha;
  if (effectiveParent === undefined) {
    const current = loadRemoteStateBranch({ repoDir, remote, branch });
    if (current.corrupt) {
      return { ok: false, conflict: false, corrupt: true, commitSha: null, error: current.error };
    }
    effectiveParent = current.parentSha;
  }
  const stateJson = JSON.stringify(state || createInitialState(), null, 2) + '\n';
  const leaseJson = JSON.stringify(lease === undefined ? null : lease, null, 2) + '\n';

  const stateBlob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
    cwd: repoDir,
    input: stateJson,
    encoding: 'utf8'
  }).trim();
  const leaseBlob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
    cwd: repoDir,
    input: leaseJson,
    encoding: 'utf8'
  }).trim();
  const treeInput = `100644 blob ${leaseBlob}\tlease.json\n100644 blob ${stateBlob}\tstate.json\n`;
  const treeSha = execFileSync('git', ['mktree'], {
    cwd: repoDir,
    input: treeInput,
    encoding: 'utf8'
  }).trim();
  const commitArgs = ['commit-tree', treeSha];
  if (effectiveParent) {
    commitArgs.push('-p', effectiveParent);
  }
  commitArgs.push('-m', message);
  const commitSha = execFileSync('git', commitArgs, {
    cwd: repoDir,
    env: STATE_COMMIT_ENV,
    encoding: 'utf8'
  }).trim();

  try {
    execFileSync('git', ['push', remote, `${commitSha}:refs/heads/${branch}`], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { ok: true, conflict: false, commitSha };
  } catch (err) {
    const stderr = String(err.stderr || err.message || '');
    return { ok: false, conflict: true, commitSha: null, error: stderr.trim() };
  }
}

function acquireDistributedLock({
  repoDir = REPO_ROOT,
  remote = 'origin',
  branch = DEFAULT_STATE_BRANCH,
  owner = `vm:${process.pid}`,
  ttlMs = 15 * 60 * 1000,
  nowMs = Date.now()
} = {}) {
  const remoteSnap = loadRemoteStateBranch({ repoDir, remote, branch });
  if (remoteSnap.corrupt) {
    return { acquired: false, reason: 'STATE_CORRUPT', error: remoteSnap.error };
  }
  const existing = remoteSnap.lease;
  // ARB-PR34-R2-002: Omit acquiredAtMs check so backward clock skew cannot steal an active lease.
  if (
    existing &&
    typeof existing.owner === 'string' &&
    Number.isFinite(existing.expiresAtMs) &&
    nowMs < existing.expiresAtMs
  ) {
    return { acquired: false, reason: 'LOCK_HELD', holder: existing, state: remoteSnap.state };
  }
  const nextLease = {
    owner,
    acquiredAtMs: nowMs,
    acquiredAt: new Date(nowMs).toISOString(),
    expiresAtMs: nowMs + ttlMs
  };
  const syncRes = syncRemoteStateBranch({
    repoDir,
    remote,
    branch,
    state: remoteSnap.state || createInitialState(),
    lease: nextLease,
    parentSha: remoteSnap.parentSha,
    message: `chore(orchestrator): acquire lease ${owner}`
  });
  if (!syncRes.ok) {
    return { acquired: false, reason: 'LOCK_RACE', error: syncRes.error };
  }
  return { acquired: true, holder: nextLease, commitSha: syncRes.commitSha, state: remoteSnap.state };
}

function releaseDistributedLock({
  repoDir = REPO_ROOT,
  remote = 'origin',
  branch = DEFAULT_STATE_BRANCH,
  owner = null,
  state = undefined
} = {}) {
  const remoteSnap = loadRemoteStateBranch({ repoDir, remote, branch });
  if (remoteSnap.corrupt) {
    return { released: false, reason: 'STATE_CORRUPT', error: remoteSnap.error };
  }
  if (!remoteSnap.exists) {
    return { released: false, reason: 'NO_STATE_BRANCH' };
  }
  // ARB-PR34-R2-002 / AUD-PR34-R2-003: Require exact matching active lease owner.
  if (!owner || !remoteSnap.lease || typeof remoteSnap.lease.owner !== 'string' || remoteSnap.lease.owner !== owner) {
    return { released: false, reason: 'NOT_OWNER', holder: remoteSnap.lease };
  }
  const nextState = state !== undefined ? state : (remoteSnap.state || createInitialState());
  const syncRes = syncRemoteStateBranch({
    repoDir,
    remote,
    branch,
    state: nextState,
    lease: null,
    parentSha: remoteSnap.parentSha,
    message: `chore(orchestrator): release lease ${owner}`
  });
  return { released: syncRes.ok, conflict: syncRes.conflict, commitSha: syncRes.commitSha, error: syncRes.error };
}

function loadAuditProgramRegister(repoRoot = REPO_ROOT) {
  const regPath = path.join(repoRoot, 'docs', 'engineering', 'AUDIT_PROGRAM_REGISTER.json');
  if (!fs.existsSync(regPath)) return null;
  try {
    const reg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
    if (!reg || typeof reg !== 'object') return null;
    const findings = Array.isArray(reg.findings) ? reg.findings : [];
    const openConfirmedFindings = findings.filter(f => {
      if (!f || typeof f !== 'object') return false;
      if (f.confirmed === false) return false;
      const st = String(f.status || 'OPEN').toUpperCase();
      return !['CLOSED', 'VERIFIED_CLOSED', 'REJECTED', 'FALSE_POSITIVE'].includes(st);
    }).length;
    const consecutiveCleanRounds = Number.isInteger(reg.consecutiveCleanRounds) ? reg.consecutiveCleanRounds : 0;
    const requiredConsecutiveCleanRounds = Number.isInteger(reg.requiredConsecutiveCleanRounds) && reg.requiredConsecutiveCleanRounds > 0
      ? reg.requiredConsecutiveCleanRounds
      : 3;
    const nativeArm64Verified = reg.appleSiliconRecovery?.nativeArm64Verified === true;
    const ownerAcceptedLimitation = reg.appleSiliconRecovery?.ownerAcceptedLimitation === true;
    const appleSiliconStatus = typeof reg.appleSiliconRecovery?.status === 'string'
      ? reg.appleSiliconRecovery.status
      : 'investigating';
    const unattendedScheduledExecutionsCount = Array.isArray(reg.unattendedScheduledExecutions)
      ? reg.unattendedScheduledExecutions.length
      : 0;
    const requiredUnattendedExecutions = Number.isInteger(reg.requiredUnattendedExecutions) && reg.requiredUnattendedExecutions > 0
      ? reg.requiredUnattendedExecutions
      : 3;
    return {
      programId: reg.programId || null,
      active: reg.active === true,
      consecutiveCleanRounds,
      requiredConsecutiveCleanRounds,
      openConfirmedFindings,
      appleSiliconStatus,
      nativeArm64Verified,
      ownerAcceptedLimitation,
      unattendedScheduledExecutionsCount,
      requiredUnattendedExecutions
    };
  } catch {
    return null;
  }
}

/**
 * Deterministic digest of repository + open PR + CI + review state.
 * Used for zero-token NOOP fast exit when nothing has changed.
 */
function computeStateDigest(snapshot) {
  const normalized = {
    mainSha: snapshot.mainSha || '',
    mainCiState: snapshot.mainCiState || 'unknown',
    containmentActive: Boolean(snapshot.containmentActive),
    phase5Authorized: Boolean(snapshot.phase5Authorized),
    nextRemediationStage: snapshot.nextRemediationStage || null,
    openPrs: (Array.isArray(snapshot.openPrs) ? snapshot.openPrs : [])
      .map(pr => ({
        number: pr.number,
        headSha: pr.headSha || pr.headRefOid || '',
        isDraft: Boolean(pr.isDraft),
        ciState: pr.ciState || 'unknown',
        codexStatus: pr.codexStatus || 'none',
        codexQuotaExhausted: Boolean(pr.codexQuotaExhausted),
        arbiterVerdict: pr.arbiterVerdict || 'none',
        auditorStatus: pr.auditorStatus || 'none'
      }))
      .sort((a, b) => a.number - b.number)
  };
  if (snapshot.auditProgram && typeof snapshot.auditProgram === 'object') {
    normalized.auditProgram = {
      active: snapshot.auditProgram.active === true,
      consecutiveCleanRounds: Number(snapshot.auditProgram.consecutiveCleanRounds) || 0,
      requiredConsecutiveCleanRounds: Number(snapshot.auditProgram.requiredConsecutiveCleanRounds) || 3,
      openConfirmedFindings: Number(snapshot.auditProgram.openConfirmedFindings) || 0,
      appleSiliconStatus: snapshot.auditProgram.appleSiliconStatus || 'investigating',
      nativeArm64Verified: snapshot.auditProgram.nativeArm64Verified === true,
      ownerAcceptedLimitation: snapshot.auditProgram.ownerAcceptedLimitation === true,
      unattendedScheduledExecutionsCount: Number(snapshot.auditProgram.unattendedScheduledExecutionsCount) || 0,
      requiredUnattendedExecutions: Number(snapshot.auditProgram.requiredUnattendedExecutions) || 3
    };
  }
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

function isRemediationOrGovernancePr(pr) {
  if (!pr || typeof pr !== 'object') return false;
  const branch = String(pr.headRefName || pr.branch || '');
  const title = String(pr.title || '');
  // AUD-PR34-R3-004: Ordinary feature round branches are never exempted by title prefixes.
  if (/round-\d+-/i.test(branch)) return false;
  return (
    /^zephyr\/(hd06|fix|remediate|governance|accounting)(?:[-/]|$)/i.test(branch) ||
    /^(chore|fix)\((governance|accounting|remediation|orchestration|security|hd06)\)/i.test(title)
  );
}

/**
 * Provider availability & quota failover evaluator.
 * Fails closed when no authorized reviewer is available.
 */
function evaluateProviderFailover(providers, options = {}) {
  const allowTriadArbiter = options.allowTriadArbiterAttestation === true;
  const codex = providers?.codex || { available: false, quotaExhausted: true };
  const pro = providers?.antigravity_pro || { available: false, quotaExhausted: true };
  const flash = providers?.antigravity_flash || { available: false, quotaExhausted: true };

  const codexUsable = Boolean(codex.available && !codex.quotaExhausted);
  const proUsable = Boolean(pro.available && !pro.quotaExhausted);
  const flashUsable = Boolean(flash.available && !flash.quotaExhausted);

  if (codexUsable && proUsable) {
    return {
      status: 'READY',
      reviewMode: 'cross_provider_codex_plus_triad',
      independenceLevel: 'cross_provider_verified',
      builderTier: 'pro',
      auditorTier: 'pro',
      arbiterTier: 'pro',
      externalReviewer: 'codex',
      canAuthorizeMerge: true,
      reason: 'Codex and Antigravity Pro both available.'
    };
  }

  if (!codexUsable && proUsable) {
    if (allowTriadArbiter) {
      return {
        status: 'DEGRADED_AUTHORIZED_FAILOVER',
        reviewMode: 'triad_isolated_arbiter',
        independenceLevel: 'same_provider_isolated_context',
        builderTier: 'pro',
        auditorTier: 'pro',
        arbiterTier: 'pro',
        externalReviewer: null,
        canAuthorizeMerge: true,
        reason: 'Codex quota exhausted/unavailable; HD-2026-12-24-04 authorized isolated Triad Arbiter failover.'
      };
    }
    return {
      status: 'AWAITING_OWNER_AUTHORIZATION',
      reviewMode: 'audit_only_preview_branch',
      independenceLevel: 'same_provider_isolated_context',
      builderTier: 'pro',
      auditorTier: 'pro',
      arbiterTier: 'pro',
      externalReviewer: null,
      canAuthorizeMerge: false,
      reason: 'Codex unavailable and allowTriadArbiterAttestation is false (fail-closed until HD-2026-12-24-04 authorized).'
    };
  }

  if (!codexUsable && !proUsable && flashUsable) {
    return {
      status: 'QUOTA_CONSTRAINED_FAIL_CLOSED',
      reviewMode: 'routine_checks_only',
      independenceLevel: 'none',
      builderTier: 'flash',
      auditorTier: null,
      arbiterTier: null,
      externalReviewer: null,
      canAuthorizeMerge: false,
      reason: 'Both Codex and Antigravity Pro quotas exhausted; failing closed for merges until quota resets.'
    };
  }

  return {
    status: 'ALL_PROVIDERS_EXHAUSTED',
    reviewMode: 'halted_fail_closed',
    independenceLevel: 'none',
    builderTier: null,
    auditorTier: null,
    arbiterTier: null,
    externalReviewer: null,
    canAuthorizeMerge: false,
    reason: 'All AI providers exhausted or unavailable; halted fail-closed with zero retries.'
  };
}

/**
 * Records a validated, SHA-bound handoff between agents with strict role separation.
 */
function recordHandoff(state, handoff) {
  if (!handoff || typeof handoff !== 'object') {
    throw new Error('Handoff payload must be an object.');
  }
  const { prNumber, headSha, fromAgent, toAgent, stage, summary, evidenceDigest } = handoff;
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    throw new Error('Handoff requires positive integer prNumber.');
  }
  if (!/^[a-f0-9]{40}$/.test(headSha || '')) {
    throw new Error('Handoff requires exact 40-char headSha.');
  }
  if (!fromAgent || !toAgent || fromAgent === toAgent) {
    throw new Error('Handoff requires distinct non-empty fromAgent and toAgent.');
  }
  if (!ENGINEERING_CYCLE_STEPS.includes(stage)) {
    throw new Error(`Invalid cycle stage: ${stage}`);
  }

  const entry = {
    id: `HO-${Date.now()}-${state.handoffs.length + 1}`,
    prNumber,
    headSha,
    fromAgent,
    toAgent,
    stage,
    summary: String(summary || '').slice(0, 500),
    evidenceDigest: evidenceDigest || null,
    recordedAt: new Date().toISOString()
  };

  state.handoffs.push(entry);

  const key = `pr-${prNumber}`;
  const round = state.activeRounds[key] || {
    prNumber,
    headSha,
    currentStep: stage,
    completedSteps: [],
    initialAuditCompleted: { auditor: false, arbiter: false },
    initialAuditStatus: { auditor: null, arbiter: null },
    initialAuditHasFindings: false,
    remediationCycles: 0,
    startedAt: entry.recordedAt
  };
  if (!round.initialAuditCompleted || typeof round.initialAuditCompleted !== 'object') {
    round.initialAuditCompleted = { auditor: false, arbiter: false };
  }
  if (!round.initialAuditStatus || typeof round.initialAuditStatus !== 'object') {
    round.initialAuditStatus = { auditor: null, arbiter: null };
  }

  if (round.headSha !== headSha) {
    round.headSha = headSha;
    round.completedSteps = [];
    round.initialAuditCompleted = { auditor: false, arbiter: false };
    round.initialAuditStatus = { auditor: null, arbiter: null };
    round.initialAuditHasFindings = false;
  }
  if (!round.completedSteps.includes(stage)) {
    round.completedSteps.push(stage);
  }
  const hasFindingsFlag = (
    handoff.status === 'findings_raised' ||
    handoff.verdict === 'CHANGES_REQUIRED' ||
    handoff.hasFindings === true
  );
  if (stage === '3_automated_ci') {
    round.initialAuditCompleted = { auditor: false, arbiter: false };
    round.initialAuditStatus = { auditor: null, arbiter: null };
    round.initialAuditHasFindings = false;
    round.currentStep = '4a_auditor_initial';
  } else if (stage === '4a_auditor_initial') {
    round.initialAuditCompleted.auditor = true;
    round.initialAuditStatus.auditor = typeof handoff.status === 'string' ? handoff.status : null;
    if (hasFindingsFlag) round.initialAuditHasFindings = true;
    if (round.initialAuditCompleted.arbiter) {
      const bothExplicitClean = (
        !round.initialAuditHasFindings &&
        round.initialAuditStatus.auditor === 'clean' &&
        round.initialAuditStatus.arbiter === 'VERIFIED'
      );
      round.currentStep = round.initialAuditHasFindings
        ? '5_builder_remediate'
        : (bothExplicitClean ? '9_merge_verified_pr' : '8_governance_gate_validate');
    } else {
      round.currentStep = '4b_arbiter_initial';
    }
  } else if (stage === '4b_arbiter_initial') {
    round.initialAuditCompleted.arbiter = true;
    round.initialAuditStatus.arbiter = typeof handoff.verdict === 'string' ? handoff.verdict : null;
    if (hasFindingsFlag) round.initialAuditHasFindings = true;
    if (round.initialAuditCompleted.auditor) {
      const bothExplicitClean = (
        !round.initialAuditHasFindings &&
        round.initialAuditStatus.auditor === 'clean' &&
        round.initialAuditStatus.arbiter === 'VERIFIED'
      );
      round.currentStep = round.initialAuditHasFindings
        ? '5_builder_remediate'
        : (bothExplicitClean ? '9_merge_verified_pr' : '8_governance_gate_validate');
    } else {
      round.currentStep = '4a_auditor_initial';
    }
  } else {
    const idx = ENGINEERING_CYCLE_STEPS.indexOf(stage);
    round.currentStep = ENGINEERING_CYCLE_STEPS[Math.min(idx + 1, ENGINEERING_CYCLE_STEPS.length - 1)];
  }
  if (stage === '5_builder_remediate') {
    round.remediationCycles = (round.remediationCycles || 0) + 1;
  }
  round.updatedAt = entry.recordedAt;
  state.activeRounds[key] = round;

  return entry;
}

/**
 * Resumes an interrupted round from its exact saved step, resetting audit/arbiter
 * steps automatically if the PR headSha changed since interruption.
 */
function resumeRoundState(state, prNumber, liveHeadSha) {
  const key = `pr-${prNumber}`;
  const saved = state.activeRounds[key];
  if (!saved) {
    return {
      resumed: false,
      prNumber,
      headSha: liveHeadSha,
      nextStep: '3_automated_ci',
      initialAuditCompleted: { auditor: false, arbiter: false },
      staleReset: false
    };
  }
  if (saved.headSha !== liveHeadSha) {
    // Head SHA changed: invalidate stale audit/arbiter progress and finding flags (AUD-PR34-R3-003)
    const retained = saved.completedSteps.filter(s => s === '1_select_milestone' || s === '2_builder_implement');
    saved.headSha = liveHeadSha;
    saved.completedSteps = retained;
    saved.initialAuditCompleted = { auditor: false, arbiter: false };
    saved.initialAuditStatus = { auditor: null, arbiter: null };
    saved.initialAuditHasFindings = false;
    saved.currentStep = '3_automated_ci';
    return {
      resumed: true,
      prNumber,
      headSha: liveHeadSha,
      nextStep: '3_automated_ci',
      initialAuditCompleted: { auditor: false, arbiter: false },
      staleReset: true
    };
  }
  return {
    resumed: true,
    prNumber,
    headSha: liveHeadSha,
    nextStep: saved.currentStep,
    completedSteps: [...saved.completedSteps],
    initialAuditCompleted: saved.initialAuditCompleted ? { ...saved.initialAuditCompleted } : { auditor: false, arbiter: false },
    staleReset: false
  };
}

/**
 * Deterministic next-action planner.
 * Returns NOOP when nothing changed, preventing wasted Antigravity AI turns.
 */
function planNextAction(snapshot, state, options = {}) {
  const digest = computeStateDigest(snapshot);
  const failover = evaluateProviderFailover(state.providers, options);

  // 1. Fail closed if all AI providers are exhausted
  if (failover.status === 'ALL_PROVIDERS_EXHAUSTED') {
    return {
      action: 'HALT_QUOTA_EXHAUSTED',
      invokeAi: false,
      recommendedTier: null,
      digest,
      failover,
      reason: failover.reason
    };
  }

  // 2. Check for interrupted active round first (AUD-PR34-R2-002: filter to remediation/governance PRs during containment)
  const rawOpenPrs = Array.isArray(snapshot.openPrs) ? snapshot.openPrs : [];
  const openPrs = snapshot.containmentActive === true
    ? rawOpenPrs.filter(isRemediationOrGovernancePr)
    : rawOpenPrs;
  for (const pr of openPrs) {
    const sha = pr.headSha || pr.headRefOid;
    const saved = state.activeRounds[`pr-${pr.number}`];
    if (saved && saved.currentStep !== '11_prepare_next_round') {
      const resumed = resumeRoundState(state, pr.number, sha);
      if (resumed.nextStep === '4a_auditor_initial' || resumed.nextStep === '4b_arbiter_initial') {
        if (state.auditedShas[pr.number] === sha) {
          continue; // Already audited exact SHA
        }
        const done = resumed.initialAuditCompleted || { auditor: false, arbiter: false };
        if (done.auditor && !done.arbiter) {
          return {
            action: 'RESUME_ARBITER_INITIAL',
            invokeAi: true,
            agent: 'zephyr-final-arbiter',
            recommendedTier: failover.arbiterTier,
            prNumber: pr.number,
            headSha: sha,
            resumeInfo: resumed,
            digest,
            failover
          };
        }
        if (!done.auditor && done.arbiter) {
          return {
            action: 'RESUME_AUDITOR_INITIAL',
            invokeAi: true,
            agent: 'zephyr-adversarial-auditor',
            recommendedTier: failover.auditorTier,
            prNumber: pr.number,
            headSha: sha,
            resumeInfo: resumed,
            digest,
            failover
          };
        }
        return {
          action: 'RESUME_PARALLEL_AUDIT',
          invokeAi: true,
          agent: 'zephyr-adversarial-auditor+zephyr-final-arbiter',
          recommendedTier: failover.auditorTier,
          prNumber: pr.number,
          headSha: sha,
          resumeInfo: resumed,
          digest,
          failover
        };
      }
      if (resumed.nextStep === '6_auditor_reverify') {
        return {
          action: 'RESUME_AUDITOR',
          invokeAi: true,
          agent: 'zephyr-adversarial-auditor',
          recommendedTier: failover.auditorTier,
          prNumber: pr.number,
          headSha: sha,
          resumeInfo: resumed,
          digest,
          failover
        };
      }
      if (resumed.nextStep === '7_arbiter_evaluate') {
        return {
          action: 'RESUME_ARBITER',
          invokeAi: true,
          agent: 'zephyr-final-arbiter',
          recommendedTier: failover.arbiterTier,
          prNumber: pr.number,
          headSha: sha,
          resumeInfo: resumed,
          digest,
          failover
        };
      }
      if (resumed.nextStep === '5_builder_remediate') {
        return {
          action: 'RESUME_BUILDER_REMEDIATE',
          invokeAi: true,
          agent: 'zephyr-principal-builder',
          recommendedTier: failover.builderTier,
          prNumber: pr.number,
          headSha: sha,
          resumeInfo: resumed,
          digest,
          failover
        };
      }
      if (
        resumed.nextStep === '9_merge_verified_pr' &&
        failover.canAuthorizeMerge &&
        pr.isDraft !== true &&
        pr.ciState === 'passed' &&
        pr.auditorStatus === 'clean' &&
        pr.arbiterVerdict === 'VERIFIED' &&
        pr.hasConflict !== true
      ) {
        return {
          action: 'MERGE_PR',
          invokeAi: false,
          agent: 'orchestrator',
          recommendedTier: null,
          prNumber: pr.number,
          headSha: sha,
          resumeInfo: resumed,
          digest,
          failover
        };
      }
    }
  }

  // 3. No-Op fast exit if nothing changed since last poll
  if (state.lastStateDigest && state.lastStateDigest === digest && !options.force) {
    return {
      action: 'NOOP',
      invokeAi: false,
      recommendedTier: null,
      digest,
      failover,
      reason: 'Repository, PR head SHAs, CI, and review states unchanged since last poll.'
    };
  }

  // 3b. Prioritize repairing red origin/main CI before new work
  if (snapshot.mainCiState === 'failed') {
    return {
      action: 'FIX_MAIN_CI',
      invokeAi: true,
      agent: 'zephyr-principal-builder',
      recommendedTier: failover.builderTier,
      mainSha: snapshot.mainSha || null,
      digest,
      failover
    };
  }

  // 4. Prioritize failing CI, Agent B findings_raised/conflict, or Agent C CHANGES_REQUIRED/conflict PRs
  for (const pr of openPrs) {
    const sha = pr.headSha || pr.headRefOid;
    if (
      pr.ciState === 'failed' ||
      pr.auditorStatus === 'findings_raised' ||
      pr.auditorStatus === 'conflict' ||
      pr.arbiterVerdict === 'CHANGES_REQUIRED' ||
      pr.arbiterVerdict === 'conflict' ||
      pr.hasConflict === true
    ) {
      return {
        action: 'REMEDIATE_PR',
        invokeAi: true,
        agent: 'zephyr-principal-builder',
        recommendedTier: failover.builderTier,
        prNumber: pr.number,
        headSha: sha,
        digest,
        failover
      };
    }
  }

  // 4b. Promote draft PRs so CI and review gate can run
  for (const pr of openPrs) {
    if (pr.isDraft === true) {
      return {
        action: 'PROMOTE_DRAFT',
        invokeAi: false,
        agent: 'orchestrator',
        recommendedTier: null,
        prNumber: pr.number,
        headSha: pr.headSha || pr.headRefOid,
        digest,
        failover
      };
    }
  }

  // 4c. Merge green, dual-verified non-draft PRs when authorized
  for (const pr of openPrs) {
    const sha = pr.headSha || pr.headRefOid;
    if (
      failover.canAuthorizeMerge &&
      pr.isDraft !== true &&
      pr.ciState === 'passed' &&
      pr.auditorStatus === 'clean' &&
      pr.arbiterVerdict === 'VERIFIED' &&
      pr.hasConflict !== true
    ) {
      return {
        action: 'MERGE_PR',
        invokeAi: false,
        agent: 'orchestrator',
        recommendedTier: null,
        prNumber: pr.number,
        headSha: sha,
        digest,
        failover
      };
    }
  }

  // 5. Audit green PRs missing either separate Agent B clean report or Agent C VERIFIED verdict on exact headSha
  for (const pr of openPrs) {
    const sha = pr.headSha || pr.headRefOid;
    const needsDualAudit = pr.auditorStatus !== 'clean' || pr.arbiterVerdict !== 'VERIFIED';
    if (pr.ciState === 'passed' && state.auditedShas[pr.number] !== sha && needsDualAudit) {
      return {
        action: 'AUDIT_PR',
        invokeAi: true,
        agent: 'zephyr-adversarial-auditor+zephyr-final-arbiter',
        recommendedTier: failover.auditorTier,
        prNumber: pr.number,
        headSha: sha,
        digest,
        failover
      };
    }
  }

  // 6. HD-06 containment: suppress ordinary feature milestones and dispatch next open remediation stage
  if (snapshot.containmentActive === true) {
    if (snapshot.nextRemediationStage && openPrs.length < 4) {
      return {
        action: 'REMEDIATE_STAGE',
        invokeAi: true,
        agent: 'zephyr-principal-builder',
        recommendedTier: failover.builderTier,
        remediationStage: snapshot.nextRemediationStage,
        digest,
        failover
      };
    }
    return {
      action: 'NOOP',
      invokeAi: false,
      recommendedTier: null,
      digest,
      failover,
      reason: 'HD-06 containment active; ordinary feature milestones paused.'
    };
  }

  // 7. Select next unblocked core milestone if capacity (< 4 open PRs) and no open PR for that product
  const readyTask = snapshot.nextEligibleTask || null;
  if (readyTask && openPrs.length < 4) {
    return {
      action: 'BUILD_MILESTONE',
      invokeAi: true,
      agent: 'zephyr-principal-builder',
      recommendedTier: failover.builderTier,
      taskId: readyTask.id,
      product: readyTask.product,
      digest,
      failover
    };
  }

  // 8. HD-2026-12-26-02 Final Adversarial Audit, Autonomous Remediation & Release Perfection Program
  const ap = snapshot.auditProgram || null;
  if (ap && ap.active === true) {
    const reqClean = Number.isInteger(ap.requiredConsecutiveCleanRounds) && ap.requiredConsecutiveCleanRounds > 0
      ? ap.requiredConsecutiveCleanRounds
      : 3;
    const cleanRounds = Number.isInteger(ap.consecutiveCleanRounds) ? ap.consecutiveCleanRounds : 0;
    const openFindings = Number.isInteger(ap.openConfirmedFindings) ? ap.openConfirmedFindings : 0;
    const appleResolved = ap.nativeArm64Verified === true || ap.ownerAcceptedLimitation === true;
    const reqUnattended = Number.isInteger(ap.requiredUnattendedExecutions) && ap.requiredUnattendedExecutions > 0
      ? ap.requiredUnattendedExecutions
      : 3;
    const unattendedCount = Number.isInteger(ap.unattendedScheduledExecutionsCount)
      ? ap.unattendedScheduledExecutionsCount
      : 0;
    if (cleanRounds < reqClean || openFindings > 0 || !appleResolved || unattendedCount < reqUnattended) {
      return {
        action: 'AUDIT_PROGRAM_ROUND',
        invokeAi: true,
        agent: 'zephyr-scientific-auditor+zephyr-security-auditor+zephyr-product-auditor+zephyr-final-arbiter',
        recommendedTier: failover.auditorTier,
        auditProgram: {
          consecutiveCleanRounds: cleanRounds,
          requiredConsecutiveCleanRounds: reqClean,
          openConfirmedFindings: openFindings,
          appleSiliconStatus: ap.appleSiliconStatus || 'investigating',
          unattendedScheduledExecutionsCount: unattendedCount,
          requiredUnattendedExecutions: reqUnattended
        },
        digest,
        failover
      };
    }
  }

  return {
    action: 'NOOP',
    invokeAi: false,
    recommendedTier: null,
    digest,
    failover,
    reason: 'No actionable CI failures, unaudited SHAs, or eligible unblocked milestones.'
  };
}

/**
 * Quantifies Antigravity quota reduction comparing legacy 20m heavy polling
 * vs event-driven/SHA-cached deterministic preflight + tiered routing.
 */
function estimateQuotaSavings(params = {}) {
  const legacyRunsPerDay = params.legacyRunsPerDay ?? 72; // */20 * * * *
  const legacyHeavyUnitsPerRun = params.legacyHeavyUnitsPerRun ?? 100; // pro model full context
  const actionableEventsPerDay = params.actionableEventsPerDay ?? 8;
  const noopPreflightUnits = params.noopPreflightUnits ?? 0; // deterministic script = 0 AI tokens
  const routerLiteUnits = params.routerLiteUnits ?? 4; // flash_lite preflight if triggered via AGY
  const actionableTriadUnits = params.actionableTriadUnits ?? 120;

  const legacyDailyUnits = legacyRunsPerDay * legacyHeavyUnitsPerRun;
  const githubActionsDrivenUnits = actionableEventsPerDay * actionableTriadUnits + (legacyRunsPerDay - actionableEventsPerDay) * noopPreflightUnits;
  const liteTriggerDrivenUnits = actionableEventsPerDay * actionableTriadUnits + (legacyRunsPerDay - actionableEventsPerDay) * routerLiteUnits;

  return {
    syntheticModelOnly: true,
    disclaimer: 'Synthetic scenario model only; not measured production telemetry.',
    legacyDailyUnits,
    githubActionsDrivenUnits,
    liteTriggerDrivenUnits,
    githubActionsReductionPct: Number((((legacyDailyUnits - githubActionsDrivenUnits) / legacyDailyUnits) * 100).toFixed(2)),
    liteTriggerReductionPct: Number((((legacyDailyUnits - liteTriggerDrivenUnits) / legacyDailyUnits) * 100).toFixed(2))
  };
}

function runGhJson(args) {
  const out = execFileSync('gh', args, { cwd: REPO_ROOT, encoding: 'utf8' });
  return JSON.parse(out);
}

function flattenPaginatedArray(pages) {
  if (!Array.isArray(pages)) return [];
  return pages.flat();
}

function flattenPaginatedCheckRuns(pages) {
  if (!Array.isArray(pages)) return [];
  return pages.flatMap(p => (Array.isArray(p?.check_runs) ? p.check_runs : []));
}

function runGhApiPaginatedArray(endpoint) {
  const pages = runGhJson(['api', '--paginate', '--slurp', endpoint]);
  return flattenPaginatedArray(pages);
}

function runGhApiPaginatedCheckRuns(endpoint) {
  const pages = runGhJson(['api', '--paginate', '--slurp', endpoint]);
  return flattenPaginatedCheckRuns(pages);
}

function parsePrCommentsSnapshot(comments, prNumber, headSha, authOptions = {}) {
  const trustedBotId = authOptions.trustedBotId ?? 199175422;
  const ownerId = authOptions.ownerId ?? 372746122;
  const trustedAuditorId = authOptions.trustedAuditorId;
  const requireQuad = authOptions.requireQuadAuditors === true;
  const authCtx = { ownerId, trustedAuditorId };
  const quadRoleToId = verifyReviewGate.QUAD_AUDITOR_ROLE_TO_IDENTITY || {
    scientific: 'zephyr-scientific-auditor',
    security: 'zephyr-security-auditor',
    product: 'zephyr-product-auditor'
  };
  const quadRequiredRoles = verifyReviewGate.QUAD_REQUIRED_ROLES || ['scientific', 'security', 'product'];

  const list = Array.isArray(comments) ? comments : [];
  let hasCodexLimit = false;
  let hasConflict = false;
  const auditorStatuses = new Set();
  const arbiterVerdicts = new Set();
  const quadCleanRoleToReportId = new Map();
  let quadArbiterMatched = false;
  let quadArbiterReportRefs = null;
  const seenReportIds = new Set();
  const seenVerdictIds = new Set();

  function validAttestation(type, comment) {
    if (type !== 'same_account_attestation' && type !== 'authenticated_external') return false;
    if (verifyReviewGate.isTrustedOwner(comment, ownerId) && type !== 'same_account_attestation') return false;
    return true;
  }

  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    const body = typeof c.body === 'string' ? c.body : '';

    if (verifyReviewGate.isTrustedBot(c, trustedBotId) && /codex usage limits/i.test(body)) {
      hasCodexLimit = true;
    }

    const isTrustedAuditor = verifyReviewGate.isTrustedAuditorComment(c, authCtx);
    const isPinned = (
      verifyReviewGate.isPinnedAuditor(c, authCtx) ||
      verifyReviewGate.isTrustedOwner(c, ownerId)
    );
    if (!isTrustedAuditor) continue;

    const auditMarkerCount = verifyReviewGate.countStandaloneMarkers(body, '<!-- ZEPHYR_AUDIT_REPORT_V1 -->');
    const verdictMarkerCount = verifyReviewGate.countStandaloneMarkers(body, '<!-- ZEPHYR_AI_VERDICT_V3 -->');
    if (auditMarkerCount === 0 && verdictMarkerCount === 0) continue;

    // Reject multi-marker, mixed-marker, or edited comments as conflicts
    if (
      auditMarkerCount > 1 ||
      verdictMarkerCount > 1 ||
      (auditMarkerCount > 0 && verdictMarkerCount > 0) ||
      verifyReviewGate.isEditedComment(c)
    ) {
      hasConflict = true;
      if (auditMarkerCount > 0) auditorStatuses.add('conflict');
      if (verdictMarkerCount > 0) arbiterVerdicts.add('conflict');
      continue;
    }

    if (auditMarkerCount === 1) {
      const rawJson = verifyReviewGate.extractMarkerJson(body, '<!-- ZEPHYR_AUDIT_REPORT_V1 -->');
      if (rawJson === null) {
        hasConflict = true;
        auditorStatuses.add('conflict');
        continue;
      }
      try {
        const r = JSON.parse(rawJson);
        if (!r || typeof r !== 'object' || Array.isArray(r)) {
          hasConflict = true;
          auditorStatuses.add('conflict');
          continue;
        }
        const rid = typeof r.reportId === 'string' ? r.reportId.trim() : '';
        const isReplay = Boolean(rid && seenReportIds.has(rid));
        if (rid) seenReportIds.add(rid);
        const validIdentity = requireQuad
          ? (typeof r.auditorRole === 'string' && Object.prototype.hasOwnProperty.call(quadRoleToId, r.auditorRole) && r.auditorIdentity === quadRoleToId[r.auditorRole])
          : (r.auditorIdentity === 'zephyr-adversarial-auditor');
        if (isReplay || !validIdentity) {
          hasConflict = true;
          auditorStatuses.add('conflict');
          continue;
        }
        if (r.prNumber === prNumber && r.reviewedHeadSha === headSha) {
          const hasBlocking = Array.isArray(r.findings) && r.findings.some(f => f && verifyReviewGate.isBlockingFindingSeverity(f.severity));
          const schemaValid = (
            r.schema === 'ZEPHYR_AUDIT_REPORT_V1' &&
            Boolean(rid) &&
            Array.isArray(r.findings) &&
            validAttestation(r.attestationType, c) &&
            !(r.status === 'clean' && hasBlocking)
          );
          if (r.status === 'findings_raised' || hasBlocking) {
            // Respect blocking reports from any trusted auditor (OWNER, pinned auditor, COLLABORATOR, MEMBER)
            auditorStatuses.add(r.status === 'clean' ? 'conflict' : 'findings_raised');
            if (r.status === 'clean') hasConflict = true;
          } else if (!schemaValid) {
            if (isPinned) {
              hasConflict = true;
              auditorStatuses.add('conflict');
            }
          } else if (isPinned) {
            if (requireQuad) {
              // SCI-PR55-002 / SEC-PR55-002: Only explicit status === 'clean' satisfies a quad role;
              // arbitrary non-'clean' statuses ('in_progress', 'pending', undefined) fail closed as conflict.
              if (r.status !== 'clean' || quadCleanRoleToReportId.has(r.auditorRole)) {
                hasConflict = true;
                auditorStatuses.add('conflict');
              } else {
                quadCleanRoleToReportId.set(r.auditorRole, rid);
              }
            } else {
              auditorStatuses.add(r.status || 'unknown');
            }
          }
        }
      } catch {
        hasConflict = true;
        auditorStatuses.add('conflict');
      }
    } else if (verdictMarkerCount === 1) {
      const rawJson = verifyReviewGate.extractMarkerJson(body, '<!-- ZEPHYR_AI_VERDICT_V3 -->');
      if (rawJson === null) {
        hasConflict = true;
        arbiterVerdicts.add('conflict');
        continue;
      }
      try {
        const v = JSON.parse(rawJson);
        if (!v || typeof v !== 'object' || Array.isArray(v)) {
          hasConflict = true;
          arbiterVerdicts.add('conflict');
          continue;
        }
        const vid = typeof v.verdictId === 'string' ? v.verdictId.trim() : '';
        const isReplay = Boolean(vid && seenVerdictIds.has(vid));
        if (vid) seenVerdictIds.add(vid);
        if (isReplay || v.reviewerIdentity !== 'zephyr-final-arbiter' || (v.builderIdentity && v.reviewerIdentity === v.builderIdentity)) {
          hasConflict = true;
          arbiterVerdicts.add('conflict');
          continue;
        }
        if (v.prNumber === prNumber && v.reviewedHeadSha === headSha) {
          const hasBlocking = Array.isArray(v.findings) && v.findings.some(f => f && verifyReviewGate.isBlockingFindingSeverity(f.severity));
          const provider = typeof v.modelProvider === 'string' ? v.modelProvider.trim() : '';
          const family = typeof v.modelFamily === 'string' ? v.modelFamily.trim() : '';
          const builderProvider = typeof v.builderModelProvider === 'string' ? v.builderModelProvider.trim() : '';
          const validIndependence = (
            (v.independenceLevel === 'same_provider_isolated_context') ||
            (v.independenceLevel === 'cross_provider_verified' &&
              v.attestationType === 'authenticated_external' &&
              Boolean(builderProvider) &&
              builderProvider !== provider)
          );
          let quadRefsValid = true;
          if (requireQuad) {
            if (!v.auditorReportIds || typeof v.auditorReportIds !== 'object' || Array.isArray(v.auditorReportIds)) {
              quadRefsValid = false;
            } else {
              const refSet = new Set();
              for (const role of quadRequiredRoles) {
                const ref = v.auditorReportIds[role];
                if (typeof ref !== 'string' || !ref.trim()) quadRefsValid = false;
                else refSet.add(ref.trim());
              }
              if (refSet.size !== quadRequiredRoles.length) quadRefsValid = false;
            }
          }
          const schemaValid = (
            v.protocolVersion === (requireQuad ? '3.5' : '3.4') &&
            Array.isArray(v.clearedFindingIds) &&
            v.clearedFindingIds.every(id => typeof id === 'string' || typeof id === 'number') &&
            (v.auditorReviewedHeadSha === undefined || v.auditorReviewedHeadSha === headSha) &&
            v.builderIdentity === 'zephyr-principal-builder' &&
            (requireQuad ? quadRefsValid : v.auditorIdentity === 'zephyr-adversarial-auditor') &&
            Boolean(provider) &&
            Boolean(family) &&
            validIndependence &&
            Boolean(vid) &&
            Array.isArray(v.findings) &&
            validAttestation(v.attestationType, c) &&
            !(v.verdict === 'VERIFIED' && hasBlocking)
          );
          if (v.verdict === 'CHANGES_REQUIRED' || hasBlocking) {
            arbiterVerdicts.add(v.verdict === 'VERIFIED' ? 'conflict' : 'CHANGES_REQUIRED');
            if (v.verdict === 'VERIFIED') hasConflict = true;
          } else if (!schemaValid) {
            if (isPinned) {
              hasConflict = true;
              arbiterVerdicts.add('conflict');
            }
          } else if (isPinned) {
            if (requireQuad) {
              if (quadArbiterReportRefs !== null) {
                hasConflict = true;
                arbiterVerdicts.add('conflict');
              } else {
                quadArbiterReportRefs = v.auditorReportIds;
                arbiterVerdicts.add(v.verdict || 'unknown');
              }
            } else {
              arbiterVerdicts.add(v.verdict || 'unknown');
            }
          }
        }
      } catch {
        hasConflict = true;
        arbiterVerdicts.add('conflict');
      }
    }
  }

  if (requireQuad && !auditorStatuses.has('conflict') && !auditorStatuses.has('findings_raised')) {
    if (quadRequiredRoles.every(role => quadCleanRoleToReportId.has(role))) {
      auditorStatuses.add('clean');
      if (quadArbiterReportRefs) {
        quadArbiterMatched = quadRequiredRoles.every(
          role => quadArbiterReportRefs[role].trim() === quadCleanRoleToReportId.get(role)
        );
        if (!quadArbiterMatched) {
          hasConflict = true;
          arbiterVerdicts.add('conflict');
        }
      }
    }
  }

  let auditorStatus = 'none';
  if (auditorStatuses.has('conflict') || auditorStatuses.size > 1) {
    auditorStatus = 'conflict';
    hasConflict = true;
  } else if (auditorStatuses.size === 1) {
    auditorStatus = [...auditorStatuses][0];
  }

  let arbiterVerdict = 'none';
  if (arbiterVerdicts.has('conflict') || arbiterVerdicts.size > 1) {
    arbiterVerdict = 'conflict';
    hasConflict = true;
  } else if (arbiterVerdicts.size === 1) {
    arbiterVerdict = [...arbiterVerdicts][0];
  }

  return { hasCodexLimit, auditorStatus, arbiterVerdict, hasConflict };
}

function extractCiState(checks, requiredChecks = REQUIRED_CI_CHECKS) {
  const list = Array.isArray(checks) ? checks : [];
  const requiredSet = new Set(Array.isArray(requiredChecks) ? requiredChecks.map(n => String(n).trim()) : []);
  // AUD-PR34-006: Any skipped required check immediately fails CI state.
  for (const c of list) {
    const name = String(c?.context || c?.name || '').trim();
    if (name && requiredSet.has(name) && String(c?.conclusion || '').toUpperCase() === 'SKIPPED') {
      return 'failed';
    }
  }
  const nonSkipped = list.filter(c => {
    const context = c?.context || c?.name || '';
    if (context === 'zephyr-review-gate') return false;
    return String(c?.conclusion || '').toUpperCase() !== 'SKIPPED';
  });
  if (nonSkipped.length === 0) return 'pending';
  const anyPending = nonSkipped.some(c => {
    const status = String(c?.status || '').toUpperCase();
    if (c?.__typename === 'StatusContext' || (!status && c?.state)) {
      return String(c?.state || '').toUpperCase() === 'PENDING';
    }
    return status !== 'COMPLETED';
  });
  if (anyPending) return 'pending';
  const anyNotSuccess = nonSkipped.some(c => {
    if (c?.__typename === 'StatusContext' || (!c?.status && c?.state)) {
      return String(c?.state || '').toUpperCase() !== 'SUCCESS';
    }
    return String(c?.conclusion || '').toUpperCase() !== 'SUCCESS';
  });
  if (anyNotSuccess) return 'failed';
  if (requiredSet.size > 0) {
    const presentSuccessNames = new Set(nonSkipped.map(c => String(c?.context || c?.name || '').trim()).filter(Boolean));
    for (const req of requiredSet) {
      if (!presentSuccessNames.has(req)) {
        return 'pending';
      }
    }
  }
  return 'passed';
}

function applyPlanStateUpdate(state, plan, options = {}) {
  if (plan.action === 'NOOP') {
    state.metrics.noopPollsSkipped += 1;
    state.lastStateDigest = plan.digest;
  } else if (plan.invokeAi && options.heartbeat !== true) {
    state.metrics.aiInvocationsTriggered += 1;
  }
  return state;
}

const MAX_EXECUTION_LOG_ENTRIES = 30;

function recordExecutionLog(state, { owner = null, snapshot = {}, plan = {}, heartbeat = false, timestamp = new Date().toISOString() } = {}) {
  state.mainSha = snapshot.mainSha || null;
  state.updatedAt = timestamp;
  state.openPrSummary = (Array.isArray(snapshot.openPrs) ? snapshot.openPrs : []).map(p => ({
    number: p.number,
    headSha: p.headSha || p.headRefOid || null,
    ciState: p.ciState || 'unknown',
    auditorStatus: p.auditorStatus || 'none',
    arbiterVerdict: p.arbiterVerdict || 'none'
  }));
  const log = Array.isArray(state.executionLog) ? state.executionLog : [];
  log.push({
    timestamp,
    owner: owner || null,
    heartbeat: heartbeat === true,
    mainSha: snapshot.mainSha || null,
    mainCiState: snapshot.mainCiState || 'unknown',
    action: plan.action || null,
    stage: plan.remediationStage?.stage ?? null,
    prNumber: plan.prNumber ?? null,
    taskId: plan.taskId ?? null,
    digest: plan.digest ?? null
  });
  state.executionLog = log.length > MAX_EXECUTION_LOG_ENTRIES
    ? log.slice(-MAX_EXECUTION_LOG_ENTRIES)
    : log;
  return state;
}

function selectNextEligibleTask({ dag, ledger, openPrs = [], containmentActive = false, phase5Authorized = false } = {}) {
  if (containmentActive) return null;
  const tasks = Array.isArray(dag?.tasks) ? dag.tasks : [];
  const rounds = Array.isArray(ledger?.rounds) ? ledger.rounds : [];

  const completedIds = new Set(tasks.filter(t => t && t.status === 'completed').map(t => t.id));
  for (const r of rounds) {
    if (r && r.taskId && typeof r.mergeCommit === 'string' && r.mergeCommit.trim()) {
      completedIds.add(r.taskId);
    }
  }

  const prList = Array.isArray(openPrs) ? openPrs : [];
  const openProducts = new Set(
    prList
      .map(p => {
        const m = String(p?.headRefName || '').match(/round-\d+-([a-z]+)-/);
        return m ? m[1] : null;
      })
      .filter(Boolean)
  );
  const openTaskIds = new Set();
  for (const t of tasks) {
    if (!t || !t.id) continue;
    const idLower = String(t.id).toLowerCase();
    for (const p of prList) {
      const branchLower = String(p?.headRefName || '').toLowerCase();
      const titleLower = String(p?.title || '').toLowerCase();
      if (branchLower.includes(idLower) || titleLower.includes(idLower)) {
        openTaskIds.add(t.id);
      }
    }
  }

  const pendingCore = tasks.filter(t => t && t.phase <= 4 && !completedIds.has(t.id));
  if (pendingCore.length > 0) {
    const eligibleCore = pendingCore
      .filter(t => (t.dependsOn || []).every(d => completedIds.has(d)))
      .filter(t => !openProducts.has(t.product) && !openTaskIds.has(t.id))
      .sort((a, b) => {
        if (a.phase !== b.phase) return a.phase - b.phase;
        const rotA = ledger?.rotation?.[a.product] ?? 0;
        const rotB = ledger?.rotation?.[b.product] ?? 0;
        return rotA - rotB;
      });
    return eligibleCore[0] || null;
  }

  if (phase5Authorized === true) {
    const eligiblePhase5 = tasks
      .filter(t => t && t.phase === 5 && !completedIds.has(t.id))
      .filter(t => (t.dependsOn || []).every(d => completedIds.has(d)))
      .filter(t => !openTaskIds.has(t.id));
    return eligiblePhase5[0] || null;
  }

  return null;
}

function fetchLiveSnapshot() {
  const mainSha = execFileSync('git', ['rev-parse', 'origin/main'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
  let mainCiState = 'unknown';
  try {
    const mainChecks = runGhApiPaginatedCheckRuns(`repos/Z3PHYR-LABS/ZEPHYR-LABS/commits/${mainSha}/check-runs`);
    mainCiState = mainChecks.length > 0 ? extractCiState(mainChecks, []) : 'unknown';
  } catch {
    mainCiState = 'unknown';
  }
  const rawPrs = runGhJson([
    'pr', 'list', '--state', 'open', '--limit', '100',
    '--json', 'number,title,headRefName,headRefOid,baseRefName,createdAt,isDraft,statusCheckRollup'
  ]);

  const auditProgram = loadAuditProgramRegister(REPO_ROOT);

  let codexLimitDetected = false;
  const openPrs = rawPrs.map(pr => {
    const ciState = extractCiState(pr.statusCheckRollup, REQUIRED_CI_CHECKS);
    const prRequiresQuad = Boolean(auditProgram && auditProgram.active === true && pr.number >= (verifyReviewGate.QUAD_MIN_PR_NUMBER || 56));

    const comments = runGhApiPaginatedArray(`repos/Z3PHYR-LABS/ZEPHYR-LABS/issues/${pr.number}/comments`);
    const parsed = parsePrCommentsSnapshot(comments, pr.number, pr.headRefOid, {
      trustedBotId: 199175422,
      ownerId: 372746122,
      requireQuadAuditors: prRequiresQuad
    });
    if (parsed.hasCodexLimit) codexLimitDetected = true;

    return {
      number: pr.number,
      title: pr.title,
      headRefName: pr.headRefName,
      headSha: pr.headRefOid,
      baseRefName: pr.baseRefName || null,
      isDraft: pr.isDraft,
      ciState,
      codexQuotaExhausted: parsed.hasCodexLimit,
      auditorStatus: parsed.auditorStatus,
      arbiterVerdict: parsed.arbiterVerdict,
      hasConflict: parsed.hasConflict
    };
  });

  // Check HD-06 remediation containment and Phase 5 authorization before selecting milestones
  let containmentActive = false;
  let phase5Authorized = false;
  let nextRemediationStage = null;
  const regPath = path.join(REPO_ROOT, 'docs/engineering/REMEDIATION_REGISTER_HD06.json');
  if (fs.existsSync(regPath)) {
    const reg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
    containmentActive = reg.containmentActive === true;
    const openIssues = Array.isArray(reg.issues)
      ? reg.issues.filter(i => i && i.status !== 'CLOSED' && i.status !== 'VERIFIED_CLOSED')
      : [];
    phase5Authorized = reg.phase5Authorized === true && !containmentActive && openIssues.length === 0;
    if (containmentActive && openIssues.length > 0) {
      const minStage = Math.min(...openIssues.map(i => Number(i.stage) || 99));
      const stageIssues = openIssues.filter(i => (Number(i.stage) || 99) === minStage);
      nextRemediationStage = {
        stage: minStage,
        openCount: stageIssues.length,
        issueIds: stageIssues.map(i => i.id)
      };
    }
  }

  // Determine next eligible core or authorized Phase 5 task from ROADMAP_DAG.json
  const dag = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/ROADMAP_DAG.json'), 'utf8'));
  const ledger = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/LEDGER.json'), 'utf8'));
  const nextEligibleTask = selectNextEligibleTask({
    dag,
    ledger,
    openPrs,
    containmentActive,
    phase5Authorized
  });

  return {
    mainSha,
    mainCiState,
    containmentActive,
    phase5Authorized,
    nextRemediationStage,
    auditProgram,
    openPrs,
    codexLimitDetected,
    nextEligibleTask
  };
}

const REQUIRED_CI_CHECKS = [
  'core',
  'accounting',
  'browser',
  'unit',
  'monitor',
  'windows (foundry)',
  'windows (dimension)',
  'windows (reality)'
];
const TRUSTED_CI_APP_ID = 15368;

function checkGateForPr(prNumber, options = {}) {
  const apiFn = typeof options.apiFn === 'function' ? options.apiFn : runGhJson;
  const requiredCiChecks = Array.isArray(options.requiredCiChecks) ? options.requiredCiChecks : REQUIRED_CI_CHECKS;
  const requiredSet = new Set(requiredCiChecks.map(n => String(n).trim()));
  const trustedCiAppId = options.trustedCiAppId !== undefined ? options.trustedCiAppId : TRUSTED_CI_APP_ID;

  const pr = apiFn(['pr', 'view', String(prNumber), '--json', 'number,title,headRefName,headRefOid,baseRefName,state,isDraft']);
  const headSha = pr.headRefOid;
  const comments = flattenPaginatedArray(apiFn(['api', '--paginate', '--slurp', `repos/Z3PHYR-LABS/ZEPHYR-LABS/issues/${prNumber}/comments`]));
  const reviews = flattenPaginatedArray(apiFn(['api', '--paginate', '--slurp', `repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNumber}/reviews`]));
  const reviewComments = flattenPaginatedArray(apiFn(['api', '--paginate', '--slurp', `repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNumber}/comments`]));
  const checkRuns = flattenPaginatedCheckRuns(apiFn(['api', '--paginate', '--slurp', `repos/Z3PHYR-LABS/ZEPHYR-LABS/commits/${headSha}/check-runs`]));
  const combinedStatus = apiFn(['api', `repos/Z3PHYR-LABS/ZEPHYR-LABS/commits/${headSha}/status`]);
  const statusesValid = Boolean(
    combinedStatus &&
    Array.isArray(combinedStatus.statuses) &&
    combinedStatus.statuses.every(s => s && typeof s === 'object' && typeof s.context === 'string' && s.context.trim() && typeof s.state === 'string')
  );
  const commitStatuses = statusesValid
    ? combinedStatus.statuses.filter(s => s.context !== 'zephyr-review-gate')
    : [];

  // True live-head recheck AFTER collecting all comments, reviews, check-runs, and statuses
  const livePr = apiFn(['pr', 'view', String(prNumber), '--json', 'number,title,headRefName,headRefOid,baseRefName,state,isDraft']);
  const currentHeadSha = livePr.headRefOid;
  // AUD-PR34-009: Never fall back to stale pr.baseRefName; require live baseRefName === 'main'.
  const baseRefName = livePr.baseRefName || null;

  // Never strip skipped required checks; non-required skipped checks are ignored.
  const relevantChecks = checkRuns.filter(c => {
    const isSkipped = String(c?.conclusion || '').toLowerCase() === 'skipped';
    return !isSkipped || requiredSet.has(String(c?.name || '').trim());
  });
  const ciChecks = relevantChecks.map(c => ({
    name: c.name,
    head_sha: c.head_sha,
    status: c.status,
    conclusion: c.conclusion,
    app: c.app ? { id: c.app.id } : null
  }));
  const allChecksSuccess = ciChecks.length > 0 && ciChecks.every(
    c => String(c.status || '').toLowerCase() === 'completed' && String(c.conclusion || '').toLowerCase() === 'success'
  );
  const allStatusesSuccess = statusesValid && commitStatuses.every(s => String(s.state || '').toLowerCase() === 'success');
  const ciPassed = allChecksSuccess && allStatusesSuccess;

  const requireQuadAuditors = options.requireQuadAuditors !== undefined
    ? options.requireQuadAuditors === true
    : verifyReviewGate.shouldRequireQuadAuditors({
        prNumber: Number(prNumber),
        auditProgramRegisterPath: options.auditProgramRegisterPath
      });

  const payload = {
    prNumber: Number(prNumber),
    headSha,
    prHeadSha: headSha,
    currentHeadSha,
    baseRefName,
    requireBaseMain: true,
    ciPassed,
    ciHeadSha: headSha,
    trustedCiAppId,
    requiredCiChecks,
    ciChecks,
    commitStatuses: statusesValid ? commitStatuses : [null],
    trustedBotId: 199175422,
    ownerId: 372746122,
    allowSameAccountAttestation: false,
    allowTriadArbiterAttestation: options.allowTriadArbiterAttestation === true,
    requireQuadAuditors,
    comments,
    reviews,
    reviewComments
  };

  const passed = statusesValid && verifyReviewGate(payload);
  return {
    prNumber: Number(prNumber),
    prState: livePr.state || pr.state || 'UNKNOWN',
    title: livePr.title || pr.title || '',
    headRefName: livePr.headRefName || pr.headRefName || '',
    baseRefName,
    isDraft: Boolean(livePr.isDraft ?? pr.isDraft),
    headSha,
    currentHeadSha,
    ciPassed,
    requireQuadAuditors,
    checkCount: ciChecks.length,
    statusCount: commitStatuses.length,
    requiredCiChecks: payload.requiredCiChecks,
    gatePassed: passed
  };
}

/**
 * Deterministic gated merge executor (HD-2026-12-25-05, HD-2026-12-26-02).
 * Refuses to execute gh pr merge unless PR is OPEN & non-draft and verify-review-gate.cjs passes
 * on exact live headSha with all required CI checks completed/success and all required separate auditor artifacts.
 */
function executeGatedMerge(prNumber, options = {}) {
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    return { merged: false, blocked: true, reason: 'INVALID_PR_NUMBER' };
  }
  const gateCheckFn = typeof options.gateCheckFn === 'function' ? options.gateCheckFn : checkGateForPr;
  const mergeExecFn = typeof options.mergeExecFn === 'function'
    ? options.mergeExecFn
    : (num, sha) => execFileSync(
        'gh',
        ['pr', 'merge', String(num), '--squash', '--delete-branch', '--match-head-commit', sha],
        { cwd: REPO_ROOT, encoding: 'utf8' }
      );

  const gateCheckOptions = {
    allowTriadArbiterAttestation: options.allowTriadArbiterAttestation === true,
    requiredCiChecks: options.requiredCiChecks
  };
  if (options.requireQuadAuditors !== undefined) {
    gateCheckOptions.requireQuadAuditors = options.requireQuadAuditors === true;
  }
  const gateResult = gateCheckFn(prNumber, gateCheckOptions);

  if (
    !gateResult ||
    gateResult.prState !== 'OPEN' ||
    (gateResult.baseRefName !== undefined && gateResult.baseRefName !== 'main') ||
    gateResult.isDraft === true ||
    gateResult.gatePassed !== true ||
    gateResult.ciPassed !== true ||
    !gateResult.headSha ||
    gateResult.headSha !== gateResult.currentHeadSha
  ) {
    return {
      merged: false,
      blocked: true,
      reason: 'REVIEW_GATE_FAILED',
      gateResult
    };
  }

  let containmentActive = false;
  if (options.containmentActive !== undefined) {
    containmentActive = options.containmentActive === true;
  } else {
    const regPath = path.join(REPO_ROOT, 'docs/engineering/REMEDIATION_REGISTER_HD06.json');
    if (fs.existsSync(regPath)) {
      const reg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
      containmentActive = reg.containmentActive === true;
    }
  }
  if (containmentActive && !isRemediationOrGovernancePr(gateResult)) {
    return {
      merged: false,
      blocked: true,
      reason: 'CONTAINMENT_ACTIVE_FEATURE_PR_PAUSED',
      gateResult
    };
  }

  if (options.dryRun === true) {
    return {
      merged: false,
      blocked: false,
      dryRun: true,
      wouldMerge: true,
      gateResult
    };
  }

  const mergeOutput = mergeExecFn(prNumber, gateResult.currentHeadSha);
  return {
    merged: true,
    blocked: false,
    gateResult,
    mergeOutput: typeof mergeOutput === 'string' ? mergeOutput.trim() : mergeOutput
  };
}

function syncCoordinationState(state, snapshot, options = {}) {
  const next = JSON.parse(JSON.stringify(state));
  next.mainSha = snapshot.mainSha || null;
  next.providers.codex.quotaExhausted = resolveCodexQuotaExhausted(
    state.providers?.codex,
    snapshot.codexLimitDetected,
    options.nowMs
  );
  next.openPrSummary = (Array.isArray(snapshot.openPrs) ? snapshot.openPrs : []).map(p => ({
    number: p.number,
    headSha: p.headSha,
    ciState: p.ciState,
    auditorStatus: p.auditorStatus,
    arbiterVerdict: p.arbiterVerdict
  }));
  for (const pr of snapshot.openPrs || []) {
    if (pr.auditorStatus === 'clean' && pr.arbiterVerdict === 'VERIFIED' && pr.hasConflict !== true) {
      next.auditedShas[pr.number] = pr.headSha;
    }
  }
  // Only persist lastStateDigest when no actionable work remains (prevents NOOP deadlock per AUD-PR30-008 / ARB-PR32-P1-01)
  // SYS-015: Fail-closed default allowTriadArbiterAttestation = false unless explicitly opted in.
  const previewState = { ...next, lastStateDigest: null };
  const previewPlan = planNextAction(snapshot, previewState, {
    allowTriadArbiterAttestation: options.allowTriadArbiterAttestation === true
  });
  next.lastStateDigest = previewPlan.action === 'NOOP' ? previewPlan.digest : null;
  return next;
}

function main() {
  const cmd = process.argv[2] || 'plan';
  const args = process.argv.slice(3);
  const allowTriad = args.includes('--allow-triad');
  const requireQuad = args.includes('--require-quad') ? true : undefined;
  const force = args.includes('--force');
  const dryRun = args.includes('--dry-run');
  const localOnly = args.includes('--local-only');
  const heartbeat = args.includes('--heartbeat');

  if (cmd === 'quota-report') {
    console.log(JSON.stringify(estimateQuotaSavings(), null, 2));
    return;
  }

  if (cmd === 'check-gate') {
    const prIdx = args.indexOf('--pr');
    const prNum = prIdx >= 0 ? Number(args[prIdx + 1]) : NaN;
    if (!Number.isInteger(prNum) || prNum <= 0) {
      console.error('Usage: node scripts/orchestrator.cjs check-gate --pr <number> [--allow-triad] [--require-quad]');
      process.exitCode = 1;
      return;
    }
    const result = checkGateForPr(prNum, { allowTriadArbiterAttestation: allowTriad, requireQuadAuditors: requireQuad });
    console.log(JSON.stringify(result, null, 2));
    if (!result.gatePassed) process.exitCode = 1;
    return;
  }

  if (cmd === 'merge') {
    const prIdx = args.indexOf('--pr');
    const prNum = prIdx >= 0 ? Number(args[prIdx + 1]) : NaN;
    if (!Number.isInteger(prNum) || prNum <= 0) {
      console.error('Usage: node scripts/orchestrator.cjs merge --pr <number> [--allow-triad] [--require-quad] [--dry-run]');
      process.exitCode = 1;
      return;
    }
    const result = executeGatedMerge(prNum, {
      allowTriadArbiterAttestation: allowTriad,
      requireQuadAuditors: requireQuad,
      dryRun
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.blocked) process.exitCode = 1;
    return;
  }

  if (cmd === 'sync-state') {
    if (!localOnly) {
      const owner = `sync:${process.pid}:${crypto.randomBytes(4).toString('hex')}`;
      const distLock = acquireDistributedLock({
        repoDir: REPO_ROOT,
        remote: 'origin',
        branch: DEFAULT_STATE_BRANCH,
        owner
      });
      if (!distLock.acquired) {
        console.log(JSON.stringify({ cmd, synced: false, blocked: true, reason: distLock.reason, error: distLock.error || null }, null, 2));
        process.exitCode = 1;
        return;
      }
      const base = createInitialState();
      const localBaseline = loadState(DEFAULT_STATE_FILE);
      const seeded = distLock.state
        ? {
            ...base,
            ...localBaseline,
            ...distLock.state,
            providers: { ...base.providers, ...(localBaseline.providers || {}), ...(distLock.state.providers || {}) },
            auditedShas: distLock.state.auditedShas || localBaseline.auditedShas || {},
            activeRounds: distLock.state.activeRounds || localBaseline.activeRounds || {},
            handoffs: Array.isArray(distLock.state.handoffs) ? distLock.state.handoffs : (Array.isArray(localBaseline.handoffs) ? localBaseline.handoffs : []),
            executionLog: Array.isArray(distLock.state.executionLog) ? distLock.state.executionLog : (Array.isArray(localBaseline.executionLog) ? localBaseline.executionLog : []),
            metrics: { ...base.metrics, ...(localBaseline.metrics || {}), ...(distLock.state.metrics || {}) }
          }
        : localBaseline;
      let updated = seeded;
      let syncSucceeded = false;
      try {
        const snapshot = fetchLiveSnapshot();
        updated = syncCoordinationState(seeded, snapshot, { allowTriadArbiterAttestation: allowTriad });
        saveState(updated, DEFAULT_STATE_FILE);
        syncSucceeded = true;
      } finally {
        const rel = releaseDistributedLock({
          repoDir: REPO_ROOT,
          remote: 'origin',
          branch: DEFAULT_STATE_BRANCH,
          owner,
          state: updated
        });
        if (!rel.released) {
          console.log(JSON.stringify({ cmd, synced: false, error: rel.reason || rel.error || 'RELEASE_FAILED' }, null, 2));
          process.exitCode = 1;
          return;
        }
        if (syncSucceeded) {
          console.log(JSON.stringify({ cmd, synced: true, updatedAt: updated.updatedAt, mainSha: updated.mainSha, openPrCount: (updated.openPrSummary || []).length, remoteSync: rel }, null, 2));
        }
      }
      return;
    }

    const state = loadState(DEFAULT_STATE_FILE);
    const snapshot = fetchLiveSnapshot();
    const updated = saveState(
      syncCoordinationState(state, snapshot, { allowTriadArbiterAttestation: allowTriad }),
      DEFAULT_STATE_FILE
    );
    console.log(JSON.stringify({ cmd, synced: true, updatedAt: updated.updatedAt, mainSha: updated.mainSha, openPrCount: (updated.openPrSummary || []).length, remoteSync: { skipped: true } }, null, 2));
    return;
  }

  if (cmd === 'status') {
    // Strictly read-only: never mutates ORCHESTRATION_STATE.json, runtime-state.json, or zephyr-state
    let state = null;
    if (!localOnly) {
      const remoteSnap = loadRemoteStateBranch({ repoDir: REPO_ROOT, remote: 'origin', branch: DEFAULT_STATE_BRANCH });
      if (remoteSnap.corrupt) {
        console.error(`Remote ${DEFAULT_STATE_BRANCH} corrupt: ${remoteSnap.error}`);
        process.exitCode = 1;
        return;
      }
      if (remoteSnap.exists && remoteSnap.state) {
        const base = createInitialState();
        state = {
          ...base,
          ...remoteSnap.state,
          providers: { ...base.providers, ...(remoteSnap.state.providers || {}) },
          auditedShas: remoteSnap.state.auditedShas || {},
          activeRounds: remoteSnap.state.activeRounds || {},
          handoffs: Array.isArray(remoteSnap.state.handoffs) ? remoteSnap.state.handoffs : [],
          executionLog: Array.isArray(remoteSnap.state.executionLog) ? remoteSnap.state.executionLog : [],
          metrics: { ...base.metrics, ...(remoteSnap.state.metrics || {}) }
        };
      }
    }
    if (!state) state = loadRuntimeState();
    const snapshot = fetchLiveSnapshot();
    const previewState = JSON.parse(JSON.stringify(state));
    previewState.providers.codex.quotaExhausted = resolveCodexQuotaExhausted(
      previewState.providers?.codex,
      snapshot.codexLimitDetected
    );
    const plan = planNextAction(snapshot, previewState, {
      allowTriadArbiterAttestation: allowTriad,
      force
    });
    console.log(JSON.stringify({ cmd, readOnly: true, snapshot, plan, metrics: state.metrics }, null, 2));
    return;
  }

  if (cmd === 'plan') {
    if (!localOnly) {
      const owner = `vm:${process.pid}:${crypto.randomBytes(4).toString('hex')}`;
      const distLock = acquireDistributedLock({
        repoDir: REPO_ROOT,
        remote: 'origin',
        branch: DEFAULT_STATE_BRANCH,
        owner
      });
      if (!distLock.acquired) {
        if (distLock.reason === 'STATE_CORRUPT') {
          console.log(JSON.stringify({
            cmd,
            plan: {
              action: 'HALT_STATE_CORRUPT',
              invokeAi: false,
              recommendedTier: null,
              reason: 'STATE_CORRUPT',
              error: distLock.error || null
            },
            lock: distLock
          }, null, 2));
          process.exitCode = 1;
          return;
        }
        console.log(JSON.stringify({
          cmd,
          plan: {
            action: 'DUPLICATE_BLOCKED',
            invokeAi: false,
            recommendedTier: null,
            reason: distLock.reason || 'Distributed lease held on zephyr-state.'
          },
          lock: distLock
        }, null, 2));
        return;
      }
      const base = createInitialState();
      const seeded = distLock.state
        ? {
            ...base,
            ...distLock.state,
            providers: { ...base.providers, ...(distLock.state.providers || {}) },
            auditedShas: distLock.state.auditedShas || {},
            activeRounds: distLock.state.activeRounds || {},
            handoffs: Array.isArray(distLock.state.handoffs) ? distLock.state.handoffs : [],
            executionLog: Array.isArray(distLock.state.executionLog) ? distLock.state.executionLog : [],
            metrics: { ...base.metrics, ...(distLock.state.metrics || {}) }
          }
        : loadRuntimeState();
      let state = seeded;
      try {
        const snapshot = fetchLiveSnapshot();
        state.providers.codex.quotaExhausted = resolveCodexQuotaExhausted(
          state.providers?.codex,
          snapshot.codexLimitDetected
        );
        state.metrics.totalPolls += 1;

        const plan = planNextAction(snapshot, state, {
          allowTriadArbiterAttestation: allowTriad,
          force
        });

        applyPlanStateUpdate(state, plan, { heartbeat });
        recordExecutionLog(state, { owner, snapshot, plan, heartbeat });
        saveState(state, DEFAULT_RUNTIME_STATE_FILE);

        console.log(JSON.stringify({ cmd, heartbeat, stateBackend: DEFAULT_STATE_BRANCH, snapshot, plan, metrics: state.metrics }, null, 2));
      } finally {
        const rel = releaseDistributedLock({
          repoDir: REPO_ROOT,
          remote: 'origin',
          branch: DEFAULT_STATE_BRANCH,
          owner,
          state
        });
        if (!rel.released) {
          console.error(`Failed to release distributed lock on ${DEFAULT_STATE_BRANCH}: ${rel.reason || rel.error}`);
          process.exitCode = 1;
        }
      }
      return;
    }

    const lock = acquireRunLock();
    if (!lock.acquired) {
      console.log(JSON.stringify({
        cmd,
        plan: {
          action: 'DUPLICATE_BLOCKED',
          invokeAi: false,
          recommendedTier: null,
          reason: 'Run lock held by another active orchestration invocation.'
        },
        lock
      }, null, 2));
      return;
    }
    try {
      // SYS-014: Runtime state lives in gitignored .zephyr-cache/runtime-state.json so `plan` never dirties main.
      const state = loadRuntimeState();
      const snapshot = fetchLiveSnapshot();
      state.providers.codex.quotaExhausted = resolveCodexQuotaExhausted(
        state.providers?.codex,
        snapshot.codexLimitDetected
      );
      state.metrics.totalPolls += 1;

      const plan = planNextAction(snapshot, state, {
        allowTriadArbiterAttestation: allowTriad,
        force
      });

      applyPlanStateUpdate(state, plan, { heartbeat });
      recordExecutionLog(state, { owner: lock.holder.owner, snapshot, plan, heartbeat });
      saveState(state, DEFAULT_RUNTIME_STATE_FILE);

      console.log(JSON.stringify({ cmd, heartbeat, stateBackend: 'local-only', snapshot, plan, metrics: state.metrics }, null, 2));
    } finally {
      releaseRunLock(DEFAULT_LOCK_FILE, lock.holder.owner);
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exitCode = 1;
}

module.exports = {
  ENGINEERING_CYCLE_STEPS,
  DEFAULT_PROVIDER_REGISTRY,
  DEFAULT_RUNTIME_STATE_FILE,
  DEFAULT_STATE_BRANCH,
  REQUIRED_CI_CHECKS,
  TRUSTED_CI_APP_ID,
  createInitialState,
  loadState,
  loadRuntimeState,
  saveState,
  resolveCodexQuotaExhausted,
  acquireRunLock,
  releaseRunLock,
  loadRemoteStateBranch,
  syncRemoteStateBranch,
  acquireDistributedLock,
  releaseDistributedLock,
  computeStateDigest,
  loadAuditProgramRegister,
  isRemediationOrGovernancePr,
  evaluateProviderFailover,
  recordHandoff,
  resumeRoundState,
  planNextAction,
  estimateQuotaSavings,
  flattenPaginatedArray,
  flattenPaginatedCheckRuns,
  parsePrCommentsSnapshot,
  extractCiState,
  applyPlanStateUpdate,
  recordExecutionLog,
  checkGateForPr,
  executeGatedMerge,
  syncCoordinationState,
  selectNextEligibleTask
};

if (require.main === module) {
  main();
}
