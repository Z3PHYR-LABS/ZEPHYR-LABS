const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

console.log("--- Foundry 3D OBB & Keep-Out Mutation Verification ---");

const layoutPath = path.join(__dirname, "..", "foundry", "layout.js");
const originalSource = fs.readFileSync(layoutPath, "utf8");

const mutants = [
  {
    name: "Mutant 1: Skip Gottschalk 9 edge-edge cross-product axes in SAT",
    modify: src => src.replace(
      /len = Math\.hypot\(R10, R20\);[\s\S]*?if \(maxSeparation > 1e-8\)/,
      "if (maxSeparation > 1e-8)"
    )
  },
  {
    name: "Mutant 2: Corrupt OBB face separation check on Axis A0",
    modify: src => src.replace(
      /checkAxis\(Math\.abs\(t0\), eA0 \+ \(eB0 \* Q00 \+ eB1 \* Q01 \+ eB2 \* Q02\)\);/,
      "/* mutant 2 bypassed A0 axis check */"
    )
  },
  {
    name: "Mutant 3: Disable lid locating lip perimeter interference check",
    modify: src => src.replace(
      /if \(lip\.interferes\) \{/,
      "if (false && lip.interferes) {"
    )
  },
  {
    name: "Mutant 4: Disable connector plug keep-out obstruction detection",
    modify: src => src.replace(
      /if \(type === "plug"\) \{\s*\n(\s*findings\.push\(\{\s*\n\s*severity: "error",\s*\n\s*a: parentId,\s*\n\s*b: b\.id,)/,
      'if (false && type === "plug") {\n$1'
    )
  },
  {
    name: "Mutant 5: Disable connector wall collision check when no port cutout exists",
    modify: src => src.replace(
      /if \(type === "plug"\) \{\s*\n(\s*const m = wallMargin\(ko, d\);)/,
      'if (false && type === "plug") {\n$1'
    )
  },
  {
    name: "Mutant 6: Disable ESP32 RF antenna keep-out check",
    modify: src => src.replace(
      /else if \(type === "rf"\) \{/,
      "else if (false && type === 'rf') {"
    )
  },
  {
    name: "Mutant 7: Disable thermal dissipation keep-out check",
    modify: src => src.replace(
      /else if \(type === "thermal"\) \{/,
      "else if (false && type === 'thermal') {"
    )
  },
  {
    name: "Mutant 8: Bypass port aperture dimension matching in checkPlugWallAperture",
    modify: src => src
      .replace(
        /if \(vx < portMinX - 1e-8 \|\| vx > portMaxX \+ 1e-8 \|\| vy < portMinY - 1e-8 \|\| vy > portMaxY \+ 1e-8\) \{/,
        "if (false && (vx < portMinX - 1e-8 || vx > portMaxX + 1e-8 || vy < portMinY - 1e-8 || vy > portMaxY + 1e-8)) {"
      )
      .replace(
        /if \(ix < portMinX - 1e-8 \|\| ix > portMaxX \+ 1e-8 \|\| iy < portMinY - 1e-8 \|\| iy > portMaxY \+ 1e-8\) \{/,
        "if (false && (ix < portMinX - 1e-8 || ix > portMaxX + 1e-8 || iy < portMinY - 1e-8 || iy > portMaxY + 1e-8)) {"
      )
  }
];

let killedCount = 0;

try {
  for (let i = 0; i < mutants.length; i++) {
    const mutant = mutants[i];
    const mutatedSource = mutant.modify(originalSource);

    if (mutatedSource === originalSource) {
      console.error(`  ✗ [Mutant ${i + 1}] FAILED TO APPLY MUTATION: ${mutant.name}`);
      process.exit(1);
    }

    try {
      new vm.Script(mutatedSource, { filename: "foundry/layout.js" });
    } catch (syntaxErr) {
      console.error(`  ✗ [Mutant ${i + 1}] SYNTAX ERROR IN MUTANT: ${mutant.name}\n    ${syntaxErr.message}`);
      process.exit(1);
    }

    fs.writeFileSync(layoutPath, mutatedSource, "utf8");

    let testFailed = false;
    try {
      execFileSync(
        process.execPath,
        [path.join(__dirname, "..", "foundry", "placement.test.cjs")],
        { stdio: "pipe" }
      );
    } catch {
      testFailed = true; // Mutant was killed!
    }

    if (testFailed) {
      killedCount++;
      console.log(`  ✓ [Mutant ${i + 1}] KILLED: ${mutant.name}`);
    } else {
      console.error(`  ✗ [Mutant ${i + 1}] SURVIVED: ${mutant.name}`);
      fs.writeFileSync(layoutPath, originalSource, "utf8");
      process.exit(1);
    }
  }
} finally {
  fs.writeFileSync(layoutPath, originalSource, "utf8");
}

console.log(`\nAll ${killedCount}/${mutants.length} mutants successfully killed!`);
