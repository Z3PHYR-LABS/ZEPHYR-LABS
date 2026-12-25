'use strict';
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const path = require('node:path');

const targetFile = path.resolve(__dirname, '..', 'foundry/board-rules.cjs');
const originalCode = fs.readFileSync(targetFile, 'utf8');

const mutations = [
  {
    name: 'Disable SPI flash pin collision check',
    find: "typeof pinNum === 'number' && pinNum >= 6 && pinNum <= 11",
    replace: 'false'
  },
  {
    name: 'Disable MTDI GPIO 12 flash voltage burnout hazard check',
    find: "part.bootState === 'HIGH' || part.pull === 'up'",
    replace: 'false'
  },
  {
    name: 'Disable input-only pin output rejection',
    find: "part.type === 'led' || part.output === true",
    replace: 'false'
  },
  {
    name: 'Disable Ohm\'s law pin absolute current limit check',
    find: 'currentMa > LIMITS.MAX_PIN_ABSOLUTE_CURRENT_MA',
    replace: 'false'
  },
  {
    name: 'Disable 5V logic voltage domain incompatibility check',
    find: 'typeof part.voltage === \'number\' && part.voltage > LIMITS.MAX_INPUT_VOLTAGE',
    replace: 'false'
  },
  {
    name: 'Disable cumulative peripheral power budget warning',
    find: 'totalPeripheralCurrentMa > LIMITS.MAX_TOTAL_PERIPHERAL_MA',
    replace: 'false'
  },
  {
    name: 'Corrupt Ohm\'s law calculation formula',
    find: 'Math.max(0, (supply - forwardVoltage) / resistance)',
    replace: '0'
  },
  {
    name: 'Disable floating button check on input-only pins',
    find: "part.type === 'button' && part.externalPull !== true",
    replace: 'false'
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
      execSync('node foundry/rules.test.cjs', { stdio: 'pipe' });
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
