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

console.log('Passed 20 schema falsification checks.');





