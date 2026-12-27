'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const DimensionCore = require('./core.js');
const {
  PixelDiffEngine,
  ProceduralRendererAdapter,
  ThreeRendererAdapter,
  createRendererAdapter
} = require('./renderer.js');

console.log('--- Dimension Renderer & Headless Pixel Diffing Falsification Suite ---');

let passCount = 0;
function test(name, fn) {
  try {
    fn();
    passCount++;
  } catch (err) {
    console.error(`FAILED: ${name}`);
    throw err;
  }
}

// -------------------------------------------------------------
// 1. PixelDiffEngine Input Validation & Security Falsification
// -------------------------------------------------------------

test('PixelDiffEngine: rejects null or non-typed array buffers', () => {
  assert.throws(() => PixelDiffEngine.comparePixels(null, new Uint8Array(16), 2, 2), /Invalid buffer/);
  assert.throws(() => PixelDiffEngine.comparePixels(new Uint8Array(16), 'not-a-buffer', 2, 2), /Invalid buffer/);
  assert.throws(() => PixelDiffEngine.comparePixels([1, 2, 3], new Uint8Array(16), 2, 2), /Invalid buffer/);
});

test('PixelDiffEngine: rejects mismatched buffer lengths', () => {
  const b1 = new Uint8Array(16); // 2x2 RGBA
  const b2 = new Uint8Array(32); // 4x2 RGBA
  assert.throws(() => PixelDiffEngine.comparePixels(b1, b2, 2, 2), /Buffer length mismatch/);
});

test('PixelDiffEngine: rejects invalid dimensions (zero, negative, non-integer, NaN)', () => {
  const b = new Uint8Array(16);
  assert.throws(() => PixelDiffEngine.comparePixels(b, b, 0, 2), /Invalid dimensions/);
  assert.throws(() => PixelDiffEngine.comparePixels(b, b, 2, -1), /Invalid dimensions/);
  assert.throws(() => PixelDiffEngine.comparePixels(b, b, 2.5, 2), /Invalid dimensions/);
  assert.throws(() => PixelDiffEngine.comparePixels(b, b, NaN, 2), /Invalid dimensions/);
  assert.throws(() => PixelDiffEngine.comparePixels(b, b, Infinity, 2), /Invalid dimensions/);
  assert.throws(() => PixelDiffEngine.comparePixels(b, b, 10, 10), /does not match dimensions/);
});

test('PixelDiffEngine: identical buffers yield perfect metrics', () => {
  const width = 4;
  const height = 4;
  const size = width * height * 4;
  const b1 = new Uint8Array(size);
  const b2 = new Uint8Array(size);

  for (let i = 0; i < size; i += 4) {
    b1[i] = b2[i] = (i * 17) % 256;         // R
    b1[i + 1] = b2[i + 1] = (i * 31) % 256; // G
    b1[i + 2] = b2[i + 2] = (i * 73) % 256; // B
    b1[i + 3] = b2[i + 3] = 255;             // A
  }

  const result = PixelDiffEngine.comparePixels(b1, b2, width, height);
  assert.equal(result.match, true);
  assert.equal(result.differingPixels, 0);
  assert.equal(result.maxChannelDiff, 0);
  assert.equal(result.rmse, 0);
  assert.equal(result.psnr, Infinity);
  assert.equal(result.foregroundIoU, 1.0);
  assert.ok(Math.abs(result.histogramCorrelation - 1.0) < 1e-6, `correlation ${result.histogramCorrelation} near 1.0`);
});

test('PixelDiffEngine: computes exact analytical RMSE and PSNR for controlled delta', () => {
  const width = 2;
  const height = 2;
  const size = width * height * 4;
  const b1 = new Uint8Array(size);
  const b2 = new Uint8Array(size);

  // Set constant difference of delta=10 on all RGB channels
  const delta = 10;
  for (let i = 0; i < size; i += 4) {
    b1[i] = 50;
    b1[i + 1] = 100;
    b1[i + 2] = 150;
    b1[i + 3] = 255;

    b2[i] = 50 + delta;
    b2[i + 1] = 100 + delta;
    b2[i + 2] = 150 + delta;
    b2[i + 3] = 255;
  }

  const result = PixelDiffEngine.comparePixels(b1, b2, width, height, { threshold: 5 });
  assert.equal(result.match, false);
  assert.equal(result.differingPixels, 4);
  assert.equal(result.maxChannelDiff, delta);
  assert.ok(Math.abs(result.rmse - delta) < 1e-5, `rmse ${result.rmse} should equal delta ${delta}`);

  const expectedPsnr = 20 * Math.log10(255 / delta);
  assert.ok(Math.abs(result.psnr - expectedPsnr) < 1e-4, `psnr ${result.psnr} should match ${expectedPsnr}`);
});

test('PixelDiffEngine: computes silhouette bounding boxes and Intersection-over-Union (IoU)', () => {
  const width = 10;
  const height = 10;
  const bg = [16, 16, 29]; // #10101d
  const b1 = new Uint8Array(width * height * 4);
  const b2 = new Uint8Array(width * height * 4);

  // Fill background
  for (let i = 0; i < width * height; i++) {
    b1[i * 4] = b2[i * 4] = bg[0];
    b1[i * 4 + 1] = b2[i * 4 + 1] = bg[1];
    b1[i * 4 + 2] = b2[i * 4 + 2] = bg[2];
    b1[i * 4 + 3] = b2[i * 4 + 3] = 255;
  }

  // Draw 4x4 square in b1 at (2, 2)
  for (let y = 2; y < 6; y++) {
    for (let x = 2; x < 6; x++) {
      const idx = (y * width + x) * 4;
      b1[idx] = 200; b1[idx + 1] = 200; b1[idx + 2] = 200;
    }
  }

  // Draw 4x4 square in b2 at (3, 2): 1 pixel shift in X
  // Overlap is 3x4 = 12 pixels; Union is 16 + 16 - 12 = 20 pixels -> IoU = 12/20 = 0.6
  for (let y = 2; y < 6; y++) {
    for (let x = 3; x < 7; x++) {
      const idx = (y * width + x) * 4;
      b2[idx] = 200; b2[idx + 1] = 200; b2[idx + 2] = 200;
    }
  }

  const result = PixelDiffEngine.comparePixels(b1, b2, width, height, { background: '#10101d' });
  assert.ok(Math.abs(result.foregroundIoU - (12 / 20)) < 1e-4, `IoU ${result.foregroundIoU} should equal 0.6`);
  assert.deepEqual(result.bboxA, { minX: 2, maxX: 5, minY: 2, maxY: 5, width: 4, height: 4 });
  assert.deepEqual(result.bboxB, { minX: 3, maxX: 6, minY: 2, maxY: 5, width: 4, height: 4 });
});

// -------------------------------------------------------------
// 2. Mock WebGL Canvas & Context for Node Execution
// -------------------------------------------------------------

function createMockWebGLCanvas(width = 300, height = 150) {
  let contextLost = false;
  let activeProgram = null;
  const buffers = new Set();
  const shaders = new Set();
  const programs = new Set();
  const uniformValues = new Map();
  let boundArrayBuffer = null;
  let boundElementArrayBuffer = null;
  const framebuffer = new Uint8Array(width * height * 4);

  const gl = {
    VERTEX_SHADER: 35633,
    FRAGMENT_SHADER: 35632,
    COMPILE_STATUS: 35713,
    LINK_STATUS: 35714,
    STATIC_DRAW: 35044,
    ARRAY_BUFFER: 34962,
    ELEMENT_ARRAY_BUFFER: 34963,
    DEPTH_TEST: 2929,
    FLOAT: 5126,
    UNSIGNED_SHORT: 5123,
    TRIANGLES: 4,
    COLOR_BUFFER_BIT: 16384,
    DEPTH_BUFFER_BIT: 256,
    RGBA: 6408,
    UNSIGNED_BYTE: 5121,

    isContextLost: () => contextLost,
    loseContext: () => { contextLost = true; },
    restoreContext: () => { contextLost = false; },

    createShader: (type) => { const s = { type, id: shaders.size + 1 }; shaders.add(s); return s; },
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader: (s) => shaders.delete(s),

    createProgram: () => { const p = { id: programs.size + 1 }; programs.add(p); return p; },
    attachShader: () => {},
    detachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    useProgram: (p) => { activeProgram = p; },
    deleteProgram: (p) => programs.delete(p),

    getUniformLocation: (p, name) => ({ name, progId: p?.id }),
    getAttribLocation: (p, name) => 0,
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    enable: () => {},
    disable: () => {},

    uniform1f: (loc, v) => uniformValues.set(loc?.name, v),
    uniform3fv: (loc, v) => uniformValues.set(loc?.name, Array.from(v)),

    createBuffer: () => { const b = { id: buffers.size + 1, data: null }; buffers.add(b); return b; },
    bindBuffer: (target, b) => {
      if (target === gl.ARRAY_BUFFER) boundArrayBuffer = b;
      else if (target === gl.ELEMENT_ARRAY_BUFFER) boundElementArrayBuffer = b;
    },
    bufferData: (target, data) => {
      if (target === gl.ARRAY_BUFFER && boundArrayBuffer) boundArrayBuffer.data = data;
      else if (target === gl.ELEMENT_ARRAY_BUFFER && boundElementArrayBuffer) boundElementArrayBuffer.data = data;
    },
    deleteBuffer: (b) => {
      buffers.delete(b);
      if (boundArrayBuffer === b) boundArrayBuffer = null;
      if (boundElementArrayBuffer === b) boundElementArrayBuffer = null;
    },

    viewport: () => {},
    clearColor: (r, g, b, a) => {
      for (let i = 0; i < framebuffer.length; i += 4) {
        framebuffer[i] = Math.round(r * 255);
        framebuffer[i + 1] = Math.round(g * 255);
        framebuffer[i + 2] = Math.round(b * 255);
        framebuffer[i + 3] = Math.round(a * 255);
      }
    },
    clear: () => {},
    drawElements: (mode, count, type, offset) => {},

    readPixels: (x, y, w, h, format, type, target) => {
      target.set(framebuffer.subarray(0, w * h * 4));
    },

    // Test introspections
    _getBufferCount: () => buffers.size,
    _getProgramCount: () => programs.size,
    _getUniforms: () => uniformValues
  };

  const canvas = {
    width,
    height,
    style: {},
    getBoundingClientRect: () => ({ width: canvas.width, height: canvas.height, top: 0, left: 0 }),
    getContext: (type) => {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return gl;
      return null;
    }
  };

  return { canvas, gl };
}

// -------------------------------------------------------------
// 3. ProceduralRendererAdapter Lifecycle, Rendering & Disposal
// -------------------------------------------------------------

test('ProceduralRendererAdapter: rejects invalid canvas or unsupported WebGL', () => {
  assert.throws(() => new ProceduralRendererAdapter(null), /Valid HTMLCanvasElement or mock canvas is required/);
  const badCanvas = { getContext: () => null, getBoundingClientRect: () => ({ width: 100, height: 100 }) };
  assert.throws(() => new ProceduralRendererAdapter(badCanvas), /WebGL is unavailable/);
});

test('ProceduralRendererAdapter: initializes, reports capabilities, and compiles initial buffers', () => {
  const { canvas, gl } = createMockWebGLCanvas(400, 300);
  const adapter = new ProceduralRendererAdapter(canvas);

  const caps = adapter.getCapabilities();
  assert.equal(caps.backend, 'procedural');
  assert.equal(caps.webgl2, false);
  assert.ok(caps.shapes.includes('cube') && caps.shapes.includes('sphere') && caps.shapes.includes('torus'));
  assert.equal(adapter.isDisposed(), false);

  // Initial buffer count: 2 buffers per standard shape (vb + ib) = 6 buffers
  assert.equal(gl._getBufferCount(), 6);
});

test('ProceduralRendererAdapter: renders canonical scene and tracks statistics', () => {
  const { canvas } = createMockWebGLCanvas(400, 300);
  const adapter = new ProceduralRendererAdapter(canvas);
  const scene = DimensionCore.defaults();

  adapter.render(scene, 0.5);

  const stats = adapter.getStats();
  assert.equal(stats.backend, 'procedural');
  assert.equal(stats.drawCalls, 2); // 2 objects in default scene
  assert.ok(stats.triangles > 0, 'triangles must be > 0');
  assert.ok(stats.vramEstimateBytes > 0, 'VRAM estimate must be > 0');

  const pixels = adapter.readPixels();
  assert.ok(pixels instanceof Uint8Array);
  assert.equal(pixels.length, 400 * 300 * 4);
});

test('ProceduralRendererAdapter: cleans up all GPU resources on dispose', () => {
  const { canvas, gl } = createMockWebGLCanvas(400, 300);
  const adapter = new ProceduralRendererAdapter(canvas);
  const scene = DimensionCore.defaults();

  adapter.render(scene, 0.25);
  assert.ok(gl._getBufferCount() >= 6);

  adapter.dispose();
  assert.equal(adapter.isDisposed(), true);
  assert.equal(gl._getBufferCount(), 0, 'All buffers must be deleted upon dispose');
  assert.equal(gl._getProgramCount(), 0, 'Shader program must be deleted upon dispose');

  // Subsequent render after dispose should throw or no-op safely
  assert.throws(() => adapter.render(scene, 0.5), /Renderer has been disposed/);
});

test('ProceduralRendererAdapter: memory leak test over 25 controlled render cycles', () => {
  const { canvas, gl } = createMockWebGLCanvas(400, 300);
  const adapter = new ProceduralRendererAdapter(canvas);
  const scene = DimensionCore.defaults();

  const initialBuffers = gl._getBufferCount();

  // Run 25 render cycles across timeline
  for (let cycle = 0; cycle < 25; cycle++) {
    adapter.render(scene, cycle / 25);
  }

  // Buffer count should remain strictly constant (no duplicate buffer allocations per cycle)
  assert.equal(gl._getBufferCount(), initialBuffers, 'Buffer count must not grow over repeated cycles');

  adapter.dispose();
  assert.equal(gl._getBufferCount(), 0);
});

test('SCI-R5-002 falsification: ProceduralRendererAdapter includes newly uploaded imported mesh bytes in vramEstimateBytes on Frame 1', () => {
  const { canvas } = createMockWebGLCanvas(400, 300);
  const adapter = new ProceduralRendererAdapter(canvas);

  const baseScene = DimensionCore.defaults();
  adapter.render(baseScene, 0);
  const baseVram = adapter.getStats().vramEstimateBytes;

  const vertices = new Float32Array(24); // 4 vertices * 6 floats (pos+normal) = 96 bytes
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]); // 6 indices * 2 bytes = 12 bytes
  const expectedImportedBytes = vertices.byteLength + indices.byteLength;

  const importedScene = DimensionCore.defaults();
  importedScene.objects.push({
    id: 'imported_mesh_r5',
    shape: 'imported',
    mesh: { vertices, indices },
    color: '#ffffff',
    scale: [1, 1, 1],
    from: [0, 0, 0, 0, 0, 0],
    to: [0, 0, 0, 0, 0, 0],
    keys: []
  });

  // Frame 1 with newly added imported mesh must immediately report full VRAM
  adapter.render(importedScene, 0);
  const frame1Vram = adapter.getStats().vramEstimateBytes;

  // Frame 2 for parity comparison
  adapter.render(importedScene, 0);
  const frame2Vram = adapter.getStats().vramEstimateBytes;

  assert.equal(
    frame1Vram,
    baseVram + expectedImportedBytes,
    `Frame 1 vramEstimateBytes (${frame1Vram}) must immediately include imported mesh bytes (${baseVram} + ${expectedImportedBytes})`
  );
  assert.equal(frame1Vram, frame2Vram, 'Frame 1 and Frame 2 vramEstimateBytes must match');

  adapter.dispose();
});

test('SCI-0604 falsification: vertex shaders in renderer.js and core.js preserve sign for negative uScale and match Matrix4.computeNormalMatrix', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { Matrix4 } = require('./gltf.js');
  for (const rel of ['renderer.js', 'core.js']) {
    const src = fs.readFileSync(path.join(__dirname, rel), 'utf8');
    assert.equal(
      src.includes('max(uScale,vec3(.001))'),
      false,
      `dimension/${rel} must not use sign-destroying max(uScale,vec3(.001)) for normal transform`
    );
    assert.ok(
      src.includes('abs(uScale)'),
      `dimension/${rel} must use sign-preserving abs(uScale) clamping for normal transform`
    );
  }

  // Numerical parity verification at uScale = [-2, 3, 0.5], aNormal = [0.70710678, 0.70710678, 0]
  const uScale = [-2, 3, 0.5];
  const aNormal = [0.70710678, 0.70710678, 0];
  const safeScale = uScale.map(s => (s >= 0 ? 1 : -1) * Math.max(Math.abs(s), 0.001));
  const shaderRaw = aNormal.map((n, i) => n / safeScale[i]);
  const shaderLen = Math.hypot(...shaderRaw);
  const shaderUnit = shaderRaw.map(v => v / shaderLen);

  // Reference from Matrix4.computeNormalMatrix(S) where M = diag(-2, 3, 0.5, 1)
  const scaleMat = new Float32Array([
    uScale[0], 0, 0, 0,
    0, uScale[1], 0, 0,
    0, 0, uScale[2], 0,
    0, 0, 0, 1
  ]);
  const nMat = Matrix4.computeNormalMatrix(scaleMat);
  const refRaw = [
    nMat[0] * aNormal[0] + nMat[3] * aNormal[1] + nMat[6] * aNormal[2],
    nMat[1] * aNormal[0] + nMat[4] * aNormal[1] + nMat[7] * aNormal[2],
    nMat[2] * aNormal[0] + nMat[5] * aNormal[1] + nMat[8] * aNormal[2]
  ];
  const refLen = Math.hypot(...refRaw);
  const refUnit = refRaw.map(v => v / refLen);

  for (let i = 0; i < 3; i++) {
    assert.ok(
      Math.abs(shaderUnit[i] - refUnit[i]) < 1e-5,
      `Normal component ${i} mismatch: shader=${shaderUnit[i]} vs Matrix4.computeNormalMatrix=${refUnit[i]}`
    );
  }
});

// -------------------------------------------------------------
// 4. ThreeRendererAdapter Scene Graph, Mapping & Parity
// -------------------------------------------------------------

function createMockThreeInstance() {
  const disposed = {
    geometries: 0,
    materials: 0,
    renderers: 0
  };

  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    normalize() {
      const l = Math.hypot(this.x, this.y, this.z) || 1;
      this.x /= l; this.y /= l; this.z /= l;
      return this;
    }
    multiplyScalar(s) {
      this.x *= s; this.y *= s; this.z *= s;
      return this;
    }
  }

  class Euler {
    constructor(x = 0, y = 0, z = 0, order = 'XYZ') { this.x = x; this.y = y; this.z = z; this.order = order; }
    set(x, y, z, order = 'XYZ') { this.x = x; this.y = y; this.z = z; this.order = order; return this; }
  }

  class Color {
    constructor(hex) { this.hex = 0; if (hex !== undefined) this.set(hex); }
    set(v) { this.hex = typeof v === 'string' ? parseInt(v.replace('#', ''), 16) : v; return this; }
    setHex(hex) { this.hex = hex; return this; }
  }

  class Object3D {
    constructor() {
      this.position = new Vector3();
      this.rotation = new Euler();
      this.scale = new Vector3(1, 1, 1);
      this.children = [];
      this.parent = null;
    }
    add(obj) { obj.parent = this; this.children.push(obj); return this; }
    remove(obj) {
      const idx = this.children.indexOf(obj);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        obj.parent = null;
      }
      return this;
    }
  }

  class Scene extends Object3D {
    constructor() { super(); this.background = null; }
  }

  class PerspectiveCamera extends Object3D {
    constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
      super();
      this.fov = fov;
      this.aspect = aspect;
      this.near = near;
      this.far = far;
      this.target = new Vector3();
    }
    updateProjectionMatrix() {}
    lookAt(x, y, z) {
      if (typeof x === 'object') this.target.copy(x);
      else this.target.set(x, y, z);
    }
  }

  class DirectionalLight extends Object3D {
    constructor(color, intensity = 1) {
      super();
      this.color = new Color(color);
      this.intensity = intensity;
    }
  }

  class AmbientLight extends Object3D {
    constructor(color, intensity = 1) {
      super();
      this.color = new Color(color);
      this.intensity = intensity;
    }
  }

  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
      this.count = array ? Math.floor(array.length / itemSize) : 0;
    }
    getX(i) { return this.array[i * this.itemSize]; }
    getY(i) { return this.array[i * this.itemSize + 1]; }
    getZ(i) { return this.array[i * this.itemSize + 2]; }
  }

  class BufferGeometry {
    constructor() {
      this.attributes = {};
      this.index = null;
    }
    setAttribute(name, attr) { this.attributes[name] = attr; return this; }
    getAttribute(name) { return this.attributes[name]; }
    setIndex(attr) { this.index = attr; return this; }
    dispose() { disposed.geometries++; }
  }

  class MeshStandardMaterial {
    constructor(params = {}) {
      this.color = new Color(params.color || 0xffffff);
      this.roughness = params.roughness ?? 0.5;
      this.metalness = params.metalness ?? 0.5;
      this.emissive = new Color(params.emissive || 0x000000);
      this.emissiveIntensity = params.emissiveIntensity ?? 1.0;
    }
    dispose() { disposed.materials++; }
  }

  class Mesh extends Object3D {
    constructor(geometry, material) {
      super();
      this.geometry = geometry;
      this.material = material;
    }
  }

  class WebGLRenderer {
    constructor(opts = {}) {
      this.domElement = opts.canvas || { width: 300, height: 150 };
      this.opts = opts;
      this.clearColor = null;
      this.clearAlpha = 1;
    }
    setSize(w, h, updateStyle = true) {
      this.domElement.width = w;
      this.domElement.height = h;
    }
    setPixelRatio() {}
    setClearColor(color, alpha = 1) {
      this.clearColor = color;
      this.clearAlpha = alpha;
    }
    render(scene, camera) {
      this.lastRendered = { scene, camera };
    }
    dispose() { disposed.renderers++; }
  }

  return {
    THREE: {
      Vector3,
      Euler,
      Color,
      Object3D,
      Scene,
      PerspectiveCamera,
      DirectionalLight,
      AmbientLight,
      BufferAttribute,
      BufferGeometry,
      MeshStandardMaterial,
      Mesh,
      WebGLRenderer
    },
    disposed
  };
}

test('ThreeRendererAdapter: initializes with injected Three instance', () => {
  const { THREE } = createMockThreeInstance();
  const { canvas } = createMockWebGLCanvas(400, 300);

  const adapter = new ThreeRendererAdapter(canvas, { three: THREE });
  assert.equal(adapter.getCapabilities().backend, 'three');
  assert.equal(adapter.isDisposed(), false);
});

test('ThreeRendererAdapter: translates Dimension camera and lighting parameters accurately', () => {
  const { THREE } = createMockThreeInstance();
  const { canvas } = createMockWebGLCanvas(800, 600);

  const adapter = new ThreeRendererAdapter(canvas, { three: THREE });
  const scene = DimensionCore.defaults();

  adapter.render(scene, 0);

  const camera = adapter.getCamera();
  // Check FOV matches focal length 2.1: 2 * atan(1 / 2.1) * 180 / PI ~ 50.91 degrees
  assert.ok(Math.abs(camera.fov - 50.912) < 0.1, `camera fov ${camera.fov} matches ~50.91`);
  assert.equal(camera.aspect, 800 / 600);

  // Check camera orbit position matches yaw, pitch, distance
  const { yaw, pitch, distance } = scene.camera;
  const expectedX = Math.sin(yaw) * Math.cos(pitch) * distance;
  const expectedY = -Math.sin(pitch) * distance;
  const expectedZ = Math.cos(yaw) * Math.cos(pitch) * distance;

  assert.ok(Math.abs(camera.position.x - expectedX) < 1e-4, 'orbit camera X');
  assert.ok(Math.abs(camera.position.y - expectedY) < 1e-4, 'orbit camera Y');
  assert.ok(Math.abs(camera.position.z - expectedZ) < 1e-4, 'orbit camera Z');

  assert.ok(adapter.scene.children.includes(adapter.keyLight), 'keyLight must be added to scene');
  assert.ok(adapter.scene.children.includes(adapter.fillLight), 'fillLight must be added to scene');
  assert.ok(adapter.scene.children.includes(adapter.ambientLight), 'ambientLight must be added to scene');
});

test('ThreeRendererAdapter: maps materials and clamp roughness >= 0.08', () => {
  const { THREE } = createMockThreeInstance();
  const { canvas } = createMockWebGLCanvas(400, 300);

  const adapter = new ThreeRendererAdapter(canvas, { three: THREE });
  const scene = DimensionCore.defaults();
  // Modify material roughness to 0 to test clamping
  scene.objects[0].roughness = 0.0;
  scene.objects[0].metalness = 0.85;

  adapter.render(scene, 0.5);

  const meshes = adapter.getMeshes();
  assert.equal(meshes.length, 2);

  const mat0 = meshes[0].material;
  assert.ok(mat0.roughness >= 0.08, `roughness ${mat0.roughness} must be clamped to >= 0.08`);
  assert.equal(mat0.metalness, 0.85);
});

test('ThreeRendererAdapter: disposes all geometries, materials and renderers cleanly', () => {
  const { THREE, disposed } = createMockThreeInstance();
  const { canvas } = createMockWebGLCanvas(400, 300);

  const adapter = new ThreeRendererAdapter(canvas, { three: THREE });
  const scene = DimensionCore.defaults();

  adapter.render(scene, 0.5);
  assert.equal(adapter.isDisposed(), false);

  adapter.dispose();
  assert.equal(adapter.isDisposed(), true);
  assert.ok(disposed.geometries >= 2, `disposed geometries: ${disposed.geometries}`);
  assert.ok(disposed.materials >= 2, `disposed materials: ${disposed.materials}`);
  assert.equal(disposed.renderers, 1, 'renderer disposed');
});

test('FALSIFICATION: ThreeRendererAdapter evicts and disposes imported geometries when removed from scene over 25 cycles', () => {
  const { THREE, disposed } = createMockThreeInstance();
  const { canvas } = createMockWebGLCanvas(400, 300);

  const adapter = new ThreeRendererAdapter(canvas, { three: THREE });

  for (let cycle = 0; cycle < 25; cycle++) {
    const dummyMesh = {
      vertices: [0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0],
      indices: [0, 1, 2]
    };
    const sceneWithImport = {
      schema: 1, duration: 6, mode: 'time', background: '#10101d',
      camera: { yaw: 0, pitch: 0, distance: 8 },
      objects: [{ id: `imp_${cycle}`, shape: 'imported', mesh: dummyMesh, color: '#ff0000', scale: 1, from: [0,0,0,0,0,0], to: [0,0,0,0,0,0], easing: 'smooth' }]
    };
    adapter.render(sceneWithImport, 0);

    const emptyScene = {
      schema: 1, duration: 6, mode: 'time', background: '#10101d',
      camera: { yaw: 0, pitch: 0, distance: 8 },
      objects: []
    };
    adapter.render(emptyScene, 0);
  }

  assert.equal(adapter.importedGeometries.size, 0, 'No imported geometries must be retained after removal');
  assert.equal(disposed.geometries, 25, 'All 25 transient imported geometries must be explicitly disposed');
});

test('FALSIFICATION: ThreeRendererAdapter decodes interleaved [x,y,z,nx,ny,nz] records into separate position and normal attributes', () => {
  const { THREE } = createMockThreeInstance();
  const { canvas } = createMockWebGLCanvas(400, 300);
  const adapter = new ThreeRendererAdapter(canvas, { three: THREE });

  const cubeGeom = adapter.geometries.get('cube');
  assert.ok(cubeGeom, 'Cube geometry must be cached in adapter');

  const posAttr = cubeGeom.getAttribute('position');
  const normAttr = cubeGeom.getAttribute('normal');

  assert.ok(posAttr, 'Position attribute must exist');
  assert.ok(normAttr, 'Normal attribute must exist');
  assert.equal(posAttr.itemSize, 3, 'Position attribute must have itemSize 3');
  assert.equal(normAttr.itemSize, 3, 'Normal attribute must have itemSize 3');

  // Cube has 6 faces * 4 vertices = 24 vertices total (NOT 48!)
  assert.equal(posAttr.count, 24, 'Cube geometry must decode exactly 24 position vertices, not 48');
  assert.equal(normAttr.count, 24, 'Cube geometry must decode exactly 24 normal vectors, not 48');

  // Check that positions are true vertex coordinates, not normals
  const p1 = [posAttr.getX(1), posAttr.getY(1), posAttr.getZ(1)];
  const n0 = [normAttr.getX(0), normAttr.getY(0), normAttr.getZ(0)];

  // For the first face (face normal [1,0,0]):
  // First vertex is [1, -1, -1] and second is [1, 1, -1]
  assert.deepEqual(p1, [1, 1, -1], 'Second vertex position must be [1, 1, -1], not normal [1, 0, 0]');
  assert.deepEqual(n0, [1, 0, 0], 'First vertex normal must match face normal [1, 0, 0]');

  // Check unit normal vectors across all 24 vertices
  for (let i = 0; i < normAttr.count; i++) {
    const len = Math.hypot(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
    assert.ok(Math.abs(len - 1.0) < 1e-5, `Normal at vertex ${i} must be a unit vector, got length ${len}`);
  }

  // Also test the imported-geometry path with an interleaved 6-float quad mesh
  const importedMesh = {
    vertices: [
      -1, -1, 0, 0, 0, 1,
       1, -1, 0, 0, 0, 1,
       1,  1, 0, 0, 0, 1,
      -1,  1, 0, 0, 0, 1
    ],
    indices: [0, 1, 2, 0, 2, 3]
  };
  adapter.render({
    schema: 1, duration: 6, mode: 'time', background: '#10101d',
    camera: { yaw: 0, pitch: 0, distance: 8 },
    objects: [{ id: 'imp_quad', shape: 'imported', mesh: importedMesh, color: '#00ff88', scale: 1, from: [0,0,0,0,0,0], to: [0,0,0,0,0,0], easing: 'smooth' }]
  }, 0);

  const meshes = adapter.getMeshes();
  assert.equal(meshes.length, 1, 'Imported mesh must be rendered');
  const impGeom = meshes[0].geometry;
  const impPos = impGeom.getAttribute('position');
  const impNorm = impGeom.getAttribute('normal');
  assert.equal(impPos.count, 4, 'Imported quad must decode exactly 4 position vertices');
  assert.equal(impNorm.count, 4, 'Imported quad must decode exactly 4 normal vectors');
  assert.deepEqual([impPos.getX(1), impPos.getY(1), impPos.getZ(1)], [1, -1, 0], 'Imported vertex 1 position');
  assert.deepEqual([impNorm.getX(0), impNorm.getY(0), impNorm.getZ(0)], [0, 0, 1], 'Imported vertex 0 normal');
  assert.deepEqual(Array.from(impGeom.index.array), [0, 1, 2, 0, 2, 3], 'Imported triangle indices preserved');

  // Invalid interleaved record length (not divisible by 6) must throw
  assert.throws(
    () => adapter._createBufferGeometry({ vertices: [0, 0, 0, 1], indices: [0, 0, 0] }),
    /Invalid interleaved mesh data/i
  );

  adapter.dispose();
});

// -------------------------------------------------------------
// 5. Unified createRendererAdapter Factory & Parity
// -------------------------------------------------------------

test('createRendererAdapter: factory selects appropriate backend', () => {
  const { canvas } = createMockWebGLCanvas(300, 200);

  const procedural = createRendererAdapter(canvas, { backend: 'procedural' });
  assert.equal(procedural.getBackend(), 'procedural');
  procedural.dispose();

  const { THREE } = createMockThreeInstance();
  const threeAdapter = createRendererAdapter(canvas, { backend: 'three', three: THREE });
  assert.equal(threeAdapter.getBackend(), 'three');
  threeAdapter.dispose();
});

test('DimensionCore: integrates createRendererAdapter and preserves legacy renderer signature', () => {
  assert.equal(typeof DimensionCore.createRendererAdapter, 'function');
  assert.equal(typeof DimensionCore.PixelDiffEngine, 'object');

  const { canvas } = createMockWebGLCanvas(300, 200);
  const legacyDraw = DimensionCore.renderer(canvas);
  assert.equal(typeof legacyDraw, 'function');

  const scene = DimensionCore.defaults();
  // Must execute without errors
  legacyDraw(scene, 0.5);
});

test('Falsification: ThreeRendererAdapter applies ZYX Euler order matching procedural shader Rz*Ry*Rx matrix', () => {
  const { canvas } = createMockWebGLCanvas(300, 200);
  const { THREE } = createMockThreeInstance();
  const adapter = new ThreeRendererAdapter(canvas, { three: THREE });

  const pose = [0, 0, 0, 0.8, Math.PI * 0.5, -0.8];
  const scene = {
    camera: { position: [0, 0, 5], target: [0, 0, 0], fov: 50 },
    ambient: 0.2,
    objects: [{
      id: 'obj1',
      kind: 'box',
      from: pose,
      to: pose,
      easing: 'slerp',
      scale: 1,
      color: 0xffffff
    }]
  };

  adapter.render(scene, 0);
  const mesh = adapter.meshMap.get('obj1') || adapter.getMeshes()[0];
  assert.ok(mesh, 'Object mesh must exist in Three scene');
  assert.equal(mesh.rotation.order, 'ZYX', 'ThreeRendererAdapter must use ZYX Euler order matching procedural shader');

  // Verify Three.js ZYX rotation matrix matches requested orientation matrix before sampling
  const zyxMatrix = (rx, ry, rz) => {
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);
    return [
      cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
      sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
      -sy,     cy * sx,                cy * cx
    ];
  };

  const mOrig = zyxMatrix(pose[3], pose[4], pose[5]);
  const mRendered = zyxMatrix(mesh.rotation.x, mesh.rotation.y, mesh.rotation.z);
  const diff = mOrig.reduce((max, v, i) => Math.max(max, Math.abs(v - mRendered[i])), 0);
  assert.ok(diff < 1e-4, `Rendered Three.js ZYX rotation matrix must match original pose: got diff ${diff}`);

  adapter.dispose();
});

test('Falsification (ARB-PR59-001): ProceduralRendererAdapter.dispose removes webglcontextlost listener from canvas', () => {
  const { canvas } = createMockWebGLCanvas(300, 200);
  const added = [];
  const removed = [];
  canvas.addEventListener = (type, fn) => added.push({ type, fn });
  canvas.removeEventListener = (type, fn) => removed.push({ type, fn });

  const adapter = new ProceduralRendererAdapter(canvas);
  assert.equal(added.length, 1, 'Constructor must register webglcontextlost listener');
  assert.equal(added[0].type, 'webglcontextlost');

  adapter.dispose();
  assert.equal(removed.length, 1, 'dispose() must remove webglcontextlost listener from canvas');
  assert.equal(removed[0].type, 'webglcontextlost');
  assert.equal(removed[0].fn, added[0].fn, 'dispose() must remove the exact registered listener reference');
});

test('Falsification (SCI-R7-02): ProceduralRendererAdapter renders translucent objects with uOpacity, alpha blending, depthMask(false), and opaque-first ordering', () => {
  const { canvas, gl } = createMockWebGLCanvas(400, 300);
  gl.BLEND = 3042;
  gl.SRC_ALPHA = 770;
  gl.ONE_MINUS_SRC_ALPHA = 771;

  let fragSrc = '';
  const origShaderSource = gl.shaderSource;
  gl.shaderSource = (sh, src) => {
    if (sh && sh.type === gl.FRAGMENT_SHADER) fragSrc = src;
    return origShaderSource(sh, src);
  };

  let blendEnabled = false;
  let everBlendEnabled = false;
  let blendFuncArgs = null;
  let currentDepthMask = true;
  const uniformsSet = new Set();
  const draws = [];

  const origEnable = gl.enable;
  gl.enable = (cap) => {
    if (cap === gl.BLEND) {
      blendEnabled = true;
      everBlendEnabled = true;
    }
    return origEnable(cap);
  };
  const origDisable = gl.disable;
  gl.disable = (cap) => {
    if (cap === gl.BLEND) blendEnabled = false;
    return origDisable(cap);
  };
  gl.blendFunc = (sfactor, dfactor) => {
    blendFuncArgs = [sfactor, dfactor];
  };
  gl.depthMask = (flag) => {
    currentDepthMask = Boolean(flag);
  };
  const origUniform1f = gl.uniform1f;
  gl.uniform1f = (loc, val) => {
    if (loc && loc.name) uniformsSet.add(loc.name);
    return origUniform1f(loc, val);
  };
  const origDrawElements = gl.drawElements;
  gl.drawElements = (mode, count, type, offset) => {
    const u = gl._getUniforms();
    draws.push({
      opacity: u.get('uOpacity'),
      blendEnabled,
      depthMask: currentDepthMask,
      color: u.get('uColor')
    });
    return origDrawElements(mode, count, type, offset);
  };

  const adapter = new ProceduralRendererAdapter(canvas);
  const scene = DimensionCore.loadProductLaunch();
  adapter.render(scene, 0.5);

  assert.ok(fragSrc.includes('uOpacity'), 'SCI-R7-02: ProceduralRendererAdapter fragment shader must declare uOpacity');
  assert.ok(uniformsSet.has('uOpacity'), 'SCI-R7-02: ProceduralRendererAdapter must bind uOpacity uniform');
  assert.equal(everBlendEnabled, true, 'SCI-R7-02: ProceduralRendererAdapter must enable gl.BLEND for translucent draws');
  assert.deepEqual(blendFuncArgs, [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA], 'SCI-R7-02: ProceduralRendererAdapter must set SRC_ALPHA / ONE_MINUS_SRC_ALPHA blendFunc');
  assert.equal(blendEnabled, false, 'SCI-R7-02: gl.BLEND must be disabled after translucent draw');
  assert.equal(currentDepthMask, true, 'SCI-R7-02: gl.depthMask(true) must be restored after translucent draw');

  const translucentIndex = draws.findIndex(d => typeof d.opacity === 'number' && d.opacity < 1);
  assert.ok(translucentIndex >= 0, 'SCI-R7-02: Product Launch scene must include at least one translucent draw (transparent_lid)');
  // All draws before translucentIndex must be opaque (opacity === 1, depthMask === true, blendEnabled === false)
  for (let i = 0; i < translucentIndex; i++) {
    assert.equal(draws[i].opacity, 1, `SCI-R7-02: Draw ${i} before translucent pass must be opaque`);
    assert.equal(draws[i].blendEnabled, false, `SCI-R7-02: Opaque draw ${i} must have blend disabled`);
    assert.equal(draws[i].depthMask, true, `SCI-R7-02: Opaque draw ${i} must have depthMask(true)`);
  }
  // All draws from translucentIndex onward must be translucent with depthMask(false) and blendEnabled(true)
  for (let i = translucentIndex; i < draws.length; i++) {
    assert.ok(draws[i].opacity < 1 && draws[i].opacity >= 0, `SCI-R7-02: Translucent draw ${i} must have opacity in [0, 1)`);
    assert.equal(draws[i].blendEnabled, true, `SCI-R7-02: Translucent draw ${i} must have gl.BLEND enabled`);
    assert.equal(draws[i].depthMask, false, `SCI-R7-02: Translucent draw ${i} must have gl.depthMask(false)`);
  }
  assert.ok(
    draws.some(d => Math.abs(d.opacity - 0.35) < 1e-6),
    'SCI-R7-02: transparent_lid (opacity 0.35) must be drawn with uOpacity === 0.35'
  );

  adapter.dispose();
});

test('SCI-R10-001: ProceduralRendererAdapter sorts translucent objects back-to-front by distance from camera eye', () => {
  const { canvas, gl } = createMockWebGLCanvas(300, 150);
  gl.BLEND = 3042;
  gl.SRC_ALPHA = 770;
  gl.ONE_MINUS_SRC_ALPHA = 771;
  gl.blendFunc = () => {};
  gl.depthMask = () => {};

  const drawZs = [];
  const origDrawElements = gl.drawElements;
  gl.drawElements = (mode, count, type, offset) => {
    const pos = gl._getUniforms().get('uPos');
    drawZs.push(pos ? pos[2] : null);
    return origDrawElements(mode, count, type, offset);
  };

  const adapter = new ProceduralRendererAdapter(canvas);
  const scene = {
    schema: 1,
    duration: 6,
    mode: 'time',
    background: '#10101d',
    camera: { yaw: 0, pitch: 0, distance: 8, target: [0, 0, 0] },
    objects: [
      { id: 'near', shape: 'cube', color: '#ff0000', scale: 1, opacity: 0.4, from: [0, 0, 2, 0, 0, 0], to: [0, 0, 2, 0, 0, 0], easing: 'linear' },
      { id: 'opaque', shape: 'cube', color: '#00ff00', scale: 1, opacity: 1.0, from: [0, 0, 0, 0, 0, 0], to: [0, 0, 0, 0, 0, 0], easing: 'linear' },
      { id: 'far', shape: 'cube', color: '#0000ff', scale: 1, opacity: 0.6, from: [0, 0, -4, 0, 0, 0], to: [0, 0, -4, 0, 0, 0], easing: 'linear' }
    ]
  };
  adapter.render(scene, 0);

  assert.deepEqual(
    drawZs,
    [0, -4, 2],
    `SCI-R10-001: Expected draw order [z=0 (opaque), z=-4 (far translucent), z=+2 (near translucent)], got [${drawZs.join(', ')}]`
  );
  adapter.dispose();
});

test('ARB-R11-001: DimensionCore.renderer() sorts translucent objects back-to-front by distance from camera eye', () => {
  const { canvas, gl } = createMockWebGLCanvas(300, 150);
  gl.BLEND = 3042;
  gl.SRC_ALPHA = 770;
  gl.ONE_MINUS_SRC_ALPHA = 771;
  gl.blendFunc = () => {};
  gl.depthMask = () => {};

  const drawZs = [];
  const origDrawElements = gl.drawElements;
  gl.drawElements = (mode, count, type, offset) => {
    const pos = gl._getUniforms().get('uPos');
    drawZs.push(pos ? pos[2] : null);
    return origDrawElements(mode, count, type, offset);
  };

  const draw = DimensionCore.renderer(canvas);
  const scene = {
    schema: 1,
    duration: 6,
    mode: 'time',
    background: '#10101d',
    camera: { yaw: 0, pitch: 0, distance: 10, target: [0, 0, 0] },
    objects: [
      { id: 'near_glass', shape: 'cube', color: '#ff0000', scale: 1, opacity: 0.4, from: [0, 0, 3, 0, 0, 0], to: [0, 0, 3, 0, 0, 0], easing: 'linear' },
      { id: 'far_glass', shape: 'cube', color: '#0000ff', scale: 1, opacity: 0.5, from: [0, 0, -3, 0, 0, 0], to: [0, 0, -3, 0, 0, 0], easing: 'linear' }
    ]
  };
  draw(scene, 0);

  assert.deepEqual(
    drawZs,
    [-3, 3],
    `ARB-R11-001: DimensionCore.renderer() must draw far_glass (z=-3) before near_glass (z=3), got [${drawZs.join(', ')}]`
  );
  draw.dispose();
});

console.log(`Passed all ${passCount} Dimension renderer & pixel diffing falsification checks.`);
