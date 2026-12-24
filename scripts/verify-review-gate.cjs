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
  if (Number.isInteger(x.trustedAuditorId) && x.trustedAuditorId > 0 && userId === x.trustedAuditorId) return true;
  if (assoc === 'COLLABORATOR' || assoc === 'MEMBER') return true;
  return false;
}

function isPinnedAuditor(item, x) {
  if (!item || typeof item !== 'object') return false;
  if (isTrustedOwner(item, x.ownerId)) return true;
  return Number.isInteger(x.trustedAuditorId) && x.trustedAuditorId > 0 && extractUserId(item) === x.trustedAuditorId;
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

  // 1. Strict SHA, live-head recheck, and mandatory exact-head CI validation. Builder ledger fields are strictly ignored.
  if (!/^[a-f0-9]{40}$/.test(x.headSha) || x.ciPassed !== true) {
    return false;
  }

  // Recheck live PR head SHA if supplied (prevents merging on a stale snapshot)
  if (x.prHeadSha !== undefined && x.prHeadSha !== x.headSha) {
    return false;
  }
  if (x.currentHeadSha !== undefined && x.currentHeadSha !== x.headSha) {
    return false;
  }

  // Mandatory exact-head CI evidence verification (omitted, empty, incomplete, or mismatched CI evidence fails closed)
  const ciSha = x.ciHeadSha ?? x.ciCommitSha;
  if (ciSha !== x.headSha) {
    return false;
  }
  if (x.ciHeadSha !== undefined && x.ciCommitSha !== undefined && x.ciHeadSha !== x.ciCommitSha) {
    return false;
  }
  if (!Array.isArray(x.requiredCiChecks) || x.requiredCiChecks.length === 0) {
    return false;
  }
  const requiredNames = new Set();
  for (const reqName of x.requiredCiChecks) {
    if (typeof reqName !== 'string' || !reqName.trim()) return false;
    requiredNames.add(reqName.trim());
  }
  if (!Array.isArray(x.ciChecks) || x.ciChecks.length === 0) {
    return false;
  }
  const passedCheckNames = new Set();
  for (const chk of x.ciChecks) {
    if (!chk || typeof chk !== 'object') return false;
    if (typeof chk.name !== 'string' || !chk.name.trim()) return false;
    const chkSha = chk.headSha ?? chk.head_sha ?? chk.commitSha ?? chk.commit_sha;
    if (chkSha !== x.headSha) return false;
    if (typeof chk.status !== 'string' || chk.status.toLowerCase() !== 'completed') return false;
    if (typeof chk.conclusion !== 'string' || chk.conclusion.toLowerCase() !== 'success') return false;
    passedCheckNames.add(chk.name.trim());
  }
  for (const reqName of requiredNames) {
    if (!passedCheckNames.has(reqName)) return false;
  }

  const allComments = Array.isArray(x.comments) ? x.comments : [];
  const allReviews = Array.isArray(x.reviews) ? x.reviews : [];
  const allInlineComments = Array.isArray(x.reviewComments) ? x.reviewComments : [];

  // 2. Parse authenticated Codex codex-review-state:v1 metadata ONLY from trusted bot comments
  let codexCodeReviewForHead = null;
  let codexCodeReviewTs = NaN;
  let codexSecurityReviewForHead = null;
  let codexSecurityReviewTs = NaN;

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
        if (codexCodeReviewForHead === null) {
          codexCodeReviewForHead = parsed.code_review;
          codexCodeReviewTs = ts;
        } else {
          if (!Number.isFinite(ts) || !Number.isFinite(codexCodeReviewTs)) return false;
          if (ts > codexCodeReviewTs) {
            codexCodeReviewForHead = parsed.code_review;
            codexCodeReviewTs = ts;
          } else if (ts === codexCodeReviewTs && JSON.stringify(parsed.code_review) !== JSON.stringify(codexCodeReviewForHead)) {
            return false;
          }
        }
      }

      if (parsed.security_review && parsed.security_review.commit_sha === x.headSha) {
        if (codexSecurityReviewForHead === null) {
          codexSecurityReviewForHead = parsed.security_review;
          codexSecurityReviewTs = ts;
        } else {
          if (!Number.isFinite(ts) || !Number.isFinite(codexSecurityReviewTs)) return false;
          if (ts > codexSecurityReviewTs) {
            codexSecurityReviewForHead = parsed.security_review;
            codexSecurityReviewTs = ts;
          } else if (ts === codexSecurityReviewTs && JSON.stringify(parsed.security_review) !== JSON.stringify(codexSecurityReviewForHead)) {
            return false;
          }
        }
      }
    }
  }

  // Immediate fail-closed on unresolved/incomplete exact-head Codex metadata BEFORE any fallback
  // Exception (opt-in HD-2026-12-24-04): when allowTriadArbiterAttestation === true AND Codex
  // failed specifically due to usage-limit exhaustion (status === 'failed' with usage limit notice),
  // defer resolution to the Triad Arbiter check below instead of deadlocking permanently.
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

  const codexFailedDueToQuota = (
    hasUsageLimitHit &&
    codexCodeReviewForHead !== null &&
    codexCodeReviewForHead.status === 'failed'
  );

  if (codexCodeReviewForHead !== null) {
    if (!(x.allowTriadArbiterAttestation === true && codexFailedDueToQuota)) {
      if (codexCodeReviewForHead.has_unresolved_findings === true) return false;
      if (codexCodeReviewForHead.status !== 'completed') return false;
      if (typeof codexCodeReviewForHead.has_unresolved_findings !== 'boolean') return false;
    }
  }

  if (codexSecurityReviewForHead !== null) {
    if (codexSecurityReviewForHead.has_unresolved_findings === true) return false;
    if (codexSecurityReviewForHead.status !== 'completed') return false;
    if (typeof codexSecurityReviewForHead.has_unresolved_findings !== 'boolean') return false;
  }

  // 4. Independent auditor & Triad Arbiter verdicts (ZEPHYR_AI_VERDICT_V3) & independentAuditFindings
  const exactHeadOwnerVerified = [];
  const exactHeadAnyVerified = [];
  const exactHeadTriadArbiterVerified = [];
  const priorBlockingVerdicts = [];

  function isValidTriadArbiterVerdict(v, headSha) {
    if (!v || typeof v !== 'object') return false;
    if (v.reviewerIdentity !== 'zephyr-final-arbiter') return false;
    if (v.verdict !== 'VERIFIED') return false;
    if (v.reviewedHeadSha !== headSha) return false;
    if (!Array.isArray(v.findings) || v.findings.some(f => f && isBlockingFindingSeverity(f.severity))) return false;
    // Strict 3-role separation
    const builder = typeof v.builderIdentity === 'string' ? v.builderIdentity.trim() : '';
    const auditor = typeof v.auditorIdentity === 'string' ? v.auditorIdentity.trim() : '';
    const arbiter = typeof v.reviewerIdentity === 'string' ? v.reviewerIdentity.trim() : '';
    if (!builder || !auditor || !arbiter) return false;
    if (builder === auditor || builder === arbiter || auditor === arbiter) return false;
    // Exact-SHA auditor alignment
    if (v.auditorReviewedHeadSha !== headSha) return false;
    if (v.auditorStatus !== 'clean') return false;
    // Honest model provenance (never allow false cross-provider claims)
    const provider = typeof v.modelProvider === 'string' ? v.modelProvider.trim() : '';
    const family = typeof v.modelFamily === 'string' ? v.modelFamily.trim() : '';
    const level = v.independenceLevel;
    if (!provider || !family) return false;
    if (level !== 'cross_provider_verified' && level !== 'same_provider_isolated_context') return false;
    if (level === 'cross_provider_verified') {
      const builderProvider = typeof v.builderModelProvider === 'string' ? v.builderModelProvider.trim() : '';
      if (!builderProvider || builderProvider === provider) return false;
    }
    return true;
  }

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
        if (isPinnedAuditor(c, x)) {
          exactHeadAnyVerified.push({ v, ts });
        }
        if (isTrustedOwner(c, x.ownerId)) {
          exactHeadOwnerVerified.push({ v, ts });
        }
      } else if (v.verdict === 'VERIFIED' && v.reviewerIdentity === 'zephyr-final-arbiter') {
        if (isPinnedAuditor(c, x) && Number.isFinite(ts) && isValidTriadArbiterVerdict(v, x.headSha)) {
          exactHeadTriadArbiterVerified.push({ v, ts });
          exactHeadAnyVerified.push({ v, ts });
        }
      }
    } else if (hasBlockingVerdict(v)) {
      priorBlockingVerdicts.push({ v, ts });
    }
  }

  // 3b. Codex Usage-Limit Exhaustion Check (Fail Closed unless strictly newer clean completion metadata on headSha,
  // OR explicitly authorized HD-2026-12-24-04 Triad Arbiter failover with strictly newer exact-head VERIFIED verdict)
  const triadFailoverAuthorized = (
    x.allowTriadArbiterAttestation === true &&
    x.auditorQuotaExhausted !== true &&
    x.arbiterQuotaExhausted !== true &&
    exactHeadTriadArbiterVerified.length > 0
  );

  if (hasUsageLimitHit) {
    const cleanStateTs = (
      codexCodeReviewForHead !== null &&
      codexCodeReviewForHead.status === 'completed' &&
      codexCodeReviewForHead.has_unresolved_findings === false &&
      codexCodeReviewForHead.has_any_findings === false
    ) ? codexCodeReviewTs : NaN;

    const maxTriadTs = triadFailoverAuthorized
      ? Math.max(...exactHeadTriadArbiterVerified.map(e => (Number.isFinite(e.ts) ? e.ts : -Infinity)))
      : -Infinity;

    const clearedByCodex = Number.isFinite(latestLimitTs) && Number.isFinite(cleanStateTs) && cleanStateTs > latestLimitTs;
    const clearedByTriad = Number.isFinite(latestLimitTs) && Number.isFinite(maxTriadTs) && maxTriadTs > latestLimitTs;

    if (!clearedByCodex && !clearedByTriad) {
      return false;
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

  // 5. Authenticated trusted-bot & trusted-human reviews[] and inline reviewComments[] checks (BEFORE any fallback)
  let botReviewObjClean = false;
  const humanApprovedByUserId = new Map();
  const priorBlockingReviews = [];

  for (const r of allReviews) {
    const fromBot = isTrustedBot(r, x.trustedBotId);
    const fromHuman = isTrustedAuditorComment(r, x);
    if (!fromBot && !fromHuman) continue;
    const commitSha = r.commitSha || r.commit?.oid || r.commit_id || null;
    const rTs = extractTimestamp(r);
    const userId = extractUserId(r);

    const isBlockingReview = (
      r.state === 'CHANGES_REQUESTED' ||
      r.state === 'CHANGES_REQUIRED' ||
      r.hasUnresolvedFindings === true ||
      (Number.isInteger(r.unresolvedMajorCount) && r.unresolvedMajorCount > 0)
    );

    if (isBlockingReview) {
      if (commitSha === null || commitSha === x.headSha) {
        return false;
      }
      priorBlockingReviews.push({ fromBot, fromHuman, userId, rTs });
      continue;
    }

    if (fromHuman && commitSha === x.headSha && r.state === 'APPROVED' && userId !== undefined && Number.isFinite(rTs)) {
      const prev = humanApprovedByUserId.get(userId);
      if (prev === undefined || rTs > prev) humanApprovedByUserId.set(userId, rTs);
    }

    if (fromBot && commitSha === x.headSha && r.completed === true && r.unresolvedMajorCount === 0) {
      botReviewObjClean = true;
    }
  }

  for (const pr of priorBlockingReviews) {
    if (!Number.isFinite(pr.rTs)) return false;
    if (pr.fromBot) {
      const clearedByNewerCodex = (
        codexCodeReviewForHead !== null &&
        codexCodeReviewForHead.status === 'completed' &&
        codexCodeReviewForHead.has_unresolved_findings === false &&
        codexCodeReviewForHead.has_any_findings === false &&
        Number.isFinite(codexCodeReviewTs) &&
        codexCodeReviewTs > pr.rTs
      );
      const clearedByTriadAfterLimit = (
        hasUsageLimitHit &&
        triadFailoverAuthorized &&
        exactHeadTriadArbiterVerified.some(entry => Number.isFinite(entry.ts) && entry.ts > pr.rTs)
      );
      if (!clearedByNewerCodex && !clearedByTriadAfterLimit) return false;
    } else {
      const approvedTs = pr.userId !== undefined ? humanApprovedByUserId.get(pr.userId) : undefined;
      const clearedBySameReviewer = Number.isFinite(approvedTs) && approvedTs > pr.rTs;
      const clearedByPinnedVerdict = exactHeadAnyVerified.some(entry => Number.isFinite(entry.ts) && entry.ts > pr.rTs);
      if (!clearedBySameReviewer && !clearedByPinnedVerdict) return false;
    }
  }

  for (const rc of allInlineComments) {
    const fromTrustedBot = isTrustedBot(rc, x.trustedBotId);
    const fromTrustedHuman = isTrustedAuditorComment(rc, x);
    if (!fromTrustedBot && !fromTrustedHuman) continue;
    if (!isBlockingInlineBody(rc.body)) continue;
    if (rc.isResolved === true) continue;

    const origCommit = rc.original_commit_id || rc.originalCommit?.oid || rc.commit_id || rc.commitSha || null;
    if (!origCommit || origCommit === x.headSha) {
      return false; // Exact-head or unattributed P0/P1 inline finding from bot or trusted human always fails closed
    }

    // Prior-commit unresolved finding: chronology MUST be established (fail closed on missing timestamp)
    const rcTs = extractTimestamp(rc);
    if (!Number.isFinite(rcTs)) {
      return false;
    }

    if (fromTrustedBot) {
      // Require strictly newer clean exact-head Codex metadata to clear prior-commit bot finding,
      // OR when Codex is quota-exhausted and HD-2026-12-24-04 is authorized, require exact-head
      // Triad Arbiter verdict that explicitly enumerates String(rc.id) in clearedFindingIds.
      const clearedByNewerCodex = (
        codexCodeReviewForHead !== null &&
        codexCodeReviewForHead.status === 'completed' &&
        codexCodeReviewForHead.has_unresolved_findings === false &&
        codexCodeReviewForHead.has_any_findings === false &&
        Number.isFinite(codexCodeReviewTs) &&
        codexCodeReviewTs > rcTs
      );
      const rcIdStr = rc.id !== undefined && rc.id !== null ? String(rc.id) : null;
      const clearedByTriadEnumerated = (
        hasUsageLimitHit &&
        triadFailoverAuthorized &&
        rcIdStr !== null &&
        exactHeadTriadArbiterVerified.some(entry =>
          Number.isFinite(entry.ts) &&
          entry.ts > rcTs &&
          Array.isArray(entry.v.clearedFindingIds) &&
          entry.v.clearedFindingIds.map(String).includes(rcIdStr)
        )
      );
      if (!clearedByNewerCodex && !clearedByTriadEnumerated) {
        return false;
      }
    } else {
      // Trusted human/auditor prior-commit P0/P1 finding cannot be silently overridden by Codex bot metadata;
      // requires thread resolution (isResolved === true) or strictly newer exact-head VERIFIED verdict from pinned auditor/owner.
      const clearedByNewerAuditorVerdict = exactHeadAnyVerified.some(
        entry => Number.isFinite(entry.ts) && entry.ts > rcTs
      );
      if (!clearedByNewerAuditorVerdict) {
        return false;
      }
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

  // Path C: Provider-independent Triad Arbiter verification (strictly opt-in via allowTriadArbiterAttestation, HD-2026-12-24-04)
  if (triadFailoverAuthorized) {
    return true;
  }

  // Fail closed: no 3-hour preview fallback to main (HD-2026-12-24-03).
  // Unreviewed implementations must remain on isolated preview branches until authenticated review completes.
  return false;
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
