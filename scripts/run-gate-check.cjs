'use strict';

const { execSync } = require('node:child_process');
const gate = require('./verify-review-gate.cjs');

function fetchPaginatedArray(endpoint, execFn = execSync) {
  const raw = JSON.parse(execFn(`gh api --paginate --slurp ${endpoint}`, { encoding: 'utf8' }));
  return Array.isArray(raw) ? raw.flat() : [];
}

function fetchPaginatedCheckRuns(headSha, execFn = execSync) {
  const raw = JSON.parse(execFn(`gh api --paginate --slurp repos/Z3PHYR-LABS/ZEPHYR-LABS/commits/${headSha}/check-runs`, { encoding: 'utf8' }));
  return Array.isArray(raw) ? raw.flatMap(p => (p && Array.isArray(p.check_runs) ? p.check_runs : [])) : [];
}

function buildPayload(options = {}) {
  const prNum = options.prNum || (typeof process !== 'undefined' && process.argv && process.argv[2]) || '27';
  const execFn = options.execFn || execSync;

  const pr = options.pr || JSON.parse(execFn(`gh api repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNum}`, { encoding: 'utf8' }));
  const headSha = options.headSha || pr.head.sha;

  const comments = options.comments || fetchPaginatedArray(`repos/Z3PHYR-LABS/ZEPHYR-LABS/issues/${prNum}/comments`, execFn);
  const reviews = options.reviews || fetchPaginatedArray(`repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNum}/reviews`, execFn);
  const reviewComments = options.reviewComments || fetchPaginatedArray(`repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNum}/comments`, execFn);
  const rawCheckRuns = options.checkRuns || fetchPaginatedCheckRuns(headSha, execFn);

  const checkRuns = rawCheckRuns.map(c => ({
    name: c.name,
    head_sha: c.head_sha || c.headSha || headSha,
    status: c.status,
    conclusion: c.conclusion
  }));

  // Preserve all executed, pending, and failed check results in ciChecks; filter out only skipped runs
  const applicableChecks = checkRuns.filter(c => c.conclusion !== 'skipped');
  const allApplicableSuccessful = applicableChecks.length > 0 &&
    applicableChecks.every(c => c.status === 'completed' && c.conclusion === 'success');
  const hasCore = applicableChecks.some(c => c.name === 'core' && c.status === 'completed' && c.conclusion === 'success');
  const ciPassed = allApplicableSuccessful && hasCore;

  return {
    headSha,
    prNumber: Number(prNum),
    prCreatedAt: pr.created_at,
    now: new Date().toISOString(),
    ownerId: 372746122,
    trustedBotId: 199175422,
    trustedAuditorId: 0,
    allowVerdictOverride: false,
    ciPassed,
    ciHeadSha: headSha,
    requiredCiChecks: ['core'],
    ciChecks: applicableChecks,
    comments,
    reviews,
    reviewComments
  };
}

function run(options = {}) {
  const prNum = options.prNum || (typeof process !== 'undefined' && process.argv && process.argv[2]) || '27';
  console.log(`Fetching REST API data for PR #${prNum}...`);

  const payload = buildPayload(options);
  console.log(`Live PR head SHA: ${payload.headSha}`);
  console.log('Check runs:', payload.ciChecks.map(c => `${c.name}: ${c.status}/${c.conclusion}`).join(', '));

  // Find latest codex review state comment
  const codexComment = (payload.comments || []).find(c =>
    (c.user?.id === 199175422 || c.user?.login === 'chatgpt-codex-connector[bot]') &&
    c.body && c.body.includes('<!-- codex-review-state:v1')
  );
  if (codexComment) {
    const match = codexComment.body.match(/<!-- codex-review-state:v1\s+({[\s\S]*?})\s+-->/);
    if (match) {
      console.log('Codex review state metadata:', match[1]);
    }
  }

  const ok = gate(payload);
  console.log(`\nReview Gate Verification Result: ${ok ? 'PASSED (authorized to merge)' : 'BLOCKED (not authorized)'}`);
  return ok;
}

if (require.main === module) {
  const passed = run();
  process.exitCode = passed ? 0 : 1;
}

module.exports = {
  run,
  buildPayload,
  fetchPaginatedArray,
  fetchPaginatedCheckRuns
};
