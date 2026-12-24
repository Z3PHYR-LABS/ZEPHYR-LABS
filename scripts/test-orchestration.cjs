'use strict';

/**
 * ZEPHYR LABS — Orchestration & Provider-Independent Review Gate Validation Suite
 *
 * Tests all deterministic invariants for:
 *  - Provider-independent Triad Arbiter Path C in scripts/verify-review-gate.cjs
 *  - Zero-token NOOP caching, duplicate-execution locks, interrupted-round resume,
 *    provider failover, quota-exhaustion fail-closed, structured handoffs, and
 *    measurable Antigravity quota savings in scripts/orchestrator.cjs
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gate = require('./verify-review-gate.cjs');
const orch = require('./orchestrator.cjs');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const HEAD_SHA = '1a22c98267a6bbd50f668d6be203605ef4164dc1';
const PRIOR_SHA = '7c9cda90bdd7fc0f28d25d1188f82a66a6a2eb90';
const OWNER_ID = 372746122;
const BOT_ID = 199175422;

function makeBasePayload(overrides = {}) {
  return {
    prNumber: 27,
    headSha: HEAD_SHA,
    prHeadSha: HEAD_SHA,
    currentHeadSha: HEAD_SHA,
    ciPassed: true,
    ciHeadSha: HEAD_SHA,
    requiredCiChecks: ['core', 'accounting', 'browser'],
    ciChecks: [
      { name: 'core', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success' },
      { name: 'accounting', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success' },
      { name: 'browser', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success' }
    ],
    trustedBotId: BOT_ID,
    ownerId: OWNER_ID,
    allowSameAccountAttestation: false,
    allowTriadArbiterAttestation: false,
    comments: [],
    reviews: [],
    reviewComments: [],
    ...overrides
  };
}

function makeTriadVerdictComment(verdictOverrides = {}, createdAt = '2026-12-24T19:55:00Z') {
  const payload = {
    protocolVersion: '3.4',
    reviewerIdentity: 'zephyr-final-arbiter',
    builderIdentity: 'zephyr-principal-builder',
    auditorIdentity: 'zephyr-adversarial-auditor',
    modelProvider: 'google-antigravity',
    builderModelProvider: 'google-antigravity',
    modelFamily: 'gemini-4',
    independenceLevel: 'same_provider_isolated_context',
    prNumber: 27,
    reviewedHeadSha: HEAD_SHA,
    auditorReviewedHeadSha: HEAD_SHA,
    auditorStatus: 'clean',
    clearedFindingIds: ['5048955846'],
    verdict: 'VERIFIED',
    summary: 'Independent arbiter verified all acceptance criteria and remediation.',
    findings: [],
    ...verdictOverrides
  };
  return {
    user: { login: 'Z3PHYR-LABS', id: OWNER_ID, type: 'User' },
    author_association: 'OWNER',
    created_at: createdAt,
    body: `<!-- ZEPHYR_AI_VERDICT_V3 -->\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``
  };
}

function makeCodexLimitComment(createdAt = '2026-12-24T19:40:09Z') {
  return {
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: createdAt,
    body: 'You have reached your Codex usage limits for code reviews.'
  };
}

function makeCodexFailedStateComment(createdAt = '2026-12-24T19:40:07Z') {
  return {
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: createdAt,
    body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_SHA}","has_any_findings":true,"has_unresolved_findings":true,"status":"failed"}} -->`
  };
}

console.log('Running Zephyr Multi-Agent Orchestration & Review Gate Tests...');

// 1. Unauthorized merge blocked when allowTriadArbiterAttestation is false (default)
test('Path C fails closed by default when allowTriadArbiterAttestation is false', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: false,
    comments: [makeCodexFailedStateComment(), makeCodexLimitComment(), makeTriadVerdictComment()]
  });
  assert.equal(gate(payload), false);
});

// 2. Authorized Path C passes when Codex is quota-exhausted and exact-head Triad Arbiter is clean
test('Path C authorizes merge when explicitly enabled, Codex quota-exhausted, and exact-head Triad Arbiter VERIFIED', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexFailedStateComment(), makeCodexLimitComment(), makeTriadVerdictComment()]
  });
  assert.equal(gate(payload), true);
});

// 3. Stale-SHA Triad Arbiter verdict is rejected
test('Stale-SHA Triad Arbiter verdict is rejected even when Path C is enabled', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeTriadVerdictComment({ reviewedHeadSha: PRIOR_SHA, auditorReviewedHeadSha: PRIOR_SHA })
    ]
  });
  assert.equal(gate(payload), false);
});

// 4. False cross-provider claim is rejected
test('Triad Arbiter falsely claiming cross_provider_verified with same provider as builder is rejected', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeTriadVerdictComment({
        independenceLevel: 'cross_provider_verified',
        modelProvider: 'google-antigravity',
        builderModelProvider: 'google-antigravity'
      })
    ]
  });
  assert.equal(gate(payload), false);
});

// 5. Missing 3-role separation (builder === auditor) is rejected
test('Triad Arbiter with non-distinct builder and auditor identities is rejected', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeTriadVerdictComment({
        builderIdentity: 'zephyr-principal-builder',
        auditorIdentity: 'zephyr-principal-builder'
      })
    ]
  });
  assert.equal(gate(payload), false);
});

// 6. Exhausted Arbiter or Auditor quota fails closed
test('Exhausted arbiterQuotaExhausted or auditorQuotaExhausted fails closed', () => {
  const p1 = makeBasePayload({
    allowTriadArbiterAttestation: true,
    arbiterQuotaExhausted: true,
    comments: [makeCodexLimitComment(), makeTriadVerdictComment()]
  });
  const p2 = makeBasePayload({
    allowTriadArbiterAttestation: true,
    auditorQuotaExhausted: true,
    comments: [makeCodexLimitComment(), makeTriadVerdictComment()]
  });
  assert.equal(gate(p1), false);
  assert.equal(gate(p2), false);
});

// 7. Prior Codex inline P1 finding requires explicit enumeration in clearedFindingIds when Codex is quota-exhausted
test('Prior-commit Codex P1 finding blocked unless explicitly enumerated in clearedFindingIds', () => {
  const priorInline = {
    id: 5048955846,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    commit_id: PRIOR_SHA,
    original_commit_id: PRIOR_SHA,
    created_at: '2026-12-24T17:59:31Z',
    body: '![P1 Badge] Preserve failed checks in gate payload'
  };
  const missingEnum = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), makeTriadVerdictComment({ clearedFindingIds: [] })],
    reviewComments: [priorInline]
  });
  const withEnum = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), makeTriadVerdictComment({ clearedFindingIds: ['5048955846'] })],
    reviewComments: [priorInline]
  });
  assert.equal(gate(missingEnum), false);
  assert.equal(gate(withEnum), true);
});

// 8. Exact-head unresolved Codex P1 inline finding ALWAYS fails closed
test('Exact-head unresolved Codex P1 inline finding fails closed even with Triad Arbiter', () => {
  const exactInline = {
    id: 999999,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    commit_id: HEAD_SHA,
    original_commit_id: HEAD_SHA,
    created_at: '2026-12-24T19:45:00Z',
    body: '![P1 Badge] Critical defect on exact head'
  };
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), makeTriadVerdictComment({ clearedFindingIds: ['999999'] })],
    reviewComments: [exactInline]
  });
  assert.equal(gate(payload), false);
});

// 9. Duplicate execution lock prevents overlapping runs and recovers stale locks
test('Duplicate execution lock blocks concurrent run and reclaims expired lock', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-orch-'));
  const lockFile = path.join(tmpDir, 'orchestrator.lock');
  const t0 = Date.parse('2026-12-24T19:00:00Z');
  const first = orch.acquireRunLock(lockFile, { owner: 'run-A', nowMs: t0, ttlMs: 60000 });
  assert.equal(first.acquired, true);

  const dup = orch.acquireRunLock(lockFile, { owner: 'run-B', nowMs: t0 + 10000, ttlMs: 60000 });
  assert.equal(dup.acquired, false);
  assert.equal(dup.reason, 'LOCK_HELD');

  const staleReclaim = orch.acquireRunLock(lockFile, { owner: 'run-C', nowMs: t0 + 70000, ttlMs: 60000 });
  assert.equal(staleReclaim.acquired, true);
  assert.equal(orch.releaseRunLock(lockFile, 'run-C'), true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// 10. SHA-based NOOP fast exit prevents wasted AI turns when nothing changed
test('planNextAction returns NOOP (invokeAi: false) when repository state digest is unchanged', () => {
  const state = orch.createInitialState();
  const snapshot = {
    mainSha: '768824d8ac9d2abc317505e2fc1e4dc99b42c8f9',
    openPrs: [{ number: 27, headSha: HEAD_SHA, ciState: 'passed', codexQuotaExhausted: true, arbiterVerdict: 'none' }],
    nextEligibleTask: null
  };
  const firstPlan = orch.planNextAction(snapshot, state);
  assert.equal(firstPlan.action, 'AUDIT_PR');
  assert.equal(firstPlan.invokeAi, true);

  state.lastStateDigest = firstPlan.digest;
  state.auditedShas[27] = HEAD_SHA;
  const secondPlan = orch.planNextAction(snapshot, state);
  assert.equal(secondPlan.action, 'NOOP');
  assert.equal(secondPlan.invokeAi, false);
});

// 11. Interrupted-round recovery resumes exact step & resets on headSha change
test('Interrupted round resumes exact incomplete step and resets stale audit progress on new headSha', () => {
  const state = orch.createInitialState();
  orch.recordHandoff(state, {
    prNumber: 27,
    headSha: PRIOR_SHA,
    fromAgent: 'zephyr-principal-builder',
    toAgent: 'zephyr-adversarial-auditor',
    stage: '3_automated_ci',
    summary: 'CI passed'
  });
  const resumedSame = orch.resumeRoundState(state, 27, PRIOR_SHA);
  assert.equal(resumedSame.resumed, true);
  assert.equal(resumedSame.nextStep, '4_auditor_challenge');
  assert.equal(resumedSame.staleReset, false);

  const resumedNewSha = orch.resumeRoundState(state, 27, HEAD_SHA);
  assert.equal(resumedNewSha.resumed, true);
  assert.equal(resumedNewSha.nextStep, '3_automated_ci');
  assert.equal(resumedNewSha.staleReset, true);
});

// 12. Provider failover handles Codex exhaustion safely and fails closed when all providers exhausted
test('evaluateProviderFailover handles Codex exhaustion and all-exhausted fail-closed', () => {
  const state = orch.createInitialState();
  state.providers.codex.quotaExhausted = true;

  const unauth = orch.evaluateProviderFailover(state.providers, { allowTriadArbiterAttestation: false });
  assert.equal(unauth.status, 'AWAITING_OWNER_AUTHORIZATION');
  assert.equal(unauth.canAuthorizeMerge, false);

  const auth = orch.evaluateProviderFailover(state.providers, { allowTriadArbiterAttestation: true });
  assert.equal(auth.status, 'DEGRADED_AUTHORIZED_FAILOVER');
  assert.equal(auth.independenceLevel, 'same_provider_isolated_context');
  assert.equal(auth.canAuthorizeMerge, true);

  state.providers.antigravity_pro.quotaExhausted = true;
  state.providers.antigravity_flash.quotaExhausted = true;
  const allDead = orch.evaluateProviderFailover(state.providers, { allowTriadArbiterAttestation: true });
  assert.equal(allDead.status, 'ALL_PROVIDERS_EXHAUSTED');
  assert.equal(allDead.canAuthorizeMerge, false);
});

// 13. Structured handoff rejects self-handoff
test('recordHandoff rejects same fromAgent and toAgent', () => {
  const state = orch.createInitialState();
  assert.throws(() => {
    orch.recordHandoff(state, {
      prNumber: 27,
      headSha: HEAD_SHA,
      fromAgent: 'zephyr-principal-builder',
      toAgent: 'zephyr-principal-builder',
      stage: '4_auditor_challenge'
    });
  }, /distinct/);
});

// 14. Measurable Antigravity quota reduction
test('estimateQuotaSavings proves measurable >80% reduction vs legacy 20m heavy polling', () => {
  const savings = orch.estimateQuotaSavings();
  assert.ok(savings.githubActionsReductionPct > 80, `Expected >80% reduction, got ${savings.githubActionsReductionPct}%`);
  assert.ok(savings.liteTriggerReductionPct > 80, `Expected >80% reduction, got ${savings.liteTriggerReductionPct}%`);
});

console.log(`\nOrchestration validation summary: ${passed} passed, ${process.exitCode ? 'FAILURES DETECTED' : '0 failed'}.`);
