'use strict';
// Fail closed. Input must be collected from authenticated GitHub REST API by trusted CI/builder,
// never from PR files or unverified builder ledger entries.

const fs = require('node:fs');

const TRUSTED_BOT_LOGINS = new Set([
  'chatgpt-codex-connector[bot]',
  'chatgpt-codex-connector'
]);

const BLOCKING_SEVERITIES = new Set(['BLOCKER', 'MAJOR', 'P0', 'P1']);

function extractLogin(item) {
  return item?.login || item?.user?.login || item?.author?.login || '';
}

function extractUserId(item) {
  if (item?.userId !== undefined) return item.userId;
  if (item?.user?.id !== undefined) return item.user.id;
  if (item?.author?.databaseId !== undefined) return item.author.databaseId;
  if (item?.author?.id !== undefined) return item.author.id;
  return undefined;
}

function extractUserType(item) {
  return item?.user?.type || item?.author?.__typename || null;
}

function extractTimestamp(item) {
  const raw = item?.updatedAt || item?.updated_at || item?.submittedAt || item?.submitted_at || item?.createdAt || item?.created_at;
  if (typeof raw !== 'string' || !raw.trim()) return NaN;
  return Date.parse(raw);
}

function isTrustedBot(item, trustedBotId) {
  if (!Number.isInteger(trustedBotId) || trustedBotId <= 0) return false;
  if (!item || typeof item !== 'object') return false;
  const login = extractLogin(item);
  if (!TRUSTED_BOT_LOGINS.has(login)) return false;
  if (extractUserId(item) !== trustedBotId) return false;
  const type = extractUserType(item);
  if (type !== null && type !== 'Bot') return false;
  return true;
}

function isTrustedOwner(item, ownerId) {
  if (!Number.isInteger(ownerId) || ownerId <= 0) return false;
  if (!item || typeof item !== 'object') return false;
  const assoc = item?.authorAssociation || item?.author_association;
  if (assoc !== 'OWNER') return false;
  return extractUserId(item) === ownerId;
}

function isTrustedAuditorComment(item, x) {
  if (!item || typeof item !== 'object') return false;
  if (isTrustedOwner(item, x.ownerId)) return true;
  const userId = extractUserId(item);
  const assoc = item?.authorAssociation || item?.author_association;
  const hasTrustedAuditorId = Number.isInteger(x.trustedAuditorId) && x.trustedAuditorId > 0;
  if (hasTrustedAuditorId && userId === x.trustedAuditorId) return true;
  if (assoc === 'COLLABORATOR' && (!hasTrustedAuditorId || userId === x.trustedAuditorId)) return true;
  return false;
}

function isBlockingFindingSeverity(sev) {
  return BLOCKING_SEVERITIES.has(String(sev || '').toUpperCase());
}

function isBlockingInlineBody(body) {
  if (typeof body !== 'string') return false;
  return /!\[P[01]\s+Badge\]/i.test(body) || /\b(P0|P1|BLOCKER|MAJOR)\b/.test(body);
}

function hasBlockingVerdict(v) {
  if (!v || typeof v !== 'object') return true;
  if (v.verdict === 'CHANGES_REQUIRED') return true;
  if (Array.isArray(v.findings) && v.findings.some(f => f && isBlockingFindingSeverity(f.severity))) return true;
  return false;
}

function gate(x) {
  if (!x || typeof x !== 'object') return false;

  // 1. Strict SHA and CI validation. Builder ledger fields are strictly ignored.
  if (!/^[a-f0-9]{40}$/.test(x.headSha) || x.ciPassed !== true) {
    return false;
  }

  const allComments = Array.isArray(x.comments) ? x.comments : [];
  const allReviews = Array.isArray(x.reviews) ? x.reviews : [];
  const allInlineComments = Array.isArray(x.reviewComments) ? x.reviewComments : [];

  // 2. Parse authenticated Codex codex-review-state:v1 metadata ONLY from trusted bot comments
  let codexCodeReviewForHead = null;
  let codexCodeReviewTs = NaN;
  let codexSecurityReviewForHead = null;
  let codexSecurityReviewTs = NaN;
  let latestCleanReceiptTs = NaN;

  const shortHead7 = x.headSha.slice(0, 7);

  for (const c of allComments) {
    if (!isTrustedBot(c, x.trustedBotId)) continue;
    const body = typeof c.body === 'string' ? c.body : '';
    const ts = extractTimestamp(c);

    if (body.includes('<!-- codex-review-state:v1')) {
      const m = body.match(/<!-- codex-review-state:v1\s*(\{[\s\S]*?\})\s*-->/);
      if (!m) return false; // Malformed state marker from trusted bot fails closed
      let parsed;
      try {
        parsed = JSON.parse(m[1]);
      } catch {
        return false; // Malformed JSON from trusted bot fails closed
      }
      if (!parsed || typeof parsed !== 'object') return false;

      if (parsed.code_review && parsed.code_review.commit_sha === x.headSha) {
        if (
          codexCodeReviewForHead === null ||
          (Number.isFinite(ts) && (!Number.isFinite(codexCodeReviewTs) || ts >= codexCodeReviewTs))
        ) {
          codexCodeReviewForHead = parsed.code_review;
          codexCodeReviewTs = ts;
        }
      }

      if (parsed.security_review && parsed.security_review.commit_sha === x.headSha) {
        if (
          codexSecurityReviewForHead === null ||
          (Number.isFinite(ts) && (!Number.isFinite(codexSecurityReviewTs) || ts >= codexSecurityReviewTs))
        ) {
          codexSecurityReviewForHead = parsed.security_review;
          codexSecurityReviewTs = ts;
        }
      }
    }

    // Check for clean codex-review-receipt:v1 on exact headSha
    if (
      body.includes('<!-- codex-review-receipt:v1 -->') &&
      /Didn't find any major issues/i.test(body) &&
      body.includes(shortHead7)
    ) {
      if (Number.isFinite(ts) && (!Number.isFinite(latestCleanReceiptTs) || ts > latestCleanReceiptTs)) {
        latestCleanReceiptTs = ts;
      }
    }
  }

  // Immediate fail-closed on unresolved/incomplete exact-head Codex metadata BEFORE any fallback
  if (codexCodeReviewForHead !== null) {
    if (codexCodeReviewForHead.has_unresolved_findings === true) return false;
    if (codexCodeReviewForHead.status !== 'completed') return false;
    if (typeof codexCodeReviewForHead.has_unresolved_findings !== 'boolean') return false;
  }

  if (codexSecurityReviewForHead !== null) {
    if (codexSecurityReviewForHead.has_unresolved_findings === true) return false;
    if (codexSecurityReviewForHead.status !== 'completed') return false;
    if (typeof codexSecurityReviewForHead.has_unresolved_findings !== 'boolean') return false;
  }

  // 3. Codex Usage-Limit Exhaustion Check (Fail Closed unless strictly newer clean completion on headSha)
  let hasUsageLimitHit = false;
  let latestLimitTs = -Infinity;
  for (const c of allComments) {
    if (!isTrustedBot(c, x.trustedBotId)) continue;
    const body = typeof c.body === 'string' ? c.body : '';
    if (/You have reached your Codex usage limits/i.test(body) || /codex usage limits/i.test(body)) {
      hasUsageLimitHit = true;
      const ts = extractTimestamp(c);
      if (!Number.isFinite(ts)) {
        latestLimitTs = Infinity;
      } else if (ts > latestLimitTs) {
        latestLimitTs = ts;
      }
    }
  }

  if (hasUsageLimitHit) {
    const cleanStateTs = (
      codexCodeReviewForHead !== null &&
      codexCodeReviewForHead.status === 'completed' &&
      codexCodeReviewForHead.has_unresolved_findings === false &&
      codexCodeReviewForHead.has_any_findings === false
    ) ? codexCodeReviewTs : NaN;

    const cleanCompletionTs = Math.max(
      Number.isFinite(cleanStateTs) ? cleanStateTs : -Infinity,
      Number.isFinite(latestCleanReceiptTs) ? latestCleanReceiptTs : -Infinity
    );

    if (!Number.isFinite(latestLimitTs) || !Number.isFinite(cleanCompletionTs) || cleanCompletionTs <= latestLimitTs) {
      return false;
    }
  }

  // 4. Independent ChatGPT auditor verdicts (ZEPHYR_AI_VERDICT_V3) & independentAuditFindings
  const exactHeadOwnerVerified = [];
  const exactHeadAnyVerified = [];
  const priorBlockingVerdicts = [];

  for (const c of allComments) {
    if (!isTrustedAuditorComment(c, x)) continue;
    const body = typeof c.body === 'string' ? c.body : '';
    if (!body.includes('<!-- ZEPHYR_AI_VERDICT_V3 -->')) continue;

    const m = body.match(/<!-- ZEPHYR_AI_VERDICT_V3 -->\s*```json\s*([\s\S]*?)```/);
    if (!m) return false; // Malformed verdict marker from trusted auditor/owner fails closed

    let v;
    try {
      v = JSON.parse(m[1]);
    } catch {
      return false; // Malformed verdict JSON fails closed
    }
    if (!v || typeof v !== 'object') return false;

    const ts = extractTimestamp(c);

    // Reject if prNumber is missing and verdict is CHANGES_REQUIRED
    if (v.prNumber === undefined && hasBlockingVerdict(v)) {
      return false;
    }
    if (v.prNumber !== x.prNumber) continue;

    if (v.reviewedHeadSha === x.headSha) {
      if (v.verdict === 'CHANGES_REQUIRED' || !Array.isArray(v.findings) || v.findings.some(f => f && isBlockingFindingSeverity(f.severity))) {
        return false;
      }
      if (v.verdict === 'VERIFIED' && v.reviewerIdentity === 'chatgpt-principal-auditor') {
        exactHeadAnyVerified.push({ v, ts });
        if (isTrustedOwner(c, x.ownerId)) {
          exactHeadOwnerVerified.push({ v, ts });
        }
      }
    } else if (hasBlockingVerdict(v)) {
      priorBlockingVerdicts.push({ v, ts });
    }
  }

  // Prior-SHA blocking verdicts must be cleared by a strictly newer exact-head clean review/verdict
  if (priorBlockingVerdicts.length > 0) {
    const cleanCodexReady = (
      codexCodeReviewForHead !== null &&
      codexCodeReviewForHead.status === 'completed' &&
      codexCodeReviewForHead.has_unresolved_findings === false &&
      codexCodeReviewForHead.has_any_findings === false
    );
    const maxClearanceTs = Math.max(
      cleanCodexReady && Number.isFinite(codexCodeReviewTs) ? codexCodeReviewTs : -Infinity,
      ...exactHeadAnyVerified.map(entry => (Number.isFinite(entry.ts) ? entry.ts : -Infinity))
    );
    for (const pb of priorBlockingVerdicts) {
      if (!Number.isFinite(pb.ts) || !Number.isFinite(maxClearanceTs) || maxClearanceTs <= pb.ts) {
        return false;
      }
    }
  }

  // Explicit independentAuditFindings array must have zero unresolved blocking findings
  if (
    Array.isArray(x.independentAuditFindings) &&
    x.independentAuditFindings.some(f => f && f.resolved !== true && isBlockingFindingSeverity(f.severity))
  ) {
    return false;
  }

  // 5. Authenticated trusted-bot reviews[] and inline reviewComments[] checks (BEFORE any fallback)
  let botReviewObjClean = false;
  for (const r of allReviews) {
    if (!isTrustedBot(r, x.trustedBotId)) continue;
    const commitSha = r.commitSha || r.commit?.oid || r.commit_id;
    if (commitSha !== x.headSha) continue;

    if (
      r.state === 'CHANGES_REQUESTED' ||
      r.state === 'CHANGES_REQUIRED' ||
      r.hasUnresolvedFindings === true ||
      (Number.isInteger(r.unresolvedMajorCount) && r.unresolvedMajorCount > 0)
    ) {
      return false;
    }

    if (r.completed === true && r.unresolvedMajorCount === 0) {
      botReviewObjClean = true;
    }
  }

  for (const rc of allInlineComments) {
    if (!isTrustedBot(rc, x.trustedBotId)) continue;
    if (!isBlockingInlineBody(rc.body)) continue;
    if (rc.isResolved === true) continue;

    const origCommit = rc.original_commit_id || rc.originalCommit?.oid || rc.commit_id || rc.commitSha || null;
    if (!origCommit || origCommit === x.headSha) {
      return false; // Exact-head or unattributed P0/P1 inline finding always fails closed
    }

    // Prior-commit unresolved thread remains blocking unless exact-head Codex metadata explicitly cleared all findings
    const clearedByHeadCodex = (
      codexCodeReviewForHead !== null &&
      codexCodeReviewForHead.status === 'completed' &&
      codexCodeReviewForHead.has_unresolved_findings === false &&
      codexCodeReviewForHead.has_any_findings === false
    );
    if (!clearedByHeadCodex) {
      return false;
    }
  }

  // 6. Authorization Paths (reached only after all fail-closed checks above pass)

  // Path A: Authenticated clean Codex review on exact headSha
  const botStateClean = (
    codexCodeReviewForHead !== null &&
    codexCodeReviewForHead.status === 'completed' &&
    codexCodeReviewForHead.has_unresolved_findings === false
  );
  if (botStateClean || botReviewObjClean) {
    return true;
  }

  // Path B: Same-account owner attestation (only when explicitly enabled and no unresolved Codex metadata existed)
  if (x.allowSameAccountAttestation === true && exactHeadOwnerVerified.length > 0) {
    return true;
  }

  // Path C: 3-hour preview fallback (only when NO Codex review state exists on headSha)
  return (
    codexCodeReviewForHead === null &&
    x.preview === true &&
    x.allApplicableChecksPassed === true &&
    x.noKnownBlockers === true &&
    typeof x.reviewUnavailableHours === 'number' &&
    x.reviewUnavailableHours >= 3 &&
    (x.pendingExternalAudits || []).some(a => a && a.headSha === x.headSha && a.prNumber === x.prNumber && a.reason)
  );
}

gate.TRUSTED_BOT_LOGINS = TRUSTED_BOT_LOGINS;
gate.isTrustedBot = isTrustedBot;
gate.isTrustedOwner = isTrustedOwner;
gate.isTrustedAuditorComment = isTrustedAuditorComment;

module.exports = gate;

if (require.main === module) {
  try {
    if (!gate(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
