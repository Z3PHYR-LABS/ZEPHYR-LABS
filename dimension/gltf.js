/**
 * Zephyr Dimension - glTF 2.0 Scene Hierarchy, Matrix Transforms & PBR Engine
 *
 * Implements a pure-JavaScript, zero-dependency glTF 2.0 / GLB parser:
 * - Binary GLB container unpacking with chunk boundary validation
 * - JSON sanitization and prototype pollution defense
 * - Hierarchical node transform accumulation (TRS and 4x4 matrix)
 * - Exact normal transformation via cofactor/inverse-transpose matrix
 * - Multi-primitive and multi-mesh composite assembly with index remapping
 * - PBR metallic-roughness material extraction and embedded image validation
 * - Strict defense against stored XSS and memory resource exhaustion
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DimensionGLTF = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // -------------------------------------------------------------
  // 1. Constants & Resource Limits
  // -------------------------------------------------------------

  const GLB_MAGIC = 0x46546c67; // "glTF"
  const CHUNK_TYPE_JSON = 0x4e4f534a; // "JSON"
  const CHUNK_TYPE_BIN = 0x004e4942; // "BIN\0"

  const MAX_FILE_SIZE_BYTES = 12 * 1024 * 1024; // 12 MB
  const MAX_JSON_SIZE_BYTES = 4 * 1024 * 1024;  // 4 MB
  const MAX_TOTAL_VERTICES = 60000;
  const MAX_TOTAL_TRIANGLES = 60000;
  const MAX_NODE_DEPTH = 32;
  const MAX_NODE_COUNT = 512;
  const MAX_TEXTURE_DIMENSION = 2048;

  const SUPPORTED_REQUIRED_EXTENSIONS = new Set([
    'KHR_materials_unlit'
  ]);

  // -------------------------------------------------------------
  // 2. Security & Sanitization Helpers
  // -------------------------------------------------------------

  function sanitizeString(str) {
    if (typeof str !== 'string') return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeJsonParse(jsonString) {
    return JSON.parse(jsonString, (key, value) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return undefined;
      }
      return value;
    });
  }

  function isFiniteNumber(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function linearToSrgb(c) {
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  function rgbToHex(rgb) {
    const r = Math.max(0, Math.min(255, Math.round(linearToSrgb(rgb[0]) * 255)));
    const g = Math.max(0, Math.min(255, Math.round(linearToSrgb(rgb[1]) * 255)));
    const b = Math.max(0, Math.min(255, Math.round(linearToSrgb(rgb[2]) * 255)));
    return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
  }

  // -------------------------------------------------------------
  // 3. Matrix4 & Transform Math
  // -------------------------------------------------------------

  const Matrix4 = {
    identity() {
      return [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1
      ];
    },

    multiply(a, b) {
      const out = new Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          out[c * 4 + r] =
            a[0 * 4 + r] * b[c * 4 + 0] +
            a[1 * 4 + r] * b[c * 4 + 1] +
            a[2 * 4 + r] * b[c * 4 + 2] +
            a[3 * 4 + r] * b[c * 4 + 3];
        }
      }
      return out;
    },

    fromTRS(translation, rotation, scale) {
      const _isEnum = Object.prototype.propertyIsEnumerable;
      const checkVec = (arr, len, label) => {
        if (arr === undefined) return;
        if (!Array.isArray(arr) || arr.length !== len) throw new Error(`Invalid glTF node ${label}: expected array of length ${len}.`);
        for (let i = 0; i < len; i++) {
          if (!_isEnum.call(arr, i) || !isFiniteNumber(arr[i])) throw new Error(`Invalid non-finite glTF node ${label}.`);
        }
      };
      checkVec(translation, 3, 'translation');
      checkVec(rotation, 4, 'rotation');
      checkVec(scale, 3, 'scale');
      const tx = translation ? translation[0] : 0;
      const ty = translation ? translation[1] : 0;
      const tz = translation ? translation[2] : 0;

      const qx = rotation ? rotation[0] : 0;
      const qy = rotation ? rotation[1] : 0;
      const qz = rotation ? rotation[2] : 0;
      const qw = rotation ? rotation[3] : 1;

      const sx = scale ? scale[0] : 1;
      const sy = scale ? scale[1] : 1;
      const sz = scale ? scale[2] : 1;

      // Normalize quaternion
      let qlen = Math.hypot(qx, qy, qz, qw);
      if (qlen < 1e-12) {
        qlen = 1;
      }
      const x = qx / qlen;
      const y = qy / qlen;
      const z = qz / qlen;
      const w = qw / qlen;

      const x2 = x + x, y2 = y + y, z2 = z + z;
      const xx = x * x2, xy = x * y2, xz = x * z2;
      const yy = y * y2, yz = y * z2, zz = z * z2;
      const wx = w * x2, wy = w * y2, wz = w * z2;

      return [
        (1 - (yy + zz)) * sx,
        (xy + wz) * sx,
        (xz - wy) * sx,
        0,

        (xy - wz) * sy,
        (1 - (xx + zz)) * sy,
        (yz + wx) * sy,
        0,

        (xz + wy) * sz,
        (yz - wx) * sz,
        (1 - (xx + yy)) * sz,
        0,

        tx,
        ty,
        tz,
        1
      ];
    },

    transformPoint(m, p) {
      const x = p[0], y = p[1], z = p[2];
      const rx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const ry = m[1] * x + m[5] * y + m[9] * z + m[13];
      const rz = m[2] * x + m[6] * y + m[10] * z + m[14];
      const rw = m[3] * x + m[7] * y + m[11] * z + m[15];

      if (Math.abs(rw - 1) > 1e-7 && Math.abs(rw) > 1e-12) {
        return [rx / rw, ry / rw, rz / rw];
      }
      return [rx, ry, rz];
    },

    computeNormalMatrix(m) {
      // 3x3 cofactor matrix of the upper-left 3x3 of m
      const a00 = m[0], a01 = m[4], a02 = m[8];
      const a10 = m[1], a11 = m[5], a12 = m[9];
      const a20 = m[2], a21 = m[6], a22 = m[10];

      const c00 = a11 * a22 - a12 * a21;
      const c01 = -(a10 * a22 - a12 * a20);
      const c02 = a10 * a21 - a11 * a20;

      const c10 = -(a01 * a22 - a02 * a21);
      const c11 = a00 * a22 - a02 * a20;
      const c12 = -(a00 * a21 - a01 * a20);

      const c20 = a01 * a12 - a02 * a11;
      const c21 = -(a00 * a12 - a02 * a10);
      const c22 = a00 * a11 - a01 * a10;

      // Exact inverse-transpose (M^-1)^T = cofactor(M) / det(M), preserving sign for mirrored nodes (det < 0).
      const det = a00 * c00 + a01 * c01 + a02 * c02;
      const invDet = Math.abs(det) > 1e-12 ? (1 / det) : 1;

      return [
        c00 * invDet, c10 * invDet, c20 * invDet,
        c01 * invDet, c11 * invDet, c21 * invDet,
        c02 * invDet, c12 * invDet, c22 * invDet
      ];
    },

    transformNormal(nMat, n) {
      const nx = n[0], ny = n[1], nz = n[2];
      const rx = nMat[0] * nx + nMat[3] * ny + nMat[6] * nz;
      const ry = nMat[1] * nx + nMat[4] * ny + nMat[7] * nz;
      const rz = nMat[2] * nx + nMat[5] * ny + nMat[8] * nz;

      const len = Math.hypot(rx, ry, rz);
      if (len > 1e-12) {
        return [rx / len, ry / len, rz / len];
      }
      return [0, 1, 0];
    }
  };

  // -------------------------------------------------------------
  // 4. Image Header Validation
  // -------------------------------------------------------------

  const ImageValidator = {
    inspectImage(view, offset, length, budget = null) {
      if (length < 8) return null;
      // PNG magic: 0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A
      if (view.getUint32(offset, false) === 0x89504e47 &&
          view.getUint32(offset + 4, false) === 0x0d0a1a0a) {
        if (length < 24) throw new Error('Truncated PNG image buffer.');
        // IHDR chunk length is at offset+8 (4 bytes), type at offset+12 (0x49484452)
        const ihdrLen = view.getUint32(offset + 8, false);
        if (ihdrLen !== 13) throw new Error('Invalid PNG IHDR chunk length.');
        const chunkType = view.getUint32(offset + 12, false);
        if (chunkType !== 0x49484452) throw new Error('Invalid PNG IHDR chunk.');
        const width = view.getUint32(offset + 16, false);
        const height = view.getUint32(offset + 20, false);
        if (width === 0 || height === 0) {
          throw new Error('Invalid PNG image dimensions (width and height must be > 0).');
        }
        if (width > MAX_TEXTURE_DIMENSION || height > MAX_TEXTURE_DIMENSION) {
          throw new Error(`Texture dimensions ${width}x${height} exceed limit of ${MAX_TEXTURE_DIMENSION}.`);
        }
        return { mimeType: 'image/png', width, height, byteLength: length };
      }

      // JPEG magic: 0xFFD8
      if (view.getUint16(offset, false) === 0xffd8) {
        let cur = offset + 2;
        const end = offset + length;
        while (cur + 1 < end) {
          if (budget && ++budget.steps > budget.maxSteps) {
            throw new Error('JPEG image header scan budget exceeded.');
          }
          if (view.getUint8(cur) !== 0xff) {
            throw new Error('Invalid JPEG marker.');
          }
          // Skip consecutive 0xFF fill bytes before marker code (ISO/IEC 10918-1 B.1.1.2)
          while (cur < end && view.getUint8(cur) === 0xff) {
            if (budget && ++budget.steps > budget.maxSteps) {
              throw new Error('JPEG image header scan budget exceeded.');
            }
            cur++;
          }
          if (cur >= end) break;
          const marker = view.getUint8(cur);
          cur += 1;
          if (marker === 0x00) throw new Error('Invalid JPEG marker.');
          if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
          // Standalone markers without segment length: RST0-RST7 (0xD0-0xD7), TEM (0x01), SOI (0xD8)
          if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xd8) continue;
          const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
          if (cur + 2 > end) {
            throw new Error(isSof ? 'Truncated JPEG SOF segment.' : 'Truncated JPEG segment.');
          }
          const segmentLen = view.getUint16(cur, false);
          if (segmentLen < 2) {
            throw new Error('Invalid JPEG segment length.');
          }
          // All valid JPEG SOF markers (C0..C3, C5..C7, C9..CB, CD..CF)
          if (isSof) {
            if (segmentLen < 11 || cur + segmentLen > end) {
              throw new Error('Truncated JPEG SOF segment.');
            }
            const nf = view.getUint8(cur + 7);
            if (nf < 1 || segmentLen !== 8 + 3 * nf) {
              throw new Error('Truncated JPEG SOF segment.');
            }
            const height = view.getUint16(cur + 3, false);
            const width = view.getUint16(cur + 5, false);
            if (width === 0 || height === 0) {
              throw new Error('Invalid JPEG image dimensions (width and height must be > 0).');
            }
            if (width > MAX_TEXTURE_DIMENSION || height > MAX_TEXTURE_DIMENSION) {
              throw new Error(`Texture dimensions ${width}x${height} exceed limit of ${MAX_TEXTURE_DIMENSION}.`);
            }
            return { mimeType: 'image/jpeg', width, height, byteLength: length };
          }
          if (cur + segmentLen > end) {
            throw new Error('Truncated JPEG segment.');
          }
          cur += segmentLen;
        }
        return null;
      }

      return null;
    }
  };

  // -------------------------------------------------------------
  // 5. glTF Parser & Scene Graph Flattener
  // -------------------------------------------------------------

  class GLTFParser {
    static parseGLB(buffer, options = {}) {
      if (!(buffer instanceof ArrayBuffer)) {
        throw new Error('GLB input must be an ArrayBuffer instance.');
      }
      if (buffer.byteLength < 28 || buffer.byteLength > MAX_FILE_SIZE_BYTES) {
        throw new Error(`GLB size must be between 28 bytes and ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.`);
      }

      const view = new DataView(buffer);
      const magic = view.getUint32(0, true);
      const version = view.getUint32(4, true);
      const length = view.getUint32(8, true);

      if (magic !== GLB_MAGIC) {
        throw new Error('Invalid GLB magic header: expected 0x46546c67 ("glTF").');
      }
      if (version !== 2) {
        throw new Error(`Unsupported glTF version: ${version}. Expected 2.0.`);
      }
      if (length !== buffer.byteLength) {
        throw new Error(`GLB length header mismatch: expected ${length}, received ${buffer.byteLength}.`);
      }

      let offset = 12;
      let jsonDoc = null;
      let binChunk = null;

      while (offset < buffer.byteLength) {
        if (offset + 8 > buffer.byteLength) {
          throw new Error('Truncated GLB chunk header.');
        }
        const chunkLen = view.getUint32(offset, true);
        const chunkType = view.getUint32(offset + 4, true);
        offset += 8;

        if (chunkLen % 4 !== 0 || offset + chunkLen > buffer.byteLength) {
          throw new Error('Invalid or misaligned GLB chunk size.');
        }

        if (chunkType === CHUNK_TYPE_JSON) {
          if (jsonDoc !== null || binChunk !== null) {
            throw new Error('Invalid GLB structure: JSON chunk must be first.');
          }
          if (chunkLen > MAX_JSON_SIZE_BYTES) {
            throw new Error(`JSON chunk size ${chunkLen} exceeds limit of ${MAX_JSON_SIZE_BYTES} bytes.`);
          }
          const u8 = new Uint8Array(buffer, offset, chunkLen);
          let jsonStr = '';
          if (typeof TextDecoder === 'function') {
            jsonStr = new TextDecoder('utf-8', { fatal: true }).decode(u8);
          } else {
            const codes = [];
            let i = 0;
            const flush = () => { if (codes.length) { jsonStr += String.fromCharCode.apply(null, codes); codes.length = 0; } };
            while (i < u8.length) {
              const b0 = u8[i++];
              let cp;
              if (b0 < 0x80) cp = b0;
              else if ((b0 & 0xe0) === 0xc0) {
                if (i >= u8.length) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
                const b1 = u8[i++];
                if ((b1 & 0xc0) !== 0x80) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
                cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
                if (cp < 0x80) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
              } else if ((b0 & 0xf0) === 0xe0) {
                if (i + 1 >= u8.length) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
                const b1 = u8[i++], b2 = u8[i++];
                if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
                cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
                if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
              } else if ((b0 & 0xf8) === 0xf0) {
                if (i + 2 >= u8.length) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
                const b1 = u8[i++], b2 = u8[i++], b3 = u8[i++];
                if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
                cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
                if (cp < 0x10000 || cp > 0x10ffff) throw new Error('Invalid UTF-8 in GLB JSON chunk.');
              } else {
                throw new Error('Invalid UTF-8 in GLB JSON chunk.');
              }
              if (cp <= 0xffff) codes.push(cp);
              else { const u = cp - 0x10000; codes.push(0xd800 + (u >> 10), 0xdc00 + (u & 0x3ff)); }
              if (codes.length >= 16384) flush();
            }
            flush();
          }
          jsonDoc = safeJsonParse(jsonStr.trim());
        } else if (chunkType === CHUNK_TYPE_BIN) {
          if (jsonDoc === null || binChunk !== null) {
            throw new Error('Invalid GLB structure: BIN chunk must follow JSON chunk.');
          }
          binChunk = new DataView(buffer, offset, chunkLen);
        }

        offset += chunkLen;
      }

      if (!jsonDoc) {
        throw new Error('Missing glTF JSON chunk in GLB container.');
      }

      if (jsonDoc.extensionsRequired !== undefined) {
        if (!Array.isArray(jsonDoc.extensionsRequired)) {
          throw new Error('Invalid glTF extensionsRequired: expected array.');
        }
        for (const ext of jsonDoc.extensionsRequired) {
          if (!SUPPORTED_REQUIRED_EXTENSIONS.has(ext)) {
            throw new Error(`Unsupported required extension: ${ext}`);
          }
        }
      }
      if (jsonDoc.buffers !== undefined) {
        if (!Array.isArray(jsonDoc.buffers) || jsonDoc.buffers.length > 1 || (binChunk && jsonDoc.buffers.length !== 1)) {
          throw new Error('Invalid glTF buffers: expected dense array of at most 1 embedded buffer.');
        }
        for (let bi = 0; bi < jsonDoc.buffers.length; bi++) {
          if (!Object.prototype.propertyIsEnumerable.call(jsonDoc.buffers, bi)) {
            throw new Error('Invalid glTF buffers: sparse entry.');
          }
          const bufEntry = jsonDoc.buffers[bi];
          if (!bufEntry || typeof bufEntry !== 'object' || Array.isArray(bufEntry)) {
            throw new Error('Invalid glTF buffer entry: expected plain object.');
          }
          if (bufEntry.uri !== undefined) {
            throw new Error('External buffer URIs are not permitted in offline GLB.');
          }
          if (!Number.isInteger(bufEntry.byteLength) || bufEntry.byteLength < 0 || (binChunk && bufEntry.byteLength > binChunk.byteLength)) {
            throw new Error('Invalid glTF buffer byteLength.');
          }
        }
      } else if (binChunk) {
        throw new Error('Invalid glTF buffers: missing buffer entry for binary chunk.');
      }

      return new GLTFParser(jsonDoc, binChunk, options).flatten();
    }

    constructor(doc, bin, options = {}) {
      this.doc = doc;
      this.bin = bin;
      this.options = options;
      this.visitedNodes = new Set();
      this.warnings = [];
      this._warnSet = new Set();
    }

    _addWarning(msg) {
      if (!this._warnSet.has(msg)) {
        this._warnSet.add(msg);
        this.warnings.push(msg);
      }
    }

    _accessBuffer(accessorId, expectedType, maxCount, allowNormalized = false) {
      if (!Number.isInteger(accessorId) || accessorId < 0 || !Array.isArray(this.doc.accessors) || accessorId >= this.doc.accessors.length) {
        throw new Error(`Accessor ${accessorId} not found.`);
      }
      const a = this.doc.accessors[accessorId];
      if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error(`Accessor ${accessorId} not found.`);
      if (a.sparse !== undefined) throw new Error('Sparse accessors are not supported.');
      if (!Number.isInteger(a.bufferView) || a.bufferView < 0 || !Array.isArray(this.doc.bufferViews) || a.bufferView >= this.doc.bufferViews.length) {
        throw new Error(`BufferView ${a.bufferView} not found for accessor ${accessorId}.`);
      }
      const v = this.doc.bufferViews[a.bufferView];
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`BufferView ${a.bufferView} not found for accessor ${accessorId}.`);
      if (v.buffer !== 0) {
        throw new Error('Invalid bufferView: GLB bufferView must reference buffer 0.');
      }

      const count = a.count;
      if (!Number.isInteger(count) || count < 0 || count > maxCount) {
        throw new Error(`Accessor count ${count} invalid or exceeds limit ${maxCount}.`);
      }

      const typeComponents = {
        SCALAR: 1,
        VEC2: 2,
        VEC3: 3,
        VEC4: 4,
        MAT4: 16
      };
      const numComp = typeComponents[a.type];
      if (!numComp || (expectedType && a.type !== expectedType)) {
        throw new Error(`Unexpected accessor type: ${a.type}, expected: ${expectedType}.`);
      }

      const compSizes = {
        5120: 1, // BYTE
        5121: 1, // UNSIGNED_BYTE
        5122: 2, // SHORT
        5123: 2, // UNSIGNED_SHORT
        5125: 4, // UNSIGNED_INT
        5126: 4  // FLOAT
      };
      const compSize = compSizes[a.componentType];
      if (!compSize) {
        throw new Error(`Unsupported component type: ${a.componentType}.`);
      }
      if (a.normalized !== undefined && typeof a.normalized !== 'boolean') {
        throw new Error('Invalid accessor normalized flag: expected boolean.');
      }
      if (a.normalized === true && (!allowNormalized || a.componentType === 5126 || a.componentType === 5125)) {
        throw new Error('Normalized accessor is not supported for this attribute or component type.');
      }

      const bvOffset = v.byteOffset === undefined ? 0 : v.byteOffset;
      const accOffset = a.byteOffset === undefined ? 0 : a.byteOffset;
      const bvLength = v.byteLength;
      if (!Number.isInteger(bvOffset) || bvOffset < 0) {
        throw new Error(`Invalid bufferView byteOffset: ${bvOffset}. Must be a non-negative integer.`);
      }
      if (!Number.isInteger(accOffset) || accOffset < 0) {
        throw new Error(`Invalid accessor byteOffset: ${accOffset}. Must be a non-negative integer.`);
      }
      if (!Number.isInteger(bvLength) || bvLength < 0) {
        throw new Error(`Invalid bufferView byteLength: ${bvLength}. Must be a non-negative integer.`);
      }

      const baseOffset = bvOffset + accOffset;
      const stride = v.byteStride === undefined ? (numComp * compSize) : v.byteStride;

      if (!Number.isInteger(stride) || stride < numComp * compSize || stride % compSize !== 0) {
        throw new Error('Invalid bufferView stride.');
      }

      if (!this.bin) {
        throw new Error('Binary buffer data missing for accessor lookup.');
      }

      const maxBufBytes = (Array.isArray(this.doc.buffers) && this.doc.buffers[0] && Number.isInteger(this.doc.buffers[0].byteLength))
        ? Math.min(this.bin.byteLength, this.doc.buffers[0].byteLength)
        : this.bin.byteLength;

      if (bvOffset + bvLength > maxBufBytes) {
        throw new Error('BufferView exceeds binary buffer bounds.');
      }

      const bytesNeededInView = accOffset + (count > 0 ? (count - 1) * stride + numComp * compSize : 0);
      if (bytesNeededInView > bvLength) {
        throw new Error('Accessor read exceeds bufferView byteLength bounds.');
      }

      const maxByteNeeded = baseOffset + (count > 0 ? (count - 1) * stride + numComp * compSize : 0);
      if (maxByteNeeded > maxBufBytes) {
        throw new Error('Accessor read exceeds binary buffer bounds.');
      }

      const out = new Array(count * numComp);
      let outIdx = 0;
      const normalized = a.normalized === true;

      for (let i = 0; i < count; i++) {
        const itemOffset = baseOffset + i * stride;
        for (let c = 0; c < numComp; c++) {
          const bytePos = itemOffset + c * compSize;
          let val = 0;
          switch (a.componentType) {
            case 5126: // FLOAT
              val = this.bin.getFloat32(bytePos, true);
              break;
            case 5125: // UNSIGNED_INT
              val = this.bin.getUint32(bytePos, true);
              break;
            case 5123: // UNSIGNED_SHORT
              val = this.bin.getUint16(bytePos, true);
              if (normalized) val /= 65535.0;
              break;
            case 5122: // SHORT
              val = this.bin.getInt16(bytePos, true);
              if (normalized) val = Math.max(-1.0, val / 32767.0);
              break;
            case 5121: // UNSIGNED_BYTE
              val = this.bin.getUint8(bytePos);
              if (normalized) val /= 255.0;
              break;
            case 5120: // BYTE
              val = this.bin.getInt8(bytePos);
              if (normalized) val = Math.max(-1.0, val / 127.0);
              break;
          }
          out[outIdx++] = val;
        }
      }

      return out;
    }

    _extractMaterial(matIndex) {
      if (matIndex === undefined || matIndex === null) {
        return {
          name: 'default',
          color: '#ffffff',
          baseColorFactor: [1, 1, 1, 1],
          metalness: 0.15,
          roughness: 0.42,
          emission: 0,
          unlit: false
        };
      }
      if (!Number.isInteger(matIndex) || matIndex < 0 || !Array.isArray(this.doc.materials) || matIndex >= this.doc.materials.length || !this.doc.materials[matIndex]) {
        throw new Error(`Invalid material index: ${matIndex}.`);
      }

      const mat = this.doc.materials[matIndex];
      if (!mat || typeof mat !== 'object' || Array.isArray(mat)) {
        throw new Error(`Invalid material entry at index ${matIndex}.`);
      }
      if (mat.pbrMetallicRoughness !== undefined && (!mat.pbrMetallicRoughness || typeof mat.pbrMetallicRoughness !== 'object' || Array.isArray(mat.pbrMetallicRoughness))) {
        throw new Error(`Invalid material pbrMetallicRoughness at index ${matIndex}.`);
      }
      if (mat.extensions !== undefined) {
        if (!mat.extensions || typeof mat.extensions !== 'object' || Array.isArray(mat.extensions)) {
          throw new Error(`Invalid material extensions at index ${matIndex}.`);
        }
        for (const extKey of Object.keys(mat.extensions)) {
          if (!SUPPORTED_REQUIRED_EXTENSIONS.has(extKey)) {
            throw new Error(`Unsupported material extension: ${extKey}.`);
          }
          const extVal = mat.extensions[extKey];
          if (!extVal || typeof extVal !== 'object' || Array.isArray(extVal)) {
            throw new Error(`Invalid material extension object: ${extKey}.`);
          }
        }
      }
      const pbr = mat.pbrMetallicRoughness || {};
      if (
        pbr.baseColorTexture ||
        pbr.metallicRoughnessTexture ||
        mat.normalTexture ||
        mat.occlusionTexture ||
        mat.emissiveTexture
      ) {
        this._addWarning('Embedded glTF textures/images are ignored by the untextured studio shader.');
      }
      const _isEnumProp = Object.prototype.propertyIsEnumerable;
      const isDenseVec = (arr, pred, exactLen) => {
        if (!Array.isArray(arr)) return false;
        if (exactLen !== undefined && arr.length !== exactLen) return false;
        for (let i = 0; i < arr.length; i++) {
          if (!_isEnumProp.call(arr, i)) return false;
          if (pred && !pred(arr[i])) return false;
        }
        return true;
      };
      const rawBc = pbr.baseColorFactor;
      if (rawBc !== undefined && !isDenseVec(rawBc, isFiniteNumber, 4)) {
        throw new Error('Invalid glTF material baseColorFactor: expected dense 4-element finite number array.');
      }
      if (pbr.metallicFactor !== undefined && !isFiniteNumber(pbr.metallicFactor)) {
        throw new Error('Invalid glTF material metallicFactor: expected finite number.');
      }
      if (pbr.roughnessFactor !== undefined && !isFiniteNumber(pbr.roughnessFactor)) {
        throw new Error('Invalid glTF material roughnessFactor: expected finite number.');
      }
      const clamp01 = (v, fb = 1) => isFiniteNumber(v) ? Math.max(0, Math.min(1, v)) : fb;
      const safeBcf = rawBc !== undefined
        ? [clamp01(rawBc[0], 1), clamp01(rawBc[1], 1), clamp01(rawBc[2], 1), clamp01(rawBc[3], 1)]
        : [1, 1, 1, 1];
      const metalness = pbr.metallicFactor !== undefined ? Math.max(0, Math.min(1, pbr.metallicFactor)) : 1.0;
      let roughness = 1.0;
      if (pbr.roughnessFactor !== undefined) {
        roughness = Math.max(0.08, Math.min(1, pbr.roughnessFactor));
        if (pbr.roughnessFactor < 0.08) {
          this._addWarning(`glTF material roughnessFactor ${pbr.roughnessFactor} was clamped to studio minimum 0.08.`);
        } else if (pbr.roughnessFactor > 1) {
          this._addWarning(`glTF material roughnessFactor ${pbr.roughnessFactor} was clamped to maximum 1.`);
        }
      }

      const rawEf = mat.emissiveFactor;
      if (rawEf !== undefined && !isDenseVec(rawEf, isFiniteNumber, 3)) {
        throw new Error('Invalid glTF material emissiveFactor: expected dense 3-element finite number array.');
      }
      const ef0 = rawEf !== undefined ? clamp01(rawEf[0], 0) : 0;
      const ef1 = rawEf !== undefined ? clamp01(rawEf[1], 0) : 0;
      const ef2 = rawEf !== undefined ? clamp01(rawEf[2], 0) : 0;
      let emission = Math.min(3, Math.max(0, Math.hypot(ef0, ef1, ef2)));

      if ((mat.alphaMode && mat.alphaMode !== 'OPAQUE') || safeBcf[3] < 1) {
        this._addWarning('Translucent/masked glTF alphaMode or baseColorFactor alpha < 1 is rendered opaque by the studio shader.');
      }

      const unlit = !!(mat.extensions?.KHR_materials_unlit);
      if (unlit) {
        emission = 1.0;
      }

      return {
        name: sanitizeString(mat.name || `material-${matIndex}`),
        color: rgbToHex(safeBcf.slice(0, 3)),
        baseColorFactor: safeBcf,
        metalness,
        roughness,
        emission,
        unlit
      };
    }

    flatten() {
      const _isEnumProp = Object.prototype.propertyIsEnumerable;
      const isDenseArr = (arr, pred, exactLen) => {
        if (!Array.isArray(arr)) return false;
        if (exactLen !== undefined && arr.length !== exactLen) return false;
        for (let i = 0; i < arr.length; i++) {
          if (!_isEnumProp.call(arr, i)) return false;
          if (pred && !pred(arr[i])) return false;
        }
        return true;
      };
      if (this.doc.extensionsRequired !== undefined) {
        if (!Array.isArray(this.doc.extensionsRequired)) {
          throw new Error('Invalid glTF extensionsRequired: expected array.');
        }
        for (const ext of this.doc.extensionsRequired) {
          if (!SUPPORTED_REQUIRED_EXTENSIONS.has(ext)) {
            throw new Error(`Unsupported required extension: ${ext}`);
          }
        }
      }
      if (this.doc.buffers !== undefined) {
        if (!Array.isArray(this.doc.buffers) || this.doc.buffers.length > 1 || (this.bin && this.doc.buffers.length !== 1)) {
          throw new Error('Invalid glTF buffers: expected dense array of at most 1 embedded buffer.');
        }
        for (let bi = 0; bi < this.doc.buffers.length; bi++) {
          if (!_isEnumProp.call(this.doc.buffers, bi)) {
            throw new Error('Invalid glTF buffers: sparse entry.');
          }
          const bufEntry = this.doc.buffers[bi];
          if (!bufEntry || typeof bufEntry !== 'object' || Array.isArray(bufEntry)) {
            throw new Error('Invalid glTF buffer entry: expected plain object.');
          }
          if (bufEntry.uri !== undefined) {
            throw new Error('External buffer URIs are not permitted in offline GLB.');
          }
          if (!Number.isInteger(bufEntry.byteLength) || bufEntry.byteLength < 0 || (this.bin && bufEntry.byteLength > this.bin.byteLength)) {
            throw new Error('Invalid glTF buffer byteLength.');
          }
        }
      } else if (this.bin) {
        throw new Error('Invalid glTF buffers: missing buffer entry for binary chunk.');
      }
      if (this.doc.scene !== undefined) {
        if (!Number.isInteger(this.doc.scene) || this.doc.scene < 0 || !Array.isArray(this.doc.scenes) || this.doc.scene >= this.doc.scenes.length) {
          throw new Error(`Invalid glTF scene index: ${this.doc.scene}.`);
        }
      }
      const activeSceneIdx = this.doc.scene === undefined ? 0 : this.doc.scene;
      const scene = Array.isArray(this.doc.scenes) ? this.doc.scenes[activeSceneIdx] : null;
      if (!scene || typeof scene !== 'object' || Array.isArray(scene)) {
        throw new Error('No scene defined in glTF document.');
      }

      if (!isDenseArr(scene.nodes, v => Number.isInteger(v) && v >= 0) || scene.nodes.length === 0) {
        throw new Error('Scene contains no valid dense root nodes.');
      }
      const rootNodeIndices = scene.nodes;

      const primitiveRecords = [];
      const distinctMaterialIndices = new Set();
      let totalTriangles = 0;
      let totalVertices = 0;

      const MAX_IMAGES = 256;
      const ALLOWED_IMG_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/x-png', 'image/pjpeg']);
      const mimeFamily = (m) => (m === 'image/png' || m === 'image/x-png') ? 'png' : 'jpeg';
      const decodeBase64Pure = (b64) => {
        const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        const lut = new Int16Array(128).fill(-1);
        for (let k = 0; k < 64; k++) lut[alpha.charCodeAt(k)] = k;
        const pad = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
        const outLen = ((b64.length * 3) >> 2) - pad;
        const out = new Uint8Array(outLen);
        let j = 0;
        for (let i = 0; i < b64.length; i += 4) {
          const a = lut[b64.charCodeAt(i)];
          const b = lut[b64.charCodeAt(i + 1)];
          const c = b64.charCodeAt(i + 2) === 61 ? 0 : lut[b64.charCodeAt(i + 2)];
          const d = b64.charCodeAt(i + 3) === 61 ? 0 : lut[b64.charCodeAt(i + 3)];
          const v = (a << 18) | (b << 12) | (c << 6) | d;
          if (j < outLen) out[j++] = (v >> 16) & 255;
          if (j < outLen) out[j++] = (v >> 8) & 255;
          if (j < outLen) out[j++] = v & 255;
        }
        return out;
      };
      const imageScanBudget = { steps: 0, maxSteps: MAX_FILE_SIZE_BYTES };
      const dataUriDecodeBudget = { bytes: 0, maxBytes: 16 * 1024 * 1024 };
      const seenRawUris = new Map();
      const validatedDataUris = new Map();
      if (this.doc.images !== undefined) {
        if (!Array.isArray(this.doc.images)) {
          throw new Error('Invalid glTF images: expected array.');
        }
        if (this.doc.images.length > MAX_IMAGES) {
          throw new Error(`Image count ${this.doc.images.length} exceeds limit of ${MAX_IMAGES}.`);
        }
        if (this.doc.images.length > 0) {
          this._addWarning('Embedded glTF textures/images are ignored by the untextured studio shader.');
        }
        const validatedRanges = new Map();
        for (const img of this.doc.images) {
          if (!img || typeof img !== 'object' || Array.isArray(img)) {
            throw new Error('Invalid glTF image entry: expected object.');
          }
          if (img.bufferView === undefined && img.uri === undefined) {
            throw new Error('Invalid glTF image entry: missing bufferView or uri.');
          }
          const declFam = img.mimeType !== undefined ? (() => {
            if (typeof img.mimeType !== 'string' || !ALLOWED_IMG_MIMES.has(img.mimeType.toLowerCase())) {
              throw new Error('Unsupported image mimeType: only PNG and JPEG are permitted.');
            }
            return mimeFamily(img.mimeType.toLowerCase());
          })() : null;
          let bvDetFam = null;
          if (img.bufferView !== undefined) {
            if (
              !Number.isInteger(img.bufferView) ||
              img.bufferView < 0 ||
              !this.bin ||
              !Array.isArray(this.doc.bufferViews) ||
              !this.doc.bufferViews[img.bufferView]
            ) {
              throw new Error('Invalid or out-of-bounds image bufferView.');
            }
            const bv = this.doc.bufferViews[img.bufferView];
            if (bv.buffer !== 0) {
              throw new Error('Invalid bufferView: GLB bufferView must reference buffer 0.');
            }
            const bvOffset = bv.byteOffset === undefined ? 0 : bv.byteOffset;
            const bvLen = bv.byteLength;
            const maxImgBytes = (Array.isArray(this.doc.buffers) && this.doc.buffers[0] && Number.isInteger(this.doc.buffers[0].byteLength))
              ? Math.min(this.bin.byteLength, this.doc.buffers[0].byteLength)
              : this.bin.byteLength;
            if (
              !Number.isInteger(bvOffset) || bvOffset < 0 ||
              !Number.isInteger(bvLen) || bvLen < 0 ||
              bvOffset + bvLen > maxImgBytes
            ) {
              throw new Error('Invalid or out-of-bounds image bufferView.');
            }
            const rangeKey = `${bvOffset}:${bvLen}`;
            let detBvMime = validatedRanges.get(rangeKey);
            if (!detBvMime) {
              const det = ImageValidator.inspectImage(this.bin, bvOffset, bvLen, imageScanBudget);
              if (!det || !det.mimeType) {
                throw new Error('Invalid or unrecognized embedded raster image signature.');
              }
              detBvMime = det.mimeType;
              validatedRanges.set(rangeKey, detBvMime);
            }
            bvDetFam = mimeFamily(detBvMime);
            if (declFam && bvDetFam !== declFam) {
              throw new Error('Embedded image bufferView signature does not match declared image.mimeType.');
            }
          }
          let uriDetFam = null;
          if (img.uri !== undefined) {
            if (typeof img.uri !== 'string') {
              throw new Error('Invalid image uri: expected string.');
            }
            if (img.uri.length > 16 * 1024 * 1024) {
              throw new Error('Embedded image data URI exceeds 16 MB limit.');
            }
            const cachedRaw = seenRawUris.get(img.uri);
            if (cachedRaw) {
              uriDetFam = mimeFamily(cachedRaw.detectedMime);
              if (declFam && (declFam !== cachedRaw.family || declFam !== uriDetFam)) {
                throw new Error('Embedded image data URI MIME type does not match declared image.mimeType.');
              }
            } else {
              const trimAsciiSpace = (str) => {
                let sIdx = 0, eIdx = str.length;
                while (sIdx < eIdx && str.charCodeAt(sIdx) === 32) sIdx++;
                while (eIdx > sIdx && str.charCodeAt(eIdx - 1) === 32) eIdx--;
                return (sIdx === 0 && eIdx === str.length) ? str : str.slice(sIdx, eIdx);
              };
              const commaIdx = img.uri.indexOf(',');
              const rawHeader = commaIdx >= 0 ? img.uri.slice(0, commaIdx) : img.uri;
              if (rawHeader.length > 256) {
                throw new Error('Invalid embedded image data URI: header exceeds 256 byte limit.');
              }
              if (/[\x00-\x1f\x7f-\x9f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/.test(rawHeader)) {
                throw new Error('Only embedded raster image data: URIs are permitted in offline GLB.');
              }
              const trimmedHeader = trimAsciiSpace(rawHeader);
              if (trimmedHeader.slice(0, 5).toLowerCase() !== 'data:') {
                throw new Error('Only embedded raster image data: URIs are permitted in offline GLB.');
              }
              if (commaIdx < 0) {
                throw new Error('Invalid embedded image data URI: missing comma separator.');
              }
              const meta = trimmedHeader.slice(5);
              const parts = meta.toLowerCase().split(';').map(trimAsciiSpace);
              if (parts.some((p, idx) => idx > 0 && p === '')) {
                throw new Error('Invalid embedded image data URI: empty parameter.');
              }
              if (parts[0] === 'base64') {
                throw new Error('Invalid embedded image data URI: missing raster image MIME type.');
              }
              const b64Idx = parts.indexOf('base64');
              if (b64Idx > 0 && b64Idx !== parts.length - 1) {
                throw new Error('Invalid embedded image data URI: malformed base64 parameter.');
              }
              const isBase64 = parts.length > 1 && parts[parts.length - 1] === 'base64';
              const paramEnd = isBase64 ? parts.length - 1 : parts.length;
              let seenCharset = false;
              for (let pi = 1; pi < paramEnd; pi++) {
                if (!/^charset=[a-z0-9._-]+$/i.test(parts[pi])) {
                  throw new Error('Invalid embedded image data URI: unsupported MIME parameter.');
                }
                if (seenCharset) {
                  throw new Error('Invalid embedded image data URI: duplicate charset parameter.');
                }
                seenCharset = true;
              }
              const mime = parts[0];
              if (!ALLOWED_IMG_MIMES.has(mime)) {
                throw new Error(`Unsupported embedded image MIME type: ${mime || 'empty'}.`);
              }
              const uriFam = mimeFamily(mime);
              if (declFam && uriFam !== declFam) {
                throw new Error('Embedded image data URI MIME type does not match declared image.mimeType.');
              }
              const payload = img.uri.slice(commaIdx + 1);
              const dedupKey = `${trimmedHeader.toLowerCase()},${payload}`;
              const cachedDet = validatedDataUris.get(dedupKey);
              if (cachedDet) {
                uriDetFam = mimeFamily(cachedDet);
                seenRawUris.set(img.uri, { family: uriFam, detectedMime: cachedDet });
                if (declFam && declFam !== uriDetFam) {
                  throw new Error('Embedded image data URI signature does not match declared image.mimeType.');
                }
              } else {
                let bytes = null;
                if (isBase64) {
                  const b64Clean = payload.replace(/[\t\n\f\r ]+/g, '');
                  if (b64Clean.length === 0 || b64Clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64Clean)) {
                    throw new Error('Invalid base64 payload in embedded image data URI.');
                  }
                  if (b64Clean.endsWith('==') && !/[AQgw]==$/.test(b64Clean)) {
                    throw new Error('Invalid base64 padding bits in embedded image data URI.');
                  }
                  if (!b64Clean.endsWith('==') && b64Clean.endsWith('=') && !/[AEIMQUYcgkosw048]=$/.test(b64Clean)) {
                    throw new Error('Invalid base64 padding bits in embedded image data URI.');
                  }
                  const estBytes = Math.floor((b64Clean.length * 3) / 4);
                  dataUriDecodeBudget.bytes += estBytes;
                  if (dataUriDecodeBudget.bytes > dataUriDecodeBudget.maxBytes) {
                    throw new Error('Embedded image data URI decoded byte budget exceeded.');
                  }
                  if (typeof Buffer === 'function') {
                    const b = Buffer.from(b64Clean, 'base64');
                    bytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
                  } else if (typeof atob === 'function') {
                    const binStr = atob(b64Clean);
                    bytes = new Uint8Array(binStr.length);
                    for (let k = 0; k < binStr.length; k++) bytes[k] = binStr.charCodeAt(k);
                  } else {
                    bytes = decodeBase64Pure(b64Clean);
                  }
                } else {
                  const outBuf = new Uint8Array(payload.length);
                  let outLen = 0;
                  for (let k = 0; k < payload.length; k++) {
                    const ch = payload.charCodeAt(k);
                    if (ch > 0x7f) {
                      throw new Error('Invalid non-ASCII character in percent-encoded embedded image data URI.');
                    }
                    if (ch === 37) {
                      if (k + 2 >= payload.length) throw new Error('Invalid percent-encoding in embedded image data URI.');
                      const h1 = payload.charCodeAt(k + 1), h2 = payload.charCodeAt(k + 2);
                      const hexVal = (c) => (c >= 48 && c <= 57 ? c - 48 : (c >= 65 && c <= 70 ? c - 55 : (c >= 97 && c <= 102 ? c - 87 : -1)));
                      const v1 = hexVal(h1), v2 = hexVal(h2);
                      if (v1 < 0 || v2 < 0) throw new Error('Invalid percent-encoding in embedded image data URI.');
                      outBuf[outLen++] = (v1 << 4) | v2;
                      k += 2;
                    } else {
                      outBuf[outLen++] = ch;
                    }
                    if (dataUriDecodeBudget.bytes + outLen > dataUriDecodeBudget.maxBytes) {
                      throw new Error('Embedded image data URI decoded byte budget exceeded.');
                    }
                  }
                  dataUriDecodeBudget.bytes += outLen;
                  bytes = outBuf.subarray(0, outLen);
                }
                if (!bytes || bytes.byteLength === 0) {
                  throw new Error('Invalid or unrecognized embedded raster image signature.');
                }
                const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
                const detected = ImageValidator.inspectImage(dv, 0, dv.byteLength, imageScanBudget);
                if (!detected || !detected.mimeType) {
                  throw new Error('Invalid or unrecognized embedded raster image signature.');
                }
                uriDetFam = mimeFamily(detected.mimeType);
                if (uriDetFam !== uriFam || (declFam && uriDetFam !== declFam)) {
                  throw new Error('Embedded image data URI signature does not match declared MIME type.');
                }
                validatedDataUris.set(dedupKey, detected.mimeType);
                seenRawUris.set(img.uri, { family: uriFam, detectedMime: detected.mimeType });
              }
            }
          }
          if (bvDetFam && uriDetFam && bvDetFam !== uriDetFam) {
            throw new Error('Embedded image bufferView and data URI signatures do not match.');
          }
        }
      }

      const traverse = (nodeIndex, parentWorldMatrix, depth) => {
        if (depth > MAX_NODE_DEPTH) {
          throw new Error(`Node hierarchy exceeds maximum depth of ${MAX_NODE_DEPTH}.`);
        }
        if (this.visitedNodes.has(nodeIndex)) {
          throw new Error(`Cyclic node hierarchy detected at node ${nodeIndex}.`);
        }
        if (this.visitedNodes.size >= MAX_NODE_COUNT) {
          throw new Error(`Scene exceeds maximum node count of ${MAX_NODE_COUNT}.`);
        }

        this.visitedNodes.add(nodeIndex);
        if (!Number.isInteger(nodeIndex) || nodeIndex < 0 || !Array.isArray(this.doc.nodes) || nodeIndex >= this.doc.nodes.length) {
          throw new Error(`Invalid node index: ${nodeIndex}.`);
        }
        const node = this.doc.nodes[nodeIndex];
        if (!node || typeof node !== 'object' || Array.isArray(node)) {
          throw new Error(`Invalid node entry at index ${nodeIndex}.`);
        }

        let localMatrix;
        if (node.matrix !== undefined) {
          if (!isDenseArr(node.matrix, isFiniteNumber, 16)) {
            throw new Error(`Invalid non-finite matrix at node ${nodeIndex}.`);
          }
          localMatrix = node.matrix.slice();
        } else {
          localMatrix = Matrix4.fromTRS(node.translation, node.rotation, node.scale);
        }

        const worldMatrix = Matrix4.multiply(parentWorldMatrix, localMatrix);
        const normalMatrix = Matrix4.computeNormalMatrix(worldMatrix);
        const detWorld =
          worldMatrix[0] * (worldMatrix[5] * worldMatrix[10] - worldMatrix[9] * worldMatrix[6]) -
          worldMatrix[4] * (worldMatrix[1] * worldMatrix[10] - worldMatrix[9] * worldMatrix[2]) +
          worldMatrix[8] * (worldMatrix[1] * worldMatrix[6] - worldMatrix[5] * worldMatrix[2]);
        const mirrored = detWorld < 0;

        if (node.mesh !== undefined) {
          if (!Number.isInteger(node.mesh) || node.mesh < 0 || !Array.isArray(this.doc.meshes) || node.mesh >= this.doc.meshes.length || !this.doc.meshes[node.mesh] || typeof this.doc.meshes[node.mesh] !== 'object' || Array.isArray(this.doc.meshes[node.mesh])) {
            throw new Error(`Invalid mesh index: ${node.mesh}.`);
          }
          const mesh = this.doc.meshes[node.mesh];
          if (!isDenseArr(mesh.primitives, p => p && typeof p === 'object' && !Array.isArray(p))) {
            throw new Error(`Invalid mesh primitives at mesh ${node.mesh}.`);
          }
          const primitives = mesh.primitives;

          for (const prim of primitives) {
            if (prim.extensions !== undefined && (!prim.extensions || typeof prim.extensions !== 'object' || Array.isArray(prim.extensions) || Object.keys(prim.extensions).length > 0)) {
              throw new Error('Unsupported primitive extension.');
            }
            if (prim.targets !== undefined && (!Array.isArray(prim.targets) || prim.targets.length > 0)) {
              throw new Error('Morph targets are not supported.');
            }
            if (!prim.attributes || typeof prim.attributes !== 'object' || Array.isArray(prim.attributes)) {
              throw new Error('Primitive missing valid attributes object.');
            }
            if (prim.material === null) {
              throw new Error('Invalid material index: null.');
            }
            const mode = prim.mode === undefined ? 4 : prim.mode; // 4 = TRIANGLES
            if (mode !== 4) {
              throw new Error(`Unsupported primitive mode: ${mode}. Only TRIANGLES (4) supported.`);
            }

            const posAccessor = prim.attributes.POSITION;
            if (posAccessor === undefined) {
              throw new Error('Primitive missing required POSITION attribute.');
            }

            const rawPositions = this._accessBuffer(posAccessor, 'VEC3', MAX_TOTAL_VERTICES);
            for (let i = 0; i < rawPositions.length; i++) {
              if (!Number.isFinite(rawPositions[i])) {
                throw new Error(`Primitive POSITION contains non-finite coordinate at float index ${i}.`);
              }
            }
            const vertexCount = rawPositions.length / 3;
            if (vertexCount < 3) {
              throw new Error('Primitive must contain at least 3 vertices.');
            }

            // Normal attribute
            let rawNormals = null;
            if (prim.attributes?.NORMAL !== undefined) {
              rawNormals = this._accessBuffer(prim.attributes.NORMAL, 'VEC3', MAX_TOTAL_VERTICES);
              if (rawNormals.length !== rawPositions.length) {
                throw new Error('Primitive NORMAL attribute length mismatch.');
              }
              for (let ni = 0; ni < rawNormals.length; ni++) {
                if (!Number.isFinite(rawNormals[ni])) {
                  throw new Error('Invalid normals.');
                }
              }
            }

            // Indices (glTF 2.0 §3.7.2.1: must use unsigned integer componentType 5121/5123/5125)
            let rawIndices = null;
            if (prim.indices !== undefined) {
              const idxAccessor = this.doc.accessors?.[prim.indices];
              if (!idxAccessor) {
                throw new Error(`Accessor ${prim.indices} not found.`);
              }
              if (idxAccessor.componentType !== 5121 && idxAccessor.componentType !== 5123 && idxAccessor.componentType !== 5125) {
                throw new Error(`Primitive indices must use unsigned integer componentType (5121, 5123, or 5125), got ${idxAccessor.componentType}.`);
              }
              rawIndices = this._accessBuffer(prim.indices, 'SCALAR', MAX_TOTAL_TRIANGLES * 3);
              if (rawIndices.length % 3 !== 0) {
                throw new Error('Primitive index count must be divisible by 3.');
              }
              for (let i = 0; i < rawIndices.length; i++) {
                if (!Number.isInteger(rawIndices[i]) || rawIndices[i] < 0 || rawIndices[i] >= vertexCount) {
                  throw new Error(`Primitive index ${rawIndices[i]} out of range [0, ${vertexCount - 1}].`);
                }
              }
            } else {
              if (vertexCount % 3 !== 0) {
                throw new Error('Non-indexed TRIANGLES primitive vertex count must be divisible by 3.');
              }
              rawIndices = new Array(vertexCount);
              for (let i = 0; i < vertexCount; i++) rawIndices[i] = i;
            }

            // Generate normals if missing
            if (!rawNormals) {
              rawNormals = new Array(vertexCount * 3).fill(0);
              for (let i = 0; i < rawIndices.length; i += 3) {
                const ia = rawIndices[i] * 3;
                const ib = rawIndices[i + 1] * 3;
                const ic = rawIndices[i + 2] * 3;

                const ax = rawPositions[ia], ay = rawPositions[ia + 1], az = rawPositions[ia + 2];
                const bx = rawPositions[ib], by = rawPositions[ib + 1], bz = rawPositions[ib + 2];
                const cx = rawPositions[ic], cy = rawPositions[ic + 1], cz = rawPositions[ic + 2];

                const abx = bx - ax, aby = by - ay, abz = bz - az;
                const acx = cx - ax, acy = cy - ay, acz = cz - az;

                const fnx = aby * acz - abz * acy;
                const fny = abz * acx - abx * acz;
                const fnz = abx * acy - aby * acx;

                rawNormals[ia] += fnx; rawNormals[ia + 1] += fny; rawNormals[ia + 2] += fnz;
                rawNormals[ib] += fnx; rawNormals[ib + 1] += fny; rawNormals[ib + 2] += fnz;
                rawNormals[ic] += fnx; rawNormals[ic + 1] += fny; rawNormals[ic + 2] += fnz;
              }
            }

            // Transform positions and normals to world coordinates
            const worldPositions = new Array(vertexCount * 3);
            const worldNormals = new Array(vertexCount * 3);

            for (let v = 0; v < vertexCount; v++) {
              const vi = v * 3;
              const tp = Matrix4.transformPoint(worldMatrix, [rawPositions[vi], rawPositions[vi + 1], rawPositions[vi + 2]]);
              const tn = Matrix4.transformNormal(normalMatrix, [rawNormals[vi], rawNormals[vi + 1], rawNormals[vi + 2]]);

              worldPositions[vi] = tp[0];
              worldPositions[vi + 1] = tp[1];
              worldPositions[vi + 2] = tp[2];

              worldNormals[vi] = tn[0];
              worldNormals[vi + 1] = tn[1];
              worldNormals[vi + 2] = tn[2];
            }

            const material = this._extractMaterial(prim.material);
            distinctMaterialIndices.add(prim.material === undefined || prim.material === null ? -1 : prim.material);

            primitiveRecords.push({
              positions: worldPositions,
              normals: worldNormals,
              indices: rawIndices,
              material,
              mirrored
            });

            totalVertices += vertexCount;
            totalTriangles += rawIndices.length / 3;

            if (totalVertices > MAX_TOTAL_VERTICES) {
              throw new Error(`Total scene vertex count ${totalVertices} exceeds limit of ${MAX_TOTAL_VERTICES}.`);
            }
            if (totalTriangles > MAX_TOTAL_TRIANGLES) {
              throw new Error(`Total scene triangle count ${totalTriangles} exceeds limit of ${MAX_TOTAL_TRIANGLES}.`);
            }
          }
        }

        if (node.children !== undefined) {
          if (!isDenseArr(node.children, v => Number.isInteger(v) && v >= 0)) {
            throw new Error(`Invalid node.children array at node ${nodeIndex}.`);
          }
          for (const childIdx of node.children) {
            traverse(childIdx, worldMatrix, depth + 1);
          }
        }
      };

      const rootMatrix = Matrix4.identity();
      for (const rootIdx of rootNodeIndices) {
        traverse(rootIdx, rootMatrix, 0);
      }

      if (primitiveRecords.length === 0) {
        throw new Error('glTF scene contains no renderable mesh primitives.');
      }

      // Calculate collective bounding box
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

      for (const rec of primitiveRecords) {
        const p = rec.positions;
        for (let i = 0; i < p.length; i += 3) {
          if (p[i] < minX) minX = p[i];
          if (p[i] > maxX) maxX = p[i];
          if (p[i + 1] < minY) minY = p[i + 1];
          if (p[i + 1] > maxY) maxY = p[i + 1];
          if (p[i + 2] < minZ) minZ = p[i + 2];
          if (p[i + 2] > maxZ) maxZ = p[i + 2];
        }
      }

      const extX = maxX - minX;
      const extY = maxY - minY;
      const extZ = maxZ - minZ;
      const maxExt = Math.max(extX, extY, extZ);

      if (maxExt < 1e-12 || !Number.isFinite(maxExt)) {
        throw new Error('Degenerate bounding extents for imported glTF model.');
      }

      // Assemble unified interleaved vertices [x, y, z, nx, ny, nz] and remapped indices
      const compositeVertices = [];
      const compositeIndices = [];
      let currentVertexOffset = 0;

      for (const rec of primitiveRecords) {
        const p = rec.positions;
        const n = rec.normals;
        const count = p.length / 3;

        for (let i = 0; i < count; i++) {
          const pi = i * 3;
          // Normalize to [-1, 1] matching Dimension standard coordinate volume
          const normX = ((p[pi] - minX) / maxExt) * 2 - (extX / maxExt);
          const normY = ((p[pi + 1] - minY) / maxExt) * 2 - (extY / maxExt);
          const normZ = ((p[pi + 2] - minZ) / maxExt) * 2 - (extZ / maxExt);

          compositeVertices.push(normX, normY, normZ, n[pi], n[pi + 1], n[pi + 2]);
        }

        for (let i = 0; i < rec.indices.length; i += 3) {
          const i0 = rec.indices[i] + currentVertexOffset;
          const i1 = rec.indices[i + 1] + currentVertexOffset;
          const i2 = rec.indices[i + 2] + currentVertexOffset;
          // Per glTF 2.0 §3.7.4, reverse triangle winding under negative-determinant transforms.
          if (rec.mirrored) {
            compositeIndices.push(i0, i2, i1);
          } else {
            compositeIndices.push(i0, i1, i2);
          }
        }

        currentVertexOffset += count;
      }

      if (compositeVertices.length > 360000 || compositeIndices.length > 180000) {
        throw new Error(`Assembled composite mesh (${compositeVertices.length} floats, ${compositeIndices.length} indices) exceeds downstream consumer limits (360000 floats, 180000 indices).`);
      }

      // Primary material from the first primitive
      const primaryMat = primitiveRecords[0].material;
      if (primitiveRecords.length > 1 && distinctMaterialIndices.size > 1) {
        this._addWarning('Multi-material composite GLB uses primitive 0 material across assembled geometry.');
      }

      const sanitizeExtrasValue = (val, depth = 0) => {
        if (depth > 4) return undefined;
        if (val === null || typeof val === 'boolean') return val;
        if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
        if (typeof val === 'string') return val.slice(0, 256);
        if (Array.isArray(val)) {
          return val.slice(0, 64).map(item => sanitizeExtrasValue(item, depth + 1)).filter(v => v !== undefined);
        }
        if (typeof val === 'object') {
          const out = Object.create(null);
          const keys = Object.keys(val).slice(0, 32);
          for (const k of keys) {
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            const sv = sanitizeExtrasValue(val[k], depth + 1);
            if (sv !== undefined) out[k] = sv;
          }
          return out;
        }
        return undefined;
      };

      const rawZephyrExtras = (this.doc.extras && typeof this.doc.extras.zephyr === 'object' && this.doc.extras.zephyr !== null && !Array.isArray(this.doc.extras.zephyr))
        ? this.doc.extras.zephyr
        : ((this.doc.asset && this.doc.asset.extras && typeof this.doc.asset.extras.zephyr === 'object' && this.doc.asset.extras.zephyr !== null && !Array.isArray(this.doc.asset.extras.zephyr))
          ? this.doc.asset.extras.zephyr
          : null);

      const result = {
        mesh: {
          vertices: compositeVertices,
          indices: compositeIndices
        },
        color: primaryMat.color,
        metalness: primaryMat.metalness,
        roughness: primaryMat.roughness,
        emission: primaryMat.emission,
        submeshes: primitiveRecords.map(r => ({
          triangleCount: r.indices.length / 3,
          material: r.material
        })),
        bounds: {
          min: [minX, minY, minZ],
          max: [maxX, maxY, maxZ],
          extents: [extX, extY, extZ]
        },
        stats: {
          nodesTraversed: this.visitedNodes.size,
          primitiveCount: primitiveRecords.length,
          totalVertices,
          totalTriangles
        },
        warnings: this.warnings.slice()
      };

      if (rawZephyrExtras) {
        const cleanZephyr = sanitizeExtrasValue(rawZephyrExtras, 0);
        if (cleanZephyr && typeof cleanZephyr === 'object') {
          const safeExtras = Object.create(null);
          safeExtras.zephyr = cleanZephyr;
          result.extras = safeExtras;
        }
      }

      return result;
    }
  }

  return {
    Matrix4,
    ImageValidator,
    GLTFParser,
    safeJsonParse,
    sanitizeString,
    parseGLB: GLTFParser.parseGLB
  };
});
