'use strict';
// Validates LEDGER.json, ROADMAP_DAG.json, and METRICS.json progress accounting invariants (HD-2026-12-24-03).
// - Enforces full 40-char SHAs across ALL rounds and defect/remediation records (no permanent historical exemptions).
// - Verifies recorded merge commits against full git history; explicitly distinguishes PASSED vs SKIPPED_SHALLOW_CHECKOUT vs FAILED.
// - Derives completion percentages strictly from unique completed roadmap milestone IDs (never PR numbers or total rounds).
// - Rejects duplicate milestone records and verifies governance-only / remediation rounds do not distort product rotation or completion %.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SHA40_RE = /^[a-f0-9]{40}$/;
const PRODUCTS = ['foundry', 'dimension', 'reality', 'motionscope'];
const NON_PRODUCT_CATEGORIES = new Set(['governance', 'all', 'infra', 'remediation']);

function commitExistsInGit(sha, cwd) {
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function prHeadMatchesInGit(sha, prNumber, cwd) {
  if (Number.isInteger(prNumber) && prNumber > 0) {
    try {
      const refSha = execFileSync(
        'git',
        ['rev-parse', '--verify', `refs/remotes/origin/pr/${prNumber}^{commit}`],
        { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      ).trim();
      return refSha === sha;
    } catch {
      // Fall through to direct git object check if PR head refs were not fetched
    }
  }
  return commitExistsInGit(sha, cwd);
}

function isShallowRepo(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd, encoding: 'utf8' }).trim() === 'true';
  } catch {
    return true;
  }
}

function listMergedPrCommits(baselineSha, cwd) {
  if (!SHA40_RE.test(baselineSha || '')) {
    throw new Error(`Invalid baseline SHA for post-merge reconciliation: ${baselineSha}`);
  }
  const out = execFileSync(
    'git',
    ['log', '--first-parent', '--format=%H\t%s', `${baselineSha}..HEAD`],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const merged = [];
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    const tabIdx = line.indexOf('\t');
    if (tabIdx <= 0) continue;
    const sha = line.slice(0, tabIdx).trim();
    const subject = line.slice(tabIdx + 1).trim();
    if (/^chore\((metadata|ledger)\):/i.test(subject)) continue;
    const m = subject.match(/\(#(\d+)\)\s*$/);
    if (m && SHA40_RE.test(sha)) {
      merged.push({ sha, prNumber: Number(m[1]), subject });
    }
  }
  return merged;
}

function validateAccounting({
  ledger,
  dag,
  metrics,
  checkGitHistory = false,
  requireFullHistory = false,
  repoDir = process.cwd(),
  gitCheckFn = commitExistsInGit,
  headCheckFn = prHeadMatchesInGit,
  shallowCheckFn = isShallowRepo,
  mergedPrsFn = listMergedPrCommits
}) {
  const errors = [];
  const warnings = [];

  if (!ledger || typeof ledger !== 'object') {
    return { ok: false, errors: ['Missing ledger object'], warnings, gitHistoryVerification: 'FAILED' };
  }
  if (!dag || typeof dag !== 'object') {
    return { ok: false, errors: ['Missing dag object'], warnings, gitHistoryVerification: 'FAILED' };
  }
  if (!metrics || typeof metrics !== 'object') {
    return { ok: false, errors: ['Missing metrics object'], warnings, gitHistoryVerification: 'FAILED' };
  }

  const tasks = Array.isArray(dag.tasks) ? dag.tasks : [];
  const coreTasks = tasks.filter(t => t.phase <= 4);
  const phase5Tasks = tasks.filter(t => t.phase === 5);

  // Deduplicate by milestone ID and detect duplicate task IDs in ROADMAP_DAG.json
  const coreIds = new Set(coreTasks.map(t => t.id));
  const phase5Ids = new Set(phase5Tasks.map(t => t.id));
  if (coreIds.size !== coreTasks.length) {
    errors.push('ROADMAP_DAG.json contains duplicate core milestone IDs');
  }
  if (phase5Ids.size !== phase5Tasks.length) {
    errors.push('ROADMAP_DAG.json contains duplicate Phase 5 milestone IDs');
  }

  const uniqueCompletedCoreIds = new Set(coreTasks.filter(t => t.status === 'completed').map(t => t.id));
  const uniqueCompletedPhase5Ids = new Set(phase5Tasks.filter(t => t.status === 'completed').map(t => t.id));

  if (coreTasks.length !== 28) {
    errors.push(`Expected 28 original core milestones (Phases 0-4), found ${coreTasks.length}`);
  }
  if (phase5Tasks.length !== 6) {
    errors.push(`Expected 6 deferred Phase 5 cross-platform milestones, found ${phase5Tasks.length}`);
  }
  if (uniqueCompletedCoreIds.size < 28 && uniqueCompletedPhase5Ids.size > 0) {
    errors.push('Phase 5 cross-platform release milestones cannot be completed before all 28 core milestones complete');
  }

  const expectedCorePct = Math.round((uniqueCompletedCoreIds.size / 28) * 1000) / 10;
  const expectedPhase5Pct = Math.round((uniqueCompletedPhase5Ids.size / 6) * 1000) / 10;

  // Determine git history verification mode honestly (never mask shallow clones as PASSED)
  let gitHistoryVerification = 'SKIPPED_DISABLED';
  let canCheckGit = false;
  if (checkGitHistory || requireFullHistory) {
    const shallow = Boolean(shallowCheckFn(repoDir));
    if (shallow) {
      if (requireFullHistory) {
        gitHistoryVerification = 'FAILED';
        errors.push('Shallow git checkout cannot perform full-history commit verification (use fetch-depth: 0)');
      } else {
        gitHistoryVerification = 'SKIPPED_SHALLOW_CHECKOUT';
        warnings.push('Git commit history check skipped because checkout is shallow (use --require-full-history with fetch-depth: 0)');
      }
    } else {
      canCheckGit = true;
      gitHistoryVerification = 'PASSED';
    }
  }

  // Validate recorded rounds: full 40-char SHAs, unique core milestones, governance-only isolation
  const rounds = Array.isArray(ledger.rounds) ? ledger.rounds : [];
  const seenCoreMilestoneInRounds = new Set();
  const seenGovernanceRounds = [];
  const productCountsFromRounds = { foundry: 0, dimension: 0, reality: 0, motionscope: 0 };

  for (const r of rounds) {
    if (!SHA40_RE.test(r.headSha || '')) {
      errors.push(`Round ${r.round} (${r.taskId}) has invalid 40-char headSha: ${r.headSha}`);
    } else if (canCheckGit && !headCheckFn(r.headSha, r.prNumber, repoDir)) {
      gitHistoryVerification = 'FAILED';
      errors.push(`Round ${r.round} (${r.taskId}) headSha ${r.headSha} not verified against authoritative commit/PR-head evidence`);
    }
    if (!SHA40_RE.test(r.mergeCommit || '')) {
      errors.push(`Round ${r.round} (${r.taskId}) has invalid 40-char mergeCommit: ${r.mergeCommit}`);
    } else if (canCheckGit && !gitCheckFn(r.mergeCommit, repoDir)) {
      gitHistoryVerification = 'FAILED';
      errors.push(`Round ${r.round} (${r.taskId}) mergeCommit ${r.mergeCommit} not found in git history`);
    }

    if (r.auditedVerdict === 'MERGED_WITH_UNRESOLVED_P1_DEFECTS' && !r.remediationPrNumber) {
      errors.push(`Round ${r.round} (${r.taskId}) marked MERGED_WITH_UNRESOLVED_P1_DEFECTS without remediationPrNumber`);
    }

    const isGovernanceOrNonProduct =
      r.kind === 'governance' ||
      r.kind === 'remediation' ||
      NON_PRODUCT_CATEGORIES.has(r.product) ||
      (!coreIds.has(r.taskId) && !phase5Ids.has(r.taskId));

    if (isGovernanceOrNonProduct) {
      if (coreIds.has(r.taskId)) {
        errors.push(`Round ${r.round} (${r.taskId}) is marked governance/non-product but references core milestone ID ${r.taskId}`);
      }
      seenGovernanceRounds.push(r.round);
    } else if (coreIds.has(r.taskId)) {
      if (seenCoreMilestoneInRounds.has(r.taskId)) {
        errors.push(`Duplicate completed core milestone record in LEDGER.json rounds: ${r.taskId} (round ${r.round})`);
      }
      seenCoreMilestoneInRounds.add(r.taskId);
      if (PRODUCTS.includes(r.product)) {
        productCountsFromRounds[r.product] += 1;
      } else {
        errors.push(`Round ${r.round} (${r.taskId}) has invalid product "${r.product}" for core milestone`);
      }
      if (!uniqueCompletedCoreIds.has(r.taskId)) {
        errors.push(`Round ${r.round} (${r.taskId}) recorded in LEDGER.json but ROADMAP_DAG.json status is not "completed"`);
      }
    }
  }

  // Every completed core milestone in ROADMAP_DAG.json must have a matching unique round in LEDGER.json
  for (const id of uniqueCompletedCoreIds) {
    if (!seenCoreMilestoneInRounds.has(id)) {
      errors.push(`ROADMAP_DAG.json milestone ${id} is marked completed but has no matching record in LEDGER.json rounds`);
    }
  }

  // Validate all defect and remediation records have full 40-char SHAs and exist in git history
  for (const [bucket, list] of [
    ['defects', Array.isArray(ledger.defects) ? ledger.defects : []],
    ['remediations', Array.isArray(ledger.remediations) ? ledger.remediations : []]
  ]) {
    for (const d of list) {
      if (d.remediationHeadSha !== undefined) {
        if (!SHA40_RE.test(d.remediationHeadSha || '')) {
          errors.push(`${bucket}[${d.id}] has invalid 40-char remediationHeadSha: ${d.remediationHeadSha}`);
        } else if (canCheckGit && !gitCheckFn(d.remediationHeadSha, repoDir)) {
          gitHistoryVerification = 'FAILED';
          errors.push(`${bucket}[${d.id}] remediationHeadSha ${d.remediationHeadSha} not found in git history`);
        }
      }
      if (d.remediationMergeCommit !== undefined) {
        if (!SHA40_RE.test(d.remediationMergeCommit || '')) {
          errors.push(`${bucket}[${d.id}] has invalid 40-char remediationMergeCommit: ${d.remediationMergeCommit}`);
        } else if (canCheckGit && !gitCheckFn(d.remediationMergeCommit, repoDir)) {
          gitHistoryVerification = 'FAILED';
          errors.push(`${bucket}[${d.id}] remediationMergeCommit ${d.remediationMergeCommit} not found in git history`);
        }
      }
    }
  }

  // Validate separate progressAccounting in both LEDGER.json and ROADMAP_DAG.json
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
    if (acct.originalFeatureRoadmap.completedMilestones !== uniqueCompletedCoreIds.size) {
      errors.push(`${label} originalFeatureRoadmap.completedMilestones (${acct.originalFeatureRoadmap.completedMilestones}) != unique merged core milestone count (${uniqueCompletedCoreIds.size})`);
    }
    if (Math.abs(acct.originalFeatureRoadmap.completionPercent - expectedCorePct) > 0.11) {
      errors.push(`${label} originalFeatureRoadmap.completionPercent (${acct.originalFeatureRoadmap.completionPercent}) != actual (${expectedCorePct})`);
    }
    if (acct.crossPlatformReleaseReadiness.totalMilestones !== 6) {
      errors.push(`${label} crossPlatformReleaseReadiness.totalMilestones must be 6`);
    }
    if (acct.crossPlatformReleaseReadiness.completedMilestones !== uniqueCompletedPhase5Ids.size) {
      errors.push(`${label} crossPlatformReleaseReadiness.completedMilestones (${acct.crossPlatformReleaseReadiness.completedMilestones}) != actual (${uniqueCompletedPhase5Ids.size})`);
    }
    if (Math.abs(acct.crossPlatformReleaseReadiness.completionPercent - expectedPhase5Pct) > 0.11) {
      errors.push(`${label} crossPlatformReleaseReadiness.completionPercent (${acct.crossPlatformReleaseReadiness.completionPercent}) != actual (${expectedPhase5Pct})`);
    }
  }

  // Validate per-product rotation matches unique completed core milestones (governance rounds cannot inflate rotation)
  for (const prod of PRODUCTS) {
    const actualProdCount = coreTasks.filter(t => t.product === prod && t.status === 'completed').length;
    if (ledger.rotation?.[prod] !== actualProdCount) {
      errors.push(`LEDGER.json rotation.${prod} (${ledger.rotation?.[prod]}) != unique completed core milestones (${actualProdCount})`);
    }
    if (productCountsFromRounds[prod] !== actualProdCount) {
      errors.push(`LEDGER.json rounds count for ${prod} (${productCountsFromRounds[prod]}) != ROADMAP_DAG completed count (${actualProdCount})`);
    }
  }

  // Validate METRICS.json stays synchronized with LEDGER.json rounds and unique core milestones
  if (metrics.summary?.totalRoundsCompleted !== rounds.length) {
    errors.push(`METRICS.json summary.totalRoundsCompleted (${metrics.summary?.totalRoundsCompleted}) != LEDGER.json rounds.length (${rounds.length})`);
  }
  if (metrics.summary?.featureRoundsCompleted !== uniqueCompletedCoreIds.size) {
    errors.push(`METRICS.json summary.featureRoundsCompleted (${metrics.summary?.featureRoundsCompleted}) != unique completed core milestones (${uniqueCompletedCoreIds.size})`);
  }
  for (const prod of PRODUCTS) {
    if (metrics.summary?.roundsPerProduct?.[prod] !== undefined && metrics.summary.roundsPerProduct[prod] !== productCountsFromRounds[prod]) {
      errors.push(`METRICS.json roundsPerProduct.${prod} (${metrics.summary.roundsPerProduct[prod]}) != actual (${productCountsFromRounds[prod]})`);
    }
  }

  // Validate governanceMerges[] (excluded from product milestone counts and product rotation)
  const governanceMerges = Array.isArray(ledger.governanceMerges) ? ledger.governanceMerges : [];
  const governanceByPr = new Map();
  for (const g of governanceMerges) {
    if (!Number.isInteger(g?.prNumber) || g.prNumber <= 0) {
      errors.push('LEDGER.json governanceMerges entry missing positive integer prNumber');
      continue;
    }
    if (g.kind !== 'governance' || g.excludedFromProductMilestones !== true) {
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} must set kind="governance" and excludedFromProductMilestones=true`);
    }
    if (g.taskId && (coreIds.has(g.taskId) || phase5Ids.has(g.taskId))) {
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} cannot reference roadmap milestone ID ${g.taskId}`);
    }
    if (!SHA40_RE.test(g.headSha || '')) {
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} has invalid 40-char headSha: ${g.headSha}`);
    } else if (canCheckGit && !headCheckFn(g.headSha, g.prNumber, repoDir)) {
      gitHistoryVerification = 'FAILED';
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} headSha ${g.headSha} not verified against PR head ref`);
    }
    if (!SHA40_RE.test(g.mergeCommit || '')) {
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} has invalid 40-char mergeCommit: ${g.mergeCommit}`);
    } else if (canCheckGit && !gitCheckFn(g.mergeCommit, repoDir)) {
      gitHistoryVerification = 'FAILED';
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} mergeCommit ${g.mergeCommit} not found in git history`);
    }
    if (governanceByPr.has(g.prNumber)) {
      errors.push(`Duplicate governanceMerges entry for PR #${g.prNumber}`);
    }
    governanceByPr.set(g.prNumber, g.mergeCommit);
  }

  // Post-merge reconciliation check: every squash-merged PR commit in git history since baseline
  // must be accounted for in either LEDGER.json rounds or governanceMerges with matching mergeCommit.
  let mergedPrsReconciled = 0;
  if (canCheckGit && typeof mergedPrsFn === 'function') {
    if (!SHA40_RE.test(ledger.baseline || '') || !gitCheckFn(ledger.baseline, repoDir)) {
      gitHistoryVerification = 'FAILED';
      errors.push(`Post-merge reconciliation failed: LEDGER.json baseline ${ledger.baseline} is missing, invalid, or absent from git history`);
    } else {
      const roundByPr = new Map();
      for (const r of rounds) {
        if (Number.isInteger(r.prNumber) && r.prNumber > 0) {
          roundByPr.set(r.prNumber, r.mergeCommit);
        }
      }
      let mergedPrs = null;
      try {
        mergedPrs = mergedPrsFn(ledger.baseline, repoDir);
      } catch (err) {
        gitHistoryVerification = 'FAILED';
        errors.push(`Post-merge reconciliation failed while listing merged PR commits: ${err.message}`);
      }
      if (Array.isArray(mergedPrs)) {
        for (const mp of mergedPrs) {
          if (roundByPr.has(mp.prNumber)) {
            if (roundByPr.get(mp.prNumber) !== mp.sha) {
              errors.push(`Post-merge reconciliation mismatch: PR #${mp.prNumber} git mergeCommit ${mp.sha} != LEDGER.json rounds mergeCommit ${roundByPr.get(mp.prNumber)}`);
            } else {
              mergedPrsReconciled += 1;
            }
          } else if (governanceByPr.has(mp.prNumber)) {
            if (governanceByPr.get(mp.prNumber) !== mp.sha) {
              errors.push(`Post-merge reconciliation mismatch: governance PR #${mp.prNumber} git mergeCommit ${mp.sha} != LEDGER.json governanceMerges mergeCommit ${governanceByPr.get(mp.prNumber)}`);
            } else {
              mergedPrsReconciled += 1;
            }
          } else {
            errors.push(`Post-merge reconciliation drift: merged PR #${mp.prNumber} (${mp.sha}) "${mp.subject}" is missing from LEDGER.json rounds or governanceMerges`);
          }
        }
      }
    }
  }

  // Separate Codex vs independent ChatGPT audit tracking and original failures vs remediation
  const codexVerifiedRounds = rounds.filter(
    r => r.reviewer === 'chatgpt-codex-connector[bot]' && r.verdict === 'VERIFIED'
  ).length;
  const chatgptAuditedRounds = rounds.filter(
    r => r.independentChatGptAudit?.verdict === 'VERIFIED' || r.reviewer === 'chatgpt-principal-auditor'
  ).length;
  const originalFailureRounds = rounds.filter(
    r =>
      r.auditedVerdict === 'MERGED_WITH_UNRESOLVED_P1_DEFECTS' ||
      r.verdict === 'MERGED_WITH_UNRESOLVED_P1_DEFECTS' ||
      r.auditedVerdict === 'MERGED_WITH_FAILED_CI' ||
      r.verdict === 'MERGED_WITH_FAILED_CI' ||
      r.auditedVerdict === 'MERGED_WITH_STALE_AUDIT_AND_FAILED_CI' ||
      r.verdict === 'MERGED_WITH_STALE_AUDIT_AND_FAILED_CI'
  ).length;

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    gitHistoryVerification,
    summary: {
      coreCompleted: uniqueCompletedCoreIds.size,
      coreTotal: coreTasks.length,
      corePercent: expectedCorePct,
      phase5Completed: uniqueCompletedPhase5Ids.size,
      phase5Total: phase5Tasks.length,
      phase5Percent: expectedPhase5Pct,
      totalRounds: rounds.length,
      governanceOrNonFeatureRounds: seenGovernanceRounds.length,
      governanceMergesExcluded: governanceMerges.length,
      mergedPrsReconciled,
      codexVerifiedRounds,
      chatgptAuditedRounds,
      originalFailureRounds,
      gitHistoryChecked: canCheckGit
    }
  };
}

module.exports = { validateAccounting, commitExistsInGit, isShallowRepo, listMergedPrCommits };

if (require.main === module) {
  const repoDir = path.resolve(__dirname, '..');
  const read = rel => JSON.parse(fs.readFileSync(path.join(repoDir, rel), 'utf8'));
  const checkGit = !process.argv.includes('--no-git');
  const requireFullHistory = process.argv.includes('--require-full-history');
  const result = validateAccounting({
    ledger: read('docs/engineering/LEDGER.json'),
    dag: read('docs/engineering/ROADMAP_DAG.json'),
    metrics: read('docs/engineering/METRICS.json'),
    checkGitHistory: checkGit,
    requireFullHistory,
    repoDir
  });
  if (!result.ok) {
    console.error('Progress accounting validation FAILED:\n - ' + result.errors.join('\n - '));
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify({
      accountingVerified: true,
      gitHistoryVerification: result.gitHistoryVerification,
      warnings: result.warnings,
      ...result.summary
    }));
  }
}
