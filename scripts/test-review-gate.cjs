'use strict';

const assert = require('node:assert/strict');
const gate = require('./verify-review-gate.cjs');

console.log('Testing verify-review-gate falsification and regression suite...');

const VALID_HEAD = '8b9abdca0b05b648e5022741667c7148410c123d';
const OTHER_SHA = '1cd22edd2b812d10e0079047b59aa943ab65588f';

// Test 1: PR #6 failure mode — Codex posted "Didn't find any major issues", but has_unresolved_findings is true
{
  const pr6Payload = {
    headSha: VALID_HEAD,
    prNumber: 6,
    ciPassed: true,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 {"code_review":{"commit_sha":"8b9abdca0b05b648e5022741667c7148410c123d","has_any_findings":true,"has_unresolved_findings":true,"status":"completed"}} -->'
      },
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: 'Codex Review: Didn\'t find any major issues. :tada:\n\n**Reviewed commit:** `8b9abdca0b`'
      }
    ],
    reviews: [],
    reviewComments: []
  };

  const result = gate(pr6Payload);
  assert.equal(result, false, 'PR #6 case MUST be rejected because has_unresolved_findings is true despite positive comment text');
  console.log('  ✓ Test 1 Passed: PR #6 unresolved findings in metadata blocked');
}

// Test 2: PR #7 failure mode A — Codex hit usage limits
{
  const pr7UsageLimitPayload = {
    headSha: OTHER_SHA,
    prNumber: 7,
    ciPassed: true,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 {"code_review":{"commit_sha":"1cd22edd2b812d10e0079047b59aa943ab65588f","has_any_findings":true,"has_unresolved_findings":false,"status":"completed"}} -->'
      },
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: 'You have reached your Codex usage limits for code reviews. You can see your limits in the [Codex usage dashboard](https://chatgpt.com/codex/cloud/settings/usage).'
      }
    ],
    reviews: [],
    reviewComments: []
  };

  const result = gate(pr7UsageLimitPayload);
  assert.equal(result, false, 'PR #7 case MUST be rejected when Codex usage limits were hit');
  console.log('  ✓ Test 2 Passed: Codex usage limit block enforced');
}

// Test 3: PR #7 failure mode B — Inline P1 Badge present
{
  const pr7InlineP1Payload = {
    headSha: OTHER_SHA,
    prNumber: 7,
    ciPassed: true,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 {"code_review":{"commit_sha":"1cd22edd2b812d10e0079047b59aa943ab65588f","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->'
      }
    ],
    reviews: [],
    reviewComments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub> Guard fixed-step methods against spring stiffness**'
      }
    ]
  };

  const result = gate(pr7InlineP1Payload);
  assert.equal(result, false, 'PR #7 inline P1 comment MUST block merge even if metadata claimed false');
  console.log('  ✓ Test 3 Passed: Inline P1 badge comment blocked');
}

// Test 4: Stale commit SHA in review metadata
{
  const staleShaPayload = {
    headSha: VALID_HEAD,
    prNumber: 6,
    ciPassed: true,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '<!-- codex-review-state:v1 {"code_review":{"commit_sha":"1cd22edd2b812d10e0079047b59aa943ab65588f","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->'
      }
    ],
    reviews: [],
    reviewComments: []
  };

  const result = gate(staleShaPayload);
  assert.equal(result, false, 'Stale commit SHA MUST be rejected');
  console.log('  ✓ Test 4 Passed: Stale review SHA rejected');
}

// Test 5: Incomplete review status ('in_progress')
{
  const inProgressPayload = {
    headSha: VALID_HEAD,
    prNumber: 6,
    ciPassed: true,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '<!-- codex-review-state:v1 {"code_review":{"commit_sha":"8b9abdca0b05b648e5022741667c7148410c123d","has_any_findings":false,"has_unresolved_findings":false,"status":"in_progress"}} -->'
      }
    ],
    reviews: [],
    reviewComments: []
  };

  const result = gate(inProgressPayload);
  assert.equal(result, false, 'In-progress review MUST NOT be treated as approval');
  console.log('  ✓ Test 5 Passed: In-progress review rejected');
}

// Test 6: CI failure with clean review
{
  const ciFailedPayload = {
    headSha: VALID_HEAD,
    prNumber: 6,
    ciPassed: false,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '<!-- codex-review-state:v1 {"code_review":{"commit_sha":"8b9abdca0b05b648e5022741667c7148410c123d","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->'
      }
    ],
    reviews: [],
    reviewComments: []
  };

  const result = gate(ciFailedPayload);
  assert.equal(result, false, 'Failing CI MUST reject merge');
  console.log('  ✓ Test 6 Passed: Failing CI rejected');
}

// Test 7: Independent ChatGPT auditor requested changes
{
  const chatGptChangesPayload = {
    headSha: VALID_HEAD,
    prNumber: 6,
    ciPassed: true,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '<!-- codex-review-state:v1 {"code_review":{"commit_sha":"8b9abdca0b05b648e5022741667c7148410c123d","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->'
      },
      {
        authorAssociation: 'COLLABORATOR',
        body: '<!-- ZEPHYR_AI_VERDICT_V3 -->\n```json\n{"verdict": "CHANGES_REQUIRED", "reviewedHeadSha": "8b9abdca0b05b648e5022741667c7148410c123d", "prNumber": 6, "findings": [{"severity": "P1", "title": "Stiffness issue"}]}\n```'
      }
    ],
    reviews: [],
    reviewComments: []
  };

  const result = gate(chatGptChangesPayload);
  assert.equal(result, false, 'ChatGPT CHANGES_REQUIRED MUST reject merge');
  console.log('  ✓ Test 7 Passed: ChatGPT CHANGES_REQUIRED rejected');
}

// Test 8: Legitimate Clean Codex Review on exact head SHA
{
  const cleanCodexPayload = {
    headSha: VALID_HEAD,
    prNumber: 6,
    ciPassed: true,
    comments: [
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 {"code_review":{"commit_sha":"8b9abdca0b05b648e5022741667c7148410c123d","has_any_findings":false,"has_unresolved_findings":false,"status":"completed"}} -->'
      },
      {
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: 'Codex Review: Didn\'t find any issues.'
      }
    ],
    reviews: [],
    reviewComments: []
  };

  const result = gate(cleanCodexPayload);
  assert.equal(result, true, 'Clean Codex review with passing CI on exact SHA MUST PASS');
  console.log('  ✓ Test 8 Passed: Clean Codex review accepted');
}

console.log('All 8 gate regression tests passed cleanly.');
