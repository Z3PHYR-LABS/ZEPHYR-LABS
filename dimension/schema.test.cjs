'use strict';
const assert = require('node:assert/strict');
const DimensionCore = require('./core.js');

console.log('--- Dimension Schema & Falsification Tests ---');

// 1. Schema migration from unversioned / schema: 0 to schema: 1
{
  const legacy0 = {
    duration: 5,
    mode: 'time',
    background: '#112233',
    camera: { yaw: 0, pitch: 0, distance: 10 },
    objects: [
      { id: 'cube1', shape: 'cube', color: '#ff0000', scale: 1, from: [0, 0, 0, 0, 0, 0], to: [1, 1, 1, 0, 0, 0], easing: 'linear' }
    ]
  };
  assert.equal(typeof DimensionCore.migrate, 'function', 'DimensionCore.migrate must be a function');
  const migrated = DimensionCore.migrate(legacy0);
  assert.equal(migrated.schema, 1, 'Legacy scene must be migrated to schema 1');
  assert.equal(migrated.duration, 5, 'Duration preserved');
  assert.equal(migrated.objects[0].id, 'cube1', 'Objects preserved');
  const validated = DimensionCore.validate(migrated);
  assert.equal(validated.schema, 1, 'Migrated scene must pass validation');

  // Completely blank object fallback
  const blankMigrated = DimensionCore.migrate({});
  assert.equal(blankMigrated.schema, 1, 'Blank input gets schema 1');
  assert.ok(blankMigrated.objects.length >= 1, 'Blank input gets default objects');
  assert.doesNotThrow(() => DimensionCore.validate(blankMigrated), 'Blank migrated must validate');
}

// 2. Rejection of future unsupported schema versions
{
  assert.throws(
    () => DimensionCore.validate({ ...DimensionCore.defaults(), schema: 2 }),
    /schema|Invalid scene/i,
    'Future schema 2 must be rejected'
  );
  assert.throws(
    () => DimensionCore.migrate({ ...DimensionCore.defaults(), schema: 2 }),
    /schema/i,
    'Future schema 2 must be rejected by migrate'
  );
}

// 3. Top-level duration, mode, background bounds
{
  const defaults = DimensionCore.defaults();

  for (const badDur of [0, 0.99, 30.01, -5, NaN, Infinity, '6', null]) {
    assert.throws(
      () => DimensionCore.validate({ ...defaults, duration: badDur }),
      /Invalid scene/i,
      `Duration ${badDur} must be rejected`
    );
  }

  for (const badMode of ['invalid', 'TIME', 'scrollable', '', null, 123]) {
    assert.throws(
      () => DimensionCore.validate({ ...defaults, mode: badMode }),
      /Invalid scene/i,
      `Mode ${badMode} must be rejected`
    );
  }

  for (const badBg of ['#fff', 'red', '#11223344', '#12345g', '', null, 123456]) {
    assert.throws(
      () => DimensionCore.validate({ ...defaults, background: badBg }),
      /Invalid scene/i,
      `Background ${badBg} must be rejected`
    );
  }
}

// 4. Camera bounds validation
{
  const defaults = DimensionCore.defaults();

  for (const badYaw of [-6.3, 6.3, NaN, Infinity, '0']) {
    assert.throws(
      () => DimensionCore.validate({ ...defaults, camera: { ...defaults.camera, yaw: badYaw } }),
      /Invalid scene/i,
      `Camera yaw ${badYaw} must be rejected`
    );
  }

  for (const badPitch of [-1.51, 1.51, NaN, Infinity, '0']) {
    assert.throws(
      () => DimensionCore.validate({ ...defaults, camera: { ...defaults.camera, pitch: badPitch } }),
      /Invalid scene/i,
      `Camera pitch ${badPitch} must be rejected`
    );
  }

  for (const badDist of [2.99, 30.01, -1, NaN, Infinity, '8']) {
    assert.throws(
      () => DimensionCore.validate({ ...defaults, camera: { ...defaults.camera, distance: badDist } }),
      /Invalid scene/i,
      `Camera distance ${badDist} must be rejected`
    );
  }
}

// 5. Scene object count limit (max 24)
{
  const s = DimensionCore.defaults();
  s.objects = Array.from({ length: 25 }, (_, i) => ({
    id: `obj_${i}`,
    shape: 'cube',
    color: '#112233',
    scale: 1,
    from: [0, 0, 0, 0, 0, 0],
    to: [1, 0, 0, 0, 0, 0],
    easing: 'linear'
  }));
  assert.throws(() => DimensionCore.validate(s), /Invalid scene/i, 'Scenes with > 24 objects must be rejected');
}

// 6. Object ID regex, uniqueness, and XSS safety
{
  const defaults = DimensionCore.defaults();

  for (const badId of ['<script>', 'obj 1', 'obj@1', 'obj/1', '', 'a'.repeat(33), null, 123]) {
    const s = { ...defaults, objects: [{ ...defaults.objects[0], id: badId }] };
    assert.throws(() => DimensionCore.validate(s), /Invalid object|Invalid scene/i, `ID '${badId}' must be rejected`);
  }

  // Duplicate ID
  const sDup = {
    ...defaults,
    objects: [
      { ...defaults.objects[0], id: 'same_id' },
      { ...defaults.objects[1], id: 'same_id' }
    ]
  };
  assert.throws(() => DimensionCore.validate(sDup), /Invalid object|Invalid scene/i, 'Duplicate object ID must be rejected');
}

// 7. Object scale: both scalar and 3-element vector supported
{
  const defaults = DimensionCore.defaults();
  const sScalar = {
    ...defaults,
    objects: [{ ...defaults.objects[0], scale: 2.5 }]
  };
  assert.doesNotThrow(() => DimensionCore.validate(sScalar), 'Scalar scale in range must be accepted');

  const sVector = {
    ...defaults,
    objects: [{ ...defaults.objects[0], scale: [0.5, 1.2, 2.0] }]
  };
  assert.doesNotThrow(() => DimensionCore.validate(sVector), '3-element scale vector in range must be accepted');

  for (const badScale of [0.09, 3.01, -1, NaN, Infinity, [1, 2], [1, 2, 3, 4], [0.05, 1, 1], [1, 1, 3.5]]) {
    const sBad = { ...defaults, objects: [{ ...defaults.objects[0], scale: badScale }] };
    assert.throws(() => DimensionCore.validate(sBad), /Invalid object/i, `Scale ${JSON.stringify(badScale)} must be rejected`);
  }
}

// 8. Transform pose vector bounds (length 6, values in [-20, 20])
{
  const defaults = DimensionCore.defaults();

  for (const badPose of [
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 20.01],
    [-20.01, 0, 0, 0, 0, 0],
    [0, NaN, 0, 0, 0, 0],
    [0, 0, Infinity, 0, 0, 0],
    'invalid'
  ]) {
    const sBad = { ...defaults, objects: [{ ...defaults.objects[0], from: badPose }] };
    assert.throws(() => DimensionCore.validate(sBad), /Invalid object/i, `Pose ${JSON.stringify(badPose)} must be rejected`);
  }
}

// 9. Keyframe limits and monotonic tick validation
{
  const o = { from: [0, 0, 0, 0, 0, 0], to: [1, 1, 1, 0, 0, 0], easing: 'linear' };

  // Cannot exceed 62 intermediate keys
  for (let tick = 10; tick < 10 + 62; tick++) {
    DimensionCore.timeline.put(o, tick, [0, 0, 0, 0, 0, 0], 'linear');
  }
  assert.equal(o.keys.length, 62, 'Exactly 62 keys inserted');
  assert.throws(
    () => DimensionCore.timeline.put(o, 800, [0, 0, 0, 0, 0, 0], 'linear'),
    /Maximum 62 intermediate keyframes/i,
    '63rd keyframe must be rejected'
  );

  // Non-monotonic keys in validateKeys
  assert.equal(
    DimensionCore.timeline.validateKeys({
      keys: [
        { tick: 200, pose: [0, 0, 0, 0, 0, 0], easing: 'linear' },
        { tick: 150, pose: [0, 0, 0, 0, 0, 0], easing: 'linear' }
      ]
    }),
    false,
    'Non-monotonic ticks must be rejected'
  );
}

// 10. Material range validation
{
  assert.ok(DimensionCore.assets.validMaterial({ metalness: 0, roughness: 0.08, emission: 0 }), 'Min material bounds valid');
  assert.ok(DimensionCore.assets.validMaterial({ metalness: 1, roughness: 1, emission: 3 }), 'Max material bounds valid');
  assert.ok(!DimensionCore.assets.validMaterial({ metalness: -0.01 }), 'Negative metalness invalid');
  assert.ok(!DimensionCore.assets.validMaterial({ metalness: 1.01 }), 'Excess metalness invalid');
  assert.ok(!DimensionCore.assets.validMaterial({ roughness: 0.07 }), 'Roughness < 0.08 invalid');
  assert.ok(!DimensionCore.assets.validMaterial({ emission: 3.1 }), 'Emission > 3 invalid');
}

// 11. Prototype pollution defense in normalize and migrate
{
  assert.equal(typeof DimensionCore.normalize, 'function', 'DimensionCore.normalize must be a function');
  const evil = {
    schema: 1,
    duration: 6,
    mode: 'time',
    background: '#10101d',
    camera: { yaw: 0, pitch: 0, distance: 8, constructor: 'polluted' },
    objects: [
      { id: 'cube', shape: 'cube', color: '#112233', scale: 1, from: [0,0,0,0,0,0], to: [1,0,0,0,0,0], easing: 'linear' }
    ]
  };
  Object.defineProperty(evil.camera, '__proto__', {
    value: { polluted: true },
    enumerable: true,
    configurable: true
  });

  const normalized = DimensionCore.normalize(evil);
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must not be polluted');
  assert.equal(Object.hasOwn(normalized.camera, 'constructor'), false, 'constructor key stripped');
  assert.equal(Object.hasOwn(normalized.camera, '__proto__'), false, '__proto__ key stripped');
}

// 12. Geometry budget enforcement (<= 720,000 vertices)
{
  const defaults = DimensionCore.defaults();
  const bigMesh = {
    vertices: new Array(720006).fill(0),
    indices: [0, 1, 2]
  };
  // Fake mesh vertices for testing geometry budget logic
  const sOverBudget = {
    ...defaults,
    objects: [{ ...defaults.objects[0], shape: 'imported', mesh: bigMesh }]
  };
  assert.throws(
    () => DimensionCore.validate(sOverBudget),
    /budget|Invalid object/i,
    'Scene exceeding geometry budget must be rejected'
  );
}

// 13. SCI-003: migrate() preserves explicit empty objects: [] array instead of resurrecting defaults
{
  const emptyScene = { ...DimensionCore.defaults(), objects: [] };
  const migrated = DimensionCore.migrate(emptyScene);
  assert.deepEqual(migrated.objects, [], 'Explicit empty objects: [] must be preserved by migrate()');
  assert.doesNotThrow(() => DimensionCore.validate(migrated), 'Empty-object scene must pass validate()');
}

// 14. ARB-R4-002 falsification: migrate() does not pass (item, index, array) to safeClone via .map(safeClone)
{
  const migratedFallback = DimensionCore.migrate({ schema: 1, duration: 6, mode: 'time', background: '#10101d' });
  assert.ok(Array.isArray(migratedFallback.objects) && migratedFallback.objects.length >= 1, 'Fallback objects cloned cleanly');
  let deep = { leaf: 1 };
  for (let i = 0; i < 80; i++) deep = { nested: deep };
  assert.throws(
    () => DimensionCore.migrate({ schema: 1, duration: 6, mode: 'time', background: '#10101d', objects: [{ id: 'a' }, { id: 'b', extra: deep }] }),
    err => err instanceof Error && !(err instanceof RangeError) && /depth/i.test(err.message),
    'DimensionCore.migrate must enforce maxDepth=64 on deeply nested objects'
  );
}

// 15. ARB-R7-002 falsification: DimensionCore.migrate rejects invalid schema values (-1, NaN, null, '1', 2, 0.5)
{
  const base = DimensionCore.defaults();
  for (const badSchema of [-1, NaN, null, '1', '2', 2, 0.5, Infinity, true, {}]) {
    assert.throws(
      () => DimensionCore.migrate({ ...base, schema: badSchema }),
      /schema/i,
      `ARB-R7-002: DimensionCore.migrate must reject invalid schema ${JSON.stringify(badSchema)}`
    );
  }
  for (const okSchema of [undefined, 0, 1]) {
    const input = { ...base };
    if (okSchema === undefined) delete input.schema;
    else input.schema = okSchema;
    const res = DimensionCore.migrate(input);
    assert.equal(res.schema, 1, `ARB-R7-002: DimensionCore.migrate must accept schema=${String(okSchema)} and return schema 1`);
  }
}

// 16. ARB-R11-002 falsification: DimensionCore.migrate deterministically deduplicates duplicate object IDs within 32-char limit
{
  const base = DimensionCore.defaults();
  const longId = 'x'.repeat(32);
  const raw = {
    ...base,
    objects: [
      { ...base.objects[0], id: 'dup' },
      { ...base.objects[0], id: 'dup' },
      { ...base.objects[0], id: longId },
      { ...base.objects[0], id: longId }
    ]
  };
  const migrated = DimensionCore.migrate(raw);
  const validated = DimensionCore.validate(migrated);
  const ids = validated.objects.map(o => o.id);
  assert.equal(new Set(ids).size, 4, `ARB-R11-002: All deduplicated IDs must be unique, got ${JSON.stringify(ids)}`);
  for (const id of ids) {
    assert.ok(id.length >= 1 && id.length <= 32, `ARB-R11-002: Deduplicated ID "${id}" must be 1..32 chars`);
  }
  assert.deepEqual(
    DimensionCore.migrate(migrated).objects.map(o => o.id),
    ids,
    'ARB-R11-002: migrate() must be idempotent on deduplicated IDs'
  );
}

// 17. ARB-R12-002 falsification: DimensionCore.migrate must not let duplicate IDs steal later unique IDs
{
  const base = DimensionCore.defaults();
  const raw = {
    ...base,
    objects: [
      { ...base.objects[0], id: 'orb' },
      { ...base.objects[0], id: 'orb' },
      { ...base.objects[0], id: 'orb-1' }
    ]
  };
  const migrated = DimensionCore.migrate(raw);
  assert.deepEqual(
    migrated.objects.map(o => o.id),
    ['orb', 'orb-2', 'orb-1'],
    `ARB-R12-002: duplicate 'orb' must skip reserved 'orb-1' and use 'orb-2', got ${JSON.stringify(migrated.objects.map(o => o.id))}`
  );
  assert.doesNotThrow(() => DimensionCore.validate(migrated), 'ARB-R12-002: migrated scene must pass validate()');
}

// 18. ARB-R13-002 falsification: DimensionCore.migrate must not let invalid-ID object steal later explicit obj_1 ID
{
  const base = DimensionCore.defaults();
  const raw = {
    ...base,
    objects: [
      { ...base.objects[0], id: 'bad id!', shape: 'cube' },
      { ...base.objects[0], id: 'obj_1', shape: 'sphere' }
    ]
  };
  const migrated = DimensionCore.migrate(raw);
  assert.equal(migrated.objects[1].id, 'obj_1', `ARB-R13-002: second object must keep explicit 'obj_1', got ${JSON.stringify(migrated.objects.map(o => o.id))}`);
  assert.notEqual(migrated.objects[0].id, 'obj_1', 'ARB-R13-002: first invalid-ID object must not steal obj_1');
  assert.doesNotThrow(() => DimensionCore.validate(migrated), 'ARB-R13-002: migrated scene must pass validate()');
}

console.log('Passed 18 Dimension schema falsification checks.');

