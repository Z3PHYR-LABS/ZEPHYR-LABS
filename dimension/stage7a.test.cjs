'use strict';

/**
 * Deterministic falsification tests for HD-2026-12-25-06 Stage 7A (Dimension):
 * - SYS-056 (P2): ThreeRendererAdapter.getCapabilities().webgl2 reflects real context,
 *                 transparent_lid in product-launch.json does not overlap base/PCB & is translucent,
 *                 cubic mode uses quaternion SLERP for rotation,
 *                 migrate() sorts & deduplicates keyframes deterministically.
 * - SYS-063 (P3): 'STAGE 10' formatting (not 'STAGE 010') via padStart(2,'0'),
 *                 dynamic preview stage buttons generated from scene.story.chapters.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

globalThis.DimensionCurves = require('./curves.js');
globalThis.DimensionStory = require('./story.js');
const DimensionCore = require('./core.js');
const { ThreeRendererAdapter } = require('./renderer.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('--- Dimension Stage 7A Falsification Tests (SYS-056, SYS-063) ---');

test('SYS-056: ThreeRendererAdapter.getCapabilities() detects WebGL1 vs WebGL2 dynamically', () => {
  function makeMockThree(isWebGL2, versionStr) {
    class Color { constructor(c) { this.c = c; } set(c) { this.c = c; } }
    class Scene { constructor() { this.children = []; } add(x) { this.children.push(x); } remove(x) { this.children = this.children.filter(c => c !== x); } }
    class PerspectiveCamera { constructor() { this.position = { set() {} }; } lookAt() {} updateProjectionMatrix() {} }
    class WebGLRenderer {
      constructor() {
        this.capabilities = isWebGL2 !== undefined ? { isWebGL2 } : undefined;
      }
      setSize() {}
      setPixelRatio() {}
      render() {}
      dispose() {}
      getContext() {
        return {
          VERSION: 0x1F02,
          getParameter: p => (p === 0x1F02 ? versionStr : null)
        };
      }
    }
    return {
      Color, Scene, PerspectiveCamera, WebGLRenderer,
      HemisphereLight: class { constructor() {} },
      AmbientLight: class { constructor() {} },
      DirectionalLight: class { constructor() { this.position = { set() {} }; } },
      BoxGeometry: class { dispose() {} },
      SphereGeometry: class { dispose() {} },
      TorusGeometry: class { dispose() {} },
      BufferGeometry: class { setAttribute() {} setIndex() {} dispose() {} },
      BufferAttribute: class {},
      Float32BufferAttribute: class {},
      MeshStandardMaterial: class { dispose() {} },
      Mesh: class { constructor() { this.position = { set() {} }; this.rotation = { set() {} }; this.scale = { set() {} }; } }
    };
  }
  const canvas = {
    width: 320,
    height: 240,
    style: {},
    getBoundingClientRect: () => ({ width: 320, height: 240 }),
    getContext: () => null
  };

  const wgl1 = new ThreeRendererAdapter(canvas, { three: makeMockThree(false, 'WebGL 1.0') });
  assert.equal(wgl1.getCapabilities().webgl2, false, 'WebGL1 mock must report webgl2: false');

  const wgl2 = new ThreeRendererAdapter(canvas, { three: makeMockThree(true, 'WebGL 2.0') });
  assert.equal(wgl2.getCapabilities().webgl2, true, 'WebGL2 mock must report webgl2: true');

  const wgl1NoCap = new ThreeRendererAdapter(canvas, { three: makeMockThree(undefined, 'WebGL 1.0 (OpenGL ES 2.0)') });
  assert.equal(wgl1NoCap.getCapabilities().webgl2, false, 'WebGL1 without capabilities flag must report webgl2: false');
});

test('SYS-056: product-launch.json transparent_lid is translucent and does not overlap base_enclosure or pcb_board at t=0', () => {
  const scene = JSON.parse(fs.readFileSync(path.join(__dirname, 'examples/product-launch.json'), 'utf8'));
  const base = scene.objects.find(o => o.id === 'base_enclosure');
  const pcb = scene.objects.find(o => o.id === 'pcb_board');
  const lid = scene.objects.find(o => o.id === 'transparent_lid');
  assert(base && pcb && lid);

  const ySpan = o => [o.from[1] - o.scale[1], o.from[1] + o.scale[1]];
  const [, baseMax] = ySpan(base);
  const [, pcbMax] = ySpan(pcb);
  const [lidMin] = ySpan(lid);
  assert(lidMin >= baseMax - 1e-6, `transparent_lid bottom (${lidMin}) must not overlap base_enclosure top (${baseMax})`);
  assert(lidMin >= pcbMax - 1e-6, `transparent_lid bottom (${lidMin}) must not overlap pcb_board top (${pcbMax})`);
  assert(typeof lid.opacity === 'number' && lid.opacity > 0 && lid.opacity < 1, `transparent_lid must declare opacity in (0,1), got ${lid.opacity}`);
  // Validate scene passes DimensionCore.validate()
  assert.doesNotThrow(() => DimensionCore.validate(scene));
});

test('SYS-056: cubic easing uses shortest-path quaternion SLERP for rotation (no Euler wraparound jump)', () => {
  const obj = {
    id: 'spin',
    shape: 'cube',
    color: '#ffffff',
    scale: 1,
    from: [0, 0, 0, 0, 3.0, 0],
    to: [2, 0, 0, 0, -3.0, 0],
    easing: 'cubic'
  };
  const mid = DimensionCore.timeline.sample(obj, 0.5);
  // Linear Euler interpolation goes from +3.0 -> -3.0 through identity [0,0,0,1] (long way, 6 rad).
  // Shortest-path SLERP goes +3.0 -> +pi -> -3.0 (~0.283 rad total), midpoint quaternion [0,1,0,0].
  const qMid = globalThis.DimensionCurves.fromEuler(mid[3], mid[4], mid[5]);
  const dotPiY = Math.abs(qMid[1]); // dot with [0, 1, 0, 0]
  assert(dotPiY > 0.9999, `Expected shortest-path SLERP midpoint quaternion near [0,1,0,0], got ${JSON.stringify(qMid)} (euler=${JSON.stringify(mid.slice(3))})`);
});

test('SYS-056: migrate() sorts unsorted keyframes and deduplicates duplicate ticks so validate() passes', () => {
  const raw = {
    schema: 1,
    duration: 6,
    mode: 'time',
    background: '#10101d',
    camera: { yaw: 0, pitch: 0, distance: 8 },
    objects: [{
      id: 'ktest',
      shape: 'cube',
      color: '#a78bfa',
      scale: 1,
      from: [0, 0, 0, 0, 0, 0],
      to: [1, 0, 0, 0, 0, 0],
      easing: 'smooth',
      keys: [
        { tick: 700, pose: [0.7, 0, 0, 0, 0, 0], easing: 'smooth' },
        { tick: 200, pose: [0.2, 0, 0, 0, 0, 0], easing: 'linear' },
        { tick: 200, pose: [0.25, 0, 0, 0, 0, 0], easing: 'smooth' }
      ]
    }]
  };
  const migrated = DimensionCore.migrate(raw);
  const validated = DimensionCore.validate(migrated);
  assert.deepEqual(validated.objects[0].keys.map(k => k.tick), [200, 700]);
  assert.equal(validated.objects[0].keys[0].pose[0], 0.25, 'Last duplicate tick entry should win');
});

test('SYS-063: dimension/app.js formats STAGE 10 with padStart(2,"0") and renders stage buttons dynamically', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  assert(!/"STAGE 0"\s*\+\s*\(/.test(appSrc), 'Must not concatenate "STAGE 0"+(idx+1) which produces STAGE 010');
  assert(/padStart\s*\(\s*2\s*,\s*["']0["']\s*\)/.test(appSrc), 'Must use padStart(2, "0") for stage badges');
  assert(!appSrc.includes('stage-btn-50'), 'Must not rely on hardcoded 3 stage buttons (stage-btn-50)');

  const htmlSrc = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert(!htmlSrc.includes('stage-btn-50'), 'dimension/index.html must not hardcode 3 stage buttons');
  assert(htmlSrc.includes('id="story-stages"'), 'dimension/index.html must preserve #story-stages container');
});

test('AUD-PR40-008: product-launch.json status_ring lies flat without intersecting base_enclosure or transparent_lid', () => {
  const scene = JSON.parse(fs.readFileSync(path.join(__dirname, 'examples/product-launch.json'), 'utf8'));
  const base = scene.objects.find(o => o.id === 'base_enclosure');
  const ring = scene.objects.find(o => o.id === 'status_ring');
  const lid = scene.objects.find(o => o.id === 'transparent_lid');
  assert(base && ring && lid);
  assert.equal(ring.from[3], 0, 'status_ring should lie flat (rx === 0) in assembled state');
  const baseMaxY = base.from[1] + base.scale[1];
  const lidMinY = lid.from[1] - lid.scale[1];
  const ringHalfY = 0.3 * ring.scale[1];
  const ringMinY = ring.from[1] - ringHalfY;
  const ringMaxY = ring.from[1] + ringHalfY;
  assert(ringMinY >= baseMaxY - 1e-6, `status_ring bottom (${ringMinY}) must clear base_enclosure top (${baseMaxY})`);
  assert(ringMaxY <= lidMinY + 1e-6, `status_ring top (${ringMaxY}) must clear transparent_lid bottom (${lidMinY})`);
});

console.log(`PASS: ${passed} Dimension Stage 7A tests passed.`);
