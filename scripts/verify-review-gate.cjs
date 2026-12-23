'use strict';
// Fail closed. Input must be collected from authenticated GitHub API by trusted CI/builder, not PR files or unverified ledger entries.

const fs = require('node:fs');

function gate(x) {
  if (!x || typeof x !== 'object') return false;

  // 1. Strict SHA and CI validation
  if (!/^[a-f0-9]{40}$/.test(x.headSha) || x.ciPassed !== true) {
    return false;
  }

  const allComments = Array.isArray(x.comments) ? x.comments : [];
  const allReviews = Array.isArray(x.reviews) ? x.reviews : [];
  const allInlineComments = Array.isArray(x.reviewComments) ? x.reviewComments : [];

  // 2. Reject immediately if Codex usage limits were hit
  const hasUsageLimitHit = allComments.some(c => 
    (c.user?.login?.includes('codex') || c.author?.login?.includes('codex')) &&
    typeof c.body === 'string' &&
    /You have reached your Codex usage limits/i.test(c.body)
  );
  if (hasUsageLimitHit) {
    return false;
  }

  // 3. Inspect independent ChatGPT auditor verdicts (ZEPHYR_AI_VERDICT_V3)
  const ownerComments = allComments.filter(c =>
    (c.authorAssociation === 'OWNER' || c.authorAssociation === 'COLLABORATOR') &&
    typeof c.body === 'string'
  );
  const verdicts = ownerComments.flatMap(c => {
    const m = c.body.match(/<!-- ZEPHYR_AI_VERDICT_V3 -->\s*```json\s*([\s\S]*?)```/);
    try {
      return m ? [JSON.parse(m[1])] : [];
    } catch {
      return [];
    }
  }).filter(v => v.reviewedHeadSha === x.headSha && v.prNumber === x.prNumber);

  // If any ChatGPT audit flags CHANGES_REQUIRED or BLOCKER/MAJOR/P0/P1 findings, fail immediately
  if (verdicts.some(v => v.verdict === 'CHANGES_REQUIRED' || v.findings?.some(f => ['BLOCKER', 'MAJOR', 'P0', 'P1'].includes(f.severity)))) {
    return false;
  }

  // 4. Authenticated Codex Review Verification (Exact Head SHA + Zero Unresolved Findings)
  // Parse codex-review-state:v1 from issue comments
  let codexReviewState = null;
  for (const c of allComments) {
    const login = c.user?.login || c.author?.login || '';
    if (!login.includes('codex')) continue;
    const m = typeof c.body === 'string' && c.body.match(/<!-- codex-review-state:v1\s*(\{[\s\S]*?\})\s*-->/);
    if (m) {
      try {
        const parsed = JSON.parse(m[1]);
        if (parsed.code_review?.commit_sha === x.headSha) {
          codexReviewState = parsed.code_review;
        }
      } catch {}
    }
  }

  // Check inline review comments on headSha for P0/P1 findings
  const unresolvedP0P1Inline = allInlineComments.some(rc => {
    const login = rc.user?.login || rc.author?.login || '';
    if (!login.includes('codex')) return false;
    const body = typeof rc.body === 'string' ? rc.body : '';
    const isP0P1 = /!\[P[01]\s+Badge\]/i.test(body) || /\b(P0|P1)\b/i.test(body);
    return isP0P1;
  });

  // If there are unresolved inline P0/P1 findings, fail closed
  if (unresolvedP0P1Inline) {
    return false;
  }

  // If Codex review state metadata exists for headSha:
  // Must be completed, AND has_unresolved_findings must be false!
  const botReviewSuccess = codexReviewState !== null &&
    codexReviewState.status === 'completed' &&
    codexReviewState.has_unresolved_findings === false;

  // Also check reviews array if present
  const botReviewObj = allReviews.find(r => 
    (r.commitSha === x.headSha || r.commit?.oid === x.headSha || r.commit_id === x.headSha) &&
    (r.login?.includes('codex') || r.user?.login?.includes('codex') || r.author?.login?.includes('codex'))
  );
  if (botReviewObj) {
    if (botReviewObj.state === 'CHANGES_REQUIRED') return false;
  }

  if (botReviewSuccess && !unresolvedP0P1Inline) {
    return true;
  }

  // 5. Explicit Owner/Principal Auditor Attestation on exact headSha
  if (x.allowSameAccountAttestation === true && verdicts.some(v => v.verdict === 'VERIFIED' && Array.isArray(v.findings) && !v.findings.some(f => ['BLOCKER', 'MAJOR', 'P0', 'P1'].includes(f.severity)))) {
    return true;
  }

  // 6. 3-Hour Review Unavailable Fallback for Previews only
  return x.preview === true &&
    x.allApplicableChecksPassed === true &&
    x.noKnownBlockers === true &&
    x.reviewUnavailableHours >= 3 &&
    (x.pendingExternalAudits || []).some(a => a.headSha === x.headSha && a.prNumber === x.prNumber && a.reason);
}

module.exports = gate;

if (require.main === module) {
  try {
    if (!gate(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
