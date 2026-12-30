'use strict';

/**
 * Mutation verification harness for Dimension Product Launch Challenge (dimension-7):
 * Introduces targeted mutations into product-launch.json, DimensionCore.loadProductLaunch,
 * and DimensionExport.exportLaunchSite, verifying that the test suite detects and kills every mutant.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execSync } = require('node:child_process');

const EXAMPLE_PATH = path.join(__dirname, '../dimension/examples/product-launch.json');
const EXPORT_PATH = path.join(__dirname, '../dimension/export.js');
const CORE_PATH = path.join(__dirname, '../dimension/core.js');

const originalExample = fs.readFileSync(EXAMPLE_PATH, 'utf8');
const originalExport = fs.readFileSync(EXPORT_PATH, 'utf8');
const originalCore = fs.readFileSync(CORE_PATH, 'utf8');

function restoreAll() {
  fs.writeFileSync(EXAMPLE_PATH, originalExample, 'utf8');
  fs.writeFileSync(EXPORT_PATH, originalExport, 'utf8');
  fs.writeFileSync(CORE_PATH, originalCore, 'utf8');
}

const mutants = [
  {
    name: 'Mutant 1: Corrupt product-launch schema version to 2',
    target: 'example',
    mutate: (src) => src.replace('"schema": 1', '"schema": 2')
  },
  {
    name: 'Mutant 2: Strip base_enclosure from product-launch objects',
    target: 'example',
    mutate: (src) => src.replace(/"id":\s*"base_enclosure"/, '"id": "corrupted_id"')
  },
  {
    name: 'Mutant 3: Strip story chapters from product-launch',
    target: 'example',
    mutate: (src) => {
      const obj = JSON.parse(src);
      obj.story.chapters = [];
      return JSON.stringify(obj, null, 2);
    }
  },
  {
    name: 'Mutant 4: Neutralize exploded view separation delta',
    target: 'example',
    mutate: (src) => src.replace(
      '{ "tick": 330, "pose": [0, 1.85, 0, 0, -0.4, 0], "easing": "smooth" }',
      '{ "tick": 330, "pose": [0, 0.35, 0, 0, 0, 0], "easing": "smooth" }'
    ).replace(
      '{ "tick": 330, "pose": [0, -1.8, 0, 0, 0.4, 0], "easing": "smooth" }',
      '{ "tick": 330, "pose": [0, -0.6, 0, 0, 0, 0], "easing": "smooth" }'
    )
  },
  {
    name: 'Mutant 5: Corrupt exportLaunchSite CSP header from default-src none to *',
    target: 'export',
    mutate: (src) => {
      const target = "default-src 'none'";
      const idx = src.lastIndexOf(target);
      if (idx === -1) throw new Error("Could not find default-src in buildScriptCSP");
      return src.substring(0, idx) + "default-src *" + src.substring(idx + target.length);
    }
  },
  {
    name: 'Mutant 6: Bypass escapeHTML on product launch title in exportLaunchSite',
    target: 'export',
    mutate: (src) => src.replace(
      "const title = escapeHTML(cleanTextOpt(options.title, 160) || cleanTextOpt(s.name, 160) || 'Zephyr Dimension · 3D Showcase');",
      "const title = cleanTextOpt(options.title, 160) || cleanTextOpt(s.name, 160) || 'Zephyr Dimension · 3D Showcase';"
    )
  },
  {
    name: 'Mutant 7: Remove skip-link from exportLaunchSite HTML',
    target: 'export',
    mutate: (src) => {
      const idx = src.lastIndexOf('<a href="#main" class="skip-link">Skip to 3D scene</a>');
      if (idx === -1) throw new Error("Could not find skip-link in exportLaunchSite");
      return src.substring(0, idx) + '<!-- removed skip link -->' + src.substring(idx + '<a href="#main" class="skip-link">Skip to 3D scene</a>'.length);
    }
  },
  {
    name: 'Mutant 8: Remove role="main" landmark from exportLaunchSite',
    target: 'export',
    mutate: (src) => src.replace(
      '`  <main role="main" id="main" tabindex="-1"${isScroll ? \' data-scroll="true"\' : \'\'}>`,',
      '`  <main id="main" tabindex="-1"${isScroll ? \' data-scroll="true"\' : \'\'}>`,'
    )
  },
  {
    name: 'Mutant 9: Corrupt loadProductLaunch to return shared mutable instance without safeClone',
    target: 'core',
    mutate: (src) => src.replace(
      "return validate(migrate(safeClone(raw)));",
      "if (!globalThis.__sharedMutantLaunch) globalThis.__sharedMutantLaunch = validate(migrate(safeClone(raw))); return globalThis.__sharedMutantLaunch;"
    )
  },
  {
    name: 'Mutant 10: Strip Content-Security-Policy meta tag from exportLaunchSite',
    target: 'export',
    mutate: (src) => {
      const idx = src.lastIndexOf('<meta http-equiv="Content-Security-Policy"');
      if (idx === -1) throw new Error("Could not find CSP meta in exportLaunchSite");
      return src.substring(0, idx) + '<meta http-equiv="X-Disabled-CSP"' + src.substring(idx + '<meta http-equiv="Content-Security-Policy"'.length);
    }
  },
  {
    name: 'Mutant 11: Disable prefers-reduced-motion check in exportLaunchSite script',
    target: 'export',
    mutate: (src) => {
      const targetStr = "const isReduced = () => Boolean(rmMq ? rmMq.matches : (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));";
      const idx = src.lastIndexOf(targetStr);
      if (idx === -1) throw new Error("Could not find reduced-motion check in exportLaunchSite");
      return src.substring(0, idx) + "const isReduced = () => false; /* reduced motion disabled */" + src.substring(idx + targetStr.length);
    }
  },
  {
    name: 'Mutant 12: Corrupt story chapter monotonic progress order',
    target: 'example',
    mutate: (src) => src.replace('"progress": 0.33', '"progress": 0.85')
  }
];

let killedCount = 0;
console.log('--- Dimension Product Launch Challenge Mutation Verification ---');

try {
  for (let i = 0; i < mutants.length; i++) {
    const mutant = mutants[i];
    let mutatedSource;
    let originalSource;
    if (mutant.target === 'example') {
      originalSource = originalExample;
      mutatedSource = mutant.mutate(originalSource);
      if (mutatedSource === originalSource) {
        throw new Error(`No-op mutation detected for ${mutant.name}: mutatedSource === originalSource`);
      }
      try {
        JSON.parse(mutatedSource);
      } catch (err) {
        throw new Error(`Invalid JSON produced by ${mutant.name}: ${err.message}`);
      }
      fs.writeFileSync(EXAMPLE_PATH, mutatedSource, 'utf8');
    } else if (mutant.target === 'export') {
      originalSource = originalExport;
      mutatedSource = mutant.mutate(originalSource);
      if (mutatedSource === originalSource) {
        throw new Error(`No-op mutation detected for ${mutant.name}: mutatedSource === originalSource`);
      }
      try {
        new vm.Script(mutatedSource);
      } catch (err) {
        throw new Error(`Invalid JS syntax produced by ${mutant.name}: ${err.message}`);
      }
      fs.writeFileSync(EXPORT_PATH, mutatedSource, 'utf8');
    } else if (mutant.target === 'core') {
      originalSource = originalCore;
      mutatedSource = mutant.mutate(originalSource);
      if (mutatedSource === originalSource) {
        throw new Error(`No-op mutation detected for ${mutant.name}: mutatedSource === originalSource`);
      }
      try {
        new vm.Script(mutatedSource);
      } catch (err) {
        throw new Error(`Invalid JS syntax produced by ${mutant.name}: ${err.message}`);
      }
      fs.writeFileSync(CORE_PATH, mutatedSource, 'utf8');
    } else {
      throw new Error(`Unknown mutation target '${mutant.target}' for ${mutant.name}`);
    }

    let testFailed = false;
    try {
      execSync('node dimension/product-launch.test.cjs', {
        cwd: path.join(__dirname, '..'),
        stdio: 'pipe'
      });
    } catch {
      testFailed = true;
    }

    restoreAll();

    if (testFailed) {
      killedCount++;
      console.log(`  ✓ [Mutant ${i + 1}] KILLED: ${mutant.name}`);
    } else {
      console.error(`  ✗ [Mutant ${i + 1}] SURVIVED: ${mutant.name}`);
    }
  }
} finally {
  restoreAll();
}

const total = mutants.length;
const killScore = (killedCount / total) * 100;
console.log(`\nMutation Results: ${killedCount}/${total} mutants killed (${killScore.toFixed(1)}%).`);

if (killedCount !== total) {
  process.exitCode = 1;
}
