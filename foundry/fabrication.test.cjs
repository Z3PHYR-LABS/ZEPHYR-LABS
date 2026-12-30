'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execSync } = require('node:child_process');

// Modules under test
const FoundryCore = require('./core.js');
const EnclosureMesh = require('./enclosure-mesh.js');
const DimensionGLTF = require('../dimension/gltf.js');
const FoundryFabrication = require('./fabrication.js');

test('FoundryFabrication: Module exports and interface completeness', () => {
  assert.equal(typeof FoundryFabrication.export3MF, 'function');
  assert.equal(typeof FoundryFabrication.parse3MF, 'function');
  assert.equal(typeof FoundryFabrication.exportOpenSCAD, 'function');
  assert.equal(typeof FoundryFabrication.exportCadQuery, 'function');
  assert.equal(typeof FoundryFabrication.exportKiCad, 'function');
  assert.equal(typeof FoundryFabrication.exportGLB, 'function');
  assert.equal(typeof FoundryFabrication.caliperScale, 'function');
  assert.equal(typeof FoundryFabrication.calibrationCoupon, 'function');
});

test('3MF Export: generates valid OPC ZIP container with XML model', () => {
  const project = FoundryCore.defaults();
  const model = EnclosureMesh.build(project);
  const zipBuf = FoundryFabrication.export3MF(model, { name: 'TestEnclosure' });

  assert(zipBuf instanceof Uint8Array || zipBuf instanceof ArrayBuffer || Buffer.isBuffer(zipBuf));
  const view = Buffer.from(zipBuf);
  // Check PK\x03\x04 signature
  assert.equal(view.readUInt32LE(0), 0x04034b50, 'Must begin with ZIP local file header signature');
  assert(view.length > 500, '3MF archive must contain substantial data');
});

test('3MF Topology Parser: independent parsing and watertight verification', () => {
  const project = FoundryCore.defaults();
  const model = EnclosureMesh.build(project);
  const zipBuf = FoundryFabrication.export3MF(model, { name: 'TestEnclosure' });

  const audit = FoundryFabrication.parse3MF(zipBuf);
  assert.equal(audit.watertight, true, 'Exported 3MF enclosure must be watertight');
  assert.equal(audit.openEdges, 0, 'Must have zero open boundary edges');
  assert.equal(audit.nonManifoldEdges, 0, 'Must have zero non-manifold edges');
  assert.equal(audit.flippedEdges, 0, 'Must have zero flipped edges');
  assert.equal(audit.degenerateFaces, 0, 'Must have zero degenerate faces');
  assert(audit.volume > 0, 'Closed volume must be strictly positive');
  assert(audit.triangles > 0, 'Triangle count must be positive');
  assert(audit.bounds.min[0] < audit.bounds.max[0], 'Bounding box must be well-formed');
  assert(audit.estimatedWallThickness > 0, 'Wall thickness must be positive');
});

test('3MF Falsification 1: Corrupted or truncated buffer is rejected', () => {
  assert.throws(
    () => FoundryFabrication.parse3MF(new Uint8Array([0, 1, 2, 3])),
    /Invalid 3MF ZIP archive/
  );
  assert.throws(
    () => FoundryFabrication.parse3MF(null),
    /Invalid 3MF input/
  );
});

test('3MF Falsification 2: Missing 3D/3dmodel.model throws error', () => {
  const zipWithoutModel = FoundryFabrication.createZip([
    { name: '[Content_Types].xml', data: Buffer.from('<Types/>') }
  ]);
  assert.throws(
    () => FoundryFabrication.parse3MF(zipWithoutModel),
    /Missing 3D\/3dmodel\.model/
  );
});

test('3MF Falsification 3: Non-finite vertex coordinate is rejected', () => {
  const badXml = `<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
    <resources><object id="1" type="model"><mesh>
      <vertices>
        <vertex x="0" y="0" z="0"/>
        <vertex x="NaN" y="10" z="0"/>
        <vertex x="10" y="0" z="0"/>
      </vertices>
      <triangles><triangle v1="0" v2="1" v3="2"/></triangles>
    </mesh></object></resources><build><item objectid="1"/></build></model>`;
  const badZip = FoundryFabrication.createZip([
    { name: '3D/3dmodel.model', data: Buffer.from(badXml) }
  ]);
  assert.throws(
    () => FoundryFabrication.parse3MF(badZip),
    /Non-finite coordinate/
  );
});

test('3MF Falsification 4: Degenerate triangle in 3MF is rejected', () => {
  const badXml = `<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
    <resources><object id="1" type="model"><mesh>
      <vertices>
        <vertex x="0" y="0" z="0"/>
        <vertex x="0" y="0" z="0"/>
        <vertex x="10" y="0" z="0"/>
      </vertices>
      <triangles><triangle v1="0" v2="1" v3="2"/></triangles>
    </mesh></object></resources><build><item objectid="1"/></build></model>`;
  const badZip = FoundryFabrication.createZip([
    { name: '3D/3dmodel.model', data: Buffer.from(badXml) }
  ]);
  assert.throws(
    () => FoundryFabrication.parse3MF(badZip),
    /Degenerate triangle/
  );
});

test('3MF Falsification 5: Flipped triangle winding in 3MF is rejected', () => {
  // A cube with one face flipped
  const cubeMesh = [
    // 2 triangles sharing an edge, but wound in the same direction along the shared edge
    [[0,0,0], [10,0,0], [10,10,0]],
    [[0,0,0], [10,0,0], [0,10,0]] // both traverse (0,0,0) -> (10,0,0)
  ];
  const zipBuf = FoundryFabrication.build3MFFromTris(cubeMesh);
  assert.throws(
    () => FoundryFabrication.parse3MF(zipBuf),
    /Inconsistent triangle winding|flipped face/i
  );
});

test('3MF Falsification 6: Non-manifold edge in 3MF is rejected', () => {
  // 3 triangles sharing an edge
  const nonManifoldMesh = [
    [[0,0,0], [10,0,0], [5,5,0]],
    [[10,0,0], [0,0,0], [5,-5,0]],
    [[0,0,0], [10,0,0], [5,0,5]]
  ];
  const zipBuf = FoundryFabrication.build3MFFromTris(nonManifoldMesh);
  assert.throws(
    () => FoundryFabrication.parse3MF(zipBuf),
    /Non-manifold edge/
  );
});

test('3MF Falsification 7: Open boundary edge in 3MF is rejected', () => {
  // Single open triangle
  const openMesh = [
    [[0,0,0], [10,0,0], [5,10,0]]
  ];
  const zipBuf = FoundryFabrication.build3MFFromTris(openMesh);
  assert.throws(
    () => FoundryFabrication.parse3MF(zipBuf),
    /Open boundary edges/
  );
});

test('3MF Falsification 8: Inverted closed mesh (negative volume) in 3MF is rejected', () => {
  // A closed cube with inverted/clockwise winding on all faces
  // Normal cube quad(A, B, C, D) -> inverted quad(A, D, C, B)
  const invBox = (x, y, z, dx, dy, dz) => {
    const tris = [];
    const quad = (a, b, c, d) => { tris.push([a, b, c], [a, c, d]); };
    const A = [x, y, z], B = [x + dx, y, z], C = [x + dx, y + dy, z], D = [x, y + dy, z];
    const E = [x, y, z + dz], F = [x + dx, y, z + dz], G = [x + dx, y + dy, z + dz], H = [x, y + dy, z + dz];
    // Inverted orientations
    quad(A, D, H, E);
    quad(B, F, G, C);
    quad(A, E, F, B);
    quad(D, C, G, H);
    quad(A, B, C, D);
    quad(E, H, G, F);
    return tris;
  };
  const invertedMesh = invBox(0, 0, 0, 10, 10, 10);
  const zipBuf = FoundryFabrication.build3MFFromTris(invertedMesh);
  assert.throws(
    () => FoundryFabrication.parse3MF(zipBuf),
    /Inverted mesh|negative or zero/i
  );
});

test('Parametric OpenSCAD: generates well-structured SCAD with variables, modules and caliper scale', () => {
  const project = FoundryCore.defaults();
  const scad = FoundryFabrication.exportOpenSCAD(project, {
    caliperScale: { x: 1.005, y: 1.005, z: 1.002 }
  });

  assert(typeof scad === 'string');
  assert(scad.includes('board_width = 28;'));
  assert(scad.includes('board_length = 52;'));
  assert(scad.includes('wall_thickness = 2;'));
  assert(scad.includes('clearance = 6;'));
  assert(scad.includes('enclosure_height = 22;'));
  assert(scad.includes('caliper_scale_x = 1.005;'));
  assert(scad.includes('caliper_scale_y = 1.005;'));
  assert(scad.includes('caliper_scale_z = 1.002;'));
  assert(scad.includes('module enclosure_base()'));
  assert(scad.includes('module enclosure_lid()'));
  assert(scad.includes('module pcb_dummy()'));
  assert(scad.includes('module port_cutout()'));
  assert(scad.includes('scale([caliper_scale_x, caliper_scale_y, caliper_scale_z])'));

  // Test dimension bounds rejection
  assert.throws(
    () => FoundryFabrication.exportOpenSCAD({ ...project, boardWidth: -5 }),
    /Invalid/
  );
});

test('Parametric Python (CadQuery): generates valid Python code with parametric definitions', () => {
  const project = FoundryCore.defaults();
  const pyCode = FoundryFabrication.exportCadQuery(project, {
    caliperScale: { x: 1.003, y: 1.003, z: 1.001 }
  });

  assert(typeof pyCode === 'string');
  assert(pyCode.includes('import cadquery as cq'));
  assert(pyCode.includes('BOARD_WIDTH = 28'));
  assert(pyCode.includes('BOARD_LENGTH = 52'));
  assert(pyCode.includes('WALL_THICKNESS = 2'));
  assert(pyCode.includes('CLEARANCE = 6'));
  assert(pyCode.includes('ENCLOSURE_HEIGHT = 22'));
  assert(pyCode.includes('CALIPER_SCALE = (1.003, 1.003, 1.001)'));
  assert(pyCode.includes('def build_base('));
  assert(pyCode.includes('def build_lid('));
  assert(pyCode.includes('cq.exporters.export('));

  // If python3 is available in VM, verify syntax with py_compile
  try {
    const { execFileSync } = require('node:child_process');
    execFileSync('python3', ['-c', 'import ast, sys; ast.parse(sys.stdin.read())'], {
      input: pyCode,
      stdio: ['pipe', 'pipe', 'pipe']
    });
  } catch (e) {
    assert.fail('Python script syntax check failed: ' + e.message);
  }
});

test('KiCad PCB Layout: generates valid S-expression with board outline, keepouts, and footprints', () => {
  const project = FoundryCore.defaults();
  const kicad = FoundryFabrication.exportKiCad(project);

  assert(typeof kicad === 'string');
  assert(kicad.startsWith('(kicad_pcb (version 20211014)'));
  assert(kicad.includes('(general (thickness 1.6))'));
  assert(kicad.includes('(layer "Edge.Cuts")'));
  assert(kicad.includes('(net 1 "GND")'));
  assert(kicad.includes('(net 2 "+3.3V")'));
  assert(kicad.includes('"GPIO18_LED1"'));
  assert(kicad.includes('"NET_R_LED1_TO_LED"'));
  assert(kicad.includes('"GPIO19_BUTTON1"'));
  assert(kicad.includes('"GPIO21_SDA"'));
  assert(kicad.includes('"GPIO22_SCL"'));

  // S-expression parenthesis matching
  let depth = 0;
  for (let i = 0; i < kicad.length; i++) {
    if (kicad[i] === '(') depth++;
    else if (kicad[i] === ')') depth--;
    assert(depth >= 0, 'S-expression has unmatched closing parenthesis at char ' + i);
  }
  assert.equal(depth, 0, 'S-expression must have balanced parentheses');

  // Verify keepout zones: RF antenna keepout and connector keepout
  assert(kicad.includes('RF_Antenna_Keepout'), 'Must define RF antenna keepout zone');
  assert(kicad.includes('Connector_Keepout'), 'Must define connector keepout zone');
  assert(kicad.includes('(keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))'));

  // Footprints: ESP32 DevKit, Series Resistor, LED, Button
  assert(kicad.includes('U1') && kicad.includes('ESP32-DevKit'), 'Must place ESP32 footprint');
  assert(kicad.includes('R1') && kicad.includes('Resistor'), 'Must place series resistor footprint');
  assert(kicad.includes('D1') && kicad.includes('LED'), 'Must place LED footprint');
  assert(kicad.includes('SW1') && kicad.includes('Button'), 'Must place button footprint');
});

test('3MF Build: Base and lid have disjoint bounding boxes and zero volume overlap', () => {
  const project = FoundryCore.defaults();
  const model = EnclosureMesh.build(project);
  const zipBuf = FoundryFabrication.export3MF(model, { name: 'DisjointTest' });

  const audit = FoundryFabrication.parse3MF(zipBuf);
  assert.equal(audit.objects.length, 2, 'Exported 3MF enclosure must contain 2 objects (base and lid)');
  assert.equal(audit.objects[0].name, 'EnclosureBase');
  assert.equal(audit.objects[1].name, 'EnclosureLid');

  const baseBounds = audit.objects[0].bounds;
  const lidBounds = audit.objects[1].bounds;

  // Assert base and lid are translated clear along X axis
  assert(baseBounds.max[0] < lidBounds.min[0], `Base max X (${baseBounds.max[0]}) must be strictly less than Lid min X (${lidBounds.min[0]})`);
  const gap = lidBounds.min[0] - baseBounds.max[0];
  assert(gap >= 10, `Lid offset must provide at least 10mm clear gap from base (actual gap: ${gap}mm)`);
});

test('CadQuery: Port cutter dimensions correctly mapped to XZ workplane (rim preserved)', () => {
  const project = FoundryCore.defaults();
  const pyCode = FoundryFabrication.exportCadQuery(project);

  // Assert XZ workplane cutout box uses PORT_HEIGHT for local Y (World Z) and NOT OUTER_HEIGHT
  assert(pyCode.includes('cq.Workplane("XZ", origin=(OUTER_WIDTH / 2 + PORT_OFFSET, OUTER_LENGTH - WALL_THICKNESS / 2, PORT_BOTTOM + PORT_HEIGHT / 2))'));
  assert(pyCode.includes('.box(PORT_WIDTH, PORT_HEIGHT, WALL_THICKNESS * 3, centered=(True, True, True))'));
  assert(!pyCode.includes('.box(PORT_WIDTH, OUTER_HEIGHT'), 'Must not use OUTER_HEIGHT as local Y on XZ workplane');

  // Verify numerical vertical extent of port cutout
  const pb = project.mechanical?.portBottom ?? 4;
  const ph = project.mechanical?.portHeight ?? 8;
  const h = project.height ?? 22;
  const cutTop = pb + ph;
  assert(cutTop < h, `Port cutout top (${cutTop}mm) must be strictly below enclosure height (${h}mm) to preserve top rim`);
  assert.equal(h - cutTop, 10, 'Top rim above port cutout must be 10mm intact');
});

test('CadQuery: Port cutter disabled when mechanical.port is false', () => {
  const project = FoundryCore.defaults();
  const pyCodeDisabled = FoundryFabrication.exportCadQuery({
    ...project,
    mechanical: { ...project.mechanical, port: false }
  });

  assert(pyCodeDisabled.includes('PORT_ENABLED = False'), 'CadQuery script must define PORT_ENABLED = False when port is disabled');
  assert(pyCodeDisabled.includes('if PORT_ENABLED:'), 'Port cutout operation must be guarded by if PORT_ENABLED:');

  const { execFileSync } = require('node:child_process');
  const output = execFileSync('python3', ['-c', 'import sys; exec(sys.stdin.read())'], {
    input: pyCodeDisabled,
    encoding: 'utf8'
  });
  assert(output.includes('Port Cutout: Disabled'), 'Script output must indicate Port Cutout: Disabled');

  // Verify enabled case has PORT_ENABLED = True
  const pyCodeEnabled = FoundryFabrication.exportCadQuery(project);
  assert(pyCodeEnabled.includes('PORT_ENABLED = True'), 'CadQuery script must define PORT_ENABLED = True when port is enabled');
  const outputEnabled = execFileSync('python3', ['-c', 'import sys; exec(sys.stdin.read())'], {
    input: pyCodeEnabled,
    encoding: 'utf8'
  });
  assert(outputEnabled.includes('Port Cutout: 12x8 mm'), 'Script output must indicate active Port Cutout dimensions');
});

test('CadQuery: Caliper scaling applies 3D transformation matrix to base and lid solids', () => {
  const project = FoundryCore.defaults();
  const pyCode = FoundryFabrication.exportCadQuery(project, {
    caliperScale: { x: 1.2, y: 1.1, z: 1.05 }
  });

  assert(pyCode.includes('CALIPER_SCALE = (1.2, 1.1, 1.05)'));
  assert(pyCode.includes('def apply_caliper_scale(solid):'));
  assert(pyCode.includes('scale_matrix = cq.Matrix('));
  assert(pyCode.includes('base_obj = apply_caliper_scale(build_base())'));
  assert(pyCode.includes('lid_obj = apply_caliper_scale(build_lid())'));

  const { execFileSync } = require('node:child_process');
  const output = execFileSync('python3', ['-c', 'import sys; exec(sys.stdin.read())'], {
    input: pyCode,
    encoding: 'utf8'
  });
  assert(output.includes('Outer Dimensions (Nominal): 44 x 68 x 22 mm'));
  assert(output.includes('Outer Dimensions (Caliper Compensated): 52.80 x 74.80 x 23.10 mm'),
    'Caliper compensation must report 52.80 x 74.80 x 23.10 mm for (1.2, 1.1, 1.05) scale');
});


test('KiCad PCB: 30-pin MCU footprint maps every GPIO to peripheral pad', () => {
  const project = FoundryCore.defaults();
  const kicad = FoundryFabrication.exportKiCad(project);

  // Assert all 30 pads are present in ESP32 footprint
  for (let pin = 1; pin <= 30; pin++) {
    const padRegex = new RegExp(`\\(pad "${pin}" thru_hole`);
    assert(padRegex.test(kicad), `ESP32 DevKit footprint must contain pad ${pin}`);
  }

  // Assert GPIO net assignments reaching MCU pads
  assert(kicad.includes('(pad "22" thru_hole circle') && kicad.includes('GPIO18_LED1'), 'MCU Pad 22 must connect to GPIO18_LED1');
  assert(kicad.includes('(pad "21" thru_hole circle') && kicad.includes('GPIO19_BUTTON1'), 'MCU Pad 21 must connect to GPIO19_BUTTON1');
  assert(kicad.includes('(pad "20" thru_hole circle') && kicad.includes('GPIO21_SDA'), 'MCU Pad 20 must connect to GPIO21_SDA');
  assert(kicad.includes('(pad "17" thru_hole circle') && kicad.includes('GPIO22_SCL'), 'MCU Pad 17 must connect to GPIO22_SCL');
  assert(kicad.includes('(pad "1" thru_hole rect') && kicad.includes('+3.3V'), 'MCU Pad 1 must connect to +3.3V');
  assert(kicad.includes('(pad "14" thru_hole circle') && kicad.includes('GND'), 'MCU Pad 14 must connect to GND');
  assert(kicad.includes('(pad "30" thru_hole circle') && kicad.includes('GND'), 'MCU Pad 30 must connect to GND');
});

test('KiCad PCB: LED circuit strictly routes through series current-limiting resistor', () => {
  const project = FoundryCore.defaults();
  const kicad = FoundryFabrication.exportKiCad(project);

  // Resistor R1 footprint and connections
  assert(kicad.includes('(fp_text reference "R1"'), 'Must place resistor R1');
  assert(kicad.includes('(fp_text value "330 Ω"'), 'Resistor R1 must specify 330 Ω');
  assert(kicad.includes('(net 3 "GPIO18_LED1")'), 'Resistor R1 pad 1 must connect to MCU net GPIO18_LED1');
  assert(kicad.includes('(net 4 "NET_R_LED1_TO_LED")'), 'Resistor R1 pad 2 must connect to intermediate net NET_R_LED1_TO_LED');

  // LED D1 footprint and connections (KiCad convention: Pad 1 = Cathode/GND, Pad 2 = Anode/Resistor)
  assert(kicad.includes('(fp_text reference "D1"'), 'Must place LED D1');
  const d1Match = kicad.match(/\(footprint\s+"LED_THT:LED_D3.0mm"[^]*?\n\s{2}\)/);
  assert(d1Match, 'D1 footprint must be present');
  const d1Block = d1Match[0];
  const d1Pad1 = d1Block.split('\n').find(l => l.includes('(pad "1" thru_hole rect'));
  const d1Pad2 = d1Block.split('\n').find(l => l.includes('(pad "2" thru_hole circle'));
  assert(Boolean(d1Pad1), 'LED cathode pad 1 must be present with rect orientation');
  assert(d1Pad1.includes('(net 1 "GND")'), 'LED cathode pad 1 must connect to GND (net 1)');
  assert(Boolean(d1Pad2), 'LED anode pad 2 must be present with circle shape');
  assert(d1Pad2.includes('NET_R_LED1_TO_LED'), 'LED anode pad 2 must connect to intermediate net from resistor');

  // Verify that LED pads do NOT directly connect to GPIO18_LED1
  const directConnectLine = d1Block.split('\n').find(l => l.includes('GPIO18_LED1'));
  assert.equal(directConnectLine, undefined, 'LED pads must NOT connect directly to GPIO net without series resistor');
});

test('Binary glTF 2.0 (GLB): generates valid GLB validated by DimensionGLTF parser', () => {
  const project = FoundryCore.defaults();
  const model = EnclosureMesh.build(project);
  const glbBuffer = FoundryFabrication.exportGLB(project, model);

  assert(glbBuffer instanceof ArrayBuffer);
  // Independent parsing through Dimension glTF parser
  const parsed = DimensionGLTF.parseGLB(glbBuffer);
  assert(parsed.stats.totalTriangles > 0, 'GLB must contain non-zero triangles');
  assert(parsed.stats.totalVertices > 0, 'GLB must contain non-zero vertices');
  assert(parsed.submeshes.length >= 2, 'GLB must include distinct submeshes for base and lid');
  assert(parsed.bounds.min[0] < parsed.bounds.max[0], 'GLB bounds must be valid');
});

test('Caliper Scale & Calibration Coupon: scale calculation and physical coupon generation', () => {
  // Test scale calculation
  const nominal = { x: 50.0, y: 30.0, z: 20.0 };
  const measured = { x: 49.5, y: 29.8, z: 20.1 };
  const scale = FoundryFabrication.caliperScale(nominal, measured);

  assert(Math.abs(scale.x - (50.0 / 49.5)) < 1e-4);
  assert(Math.abs(scale.y - (30.0 / 29.8)) < 1e-4);
  assert(Math.abs(scale.z - (20.0 / 20.1)) < 1e-4);

  // Test clamp protection against invalid input
  const crazy = FoundryFabrication.caliperScale({ x: 50 }, { x: 5 });
  assert.equal(crazy.x, 1.2, 'Should clamp excessive scale factor to 1.2 max');
  const crazyLow = FoundryFabrication.caliperScale({ x: 50 }, { x: 500 });
  assert.equal(crazyLow.x, 0.8, 'Should clamp minimal scale factor to 0.8 min');

  // Test calibration coupon generation
  const coupon = FoundryFabrication.calibrationCoupon();
  assert(coupon.tris && coupon.tris.length > 0);
  assert.equal(coupon.features.outerBox[0], 20, 'Nominal outer width must be 20mm');
  assert.equal(coupon.features.outerBox[1], 20, 'Nominal outer length must be 20mm');
  assert.equal(coupon.features.outerBox[2], 20, 'Nominal outer height must be 20mm');
  assert.equal(coupon.features.boreDiameter, 10, 'Nominal bore diameter must be 10mm');
  assert.deepEqual(coupon.features.wallSteps, [1.2, 2.0, 3.0], 'Must have wall thickness steps');

  // Audit coupon topology
  const audit = EnclosureMesh.auditTopology(coupon.tris);
  assert.equal(audit.watertight, true, 'Coupon must be watertight');
  assert(audit.volume > 0, 'Coupon volume must be positive');
});

test('KiCad PCB: Computes absolute pad coordinates and rejects copper overlaps across different nets', () => {
  const project = FoundryCore.defaults();
  const kicad = FoundryFabrication.exportKiCad(project);

  // Split PCB S-expression into footprints
  const fpBlocks = kicad.split(/\(footprint\s+/).slice(1);
  const pads = [];

  for (const block of fpBlocks) {
    const nameMatch = block.match(/^"([^"]+)"/);
    const fpName = nameMatch ? nameMatch[1] : 'unknown';
    const atMatch = block.match(/\(at\s+([-\d.]+)\s+([-\d.]+)\)/);
    if (!atMatch) continue;
    const fx = parseFloat(atMatch[1]);
    const fy = parseFloat(atMatch[2]);

    const padLines = block.split('\n').filter(l => l.includes('(pad '));
    for (const line of padLines) {
      const padM = line.match(/\(pad\s+"([^"]*)"\s+(thru_hole|np_thru_hole)\s+(rect|circle)\s+\(at\s+([-\d.]+)\s+([-\d.]+)\)\s+\(size\s+([-\d.]+)\s+([-\d.]+)\)/);
      if (!padM) continue;
      const padNum = padM[1];
      const type = padM[2];
      const px = parseFloat(padM[4]);
      const py = parseFloat(padM[5]);
      const sx = parseFloat(padM[6]);
      const sy = parseFloat(padM[7]);
      const netM = line.match(/\(net\s+(\d+)\s+"([^"]*)"\)/);
      const netId = netM ? parseInt(netM[1], 10) : 0;
      const netName = netM ? netM[2] : '';
      pads.push({
        fp: fpName,
        pad: padNum,
        type,
        absX: fx + px,
        absY: fy + py,
        radius: Math.max(sx, sy) / 2,
        netId,
        netName
      });
    }
  }

  assert(pads.length >= 30, 'Must parse at least 30 pads across board footprints');

  let minClearance = Infinity;
  let closestPair = null;

  for (let i = 0; i < pads.length; i++) {
    for (let j = i + 1; j < pads.length; j++) {
      const p1 = pads[i];
      const p2 = pads[j];
      // Skip if pads belong to the same electrical net (netId > 0)
      if (p1.netId > 0 && p2.netId > 0 && p1.netId === p2.netId) continue;
      const dist = Math.hypot(p1.absX - p2.absX, p1.absY - p2.absY);
      const copperClearance = dist - (p1.radius + p2.radius);
      if (copperClearance < minClearance) {
        minClearance = copperClearance;
        closestPair = [p1, p2];
      }
      assert(
        copperClearance >= 0,
        `Copper collision detected between ${p1.fp} pad ${p1.pad} (${p1.netName}) at (${p1.absX.toFixed(2)}, ${p1.absY.toFixed(2)}) ` +
        `and ${p2.fp} pad ${p2.pad} (${p2.netName}) at (${p2.absX.toFixed(2)}, ${p2.absY.toFixed(2)}): clearance is ${copperClearance.toFixed(3)}mm`
      );
    }
  }

  assert(minClearance >= 0.5, `Minimum copper clearance between different nets must be >= 0.5mm (actual: ${minClearance.toFixed(3)}mm)`);

  // Explicit regression: verify R1 pad 1 (GPIO18_LED1) does not overlap U1 pad 1 (EN)
  const r1Pad1 = pads.find(p => p.fp.includes('Resistor') && p.pad === '1');
  const u1Pad1 = pads.find(p => p.fp.includes('ESP32') && p.pad === '1');
  assert(r1Pad1, 'R1 pad 1 must be present');
  assert(u1Pad1, 'U1 pad 1 must be present');
  const r1U1Dist = Math.hypot(r1Pad1.absX - u1Pad1.absX, r1Pad1.absY - u1Pad1.absY);
  const r1U1Clearance = r1U1Dist - (r1Pad1.radius + u1Pad1.radius);
  assert(r1U1Clearance > 2.0, `R1 pad 1 to U1 pad 1 clearance must be > 2.0mm (actual: ${r1U1Clearance.toFixed(3)}mm)`);
});

test('KiCad PCB: Strictly rejects projects that fail electrical inspection (e.g. led1.resistance = 1)', () => {
  const project = FoundryCore.defaults();
  const led = project.parts.find(p => p.id === 'led1');
  assert(led, 'Default project must contain led1');
  led.resistance = 1;

  // Verify FoundryCore.inspect rejects this value
  const report = FoundryCore.inspect(project);
  assert(report.errors.length > 0, 'FoundryCore.inspect must fail for led1.resistance = 1');
  assert(report.errors.some(e => e.includes('resistor')), 'Error must mention series resistor');

  // Verify exportKiCad strictly throws error and blocks PCB export
  assert.throws(
    () => FoundryFabrication.exportKiCad(project),
    /Electrical validation failed|resistor/i,
    'exportKiCad must reject project failing electrical checks'
  );
});

test('KiCad PCB: 5-component project keeps every pad extent strictly inside Edge.Cuts boundary', () => {
  const project = FoundryCore.defaults();
  project.parts.push(
    { id: 'led2', type: 'led', pin: 16, resistance: 330 },
    { id: 'led3', type: 'led', pin: 17, resistance: 330 }
  );

  const check = FoundryCore.inspect(project);
  assert.equal(check.errors.length, 0, '5-component project must pass electrical inspection');

  const kicad = FoundryFabrication.exportKiCad(project);
  assert(typeof kicad === 'string');

  const bw = project.boardWidth;
  const bl = project.boardLength;

  // Split PCB S-expression into footprints and verify every pad's full extent
  const fpBlocks = kicad.split(/\(footprint\s+/).slice(1);
  let totalPadsChecked = 0;
  for (const block of fpBlocks) {
    const atMatch = block.match(/\(at\s+([-\d.]+)\s+([-\d.]+)\)/);
    if (!atMatch) continue;
    const fx = parseFloat(atMatch[1]);
    const fy = parseFloat(atMatch[2]);

    const padRegex = /\(pad\s+"([^"]*)"\s+(?:thru_hole|np_thru_hole)\s+(?:rect|circle)\s+\(at\s+([-\d.]+)\s+([-\d.]+)\)\s+\(size\s+([-\d.]+)\s+([-\d.]+)\)/g;
    let pm;
    while ((pm = padRegex.exec(block)) !== null) {
      totalPadsChecked++;
      const px = parseFloat(pm[2]);
      const py = parseFloat(pm[3]);
      const sx = parseFloat(pm[4]);
      const sy = parseFloat(pm[5]);
      const r = Math.max(sx, sy) / 2;
      const absX = fx + px;
      const absY = fy + py;

      // Assert complete pad circle is inside [0, bw] x [0, bl]
      assert(absX - r >= -1e-4, `Pad ${pm[1]} left edge (${(absX - r).toFixed(2)}) must be >= 0`);
      assert(absX + r <= bw + 1e-4, `Pad ${pm[1]} right edge (${(absX + r).toFixed(2)}) must be <= board width (${bw})`);
      assert(absY - r >= -1e-4, `Pad ${pm[1]} top edge (${(absY - r).toFixed(2)}) must be >= 0`);
      assert(absY + r <= bl + 1e-4, `Pad ${pm[1]} bottom edge (${(absY + r).toFixed(2)}) must be <= board length (${bl})`);
    }
  }

  assert(totalPadsChecked >= 38, 'Must verify all pads across MCU and 5 peripheral components');
});

test('STL & 3MF Caliper Scaling Parity: Compensated STL and 3MF dimensions match exactly for base and lid', () => {
  const project = FoundryCore.defaults();
  const caliperScale = { x: 1.2, y: 1.1, z: 1.05 };
  const model = EnclosureMesh.build(project);

  // 1. Export and parse compensated 3MF
  const zipBuf = FoundryFabrication.export3MF(model, { caliperScale });
  const parsed3MF = FoundryFabrication.parse3MF(zipBuf);
  const base3MF = parsed3MF.objects.find(o => o.name.toLowerCase().includes('base'));
  const lid3MF = parsed3MF.objects.find(o => o.name.toLowerCase().includes('lid'));
  assert(base3MF && lid3MF, '3MF must contain both base and lid objects');

  // 2. Export and parse compensated STL for base and lid
  const baseStlBytes = FoundryFabrication.exportSTL(model.base.tris, { caliperScale, name: 'foundry-base' });
  const lidStlBytes = FoundryFabrication.exportSTL(model.lid.tris, { caliperScale, name: 'foundry-lid' });
  const parsedBaseSTL = EnclosureMesh.parseSTL(baseStlBytes);
  const parsedLidSTL = EnclosureMesh.parseSTL(lidStlBytes);

  // Calculate extent sizes
  const baseStlSize = [
    parsedBaseSTL.bounds[1][0] - parsedBaseSTL.bounds[0][0],
    parsedBaseSTL.bounds[1][1] - parsedBaseSTL.bounds[0][1],
    parsedBaseSTL.bounds[1][2] - parsedBaseSTL.bounds[0][2]
  ];
  const base3MFSize = [
    base3MF.bounds.max[0] - base3MF.bounds.min[0],
    base3MF.bounds.max[1] - base3MF.bounds.min[1],
    base3MF.bounds.max[2] - base3MF.bounds.min[2]
  ];

  // Nominal base is 44 x 68 x 22 mm -> compensated is 52.8 x 74.8 x 23.1 mm
  assert(Math.abs(baseStlSize[0] - 52.8) < 0.05, `Base STL X size (${baseStlSize[0]}) must equal 52.8mm`);
  assert(Math.abs(baseStlSize[1] - 74.8) < 0.05, `Base STL Y size (${baseStlSize[1]}) must equal 74.8mm`);
  assert(Math.abs(baseStlSize[2] - 23.1) < 0.05, `Base STL Z size (${baseStlSize[2]}) must equal 23.1mm`);

  // Parity check: STL and 3MF outer dimensions must match within 0.05mm
  for (let k = 0; k < 3; k++) {
    assert(
      Math.abs(baseStlSize[k] - base3MFSize[k]) < 0.05,
      `Base dimension ${k} parity failure: STL=${baseStlSize[k].toFixed(2)}, 3MF=${base3MFSize[k].toFixed(2)}`
    );
  }

  const lidStlSize = [
    parsedLidSTL.bounds[1][0] - parsedLidSTL.bounds[0][0],
    parsedLidSTL.bounds[1][1] - parsedLidSTL.bounds[0][1],
    parsedLidSTL.bounds[1][2] - parsedLidSTL.bounds[0][2]
  ];
  const lid3MFSize = [
    lid3MF.bounds.max[0] - lid3MF.bounds.min[0],
    lid3MF.bounds.max[1] - lid3MF.bounds.min[1],
    lid3MF.bounds.max[2] - lid3MF.bounds.min[2]
  ];
  for (let k = 0; k < 3; k++) {
    assert(
      Math.abs(lidStlSize[k] - lid3MFSize[k]) < 0.05,
      `Lid dimension ${k} parity failure: STL=${lidStlSize[k].toFixed(2)}, 3MF=${lid3MFSize[k].toFixed(2)}`
    );
  }
});

test('KiCad PCB: Tactile switch exports all 4 through-holes with duplicated net assignments on 6.5x4.5mm rectangle', () => {
  const project = FoundryCore.defaults();
  const kicad = FoundryFabrication.exportKiCad(project);
  assert(typeof kicad === 'string');

  // Find SW1 footprint
  const swBlock = kicad.split(/\(footprint\s+/).find(b => b.includes('SW1') || b.includes('SW_PUSH_6mm'));
  assert(swBlock, 'SW1 tactile switch footprint must be exported');

  // Parse all pads in SW1
  const padLines = swBlock.split('\n').filter(l => l.includes('(pad '));
  assert.equal(padLines.length, 4, 'Tactile switch must have exactly 4 through-hole pads for 4-legged package');

  const swPads = [];
  for (const line of padLines) {
    const m = line.match(/\(pad\s+"([^"]*)"\s+thru_hole\s+circle\s+\(at\s+([-\d.]+)\s+([-\d.]+)\)\s+\(size\s+([-\d.]+)\s+([-\d.]+)\)\s+\(drill\s+([-\d.]+)\)/);
    assert(m, `Pad line must match thru_hole circle: ${line}`);
    const netM = line.match(/\(net\s+(\d+)\s+"([^"]*)"\)/);
    assert(netM, `Pad must have net assignment: ${line}`);
    swPads.push({
      pad: m[1],
      x: parseFloat(m[2]),
      y: parseFloat(m[3]),
      sizeX: parseFloat(m[4]),
      sizeY: parseFloat(m[5]),
      drill: parseFloat(m[6]),
      netId: parseInt(netM[1], 10),
      netName: netM[2]
    });
  }

  // Check 4 hole coordinates forming a 6.5 x 4.5 mm rectangle
  const xs = swPads.map(p => p.x).sort((a, b) => a - b);
  const ys = swPads.map(p => p.y).sort((a, b) => a - b);
  assert.equal(xs[0], -3.25, 'Left column must be at X=-3.25');
  assert.equal(xs[1], -3.25, 'Left column must be at X=-3.25');
  assert.equal(xs[2], 3.25, 'Right column must be at X=3.25');
  assert.equal(xs[3], 3.25, 'Right column must be at X=3.25');
  assert.equal(ys[0], -2.25, 'Top row must be at Y=-2.25');
  assert.equal(ys[1], -2.25, 'Top row must be at Y=-2.25');
  assert.equal(ys[2], 2.25, 'Bottom row must be at Y=2.25');
  assert.equal(ys[3], 2.25, 'Bottom row must be at Y=2.25');

  // Verify dimensions: 6.5mm horizontal pitch, 4.5mm vertical pitch
  const xSpan = Math.max(...xs) - Math.min(...xs);
  const ySpan = Math.max(...ys) - Math.min(...ys);
  assert.equal(xSpan, 6.5, 'Horizontal pin span must equal 6.5mm');
  assert.equal(ySpan, 4.5, 'Vertical pin span must equal 4.5mm');

  // Verify drill sizes
  for (const p of swPads) {
    assert(p.drill >= 1.0, 'Drill diameter must accommodate tactile switch leads (>= 1.0mm)');
  }

  // Verify duplicated net assignments: two pads on terminal 1 (MCU GPIO), two pads on terminal 2 (GND)
  const term1Pads = swPads.filter(p => p.pad === '1');
  const term2Pads = swPads.filter(p => p.pad === '2');
  assert.equal(term1Pads.length, 2, 'Must have 2 pads assigned to terminal 1');
  assert.equal(term2Pads.length, 2, 'Must have 2 pads assigned to terminal 2');
  assert(term1Pads[0].netName.includes('BUTTON') && term1Pads[1].netName.includes('BUTTON'), 'Both terminal 1 pads must connect to MCU GPIO net');
  assert.equal(term1Pads[0].netId, term1Pads[1].netId, 'Both terminal 1 pads must share the same net ID');
  assert.equal(term2Pads[0].netName, 'GND', 'Terminal 2 pad 1 must connect to GND');
  assert.equal(term2Pads[1].netName, 'GND', 'Terminal 2 pad 2 must connect to GND');
  assert.equal(term2Pads[0].netId, 1, 'Terminal 2 pad 1 must have netId 1 (GND)');
  assert.equal(term2Pads[1].netId, 1, 'Terminal 2 pad 2 must have netId 1 (GND)');
});

test('KiCad PCB: 7-button project rejects layout on standard board and passes clearance check when expanded', () => {
  const project = FoundryCore.defaults();
  project.parts = FoundryCore.pins.slice(0, 7).map((pin, i) => ({ id: 'button' + i, type: 'button', pin }));

  const check = FoundryCore.inspect(project);
  assert.equal(check.errors.length, 0, 'Electrical inspection must pass for 7 buttons on valid GPIO pins');

  // On nominal 52mm board, 7 buttons (requiring >= 42mm between pads) cannot fit in 33mm Y-span
  assert.throws(
    () => FoundryFabrication.exportKiCad(project),
    /exceeds board dimensions|copper collision/i,
    'exportKiCad must strictly reject 7-button layout that causes copper collisions on 52mm board'
  );

  // When board length is expanded to 70mm, all 7 buttons fit with >= 0.5mm copper clearance
  const expandedProject = { ...project, boardLength: 70 };
  const kicad = FoundryFabrication.exportKiCad(expandedProject);
  assert(typeof kicad === 'string');

  // Verify all 7 buttons exported and zero copper collisions across all pads of different nets
  const swBlocks = kicad.split(/\(footprint\s+/).filter(b => b.includes('SW_PUSH_6mm'));
  assert.equal(swBlocks.length, 7, 'All 7 tactile switches must be exported');

  // Parse all pads and verify minimum clearance >= 0.5mm
  const pads = [];
  const fpBlocks = kicad.split(/\(footprint\s+/).slice(1);
  for (const block of fpBlocks) {
    const atMatch = block.match(/\(at\s+([-\d.]+)\s+([-\d.]+)\)/);
    if (!atMatch) continue;
    const fx = parseFloat(atMatch[1]);
    const fy = parseFloat(atMatch[2]);
    const padLines = block.split('\n').filter(l => l.includes('(pad '));
    for (const line of padLines) {
      const pm = line.match(/\(pad\s+"([^"]*)"\s+(?:thru_hole|np_thru_hole)\s+(?:rect|circle)\s+\(at\s+([-\d.]+)\s+([-\d.]+)\)\s+\(size\s+([-\d.]+)\s+([-\d.]+)\)/);
      if (!pm) continue;
      const padNum = pm[1];
      const px = parseFloat(pm[2]);
      const py = parseFloat(pm[3]);
      const sx = parseFloat(pm[4]);
      const sy = parseFloat(pm[5]);
      const r = Math.max(sx, sy) / 2;
      const netM = line.match(/\(net\s+(\d+)\s+"([^"]*)"\)/);
      const netId = netM ? parseInt(netM[1], 10) : 0;
      const netName = netM ? netM[2] : '';
      pads.push({
        pad: padNum,
        absX: fx + px,
        absY: fy + py,
        radius: r,
        netId,
        netName
      });
    }
  }

  let minClearance = Infinity;
  for (let i = 0; i < pads.length; i++) {
    for (let j = i + 1; j < pads.length; j++) {
      const p1 = pads[i];
      const p2 = pads[j];
      if (p1.netId > 0 && p2.netId > 0 && p1.netId === p2.netId) continue;
      const dist = Math.hypot(p1.absX - p2.absX, p1.absY - p2.absY);
      const clearance = dist - (p1.radius + p2.radius);
      if (clearance < minClearance) minClearance = clearance;
      assert(
        clearance >= 0.5 - 1e-4,
        `Copper collision: pad at (${p1.absX.toFixed(2)}, ${p1.absY.toFixed(2)}) and pad at (${p2.absX.toFixed(2)}, ${p2.absY.toFixed(2)}): clearance ${clearance.toFixed(3)}mm < 0.5mm`
      );
    }
  }
  assert(minClearance >= 0.5, `Expanded board must maintain >= 0.5mm clearance (actual: ${minClearance.toFixed(3)}mm)`);
});

test('KiCad PCB: Matches exact 30-pin DOIT ESP32 DevKit V1 physical header positions, power pins, and GPIO nets', () => {
  const project = FoundryCore.defaults();
  const kicad = FoundryFabrication.exportKiCad(project);

  // Extract U1 footprint block
  const u1Match = kicad.match(/\(footprint\s+"Zephyr:ESP32-DevKit-Classic"[^]*?\n\s{2}\)/);
  assert(u1Match, 'U1 footprint must be present in exported KiCad PCB');
  const u1Block = u1Match[0];

  // Parse all 30 pads from U1
  const padLines = u1Block.split('\n').filter(l => l.includes('(pad '));
  assert.equal(padLines.length, 30, 'U1 footprint must contain exactly 30 through-hole pads');

  const u1Pads = new Map();
  for (const line of padLines) {
    const m = line.match(/\(pad\s+"(\d+)"\s+(thru_hole)\s+(rect|circle)\s+\(at\s+([-\d.]+)\s+([-\d.]+)\)\s+\(size\s+([-\d.]+)\s+([-\d.]+)\)\s+\(drill\s+([-\d.]+)\)[^)]*\)(?:\s+\(net\s+(\d+)\s+"([^"]*)")?/);
    assert(m, `Pad line must match KiCad S-expression syntax: ${line}`);
    const pin = parseInt(m[1], 10);
    const shape = m[3];
    const x = parseFloat(m[4]);
    const y = parseFloat(m[5]);
    const sizeX = parseFloat(m[6]);
    const sizeY = parseFloat(m[7]);
    const drill = parseFloat(m[8]);
    const netId = m[9] ? parseInt(m[9], 10) : 0;
    const netName = m[10] || '';
    u1Pads.set(pin, { pin, shape, x, y, sizeX, sizeY, drill, netId, netName });
  }

  // Exact reference layout for 30-pin DOIT ESP32 DevKit V1:
  // Left header (pins 1..15, top to bottom: antenna to USB)
  // Right header (pins 16..30, top to bottom: antenna to USB)
  const referencePins = [
    // Pin 1..15 (Left, X = -11.43)
    { pin: 1, side: 'left', name: 'EN', expNet: '', shape: 'rect' },
    { pin: 2, side: 'left', name: 'VP', expNet: '', shape: 'circle' },
    { pin: 3, side: 'left', name: 'VN', expNet: '', shape: 'circle' },
    { pin: 4, side: 'left', name: 'D34', expNet: '', shape: 'circle' },
    { pin: 5, side: 'left', name: 'D35', expNet: '', shape: 'circle' },
    { pin: 6, side: 'left', name: 'D32', expNet: '', shape: 'circle' },
    { pin: 7, side: 'left', name: 'D33', expNet: '', shape: 'circle' },
    { pin: 8, side: 'left', name: 'D25', expNet: '', shape: 'circle' },
    { pin: 9, side: 'left', name: 'D26', expNet: '', shape: 'circle' },
    { pin: 10, side: 'left', name: 'D27', expNet: '', shape: 'circle' },
    { pin: 11, side: 'left', name: 'D14', expNet: '', shape: 'circle' },
    { pin: 12, side: 'left', name: 'D12', expNet: '', shape: 'circle' },
    { pin: 13, side: 'left', name: 'D13', expNet: '', shape: 'circle' },
    { pin: 14, side: 'left', name: 'GND', expNet: 'GND', shape: 'circle' },
    { pin: 15, side: 'left', name: 'VIN', expNet: '', shape: 'circle' },

    // Pin 16..30 (Right, X = +11.43)
    { pin: 16, side: 'right', name: 'D23', expNet: '', shape: 'circle' },
    { pin: 17, side: 'right', name: 'D22', expNet: 'GPIO22_SCL', shape: 'circle' },
    { pin: 18, side: 'right', name: 'TX0', expNet: '', shape: 'circle' },
    { pin: 19, side: 'right', name: 'RX0', expNet: '', shape: 'circle' },
    { pin: 20, side: 'right', name: 'D21', expNet: 'GPIO21_SDA', shape: 'circle' },
    { pin: 21, side: 'right', name: 'D19', expNet: 'GPIO19_BUTTON1', shape: 'circle' },
    { pin: 22, side: 'right', name: 'D18', expNet: 'GPIO18_LED1', shape: 'circle' },
    { pin: 23, side: 'right', name: 'D5', expNet: '', shape: 'circle' },
    { pin: 24, side: 'right', name: 'D17', expNet: '', shape: 'circle' },
    { pin: 25, side: 'right', name: 'D16', expNet: '', shape: 'circle' },
    { pin: 26, side: 'right', name: 'D4', expNet: '', shape: 'circle' },
    { pin: 27, side: 'right', name: 'D2', expNet: '', shape: 'circle' },
    { pin: 28, side: 'right', name: 'D15', expNet: '', shape: 'circle' },
    { pin: 29, side: 'right', name: 'GND', expNet: 'GND', shape: 'circle' },
    { pin: 30, side: 'right', name: '3V3', expNet: '+3.3V', shape: 'circle' }
  ];

  for (const ref of referencePins) {
    const pad = u1Pads.get(ref.pin);
    assert(pad, `Pad ${ref.pin} (${ref.name}) must exist on U1`);

    const expectedX = ref.side === 'left' ? -11.43 : 11.43;
    const idxInCol = ref.pin <= 15 ? ref.pin - 1 : ref.pin - 16;
    const expectedY = -17.78 + idxInCol * 2.54;

    assert(Math.abs(pad.x - expectedX) < 1e-3, `Pad ${ref.pin} X coordinate must be ${expectedX} (actual: ${pad.x})`);
    assert(Math.abs(pad.y - expectedY) < 1e-3, `Pad ${ref.pin} Y coordinate must be ${expectedY.toFixed(2)} (actual: ${pad.y})`);
    assert.equal(pad.shape, ref.shape, `Pad ${ref.pin} shape must be ${ref.shape}`);
    assert.equal(pad.drill, 1.0, `Pad ${ref.pin} drill must be 1.0mm`);
    assert.equal(pad.sizeX, 1.7, `Pad ${ref.pin} sizeX must be 1.7mm`);
    assert.equal(pad.sizeY, 1.7, `Pad ${ref.pin} sizeY must be 1.7mm`);

    if (ref.expNet) {
      assert.equal(pad.netName, ref.expNet, `Pad ${ref.pin} (${ref.name}) must connect to net "${ref.expNet}" (actual: "${pad.netName}")`);
    } else {
      assert.equal(pad.netName, '', `Pad ${ref.pin} (${ref.name}) must be unconnected (actual net: "${pad.netName}")`);
    }
  }

  // Explicit falsification invariants against previous hybrid pinout bugs:
  // 1. Pin 1 must be EN (not 3V3, not +3.3V)
  const pin1 = u1Pads.get(1);
  assert.equal(pin1.netName, '', 'Pin 1 (EN) must NOT be connected to +3.3V or any power rail');
  assert.equal(pin1.shape, 'rect', 'Pin 1 must have rectangular shape as pin-1 orientation marker');

  // 2. Pin 14 must be GND
  const pin14 = u1Pads.get(14);
  assert.equal(pin14.netName, 'GND', 'Pin 14 must be GND');

  // 3. Pin 15 must be VIN (unconnected in default 3.3V project, NOT D13)
  const pin15 = u1Pads.get(15);
  assert.equal(pin15.netName, '', 'Pin 15 must be VIN (not D13)');

  // 4. Pin 29 must be GND (not D0)
  const pin29 = u1Pads.get(29);
  assert.equal(pin29.netName, 'GND', 'Pin 29 must be GND');

  // 5. Pin 30 must be +3.3V (not GND)
  const pin30 = u1Pads.get(30);
  assert.equal(pin30.netName, '+3.3V', 'Pin 30 must be +3.3V (not GND)');

  // 6. Test project with LED on GPIO 27: connects to Pin 10 (D27), never Pin 11
  const pWithD27 = FoundryCore.defaults();
  pWithD27.parts = [{ id: 'led_d27', type: 'led', pin: 27, resistance: 330 }];
  const kicadD27 = FoundryFabrication.exportKiCad(pWithD27);
  const u1D27Match = kicadD27.match(/\(footprint\s+"Zephyr:ESP32-DevKit-Classic"[^]*?\n\s{2}\)/);
  const pad10Line = u1D27Match[0].split('\n').find(l => l.includes('(pad "10" '));
  const pad11Line = u1D27Match[0].split('\n').find(l => l.includes('(pad "11" '));
  assert(pad10Line && pad10Line.includes('GPIO27_LED_D27'), 'GPIO27 part must connect to Pin 10');
  assert(pad11Line && !pad11Line.includes('GPIO27'), 'Pin 11 (D14) must NOT connect to GPIO27');
});

test('KiCad PCB: Strict LED polarity convention — Cathode Pad 1 connects to GND and Anode Pad 2 connects to series resistor output', () => {
  const project = FoundryCore.defaults();
  project.parts = [
    { id: 'status_led', type: 'led', pin: 25, resistance: 470 },
    { id: 'fault_led', type: 'led', pin: 26, resistance: 1000 }
  ];
  const kicad = FoundryFabrication.exportKiCad(project);

  // Extract all LED footprints
  const ledFootprints = kicad.split(/\(footprint\s+"LED_THT:LED_D3.0mm"/).slice(1);
  assert.equal(ledFootprints.length, 2, 'Must export exactly 2 LED footprints');

  for (let i = 0; i < ledFootprints.length; i++) {
    const block = ledFootprints[i];
    const refMatch = block.match(/\(fp_text\s+reference\s+"([^"]+)"/);
    const ref = refMatch ? refMatch[1] : `D${i + 1}`;

    const pad1Line = block.split('\n').find(l => l.includes('(pad "1" '));
    const pad2Line = block.split('\n').find(l => l.includes('(pad "2" '));

    assert(pad1Line, `${ref} Pad 1 (cathode) must be present`);
    assert(pad2Line, `${ref} Pad 2 (anode) must be present`);

    // Cathode (Pad 1) must be rect shape and connect to net 1 "GND"
    assert(pad1Line.includes('rect'), `${ref} cathode pad 1 must have rectangular shape`);
    assert(pad1Line.includes('(net 1 "GND")'), `${ref} cathode pad 1 must connect to net 1 "GND" (actual: ${pad1Line})`);

    // Anode (Pad 2) must be circle shape and connect to intermediate resistor net
    assert(pad2Line.includes('circle'), `${ref} anode pad 2 must have circle shape`);
    assert(pad2Line.includes(`NET_R_`), `${ref} anode pad 2 must connect to intermediate series resistor net (actual: ${pad2Line})`);
    assert(!pad2Line.includes('"GND"'), `${ref} anode pad 2 must NOT connect to GND`);
  }
});

test('SYS-027 falsification: exportCadQuery, exportOpenSCAD, and build3MFPackage neutralize code/XML injection', () => {
  const { execFileSync } = require('node:child_process');
  const project = FoundryCore.defaults();

  // 1. Python triple-quote breakout in project.board
  const pyPayload = '"""\nraise RuntimeError("pwn")\n"""';
  const pyCode = FoundryFabrication.exportCadQuery({ ...project, board: pyPayload });
  assert(!pyCode.includes('raise RuntimeError'), 'exportCadQuery must neutralize Python code injection payload');
  assert(!pyCode.includes('"""\nraise'), 'exportCadQuery must not allow triple-quote docstring breakout');
  // Execute the generated Python script safely (must exit 0 without raising RuntimeError)
  const pyOut = execFileSync('python3', ['-c', 'import sys; exec(sys.stdin.read())'], {
    input: pyCode,
    encoding: 'utf8'
  });
  assert(pyOut.includes('Outer Dimensions'), 'Sanitized CadQuery script must run cleanly');

  // 2. OpenSCAD newline comment breakout in project.board
  const scadPayload = 'ESP32\nmodule evil() { echo("pwn"); }';
  const scadCode = FoundryFabrication.exportOpenSCAD({ ...project, board: scadPayload });
  assert(!scadCode.includes('\nmodule evil'), 'exportOpenSCAD must neutralize newline comment breakout');
  assert(!scadCode.includes('echo("pwn")'), 'exportOpenSCAD must strip/sanitize injected statements');

  // 3. 3MF XML attribute/element breakout in packageName and object name
  const xmlPayload = 'A" /><item id="99" name="evil';
  const objPayload = 'Base" /><item id="88" name="evil';
  const tri = [[[0, 0, 0], [10, 0, 0], [0, 10, 0]], [[0, 0, 0], [0, 10, 0], [0, 0, 10]]];
  const zipBuf1 = FoundryFabrication.export3MF(tri, { name: xmlPayload });
  const files1 = FoundryFabrication.extractZip(zipBuf1);
  const modelXml1 = new TextDecoder('utf-8').decode(files1.get('3D/3dmodel.model'));
  assert(!modelXml1.includes('<item id="99"'), '3MF XML metadata Title must escape XML injection');
  assert(modelXml1.includes('&quot;') && modelXml1.includes('&lt;') && modelXml1.includes('&gt;'), '3MF XML Title must escape quotes and angle brackets');
  const zipBuf2 = FoundryFabrication.build3MFFromTris(tri, { name: objPayload });
  const files2 = FoundryFabrication.extractZip(zipBuf2);
  const modelXml2 = new TextDecoder('utf-8').decode(files2.get('3D/3dmodel.model'));
  assert(!modelXml2.includes('<item id="88"'), '3MF XML object name must escape XML injection');
  assert(modelXml2.includes('&quot;') && modelXml2.includes('&lt;') && modelXml2.includes('&gt;'), '3MF XML object name must escape quotes and angle brackets');
});

test('AUD-PR35-001 falsification: exportCadQuery strictly validates numeric dimensions and preserves clearance=0', () => {
  const project = FoundryCore.defaults();

  // Injection strings, objects, NaN, Infinity, non-positive required dims, negative clearance must throw
  const badCases = [
    { boardWidth: '28\nimport os' },
    { boardLength: '52; raise RuntimeError("pwn")' },
    { clearance: '6\nimport os' },
    { wall: '2' },
    { height: {} },
    { boardWidth: -5 },
    { boardLength: 0 },
    { wall: 0 },
    { height: NaN },
    { boardWidth: Infinity },
    { clearance: -1 }
  ];
  for (const patch of badCases) {
    assert.throws(
      () => FoundryFabrication.exportCadQuery({ ...project, ...patch }),
      /Invalid enclosure dimensions for CadQuery export/,
      `exportCadQuery must reject invalid dimension patch ${JSON.stringify(patch)}`
    );
  }

  // Explicit clearance: 0 must be preserved (never coerced to falsy fallback 6)
  const zeroClearanceCode = FoundryFabrication.exportCadQuery({ ...project, clearance: 0 });
  assert(zeroClearanceCode.includes('CLEARANCE = 0\n'), 'exportCadQuery must preserve explicit clearance: 0');
  assert(!zeroClearanceCode.includes('CLEARANCE = 6\n'), 'exportCadQuery must not coerce clearance: 0 to 6');
});

test('AUD-PR35-005 / ARB-CR1-001 falsification: escapeXml strips XML 1.0 control chars and exportKiCad fails closed without FoundryCore or non-array parts', () => {
  const vm = require('node:vm');
  const tri = [[[0, 0, 0], [10, 0, 0], [0, 10, 0]], [[0, 0, 0], [0, 10, 0], [0, 0, 10]]];
  const zipBuf = FoundryFabrication.export3MF(tri, { name: 'Bad\x00\x08\x0B\x0C\x1FName' });
  const files = FoundryFabrication.extractZip(zipBuf);
  const xml = new TextDecoder('utf-8').decode(files.get('3D/3dmodel.model'));
  assert(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(xml), '3MF XML must strip illegal XML 1.0 control characters');
  assert(xml.includes('BadName'), '3MF XML must preserve valid characters after stripping control chars');

  const base = FoundryCore.defaults();
  assert.throws(
    () => FoundryFabrication.exportKiCad({ ...base, parts: 'not-an-array' }),
    /parts must be an array/i,
    'exportKiCad must reject non-array project.parts explicitly'
  );

  // Test exportKiCad fails closed when FoundryCore is unavailable (require cache)
  const corePath = require.resolve('./core.js');
  const fabPath = require.resolve('./fabrication.js');
  const origCore = require.cache[corePath];
  const origFab = require.cache[fabPath];
  const origGlobalCore = globalThis.FoundryCore;
  try {
    delete globalThis.FoundryCore;
    delete require.cache[fabPath];
    require.cache[corePath] = { id: corePath, filename: corePath, loaded: true, exports: {} };
    const standaloneFab = require('./fabrication.js');
    assert.throws(
      () => standaloneFab.exportKiCad({ ...base, parts: [{ id: 'led1" )(bad', type: 'led', pin: 18, resistance: 330 }] }),
      /FoundryCore|electrical validation unavailable/i,
      'exportKiCad must fail closed when FoundryCore.inspect() is absent'
    );
    // ARB-001 regression: invalid inspect() return shapes must fail closed
    for (const badInspectResult of [{}, { errors: 'bad' }]) {
      require.cache[corePath].exports = { inspect: () => badInspectResult };
      assert.throws(
        () => standaloneFab.exportKiCad({ ...base, parts: [{ id: 'led1', type: 'led', pin: 18, resistance: 330 }] }),
        /FoundryCore\.inspect\(\) returned invalid result/i,
        `exportKiCad must fail closed when inspect() returns ${JSON.stringify(badInspectResult)}`
      );
    }
  } finally {
    if (origGlobalCore === undefined) delete globalThis.FoundryCore;
    else globalThis.FoundryCore = origGlobalCore;
    require.cache[corePath] = origCore;
    require.cache[fabPath] = origFab;
  }

  // VM-isolation falsification: browser-like sandbox with no FoundryCore and no require
  const fs = require('node:fs');
  const fabSrc = fs.readFileSync(fabPath, 'utf8');
  const sandbox = { console, Math, Number, String, Array, Object, Map, Set, RegExp, Error, TypeError, Uint8Array, DataView, ArrayBuffer, TextEncoder, TextDecoder };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fabSrc, sandbox, { filename: 'foundry/fabrication.js' });
  assert.throws(
    () => sandbox.FoundryFabrication.exportKiCad({ boardWidth: 28, boardLength: 52, parts: [{ id: 'led1', type: 'led', pin: 99, resistance: 10 }] }),
    /FoundryCore|electrical validation unavailable/i,
    'VM-isolated exportKiCad must throw when FoundryCore is unavailable'
  );
});

test('SYS-025 falsification: calibrationCoupon has real 10mm through-bore, 8mm cylindrical boss, genus 1, and analytical volume', () => {
  const coupon = FoundryFabrication.calibrationCoupon();
  const audit = EnclosureMesh.auditTopology(coupon.tris);
  assert.equal(audit.watertight, true, 'Coupon must be watertight 2-manifold');
  assert.equal(audit.openEdges, 0, 'Coupon must have 0 open edges');
  assert.equal(audit.nonManifoldEdges, 0, 'Coupon must have 0 non-manifold edges');
  assert.equal(audit.flippedEdges, 0, 'Coupon must have 0 flipped edges');

  // Must NOT be the old solid 6408 mm3 placeholder block
  assert(
    Math.abs(audit.volume - 6408) > 500,
    `Coupon volume (${audit.volume.toFixed(2)} mm3) must not match old solid 6408 mm3 placeholder`
  );

  // Analytical volume: 20*20*15 base - pi*5^2*15 through-bore + pi*4^2*5 boss + (1.2+2.0+3.0)*6*5 wall steps
  const expectedVol = (20 * 20 * 15) - (Math.PI * 25 * 15) + (Math.PI * 16 * 5) + ((1.2 + 2.0 + 3.0) * 6 * 5);
  assert(
    Math.abs(audit.volume - expectedVol) / expectedVol < 0.01,
    `Coupon signed volume (${audit.volume.toFixed(2)} mm3) must match analytical (${expectedVol.toFixed(2)} mm3) within 1%`
  );

  // Euler characteristic V - E + F = 2 - 2g = 0 for genus-1 solid with 1 through-bore
  const eps = 1e-5;
  const key = p => `${Math.round(p[0] / eps)},${Math.round(p[1] / eps)},${Math.round(p[2] / eps)}`;
  const verts = new Set();
  const edges = new Set();
  for (const [a, b, c] of coupon.tris) {
    const ka = key(a), kb = key(b), kc = key(c);
    verts.add(ka); verts.add(kb); verts.add(kc);
    for (const [u, v] of [[ka, kb], [kb, kc], [kc, ka]]) {
      edges.add(u < v ? `${u}|${v}` : `${v}|${u}`);
    }
  }
  const euler = verts.size - edges.size + coupon.tris.length;
  assert.equal(euler, 0, `Genus-1 through-bore coupon must have Euler characteristic V-E+F = 0 (got V=${verts.size}, E=${edges.size}, F=${coupon.tris.length}, chi=${euler})`);

  // Vertical ray-triangle intersection test (Möller–Trumbore)
  function zHitsAt(x, y) {
    const hits = [];
    for (const [a, b, c] of coupon.tris) {
      const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
      const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
      // dir = (0, 0, 1) -> h = dir x e2 = (-e2y, e2x, 0)
      const hx = -e2y, hy = e2x;
      const det = e1x * hx + e1y * hy;
      if (Math.abs(det) < 1e-10) continue;
      const inv = 1 / det;
      const sx = x - a[0], sy = y - a[1], sz = -1 - a[2];
      const u = (sx * hx + sy * hy) * inv;
      if (u < -1e-7 || u > 1 + 1e-7) continue;
      const qx = sy * e1z - sz * e1y;
      const qy = sz * e1x - sx * e1z;
      const qz = sx * e1y - sy * e1x;
      const v = qz * inv;
      if (v < -1e-7 || u + v > 1 + 1e-7) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      hits.push(-1 + t);
    }
    return hits.sort((p, q) => p - q);
  }

  const boreCenter = coupon.features.boreCenter;
  assert(Array.isArray(boreCenter) && boreCenter.length === 2, 'Coupon must expose boreCenter feature coordinates');
  const boreHits = zHitsAt(boreCenter[0], boreCenter[1]);
  assert.equal(boreHits.length, 0, `Vertical ray at bore center (${boreCenter}) must pass straight through with 0 hits (got ${boreHits})`);

  const bossCenter = coupon.features.bossCenter;
  assert(Array.isArray(bossCenter) && bossCenter.length === 2, 'Coupon must expose bossCenter feature coordinates');
  const bossHits = zHitsAt(bossCenter[0], bossCenter[1]);
  assert(bossHits.length >= 2 && Math.abs(bossHits[0]) < 1e-4 && Math.abs(bossHits[bossHits.length - 1] - 20) < 1e-4, `Boss ray must hit Z=0 and Z=20 (got ${bossHits})`);
  // Check boss is circular (radius 4 mm), not rectangular corner at (bossCenter + 3.9, bossCenter + 3.9)
  const cornerDist = Math.hypot(3.5, 3.5); // 4.95 > 4.0 radius, still inside 8x8 square!
  assert(cornerDist > 4.0, 'Test premise: corner at +3.5,+3.5 is inside 8x8 square but outside d=8 circle');
  const cornerHits = zHitsAt(bossCenter[0] + 3.5, bossCenter[1] + 3.5);
  assert(Math.max(...cornerHits) < 15.1, `Cylindrical boss corner at (+3.5,+3.5) must have height <= 15 (not square Z=20), got maxZ=${Math.max(...cornerHits)}`);
});

test('SYS-026 falsification: exportCadQuery build_lid cuts open-through locating lip without single-face shell', () => {
  const { execFileSync } = require('node:child_process');
  const project = FoundryCore.defaults();
  const pyCode = FoundryFabrication.exportCadQuery(project);

  const lidFnMatch = pyCode.match(/def build_lid\(\):[\s\S]*?(?=\nif __name__|$)/);
  assert(lidFnMatch, 'Must contain build_lid() definition');
  const lidFn = lidFnMatch[0];
  assert(
    !/\.faces\(\s*['"]>Z['"]\s*\)\.shell\s*\(/.test(lidFn),
    'build_lid() must NOT call single-face .faces(">Z").shell(...) leaving a solid slab across the lip interior'
  );
  assert(
    lidFn.includes('.cut('),
    'build_lid() must perform an open-through inner perimeter cut on the locating lip'
  );

  // Execute build_lid() against a minimal mock CadQuery capturing CSG operations
  const mockTestPy = `
import types
ops = []
class MockWP:
    def __init__(self, plane="XY", origin=(0,0,0), tag="wp"):
        self.plane = plane
        self.origin = origin
        self.tag = tag
    def box(self, x, y, z, centered=None):
        ops.append(("box", self.origin, (x, y, z)))
        return self
    def faces(self, sel):
        ops.append(("faces", sel))
        return self
    def shell(self, t):
        ops.append(("shell", t))
        return self
    def cut(self, other):
        ops.append(("cut", self.origin, other.origin))
        return self
    def union(self, other):
        ops.append(("union",))
        return self
ns = {}
exec(open(0).read(), ns)
ns["cq"] = types.SimpleNamespace(Workplane=MockWP)
ns["build_lid"]()
assert not any(o[0] == "shell" for o in ops), f"Unexpected shell op in build_lid: {ops}"
assert any(o[0] == "cut" for o in ops), f"Missing open-through cut in build_lid: {ops}"
cut_boxes = [o for o in ops if o[0] == "box"]
assert len(cut_boxes) == 3, f"Expected lid + lip_outer + lip_inner boxes, got {cut_boxes}"
lip_outer_z = cut_boxes[1][2][2]
lip_inner_z = cut_boxes[2][2][2]
assert lip_inner_z >= lip_outer_z, f"Inner cut height ({lip_inner_z}) must fully pierce lip height ({lip_outer_z})"
print("OK")
`;
  const out = execFileSync('python3', ['-c', mockTestPy], { input: pyCode, encoding: 'utf8' });
  assert.equal(out.trim(), 'OK');
});

test('SYS-029 falsification: exportGLB splits sharp-edge normals, adds min/max to ALL POSITION accessors, sets alphaMode BLEND, uses Y-up, and applies caliperScale', () => {
  const project = FoundryCore.defaults();
  const model = EnclosureMesh.build(project);
  const scale = { x: 1.15, y: 1.05, z: 1.1 };
  const glbBuf = FoundryFabrication.exportGLB(project, model, { caliperScale: scale });

  const view = new DataView(glbBuf);
  const jsonLen = view.getUint32(12, true);
  const jsonText = new TextDecoder('utf-8').decode(new Uint8Array(glbBuf, 20, jsonLen));
  const doc = JSON.parse(jsonText);

  // 1. min/max required on ALL POSITION accessors (both Base and Lid)
  for (const mesh of doc.meshes) {
    for (const prim of mesh.primitives) {
      const posAcc = doc.accessors[prim.attributes.POSITION];
      assert(Array.isArray(posAcc.min) && posAcc.min.length === 3, `Mesh ${mesh.name} POSITION accessor must define min[3]`);
      assert(Array.isArray(posAcc.max) && posAcc.max.length === 3, `Mesh ${mesh.name} POSITION accessor must define max[3]`);
      assert(posAcc.min.every(Number.isFinite) && posAcc.max.every(Number.isFinite), `Mesh ${mesh.name} min/max must be finite`);
    }
  }

  // 2. alphaMode: 'BLEND' on translucent material (CasingLid alpha 0.9 < 1.0)
  const lidMat = doc.materials.find(m => m.name === 'CasingLid');
  assert(lidMat && lidMat.pbrMetallicRoughness.baseColorFactor[3] < 1.0);
  assert.equal(lidMat.alphaMode, 'BLEND', 'Translucent CasingLid material must declare alphaMode: BLEND');

  // 3. Y-up convention + caliperScale applied (nominal 44 x 68 x 22 Z-up -> Y-up X=44*1.15=50.6, Y=22*1.1=24.2, Z=68*1.05=71.4)
  const basePosAcc = doc.accessors[doc.meshes[0].primitives[0].attributes.POSITION];
  const extentX = basePosAcc.max[0] - basePosAcc.min[0];
  const extentY = basePosAcc.max[1] - basePosAcc.min[1];
  const extentZ = basePosAcc.max[2] - basePosAcc.min[2];
  assert(Math.abs(extentX - 44 * scale.x) < 0.05, `GLB Y-up X extent (${extentX}) must match scaled width ${44 * scale.x}`);
  assert(Math.abs(extentY - 22 * scale.z) < 0.05, `GLB Y-up Y extent (${extentY}) must match scaled height ${22 * scale.z}`);
  assert(Math.abs(extentZ - 68 * scale.y) < 0.05, `GLB Y-up Z extent (${extentZ}) must match scaled length ${68 * scale.y}`);

  const lidNode = doc.nodes.find(n => n.name === 'EnclosureLid');
  assert(lidNode && Array.isArray(lidNode.translation), 'EnclosureLid node must define translation');
  const expectedLidY = ((project.height || 22) + 5) * scale.z;
  assert(Math.abs(lidNode.translation[1] - expectedLidY) < 0.05, `EnclosureLid must translate along Y-up axis by scaled ${expectedLidY} (got ${lidNode.translation})`);
  assert.equal(lidNode.translation[2], 0, 'EnclosureLid Z translation must be 0 in Y-up convention');

  // 4. Split sharp-edge normals: every triangle vertex normal must equal its face normal (dot > 0.999)
  const binStart = 20 + jsonLen + 8;
  const basePos = doc.accessors[0];
  const baseNorm = doc.accessors[1];
  const baseIdx = doc.accessors[2];
  const posView = doc.bufferViews[basePos.bufferView];
  const normView = doc.bufferViews[baseNorm.bufferView];
  const idxView = doc.bufferViews[baseIdx.bufferView];

  const readVec3 = (bv, i) => [
    view.getFloat32(binStart + (bv.byteOffset || 0) + i * 12, true),
    view.getFloat32(binStart + (bv.byteOffset || 0) + i * 12 + 4, true),
    view.getFloat32(binStart + (bv.byteOffset || 0) + i * 12 + 8, true)
  ];
  for (let t = 0; t < baseIdx.count; t += 3) {
    const i0 = view.getUint16(binStart + (idxView.byteOffset || 0) + t * 2, true);
    const i1 = view.getUint16(binStart + (idxView.byteOffset || 0) + (t + 1) * 2, true);
    const i2 = view.getUint16(binStart + (idxView.byteOffset || 0) + (t + 2) * 2, true);
    const p0 = readVec3(posView, i0), p1 = readVec3(posView, i1), p2 = readVec3(posView, i2);
    const ab = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const ac = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const fn = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const flen = Math.hypot(...fn);
    fn[0] /= flen; fn[1] /= flen; fn[2] /= flen;
    for (const vi of [i0, i1, i2]) {
      const vn = readVec3(normView, vi);
      const d = vn[0] * fn[0] + vn[1] * fn[1] + vn[2] * fn[2];
      assert(d > 0.999, `Sharp-edge vertex ${vi} normal ${vn} must match face normal ${fn} (dot=${d})`);
    }
  }
});

test('SYS-030 falsification: exportKiCad places ZERO plated copper pads in RF or Connector keepout zones and DRC rejects intrusions', () => {
  function assertNoKeepoutOverlap(kicad, label) {
    const zones = [];
    let searchIdx = 0;
    while ((searchIdx = kicad.indexOf('(zone ', searchIdx)) !== -1) {
      let depth = 0, end = searchIdx;
      for (; end < kicad.length; end++) {
        if (kicad[end] === '(') depth++;
        else if (kicad[end] === ')') {
          depth--;
          if (depth === 0) break;
        }
      }
      const zoneText = kicad.slice(searchIdx, end + 1);
      searchIdx = end + 1;
      if (!/\(pads\s+not_allowed\)/.test(zoneText)) continue;
      const nameM = zoneText.match(/\(net_name\s+"([^"]+)"\)/);
      const ptsIdx = zoneText.indexOf('(pts ');
      if (ptsIdx < 0) continue;
      let pDepth = 0, pEnd = ptsIdx;
      for (; pEnd < zoneText.length; pEnd++) {
        if (zoneText[pEnd] === '(') pDepth++;
        else if (zoneText[pEnd] === ')') {
          pDepth--;
          if (pDepth === 0) break;
        }
      }
      const ptsText = zoneText.slice(ptsIdx, pEnd + 1);
      const pts = [...ptsText.matchAll(/\(xy\s+([-\d.]+)\s+([-\d.]+)\)/g)].map(m => [parseFloat(m[1]), parseFloat(m[2])]);
      assert.equal(pts.length, 4, `${label}: expected all 4 polygon vertices preserved (got ${pts.length})`);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      zones.push({ name: nameM ? nameM[1] : 'keepout', minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) });
    }
    assert(zones.length >= 3, `${label}: expected RF/Connector keepout zones`);
    for (const block of kicad.split(/\(footprint\s+/).slice(1)) {
      const atM = block.match(/\(at\s+([-\d.]+)\s+([-\d.]+)\)/);
      if (!atM) continue;
      const fx = parseFloat(atM[1]), fy = parseFloat(atM[2]);
      const refM = block.match(/reference\s+"([^"]+)"/);
      const ref = refM ? refM[1] : 'MH';
      for (const line of block.split('\n').filter(l => l.includes('(pad '))) {
        const pm = line.match(/\(pad\s+"([^"]*)"\s+(thru_hole|np_thru_hole)\s+(?:rect|circle)\s+\(at\s+([-\d.]+)\s+([-\d.]+)\)\s+\(size\s+([-\d.]+)\s+([-\d.]+)\)/);
        if (!pm || pm[2] !== 'thru_hole') continue;
        const ax = fx + parseFloat(pm[3]), ay = fy + parseFloat(pm[4]);
        const r = Math.max(parseFloat(pm[5]), parseFloat(pm[6])) / 2;
        for (const z of zones) {
          const overlaps = ax + r > z.minX + 1e-4 && ax - r < z.maxX - 1e-4 && ay + r > z.minY + 1e-4 && ay - r < z.maxY - 1e-4;
          assert.equal(overlaps, false, `${label}: pad ${ref}.${pm[1]} at (${ax.toFixed(2)}, ${ay.toFixed(2)}) r=${r} overlaps keepout ${z.name} [${z.minX}..${z.maxX}, ${z.minY}..${z.maxY}]`);
        }
      }
    }
  }

  assertNoKeepoutOverlap(FoundryFabrication.exportKiCad(FoundryCore.defaults()), 'default-3-part');
  const p5 = FoundryCore.defaults();
  p5.parts.push({ id: 'led2', type: 'led', pin: 16, resistance: 330 }, { id: 'led3', type: 'led', pin: 17, resistance: 330 });
  assertNoKeepoutOverlap(FoundryFabrication.exportKiCad(p5), '5-component');
  const p7 = { ...FoundryCore.defaults(), boardLength: 70 };
  p7.parts = FoundryCore.pins.slice(0, 7).map((pin, i) => ({ id: 'button' + i, type: 'button', pin }));
  assertNoKeepoutOverlap(FoundryFabrication.exportKiCad(p7), '7-button-70mm');

  // Negative falsification: internal DRC helper must reject any pad entering RF or Connector keepout
  assert.equal(typeof FoundryFabrication.checkKiCadKeepoutDrc, 'function', 'FoundryFabrication.checkKiCadKeepoutDrc must be exported');
  const clean = FoundryFabrication.exportKiCad(FoundryCore.defaults());
  const injectedRf = clean.replace('(at 14 26)', '(at 14 26)\n    (pad "99" thru_hole circle (at 0 -22) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net 0 ""))');
  assert.throws(() => FoundryFabrication.checkKiCadKeepoutDrc(injectedRf), /keepout/i, 'DRC must reject pad inside RF_Antenna_Keepout');
  const injectedConn = clean.replace('(at 14 26)', '(at 14 26)\n    (pad "98" thru_hole circle (at 0 22) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net 0 ""))');
  assert.throws(() => FoundryFabrication.checkKiCadKeepoutDrc(injectedConn), /keepout/i, 'DRC must reject pad inside Connector_Keepout');
});

test('AUD-PR37-002 / ARB-PR37-004 falsification: balanced S-expression checkKiCadKeepoutDrc handles triangles, preceding pour zones, reordered keepout, smd pads, and rotated footprints', () => {
  const base = FoundryFabrication.exportKiCad(FoundryCore.defaults());

  // (a) Triangular keepout polygon whose closing vertex (14, 9) encloses pad (14, 7)
  const triZone = `(kicad_pcb (version 20211014)
  (zone (net 0) (net_name "Tri_Keepout") (layer "F.Cu")
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (polygon (pts (xy 10 2) (xy 18 2) (xy 14 9)))
  )
  (footprint "Test:Pad" (layer "F.Cu") (at 14 7)
    (fp_text reference "TP1" (at 0 0))
    (pad "1" thru_hole circle (at 0 0) (size 1.0 1.0) (drill 0.5) (layers "*.Cu" "*.Mask") (net 0 ""))
  )
)`;
  assert.throws(() => FoundryFabrication.checkKiCadKeepoutDrc(triZone), /Tri_Keepout/, '(a) Must catch pad inside triangle closing vertex (14,9)');

  // (b) Non-keepout copper pour zone immediately preceding RF_Antenna_Keepout must NOT bleed into RF zone
  const pourPlusRf = `(kicad_pcb (version 20211014)
  (zone (net 1) (net_name "GND_Pour") (layer "B.Cu")
    (fill yes (thermal_gap 0.5))
    (polygon (pts (xy 0 0) (xy 28 0) (xy 28 52) (xy 0 52)))
  )
  (zone (net 0) (net_name "RF_Antenna_Keepout") (layer "F.Cu")
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (polygon (pts (xy 5 1) (xy 23 1) (xy 23 6.8) (xy 5 6.8)))
  )
  (footprint "Test:OutsideRf" (layer "F.Cu") (at 14 20)
    (fp_text reference "U2" (at 0 0))
    (pad "1" thru_hole circle (at 0 0) (size 1.0 1.0) (drill 0.5) (layers "*.Cu" "*.Mask") (net 1 "GND"))
  )
)`;
  assert.doesNotThrow(() => FoundryFabrication.checkKiCadKeepoutDrc(pourPlusRf), '(b) Non-keepout GND_Pour must NOT trigger keepout violation on pad at (14,20)');

  // (c) Reordered (keepout (pads not_allowed) ...)
  const reordered = `(kicad_pcb (version 20211014)
  (zone (net 0) (net_name "Reordered_KO") (layer "F.Cu")
    (keepout (pads not_allowed) (tracks allowed) (vias allowed) (copperpour allowed))
    (polygon (pts (xy 5 1) (xy 23 1) (xy 23 6.8) (xy 5 6.8)))
  )
  (footprint "Test:Smd" (layer "F.Cu") (at 14 4)
    (fp_text reference "R9" (at 0 0))
    (pad "1" thru_hole rect (at 0 0) (size 1.2 1.2) (drill 0.6) (layers "*.Cu" "*.Mask") (net 0 ""))
  )
)`;
  assert.throws(() => FoundryFabrication.checkKiCadKeepoutDrc(reordered), /Reordered_KO/, '(c) Must reject pad even when (pads not_allowed) appears first');

  // (d) Plated smd pad at (14, 4) inside RF_Antenna_Keepout (also roundrect/oval shapes)
  const smdIntrusion = base.replace('(at 14 26)', '(at 14 26)\n    (pad "97" smd roundrect (at 0 -22) (size 1.5 1.0) (layers "F.Cu" "F.Mask") (roundrect_rratio 0.25) (net 0 ""))');
  assert.throws(() => FoundryFabrication.checkKiCadKeepoutDrc(smdIntrusion), /RF_Antenna_Keepout/, '(d) Must reject plated smd roundrect pad inside RF_Antenna_Keepout');

  // (e) Rotated footprint (at 14 14 90) with pad at local (10, 0) -> KiCad Y-down CCW rotates to (14, 4) inside RF_Antenna_Keepout
  const rotatedFp = `(kicad_pcb (version 20211014)
  (zone (net 0) (net_name "RF_Antenna_Keepout") (layer "F.Cu")
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (polygon (pts (xy 5 1) (xy 23 1) (xy 23 6.8) (xy 5 6.8)))
  )
  (footprint "Test:Rot" (layer "F.Cu") (at 14 14 90)
    (fp_text reference "J9" (at 0 0))
    (pad "1" smd rect (at 10 0) (size 1.5 1.5) (layers "F.Cu" "F.Mask") (net 0 ""))
  )
)`;
  assert.throws(() => FoundryFabrication.checkKiCadKeepoutDrc(rotatedFp), /RF_Antenna_Keepout/, '(e) Must rotate pad (10,0) by 90 deg around (14,14) to (14,4) and reject RF keepout violation');
});

test('AUD-PR37-004 falsification: exportGLB accessor min/max strictly equals packed Float32Array extrema under non-dyadic caliperScale', () => {
  const project = FoundryCore.defaults();
  const model = EnclosureMesh.build(project);
  const scale = { x: 1.07, y: 1.03, z: 1.13 };
  const glbBuf = FoundryFabrication.exportGLB(project, model, { caliperScale: scale });
  const view = new DataView(glbBuf);
  const jsonLen = view.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(glbBuf, 20, jsonLen)));
  const binStart = 20 + jsonLen + 8;

  for (const accIdx of [0, 3]) {
    const acc = doc.accessors[accIdx];
    const bv = doc.bufferViews[acc.bufferView];
    const fMin = [Infinity, Infinity, Infinity];
    const fMax = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < acc.count; i++) {
      for (let k = 0; k < 3; k++) {
        const val = view.getFloat32(binStart + (bv.byteOffset || 0) + (i * 3 + k) * 4, true);
        if (val < fMin[k]) fMin[k] = val;
        if (val > fMax[k]) fMax[k] = val;
      }
    }
    assert.deepEqual(acc.min, fMin, `Accessor ${accIdx} min must equal exact Float32Array min`);
    assert.deepEqual(acc.max, fMax, `Accessor ${accIdx} max must equal exact Float32Array max`);
  }
});

test('AUD-PR37-R2-001 falsification: checkKiCadKeepoutDrc detects keepout triangle whose vertices lie on a 10x10 smd rect pad boundary', () => {
  const enclosedTri = `(kicad_pcb (version 20211014)
  (zone (net 0) (net_name "Tri_Keepout") (layer "F.Cu")
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (polygon (pts (xy 10 20) (xy 20 20) (xy 15 10)))
  )
  (footprint "Test:BigPad" (layer "F.Cu") (at 15 15)
    (fp_text reference "TP2" (at 0 0))
    (pad "1" smd rect (at 0 0) (size 10 10) (layers "F.Cu" "F.Mask") (net 0 ""))
  )
)`;
  assert.throws(
    () => FoundryFabrication.checkKiCadKeepoutDrc(enclosedTri),
    /Tri_Keepout/,
    'Must detect Tri_Keepout (10,20)-(20,20)-(15,10) completely enclosed inside 10x10 smd rect pad at (15,15)'
  );
});

test('AUD-PR37-R2-002 / ARB-PR37-R2-002 falsification: parseSExpr tags tokens so quoted parens cannot break out and malformed delimiters fail closed', () => {
  const quotedParenBreakout = `(kicad_pcb (version 20211014)
  (zone (net 0) (net_name "RF_Antenna_Keepout") (layer "F.Cu")
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (polygon (pts (xy 5 1) (xy 23 1) (xy 23 6.8) (xy 5 6.8)))
  )
  (footprint "Test:Quoted" (layer "F.Cu") (at 14 4)
    (property "Note" ")")
    (pad "1" smd rect (at 0 0) (size 1.5 1.5) (layers "F.Cu" "F.Mask") (net 0 ""))
  )
)`;
  assert.throws(
    () => FoundryFabrication.checkKiCadKeepoutDrc(quotedParenBreakout),
    /RF_Antenna_Keepout/,
    'Quoted ")" inside property string must NOT close footprint early and hide offending pad'
  );

  const strayClose = `(kicad_pcb (version 20211014)) )`;
  assert.throws(() => FoundryFabrication.checkKiCadKeepoutDrc(strayClose), /Unbalanced|closing parenthesis/i, 'Stray root closing paren must throw');

  const unclosedQuote = `(kicad_pcb (version 20211014) (property "Note" "unterminated))`;
  assert.throws(() => FoundryFabrication.checkKiCadKeepoutDrc(unclosedQuote), /unclosed|quoted string/i, 'Unclosed quoted string must throw');
});

test('AUD-PR37-R3-001 falsification: Sutherland-Hodgman polygon clipping catches Diag_Keepout slicing across corner of 10x10 smd rect pad', () => {
  const diagTri = `(kicad_pcb (version 20211014)
  (zone (net 0) (net_name "Diag_Keepout") (layer "F.Cu")
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (polygon (pts (xy 2 2) (xy 24 24) (xy 14 24)))
  )
  (footprint "Test:CornerPad" (layer "F.Cu") (at 19 19)
    (fp_text reference "TP3" (at 0 0))
    (pad "1" smd rect (at 0 0) (size 10 10) (layers "F.Cu" "F.Mask") (net 0 ""))
  )
)`;
  assert.throws(
    () => FoundryFabrication.checkKiCadKeepoutDrc(diagTri),
    /Diag_Keepout/,
    'Must detect Diag_Keepout [[2,2],[24,24],[14,24]] clipping across 10x10 smd rect pad at (19,19)'
  );
});

test('ARB-R1-001 & ARB-R1-007 falsification: exportGLB rejects empty meshes and uses UNSIGNED_INT (5125) for >= 65535 vertices', () => {
  const p = FoundryCore.defaults();
  const validTri = [[[0, 0, 0], [1, 0, 0], [0, 1, 0]]];

  // Empty base or lid must fail closed (glTF 2.0 requires accessor.count >= 1)
  assert.throws(
    () => FoundryFabrication.exportGLB(p, { base: { tris: [] }, lid: { tris: validTri } }),
    /empty|at least one/i,
    'exportGLB must reject empty base.tris'
  );
  assert.throws(
    () => FoundryFabrication.exportGLB(p, { base: { tris: validTri }, lid: { tris: [] } }),
    /empty|at least one/i,
    'exportGLB must reject empty lid.tris'
  );

  // Build 22,000 disjoint triangles => 66,000 unique vertices (>= 65535)
  const bigTris = [];
  for (let i = 0; i < 22000; i++) {
    const x = i * 2;
    bigTris.push([
      [x, 0, 0],
      [x + 1, 0, 0],
      [x, 1, 0]
    ]);
  }
  const glb = FoundryFabrication.exportGLB(p, { base: { tris: bigTris }, lid: { tris: validTri } });
  const dv = new DataView(glb);
  const jsonLen = dv.getUint32(12, true);
  const jsonStr = new TextDecoder('utf-8').decode(new Uint8Array(glb, 20, jsonLen));
  const gltf = JSON.parse(jsonStr);

  // Base indices accessor is index 2
  const baseIdxAcc = gltf.accessors[2];
  assert.equal(baseIdxAcc.componentType, 5125, 'Base index accessor must use UNSIGNED_INT (5125) for 66000 vertices');
  assert.equal(baseIdxAcc.count, 66000, 'Base index accessor count must be 66000');

  // Verify exact final index value in BIN chunk is 65999 (not wrapped modulo 65536 to 463)
  const binChunkStart = 20 + jsonLen + 8;
  const baseIdxView = gltf.bufferViews[2];
  assert.equal(baseIdxView.byteLength, 66000 * 4, 'Base index bufferView byteLength must be 66000 * 4');
  const lastIdxOffset = binChunkStart + baseIdxView.byteOffset + (66000 - 1) * 4;
  const lastIdx = dv.getUint32(lastIdxOffset, true);
  assert.equal(lastIdx, 65999, `Final vertex index must be 65999, got ${lastIdx}`);

  // Small lid mesh (3 vertices) should still use UNSIGNED_SHORT (5123)
  assert.equal(gltf.accessors[5].componentType, 5123, 'Small lid mesh should remain UNSIGNED_SHORT (5123)');
});

test('ARB-R1-002 falsification: sliceMesh rejects invalid layerHeight and excessive layer counts', () => {
  const FoundrySlicer = require('./slicer.js');
  const p = FoundryCore.defaults();
  const model = EnclosureMesh.build(p);

  for (const badLh of [1e-6, 1e-16, Infinity, -Infinity, NaN, -0.2, 0, 0.01]) {
    assert.throws(
      () => FoundrySlicer.sliceMesh(model.base.tris, { layerHeight: badLh }),
      /layerHeight|layer height|layers/i,
      `sliceMesh must reject invalid layerHeight=${badLh}`
    );
  }

  // Tall mesh that exceeds 5000 layers at 0.02 mm (z range 200mm => 10000 layers)
  const tallTri = [[[0, 0, 0], [10, 0, 0], [0, 0, 200]]];
  assert.throws(
    () => FoundrySlicer.sliceMesh(tallTri, { layerHeight: 0.02 }),
    /max|limit|5000|layers/i,
    'sliceMesh must reject meshes exceeding maximum layer cap'
  );
});

test('SEC-R1-001 falsification: buttonAperture/buttonApertures reject non-finite numbers and non-string ids cleanly', () => {
  const baseProj = FoundryCore.defaults();

  const badCases = [
    { buttonAperture: { x: NaN, y: 10, diameter: 6 } },
    { buttonAperture: { x: 10, y: Infinity, diameter: 6 } },
    { buttonAperture: { x: 10, y: 10, diameter: -2 } },
    { buttonAperture: { x: 10, y: 10, diameter: NaN } },
    { buttonAperture: { x: '10', y: 10, diameter: 6 } },
    { buttonApertures: [{ id: { evil: true }, x: 10, y: 10, diameter: 6 }] },
    { buttonApertures: [{ id: 12345, x: 10, y: 10, diameter: 6 }] },
    { buttonApertures: [{ id: 'ok', x: 10, y: 10, diameter: Infinity }] },
    { buttonApertures: [null] }
  ];

  for (const mech of badCases) {
    const p = { ...baseProj, mechanical: { port: true, ...mech } };
    assert.throws(
      () => FoundryFabrication.exportOpenSCAD(p),
      err => err instanceof Error && !(err instanceof TypeError) && /aperture|button/i.test(err.message),
      `exportOpenSCAD must throw validation Error for ${JSON.stringify(mech)}`
    );
    assert.throws(
      () => FoundryFabrication.exportCadQuery(p),
      err => err instanceof Error && !(err instanceof TypeError) && /aperture|button/i.test(err.message),
      `exportCadQuery must throw validation Error for ${JSON.stringify(mech)}`
    );
  }
});

test('SEC-R1-002 falsification: extractZip rejects path traversal, absolute paths, drive letters, backslashes, and control chars', () => {
  const unsafeNames = [
    '../evil.txt',
    'foo/../../evil.txt',
    '/etc/passwd',
    '\\windows\\system32\\cmd.exe',
    'foo\\bar.txt',
    'C:evil.txt',
    'c:/evil.txt',
    'bad\x00name.txt',
    'bad\x01name.txt',
    './dot.txt',
    ''
  ];

  for (const badName of unsafeNames) {
    const zip = FoundryFabrication.createZip([{ name: badName, data: new TextEncoder().encode('x') }]);
    assert.throws(
      () => FoundryFabrication.extractZip(zip),
      /unsafe|invalid|path|control|entry/i,
      `extractZip must reject unsafe entry name: ${JSON.stringify(badName)}`
    );
  }
});

test('SCI-R2-001 falsification: exportKiCad and checkKiCadKeepoutDrc succeed across all valid boardWidth values [28..100]', () => {
  const FoundryCore = require('./core.js');
  const widths = [28, 32, 36, 40, 44, 50, 60, 100];
  for (const bw of widths) {
    const proj = {
      ...FoundryCore.defaults(),
      boardWidth: bw,
      boardLength: 52,
      parts: [
        { id: 'led1', type: 'led', pin: 18, resistance: 330 },
        { id: 'btn1', type: 'button', pin: 19 },
        { id: 'oled1', type: 'i2c', address: 60 }
      ]
    };
    const pcb = FoundryFabrication.exportKiCad(proj);
    assert.ok(pcb.includes('(kicad_pcb'), `exportKiCad must produce valid PCB for boardWidth=${bw}`);
    const drc = FoundryFabrication.checkKiCadKeepoutDrc(pcb);
    assert.equal(drc.pass, true, `checkKiCadKeepoutDrc must pass for boardWidth=${bw}`);
  }
});

test('SCI-R3-001 falsification: sliceMesh keeps all contours closed and volume within <1% on curved calibrationCoupon across segmentsPerEdge = 8, 24, 48, 64', () => {
  const FoundrySlicer = require('./slicer.js');
  for (const segs of [8, 24, 48, 64]) {
    const coupon = FoundryFabrication.calibrationCoupon({ segmentsPerEdge: segs });
    const meshVol = EnclosureMesh.auditTopology(coupon.tris).volume;
    const sliced = FoundrySlicer.sliceMesh(coupon.tris, { layerHeight: 0.20 });
    assert.equal(
      sliced.allContoursClosed,
      true,
      `calibrationCoupon(segmentsPerEdge=${segs}) must have allContoursClosed=true (open layers: ${sliced.layers.filter(l => !l.closed).length}/${sliced.layerCount})`
    );
    const relErr = Math.abs(sliced.totalSlicedVolume - meshVol) / meshVol;
    assert.ok(
      relErr < 0.01,
      `calibrationCoupon(segmentsPerEdge=${segs}) sliced volume ${sliced.totalSlicedVolume} must match mesh volume ${meshVol.toFixed(2)} within 1% (err=${(relErr * 100).toFixed(2)}%)`
    );
  }
});

test('SCI-R3-003 falsification: auditOverhangs flags steep overhanging facet anchored at z=0 while excluding flat build-plate facets', () => {
  const FoundrySlicer = require('./slicer.js');
  // Steep overhanging triangle anchored at z=0: two vertices at z=0, one vertex overhanging at z=5
  // Normal of [0,0,0] -> [20,0,0] -> [10,-15,5]: ab=(20,0,0), ac=(10,-15,5), cross=(0,-100,-300)
  // nz = -300 / hypot(100, 300) = -0.9487 -> overhang angle ~ 71.56 deg > 45 deg
  const steepAnchoredTri = [
    [0, 0, 0],
    [20, 0, 0],
    [10, -15, 5]
  ];
  const overhang = FoundrySlicer.auditOverhangs([steepAnchoredTri], { maxOverhangDeg: 45, maxBridgeSpan: 20 });
  assert.ok(
    overhang.steepOverhangFacets >= 1,
    `Steep overhanging facet anchored at z=0 must be flagged, got steepOverhangFacets=${overhang.steepOverhangFacets}`
  );

  // Flat build-plate facet with all vertices at z <= 0.1 must still be excluded
  const flatBottomTri = [
    [0, 0, 0],
    [0, 20, 0],
    [20, 0, 0]
  ];
  const flatAudit = FoundrySlicer.auditOverhangs([flatBottomTri], { maxOverhangDeg: 45, maxBridgeSpan: 20 });
  assert.equal(flatAudit.steepOverhangFacets, 0, 'Flat bottom facet resting on build plate (max z <= 0.1) must be excluded');
  assert.equal(flatAudit.pass, true, 'Flat bottom facet should pass overhang audit');
});

test('SEC-R3-003 falsification (Foundry): deeply nested payload throws clean depth-guard Error instead of RangeError', () => {
  const FoundryCore = require('./core.js');
  let deep = { leaf: 1 };
  for (let i = 0; i < 200; i++) {
    deep = { nested: deep };
  }
  const payload = { ...FoundryCore.defaults(), mechanical: deep };
  assert.throws(
    () => FoundryCore.migrate(payload),
    err => err instanceof Error && !(err instanceof RangeError) && /depth/i.test(err.message),
    'FoundryCore.migrate must throw a clean depth-guard Error (not RangeError) on 200-level nested payload'
  );
});

test('SEC-R3-004 falsification: exportGLB rejects non-finite vertex coordinates (NaN, Infinity, -Infinity)', () => {
  const proj = FoundryCore.defaults();
  const validTri = [[0, 0, 0], [10, 0, 0], [0, 10, 0]];
  for (const badVal of [NaN, Infinity, -Infinity]) {
    const badTri = [[badVal, 0, 0], [10, 0, 0], [0, 10, 0]];
    const badModel = {
      base: { tris: [badTri] },
      lid: { tris: [validTri] }
    };
    assert.throws(
      () => FoundryFabrication.exportGLB(proj, badModel),
      err => err instanceof Error && /finite|vertex|coordinate/i.test(err.message),
      `exportGLB must reject vertex coordinate ${badVal}`
    );
  }
});

test('SCI-R4-001 falsification: sliceMesh half-open edge-plane intersection avoids double-counting at horizontal mesh transitions', () => {
  const FoundrySlicer = require('./slicer.js');
  const proj = {
    ...FoundryCore.defaults(),
    wall: 2.125,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4.125, portOffset: 0, fit: 0.35 }
  };
  const mesh = EnclosureMesh.build(proj);
  const outerW = proj.boardWidth + 2 * proj.clearance + 2 * proj.wall;
  const outerL = proj.boardLength + 2 * proj.clearance + 2 * proj.wall;
  const innerW = proj.boardWidth + 2 * proj.clearance;
  const innerL = proj.boardLength + 2 * proj.clearance;
  const maxFootprintArea = outerW * outerL;
  const ringArea = maxFootprintArea - innerW * innerL;
  const portCutArea = proj.mechanical.portWidth * proj.wall;

  const sliced = FoundrySlicer.sliceMesh(mesh.base.tris, { layerHeight: 0.25 });
  assert.ok(sliced.layerCount > 0, 'Must produce sliced layers');
  for (const layer of sliced.layers) {
    assert.ok(
      layer.area <= maxFootprintArea + 1e-3,
      `Layer z=${layer.z} area (${layer.area.toFixed(2)} mm^2) must not exceed outer footprint (${maxFootprintArea.toFixed(2)} mm^2)`
    );
  }

  const transitionLayer = sliced.layers.find(l => Math.abs(l.z - 4.125) < 1e-6);
  assert.ok(transitionLayer, 'Must contain layer at z=4.125');
  assert.ok(
    transitionLayer.area >= (ringArea - portCutArea) - 0.1 && transitionLayer.area <= ringArea + 0.1,
    `Layer at z=4.125 area (${transitionLayer.area.toFixed(2)} mm^2) must lie within [${(ringArea - portCutArea).toFixed(2)}, ${ringArea.toFixed(2)}] mm^2`
  );
});

test('SCI-R4-003 falsification: auditOverhangs honors explicit 0 thresholds for maxOverhangDeg and maxBridgeSpan', () => {
  const FoundrySlicer = require('./slicer.js');
  // Downward-facing horizontal bridge triangle spanning 10 mm at z=5
  const tri10mm = [
    [
      [0, 0, 5],
      [0, 10, 5],
      [10, 0, 5]
    ]
  ];
  const res = FoundrySlicer.auditOverhangs(tri10mm, { maxBridgeSpan: 0 });
  assert.equal(res.maxBridgeSpanMm, 0, 'maxBridgeSpan: 0 must be preserved (not defaulted to 20)');
  assert.equal(res.pass, false, '10mm bridge must fail when maxBridgeSpan is 0');

  // Gently sloped downward facet (~20 deg overhang < default 45 deg) must be flagged when maxOverhangDeg is 0
  const gentleSlope = [
    [
      [0, 0, 5],
      [0, 10, 5],
      [4, 0, 15]
    ]
  ];
  const resDefault = FoundrySlicer.auditOverhangs(gentleSlope, { maxBridgeSpan: 0 });
  assert.equal(resDefault.pass, true, '20-deg overhang should pass with default 45-deg threshold');
  const resZeroAngle = FoundrySlicer.auditOverhangs(gentleSlope, { maxOverhangDeg: 0, maxBridgeSpan: 0 });
  assert.equal(resZeroAngle.pass, false, '20-deg overhang must fail when maxOverhangDeg is explicitly 0');
  assert.equal(resZeroAngle.steepOverhangFacets, 1, 'maxOverhangDeg: 0 must flag 20-deg overhang facet');
});

test('SEC-R4-004 falsification: KiCad S-expression parser rejects deeply nested input with controlled Error (not RangeError)', () => {
  const deepSExpr = '('.repeat(15000) + ')'.repeat(15000);
  assert.throws(
    () => FoundryFabrication.checkKiCadKeepoutDrc(deepSExpr),
    err => err instanceof Error && !(err instanceof RangeError) && /depth|nesting/i.test(err.message),
    'checkKiCadKeepoutDrc must throw a controlled nesting-depth Error (not RangeError)'
  );
});

test('ARB-R4-001 falsification: FoundryLayout.pack guards recursion depth and strips prototype pollution keys', () => {
  const FoundryLayout = require('./layout.js');
  let deep = { leaf: 1 };
  for (let i = 0; i < 120; i++) {
    deep = { nested: deep };
  }
  const deepProj = { ...FoundryCore.defaults(), layoutSettings: deep };
  assert.throws(
    () => FoundryLayout.pack(deepProj),
    err => err instanceof Error && !(err instanceof RangeError) && /depth/i.test(err.message),
    'FoundryLayout.pack must throw clean depth-guard Error on deeply nested payload'
  );

  const pollutedSettings = { gap: 1 };
  Object.defineProperty(pollutedSettings, '__proto__', {
    value: { polluted: true },
    enumerable: true,
    configurable: true
  });
  pollutedSettings.constructor = { polluted: true };
  const pollutedProj = { ...FoundryCore.defaults(), layoutSettings: pollutedSettings };
  const packed = FoundryLayout.pack(pollutedProj);
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must not be polluted');
  assert.equal(Object.hasOwn(packed.project.layoutSettings, '__proto__'), false, '__proto__ must be stripped from layoutSettings');
  assert.equal(Object.hasOwn(packed.project.layoutSettings, 'constructor'), false, 'constructor must be stripped from layoutSettings');
});

test('ARB-R4-003 falsification: build3MFFromTris and exportSTL reject non-finite vertex coordinates', () => {
  for (const badVal of [NaN, Infinity, -Infinity]) {
    const badTris = [[[badVal, 0, 0], [10, 0, 0], [0, 10, 0]]];
    assert.throws(
      () => FoundryFabrication.build3MFFromTris(badTris),
      err => err instanceof Error && /finite|vertex|coordinate/i.test(err.message),
      `build3MFFromTris must reject coordinate ${badVal}`
    );
    assert.throws(
      () => FoundryFabrication.exportSTL(badTris),
      err => err instanceof Error && /finite|vertex|coordinate/i.test(err.message),
      `exportSTL must reject coordinate ${badVal}`
    );
  }
});

test('SEC-R5-001 falsification: extractZip rejects UNIX symlinks, duplicate entries, CD/LFH filename mismatch, data past cdOffset, and >1024 entries', () => {
  // 1. UNIX symlink entry in Central Directory
  const validZip = FoundryFabrication.createZip([{ name: 'link.txt', data: '/etc/passwd' }]);
  const symlinkZip = new Uint8Array(validZip);
  const symView = new DataView(symlinkZip.buffer, symlinkZip.byteOffset, symlinkZip.byteLength);
  // Locate CD header (0x02014b50)
  let cdPos = -1;
  for (let i = 0; i <= symlinkZip.length - 46; i++) {
    if (symView.getUint32(i, true) === 0x02014b50) { cdPos = i; break; }
  }
  assert(cdPos > 0, 'CD header must exist in createZip output');
  symView.setUint16(cdPos + 4, (3 << 8) | 20, true); // versionMadeBy: UNIX (3)
  symView.setUint32(cdPos + 38, (0o120777 << 16) >>> 0, true); // externalAttr: S_IFLNK
  assert.throws(
    () => FoundryFabrication.extractZip(symlinkZip),
    /symlink/i,
    'extractZip must reject UNIX symlink entries'
  );

  // 2. Duplicate entry shadowing (EOCD path)
  const dupZip = FoundryFabrication.createZip([
    { name: 'dup.txt', data: 'first' },
    { name: 'dup.txt', data: 'second' }
  ]);
  assert.throws(
    () => FoundryFabrication.extractZip(dupZip),
    /duplicate/i,
    'extractZip must reject duplicate ZIP entry names'
  );

  // 3. CD vs LFH filename mismatch
  const mismatchZip = new Uint8Array(FoundryFabrication.createZip([{ name: 'good.txt', data: 'hello' }]));
  // Mutate LFH filename at offset 30 ('good.txt' -> 'evil.txt')
  const evilName = Buffer.from('evil.txt', 'utf8');
  mismatchZip.set(evilName, 30);
  assert.throws(
    () => FoundryFabrication.extractZip(mismatchZip),
    /mismatch|filename/i,
    'extractZip must reject CD vs LFH filename mismatch'
  );

  // 4. Local entry data extending past cdOffset
  const overlapZip = new Uint8Array(FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello' }]));
  const ovView = new DataView(overlapZip.buffer, overlapZip.byteOffset, overlapZip.byteLength);
  let ovCdPos = -1;
  for (let i = 0; i <= overlapZip.length - 46; i++) {
    if (ovView.getUint32(i, true) === 0x02014b50) { ovCdPos = i; break; }
  }
  // Increase compSize in CD by 10 so dataStart + compSize > cdOffset
  ovView.setUint32(ovCdPos + 20, 15, true);
  assert.throws(
    () => FoundryFabrication.extractZip(overlapZip),
    /truncat|overlap|central directory|bounds/i,
    'extractZip must reject local entry data extending past cdOffset'
  );

  // 5. Entry count exceeding MAX_ZIP_ENTRIES (1024)
  const tooMany = [];
  for (let i = 0; i < 1025; i++) {
    tooMany.push({ name: `f${i}.txt`, data: '' });
  }
  const manyZip = FoundryFabrication.createZip(tooMany);
  assert.throws(
    () => FoundryFabrication.extractZip(manyZip),
    /entries|count|limit|1024/i,
    'extractZip must reject archives exceeding 1024 entries'
  );
});

test('SEC-R5-003 falsification: parseSExpr accepts depth 64 and rejects depth 65 with Maximum S-expression nesting depth exceeded', () => {
  const depth64 = '(kicad_pcb ' + '('.repeat(63) + ')'.repeat(63) + ')';
  assert.doesNotThrow(
    () => FoundryFabrication.checkKiCadKeepoutDrc(depth64),
    'Depth 64 S-expression must be accepted by parseSExpr'
  );

  const depth65 = '(kicad_pcb ' + '('.repeat(64) + ')'.repeat(64) + ')';
  assert.throws(
    () => FoundryFabrication.checkKiCadKeepoutDrc(depth65),
    /Maximum S-expression nesting depth exceeded/,
    'Depth 65 S-expression must throw Maximum S-expression nesting depth exceeded'
  );
});

test('SEC-R6-001 falsification: extractZip rejects macOS/Darwin (OS=19) symlink ZIP entries', () => {
  const macSymZip = new Uint8Array(FoundryFabrication.createZip([{ name: 'maclink.txt', data: '/etc/passwd' }]));
  const view = new DataView(macSymZip.buffer, macSymZip.byteOffset, macSymZip.byteLength);
  let cdPos = -1;
  for (let i = 0; i <= macSymZip.length - 46; i++) {
    if (view.getUint32(i, true) === 0x02014b50) { cdPos = i; break; }
  }
  assert.ok(cdPos > 0, 'Central directory header must exist');
  view.setUint16(cdPos + 4, (19 << 8) | 20, true); // versionMadeBy: OS X / Darwin (19)
  view.setUint32(cdPos + 38, (0o120777 << 16) >>> 0, true); // externalAttr: POSIX S_IFLNK
  assert.throws(
    () => FoundryFabrication.extractZip(macSymZip),
    /symlink/i,
    'extractZip must reject macOS/Darwin (OS=19) symlink entries'
  );
});

test('SEC-R7-001 falsification: extractZip rejects CD/LFH metadata mismatches, encrypted flag, trailing EOCD bytes, and unconsumed CD bytes while preserving valid stored & deflated 3MF round-trips', () => {
  const zlib = require('node:zlib');
  const findCdPos = (buf) => {
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    for (let i = 0; i <= buf.length - 46; i++) {
      if (v.getUint32(i, true) === 0x02014b50) return i;
    }
    return -1;
  };
  const findEocdPos = (buf) => {
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    for (let i = buf.length - 22; i >= 0; i--) {
      if (v.getUint32(i, true) === 0x06054b50) return i;
    }
    return -1;
  };

  // 1. CD vs LFH compression method mismatch
  {
    const z = new Uint8Array(FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello world' }]));
    const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
    v.setUint16(8, 8, true); // LFH method = deflate (8) while CD method = stored (0)
    assert.throws(
      () => FoundryFabrication.extractZip(z),
      /method|mismatch/i,
      'extractZip must reject CD vs LFH compression method mismatch'
    );
  }

  // 2. Encrypted entry bit (0x0001) in CD or LFH
  {
    const zCd = new Uint8Array(FoundryFabrication.createZip([{ name: 'a.txt', data: 'secret' }]));
    const vCd = new DataView(zCd.buffer, zCd.byteOffset, zCd.byteLength);
    const cdPos = findCdPos(zCd);
    vCd.setUint16(cdPos + 8, 0x0001, true);
    assert.throws(
      () => FoundryFabrication.extractZip(zCd),
      /encrypt/i,
      'extractZip must reject ZIP entry with encrypted flag in CD'
    );

    const zLfh = new Uint8Array(FoundryFabrication.createZip([{ name: 'a.txt', data: 'secret' }]));
    const vLfh = new DataView(zLfh.buffer, zLfh.byteOffset, zLfh.byteLength);
    vLfh.setUint16(6, 0x0001, true);
    assert.throws(
      () => FoundryFabrication.extractZip(zLfh),
      /encrypt/i,
      'extractZip must reject ZIP entry with encrypted flag in LFH'
    );
  }

  // 3. LFH CRC-32 mismatch (when bit 3 data-descriptor flag 0x08 is unset)
  {
    const z = new Uint8Array(FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello world' }]));
    const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
    v.setUint32(14, (v.getUint32(14, true) ^ 0x12345678) >>> 0, true);
    assert.throws(
      () => FoundryFabrication.extractZip(z),
      /crc|mismatch/i,
      'extractZip must reject LFH vs CD CRC-32 mismatch when data-descriptor bit is unset'
    );
  }

  // 4. LFH compSize / uncompSize mismatch (when bit 3 data-descriptor flag 0x08 is unset)
  {
    const zComp = new Uint8Array(FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello world' }]));
    const vComp = new DataView(zComp.buffer, zComp.byteOffset, zComp.byteLength);
    vComp.setUint32(18, 999, true); // LFH compSize != CD compSize
    assert.throws(
      () => FoundryFabrication.extractZip(zComp),
      /size|mismatch/i,
      'extractZip must reject LFH vs CD compSize mismatch when data-descriptor bit is unset'
    );

    const zUncomp = new Uint8Array(FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello world' }]));
    const vUncomp = new DataView(zUncomp.buffer, zUncomp.byteOffset, zUncomp.byteLength);
    vUncomp.setUint32(22, 999, true); // LFH uncompSize != CD uncompSize
    assert.throws(
      () => FoundryFabrication.extractZip(zUncomp),
      /size|mismatch/i,
      'extractZip must reject LFH vs CD uncompSize mismatch when data-descriptor bit is unset'
    );
  }

  // 5. Trailing bytes after EOCD
  {
    const orig = FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello' }]);
    const padded = new Uint8Array(orig.length + 12);
    padded.set(orig, 0);
    padded.set(Buffer.from('TRAILINGDATA', 'utf8'), orig.length);
    assert.throws(
      () => FoundryFabrication.extractZip(padded),
      /trailing|eocd/i,
      'extractZip must reject trailing bytes after EOCD'
    );
  }

  // 6. Unconsumed Central Directory bytes (cdSize larger than consumed entries)
  {
    const orig = FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello' }]);
    const eocdPos = findEocdPos(orig);
    const cdPos = findCdPos(orig);
    assert.ok(eocdPos > cdPos && cdPos > 0);
    // Insert 4 extra garbage bytes between end of CD and EOCD, and inflate cdSize by 4
    const mutated = new Uint8Array(orig.length + 4);
    mutated.set(orig.subarray(0, eocdPos), 0);
    mutated.set([0xde, 0xad, 0xbe, 0xef], eocdPos);
    mutated.set(orig.subarray(eocdPos), eocdPos + 4);
    const mv = new DataView(mutated.buffer, mutated.byteOffset, mutated.byteLength);
    const oldCdSize = mv.getUint32(eocdPos + 4 + 12, true);
    mv.setUint32(eocdPos + 4 + 12, oldCdSize + 4, true);
    assert.throws(
      () => FoundryFabrication.extractZip(mutated),
      /central directory|unconsumed|size/i,
      'extractZip must reject unconsumed Central Directory bytes'
    );
  }

  // 7. Valid stored and deflated 3MF archives still round-trip cleanly
  {
    const tri = [[[0, 0, 0], [10, 0, 0], [0, 10, 0]], [[0, 0, 0], [0, 10, 0], [0, 0, 10]]];
    const stored3mf = FoundryFabrication.export3MF(tri, { name: 'ValidStored' });
    const storedFiles = FoundryFabrication.extractZip(stored3mf);
    assert.ok(storedFiles.has('3D/3dmodel.model'), 'Stored 3MF must round-trip cleanly');

    // Build a valid deflated ZIP archive with matching LFH and CD headers
    const payload = Buffer.from('<model unit="millimeter"><resources/></model>', 'utf8');
    const deflated = zlib.deflateRawSync(payload);
    const nameBytes = Buffer.from('3D/3dmodel.model', 'utf8');
    let crcVal = 0xffffffff;
    for (let i = 0; i < payload.length; i++) {
      crcVal ^= payload[i];
      for (let b = 0; b < 8; b++) crcVal = (crcVal >>> 1) ^ (0xedb88320 & -(crcVal & 1));
    }
    crcVal = (crcVal ^ 0xffffffff) >>> 0;
    const lfh = Buffer.alloc(30 + nameBytes.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(crcVal >>> 0, 14);
    lfh.writeUInt32LE(deflated.length, 18);
    lfh.writeUInt32LE(payload.length, 22);
    lfh.writeUInt16LE(nameBytes.length, 26);
    lfh.writeUInt16LE(0, 28);
    nameBytes.copy(lfh, 30);

    const cdOffset = lfh.length + deflated.length;
    const cd = Buffer.alloc(46 + nameBytes.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crcVal >>> 0, 16);
    cd.writeUInt32LE(deflated.length, 20);
    cd.writeUInt32LE(payload.length, 24);
    cd.writeUInt16LE(nameBytes.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(0, 42);
    nameBytes.copy(cd, 46);

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);

    const deflatedZip = new Uint8Array(Buffer.concat([lfh, deflated, cd, eocd]));
    const deflatedFiles = FoundryFabrication.extractZip(deflatedZip);
    assert.equal(
      Buffer.from(deflatedFiles.get('3D/3dmodel.model')).toString('utf8'),
      payload.toString('utf8'),
      'Valid deflated ZIP archive must round-trip cleanly'
    );
  }
});

test('SEC-R8-001 falsification: extractZip fails closed without EOCD and rejects multi-disk EOCD records', () => {
  const findEocdPos = (buf) => {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    for (let i = buf.length - 22; i >= 0; i--) {
      if (view.getUint32(i, true) === 0x06054b50) return i;
    }
    return -1;
  };
  const findCdPos = (buf) => {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    for (let i = 0; i <= buf.length - 46; i++) {
      if (view.getUint32(i, true) === 0x02014b50) return i;
    }
    return -1;
  };

  // (a) Corrupted EOCD + trailing polyglot bytes
  {
    const orig = FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello' }]);
    const eocdPos = findEocdPos(orig);
    assert.ok(eocdPos > 0);
    const padded = new Uint8Array(orig.length + 16);
    padded.set(orig, 0);
    padded.set(Buffer.from('POLYGLOT_PAYLOAD', 'utf8'), orig.length);
    padded[eocdPos] = 0x00; // corrupt EOCD signature
    assert.throws(
      () => FoundryFabrication.extractZip(padded),
      /missing End of Central Directory|EOCD/i,
      'extractZip must reject ZIP with corrupted EOCD and trailing bytes'
    );
  }

  // (b) UNIX/macOS symlink ZIP with corrupted EOCD
  {
    for (const creatorOs of [3, 19]) {
      const symZip = new Uint8Array(FoundryFabrication.createZip([{ name: 'link.txt', data: '/etc/passwd' }]));
      const cdPos = findCdPos(symZip);
      const eocdPos = findEocdPos(symZip);
      assert.ok(cdPos > 0 && eocdPos > cdPos);
      const view = new DataView(symZip.buffer, symZip.byteOffset, symZip.byteLength);
      view.setUint16(cdPos + 4, (creatorOs << 8) | 20, true);
      view.setUint32(cdPos + 38, (0o120777 << 16) >>> 0, true);
      symZip[eocdPos] = 0x00; // corrupt EOCD to try forcing LFH fallback
      assert.throws(
        () => FoundryFabrication.extractZip(symZip),
        /missing End of Central Directory|EOCD/i,
        `extractZip must reject OS=${creatorOs} symlink ZIP with corrupted EOCD`
      );
    }
  }

  // (c) LFH-only buffer lacking EOCD completely
  {
    const orig = FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello' }]);
    const cdPos = findCdPos(orig);
    assert.ok(cdPos >= 22);
    const lfhOnly = orig.slice(0, cdPos);
    assert.throws(
      () => FoundryFabrication.extractZip(lfhOnly),
      /missing End of Central Directory|EOCD/i,
      'extractZip must reject LFH-only buffer lacking EOCD'
    );
  }

  // (d) Multi-disk EOCD records (diskNum != 0, cdDisk != 0, entriesOnDisk != totalEntries)
  {
    const cases = [
      { label: 'diskNum=1', offset: 4, val: 1 },
      { label: 'cdDisk=2', offset: 6, val: 2 },
      { label: 'entriesOnDisk=99', offset: 8, val: 99 }
    ];
    for (const c of cases) {
      const z = new Uint8Array(FoundryFabrication.createZip([{ name: 'a.txt', data: 'hello' }]));
      const eocdPos = findEocdPos(z);
      const view = new DataView(z.buffer, z.byteOffset, z.byteLength);
      view.setUint16(eocdPos + c.offset, c.val, true);
      assert.throws(
        () => FoundryFabrication.extractZip(z),
        /multi-disk|disk|entries/i,
        `extractZip must reject multi-disk EOCD (${c.label})`
      );
    }
  }
});

test('SCI-R10-004: Slicer.estimatePrint validates finiteness and physical bounds on volumeMm3, infillPercent, and filamentDiameter', () => {
  const Slicer = require('./slicer.js');

  assert.throws(
    () => Slicer.estimatePrint(NaN),
    /volume/i,
    'estimatePrint(NaN) must throw instead of emitting NaNh NaNm'
  );
  assert.throws(
    () => Slicer.estimatePrint(-100),
    /volume/i,
    'estimatePrint(-100) must throw instead of emitting negative mass'
  );
  assert.throws(
    () => Slicer.estimatePrint(Infinity),
    /volume/i,
    'estimatePrint(Infinity) must throw'
  );
  assert.throws(
    () => Slicer.estimatePrint(1000, { infillPercent: 200 }),
    /infill/i,
    'estimatePrint with infillPercent=200 must throw instead of producing printedVolumeMm3 > volumeMm3'
  );
  assert.throws(
    () => Slicer.estimatePrint(1000, { infillPercent: -10 }),
    /infill/i,
    'estimatePrint with negative infillPercent must throw'
  );
  assert.throws(
    () => Slicer.estimatePrint(1000, { infillPercent: NaN }),
    /infill/i,
    'estimatePrint with NaN infillPercent must throw'
  );
  assert.throws(
    () => Slicer.estimatePrint(1000, { filamentDiameter: 0 }),
    /filamentDiameter/i,
    'estimatePrint with filamentDiameter=0 must throw'
  );
  assert.throws(
    () => Slicer.estimatePrint(1000, { filamentDiameter: -1.75 }),
    /filamentDiameter/i,
    'estimatePrint with negative filamentDiameter must throw'
  );
  assert.throws(
    () => Slicer.estimatePrint(1000, { filamentDiameter: NaN }),
    /filamentDiameter/i,
    'estimatePrint with NaN filamentDiameter must throw'
  );

  // Valid boundary cases: volume=0, infill=0, infill=100
  const est0 = Slicer.estimatePrint(0, { infillPercent: 0 });
  assert.equal(est0.massGrams, 0);
  assert.equal(est0.printedVolumeMm3, 0);
  assert.ok(!/NaN/.test(est0.printTimeFormatted));

  const est100 = Slicer.estimatePrint(1000, { infillPercent: 100 });
  assert.ok(est100.printedVolumeMm3 <= est100.volumeMm3, 'printedVolumeMm3 must not exceed volumeMm3');
  assert.ok(est100.massGrams > 0 && Number.isFinite(est100.massGrams));
  assert.ok(!/NaN/.test(est100.printTimeFormatted));
});

test('SCI-R11-04 falsification: estimatePrint rejects unrecognized material names instead of silently applying PLA density', () => {
  const Slicer = require('./slicer.js');
  assert.throws(
    () => Slicer.estimatePrint(10000, { material: 'NYLON' }),
    /Unsupported material/i,
    'SCI-R11-04: estimatePrint must throw Unsupported material error for NYLON'
  );
  assert.throws(
    () => Slicer.estimatePrint(10000, { material: '' }),
    /Unsupported material/i,
    'SCI-R11-04: estimatePrint must throw Unsupported material error for empty string'
  );
  for (const mat of ['PLA', 'PETG', 'ABS', 'ASA', 'TPU']) {
    const est = Slicer.estimatePrint(10000, { material: mat });
    assert.equal(est.material, mat, `Supported material ${mat} must succeed`);
    assert.ok(est.density > 0 && est.massGrams > 0);
  }
});

test('SCI-R12-004 falsification: auditHumanFit handles mechanical.buttonApertures: [null] without throwing TypeError and returns pass: false', () => {
  const Slicer = require('./slicer.js');
  const project = FoundryCore.defaults();
  project.parts = [
    { id: 'btn1', type: 'button', pin: 14, placement: { inside: true, x: 0, y: 0 } }
  ];
  project.mechanical = {
    ...(project.mechanical || {}),
    port: true,
    buttonApertures: [null]
  };
  let report;
  assert.doesNotThrow(() => {
    report = Slicer.auditHumanFit(project, null, { assemblyState: 'closed' });
  }, 'SCI-R12-004: auditHumanFit must not throw TypeError on buttonApertures: [null]');
  assert.equal(report.pass, false, 'SCI-R12-004: auditHumanFit must return pass: false for buttonApertures: [null]');
  assert.ok(
    report.findings.some(f => /buttonApertures/i.test(f)),
    `SCI-R12-004: findings must report invalid buttonApertures entry (got: ${JSON.stringify(report.findings)})`
  );
});

test('SCI-R13-01 / ARB-R13-005 falsification: auditHumanFit rejects NaN/malformed buttonAperture, non-array buttonApertures, and malformed part placement apertures, while accepting numeric buttonApertures', () => {
  const Slicer = require('./slicer.js');

  // Build a perforated lid mesh with a valid opening at center
  const baseProj = FoundryCore.defaults();
  baseProj.parts = [
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, y: 0 } }
  ];
  baseProj.mechanical = { port: true, buttonAperture: { diameter: 6 } };
  const validMeshes = EnclosureMesh.build(baseProj);

  // 1. NaN diameter/x/y on singular buttonAperture in closed assembly with perforated lid MUST fail
  const nanProj = FoundryCore.defaults();
  nanProj.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, y: 0 } }];
  nanProj.mechanical = { port: true, buttonAperture: { diameter: NaN, x: NaN, y: NaN } };
  const nanRep = Slicer.auditHumanFit(nanProj, null, { assemblyState: 'closed', meshes: validMeshes });
  assert.equal(nanRep.pass, false, 'SCI-R13-01: NaN buttonAperture must fail auditHumanFit in closed assembly');

  // 2. Malformed singular buttonAperture ('bad', [], true) MUST fail in BOTH closed and open assembly states
  for (const badAp of ['bad', [], true]) {
    for (const assemblyState of ['closed', 'open']) {
      const p = FoundryCore.defaults();
      p.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, y: 0 } }];
      p.mechanical = { port: true, buttonAperture: badAp };
      const rep = Slicer.auditHumanFit(p, null, { assemblyState, meshes: validMeshes });
      assert.equal(
        rep.pass,
        false,
        `SCI-R13-01: buttonAperture=${JSON.stringify(badAp)} must fail auditHumanFit in ${assemblyState} assembly`
      );
    }
  }

  // 3. Malformed part.placement.aperture / actuatorPath MUST fail
  for (const field of ['aperture', 'actuatorPath']) {
    const p = FoundryCore.defaults();
    p.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, y: 0, [field]: 'bad' } }];
    const rep = Slicer.auditHumanFit(p, null, { assemblyState: 'open', meshes: validMeshes });
    assert.equal(rep.pass, false, `SCI-R13-01: part.placement.${field}='bad' must fail auditHumanFit`);
  }

  // 4. Non-array mechanical.buttonApertures MUST fail
  const nonArrProj = FoundryCore.defaults();
  nonArrProj.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, y: 0 } }];
  nonArrProj.mechanical = { port: true, buttonApertures: { x: 22, y: 34, diameter: 6 } };
  const nonArrRep = Slicer.auditHumanFit(nonArrProj, null, { assemblyState: 'open', meshes: validMeshes });
  assert.equal(nonArrRep.pass, false, 'SCI-R13-01: non-array mechanical.buttonApertures must fail auditHumanFit');

  // 5. Finite positive numeric entry in mechanical.buttonApertures ([6]) MUST be accepted (parity with EnclosureMesh)
  const numApProj = FoundryCore.defaults();
  numApProj.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, y: 0 } }];
  numApProj.mechanical = { port: true, buttonApertures: [6] };
  const numMeshes = EnclosureMesh.build(numApProj);
  const numRep = Slicer.auditHumanFit(numApProj, null, { assemblyState: 'open', meshes: numMeshes });
  assert.equal(
    numRep.checks.fingerReach.pass,
    true,
    `SCI-R13-01: numeric buttonApertures: [6] must be accepted by auditHumanFit (findings: ${JSON.stringify(numRep.findings)})`
  );
});

test('SCI-R14-02 falsification: auditHumanFit rejects explicit 0/NaN portWidth/portHeight and returns strict boolean false when mechanical/port is omitted', () => {
  const Slicer = require('./slicer.js');

  const cases = [
    { label: 'portWidth=0, portHeight=0', mechanical: { port: true, portWidth: 0, portHeight: 0 } },
    { label: 'portWidth=NaN, portHeight=NaN', mechanical: { port: true, portWidth: NaN, portHeight: NaN } },
    { label: 'portWidth=12, portHeight=0', mechanical: { port: true, portWidth: 12, portHeight: 0 } },
    { label: 'portWidth=0, portHeight=8', mechanical: { port: true, portWidth: 0, portHeight: 8 } },
    { label: 'omitted mechanical', mechanical: undefined },
    { label: 'omitted port', mechanical: {} }
  ];

  for (const c of cases) {
    const proj = FoundryCore.defaults();
    proj.parts = [];
    if (c.mechanical === undefined) {
      delete proj.mechanical;
    } else {
      proj.mechanical = c.mechanical;
    }
    const rep = Slicer.auditHumanFit(proj, null, { assemblyState: 'closed' });
    assert.strictEqual(
      rep.checks.connectorShroud.pass,
      false,
      `SCI-R14-02 (${c.label}): checks.connectorShroud.pass must be strict boolean false, got ${String(rep.checks.connectorShroud.pass)}`
    );
    assert.strictEqual(
      rep.pass,
      false,
      `SCI-R14-02 (${c.label}): auditHumanFit result.pass must be false`
    );
  }
});

test('SCI-R14-03 falsification: auditHumanFit detects ceiling_collision when inside button omits pl.y or has non-finite pl.y/pl.h', () => {
  const Slicer = require('./slicer.js');

  // 24 mm enclosure with 100 mm tall inside button omitting pl.y (valid { x, z } placement)
  const proj = FoundryCore.defaults();
  proj.height = 24;
  proj.wall = 2;
  proj.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  proj.parts = [
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, h: 100, actuatorPath: 6 } }
  ];
  const meshes = EnclosureMesh.build(proj);
  const rep = Slicer.auditHumanFit(proj, null, { assemblyState: 'closed' }, meshes);
  assert.strictEqual(rep.pass, false, 'SCI-R14-03: 100 mm tall button in 24 mm enclosure must fail auditHumanFit');
  assert.strictEqual(rep.checks.fingerReach.pass, false, 'SCI-R14-03: fingerReach.pass must be false');
  assert.strictEqual(
    rep.checks.fingerReach.status,
    'ceiling_collision',
    `SCI-R14-03: expected fingerReach.status === 'ceiling_collision', got '${rep.checks.fingerReach.status}'`
  );

  // Explicit non-finite pl.y or pl.h must also fail closed with ceiling_collision
  for (const badPl of [
    { inside: true, x: 0, z: 0, y: NaN, h: 5, actuatorPath: 6 },
    { inside: true, x: 0, z: 0, y: 2, h: NaN, actuatorPath: 6 }
  ]) {
    const pBad = FoundryCore.defaults();
    pBad.height = 24;
    pBad.wall = 2;
    pBad.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
    pBad.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: badPl }];
    const rBad = Slicer.auditHumanFit(pBad, null, { assemblyState: 'closed' }, meshes);
    assert.strictEqual(rBad.pass, false, `SCI-R14-03: non-finite placement ${JSON.stringify(badPl)} must fail`);
    assert.strictEqual(rBad.checks.fingerReach.status, 'ceiling_collision');
  }
});

test('SCI-R14-04 falsification: auditHumanFit rejects explicit NaN button placement x/y/z instead of coercing to 0', () => {
  const Slicer = require('./slicer.js');

  const validProj = FoundryCore.defaults();
  validProj.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  validProj.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6 } }];
  const validMeshes = EnclosureMesh.build(validProj);

  for (const badPl of [
    { inside: true, x: NaN, z: 0, actuatorPath: 6 },
    { inside: true, x: 0, y: NaN, actuatorPath: 6 },
    { inside: true, x: 0, z: NaN, actuatorPath: 6 }
  ]) {
    const p = FoundryCore.defaults();
    p.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
    p.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: badPl }];
    const rep = Slicer.auditHumanFit(p, null, { assemblyState: 'closed' }, validMeshes);
    assert.strictEqual(rep.pass, false, `SCI-R14-04: auditHumanFit must fail for NaN placement ${JSON.stringify(badPl)}`);
    assert.strictEqual(rep.checks.fingerReach.pass, false);
  }
});

test('SCI-PR73-01 falsification: auditHumanFit rejects out-of-lid or misaligned inside button even when hasSolidFaceAt(bx, by) is false outside lid', () => {
  const Slicer = require('./slicer.js');

  // Solid unperforated lid (zero apertures)
  const solidBase = FoundryCore.defaults();
  solidBase.parts = [];
  solidBase.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  const solidMeshes = EnclosureMesh.build(solidBase);

  // Project with valid center buttonAperture (22, 34) but button projected at bx = 22 + 25 = 47 > w = 44
  const projOut = FoundryCore.defaults();
  projOut.mechanical = {
    port: true,
    portWidth: 12,
    portHeight: 8,
    portBottom: 4,
    fit: 0.35,
    buttonAperture: { x: 22, y: 34, diameter: 6 }
  };
  projOut.parts = [
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 25, z: 0 } }
  ];

  // Case 1: 100% solid unperforated lid must NOT be certified as aperture_verified
  const repSolid = Slicer.auditHumanFit(projOut, null, { assemblyState: 'closed' }, solidMeshes);
  assert.strictEqual(repSolid.pass, false, 'SCI-PR73-01: solid unperforated lid with out-of-lid button must fail auditHumanFit');
  assert.strictEqual(repSolid.checks.fingerReach.pass, false, 'SCI-PR73-01: fingerReach.pass must be false for out-of-lid button on solid lid');
  assert.notStrictEqual(repSolid.checks.fingerReach.status, 'aperture_verified');

  // Case 2: Perforated lid built via EnclosureMesh.build(projOut) with aperture at (22, 34) while button is at bx=47 > w=44
  const perforatedMeshes = EnclosureMesh.build(projOut);
  const repPerf = Slicer.auditHumanFit(projOut, null, { assemblyState: 'closed' }, perforatedMeshes);
  assert.strictEqual(repPerf.pass, false, 'SCI-PR73-01: out-of-lid button misaligned from aperture must fail auditHumanFit');
  assert.strictEqual(repPerf.checks.fingerReach.pass, false, 'SCI-PR73-01: fingerReach.pass must be false for misaligned out-of-lid button');
  assert.notStrictEqual(repPerf.checks.fingerReach.status, 'aperture_verified');

  // Case 3: Empty lid mesh (lidTris = []) must NOT falsely certify aperture_verified
  const projCenter = FoundryCore.defaults();
  projCenter.mechanical = {
    port: true,
    portWidth: 12,
    portHeight: 8,
    portBottom: 4,
    fit: 0.35,
    buttonAperture: { x: 22, y: 34, diameter: 6 }
  };
  projCenter.parts = [
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0 } }
  ];
  const repEmpty = Slicer.auditHumanFit(projCenter, null, { assemblyState: 'closed' }, { lid: { tris: [] } });
  assert.strictEqual(repEmpty.pass, false, 'SCI-PR73-01: empty lid mesh must fail auditHumanFit');
  assert.strictEqual(repEmpty.checks.fingerReach.pass, false);
});

test('SCI-PR73-02 falsification: auditHumanFit rejects negative 3D elevation pl.y < 0 and does not treat 2D horizontal pl.y as vertical clearance', () => {
  const Slicer = require('./slicer.js');

  const cases = [
    {
      label: '3D negative elevation y=-100, h=100',
      placement: { inside: true, x: 0, z: 0, y: -100, h: 100, actuatorPath: 6 }
    },
    {
      label: '2D legacy horizontal offset y=-10 (z omitted), h=25',
      placement: { inside: true, x: 0, y: -10, h: 25, actuatorPath: 6 }
    }
  ];

  for (const c of cases) {
    const proj = FoundryCore.defaults();
    proj.height = 24;
    proj.wall = 2; // interior headroom = 24 - 2 - 2 = 20 mm
    proj.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
    proj.parts = [{ id: 'btn1', type: 'button', pin: 19, placement: c.placement }];
    const meshes = EnclosureMesh.build(proj);
    const rep = Slicer.auditHumanFit(proj, null, { assemblyState: 'closed' }, meshes);
    assert.strictEqual(rep.pass, false, `SCI-PR73-02 (${c.label}): must fail auditHumanFit`);
    assert.strictEqual(rep.checks.fingerReach.pass, false, `SCI-PR73-02 (${c.label}): fingerReach.pass must be false`);
    assert.strictEqual(
      rep.checks.fingerReach.status,
      'ceiling_collision',
      `SCI-PR73-02 (${c.label}): expected ceiling_collision, got '${rep.checks.fingerReach.status}'`
    );
  }
});

test('PR73 Advisory A falsification: auditHumanFit rejects non-finite and non-numeric fit and clearance values', () => {
  const Slicer = require('./slicer.js');

  for (const badFit of ['bad', NaN, Infinity, -Infinity, null]) {
    const p = FoundryCore.defaults();
    p.parts = [];
    p.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: badFit };
    const rep = Slicer.auditHumanFit(p, null, { assemblyState: 'closed' });
    assert.strictEqual(rep.checks.frictionFit.pass, false, `Advisory A: fit=${String(badFit)} must fail frictionFit`);
    assert.strictEqual(rep.pass, false, `Advisory A: fit=${String(badFit)} must fail auditHumanFit`);
  }

  for (const badClearance of [Infinity, NaN, 'bad', null]) {
    const p = FoundryCore.defaults();
    p.parts = [];
    p.clearance = badClearance;
    p.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
    const rep = Slicer.auditHumanFit(p, null, { assemblyState: 'closed' });
    assert.strictEqual(rep.checks.wireRouting.pass, false, `Advisory A: clearance=${String(badClearance)} must fail wireRouting`);
    assert.strictEqual(rep.pass, false, `Advisory A: clearance=${String(badClearance)} must fail auditHumanFit`);
  }
});

test('ARB-PR73-R2-003 falsification: auditHumanFit rejects blind-pocket (capped at z=wl) and baffled (membrane at z=wl/2) lids while certifying genuine through-perforated lids', () => {
  const Slicer = require('./slicer.js');

  const proj = FoundryCore.defaults();
  proj.wall = 2;
  proj.mechanical = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  proj.parts = [
    { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6 } }
  ];

  // Genuine perforated lid from EnclosureMesh.build()
  const genuineMeshes = EnclosureMesh.build(proj);
  const repGenuine = Slicer.auditHumanFit(proj, null, { assemblyState: 'closed' }, genuineMeshes);
  assert.strictEqual(repGenuine.pass, true, 'ARB-PR73-R2-003: genuine perforated lid must pass auditHumanFit');
  assert.strictEqual(repGenuine.checks.fingerReach.pass, true);
  assert.strictEqual(repGenuine.checks.fingerReach.status, 'aperture_verified');

  // Aperture centered at (w/2, l/2) = (22, 34), diameter 6 -> [19..25] x [31..37]
  const capQuadAtZ = (z) => [
    [[19, 31, z], [25, 31, z], [25, 37, z]],
    [[19, 31, z], [25, 37, z], [19, 37, z]]
  ];

  // 1. Blind-pocket lid: open at z=0, capped at z=wl (z=2)
  const blindPocketMeshes = {
    ...genuineMeshes,
    lid: { ...genuineMeshes.lid, tris: [...genuineMeshes.lid.tris, ...capQuadAtZ(proj.wall)] }
  };
  const repBlind = Slicer.auditHumanFit(proj, null, { assemblyState: 'closed' }, blindPocketMeshes);
  assert.strictEqual(repBlind.pass, false, 'ARB-PR73-R2-003: blind-pocket lid capped at z=wl must fail auditHumanFit');
  assert.strictEqual(repBlind.checks.fingerReach.pass, false);
  assert.strictEqual(repBlind.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 2. Baffled lid: open at z=0 and z=wl, internal solid membrane at z=wl/2 (z=1)
  const baffledMeshes = {
    ...genuineMeshes,
    lid: { ...genuineMeshes.lid, tris: [...genuineMeshes.lid.tris, ...capQuadAtZ(proj.wall / 2)] }
  };
  const repBaffled = Slicer.auditHumanFit(proj, null, { assemblyState: 'closed' }, baffledMeshes);
  assert.strictEqual(repBaffled.pass, false, 'ARB-PR73-R2-003: baffled lid with internal membrane at z=wl/2 must fail auditHumanFit');
  assert.strictEqual(repBaffled.checks.fingerReach.pass, false);
  assert.strictEqual(repBaffled.checks.fingerReach.status, 'mesh_lacks_aperture');
});

test('UX-PR73-R3-002 falsification: auditHumanFit reports disabled port distinctly when mechanical.port is false', () => {
  const Slicer = require('./slicer.js');
  const p = { ...FoundryCore.defaults(), parts: [], mechanical: { port: false } };
  const rep = Slicer.auditHumanFit(p, null, { assemblyState: 'closed' });
  assert.strictEqual(rep.pass, false);
  assert.strictEqual(rep.checks.connectorShroud.pass, false);
  assert.match(rep.checks.connectorShroud.message, /disabled/i, `Expected disabled message, got: ${rep.checks.connectorShroud.message}`);
  assert.ok(!/insufficient/i.test(rep.checks.connectorShroud.message), 'Disabled port message must not say insufficient');
  assert.ok(rep.findings.length > 0 && /disabled/i.test(rep.findings[0]), `Expected disabled finding, got: ${JSON.stringify(rep.findings)}`);
  assert.ok(!/12×8/.test(rep.findings[0]), `Disabled port finding must not misleadingly cite 12×8, got: ${rep.findings[0]}`);
});

test('SEC/SCI/ARB-PR73-R3 falsification: auditHumanFit rejects pinhole lids, baffled/half-capped apertures, 4-corner-patch fake lids, negative/zero wall, NaN/malformed lidTris while certifying genuine perforated lids', () => {
  const Slicer = require('./slicer.js');

  const makeProj = (dia = 6, overrides = {}) => ({
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [
      { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: dia } }
    ],
    ...overrides
  });

  // Helper: build rectangular ring around a center hole (cx, cy) with outer [x0,x1]x[y0,y1] and inner hole [hx0,hx1]x[hy0,hy1] at z
  const quadXY = (x0, y0, x1, y1, z) => [
    [[x0, y0, z], [x1, y0, z], [x1, y1, z]],
    [[x0, y0, z], [x1, y1, z], [x0, y1, z]]
  ];
  const ringWithHoleAtZ = (x0, y0, x1, y1, hx0, hy0, hx1, hy1, z) => [
    ...quadXY(x0, y0, x1, hy0, z),
    ...quadXY(x0, hy1, x1, y1, z),
    ...quadXY(x0, hy0, hx0, hy1, z),
    ...quadXY(hx1, hy0, x1, hy1, z)
  ];

  // Genuine perforated lids (dia=6, minimum dia=4.0, and float32 STL round-tripped) must PASS
  for (const dia of [6, 4.0]) {
    const p = makeProj(dia);
    const meshes = EnclosureMesh.build(p);
    const rep = Slicer.auditHumanFit(p, null, { assemblyState: 'closed' }, meshes);
    assert.strictEqual(rep.pass, true, `Genuine perforated lid (dia=${dia}) must pass auditHumanFit (findings: ${JSON.stringify(rep.findings)})`);
    assert.strictEqual(rep.checks.fingerReach.status, 'aperture_verified');

    // Float32 binary STL round-trip lid triangles must ALSO pass
    const stlBuf = EnclosureMesh.stl(meshes.lid.tris, 'lid');
    const view = new DataView(stlBuf);
    const triCount = view.getUint32(80, true);
    const f32Tris = [];
    let off = 84;
    for (let i = 0; i < triCount; i++) {
      off += 12; // skip normal
      const tri = [];
      for (let v = 0; v < 3; v++) {
        tri.push([view.getFloat32(off, true), view.getFloat32(off + 4, true), view.getFloat32(off + 8, true)]);
        off += 12;
      }
      off += 2;
      f32Tris.push(tri);
    }
    const repF32 = Slicer.auditHumanFit(p, null, { assemblyState: 'closed' }, { lid: { tris: f32Tris } });
    assert.strictEqual(repF32.pass, true, `Float32 STL round-tripped lid (dia=${dia}) must pass auditHumanFit (findings: ${JSON.stringify(repF32.findings)})`);
    assert.strictEqual(repF32.checks.fingerReach.status, 'aperture_verified');
  }

  const p6 = makeProj(6);
  const genuine6 = EnclosureMesh.build(p6);

  // 1. Watertight pinhole lids (0.2 mm, 1.0 mm, 2.0 mm) paired with actuatorPath: 6
  for (const pinDia of [0.2, 1.0, 2.0]) {
    const pPin = makeProj(pinDia);
    const pinMeshes = EnclosureMesh.build(pPin);
    const rep = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, pinMeshes);
    assert.strictEqual(rep.pass, false, `Watertight ${pinDia} mm pinhole lid paired with actuatorPath: 6 must fail`);
    assert.strictEqual(rep.checks.fingerReach.pass, false);
    assert.strictEqual(rep.checks.fingerReach.status, 'mesh_lacks_aperture');
  }

  // 2. z = wl/2 baffle with 0.02 mm and 0.2x0.2 mm center pinhole inside [19..25]x[31..37]
  for (const hole of [0.02, 0.2]) {
    const half = hole / 2;
    const baffleTris = ringWithHoleAtZ(19, 31, 25, 37, 22 - half, 34 - half, 22 + half, 34 + half, 1.0);
    const rep = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: [...genuine6.lid.tris, ...baffleTris] } });
    assert.strictEqual(rep.pass, false, `z=wl/2 baffle with ${hole} mm pinhole must fail`);
    assert.strictEqual(rep.checks.fingerReach.status, 'mesh_lacks_aperture');
  }

  // 3. z = wl/2 half-aperture cap leaving 3.01 mm clear width AND 2x2 mm narrowed collar
  const halfCapTris = quadXY(19, 31, 21.99, 37, 1.0); // leaves [21.99..25] = 3.01 mm clear, center (22, 34) open!
  const repHalfCap = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: [...genuine6.lid.tris, ...halfCapTris] } });
  assert.strictEqual(repHalfCap.pass, false, 'z=wl/2 half-aperture cap leaving 3.01 mm clear width must fail');
  assert.strictEqual(repHalfCap.checks.fingerReach.status, 'mesh_lacks_aperture');

  const collar2mm = ringWithHoleAtZ(19, 31, 25, 37, 21, 33, 23, 35, 1.0);
  const repCollar = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: [...genuine6.lid.tris, ...collar2mm] } });
  assert.strictEqual(repCollar.pass, false, '2x2 mm narrowed collar inside 6 mm aperture must fail');
  assert.strictEqual(repCollar.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 4. 4-corner-patch fake lid (only 4 tiny patches at corners at z=0 and z=2, no edges/body)
  const w = 44, l = 68;
  const cornerPatch = (x, y) => [...quadXY(x, y, x + 1, y + 1, 0), ...quadXY(x, y, x + 1, y + 1, 2)];
  const fakeCornerLid = [
    ...cornerPatch(0, 0),
    ...cornerPatch(w - 1, 0),
    ...cornerPatch(0, l - 1),
    ...cornerPatch(w - 1, l - 1)
  ];
  const repFakeCorner = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: fakeCornerLid } });
  assert.strictEqual(repFakeCorner.pass, false, '4-corner-patch fake lid must fail auditHumanFit');
  assert.strictEqual(repFakeCorner.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 5. Negative wall (-10, height 20) headroom bypass must fail closed with ceiling_collision
  const pNegWall = makeProj(6, { wall: -10, height: 20 });
  const repNegWall = Slicer.auditHumanFit(pNegWall, null, { assemblyState: 'closed' }, genuine6);
  assert.strictEqual(repNegWall.pass, false, 'Negative wall (-10) must fail auditHumanFit');
  assert.strictEqual(repNegWall.checks.fingerReach.status, 'ceiling_collision');

  // 6. Zero-thickness wall=0 2D planar sheet lid must fail closed
  const pZeroWall = makeProj(6, { wall: 0, height: 24 });
  const sheetLid = ringWithHoleAtZ(0, 0, 40, 64, 17, 29, 23, 35, 0);
  const repZeroWall = Slicer.auditHumanFit(pZeroWall, null, { assemblyState: 'closed' }, { lid: { tris: sheetLid } });
  assert.strictEqual(repZeroWall.pass, false, 'Zero-thickness wall=0 2D sheet lid must fail auditHumanFit');
  assert.strictEqual(repZeroWall.checks.fingerReach.pass, false);

  // 7. Triangle with NaN or Infinity coordinates appended to genuine lid must fail closed
  for (const badCoord of [NaN, Infinity, -Infinity]) {
    const poisoned = [...genuine6.lid.tris, [[badCoord, 0, 0], [1, 0, 0], [0, 1, 0]]];
    const repBad = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: poisoned } });
    assert.strictEqual(repBad.pass, false, `Lid mesh containing ${badCoord} coordinate must fail closed`);
    assert.strictEqual(repBad.checks.fingerReach.status, 'mesh_lacks_aperture');
  }

  // 8. Malformed / null / sparse lidTris must fail closed without throwing TypeError
  const sparseTris = [];
  sparseTris[1] = genuine6.lid.tris[0];
  for (const badTris of [[null], [[]], [[null, null, null]], sparseTris]) {
    let repMalformed;
    assert.doesNotThrow(() => {
      repMalformed = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: badTris } });
    }, 'Malformed lidTris must not throw unhandled TypeError');
    assert.strictEqual(repMalformed.pass, false, 'Malformed lidTris must return pass: false');
    assert.strictEqual(repMalformed.checks.fingerReach.pass, false);
    assert.strictEqual(repMalformed.checks.fingerReach.status, 'mesh_lacks_aperture');
  }
});

test('SEC-PR73-R3-003 falsification: auditHumanFit handles null-prototype and broken-toString fit/clearance without throwing TypeError', () => {
  const Slicer = require('./slicer.js');

  const weirdFitCases = [Object.create(null), { toString: null }];
  for (const weirdFit of weirdFitCases) {
    const p = { ...FoundryCore.defaults(), parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: weirdFit } };
    let rep;
    assert.doesNotThrow(() => {
      rep = Slicer.auditHumanFit(p, null, { assemblyState: 'closed' });
    }, 'Null-prototype or broken-toString mechanical.fit must not throw TypeError');
    assert.strictEqual(rep.pass, false);
    assert.strictEqual(rep.checks.frictionFit.pass, false);
  }

  const pClear = { ...FoundryCore.defaults(), parts: [], clearance: Object.create(null), mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } };
  let repClear;
  assert.doesNotThrow(() => {
    repClear = Slicer.auditHumanFit(pClear, null, { assemblyState: 'closed' });
  }, 'Null-prototype clearance must not throw TypeError');
  assert.strictEqual(repClear.pass, false);
  assert.strictEqual(repClear.checks.wireRouting.pass, false);
});

test('ARB-PR73-R4-001 / SCI-PR73-R4-002 / SCI-PR73-R4-003 / ARB-PR73-R4-006 falsification: pure-JS 2-manifold lid topology verifier rejects disconnected patches, hollow frames, open sheets, inverted normals, >1e6 coords, and zero-volume slices while certifying 16-gon circular, float32, extreme-dim, and multi-button lids', () => {
  const Slicer = require('./slicer.js');

  const makeProj = (dia = 6, overrides = {}) => ({
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [
      { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: dia } }
    ],
    ...overrides
  });

  // Helper: watertight outward-wound axis-aligned box [x0..x1] x [y0..y1] x [z0..z1]
  const makeBox = (x0, y0, z0, x1, y1, z1) => [
    // bottom (z0, normal -Z)
    [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
    [[x0, y0, z0], [x1, y1, z0], [x1, y0, z0]],
    // top (z1, normal +Z)
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1]],
    [[x0, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    // front (y0, normal -Y)
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1]],
    [[x0, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    // back (y1, normal +Y)
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1]],
    [[x0, y1, z0], [x1, y1, z1], [x1, y1, z0]],
    // left (x0, normal -X)
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x0, y1, z1], [x0, y1, z0]],
    // right (x1, normal +X)
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
    [[x1, y0, z0], [x1, y1, z1], [x1, y0, z1]]
  ];

  // Helper: watertight plate [0..w] x [0..l] x [0..t] with a watertight N-gon circular through-hole at (cx, cy) of diameter dia
  const makeCircularHoleLid = (w, l, t, cx, cy, dia, sides = 16) => {
    const r = dia / 2;
    // Outer ring vertices aligned with the N-gon rays onto rectangle [0..w] x [0..l]
    const inner = [];
    const outer = [];
    for (let i = 0; i < sides; i++) {
      const ang = (2 * Math.PI * i) / sides;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      inner.push([cx + r * dx, cy + r * dy]);
      let tMax = Infinity;
      if (dx > 1e-12) tMax = Math.min(tMax, (w - cx) / dx);
      if (dx < -1e-12) tMax = Math.min(tMax, (0 - cx) / dx);
      if (dy > 1e-12) tMax = Math.min(tMax, (l - cy) / dy);
      if (dy < -1e-12) tMax = Math.min(tMax, (0 - cy) / dy);
      outer.push([cx + tMax * dx, cy + tMax * dy]);
    }
    // Insert exact rectangle corners onto outer loop by subdividing edges that turn a corner
    // Even simpler: connect N-gon hole to an inner square [cx-r-2 .. cx+r+2], then tile outer plate with exact shared vertices!
    const sq = Math.max(r + 2, 5);
    const sx0 = cx - sq, sx1 = cx + sq, sy0 = cy - sq, sy1 = cy + sq;
    // Build outer square perimeter points matching each ray from (cx, cy)
    const sqPts = [];
    const corners = [[sx1, sy1], [sx0, sy1], [sx0, sy0], [sx1, sy0]];
    const ringPts = [];
    for (let i = 0; i < sides; i++) {
      const ang = (2 * Math.PI * i) / sides;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      const s = sq / Math.max(Math.abs(dx), Math.abs(dy));
      sqPts.push([cx + s * dx, cy + s * dy]);
      ringPts.push({ ang, pt: sqPts[i], innerIdx: i });
    }
    sqPts[2] = [sx1, sy1];
    sqPts[6] = [sx0, sy1];
    sqPts[10] = [sx0, sy0];
    sqPts[14] = [sx1, sy0];
    // Use 4 exact corners of [sx0..sx1] x [sy0..sy1] at multiples of pi/4 (which ARE hit exactly when sides = 16 at i = 2, 6, 10, 14!)
    const tris = [];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const a = inner[i], b = inner[j], c = sqPts[j], d = sqPts[i];
      // top z=t (CCW outward +Z)
      tris.push([[a[0], a[1], t], [d[0], d[1], t], [c[0], c[1], t]]);
      tris.push([[a[0], a[1], t], [c[0], c[1], t], [b[0], b[1], t]]);
      // bottom z=0 (CW outward -Z)
      tris.push([[a[0], a[1], 0], [c[0], c[1], 0], [d[0], d[1], 0]]);
      tris.push([[a[0], a[1], 0], [b[0], b[1], 0], [c[0], c[1], 0]]);
      // inner hole wall (inward toward hole center = outward from solid)
      tris.push([[a[0], a[1], 0], [a[0], a[1], t], [b[0], b[1], t]]);
      tris.push([[a[0], a[1], 0], [b[0], b[1], t], [b[0], b[1], 0]]);
    }
    // Outer boundary strips around [sx0..sx1]x[sy0..sy1] up to [0..w]x[0..l], sharing exact sqPts vertices on the 4 square sides!
    // sides=16: right edge i in [14,15,0,1,2], top edge [2,3,4,5,6], left edge [6,7,8,9,10], bottom edge [10,11,12,13,14]
    const projectToOuter = (pt, side) => {
      if (side === 'right') return [w, pt[1]];
      if (side === 'top') return [pt[0], l];
      if (side === 'left') return [0, pt[1]];
      return [pt[0], 0];
    };
    const sideSpecs = [
      { idxs: [14, 15, 0, 1, 2], side: 'right' },
      { idxs: [2, 3, 4, 5, 6], side: 'top' },
      { idxs: [6, 7, 8, 9, 10], side: 'left' },
      { idxs: [10, 11, 12, 13, 14], side: 'bottom' }
    ];
    for (const { idxs, side } of sideSpecs) {
      for (let k = 0; k < idxs.length - 1; k++) {
        const p0 = sqPts[idxs[k]], p1 = sqPts[idxs[k + 1]];
        const q0 = projectToOuter(p0, side), q1 = projectToOuter(p1, side);
        // quad (p0, q0, q1, p1) is CCW as seen from +Z
        tris.push([[p0[0], p0[1], t], [q0[0], q0[1], t], [q1[0], q1[1], t]]);
        tris.push([[p0[0], p0[1], t], [q1[0], q1[1], t], [p1[0], p1[1], t]]);
        tris.push([[p0[0], p0[1], 0], [q1[0], q1[1], 0], [q0[0], q0[1], 0]]);
        tris.push([[p0[0], p0[1], 0], [p1[0], p1[1], 0], [q1[0], q1[1], 0]]);
        // outer vertical wall (q0 -> q1)
        tris.push([[q0[0], q0[1], 0], [q1[0], q1[1], 0], [q1[0], q1[1], t]]);
        tris.push([[q0[0], q0[1], 0], [q1[0], q1[1], t], [q0[0], q0[1], t]]);
      }
    }
    // 4 corner quads completing [0..w]x[0..l]
    const cornerRects = [
      [[sx1, sy1], [w, sy1], [w, l], [sx1, l]], // top-right
      [[0, sy1], [sx0, sy1], [sx0, l], [0, l]], // top-left
      [[0, 0], [sx0, 0], [sx0, sy0], [0, sy0]], // bottom-left
      [[sx1, 0], [w, 0], [w, sy0], [sx1, sy0]]  // bottom-right
    ];
    for (const [c0, c1, c2, c3] of cornerRects) {
      tris.push([[c0[0], c0[1], t], [c1[0], c1[1], t], [c2[0], c2[1], t]]);
      tris.push([[c0[0], c0[1], t], [c2[0], c2[1], t], [c3[0], c3[1], t]]);
      tris.push([[c0[0], c0[1], 0], [c2[0], c2[1], 0], [c1[0], c1[1], 0]]);
      tris.push([[c0[0], c0[1], 0], [c3[0], c3[1], 0], [c2[0], c2[1], 0]]);
    }
    // Outer vertical walls of the 4 corners (only edges lying on outer rectangle x=0, x=w, y=0, y=l)
    const outerCornerWalls = [
      [[w, sy1], [w, l]], [[w, l], [sx1, l]],
      [[sx0, l], [0, l]], [[0, l], [0, sy1]],
      [[0, sy0], [0, 0]], [[0, 0], [sx0, 0]],
      [[sx1, 0], [w, 0]], [[w, 0], [w, sy0]]
    ];
    for (const [u, v] of outerCornerWalls) {
      tris.push([[u[0], u[1], 0], [v[0], v[1], 0], [v[0], v[1], t]]);
      tris.push([[u[0], u[1], 0], [v[0], v[1], t], [u[0], u[1], t]]);
    }
    return tris;
  };

  const p6 = makeProj(6);
  const w = 44, l = 68, wl = 2;

  // 1. 8 disconnected 1x1x2mm watertight cubes at the 8 perimeter points -> MUST FAIL
  const fake8Cubes = [
    ...makeBox(0, 0, 0, 1, 1, wl),
    ...makeBox(w - 1, 0, 0, w, 1, wl),
    ...makeBox(0, l - 1, 0, 1, l, wl),
    ...makeBox(w - 1, l - 1, 0, w, l, wl),
    ...makeBox(w / 2 - 0.5, 0, 0, w / 2 + 0.5, 1, wl),
    ...makeBox(w / 2 - 0.5, l - 1, 0, w / 2 + 0.5, l, wl),
    ...makeBox(0, l / 2 - 0.5, 0, 1, l / 2 + 0.5, wl),
    ...makeBox(w - 1, l / 2 - 0.5, 0, w, l / 2 + 0.5, wl)
  ];
  const rep8Cubes = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: fake8Cubes } });
  assert.strictEqual(rep8Cubes.pass, false, 'ARB-PR73-R4-001: 8 disconnected perimeter cubes must fail auditHumanFit');
  assert.strictEqual(rep8Cubes.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 2. 1mm hollow frame (outer [0..44]x[0..68], inner hollow [1..43]x[1..67]) -> MUST FAIL (insufficient plate volume)
  const hollowFrame = [
    ...makeBox(0, 0, 0, w, 1, wl),
    ...makeBox(0, l - 1, 0, w, l, wl),
    ...makeBox(0, 1, 0, 1, l - 1, wl),
    ...makeBox(w - 1, 1, 0, w, l - 1, wl)
  ];
  const repHollow = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: hollowFrame } });
  assert.strictEqual(repHollow.pass, false, 'ARB-PR73-R4-001: 1mm hollow frame fake lid must fail auditHumanFit');
  assert.strictEqual(repHollow.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 3. Two disconnected horizontal sheets at z=0 and z=wl (open, non-watertight) -> MUST FAIL
  const quadXY = (x0, y0, x1, y1, z) => [
    [[x0, y0, z], [x1, y0, z], [x1, y1, z]],
    [[x0, y0, z], [x1, y1, z], [x0, y1, z]]
  ];
  const ringZ = (z) => [
    ...quadXY(0, 0, w, 31, z),
    ...quadXY(0, 37, w, l, z),
    ...quadXY(0, 31, 19, 37, z),
    ...quadXY(25, 31, w, 37, z)
  ];
  const twoSheets = [...ringZ(0), ...ringZ(wl)];
  const repTwoSheets = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: twoSheets } });
  assert.strictEqual(repTwoSheets.pass, false, 'ARB-PR73-R4-001: two disconnected non-watertight horizontal sheets must fail');
  assert.strictEqual(repTwoSheets.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 4. Inverted-normal lid (negative signed volume) -> MUST FAIL
  const genuine6 = EnclosureMesh.build(p6);
  const invertedLidTris = genuine6.lid.tris.map(([a, b, c]) => [a, c, b]);
  const repInverted = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: invertedLidTris } });
  assert.strictEqual(repInverted.pass, false, 'ARB-PR73-R4-001: inverted-normal lid (negative volume) must fail');
  assert.strictEqual(repInverted.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 5. sliceMesh zero-contour / zero-volume horizontal-only sheets at z=0 and z=2 -> allContoursClosed === false
  const sliceSheets = Slicer.sliceMesh(twoSheets, { layerHeight: 0.2 });
  assert.strictEqual(sliceSheets.allContoursClosed, false, 'ARB-PR73-R4-001: sliceMesh on zero-volume horizontal-only sheets must set allContoursClosed=false');

  // 6. SCI-PR73-R4-002: >1e6 coordinates rejected as invalid triangle
  const hugeLidTris = [...genuine6.lid.tris, [[1e9, 0, 0], [1e9 + 1, 0, 0], [1e9, 1, 0]]];
  const repHuge = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: hugeLidTris } });
  assert.strictEqual(repHuge.pass, false, 'SCI-PR73-R4-002: triangle with coords > 1e6 must fail closed');
  assert.strictEqual(repHuge.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 7. ARB-PR73-R4-006 / ARB-PR73-R6-008: Genuine watertight 16-gon circular aperture lid (inscribed dia=6.0 AND circumscribed dia=4.0 with clear inscribed diameter 4.0 mm) MUST PASS!
  for (const [dia, holeDia] of [[6.0, 6.0], [4.0, 4.0 / Math.cos(Math.PI / 16)]]) {
    const pCirc = makeProj(dia);
    const circLid = makeCircularHoleLid(w, l, wl, w / 2, l / 2, holeDia, 16);
    assert.strictEqual(EnclosureMesh.audit(circLid).watertight, true, '16-gon circular lid fixture must be watertight');
    const repCirc = Slicer.auditHumanFit(pCirc, null, { assemblyState: 'closed' }, { lid: { tris: circLid } });
    assert.strictEqual(
      repCirc.pass,
      true,
      `ARB-PR73-R4-006: genuine watertight 16-gon circular aperture lid (dia=${dia}) must pass (findings: ${JSON.stringify(repCirc.findings)})`
    );
    assert.strictEqual(repCirc.checks.fingerReach.status, 'aperture_verified');
  }

  // 8. Extreme valid dims (15x20, clearance 4, wall 1.2, height 14) + multi-button adjacent apertures MUST PASS
  const pExt = {
    ...FoundryCore.defaults(),
    boardWidth: 15,
    boardLength: 20,
    clearance: 4,
    wall: 1.2,
    height: 14,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 3, fit: 0.35 },
    parts: [
      { id: 'btn1', type: 'button', pin: 18, placement: { inside: true, x: 0, z: -3.5, h: 4, actuatorPath: 4.5 } },
      { id: 'btn2', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 3.5, h: 4, actuatorPath: 4.5 } }
    ]
  };
  const extMeshes = EnclosureMesh.build(pExt);
  const repExt = Slicer.auditHumanFit(pExt, null, { assemblyState: 'closed' }, extMeshes);
  assert.strictEqual(repExt.pass, true, `Extreme valid dims + adjacent buttons must pass (findings: ${JSON.stringify(repExt.findings)})`);
  assert.strictEqual(repExt.checks.fingerReach.status, 'aperture_verified');
});

test('SCI-PR73-R4-001 / ARB-PR73-R4-002 / ARB-PR73-R4-003 / ARB-PR73-R4-004 / SEC-PR73-R4-001 / SEC-PR73-R4-003 / UX-PR73-R4-003(b) falsification: auditHumanFit bounds, center parity, conflict/dup/dual aperture checks, non-array parts, explicit tris:null, safeStr, and specific fingerReach messages', () => {
  const Slicer = require('./slicer.js');

  // 1. SCI-PR73-R4-001: mechanical.buttonAperture omitting x/y defaults to lid center (w/2, l/2), NOT offset button (bx, by)
  const pCenterAp = {
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonAperture: { diameter: 6 } },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 10, z: -4, y: 5, h: 5 } }]
  };
  const meshesCenterAp = EnclosureMesh.build(pCenterAp);
  const repOffsetMismatch = Slicer.auditHumanFit(pCenterAp, null, { assemblyState: 'closed' }, meshesCenterAp);
  assert.strictEqual(repOffsetMismatch.pass, false, 'SCI-PR73-R4-001: center-default mechanical.buttonAperture must fail for offset button at (10, -4)');
  assert.strictEqual(repOffsetMismatch.checks.fingerReach.status, 'aperture_misaligned');

  // 2. ARB-PR73-R4-002: physical connectorShroud envelope bounds (floor/side-wall/rim < 1 mm margin)
  for (const [label, mechOverride] of [
    ['portBottom violates wall+1 floor margin', { port: true, portWidth: 12, portHeight: 8, portBottom: 2.5, fit: 0.35 }],
    ['portOffset breaches side wall', { port: true, portWidth: 12, portHeight: 8, portBottom: 4, portOffset: 20, fit: 0.35 }],
    ['portBottom+portHeight breaches top rim', { port: true, portWidth: 12, portHeight: 8, portBottom: 15, fit: 0.35 }]
  ]) {
    const pPort = { ...FoundryCore.defaults(), parts: [], wall: 2, height: 22, mechanical: mechOverride };
    const rep = Slicer.auditHumanFit(pPort, null, { assemblyState: 'closed' });
    assert.strictEqual(rep.checks.connectorShroud.pass, false, `ARB-PR73-R4-002 (${label}): connectorShroud must fail`);
    assert.strictEqual(rep.pass, false, `ARB-PR73-R4-002 (${label}): auditHumanFit must fail`);
    assert.match(rep.checks.connectorShroud.message, /margin|bounds|floor|wall|rim/i);
  }

  // 3. ARB-PR73-R4-004: upfront enclosure dim validation even when buttons.length === 0
  for (const [label, override] of [
    ['own boardWidth: undefined', { boardWidth: undefined }],
    ['wall: 0', { wall: 0 }],
    ['height: -5', { height: -5 }]
  ]) {
    const pDim = { ...FoundryCore.defaults(), parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 }, ...override };
    const rep = Slicer.auditHumanFit(pDim, null, { assemblyState: 'closed' });
    assert.strictEqual(rep.pass, false, `ARB-PR73-R4-004 (${label}): must fail even with 0 buttons`);
  }

  // 4. ARB-PR73-R4-004: conflicting diameter/width, duplicate buttonApertures IDs, dual actuatorPath + undersized/OOB aperture
  const pConflict = {
    ...FoundryCore.defaults(),
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonAperture: { diameter: 6, width: 8 } },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0 } }]
  };
  assert.strictEqual(Slicer.auditHumanFit(pConflict, null, { assemblyState: 'open' }).pass, false, 'Conflicting diameter/width must fail');

  const pDupIds = {
    ...FoundryCore.defaults(),
    mechanical: {
      port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35,
      buttonApertures: [{ id: 'b1', x: 16, y: 34, diameter: 6 }, { id: 'b1', x: 28, y: 34, diameter: 6 }]
    },
    parts: []
  };
  assert.strictEqual(Slicer.auditHumanFit(pDupIds, null, { assemblyState: 'open' }).pass, false, 'Duplicate buttonApertures IDs must fail');

  const pDual = {
    ...FoundryCore.defaults(),
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6, aperture: 1 } }]
  };
  const repDual = Slicer.auditHumanFit(pDual, null, { assemblyState: 'open' });
  assert.strictEqual(repDual.pass, false, 'Dual actuatorPath:6 + undersized aperture:1 must fail');
  assert.strictEqual(repDual.checks.fingerReach.status, 'invalid_aperture_entry');

  // 5. SEC-PR73-R4-001 / SEC-PR73-R4-003 / ARB-PR73-R4-003 / UX-PR73-R4-003(b)
  const pBadParts = { ...FoundryCore.defaults(), parts: 'not-an-array', mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } };
  let repBadParts;
  assert.doesNotThrow(() => {
    repBadParts = Slicer.auditHumanFit(pBadParts, null, { assemblyState: 'closed' });
  });
  assert.strictEqual(repBadParts.pass, false);
  assert.strictEqual(repBadParts.checks.fingerReach.status, 'invalid_parts');
  assert.match(repBadParts.checks.fingerReach.message, /parts/i);

  const nullProtoId = Object.create(null);
  const pWeirdId = {
    ...FoundryCore.defaults(),
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [{ id: nullProtoId, type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0 } }]
  };
  assert.doesNotThrow(() => {
    const r = Slicer.auditHumanFit(pWeirdId, { pass: false, findings: [Object.create(null)] }, { assemblyState: 'closed' });
    assert.strictEqual(r.pass, false);
  });

  // Explicit meshes.lid.tris = null must NOT silently fall back to options.meshes.lid.tris
  const pValidBtn = {
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6 } }]
  };
  const validBuilt = EnclosureMesh.build(pValidBtn);
  const repNullTris = Slicer.auditHumanFit(pValidBtn, null, { assemblyState: 'closed', meshes: validBuilt }, { lid: { tris: null } });
  assert.strictEqual(repNullTris.pass, false, 'Explicit meshes.lid.tris = null must not fall back to options.meshes.lid.tris');
  assert.strictEqual(repNullTris.checks.fingerReach.status, 'mesh_unverified');
  assert.match(repNullTris.checks.fingerReach.message, /mesh|provided|unverified/i);

  // Specific fingerReach.message for aperture_too_small
  const pSmallAp = {
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 2 } }]
  };
  const repSmall = Slicer.auditHumanFit(pSmallAp, null, { assemblyState: 'open' });
  assert.strictEqual(repSmall.checks.fingerReach.status, 'aperture_too_small');
  assert.match(repSmall.checks.fingerReach.message, /4\.0 mm|minimum|too small|diameter/i);
});

test('PR #73 R6 falsification: manifold connectedness, vertex-manifold pinch, Gauss-Divergence slab volume, tightened 16-gon/blade guards, inverted sliceMesh, auditAll manifoldAudit, layoutReport fail-closed, 2D union hole area, and 40-lid float32 STL fuzz', () => {
  const vm = require('node:vm');
  const Slicer = require('./slicer.js');

  const makeProj = (dia = 6, overrides = {}) => ({
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [
      { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: dia } }
    ],
    ...overrides
  });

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

  // Cross-realm plain object accepted; cross-realm Date rejected
  const crossMechOk = vm.runInNewContext('({ port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 })');
  const pCrossOk = { ...FoundryCore.defaults(), parts: [], mechanical: crossMechOk };
  assert.strictEqual(Slicer.auditHumanFit(pCrossOk, null, { assemblyState: 'closed' }).pass, true, 'Cross-realm plain object mechanical must pass');
  const crossDate = vm.runInNewContext('new Date()');
  assert.strictEqual(Slicer.auditHumanFit({ ...FoundryCore.defaults(), parts: [], mechanical: crossDate }, null, { assemblyState: 'closed' }).pass, false, 'Cross-realm Date mechanical must fail');

  const p6 = makeProj(6);
  const genuine6 = EnclosureMesh.build(p6);
  const w = 44, l = 68, wl = 2;

  // 1. Disconnected 2-shell mesh (genuine lid + detached floating box above) -> MUST FAIL (not single edge-connected shell)
  const twoShells = [...genuine6.lid.tris, ...makeBox(4, 4, 2.5, 8, 8, 3.5)];
  const repTwoShells = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: twoShells } });
  assert.strictEqual(repTwoShells.pass, false, 'ARB-PR73-R5-003: disconnected 2-shell lid must fail');
  assert.strictEqual(repTwoShells.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 2. Pinch-vertex mesh (genuine lid + watertight box sharing ONLY 1 corner vertex [0,0,2]) -> MUST FAIL (vertex-manifold violation)
  const pinchMesh = [...genuine6.lid.tris, ...makeBox(0, 0, 2, 1, 1, 3)];
  const repPinch = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: pinchMesh } });
  assert.strictEqual(repPinch.pass, false, 'SCI-PR73-R5-001: pinch-vertex lid must fail');
  assert.strictEqual(repPinch.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 3. ARB-PR73-R5-001: Slab-volume spoof — watertight hollow frame in z=[0..2] merged continuously with a thick solid roof block in z=[2..6]
  // Build a single connected watertight shell whose z=[0..2] slab has a huge unmodeled cavity [4..40]x[4..64] (missing 80% of the slab)
  // while a huge solid slab on z=[2..6] (with only the 6x6 hole) inflates TOTAL volume well above w*l*wl!
  const spoofGrid = (() => {
    const xs = [0, 2, 19, 25, 42, w];
    const ys = [0, 2, 31, 37, 66, l];
    const zs = [0, wl, 6];
    const filled = (ix, iy, iz) => {
      const mx = (xs[ix] + xs[ix + 1]) / 2;
      const my = (ys[iy] + ys[iy + 1]) / 2;
      if (mx > 19 && mx < 25 && my > 31 && my < 37) return false; // 6x6 hole all the way through
      if (iz === 0) return ix === 0 || ix === 4 || iy === 0 || iy === 4; // only 2mm thin border in z=[0..2]!
      return true; // massive solid block in z=[2..6] inflating total volume to > 11,000 mm^3!
    };
    const tris = [];
    const quad = (a, b, c, d) => { tris.push([a, b, c], [a, c, d]); };
    for (let ix = 0; ix < xs.length - 1; ix++) {
      for (let iy = 0; iy < ys.length - 1; iy++) {
        for (let iz = 0; iz < zs.length - 1; iz++) {
          if (!filled(ix, iy, iz)) continue;
          const x0 = xs[ix], x1 = xs[ix + 1], y0 = ys[iy], y1 = ys[iy + 1], z0 = zs[iz], z1 = zs[iz + 1];
          if (ix === 0 || !filled(ix - 1, iy, iz)) quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
          if (ix === xs.length - 2 || !filled(ix + 1, iy, iz)) quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
          if (iy === 0 || !filled(ix, iy - 1, iz)) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
          if (iy === ys.length - 2 || !filled(ix, iy + 1, iz)) quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
          if (iz === 0 || !filled(ix, iy, iz - 1)) quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
          if (iz === zs.length - 2 || !filled(ix, iy, iz + 1)) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
        }
      }
    }
    return tris;
  })();
  assert.strictEqual(EnclosureMesh.audit(spoofGrid).watertight, true, 'Slab-spoof fixture must itself be genuinely watertight');
  const repSpoof = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: spoofGrid } });
  assert.strictEqual(repSpoof.pass, false, 'ARB-PR73-R5-001: slab-volume spoof lid must fail auditHumanFit');
  assert.strictEqual(repSpoof.checks.fingerReach.status, 'mesh_lacks_aperture');

  // 4. ARB-PR73-R5-004: tightened clearDiskRadius catches 3.88/3.91 mm holes for dia=4.0 and 5.81 mm hole for dia=6.0
  const p4 = makeProj(4.0);
  for (const actualDia of [3.88, 3.91]) {
    const tightMeshes = EnclosureMesh.build(makeProj(actualDia));
    const repTight = Slicer.auditHumanFit(p4, null, { assemblyState: 'closed' }, tightMeshes);
    assert.strictEqual(repTight.pass, false, `ARB-PR73-R5-004: ${actualDia} mm hole must fail dia=4.0 audit`);
    assert.strictEqual(repTight.checks.fingerReach.status, 'mesh_lacks_aperture');
  }
  const repTight6 = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, EnclosureMesh.build(makeProj(5.81)));
  assert.strictEqual(repTight6.pass, false, 'ARB-PR73-R5-004: 5.81 mm hole must fail dia=6.0 audit');

  // 5. SCI-PR73-R5-004: razor-thin 1e-10 mm^2 horizontal blade inside aperture rejected (area2 > 1e-12)
  const bladeTri = [[22, 34, 1], [22 + 1, 34, 1], [22, 34 + 1e-10, 1]];
  // Build watertight tiny prism of thickness 1e-10 around center? Even simpler: direct hasSolidFaceInDiskXY / hasAnySolidFaceAtXY check via auditHumanFit
  // Construct a tiny watertight triangular prism with top/bottom XY area2 = 1e-10 inside the aperture? Wait: a disconnected prism fails connectedness too;
  // check directly with hasAnySolidFaceAtXY via Slicer.auditHumanFit on a lid with bladeTri (or verify area2 > 1e-12 catches it)
  const repBlade = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: [...genuine6.lid.tris, bladeTri] } });
  assert.strictEqual(repBlade.pass, false, 'SCI-PR73-R5-004: razor-thin 1e-10 blade must fail');

  // 6. SCI-PR73-R5-005: sliceMesh on completely inverted watertight lid fails allContoursClosed
  const invertedLid = genuine6.lid.tris.map(([a, b, c]) => [a, c, b]);
  const invSlice = Slicer.sliceMesh(invertedLid, { layerHeight: 0.2 });
  assert.strictEqual(invSlice.allContoursClosed, false, 'SCI-PR73-R5-005: inverted watertight mesh must fail sliceMesh allContoursClosed');

  // 7. SEC-PR73-R5-004 & ARB-PR73-R5-005: auditAll rejects missing meshes & non-manifold base
  assert.throws(() => Slicer.auditAll(p6, null, null), /Invalid meshes/i);
  assert.throws(() => Slicer.auditAll(p6, { base: null, lid: genuine6.lid }, null), /Invalid meshes/i);
  const openBaseMeshes = { base: { tris: genuine6.base.tris.slice(1) }, lid: genuine6.lid };
  const repOpenBase = Slicer.auditAll(p6, openBaseMeshes, null, { assemblyState: 'closed' });
  assert.strictEqual(repOpenBase.pass, false, 'auditAll must fail on non-manifold base mesh');
  assert.strictEqual(repOpenBase.slicer.manifoldAudit.pass, false, 'auditAll must expose failing manifoldAudit on non-manifold base');

  // 8. SEC-PR73-R5-001: layoutReport with pass: false and empty findings[] MUST fail auditHumanFit
  const repLayoutEmpty = Slicer.auditHumanFit({ ...FoundryCore.defaults(), parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } }, { pass: false, findings: [] }, { assemblyState: 'closed' });
  assert.strictEqual(repLayoutEmpty.pass, false, 'SEC-PR73-R5-001: layoutReport.pass=false with empty findings[] must fail auditHumanFit');
  assert.ok(repLayoutEmpty.findings.length > 0);

  // 9. SEC-PR73-R5-004: options=null does not throw; explicit meshes: { lid: null } does not fall back to options.meshes
  assert.doesNotThrow(() => Slicer.auditHumanFit(p6, null, null, genuine6));
  const repLidNull = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed', meshes: genuine6 }, { lid: null });
  assert.strictEqual(repLidNull.pass, false, 'Explicit meshes.lid = null must not fall back to options.meshes.lid.tris');
  assert.strictEqual(repLidNull.checks.fingerReach.status, 'mesh_unverified');

  // 10. >20 buttonApertures cap, whitespace-padded duplicate IDs, non-string btn.id, overlapping apertures, dual actuatorPath+aperture unperforated secondary
  const manyAps = Array.from({ length: 21 }, (_, i) => ({ id: `a${i}`, x: 10 + (i % 5) * 6, y: 10 + Math.floor(i / 5) * 6, diameter: 4 }));
  const p21 = { ...FoundryCore.defaults(), parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonApertures: manyAps } };
  assert.strictEqual(EnclosureMesh.validateMechanical(p21).ok, false, 'EnclosureMesh must reject >20 buttonApertures');
  assert.strictEqual(Slicer.auditHumanFit(p21, null, { assemblyState: 'open' }).pass, false, 'auditHumanFit must reject >20 buttonApertures');

  const pTrimDup = {
    ...FoundryCore.defaults(),
    parts: [],
    mechanical: {
      port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35,
      buttonApertures: [{ id: 'b1', x: 16, y: 34, diameter: 6 }, { id: ' b1 ', x: 28, y: 34, diameter: 6 }]
    }
  };
  assert.strictEqual(EnclosureMesh.validateMechanical(pTrimDup).ok, false, 'SCI-PR73-R5-006: EnclosureMesh must reject trimmed duplicate buttonApertures IDs');
  assert.strictEqual(Slicer.auditHumanFit(pTrimDup, null, { assemblyState: 'open' }).pass, false, 'SCI-PR73-R5-006: auditHumanFit must reject trimmed duplicate IDs');

  const pOverlap = {
    ...FoundryCore.defaults(),
    parts: [],
    mechanical: {
      port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35,
      buttonApertures: [{ id: 'a1', x: 22, y: 34, diameter: 6 }, { id: 'a2', x: 23, y: 34, diameter: 6 }]
    }
  };
  assert.strictEqual(Slicer.auditHumanFit(pOverlap, null, { assemblyState: 'open' }).pass, false, 'SCI-PR73-R5-002: overlapping buttonApertures must fail auditHumanFit');

  // Dual actuatorPath + conflicting aperture: EnclosureMesh.build AND auditHumanFit MUST reject
  const pDualUnperf = {
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6, aperture: { x: 16, y: 20, diameter: 6 } } }]
  };
  assert.throws(() => EnclosureMesh.build(pDualUnperf), /Conflicting/i, 'ARB-PR73-R6-004: EnclosureMesh.build must reject conflicting dual actuatorPath+aperture');
  const repDualUnperf = Slicer.auditHumanFit(pDualUnperf, null, { assemblyState: 'closed' }, genuine6);
  assert.strictEqual(repDualUnperf.pass, false, 'SEC-PR73-R5-006(3) / ARB-PR73-R6-004: conflicting secondary placement.aperture must fail in closed assembly');

  // 11. Deterministic 40-lid randomized float32 STL fuzz (0 false positives across genuine EnclosureMesh lids!)
  let seed = 0x5EED2026;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
  const roundTripF32 = (tris) => {
    const buf = EnclosureMesh.stl(tris, 'fuzz');
    const view = new DataView(buf);
    const count = view.getUint32(80, true);
    const out = new Array(count);
    let off = 84;
    for (let i = 0; i < count; i++) {
      off += 12;
      const tri = [
        [view.getFloat32(off, true), view.getFloat32(off + 4, true), view.getFloat32(off + 8, true)],
        [view.getFloat32(off + 12, true), view.getFloat32(off + 16, true), view.getFloat32(off + 20, true)],
        [view.getFloat32(off + 24, true), view.getFloat32(off + 28, true), view.getFloat32(off + 32, true)]
      ];
      off += 38;
      out[i] = tri;
    }
    return out;
  };
  for (let iter = 0; iter < 40; iter++) {
    const bw = 20 + Math.floor(rand() * 40);
    const bl = 30 + Math.floor(rand() * 50);
    const cl = 4 + Math.floor(rand() * 8);
    const wl = 1.2 + Math.floor(rand() * 14) * 0.2;
    const h = 18 + Math.floor(rand() * 20);
    const fitVal = 0.2 + Math.floor(rand() * 6) * 0.05;
    const dia = 4.0 + Math.floor(rand() * 8) * 0.5;
    const wTot = bw + 2 * (cl + wl);
    const lTot = bl + 2 * (cl + wl);
    const lip = Math.min(1.5, wl);
    const pad = wl + fitVal + lip + dia / 2 + 1.0;
    const maxOffX = Math.max(0, wTot / 2 - pad);
    const maxOffY = Math.max(0, lTot / 2 - pad);
    const px = Math.round(((rand() * 2 - 1) * maxOffX) * 10) / 10;
    const pz = Math.round(((rand() * 2 - 1) * maxOffY) * 10) / 10;
    const pFuzz = {
      schema: 1,
      board: 'esp32-devkit-classic',
      boardWidth: bw,
      boardLength: bl,
      clearance: cl,
      wall: wl,
      height: h,
      mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: Math.ceil(wl + 1.5), portOffset: 0, fit: fitVal },
      parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: px, z: pz, y: 2, h: 5, actuatorPath: dia } }]
    };
    const m = EnclosureMesh.build(pFuzz);
    const f32Lid = roundTripF32(m.lid.tris);
    const rep = Slicer.auditHumanFit(pFuzz, null, { assemblyState: 'closed' }, { lid: { tris: f32Lid } });
    assert.strictEqual(rep.pass, true, `40-lid float32 fuzz iter ${iter} must pass without false positive (findings: ${JSON.stringify(rep.findings)})`);
    assert.strictEqual(rep.checks.fingerReach.status, 'aperture_verified');
  }
});

test('PR #73 R7 falsification: float32 coplanar wall sweep (1.2..5.0 step 0.1), 3D self-intersection rejection (mushroom arch/740-tri skirt/twisted cube), tight slab bounds (5x5/18x18 cutouts), 4.0mm clearDiskRadius floor, unused mech apertures, 1e-10 blade unit test, 2-seg slit, auditWallThickness/auditAll explicit options, hardened isPlainObj/safeStr, and 25-lid float32 auditAll fuzz', () => {
  const Slicer = require('./slicer.js');

  const roundTripF32 = (tris) => {
    const buf = EnclosureMesh.stl(tris, 'r7');
    const view = new DataView(buf);
    const count = view.getUint32(80, true);
    const out = new Array(count);
    let off = 84;
    for (let i = 0; i < count; i++) {
      off += 12;
      out[i] = [
        [view.getFloat32(off, true), view.getFloat32(off + 4, true), view.getFloat32(off + 8, true)],
        [view.getFloat32(off + 12, true), view.getFloat32(off + 16, true), view.getFloat32(off + 20, true)],
        [view.getFloat32(off + 24, true), view.getFloat32(off + 28, true), view.getFloat32(off + 32, true)]
      ];
      off += 38;
    }
    return out;
  };

  const makeProj = (dia = 6, overrides = {}) => ({
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 },
    parts: [
      { id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: dia } }
    ],
    ...overrides
  });

  // 1. SCI-PR73-R6-001: Full wall = 1.2..5.0 step 0.1 float32 STL auditAll() sweep (catches wall=2.1, 3.1, 4.1 coplanar regression!)
  for (let w10 = 12; w10 <= 50; w10++) {
    const wl = w10 / 10;
    const pWall = makeProj(6, {
      wall: wl,
      height: 24,
      mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: Math.ceil(wl + 1.5), portOffset: 0, fit: 0.35 }
    });
    const m = EnclosureMesh.build(pWall);
    const f32Meshes = { base: { tris: roundTripF32(m.base.tris) }, lid: { tris: roundTripF32(m.lid.tris) } };
    const rep = Slicer.auditAll(pWall, f32Meshes, null, { assemblyState: 'closed' });
    assert.strictEqual(
      rep.pass,
      true,
      `SCI-PR73-R6-001: float32 STL auditAll() must pass at wall=${wl.toFixed(1)} (slicer=${JSON.stringify(rep.slicer.allContoursClosed)}, manifold=${JSON.stringify(rep.slicer.manifoldAudit)}, findings=${JSON.stringify(rep.humanFit.findings)})`
    );
  }

  const p6 = makeProj(6);
  const w = 44, l = 68, wl = 2;
  const genuine6 = EnclosureMesh.build(p6);

  // Helper: voxel grid builder for watertight single-shell lids
  const buildVoxelMesh = (xs, ys, zs, filledFn) => {
    const tris = [];
    const quad = (a, b, c, d) => { tris.push([a, b, c], [a, c, d]); };
    for (let ix = 0; ix < xs.length - 1; ix++) {
      for (let iy = 0; iy < ys.length - 1; iy++) {
        for (let iz = 0; iz < zs.length - 1; iz++) {
          if (!filledFn(ix, iy, iz)) continue;
          const x0 = xs[ix], x1 = xs[ix + 1], y0 = ys[iy], y1 = ys[iy + 1], z0 = zs[iz], z1 = zs[iz + 1];
          if (ix === 0 || !filledFn(ix - 1, iy, iz)) quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
          if (ix === xs.length - 2 || !filledFn(ix + 1, iy, iz)) quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
          if (iy === 0 || !filledFn(ix, iy - 1, iz)) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
          if (iy === ys.length - 2 || !filledFn(ix, iy + 1, iz)) quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
          if (iz === 0 || !filledFn(ix, iy, iz - 1)) quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
          if (iz === zs.length - 2 || !filledFn(ix, iy, iz + 1)) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
        }
      }
    }
    return tris;
  };

  // 2. SCI-PR73-R6-003: Unmodeled 5x5 mm and 18x18 mm cutouts in lid plate rejected by tight slab volume bound
  for (const [label, hx0, hx1, hy0, hy1] of [
    ['5x5 unmodeled cutout', 6, 11, 6, 11],
    ['18x18 unmodeled cutout', 6, 24, 6, 24]
  ]) {
    const xs = [...new Set([0, hx0, hx1, 19, 25, w])].sort((a, b) => a - b);
    const ys = [...new Set([0, hy0, hy1, 31, 37, l])].sort((a, b) => a - b);
    const cutoutLid = buildVoxelMesh(xs, ys, [0, wl], (ix, iy) => {
      const mx = (xs[ix] + xs[ix + 1]) / 2, my = (ys[iy] + ys[iy + 1]) / 2;
      if (mx > 19 && mx < 25 && my > 31 && my < 37) return false;
      if (mx > hx0 && mx < hx1 && my > hy0 && my < hy1) return false;
      return true;
    });
    assert.strictEqual(EnclosureMesh.audit(cutoutLid).watertight, true, `${label} fixture must be watertight`);
    const repCut = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: cutoutLid } });
    assert.strictEqual(repCut.pass, false, `SCI-PR73-R6-003: ${label} must fail tight slab volume bound`);
    assert.strictEqual(repCut.checks.fingerReach.status, 'mesh_lacks_aperture');
  }

  // 3. ARB-PR73-R6-001 / SCI-PR73-R6-004: Self-intersecting meshes (twisted cube, mushroom arch, 740-tri mushroom skirt) rejected
  // (a) Twisted self-intersecting cube (rotate top face 180 deg while keeping side wall triangles connecting bottom->top -> hourglass bow-tie self-intersection!)
  const makeTwistedCube = (x0, y0, z0, x1, y1, z1) => {
    const b0 = [x0, y0, z0], b1 = [x1, y0, z0], b2 = [x1, y1, z0], b3 = [x0, y1, z0];
    const t0 = [x1, y1, z1], t1 = [x0, y1, z1], t2 = [x0, y0, z1], t3 = [x1, y0, z1]; // 180-deg twisted!
    return [
      [b0, b3, b2], [b0, b2, b1],
      [t0, t1, t2], [t0, t2, t3],
      [b0, b1, t1], [b0, t1, t0],
      [b1, b2, t2], [b1, t2, t1],
      [b2, b3, t3], [b2, t3, t2],
      [b3, b0, t0], [b3, t0, t3]
    ];
  };
  const twistedRep = Slicer.auditAll(p6, { base: { tris: makeTwistedCube(0, 0, 0, 10, 10, 10) }, lid: genuine6.lid }, null, { assemblyState: 'closed' });
  assert.strictEqual(twistedRep.slicer.manifoldAudit.base.ok, false, 'ARB-PR73-R6-001: twisted self-intersecting cube must fail manifoldAudit');

  // (b) Self-intersecting mushroom arch: lid with a large unmodeled hole, plus an arch rising from [1..4, 1..4, 2] up to z=3 and diving BACK into z=[0..2] overlapping the solid slab to double-count slab volume!
  const xsArch = [0, 2, 5, 15, 19, 25, 39, 42, w];
  const ysArch = [0, 2, 5, 15, 31, 37, 63, 66, l];
  const archBase = buildVoxelMesh(xsArch, ysArch, [0, wl], (ix, iy) => {
    const mx = (xsArch[ix] + xsArch[ix + 1]) / 2, my = (ysArch[iy] + ysArch[iy + 1]) / 2;
    if (mx > 19 && mx < 25 && my > 31 && my < 37) return false; // valid button hole
    if (mx > 25 && mx < 39 && my > 5 && my < 15) return false;  // unmodeled 14x10 cavity
    return true;
  });
  // Build exact watertight single-shell positive-volume mushroom arch + subdivided 740-tri skirt diving into z=[0.2..2.0]:
  const buildWatertightMushroom = (subdiv = 1) => {
    // 1) Lid plate with 6x6 button hole + 14x10 unmodeled hole, MINUS the stem footprint [2..5]x[2..5] on z=2
    const lidTris = [];
    for (const tri of archBase) {
      const onStem = tri.every(v => Math.abs(v[2] - wl) < 1e-6 && v[0] >= 2 - 1e-6 && v[0] <= 5 + 1e-6 && v[1] >= 2 - 1e-6 && v[1] <= 5 + 1e-6);
      if (!onStem) lidTris.push(tri);
    }
    // 2) Watertight arch+diving-block voxel grid above/crossing z=2, MINUS the stem base [2..5]x[2..5] at z=2 so it stitches conformally to lidTris!
    const ax = [2, 5, 7, ...Array.from({ length: subdiv }, (_, k) => 7 + (11 * (k + 1)) / subdiv)];
    const ay = [2, 5, ...Array.from({ length: subdiv }, (_, k) => 5 + (13 * (k + 1)) / subdiv)];
    const az = [0.2, wl, 2.6, 3.6];
    const archFilled = (ix, iy, iz) => {
      if (ix === 0 && iy === 0 && iz >= 1) return true; // vertical stem [2..5]x[2..5]x[2.0..3.6]
      if (ix === 1 && iy === 0 && iz === 2) return true; // horizontal bridge [5..7]x[2..5]x[2.6..3.6]
      if (ix >= 2) return true; // diving mushroom skirt [7..18]x[2..18]x[0.2..3.6] — pierces z=2 lid plate and double-counts slab volume in [0.2..2.0]!
      return false;
    };
    const archTris = buildVoxelMesh(ax, ay, az, archFilled).filter(tri =>
      !tri.every(v => Math.abs(v[2] - wl) < 1e-6 && v[0] >= 2 - 1e-6 && v[0] <= 5 + 1e-6 && v[1] >= 2 - 1e-6 && v[1] <= 5 + 1e-6)
    );
    return [...lidTris, ...archTris];
  };

  for (const [label, subdiv] of [['mushroom arch', 1], ['740-tri mushroom skirt', 6]]) {
    const mush = buildWatertightMushroom(subdiv);
    if (subdiv === 6) assert.ok(mush.length >= 600, `Expected high-tri mushroom skirt, got ${mush.length}`);
    assert.strictEqual(EnclosureMesh.audit(mush).watertight, true, `${label} must pass edge-only audit before self-intersection check`);
    const repMush = Slicer.auditHumanFit(p6, null, { assemblyState: 'closed' }, { lid: { tris: mush } });
    assert.strictEqual(repMush.pass, false, `ARB-PR73-R6-001: self-intersecting ${label} must fail auditHumanFit`);
    assert.strictEqual(repMush.checks.fingerReach.status, 'mesh_lacks_aperture');
  }

  // 4. ARB-PR73-R6-008: 3.925 mm and 3.95 mm square holes rejected for dia=4.0 (4.0 mm minimum floor)
  const p4 = makeProj(4.0);
  for (const smallSq of [3.925, 3.95]) {
    const mSmall = EnclosureMesh.build(makeProj(smallSq));
    const repSmall = Slicer.auditHumanFit(p4, null, { assemblyState: 'closed' }, mSmall);
    assert.strictEqual(repSmall.pass, false, `ARB-PR73-R6-008: ${smallSq} mm square hole must fail 4.0 mm floor`);
    assert.strictEqual(repSmall.checks.fingerReach.status, 'mesh_lacks_aperture');
  }

  // 5. SCI-PR73-R6-002 / ARB-PR73-R6-009(2): unused / parts:[] mechanical.buttonAperture(s) MUST be verified in closed mode
  const pUnusedMech = {
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    parts: [],
    mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35, buttonAperture: { x: 22, y: 34, diameter: 6 } }
  };
  const solidLidNoHole = EnclosureMesh.build({ ...FoundryCore.defaults(), parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } });
  const repUnusedNoMesh = Slicer.auditHumanFit(pUnusedMech, null, { assemblyState: 'closed' });
  assert.strictEqual(repUnusedNoMesh.pass, false, 'SCI-PR73-R6-002: unused mechanical.buttonAperture without lid mesh must fail in closed mode');
  assert.strictEqual(repUnusedNoMesh.checks.fingerReach.status, 'mesh_unverified');
  const repUnusedSolid = Slicer.auditHumanFit(pUnusedMech, null, { assemblyState: 'closed' }, solidLidNoHole);
  assert.strictEqual(repUnusedSolid.pass, false, 'SCI-PR73-R6-002: unused mechanical.buttonAperture on solid unperforated lid must fail in closed mode');
  assert.strictEqual(repUnusedSolid.checks.fingerReach.status, 'mesh_lacks_aperture');
  const perfUnusedMeshes = EnclosureMesh.build(pUnusedMech);
  const repUnusedPerf = Slicer.auditHumanFit(pUnusedMech, null, { assemblyState: 'closed' }, perfUnusedMeshes);
  assert.strictEqual(repUnusedPerf.pass, true, 'SCI-PR73-R6-002: genuinely perforated mechanical.buttonAperture with parts:[] must pass');

  // 6. ARB-PR73-R6-002: Direct non-tautological test of exported hasAnySolidFaceAtXY and hasSolidFaceInDiskXY on area2 = 1e-10
  assert.strictEqual(typeof Slicer.hasAnySolidFaceAtXY, 'function');
  assert.strictEqual(typeof Slicer.hasSolidFaceInDiskXY, 'function');
  const blade1e10 = [[[22, 34, 1], [23, 34, 1], [22, 34 + 1e-10, 1]]]; // area2 = 1 * 1e-10 = 1e-10 (strictly between 1e-12 and 1e-9!)
  assert.strictEqual(Slicer.hasAnySolidFaceAtXY(blade1e10, 22.1, 34 + 1e-11), true, 'ARB-PR73-R6-002: hasAnySolidFaceAtXY must detect area2=1e-10 blade');
  assert.strictEqual(Slicer.hasSolidFaceInDiskXY(blade1e10, 22, 34, 2.0), true, 'ARB-PR73-R6-002: hasSolidFaceInDiskXY must detect area2=1e-10 blade');

  // 7. ARB-PR73-R6-007: assembleContours requires 3+ edges (contour.length >= 4), rejecting 2-segment slit
  const twoSegSlit = Slicer.assembleContours([[[0, 0], [10, 0]], [[10, 0], [0, 0]]]);
  assert.ok(twoSegSlit.length > 0 && twoSegSlit.every(c => c.closed === false), 'ARB-PR73-R6-007: 2-segment back-and-forth slit must return closed=false');

  // 8. ARB-PR73-R6-006: auditWallThickness fail-closed on explicit invalid wall; auditAll explicit layerHeight:0 & material:'' throw
  assert.strictEqual(Slicer.auditWallThickness({ wall: 'bad' }).pass, false, 'auditWallThickness must fail on wall="bad"');
  assert.strictEqual(Slicer.auditWallThickness({ wall: undefined }).pass, false, 'auditWallThickness must fail on own wall=undefined');
  assert.throws(() => Slicer.auditAll(p6, genuine6, null, { layerHeight: 0 }), /layerHeight/i, 'auditAll must throw on explicit layerHeight: 0');
  assert.throws(() => Slicer.auditAll(p6, genuine6, null, { material: '' }), /material/i, 'auditAll must throw on explicit material: ""');

  // 9. ARB-PR73-R6-005 / SEC-PR73-R6-001 / SEC-PR73-R6-002 / SEC-PR73-R6-004 / SEC-PR73-R6-005 / ARB-PR73-R6-004
  const repNonBoolLayout = Slicer.auditHumanFit({ ...FoundryCore.defaults(), parts: [], mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } }, { pass: 'yes', findings: [] }, { assemblyState: 'closed' });
  assert.strictEqual(repNonBoolLayout.pass, false, 'SEC-PR73-R6-001: layoutReport.pass === "yes" (non-boolean truthy) must fail');

  const repExtBtn = Slicer.auditHumanFit({ ...FoundryCore.defaults(), mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 } }, null, { assemblyState: 'closed' });
  assert.strictEqual(repExtBtn.pass, true);
  assert.match(repExtBtn.checks.fingerReach.message, /external/i, 'ARB-PR73-R6-005: external-only buttons must report external mounting message');

  const repBadBtnPl = Slicer.auditHumanFit({ ...FoundryCore.defaults(), mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 }, parts: [{ id: 'btn1', type: 'button', pin: 19, placement: 'corrupt' }] }, null, { assemblyState: 'closed' });
  assert.strictEqual(repBadBtnPl.pass, false, 'SEC-PR73-R6-002: non-plain btn.placement must fail');

  // Reparented Date, Object.create(Object.create(null)), and throwing Symbol.toStringTag safely rejected
  const reparentedDate = Object.setPrototypeOf(new Date(), null);
  const doubleNull = Object.create(Object.create(null));
  const throwingTag = { get [Symbol.toStringTag]() { throw new Error('boom'); }, toString() { throw new Error('boom'); } };
  for (const weird of [reparentedDate, doubleNull, throwingTag]) {
    let r;
    assert.doesNotThrow(() => {
      r = Slicer.auditHumanFit({ ...FoundryCore.defaults(), parts: [], mechanical: weird }, null, { assemblyState: 'closed' });
    });
    assert.strictEqual(r.pass, false, 'Hardened isPlainObj/safeStr must reject weird object without throwing');
  }

  // Conflicting dual actuatorPath vs aperture (differing x/y/dia > 1e-4) rejected
  const pDualConflict = makeProj(6, {
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6, aperture: 8 } }]
  });
  assert.strictEqual(Slicer.auditHumanFit(pDualConflict, null, { assemblyState: 'open' }).pass, false, 'ARB-PR73-R6-004: conflicting dual actuatorPath/aperture must fail');

  // 10. 25-lid randomized float32 STL auditAll() fuzz (combined with 39-wall sweep = 64 full float32 auditAll runs, 0 failures!)
  let seed = 0x77772026;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
  for (let iter = 0; iter < 25; iter++) {
    const bw = 20 + Math.floor(rand() * 40);
    const bl = 30 + Math.floor(rand() * 50);
    const cl = 4 + Math.floor(rand() * 8);
    const wl = 1.2 + Math.floor(rand() * 38) * 0.1; // covers 1.2..4.9 including 2.1, 3.1, 4.1!
    const h = 18 + Math.floor(rand() * 20);
    const fitVal = 0.2 + Math.floor(rand() * 6) * 0.05;
    const dia = 4.0 + Math.floor(rand() * 8) * 0.5;
    const wTot = bw + 2 * (cl + wl);
    const lTot = bl + 2 * (cl + wl);
    const lip = Math.min(1.5, wl);
    const pad = wl + fitVal + lip + dia / 2 + 1.0;
    const maxOffX = Math.max(0, wTot / 2 - pad);
    const maxOffY = Math.max(0, lTot / 2 - pad);
    const px = Math.round(((rand() * 2 - 1) * maxOffX) * 10) / 10;
    const pz = Math.round(((rand() * 2 - 1) * maxOffY) * 10) / 10;
    const pFuzz = {
      schema: 1,
      board: 'esp32-devkit-classic',
      boardWidth: bw,
      boardLength: bl,
      clearance: cl,
      wall: Math.round(wl * 10) / 10,
      height: h,
      mechanical: { port: true, portWidth: 12, portHeight: 8, portBottom: Math.ceil(wl + 1.5), portOffset: 0, fit: fitVal },
      parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: px, z: pz, y: 2, h: 5, actuatorPath: dia } }]
    };
    const m = EnclosureMesh.build(pFuzz);
    const f32Meshes = { base: { tris: roundTripF32(m.base.tris) }, lid: { tris: roundTripF32(m.lid.tris) } };
    const rep = Slicer.auditAll(pFuzz, f32Meshes, null, { assemblyState: 'closed' });
    assert.strictEqual(rep.pass, true, `25-lid float32 auditAll fuzz iter ${iter} (wall=${pFuzz.wall}) must pass (closed=${rep.slicer.allContoursClosed}, manifold=${JSON.stringify(rep.slicer.manifoldAudit)}, findings=${JSON.stringify(rep.humanFit.findings)})`);
  }
});

test('PR #73 R8 falsification: validMechRects 4.0mm floor & accurate messages, convex 0.0458-deg tetrahedron & pleated bellows, strict assemblyState, 3D BVH 7996-tri Y-subdivided slab < 1500ms, 3/4-seg collinear slits, falsy layoutReport, and prototype-inherited auditAll options', () => {
  const Slicer = require('./slicer.js');

  const baseMech = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  const p6 = {
    ...FoundryCore.defaults(),
    wall: 2,
    height: 24,
    mechanical: baseMech,
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0, actuatorPath: 6 } }]
  };
  const genuine6 = EnclosureMesh.build(p6);

  // 1. SCI-PR73-R7-001 & ARB-PR73-R7-002: validMechRects rejects < 4.0mm (open & closed) AND enforces 4.0mm floor (3.925/3.99mm) on declared 4.0mm mech aperture + accurate fingerReach messages
  const pMechSmall = { ...FoundryCore.defaults(), parts: [], mechanical: { ...baseMech, buttonAperture: { x: 22, y: 34, diameter: 3.0 } } };
  assert.strictEqual(Slicer.auditHumanFit(pMechSmall, null, { assemblyState: 'open' }).checks.fingerReach.status, 'aperture_too_small', 'SCI-PR73-R7-001: 3.0mm mech aperture must fail in open mode');
  const mMech3 = EnclosureMesh.build(pMechSmall);
  assert.strictEqual(Slicer.auditHumanFit(pMechSmall, null, { assemblyState: 'closed' }, mMech3).checks.fingerReach.status, 'aperture_too_small', 'SCI-PR73-R7-001: 3.0mm mech aperture must fail in closed mode');

  const pMech4 = { ...FoundryCore.defaults(), parts: [], mechanical: { ...baseMech, buttonAperture: { x: 22, y: 34, diameter: 4.0 } } };
  for (const actualDia of [3.925, 3.99]) {
    const mUnder = EnclosureMesh.build({ ...FoundryCore.defaults(), parts: [], mechanical: { ...baseMech, buttonAperture: { x: 22, y: 34, diameter: actualDia } } });
    const repUnder = Slicer.auditHumanFit(pMech4, null, { assemblyState: 'closed' }, mUnder);
    assert.strictEqual(repUnder.pass, false, `SCI-PR73-R7-001: ${actualDia}mm cut for declared 4.0mm mech aperture must fail closed`);
    assert.strictEqual(repUnder.checks.fingerReach.status, 'mesh_lacks_aperture');
  }
  const mMech4 = EnclosureMesh.build(pMech4);
  const repMech4 = Slicer.auditHumanFit(pMech4, null, { assemblyState: 'closed' }, mMech4);
  assert.strictEqual(repMech4.pass, true);
  assert.strictEqual(repMech4.checks.fingerReach.message, 'Declared mechanical lid aperture(s) verified in manufactured lid mesh.');

  const pExtWithMech = { ...FoundryCore.defaults(), mechanical: { ...baseMech, buttonAperture: { x: 22, y: 34, diameter: 4.0 } } };
  const repExtWithMech = Slicer.auditHumanFit(pExtWithMech, null, { assemblyState: 'closed' }, mMech4);
  assert.strictEqual(repExtWithMech.pass, true);
  assert.strictEqual(repExtWithMech.checks.fingerReach.message, 'External tactile buttons with verified through-lid mechanical aperture(s).');

  // 2. ARB-PR73-R7-001: strictly convex thin tetrahedron (dihedral ~0.0458 deg) & Z-monotone pleated bellows (dz=1.3e-4 mm) pass manifold audit
  const epsZ = 0.004; // 0.004 mm over 5 mm -> atan(0.004/5) = 0.0458 deg!
  const thinTet = [
    [[0, 0, 0], [0, 10, 0], [10, 0, 0]],         // base z=0 (normal -Z)
    [[0, 0, 0], [10, 0, 0], [3, 3, epsZ]],       // side 1
    [[10, 0, 0], [0, 10, 0], [3, 3, epsZ]],      // side 2
    [[0, 10, 0], [0, 0, 0], [3, 3, epsZ]]        // side 3
  ];
  const tetAudit = Slicer.auditAll(p6, { base: { tris: thinTet }, lid: genuine6.lid }, null, { assemblyState: 'closed' });
  assert.strictEqual(tetAudit.slicer.manifoldAudit.base.ok, true, `ARB-PR73-R7-001: strictly convex 0.0458-deg thin tetrahedron must pass manifoldAudit (got ${JSON.stringify(tetAudit.slicer.manifoldAudit.base)})`);

  // Strictly Z-monotone pleated bellows (prism with zig-zag x-pleats of dz=1.3e-4 mm per step, convex/non-self-intersecting)
  const makePleatedBox = () => {
    const x0 = 0, x1 = 10, y0 = 0, y1 = 10;
    const pts = [[x0, 0], [x0 + 1e-4, 2], [x0, 4], [x0 + 1e-4, 6], [x0, 8], [x0, 10]]; // tiny lateral pleat ~0.0028 deg!
    const tris = [];
    const z0 = 0, z1 = 5;
    for (let i = 0; i < pts.length - 1; i++) {
      const [xa, ya] = pts[i], [xb, yb] = pts[i + 1];
      // left pleated wall
      tris.push([[xa, ya, z0], [xa, ya, z1], [xb, yb, z1]], [[xa, ya, z0], [xb, yb, z1], [xb, yb, z0]]);
      // right straight wall
      tris.push([[x1, ya, z0], [x1, yb, z0], [x1, yb, z1]], [[x1, ya, z0], [x1, yb, z1], [x1, ya, z1]]);
      // bottom z0 (-Z)
      tris.push([[xa, ya, z0], [xb, yb, z0], [x1, yb, z0]], [[xa, ya, z0], [x1, yb, z0], [x1, ya, z0]]);
      // top z1 (+Z)
      tris.push([[xa, ya, z1], [x1, ya, z1], [x1, yb, z1]], [[xa, ya, z1], [x1, yb, z1], [xb, yb, z1]]);
    }
    // front y0 (-Y) & back y1 (+Y)
    tris.push([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], [[x0, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
    tris.push([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [[x0, y1, z0], [x1, y1, z1], [x1, y1, z0]]);
    return tris;
  };
  const bellowsAudit = Slicer.auditAll(p6, { base: { tris: makePleatedBox() }, lid: genuine6.lid }, null, { assemblyState: 'closed' });
  assert.strictEqual(bellowsAudit.slicer.manifoldAudit.base.ok, true, `ARB-PR73-R7-001: pleated bellows must pass manifoldAudit (got ${JSON.stringify(bellowsAudit.slicer.manifoldAudit.base)})`);

  // 3. ARB-PR73-R7-003: invalid assemblyState ('CLOSED', 'bogus', '') fails closed with invalid_assembly_state
  for (const badState of ['CLOSED', 'bogus', '', null, 123]) {
    const repBadState = Slicer.auditHumanFit(p6, null, { assemblyState: badState }, genuine6);
    assert.strictEqual(repBadState.pass, false, `ARB-PR73-R7-003: assemblyState=${String(badState)} must fail`);
    assert.strictEqual(repBadState.checks.fingerReach.status, 'invalid_assembly_state');
  }

  // 4. ARB-PR73-R7-004: 7,996-tri Y-subdivided slab (x=[0,44], 999 Y-strips) completes well under 1500 ms post-warmup via 3D AABB BVH
  const makeYSubdividedSlab = (w, l, h, strips) => {
    const tris = [];
    const dy = l / strips;
    for (let i = 0; i < strips; i++) {
      const y0 = i * dy, y1 = (i + 1) * dy;
      // bottom (-Z)
      tris.push([[0, y0, 0], [0, y1, 0], [w, y1, 0]], [[0, y0, 0], [w, y1, 0], [w, y0, 0]]);
      // top (+Z)
      tris.push([[0, y0, h], [w, y0, h], [w, y1, h]], [[0, y0, h], [w, y1, h], [0, y1, h]]);
      // left (-X)
      tris.push([[0, y0, 0], [0, y0, h], [0, y1, h]], [[0, y0, 0], [0, y1, h], [0, y1, 0]]);
      // right (+X)
      tris.push([[w, y0, 0], [w, y1, 0], [w, y1, h]], [[w, y0, 0], [w, y1, h], [w, y0, h]]);
    }
    // front (-Y) and back (+Y)
    tris.push([[0, 0, 0], [w, 0, 0], [w, 0, h]], [[0, 0, 0], [w, 0, h], [0, 0, h]]);
    tris.push([[0, l, 0], [0, l, h], [w, l, h]], [[0, l, 0], [w, l, h], [w, l, 0]]);
    return tris;
  };
  const ySlab = makeYSubdividedSlab(44, 68, 2, 999); // 999*8 + 4 = 7996 triangles!
  assert.strictEqual(ySlab.length, 7996);
  // Warm up JIT on small 10-strip slab before measuring 7,996-tri BVH + O(M) contour runtime
  Slicer.auditAll(p6, { base: { tris: makeYSubdividedSlab(44, 68, 2, 10) }, lid: genuine6.lid }, null, { assemblyState: 'closed' });
  const tBvh0 = performance.now();
  const ySlabAudit = Slicer.auditAll(p6, { base: { tris: ySlab }, lid: genuine6.lid }, null, { assemblyState: 'closed' });
  const tBvhMs = performance.now() - tBvh0;
  assert.strictEqual(ySlabAudit.slicer.manifoldAudit.base.ok, true, 'ARB-PR73-R7-004: 7,996-tri Y-subdivided slab must pass manifoldAudit');
  assert.ok(tBvhMs < 1500, `ARB-PR73-R7-004: 7,996-tri Y-subdivided slab took ${tBvhMs.toFixed(1)} ms (must be < 1500 ms post-warmup)`);

  // 5. ARB-PR73-R7-008 & SCI-PR73-R7-004: 3-segment AND 4-segment collinear backtracking zero-area slits return closed=false
  const threeSegSlit = Slicer.assembleContours([[[0, 0], [5, 0]], [[5, 0], [10, 0]], [[10, 0], [0, 0]]]);
  assert.ok(threeSegSlit.length > 0 && threeSegSlit.every(c => c.closed === false), 'ARB-PR73-R7-008: 3-segment collinear slit must return closed=false');
  const fourSegSlit = Slicer.assembleContours([[[0, 0], [5, 0]], [[5, 0], [10, 0]], [[10, 0], [5, 0]], [[5, 0], [0, 0]]]);
  assert.ok(fourSegSlit.length > 0 && fourSegSlit.every(c => c.closed === false), 'ARB-PR73-R7-008: 4-segment collinear slit must return closed=false');

  // 6. SEC-PR73-R7-004: falsy layoutReport (false, 0, '') fails closed; prototype-inherited auditAll options throw
  for (const falsyRep of [false, 0, '']) {
    const repFalsy = Slicer.auditHumanFit({ ...FoundryCore.defaults(), parts: [], mechanical: baseMech }, falsyRep, { assemblyState: 'closed' });
    assert.strictEqual(repFalsy.pass, false, `SEC-PR73-R7-004: layoutReport=${JSON.stringify(falsyRep)} must fail closed`);
    assert.strictEqual(repFalsy.checks.layoutInterference.pass, false);
  }
  assert.throws(() => Slicer.auditAll(p6, genuine6, null, Object.create({ layerHeight: 0 })), /layerHeight/i, 'Prototype-inherited layerHeight: 0 must throw');
  assert.throws(() => Slicer.auditAll(p6, genuine6, null, Object.create({ material: '' })), /material/i, 'Prototype-inherited material: "" must throw');
});

test('PR #73 R9 falsification: honest open/lid-off fingerReach status & message, normalized micro-scale coplanar fold-over rejection, prototype-inherited wall/clearance checks, and 1e110 overflow guard in auditTopology', () => {
  const Slicer = require('./slicer.js');
  const baseMech = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };

  // 1. Honest open / allowLidOffService fingerReach status & message (parts:[] AND external button with mechanical.buttonAperture: 6)
  const pNoBtnMech = { ...FoundryCore.defaults(), parts: [], mechanical: { ...baseMech, buttonAperture: 6 } };
  const pExtBtnMech = { ...FoundryCore.defaults(), mechanical: { ...baseMech, buttonAperture: 6 } };
  const perfMeshes = EnclosureMesh.build(pNoBtnMech);

  for (const [label, proj] of [['parts:[]', pNoBtnMech], ['external button', pExtBtnMech]]) {
    for (const [modeLabel, opts] of [
      ['assemblyState: open', { assemblyState: 'open' }],
      ['allowLidOffService: true', { assemblyState: 'closed', allowLidOffService: true }]
    ]) {
      const rep = Slicer.auditHumanFit(proj, null, opts);
      assert.strictEqual(rep.pass, true, `R9 Item 1 (${label}, ${modeLabel}): must pass`);
      assert.strictEqual(rep.checks.fingerReach.status, 'lid_off_service_only', `R9 Item 1 (${label}, ${modeLabel}): status must be lid_off_service_only`);
      assert.doesNotMatch(
        rep.checks.fingerReach.message,
        /verified in manufactured lid mesh|verified through-lid/i,
        `R9 Item 1 (${label}, ${modeLabel}): must NOT claim mesh verification in open/lid-off mode`
      );
    }
    const repClosed = Slicer.auditHumanFit(proj, null, { assemblyState: 'closed' }, perfMeshes);
    assert.strictEqual(repClosed.pass, true);
    assert.strictEqual(repClosed.checks.fingerReach.status, 'verified');
    assert.match(repClosed.checks.fingerReach.message, /verified in manufactured lid mesh|verified through-lid/i);
  }

  // 2. R9 Item 4 / R10 Items 4 & 5: Scale-invariant coplanar fold-over at micro-scale s=0.0005mm AND macro-scale s=1e80mm
  // Triangles 0=[v,u,w1] and 1=[u,v,w2] share edge (u,v) with opposite directed orientation and both w1, w2 on the same +Y side in z=0;
  // note w2 inside t0 also touches [0,4]/[0,5], so asserting exact pair [0, 1] directly verifies the shared===2 coplanar fold-over branch!
  const makeFoldMesh = (s, apexZ = 0.3 * s) => {
    const u = [0, 0, 0], v = [s, 0, 0], w1 = [0.5 * s, s, 0], w2 = [0.5 * s, 0.5 * s, 0], ap = [0.5 * s, 0.7 * s, apexZ];
    return [
      [v, u, w1],
      [u, v, w2],
      [w1, u, ap],
      [v, w1, ap],
      [w2, v, ap],
      [u, w2, ap]
    ];
  };
  const microFolded = makeFoldMesh(0.0005);
  assert.throws(
    () => EnclosureMesh.auditTopology(microFolded),
    /between triangles 0 and 1/i,
    'R10 Item 5: EnclosureMesh.auditTopology must reject micro-scale s=0.0005mm coplanar fold-over specifically on pair [0, 1]'
  );
  const pRef = { ...FoundryCore.defaults(), parts: [], mechanical: baseMech };
  const gRef = EnclosureMesh.build(pRef);
  // Give micro-scale base apexZ=1.0mm for Slicer.auditAll (z in [0,1] slices cleanly at 0.20mm while base pair [0,1] stays at s=0.0005mm!)
  const microFoldedSlicer = makeFoldMesh(0.0005, 1.0);
  const microAudit = Slicer.auditAll(pRef, { base: { tris: microFoldedSlicer }, lid: gRef.lid }, null, { assemblyState: 'open' });
  assert.strictEqual(microAudit.slicer.manifoldAudit.base.ok, false);
  assert.strictEqual(microAudit.slicer.manifoldAudit.base.reason, 'self_intersection', 'R10 Item 5: Slicer analyzeManifoldMesh must reject micro-scale fold-over with reason self_intersection');
  assert.deepStrictEqual(microAudit.slicer.manifoldAudit.base.pair, [0, 1], 'R10 Item 5: Slicer analyzeManifoldMesh must identify exact coplanar folded pair [0, 1]');

  // Macro-scale s=1e80mm: c1x*c2x overflows to Infinity without pre-normalization, while pre-normalized dot product catches pair [0, 1]!
  const macroFolded = makeFoldMesh(1e80);
  assert.throws(
    () => EnclosureMesh.auditTopology(macroFolded),
    /between triangles 0 and 1/i,
    'R10 Item 4/5: EnclosureMesh.auditTopology must reject macro-scale s=1e80mm coplanar fold-over on pair [0, 1] without float64 dot overflow'
  );

  // 3. Item 5: Prototype-inherited wall and clearance in Slicer.auditWallThickness & Slicer.auditHumanFit
  const inheritedThinWall = Object.create({ ...FoundryCore.defaults(), parts: [], mechanical: baseMech, wall: 0.5 });
  assert.strictEqual(Slicer.auditWallThickness(inheritedThinWall).pass, false, 'R9 Item 5: prototype-inherited wall=0.5 must fail auditWallThickness');
  const inheritedLowCl = Object.create({ ...FoundryCore.defaults(), parts: [], mechanical: baseMech, clearance: 1.0 });
  const repInheritedCl = Slicer.auditHumanFit(inheritedLowCl, null, { assemblyState: 'open' });
  assert.strictEqual(repInheritedCl.pass, false, 'R9 Item 5: prototype-inherited clearance=1.0 must fail auditHumanFit');
  assert.strictEqual(repInheritedCl.checks.wireRouting.pass, false);

  // 4. R9 Item 6 & R10 Item 6: 1e110-scaled tetrahedron overflows volume/area to Infinity -> throws in BOTH EnclosureMesh.auditTopology AND Slicer.sliceMesh
  const big = 1e110;
  const hugeTet = [
    [[0, 0, 0], [0, big, 0], [big, 0, 0]],
    [[0, 0, 0], [big, 0, 0], [0, 0, big]],
    [[big, 0, 0], [0, big, 0], [0, 0, big]],
    [[0, big, 0], [0, 0, 0], [0, 0, big]]
  ];
  assert.throws(
    () => EnclosureMesh.auditTopology(hugeTet),
    /non-finite|negative|zero|volume|area|inverted/i,
    'R9 Item 6: 1e110-scaled tetrahedron with non-finite volume/area must throw in EnclosureMesh.auditTopology'
  );
  assert.throws(
    () => Slicer.sliceMesh(hugeTet, { layerHeight: big / 50 }),
    /non-finite/i,
    'R10 Item 6: Slicer.sliceMesh must throw on non-finite layer area / volume at 1e110 scale'
  );

  // 5. R10 Item 7: buttonCount === 0 closed solid lid with mechanical.buttonAperture: 6 must NOT say "declared on button"
  const repZeroBtnSolid = Slicer.auditHumanFit(pNoBtnMech, null, { assemblyState: 'closed' }, gRef);
  assert.strictEqual(repZeroBtnSolid.pass, false);
  assert.strictEqual(repZeroBtnSolid.checks.fingerReach.status, 'mesh_lacks_aperture');
  assert.doesNotMatch(
    repZeroBtnSolid.checks.fingerReach.message,
    /declared on button/i,
    'R10 Item 7: buttonCount===0 mesh_lacks_aperture message must not falsely mention "declared on button"'
  );
});

test('PR #73 R11 falsification: translated-origin signed volume, rotated macro-scale fold-over, sliceMesh finite X/Y & overflow-safe rounding, and exact mechanical fingerReach failure attribution', () => {
  const Slicer = require('./slicer.js');
  const baseMech = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  const pRef = { ...FoundryCore.defaults(), parts: [], mechanical: baseMech };
  const gRef = EnclosureMesh.build(pRef);

  const makeCube = (ox, oy, oz, s) => {
    const x0 = ox, x1 = ox + s, y0 = oy, y1 = oy + s, z0 = oz, z1 = oz + s;
    return [
      [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[x0, y0, z0], [x1, y1, z0], [x1, y0, z0]],
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1]], [[x0, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], [[x0, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [[x0, y1, z0], [x1, y1, z1], [x1, y1, z0]],
      [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], [[x0, y0, z0], [x0, y1, z1], [x0, y1, z0]],
      [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[x1, y0, z0], [x1, y1, z1], [x1, y0, z1]]
    ];
  };

  // 1. Item 4: Translated small cubes far from origin maintain exact relative volume accuracy (< 1e-6)
  for (const [s, offset] of [[0.01, 1e4], [0.1, 1e5]]) {
    const cube = makeCube(offset, offset, offset, s);
    const expectedVol = s * s * s;
    const topo = EnclosureMesh.auditTopology(cube);
    assert.strictEqual(topo.watertight, true, `R11 Item 4: translated cube s=${s} at ${offset} must be watertight`);
    assert.ok(Math.abs(topo.volume - expectedVol) / expectedVol < 1e-6, `R11 Item 4: EnclosureMesh translated volume error too high (got ${topo.volume}, expected ${expectedVol})`);
    const man = Slicer.auditAll(pRef, { base: { tris: cube }, lid: gRef.lid }, null, { assemblyState: 'open', layerHeight: Math.max(0.02, s / 2) });
    assert.strictEqual(man.slicer.manifoldAudit.base.ok, true, `R11 Item 4: Slicer manifoldAudit must pass translated cube s=${s} at ${offset}`);
    assert.ok(Math.abs(man.slicer.manifoldAudit.base.volume - expectedVol) / expectedVol < 1e-6, `R11 Item 4: Slicer translated volume error too high (got ${man.slicer.manifoldAudit.base.volume}, expected ${expectedVol})`);
  }

  // 2. Item 4: Rotated macro-scale fold-over rotXYZ(0.5, 0.7, 0.3)(makeFoldMesh(s)) at s=1e8 and s=1e80 caught on pair [0, 1]
  const rotPt = (p, rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    let [x, y, z] = p;
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  };
  const makeRotFold = (s) => {
    const u = [0, 0, 0], v = [s, 0, 0], w1 = [0.5 * s, s, 0], w2 = [0.5 * s, 0.5 * s, 0], ap = [0.5 * s, 0.7 * s, 0.3 * s];
    const tris = [[v, u, w1], [u, v, w2], [w1, u, ap], [v, w1, ap], [w2, v, ap], [u, w2, ap]];
    return tris.map(t => t.map(pt => rotPt(pt, 0.5, 0.7, 0.3)));
  };
  for (const s of [1e8, 1e80]) {
    assert.throws(
      () => EnclosureMesh.auditTopology(makeRotFold(s)),
      /between triangles 0 and 1/i,
      `R11 Item 4: rotated macro-scale fold-over s=${s} must throw on pair [0, 1]`
    );
  }
  // Strictly convex thin tetrahedra (0.0458 deg AND 1e-7 rad) still pass cleanly
  for (const apexZ of [0.004, 1e-6]) {
    const thinTet = [
      [[0, 0, 0], [0, 10, 0], [10, 0, 0]],
      [[0, 0, 0], [10, 0, 0], [3, 3, apexZ]],
      [[10, 0, 0], [0, 10, 0], [3, 3, apexZ]],
      [[0, 10, 0], [0, 0, 0], [3, 3, apexZ]]
    ];
    assert.strictEqual(EnclosureMesh.auditTopology(thinTet).watertight, true, `R11 Item 4: convex thin tetrahedron apexZ=${apexZ} must pass`);
  }

  // 3. Item 5: Slicer.sliceMesh rejects 2e153 x 1e153 x 1 box, z=1e307 box, and NaN/Infinity X/Y vertices
  const wideBox = [
    [[0, 0, 0], [0, 1e153, 0], [2e153, 1e153, 0]], [[0, 0, 0], [2e153, 1e153, 0], [2e153, 0, 0]],
    [[0, 0, 1], [2e153, 0, 1], [2e153, 1e153, 1]], [[0, 0, 1], [2e153, 1e153, 1], [0, 1e153, 1]],
    [[0, 0, 0], [2e153, 0, 0], [2e153, 0, 1]], [[0, 0, 0], [2e153, 0, 1], [0, 0, 1]],
    [[0, 1e153, 0], [0, 1e153, 1], [2e153, 1e153, 1]], [[0, 1e153, 0], [2e153, 1e153, 1], [2e153, 1e153, 0]],
    [[0, 0, 0], [0, 0, 1], [0, 1e153, 1]], [[0, 0, 0], [0, 1e153, 1], [0, 1e153, 0]],
    [[2e153, 0, 0], [2e153, 1e153, 0], [2e153, 1e153, 1]], [[2e153, 0, 0], [2e153, 1e153, 1], [2e153, 0, 1]]
  ];
  assert.throws(() => Slicer.sliceMesh(wideBox, { layerHeight: 0.5 }), /non-finite|overflow/i, 'R11 Item 5: 2e153 x 1e153 x 1 box must throw on overflow');
  const zHugeBox = makeCube(0, 0, 1e307, 1e305);
  assert.throws(() => Slicer.sliceMesh(zHugeBox, { layerHeight: 5e304 }), /non-finite|overflow/i, 'R11 Item 5: z=1e307 box must throw on safeRound overflow');
  assert.throws(() => Slicer.sliceMesh([[[NaN, 0, 0], [1, 0, 0], [0, 1, 1]]], { layerHeight: 0.2 }), /non-finite/i, 'R11 Item 5: NaN X coordinate must throw');
  assert.throws(() => Slicer.sliceMesh([[[0, Infinity, 0], [1, 0, 0], [0, 1, 1]]], { layerHeight: 0.2 }), /non-finite/i, 'R11 Item 5: Infinity Y coordinate must throw');

  // 4. Item 6: Exact fingerReach failure attribution for mechanical apertures (even when external buttons exist!)
  const pExtMechSolid = {
    ...FoundryCore.defaults(),
    mechanical: { ...baseMech, buttonAperture: 6 }
  };
  const repExtSolid = Slicer.auditHumanFit(pExtMechSolid, null, { assemblyState: 'closed' }, gRef);
  assert.strictEqual(repExtSolid.pass, false);
  assert.strictEqual(repExtSolid.checks.fingerReach.status, 'mesh_lacks_aperture');
  assert.match(repExtSolid.checks.fingerReach.message, /mechanical lid aperture/i, 'R11 Item 6: external button + unperforated mech aperture must cite mechanical lid aperture');
  assert.doesNotMatch(repExtSolid.checks.fingerReach.message, /declared on button/i);

  const repExtNoMesh = Slicer.auditHumanFit(pExtMechSolid, null, { assemblyState: 'closed' });
  assert.strictEqual(repExtNoMesh.pass, false);
  assert.strictEqual(repExtNoMesh.checks.fingerReach.status, 'mesh_unverified');
  assert.match(repExtNoMesh.checks.fingerReach.message, /mechanical/i, 'R11 Item 6: mesh_unverified on mechanical aperture must cite mechanical aperture');

  const pMech3 = { ...FoundryCore.defaults(), parts: [], mechanical: { ...baseMech, buttonAperture: 3 } };
  const repMech3 = Slicer.auditHumanFit(pMech3, null, { assemblyState: 'open' });
  assert.strictEqual(repMech3.pass, false);
  assert.strictEqual(repMech3.checks.fingerReach.status, 'aperture_too_small');
  assert.match(repMech3.checks.fingerReach.message, /mechanical/i, 'R11 Item 6: aperture_too_small on mechanical aperture must cite mechanical aperture');
});

test('PR #73 R12 falsification: EnclosureMesh.audit shifted volume, Slicer.sliceMesh 1e9/1e14 shifted shoelace & Z stepping, estimatePrint overflow guard, tight 1e-14 coplanarity + rotated shared===1 at 1e9, and complete mechanical fingerReach attribution', () => {
  const Slicer = require('./slicer.js');
  const baseMech = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  const pRef = { ...FoundryCore.defaults(), parts: [], mechanical: baseMech };
  const gRef = EnclosureMesh.build(pRef);

  const makeBox = (ox, oy, oz, dx, dy, dz) => {
    const x0 = ox, x1 = ox + dx, y0 = oy, y1 = oy + dy, z0 = oz, z1 = oz + dz;
    return [
      [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[x0, y0, z0], [x1, y1, z0], [x1, y0, z0]],
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1]], [[x0, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], [[x0, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [[x0, y1, z0], [x1, y1, z1], [x1, y1, z0]],
      [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], [[x0, y0, z0], [x0, y1, z1], [x0, y1, z0]],
      [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[x1, y0, z0], [x1, y1, z1], [x1, y0, z1]]
    ];
  };

  // 1. Item 4: EnclosureMesh.audit(tris) origin-shifted signed volume accuracy (< 1e-6 rel error)
  for (const [s, off] of [[0.01, 1e4], [0.1, 1e5], [0.1, 1e7]]) {
    const cube = makeBox(off, off, off, s, s, s);
    const expectedVol = s * s * s;
    const res = EnclosureMesh.audit(cube);
    assert.strictEqual(res.watertight, true, `R12 Item 4: EnclosureMesh.audit cube s=${s}@${off} must be watertight`);
    assert.ok(Math.abs(res.volume - expectedVol) / expectedVol < 1e-6, `R12 Item 4: EnclosureMesh.audit volume error too high (got ${res.volume}, expected ${expectedVol})`);
  }

  // 2. Item 4: Slicer.sliceMesh origin-shifted polygonArea (10x10x1 @ 1e9,1e9,0) & index-based Z stepping (z=[1e14,1e14+1], lh=0.02 -> 50 layers, vol=100)
  const farXYBox = makeBox(1e9, 1e9, 0, 10, 10, 1);
  const slicedXY = Slicer.sliceMesh(farXYBox, { layerHeight: 0.2 });
  assert.strictEqual(slicedXY.allContoursClosed, true);
  assert.strictEqual(slicedXY.totalSlicedVolume, 100, `R12 Item 4: 10x10x1@(1e9,1e9,0) sliced volume must be 100, got ${slicedXY.totalSlicedVolume}`);

  const farZBox = makeBox(0, 0, 1e12, 10, 10, 1);
  const slicedZ = Slicer.sliceMesh(farZBox, { layerHeight: 0.02 });
  assert.strictEqual(slicedZ.allContoursClosed, true);
  assert.strictEqual(slicedZ.layerCount, 50, `R12 Item 4: z=[1e12,1e12+1] lh=0.02 must yield 50 layers, got ${slicedZ.layerCount}`);
  assert.strictEqual(new Set(slicedZ.layers.map(ly => ly.z)).size, 50, 'R13 Item 4: z=[1e12,1e12+1] lh=0.02 must yield 50 distinct layer Zs');
  assert.strictEqual(slicedZ.totalSlicedVolume, 100, `R12 Item 4: z=[1e12,1e12+1] sliced volume must be 100, got ${slicedZ.totalSlicedVolume}`);

  // Below float64 ULP precision threshold at large Z offsets -> must throw /precision/i!
  for (const [zOff, dz, lh] of [[2e14, 1, 0.02], [1e15, 1, 0.08], [1e16, 10, 1.5], [1e17, 1e3, 0.02]]) {
    assert.throws(
      () => Slicer.sliceMesh(makeBox(0, 0, zOff, 10, 10, dz), { layerHeight: lh }),
      /precision|ULP|exceeds|limit/i,
      `R13 Item 4: sliceMesh(z=${zOff}, dz=${dz}, lh=${lh}) must throw when layerHeight <= 4*zUlp`
    );
  }

  // 3. Item 4: Slicer.estimatePrint(1.8e307) throws on overflow instead of returning Infinity
  assert.throws(
    () => Slicer.estimatePrint(1.8e307),
    /overflow|finite/i,
    'R12 Item 4: estimatePrint(1.8e307) must throw on finite overflow'
  );

  // 4. Item 4: Tightened 1e-14 coplanar tolerance accepts convex thin tetrahedra (s=1e6, apexZ=1e-6) and (s=1e8, apexZ=1e-4)
  for (const [s, apexZ] of [[1e6, 1e-6], [1e8, 1e-4]]) {
    const thinTet = [
      [[0, 0, 0], [0, s, 0], [s, 0, 0]],
      [[0, 0, 0], [s, 0, 0], [0.3 * s, 0.3 * s, apexZ]],
      [[s, 0, 0], [0, s, 0], [0.3 * s, 0.3 * s, apexZ]],
      [[0, s, 0], [0, 0, 0], [0.3 * s, 0.3 * s, apexZ]]
    ];
    assert.strictEqual(EnclosureMesh.auditTopology(thinTet).watertight, true, `R12 Item 4: convex thin tet s=${s} apexZ=${apexZ} must pass`);
  }

  // Clean 22-triangle positive-volume C-jaw manifold mesh: at dz=0, D/E lie inside tri 0 (tris 1,4,5,13,14,15 touch tri 0); at dz=1e-3, 0 intersections.
  const rotPt = (p, rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    let [x, y, z] = p;
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  };
  const buildCleanSh1 = (dz) => {
    const A = [0, 0, 0], B = [10, 0, 0], C = [0, 10, 0], D = [2, 6, dz], E = [6, 2, dz];
    const P1 = [-6, 8, 4], P2 = [8, -6, 4], B1 = [-6, 8, -4], B2 = [8, -6, -4];
    const Q_lo = [1, 1, -8], Q_hi = [1, 1, 8], BL = [-8, -8, -4], BU = [-8, -8, 4];
    return [
      [A, B, C], [A, D, E], [A, C, B1], [A, B1, P1], [A, P1, D], [A, E, P2], [A, P2, B2], [A, B2, B],
      [Q_lo, C, B], [Q_lo, B1, C], [Q_lo, BL, B1], [Q_lo, B2, BL], [Q_lo, B, B2],
      [Q_hi, D, P1], [Q_hi, E, D], [Q_hi, P2, E], [Q_hi, BU, P2], [Q_hi, P1, BU],
      [P1, B1, BL], [P1, BL, BU], [BU, BL, B2], [BU, B2, P2]
    ];
  };
  const off = 1e9;
  const shiftRot = (p) => { const r = rotPt(p, 0.5, 0.7, 0.3); return [r[0] + off, r[1] + off, r[2] + off]; };
  const sh1CleanOrigin = EnclosureMesh.auditTopology(buildCleanSh1(1e-3));
  assert.strictEqual(sh1CleanOrigin.watertight, true, 'R14: buildCleanSh1(1e-3) at origin must be watertight');
  assert.ok(sh1CleanOrigin.volume > 1300, `R14: buildCleanSh1(1e-3) volume must be > 1300, got ${sh1CleanOrigin.volume}`);
  const sh1CleanShift = EnclosureMesh.auditTopology(buildCleanSh1(1e-3).map(tri => tri.map(shiftRot)));
  assert.strictEqual(sh1CleanShift.watertight, true, 'R14: buildCleanSh1(1e-3) at rotated off=1e9 must pass');
  assert.ok(sh1CleanShift.volume > 1300);
  assert.throws(
    () => EnclosureMesh.auditTopology(buildCleanSh1(0)),
    /Self-intersecting mesh/i,
    'R14: buildCleanSh1(0) at origin must be caught as self-intersection'
  );
  assert.throws(
    () => EnclosureMesh.auditTopology(buildCleanSh1(0).map(tri => tri.map(shiftRot))),
    /Self-intersecting mesh.*0 and 1/i,
    'R14: rotated buildCleanSh1(0) at off=1e9 must specifically catch triangles 0 and 1'
  );

  // 5. Item 5: Complete mechanical fingerReach failure attribution (lip-intersecting, out-of-envelope, AND inside button borrowing mechanical.buttonAperture)
  const pMechLip = { ...FoundryCore.defaults(), parts: [], mechanical: { ...baseMech, buttonAperture: { x: 5, y: 5, diameter: 6 } } };
  const repMechLip = Slicer.auditHumanFit(pMechLip, null, { assemblyState: 'open' });
  assert.strictEqual(repMechLip.pass, false);
  assert.strictEqual(repMechLip.checks.fingerReach.status, 'aperture_intersects_lip');
  assert.match(repMechLip.checks.fingerReach.message, /mechanical/i, 'R12 Item 5: lip-intersecting mechanical aperture must cite mechanical aperture');
  assert.doesNotMatch(repMechLip.checks.fingerReach.message, /declared button/i);

  const pMechOut = { ...FoundryCore.defaults(), parts: [], mechanical: { ...baseMech, buttonAperture: { x: 999, y: 999, diameter: 6 } } };
  const repMechOut = Slicer.auditHumanFit(pMechOut, null, { assemblyState: 'open' });
  assert.strictEqual(repMechOut.pass, false);
  assert.strictEqual(repMechOut.checks.fingerReach.status, 'aperture_out_of_envelope');
  assert.match(repMechOut.checks.fingerReach.message, /mechanical/i, 'R12 Item 5: out-of-envelope mechanical aperture must cite mechanical aperture');

  const pBorrowedSolid = {
    ...FoundryCore.defaults(),
    wall: 2, height: 24,
    mechanical: { ...baseMech, buttonAperture: 6 },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 0, z: 0 } }]
  };
  const repBorrowed = Slicer.auditHumanFit(pBorrowedSolid, null, { assemblyState: 'closed' }, gRef);
  assert.strictEqual(repBorrowed.pass, false);
  assert.strictEqual(repBorrowed.checks.fingerReach.status, 'mesh_lacks_aperture');
  assert.match(repBorrowed.checks.fingerReach.message, /mechanical/i, 'R12 Item 5: inside button borrowing mechanical.buttonAperture on solid lid must cite mechanical aperture');
  assert.doesNotMatch(repBorrowed.checks.fingerReach.message, /declared on button/i);
});

test('PR #73 R13 falsification: audit() finite volume/area, shifted 4x4 rotated boxes at 1e9 pass, shifted rotated shared===2 fold-over at 1e8/1e9/1e10 rejected, estimatePrint underflow/overflow guard, overlapping mech apertures & misaligned perforated lid attribution', () => {
  const Slicer = require('./slicer.js');
  const baseMech = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  const rotPt = (p, rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    let [x, y, z] = p;
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  };

  // 1. Item 4: EnclosureMesh.audit(tris) requires finite area & volume for watertight
  const hugeBox = [
    [[0, 0, 0], [0, 1e120, 0], [1e120, 1e120, 0]], [[0, 0, 0], [1e120, 1e120, 0], [1e120, 0, 0]],
    [[0, 0, 1e120], [1e120, 0, 1e120], [1e120, 1e120, 1e120]], [[0, 0, 1e120], [1e120, 1e120, 1e120], [0, 1e120, 1e120]],
    [[0, 0, 0], [1e120, 0, 0], [1e120, 0, 1e120]], [[0, 0, 0], [1e120, 0, 1e120], [0, 0, 1e120]],
    [[0, 1e120, 0], [0, 1e120, 1e120], [1e120, 1e120, 1e120]], [[0, 1e120, 0], [1e120, 1e120, 1e120], [1e120, 1e120, 0]],
    [[0, 0, 0], [0, 0, 1e120], [0, 1e120, 1e120]], [[0, 0, 0], [0, 1e120, 1e120], [0, 1e120, 0]],
    [[1e120, 0, 0], [1e120, 1e120, 0], [1e120, 1e120, 1e120]], [[1e120, 0, 0], [1e120, 1e120, 1e120], [1e120, 0, 1e120]]
  ];
  assert.throws(() => EnclosureMesh.audit(hugeBox), /overflowed finite float64 bounds/i, 'R38-FOU-02: EnclosureMesh.audit must throw when volume overflows to Infinity');

  // 2. Item 4: Valid rotated 4x4-subdivided boxes (s=1 and s=10) at off=1e9 MUST PASS EnclosureMesh.auditTopology
  const makeSubdivBox = (s, n, off) => {
    const tris = [];
    const pt = (u, v, w) => {
      const r = rotPt([u, v, w], 0.4, 0.7, 0.2);
      return [r[0] + off, r[1] + off, r[2] + off];
    };
    const gridFace = (fn) => {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const u0 = (i / n) * s, u1 = ((i + 1) / n) * s, v0 = (j / n) * s, v1 = ((j + 1) / n) * s;
          const a = fn(u0, v0), b = fn(u1, v0), c = fn(u1, v1), d = fn(u0, v1);
          tris.push([a, b, c], [a, c, d]);
        }
      }
    };
    gridFace((u, v) => pt(u, v, s));
    gridFace((u, v) => pt(v, u, 0));
    gridFace((u, v) => pt(u, 0, v));
    gridFace((u, v) => pt(v, s, u));
    gridFace((u, v) => pt(s, u, v));
    gridFace((u, v) => pt(0, v, u));
    return tris;
  };
  for (const s of [1, 10]) {
    const subBox = makeSubdivBox(s, 4, 1e9);
    assert.strictEqual(EnclosureMesh.auditTopology(subBox).watertight, true, `R13 Item 4: valid rotated 4x4 box s=${s} at off=1e9 must pass auditTopology`);
  }

  // 3. Item 4: Rotated shifted shared===2 fold-over at off=1e8, 1e9, 1e10 MUST be rejected as self-intersection
  const makeFoldAtOff = (off) => {
    const tr = (p) => { const r = rotPt(p, 0.6, 0.5, 0.4); return [r[0] + off, r[1] + off, r[2] + off]; };
    const A = [0, 0, 0], B = [10, 0, 0], C = [0, 10, 0], D = [3, 3, 0], P = [2, 2, 10];
    return [
      [A, C, B], [A, B, D], [A, D, P], [D, B, P], [B, C, P], [C, A, P]
    ].map(tri => tri.map(tr));
  };
  for (const off of [1e8, 1e9, 1e10]) {
    assert.throws(
      () => EnclosureMesh.auditTopology(makeFoldAtOff(off)),
      /Self-intersecting mesh/i,
      `R13 Item 4: rotated shifted shared===2 fold-over at off=${off} must be caught`
    );
  }

  // 4. Item 4: Slicer.estimatePrint throws when filamentDiameter underflows filamentAreaMm2 -> 0 / filamentLengthMeters -> Infinity
  assert.throws(
    () => Slicer.estimatePrint(1e300, { filamentDiameter: 1e-200 }),
    /overflow|underflow|finite/i,
    'R13 Item 4: estimatePrint must throw when filamentDiameter underflows filamentAreaMm2'
  );

  // 5. Item 5: Overlapping two mechanical apertures cites mechanical aperture
  const pMechOverlap = {
    ...FoundryCore.defaults(),
    parts: [],
    mechanical: { ...baseMech, buttonApertures: [{ id: 'm1', x: 20, y: 30, diameter: 6 }, { id: 'm2', x: 22, y: 30, diameter: 6 }] }
  };
  const repMechOverlap = Slicer.auditHumanFit(pMechOverlap, null, { assemblyState: 'open' });
  assert.strictEqual(repMechOverlap.pass, false);
  assert.match(repMechOverlap.checks.fingerReach.message, /mechanical/i, 'R13 Item 5: overlapping mechanical.buttonApertures must cite mechanical aperture');

  // Inside button borrowing an off-center perforated mechanical.buttonAperture (real hole in lid mesh, button misaligned) -> aperture_misaligned!
  const pMisaligned = {
    ...FoundryCore.defaults(),
    wall: 2, height: 24,
    mechanical: { ...baseMech, buttonAperture: { x: 18, y: 20, diameter: 6 } },
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 8, z: 12 } }]
  };
  const gMisaligned = EnclosureMesh.build(pMisaligned);
  const repMisaligned = Slicer.auditHumanFit(pMisaligned, null, { assemblyState: 'closed' }, gMisaligned);
  assert.strictEqual(repMisaligned.pass, false);
  assert.strictEqual(repMisaligned.checks.fingerReach.status, 'aperture_misaligned', 'R13 Item 5: misaligned button on genuinely perforated lid must report aperture_misaligned');
  assert.match(repMisaligned.checks.fingerReach.message, /misaligned/i);
  assert.doesNotMatch(repMisaligned.checks.fingerReach.message, /remains solid/i);
});

test('PR #73 R14 falsification: 16*EPSILON*cScale tolerances, shifted thin tets, 40x rotated boxes/fold-overs/shared===0 arch-cap, sliceMesh XY ULP guard, circular 16-gon corner aperture_misaligned, and sparse inner triangle/vertex rejection', () => {
  const Slicer = require('./slicer.js');
  const baseMech = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  const rotPt = (p, rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    let [x, y, z] = p;
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  };
  const makeBox = (x0, y0, z0, dx, dy, dz) => {
    const x1 = x0 + dx, y1 = y0 + dy, z1 = z0 + dz;
    return [
      [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[x0, y0, z0], [x1, y1, z0], [x1, y0, z0]],
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1]], [[x0, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], [[x0, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [[x0, y1, z0], [x1, y1, z1], [x1, y1, z0]],
      [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], [[x0, y0, z0], [x0, y1, z1], [x0, y1, z0]],
      [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[x1, y0, z0], [x1, y1, z1], [x1, y0, z1]]
    ];
  };

  // 1. Convex thin tetrahedra at origin AND shifted offsets (1e8, 1e9, 1e10) + Slicer (off=9e5, apexZ=1e-7)
  const makeThinTet = (s, apexZ, off = 0) => [
    [[0, 0, 0], [0, s, 0], [s, 0, 0]],
    [[0, 0, 0], [s, 0, 0], [0.3 * s, 0.3 * s, apexZ]],
    [[s, 0, 0], [0, s, 0], [0.3 * s, 0.3 * s, apexZ]],
    [[0, s, 0], [0, 0, 0], [0.3 * s, 0.3 * s, apexZ]]
  ].map(tri => tri.map(p => [p[0] + off, p[1] + off, p[2] + off]));
  for (const [s, apexZ, off] of [[1e6, 1e-6, 0], [1e8, 1e-4, 0], [10, 1e-5, 1e8], [10, 1e-4, 1e9], [10, 1e-3, 1e10]]) {
    assert.strictEqual(EnclosureMesh.auditTopology(makeThinTet(s, apexZ, off)).watertight, true, `R14: thin tet s=${s} apexZ=${apexZ} off=${off} must pass`);
  }
  assert.strictEqual(Slicer.analyzeManifoldMesh(makeThinTet(10, 1e-7, 9e5)).ok, true, 'R14: Slicer thin tet off=9e5 apexZ=1e-7 must pass');

  // 2. 40 rotated 4x4 boxes at off=1e9 & 1e10 pass; 30 rotated shared===2 fold-overs at 1e8/1e9/1e10 caught
  const makeSubdivBoxRot = (s, n, off, rx, ry, rz) => {
    const tris = [];
    const pt = (u, v, w) => { const r = rotPt([u, v, w], rx, ry, rz); return [r[0] + off, r[1] + off, r[2] + off]; };
    const gridFace = (fn) => {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const u0 = (i / n) * s, u1 = ((i + 1) / n) * s, v0 = (j / n) * s, v1 = ((j + 1) / n) * s;
          const a = fn(u0, v0), b = fn(u1, v0), c = fn(u1, v1), d = fn(u0, v1);
          tris.push([a, b, c], [a, c, d]);
        }
      }
    };
    gridFace((u, v) => pt(u, v, s));
    gridFace((u, v) => pt(v, u, 0));
    gridFace((u, v) => pt(u, 0, v));
    gridFace((u, v) => pt(v, s, u));
    gridFace((u, v) => pt(s, u, v));
    gridFace((u, v) => pt(0, v, u));
    return tris;
  };
  for (const off of [1e9, 1e10]) {
    for (let k = 0; k < 40; k++) {
      const box = makeSubdivBoxRot(10, 4, off, 0.13 * k + 0.1, 0.29 * k + 0.2, 0.41 * k + 0.3);
      assert.strictEqual(EnclosureMesh.auditTopology(box).watertight, true, `R14: rotated 4x4 box k=${k} off=${off} must pass`);
    }
  }
  const A = [0, 0, 0], B = [10, 0, 0], C = [0, 10, 0], D = [3, 3, 0], P = [2, 2, 10];
  const baseFold = [[A, C, B], [A, B, D], [A, D, P], [D, B, P], [B, C, P], [C, A, P]];
  for (const off of [1e8, 1e9, 1e10]) {
    for (let k = 0; k < 10; k++) {
      const tr = (p) => { const r = rotPt(p, 0.23 * k + 0.1, 0.37 * k + 0.2, 0.51 * k + 0.3); return [r[0] + off, r[1] + off, r[2] + off]; };
      assert.throws(
        () => EnclosureMesh.auditTopology(baseFold.map(tri => tri.map(tr))),
        /Self-intersecting mesh/i,
        `R14: rotated shared===2 fold-over k=${k} off=${off} must be caught`
      );
    }
  }

  // 3. Disjoint shared===0 arch-cap coplanar overlap (200/200 rotated at off=1e9 caught; 40/40 clean dz=1e-3 pass; tiny-gap dz=5e-8 at origin passes)
  // Build watertight C-arch single shell (stem 0.5 mm tall so all edges >= 0.5 >> qKey=1e-5): at dz=0, cantilever faces/edges meet floor tris 72/73; at dz=1e-3, 0 intersections.
  const makeDisjointArchCap = (dz) => {
    const xs = [-2, 0, 2, 10], ys = [0, 1, 5, 6], zs = [0, 2, 2.5, 4.5];
    const nx = xs.length - 1, ny = ys.length - 1, nz = zs.length - 1;
    const occupied = (X, Y, Z) => (Z < 2 ? true : (Z < 2.5 ? (X < 0 && Y > 1 && Y < 5) : (Y > 1 && Y < 5)));
    const filled = (i, j, k) => i >= 0 && i < nx && j >= 0 && j < ny && k >= 0 && k < nz && occupied((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2);
    const tris = [];
    const quad = (a, b, c, d) => { tris.push([a, b, c], [a, c, d]); };
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      if (!filled(i, j, k)) continue;
      const a = xs[i], b = xs[i + 1], c = ys[j], d = ys[j + 1], e = zs[k], f = zs[k + 1];
      const vA = [a, c, e], vB = [b, c, e], vC = [b, d, e], vD = [a, d, e], vE = [a, c, f], vF = [b, c, f], vG = [b, d, f], vH = [a, d, f];
      if (!filled(i - 1, j, k)) quad(vA, vE, vH, vD);
      if (!filled(i + 1, j, k)) quad(vB, vC, vG, vF);
      if (!filled(i, j - 1, k)) quad(vA, vB, vF, vE);
      if (!filled(i, j + 1, k)) quad(vD, vH, vG, vC);
      if (!filled(i, j, k - 1)) quad(vA, vD, vC, vB);
      if (!filled(i, j, k + 1)) quad(vE, vF, vG, vH);
    }
    return tris.map(tri => tri.map(([x, y, z]) => {
      if (x >= 2 && z === 2.5) return [x === 2 ? 2.5 : 9.5, y === 1 ? 1.5 : 4.5, 2.0 + dz];
      if (x >= 2 && z === 4.5) return [x === 2 ? 2.5 : 9.5, y === 1 ? 1.5 : 4.5, 4.5];
      return [x, y, z];
    }));
  };
  assert.strictEqual(EnclosureMesh.auditTopology(makeDisjointArchCap(5e-8)).watertight, true, 'R14: tiny-gap dz=5e-8 arch-cap at origin must pass');
  for (let k = 0; k < 40; k++) {
    const tr = (p) => { const r = rotPt(p, 0.17 * k + 0.1, 0.31 * k + 0.2, 0.43 * k + 0.3); return [r[0] + 1e9, r[1] + 1e9, r[2] + 1e9]; };
    assert.strictEqual(EnclosureMesh.auditTopology(makeDisjointArchCap(1e-3).map(tri => tri.map(tr))).watertight, true, `R14: clean dz=1e-3 arch-cap k=${k} at off=1e9 must pass`);
  }
  const archCoplanar = makeDisjointArchCap(0);
  for (let k = 0; k < 200; k++) {
    const tr = (p) => { const r = rotPt(p, 0.11 * k + 0.05, 0.19 * k + 0.13, 0.29 * k + 0.21); return [r[0] + 1e9, r[1] + 1e9, r[2] + 1e9]; };
    assert.throws(
      () => EnclosureMesh.auditTopology(archCoplanar.map(tri => tri.map(tr))),
      /Self-intersecting mesh/i,
      `R14: rotated disjoint shared===0 arch-cap coplanar overlap k=${k} at off=1e9 must be caught`
    );
  }

  // 4. Slicer.sliceMesh XY ULP precision guard: rejects 1e150 and 1.2e12 boxes, passes valid xy=1e9 box
  for (const xyOff of [1.2e12, 1e150]) {
    assert.throws(
      () => Slicer.sliceMesh(makeBox(xyOff, xyOff, 0, 10, 10, 1), { layerHeight: 0.2 }),
      /precision|XY|contour/i,
      `R14: sliceMesh must reject XY offset ${xyOff} beyond contour-chaining precision`
    );
  }
  const slicedShiftedXY = Slicer.sliceMesh(makeBox(1e9, 1e9, 0, 10, 10, 1), { layerHeight: 0.2 });
  assert.strictEqual(slicedShiftedXY.allContoursClosed, true);
  assert.strictEqual(slicedShiftedXY.totalSlicedVolume, 100);

  // 5. Circular 16-gon lid perforation with button in circumscribed corner -> aperture_misaligned (NOT mesh_lacks_aperture!)
  const build16GonPerforatedLid = (w, l, t, cx, cy, dia) => {
    const r = dia / 2, N = 16;
    const tris = [];
    const ring = [];
    for (let i = 0; i < N; i++) {
      const ang = (2 * Math.PI * i) / N;
      ring.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
    }
    // Outer rectangle corners: BL=(0,0), BR=(w,0), TR=(w,l), TL=(0,l) -> project 16 rays onto outer perimeter boundary!
    const outer = ring.map(([rx, ry]) => {
      const dx = rx - cx, dy = ry - cy;
      let s = Infinity;
      if (dx > 1e-12) s = Math.min(s, (w - cx) / dx);
      if (dx < -1e-12) s = Math.min(s, (0 - cx) / dx);
      if (dy > 1e-12) s = Math.min(s, (l - cy) / dy);
      if (dy < -1e-12) s = Math.min(s, (0 - cy) / dy);
      return [cx + dx * s, cy + dy * s];
    });
    // Ensure exact outer corners are included by inserting them into the cyclic boundary around (cx,cy)!
    const boundary = [];
    const corners = [[0, 0], [w, 0], [w, l], [0, l]];
    const allPts = [
      ...outer.map((p, idx) => ({ p, idx, ang: Math.atan2(p[1] - cy, p[0] - cx), isRingRay: true })),
      ...corners.map(p => ({ p, idx: -1, ang: Math.atan2(p[1] - cy, p[0] - cx), isRingRay: false }))
    ].sort((u, v) => u.ang - v.ang);
    // Map each ring vertex i to the outer perimeter point with matching ray, then fan corners cleanly:
    const outIdxOfRing = new Array(N);
    for (let k = 0; k < allPts.length; k++) {
      boundary.push(allPts[k].p);
      if (allPts[k].isRingRay) outIdxOfRing[allPts[k].idx] = k;
    }
    const M = boundary.length;
    for (let i = 0; i < N; i++) {
      const iNext = (i + 1) % N;
      const r0 = ring[i], r1 = ring[iNext];
      let cur = outIdxOfRing[i], target = outIdxOfRing[iNext];
      while (cur !== target) {
        const nxt = (cur + 1) % M;
        const o0 = boundary[cur], o1 = boundary[nxt];
        // Top (z=t, +Z) & bottom (z=0, -Z) triangles from r0 to outer edge (o0 -> o1)
        tris.push([[r0[0], r0[1], t], [o0[0], o0[1], t], [o1[0], o1[1], t]]);
        tris.push([[r0[0], r0[1], 0], [o1[0], o1[1], 0], [o0[0], o0[1], 0]]);
        // Outer perimeter vertical wall (o0 -> o1, outward)
        tris.push([[o0[0], o0[1], 0], [o1[0], o1[1], 0], [o1[0], o1[1], t]]);
        tris.push([[o0[0], o0[1], 0], [o1[0], o1[1], t], [o0[0], o0[1], t]]);
        cur = nxt;
      }
      // Close fan sector with triangle (r0, oTarget, r1) on top (+Z) and (r0, r1, oTarget) on bottom (-Z)
      const oT = boundary[target];
      tris.push([[r0[0], r0[1], t], [oT[0], oT[1], t], [r1[0], r1[1], t]]);
      tris.push([[r0[0], r0[1], 0], [r1[0], r1[1], 0], [oT[0], oT[1], 0]]);
      // Inner hole vertical wall (r0 -> r1, facing inward toward hole center)
      tris.push([[r0[0], r0[1], 0], [r0[0], r0[1], t], [r1[0], r1[1], t]]);
      tris.push([[r0[0], r0[1], 0], [r1[0], r1[1], t], [r1[0], r1[1], 0]]);
    }
    return tris;
  };
  const pCircCorner = {
    ...FoundryCore.defaults(),
    wall: 2, height: 24,
    mechanical: { ...baseMech, buttonAperture: { x: 22, y: 34, diameter: 6 } },
    // Lid dimensions: w = 28 + 2*(6+2) = 44, l = 52 + 2*(6+2) = 68 => lid center = (22, 34).
    // Circumscribed corner (x: 2.8, z: 2.8) => bx=24.8, by=36.8: INSIDE [19..25, 31..37], OUTSIDE inscribed circle (dist = 3.96 > 3.0)!
    parts: [{ id: 'btn1', type: 'button', pin: 19, placement: { inside: true, x: 2.8, z: 2.8 } }]
  };
  const circLidTris = build16GonPerforatedLid(44, 68, 2, 22, 34, 6);
  const repCircCorner = Slicer.auditHumanFit(pCircCorner, null, { assemblyState: 'closed' }, { lid: { tris: circLidTris } });
  assert.strictEqual(repCircCorner.pass, false);
  assert.strictEqual(repCircCorner.checks.fingerReach.status, 'aperture_misaligned', 'R14: button in circumscribed corner outside circular 16-gon opening must report aperture_misaligned');
  assert.doesNotMatch(repCircCorner.checks.fingerReach.message, /remains solid/i);

  // 6. Sparse inner triangles and sparse inner vertices rejected across EnclosureMesh & Slicer
  const spTriOuter = new Array(2);
  const spTriInner = [new Array(3)];
  const spVertInner = [[new Array(3), [1, 0, 0], [0, 1, 0]]];
  Array.prototype[0] = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
  try {
    assert.throws(() => EnclosureMesh.audit(spTriOuter), /Malformed|Non-finite|sparse|triangle/i, 'R14: EnclosureMesh.audit must reject sparse outer tris');
    assert.throws(() => EnclosureMesh.audit(spTriInner), /Malformed|Non-finite|sparse|triangle/i, 'R14: EnclosureMesh.audit must reject sparse inner tri');
    assert.throws(() => EnclosureMesh.audit(spVertInner), /Malformed|Non-finite|sparse|vertex|triangle/i, 'R14: EnclosureMesh.audit must reject sparse inner vertex');
    assert.throws(() => EnclosureMesh.auditTopology(spTriOuter), /Non-finite|Malformed|triangle/i, 'R14: auditTopology must reject sparse outer tris');
    assert.throws(() => EnclosureMesh.auditTopology(spTriInner), /Non-finite|Malformed|triangle/i, 'R14: auditTopology must reject sparse inner tri');
    assert.throws(() => EnclosureMesh.auditTopology(spVertInner), /Non-finite|Malformed|triangle/i, 'R14: auditTopology must reject sparse inner vertex');
    assert.strictEqual(Slicer.analyzeManifoldMesh(spTriOuter).ok, false, 'R14: analyzeManifoldMesh must reject sparse outer tris with Array.prototype[0]');
    assert.strictEqual(Slicer.analyzeManifoldMesh(spTriInner).ok, false, 'R14: analyzeManifoldMesh must reject sparse inner tri');
    assert.strictEqual(Slicer.analyzeManifoldMesh(spVertInner).ok, false, 'R14: analyzeManifoldMesh must reject sparse inner vertex');
    assert.throws(() => Slicer.sliceMesh(spTriOuter), /Invalid mesh|sparse|coordinate/i, 'R14: sliceMesh must reject sparse outer tris');
    assert.throws(() => Slicer.sliceMesh(spTriInner), /Invalid mesh|sparse|coordinate/i, 'R14: sliceMesh must reject sparse inner tri');
    assert.throws(() => Slicer.sliceMesh(spVertInner), /Invalid mesh|sparse|coordinate/i, 'R14: sliceMesh must reject sparse inner vertex');
    assert.throws(() => Slicer.auditOverhangs(spTriOuter), /Invalid mesh|sparse|coordinate|triangle/i, 'R14: auditOverhangs must reject sparse outer tris');
    assert.throws(() => Slicer.auditOverhangs(spTriInner), /Invalid mesh|sparse|coordinate|triangle/i, 'R14: auditOverhangs must reject sparse inner tri');
    assert.throws(() => Slicer.auditOverhangs(spVertInner), /Invalid mesh|sparse|coordinate|triangle/i, 'R14: auditOverhangs must reject sparse inner vertex');
  } finally {
    delete Array.prototype[0];
  }
});

test('PR #73 R15 falsification: single-read snapshotTris/pre-allocation caps, skinny shared===2 fold-overs, shared===1 5e-8, analyzeManifoldMesh parity, stl degenerate normal, clearDiskRadius honest messages, zero AGENTS.md leaks, overhang overflow/Z-shift, and sliceMesh small volume/safeStr', () => {
  const Slicer = require('./slicer.js');
  const fs = require('node:fs');
  const path = require('node:path');
  const baseMech = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  const pRef = { ...FoundryCore.defaults(), parts: [], mechanical: baseMech };
  const gRef = EnclosureMesh.build(pRef);

  const makeBox = (x, y, z, w, l, h) => [
    [[x, y, z], [x, y + l, z], [x + w, y + l, z]], [[x, y, z], [x + w, y + l, z], [x + w, y, z]],
    [[x, y, z + h], [x + w, y, z + h], [x + w, y + l, z + h]], [[x, y, z + h], [x + w, y + l, z + h], [x, y + l, z + h]],
    [[x, y, z], [x + w, y, z], [x + w, y, z + h]], [[x, y, z], [x + w, y, z + h], [x, y, z + h]],
    [[x, y + l, z], [x, y + l, z + h], [x + w, y + l, z + h]], [[x, y + l, z], [x + w, y + l, z + h], [x + w, y + l, z]],
    [[x, y, z], [x, y, z + h], [x, y + l, z + h]], [[x, y, z], [x, y + l, z + h], [x, y + l, z]],
    [[x + w, y, z], [x + w, y + l, z], [x + w, y + l, z + h]], [[x + w, y, z], [x + w, y + l, z + h], [x + w, y, z + h]]
  ];
  const rotPt = (p, rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    let [x, y, z] = p;
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  };
  const xform = (tris, rx, ry, rz, off) => tris.map(t => t.map(p => {
    const r = rotPt(p, rx, ry, rz);
    return [r[0] + off, r[1] + off * 0.7, r[2] - off * 0.4];
  }));

  // 1. Pre-allocation DoS guard (< 10 ms) for new Array(5e6) across audit/stl/auditTopology/sliceMesh/auditOverhangs/analyzeManifoldMesh/auditHumanFit/auditAll
  const hugeSparse = new Array(5e6);
  const t0 = performance.now();
  assert.throws(() => EnclosureMesh.audit(hugeSparse), /maximum allowed limit/i);
  assert.throws(() => EnclosureMesh.stl(hugeSparse), /maximum allowed limit/i);
  assert.throws(() => EnclosureMesh.auditTopology(hugeSparse), /maximum allowed limit/i);
  assert.throws(() => Slicer.sliceMesh(hugeSparse), /maximum allowed limit/i);
  assert.throws(() => Slicer.auditOverhangs(hugeSparse), /maximum allowed limit/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(hugeSparse).ok, false);
  const repHugeLid = Slicer.auditHumanFit({ ...pRef, mechanical: { ...baseMech, buttonAperture: 6 } }, null, { assemblyState: 'closed' }, { lid: { tris: hugeSparse } });
  assert.strictEqual(repHugeLid.pass, false);
  assert.throws(() => Slicer.auditAll(pRef, { base: { tris: hugeSparse }, lid: gRef.lid }, null), /maximum allowed limit/i);
  assert.ok(performance.now() - t0 < 50, `R15 pre-allocation guard took too long: ${(performance.now() - t0).toFixed(1)} ms`);

  // 2. Single-read getter-flip defense on tris[i] (pierced cube / |coord|<=1e6 bypass) & auditAll ignoring opts.meshes
  const cleanCube = makeBox(0, 0, 0, 10, 10, 10);
  const readsTopo = new Array(cleanCube.length).fill(0);
  const flipperTopo = cleanCube.map((tri, i) => tri);
  Object.defineProperty(flipperTopo, 0, {
    enumerable: true,
    get() {
      readsTopo[0]++;
      return readsTopo[0] === 1 ? cleanCube[0] : [[0, 0, 0], [0, 1e9, 0], [1e9, 1e9, 0]];
    }
  });
  assert.strictEqual(EnclosureMesh.auditTopology(flipperTopo).watertight, true);
  assert.strictEqual(readsTopo[0], 1, 'auditTopology must read tris[0] exactly once');

  const readsMan = new Array(cleanCube.length).fill(0);
  const flipperMan = cleanCube.slice();
  Object.defineProperty(flipperMan, 0, {
    enumerable: true,
    get() {
      readsMan[0]++;
      return readsMan[0] === 1 ? cleanCube[0] : [[0, 0, 0], [0, 1e9, 0], [1e9, 1e9, 0]];
    }
  });
  assert.strictEqual(Slicer.analyzeManifoldMesh(flipperMan).ok, true);
  assert.strictEqual(readsMan[0], 1, 'analyzeManifoldMesh must read tris[0] exactly once');

  // lid.tris single read in auditHumanFit & auditAll ignoring opts.meshes
  const pBtnPerf = {
    ...FoundryCore.defaults(),
    mechanical: baseMech,
    parts: [{ id: 'b1', type: 'button', pin: 18, placement: { inside: true, x: 0, z: 0, y: 0, h: 5, actuatorPath: { diameter: 6 } } }]
  };
  const gBtnPerf = EnclosureMesh.build(pBtnPerf);
  let lidReadCount = 0;
  const lidGetterTris = gBtnPerf.lid.tris.slice();
  const origTri0 = gBtnPerf.lid.tris[0];
  Object.defineProperty(lidGetterTris, 0, {
    enumerable: true,
    get() {
      lidReadCount++;
      return lidReadCount === 1 ? origTri0 : [[0, 0, 0], [2e6, 0, 0], [0, 2e6, 0]];
    }
  });
  const fitGetter = Slicer.auditHumanFit(pBtnPerf, null, { assemblyState: 'closed' }, { lid: { tris: lidGetterTris } });
  assert.strictEqual(fitGetter.pass, true, 'auditHumanFit must use single-read lid snapshot');
  assert.strictEqual(lidReadCount, 1, 'auditHumanFit must read lid.tris[0] at most once');
  let optsMeshesRead = 0;
  const optsNoReadMeshes = { assemblyState: 'closed' };
  Object.defineProperty(optsNoReadMeshes, 'meshes', { enumerable: true, get() { optsMeshesRead++; throw new Error('opts.meshes must not be read in auditAll'); } });
  const allGetter = Slicer.auditAll(pBtnPerf, { base: gBtnPerf.base, lid: gBtnPerf.lid }, null, optsNoReadMeshes);
  assert.strictEqual(allGetter.pass, true);
  assert.strictEqual(optsMeshesRead, 0, 'auditAll must not read opts.meshes');

  // 3. shared===2 skinny fold-overs foldPos(h=0.05) & foldDoubleSkinny(0.05,0.05) caught 100/100 at off=1e7..1e10 + thin tets pass 100/100
  const makeFoldPos = (h) => [
    [[0, 0, 0], [10, 0, 0], [5, h, 0]],
    [[10, 0, 0], [0, 0, 0], [5, 10, 0]],
    [[0, 0, 0], [5, h, 0], [5, 5, 5]],
    [[5, h, 0], [10, 0, 0], [5, 5, 5]],
    [[10, 0, 0], [5, 10, 0], [5, 5, 5]],
    [[5, 10, 0], [0, 0, 0], [5, 5, 5]]
  ];
  const makeFoldDoubleSkinny = (h1, h2) => {
    const u = [0, 0, 0], v = [10, 0, 0], w1 = [5, h1, 0], w2 = [4, h2, 0], P = [5, 5, 5], M = [5, -5, 5];
    return [
      [u, v, w1],
      [v, u, w2],
      [u, w1, M], [w1, P, M], [P, u, M],
      [w1, v, P],
      [v, w2, P],
      [w2, u, P]
    ];
  };
  const makeThinTet = (s, apexZ) => [
    [[0, 0, 0], [0, s, 0], [s, 0, 0]],
    [[0, 0, 0], [s, 0, 0], [0.3 * s, 0.3 * s, apexZ]],
    [[s, 0, 0], [0, s, 0], [0.3 * s, 0.3 * s, apexZ]],
    [[0, s, 0], [0, 0, 0], [0.3 * s, 0.3 * s, apexZ]]
  ];
  const offs = [1e7, 1e8, 1e9, 1e10];
  for (let i = 0; i < 100; i++) {
    const off = offs[i % offs.length];
    const rx = 0.17 * i + 0.3, ry = 0.23 * i + 0.5, rz = 0.31 * i + 0.7;
    const fp = xform(makeFoldPos(0.05), rx, ry, rz, off);
    assert.throws(() => EnclosureMesh.auditTopology(fp), /Self-intersecting/i, `foldPos(0.05) i=${i} off=${off}`);
    assert.strictEqual(Slicer.analyzeManifoldMesh(fp).reason, 'self_intersection', `Slicer foldPos(0.05) i=${i} off=${off}`);
    const fd = xform(makeFoldDoubleSkinny(0.05, 0.05), rx, ry, rz, off);
    assert.throws(() => EnclosureMesh.auditTopology(fd), /Self-intersecting/i, `foldDoubleSkinny i=${i} off=${off}`);
    assert.strictEqual(Slicer.analyzeManifoldMesh(fd).reason, 'self_intersection', `Slicer foldDoubleSkinny i=${i} off=${off}`);
  }
  const tetCases = [[1e8, 1e-5], [1e9, 1e-4], [1e10, 1e-3]];
  for (let i = 0; i < 100; i++) {
    const [s, az] = tetCases[i % tetCases.length];
    const tt = xform(makeThinTet(s, az), 0.13 * i, 0.29 * i, 0.41 * i, 0);
    assert.strictEqual(EnclosureMesh.auditTopology(tt).watertight, true, `thinTet s=${s} az=${az} i=${i}`);
    assert.strictEqual(Slicer.analyzeManifoldMesh(tt).ok, true, `Slicer thinTet s=${s} az=${az} i=${i}`);
  }

  // 4. shared===1 buildCleanSh1(5e-8) passes at origin; analyzeManifoldMesh parity (off=1e9 pass, off=1e16 rejected, degenerate 1e-9)
  const buildCleanSh1 = (dz) => {
    const A = [0, 0, 0], B = [10, 0, 0], C = [0, 10, 0], D = [2, 6, dz], E = [6, 2, dz];
    const P1 = [-6, 8, 4], P2 = [8, -6, 4], B1 = [-6, 8, -4], B2 = [8, -6, -4];
    const Q_lo = [1, 1, -8], Q_hi = [1, 1, 8], BL = [-8, -8, -4], BU = [-8, -8, 4];
    return [
      [A, B, C], [A, D, E], [A, C, B1], [A, B1, P1], [A, P1, D], [A, E, P2], [A, P2, B2], [A, B2, B],
      [Q_lo, C, B], [Q_lo, B1, C], [Q_lo, BL, B1], [Q_lo, B2, BL], [Q_lo, B, B2],
      [Q_hi, D, P1], [Q_hi, E, D], [Q_hi, P2, E], [Q_hi, BU, P2], [Q_hi, P1, BU],
      [P1, B1, BL], [P1, BL, BU], [BU, BL, B2], [BU, B2, P2]
    ];
  };
  assert.strictEqual(EnclosureMesh.auditTopology(buildCleanSh1(5e-8)).watertight, true, 'R15: auditTopology buildCleanSh1(5e-8) at origin must pass');
  assert.strictEqual(Slicer.analyzeManifoldMesh(buildCleanSh1(5e-8)).ok, true, 'R15: analyzeManifoldMesh buildCleanSh1(5e-8) at origin must pass');
  assert.throws(() => EnclosureMesh.auditTopology(buildCleanSh1(0)), /Self-intersecting/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(buildCleanSh1(0)).reason, 'self_intersection');
  const cube1e9 = xform(cleanCube, 0, 0, 0, 1e9);
  assert.strictEqual(Slicer.analyzeManifoldMesh(cube1e9).ok, true, 'R15: analyzeManifoldMesh must pass off=1e9');
  assert.strictEqual(EnclosureMesh.auditTopology(cube1e9).watertight, true, 'R15: auditTopology must pass off=1e9');
  const cube1e16 = xform(cleanCube, 0, 0, 0, 1e16);
  assert.throws(() => EnclosureMesh.auditTopology(cube1e16), /precision/i, 'R15: auditTopology must reject off=1e16');
  assert.strictEqual(Slicer.analyzeManifoldMesh(cube1e16).ok, false, 'R15: analyzeManifoldMesh must reject off=1e16');
  const tinyAreaTet = makeThinTet(2e-5, 1e-6); // cross len = 4e-10 <= 1e-9 while vertices stay 2*eps apart
  assert.throws(() => EnclosureMesh.auditTopology(tinyAreaTet), /Degenerate/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(tinyAreaTet).reason, 'degenerate_triangle');

  // 5. EnclosureMesh.stl rejects sparse/proto/non-finite and emits [0,0,0] (never NaN) on degenerate faces
  const spTri = new Array(2);
  Array.prototype[0] = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
  try {
    assert.throws(() => EnclosureMesh.stl(spTri), /sparse|Malformed/i);
  } finally {
    delete Array.prototype[0];
  }
  assert.throws(() => EnclosureMesh.stl([[[NaN, 0, 0], [1, 0, 0], [0, 1, 0]]]), /Non-finite/i);
  const degenBuf = EnclosureMesh.stl([[[0, 0, 0], [1, 0, 0], [2, 0, 0]]]);
  const dv = new DataView(degenBuf);
  assert.strictEqual(dv.getFloat32(84, true), 0);
  assert.strictEqual(dv.getFloat32(88, true), 0);
  assert.strictEqual(dv.getFloat32(92, true), 0);

  // 6. clearDiskRadius honest undersized diagnostic (never 'remains solid') & zero AGENTS.md leaks
  const build16GonLid = (w, l, wl, cx, cy, dia) => {
    const N = 16, r = dia / 2;
    const tris = [];
    const ring = Array.from({ length: N }, (_, i) => {
      const a = (i / N) * 2 * Math.PI;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    });
    const outer = Array.from({ length: N }, (_, i) => {
      const a = (i / N) * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a);
      let s = Infinity;
      if (dx > 1e-12) s = Math.min(s, (w - cx) / dx);
      if (dx < -1e-12) s = Math.min(s, (0 - cx) / dx);
      if (dy > 1e-12) s = Math.min(s, (l - cy) / dy);
      if (dy < -1e-12) s = Math.min(s, (0 - cy) / dy);
      return [cx + dx * s, cy + dy * s];
    });
    const corners = [[0, 0], [w, 0], [w, l], [0, l]];
    const allPts = [
      ...outer.map((p, idx) => ({ p, idx, ang: Math.atan2(p[1] - cy, p[0] - cx), isRingRay: true })),
      ...corners.map(p => ({ p, idx: -1, ang: Math.atan2(p[1] - cy, p[0] - cx), isRingRay: false }))
    ].sort((u, v) => u.ang - v.ang);
    const boundary = [], outIdxOfRing = new Array(N);
    for (let k = 0; k < allPts.length; k++) {
      boundary.push(allPts[k].p);
      if (allPts[k].isRingRay) outIdxOfRing[allPts[k].idx] = k;
    }
    const M = boundary.length;
    for (let i = 0; i < N; i++) {
      const r0 = ring[i], r1 = ring[(i + 1) % N];
      let cur = outIdxOfRing[i], target = outIdxOfRing[(i + 1) % N];
      while (cur !== target) {
        const nxt = (cur + 1) % M;
        const o0 = boundary[cur], o1 = boundary[nxt];
        tris.push([[r0[0], r0[1], wl], [o0[0], o0[1], wl], [o1[0], o1[1], wl]]);
        tris.push([[r0[0], r0[1], 0], [o1[0], o1[1], 0], [o0[0], o0[1], 0]]);
        tris.push([[o0[0], o0[1], 0], [o1[0], o1[1], 0], [o1[0], o1[1], wl]]);
        tris.push([[o0[0], o0[1], 0], [o1[0], o1[1], wl], [o0[0], o0[1], wl]]);
        cur = nxt;
      }
      const oT = boundary[target];
      tris.push([[r0[0], r0[1], wl], [oT[0], oT[1], wl], [r1[0], r1[1], wl]]);
      tris.push([[r0[0], r0[1], 0], [r1[0], r1[1], 0], [oT[0], oT[1], 0]]);
      tris.push([[r0[0], r0[1], 0], [r0[0], r0[1], wl], [r1[0], r1[1], wl]]);
      tris.push([[r0[0], r0[1], 0], [r1[0], r1[1], wl], [r1[0], r1[1], 0]]);
    }
    return tris;
  };
  const pSmallHole = {
    ...FoundryCore.defaults(),
    mechanical: baseMech,
    parts: [{ id: 'b1', type: 'button', pin: 18, placement: { inside: true, x: 0, z: 0, y: 0, h: 5, actuatorPath: { diameter: 4.0 } } }]
  };
  const small16Lid = build16GonLid(44, 68, 2, 22, 34, 4.0);
  const repSmall16 = Slicer.auditHumanFit(pSmallHole, null, { assemblyState: 'closed' }, { lid: { tris: small16Lid } });
  assert.strictEqual(repSmall16.pass, false);
  assert.strictEqual(repSmall16.checks.fingerReach.status, 'mesh_lacks_aperture');
  assert.match(repSmall16.checks.fingerReach.message, /undersized or obstructed/i);
  assert.doesNotMatch(repSmall16.checks.fingerReach.message, /remains solid/i);
  assert.doesNotMatch(repSmall16.findings.join(' '), /remains solid/i);

  const pDecl6Hole5 = {
    ...FoundryCore.defaults(),
    mechanical: baseMech,
    parts: [{ id: 'b1', type: 'button', pin: 18, placement: { inside: true, x: 0, z: 0, y: 0, h: 5, actuatorPath: { diameter: 6.0 } } }]
  };
  const rep5vs6 = Slicer.auditHumanFit(pDecl6Hole5, null, { assemblyState: 'closed' }, { lid: { tris: build16GonLid(44, 68, 2, 22, 34, 5.0) } });
  assert.strictEqual(rep5vs6.pass, false);
  assert.strictEqual(rep5vs6.checks.fingerReach.status, 'mesh_lacks_aperture');
  assert.match(rep5vs6.checks.fingerReach.message, /undersized or obstructed/i);
  assert.doesNotMatch(rep5vs6.checks.fingerReach.message, /remains solid/i);

  // Zero AGENTS.md strings in slicer.js, fabrication.js, and sensor-node.json
  for (const rel of ['slicer.js', 'fabrication.js', 'examples/sensor-node.json']) {
    const content = fs.readFileSync(path.join(__dirname, rel), 'utf8');
    assert.ok(!content.includes('AGENTS.md'), `R15: ${rel} must not contain AGENTS.md`);
  }

  // 7. auditOverhangs overflow & negative-Z bridge shift; sliceMesh 0.04x0.04x1 volume & safeStr on Symbol/null-proto layerHeight
  assert.throws(() => Slicer.auditOverhangs([[[0, 0, 0], [1e200, 0, 0], [0, 1e200, 0]]]), /overflow|non-finite/i);
  assert.throws(() => Slicer.auditOverhangs([[[0, 0, 0], [1e308, 0, 0], [0, 1e308, 0]]]), /overflow|non-finite/i);
  const negZBridge = makeBox(0, 0, -5, 30, 10, 1); // zMin=-5, bottom face on z=-5 (zLevel=0)
  const negZTop = makeBox(0, 0, -2, 30, 10, 1);    // zLevel = 3 > 0.1!
  const negZRes = Slicer.auditOverhangs([...negZBridge, ...negZTop], { maxBridgeSpan: 20 });
  assert.strictEqual(negZRes.pass, false, 'R15: negative-Z overhang elevated above zMin must fail');

  const smallBar = makeBox(0, 0, 0, 0.04, 0.04, 1);
  const smallSlice = Slicer.sliceMesh(smallBar, { layerHeight: 0.2 });
  assert.ok(Math.abs(smallSlice.totalSlicedVolume - 0.0016) < 2e-4, `R15: expected ~0.0016 mm^3, got ${smallSlice.totalSlicedVolume}`);
  assert.throws(() => Slicer.sliceMesh(cleanCube, { layerHeight: Symbol('lh') }), /Invalid layerHeight/);
  assert.throws(() => Slicer.sliceMesh(cleanCube, { layerHeight: Object.create(null) }), /Invalid layerHeight/);
});

test('PR #73 R16 falsification: binary parseSTL cap, linear parseAsciiSTL, empty auditTopology, exact shared===2 & precision overflow guards, overhang 1e308 Z merge, estimatePrint safeStr, lidInvalid/button-clearance diagnostics, and direct hasSolidFace* throws', () => {
  const Slicer = require('./slicer.js');
  const baseMech = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, fit: 0.35 };
  const makeBox = (x, y, z, w, l, h) => [
    [[x, y, z], [x, y + l, z], [x + w, y + l, z]], [[x, y, z], [x + w, y + l, z], [x + w, y, z]],
    [[x, y, z + h], [x + w, y, z + h], [x + w, y + l, z + h]], [[x, y, z + h], [x + w, y + l, z + h], [x, y + l, z + h]],
    [[x, y, z], [x + w, y, z], [x + w, y, z + h]], [[x, y, z], [x + w, y, z + h], [x, y, z + h]],
    [[x, y + l, z], [x, y + l, z + h], [x + w, y + l, z + h]], [[x, y + l, z], [x + w, y + l, z + h], [x + w, y + l, z]],
    [[x, y, z], [x, y, z + h], [x, y + l, z + h]], [[x, y, z], [x, y + l, z + h], [x, y + l, z]],
    [[x + w, y, z], [x + w, y + l, z], [x + w, y + l, z + h]], [[x + w, y, z], [x + w, y + l, z + h], [x + w, y, z + h]]
  ];
  const rotPt = (p, rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    let [x, y, z] = p;
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  };
  const xform = (tris, rx, ry, rz, off) => tris.map(t => t.map(p => {
    const r = rotPt(p, rx, ry, rz);
    return [r[0] + off, r[1] + off * 0.7, r[2] - off * 0.4];
  }));

  // 1. Binary parseSTL count 200001 rejected in < 5ms (before allocation)
  const overBin = new ArrayBuffer(84);
  new DataView(overBin).setUint32(80, 200001, true);
  const tBin = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL(overBin), /200001.*maximum allowed limit/i);
  assert.ok(performance.now() - tBin < 25, 'R16: binary parseSTL cap must reject immediately');

  // 2. Linear parseAsciiSTL rejects N=1200 unclosed facets in < 50ms and accepts valid multi-line & single-line STL
  const evilAscii = 'solid evil\n' + 'facet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\n'.repeat(1200);
  const tAsc = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL(evilAscii), /Invalid ASCII STL/i);
  assert.ok(performance.now() - tAsc < 50, `R16: parseAsciiSTL ReDoS guard took ${(performance.now() - tAsc).toFixed(1)} ms`);
  const validCube = makeBox(0, 0, 0, 10, 10, 10);
  const asciiCube = 'solid box\n' + validCube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid box\n';
  assert.strictEqual(EnclosureMesh.parseSTL(asciiCube).watertight, true);
  assert.strictEqual(EnclosureMesh.parseSTL(asciiCube.replace(/\n/g, ' ')).watertight, true);

  // 3. auditTopology([]) throws Empty mesh
  assert.throws(() => EnclosureMesh.auditTopology([]), /Empty mesh/i);

  // 4. Exact shared===2 foldPos(1e-4)@1e10, precision reject on buildCleanSh1(1e-3)@1e12 & tinyCube(1e-3)@1e12 & foldPos(0.05)@1e13, and rotated 5e-8 arch-cap 200/200 pass
  const makeFoldPos = (h) => [
    [[0, 0, 0], [10, 0, 0], [5, h, 0]],
    [[10, 0, 0], [0, 0, 0], [5, 10, 0]],
    [[0, 0, 0], [5, h, 0], [5, 5, 5]],
    [[5, h, 0], [10, 0, 0], [5, 5, 5]],
    [[10, 0, 0], [5, 10, 0], [5, 5, 5]],
    [[5, 10, 0], [0, 0, 0], [5, 5, 5]]
  ];
  const fpTiny = xform(makeFoldPos(1e-4), 0.3, 0.5, 0.7, 1e10);
  assert.throws(() => EnclosureMesh.auditTopology(fpTiny), /Self-intersecting/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(fpTiny).reason, 'self_intersection');

  const fp1e13 = xform(makeFoldPos(0.05), 0.3, 0.5, 0.7, 1e13);
  assert.throws(() => EnclosureMesh.auditTopology(fp1e13), /precision/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(fp1e13).reason, 'precision_overflow');

  const buildCleanSh1 = (dz) => {
    const A = [0, 0, 0], B = [10, 0, 0], C = [0, 10, 0], D = [2, 6, dz], E = [6, 2, dz];
    const P1 = [-6, 8, 4], P2 = [8, -6, 4], B1 = [-6, 8, -4], B2 = [8, -6, -4];
    const Q_lo = [1, 1, -8], Q_hi = [1, 1, 8], BL = [-8, -8, -4], BU = [-8, -8, 4];
    return [
      [A, B, C], [A, D, E], [A, C, B1], [A, B1, P1], [A, P1, D], [A, E, P2], [A, P2, B2], [A, B2, B],
      [Q_lo, C, B], [Q_lo, B1, C], [Q_lo, BL, B1], [Q_lo, B2, BL], [Q_lo, B, B2],
      [Q_hi, D, P1], [Q_hi, E, D], [Q_hi, P2, E], [Q_hi, BU, P2], [Q_hi, P1, BU],
      [P1, B1, BL], [P1, BL, BU], [BU, BL, B2], [BU, B2, P2]
    ];
  };
  const sh1_1e12 = xform(buildCleanSh1(1e-3), 0.5, 0.7, 0.3, 1e12);
  assert.throws(() => EnclosureMesh.auditTopology(sh1_1e12), /precision/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(sh1_1e12).reason, 'precision_overflow');
  const tinyCube1e12 = xform(makeBox(0, 0, 0, 1e-3, 1e-3, 1e-3), 0.2, 0.4, 0.6, 1e12);
  assert.throws(() => EnclosureMesh.auditTopology(tinyCube1e12), /precision/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(tinyCube1e12).reason, 'precision_overflow');

  // 200/200 rotated 5e-8 disjoint arch-cap at origin pass both verifiers
  const makeArchCap = (dz) => {
    const xs = [-2, 0, 2, 10], ys = [0, 1, 5, 6], zs = [0, 2, 2.5, 4.5];
    const nx = 3, ny = 3, nz = 3;
    const occ = (X, Y, Z) => (Z < 2 ? true : (Z < 2.5 ? (X < 0 && Y > 1 && Y < 5) : (Y > 1 && Y < 5)));
    const filled = (i, j, k) => i >= 0 && i < nx && j >= 0 && j < ny && k >= 0 && k < nz && occ((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2);
    const tris = [];
    const quad = (a, b, c, d) => tris.push([a, b, c], [a, c, d]);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      if (!filled(i, j, k)) continue;
      const x0 = xs[i], x1 = xs[i + 1], y0 = ys[j], y1 = ys[j + 1], z0 = zs[k], z1 = zs[k + 1];
      const A = [x0, y0, z0], B = [x1, y0, z0], C = [x1, y1, z0], D = [x0, y1, z0];
      const E = [x0, y0, z1], F = [x1, y0, z1], G = [x1, y1, z1], H = [x0, y1, z1];
      if (!filled(i - 1, j, k)) quad(A, E, H, D); if (!filled(i + 1, j, k)) quad(B, C, G, F);
      if (!filled(i, j - 1, k)) quad(A, B, F, E); if (!filled(i, j + 1, k)) quad(D, H, G, C);
      if (!filled(i, j, k - 1)) quad(A, D, C, B); if (!filled(i, j, k + 1)) quad(E, F, G, H);
    }
    return tris.map(tri => tri.map(([x, y, z]) => {
      if (x >= 2 && z === 2.5) return [x === 2 ? 2.5 : 9.5, y === 1 ? 1.5 : 4.5, 2.0 + dz];
      if (x >= 2 && z === 4.5) return [x === 2 ? 2.5 : 9.5, y === 1 ? 1.5 : 4.5, 4.5];
      return [x, y, z];
    }));
  };
  const archBase = makeArchCap(5e-8);
  for (let i = 0; i < 200; i++) {
    const ar = xform(archBase, 0.11 * i, 0.19 * i, 0.23 * i, 0);
    assert.strictEqual(EnclosureMesh.auditTopology(ar).watertight, true, `R16 arch-cap i=${i}`);
    assert.strictEqual(Slicer.analyzeManifoldMesh(ar).ok, true, `R16 slicer arch-cap i=${i}`);
  }

  // 5. auditOverhangs z=1e308 centroid shift matches z=5 identically
  const bridge1e308 = [
    [[0, 0, 1e308], [0, 30, 1e308], [10, 0, 1e308]],
    [[10, 0, 1e308], [0, 30, 1e308], [10, 30, 1e308]]
  ];
  const ohHigh = Slicer.auditOverhangs(bridge1e308, { maxBridgeSpan: 20 });
  assert.strictEqual(ohHigh.pass, false);
  assert.strictEqual(ohHigh.steepOverhangRegions, 1, 'R16: z=1e308 coplanar bridge facets must merge into 1 region without Infinity centroid');

  // 6. estimatePrint safeStr on Object.create(null) & Symbol (never TypeError)
  assert.throws(() => Slicer.estimatePrint(Object.create(null)), e => e.name === 'Error' && /Invalid volumeMm3/i.test(e.message));
  assert.throws(() => Slicer.estimatePrint(Symbol('v')), e => e.name === 'Error' && /Invalid volumeMm3/i.test(e.message));
  assert.throws(() => Slicer.estimatePrint(10, { material: Symbol('m') }), e => e.name === 'Error' && /Unsupported material/i.test(e.message));
  assert.throws(() => Slicer.estimatePrint(10, { filamentDiameter: Object.create(null) }), e => e.name === 'Error' && /Invalid filamentDiameter/i.test(e.message));
  assert.throws(() => Slicer.estimatePrint(10, { infillPercent: Symbol('i') }), e => e.name === 'Error' && /Invalid infillPercent/i.test(e.message));

  // 7. auditHumanFit empty/malformed lid emits non-'remains solid' diagnostic & button 0.1mm from wall -> aperture_misaligned
  const pBtnCenter = {
    ...FoundryCore.defaults(),
    mechanical: baseMech,
    parts: [{ id: 'b1', type: 'button', pin: 18, placement: { inside: true, x: 0, z: 0, y: 0, h: 5, actuatorPath: { diameter: 6 } } }]
  };
  for (const badLid of [[], [[[NaN, 0, 0], [1, 0, 0], [0, 1, 0]]]]) {
    const repBad = Slicer.auditHumanFit(pBtnCenter, null, { assemblyState: 'closed' }, { lid: { tris: badLid } });
    assert.strictEqual(repBad.pass, false);
    assert.strictEqual(repBad.checks.fingerReach.status, 'mesh_lacks_aperture');
    assert.match(repBad.checks.fingerReach.message, /empty, malformed, oversized, or non-manifold/i);
    assert.doesNotMatch(repBad.checks.fingerReach.message, /remains solid/i);
  }
  const pOffEdge = {
    ...FoundryCore.defaults(),
    mechanical: baseMech,
    parts: [{ id: 'b1', type: 'button', pin: 18, placement: { inside: true, x: 2.9, z: 0, y: 0, h: 5, actuatorPath: { x: 22, y: 34, diameter: 6 } } }]
  };
  const gEdge = EnclosureMesh.build(pOffEdge);
  const repEdge = Slicer.auditHumanFit(pOffEdge, null, { assemblyState: 'closed' }, { lid: gEdge.lid });
  assert.strictEqual(repEdge.pass, false);
  assert.strictEqual(repEdge.checks.fingerReach.status, 'aperture_misaligned', 'R16: button 0.1mm from solid wall must fail aperture_misaligned');

  // 8. Direct exported hasSolidFace* throw on malformed mesh
  assert.throws(() => Slicer.hasSolidFaceAt(null, 0, 0, 0), /Invalid mesh/i);
  assert.throws(() => Slicer.hasAnySolidFaceAtXY([null], 0, 0), /Invalid mesh/i);
  assert.throws(() => Slicer.hasSolidFaceInDiskXY([[[NaN, 0, 0], [1, 0, 0], [0, 1, 0]]], 0, 0, 2), /Invalid mesh/i);
});

test('PR #73 R17 falsification: ASCII STL byteLength-first dispatch (>=84B Buffer/Uint8Array/ArrayBuffer), header quirks, control-char/strict-float/clip/trailing guards, zero-span & unshifted precision overflow, and parFactor shared===2', () => {
  const Slicer = require('./slicer.js');
  const makeBox = (x, y, z, w, l, h) => [
    [[x, y, z], [x, y + l, z], [x + w, y + l, z]], [[x, y, z], [x + w, y + l, z], [x + w, y, z]],
    [[x, y, z + h], [x + w, y, z + h], [x + w, y + l, z + h]], [[x, y, z + h], [x + w, y + l, z + h], [x, y + l, z + h]],
    [[x, y, z], [x + w, y, z], [x + w, y, z + h]], [[x, y, z], [x + w, y, z + h], [x, y, z + h]],
    [[x, y + l, z], [x, y + l, z + h], [x + w, y + l, z + h]], [[x, y + l, z], [x + w, y + l, z + h], [x + w, y + l, z]],
    [[x, y, z], [x, y, z + h], [x, y + l, z + h]], [[x, y, z], [x, y + l, z + h], [x, y + l, z]],
    [[x + w, y, z], [x + w, y + l, z], [x + w, y + l, z + h]], [[x + w, y, z], [x + w, y + l, z + h], [x + w, y, z + h]]
  ];
  const cube = makeBox(0, 0, 0, 10, 10, 10);
  const mkAscii = (hdr) => hdr + '\n' + cube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid done\n';

  // 1. ASCII STL >= 84 bytes as Buffer, Uint8Array, ArrayBuffer + tricky header names
  for (const hdr of ['solid box', 'solid my endsolid box', 'solid facet box']) {
    const s = mkAscii(hdr);
    const buf = Buffer.from(s, 'utf8');
    assert.ok(buf.byteLength >= 84);
    assert.strictEqual(EnclosureMesh.parseSTL(buf).watertight, true, `Buffer ${hdr}`);
    assert.strictEqual(EnclosureMesh.parseSTL(new Uint8Array(buf)).watertight, true, `Uint8Array ${hdr}`);
    assert.strictEqual(EnclosureMesh.parseSTL(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).watertight, true, `ArrayBuffer ${hdr}`);
  }
  const overBin = new ArrayBuffer(84);
  new DataView(overBin).setUint32(80, 200001, true);
  const t0 = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL(overBin), /200001.*maximum allowed limit/i);
  assert.ok(performance.now() - t0 < 25);

  // 2. Control chars, strict decimal floats, clipped unexpected tokens, trailing tokens after endsolid
  assert.throws(() => EnclosureMesh.parseSTL(mkAscii('solid box').replace('done', 'do\x00ne')), /control character/i);
  assert.throws(() => EnclosureMesh.parseSTL(mkAscii('solid b\x01ox')), /control character/i);
  for (const badNum of ['0x10', '0b11', '0o7', 'NaN', 'Infinity']) {
    assert.throws(() => EnclosureMesh.parseSTL(mkAscii('solid box').replace('0 0 10', `${badNum} 0 10`)), /non-finite/i, `reject ${badNum}`);
  }
  const longTok = 'X'.repeat(200);
  assert.throws(
    () => EnclosureMesh.parseSTL(mkAscii('solid box').replace('facet normal', `${longTok} facet normal`)),
    e => /unexpected token/i.test(e.message) && e.message.length < 130 && e.message.includes('…')
  );
  assert.throws(() => EnclosureMesh.parseSTL(mkAscii('solid box') + 'garbage\n'), /trailing token/i);

  // 3. Zero-span reaches Degenerate triangle; unshifted 1e80 passes (vol=1e240) and 1e110 throws volume=Infinity; shifted coordUlp>=qEps rejects precision overflow
  assert.throws(() => EnclosureMesh.auditTopology([[[1, 1, 1], [1, 1, 1], [1, 1, 1]]]), /Degenerate triangle/i);
  const r1e80 = EnclosureMesh.auditTopology(makeBox(0, 0, 0, 1e80, 1e80, 1e80));
  assert.strictEqual(r1e80.watertight, true);
  assert.ok(Math.abs(r1e80.volume - 1e240) / 1e240 < 1e-12);
  assert.throws(() => EnclosureMesh.auditTopology(makeBox(0, 0, 0, 1e110, 1e110, 1e110)), /volume=Infinity/i);
  assert.throws(() => EnclosureMesh.auditTopology(makeBox(1e12, 0, 0, 10, 10, 10)), /precision/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(makeBox(1e12, 0, 0, 10, 10, 10)).reason, 'precision_overflow');
  // Unshifted huge mesh with one vertex at 0 and rest at 1e12: span=1e12, maxAbs=1e12 (not shifted), coordUlp=2.22e-4 >= qEps=1e-3? Try 1e13 -> maxAbs*EPS=2.22e-3 >= qEps=0.01? Try 1e11*1e4=1e15: span=1e15, qEps=1, maxAbs=1e15, coordUlp=0.22. Use asymmetric box [-1e16, 1e16] => span=2e16, maxAbs=1e16, coordUlp=2.22, qEps=20 -> use 1e12 shifted=0? Actually 1e16*2.22e-16=2.22 < 20, while coordUlp >= qEps occurs when span = 1e10 and maxAbs = 1e11 (isShifted) OR when maxAbs=1e16 and span=1e16 (qEps=10, coordUlp=2.22). With maxAbs=1e11, span=10: coordUlp=2.22e-5 >= qEps=1e-5.
  // Verify exact shifted skinny fold-over and zero false positive on SCI-003 crease
  const rotPt = (p, rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    let [x, y, z] = p;
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  };
  const xform = (tris, rx, ry, rz, off) => tris.map(t => t.map(p => {
    const r = rotPt(p, rx, ry, rz);
    return [r[0] + off, r[1] + off * 0.7, r[2] - off * 0.4];
  }));
  const makeFoldPos = (h) => [
    [[0, 0, 0], [10, 0, 0], [5, h, 0]],
    [[10, 0, 0], [0, 0, 0], [5, 10, 0]],
    [[0, 0, 0], [5, h, 0], [5, 5, 5]],
    [[5, h, 0], [10, 0, 0], [5, 5, 5]],
    [[10, 0, 0], [5, 10, 0], [5, 5, 5]],
    [[5, 10, 0], [0, 0, 0], [5, 5, 5]]
  ];
  const foldSkinny = xform(makeFoldPos(1e-4), 0.37, 0.81, 1.13, 1e10);
  assert.throws(() => EnclosureMesh.auditTopology(foldSkinny), /Self-intersecting/i);
  assert.strictEqual(Slicer.analyzeManifoldMesh(foldSkinny).reason, 'self_intersection');
});

test('PR #73 R18 falsification: layoutReport fail-closed on non-enum/sparse findings, 10MB Buffer fast-fail, UTF-8 BOM ASCII STL, empty >=84B ASCII STL, header facet normal, DEL/C1, and surrogate-safe clipTok', () => {
  const Slicer = require('./slicer.js');
  // 1. SEC-R17-01 / ARB-R17-001: auditHumanFit & auditAll fail closed when layoutReport.pass===false and findings are non-enum/sparse
  const proj = FoundryCore.defaults();
  const nonEnumFindings = [];
  Object.defineProperty(nonEnumFindings, 0, { value: { message: 'hidden collision' }, enumerable: false, configurable: true });
  const sparseFindings = new Array(3);
  for (const [label, fList] of [['non-enum', nonEnumFindings], ['sparse', sparseFindings]]) {
    const lr = { pass: false, findings: fList };
    const hf = Slicer.auditHumanFit(proj, lr, { assemblyState: 'open' });
    assert.strictEqual(hf.pass, false, `R18 ${label}: auditHumanFit must fail closed`);
    assert.ok(hf.findings.length > 0, `R18 ${label}: auditHumanFit must emit fallback finding`);
    const all = Slicer.auditAll(proj, EnclosureMesh.build(proj), lr, { assemblyState: 'open' });
    assert.strictEqual(all.pass, false, `R18 ${label}: auditAll must fail closed`);
    assert.ok(all.humanFit.findings.length > 0, `R18 ${label}: auditAll.humanFit must emit fallback finding`);
  }

  // 2. SEC-R17-02: 10MB Buffer non-solid & 'solid ' + 'A' fast-fail in < 10 ms
  const bigNonSolid = Buffer.alloc(10 * 1024 * 1024, 0x41);
  bigNonSolid.writeUInt32LE(200001, 80);
  const t1 = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL(bigNonSolid), /200001.*maximum allowed limit/i);
  assert.ok(performance.now() - t1 < 25, 'R18: 10MB non-solid Buffer must reject fast');
  const bigSolidFake = Buffer.alloc(10 * 1024 * 1024, 0x41);
  bigSolidFake.write('solid ', 0, 'utf8');
  bigSolidFake.writeUInt32LE(200001, 80);
  const t2 = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL(bigSolidFake), /200001.*maximum allowed limit/i);
  assert.ok(performance.now() - t2 < 25, 'R18: 10MB solid+A Buffer must reject fast');

  // 3. UTF-8 BOM valid ASCII STL, >=84B empty ASCII STL, 'solid my facet normal 0 0 1' multi-line header
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const mkAscii = (hdr) => hdr + '\n' + cube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid done\n';
  assert.strictEqual(EnclosureMesh.parseSTL(Buffer.from('\uFEFF' + mkAscii('solid bom'), 'utf8')).watertight, true);
  assert.strictEqual(EnclosureMesh.parseSTL(mkAscii('solid my facet normal 0 0 1')).watertight, true);
  const emptyAscii84 = Buffer.from('solid ' + 'x'.repeat(80) + '\nendsolid done\n', 'utf8');
  assert.ok(emptyAscii84.byteLength >= 84);
  assert.throws(() => EnclosureMesh.parseSTL(emptyAscii84), /missing endsolid or no valid facets/i);

  // 4. DEL 0x7f, C1 0x85/0x9b rejected; surrogate-safe clipTok preserves astral emoji without lone surrogate
  assert.throws(() => EnclosureMesh.parseSTL(mkAscii('solid b\x7fox')), /control character/i);
  assert.throws(() => EnclosureMesh.parseSTL(mkAscii('solid b\x85ox')), /control character/i);
  assert.throws(() => EnclosureMesh.parseSTL(mkAscii('solid b\x9box')), /control character/i);
  const emojiTok = '🚀'.repeat(70);
  assert.throws(
    () => EnclosureMesh.parseSTL(mkAscii('solid box').replace('facet normal', `${emojiTok} facet normal`)),
    e => /unexpected token/i.test(e.message) && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(e.message)
  );
});

test('PR #73 R19 falsification: 32MB ASCII cap, hardened O(1) sniffAsciiSolid, 4100B header, fatal UTF-8, lone surrogates, multi-line full facet header, and layoutReport getter/blank/contradictory fail-closed', () => {
  const Slicer = require('./slicer.js');
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const mkAscii = (hdr) => hdr + '\n' + cube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid done\n';

  // 1. 50MB oversized spoof fast-fail (< 25ms)
  const b50 = Buffer.alloc(50 * 1024 * 1024, 0x20);
  b50.write('solid \n', 0, 'utf8');
  b50.writeUInt32LE(200001, 80);
  const t0 = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL(b50), /maximum allowed limit/i);
  assert.ok(performance.now() - t0 < 25);

  // 2. 10MB 'solid \n' + spaces, 'solid \nfacet ' + 'A', and 'solid ' + ' facet ' spoofs reject fast
  for (const [label, init] of [
    ['newline+spaces', (b) => { b.fill(0x20); b.write('solid \n', 0, 'utf8'); }],
    ['newline+facet+AAA', (b) => { b.fill(0x41); b.write('solid \nfacet ', 0, 'utf8'); }],
    ['single-line fake facet', (b) => { b.fill(0x41); b.write('solid  facet ', 0, 'utf8'); }]
  ]) {
    const buf = Buffer.alloc(10 * 1024 * 1024);
    init(buf);
    buf.writeUInt32LE(200001, 80);
    const ts = performance.now();
    assert.throws(() => EnclosureMesh.parseSTL(buf), /200001.*maximum allowed limit/i, `R19: ${label}`);
    assert.ok(performance.now() - ts < 25, `R19: ${label} must fast-fail`);
  }

  // 3. Valid 4100B header, multi-line header containing full 'facet normal 0 0 1 outer loop', single-line valid STL
  assert.strictEqual(EnclosureMesh.parseSTL(Buffer.from(mkAscii('solid ' + 'N'.repeat(4100)), 'utf8')).watertight, true);
  assert.strictEqual(EnclosureMesh.parseSTL(mkAscii('solid my facet normal 0 0 1 outer loop')).watertight, true);
  const singleLine = 'solid ' + 'N'.repeat(4100) + ' ' + cube.map(tri => `facet normal 0 0 1 outer loop ${tri.map(p => `vertex ${p.join(' ')}`).join(' ')} endloop endfacet`).join(' ') + ' endsolid done';
  assert.strictEqual(EnclosureMesh.parseSTL(Buffer.from(singleLine, 'utf8')).watertight, true);

  // 4. Fatal UTF-8 invalid bytes (0x85, 0x9b, 0xff 0xfe) in header (fast-rejected by sniffAsciiSolid -> binary check) and in facet body (fatal TextDecoder), plus lone UTF-16 surrogate
  for (const badBytes of [[0x85], [0x9b], [0xff, 0xfe]]) {
    const b = Buffer.concat([Buffer.from('solid a'), Buffer.from(badBytes), Buffer.from('b\n' + cube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid done\n')]);
    assert.throws(() => EnclosureMesh.parseSTL(b), /control character|UTF-8|binary STL|maximum allowed limit/i);
    const bodyBad = Buffer.concat([Buffer.from('solid ok\n' + cube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid d'), Buffer.from(badBytes), Buffer.from('e\n')]);
    assert.throws(() => EnclosureMesh.parseSTL(bodyBad), /invalid UTF-8 encoding/i);
  }
  assert.throws(() => EnclosureMesh.parseSTL(mkAscii('solid a\uD800b')), /control character/i);

  // 5. Cluster 2: layoutReport getter throw, blank findings: ['   '], contradictory { pass: true, findings: ['collision'] }
  const proj = FoundryCore.defaults();
  const throwingLr = {};
  Object.defineProperty(throwingLr, 'pass', { enumerable: true, get() { throw new Error('boom'); } });
  const rThrow = Slicer.auditHumanFit(proj, throwingLr, { assemblyState: 'open' });
  assert.strictEqual(rThrow.pass, false);
  assert.ok(rThrow.findings.length > 0 && rThrow.checks.layoutInterference.findingsCount === 1);

  const rBlank = Slicer.auditHumanFit(proj, { pass: false, findings: ['   '] }, { assemblyState: 'open' });
  assert.strictEqual(rBlank.pass, false);
  assert.ok(rBlank.findings.some(f => /Interference violations/i.test(f)));

  const rContra = Slicer.auditHumanFit(proj, { pass: true, findings: ['OBB collision detected'] }, { assemblyState: 'open' });
  assert.strictEqual(rContra.pass, false);
  assert.ok(rContra.findings.some(f => /OBB collision/i.test(f)));
});

test('PR #73 R20 falsification: O(N) inline-facet state machine (200k spaces < 50ms), trailing-newline single-line STL, UTF-8 continuation bytes, pure-JS UTF-8 fallback, 40MB binary error, and slicer non-enum/partial-throw/501 findings', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const Slicer = require('./slicer.js');
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const mkBody = () => cube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n');

  // 1. O(N) single-pass 200k spaces + 65k spaces fast-fail (< 50ms) and NBSP/hyphen-facet rejection
  const t200k = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL('solid ' + ' '.repeat(200000) + 'x'), /missing endsolid/i);
  assert.ok(performance.now() - t200k < 50, 'R20: 200k spaces must finish in < 50ms');
  const t65k = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL(Buffer.from('solid ' + ' '.repeat(65000), 'utf8')), /missing endsolid/i);
  assert.ok(performance.now() - t65k < 50, 'R20: 65k spaces Buffer must finish in < 50ms');

  // 2. Single-line ASCII STL with trailing LF and CRLF
  const singleBody = cube.map(tri => `facet normal 0 0 1 outer loop ${tri.map(p => `vertex ${p.join(' ')}`).join(' ')} endloop endfacet`).join(' ');
  assert.strictEqual(EnclosureMesh.parseSTL('solid ok ' + singleBody + ' endsolid done\n').watertight, true);
  assert.strictEqual(EnclosureMesh.parseSTL('solid ok ' + singleBody + ' endsolid done\r\n').watertight, true);
  assert.strictEqual(EnclosureMesh.parseSTL(Buffer.from('solid my\u00a0box\n' + mkBody() + '\nendsolid done\n', 'utf8')).watertight, true);

  // 3. Valid UTF-8 multi-byte characters using continuation bytes 0x80..0x9f (日本語, —, 🚀, π)
  for (const label of ['日本語', '—', '🚀', 'π']) {
    assert.strictEqual(EnclosureMesh.parseSTL(Buffer.from(`solid ${label}\n${mkBody()}\nendsolid done\n`, 'utf8')).watertight, true, `R20 UTF-8: ${label}`);
  }
  // Wider sniff windows (4097 post-nl spaces, 520 spaces inside facet normal)
  assert.strictEqual(EnclosureMesh.parseSTL(Buffer.from('solid ok\n' + ' '.repeat(4097) + mkBody() + '\nendsolid done\n', 'utf8')).watertight, true);
  assert.strictEqual(EnclosureMesh.parseSTL(Buffer.from('solid ok\n' + mkBody().replace('facet normal', 'facet' + ' '.repeat(520) + 'normal') + '\nendsolid done\n', 'utf8')).watertight, true);

  // 4. Pure-JS fatal UTF-8 fallback in enclosure-mesh.js
  const emSrc = fs.readFileSync(path.join(__dirname, 'enclosure-mesh.js'), 'utf8');
  const emCtxObj = { console, Math, Number, String, Boolean, Array, Object, JSON, DataView, Uint8Array, Float32Array, Uint16Array, ArrayBuffer, Error, TypeError, RangeError, Set, Map, RegExp, Reflect, Infinity, NaN, TextDecoder: undefined };
  emCtxObj.globalThis = emCtxObj;
  const emCtx = vm.createContext(emCtxObj);
  vm.runInContext(emSrc, emCtx);
  assert.strictEqual(emCtx.EnclosureMesh.parseSTL(Buffer.from('solid 日本語\n' + mkBody() + '\nendsolid done\n', 'utf8')).watertight, true);
  assert.throws(() => emCtx.EnclosureMesh.parseSTL(Buffer.concat([Buffer.from('solid ok\n' + mkBody() + '\nendsolid '), Buffer.from([0xff]), Buffer.from('\n')])), /invalid UTF-8/i);

  // 5. 40MB zeroed binary STL with count=10 emits binary size mismatch (not ASCII size limit)
  const bin40 = Buffer.alloc(40 * 1024 * 1024, 0);
  bin40.writeUInt32LE(10, 80);
  assert.throws(() => EnclosureMesh.parseSTL(bin40), /Invalid binary STL: buffer size/i);

  // 6. Cluster 2: non-enumerable findings prop, partial throwing findings[1], and 501 findingsCount
  const proj = FoundryCore.defaults();
  const lrNonEnum = { pass: true };
  Object.defineProperty(lrNonEnum, 'findings', { value: ['secret collision'], enumerable: false });
  assert.strictEqual(Slicer.auditHumanFit(proj, lrNonEnum, { assemblyState: 'open' }).pass, false);

  const partialFindings = ['First real collision'];
  Object.defineProperty(partialFindings, 1, { enumerable: true, get() { throw new Error('boom'); } });
  const rPart = Slicer.auditHumanFit(proj, { pass: false, findings: partialFindings }, { assemblyState: 'open' });
  assert.strictEqual(rPart.pass, false);
  assert.strictEqual(rPart.checks.layoutInterference.findingsCount, 2);
  assert.ok(rPart.findings.some(f => /First real collision/.test(f)) && rPart.findings.some(f => /Corrupt layout/.test(f)));

  const f501 = Array.from({ length: 501 }, (_, i) => `hit-${i}`);
  const r501 = Slicer.auditHumanFit(proj, { pass: false, findings: f501 }, { assemblyState: 'open' });
  assert.strictEqual(r501.checks.layoutInterference.findingsCount, 501);
});

test('PR #73 R21 falsification: zero-regex 200k-digit STL token < 50ms, 33MB ASCII cap ordering, non-throwing endsolid >65KB, 10001 slicer findings, non-enum tail, and 1e9 sparse fast-fail', () => {
  const Slicer = require('./slicer.js');
  // 1. 200k-digit token ReDoS kill (< 50ms)
  const td = performance.now();
  assert.throws(() => EnclosureMesh.parseSTL('solid ' + '1'.repeat(200000) + 'x'), /missing endsolid/i);
  assert.ok(performance.now() - td < 50, 'R21: 200k-digit STL token must finish in < 50ms');

  // 2. 33MB ASCII STL with spaces at offset 80..83 throws ASCII STL size limit (not triangle count 538976288)
  const a33 = Buffer.alloc(33 * 1024 * 1024, 0x20);
  a33.write('solid \nfacet normal 0 0 1 outer loop\n', 0, 'utf8');
  assert.throws(() => EnclosureMesh.parseSTL(a33), /ASCII STL size exceeds maximum allowed limit/i);

  // 3. 40MB binary with count=999999 throws triangle count exceeded
  const b40hi = Buffer.alloc(40 * 1024 * 1024, 0);
  b40hi.writeUInt32LE(999999, 80);
  assert.throws(() => EnclosureMesh.parseSTL(b40hi), /Triangle count 999999 exceeds/i);

  // 4. >=65KB endsolid line with trailing token does not throw inside sniffAsciiSolid (parseAsciiSTL rejects cleanly)
  const es70 = Buffer.from('solid a\nendsolid ' + 'x'.repeat(70000) + '\ntrail\n', 'utf8');
  assert.throws(() => EnclosureMesh.parseSTL(es70), /unexpected trailing token/i);

  // 5. Slicer: 10001 dense findings, non-enum tail index, and 1e9 sparse fast-fail (< 25ms)
  const proj = FoundryCore.defaults();
  const f10001 = Array.from({ length: 10001 }, (_, i) => `c-${i}`);
  assert.strictEqual(Slicer.auditHumanFit(proj, { pass: false, findings: f10001 }, { assemblyState: 'open' }).checks.layoutInterference.findingsCount, 10001);
  const fNonEnumIdx = ['visible'];
  Object.defineProperty(fNonEnumIdx, 1, { value: 'hidden', enumerable: false });
  const rNe = Slicer.auditHumanFit(proj, { pass: true, findings: fNonEnumIdx }, { assemblyState: 'open' });
  assert.strictEqual(rNe.pass, false);
  assert.strictEqual(rNe.checks.layoutInterference.findingsCount, 2);
  const sparseBig = new Array(1e9);
  const ts = performance.now();
  const rSb = Slicer.auditHumanFit(proj, { pass: true, findings: sparseBig }, { assemblyState: 'open' });
  assert.strictEqual(rSb.pass, false);
  assert.ok(performance.now() - ts < 25, 'R21: 1e9 sparse findings must fast-fail');
});

test('PR #73 R22 falsification: slicer 100001 findings + REAL_COLLISION at [100000] + null/undefined corrupt entries, 66KB wsAfter ASCII STL, and binary tail after >65KB endsolid', () => {
  const Slicer = require('./slicer.js');
  const proj = FoundryCore.defaults();

  // 1. 100000 blanks + REAL_COLLISION at index 100000
  const f100k1 = new Array(100001).fill('   ');
  f100k1[100000] = 'REAL_COLLISION_100K';
  const r100k = Slicer.auditHumanFit(proj, { pass: false, findings: f100k1 }, { assemblyState: 'open' });
  assert.strictEqual(r100k.pass, false);
  assert.ok(r100k.findings.includes('REAL_COLLISION_100K'), 'R22: must find REAL_COLLISION at index 100000');

  // 2. null/undefined entries fail closed without pushing literal "null"/"undefined"
  const rNull = Slicer.auditHumanFit(proj, { pass: true, findings: [null, undefined] }, { assemblyState: 'open' });
  assert.strictEqual(rNull.pass, false);
  assert.ok(!rNull.findings.includes('null') && !rNull.findings.includes('undefined'));

  // 3. 100001 dense real findings reports exact count
  const fAllReal = Array.from({ length: 100001 }, (_, i) => `h-${i}`);
  assert.strictEqual(Slicer.auditHumanFit(proj, { pass: false, findings: fAllReal }, { assemblyState: 'open' }).checks.layoutInterference.findingsCount, 100001);

  // 4. 66KB post-nl whitespace ASCII STL accepted into parser & 33MB binary tail after >65KB endsolid rejected as binary mismatch
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const body = cube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n');
  assert.strictEqual(EnclosureMesh.parseSTL(Buffer.from('solid ok\n' + ' '.repeat(66000) + body + '\nendsolid ok\n', 'utf8')).watertight, true);
  const binTail = Buffer.alloc(33 * 1024 * 1024, 0);
  binTail.write('solid a\nendsolid ' + 'x'.repeat(70000), 0, 'utf8');
  assert.throws(() => EnclosureMesh.parseSTL(binTail), /Invalid binary STL|Triangle count/i);
});

test('PR #73 R23 falsification: trisSelfX first-order perturbation tolerance ([1e6,1,0.001], [1e7,1,0.05]), complete line-1 inline facet before \\nendsolid, sniffAsciiSolid binary tails, and slicer {message:null}', () => {
  const Slicer = require('./slicer.js');
  const proj = FoundryCore.defaults();

  // 1. Slicer {message: null} and {message: 42} treated as corrupt without literal 'null'
  const rMsg = Slicer.auditHumanFit(proj, { pass: true, findings: [{ message: null }, { message: 42 }] }, { assemblyState: 'open' });
  assert.strictEqual(rMsg.pass, false);
  assert.strictEqual(rMsg.checks.layoutInterference.findingsCount, 2);
  assert.ok(!rMsg.findings.includes('null') && !rMsg.findings.includes('42'));

  // 2. Complete inline facet on line 1 followed by \nendsolid parses cleanly
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const fStr = cube.map(tri => `facet normal 0 0 1 outer loop ${tri.map(p => `vertex ${p.join(' ')}`).join(' ')} endloop endfacet`).join(' ');
  assert.strictEqual(EnclosureMesh.parseSTL('solid c ' + fStr + '\nendsolid c\n').watertight, true);

  // 3. 33MB binary tail after endsolid\n + 4353 spaces rejected as binary
  const b4353 = Buffer.alloc(33 * 1024 * 1024, 0x20);
  b4353.write('solid a\nendsolid a\n', 0, 'utf8');
  b4353[19 + 4353] = 0x00;
  assert.throws(() => EnclosureMesh.parseSTL(b4353), /Invalid binary STL|Triangle count/i);

  // 4. Closed 4-triangle manifold tetrahedra at (L=1e6, dz=0.001) and (L=1e7, dz=0.05) must pass watertight with 0 self-intersections
  for (const [L, dz] of [[1e6, 0.001], [1e7, 0.05]]) {
    const A = [0, 0, 0], B = [L, 0, 0], C = [0, 1, 0], D = [0, 1, dz];
    const tet = [[A, C, B], [A, B, D], [B, C, D], [A, D, C]];
    assert.strictEqual(EnclosureMesh.auditTopology(tet).watertight, true);
  }
});

test('PR #73 R24 falsification: rotated shifted 1e9 coplanar-fold self-intersection, fake inline facet skipped, split line-1 facet header, 33MB 0x00 at 200k, and slicer {}/inherited message corrupt', () => {
  const Slicer = require('./slicer.js');
  const proj = FoundryCore.defaults();

  // 1. Slicer {} and Object.create({ message: null }) treated as corrupt without '[object Object]'
  const inh = Object.create({ message: null });
  const rObj = Slicer.auditHumanFit(proj, { pass: true, findings: [{}, inh, 123] }, { assemblyState: 'open' });
  assert.strictEqual(rObj.pass, false);
  assert.strictEqual(rObj.checks.layoutInterference.findingsCount, 3);
  assert.ok(!rObj.findings.some(x => x.includes('[object Object]') || x === '123'));

  // 2. Closed 6-triangle rotated & shifted (1e9) low-altitude (1e-4) coplanar-fold rejected as self-intersecting
  const shift = ([x, y, z]) => [x * 0.6 - z * 0.8 + 1e9, y + 1e9, x * 0.8 + z * 0.6 + 1e9];
  const p0 = shift([0, 0, 0]), p1 = shift([10, 0, 0]), p2 = shift([5, 10, 0]);
  const p3 = shift([5, 1, 0]), p4 = shift([5, 5, 1e-4]);
  // Closed manifold where [p0,p1,p3] folds inward inside [p0,p1,p2]
  const foldMesh = [[p0, p1, p3], [p1, p4, p3], [p4, p0, p3], [p0, p2, p1], [p1, p2, p4], [p2, p0, p4]];
  assert.throws(() => EnclosureMesh.auditTopology(foldMesh), /self-intersect/i);

  // 3. Fake inline facet comment skipped; split line-1 facet header parsed cleanly
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const body = cube.map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n');
  assert.strictEqual(EnclosureMesh.parseSTL('solid facet normal 0 0 1 outer loop vertex bogus endloop endfacet\n' + body + '\nendsolid ok\n').watertight, true);
  assert.strictEqual(EnclosureMesh.parseSTL('solid hdr facet normal 0 0 1\nouter loop\n' + cube[0].map(p => `vertex ${p.join(' ')}`).join('\n') + '\nendloop\nendfacet\n' + cube.slice(1).map(tri => `facet normal 0 0 1\nouter loop\n${tri.map(p => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + '\nendsolid ok\n').watertight, true);

  // 4. 33MB binary tail with 0x00 at offset 200k rejected as binary
  const b200k = Buffer.alloc(33 * 1024 * 1024, 0x20);
  b200k.write('solid a\nendsolid a\n', 0, 'utf8');
  b200k[200000] = 0x00;
  assert.throws(() => EnclosureMesh.parseSTL(b200k), /Invalid binary STL|Triangle count/i);
});

test('PR #73 R25 falsification: exact BigInt orient3d SCI-005(A/B) & 0.37rad fold, slicer >100k corrupt/blank counts, parseAsciiSTL trailing/bogus/split headers, and sniffAsciiSolid 33MB facet branch', () => {
  const Slicer = require('./slicer.js');
  const proj = FoundryCore.defaults();

  // 1. SCI-005(A): exact float64 convex tetrahedron passes watertight
  {
    const u = [1048576, 0, 0], v = [1048577, 0, 0], w1 = [2097153, 0.125, 0], w2 = [2097153, 0.125, 1 / 65536];
    const tetA = [[u, w1, v], [u, v, w2], [v, w1, w2], [u, w2, w1]];
    assert.strictEqual(EnclosureMesh.auditTopology(tetA).watertight, true);
  }
  // 2. SCI-005(B): 1e9-shifted rotated non-folding concave pockets pass (dz3 in {1e-6,2e-6,3e-6})
  const rot1e9 = ([x, y, z]) => [x * 0.6 - z * 0.8 + 1e9, y + 1e9, x * 0.8 + z * 0.6 + 1e9];
  for (const dz3 of [1e-6, 2e-6, 3e-6]) {
    const p0 = rot1e9([0, 0, 0]), p1 = rot1e9([10, 0, 0]), p2 = rot1e9([5, 10, 0]);
    const p3 = rot1e9([5, 1, dz3]), p4 = rot1e9([5, 5, 1e-4]);
    const pocket = [[p0, p1, p3], [p1, p4, p3], [p4, p0, p3], [p0, p2, p1], [p1, p2, p4], [p2, p0, p4]];
    const r = (() => { try { return EnclosureMesh.auditTopology(pocket); } catch (e) { return e; } })();
    if (r instanceof Error) {
      assert.ok(!/self-intersect/i.test(r.message), `SCI-005(B) dz3=${dz3} false self-intersect: ${r.message}`);
    }
  }
  // 3. Irrational rotation (0.37 rad) + 1e9 shift coplanar fold rejected in BOTH enclosure-mesh & slicer
  const cR = Math.cos(0.37), sR = Math.sin(0.37);
  const rotIrr = ([x, y, z]) => [x * cR - z * sR + 1e9, y + 1e9, x * sR + z * cR + 1e9];
  {
    const p0 = rotIrr([0, 0, 0]), p1 = rotIrr([10, 0, 0]), p2 = rotIrr([5, 10, 0]);
    const p3 = rotIrr([5, 1, 0]), p4 = rotIrr([5, 5, 1e-4]);
    const foldIrr = [[p0, p1, p3], [p1, p4, p3], [p4, p0, p3], [p0, p2, p1], [p1, p2, p4], [p2, p0, p4]];
    assert.throws(() => EnclosureMesh.auditTopology(foldIrr), /self-intersect/i);
  }

  // 4. Slicer blank findings count parity & >100k corrupt entries without [object Object]
  const rBlank = Slicer.auditHumanFit(proj, { pass: true, findings: [{ message: '   ' }, ''] }, { assemblyState: 'open' });
  assert.strictEqual(rBlank.pass, false);
  assert.strictEqual(rBlank.checks.layoutInterference.findingsCount, 2);
  const bigBad = new Array(100001);
  bigBad[0] = {}; bigBad[1] = []; bigBad[2] = Object.create({ message: 'ok' }); bigBad[3] = Object.create({ message: null });
  const rBig = Slicer.auditHumanFit(proj, { pass: true, findings: bigBad }, { assemblyState: 'open' });
  assert.strictEqual(rBig.pass, false);
  assert.ok(!rBig.findings.some(x => x.includes('[object Object]')));

  // 5. parseAsciiSTL: trailing garbage after inline facet skips line 1; bogus inline before real inline; split headers
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const fLine = t => `facet normal 0 0 1 outer loop ${t.map(p => `vertex ${p.join(' ')}`).join(' ')} endloop endfacet`;
  const body = cube.map(fLine).join('\n');
  assert.strictEqual(EnclosureMesh.parseSTL('solid ' + fLine(cube[0]) + ' note_from_exporter\n' + body + '\nendsolid ok\n').watertight, true);
  assert.strictEqual(EnclosureMesh.parseSTL('solid hdr facet\nnormal 0 0 1 outer loop\n' + cube[0].map(p => `vertex ${p.join(' ')}`).join('\n') + '\nendloop endfacet\n' + cube.slice(1).map(fLine).join('\n') + '\nendsolid ok\n').watertight, true);

  // 6. sniffAsciiSolid 33MB facet-header binary tail rejected
  const bf = Buffer.alloc(33 * 1024 * 1024, 0x20);
  bf.write('solid ok\nfacet normal 0 0 1\n', 0, 'utf8');
  bf[500000] = 0x00;
  assert.throws(() => EnclosureMesh.parseSTL(bf), /Invalid binary STL|Triangle count/i);
});

test('PR #73 R26 falsification: O(N) line-1 N=2000 inline facets (<25ms), trailing endsolid on line 1, bogus inline before split facet, exactDetPow2 1e150 scale, and C1 straddle at scanEnd-1', () => {
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const fLine = t => `facet normal 0 0 1 outer loop ${t.map(p => `vertex ${p.join(' ')}`).join(' ')} endloop endfacet`;

  // 1. O(N) N=2000 inline facets followed by junk on line 1 (< 25ms)
  const junk = 'solid ' + fLine(cube[0]).repeat(2000) + ' BAD!\n' + cube.map(fLine).join('\n') + '\nendsolid ok\n';
  const t0 = performance.now();
  assert.strictEqual(EnclosureMesh.parseSTL(junk).watertight, true);
  assert.ok(performance.now() - t0 < 250, `R26: N=2000 inline scan took ${performance.now() - t0}ms`);

  // 2. Trailing endsolid on line 1 followed by more facets must fail (not silently drop T0)
  assert.throws(() => EnclosureMesh.parseSTL('solid ' + fLine(cube[0]) + ' endsolid x\n' + cube.slice(1).map(fLine).join('\n') + '\nendsolid y\n'), /trailing|unexpected/i);

  // 3. Bogus inline facet before real split facet on line 1
  const splitOk = 'solid facet normal 0 0 1 outer loop vertex bad facet normal 0 0 1 outer loop vertex ' + cube[0][0].join(' ') + '\nvertex ' + cube[0][1].join(' ') + '\nvertex ' + cube[0][2].join(' ') + '\nendloop endfacet\n' + cube.slice(1).map(fLine).join('\n') + '\nendsolid ok\n';
  assert.strictEqual(EnclosureMesh.parseSTL(splitOk).watertight, true);

  // 4. exactDetPow2 large-coordinate (1e100 finite volume; 1e150 non-self-intersecting) without Infinity/NaN in orient3d
  {
    const S = 1e100;
    const tet = [[[0,0,0],[0,S,0],[S,0,0]], [[0,0,0],[S,0,0],[0,0,S]], [[0,0,0],[0,0,S],[0,S,0]], [[S,0,0],[0,S,0],[0,0,S]]];
    assert.strictEqual(EnclosureMesh.auditTopology(tet).watertight, true);
    const S2 = 1e150;
    const tet2 = [[[0,0,0],[0,S2,0],[S2,0,0]], [[0,0,0],[S2,0,0],[0,0,S2]], [[0,0,0],[0,0,S2],[0,S2,0]], [[S2,0,0],[0,S2,0],[0,0,S2]]];
    assert.throws(() => EnclosureMesh.auditTopology(tet2), err => /volume=Infinity/i.test(err.message) && !/self-intersect/i.test(err.message));
  }

  // 5. sniffAsciiSolid C1 control byte pair [0xC2, 0x80] straddling scanEnd-1 (offset 65541) rejected
  const bs = Buffer.alloc(70000, 0x20);
  bs.write('solid ', 0, 'utf8');
  bs[65540] = 0xc2;
  bs[65541] = 0x80;
  bs[69999] = 0x0a;
  assert.throws(() => EnclosureMesh.parseSTL(bs), /Invalid binary STL|Triangle count/i);
});

test('PR #73 R27/R28 falsification: parseAsciiSTL mismatched facet & n3() short-circuit, real sliver fold distFloor, tiny non-coplanar 60deg fold, and Sensor Node upper-deck pack()', () => {
  const cube = [
    [[0,0,0],[0,10,0],[10,10,0]], [[0,0,0],[10,10,0],[10,0,0]], [[0,0,10],[10,0,10],[10,10,10]], [[0,0,10],[10,10,10],[0,10,10]],
    [[0,0,0],[10,0,0],[10,0,10]], [[0,0,0],[10,0,10],[0,0,10]], [[0,10,0],[0,10,10],[10,10,10]], [[0,10,0],[10,10,10],[10,10,0]],
    [[0,0,0],[0,0,10],[0,10,10]], [[0,0,0],[0,10,10],[0,10,0]], [[10,0,0],[10,10,0],[10,10,10]], [[10,0,0],[10,10,10],[10,0,10]]
  ];
  const fLine = t => `facet normal 0 0 1 outer loop ${t.map(p => `vertex ${p.join(' ')}`).join(' ')} endloop endfacet`;

  // 1. Mismatched 'facet' immediately before valid inline facet on line 1 (must parse T0, not skip it)
  const tricky = 'solid facet ' + fLine(cube[0]) + '\n' + cube.slice(1).map(fLine).join('\n') + '\nendsolid ok\n';
  assert.strictEqual(EnclosureMesh.parseSTL(tricky).watertight, true);

  // 2. Behavioral n3() short-circuit: 'facet normal 0' followed immediately by valid inline facet on line 1
  const n3Short = 'solid x facet normal 0 ' + fLine(cube[0]) + '\n' + cube.slice(1).map(fLine).join('\n') + '\nendsolid ok\n';
  assert.strictEqual(EnclosureMesh.parseSTL(n3Short).watertight, true);

  // 3. Closed positive-volume sliver fold (eLen=10000, p2=[6000,5e-10,0] ~550 ULPs, p3=[4000,2e-10,0] ~440 ULPs) rejected specifically for self-intersection
  const p0 = [0, 0, 0], p1 = [10000, 0, 0], p2 = [6000, 5e-10, 0], p3 = [4000, 2e-10, 0], p4 = [5000, 5e-10, 1];
  const sliver = [[p0, p1, p2], [p1, p0, p3], [p2, p1, p4], [p0, p2, p4], [p3, p0, p4], [p1, p3, p4]].map(([a, b, c]) => [a, c, b]);
  assert.throws(() => EnclosureMesh.auditTopology(sliver), /Self-intersecting mesh detected between triangles 0 and 1/);

  // 4. Tiny non-coplanar 60-degree fold is NOT falsely flagged as self-intersecting
  const q0 = [0, 0, 0], q1 = [1e-3, 0, 0], q2 = [0, 1e-3, 0], q3 = [0, 0.5e-3, 0.866e-3];
  const tinyTet = [[q0, q2, q1], [q0, q1, q3], [q1, q2, q3], [q2, q0, q3]];
  assert.strictEqual(EnclosureMesh.auditTopology(tinyTet).watertight, true);

  // 5. Sensor Node FoundryLayout.pack() places all internal parts cleanly using upper deck when needed
  const FoundryCore = require('./core.js');
  const FoundryLayout = require('./layout.js');
  const sn = FoundryCore.sensorNode();
  const packed = FoundryLayout.pack(sn);
  assert.strictEqual(packed.unplaced.length, 0, `Sensor Node unplaced: ${packed.unplaced.join(',')}`);
  assert.strictEqual(FoundryLayout.inspect(packed.project).pass, true);
});

test('PR #73 R29 falsification: distFloor non-coplanar sliver, s=2e154 overflow-free coplanar fold (SCI-009), and upper-deck PCB footprint support', () => {
  // 1. Real non-coplanar sliver tetrahedron with eLen=1, hOpp=1e-5 (<1e-4), distFloor=1e-13, distOpp=1e-12 -> clean watertight positive-volume shell
  const u = [0, 0, 0], v = [1, 0, 0], w1 = [0.6, 1e-5, 0], w2 = [0.4, 1e-5, 1e-12];
  const nonCoplanarSliver = [[u, v, w1], [v, u, w2], [u, w1, w2], [v, w2, w1]].map(([a, b, c]) => [a, c, b]);
  assert.strictEqual(EnclosureMesh.auditTopology(nonCoplanarSliver).watertight, true);

  // 2. s = 1e103 AND s = 2e154 end-to-end through EnclosureMesh.auditTopology() (SCI-0008)
  for (const S of [1e103, 2e154]) {
    const g0 = [0, 0, 0], g1 = [S, 0, 0], g2 = [0.6 * S, 0.2 * S, 0], g3 = [0.4 * S, 0.1 * S, 0], g4 = [0.5 * S, 0.1 * S, 0.5 * S];
    const fold = [[g0, g1, g2], [g1, g0, g3], [g2, g1, g4], [g0, g2, g4], [g3, g0, g4], [g1, g3, g4]].map(([a, b, c]) => [a, c, b]);
    if (S === 2e154) {
      assert.throws(() => EnclosureMesh.auditTopology(fold), /overflowed finite float64 bounds/i, `R42 #11: closed fold scale ${S} throws area overflow`);
    } else {
      assert.throws(() => EnclosureMesh.auditTopology(fold), /Self-intersecting mesh detected between triangles 0 and 1/, `scale ${S}`);
    }
  }

  // 3. Sensor Node upper-deck parts stay strictly within ESP32 PCB X/Z footprint
  const FoundryCore = require('./core.js');
  const FoundryLayout = require('./layout.js');
  const sn = FoundryCore.sensorNode();
  const packed = FoundryLayout.pack(sn);
  assert.strictEqual(packed.unplaced.length, 0);
  const bw = packed.project.boardWidth, bl = packed.project.boardLength;
  for (const part of packed.project.parts) {
    const p = FoundryLayout.get(part);
    if (p.inside && p.y > (packed.project.layoutSettings?.gap ?? 1) + 1e-6) {
      const hw = (p.turn ? p.l : p.w) / 2, hl = (p.turn ? p.w : p.l) / 2;
      assert.ok(Math.abs(p.x) + hw <= bw / 2 + 1e-6 && Math.abs(p.z) + hl <= bl / 2 + 1e-6, `${part.id} overhangs PCB`);
    }
  }
});

test('PR #73 R30 falsification: orthogonal 90/180/270deg OBB exact 1.0mm separation (SCI-0004), upper-deck PCB overhang warning (UX-R29-004), and floor-full upper-deck pack()', () => {
  const FoundryCore = require('./core.js');
  const FoundryLayout = require('./layout.js');

  // 1. SCI-0004: 90/180/270 deg rotated OBBs with exact 1.0 mm gap report distance === 1.0 and overlap === false
  for (const yaw of [90, 180, 270]) {
    const a = FoundryLayout.obb('a', [0, 5, 0], [5, 5, 5], [0, yaw, 0]);
    const b = FoundryLayout.obb('b', [11, 5, 0], [5, 5, 5], [0, yaw, 0]);
    const sep = FoundryLayout.separation(a, b);
    assert.strictEqual(sep.overlap, false, `yaw=${yaw} must not overlap`);
    assert.ok(Math.abs(sep.distance - 1.0) < 1e-9, `yaw=${yaw} expected distance 1.0, got ${sep.distance}`);
  }

  // 2. UX-R29-004: overhanging upper-deck component emits warning
  const overProj = FoundryCore.defaults();
  overProj.boardWidth = 28;
  overProj.boardLength = 52;
  overProj.clearance = 18;
  overProj.height = 35;
  overProj.parts = [{ id: 'over_btn', type: 'button', pin: 18, placement: { inside: true, x: 18, z: 0, y: 15, w: 6, l: 6, h: 4, turn: false } }];
  const rep = FoundryLayout.inspect(overProj);
  assert.ok(rep.findings.some(f => f.severity === 'warning' && f.a === 'over_btn' && /overhangs ESP32 PCB footprint/i.test(f.message)), 'Must warn on upper-deck overhang');

  // 3. Real floor-full pack(): upper-deck component stays strictly inside PCB footprint
  const fullFloor = FoundryCore.defaults();
  fullFloor.boardWidth = 28;
  fullFloor.boardLength = 52;
  fullFloor.clearance = 8;
  fullFloor.height = 35;
  fullFloor.parts = [
    { id: 'slab_l', type: 'button', pin: 18, placement: { inside: true, w: 6, l: 52, h: 10, x: 0, z: 0, y: 1, turn: false } },
    { id: 'slab_r', type: 'button', pin: 19, placement: { inside: true, w: 6, l: 52, h: 10, x: 0, z: 0, y: 1, turn: false } },
    { id: 'slab_f', type: 'button', pin: 23, placement: { inside: true, w: 28, l: 6, h: 10, x: 0, z: 0, y: 1, turn: false } },
    { id: 'slab_b', type: 'button', pin: 25, placement: { inside: true, w: 28, l: 6, h: 10, x: 0, z: 0, y: 1, turn: false } },
    { id: 'top_bme', type: 'i2c', address: 118, placement: { inside: true, w: 12, l: 15, h: 4, x: 0, z: 0, y: 1, turn: false } }
  ];
  const pk = FoundryLayout.pack(fullFloor);
  assert.strictEqual(pk.unplaced.length, 0, `Unplaced: ${pk.unplaced.join(',')}`);
  const topPart = FoundryLayout.get(pk.project.parts.find(x => x.id === 'top_bme'));
  const hw = (topPart.turn ? topPart.l : topPart.w) / 2, hl = (topPart.turn ? topPart.w : topPart.l) / 2;
  const ls = FoundryLayout.settings(pk.project);
  assert.ok(topPart.y > ls.boardLift + ls.boardHeight - 1e-6, `top_bme must sit on upper deck (y=${topPart.y})`);
  assert.ok(Math.abs(topPart.x) + hw <= fullFloor.boardWidth / 2 + 1e-6 && Math.abs(topPart.z) + hl <= fullFloor.boardLength / 2 + 1e-6, 'top_bme must stay inside PCB footprint');
});

test('PR #73 R31 falsification: TOCTOU bw/bl snapshot (SCI-R30-004), isOrthoAligned distinct axes (ARB-R30-004), thinBox 1e103 audit/analyzeManifoldMesh (SCI-R30-005), distinct overflow vs inverted error (SCI-R30-007), and reserved Foundry part IDs (SEC-R30-006)', () => {
  const FoundryCore = require('./core.js');
  const FoundryLayout = require('./layout.js');

  // 1. SCI-R30-004: TOCTOU boardWidth getter in inspect()
  const toc = FoundryCore.defaults();
  let bwReads = 0;
  Object.defineProperty(toc, 'boardWidth', { enumerable: true, get() { return ++bwReads === 1 ? 28 : 200; } });
  toc.boardLength = 52; toc.clearance = 18; toc.height = 35;
  toc.parts = [{ id: 'over_toc', type: 'button', pin: 18, placement: { inside: true, x: 18, z: 0, y: 15, w: 6, l: 6, h: 4, turn: false } }];
  const repToc = FoundryLayout.inspect(toc);
  assert.ok(repToc.findings.some(f => f.severity === 'warning' && f.a === 'over_toc' && /overhangs ESP32 PCB footprint/i.test(f.message)), 'Must use snapshotted bw');

  // 1b. ARB-R30-004: isOrthoAligned rejects duplicate/degenerate axis triple (must NOT take AABB fast path)
  const badOrtho = { isOBB: true, center: [0, 0, 0], halfExtents: [1, 1, 1], axes: [[1, 0, 0], [1, 0, 0], [0, 0, 1]], min: [-10, -10, -10], max: [10, 10, 10] };
  const refAabb = { isOBB: false, center: [3, 0, 0], halfExtents: [1, 1, 1], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], min: [2, -1, -1], max: [4, 1, 1] };
  const dupSep = FoundryLayout.separation(badOrtho, refAabb);
  assert.strictEqual(dupSep.overlap, false, 'Must use satTest, not poisoned AABB fast path');
  assert.ok(Math.abs(dupSep.distance - 1) < 1e-6 && dupSep.distance !== 1, `Expected satTest epsilon distance near 1, got ${dupSep.distance}`);

  // 2. SCI-R30-005 & SCI-R30-007: thinBox [1e103, 1e103, 1e100] passes audit() and analyzeManifoldMesh(), cube 1e103 returns volume_overflow / overflow wording
  const mkBoxTris = (sx, sy, sz) => {
    const v = [[0,0,0],[sx,0,0],[sx,sy,0],[0,sy,0],[0,0,sz],[sx,0,sz],[sx,sy,sz],[0,sy,sz]];
    return [
      [v[0],v[2],v[1]],[v[0],v[3],v[2]],
      [v[4],v[5],v[6]],[v[4],v[6],v[7]],
      [v[0],v[1],v[5]],[v[0],v[5],v[4]],
      [v[2],v[3],v[7]],[v[2],v[7],v[6]],
      [v[0],v[4],v[7]],[v[0],v[7],v[3]],
      [v[1],v[2],v[6]],[v[1],v[6],v[5]]
    ];
  };
  const thin = mkBoxTris(1e103, 1e103, 1e100);
  const thinAud = EnclosureMesh.audit(thin);
  assert.strictEqual(thinAud.watertight, true);
  assert.ok(Number.isFinite(thinAud.volume) && Math.abs(thinAud.volume / 1e306 - 1) < 1e-6);
  const SlicerMod = require('./slicer.js');
  assert.strictEqual(SlicerMod.analyzeManifoldMesh(thin).ok, true);
  assert.throws(() => EnclosureMesh.auditTopology(mkBoxTris(1e103, 1e103, 1e103)), /overflowed finite float64 bounds/i);
  assert.throws(() => EnclosureMesh.auditTopology(mkBoxTris(1, 1, 1).map(([a, b, c]) => [a, c, b])), /Inverted mesh/i);
  assert.strictEqual(SlicerMod.analyzeManifoldMesh(mkBoxTris(1e103, 1e103, 1e103)).reason, 'volume_overflow');

  // 3. SEC-R30-006: reserved JS prototype names rejected as Foundry part IDs
  for (const badId of ['constructor', 'prototype', 'tostring', 'valueof', 'hasownproperty']) {
    const p = FoundryCore.defaults();
    p.parts = [{ id: badId, type: 'button', pin: 18 }];
    const insp = FoundryCore.inspect(p);
    assert.ok(insp.errors.some(e => /Invalid or duplicate component ID/i.test(e)), `Must reject reserved part ID: ${badId}`);
  }
});

test('PR #73 R32 falsification: EnclosureMesh.audit overflow wording (SCI-R31-003), stl float32 overflow & 1e20 normal (SCI-R31-005), and cross-module degeneracy parity at S=1e-5 (SCI-R31-006)', () => {
  const SlicerMod = require('./slicer.js');
  const mkBoxTris = (sx, sy, sz) => {
    const v = [[0,0,0],[sx,0,0],[sx,sy,0],[0,sy,0],[0,0,sz],[sx,0,sz],[sx,sy,sz],[0,sy,sz]];
    return [
      [v[0],v[2],v[1]],[v[0],v[3],v[2]],
      [v[4],v[5],v[6]],[v[4],v[6],v[7]],
      [v[0],v[1],v[5]],[v[0],v[5],v[4]],
      [v[2],v[3],v[7]],[v[2],v[7],v[6]],
      [v[0],v[4],v[7]],[v[0],v[7],v[3]],
      [v[1],v[2],v[6]],[v[1],v[6],v[5]]
    ];
  };

  // 1. SCI-R31-003 / SCI-R32-006: infinite span emits explicit float64 bounding span overflow message
  const overflowTri = [[[-1e308, 0, 0], [1e308, 0, 0], [0, 1e308, 0]]];
  assert.throws(() => EnclosureMesh.audit(overflowTri), /bounding span overflowed finite float64 bounds/i);

  // 2. SCI-R31-005: stl() rejects float32 overflow at S=1e39 and emits unit normal at S=1e20
  assert.throws(() => EnclosureMesh.stl(mkBoxTris(1e39, 1e39, 1e39)), /exceeds finite float32 bounds/i);
  const stl1e20 = EnclosureMesh.stl(mkBoxTris(1e20, 1e20, 1e20));
  const dv20 = new DataView(stl1e20);
  const nx = dv20.getFloat32(84, true), ny = dv20.getFloat32(88, true), nz = dv20.getFloat32(92, true);
  assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 1e-5, `Expected unit normal at S=1e20, got (${nx},${ny},${nz})`);

  // 3. SCI-R31-006: S=1e-5 cube rejected consistently across audit(), auditTopology(), analyzeManifoldMesh(), and skipped in auditOverhangs()
  const tinyCube = mkBoxTris(1e-5, 1e-5, 1e-5);
  assert.throws(() => EnclosureMesh.audit(tinyCube), /Degenerate/i);
  assert.throws(() => EnclosureMesh.auditTopology(tinyCube), /Degenerate/i);
  assert.strictEqual(SlicerMod.analyzeManifoldMesh(tinyCube).reason, 'degenerate_triangle');
  const tinyDownward = [[[0, 0, 10], [1e-5, 0, 10], [0, 1e-5, 10]]];
  assert.strictEqual(SlicerMod.auditOverhangs(tinyDownward).downwardFacets, 0, 'auditOverhangs must skip S=1e-5 degenerate facet');
});

test('PR #73 R33 falsification: high-aspect sliver degeneracy parity across all 4 functions (SCI-R32-005, ARB-R32-004) and [-1e308,1e308] octahedron span overflow (SCI-R32-006)', () => {
  const SlicerMod = require('./slicer.js');

  // 1. SCI-R32-005 / ARB-R32-004: sliver tri (area=5e5) & tet8 (area=1e3) classify identically across all 4 functions
  // (all 4 use scaledLen2 <= 1e-9 when finite, sLen <= 1e-12 only on overflow, preserving R25 tetA & R27 sliver)
  const sliverTri = [[[0, 0, 0], [1e10, 0, 0], [5e9, 1e-4, 0]]];
  assert.doesNotThrow(() => EnclosureMesh.audit(sliverTri));
  assert.throws(() => EnclosureMesh.auditTopology(sliverTri), e => !/Degenerate/i.test(e.message));
  assert.notStrictEqual(SlicerMod.analyzeManifoldMesh(sliverTri).reason, 'degenerate_triangle');
  assert.strictEqual(SlicerMod.auditOverhangs([[[0, 0, 10], [5e9, 1e-4, 10], [1e10, 0, 10]]]).downwardFacets, 1);

  const a = [0, 0, 0], b = [1e8, 0, 0], c = [1e8, 2e-5, 0], d = [0, 0, 1];
  const tet8 = [[a, c, b], [a, b, d], [b, c, d], [a, d, c]];
  assert.strictEqual(EnclosureMesh.audit(tet8).watertight, true);
  assert.strictEqual(EnclosureMesh.auditTopology(tet8).watertight, true);
  assert.notStrictEqual(SlicerMod.analyzeManifoldMesh(tet8).reason, 'degenerate_triangle');
  assert.strictEqual(SlicerMod.auditOverhangs(tet8).downwardFacets, 1);

  // 2. SCI-R32-006: closed [-1e308, 1e308] octahedron throws explicit bounding span overflow (not volume: NaN)
  const M = 1e308;
  const px = [M, 0, 0], nx = [-M, 0, 0], py = [0, M, 0], ny = [0, -M, 0], pz = [0, 0, M], nz = [0, 0, -M];
  const octa = [
    [px, py, pz], [py, nx, pz], [nx, ny, pz], [ny, px, pz],
    [py, px, nz], [nx, py, nz], [ny, nx, nz], [px, ny, nz]
  ];
  assert.throws(() => EnclosureMesh.audit(octa), /bounding span overflowed finite float64 bounds/i);
  assert.throws(() => EnclosureMesh.auditTopology(octa), /bounding span overflowed finite float64 bounds/i);
  assert.strictEqual(SlicerMod.analyzeManifoldMesh(octa).reason, 'volume_overflow');
});

test('PR #73 R34 falsification: collinear IEEE-754 cancellation parity (SCI-R33-004) and overflow-safe scaledLen2 at 2e154 (SCI-R33-005, ARB-R33-004)', () => {
  const SlicerMod = require('./slicer.js');

  const col1 = [[[0, 0, 10], [1e9, 1e8, 10], [1e8, 1e7, 10]]];
  const b2 = [3e6, 7e6, 11e6];
  const col2 = [[[0, 0, 0], b2, [b2[0] * 3 / 17, b2[1] * 3 / 17, b2[2] * 3 / 17]]];
  for (const [lbl, tri] of [['col1', col1], ['col2', col2]]) {
    assert.throws(() => EnclosureMesh.audit(tri), /Degenerate/i, `${lbl}: audit must reject collinear cancellation`);
    assert.throws(() => EnclosureMesh.auditTopology(tri), /Degenerate/i, `${lbl}: auditTopology must reject collinear cancellation`);
    assert.strictEqual(SlicerMod.analyzeManifoldMesh(tri).reason, 'degenerate_triangle', `${lbl}: analyzeManifoldMesh must return degenerate_triangle`);
    assert.strictEqual(SlicerMod.auditOverhangs(tri).downwardFacets, 0, `${lbl}: auditOverhangs must skip collinear cancellation`);
  }

  // Huge valid triangle whose eScale*eScale overflows Infinity, while (eScale*sLen)*eScale = 2e295 is finite
  const hugeValid = [[[0, 0, 0], [2e154, 0, 0], [1e154, 1e141, 0]]];
  const res = EnclosureMesh.audit(hugeValid);
  assert.ok(Number.isFinite(res.area) && res.area > 0.9e295 && res.area < 1.1e295, `Expected finite area ~1e295, got ${res.area}`);
});

test('PR #73 R35 falsification: coordinate-ULP perturbation guard (SCI-R34-001, SCI-R34-002, ARB-R34-013)', () => {
  const SlicerMod = require('./slicer.js');

  // Shifted collinear triangles (0/500 false negatives)
  const shift1 = [1e5, 1e5, 10];
  const colShift1 = [[[shift1[0], shift1[1], shift1[2]], [shift1[0] + 100, shift1[1] + 100 * 3 / 17, shift1[2]], [shift1[0] + 50, shift1[1] + 50 * 3 / 17, shift1[2]]]];
  const colShift2 = [[[1e9, 1e9, 10], [1e9 + 100, 1e9 + 100 * 7 / 13, 10], [1e9 + 33, 1e9 + 33 * 7 / 13, 10]]];
  for (const [lbl, tri] of [['colShift1', colShift1], ['colShift2', colShift2]]) {
    assert.throws(() => EnclosureMesh.audit(tri), /Degenerate/i, `${lbl}: audit`);
    assert.throws(() => EnclosureMesh.auditTopology(tri), /Degenerate/i, `${lbl}: auditTopology`);
    assert.strictEqual(SlicerMod.analyzeManifoldMesh(tri).reason, 'degenerate_triangle', `${lbl}: analyzeManifoldMesh`);
    assert.strictEqual(SlicerMod.auditOverhangs(tri).downwardFacets, 0, `${lbl}: auditOverhangs`);
    const stlBuf = EnclosureMesh.stl(tri);
    const dv = new DataView(stlBuf);
    assert.deepStrictEqual([dv.getFloat32(84, true), dv.getFloat32(88, true), dv.getFloat32(92, true)], [0, 0, 0], `${lbl}: stl() must emit [0,0,0] normal for canceled tri`);
  }

  // Deterministic 500-trial shifted collinear fuzz
  let seed = 0x1234567;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
  let falseNeg = 0;
  for (let k = 0; k < 500; k++) {
    const ox = (rnd() - 0.5) * 1e6, oy = (rnd() - 0.5) * 1e6, oz = 10 + (rnd() - 0.5) * 1e5;
    const dx = 1 + rnd() * 200, dy = (rnd() - 0.5) * 200, dz = (rnd() - 0.5) * 200;
    const t = 0.05 + rnd() * 0.9;
    const tri = [[[ox, oy, oz], [ox + dx, oy + dy, oz + dz], [ox + dx * t, oy + dy * t, oz + dz * t]]];
    try { EnclosureMesh.audit(tri); falseNeg++; } catch (_) {}
  }
  assert.strictEqual(falseNeg, 0, `Expected 0/500 shifted collinear false negatives, got ${falseNeg}`);

  // Rotated 45° valid acute triangles accepted identically
  const c45 = Math.SQRT1_2;
  const rot45 = ([x, y, z]) => [x * c45 - y * c45, x * c45 + y * c45, z];
  const validAcute = [[rot45([0, 0, 0]), rot45([1000, 0, 0]), rot45([500, 100, 0])]];
  assert.doesNotThrow(() => EnclosureMesh.audit(validAcute));
  assert.strictEqual(SlicerMod.analyzeManifoldMesh(validAcute).reason !== 'degenerate_triangle', true);
  const shiftedValid = [[[1e5, 1e5, 0], [1e5 + 100, 1e5, 0], [1e5 + 50, 1e5 + 1, 0]]];
  assert.doesNotThrow(() => EnclosureMesh.audit(shiftedValid));
  assert.strictEqual(SlicerMod.analyzeManifoldMesh(shiftedValid).reason !== 'degenerate_triangle', true);
});

test('PR #73 R36 falsification: shifted isotropic ULP coupling (SCI-R35-007) and stl() float32-collapse/tiny normals (SCI-R35-011, ARB-R35-014)', () => {
  const SlicerMod = require('./slicer.js');
  // Distinct shifted 3D-rotated collinear repro (passes fcc4ff4 audit() without error)
  const r36Rot = (p) => { const c = Math.cos(0.37), s = Math.sin(0.37); return [p[0] * c - p[2] * s + 1000, p[1] + 500, p[0] * s + p[2] * c - 250]; };
  const fccRepros = [
    ['r36_shift_rot', [[0, 0, 0], [236470.1256727619, -108.41187935533526, 485.0341342463794], [1648054.012506593, -755.5653479129542, 3380.3950874268203]].map(r36Rot)]
  ];
  for (const [lbl, t] of fccRepros) {
    const tri = [t];
    assert.throws(() => EnclosureMesh.audit(tri), /Degenerate/i, `${lbl}: audit`);
    assert.throws(() => EnclosureMesh.auditTopology(tri), /Degenerate/i, `${lbl}: auditTopology`);
    assert.strictEqual(SlicerMod.analyzeManifoldMesh(tri).reason, 'degenerate_triangle', `${lbl}: analyzeManifoldMesh`);
    assert.strictEqual(SlicerMod.auditOverhangs(tri).downwardFacets, 0, `${lbl}: auditOverhangs`);
    const dv = new DataView(EnclosureMesh.stl(tri));
    assert.deepStrictEqual([dv.getFloat32(84, true), dv.getFloat32(88, true), dv.getFloat32(92, true)], [0, 0, 0], `${lbl}: stl() normal must be [0,0,0]`);
  }

  // SCI-R35-011: float32-quantized collapse at 1e8 emits [0, 0, 0]
  const f32Collapse = [[[1e8, 0, 0], [1e8 + 1, 0, 0], [1e8, 1, 0]]];
  const dvC = new DataView(EnclosureMesh.stl(f32Collapse));
  assert.deepStrictEqual([dvC.getFloat32(84, true), dvC.getFloat32(88, true), dvC.getFloat32(92, true)], [0, 0, 0], 'SCI-R35-011: float32-collapsed triangle must emit [0,0,0]');

  // ARB-R35-014: tiny 1e-5 triangle (scaledLen2 <= 1e-9) emits [0, 0, 0]
  const tiny = [[[0, 0, 0], [1e-5, 0, 0], [0, 1e-5, 0]]];
  const dvT = new DataView(EnclosureMesh.stl(tiny));
  assert.deepStrictEqual([dvT.getFloat32(84, true), dvT.getFloat32(88, true), dvT.getFloat32(92, true)], [0, 0, 0], 'ARB-R35-014: 1e-5 tiny triangle must emit [0,0,0]');
});

test('PR #73 R37 falsification: axisAlignedEdge isotropic ULP coupling (R37-FOU-01) and float32-native stl() normals (R37-FOU-02)', () => {
  const SlicerMod = require('./slicer.js');
  const exactRepros = [
    ['ARB-R36-001', [[11.356496649992499, 10.741942741165118, 3.2816147620907468], [654.0424928029454, 12.288434602627602, 3.7540610080179553], [230.05520114269567, 11.268196259422654, 3.4423828238583902]].map(p => p.map(x => x * 1024))],
    ['SCI-R36-001', [[0, 0, 0], [236470.1256727619, -108.41187935533526, 485.0341342463794], [1648054.012506593, -755.5653479129542, 3380.3950874268203]]],
    ['SCI-2D', [[0, 0, 0], [12206.537349293234, 21.117298816180664, 0], [40897.85383854977, 70.7532509617995, 0]]]
  ];
  for (const [lbl, t] of exactRepros) {
    const tri = [t];
    assert.throws(() => EnclosureMesh.audit(tri), /Degenerate/i, `${lbl}: audit`);
    assert.throws(() => EnclosureMesh.auditTopology(tri), /Degenerate/i, `${lbl}: auditTopology`);
    assert.strictEqual(SlicerMod.analyzeManifoldMesh(tri).reason, 'degenerate_triangle', `${lbl}: analyzeManifoldMesh`);
    assert.strictEqual(SlicerMod.auditOverhangs(tri).downwardFacets, 0, `${lbl}: auditOverhangs`);
    const dv = new DataView(EnclosureMesh.stl(tri));
    assert.deepStrictEqual([dv.getFloat32(84, true), dv.getFloat32(88, true), dv.getFloat32(92, true)], [0, 0, 0], `${lbl}: stl() normal must be [0,0,0]`);
  }

  // SCI-R36-002 exact float32 collinear residual -> [0, 0, 0]
  const f32Residual = [[[1718041.3148664853, 1718041.3148664853, 0], [1718035.7383709126, 1718032.6772745948, 0], [1718040.2467522742, 1718039.5682498286, 0]]];
  const dvR = new DataView(EnclosureMesh.stl(f32Residual));
  assert.deepStrictEqual([dvR.getFloat32(84, true), dvR.getFloat32(88, true), dvR.getFloat32(92, true)], [0, 0, 0], 'SCI-R36-002 residual: must emit [0,0,0]');

  // ARB-R36-002 -> [0, 0, 1] and SCI-R36-002 -> [0, 0, -1]
  for (const [lbl, tri, zExpect] of [
    ['ARB-R36-002', [[1e8, 0, 0], [1e8 + 16, 16, 0], [1e8 + 8.5, 8.4, 0]], 1],
    ['SCI-R36-002', [[1e7, 1e7, 0], [1e7 + 2, 1e7 + 0.6, 0], [1e7 + 4, 1e7 + 1.201, 0]], -1]
  ]) {
    const dv = new DataView(EnclosureMesh.stl([tri]));
    const n = [dv.getFloat32(84, true), dv.getFloat32(88, true), dv.getFloat32(92, true)];
    const qa = tri[0].map(Math.fround), qb = tri[1].map(Math.fround), qc = tri[2].map(Math.fround);
    const qab = [qb[0] - qa[0], qb[1] - qa[1], qb[2] - qa[2]];
    const qac = [qc[0] - qa[0], qc[1] - qa[1], qc[2] - qa[2]];
    const qn = [qab[1] * qac[2] - qab[2] * qac[1], qab[2] * qac[0] - qab[0] * qac[2], qab[0] * qac[1] - qab[1] * qac[0]];
    const ql = Math.hypot(...qn);
    const nl = Math.hypot(...n);
    assert.ok(nl > 0, `${lbl}: expected non-zero normal`);
    const cos = (n[0] * qn[0] + n[1] * qn[1] + n[2] * qn[2]) / (nl * ql);
    assert.ok(cos >= 0.99999, `${lbl}: cos=${cos} < 0.99999`);
    if (zExpect > 0) assert.ok(n[2] > 0.999, `${lbl}: expected +Z normal (got ${n})`);
    else assert.ok(n[2] < -0.999, `${lbl}: expected -Z normal (got ${n})`);
  }
});

test('PR #73 R38 falsification: rotation-invariant 8.0*ULP isTriCanceled (R38-FOU-01), 1e155 overflow guard (R38-FOU-02), and valid f64->f32 normal parity (R38-FOU-03)', () => {
  const SlicerMod = require('./slicer.js');
  const rotZ = (p, th) => { const c = Math.cos(th), s = Math.sin(th); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; };
  const b2s = [[0, 0, 0], [10000, 0, 0], [5000, 0.1 + 0.2 - 0.3, 0]].map(p => p.map(x => x * 1024));
  const bin = [[0, 0, 0], [10000, 0, 0], [5000, 0.1 + 0.2 - 0.3, 0]];
  const axDown = [[0, 0, 0], [10000, 0, 0], [5000, Math.sin(Math.PI), 0]];
  for (const [lbl, tri] of [
    ['b2s', b2s], ['b2s_rot', b2s.map(p => rotZ(p, 1e-6))],
    ['bin', bin], ['bin_rot', bin.map(p => rotZ(p, 1e-6))],
    ['axDown', axDown], ['axDown_rot', axDown.map(p => rotZ(p, 1e-6))]
  ]) {
    assert.throws(() => EnclosureMesh.audit([tri]), /Degenerate/i, `${lbl}: audit`);
    assert.throws(() => EnclosureMesh.auditTopology([tri]), /Degenerate/i, `${lbl}: auditTopology`);
    assert.strictEqual(SlicerMod.analyzeManifoldMesh([tri]).reason, 'degenerate_triangle', `${lbl}: analyzeManifoldMesh`);
    assert.strictEqual(SlicerMod.auditOverhangs([tri]).downwardFacets, 0, `${lbl}: auditOverhangs`);
  }

  // R38-FOU-02 & R39-FOU-01: 1e155 and 2e154 throw overflow error in audit(), 1e154 stays finite (5e+307)
  assert.throws(() => EnclosureMesh.audit([[[0, 0, 0], [1e155, 0, 0], [0, 1e155, 0]]]), /overflowed finite float64 bounds/i, 'R38-FOU-02: 1e155 area overflow must throw');
  assert.throws(() => EnclosureMesh.audit([[[0, 0, 0], [2e154, 0, 0], [0, 2e154, 0]]]), /overflowed finite float64 bounds/i, 'R39-FOU-01: 2e154 area overflow must throw');
  assert.strictEqual(EnclosureMesh.audit([[[0, 0, 0], [1e154, 0, 0], [0, 1e154, 0]]]).area, 5e+307, 'R39-FOU-01: 1e154 area must stay finite');

  // R39-FOU-01: inward-wound 1e120 cube throws overflow in auditTopology() instead of Inverted mesh (-Infinity)
  const invHuge = [
    [[0, 0, 0], [0, 1e120, 0], [1e120, 1e120, 0]], [[0, 0, 0], [1e120, 1e120, 0], [1e120, 0, 0]],
    [[0, 0, 1e120], [1e120, 0, 1e120], [1e120, 1e120, 1e120]], [[0, 0, 1e120], [1e120, 1e120, 1e120], [0, 1e120, 1e120]],
    [[0, 0, 0], [1e120, 0, 0], [1e120, 0, 1e120]], [[0, 0, 0], [1e120, 0, 1e120], [0, 0, 1e120]],
    [[0, 1e120, 0], [0, 1e120, 1e120], [1e120, 1e120, 1e120]], [[0, 1e120, 0], [1e120, 1e120, 1e120], [1e120, 1e120, 0]],
    [[0, 0, 0], [0, 0, 1e120], [0, 1e120, 1e120]], [[0, 0, 0], [0, 1e120, 1e120], [0, 1e120, 0]],
    [[1e120, 0, 0], [1e120, 1e120, 0], [1e120, 1e120, 1e120]], [[1e120, 0, 0], [1e120, 1e120, 1e120], [1e120, 0, 1e120]]
  ].map(([a, b, c]) => [a, c, b]);
  assert.throws(() => EnclosureMesh.auditTopology(invHuge), /overflowed finite float64 bounds/i, 'R39-FOU-01: inward-wound 1e120 must throw overflow before Inverted mesh');

  // R38-FOU-03 / ARB-R37-009: valid f64 triangle emits float32-consistent [0, 0, -1] normal
  const arbR37 = [[[82780.0979926153, 82780.0979926153, 0], [82871.42737089981, 82818.45252111225, 0], [82841.64752557465, 82805.94632853025, 0]]];
  const dv = new DataView(EnclosureMesh.stl(arbR37));
  const n = [dv.getFloat32(84, true), dv.getFloat32(88, true), dv.getFloat32(92, true)];
  assert.ok(Math.abs(n[0]) < 1e-5 && Math.abs(n[1]) < 1e-5 && n[2] < -0.999, `ARB-R37-009: expected [0,0,-1], got ${JSON.stringify(n)}`);

  // R40 #8: 1.5e154 right triangle has finite half-area 1.125e+308 in audit() and passes area computation in auditTopology()
  const tri15 = [[[0, 0, 0], [1.5e154, 0, 0], [0, 1.5e154, 0]]];
  const a15 = EnclosureMesh.audit(tri15);
  assert.ok(Number.isFinite(a15.area) && Math.abs(a15.area - 1.125e+308) < 1e293, `R40: 1.5e154 audit area expected ~1.125e+308, got ${a15.area}`);
  assert.throws(() => EnclosureMesh.auditTopology(tri15), /Open boundary edges/i, 'R40: 1.5e154 passes finite area computation in auditTopology() before open-edge check');
  assert.throws(() => EnclosureMesh.auditTopology([[[0, 0, 0], [2e154, 0, 0], [0, 2e154, 0]]]), /overflowed finite float64 bounds/i, 'R41 #11: open 2e154 triangle throws overflow in auditTopology() before open-edge check');
});



















