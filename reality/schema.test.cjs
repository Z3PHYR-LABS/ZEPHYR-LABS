'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SpatialCore = require('./spatial-core.js');

console.log('--- Reality Spatial Schema & Falsification Tests ---');

// 1. Schema migration from unversioned / schema: 0 to schema: 1
{
  const legacy0 = {
    gravity: 9.8,
    bounce: 0.75,
    bodies: [
      { id: 'anchor', p: [0, 3, 0], v: [0, 0, 0], m: 1, r: 0.2, fixed: true, color: '#dfb36f' },
      { id: 'bob', p: [1, 2, 0], v: [0, 0, 1], m: 1, r: 0.4, fixed: false, color: '#c3a6ff' }
    ],
    springs: [
      { a: 0, b: 1, length: 1.5, k: 150, damping: 0.1 }
    ]
  };

  assert.equal(typeof SpatialCore.migrate, 'function', 'SpatialCore.migrate must be a function');
  const migrated = SpatialCore.migrate(legacy0);
  assert.equal(migrated.schema, 1, 'Legacy experiment must migrate to schema 1');
  assert.equal(migrated.gravity, 9.8, 'Gravity preserved');
  assert.equal(migrated.bodies.length, 2, 'Bodies preserved');
  assert.equal(migrated.springs.length, 1, 'Springs preserved');

  const validated = SpatialCore.validate(migrated);
  assert.equal(validated.schema, 1, 'Migrated experiment must pass validation');

  // Blank / empty input migration fallback
  const blankMigrated = SpatialCore.migrate({});
  assert.equal(blankMigrated.schema, 1, 'Blank input gets schema 1');
  assert.ok(blankMigrated.bodies.length >= 1, 'Blank input gets default bodies');
  assert.doesNotThrow(() => SpatialCore.validate(blankMigrated), 'Blank migrated must validate');
}

// 2. Rejection of future unsupported schema versions
{
  const def = SpatialCore.preset('pendulum');
  for (const badSchema of [2, 3, -1, 1.5, '1', null, NaN, Infinity]) {
    assert.throws(
      () => SpatialCore.validate({ ...def, schema: badSchema }),
      /schema|Invalid experiment/i,
      `Schema version ${badSchema} must be rejected by validate`
    );
  }

  assert.throws(
    () => SpatialCore.migrate({ ...def, schema: 2 }),
    /schema|unsupported/i,
    'Future schema 2 must be rejected by migrate'
  );
}

// 3. Top-level environment parameters bounds (gravity, bounce)
{
  const def = SpatialCore.preset('pendulum');

  for (const badGravity of [-51, 51, NaN, Infinity, -Infinity, '9.8', null, undefined]) {
    assert.throws(
      () => SpatialCore.validate({ ...def, gravity: badGravity }),
      /Invalid experiment/i,
      `Gravity ${badGravity} must be rejected`
    );
  }

  for (const badBounce of [-0.01, 1.01, NaN, Infinity, '0.75', null, undefined]) {
    assert.throws(
      () => SpatialCore.validate({ ...def, bounce: badBounce }),
      /Invalid experiment/i,
      `Bounce ${badBounce} must be rejected`
    );
  }
}

// 4. Body count limits (1 to 32 bodies)
{
  const def = SpatialCore.preset('pendulum');

  // Empty bodies array rejected
  assert.throws(
    () => SpatialCore.validate({ ...def, bodies: [] }),
    /Invalid experiment/i,
    'Empty bodies array must be rejected'
  );

  // 33 bodies rejected (max 32)
  const tooMany = Array.from({ length: 33 }, (_, i) =>
    SpatialCore.body(i, [0, 1, 0], [0, 0, 0], false, 0.3)
  );
  assert.throws(
    () => SpatialCore.validate({ ...def, bodies: tooMany, springs: [] }),
    /Invalid experiment/i,
    'Bodies array with > 32 bodies must be rejected'
  );
}

// 5. Body ID regex, uniqueness, and injection safety
{
  const def = SpatialCore.preset('pendulum');

  for (const badId of ['<script>', 'body 1', 'body@1', 'body/1', '', 'a'.repeat(65), null, 123]) {
    const s = {
      ...def,
      bodies: [
        { ...def.bodies[0], id: badId },
        def.bodies[1]
      ]
    };
    assert.throws(
      () => SpatialCore.validate(s),
      /Invalid body|Invalid experiment/i,
      `Body ID '${badId}' must be rejected`
    );
  }

  // Duplicate body IDs rejected
  const sDup = {
    ...def,
    bodies: [
      { ...def.bodies[0], id: 'same-id' },
      { ...def.bodies[1], id: 'same-id' }
    ]
  };
  assert.throws(
    () => SpatialCore.validate(sDup),
    /Invalid body ID|Invalid experiment/i,
    'Duplicate body ID must be rejected'
  );
}

// 6. Coordinate and velocity vector bounds (length 3, values in [-100, 100])
{
  const def = SpatialCore.preset('pendulum');

  for (const badPos of [
    [0, 0],
    [0, 0, 0, 0],
    [0, NaN, 0],
    [0, 0, Infinity],
    [-100.1, 0, 0],
    [0, 100.1, 0],
    'invalid',
    null
  ]) {
    const s = {
      ...def,
      bodies: [
        { ...def.bodies[0], p: badPos },
        def.bodies[1]
      ]
    };
    assert.throws(
      () => SpatialCore.validate(s),
      /Invalid body|Invalid experiment/i,
      `Position ${JSON.stringify(badPos)} must be rejected`
    );
  }

  for (const badVel of [
    [0, 0],
    [0, 0, 0, 0],
    [0, NaN, 0],
    [0, 0, -Infinity],
    [101, 0, 0],
    null
  ]) {
    const s = {
      ...def,
      bodies: [
        def.bodies[0],
        { ...def.bodies[1], v: badVel }
      ]
    };
    assert.throws(
      () => SpatialCore.validate(s),
      /Invalid body|Invalid experiment/i,
      `Velocity ${JSON.stringify(badVel)} must be rejected`
    );
  }
}

// 7. Physical property bounds (m strictly positive, r strictly positive, color)
{
  const def = SpatialCore.preset('pendulum');

  for (const badMass of [0, -1, 0.009, 100.1, NaN, Infinity, -Infinity, '1', null]) {
    const s = {
      ...def,
      bodies: [
        { ...def.bodies[0], m: badMass },
        def.bodies[1]
      ]
    };
    assert.throws(
      () => SpatialCore.validate(s),
      /Invalid body|Invalid experiment/i,
      `Mass ${badMass} must be rejected`
    );
  }

  for (const badRadius of [0, -0.1, 0.019, 2.01, NaN, Infinity, '0.4', null]) {
    const s = {
      ...def,
      bodies: [
        { ...def.bodies[0], r: badRadius },
        def.bodies[1]
      ]
    };
    assert.throws(
      () => SpatialCore.validate(s),
      /Invalid body|Invalid experiment/i,
      `Radius ${badRadius} must be rejected`
    );
  }

  for (const badColor of ['#fff', 'red', '#11223344', '#12345g', '', null, 123456]) {
    const s = {
      ...def,
      bodies: [
        { ...def.bodies[0], color: badColor },
        def.bodies[1]
      ]
    };
    assert.throws(
      () => SpatialCore.validate(s),
      /Invalid body|Invalid experiment/i,
      `Color ${badColor} must be rejected`
    );
  }
}

// 8. Spring limits, connectivity, self-connection, and legacy string ID resolution
{
  const def = SpatialCore.preset('pendulum');

  // Self-connecting spring rejected
  assert.throws(
    () => SpatialCore.validate({ ...def, springs: [{ a: 0, b: 0, length: 1, k: 50, damping: 0.1 }] }),
    /Invalid spring|Invalid experiment/i,
    'Self-connecting spring (a === b) must be rejected'
  );

  // Out of bounds spring endpoints
  assert.throws(
    () => SpatialCore.validate({ ...def, springs: [{ a: 0, b: 2, length: 1, k: 50, damping: 0.1 }] }),
    /Invalid spring|Invalid experiment/i,
    'Spring pointing to nonexistent body index must be rejected'
  );
  assert.throws(
    () => SpatialCore.validate({ ...def, springs: [{ a: -1, b: 1, length: 1, k: 50, damping: 0.1 }] }),
    /Invalid spring|Invalid experiment/i,
    'Spring with negative body index must be rejected'
  );

  // Exceeding 64 springs
  const tooManySprings = Array.from({ length: 65 }, () => ({ a: 0, b: 1, length: 1, k: 10, damping: 0 }));
  assert.throws(
    () => SpatialCore.validate({ ...def, springs: tooManySprings }),
    /Invalid experiment/i,
    'Spring count > 64 must be rejected'
  );

  // Spring physical parameter bounds
  for (const badLen of [0.04, 20.01, -1, NaN, Infinity, null]) {
    assert.throws(
      () => SpatialCore.validate({ ...def, springs: [{ a: 0, b: 1, length: badLen, k: 50, damping: 0.1 }] }),
      /Invalid spring|Invalid experiment/i,
      `Spring length ${badLen} must be rejected`
    );
  }

  for (const badK of [-1, 500.1, NaN, Infinity, null]) {
    assert.throws(
      () => SpatialCore.validate({ ...def, springs: [{ a: 0, b: 1, length: 1, k: badK, damping: 0.1 }] }),
      /Invalid spring|Invalid experiment/i,
      `Spring stiffness ${badK} must be rejected`
    );
  }

  for (const badDamp of [-0.1, 50.1, NaN, Infinity, null]) {
    assert.throws(
      () => SpatialCore.validate({ ...def, springs: [{ a: 0, b: 1, length: 1, k: 50, damping: badDamp }] }),
      /Invalid spring|Invalid experiment/i,
      `Spring damping ${badDamp} must be rejected`
    );
  }

  // String ID spring migration
  const legacyStringSprings = {
    schema: 1,
    gravity: 9.8,
    bounce: 0.75,
    bodies: [
      { id: 'top-anchor', p: [0, 3, 0], v: [0, 0, 0], m: 1, r: 0.2, fixed: true, color: '#dfb36f' },
      { id: 'swing-weight', p: [1, 2, 0], v: [0, 0, 0], m: 1, r: 0.4, fixed: false, color: '#c3a6ff' }
    ],
    springs: [
      { a: 'top-anchor', b: 'swing-weight', length: 1.5, k: 100, damping: 0.1 }
    ]
  };
  const resolved = SpatialCore.migrate(legacyStringSprings);
  assert.equal(resolved.springs[0].a, 0, 'String anchor ID mapped to body index 0');
  assert.equal(resolved.springs[0].b, 1, 'String weight ID mapped to body index 1');
  assert.doesNotThrow(() => SpatialCore.validate(resolved), 'Resolved spring passes validation');

  // Dangling string ID rejected in migration
  const danglingStringSprings = {
    ...legacyStringSprings,
    springs: [{ a: 'top-anchor', b: 'non-existent-id', length: 1.5, k: 100, damping: 0.1 }]
  };
  assert.throws(
    () => SpatialCore.migrate(danglingStringSprings),
    /dangling|Invalid spring/i,
    'Dangling string spring reference must be rejected'
  );
}

// 9. Prototype pollution defense in safeClone, migrate, and normalize
{
  assert.equal(typeof SpatialCore.normalize, 'function', 'SpatialCore.normalize must be a function');
  assert.equal(typeof SpatialCore.safeClone, 'function', 'SpatialCore.safeClone must be a function');

  const evil = {
    schema: 1,
    gravity: 9.8,
    bounce: 0.75,
    constructor: 'polluted',
    bodies: [
      { id: 'b1', p: [0, 0, 0], v: [0, 0, 0], m: 1, r: 0.3, fixed: false, color: '#ffffff' }
    ],
    springs: []
  };
  Object.defineProperty(evil, '__proto__', {
    value: { polluted: true },
    enumerable: true,
    configurable: true
  });

  const normalized = SpatialCore.normalize(evil);
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must not be polluted');
  assert.equal(Object.hasOwn(normalized, 'constructor'), false, 'constructor key stripped');
  assert.equal(Object.hasOwn(normalized, '__proto__'), false, '__proto__ key stripped');
}

// 10. Finite-state rejection during simulation
{
  const def = SpatialCore.preset('pendulum');

  // Non-finite or invalid dt rejected
  for (const badDt of [0, -0.01, NaN, Infinity, -Infinity, 0.11, '0.01']) {
    assert.throws(
      () => SpatialCore.step(SpatialCore.safeClone(def), badDt),
      /dt|Numerical instability|Invalid/i,
      `Time step ${badDt} must be rejected`
    );
  }

  // Non-finite position injected into step triggers instability detection
  const stateWithNan = SpatialCore.safeClone(def);
  stateWithNan.bodies[1].p[0] = NaN;
  assert.throws(
    () => SpatialCore.step(stateWithNan),
    /Numerical instability/i,
    'Simulation step on NaN position must throw Numerical instability'
  );

  // Non-finite velocity injected
  const stateWithInf = SpatialCore.safeClone(def);
  stateWithInf.bodies[1].v[1] = Infinity;
  assert.throws(
    () => SpatialCore.step(stateWithInf),
    /Numerical instability/i,
    'Simulation step on Infinity velocity must throw Numerical instability'
  );
}

// 11. Energy decomposition and conservation on harmonic oscillator
{
  const s = SpatialCore.validate(SpatialCore.preset('oscillator'));
  const initialEnergy = SpatialCore.energy(s);

  assert.ok(Number.isFinite(initialEnergy.kinetic), 'Kinetic energy finite');
  assert.ok(Number.isFinite(initialEnergy.gravity), 'Gravity energy finite');
  assert.ok(Number.isFinite(initialEnergy.elastic), 'Elastic energy finite');
  assert.ok(Number.isFinite(initialEnergy.total), 'Total energy finite');
  assert.ok(initialEnergy.elastic > 0, 'Initial spring has non-zero elastic potential');

  let maxDrift = 0;
  for (let i = 0; i < 2400; i++) {
    SpatialCore.step(s);
    const cur = SpatialCore.energy(s).total;
    maxDrift = Math.max(maxDrift, Math.abs(cur - initialEnergy.total) / initialEnergy.total);
  }
  assert.ok(maxDrift < 0.03, `Harmonic oscillator energy drift ${maxDrift} exceeds 0.03 limit`);
}

// 12. Golden experiment fixtures roundtrip
{
  const fixturesDir = path.join(__dirname, 'fixtures');
  const fixtureNames = ['oscillator.json', 'pendulum.json', 'chain.json', 'collision.json'];

  for (const name of fixtureNames) {
    const raw = fs.readFileSync(path.join(fixturesDir, name), 'utf8');
    const parsed = JSON.parse(raw);

    const validated = SpatialCore.validate(parsed);
    assert.equal(validated.schema, 1, `${name} has schema 1`);
    assert.ok(validated.bodies.length >= 2, `${name} has bodies`);

    // Step test
    const copy = SpatialCore.safeClone(validated);
    for (let step = 0; step < 120; step++) {
      SpatialCore.step(copy);
    }
    assert.ok(copy.bodies.every(b => b.p.every(Number.isFinite)), `${name} steps stably`);

    // Roundtrip test
    const serialized = JSON.stringify(validated);
    const revalidated = SpatialCore.validate(JSON.parse(serialized));
    assert.deepEqual(validated, revalidated, `${name} roundtrips with deep equality`);
  }
}

// 13. linkPose geometric accuracy
{
  const a = [0, 0, 0];
  const b = [1, 2, 3];
  const link = SpatialCore.linkPose(a, b);
  assert.ok(Math.abs(link.length - Math.sqrt(14)) < 1e-9, 'Link length matches distance');
  assert.ok(Math.abs(link.pose[0] - 0.5) < 1e-9, 'Link midpoint x');
  assert.ok(Math.abs(link.pose[1] - 1.0) < 1e-9, 'Link midpoint y');
  assert.ok(Math.abs(link.pose[2] - 1.5) < 1e-9, 'Link midpoint z');
  assert.ok(link.pose.every(Number.isFinite), 'All linkPose components finite');
}

// 14. Fixed body invariant (zero velocity enforced upon migration and stepping)
{
  const def = SpatialCore.preset('pendulum');
  assert.equal(def.bodies[0].fixed, true, 'Anchor is fixed');
  assert.deepEqual(def.bodies[0].v, [0, 0, 0], 'Fixed anchor starts with zero velocity');

  // Even if user provides non-zero velocity on fixed body, migration zeroes it
  const dirty = {
    ...def,
    bodies: [
      { ...def.bodies[0], v: [5, 10, -3] },
      def.bodies[1]
    ]
  };
  const cleaned = SpatialCore.migrate(dirty);
  assert.deepEqual(cleaned.bodies[0].v, [0, 0, 0], 'Fixed body velocity zeroed on migrate');
  SpatialCore.step(cleaned);
  assert.deepEqual(cleaned.bodies[0].v, [0, 0, 0], 'Fixed body velocity remains zero after step');
}

// 15. Coupled mass/damping stability check and energy dissipation invariant (P1 defect regression)
{
  const s = SpatialCore.preset('oscillator');
  s.bodies[1].m = 0.01;
  s.bodies[1].v = [1, 0, 0];
  s.springs[0] = { a: 0, b: 1, length: 2, k: 0, damping: 50 };

  // 1. validate must reject this combination because damping (50) is unstable for m=0.01 at nominal dt (240 Hz)
  assert.throws(
    () => SpatialCore.validate(s),
    /stability|Invalid spring/i,
    'Damping exceeding stability limit for connected mass must be rejected by validate'
  );

  // 2. migrate must clamp damping to coupled stability limit
  const migrated = SpatialCore.migrate(s);
  assert.doesNotThrow(() => SpatialCore.validate(migrated), 'Migrated damped oscillator must validate');

  // 3. Dissipation invariant: under zero stiffness and zero gravity, damping MUST strictly dissipate energy, not amplify it
  const initialE = SpatialCore.energy(migrated).total;
  SpatialCore.step(migrated);
  const afterStepE = SpatialCore.energy(migrated).total;
  assert.ok(afterStepE <= initialE, `Energy must dissipate or conserve: initial=${initialE}, after=${afterStepE}`);

  // 4. Multi-step test: verify 240 steps without throwing or energy explosion
  for (let i = 0; i < 240; i++) {
    SpatialCore.step(migrated);
    const e = SpatialCore.energy(migrated).total;
    assert.ok(e <= initialE, `Energy at step ${i} (${e}) must not exceed initial (${initialE})`);
  }
}

// 16. Cumulative multi-link damping stability and monotonic dissipation (P1 multi-link regression)
{
  const bs = [
    { id: "moving", p: [0, 0, 0], v: [1, 0, 0], m: 0.01, r: 0.2, fixed: false, color: "#75e4c1" },
    { id: "a1", p: [-3, 0, 0], v: [0, 0, 0], m: 1, r: 0.02, fixed: true, color: "#dfb36f" },
    { id: "a2", p: [-2, 0, 0], v: [0, 0, 0], m: 1, r: 0.02, fixed: true, color: "#dfb36f" },
    { id: "a3", p: [-1, 0, 0], v: [0, 0, 0], m: 1, r: 0.02, fixed: true, color: "#dfb36f" },
    { id: "a4", p: [1, 0, 0], v: [0, 0, 0], m: 1, r: 0.02, fixed: true, color: "#dfb36f" },
    { id: "a5", p: [2, 0, 0], v: [0, 0, 0], m: 1, r: 0.02, fixed: true, color: "#dfb36f" },
    { id: "a6", p: [3, 0, 0], v: [0, 0, 0], m: 1, r: 0.02, fixed: true, color: "#dfb36f" }
  ];
  const springs = [1, 2, 3, 4, 5, 6].map(idx => ({ a: 0, b: idx, length: 1, k: 0, damping: 2.4 }));
  const s = { schema: 1, gravity: 0, bounce: 1, bodies: bs, springs };

  // 1. validate must reject excessive cumulative damping on moving body (6 * 2.4 = 14.4 > 240 * 0.01 = 2.4)
  assert.throws(
    () => SpatialCore.validate(s),
    /cumulative damping|stability|Invalid spring/i,
    'Cumulative damping exceeding body mass capacity must be rejected by validate'
  );

  // 2. migrate must scale cumulative damping to stability limit
  const migrated = SpatialCore.migrate(s);
  assert.doesNotThrow(() => SpatialCore.validate(migrated), 'Migrated multi-link system must validate');

  // 3. Multi-link dissipation invariant: energy must strictly decrease or conserve under zero gravity/stiffness
  const initialE = SpatialCore.energy(migrated).total;
  for (let step = 0; step < 600; step++) {
    SpatialCore.step(migrated);
    const curE = SpatialCore.energy(migrated).total;
    assert.ok(curE <= initialE + 1e-12, `Step ${step}: energy ${curE} must not exceed initial ${initialE}`);
  }
}

console.log('Passed 16 Reality spatial schema falsification checks.');
