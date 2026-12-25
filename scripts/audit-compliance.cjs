'use strict';

/**
 * Zephyr Labs — Compliance, License, Integrity, SBOM & Notices Audit Gate (SYS-018)
 *
 * Scans ALL lockfiles (package-lock.json, desktop/package-lock.json, and
 * motionscope/package-lock.json when present) covering BOTH runtime (dev:false)
 * and build-time (dev:true) dependencies.
 *
 * Policy:
 * - Runtime / bundled allowlist (strictly unchanged):
 *   MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, CC0-1.0, zlib (Zlib)
 * - Copyleft / restricted licenses strictly BLOCKED everywhere (dev & runtime):
 *   GPL*, AGPL*, SSPL*, CC-BY-NC*, LGPL*
 * - Unbundled build-time-only (dev:true) electron-builder transitives with
 *   non-allowlisted permissive licenses (0BSD, BlueOak-1.0.0, Python-2.0, WTFPL)
 *   are transparently tracked and waivered per HD-2026-12-25-06 §9 rather than
 *   silently treated as MIT or expanding the runtime allowlist.
 * - Verifies root LICENSE (MIT), THIRD_PARTY_NOTICES.md, and SBOM.spdx.json (SPDX 2.3).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validateAccounting } = require('./verify-progress-accounting.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const LOCKFILES = ['package-lock.json', 'desktop/package-lock.json', 'motionscope/package-lock.json'];
const PRODUCTS = ['foundry', 'dimension', 'reality', 'motionscope'];

// Strict runtime/bundled allowlist (never silently expanded)
const RUNTIME_ALLOWLIST = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'CC0-1.0',
  'Zlib',
  'zlib'
]);

// Explicit build-time-only (dev: true, unbundled) waivers per HD-2026-12-25-06 §9
const BUILD_ONLY_DEV_WAIVERS = {
  '0BSD': {
    decisionRef: 'HD-2026-12-25-06 §9',
    rationale: 'Permissive zero-clause BSD license on unbundled build-time tooling transitive (electron-builder).'
  },
  'BlueOak-1.0.0': {
    decisionRef: 'HD-2026-12-25-06 §9',
    rationale: 'Permissive Blue Oak Model License on unbundled build-time tooling transitives (electron-builder/tar/minipass/sax/etc.).'
  },
  'Python-2.0': {
    decisionRef: 'HD-2026-12-25-06 §9',
    rationale: 'Permissive Python Software Foundation license on unbundled build-time tooling transitive (argparse via electron-builder).'
  },
  WTFPL: {
    decisionRef: 'HD-2026-12-25-06 §9',
    rationale: 'Permissive public-domain-equivalent license on unbundled build-time tooling transitive (truncate-utf8-bytes via electron-builder); revisit if ever bundled.'
  }
};

function isForbiddenLicenseId(id) {
  const norm = String(id || '').trim().toUpperCase();
  if (!norm) return true;
  if (/(^|[^A-Z])(A?GPL|LGPL|SSPL)([^A-Z]|$)/.test(norm)) return true;
  if (norm.includes('CC-BY-NC')) return true;
  return false;
}

/**
 * Recursive-descent SPDX license expression parser (eval-free).
 * Supports parentheses, OR, AND, WITH (exception), and SPDX identifiers.
 */
function tokenizeSpdx(expr) {
  const s = String(expr || '').trim();
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) {
      i += 1;
      continue;
    }
    if (s[i] === '(' || s[i] === ')') {
      tokens.push({ type: s[i], value: s[i] });
      i += 1;
      continue;
    }
    let j = i;
    while (j < s.length && !/[\s()]/.test(s[j])) j += 1;
    const word = s.slice(i, j);
    if (word === 'OR' || word === 'AND' || word === 'WITH') {
      tokens.push({ type: word, value: word });
    } else {
      tokens.push({ type: 'ID', value: word });
    }
    i = j;
  }
  return tokens;
}

function parseSpdxExpression(expr) {
  const tokens = tokenizeSpdx(expr);
  if (tokens.length === 0) {
    throw new Error('Empty SPDX license expression');
  }
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseOr() {
    let left = parseAnd();
    while (peek() && peek().type === 'OR') {
      consume();
      const right = parseAnd();
      left = { type: 'OR', left, right };
    }
    return left;
  }

  function parseAnd() {
    let left = parsePrimary();
    while (peek() && peek().type === 'AND') {
      consume();
      const right = parsePrimary();
      left = { type: 'AND', left, right };
    }
    return left;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error(`Unexpected end of SPDX expression: "${expr}"`);
    if (tok.type === '(') {
      consume();
      const inner = parseOr();
      if (!peek() || peek().type !== ')') {
        throw new Error(`Unclosed "(" in SPDX expression: "${expr}"`);
      }
      consume();
      return inner;
    }
    if (tok.type === 'ID') {
      consume();
      if (peek() && peek().type === 'WITH') {
        consume();
        const exc = consume();
        if (!exc || exc.type !== 'ID') {
          throw new Error(`Expected exception identifier after WITH in SPDX expression: "${expr}"`);
        }
        return { type: 'LICENSE', id: tok.value, exception: exc.value };
      }
      return { type: 'LICENSE', id: tok.value, exception: null };
    }
    throw new Error(`Unexpected token "${tok.value}" in SPDX expression: "${expr}"`);
  }

  const ast = parseOr();
  if (pos !== tokens.length) {
    throw new Error(`Unexpected trailing token "${tokens[pos].value}" in SPDX expression: "${expr}"`);
  }
  return ast;
}

function evaluateSpdxForPolicy(expr, { isDev = false, allowBuildWaiver = false } = {}) {
  let ast;
  try {
    ast = parseSpdxExpression(expr);
  } catch (err) {
    return { ok: false, tier: 'invalid', selected: [], reason: err.message };
  }

  function evalNode(node) {
    if (node.type === 'LICENSE') {
      const id = node.id;
      if (isForbiddenLicenseId(id)) {
        return { ok: false, tier: 'forbidden', selected: [id], reason: `Forbidden copyleft/restricted license: ${id}` };
      }
      if (RUNTIME_ALLOWLIST.has(id)) {
        return { ok: true, tier: 'runtime-allowlist', selected: [id], reason: null };
      }
      if (isDev && allowBuildWaiver && Object.hasOwn(BUILD_ONLY_DEV_WAIVERS, id)) {
        return { ok: true, tier: 'build-dev-waiver', selected: [id], reason: null };
      }
      return {
        ok: false,
        tier: 'unapproved',
        selected: [id],
        reason: isDev
          ? `Non-allowlisted license in devDependency: ${id}`
          : `Non-allowlisted license in runtime/bundled dependency: ${id}`
      };
    }
    if (node.type === 'AND') {
      const l = evalNode(node.left);
      const r = evalNode(node.right);
      if (!l.ok) return l;
      if (!r.ok) return r;
      const tier = l.tier === 'build-dev-waiver' || r.tier === 'build-dev-waiver' ? 'build-dev-waiver' : 'runtime-allowlist';
      return { ok: true, tier, selected: [...l.selected, ...r.selected], reason: null };
    }
    if (node.type === 'OR') {
      const l = evalNode(node.left);
      const r = evalNode(node.right);
      // Prefer runtime-allowlist branch if either branch satisfies it
      if (l.ok && l.tier === 'runtime-allowlist') return l;
      if (r.ok && r.tier === 'runtime-allowlist') return r;
      if (l.ok) return l;
      if (r.ok) return r;
      return {
        ok: false,
        tier: l.tier === 'forbidden' || r.tier === 'forbidden' ? 'forbidden' : 'unapproved',
        selected: [...l.selected, ...r.selected],
        reason: `${l.reason}; ${r.reason}`
      };
    }
    return { ok: false, tier: 'invalid', selected: [], reason: `Unknown SPDX AST node: ${node.type}` };
  }

  return evalNode(ast);
}

function integrityToSpdxChecksum(integrity) {
  if (typeof integrity !== 'string' || !integrity.trim()) return null;
  const first = integrity.trim().split(/\s+/)[0];
  const m = first.match(/^(sha512|sha256|sha1)-([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const hex = Buffer.from(m[2], 'base64').toString('hex');
  return { algorithm: m[1].toUpperCase(), checksumValue: hex };
}

function extractPkgNameFromLockKey(lockKey) {
  const parts = String(lockKey || '').split('node_modules/');
  return parts[parts.length - 1] || lockKey;
}

function spdxIdSafe(raw) {
  return 'SPDXRef-' + String(raw).replace(/[^A-Za-z0-9.-]/g, '-');
}

function buildPurl(name, version) {
  if (!name || !version) return null;
  const encoded = name.startsWith('@')
    ? '@' + name.slice(1).split('/').map(encodeURIComponent).join('/')
    : encodeURIComponent(name);
  return `pkg:npm/${encoded}@${encodeURIComponent(version)}`;
}

function collectLockfileInventory(repoDir) {
  const records = [];
  const errors = [];
  const scannedLockfiles = [];

  for (const relLock of LOCKFILES) {
    const full = path.join(repoDir, relLock);
    if (!fs.existsSync(full)) continue;
    scannedLockfiles.push(relLock);
    let lock;
    try {
      lock = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (err) {
      errors.push(`Failed to parse lockfile ${relLock}: ${err.message}`);
      continue;
    }
    const entries = Object.entries(lock.packages || {});
    const isDesktopLock = relLock === 'desktop/package-lock.json';
    for (const [lockKey, meta] of entries) {
      if (!lockKey) continue; // root package entry
      if (!meta || typeof meta !== 'object') {
        errors.push(`${relLock}: invalid metadata for ${lockKey}`);
        continue;
      }
      const pkgName = meta.name || extractPkgNameFromLockKey(lockKey);
      const version = meta.version || '0.0.0';
      const isDev = Boolean(meta.dev);
      const rawLicense = Array.isArray(meta.licenses)
        ? meta.licenses.map(l => (typeof l === 'string' ? l : l?.type || '')).filter(Boolean).join(' AND ')
        : typeof meta.license === 'string'
          ? meta.license.trim()
          : '';
      const hasIntegrity = typeof meta.integrity === 'string' && meta.integrity.trim().length > 0;
      if (!hasIntegrity) {
        errors.push(`${relLock}: missing integrity hash for ${lockKey}@${version}`);
      }
      if (!rawLicense) {
        errors.push(`${relLock}: missing SPDX license for ${lockKey}@${version}`);
        continue;
      }
      const evalRes = evaluateSpdxForPolicy(rawLicense, {
        isDev,
        allowBuildWaiver: isDesktopLock && isDev
      });
      if (!evalRes.ok) {
        errors.push(`${relLock}: ${lockKey}@${version} (${rawLicense}) rejected — ${evalRes.reason}`);
      }
      records.push({
        lockfile: relLock,
        lockKey,
        name: pkgName,
        version,
        dev: isDev,
        licenseDeclared: rawLicense,
        licenseConcluded: evalRes.selected.length ? evalRes.selected.join(' AND ') : 'NOASSERTION',
        policyTier: evalRes.tier,
        waiverRef: evalRes.tier === 'build-dev-waiver' ? 'HD-2026-12-25-06 §9' : null,
        resolved: meta.resolved || null,
        integrity: meta.integrity || null,
        checksum: integrityToSpdxChecksum(meta.integrity)
      });
    }
  }

  records.sort((a, b) =>
    a.lockfile.localeCompare(b.lockfile) ||
    a.lockKey.localeCompare(b.lockKey) ||
    a.version.localeCompare(b.version)
  );

  return { scannedLockfiles, records, errors };
}

function generateSbomDocument(records) {
  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify(records.map(r => [r.lockfile, r.lockKey, r.version, r.licenseDeclared, r.integrity, r.dev])))
    .digest('hex')
    .slice(0, 16);

  const packages = records.map((r, i) => {
    const spdxId = spdxIdSafe(`pkg-${i}-${r.name}-${r.version}`);
    const entry = {
      SPDXID: spdxId,
      name: r.name,
      versionInfo: r.version,
      downloadLocation: r.resolved || 'NOASSERTION',
      filesAnalyzed: false,
      licenseConcluded: r.licenseConcluded,
      licenseDeclared: r.licenseDeclared,
      copyrightText: 'NOASSERTION',
      externalRefs: [
        {
          referenceCategory: 'PACKAGE-MANAGER',
          referenceType: 'purl',
          referenceLocator: buildPurl(r.name, r.version)
        }
      ],
      comment: `lockfile=${r.lockfile}; scope=${r.dev ? 'devDependencies (build-time-only, unbundled)' : 'runtime'}; tier=${r.policyTier}${r.waiverRef ? `; waiver=${r.waiverRef}` : ''}`
    };
    if (r.checksum) {
      entry.checksums = [r.checksum];
    }
    return entry;
  });

  const relationships = [
    {
      spdxElementId: 'SPDXRef-DOCUMENT',
      relationshipType: 'DESCRIBES',
      relatedSpdxElement: 'SPDXRef-Root'
    },
    ...records.map((r, i) => {
      const pkgId = spdxIdSafe(`pkg-${i}-${r.name}-${r.version}`);
      return r.dev
        ? {
            spdxElementId: pkgId,
            relationshipType: 'DEV_DEPENDENCY_OF',
            relatedSpdxElement: 'SPDXRef-Root'
          }
        : {
            spdxElementId: 'SPDXRef-Root',
            relationshipType: 'DEPENDS_ON',
            relatedSpdxElement: pkgId
          };
    })
  ];

  return {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: 'zephyr-labs',
    documentNamespace: `https://github.com/Z3PHYR-LABS/ZEPHYR-LABS/spdx/${digest}`,
    creationInfo: {
      created: '2026-12-25T00:00:00Z',
      creators: ['Tool: zephyr-audit-compliance-1.0'],
      comment: 'Deterministic SPDX 2.3 SBOM generated from repository package-lock.json and desktop/package-lock.json.'
    },
    packages: [
      {
        SPDXID: 'SPDXRef-Root',
        name: 'zephyr-labs',
        versionInfo: '0.6.0',
        downloadLocation: 'https://github.com/Z3PHYR-LABS/ZEPHYR-LABS',
        filesAnalyzed: false,
        licenseConcluded: 'MIT',
        licenseDeclared: 'MIT',
        copyrightText: 'Copyright (c) 2026 Zephyr Labs contributors'
      },
      ...packages
    ],
    relationships
  };
}

function generateThirdPartyNotices(records, scannedLockfiles) {
  const runtimeRecords = records.filter(r => !r.dev);
  const devRecords = records.filter(r => r.dev);
  const waiverRecords = records.filter(r => r.policyTier === 'build-dev-waiver');
  const dualSelected = records.filter(r => r.licenseDeclared.includes(' OR '));
  const licenseCounts = {};
  for (const r of records) {
    licenseCounts[r.licenseDeclared] = (licenseCounts[r.licenseDeclared] || 0) + 1;
  }

  const lines = [
    '# Third-Party Notices',
    '',
    'This file is deterministically generated by `node scripts/audit-compliance.cjs --write` from:',
    ...scannedLockfiles.map(l => `- \`${l}\``),
    '',
    '## Zephyr Labs License',
    '',
    'Zephyr Labs (`foundry/`, `dimension/`, `reality/`, `motionscope/`) is licensed under the **MIT License** (see [`LICENSE`](LICENSE)).',
    '',
    '## License Policy Summary',
    '',
    `- **Total lockfile entries audited:** ${records.length} (${runtimeRecords.length} runtime, ${devRecords.length} dev/build-time)`,
    '- **Strict runtime/bundled allowlist:** `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `CC0-1.0`, `zlib`',
    '- **Strictly blocked copyleft/restricted families:** `GPL*`, `AGPL*`, `SSPL*`, `CC-BY-NC*`, `LGPL*` (0 present)',
    `- **Build-time-only (unbundled) waivered devDependencies (\`HD-2026-12-25-06 §9\`):** ${waiverRecords.length}`,
    '',
    '## Bundled Desktop Runtime Notice (Experimental Windows Previews)',
    '',
    '- Product web assets (`foundry/`, `dimension/`, `reality/`, `motionscope/`) ship **0** third-party runtime npm packages.',
    '- Experimental Electron desktop previews bundle **Electron 45.8.2** (MIT) and its embedded **Chromium** / **Node.js** binaries. When packaged by `electron-builder`, Electron ships `LICENSES.chromium.html` and `LICENSE.electron.txt` inside the application directory covering Chromium third-party components.',
    '',
    '## License Distribution Across All Audited Lockfiles',
    '',
    '| Declared SPDX Expression | Count |',
    '| --- | ---: |',
    ...Object.entries(licenseCounts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([lic, cnt]) => `| \`${lic}\` | ${cnt} |`),
    '',
    '## Dual-Licensed Packages (Allowlisted Branch Selected)',
    '',
    '| Lockfile | Package | Version | Declared SPDX | Selected Permissive Branch |',
    '| --- | --- | --- | --- | --- |',
    ...(dualSelected.length
      ? dualSelected.map(r => `| \`${r.lockfile}\` | \`${r.name}\` | \`${r.version}\` | \`${r.licenseDeclared}\` | \`${r.licenseConcluded}\` |`)
      : ['| _none_ | - | - | - | - |']),
    '',
    '## Build-Time-Only Unbundled devDependencies Under `HD-2026-12-25-06 §9` Waiver',
    '',
    'The following `dev: true` transitive dependencies come solely from `electron-builder` in `desktop/package-lock.json` and are **not** bundled into the runtime products or `app.asar`. They are listed transparently rather than expanding the runtime allowlist or reclassifying them as MIT:',
    '',
    '| Package | Version | License | Waiver Ref | Rationale |',
    '| --- | --- | --- | --- | --- |',
    ...(waiverRecords.length
      ? waiverRecords.map(r => {
          const w = BUILD_ONLY_DEV_WAIVERS[r.licenseConcluded] || { decisionRef: 'HD-2026-12-25-06 §9', rationale: 'Unbundled build-time tooling transitive.' };
          return `| \`${r.name}\` | \`${r.version}\` | \`${r.licenseDeclared}\` | ${w.decisionRef} | ${w.rationale} |`;
        })
      : ['| _none_ | - | - | - | - |']),
    '',
    'See [`SBOM.spdx.json`](SBOM.spdx.json) for the full SPDX 2.3 inventory with SHA-512 package checksums and package URLs (`purl`).',
    ''
  ];

  return lines.join('\n');
}

function auditCompliance({
  repoDir = REPO_ROOT,
  checkGitHistory = true,
  checkArtifacts = true,
  writeArtifacts = false
} = {}) {
  const errors = [];

  // 1. Root & product MIT LICENSE files
  if (!fs.existsSync(path.join(repoDir, 'LICENSE'))) {
    errors.push('Root LICENSE missing');
  }
  for (const p of PRODUCTS) {
    if (!fs.existsSync(path.join(repoDir, p, 'LICENSE'))) {
      errors.push(`${p}/LICENSE missing`);
    }
  }

  // 2. ROADMAP_DAG acyclicity
  const dagPath = path.join(repoDir, 'docs', 'engineering', 'ROADMAP_DAG.json');
  const dag = JSON.parse(fs.readFileSync(dagPath, 'utf8'));
  const tasks = dag.tasks;
  if (!Array.isArray(tasks) || tasks.length < 24) {
    errors.push('ROADMAP_DAG.json must contain >= 24 tasks');
  } else {
    const ids = new Set(tasks.map(t => t.id));
    if (ids.size !== tasks.length) errors.push('ROADMAP_DAG.json contains duplicate task IDs');
    const done = new Set();
    while (done.size < tasks.length) {
      const n = done.size;
      for (const t of tasks) {
        if (t.dependsOn.every(d => ids.has(d) && done.has(d))) done.add(t.id);
      }
      if (done.size === n) {
        errors.push('ROADMAP_DAG.json DAG cycle or missing dependency');
        break;
      }
    }
  }

  // 3. Full lockfile audit (root + desktop + motionscope if present), both runtime & dev
  const { scannedLockfiles, records, errors: lockErrors } = collectLockfileInventory(repoDir);
  errors.push(...lockErrors);
  if (scannedLockfiles.length < 2) {
    errors.push(`Expected at least 2 lockfiles audited (package-lock.json & desktop/package-lock.json), found ${scannedLockfiles.length}: ${scannedLockfiles.join(', ')}`);
  }
  if (records.length === 0) {
    errors.push('Compliance audit scanned 0 packages — fail closed (SYS-018)');
  }

  const runtimeCount = records.filter(r => !r.dev).length;
  const devCount = records.filter(r => r.dev).length;
  const waiverCount = records.filter(r => r.policyTier === 'build-dev-waiver').length;

  // 4. Generate or verify deterministic THIRD_PARTY_NOTICES.md and SBOM.spdx.json
  const sbomObj = generateSbomDocument(records);
  const sbomJson = JSON.stringify(sbomObj, null, 2) + '\n';
  const noticesMd = generateThirdPartyNotices(records, scannedLockfiles);
  const sbomPath = path.join(repoDir, 'SBOM.spdx.json');
  const noticesPath = path.join(repoDir, 'THIRD_PARTY_NOTICES.md');

  if (writeArtifacts) {
    fs.writeFileSync(sbomPath, sbomJson);
    fs.writeFileSync(noticesPath, noticesMd);
  } else if (checkArtifacts) {
    if (!fs.existsSync(sbomPath)) {
      errors.push('SBOM.spdx.json missing (run node scripts/audit-compliance.cjs --write)');
    } else {
      const actualSbomRaw = fs.readFileSync(sbomPath, 'utf8');
      if (actualSbomRaw !== sbomJson) {
        errors.push('SBOM.spdx.json is out of sync with lockfiles (run node scripts/audit-compliance.cjs --write)');
      }
    }
    if (!fs.existsSync(noticesPath)) {
      errors.push('THIRD_PARTY_NOTICES.md missing (run node scripts/audit-compliance.cjs --write)');
    } else {
      const actualNotices = fs.readFileSync(noticesPath, 'utf8');
      if (actualNotices !== noticesMd) {
        errors.push('THIRD_PARTY_NOTICES.md is out of sync with lockfiles (run node scripts/audit-compliance.cjs --write)');
      }
    }
  }

  // 5. Progress accounting verification
  const ledger = JSON.parse(fs.readFileSync(path.join(repoDir, 'docs', 'engineering', 'LEDGER.json'), 'utf8'));
  const metrics = JSON.parse(fs.readFileSync(path.join(repoDir, 'docs', 'engineering', 'METRICS.json'), 'utf8'));
  const regPath = path.join(repoDir, 'docs', 'engineering', 'REMEDIATION_REGISTER_HD06.json');
  const remediationRegister = fs.existsSync(regPath) ? JSON.parse(fs.readFileSync(regPath, 'utf8')) : null;
  const acct = validateAccounting({
    ledger,
    dag,
    metrics,
    remediationRegister,
    checkGitHistory,
    requireFullHistory: false,
    repoDir
  });
  if (!acct.ok) {
    errors.push('Progress accounting check failed: ' + acct.errors.join('; '));
  }

  return {
    ok: errors.length === 0,
    scannedLockfiles,
    totalPackagesAudited: records.length,
    runtimePackages: runtimeCount,
    devPackages: devCount,
    buildDevWaiverPackages: waiverCount,
    gitHistoryVerification: acct.gitHistoryVerification,
    errors
  };
}

module.exports = {
  RUNTIME_ALLOWLIST,
  BUILD_ONLY_DEV_WAIVERS,
  LOCKFILES,
  parseSpdxExpression,
  evaluateSpdxForPolicy,
  isForbiddenLicenseId,
  collectLockfileInventory,
  generateSbomDocument,
  generateThirdPartyNotices,
  auditCompliance
};

if (require.main === module) {
  const args = process.argv.slice(2);
  const writeArtifacts = args.includes('--write') || args.includes('--generate');
  const checkGitHistory = !args.includes('--no-git');
  const checkArtifacts = !args.includes('--skip-artifacts');
  const repoIdx = args.indexOf('--repo-dir');
  const repoDir = repoIdx !== -1 && args[repoIdx + 1] ? path.resolve(args[repoIdx + 1]) : REPO_ROOT;

  const result = auditCompliance({ repoDir, checkGitHistory, checkArtifacts, writeArtifacts });
  if (!result.ok) {
    console.error('Compliance audit FAILED:\n - ' + result.errors.join('\n - '));
    process.exit(1);
  }
  console.log(JSON.stringify({
    complianceVerified: true,
    writeArtifacts,
    scannedLockfiles: result.scannedLockfiles,
    totalPackagesAudited: result.totalPackagesAudited,
    runtimePackages: result.runtimePackages,
    devPackages: result.devPackages,
    buildDevWaiverPackages: result.buildDevWaiverPackages,
    gitHistoryVerification: result.gitHistoryVerification
  }));
}
