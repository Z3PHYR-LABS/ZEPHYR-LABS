'use strict';

const assert = require('node:assert/strict');
const gate = require('./verify-review-gate.cjs');

console.log('Testing verify-review-gate falsification and regression suite...');

const TRUSTED_BOT_ID = 199175422;
const OWNER_ID = 372746122;
const HEAD_PR6 = '8b9abdca0b05b648e5022741667c7148410c123d';
const PRIOR_PR6 = '4a3bda42219b0e3c4998c4f270089623843272e7';
const HEAD_PR7 = '1cd22edd2b812d10e0079047b59aa943ab65588f';
const HEAD_PR8 = '5e57e2f423d2d1630a4380b84ce3329a8e0d92fd';
const PRIOR_PR8 = '6110ebc6858138aed5c832d198eded159a0f3ecd';

function trustedBotUser() {
  return { login: 'chatgpt-codex-connector[bot]', id: TRUSTED_BOT_ID, type: 'Bot' };
}

function ownerUser() {
  return { login: 'Z3PHYR-LABS', id: OWNER_ID, type: 'User' };
}

function exactCi(sha) {
  return {
    prHeadSha: sha,
    currentHeadSha: sha,
    ciPassed: true,
    ciHeadSha: sha,
    requiredCiChecks: ['core'],
    ciChecks: [{ name: 'core', status: 'completed', conclusion: 'success', head_sha: sha }]
  };
}

function botStateComment(sha, codeReviewFields, timestamp = '2026-12-23T21:45:00Z') {
  const payload = {
    code_review: {
      commit_sha: sha,
      has_any_findings: false,
      has_unresolved_findings: false,
      status: 'completed',
      ...codeReviewFields
    },
    security_review: {
      commit_sha: null,
      has_any_findings: null,
      has_unresolved_findings: null,
      status: null
    }
  };
  return {
    user: trustedBotUser(),
    updated_at: timestamp,
    created_at: timestamp,
    body: `<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ${JSON.stringify(payload)} -->`
  };
}

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${passed}. ${name}`);
}

// 1. Codex PR #9 P1 #1: Spoofed attacker-codex account, wrong bot ID, and missing trustedBotId
check('PR #9 P1 #1: spoofed attacker-codex account rejected', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      {
        user: { login: 'attacker-codex', id: 999999, type: 'User' },
        updated_at: '2026-12-23T22:00:00Z',
        body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_PR6}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('PR #9 P1 #1: right bot login with wrong numeric ID rejected', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]', id: 999999, type: 'Bot' },
        updated_at: '2026-12-23T22:00:00Z',
        body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_PR6}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('PR #9 P1 #1: missing trustedBotId rejected', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR6, {})],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 2. Codex PR #9 P1 #2: Unresolved Codex metadata blocks BOTH owner attestation and preview fallback
check('PR #9 P1 #2: unresolved metadata blocks allowSameAccountAttestation fallback', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    allowSameAccountAttestation: true,
    comments: [
      botStateComment(HEAD_PR6, { has_any_findings: true, has_unresolved_findings: true, status: 'completed' }),
      {
        user: ownerUser(),
        author_association: 'OWNER',
        created_at: '2026-12-23T22:10:00Z',
        body: `<!-- ZEPHYR_AI_VERDICT_V3 -->\n\`\`\`json\n{"verdict":"VERIFIED","reviewerIdentity":"chatgpt-principal-auditor","reviewedHeadSha":"${HEAD_PR6}","prNumber":9,"findings":[]}\n\`\`\``
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('PR #9 P1 #2: unresolved metadata blocks 3-hour preview fallback', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    preview: true,
    allApplicableChecksPassed: true,
    noKnownBlockers: true,
    reviewUnavailableHours: 4,
    pendingExternalAudits: [{ headSha: HEAD_PR6, prNumber: 9, reason: 'REVIEW_UNAVAILABLE' }],
    comments: [
      botStateComment(HEAD_PR6, { has_any_findings: true, has_unresolved_findings: true, status: 'completed' })
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 3. PR #6 exact reproduction
check('PR #6 exact reproduction: positive phrase + has_unresolved_findings:true + prior P1s rejected', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 6,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      botStateComment(HEAD_PR6, { has_any_findings: true, has_unresolved_findings: true, status: 'completed' }, '2026-12-23T19:37:26Z'),
      {
        user: trustedBotUser(),
        created_at: '2026-12-23T19:37:24Z',
        body: `<!-- codex-review-receipt:v1 -->\nCodex Review: Didn't find any major issues. :tada:\n**Reviewed commit:** \`${HEAD_PR6.slice(0, 10)}\``
      }
    ],
    reviews: [],
    reviewComments: [
      {
        user: trustedBotUser(),
        original_commit_id: PRIOR_PR6,
        commit_id: HEAD_PR6,
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Decode interleaved positions and normals**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

// 4. PR #7 exact reproduction
check('PR #7 exact reproduction: usage limit + inline P1s + unresolved metadata rejected', () => {
  const payload = {
    headSha: HEAD_PR7,
    prNumber: 7,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      botStateComment(HEAD_PR7, { has_any_findings: true, has_unresolved_findings: true, status: 'completed' }, '2026-12-23T21:23:55Z'),
      {
        user: trustedBotUser(),
        created_at: '2026-12-23T20:13:26Z',
        body: 'You have reached your Codex usage limits for code reviews. You can see your limits in the [Codex usage dashboard](https://chatgpt.com/codex/cloud/settings/usage).'
      }
    ],
    reviews: [],
    reviewComments: [
      {
        user: trustedBotUser(),
        original_commit_id: HEAD_PR7,
        commit_id: HEAD_PR7,
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Guard fixed-step methods against spring stiffness**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

// 5. Usage-limit exhaustion without strictly newer clean completion
check('Usage limit with clean metadata lacking timestamps rejected', () => {
  const payload = {
    headSha: HEAD_PR7,
    prNumber: 7,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      {
        user: trustedBotUser(),
        body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_PR7}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
      },
      {
        user: trustedBotUser(),
        body: 'You have reached your Codex usage limits for code reviews.'
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('Usage limit followed by strictly newer clean completion on exact headSha accepted', () => {
  const payload = {
    headSha: HEAD_PR7,
    prNumber: 7,
    ...exactCi(HEAD_PR7),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      {
        user: trustedBotUser(),
        created_at: '2026-12-23T20:13:26Z',
        body: 'You have reached your Codex usage limits for code reviews.'
      },
      botStateComment(HEAD_PR7, { has_any_findings: false, has_unresolved_findings: false, status: 'completed' }, '2026-12-23T21:30:00Z')
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), true);
});

// 6. Contradictory evidence: clean metadata vs exact-head inline P1
check('Contradictory inline P1 on headSha blocks clean metadata', () => {
  const payload = {
    headSha: HEAD_PR7,
    prNumber: 7,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      botStateComment(HEAD_PR7, { has_any_findings: false, has_unresolved_findings: false, status: 'completed' })
    ],
    reviews: [],
    reviewComments: [
      {
        user: trustedBotUser(),
        original_commit_id: HEAD_PR7,
        commit_id: HEAD_PR7,
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Unresolved defect**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

// 7. Stale commit SHA in metadata
check('Stale commit SHA in metadata rejected', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 6,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR7, {})],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 8. In-progress review status (including with preview fallback)
check('In-progress review rejected even with preview fallback', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 6,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    preview: true,
    allApplicableChecksPassed: true,
    noKnownBlockers: true,
    reviewUnavailableHours: 5,
    pendingExternalAudits: [{ headSha: HEAD_PR6, prNumber: 6, reason: 'PENDING' }],
    comments: [
      botStateComment(HEAD_PR6, { status: 'running', has_any_findings: null, has_unresolved_findings: null })
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 9. Failing CI
check('Failing CI rejected despite clean review', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 6,
    ciPassed: false,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR6, {})],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 10. Independent ChatGPT auditor CHANGES_REQUIRED, malformed JSON, and independentAuditFindings
check('ChatGPT CHANGES_REQUIRED blocks clean Codex review', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 6,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      botStateComment(HEAD_PR6, {}),
      {
        user: { login: 'principal-auditor', id: 12345, type: 'User' },
        author_association: 'COLLABORATOR',
        created_at: '2026-12-23T22:00:00Z',
        body: `<!-- ZEPHYR_AI_VERDICT_V3 -->\n\`\`\`json\n{"verdict":"CHANGES_REQUIRED","reviewedHeadSha":"${HEAD_PR6}","prNumber":6,"findings":[{"severity":"P1","title":"Stiffness issue"}]}\n\`\`\``
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('Malformed ZEPHYR_AI_VERDICT_V3 JSON from owner rejected', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 6,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      botStateComment(HEAD_PR6, {}),
      {
        user: ownerUser(),
        author_association: 'OWNER',
        body: '<!-- ZEPHYR_AI_VERDICT_V3 -->\n```json\n{bad json\n```'
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('Unresolved independentAuditFindings P1 blocks merge', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 6,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    independentAuditFindings: [{ severity: 'P1', resolved: false, summary: 'Math bug' }],
    comments: [botStateComment(HEAD_PR6, {})],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 11. Builder ledger entries cannot substitute for authenticated review
check('Builder ledger entries cannot authorize merge', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 6,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    ledger: { verdict: 'VERIFIED' },
    ledgerVerdict: 'VERIFIED',
    claimedVerified: true,
    comments: [],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 12. PR #1/#3/#5 shape: clean first-pass trusted Codex review
check('PR #1/#3/#5 shape: clean first-pass trusted Codex review accepted', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 1,
    ...exactCi(HEAD_PR6),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR6, { has_any_findings: false, has_unresolved_findings: false, status: 'completed' })],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), true);
});

// 13. PR #2/#4/#8 shape: prior-commit P1 cleared by exact-head clean Codex metadata
check('PR #2/#4/#8 shape: prior-commit P1 cleared by exact-head clean Codex metadata accepted', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 8,
    ...exactCi(HEAD_PR8),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      botStateComment(HEAD_PR8, { has_any_findings: false, has_unresolved_findings: false, status: 'completed' }, '2026-12-23T21:45:15Z')
    ],
    reviews: [],
    reviewComments: [
      {
        user: trustedBotUser(),
        original_commit_id: PRIOR_PR8,
        commit_id: PRIOR_PR8,
        created_at: '2026-12-23T21:07:54Z',
        updated_at: '2026-12-23T21:07:54Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Preserve recorded layout-shift precision during migration**'
      }
    ]
  };
  assert.equal(gate(payload), true);
});

// 14. Legacy reviews[] shape
check('Legacy reviews[] shape with trustedBotId accepted', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 5,
    ...exactCi(HEAD_PR6),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [],
    reviews: [
      {
        commitSha: HEAD_PR6,
        login: 'chatgpt-codex-connector[bot]',
        userId: TRUSTED_BOT_ID,
        completed: true,
        unresolvedMajorCount: 0
      }
    ],
    reviewComments: []
  };
  assert.equal(gate(payload), true);
});

// 15. Owner attestation with matching vs mismatched ownerId
check('Valid owner attestation accepted when enabled and no Codex review exists', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ...exactCi(HEAD_PR6),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    allowSameAccountAttestation: true,
    comments: [
      {
        user: ownerUser(),
        author_association: 'OWNER',
        body: `<!-- ZEPHYR_AI_VERDICT_V3 -->\n\`\`\`json\n{"verdict":"VERIFIED","reviewerIdentity":"chatgpt-principal-auditor","reviewedHeadSha":"${HEAD_PR6}","prNumber":9,"findings":[]}\n\`\`\``
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), true);
});

check('Owner attestation with mismatched ownerId rejected', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    allowSameAccountAttestation: true,
    comments: [
      {
        user: { login: 'Z3PHYR-LABS', id: 111111, type: 'User' },
        author_association: 'OWNER',
        body: `<!-- ZEPHYR_AI_VERDICT_V3 -->\n\`\`\`json\n{"verdict":"VERIFIED","reviewerIdentity":"chatgpt-principal-auditor","reviewedHeadSha":"${HEAD_PR6}","prNumber":9,"findings":[]}\n\`\`\``
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 16. Codex PR #9 Cycle-1 P1 #1 (5039373671): Paired-author exact-head inline P1 checks
check('PR #9 cycle-1 P1 #1: unresolved exact-head inline P1 from OWNER blocked despite clean Codex metadata', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR6, {}, '2026-12-23T21:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: ownerUser(),
        author_association: 'OWNER',
        original_commit_id: HEAD_PR6,
        commit_id: HEAD_PR6,
        created_at: '2026-12-23T21:05:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Owner-reported blocker**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

check('PR #9 cycle-1 P1 #1: identical payload authored by trusted bot blocked', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR6, {}, '2026-12-23T21:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: trustedBotUser(),
        author_association: 'NONE',
        original_commit_id: HEAD_PR6,
        commit_id: HEAD_PR6,
        created_at: '2026-12-23T21:05:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Bot-reported blocker**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

check('PR #9 cycle-1 P1 #1: unresolved exact-head inline P1 from COLLABORATOR blocked', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    trustedAuditorId: 777777,
    comments: [botStateComment(HEAD_PR6, {}, '2026-12-23T21:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: { login: 'principal-auditor', id: 777777, type: 'User' },
        author_association: 'COLLABORATOR',
        original_commit_id: HEAD_PR6,
        commit_id: HEAD_PR6,
        created_at: '2026-12-23T21:05:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Auditor-reported blocker**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

check('PR #9 cycle-1 P1 #1: resolved exact-head inline P1 from OWNER accepted', () => {
  const payload = {
    headSha: HEAD_PR6,
    prNumber: 9,
    ...exactCi(HEAD_PR6),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR6, {}, '2026-12-23T21:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: ownerUser(),
        author_association: 'OWNER',
        original_commit_id: HEAD_PR6,
        commit_id: HEAD_PR6,
        isResolved: true,
        created_at: '2026-12-23T21:05:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Resolved blocker**'
      }
    ]
  };
  assert.equal(gate(payload), true);
});

// 17. Codex PR #9 Cycle-1 P1 #2 (5039373680): Prior-commit inline P1 strict timestamp ordering
check('PR #9 cycle-1 P1 #2: clean Codex summary (20:00Z) cannot clear newer prior-commit bot P1 (21:00Z)', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 8,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T20:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: trustedBotUser(),
        original_commit_id: PRIOR_PR8,
        commit_id: PRIOR_PR8,
        created_at: '2026-12-23T21:00:00Z',
        updated_at: '2026-12-23T21:00:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Concurrent newer finding**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

check('PR #9 cycle-1 P1 #2: prior-commit bot P1 lacking timestamp fails closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 8,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T20:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: trustedBotUser(),
        original_commit_id: PRIOR_PR8,
        commit_id: PRIOR_PR8,
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Missing timestamp finding**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

check('PR #9 cycle-1 P1 #2: clean Codex metadata lacking timestamp cannot clear prior-commit bot P1', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 8,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      {
        user: trustedBotUser(),
        body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${HEAD_PR8}","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->`
      }
    ],
    reviews: [],
    reviewComments: [
      {
        user: trustedBotUser(),
        original_commit_id: PRIOR_PR8,
        commit_id: PRIOR_PR8,
        created_at: '2026-12-23T19:00:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Prior finding**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

// 18. Trusted human prior-commit inline P1 requires resolution or newer pinned VERIFIED verdict
check('Prior-commit OWNER inline P1 cannot be cleared by Codex metadata alone', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T21:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: ownerUser(),
        author_association: 'OWNER',
        original_commit_id: PRIOR_PR8,
        commit_id: PRIOR_PR8,
        created_at: '2026-12-23T20:00:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Owner prior-commit finding**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

check('Prior-commit OWNER inline P1 cleared by strictly newer exact-head OWNER VERIFIED verdict', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ...exactCi(HEAD_PR8),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      botStateComment(HEAD_PR8, {}, '2026-12-23T21:00:00Z'),
      {
        user: ownerUser(),
        author_association: 'OWNER',
        created_at: '2026-12-23T21:30:00Z',
        body: `<!-- ZEPHYR_AI_VERDICT_V3 -->\n\`\`\`json\n{"verdict":"VERIFIED","reviewerIdentity":"chatgpt-principal-auditor","reviewedHeadSha":"${HEAD_PR8}","prNumber":9,"findings":[]}\n\`\`\``
      }
    ],
    reviews: [],
    reviewComments: [
      {
        user: ownerUser(),
        author_association: 'OWNER',
        original_commit_id: PRIOR_PR8,
        commit_id: PRIOR_PR8,
        created_at: '2026-12-23T20:00:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Owner prior-commit finding**'
      }
    ]
  };
  assert.equal(gate(payload), true);
});

// 19. Trusted human CHANGES_REQUESTED review blocks clean Codex metadata
check('Trusted OWNER CHANGES_REQUESTED review on headSha blocks clean Codex metadata', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T21:00:00Z')],
    reviews: [
      {
        user: ownerUser(),
        author_association: 'OWNER',
        commit_id: HEAD_PR8,
        state: 'CHANGES_REQUESTED'
      }
    ],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 20. Contradictory same-timestamp Codex state comments and prose receipt usage-limit bypass
check('Contradictory same-timestamp exact-head Codex state comments fail closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      botStateComment(HEAD_PR8, { has_any_findings: false, has_unresolved_findings: false }, '2026-12-23T21:00:00Z'),
      botStateComment(HEAD_PR8, { has_any_findings: true, has_unresolved_findings: true }, '2026-12-23T21:00:00Z')
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('Prose codex-review-receipt:v1 comment cannot override Codex usage limit', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [
      {
        user: trustedBotUser(),
        created_at: '2026-12-23T20:00:00Z',
        body: 'You have reached your Codex usage limits for code reviews.'
      },
      {
        user: trustedBotUser(),
        created_at: '2026-12-23T21:00:00Z',
        body: `<!-- codex-review-receipt:v1 -->\nCodex Review: Didn't find any major issues.\n**Reviewed commit:** \`${HEAD_PR8.slice(0, 10)}\``
      }
    ],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 21. Codex PR #9 Cycle-2 P1 (5039432857): Preserve collaborator blockers when trustedAuditorId is pinned
check('PR #9 cycle-2 P1: collaborator 77 unresolved inline P1 blocked WITHOUT trustedAuditorId', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T21:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: { login: 'collab-77', id: 77, type: 'User' },
        author_association: 'COLLABORATOR',
        original_commit_id: HEAD_PR8,
        commit_id: HEAD_PR8,
        created_at: '2026-12-23T21:05:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Collaborator blocker**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

check('PR #9 cycle-2 P1: collaborator 77 unresolved inline P1 STILL blocked WITH trustedAuditorId: 88', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    trustedAuditorId: 88,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T21:00:00Z')],
    reviews: [],
    reviewComments: [
      {
        user: { login: 'collab-77', id: 77, type: 'User' },
        author_association: 'COLLABORATOR',
        original_commit_id: HEAD_PR8,
        commit_id: HEAD_PR8,
        created_at: '2026-12-23T21:05:00Z',
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Collaborator blocker**'
      }
    ]
  };
  assert.equal(gate(payload), false);
});

check('PR #9 cycle-2 P1: collaborator 77 exact-head CHANGES_REQUESTED STILL blocked WITH trustedAuditorId: 88', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    trustedAuditorId: 88,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T21:00:00Z')],
    reviews: [
      {
        user: { login: 'collab-77', id: 77, type: 'User' },
        author_association: 'COLLABORATOR',
        commit_id: HEAD_PR8,
        state: 'CHANGES_REQUESTED',
        submitted_at: '2026-12-23T21:05:00Z'
      }
    ],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 22. Prior-commit human CHANGES_REQUESTED review handling
check('Prior-commit collaborator 77 CHANGES_REQUESTED blocks clean Codex metadata', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T21:00:00Z')],
    reviews: [
      {
        user: { login: 'collab-77', id: 77, type: 'User' },
        author_association: 'COLLABORATOR',
        commit_id: PRIOR_PR8,
        state: 'CHANGES_REQUESTED',
        submitted_at: '2026-12-23T20:00:00Z'
      }
    ],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('Prior-commit collaborator 77 CHANGES_REQUESTED cleared by strictly newer exact-head APPROVED review from collaborator 77', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 9,
    ...exactCi(HEAD_PR8),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-23T21:00:00Z')],
    reviews: [
      {
        user: { login: 'collab-77', id: 77, type: 'User' },
        author_association: 'COLLABORATOR',
        commit_id: PRIOR_PR8,
        state: 'CHANGES_REQUESTED',
        submitted_at: '2026-12-23T20:00:00Z'
      },
      {
        user: { login: 'collab-77', id: 77, type: 'User' },
        author_association: 'COLLABORATOR',
        commit_id: HEAD_PR8,
        state: 'APPROVED',
        submitted_at: '2026-12-23T21:30:00Z'
      }
    ],
    reviewComments: []
  };
  assert.equal(gate(payload), true);
});

// 23. HD-2026-12-24-03: 3-hour preview fallback permanently removed for merges to main
check('HD-2026-12-24-03: 3-hour preview fallback with zero external reviews MUST fail closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    preview: true,
    allApplicableChecksPassed: true,
    noKnownBlockers: true,
    reviewUnavailableHours: 24,
    pendingExternalAudits: [{ headSha: HEAD_PR8, prNumber: 25, reason: 'REVIEW_UNAVAILABLE' }],
    comments: [],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('HD-2026-12-24-03: missing review evidence with green CI MUST fail closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    ciHeadSha: HEAD_PR8,
    prHeadSha: HEAD_PR8,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 24. HD-2026-12-24-03: Mismatched CI evidence & live pre-merge head SHA recheck
check('HD-2026-12-24-03: mismatched ciHeadSha blocks clean Codex review', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    ciHeadSha: PRIOR_PR8,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('HD-2026-12-24-03: mismatched prHeadSha (stale pre-merge snapshot) blocks clean Codex review', () => {
  const payload = {
    headSha: HEAD_PR8,
    prHeadSha: PRIOR_PR8,
    prNumber: 25,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('HD-2026-12-24-03: ciChecks entry with mismatched head_sha fails closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    ciChecks: [
      { name: 'core', status: 'completed', conclusion: 'success', head_sha: HEAD_PR8 },
      { name: 'browser', status: 'completed', conclusion: 'success', head_sha: PRIOR_PR8 }
    ],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('HD-2026-12-24-03: ciChecks entry not completed or non-success fails closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    ciChecks: [
      { name: 'core', status: 'completed', conclusion: 'success', head_sha: HEAD_PR8 },
      { name: 'windows', status: 'in_progress', conclusion: null, head_sha: HEAD_PR8 }
    ],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('HD-2026-12-24-03: empty ciChecks array fails closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    ciChecks: [],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('HD-2026-12-24-03: exact matching prHeadSha, ciHeadSha, requiredCiChecks, ciChecks, and clean Codex review passes', () => {
  const payload = {
    headSha: HEAD_PR8,
    prHeadSha: HEAD_PR8,
    currentHeadSha: HEAD_PR8,
    ciHeadSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    requiredCiChecks: ['core', 'browser'],
    ciChecks: [
      { name: 'core', status: 'completed', conclusion: 'success', head_sha: HEAD_PR8 },
      { name: 'browser', status: 'completed', conclusion: 'success', head_sha: HEAD_PR8 }
    ],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), true);
});

check('HD-2026-12-24-03: omitted or empty requiredCiChecks MUST fail closed', () => {
  const omitted = {
    headSha: HEAD_PR8,
    ciHeadSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    ciChecks: [{ name: 'core', status: 'completed', conclusion: 'success', head_sha: HEAD_PR8 }],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(omitted), false);

  const empty = { ...omitted, requiredCiChecks: [] };
  assert.equal(gate(empty), false);
});

check('HD-2026-12-24-03: incomplete requiredCiChecks (missing required check) MUST fail closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    ciHeadSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    requiredCiChecks: ['core', 'accounting', 'browser'],
    ciChecks: [
      { name: 'core', status: 'completed', conclusion: 'success', head_sha: HEAD_PR8 },
      { name: 'accounting', status: 'completed', conclusion: 'success', head_sha: HEAD_PR8 }
    ],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 25. Codex PR #25 P1 falsification tests: omitted CI evidence & omitted per-check SHA/status MUST fail closed
check('Codex PR #25 P1: omitted ciHeadSha and ciChecks with ciPassed:true MUST fail closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('Codex PR #25 P1: ciChecks entry omitting head_sha and status MUST fail closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    ciHeadSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    requiredCiChecks: ['core'],
    ciChecks: [{ conclusion: 'success' }],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('Codex PR #25 P1: ciChecks entry omitting status MUST fail closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    ciHeadSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    requiredCiChecks: ['core'],
    ciChecks: [{ name: 'core', conclusion: 'success', head_sha: HEAD_PR8 }],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

check('Codex PR #25 P1: ciChecks entry omitting head_sha MUST fail closed', () => {
  const payload = {
    headSha: HEAD_PR8,
    ciHeadSha: HEAD_PR8,
    prNumber: 25,
    ciPassed: true,
    requiredCiChecks: ['core'],
    ciChecks: [{ name: 'core', status: 'completed', conclusion: 'success' }],
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    comments: [botStateComment(HEAD_PR8, {}, '2026-12-24T15:00:00Z')],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(payload), false);
});

// 26. HD-2026-12-24-03: Comprehensive progress-accounting & governance regression suite
const {
  validateAccounting,
  listMergedPrCommits,
  isMetadataOnlyCommit,
  METADATA_ONLY_ALLOWLIST
} = require('./verify-progress-accounting.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const REPO_ROOT = path.resolve(__dirname, '..');
function loadAccountingFixtures() {
  return {
    ledger: JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/LEDGER.json'), 'utf8')),
    dag: JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/ROADMAP_DAG.json'), 'utf8')),
    metrics: JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/METRICS.json'), 'utf8')),
    remediationRegister: JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/REMEDIATION_REGISTER_HD06.json'), 'utf8'))
  };
}

check('HD-2026-12-24-03 accounting: live repo passes strict validation with zero warnings', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const res = validateAccounting({ ledger, dag, metrics, checkGitHistory: true, requireFullHistory: false, repoDir: REPO_ROOT });
  assert.equal(res.ok, true, 'Live repo accounting failed: ' + res.errors.join('; '));
  assert(['PASSED', 'SKIPPED_SHALLOW_CHECKOUT'].includes(res.gitHistoryVerification));
});

check('HD-2026-12-24-03 accounting: historical SHA corruption (headSha, mergeCommit, remediationHeadSha) and short SHAs fail closed', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  // Reproduce Round 16 corrupted 40-char mergeCommit not present in git history
  const corrupted = JSON.parse(JSON.stringify(ledger));
  const r16 = corrupted.rounds.find(r => r.round === 16);
  r16.mergeCommit = '04fa79c65825287e500ea1e8470a1cb6f5a34ec8';
  const corruptRes = validateAccounting({
    ledger: corrupted,
    dag,
    metrics,
    checkGitHistory: true,
    requireFullHistory: true,
    shallowCheckFn: () => false,
    gitCheckFn: sha => sha !== '04fa79c65825287e500ea1e8470a1cb6f5a34ec8',
    headCheckFn: () => true
  });
  assert.equal(corruptRes.ok, false);
  assert.equal(corruptRes.gitHistoryVerification, 'FAILED');
  assert(corruptRes.errors.some(e => e.includes('Round 16') && e.includes('not found in git history')));

  // Codex PR #25 cycle-2 P1 reproduction: corrupted 40-char headSha ('0'.repeat(40)) MUST fail closed
  const badHead = JSON.parse(JSON.stringify(ledger));
  badHead.rounds[0].headSha = '0'.repeat(40);
  const badHeadRes = validateAccounting({
    ledger: badHead,
    dag,
    metrics,
    checkGitHistory: true,
    requireFullHistory: true,
    shallowCheckFn: () => false,
    gitCheckFn: () => true,
    headCheckFn: sha => sha !== '0'.repeat(40)
  });
  assert.equal(badHeadRes.ok, false);
  assert.equal(badHeadRes.gitHistoryVerification, 'FAILED');
  assert(badHeadRes.errors.some(e => e.includes('Round 1') && e.includes('headSha')));

  // Corrupted 40-char remediationHeadSha on a defect record MUST fail closed
  const badDefectHead = JSON.parse(JSON.stringify(ledger));
  badDefectHead.defects[0].remediationHeadSha = '0'.repeat(40);
  const badDefectRes = validateAccounting({
    ledger: badDefectHead,
    dag,
    metrics,
    checkGitHistory: true,
    requireFullHistory: true,
    shallowCheckFn: () => false,
    gitCheckFn: sha => sha !== '0'.repeat(40),
    headCheckFn: () => true
  });
  assert.equal(badDefectRes.ok, false);
  assert.equal(badDefectRes.gitHistoryVerification, 'FAILED');
  assert(badDefectRes.errors.some(e => e.includes('remediationHeadSha')));

  // Abbreviated 7-char SHA on any historical round or defect MUST fail
  const shortLedger = JSON.parse(JSON.stringify(ledger));
  shortLedger.rounds[0].mergeCommit = 'a59ada4';
  const shortRes = validateAccounting({ ledger: shortLedger, dag, metrics, checkGitHistory: false });
  assert.equal(shortRes.ok, false);
  assert(shortRes.errors.some(e => e.includes('invalid 40-char mergeCommit')));
});

check('HD-2026-12-24-03 accounting: duplicate milestone records in LEDGER.json are rejected', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const dupLedger = JSON.parse(JSON.stringify(ledger));
  const dupMetrics = JSON.parse(JSON.stringify(metrics));
  dupLedger.rounds.push({ ...dupLedger.rounds[0], round: 99, prNumber: 99 });
  dupMetrics.summary.totalRoundsCompleted += 1;
  dupMetrics.window += 1;
  const dupRes = validateAccounting({ ledger: dupLedger, dag, metrics: dupMetrics, checkGitHistory: false });
  assert.equal(dupRes.ok, false);
  assert(dupRes.errors.some(e => e.includes('Duplicate completed core milestone record')));
});

check('HD-2026-12-24-03 accounting: governance-only merges do not inflate product rotation or milestone completion %', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const govLedger = JSON.parse(JSON.stringify(ledger));
  const govMetrics = JSON.parse(JSON.stringify(metrics));
  // Backfill any live deferred governance entry so adding synthetic newer round #250 tests rotation isolation cleanly
  for (const g of govLedger.governanceMerges || []) {
    if (g.mergeCommitResolution === 'git_history_by_pr_number') {
      delete g.mergeCommitResolution;
      g.headSha = HEAD_PR8;
      g.mergeCommit = HEAD_PR8;
    }
  }
  govLedger.rounds.push({
    round: 25,
    kind: 'governance',
    taskId: 'governance-hd-2026-12-24-03',
    prNumber: 250,
    headSha: HEAD_PR8,
    mergeCommit: HEAD_PR8,
    product: 'governance',
    verdict: 'VERIFIED',
    reviewer: 'chatgpt-codex-connector[bot]'
  });
  govMetrics.rounds.push({ round: 25, taskId: 'governance-hd-2026-12-24-03', product: 'governance', verdict: 'VERIFIED' });
  govMetrics.summary.totalRoundsCompleted += 1;
  govMetrics.window += 1;
  govMetrics.summary.remediationRounds += 1;
  govMetrics.summary.epistemicGatedMerges += 1;
  const effVerified = govLedger.rounds.filter(r => (r.auditedVerdict || r.verdict) === 'VERIFIED').length;
  govMetrics.summary.verificationRate = (Math.round((effVerified / govLedger.rounds.length) * 1000) / 10).toFixed(1) + '%';
  // Valid governance-only merge leaves product rotation & featureRoundsCompleted unchanged
  const okRes = validateAccounting({ ledger: govLedger, dag, metrics: govMetrics, checkGitHistory: false });
  assert.equal(okRes.ok, true, 'Governance-only merge should pass without changing product counts: ' + okRes.errors.join('; '));
  assert.equal(okRes.summary.coreCompleted, ledger.progressAccounting.originalFeatureRoadmap.completedMilestones);

  // If governance merge erroneously increments completedMilestones or product rotation, validator rejects it
  const distortedLedger = JSON.parse(JSON.stringify(govLedger));
  distortedLedger.rotation.foundry += 1;
  const badRes = validateAccounting({ ledger: distortedLedger, dag, metrics: govMetrics, checkGitHistory: false });
  assert.equal(badRes.ok, false);
  assert(badRes.errors.some(e => e.includes('rotation.foundry')));
});

check('HD-2026-12-24-03 accounting: shallow checkout explicitly reports SKIPPED_SHALLOW_CHECKOUT and fails under requireFullHistory', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const nonStrict = validateAccounting({
    ledger,
    dag,
    metrics,
    checkGitHistory: true,
    requireFullHistory: false,
    shallowCheckFn: () => true
  });
  assert.equal(nonStrict.ok, true);
  assert.equal(nonStrict.gitHistoryVerification, 'SKIPPED_SHALLOW_CHECKOUT');
  assert.equal(nonStrict.summary.gitHistoryChecked, false);

  const strict = validateAccounting({
    ledger,
    dag,
    metrics,
    checkGitHistory: true,
    requireFullHistory: true,
    shallowCheckFn: () => true
  });
  assert.equal(strict.ok, false);
  assert.equal(strict.gitHistoryVerification, 'FAILED');
  assert(strict.errors.some(e => e.includes('Shallow git checkout')));
});

check('HD-2026-12-24-03 accounting: incorrect or projected progress totals are rejected', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const projectedLedger = JSON.parse(JSON.stringify(ledger));
  projectedLedger.progressAccounting.originalFeatureRoadmap.completedMilestones += 1;
  projectedLedger.progressAccounting.originalFeatureRoadmap.completionPercent = 85.7;
  const projRes = validateAccounting({ ledger: projectedLedger, dag, metrics, checkGitHistory: false });
  assert.equal(projRes.ok, false);
  assert(projRes.errors.some(e => e.includes('unique merged core milestone count')));

  const badMetrics = JSON.parse(JSON.stringify(metrics));
  badMetrics.summary.featureRoundsCompleted += 1;
  const metricsRes = validateAccounting({ ledger, dag, metrics: badMetrics, checkGitHistory: false });
  assert.equal(metricsRes.ok, false);
  assert(metricsRes.errors.some(e => e.includes('featureRoundsCompleted')));
});

check('Post-merge reconciliation: unrecorded merged PR in git history fails closed', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const res = validateAccounting({
    ledger, dag, metrics,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [{ sha: 'f'.repeat(40), prNumber: 999, subject: 'feat(reality): unrecorded (#999)' }]
  });
  assert.equal(res.ok, false);
  assert(res.errors.some(e => e.includes('Post-merge reconciliation drift') && e.includes('PR #999')));
});

check('Post-merge reconciliation: governance PR #30 in governanceMerges passes without inflating product milestones', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const pr30 = (ledger.governanceMerges || []).find(g => g.prNumber === 30);
  assert(pr30 && pr30.excludedFromProductMilestones === true);
  const res = validateAccounting({
    ledger, dag, metrics,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [{ sha: pr30.mergeCommit, prNumber: 30, subject: 'chore(orchestration): triad (#30)' }]
  });
  assert.equal(res.ok, true, res.errors.join('; '));
  const expectedCoreCompleted = dag.tasks.filter(t => t.phase <= 4 && t.status === 'completed').length;
  assert.equal(res.summary.coreCompleted, expectedCoreCompleted);
});

check('Post-merge reconciliation: mismatched mergeCommit SHA in git history fails closed', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const res = validateAccounting({
    ledger, dag, metrics,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [{ sha: 'e'.repeat(40), prNumber: 29, subject: 'feat(reality): reality-7 (#29)' }]
  });
  assert.equal(res.ok, false);
  assert(res.errors.some(e => e.includes('Post-merge reconciliation mismatch') && e.includes('PR #29')));
});

check('Post-merge reconciliation: missing/corrupt baseline or git log failure fails closed (AUD-PR32-002)', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const badBaseLedger = { ...ledger, baseline: '0'.repeat(40) };
  const r1 = validateAccounting({
    ledger: badBaseLedger, dag, metrics,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false,
    gitCheckFn: sha => sha !== '0'.repeat(40),
    headCheckFn: () => true
  });
  assert.equal(r1.ok, false);
  assert.equal(r1.gitHistoryVerification, 'FAILED');

  const noBaseLedger = { ...ledger, baseline: undefined };
  const r2 = validateAccounting({
    ledger: noBaseLedger, dag, metrics,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.gitHistoryVerification, 'FAILED');
});

// Helper: derive expected breakdown metrics dynamically from fixture objects (no hardcoded 26/24/2/0)
function deriveExpectedCounts(ledger, dag) {
  const coreTasks = dag.tasks.filter(t => t.phase <= 4);
  const coreIds = new Set(coreTasks.map(t => t.id));
  const mergedCoreMilestones = coreTasks.filter(t => t.status === 'completed').length;
  const openDefectIds = new Set();
  for (const r of ledger.rounds) {
    if (!coreIds.has(r.taskId)) continue;
    const eff = r.auditedVerdict || r.verdict;
    if (
      r.retrospectiveAudit?.status === 'OPEN_REMEDIATION_REQUIRED' ||
      ((eff === 'MERGED_WITH_UNRESOLVED_P1_DEFECTS' ||
        eff === 'MERGED_WITH_FAILED_CI' ||
        eff === 'MERGED_WITH_STALE_AUDIT_AND_FAILED_CI') &&
        !r.remediationPrNumber)
    ) {
      openDefectIds.add(r.taskId);
    }
  }
  const mergedWithOpenDefects = openDefectIds.size;
  const historicallyAcceptedMilestones = mergedCoreMilestones - mergedWithOpenDefects;
  const triadVerifiedRounds = ledger.rounds.filter(
    r =>
      r.reviewer === 'zephyr-adversarial-auditor+zephyr-final-arbiter' &&
      (r.auditedVerdict || r.verdict) === 'VERIFIED' &&
      r.ciVerifiedAtMerge !== false
  ).length;
  return {
    mergedCoreMilestones,
    historicallyAcceptedMilestones,
    mergedWithOpenDefects,
    triadVerifiedRounds
  };
}

// Helper: isolated synthetic governance fixture (independent of future live LEDGER state)
function makeSyntheticGovFixture() {
  const { ledger, dag, metrics, remediationRegister } = loadAccountingFixtures();
  const l = JSON.parse(JSON.stringify(ledger));
  const d = JSON.parse(JSON.stringify(dag));
  const m = JSON.parse(JSON.stringify(metrics));
  const reg = JSON.parse(JSON.stringify(remediationRegister));
  // Backfill any live deferred governance entry and choose synthetic PR numbers strictly above all live PRs
  const maxLivePr = Math.max(
    33,
    ...l.rounds.map(r => r.prNumber || 0),
    ...l.governanceMerges.map(g => g.prNumber || 0)
  );
  const prA = maxLivePr + 10;
  const prB = prA + 1;
  for (const g of l.governanceMerges) {
    if (g.mergeCommitResolution === 'git_history_by_pr_number') {
      delete g.mergeCommitResolution;
      g.headSha = '9'.repeat(40);
      g.mergeCommit = '8'.repeat(40);
    }
  }
  const prAEntry = {
    prNumber: prA,
    kind: 'governance',
    decisionRef: 'HD-2026-12-25-06',
    mergeCommitResolution: 'git_history_by_pr_number',
    excludedFromProductMilestones: true
  };
  l.governanceMerges.push(prAEntry);
  const govCount = l.governanceMerges.length;
  l.progressAccounting.honestProgressBreakdown.governanceMergesExcluded = govCount;
  d.progressAccounting.honestProgressBreakdown.governanceMergesExcluded = govCount;
  m.honestProgressBreakdown.governanceMergesExcluded = govCount;
  return { ledger: l, dag: d, metrics: m, remediationRegister: reg, prA, prB };
}

// 27. HD-2026-12-25-06 Stage 1 regression tests (SYS-002, SYS-016, SYS-017, SYS-041)
check('HD-2026-12-25-06 [1]: synthetic pre-registered governance PR passes via git_history_by_pr_number with dynamically derived honest counts', () => {
  const { ledger, dag, metrics, remediationRegister, prA } = makeSyntheticGovFixture();
  const expected = deriveExpectedCounts(ledger, dag);
  const prAMergeSha = 'a'.repeat(40);
  const res = validateAccounting({
    ledger, dag, metrics, remediationRegister,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [
      { sha: prAMergeSha, prNumber: prA, subject: `chore(governance): HD-06 Stage 1 (#${prA})` }
    ]
  });
  assert.equal(res.ok, true, `PR #${prA} deferred governance merge should pass: ` + res.errors.join('; '));
  assert.equal(res.summary.mergedPrsReconciled, 1);
  assert.equal(res.summary.mergedCoreMilestones, expected.mergedCoreMilestones);
  assert.equal(res.summary.historicallyAcceptedMilestones, expected.historicallyAcceptedMilestones);
  assert.equal(res.summary.mergedWithOpenDefects, expected.mergedWithOpenDefects);
  assert.equal(res.summary.currentlyReverifiedMilestones, ledger.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones);
  assert.equal(res.summary.triadVerifiedRounds, expected.triadVerifiedRounds);
  assert.equal(res.summary.governanceMergesExcluded, ledger.governanceMerges.length);
});

check('HD-2026-12-25-06 [2]: synthetic backfill PR passes; >1 unresolved, older unresolved vs gov or product PR, missing decisionRef, or round deferral fail closed', () => {
  const { ledger, dag, metrics, remediationRegister, prA, prB } = makeSyntheticGovFixture();
  const prAHead = 'b'.repeat(40);
  const prAMerge = 'c'.repeat(40);
  const prBMerge = 'd'.repeat(40);

  // Backfill prA with 40-char SHAs, pre-register prB with git_history_by_pr_number
  const l34 = JSON.parse(JSON.stringify(ledger));
  const d34 = JSON.parse(JSON.stringify(dag));
  const m34 = JSON.parse(JSON.stringify(metrics));
  const prAEntry = l34.governanceMerges.find(g => g.prNumber === prA);
  assert(prAEntry);
  delete prAEntry.mergeCommitResolution;
  prAEntry.headSha = prAHead;
  prAEntry.mergeCommit = prAMerge;
  l34.governanceMerges.push({
    prNumber: prB,
    kind: 'governance',
    decisionRef: 'HD-2026-12-25-06',
    mergeCommitResolution: 'git_history_by_pr_number',
    excludedFromProductMilestones: true
  });
  const newGovCount = l34.governanceMerges.length;
  l34.progressAccounting.honestProgressBreakdown.governanceMergesExcluded = newGovCount;
  d34.progressAccounting.honestProgressBreakdown.governanceMergesExcluded = newGovCount;
  m34.honestProgressBreakdown.governanceMergesExcluded = newGovCount;

  const ok34 = validateAccounting({
    ledger: l34, dag: d34, metrics: m34, remediationRegister,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [
      { sha: prAMerge, prNumber: prA, subject: `chore(governance): HD-06 Stage 1 (#${prA})` },
      { sha: prBMerge, prNumber: prB, subject: `chore(governance): HD-06 Stage 2 (#${prB})` }
    ]
  });
  assert.equal(ok34.ok, true, `PR #${prB} backfilling PR #${prA} should pass: ` + ok34.errors.join('; '));
  assert.equal(ok34.summary.mergedPrsReconciled, 2);

  // >1 unresolved governance entry MUST fail closed
  const lTwo = JSON.parse(JSON.stringify(ledger));
  lTwo.governanceMerges.push({
    prNumber: prB,
    kind: 'governance',
    decisionRef: 'HD-2026-12-25-06',
    mergeCommitResolution: 'git_history_by_pr_number',
    excludedFromProductMilestones: true
  });
  const twoRes = validateAccounting({ ledger: lTwo, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(twoRes.ok, false);
  assert(twoRes.errors.some(e => e.includes('allows at most 1 entry')));

  // Older governance entry left unresolved while newer governance entry exists MUST fail closed
  const lOlder = JSON.parse(JSON.stringify(ledger));
  lOlder.governanceMerges.push({
    prNumber: prB,
    kind: 'governance',
    decisionRef: 'HD-2026-12-25-06',
    headSha: 'e'.repeat(40),
    mergeCommit: 'f'.repeat(40),
    excludedFromProductMilestones: true
  });
  const olderRes = validateAccounting({ ledger: lOlder, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(olderRes.ok, false);
  assert(olderRes.errors.some(e => e.includes('must record exact 40-char')));

  // AUD-PR33-004 / ARB-PR33-005: newer product PR in rounds[] while older governance PR is still deferred MUST fail closed
  const lProdNewer = JSON.parse(JSON.stringify(ledger));
  const dProdNewer = JSON.parse(JSON.stringify(dag));
  const mProdNewer = JSON.parse(JSON.stringify(metrics));
  lProdNewer.rounds = lProdNewer.rounds.filter(r => r.taskId !== 'foundry-7');
  dProdNewer.tasks.find(t => t.id === 'foundry-7').status = 'completed';
  lProdNewer.rounds.push({
    round: 99,
    taskId: 'foundry-7',
    prNumber: prB,
    headSha: '1'.repeat(40),
    mergeCommit: '2'.repeat(40),
    product: 'foundry',
    verdict: 'VERIFIED',
    reviewer: 'chatgpt-codex-connector[bot]'
  });
  const prodNewerRes = validateAccounting({ ledger: lProdNewer, dag: dProdNewer, metrics: mProdNewer, remediationRegister, checkGitHistory: false });
  assert.equal(prodNewerRes.ok, false);
  assert(prodNewerRes.errors.some(e => e.includes(`PR #${prA}`) && e.includes(`PR #${prB}`) && e.includes('must record exact 40-char')));

  // Missing decisionRef on deferred entry MUST fail closed
  const lNoRef = JSON.parse(JSON.stringify(ledger));
  delete lNoRef.governanceMerges.find(g => g.prNumber === prA).decisionRef;
  const noRefRes = validateAccounting({ ledger: lNoRef, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(noRefRes.ok, false);
  assert(noRefRes.errors.some(e => e.includes('non-empty decisionRef')));

  // Product milestone round using mergeCommitResolution MUST fail closed
  const lBadRound = JSON.parse(JSON.stringify(ledger));
  lBadRound.rounds[0].mergeCommitResolution = 'git_history_by_pr_number';
  const badRoundRes = validateAccounting({ ledger: lBadRound, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(badRoundRes.ok, false);
  assert(badRoundRes.errors.some(e => e.includes('cannot use mergeCommitResolution')));
});

check('HD-2026-12-25-06 [3]: governance PRs cannot increment product counts/rotation; duplicate round prNumbers, collisions, and METRICS window mismatch fail closed', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const expectedCore = dag.tasks.filter(t => t.phase <= 4 && t.status === 'completed').length;

  // Trying to inflate rotation or completedMilestones fails
  const badRot = JSON.parse(JSON.stringify(ledger));
  badRot.rotation.foundry += 1;
  assert.equal(validateAccounting({ ledger: badRot, dag, metrics, checkGitHistory: false }).ok, false);

  const badPct = JSON.parse(JSON.stringify(ledger));
  badPct.progressAccounting.originalFeatureRoadmap.completedMilestones = expectedCore + 1;
  assert.equal(validateAccounting({ ledger: badPct, dag, metrics, checkGitHistory: false }).ok, false);

  // Duplicate prNumber in rounds[] MUST fail closed
  const dupPr = JSON.parse(JSON.stringify(ledger));
  dupPr.rounds[1].prNumber = dupPr.rounds[0].prNumber;
  const dupPrRes = validateAccounting({ ledger: dupPr, dag, metrics, checkGitHistory: false });
  assert.equal(dupPrRes.ok, false);
  assert(dupPrRes.errors.some(e => e.includes('Duplicate PR number in LEDGER.json rounds')));

  // Collision between rounds[] and governanceMerges[] PR number MUST fail closed
  const collide = JSON.parse(JSON.stringify(ledger));
  collide.governanceMerges.push({
    prNumber: collide.rounds[0].prNumber,
    kind: 'governance',
    decisionRef: 'HD-2026-12-25-06',
    headSha: '1'.repeat(40),
    mergeCommit: '2'.repeat(40),
    excludedFromProductMilestones: true
  });
  const colRes = validateAccounting({ ledger: collide, dag, metrics, checkGitHistory: false });
  assert.equal(colRes.ok, false);
  assert(colRes.errors.some(e => e.includes('cannot appear in both rounds and governanceMerges')));

  // METRICS.json window mismatch MUST fail closed
  const badWin = JSON.parse(JSON.stringify(metrics));
  badWin.window = ledger.rounds.length - 1;
  const winRes = validateAccounting({ ledger, dag, metrics: badWin, checkGitHistory: false });
  assert.equal(winRes.ok, false);
  assert(winRes.errors.some(e => e.includes('METRICS.json window')));
});

check('HD-2026-12-25-06 [4 & 5]: path-based metadata allowlist rejects chore(ledger): touching reality/contacts.js, accepts metadata-only commits, supports standard merge commits, and preserves failed-merge honesty', () => {
  assert.equal(isMetadataOnlyCommit(['docs/engineering/LEDGER.json']), true);
  assert.equal(isMetadataOnlyCommit(Array.from(METADATA_ONLY_ALLOWLIST)), true);
  assert.equal(isMetadataOnlyCommit([]), false);
  assert.equal(isMetadataOnlyCommit(['docs/engineering/LEDGER.json', 'reality/contacts.js']), false);

  // Real temporary git repo end-to-end test for listMergedPrCommits
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-acct-'));
  const git = args => execFileSync('git', args, { cwd: tmpDir, encoding: 'utf8' }).trim();
  try {
    git(['init', '-b', 'main']);
    git(['config', 'user.email', 'test@example.invalid']);
    git(['config', 'user.name', 'Test']);
    fs.mkdirSync(path.join(tmpDir, 'docs/engineering'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'reality'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'docs/engineering/LEDGER.json'), '{}');
    fs.writeFileSync(path.join(tmpDir, 'reality/contacts.js'), '// initial\n');
    git(['add', '.']);
    git(['commit', '-m', 'baseline']);
    const baseSha = git(['rev-parse', 'HEAD']);

    // Truly metadata-only chore(ledger) commit -> MUST be skipped
    fs.writeFileSync(path.join(tmpDir, 'docs/engineering/LEDGER.json'), '{"ok":true}');
    git(['add', 'docs/engineering/LEDGER.json']);
    git(['commit', '-m', 'chore(ledger): update metadata (#28)']);

    // Malicious chore(ledger) commit modifying reality/contacts.js -> MUST NOT be skipped and MUST fail closed!
    fs.writeFileSync(path.join(tmpDir, 'reality/contacts.js'), '// tampered\n');
    fs.writeFileSync(path.join(tmpDir, 'docs/engineering/LEDGER.json'), '{"tampered":true}');
    git(['add', '.']);
    git(['commit', '-m', 'chore(ledger): spoof metadata (#99)']);
    const spoofSha = git(['rev-parse', 'HEAD']);

    // Standard GitHub merge commit (`Merge pull request #100`) -> MUST be detected
    git(['checkout', '-b', 'feat-100']);
    fs.writeFileSync(path.join(tmpDir, 'reality/contacts.js'), '// pr100\n');
    git(['add', 'reality/contacts.js']);
    git(['commit', '-m', 'pr100 change']);
    git(['checkout', 'main']);
    git(['merge', '--no-ff', 'feat-100', '-m', 'Merge pull request #100 from Z3PHYR-LABS/feat-100']);
    const merge100Sha = git(['rev-parse', 'HEAD']);

    const detected = listMergedPrCommits(baseSha, tmpDir);
    assert.deepEqual(
      detected.map(d => ({ prNumber: d.prNumber, sha: d.sha })),
      [
        { prNumber: 100, sha: merge100Sha },
        { prNumber: 99, sha: spoofSha }
      ],
      'Metadata-only #28 skipped; spoofed chore(ledger) #99 and Merge pull request #100 both detected'
    );

    // Feed detected commits into validateAccounting -> MUST fail closed on PR #99 and PR #100
    const { ledger, dag, metrics } = loadAccountingFixtures();
    const failRes = validateAccounting({
      ledger: { ...ledger, baseline: baseSha },
      dag,
      metrics,
      checkGitHistory: true,
      requireFullHistory: true,
      repoDir: tmpDir,
      shallowCheckFn: () => false,
      gitCheckFn: () => true,
      headCheckFn: () => true
    });
    assert.equal(failRes.ok, false);
    assert(failRes.errors.some(e => e.includes('PR #99') && e.includes('Post-merge reconciliation drift')));
    assert(failRes.errors.some(e => e.includes('PR #100') && e.includes('Post-merge reconciliation drift')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Rewriting historical failed merges (PR #28 / #29) to VERIFIED breaks accounting & METRICS parity
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const rewritten = JSON.parse(JSON.stringify(ledger));
  const r28 = rewritten.rounds.find(r => r.prNumber === 28);
  assert.equal(r28.verdict, 'MERGED_WITH_STALE_AUDIT_AND_FAILED_CI');
  assert.equal(r28.ciVerifiedAtMerge, false);
  r28.verdict = 'VERIFIED';
  r28.auditedVerdict = 'VERIFIED';
  r28.ciVerifiedAtMerge = true;
  r28.retrospectiveAudit.status = 'RESOLVED';
  const rwRes = validateAccounting({ ledger: rewritten, dag, metrics, checkGitHistory: false });
  assert.equal(rwRes.ok, false);
  assert(rwRes.errors.some(e => e.includes('METRICS.json rounds[26]') || e.includes('epistemicGatedMerges') || e.includes('mergedWithOpenDefects')));

  // Dropping remediationPrNumber on failed merge PR #28 breaks honestProgressBreakdown
  const unrem = JSON.parse(JSON.stringify(ledger));
  const r28u = unrem.rounds.find(r => r.prNumber === 28);
  delete r28u.remediationPrNumber;
  r28u.retrospectiveAudit.status = 'OPEN_REMEDIATION_REQUIRED';
  const unremRes = validateAccounting({ ledger: unrem, dag, metrics, checkGitHistory: false });
  assert.equal(unremRes.ok, false);
  assert(unremRes.errors.some(e => e.includes('mergedWithOpenDefects') || e.includes('historicallyAcceptedMilestones')));

  // Dropping PR #32/41 remediationHeadSha / invalid SHA on defects breaks accounting
  const badDef = JSON.parse(JSON.stringify(ledger));
  badDef.defects.find(d => d.id === 'reality-verification-browser-missing-contacts-script').remediationHeadSha = 'bad';
  assert.equal(validateAccounting({ ledger: badDef, dag, metrics, checkGitHistory: false }).ok, false);

  // Duplicate non-metadata PR commit in mergedPrs fails closed AND sets gitHistoryVerification='FAILED' (ARB-PR33-008)
  const dupMergedRes = validateAccounting({
    ledger, dag, metrics,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [
      { sha: '1'.repeat(40), prNumber: 33, subject: 'chore(governance): first (#33)' },
      { sha: '2'.repeat(40), prNumber: 33, subject: 'chore(governance): spoof (#33)' }
    ]
  });
  assert.equal(dupMergedRes.ok, false);
  assert.equal(dupMergedRes.gitHistoryVerification, 'FAILED');
  assert(dupMergedRes.errors.some(e => e.includes('duplicate PR commit: PR #33')));

  // SYS-041: METRICS.json triadVerifiedRounds mismatch fails closed
  const badTriad = JSON.parse(JSON.stringify(metrics));
  badTriad.summary.triadVerifiedRounds = metrics.summary.triadVerifiedRounds + 1;
  const triadRes = validateAccounting({ ledger, dag, metrics: badTriad, checkGitHistory: false });
  assert.equal(triadRes.ok, false);
  assert(triadRes.errors.some(e => e.includes('triadVerifiedRounds')));
});

// 28. Falsification tests for Agent B & Agent C PR #33 findings
check('HD-2026-12-25-06 [remediation AUD-PR33-002..005, ARB-PR33-001..008]: currentlyReverified, register DAG/Phase-5 gate, METRICS strictness, auditedVerdict, and gitHistoryVerification', () => {
  const { ledger, dag, metrics, remediationRegister } = loadAccountingFixtures();

  // [AUD-PR33-002 / ARB-PR33-001] strict cross-file equality for currentlyReverifiedMilestones
  const liveRev = ledger.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones;
  assert.equal(dag.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones, liveRev);
  assert.equal(metrics.honestProgressBreakdown.currentlyReverifiedMilestones, liveRev);
  const diffRevMetrics = JSON.parse(JSON.stringify(metrics));
  diffRevMetrics.honestProgressBreakdown.currentlyReverifiedMilestones = liveRev === 0 ? 1 : liveRev - 1;
  const diffRevRes = validateAccounting({ ledger, dag, metrics: diffRevMetrics, remediationRegister, checkGitHistory: false });
  assert.equal(diffRevRes.ok, false);
  assert(diffRevRes.errors.some(e => e.includes('currentlyReverifiedMilestones') && e.includes('must match')));

  // Claiming currentlyReverifiedMilestones > 0 while all 4 products have open P0/P1 issues MUST fail closed
  const inflatedL = JSON.parse(JSON.stringify(ledger));
  const inflatedD = JSON.parse(JSON.stringify(dag));
  const inflatedM = JSON.parse(JSON.stringify(metrics));
  inflatedL.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones = 24;
  inflatedD.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones = 24;
  inflatedM.honestProgressBreakdown.currentlyReverifiedMilestones = 24;
  const allOpenReg = JSON.parse(JSON.stringify(remediationRegister));
  for (const prod of ['foundry', 'dimension', 'reality', 'motionscope']) {
    const issue = allOpenReg.issues.find(i => i.product === prod && (i.severity === 'P0' || i.severity === 'P1'));
    assert(issue, `Expected P0/P1 register issue for ${prod}`);
    issue.status = 'OPEN';
  }
  const inflatedRes = validateAccounting({
    ledger: inflatedL, dag: inflatedD, metrics: inflatedM, remediationRegister: allOpenReg, checkGitHistory: false
  });
  assert.equal(inflatedRes.ok, false);
  assert(inflatedRes.errors.some(e => e.includes('currentlyReverifiedMilestones') && e.includes('open P0/P1')));

  // [ARB-PR33-007] REMEDIATION_REGISTER_HD06.json dependency stage ordering: dep.stage <= issue.stage for ALL 64 issues
  const regById = new Map(remediationRegister.issues.map(i => [i.id, i]));
  for (const issue of remediationRegister.issues) {
    for (const depId of issue.dependencies) {
      const dep = regById.get(depId);
      assert(dep, `${issue.id} missing dependency ${depId}`);
      assert(dep.stage <= issue.stage, `${issue.id} (stage ${issue.stage}) depends on later-stage ${depId} (stage ${dep.stage})`);
    }
  }

  // [AUD-PR33-003 / ARB-PR33-002] Register corruption & stage inversion rejected
  const badReg = JSON.parse(JSON.stringify(remediationRegister));
  badReg.issues.find(i => i.id === 'SYS-055').stage = 5;
  const badStageRes = validateAccounting({ ledger, dag, metrics, remediationRegister: badReg, checkGitHistory: false });
  assert.equal(badStageRes.ok, false);
  assert(badStageRes.errors.some(e => e.includes('SYS-055') && e.includes('stage')));

  const badCountReg = JSON.parse(JSON.stringify(remediationRegister));
  badCountReg.severityCounts.P0 = 99;
  const badCountRes = validateAccounting({ ledger, dag, metrics, remediationRegister: badCountReg, checkGitHistory: false });
  assert.equal(badCountRes.ok, false);
  assert(badCountRes.errors.some(e => e.includes('severityCounts')));

  // [AUD-PR33-003 / ARB-PR33-002] 28/28 completed core milestones, 0 open round defects, deferredReleasePhaseStatus='READY':
  // REMEDIATION_REGISTER_HD06.json (phase5Authorized: false / containmentActive: true / open issues) MUST STILL block Phase 5!
  const makeClean28Fixture = () => {
    const l28 = JSON.parse(JSON.stringify(ledger));
    const d28 = JSON.parse(JSON.stringify(dag));
    const m28 = JSON.parse(JSON.stringify(metrics));
    l28.governanceMerges = l28.governanceMerges.filter(g => g.prNumber < 33);
    for (const t of d28.tasks) {
      if (t.phase <= 4) t.status = 'completed';
    }
    // Remediate rounds 26 & 27 cleanly and add foundry-7 & motionscope-7
    for (const r of l28.rounds) {
      if (r.prNumber === 28 || r.prNumber === 29) {
        r.auditedVerdict = 'VERIFIED';
        r.verdict = 'VERIFIED';
        if (r.retrospectiveAudit) r.retrospectiveAudit.status = 'RESOLVED';
        r.ciVerifiedAtMerge = true;
      }
    }
    const existingTaskIds = new Set(l28.rounds.map(r => r.taskId));
    let nextRound = l28.rounds.length + 1;
    let nextPr = 900;
    if (!existingTaskIds.has('foundry-7')) {
      l28.rounds.push({ round: nextRound++, taskId: 'foundry-7', prNumber: nextPr++, headSha: '1'.repeat(40), mergeCommit: '2'.repeat(40), product: 'foundry', verdict: 'VERIFIED', reviewer: 'chatgpt-codex-connector[bot]' });
    }
    if (!existingTaskIds.has('motionscope-7')) {
      l28.rounds.push({ round: nextRound++, taskId: 'motionscope-7', prNumber: nextPr++, headSha: '3'.repeat(40), mergeCommit: '4'.repeat(40), product: 'motionscope', verdict: 'VERIFIED', reviewer: 'chatgpt-codex-connector[bot]' });
    }
    l28.rotation = { foundry: 7, dimension: 7, reality: 7, motionscope: 7 };
    l28.currentState.deferredReleasePhaseStatus = 'READY';
    d28.tasks.find(t => t.phase === 5).status = 'completed';
    const phase5Tasks = d28.tasks.filter(t => t.phase === 5);
    const phase5Done = phase5Tasks.filter(t => t.status === 'completed').length;
    const phase5Pct = Math.round((phase5Done / phase5Tasks.length) * 1000) / 10;
    l28.progressAccounting.originalFeatureRoadmap = { totalMilestones: 28, completedMilestones: 28, completionPercent: 100 };
    l28.progressAccounting.crossPlatformReleaseReadiness.completedMilestones = phase5Done;
    l28.progressAccounting.crossPlatformReleaseReadiness.completionPercent = phase5Pct;
    d28.progressAccounting.originalFeatureRoadmap = { ...d28.progressAccounting.originalFeatureRoadmap, completedMilestones: 28, completionPercent: 100 };
    d28.progressAccounting.crossPlatformReleaseReadiness.completedMilestones = phase5Done;
    d28.progressAccounting.crossPlatformReleaseReadiness.completionPercent = phase5Pct;
    const govCount = l28.governanceMerges.length;
    const bd = {
      mergedCoreMilestones: 28,
      historicallyAcceptedMilestones: 28,
      currentlyReverifiedMilestones: 0,
      mergedWithOpenDefects: 0,
      releaseMilestonesCompleted: phase5Done,
      governanceMergesExcluded: govCount
    };
    l28.progressAccounting.honestProgressBreakdown = { ...bd };
    d28.progressAccounting.honestProgressBreakdown = { ...bd };
    m28.honestProgressBreakdown = { ...bd };
    m28.window = l28.rounds.length;
    m28.rounds = l28.rounds.map(r => ({ round: r.round, taskId: r.taskId, product: r.product, verdict: r.auditedVerdict || r.verdict }));
    const verCount = l28.rounds.filter(r => (r.auditedVerdict || r.verdict) === 'VERIFIED').length;
    const triadCount = deriveExpectedCounts(l28, d28).triadVerifiedRounds;
    m28.summary = {
      totalRoundsCompleted: l28.rounds.length,
      featureRoundsCompleted: 28,
      remediationRounds: 1,
      roundsPerProduct: { foundry: 7, dimension: 7, reality: 7, motionscope: 7 },
      rotationParity: 'EQUAL_OR_TARGETING_PARITY',
      verificationRate: (Math.round((verCount / l28.rounds.length) * 1000) / 10).toFixed(1) + '%',
      unresolvedRoundDefects: 0,
      openRegisterP0P1Issues: 0,
      unresolvedP0P1Defects: 0,
      epistemicGatedMerges: verCount,
      triadVerifiedRounds: triadCount
    };
    return { l28, d28, m28 };
  };

  // Blocked by unauthorized remediationRegister even though core is 28/28, mergedWithOpenDefects===0, deferredReleasePhaseStatus==='READY'
  const blocked28 = makeClean28Fixture();
  const blockedReg = JSON.parse(JSON.stringify(remediationRegister));
  blockedReg.phase5Authorized = false;
  const openP0P1Count = blockedReg.issues.filter(i => (i.severity === 'P0' || i.severity === 'P1') && i.status !== 'CLOSED' && i.status !== 'VERIFIED_CLOSED').length;
  blocked28.m28.summary.openRegisterP0P1Issues = openP0P1Count;
  blocked28.m28.summary.unresolvedP0P1Defects = openP0P1Count;
  const blockedRes = validateAccounting({
    ledger: blocked28.l28, dag: blocked28.d28, metrics: blocked28.m28,
    remediationRegister: blockedReg, checkGitHistory: false
  });
  assert.equal(blockedRes.ok, false);
  assert(blockedRes.errors.some(e => e.includes('remediation register') || e.includes('phase5Authorized')));

  // Positive control: once ALL register issues are closed with valid evidence, containmentActive=false, and phase5Authorized=true, 28/28 + Phase 5 passes!
  const clear28 = makeClean28Fixture();
  const closedReg = JSON.parse(JSON.stringify(remediationRegister));
  closedReg.containmentActive = false;
  closedReg.phase5Authorized = true;
  for (const i of closedReg.issues) {
    i.status = 'VERIFIED_CLOSED';
    i.correctivePr = i.correctivePr || 35;
    i.correctiveCommit = i.correctiveCommit || 'a'.repeat(40);
    i.auditorBResult = 'CLEAN';
    i.auditorCResult = 'VERIFIED';
  }
  const clearRes = validateAccounting({
    ledger: clear28.l28, dag: clear28.d28, metrics: clear28.m28,
    remediationRegister: closedReg, checkGitHistory: false
  });
  assert.equal(clearRes.ok, true, 'Clean 28/28 + closed authorized register should pass Phase 5: ' + clearRes.errors.join('; '));

  // [AUD-PR33-005 / ARB-PR33-003 / AUD-PR33-R2-007] Dynamic derivation for live METRICS.json validation
  const expectedOpenRoundDefects = deriveExpectedCounts(ledger, dag).mergedWithOpenDefects;
  const expectedOpenRegP0P1 = remediationRegister.issues.filter(
    i => (i.severity === 'P0' || i.severity === 'P1') && i.status !== 'CLOSED' && i.status !== 'VERIFIED_CLOSED'
  ).length;
  const expectedTotalUnresolvedP0P1 = Math.max(expectedOpenRoundDefects, expectedOpenRegP0P1);
  assert.equal(metrics.summary.unresolvedRoundDefects, expectedOpenRoundDefects);
  assert.equal(metrics.summary.openRegisterP0P1Issues, expectedOpenRegP0P1);
  assert.equal(metrics.summary.unresolvedP0P1Defects, expectedTotalUnresolvedP0P1);
  const omitRate = JSON.parse(JSON.stringify(metrics));
  delete omitRate.summary.verificationRate;
  assert.equal(validateAccounting({ ledger, dag, metrics: omitRate, remediationRegister, checkGitHistory: false }).ok, false);
  const lieDefects = JSON.parse(JSON.stringify(metrics));
  lieDefects.summary.unresolvedP0P1Defects = expectedTotalUnresolvedP0P1 > 0 ? expectedTotalUnresolvedP0P1 - 1 : 99;
  assert.equal(validateAccounting({ ledger, dag, metrics: lieDefects, remediationRegister, checkGitHistory: false }).ok, false);

  // [ARB-PR33-008] auditedVerdict overrides verdict for epistemicGatedMerges / triadVerifiedRounds & all reconciliation errors fail gitHistoryVerification
  const auditOverride = JSON.parse(JSON.stringify(ledger));
  auditOverride.rounds.find(r => r.prNumber === 26).auditedVerdict = 'MERGED_WITH_FAILED_CI';
  const aoRes = validateAccounting({ ledger: auditOverride, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(aoRes.ok, false);
  assert(aoRes.errors.some(e => e.includes('epistemicGatedMerges') || e.includes('verificationRate')));

  const driftRes = validateAccounting({
    ledger, dag, metrics, remediationRegister,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [{ sha: 'f'.repeat(40), prNumber: 999, subject: 'feat: drift (#999)' }]
  });
  assert.equal(driftRes.ok, false);
  assert.equal(driftRes.gitHistoryVerification, 'FAILED');
});

// 29. Falsification tests for Round-2 findings (AUD-PR33-R2-001..007)
check('HD-2026-12-25-06 [R2 AUD-PR33-R2-001..006]: strict register booleans, openDefectCoreIds exclusion, mandatory register/breakdown, METRICS parity, cycles/close evidence, ciVerifiedAtMerge & prNumber', () => {
  const { ledger, dag, metrics, remediationRegister } = loadAccountingFixtures();

  // AUD-PR33-R2-001a: missing/non-boolean phase5Authorized or containmentActive MUST fail closed
  const nonBoolReg = JSON.parse(JSON.stringify(remediationRegister));
  nonBoolReg.phase5Authorized = 'true';
  delete nonBoolReg.containmentActive;
  const nbRes = validateAccounting({ ledger, dag, metrics, remediationRegister: nonBoolReg, checkGitHistory: false });
  assert.equal(nbRes.ok, false);
  assert(nbRes.errors.some(e => e.includes('phase5Authorized') && e.includes('boolean')));
  assert(nbRes.errors.some(e => e.includes('containmentActive') && e.includes('boolean')));

  // AUD-PR33-R2-001b: openDefectCoreIds (e.g., dimension-7) in reverifiedMilestoneIds MUST fail even if product P0/P1 issues are closed
  const partialReg = JSON.parse(JSON.stringify(remediationRegister));
  partialReg.phase5Authorized = undefined; // non-boolean also tests !== true branch
  for (const i of partialReg.issues) {
    if (i.product === 'dimension') {
      i.status = 'VERIFIED_CLOSED';
      i.correctivePr = 35;
      i.correctiveCommit = 'a'.repeat(40);
      i.auditorBResult = 'CLEAN';
      i.auditorCResult = 'VERIFIED';
    }
  }
  const openDefRevL = JSON.parse(JSON.stringify(ledger));
  const openDefRevD = JSON.parse(JSON.stringify(dag));
  const openDefRevM = JSON.parse(JSON.stringify(metrics));
  const d7Open = openDefRevL.rounds.find(r => r.taskId === 'dimension-7');
  delete d7Open.remediationPrNumber;
  d7Open.retrospectiveAudit.status = 'OPEN_REMEDIATION_REQUIRED';
  openDefRevL.reverifiedMilestoneIds = ['dimension-7'];
  openDefRevL.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones = 1;
  openDefRevD.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones = 1;
  openDefRevM.honestProgressBreakdown.currentlyReverifiedMilestones = 1;
  const odrRes = validateAccounting({
    ledger: openDefRevL, dag: openDefRevD, metrics: openDefRevM, remediationRegister: partialReg, checkGitHistory: false
  });
  assert.equal(odrRes.ok, false);
  assert(odrRes.errors.some(e => e.includes('reverifiedMilestoneIds') && e.includes('open defect')));

  // AUD-PR33-R2-002: missing REMEDIATION_REGISTER_HD06.json (null) MUST fail closed when HD06/openRegisterP0P1Issues is active
  const missRegRes = validateAccounting({ ledger, dag, metrics, remediationRegister: null, checkGitHistory: false });
  assert.equal(missRegRes.ok, false);
  assert(missRegRes.errors.some(e => e.includes('Missing mandatory docs/engineering/REMEDIATION_REGISTER_HD06.json')));

  // AUD-PR33-R2-003: missing honestProgressBreakdown in any of the 3 JSONs MUST fail closed when register is active
  const noBdMetrics = JSON.parse(JSON.stringify(metrics));
  delete noBdMetrics.honestProgressBreakdown;
  const nbMetricsRes = validateAccounting({ ledger, dag, metrics: noBdMetrics, remediationRegister, checkGitHistory: false });
  assert.equal(nbMetricsRes.ok, false);
  assert(nbMetricsRes.errors.some(e => e.includes('METRICS.json honestProgressBreakdown') && e.includes('missing')));

  // AUD-PR33-R2-004: metrics.rounds[i] verdict drift and missing roundsPerProduct key MUST fail closed
  const badRoundVerdict = JSON.parse(JSON.stringify(metrics));
  badRoundVerdict.rounds[26].verdict = 'VERIFIED';
  const brvRes = validateAccounting({ ledger, dag, metrics: badRoundVerdict, remediationRegister, checkGitHistory: false });
  assert.equal(brvRes.ok, false);
  assert(brvRes.errors.some(e => e.includes('metrics.rounds[26]') || e.includes('METRICS.json rounds[26]')));

  const missingProdKey = JSON.parse(JSON.stringify(metrics));
  delete missingProdKey.summary.roundsPerProduct.foundry;
  const mpkRes = validateAccounting({ ledger, dag, metrics: missingProdKey, remediationRegister, checkGitHistory: false });
  assert.equal(mpkRes.ok, false);
  assert(mpkRes.errors.some(e => e.includes('roundsPerProduct.foundry')));

  // AUD-PR33-R2-005a: same-stage dependency cycle (SYS-001 <-> SYS-003 at stage 2) MUST fail closed
  const cycleReg = JSON.parse(JSON.stringify(remediationRegister));
  cycleReg.issues.find(i => i.id === 'SYS-001').stage = 2;
  cycleReg.issues.find(i => i.id === 'SYS-001').dependencies = ['SYS-003'];
  cycleReg.issues.find(i => i.id === 'SYS-003').stage = 2;
  cycleReg.issues.find(i => i.id === 'SYS-003').dependencies = ['SYS-001'];
  const cycRes = validateAccounting({ ledger, dag, metrics, remediationRegister: cycleReg, checkGitHistory: false });
  assert.equal(cycRes.ok, false);
  assert(cycRes.errors.some(e => e.includes('cycle')));

  // AUD-PR33-R2-005b: closing an issue without correctivePr, 40-char correctiveCommit, or non-PENDING auditorBResult/auditorCResult MUST fail closed
  const unverifiedCloseReg = JSON.parse(JSON.stringify(remediationRegister));
  const sys002Unverified = unverifiedCloseReg.issues.find(i => i.id === 'SYS-002');
  sys002Unverified.status = 'VERIFIED_CLOSED';
  sys002Unverified.correctiveCommit = null;
  sys002Unverified.auditorBResult = 'PENDING';
  sys002Unverified.auditorCResult = 'PENDING';
  const uvcRes = validateAccounting({ ledger, dag, metrics, remediationRegister: unverifiedCloseReg, checkGitHistory: false });
  assert.equal(uvcRes.ok, false);
  assert(uvcRes.errors.some(e => e.includes('SYS-002') && (e.includes('correctiveCommit') || e.includes('auditorBResult'))));

  // AUD-PR33-R2-006a: ciVerifiedAtMerge: false excludes round from verifiedRoundsCount / epistemicGatedMerges
  const badCiVerL = JSON.parse(JSON.stringify(ledger));
  badCiVerL.rounds.find(r => r.prNumber === 26).ciVerifiedAtMerge = false;
  const bcvRes = validateAccounting({ ledger: badCiVerL, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(bcvRes.ok, false);
  assert(bcvRes.errors.some(e => e.includes('epistemicGatedMerges') || e.includes('verificationRate')));

  // AUD-PR33-R2-006b: missing/invalid rounds[].prNumber MUST fail closed
  const badPrL = JSON.parse(JSON.stringify(ledger));
  delete badPrL.rounds[0].prNumber;
  const bprRes = validateAccounting({ ledger: badPrL, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(bprRes.ok, false);
  assert(bprRes.errors.some(e => e.includes('prNumber')));
});

// 30. Falsification tests for Round-3 findings (AUD-PR33-R3-001..005, ARB-PR33-R3-001..002)
check('HD-2026-12-25-06 [R3 AUD-PR33-R3-001..005]: phase5Authorized consistency, passing auditor allowlist & git commit check, product allowlist, HD-2026-12-25-06 registerRequired, strict ciVerifiedAtMerge & remediationPrNumber', () => {
  const { ledger, dag, metrics, remediationRegister } = loadAccountingFixtures();

  // AUD-PR33-R3-001a / ARB-PR33-R3-001: phase5Authorized=true with containmentActive=true or openIssues>0 MUST fail closed
  const badAuthReg = JSON.parse(JSON.stringify(remediationRegister));
  badAuthReg.containmentActive = true;
  badAuthReg.phase5Authorized = true;
  const baRes = validateAccounting({ ledger, dag, metrics, remediationRegister: badAuthReg, checkGitHistory: false });
  assert.equal(baRes.ok, false);
  assert(baRes.errors.some(e => e.includes('phase5Authorized=true') && (e.includes('containmentActive') || e.includes('open'))));

  const badAuthOpenReg = JSON.parse(JSON.stringify(remediationRegister));
  badAuthOpenReg.containmentActive = false;
  badAuthOpenReg.phase5Authorized = true;
  badAuthOpenReg.issues[0].status = 'OPEN';
  const baoRes = validateAccounting({ ledger, dag, metrics, remediationRegister: badAuthOpenReg, checkGitHistory: false });
  assert.equal(baoRes.ok, false);
  assert(baoRes.errors.some(e => e.includes('phase5Authorized=true') && e.includes('open')));

  // AUD-PR33-R3-001b: phase5Authorized=true with open P0/P1 issues MUST still enforce reverifiedMilestoneIds
  const partialOpenReg = JSON.parse(JSON.stringify(remediationRegister));
  partialOpenReg.phase5Authorized = true;
  partialOpenReg.containmentActive = false;
  for (const i of partialOpenReg.issues) {
    if (i.product === 'foundry') {
      i.status = 'VERIFIED_CLOSED';
      i.correctivePr = 35;
      i.correctiveCommit = 'a'.repeat(40);
      i.auditorBResult = 'CLEAN';
      i.auditorCResult = 'VERIFIED';
    }
  }
  // Ensure a non-foundry P1 remains OPEN regardless of live register state
  const openNonFoundryP1 = partialOpenReg.issues.find(i => i.product !== 'foundry' && (i.severity === 'P0' || i.severity === 'P1'));
  if (openNonFoundryP1) {
    openNonFoundryP1.status = 'OPEN';
  }
  const revL = JSON.parse(JSON.stringify(ledger));
  const revD = JSON.parse(JSON.stringify(dag));
  const revM = JSON.parse(JSON.stringify(metrics));
  delete revL.reverifiedMilestoneIds;
  revL.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones = 1;
  revD.progressAccounting.honestProgressBreakdown.currentlyReverifiedMilestones = 1;
  revM.honestProgressBreakdown.currentlyReverifiedMilestones = 1;
  const revRes = validateAccounting({
    ledger: revL, dag: revD, metrics: revM, remediationRegister: partialOpenReg, checkGitHistory: false
  });
  assert.equal(revRes.ok, false);
  assert(revRes.errors.some(e => e.includes('reverifiedMilestoneIds')));

  // AUD-PR33-R3-002a / ARB-PR33-R3-002: CLOSED/VERIFIED_CLOSED with non-passing auditorBResult/auditorCResult MUST fail closed
  const badAuditorReg = JSON.parse(JSON.stringify(remediationRegister));
  const s2 = badAuditorReg.issues.find(i => i.id === 'SYS-002');
  s2.status = 'VERIFIED_CLOSED';
  s2.correctivePr = 33;
  s2.correctiveCommit = 'a'.repeat(40);
  s2.auditorBResult = 'FINDINGS_RAISED';
  s2.auditorCResult = 'CHANGES_REQUIRED';
  const badAudRes = validateAccounting({ ledger, dag, metrics, remediationRegister: badAuditorReg, checkGitHistory: false });
  assert.equal(badAudRes.ok, false);
  assert(badAudRes.errors.some(e => e.includes('SYS-002') && e.includes('auditorBResult')));
  assert(badAudRes.errors.some(e => e.includes('SYS-002') && e.includes('auditorCResult')));

  // AUD-PR33-R3-002b: CLOSED/VERIFIED_CLOSED correctiveCommit absent from git history MUST fail closed and fail gitHistoryVerification
  const badCommitReg = JSON.parse(JSON.stringify(remediationRegister));
  const s2c = badCommitReg.issues.find(i => i.id === 'SYS-002');
  s2c.status = 'VERIFIED_CLOSED';
  s2c.correctivePr = 33;
  s2c.correctiveCommit = '9'.repeat(40);
  s2c.auditorBResult = 'CLEAN';
  s2c.auditorCResult = 'VERIFIED';
  const badComRes = validateAccounting({
    ledger, dag, metrics, remediationRegister: badCommitReg,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false,
    gitCheckFn: sha => sha !== '9'.repeat(40),
    headCheckFn: () => true,
    mergedPrsFn: () => []
  });
  assert.equal(badComRes.ok, false);
  assert.equal(badComRes.gitHistoryVerification, 'FAILED');
  assert(badComRes.errors.some(e => e.includes('SYS-002') && e.includes('correctiveCommit') && e.includes('not found in git history')));

  // AUD-PR33-R3-003: invalid issue.product MUST fail closed
  const badProdReg = JSON.parse(JSON.stringify(remediationRegister));
  badProdReg.issues.find(i => i.id === 'SYS-002').product = 'unknown-product';
  const badProdRes = validateAccounting({ ledger, dag, metrics, remediationRegister: badProdReg, checkGitHistory: false });
  assert.equal(badProdRes.ok, false);
  assert(badProdRes.errors.some(e => e.includes('SYS-002') && e.includes('product')));

  // AUD-PR33-R3-004: deferredReleasePhaseStatus='READY' + omitted openRegisterP0P1Issues still requires register when HD-2026-12-25-06 is in governanceMerges
  const stealthL = JSON.parse(JSON.stringify(ledger));
  stealthL.currentState.deferredReleasePhaseStatus = 'READY';
  const stealthM = JSON.parse(JSON.stringify(metrics));
  delete stealthM.summary.openRegisterP0P1Issues;
  const stealthRes = validateAccounting({ ledger: stealthL, dag, metrics: stealthM, remediationRegister: null, checkGitHistory: false });
  assert.equal(stealthRes.ok, false);
  assert(stealthRes.errors.some(e => e.includes('Missing mandatory docs/engineering/REMEDIATION_REGISTER_HD06.json')));

  // AUD-PR33-R3-005a: non-boolean ciVerifiedAtMerge ('false' or null) MUST fail closed
  const strCiL = JSON.parse(JSON.stringify(ledger));
  strCiL.rounds.find(r => r.prNumber === 26).ciVerifiedAtMerge = 'false';
  const strCiRes = validateAccounting({ ledger: strCiL, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(strCiRes.ok, false);
  assert(strCiRes.errors.some(e => e.includes('ciVerifiedAtMerge') && e.includes('boolean')));

  // AUD-PR33-R3-005b: invalid remediationPrNumber MUST fail closed
  const badRemPrL = JSON.parse(JSON.stringify(ledger));
  badRemPrL.rounds.find(r => r.prNumber === 6).remediationPrNumber = '9';
  const brpRes = validateAccounting({ ledger: badRemPrL, dag, metrics, remediationRegister, checkGitHistory: false });
  assert.equal(brpRes.ok, false);
  assert(brpRes.errors.some(e => e.includes('remediationPrNumber')));
});

// 30. Falsification (SYS-059): Quoted markers inside JSON summaries/code fences do not cause multi-marker rejection
check('SYS-059: quoted ZEPHYR markers inside JSON strings or code fences do not cause false-positive multi-marker rejection', () => {
  const headSha = 'a'.repeat(40);
  const reportComment = {
    id: 59001,
    user: { id: 1, login: 'Z3PHYR-LABS' },
    author_association: 'OWNER',
    created_at: '2026-12-25T12:00:00Z',
    updated_at: '2026-12-25T12:00:00Z',
    body: [
      '<!-- ZEPHYR_AUDIT_REPORT_V1 -->',
      '```json',
      JSON.stringify({
        schema: 'ZEPHYR_AUDIT_REPORT_V1',
        reportId: 'AUD-PR59-QUOTED-1',
        auditorIdentity: 'zephyr-adversarial-auditor',
        attestationType: 'same_account_attestation',
        prNumber: 59,
        reviewedHeadSha: headSha,
        status: 'clean',
        findings: [],
        summary: 'Verified separate <!-- ZEPHYR_AI_VERDICT_V3 --> and <!-- ZEPHYR_AUDIT_REPORT_V1 --> rules.'
      }, null, 2),
      '```'
    ].join('\n')
  };
  const verdictComment = {
    id: 59002,
    user: { id: 1, login: 'Z3PHYR-LABS' },
    author_association: 'OWNER',
    created_at: '2026-12-25T12:00:05Z',
    updated_at: '2026-12-25T12:00:05Z',
    body: [
      '<!-- ZEPHYR_AI_VERDICT_V3 -->',
      '```json',
      JSON.stringify({
        protocolVersion: '3.4',
        verdictId: 'ARB-PR59-QUOTED-1',
        reviewerIdentity: 'zephyr-final-arbiter',
        builderIdentity: 'zephyr-principal-builder',
        auditorIdentity: 'zephyr-adversarial-auditor',
        modelProvider: 'google-antigravity',
        modelFamily: 'gemini-4',
        independenceLevel: 'same_provider_isolated_context',
        attestationType: 'same_account_attestation',
        prNumber: 59,
        reviewedHeadSha: headSha,
        clearedFindingIds: [],
        verdict: 'VERIFIED',
        findings: [],
        summary: 'Checked <!-- ZEPHYR_AUDIT_REPORT_V1 --> independently.'
      }, null, 2),
      '```'
    ].join('\n')
  };
  const basePayload = {
    prNumber: 59,
    headSha,
    prHeadSha: headSha,
    currentHeadSha: headSha,
    baseRefName: 'main',
    ownerId: 1,
    allowTriadArbiterAttestation: true,
    requireQuadAuditors: false,
    ciPassed: true,
    ciHeadSha: headSha,
    requiredCiChecks: ['core'],
    ciChecks: [{ name: 'core', status: 'completed', conclusion: 'success', head_sha: headSha, app: { id: 15368 } }],
    comments: [reportComment, verdictComment],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(basePayload), true, 'Quoted markers inside JSON summary strings must not trigger multi-marker rejection');

  // Prose-only mention outside code block with no marker on its own line must not block
  const proseComment = {
    id: 59003,
    user: { id: 1, login: 'Z3PHYR-LABS' },
    author_association: 'OWNER',
    created_at: '2026-12-25T11:59:00Z',
    updated_at: '2026-12-25T11:59:00Z',
    body: 'Reminder: please post <!-- ZEPHYR_AUDIT_REPORT_V1 --> separately from your verdict.'
  };
  assert.equal(gate({ ...basePayload, comments: [proseComment, reportComment, verdictComment] }), true, 'Inline prose mention must not fail closed');

  // Standalone unparseable marker line from trusted auditor MUST still fail closed
  const malformedMarker = {
    id: 59004,
    user: { id: 1, login: 'Z3PHYR-LABS' },
    author_association: 'OWNER',
    created_at: '2026-12-25T12:01:00Z',
    updated_at: '2026-12-25T12:01:00Z',
    body: '<!-- ZEPHYR_AUDIT_REPORT_V1 -->\nnot valid json block'
  };
  assert.equal(gate({ ...basePayload, comments: [reportComment, verdictComment, malformedMarker] }), false, 'Standalone malformed marker must fail closed');
});

// 31. Falsification (AUD-PR40-001 / ARB-PR40-001): Inline backtick spans at line start MUST NOT open CommonMark code fences and hide blocking markers
check('AUD-PR40-001 / ARB-PR40-001: inline ```note``` at line start cannot hide blocking audit/verdict markers', () => {
  const headSha = 'b'.repeat(40);
  const cleanB = {
    id: 59101,
    user: { id: 1, login: 'Z3PHYR-LABS' },
    author_association: 'OWNER',
    created_at: '2026-12-25T12:00:00Z',
    updated_at: '2026-12-25T12:00:00Z',
    body: '<!-- ZEPHYR_AUDIT_REPORT_V1 -->\n```json\n' + JSON.stringify({
      schema: 'ZEPHYR_AUDIT_REPORT_V1',
      reportId: 'AUD-PR40-FENCE-1',
      auditorIdentity: 'zephyr-adversarial-auditor',
      attestationType: 'same_account_attestation',
      prNumber: 40,
      reviewedHeadSha: headSha,
      status: 'clean',
      findings: []
    }) + '\n```'
  };
  const cleanC = {
    id: 59102,
    user: { id: 1, login: 'Z3PHYR-LABS' },
    author_association: 'OWNER',
    created_at: '2026-12-25T12:00:05Z',
    updated_at: '2026-12-25T12:00:05Z',
    body: '<!-- ZEPHYR_AI_VERDICT_V3 -->\n```json\n' + JSON.stringify({
      protocolVersion: '3.4',
      verdictId: 'ARB-PR40-FENCE-1',
      reviewerIdentity: 'zephyr-final-arbiter',
      builderIdentity: 'zephyr-principal-builder',
      auditorIdentity: 'zephyr-adversarial-auditor',
      modelProvider: 'google-antigravity',
      modelFamily: 'gemini-4',
      independenceLevel: 'same_provider_isolated_context',
      attestationType: 'same_account_attestation',
      prNumber: 40,
      reviewedHeadSha: headSha,
      clearedFindingIds: [],
      verdict: 'VERIFIED',
      findings: []
    }) + '\n```'
  };
  const basePayload = {
    prNumber: 40,
    headSha,
    prHeadSha: headSha,
    currentHeadSha: headSha,
    baseRefName: 'main',
    ownerId: 1,
    allowTriadArbiterAttestation: true,
    ciPassed: true,
    ciHeadSha: headSha,
    requiredCiChecks: ['core'],
    ciChecks: [{ name: 'core', status: 'completed', conclusion: 'success', head_sha: headSha, app: { id: 15368 } }],
    comments: [cleanB, cleanC],
    reviews: [],
    reviewComments: []
  };
  assert.equal(gate(basePayload), true, 'Baseline clean pair must pass');

  // Case 1: Leading inline ```note``` before a blocking Agent B report MUST NOT suppress it
  const hiddenBlocker = {
    id: 59103,
    user: { id: 1, login: 'Z3PHYR-LABS' },
    author_association: 'OWNER',
    created_at: '2026-12-25T12:01:00Z',
    updated_at: '2026-12-25T12:01:00Z',
    body: [
      '```note```',
      '<!-- ZEPHYR_AUDIT_REPORT_V1 -->',
      '```json',
      JSON.stringify({
        schema: 'ZEPHYR_AUDIT_REPORT_V1',
        reportId: 'AUD-PR40-FENCE-BLOCK',
        auditorIdentity: 'zephyr-adversarial-auditor',
        attestationType: 'same_account_attestation',
        prNumber: 40,
        reviewedHeadSha: headSha,
        status: 'findings_raised',
        findings: [{ id: 'P1-HIDDEN', severity: 'P1' }]
      }),
      '```'
    ].join('\n')
  };
  assert.equal(gate.countStandaloneMarkers(hiddenBlocker.body, '<!-- ZEPHYR_AUDIT_REPORT_V1 -->'), 1, 'Inline ```note``` must not open a fence');
  assert.equal(gate({ ...basePayload, comments: [cleanB, cleanC, hiddenBlocker] }), false, 'Blocking report after inline ```note``` MUST fail closed');

  // Case 2: Clean VERIFIED + inline ```note``` + second blocking marker -> count === 2, gate() === false
  const smuggledPair = {
    id: 59104,
    user: { id: 1, login: 'Z3PHYR-LABS' },
    author_association: 'OWNER',
    created_at: '2026-12-25T12:01:05Z',
    updated_at: '2026-12-25T12:01:05Z',
    body: [
      cleanC.body,
      '```note```',
      '<!-- ZEPHYR_AI_VERDICT_V3 -->',
      '```json',
      JSON.stringify({
        protocolVersion: '3.4',
        verdictId: 'ARB-PR40-FENCE-BLOCK',
        reviewerIdentity: 'zephyr-final-arbiter',
        builderIdentity: 'zephyr-principal-builder',
        auditorIdentity: 'zephyr-adversarial-auditor',
        modelProvider: 'google-antigravity',
        modelFamily: 'gemini-4',
        independenceLevel: 'same_provider_isolated_context',
        attestationType: 'same_account_attestation',
        prNumber: 40,
        reviewedHeadSha: headSha,
        clearedFindingIds: [],
        verdict: 'CHANGES_REQUIRED',
        findings: [{ id: 'P1-SMUGGLED', severity: 'P1' }]
      }),
      '```'
    ].join('\n')
  };
  assert.equal(gate.countStandaloneMarkers(smuggledPair.body, '<!-- ZEPHYR_AI_VERDICT_V3 -->'), 2, 'Must detect both verdict markers after inline ```note```');
  assert.equal(gate({ ...basePayload, comments: [cleanB, smuggledPair] }), false, 'Smuggled second marker after inline ```note``` MUST fail closed');
});

// 32. HD-2026-12-26-02 Quad-Auditor Governance Suite (positive + negative regressions)
const QUAD_HEAD_SHA = 'd'.repeat(40);
const QUAD_PRIOR_SHA = 'e'.repeat(40);
const QUAD_REQUIRED_CI = [
  'core',
  'accounting',
  'browser',
  'unit',
  'monitor',
  'windows (foundry)',
  'windows (dimension)',
  'windows (reality)'
];

function makeQuadCiChecks(sha, overrides = {}) {
  return QUAD_REQUIRED_CI.map(name => ({
    name,
    status: 'completed',
    conclusion: 'success',
    head_sha: sha,
    app: { id: 15368 },
    ...(overrides[name] || {})
  }));
}

function makeQuadReport(role, reportId, sha = QUAD_HEAD_SHA, reportOverrides = {}, commentOverrides = {}) {
  const roleToIdentity = {
    scientific: 'zephyr-scientific-auditor',
    security: 'zephyr-security-auditor',
    product: 'zephyr-product-auditor'
  };
  const roleToId = { scientific: 61001, security: 61002, product: 61003 };
  const payload = {
    schema: 'ZEPHYR_AUDIT_REPORT_V1',
    reportId,
    auditorRole: role,
    auditorIdentity: roleToIdentity[role],
    attestationType: 'same_account_attestation',
    prNumber: 56,
    reviewedHeadSha: sha,
    status: 'clean',
    findings: [],
    summary: `Independent ${role} audit clean.`,
    ...reportOverrides
  };
  return {
    id: roleToId[role] || 61099,
    user: ownerUser(),
    author_association: 'OWNER',
    created_at: '2026-12-26T12:00:00Z',
    updated_at: '2026-12-26T12:00:00Z',
    body: `<!-- ZEPHYR_AUDIT_REPORT_V1 -->\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``,
    ...commentOverrides
  };
}

function makeQuadArbiter(sha = QUAD_HEAD_SHA, verdictOverrides = {}, commentOverrides = {}) {
  const payload = {
    protocolVersion: '3.5',
    verdictId: 'ARB-PR56-1',
    reviewerIdentity: 'zephyr-final-arbiter',
    builderIdentity: 'zephyr-principal-builder',
    modelProvider: 'google-antigravity',
    builderModelProvider: 'google-antigravity',
    modelFamily: 'gemini-4',
    independenceLevel: 'same_provider_isolated_context',
    attestationType: 'same_account_attestation',
    prNumber: 56,
    reviewedHeadSha: sha,
    auditorReportIds: {
      scientific: 'SCI-PR56-1',
      security: 'SEC-PR56-1',
      product: 'PRD-PR56-1'
    },
    clearedFindingIds: [],
    verdict: 'VERIFIED',
    findings: [],
    summary: 'Independent final arbiter synthesis clean.',
    ...verdictOverrides
  };
  return {
    id: 61004,
    user: ownerUser(),
    author_association: 'OWNER',
    created_at: '2026-12-26T12:01:00Z',
    updated_at: '2026-12-26T12:01:00Z',
    body: `<!-- ZEPHYR_AI_VERDICT_V3 -->\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``,
    ...commentOverrides
  };
}

function makeQuadPayload(overrides = {}) {
  return {
    prNumber: 56,
    headSha: QUAD_HEAD_SHA,
    prHeadSha: QUAD_HEAD_SHA,
    currentHeadSha: QUAD_HEAD_SHA,
    baseRefName: 'main',
    requireBaseMain: true,
    ciPassed: true,
    ciHeadSha: QUAD_HEAD_SHA,
    trustedCiAppId: 15368,
    requiredCiChecks: QUAD_REQUIRED_CI,
    ciChecks: makeQuadCiChecks(QUAD_HEAD_SHA),
    trustedBotId: TRUSTED_BOT_ID,
    ownerId: OWNER_ID,
    allowSameAccountAttestation: false,
    allowTriadArbiterAttestation: true,
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ],
    reviews: [],
    reviewComments: [],
    ...overrides
  };
}

check('HD-2026-12-26-02: quad-auditor happy path auto-enabled on PR #56+ with 4 distinct unedited comments + 8/8 CI passes', () => {
  assert.equal(gate.shouldRequireQuadAuditors({ prNumber: 56 }), true, 'PR #56 must auto-enable quad mode when AUDIT_PROGRAM_REGISTER.json is active');
  assert.equal(gate.shouldRequireQuadAuditors({ prNumber: 55 }), false, 'PR #55 must preserve legacy triad bootstrap');
  assert.equal(gate(makeQuadPayload()), true);
});

check('HD-2026-12-26-02: PR #55 legacy triad bootstrap passes, while explicit requireQuadAuditors:true on PR #55 rejects 2-auditor triad', () => {
  const legacyB = {
    id: 61101,
    user: ownerUser(),
    author_association: 'OWNER',
    created_at: '2026-12-26T12:00:00Z',
    updated_at: '2026-12-26T12:00:00Z',
    body: '<!-- ZEPHYR_AUDIT_REPORT_V1 -->\n```json\n' + JSON.stringify({
      schema: 'ZEPHYR_AUDIT_REPORT_V1',
      reportId: 'AUD-PR55-1',
      auditorIdentity: 'zephyr-adversarial-auditor',
      attestationType: 'same_account_attestation',
      prNumber: 55,
      reviewedHeadSha: QUAD_HEAD_SHA,
      status: 'clean',
      findings: []
    }) + '\n```'
  };
  const legacyC = {
    id: 61102,
    user: ownerUser(),
    author_association: 'OWNER',
    created_at: '2026-12-26T12:00:05Z',
    updated_at: '2026-12-26T12:00:05Z',
    body: '<!-- ZEPHYR_AI_VERDICT_V3 -->\n```json\n' + JSON.stringify({
      protocolVersion: '3.4',
      verdictId: 'ARB-PR55-1',
      reviewerIdentity: 'zephyr-final-arbiter',
      builderIdentity: 'zephyr-principal-builder',
      auditorIdentity: 'zephyr-adversarial-auditor',
      modelProvider: 'google-antigravity',
      modelFamily: 'gemini-4',
      independenceLevel: 'same_provider_isolated_context',
      attestationType: 'same_account_attestation',
      prNumber: 55,
      reviewedHeadSha: QUAD_HEAD_SHA,
      clearedFindingIds: [],
      verdict: 'VERIFIED',
      findings: []
    }) + '\n```'
  };
  const pr55Payload = makeQuadPayload({ prNumber: 55, comments: [legacyB, legacyC] });
  assert.equal(gate(pr55Payload), true, 'PR #55 legacy triad bootstrap must pass');
  assert.equal(gate({ ...pr55Payload, requireQuadAuditors: true }), false, 'Explicit requireQuadAuditors:true must reject 2-auditor triad');
});

check('HD-2026-12-26-02: missing Agent B (scientific) fails closed', () => {
  const payload = makeQuadPayload({
    comments: [
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ]
  });
  assert.equal(gate(payload), false);
});

check('HD-2026-12-26-02: missing Agent C (security) fails closed', () => {
  const payload = makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ]
  });
  assert.equal(gate(payload), false);
});

check('HD-2026-12-26-02: missing Agent D (product) fails closed', () => {
  const payload = makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadArbiter()
    ]
  });
  assert.equal(gate(payload), false);
});

check('HD-2026-12-26-02: missing Agent E (arbiter) fails closed', () => {
  const payload = makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1')
    ]
  });
  assert.equal(gate(payload), false);
});

check('HD-2026-12-26-02: duplicate auditor role/identity (2 scientific, 0 security OR extra duplicate scientific) fails closed', () => {
  const twoSciNoSec = makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1', QUAD_HEAD_SHA, {}, { id: 62001 }),
      makeQuadReport('scientific', 'SCI-PR56-2', QUAD_HEAD_SHA, {}, { id: 62002 }),
      makeQuadReport('product', 'PRD-PR56-1', QUAD_HEAD_SHA, {}, { id: 62003 }),
      makeQuadArbiter()
    ]
  });
  assert.equal(gate(twoSciNoSec), false);

  const extraDupSci = makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1', QUAD_HEAD_SHA, {}, { id: 62011 }),
      makeQuadReport('scientific', 'SCI-PR56-DUP', QUAD_HEAD_SHA, {}, { id: 62012 }),
      makeQuadReport('security', 'SEC-PR56-1', QUAD_HEAD_SHA, {}, { id: 62013 }),
      makeQuadReport('product', 'PRD-PR56-1', QUAD_HEAD_SHA, {}, { id: 62014 }),
      makeQuadArbiter()
    ]
  });
  assert.equal(gate(extraDupSci), false);
});

check('HD-2026-12-26-02: edited comment on any of the 4 auditors fails closed', () => {
  for (let i = 0; i < 4; i += 1) {
    const base = makeQuadPayload();
    base.comments[i] = { ...base.comments[i], updated_at: '2026-12-26T12:05:00Z' };
    assert.equal(gate(base), false, `Edited comment at index ${i} must fail closed`);
  }
});

check('HD-2026-12-26-02: stale reviewedHeadSha on any of the 4 auditors fails closed', () => {
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1', QUAD_PRIOR_SHA),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ]
  })), false);
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1', QUAD_PRIOR_SHA),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ]
  })), false);
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1', QUAD_PRIOR_SHA),
      makeQuadArbiter()
    ]
  })), false);
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter(QUAD_PRIOR_SHA)
    ]
  })), false);
});

check('HD-2026-12-26-02: unresolved P0/P1 finding in any of the 4 auditors fails closed', () => {
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1', QUAD_HEAD_SHA, { status: 'findings_raised', findings: [{ id: 'SCI-1', severity: 'P1' }] }),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ]
  })), false);
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1', QUAD_HEAD_SHA, { status: 'clean', findings: [{ id: 'SEC-0', severity: 'P0' }] }),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ]
  })), false);
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1', QUAD_HEAD_SHA, { status: 'findings_raised', findings: [{ id: 'PRD-1', severity: 'P1' }] }),
      makeQuadArbiter()
    ]
  })), false);
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter(QUAD_HEAD_SHA, { verdict: 'CHANGES_REQUIRED', findings: [{ id: 'ARB-1', severity: 'P1' }] })
    ]
  })), false);
});

check('HD-2026-12-26-02: mismatched auditorReportIds or wrong protocolVersion fails closed', () => {
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter(QUAD_HEAD_SHA, {
        auditorReportIds: { scientific: 'SCI-PR56-1', security: 'SEC-WRONG', product: 'PRD-PR56-1' }
      })
    ]
  })), false);
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter(QUAD_HEAD_SHA, { protocolVersion: '3.4' })
    ]
  })), false);
});

check('HD-2026-12-26-02: replayed reportId across commits fails closed', () => {
  const payload = makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1', QUAD_PRIOR_SHA, {}, { id: 62100, created_at: '2026-12-26T11:00:00Z', updated_at: '2026-12-26T11:00:00Z' }),
      makeQuadReport('scientific', 'SCI-PR56-1', QUAD_HEAD_SHA, {}, { id: 62101 }),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ]
  });
  assert.equal(gate(payload), false);
});

check('HD-2026-12-26-02: fabricated authenticated_external on same-account OWNER comment fails closed', () => {
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1', QUAD_HEAD_SHA, { attestationType: 'authenticated_external' }),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter()
    ]
  })), false);
  assert.equal(gate(makeQuadPayload({
    comments: [
      makeQuadReport('scientific', 'SCI-PR56-1'),
      makeQuadReport('security', 'SEC-PR56-1'),
      makeQuadReport('product', 'PRD-PR56-1'),
      makeQuadArbiter(QUAD_HEAD_SHA, { attestationType: 'authenticated_external' })
    ]
  })), false);
});

check('HD-2026-12-26-02: skipped or missing required CI check fails closed in quad mode', () => {
  assert.equal(gate(makeQuadPayload({
    ciChecks: makeQuadCiChecks(QUAD_HEAD_SHA, { 'windows (reality)': { conclusion: 'skipped' } })
  })), false);
  assert.equal(gate(makeQuadPayload({
    ciChecks: makeQuadCiChecks(QUAD_HEAD_SHA).filter(c => c.name !== 'browser')
  })), false);
});

check('Falsification (ARB-PR55-001): corrupt AUDIT_PROGRAM_REGISTER.json on PR #56+ fails closed to quad mode instead of downgrading to legacy triad', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zephyr-corrupt-reg-'));
  const corruptRegPath = path.join(tmpDir, 'AUDIT_PROGRAM_REGISTER.json');
  fs.writeFileSync(corruptRegPath, '{not-valid-json', 'utf8');
  try {
    assert.equal(
      gate.shouldRequireQuadAuditors({ prNumber: 56, auditProgramRegisterPath: corruptRegPath }),
      true,
      'Corrupt register on PR #56+ must fail closed to quad mode'
    );
    const legacyB = {
      id: 62901,
      user: ownerUser(),
      author_association: 'OWNER',
      created_at: '2026-12-26T12:00:00Z',
      updated_at: '2026-12-26T12:00:00Z',
      body: '<!-- ZEPHYR_AUDIT_REPORT_V1 -->\n```json\n' + JSON.stringify({
        schema: 'ZEPHYR_AUDIT_REPORT_V1',
        reportId: 'AUD-PR56-CORRUPT-1',
        auditorIdentity: 'zephyr-adversarial-auditor',
        attestationType: 'same_account_attestation',
        prNumber: 56,
        reviewedHeadSha: QUAD_HEAD_SHA,
        status: 'clean',
        findings: []
      }) + '\n```'
    };
    const legacyC = {
      id: 62902,
      user: ownerUser(),
      author_association: 'OWNER',
      created_at: '2026-12-26T12:00:05Z',
      updated_at: '2026-12-26T12:00:05Z',
      body: '<!-- ZEPHYR_AI_VERDICT_V3 -->\n```json\n' + JSON.stringify({
        protocolVersion: '3.4',
        verdictId: 'ARB-PR56-CORRUPT-1',
        reviewerIdentity: 'zephyr-final-arbiter',
        builderIdentity: 'zephyr-principal-builder',
        auditorIdentity: 'zephyr-adversarial-auditor',
        modelProvider: 'google-antigravity',
        modelFamily: 'gemini-4',
        independenceLevel: 'same_provider_isolated_context',
        attestationType: 'same_account_attestation',
        prNumber: 56,
        reviewedHeadSha: QUAD_HEAD_SHA,
        clearedFindingIds: [],
        verdict: 'VERIFIED',
        findings: []
      }) + '\n```'
    };
    assert.equal(
      gate(makeQuadPayload({
        prNumber: 56,
        auditProgramRegisterPath: corruptRegPath,
        comments: [legacyB, legacyC]
      })),
      false,
      'Legacy 2-auditor triad must NOT pass on PR #56 when register is corrupt'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

check('Falsification (ARB-PR55-002/SEC-PR55-001/SCI-PR55-003): in quadMode, newer clean Codex review cannot clear prior-SHA CHANGES_REQUIRED verdict when a quad auditor comment predates it', () => {
  const priorBlocker = makeQuadArbiter(
    QUAD_PRIOR_SHA,
    {
      verdictId: 'ARB-PR56-PRIOR-BLOCK',
      verdict: 'CHANGES_REQUIRED',
      findings: [{ id: 'ARB-OLD-P1', severity: 'P1' }]
    },
    {
      id: 62910,
      created_at: '2026-12-26T12:05:00Z',
      updated_at: '2026-12-26T12:05:00Z'
    }
  );
  // Scientific report predates priorBlocker (12:00:00Z < 12:05:00Z), while Codex is newer (12:10:00Z)
  const payload = makeQuadPayload({
    comments: [
      priorBlocker,
      botStateComment(QUAD_HEAD_SHA, { has_any_findings: false, has_unresolved_findings: false, status: 'completed' }, '2026-12-26T12:10:00Z'),
      makeQuadReport('scientific', 'SCI-PR56-1', QUAD_HEAD_SHA, {}, { id: 62911, created_at: '2026-12-26T12:00:00Z', updated_at: '2026-12-26T12:00:00Z' }),
      makeQuadReport('security', 'SEC-PR56-1', QUAD_HEAD_SHA, {}, { id: 62912, created_at: '2026-12-26T12:06:00Z', updated_at: '2026-12-26T12:06:00Z' }),
      makeQuadReport('product', 'PRD-PR56-1', QUAD_HEAD_SHA, {}, { id: 62913, created_at: '2026-12-26T12:06:30Z', updated_at: '2026-12-26T12:06:30Z' }),
      makeQuadArbiter(QUAD_HEAD_SHA, {}, { id: 62914, created_at: '2026-12-26T12:07:00Z', updated_at: '2026-12-26T12:07:00Z' })
    ]
  });
  assert.equal(gate(payload), false, 'Newer Codex clean review must NOT clear prior blocking verdict when quadClearanceTs <= priorBlocker.ts');
});

console.log(`All ${passed} gate regression tests passed cleanly.`);



