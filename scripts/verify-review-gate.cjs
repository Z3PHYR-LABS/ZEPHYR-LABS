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
  // SYS-009: Use immutable creation/submission timestamps, never mutable updated_at.
  const raw = item?.createdAt || item?.created_at || item?.submittedAt || item?.submitted_at;
  if (typeof raw !== 'string' || !raw.trim()) return NaN;
  return Date.parse(raw);
}

function isEditedComment(item) {
  const created = item?.createdAt ?? item?.created_at;
  const updated = item?.updatedAt ?? item?.updated_at;
  if (updated === undefined || updated === null || updated === '') return false;
  if (typeof created !== 'string' || !created.trim()) return true;
  const createdMs = Date.parse(created);
  const updatedMs = Date.parse(updated);
  if (!Number.isFinite(createdMs) || !Number.isFinite(updatedMs)) return true;
  return updatedMs !== createdMs;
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
  return BLOCKING_SEVERITIES.has(String(sev || '').trim().toUpperCase());
}

function isBlockingInlineBody(body) {
  if (typeof body !== 'string') return false;
  return /!\[P[01]\s+Badge\]/i.test(body) || /\b(P0|P1|BLOCKER|MAJOR)\b/i.test(body);
}

function hasBlockingVerdict(v) {
  if (!v || typeof v !== 'object') return true;
  if (v.verdict === 'CHANGES_REQUIRED') return true;
  if (Array.isArray(v.findings) && v.findings.some(f => f && isBlockingFindingSeverity(f.severity))) return true;
  return false;
}

function gate(x) {
  if (!x || typeof x !== 'object') return false;

  // 1. Strict SHA, positive integer prNumber, live-head recheck, and mandatory exact-head CI validation. Builder ledger fields are strictly ignored.
  if (!Number.isInteger(x.prNumber) || x.prNumber <= 0) {
    return false;
  }
  if (!/^[a-f0-9]{40}$/.test(x.headSha) || x.ciPassed !== true) {
    return false;
  }

  // SYS-013: Unconditionally require exact 40-char prHeadSha and currentHeadSha matching headSha.
  if (!/^[a-f0-9]{40}$/.test(x.prHeadSha || '') || x.prHeadSha !== x.headSha) {
    return false;
  }
  if (!/^[a-f0-9]{40}$/.test(x.currentHeadSha || '') || x.currentHeadSha !== x.headSha) {
    return false;
  }
  // SYS-013 / AUD-PR34-008: Reject non-main target base branches whenever baseRefName is provided or requireBaseMain is true.
  if (x.requireBaseMain === true && x.baseRefName !== 'main') {
    return false;
  }
  if (x.baseRefName !== undefined && x.baseRefName !== 'main') {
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
  const enforceTrustedApp = x.trustedCiAppId !== undefined;
  if (enforceTrustedApp && (!Number.isInteger(x.trustedCiAppId) || x.trustedCiAppId <= 0)) {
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
    if (enforceTrustedApp && chk.app?.id !== x.trustedCiAppId) return false;
    passedCheckNames.add(chk.name.trim());
  }
  for (const reqName of requiredNames) {
    if (!passedCheckNames.has(reqName)) return false;
  }
  if (x.commitStatuses !== undefined) {
    if (!Array.isArray(x.commitStatuses)) return false;
    for (const st of x.commitStatuses) {
      if (!st || typeof st !== 'object') return false;
      if (st.context === 'zephyr-review-gate') continue;
      if (String(st.state || '').toLowerCase() !== 'success') return false;
    }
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

  // Immediate fail-closed on unresolved/incomplete exact-head Codex metadata BEFORE any fallback.
  // SYS-012: Usage-limit notices are temporally bound so stale quota hits cannot override newer post-reset findings.
  let hasUsageLimitHit = false;
  let latestLimitTs = -Infinity;
  for (const c of allComments) {
    if (!isTrustedBot(c, x.trustedBotId)) continue;
    const body = typeof c.body === 'string' ? c.body : '';
    if (/You have reached your Codex usage limits/i.test(body) || /codex usage limits/i.test(body)) {
      hasUsageLimitHit = true;
      const ts = extractTimestamp(c);
      if (Number.isFinite(ts) && ts > latestLimitTs) {
        latestLimitTs = ts;
      }
    }
  }

  const codexFailedDueToQuota = (
    hasUsageLimitHit &&
    codexCodeReviewForHead !== null &&
    codexCodeReviewForHead.status === 'failed' &&
    Number.isFinite(latestLimitTs) &&
    Number.isFinite(codexCodeReviewTs) &&
    latestLimitTs >= codexCodeReviewTs
  );

  if (codexCodeReviewForHead !== null) {
    if (!(x.allowTriadArbiterAttestation === true && codexFailedDueToQuota)) {
      if (codexCodeReviewForHead.has_unresolved_findings === true) return false;
      if (codexCodeReviewForHead.status !== 'completed') return false;
      if (typeof codexCodeReviewForHead.has_unresolved_findings !== 'boolean') return false;
    }
  }

  // SYS-043: security_review failure during active quota exhaustion may only be cleared via explicit
  // Triad enumeration (`security_review:<headSha>` in Agent C's clearedFindingIds) evaluated below.
  const codexSecurityFailedDueToQuota = (
    hasUsageLimitHit &&
    codexSecurityReviewForHead !== null &&
    codexSecurityReviewForHead.status === 'failed' &&
    Number.isFinite(latestLimitTs) &&
    Number.isFinite(codexSecurityReviewTs) &&
    latestLimitTs >= codexSecurityReviewTs
  );
  if (codexSecurityReviewForHead !== null) {
    if (!(x.allowTriadArbiterAttestation === true && codexSecurityFailedDueToQuota)) {
      if (codexSecurityReviewForHead.has_unresolved_findings === true) return false;
      if (codexSecurityReviewForHead.status !== 'completed') return false;
      if (typeof codexSecurityReviewForHead.has_unresolved_findings !== 'boolean') return false;
    }
  }

  // 4. Independent auditor reports (ZEPHYR_AUDIT_REPORT_V1), verdicts (ZEPHYR_AI_VERDICT_V3) & independentAuditFindings
  const exactHeadOwnerVerified = [];
  const exactHeadAnyVerified = [];
  const exactHeadAuditorClean = [];
  const exactHeadTriadArbiterVerified = [];
  const priorBlockingVerdicts = [];
  const priorBlockingAuditorReports = [];
  const seenAuditorReportIds = new Set();
  const seenArbiterVerdictIds = new Set();

  function getCommentKey(c, idx) {
    if (c && (typeof c.id === 'number' || (typeof c.id === 'string' && c.id.trim()))) {
      return `id:${String(c.id)}`;
    }
    return `idx:${idx}`;
  }

  function isValidAttestationType(attestationType, comment, x) {
    if (attestationType !== 'same_account_attestation' && attestationType !== 'authenticated_external') {
      return false;
    }
    // Same-account OWNER comments must honestly declare same_account_attestation (never spoof authenticated_external)
    if (isTrustedOwner(comment, x.ownerId) && attestationType !== 'same_account_attestation') {
      return false;
    }
    return true;
  }

  function isValidTriadAuditorReport(r, headSha, comment, x) {
    if (!r || typeof r !== 'object') return false;
    if (r.schema !== 'ZEPHYR_AUDIT_REPORT_V1') return false;
    if (typeof r.reportId !== 'string' || !r.reportId.trim()) return false;
    if (r.auditorIdentity !== 'zephyr-adversarial-auditor') return false;
    if (r.reviewedHeadSha !== headSha) return false;
    if (r.status !== 'clean') return false;
    if (!Array.isArray(r.findings) || r.findings.some(f => f && isBlockingFindingSeverity(f.severity))) return false;
    if (!isValidAttestationType(r.attestationType, comment, x)) return false;
    return true;
  }

  function isValidTriadArbiterVerdict(v, headSha, comment, x) {
    if (!v || typeof v !== 'object') return false;
    // SYS-042 / AUD-PR34-008: Exact protocolVersion '3.4', clearedFindingIds array, and optional auditorReviewedHeadSha alignment.
    if (v.protocolVersion !== '3.4') return false;
    if (!Array.isArray(v.clearedFindingIds) || v.clearedFindingIds.some(id => typeof id !== 'string' && typeof id !== 'number')) return false;
    if (v.auditorReviewedHeadSha !== undefined && v.auditorReviewedHeadSha !== headSha) return false;
    if (typeof v.verdictId !== 'string' || !v.verdictId.trim()) return false;
    if (v.reviewerIdentity !== 'zephyr-final-arbiter') return false;
    if (v.verdict !== 'VERIFIED') return false;
    if (v.reviewedHeadSha !== headSha) return false;
    if (!Array.isArray(v.findings) || v.findings.some(f => f && isBlockingFindingSeverity(f.severity))) return false;
    // Strict 3-role separation (no self-approval, no fabricated identities)
    const builder = typeof v.builderIdentity === 'string' ? v.builderIdentity.trim() : '';
    const auditor = typeof v.auditorIdentity === 'string' ? v.auditorIdentity.trim() : '';
    const arbiter = typeof v.reviewerIdentity === 'string' ? v.reviewerIdentity.trim() : '';
    if (builder !== 'zephyr-principal-builder' || auditor !== 'zephyr-adversarial-auditor' || arbiter !== 'zephyr-final-arbiter') {
      return false;
    }
    // Honest model provenance & attestation distinction (never allow false cross-provider or false external claims)
    const provider = typeof v.modelProvider === 'string' ? v.modelProvider.trim() : '';
    const family = typeof v.modelFamily === 'string' ? v.modelFamily.trim() : '';
    const level = v.independenceLevel;
    if (!provider || !family) return false;
    if (level !== 'cross_provider_verified' && level !== 'same_provider_isolated_context') return false;
    if (level === 'cross_provider_verified') {
      // SYS-010: cross_provider_verified strictly requires authenticated_external attestation.
      if (v.attestationType !== 'authenticated_external') return false;
      const builderProvider = typeof v.builderModelProvider === 'string' ? v.builderModelProvider.trim() : '';
      if (!builderProvider || builderProvider === provider) return false;
    }
    if (!isValidAttestationType(v.attestationType, comment, x)) return false;
    return true;
  }

  for (let idx = 0; idx < allComments.length; idx += 1) {
    const c = allComments[idx];
    if (!isTrustedAuditorComment(c, x)) continue;
    const body = typeof c.body === 'string' ? c.body : '';
    const auditMarkerCount = countStandaloneMarkers(body, '<!-- ZEPHYR_AUDIT_REPORT_V1 -->');
    const verdictMarkerCount = countStandaloneMarkers(body, '<!-- ZEPHYR_AI_VERDICT_V3 -->');
    if (auditMarkerCount === 0 && verdictMarkerCount === 0) continue;

    // Anti-stuffing / separation rule: fail closed on multi-marker comments or mixed markers
    if (auditMarkerCount > 1 || verdictMarkerCount > 1 || (auditMarkerCount > 0 && verdictMarkerCount > 0)) {
      return false;
    }
    // SYS-009: Edited audit/verdict comments fail closed immediately (immutable audit trail).
    if (isEditedComment(c)) {
      return false;
    }

    const commentKey = getCommentKey(c, idx);
    const ts = extractTimestamp(c);

    if (auditMarkerCount === 1) {
      const rawJson = extractMarkerJson(body, '<!-- ZEPHYR_AUDIT_REPORT_V1 -->');
      if (rawJson === null) return false; // Malformed audit report marker from trusted auditor/owner fails closed
      let r;
      try {
        r = JSON.parse(rawJson);
      } catch {
        return false; // Malformed audit report JSON fails closed
      }
      if (!r || typeof r !== 'object') return false;

      // Reject self-approval or fabricated auditor identity
      if (r.auditorIdentity === 'zephyr-principal-builder' || (typeof r.auditorIdentity === 'string' && r.auditorIdentity !== 'zephyr-adversarial-auditor')) {
        return false;
      }

      // Replay / duplicate reportId detection
      if (typeof r.reportId === 'string' && r.reportId.trim()) {
        const rid = r.reportId.trim();
        if (seenAuditorReportIds.has(rid)) return false;
        seenAuditorReportIds.add(rid);
      }

      const rHasBlocking = (
        r.status === 'findings_raised' ||
        (Array.isArray(r.findings) && r.findings.some(f => f && isBlockingFindingSeverity(f.severity)))
      );

      if (!Number.isInteger(r.prNumber) || r.prNumber <= 0) {
        if (rHasBlocking) return false;
        continue;
      }
      if (r.prNumber !== x.prNumber) continue;

      if (r.reviewedHeadSha === x.headSha) {
        if (rHasBlocking || r.status !== 'clean' || !Array.isArray(r.findings)) {
          return false; // Any non-clean or blocking Agent B report on exact headSha fails closed immediately
        }
        if (isPinnedAuditor(c, x) && Number.isFinite(ts) && isValidTriadAuditorReport(r, x.headSha, c, x)) {
          exactHeadAuditorClean.push({ r, ts, commentKey });
        }
      } else if (rHasBlocking) {
        priorBlockingAuditorReports.push({ r, ts, commentKey });
      }
      continue;
    }

    // ZEPHYR_AI_VERDICT_V3 handling
    const rawJson = extractMarkerJson(body, '<!-- ZEPHYR_AI_VERDICT_V3 -->');
    if (rawJson === null) return false; // Malformed verdict marker from trusted auditor/owner fails closed

    let v;
    try {
      v = JSON.parse(rawJson);
    } catch {
      return false; // Malformed verdict JSON fails closed
    }
    if (!v || typeof v !== 'object') return false;

    // Reject self-approval (builder posing as reviewer)
    if (v.reviewerIdentity === 'zephyr-principal-builder' || (v.builderIdentity && v.reviewerIdentity === v.builderIdentity)) {
      return false;
    }

    // Replay / duplicate verdictId detection
    if (typeof v.verdictId === 'string' && v.verdictId.trim()) {
      const vid = v.verdictId.trim();
      if (seenArbiterVerdictIds.has(vid)) return false;
      seenArbiterVerdictIds.add(vid);
    }

    // Reject if prNumber is missing/null/non-integer and verdict is blocking
    if (!Number.isInteger(v.prNumber) || v.prNumber <= 0) {
      if (hasBlockingVerdict(v)) return false;
      continue;
    }
    if (v.prNumber !== x.prNumber) continue;

    if (v.reviewedHeadSha === x.headSha) {
      if (v.verdict === 'CHANGES_REQUIRED' || !Array.isArray(v.findings) || v.findings.some(f => f && isBlockingFindingSeverity(f.severity))) {
        return false;
      }
      if (v.verdict === 'VERIFIED' && v.reviewerIdentity === 'chatgpt-principal-auditor') {
        if (isPinnedAuditor(c, x)) {
          exactHeadAnyVerified.push({ v, ts, commentKey });
        }
        if (isTrustedOwner(c, x.ownerId)) {
          exactHeadOwnerVerified.push({ v, ts, commentKey });
        }
      } else if (v.verdict === 'VERIFIED' && v.reviewerIdentity === 'zephyr-final-arbiter') {
        if (isPinnedAuditor(c, x) && Number.isFinite(ts) && isValidTriadArbiterVerdict(v, x.headSha, c, x)) {
          exactHeadTriadArbiterVerified.push({ v, ts, commentKey });
        }
      }
    } else if (hasBlockingVerdict(v)) {
      priorBlockingVerdicts.push({ v, ts, commentKey });
    }
  }

  // Dual-artifact requirement (HD-2026-12-24-04): BOTH Agent B's separate exact-head ZEPHYR_AUDIT_REPORT_V1
  // AND Agent C's separate exact-head ZEPHYR_AI_VERDICT_V3 must exist in distinct PR comments.
  // Agent C's embedded claims about Agent B NEVER substitute for Agent B's original report.
  const hasDistinctDualAuditorPair = exactHeadAuditorClean.some(aud =>
    exactHeadTriadArbiterVerified.some(arb => arb.commentKey !== aud.commentKey)
  );

  // If Agent B raised blocking findings on a prior SHA, BOTH Agent B and Agent C must have strictly newer
  // exact-head clean/verified reports (reverification after remediation).
  let priorAuditorReportsClearedByTriad = true;
  if (priorBlockingAuditorReports.length > 0) {
    const maxAudTs = exactHeadAuditorClean.length > 0
      ? Math.max(...exactHeadAuditorClean.map(e => (Number.isFinite(e.ts) ? e.ts : -Infinity)))
      : -Infinity;
    const maxArbTs = exactHeadTriadArbiterVerified.length > 0
      ? Math.max(...exactHeadTriadArbiterVerified.map(e => (Number.isFinite(e.ts) ? e.ts : -Infinity)))
      : -Infinity;
    for (const pbr of priorBlockingAuditorReports) {
      if (!Number.isFinite(pbr.ts) || maxAudTs <= pbr.ts || maxArbTs <= pbr.ts) {
        priorAuditorReportsClearedByTriad = false;
      }
    }
  }

  // 3b. Codex Usage-Limit Exhaustion Check (Fail Closed unless strictly newer clean completion metadata on headSha,
  // OR explicitly authorized HD-2026-12-24-04 dual-artifact Triad verification on exact headSha)
  const triadFailoverAuthorized = (
    x.allowTriadArbiterAttestation === true &&
    x.auditorQuotaExhausted !== true &&
    x.arbiterQuotaExhausted !== true &&
    hasDistinctDualAuditorPair &&
    priorAuditorReportsClearedByTriad
  );

  const triadClearanceTs = triadFailoverAuthorized
    ? Math.min(
        Math.max(...exactHeadAuditorClean.map(e => (Number.isFinite(e.ts) ? e.ts : -Infinity))),
        Math.max(...exactHeadTriadArbiterVerified.map(e => (Number.isFinite(e.ts) ? e.ts : -Infinity)))
      )
    : -Infinity;

  // SYS-043: Quota-period Codex security_review failure requires explicit enumeration in clearedFindingIds.
  if (codexSecurityFailedDueToQuota) {
    const secKey = `security_review:${x.headSha}`;
    const secEnumerated = (
      triadFailoverAuthorized &&
      exactHeadTriadArbiterVerified.some(entry =>
        entry.v.clearedFindingIds.map(String).includes(secKey)
      )
    );
    if (!secEnumerated) {
      return false;
    }
  }

  if (priorBlockingAuditorReports.length > 0 && !triadFailoverAuthorized) {
    // Unresolved prior Agent B blocking report cannot be cleared by older or untimestamped Codex review
    const cleanCodexReady = (
      codexCodeReviewForHead !== null &&
      codexCodeReviewForHead.status === 'completed' &&
      codexCodeReviewForHead.has_unresolved_findings === false &&
      codexCodeReviewForHead.has_any_findings === false &&
      Number.isFinite(codexCodeReviewTs)
    );
    if (!cleanCodexReady) return false;
    for (const pbr of priorBlockingAuditorReports) {
      if (!Number.isFinite(pbr.ts) || codexCodeReviewTs <= pbr.ts) {
        return false;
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

    const clearedByCodex = Number.isFinite(latestLimitTs) && Number.isFinite(cleanStateTs) && cleanStateTs > latestLimitTs;
    const clearedByTriad = Number.isFinite(latestLimitTs) && Number.isFinite(triadClearanceTs) && triadClearanceTs > latestLimitTs;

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
      triadClearanceTs,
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
      const quotaActiveForReview = (
        hasUsageLimitHit &&
        (
          (Number.isFinite(latestLimitTs) && latestLimitTs >= pr.rTs) ||
          (codexFailedDueToQuota && Number.isFinite(codexCodeReviewTs) && codexCodeReviewTs >= pr.rTs)
        )
      );
      const clearedByTriadAfterLimit = (
        quotaActiveForReview &&
        triadFailoverAuthorized &&
        exactHeadAuditorClean.some(entry => Number.isFinite(entry.ts) && entry.ts > pr.rTs) &&
        exactHeadTriadArbiterVerified.some(entry => Number.isFinite(entry.ts) && entry.ts > pr.rTs)
      );
      if (!clearedByNewerCodex && !clearedByTriadAfterLimit) return false;
    } else {
      const approvedTs = pr.userId !== undefined ? humanApprovedByUserId.get(pr.userId) : undefined;
      const clearedBySameReviewer = Number.isFinite(approvedTs) && approvedTs > pr.rTs;
      const clearedByPinnedVerdict = exactHeadAnyVerified.some(entry => Number.isFinite(entry.ts) && entry.ts > pr.rTs);
      const clearedByTriad = triadFailoverAuthorized && Number.isFinite(triadClearanceTs) && triadClearanceTs > pr.rTs;
      if (!clearedBySameReviewer && !clearedByPinnedVerdict && !clearedByTriad) return false;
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
      // OR when Codex is quota-exhausted (temporally bound per SYS-012) and HD-2026-12-24-04 is authorized,
      // require exact-head dual-artifact Triad verification where Agent C explicitly enumerates String(rc.id) in clearedFindingIds.
      const clearedByNewerCodex = (
        codexCodeReviewForHead !== null &&
        codexCodeReviewForHead.status === 'completed' &&
        codexCodeReviewForHead.has_unresolved_findings === false &&
        codexCodeReviewForHead.has_any_findings === false &&
        Number.isFinite(codexCodeReviewTs) &&
        codexCodeReviewTs > rcTs
      );
      const quotaActiveForInline = (
        hasUsageLimitHit &&
        (
          (Number.isFinite(latestLimitTs) && latestLimitTs >= rcTs) ||
          (codexFailedDueToQuota && Number.isFinite(codexCodeReviewTs) && codexCodeReviewTs >= rcTs)
        )
      );
      const rcIdStr = rc.id !== undefined && rc.id !== null ? String(rc.id) : null;
      const clearedByTriadEnumerated = (
        quotaActiveForInline &&
        triadFailoverAuthorized &&
        rcIdStr !== null &&
        exactHeadAuditorClean.some(entry => Number.isFinite(entry.ts) && entry.ts > rcTs) &&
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
      const clearedByTriad = triadFailoverAuthorized && Number.isFinite(triadClearanceTs) && triadClearanceTs > rcTs;
      if (!clearedByNewerAuditorVerdict && !clearedByTriad) {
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

function stepFenceState(line, state) {
  const m = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if (!m) return false;
  const tok = m[1];
  const rest = m[2];
  if (!state.inFence) {
    // CommonMark §4.5: backtick fence info strings MUST NOT contain backticks.
    // Inline code spans like ```note``` at line start do NOT open a fenced code block.
    if (tok[0] === '`' && rest.includes('`')) return false;
    state.inFence = true;
    state.fenceChar = tok[0];
    state.fenceLen = tok.length;
    return true;
  }
  if (tok[0] === state.fenceChar && tok.length >= state.fenceLen && rest.trim() === '') {
    state.inFence = false;
    state.fenceChar = null;
    state.fenceLen = 0;
    return true;
  }
  return false;
}

function countStandaloneMarkers(body, marker) {
  if (typeof body !== 'string' || !body) return 0;
  const lines = body.split(/\r?\n/);
  const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startRe = new RegExp(`^[ \\t]*(?:<!-- ZEPHYR_(?:AUDIT_REPORT_V1|AI_VERDICT_V3) -->)`);
  const globalRe = new RegExp(escaped, 'g');
  let count = 0;
  const state = { inFence: false, fenceChar: null, fenceLen: 0 };
  for (const line of lines) {
    if (stepFenceState(line, state)) continue;
    if (state.inFence) continue;
    if (startRe.test(line)) {
      const matches = line.match(globalRe);
      if (matches) count += matches.length;
    }
  }
  return count;
}

function extractMarkerJson(body, marker) {
  if (typeof body !== 'string' || !body) return null;
  const lines = body.split(/\r?\n/);
  const state = { inFence: false, fenceChar: null, fenceLen: 0 };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (stepFenceState(line, state)) continue;
    if (state.inFence) continue;
    if (line.trim() !== marker) continue;
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === '') j += 1;
    if (j >= lines.length || !/^[ \t]*```json[ \t]*$/i.test(lines[j])) return null;
    const jsonLines = [];
    let k = j + 1;
    let closed = false;
    while (k < lines.length) {
      if (/^ {0,3}```[ \t]*$/.test(lines[k])) {
        closed = true;
        break;
      }
      jsonLines.push(lines[k]);
      k += 1;
    }
    return closed ? jsonLines.join('\n') : null;
  }
  return null;
}

gate.TRUSTED_BOT_LOGINS = TRUSTED_BOT_LOGINS;
gate.isTrustedBot = isTrustedBot;
gate.isTrustedOwner = isTrustedOwner;
gate.isTrustedAuditorComment = isTrustedAuditorComment;
gate.isPinnedAuditor = isPinnedAuditor;
gate.isEditedComment = isEditedComment;
gate.isBlockingFindingSeverity = isBlockingFindingSeverity;
gate.countStandaloneMarkers = countStandaloneMarkers;
gate.extractMarkerJson = extractMarkerJson;

module.exports = gate;

if (require.main === module) {
  try {
    if (!gate(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
