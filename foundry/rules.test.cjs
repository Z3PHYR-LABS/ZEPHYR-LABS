'use strict';
const assert = require('node:assert/strict');
const BoardRules = require('./board-rules.cjs');
const FoundryCore = require('./core.js');

console.log('--- Foundry Board Rules & Electrical Falsification Tests ---');

// 1. Falsification: GPIO 6–11 internal SPI flash bus pin collision must be strictly rejected
{
  const p = FoundryCore.defaults();
  p.parts.push({ id: 'bad_flash', type: 'led', pin: 6, resistance: 330 });
  const res = BoardRules.checkRules(p);
  assert.equal(res.pass, false, 'Project using GPIO 6 must fail rule check');
  assert.ok(
    res.errors.some(e => e.code === 'FLASH_PIN_COLLISION' && e.pin === 6),
    'Must report FLASH_PIN_COLLISION for GPIO 6'
  );

  // Core inspect must also catch it
  const coreRes = FoundryCore.inspect(p);
  assert.ok(
    coreRes.errors.some(e => e.includes('flash') || e.includes('SPI') || e.includes('GPIO 6')),
    'FoundryCore.inspect must reject flash pin'
  );
  console.log('PASS: Falsification 1: SPI flash pin collision rejected');
}

// 2. Falsification: GPIO 12 (MTDI) flash voltage burnout hazard must be rejected
{
  const p = FoundryCore.defaults();
  p.parts.push({
    id: 'btn_mtdi',
    type: 'button',
    pin: 12,
    bootState: 'HIGH' // pulled HIGH at reset
  });
  const res = BoardRules.checkRules(p);
  assert.equal(res.pass, false, 'GPIO 12 high-state boot must fail');
  assert.ok(
    res.errors.some(e => e.code === 'STRAPPING_FLASH_VOLTAGE_HAZARD'),
    'Must report STRAPPING_FLASH_VOLTAGE_HAZARD for GPIO 12'
  );
  console.log('PASS: Falsification 2: GPIO 12 flash voltage burnout hazard rejected');
}

// 3. Falsification: GPIO 0 boot mode strap conflict triggers warning
{
  const p = FoundryCore.defaults();
  p.parts.push({ id: 'btn_boot', type: 'button', pin: 0, bootState: 'LOW' });
  const res = BoardRules.checkRules(p);
  assert.ok(
    res.warnings.some(w => w.code === 'STRAPPING_BOOT_MODE_LOCK' || w.pin === 0),
    'Must report boot mode warning for GPIO 0'
  );
  console.log('PASS: Falsification 3: GPIO 0 boot mode strap warning reported');
}

// 4. Falsification: Input-only GPIO 34–39 output rejection and floating button rejection
{
  // 4a: Output on input-only pin
  const pOut = FoundryCore.defaults();
  pOut.parts.push({ id: 'led_in_only', type: 'led', pin: 34, resistance: 330 });
  const resOut = BoardRules.checkRules(pOut);
  assert.equal(resOut.pass, false);
  assert.ok(
    resOut.errors.some(e => e.code === 'INPUT_ONLY_NO_OUTPUT' && e.pin === 34),
    'Must reject output on input-only pin 34'
  );

  // 4b: Button on input-only pin without external pull resistor
  const pBtn = FoundryCore.defaults();
  pBtn.parts.push({ id: 'btn_floating', type: 'button', pin: 35 });
  const resBtn = BoardRules.checkRules(pBtn);
  assert.equal(resBtn.pass, false);
  assert.ok(
    resBtn.errors.some(e => e.code === 'INPUT_ONLY_FLOATING' && e.pin === 35),
    'Must reject floating button without external pull resistor on GPIO 35'
  );

  // 4c: Button on input-only pin WITH explicit external pull resistor passes
  const pBtnPull = FoundryCore.defaults();
  pBtnPull.parts.push({ id: 'btn_pulled', type: 'button', pin: 35, externalPull: true });
  const resBtnPull = BoardRules.checkRules(pBtnPull);
  assert.ok(
    !resBtnPull.errors.some(e => e.pin === 35),
    'Button with external pull on GPIO 35 should not trigger floating error'
  );
  console.log('PASS: Falsification 4: Input-only pin rules enforced');
}

// 5. Falsification: Ohm\'s law per-pin current calculation and absolute limit violation
{
  // 3.3V supply, 2.0V red LED forward drop:
  // With 20 Ω: I = (3.3 - 2.0) / 20 = 65 mA -> EXCEEDS 40 mA absolute max!
  const pOver = FoundryCore.defaults();
  pOver.parts.push({ id: 'led_blowout', type: 'led', pin: 25, resistance: 20 });
  const resOver = BoardRules.checkRules(pOver);
  assert.equal(resOver.pass, false);
  assert.ok(
    resOver.errors.some(e => e.code === 'PIN_CURRENT_ABSOLUTE_LIMIT_EXCEEDED'),
    'Must reject resistor causing >40 mA pin current'
  );

  // With 82 Ω: I = (3.3 - 2.0) / 82 = 15.85 mA -> safely between 12 and 20 mA (recommended)
  const pSafe = FoundryCore.defaults();
  pSafe.parts.push({ id: 'led_safe', type: 'led', pin: 25, resistance: 150 });
  const resSafe = BoardRules.checkRules(pSafe);
  assert.ok(
    !resSafe.errors.some(e => e.code === 'PIN_CURRENT_ABSOLUTE_LIMIT_EXCEEDED'),
    'Safe resistor should not trigger absolute current error'
  );
  console.log('PASS: Falsification 5: Ohm\'s law pin current limits verified');
}

// 6. Falsification: Cumulative board peripheral current budget limit (200 mA)
{
  const pBudget = FoundryCore.defaults();
  // Add 12 LEDs with 100 Ω each (I = 13 mA per pin -> 12 * 13 = 156 mA + baseline = safe)
  // Add 8 LEDs with 47 Ω each: I = 27.6 mA * 8 = 221 mA -> EXCEEDS 200 mA!
  const availablePins = [4, 13, 14, 16, 17, 23, 27, 32];
  for (let i = 0; i < availablePins.length; i++) {
    pBudget.parts.push({
      id: `led_heavy_${i}`,
      type: 'led',
      pin: availablePins[i],
      resistance: 47 // ~27.7 mA each
    });
  }
  const res = BoardRules.checkRules(pBudget);
  assert.ok(
    res.warnings.some(w => w.code === 'CUMULATIVE_PERIPHERAL_OVERCURRENT'),
    'Must report CUMULATIVE_PERIPHERAL_OVERCURRENT warning when total mA > 200'
  );
  console.log('PASS: Falsification 6: Cumulative peripheral budget verified');
}

// 7. Falsification: 5V logic overvoltage hazard without level shifter
{
  const p5V = FoundryCore.defaults();
  p5V.parts.push({
    id: 'sensor_5v',
    type: 'i2c',
    address: 0x48,
    voltage: 5.0,
    levelShifted: false
  });
  const res = BoardRules.checkRules(p5V);
  assert.equal(res.pass, false);
  assert.ok(
    res.errors.some(e => e.code === 'VOLTAGE_DOMAIN_INCOMPATIBILITY'),
    'Must reject 5V sensor on 3.3V bus without level shifter'
  );

  // With level shifter, it should pass
  const p5VShifted = FoundryCore.defaults();
  p5VShifted.parts.push({
    id: 'sensor_5v_ok',
    type: 'i2c',
    address: 0x48,
    voltage: 5.0,
    levelShifted: true
  });
  const resShifted = BoardRules.checkRules(p5VShifted);
  assert.ok(
    !resShifted.errors.some(e => e.code === 'VOLTAGE_DOMAIN_INCOMPATIBILITY'),
    '5V peripheral with level shifter must pass'
  );
  console.log('PASS: Falsification 7: 5V logic overvoltage hazard verified');
}

// 8. Falsification: Non-physical certification disclaimer presence
{
  const p = FoundryCore.defaults();
  const res = BoardRules.checkRules(p);
  assert.ok(
    typeof res.certification === 'string' && res.certification.includes('not physical'),
    'Must declare explicit non-physical certification notice'
  );
  console.log('PASS: Falsification 8: Non-physical certification disclaimer verified');
}

// 9. Golden default project passes inspection
{
  const p = FoundryCore.defaults();
  const res = BoardRules.checkRules(p);
  assert.equal(res.pass, true, 'Default project must pass board rules check');
  assert.equal(res.errors.length, 0, 'Default project must have 0 errors');
  console.log('PASS: Falsification 9: Golden default project verified');
}

// 10. Ohm's law helper unit test
{
  const current = BoardRules.calculateLedCurrent(330, 2.0, 3.3);
  assert.ok(Math.abs(current - 3.939) < 0.01, `Expected ~3.94 mA, got ${current}`);
  assert.equal(BoardRules.calculateLedCurrent(0, 2.0, 3.3), Infinity);
  assert.equal(BoardRules.calculateLedCurrent(-10, 2.0, 3.3), null);
  console.log('PASS: Falsification 10: calculateLedCurrent helper verified');
}

// 11. Falsification (SYS-031): FoundryCore and BoardRules agree on externalPull, and FoundryCore and EnclosureMesh agree on port bounds
{
  const EnclosureMesh = require('./enclosure-mesh.js');

  // externalPull: true allows button on input-only GPIO 35 in BOTH BoardRules and FoundryCore, and emits INPUT (not INPUT_PULLUP)
  const pExtOk = FoundryCore.defaults();
  pExtOk.parts = [{ id: 'btn_ext', type: 'button', pin: 35, externalPull: true }];
  assert.equal(BoardRules.checkRules(pExtOk).errors.length, 0, 'BoardRules must allow input-only button with externalPull:true');
  assert.equal(FoundryCore.inspect(pExtOk).errors.length, 0, 'FoundryCore.inspect must agree with BoardRules on externalPull:true');
  const fw = FoundryCore.firmware(pExtOk);
  assert.ok(fw.includes('pinMode(35, INPUT);') && !fw.includes('pinMode(35, INPUT_PULLUP);'), 'Firmware must emit INPUT (not INPUT_PULLUP) when externalPull:true');

  // externalPull: "false" (truthy non-boolean!) must fail in BOTH BoardRules and FoundryCore
  const pExtStr = FoundryCore.defaults();
  pExtStr.parts = [{ id: 'btn_str', type: 'button', pin: 35, externalPull: 'false' }];
  assert.ok(BoardRules.checkRules(pExtStr).errors.length > 0, 'BoardRules must reject non-boolean externalPull:"false"');
  assert.ok(FoundryCore.inspect(pExtStr).errors.length > 0, 'FoundryCore must reject non-boolean externalPull:"false"');

  // Port bounds parity between FoundryCore.inspect and EnclosureMesh.dimensions
  const portCases = [
    { label: 'floor breach port:true', mech: { port: true, portBottom: 0 }, expectValid: false },
    { label: 'floor breach port:false', mech: { port: false, portBottom: 0 }, expectValid: true },
    { label: 'rim breach port:true', mech: { port: true, portBottom: 15, portHeight: 8 }, expectValid: false },
    { label: 'side wall breach port:true', mech: { port: true, portOffset: 20, portWidth: 12 }, expectValid: false },
    { label: 'default valid port', mech: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, portOffset: 0 }, expectValid: true }
  ];
  for (const tc of portCases) {
    const p = { ...FoundryCore.defaults(), mechanical: tc.mech };
    const coreOk = FoundryCore.inspect(p).errors.length === 0;
    let meshOk = true;
    try { EnclosureMesh.dimensions(p); } catch { meshOk = false; }
    assert.equal(coreOk, tc.expectValid, `FoundryCore mismatch for ${tc.label}: got ${coreOk}`);
    assert.equal(meshOk, tc.expectValid, `EnclosureMesh mismatch for ${tc.label}: got ${meshOk}`);
    assert.equal(coreOk, meshOk, `FoundryCore and EnclosureMesh disagreed for ${tc.label}`);
  }
  console.log('PASS: Falsification 11: SYS-031 FoundryCore/EnclosureMesh/BoardRules parity verified');
}

// 12. Falsification (AUD-PR37-003): ESM foundry/core/board-rules.js must match strict boolean externalPull validation
(async () => {
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const esmRules = await import(pathToFileURL(path.resolve(__dirname, 'core/board-rules.js')).href);
  const pExtStr = FoundryCore.defaults();
  pExtStr.parts = [{ id: 'btn_esm_str', type: 'button', pin: 35, externalPull: 'false' }];
  const resStr = esmRules.checkRules(pExtStr);
  assert.ok(
    resStr.errors.some(e => e.code === 'INVALID_EXTERNAL_PULL'),
    `ESM foundry/core/board-rules.js must reject externalPull:"false" with INVALID_EXTERNAL_PULL (got ${JSON.stringify(resStr.errors)})`
  );
  const pExtOk = FoundryCore.defaults();
  pExtOk.parts = [{ id: 'btn_esm_ok', type: 'button', pin: 35, externalPull: true }];
  assert.equal(esmRules.checkRules(pExtOk).errors.length, 0, 'ESM board-rules.js must allow externalPull:true');

  // AUD-PR37-R2-003: non-input-only pin (GPIO 18) with non-boolean externalPull:'yes' must fail in ALL 3 modules
  const pNonInputBad = FoundryCore.defaults();
  pNonInputBad.parts = [{ id: 'btn_18', type: 'button', pin: 18, externalPull: 'yes' }];
  assert.ok(BoardRules.checkRules(pNonInputBad).errors.some(e => e.code === 'INVALID_EXTERNAL_PULL'), 'board-rules.cjs must reject non-boolean externalPull on GPIO 18');
  assert.ok(esmRules.checkRules(pNonInputBad).errors.some(e => e.code === 'INVALID_EXTERNAL_PULL'), 'ESM core/board-rules.js must reject non-boolean externalPull on GPIO 18');
  const vm = require('node:vm');
  const fs = require('node:fs');
  const ctx = { globalThis: {} };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, 'board-rules.js'), 'utf8'), ctx);
  const browserRules = ctx.globalThis.FoundryBoardRules;
  assert.ok(browserRules.checkRules(pNonInputBad).errors.some(e => e.code === 'INVALID_EXTERNAL_PULL'), 'browser board-rules.js must reject non-boolean externalPull on GPIO 18');

  console.log('PASS: Falsification 12: AUD-PR37-003 & AUD-PR37-R2-003 all 3 board-rules modules parity verified');

  // Falsification 13: SCI-R1-007 — missing/non-positive LED resistance, duplicate GPIO pins, and ADC2_WIFI_CONFLICT digital vs analog
  for (const [modName, mod] of [['board-rules.cjs', BoardRules], ['core/board-rules.js', esmRules], ['board-rules.js', browserRules]]) {
    const pMissingR = FoundryCore.defaults();
    pMissingR.parts = [{ id: 'led_no_r', type: 'led', pin: 18 }];
    const rMissingR = mod.checkRules(pMissingR);
    assert.ok(rMissingR.errors.some(e => e.code === 'LED_RESISTANCE_INVALID'), `${modName}: missing LED resistance must be flagged`);

    const pZeroR = FoundryCore.defaults();
    pZeroR.parts = [{ id: 'led_neg_r', type: 'led', pin: 18, resistance: -10 }];
    const rZeroR = mod.checkRules(pZeroR);
    assert.ok(rZeroR.errors.some(e => e.code === 'LED_RESISTANCE_INVALID'), `${modName}: negative LED resistance must be flagged`);

    const pDup = FoundryCore.defaults();
    pDup.parts = [
      { id: 'led_a', type: 'led', pin: 18, resistance: 330 },
      { id: 'btn_a', type: 'button', pin: 18 }
    ];
    const rDup = mod.checkRules(pDup);
    assert.ok(rDup.errors.some(e => e.code === 'DUPLICATE_GPIO_PIN'), `${modName}: duplicate GPIO pin must be flagged`);

    // Digital LED on ADC2 pin (GPIO 4) with wifi: true must NOT emit ADC2_WIFI_CONFLICT
    const pDigitalWifi = FoundryCore.defaults();
    pDigitalWifi.wifi = true;
    pDigitalWifi.parts = [{ id: 'led_adc2', type: 'led', pin: 4, resistance: 330 }];
    const rDigitalWifi = mod.checkRules(pDigitalWifi);
    assert.equal(
      rDigitalWifi.warnings.some(w => w.code === 'ADC2_WIFI_CONFLICT'),
      false,
      `${modName}: digital LED on GPIO 4 with wifi:true must NOT emit ADC2_WIFI_CONFLICT`
    );

    // Analog part on ADC2 pin (GPIO 4) with wifi: true MUST emit ADC2_WIFI_CONFLICT
    const pAnalogWifi = FoundryCore.defaults();
    pAnalogWifi.wifi = true;
    pAnalogWifi.parts = [{ id: 'adc_sensor', type: 'sensor', pin: 4, analog: true }];
    const rAnalogWifi = mod.checkRules(pAnalogWifi);
    assert.ok(
      rAnalogWifi.warnings.some(w => w.code === 'ADC2_WIFI_CONFLICT'),
      `${modName}: analog reading on GPIO 4 with wifi:true MUST emit ADC2_WIFI_CONFLICT`
    );
  }
  console.log('PASS: Falsification 13: SCI-R1-007 LED resistance, duplicate GPIO, and ADC2 Wi-Fi analog-only verified across all 3 modules');

  // Falsification 14 (SCI-R2-002): currentMa/voltage validation, strict boolean levelShifted, and I2C GPIO21/22 collisions
  for (const [modName, mod] of [['ESM', esmRules], ['Browser', browserRules], ['CJS', BoardRules]]) {
    // 1. Non-finite or negative currentMa rejected
    for (const badCurrent of [NaN, Infinity, -Infinity, -5, '10']) {
      const pBadI = FoundryCore.defaults();
      pBadI.parts = [{ id: 'i2c_bad_i', type: 'i2c', address: 60, currentMa: badCurrent }];
      const rBadI = mod.checkRules(pBadI);
      assert.equal(rBadI.pass, false, `${modName}: invalid currentMa (${String(badCurrent)}) must fail ERC`);
      assert.ok(rBadI.errors.some(e => e.code === 'INVALID_CURRENT_MA'), `${modName}: invalid currentMa (${String(badCurrent)}) must emit INVALID_CURRENT_MA`);
    }

    // 2. Non-finite or non-positive voltage rejected
    for (const badV of [NaN, Infinity, -Infinity, 0, -3.3, '5']) {
      const pBadV = FoundryCore.defaults();
      pBadV.parts = [{ id: 'sens_bad_v', type: 'button', pin: 18, voltage: badV }];
      const rBadV = mod.checkRules(pBadV);
      assert.equal(rBadV.pass, false, `${modName}: invalid voltage (${String(badV)}) must fail ERC`);
      assert.ok(rBadV.errors.some(e => e.code === 'INVALID_VOLTAGE'), `${modName}: invalid voltage (${String(badV)}) must emit INVALID_VOLTAGE`);
    }

    // 3. String 'false' for levelShifted must NOT suppress VOLTAGE_DOMAIN_INCOMPATIBILITY
    const pStrFalse = FoundryCore.defaults();
    pStrFalse.parts = [{ id: 'sens_5v', type: 'button', pin: 18, voltage: 5.0, levelShifted: 'false' }];
    const rStrFalse = mod.checkRules(pStrFalse);
    assert.equal(rStrFalse.pass, false, `${modName}: levelShifted='false' must NOT suppress 5V voltage error`);
    assert.ok(
      rStrFalse.errors.some(e => e.code === 'VOLTAGE_DOMAIN_INCOMPATIBILITY'),
      `${modName}: levelShifted='false' must emit VOLTAGE_DOMAIN_INCOMPATIBILITY`
    );

    // Strict boolean true DOES suppress VOLTAGE_DOMAIN_INCOMPATIBILITY
    const pBoolTrue = FoundryCore.defaults();
    pBoolTrue.parts = [{ id: 'sens_5v_ok', type: 'button', pin: 18, voltage: 5.0, levelShifted: true }];
    const rBoolTrue = mod.checkRules(pBoolTrue);
    assert.equal(rBoolTrue.pass, true, `${modName}: levelShifted===true must pass 5V check`);

    // 4. I2C GPIO21 (SDA) / GPIO22 (SCL) collisions flagged regardless of part order
    for (const collisionPin of [21, 22]) {
      const pOrder1 = FoundryCore.defaults();
      pOrder1.parts = [
        { id: 'oled1', type: 'i2c', address: 60 },
        { id: 'led_i2c', type: 'led', pin: collisionPin, resistance: 330 }
      ];
      const rOrder1 = mod.checkRules(pOrder1);
      assert.equal(rOrder1.pass, false, `${modName}: I2C + non-I2C on GPIO ${collisionPin} must fail`);
      assert.ok(
        rOrder1.errors.some(e => e.code === 'I2C_PIN_COLLISION' && e.pin === collisionPin),
        `${modName}: I2C before non-I2C on GPIO ${collisionPin} must emit I2C_PIN_COLLISION`
      );

      const pOrder2 = FoundryCore.defaults();
      pOrder2.parts = [
        { id: 'led_i2c', type: 'led', pin: collisionPin, resistance: 330 },
        { id: 'oled1', type: 'i2c', address: 60 }
      ];
      const rOrder2 = mod.checkRules(pOrder2);
      assert.equal(rOrder2.pass, false, `${modName}: non-I2C on GPIO ${collisionPin} + I2C must fail`);
      assert.ok(
        rOrder2.errors.some(e => e.code === 'I2C_PIN_COLLISION' && e.pin === collisionPin),
        `${modName}: non-I2C before I2C on GPIO ${collisionPin} must emit I2C_PIN_COLLISION`
      );
    }
  }
  console.log('PASS: Falsification 14: SCI-R2-002 currentMa/voltage validation, strict levelShifted, and I2C GPIO21/22 collisions verified across all 3 modules');

  // Falsification 15 (SCI-R5-001): non-LED/non-I2C part.currentMa must accumulate into totalPeripheralCurrentMa and trigger CUMULATIVE_PERIPHERAL_OVERCURRENT
  for (const [modName, mod] of [['ESM', esmRules], ['Browser', browserRules], ['CJS', BoardRules]]) {
    const pNonLed = FoundryCore.defaults();
    pNonLed.parts = [
      { id: 'motor_drv', type: 'button', pin: 18, currentMa: 200 },
      { id: 'sensor_array', type: 'sensor', pin: 19, currentMa: 150 }
    ];
    const rNonLed = mod.checkRules(pNonLed);
    assert.equal(
      rNonLed.totalPeripheralCurrentMa,
      350,
      `${modName}: non-LED/non-I2C parts totaling 350 mA must report totalPeripheralCurrentMa === 350 (got ${rNonLed.totalPeripheralCurrentMa})`
    );
    assert.ok(
      rNonLed.warnings.some(w => w.code === 'CUMULATIVE_PERIPHERAL_OVERCURRENT'),
      `${modName}: 350 mA of non-LED/non-I2C peripherals must emit CUMULATIVE_PERIPHERAL_OVERCURRENT`
    );
  }
  console.log('PASS: Falsification 15: SCI-R5-001 non-LED/non-I2C currentMa accounting verified across all 3 modules');

  // Falsification 16 (SCI-0603): IEEE-754 drift (199.3 + 0.3 + 0.4 = 200.00000000000003) must not false-positive at exact 200.0 mA
  for (const [modName, mod] of [['ESM', esmRules], ['Browser', browserRules], ['CJS', BoardRules]]) {
    const pExact200 = FoundryCore.defaults();
    pExact200.parts = [
      { id: 'p1', type: 'button', pin: 18, currentMa: 199.3 },
      { id: 'p2', type: 'button', pin: 19, currentMa: 0.3 },
      { id: 'p3', type: 'button', pin: 23, currentMa: 0.4 }
    ];
    const rExact200 = mod.checkRules(pExact200);
    const overExact = rExact200.warnings.filter(w => w.code === 'CUMULATIVE_PERIPHERAL_OVERCURRENT');
    assert.equal(
      overExact.length,
      0,
      `${modName}: exact 200.0 mA (199.3+0.3+0.4) must emit 0 CUMULATIVE_PERIPHERAL_OVERCURRENT warnings, got ${overExact.length}`
    );

    const pOver200 = FoundryCore.defaults();
    pOver200.parts = [
      { id: 'p1', type: 'button', pin: 18, currentMa: 199.3 },
      { id: 'p2', type: 'button', pin: 19, currentMa: 0.3 },
      { id: 'p3', type: 'button', pin: 23, currentMa: 0.5 }
    ];
    const rOver200 = mod.checkRules(pOver200);
    const overWarn = rOver200.warnings.filter(w => w.code === 'CUMULATIVE_PERIPHERAL_OVERCURRENT');
    assert.equal(
      overWarn.length,
      1,
      `${modName}: 200.1 mA (199.3+0.3+0.5) must emit 1 CUMULATIVE_PERIPHERAL_OVERCURRENT warning, got ${overWarn.length}`
    );
  }
  console.log('PASS: Falsification 16: SCI-0603 IEEE-754 200.0 mA boundary verified across all 3 modules');
  console.log('All 16/16 Foundry board rules tests passed successfully.');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
