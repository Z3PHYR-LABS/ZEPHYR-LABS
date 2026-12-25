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
const METADATA_ONLY_ALLOWLIST = new Set([
  'docs/engineering/LEDGER.json',
  'docs/engineering/ROADMAP_DAG.json',
  'docs/engineering/METRICS.json',
  'docs/engineering/REMEDIATION_REGISTER_HD06.json',
  'docs/engineering/ORCHESTRATION_STATE.json'
]);
const DEFERRED_GOVERNANCE_RESOLUTION = 'git_history_by_pr_number';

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

function listCommitFiles(sha, cwd) {
  if (!SHA40_RE.test(sha || '')) {
    throw new Error(`Invalid commit SHA for diff-tree file inspection: ${sha}`);
  }
  const out = execFileSync(
    'git',
    ['diff-tree', '--no-commit-id', '--name-only', '-r', sha],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  return out
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
}

function isMetadataOnlyCommit(files) {
  return Array.isArray(files) && files.length > 0 && files.every(f => typeof f === 'string' && METADATA_ONLY_ALLOWLIST.has(f));
}

function parsePrNumberFromSubject(subject) {
  const squashMatch = subject.match(/\(#(\d+)\)\s*$/);
  if (squashMatch) return Number(squashMatch[1]);
  const mergeMatch = subject.match(/^Merge pull request #(\d+)\b/i);
  if (mergeMatch) return Number(mergeMatch[1]);
  return null;
}

function listMergedPrCommits(baselineSha, cwd, commitFilesFn = listCommitFiles) {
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
    if (!SHA40_RE.test(sha)) continue;
    const prNumber = parsePrNumberFromSubject(subject);
    if (prNumber === null || !Number.isInteger(prNumber) || prNumber <= 0) {
      // Non-PR commits (no `(#N)` or `Merge pull request #N`) are not PR merge commits.
      continue;
    }
    const files = commitFilesFn(sha, cwd);
    if (isMetadataOnlyCommit(files)) continue;
    merged.push({ sha, prNumber, subject });
  }
  return merged;
}

const REGISTER_SEVERITIES = new Set(['P0', 'P1', 'P2', 'P3']);
const REGISTER_CLOSED_STATUSES = new Set(['CLOSED', 'VERIFIED_CLOSED']);
const PASSING_AUDITOR_RESULTS = new Set(['CLEAN', 'VERIFIED', 'PASS', 'PASSED']);
const VALID_REGISTER_PRODUCTS = new Set(['foundry', 'dimension', 'reality', 'motionscope', 'infra', 'security', 'release']);

function validateRemediationRegister(register, { canCheckGit = false, repoDir = process.cwd(), gitCheckFn = commitExistsInGit } = {}) {
  const errors = [];
  if (!register || typeof register !== 'object' || Array.isArray(register)) {
    return { errors: ['REMEDIATION_REGISTER_HD06.json must be a JSON object'], openIssuesCount: 0, openP0P1Count: 0, openP0P1ByProduct: {}, gitFailed: false };
  }
  let gitFailed = false;
  if (register.schema !== 'zephyr-remediation-register:v1') {
    errors.push(`REMEDIATION_REGISTER_HD06.json invalid schema: ${register.schema}`);
  }
  if (typeof register.decisionRef !== 'string' || register.decisionRef.trim().length === 0) {
    errors.push('REMEDIATION_REGISTER_HD06.json missing non-empty decisionRef');
  }
  if (typeof register.phase5Authorized !== 'boolean') {
    errors.push(`REMEDIATION_REGISTER_HD06.json phase5Authorized must be a boolean (found ${typeof register.phase5Authorized})`);
  }
  if (typeof register.containmentActive !== 'boolean') {
    errors.push(`REMEDIATION_REGISTER_HD06.json containmentActive must be a boolean (found ${typeof register.containmentActive})`);
  }
  if (!SHA40_RE.test(register.baselineSha || '')) {
    errors.push(`REMEDIATION_REGISTER_HD06.json invalid 40-char baselineSha: ${register.baselineSha}`);
  } else if (canCheckGit && !gitCheckFn(register.baselineSha, repoDir)) {
    gitFailed = true;
    errors.push(`REMEDIATION_REGISTER_HD06.json baselineSha ${register.baselineSha} not found in git history`);
  }
  const issues = Array.isArray(register.issues) ? register.issues : null;
  if (!issues || issues.length === 0) {
    errors.push('REMEDIATION_REGISTER_HD06.json issues must be a non-empty array');
    return { errors, openIssuesCount: 0, openP0P1Count: 0, openP0P1ByProduct: {}, gitFailed };
  }
  if (register.totalIssues !== issues.length) {
    errors.push(`REMEDIATION_REGISTER_HD06.json totalIssues (${register.totalIssues}) != issues.length (${issues.length})`);
  }
  const actualCounts = { P0: 0, P1: 0, P2: 0, P3: 0 };
  const byId = new Map();
  let openIssuesCount = 0;
  let openP0P1Count = 0;
  const openP0P1ByProduct = {};

  for (let idx = 0; idx < issues.length; idx++) {
    const issue = issues[idx];
    const expectedId = `SYS-${String(idx + 1).padStart(3, '0')}`;
    if (!issue || typeof issue !== 'object') {
      errors.push(`REMEDIATION_REGISTER_HD06.json issues[${idx}] must be an object`);
      continue;
    }
    if (issue.id !== expectedId) {
      errors.push(`REMEDIATION_REGISTER_HD06.json issues[${idx}] expected sequential ID ${expectedId}, found ${issue.id}`);
    }
    if (byId.has(issue.id)) {
      errors.push(`REMEDIATION_REGISTER_HD06.json duplicate issue ID: ${issue.id}`);
    } else {
      byId.set(issue.id, issue);
    }
    if (!REGISTER_SEVERITIES.has(issue.severity)) {
      errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} has invalid severity: ${issue.severity}`);
    } else {
      actualCounts[issue.severity] += 1;
    }
    if (!VALID_REGISTER_PRODUCTS.has(issue.product)) {
      errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} has invalid product: ${issue.product}`);
    }
    if (!Number.isInteger(issue.stage) || issue.stage <= 0) {
      errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} must have a positive integer stage (found ${issue.stage})`);
    }
    const isOpen = !REGISTER_CLOSED_STATUSES.has(issue.status);
    if (isOpen) {
      openIssuesCount += 1;
      if (issue.severity === 'P0' || issue.severity === 'P1') {
        openP0P1Count += 1;
        if (VALID_REGISTER_PRODUCTS.has(issue.product)) {
          openP0P1ByProduct[issue.product] = (openP0P1ByProduct[issue.product] || 0) + 1;
        }
      }
    } else {
      if (!Number.isInteger(issue.correctivePr) || issue.correctivePr <= 0) {
        errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} marked ${issue.status} requires positive integer correctivePr`);
      }
      if (!SHA40_RE.test(issue.correctiveCommit || '')) {
        errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} marked ${issue.status} requires 40-char correctiveCommit`);
      } else if (canCheckGit && !gitCheckFn(issue.correctiveCommit, repoDir)) {
        gitFailed = true;
        errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} correctiveCommit ${issue.correctiveCommit} not found in git history`);
      }
      const normB = typeof issue.auditorBResult === 'string' ? issue.auditorBResult.trim().toUpperCase() : '';
      if (!PASSING_AUDITOR_RESULTS.has(normB)) {
        errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} marked ${issue.status} requires passing auditorBResult (found ${issue.auditorBResult})`);
      }
      const normC = typeof issue.auditorCResult === 'string' ? issue.auditorCResult.trim().toUpperCase() : '';
      if (!PASSING_AUDITOR_RESULTS.has(normC)) {
        errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} marked ${issue.status} requires passing auditorCResult (found ${issue.auditorCResult})`);
      }
    }
  }

  if (register.phase5Authorized === true && (register.containmentActive !== false || openIssuesCount > 0)) {
    errors.push(
      `REMEDIATION_REGISTER_HD06.json cannot set phase5Authorized=true while containmentActive=${register.containmentActive} or open issues remain (${openIssuesCount})`
    );
  }

  for (const sev of ['P0', 'P1', 'P2', 'P3']) {
    if (register.severityCounts?.[sev] !== actualCounts[sev]) {
      errors.push(`REMEDIATION_REGISTER_HD06.json severityCounts.${sev} (${register.severityCounts?.[sev]}) != actual (${actualCounts[sev]})`);
    }
  }

  for (const issue of issues) {
    if (!issue || !Array.isArray(issue.dependencies)) {
      errors.push(`REMEDIATION_REGISTER_HD06.json ${issue?.id} missing dependencies array`);
      continue;
    }
    for (const depId of issue.dependencies) {
      if (depId === issue.id) {
        errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} cannot depend on itself`);
        continue;
      }
      const dep = byId.get(depId);
      if (!dep) {
        errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} references missing dependency ${depId}`);
      } else if (Number.isInteger(dep.stage) && Number.isInteger(issue.stage) && dep.stage > issue.stage) {
        errors.push(`REMEDIATION_REGISTER_HD06.json ${issue.id} (stage ${issue.stage}) depends on later-stage ${depId} (stage ${dep.stage})`);
      }
    }
  }

  // DFS topological cycle detection (catches same-stage cycles such as SYS-001 <-> SYS-003)
  const visitState = new Map(); // absent/0=unvisited, 1=visiting, 2=visited
  const detectCycle = id => {
    const state = visitState.get(id) || 0;
    if (state === 1) return [id];
    if (state === 2) return null;
    visitState.set(id, 1);
    const node = byId.get(id);
    if (node && Array.isArray(node.dependencies)) {
      for (const depId of node.dependencies) {
        if (!byId.has(depId)) continue;
        const cycle = detectCycle(depId);
        if (cycle) {
          if (cycle.length === 1 || cycle[0] !== cycle[cycle.length - 1]) {
            cycle.push(id);
          }
          return cycle;
        }
      }
    }
    visitState.set(id, 2);
    return null;
  };
  for (const issue of issues) {
    if (!issue || !byId.has(issue.id) || (visitState.get(issue.id) || 0) !== 0) continue;
    const cycle = detectCycle(issue.id);
    if (cycle) {
      errors.push(`REMEDIATION_REGISTER_HD06.json contains dependency cycle: ${cycle.reverse().join(' -> ')}`);
      break;
    }
  }

  return { errors, openIssuesCount, openP0P1Count, openP0P1ByProduct, gitFailed };
}

function validateAccounting({
  ledger,
  dag,
  metrics,
  remediationRegister = undefined,
  checkGitHistory = false,
  requireFullHistory = false,
  repoDir = process.cwd(),
  gitCheckFn = commitExistsInGit,
  headCheckFn = prHeadMatchesInGit,
  shallowCheckFn = isShallowRepo,
  commitFilesFn = listCommitFiles,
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

  // Validate recorded rounds: full 40-char SHAs, unique core milestones, unique prNumbers, governance-only isolation
  const rounds = Array.isArray(ledger.rounds) ? ledger.rounds : [];
  const seenCoreMilestoneInRounds = new Set();
  const seenRoundPrNumbers = new Set();
  let maxRoundPrNumber = 0;
  const seenGovernanceRounds = [];
  const productCountsFromRounds = { foundry: 0, dimension: 0, reality: 0, motionscope: 0 };

  for (const r of rounds) {
    if (r.mergeCommitResolution !== undefined) {
      errors.push(`Round ${r.round} (${r.taskId}) cannot use mergeCommitResolution; product milestones require full 40-char headSha and mergeCommit`);
    }
    if (!Number.isInteger(r.prNumber) || r.prNumber <= 0) {
      errors.push(`Round ${r.round} (${r.taskId}) missing valid positive integer prNumber (found ${r.prNumber})`);
    } else {
      if (seenRoundPrNumbers.has(r.prNumber)) {
        errors.push(`Duplicate PR number in LEDGER.json rounds: PR #${r.prNumber} (round ${r.round})`);
      }
      seenRoundPrNumbers.add(r.prNumber);
      if (r.prNumber > maxRoundPrNumber) {
        maxRoundPrNumber = r.prNumber;
      }
    }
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

    if (r.ciVerifiedAtMerge !== undefined && typeof r.ciVerifiedAtMerge !== 'boolean') {
      errors.push(`Round ${r.round} (${r.taskId}) ciVerifiedAtMerge must be a boolean if provided (found ${typeof r.ciVerifiedAtMerge})`);
    }
    if (r.remediationPrNumber !== undefined && (!Number.isInteger(r.remediationPrNumber) || r.remediationPrNumber <= 0)) {
      errors.push(`Round ${r.round} (${r.taskId}) remediationPrNumber must be a positive integer if provided (found ${r.remediationPrNumber})`);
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
  if (metrics.window !== rounds.length) {
    errors.push(`METRICS.json window (${metrics.window}) != LEDGER.json rounds.length (${rounds.length})`);
  }
  if (metrics.summary?.totalRoundsCompleted !== rounds.length) {
    errors.push(`METRICS.json summary.totalRoundsCompleted (${metrics.summary?.totalRoundsCompleted}) != LEDGER.json rounds.length (${rounds.length})`);
  }
  if (metrics.summary?.featureRoundsCompleted !== uniqueCompletedCoreIds.size) {
    errors.push(`METRICS.json summary.featureRoundsCompleted (${metrics.summary?.featureRoundsCompleted}) != unique completed core milestones (${uniqueCompletedCoreIds.size})`);
  }
  for (const prod of PRODUCTS) {
    if (metrics.summary?.roundsPerProduct?.[prod] !== productCountsFromRounds[prod]) {
      errors.push(`METRICS.json roundsPerProduct.${prod} (${metrics.summary?.roundsPerProduct?.[prod]}) != actual (${productCountsFromRounds[prod]})`);
    }
  }

  // Validate governanceMerges[] (excluded from product milestone counts and product rotation)
  const governanceMerges = Array.isArray(ledger.governanceMerges) ? ledger.governanceMerges : [];
  const governanceByPr = new Map();
  const deferredGovernanceEntries = [];
  let maxGovernancePrNumber = 0;
  for (const g of governanceMerges) {
    if (!Number.isInteger(g?.prNumber) || g.prNumber <= 0) {
      errors.push('LEDGER.json governanceMerges entry missing positive integer prNumber');
      continue;
    }
    if (g.prNumber > maxGovernancePrNumber) {
      maxGovernancePrNumber = g.prNumber;
    }
    if (seenRoundPrNumbers.has(g.prNumber)) {
      errors.push(`LEDGER.json PR #${g.prNumber} cannot appear in both rounds and governanceMerges`);
    }
    const validGovKind = g.kind === 'governance' && g.excludedFromProductMilestones === true;
    if (!validGovKind) {
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} must set kind="governance" and excludedFromProductMilestones=true`);
    }
    if (g.taskId && (coreIds.has(g.taskId) || phase5Ids.has(g.taskId))) {
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} cannot reference roadmap milestone ID ${g.taskId}`);
    }
    if (g.mergeCommitResolution !== undefined && g.mergeCommitResolution !== DEFERRED_GOVERNANCE_RESOLUTION) {
      errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} has invalid mergeCommitResolution: ${g.mergeCommitResolution}`);
    }
    const isDeferred = g.mergeCommitResolution === DEFERRED_GOVERNANCE_RESOLUTION;
    if (isDeferred) {
      if (!validGovKind || typeof g.decisionRef !== 'string' || g.decisionRef.trim().length === 0) {
        errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} using mergeCommitResolution="${DEFERRED_GOVERNANCE_RESOLUTION}" requires kind="governance", excludedFromProductMilestones=true, positive integer prNumber, and non-empty decisionRef`);
      }
      deferredGovernanceEntries.push(g);
      if (g.headSha !== undefined && g.headSha !== null) {
        if (!SHA40_RE.test(g.headSha)) {
          errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} has invalid 40-char headSha: ${g.headSha}`);
        } else if (canCheckGit && !headCheckFn(g.headSha, g.prNumber, repoDir)) {
          gitHistoryVerification = 'FAILED';
          errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} headSha ${g.headSha} not verified against PR head ref`);
        }
      }
      if (g.mergeCommit !== undefined && g.mergeCommit !== null) {
        if (!SHA40_RE.test(g.mergeCommit)) {
          errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} has invalid 40-char mergeCommit: ${g.mergeCommit}`);
        } else if (canCheckGit && !gitCheckFn(g.mergeCommit, repoDir)) {
          gitHistoryVerification = 'FAILED';
          errors.push(`LEDGER.json governanceMerges PR #${g.prNumber} mergeCommit ${g.mergeCommit} not found in git history`);
        }
      }
    } else {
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
    }
    if (governanceByPr.has(g.prNumber)) {
      errors.push(`Duplicate governanceMerges entry for PR #${g.prNumber}`);
    }
    governanceByPr.set(g.prNumber, {
      prNumber: g.prNumber,
      mergeCommit: g.mergeCommit ?? null,
      mergeCommitResolution: g.mergeCommitResolution || null
    });
  }
  const maxKnownPrNumber = Math.max(maxGovernancePrNumber, maxRoundPrNumber);
  if (deferredGovernanceEntries.length > 1) {
    const nums = deferredGovernanceEntries.map(g => `#${g.prNumber}`).join(', ');
    errors.push(`LEDGER.json governanceMerges allows at most 1 entry with mergeCommitResolution="${DEFERRED_GOVERNANCE_RESOLUTION}" (found ${deferredGovernanceEntries.length}: ${nums})`);
  } else if (deferredGovernanceEntries.length === 1 && deferredGovernanceEntries[0].prNumber < maxKnownPrNumber) {
    errors.push(`LEDGER.json governanceMerges PR #${deferredGovernanceEntries[0].prNumber} uses mergeCommitResolution="${DEFERRED_GOVERNANCE_RESOLUTION}" but newer PR #${maxKnownPrNumber} exists; older governance entries must record exact 40-char headSha and mergeCommit`);
  }

  // Post-merge reconciliation check: every merged PR commit in git history since baseline
  // (excluding strictly allowlisted metadata-only reconciliation commits) must be accounted
  // for in either LEDGER.json rounds or governanceMerges with matching mergeCommit.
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
        mergedPrs = mergedPrsFn(ledger.baseline, repoDir, commitFilesFn);
      } catch (err) {
        gitHistoryVerification = 'FAILED';
        errors.push(`Post-merge reconciliation failed while listing merged PR commits: ${err.message}`);
      }
      if (Array.isArray(mergedPrs)) {
        const seenMergedPr = new Map();
        for (const mp of mergedPrs) {
          if (seenMergedPr.has(mp.prNumber) && seenMergedPr.get(mp.prNumber) !== mp.sha) {
            gitHistoryVerification = 'FAILED';
            errors.push(`Post-merge reconciliation duplicate PR commit: PR #${mp.prNumber} appears at both ${seenMergedPr.get(mp.prNumber)} and ${mp.sha}`);
            continue;
          }
          seenMergedPr.set(mp.prNumber, mp.sha);
          if (roundByPr.has(mp.prNumber)) {
            if (roundByPr.get(mp.prNumber) !== mp.sha) {
              gitHistoryVerification = 'FAILED';
              errors.push(`Post-merge reconciliation mismatch: PR #${mp.prNumber} git mergeCommit ${mp.sha} != LEDGER.json rounds mergeCommit ${roundByPr.get(mp.prNumber)}`);
            } else {
              mergedPrsReconciled += 1;
            }
          } else if (governanceByPr.has(mp.prNumber)) {
            const gov = governanceByPr.get(mp.prNumber);
            if (gov.mergeCommitResolution === DEFERRED_GOVERNANCE_RESOLUTION) {
              if (mp.prNumber !== gov.prNumber) {
                gitHistoryVerification = 'FAILED';
                errors.push(`Post-merge reconciliation mismatch: deferred governance PR #${gov.prNumber} != git PR #${mp.prNumber}`);
              } else if (gov.mergeCommit !== null && gov.mergeCommit !== mp.sha) {
                gitHistoryVerification = 'FAILED';
                errors.push(`Post-merge reconciliation mismatch: governance PR #${mp.prNumber} git mergeCommit ${mp.sha} != LEDGER.json governanceMerges mergeCommit ${gov.mergeCommit}`);
              } else {
                mergedPrsReconciled += 1;
              }
            } else if (gov.mergeCommit !== mp.sha) {
              gitHistoryVerification = 'FAILED';
              errors.push(`Post-merge reconciliation mismatch: governance PR #${mp.prNumber} git mergeCommit ${mp.sha} != LEDGER.json governanceMerges mergeCommit ${gov.mergeCommit}`);
            } else {
              mergedPrsReconciled += 1;
            }
          } else {
            gitHistoryVerification = 'FAILED';
            errors.push(`Post-merge reconciliation drift: merged PR #${mp.prNumber} (${mp.sha}) "${mp.subject}" is missing from LEDGER.json rounds or governanceMerges`);
          }
        }
      }
    }
  }

  // Validate REMEDIATION_REGISTER_HD06.json when explicitly provided or present in repoDir (AUD-PR33-003 / ARB-PR33-002)
  let activeRegister = remediationRegister;
  if (activeRegister === undefined) {
    const defaultRegPath = path.join(repoDir, 'docs/engineering/REMEDIATION_REGISTER_HD06.json');
    if (fs.existsSync(defaultRegPath)) {
      try {
        activeRegister = JSON.parse(fs.readFileSync(defaultRegPath, 'utf8'));
      } catch (err) {
        errors.push(`Failed to parse REMEDIATION_REGISTER_HD06.json: ${err.message}`);
        activeRegister = null;
      }
    } else {
      activeRegister = null;
    }
  }
  let registerCheck = null;
  const deferredStatus = String(ledger.currentState?.deferredReleasePhaseStatus || '');
  const registerRequired =
    deferredStatus.includes('HD06') ||
    deferredStatus.includes('HD-2026-12-25-06') ||
    governanceMerges.some(g => g?.decisionRef === 'HD-2026-12-25-06') ||
    metrics.summary?.openRegisterP0P1Issues !== undefined;
  if (activeRegister !== null) {
    registerCheck = validateRemediationRegister(activeRegister, { canCheckGit, repoDir, gitCheckFn });
    if (registerCheck.gitFailed) gitHistoryVerification = 'FAILED';
    errors.push(...registerCheck.errors);
  } else if (registerRequired) {
    errors.push('Missing mandatory docs/engineering/REMEDIATION_REGISTER_HD06.json');
  }

  // Honest milestone & review-provenance counts
  const mergedCoreMilestones = uniqueCompletedCoreIds.size;
  const openDefectCoreIds = new Set();
  for (const r of rounds) {
    if (!coreIds.has(r.taskId)) continue;
    const effectiveVerdict = r.auditedVerdict || r.verdict;
    const hasOpenRetro = r.retrospectiveAudit?.status === 'OPEN_REMEDIATION_REQUIRED';
    const isUnremediatedFailure =
      (effectiveVerdict === 'MERGED_WITH_UNRESOLVED_P1_DEFECTS' ||
        effectiveVerdict === 'MERGED_WITH_FAILED_CI' ||
        effectiveVerdict === 'MERGED_WITH_STALE_AUDIT_AND_FAILED_CI') &&
      !r.remediationPrNumber;
    if (hasOpenRetro || isUnremediatedFailure) {
      openDefectCoreIds.add(r.taskId);
    }
  }
  const mergedWithOpenDefects = openDefectCoreIds.size;
  const historicallyAcceptedMilestones = mergedCoreMilestones - mergedWithOpenDefects;

  if (
    uniqueCompletedPhase5Ids.size > 0 &&
    (mergedWithOpenDefects > 0 ||
      String(ledger.currentState?.deferredReleasePhaseStatus || '').startsWith('BLOCKED'))
  ) {
    errors.push('Phase 5 cross-platform release milestones cannot be completed while core defects or HD-06 remediation blockers remain open');
  }
  if (
    uniqueCompletedPhase5Ids.size > 0 &&
    activeRegister !== null &&
    (activeRegister.containmentActive !== false ||
      activeRegister.phase5Authorized !== true ||
      (registerCheck && registerCheck.openIssuesCount > 0))
  ) {
    errors.push(
      `Phase 5 cross-platform release milestones blocked by remediation register (phase5Authorized=${activeRegister.phase5Authorized}, containmentActive=${activeRegister.containmentActive}, openIssues=${registerCheck ? registerCheck.openIssuesCount : 'unknown'})`
    );
  }

  // Validate honestProgressBreakdown blocks (mandatory across all 3 JSONs when activeRegister !== null)
  const reverifiedValues = [];
  for (const [label, breakdown] of [
    ['LEDGER.json progressAccounting.honestProgressBreakdown', ledger.progressAccounting?.honestProgressBreakdown],
    ['ROADMAP_DAG.json progressAccounting.honestProgressBreakdown', dag.progressAccounting?.honestProgressBreakdown],
    ['METRICS.json honestProgressBreakdown', metrics.honestProgressBreakdown]
  ]) {
    if (!breakdown || typeof breakdown !== 'object' || Array.isArray(breakdown)) {
      if (activeRegister !== null) {
        errors.push(`${label} is missing or invalid`);
      }
      continue;
    }
    if (breakdown.mergedCoreMilestones !== mergedCoreMilestones) {
      errors.push(`${label}.mergedCoreMilestones (${breakdown.mergedCoreMilestones}) != actual (${mergedCoreMilestones})`);
    }
    if (breakdown.historicallyAcceptedMilestones !== historicallyAcceptedMilestones) {
      errors.push(`${label}.historicallyAcceptedMilestones (${breakdown.historicallyAcceptedMilestones}) != actual (${historicallyAcceptedMilestones})`);
    }
    if (breakdown.mergedWithOpenDefects !== mergedWithOpenDefects) {
      errors.push(`${label}.mergedWithOpenDefects (${breakdown.mergedWithOpenDefects}) != actual (${mergedWithOpenDefects})`);
    }
    if (
      !Number.isInteger(breakdown.currentlyReverifiedMilestones) ||
      breakdown.currentlyReverifiedMilestones < 0 ||
      breakdown.currentlyReverifiedMilestones > historicallyAcceptedMilestones
    ) {
      errors.push(`${label}.currentlyReverifiedMilestones (${breakdown.currentlyReverifiedMilestones}) must be an integer between 0 and ${historicallyAcceptedMilestones}`);
    } else {
      reverifiedValues.push({ label, value: breakdown.currentlyReverifiedMilestones });
    }
    if (breakdown.releaseMilestonesCompleted !== uniqueCompletedPhase5Ids.size) {
      errors.push(`${label}.releaseMilestonesCompleted (${breakdown.releaseMilestonesCompleted}) != actual (${uniqueCompletedPhase5Ids.size})`);
    }
    if (breakdown.governanceMergesExcluded !== governanceMerges.length) {
      errors.push(`${label}.governanceMergesExcluded (${breakdown.governanceMergesExcluded}) != actual (${governanceMerges.length})`);
    }
  }
  let currentlyReverifiedMilestones = 0;
  if (reverifiedValues.length > 0) {
    currentlyReverifiedMilestones = reverifiedValues[0].value;
    for (const rv of reverifiedValues.slice(1)) {
      if (rv.value !== currentlyReverifiedMilestones) {
        errors.push(`currentlyReverifiedMilestones mismatch: ${rv.label} (${rv.value}) must match ${reverifiedValues[0].label} (${currentlyReverifiedMilestones})`);
      }
    }
    if (currentlyReverifiedMilestones > 0 && activeRegister !== null && registerCheck) {
      const allProductsHaveOpenP0P1 = PRODUCTS.every(p => (registerCheck.openP0P1ByProduct[p] || 0) > 0);
      if (allProductsHaveOpenP0P1) {
        errors.push(`currentlyReverifiedMilestones (${currentlyReverifiedMilestones}) cannot be > 0 while open P0/P1 issues exist across all 4 products`);
      } else if (registerCheck.openP0P1Count > 0 || activeRegister.phase5Authorized !== true) {
        const revIds = Array.isArray(ledger.reverifiedMilestoneIds) ? ledger.reverifiedMilestoneIds : null;
        const revIdSet = revIds ? new Set(revIds) : new Set();
        const taskById = new Map(coreTasks.map(t => [t.id, t]));
        const hasOpenDefectMember = revIds ? revIds.some(id => openDefectCoreIds.has(id)) : false;
        const hasValidEvidence =
          revIds !== null &&
          revIdSet.size === revIds.length &&
          revIds.length === currentlyReverifiedMilestones &&
          !hasOpenDefectMember &&
          revIds.every(id => uniqueCompletedCoreIds.has(id) && !(registerCheck.openP0P1ByProduct[taskById.get(id)?.product] > 0));
        if (!hasValidEvidence) {
          errors.push(`currentlyReverifiedMilestones (${currentlyReverifiedMilestones}) requires matching per-milestone ledger.reverifiedMilestoneIds with zero open defect core milestones and zero open P0/P1 register issues in those products while openP0P1Count > 0 or phase5Authorized !== true`);
        }
      }
    }
  }

  // Separate Codex vs independent ChatGPT vs triad verification tracking and original failures vs remediation
  const codexVerifiedRounds = rounds.filter(
    r => r.reviewer === 'chatgpt-codex-connector[bot]' && (r.auditedVerdict || r.verdict) === 'VERIFIED' && r.ciVerifiedAtMerge !== false
  ).length;
  const chatgptAuditedRounds = rounds.filter(
    r => r.independentChatGptAudit?.verdict === 'VERIFIED' || r.reviewer === 'chatgpt-principal-auditor'
  ).length;
  const triadVerifiedRounds = rounds.filter(
    r =>
      r.reviewer === 'zephyr-adversarial-auditor+zephyr-final-arbiter' &&
      (r.auditedVerdict || r.verdict) === 'VERIFIED' &&
      r.ciVerifiedAtMerge !== false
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

  // Unconditional validation of derived METRICS.json fields (SYS-041 / AUD-PR33-005 / ARB-PR33-003 / ARB-PR33-008 / AUD-PR33-R2-004 / R2-006)
  const verifiedRoundsCount = rounds.filter(
    r => (r.auditedVerdict || r.verdict) === 'VERIFIED' && r.ciVerifiedAtMerge !== false
  ).length;
  const expectedVerificationRate =
    rounds.length > 0 ? `${(Math.round((verifiedRoundsCount / rounds.length) * 1000) / 10).toFixed(1)}%` : '0.0%';
  if (!Array.isArray(metrics.rounds) || metrics.rounds.length !== rounds.length) {
    errors.push(`METRICS.json rounds.length (${Array.isArray(metrics.rounds) ? metrics.rounds.length : 'missing'}) != LEDGER.json rounds.length (${rounds.length})`);
  } else {
    for (let i = 0; i < rounds.length; i++) {
      const lr = rounds[i];
      const mr = metrics.rounds[i];
      const expectedVerdict = lr.auditedVerdict || lr.verdict;
      if (!mr || typeof mr !== 'object') {
        errors.push(`METRICS.json rounds[${i}] must be an object`);
        continue;
      }
      if (mr.round !== lr.round || mr.taskId !== lr.taskId || mr.product !== lr.product || mr.verdict !== expectedVerdict) {
        errors.push(
          `METRICS.json rounds[${i}] mismatch vs LEDGER.json rounds[${i}] (expected round=${lr.round}, taskId=${lr.taskId}, product=${lr.product}, verdict=${expectedVerdict}; found round=${mr.round}, taskId=${mr.taskId}, product=${mr.product}, verdict=${mr.verdict})`
        );
      }
    }
  }
  if (metrics.summary?.triadVerifiedRounds !== triadVerifiedRounds) {
    errors.push(`METRICS.json summary.triadVerifiedRounds (${metrics.summary?.triadVerifiedRounds}) != actual (${triadVerifiedRounds})`);
  }
  if (metrics.summary?.epistemicGatedMerges !== verifiedRoundsCount) {
    errors.push(`METRICS.json summary.epistemicGatedMerges (${metrics.summary?.epistemicGatedMerges}) != actual (${verifiedRoundsCount})`);
  }
  if (metrics.summary?.remediationRounds !== seenGovernanceRounds.length) {
    errors.push(`METRICS.json summary.remediationRounds (${metrics.summary?.remediationRounds}) != actual (${seenGovernanceRounds.length})`);
  }
  if (metrics.summary?.verificationRate !== expectedVerificationRate) {
    errors.push(`METRICS.json summary.verificationRate (${metrics.summary?.verificationRate}) != actual (${expectedVerificationRate})`);
  }
  if (metrics.summary?.unresolvedRoundDefects !== mergedWithOpenDefects) {
    errors.push(`METRICS.json summary.unresolvedRoundDefects (${metrics.summary?.unresolvedRoundDefects}) != actual (${mergedWithOpenDefects})`);
  }
  if (activeRegister !== null && registerCheck) {
    if (metrics.summary?.openRegisterP0P1Issues !== registerCheck.openP0P1Count) {
      errors.push(`METRICS.json summary.openRegisterP0P1Issues (${metrics.summary?.openRegisterP0P1Issues}) != actual (${registerCheck.openP0P1Count})`);
    }
    const expectedTotalOpenP0P1 = Math.max(mergedWithOpenDefects, registerCheck.openP0P1Count);
    if (metrics.summary?.unresolvedP0P1Defects !== expectedTotalOpenP0P1) {
      errors.push(`METRICS.json summary.unresolvedP0P1Defects (${metrics.summary?.unresolvedP0P1Defects}) != actual (${expectedTotalOpenP0P1})`);
    }
  } else if (
    !Number.isInteger(metrics.summary?.unresolvedP0P1Defects) ||
    metrics.summary.unresolvedP0P1Defects < mergedWithOpenDefects
  ) {
    errors.push(`METRICS.json summary.unresolvedP0P1Defects (${metrics.summary?.unresolvedP0P1Defects}) must be an integer >= ${mergedWithOpenDefects}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    gitHistoryVerification,
    summary: {
      coreCompleted: uniqueCompletedCoreIds.size,
      coreTotal: coreTasks.length,
      corePercent: expectedCorePct,
      mergedCoreMilestones,
      historicallyAcceptedMilestones,
      currentlyReverifiedMilestones,
      mergedWithOpenDefects,
      phase5Completed: uniqueCompletedPhase5Ids.size,
      phase5Total: phase5Tasks.length,
      phase5Percent: expectedPhase5Pct,
      totalRounds: rounds.length,
      governanceOrNonFeatureRounds: seenGovernanceRounds.length,
      governanceMergesExcluded: governanceMerges.length,
      mergedPrsReconciled,
      codexVerifiedRounds,
      chatgptAuditedRounds,
      triadVerifiedRounds,
      originalFailureRounds,
      openRegisterIssues: registerCheck ? registerCheck.openIssuesCount : null,
      openRegisterP0P1Issues: registerCheck ? registerCheck.openP0P1Count : null,
      gitHistoryChecked: canCheckGit
    }
  };
}

module.exports = {
  METADATA_ONLY_ALLOWLIST,
  DEFERRED_GOVERNANCE_RESOLUTION,
  validateRemediationRegister,
  validateAccounting,
  commitExistsInGit,
  isShallowRepo,
  listCommitFiles,
  isMetadataOnlyCommit,
  parsePrNumberFromSubject,
  listMergedPrCommits
};

if (require.main === module) {
  const repoDir = path.resolve(__dirname, '..');
  const read = rel => JSON.parse(fs.readFileSync(path.join(repoDir, rel), 'utf8'));
  const regPath = path.join(repoDir, 'docs/engineering/REMEDIATION_REGISTER_HD06.json');
  const remediationRegister = fs.existsSync(regPath) ? read('docs/engineering/REMEDIATION_REGISTER_HD06.json') : null;
  const checkGit = !process.argv.includes('--no-git');
  const requireFullHistory = process.argv.includes('--require-full-history');
  const result = validateAccounting({
    ledger: read('docs/engineering/LEDGER.json'),
    dag: read('docs/engineering/ROADMAP_DAG.json'),
    metrics: read('docs/engineering/METRICS.json'),
    remediationRegister,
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
