'use strict';

/**
 * ZEPHYR LABS — Orchestration & Dual-Artifact Review Gate Validation Suite (HD-2026-12-24-04)
 *
 * Proves that missing, conflicting, stale, malformed, replayed, self-approved,
 * or combined-comment auditor reports ALWAYS fail closed, while exact-head CI +
 * two separate validated exact-head comments (Agent B ZEPHYR_AUDIT_REPORT_V1 and
 * Agent C ZEPHYR_AI_VERDICT_V3) authorize merges when HD-2026-12-24-04 is enabled.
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
const NEXT_SHA = '9999999999999999999999999999999999999999';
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

function makeAgentBReportComment(reportOverrides = {}, commentOverrides = {}) {
  const payload = {
    schema: 'ZEPHYR_AUDIT_REPORT_V1',
    reportId: 'AUD-RPT-27-1',
    auditorIdentity: 'zephyr-adversarial-auditor',
    attestationType: 'same_account_attestation',
    assessmentPhase: 'initial',
    prNumber: 27,
    reviewedHeadSha: HEAD_SHA,
    status: 'clean',
    findings: [],
    summary: 'Independent adversarial audit verified exact head.',
    ...reportOverrides
  };
  return {
    id: 1001,
    user: { login: 'Z3PHYR-LABS', id: OWNER_ID, type: 'User' },
    author_association: 'OWNER',
    created_at: '2026-12-24T19:50:00Z',
    body: `<!-- ZEPHYR_AUDIT_REPORT_V1 -->\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``,
    ...commentOverrides
  };
}

function makeAgentCVerdictComment(verdictOverrides = {}, commentOverrides = {}) {
  const payload = {
    protocolVersion: '3.4',
    verdictId: 'ARB-VRD-27-1',
    reviewerIdentity: 'zephyr-final-arbiter',
    builderIdentity: 'zephyr-principal-builder',
    auditorIdentity: 'zephyr-adversarial-auditor',
    modelProvider: 'google-antigravity',
    builderModelProvider: 'google-antigravity',
    modelFamily: 'gemini-4',
    independenceLevel: 'same_provider_isolated_context',
    attestationType: 'same_account_attestation',
    prNumber: 27,
    reviewedHeadSha: HEAD_SHA,
    clearedFindingIds: ['5048955846'],
    verdict: 'VERIFIED',
    summary: 'Independent final arbiter verified exact head and CI.',
    findings: [],
    ...verdictOverrides
  };
  return {
    id: 1002,
    user: { login: 'Z3PHYR-LABS', id: OWNER_ID, type: 'User' },
    author_association: 'OWNER',
    created_at: '2026-12-24T19:55:00Z',
    body: `<!-- ZEPHYR_AI_VERDICT_V3 -->\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``,
    ...commentOverrides
  };
}

function makeCodexLimitComment(createdAt = '2026-12-24T19:40:09Z') {
  return {
    id: 900,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: createdAt,
    body: 'You have reached your Codex usage limits for code reviews.'
  };
}

function makeCodexFailedStateComment(createdAt = '2026-12-24T19:40:07Z') {
  return {
    id: 899,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: createdAt,
    body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_SHA}","has_any_findings":true,"has_unresolved_findings":true,"status":"failed"}} -->`
  };
}

console.log('Running Zephyr Dual-Artifact Review Gate & Orchestration Tests...');

// 1. Default fail-closed when Path C not enabled
test('Path C fails closed by default when allowTriadArbiterAttestation is false', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: false,
    comments: [makeCodexFailedStateComment(), makeCodexLimitComment(), makeAgentBReportComment(), makeAgentCVerdictComment()]
  });
  assert.equal(gate(payload), false);
});

// 2. Authorized Path C passes ONLY with BOTH separate Agent B & Agent C exact-head comments
test('Path C authorizes merge when enabled with separate exact-head Agent B report and Agent C verdict', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexFailedStateComment(), makeCodexLimitComment(), makeAgentBReportComment(), makeAgentCVerdictComment()]
  });
  assert.equal(gate(payload), true);
});

// 3. Missing Agent B report fails closed even if Agent C embeds auditorStatus: clean
test('Missing Agent B ZEPHYR_AUDIT_REPORT_V1 fails closed even when Agent C claims auditorStatus clean', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentCVerdictComment({ auditorReviewedHeadSha: HEAD_SHA, auditorStatus: 'clean' })
    ]
  });
  assert.equal(gate(payload), false);
});

// 4. Missing Agent C verdict fails closed even when Agent B report is clean
test('Missing Agent C ZEPHYR_AI_VERDICT_V3 fails closed even when Agent B report is clean', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), makeAgentBReportComment()]
  });
  assert.equal(gate(payload), false);
});

// 5. Combined single comment containing both markers fails closed (anti-stuffing)
test('Single comment containing both ZEPHYR_AUDIT_REPORT_V1 and ZEPHYR_AI_VERDICT_V3 fails closed', () => {
  const b = makeAgentBReportComment();
  const c = makeAgentCVerdictComment();
  const combined = { ...b, id: 1005, body: `${b.body}\n\n${c.body}` };
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), combined]
  });
  assert.equal(gate(payload), false);
});

// 6. Duplicate comment ID across Agent B and Agent C fails closed
test('Duplicate comment ID shared by Agent B and Agent C fails closed', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({}, { id: 7777 }),
      makeAgentCVerdictComment({}, { id: 7777 })
    ]
  });
  assert.equal(gate(payload), false);
});

// 7. Conflicting reports on exact head (Agent B findings_raised + Agent C VERIFIED) fail closed
test('Conflicting exact-head reports (Agent B findings_raised + Agent C VERIFIED) fail closed', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({ status: 'findings_raised', findings: [{ id: 'AUD-1', severity: 'P1' }] }),
      makeAgentCVerdictComment()
    ]
  });
  assert.equal(gate(payload), false);
});

// 8. Conflicting reports on exact head (Agent B clean + Agent C CHANGES_REQUIRED) fail closed
test('Conflicting exact-head reports (Agent B clean + Agent C CHANGES_REQUIRED) fail closed', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment(),
      makeAgentCVerdictComment({ verdict: 'CHANGES_REQUIRED' })
    ]
  });
  assert.equal(gate(payload), false);
});

// 9. Stale Agent B report with fresh Agent C verdict fails closed
test('Stale-SHA Agent B report fails closed even with exact-head Agent C verdict', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({ reviewedHeadSha: PRIOR_SHA }),
      makeAgentCVerdictComment()
    ]
  });
  assert.equal(gate(payload), false);
});

// 10. Stale Agent C verdict with fresh Agent B report fails closed
test('Stale-SHA Agent C verdict fails closed even with exact-head Agent B report', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment(),
      makeAgentCVerdictComment({ reviewedHeadSha: PRIOR_SHA })
    ]
  });
  assert.equal(gate(payload), false);
});

// 11. Modified code (new headSha) invalidates prior clean reports until both re-verify
test('Modified code (new headSha) fails closed until both auditors re-verify new headSha', () => {
  const payload = makeBasePayload({
    headSha: NEXT_SHA,
    prHeadSha: NEXT_SHA,
    currentHeadSha: NEXT_SHA,
    ciHeadSha: NEXT_SHA,
    ciChecks: [
      { name: 'core', head_sha: NEXT_SHA, status: 'completed', conclusion: 'success' },
      { name: 'accounting', head_sha: NEXT_SHA, status: 'completed', conclusion: 'success' },
      { name: 'browser', head_sha: NEXT_SHA, status: 'completed', conclusion: 'success' }
    ],
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), makeAgentBReportComment(), makeAgentCVerdictComment()]
  });
  assert.equal(gate(payload), false);
});

// 12. Malformed Agent B JSON fails closed
test('Malformed Agent B ZEPHYR_AUDIT_REPORT_V1 JSON fails closed', () => {
  const bad = makeAgentBReportComment({}, { body: '<!-- ZEPHYR_AUDIT_REPORT_V1 -->\n```json\n{not-json}\n```' });
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), bad, makeAgentCVerdictComment()]
  });
  assert.equal(gate(payload), false);
});

// 13. Replayed reportId across two comments fails closed
test('Duplicated/replayed reportId across two Agent B comments fails closed', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({ reportId: 'REPLAY-1' }, { id: 2001 }),
      makeAgentBReportComment({ reportId: 'REPLAY-1' }, { id: 2002 }),
      makeAgentCVerdictComment()
    ]
  });
  assert.equal(gate(payload), false);
});

// 14. Replayed report from another PR (prNumber mismatch) fails closed
test('Replayed Agent B report from another PR fails closed', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({ prNumber: 999 }),
      makeAgentCVerdictComment()
    ]
  });
  assert.equal(gate(payload), false);
});

// 15. Self-approval / fabricated auditor identity fails closed
test('Self-approval (builder posing as auditor or arbiter) fails closed', () => {
  const p1 = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({ auditorIdentity: 'zephyr-principal-builder' }),
      makeAgentCVerdictComment()
    ]
  });
  const p2 = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment(),
      makeAgentCVerdictComment({ reviewerIdentity: 'zephyr-principal-builder' })
    ]
  });
  assert.equal(gate(p1), false);
  assert.equal(gate(p2), false);
});

// 16. False authenticated_external attestation on same-account OWNER comment fails closed
test('Same-account OWNER comment falsely claiming authenticated_external fails closed', () => {
  const p1 = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({ attestationType: 'authenticated_external' }),
      makeAgentCVerdictComment()
    ]
  });
  const p2 = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment(),
      makeAgentCVerdictComment({ attestationType: 'authenticated_external' })
    ]
  });
  assert.equal(gate(p1), false);
  assert.equal(gate(p2), false);
});

// 17. False cross_provider_verified claim with same provider fails closed
test('Triad Arbiter falsely claiming cross_provider_verified with same provider fails closed', () => {
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment(),
      makeAgentCVerdictComment({
        independenceLevel: 'cross_provider_verified',
        modelProvider: 'google-antigravity',
        builderModelProvider: 'google-antigravity'
      })
    ]
  });
  assert.equal(gate(payload), false);
});

// 18. Exact-head CI enforcement preserved even with valid dual auditor reports
test('Missing or failed exact-head CI fails closed even with valid Agent B and Agent C reports', () => {
  const payload = makeBasePayload({
    ciPassed: false,
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), makeAgentBReportComment(), makeAgentCVerdictComment()]
  });
  assert.equal(gate(payload), false);
});

// 19. Prior-commit Codex inline P1 requires explicit enumeration in Agent C clearedFindingIds + newer Agent B clean
test('Prior-commit Codex P1 finding blocked unless explicitly enumerated in clearedFindingIds with newer Agent B clean', () => {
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
    comments: [makeCodexLimitComment(), makeAgentBReportComment(), makeAgentCVerdictComment({ clearedFindingIds: [] })],
    reviewComments: [priorInline]
  });
  const withEnum = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), makeAgentBReportComment(), makeAgentCVerdictComment({ clearedFindingIds: ['5048955846'] })],
    reviewComments: [priorInline]
  });
  assert.equal(gate(missingEnum), false);
  assert.equal(gate(withEnum), true);
});

// 20. Prior-SHA Agent B blocking report requires BOTH strictly newer Agent B clean AND Agent C verified
test('Prior-SHA Agent B blocking report requires strictly newer re-verification from both auditors', () => {
  const priorB = makeAgentBReportComment(
    { reportId: 'AUD-PRIOR', reviewedHeadSha: PRIOR_SHA, status: 'findings_raised', findings: [{ id: 'AUD-1', severity: 'P1' }] },
    { id: 1000, created_at: '2026-12-24T19:45:00Z' }
  );
  const olderCleanB = makeAgentBReportComment({ reportId: 'AUD-OLD-CLEAN' }, { id: 1001, created_at: '2026-12-24T19:44:00Z' });
  const newerCleanB = makeAgentBReportComment({ reportId: 'AUD-NEW-CLEAN' }, { id: 1001, created_at: '2026-12-24T19:50:00Z' });
  const newerC = makeAgentCVerdictComment({}, { id: 1002, created_at: '2026-12-24T19:55:00Z' });

  assert.equal(gate(makeBasePayload({ allowTriadArbiterAttestation: true, comments: [priorB, olderCleanB, newerC] })), false);
  assert.equal(gate(makeBasePayload({ allowTriadArbiterAttestation: true, comments: [priorB, newerCleanB, newerC] })), true);
});

// 21. Exhausted auditor/arbiter quota fails closed
test('Exhausted arbiterQuotaExhausted or auditorQuotaExhausted fails closed', () => {
  assert.equal(gate(makeBasePayload({ allowTriadArbiterAttestation: true, arbiterQuotaExhausted: true, comments: [makeAgentBReportComment(), makeAgentCVerdictComment()] })), false);
  assert.equal(gate(makeBasePayload({ allowTriadArbiterAttestation: true, auditorQuotaExhausted: true, comments: [makeAgentBReportComment(), makeAgentCVerdictComment()] })), false);
});

// 22. Duplicate execution lock prevents overlapping runs and recovers stale locks
test('Duplicate execution lock blocks concurrent run and reclaims expired lock', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-orch-'));
  const lockFile = path.join(tmpDir, 'orchestrator.lock');
  const t0 = Date.parse('2026-12-24T19:00:00Z');
  assert.equal(orch.acquireRunLock(lockFile, { owner: 'run-A', nowMs: t0, ttlMs: 60000 }).acquired, true);
  assert.equal(orch.acquireRunLock(lockFile, { owner: 'run-B', nowMs: t0 + 10000, ttlMs: 60000 }).acquired, false);
  assert.equal(orch.acquireRunLock(lockFile, { owner: 'run-C', nowMs: t0 + 70000, ttlMs: 60000 }).acquired, true);
  assert.equal(orch.releaseRunLock(lockFile, 'run-C'), true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// 23. SHA-based NOOP fast exit & interrupted-round resume
test('planNextAction NOOP cache and interrupted-round stale-SHA reset', () => {
  const state = orch.createInitialState();
  const snapshot = {
    mainSha: '768824d8ac9d2abc317505e2fc1e4dc99b42c8f9',
    openPrs: [{ number: 27, headSha: HEAD_SHA, ciState: 'passed', codexQuotaExhausted: true, auditorStatus: 'none', arbiterVerdict: 'none' }],
    nextEligibleTask: null
  };
  const firstPlan = orch.planNextAction(snapshot, state);
  assert.equal(firstPlan.action, 'AUDIT_PR');
  state.lastStateDigest = firstPlan.digest;
  state.auditedShas[27] = HEAD_SHA;
  assert.equal(orch.planNextAction(snapshot, state).action, 'NOOP');

  orch.recordHandoff(state, {
    prNumber: 27, headSha: PRIOR_SHA,
    fromAgent: 'zephyr-principal-builder', toAgent: 'zephyr-adversarial-auditor',
    stage: '3_automated_ci', summary: 'CI passed'
  });
  assert.equal(orch.resumeRoundState(state, 27, PRIOR_SHA).nextStep, '4a_auditor_initial');
  assert.equal(orch.resumeRoundState(state, 27, HEAD_SHA).staleReset, true);
});

// 24. Measurable Antigravity quota reduction >80%
test('estimateQuotaSavings proves measurable >80% reduction vs legacy 20m heavy polling', () => {
  const savings = orch.estimateQuotaSavings();
  assert.ok(savings.githubActionsReductionPct > 80);
  assert.ok(savings.liteTriggerReductionPct > 80);
});

// 25. Falsification (AUD-PR30-001 / ARB-INIT-P1-01): Invalid/missing prNumber fails closed and prNumber: null cannot drop blocking report
test('Falsification: invalid prNumber on payload or prNumber:null on blocking report fails closed', () => {
  const cleanCodex = {
    id: 901,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: '2026-12-24T19:50:00Z',
    body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_SHA}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
  };
  // Top-level payload with missing/null/non-integer prNumber fails closed
  assert.equal(gate(makeBasePayload({ prNumber: null, comments: [cleanCodex] })), false);
  assert.equal(gate(makeBasePayload({ prNumber: 0, comments: [cleanCodex] })), false);
  assert.equal(gate(makeBasePayload({ prNumber: '27', comments: [cleanCodex] })), false);

  // Blocking Agent B report with prNumber: null must NOT be silently skipped
  const nullPrReport = makeAgentBReportComment(
    { reportId: 'AUD-NULL-PR', prNumber: null, status: 'findings_raised', findings: [{ id: 'AUD-1', severity: 'P1' }] },
    { id: 3001, created_at: '2026-12-24T19:55:00Z' }
  );
  assert.equal(gate(makeBasePayload({ comments: [cleanCodex, nullPrReport] })), false);

  // Blocking verdict with prNumber: null must NOT be silently skipped
  const nullPrVerdict = makeAgentCVerdictComment(
    { verdictId: 'ARB-NULL-PR', prNumber: null, verdict: 'CHANGES_REQUIRED', findings: [{ id: 'ARB-1', severity: 'P1' }] },
    { id: 3002, created_at: '2026-12-24T19:56:00Z' }
  );
  assert.equal(gate(makeBasePayload({ comments: [cleanCodex, nullPrVerdict] })), false);
});

// 26. Falsification (AUD-PR30-002): Missing or empty reportId / verdictId fails closed
test('Falsification: missing or blank reportId / verdictId in Triad artifacts fails closed', () => {
  const noReportId = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({ reportId: '' }),
      makeAgentCVerdictComment()
    ]
  });
  const missingReportId = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment({ reportId: undefined }),
      makeAgentCVerdictComment()
    ]
  });
  const noVerdictId = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment(),
      makeAgentCVerdictComment({ verdictId: '   ' })
    ]
  });
  const missingVerdictId = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeCodexLimitComment(),
      makeAgentBReportComment(),
      makeAgentCVerdictComment({ verdictId: undefined })
    ]
  });
  assert.equal(gate(noReportId), false);
  assert.equal(gate(missingReportId), false);
  assert.equal(gate(noVerdictId), false);
  assert.equal(gate(missingVerdictId), false);
});

// 27. Falsification (AUD-PR30-003): Multi-marker comment hiding trailing findings_raised or CHANGES_REQUIRED fails closed
test('Falsification: multi-marker comment hiding trailing findings_raised or CHANGES_REQUIRED fails closed', () => {
  const cleanB = makeAgentBReportComment({ reportId: 'AUD-MULTI-1', status: 'clean' });
  const blockingB = makeAgentBReportComment({
    reportId: 'AUD-MULTI-2',
    status: 'findings_raised',
    findings: [{ id: 'AUD-P1', severity: 'P1' }]
  });
  const multiAuditComment = {
    ...cleanB,
    id: 4001,
    body: `${cleanB.body}\n\n${blockingB.body}`
  };
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), multiAuditComment, makeAgentCVerdictComment()]
  })), false);

  const verifiedC = makeAgentCVerdictComment({ verdictId: 'ARB-MULTI-1', verdict: 'VERIFIED' });
  const blockingC = makeAgentCVerdictComment({
    verdictId: 'ARB-MULTI-2',
    verdict: 'CHANGES_REQUIRED',
    findings: [{ id: 'ARB-P1', severity: 'P1' }]
  });
  const multiVerdictComment = {
    ...verifiedC,
    id: 4002,
    body: `${verifiedC.body}\n\n${blockingC.body}`
  };
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeCodexLimitComment(), makeAgentBReportComment(), multiVerdictComment]
  })), false);
});

// 28. Falsification (AUD-PR30-004 / ARB-INIT-P1-02): Lone Agent C CANNOT clear prior blocker when Path C is disabled or Agent B is missing
test('Falsification: lone Agent C verdict cannot clear prior blocking verdict when Path C is off or Agent B is absent', () => {
  const cleanCodexOld = {
    id: 901,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: '2026-12-24T19:40:00Z',
    body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_SHA}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
  };
  const priorBlockingVerdict = makeAgentCVerdictComment(
    { verdictId: 'ARB-PRIOR-BLK', reviewedHeadSha: PRIOR_SHA, verdict: 'CHANGES_REQUIRED', findings: [{ id: 'P1-X', severity: 'P1' }] },
    { id: 4100, created_at: '2026-12-24T19:45:00Z' }
  );
  const loneNewerAgentC = makeAgentCVerdictComment(
    { verdictId: 'ARB-LONE-CLEAR', reviewedHeadSha: HEAD_SHA, verdict: 'VERIFIED', findings: [] },
    { id: 4101, created_at: '2026-12-24T19:55:00Z' }
  );

  // Path C disabled: lone Agent C must NOT clear priorBlockingVerdict
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: false,
    comments: [cleanCodexOld, priorBlockingVerdict, loneNewerAgentC]
  })), false);

  // Path C enabled but Agent B missing: lone Agent C must NOT clear priorBlockingVerdict
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [cleanCodexOld, priorBlockingVerdict, loneNewerAgentC]
  })), false);

  // Path C enabled with older Agent B (19:44Z < 19:45Z): must STILL fail closed
  const olderAgentB = makeAgentBReportComment(
    { reportId: 'AUD-OLD-CLEAR' },
    { id: 4102, created_at: '2026-12-24T19:44:00Z' }
  );
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [cleanCodexOld, priorBlockingVerdict, olderAgentB, loneNewerAgentC]
  })), false);

  // Path C enabled with BOTH Agent B (19:50Z > 19:45Z) and Agent C (19:55Z > 19:45Z): passes
  const newerAgentB = makeAgentBReportComment(
    { reportId: 'AUD-NEW-CLEAR' },
    { id: 4103, created_at: '2026-12-24T19:50:00Z' }
  );
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [cleanCodexOld, priorBlockingVerdict, newerAgentB, loneNewerAgentC]
  })), true);
});

// 29. Falsification (AUD-PR30-005): Older or untimestamped Codex review cannot clear newer prior-SHA Agent B blocking report
test('Falsification: older or untimestamped Codex review cannot clear newer Agent B blocking report', () => {
  const newerPriorAgentB = makeAgentBReportComment(
    { reportId: 'AUD-NEWER-PRIOR', reviewedHeadSha: PRIOR_SHA, status: 'findings_raised', findings: [{ id: 'AUD-1', severity: 'P1' }] },
    { id: 4200, created_at: '2026-12-24T19:55:00Z' }
  );
  const olderCleanCodex = {
    id: 4201,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: '2026-12-24T19:50:00Z',
    body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_SHA}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
  };
  const untimestampedCodex = {
    id: 4202,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_SHA}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
  };
  const strictlyNewerCodex = {
    id: 4203,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: '2026-12-24T19:59:00Z',
    body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_SHA}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
  };

  assert.equal(gate(makeBasePayload({ comments: [olderCleanCodex, newerPriorAgentB] })), false);
  assert.equal(gate(makeBasePayload({ comments: [untimestampedCodex, newerPriorAgentB] })), false);
  assert.equal(gate(makeBasePayload({ comments: [strictlyNewerCodex, newerPriorAgentB] })), true);
});

// 30. Falsification (AUD-PR30-006 / ARB-INIT-P1-03): Untrusted external user spoofing comments in snapshot parser rejected
test('Falsification: orchestrator snapshot parser authenticates authors, prNumber, and rejects multi-marker comments', () => {
  assert.equal(typeof orch.parsePrCommentsSnapshot, 'function', 'parsePrCommentsSnapshot helper must be exported');

  const spoofedCodexLimit = {
    id: 5001,
    user: { login: 'random-external-user', id: 999999, type: 'User' },
    author_association: 'NONE',
    body: 'You have reached your Codex usage limits for code reviews.'
  };
  const spoofedAgentB = makeAgentBReportComment(
    { reportId: 'SPOOF-B', prNumber: 27, status: 'clean' },
    { id: 5002, user: { login: 'external-attacker', id: 888888, type: 'User' }, author_association: 'NONE' }
  );
  const spoofedAgentC = makeAgentCVerdictComment(
    { verdictId: 'SPOOF-C', prNumber: 27, verdict: 'VERIFIED' },
    { id: 5003, user: { login: 'external-attacker', id: 888888, type: 'User' }, author_association: 'NONE' }
  );
  const wrongPrAgentB = makeAgentBReportComment({ reportId: 'WRONG-PR', prNumber: 99, status: 'clean' }, { id: 5004 });
  const multiMarkerAgentB = {
    ...makeAgentBReportComment({ reportId: 'MULTI-1', prNumber: 27, status: 'clean' }, { id: 5005 }),
    body: `${makeAgentBReportComment({ reportId: 'MULTI-1', status: 'clean' }).body}\n${makeAgentBReportComment({ reportId: 'MULTI-2', status: 'findings_raised' }).body}`
  };

  const resSpoof = orch.parsePrCommentsSnapshot(
    [spoofedCodexLimit, spoofedAgentB, spoofedAgentC, wrongPrAgentB],
    27,
    HEAD_SHA
  );
  assert.equal(resSpoof.hasCodexLimit, false);
  assert.equal(resSpoof.auditorStatus, 'none');
  assert.equal(resSpoof.arbiterVerdict, 'none');

  const resMulti = orch.parsePrCommentsSnapshot([multiMarkerAgentB], 27, HEAD_SHA);
  assert.equal(resMulti.auditorStatus, 'conflict');
  assert.equal(resMulti.hasConflict, true);

  const resValid = orch.parsePrCommentsSnapshot(
    [makeCodexLimitComment(), makeAgentBReportComment(), makeAgentCVerdictComment()],
    27,
    HEAD_SHA
  );
  assert.equal(resValid.hasCodexLimit, true);
  assert.equal(resValid.auditorStatus, 'clean');
  assert.equal(resValid.arbiterVerdict, 'VERIFIED');
});

// 31. Falsification (AUD-PR30-007 / ARB-INIT-P1-04): Paginated --slurp flattening for arrays and check-runs
test('Falsification: paginated --slurp flattening handles multi-page arrays and check-runs cleanly', () => {
  assert.equal(typeof orch.flattenPaginatedArray, 'function', 'flattenPaginatedArray helper must be exported');
  assert.equal(typeof orch.flattenPaginatedCheckRuns, 'function', 'flattenPaginatedCheckRuns helper must be exported');

  const slurpedComments = [
    [{ id: 1 }, { id: 2 }],
    [{ id: 3 }]
  ];
  assert.deepEqual(orch.flattenPaginatedArray(slurpedComments), [{ id: 1 }, { id: 2 }, { id: 3 }]);

  const slurpedCheckRuns = [
    { total_count: 3, check_runs: [{ name: 'core' }, { name: 'accounting' }] },
    { total_count: 3, check_runs: [{ name: 'browser' }] }
  ];
  assert.deepEqual(orch.flattenPaginatedCheckRuns(slurpedCheckRuns), [
    { name: 'core' },
    { name: 'accounting' },
    { name: 'browser' }
  ]);
});

// 32. Falsification (AUD-PR30-008): status is strictly read-only and plan only persists lastStateDigest on NOOP
test('Falsification: applyPlanStateUpdate only persists lastStateDigest on NOOP and never mutates on read-only status', () => {
  assert.equal(typeof orch.applyPlanStateUpdate, 'function', 'applyPlanStateUpdate helper must be exported');

  const state = orch.createInitialState();
  state.lastStateDigest = 'prior-digest';
  const actionablePlan = { action: 'AUDIT_PR', invokeAi: true, digest: 'new-digest' };
  orch.applyPlanStateUpdate(state, actionablePlan);
  assert.equal(state.lastStateDigest, 'prior-digest', 'Actionable plan must NOT prematurely overwrite lastStateDigest');
  assert.equal(state.metrics.aiInvocationsTriggered, 1);

  const noopPlan = { action: 'NOOP', invokeAi: false, digest: 'noop-digest' };
  orch.applyPlanStateUpdate(state, noopPlan);
  assert.equal(state.lastStateDigest, 'noop-digest', 'NOOP plan must persist lastStateDigest');
  assert.equal(state.metrics.noopPollsSkipped, 1);
});

// 33. HD-2026-12-25-05: Deliberate gated merge attempt with failed CI is BLOCKED (mergeExecFn never called)
test('HD-2026-12-25-05: executeGatedMerge blocks merge when CI failed', () => {
  let mergeCalled = false;
  const res = orch.executeGatedMerge(29, {
    allowTriadArbiterAttestation: true,
    gateCheckFn: () => ({ prNumber: 29, headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: false, gatePassed: false }),
    mergeExecFn: () => { mergeCalled = true; return 'merged'; }
  });
  assert.equal(res.blocked, true);
  assert.equal(res.merged, false);
  assert.equal(mergeCalled, false);
});

// 34. HD-2026-12-25-05: Deliberate gated merge attempt with stale verdict / head drift is BLOCKED
test('HD-2026-12-25-05: executeGatedMerge blocks merge when headSha drifted or verdict is stale', () => {
  let mergeCalled = false;
  const res = orch.executeGatedMerge(28, {
    allowTriadArbiterAttestation: true,
    gateCheckFn: () => ({ prNumber: 28, headSha: PRIOR_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: true }),
    mergeExecFn: () => { mergeCalled = true; return 'merged'; }
  });
  assert.equal(res.blocked, true);
  assert.equal(res.merged, false);
  assert.equal(mergeCalled, false);
});

// 35. HD-2026-12-25-05: Deliberate gated merge attempt with missing auditor report is BLOCKED
test('HD-2026-12-25-05: executeGatedMerge blocks merge when auditor report is missing (gatePassed false)', () => {
  let mergeCalled = false;
  const res = orch.executeGatedMerge(31, {
    allowTriadArbiterAttestation: true,
    gateCheckFn: () => ({ prNumber: 31, headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: false }),
    mergeExecFn: () => { mergeCalled = true; return 'merged'; }
  });
  assert.equal(res.blocked, true);
  assert.equal(res.merged, false);
  assert.equal(mergeCalled, false);
});

// 36. HD-2026-12-25-05: executeGatedMerge passes exact live currentHeadSha on authorized clean merge & supports dry-run
test('HD-2026-12-25-05: executeGatedMerge executes merge with exact currentHeadSha only when gate and CI pass', () => {
  let receivedSha = null;
  const dryRes = orch.executeGatedMerge(32, {
    allowTriadArbiterAttestation: true,
    dryRun: true,
    gateCheckFn: () => ({ prNumber: 32, prState: 'OPEN', baseRefName: 'main', headRefName: 'zephyr/hd06-test', title: 'chore(governance): test', headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: true }),
    mergeExecFn: () => { throw new Error('Should not execute during dry-run'); }
  });
  assert.equal(dryRes.blocked, false);
  assert.equal(dryRes.wouldMerge, true);

  const liveRes = orch.executeGatedMerge(32, {
    allowTriadArbiterAttestation: true,
    gateCheckFn: () => ({ prNumber: 32, prState: 'OPEN', baseRefName: 'main', headRefName: 'zephyr/hd06-test', title: 'chore(governance): test', headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: true }),
    mergeExecFn: (num, sha) => { receivedSha = sha; return `merged #${num}`; }
  });
  assert.equal(liveRes.merged, true);
  assert.equal(liveRes.blocked, false);
  assert.equal(receivedSha, HEAD_SHA);
});

// 37. HD-2026-12-25-05: syncCoordinationState persists live mainSha, openPrSummary, and auditedShas
test('HD-2026-12-25-05: syncCoordinationState persists live mainSha, open PRs, and verified auditedShas', () => {
  const state = orch.createInitialState();
  const next = orch.syncCoordinationState(state, {
    mainSha: HEAD_SHA,
    codexLimitDetected: true,
    openPrs: [
      { number: 32, headSha: PRIOR_SHA, ciState: 'passed', auditorStatus: 'clean', arbiterVerdict: 'VERIFIED' },
      { number: 31, headSha: NEXT_SHA, ciState: 'passed', auditorStatus: 'none', arbiterVerdict: 'none' }
    ]
  });
  assert.equal(next.mainSha, HEAD_SHA);
  assert.equal(next.providers.codex.quotaExhausted, true);
  assert.equal(next.auditedShas[32], PRIOR_SHA);
  assert.equal(next.auditedShas[31], undefined);
  assert.equal(next.openPrSummary.length, 2);
});

// 38. Falsification (AUD-PR32-001 / ARB-PR32-P1-01): syncCoordinationState does NOT strand actionable PRs in NOOP
test('Falsification: syncCoordinationState clears lastStateDigest when actionable work exists so planNextAction does not NOOP', () => {
  const snapshot = {
    mainSha: HEAD_SHA,
    codexLimitDetected: true,
    openPrs: [{ number: 31, headSha: NEXT_SHA, ciState: 'passed', auditorStatus: 'none', arbiterVerdict: 'none' }],
    nextEligibleTask: null
  };
  const synced = orch.syncCoordinationState(orch.createInitialState(), snapshot);
  assert.equal(synced.lastStateDigest, null);
  const nextPlan = orch.planNextAction(snapshot, synced, { allowTriadArbiterAttestation: true });
  assert.equal(nextPlan.action, 'AUDIT_PR');
});

// 39. Falsification (AUD-PR32-004): executeGatedMerge blocks non-OPEN and draft PRs
test('Falsification: executeGatedMerge blocks CLOSED, MERGED, and draft PRs', () => {
  const closedRes = orch.executeGatedMerge(32, {
    dryRun: true,
    allowTriadArbiterAttestation: true,
    gateCheckFn: () => ({ prNumber: 32, prState: 'CLOSED', isDraft: false, headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: true })
  });
  const draftRes = orch.executeGatedMerge(32, {
    dryRun: true,
    allowTriadArbiterAttestation: true,
    gateCheckFn: () => ({ prNumber: 32, prState: 'OPEN', isDraft: true, headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: true })
  });
  assert.equal(closedRes.blocked, true);
  assert.equal(draftRes.blocked, true);
});

// 40. Falsification (SYS-009): edited Agent B / Agent C comments (updated_at !== created_at) fail closed
test('Falsification (SYS-009): edited audit/verdict comments fail closed and cannot override newer blocker via updated_at', () => {
  const priorBlocker = makeAgentBReportComment(
    { reportId: 'AUD-SYS009-BLK', reviewedHeadSha: PRIOR_SHA, status: 'findings_raised', findings: [{ id: 'F1', severity: 'P1' }] },
    { id: 6001, created_at: '2026-12-24T19:50:00Z', updated_at: '2026-12-24T19:50:00Z' }
  );
  const editedCleanB = makeAgentBReportComment(
    { reportId: 'AUD-SYS009-ED' },
    { id: 6002, created_at: '2026-12-24T19:40:00Z', updated_at: '2026-12-24T19:59:00Z' }
  );
  const cleanC = makeAgentCVerdictComment(
    { verdictId: 'ARB-SYS009-OK' },
    { id: 6003, created_at: '2026-12-24T19:58:00Z', updated_at: '2026-12-24T19:58:00Z' }
  );
  assert.equal(gate(makeBasePayload({ allowTriadArbiterAttestation: true, comments: [priorBlocker, editedCleanB, cleanC] })), false);

  const editedCleanC = makeAgentCVerdictComment(
    { verdictId: 'ARB-SYS009-ED' },
    { id: 6004, created_at: '2026-12-24T19:55:00Z', updated_at: '2026-12-24T19:56:00Z' }
  );
  assert.equal(gate(makeBasePayload({ allowTriadArbiterAttestation: true, comments: [makeAgentBReportComment(), editedCleanC] })), false);
});

// 41. Falsification (SYS-010): same_account_attestation cannot falsely claim cross_provider_verified
test('Falsification (SYS-010): same_account_attestation claiming cross_provider_verified fails closed even with distinct providers', () => {
  const spoofedLevel = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [
      makeAgentBReportComment(),
      makeAgentCVerdictComment({
        attestationType: 'same_account_attestation',
        independenceLevel: 'cross_provider_verified',
        modelProvider: 'anthropic-claude',
        builderModelProvider: 'google-antigravity'
      })
    ]
  });
  assert.equal(gate(spoofedLevel), false);

  const externalAuditorId = 777001;
  const legitimateExternal = makeBasePayload({
    trustedAuditorId: externalAuditorId,
    allowTriadArbiterAttestation: true,
    comments: [
      makeAgentBReportComment(),
      makeAgentCVerdictComment(
        {
          attestationType: 'authenticated_external',
          independenceLevel: 'cross_provider_verified',
          modelProvider: 'anthropic-claude',
          builderModelProvider: 'google-antigravity'
        },
        {
          user: { login: 'external-arbiter', id: externalAuditorId, type: 'User' },
          author_association: 'COLLABORATOR'
        }
      )
    ]
  });
  assert.equal(gate(legitimateExternal), true);
});

// 42. Falsification (SYS-011): case-insensitive P0/P1/BLOCKER/MAJOR inline comment detection
test('Falsification (SYS-011): lowercase p1/p0/blocker/major inline comments block merge', () => {
  for (const text of ['p1 regression: off-by-one', 'p0 security bypass', 'major data loss risk', 'blocker: crashes']) {
    const inline = {
      id: 6100,
      user: { login: 'Z3PHYR-LABS', id: OWNER_ID, type: 'User' },
      author_association: 'OWNER',
      commit_id: HEAD_SHA,
      created_at: '2026-12-24T19:56:00Z',
      body: text
    };
    const payload = makeBasePayload({
      allowTriadArbiterAttestation: true,
      comments: [makeAgentBReportComment(), makeAgentCVerdictComment()],
      reviewComments: [inline]
    });
    assert.equal(gate(payload), false, `Expected "${text}" to fail closed`);
  }
});

// 43. Falsification (SYS-012): old usage-limit notice cannot clear post-reset Codex finding
test('Falsification (SYS-012): stale Codex usage-limit notice cannot clear newer post-reset Codex P1 or failure', () => {
  const oldLimit = makeCodexLimitComment('2026-12-24T19:40:09Z');
  const postResetInline = {
    id: 6200,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    commit_id: PRIOR_SHA,
    original_commit_id: PRIOR_SHA,
    created_at: '2026-12-24T19:45:00Z',
    body: '![P1 Badge] Post-reset real defect'
  };
  const payload = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [oldLimit, makeAgentBReportComment(), makeAgentCVerdictComment({ clearedFindingIds: ['6200'] })],
    reviewComments: [postResetInline]
  });
  assert.equal(gate(payload), false);

  const postResetFailed = makeCodexFailedStateComment('2026-12-24T19:46:00Z');
  const payloadFailed = makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [oldLimit, postResetFailed, makeAgentBReportComment(), makeAgentCVerdictComment()]
  });
  assert.equal(gate(payloadFailed), false);
});

// 44. Falsification (SYS-013, SYS-003, SYS-004): required prHeadSha/currentHeadSha, baseRefName, trustedCiAppId, windows matrix, skipped check
test('Falsification (SYS-003/SYS-004/SYS-013): strict SHA presence, baseRefName=main, app.id=15368, windows matrix, and no skipped required check', () => {
  const baseComments = [makeAgentBReportComment(), makeAgentCVerdictComment()];
  assert.equal(gate(makeBasePayload({ prHeadSha: undefined, allowTriadArbiterAttestation: true, comments: baseComments })), false);
  assert.equal(gate(makeBasePayload({ currentHeadSha: undefined, allowTriadArbiterAttestation: true, comments: baseComments })), false);
  assert.equal(gate(makeBasePayload({ baseRefName: 'develop', allowTriadArbiterAttestation: true, comments: baseComments })), false);
  assert.equal(gate(makeBasePayload({ baseRefName: 'main', allowTriadArbiterAttestation: true, comments: baseComments })), true);

  // Non-15368 app.id fails closed when trustedCiAppId is set
  const spoofedApp = makeBasePayload({
    trustedCiAppId: 15368,
    ciChecks: [
      { name: 'core', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 99999 } },
      { name: 'accounting', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 15368 } },
      { name: 'browser', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 15368 } }
    ],
    allowTriadArbiterAttestation: true,
    comments: baseComments
  });
  assert.equal(gate(spoofedApp), false);

  const trustedApp = makeBasePayload({
    trustedCiAppId: 15368,
    ciChecks: [
      { name: 'core', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 15368 } },
      { name: 'accounting', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 15368 } },
      { name: 'browser', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 15368 } }
    ],
    allowTriadArbiterAttestation: true,
    comments: baseComments
  });
  assert.equal(gate(trustedApp), true);

  // Skipped required check fails closed
  const skippedRequired = makeBasePayload({
    ciChecks: [
      { name: 'core', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success' },
      { name: 'accounting', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success' },
      { name: 'browser', head_sha: HEAD_SHA, status: 'completed', conclusion: 'skipped' }
    ],
    allowTriadArbiterAttestation: true,
    comments: baseComments
  });
  assert.equal(gate(skippedRequired), false);

  // REQUIRED_CI_CHECKS must contain all 3 Windows matrix checks
  for (const w of ['windows (foundry)', 'windows (dimension)', 'windows (reality)']) {
    assert.ok(orch.REQUIRED_CI_CHECKS.includes(w), `Missing ${w} in REQUIRED_CI_CHECKS`);
  }
  const missingWinReality = makeBasePayload({
    requiredCiChecks: orch.REQUIRED_CI_CHECKS,
    ciChecks: orch.REQUIRED_CI_CHECKS
      .filter(name => name !== 'windows (reality)')
      .map(name => ({ name, head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 15368 } })),
    trustedCiAppId: 15368,
    allowTriadArbiterAttestation: true,
    comments: baseComments
  });
  assert.equal(gate(missingWinReality), false);
});

// 45. Falsification (SYS-042): protocolVersion and clearedFindingIds validation in Arbiter verdict
test('Falsification (SYS-042): invalid protocolVersion, non-array clearedFindingIds, or stale auditorReviewedHeadSha fail closed', () => {
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeAgentBReportComment(), makeAgentCVerdictComment({ protocolVersion: '2.1' })]
  })), false);
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeAgentBReportComment(), makeAgentCVerdictComment({ clearedFindingIds: '5048955846' })]
  })), false);
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeAgentBReportComment(), makeAgentCVerdictComment({ auditorReviewedHeadSha: PRIOR_SHA })]
  })), false);
});

// 46. Falsification (SYS-043): security_review failure under quota exhaustion requires explicit enumeration
test('Falsification (SYS-043): quota-period Codex security_review failure requires explicit clearedFindingIds enumeration', () => {
  const secFail = {
    id: 6300,
    user: { login: 'chatgpt-codex-connector[bot]', id: BOT_ID, type: 'Bot' },
    created_at: '2026-12-24T19:40:07Z',
    body: `<!-- codex-review-state:v1 {"security_review":{"commit_sha":"${HEAD_SHA}","has_any_findings":true,"has_unresolved_findings":true,"status":"failed"}} -->`
  };
  const limit = makeCodexLimitComment('2026-12-24T19:40:09Z');
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [secFail, limit, makeAgentBReportComment(), makeAgentCVerdictComment({ clearedFindingIds: [] })]
  })), false);
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [secFail, limit, makeAgentBReportComment(), makeAgentCVerdictComment({ clearedFindingIds: [`security_review:${HEAD_SHA}`] })]
  })), true);
});

// 47. Falsification (SYS-013): extractCiState requires explicit SUCCESS
test('Falsification (SYS-013): extractCiState marks STARTUP_FAILURE, STALE, NEUTRAL as failed', () => {
  assert.equal(typeof orch.extractCiState, 'function', 'extractCiState must be exported');
  for (const bad of ['STARTUP_FAILURE', 'STALE', 'NEUTRAL', 'FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED']) {
    assert.equal(orch.extractCiState([{ status: 'COMPLETED', conclusion: bad }]), 'failed', `Expected ${bad} -> failed`);
  }
  assert.equal(orch.extractCiState([{ status: 'IN_PROGRESS', conclusion: null }], []), 'pending');
  assert.equal(orch.extractCiState([{ status: 'COMPLETED', conclusion: 'SUCCESS' }], []), 'passed');
  assert.equal(orch.extractCiState([{ __typename: 'StatusContext', state: 'FAILURE' }], []), 'failed');
  assert.equal(orch.extractCiState([{ __typename: 'StatusContext', state: 'SUCCESS' }], []), 'passed');
});

// 48. Falsification (SYS-015): codex quotaExhausted preserved until resetAt even with empty openPrs
test('Falsification (SYS-015): syncCoordinationState preserves codex.quotaExhausted until resetAt and defaults Path C false', () => {
  const state = orch.createInitialState();
  state.providers.codex.quotaExhausted = true;
  state.providers.codex.resetAt = '2026-12-26T22:04:00Z';

  const beforeReset = orch.syncCoordinationState(
    state,
    { mainSha: HEAD_SHA, codexLimitDetected: false, openPrs: [] },
    { nowMs: Date.parse('2026-12-25T10:00:00Z') }
  );
  assert.equal(beforeReset.providers.codex.quotaExhausted, true);

  const afterReset = orch.syncCoordinationState(
    state,
    { mainSha: HEAD_SHA, codexLimitDetected: false, openPrs: [] },
    { nowMs: Date.parse('2026-12-27T00:00:00Z') }
  );
  assert.equal(afterReset.providers.codex.quotaExhausted, false);

  // Default allowTriadArbiterAttestation MUST be false (fail-closed)
  const snapVerified = {
    mainSha: HEAD_SHA,
    codexLimitDetected: true,
    openPrs: [{ number: 34, headSha: HEAD_SHA, ciState: 'passed', auditorStatus: 'clean', arbiterVerdict: 'VERIFIED', isDraft: false }],
    nextEligibleTask: null
  };
  const synced = orch.syncCoordinationState(state, snapVerified, { nowMs: Date.parse('2026-12-25T10:00:00Z') });
  assert.equal(synced.lastStateDigest, orch.computeStateDigest(snapVerified), 'Without Path C opt-in, verified PR cannot merge so previewPlan is NOOP');
});

// 49. Falsification (SYS-015): parsePrCommentsSnapshot detects conflicts and rejects edited/invalid comments
test('Falsification (SYS-015): parsePrCommentsSnapshot detects conflicting exact-head reports and rejects edited comments', () => {
  const cleanB = makeAgentBReportComment({ reportId: 'AUD-C1', status: 'clean' }, { id: 7001 });
  const blkB = makeAgentBReportComment({ reportId: 'AUD-C2', status: 'findings_raised', findings: [{ id: 'X', severity: 'P1' }] }, { id: 7002 });
  const resConflict = orch.parsePrCommentsSnapshot([cleanB, blkB, makeAgentCVerdictComment()], 27, HEAD_SHA);
  assert.equal(resConflict.auditorStatus, 'conflict');
  assert.equal(resConflict.hasConflict, true);

  const editedB = makeAgentBReportComment({ reportId: 'AUD-ED' }, { id: 7003, created_at: '2026-12-24T19:50:00Z', updated_at: '2026-12-24T19:51:00Z' });
  const resEdited = orch.parsePrCommentsSnapshot([editedB, makeAgentCVerdictComment()], 27, HEAD_SHA);
  assert.equal(resEdited.auditorStatus, 'conflict');
  assert.equal(resEdited.hasConflict, true);
});

// 50. Falsification (SYS-038, SYS-039, SYS-044): MERGE_PR, PROMOTE_DRAFT, FIX_MAIN_CI, parallel initial audit, synthetic disclaimer
test('Falsification (SYS-038/SYS-039/SYS-044): MERGE_PR, PROMOTE_DRAFT, FIX_MAIN_CI, parallel audit resume, and synthetic quota disclaimer', () => {
  assert.ok(orch.ENGINEERING_CYCLE_STEPS.includes('4a_auditor_initial'));
  assert.ok(orch.ENGINEERING_CYCLE_STEPS.includes('4b_arbiter_initial'));

  const state = orch.createInitialState();
  state.providers.codex.quotaExhausted = true;
  state.providers.codex.resetAt = '2026-12-26T22:04:00Z';

  const mergeSnap = {
    mainSha: HEAD_SHA,
    openPrs: [{ number: 34, headSha: HEAD_SHA, isDraft: false, ciState: 'passed', auditorStatus: 'clean', arbiterVerdict: 'VERIFIED' }],
    nextEligibleTask: null
  };
  assert.equal(orch.planNextAction(mergeSnap, state, { allowTriadArbiterAttestation: true }).action, 'MERGE_PR');

  const draftSnap = {
    mainSha: HEAD_SHA,
    openPrs: [{ number: 34, headSha: HEAD_SHA, isDraft: true, ciState: 'pending', auditorStatus: 'none', arbiterVerdict: 'none' }],
    nextEligibleTask: null
  };
  assert.equal(orch.planNextAction(draftSnap, state, { allowTriadArbiterAttestation: true }).action, 'PROMOTE_DRAFT');

  const redMainSnap = {
    mainSha: HEAD_SHA,
    mainCiState: 'failed',
    openPrs: [],
    nextEligibleTask: null
  };
  assert.equal(orch.planNextAction(redMainSnap, state, { allowTriadArbiterAttestation: true }).action, 'FIX_MAIN_CI');

  orch.recordHandoff(state, {
    prNumber: 34,
    headSha: HEAD_SHA,
    fromAgent: 'zephyr-principal-builder',
    toAgent: 'zephyr-adversarial-auditor+zephyr-final-arbiter',
    stage: '3_automated_ci',
    summary: 'CI green'
  });
  const parallelPlan = orch.planNextAction(
    { mainSha: HEAD_SHA, openPrs: [{ number: 34, headSha: HEAD_SHA, isDraft: false, ciState: 'passed', auditorStatus: 'none', arbiterVerdict: 'none' }] },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(parallelPlan.action, 'RESUME_PARALLEL_AUDIT');
  assert.equal(parallelPlan.agent, 'zephyr-adversarial-auditor+zephyr-final-arbiter');

  const savings = orch.estimateQuotaSavings();
  assert.equal(savings.syntheticModelOnly, true);
});

// 51. Falsification (SYS-040): real checkGateForPr integration test with injected apiFn
test('Falsification (SYS-040): checkGateForPr enforces baseRefName, app.id 15368, commitStatuses (excluding self), and skipped checks', () => {
  const allChecks = orch.REQUIRED_CI_CHECKS.map(name => ({
    name,
    head_sha: HEAD_SHA,
    status: 'completed',
    conclusion: 'success',
    app: { id: 15368 }
  }));
  const makeApiFn = ({ baseRefName = 'main', checks = allChecks, statuses = [], liveHead = HEAD_SHA } = {}) => {
    let viewCalls = 0;
    return args => {
      if (args[0] === 'pr' && args[1] === 'view') {
        viewCalls += 1;
        return { number: 34, headRefOid: viewCalls === 1 ? HEAD_SHA : liveHead, baseRefName, state: 'OPEN', isDraft: false };
      }
      const ep = args[args.length - 1];
      if (ep.includes('/issues/34/comments')) {
        return [[makeAgentBReportComment({ prNumber: 34 }), makeAgentCVerdictComment({ prNumber: 34 })]];
      }
      if (ep.includes('/pulls/34/reviews')) return [[]];
      if (ep.includes('/pulls/34/comments')) return [[]];
      if (ep.includes('/check-runs')) return [{ check_runs: checks }];
      if (ep.includes('/status')) return { statuses };
      throw new Error(`Unexpected endpoint: ${ep}`);
    };
  };

  // Passing case (even if self zephyr-review-gate status was previously failure!)
  const okRes = orch.checkGateForPr(34, {
    allowTriadArbiterAttestation: true,
    apiFn: makeApiFn({ statuses: [{ context: 'zephyr-review-gate', state: 'failure' }] })
  });
  assert.equal(okRes.gatePassed, true);
  assert.equal(okRes.baseRefName, 'main');

  // Non-main baseRefName blocked
  const badBase = orch.checkGateForPr(34, {
    allowTriadArbiterAttestation: true,
    apiFn: makeApiFn({ baseRefName: 'feature' })
  });
  assert.equal(badBase.gatePassed, false);

  // External failing commit status blocked
  const badStatus = orch.checkGateForPr(34, {
    allowTriadArbiterAttestation: true,
    apiFn: makeApiFn({ statuses: [{ context: 'external-security', state: 'failure' }] })
  });
  assert.equal(badStatus.gatePassed, false);

  // Skipped required check blocked
  const skippedCheck = orch.checkGateForPr(34, {
    allowTriadArbiterAttestation: true,
    apiFn: makeApiFn({ checks: allChecks.map(c => c.name === 'windows (reality)' ? { ...c, conclusion: 'skipped' } : c) })
  });
  assert.equal(skippedCheck.gatePassed, false);

  // Non-15368 app.id blocked
  const badApp = orch.checkGateForPr(34, {
    allowTriadArbiterAttestation: true,
    apiFn: makeApiFn({ checks: allChecks.map(c => c.name === 'core' ? { ...c, app: { id: 42 } } : c) })
  });
  assert.equal(badApp.gatePassed, false);

  // TOCTOU head drift blocked
  const drifted = orch.checkGateForPr(34, {
    allowTriadArbiterAttestation: true,
    apiFn: makeApiFn({ liveHead: NEXT_SHA })
  });
  assert.equal(drifted.gatePassed, false);
});

// 52. Falsification (AUD-PR34-003 / ARB-PR34-002): Cross-VM durable state & atomic lease via zephyr-state orphan branch
test('Falsification (AUD-PR34-003/ARB-PR34-002): two fresh clones coordinate atomic lease lock and durable state via zephyr-state without dirtying main', () => {
  assert.equal(typeof orch.acquireDistributedLock, 'function', 'acquireDistributedLock must be exported');
  assert.equal(typeof orch.releaseDistributedLock, 'function', 'releaseDistributedLock must be exported');
  assert.equal(typeof orch.syncRemoteStateBranch, 'function', 'syncRemoteStateBranch must be exported');
  assert.equal(typeof orch.loadRemoteStateBranch, 'function', 'loadRemoteStateBranch must be exported');

  const { execFileSync } = require('node:child_process');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-dist-'));
  try {
    const bareDir = path.join(tmpRoot, 'remote.git');
    const cloneA = path.join(tmpRoot, 'clone-a');
    const cloneB = path.join(tmpRoot, 'clone-b');
    execFileSync('git', ['init', '--bare', '-b', 'main', bareDir]);
    execFileSync('git', ['init', '-b', 'main', cloneA]);
    fs.writeFileSync(path.join(cloneA, 'README.md'), 'zephyr test\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: cloneA });
    execFileSync('git', [
      '-c', 'user.name=test', '-c', 'user.email=test@zephyr-labs.local',
      'commit', '-m', 'init main'
    ], { cwd: cloneA });
    execFileSync('git', ['remote', 'add', 'origin', bareDir], { cwd: cloneA });
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: cloneA });
    execFileSync('git', ['clone', '-b', 'main', bareDir, cloneB]);

    const t0 = Date.parse('2026-12-25T02:00:00Z');
    const lockA = orch.acquireDistributedLock({ repoDir: cloneA, owner: 'vm-A', nowMs: t0, ttlMs: 60000 });
    assert.equal(lockA.acquired, true);

    // Clone B sees active lease -> blocked
    const lockBBlocked = orch.acquireDistributedLock({ repoDir: cloneB, owner: 'vm-B', nowMs: t0 + 5000, ttlMs: 60000 });
    assert.equal(lockBBlocked.acquired, false);
    assert.equal(lockBBlocked.reason, 'LOCK_HELD');

    // Clone A persists handoffs, activeRounds, and lastStateDigest on zephyr-state
    const stateA = orch.createInitialState();
    orch.recordHandoff(stateA, {
      prNumber: 34,
      headSha: HEAD_SHA,
      fromAgent: 'zephyr-principal-builder',
      toAgent: 'zephyr-adversarial-auditor+zephyr-final-arbiter',
      stage: '3_automated_ci',
      summary: 'CI green on PR #34'
    });
    const snap = {
      mainSha: HEAD_SHA,
      openPrs: [{ number: 34, headSha: HEAD_SHA, isDraft: false, ciState: 'passed', auditorStatus: 'clean', arbiterVerdict: 'VERIFIED' }],
      nextEligibleTask: null
    };
    stateA.lastStateDigest = orch.computeStateDigest(snap);
    const released = orch.releaseDistributedLock({ repoDir: cloneA, owner: 'vm-A', state: stateA });
    assert.equal(released.released, true);

    // main working trees remain completely clean
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: cloneA, encoding: 'utf8' }).trim(), '');
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: cloneB, encoding: 'utf8' }).trim(), '');

    // Clone B recovers exact handoffs, activeRounds, and lastStateDigest -> NOOP
    const remoteB = orch.loadRemoteStateBranch({ repoDir: cloneB });
    assert.equal(remoteB.exists, true);
    assert.equal(remoteB.lease, null);
    assert.equal(remoteB.state.handoffs.length, 1);
    assert.equal(remoteB.state.activeRounds['pr-34'].headSha, HEAD_SHA);
    assert.equal(remoteB.state.lastStateDigest, stateA.lastStateDigest);
    assert.equal(orch.planNextAction({ mainSha: HEAD_SHA, openPrs: [] }, { ...remoteB.state, activeRounds: {} }).action, 'NOOP');

    // Verify Clone B can acquire lock after release
    const lockBAfter = orch.acquireDistributedLock({ repoDir: cloneB, owner: 'vm-B', nowMs: t0 + 10000, ttlMs: 60000 });
    assert.equal(lockBAfter.acquired, true);

    // Verify CAS conflict rejects stale parentSha non-force push
    const stalePush = orch.syncRemoteStateBranch({
      repoDir: cloneA,
      state: stateA,
      lease: { owner: 'vm-A-stale', acquiredAtMs: t0, expiresAtMs: t0 + 60000 },
      parentSha: remoteB.parentSha
    });
    assert.equal(stalePush.ok, false);
    assert.equal(stalePush.conflict, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// 53. Falsification (AUD-PR34-005 / ARB-PR34-003): parsePrCommentsSnapshot blocks clean/VERIFIED with blocking findings, bad Arbiter fields, and collaborator blockers
test('Falsification (AUD-PR34-005/ARB-PR34-003): parsePrCommentsSnapshot rejects clean+P1, invalid Arbiter identity/provider, and respects collaborator blockers', () => {
  const cleanWithP1B = makeAgentBReportComment({ status: 'clean', findings: [{ id: 'F1', severity: 'P1' }] }, { id: 8001 });
  assert.equal(orch.parsePrCommentsSnapshot([cleanWithP1B], 27, HEAD_SHA).auditorStatus, 'conflict');

  const verifiedWithP0C = makeAgentCVerdictComment({ verdict: 'VERIFIED', findings: [{ id: 'F2', severity: ' p0 ' }] }, { id: 8002 });
  assert.equal(orch.parsePrCommentsSnapshot([verifiedWithP0C], 27, HEAD_SHA).arbiterVerdict, 'conflict');

  const badBuilderC = makeAgentCVerdictComment({ builderIdentity: 'someone-else' }, { id: 8003 });
  assert.equal(orch.parsePrCommentsSnapshot([badBuilderC], 27, HEAD_SHA).arbiterVerdict, 'conflict');

  const badFamilyC = makeAgentCVerdictComment({ modelFamily: '' }, { id: 8004 });
  assert.equal(orch.parsePrCommentsSnapshot([badFamilyC], 27, HEAD_SHA).arbiterVerdict, 'conflict');

  const staleAudShaC = makeAgentCVerdictComment({ auditorReviewedHeadSha: PRIOR_SHA }, { id: 8005 });
  assert.equal(orch.parsePrCommentsSnapshot([staleAudShaC], 27, HEAD_SHA).arbiterVerdict, 'conflict');

  const collabBlocker = makeAgentBReportComment(
    { reportId: 'COLLAB-BLK', status: 'findings_raised', findings: [{ id: 'CB1', severity: 'P1' }] },
    { id: 8006, user: { login: 'collab-user', id: 555123, type: 'User' }, author_association: 'COLLABORATOR' }
  );
  const resCollabBlk = orch.parsePrCommentsSnapshot([collabBlocker], 27, HEAD_SHA);
  assert.equal(resCollabBlk.auditorStatus, 'findings_raised');

  const collabClean = makeAgentBReportComment(
    { reportId: 'COLLAB-OK', status: 'clean', findings: [] },
    { id: 8007, user: { login: 'collab-user', id: 555123, type: 'User' }, author_association: 'COLLABORATOR' }
  );
  const resCollabClean = orch.parsePrCommentsSnapshot([collabClean], 27, HEAD_SHA);
  assert.equal(resCollabClean.auditorStatus, 'none');
});

// 54. Falsification (AUD-PR34-006 / ARB-PR34-004): extractCiState rejects skipped required checks & containment suppresses BUILD_MILESTONE
test('Falsification (AUD-PR34-006/ARB-PR34-004): extractCiState fails skipped required checks and containmentActive suppresses BUILD_MILESTONE', () => {
  const skippedWin = [{ name: 'core', status: 'COMPLETED', conclusion: 'SUCCESS' }, { name: 'windows (reality)', status: 'COMPLETED', conclusion: 'SKIPPED' }];
  assert.equal(orch.extractCiState(skippedWin, orch.REQUIRED_CI_CHECKS), 'failed');

  const state = orch.createInitialState();
  state.providers.codex.quotaExhausted = true;
  state.providers.codex.resetAt = '2026-12-26T22:04:00Z';
  const containedSnap = {
    mainSha: HEAD_SHA,
    containmentActive: true,
    openPrs: [],
    nextEligibleTask: { id: 'foundry-7', product: 'foundry' },
    nextRemediationStage: { stage: 4, openCount: 6, issueIds: ['SYS-005', 'SYS-006'] }
  };
  const plan = orch.planNextAction(containedSnap, state, { allowTriadArbiterAttestation: true });
  assert.notEqual(plan.action, 'BUILD_MILESTONE');
  assert.equal(plan.action, 'REMEDIATE_STAGE');
});

// 55. Falsification (AUD-PR34-007): parallel 4a/4b completion tracking
test('Falsification (AUD-PR34-007): 4b completing first still dispatches 4a and 4a completing first dispatches 4b', () => {
  const state = orch.createInitialState();
  orch.recordHandoff(state, {
    prNumber: 34, headSha: HEAD_SHA,
    fromAgent: 'zephyr-principal-builder', toAgent: 'zephyr-adversarial-auditor+zephyr-final-arbiter',
    stage: '3_automated_ci', summary: 'CI green'
  });
  orch.recordHandoff(state, {
    prNumber: 34, headSha: HEAD_SHA,
    fromAgent: 'zephyr-final-arbiter', toAgent: 'orchestrator',
    stage: '4b_arbiter_initial', summary: 'Agent C initial done'
  });
  assert.equal(state.activeRounds['pr-34'].initialAuditCompleted.arbiter, true);
  assert.equal(state.activeRounds['pr-34'].initialAuditCompleted.auditor, false);
  assert.notEqual(state.activeRounds['pr-34'].currentStep, '5_builder_remediate');
  const snap = { mainSha: HEAD_SHA, openPrs: [{ number: 34, headSha: HEAD_SHA, isDraft: false, ciState: 'passed', auditorStatus: 'none', arbiterVerdict: 'VERIFIED' }] };
  const planNeedsB = orch.planNextAction(snap, state, { allowTriadArbiterAttestation: true });
  assert.equal(planNeedsB.action, 'RESUME_AUDITOR_INITIAL');
  assert.equal(planNeedsB.agent, 'zephyr-adversarial-auditor');

  // Now simulate 4a completing first on PR #35
  orch.recordHandoff(state, {
    prNumber: 35, headSha: HEAD_SHA,
    fromAgent: 'zephyr-principal-builder', toAgent: 'zephyr-adversarial-auditor+zephyr-final-arbiter',
    stage: '3_automated_ci', summary: 'CI green'
  });
  orch.recordHandoff(state, {
    prNumber: 35, headSha: HEAD_SHA,
    fromAgent: 'zephyr-adversarial-auditor', toAgent: 'orchestrator',
    stage: '4a_auditor_initial', summary: 'Agent B initial done'
  });
  const snap35 = { mainSha: HEAD_SHA, openPrs: [{ number: 35, headSha: HEAD_SHA, isDraft: false, ciState: 'passed', auditorStatus: 'clean', arbiterVerdict: 'none' }] };
  const planNeedsC = orch.planNextAction(snap35, state, { allowTriadArbiterAttestation: true });
  assert.equal(planNeedsC.action, 'RESUME_ARBITER_INITIAL');
  assert.equal(planNeedsC.agent, 'zephyr-final-arbiter');
});

// 56. Falsification (AUD-PR34-008 / AUD-PR34-009 / ARB-PR34-005): trimmed severity, exact protocolVersion '3.4', requireBaseMain, malformed statuses, stale baseRefName
test('Falsification (AUD-PR34-008/009/ARB-PR34-005): trimmed severity, exact protocolVersion 3.4, requireBaseMain, malformed statuses, and live baseRefName only', () => {
  // Whitespace-padded severity ' P1 ' must block
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeAgentBReportComment({ status: 'clean', findings: [{ id: 'W1', severity: ' P1 ' }] }), makeAgentCVerdictComment()]
  })), false);

  // protocolVersion '3.5' must fail closed (exact '3.4' required)
  assert.equal(gate(makeBasePayload({
    allowTriadArbiterAttestation: true,
    comments: [makeAgentBReportComment(), makeAgentCVerdictComment({ protocolVersion: '3.5' })]
  })), false);

  // requireBaseMain: true rejects omitted baseRefName
  assert.equal(gate(makeBasePayload({
    requireBaseMain: true,
    baseRefName: undefined,
    allowTriadArbiterAttestation: true,
    comments: [makeAgentBReportComment(), makeAgentCVerdictComment()]
  })), false);

  // checkGateForPr fails closed on malformed combinedStatus or stale baseRefName
  const allChecks = orch.REQUIRED_CI_CHECKS.map(name => ({ name, head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 15368 } }));
  const badStatusesRes = orch.checkGateForPr(34, {
    allowTriadArbiterAttestation: true,
    apiFn: (() => {
      return args => {
        if (args[0] === 'pr') return { number: 34, headRefOid: HEAD_SHA, baseRefName: 'main', state: 'OPEN', isDraft: false };
        const ep = args[args.length - 1];
        if (ep.includes('/issues/34/comments')) return [[makeAgentBReportComment({ prNumber: 34 }), makeAgentCVerdictComment({ prNumber: 34 })]];
        if (ep.includes('/check-runs')) return [{ check_runs: allChecks }];
        if (ep.includes('/status')) return { statuses: [null] };
        return [[]];
      };
    })()
  });
  assert.equal(badStatusesRes.gatePassed, false);
  assert.equal(badStatusesRes.ciPassed, false);

  const staleBaseRes = orch.checkGateForPr(34, {
    allowTriadArbiterAttestation: true,
    apiFn: (() => {
      let n = 0;
      return args => {
        if (args[0] === 'pr') {
          n += 1;
          return n === 1
            ? { number: 34, headRefOid: HEAD_SHA, baseRefName: 'main', state: 'OPEN', isDraft: false }
            : { number: 34, headRefOid: HEAD_SHA, baseRefName: undefined, state: 'OPEN', isDraft: false };
        }
        const ep = args[args.length - 1];
        if (ep.includes('/issues/34/comments')) return [[makeAgentBReportComment({ prNumber: 34 }), makeAgentCVerdictComment({ prNumber: 34 })]];
        if (ep.includes('/check-runs')) return [{ check_runs: allChecks }];
        if (ep.includes('/status')) return { statuses: [] };
        return [[]];
      };
    })()
  });
  assert.equal(staleBaseRes.gatePassed, false);
});

// 57. Falsification (AUD-PR34-010 / ARB-PR34-006): verify-governance-sync catches widened directives, quoted @v4, missing cards array, and review-gate workflow invariants
test('Falsification (AUD-PR34-010/ARB-PR34-006): verify-governance-sync catches post/invoke @codex review, quoted actions, missing INDEX cards, and split concurrency', () => {
  const gov = require('./verify-governance-sync.cjs');
  assert.ok(gov.hasUnnegatedMandatoryCodexDirective('Always post `@codex review` after pushing.'));
  assert.ok(gov.hasUnnegatedMandatoryCodexDirective('Require `@codex review` before merge.'));
  assert.equal(gov.hasUnnegatedMandatoryCodexDirective('Do not post `@codex review` while quota is exhausted.'), null);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-gov-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.github', 'workflows'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'docs', 'engineering'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'docs', 'intelligence'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.agents', 'skills', 'zephyr-engineering'), { recursive: true });
    for (const rel of ['AGENTS.md', 'GEMINI.md', 'docs/engineering/AGENTS_TRIAD.md', '.agents/skills/zephyr-engineering/SKILL.md']) {
      fs.writeFileSync(path.join(tmpDir, rel), 'HD-2026-12-25-06 ok\n', 'utf8');
    }
    fs.writeFileSync(path.join(tmpDir, '.github', 'workflows', 'zephyr-review-gate.yml'), [
      'on:',
      '  pull_request_target:',
      '    types: [opened]',
      'concurrency:',
      '  group: split-${{ github.event.workflow_run.head_sha }}',
      'jobs:',
      '  g:',
      '    steps:',
      '      - uses: "actions/checkout@v4"',
      '        with:',
      '          ref: ${{ github.event.repository.default_branch }}'
    ].join('\n'), 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'docs', 'intelligence', 'INDEX.json'), JSON.stringify({ schemaVersion: 1 }), 'utf8');
    const res = gov.validateGovernanceSync(tmpDir);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some(e => e.includes('pull_request_review_comment')));
    assert.ok(res.errors.some(e => e.includes('zephyr-review-gate-eval')));
    assert.ok(res.errors.some(e => e.includes('actions/checkout@v4')));
    assert.ok(res.errors.some(e => e.includes('cards')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// 58. Falsification (AUD-PR34-R2-001 / ARB-PR34-R2-001): Real CLI `plan` across two fresh clones via zephyr-state
test('Falsification (AUD-PR34-R2-001/ARB-PR34-R2-001): spawned orchestrator.cjs plan uses zephyr-state across two clones with stubbed gh', () => {
  const { execFileSync } = require('node:child_process');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-cli-dist-'));
  try {
    const bareDir = path.join(tmpRoot, 'remote.git');
    const cloneA = path.join(tmpRoot, 'clone-a');
    const cloneB = path.join(tmpRoot, 'clone-b');
    const binDir = path.join(tmpRoot, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const stubGh = path.join(binDir, 'gh');
    fs.writeFileSync(stubGh, '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
    const envWithStub = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };

    execFileSync('git', ['init', '--bare', '-b', 'main', bareDir]);
    execFileSync('git', ['init', '-b', 'main', cloneA]);
    for (const rel of [
      'scripts/orchestrator.cjs',
      'scripts/verify-review-gate.cjs',
      'docs/engineering/ROADMAP_DAG.json',
      'docs/engineering/LEDGER.json',
      'docs/engineering/ORCHESTRATION_STATE.json'
    ]) {
      const dst = path.join(cloneA, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.resolve(__dirname, '..', rel), dst);
    }
    // Use containmentActive:false in temp fixture so empty openPrs + no ready task reaches clean NOOP
    fs.mkdirSync(path.join(cloneA, 'docs/engineering'), { recursive: true });
    fs.writeFileSync(path.join(cloneA, 'docs/engineering/REMEDIATION_REGISTER_HD06.json'), JSON.stringify({ containmentActive: false, issues: [] }), 'utf8');
    const dag = JSON.parse(fs.readFileSync(path.join(cloneA, 'docs/engineering/ROADMAP_DAG.json'), 'utf8'));
    dag.tasks = dag.tasks.map(t => ({ ...t, status: 'completed' }));
    fs.writeFileSync(path.join(cloneA, 'docs/engineering/ROADMAP_DAG.json'), JSON.stringify(dag), 'utf8');
    fs.writeFileSync(path.join(cloneA, '.gitignore'), '.zephyr-cache/\n', 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: cloneA });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@zephyr-labs.local', 'commit', '-m', 'seed'], { cwd: cloneA });
    execFileSync('git', ['remote', 'add', 'origin', bareDir], { cwd: cloneA });
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: cloneA });
    execFileSync('git', ['clone', '-b', 'main', bareDir, cloneB]);

    // Clone A runs plan -> creates refs/heads/zephyr-state, saves lastStateDigest, releases lock, leaves main clean
    const outA = JSON.parse(execFileSync('node', ['scripts/orchestrator.cjs', 'plan', '--allow-triad'], { cwd: cloneA, env: envWithStub, encoding: 'utf8' }));
    assert.equal(outA.plan.action, 'NOOP');
    assert.equal(execFileSync('git', ['ls-remote', '--heads', 'origin', 'refs/heads/zephyr-state'], { cwd: cloneB, encoding: 'utf8' }).trim() !== '', true);
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: cloneA, encoding: 'utf8' }).trim(), '');

    // Simulate active lease held by Clone A -> Clone B CLI plan MUST return DUPLICATE_BLOCKED
    const activeLease = orch.acquireDistributedLock({ repoDir: cloneA, owner: 'vm-A-active', nowMs: Date.now(), ttlMs: 120000 });
    assert.equal(activeLease.acquired, true);
    const outBlocked = JSON.parse(execFileSync('node', ['scripts/orchestrator.cjs', 'plan', '--allow-triad'], { cwd: cloneB, env: envWithStub, encoding: 'utf8' }));
    assert.equal(outBlocked.plan.action, 'DUPLICATE_BLOCKED');

    // Release lease preserving lastStateDigest -> Clone B CLI plan reads remote zephyr-state and exits NOOP cleanly
    const remoteState = orch.loadRemoteStateBranch({ repoDir: cloneA }).state;
    orch.releaseDistributedLock({ repoDir: cloneA, owner: 'vm-A-active', state: remoteState });
    const outB = JSON.parse(execFileSync('node', ['scripts/orchestrator.cjs', 'plan', '--allow-triad'], { cwd: cloneB, env: envWithStub, encoding: 'utf8' }));
    assert.equal(outB.plan.action, 'NOOP');
    assert.ok(outB.metrics.totalPolls >= 2, `Expected Clone B to inherit Clone A totalPolls>=2, got ${outB.metrics.totalPolls}`);
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: cloneB, encoding: 'utf8' }).trim(), '');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// 59. Falsification (ARB-PR34-R2-002 / AUD-PR34-R2-003): clock-skew lease steal, corrupt JSON fail-closed, strict release owner
test('Falsification (ARB-PR34-R2-002/AUD-PR34-R2-003): backward clock skew blocked, corrupt JSON fails closed, releaseDistributedLock requires exact owner', () => {
  const { execFileSync } = require('node:child_process');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-lock-hard-'));
  try {
    const bareDir = path.join(tmpRoot, 'remote.git');
    const cloneA = path.join(tmpRoot, 'clone-a');
    execFileSync('git', ['init', '--bare', '-b', 'main', bareDir]);
    execFileSync('git', ['init', '-b', 'main', cloneA]);
    fs.writeFileSync(path.join(cloneA, 'README.md'), 'init\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: cloneA });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@zephyr-labs.local', 'commit', '-m', 'init'], { cwd: cloneA });
    execFileSync('git', ['remote', 'add', 'origin', bareDir], { cwd: cloneA });
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: cloneA });

    const t0 = Date.parse('2026-12-25T03:00:00Z');
    assert.equal(orch.acquireDistributedLock({ repoDir: cloneA, owner: 'vm-1', nowMs: t0, ttlMs: 60000 }).acquired, true);

    // Backward clock skew (t0 - 10000) MUST NOT steal active lease!
    const skewAttempt = orch.acquireDistributedLock({ repoDir: cloneA, owner: 'vm-2', nowMs: t0 - 10000, ttlMs: 60000 });
    assert.equal(skewAttempt.acquired, false);
    assert.equal(skewAttempt.reason, 'LOCK_HELD');

    // Release with wrong owner or null lease rejected
    assert.equal(orch.releaseDistributedLock({ repoDir: cloneA, owner: 'vm-2' }).released, false);
    assert.equal(orch.releaseDistributedLock({ repoDir: cloneA, owner: 'vm-1' }).released, true);
    assert.equal(orch.releaseDistributedLock({ repoDir: cloneA, owner: 'vm-1' }).released, false);

    // Corrupt state.json on zephyr-state MUST fail closed with corrupt: true
    const badBlob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: cloneA, input: '{not-json', encoding: 'utf8' }).trim();
    const treeSha = execFileSync('git', ['mktree'], { cwd: cloneA, input: `100644 blob ${badBlob}\tstate.json\n`, encoding: 'utf8' }).trim();
    const cur = orch.loadRemoteStateBranch({ repoDir: cloneA });
    const badCommit = execFileSync('git', ['commit-tree', treeSha, '-p', cur.parentSha, '-m', 'corrupt'], {
      cwd: cloneA,
      env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
      encoding: 'utf8'
    }).trim();
    execFileSync('git', ['push', 'origin', `${badCommit}:refs/heads/zephyr-state`], { cwd: cloneA });

    const corruptLoad = orch.loadRemoteStateBranch({ repoDir: cloneA });
    assert.equal(corruptLoad.corrupt, true);
    assert.equal(orch.acquireDistributedLock({ repoDir: cloneA, owner: 'vm-3', nowMs: t0 + 70000 }).acquired, false);
    assert.equal(orch.releaseDistributedLock({ repoDir: cloneA, owner: 'vm-3' }).released, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// 60. Falsification (AUD-PR34-R2-002): containmentActive filters feature PRs in planner and blocks executeGatedMerge
test('Falsification (AUD-PR34-R2-002): containmentActive pauses feature PRs in planNextAction and blocks executeGatedMerge', () => {
  assert.equal(typeof orch.isRemediationOrGovernancePr, 'function', 'isRemediationOrGovernancePr must be exported');
  assert.equal(orch.isRemediationOrGovernancePr({ headRefName: 'zephyr/hd06-stage2-trusted-gate-coordination-sync', title: 'chore(governance): stage 2' }), true);
  assert.equal(orch.isRemediationOrGovernancePr({ headRefName: 'zephyr/round-026-foundry-challenge', title: 'feat(foundry): sensor node' }), false);
  assert.equal(orch.isRemediationOrGovernancePr({ headRefName: 'zephyr/round-030-motionscope-challenge', title: 'feat(motionscope): jank fixture' }), false);

  const state = orch.createInitialState();
  state.providers.codex.quotaExhausted = true;
  state.providers.codex.resetAt = '2026-12-26T22:04:00Z';
  const snap = {
    mainSha: HEAD_SHA,
    containmentActive: true,
    nextRemediationStage: { stage: 4, openCount: 6, issueIds: ['SYS-005'] },
    openPrs: [
      { number: 27, headRefName: 'zephyr/round-026-foundry-challenge', title: 'feat(foundry): sensor node', headSha: PRIOR_SHA, ciState: 'failed', auditorStatus: 'conflict', arbiterVerdict: 'conflict' },
      { number: 31, headRefName: 'zephyr/round-030-motionscope-challenge', title: 'feat(motionscope): challenge', headSha: NEXT_SHA, ciState: 'passed', auditorStatus: 'none', arbiterVerdict: 'none' }
    ]
  };
  assert.equal(orch.planNextAction(snap, state, { allowTriadArbiterAttestation: true }).action, 'REMEDIATE_STAGE');

  const blockedMerge = orch.executeGatedMerge(27, {
    allowTriadArbiterAttestation: true,
    containmentActive: true,
    gateCheckFn: () => ({ prNumber: 27, prState: 'OPEN', baseRefName: 'main', headRefName: 'zephyr/round-026-foundry-challenge', title: 'feat(foundry): sensor node', headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: true }),
    mergeExecFn: () => { throw new Error('Must not merge feature PR during containment'); }
  });
  assert.equal(blockedMerge.blocked, true);
  assert.equal(blockedMerge.reason, 'CONTAINMENT_ACTIVE_FEATURE_PR_PAUSED');

  const allowedGovMerge = orch.executeGatedMerge(34, {
    allowTriadArbiterAttestation: true,
    containmentActive: true,
    dryRun: true,
    gateCheckFn: () => ({ prNumber: 34, prState: 'OPEN', baseRefName: 'main', headRefName: 'zephyr/hd06-stage2', title: 'chore(governance): stage 2', headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: true }),
    mergeExecFn: () => { throw new Error('dryRun'); }
  });
  assert.equal(allowedGovMerge.blocked, false);
  assert.equal(allowedGovMerge.wouldMerge, true);
});

// 61. Falsification (AUD-PR34-R2-004..006 / ARB-PR34-R2-003..006): self-approval, cross-SHA replay, missing required CI check, recordHandoff reset & clean advance, digest containment
test('Falsification (AUD-PR34-R2-004..006/ARB-PR34-R2-003..006): self-approval, cross-SHA ID replay, missing required check, clean dual audit advance, and digest containment', () => {
  // Self-approval in snapshot parser -> conflict
  const selfB = makeAgentBReportComment({ auditorIdentity: 'zephyr-principal-builder' }, { id: 9001 });
  const selfC = makeAgentCVerdictComment({ reviewerIdentity: 'zephyr-principal-builder' }, { id: 9002 });
  assert.equal(orch.parsePrCommentsSnapshot([selfB], 27, HEAD_SHA).auditorStatus, 'conflict');
  assert.equal(orch.parsePrCommentsSnapshot([selfC], 27, HEAD_SHA).arbiterVerdict, 'conflict');

  // Cross-SHA reportId replay -> conflict
  const oldB = makeAgentBReportComment({ reportId: 'DUP-XSHA', reviewedHeadSha: PRIOR_SHA }, { id: 9003 });
  const newB = makeAgentBReportComment({ reportId: 'DUP-XSHA', reviewedHeadSha: HEAD_SHA }, { id: 9004 });
  assert.equal(orch.parsePrCommentsSnapshot([oldB, newB], 27, HEAD_SHA).auditorStatus, 'conflict');

  // Missing required check in extractCiState -> pending (never passed!)
  assert.equal(orch.extractCiState([{ name: 'core', status: 'COMPLETED', conclusion: 'SUCCESS' }], orch.REQUIRED_CI_CHECKS), 'pending');

  // recordHandoff resets completedSteps on headSha change and routes clean dual initial audits to 9_merge_verified_pr (not 5_builder_remediate)
  const st = orch.createInitialState();
  orch.recordHandoff(st, { prNumber: 34, headSha: PRIOR_SHA, fromAgent: 'zephyr-principal-builder', toAgent: 'zephyr-adversarial-auditor+zephyr-final-arbiter', stage: '3_automated_ci', summary: 'old' });
  orch.recordHandoff(st, { prNumber: 34, headSha: HEAD_SHA, fromAgent: 'zephyr-adversarial-auditor', toAgent: 'orchestrator', stage: '4a_auditor_initial', status: 'clean', summary: 'clean B' });
  assert.deepEqual(st.activeRounds['pr-34'].completedSteps, ['4a_auditor_initial']);
  orch.recordHandoff(st, { prNumber: 34, headSha: HEAD_SHA, fromAgent: 'zephyr-final-arbiter', toAgent: 'orchestrator', stage: '4b_arbiter_initial', verdict: 'VERIFIED', summary: 'clean C' });
  assert.equal(st.activeRounds['pr-34'].currentStep, '9_merge_verified_pr');

  // Finding-bearing dual initial audits route to 5_builder_remediate
  const stF = orch.createInitialState();
  orch.recordHandoff(stF, { prNumber: 34, headSha: HEAD_SHA, fromAgent: 'zephyr-adversarial-auditor', toAgent: 'orchestrator', stage: '4a_auditor_initial', status: 'findings_raised', summary: 'P1 found' });
  orch.recordHandoff(stF, { prNumber: 34, headSha: HEAD_SHA, fromAgent: 'zephyr-final-arbiter', toAgent: 'orchestrator', stage: '4b_arbiter_initial', verdict: 'VERIFIED', summary: 'clean C' });
  assert.equal(stF.activeRounds['pr-34'].currentStep, '5_builder_remediate');

  // computeStateDigest changes when containmentActive or nextRemediationStage changes
  const d1 = orch.computeStateDigest({ mainSha: HEAD_SHA, containmentActive: false, openPrs: [] });
  const d2 = orch.computeStateDigest({ mainSha: HEAD_SHA, containmentActive: true, nextRemediationStage: { stage: 4, openCount: 6 }, openPrs: [] });
  const d3 = orch.computeStateDigest({ mainSha: HEAD_SHA, containmentActive: true, nextRemediationStage: { stage: 5, openCount: 3 }, openPrs: [] });
  assert.notEqual(d1, d2);
  assert.notEqual(d2, d3);
});

// 62. Falsification (AUD-PR34-R3-001 / ARB-PR34-R3-001 / R3-005): sync-state respects leases, preserves remote durable fields, and fails non-zero on corrupt state; plan emits HALT_STATE_CORRUPT
test('Falsification (AUD-PR34-R3-001/ARB-PR34-R3-001/R3-005): sync-state respects active lease, preserves durable remote state, and exits non-zero on corrupt state', () => {
  const { execFileSync, spawnSync } = require('node:child_process');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-sync-dist-'));
  try {
    const bareDir = path.join(tmpRoot, 'remote.git');
    const cloneA = path.join(tmpRoot, 'clone-a');
    const cloneB = path.join(tmpRoot, 'clone-b');
    const binDir = path.join(tmpRoot, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const stubGh = path.join(binDir, 'gh');
    fs.writeFileSync(stubGh, '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
    const envWithStub = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };

    execFileSync('git', ['init', '--bare', '-b', 'main', bareDir]);
    execFileSync('git', ['init', '-b', 'main', cloneA]);
    for (const rel of [
      'scripts/orchestrator.cjs',
      'scripts/verify-review-gate.cjs',
      'docs/engineering/ROADMAP_DAG.json',
      'docs/engineering/LEDGER.json',
      'docs/engineering/ORCHESTRATION_STATE.json'
    ]) {
      const dst = path.join(cloneA, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.resolve(__dirname, '..', rel), dst);
    }
    fs.writeFileSync(path.join(cloneA, 'docs/engineering/REMEDIATION_REGISTER_HD06.json'), JSON.stringify({ containmentActive: false, issues: [] }), 'utf8');
    fs.writeFileSync(path.join(cloneA, '.gitignore'), '.zephyr-cache/\n', 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: cloneA });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@zephyr-labs.local', 'commit', '-m', 'seed'], { cwd: cloneA });
    execFileSync('git', ['remote', 'add', 'origin', bareDir], { cwd: cloneA });
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: cloneA });
    execFileSync('git', ['clone', '-b', 'main', bareDir, cloneB]);

    // Seed durable state + active lease on Clone A
    const seeded = orch.createInitialState();
    orch.recordHandoff(seeded, {
      prNumber: 34, headSha: HEAD_SHA,
      fromAgent: 'zephyr-principal-builder', toAgent: 'zephyr-adversarial-auditor+zephyr-final-arbiter',
      stage: '3_automated_ci', summary: 'seeded'
    });
    seeded.metrics.totalPolls = 7;
    seeded.auditedShas[33] = PRIOR_SHA;
    const t0 = Date.now();
    orch.syncRemoteStateBranch({
      repoDir: cloneA,
      state: seeded,
      lease: { owner: 'vm-active', acquiredAtMs: t0, expiresAtMs: t0 + 120000 }
    });

    // sync-state on Clone B while lease is active MUST exit non-zero and NOT wipe lease
    const blockedSync = spawnSync('node', ['scripts/orchestrator.cjs', 'sync-state', '--allow-triad'], {
      cwd: cloneB, env: envWithStub, encoding: 'utf8'
    });
    assert.notEqual(blockedSync.status, 0);
    const blockedJson = JSON.parse(blockedSync.stdout);
    assert.equal(blockedJson.synced, false);
    assert.equal(blockedJson.blocked, true);
    assert.equal(orch.loadRemoteStateBranch({ repoDir: cloneA }).lease.owner, 'vm-active');

    // Release lease, then sync-state on Clone B MUST preserve durable fields
    orch.releaseDistributedLock({ repoDir: cloneA, owner: 'vm-active', state: seeded });
    const okSync = spawnSync('node', ['scripts/orchestrator.cjs', 'sync-state', '--allow-triad'], {
      cwd: cloneB, env: envWithStub, encoding: 'utf8'
    });
    assert.equal(okSync.status, 0, okSync.stderr);
    const afterRemote = orch.loadRemoteStateBranch({ repoDir: cloneA });
    assert.equal(afterRemote.lease, null);
    assert.equal(afterRemote.state.handoffs.length, 1);
    assert.equal(afterRemote.state.metrics.totalPolls, 7);
    assert.equal(afterRemote.state.auditedShas[33], PRIOR_SHA);

    // Corrupt state.json -> both sync-state and plan MUST exit non-zero; plan reports HALT_STATE_CORRUPT
    const badBlob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: cloneA, input: '{bad', encoding: 'utf8' }).trim();
    const treeSha = execFileSync('git', ['mktree'], { cwd: cloneA, input: `100644 blob ${badBlob}\tstate.json\n`, encoding: 'utf8' }).trim();
    const cur = orch.loadRemoteStateBranch({ repoDir: cloneA });
    const badCommit = execFileSync('git', ['commit-tree', treeSha, '-p', cur.parentSha, '-m', 'corrupt'], {
      cwd: cloneA,
      env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
      encoding: 'utf8'
    }).trim();
    execFileSync('git', ['push', 'origin', `${badCommit}:refs/heads/zephyr-state`], { cwd: cloneA });

    const corruptSync = spawnSync('node', ['scripts/orchestrator.cjs', 'sync-state', '--allow-triad'], {
      cwd: cloneB, env: envWithStub, encoding: 'utf8'
    });
    assert.notEqual(corruptSync.status, 0);

    const corruptPlan = spawnSync('node', ['scripts/orchestrator.cjs', 'plan', '--allow-triad'], {
      cwd: cloneB, env: envWithStub, encoding: 'utf8'
    });
    assert.notEqual(corruptPlan.status, 0);
    assert.equal(JSON.parse(corruptPlan.stdout).plan.action, 'HALT_STATE_CORRUPT');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// 63. Falsification (AUD-PR34-R3-002 / ARB-PR34-R3-002 / AUD-PR34-R3-003): resumed MERGE_PR verification, explicit clean handoffs, and initialAuditHasFindings reset
test('Falsification (AUD-PR34-R3-002/003/ARB-PR34-R3-002): resumed MERGE_PR requires clean dual audit, recordHandoff requires explicit clean/VERIFIED, resumeRoundState resets initialAuditHasFindings', () => {
  const st = orch.createInitialState();
  // Omitted status/verdict must NOT advance to 9_merge_verified_pr
  orch.recordHandoff(st, { prNumber: 34, headSha: HEAD_SHA, fromAgent: 'zephyr-adversarial-auditor', toAgent: 'orchestrator', stage: '4a_auditor_initial', summary: 'no status' });
  orch.recordHandoff(st, { prNumber: 34, headSha: HEAD_SHA, fromAgent: 'zephyr-final-arbiter', toAgent: 'orchestrator', stage: '4b_arbiter_initial', summary: 'no verdict' });
  assert.notEqual(st.activeRounds['pr-34'].currentStep, '9_merge_verified_pr');

  // Findings on PRIOR_SHA -> resumeRoundState(HEAD_SHA) -> clean 4a+4b on HEAD_SHA -> 9_merge_verified_pr
  const stSeq = orch.createInitialState();
  orch.recordHandoff(stSeq, { prNumber: 34, headSha: PRIOR_SHA, fromAgent: 'zephyr-adversarial-auditor', toAgent: 'orchestrator', stage: '4a_auditor_initial', status: 'findings_raised', summary: 'old P1' });
  orch.recordHandoff(stSeq, { prNumber: 34, headSha: PRIOR_SHA, fromAgent: 'zephyr-final-arbiter', toAgent: 'orchestrator', stage: '4b_arbiter_initial', verdict: 'CHANGES_REQUIRED', summary: 'old P1' });
  assert.equal(stSeq.activeRounds['pr-34'].initialAuditHasFindings, true);
  assert.equal(orch.resumeRoundState(stSeq, 34, HEAD_SHA).staleReset, true);
  assert.equal(stSeq.activeRounds['pr-34'].initialAuditHasFindings, false);
  orch.recordHandoff(stSeq, { prNumber: 34, headSha: HEAD_SHA, fromAgent: 'zephyr-adversarial-auditor', toAgent: 'orchestrator', stage: '4a_auditor_initial', status: 'clean', summary: 'clean B' });
  orch.recordHandoff(stSeq, { prNumber: 34, headSha: HEAD_SHA, fromAgent: 'zephyr-final-arbiter', toAgent: 'orchestrator', stage: '4b_arbiter_initial', verdict: 'VERIFIED', summary: 'clean C' });
  assert.equal(stSeq.activeRounds['pr-34'].currentStep, '9_merge_verified_pr');

  // Resumed 9_merge_verified_pr with non-clean live PR MUST NOT return MERGE_PR
  const planBlocked = orch.planNextAction(
    { mainSha: HEAD_SHA, openPrs: [{ number: 34, headSha: HEAD_SHA, isDraft: false, ciState: 'passed', auditorStatus: 'findings_raised', arbiterVerdict: 'VERIFIED' }] },
    stSeq,
    { allowTriadArbiterAttestation: true }
  );
  assert.notEqual(planBlocked.action, 'MERGE_PR');
  assert.equal(planBlocked.action, 'REMEDIATE_PR');

  const planUnaudited = orch.planNextAction(
    { mainSha: HEAD_SHA, openPrs: [{ number: 34, headSha: HEAD_SHA, isDraft: false, ciState: 'passed', auditorStatus: 'none', arbiterVerdict: 'none' }] },
    stSeq,
    { allowTriadArbiterAttestation: true }
  );
  assert.notEqual(planUnaudited.action, 'MERGE_PR');
  assert.equal(planUnaudited.action, 'AUDIT_PR');
});

// 64. Falsification (AUD-PR34-R3-004..006 / ARB-PR34-R3-003): tightened PR classifier, acquireRunLock clock skew, fabricated auditorIdentity & non-object JSON
test('Falsification (AUD-PR34-R3-004..006/ARB-PR34-R3-003): round branch rejection, strict delimiters, acquireRunLock clock skew, fabricated auditorIdentity & non-object JSON', () => {
  assert.equal(orch.isRemediationOrGovernancePr({ headRefName: 'zephyr/round-026-foundry-challenge', title: 'fix(security): sneaky title' }), false);
  assert.equal(orch.isRemediationOrGovernancePr({ headRefName: 'zephyr/fixup-feature', title: 'feat(foundry): unrelated' }), false);
  assert.equal(orch.isRemediationOrGovernancePr({ headRefName: 'zephyr/other', title: 'fix(security-typo: missing paren)' }), false);
  assert.equal(orch.isRemediationOrGovernancePr({ headRefName: 'zephyr/hd06-stage4', title: 'fix(reality): verify stacking' }), true);
  assert.equal(orch.isRemediationOrGovernancePr({ headRefName: 'zephyr/custom', title: 'fix(security): patch CSP' }), true);

  // acquireRunLock backward clock skew MUST NOT steal active lock
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-runlock-'));
  try {
    const lockFile = path.join(tmpDir, 'orchestrator.lock');
    const t0 = Date.parse('2026-12-25T04:00:00Z');
    assert.equal(orch.acquireRunLock(lockFile, { owner: 'A', nowMs: t0, ttlMs: 60000 }).acquired, true);
    assert.equal(orch.acquireRunLock(lockFile, { owner: 'B', nowMs: t0 - 5000, ttlMs: 60000 }).acquired, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Non-object JSON and fabricated auditorIdentity in parsePrCommentsSnapshot -> conflict
  const nonObjB = {
    id: 9101,
    user: { login: 'Z3PHYR-LABS', id: OWNER_ID, type: 'User' },
    author_association: 'OWNER',
    created_at: '2026-12-24T19:50:00Z',
    body: '<!-- ZEPHYR_AUDIT_REPORT_V1 -->\n```json\nnull\n```'
  };
  assert.equal(orch.parsePrCommentsSnapshot([nonObjB], 27, HEAD_SHA).auditorStatus, 'conflict');

  const fakeIdB = makeAgentBReportComment({ auditorIdentity: 'fake-auditor' }, { id: 9102 });
  assert.equal(orch.parsePrCommentsSnapshot([fakeIdB], 27, HEAD_SHA).auditorStatus, 'conflict');
});

// 65. Stage 6A: Durable executionLog, mainSha, updatedAt, and openPrSummary persist across spawned plan runs on bare remote zephyr-state
test('Stage 6A: spawned orchestrator.cjs plan persists executionLog (capped at 30), mainSha, updatedAt, and openPrSummary on remote zephyr-state', () => {
  const { execFileSync } = require('node:child_process');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-execlog-'));
  try {
    const bareDir = path.join(tmpRoot, 'remote.git');
    const cloneA = path.join(tmpRoot, 'clone-a');
    const cloneB = path.join(tmpRoot, 'clone-b');
    const binDir = path.join(tmpRoot, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const stubGh = path.join(binDir, 'gh');
    fs.writeFileSync(
      stubGh,
      [
        '#!/bin/sh',
        'case "$1" in',
        '  pr) echo \'[{"number":37,"title":"fix(foundry): stage 6a","headRefName":"zephyr/hd06-stage6a","headRefOid":"' + HEAD_SHA + '","baseRefName":"main","isDraft":false,"statusCheckRollup":[]}]\' ;;',
        '  *) echo "[]" ;;',
        'esac',
        ''
      ].join('\n'),
      { mode: 0o755 }
    );
    const envWithStub = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };

    execFileSync('git', ['init', '--bare', '-b', 'main', bareDir]);
    execFileSync('git', ['init', '-b', 'main', cloneA]);
    for (const rel of [
      'scripts/orchestrator.cjs',
      'scripts/verify-review-gate.cjs',
      'docs/engineering/ROADMAP_DAG.json',
      'docs/engineering/LEDGER.json',
      'docs/engineering/ORCHESTRATION_STATE.json'
    ]) {
      const dst = path.join(cloneA, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.resolve(__dirname, '..', rel), dst);
    }
    fs.writeFileSync(path.join(cloneA, 'docs/engineering/REMEDIATION_REGISTER_HD06.json'), JSON.stringify({ containmentActive: true, issues: [{ id: 'SYS-025', stage: 6, status: 'OPEN' }] }), 'utf8');
    fs.writeFileSync(path.join(cloneA, '.gitignore'), '.zephyr-cache/\n', 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: cloneA });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@zephyr-labs.local', 'commit', '-m', 'seed'], { cwd: cloneA });
    const mainSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: cloneA, encoding: 'utf8' }).trim();
    execFileSync('git', ['remote', 'add', 'origin', bareDir], { cwd: cloneA });
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: cloneA });
    execFileSync('git', ['clone', '-b', 'main', bareDir, cloneB]);

    // Seed 29 prior executionLog entries so two fresh plan runs prove cap at 30
    const seeded = orch.createInitialState();
    seeded.executionLog = Array.from({ length: 29 }, (_, idx) => ({
      timestamp: `2026-12-25T00:${String(idx).padStart(2, '0')}:00.000Z`,
      owner: `seed-${idx}`,
      mainSha: PRIOR_SHA,
      mainCiState: 'unknown',
      action: 'NOOP',
      stage: null,
      prNumber: null,
      taskId: null,
      digest: `digest-${idx}`
    }));
    orch.syncRemoteStateBranch({ repoDir: cloneA, state: seeded, lease: null });

    // Run 1 from cloneA -> entry 30
    const out1 = JSON.parse(execFileSync('node', ['scripts/orchestrator.cjs', 'plan', '--allow-triad'], { cwd: cloneA, env: envWithStub, encoding: 'utf8' }));
    assert.equal(out1.plan.action, 'REMEDIATE_STAGE');
    const after1 = orch.loadRemoteStateBranch({ repoDir: cloneB }).state;
    assert.equal(after1.mainSha, mainSha, 'Remote state.mainSha must match live origin/main SHA');
    assert.equal(typeof after1.updatedAt, 'string', 'Remote state.updatedAt must be populated');
    assert.ok(Number.isFinite(Date.parse(after1.updatedAt)), 'Remote state.updatedAt must be valid ISO timestamp');
    assert.equal(after1.openPrSummary.length, 1, 'Remote state.openPrSummary must record live open PRs');
    assert.equal(after1.openPrSummary[0].number, 37);
    assert.equal(after1.openPrSummary[0].headSha, HEAD_SHA);
    assert.equal(Array.isArray(after1.executionLog), true, 'Remote state.executionLog must be an array');
    assert.equal(after1.executionLog.length, 30, 'executionLog must append run 1 (29 + 1 = 30)');
    const last1 = after1.executionLog[after1.executionLog.length - 1];
    assert.equal(last1.mainSha, mainSha);
    assert.equal(last1.action, 'REMEDIATE_STAGE');
    assert.equal(last1.stage, 6);
    assert.equal(last1.digest, out1.plan.digest);

    // Run 2 from cloneB -> drops seed-0, keeps exactly 30 entries
    execFileSync('node', ['scripts/orchestrator.cjs', 'plan', '--allow-triad'], { cwd: cloneB, env: envWithStub, encoding: 'utf8' });
    const after2 = orch.loadRemoteStateBranch({ repoDir: cloneA }).state;
    assert.equal(after2.executionLog.length, 30, 'executionLog must stay capped at last 30 entries');
    assert.equal(after2.executionLog[0].owner, 'seed-1', 'Oldest entry must be evicted once cap of 30 is exceeded');
    assert.equal(after2.executionLog[29].mainSha, mainSha);
    assert.equal(after2.executionLog[29].action, 'REMEDIATE_STAGE');
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: cloneB, encoding: 'utf8' }).trim(), '');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// 63. Falsification (SYS-059): executeGatedMerge rejects prState: undefined & parsePrCommentsSnapshot ignores quoted markers inside JSON strings
test('Falsification (SYS-059): executeGatedMerge rejects prState:undefined and snapshot parser ignores quoted markers in JSON summary', () => {
  const undefState = orch.executeGatedMerge(39, {
    allowTriadArbiterAttestation: true,
    containmentActive: true,
    dryRun: true,
    gateCheckFn: () => ({
      prNumber: 39,
      prState: undefined,
      baseRefName: 'main',
      headRefName: 'zephyr/hd06-stage7a',
      title: 'chore(governance): stage 7a',
      headSha: HEAD_SHA,
      currentHeadSha: HEAD_SHA,
      ciPassed: true,
      gatePassed: true
    }),
    mergeExecFn: () => { throw new Error('Must not merge when prState is undefined'); }
  });
  assert.equal(undefState.blocked, true, 'executeGatedMerge must block merge when prState is undefined');
  assert.equal(undefState.reason, 'REVIEW_GATE_FAILED');

  const quotedB = makeAgentBReportComment({
    reportId: 'AUD-SYS059-1',
    reviewedHeadSha: HEAD_SHA,
    summary: 'Cross-checked <!-- ZEPHYR_AI_VERDICT_V3 --> and <!-- ZEPHYR_AUDIT_REPORT_V1 --> separation.'
  }, { id: 9959 });
  const snap = orch.parsePrCommentsSnapshot([quotedB], 27, HEAD_SHA);
  assert.equal(snap.auditorStatus, 'clean', `Quoted marker in JSON summary must not yield conflict (got ${snap.auditorStatus})`);
});

// 64. Falsification (AUD-PR40-R3-P2-001): applyPlanStateUpdate with heartbeat:true does not increment aiInvocationsTriggered
test('Falsification (AUD-PR40-R3-P2-001): heartbeat polls increment totalPolls/executionLog without incrementing aiInvocationsTriggered', () => {
  const state = orch.createInitialState();
  state.metrics.totalPolls += 1;
  const plan = { action: 'REMEDIATE_STAGE', invokeAi: true, digest: 'hb-digest-1', remediationStage: { stage: 7 } };
  orch.applyPlanStateUpdate(state, plan, { heartbeat: true });
  assert.equal(state.metrics.totalPolls, 1, 'Heartbeat must still count toward totalPolls');
  assert.equal(state.metrics.aiInvocationsTriggered, 0, 'Heartbeat must NOT increment aiInvocationsTriggered');

  orch.recordExecutionLog(state, { owner: 'gha-heartbeat', snapshot: { mainSha: HEAD_SHA, mainCiState: 'passed', openPrs: [] }, plan, heartbeat: true });
  assert.equal(state.executionLog.length, 1);
  assert.equal(state.executionLog[0].heartbeat, true);

  // Non-heartbeat AI-invoking plan still increments aiInvocationsTriggered
  orch.applyPlanStateUpdate(state, plan, { heartbeat: false });
  assert.equal(state.metrics.aiInvocationsTriggered, 1);
});

// 65. Regression (HD-2026-12-26-01): Phase 5 task selection when phase5Authorized=true and 28/28 core complete, plus open PR deduplication
test('Regression (HD-2026-12-26-01): selectNextEligibleTask selects Phase 5 release-win-x64 only when phase5Authorized=true, never re-selects completed core, and deduplicates open Phase 5 PRs', () => {
  assert.equal(typeof orch.selectNextEligibleTask, 'function', 'selectNextEligibleTask must be exported');
  const liveDag = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../docs/engineering/ROADMAP_DAG.json'), 'utf8'));
  const liveLedger = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../docs/engineering/LEDGER.json'), 'utf8'));
  // Use a deterministic snapshot with all 6 Phase 5 tasks pending so future Phase 5 completions do not break this unit test
  const dag = {
    ...liveDag,
    tasks: liveDag.tasks.map(t => (t.phase === 5 ? { ...t, status: 'pending' } : t))
  };
  const phase5Ids = new Set(dag.tasks.filter(t => t.phase === 5).map(t => t.id));
  const ledger = {
    ...liveLedger,
    rounds: (liveLedger.rounds || []).filter(r => !phase5Ids.has(r.taskId))
  };

  // 1. When 28/28 core are complete and phase5Authorized=true with 0 open PRs -> selects release-win-x64
  const nextP5 = orch.selectNextEligibleTask({
    dag,
    ledger,
    openPrs: [],
    containmentActive: false,
    phase5Authorized: true
  });
  assert.ok(nextP5, 'Expected an eligible Phase 5 task');
  assert.equal(nextP5.id, 'release-win-x64');
  assert.equal(nextP5.phase, 5);

  const state = orch.createInitialState();
  state.providers.codex.quotaExhausted = true;
  state.providers.codex.resetAt = '2026-12-26T22:04:00Z';
  const planP5 = orch.planNextAction(
    { mainSha: HEAD_SHA, containmentActive: false, phase5Authorized: true, openPrs: [], nextEligibleTask: nextP5 },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(planP5.action, 'BUILD_MILESTONE');
  assert.equal(planP5.taskId, 'release-win-x64');

  // 2. Even if a core task status were stale in DAG, ledger.rounds mergeCommit prevents re-selecting it
  const staleDag = {
    ...dag,
    tasks: dag.tasks.map(t => (t.id === 'foundry-7' ? { ...t, status: 'pending' } : t))
  };
  const nextWithLedgerGuard = orch.selectNextEligibleTask({
    dag: staleDag,
    ledger,
    openPrs: [],
    containmentActive: false,
    phase5Authorized: true
  });
  assert.equal(nextWithLedgerGuard.id, 'release-win-x64', 'Merged core milestone in ledger.rounds must never be re-selected');

  // 3. When phase5Authorized=false -> Phase 5 milestones are NEVER selected -> NOOP
  const nextUnauth = orch.selectNextEligibleTask({
    dag,
    ledger,
    openPrs: [],
    containmentActive: false,
    phase5Authorized: false
  });
  assert.equal(nextUnauth, null, 'Phase 5 milestones must never be selected when phase5Authorized is false');
  const planUnauth = orch.planNextAction(
    { mainSha: HEAD_SHA, containmentActive: false, phase5Authorized: false, openPrs: [], nextEligibleTask: nextUnauth },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(planUnauth.action, 'NOOP');

  // 4. When an open PR already exists for release-win-x64 -> skip release-win-x64 (no duplicate BUILD_MILESTONE)
  const nextWithOpenPr = orch.selectNextEligibleTask({
    dag,
    ledger,
    openPrs: [{ number: 46, headRefName: 'zephyr/phase5-release-win-x64', title: 'feat(release): Windows x64 EXE distribution' }],
    containmentActive: false,
    phase5Authorized: true
  });
  assert.ok(nextWithOpenPr, 'Expected next non-open Phase 5 task');
  assert.notEqual(nextWithOpenPr.id, 'release-win-x64', 'Open PR for release-win-x64 must deduplicate it');
  assert.equal(nextWithOpenPr.id, 'release-macos-dmg');

  // 5. computeStateDigest changes when phase5Authorized flips
  const dFalse = orch.computeStateDigest({ mainSha: HEAD_SHA, containmentActive: false, phase5Authorized: false, openPrs: [] });
  const dTrue = orch.computeStateDigest({ mainSha: HEAD_SHA, containmentActive: false, phase5Authorized: true, openPrs: [] });
  assert.notEqual(dFalse, dTrue, 'computeStateDigest must incorporate phase5Authorized');
});

// 66. Regression (HD-2026-12-26-02): orchestrator.cjs plan returns AUDIT_PROGRAM_ROUND when AUDIT_PROGRAM_REGISTER.json is active, and NOOP when all completion gates are satisfied
test('Regression (HD-2026-12-26-02): planNextAction returns AUDIT_PROGRAM_ROUND while active and incomplete, NOOP when complete, and prioritizes CI/PR work first', () => {
  const reg = orch.loadAuditProgramRegister();
  assert.ok(reg, 'loadAuditProgramRegister must load docs/engineering/AUDIT_PROGRAM_REGISTER.json');
  assert.equal(reg.programId, 'HD-2026-12-26-02');
  assert.equal(reg.active, true);
  assert.equal(reg.requiredConsecutiveCleanRounds, 3);

  const state = orch.createInitialState();
  state.providers.codex.quotaExhausted = true;

  // 1. Active register with 28/28 core + 6/6 Phase 5 complete (nextEligibleTask: null) -> AUDIT_PROGRAM_ROUND
  const planActive = orch.planNextAction(
    {
      mainSha: HEAD_SHA,
      mainCiState: 'passed',
      containmentActive: false,
      phase5Authorized: true,
      openPrs: [],
      nextEligibleTask: null,
      auditProgram: {
        programId: 'HD-2026-12-26-02',
        active: true,
        consecutiveCleanRounds: 0,
        requiredConsecutiveCleanRounds: 3,
        openConfirmedFindings: 0,
        appleSiliconStatus: 'investigating',
        nativeArm64Verified: false,
        ownerAcceptedLimitation: false
      }
    },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(planActive.action, 'AUDIT_PROGRAM_ROUND');
  assert.equal(planActive.invokeAi, true);
  assert.deepEqual(planActive.auditProgram, {
    consecutiveCleanRounds: 0,
    requiredConsecutiveCleanRounds: 3,
    openConfirmedFindings: 0,
    appleSiliconStatus: 'investigating',
    unattendedScheduledExecutionsCount: 0,
    requiredUnattendedExecutions: 3
  });

  // 2. 3 clean rounds + Apple Silicon verified, but 1 open confirmed finding -> still AUDIT_PROGRAM_ROUND
  const planOpenFinding = orch.planNextAction(
    {
      mainSha: HEAD_SHA,
      mainCiState: 'passed',
      containmentActive: false,
      phase5Authorized: true,
      openPrs: [],
      nextEligibleTask: null,
      auditProgram: {
        programId: 'HD-2026-12-26-02',
        active: true,
        consecutiveCleanRounds: 3,
        requiredConsecutiveCleanRounds: 3,
        openConfirmedFindings: 1,
        appleSiliconStatus: 'verified',
        nativeArm64Verified: true,
        ownerAcceptedLimitation: false
      }
    },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(planOpenFinding.action, 'AUDIT_PROGRAM_ROUND');

  // 3. 3 clean rounds + 0 open findings, but Apple Silicon neither verified nor owner-accepted -> still AUDIT_PROGRAM_ROUND
  const planApplePending = orch.planNextAction(
    {
      mainSha: HEAD_SHA,
      mainCiState: 'passed',
      containmentActive: false,
      phase5Authorized: true,
      openPrs: [],
      nextEligibleTask: null,
      auditProgram: {
        programId: 'HD-2026-12-26-02',
        active: true,
        consecutiveCleanRounds: 3,
        requiredConsecutiveCleanRounds: 3,
        openConfirmedFindings: 0,
        appleSiliconStatus: 'investigating',
        nativeArm64Verified: false,
        ownerAcceptedLimitation: false
      }
    },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(planApplePending.action, 'AUDIT_PROGRAM_ROUND');

  // 4. 3 clean rounds + 0 open findings + Apple Silicon verified, but 0 unattended scheduled executions -> still AUDIT_PROGRAM_ROUND (ARB-PR55-003/SCI-PR55-001/UX-PR55-001)
  const planUnattendedPending = orch.planNextAction(
    {
      mainSha: HEAD_SHA,
      mainCiState: 'passed',
      containmentActive: false,
      phase5Authorized: true,
      openPrs: [],
      nextEligibleTask: null,
      auditProgram: {
        programId: 'HD-2026-12-26-02',
        active: true,
        consecutiveCleanRounds: 3,
        requiredConsecutiveCleanRounds: 3,
        openConfirmedFindings: 0,
        appleSiliconStatus: 'verified',
        nativeArm64Verified: true,
        ownerAcceptedLimitation: false,
        unattendedScheduledExecutionsCount: 0,
        requiredUnattendedExecutions: 3
      }
    },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(planUnattendedPending.action, 'AUDIT_PROGRAM_ROUND', 'Must stay AUDIT_PROGRAM_ROUND until >= 3 unattended scheduled executions are verified');
  assert.equal(planUnattendedPending.invokeAi, true);

  // 5. All completion gates satisfied (including >= 3 unattended scheduled executions) -> NOOP
  const planComplete = orch.planNextAction(
    {
      mainSha: HEAD_SHA,
      mainCiState: 'passed',
      containmentActive: false,
      phase5Authorized: true,
      openPrs: [],
      nextEligibleTask: null,
      auditProgram: {
        programId: 'HD-2026-12-26-02',
        active: true,
        consecutiveCleanRounds: 3,
        requiredConsecutiveCleanRounds: 3,
        openConfirmedFindings: 0,
        appleSiliconStatus: 'verified',
        nativeArm64Verified: true,
        ownerAcceptedLimitation: false,
        unattendedScheduledExecutionsCount: 3,
        requiredUnattendedExecutions: 3
      }
    },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(planComplete.action, 'NOOP');
  assert.equal(planComplete.invokeAi, false);

  // 6. computeStateDigest changes when unattendedScheduledExecutionsCount changes
  const d0 = orch.computeStateDigest({
    mainSha: HEAD_SHA,
    auditProgram: { active: true, consecutiveCleanRounds: 3, requiredConsecutiveCleanRounds: 3, openConfirmedFindings: 0, appleSiliconStatus: 'verified', nativeArm64Verified: true, ownerAcceptedLimitation: false, unattendedScheduledExecutionsCount: 0, requiredUnattendedExecutions: 3 }
  });
  const d3 = orch.computeStateDigest({
    mainSha: HEAD_SHA,
    auditProgram: { active: true, consecutiveCleanRounds: 3, requiredConsecutiveCleanRounds: 3, openConfirmedFindings: 0, appleSiliconStatus: 'verified', nativeArm64Verified: true, ownerAcceptedLimitation: false, unattendedScheduledExecutionsCount: 3, requiredUnattendedExecutions: 3 }
  });
  assert.notEqual(d0, d3, 'computeStateDigest must incorporate unattendedScheduledExecutionsCount');

  // 7. Higher-priority FIX_MAIN_CI preempts AUDIT_PROGRAM_ROUND
  const planFixMain = orch.planNextAction(
    {
      mainSha: HEAD_SHA,
      mainCiState: 'failed',
      containmentActive: false,
      phase5Authorized: true,
      openPrs: [],
      nextEligibleTask: null,
      auditProgram: reg
    },
    state,
    { allowTriadArbiterAttestation: true }
  );
  assert.equal(planFixMain.action, 'FIX_MAIN_CI');
});

// 67. Regression (HD-2026-12-26-02): parsePrCommentsSnapshot & checkGateForPr / executeGatedMerge enforce quad-auditor governance on PR #56+
test('Regression (HD-2026-12-26-02): parsePrCommentsSnapshot and executeGatedMerge enforce quad-auditor rules on PR #56+', () => {
  const mkQuadRpt = (role, reportId, id, opts = {}) => {
    const payload = {
      schema: 'ZEPHYR_AUDIT_REPORT_V1',
      reportId,
      auditorRole: role,
      auditorIdentity: `zephyr-${role}-auditor`,
      attestationType: 'same_account_attestation',
      prNumber: 56,
      reviewedHeadSha: HEAD_SHA,
      status: 'clean',
      findings: [],
      ...opts
    };
    return {
      id,
      user: { login: 'Z3PHYR-LABS', id: OWNER_ID, type: 'User' },
      author_association: 'OWNER',
      created_at: '2026-12-26T12:00:00Z',
      updated_at: '2026-12-26T12:00:00Z',
      body: '<!-- ZEPHYR_AUDIT_REPORT_V1 -->\n```json\n' + JSON.stringify(payload) + '\n```'
    };
  };
  const mkQuadArb = (refs, id = 81004) => ({
    id,
    user: { login: 'Z3PHYR-LABS', id: OWNER_ID, type: 'User' },
    author_association: 'OWNER',
    created_at: '2026-12-26T12:01:00Z',
    updated_at: '2026-12-26T12:01:00Z',
    body: '<!-- ZEPHYR_AI_VERDICT_V3 -->\n```json\n' + JSON.stringify({
      protocolVersion: '3.5',
      verdictId: 'ARB-56-1',
      reviewerIdentity: 'zephyr-final-arbiter',
      builderIdentity: 'zephyr-principal-builder',
      modelProvider: 'google-antigravity',
      modelFamily: 'gemini-4',
      independenceLevel: 'same_provider_isolated_context',
      attestationType: 'same_account_attestation',
      prNumber: 56,
      reviewedHeadSha: HEAD_SHA,
      auditorReportIds: refs,
      clearedFindingIds: [],
      verdict: 'VERIFIED',
      findings: []
    }) + '\n```'
  });

  const quadComments = [
    mkQuadRpt('scientific', 'SCI-56-1', 81001),
    mkQuadRpt('security', 'SEC-56-1', 81002),
    mkQuadRpt('product', 'PRD-56-1', 81003),
    mkQuadArb({ scientific: 'SCI-56-1', security: 'SEC-56-1', product: 'PRD-56-1' })
  ];
  const snapOk = orch.parsePrCommentsSnapshot(quadComments, 56, HEAD_SHA, { requireQuadAuditors: true });
  assert.equal(snapOk.auditorStatus, 'clean');
  assert.equal(snapOk.arbiterVerdict, 'VERIFIED');
  assert.equal(snapOk.hasConflict, false);

  // Falsification (SCI-PR55-002/SEC-PR55-002): non-'clean' statuses ('in_progress', 'pending', undefined) must NOT yield auditorStatus === 'clean'
  for (const badStatus of ['in_progress', 'pending', undefined]) {
    const snapBad = orch.parsePrCommentsSnapshot([
      mkQuadRpt('scientific', 'SCI-56-BAD', 81101, { status: badStatus }),
      mkQuadRpt('security', 'SEC-56-1', 81102),
      mkQuadRpt('product', 'PRD-56-1', 81103),
      mkQuadArb({ scientific: 'SCI-56-BAD', security: 'SEC-56-1', product: 'PRD-56-1' }, 81104)
    ], 56, HEAD_SHA, { requireQuadAuditors: true });
    assert.notEqual(snapBad.auditorStatus, 'clean', `Status ${String(badStatus)} must NOT produce auditorStatus === 'clean'`);
    assert.equal(snapBad.hasConflict, true, `Status ${String(badStatus)} must flag conflict`);
  }

  // Missing product auditor -> auditorStatus must not be clean
  const snapMissingProd = orch.parsePrCommentsSnapshot([quadComments[0], quadComments[1], quadComments[3]], 56, HEAD_SHA, { requireQuadAuditors: true });
  assert.notEqual(snapMissingProd.auditorStatus, 'clean');

  // Mismatched auditorReportIds -> conflict
  const snapMismatch = orch.parsePrCommentsSnapshot([
    quadComments[0],
    quadComments[1],
    quadComments[2],
    mkQuadArb({ scientific: 'SCI-56-1', security: 'SEC-WRONG', product: 'PRD-56-1' }, 81005)
  ], 56, HEAD_SHA, { requireQuadAuditors: true });
  assert.equal(snapMismatch.hasConflict, true);
  assert.equal(snapMismatch.arbiterVerdict, 'conflict');

  // checkGateForPr + executeGatedMerge on PR #56 with 4 quad comments -> passes; missing 1 -> blocked
  const makeApiMock = commentsList => args => {
    if (args[0] === 'pr' && args[1] === 'view') {
      return { number: 56, title: 'fix(audit): round 1', headRefName: 'zephyr/audit-r1', headRefOid: HEAD_SHA, baseRefName: 'main', state: 'OPEN', isDraft: false };
    }
    const ep = args[args.length - 1];
    if (ep.includes('/issues/56/comments')) return [commentsList];
    if (ep.includes('/pulls/56/reviews')) return [[]];
    if (ep.includes('/pulls/56/comments')) return [[]];
    if (ep.includes('/check-runs')) {
      return [{ check_runs: orch.REQUIRED_CI_CHECKS.map(name => ({ name, head_sha: HEAD_SHA, status: 'completed', conclusion: 'success', app: { id: 15368 } })) }];
    }
    if (ep.includes('/status')) return { statuses: [] };
    throw new Error(`Unexpected api call: ${args.join(' ')}`);
  };

  const passCheck = orch.checkGateForPr(56, { apiFn: makeApiMock(quadComments), allowTriadArbiterAttestation: true });
  assert.equal(passCheck.requireQuadAuditors, true);
  assert.equal(passCheck.gatePassed, true);

  const failCheck = orch.checkGateForPr(56, { apiFn: makeApiMock([quadComments[0], quadComments[1], quadComments[3]]), allowTriadArbiterAttestation: true });
  assert.equal(failCheck.requireQuadAuditors, true);
  assert.equal(failCheck.gatePassed, false);

  let mergeCalled = false;
  const blockedMerge = orch.executeGatedMerge(56, {
    allowTriadArbiterAttestation: true,
    gateCheckFn: () => failCheck,
    mergeExecFn: () => { mergeCalled = true; return 'merged'; }
  });
  assert.equal(blockedMerge.blocked, true);
  assert.equal(mergeCalled, false);

  const missingBase = orch.executeGatedMerge(56, {
    allowTriadArbiterAttestation: true,
    gateCheckFn: () => ({ prNumber: 56, prState: 'OPEN', baseRefName: undefined, headRefName: 'zephyr/test', title: 'fix: test', headSha: HEAD_SHA, currentHeadSha: HEAD_SHA, ciPassed: true, gatePassed: true }),
    mergeExecFn: () => { mergeCalled = true; return 'merged'; }
  });
  assert.equal(missingBase.blocked, true, 'ARB-R15-003: executeGatedMerge must reject undefined baseRefName');
  assert.equal(missingBase.reason, 'REVIEW_GATE_FAILED');
  assert.equal(mergeCalled, false);
});

console.log(`\nOrchestration validation summary: ${passed} passed, ${process.exitCode ? 'FAILURES DETECTED' : '0 failed'}.`);





