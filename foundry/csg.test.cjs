/**
 * Zephyr Foundry — CSG Engine, Volume Verification & Worker Falsification Suite
 *
 * Verifies BSP and coordinate-compressed Boolean solid modeling,
 * analytic vs discrete volume comparison, watertight 2-manifold topology,
 * raw float32 STL round-trip parsing, and cooperative job cancellation.
 *
 * License: MIT
 */

'use strict';

const assert = require('node:assert/strict');
const {
  Vector3,
  Vertex,
  Plane,
  Polygon,
  CSG,
  OrthogonalCSG,
  meshVolume,
  analyticVolume,
  compareVolume,
  auditManifold,
  CSGJobManager,
  handleMessage,
  runCSGOperation
} = require('./csg.cjs');
const EnclosureMesh = require('./enclosure-mesh.js');

console.log('--- Foundry CSG & Volume Verification Falsification Tests ---');

// 1. Primitive Box Analytic vs Discrete Volume
{
  const cube = CSG.cube({ size: [20, 30, 10], center: [0, 0, 0] });
  const tris = cube.toTriangles();
  const discVol = meshVolume(tris);
  const targetVol = analyticVolume('box', { size: [20, 30, 10] });
  const cmp = compareVolume(discVol, targetVol, 1e-6);

  assert.equal(cmp.pass, true, `Cube volume comparison failed: discrete=${discVol}, target=${targetVol}`);
  assert.ok(cmp.relativeError < 1e-9, `Cube volume relative error too high: ${cmp.relativeError}`);

  const audit = auditManifold(tris);
  assert.equal(audit.watertight, true, 'Cube mesh must be watertight 2-manifold');
  assert.equal(audit.triangleCount, 12, 'Cube should produce exactly 12 triangles (2 per quad)');
  assert.deepEqual(audit.bounds, [[-10, -15, -5], [10, 15, 5]], 'Cube bounds match extents');
}

// 2. Regular N-gon Cylinder Analytic vs Discrete Volume
{
  const r = 5;
  const h = 20;
  const segments = 16;
  const cyl = CSG.cylinder({ radius: r, height: h, segments, center: [0, 0, 0] });
  const tris = cyl.toTriangles();
  const discVol = meshVolume(tris);

  const exactNgonVol = analyticVolume('cylinder', { radius: r, height: h, segments });
  const cmp = compareVolume(discVol, exactNgonVol, 1e-5);
  assert.equal(cmp.pass, true, `Cylinder N-gon volume mismatch: discrete=${discVol}, exact=${exactNgonVol}`);

  const audit = auditManifold(tris);
  assert.equal(audit.watertight, true, 'Cylinder mesh must be watertight');
}

// 3. Orthogonal Boolean Difference (Box minus Through-Bore)
{
  const box = OrthogonalCSG.box({ size: [30, 30, 20], center: [0, 0, 0] });
  const bore = OrthogonalCSG.box({ size: [10, 10, 30], center: [0, 0, 0] });

  const drilled = box.subtract(bore);
  const tris = drilled.toTriangles();
  const discVol = meshVolume(tris);

  const expectedVol = 30 * 30 * 20 - 10 * 10 * 20; // 18000 - 2000 = 16000
  const cmp = compareVolume(discVol, expectedVol, 1e-6);
  assert.equal(cmp.pass, true, `Drilled box volume mismatch: discrete=${discVol}, expected=${expectedVol}`);

  const audit = auditManifold(tris);
  assert.equal(audit.watertight, true, 'Drilled orthogonal box must be strictly watertight 2-manifold');
  assert.ok(Math.abs(audit.volume - 16000) < 1e-4, 'Drilled volume must equal 16000 mm^3 within float precision');
}

// 4. Orthogonal Boolean Union (Box + Mounting Boss)
{
  const box = OrthogonalCSG.box({ size: [40, 40, 10], center: [20, 20, 5] });
  const boss = OrthogonalCSG.box({ size: [10, 10, 8], center: [20, 20, 14] });

  const united = box.union(boss);
  const tris = united.toTriangles();
  const discVol = meshVolume(tris);

  const expectedVol = 40 * 40 * 10 + 10 * 10 * 8; // 16000 + 800 = 16800
  const cmp = compareVolume(discVol, expectedVol, 1e-6);
  assert.equal(cmp.pass, true, `Boss union volume mismatch: discrete=${discVol}, expected=${expectedVol}`);

  const audit = auditManifold(tris);
  assert.equal(audit.watertight, true, 'Boss union mesh must be strictly watertight 2-manifold');
  assert.ok(Math.abs(audit.volume - 16800) < 1e-4, 'Boss union volume must equal 16800 mm^3 within float precision');
}

// 5. Orthogonal Boolean Intersection (Overlapping Orthogonal Boxes)
{
  const boxA = OrthogonalCSG.box({ size: [20, 20, 20], center: [0, 0, 0] });
  const boxB = OrthogonalCSG.box({ size: [20, 20, 20], center: [10, 10, 10] });

  const inter = boxA.intersect(boxB);
  const tris = inter.toTriangles();
  const discVol = meshVolume(tris);
  const expectedVol = 10 * 10 * 10; // Overlap region: [0, 10] x [0, 10] x [0, 10] = 1000

  const cmp = compareVolume(discVol, expectedVol, 1e-6);
  assert.equal(cmp.pass, true, `Intersection volume mismatch: discrete=${discVol}, expected=${expectedVol}`);

  const audit = auditManifold(tris);
  assert.equal(audit.watertight, true, 'Intersection mesh must be watertight');
  assert.deepEqual(audit.bounds, [[0, 0, 0], [10, 10, 10]], 'Intersection bounds match overlap cube');
}

// 6. Polyhedral BSP Difference (Box minus Cylindrical Bore) Volume Parity & Manifold Watertightness
{
  const box = CSG.cube({ size: [30, 30, 20], center: [0, 0, 0] });
  const drill = CSG.cylinder({ radius: 5, height: 30, segments: 16, center: [0, 0, 0] });

  const drilled = box.subtract(drill);
  const tris = drilled.toTriangles();
  const discVol = meshVolume(tris);

  const boxVol = analyticVolume('box', { size: [30, 30, 20] });
  const boreVol = analyticVolume('cylinder', { radius: 5, height: 20, segments: 16 });
  const expectedVol = boxVol - boreVol;

  const cmp = compareVolume(discVol, expectedVol, 0.005);
  assert.equal(cmp.pass, true, `BSP drilled box volume mismatch: discrete=${discVol}, expected=${expectedVol}`);
  assert.ok(Math.abs(discVol - expectedVol) / expectedVol < 0.001, 'BSP volume matches analytical bore within 0.1%');

  const audit = auditManifold(tris);
  assert.equal(audit.watertight, true, 'Drilled BSP box must be strictly watertight 2-manifold after stitching');

  const stlBuffer = EnclosureMesh.stl(tris, 'bore');
  const parsedSTL = EnclosureMesh.parseSTL(stlBuffer);
  assert.equal(parsedSTL.watertight, true, 'Parsed STL of drilled bore must be watertight');
  assert.ok(Math.abs(parsedSTL.volume - expectedVol) / expectedVol < 0.005, 'Parsed STL volume matches expected bore volume');
}

// 7. Falsification: Non-Finite Values Rejection
{
  assert.throws(
    () => new Vector3(NaN, 0, 0),
    /finite number/i,
    'Vector3 must reject NaN'
  );
  assert.throws(
    () => new Vector3(0, Infinity, 0),
    /finite number/i,
    'Vector3 must reject Infinity'
  );
  assert.throws(
    () => CSG.cube({ size: [-10, 20, 20] }),
    /positive finite/i,
    'Cube must reject negative dimensions'
  );
  assert.throws(
    () => OrthogonalCSG.box({ size: [0, 10, 10] }),
    /positive finite/i,
    'OrthogonalCSG must reject zero dimension'
  );
  assert.throws(
    () => CSG.cylinder({ radius: 0, height: 10 }),
    /Invalid cylinder dimensions/i,
    'Cylinder must reject zero radius'
  );
}

// 8. Falsification: Degenerate Triangle Rejection in auditManifold
{
  const degenerateTris = [
    [[0, 0, 0], [0, 0, 0], [1, 0, 0]]
  ];
  assert.throws(
    () => auditManifold(degenerateTris),
    /Degenerate triangle/i,
    'auditManifold must reject zero-area degenerate triangles'
  );
}

// 9. Job Manager Cooperative Cancellation
{
  const manager = new CSGJobManager();
  const job = manager.createJob('subtract', { type: 'orthogonal', size: [20, 20, 20] }, { type: 'orthogonal', size: [10, 10, 10] });

  assert.equal(job.status, 'pending', 'Job starts in pending status');
  const cancelled = manager.cancelJob(job.jobId);
  assert.equal(cancelled, true, 'Job cancellation returned true');
  assert.equal(manager.cancelledJobs.has(job.jobId), true, 'cancelledJobs set must record cancelled jobId');
  assert.equal(manager.isCancelled(job.jobId), true, 'Job marked cancelled');

  manager.cancelJob('pre_cancel_job');
  assert.equal(manager.isCancelled('pre_cancel_job'), true, 'Job cancelled prior to creation must be reported cancelled');

  assert.throws(
    () => manager.execute(job),
    /Job cancelled/i,
    'Executing a cancelled job must throw cancellation error'
  );
  assert.equal(job.status, 'cancelled', 'Job final status is cancelled');
}

// 10. Independent Raw float32 STL Export & Round-Trip Parsing
{
  const box = OrthogonalCSG.box({ size: [20, 20, 10], center: [0, 0, 0] });
  const tris = box.toTriangles();

  const stlBuffer = EnclosureMesh.stl(tris, 'CSG_Box');
  assert.ok(stlBuffer.byteLength > 84, 'STL buffer generated');

  const parsedAudit = EnclosureMesh.parseSTL(stlBuffer);
  assert.equal(parsedAudit.triangles, tris.length, 'Parsed triangle count matches original');
  assert.equal(parsedAudit.watertight, true, 'Parsed STL must be watertight');
  assert.ok(Math.abs(parsedAudit.volume - 4000) < 1e-3, `Parsed volume ~4000, got ${parsedAudit.volume}`);
}

// 11. Enclosure Wall Port Cut-Out Verification
{
  const outer = OrthogonalCSG.box({ size: [40, 60, 20], center: [20, 30, 10] });
  const portCutout = OrthogonalCSG.box({ size: [14, 10, 8], center: [20, 60, 8] });

  const enclosureWithPort = outer.subtract(portCutout);
  const tris = enclosureWithPort.toTriangles();

  const audit = auditManifold(tris);
  assert.equal(audit.watertight, true, 'Enclosure with cutout must remain strictly 2-manifold');

  const outerVol = 40 * 60 * 20;
  const cutVol = 14 * 5 * 8; // Half inside the box [55, 60]
  assert.ok(Math.abs(audit.volume - (outerVol - cutVol)) < 1e-4, 'Volume reduction matches cutout volume exactly');
}

// 13. Falsification: Non-Watertight Open Mesh Detection
{
  const openCubeTris = [
    [[-10, -10, -10], [10, -10, -10], [10, 10, -10]],
    [[-10, -10, -10], [10, 10, -10], [-10, 10, -10]],
    [[-10, -10, -10], [-10, 10, -10], [-10, 10, 10]],
    [[-10, -10, -10], [-10, 10, 10], [-10, -10, 10]],
    [[10, -10, -10], [10, -10, 10], [10, 10, 10]],
    [[10, -10, -10], [10, 10, 10], [10, 10, -10]],
    [[-10, 10, -10], [10, 10, -10], [10, 10, 10]],
    [[-10, 10, -10], [10, 10, 10], [-10, 10, 10]]
  ];
  const audit = auditManifold(openCubeTris);
  assert.equal(audit.watertight, false, 'Open mesh missing faces must not be reported as watertight');
}

(async () => {
  // 12. Worker Message Handler & Dispatch Round-Trip
  {
    let replyData = null;
    const postReply = msg => { replyData = msg; };

    // 12a: Cancellation message handling
    handleMessage({
      type: 'cancel',
      jobId: 'worker_cancel_1'
    }, postReply);

    assert.equal(replyData.ok, true, 'Cancel request returned ok: true');
    assert.equal(replyData.type, 'cancelled', 'Cancel response confirmed type');

    // 12b: Asynchronous execution via worker message handler
    replyData = null;
    handleMessage({
      jobId: 'worker_test_1',
      op: 'subtract',
      solidA: { type: 'orthogonal', size: [20, 20, 20], center: [0, 0, 0] },
      solidB: { type: 'orthogonal', size: [10, 10, 10], center: [0, 0, 0] }
    }, postReply);

    await new Promise(resolve => {
      const check = setInterval(() => {
        if (replyData) {
          clearInterval(check);
          resolve();
        }
      }, 5);
    });

    assert.equal(replyData.ok, true, 'Worker message returned ok: true');
    assert.equal(replyData.jobId, 'worker_test_1', 'Worker reply preserved jobId');
    assert.equal(replyData.result.audit.watertight, true, 'Worker produced watertight mesh');
    assert.ok(Math.abs(replyData.result.audit.volume - (8000 - 1000)) < 1e-4, 'Worker calculated exact volume 7000 mm^3');
  }

  // 14. Finding 1: runCSGOperation returns cancellable handle before background work completes
  {
    const task = await runCSGOperation(
      'subtract',
      { type: 'orthogonal', size: [20, 20, 20], center: [0, 0, 0] },
      { type: 'orthogonal', size: [10, 10, 10], center: [0, 0, 0] }
    );
    assert.ok(task && typeof task.cancel === 'function', 'runCSGOperation returns handle with cancel()');
    assert.ok(task.promise instanceof Promise, 'runCSGOperation returns handle with promise');

    const cancelResult = task.cancel();
    assert.equal(cancelResult, true, 'task.cancel() immediately after await runCSGOperation must return true');
    await assert.rejects(task.promise, /cancelled/i, 'task.promise must reject with cancellation error');
  }

  // 15. Finding 2: Real worker thread cancellation during computation
  {
    const { Worker } = require('node:worker_threads');
    const path = require('node:path');
    const worker = new Worker(path.resolve(__dirname, 'csg-worker.cjs'));
    const responses = [];
    worker.on('message', m => responses.push(m));

    worker.postMessage({
      jobId: 'worker_race_test',
      op: 'subtract',
      solidA: { type: 'orthogonal', size: [20, 20, 20], center: [0, 0, 0] },
      solidB: { type: 'orthogonal', size: [10, 10, 10], center: [0, 0, 0] }
    });
    worker.postMessage({
      type: 'cancel',
      jobId: 'worker_race_test'
    });

    await new Promise(r => setTimeout(r, 400));
    await worker.terminate();

    const cancelResp = responses.find(r => r.type === 'cancelled');
    const successResp = responses.find(r => r.ok && r.result);
    assert.equal(cancelResp?.cancelled, true, 'Cancellation message to running worker must produce cancelled: true');
    assert.equal(successResp, undefined, 'Worker must not return successful computation when cancelled');
  }

  // 16. Successful background worker execution round-trip
  {
    const task = await runCSGOperation(
      'subtract',
      { type: 'orthogonal', size: [20, 20, 20], center: [0, 0, 0] },
      { type: 'orthogonal', size: [10, 10, 10], center: [0, 0, 0] }
    );
    const result = await task.promise;
    assert.equal(result.audit.watertight, true, 'Worker round-trip produced watertight mesh');
    assert.ok(Math.abs(result.audit.volume - 7000) < 1e-4, 'Worker round-trip produced exact volume 7000 mm^3');
    assert.equal(task.cancel(), false, 'task.cancel() after completion must return false');
  }

  // 17. Disjoint intersection (valid empty geometry) in synchronous and worker execution
  {
    const manager = new CSGJobManager();
    const syncJob = manager.createJob(
      'intersect',
      { type: 'orthogonal', size: 2, center: [0, 0, 0] },
      { type: 'orthogonal', size: 2, center: [10, 0, 0] }
    );
    const syncResult = manager.execute(syncJob);
    assert.equal(syncResult.triangleCount, 0, 'Synchronous disjoint intersection produces 0 triangles');
    assert.equal(syncResult.audit.volume, 0, 'Synchronous disjoint intersection produces 0 volume');
    assert.deepEqual(syncResult.triangles, [], 'Synchronous disjoint intersection produces empty triangles array');

    const task = await runCSGOperation(
      'intersect',
      { type: 'orthogonal', size: 2, center: [0, 0, 0] },
      { type: 'orthogonal', size: 2, center: [10, 0, 0] }
    );
    const result = await task.promise;
    assert.equal(result.triangleCount, 0, 'Worker disjoint intersection produces 0 triangles');
    assert.equal(result.audit.volume, 0, 'Worker disjoint intersection produces 0 volume');
    assert.deepEqual(result.triangles, [], 'Worker disjoint intersection produces empty triangles array');
  }

  // 18. Identical-solid subtraction (valid empty geometry) in synchronous and worker execution
  {
    const manager = new CSGJobManager();
    const syncJob = manager.createJob(
      'subtract',
      { type: 'orthogonal', size: 2, center: [0, 0, 0] },
      { type: 'orthogonal', size: 2, center: [0, 0, 0] }
    );
    const syncResult = manager.execute(syncJob);
    assert.equal(syncResult.triangleCount, 0, 'Synchronous identical subtraction produces 0 triangles');
    assert.equal(syncResult.audit.volume, 0, 'Synchronous identical subtraction produces 0 volume');
    assert.deepEqual(syncResult.triangles, [], 'Synchronous identical subtraction produces empty triangles array');

    const task = await runCSGOperation(
      'subtract',
      { type: 'orthogonal', size: 2, center: [0, 0, 0] },
      { type: 'orthogonal', size: 2, center: [0, 0, 0] }
    );
    const result = await task.promise;
    assert.equal(result.triangleCount, 0, 'Worker identical subtraction produces 0 triangles');
    assert.equal(result.audit.volume, 0, 'Worker identical subtraction produces 0 volume');
    assert.deepEqual(result.triangles, [], 'Worker identical subtraction produces empty triangles array');
  }

  // 19. Empty operand propagation in chained BSP boolean operations
  {
    const cube = CSG.cube({ size: 2 });
    const empty = cube.subtract(cube);

    assert.equal(empty.polygons.length, 0, 'Subtracting identical cube produces 0 polygons');

    const emptyIntersectCube = empty.intersect(cube);
    assert.equal(emptyIntersectCube.polygons.length, 0, 'empty.intersect(cube) must remain empty');
    assert.equal(meshVolume(emptyIntersectCube.toTriangles()), 0, 'empty.intersect(cube) volume is 0');

    const cubeIntersectEmpty = cube.intersect(empty);
    assert.equal(cubeIntersectEmpty.polygons.length, 0, 'cube.intersect(empty) must remain empty');
    assert.equal(meshVolume(cubeIntersectEmpty.toTriangles()), 0, 'cube.intersect(empty) volume is 0');

    const emptySubtractCube = empty.subtract(cube);
    assert.equal(emptySubtractCube.polygons.length, 0, 'empty.subtract(cube) must remain empty');
    assert.equal(meshVolume(emptySubtractCube.toTriangles()), 0, 'empty.subtract(cube) volume is 0');

    const cubeSubtractEmpty = cube.subtract(empty);
    assert.ok(Math.abs(meshVolume(cubeSubtractEmpty.toTriangles()) - 8) < 1e-6, 'cube.subtract(empty) preserves cube volume 8');

    const emptyUnionCube = empty.union(cube);
    assert.ok(Math.abs(meshVolume(emptyUnionCube.toTriangles()) - 8) < 1e-6, 'empty.union(cube) produces cube volume 8');

    const cubeUnionEmpty = cube.union(empty);
    assert.ok(Math.abs(meshVolume(cubeUnionEmpty.toTriangles()) - 8) < 1e-6, 'cube.union(empty) produces cube volume 8');
  }

  // 20. Real background worker round-trip with pre-composed solid instances
  {
    const solidA = CSG.cube({ size: 2 });
    const solidB = CSG.cube({ size: 1 });

    const task = await runCSGOperation('subtract', solidA, solidB);
    const result = await task.promise;
    assert.equal(result.audit.watertight, true, 'Worker subtraction of solid instances produces watertight mesh');
    assert.ok(Math.abs(result.audit.volume - 7) < 1e-4, 'Worker subtraction of solid instances produces exact volume 7 mm^3');

    const orthoA = OrthogonalCSG.box({ size: 2 });
    const orthoB = OrthogonalCSG.box({ size: 1 });
    const taskOrtho = await runCSGOperation('subtract', orthoA, orthoB);
    const resultOrtho = await taskOrtho.promise;
    assert.equal(resultOrtho.audit.watertight, true, 'Worker subtraction of OrthogonalCSG instances produces watertight mesh');
    assert.ok(Math.abs(resultOrtho.audit.volume - 7) < 1e-4, 'Worker subtraction of OrthogonalCSG instances produces exact volume 7 mm^3');
  }

  // 21. SCI-0601 falsification: analytically coplanar non-dyadic faces must not create degenerate sliver triangles
  {
    const path = require('node:path');
    const { pathToFileURL } = require('node:url');
    const esmCsg = await import(pathToFileURL(path.resolve(__dirname, 'core/csg.js')).href);
    const outerSpec = { size: [33.7, 87.3, 29.7], center: [16.85, 43.65, 14.85] };
    const innerSpec = { size: [29.0, 82.6, 27.35], center: [16.85, 43.65, 2.35 + 27.35 / 2] };
    const expectedVol = 33.7 * 87.3 * 29.7 - 29.0 * 82.6 * 27.35;

    for (const [label, OrthoMod, auditFn] of [
      ['CJS', OrthogonalCSG, auditManifold],
      ['ESM', esmCsg.OrthogonalCSG, esmCsg.auditManifold]
    ]) {
      const a = OrthoMod.box(outerSpec);
      const b = OrthoMod.box(innerSpec);
      const diff = a.subtract(b);
      const tris = diff.toTriangles();
      const audit = auditFn(tris);
      assert.equal(audit.watertight, true, `${label} OrthogonalCSG coplanar subtraction must be watertight`);
      assert.ok(
        Math.abs(audit.volume - expectedVol) < 1e-6,
        `${label} OrthogonalCSG volume ${audit.volume} must match analytic ${expectedVol} within 1e-6`
      );

      // Union of the same two coplanar boxes triggers the 3.55e-15 top-face sliver pre-fix
      const uni = a.union(b);
      const uniAudit = auditFn(uni.toTriangles());
      assert.equal(uniAudit.watertight, true, `${label} OrthogonalCSG coplanar union must be watertight`);
      assert.ok(
        Math.abs(uniAudit.volume - 33.7 * 87.3 * 29.7) < 1e-6,
        `${label} OrthogonalCSG coplanar union volume must match outer box volume within 1e-6`
      );
    }
  }

  console.log('Passed all 21 Foundry CSG falsification & volume verification checks.');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
