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
    metrics: JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/engineering/METRICS.json'), 'utf8'))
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
  govMetrics.summary.totalRoundsCompleted += 1;
  govMetrics.window += 1;
  govMetrics.summary.remediationRounds += 1;
  govMetrics.summary.epistemicGatedMerges += 1;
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

// 27. HD-2026-12-25-06 Stage 1 regression tests (SYS-002, SYS-016, SYS-017)
check('HD-2026-12-25-06 [1]: post-merge accounting passes for pre-registered governance PR #33 via git_history_by_pr_number and reports honest counts', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const pr33MergeSha = 'a'.repeat(40);
  const res = validateAccounting({
    ledger, dag, metrics,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [
      { sha: pr33MergeSha, prNumber: 33, subject: 'chore(governance): HD-06 Stage 1 (#33)' }
    ]
  });
  assert.equal(res.ok, true, 'PR #33 deferred governance merge should pass: ' + res.errors.join('; '));
  assert.equal(res.summary.mergedPrsReconciled, 1);
  assert.equal(res.summary.mergedCoreMilestones, 26);
  assert.equal(res.summary.historicallyAcceptedMilestones, 24);
  assert.equal(res.summary.mergedWithOpenDefects, 2);
  assert.equal(res.summary.triadVerifiedRounds, 0);
  assert.equal(res.summary.governanceMergesExcluded, ledger.governanceMerges.length);
});

check('HD-2026-12-25-06 [2]: subsequent governance PR #34 backfilling PR #33 passes; >1 unresolved, older unresolved, missing decisionRef, or round deferral fail closed', () => {
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const pr33Head = 'b'.repeat(40);
  const pr33Merge = 'c'.repeat(40);
  const pr34Merge = 'd'.repeat(40);

  // Backfill PR #33 with 40-char SHAs, pre-register PR #34 with git_history_by_pr_number
  const l34 = JSON.parse(JSON.stringify(ledger));
  const d34 = JSON.parse(JSON.stringify(dag));
  const m34 = JSON.parse(JSON.stringify(metrics));
  const pr33Entry = l34.governanceMerges.find(g => g.prNumber === 33);
  assert(pr33Entry);
  delete pr33Entry.mergeCommitResolution;
  pr33Entry.headSha = pr33Head;
  pr33Entry.mergeCommit = pr33Merge;
  l34.governanceMerges.push({
    prNumber: 34,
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
    ledger: l34, dag: d34, metrics: m34,
    checkGitHistory: true, requireFullHistory: true,
    shallowCheckFn: () => false, gitCheckFn: () => true, headCheckFn: () => true,
    mergedPrsFn: () => [
      { sha: pr33Merge, prNumber: 33, subject: 'chore(governance): HD-06 Stage 1 (#33)' },
      { sha: pr34Merge, prNumber: 34, subject: 'chore(governance): HD-06 Stage 2 (#34)' }
    ]
  });
  assert.equal(ok34.ok, true, 'PR #34 backfilling PR #33 should pass: ' + ok34.errors.join('; '));
  assert.equal(ok34.summary.mergedPrsReconciled, 2);

  // >1 unresolved governance entry MUST fail closed
  const lTwo = JSON.parse(JSON.stringify(ledger));
  lTwo.governanceMerges.push({
    prNumber: 34,
    kind: 'governance',
    decisionRef: 'HD-2026-12-25-06',
    mergeCommitResolution: 'git_history_by_pr_number',
    excludedFromProductMilestones: true
  });
  const twoRes = validateAccounting({ ledger: lTwo, dag, metrics, checkGitHistory: false });
  assert.equal(twoRes.ok, false);
  assert(twoRes.errors.some(e => e.includes('allows at most 1 entry')));

  // Older governance entry left unresolved while newer entry exists MUST fail closed
  const lOlder = JSON.parse(JSON.stringify(ledger));
  lOlder.governanceMerges.push({
    prNumber: 34,
    kind: 'governance',
    decisionRef: 'HD-2026-12-25-06',
    headSha: 'e'.repeat(40),
    mergeCommit: 'f'.repeat(40),
    excludedFromProductMilestones: true
  });
  const olderRes = validateAccounting({ ledger: lOlder, dag, metrics, checkGitHistory: false });
  assert.equal(olderRes.ok, false);
  assert(olderRes.errors.some(e => e.includes('older governance entries must record exact 40-char')));

  // Missing decisionRef on deferred entry MUST fail closed
  const lNoRef = JSON.parse(JSON.stringify(ledger));
  delete lNoRef.governanceMerges.find(g => g.prNumber === 33).decisionRef;
  const noRefRes = validateAccounting({ ledger: lNoRef, dag, metrics, checkGitHistory: false });
  assert.equal(noRefRes.ok, false);
  assert(noRefRes.errors.some(e => e.includes('non-empty decisionRef')));

  // Product milestone round using mergeCommitResolution MUST fail closed
  const lBadRound = JSON.parse(JSON.stringify(ledger));
  lBadRound.rounds[0].mergeCommitResolution = 'git_history_by_pr_number';
  const badRoundRes = validateAccounting({ ledger: lBadRound, dag, metrics, checkGitHistory: false });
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

  // Rewriting historical failed merges (PR #28 / #29) to VERIFIED breaks honestProgressBreakdown
  const { ledger, dag, metrics } = loadAccountingFixtures();
  const rewritten = JSON.parse(JSON.stringify(ledger));
  const r28 = rewritten.rounds.find(r => r.prNumber === 28);
  assert.equal(r28.verdict, 'MERGED_WITH_STALE_AUDIT_AND_FAILED_CI');
  r28.verdict = 'VERIFIED';
  r28.auditedVerdict = 'VERIFIED';
  r28.retrospectiveAudit.status = 'RESOLVED';
  const rwRes = validateAccounting({ ledger: rewritten, dag, metrics, checkGitHistory: false });
  assert.equal(rwRes.ok, false);
  assert(rwRes.errors.some(e => e.includes('mergedWithOpenDefects') || e.includes('historicallyAcceptedMilestones')));

  // Dropping PR #32 remediationHeadSha / invalid SHA on defects breaks accounting
  const badDef = JSON.parse(JSON.stringify(ledger));
  badDef.defects.find(d => d.id === 'reality-verification-browser-missing-contacts-script').remediationHeadSha = 'bad';
  assert.equal(validateAccounting({ ledger: badDef, dag, metrics, checkGitHistory: false }).ok, false);

  // Duplicate non-metadata PR commit in mergedPrs fails closed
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
  assert(dupMergedRes.errors.some(e => e.includes('duplicate PR commit: PR #33')));

  // SYS-017: Phase 5 completion rejected while core defects or HD-06 blockers remain open
  const p5Dag = JSON.parse(JSON.stringify(dag));
  p5Dag.tasks.find(t => t.phase === 5).status = 'completed';
  const p5Res = validateAccounting({ ledger, dag: p5Dag, metrics, checkGitHistory: false });
  assert.equal(p5Res.ok, false);
  assert(p5Res.errors.some(e => e.includes('Phase 5 cross-platform release milestones cannot be completed')));

  // SYS-041: METRICS.json triadVerifiedRounds mismatch fails closed
  const badTriad = JSON.parse(JSON.stringify(metrics));
  badTriad.summary.triadVerifiedRounds = 2;
  const triadRes = validateAccounting({ ledger, dag, metrics: badTriad, checkGitHistory: false });
  assert.equal(triadRes.ok, false);
  assert(triadRes.errors.some(e => e.includes('triadVerifiedRounds')));
});

console.log(`All ${passed} gate regression tests passed cleanly.`);


