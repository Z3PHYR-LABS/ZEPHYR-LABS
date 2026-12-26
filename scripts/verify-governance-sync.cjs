'use strict';

/**
 * ZEPHYR LABS — Governance, Workflow & Intelligence Consistency Checker (HD-2026-12-25-06, HD-2026-12-26-02)
 *
 * Verifies:
 * 1. Combined AGENTS.md + GEMINI.md size stays strictly < 16 KB (16384 bytes).
 * 2. Zero obsolete mandatory `@codex review` or Codex-only merge directives in
 *    AGENTS.md, GEMINI.md, docs/engineering/AGENTS_TRIAD.md, and SKILL.md.
 * 3. HD-2026-12-25-06 and HD-2026-12-26-02 are referenced in all 4 governance files,
 *    and docs/engineering/AUDIT_PROGRAM_REGISTER.json exists with valid HD-2026-12-26-02 schema.
 * 4. scripts/orchestrator.cjs REQUIRED_CI_CHECKS includes all 8 required checks
 *    (core, accounting, browser, unit, monitor, windows (foundry/dimension/reality)).
 * 5. Workflows: legacy creative-tools.yml retired, zephyr-review-gate.yml exists and
 *    checks out default_branch only, all actions/* uses are pinned to 40-char commit SHAs,
 *    and no duplicate job names exist across workflows.
 * 6. docs/intelligence/INDEX.json cards all exist on disk and cite >= 3 primary sources.
 */

const fs = require('node:fs');
const path = require('node:path');
const orch = require('./orchestrator.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const MAX_COMBINED_BYTES = 16384;
const EXPECTED_REQUIRED_CHECKS = [
  'core',
  'accounting',
  'browser',
  'unit',
  'monitor',
  'windows (foundry)',
  'windows (dimension)',
  'windows (reality)'
];
const GOVERNANCE_FILES = [
  'AGENTS.md',
  'GEMINI.md',
  'docs/engineering/AGENTS_TRIAD.md',
  '.agents/skills/zephyr-engineering/SKILL.md'
];
const SHA40_RE = /^[a-f0-9]{40}$/;

function hasUnnegatedMandatoryCodexDirective(text) {
  const lines = String(text || '').split('\n');
  for (const line of lines) {
    if (/(request|post|invoke|require|trigger)\s+`?@codex review`?/i.test(line) && !/(do\s+not|never|avoid|no\s+longer|superseded|optional)/i.test(line)) {
      return `Found obsolete mandatory @codex review directive: ${line.trim().slice(0, 140)}`;
    }
    if (/codex-review-state:v1.*must\s+pass|must\s+pass.*codex-review-state:v1/i.test(line) && !/(optional|when\s+available|path\s+a)/i.test(line)) {
      return `Found obsolete Codex-only merge directive: ${line.trim().slice(0, 140)}`;
    }
  }
  return null;
}

function validateGovernanceSync(repoRoot = REPO_ROOT) {
  const errors = [];

  // 1. Combined AGENTS.md + GEMINI.md < 16 KB
  const agentsPath = path.join(repoRoot, 'AGENTS.md');
  const geminiPath = path.join(repoRoot, 'GEMINI.md');
  const agentsText = fs.existsSync(agentsPath) ? fs.readFileSync(agentsPath, 'utf8') : '';
  const geminiText = fs.existsSync(geminiPath) ? fs.readFileSync(geminiPath, 'utf8') : '';
  const combinedBytes = Buffer.byteLength(agentsText, 'utf8') + Buffer.byteLength(geminiText, 'utf8');
  if (!agentsText || !geminiText) {
    errors.push('AGENTS.md or GEMINI.md is missing.');
  } else if (combinedBytes >= MAX_COMBINED_BYTES) {
    errors.push(`Combined AGENTS.md + GEMINI.md (${combinedBytes} bytes) must be strictly < ${MAX_COMBINED_BYTES} bytes.`);
  }

  // 2 & 3. Zero obsolete Codex-only directives + HD-2026-12-25-06 & HD-2026-12-26-02 references
  for (const rel of GOVERNANCE_FILES) {
    const full = path.join(repoRoot, rel);
    if (!fs.existsSync(full)) {
      errors.push(`Missing governance file: ${rel}`);
      continue;
    }
    const content = fs.readFileSync(full, 'utf8');
    if (!content.includes('HD-2026-12-25-06')) {
      errors.push(`${rel} does not reference HD-2026-12-25-06.`);
    }
    if (!content.includes('HD-2026-12-26-02')) {
      errors.push(`${rel} does not reference HD-2026-12-26-02.`);
    }
    const obsolete = hasUnnegatedMandatoryCodexDirective(content);
    if (obsolete) {
      errors.push(`${rel}: ${obsolete}`);
    }
  }

  // 3b. HD-2026-12-26-02 durable audit program register validation
  const auditRegPath = path.join(repoRoot, 'docs', 'engineering', 'AUDIT_PROGRAM_REGISTER.json');
  if (!fs.existsSync(auditRegPath)) {
    errors.push('Missing docs/engineering/AUDIT_PROGRAM_REGISTER.json (required by HD-2026-12-26-02).');
  } else {
    try {
      const reg = JSON.parse(fs.readFileSync(auditRegPath, 'utf8'));
      if (!reg || typeof reg !== 'object' || reg.programId !== 'HD-2026-12-26-02') {
        errors.push('docs/engineering/AUDIT_PROGRAM_REGISTER.json must declare programId "HD-2026-12-26-02".');
      }
      if (typeof reg.active !== 'boolean') {
        errors.push('docs/engineering/AUDIT_PROGRAM_REGISTER.json must declare boolean active.');
      }
      if (!SHA40_RE.test(String(reg.baselineSha || ''))) {
        errors.push('docs/engineering/AUDIT_PROGRAM_REGISTER.json must declare 40-char baselineSha.');
      }
      if (!Number.isInteger(reg.requiredConsecutiveCleanRounds) || reg.requiredConsecutiveCleanRounds < 3) {
        errors.push('docs/engineering/AUDIT_PROGRAM_REGISTER.json must require >= 3 consecutive clean rounds.');
      }
      if (!reg.appleSiliconRecovery || typeof reg.appleSiliconRecovery !== 'object') {
        errors.push('docs/engineering/AUDIT_PROGRAM_REGISTER.json must declare appleSiliconRecovery object.');
      }
    } catch (err) {
      errors.push(`Failed to parse docs/engineering/AUDIT_PROGRAM_REGISTER.json: ${err.message}`);
    }
  }

  // 4. REQUIRED_CI_CHECKS completeness
  for (const checkName of EXPECTED_REQUIRED_CHECKS) {
    if (!orch.REQUIRED_CI_CHECKS.includes(checkName)) {
      errors.push(`scripts/orchestrator.cjs REQUIRED_CI_CHECKS missing "${checkName}".`);
    }
  }

  // 5. Workflow consolidation, SHA pinning, trusted review gate
  const wfDir = path.join(repoRoot, '.github', 'workflows');
  if (!fs.existsSync(wfDir)) {
    errors.push('Missing .github/workflows directory.');
  } else {
    const files = fs.readdirSync(wfDir).filter(f => f.endsWith('.yml') || f.endsWith('.yaml')).sort();
    if (files.includes('creative-tools.yml')) {
      errors.push('Legacy .github/workflows/creative-tools.yml must be retired.');
    }
    if (!files.includes('zephyr-review-gate.yml')) {
      errors.push('Missing .github/workflows/zephyr-review-gate.yml.');
    } else {
      const gateWf = fs.readFileSync(path.join(wfDir, 'zephyr-review-gate.yml'), 'utf8');
      if (!gateWf.includes('ref: ${{ github.event.repository.default_branch }}')) {
        errors.push('zephyr-review-gate.yml must explicitly check out github.event.repository.default_branch.');
      }
      if (/github\.event\.pull_request\.head\.sha|refs\/pull\//i.test(gateWf)) {
        errors.push('zephyr-review-gate.yml must never check out or ref untrusted PR head code.');
      }
      if (!/pull_request_review_comment\s*:/m.test(gateWf)) {
        errors.push('zephyr-review-gate.yml must trigger on pull_request_review_comment events.');
      }
      if (!gateWf.includes('converted_to_draft')) {
        errors.push('zephyr-review-gate.yml must include converted_to_draft in pull_request_target.types.');
      }
      if (!/issues:\s*read/m.test(gateWf)) {
        errors.push('zephyr-review-gate.yml must declare permissions.issues: read.');
      }
      if (!gateWf.includes("'--limit', '100'")) {
        errors.push('zephyr-review-gate.yml must pass --limit 100 to gh pr list.');
      }
      if (!/group:\s*zephyr-review-gate-eval\s*$/m.test(gateWf) || /concurrency:[\s\S]{0,120}workflow_run/m.test(gateWf)) {
        errors.push('zephyr-review-gate.yml must use unified concurrency group zephyr-review-gate-eval without splitting workflow_run.');
      }
    }

    const seenJobNames = new Map();
    for (const file of files) {
      const content = fs.readFileSync(path.join(wfDir, file), 'utf8');
      const lines = content.split('\n');
      let inJobs = false;
      for (const line of lines) {
        const usesMatch = line.match(/uses:\s*["']?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([^"'\s#]+)["']?/);
        if (usesMatch) {
          const [, action, ref] = usesMatch;
          if (!SHA40_RE.test(ref)) {
            errors.push(`.github/workflows/${file}: action ${action}@${ref} must be pinned to a 40-char commit SHA.`);
          }
        }
        if (/^jobs:\s*$/.test(line)) {
          inJobs = true;
          continue;
        }
        if (inJobs) {
          if (/^[A-Za-z]/.test(line)) {
            inJobs = false;
            continue;
          }
          const jobMatch = line.match(/^  ([A-Za-z0-9_-]+):\s*$/);
          if (jobMatch) {
            const jobName = jobMatch[1];
            if (seenJobNames.has(jobName)) {
              errors.push(`Duplicate workflow job name "${jobName}" in ${seenJobNames.get(jobName)} and ${file}.`);
            } else {
              seenJobNames.set(jobName, file);
            }
          }
        }
      }
    }
  }

  // 6. Intelligence index hygiene (>= 3 primary sources & existing card file)
  const indexPath = path.join(repoRoot, 'docs', 'intelligence', 'INDEX.json');
  if (!fs.existsSync(indexPath)) {
    errors.push('Missing docs/intelligence/INDEX.json.');
  } else {
    let idx;
    try {
      idx = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    } catch (err) {
      errors.push(`Failed to parse docs/intelligence/INDEX.json: ${err.message}`);
      idx = null;
    }
    if (idx && !Array.isArray(idx.cards)) {
      errors.push('docs/intelligence/INDEX.json must contain a cards array.');
    } else if (idx) {
      for (const card of idx.cards) {
        const srcCount = Array.isArray(card.sources) ? card.sources.length : 0;
        if (srcCount < 3) {
          errors.push(`docs/intelligence/INDEX.json ${card.id} has ${srcCount} sources (requires >= 3).`);
        }
        if (!card.path || !fs.existsSync(path.join(repoRoot, card.path))) {
          errors.push(`docs/intelligence/INDEX.json ${card.id} references missing file: ${card.path}`);
        }
      }
    }
  }

  return { ok: errors.length === 0, combinedBytes, errors };
}

module.exports = {
  validateGovernanceSync,
  hasUnnegatedMandatoryCodexDirective,
  EXPECTED_REQUIRED_CHECKS,
  MAX_COMBINED_BYTES
};

if (require.main === module) {
  const result = validateGovernanceSync(REPO_ROOT);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    process.exitCode = 1;
  }
}
