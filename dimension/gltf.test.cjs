/**
 * Zephyr Dimension - glTF 2.0 Falsification Test Suite
 *
 * Verifies mathematical correctness, security boundaries, and spec compliance:
 * - Binary GLB container integrity, chunk alignment, and header validation
 * - Unsupported extensionsRequired rejection and optional extension pass-through
 * - Cyclic node hierarchy detection and recursion depth guards
 * - Hierarchical TRS transform accumulation and cofactor normal matrix calculation
 * - Multi-primitive index remapping and automatic normal generation
 * - Embedded PNG/JPEG texture validation and dimension bounds
 * - Stored XSS defense and JSON prototype pollution prevention
 * - Backward compatibility with legacy Dimension assets schema
 *
 * License: MIT
 */

'use strict';

const assert = require('node:assert/strict');
const DimensionGLTF = require('./gltf.js');
const DimensionCore = require('./core.js');

const { Matrix4, ImageValidator, GLTFParser, parseGLB } = DimensionGLTF;

console.log('--- Dimension glTF 2.0 Hierarchy, Transforms & PBR Falsification Suite ---');

function createGLB(jsonObj, binaryBytes = null) {
  const jsonStr = JSON.stringify(jsonObj);
  const jsonBuf = Buffer.from(jsonStr, 'utf8');
  const jsonPaddedLen = Math.ceil(jsonBuf.length / 4) * 4;

  const binBuf = binaryBytes ? Buffer.from(binaryBytes) : Buffer.alloc(0);
  const binPaddedLen = Math.ceil(binBuf.length / 4) * 4;

  const totalLen = 12 + (8 + jsonPaddedLen) + (binPaddedLen > 0 ? (8 + binPaddedLen) : 0);
  const out = Buffer.alloc(totalLen);

  // GLB Header
  out.writeUInt32LE(0x46546c67, 0); // magic "glTF"
  out.writeUInt32LE(2, 4);          // version 2
  out.writeUInt32LE(totalLen, 8);   // total length

  // JSON Chunk Header
  let pos = 12;
  out.writeUInt32LE(jsonPaddedLen, pos);
  out.writeUInt32LE(0x4e4f534a, pos + 4); // "JSON"
  pos += 8;
  jsonBuf.copy(out, pos);
  // Pad with trailing spaces (0x20)
  for (let i = jsonBuf.length; i < jsonPaddedLen; i++) {
    out[pos + i] = 0x20;
  }
  pos += jsonPaddedLen;

  // BIN Chunk Header (if present)
  if (binPaddedLen > 0) {
    out.writeUInt32LE(binPaddedLen, pos);
    out.writeUInt32LE(0x004e4942, pos + 4); // "BIN\0"
    pos += 8;
    binBuf.copy(out, pos);
    // Pad with zeros
    for (let i = binBuf.length; i < binPaddedLen; i++) {
      out[pos + i] = 0x00;
    }
  }

  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

// ---------------------------------------------------------------------------
// 1. Container Integrity & Header Validation Tests
// ---------------------------------------------------------------------------

// Check 1: Truncated buffer (< 28 bytes)
assert.throws(() => {
  parseGLB(new ArrayBuffer(20));
}, /between 28 bytes and/i);

// Check 2: Invalid magic bytes
{
  const buf = createGLB({ asset: { version: '2.0' } });
  const view = new DataView(buf);
  view.setUint32(0, 0x12345678, true);
  assert.throws(() => parseGLB(buf), /Invalid GLB magic header/);
}

// Check 3: Unsupported glTF version
{
  const buf = createGLB({ asset: { version: '2.0' } });
  const view = new DataView(buf);
  view.setUint32(4, 1, true); // version 1
  assert.throws(() => parseGLB(buf), /Unsupported glTF version/);
}

// Check 4: Length header mismatch
{
  const buf = createGLB({ asset: { version: '2.0' } });
  const view = new DataView(buf);
  view.setUint32(8, buf.byteLength + 16, true);
  assert.throws(() => parseGLB(buf), /length header mismatch/);
}

// Check 5: Misaligned chunk size
{
  const buf = createGLB({ asset: { version: '2.0' } });
  const view = new DataView(buf);
  view.setUint32(12, 13, true); // unaligned 13 bytes
  assert.throws(() => parseGLB(buf), /Invalid or misaligned GLB chunk size/);
}

// ---------------------------------------------------------------------------
// 2. Extension Handling Tests
// ---------------------------------------------------------------------------

// Check 6: Unsupported required extension rejected
{
  const glb = createGLB({
    asset: { version: '2.0' },
    extensionsRequired: ['KHR_draco_mesh_compression']
  });
  assert.throws(() => parseGLB(glb), /Unsupported required extension: KHR_draco_mesh_compression/);
}

// Check 7: Supported required extension (KHR_materials_unlit) accepted
{
  const bin = Buffer.alloc(44);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  // 3 vertices at (0,0,0), (1,0,0), (0,1,0)
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));
  [0, 1, 2].forEach((idx, i) => view.setUint16(36 + i * 2, idx, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    extensionsRequired: ['KHR_materials_unlit'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{
      extensions: { KHR_materials_unlit: {} }
    }],
    buffers: [{ byteLength: 44 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }
    ]
  }, bin);

  const res = parseGLB(glb);
  assert.equal(res.emission, 1.0, 'Unlit material sets emission to 1.0');
}

// Check 8: Optional unsupported extension in extensionsUsed ignored gracefully
{
  const bin = Buffer.alloc(44);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));
  [0, 1, 2].forEach((idx, i) => view.setUint16(36 + i * 2, idx, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    extensionsUsed: ['KHR_lights_punctual', 'EXT_meshopt_compression'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, extensions: { KHR_lights_punctual: { light: 0 } } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: 44 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }
    ]
  }, bin);

  const res = parseGLB(glb);
  assert.equal(res.mesh.vertices.length, 18, 'Optional extensions ignored without failing');
}

// ---------------------------------------------------------------------------
// 3. Node Hierarchy & Cycle Detection Tests
// ---------------------------------------------------------------------------

// Check 9: Cyclic node graph detection (0 -> 1 -> 0)
{
  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { children: [1] },
      { children: [0] }
    ]
  });
  assert.throws(() => parseGLB(glb), /Cyclic node hierarchy detected/);
}

// Check 10: Deep hierarchy recursion limit guard (> 32)
{
  const nodes = [];
  for (let i = 0; i <= 34; i++) {
    nodes.push({ children: i < 34 ? [i + 1] : [] });
  }
  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes
  });
  assert.throws(() => parseGLB(glb), /hierarchy exceeds maximum depth of 32/);
}

// ---------------------------------------------------------------------------
// 4. Matrix & TRS Transform Accumulation Tests
// ---------------------------------------------------------------------------

// Check 11: Hierarchical TRS transform accumulation
// Parent node: translation [10, 0, 0]
// Child node: scale [2, 2, 2], translation [0, 5, 0]
// Vertex at [1, 0, 0] in child mesh -> World position [10 + 2*1, 5*1, 0] = [12, 5, 0]
{
  const bin = Buffer.alloc(44);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => view.setFloat32(i * 4, v, true));
  [0, 1, 2].forEach((idx, i) => view.setUint16(36 + i * 2, idx, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { translation: [10, 0, 0], children: [1] },
      { translation: [0, 5, 0], scale: [2, 2, 2], mesh: 0 }
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: 44 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }
    ]
  }, bin);

  const res = parseGLB(glb);
  // res.bounds.min and max should reflect world coords [10, 5, 0] to [12, 7, 2]
  assert.equal(res.bounds.min[0], 10);
  assert.equal(res.bounds.min[1], 5);
  assert.equal(res.bounds.max[0], 12);
  assert.equal(res.bounds.max[1], 7);
}

// Check 12: Non-uniform scale normal matrix cofactor calculation
{
  // Non-uniform scale S = diag(1, 2, 1). Matrix M = S.
  const m = Matrix4.fromTRS([0, 0, 0], [0, 0, 0, 1], [1, 2, 1]);
  const nMat = Matrix4.computeNormalMatrix(m);
  // Normal (1, 1, 0) normalized is (1/sqrt(2), 1/sqrt(2), 0)
  // Transformed by (M^-1)^T = diag(1, 0.5, 1) -> (1, 0.5, 0), normalized -> (2/sqrt(5), 1/sqrt(5), 0)
  const norm = Matrix4.transformNormal(nMat, [1 / Math.SQRT2, 1 / Math.SQRT2, 0]);
  const expectedX = 2 / Math.sqrt(5);
  const expectedY = 1 / Math.sqrt(5);
  assert(Math.abs(norm[0] - expectedX) < 1e-5, `Normal X transformed: ${norm[0]} vs ${expectedX}`);
  assert(Math.abs(norm[1] - expectedY) < 1e-5, `Normal Y transformed: ${norm[1]} vs ${expectedY}`);
  assert.equal(norm[2], 0);
}

// Check 13: 90-degree yaw rotation quaternion
{
  // 90 deg around Y axis: q = [0, sin(45 deg), 0, cos(45 deg)] = [0, 0.7071068, 0, 0.7071068]
  const qy90 = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  const m = Matrix4.fromTRS([0, 0, 0], qy90, [1, 1, 1]);
  const p = Matrix4.transformPoint(m, [1, 0, 0]);
  assert(Math.abs(p[0]) < 1e-6, `Rotated X: ${p[0]}`);
  assert(Math.abs(p[1]) < 1e-6, `Rotated Y: ${p[1]}`);
  assert(Math.abs(p[2] - (-1)) < 1e-6, `Rotated Z: ${p[2]}`);
}

// ---------------------------------------------------------------------------
// 5. Multi-Primitive, Non-Indexed & Normal Generation Tests
// ---------------------------------------------------------------------------

// Check 14: Multi-primitive mesh accumulation with index remapping
{
  const bin = Buffer.alloc(88);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);

  // Prim 0: positions at 0..35, indices at 36..41 (3 vertices, 1 triangle)
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));
  [0, 1, 2].forEach((idx, i) => view.setUint16(36 + i * 2, idx, true));

  // Prim 1: positions at 44..79, indices at 80..85 (3 vertices, 1 triangle)
  [2,0,0, 3,0,0, 2,1,0].forEach((v, i) => view.setFloat32(44 + i * 4, v, true));
  [0, 1, 2].forEach((idx, i) => view.setUint16(80 + i * 2, idx, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{
      primitives: [
        { attributes: { POSITION: 0 }, indices: 1, material: 0 },
        { attributes: { POSITION: 2 }, indices: 3, material: 1 }
      ]
    }],
    materials: [
      { pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } },
      { pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1] } }
    ],
    buffers: [{ byteLength: 88 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
      { buffer: 0, byteOffset: 44, byteLength: 36 },
      { buffer: 0, byteOffset: 80, byteLength: 6 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 3, componentType: 5123, count: 3, type: 'SCALAR' }
    ]
  }, bin);

  const res = parseGLB(glb);
  assert.equal(res.mesh.vertices.length, 36, '6 vertices total (6*6 floats)');
  assert.equal(res.mesh.indices.length, 6, '6 indices total');
  assert.deepEqual(res.mesh.indices, [0, 1, 2, 3, 4, 5], 'Indices remapped across primitives');
  assert.equal(res.submeshes.length, 2, '2 submeshes recorded');
}

// Check 15: Non-indexed primitive generates sequential indices
{
  const bin = Buffer.alloc(36);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }]
  }, bin);

  const res = parseGLB(glb);
  assert.deepEqual(res.mesh.indices, [0, 1, 2], 'Sequential indices generated for non-indexed mesh');
}

// Check 16: Automatic normal generation when NORMAL omitted
{
  const bin = Buffer.alloc(36);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  // Triangle in XY plane (winding counter-clockwise viewed from +Z)
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }]
  }, bin);

  const res = parseGLB(glb);
  // Vertices are [x, y, z, nx, ny, nz]
  assert.equal(res.mesh.vertices[5], 1, 'Normal Z is +1 for XY triangle');
}

// ---------------------------------------------------------------------------
// 6. Security Boundaries & Sanitization Tests
// ---------------------------------------------------------------------------

// Check 17: Stored XSS defense in node names and metadata
{
  const bin = Buffer.alloc(36);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: '<script>alert("XSS")</script>' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ name: '<img src=x onerror=alert(1)>' }],
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }]
  }, bin);

  const res = parseGLB(glb);
  assert(!res.submeshes[0].material.name.includes('<'), 'Script tags stripped or escaped');
  assert(res.submeshes[0].material.name.includes('&lt;'), 'Entity encoded HTML');
}

// Check 18: Prototype pollution defense in JSON chunk
{
  const maliciousJson = '{"asset":{"version":"2.0"},"__proto__":{"polluted":true},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],"buffers":[{"byteLength":36}],"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36}],"accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"}]}';
  const jsonBuf = Buffer.from(maliciousJson, 'utf8');
  const jsonPaddedLen = Math.ceil(jsonBuf.length / 4) * 4;
  const binBuf = Buffer.alloc(36);
  const view = new DataView(binBuf.buffer, binBuf.byteOffset, binBuf.byteLength);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));

  const totalLen = 12 + 8 + jsonPaddedLen + 8 + 36;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);

  out.writeUInt32LE(jsonPaddedLen, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(out, 20);
  for (let i = jsonBuf.length; i < jsonPaddedLen; i++) out[20 + i] = 0x20;

  const binPos = 20 + jsonPaddedLen;
  out.writeUInt32LE(36, binPos);
  out.writeUInt32LE(0x004e4942, binPos + 4);
  binBuf.copy(out, binPos + 8);

  const parsed = DimensionGLTF.safeJsonParse(maliciousJson);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, '__proto__'), false, '__proto__ key stripped by safeJsonParse');
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'constructor'), false, 'constructor key stripped');

  const res = parseGLB(out.buffer);
  assert.equal(Object.prototype.polluted, undefined, 'Prototype pollution prevented');
  assert.equal({}.polluted, undefined, 'Plain object unaffected');
}

// Check 19: Texture image validation - valid PNG header
{
  const pngHeader = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG magic
    0x00, 0x00, 0x00, 0x0d,                         // IHDR len 13
    0x49, 0x48, 0x44, 0x52,                         // "IHDR"
    0x00, 0x00, 0x02, 0x00,                         // width 512
    0x00, 0x00, 0x01, 0x00                          // height 256
  ]);
  const view = new DataView(pngHeader.buffer, pngHeader.byteOffset, pngHeader.byteLength);
  const info = ImageValidator.inspectImage(view, 0, pngHeader.byteLength);
  assert.equal(info.mimeType, 'image/png');
  assert.equal(info.width, 512);
  assert.equal(info.height, 256);
}

// Check 20: Oversized texture image dimension (> 2048) rejected
{
  const oversizedPng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x10, 0x00,                         // width 4096 (> 2048)
    0x00, 0x00, 0x10, 0x00                          // height 4096 (> 2048)
  ]);
  const view = new DataView(oversizedPng.buffer, oversizedPng.byteOffset, oversizedPng.byteLength);
  assert.throws(() => ImageValidator.inspectImage(view, 0, oversizedPng.byteLength), /exceed limit of 2048/);
}

// Check 21: Backward compatibility with baseline DimensionCore fixture
{
  function fixture() {
    const json = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
      buffers: [{ byteLength: 44 }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: 6 }
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
        { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }
      ],
      materials: [{
        pbrMetallicRoughness: {
          baseColorFactor: [1, 0.25, 0, 1],
          metallicFactor: 0.8,
          roughnessFactor: 0.2
        }
      }]
    };
    const bytes = Array.from(JSON.stringify(json), c => c.charCodeAt(0));
    const len = Math.ceil(bytes.length / 4) * 4;
    const b = new ArrayBuffer(12 + 8 + len + 8 + 44);
    const d = new DataView(b);
    const u = new Uint8Array(b);
    d.setUint32(0, 0x46546c67, true);
    d.setUint32(4, 2, true);
    d.setUint32(8, b.byteLength, true);
    d.setUint32(12, len, true);
    d.setUint32(16, 0x4e4f534a, true);
    u.fill(32, 20, 20 + len);
    u.set(bytes, 20);
    let at = 20 + len;
    d.setUint32(at, 44, true);
    d.setUint32(at + 4, 0x004e4942, true);
    at += 8;
    [0,0,0, 2,0,0, 0,2,0].forEach((v, i) => d.setFloat32(at + i * 4, v, true));
    [0, 1, 2].forEach((idx, i) => d.setUint16(at + 36 + i * 2, idx, true));
    return b;
  }

  const p = DimensionCore.assets.parseGLB(fixture());
  assert.equal(p.mesh.vertices.length, 18);
  assert.equal(p.mesh.indices.join(','), '0,1,2');
  assert.equal(p.mesh.vertices[0], -1);
  assert.equal(p.mesh.vertices[6], 1);
  assert.equal(p.mesh.vertices[5], 1);
  assert.equal(p.color, '#ff8900');
  assert.equal(p.metalness, 0.8);
  assert.equal(p.roughness, 0.2);
  assert(DimensionCore.assets.validMesh(p.mesh));
  assert(DimensionCore.assets.validMaterial(p));
}

// ---------------------------------------------------------------------------
// 7. Remediation Tests: Codex P1 Defect Falsification
// ---------------------------------------------------------------------------

// Check 22: Normal matrix column-major layout under node rotation compared against geometric cross-product
{
  // Triangle in XY plane: [0,0,0], [1,0,0], [0,1,0]. Un-transformed normal is [0, 0, 1].
  // Node rotation: 45 degrees around Y axis -> q = [0, sin(pi/8), 0, cos(pi/8)]
  const qy45 = [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)];
  const m = Matrix4.fromTRS([0, 0, 0], qy45, [1, 1, 1]);
  const nMat = Matrix4.computeNormalMatrix(m);
  const transformedNormal = Matrix4.transformNormal(nMat, [0, 0, 1]);

  // Transform triangle vertices to world space and compute face geometric normal via cross product
  const tv0 = Matrix4.transformPoint(m, [0, 0, 0]);
  const tv1 = Matrix4.transformPoint(m, [1, 0, 0]);
  const tv2 = Matrix4.transformPoint(m, [0, 1, 0]);
  const e1 = [tv1[0] - tv0[0], tv1[1] - tv0[1], tv1[2] - tv0[2]];
  const e2 = [tv2[0] - tv0[0], tv2[1] - tv0[1], tv2[2] - tv0[2]];
  const cross = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0]
  ];
  const clen = Math.hypot(...cross);
  const geomNormal = cross.map(x => x / clen);

  // Assert transformed normal matches geometric normal perpendicular to transformed triangle face
  assert(Math.abs(transformedNormal[0] - geomNormal[0]) < 1e-6, `Normal X: ${transformedNormal[0]} vs ${geomNormal[0]}`);
  assert(Math.abs(transformedNormal[1] - geomNormal[1]) < 1e-6, `Normal Y: ${transformedNormal[1]} vs ${geomNormal[1]}`);
  assert(Math.abs(transformedNormal[2] - geomNormal[2]) < 1e-6, `Normal Z: ${transformedNormal[2]} vs ${geomNormal[2]}`);
  // Specifically assert X component is positive (~ +0.7071), not negative (~ -0.7071)
  assert(transformedNormal[0] > 0.7, `Transformed normal X must be positive (+0.7071), got ${transformedNormal[0]}`);
}

// Check 23: Parser geometry limits compatibility with downstream consumers
// 1) Assets exceeding vertex/triangle budget (66,000 vertices from 22,000 triangles) are rejected before insertion
{
  const triangleCount = 22000;
  const vertexCount = triangleCount * 3; // 66,000 vertices > 60,000 limit
  const bin = Buffer.alloc(vertexCount * 3 * 4);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let t = 0; t < triangleCount; t++) {
    const base = t * 3 * 3;
    view.setFloat32((base + 0) * 4, 0, true);
    view.setFloat32((base + 1) * 4, 0, true);
    view.setFloat32((base + 2) * 4, 0, true);
    view.setFloat32((base + 3) * 4, 1, true);
    view.setFloat32((base + 4) * 4, 0, true);
    view.setFloat32((base + 5) * 4, 0, true);
    view.setFloat32((base + 6) * 4, 0, true);
    view.setFloat32((base + 7) * 4, 1, true);
    view.setFloat32((base + 8) * 4, 0, true);
  }

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3' }]
  }, bin);

  assert.throws(() => parseGLB(glb), /exceeds limit/i);
}

// 2) Parse-to-validate round-trip: verified that accepted meshes pass DimensionCore.assets.validMesh and scene validation
{
  const triangleCount = 100;
  const vertexCount = triangleCount * 3;
  const bin = Buffer.alloc(vertexCount * 3 * 4);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let t = 0; t < triangleCount; t++) {
    const base = t * 3 * 3;
    view.setFloat32((base + 0) * 4, 0, true);
    view.setFloat32((base + 1) * 4, 0, true);
    view.setFloat32((base + 2) * 4, 0, true);
    view.setFloat32((base + 3) * 4, 1, true);
    view.setFloat32((base + 4) * 4, 0, true);
    view.setFloat32((base + 5) * 4, 0, true);
    view.setFloat32((base + 6) * 4, 0, true);
    view.setFloat32((base + 7) * 4, 1, true);
    view.setFloat32((base + 8) * 4, 0, true);
  }

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3' }]
  }, bin);

  const parsed = parseGLB(glb);
  assert(DimensionCore.assets.validMesh(parsed.mesh), 'Parsed mesh must satisfy DimensionCore.assets.validMesh');
  assert(parsed.mesh.indices.every(idx => idx < 65536), 'Indices must not overflow Uint16Array bounds');

  // Verify scene validation and export round-trip with imported asset
  const scene = {
    schema: 1,
    duration: 6,
    mode: 'time',
    background: '#000000',
    camera: { yaw: 0, pitch: 0, distance: 5 },
    objects: [{
      id: 'imported-mesh-test',
      shape: 'imported',
      scale: 1,
      from: [0, 0, 0, 0, 0, 0],
      to: [0, 0, 0, 0, 6.28, 0],
      easing: 'smooth',
      ...parsed
    }]
  };
  const validated = DimensionCore.validate(scene);
  assert.equal(validated.objects.length, 1);
  assert.equal(validated.objects[0].shape, 'imported');
}

// ---------------------------------------------------------------------------
// 8. Stage 6B (SYS-035): JPEG segmentLen<2 & Mirrored-Node Normal Matrix Sign
// ---------------------------------------------------------------------------

// Check 24: Malformed JPEG with segmentLen === 0 or 1 terminates cleanly without infinite loop
{
  const zeroLenJpeg = Buffer.from([
    0xff, 0xd8,             // SOI
    0xff, 0xe0, 0x00, 0x00, // APP0 with invalid segmentLen = 0
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x20, 0x01, 0x01, 0x11, 0x00
  ]);
  const view0 = new DataView(zeroLenJpeg.buffer, zeroLenJpeg.byteOffset, zeroLenJpeg.byteLength);
  assert.throws(() => ImageValidator.inspectImage(view0, 0, zeroLenJpeg.byteLength), /Invalid JPEG segment length/i);

  const oneLenJpeg = Buffer.from([
    0xff, 0xd8,             // SOI
    0xff, 0xe0, 0x00, 0x01, // APP0 with invalid segmentLen = 1
    0xff, 0xd9              // EOI
  ]);
  const view1 = new DataView(oneLenJpeg.buffer, oneLenJpeg.byteOffset, oneLenJpeg.byteLength);
  assert.throws(() => ImageValidator.inspectImage(view1, 0, oneLenJpeg.byteLength), /Invalid JPEG segment length/i);
}

// Check 25: Mirrored node (negative determinant) preserves normal direction sign
{
  const mMirrored = Matrix4.fromTRS([0, 0, 0], [0, 0, 0, 1], [-1, 1, 1]);
  const nMat = Matrix4.computeNormalMatrix(mMirrored);

  const nx = Matrix4.transformNormal(nMat, [1, 0, 0]);
  assert(Math.abs(nx[0] - (-1)) < 1e-6, `Mirrored X normal must be [-1,0,0], got [${nx}]`);
  assert(Math.abs(nx[1]) < 1e-6 && Math.abs(nx[2]) < 1e-6);

  const ny = Matrix4.transformNormal(nMat, [0, 1, 0]);
  assert(Math.abs(ny[1] - 1) < 1e-6, `Mirrored Y normal must stay [0,1,0], got [${ny}]`);
  assert(Math.abs(ny[0]) < 1e-6 && Math.abs(ny[2]) < 1e-6);

  const nz = Matrix4.transformNormal(nMat, [0, 0, 1]);
  assert(Math.abs(nz[2] - 1) < 1e-6, `Mirrored Z normal must stay [0,0,1], got [${nz}]`);

  // Non-uniform mirrored scale (-1, 2, 1): normal (1, 1, 0)/sqrt(2) -> (-1, 0.5, 0) normalized
  const mMirrorNonUni = Matrix4.fromTRS([0, 0, 0], [0, 0, 0, 1], [-1, 2, 1]);
  const nMat2 = Matrix4.computeNormalMatrix(mMirrorNonUni);
  const n2 = Matrix4.transformNormal(nMat2, [Math.SQRT1_2, Math.SQRT1_2, 0]);
  assert(Math.abs(n2[0] - (-2 / Math.sqrt(5))) < 1e-5, `Expected -2/sqrt(5), got ${n2[0]}`);
  assert(Math.abs(n2[1] - (1 / Math.sqrt(5))) < 1e-5, `Expected +1/sqrt(5), got ${n2[1]}`);
}

// Check 26 (AUD-PR38-056b2ffa-002): Mirrored node reverses triangle index winding ([0,1,2] -> [0,2,1])
{
  const bin = Buffer.alloc(44);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));
  [0, 1, 2].forEach((idx, i) => view.setUint16(36 + i * 2, idx, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ scale: [-1, 1, 1], mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: 44 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }
    ]
  }, bin);

  const res = parseGLB(glb);
  assert.deepEqual(res.mesh.indices, [0, 2, 1], `Mirrored [-1,1,1] node must swap winding to [0,2,1], got ${JSON.stringify(res.mesh.indices)}`);
}

// Check 27 (AUD-PR38-056b2ffa-004): JPEG 0xFF fill bytes, standalone markers, and SOF0-SOF3 dimension enforcement
{
  const fillOversized = Buffer.from([0xff, 0xd8, 0xff, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x10, 0x00, 0x10, 0x00, 0x01, 0x01, 0x11, 0x00]);
  const vFill = new DataView(fillOversized.buffer, fillOversized.byteOffset, fillOversized.byteLength);
  assert.throws(() => ImageValidator.inspectImage(vFill, 0, fillOversized.byteLength), /exceed limit of 2048/);

  // Standalone RST0 (0xFFD0) followed by SOF1 (0xFFC1) oversized 4096x256
  const rstSof1 = Buffer.from([0xff, 0xd8, 0xff, 0xd0, 0xff, 0xc1, 0x00, 0x0b, 0x08, 0x01, 0x00, 0x10, 0x00, 0x01, 0x01, 0x11, 0x00]);
  const vRst = new DataView(rstSof1.buffer, rstSof1.byteOffset, rstSof1.byteLength);
  assert.throws(() => ImageValidator.inspectImage(vRst, 0, rstSof1.byteLength), /exceed limit of 2048/);

  // Valid SOF3 (0xFFC3) 512x256 with 0xFF fill bytes
  const sof3Valid = Buffer.from([0xff, 0xd8, 0xff, 0xff, 0xff, 0xc3, 0x00, 0x0b, 0x08, 0x01, 0x00, 0x02, 0x00, 0x01, 0x01, 0x11, 0x00]);
  const vSof3 = new DataView(sof3Valid.buffer, sof3Valid.byteOffset, sof3Valid.byteLength);
  const info3 = ImageValidator.inspectImage(vSof3, 0, sof3Valid.byteLength);
  assert.equal(info3.mimeType, 'image/jpeg');
  assert.equal(info3.width, 512);
  assert.equal(info3.height, 256);
}

// Check 28 (AUD-PR38-d9bed43b-003): Non-indexed TRIANGLES with vertexCount not divisible by 3 throws
{
  const bin = Buffer.alloc(48); // 4 vertices * 3 floats * 4 bytes
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0,0,0, 1,0,0, 0,1,0, 1,1,0].forEach((v, i) => view.setFloat32(i * 4, v, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 48 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 48 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' }]
  }, bin);

  assert.throws(() => parseGLB(glb), /divisible by 3/i);
}

// Check 29 (ARB-R2-001): POSITION with NaN or Infinity coordinate throws
for (const badVal of [NaN, Infinity, -Infinity]) {
  const bin = Buffer.alloc(36); // 3 vertices * 3 floats * 4 bytes
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0, 0, 0, badVal, 0, 0, 0, 1, 0].forEach((v, i) => view.setFloat32(i * 4, v, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }]
  }, bin);

  assert.throws(() => parseGLB(glb), /non-finite|finite/i);
}

// Check 30 (ARB-R2-001): prim.indices with FLOAT (5126) componentType throws per glTF 2.0 §3.7.2.1
{
  const bin = Buffer.alloc(48); // 36 bytes positions + 12 bytes float indices
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => view.setFloat32(i * 4, v, true));
  [0, 1.5, 2].forEach((v, i) => view.setFloat32(36 + i * 4, v, true));

  const glb = createGLB({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: 48 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 12 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'SCALAR' }
    ]
  }, bin);

  assert.throws(() => parseGLB(glb), /unsigned integer|componentType|indices/i);
}

// Check 31 (ARB-R2-001): negative bufferView.byteOffset, accessor.byteOffset, and bufferView.byteLength throw validation Error (not RangeError)
{
  const bin = Buffer.alloc(36);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => view.setFloat32(i * 4, v, true));

  const badCases = [
    { bv: { buffer: 0, byteOffset: -4, byteLength: 36 }, acc: { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' } },
    { bv: { buffer: 0, byteOffset: 0, byteLength: 36 }, acc: { bufferView: 0, byteOffset: -4, componentType: 5126, count: 3, type: 'VEC3' } },
    { bv: { buffer: 0, byteOffset: 0, byteLength: -12 }, acc: { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' } },
    { bv: { buffer: 0, byteOffset: 0, byteLength: 20 }, acc: { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' } }
  ];

  for (const c of badCases) {
    const glb = createGLB({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: 36 }],
      bufferViews: [c.bv],
      accessors: [c.acc]
    }, bin);

    assert.throws(
      () => parseGLB(glb),
      err => err instanceof Error && !(err instanceof RangeError) && /offset|byteLength|bounds/i.test(err.message)
    );
  }
}

// Check 32 (ARB-R1-009): Foundry -> Dimension GLB round-trip preserves extras.zephyr safely & Dimension app emits W3C performance marks
{
  const fs = require('node:fs');
  const path = require('node:path');
  const FoundryCore = require('../foundry/core.js');
  const EnclosureMesh = require('../foundry/enclosure-mesh.js');
  const FoundryFab = require('../foundry/fabrication.js');
  const project = FoundryCore.defaults();
  const model = EnclosureMesh.build(project);
  const glbBuf = FoundryFab.exportGLB(project, model);
  const parsed = parseGLB(glbBuf);

  assert.ok(parsed.extras && parsed.extras.zephyr, 'Parsed Foundry GLB must preserve extras.zephyr metadata');
  assert.equal(parsed.extras.zephyr.schema, 'zephyr.interop.v1');
  assert.equal(parsed.extras.zephyr.source, 'foundry');
  assert.equal(parsed.extras.zephyr.units, 'mm');
  assert.equal(parsed.extras.zephyr.board, project.board);
  assert.equal(parsed.extras.zephyr.partCount, Array.isArray(project.parts) ? project.parts.length : 0);

  // Prototype-pollution safety on untrusted extras.zephyr
  const bin = Buffer.alloc(36);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => view.setFloat32(i * 4, v, true));
  const jsonStr = JSON.stringify({
    asset: { version: '2.0' },
    extras: { zephyr: { schema: 'zephyr.interop.v1', source: 'untrusted' } },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }]
  }).replace('"source":"untrusted"', '"source":"untrusted","__proto__":{"polluted":true}');
  const padJson = jsonStr + ' '.repeat((4 - (jsonStr.length % 4)) % 4);
  const jsonBuf = Buffer.from(padJson, 'utf8');
  const totalLen = 12 + 8 + jsonBuf.length + 8 + bin.length;
  const evilBuf = Buffer.alloc(totalLen);
  const ev = new DataView(evilBuf.buffer, evilBuf.byteOffset, evilBuf.byteLength);
  ev.setUint32(0, 0x46546c67, true);
  ev.setUint32(4, 2, true);
  ev.setUint32(8, totalLen, true);
  ev.setUint32(12, jsonBuf.length, true);
  ev.setUint32(16, 0x4E4F534A, true);
  jsonBuf.copy(evilBuf, 20);
  ev.setUint32(20 + jsonBuf.length, bin.length, true);
  ev.setUint32(24 + jsonBuf.length, 0x004E4942, true);
  bin.copy(evilBuf, 28 + jsonBuf.length);
  const evilAb = evilBuf.buffer.slice(evilBuf.byteOffset, evilBuf.byteOffset + evilBuf.byteLength);
  const parsedEvil = parseGLB(evilAb);
  assert.equal(({}).polluted, undefined, 'parseGLB extras.zephyr must never pollute Object.prototype');
  assert.equal(Object.prototype.hasOwnProperty.call(parsedEvil.extras.zephyr, '__proto__'), false);

  // Dimension app.js emits guarded W3C performance marks for MotionScope correlation
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  assert.ok(appSrc.includes('performance.mark('), 'dimension/app.js must call guarded performance.mark(...)');
  assert.ok(appSrc.includes('zephyr:dimension:render'), 'dimension/app.js must emit zephyr:dimension:render mark');
  assert.ok(appSrc.includes('zephyr:dimension:story-stage'), 'dimension/app.js must emit zephyr:dimension:story-stage mark');
}

// Check 33 (PR #73 R17): truncated JPEG SOF, bv.buffer !== 0, 256 aliasing bufferViews dedup, dual bufferView+uri, RFC 2397 MIME params, strict base64
{
  // Truncated JPEG SOF throws
  const truncSof = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x05, 0x08, 0x00]);
  const vTrunc = new DataView(truncSof.buffer, truncSof.byteOffset, truncSof.byteLength);
  assert.throws(() => ImageValidator.inspectImage(vTrunc, 0, truncSof.byteLength), /Truncated JPEG SOF/i);

  // Non-zero bv.buffer rejected
  const validPng = Buffer.alloc(24);
  validPng.writeUInt32BE(0x89504e47, 0); validPng.writeUInt32BE(0x0d0a1a0a, 4); validPng.writeUInt32BE(13, 8); validPng.writeUInt32BE(0x49484452, 12); validPng.writeUInt32BE(16, 16); validPng.writeUInt32BE(16, 20);
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const fullBin = Buffer.concat([baseBin, validPng]);
  const makeDoc = (extra) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: fullBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }, { buffer: 0, byteOffset: 44, byteLength: validPng.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    ...extra
  });
  assert.throws(() => parseGLB(createGLB(makeDoc({
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }, { buffer: 1, byteOffset: 44, byteLength: validPng.length }],
    images: [{ bufferView: 2 }]
  }), fullBin)), /buffer 0/i);

  // 256 aliasing bufferViews over identical range scan once quickly
  const aliasBvs = [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }];
  const aliasImgs = [];
  for (let i = 0; i < 256; i++) {
    aliasBvs.push({ buffer: 0, byteOffset: 44, byteLength: validPng.length });
    aliasImgs.push({ bufferView: i + 2 });
  }
  const tStart = performance.now();
  const aliasRes = parseGLB(createGLB(makeDoc({ bufferViews: aliasBvs, images: aliasImgs }), fullBin));
  assert.ok(performance.now() - tStart < 150);
  assert.ok(aliasRes.warnings.some(w => /textures\/images/i.test(w)));

  // Dual bufferView + uri validates BOTH
  const badPng = Buffer.from(validPng); badPng.writeUInt32BE(4096, 16); badPng.writeUInt32BE(4096, 20);
  const badUri = `data:image/png;charset=utf-8;base64,${badPng.toString('base64')}`;
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ bufferView: 2, uri: badUri }] }), fullBin)), /4096x4096/i);

  // RFC 2397 MIME param, invalid base64, missing comma
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: badUri }] }), fullBin)), /4096x4096/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: 'data:image/png;base64,not!base64' }] }), fullBin)), /Invalid base64/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: 'data:image/png;base64,AA=A' }] }), fullBin)), /Invalid base64/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: 'data:image/png' }] }), fullBin)), /missing comma/i);
}

// Check 34 (PR #73 R18): RFC 2397 data URIs, unsafe schemes, canonical base64 padding, percent-encoding, bv.buffer===undefined, JPEG SOF truncation, sparse node.matrix
{
  const validPng = Buffer.alloc(24);
  validPng.writeUInt32BE(0x89504e47, 0); validPng.writeUInt32BE(0x0d0a1a0a, 4); validPng.writeUInt32BE(13, 8); validPng.writeUInt32BE(0x49484452, 12); validPng.writeUInt32BE(16, 16); validPng.writeUInt32BE(16, 20);
  const bigPng = Buffer.from(validPng); bigPng.writeUInt32BE(4096, 16); bigPng.writeUInt32BE(4096, 20);
  const bigB64 = bigPng.toString('base64');
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const makeDoc = (extra) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    ...extra
  });
  for (const [label, uri, re] of [
    ['leading ws/C0 before data:', ` \x01data:image/png;base64,${bigB64}`, /Only embedded raster/i],
    ['leading ASCII spaces before data:', `   data:image/png;base64,${bigB64}`, /4096x4096/i],
    ['space after data:', `data: image/png;base64,${bigB64}`, /4096x4096/i],
    ['image/x-png alias', `data:image/x-png;base64,${bigB64}`, /4096x4096/i],
    ['malformed base64 param', `data:image/png;base64;foo,${bigB64}`, /malformed base64/i],
    ['empty param', `data:image/png;;base64,${bigB64}`, /empty parameter/i],
    ['percent-encoded big PNG', `data:image/png,${Array.from(bigPng).map(b => '%' + b.toString(16).padStart(2, '0')).join('')}`, /4096x4096/i],
    ['non-zero == padding bits', 'data:image/png;base64,AB==', /padding bits/i],
    ['non-zero = padding bits', 'data:image/png;base64,AAB=', /padding bits/i],
    ['https scheme', 'https://evil.example/x.png', /Only embedded raster/i],
    ['javascript scheme', 'javascript:alert(1)', /Only embedded raster/i]
  ]) {
    assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri }] }), baseBin)), re, `R18 Check 34: ${label}`);
  }
  // bv.buffer === undefined rejected on accessor _accessBuffer
  assert.throws(() => parseGLB(createGLB(makeDoc({
    bufferViews: [{ byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }]
  }), baseBin)), /buffer 0/i);
  // Truncated JPEG SOF cur + segmentLen > end
  const truncSof2 = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01]);
  assert.throws(() => ImageValidator.inspectImage(new DataView(truncSof2.buffer, truncSof2.byteOffset, truncSof2.byteLength), 0, truncSof2.byteLength), /Truncated JPEG SOF/i);
  // 256 repeated valid data URIs deduplicated quickly
  const okUri = `data:image/png;base64,${validPng.toString('base64')}`;
  const tDup = performance.now();
  const rDup = parseGLB(createGLB(makeDoc({ images: Array.from({ length: 256 }, () => ({ uri: okUri })) }), baseBin));
  assert.ok(performance.now() - tDup < 150);
  assert.ok(rDup.warnings.some(w => /textures\/images/i.test(w)));
  // Sparse node.matrix throws
  const sparseMat = new Array(16); sparseMat[0] = 1;
  assert.throws(() => {
    const parser = new (require('./gltf.js').GLTFParser)(makeDoc({ nodes: [{ mesh: 0, matrix: sparseMat }] }), new DataView(baseBin.buffer, baseBin.byteOffset, baseBin.byteLength));
    parser.flatten();
  }, /Invalid non-finite matrix/i);
}

// Check 35 (PR #73 R19): pure-JS fatal UTF-8 & base64 fallbacks, strict offline URI allowlist, ISO JPEG nf/Lf, buffers.uri, dense TRS/material/scenes, alphaMode warning
{
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const gltfSrc = fs.readFileSync(path.join(__dirname, 'gltf.js'), 'utf8');
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const validPng = Buffer.alloc(24);
  validPng.writeUInt32BE(0x89504e47, 0); validPng.writeUInt32BE(0x0d0a1a0a, 4); validPng.writeUInt32BE(13, 8); validPng.writeUInt32BE(0x49484452, 12); validPng.writeUInt32BE(16, 16); validPng.writeUInt32BE(16, 20);
  const bigPng = Buffer.from(validPng); bigPng.writeUInt32BE(4096, 16); bigPng.writeUInt32BE(4096, 20);
  const makeDoc = (extra) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    ...extra
  });

  // 1. Pure-JS fatal UTF-8 ('café-日本語' round-trip + invalid 0xFF) and pure-JS base64 fallback
  const pureCtxObj = { console, Math, Number, String, Boolean, Array, Object, JSON, DataView, Uint8Array, Int16Array, ArrayBuffer, Error, TypeError, Set, Map, RegExp, Infinity, NaN, TextDecoder: undefined, Buffer: undefined, atob: undefined };
  pureCtxObj.globalThis = pureCtxObj;
  const pureCtx = vm.createContext(pureCtxObj);
  vm.runInContext(gltfSrc, pureCtx);
  const uniDoc = makeDoc({ extras: { zephyr: { schema: 'zephyr.interop.v1', label: 'café-日本語' } } });
  const uniRes = pureCtx.DimensionGLTF.parseGLB(createGLB(uniDoc, baseBin));
  assert.equal(uniRes.extras.zephyr.label, 'café-日本語');
  assert.throws(() => pureCtx.DimensionGLTF.parseGLB(createGLB(makeDoc({ images: [{ uri: `data:image/png;base64,${bigPng.toString('base64')}` }] }), baseBin)), /4096x4096/i);
  const badUtf8Buf = Buffer.from(createGLB(makeDoc({}), baseBin));
  const jsonLen = badUtf8Buf.readUInt32LE(12);
  badUtf8Buf[20 + jsonLen - 1] = 0xff;
  assert.throws(() => pureCtx.DimensionGLTF.parseGLB(badUtf8Buf.buffer.slice(badUtf8Buf.byteOffset, badUtf8Buf.byteOffset + badUtf8Buf.byteLength)), /Invalid UTF-8/i);

  // 2. Strict offline URI allowlist, interior control chars, MIME/mimeType mismatch, non-ASCII percent reject
  for (const [label, img, re] of [
    ['interior tab in scheme', { uri: 'ht\ttp://evil.example/a.png' }, /Only embedded raster/i],
    ['interior CR in scheme', { uri: 'jav\rascript:alert(1)' }, /Only embedded raster/i],
    ['relative path', { uri: 'images/tex.png' }, /Only embedded raster/i],
    ['ws:// scheme', { uri: 'ws://evil.example' }, /Only embedded raster/i],
    ['data:base64,', { uri: 'data:base64,AAAA' }, /missing raster image MIME/i],
    ['data:image/svg+xml', { uri: 'data:image/svg+xml;base64,PHN2Zz4=' }, /Unsupported embedded image MIME/i],
    ['data:text/html', { uri: 'data:text/html,<h1>x</h1>' }, /Unsupported embedded image MIME/i],
    ['data:image/webp', { uri: 'data:image/webp;base64,AAAA' }, /Unsupported embedded image MIME/i],
    ['empty MIME data:,', { uri: 'data:,AAAA' }, /Unsupported embedded image MIME/i],
    ['mimeType svg', { mimeType: 'image/svg+xml', uri: `data:image/png;base64,${validPng.toString('base64')}` }, /Unsupported image mimeType/i],
    ['mimeType mismatch', { mimeType: 'image/jpeg', uri: `data:image/png;base64,${validPng.toString('base64')}` }, /does not match/i],
    ['non-ASCII percent payload', { uri: 'data:image/png,\u00ff' }, /non-ASCII/i]
  ]) {
    assert.throws(() => parseGLB(createGLB(makeDoc({ images: [img] }), baseBin)), re, `R19 Check 35: ${label}`);
  }

  // 3. ISO JPEG nf===0, mismatched Lf, non-SOF truncation
  for (const badJpg of [
    [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x00, 0x01, 0x11, 0x00],
    [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0c, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, 0x00],
    [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]
  ]) {
    const b = Buffer.from(badJpg);
    assert.throws(() => ImageValidator.inspectImage(new DataView(b.buffer, b.byteOffset, b.byteLength), 0, b.byteLength), /Truncated JPEG/i);
  }

  // 4. buffers[].uri, node.matrix len 15, sparse arrays, and translucent alpha warning
  assert.throws(() => parseGLB(createGLB(makeDoc({ buffers: [{ byteLength: baseBin.length, uri: 'https://evil.example/a.bin' }] }), baseBin)), /External buffer URIs/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ nodes: [{ mesh: 0, matrix: new Array(15).fill(0) }] }), baseBin)), /Invalid non-finite matrix/i);
  const sparseBcf = [1, 1, 1, 1]; delete sparseBcf[1];
  assert.throws(() => {
    const parser = new (require('./gltf.js').GLTFParser)(makeDoc({
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
      materials: [{ pbrMetallicRoughness: { baseColorFactor: sparseBcf } }]
    }), new DataView(baseBin.buffer, baseBin.byteOffset, baseBin.byteLength));
    parser.flatten();
  }, /baseColorFactor/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1] } }]
  }), baseBin)), /baseColorFactor/i);
  const alphaRes = parseGLB(createGLB(makeDoc({
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 0.5] } }]
  }), baseBin));
  assert.ok(alphaRes.warnings.some(w => /Translucent\/masked/i.test(w)));
}

// Check 36 (PR #73 R20): Map MIME cross-check, signature mismatch/garbage reject, strict doc.images & header params, JPEG marker/truncation, material:'toString', non-finite NORMAL, flatten() guards
{
  const GLTFParser = require('./gltf.js').GLTFParser;
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const validPng = Buffer.alloc(24);
  validPng.writeUInt32BE(0x89504e47, 0); validPng.writeUInt32BE(0x0d0a1a0a, 4); validPng.writeUInt32BE(13, 8); validPng.writeUInt32BE(0x49484452, 12); validPng.writeUInt32BE(16, 16); validPng.writeUInt32BE(16, 20);
  const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
  const makeDoc = (extra) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    ...extra
  });
  const pngUri = `data:image/png;base64,${validPng.toString('base64')}`;
  const jpgUri = `data:image/jpeg;base64,${validJpg.toString('base64')}`;
  // seenRawUris cross-checks mimeType on cache hit
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ mimeType: 'image/png', uri: pngUri }, { mimeType: 'image/jpeg', uri: pngUri }] }), baseBin)), /does not match/i);
  // JPEG-in-PNG and garbage-in-PNG rejected
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: `data:image/png;base64,${validJpg.toString('base64')}` }] }), baseBin)), /does not match/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: `data:image/png;base64,${Buffer.from('not a png').toString('base64')}` }] }), baseBin)), /unrecognized embedded raster/i);
  // Non-object doc.images / entry, ;evil=param;, Unicode ws in header
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: 'nope' }), baseBin)), /Invalid glTF images/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [null] }), baseBin)), /Invalid glTF image entry/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: `data:image/png;evil=param;base64,${validPng.toString('base64')}` }] }), baseBin)), /unsupported MIME parameter/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: `data:image/png;\u00a0base64,${validPng.toString('base64')}` }] }), baseBin)), /Only embedded raster/i);
  // validatedRanges cache hit cross-checks mimeType
  const bvBin = Buffer.concat([baseBin, validPng]);
  assert.throws(() => parseGLB(createGLB(makeDoc({
    buffers: [{ byteLength: bvBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }, { buffer: 0, byteOffset: 44, byteLength: validPng.length }],
    images: [{ mimeType: 'image/png', bufferView: 2 }, { mimeType: 'image/jpeg', bufferView: 2 }]
  }), bvBin)), /does not match/i);
  // Valid charset=binary param passes
  assert.doesNotThrow(() => parseGLB(createGLB(makeDoc({ images: [{ uri: `data:image/jpeg;charset=binary;base64,${validJpg.toString('base64')}` }] }), baseBin)));
  // JPEG invalid non-0xFF marker and truncated marker length throw
  for (const [bArr, re] of [
    [[0xff, 0xd8, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], /Invalid JPEG marker/i],
    [[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x03, 0x00, 0xff, 0xc0, 0x00], /Truncated JPEG SOF/i],
    [[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x03, 0x00, 0xff, 0xe0, 0x00], /Truncated JPEG segment/i]
  ]) {
    const b = Buffer.from(bArr);
    assert.throws(() => ImageValidator.inspectImage(new DataView(b.buffer, b.byteOffset, b.byteLength), 0, b.byteLength), re);
  }
  // material: 'toString' prototype lookup rejected
  assert.throws(() => parseGLB(createGLB(makeDoc({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 'toString' }] }] }), baseBin)), /Invalid material index/i);
  // Non-finite NORMAL rejected
  const nBin = Buffer.alloc(44 + 36); baseBin.copy(nBin, 0);
  nBin.writeFloatLE(NaN, 44); nBin.writeFloatLE(1, 48); nBin.writeFloatLE(0, 52);
  assert.throws(() => parseGLB(createGLB(makeDoc({
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 2 }, indices: 1 }] }],
    buffers: [{ byteLength: nBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }, { buffer: 0, byteOffset: 44, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }, { bufferView: 2, componentType: 5126, count: 3, type: 'VEC3' }]
  }), nBin)), /Invalid normals/i);
  // Direct GLTFParser.flatten() checks extensionsRequired and invalid doc.scene
  assert.throws(() => new GLTFParser(makeDoc({ extensionsRequired: ['KHR_draco_mesh_compression'] }), new DataView(baseBin.buffer, baseBin.byteOffset, baseBin.byteLength)).flatten(), /Unsupported required extension/i);
  assert.throws(() => new GLTFParser(makeDoc({ scene: 9 }), new DataView(baseBin.buffer, baseBin.byteOffset, baseBin.byteLength)).flatten(), /Invalid glTF scene index/i);
}

// Check 37 (PR #73 R21): SOF-less JPEG -> null, doc.buffers strict, node.mesh strict, no scenes[0] fallback, plain-object materials/pbr/extensions, zero-ReDoS 50k-space URI, dup charset=, dual bv+uri mismatch
{
  const GLTFParser = require('./gltf.js').GLTFParser;
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const validPng = Buffer.alloc(24);
  validPng.writeUInt32BE(0x89504e47, 0); validPng.writeUInt32BE(0x0d0a1a0a, 4); validPng.writeUInt32BE(13, 8); validPng.writeUInt32BE(0x49484452, 12); validPng.writeUInt32BE(16, 16); validPng.writeUInt32BE(16, 20);
  const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
  const makeDoc = (extra) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    ...extra
  });
  // 1. SOF-less JPEG returns null
  const sofLess = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]);
  assert.strictEqual(ImageValidator.inspectImage(new DataView(sofLess.buffer, sofLess.byteOffset, sofLess.byteLength), 0, sofLess.byteLength), null);
  // 2. 50k-space data URI rejects in < 50ms (zero ReDoS)
  const t50k = performance.now();
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: 'data:image/png;base64' + ' '.repeat(50000) + '!' }] }), baseBin)), /header exceeds|missing comma/i);
  assert.ok(performance.now() - t50k < 50, 'R21: 50k-space data URI must finish in < 50ms');
  // 3. Leading/trailing C0/CRLF/NBSP/BOM on header rejected even for valid image
  const pngUri = `data:image/png;base64,${validPng.toString('base64')}`;
  for (const pre of ['\r\n', '\t', '\x00', '\u00a0', '\ufeff']) {
    assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: pre + pngUri }] }), baseBin)), /Only embedded raster/i);
  }
  // 4. Duplicate charset= rejected
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: `data:image/png;charset=utf-8;charset=binary;base64,${validPng.toString('base64')}` }] }), baseBin)), /duplicate charset/i);
  // 5. Dual bufferView + uri signature mismatch rejected
  const dualBin = Buffer.concat([baseBin, validPng]);
  assert.throws(() => parseGLB(createGLB(makeDoc({
    buffers: [{ byteLength: dualBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }, { buffer: 0, byteOffset: 44, byteLength: validPng.length }],
    images: [{ bufferView: 2, uri: `data:image/jpeg;base64,${validJpg.toString('base64')}` }]
  }), dualBin)), /bufferView and data URI signatures do not match/i);
  // 6. buffers:[[]], node.mesh:'toString', scenes:[valid,null] scene:1, materials:[[]], unsupported mat.extensions
  assert.throws(() => parseGLB(createGLB(makeDoc({ buffers: [[]] }), baseBin)), /plain object/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ nodes: [{ mesh: 'toString' }] }), baseBin)), /Invalid mesh index/i);
  assert.throws(() => new GLTFParser(makeDoc({ scenes: [{ nodes: [0] }, null], scene: 1 }), new DataView(baseBin.buffer, baseBin.byteOffset, baseBin.byteLength)).flatten(), /No scene defined/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [[]] }), baseBin)), /Invalid material entry/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{ extensions: { KHR_materials_transmission: {} } }] }), baseBin)), /Unsupported material extension/i);
}

// Check 38 (PR #73 R22): empty images:[{}], prim.material:null, KHR_materials_unlit:null, prim.extensions/targets, normalized float, sparse accessor, bad node index, 256-byte data: header cap
{
  const GLTFParser = require('./gltf.js').GLTFParser;
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const makeDoc = (extra) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    ...extra
  });
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{}] }), baseBin)), /missing bufferView or uri/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: null }] }] }), baseBin)), /Invalid material index/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{ extensions: { KHR_materials_unlit: null } }] }), baseBin)), /Invalid material extension object/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, extensions: { KHR_draco_mesh_compression: {} } }] }] }), baseBin)), /Unsupported primitive extension/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, targets: [{}] }] }] }), baseBin)), /Morph targets/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', normalized: true }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }] }), baseBin)), /Normalized accessor/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', sparse: {} }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }] }), baseBin)), /Sparse accessors/i);
  assert.throws(() => new GLTFParser(makeDoc({ scenes: [{ nodes: [99] }] }), new DataView(baseBin.buffer, baseBin.byteOffset, baseBin.byteLength)).flatten(), /Invalid node index/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ images: [{ uri: 'data:image/png;' + ' '.repeat(260) + 'base64,AAAA' }] }), baseBin)), /header exceeds 256/i);
  assert.throws(() => parseGLB(createGLB(makeDoc({ nodes: [{ mesh: null }] }), baseBin)), /Invalid mesh index/i);
}

// Check 39 (PR #73 R23): non-boolean normalized flag rejected
{
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const doc = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', normalized: 'yes' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }]
  };
  assert.throws(() => parseGLB(createGLB(doc, baseBin)), /normalized flag/i);
}

// Check 40 (PR #73 R24): null prim.mode, byteOffset, byteStride, and scene rejected
{
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const mk = (extra) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    ...extra
  });
  assert.throws(() => parseGLB(createGLB(mk({ scene: null }), baseBin)), /scene/i);
  assert.throws(() => parseGLB(createGLB(mk({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: null }] }] }), baseBin)), /primitive mode/i);
  assert.throws(() => parseGLB(createGLB(mk({ bufferViews: [{ buffer: 0, byteOffset: null, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }] }), baseBin)), /byteOffset/i);
  assert.throws(() => parseGLB(createGLB(mk({ bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36, byteStride: null }, { buffer: 0, byteOffset: 36, byteLength: 6 }] }), baseBin)), /stride/i);
  assert.throws(() => parseGLB(createGLB(mk({ accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', byteOffset: null }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }] }), baseBin)), /byteOffset/i);
}

// Check 41 (PR #73 R25): explicit null material factors fail closed
{
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const mk = (mat) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [mat],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }]
  });
  assert.throws(() => parseGLB(createGLB(mk({ pbrMetallicRoughness: { metallicFactor: null } }), baseBin)), /metallicFactor/i);
  assert.throws(() => parseGLB(createGLB(mk({ pbrMetallicRoughness: { roughnessFactor: null } }), baseBin)), /roughnessFactor/i);
  assert.throws(() => parseGLB(createGLB(mk({ pbrMetallicRoughness: { baseColorFactor: [1, null, 1, 1] } }), baseBin)), /baseColorFactor/i);
  assert.throws(() => parseGLB(createGLB(mk({ emissiveFactor: [0, null, 0] }), baseBin)), /emissiveFactor/i);
}

// Check 42 (PR #73 R26): non-number material factors rejected; out-of-range finite numbers clamped
{
  const baseBin = Buffer.alloc(44);
  [0,0,0, 1,0,0, 0,1,0].forEach((v, i) => baseBin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => baseBin.writeUInt16LE(v, 36 + i * 2));
  const mk = (mat) => ({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [mat],
    buffers: [{ byteLength: baseBin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }]
  });
  for (const bad of ['bad', true, {}]) {
    assert.throws(() => parseGLB(createGLB(mk({ pbrMetallicRoughness: { metallicFactor: bad } }), baseBin)), /metallicFactor/i);
    assert.throws(() => parseGLB(createGLB(mk({ pbrMetallicRoughness: { roughnessFactor: bad } }), baseBin)), /roughnessFactor/i);
    assert.throws(() => parseGLB(createGLB(mk({ pbrMetallicRoughness: { baseColorFactor: [bad, 0, 0, 1] } }), baseBin)), /baseColorFactor/i);
    assert.throws(() => parseGLB(createGLB(mk({ emissiveFactor: [bad, 0, 0] }), baseBin)), /emissiveFactor/i);
  }
  const ok = parseGLB(createGLB(mk({ pbrMetallicRoughness: { baseColorFactor: [-1, 0.5, 2, 1], metallicFactor: 2, roughnessFactor: -1 }, emissiveFactor: [-1, 0.5, 2] }), baseBin));
  assert.deepEqual(ok.submeshes[0].material.baseColorFactor, [0, 0.5, 1, 1]);
  assert.equal(ok.submeshes[0].material.metalness, 1);
  assert.equal(ok.submeshes[0].material.roughness, 0.08);
  assert.ok(ok.warnings.some(w => /roughnessFactor.*0\.08/i.test(w)), 'clamped roughnessFactor must emit a diagnostic warning');
  const okHi = parseGLB(createGLB(mk({ pbrMetallicRoughness: { roughnessFactor: 2 } }), baseBin));
  assert.equal(okHi.submeshes[0].material.roughness, 1);
  assert.ok(okHi.warnings.some(w => /roughnessFactor.*maximum 1/i.test(w)), 'clamped roughnessFactor > 1 must emit a diagnostic warning');
}

console.log('Passed all 42 Dimension glTF 2.0 falsification checks cleanly.');

