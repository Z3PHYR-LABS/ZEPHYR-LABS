'use strict';

/**
 * Datasheet-backed Electrical Rule Check (ERC) engine for Zephyr Foundry.
 * Models ESP32 DevKit pin characteristics, strapping conflicts, voltage domains,
 * and Ohm's law current budgets.
 *
 * Explicitly provides design-time validation only — no physical certification claims.
 */

const PINS = {
  0: { num: 0, label: 'GPIO0', strap: true, strapLevel: 'LOW', strapRisk: 'BOOT_MODE', defaultPull: 'UP', desc: 'Boot mode strap: LOW = UART download mode; HIGH = normal flash boot.' },
  2: { num: 2, label: 'GPIO2', strap: true, strapLevel: 'HIGH', strapRisk: 'DOWNLOAD_BOOT', defaultPull: 'DOWN', desc: 'Download boot strap: Must be floating or LOW during UART download boot.' },
  4: { num: 4, label: 'GPIO4', adc2: 0, touch: 0, rtc: 10 },
  5: { num: 5, label: 'GPIO5', strap: true, strapLevel: 'LOW', strapRisk: 'TIMING', defaultPull: 'UP', desc: 'SDIO slave timing strap: outputs PWM clock during reset.' },
  6: { num: 6, label: 'GPIO6', flash: true, forbidden: true, desc: 'Internal SPI flash (CLK). Never connect externally.' },
  7: { num: 7, label: 'GPIO7', flash: true, forbidden: true, desc: 'Internal SPI flash (SD0). Never connect externally.' },
  8: { num: 8, label: 'GPIO8', flash: true, forbidden: true, desc: 'Internal SPI flash (SD1). Never connect externally.' },
  9: { num: 9, label: 'GPIO9', flash: true, forbidden: true, desc: 'Internal SPI flash (SD2). Never connect externally.' },
  10: { num: 10, label: 'GPIO10', flash: true, forbidden: true, desc: 'Internal SPI flash (SD3). Never connect externally.' },
  11: { num: 11, label: 'GPIO11', flash: true, forbidden: true, desc: 'Internal SPI flash (CMD). Never connect externally.' },
  12: { num: 12, label: 'GPIO12', strap: true, strapLevel: 'HIGH', strapRisk: 'FLASH_VOLTAGE', defaultPull: 'DOWN', desc: 'MTDI strap: LOW = 3.3V flash; HIGH = 1.8V flash (burnout/brownout on standard 3.3V flash).' },
  13: { num: 13, label: 'GPIO13', adc2: 4, touch: 4, rtc: 14 },
  14: { num: 14, label: 'GPIO14', adc2: 6, touch: 6, rtc: 16 },
  15: { num: 15, label: 'GPIO15', strap: true, strapLevel: 'LOW', strapRisk: 'LOGGING', defaultPull: 'UP', desc: 'MTDO strap: HIGH = ROM boot messages enabled; LOW = silent boot.' },
  16: { num: 16, label: 'GPIO16' },
  17: { num: 17, label: 'GPIO17' },
  18: { num: 18, label: 'GPIO18', vspi: 'SCK' },
  19: { num: 19, label: 'GPIO19', vspi: 'MISO' },
  21: { num: 21, label: 'GPIO21', i2c: 'SDA', defaultPull: 'EXTERNAL' },
  22: { num: 22, label: 'GPIO22', i2c: 'SCL', defaultPull: 'EXTERNAL' },
  23: { num: 23, label: 'GPIO23', vspi: 'MOSI' },
  25: { num: 25, label: 'GPIO25', dac: 1, adc2: 8, rtc: 6 },
  26: { num: 26, label: 'GPIO26', dac: 2, adc2: 9, rtc: 7 },
  27: { num: 27, label: 'GPIO27', adc2: 7, touch: 7, rtc: 17 },
  32: { num: 32, label: 'GPIO32', adc1: 4, touch: 9, rtc: 9 },
  33: { num: 33, label: 'GPIO33', adc1: 5, touch: 8, rtc: 8 },
  34: { num: 34, label: 'GPIO34', inputOnly: true, hasInternalPull: false, adc1: 6, rtc: 4, desc: 'Input-only (GPI). Lacks output driver and internal pull resistors.' },
  35: { num: 35, label: 'GPIO35', inputOnly: true, hasInternalPull: false, adc1: 7, rtc: 5, desc: 'Input-only (GPI). Lacks output driver and internal pull resistors.' },
  36: { num: 36, label: 'GPIO36', inputOnly: true, hasInternalPull: false, adc1: 0, rtc: 0, label2: 'SENSOR_VP', desc: 'Input-only (GPI). Lacks output driver and internal pull resistors.' },
  39: { num: 39, label: 'GPIO39', inputOnly: true, hasInternalPull: false, adc1: 3, rtc: 3, label2: 'SENSOR_VN', desc: 'Input-only (GPI). Lacks output driver and internal pull resistors.' }
};

const LIMITS = {
  SUPPLY_VOLTAGE: 3.3,
  MAX_INPUT_VOLTAGE: 3.6,
  MAX_PIN_RECOMMENDED_CURRENT_MA: 20,
  MAX_PIN_ABSOLUTE_CURRENT_MA: 40,
  MAX_TOTAL_PERIPHERAL_MA: 200,
  LED_FORWARD_VOLTAGES: {
    red: 1.9,
    green: 2.2,
    yellow: 2.1,
    blue: 3.1,
    white: 3.1,
    default: 2.0
  }
};

/**
 * Calculates LED drive current in milliamps using Ohm's law: I = (V_DD - V_F) / R.
 */
function calculateLedCurrent(resistance, vf = 2.0, vdd = 3.3) {
  if (typeof resistance !== 'number' || !Number.isFinite(resistance)) return null;
  if (resistance < 0) return null;
  if (resistance === 0) return Infinity;
  const forwardVoltage = typeof vf === 'number' && Number.isFinite(vf) && vf > 0 ? vf : 2.0;
  const supply = typeof vdd === 'number' && Number.isFinite(vdd) && vdd > 0 ? vdd : 3.3;
  const currentA = Math.max(0, (supply - forwardVoltage) / resistance);
  return Math.round(currentA * 1000 * 1000) / 1000;
}

/**
 * Executes Electrical Rule Checks (ERC) on a project configuration.
 */
function checkRules(project, options = {}) {
  const errors = [];
  const warnings = [];
  const info = [];

  if (!project || typeof project !== 'object') {
    return {
      pass: false,
      errors: [{ code: 'INVALID_PROJECT', message: 'Project payload must be an object.' }],
      warnings: [],
      info: [],
      totalPeripheralCurrentMa: 0,
      certification: 'NONE — Automated design assistance only; not physical electrical safety, FCC/CE, or UL certification.'
    };
  }

  const parts = Array.isArray(project.parts) ? project.parts : [];
  let totalPeripheralCurrentMa = 0;
  const usedPins = new Map();

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part || typeof part !== 'object') continue;

    const pinNum = part.pin;
    const pinInfo = typeof pinNum === 'number' ? PINS[pinNum] : null;

    // 0. Duplicate GPIO pin assignment check
    if (typeof pinNum === 'number' && Number.isFinite(pinNum)) {
      if (usedPins.has(pinNum)) {
        errors.push({
          code: 'DUPLICATE_GPIO_PIN',
          partId: part.id,
          pin: pinNum,
          conflictingPartId: usedPins.get(pinNum),
          message: `${part.id}: GPIO ${pinNum} is already assigned to ${usedPins.get(pinNum)}. Multiple peripherals cannot share the same dedicated GPIO pin.`
        });
      } else {
        usedPins.set(pinNum, part.id);
      }
    }

    // 1. SPI Flash internal bus pin check
    if (typeof pinNum === 'number' && pinNum >= 6 && pinNum <= 11) {
      errors.push({
        code: 'FLASH_PIN_COLLISION',
        partId: part.id,
        pin: pinNum,
        message: `${part.id}: GPIO ${pinNum} is dedicated to internal SPI flash memory. External connections cause immediate fatal instruction cache exceptions.`
      });
      continue;
    }

    // 2. Strapping pin checks
    if (pinInfo && pinInfo.strap) {
      if (pinNum === 12) {
        // MTDI flash voltage select
        if (part.bootState === 'HIGH' || part.pull === 'up') {
          errors.push({
            code: 'STRAPPING_FLASH_VOLTAGE_HAZARD',
            partId: part.id,
            pin: 12,
            message: `${part.id}: GPIO 12 (MTDI) is strapped to select flash voltage. Pulling HIGH selects 1.8V flash, risking brownout or burnout on standard 3.3V modules.`
          });
        } else {
          warnings.push({
            code: 'STRAPPING_PIN_IN_USE',
            partId: part.id,
            pin: 12,
            message: `${part.id}: GPIO 12 (MTDI) is a strapping pin; ensure it remains LOW during boot to maintain 3.3V flash power.`
          });
        }
      } else if (pinNum === 0) {
        if (part.bootState === 'LOW' || part.type === 'button') {
          warnings.push({
            code: 'STRAPPING_BOOT_MODE_LOCK',
            partId: part.id,
            pin: 0,
            message: `${part.id}: GPIO 0 is a boot strap pin. If held LOW during reset/power-on, the ESP32 enters UART download mode instead of running application firmware.`
          });
        }
      } else if (pinNum === 2) {
        if (part.bootState === 'HIGH') {
          warnings.push({
            code: 'STRAPPING_DOWNLOAD_BOOT_INTERFERENCE',
            partId: part.id,
            pin: 2,
            message: `${part.id}: GPIO 2 is a boot strap pin; must remain floating or LOW during flashing/download mode.`
          });
        }
      } else {
        warnings.push({
          code: 'STRAPPING_PIN_IN_USE',
          partId: part.id,
          pin: pinNum,
          message: `${part.id}: GPIO ${pinNum} is an ESP32 strapping pin (${pinInfo.strapRisk}); verify state at boot time.`
        });
      }
    }

    // 3. externalPull strict boolean validation (all pins) & input-only GPIO checks (34, 35, 36, 39)
    if (part.externalPull !== undefined && typeof part.externalPull !== 'boolean') {
      errors.push({
        code: 'INVALID_EXTERNAL_PULL',
        partId: part.id,
        pin: pinNum,
        message: `${part.id}: externalPull must be a boolean when specified.`
      });
    }
    if (pinInfo && pinInfo.inputOnly) {
      if (part.type === 'led' || part.output === true) {
        errors.push({
          code: 'INPUT_ONLY_NO_OUTPUT',
          partId: part.id,
          pin: pinNum,
          message: `${part.id}: GPIO ${pinNum} is an input-only pin on ESP32 (GPI) lacking output driver transistors and cannot drive output peripherals.`
        });
      } else if (part.type === 'button' && part.externalPull !== true) {
        errors.push({
          code: 'INPUT_ONLY_FLOATING',
          partId: part.id,
          pin: pinNum,
          message: `${part.id}: GPIO ${pinNum} lacks internal pull-up and pull-down resistors on ESP32 and will float without an external pull resistor.`
        });
      }
    }

    // 4. Ohm's law & pin current limits
    if (part.type === 'led') {
      if (typeof part.resistance !== 'number' || !Number.isFinite(part.resistance) || part.resistance <= 0) {
        errors.push({
          code: 'LED_RESISTANCE_INVALID',
          partId: part.id,
          pin: pinNum,
          message: `${part.id}: LED requires a strictly positive finite current-limiting resistance in ohms (got ${part.resistance}).`
        });
      }
      const color = part.color || 'default';
      const vf = Object.hasOwn(LIMITS.LED_FORWARD_VOLTAGES, color) ? LIMITS.LED_FORWARD_VOLTAGES[color] : LIMITS.LED_FORWARD_VOLTAGES.default;
      const currentMa = calculateLedCurrent(part.resistance, vf, LIMITS.SUPPLY_VOLTAGE);

      if (currentMa !== null) {
        if (currentMa > LIMITS.MAX_PIN_ABSOLUTE_CURRENT_MA) {
          errors.push({
            code: 'PIN_CURRENT_ABSOLUTE_LIMIT_EXCEEDED',
            partId: part.id,
            pin: pinNum,
            currentMa,
            limitMa: LIMITS.MAX_PIN_ABSOLUTE_CURRENT_MA,
            message: `${part.id}: LED current (${currentMa.toFixed(1)} mA) exceeds the 40 mA absolute maximum rating for GPIO ${pinNum}. Risk of output stage burnout.`
          });
        } else if (currentMa > LIMITS.MAX_PIN_RECOMMENDED_CURRENT_MA) {
          warnings.push({
            code: 'PIN_CURRENT_RECOMMENDED_LIMIT_EXCEEDED',
            partId: part.id,
            pin: pinNum,
            currentMa,
            limitMa: LIMITS.MAX_PIN_RECOMMENDED_CURRENT_MA,
            message: `${part.id}: LED current (${currentMa.toFixed(1)} mA) exceeds the recommended 20 mA operating limit for GPIO ${pinNum}.`
          });
        }

        if (Number.isFinite(currentMa)) {
          totalPeripheralCurrentMa += currentMa;
        }
      }
    } else if (part.type === 'i2c') {
      // Nominal I2C peripheral quiescent current estimate (~5 mA default)
      if (part.currentMa !== undefined && (typeof part.currentMa !== 'number' || !Number.isFinite(part.currentMa) || part.currentMa < 0)) {
        errors.push({
          code: 'INVALID_CURRENT_MA',
          partId: part.id,
          pin: pinNum,
          message: `${part.id}: currentMa must be a finite non-negative number (got ${part.currentMa}).`
        });
      }
      const moduleCurrent = typeof part.currentMa === 'number' && Number.isFinite(part.currentMa) && part.currentMa >= 0 ? part.currentMa : 5;
      totalPeripheralCurrentMa += moduleCurrent;
    } else if (part.currentMa !== undefined) {
      if (typeof part.currentMa !== 'number' || !Number.isFinite(part.currentMa) || part.currentMa < 0) {
        errors.push({
          code: 'INVALID_CURRENT_MA',
          partId: part.id,
          pin: pinNum,
          message: `${part.id}: currentMa must be a finite non-negative number (got ${part.currentMa}).`
        });
      } else {
        totalPeripheralCurrentMa += part.currentMa;
      }
    }

    // 5. Voltage domain compatibility
    if (part.voltage !== undefined && (typeof part.voltage !== 'number' || !Number.isFinite(part.voltage) || part.voltage <= 0)) {
      errors.push({
        code: 'INVALID_VOLTAGE',
        partId: part.id,
        pin: pinNum,
        message: `${part.id}: voltage must be a strictly positive finite number (got ${part.voltage}).`
      });
    } else if (typeof part.voltage === 'number' && part.voltage > LIMITS.MAX_INPUT_VOLTAGE) {
      if (part.levelShifted !== true) {
        errors.push({
          code: 'VOLTAGE_DOMAIN_INCOMPATIBILITY',
          partId: part.id,
          peripheralVoltage: part.voltage,
          maxInputVoltage: LIMITS.MAX_INPUT_VOLTAGE,
          message: `${part.id}: Peripheral operates at ${part.voltage}V; ESP32 GPIOs accept a maximum of 3.6V without a bidirectional logic level shifter. Connecting 5V directly risks ESD latch-up or gate breakdown.`
        });
      } else {
        info.push({
          code: 'LEVEL_SHIFTER_PRESENT',
          partId: part.id,
          message: `${part.id}: 5V peripheral configured with logic level shifter.`
        });
      }
    }

    // 6. ADC2 Wi-Fi conflict check (only when analog ADC2 reading is used alongside Wi-Fi)
    if (pinInfo && pinInfo.adc2 !== undefined && project.wifi === true && part.analog === true) {
      warnings.push({
        code: 'ADC2_WIFI_CONFLICT',
        partId: part.id,
        pin: pinNum,
        message: `${part.id}: GPIO ${pinNum} uses ADC2 channel ${pinInfo.adc2}, which is shared with the Wi-Fi hardware and cannot be read while Wi-Fi is active.`
      });
    }
  }

  // 6b. I2C bus (GPIO21 SDA / GPIO22 SCL) collision check with non-I2C peripherals
  const firstI2cPart = parts.find(p => p && typeof p === 'object' && p.type === 'i2c');
  if (firstI2cPart) {
    for (const part of parts) {
      if (!part || typeof part !== 'object' || part.type === 'i2c') continue;
      if (part.pin === 21 || part.pin === 22) {
        errors.push({
          code: 'I2C_PIN_COLLISION',
          partId: part.id,
          pin: part.pin,
          conflictingPartId: firstI2cPart.id,
          message: `${part.id}: GPIO ${part.pin} (${part.pin === 21 ? 'SDA' : 'SCL'}) is reserved by I2C peripheral ${firstI2cPart.id} and cannot be shared with a non-I2C component.`
        });
      }
    }
  }

  // 7. Cumulative board peripheral power budget check
  const roundedTotalMa = Math.round(totalPeripheralCurrentMa * 1000) / 1000;
  if (roundedTotalMa > LIMITS.MAX_TOTAL_PERIPHERAL_MA) {
    warnings.push({
      code: 'CUMULATIVE_PERIPHERAL_OVERCURRENT',
      totalMa: Math.round(totalPeripheralCurrentMa * 10) / 10,
      limitMa: LIMITS.MAX_TOTAL_PERIPHERAL_MA,
      message: `Total external peripheral current draw (${totalPeripheralCurrentMa.toFixed(1)} mA) exceeds the onboard regulator's 200 mA external budget. May cause brownouts during 240 mA Wi-Fi/BT transmission bursts.`
    });
  }

  return {
    pass: errors.length === 0,
    errors,
    warnings,
    info,
    totalPeripheralCurrentMa: Math.round(totalPeripheralCurrentMa * 100) / 100,
    certification: 'NONE — Automated design assistance only; not physical electrical safety, FCC/CE, or UL certification.'
  };
}

module.exports = {
  PINS,
  LIMITS,
  calculateLedCurrent,
  checkRules
};
