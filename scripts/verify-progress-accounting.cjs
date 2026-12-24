'use strict';
// Validates LEDGER.json, ROADMAP_DAG.json, and METRICS.json progress accounting invariants (HD-2026-12-24-03).
// Verifies actual merged completion percentages (never projected), full 40-char SHAs on round >= 25,
// git commit existence against repository history, and separation of original core vs deferred Phase 5 readiness.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SHA40_RE = /^[a-f0-9]{40}$/;
const LEGACY_SHA_RE = /^[a-f0-9]{7,40}$/;

function commitExistsInGit(sha, cwd) {
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function isShallowRepo(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd, encoding: 'utf8' }).trim() === 'true';
  } catch {
    return true;
  }
}

function validateAccounting({
  ledger,
  dag,
  metrics,
  checkGitHistory = false,
  strictHistory = false,
  repoDir = process.cwd(),
  strictSha40FromRound = 25
}) {
  const errors = [];
  const warnings = [];

  if (!ledger || typeof ledger !== 'object') return { ok: false, errors: ['Missing ledger object'], warnings };
  if (!dag || typeof dag !== 'object') return { ok: false, errors: ['Missing dag object'], warnings };
  if (!metrics || typeof metrics !== 'object') return { ok: false, errors: ['Missing metrics object'], warnings };

  const tasks = Array.isArray(dag.tasks) ? dag.tasks : [];
  const coreTasks = tasks.filter(t => t.phase <= 4);
  const phase5Tasks = tasks.filter(t => t.phase === 5);
  const completedCore = coreTasks.filter(t => t.status === 'completed');
  const completedPhase5 = phase5Tasks.filter(t => t.status === 'completed');

  if (coreTasks.length !== 28) {
    errors.push(`Expected 28 original core milestones (Phases 0-4), found ${coreTasks.length}`);
  }
  if (phase5Tasks.length !== 6) {
    errors.push(`Expected 6 deferred Phase 5 cross-platform milestones, found ${phase5Tasks.length}`);
  }
  if (completedCore.length < 28 && completedPhase5.length > 0) {
    errors.push('Phase 5 cross-platform release milestones cannot be completed before all 28 core milestones complete');
  }

  const expectedCorePct = Math.round((completedCore.length / 28) * 1000) / 10;
  const expectedPhase5Pct = Math.round((completedPhase5.length / 6) * 1000) / 10;

  for (const [label, acct] of [
    ['LEDGER.json', ledger.progressAccounting],
    ['ROADMAP_DAG.json', dag.progressAccounting]
  ]) {
    if (!acct?.originalFeatureRoadmap || !acct?.crossPlatformReleaseReadiness) {
      errors.push(`${label} missing separate originalFeatureRoadmap / crossPlatformReleaseReadiness accounting`);
      continue;
    }
    if (acct.originalFeatureRoadmap.totalMilestones !== 28) {
      errors.push(`${label} originalFeatureRoadmap.totalMilestones must be 28`);
    }
    if (acct.originalFeatureRoadmap.completedMilestones !== completedCore.length) {
      errors.push(`${label} originalFeatureRoadmap.completedMilestones (${acct.originalFeatureRoadmap.completedMilestones}) != actual merged core count (${completedCore.length})`);
    }
    if (Math.abs(acct.originalFeatureRoadmap.completionPercent - expectedCorePct) > 0.11) {
      errors.push(`${label} originalFeatureRoadmap.completionPercent (${acct.originalFeatureRoadmap.completionPercent}) != actual (${expectedCorePct})`);
    }
    if (acct.crossPlatformReleaseReadiness.totalMilestones !== 6) {
      errors.push(`${label} crossPlatformReleaseReadiness.totalMilestones must be 6`);
    }
    if (acct.crossPlatformReleaseReadiness.completedMilestones !== completedPhase5.length) {
      errors.push(`${label} crossPlatformReleaseReadiness.completedMilestones (${acct.crossPlatformReleaseReadiness.completedMilestones}) != actual (${completedPhase5.length})`);
    }
    if (Math.abs(acct.crossPlatformReleaseReadiness.completionPercent - expectedPhase5Pct) > 0.11) {
      errors.push(`${label} crossPlatformReleaseReadiness.completionPercent (${acct.crossPlatformReleaseReadiness.completionPercent}) != actual (${expectedPhase5Pct})`);
    }
  }

  // Validate per-product rotation matches actual completed core milestones
  for (const prod of ['foundry', 'dimension', 'reality', 'motionscope']) {
    const actualProdCount = completedCore.filter(t => t.product === prod).length;
    if (ledger.rotation?.[prod] !== actualProdCount) {
      errors.push(`LEDGER.json rotation.${prod} (${ledger.rotation?.[prod]}) != completed core milestones (${actualProdCount})`);
    }
  }

  const canCheckGit = checkGitHistory && !isShallowRepo(repoDir);

  // Validate recorded round SHAs and git history existence
  const rounds = Array.isArray(ledger.rounds) ? ledger.rounds : [];
  for (const r of rounds) {
    if (!SHA40_RE.test(r.headSha || '')) {
      errors.push(`Round ${r.round} (${r.taskId}) has invalid 40-char headSha: ${r.headSha}`);
    }
    const isStrictRound = typeof r.round === 'number' && r.round >= strictSha40FromRound;
    const mergeRe = isStrictRound ? SHA40_RE : LEGACY_SHA_RE;
    if (!mergeRe.test(r.mergeCommit || '')) {
      errors.push(`Round ${r.round} (${r.taskId}) has invalid mergeCommit (${isStrictRound ? 'must be 40-char hex' : 'invalid hex'}): ${r.mergeCommit}`);
    } else if (canCheckGit && !commitExistsInGit(r.mergeCommit, repoDir)) {
      const msg = `Round ${r.round} (${r.taskId}) mergeCommit ${r.mergeCommit} not found in git history`;
      if (isStrictRound || strictHistory) errors.push(msg);
      else warnings.push(msg);
    }
    // Original review failure vs remediation distinction: if auditedVerdict indicates failure, require remediation reference
    if (r.auditedVerdict === 'MERGED_WITH_UNRESOLVED_P1_DEFECTS' && !r.remediationPrNumber) {
      errors.push(`Round ${r.round} (${r.taskId}) marked MERGED_WITH_UNRESOLVED_P1_DEFECTS without remediationPrNumber`);
    }
  }

  // Validate METRICS.json stays synchronized with LEDGER.json rounds
  if (metrics.summary?.totalRoundsCompleted !== rounds.length) {
    errors.push(`METRICS.json summary.totalRoundsCompleted (${metrics.summary?.totalRoundsCompleted}) != LEDGER.json rounds.length (${rounds.length})`);
  }
  if (metrics.summary?.featureRoundsCompleted !== completedCore.length) {
    errors.push(`METRICS.json summary.featureRoundsCompleted (${metrics.summary?.featureRoundsCompleted}) != actual completed core milestones (${completedCore.length})`);
  }

  // Compute separate Codex vs ChatGPT audit summary from recorded rounds
  const codexVerifiedRounds = rounds.filter(
    r => r.reviewer === 'chatgpt-codex-connector[bot]' && r.verdict === 'VERIFIED'
  ).length;
  const chatgptAuditedRounds = rounds.filter(
    r => r.independentChatGptAudit?.verdict === 'VERIFIED' || r.reviewer === 'chatgpt-principal-auditor'
  ).length;
  const originalFailureRounds = rounds.filter(
    r => r.auditedVerdict === 'MERGED_WITH_UNRESOLVED_P1_DEFECTS' || r.verdict === 'MERGED_WITH_UNRESOLVED_P1_DEFECTS'
  ).length;

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      coreCompleted: completedCore.length,
      coreTotal: coreTasks.length,
      corePercent: expectedCorePct,
      phase5Completed: completedPhase5.length,
      phase5Total: phase5Tasks.length,
      phase5Percent: expectedPhase5Pct,
      totalRounds: rounds.length,
      codexVerifiedRounds,
      chatgptAuditedRounds,
      originalFailureRounds,
      gitHistoryChecked: canCheckGit
    }
  };
}

module.exports = { validateAccounting, commitExistsInGit };

if (require.main === module) {
  const repoDir = path.resolve(__dirname, '..');
  const read = rel => JSON.parse(fs.readFileSync(path.join(repoDir, rel), 'utf8'));
  const checkGit = !process.argv.includes('--no-git');
  const strictHistory = process.argv.includes('--strict-history');
  const result = validateAccounting({
    ledger: read('docs/engineering/LEDGER.json'),
    dag: read('docs/engineering/ROADMAP_DAG.json'),
    metrics: read('docs/engineering/METRICS.json'),
    checkGitHistory: checkGit,
    strictHistory,
    repoDir
  });
  if (!result.ok) {
    console.error('Progress accounting validation FAILED:\n - ' + result.errors.join('\n - '));
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify({ accountingVerified: true, warnings: result.warnings, ...result.summary }));
  }
}
