'use strict';

const { execSync } = require('node:child_process');
const gate = require('./verify-review-gate.cjs');

function run() {
  const prNum = process.argv[2] || '27';
  console.log(`Fetching REST API data for PR #${prNum}...`);

  const pr = JSON.parse(execSync(`gh api repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNum}`, { encoding: 'utf8' }));
  const headSha = pr.head.sha;
  console.log(`Live PR head SHA: ${headSha}`);

  const comments = JSON.parse(execSync(`gh api repos/Z3PHYR-LABS/ZEPHYR-LABS/issues/${prNum}/comments`, { encoding: 'utf8' }));
  const reviews = JSON.parse(execSync(`gh api repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNum}/reviews`, { encoding: 'utf8' }));
  const reviewComments = JSON.parse(execSync(`gh api repos/Z3PHYR-LABS/ZEPHYR-LABS/pulls/${prNum}/comments`, { encoding: 'utf8' }));
  const checkRunsRaw = JSON.parse(execSync(`gh api repos/Z3PHYR-LABS/ZEPHYR-LABS/commits/${headSha}/check-runs`, { encoding: 'utf8' }));

  const checkRuns = checkRunsRaw.check_runs.map(c => ({
    name: c.name,
    head_sha: c.head_sha,
    status: c.status,
    conclusion: c.conclusion
  }));

  console.log('Check runs:', checkRuns.map(c => `${c.name}: ${c.status}/${c.conclusion}`).join(', '));

  // Find latest codex review state comment
  const codexComment = comments.find(c =>
    (c.user?.id === 199175422 || c.user?.login === 'chatgpt-codex-connector[bot]') &&
    c.body.includes('<!-- codex-review-state:v1')
  );
  if (codexComment) {
    const match = codexComment.body.match(/<!-- codex-review-state:v1\s+({[\s\S]*?})\s+-->/);
    if (match) {
      console.log('Codex review state metadata:', match[1]);
    }
  }

  // Required checks: 'core'
  const successfulChecks = checkRuns.filter(c => c.status === 'completed' && c.conclusion === 'success');
  const ciPassed = successfulChecks.some(c => c.name === 'core');

  const payload = {
    headSha,
    prCreatedAt: pr.created_at,
    now: new Date().toISOString(),
    ownerId: 372746122,
    trustedBotId: 199175422,
    trustedAuditorId: 0,
    allowVerdictOverride: false,
    ciPassed,
    ciHeadSha: headSha,
    requiredCiChecks: ['core'],
    ciChecks: successfulChecks,
    comments,
    reviews,
    reviewComments
  };

  const ok = gate(payload);
  console.log(`\nReview Gate Verification Result: ${ok ? 'PASSED (authorized to merge)' : 'BLOCKED (not authorized)'}`);
  return ok;
}

if (require.main === module) {
  const passed = run();
  process.exitCode = passed ? 0 : 1;
}

module.exports = run;
