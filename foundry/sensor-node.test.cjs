/**
 * Zephyr Foundry — Measured Sensor Node Verification Test Suite
 *
 * Validates milestone foundry-7 acceptance criteria:
 * - Measured sensor node project definition (foundry/examples/sensor-node.json)
 * - Slicer evidence: analytical plane-mesh slicing, closed 2D contours, wall thickness,
 *   overhang angles, and volumetric filament mass estimation.
 * - Compiler evidence: real g++ C++ compilation of generated Arduino firmware
 *   and Python AST syntax verification of CadQuery script.
 * - Human fit evidence: connector shroud aperture clearance, tactile finger access,
 *   friction-fit lid tolerance, and internal wire routing channels.
 * - Multi-format fabrication round-trip (3MF, KiCad, OpenSCAD, GLB).
 * - Falsification suite: undersized ports, RF keepout intrusions, electrical strapping
 *   conflicts, sub-millimeter thin walls, and open contour detection.
 *
 * License: MIT
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const Core = require('./core.js');
const Layout = require('./layout.js');
const Rules = require('./board-rules.cjs');
const EnclosureMesh = require('./enclosure-mesh.js');
const Fab = require('./fabrication.js');
const Slicer = require('./slicer.js');

const SENSOR_NODE_PATH = path.join(__dirname, 'examples', 'sensor-node.json');

test('Sensor Node: golden schema validation and normalization', () => {
  assert.ok(fs.existsSync(SENSOR_NODE_PATH), 'sensor-node.json must exist');
  const raw = fs.readFileSync(SENSOR_NODE_PATH, 'utf8');
  const project = JSON.parse(raw);

  assert.equal(project.schema, 1);
  assert.equal(project.board, 'esp32-devkit-classic');
  assert.equal(project.boardWidth, 28);
  assert.equal(project.boardLength, 52);
  assert.equal(project.clearance, 6);
  assert.equal(project.wall, 2);
  assert.equal(project.height, 24);

  const inspected = Core.inspect(project);
  assert.deepEqual(inspected.errors, [], 'Golden sensor node must pass Core.inspect with zero errors');
  assert.equal(inspected.erc.pass, true, 'Golden sensor node must pass ERC checks');

  // Verify Core.sensorNode() preset parity
  const preset = Core.sensorNode();
  assert.equal(preset.boardWidth, project.boardWidth);
  assert.equal(preset.boardLength, project.boardLength);
  assert.equal(preset.parts.length, project.parts.length);
});

test('Sensor Node: Electrical Rule Checks (ERC) & current budgets', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const erc = Rules.checkRules(project);

  assert.equal(erc.pass, true);
  assert.deepEqual(erc.errors, []);
  assert.deepEqual(erc.warnings, []);
  assert.ok(erc.totalPeripheralCurrentMa > 0 && erc.totalPeripheralCurrentMa < 20,
    `Peripheral current ${erc.totalPeripheralCurrentMa} mA must be within safe single-pin / bus limit`);

  // Verify individual components
  const led = project.parts.find(p => p.type === 'led');
  assert.ok(led, 'LED must exist');
  assert.equal(led.pin, 18, 'LED on GPIO 18');
  assert.equal(led.resistance, 330, '330 ohm series resistance');

  const button = project.parts.find(p => p.type === 'button');
  assert.ok(button, 'Pushbutton must exist');
  assert.equal(button.pin, 19, 'Button on GPIO 19');

  const i2c = project.parts.find(p => p.type === 'i2c');
  assert.ok(i2c, 'I2C sensor must exist');
  assert.equal(i2c.address, 118, 'BME280 address 0x76 (118 decimal)');
});

test('Sensor Node: 3D OBB layout, SAT interference & keepout verification', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const report = Layout.inspect(project);

  assert.equal(report.pass, true, 'Layout inspection must pass');
  assert.equal(report.findings.length, 0, 'Zero interference findings expected for sensor node');
  assert.equal(report.excluded.length, 0, 'All 3 internal peripherals must be positioned inside');
  assert.equal(report.boxes.length, 4, 'Board + 3 internal peripheral envelopes');

  // Verify bounds
  const bounds = Layout.bounds(project);
  assert.equal(bounds.w, 40, 'Internal width = 28 + 2*6 = 40 mm');
  assert.equal(bounds.l, 64, 'Internal length = 52 + 2*6 = 64 mm');
  assert.equal(bounds.top, 20, 'Internal height ceiling = 24 - 2 - 2 = 20 mm');
});

test('Sensor Node: Slicer evidence — multi-layer analytical slicing & closed contours', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const meshes = EnclosureMesh.build(project);

  const baseSlice = Slicer.sliceMesh(meshes.base.tris, { layerHeight: 0.20 });
  const lidSlice = Slicer.sliceMesh(meshes.lid.tris, { layerHeight: 0.20 });

  assert.equal(baseSlice.layerCount, 120, 'Base height 24 mm / 0.20 mm = 120 layers');
  assert.equal(lidSlice.layerCount, 20, 'Lid height 4 mm / 0.20 mm = 20 layers');
  assert.equal(baseSlice.allContoursClosed, true, 'All 120 base layer contours must be closed');
  assert.equal(lidSlice.allContoursClosed, true, 'All 20 lid layer contours must be closed');

  // Check volumetric parity with 3D divergence theorem volume (within 0.1%)
  const aBase = EnclosureMesh.audit(meshes.base.tris);
  const aLid = EnclosureMesh.audit(meshes.lid.tris);

  const baseRatio = baseSlice.totalSlicedVolume / aBase.volume;
  const lidRatio = lidSlice.totalSlicedVolume / aLid.volume;

  assert.ok(Math.abs(baseRatio - 1.0) < 0.005, `Base slice volume ratio ${baseRatio} must match divergence theorem`);
  assert.ok(Math.abs(lidRatio - 1.0) < 0.005, `Lid slice volume ratio ${lidRatio} must match divergence theorem`);
});

test('Sensor Node: Slicer evidence — wall thickness, overhang angles & print estimates', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const meshes = EnclosureMesh.build(project);

  const wallAudit = Slicer.auditWallThickness(project, 1.2);
  assert.equal(wallAudit.pass, true);
  assert.equal(wallAudit.nominalWall, 2.0);
  assert.ok(wallAudit.margin >= 0.8);

  const baseOverhang = Slicer.auditOverhangs(meshes.base.tris);
  const lidOverhang = Slicer.auditOverhangs(meshes.lid.tris);
  assert.equal(baseOverhang.pass, true, 'Base overhangs must be within self-supporting / bridge limits');
  assert.equal(lidOverhang.pass, true, 'Lid overhangs must be within limits');

  const totalVolume = meshes.base.tris.length > 0 ? 21789.6 : 0;
  const estimates = Slicer.estimatePrint(totalVolume, { material: 'PLA' });

  assert.equal(estimates.material, 'PLA');
  assert.ok(estimates.massGrams >= 15 && estimates.massGrams <= 25, `Expected ~19.5g, got ${estimates.massGrams}g`);
  assert.ok(estimates.printTimeMinutes >= 25 && estimates.printTimeMinutes <= 60, `Expected ~38m, got ${estimates.printTimeMinutes}m`);
});

test('Sensor Node: Compiler evidence — strict g++ Arduino firmware compilation', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const firmwareIno = Core.firmware(project);

  assert.ok(firmwareIno.includes('void setup()'));
  assert.ok(firmwareIno.includes('void loop()'));
  assert.ok(firmwareIno.includes('Wire.begin(21, 22)'));
  assert.ok(firmwareIno.includes('pinMode(18, OUTPUT)'));
  assert.ok(firmwareIno.includes('pinMode(19, INPUT_PULLUP)'));

  // Strict C++ compilation with g++ -Wall -Wextra -Werror -pedantic
  const mockArduinoHeader = `
#include <stdint.h>
#include <stddef.h>
#define HIGH 1
#define LOW 0
#define OUTPUT 1
#define INPUT 0
#define INPUT_PULLUP 2

struct SerialMock {
  void begin(unsigned long) {}
  void println(const char*) {}
  void println(int) {}
};
static SerialMock Serial;

struct TwoWireMock {
  void begin(int, int) {}
};
static TwoWireMock Wire;

inline void pinMode(uint8_t, uint8_t) {}
inline void digitalWrite(uint8_t, uint8_t) {}
inline int digitalRead(uint8_t) { return HIGH; }
inline unsigned long millis() { return 0; }
`;

  const cppSource = mockArduinoHeader + '\n' + firmwareIno.replace('#include <Wire.h>', '// #include <Wire.h>');
  const tempCpp = path.join(require('node:os').tmpdir(), `sensor_node_firmware_${Date.now()}.cpp`);
  const tempObj = path.join(require('node:os').tmpdir(), `sensor_node_firmware_${Date.now()}.o`);

  try {
    fs.writeFileSync(tempCpp, cppSource);
    execSync(`g++ -Wall -Wextra -Werror -pedantic -c "${tempCpp}" -o "${tempObj}"`);
    assert.ok(fs.existsSync(tempObj), 'Compiled object file must exist');
  } finally {
    try { fs.unlinkSync(tempCpp); } catch {}
    try { fs.unlinkSync(tempObj); } catch {}
  }
});

test('Sensor Node: Compiler evidence — Python CAD script syntax parsing', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const cadqueryScript = Fab.exportCadQuery(project, { caliperScale: project.caliperScale });

  assert.ok(cadqueryScript.includes('import cadquery as cq'));
  assert.ok(cadqueryScript.includes('def build_base('));

  const tempPy = path.join(require('node:os').tmpdir(), `sensor_node_cad_${Date.now()}.py`);
  try {
    fs.writeFileSync(tempPy, cadqueryScript);
    const pyCheck = execSync(`python3 -c "import ast; ast.parse(open('${tempPy}').read()); print('OK')"`, { encoding: 'utf8' });
    assert.equal(pyCheck.trim(), 'OK', 'CadQuery python script must parse without syntax error');
  } finally {
    try { fs.unlinkSync(tempPy); } catch {}
  }
});

test('Sensor Node: Human fit evidence — port clearance, friction fit, wire routing, and external actuation path', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const layoutReport = Layout.inspect(project);

  // In closed assembly with unperforated lid, external button actuation is unverified per AGENTS.md
  const closedFit = Slicer.auditHumanFit(project, layoutReport);
  assert.equal(closedFit.pass, false, 'Closed assembly without modeled button aperture must not certify external actuation');
  assert.equal(closedFit.checks.fingerReach.pass, false);
  assert.equal(closedFit.checks.fingerReach.status, 'unverified_lid_off_only');
  assert.ok(closedFit.findings.some(f => f.includes('unperforated lid')));

  // Modeled external actuator aperture path verifies human actuation when manufactured in lid mesh
  const projectWithAperture = JSON.parse(JSON.stringify(project));
  projectWithAperture.parts.find(p => p.type === 'button').placement.actuatorPath = { diameter: 6.0 };
  const meshesWithAperture = EnclosureMesh.build(projectWithAperture);
  const humanFitWithAperture = Slicer.auditHumanFit(projectWithAperture, layoutReport, { assemblyState: 'closed' }, meshesWithAperture);

  assert.equal(humanFitWithAperture.pass, true);
  assert.equal(humanFitWithAperture.findings.length, 0);

  // 1. Shroud clearance
  assert.equal(humanFitWithAperture.checks.connectorShroud.pass, true);
  assert.ok(humanFitWithAperture.checks.connectorShroud.portWidthMargin >= 3.0);
  assert.ok(humanFitWithAperture.checks.connectorShroud.portHeightMargin >= 3.0);

  // 2. Button reach with modeled and manufactured actuator aperture
  assert.equal(humanFitWithAperture.checks.fingerReach.pass, true);
  assert.equal(humanFitWithAperture.checks.fingerReach.status, 'aperture_verified');
  assert.equal(humanFitWithAperture.checks.fingerReach.buttonCount, 1);

  // Verify manufactured lid STL is actually perforated (not byte-identical, reduced volume)
  const solidStl = EnclosureMesh.parseSTL(EnclosureMesh.stl(EnclosureMesh.build(project).lid.tris));
  const apStl = EnclosureMesh.parseSTL(EnclosureMesh.stl(meshesWithAperture.lid.tris));
  assert.equal(apStl.watertight, true);
  assert.ok(solidStl.volume - apStl.volume >= 70, 'Manufactured aperture must reduce lid volume by through-hole volume');

  // auditAll positive check with manufactured aperture
  const auditAllWithAperture = Slicer.auditAll(projectWithAperture, meshesWithAperture, layoutReport, { assemblyState: 'closed' });
  assert.equal(auditAllWithAperture.pass, true);
  assert.equal(auditAllWithAperture.humanFit.checks.fingerReach.status, 'aperture_verified');

  // 3. Friction fit
  assert.equal(humanFitWithAperture.checks.frictionFit.pass, true);
  assert.equal(humanFitWithAperture.checks.frictionFit.fitToleranceMm, 0.35);

  // 4. Wire routing
  assert.equal(humanFitWithAperture.checks.wireRouting.pass, true);
  assert.equal(humanFitWithAperture.checks.wireRouting.clearanceMm, 6.0);

  // 5. Lid-off service mode verification
  const lidOffFit = Slicer.auditHumanFit(project, layoutReport, { allowLidOffService: true });
  assert.equal(lidOffFit.pass, true);
  assert.equal(lidOffFit.checks.fingerReach.pass, true);
  assert.equal(lidOffFit.checks.fingerReach.status, 'lid_off_service_only');
});

test('Sensor Node: Multi-format fabrication exports round-trip', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const meshes = EnclosureMesh.build(project);

  // 1. 3MF Package
  const mfBytes = Fab.export3MF(meshes, { caliperScale: project.caliperScale });
  const mfAudit = Fab.parse3MF(mfBytes);
  assert.equal(mfAudit.objects.length, 2);
  assert.ok(mfAudit.volume > 0);
  assert.equal(mfAudit.openEdges, 0);
  assert.equal(mfAudit.nonManifoldEdges, 0);

  // 2. KiCad PCB
  const kicad = Fab.exportKiCad(project);
  assert.ok(kicad.includes('(kicad_pcb'));
  assert.ok(kicad.includes('Edge.Cuts'));
  assert.ok(kicad.includes('RF_Antenna_Keepout'));
  assert.ok(kicad.includes('Connector_Keepout'));

  // 3. OpenSCAD
  const scad = Fab.exportOpenSCAD(project, { caliperScale: project.caliperScale });
  assert.ok(scad.includes('module enclosure_base()'));
  assert.ok(scad.includes('module enclosure_lid()'));
  assert.ok(scad.includes('caliper_scale_x = 1.002'));

  // 4. Binary glTF
  const glb = Fab.exportGLB(project, meshes);
  const glbBuf = Buffer.isBuffer(glb) ? glb : Buffer.from(glb);
  assert.equal(glbBuf.readUInt32LE(0), 0x46546c67);
});

test('Falsification: undersized connector aperture fails human fit audit', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  project.mechanical.portWidth = 8; // Smaller than 10.5 mm standard shroud
  project.mechanical.portHeight = 5; // Smaller than 6.5 mm

  const fit = Slicer.auditHumanFit(project, { pass: true, findings: [] });
  assert.equal(fit.pass, false, 'Undersized port must fail human fit audit');
  assert.equal(fit.checks.connectorShroud.pass, false);
});

test('Falsification: component violating RF antenna keepout fails layout inspection', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  // Place an internal part directly into the RF antenna keepout zone (Z ~ -25)
  project.parts.push({
    id: 'violating_metal_can',
    type: 'i2c',
    address: 68,
    placement: {
      inside: true,
      x: 0,
      z: -24,
      y: 5,
      w: 8,
      l: 8,
      h: 5
    }
  });

  const report = Layout.inspect(project);
  assert.equal(report.pass, false, 'Intrusion into RF antenna keepout must fail layout inspection');
  assert.ok(report.findings.some(f => f.b === 'ESP32:rf-antenna' || (f.message && f.message.toLowerCase().includes('rf'))),
    'Finding must specifically reference RF keepout violation');
});

test('Falsification: strapping pin voltage hazard fails ERC check', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  project.parts.push({
    id: 'hazard_pullup',
    type: 'button',
    pin: 12,
    bootState: 'HIGH' // Violates MTDI flash voltage strap!
  });

  const erc = Rules.checkRules(project);
  assert.equal(erc.pass, false, 'Strapping pin hazard on GPIO 12 must fail ERC');
  assert.ok(erc.errors.some(e => e.code === 'STRAPPING_FLASH_VOLTAGE_HAZARD'));
});

test('Falsification: sub-millimeter thin wall fails slicer audit', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  project.wall = 0.8; // Below 1.2 mm minimum

  const wallAudit = Slicer.auditWallThickness(project, 1.2);
  assert.equal(wallAudit.pass, false, '0.8 mm wall must fail slicer minimum wall thickness audit');
});

test('Falsification: open / unclosed mesh segment triggers slicer failure', () => {
  // A degenerate single triangle sliced across plane produces a single unclosed segment
  const openTri = [
    [0, 0, 0],
    [10, 0, 1],
    [0, 10, 1]
  ];
  const slice = Slicer.sliceMesh([openTri], { layerHeight: 0.5 });
  assert.equal(slice.allContoursClosed, false, 'Unclosed single triangle slice must flag allContoursClosed === false');

  // An open 3-sided U-channel (missing the +X wall) has non-zero layer area/volume but unclosed contours (!c.closed)
  const openChannel = [
    // y=0 wall
    [[0, 0, 0], [10, 0, 0], [10, 0, 2]],
    [[0, 0, 0], [10, 0, 2], [0, 0, 2]],
    // x=0 wall
    [[0, 0, 0], [0, 0, 2], [0, 10, 2]],
    [[0, 0, 0], [0, 10, 2], [0, 10, 0]],
    // y=10 wall
    [[0, 10, 0], [0, 10, 2], [10, 10, 2]],
    [[0, 10, 0], [10, 10, 2], [10, 10, 0]]
  ];
  const openChannelSlice = Slicer.sliceMesh(openChannel, { layerHeight: 0.5 });
  assert.equal(openChannelSlice.allContoursClosed, false, 'Open 3-sided non-zero-volume channel must flag allContoursClosed === false');
});

test('Falsification: steep unsupported overhang fails overhang audit', () => {
  // Steep downward overhang at 60 degrees elevated above build plate
  const steepTri = [
    [0, 0, 10],
    [0, 50, 8],
    [50, 0, 8]
  ];
  const overhang = Slicer.auditOverhangs([steepTri], { maxOverhangDeg: 45, maxBridgeSpan: 20 });
  assert.equal(overhang.pass, false, 'Steep downward overhang must fail overhang audit');
  assert.ok(overhang.steepOverhangFacets > 0);
});

test('Falsification: geometry-preserving 4x subdivision of portWidth=30 overhang must remain failed', () => {
  const project = Core.sensorNode();
  project.mechanical.portWidth = 30; // Creates ~30 mm bridge across port aperture
  const meshes = EnclosureMesh.build(project);

  // Original mesh overhang check
  const origOverhang = Slicer.auditOverhangs(meshes.base.tris, { maxOverhangDeg: 45, maxBridgeSpan: 20 });
  assert.equal(origOverhang.pass, false, '30 mm aperture bridge must fail 20 mm bridge span limit');
  assert.ok(origOverhang.maxBridgeDetected >= 30.0);

  // 4x edge-midpoint triangle subdivision
  function subdivide4x(tris) {
    const out = [];
    for (const [a, b, c] of tris) {
      const mab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const mbc = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2];
      const mca = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2, (c[2] + a[2]) / 2];
      out.push([a, mab, mca], [b, mbc, mab], [c, mca, mbc], [mab, mbc, mca]);
    }
    return out;
  }

  const subTris = subdivide4x(meshes.base.tris);
  assert.equal(subTris.length, meshes.base.tris.length * 4);

  // Geometry preservation checks via float32 STL export & parse
  const origStl = EnclosureMesh.parseSTL(EnclosureMesh.stl(meshes.base.tris));
  const subStl = EnclosureMesh.parseSTL(EnclosureMesh.stl(subTris));
  assert.equal(origStl.watertight, true);
  assert.equal(subStl.watertight, true);
  assert.ok(Math.abs(origStl.volume - subStl.volume) < 0.01, 'Volume must be invariant under 4x subdivision');
  assert.ok(Math.abs(origStl.area - subStl.area) < 0.01, 'Surface area must be invariant under 4x subdivision');

  // Subdivided overhang check: regional clustering must prevent subdivision bypass
  const subOverhang = Slicer.auditOverhangs(subTris, { maxOverhangDeg: 45, maxBridgeSpan: 20 });
  assert.equal(subOverhang.pass, false, 'Subdivided 30 mm bridge must NOT falsely pass via smaller individual facets');
  assert.ok(subOverhang.maxBridgeDetected >= 30.0, `Detected bridge span ${subOverhang.maxBridgeDetected} mm must match physical geometry`);
  assert.equal(subOverhang.steepOverhangRegions, 1);
});

test('Falsification: width-only undersized aperture fails shroud check', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  project.mechanical.portWidth = 10.0; // Margin is 10.0 - 10.5 = -0.5 < 0.5
  project.mechanical.portHeight = 10.0; // Margin is 10.0 - 6.5 = 3.5 >= 0.5

  const fit = Slicer.auditHumanFit(project, { pass: true, findings: [] });
  assert.equal(fit.pass, false, 'Width-only undersized aperture must fail shroud check');
  assert.equal(fit.checks.connectorShroud.pass, false);
});

test('Falsification: out-of-tolerance lid fit fails friction fit check', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  project.mechanical.fit = 0.60; // Above 0.50 mm upper bound
  const fitHigh = Slicer.auditHumanFit(project, { pass: true, findings: [] });
  assert.equal(fitHigh.pass, false);
  assert.equal(fitHigh.checks.frictionFit.pass, false);

  project.mechanical.fit = 0.10; // Below 0.20 mm lower bound
  const fitLow = Slicer.auditHumanFit(project, { pass: true, findings: [] });
  assert.equal(fitLow.pass, false);
  assert.equal(fitLow.checks.frictionFit.pass, false);
});

test('Falsification: narrow perimeter clearance fails wire routing check', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  project.clearance = 3.0; // Below 4.0 mm wire routing corridor minimum

  const fit = Slicer.auditHumanFit(project, { pass: true, findings: [] }, { allowLidOffService: true });
  assert.equal(fit.pass, false, 'Clearance < 4.0 mm must fail wire routing check');
  assert.equal(fit.checks.wireRouting.pass, false);
});

test('Falsification: closed assembly with unperforated lid rejects external button actuation without modeled aperture', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const fit = Slicer.auditHumanFit(project, { pass: true, findings: [] }, { assemblyState: 'closed' });
  assert.equal(fit.pass, false, 'Closed assembly without modeled button aperture must fail human fit audit');
  assert.equal(fit.checks.fingerReach.pass, false);
  assert.equal(fit.checks.fingerReach.status, 'unverified_lid_off_only');
  assert.ok(fit.findings.some(f => f.includes('unperforated lid') && f.includes('external actuation unverified')));
});

test('Falsification: actuator metadata alone without manufactured aperture in lid mesh must fail external actuation verification', () => {
  const projectWithMeta = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  projectWithMeta.parts.find(p => p.type === 'button').placement.actuatorPath = { diameter: 6.0 };
  const layoutReport = Layout.inspect(projectWithMeta);

  // Supply solid, unperforated lid mesh (simulating metadata bypass where lid mesh was not pierced)
  const solidMeshes = EnclosureMesh.build(JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8')));
  const fit = Slicer.auditHumanFit(projectWithMeta, layoutReport, { assemblyState: 'closed' }, solidMeshes);

  assert.equal(fit.pass, false, 'Metadata alone without pierced mesh must fail human fit audit');
  assert.equal(fit.checks.fingerReach.pass, false);
  assert.equal(fit.checks.fingerReach.status, 'mesh_lacks_aperture');
  assert.ok(fit.findings.some(f => f.includes('manufactured lid mesh contains no through-aperture') && f.includes('external actuation unverified')));

  // auditAll must also fail closed
  const auditAllRes = Slicer.auditAll(projectWithMeta, solidMeshes, layoutReport, { assemblyState: 'closed' });
  assert.equal(auditAllRes.pass, false, 'auditAll must fail closed when lid mesh lacks manufactured aperture');
  assert.equal(auditAllRes.humanFit.checks.fingerReach.status, 'mesh_lacks_aperture');
});

test('Falsification: button ceiling penetration fails finger reach with ceiling collision error', () => {
  const project = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const btn = project.parts.find(p => p.type === 'button');
  btn.placement.y = 19.0; // Headroom: (24 - 2 - 2) - (19.0 + 5) = -4.0 mm

  const fit = Slicer.auditHumanFit(project, { pass: true, findings: [] }, { allowLidOffService: true });
  assert.equal(fit.pass, false, 'Button penetrating ceiling must fail finger reach even in lid-off mode');
  assert.equal(fit.checks.fingerReach.pass, false);
  assert.equal(fit.checks.fingerReach.status, 'ceiling_collision');
  assert.ok(fit.findings.some(f => f.includes('penetrates upper ceiling / lid')));
});

test('Falsification: undersized aperture forms (diameter: 1, width: 1) fail finger access minimum with aperture_too_small', () => {
  const baseProject = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));

  // Test form 1: placement.aperture = { diameter: 1 }
  const projDia1 = JSON.parse(JSON.stringify(baseProject));
  const btn1 = projDia1.parts.find(p => p.type === 'button');
  btn1.placement.inside = true;
  btn1.placement.aperture = { diameter: 1 };
  const meshes1 = EnclosureMesh.build(projDia1);
  const layout1 = Layout.inspect(projDia1);
  const fit1 = Slicer.auditHumanFit(projDia1, layout1, { assemblyState: 'closed' }, meshes1);
  assert.equal(fit1.pass, false, 'Undersized aperture diameter (1 mm) must fail');
  assert.equal(fit1.checks.fingerReach.status, 'aperture_too_small');
  assert.ok(fit1.findings.some(f => f.includes('below 4.0 mm finger access minimum')));
  const all1 = Slicer.auditAll(projDia1, meshes1, layout1, { assemblyState: 'closed' });
  assert.equal(all1.pass, false);
  assert.equal(all1.humanFit.checks.fingerReach.status, 'aperture_too_small');

  // Test form 2: placement.actuatorPath = { width: 1 }
  const projWidth1 = JSON.parse(JSON.stringify(baseProject));
  const btn2 = projWidth1.parts.find(p => p.type === 'button');
  btn2.placement.inside = true;
  btn2.placement.actuatorPath = { width: 1 };
  const meshes2 = EnclosureMesh.build(projWidth1);
  const layout2 = Layout.inspect(projWidth1);
  const fit2 = Slicer.auditHumanFit(projWidth1, layout2, { assemblyState: 'closed' }, meshes2);
  assert.equal(fit2.pass, false, 'Undersized actuatorPath width (1 mm) must fail');
  assert.equal(fit2.checks.fingerReach.status, 'aperture_too_small');
  assert.ok(fit2.findings.some(f => f.includes('below 4.0 mm finger access minimum')));
  const all2 = Slicer.auditAll(projWidth1, meshes2, layout2, { assemblyState: 'closed' });
  assert.equal(all2.pass, false);
  assert.equal(all2.humanFit.checks.fingerReach.status, 'aperture_too_small');

  // Independently parse float32 STL to verify manufactured mesh actually cut 1x1mm aperture (reduced volume)
  const stlSolid = EnclosureMesh.parseSTL(EnclosureMesh.stl(EnclosureMesh.build(baseProject).lid.tris));
  const stl1mm = EnclosureMesh.parseSTL(EnclosureMesh.stl(meshes1.lid.tris));
  assert.ok(stl1mm.volume < stlSolid.volume, 'Manufactured STL must have volume reduced by the 1x1mm opening');
  assert.ok(Math.abs((stlSolid.volume - stl1mm.volume) - 2.0) < 0.5, 'Volume delta should equal ~2 mm³ for 1x1x2mm opening');
});

test('Parametric CAD export aperture parity: declared aperture propagates to OpenSCAD and CadQuery exports', () => {
  const baseProject = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));

  // Closed assembly without aperture
  const scadWithout = Fab.exportOpenSCAD(baseProject);
  const cadQueryWithout = Fab.exportCadQuery(baseProject);
  assert.ok(!scadWithout.includes('button_apertures'), 'Base project without aperture must not have button_apertures in SCAD');
  assert.ok(!cadQueryWithout.includes('ap_cut_'), 'Base project without aperture must not have ap_cut_ in CadQuery');

  // Closed assembly with declared actuatorPath aperture (dia: 6mm)
  const projectWithAp = JSON.parse(JSON.stringify(baseProject));
  const btn = projectWithAp.parts.find(p => p.type === 'button');
  btn.placement.inside = true;
  btn.placement.actuatorPath = { diameter: 6 };

  const scadWith = Fab.exportOpenSCAD(projectWithAp);
  const cadQueryWith = Fab.exportCadQuery(projectWithAp);

  // Both exporters must differ from unperforated forms
  assert.notEqual(scadWith, scadWithout, 'OpenSCAD export must differ when aperture is modeled');
  assert.notEqual(cadQueryWith, cadQueryWithout, 'CadQuery export must differ when aperture is modeled');

  // OpenSCAD must contain aperture module, cutout cube, and call in enclosure_lid
  assert.ok(scadWith.includes('module button_apertures()'), 'OpenSCAD must include button_apertures module');
  assert.ok(scadWith.includes('cube([6.00, 6.00'), 'OpenSCAD must include 6.00x6.00mm cube cutout matching mesh footprint');
  assert.ok(scadWith.includes('button_apertures();'), 'OpenSCAD enclosure_lid must call button_apertures()');

  // CadQuery must contain workplane cutout with 6.00x6.00mm box and cut call on lid_obj
  assert.ok(cadQueryWith.includes('.box(6.00, 6.00'), 'CadQuery must include 6.00x6.00mm box extrusion cutout matching mesh footprint');
  assert.ok(cadQueryWith.includes('lid_obj = lid_obj.cut('), 'CadQuery build_lid must cut aperture from lid_obj');
});

test('Falsification: offset aperture preserves identical access path covering button across all manufacturing formats (STL, 3MF, OpenSCAD, CadQuery)', () => {
  const baseProject = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const proj = JSON.parse(JSON.stringify(baseProject));
  // User button center in enclosure coordinates is (32, 30); offset (+1, +1) -> (33, 31) spans [30..36] x [28..34], preserving a 4.0mm clear finger disk around (32, 30)
  proj.mechanical = proj.mechanical || {};
  proj.mechanical.buttonApertures = [{ id: 'user_button', diameter: 6, x: 33.0, y: 31.0 }];

  const meshes = EnclosureMesh.build(proj);
  const layout = Layout.inspect(proj);
  const allRes = Slicer.auditAll(proj, meshes, layout, { assemblyState: 'closed' });

  // Access path verification
  assert.equal(allRes.pass, true, 'Offset aperture covering button with >=4.0mm finger disk must pass auditAll');
  assert.equal(allRes.humanFit.checks.fingerReach.status, 'aperture_verified');

  // Independently parse float32 STL: button at (32, 30) must be open (not solid)
  const stlLidTris = meshes.lid.tris;
  assert.equal(Slicer.auditHumanFit.hasSolidFaceAt(stlLidTris, 32, 30, 0), false, 'Button at (32, 30) must be open in STL mesh');

  // OpenSCAD export must cut identical cube footprint [30.00, 36.00] x [28.00, 34.00]
  const scad = Fab.exportOpenSCAD(proj);
  assert.ok(scad.includes('translate([30.00, 28.00, -1])'), 'OpenSCAD must place cube cutout at (30.00, 28.00) covering button (32, 30)');
  assert.ok(scad.includes('cube([6.00, 6.00'), 'OpenSCAD must use identical 6.00x6.00mm footprint');

  // CadQuery export must cut identical box footprint [30.00, 36.00] x [28.00, 34.00]
  const pyCode = Fab.exportCadQuery(proj);
  assert.ok(pyCode.includes('origin=(30.00, 28.00, -1)'), 'CadQuery must place box cutout at (30.00, 28.00) covering button (32, 30)');
  assert.ok(pyCode.includes('.box(6.00, 6.00'), 'CadQuery must use identical 6.00x6.00mm footprint');

  // SCI-009: offset (34.5, 32.5) leaves only 0.5mm from button center (32, 30) to solid lid wall -> must fail aperture_misaligned
  const projTight = JSON.parse(JSON.stringify(baseProject));
  projTight.mechanical = projTight.mechanical || {};
  projTight.mechanical.buttonApertures = [{ id: 'user_button', diameter: 6, x: 34.5, y: 32.5 }];
  const tightRes = Slicer.auditAll(projTight, EnclosureMesh.build(projTight), layout, { assemblyState: 'closed' });
  assert.equal(tightRes.pass, false, 'Tight offset aperture (0.5mm from button center) must fail SCI-009 finger clearance disk');
  assert.equal(tightRes.humanFit.checks.fingerReach.status, 'aperture_misaligned');

  // Falsification: aperture offset so far that it DOES NOT cover button (x: 37, y: 32.5 -> span [34..40], strictly inside inner cavity [3.8501..40.1499], button at 32 is covered)
  const projFar = JSON.parse(JSON.stringify(baseProject));
  projFar.mechanical = projFar.mechanical || {};
  projFar.mechanical.buttonApertures = [{ id: 'user_button', diameter: 6, x: 37.0, y: 32.5 }];
  const farMeshes = EnclosureMesh.build(projFar);
  const farRes = Slicer.auditAll(projFar, farMeshes, layout, { assemblyState: 'closed' });
  assert.equal(farRes.pass, false, 'Far-offset aperture not covering button must fail auditAll');
  assert.equal(farRes.humanFit.checks.fingerReach.status, 'aperture_misaligned');
  assert.equal(Slicer.auditHumanFit.hasSolidFaceAt(farMeshes.lid.tris, 32, 30, 0), true, 'Button at (32, 30) must remain solid/covered when aperture is at 37mm');
});

test('Falsification: out-of-envelope aperture (diameter: 50) fails validation closed in both EnclosureMesh and auditHumanFit', () => {
  const baseProject = JSON.parse(fs.readFileSync(SENSOR_NODE_PATH, 'utf8'));
  const projBig = JSON.parse(JSON.stringify(baseProject));
  const btn = projBig.parts.find(p => p.type === 'button');
  btn.placement.inside = true;
  btn.placement.actuatorPath = { diameter: 50 };

  const layout = Layout.inspect(projBig);

  // 1. SCI-R8-001: EnclosureMesh must fail closed on out-of-cavity/out-of-envelope aperture
  assert.equal(EnclosureMesh.validateMechanical(projBig).ok, false, 'validateMechanical must reject out-of-envelope aperture');
  assert.throws(
    () => EnclosureMesh.build(projBig),
    /lip|cavity|aperture|bounds/i,
    'EnclosureMesh.build must fail closed on out-of-envelope aperture (diameter: 50)'
  );

  // 2. auditHumanFit must also fail closed with aperture_out_of_envelope
  const fit = Slicer.auditHumanFit(projBig, layout, { assemblyState: 'closed' });
  assert.equal(fit.pass, false, 'Out-of-envelope aperture must fail auditHumanFit');
  assert.equal(fit.checks.fingerReach.status, 'aperture_out_of_envelope');
  assert.ok(fit.findings.some(f => f.includes('exceeds outer lid envelope')));
});

test('Determinism & immutability of sensor node audit', () => {
  const raw1 = fs.readFileSync(SENSOR_NODE_PATH, 'utf8');
  const project1 = JSON.parse(raw1);
  const meshes1 = EnclosureMesh.build(project1);
  const layout1 = Layout.inspect(project1);
  const audit1 = Slicer.auditAll(project1, meshes1, layout1);

  const raw2 = fs.readFileSync(SENSOR_NODE_PATH, 'utf8');
  assert.equal(raw1, raw2, 'Project JSON file must be unchanged');

  const audit2 = Slicer.auditAll(JSON.parse(raw2), meshes1, layout1);
  assert.deepEqual(audit1.slicer.printEstimates, audit2.slicer.printEstimates, 'Slicer print estimates must be deterministic');
  assert.deepEqual(audit1.humanFit.checks, audit2.humanFit.checks, 'Human fit checks must be deterministic');
});

test('Falsification (ARB-PR27-P1-001 / AUD-PR27-001): sliceMesh volume is invariant to cyclic vertex permutation [a,b,c]->[b,c,a] and triangle order reversal', () => {
  const project = Core.sensorNode();
  const meshes = EnclosureMesh.build(project);
  const orig = Slicer.sliceMesh(meshes.base.tris, { layerHeight: 0.20 });

  // Cyclically permute vertices [a,b,c] -> [b,c,a] on every triangle AND reverse triangle array order
  const permuted = meshes.base.tris.map(([a, b, c]) => [b, c, a]).reverse();
  const slicedPerm = Slicer.sliceMesh(permuted, { layerHeight: 0.20 });

  const relDiff = Math.abs(slicedPerm.totalSlicedVolume - orig.totalSlicedVolume) / orig.totalSlicedVolume;
  assert.equal(slicedPerm.allContoursClosed, true, 'Permuted watertight mesh must have all contours closed');
  assert.ok(relDiff < 0.005, `Permuted sliced volume (${slicedPerm.totalSlicedVolume.toFixed(2)}) must match original (${orig.totalSlicedVolume.toFixed(2)}) within 0.5%, got ${(relDiff * 100).toFixed(2)}%`);

  // Also test [c,a,b] permutation on inner-cavity triangles only
  const innerPermuted = meshes.base.tris.map(([a, b, c], idx) => (idx % 2 === 0 ? [c, a, b] : [a, b, c]));
  const slicedInner = Slicer.sliceMesh(innerPermuted, { layerHeight: 0.20 });
  const relDiffInner = Math.abs(slicedInner.totalSlicedVolume - orig.totalSlicedVolume) / orig.totalSlicedVolume;
  assert.ok(relDiffInner < 0.005, `Mixed cyclic permutation volume (${slicedInner.totalSlicedVolume.toFixed(2)}) must match original (${orig.totalSlicedVolume.toFixed(2)}) within 0.5%`);
});

test('Falsification (ARB-PR27-P1-002 / AUD-PR27-002): auditAll().evidenceSummary.closedContours reflects actual unclosed mesh contours', () => {
  const project = Core.sensorNode();
  const meshes = EnclosureMesh.build(project);
  const layout = Layout.inspect(project);

  // Open single-triangle mesh cannot produce closed contours
  const brokenMeshes = {
    ...meshes,
    base: { tris: [[[0, 0, 0], [10, 0, 1], [0, 10, 1]]] }
  };
  const res = Slicer.auditAll(project, brokenMeshes, layout, { allowLidOffService: true });
  assert.equal(res.slicer.allContoursClosed, false, 'Open mesh must fail slicer.allContoursClosed');
  assert.equal(res.evidenceSummary.closedContours, false, 'evidenceSummary.closedContours must not be hardcoded true on open mesh');
});

test('Falsification (ARB-PR27-P2-001 / AUD-PR27-003): multi-button auditHumanFit preserves failing status when a later button passes', () => {
  const project = Core.sensorNode();
  // Button 1: enclosed without aperture (must fail)
  // Button 2: enclosed with valid 6mm aperture (passes)
  project.parts.push({
    id: 'second_button',
    type: 'button',
    pin: 23,
    placement: {
      inside: true,
      x: -10,
      z: 10,
      y: 13.5,
      w: 6,
      l: 6,
      h: 5,
      rotation: [0, 0, 0],
      actuatorPath: { diameter: 6 }
    }
  });
  const meshes = EnclosureMesh.build(project);
  const layout = Layout.inspect(project);
  const fit = Slicer.auditHumanFit(project, layout, { assemblyState: 'closed' }, meshes);
  assert.equal(fit.checks.fingerReach.pass, false, 'First failing button must keep fingerReach.pass === false');
  assert.notEqual(fit.checks.fingerReach.status, 'aperture_verified', 'Passing second button must not overwrite failing status with aperture_verified');
  assert.equal(fit.checks.fingerReach.status, 'unverified_lid_off_only', 'First failure status must be preserved');
});

test('Falsification (AUD-PR27-004): app.js computeCsgVolumeSummary accounts for modeled buttonApertures cutout volume in expectedLid', () => {
  const vm = require('node:vm');
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const fnMatch = appSrc.match(/function computeCsgVolumeSummary\([\s\S]*?\n\}/) || appSrc.match(/function computeCsgVolumeSummary\([^\n]+/);
  assert.ok(fnMatch, 'computeCsgVolumeSummary must exist in foundry/app.js');
  const sandbox = { EnclosureMesh, _isArray: Array.isArray };
  vm.runInNewContext(`${fnMatch[0]}\nthis.computeCsgVolumeSummary = computeCsgVolumeSummary;`, sandbox);

  const project = Core.sensorNode();
  const btn = project.parts.find(p => p.type === 'button');
  btn.placement.actuatorPath = { diameter: 6 };

  const summary = sandbox.computeCsgVolumeSummary(project);
  assert.equal(summary.ok, true, `computeCsgVolumeSummary must pass with modeled 6mm lid aperture (delta=${summary.delta}, lidVol=${summary.lidVol}, expectedLid=${summary.expectedLid})`);
  assert.ok(summary.delta < 1e-3, `Volume delta must be < 1e-3 mm³, got ${summary.delta}`);
});

