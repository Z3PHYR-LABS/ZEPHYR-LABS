'use strict';
const assert = require('node:assert/strict');
const FoundryCore = require('./core.js');

console.log('--- Foundry Schema & Falsification Tests ---');

// 1. Valid default project passes inspection
{
  const p = FoundryCore.defaults();
  const res = FoundryCore.inspect(p);
  assert.equal(res.errors.length, 0, 'Default project should have zero errors');
  assert.ok(res.warnings.length > 0, 'Default project should have informative warnings');
}

// 2. Reject non-object or null project
{
  assert.ok(FoundryCore.inspect(null).errors.length > 0, 'null project rejected');
  assert.ok(FoundryCore.inspect(undefined).errors.length > 0, 'undefined project rejected');
  assert.ok(FoundryCore.inspect('bad').errors.length > 0, 'string project rejected');
  assert.ok(FoundryCore.inspect(123).errors.length > 0, 'number project rejected');
}

// 3. Reject future schema version
{
  const p = FoundryCore.defaults();
  p.schema = 2;
  const res = FoundryCore.inspect(p);
  assert.ok(res.errors.some(e => e.includes('Unsupported') || e.includes('schema')), 'schema 2 rejected');
}

// 4. Migrate legacy unversioned or schema 0 fixtures
{
  const legacy = {
    board: 'esp32-devkit-classic',
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 22,
    parts: [
      { id: 'led1', type: 'led', pin: 18, resistance: 330 }
    ]
  };
  const migrated = FoundryCore.migrate(legacy);
  assert.equal(migrated.schema, 1, 'migrated to schema 1');
  assert.equal(migrated.board, 'esp32-devkit-classic');
  assert.equal(migrated.parts.length, 1);
  const check = FoundryCore.inspect(migrated);
  assert.equal(check.errors.length, 0, 'migrated legacy fixture passes inspection');
}

// 5. Dimension boundary and corruption tests
{
  const testDims = [
    ['boardWidth', 14.9, 100.1, -5, NaN, Infinity, '30'],
    ['boardLength', 19.9, 150.1, 0, NaN, Infinity, '50'],
    ['clearance', 2.9, 30.1, -1, NaN, Infinity, null],
    ['wall', 1.1, 5.1, 0, NaN, Infinity, undefined],
    ['height', 11.9, 70.1, -2, NaN, Infinity, false]
  ];
  for (const [dim, tooLow, tooHigh, negative, nanVal, infVal, wrongType] of testDims) {
    for (const bad of [tooLow, tooHigh, negative, nanVal, infVal, wrongType]) {
      const p = FoundryCore.defaults();
      p[dim] = bad;
      const res = FoundryCore.inspect(p);
      assert.ok(res.errors.some(e => e.includes(dim)), `Dimension ${dim}=${bad} must be rejected`);
    }
  }
}

// 6. Parts count and ID validation
{
  const p = FoundryCore.defaults();
  p.parts = Array.from({ length: 21 }, (_, i) => ({ id: `led${i}`, type: 'button', pin: 18 }));
  assert.ok(FoundryCore.inspect(p).errors.some(e => e.includes('20') || e.includes('Unsupported')), 'Over 20 parts rejected');

  const pBadId = FoundryCore.defaults();
  pBadId.parts = [{ id: '123_invalid', type: 'button', pin: 19 }];
  assert.ok(FoundryCore.inspect(pBadId).errors.some(e => e.includes('ID')), 'Leading number in ID rejected');

  const pLongId = FoundryCore.defaults();
  pLongId.parts = [{ id: 'a'.repeat(30), type: 'button', pin: 19 }];
  assert.ok(FoundryCore.inspect(pLongId).errors.some(e => e.includes('ID')), 'Overly long ID rejected');
}

// 7. Input-only GPIO rejection on output components & buttons without internal pull-ups
{
  const inputOnlyPins = [34, 35, 36, 39];
  for (const pin of inputOnlyPins) {
    const p = FoundryCore.defaults();
    p.parts = [{ id: 'led_test', type: 'led', pin, resistance: 330 }];
    const res = FoundryCore.inspect(p);
    assert.ok(
      res.errors.some(e => e.includes('input-only pin on ESP32')),
      `Pin ${pin} must specifically report input-only error for output component LED`
    );

    const pBtn = FoundryCore.defaults();
    pBtn.parts = [{ id: 'button1', type: 'button', pin }];
    const resBtn = FoundryCore.inspect(pBtn);
    assert.ok(
      resBtn.errors.some(e => e.includes('internal pull-up')),
      `Pin ${pin} must report lack of internal pull-up error for button without external pull-up circuit`
    );
  }
}

// 8. Resistor and I2C bounds
{
  const pLowR = FoundryCore.defaults();
  pLowR.parts[0].resistance = 219;
  assert.ok(FoundryCore.inspect(pLowR).errors.some(e => e.includes('resistor')), 'Resistor < 220 rejected');

  const pHighR = FoundryCore.defaults();
  pHighR.parts[0].resistance = 10001;
  assert.ok(FoundryCore.inspect(pHighR).errors.some(e => e.includes('resistor')), 'Resistor > 10000 rejected');

  const pFloatR = FoundryCore.defaults();
  pFloatR.parts[0].resistance = 330.5;
  assert.ok(FoundryCore.inspect(pFloatR).errors.some(e => e.includes('resistor')), 'Non-integer resistor rejected');

  const pLowAddr = FoundryCore.defaults();
  pLowAddr.parts[2].address = 7;
  assert.ok(FoundryCore.inspect(pLowAddr).errors.some(e => e.includes('address')), 'Address < 8 rejected');

  const pHighAddr = FoundryCore.defaults();
  pHighAddr.parts[2].address = 120;
  assert.ok(FoundryCore.inspect(pHighAddr).errors.some(e => e.includes('address')), 'Address > 119 rejected');
}

// 9. Mechanical & placement bounds validation
{
  const pMechBad = FoundryCore.defaults();
  pMechBad.mechanical = { port: true, portWidth: 2, portHeight: 7, portBottom: 2, fit: 0.35 };
  const resMech = FoundryCore.inspect(pMechBad);
  assert.ok(resMech.errors.some(e => e.includes('portWidth') || e.includes('mechanical')), 'Invalid portWidth rejected');

  const pMechHigh = FoundryCore.defaults();
  pMechHigh.mechanical = { port: true, portWidth: 12, portHeight: 7, portBottom: 25, fit: 0.35 }; // portBottom > height (22)
  const resHigh = FoundryCore.inspect(pMechHigh);
  assert.ok(resHigh.errors.some(e => e.includes('portBottom') || e.includes('mechanical')), 'Port bottom exceeding height rejected');
}

// 10. Canonical normalization and round-trip idempotency
{
  const p = FoundryCore.defaults();
  const n1 = FoundryCore.normalize(p);
  const n2 = FoundryCore.normalize(n1);
  assert.deepEqual(n1, n2, 'Normalization must be idempotent');
  assert.equal(JSON.stringify(n1), JSON.stringify(n2), 'JSON round-trip identical');
}

// 11. Prototype pollution defense
{
  const evilPayload = {
    schema: 1,
    board: 'esp32-devkit-classic',
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 22,
    parts: [],
    mechanical: { port: true, constructor: 'polluted' }
  };
  Object.defineProperty(evilPayload.mechanical, '__proto__', {
    value: { polluted: true },
    enumerable: true,
    configurable: true
  });
  const normalized = FoundryCore.normalize(evilPayload);
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must not be polluted');
  assert.equal(Object.hasOwn(normalized.mechanical, 'constructor'), false, 'constructor key must be stripped from subobjects');
  assert.equal(Object.hasOwn(normalized.mechanical, '__proto__'), false, '__proto__ key must be stripped from subobjects');
}

// 12. UX-R1-002 falsification: strict JSON import validation rejects null, non-object, empty {}, or wrong-schema payloads
{
  const invalidPayloads = [
    null,
    42,
    'not-an-object',
    [],
    {},
    { parts: 'not-an-array' },
    { board: 'esp32-devkit-classic', boardWidth: 'wide', boardLength: 52, clearance: 6, wall: 2, height: 22, parts: [] },
    { board: 'esp32-devkit-classic', boardWidth: 28, boardLength: 52, clearance: 6, wall: 2, height: 22 },
    { schema: 1, board: 'esp32-devkit-classic', parts: [] }
  ];
  for (const bad of invalidPayloads) {
    assert.throws(
      () => FoundryCore.parseImport(bad),
      /Invalid|Missing|schema|parts|dimensions/i,
      `FoundryCore.parseImport must reject invalid payload: ${JSON.stringify(bad)}`
    );
  }
  const valid = FoundryCore.parseImport(FoundryCore.defaults());
  assert.equal(valid.board, 'esp32-devkit-classic');
}

// 13. ARB-R4-002 falsification: migrate() must not pass (item, index, array) to safeClone via .map(safeClone)
{
  assert.doesNotThrow(
    () => FoundryCore.migrate({ schema: 1, board: 'esp32-devkit-classic', parts: [[null]] }),
    'FoundryCore.migrate must not falsely throw depth-guard Error on parts: [[null]]'
  );
  // Ensure depth guard still fires when parts has multiple elements and deep nesting
  let deep = { leaf: 1 };
  for (let i = 0; i < 80; i++) deep = { nested: deep };
  assert.throws(
    () => FoundryCore.migrate({ schema: 1, board: 'esp32-devkit-classic', parts: [{ id: 'a' }, { id: 'b', deep }] }),
    err => err instanceof Error && !(err instanceof RangeError) && /depth/i.test(err.message),
    'FoundryCore.migrate must enforce maxDepth=64 on multi-element parts array'
  );
}

// 14. ARB-R6-001 falsification: parseImport/inspect must validate caliperScale bounds [0.8, 1.2] and finiteness
{
  const badScales = [
    { x: 999, y: -5, z: 1 },
    { x: NaN, y: 1, z: 1 },
    { x: 1, y: Infinity, z: 1 },
    { x: 0.79, y: 1, z: 1 },
    { x: 1, y: 1, z: 1.21 },
    { x: '1.0', y: 1, z: 1 }
  ];
  for (const caliperScale of badScales) {
    assert.throws(
      () => FoundryCore.parseImport({ ...FoundryCore.defaults(), caliperScale }),
      /caliperScale/i,
      `FoundryCore.parseImport must reject invalid caliperScale: ${JSON.stringify(caliperScale)}`
    );
  }
  const okProj = FoundryCore.parseImport({ ...FoundryCore.defaults(), caliperScale: { x: 1.01, y: 0.99, z: 1.0 } });
  assert.deepEqual(okProj.caliperScale, { x: 1.01, y: 0.99, z: 1.0 });
}

// 15. SEC-R8-006 falsification: migrate() must fail closed on invalid schema values (consistent with DimensionCore/MotionScopeSchema/SpatialCore)
{
  const invalidSchemas = [-1, 2, '1', NaN, null, {}];
  for (const bad of invalidSchemas) {
    assert.throws(
      () => FoundryCore.migrate({ schema: bad, board: 'esp32-devkit-classic', parts: [] }),
      /schema/i,
      `FoundryCore.migrate must reject invalid schema=${JSON.stringify(bad)}`
    );
  }
  assert.equal(FoundryCore.migrate({ board: 'esp32-devkit-classic', parts: [] }).schema, 1);
  assert.equal(FoundryCore.migrate({ schema: undefined, board: 'esp32-devkit-classic', parts: [] }).schema, 1);
  assert.equal(FoundryCore.migrate({ schema: 0, board: 'esp32-devkit-classic', parts: [] }).schema, 1);
  assert.equal(FoundryCore.migrate({ schema: 1, board: 'esp32-devkit-classic', parts: [] }).schema, 1);
}

// 16. ARB-R12-003 falsification: parseImport() and inspect() must reject non-plain-object mechanical
{
  const base = FoundryCore.defaults();
  for (const badMech of [[], 'invalid', 123, true, null]) {
    assert.throws(
      () => FoundryCore.parseImport({ ...base, mechanical: badMech }),
      /mechanical/i,
      `ARB-R12-003: parseImport() must reject mechanical=${JSON.stringify(badMech)}`
    );
    const res = FoundryCore.inspect({ ...base, mechanical: badMech });
    assert.ok(
      res.errors.some(e => /mechanical/i.test(e)),
      `ARB-R12-003: inspect() must report error for mechanical=${JSON.stringify(badMech)}, got ${JSON.stringify(res.errors)}`
    );
  }
  const omitted = { ...base };
  delete omitted.mechanical;
  assert.doesNotThrow(() => FoundryCore.parseImport(omitted), 'ARB-R12-003: parseImport() must accept omitted mechanical');
  assert.equal(FoundryCore.inspect(omitted).errors.length, 0, 'ARB-R12-003: inspect() must accept omitted mechanical');
  const validObj = { ...base, mechanical: { port: true, fit: 0.35 } };
  assert.doesNotThrow(() => FoundryCore.parseImport(validObj), 'ARB-R12-003: parseImport() must accept plain-object mechanical');
  assert.equal(FoundryCore.inspect(validObj).errors.length, 0, 'ARB-R12-003: inspect() must accept plain-object mechanical');
}

// 17. SCI-R13-02 / ARB-R13-003 falsification: parseImport() and inspect() must reject non-array mechanical.buttonApertures
{
  const base = FoundryCore.defaults();
  for (const badAps of [{ x: 22, y: 34, diameter: 6 }, 'bad', 123, true]) {
    assert.throws(
      () => FoundryCore.parseImport({ ...base, mechanical: { port: true, buttonApertures: badAps } }),
      /buttonApertures/i,
      `SCI-R13-02: parseImport() must reject non-array mechanical.buttonApertures=${JSON.stringify(badAps)}`
    );
    const res = FoundryCore.inspect({ ...base, mechanical: { port: true, buttonApertures: badAps } });
    assert.ok(
      res.errors.some(e => /buttonApertures/i.test(e)),
      `SCI-R13-02: inspect() must report error for non-array mechanical.buttonApertures=${JSON.stringify(badAps)}`
    );
  }
}

// 18. ARB-R13-004 falsification: parseImport(), inspect(), and migrate() enforce plain-object layoutSettings
{
  const base = FoundryCore.defaults();
  for (const badLS of ['bad', 123, true, [], null]) {
    assert.throws(
      () => FoundryCore.parseImport({ ...base, layoutSettings: badLS }),
      /layoutSettings/i,
      `ARB-R13-004: parseImport() must reject layoutSettings=${JSON.stringify(badLS)}`
    );
    const res = FoundryCore.inspect({ ...base, layoutSettings: badLS });
    assert.ok(
      res.errors.some(e => /layoutSettings/i.test(e)),
      `ARB-R13-004: inspect() must report error for layoutSettings=${JSON.stringify(badLS)}`
    );
    const mig = FoundryCore.migrate({ ...base, layoutSettings: badLS });
    assert.equal(
      mig.layoutSettings,
      undefined,
      `ARB-R13-004: migrate() must drop non-plain-object layoutSettings=${JSON.stringify(badLS)}`
    );
  }
  const validLS = { ...base, layoutSettings: { autoArrange: true } };
  assert.doesNotThrow(() => FoundryCore.parseImport(validLS), 'ARB-R13-004: parseImport() must accept plain-object layoutSettings');
  assert.equal(FoundryCore.inspect(validLS).errors.length, 0, 'ARB-R13-004: inspect() must accept plain-object layoutSettings');
  assert.deepEqual(FoundryCore.migrate(validLS).layoutSettings, { autoArrange: true });
}

// 19. UX-PR73-R3-001 / SCI-PR73-R3-003 / ARB-PR73-R3-002 falsification:
// FoundryCore.inspect() and parseImport() must run EnclosureMesh.validateMechanical() even when p.mechanical is omitted
{
  const invalidPlacements = [
    { inside: true, x: 0, z: 0, actuatorPath: 6, aperture: 1e-5 },
    { inside: true, x: 0, z: 0, actuatorPath: 1e-5 },
    { inside: true, x: 0, z: 0, actuatorPath: -5 },
    { inside: true, x: 'bad', z: 0, actuatorPath: 6 },
    { inside: true, x: 50, z: 0, actuatorPath: 6 }
  ];

  for (const placement of invalidPlacements) {
    const pWithoutMech = FoundryCore.defaults();
    delete pWithoutMech.mechanical;
    pWithoutMech.parts = [
      { id: 'btn1', type: 'button', pin: 19, placement }
    ];
    const insp = FoundryCore.inspect(pWithoutMech);
    assert.ok(
      insp.errors.length > 0,
      `UX-PR73-R3-001: inspect() must report errors when mechanical is omitted for invalid placement ${JSON.stringify(placement)}`
    );
    assert.throws(
      () => FoundryCore.parseImport(pWithoutMech),
      /Invalid|aperture|actuatorPath|cavity|placement/i,
      `UX-PR73-R3-001: parseImport() must reject omitted-mechanical project with invalid placement ${JSON.stringify(placement)}`
    );
  }
}

// 20. PR #73 R5 falsification (UX-PR73-R4-001, SEC-PR73-R4-002, SEC-PR73-R4-004, SCI-PR73-R4-004, ARB-PR73-R4-004/005):
// Strict isPlainObj (rejects Date/RegExp/Map/Set), safeStr on null-proto schema/board, placement bounds, conflicting diameter/width, duplicate IDs, dual actuatorPath+OOB aperture
{
  const EnclosureMesh = require('./enclosure-mesh.js');
  const base = FoundryCore.defaults();

  // 1. Non-plain built-in object instances (Date, RegExp, Map, Set) rejected for mechanical, layoutSettings, caliperScale
  for (const field of ['mechanical', 'layoutSettings', 'caliperScale']) {
    for (const badObj of [new Date(), /abc/, new Map(), new Set()]) {
      assert.throws(
        () => FoundryCore.parseImport({ ...base, [field]: badObj }),
        new RegExp(field, 'i'),
        `SEC-PR73-R4-002: parseImport() must reject ${badObj.constructor.name} for ${field}`
      );
      const insp = FoundryCore.inspect({ ...base, [field]: badObj });
      assert.ok(
        insp.errors.some(e => new RegExp(field, 'i').test(e)),
        `SEC-PR73-R4-002: inspect() must reject ${badObj.constructor.name} for ${field}`
      );
      const mig = FoundryCore.migrate({ ...base, [field]: badObj });
      assert.strictEqual(
        mig[field],
        undefined,
        `SEC-PR73-R4-002: migrate() must drop ${badObj.constructor.name} for ${field}`
      );
    }
  }

  // 2. Null-prototype schema/board must not throw TypeError in inspect()
  assert.doesNotThrow(() => {
    const r1 = FoundryCore.inspect({ ...base, schema: Object.create(null) });
    assert.ok(r1.errors.length > 0);
    const r2 = FoundryCore.inspect({ ...base, board: Object.create(null) });
    assert.ok(r2.errors.length > 0);
  }, 'SEC-PR73-R4-002: inspect() must safely format null-prototype schema/board');

  // 3. Placement dimension validation in FoundryCore.inspect() (UX-PR73-R4-001)
  const badPlacements = [
    'not-an-object',
    new Date(),
    { inside: 'yes' },
    { inside: true, turn: 'yes' },
    { inside: true, w: 0.1 },
    { inside: true, h: 200 },
    { inside: true, x: 300 },
    { inside: true, z: 0, y: -10 } // 3D negative elevation rejected
  ];
  for (const pl of badPlacements) {
    const p = { ...base, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: pl }] };
    assert.ok(
      FoundryCore.inspect(p).errors.length > 0,
      `UX-PR73-R4-001: inspect() must reject invalid placement ${String(pl)}`
    );
  }
  // Legacy 2D negative y offset (z omitted) MUST still be accepted
  const p2D = { ...base, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, y: -5, w: 6, l: 6, h: 5 } }] };
  assert.strictEqual(FoundryCore.inspect(p2D).errors.length, 0, 'UX-PR73-R4-001: legacy 2D negative y offset (z omitted) must remain accepted');

  // 4. ARB-PR73-R4-004: conflicting diameter/width, duplicate buttonApertures IDs, and dual actuatorPath + OOB aperture rejected in EnclosureMesh & FoundryCore
  const pConflict = { ...base, mechanical: { port: true, buttonAperture: { diameter: 6, width: 8 } } };
  assert.strictEqual(EnclosureMesh.validateMechanical(pConflict).ok, false, 'EnclosureMesh must reject conflicting diameter/width');
  assert.ok(FoundryCore.inspect(pConflict).errors.length > 0, 'FoundryCore.inspect must reject conflicting diameter/width');

  const pDup = {
    ...base,
    mechanical: {
      port: true,
      buttonApertures: [{ id: 'dup', x: 16, y: 34, diameter: 6 }, { id: 'dup', x: 28, y: 34, diameter: 6 }]
    }
  };
  assert.strictEqual(EnclosureMesh.validateMechanical(pDup).ok, false, 'EnclosureMesh must reject duplicate buttonApertures IDs');
  assert.ok(FoundryCore.inspect(pDup).errors.length > 0, 'FoundryCore.inspect must reject duplicate buttonApertures IDs');

  const pDualOob = {
    ...base,
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6, aperture: { x: 999, y: 999, diameter: 6 } } }]
  };
  assert.strictEqual(EnclosureMesh.validateMechanical(pDualOob).ok, false, 'EnclosureMesh must reject dual actuatorPath + out-of-cavity aperture');
  assert.ok(FoundryCore.inspect(pDualOob).errors.length > 0, 'FoundryCore.inspect must reject dual actuatorPath + out-of-cavity aperture');
}

// 21. PR #73 R6 falsification (SEC-PR73-R5-002/003/007, ARB-PR73-R5-006/007, SCI-PR73-R5-003, UX-PR73-R5-001/003):
// Cross-realm isPlainObj, nested non-plain rejection in parseImport before migrate, layoutSettings/rotation/keepouts validation, EnclosureMesh safeStr, and EnclosureMesh-absent fallback parity
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const EnclosureMesh = require('./enclosure-mesh.js');
  const base = FoundryCore.defaults();

  // 1. Cross-realm plain object accepted; cross-realm Date rejected
  const crossMech = vm.runInNewContext('({ port: true, fit: 0.35 })');
  assert.doesNotThrow(() => FoundryCore.parseImport({ ...base, mechanical: crossMech }), 'Cross-realm plain object must be accepted');
  const crossDate = vm.runInNewContext('new Date()');
  assert.throws(() => FoundryCore.parseImport({ ...base, mechanical: crossDate }), /mechanical|plain/i, 'Cross-realm Date must be rejected');

  // 2. SEC-PR73-R5-003 / ARB-PR73-R5-006: nested non-plain objects inside parts/placement/buttonAperture rejected by parseImport BEFORE migrate
  const nestedBadPayloads = [
    { ...base, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, actuatorPath: new Date() } }] },
    { ...base, mechanical: { port: true, buttonAperture: /regex/ } },
    { ...base, mechanical: { port: true, buttonApertures: [new Map()] } },
    { ...base, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: new Set() }] }
  ];
  for (const payload of nestedBadPayloads) {
    assert.throws(
      () => FoundryCore.parseImport(payload),
      /plain|object|invalid|Date|RegExp|Map|Set/i,
      'SEC-PR73-R5-003: parseImport must reject nested non-plain JSON values before migrate()'
    );
  }

  // 3. UX-PR73-R5-001: layoutSettings, placement.rotation/yaw/keepouts validation in FoundryCore.inspect()
  const badLayoutCases = [
    { layoutSettings: { gap: -1 } },
    { layoutSettings: { gap: 15 } },
    { layoutSettings: { boardHeight: 0.5 } },
    { layoutSettings: { boardLift: 25 } },
    { layoutSettings: { enableRfKeepout: 'yes' } }
  ];
  for (const ov of badLayoutCases) {
    assert.ok(FoundryCore.inspect({ ...base, ...ov }).errors.length > 0, `UX-PR73-R5-001: invalid ${JSON.stringify(ov)} must fail inspect()`);
  }
  const badPartExtras = [
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, rotation: [0, 90] } },
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, rotation: [0, NaN, 0] } },
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, yaw: Infinity } },
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, keepouts: 'bad' } },
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, keepouts: [{ size: [-1, 5, 5], offset: [0, 0, 0] }] } },
    { id: 'btn1', type: 'button', pin: 19, keepouts: [{ size: [5, 5, 5], offset: [0, NaN, 0] }] }
  ];
  for (const part of badPartExtras) {
    assert.ok(FoundryCore.inspect({ ...base, parts: [part] }).errors.length > 0, `UX-PR73-R5-001: invalid part extra ${JSON.stringify(part)} must fail inspect()`);
  }
  // Valid keepouts & rotation must pass
  const validWithKeepouts = {
    ...base,
    layoutSettings: { gap: 1, boardHeight: 9, boardLift: 3, enableRfKeepout: true },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, y: 2, z: 0, rotation: [0, 90, 0], keepouts: [{ size: [6, 6, 4], offset: [0, 0, 0] }] } }]
  };
  assert.strictEqual(FoundryCore.inspect(validWithKeepouts).errors.length, 0, 'Valid layoutSettings/rotation/keepouts must pass inspect()');

  // 4. SEC-PR73-R5-002 / ARB-PR73-R5-007: EnclosureMesh safeStr with null-prototype part.id and Date placement
  assert.doesNotThrow(() => {
    const r = EnclosureMesh.validateMechanical({
      ...base,
      parts: [{ id: Object.create(null), type: 'button', pin: 19, placement: { inside: true, x: 'bad', actuatorPath: 6 } }]
    });
    assert.strictEqual(r.ok, false);
  }, 'SEC-PR73-R5-002: EnclosureMesh.validateMechanical must not throw TypeError on null-prototype part.id');
  assert.strictEqual(
    EnclosureMesh.validateMechanical({ ...base, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: new Date() }] }).ok,
    false,
    'ARB-PR73-R5-007: EnclosureMesh must reject Date part.placement'
  );

  // 5. SCI-PR73-R5-003 / SEC-PR73-R5-007 / UX-PR73-R5-003: FoundryCore fallback parity when EnclosureMesh is absent
  const coreSrc = fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8');
  const sandbox = { module: { exports: {} }, exports: {}, globalThis: {} };
  vm.runInNewContext(coreSrc, sandbox);
  const StandaloneCore = sandbox.module.exports;

  // Default port rim-clearance violation (height=12 with omitted mechanical -> default portBottom=4 + portHeight=8 = 12 > 12-1=11!)
  const pThin = { ...StandaloneCore.defaults(), height: 12 };
  delete pThin.mechanical;
  assert.ok(StandaloneCore.inspect(pThin).errors.length > 0, 'UX-PR73-R5-003: fallback must reject default port rim-clearance violation at height=12 when mechanical omitted');

  // Fallback >20 buttonApertures, duplicate trimmed IDs, conflicting diameter/width, and overlapping pinch
  const pFallbackDup = {
    ...StandaloneCore.defaults(),
    mechanical: { port: true, buttonApertures: [{ id: 'a1', x: 16, y: 34, diameter: 6 }, { id: ' a1 ', x: 28, y: 34, diameter: 6 }] }
  };
  assert.ok(StandaloneCore.inspect(pFallbackDup).errors.length > 0, 'Fallback must reject trimmed duplicate buttonApertures IDs');

  const pFallbackOverlap = {
    ...StandaloneCore.defaults(),
    mechanical: { port: true, buttonApertures: [{ id: 'a1', x: 22, y: 34, diameter: 6 }, { id: 'a2', x: 23, y: 34, diameter: 6 }] }
  };
  assert.ok(StandaloneCore.inspect(pFallbackOverlap).errors.length > 0, 'Fallback must reject overlapping buttonApertures');

  const pFallbackConflict = {
    ...StandaloneCore.defaults(),
    mechanical: { port: true, buttonAperture: { diameter: 6, width: 8 } }
  };
  assert.ok(StandaloneCore.inspect(pFallbackConflict).errors.length > 0, 'Fallback must reject conflicting singular buttonAperture diameter/width');
}

// 22. PR #73 R7 falsification (ARB-PR73-R6-003/004/009, SEC-PR73-R6-003/004/005, SCI-PR73-R6-006/007, UX-PR73-R6-001):
// Hardened isPlainObj (reparented Date, Object.create(Object.create(null)), class extends null, throwing Symbol.toStringTag),
// function/Symbol/BigInt rejection, depth-50 shared binary DAG (< 10 ms) & cycle rejection, lipDepth/lipWidth bounds, and conflicting dual actuatorPath+aperture
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const EnclosureMesh = require('./enclosure-mesh.js');
  const FoundryLayout = require('./layout.js');
  const base = FoundryCore.defaults();

  // 1. Reparented Date, double-null-proto, class extends null, and throwing Symbol.toStringTag rejected cleanly
  const reparentedDate = Object.setPrototypeOf(new Date(), null);
  const doubleNull = Object.create(Object.create(null));
  class NullClass extends null { constructor() { return Object.create(new.target.prototype); } }
  const nullInst = new NullClass();
  const throwingTag = { get [Symbol.toStringTag]() { throw new Error('tag boom'); }, toString() { throw new Error('str boom'); } };
  for (const [label, obj] of [['reparented Date', reparentedDate], ['double-null', doubleNull], ['class extends null', nullInst], ['throwing tag', throwingTag]]) {
    assert.throws(() => FoundryCore.parseImport({ ...base, mechanical: obj }), /mechanical|plain|object/i, `SEC-PR73-R6-004: parseImport must reject ${label}`);
    assert.doesNotThrow(() => {
      const r = FoundryCore.inspect({ ...base, mechanical: obj });
      assert.ok(r.errors.length > 0, `SEC-PR73-R6-004: inspect must fail for ${label}`);
    });
  }

  // 2. ARB-PR73-R6-003: function, Symbol, BigInt rejected by parseImport
  for (const [label, val] of [['function', () => {}], ['symbol', Symbol('s')], ['bigint', 42n]]) {
    assert.throws(
      () => FoundryCore.parseImport({ ...base, mechanical: { port: true, extra: val } }),
      /invalid|unsupported|type|JSON/i,
      `ARB-PR73-R6-003: parseImport must reject ${label}`
    );
  }

  // 3. SEC-PR73-R6-003: Depth-50 shared binary DAG completes in < 20 ms (no exponential blowup) and cyclic object rejected cleanly
  let node = { leaf: 1 };
  for (let i = 0; i < 50; i++) node = { a: node, b: node };
  const t0 = performance.now();
  assert.doesNotThrow(() => FoundryCore.parseImport({ ...base, layoutSettings: { gap: 1, meta: node } }), 'Depth-50 shared DAG must succeed');
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 50, `SEC-PR73-R6-003: depth-50 shared DAG took ${elapsedMs.toFixed(1)} ms (must be O(N), < 50 ms)`);

  const cyclic = { port: true };
  cyclic.self = cyclic;
  assert.throws(() => FoundryCore.parseImport({ ...base, mechanical: cyclic }), /cycle|circular|depth/i, 'SEC-PR73-R6-003: cyclic object must be rejected');

  // 4. UX-PR73-R6-001 / ARB-PR73-R6-009(1): lipDepth and lipWidth strictly validated in (0, 20] in FoundryCore & FoundryLayout
  for (const badLS of [{ lipDepth: 0 }, { lipDepth: -5 }, { lipDepth: 25 }, { lipDepth: 'bad' }, { lipWidth: 0 }, { lipWidth: -1 }, { lipWidth: 'bad' }]) {
    const pBad = { ...base, layoutSettings: badLS };
    assert.ok(FoundryCore.inspect(pBad).errors.length > 0, `UX-PR73-R6-001: inspect must reject ${JSON.stringify(badLS)}`);
    assert.throws(() => FoundryLayout.bounds(pBad), /Invalid/i, `UX-PR73-R6-001: FoundryLayout.bounds must reject ${JSON.stringify(badLS)}`);
  }
  assert.strictEqual(FoundryCore.inspect({ ...base, layoutSettings: { lipDepth: 2, lipWidth: 2 } }).errors.length, 0);

  // 5. ARB-PR73-R6-004 / SCI-PR73-R6-006: conflicting dual actuatorPath + aperture rejected in EnclosureMesh, FoundryCore, and standalone fallback
  const pDualDiff = {
    ...base,
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6, aperture: 8 } }]
  };
  assert.strictEqual(EnclosureMesh.validateMechanical(pDualDiff).ok, false, 'EnclosureMesh must reject conflicting dual actuatorPath/aperture');
  assert.ok(FoundryCore.inspect(pDualDiff).errors.length > 0, 'FoundryCore.inspect must reject conflicting dual actuatorPath/aperture');

  const coreSrc = fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8');
  const sandbox = { module: { exports: {} }, exports: {}, globalThis: {} };
  vm.runInNewContext(coreSrc, sandbox);
  const StandaloneCore = sandbox.module.exports;
  assert.ok(StandaloneCore.inspect(pDualDiff).errors.length > 0, 'Standalone fallback must reject conflicting dual actuatorPath/aperture');
}

// 23. PR #73 R8 falsification (SEC-PR73-R7-001/002, SCI-PR73-R7-002/003, UX-PR73-R7-001, ARB-PR73-R7-006/007):
// Reparented Map/Set/Uint8Array/Promise/URL, forged foreign-like prototype, Symbol.toStringTag-spoofed Date,
// lipDepth/lipWidth 1e-7 parity, FoundryLayout.bounds invalid wall & safeClone DAG/cycle, and height-memoized maxDepth DAG check
{
  const FoundryLayout = require('./layout.js');
  const base = FoundryCore.defaults();

  // 1. SEC-PR73-R7-001 & SCI-PR73-R7-002: reparented built-ins, forged foreign proto, Symbol.toStringTag-spoofed Date rejected
  const forgedProto = Object.create(null);
  Object.defineProperty(forgedProto, 'hasOwnProperty', { value: () => false });
  Object.defineProperty(forgedProto, 'isPrototypeOf', { value: () => false });
  const forgedObj = Object.create(forgedProto);
  const spoofDate = Object.defineProperty(new Date(), Symbol.toStringTag, { value: 'Object' });
  const repMap = Object.setPrototypeOf(new Map(), Object.prototype);
  const repSet = Object.setPrototypeOf(new Set(), null);
  const repU8 = Object.setPrototypeOf(new Uint8Array(4), Object.prototype);
  const repProm = Object.setPrototypeOf(Promise.resolve(1), Object.prototype);
  const repURL = Object.setPrototypeOf(new URL('https://example.invalid'), Object.prototype);
  for (const [label, bad] of [
    ['forged foreign proto', forgedObj],
    ['Symbol.toStringTag-spoofed Date', spoofDate],
    ['reparented Map', repMap],
    ['reparented Set', repSet],
    ['reparented Uint8Array', repU8],
    ['reparented Promise', repProm],
    ['reparented URL', repURL]
  ]) {
    assert.throws(() => FoundryCore.parseImport({ ...base, mechanical: bad }), /mechanical|plain|object/i, `SEC-PR73-R7-001: parseImport must reject ${label}`);
    assert.ok(FoundryCore.inspect({ ...base, mechanical: bad }).errors.length > 0, `SEC-PR73-R7-001: inspect must reject ${label}`);
  }

  // 2. UX-PR73-R7-001 / SCI-PR73-R7-003 / ARB-PR73-R7-006: lipDepth/lipWidth = 1e-7 rejected identically in FoundryCore & FoundryLayout
  for (const badLS of [{ lipDepth: 1e-7 }, { lipWidth: 1e-7 }]) {
    assert.ok(FoundryCore.inspect({ ...base, layoutSettings: badLS }).errors.length > 0, `UX-PR73-R7-001: inspect must reject ${JSON.stringify(badLS)}`);
    assert.throws(() => FoundryLayout.bounds({ ...base, layoutSettings: badLS }), /Invalid/i, `UX-PR73-R7-001: FoundryLayout.bounds must reject ${JSON.stringify(badLS)}`);
  }

  // 3. ARB-PR73-R7-007: FoundryLayout.bounds rejects own invalid wall; FoundryLayout.pack/safeClone handles DAG & rejects cycles
  for (const badWall of ['bad', 0.5, NaN, undefined]) {
    assert.throws(() => FoundryLayout.bounds({ ...base, wall: badWall }), /Invalid/i, `ARB-PR73-R7-007: FoundryLayout.bounds must reject wall=${String(badWall)}`);
  }
  const cycLayout = { ...base, layoutSettings: { gap: 1 } };
  cycLayout.layoutSettings.self = cycLayout.layoutSettings;
  assert.throws(() => FoundryLayout.pack(cycLayout), /circular|cycle|depth/i, 'ARB-PR73-R7-007: FoundryLayout.pack must reject cyclic project');

  // 4. SEC-PR73-R7-002: height-memoized maxDepth check rejects depth-50 chain shared at depth 30 (30 + 50 > 64) while depth-50 binary DAG passes < 20 ms
  let chain50 = { leaf: 1 };
  for (let i = 0; i < 50; i++) chain50 = { next: chain50 };
  let deepPrefix = { ref: chain50 };
  for (let i = 0; i < 30; i++) deepPrefix = { next: deepPrefix };
  // First branch visits chain50 at depth 3 (3 + 51 = 54 <= 64); second branch re-visits chain50 at depth 33 (33 + 51 = 84 > 64 -> MUST THROW!)
  assert.throws(
    () => FoundryCore.parseImport({ ...base, layoutSettings: { gap: 1, first: chain50, second: deepPrefix } }),
    /depth/i,
    'SEC-PR73-R7-002: shared depth-50 chain revisited at depth 30+ must exceed maxDepth=64 and throw'
  );
}

// 24. PR #73 R9 falsification (Items 2, 3, 5):
// Hardened isPlainObj (Proxy traps, silent Proxy, bound-fn/comment forged protos, platform slots in Node & browser VM),
// subtree-height safeClone in migrate() & pack() + binary DAG < 50 ms, prototype-inherited wall & non-plain layoutSettings/mechanical in FoundryLayout.bounds()
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const FoundryLayout = require('./layout.js');
  const base = FoundryCore.defaults();

  // 1. Item 2: Node-mode hardened isPlainObj cases
  const throwingProxy = new Proxy({}, {
    getPrototypeOf() { throw new Error('proxy trap boom'); },
    getOwnPropertyDescriptor() { throw new Error('proxy trap boom'); },
    get() { throw new Error('proxy trap boom'); }
  });
  const silentProxy = new Proxy({}, {});
  const proxyRepDate = new Proxy(Object.setPrototypeOf(new Date(), null), {});

  const boundProto = Object.create(null);
  const boundCtor = Object.bind(null);
  Object.defineProperty(boundProto, 'hasOwnProperty', { value: Object.prototype.hasOwnProperty });
  Object.defineProperty(boundProto, 'constructor', { value: boundCtor });
  const boundForged = Object.create(boundProto);

  const commentProto = Object.create(null);
  function FakeObject() { /* [native code] */ }
  Object.defineProperty(FakeObject, 'name', { value: 'Object' });
  Object.defineProperty(FakeObject, 'prototype', { value: commentProto, writable: false, enumerable: false, configurable: false });
  FakeObject.getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
  Object.defineProperty(commentProto, 'hasOwnProperty', { value: Object.prototype.hasOwnProperty });
  Object.defineProperty(commentProto, 'constructor', { value: FakeObject });
  const commentForged = Object.create(commentProto);

  const resolvedProm = Object.setPrototypeOf(Promise.resolve(1), null);
  const rejectedProm = Promise.reject(new Error('r9 expected rejection'));
  rejectedProm.catch(() => {});
  Object.setPrototypeOf(rejectedProm, null);

  const badNodeObjects = [
    ['throwing Proxy', throwingProxy],
    ['silent Proxy', silentProxy],
    ['Proxy wrapping reparented Date', proxyRepDate],
    ['bound-function forged proto', boundForged],
    ['comment forged Object proto', commentForged],
    ['reparented WeakRef', Object.setPrototypeOf(new WeakRef({}), null)],
    ['reparented FinalizationRegistry', Object.setPrototypeOf(new FinalizationRegistry(() => {}), null)],
    ['reparented URLSearchParams', Object.setPrototypeOf(new URLSearchParams(), null)],
    ['reparented SharedArrayBuffer', Object.setPrototypeOf(new SharedArrayBuffer(4), null)],
    ['reparented resolved Promise', resolvedProm],
    ['reparented rejected Promise', rejectedProm],
    ['reparented Generator', Object.setPrototypeOf((function* () {})(), null)],
    ['reparented Blob', Object.setPrototypeOf(new Blob([]), null)],
    ['reparented Headers', Object.setPrototypeOf(new Headers(), null)],
    ['reparented FormData', Object.setPrototypeOf(new FormData(), null)],
    ['reparented AbortController', Object.setPrototypeOf(new AbortController(), null)],
    ['reparented AbortSignal', Object.setPrototypeOf(new AbortController().signal, null)],
    ['reparented TextEncoder', Object.setPrototypeOf(new TextEncoder(), null)],
    ['reparented TextDecoder', Object.setPrototypeOf(new TextDecoder(), null)]
  ];
  for (const [label, bad] of badNodeObjects) {
    assert.throws(
      () => FoundryCore.parseImport({ ...base, mechanical: bad }),
      /mechanical|plain|object/i,
      `R9 Item 2 (Node): parseImport must reject ${label}`
    );
    assert.doesNotThrow(() => {
      const r = FoundryCore.inspect({ ...base, mechanical: bad });
      assert.ok(r.errors.length > 0, `R9 Item 2 (Node): inspect must reject ${label}`);
    }, `R9 Item 2 (Node): inspect must not throw on ${label}`);
  }
  // Genuine cross-realm plain object must still pass
  assert.doesNotThrow(() => FoundryCore.parseImport({ ...base, mechanical: vm.runInNewContext('({ port: true })') }));

  // 2. Item 2: Browser-mode VM load of foundry/core.js with `require` omitted
  const coreSrc = fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8');
  const browserSandbox = {
    structuredClone,
    module: { exports: {} },
    exports: {},
    globalThis: {},
    URL,
    URLSearchParams,
    Blob,
    Headers,
    FormData,
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    SharedArrayBuffer,
    WeakRef,
    FinalizationRegistry
  };
  vm.runInNewContext(coreSrc, browserSandbox);
  const BrowserCore = browserSandbox.module.exports;
  const bBase = BrowserCore.defaults();
  for (const [label, bad] of [
    ['throwing Proxy', throwingProxy],
    ['bound-function forged proto', boundForged],
    ['comment forged Object proto', commentForged],
    ['reparented WeakRef', Object.setPrototypeOf(new WeakRef({}), null)],
    ['reparented FinalizationRegistry', Object.setPrototypeOf(new FinalizationRegistry(() => {}), null)],
    ['reparented URLSearchParams', Object.setPrototypeOf(new URLSearchParams(), null)],
    ['reparented SharedArrayBuffer', Object.setPrototypeOf(new SharedArrayBuffer(4), null)],
    ['reparented resolved Promise', resolvedProm],
    ['reparented rejected Promise', rejectedProm],
    ['reparented Generator', Object.setPrototypeOf((function* () {})(), null)],
    ['reparented Blob', Object.setPrototypeOf(new Blob([]), null)],
    ['reparented Headers', Object.setPrototypeOf(new Headers(), null)],
    ['reparented AbortController', Object.setPrototypeOf(new AbortController(), null)]
  ]) {
    assert.throws(
      () => BrowserCore.parseImport({ ...bBase, mechanical: bad }),
      /mechanical|plain|object/i,
      `R9 Item 2 (Browser VM): parseImport must reject ${label}`
    );
  }
  assert.doesNotThrow(() => BrowserCore.parseImport({ ...bBase, mechanical: vm.runInNewContext('({ port: true })') }), 'Browser VM must still accept cross-realm plain object');

  // 3. Item 3: Subtree-height safeClone in BOTH FoundryCore.migrate() and FoundryLayout.pack() + depth-50 binary DAG < 50 ms
  let chain50 = { leaf: 1 };
  for (let i = 0; i < 50; i++) chain50 = { next: chain50 };
  let deepPrefix = { ref: chain50 };
  for (let i = 0; i < 30; i++) deepPrefix = { next: deepPrefix };
  const deepSharedProj = { ...base, layoutSettings: { gap: 1, first: chain50, second: deepPrefix } };
  assert.throws(() => FoundryCore.migrate(deepSharedProj), /depth/i, 'R9 Item 3: FoundryCore.migrate must reject depth-50 chain revisited at depth 30');
  assert.throws(() => FoundryLayout.pack(deepSharedProj), /depth/i, 'R9 Item 3: FoundryLayout.pack must reject depth-50 chain revisited at depth 30');

  let binDag = { leaf: 1 };
  for (let i = 0; i < 50; i++) binDag = { a: binDag, b: binDag };
  const dagProj = { ...base, layoutSettings: { gap: 1, dag: binDag } };
  const tDag0 = performance.now();
  const parsedDag = FoundryCore.parseImport(dagProj);
  const migratedDag = FoundryCore.migrate(dagProj);
  const packedDag = FoundryLayout.pack(dagProj);
  const dagMs = performance.now() - tDag0;
  assert.ok(parsedDag && migratedDag && packedDag && dagMs < 150, `R9 Item 3: depth-50 binary DAG across parseImport+migrate+pack took ${dagMs.toFixed(1)} ms (must be < 150 ms)`);

  // 4. Item 5: Prototype-inherited wall and non-plain layoutSettings/mechanical rejected by FoundryLayout.bounds()
  const inheritedWallProj = Object.create({ ...base, wall: 0.5 });
  assert.throws(() => FoundryLayout.bounds(inheritedWallProj), /Invalid/i, 'R9 Item 5: FoundryLayout.bounds must reject prototype-inherited wall=0.5');
  for (const badObj of [new Date(), [], 'bad']) {
    assert.throws(() => FoundryLayout.bounds({ ...base, layoutSettings: badObj }), /Invalid/i, 'R9 Item 5: FoundryLayout.bounds must reject non-plain layoutSettings');
    assert.throws(() => FoundryLayout.bounds({ ...base, mechanical: badObj }), /Invalid/i, 'R9 Item 5: FoundryLayout.bounds must reject non-plain mechanical');
  }
}

// 25. PR #73 R10 falsification (SEC-PR73-R9-001/002/003/004/006, ARB-PR73-R9-001/003):
// structuredClone-backed isPlainObj across ALL 5 modules in browser-mode VM (40+ exotic types + live generator preservation),
// FoundryLayout.pack() pre-clone validation (all 7 cases), bounds clearance/height/exotic-root guards, FoundryCore.inspect exotic-root guard, and sparse-array DoS guard
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const FoundryLayout = require('./layout.js');
  const base = FoundryCore.defaults();

  // 1. Item 1: Full exotic matrix in browser-mode VM (require omitted, structuredClone + Web Platform globals provided) across ALL 5 Foundry modules
  const browserGlobals = {
    structuredClone,
    URL,
    URLSearchParams,
    Blob,
    Headers,
    FormData,
    Request,
    Response,
    ReadableStream,
    WritableStream,
    TransformStream,
    Event,
    EventTarget,
    MessageChannel,
    MessagePort,
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    SharedArrayBuffer,
    WeakRef,
    FinalizationRegistry,
    WebAssembly,
    Intl
  };
  const loadInBrowserVm = (filename) => {
    const src = fs.readFileSync(path.join(__dirname, filename), 'utf8');
    const sb = { ...browserGlobals, module: { exports: {} }, exports: {}, globalThis: {} };
    vm.runInNewContext(src, sb);
    return sb.module.exports;
  };
  const BCore = loadInBrowserVm('core.js');
  const BLayout = loadInBrowserVm('layout.js');
  const BMesh = loadInBrowserVm('enclosure-mesh.js');
  const BSlicer = loadInBrowserVm('slicer.js');

  // Extract browser-only isPlainObj directly from foundry/app.js (up to `const undoStack`) in a browser VM
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const appHead = appSrc.slice(0, appSrc.indexOf('const undoStack='));
  const appSb = { ...browserGlobals, globalThis: { FoundryCore: BCore }, document: { getElementById: () => null } };
  const appIsPlainObj = vm.runInNewContext(appHead + '\nisPlainObj;', appSb);
  assert.strictEqual(typeof appIsPlainObj, 'function');

  const liveGen = (function* () { yield 42; })();
  const liveGenRep = Object.setPrototypeOf(liveGen, null);
  const mc = new MessageChannel();
  mc.port1.close();
  mc.port2.close();
  const rejProm = Promise.reject(new Error('r10 expected rejection'));
  rejProm.catch(() => {});
  Object.setPrototypeOf(rejProm, null);

  const boundProto = Object.create(null);
  Object.defineProperty(boundProto, 'hasOwnProperty', { value: Object.prototype.hasOwnProperty });
  Object.defineProperty(boundProto, 'constructor', { value: Object.bind(null) });
  const commentProto = Object.create(null);
  function FakeObj() { /* [native code] */ }
  Object.defineProperty(FakeObj, 'name', { value: 'Object' });
  Object.defineProperty(FakeObj, 'prototype', { value: commentProto, writable: false, enumerable: false, configurable: false });
  FakeObj.getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
  Object.defineProperty(commentProto, 'hasOwnProperty', { value: Object.prototype.hasOwnProperty });
  Object.defineProperty(commentProto, 'constructor', { value: FakeObj });

  const exoticMatrix = [
    ['Intl.DateTimeFormat', Object.setPrototypeOf(new Intl.DateTimeFormat(), null)],
    ['Intl.NumberFormat', Object.setPrototypeOf(new Intl.NumberFormat(), null)],
    ['Intl.Collator', Object.setPrototypeOf(new Intl.Collator(), null)],
    ['Intl.Locale', Object.setPrototypeOf(new Intl.Locale('en'), null)],
    ['Request', Object.setPrototypeOf(new Request('https://example.invalid'), null)],
    ['Response', Object.setPrototypeOf(new Response('ok'), null)],
    ['ReadableStream', Object.setPrototypeOf(new ReadableStream(), null)],
    ['WritableStream', Object.setPrototypeOf(new WritableStream(), null)],
    ['TransformStream', Object.setPrototypeOf(new TransformStream(), null)],
    ['Event', Object.setPrototypeOf(new Event('x'), null)],
    ['EventTarget', Object.setPrototypeOf(new EventTarget(), null)],
    ['MessagePort', Object.setPrototypeOf(mc.port1, null)],
    ['WebAssembly.Memory', Object.setPrototypeOf(new WebAssembly.Memory({ initial: 1 }), null)],
    ['WebAssembly.Table', Object.setPrototypeOf(new WebAssembly.Table({ initial: 1, element: 'anyfunc' }), null)],
    ['WebAssembly.Global', Object.setPrototypeOf(new WebAssembly.Global({ value: 'i32' }, 0), null)],
    ['ArrayIterator', Object.setPrototypeOf([1][Symbol.iterator](), null)],
    ['MapIterator', Object.setPrototypeOf(new Map()[Symbol.iterator](), null)],
    ['SetIterator', Object.setPrototypeOf(new Set()[Symbol.iterator](), null)],
    ['StringIterator', Object.setPrototypeOf('a'[Symbol.iterator](), null)],
    ['RegExpIterator', Object.setPrototypeOf('a'.matchAll(/a/g), null)],
    ['Iterator.from([1])', Object.setPrototypeOf(Iterator.from([1]), null)],
    ['AsyncGenerator', Object.setPrototypeOf((async function* () {})(), null)],
    ['live sync Generator', liveGenRep],
    ['arguments', Object.setPrototypeOf((function () { return arguments; })(), null)],
    ['Math', Math],
    ['Object.create(Math)', Object.create(Math)],
    ['silent Proxy({})', new Proxy({}, {})],
    ['Proxy(reparented Date)', new Proxy(Object.setPrototypeOf(new Date(), null), {})],
    ['throwing Proxy', new Proxy({}, { getPrototypeOf() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); } })],
    ['Headers', Object.setPrototypeOf(new Headers(), null)],
    ['FormData', Object.setPrototypeOf(new FormData(), null)],
    ['AbortController', Object.setPrototypeOf(new AbortController(), null)],
    ['AbortSignal', Object.setPrototypeOf(new AbortController().signal, null)],
    ['TextEncoder', Object.setPrototypeOf(new TextEncoder(), null)],
    ['TextDecoder', Object.setPrototypeOf(new TextDecoder(), null)],
    ['WeakRef', Object.setPrototypeOf(new WeakRef({}), null)],
    ['FinalizationRegistry', Object.setPrototypeOf(new FinalizationRegistry(() => {}), null)],
    ['URL', Object.setPrototypeOf(new URL('https://example.invalid'), null)],
    ['URLSearchParams', Object.setPrototypeOf(new URLSearchParams(), null)],
    ['Blob', Object.setPrototypeOf(new Blob([]), null)],
    ['resolved Promise', Object.setPrototypeOf(Promise.resolve(1), null)],
    ['rejected Promise', rejProm],
    ['SharedArrayBuffer', Object.setPrototypeOf(new SharedArrayBuffer(4), null)],
    ['bound-fn forged proto', Object.create(boundProto)],
    ['comment forged proto', Object.create(commentProto)]
  ];

  const bBase = BCore.defaults();
  for (const [label, exotic] of exoticMatrix) {
    assert.strictEqual(appIsPlainObj(exotic), false, `R10 app.js isPlainObj must reject ${label}`);
    assert.throws(() => BCore.parseImport({ ...bBase, mechanical: exotic }), /mechanical|plain|object/i, `R10 core.js (VM) must reject ${label}`);
    assert.throws(() => BLayout.bounds({ ...bBase, layoutSettings: exotic }), /Invalid/i, `R10 layout.js (VM) must reject ${label}`);
    assert.strictEqual(BMesh.validateMechanical({ ...bBase, mechanical: exotic }).ok, false, `R10 enclosure-mesh.js (VM) must reject ${label}`);
    assert.strictEqual(BSlicer.auditHumanFit({ ...bBase, parts: [], mechanical: exotic }, null, { assemblyState: 'open' }).pass, false, `R10 slicer.js (VM) must reject ${label}`);
  }
  // Live sync generator must NOT have been mutated/terminated by probing across all 5 modules!
  const genProto = Object.getPrototypeOf((function* () {})());
  assert.deepStrictEqual(genProto.next.call(liveGenRep), { value: 42, done: false }, 'R10: probing live sync Generator must NOT terminate it');

  // Genuine cross-realm plain object and Object.create(null) MUST still pass all 5 modules!
  const crossMech = vm.runInNewContext('({ port: true })');
  const nullMech = Object.assign(Object.create(null), { port: true });
  for (const good of [crossMech, nullMech]) {
    assert.strictEqual(appIsPlainObj(good), true, 'R10 app.js must accept genuine plain/cross-realm/null-proto object');
    assert.doesNotThrow(() => BCore.parseImport({ ...bBase, mechanical: good }), 'R10 core.js (VM) must accept genuine plain object');
    assert.doesNotThrow(() => BLayout.bounds({ ...bBase, mechanical: good }), 'R10 layout.js (VM) must accept genuine plain object');
    assert.strictEqual(BMesh.validateMechanical({ ...bBase, mechanical: good }).ok, true, 'R10 enclosure-mesh.js (VM) must accept genuine plain object');
    assert.strictEqual(BSlicer.auditHumanFit({ ...bBase, parts: [], mechanical: good }, null, { assemblyState: 'open' }).pass, true, 'R10 slicer.js (VM) must accept genuine plain object');
  }

  // 2. Item 2: All 7 FoundryLayout.pack() cases + bounds() clearance/height/exotic-root + FoundryCore.inspect() exotic-root
  for (const [label, badProj] of [
    ['layoutSettings: Date', { ...base, layoutSettings: new Date() }],
    ['layoutSettings: Map', { ...base, layoutSettings: new Map() }],
    ['layoutSettings: RegExp', { ...base, layoutSettings: /x/ }],
    ['mechanical: Date', { ...base, mechanical: new Date() }],
    ['mechanical: Error', { ...base, mechanical: new Error('e') }],
    ['inherited wall: 0.5', Object.create({ ...base, wall: 0.5 })],
    ['inherited layoutSettings lipDepth: -1', Object.create({ ...base, layoutSettings: { lipDepth: -1 } })],
    ['inherited mechanical: []', Object.create({ ...base, mechanical: [] })],
    ['non-plain part.placement', { ...base, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: new Date() }] }],
    ['inherited non-plain part.placement', { ...base, parts: [Object.create({ id: 'btn1', type: 'button', pin: 19, placement: 'bad' })] }]
  ]) {
    assert.throws(() => FoundryLayout.pack(badProj), /Invalid|placement/i, `R10 Item 2: FoundryLayout.pack must reject ${label}`);
  }
  for (const badBounds of [
    { ...base, clearance: -10 },
    { ...base, clearance: 1 },
    { ...base, clearance: 35 },
    { ...base, height: 5 },
    { ...base, height: 75 },
    Object.assign(new Date(), base)
  ]) {
    assert.throws(() => FoundryLayout.bounds(badBounds), /Invalid/i, 'R10 Item 2: FoundryLayout.bounds must reject out-of-range clearance/height or exotic root');
  }
  assert.ok(FoundryCore.inspect(Object.assign(new Date(), base)).errors.length > 0, 'R10 Item 2: FoundryCore.inspect must reject exotic Date root');

  // 3. Item 3: Sparse-array DoS guard in safeClone() (< 10 ms) in BOTH FoundryCore.migrate() and FoundryLayout.pack()
  const hugeSparse = [];
  hugeSparse[1e8] = 1;
  const medSparse = [];
  medSparse[50000] = 1;
  for (const [label, arr] of [['1e8 sparse', hugeSparse], ['50000 sparse', medSparse]]) {
    const t0 = performance.now();
    assert.throws(() => FoundryCore.migrate({ ...base, layoutSettings: { gap: 1, s: arr } }), /length|sparse/i, `R10 Item 3: migrate must reject ${label}`);
    assert.throws(() => FoundryLayout.pack({ ...base, layoutSettings: { gap: 1, s: arr } }), /length|sparse/i, `R10 Item 3: pack must reject ${label}`);
    const dt = performance.now() - t0;
    assert.ok(dt < 20, `R10 Item 3: ${label} rejection took ${dt.toFixed(1)} ms (must be < 20 ms)`);
  }
}

// 26. PR #73 R11 falsification (ARB-PR73-R10-001..004, SEC-PR73-R10-001..007, SCI-PR73-R10-003/004/008):
// O(1) captured slot guards + primitive-only shallow clone, helper methods preserved, zero getter side-effects,
// monkey-patch immunity, 7 new WebIDL/Streams/Crypto exotics, bounded dense-array guards in parseImport/migrate/pack,
// and unified root parity across inspect/bounds/pack/validateMechanical
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const FoundryLayout = require('./layout.js');
  const EnclosureMesh = require('./enclosure-mesh.js');
  const Slicer = require('./slicer.js');
  const base = FoundryCore.defaults();

  // 1. Item 1: Plain objects with helper methods preserve their own fields (no false rejection by deep structuredClone)
  const mechWithHelper = { port: false, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, helper: () => 1 };
  assert.strictEqual(EnclosureMesh.settings({ ...base, mechanical: mechWithHelper }).port, false, 'R11 Item 1: EnclosureMesh.settings must preserve port:false when mechanical has helper method');
  assert.strictEqual(EnclosureMesh.validateMechanical({ ...base, mechanical: mechWithHelper }).ok, true, 'R11 Item 1: validateMechanical must accept plain mechanical with helper method');
  const repWithHelper = { pass: true, findings: [], helper: () => 'ok' };
  const hfHelper = Slicer.auditHumanFit({ ...base, parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } }, repWithHelper, { assemblyState: 'open' });
  assert.strictEqual(hfHelper.checks.layoutInterference.pass, true, 'R11 Item 1: auditHumanFit must accept plain layoutReport with helper method');
  const migWithFn = FoundryCore.migrate({ ...base, boardWidth: 40, fn: () => 1 });
  assert.strictEqual(migWithFn.boardWidth, 40, 'R11 Item 1: migrate must preserve boardWidth:40 when plain project has helper method');
  const partWithHelper = { id: 'led1', type: 'led', pin: 18, resistance: 330, placement: { inside: true, x: 0, z: 0, y: 1, helper: () => 1 } };
  assert.strictEqual(FoundryLayout.get(partWithHelper).inside, true, 'R11 Item 1: FoundryLayout.get must preserve inside:true on placement with helper method');
  // parseImport must STILL reject functions via assertPlainJsonValues
  assert.throws(() => FoundryCore.parseImport({ ...base, mechanical: mechWithHelper }), /function|unsupported|non-JSON/i, 'R11 Item 1: parseImport must still reject function property via assertPlainJsonValues');

  // 2. Item 1: Enumerable getter on plain object is NOT invoked by isPlainObj (and bounded in validateMechanical)
  let getterHits = 0;
  const objWithGetter = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  Object.defineProperty(objWithGetter, 'secret', { enumerable: true, get() { getterHits++; return 7; } });
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const appHead = appSrc.slice(0, appSrc.indexOf('const undoStack='));
  const browserGlobals = {
    structuredClone, crypto, URL, URLSearchParams, Blob, Headers, FormData, Request, Response,
    ReadableStream, WritableStream, TransformStream, CompressionStream, DecompressionStream,
    TextEncoderStream, TextDecoderStream, ByteLengthQueuingStrategy, CountQueuingStrategy,
    Event, EventTarget, MessageChannel, MessagePort, AbortController, AbortSignal,
    TextEncoder, TextDecoder, SharedArrayBuffer, WeakRef, FinalizationRegistry, WebAssembly, Intl
  };
  const appIsPlainObj = vm.runInNewContext(appHead + '\nisPlainObj;', { ...browserGlobals, globalThis: { FoundryCore }, document: { getElementById: () => null } });
  assert.strictEqual(appIsPlainObj(objWithGetter), true, 'R11 Item 1: plain object with enumerable getter must be accepted');
  assert.strictEqual(getterHits, 0, 'R11 Item 1: isPlainObj must invoke enumerable getter 0 times');
  getterHits = 0;
  assert.strictEqual(EnclosureMesh.validateMechanical({ ...base, mechanical: objWithGetter }).ok, true);
  assert.ok(getterHits <= 1, `R11 Item 1: validateMechanical invoked getter ${getterHits} times (must be <= 1)`);

  // 3. Item 1: Post-load globalThis.structuredClone monkey-patch cannot admit Proxy({}) in Node mode
  const origSC = globalThis.structuredClone;
  try {
    globalThis.structuredClone = () => ({});
    assert.throws(() => FoundryCore.parseImport({ ...base, mechanical: new Proxy({}, {}) }), /mechanical|plain|object/i, 'R11 Item 1: monkey-patched structuredClone must not admit Proxy({})');
    assert.throws(() => FoundryLayout.bounds({ ...base, layoutSettings: new Proxy({}, {}) }), /Invalid/i, 'R11 Item 1: monkey-patched structuredClone must not admit Proxy({}) in FoundryLayout');
    assert.strictEqual(EnclosureMesh.validateMechanical({ ...base, mechanical: new Proxy({}, {}) }).ok, false, 'R11 Item 1: monkey-patched structuredClone must not admit Proxy({}) in EnclosureMesh');
  } finally {
    globalThis.structuredClone = origSC;
  }

  // 4. Item 1: All 7 new WebIDL/Streams/Crypto objects + Intl.* + WebAssembly.* + Headers/FormData + AsyncGenerator + live Generator + Proxy rejected across ALL 5 modules (with AND without structuredClone)
  const loadVm = (file, withSC) => {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
    const sb = { ...browserGlobals, module: { exports: {} }, exports: {}, globalThis: {} };
    if (!withSC) delete sb.structuredClone;
    vm.runInNewContext(src, sb);
    return sb.module.exports;
  };
  const BCoreSC = loadVm('core.js', true), BLayoutSC = loadVm('layout.js', true), BMeshSC = loadVm('enclosure-mesh.js', true), BSlicerSC = loadVm('slicer.js', true);
  const BCoreNoSC = loadVm('core.js', false);
  const appIsPlainNoSC = vm.runInNewContext(appHead + '\nisPlainObj;', { ...browserGlobals, structuredClone: undefined, globalThis: { FoundryCore: BCoreNoSC }, document: { getElementById: () => null } });

  const liveGen2 = Object.setPrototypeOf((function* () { yield 42; })(), null);
  const r11Exotics = [
    ['CompressionStream', Object.setPrototypeOf(new CompressionStream('gzip'), null)],
    ['DecompressionStream', Object.setPrototypeOf(new DecompressionStream('gzip'), null)],
    ['TextEncoderStream', Object.setPrototypeOf(new TextEncoderStream(), null)],
    ['TextDecoderStream', Object.setPrototypeOf(new TextDecoderStream(), null)],
    ['ByteLengthQueuingStrategy', Object.setPrototypeOf(new ByteLengthQueuingStrategy({ highWaterMark: 1 }), null)],
    ['CountQueuingStrategy', Object.setPrototypeOf(new CountQueuingStrategy({ highWaterMark: 1 }), null)],
    ['crypto.subtle', crypto.subtle],
    ['Intl.PluralRules', Object.setPrototypeOf(new Intl.PluralRules(), null)],
    ['Intl.RelativeTimeFormat', Object.setPrototypeOf(new Intl.RelativeTimeFormat(), null)],
    ['Intl.ListFormat', Object.setPrototypeOf(new Intl.ListFormat(), null)],
    ['Intl.Segmenter', Object.setPrototypeOf(new Intl.Segmenter(), null)],
    ['Intl.DisplayNames', Object.setPrototypeOf(new Intl.DisplayNames(['en'], { type: 'region' }), null)],
    ['Headers', Object.setPrototypeOf(new Headers(), null)],
    ['FormData', Object.setPrototypeOf(new FormData(), null)],
    ['WebAssembly.Memory', Object.setPrototypeOf(new WebAssembly.Memory({ initial: 1 }), null)]
  ];
  const bBase2 = BCoreSC.defaults();
  for (const [label, ex] of r11Exotics) {
    assert.strictEqual(appIsPlainObj(ex), false, `R11 app.js (with SC) must reject ${label}`);
    assert.strictEqual(appIsPlainNoSC(ex), false, `R11 app.js (no SC fallback) must reject ${label}`);
    assert.throws(() => BCoreSC.parseImport({ ...bBase2, mechanical: ex }), /mechanical|plain|object/i, `R11 core.js (VM) must reject ${label}`);
    assert.throws(() => BCoreNoSC.parseImport({ ...bBase2, mechanical: ex }), /mechanical|plain|object/i, `R11 core.js (VM no SC) must reject ${label}`);
    assert.throws(() => BLayoutSC.bounds({ ...bBase2, layoutSettings: ex }), /Invalid/i, `R11 layout.js (VM) must reject ${label}`);
    assert.strictEqual(BMeshSC.validateMechanical({ ...bBase2, mechanical: ex }).ok, false, `R11 enclosure-mesh.js (VM) must reject ${label}`);
    assert.strictEqual(BSlicerSC.auditHumanFit({ ...bBase2, parts: [], mechanical: ex }, null, { assemblyState: 'open' }).pass, false, `R11 slicer.js (VM) must reject ${label}`);
  }
  // AsyncGenerator, live sync Generator, and silent Proxy in SC browser VM:
  for (const [label, ex] of [
    ['AsyncGenerator', Object.setPrototypeOf((async function* () {})(), null)],
    ['live sync Generator', liveGen2],
    ['silent Proxy', new Proxy({}, {})]
  ]) {
    assert.strictEqual(appIsPlainObj(ex), false, `R11 app.js must reject ${label}`);
    assert.throws(() => BCoreSC.parseImport({ ...bBase2, mechanical: ex }), /mechanical|plain|object/i, `R11 core.js must reject ${label}`);
    assert.throws(() => BLayoutSC.bounds({ ...bBase2, layoutSettings: ex }), /Invalid/i, `R11 layout.js must reject ${label}`);
    assert.strictEqual(BMeshSC.validateMechanical({ ...bBase2, mechanical: ex }).ok, false, `R11 enclosure-mesh.js must reject ${label}`);
    assert.strictEqual(BSlicerSC.auditHumanFit({ ...bBase2, parts: [], mechanical: ex }, null, { assemblyState: 'open' }).pass, false, `R11 slicer.js must reject ${label}`);
  }
  assert.deepStrictEqual(Object.getPrototypeOf((function* () {})()).next.call(liveGen2), { value: 42, done: false }, 'R11: live sync Generator remains unmutated');

  // 5. Item 2: Fast bounded dense-array guards in parseImport, migrate, AND pack (< 150 ms) + non-enumerable dense array NOT misclassified
  const mkSparse = (idx) => { const a = []; a[idx] = 1; return a; };
  const denseTooBig = new Array(1e6).fill(1);
  // Warmup once so JIT compilation does not skew sparse-array DoS timings
  try { FoundryCore.parseImport({ ...base, layoutSettings: { gap: 1, s: mkSparse(1e5) } }); } catch {}
  try { FoundryCore.migrate({ ...base, layoutSettings: { gap: 1, s: mkSparse(1e5) } }); } catch {}
  try { FoundryLayout.pack({ ...base, layoutSettings: { gap: 1, s: mkSparse(1e5) } }); } catch {}
  for (const [label, arr] of [
    ['sparse[1e7]', mkSparse(1e7)],
    ['sparse[3e7]', mkSparse(3e7)],
    ['sparse[1e8]', mkSparse(1e8)],
    ['sparse[50000]', mkSparse(50000)],
    ['dense 1e6', denseTooBig]
  ]) {
    const t0 = performance.now();
    assert.throws(() => FoundryCore.parseImport({ ...base, layoutSettings: { gap: 1, s: arr } }), /length|sparse/i, `R11 Item 2: parseImport must reject ${label}`);
    assert.throws(() => FoundryCore.migrate({ ...base, layoutSettings: { gap: 1, s: arr } }), /length|sparse/i, `R11 Item 2: migrate must reject ${label}`);
    assert.throws(() => FoundryLayout.pack({ ...base, layoutSettings: { gap: 1, s: arr } }), /length|sparse/i, `R11 Item 2: pack must reject ${label}`);
    const dt = performance.now() - t0;
    assert.ok(dt < 150, `R11 Item 2: ${label} across parseImport+migrate+pack took ${dt.toFixed(1)} ms (must be < 150 ms)`);
  }
  const nonEnumDense = [1, 2];
  Object.defineProperty(nonEnumDense, '0', { value: 1, enumerable: false, writable: true, configurable: true });
  assert.throws(() => FoundryCore.migrate({ ...base, layoutSettings: { gap: 1, a: nonEnumDense } }), /Sparse arrays/i, 'R17 SEC-0109: migrate must reject non-enumerable array index 0 consistently with object keys');
  assert.throws(() => FoundryLayout.pack({ ...base, layoutSettings: { gap: 1, a: nonEnumDense } }), /Sparse arrays/i, 'R17 SEC-0109: pack must reject non-enumerable array index 0 consistently with object keys');

  // 6. Item 3: Unified root parity across inspect, bounds, pack, validateMechanical + Layout.get/component/pack hardening
  const invalidRoots = [
    ['null', null],
    ['array', []],
    ['Date', Object.assign(new Date(), base)],
    ['Map', Object.assign(new Map(), base)],
    ['RegExp', Object.assign(/x/, base)],
    ['Error', Object.assign(new Error('e'), base)],
    ['Uint8Array', Object.assign(new Uint8Array(2), base)],
    ['Promise', Object.assign(Promise.resolve(1), base)],
    ['Proxy', new Proxy({ ...base }, {})],
    ['class instance', Object.assign(new (class Foo {})(), base)],
    ['Object.create(base)', Object.create(base)],
    ['CompressionStream', Object.assign(new CompressionStream('gzip'), base)]
  ];
  for (const [label, root] of invalidRoots) {
    assert.ok(FoundryCore.inspect(root).errors.length > 0, `R11 Item 3: inspect must reject root=${label}`);
    assert.throws(() => FoundryLayout.bounds(root), /Invalid/i, `R11 Item 3: bounds must reject root=${label}`);
    assert.throws(() => FoundryLayout.pack(root), /Invalid/i, `R11 Item 3: pack must reject root=${label}`);
    assert.strictEqual(EnclosureMesh.validateMechanical(root).ok, false, `R11 Item 3: validateMechanical must reject root=${label}`);
  }
  // Omitted wall rejected across bounds/inspect/validateMechanical; plain project with helper _cb accepted!
  const noWall = { ...base };
  delete noWall.wall;
  assert.throws(() => FoundryLayout.bounds(noWall), /Invalid/i, 'R11 Item 3: bounds must reject omitted wall');
  assert.ok(FoundryCore.inspect(noWall).errors.length > 0, 'R11 Item 3: inspect must reject omitted wall');
  assert.strictEqual(EnclosureMesh.validateMechanical(noWall).ok, false, 'R11 Item 3: validateMechanical must reject omitted wall');

  const withCb = { ...base, _cb: () => 1 };
  assert.strictEqual(FoundryCore.inspect(withCb).errors.length, 0, 'R11 Item 3: inspect must accept plain root with helper _cb');
  assert.doesNotThrow(() => FoundryLayout.bounds(withCb), 'R11 Item 3: bounds must accept plain root with helper _cb');
  assert.strictEqual(EnclosureMesh.validateMechanical(withCb).ok, true, 'R11 Item 3: validateMechanical must accept plain root with helper _cb');

  // FoundryLayout.get ignores inherited placement & keepouts
  const inheritedPart = Object.create({ placement: { inside: true, x: 5 }, keepouts: [{ type: 'rf', size: [4, 4, 4] }] });
  inheritedPart.id = 'btn1';
  inheritedPart.type = 'button';
  const gotInherited = FoundryLayout.get(inheritedPart);
  assert.strictEqual(gotInherited.inside, false, 'R11 Item 3: Layout.get must ignore prototype-inherited placement');
  assert.deepStrictEqual(gotInherited.keepouts, [], 'R11 Item 3: Layout.get must ignore prototype-inherited keepouts');

  // FoundryLayout.pack rejects non-plain part with throwing .id, id-less parts, and inherited .parts
  const badPart = Object.assign(new Date(), {});
  Object.defineProperty(badPart, 'id', { get() { throw new Error('id getter boom'); } });
  assert.throws(() => FoundryLayout.pack({ ...base, parts: [badPart] }), /Invalid part entry/i, 'R11 Item 3: pack must reject non-plain part before reading throwing .id');
  assert.throws(() => FoundryLayout.pack({ ...base, parts: [{ type: 'led', placement: { inside: true } }, { type: 'led', placement: { inside: true } }] }), /Invalid part id/i, 'R11 Item 3: pack must reject id-less parts');
  const inheritedPartsRoot = Object.create({ parts: [] });
  Object.assign(inheritedPartsRoot, base);
  delete inheritedPartsRoot.parts;
  assert.throws(() => FoundryLayout.pack(inheritedPartsRoot), /Invalid/i, 'R11 Item 3: pack must reject prototype-inherited parts');
}

// 27. PR #73 R12 falsification (ARB-PR73-R11-001/002/005/007, SEC-PR73-R11-001..006/008, SCI-PR73-R11-003/004):
// Bounded tree cloneability + _reflectApply monkey-patch immunity + zero Error.stackTraceLimit mutation + zero Promise.constructor getter hit,
// WebAssembly.Module/Instance + Intl.Segments + MessageChannel + nested/20-key Proxy/Generator/Iterator exotics,
// sparse-array prototype-pollution & O(1)-capped scans across all modules, Slicer root parity, Object.prototype pollution, and getter hits <= 1
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const FoundryLayout = require('./layout.js');
  const EnclosureMesh = require('./enclosure-mesh.js');
  const Slicer = require('./slicer.js');
  const base = FoundryCore.defaults();

  const browserGlobals = {
    structuredClone, crypto, URL, URLSearchParams, Blob, Headers, FormData, Request, Response,
    ReadableStream, WritableStream, TransformStream, CompressionStream, DecompressionStream,
    TextEncoderStream, TextDecoderStream, ByteLengthQueuingStrategy, CountQueuingStrategy,
    Event, EventTarget, MessageChannel, MessagePort, AbortController, AbortSignal,
    TextEncoder, TextDecoder, SharedArrayBuffer, WeakRef, FinalizationRegistry, WebAssembly, Intl
  };
  const loadVm = (file) => {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
    const sb = { ...browserGlobals, module: { exports: {} }, exports: {}, globalThis: {} };
    vm.runInNewContext(src, sb);
    return sb.module.exports;
  };
  const BCore = loadVm('core.js'), BLayout = loadVm('layout.js'), BMesh = loadVm('enclosure-mesh.js'), BSlicer = loadVm('slicer.js');
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const appHead = appSrc.slice(0, appSrc.indexOf('const undoStack='));
  const appIsPlainObj = vm.runInNewContext(appHead + '\nisPlainObj;', { ...browserGlobals, globalThis: { FoundryCore: BCore }, document: { getElementById: () => null } });

  // 1. Item 1: Bare + nested + 20-key exotic variants across ALL 5 modules in browser VM
  const wasmBytes = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  const twentyKeys = Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['k' + i, i]));
  const nestedObj = { port: true, nested: { a: 1 } };
  const liveGenNested = Object.assign(Object.setPrototypeOf((function* () { yield 99; })(), null), nestedObj);
  const mc1 = new MessageChannel(); mc1.port1.close(); mc1.port2.close();
  const mc2 = new MessageChannel(); mc2.port1.close(); mc2.port2.close();

  const r12Exotics = [
    ['Proxy(nested)', new Proxy({ ...nestedObj }, {})],
    ['Proxy(20 keys)', new Proxy({ ...twentyKeys }, {})],
    ['AsyncGenerator + nested', Object.assign(Object.setPrototypeOf((async function* () {})(), null), nestedObj)],
    ['live Generator + nested', liveGenNested],
    ['WebAssembly.Module', Object.setPrototypeOf(new WebAssembly.Module(wasmBytes), null)],
    ['WebAssembly.Module + nested', Object.assign(Object.setPrototypeOf(new WebAssembly.Module(wasmBytes), null), nestedObj)],
    ['WebAssembly.Instance', Object.setPrototypeOf(new WebAssembly.Instance(new WebAssembly.Module(wasmBytes)), null)],
    ['MapIterator + nested', Object.assign(Object.setPrototypeOf(new Map()[Symbol.iterator](), null), nestedObj)],
    ['ArrayIterator + nested', Object.assign(Object.setPrototypeOf([1][Symbol.iterator](), null), nestedObj)],
    ['Intl.Segments', Object.setPrototypeOf(new Intl.Segmenter().segment('hi'), null)],
    ['Intl.Segments + nested', Object.assign(Object.setPrototypeOf(new Intl.Segmenter().segment('hi'), null), nestedObj)],
    ['MessageChannel bare', Object.setPrototypeOf(mc1, null)],
    ['MessageChannel + nested', Object.assign(Object.setPrototypeOf(mc2, null), nestedObj)]
  ];
  const bBase = BCore.defaults();
  for (const [label, ex] of r12Exotics) {
    assert.strictEqual(appIsPlainObj(ex), false, `R12 app.js must reject ${label}`);
    assert.throws(() => BCore.parseImport({ ...bBase, mechanical: ex }), /mechanical|plain|object/i, `R12 core.js (VM) must reject ${label}`);
    assert.throws(() => BLayout.bounds({ ...bBase, layoutSettings: ex }), /Invalid/i, `R12 layout.js (VM) must reject ${label}`);
    assert.strictEqual(BMesh.validateMechanical({ ...bBase, mechanical: ex }).ok, false, `R12 enclosure-mesh.js (VM) must reject ${label}`);
    assert.strictEqual(BSlicer.auditHumanFit({ ...bBase, parts: [], mechanical: ex }, null, { assemblyState: 'open' }).pass, false, `R12 slicer.js (VM) must reject ${label}`);
  }
  assert.deepStrictEqual(Object.getPrototypeOf((function* () {})()).next.call(liveGenNested), { value: 99, done: false }, 'R12: live Generator + nested remains unmutated');

  // 2. Item 1: Zero constructor-getter hits on reparented Promise & zero Error.stackTraceLimit mutation
  let ctorGetterHits = 0;
  const promWithCtorGetter = Object.setPrototypeOf(Promise.resolve(1), null);
  Object.defineProperty(promWithCtorGetter, 'constructor', { enumerable: true, get() { ctorGetterHits++; return Object; } });
  assert.strictEqual(appIsPlainObj(promWithCtorGetter), false, 'R12: reparented Promise with constructor getter must be rejected');
  assert.strictEqual(ctorGetterHits, 0, 'R12: isPlainObj must NOT invoke constructor getter on reparented Promise');

  const origDesc = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit');
  let stackLimitSets = 0;
  let stackLimitVal = Error.stackTraceLimit;
  Object.defineProperty(Error, 'stackTraceLimit', {
    configurable: true,
    enumerable: true,
    get() { return stackLimitVal; },
    set(v) { stackLimitSets++; stackLimitVal = v; }
  });
  try {
    assert.strictEqual(FoundryCore.inspect(base).errors.length, 0);
    assert.strictEqual(stackLimitSets, 0, 'R12: isPlainObj must NEVER mutate Error.stackTraceLimit');
  } finally {
    if (origDesc) Object.defineProperty(Error, 'stackTraceLimit', origDesc);
  }

  // 3. Item 1: Immunity to post-load Function.prototype.call / apply / globalThis.TypeError monkey-patching
  const origCall = Function.prototype.call;
  const origApply = Function.prototype.apply;
  const origTE = globalThis.TypeError;
  try {
    Function.prototype.call = function () { throw new Error('tampered call'); };
    Function.prototype.apply = function () { throw new Error('tampered apply'); };
    globalThis.TypeError = function FakeTE() {};
    assert.strictEqual(appIsPlainObj({ port: true }), true, 'R12: plain object survives call/apply/TypeError monkey-patching');
    assert.strictEqual(appIsPlainObj(Object.setPrototypeOf(new Date(), null)), false, 'R12: Date still rejected under call/apply/TypeError monkey-patching');
    assert.strictEqual(EnclosureMesh.validateMechanical({ ...base, mechanical: Object.setPrototypeOf(new Date(), null) }).ok, false, 'R12: validateMechanical resists call/apply monkey-patching');
  } finally {
    Function.prototype.call = origCall;
    Function.prototype.apply = origApply;
    globalThis.TypeError = origTE;
  }

  // 4. Item 2: Sparse-array prototype pollution bypass + bounded caps across ALL modules (< 20 ms) + pack duplicate IDs
  const sparseWithHole = new Array(2);
  sparseWithHole[1] = 1;
  Array.prototype[0] = 99;
  Object.prototype[1] = 88;
  try {
    const holeAt1 = new Array(2);
    holeAt1[0] = 1;
    assert.throws(() => FoundryCore.parseImport({ ...base, layoutSettings: { gap: 1, a: sparseWithHole } }), /sparse/i, 'R12 Item 2: Array.prototype[0] must not bypass sparse detection in parseImport');
    assert.throws(() => FoundryCore.migrate({ ...base, layoutSettings: { gap: 1, a: holeAt1 } }), /sparse/i, 'R12 Item 2: Object.prototype[1] must not bypass sparse detection in migrate');
    assert.throws(() => FoundryLayout.pack({ ...base, layoutSettings: { gap: 1, a: sparseWithHole } }), /sparse/i, 'R12 Item 2: Array.prototype[0] must not bypass sparse detection in pack');
  } finally {
    delete Array.prototype[0];
    delete Object.prototype[1];
  }

  const dense200k = new Array(200000).fill({ id: 'led1', type: 'led', pin: 18, resistance: 330 });
  const sp5m = []; sp5m[5e6] = 6;
  const sp500k = []; sp500k[500000] = { id: 'led1', type: 'led' };
  const sp200k = []; sp200k[200000] = { type: 'rf', size: [4, 4, 4] };
  const sp50k = []; sp50k[50000] = { id: 'btn1', type: 'button' };

  const assertUnder20 = (label, fn) => {
    const t0 = performance.now();
    fn();
    const dt = performance.now() - t0;
    assert.ok(dt < 20, `R12 Item 2: ${label} took ${dt.toFixed(1)} ms (must be < 20 ms)`);
  };
  assertUnder20('pack(200k dense parts)', () => {
    assert.throws(() => FoundryLayout.pack({ ...base, parts: dense200k }), /length/i, 'R12 Item 2: pack must reject 200k dense parts immediately');
  });
  assert.throws(() => FoundryLayout.pack({ ...base, parts: [{ id: 'dup1', type: 'led', pin: 18, resistance: 330 }, { id: 'dup1', type: 'button', pin: 19 }] }), /duplicate/i, 'R12 Item 2: pack must reject duplicate part IDs');
  assertUnder20('Core.inspect(buttonApertures: sparse[5e6])', () => {
    assert.ok(FoundryCore.inspect({ ...base, mechanical: { port: true, buttonApertures: sp5m } }).errors.length > 0, 'R12 Item 2: Core.inspect must reject sparse[5e6] buttonApertures');
  });
  assertUnder20('validateMechanical(parts: sparse[500k])', () => {
    assert.strictEqual(EnclosureMesh.validateMechanical({ ...base, parts: sp500k }).ok, false, 'R12 Item 2: validateMechanical must reject sparse[500k] parts');
  });
  assertUnder20('Core.inspect(keepouts: sparse[200k])', () => {
    assert.ok(FoundryCore.inspect({ ...base, parts: [{ id: 'led1', type: 'led', pin: 18, resistance: 330, keepouts: sp200k }] }).errors.length > 0, 'R12 Item 2: Core.inspect must reject sparse[200k] keepouts');
  });
  assertUnder20('auditHumanFit(parts: sparse[50k])', () => {
    assert.strictEqual(Slicer.auditHumanFit({ ...base, parts: sp50k }, null, { assemblyState: 'open' }).pass, false, 'R12 Item 2: auditHumanFit must reject sparse[50k] parts');
  });

  // 5. Item 3: Unified Slicer root parity (13 exotic roots), Object.prototype pollution immunity, and single-read getter counts <= 1
  const gRef = EnclosureMesh.build({ ...base, parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } });
  const exotic13 = [
    null, [], Object.assign(new Date(), base), Object.assign(new Map(), base), Object.assign(/x/, base),
    Object.assign(new Error('e'), base), Object.assign(new Uint8Array(2), base), Object.assign(Promise.resolve(1), base),
    new Proxy({ ...base }, {}), Object.assign(new (class C {})(), base), Object.create(base),
    Object.assign(new CompressionStream('gzip'), base), Object.assign(new WebAssembly.Module(wasmBytes), base)
  ];
  for (const root of exotic13) {
    assert.strictEqual(Slicer.auditHumanFit(root, null, { assemblyState: 'open' }).pass, false, 'R12 Item 3: auditHumanFit (open) must reject exotic root');
    assert.strictEqual(Slicer.auditHumanFit(root, null, { assemblyState: 'closed' }, gRef).pass, false, 'R12 Item 3: auditHumanFit (closed) must reject exotic root');
    assert.strictEqual(Slicer.auditWallThickness(root).pass, false, 'R12 Item 3: auditWallThickness must reject exotic root');
    assert.strictEqual(Slicer.auditAll(root, gRef, null, { assemblyState: 'open' }).pass, false, 'R12 Item 3: auditAll must reject exotic root');
  }

  Object.prototype.keepouts = [{ type: 'rf', size: [4, 4, 4] }];
  Object.prototype.id = 'polluted_id';
  Object.prototype.parts = [{ id: 'p_btn', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0 } }];
  Object.prototype.clearance = 1.0;
  try {
    assert.deepStrictEqual(FoundryLayout.get({ id: 'led1', type: 'led', placement: { inside: true } }).keepouts, [], 'R12 Item 3: Layout.get must ignore Object.prototype.keepouts');
    assert.throws(() => FoundryLayout.component({ type: 'led', placement: { inside: true } }), /Invalid part id/i, 'R12 Item 3: Layout.component must ignore Object.prototype.id');
    const noPartsProj = { ...base }; delete noPartsProj.parts;
    assert.throws(() => FoundryLayout.inspect(noPartsProj), /Invalid/i, 'R12 Item 3: Layout.inspect must ignore Object.prototype.parts');
    const noClProj = { ...base, parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } };
    delete noClProj.clearance;
    assert.strictEqual(Slicer.auditHumanFit(noClProj, null, { assemblyState: 'open' }).checks.wireRouting.pass, true, 'R12 Item 3: auditHumanFit must ignore Object.prototype.clearance');
  } finally {
    delete Object.prototype.keepouts;
    delete Object.prototype.id;
    delete Object.prototype.parts;
    delete Object.prototype.clearance;
  }

  // Single-read getter counts <= 1
  const countGetter = (obj, prop, val) => {
    let hits = 0;
    Object.defineProperty(obj, prop, { enumerable: true, configurable: true, get() { hits++; return val; } });
    return () => hits;
  };
  const pVM = { ...base };
  const vmMechHits = countGetter(pVM, 'mechanical', { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 });
  assert.strictEqual(EnclosureMesh.validateMechanical(pVM).ok, true);
  assert.ok(vmMechHits() <= 1, `R12 Item 3: validateMechanical read mechanical ${vmMechHits()} times (must be <= 1)`);

  const pBnd = { ...base };
  const bndLsHits = countGetter(pBnd, 'layoutSettings', { gap: 1, boardHeight: 9, boardLift: 3, lipDepth: 2, lipWidth: 2 });
  FoundryLayout.bounds(pBnd);
  assert.ok(bndLsHits() <= 1, `R12 Item 3: Layout.bounds read layoutSettings ${bndLsHits()} times (must be <= 1)`);

  const partG = { id: 'led1', type: 'led' };
  const plHits = countGetter(partG, 'placement', { inside: true, x: 0, z: 0, y: 1 });
  FoundryLayout.get(partG);
  assert.ok(plHits() <= 1, `R12 Item 3: Layout.get read placement ${plHits()} times (must be <= 1)`);

  const pPI = { ...base };
  const piMechHits = countGetter(pPI, 'mechanical', { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 });
  FoundryCore.parseImport(pPI);
  assert.ok(piMechHits() <= 1, `R12 Item 3: parseImport read mechanical ${piMechHits()} times (must be <= 1)`);
}

// 28. PR #73 R13 falsification (SEC-PR73-R12-001..005, ARB-PR73-R12-001..004, SCI-PR73-R12-005..006):
// Promise own data constructor, Symbol.hasInstance-immune MessageChannel, 65-key Proxy, nested-Proxy plain root,
// bounded Slicer buttonApertures lookup & lidTris cap, sparse length-3 tuples, ownGet TOCTOU/single-read & Layout.inspect duplicate IDs
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const FoundryLayout = require('./layout.js');
  const EnclosureMesh = require('./enclosure-mesh.js');
  const Slicer = require('./slicer.js');
  const base = FoundryCore.defaults();

  const browserGlobals = {
    structuredClone, crypto, URL, URLSearchParams, Blob, Headers, FormData, Request, Response,
    ReadableStream, WritableStream, TransformStream, CompressionStream, DecompressionStream,
    TextEncoderStream, TextDecoderStream, ByteLengthQueuingStrategy, CountQueuingStrategy,
    Event, EventTarget, MessageChannel, MessagePort, AbortController, AbortSignal,
    TextEncoder, TextDecoder, SharedArrayBuffer, WeakRef, FinalizationRegistry, WebAssembly, Intl
  };
  const loadVm = (file) => {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
    const sb = { ...browserGlobals, module: { exports: {} }, exports: {}, globalThis: {} };
    vm.runInNewContext(src, sb);
    return sb.module.exports;
  };
  const BCore = loadVm('core.js'), BLayout = loadVm('layout.js'), BMesh = loadVm('enclosure-mesh.js'), BSlicer = loadVm('slicer.js');
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const appHead = appSrc.slice(0, appSrc.indexOf('const undoStack='));
  const appIsPlainObj = vm.runInNewContext(appHead + '\nisPlainObj;', { ...browserGlobals, globalThis: { FoundryCore: BCore }, document: { getElementById: () => null } });

  // 1. Item 1: Promise with own data constructor=123 rejected, while plain { port:true, constructor:'polluted' } accepted!
  const promDataCtor = Object.setPrototypeOf(Promise.resolve(1), null);
  promDataCtor.constructor = 123;
  const plainDataCtor = { port: true, constructor: 'polluted' };
  const nullDataCtor = Object.assign(Object.create(null), { port: true, constructor: 'polluted' });
  const sixtyFiveKeys = Object.fromEntries(Array.from({ length: 65 }, (_, i) => ['k' + i, i]));
  const proxy65 = new Proxy(sixtyFiveKeys, {});
  const bBase = BCore.defaults();

  for (const [label, ex] of [['Promise(ctor=123)', promDataCtor], ['Proxy(65 keys)', proxy65]]) {
    assert.strictEqual(appIsPlainObj(ex), false, `R13 app.js must reject ${label}`);
    assert.throws(() => BCore.parseImport({ ...bBase, mechanical: ex }), /mechanical|plain|object/i, `R13 core.js (VM) must reject ${label}`);
    assert.throws(() => BLayout.bounds({ ...bBase, layoutSettings: ex }), /Invalid/i, `R13 layout.js (VM) must reject ${label}`);
    assert.strictEqual(BMesh.validateMechanical({ ...bBase, mechanical: ex }).ok, false, `R13 enclosure-mesh.js (VM) must reject ${label}`);
    assert.strictEqual(BSlicer.auditHumanFit({ ...bBase, parts: [], mechanical: ex }, null, { assemblyState: 'open' }).pass, false, `R13 slicer.js (VM) must reject ${label}`);
  }
  assert.strictEqual(appIsPlainObj(plainDataCtor), true, 'R13: plain { port:true, constructor:"polluted" } must be accepted');
  assert.strictEqual(appIsPlainObj(nullDataCtor), true, 'R13: null-proto { port:true, constructor:"polluted" } must be accepted');
  assert.strictEqual(BMesh.validateMechanical({ ...bBase, mechanical: plainDataCtor }).ok, true, 'R13: validateMechanical accepts plain mechanical with constructor:"polluted"');

  // MessageChannel check immune to MessagePort[Symbol.hasInstance] tampering
  const origHasInst = Object.getOwnPropertyDescriptor(MessagePort, Symbol.hasInstance);
  const mcTamper = new MessageChannel(); mcTamper.port1.close(); mcTamper.port2.close();
  Object.setPrototypeOf(mcTamper, null);
  Object.defineProperty(MessagePort, Symbol.hasInstance, { configurable: true, value: () => false });
  try {
    assert.strictEqual(appIsPlainObj(mcTamper), false, 'R13: MessageChannel detection must be immune to MessagePort[Symbol.hasInstance] override');
    assert.strictEqual(BMesh.validateMechanical({ ...bBase, mechanical: mcTamper }).ok, false, 'R13: validateMechanical MessageChannel detection immune to Symbol.hasInstance');
  } finally {
    if (origHasInst) Object.defineProperty(MessagePort, Symbol.hasInstance, origHasInst);
    else delete MessagePort[Symbol.hasInstance];
  }

  // Plain root holding a nested Proxy must NOT be falsely rejected as a non-plain root in Core.inspect
  const nestedProxyRoot = { ...base, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, extra: new Proxy({ a: 1 }, {}) } };
  const nestedProxyRes = BCore.inspect(nestedProxyRoot);
  assert.strictEqual(nestedProxyRes.errors.length, 0, `R13: plain root with nested Proxy child must not be falsely rejected, got ${JSON.stringify(nestedProxyRes.errors)}`);

  // 2. Item 2: Bounded Slicer buttonApertures lookup (< 20 ms), lidTris cap/sparse, sparse length-3 tuples, keepouts cap
  const sp5m = []; sp5m[5e6] = 6;
  const pBtnSp = {
    ...base,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonApertures: sp5m },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0 } }]
  };
  const tBtn0 = performance.now();
  const rBtnSp = Slicer.auditHumanFit(pBtnSp, null, { assemblyState: 'open' });
  const dtBtn = performance.now() - tBtn0;
  assert.strictEqual(rBtnSp.pass, false);
  assert.ok(dtBtn < 20, `R13 Item 2: auditHumanFit with sparse[5e6] buttonApertures took ${dtBtn.toFixed(1)} ms (must be < 20 ms)`);

  // validateLidMeshTris rejects > 200000 tris & sparse tris with Array.prototype[0]
  const hugeTris = new Array(200001);
  const spTris = new Array(4);
  Array.prototype[0] = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
  try {
    const pClosedBtn = { ...base, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonAperture: 6 }, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0 } }] };
    assert.strictEqual(Slicer.auditHumanFit(pClosedBtn, null, { assemblyState: 'closed' }, { lid: { tris: hugeTris } }).pass, false, 'R13 Item 2: lidTris > 200000 must fail');
    assert.strictEqual(Slicer.auditHumanFit(pClosedBtn, null, { assemblyState: 'closed' }, { lid: { tris: spTris } }).pass, false, 'R13 Item 2: sparse lidTris with Array.prototype[0] must fail');
  } finally {
    delete Array.prototype[0];
  }

  // Sparse length-3 tuples rejected in Core.inspect & ignored in Layout.component
  const sp3 = new Array(3);
  const rSpRot = FoundryCore.inspect({ ...base, parts: [{ id: 'led1', type: 'led', pin: 18, resistance: 330, placement: { inside: true, rotation: sp3 } }] });
  assert.ok(rSpRot.errors.some(e => /placement\.rotation/i.test(e)), 'R13 Item 2: Core.inspect must reject sparse length-3 placement.rotation');
  const rSpKo = FoundryCore.inspect({ ...base, parts: [{ id: 'led1', type: 'led', pin: 18, resistance: 330, keepouts: [{ size: sp3, offset: sp3, rotation: sp3 }] }] });
  assert.ok(rSpKo.errors.some(e => /keepouts\[0\]\.size/i.test(e)), 'R13 Item 2: Core.inspect must reject sparse length-3 keepouts[0].size');
  assert.throws(() => FoundryLayout.component({ id: 'led1', type: 'led', placement: { inside: true, rotation: sp3 } }), /rotation/i, 'R14 Item 1B: Layout.component must reject sparse length-3 rotation');

  const sp200kKo = []; sp200kKo[200000] = { type: 'rf', size: [4, 4, 4] };
  const tKo0 = performance.now();
  assert.throws(() => FoundryLayout.inspect({ ...base, parts: [{ id: 'led1', type: 'led', pin: 18, resistance: 330, placement: { inside: true }, keepouts: sp200kKo }] }), /keepouts|sparse|limit/i);
  assert.ok(performance.now() - tKo0 < 20, 'R13 Item 2: Layout.inspect sparse[200k] keepouts must reject < 20 ms');

  // 3. Item 3: TOCTOU single-read getters, Object.prototype.lid/keepouts guards, and Layout.inspect duplicate IDs
  let migMechReads = 0;
  const pToctouMig = { ...base };
  Object.defineProperty(pToctouMig, 'mechanical', {
    enumerable: true, configurable: true,
    get() { return ++migMechReads === 1 ? { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } : new Date(); }
  });
  const migratedToctou = FoundryCore.migrate(pToctouMig);
  assert.ok(migMechReads <= 1, `R13 Item 3: Core.migrate read mechanical ${migMechReads} times (must be <= 1)`);
  assert.strictEqual(migratedToctou.mechanical.portWidth, 12);

  let inspectPartsReads = 0;
  const pInspParts = { ...base };
  Object.defineProperty(pInspParts, 'parts', {
    enumerable: true, configurable: true,
    get() { inspectPartsReads++; return [{ id: 'led1', type: 'led', pin: 18, resistance: 330 }]; }
  });
  assert.strictEqual(FoundryCore.inspect(pInspParts).errors.length, 0);
  assert.ok(inspectPartsReads <= 1, `R13 Item 3: Core.inspect read parts ${inspectPartsReads} times (must be <= 1)`);

  let compIdReads = 0;
  const toctouPart = { type: 'led', placement: { inside: true } };
  Object.defineProperty(toctouPart, 'id', {
    enumerable: true, configurable: true,
    get() { return ++compIdReads === 1 ? 'led1' : ''; }
  });
  const obbToctou = FoundryLayout.component(toctouPart);
  assert.strictEqual(obbToctou.id, 'led1', 'R13 Item 3: Layout.component must cache own id in single read');
  assert.ok(compIdReads <= 1, `R13 Item 3: Layout.component read id ${compIdReads} times (must be <= 1)`);

  assert.throws(
    () => FoundryLayout.inspect({ ...base, parts: [{ id: 'dup1', type: 'led', pin: 18, resistance: 330 }, { id: 'dup1', type: 'button', pin: 19 }] }),
    /duplicate/i,
    'R13 Item 3: Layout.inspect must reject duplicate part IDs matching pack()'
  );

  let vmBaReads = 0, vmBasReads = 0;
  const pVmBa = { ...base, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } };
  Object.defineProperty(pVmBa.mechanical, 'buttonAperture', { enumerable: true, configurable: true, get() { vmBaReads++; return { x: 18, y: 20, diameter: 6 }; } });
  Object.defineProperty(pVmBa.mechanical, 'buttonApertures', { enumerable: true, configurable: true, get() { vmBasReads++; return [{ id: 'b2', x: 26, y: 40, diameter: 6 }]; } });
  assert.strictEqual(EnclosureMesh.validateMechanical(pVmBa).ok, true);
  assert.ok(vmBaReads <= 1 && vmBasReads <= 1, `R13 Item 3: validateMechanical read buttonAperture=${vmBaReads}, buttonApertures=${vmBasReads} (must be <= 1)`);

  Object.prototype.keepouts = [{ type: 'rf', size: [4, 4, 4] }];
  Object.prototype.lid = { tris: EnclosureMesh.build({ ...base, parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonAperture: 6 } }).lid.tris };
  try {
    assert.deepStrictEqual(FoundryLayout.component({ id: 'led1', type: 'led', placement: { inside: true } }).metadata.keepouts, [], 'R13 Item 3: Layout.component must ignore Object.prototype.keepouts');
    const pLidCheck = { ...base, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonAperture: 6 }, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0 } }] };
    assert.strictEqual(Slicer.auditHumanFit(pLidCheck, null, { assemblyState: 'closed' }, {}).pass, false, 'R13 Item 3: auditHumanFit must ignore Object.prototype.lid on empty meshes {}');
  } finally {
    delete Object.prototype.keepouts;
    delete Object.prototype.lid;
  }
}

// 29. PR #73 R14 falsification: single-read getter TOCTOU across all modules, sparse keepout/axes/rotation/yaw validation,
// Object.prototype immunity on migrate() & standalone inspect(), Promise Symbol.species & Proxy ctor in pure-browser VM (0 getter hits), and app.js Array.isArray immunity
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const FoundryLayout = require('./layout.js');
  const EnclosureMesh = require('./enclosure-mesh.js');
  const Slicer = require('./slicer.js');
  const base = FoundryCore.defaults();

  const browserGlobals = {
    structuredClone, crypto, URL, URLSearchParams, Blob, Headers, FormData, Request, Response,
    ReadableStream, WritableStream, TransformStream, CompressionStream, DecompressionStream,
    TextEncoderStream, TextDecoderStream, ByteLengthQueuingStrategy, CountQueuingStrategy,
    Event, EventTarget, MessageChannel, MessagePort, AbortController, AbortSignal,
    TextEncoder, TextDecoder, SharedArrayBuffer, WeakRef, FinalizationRegistry, WebAssembly, Intl
  };
  const loadVm = (file) => {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
    const sb = { ...browserGlobals, module: { exports: {} }, exports: {}, globalThis: {} };
    vm.runInNewContext(src, sb);
    return sb.module.exports;
  };
  const BCore = loadVm('core.js'), BLayout = loadVm('layout.js'), BMesh = loadVm('enclosure-mesh.js'), BSlicer = loadVm('slicer.js');
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const appHead = appSrc.slice(0, appSrc.indexOf('const undoStack='));
  const appIsPlainObj = vm.runInNewContext(appHead + '\nisPlainObj;', { ...browserGlobals, globalThis: { FoundryCore: BCore }, document: { getElementById: () => null } });

  // 1. Pure-browser VM Promise with own Symbol.species getter, inherited Symbol.species getter, and Proxy constructor -> rejected with 0 getter hits!
  let speciesOwnHits = 0, speciesInhHits = 0, proxyTrapHits = 0;
  const promOwnSpecies = Object.setPrototypeOf(Promise.resolve(1), null);
  promOwnSpecies.constructor = Object.defineProperty({}, Symbol.species, { configurable: true, get() { speciesOwnHits++; return Promise; } });
  const promInhSpecies = Object.setPrototypeOf(Promise.resolve(1), null);
  promInhSpecies.constructor = Object.create(Object.defineProperty({}, Symbol.species, { configurable: true, get() { speciesInhHits++; return Promise; } }));
  const promProxyCtor = Object.setPrototypeOf(Promise.resolve(1), null);
  promProxyCtor.constructor = new Proxy({}, { get(t, k) { proxyTrapHits++; return t[k]; } });

  const bBase = BCore.defaults();
  for (const [label, ex] of [['Promise(own Symbol.species)', promOwnSpecies], ['Promise(inherited Symbol.species)', promInhSpecies], ['Promise(Proxy ctor)', promProxyCtor]]) {
    assert.strictEqual(appIsPlainObj(ex), false, `R14 app.js must reject ${label}`);
    assert.throws(() => BCore.parseImport({ ...bBase, mechanical: ex }), /mechanical|plain|object/i, `R14 core.js (VM) must reject ${label}`);
    assert.throws(() => BLayout.bounds({ ...bBase, layoutSettings: ex }), /Invalid/i, `R14 layout.js (VM) must reject ${label}`);
    assert.strictEqual(BMesh.validateMechanical({ ...bBase, mechanical: ex }).ok, false, `R14 enclosure-mesh.js (VM) must reject ${label}`);
    assert.strictEqual(BSlicer.auditHumanFit({ ...bBase, parts: [], mechanical: ex }, null, { assemblyState: 'open' }).pass, false, `R14 slicer.js (VM) must reject ${label}`);
  }
  assert.strictEqual(speciesOwnHits, 0, `R14: own Symbol.species getter must NOT be invoked (got ${speciesOwnHits})`);
  assert.strictEqual(speciesInhHits, 0, `R14: inherited Symbol.species getter must NOT be invoked (got ${speciesInhHits})`);
  assert.strictEqual(proxyTrapHits, 0, `R14: Proxy constructor trap must NOT be invoked (got ${proxyTrapHits})`);

  // Plain JSON { constructor: 'polluted' } and { constructor: { prototype: { polluted: true } } } MUST STILL BE ACCEPTED across all 5 modules!
  for (const [label, okObj] of [
    ['{ port:true, constructor:"polluted" }', { port: true, constructor: 'polluted' }],
    ['{ port:true, constructor:{ prototype:{ polluted:true } } }', { port: true, constructor: { prototype: { polluted: true } } }]
  ]) {
    assert.strictEqual(appIsPlainObj(okObj), true, `R14 app.js must accept plain ${label}`);
    assert.strictEqual(BMesh.validateMechanical({ ...bBase, mechanical: okObj }).ok, true, `R14 enclosure-mesh.js (VM) must accept plain ${label}`);
    assert.strictEqual(BSlicer.auditHumanFit({ ...bBase, parts: [], mechanical: okObj }, null, { assemblyState: 'open' }).pass, true, `R14 slicer.js (VM) must accept plain ${label}`);
  }

  // 2. app.js Array.isArray monkey-patch immunity (zero live Array.isArray / Object.hasOwn in app.js)
  const appLinesNoInit = appSrc.replace('_isArray=Array.isArray', '');
  assert.strictEqual(/\bArray\.isArray\b/.test(appLinesNoInit), false, 'R14: foundry/app.js must have zero live Array.isArray calls after IIFE capture');
  assert.strictEqual(/\bObject\.hasOwn\b/.test(appSrc), false, 'R14: foundry/app.js must use captured _hasOwn instead of live Object.hasOwn');

  // 3. Single-read getter TOCTOU (readCount <= 1 AND flip-on-2nd-read caught) across Slicer, Layout, Core, EnclosureMesh
  const makeFlipGetter = (obj, prop, val1, val2) => {
    let reads = 0;
    Object.defineProperty(obj, prop, {
      enumerable: true, configurable: true,
      get() { return ++reads === 1 ? val1 : val2; }
    });
    return () => reads;
  };

  // Slicer.auditHumanFit: button aperture diameter getter + button placement getter read <= 1
  const apObj = { x: 22, y: 34 };
  const apDiaReads = makeFlipGetter(apObj, 'diameter', 6, 1);
  const btnPartHF = { id: 'btn1', type: 'button', pin: 19 };
  const btnPlReads = makeFlipGetter(btnPartHF, 'placement', { inside: true, x: 0, z: 0, actuatorPath: apObj }, { inside: false });
  const pHF = { ...base, wall: 2, height: 24, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 }, parts: [btnPartHF] };
  const gHF = EnclosureMesh.build({ ...base, wall: 2, height: 24, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 }, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: { x: 22, y: 34, diameter: 6 } } }] });
  const resHF = Slicer.auditHumanFit(pHF, null, { assemblyState: 'closed' }, gHF);
  assert.strictEqual(resHF.pass, true);
  assert.ok(apDiaReads() <= 1, `R14: Slicer.auditHumanFit read aperture.diameter ${apDiaReads()} times (must be <= 1)`);
  assert.ok(btnPlReads() <= 1, `R14: Slicer.auditHumanFit read button.placement ${btnPlReads()} times (must be <= 1)`);

  // Slicer.auditAll: project.wall & opts.layerHeight & meshes.lid read <= 1
  const pAll = { ...base, wall: 2, height: 24, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 }, parts: [] };
  const wallAllReads = makeFlipGetter(pAll, 'wall', 2, 0.5);
  const gAll = EnclosureMesh.build({ ...base, wall: 2, height: 24, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 }, parts: [] });
  const meshesAll = { base: gAll.base };
  const lidAllReads = makeFlipGetter(meshesAll, 'lid', gAll.lid, null);
  const optsAll = { assemblyState: 'open' };
  const lhAllReads = makeFlipGetter(optsAll, 'layerHeight', 0.2, -1);
  const resAll = Slicer.auditAll(pAll, meshesAll, null, optsAll);
  assert.strictEqual(resAll.pass, true);
  assert.ok(wallAllReads() <= 1, `R14: Slicer.auditAll read project.wall ${wallAllReads()} times (must be <= 1)`);
  assert.ok(lidAllReads() <= 1, `R14: Slicer.auditAll read meshes.lid ${lidAllReads()} times (must be <= 1)`);
  assert.ok(lhAllReads() <= 1, `R14: Slicer.auditAll read opts.layerHeight ${lhAllReads()} times (must be <= 1)`);

  // FoundryLayout.inspect & pack: part.placement & p.mechanical read <= 1
  const partLay = { id: 'led1', type: 'led' };
  const layPlReads = makeFlipGetter(partLay, 'placement', { inside: true, x: 17.5, z: 0, y: 1, w: 3, l: 4, h: 3 }, { inside: false });
  const pLay = { ...base, layoutSettings: { gap: 1, enableBoardKeepouts: true }, parts: [partLay] };
  const layMechReads = makeFlipGetter(pLay, 'mechanical', { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 }, { port: false });
  FoundryLayout.inspect(pLay);
  assert.ok(layPlReads() <= 1, `R14: FoundryLayout.inspect read part.placement ${layPlReads()} times (must be <= 1)`);
  assert.ok(layMechReads() <= 1, `R14: FoundryLayout.inspect read p.mechanical ${layMechReads()} times (must be <= 1)`);

  const partPack = { id: 'led1', type: 'led' };
  const packPlReads = makeFlipGetter(partPack, 'placement', { inside: true, x: 0, z: 0, y: 0, w: 3, l: 4, h: 3 }, { inside: true, x: 999, z: 999, y: 999 });
  const pPack = { ...base, parts: [partPack] };
  const packWallReads = makeFlipGetter(pPack, 'wall', 2, 999);
  const packedRes = FoundryLayout.pack(pPack);
  assert.strictEqual(packedRes.unplaced.length, 0);
  assert.ok(packPlReads() <= 1, `R14: FoundryLayout.pack read part.placement ${packPlReads()} times (must be <= 1)`);
  assert.ok(packWallReads() <= 1, `R14: FoundryLayout.pack read p.wall ${packWallReads()} times (must be <= 1)`);

  // FoundryCore.inspect: part.placement & mechanical.buttonAperture read <= 1 (even when MeshMod runs)
  const coreBa = { x: 22, y: 34 };
  const coreBaDiaReads = makeFlipGetter(coreBa, 'diameter', 6, -5);
  const corePart = { id: 'btn1', type: 'button', pin: 19 };
  const corePlReads = makeFlipGetter(corePart, 'placement', { inside: true, x: 0, z: 0 }, 'not-plain');
  const pCoreT = { ...base, wall: 2, height: 24, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonAperture: coreBa }, parts: [corePart] };
  assert.strictEqual(FoundryCore.inspect(pCoreT).errors.length, 0);
  assert.ok(coreBaDiaReads() <= 1, `R14: FoundryCore.inspect read buttonAperture.diameter ${coreBaDiaReads()} times (must be <= 1)`);
  assert.ok(corePlReads() <= 1, `R14: FoundryCore.inspect read part.placement ${corePlReads()} times (must be <= 1)`);

  // EnclosureMesh.validateMechanical: aperture.diameter & part.placement read <= 1
  const vmAp = { x: 22, y: 34 };
  const vmApDiaReads = makeFlipGetter(vmAp, 'diameter', 6, -1);
  const vmBtn = { id: 'btn1', type: 'button', pin: 19 };
  const vmPlReads = makeFlipGetter(vmBtn, 'placement', { inside: true, x: 0, z: 0, actuatorPath: vmAp }, null);
  assert.strictEqual(EnclosureMesh.validateMechanical({ ...base, wall: 2, height: 24, mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 }, parts: [vmBtn] }).ok, true);
  assert.ok(vmApDiaReads() <= 1, `R14: validateMechanical read actuatorPath.diameter ${vmApDiaReads()} times (must be <= 1)`);
  assert.ok(vmPlReads() <= 1, `R14: validateMechanical read button.placement ${vmPlReads()} times (must be <= 1)`);

  // 4. Sparse keepouts (offset/rotation/size/direction), invalid/sparse yaw & rotation, non-unit axes in Layout
  const sp3 = new Array(3);
  assert.throws(() => FoundryLayout.component({ id: 'led1', type: 'led', placement: { inside: true, rotation: [0, 90] } }), /rotation/i);
  assert.throws(() => FoundryLayout.component({ id: 'led1', type: 'led', placement: { inside: true, yaw: NaN } }), /yaw/i);
  const baseObb = FoundryLayout.component({ id: 'led1', type: 'led', placement: { inside: true } });
  for (const [kField, badVal] of [['size', sp3], ['size', [0, 4, 4]], ['offset', sp3], ['rotation', sp3], ['direction', sp3]]) {
    assert.throws(
      () => FoundryLayout.getKeepouts({ id: 'led1', keepouts: [{ [kField]: badVal }] }, baseObb),
      new RegExp(kField, 'i'),
      `R14: FoundryLayout.getKeepouts must reject invalid/sparse keepout.${kField}`
    );
  }
  assert.throws(
    () => FoundryLayout.getKeepouts({ id: 'led1', keepouts: [{ size: [4, 4, 4] }] }, { id: 'led1', center: [0, 0, 0], axes: [[2, 0, 0], [0, 1, 0], [0, 0, 1]] }),
    /axes|unit/i,
    'R14: FoundryLayout.getKeepouts / buildObbFromAxes must reject non-unit axes'
  );
  assert.throws(() => FoundryLayout.obb('b', [0, 0, 0], [1, 1, 1], sp3), /rotation/i, 'R14: FoundryLayout.obb must reject sparse rotation');

  // 5. Object.prototype pollution immunity on FoundryCore.migrate() and standalone FoundryCore.inspect() (MeshMod absent in VM)
  const standaloneCore = loadVm('core.js'); // no require -> MeshMod is null -> exercises standalone fallback!
  Object.prototype.board = 'polluted-board';
  Object.prototype.diameter = -999;
  Object.prototype.width = -999;
  Object.prototype.x = NaN;
  Object.prototype.port = false;
  try {
    const migClean = FoundryCore.migrate({});
    assert.strictEqual(migClean.board, FoundryCore.defaults().board, 'R14: migrate() must ignore Object.prototype.board');
    const standaloneRes = standaloneCore.inspect({
      ...standaloneCore.defaults(),
      mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonAperture: {} }
    });
    assert.strictEqual(standaloneRes.errors.length, 0, `R14: standalone Core.inspect must ignore Object.prototype.{diameter,width,x,port}, got ${JSON.stringify(standaloneRes.errors)}`);
  } finally {
    delete Object.prototype.board;
    delete Object.prototype.diameter;
    delete Object.prototype.width;
    delete Object.prototype.x;
    delete Object.prototype.port;
  }
}

// 30. PR #73 R15 falsification: non-string part.type, _validateUnitAxes orthogonality/det, thin lipDepth=0.01, getFromPlacement/getKeepouts single-read, pack() non-enumerable & real id, uncaptured builtins, and pure-browser _ctorCanHijackSpecies/Object[Symbol.species]
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const Core = FoundryCore;
  const Layout = require('./layout.js');
  const EnclosureMesh = require('./enclosure-mesh.js');

  // 30a. Core.inspect rejects non-string part.type { toString: () => 'button'|'led'|'i2c' } and flipping/throwing toString
  for (const kind of ['button', 'led', 'i2c']) {
    const pBad = { ...Core.defaults(), parts: [{ id: 'p1', type: { toString: () => kind }, pin: 34 }] };
    const rBad = Core.inspect(pBad);
    assert.ok(rBad.errors.some(e => /Invalid or duplicate component ID/i.test(e)), `R15 30a: non-string type ${kind} must be rejected`);
  }
  let typeFlip = 0;
  const rFlip = Core.inspect({ ...Core.defaults(), parts: [{ id: 'p1', type: { toString: () => (++typeFlip === 1 ? 'button' : 'led') }, pin: 34 }] });
  assert.ok(rFlip.errors.length > 0, 'R15 30a: flipping toString part.type must fail');
  const rThrow = Core.inspect({ ...Core.defaults(), parts: [{ id: 'p1', type: { toString: () => { throw new Error('boom'); } }, pin: 34 }] });
  assert.ok(rThrow.errors.length > 0, 'R15 30a: throwing toString part.type must fail');

  // 30b. FoundryLayout _validateUnitAxes rejects rank-1, sheared, left-handed bases
  const badAxesList = [
    [[1, 0, 0], [1, 0, 0], [0, 0, 1]],
    [[1, 0, 0], [0.5, Math.sqrt(0.75), 0], [0, 0, 1]],
    [[1, 0, 0], [0, 1, 0], [0, 0, -1]]
  ];
  for (const axes of badAxesList) {
    assert.throws(
      () => Layout.getKeepouts({ keepouts: [{ size: [2, 2, 2] }] }, { id: 'c1', center: [0, 0, 0], axes }),
      /orthogonal|right-handed|orthonormal/i,
      `R15 30b: bad axes ${JSON.stringify(axes)} must throw`
    );
  }

  // 30c. checkLidLocatingLip lipDepth=0.01 returns { interferes: false, excess: 0 } below loweredCeiling
  const dThin = { w: 40, l: 60, top: 20, wall: 2, lipDepth: 0.01, lipWidth: 2 };
  const belowBox = Layout.obb('b1', [0, 10, 0], [18, 9.9, 28], [0, 0, 0]);
  const lipRes = Layout.checkLidLocatingLip(belowBox, dThin);
  assert.strictEqual(lipRes.interferes, false, 'R15 30c: thin lipDepth=0.01 must not false-collide below loweredCeiling');
  assert.strictEqual(lipRes.excess, 0);

  // 30d. getFromPlacement ignores Object.prototype.custom and flipping non-string type
  Object.prototype.custom = [99, 99, 99];
  try {
    const gProto = Layout.get({ id: 'p1', type: 'custom' });
    assert.strictEqual(gProto.w, 10, 'R15 30d: Object.prototype.custom must not leak into default sizes');
  } finally {
    delete Object.prototype.custom;
  }
  const gFlip = Layout.get({ id: 'p1', type: { toString: () => 'led' } });
  assert.strictEqual(gFlip.w, 10);

  // 30e. getKeepouts reads componentOBB.id <= 1 time
  let obbIdReads = 0;
  const mockObb = {
    center: [0, 0, 0],
    axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    get id() { obbIdReads++; return 'cmp'; }
  };
  Layout.getKeepouts({ keepouts: [{ id: 'k1', size: [2, 2, 2] }] }, mockObb);
  assert.strictEqual(obbIdReads, 1, `R15 30e: componentOBB.id read ${obbIdReads} times (expected 1)`);

  // 30f. pack() preserves non-enumerable own mechanical/placement and reports real id when keepouts precedes id
  const pNonEnum = Core.defaults();
  const mechNonEnum = {};
  Object.defineProperty(mechNonEnum, 'fit', { value: 0.9, enumerable: false });
  Object.defineProperty(pNonEnum, 'mechanical', { value: mechNonEnum, enumerable: false });
  const badPart = {};
  Object.defineProperty(badPart, 'keepouts', { value: [1, 2, 3].concat(new Array(50).fill({})), enumerable: true });
  badPart.id = 'real_part_42';
  badPart.type = 'led';
  pNonEnum.parts = [badPart];
  assert.throws(() => Layout.pack(pNonEnum), /real_part_42/, 'R15 30f: pack() must report real id even when keepouts precedes id');
  const pValidNonEnum = Core.defaults();
  Object.defineProperty(pValidNonEnum, 'mechanical', { value: mechNonEnum, enumerable: false });
  const packedNE = Layout.pack(pValidNonEnum);
  assert.strictEqual(packedNE.project.mechanical, undefined, 'R16 30f: pack() must ignore non-enumerable own mechanical');
  Object.defineProperty(pValidNonEnum, 'wall', { value: 0.5, enumerable: false });
  assert.ok(Core.inspect(pValidNonEnum).errors.some(e => /wall/i.test(e)), 'R16 30f: Core.inspect ignores non-enumerable wall');
  const Slicer = require('./slicer.js');
  assert.strictEqual(Slicer.auditWallThickness(pValidNonEnum).pass, true, 'R16 30f: Slicer.auditWallThickness ignores non-enumerable wall (uses default 2.0)');
  const staleYawProj = { ...Core.defaults(), boardWidth: 28, boardLength: 52, clearance: 14, height: 26, layoutSettings: { enableBoardKeepouts: false }, parts: [{ id: 'b1', type: 'button', pin: 18, placement: { inside: true, x: 0, z: 0, y: 0, w: 6, l: 6, h: 5, yaw: 45 } }] };
  const packedYaw = Layout.pack(staleYawProj);
  assert.strictEqual(packedYaw.unplaced.length, 0, 'R16: stale-yaw button must be placed');
  const b1Packed = packedYaw.project.parts.find(x => x.id === 'b1');
  assert.ok(b1Packed && !('yaw' in b1Packed.placement), 'R16: pack() must delete stale placement.yaw when writing rotation');

  // 30g. Uncaptured builtins: ArrayBuffer.isView=() => false in parseSTL, Object.keys=() => [] in core.parseImport & layout.pack
  const origIsView = ArrayBuffer.isView;
  const origKeys = Object.keys;
  try {
    const sampleStl = new Uint8Array(EnclosureMesh.stl(EnclosureMesh.build(Core.defaults()).base.tris));
    ArrayBuffer.isView = () => false;
    assert.ok(EnclosureMesh.parseSTL(sampleStl).triangles > 0, 'R15 30g: parseSTL must use captured _isView');
    Object.keys = () => [];
    const imported = Core.parseImport(Core.defaults());
    assert.strictEqual(imported.boardWidth, Core.defaults().boardWidth, 'R15 30g: core.parseImport must use captured _keys');
    const packed = Layout.pack(Core.defaults());
    assert.strictEqual(packed.project.boardWidth, Core.defaults().boardWidth, 'R15 30g: layout.pack must use captured _keys');
  } finally {
    ArrayBuffer.isView = origIsView;
    Object.keys = origKeys;
  }

  // 30h. Pure-browser VM (no require, no structuredClone): _ctorCanHijackSpecies & Object[Symbol.species] trigger 0 trap/getter hits across all 5 Foundry files
  const foundryFiles = ['core.js', 'layout.js', 'enclosure-mesh.js', 'slicer.js', 'app.js'];
  for (const file of foundryFiles) {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
    const ctxObj = {
      console, Math, Number, String, Boolean, Array, Object, Function, Symbol, RegExp, Date, Error, TypeError,
      Promise, Map, Set, WeakMap, WeakSet, JSON, Reflect, Proxy, ArrayBuffer, DataView,
      Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array,
      structuredClone: undefined,
      require: undefined,
      document: { getElementById: () => ({ append() {}, replaceChildren() {}, setAttribute() {}, addEventListener() {}, dataset: {}, classList: { toggle() {} }, style: { setProperty() {} }, querySelector: () => null }) },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      window: { addEventListener() {} }
    };
    ctxObj.globalThis = ctxObj;
    const ctx = vm.createContext(ctxObj);
    let speciesHits = 0;
    let proxyHits = 0;
    Object.defineProperty(ctx.Object, Symbol.species, { configurable: true, get() { speciesHits++; return ctx.Promise; } });
    let instrumented;
    if (file === 'app.js') {
      instrumented = `${src.slice(0, src.indexOf('const undoStack='))};globalThis.__testIsPlain=isPlainObj;`;
    } else {
      const lastRet = src.lastIndexOf('return {');
      assert.ok(lastRet > 0, `R15 30h (${file}): expected return {`);
      instrumented = `${src.slice(0, lastRet)}globalThis.__testIsPlain=isPlainObj;${src.slice(lastRet)}`;
    }
    vm.runInContext(instrumented, ctx);
    const fn = ctx.__testIsPlain;
    assert.strictEqual(typeof fn, 'function', `R15 30h (${file}): __testIsPlain must be exposed`);
    const fakeCtor = new ctx.Proxy({}, { get() { proxyHits++; return undefined; }, getOwnPropertyDescriptor() { proxyHits++; return undefined; } });
    const o1 = {};
    o1.constructor = fakeCtor;
    assert.strictEqual(fn(o1), false, `R15 30h (${file}): Proxy constructor must be rejected`);
    assert.strictEqual(fn({}), false, `R15 30h (${file}): Object[Symbol.species] must reject without invoking getter`);
    assert.strictEqual(speciesHits, 0, `R15 30h (${file}): Object[Symbol.species] getter must have 0 hits`);
    assert.strictEqual(proxyHits, 0, `R15 30h (${file}): Proxy constructor traps must have 0 hits`);
    delete ctx.Object[Symbol.species];
  }
}

// 31. PR #73 R16 falsification: Object.prototype.constructor getter/Proxy/EvilPromise triggers 0 hits in pure-browser VM across all 5 Foundry files (sc=false & sc=true)
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const foundryFiles = ['core.js', 'layout.js', 'enclosure-mesh.js', 'slicer.js', 'app.js'];
  for (const useSC of [false, true]) {
    for (const file of foundryFiles) {
      const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
      const ctxObj = {
        console, Math, Number, String, Boolean, Array, Object, Function, Symbol, RegExp, Date, Error, TypeError,
        Promise, Map, Set, WeakMap, WeakSet, JSON, Reflect, Proxy, ArrayBuffer, DataView,
        Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array,
        structuredClone: useSC ? globalThis.structuredClone : undefined,
        require: undefined,
        document: { getElementById: () => ({ append() {}, replaceChildren() {}, setAttribute() {}, addEventListener() {}, dataset: {}, classList: { toggle() {} }, style: { setProperty() {} }, querySelector: () => null }) },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        window: { addEventListener() {} }
      };
      ctxObj.globalThis = ctxObj;
      const ctx = vm.createContext(ctxObj);
      let instrumented;
      if (file === 'app.js') {
        instrumented = `${src.slice(0, src.indexOf('const undoStack='))};globalThis.__testIsPlain=isPlainObj;`;
      } else {
        const lastRet = src.lastIndexOf('return {');
        instrumented = `${src.slice(0, lastRet)}globalThis.__testIsPlain=isPlainObj;${src.slice(lastRet)}`;
      }
      vm.runInContext(instrumented, ctx);
      const fn = ctx.__testIsPlain;
      let ctorHits = 0;
      const realmProto = vm.runInContext('Object.getPrototypeOf({})', ctx);
      const origDesc = Object.getOwnPropertyDescriptor(realmProto, 'constructor');
      Object.defineProperty(realmProto, 'constructor', {
        configurable: true,
        get() { ctorHits++; return ctx.Promise; }
      });
      const targetPlain = vm.runInContext('({})', ctx);
      const targetSlot = useSC ? vm.runInContext('({ f: () => 1 })', ctx) : targetPlain;
      try {
        assert.strictEqual(fn(targetSlot), false, `R16 31 (${file}, sc=${useSC}): mutated Object.prototype.constructor getter must reject`);
        if (useSC) fn(targetPlain);
        assert.strictEqual(ctorHits, 0, `R16 31 (${file}, sc=${useSC}): Object.prototype.constructor getter must have 0 hits`);
      } finally {
        Object.defineProperty(realmProto, 'constructor', origDesc);
      }
      // Proxy on Object.prototype.constructor
      let proxyHits = 0;
      const proxyCtor = new ctx.Proxy({}, { get() { proxyHits++; return undefined; }, getOwnPropertyDescriptor() { proxyHits++; return undefined; } });
      Object.defineProperty(realmProto, 'constructor', { configurable: true, value: proxyCtor, writable: true });
      try {
        assert.strictEqual(fn(targetSlot), false, `R16 31 (${file}, sc=${useSC}): Proxy Object.prototype.constructor must reject`);
        if (useSC) fn(targetPlain);
        assert.strictEqual(proxyHits, 0, `R16 31 (${file}, sc=${useSC}): Proxy Object.prototype.constructor traps must have 0 hits`);
      } finally {
        Object.defineProperty(realmProto, 'constructor', origDesc);
      }
    }
  }
}

// 32. PR #73 R17 falsification: inherited Function.prototype[Symbol.species], Object.setPrototypeOf(Object, evil), cross-realm ctor descriptor getters, non-enumerable array elements, and foundry/app.js redo() 41-step cap
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const foundryFiles = ['core.js', 'layout.js', 'enclosure-mesh.js', 'slicer.js', 'app.js'];
  for (const file of foundryFiles) {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
    const ctxObj = {
      console, Math, Number, String, Boolean, Array, Object, Function, Symbol, RegExp, Date, Error, TypeError,
      Promise, Map, Set, WeakMap, WeakSet, JSON, Reflect, Proxy, ArrayBuffer, DataView,
      Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array,
      structuredClone: undefined,
      require: undefined,
      document: { getElementById: () => ({ append() {}, replaceChildren() {}, setAttribute() {}, addEventListener() {}, dataset: {}, classList: { toggle() {} }, style: { setProperty() {} }, querySelector: () => null }) },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      window: { addEventListener() {} }
    };
    ctxObj.globalThis = ctxObj;
    const ctx = vm.createContext(ctxObj);
    let instrumented;
    if (file === 'app.js') {
      instrumented = `${src.slice(0, src.indexOf('const undoStack='))};globalThis.__testIsPlain=isPlainObj;`;
    } else {
      const lastRet = src.lastIndexOf('return {');
      instrumented = `${src.slice(0, lastRet)}globalThis.__testIsPlain=isPlainObj;${src.slice(lastRet)}`;
    }
    vm.runInContext(instrumented, ctx);
    const fn = ctx.__testIsPlain;
    const realmObj = vm.runInContext('({}).constructor', ctx);
    const fnProto = Object.getPrototypeOf(realmObj);
    const target = vm.runInContext('({})', ctx);

    // Inherited Function.prototype[Symbol.species]
    let speciesHits = 0;
    Object.defineProperty(fnProto, ctx.Symbol.species, { configurable: true, get() { speciesHits++; return ctx.Promise; } });
    try {
      assert.strictEqual(fn(target), false, `R17 32 (${file}): inherited Function.prototype[Symbol.species] must reject`);
      assert.strictEqual(speciesHits, 0, `R17 32 (${file}): Function.prototype[Symbol.species] getter must have 0 hits`);
    } finally {
      delete fnProto[ctx.Symbol.species];
    }

    // Object.setPrototypeOf(Object, evil)
    const origObjProto = Object.getPrototypeOf(realmObj);
    const evilProto = Object.create(null);
    Object.defineProperty(evilProto, ctx.Symbol.species, { configurable: true, get() { speciesHits++; return ctx.Promise; } });
    Object.setPrototypeOf(realmObj, evilProto);
    try {
      assert.strictEqual(fn(target), false, `R17 32 (${file}): Object.setPrototypeOf(Object, evil) must reject`);
      assert.strictEqual(speciesHits, 0, `R17 32 (${file}): evil Object proto species getter must have 0 hits`);
    } finally {
      Object.setPrototypeOf(realmObj, origObjProto);
    }

    // Cross-realm ctor getter on name/getOwnPropertyDescriptor must trigger 0 hits
    let ctorMetaHits = 0;
    const fakeObjCtor = function Object() {};
    const fakeProto = Object.create(null);
    Object.defineProperty(fakeObjCtor, 'prototype', { value: fakeProto, writable: false, enumerable: false, configurable: false });
    Object.defineProperty(fakeObjCtor, 'name', { get() { ctorMetaHits++; return 'Object'; } });
    Object.defineProperty(fakeObjCtor, 'getOwnPropertyDescriptor', { get() { ctorMetaHits++; return Object.getOwnPropertyDescriptor; } });
    Object.defineProperty(fakeProto, 'hasOwnProperty', { value: Object.prototype.hasOwnProperty, enumerable: false });
    Object.defineProperty(fakeProto, 'constructor', { value: fakeObjCtor, enumerable: false });
    assert.strictEqual(fn(Object.create(fakeProto)), false, `R17 32 (${file}): fake cross-realm ctor getter must reject`);
    assert.strictEqual(ctorMetaHits, 0, `R17 32 (${file}): cross-realm ctor name/gopd getters must have 0 hits`);
  }

  // Non-enumerable array elements rejected/skipped
  const badParts = [];
  Object.defineProperty(badParts, 0, { value: { id: 'led1', type: 'led', pin: 18, resistance: 330 }, enumerable: false, configurable: true });
  assert.throws(() => FoundryCore.parseImport({ ...FoundryCore.defaults(), parts: badParts }), /Sparse|Invalid/i);
  const badTris = [];
  Object.defineProperty(badTris, 0, { value: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], enumerable: false, configurable: true });
  assert.throws(() => require('./enclosure-mesh.js').auditTopology(badTris), /sparse|Malformed/i);

  // foundry/app.js redo() shifts undoStack (not redoStack) at MAX_HISTORY=40
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  assert.match(appSrc, /function redo\(\)\{if\(!redoStack\.length\)return;undoStack\.push\(JSON\.stringify\(project\)\);if\(undoStack\.length>MAX_HISTORY\)undoStack\.shift\(\);/, 'R17 32: foundry/app.js redo() must shift undoStack');
}

console.log('Passed 32 schema falsification checks.');














