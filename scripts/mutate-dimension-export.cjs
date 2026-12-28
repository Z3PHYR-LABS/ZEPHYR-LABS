'use strict';

/**
 * Mutation verification harness for DimensionExport:
 * Introduces targeted security, serialization, accessibility, and lifecycle mutations
 * into core export logic and verifies that the test suite detects and kills every mutant.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const SOURCE_PATH = path.join(__dirname, '../dimension/export.js');
const originalSource = fs.readFileSync(SOURCE_PATH, 'utf8');

const mutants = [
  {
    name: 'Mutant 1: Disable closing script tag escaping in safeScriptJSON',
    mutate: (src) => src.replace(
      ".replace(/</g, '\\\\u003c')",
      "/* disabled </ escaping */"
    )
  },
  {
    name: 'Mutant 2: Disable U+2028 line separator escaping in safeScriptJSON',
    mutate: (src) => src.replace(
      ".replace(/\\u2028/g, '\\\\u2028')",
      "/* disabled u2028 escaping */"
    )
  },
  {
    name: 'Mutant 3: Disable U+2029 paragraph separator escaping in safeScriptJSON',
    mutate: (src) => src.replace(
      ".replace(/\\u2029/g, '\\\\u2029')",
      "/* disabled u2029 escaping */"
    )
  },
  {
    name: 'Mutant 4: Disable HTML entity encoding of < and > in escapeHTML',
    mutate: (src) => src.replace(
      ".replace(/</g, '&lt;')\n      .replace(/>/g, '&gt;')",
      "/* disabled angle bracket escaping */"
    )
  },
  {
    name: 'Mutant 5: Disable quote escaping in escapeHTML',
    mutate: (src) => src.replace(
      ".replace(/\"/g, '&quot;')\n      .replace(/'/g, '&#39;');",
      ";"
    )
  },
  {
    name: 'Mutant 6: Disable unsafe object ID validation in validateExportScene',
    mutate: (src) => src.replace(
      "!/^[a-z0-9_-]{1,32}$/i.test(obj.id)",
      "false /* bypass object id validation */"
    )
  },
  {
    name: 'Mutant 7: Disable default story generation for scroll mode in validateExportScene',
    mutate: (src) => src.replace(
      "validated.story = Story.defaultStory(validated);",
      "/* disabled default story generation */"
    )
  },
  {
    name: 'Mutant 8: Corrupt scroll container height from 240vh to 100vh',
    mutate: (src) => src.replace(
      "const mainHeight = s.mode === 'scroll' ? '240vh' : '100vh';",
      "const mainHeight = '100vh';"
    )
  },
  {
    name: 'Mutant 9: Strip Content-Security-Policy meta tag from exportHTML',
    mutate: (src) => src.replace(
      'http-equiv="Content-Security-Policy"',
      'http-equiv="X-Disabled-CSP"'
    )
  },
  {
    name: 'Mutant 10: Disable WCAG reduced-motion check in exportHTML',
    mutate: (src) => src.replace(
      "const isReduced = () => Boolean(rmMq ? rmMq.matches : (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));",
      "const isReduced = () => false;"
    )
  },
  {
    name: 'Mutant 11: Invert auditAccessibility document-title check',
    mutate: (src) => src.replace(
      "if (!titleMatch || !titleMatch[1].trim()) {",
      "if (false && (!titleMatch || !titleMatch[1].trim())) {"
    )
  },
  {
    name: 'Mutant 12: Invert auditAccessibility skip-link check',
    mutate: (src) => src.replace(
      "if (!/<a[^>]*href=[\"']#main[\"'][^>]*class=[\"'][^\"']*skip-link/i.test(htmlString)) {",
      "if (false) {"
    )
  },
  {
    name: 'Mutant 13: Invert auditAccessibility canvas accessible name check',
    mutate: (src) => src.replace(
      "if (!/<canvas[^>]*role=[\"']img[\"'][^>]*aria-label=/i.test(htmlString)) {",
      "if (false) {"
    )
  },
  {
    name: 'Mutant 14: Corrupt ESM named export createDimensionPlayer signature',
    mutate: (src) => src.replace(
      "export function createDimensionPlayer(canvas, options = {}) {",
      "function createDimensionPlayer(canvas, options = {}) {"
    )
  },
  {
    name: 'Mutant 15: Disable WEBGL_lose_context in createDimensionPlayer destroy',
    mutate: (src) => src.replace(
      'if (ext && typeof ext.loseContext === "function") ext.loseContext();',
      '/* disabled loseContext in ESM player */'
    )
  }
];

let killedCount = 0;
console.log('--- Dimension Export Mutation Verification ---');

try {
  for (const [idx, mutant] of mutants.entries()) {
    const mutated = mutant.mutate(originalSource);
    if (mutated === originalSource) {
      console.error(`  ✗ [Mutant ${idx + 1}] FAILED TO APPLY MUTATION: pattern not found!`);
      process.exitCode = 1;
      continue;
    }

    fs.writeFileSync(SOURCE_PATH, mutated, 'utf8');

    try {
      execSync('node dimension/export.test.cjs', { stdio: 'pipe' });
      // If tests pass on mutated code, mutant survived (bad!)
      console.error(`  ✗ [Mutant ${idx + 1}] SURVIVED: ${mutant.name}`);
      process.exitCode = 1;
    } catch {
      // Test threw an error as expected: mutant was killed!
      killedCount++;
      console.log(`  ✓ [Mutant ${idx + 1}] KILLED: ${mutant.name}`);
    }
  }

  console.log(`\nMutation Results: ${killedCount}/${mutants.length} mutants killed (${((killedCount / mutants.length) * 100).toFixed(1)}%).`);
  if (killedCount !== mutants.length) {
    process.exitCode = 1;
  }
} finally {
  fs.writeFileSync(SOURCE_PATH, originalSource, 'utf8');
}
