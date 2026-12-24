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
const DEFAULT_LOCK_FILE = path.join(DEFAULT_CACHE_DIR, 'orchestrator.lock');

const ENGINEERING_CYCLE_STEPS = [
  '1_select_milestone',
  '2_builder_implement',
  '3_automated_ci',
  '4_auditor_challenge',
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
      metrics: { ...base.metrics, ...(parsed.metrics || {}) }
    };
  } catch {
    return createInitialState();
  }
}

function saveState(state, stateFile = DEFAULT_STATE_FILE) {
  ensureDir(path.dirname(stateFile));
  const next = { ...state, updatedAt: new Date().toISOString() };
  fs.writeFileSync(stateFile, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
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
      const age = nowMs - (existing.acquiredAtMs || 0);
      if (age >= 0 && age < ttlMs) {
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

  const payload = { owner, acquiredAtMs: nowMs, acquiredAt: new Date(nowMs).toISOString() };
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

/**
 * Deterministic digest of repository + open PR + CI + review state.
 * Used for zero-token NOOP fast exit when nothing has changed.
 */
function computeStateDigest(snapshot) {
  const normalized = {
    mainSha: snapshot.mainSha || '',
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
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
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
    remediationCycles: 0,
    startedAt: entry.recordedAt
  };

  if (round.headSha !== headSha) {
    round.headSha = headSha;
  }
  if (!round.completedSteps.includes(stage)) {
    round.completedSteps.push(stage);
  }
  const idx = ENGINEERING_CYCLE_STEPS.indexOf(stage);
  round.currentStep = ENGINEERING_CYCLE_STEPS[Math.min(idx + 1, ENGINEERING_CYCLE_STEPS.length - 1)];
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
      staleReset: false
    };
  }
  if (saved.headSha !== liveHeadSha) {
    // Head SHA changed: invalidate stale audit/arbiter progress
    const retained = saved.completedSteps.filter(s => s === '1_select_milestone' || s === '2_builder_implement');
    saved.headSha = liveHeadSha;
    saved.completedSteps = retained;
    saved.currentStep = '3_automated_ci';
    return {
      resumed: true,
      prNumber,
      headSha: liveHeadSha,
      nextStep: '3_automated_ci',
      staleReset: true
    };
  }
  return {
    resumed: true,
    prNumber,
    headSha: liveHeadSha,
    nextStep: saved.currentStep,
    completedSteps: [...saved.completedSteps],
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

  // 2. Check for interrupted active round first
  const openPrs = Array.isArray(snapshot.openPrs) ? snapshot.openPrs : [];
  for (const pr of openPrs) {
    const sha = pr.headSha || pr.headRefOid;
    const saved = state.activeRounds[`pr-${pr.number}`];
    if (saved && saved.currentStep !== '11_prepare_next_round') {
      const resumed = resumeRoundState(state, pr.number, sha);
      if (resumed.nextStep === '4_auditor_challenge' || resumed.nextStep === '6_auditor_reverify') {
        if (state.auditedShas[pr.number] === sha && resumed.nextStep === '4_auditor_challenge') {
          continue; // Already audited exact SHA
        }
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

  // 4. Prioritize failing CI, Agent B findings_raised, or Agent C CHANGES_REQUIRED PRs
  for (const pr of openPrs) {
    const sha = pr.headSha || pr.headRefOid;
    if (pr.ciState === 'failed' || pr.auditorStatus === 'findings_raised' || pr.arbiterVerdict === 'CHANGES_REQUIRED') {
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

  // 6. Select next unblocked core milestone if capacity (< 4 open PRs) and no open PR for that product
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
  const authCtx = { ownerId, trustedAuditorId };

  const list = Array.isArray(comments) ? comments : [];
  let hasCodexLimit = false;
  let auditorStatus = 'none';
  let arbiterVerdict = 'none';

  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    const body = typeof c.body === 'string' ? c.body : '';

    if (verifyReviewGate.isTrustedBot(c, trustedBotId) && /codex usage limits/i.test(body)) {
      hasCodexLimit = true;
    }

    const isAuthorizedAuditor = (
      verifyReviewGate.isPinnedAuditor(c, authCtx) ||
      verifyReviewGate.isTrustedOwner(c, ownerId)
    );
    if (!isAuthorizedAuditor) continue;

    const auditMarkerCount = (body.match(/<!-- ZEPHYR_AUDIT_REPORT_V1 -->/g) || []).length;
    const verdictMarkerCount = (body.match(/<!-- ZEPHYR_AI_VERDICT_V3 -->/g) || []).length;
    if (auditMarkerCount === 0 && verdictMarkerCount === 0) continue;

    // Reject multi-marker or mixed-marker comments
    if (auditMarkerCount > 1 || verdictMarkerCount > 1 || (auditMarkerCount > 0 && verdictMarkerCount > 0)) {
      continue;
    }

    if (auditMarkerCount === 1) {
      const m = body.match(/<!-- ZEPHYR_AUDIT_REPORT_V1 -->\s*```json\s*([\s\S]*?)```/);
      if (m) {
        try {
          const r = JSON.parse(m[1]);
          if (
            r &&
            typeof r === 'object' &&
            r.prNumber === prNumber &&
            r.reviewedHeadSha === headSha &&
            r.auditorIdentity === 'zephyr-adversarial-auditor'
          ) {
            auditorStatus = r.status || 'unknown';
          }
        } catch {
          // Ignore malformed
        }
      }
    } else if (verdictMarkerCount === 1) {
      const m = body.match(/<!-- ZEPHYR_AI_VERDICT_V3 -->\s*```json\s*([\s\S]*?)```/);
      if (m) {
        try {
          const v = JSON.parse(m[1]);
          if (
            v &&
            typeof v === 'object' &&
            v.prNumber === prNumber &&
            v.reviewedHeadSha === headSha &&
            v.reviewerIdentity === 'zephyr-final-arbiter'
          ) {
            arbiterVerdict = v.verdict || 'unknown';
          }
        } catch {
          // Ignore malformed
        }
      }
    }
  }

  return { hasCodexLimit, auditorStatus, arbiterVerdict };
}

function applyPlanStateUpdate(state, plan) {
  if (plan.action === 'NOOP') {
    state.metrics.noopPollsSkipped += 1;
    state.lastStateDigest = plan.digest;
  } else if (plan.invokeAi) {
    state.metrics.aiInvocationsTriggered += 1;
  }
  return state;
}

function fetchLiveSnapshot() {
  const mainSha = execFileSync('git', ['rev-parse', 'origin/main'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
  const rawPrs = runGhJson([
    'pr', 'list', '--state', 'open',
    '--json', 'number,title,headRefName,headRefOid,createdAt,isDraft,statusCheckRollup'
  ]);

  let codexLimitDetected = false;
  const openPrs = rawPrs.map(pr => {
    const checks = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [];
    const nonSkipped = checks.filter(c => String(c.conclusion || '').toUpperCase() !== 'SKIPPED');
    const anyFailed = nonSkipped.some(c => ['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED'].includes(String(c.conclusion || '').toUpperCase()));
    const anyPending = nonSkipped.some(c => String(c.status || '').toUpperCase() !== 'COMPLETED');
    const ciState = anyFailed ? 'failed' : (anyPending || nonSkipped.length === 0 ? 'pending' : 'passed');

    const comments = runGhApiPaginatedArray(`repos/Z3PHYR-LABS/ZEPHYR-LABS/issues/${pr.number}/comments`);
    const parsed = parsePrCommentsSnapshot(comments, pr.number, pr.headRefOid, {
      trustedBotId: 199175422,
      ownerId: 372746122
    });
    if (parsed.hasCodexLimit) codexLimitDetected = true;

    return {
      number: pr.number,
      title: pr.title,
      headRefName: pr.headRefName,
      headSha: pr.headRefOid,
      isDraft: pr.isDraft,
      ciState,
      codexQuotaExhausted: parsed.hasCodexLimit,
      auditorStatus: parsed.auditorStatus,
      arbiterVerdict: parsed.arbiterVerdict
    };
  });

  // Determine next eligible core task from ROADMAP_DAG.json
  const dag = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/ROADMAP_DAG.json'), 'utf8'));
  const ledger = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/LEDGER.json'), 'utf8'));
  const completedIds = new Set(dag.tasks.filter(t => t.status === 'completed').map(t => t.id));
  const openProducts = new Set(openPrs.map(p => {
    const m = p.headRefName.match(/round-\d+-([a-z]+)-/);
    return m ? m[1] : null;
  }).filter(Boolean));

  const eligible = dag.tasks
    .filter(t => t.phase <= 4 && t.status !== 'completed')
    .filter(t => (t.dependsOn || []).every(d => completedIds.has(d)))
    .filter(t => !openProducts.has(t.product))
    .sort((a, b) => {
      if (a.phase !== b.phase) return a.phase - b.phase;
      const rotA = ledger.rotation?.[a.product] ?? 0;
      const rotB = ledger.rotation?.[b.product] ?? 0;
      return rotA - rotB;
    });

  return {
    mainSha,
    openPrs,
    codexLimitDetected,
    nextEligibleTask: eligible[0] || null
  };
}

const REQUIRED_CI_CHECKS = ['core', 'accounting', 'browser', 'unit', 'monitor'];

function checkGateForPr(prNumber, options = {}) {
  const pr = runGhJson(['pr', 'view', String(prNumber), '--json', 'number,headRefOid,state,isDraft']);
  const headSha = pr.headRefOid;
  const comments = runGhApiPaginatedArray(`repos/Z3PHYR-LABS/ZEPHYR-LABS/issues/${prNumber}/comments`);
  const reviews = runGhApiPaginatedArray(`repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNumber}/reviews`);
  const reviewComments = runGhApiPaginatedArray(`repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNumber}/comments`);
  const checkRuns = runGhApiPaginatedCheckRuns(`repos/Z3PHYR-LABS/ZEPHYR-LABS/commits/${headSha}/check-runs`);

  // True live-head recheck AFTER collecting all comments, reviews, and check-runs
  const livePr = runGhJson(['pr', 'view', String(prNumber), '--json', 'number,headRefOid,state,isDraft']);
  const currentHeadSha = livePr.headRefOid;

  const nonSkippedChecks = checkRuns.filter(c => String(c.conclusion || '').toLowerCase() !== 'skipped');
  const ciChecks = nonSkippedChecks.map(c => ({
    name: c.name,
    head_sha: c.head_sha,
    status: c.status,
    conclusion: c.conclusion
  }));
  const ciPassed = ciChecks.length > 0 && ciChecks.every(c => c.status === 'completed' && c.conclusion === 'success');

  const payload = {
    prNumber: Number(prNumber),
    headSha,
    prHeadSha: headSha,
    currentHeadSha,
    ciPassed,
    ciHeadSha: headSha,
    requiredCiChecks: Array.isArray(options.requiredCiChecks) ? options.requiredCiChecks : REQUIRED_CI_CHECKS,
    ciChecks,
    trustedBotId: 199175422,
    ownerId: 372746122,
    allowSameAccountAttestation: false,
    allowTriadArbiterAttestation: options.allowTriadArbiterAttestation === true,
    comments,
    reviews,
    reviewComments
  };

  const passed = verifyReviewGate(payload);
  return {
    prNumber: Number(prNumber),
    prState: livePr.state || pr.state || 'UNKNOWN',
    isDraft: Boolean(livePr.isDraft ?? pr.isDraft),
    headSha,
    currentHeadSha,
    ciPassed,
    checkCount: ciChecks.length,
    requiredCiChecks: payload.requiredCiChecks,
    gatePassed: passed
  };
}

/**
 * Deterministic gated merge executor (HD-2026-12-25-05).
 * Refuses to execute gh pr merge unless PR is OPEN & non-draft and verify-review-gate.cjs passes
 * on exact live headSha with all required CI checks completed/success and both separate auditor artifacts.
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

  const gateResult = gateCheckFn(prNumber, {
    allowTriadArbiterAttestation: options.allowTriadArbiterAttestation === true,
    requiredCiChecks: options.requiredCiChecks
  });

  if (
    !gateResult ||
    (gateResult.prState !== undefined && gateResult.prState !== 'OPEN') ||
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
  next.providers.codex.quotaExhausted = Boolean(snapshot.codexLimitDetected);
  next.openPrSummary = (Array.isArray(snapshot.openPrs) ? snapshot.openPrs : []).map(p => ({
    number: p.number,
    headSha: p.headSha,
    ciState: p.ciState,
    auditorStatus: p.auditorStatus,
    arbiterVerdict: p.arbiterVerdict
  }));
  for (const pr of snapshot.openPrs || []) {
    if (pr.auditorStatus === 'clean' && pr.arbiterVerdict === 'VERIFIED') {
      next.auditedShas[pr.number] = pr.headSha;
    }
  }
  // Only persist lastStateDigest when no actionable work remains (prevents NOOP deadlock per AUD-PR30-008 / ARB-PR32-P1-01)
  const previewState = { ...next, lastStateDigest: null };
  const previewPlan = planNextAction(snapshot, previewState, {
    allowTriadArbiterAttestation: options.allowTriadArbiterAttestation !== false
  });
  next.lastStateDigest = previewPlan.action === 'NOOP' ? previewPlan.digest : null;
  return next;
}

function main() {
  const cmd = process.argv[2] || 'plan';
  const args = process.argv.slice(3);
  const allowTriad = args.includes('--allow-triad');
  const force = args.includes('--force');
  const dryRun = args.includes('--dry-run');

  if (cmd === 'quota-report') {
    console.log(JSON.stringify(estimateQuotaSavings(), null, 2));
    return;
  }

  if (cmd === 'check-gate') {
    const prIdx = args.indexOf('--pr');
    const prNum = prIdx >= 0 ? Number(args[prIdx + 1]) : NaN;
    if (!Number.isInteger(prNum) || prNum <= 0) {
      console.error('Usage: node scripts/orchestrator.cjs check-gate --pr <number> [--allow-triad]');
      process.exitCode = 1;
      return;
    }
    const result = checkGateForPr(prNum, { allowTriadArbiterAttestation: allowTriad });
    console.log(JSON.stringify(result, null, 2));
    if (!result.gatePassed) process.exitCode = 1;
    return;
  }

  if (cmd === 'merge') {
    const prIdx = args.indexOf('--pr');
    const prNum = prIdx >= 0 ? Number(args[prIdx + 1]) : NaN;
    if (!Number.isInteger(prNum) || prNum <= 0) {
      console.error('Usage: node scripts/orchestrator.cjs merge --pr <number> [--allow-triad] [--dry-run]');
      process.exitCode = 1;
      return;
    }
    const result = executeGatedMerge(prNum, {
      allowTriadArbiterAttestation: allowTriad,
      dryRun
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.blocked) process.exitCode = 1;
    return;
  }

  if (cmd === 'sync-state') {
    const state = loadState();
    const snapshot = fetchLiveSnapshot();
    const updated = saveState(syncCoordinationState(state, snapshot));
    console.log(JSON.stringify({ cmd, synced: true, updatedAt: updated.updatedAt, mainSha: updated.mainSha, openPrCount: (updated.openPrSummary || []).length }, null, 2));
    return;
  }

  if (cmd === 'status') {
    // Strictly read-only: never mutates ORCHESTRATION_STATE.json or lastStateDigest
    const state = loadState();
    const snapshot = fetchLiveSnapshot();
    const previewState = JSON.parse(JSON.stringify(state));
    previewState.providers.codex.quotaExhausted = snapshot.codexLimitDetected;
    const plan = planNextAction(snapshot, previewState, {
      allowTriadArbiterAttestation: allowTriad,
      force
    });
    console.log(JSON.stringify({ cmd, readOnly: true, snapshot, plan, metrics: state.metrics }, null, 2));
    return;
  }

  if (cmd === 'plan') {
    const lock = acquireRunLock();
    if (!lock.acquired) {
      console.log(JSON.stringify({ action: 'DUPLICATE_BLOCKED', invokeAi: false, lock }, null, 2));
      return;
    }
    try {
      const state = loadState();
      const snapshot = fetchLiveSnapshot();
      state.providers.codex.quotaExhausted = snapshot.codexLimitDetected;
      state.metrics.totalPolls += 1;

      const plan = planNextAction(snapshot, state, {
        allowTriadArbiterAttestation: allowTriad,
        force
      });

      applyPlanStateUpdate(state, plan);
      saveState(state);

      console.log(JSON.stringify({ cmd, snapshot, plan, metrics: state.metrics }, null, 2));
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
  REQUIRED_CI_CHECKS,
  createInitialState,
  loadState,
  saveState,
  acquireRunLock,
  releaseRunLock,
  computeStateDigest,
  evaluateProviderFailover,
  recordHandoff,
  resumeRoundState,
  planNextAction,
  estimateQuotaSavings,
  flattenPaginatedArray,
  flattenPaginatedCheckRuns,
  parsePrCommentsSnapshot,
  applyPlanStateUpdate,
  checkGateForPr,
  executeGatedMerge,
  syncCoordinationState
};

if (require.main === module) {
  main();
}
