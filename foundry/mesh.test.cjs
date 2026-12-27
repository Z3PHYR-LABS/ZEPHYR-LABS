'use strict';

const assert = require('assert');
const EnclosureMesh = require('./enclosure-mesh.js');

console.log('--- Foundry Raw STL Topology & Winding Falsification Tests ---');

// Helper to construct a synthetic binary STL buffer from triangle vertices
function buildBinarySTL(triangles, name = 'TestModel') {
  const count = triangles.length;
  const out = new ArrayBuffer(84 + 50 * count);
  const view = new DataView(out);
  const bytes = new Uint8Array(out);

  for (let i = 0; i < Math.min(name.length, 80); i++) {
    bytes[i] = name.charCodeAt(i) & 127;
  }
  view.setUint32(80, count, true);

  let offset = 84;
  for (const [a, b, c] of triangles) {
    // Normal calculation
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0]
    ];
    const len = Math.hypot(...n);
    const norm = len > 0 ? n.map(x => x / len) : [0, 0, 0];

    for (const val of [...norm, ...a, ...b, ...c]) {
      view.setFloat32(offset, val, true);
      offset += 4;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }
  return out;
}

// Canonical closed tetrahedron vertices
const tetV = [
  [0, 0, 0],
  [10, 0, 0],
  [0, 10, 0],
  [0, 0, 10]
];
// Counter-clockwise outward winding facets for tetrahedron
const validTetTris = [
  [tetV[0], tetV[2], tetV[1]], // base in XY plane (normal -Z)
  [tetV[0], tetV[1], tetV[3]], // front in XZ plane (normal -Y)
  [tetV[0], tetV[3], tetV[2]], // left in YZ plane (normal -X)
  [tetV[1], tetV[2], tetV[3]]  // sloped outer face (normal +X+Y+Z)
];
const tetVolume = (10 * 10 * 10) / 6; // 166.666667 mm^3

// Test 1: Valid Base & Lid binary STL round-trip and analytical volume verification
{
  const p = { boardWidth: 30, boardLength: 50, clearance: 5, wall: 2, height: 20 };
  const model = EnclosureMesh.build(p);
  const baseSTL = EnclosureMesh.stl(model.base.tris);
  const lidSTL = EnclosureMesh.stl(model.lid.tris);

  const baseAudit = EnclosureMesh.parseSTL(baseSTL);
  assert.strictEqual(baseAudit.watertight, true, 'Base STL must be watertight');
  assert.strictEqual(baseAudit.triangles, model.base.tris.length, 'Triangle count must match');
  assert.strictEqual(baseAudit.openEdges, 0, 'Base STL must have 0 open boundary edges');
  assert.strictEqual(baseAudit.nonManifoldEdges, 0, 'Base STL must have 0 non-manifold edges');
  assert.strictEqual(baseAudit.flippedEdges, 0, 'Base STL must have 0 flipped edges');
  assert.strictEqual(baseAudit.degenerateFaces, 0, 'Base STL must have 0 degenerate faces');

  const expBaseVol = model.d.w * model.d.l * model.d.h -
    (model.d.w - 2 * model.d.t) * (model.d.l - 2 * model.d.t) * (model.d.h - model.d.t) -
    model.d.m.portWidth * model.d.m.portHeight * model.d.t;
  assert.ok(Math.abs(baseAudit.volume - expBaseVol) < 1e-4, `Base volume ${baseAudit.volume} must match expected ${expBaseVol}`);

  const lidAudit = EnclosureMesh.parseSTL(lidSTL);
  assert.strictEqual(lidAudit.watertight, true, 'Lid STL must be watertight');
  assert.strictEqual(lidAudit.triangles, model.lid.tris.length, 'Lid triangle count must match');
  assert.strictEqual(lidAudit.openEdges, 0, 'Lid STL must have 0 open edges');
  assert.strictEqual(lidAudit.nonManifoldEdges, 0, 'Lid STL must have 0 non-manifold edges');
  assert.strictEqual(lidAudit.flippedEdges, 0, 'Lid STL must have 0 flipped edges');
}

// Test 2: Valid synthetic tetrahedron passes parseSTL
{
  const buf = buildBinarySTL(validTetTris);
  const audit = EnclosureMesh.parseSTL(buf);
  assert.strictEqual(audit.watertight, true);
  assert.strictEqual(audit.triangles, 4);
  assert.ok(Math.abs(audit.volume - tetVolume) < 1e-5, `Tet volume must match ${tetVolume}`);
}

// Test 3: Truncated header (< 84 bytes) rejected
{
  assert.throws(() => {
    EnclosureMesh.parseSTL(new ArrayBuffer(80));
  }, /length must be at least 84 bytes/);
}

// Test 4: Truncated facet records rejected (buffer byteLength < 84 + 50*N)
{
  const buf = buildBinarySTL(validTetTris);
  const truncated = buf.slice(0, buf.byteLength - 10);
  assert.throws(() => {
    EnclosureMesh.parseSTL(truncated);
  }, /does not match facet count/);
}

// Test 5: Trailing garbage bytes rejected (buffer byteLength > 84 + 50*N)
{
  const buf = buildBinarySTL(validTetTris);
  const enlarged = new Uint8Array(buf.byteLength + 16);
  enlarged.set(new Uint8Array(buf), 0);
  assert.throws(() => {
    EnclosureMesh.parseSTL(enlarged.buffer);
  }, /does not match facet count/);
}

// Test 6: Non-finite float coordinate (NaN) rejected
{
  const badTris = [
    [tetV[0], tetV[2], [NaN, 0, 0]],
    tetV[1], tetV[2], tetV[3]
  ];
  const buf = buildBinarySTL(validTetTris);
  const view = new DataView(buf);
  // Facet 0 vertex 0 x coordinate at offset 84 + 12 = 96
  view.setFloat32(96, NaN, true);
  assert.throws(() => {
    EnclosureMesh.parseSTL(buf);
  }, /Non-finite coordinate/);
}

// Test 7: Non-finite float coordinate (Infinity) rejected
{
  const buf = buildBinarySTL(validTetTris);
  const view = new DataView(buf);
  view.setFloat32(96, Infinity, true);
  assert.throws(() => {
    EnclosureMesh.parseSTL(buf);
  }, /Non-finite coordinate/);
}

// Test 8: Degenerate triangle (collapsed edge with identical vertices) rejected
{
  const degenTris = [
    [tetV[0], tetV[0], tetV[1]], // v0 and v1 are identical!
    [tetV[0], tetV[1], tetV[3]],
    [tetV[0], tetV[3], tetV[2]],
    [tetV[1], tetV[2], tetV[3]]
  ];
  const buf = buildBinarySTL(degenTris);
  assert.throws(() => {
    EnclosureMesh.parseSTL(buf);
  }, /Degenerate triangle/);
}

// Test 9: Degenerate triangle (colinear points with zero cross product) rejected
{
  const colinearTris = [
    [[0, 0, 0], [5, 0, 0], [10, 0, 0]], // perfectly colinear!
    [tetV[0], tetV[1], tetV[3]],
    [tetV[0], tetV[3], tetV[2]],
    [tetV[1], tetV[2], tetV[3]]
  ];
  const buf = buildBinarySTL(colinearTris);
  assert.throws(() => {
    EnclosureMesh.parseSTL(buf);
  }, /Degenerate triangle/);
}

// Test 10: Flipped triangle (inconsistent winding on single facet) rejected
{
  // Invert winding on face 3: [tetV[1], tetV[3], tetV[2]] instead of [tetV[1], tetV[2], tetV[3]]
  const flippedTris = [
    validTetTris[0],
    validTetTris[1],
    validTetTris[2],
    [tetV[1], tetV[3], tetV[2]] // Flipped!
  ];
  const buf = buildBinarySTL(flippedTris);
  assert.throws(() => {
    EnclosureMesh.parseSTL(buf);
  }, /Inconsistent triangle winding|flipped/i);
}

// Test 11: Open boundary / missing triangle (3 faces instead of 4) rejected
{
  const openTris = [
    validTetTris[0],
    validTetTris[1],
    validTetTris[2]
    // missing face 3
  ];
  const buf = buildBinarySTL(openTris);
  assert.throws(() => {
    EnclosureMesh.parseSTL(buf);
  }, /Open boundary edges|not watertight/i);
}

// Test 12: Non-manifold edge (> 2 incident triangles) rejected
{
  const nonManifoldTris = [
    ...validTetTris,
    // Add extra triangle sharing edge [tetV[0], tetV[1]]
    [tetV[0], tetV[1], [5, 5, 5]]
  ];
  const buf = buildBinarySTL(nonManifoldTris);
  assert.throws(() => {
    EnclosureMesh.parseSTL(buf);
  }, /Non-manifold edge/i);
}

// Test 13: Globally inverted mesh (negative volume) rejected
{
  // Invert all 4 faces
  const invertedTris = validTetTris.map(([a, b, c]) => [a, c, b]);
  const buf = buildBinarySTL(invertedTris);
  assert.throws(() => {
    EnclosureMesh.parseSTL(buf);
  }, /Inverted mesh|negative volume/i);
}

// Test 14: Valid ASCII STL parsing
{
  const asciiSTL = `solid tetrahedron
  facet normal 0 0 -1
    outer loop
      vertex 0 0 0
      vertex 0 10 0
      vertex 10 0 0
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex 0 0 0
      vertex 10 0 0
      vertex 0 0 10
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex 0 0 0
      vertex 0 0 10
      vertex 0 10 0
    endloop
  endfacet
  facet normal 0.577 0.577 0.577
    outer loop
      vertex 10 0 0
      vertex 0 10 0
      vertex 0 0 10
    endloop
  endfacet
endsolid tetrahedron`;

  const audit = EnclosureMesh.parseSTL(asciiSTL);
  assert.strictEqual(audit.watertight, true);
  assert.strictEqual(audit.triangles, 4);
  assert.ok(Math.abs(audit.volume - tetVolume) < 1e-4);
}

// Test 15: Malformed ASCII STL rejected
{
  const incompleteAscii = `solid bad
  facet normal 0 0 1
    outer loop
      vertex 0 0 0
      vertex 1 0 0
  endsolid bad`;
  assert.throws(() => {
    EnclosureMesh.parseSTL(incompleteAscii);
  }, /Invalid ASCII STL/);
}

// Test 16: SCI-R1-002 falsification — near-duplicate float64 grid coords must not collapse to degenerate float32 STL triangles
{
  const FoundryCore = require('./core.js');
  const p = FoundryCore.defaults();
  p.mechanical = {
    buttonApertures: [
      { id: 'b_f64_a', x: 12.1 + 0.2, y: 12, diameter: 6 },
      { id: 'b_f64_b', x: 12.3, y: 24, diameter: 6 }
    ]
  };
  const m = EnclosureMesh.build(p);
  const stlBuf = EnclosureMesh.stl(m.lid.tris, 'lid');
  const parsed = EnclosureMesh.parseSTL(stlBuf);
  assert.strictEqual(parsed.watertight, true, 'Lid STL with near-duplicate float64 buttonAperture X coords must be watertight');
  assert.strictEqual(parsed.degenerateFaces, 0, 'Lid STL must have zero degenerate faces');
}

// Test 17: SCI-0602 falsification — diagonal corner-touching buttonApertures must be rejected cleanly (not emit non-manifold pinch geometry)
{
  const FoundryCore = require('./core.js');
  const pPinch = FoundryCore.defaults();
  pPinch.mechanical = {
    buttonApertures: [
      { id: 'b1', x: 20, y: 20, diameter: 6 },
      { id: 'b2', x: 26, y: 26, diameter: 6 }
    ]
  };
  assert.throws(
    () => EnclosureMesh.build(pPinch),
    /non-manifold|pinch|overlap|touch|separation|aperture/i,
    'EnclosureMesh.build must reject diagonal corner-touching buttonApertures cleanly'
  );

  // Separated buttonApertures must still build watertight lid STL
  const pSep = FoundryCore.defaults();
  pSep.mechanical = {
    buttonApertures: [
      { id: 'b1', x: 18, y: 20, diameter: 6 },
      { id: 'b2', x: 26, y: 28, diameter: 6 }
    ]
  };
  const mSep = EnclosureMesh.build(pSep);
  const parsedSep = EnclosureMesh.parseSTL(EnclosureMesh.stl(mSep.lid.tris, 'lid'));
  assert.strictEqual(parsedSep.watertight, true, 'Separated buttonApertures must produce watertight lid STL');
}

// Test 18: SCI-R8-001 falsification — buttonAperture intersecting or corner-pinching lid locating lip must be rejected
{
  const FoundryCore = require('./core.js');
  const pLipPinch = {
    ...FoundryCore.defaults(),
    boardWidth: 40,
    boardLength: 50,
    clearance: 5,
    wall: 2.0,
    mechanical: {
      fit: 0.35,
      buttonApertures: [{ id: 'b_lip_pinch', x: 2.35, y: 2.35, diameter: 3.0 }]
    }
  };
  const check = EnclosureMesh.validateMechanical(pLipPinch);
  assert.strictEqual(check.ok, false, 'validateMechanical must reject buttonAperture corner-pinching lid locating lip');
  assert.throws(
    () => EnclosureMesh.build(pLipPinch),
    /lip|cavity|aperture|bounds|pinch/i,
    'EnclosureMesh.build must reject buttonAperture corner-pinching lid locating lip'
  );
}

// Test 19: SCI-R9-01 falsification — non-positive and sub-epsilon buttonAperture diameters must be rejected
{
  const FoundryCore = require('./core.js');
  for (const badDia of [-6, 0, 5e-5]) {
    const pBad = {
      ...FoundryCore.defaults(),
      mechanical: {
        buttonApertures: [{ id: `bad-dia-${badDia}`, x: 25, y: 30, diameter: badDia }]
      }
    };
    const check = EnclosureMesh.validateMechanical(pBad);
    assert.strictEqual(check.ok, false, `validateMechanical must reject buttonAperture diameter=${badDia}`);
    assert.throws(
      () => EnclosureMesh.build(pBad),
      /diameter|positive|aperture/i,
      `EnclosureMesh.build must reject buttonAperture diameter=${badDia}`
    );
  }
}

// Test 20: SCI-R10-003 falsification — validateMechanical must report invalid enclosure dimensions and invalid buttonAperture diameter even when dimsOk is false
{
  const res = EnclosureMesh.validateMechanical({
    boardWidth: -50,
    boardLength: 10,
    clearance: 0,
    wall: 0.2,
    height: 5,
    mechanical: { port: true, buttonAperture: { diameter: -5 } }
  });
  assert.strictEqual(res.ok, false, 'SCI-R10-003: validateMechanical must return ok: false for invalid enclosure dimensions');
  assert.ok(res.errors.length > 0, 'SCI-R10-003: validateMechanical must populate errors for invalid enclosure dimensions');
  assert.ok(
    res.errors.some(e => /Invalid enclosure dimensions/i.test(e)),
    `SCI-R10-003: errors must report Invalid enclosure dimensions (got: ${JSON.stringify(res.errors)})`
  );
  assert.ok(
    res.errors.some(e => /buttonAperture|diameter/i.test(e)),
    `SCI-R10-003: errors must also report negative buttonAperture diameter even when dimsOk is false (got: ${JSON.stringify(res.errors)})`
  );
}

// Test 21: SCI-R11-03 falsification — validateMechanical handles null/non-object entries in buttonApertures and parts without throwing TypeError
{
  const FoundryCore = require('./core.js');
  const validProject = FoundryCore.defaults();
  const resNullAperture = EnclosureMesh.validateMechanical({
    ...validProject,
    mechanical: { ...(validProject.mechanical || {}), buttonApertures: [null] }
  });
  assert.strictEqual(resNullAperture.ok, false, 'SCI-R11-03: buttonApertures: [null] must return ok: false');
  assert.ok(Array.isArray(resNullAperture.errors) && resNullAperture.errors.length > 0, 'SCI-R11-03: buttonApertures: [null] must report an error');

  const resNullPart = EnclosureMesh.validateMechanical({
    ...validProject,
    parts: [null]
  });
  assert.strictEqual(resNullPart.ok, false, 'SCI-R11-03: parts: [null] must return ok: false without throwing TypeError');
  assert.ok(Array.isArray(resNullPart.errors) && resNullPart.errors.length > 0, 'SCI-R11-03: parts: [null] must report an error');
}

// Test 22: SCI-R12-003 falsification — validateMechanical & build reject malformed singular buttonAperture and part.placement.aperture/actuatorPath
{
  const FoundryCore = require('./core.js');
  const validProject = FoundryCore.defaults();

  for (const badAp of ['6mm', true, []]) {
    const pBadMech = {
      ...validProject,
      mechanical: { ...(validProject.mechanical || {}), buttonAperture: badAp }
    };
    const check = EnclosureMesh.validateMechanical(pBadMech);
    assert.strictEqual(check.ok, false, `SCI-R12-003: validateMechanical must reject buttonAperture=${JSON.stringify(badAp)}`);
    assert.throws(
      () => EnclosureMesh.build(pBadMech),
      /buttonAperture|expected object or finite/i,
      `SCI-R12-003: build() must throw for buttonAperture=${JSON.stringify(badAp)}`
    );
  }

  for (const badPlacementAp of ['bad', true, []]) {
    const pBadPartAp = {
      ...validProject,
      parts: [
        { id: 'btn1', type: 'button', pin: 14, placement: { inside: true, x: 0, y: 0, aperture: badPlacementAp } }
      ]
    };
    const check = EnclosureMesh.validateMechanical(pBadPartAp);
    assert.strictEqual(check.ok, false, `SCI-R12-003: validateMechanical must reject part.placement.aperture=${JSON.stringify(badPlacementAp)}`);
    assert.throws(
      () => EnclosureMesh.build(pBadPartAp),
      /aperture|actuatorPath|expected object or finite/i,
      `SCI-R12-003: build() must throw for part.placement.aperture=${JSON.stringify(badPlacementAp)}`
    );
  }
}

// Test 23: SCI-R13-02 / ARB-R13-003 falsification — validateMechanical rejects non-plain-object mechanical, non-array buttonApertures, and non-numeric diameter/width
{
  const FoundryCore = require('./core.js');
  const validProject = FoundryCore.defaults();

  for (const badMech of ['bad', [], null, 123, true]) {
    const check = EnclosureMesh.validateMechanical({ ...validProject, mechanical: badMech });
    assert.strictEqual(check.ok, false, `SCI-R13-02: validateMechanical must reject mechanical=${JSON.stringify(badMech)}`);
  }

  const nonArrCheck = EnclosureMesh.validateMechanical({
    ...validProject,
    mechanical: { port: true, buttonApertures: { x: 22, y: 34, diameter: 6 } }
  });
  assert.strictEqual(nonArrCheck.ok, false, 'SCI-R13-02: validateMechanical must reject non-array mechanical.buttonApertures');

  for (const badApObj of [
    { x: 22, y: 34, diameter: 'bad' },
    { x: 22, y: 34, width: 'bad' },
    { x: 22, y: 34, diameter: null }
  ]) {
    const check = EnclosureMesh.validateMechanical({
      ...validProject,
      mechanical: { port: true, buttonAperture: badApObj }
    });
    assert.strictEqual(
      check.ok,
      false,
      `SCI-R13-02: validateMechanical must reject non-numeric diameter/width in buttonAperture=${JSON.stringify(badApObj)}`
    );
  }
}

// Test 24: SCI-R14-04 falsification — validateMechanical & build reject explicit NaN/non-finite button placement x/y/z instead of coercing to 0
{
  const FoundryCore = require('./core.js');
  const validProject = FoundryCore.defaults();

  const badPlacements = [
    { inside: true, x: NaN, z: 0, actuatorPath: 6 },
    { inside: true, x: 0, y: NaN, actuatorPath: 6 },
    { inside: true, x: 0, z: NaN, actuatorPath: 6 },
    { inside: true, x: 'bad', z: 0, actuatorPath: 6 }
  ];

  for (const placement of badPlacements) {
    const pBad = {
      ...validProject,
      parts: [{ id: 'btn1', type: 'button', pin: 19, placement }]
    };
    const check = EnclosureMesh.validateMechanical(pBad);
    assert.strictEqual(
      check.ok,
      false,
      `SCI-R14-04: validateMechanical must reject non-finite button placement ${JSON.stringify(placement)}`
    );
    assert.throws(
      () => EnclosureMesh.build(pBad),
      /finite|placement|aperture|cavity/i,
      `SCI-R14-04: build() must throw for non-finite button placement ${JSON.stringify(placement)}`
    );
  }
}

// Test 25: PR73 Advisory B falsification — validateMechanical & build reject NaN/Infinity/non-numeric secondary fields inside placement.actuatorPath/aperture
{
  const FoundryCore = require('./core.js');
  const validProject = FoundryCore.defaults();

  const badApertureObjects = [
    { diameter: 6, width: 'bad' },
    { diameter: 6, width: NaN },
    { diameter: 6, x: NaN },
    { diameter: 6, y: Infinity },
    { diameter: 6, x: '22' },
    { width: 6, y: 'bad' }
  ];

  for (const field of ['actuatorPath', 'aperture']) {
    for (const badObj of badApertureObjects) {
      const pBad = {
        ...validProject,
        parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, [field]: badObj } }]
      };
      const check = EnclosureMesh.validateMechanical(pBad);
      assert.strictEqual(
        check.ok,
        false,
        `Advisory B: validateMechanical must reject part.placement.${field}=${JSON.stringify(badObj)}`
      );
      assert.throws(
        () => EnclosureMesh.build(pBad),
        /Invalid|finite|aperture|actuatorPath/i,
        `Advisory B: build() must throw for part.placement.${field}=${JSON.stringify(badObj)}`
      );
    }
  }
}

// Test 26: ARB-PR73-R2-002 falsification — sub-epsilon (<= 1e-4 mm) shadowed or direct part.placement.aperture/actuatorPath rejected
{
  const FoundryCore = require('./core.js');
  const validProject = FoundryCore.defaults();

  const subEpsPlacements = [
    { inside: true, x: 0, z: 0, actuatorPath: 6, aperture: 1e-5 },
    { inside: true, x: 0, z: 0, actuatorPath: 1e-5 }
  ];

  for (const placement of subEpsPlacements) {
    const pBad = {
      ...validProject,
      parts: [{ id: 'btn1', type: 'button', pin: 19, placement }]
    };
    const check = EnclosureMesh.validateMechanical(pBad);
    assert.strictEqual(
      check.ok,
      false,
      `ARB-PR73-R2-002: validateMechanical must reject sub-epsilon placement ${JSON.stringify(placement)}`
    );
    assert.throws(
      () => EnclosureMesh.build(pBad),
      /0\.0001|positive|aperture|actuatorPath/i,
      `ARB-PR73-R2-002: build() must throw for sub-epsilon placement ${JSON.stringify(placement)}`
    );
  }
}

// Test 27: SCI-PR73-R6-005 falsification — EnclosureMesh.parseSTL() & auditTopology() reject disconnected shells and pinch-vertex meshes
{
  const makeBox = (x0, y0, z0, x1, y1, z1) => [
    [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
    [[x0, y0, z0], [x1, y1, z0], [x1, y0, z0]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1]],
    [[x0, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1]],
    [[x0, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1]],
    [[x0, y1, z0], [x1, y1, z1], [x1, y1, z0]],
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x0, y1, z1], [x0, y1, z0]],
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
    [[x1, y0, z0], [x1, y1, z1], [x1, y0, z1]]
  ];

  // 1. Disconnected cubes (2 disjoint watertight shells)
  const twoCubes = [...makeBox(0, 0, 0, 5, 5, 5), ...makeBox(10, 0, 0, 15, 5, 5)];
  const twoCubesStl = EnclosureMesh.stl(twoCubes, 'disconnected');
  assert.throws(
    () => EnclosureMesh.parseSTL(twoCubesStl),
    /Disconnected mesh shells/i,
    'SCI-PR73-R6-005: parseSTL must reject disconnected cubes'
  );

  // 2. Single edge-connected, edge-manifold 2-manifold shell with a single pinch vertex at (1, 1, 1):
  // Cells loop from (0,0,0) -> (0,-1,0) -> (1,-1,0) -> (2,-1,0) -> (2,0,0) -> (2,1,0) -> (2,1,1) -> (1,1,1),
  // so (0,0,0) and (1,1,1) meet ONLY at corner vertex (1,1,1) while every edge has degree 2 and winding cancels!
  const cells = new Set(['0,0,0', '0,-1,0', '1,-1,0', '2,-1,0', '2,0,0', '2,1,0', '2,1,1', '1,1,1']);
  const pinchTris = [];
  const q = (a, b, c, d) => { pinchTris.push([a, b, c], [a, c, d]); };
  for (let ix = 0; ix <= 2; ix++) {
    for (let iy = -1; iy <= 1; iy++) {
      for (let iz = 0; iz <= 1; iz++) {
        if (!cells.has(`${ix},${iy},${iz}`)) continue;
        const x0 = ix, x1 = ix + 1, y0 = iy, y1 = iy + 1, z0 = iz, z1 = iz + 1;
        if (!cells.has(`${ix - 1},${iy},${iz}`)) q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
        if (!cells.has(`${ix + 1},${iy},${iz}`)) q([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
        if (!cells.has(`${ix},${iy - 1},${iz}`)) q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
        if (!cells.has(`${ix},${iy + 1},${iz}`)) q([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
        if (!cells.has(`${ix},${iy},${iz - 1}`)) q([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
        if (!cells.has(`${ix},${iy},${iz + 1}`)) q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
      }
    }
  }
  assert.strictEqual(EnclosureMesh.audit(pinchTris).watertight, true, 'Pinch-vertex fixture must pass edge-only audit');
  const pinchStl = EnclosureMesh.stl(pinchTris, 'pinch');
  assert.throws(
    () => EnclosureMesh.parseSTL(pinchStl),
    /Non-manifold pinch vertex/i,
    'SCI-PR73-R6-005: parseSTL must reject single-shell pinch-vertex mesh'
  );
}

// Test 28: ARB-PR73-R7-009 falsification — EnclosureMesh.auditTopology() rejects NaN/Infinity coords and self-intersecting 180-deg twisted cube
{
  assert.throws(
    () => EnclosureMesh.auditTopology([[[NaN, 0, 0], [1, 0, 0], [0, 1, 0]]]),
    /Non-finite coordinate/i,
    'ARB-PR73-R7-009: auditTopology must reject NaN vertex coordinates'
  );
  assert.throws(
    () => EnclosureMesh.auditTopology([[[0, Infinity, 0], [1, 0, 0], [0, 1, 0]]]),
    /Non-finite coordinate/i,
    'ARB-PR73-R7-009: auditTopology must reject Infinity vertex coordinates'
  );

  // 180-deg twisted self-intersecting cube (watertight edge-wise, positive volume, single shell, vertex-manifold, BUT self-intersecting!)
  const b0 = [0, 0, 0], b1 = [10, 0, 0], b2 = [10, 10, 0], b3 = [0, 10, 0];
  const t0 = [10, 10, 10], t1 = [0, 10, 10], t2 = [0, 0, 10], t3 = [10, 0, 10];
  const twistedCube = [
    [b0, b3, b2], [b0, b2, b1],
    [t0, t1, t2], [t0, t2, t3],
    [b0, b1, t1], [b0, t1, t0],
    [b1, b2, t2], [b1, t2, t1],
    [b2, b3, t3], [b2, t3, t2],
    [b3, b0, t0], [b3, t0, t3]
  ];
  const twistedStl = EnclosureMesh.stl(twistedCube, 'twisted');
  assert.throws(
    () => EnclosureMesh.parseSTL(twistedStl),
    /Self-intersecting mesh/i,
    'ARB-PR73-R7-009: parseSTL must reject 180-deg twisted self-intersecting cube'
  );
}

console.log('Passed 28 Foundry raw STL topology falsification checks.');







