'use strict';

const FoundryCore = (function makeFoundry() {
  const pins = [16, 17, 18, 19, 23, 25, 26, 27, 32, 33];
  const inputOnlyPins = [34, 35, 36, 39];
  const strapPins = [0, 2, 5, 12, 15];
  const types = {
    led: { label: "LED + resistor", pins: 1, output: true },
    button: { label: "Pushbutton", pins: 1, output: false },
    i2c: { label: "I²C module (3.3 V)", pins: 0, output: false }
  };

  const defaults = () => ({
    schema: 1,
    board: "esp32-devkit-classic",
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 22,
    parts: [
      { id: "led1", type: "led", pin: 18, resistance: 330 },
      { id: "button1", type: "button", pin: 19 },
      { id: "sensor1", type: "i2c", address: 60 }
    ]
  });

  const isPlainObj = v =>
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
  const safeStr = v => { try { return String(v); } catch { return Object.prototype.toString.call(v); } };

  function safeClone(obj, depth = 0, maxDepth = 64) {
    if (depth > maxDepth) {
      throw new Error('Maximum clone depth exceeded');
    }
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(item => safeClone(item, depth + 1, maxDepth));
    const out = Object.create(null);
    for (const key of Object.keys(obj)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = safeClone(obj[key], depth + 1, maxDepth);
    }
    return Object.assign({}, out);
  }

  function migrate(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return defaults();
    if (p.schema !== undefined && p.schema !== 0 && p.schema !== 1) {
      throw new Error(`Unsupported Foundry project schema version: ${safeStr(p.schema)}`);
    }
    const cloned = safeClone(p);
    const base = defaults();
    const schema = 1;
    const migrated = {
      schema,
      board: typeof cloned.board === 'string' ? cloned.board : base.board,
      boardWidth: typeof cloned.boardWidth === 'number' ? cloned.boardWidth : base.boardWidth,
      boardLength: typeof cloned.boardLength === 'number' ? cloned.boardLength : base.boardLength,
      clearance: typeof cloned.clearance === 'number' ? cloned.clearance : base.clearance,
      wall: typeof cloned.wall === 'number' ? cloned.wall : base.wall,
      height: typeof cloned.height === 'number' ? cloned.height : base.height,
      parts: Array.isArray(cloned.parts) ? cloned.parts.map(item => safeClone(item)) : base.parts
    };
    if (isPlainObj(p.mechanical)) {
      migrated.mechanical = safeClone(p.mechanical);
    }
    if (isPlainObj(p.layoutSettings)) {
      migrated.layoutSettings = safeClone(p.layoutSettings);
    }
    if (isPlainObj(p.caliperScale)) {
      migrated.caliperScale = safeClone(p.caliperScale);
    }
    return migrated;
  }

  function normalize(p) {
    return migrate(p);
  }

  function parseImport(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw Error("Invalid project file: expected a JSON object.");
    }
    if (!Array.isArray(raw.parts)) {
      throw Error("Invalid project file: missing or non-array 'parts' field.");
    }
    if (typeof raw.board !== 'string' || raw.board.trim().length === 0) {
      throw Error("Invalid project file: missing or invalid 'board' identifier.");
    }
    for (const k of ["boardWidth", "boardLength", "clearance", "wall", "height"]) {
      if (typeof raw[k] !== "number" || !Number.isFinite(raw[k])) {
        throw Error("Invalid project file: missing or non-numeric enclosure dimension '" + k + "'.");
      }
    }
    if (raw.caliperScale !== undefined && !isPlainObj(raw.caliperScale)) {
      throw Error("Invalid project file: 'caliperScale' must be an object with finite x, y, z factors within [0.8, 1.2].");
    }
    if (raw.mechanical !== undefined && !isPlainObj(raw.mechanical)) {
      throw Error("Invalid project file: 'mechanical' must be a plain object.");
    }
    if (raw.mechanical && raw.mechanical.buttonApertures !== undefined && raw.mechanical.buttonApertures !== null && !Array.isArray(raw.mechanical.buttonApertures)) {
      throw Error("Invalid project file: 'mechanical.buttonApertures' must be an array.");
    }
    if (raw.layoutSettings !== undefined && !isPlainObj(raw.layoutSettings)) {
      throw Error("Invalid project file: 'layoutSettings' must be a plain object.");
    }
    const p = migrate(raw);
    const r = inspect(p);
    if (r.errors.length) {
      throw Error(r.errors.join(" "));
    }
    return p;
  }

  function inspect(p) {
    const errors = [];
    const warnings = [];
    const used = new Set();
    const addresses = new Set();
    const ids = new Set();

    if (!p || typeof p !== 'object' || Array.isArray(p)) {
      return { errors: ["Invalid project payload: must be a non-null object."], warnings: [] };
    }
    if (p.schema !== 1) {
      errors.push("Unsupported schema version " + safeStr(p.schema) + " (expected schema 1).");
    }
    if (p.board !== "esp32-devkit-classic") {
      errors.push("Unsupported board '" + safeStr(p.board) + "': only classic ESP32 DevKit is currently supported.");
    }
    if (!Array.isArray(p.parts) || p.parts.length > 20) {
      errors.push("Project parts must be an array with 0 to 20 components.");
      return { errors, warnings };
    }

    const dimRanges = [
      ["boardWidth", 15, 100],
      ["boardLength", 20, 150],
      ["clearance", 3, 30],
      ["wall", 1.2, 5],
      ["height", 12, 70]
    ];
    for (const [k, min, max] of dimRanges) {
      const v = p[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
        errors.push("Invalid " + k + ": expected finite number between " + min + " and " + max + " mm.");
      }
    }

    if (p.caliperScale !== undefined) {
      if (!isPlainObj(p.caliperScale)) {
        errors.push("Invalid caliperScale: expected an object with finite x, y, z factors within [0.8, 1.2].");
      } else {
        for (const axis of ['x', 'y', 'z']) {
          const sv = p.caliperScale[axis];
          if (sv !== undefined && (typeof sv !== 'number' || !Number.isFinite(sv) || sv < 0.8 || sv > 1.2)) {
            errors.push("Invalid caliperScale." + axis + ": expected finite number between 0.8 and 1.2.");
          }
        }
      }
    }

    if (p.layoutSettings !== undefined) {
      if (!isPlainObj(p.layoutSettings)) {
        errors.push("Invalid layoutSettings: expected a plain object.");
      }
    }

    let mechanicalPlainOk = true;
    if (p.mechanical !== undefined) {
      if (!isPlainObj(p.mechanical)) {
        errors.push("Invalid mechanical: expected a plain object.");
        mechanicalPlainOk = false;
      }
    }

    let MeshMod = null;
    if (typeof require === "function") {
      try { MeshMod = require("./enclosure-mesh.js"); } catch {}
    }
    if (!MeshMod && typeof globalThis !== "undefined" && globalThis.EnclosureMesh) {
      MeshMod = globalThis.EnclosureMesh;
    }
    if (MeshMod && typeof MeshMod.validateMechanical === "function") {
      const mechRes = MeshMod.validateMechanical(p);
      for (const errMsg of mechRes.errors) {
        if (!errors.includes(errMsg)) errors.push(errMsg);
      }
    } else {
      const m = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, portOffset: 0, fit: 0.35, ...(p.mechanical !== undefined && mechanicalPlainOk ? p.mechanical : {}) };
      if (p.mechanical !== undefined && mechanicalPlainOk) {
        if (p.mechanical.buttonApertures !== undefined && p.mechanical.buttonApertures !== null && !Array.isArray(p.mechanical.buttonApertures)) {
          errors.push("Invalid mechanical.buttonApertures: expected array.");
        }
        if (typeof m.port !== 'boolean') errors.push("mechanical.port must be boolean.");
        for (const [k, min, max] of [
          ["portWidth", 4, 30],
          ["portHeight", 3, 20],
          ["portBottom", 0, 60],
          ["portOffset", -40, 40],
          ["fit", 0.15, 1]
        ]) {
          if (typeof m[k] !== "number" || !Number.isFinite(m[k]) || m[k] < min || m[k] > max) {
            errors.push("Invalid mechanical." + k + ": expected finite number between " + min + " and " + max + " mm.");
          }
        }
      }
      const dimsOk = dimRanges.every(([k, min, max]) => typeof p[k] === "number" && Number.isFinite(p[k]) && p[k] >= min && p[k] <= max);
      if (p.mechanical !== undefined && mechanicalPlainOk && m.port === true && dimsOk && errors.length === 0) {
        const t = p.wall, w = p.boardWidth + 2 * (p.clearance + t), h = p.height;
        const x = w / 2 + m.portOffset - m.portWidth / 2, z = m.portBottom;
        if (x < t + 1 || x + m.portWidth > w - t - 1 || z < t + 1 || z + m.portHeight > h - 1) {
          errors.push("Port opening must leave at least 1 mm of material beyond the floor, side walls and rim (check mechanical.portBottom, portHeight, portWidth, portOffset).");
        }
      }
      // Unconditional fallback button aperture validation when EnclosureMesh is absent
      const eps = 1e-4;
      for (let i = 0; i < p.parts.length; i++) {
        const part = p.parts[i];
        if (!part || typeof part !== 'object' || part.type !== 'button' || !isPlainObj(part.placement) || !part.placement.inside) continue;
        const pl = part.placement;
        for (const field of ['actuatorPath', 'aperture']) {
          const pv = pl[field];
          if (pv === undefined || pv === null || pv === false) continue;
          if (!isPlainObj(pv) && !(typeof pv === 'number' && Number.isFinite(pv) && pv > eps)) {
            errors.push("Invalid part.placement." + field + " for button '" + safeStr(part.id || i) + "': expected object or finite positive number > 0.0001 mm.");
          } else if (isPlainObj(pv)) {
            for (const fk of ['diameter', 'width']) {
              if (pv[fk] !== undefined && (typeof pv[fk] !== 'number' || !Number.isFinite(pv[fk]) || !(pv[fk] > eps))) {
                errors.push("Invalid part.placement." + field + "." + fk + " for button '" + safeStr(part.id || i) + "': expected finite positive number > 0.0001 mm.");
              }
            }
            if (pv.diameter !== undefined && pv.width !== undefined && typeof pv.diameter === 'number' && typeof pv.width === 'number' && Math.abs(pv.diameter - pv.width) > eps) {
              errors.push("Invalid part.placement." + field + " for button '" + safeStr(part.id || i) + "': conflicting diameter and width.");
            }
            for (const ck of ['x', 'y']) {
              if (pv[ck] !== undefined && (typeof pv[ck] !== 'number' || !Number.isFinite(pv[ck]))) {
                errors.push("Invalid part.placement." + field + "." + ck + " for button '" + safeStr(part.id || i) + "': expected finite number.");
              }
            }
          }
          if (dimsOk && typeof m.fit === 'number' && Number.isFinite(m.fit) && m.fit >= 0.15 && m.fit <= 1) {
            const t = p.wall, w = p.boardWidth + 2 * (p.clearance + t), l = p.boardLength + 2 * (p.clearance + t);
            const a = t + m.fit, b = w - a, c = l - a, lip = Math.min(1.5, t);
            const minX = a + lip + eps, maxX = b - lip - eps, minY = a + lip + eps, maxY = c - lip - eps;
            const dia = typeof pv === 'number' ? pv : (pv.diameter !== undefined ? pv.diameter : (pv.width !== undefined ? pv.width : 6));
            const px = pl.x !== undefined ? (typeof pl.x === 'number' ? pl.x : NaN) : 0;
            const pyRaw = pl.z !== undefined ? pl.z : (pl.y !== undefined ? pl.y : 0);
            const py = typeof pyRaw === 'number' ? pyRaw : NaN;
            const bx = isPlainObj(pv) && pv.x !== undefined ? pv.x : (w / 2 + px);
            const by = isPlainObj(pv) && pv.y !== undefined ? pv.y : (l / 2 + py);
            const rad = typeof dia === 'number' ? dia / 2 : NaN;
            if (!Number.isFinite(rad) || !(dia > eps) || !Number.isFinite(bx) || !Number.isFinite(by) || (bx - rad) < minX || (bx + rad) > maxX || (by - rad) < minY || (by + rad) > maxY) {
              errors.push("buttonAperture '" + safeStr(part.id || i) + "' must stay strictly inside inner lid cavity without intersecting the lid locating lip.");
            }
          }
        }
      }
    }

    for (const x of p.parts) {
      if (!x || typeof x !== 'object' || !Object.hasOwn(types, x.type) || typeof x.id !== "string" || !/^[a-z][a-z0-9_]{0,23}$/.test(x.id) || ids.has(x.id)) {
        errors.push("Invalid or duplicate component ID in parts.");
        continue;
      }
      ids.add(x.id);

      if (x.placement !== undefined) {
        if (!isPlainObj(x.placement)) {
          errors.push(x.id + ": placement must be a plain object.");
        } else {
          const pl = x.placement;
          if (pl.inside !== undefined && typeof pl.inside !== "boolean") {
            errors.push(x.id + ": placement.inside must be a boolean.");
          }
          if (pl.turn !== undefined && typeof pl.turn !== "boolean") {
            errors.push(x.id + ": placement.turn must be a boolean.");
          }
          for (const dk of ["w", "l", "h"]) {
            if (pl[dk] !== undefined && (typeof pl[dk] !== "number" || !Number.isFinite(pl[dk]) || pl[dk] < 0.5 || pl[dk] > 150)) {
              errors.push(x.id + ": invalid placement." + dk + " (expected finite number in [0.5, 150] mm).");
            }
          }
          for (const ck of ["x", "y", "z"]) {
            if (pl[ck] !== undefined && (typeof pl[ck] !== "number" || !Number.isFinite(pl[ck]) || pl[ck] < -250 || pl[ck] > 250)) {
              errors.push(x.id + ": invalid placement." + ck + " (expected finite number in [-250, 250] mm).");
            }
          }
          if (pl.z !== undefined && pl.y !== undefined && typeof pl.y === "number" && Number.isFinite(pl.y) && pl.y < 0) {
            errors.push(x.id + ": placement.y vertical elevation must be >= 0 mm when placement.z is specified.");
          }
        }
      }

      if (x.externalPull !== undefined && typeof x.externalPull !== "boolean") {
        errors.push(x.id + ": externalPull must be a boolean when specified.");
      }

      if (types[x.type].pins) {
        if (inputOnlyPins.includes(x.pin)) {
          if (types[x.type].output) {
            errors.push(x.id + ": GPIO " + x.pin + " is an input-only pin on ESP32 and cannot drive an output.");
          } else if (x.type === "button" && x.externalPull !== true) {
            errors.push(x.id + ": GPIO " + x.pin + " lacks internal pull-up resistors on ESP32 and cannot be used for buttons requiring INPUT_PULLUP without externalPull: true.");
          }
        } else if (!pins.includes(x.pin)) {
          errors.push(x.id + ": GPIO not in supported output/input pool.");
        }
        if (used.has(x.pin)) {
          errors.push(x.id + ": GPIO " + x.pin + " is already assigned.");
        }
        used.add(x.pin);

        if (strapPins.includes(x.pin)) {
          warnings.push(x.id + ": GPIO " + x.pin + " is an ESP32 strapping pin; check state at boot time.");
        }
      }

      if (x.type === "led" && (!Number.isInteger(x.resistance) || x.resistance < 220 || x.resistance > 10000)) {
        errors.push(x.id + ": choose a 220–10000 Ω series resistor.");
      }
      if (x.type === "i2c") {
        if (!Number.isInteger(x.address) || x.address < 8 || x.address > 119) {
          errors.push(x.id + ": use a valid 7-bit I²C address (8–119).");
        } else if (addresses.has(x.address)) {
          errors.push(x.id + ": duplicate I²C address.");
        }
        addresses.add(x.address);
      }
    }

    if (p.parts.some(x => x?.type === "i2c")) {
      warnings.push("Only verified 3.3 V-compatible I²C modules; check pull-up voltage, total bus load and power budget. Address is a label, not automatic detection.");
    }
    if (p.parts.some(x => x?.type === "led")) {
      warnings.push("LED polarity: GPIO → series resistor → anode; cathode → GND. Check actual LED forward voltage and board GPIO limits.");
    }
    warnings.push("Generic classic ESP32 DevKit only. Verify your exact board pinout, dimensions and USB clearance before wiring or printing. No electrical or thermal simulation.");

    // Run datasheet-backed Electrical Rule Checks (ERC)
    let BoardRulesModule = null;
    if (typeof require === "function") {
      try {
        BoardRulesModule = require("./board-rules.cjs");
      } catch {}
    }
    if (!BoardRulesModule && typeof globalThis !== "undefined" && (globalThis.FoundryBoardRules || globalThis.BoardRules)) {
      BoardRulesModule = globalThis.FoundryBoardRules || globalThis.BoardRules;
    }

    let erc = null;
    if (BoardRulesModule && typeof BoardRulesModule.checkRules === "function") {
      erc = BoardRulesModule.checkRules(p);
      for (const err of erc.errors) {
        if (!errors.includes(err.message)) {
          errors.push(err.message);
        }
      }
      for (const warn of erc.warnings) {
        if (!warnings.includes(warn.message)) {
          warnings.push(warn.message);
        }
      }
    }

    return { errors, warnings, erc };
  }

  function requireValid(p) {
    const r = inspect(p);
    if (r.errors.length) throw Error(r.errors.join(" "));
    return p;
  }

  function wiring(p) {
    requireValid(p);
    return p.parts.flatMap(x =>
      x.type === "led"
        ? [
            [x.id, "GPIO" + x.pin, "series " + x.resistance + " Ω resistor → LED anode"],
            [x.id, "GND", "LED cathode"]
          ]
        : x.type === "button"
        ? [
            [x.id, "GPIO" + x.pin, "switch terminal A"],
            [x.id, "GND", "switch terminal B"]
          ]
        : [
            [x.id, "GPIO21", "SDA"],
            [x.id, "GPIO22", "SCL"],
            [x.id, "3V3", "VCC (if module supports 3.3 V)"],
            [x.id, "GND", "GND"]
          ]
    );
  }

  function firmware(p) {
    requireValid(p);
    const leds = p.parts.filter(x => x.type === "led");
    const buttons = p.parts.filter(x => x.type === "button");
    const i2c = p.parts.some(x => x.type === "i2c");
    return [
      "// Generated by Zephyr Foundry — classic ESP32 Arduino core",
      i2c ? "#include <Wire.h>" : "",
      "void setup() {",
      "  Serial.begin(115200);",
      ...(i2c ? ["  Wire.begin(21, 22);", "  // Configure your actual I2C sensor library separately."] : []),
      ...leds.map(x => `  pinMode(${x.pin}, OUTPUT); digitalWrite(${x.pin}, LOW);`),
      ...buttons.map(x => x.externalPull === true
        ? `  pinMode(${x.pin}, INPUT); // external pull resistor required`
        : `  pinMode(${x.pin}, INPUT_PULLUP);`),
      "}",
      "void loop() {",
      "  static unsigned long last = 0;",
      "  if (millis() - last >= 250) {",
      "    last = millis();",
      ...buttons.map(x => `    Serial.println(digitalRead(${x.pin}) == LOW ? "${x.id}: pressed" : "${x.id}: released");`),
      ...leds.map(x => `    digitalWrite(${x.pin}, (millis() / 500) % 2 ? HIGH : LOW);`),
      "  }",
      "}",
      ""
    ].filter((x, i) => x || i === 0).join("\n");
  }

  function enclosure(p) {
    requireValid(p);
    const w = p.boardWidth + 2 * p.clearance + 2 * p.wall;
    const l = p.boardLength + 2 * p.clearance + 2 * p.wall;
    const h = p.height;
    const t = p.wall;
    return `// Zephyr Foundry enclosure concept, units mm.\n// Verify actual board, ports, cable clearance and mounting before printing.\n$fn=32;\nw=${w}; l=${l}; h=${h}; t=${t};\nmodule base(){difference(){cube([w,l,h]);translate([t,t,t])cube([w-2*t,l-2*t,h]);}}\nmodule lid(){cube([w,l,t]);translate([t+.35,t+.35,t]) difference(){cube([w-2*t-.7,l-2*t-.7,2]);translate([t,t,-.1])cube([w-4*t-.7,l-4*t-.7,2.2]);}}\nbase(); translate([w+8,0,0]) lid();\n// No connector cutouts or mounting bosses: customize manually.\n`;
  }

  function bom(p) {
    requireValid(p);
    return [
      ["Classic ESP32 DevKit", 1],
      ...p.parts.flatMap(x =>
        x.type === "led"
          ? [["LED", 1], [`${x.resistance} Ω resistor`, 1]]
          : x.type === "button"
          ? [["Momentary switch", 1]]
          : [["3.3 V I²C module (select exact model)", 1]]
      )
    ].reduce((a, [n, q]) => {
      const r = a.find(x => x[0] === n);
      if (r) r[1] += q;
      else a.push([n, q]);
      return a;
    }, []);
  }

  const sensorNode = () => ({
    schema: 1,
    board: "esp32-devkit-classic",
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 24,
    layoutSettings: {
      gap: 1,
      boardHeight: 9,
      boardLift: 3,
      lipDepth: 2,
      lipWidth: 2,
      enableBoardKeepouts: true,
      enableRfKeepout: true,
      enableThermalKeepout: true
    },
    mechanical: {
      port: true,
      portWidth: 14,
      portHeight: 10,
      portBottom: 4,
      portOffset: 0,
      fit: 0.35
    },
    caliperScale: {
      x: 1.002,
      y: 1.002,
      z: 1.001
    },
    parts: [
      {
        id: "bme280_sensor",
        type: "i2c",
        address: 118,
        placement: {
          inside: true,
          x: 0,
          z: -4,
          y: 13.5,
          w: 12,
          l: 15,
          h: 4,
          rotation: [0, 0, 0]
        }
      },
      {
        id: "status_led",
        type: "led",
        pin: 18,
        resistance: 330,
        placement: {
          inside: true,
          x: -10,
          z: -4,
          y: 13.5,
          w: 5,
          l: 5,
          h: 5,
          rotation: [0, 0, 0]
        }
      },
      {
        id: "user_button",
        type: "button",
        pin: 19,
        placement: {
          inside: true,
          x: 10,
          z: -4,
          y: 13.5,
          w: 6,
          l: 6,
          h: 5,
          rotation: [0, 0, 0]
        }
      }
    ]
  });

  return {
    pins,
    inputOnlyPins,
    strapPins,
    types,
    defaults,
    sensorNode,
    migrate,
    normalize,
    parseImport,
    inspect,
    requireValid,
    wiring,
    firmware,
    enclosure,
    bom
  };
})();

if (typeof module === "object") module.exports = FoundryCore;
else globalThis.FoundryCore = FoundryCore;
