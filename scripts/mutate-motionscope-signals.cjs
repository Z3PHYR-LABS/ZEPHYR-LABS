'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const recorderFile = path.resolve(__dirname, '..', 'motionscope/recorder.cjs');
const schemaFile = path.resolve(__dirname, '..', 'motionscope/schema.cjs');
const originalRecorder = fs.readFileSync(recorderFile, 'utf8');
const originalSchema = fs.readFileSync(schemaFile, 'utf8');

const mutations = [
  {
    name: 'Disable LoAF script URL query parameter and hash stripping (PII leak)',
    file: recorderFile,
    original: originalRecorder,
    find: "const noQuery = rawUrl.split('?')[0].split('#')[0];",
    replace: 'const noQuery = rawUrl;'
  },
  {
    name: 'Disable ScrollTimeline CSSUnitValue progress extraction',
    file: recorderFile,
    original: originalRecorder,
    find: "if (typeof ct === 'object' && Number.isFinite(ct.value)) {\n        progress = round(ct.value);",
    replace: 'if (false) {\n        progress = round(ct.value);'
  },
  {
    name: 'Disable DPR bounds validation in schema',
    file: schemaFile,
    original: originalSchema,
    find: 'if (e.dpr == null || !Number.isFinite(e.dpr) || e.dpr < 0.1 || e.dpr > 10) {',
    replace: 'if (false) {'
  },
  {
    name: 'Disable LoAF feature detection in detectSignalsSupport',
    file: recorderFile,
    original: originalRecorder,
    find: "loaf: supportedTypes.includes('long-animation-frame'),",
    replace: 'loaf: false,'
  },
  {
    name: 'Disable LoAF invoker query/hash and element ID redaction',
    file: recorderFile,
    original: originalRecorder,
    find: 'invoker: sanitizeInvoker(s.invoker),',
    replace: 'invoker: s.invoker,'
  }
];

let killedCount = 0;

for (const m of mutations) {
  try {
    if (!m.original.includes(m.find)) {
      throw new Error(`Target snippet not found for mutation: ${m.name}`);
    }
    const mutated = m.original.replace(m.find, m.replace);
    fs.writeFileSync(m.file, mutated, 'utf8');

    let testFailed = false;
    try {
      execSync('node motionscope/tests/signals.test.cjs', { stdio: 'pipe' });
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
    fs.writeFileSync(m.file, m.original, 'utf8');
  }
}

console.log(`All ${killedCount}/${mutations.length} mutations killed successfully.`);
