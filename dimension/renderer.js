/**
 * Zephyr Dimension - Modular Renderer Adapter & Offline Pixel Diffing Engine
 *
 * Implements a unified 3D rendering abstraction supporting:
 * 1. ProceduralRendererAdapter: Bespoke Cook-Torrance GGX procedural WebGL pipeline
 *    (100% offline, zero-dependency, ultra-compact for standalone exports).
 * 2. ThreeRendererAdapter: Bridge to Three.js scene graphs, materials, and WebGL2.
 * 3. PixelDiffEngine: Headless offline pixel comparator computing RMSE, PSNR (dB),
 *    silhouette Intersection-over-Union (IoU), and color histogram correlation.
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const DimensionCore = require('./core.js');
    const exports = factory(DimensionCore);
    if (DimensionCore && typeof DimensionCore === 'object') {
      Object.assign(DimensionCore, exports);
    }
    module.exports = exports;
  } else {
    const exports = factory(root.DimensionCore);
    root.DimensionRenderer = exports;
    if (root.DimensionCore) {
      Object.assign(root.DimensionCore, exports);
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DimensionCore) {

  const getStory = () => {
    if (typeof DimensionStory !== 'undefined') return DimensionStory;
    if (typeof globalThis !== 'undefined' && globalThis.DimensionStory) return globalThis.DimensionStory;
    if (DimensionCore && DimensionCore.story) return DimensionCore.story;
    if (typeof require === 'function') {
      try { return require('./story.js'); } catch (_) {}
    }
    return null;
  };

  // -------------------------------------------------------------
  // 1. PixelDiffEngine: Offline Headless Verification & Comparison
  // -------------------------------------------------------------

  const PixelDiffEngine = {
    /**
     * Parse hex color to [r, g, b] (0..255)
     */
    parseHex(hex) {
      if (typeof hex !== 'string') return [0, 0, 0];
      const clean = hex.replace('#', '');
      if (clean.length === 6) {
        return [
          parseInt(clean.slice(0, 2), 16),
          parseInt(clean.slice(2, 4), 16),
          parseInt(clean.slice(4, 6), 16)
        ];
      }
      return [0, 0, 0];
    },

    /**
     * Compares two RGBA pixel buffers of identical dimensions W x H.
     * Computes RMSE, PSNR, max channel diff, silhouette IoU, and histogram correlation.
     */
    comparePixels(bufA, bufB, width, height, options = {}) {
      if (!bufA || !(bufA instanceof Uint8Array || bufA instanceof Uint8ClampedArray) ||
          !bufB || !(bufB instanceof Uint8Array || bufB instanceof Uint8ClampedArray)) {
        throw new Error('Invalid buffer: buffers must be Uint8Array or Uint8ClampedArray instances');
      }

      if (typeof width !== 'number' || typeof height !== 'number' ||
          !Number.isInteger(width) || !Number.isInteger(height) ||
          width <= 0 || height <= 0 || !Number.isFinite(width) || !Number.isFinite(height)) {
        throw new Error('Invalid dimensions: width and height must be positive finite integers');
      }

      const expectedLength = width * height * 4;
      if (bufA.length !== expectedLength || bufB.length !== expectedLength) {
        if (bufA.length !== bufB.length) {
          throw new Error(`Buffer length mismatch: ${bufA.length} vs ${bufB.length}`);
        }
        throw new Error(`Buffer length ${bufA.length} does not match dimensions ${width}x${height}*4 (${expectedLength})`);
      }

      const threshold = options.threshold ?? 10;
      const bg = options.background ? this.parseHex(options.background) : [16, 16, 29];
      const bgTolerance = options.bgTolerance ?? 15;

      let differingPixels = 0;
      let maxChannelDiff = 0;
      let sumSquaredError = 0;

      // Silhouette bounding boxes
      let minXA = width, maxXA = -1, minYA = height, maxYA = -1;
      let minXB = width, maxXB = -1, minYB = height, maxYB = -1;
      let fgCountA = 0;
      let fgCountB = 0;
      let fgIntersection = 0;

      // Color histograms (16 bins per channel)
      const histA_R = new Uint32Array(16);
      const histA_G = new Uint32Array(16);
      const histA_B = new Uint32Array(16);
      const histB_R = new Uint32Array(16);
      const histB_G = new Uint32Array(16);
      const histB_B = new Uint32Array(16);

      const totalPixels = width * height;

      for (let i = 0; i < totalPixels; i++) {
        const offset = i * 4;
        const rA = bufA[offset], gA = bufA[offset + 1], bA = bufA[offset + 2];
        const rB = bufB[offset], gB = bufB[offset + 1], bB = bufB[offset + 2];

        // Update histograms
        histA_R[rA >> 4]++;
        histA_G[gA >> 4]++;
        histA_B[bA >> 4]++;

        histB_R[rB >> 4]++;
        histB_G[gB >> 4]++;
        histB_B[bB >> 4]++;

        const diffR = Math.abs(rA - rB);
        const diffG = Math.abs(gA - gB);
        const diffB = Math.abs(bA - bB);
        const pixelMaxDiff = Math.max(diffR, diffG, diffB);

        if (pixelMaxDiff > maxChannelDiff) maxChannelDiff = pixelMaxDiff;
        if (pixelMaxDiff > threshold) differingPixels++;

        sumSquaredError += (diffR * diffR) + (diffG * diffG) + (diffB * diffB);

        // Check if pixel is foreground (differs from background)
        const isFgA = (Math.abs(rA - bg[0]) > bgTolerance ||
                       Math.abs(gA - bg[1]) > bgTolerance ||
                       Math.abs(bA - bg[2]) > bgTolerance);
        const isFgB = (Math.abs(rB - bg[0]) > bgTolerance ||
                       Math.abs(gB - bg[1]) > bgTolerance ||
                       Math.abs(bB - bg[2]) > bgTolerance);

        const x = i % width;
        const y = Math.floor(i / width);

        if (isFgA) {
          fgCountA++;
          if (x < minXA) minXA = x;
          if (x > maxXA) maxXA = x;
          if (y < minYA) minYA = y;
          if (y > maxYA) maxYA = y;
        }

        if (isFgB) {
          fgCountB++;
          if (x < minXB) minXB = x;
          if (x > maxXB) maxXB = x;
          if (y < minYB) minYB = y;
          if (y > maxYB) maxYB = y;
        }

        if (isFgA && isFgB) {
          fgIntersection++;
        }
      }

      const mse = sumSquaredError / (totalPixels * 3);
      const rmse = Math.sqrt(mse);
      const psnr = rmse === 0 ? Infinity : 20 * Math.log10(255 / rmse);

      // Intersection-over-Union (IoU)
      const fgUnion = fgCountA + fgCountB - fgIntersection;
      const foregroundIoU = fgUnion === 0 ? 1.0 : fgIntersection / fgUnion;

      // Histogram Pearson correlation
      const histCorr = this._calculateHistogramCorrelation(
        [histA_R, histA_G, histA_B],
        [histB_R, histB_G, histB_B]
      );

      const bboxA = maxXA >= minXA ? { minX: minXA, maxX: maxXA, minY: minYA, maxY: maxYA, width: maxXA - minXA + 1, height: maxYA - minYA + 1 } : null;
      const bboxB = maxXB >= minXB ? { minX: minXB, maxX: maxXB, minY: minYB, maxY: maxYB, width: maxXB - minXB + 1, height: maxYB - minYB + 1 } : null;

      const hasTolerance = options.maxRmse !== undefined;
      const maxAllowedRmse = options.maxRmse ?? 0;
      const minAllowedIoU = options.minIoU ?? 0.85;

      const match = differingPixels === 0 || (hasTolerance && rmse <= maxAllowedRmse && foregroundIoU >= minAllowedIoU);

      return {
        match,
        totalPixels,
        differingPixels,
        percentageDiffering: (differingPixels / totalPixels) * 100,
        maxChannelDiff,
        mse,
        rmse,
        psnr,
        foregroundIoU,
        histogramCorrelation: histCorr,
        bboxA,
        bboxB
      };
    },

    _calculateHistogramCorrelation(channelsA, channelsB) {
      let sumR = 0;
      for (let c = 0; c < 3; c++) {
        const hA = channelsA[c];
        const hB = channelsB[c];
        const n = hA.length;

        let meanA = 0, meanB = 0;
        for (let i = 0; i < n; i++) {
          meanA += hA[i];
          meanB += hB[i];
        }
        meanA /= n;
        meanB /= n;

        let num = 0, denA = 0, denB = 0;
        for (let i = 0; i < n; i++) {
          const dA = hA[i] - meanA;
          const dB = hB[i] - meanB;
          num += dA * dB;
          denA += dA * dA;
          denB += dB * dB;
        }

        const denom = Math.sqrt(denA * denB);
        sumR += denom === 0 ? 1.0 : num / denom;
      }
      return sumR / 3;
    }
  };

  // -------------------------------------------------------------
  // 2. ProceduralRendererAdapter: Bespoke WebGL 1.0 / 2.0 Engine
  // -------------------------------------------------------------

  class ProceduralRendererAdapter {
    constructor(canvas, options = {}) {
      if (!canvas || typeof canvas.getContext !== 'function') {
        throw new Error('Valid HTMLCanvasElement or mock canvas is required.');
      }
      this.canvas = canvas;
      this.options = options;
      this._disposed = false;
      this._stats = {
        backend: 'procedural',
        drawCalls: 0,
        triangles: 0,
        vramEstimateBytes: 0
      };

      const glOpts = {
        antialias: options.antialias !== false,
        alpha: options.alpha ?? false,
        preserveDrawingBuffer: options.preserveDrawingBuffer ?? true
      };

      if (typeof canvas.addEventListener === 'function') {
        this._onContextLost = e => e.preventDefault();
        canvas.addEventListener('webglcontextlost', this._onContextLost);
      }

      this.gl = canvas.getContext('webgl', glOpts) || canvas.getContext('experimental-webgl', glOpts);
      if (!this.gl) {
        throw new Error('WebGL is unavailable on this device.');
      }

      this._initGL();
    }

    _initGL() {
      const gl = this.gl;
      const vs = 'attribute vec3 aPos,aNormal; uniform vec3 uPos,uRot,uColor,uTarget; uniform vec3 uScale; uniform float uYaw,uPitch,uDist,uAspect,uFov,uNear,uFar; varying vec3 vN,vWorld; varying float vDepth; mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);} mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s,0.,1.,0.,s,0.,c);} mat3 rz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0.,-s,c,0.,0.,0.,1.);} void main(){mat3 model=rz(uRot.z)*ry(uRot.y)*rx(uRot.x); vec3 w=model*(aPos*uScale)+uPos; vec3 safeScale=mix(vec3(-1.),vec3(1.),step(vec3(0.),uScale))*max(abs(uScale),vec3(.001)); vN=model*(aNormal/safeScale); vWorld=w; vec3 p=rx(-uPitch)*ry(-uYaw)*(w-uTarget); p.z-=uDist; vDepth=-p.z; float f=1./tan(uFov*0.00872664626); float n=uNear; float fFar=uFar; float nf=fFar-n; float zClip=((fFar+n)*(-p.z)-2.0*fFar*n)/nf; gl_Position=vec4(p.x*f/uAspect,p.y*f,zClip,-p.z);}';
      const fs = 'precision mediump float; uniform vec3 uColor,uEye; uniform float uMetal,uRough,uEmission,uOpacity; varying vec3 vN,vWorld; varying float vDepth;\nconst float PI=3.14159265;\nvec3 srgb(vec3 x){return mix(12.92*x,1.055*pow(max(x,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),x));}\nvec3 lin(vec3 x){return mix(x/12.92,pow((x+.055)/1.055,vec3(2.4)),step(vec3(.04045),x));}\nvec3 studio(vec3 r,float rough){float p=mix(70.,3.,rough);float key=pow(max(dot(r,normalize(vec3(-.6,.8,.5))),0.),p);float fill=pow(max(dot(r,normalize(vec3(.85,.25,-.55))),0.),p*.5);return mix(vec3(.035,.047,.075),vec3(.26,.32,.44),clamp(r.y*.5+.5,0.,1.))+vec3(2.6,2.3,2.0)*key+vec3(.65,1.1,1.8)*fill;}\nvec3 light(vec3 N,vec3 V,vec3 L,vec3 base,vec3 F0,float rough,float metal){vec3 H=normalize(V+L);float nv=max(dot(N,V),.001),nl=max(dot(N,L),0.),nh=max(dot(N,H),0.),vh=max(dot(V,H),0.);float a=rough*rough,a2=a*a,den=nh*nh*(a2-1.)+1.;float D=a2/max(PI*den*den,.00001);float k=(rough+1.)*(rough+1.)/8.;float G=nv/(nv*(1.-k)+k)*nl/max(nl*(1.-k)+k,.001);vec3 F=F0+(1.-F0)*pow(1.-vh,5.);return ((1.-F)*(1.-metal)*base/PI+D*G*F/max(4.*nv*nl,.001))*nl;}\nvoid main(){vec3 N=normalize(vN),V=normalize(uEye-vWorld),base=lin(uColor);float rough=max(uRough,.08),metal=uMetal;vec3 F0=mix(vec3(.04),base,metal);vec3 F=F0+(1.-F0)*pow(1.-max(dot(N,V),0.),5.);vec3 c=light(N,V,normalize(vec3(-.6,.8,.5)),base,F0,rough,metal)*3.0+light(N,V,normalize(vec3(.85,.25,-.55)),base,F0,rough,metal)*vec3(.9,1.4,2.1)+base*(1.-metal)*.18+studio(reflect(-V,N),rough)*F+base*uEmission;c=c/(1.+c);gl_FragColor=vec4(srgb(clamp(c,0.,1.)),uOpacity);}';

      const compile = (type, src) => {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          throw new Error(gl.getShaderInfoLog(sh) || 'Shader compilation failed');
        }
        return sh;
      };

      this.vertShader = compile(gl.VERTEX_SHADER, vs);
      this.fragShader = compile(gl.FRAGMENT_SHADER, fs);
      this.prog = gl.createProgram();
      gl.attachShader(this.prog, this.vertShader);
      gl.attachShader(this.prog, this.fragShader);
      gl.linkProgram(this.prog);
      if (!gl.getProgramParameter(this.prog, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(this.prog) || 'Program link failed');
      }

      gl.useProgram(this.prog);
      gl.enable(gl.DEPTH_TEST);

      this.loc = {};
      for (const n of ['uPos', 'uRot', 'uColor', 'uTarget', 'uScale', 'uYaw', 'uPitch', 'uDist', 'uAspect', 'uFov', 'uNear', 'uFar', 'uEye', 'uMetal', 'uRough', 'uEmission', 'uOpacity']) {
        this.loc[n] = gl.getUniformLocation(this.prog, n);
      }

      this.attribPos = gl.getAttribLocation(this.prog, 'aPos');
      this.attribNormal = gl.getAttribLocation(this.prog, 'aNormal');
      gl.enableVertexAttribArray(this.attribPos);
      gl.enableVertexAttribArray(this.attribNormal);

      this.buffers = {};
      const shapes = DimensionCore ? DimensionCore.shapes : ['cube', 'sphere', 'torus'];
      for (const name of shapes) {
        const m = DimensionCore.mesh(name);
        const vb = gl.createBuffer();
        const ib = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        gl.bufferData(gl.ARRAY_BUFFER, m.vertices, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.indices, gl.STATIC_DRAW);
        this.buffers[name] = { vb, ib, count: m.indices.length, bytes: m.vertices.byteLength + m.indices.byteLength };
      }

      this.imported = new Map();
    }

    _rgb(hex) {
      if (typeof hex !== 'string' || !hex.startsWith('#')) return [0.5, 0.5, 0.5];
      return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    }

    _getBuffer(o) {
      if (o.shape !== 'imported') return this.buffers[o.shape];
      let b = this.imported.get(o.mesh);
      if (b) return b;

      const gl = this.gl;
      const vb = gl.createBuffer();
      const ib = gl.createBuffer();
      const vArr = new Float32Array(o.mesh.vertices);
      const iArr = new Uint16Array(o.mesh.indices);

      gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, vArr, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, iArr, gl.STATIC_DRAW);

      b = { vb, ib, count: o.mesh.indices.length, bytes: vArr.byteLength + iArr.byteLength };
      this.imported.set(o.mesh, b);
      return b;
    }

    render(scene, progress, options = {}) {
      if (this._disposed) {
        throw new Error('Renderer has been disposed.');
      }
      const gl = this.gl;
      if (gl.isContextLost()) return;

      const r = this.canvas.getBoundingClientRect();
      const d = Math.min(globalThis.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(r.width * d));
      const h = Math.max(1, Math.round(r.height * d));

      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }

      gl.viewport(0, 0, w, h);
      gl.clearColor(...this._rgb(scene.background), 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      let cam = scene.camera;
      const storyEngine = getStory();
      const reducedMotion = (options && typeof options.reducedMotion === 'boolean')
        ? options.reducedMotion
        : (scene.reducedMotion !== undefined
          ? !!scene.reducedMotion
          : (typeof globalThis !== 'undefined' && typeof globalThis.matchMedia === 'function'
            ? !!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
            : false));
      let objectProgress = progress;
      if (scene.mode === 'scroll' && scene.story && storyEngine) {
        cam = storyEngine.sampleCamera(scene.story, progress, {
          viewportWidth: w,
          viewportHeight: h,
          reducedMotion
        });
        if (reducedMotion) {
          const snapCh = scene.story.chapters && scene.story.chapters[cam.activeChapterIndex];
          objectProgress = snapCh ? snapCh.progress : 0;
        }
      } else if (reducedMotion && !(options && options.respectProgress === true)) {
        objectProgress = 0;
      }
      const effDist = cam.effectiveDistance || cam.distance;
      const near = (cam && typeof cam.near === 'number' && Number.isFinite(cam.near)) ? cam.near : 0.1;
      const far = (cam && typeof cam.far === 'number' && Number.isFinite(cam.far)) ? cam.far : Math.max(100.0, (effDist + 20) * 2.0);

      gl.uniform1f(this.loc.uAspect, w / h);
      gl.uniform1f(this.loc.uYaw, cam.yaw);
      gl.uniform1f(this.loc.uPitch, cam.pitch);
      gl.uniform1f(this.loc.uDist, effDist);
      const fov = (cam && typeof cam.fov === 'number' && Number.isFinite(cam.fov))
        ? cam.fov
        : (2 * Math.atan(1 / 2.1) * (180 / Math.PI));
      gl.uniform1f(this.loc.uFov, fov);
      gl.uniform1f(this.loc.uNear, near);
      gl.uniform1f(this.loc.uFar, far);

      const { yaw, pitch } = cam;
      const tgt = cam.target || [0, 0, 0];
      const eye = [
        tgt[0] + Math.sin(yaw) * Math.cos(pitch) * effDist,
        tgt[1] - Math.sin(pitch) * effDist,
        tgt[2] + Math.cos(yaw) * Math.cos(pitch) * effDist
      ];
      gl.uniform3fv(this.loc.uTarget, tgt);
      gl.uniform3fv(this.loc.uEye, eye);

      // Evict stale imported mesh buffers
      const active = new Set(scene.objects.filter(o => o.shape === 'imported').map(o => o.mesh));
      for (const [m, b] of this.imported) {
        if (!active.has(m)) {
          gl.deleteBuffer(b.vb);
          gl.deleteBuffer(b.ib);
          this.imported.delete(m);
        }
      }

      let drawCalls = 0;
      let totalTriangles = 0;

      const getOpacity = o => {
        const raw = o && typeof o.opacity === 'number' && Number.isFinite(o.opacity) ? o.opacity : 1;
        return Math.max(0, Math.min(1, raw));
      };
      const distSqToEye = p => {
        const dx = p[0] - eye[0];
        const dy = p[1] - eye[1];
        const dz = p[2] - eye[2];
        return dx * dx + dy * dy + dz * dz;
      };
      const opaqueItems = [];
      const translucentItems = [];
      for (const o of scene.objects) {
        const b = this._getBuffer(o);
        if (!b) continue;
        const p = DimensionCore.pose(o, objectProgress);
        const opacity = getOpacity(o);
        if (opacity >= 1) {
          opaqueItems.push({ o, b, p, opacity });
        } else {
          translucentItems.push({ o, b, p, opacity, distSq: distSqToEye(p) });
        }
      }
      translucentItems.sort((a, b) => b.distSq - a.distSq);
      const ordered = [...opaqueItems, ...translucentItems];

      for (const { o, b, p, opacity } of ordered) {
        const m = DimensionCore.assets ? DimensionCore.assets.material(o) : { metalness: o.metalness ?? 0.15, roughness: o.roughness ?? 0.42, emission: o.emission ?? 0 };
        const isTranslucent = opacity < 1;

        gl.uniform1f(this.loc.uMetal, m.metalness);
        gl.uniform1f(this.loc.uRough, m.roughness);
        gl.uniform1f(this.loc.uEmission, m.emission);
        gl.uniform1f(this.loc.uOpacity, opacity);

        if (isTranslucent) {
          gl.enable(gl.BLEND);
          if (typeof gl.blendFunc === 'function') gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          if (typeof gl.depthMask === 'function') gl.depthMask(false);
        }

        gl.bindBuffer(gl.ARRAY_BUFFER, b.vb);
        gl.vertexAttribPointer(this.attribPos, 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribPointer(this.attribNormal, 3, gl.FLOAT, false, 24, 12);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ib);

        gl.uniform3fv(this.loc.uPos, p.slice(0, 3));
        gl.uniform3fv(this.loc.uRot, p.slice(3));
        gl.uniform3fv(this.loc.uColor, this._rgb(o.color));
        gl.uniform3fv(this.loc.uScale, Array.isArray(o.scale) ? o.scale : [o.scale, o.scale, o.scale]);

        gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);

        if (isTranslucent) {
          if (typeof gl.depthMask === 'function') gl.depthMask(true);
          gl.disable(gl.BLEND);
        }

        drawCalls++;
        totalTriangles += Math.floor(b.count / 3);
      }

      let totalVram = 0;
      for (const b of Object.values(this.buffers)) totalVram += b.bytes;
      for (const b of this.imported.values()) totalVram += b.bytes;

      this._stats = {
        backend: 'procedural',
        drawCalls,
        triangles: totalTriangles,
        vramEstimateBytes: totalVram
      };
    }

    readPixels() {
      if (this._disposed) throw new Error('Renderer has been disposed.');
      const w = this.canvas.width;
      const h = this.canvas.height;
      const pixels = new Uint8Array(w * h * 4);
      this.gl.readPixels(0, 0, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, pixels);
      return pixels;
    }

    resize(width, height, dpr = globalThis.devicePixelRatio || 1) {
      const d = Math.min(dpr, 2);
      const w = Math.max(1, Math.round(width * d));
      const h = Math.max(1, Math.round(height * d));
      this.canvas.width = w;
      this.canvas.height = h;
      this.gl.viewport(0, 0, w, h);
    }

    getStats() {
      return Object.assign({}, this._stats);
    }

    getCapabilities() {
      return {
        backend: 'procedural',
        webgl2: false,
        shapes: ['cube', 'sphere', 'torus', 'imported']
      };
    }

    getBackend() {
      return 'procedural';
    }

    isDisposed() {
      return this._disposed;
    }

    dispose() {
      if (this._disposed) return;
      const gl = this.gl;

      for (const b of Object.values(this.buffers)) {
        gl.deleteBuffer(b.vb);
        gl.deleteBuffer(b.ib);
      }
      this.buffers = {};

      for (const b of this.imported.values()) {
        gl.deleteBuffer(b.vb);
        gl.deleteBuffer(b.ib);
      }
      this.imported.clear();

      if (this.prog && typeof gl.deleteProgram === 'function') {
        if (this.vertShader) {
          if (typeof gl.detachShader === 'function') gl.detachShader(this.prog, this.vertShader);
          if (typeof gl.deleteShader === 'function') gl.deleteShader(this.vertShader);
          this.vertShader = null;
        }
        if (this.fragShader) {
          if (typeof gl.detachShader === 'function') gl.detachShader(this.prog, this.fragShader);
          if (typeof gl.deleteShader === 'function') gl.deleteShader(this.fragShader);
          this.fragShader = null;
        }
        gl.deleteProgram(this.prog);
        this.prog = null;
      }

      if (this.canvas && this._onContextLost && typeof this.canvas.removeEventListener === 'function') {
        this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
        this._onContextLost = null;
      }

      this._disposed = true;
    }
  }

  // -------------------------------------------------------------
  // 3. ThreeRendererAdapter: Bridge to Three.js Scene Graphs
  // -------------------------------------------------------------

  class ThreeRendererAdapter {
    constructor(canvas, options = {}) {
      if (!canvas) throw new Error('Valid canvas element is required');
      this.canvas = canvas;
      this.options = options;
      this._disposed = false;

      this.THREE = options.three || globalThis.THREE;
      if (!this.THREE) {
        throw new Error('Three.js library is not available. Pass options.three or ensure globalThis.THREE exists.');
      }

      this._initThree();
    }

    _initThree() {
      const THREE = this.THREE;
      this.scene = new THREE.Scene();

      // Camera matching focal length 2.1: 2 * atan(1 / 2.1) * 180 / PI ~ 50.912 degrees
      const fov = 2 * Math.atan(1 / 2.1) * (180 / Math.PI);
      const aspect = this.canvas.width / (this.canvas.height || 1);
      this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 100);
      this.scene.add(this.camera);

      // Studio Lighting setup matching procedural shader
      // Key directional light: direction (-0.6, 0.8, 0.5)
      this.keyLight = new THREE.DirectionalLight(0xfff0dd, 2.5);
      const lKey = Math.hypot(-0.6, 0.8, 0.5) || 1;
      this.keyLight.position.set((-0.6 / lKey) * 10, (0.8 / lKey) * 10, (0.5 / lKey) * 10);
      this.scene.add(this.keyLight);

      // Fill directional light: direction (0.85, 0.25, -0.55)
      this.fillLight = new THREE.DirectionalLight(0xbad4ff, 1.4);
      const lFill = Math.hypot(0.85, 0.25, -0.55) || 1;
      this.fillLight.position.set((0.85 / lFill) * 10, (0.25 / lFill) * 10, (-0.55 / lFill) * 10);
      this.scene.add(this.fillLight);

      // Ambient light matching base reflection
      this.ambientLight = new THREE.AmbientLight(0x22283a, 0.6);
      this.scene.add(this.ambientLight);

      // Standard geometries cache
      this.geometries = new Map();
      const shapes = DimensionCore ? DimensionCore.shapes : ['cube', 'sphere', 'torus'];
      for (const name of shapes) {
        const m = DimensionCore.mesh(name);
        this.geometries.set(name, this._createBufferGeometry(m));
      }

      this.importedGeometries = new Map();
      this.meshMap = new Map(); // id -> THREE.Mesh

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: this.options.antialias !== false,
        alpha: this.options.alpha ?? false,
        preserveDrawingBuffer: this.options.preserveDrawingBuffer ?? true
      });
      this.renderer.setSize(this.canvas.width, this.canvas.height, false);
      if (typeof this.renderer.setPixelRatio === 'function') {
        this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
      }
    }

    _createBufferGeometry(m) {
      const THREE = this.THREE;
      if (!m || !m.vertices || !m.indices || m.vertices.length % 6 !== 0) {
        throw new Error('Invalid interleaved mesh data: expected 6-float [x,y,z,nx,ny,nz] vertex records.');
      }
      const geom = new THREE.BufferGeometry();
      const raw = m.vertices;
      const vertexCount = raw.length / 6;
      const positions = new Float32Array(vertexCount * 3);
      const normals = new Float32Array(vertexCount * 3);

      for (let i = 0; i < vertexCount; i++) {
        const srcOffset = i * 6;
        const dstOffset = i * 3;
        positions[dstOffset] = raw[srcOffset];
        positions[dstOffset + 1] = raw[srcOffset + 1];
        positions[dstOffset + 2] = raw[srcOffset + 2];
        normals[dstOffset] = raw[srcOffset + 3];
        normals[dstOffset + 1] = raw[srcOffset + 4];
        normals[dstOffset + 2] = raw[srcOffset + 5];
      }

      const indexArray = (vertexCount > 65535 || m.indices instanceof Uint32Array)
        ? new Uint32Array(m.indices)
        : new Uint16Array(m.indices);

      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geom.setIndex(new THREE.BufferAttribute(indexArray, 1));
      return geom;
    }

    _getGeometry(o) {
      if (o.shape !== 'imported') return this.geometries.get(o.shape);
      let geom = this.importedGeometries.get(o.mesh);
      if (geom) return geom;

      geom = this._createBufferGeometry(o.mesh);
      this.importedGeometries.set(o.mesh, geom);
      return geom;
    }

    render(scene, progress, options = {}) {
      if (this._disposed) throw new Error('Renderer has been disposed.');
      const THREE = this.THREE;

      // Update background
      if (typeof this.scene.background?.set === 'function') {
        this.scene.background.set(scene.background);
      } else {
        this.scene.background = new THREE.Color(scene.background);
      }

      // Update camera orbit position
      const r = this.canvas.getBoundingClientRect();
      const d = Math.min(globalThis.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(r.width * d));
      const h = Math.max(1, Math.round(r.height * d));

      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
        this.renderer.setSize(w, h, false);
      }

      let cam = scene.camera;
      const storyEngine = getStory();
      const reducedMotion = (options && typeof options.reducedMotion === 'boolean')
        ? options.reducedMotion
        : (scene.reducedMotion !== undefined
          ? !!scene.reducedMotion
          : (typeof globalThis !== 'undefined' && typeof globalThis.matchMedia === 'function'
            ? !!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
            : false));
      let objectProgress = progress;
      if (scene.mode === 'scroll' && scene.story && storyEngine) {
        cam = storyEngine.sampleCamera(scene.story, progress, {
          viewportWidth: w,
          viewportHeight: h,
          reducedMotion
        });
        if (reducedMotion) {
          const snapCh = scene.story.chapters && scene.story.chapters[cam.activeChapterIndex];
          objectProgress = snapCh ? snapCh.progress : 0;
        }
      } else if (reducedMotion && !(options && options.respectProgress === true)) {
        objectProgress = 0;
      }
      const effDist = cam.effectiveDistance || cam.distance;
      const near = (cam && typeof cam.near === 'number' && Number.isFinite(cam.near)) ? cam.near : 0.1;
      const far = (cam && typeof cam.far === 'number' && Number.isFinite(cam.far)) ? cam.far : Math.max(100.0, (effDist + 20) * 2.0);

      this.camera.aspect = w / h;
      if (cam.fov && this.camera.fov !== cam.fov) {
        this.camera.fov = cam.fov;
      }
      if (this.camera.near !== near) {
        this.camera.near = near;
      }
      if (this.camera.far !== far) {
        this.camera.far = far;
      }
      if (typeof this.camera.updateProjectionMatrix === 'function') {
        this.camera.updateProjectionMatrix();
      }

      const { yaw, pitch } = cam;
      const tgt = cam.target || [0, 0, 0];
      const eyeX = tgt[0] + Math.sin(yaw) * Math.cos(pitch) * effDist;
      const eyeY = tgt[1] - Math.sin(pitch) * effDist;
      const eyeZ = tgt[2] + Math.cos(yaw) * Math.cos(pitch) * effDist;
      this.camera.position.set(eyeX, eyeY, eyeZ);
      this.camera.lookAt(tgt[0], tgt[1], tgt[2]);

      // Track active object IDs
      const activeIds = new Set(scene.objects.map(o => o.id));
      for (const [id, mesh] of this.meshMap) {
        if (!activeIds.has(id)) {
          this.scene.remove(mesh);
          if (mesh.material?.dispose) mesh.material.dispose();
          this.meshMap.delete(id);
        }
      }

      // Evict stale imported geometries when they leave the active scene
      const activeMeshes = new Set(scene.objects.filter(o => o.shape === 'imported').map(o => o.mesh));
      for (const [meshDef, geom] of this.importedGeometries) {
        if (!activeMeshes.has(meshDef)) {
          if (geom.dispose) geom.dispose();
          this.importedGeometries.delete(meshDef);
        }
      }

      // Synchronize meshes
      for (const o of scene.objects) {
        let mesh = this.meshMap.get(o.id);
        const geom = this._getGeometry(o);
        const p = DimensionCore.pose(o, objectProgress);
        const mat = DimensionCore.assets ? DimensionCore.assets.material(o) : { metalness: o.metalness ?? 0.15, roughness: o.roughness ?? 0.42, emission: o.emission ?? 0 };

        // Clamp roughness >= 0.08 matching Dimension shader
        const clampedRoughness = Math.max(0.08, Math.min(1.0, mat.roughness));
        const clampedMetalness = Math.max(0.0, Math.min(1.0, mat.metalness));

        const clampedOpacity = (typeof mat.opacity === 'number' && Number.isFinite(mat.opacity))
          ? Math.max(0.05, Math.min(1.0, mat.opacity))
          : 1.0;
        const isTransparent = clampedOpacity < 1.0;

        if (!mesh) {
          const material = new THREE.MeshStandardMaterial({
            color: o.color,
            roughness: clampedRoughness,
            metalness: clampedMetalness,
            emissive: mat.emission > 0 ? o.color : 0x000000,
            emissiveIntensity: mat.emission,
            transparent: isTransparent,
            opacity: clampedOpacity
          });
          mesh = new THREE.Mesh(geom, material);
          this.scene.add(mesh);
          this.meshMap.set(o.id, mesh);
        } else {
          if (mesh.geometry !== geom) mesh.geometry = geom;
          mesh.material.color.set(o.color);
          mesh.material.roughness = clampedRoughness;
          mesh.material.metalness = clampedMetalness;
          mesh.material.transparent = isTransparent;
          mesh.material.opacity = clampedOpacity;
          if (mat.emission > 0) {
            mesh.material.emissive.set(o.color);
            mesh.material.emissiveIntensity = mat.emission;
          } else {
            mesh.material.emissive.set(0x000000);
          }
        }

        mesh.position.set(p[0], p[1], p[2]);
        mesh.rotation.set(p[3], p[4], p[5], 'ZYX');
        if (Array.isArray(o.scale)) {
          mesh.scale.set(o.scale[0], o.scale[1], o.scale[2]);
        } else {
          mesh.scale.set(o.scale, o.scale, o.scale);
        }
      }

      this.renderer.render(this.scene, this.camera);
    }

    readPixels() {
      if (this._disposed) throw new Error('Renderer has been disposed.');
      const gl = this.renderer.getContext ? this.renderer.getContext() : this.canvas.getContext('webgl');
      if (!gl) return new Uint8Array(this.canvas.width * this.canvas.height * 4);
      const pixels = new Uint8Array(this.canvas.width * this.canvas.height * 4);
      gl.readPixels(0, 0, this.canvas.width, this.canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    }

    getCamera() {
      return this.camera;
    }

    getMeshes() {
      return Array.from(this.meshMap.values());
    }

    getBackend() {
      return 'three';
    }

    getCapabilities() {
      const capFlag = this.renderer?.capabilities?.isWebGL2;
      let isWebGL2 = false;
      if (typeof capFlag === 'boolean') {
        isWebGL2 = capFlag;
      } else {
        const gl = this.renderer?.getContext ? this.renderer.getContext() : (this.canvas?.getContext ? this.canvas.getContext('webgl2') : null);
        if (gl) {
          if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
            isWebGL2 = true;
          } else if (typeof gl.getParameter === 'function' && gl.VERSION !== undefined) {
            isWebGL2 = /WebGL\s*2/i.test(String(gl.getParameter(gl.VERSION) || ''));
          }
        }
      }
      return {
        backend: 'three',
        webgl2: isWebGL2,
        shapes: ['cube', 'sphere', 'torus', 'imported']
      };
    }

    isDisposed() {
      return this._disposed;
    }

    dispose() {
      if (this._disposed) return;

      for (const geom of this.geometries.values()) {
        if (geom.dispose) geom.dispose();
      }
      this.geometries.clear();

      for (const geom of this.importedGeometries.values()) {
        if (geom.dispose) geom.dispose();
      }
      this.importedGeometries.clear();

      for (const mesh of this.meshMap.values()) {
        this.scene.remove(mesh);
        if (mesh.material?.dispose) mesh.material.dispose();
      }
      this.meshMap.clear();

      if (this.renderer?.dispose) {
        this.renderer.dispose();
      }

      this._disposed = true;
    }
  }

  // -------------------------------------------------------------
  // 4. Unified Factory: createRendererAdapter
  // -------------------------------------------------------------

  function createRendererAdapter(canvas, options = {}) {
    const backend = options.backend || (options.three || globalThis.THREE ? 'three' : 'procedural');

    if (backend === 'three') {
      return new ThreeRendererAdapter(canvas, options);
    }
    return new ProceduralRendererAdapter(canvas, options);
  }

  return {
    PixelDiffEngine,
    ProceduralRendererAdapter,
    ThreeRendererAdapter,
    createRendererAdapter
  };
});
