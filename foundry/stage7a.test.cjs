'use strict';

/**
 * Deterministic falsification tests for HD-2026-12-25-06 Stage 7A (Foundry):
 * - SYS-046 (P2): 3MF zip-bomb maxOutputLength & CRC32 check, qKey/toFixed(4) alignment,
 *                 caliperScale [0.8, 1.2] validation across exporters, unified boss geometry,
 *                 dead segmentsIntersect removal.
 * - SYS-047 (P2): Mixed OrthogonalCSG + CSG boolean ops, Plane.fromPoints degenerate guard,
 *                 cooperative inner-loop cancellation.
 * - SYS-048 (P2): checkLidLocatingLip edge/perimeter detection (not corners-only),
 *                 assembly.js OBB rotation rendering, app.js import calls FoundryCore.migrate().
 * - SYS-061 (P3): Object.hasOwn LED color lookup, SAT lower-bound JSDoc, UI "four orthogonal orientations".
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { pathToFileURL } = require('node:url');

const FoundryFabrication = require('./fabrication.js');
const FoundryLayout = require('./layout.js');
const FoundryCore = require('./core.js');
const AssemblyGeometry = require('./assembly.js');
const EnclosureMesh = require('./enclosure-mesh.js');
const BoardRulesCjs = require('./board-rules.cjs');
const { CSG, OrthogonalCSG, Plane, Vector3, CSGJobManager, auditManifold } = require('./csg.cjs');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

function makeRawZipEntry(name, compData, uncompData, method, crcOverride) {
  const nameBuf = Buffer.from(name, 'utf8');
  const crc = crcOverride !== undefined ? crcOverride >>> 0 : zlib.crc32(uncompData) >>> 0;
  const local = Buffer.alloc(30 + nameBuf.length + compData.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(0, 10);
  local.writeUInt16LE(0x5021, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compData.length, 18);
  local.writeUInt32LE(uncompData.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  nameBuf.copy(local, 30);
  compData.copy(local, 30 + nameBuf.length);

  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0, 8);
  cd.writeUInt16LE(method, 10);
  cd.writeUInt16LE(0, 12);
  cd.writeUInt16LE(0x5021, 14);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(compData.length, 20);
  cd.writeUInt32LE(uncompData.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt16LE(0, 30);
  cd.writeUInt16LE(0, 32);
  cd.writeUInt16LE(0, 34);
  cd.writeUInt16LE(0, 36);
  cd.writeUInt32LE(0, 38);
  cd.writeUInt32LE(0, 42);
  nameBuf.copy(cd, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(local.length, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([local, cd, eocd]);
}

(async () => {
  console.log('--- Foundry Stage 7A Falsification Tests (SYS-046, SYS-047, SYS-048, SYS-061) ---');

  await test('SYS-046: extractZip/import3MF rejects bad CRC32', () => {
    const payload = Buffer.from('<model/>', 'utf8');
    const badZip = makeRawZipEntry('3D/3dmodel.model', payload, payload, 0, 0xdeadbeef);
    assert.throws(() => FoundryFabrication.extractZip(badZip), /CRC/i);
  });

  await test('SYS-046: extractZip rejects deflated zip-bomb exceeding 16 MB cap', () => {
    const bombPayload = Buffer.alloc(17 * 1024 * 1024, 0x41);
    const compressed = zlib.deflateRawSync(bombPayload);
    const bombZip = makeRawZipEntry('3D/3dmodel.model', compressed, bombPayload, 8);
    assert.throws(() => FoundryFabrication.extractZip(bombZip), /limit|size|exceed|maxOutputLength|length/i);
  });

  await test('SYS-046: build3MFPackage quantizes vertices at 1e-4 matching toFixed(4)', () => {
    // Two vertices differing by 0.00002 (< 5e-5 so both round to 0.0000 in toFixed(4)),
    // would produce separate indices under 1e-5 qKey but must share an index under 1e-4.
    const tris = [
      [[0, 0, 0], [10, 0, 0], [0, 10, 0]],
      [[0.00004, 0, 0], [0, 10, 0], [10, 10, 0]]
    ];
    const zipBuf = FoundryFabrication.export3MF({ base: { tris }, lid: { tris: [] } });
    const files = FoundryFabrication.extractZip(zipBuf);
    const pkg = new TextDecoder('utf-8').decode(files.get('3D/3dmodel.model'));
    const vCount = (pkg.match(/<vertex\b/g) || []).length;
    assert.equal(vCount, 4, `Vertices rounding identically under toFixed(4) must share index (expected 4, got ${vCount})`);
  });

  await test('SYS-046: exporters reject out-of-range caliperScale (-1 and 10)', () => {
    const project = FoundryCore.defaults();
    const model = EnclosureMesh.build(project);
    for (const badScale of [{ x: -1, y: 1, z: 1 }, { x: 10, y: 1, z: 1 }, { x: 1, y: NaN, z: 1 }]) {
      assert.throws(() => FoundryFabrication.exportSTL(model.base.tris, { caliperScale: badScale }), /caliperScale/i);
      assert.throws(() => FoundryFabrication.export3MF(model, { caliperScale: badScale }), /caliperScale/i);
      assert.throws(() => FoundryFabrication.exportOpenSCAD(project, { caliperScale: badScale }), /caliperScale/i);
      assert.throws(() => FoundryFabrication.exportCadQuery(project, { caliperScale: badScale }), /caliperScale/i);
      assert.throws(() => FoundryFabrication.exportGLB(project, model, { caliperScale: badScale }), /caliperScale/i);
    }
  });

  await test('SYS-046: OpenSCAD and CadQuery align mounting boss default (disabled by default matching STL/3MF) and opt-in parity', () => {
    const project = FoundryCore.defaults();
    const scadDefault = FoundryFabrication.exportOpenSCAD(project);
    const cqDefault = FoundryFabrication.exportCadQuery(project);
    assert.match(scadDefault, /boss_enabled\s*=\s*false/);
    assert.match(cqDefault, /BOSS_ENABLED\s*=\s*False/);

    const withBoss = { ...project, mechanical: { mountingBosses: true } };
    const scadBoss = FoundryFabrication.exportOpenSCAD(withBoss);
    const cqBoss = FoundryFabrication.exportCadQuery(withBoss);
    assert.match(scadBoss, /boss_enabled\s*=\s*true/);
    assert.match(cqBoss, /BOSS_ENABLED\s*=\s*True/);
    assert.match(cqBoss, /BOSS_DIAMETER\s*=\s*6\.0/);
    assert.match(scadBoss, /boss_diameter\s*=\s*6\.0/);
  });

  await test('SYS-046 (AUD-PR37-R4-P2-002): dead segmentsIntersect helper removed from fabrication.js', () => {
    const src = fs.readFileSync(path.join(__dirname, 'fabrication.js'), 'utf8');
    assert(!src.includes('function segmentsIntersect'), 'Dead segmentsIntersect helper must be removed');
  });

  await test('SYS-047: mixed OrthogonalCSG subtract CSG.cylinder succeeds without TypeError', async () => {
    const box = OrthogonalCSG.box({ size: [20, 20, 10], center: [0, 0, 0] });
    const cyl = CSG.cylinder({ radius: 4, height: 14, segments: 12, center: [0, 0, 0] });
    const res = box.subtract(cyl);
    const tris = res.toTriangles();
    assert(tris.length > 0, 'Mixed subtraction must emit triangles');
    const audit = auditManifold(tris);
    assert.equal(audit.watertight, true, 'Mixed subtraction mesh must be watertight');
    const expectedVol = 20 * 20 * 10 - (12 * 0.5 * 4 * 4 * Math.sin((2 * Math.PI) / 12)) * 10;
    assert(Math.abs(audit.volume - expectedVol) / expectedVol < 0.02, `Volume mismatch: got ${audit.volume}, expected ~${expectedVol}`);

    // Reverse operand order as well
    const box2 = OrthogonalCSG.box({ size: [6, 6, 14], center: [0, 0, 0] });
    const res2 = cyl.subtract(box2);
    assert(res2.toTriangles().length > 0, 'CSG.subtract(OrthogonalCSG) must emit triangles');

    // ESM module parity
    const esm = await import(pathToFileURL(path.join(__dirname, 'core/csg.js')).href);
    const eBox = esm.OrthogonalCSG.box({ size: [20, 20, 10], center: [0, 0, 0] });
    const eCyl = esm.CSG.cylinder({ radius: 4, height: 14, segments: 12, center: [0, 0, 0] });
    const eRes = eBox.subtract(eCyl);
    assert(eRes.toTriangles().length > 0, 'ESM mixed subtraction must emit triangles');
  });

  await test('SYS-047: Plane.fromPoints throws on degenerate/collinear points in CJS and ESM', async () => {
    assert.throws(() => Plane.fromPoints(
      new Vector3(0, 0, 0),
      new Vector3(1, 0, 0),
      new Vector3(2, 0, 0)
    ), /collinear|degenerate/i);

    const esm = await import(pathToFileURL(path.join(__dirname, 'core/csg.js')).href);
    assert.throws(() => esm.Plane.fromPoints(
      new esm.Vector3(0, 0, 0),
      new esm.Vector3(1, 0, 0),
      new esm.Vector3(2, 0, 0)
    ), /collinear|degenerate/i);
  });

  await test('SYS-047: cooperative inner-loop cancellation aborts mid-operation', async () => {
    const mgr = new CSGJobManager();
    let checks = 0;
    const origIsCancelled = mgr.isCancelled.bind(mgr);
    mgr.isCancelled = id => {
      checks++;
      if (checks >= 5) return true;
      return origIsCancelled(id);
    };
    // Build orthogonal solids with enough grid cells to trigger inner-loop checks
    const solidA = new OrthogonalCSG();
    const solidB = new OrthogonalCSG();
    for (let i = 0; i < 6; i++) {
      solidA.addBox([i * 2, 0, 0], [i * 2 + 1, 10, 10]);
      solidB.addBox([i * 2 + 0.5, i, 0], [i * 2 + 1.5, i + 5, 5]);
    }
    assert.throws(() => mgr.execute({ jobId: 'cancel-inner', op: 'subtract', solidA, solidB }), /cancelled/i);
    assert(checks >= 5, `Expected inner-loop cancellation checks >= 5, got ${checks}`);

    // ESM module parity
    const esm = await import(pathToFileURL(path.join(__dirname, 'core/csg.js')).href);
    const eMgr = new esm.CSGJobManager();
    let eChecks = 0;
    eMgr.isCancelled = () => (++eChecks >= 5);
    const esA = new esm.OrthogonalCSG();
    const esB = new esm.OrthogonalCSG();
    for (let i = 0; i < 6; i++) {
      esA.addBox([i * 2, 0, 0], [i * 2 + 1, 10, 10]);
      esB.addBox([i * 2 + 0.5, i, 0], [i * 2 + 1.5, i + 5, 5]);
    }
    assert.throws(() => eMgr.execute({ jobId: 'cancel-inner-esm', op: 'subtract', solidA: esA, solidB: esB }), /cancelled/i);
    assert(eChecks >= 5, `Expected ESM inner-loop cancellation checks >= 5, got ${eChecks}`);
  });

  await test('SYS-048: checkLidLocatingLip detects tilted edge collision even when all 8 corners avoid lip zone', () => {
    const d = { w: 40, l: 64, top: 18, wall: 2, lipWidth: 2, lipDepth: 2 };
    // perimeterX = 20 - 2.5 = 17.5, loweredCeiling = 16
    // Box rotated 45 deg around Z with center (17.0, 15.5, 0) and half-extents [2.0, 2.0, 1.0]:
    // Wait: construct exact box whose corner A is at (16.5, 17.0) [inside X, above ceiling]
    // and corner B is at (18.5, 15.0) [in lip X, below ceiling]. Midpoint is (17.5, 16.0).
    // Shift +0.3 along diagonal normal to (17.5, 16.3): edge crosses x=17.5 at y=16.3 > 16.0!
    // Check all 4 corners in XY:
    // Center = (16.8, 15.8), angle = -45 deg around Z, half-extents = [2.4, 0.2, 1.0]
    // Wait: compute explicitly for center (17.5, 16.0), rotZ = 45°, halfExtents [3, 0.2, 1] -> corners at:
    // Top-left (-2.12 - 0.14, +2.12 - 0.14) + (17.5, 16.0) = (15.24, 17.98) -> |x| <= 17.5!
    // Bottom-right (+2.12 + 0.14, -2.12 + 0.14) + (17.5, 16.0) = (19.76, 14.02) -> y <= 16.0!
    // Center (17.5, 16.0) lies ON the lip edge, shift slightly up+right to (17.6, 16.2) ->Wait check corner y/x:
    // Using center (17.5, 16.2), rot = [0, 0, -45], halfExtents [2.5, 0.2, 1]:
    // u0 = (0.7071, -0.7071), u1 = (0.7071, 0.7071)
    // With center (17.5, 16.2) and shifting slightly to (17.2, 16.5):
    // corners at (-2.5, ±0.2) -> x ≈ 15.43±0.14 (<17.5), y ≈ 18.27±0.14
    // corners at (+2.5, ±0.2) -> x ≈ 18.97±0.14, y ≈ 14.73±0.14 (<16.0)!
    // Along the edge from (-2.5, +0.2) to (+2.5, +0.2), at x=17.5 the y value is 16.48 > 16.0!!
    const obb = FoundryLayout.obb('tilted-bar', [17.2, 16.5, 0], [2.5, 0.2, 1.0], [0, 0, -45]);
    const perimeterX = d.w / 2 - (d.lipWidth + 0.5);
    const perimeterZ = d.l / 2 - (d.lipWidth + 0.5);
    const loweredCeiling = d.top - d.lipDepth;
    const anyCornerInLip = obb.corners.some(([vx, vy, vz]) =>
      (Math.abs(vx) > perimeterX || Math.abs(vz) > perimeterZ) && vy > loweredCeiling + 1e-8
    );
    assert.equal(anyCornerInLip, false, 'Test precondition failed: all 8 corners must be outside lip corner check');

    const lipCheck = FoundryLayout.checkLidLocatingLip(obb, d);
    assert.equal(lipCheck.interferes, true, `Tilted edge colliding with locating lip must be flagged (got ${JSON.stringify(lipCheck)})`);
    assert(lipCheck.excess > 0, `Expected positive excess height, got ${lipCheck.excess}`);
  });

  await test('SYS-048: assembly.js preserves OBB rotation for rotated fitted parts', () => {
    const project = FoundryCore.defaults();
    project.parts = [{
      id: 'rot1',
      type: 'i2c',
      address: 60,
      placement: { inside: true, x: 0, y: 2, z: 0, w: 10, l: 6, h: 4, rotation: [0, 45, 0] }
    }];
    const fitReport = FoundryLayout.inspect(project);
    const asm = AssemblyGeometry(project, 0, null, fitReport);
    const fitObj = asm.objects.find(o => o.id === 'fit-rot1');
    assert(fitObj, 'Expected fit-rot1 in assembly geometry');
    const rotNorm = Math.hypot(fitObj.from[3], fitObj.from[4], fitObj.from[5]);
    assert(rotNorm > 0.5, `Expected rotated OBB in assembly geometry (got rot=${JSON.stringify(fitObj.from.slice(3))})`);
    assert(Math.abs(fitObj.from[4] - Math.PI / 4) < 1e-4, `Expected yaw ~pi/4, got ${fitObj.from[4]}`);
  });

  await test('SYS-048: foundry/app.js calls FoundryCore.migrate() during JSON import', () => {
    const src = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
    assert(/C\.migrate\s*\(/.test(src), 'foundry/app.js must migrate imported JSON via FoundryCore.migrate()');
  });

  await test('SYS-061: Object.hasOwn guards LED_FORWARD_VOLTAGES lookup across all 3 board-rules modules', async () => {
    const proj = FoundryCore.defaults();
    proj.parts = [{ id: 'led-proto', type: 'led', pin: 18, resistance: 330, color: 'toString' }];

    // CJS
    const rCjs = BoardRulesCjs.checkRules(proj);
    assert(Number.isFinite(rCjs.totalPeripheralCurrentMa) && rCjs.totalPeripheralCurrentMa > 3 && rCjs.totalPeripheralCurrentMa < 5, `CJS must fall back to default Vf for color:"toString" (got ${rCjs.totalPeripheralCurrentMa} mA)`);

    // ESM
    const esm = await import(pathToFileURL(path.join(__dirname, 'core/board-rules.js')).href);
    const rEsm = esm.checkRules(proj);
    assert(Number.isFinite(rEsm.totalPeripheralCurrentMa) && rEsm.totalPeripheralCurrentMa > 3 && rEsm.totalPeripheralCurrentMa < 5, `ESM must fall back to default Vf for color:"toString" (got ${rEsm.totalPeripheralCurrentMa} mA)`);

    // Browser global wrapper
    const ctx = { globalThis: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'board-rules.js'), 'utf8'), ctx);
    const browserRules = ctx.globalThis.FoundryBoardRules || ctx.FoundryBoardRules;
    const rBrowser = browserRules.checkRules(proj);
    assert(Number.isFinite(rBrowser.totalPeripheralCurrentMa) && rBrowser.totalPeripheralCurrentMa > 3 && rBrowser.totalPeripheralCurrentMa < 5, `Browser must fall back to default Vf for color:"toString" (got ${rBrowser.totalPeripheralCurrentMa} mA)`);
  });

  await test('SYS-061: satTest JSDoc documents conservative lower bound & index.html says four orthogonal orientations', () => {
    const layoutSrc = fs.readFileSync(path.join(__dirname, 'layout.js'), 'utf8');
    assert(/lower[- ]bound/i.test(layoutSrc), 'foundry/layout.js satTest must document distance as a lower bound');
    const htmlSrc = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    assert(!/in two orientations/i.test(htmlSrc), 'foundry/index.html must not contain stale "two orientations" copy');
    assert(/four orthogonal orientations/i.test(htmlSrc), 'foundry/index.html must mention "four orthogonal orientations"');
  });

  await test('ARB-PR40-004 / AUD-PR40-006: extractZip rejects uncompSize=0 lying header, invalid local header offset, and cumulative > 32 MB budget', () => {
    // 1. Lying uncompSize=0 for non-empty payload in central directory
    const payload = Buffer.from('<model/>', 'utf8');
    const lyingZip = makeRawZipEntry('3D/3dmodel.model', payload, payload, 0);
    // Zero out CD uncompSize at offset: local + 24
    const cdOffset = lyingZip.readUInt32LE(lyingZip.length - 6);
    lyingZip.writeUInt32LE(0, cdOffset + 24);
    assert.throws(() => FoundryFabrication.extractZip(lyingZip), /size mismatch/i);

    // 2. Invalid local header offset / signature in central directory
    const badLocZip = makeRawZipEntry('3D/3dmodel.model', payload, payload, 0);
    const cdOffset2 = badLocZip.readUInt32LE(badLocZip.length - 6);
    badLocZip.writeUInt32LE(999999, cdOffset2 + 42);
    assert.throws(() => FoundryFabrication.extractZip(badLocZip), /local header|invalid|offset|bounds/i);

    // 2b. Corrupted central directory entry signature must throw instead of silently breaking
    const badCdSigZip = makeRawZipEntry('3D/3dmodel.model', payload, payload, 0);
    const cdOffset3 = badCdSigZip.readUInt32LE(badCdSigZip.length - 6);
    badCdSigZip.writeUInt32LE(0xdeadbeef, cdOffset3);
    assert.throws(() => FoundryFabrication.extractZip(badCdSigZip), /central directory|signature/i);

    // 3. Cumulative total > 32 MB across 3 valid-individually 12 MB deflated entries
    const entry12MB = Buffer.alloc(12 * 1024 * 1024, 0x42);
    const comp12MB = zlib.deflateRawSync(entry12MB);
    const crc12 = zlib.crc32(entry12MB) >>> 0;
    const locals = [];
    const cds = [];
    let off = 0;
    for (let i = 0; i < 3; i++) {
      const nb = Buffer.from(`e${i}.xml`, 'utf8');
      const lh = Buffer.alloc(30 + nb.length + comp12MB.length);
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8);
      lh.writeUInt32LE(crc12, 14); lh.writeUInt32LE(comp12MB.length, 18); lh.writeUInt32LE(entry12MB.length, 22);
      lh.writeUInt16LE(nb.length, 26); nb.copy(lh, 30); comp12MB.copy(lh, 30 + nb.length);
      locals.push(lh);

      const ch = Buffer.alloc(46 + nb.length);
      ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8); ch.writeUInt16LE(8, 10);
      ch.writeUInt32LE(crc12, 16); ch.writeUInt32LE(comp12MB.length, 20); ch.writeUInt32LE(entry12MB.length, 24);
      ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42); nb.copy(ch, 46);
      cds.push(ch);
      off += lh.length;
    }
    const cdAll = Buffer.concat(cds);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(3, 8); eocd.writeUInt16LE(3, 10);
    eocd.writeUInt32LE(cdAll.length, 12); eocd.writeUInt32LE(off, 16);
    const multiZip = Buffer.concat([...locals, cdAll, eocd]);
    assert.throws(() => FoundryFabrication.extractZip(multiZip), /ERR_BUFFER_TOO_LARGE|larger than|limit|size|length|maxOutputLength|budget/i);
  });

  await test('AUD-PR40-007: checkCancelled propagates through OrthogonalCSG.toTriangles, BSPNode constructor, and stitchBSPPolygons', async () => {
    const ortho = OrthogonalCSG.box({ size: [10, 10, 10], center: [0, 0, 0] });
    let orthoHit = 0;
    assert.throws(() => ortho.toTriangles(() => { orthoHit++; throw new Error('Job cancelled'); }), /cancelled/i);
    assert(orthoHit >= 1, 'OrthogonalCSG.toTriangles must invoke checkCancelled');

    const mgr = new CSGJobManager();
    const cylA = CSG.cylinder({ radius: 5, height: 10, segments: 16, center: [0, 0, 0] });
    const cylB = CSG.cylinder({ radius: 3, height: 12, segments: 16, center: [1, 0, 0] });
    let calls = 0;
    mgr.isCancelled = () => (++calls >= 4);
    assert.throws(() => mgr.execute({ jobId: 'cancel-bsp', op: 'subtract', solidA: cylA, solidB: cylB }), /cancelled/i);

    const esm = await import(pathToFileURL(path.join(__dirname, 'core/csg.js')).href);
    const eOrtho = esm.OrthogonalCSG.box({ size: [10, 10, 10], center: [0, 0, 0] });
    let eHit = 0;
    assert.throws(() => eOrtho.toTriangles(() => { eHit++; throw new Error('Job cancelled'); }), /cancelled/i);
    assert(eHit >= 1, 'ESM OrthogonalCSG.toTriangles must invoke checkCancelled');
  });

  await test('AUD-PR40-009: checkLidLocatingLip returns no interference when lipDepth<=0 or lipWidth<=0', () => {
    const obb = FoundryLayout.obb('top-part', [18, 17, 0], [2, 2, 2], [0, 0, 0]);
    assert.equal(FoundryLayout.checkLidLocatingLip(obb, { w: 40, l: 64, top: 18, wall: 2, lipWidth: 2, lipDepth: 0 }).interferes, false);
    assert.equal(FoundryLayout.checkLidLocatingLip(obb, { w: 40, l: 64, top: 18, wall: 2, lipWidth: 0, lipDepth: 2 }).interferes, false);
  });

  await test('AUD-PR40-R3-P2-003: extractZip rejects cdOffset > eocdOffset and truncated central directory before totalEntries', () => {
    const badOffset = Buffer.alloc(22);
    badOffset.writeUInt32LE(0x06054b50, 0);
    badOffset.writeUInt16LE(1, 8);
    badOffset.writeUInt16LE(1, 10);
    badOffset.writeUInt32LE(0, 12);
    badOffset.writeUInt32LE(999, 16); // cdOffset > eocdOffset (0)
    assert.throws(() => FoundryFabrication.extractZip(badOffset), /central directory|offset|truncat/i);

    const truncatedCd = Buffer.alloc(22);
    truncatedCd.writeUInt32LE(0x06054b50, 0);
    truncatedCd.writeUInt16LE(2, 8);
    truncatedCd.writeUInt16LE(2, 10); // claims 2 entries, 0 bytes available
    truncatedCd.writeUInt32LE(0, 12);
    truncatedCd.writeUInt32LE(0, 16);
    assert.throws(() => FoundryFabrication.extractZip(truncatedCd), /central directory|truncat|entries/i);
  });

  console.log(`PASS: ${passed} Foundry Stage 7A tests passed.`);
})().catch(err => {
  console.error('FAIL:', err);
  process.exit(1);
});
