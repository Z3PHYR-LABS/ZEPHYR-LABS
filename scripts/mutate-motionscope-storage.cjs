'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'motionscope/extension/storage.js');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Bypass journal status evaluation during suspension recovery',
    find: "if (journal.status === 'writing') {",
    replace: "if (false && journal.status === 'writing') {"
  },
  {
    name: 'Bypass missing chunk check in loadReport',
    find: 'if (!chunk) {',
    replace: 'if (false && !chunk) {'
  },
  {
    name: 'Bypass active session protection during quota pruning',
    find: 'if (entry.sessionId === activeSessionId) continue;',
    replace: 'if (false && entry.sessionId === activeSessionId) continue;'
  },
  {
    name: 'Bypass dangerous URL scheme rejection in saveReport',
    find: "if (typeof rawReport.page === 'string' && /^(javascript|data|vbscript|file):/i.test(rawReport.page.trim())) {",
    replace: 'if (false) {'
  },
  {
    name: 'Corrupt crash recovery rollback by preserving corrupted journal',
    find: 'await engine.remove([...neededKeys, JOURNAL_KEY]);',
    replace: 'await engine.remove([...neededKeys]);'
  },
  {
    name: 'Bypass write-ahead journaling before chunk writes',
    find: "status: 'writing',",
    replace: "status: 'committed',"
  },
  {
    name: 'Bypass recovery of interrupted session prior to acquiring journal in saveReport',
    find: "  // 4. Write-Ahead Journaling: recover any pending interrupted session first (frees orphaned chunks)\n  await recoverInterruptedSession(engine);",
    replace: "  // 4. Write-Ahead Journaling: recover any pending interrupted session first (frees orphaned chunks)"
  }
];

let killedCount = 0;

for (const m of mutations) {
  try {
    if (!originalCode.includes(m.find)) {
      throw new Error(`Target snippet not found for mutation: ${m.name}`);
    }
    const mutated = originalCode.replace(m.find, m.replace);
    fs.writeFileSync(targetFile, mutated, 'utf8');

    let testFailed = false;
    try {
      execSync('node --test motionscope/tests/storage.test.js', { stdio: 'pipe' });
    } catch {
      testFailed = true;
    }

    if (!testFailed) {
      throw new Error(`MUTATION SURVIVED: ${m.name}`);
    } else {
      console.log(`PASS: Mutation killed: ${m.name}`);
      killedCount++;
    }
  } finally {
    fs.writeFileSync(targetFile, originalCode, 'utf8');
  }
}

console.log(`All ${killedCount}/${mutations.length} mutations killed successfully.`);
