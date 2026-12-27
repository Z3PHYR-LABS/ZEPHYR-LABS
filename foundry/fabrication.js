/**
 * Zephyr Foundry — Multi-Format Fabrication & Manufacturing Engine
 *
 * Implements offline, zero-dependency fabrication exports and verification:
 * - 3MF (3D Manufacturing Format) OPC PKZip container generation and independent topology parser
 * - 2-Manifold half-edge topology, winding, and divergence theorem volume audit
 * - Parametric OpenSCAD (.scad) with modular CSG hierarchy and caliper scale
 * - Parametric Python (CadQuery / build123d) executable script generation
 * - KiCad EDA (.kicad_pcb) S-expression layout with Edge.Cuts, keepouts, and footprints
 * - Binary glTF 2.0 (.glb) multi-part PBR assembly export
 * - Caliper physical shrinkage scaling and 20mm stepped calibration coupon
 *
 * License: MIT
 */

'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FoundryFabrication = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // -------------------------------------------------------------
  // 1. Math, Geometry, and Vector Utilities
  // -------------------------------------------------------------

  const EPSILON = 1e-5;
  const MAX_ZIP_ENTRY_BYTES = 16 * 1024 * 1024;
  const MAX_ZIP_TOTAL_BYTES = 32 * 1024 * 1024;
  const MAX_ZIP_ENTRIES = 1024;
  const MIN_CALIPER_SCALE = 0.8;
  const MAX_CALIPER_SCALE = 1.2;

  function isFiniteNumber(x) {
    return typeof x === 'number' && Number.isFinite(x);
  }

  function resolveCaliperScale(rawScale) {
    if (!rawScale) return { x: 1, y: 1, z: 1 };
    const out = {};
    for (const axis of ['x', 'y', 'z']) {
      const v = rawScale[axis];
      if (v === undefined) {
        out[axis] = 1;
      } else if (!isFiniteNumber(v) || v < MIN_CALIPER_SCALE || v > MAX_CALIPER_SCALE) {
        throw new Error(`Invalid caliperScale.${axis}: ${v}. Must be a finite number within [${MIN_CALIPER_SCALE}, ${MAX_CALIPER_SCALE}].`);
      } else {
        out[axis] = v;
      }
    }
    return out;
  }

  function sub(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function qKey(p, eps = EPSILON) {
    return `${Math.round(p[0] / eps)},${Math.round(p[1] / eps)},${Math.round(p[2] / eps)}`;
  }

  const SAFE_IDENTIFIER_RE = /^[a-zA-Z0-9 _.-]{1,64}$/;

  function sanitizeIdentifier(value, fallback = 'Classic ESP32 DevKit', invalidFallback = 'CustomBoard') {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    if (!SAFE_IDENTIFIER_RE.test(trimmed)) return invalidFallback;
    return trimmed;
  }

  function escapeXml(value, fallback = '') {
    const s = (typeof value === 'string' && value.length > 0) ? value : fallback;
    return s
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  // -------------------------------------------------------------
  // 2. Pure JavaScript CRC32 & ZIP Packaging
  // -------------------------------------------------------------

  const CRC_TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[n] = c >>> 0;
  }

  function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
      c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function encodeUTF8(str) {
    return new TextEncoder().encode(str);
  }

  function decodeUTF8(buf) {
    return new TextDecoder('utf-8', { fatal: false }).decode(buf);
  }

  /**
   * Constructs a standard, zero-dependency uncompressed (Method 0) ZIP archive.
   * Fully compliant with PKWARE specification and 3MF OPC packaging rules.
   */
  function createZip(files) {
    let totalSize = 0;
    const fileEntries = [];

    for (const f of files) {
      const nameBytes = encodeUTF8(f.name);
      const dataBytes = (typeof f.data === 'string')
        ? encodeUTF8(f.data)
        : (f.data instanceof Uint8Array ? f.data : Buffer.isBuffer(f.data) ? new Uint8Array(f.data) : new Uint8Array(f.data));
      const checksum = crc32(dataBytes);

      fileEntries.push({
        name: f.name,
        nameBytes,
        dataBytes,
        crc: checksum,
        size: dataBytes.length
      });

      // 30 bytes local header + filename + data
      totalSize += 30 + nameBytes.length + dataBytes.length;
      // 46 bytes central directory header + filename
      totalSize += 46 + nameBytes.length;
    }
    // 22 bytes end of central directory record
    totalSize += 22;

    const outBuf = new Uint8Array(totalSize);
    const view = new DataView(outBuf.buffer, outBuf.byteOffset, outBuf.byteLength);

    let localOffset = 0;
    const centralEntries = [];

    // 1. Write Local File Headers & File Data
    for (const entry of fileEntries) {
      const headerOffset = localOffset;
      view.setUint32(localOffset, 0x04034b50, true); // Local header signature
      view.setUint16(localOffset + 4, 20, true);     // Version needed (2.0)
      view.setUint16(localOffset + 6, 0, true);      // Flags
      view.setUint16(localOffset + 8, 0, true);      // Method 0 (Stored)
      view.setUint16(localOffset + 10, 0, true);     // Time
      view.setUint16(localOffset + 12, 0x5021, true); // Date (2020-01-01)
      view.setUint32(localOffset + 14, entry.crc, true);
      view.setUint32(localOffset + 18, entry.size, true); // Comp size
      view.setUint32(localOffset + 22, entry.size, true); // Uncomp size
      view.setUint16(localOffset + 26, entry.nameBytes.length, true);
      view.setUint16(localOffset + 28, 0, true);     // Extra length

      localOffset += 30;
      outBuf.set(entry.nameBytes, localOffset);
      localOffset += entry.nameBytes.length;

      outBuf.set(entry.dataBytes, localOffset);
      localOffset += entry.dataBytes.length;

      centralEntries.push({
        entry,
        headerOffset
      });
    }

    const centralDirOffset = localOffset;

    // 2. Write Central Directory Headers
    for (const item of centralEntries) {
      const e = item.entry;
      view.setUint32(localOffset, 0x02014b50, true); // Central header signature
      view.setUint16(localOffset + 4, 20, true);     // Version made by
      view.setUint16(localOffset + 6, 20, true);     // Version needed
      view.setUint16(localOffset + 8, 0, true);      // Flags
      view.setUint16(localOffset + 10, 0, true);     // Method 0
      view.setUint16(localOffset + 12, 0, true);     // Time
      view.setUint16(localOffset + 14, 0x5021, true);// Date
      view.setUint32(localOffset + 16, e.crc, true);
      view.setUint32(localOffset + 20, e.size, true);
      view.setUint32(localOffset + 24, e.size, true);
      view.setUint16(localOffset + 28, e.nameBytes.length, true);
      view.setUint16(localOffset + 30, 0, true);     // Extra length
      view.setUint16(localOffset + 32, 0, true);     // Comment length
      view.setUint16(localOffset + 34, 0, true);     // Disk start
      view.setUint16(localOffset + 36, 0, true);     // Internal attrs
      view.setUint32(localOffset + 38, 0, true);     // External attrs
      view.setUint32(localOffset + 42, item.headerOffset, true); // Local header offset

      localOffset += 46;
      outBuf.set(e.nameBytes, localOffset);
      localOffset += e.nameBytes.length;
    }

    const centralDirSize = localOffset - centralDirOffset;

    // 3. Write End of Central Directory Record (EOCD)
    view.setUint32(localOffset, 0x06054b50, true);   // EOCD signature
    view.setUint16(localOffset + 4, 0, true);        // Disk number
    view.setUint16(localOffset + 6, 0, true);        // Disk with CD
    view.setUint16(localOffset + 8, files.length, true);  // Entries on disk
    view.setUint16(localOffset + 10, files.length, true); // Total entries
    view.setUint32(localOffset + 12, centralDirSize, true);
    view.setUint32(localOffset + 16, centralDirOffset, true);
    view.setUint16(localOffset + 20, 0, true);       // Comment length

    return outBuf;
  }

  /**
   * Validates that a ZIP entry name is a safe relative POSIX path without traversal, drive letters, backslashes, or control characters.
   */
  function validateZipEntryName(name) {
    if (typeof name !== 'string' || name.length === 0 || name.length > 255) {
      throw new Error(`Invalid 3MF ZIP entry name: ${String(name)}`);
    }
    if (name.includes('\0') || /[\x00-\x1f\x7f]/.test(name)) {
      throw new Error(`Unsafe 3MF ZIP entry name contains control characters: ${name}`);
    }
    if (name.startsWith('/') || name.startsWith('\\') || name.includes('\\') || /^[a-zA-Z]:/.test(name)) {
      throw new Error(`Unsafe 3MF ZIP entry name must be a relative POSIX path: ${name}`);
    }
    const segments = name.split('/');
    if (segments.some(seg => seg === '' || seg === '.' || seg === '..')) {
      throw new Error(`Unsafe 3MF ZIP entry name contains disallowed path segment: ${name}`);
    }
  }

  /**
   * Extracts entries from an uncompressed or standard ZIP archive.
   */
  function extractZip(input) {
    let buf;
    if (input instanceof Uint8Array) {
      buf = input;
    } else if (input instanceof ArrayBuffer) {
      buf = new Uint8Array(input);
    } else if (typeof Buffer !== 'undefined' && Buffer.isBuffer(input)) {
      buf = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    } else {
      throw new Error('Invalid 3MF input: expected Uint8Array, ArrayBuffer, or Buffer');
    }

    if (buf.length < 22) {
      throw new Error(`Invalid 3MF ZIP archive: buffer size too small (${buf.length} bytes)`);
    }

    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

    // Find EOCD (search backwards from end)
    let eocdOffset = -1;
    const maxSearch = Math.min(buf.length, 65536 + 22);
    for (let i = buf.length - 22; i >= buf.length - maxSearch; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }

    const files = new Map();
    let totalExtractedBytes = 0;

    if (eocdOffset !== -1) {
      const eocdCommentLen = view.getUint16(eocdOffset + 20, true);
      if (eocdOffset + 22 + eocdCommentLen !== buf.length) {
        throw new Error(`Invalid 3MF ZIP archive: trailing bytes after EOCD (${buf.length - (eocdOffset + 22 + eocdCommentLen)} extra bytes)`);
      }
      const totalEntries = view.getUint16(eocdOffset + 10, true);
      if (totalEntries > MAX_ZIP_ENTRIES) {
        throw new Error(`3MF ZIP archive exceeds maximum allowed entry count (${MAX_ZIP_ENTRIES})`);
      }
      const cdSize = view.getUint32(eocdOffset + 12, true);
      const cdOffset = view.getUint32(eocdOffset + 16, true);
      if (cdOffset > eocdOffset || cdOffset + cdSize > eocdOffset) {
        throw new Error(`Invalid 3MF ZIP central directory bounds (offset ${cdOffset}, size ${cdSize}, EOCD ${eocdOffset})`);
      }

      let p = cdOffset;
      for (let i = 0; i < totalEntries; i++) {
        if (p + 46 > cdOffset + cdSize) {
          throw new Error(`Invalid 3MF ZIP central directory truncated at entry ${i} of ${totalEntries}`);
        }
        if (view.getUint32(p, true) !== 0x02014b50) {
          throw new Error(`Invalid 3MF ZIP central directory entry signature at offset ${p}`);
        }
        const versionMadeBy = view.getUint16(p + 4, true);
        const cdFlags = view.getUint16(p + 8, true);
        const method = view.getUint16(p + 10, true);
        const expectedCrc = view.getUint32(p + 16, true);
        const compSize = view.getUint32(p + 20, true);
        const uncompSize = view.getUint32(p + 24, true);
        const nameLen = view.getUint16(p + 28, true);
        const extraLen = view.getUint16(p + 30, true);
        const commentLen = view.getUint16(p + 32, true);
        const externalAttr = view.getUint32(p + 38, true);
        const localHeaderOffset = view.getUint32(p + 42, true);

        if (p + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
          throw new Error('Invalid 3MF ZIP central directory entry bounds');
        }
        if (uncompSize > MAX_ZIP_ENTRY_BYTES || compSize > MAX_ZIP_ENTRY_BYTES) {
          throw new Error(`3MF ZIP entry exceeds maximum allowed size (${MAX_ZIP_ENTRY_BYTES} bytes)`);
        }

        const nameBytes = buf.subarray(p + 46, p + 46 + nameLen);
        const name = decodeUTF8(nameBytes);
        validateZipEntryName(name);
        if ((cdFlags & 0x0001) !== 0) {
          throw new Error(`Encrypted 3MF ZIP entry is not supported: ${name}`);
        }
        const creatorOs = versionMadeBy >> 8;
        if ((creatorOs === 3 || creatorOs === 19) && ((externalAttr >>> 16) & 0o170000) === 0o120000) {
          throw new Error(`Unsafe 3MF ZIP entry is a UNIX/macOS symlink: ${name}`);
        }
        if (files.has(name)) {
          throw new Error(`Duplicate 3MF ZIP entry: ${name}`);
        }

        // Read data from local header
        if (localHeaderOffset + 30 > cdOffset || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
          throw new Error(`Invalid 3MF ZIP local header offset or signature for ${name}`);
        }
        const lfhFlags = view.getUint16(localHeaderOffset + 6, true);
        const lfhMethod = view.getUint16(localHeaderOffset + 8, true);
        const lfhCrc = view.getUint32(localHeaderOffset + 14, true);
        const lfhCompSize = view.getUint32(localHeaderOffset + 18, true);
        const lfhUncompSize = view.getUint32(localHeaderOffset + 22, true);
        const locNameLen = view.getUint16(localHeaderOffset + 26, true);
        const locExtraLen = view.getUint16(localHeaderOffset + 28, true);
        if ((lfhFlags & 0x0001) !== 0) {
          throw new Error(`Encrypted 3MF ZIP local header entry is not supported: ${name}`);
        }
        if (lfhMethod !== method) {
          throw new Error(`3MF ZIP compression method mismatch between central directory (${method}) and local header (${lfhMethod}) for ${name}`);
        }
        if (lfhFlags !== cdFlags) {
          throw new Error(`3MF ZIP flags mismatch between central directory (0x${cdFlags.toString(16)}) and local header (0x${lfhFlags.toString(16)}) for ${name}`);
        }
        if ((cdFlags & 0x0008) === 0) {
          if (lfhCrc !== expectedCrc) {
            throw new Error(`3MF ZIP CRC32 mismatch between central directory and local header for ${name}`);
          }
          if (lfhCompSize !== compSize || lfhUncompSize !== uncompSize) {
            throw new Error(`3MF ZIP size mismatch between central directory and local header for ${name}`);
          }
        }
        if (localHeaderOffset + 30 + locNameLen > cdOffset) {
          throw new Error(`Invalid 3MF ZIP local header bounds for ${name}`);
        }
        const locName = decodeUTF8(buf.subarray(localHeaderOffset + 30, localHeaderOffset + 30 + locNameLen));
        if (locName !== name) {
          throw new Error(`3MF ZIP filename mismatch between central directory and local header: ${name}`);
        }
        const dataStart = localHeaderOffset + 30 + locNameLen + locExtraLen;
        if (dataStart + compSize > cdOffset) {
          throw new Error(`Truncated 3MF ZIP entry data extending past central directory for ${name}`);
        }
        const rawData = buf.subarray(dataStart, dataStart + compSize);
        const remainingBudget = MAX_ZIP_TOTAL_BYTES - totalExtractedBytes;
        if (remainingBudget <= 0) {
          throw new Error(`3MF ZIP archive exceeds total extracted size limit (${MAX_ZIP_TOTAL_BYTES} bytes)`);
        }
        const entryCap = Math.min(MAX_ZIP_ENTRY_BYTES, remainingBudget);

        let uncompressedData;
        if (method === 0) {
          uncompressedData = rawData;
        } else if (method === 8) {
          // Deflated - enforce strict remaining-budget output cap against zip-bombs
          if (typeof require === 'function') {
            const zlib = require('node:zlib');
            uncompressedData = new Uint8Array(zlib.inflateRawSync(rawData, { maxOutputLength: entryCap }));
          } else {
            throw new Error('Deflated 3MF requires zlib support');
          }
        } else {
          throw new Error(`Unsupported ZIP compression method: ${method}`);
        }

        if (uncompressedData.length > entryCap) {
          throw new Error(`3MF ZIP entry ${name} exceeds remaining extracted size limit (${entryCap} bytes)`);
        }
        totalExtractedBytes += uncompressedData.length;
        if (uncompressedData.length !== uncompSize) {
          throw new Error(`3MF ZIP size mismatch for ${name}: expected ${uncompSize}, got ${uncompressedData.length}`);
        }
        const actualCrc = crc32(uncompressedData);
        if (actualCrc !== expectedCrc) {
          throw new Error(`3MF ZIP CRC32 mismatch for ${name}: expected 0x${expectedCrc.toString(16)}, got 0x${actualCrc.toString(16)}`);
        }

        files.set(name, uncompressedData);

        p += 46 + nameLen + extraLen + commentLen;
      }

      if (p !== cdOffset + cdSize || cdOffset + cdSize !== eocdOffset) {
        throw new Error(`Invalid 3MF ZIP archive: unconsumed central directory bytes (consumed ${p - cdOffset}, declared ${cdSize}, available ${eocdOffset - cdOffset})`);
      }
    } else {
      // Fallback: parse sequentially through local headers from start
      let p = 0;
      if (view.getUint32(0, true) !== 0x04034b50) {
        throw new Error('Invalid 3MF ZIP archive: missing ZIP header signature');
      }

      let entryCount = 0;
      while (p + 30 <= buf.length && view.getUint32(p, true) === 0x04034b50) {
        if (++entryCount > MAX_ZIP_ENTRIES) {
          throw new Error(`3MF ZIP archive exceeds maximum allowed entry count (${MAX_ZIP_ENTRIES})`);
        }
        const flags = view.getUint16(p + 6, true);
        if ((flags & 0x0001) !== 0) {
          throw new Error('Encrypted 3MF ZIP entry is not supported');
        }
        const method = view.getUint16(p + 8, true);
        const expectedCrc = view.getUint32(p + 14, true);
        const compSize = view.getUint32(p + 18, true);
        const uncompSize = view.getUint32(p + 22, true);
        const nameLen = view.getUint16(p + 26, true);
        const extraLen = view.getUint16(p + 28, true);
        const nameBytes = buf.subarray(p + 30, p + 30 + nameLen);
        const name = decodeUTF8(nameBytes);
        validateZipEntryName(name);
        if (files.has(name)) {
          throw new Error(`Duplicate 3MF ZIP entry: ${name}`);
        }
        const dataStart = p + 30 + nameLen + extraLen;
        if (uncompSize > MAX_ZIP_ENTRY_BYTES || compSize > MAX_ZIP_ENTRY_BYTES || dataStart + compSize > buf.length) {
          throw new Error(`3MF ZIP entry ${name} exceeds size or buffer bounds`);
        }
        const remainingBudget = MAX_ZIP_TOTAL_BYTES - totalExtractedBytes;
        if (remainingBudget <= 0) {
          throw new Error(`3MF ZIP archive exceeds total extracted size limit (${MAX_ZIP_TOTAL_BYTES} bytes)`);
        }
        const entryCap = Math.min(MAX_ZIP_ENTRY_BYTES, remainingBudget);
        const rawData = buf.subarray(dataStart, dataStart + compSize);

        let uncompressedData = rawData;
        if (method === 8) {
          if (typeof require === 'function') {
            const zlib = require('node:zlib');
            uncompressedData = new Uint8Array(zlib.inflateRawSync(rawData, { maxOutputLength: entryCap }));
          } else {
            throw new Error('Deflated 3MF requires zlib support');
          }
        } else if (method !== 0) {
          throw new Error(`Unsupported ZIP compression method: ${method}`);
        }
        if (uncompressedData.length > entryCap) {
          throw new Error(`3MF ZIP entry ${name} exceeds remaining extracted size limit (${entryCap} bytes)`);
        }
        totalExtractedBytes += uncompressedData.length;
        if ((flags & 0x08) === 0 && uncompressedData.length !== uncompSize) {
          throw new Error(`3MF ZIP size mismatch for ${name}: expected ${uncompSize}, got ${uncompressedData.length}`);
        }
        const actualCrc = crc32(uncompressedData);
        if (actualCrc !== expectedCrc) {
          throw new Error(`3MF ZIP CRC32 mismatch for ${name}: expected 0x${expectedCrc.toString(16)}, got 0x${actualCrc.toString(16)}`);
        }
        files.set(name, uncompressedData);
        p = dataStart + compSize;
      }
    }

    return files;
  }

  // -------------------------------------------------------------
  // 3. 3MF Model Construction & Independent Topology Auditor
  // -------------------------------------------------------------

  /**
   * Helper to build 3MF XML for an array of meshes: [{ id, name, tris }]
   */
  function build3MFPackage(objects, options = {}) {
    const packageName = escapeXml(options.name, 'ZephyrFoundry');
    const { x: sx, y: sy, z: sz } = resolveCaliperScale(options.caliperScale);

    let objectsXml = '';
    let buildXml = '';

    for (let objIdx = 0; objIdx < objects.length; objIdx++) {
      const obj = objects[objIdx];
      const objId = Number.isInteger(obj.id) && obj.id > 0 ? obj.id : (objIdx + 1);
      const objName = escapeXml(obj.name, `Object_${objId}`);
      const tris = obj.tris || [];

      const vertices = [];
      const vertMap = new Map();
      const triangleIndices = [];

      for (const [a, b, c] of tris) {
        const triIdxs = [];
        for (const p of [a, b, c]) {
          if (!Array.isArray(p) || p.length < 3 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) {
            throw new Error('Non-finite vertex coordinate in 3MF mesh');
          }
          const scaled = [p[0] * sx, p[1] * sy, p[2] * sz];
          if (!Number.isFinite(scaled[0]) || !Number.isFinite(scaled[1]) || !Number.isFinite(scaled[2])) {
            throw new Error('Non-finite scaled vertex coordinate in 3MF mesh');
          }
          // Quantize at 1e-4 to match serialized toFixed(4) precision in 3MF XML
          const key = qKey(scaled, 1e-4);
          let idx = vertMap.get(key);
          if (idx === undefined) {
            idx = vertices.length;
            vertMap.set(key, idx);
            vertices.push(scaled);
          }
          triIdxs.push(idx);
        }
        triangleIndices.push(triIdxs);
      }

      const vertXml = vertices
        .map(v => `          <vertex x="${v[0].toFixed(4)}" y="${v[1].toFixed(4)}" z="${v[2].toFixed(4)}"/>`)
        .join('\n');

      const triXml = triangleIndices
        .map(t => `          <triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`)
        .join('\n');

      objectsXml += `    <object id="${objId}" type="model" name="${objName}">
      <mesh>
        <vertices>
${vertXml}
        </vertices>
        <triangles>
${triXml}
        </triangles>
      </mesh>
    </object>\n`;

      buildXml += `    <item objectid="${objId}"/>\n`;
    }

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;

    const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

    const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${packageName}</metadata>
  <metadata name="Application">Zephyr Foundry</metadata>
  <resources>
${objectsXml}  </resources>
  <build>
${buildXml}  </build>
</model>`;

    return createZip([
      { name: '[Content_Types].xml', data: contentTypesXml },
      { name: '_rels/.rels', data: relsXml },
      { name: '3D/3dmodel.model', data: modelXml }
    ]);
  }

  function build3MFFromTris(tris, options = {}) {
    return build3MFPackage([{ id: 1, name: options.name || 'Object_1', tris }], options);
  }

  /**
   * Export 3MF package from Foundry enclosure model or triangle list.
   */
  function export3MF(model, options = {}) {
    if (Array.isArray(model)) {
      return build3MFFromTris(model, options);
    } else if (model && model.base && model.lid) {
      const baseTris = model.base.tris || [];
      const lidTris = model.lid.tris || [];
      let baseMaxX = -Infinity;
      for (const tri of baseTris) {
        for (const pt of tri) {
          if (pt[0] > baseMaxX) baseMaxX = pt[0];
        }
      }
      if (!Number.isFinite(baseMaxX) || baseMaxX < 0) baseMaxX = 50;
      const xOffset = Math.ceil(baseMaxX + 12);
      const offsetLidTris = lidTris.map(tri =>
        tri.map(pt => [pt[0] + xOffset, pt[1], pt[2]])
      );
      return build3MFPackage([
        { id: 1, name: 'EnclosureBase', tris: baseTris },
        { id: 2, name: 'EnclosureLid', tris: offsetLidTris }
      ], options);
    } else if (model && model.tris) {
      return build3MFFromTris(model.tris, options);
    } else {
      throw new Error('Invalid model for 3MF export: expected mesh object or triangle list');
    }
  }

  /**
   * Independent 3MF topology parser and watertight validator.
   * Audits each 3MF <object> mesh independently and aggregates closed manifold metrics.
   */
  function parse3MF(input, options = {}) {
    const files = extractZip(input);

    let modelData = null;
    for (const [name, data] of files.entries()) {
      if (name === '3D/3dmodel.model' || name === '/3D/3dmodel.model' || /3dmodel\.model$/i.test(name)) {
        modelData = data;
        break;
      }
    }

    if (!modelData) {
      throw new Error('Missing 3D/3dmodel.model in 3MF archive');
    }

    const xml = decodeUTF8(modelData);

    // Extract objects
    const objectRegex = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
    let objMatch;
    const objectBlocks = [];

    while ((objMatch = objectRegex.exec(xml)) !== null) {
      objectBlocks.push({
        attrs: objMatch[1],
        content: objMatch[2]
      });
    }

    // If no <object> tags were matched directly, check if mesh is under root or single mesh
    if (objectBlocks.length === 0) {
      if (/<mesh\b/i.test(xml)) {
        objectBlocks.push({ attrs: 'id="1"', content: xml });
      } else {
        throw new Error('No 3D objects or mesh resources found in 3MF model');
      }
    }

    let totalVolume = 0;
    let totalArea = 0;
    let totalTriangles = 0;
    let totalVertices = 0;
    let totalOpenEdges = 0;
    let totalNonManifoldEdges = 0;
    let totalFlippedEdges = 0;
    let totalDegenerateFaces = 0;

    const bounds = {
      min: [Infinity, Infinity, Infinity],
      max: [-Infinity, -Infinity, -Infinity]
    };

    const parsedObjects = [];

    for (let objIdx = 0; objIdx < objectBlocks.length; objIdx++) {
      const block = objectBlocks[objIdx];
      const vertices = [];
      const vertRegex = /<vertex\b([^>]*)\/?>/gi;
      let match;

      while ((match = vertRegex.exec(block.content)) !== null) {
        const attrs = match[1];
        const xm = /x\s*=\s*["']([^"']+)["']/i.exec(attrs);
        const ym = /y\s*=\s*["']([^"']+)["']/i.exec(attrs);
        const zm = /z\s*=\s*["']([^"']+)["']/i.exec(attrs);

        if (!xm || !ym || !zm) {
          throw new Error('Malformed 3MF vertex: missing coordinate attribute');
        }

        const x = Number(xm[1]);
        const y = Number(ym[1]);
        const z = Number(zm[1]);

        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
          throw new Error(`Non-finite coordinate in 3MF vertex: [${x}, ${y}, ${z}]`);
        }

        vertices.push([x, y, z]);
      }

      if (vertices.length === 0) {
        throw new Error(`No vertices found in 3MF object ${objIdx + 1}`);
      }

      const tris = [];
      const triRegex = /<triangle\b([^>]*)\/?>/gi;

      while ((match = triRegex.exec(block.content)) !== null) {
        const attrs = match[1];
        const v1m = /v1\s*=\s*["']([^"']+)["']/i.exec(attrs);
        const v2m = /v2\s*=\s*["']([^"']+)["']/i.exec(attrs);
        const v3m = /v3\s*=\s*["']([^"']+)["']/i.exec(attrs);

        if (!v1m || !v2m || !v3m) {
          throw new Error('Malformed 3MF triangle: missing vertex index attribute');
        }

        const v1 = parseInt(v1m[1], 10);
        const v2 = parseInt(v2m[1], 10);
        const v3 = parseInt(v3m[1], 10);

        if (v1 < 0 || v1 >= vertices.length || v2 < 0 || v2 >= vertices.length || v3 < 0 || v3 >= vertices.length) {
          throw new Error(`3MF triangle vertex index out of bounds: [${v1}, ${v2}, ${v3}]`);
        }

        tris.push([vertices[v1], vertices[v2], vertices[v3]]);
      }

      if (tris.length === 0) {
        throw new Error(`No triangles found in 3MF object ${objIdx + 1}`);
      }

      // Run half-edge topology and divergence theorem volume audit for this object
      const edges = new Map();
      let objVolume = 0;
      let objArea = 0;
      const uniqueVerts = new Set();
      let objDegenerate = 0;

      for (let i = 0; i < tris.length; i++) {
        const [a, b, c] = tris[i];
        for (const p of [a, b, c]) {
          for (let k = 0; k < 3; k++) {
            bounds.min[k] = Math.min(bounds.min[k], p[k]);
            bounds.max[k] = Math.max(bounds.max[k], p[k]);
          }
          uniqueVerts.add(qKey(p));
        }

        const ab = sub(b, a);
        const ac = sub(c, a);
        const n = cross(ab, ac);
        const len = Math.hypot(...n);
        const ka = qKey(a);
        const kb = qKey(b);
        const kc = qKey(c);

        if (len <= 1e-9 || ka === kb || kb === kc || kc === ka) {
          objDegenerate++;
          throw new Error(`Degenerate triangle detected in 3MF object ${objIdx + 1} triangle ${i}`);
        }

        objArea += len / 2;
        objVolume += dot(a, cross(b, c)) / 6;

        const faceEdges = [[ka, kb], [kb, kc], [kc, ka]];
        for (const [u, v] of faceEdges) {
          const edgeKey = u < v ? `${u}|${v}` : `${v}|${u}`;
          const dir = u < v ? 1 : -1;
          const rec = edges.get(edgeKey) || { count: 0, dir: 0 };
          rec.count++;
          rec.dir += dir;
          edges.set(edgeKey, rec);
        }
      }

      let openEdges = 0;
      let nonManifoldEdges = 0;
      let flippedEdges = 0;

      for (const rec of edges.values()) {
        if (rec.count === 1) {
          openEdges++;
        } else if (rec.count > 2) {
          nonManifoldEdges++;
        } else if (rec.count === 2) {
          if (rec.dir !== 0) {
            flippedEdges++;
          }
        }
      }

      if (nonManifoldEdges > 0) {
        throw new Error(`Non-manifold edge detected: ${nonManifoldEdges} edges shared by more than 2 faces in object ${objIdx + 1}`);
      }
      if (flippedEdges > 0) {
        throw new Error(`Inconsistent triangle winding / flipped face detected: ${flippedEdges} edges have matching orientation in object ${objIdx + 1}`);
      }
      if (openEdges > 0) {
        throw new Error(`Open boundary edges detected: mesh is not watertight (${openEdges} open edges in object ${objIdx + 1})`);
      }
      if (objVolume <= 0) {
        throw new Error(`Inverted mesh: signed volume is negative or zero (${objVolume}) in object ${objIdx + 1}`);
      }

      totalVolume += objVolume;
      totalArea += objArea;
      totalTriangles += tris.length;
      totalVertices += uniqueVerts.size;
      totalOpenEdges += openEdges;
      totalNonManifoldEdges += nonManifoldEdges;
      totalFlippedEdges += flippedEdges;
      totalDegenerateFaces += objDegenerate;

      const idMatch = /id\s*=\s*["']([^"']+)["']/i.exec(block.attrs);
      const nameMatch = /name\s*=\s*["']([^"']+)["']/i.exec(block.attrs);
      const objId = idMatch ? parseInt(idMatch[1], 10) : (objIdx + 1);
      const objName = nameMatch ? nameMatch[1] : `Object_${objId}`;

      const objBounds = {
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity]
      };
      for (const p of vertices) {
        for (let k = 0; k < 3; k++) {
          objBounds.min[k] = Math.min(objBounds.min[k], p[k]);
          objBounds.max[k] = Math.max(objBounds.max[k], p[k]);
        }
      }

      parsedObjects.push({
        id: objId,
        name: objName,
        bounds: objBounds,
        volume: objVolume,
        area: objArea,
        triangles: tris.length,
        vertices: uniqueVerts.size
      });
    }

    const estimatedWallThickness = totalArea > 0 ? (2 * totalVolume / totalArea) : 0;

    return {
      watertight: totalOpenEdges === 0 && totalNonManifoldEdges === 0 && totalFlippedEdges === 0 && totalVolume > 0,
      volume: totalVolume,
      area: totalArea,
      bounds,
      objects: parsedObjects,
      triangles: totalTriangles,
      vertices: totalVertices,
      openEdges: totalOpenEdges,
      nonManifoldEdges: totalNonManifoldEdges,
      flippedEdges: totalFlippedEdges,
      degenerateFaces: totalDegenerateFaces,
      estimatedWallThickness
    };
  }

  // -------------------------------------------------------------
  // 3b. Binary STL Exporter with Caliper Shrinkage Scaling
  // -------------------------------------------------------------

  function exportSTL(tris, options = {}) {
    if (!Array.isArray(tris)) {
      throw new Error('Invalid triangles array: expected array of triangles');
    }
    const { x: sx, y: sy, z: sz } = resolveCaliperScale(options.caliperScale);

    const scaledTris = tris.map(tri => {
      if (!Array.isArray(tri) || tri.length < 3) {
        throw new Error('Invalid triangle in STL mesh');
      }
      return tri.slice(0, 3).map(pt => {
        if (!Array.isArray(pt) || pt.length < 3 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1]) || !Number.isFinite(pt[2])) {
          throw new Error('Non-finite vertex coordinate in STL mesh');
        }
        const sxv = pt[0] * sx;
        const syv = pt[1] * sy;
        const szv = pt[2] * sz;
        if (!Number.isFinite(Math.fround(sxv)) || !Number.isFinite(Math.fround(syv)) || !Number.isFinite(Math.fround(szv))) {
          throw new Error('Non-finite float32 vertex coordinate in STL mesh');
        }
        return [sxv, syv, szv];
      });
    });

    const name = options.name || 'ZephyrFoundry';
    const out = new ArrayBuffer(84 + 50 * scaledTris.length);
    const v = new DataView(out);
    const bytes = new Uint8Array(out);
    for (let i = 0; i < Math.min(name.length, 80); i++) bytes[i] = name.charCodeAt(i) & 127;
    v.setUint32(80, scaledTris.length, true);
    let offset = 84;
    for (const [a, b, c] of scaledTris) {
      const e1 = sub(b, a);
      const e2 = sub(c, a);
      let n = cross(e1, e2);
      const len = Math.hypot(...n);
      if (len > 0) {
        n = [n[0] / len, n[1] / len, n[2] / len];
      } else {
        n = [0, 0, 1];
      }
      for (const val of [...n, ...a, ...b, ...c]) {
        v.setFloat32(offset, val, true);
        offset += 4;
      }
      v.setUint16(offset, 0, true);
      offset += 2;
    }
    return out;
  }

  // -------------------------------------------------------------
  // 4. Parametric OpenSCAD (.scad) Exporter
  // -------------------------------------------------------------

  function extractButtonApertures(project) {
    const apertures = [];
    if (!project || typeof project !== 'object') return apertures;
    const bw = isFiniteNumber(project.boardWidth) ? project.boardWidth : 28;
    const bl = isFiniteNumber(project.boardLength) ? project.boardLength : 52;
    const cl = isFiniteNumber(project.clearance) ? project.clearance : 6;
    const wt = isFiniteNumber(project.wall) ? project.wall : 2;
    const outerW = bw + 2 * (cl + wt);
    const outerL = bl + 2 * (cl + wt);

    function parseApertureSpec(raw, defaultId, fallbackX, fallbackY) {
      if (typeof raw === 'number') {
        if (!isFiniteNumber(raw) || raw <= 0) {
          throw new Error(`Invalid button aperture diameter: expected positive finite number, got ${raw}`);
        }
        return { id: defaultId, dia: raw, bx: fallbackX, by: fallbackY };
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Invalid button aperture: expected finite diameter or aperture object');
      }
      let id = defaultId;
      if (raw.id !== undefined) {
        if (typeof raw.id !== 'string' || raw.id.trim().length === 0) {
          throw new Error('Invalid button aperture id: expected non-empty string');
        }
        id = sanitizeIdentifier(raw.id, defaultId);
      }
      let dia;
      if (raw.diameter !== undefined) {
        if (!isFiniteNumber(raw.diameter) || raw.diameter <= 0) {
          throw new Error(`Invalid button aperture diameter for ${id}: expected positive finite number`);
        }
        dia = raw.diameter;
      } else if (raw.width !== undefined) {
        if (!isFiniteNumber(raw.width) || raw.width <= 0) {
          throw new Error(`Invalid button aperture width for ${id}: expected positive finite number`);
        }
        dia = raw.width;
      } else {
        dia = 6.0;
      }
      let bx = fallbackX;
      if (raw.x !== undefined) {
        if (!isFiniteNumber(raw.x)) {
          throw new Error(`Invalid button aperture x coordinate for ${id}: expected finite number`);
        }
        bx = raw.x;
      }
      let by = fallbackY;
      if (raw.y !== undefined) {
        if (!isFiniteNumber(raw.y)) {
          throw new Error(`Invalid button aperture y coordinate for ${id}: expected finite number`);
        }
        by = raw.y;
      }
      return { id, dia, bx, by };
    }

    if (Array.isArray(project.parts)) {
      for (const part of project.parts) {
        if (part && part.type === 'button' && part.placement && part.placement.inside) {
          const pl = part.placement;
          const pathInfo = pl.actuatorPath || pl.aperture;
          if (pathInfo !== undefined && pathInfo !== null && pathInfo !== false) {
            const partId = typeof part.id === 'string' && part.id.trim().length > 0
              ? sanitizeIdentifier(part.id, 'button')
              : 'button';
            const px = pl.x !== undefined ? pl.x : 0;
            const py = pl.z !== undefined ? pl.z : (pl.y !== undefined ? pl.y : 0);
            if (!isFiniteNumber(px) || !isFiniteNumber(py)) {
              throw new Error(`Invalid button placement coordinates for ${partId}`);
            }
            const parsed = parseApertureSpec(pathInfo, partId, outerW / 2 + px, outerL / 2 + py);
            apertures.push(parsed);
          }
        }
      }
    }

    const mech = project.mechanical;
    if (mech) {
      if (mech.buttonAperture !== undefined && mech.buttonAperture !== null && mech.buttonAperture !== false) {
        apertures.push(parseApertureSpec(mech.buttonAperture, 'mech-button', outerW / 2, outerL / 2));
      }
      if (mech.buttonApertures !== undefined && mech.buttonApertures !== null) {
        if (!Array.isArray(mech.buttonApertures)) {
          throw new Error('Invalid mechanical.buttonApertures: expected array');
        }
        for (let idx = 0; idx < mech.buttonApertures.length; idx++) {
          apertures.push(parseApertureSpec(mech.buttonApertures[idx], `mech-button-${idx + 1}`, outerW / 2, outerL / 2));
        }
      }
    }
    return apertures;
  }

  function exportOpenSCAD(project, options = {}) {
    if (!project || typeof project !== 'object') {
      throw new Error('Invalid project: expected valid project object');
    }
    const bw = project.boardWidth;
    const bl = project.boardLength;
    const cl = project.clearance;
    const wt = project.wall;
    const h = project.height;

    if (!isFiniteNumber(bw) || bw <= 0 || !isFiniteNumber(bl) || bl <= 0 ||
        !isFiniteNumber(cl) || cl < 0 || !isFiniteNumber(wt) || wt <= 0 || !isFiniteNumber(h) || h <= 0) {
      throw new Error('Invalid enclosure dimensions for OpenSCAD export');
    }

    const mech = project.mechanical || {};
    const portEnable = mech.port !== false;
    const pw = isFiniteNumber(mech.portWidth) ? mech.portWidth : 12;
    const ph = isFiniteNumber(mech.portHeight) ? mech.portHeight : 8;
    const pb = isFiniteNumber(mech.portBottom) ? mech.portBottom : 4;
    const po = isFiniteNumber(mech.portOffset) ? mech.portOffset : 0;
    const fit = isFiniteNumber(mech.fit) ? mech.fit : 0.35;

    const bossEnabled = mech.mountingBosses === true;
    const { x: sx, y: sy, z: sz } = resolveCaliperScale(options.caliperScale || project.caliperScale);

    const apertures = extractButtonApertures(project);
    let openSCADAperturesModule = '';
    let lidCutoutCall = '';
    if (apertures.length > 0) {
      const apertureCubes = apertures.map(ap => {
        const x1 = ap.bx - ap.dia / 2;
        const y1 = ap.by - ap.dia / 2;
        return `    translate([${x1.toFixed(2)}, ${y1.toFixed(2)}, -1])\n      cube([${ap.dia.toFixed(2)}, ${ap.dia.toFixed(2)}, wall_thickness + lip_depth + 2]);`;
      }).join('\n');
      openSCADAperturesModule = `
module button_apertures() {
${apertureCubes}
}
`;
      lidCutoutCall = `\n    // Button actuator apertures (HD-2026-12-24-03 / AGENTS.md)\n    button_apertures();`;
    }

    const lidInner = apertures.length > 0
      ? `  difference() {
    union() {
      // Top plate
      cube([outer_width, outer_length, wall_thickness]);
      
      // Locating lip
      translate([a, a, wall_thickness]) {
        difference() {
          cube([w_lid, l_lid, lip_depth]);
          translate([lip_thickness, lip_thickness, -0.1])
            cube([w_lid - 2 * lip_thickness, l_lid - 2 * lip_thickness, lip_depth + 0.2]);
        }
      }
    }${lidCutoutCall}
  }`
      : `  union() {
    // Top plate
    cube([outer_width, outer_length, wall_thickness]);
    
    // Locating lip
    translate([a, a, wall_thickness]) {
      difference() {
        cube([w_lid, l_lid, lip_depth]);
        translate([lip_thickness, lip_thickness, -0.1])
          cube([w_lid - 2 * lip_thickness, l_lid - 2 * lip_thickness, lip_depth + 0.2]);
      }
    }
  }`;

    return `// =====================================================================
// Zephyr Foundry — Parametric Enclosure Specification (OpenSCAD)
// Device: ${sanitizeIdentifier(project.board, 'Classic ESP32 DevKit')}
// Exported with independent Caliper Shrinkage Compensation
// Units: millimeters (mm)
// =====================================================================

$fn = 40;

// --- 1. Enclosure & PCB Parameters ---
board_width = ${bw};
board_length = ${bl};
board_height = 1.6;
wall_thickness = ${wt};
clearance = ${cl};
enclosure_height = ${h};

// Derived Enclosure External Dimensions
outer_width = board_width + 2 * (clearance + wall_thickness);
outer_length = board_length + 2 * (clearance + wall_thickness);
outer_height = enclosure_height;

// --- 2. Connector Port Opening ---
port_enable = ${portEnable};
port_width = ${pw};
port_height = ${ph};
port_bottom = ${pb};
port_offset = ${po};

// --- 3. Lid & Lip Parameters ---
lip_fit = ${fit};
lip_depth = 2.0;
lip_thickness = min(1.5, wall_thickness);

// --- 4. Caliper Scale Calibration Factors ---
caliper_scale_x = ${sx};
caliper_scale_y = ${sy};
caliper_scale_z = ${sz};

// --- 5. Mounting Boss Standoffs (opt-in to match STL/3MF base mesh by default) ---
boss_enabled = ${bossEnabled};
boss_diameter = 6.0;
boss_hole = 2.8;
boss_height = 4.0;

// =====================================================================
// Modules
// =====================================================================

module port_cutout() {
  if (port_enable) {
    x_pos = outer_width / 2 + port_offset - port_width / 2;
    translate([x_pos, outer_length - wall_thickness - 1, port_bottom])
      cube([port_width, wall_thickness + 2, port_height]);
  }
}

module mounting_boss(x, y) {
  translate([x, y, wall_thickness]) {
    difference() {
      cylinder(d = boss_diameter, h = boss_height);
      translate([0, 0, -0.5])
        cylinder(d = boss_hole, h = boss_height + 1);
    }
  }
}

module pcb_dummy() {
  %translate([wall_thickness + clearance, wall_thickness + clearance, wall_thickness + boss_height])
    color([0.1, 0.5, 0.2, 0.4])
      cube([board_width, board_length, board_height]);
}
${openSCADAperturesModule}
module enclosure_base() {
  difference() {
    // Outer solid block
    cube([outer_width, outer_length, outer_height]);
    
    // Internal hollow pocket
    translate([wall_thickness, wall_thickness, wall_thickness])
      cube([outer_width - 2 * wall_thickness, outer_length - 2 * wall_thickness, outer_height]);
    
    // Port cutout
    port_cutout();
  }
  
  // Standoff bosses in 4 corners (opt-in)
  if (boss_enabled) {
    bx1 = wall_thickness + clearance + boss_diameter / 2;
    bx2 = outer_width - wall_thickness - clearance - boss_diameter / 2;
    by1 = wall_thickness + clearance + boss_diameter / 2;
    by2 = outer_length - wall_thickness - clearance - boss_diameter / 2;

    mounting_boss(bx1, by1);
    mounting_boss(bx2, by1);
    mounting_boss(bx1, by2);
    mounting_boss(bx2, by2);
  }
}

module enclosure_lid() {
  a = wall_thickness + lip_fit;
  w_lid = outer_width - 2 * a;
  l_lid = outer_length - 2 * a;
  
${lidInner}
}

// =====================================================================
// Assembly Render (with Caliper Shrinkage Scaling)
// =====================================================================

scale([caliper_scale_x, caliper_scale_y, caliper_scale_z]) {
  enclosure_base();
  pcb_dummy();
  translate([outer_width + 12, 0, 0])
    enclosure_lid();
}
`;
  }

  // -------------------------------------------------------------
  // 5. Parametric Python (CadQuery) Exporter
  // -------------------------------------------------------------

  function exportCadQuery(project, options = {}) {
    if (!project || typeof project !== 'object') {
      throw new Error('Invalid project: expected valid project object');
    }
    const bw = project.boardWidth;
    const bl = project.boardLength;
    const cl = project.clearance;
    const wt = project.wall;
    const h = project.height;

    if (!isFiniteNumber(bw) || bw <= 0 || !isFiniteNumber(bl) || bl <= 0 ||
        !isFiniteNumber(cl) || cl < 0 || !isFiniteNumber(wt) || wt <= 0 || !isFiniteNumber(h) || h <= 0) {
      throw new Error('Invalid enclosure dimensions for CadQuery export');
    }

    const mech = project.mechanical || {};
    const portEnable = mech.port !== false;
    const pw = isFiniteNumber(mech.portWidth) ? mech.portWidth : 12;
    const ph = isFiniteNumber(mech.portHeight) ? mech.portHeight : 8;
    const pb = isFiniteNumber(mech.portBottom) ? mech.portBottom : 4;
    const po = isFiniteNumber(mech.portOffset) ? mech.portOffset : 0;
    const fit = isFiniteNumber(mech.fit) ? mech.fit : 0.35;

    const bossEnabled = mech.mountingBosses === true;
    const { x: sx, y: sy, z: sz } = resolveCaliperScale(options.caliperScale || project.caliperScale);

    const apertures = extractButtonApertures(project);
    let cadQueryAperturesCode = '';
    if (apertures.length > 0) {
      const cuts = apertures.map(ap => {
        const x1 = ap.bx - ap.dia / 2;
        const y1 = ap.by - ap.dia / 2;
        return `    ap_cut_${ap.id.replace(/[^a-zA-Z0-9_]/g, '_')} = (
        cq.Workplane("XY", origin=(${x1.toFixed(2)}, ${y1.toFixed(2)}, -1))
        .box(${ap.dia.toFixed(2)}, ${ap.dia.toFixed(2)}, WALL_THICKNESS + LIP_DEPTH + 2, centered=(False, False, False))
    )
    lid_obj = lid_obj.cut(ap_cut_${ap.id.replace(/[^a-zA-Z0-9_]/g, '_')})`;
      }).join('\n');
      cadQueryAperturesCode = `\n    # Button actuator apertures (HD-2026-12-24-03 / AGENTS.md)\n${cuts}`;
    }

    return `#!/usr/bin/env python3
"""
Zephyr Foundry — Parametric Enclosure Modeling Script (CadQuery)
Device: ${sanitizeIdentifier(project.board, 'Classic ESP32 DevKit')}
License: MIT
"""

try:
    import cadquery as cq
except ImportError:
    cq = None

# --- Parametric Variables (mm) ---
BOARD_WIDTH = ${bw}
BOARD_LENGTH = ${bl}
CLEARANCE = ${cl}
WALL_THICKNESS = ${wt}
ENCLOSURE_HEIGHT = ${h}

OUTER_WIDTH = BOARD_WIDTH + 2 * (CLEARANCE + WALL_THICKNESS)
OUTER_LENGTH = BOARD_LENGTH + 2 * (CLEARANCE + WALL_THICKNESS)
OUTER_HEIGHT = ENCLOSURE_HEIGHT

PORT_ENABLED = ${portEnable ? 'True' : 'False'}
PORT_WIDTH = ${pw}
PORT_HEIGHT = ${ph}
PORT_BOTTOM = ${pb}
PORT_OFFSET = ${po}

LIP_FIT = ${fit}
LIP_DEPTH = 2.0
LIP_THICKNESS = min(1.5, WALL_THICKNESS)

CALIPER_SCALE = (${sx}, ${sy}, ${sz})

BOSS_ENABLED = ${bossEnabled ? 'True' : 'False'}
BOSS_DIAMETER = 6.0
BOSS_HOLE = 2.8
BOSS_HEIGHT = 4.0

def apply_caliper_scale(solid):
    if not solid or not cq:
        return solid
    sx, sy, sz = CALIPER_SCALE
    if abs(sx - 1.0) < 1e-6 and abs(sy - 1.0) < 1e-6 and abs(sz - 1.0) < 1e-6:
        return solid
    try:
        scale_matrix = cq.Matrix([
            [sx, 0.0, 0.0, 0.0],
            [0.0, sy, 0.0, 0.0],
            [0.0, 0.0, sz, 0.0],
            [0.0, 0.0, 0.0, 1.0]
        ])
    except Exception:
        scale_matrix = cq.Matrix([
            [sx, 0.0, 0.0, 0.0],
            [0.0, sy, 0.0, 0.0],
            [0.0, 0.0, sz, 0.0]
        ])
    try:
        if hasattr(solid, "val"):
            return cq.Workplane(obj=solid.val().transformGeometry(scale_matrix))
        if hasattr(solid, "transformGeometry"):
            return solid.transformGeometry(scale_matrix)
        return solid
    except Exception:
        return solid

def build_base():
    if not cq:
        return None
    # Main enclosure body
    base = (
        cq.Workplane("XY")
        .box(OUTER_WIDTH, OUTER_LENGTH, OUTER_HEIGHT, centered=(False, False, False))
        .faces(">Z")
        .shell(-WALL_THICKNESS)
    )
    # Port cutout (if enabled)
    if PORT_ENABLED:
        cutout = (
            cq.Workplane("XZ", origin=(OUTER_WIDTH / 2 + PORT_OFFSET, OUTER_LENGTH - WALL_THICKNESS / 2, PORT_BOTTOM + PORT_HEIGHT / 2))
            .box(PORT_WIDTH, PORT_HEIGHT, WALL_THICKNESS * 3, centered=(True, True, True))
        )
        base = base.cut(cutout)
    # Opt-in standoff bosses aligned with OpenSCAD geometry
    if BOSS_ENABLED:
        bx1 = WALL_THICKNESS + CLEARANCE + BOSS_DIAMETER / 2
        bx2 = OUTER_WIDTH - WALL_THICKNESS - CLEARANCE - BOSS_DIAMETER / 2
        by1 = WALL_THICKNESS + CLEARANCE + BOSS_DIAMETER / 2
        by2 = OUTER_LENGTH - WALL_THICKNESS - CLEARANCE - BOSS_DIAMETER / 2
        for (bx, by) in [(bx1, by1), (bx2, by1), (bx1, by2), (bx2, by2)]:
            boss = (
                cq.Workplane("XY", origin=(bx, by, WALL_THICKNESS))
                .circle(BOSS_DIAMETER / 2)
                .extrude(BOSS_HEIGHT)
            )
            hole = (
                cq.Workplane("XY", origin=(bx, by, WALL_THICKNESS - 0.5))
                .circle(BOSS_HOLE / 2)
                .extrude(BOSS_HEIGHT + 1.0)
            )
            base = base.union(boss.cut(hole))
    return base

def build_lid():
    if not cq:
        return None
    lid = cq.Workplane("XY").box(OUTER_WIDTH, OUTER_LENGTH, WALL_THICKNESS, centered=(False, False, False))
    a = WALL_THICKNESS + LIP_FIT
    w_lip = OUTER_WIDTH - 2 * a
    l_lip = OUTER_LENGTH - 2 * a
    inner_w = w_lip - 2 * LIP_THICKNESS
    inner_l = l_lip - 2 * LIP_THICKNESS
    lip_outer = cq.Workplane("XY", origin=(a, a, WALL_THICKNESS)).box(
        w_lip, l_lip, LIP_DEPTH, centered=(False, False, False)
    )
    if inner_w > 0 and inner_l > 0:
        lip_inner = cq.Workplane("XY", origin=(a + LIP_THICKNESS, a + LIP_THICKNESS, WALL_THICKNESS - 0.1)).box(
            inner_w, inner_l, LIP_DEPTH + 0.2, centered=(False, False, False)
        )
        lip = lip_outer.cut(lip_inner)
    else:
        lip = lip_outer
    lid_obj = lid.union(lip)${cadQueryAperturesCode}
    return lid_obj

if __name__ == "__main__":
    scaled_w = OUTER_WIDTH * CALIPER_SCALE[0]
    scaled_l = OUTER_LENGTH * CALIPER_SCALE[1]
    scaled_h = OUTER_HEIGHT * CALIPER_SCALE[2]
    if cq:
        base_obj = apply_caliper_scale(build_base())
        lid_obj = apply_caliper_scale(build_lid())
        print(f"Generated parametric enclosure: {scaled_w:.2f}x{scaled_l:.2f}x{scaled_h:.2f} mm (scaled from {OUTER_WIDTH}x{OUTER_LENGTH}x{OUTER_HEIGHT})")
        try:
            cq.exporters.export(base_obj, "foundry-base.step")
            cq.exporters.export(lid_obj, "foundry-lid.step")
            print("Exported STEP files successfully.")
        except Exception as e:
            print(f"STEP export notice: {e}")
    else:
        print("CadQuery not installed. Geometry parameters validated:")
        print(f"Outer Dimensions (Nominal): {OUTER_WIDTH} x {OUTER_LENGTH} x {OUTER_HEIGHT} mm")
        print(f"Outer Dimensions (Caliper Compensated): {scaled_w:.2f} x {scaled_l:.2f} x {scaled_h:.2f} mm")
        if PORT_ENABLED:
            print(f"Port Cutout: {PORT_WIDTH}x{PORT_HEIGHT} mm at bottom={PORT_BOTTOM} mm")
        else:
            print("Port Cutout: Disabled")
${apertures.length > 0 ? `        print("Button Apertures: ${apertures.map(a => `${a.dia}mm at (${a.bx.toFixed(1)}, ${a.by.toFixed(1)})`).join(', ')}")\n` : ''}        print(f"Caliper Shrinkage Scaling: {CALIPER_SCALE}")
`;
  }

  // -------------------------------------------------------------
  // 6. KiCad EDA PCB Layout (.kicad_pcb) S-Expression Exporter
  // -------------------------------------------------------------

  function exportKiCad(project, options = {}) {
    if (!project || typeof project !== 'object') {
      throw new Error('Invalid project: expected valid project object');
    }

    // Enforce electrical validation gate before manufacturing export
    let core = null;
    if (typeof globalThis !== 'undefined' && globalThis.FoundryCore) {
      core = globalThis.FoundryCore;
    } else if (typeof require === 'function') {
      try {
        core = require('./core.js');
      } catch {
        try {
          core = require('../core.js');
        } catch {}
      }
    }
    if (core && typeof core.inspect === 'function') {
      const inspectResult = core.inspect(project);
      if (inspectResult.errors && inspectResult.errors.length > 0) {
        throw new Error('Electrical validation failed: ' + inspectResult.errors.join(' '));
      }
    } else if (Array.isArray(project.parts)) {
      const SAFE_PART_ID_RE = /^[a-z][a-z0-9_]{0,23}$/i;
      for (const p of project.parts) {
        if (!p || typeof p.id !== 'string' || !SAFE_PART_ID_RE.test(p.id)) {
          throw new Error('Electrical validation failed: invalid part identifier.');
        }
        if (p.type === 'led' || p.type === 'button') {
          if (!Number.isInteger(p.pin) || p.pin < 0 || p.pin > 39) {
            throw new Error(`Electrical validation failed: ${p.id}: invalid GPIO pin.`);
          }
        }
        if (p.type === 'led') {
          if (!Number.isInteger(p.resistance) || p.resistance < 220 || p.resistance > 10000) {
            throw new Error(`Electrical validation failed: ${p.id}: choose a 220–10000 Ω series resistor.`);
          }
        }
      }
    }

    const bw = isFiniteNumber(project.boardWidth) ? project.boardWidth : 28;
    const bl = isFiniteNumber(project.boardLength) ? project.boardLength : 52;
    const parts = Array.isArray(project.parts) ? project.parts : [];

    // Net list mapping
    const nets = [
      '(net 0 "")',
      '(net 1 "GND")',
      '(net 2 "+3.3V")'
    ];
    let nextNetId = 3;
    const netNameToId = new Map([
      ['', 0],
      ['GND', 1],
      ['+3.3V', 2]
    ]);

    function getOrCreateNet(name) {
      if (netNameToId.has(name)) {
        return netNameToId.get(name);
      }
      const id = nextNetId++;
      netNameToId.set(name, id);
      nets.push(`(net ${id} "${name}")`);
      return id;
    }

    const gpioNetMap = new Map();
    const ledInfoList = [];
    const buttonInfoList = [];
    const i2cInfoList = [];

    const SAFE_PART_ID_RE = /^[a-z][a-z0-9_]{0,23}$/i;
    for (const p of parts) {
      if (!p || typeof p.id !== 'string' || !SAFE_PART_ID_RE.test(p.id)) {
        throw new Error('Electrical validation failed: invalid part identifier.');
      }
      if ((p.type === 'led' || p.type === 'button') && (!Number.isInteger(p.pin) || p.pin < 0 || p.pin > 39)) {
        throw new Error(`Electrical validation failed: ${p.id}: invalid GPIO pin.`);
      }
      if (p.type === 'led') {
        const pin = p.pin;
        const mcuNetName = `GPIO${pin}_${p.id.toUpperCase()}`;
        const mcuNetId = getOrCreateNet(mcuNetName);
        const resNetName = `NET_R_${p.id.toUpperCase()}_TO_LED`;
        const resNetId = getOrCreateNet(resNetName);
        gpioNetMap.set(pin, { netId: mcuNetId, netName: mcuNetName });
        ledInfoList.push({
          part: p,
          mcuNetId,
          mcuNetName,
          resNetId,
          resNetName,
          resistance: p.resistance || 330
        });
      } else if (p.type === 'button') {
        const pin = p.pin;
        const mcuNetName = `GPIO${pin}_${p.id.toUpperCase()}`;
        const mcuNetId = getOrCreateNet(mcuNetName);
        gpioNetMap.set(pin, { netId: mcuNetId, netName: mcuNetName });
        buttonInfoList.push({
          part: p,
          mcuNetId,
          mcuNetName
        });
      } else if (p.type === 'i2c') {
        const sdaNetId = getOrCreateNet('GPIO21_SDA');
        const sclNetId = getOrCreateNet('GPIO22_SCL');
        gpioNetMap.set(21, { netId: sdaNetId, netName: 'GPIO21_SDA' });
        gpioNetMap.set(22, { netId: sclNetId, netName: 'GPIO22_SCL' });
        i2cInfoList.push({
          part: p,
          sdaNetId,
          sclNetId
        });
      }
    }

    // Footprints
    const footprints = [];

    // 1. ESP32 DevKit Classic 30-Pin Footprint (U1)
    const devkitPins = [
      // Left side: Pin 1..15, x = -11.43, y = -17.78 + (pin - 1) * 2.54 (antenna/top to USB/bottom)
      { pin: 1, side: 'left', name: 'EN', gpio: null, rect: true },
      { pin: 2, side: 'left', name: 'VP', gpio: 36 },
      { pin: 3, side: 'left', name: 'VN', gpio: 39 },
      { pin: 4, side: 'left', name: 'D34', gpio: 34 },
      { pin: 5, side: 'left', name: 'D35', gpio: 35 },
      { pin: 6, side: 'left', name: 'D32', gpio: 32 },
      { pin: 7, side: 'left', name: 'D33', gpio: 33 },
      { pin: 8, side: 'left', name: 'D25', gpio: 25 },
      { pin: 9, side: 'left', name: 'D26', gpio: 26 },
      { pin: 10, side: 'left', name: 'D27', gpio: 27 },
      { pin: 11, side: 'left', name: 'D14', gpio: 14 },
      { pin: 12, side: 'left', name: 'D12', gpio: 12 },
      { pin: 13, side: 'left', name: 'D13', gpio: 13 },
      { pin: 14, side: 'left', name: 'GND', gpio: null, fixedNet: 1, fixedNetName: 'GND' },
      { pin: 15, side: 'left', name: 'VIN', gpio: null },

      // Right side: Pin 16..30, x = +11.43, y = -17.78 + (pin - 16) * 2.54 (antenna/top to USB/bottom)
      { pin: 16, side: 'right', name: 'D23', gpio: 23 },
      { pin: 17, side: 'right', name: 'D22', gpio: 22 }, // SCL
      { pin: 18, side: 'right', name: 'TX0', gpio: 1 },
      { pin: 19, side: 'right', name: 'RX0', gpio: 3 },
      { pin: 20, side: 'right', name: 'D21', gpio: 21 }, // SDA
      { pin: 21, side: 'right', name: 'D19', gpio: 19 },
      { pin: 22, side: 'right', name: 'D18', gpio: 18 },
      { pin: 23, side: 'right', name: 'D5', gpio: 5 },
      { pin: 24, side: 'right', name: 'D17', gpio: 17 }, // TX2
      { pin: 25, side: 'right', name: 'D16', gpio: 16 }, // RX2
      { pin: 26, side: 'right', name: 'D4', gpio: 4 },
      { pin: 27, side: 'right', name: 'D2', gpio: 2 },
      { pin: 28, side: 'right', name: 'D15', gpio: 15 },
      { pin: 29, side: 'right', name: 'GND', gpio: null, fixedNet: 1, fixedNetName: 'GND' },
      { pin: 30, side: 'right', name: '3V3', gpio: null, fixedNet: 2, fixedNetName: '+3.3V' }
    ];

    const mcuPads = [];
    for (const dp of devkitPins) {
      const x = dp.side === 'left' ? -11.43 : 11.43;
      const idxInCol = dp.pin <= 15 ? dp.pin - 1 : dp.pin - 16;
      const y = -17.78 + idxInCol * 2.54;
      let padNetId = 0;
      let padNetName = '';
      if (dp.fixedNet) {
        padNetId = dp.fixedNet;
        padNetName = dp.fixedNetName;
      } else if (dp.gpio !== null && gpioNetMap.has(dp.gpio)) {
        const mapping = gpioNetMap.get(dp.gpio);
        padNetId = mapping.netId;
        padNetName = mapping.netName;
      }
      const netClause = padNetId > 0 ? ` (net ${padNetId} "${padNetName}")` : ' (net 0 "")';
      const shape = dp.rect ? 'rect' : 'circle';
      mcuPads.push(`    (pad "${dp.pin}" thru_hole ${shape} (at ${x.toFixed(2)} ${y.toFixed(2)}) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask")${netClause})`);
    }

    footprints.push(`
  (footprint "Zephyr:ESP32-DevKit-Classic" (layer "F.Cu")
    (at ${bw / 2} ${bl / 2})
    (descr "ESP32 DevKit Classic 30-pin DIP layout")
    (fp_text reference "U1" (at 0 -22) (layer "F.SilkS") (effects (font (size 1 1) (thickness 0.15))))
    (fp_text value "ESP32-WROOM-32" (at 0 22) (layer "F.Fab") (effects (font (size 1 1) (thickness 0.15))))
    (fp_line (start -12.7 -20) (end 12.7 -20) (layer "F.SilkS") (width 0.15))
    (fp_line (start 12.7 -20) (end 12.7 20) (layer "F.SilkS") (width 0.15))
    (fp_line (start 12.7 20) (end -12.7 20) (layer "F.SilkS") (width 0.15))
    (fp_line (start -12.7 20) (end -12.7 -20) (layer "F.SilkS") (width 0.15))
${mcuPads.join('\n')}
  )`);

    // 2. Peripheral Footprints (Series Resistors, LEDs, Buttons, I2C)
    const peripheralItems = [];
    for (let i = 0; i < ledInfoList.length; i++) {
      peripheralItems.push({
        type: 'led',
        item: ledInfoList[i],
        refIdx: i + 1,
        halfHeight: 0.8
      });
    }
    for (let i = 0; i < buttonInfoList.length; i++) {
      peripheralItems.push({
        type: 'button',
        item: buttonInfoList[i],
        refIdx: i + 1,
        halfHeight: 3.25
      });
    }
    for (let i = 0; i < i2cInfoList.length; i++) {
      peripheralItems.push({
        type: 'i2c',
        item: i2cInfoList[i],
        refIdx: i + 1,
        halfHeight: 0.85
      });
    }

    const peripheralCount = peripheralItems.length;
    const minY = 14.0;
    const lastHalfHeight = peripheralCount > 0 ? peripheralItems[peripheralCount - 1].halfHeight : 0;
    // Keep all peripheral pads clear of Connector_Keepout (y >= bl - 6.0) by at least 0.55 mm
    const maxY = bl - 6.0 - lastHalfHeight - 0.55;
    if (maxY <= minY && peripheralCount > 0) {
      throw new Error(`PCB layout exceeds board dimensions: board length ${bl}mm cannot accommodate peripheral components.`);
    }

    if (peripheralCount === 1) {
      peripheralItems[0].y = (minY + maxY) / 2;
    } else if (peripheralCount > 1) {
      const minSpacings = [];
      let totalMinSpacing = 0;
      for (let i = 0; i < peripheralCount - 1; i++) {
        const s = peripheralItems[i].halfHeight + peripheralItems[i + 1].halfHeight + 0.5;
        minSpacings.push(s);
        totalMinSpacing += s;
      }
      const availableHeight = maxY - minY;
      if (totalMinSpacing > availableHeight) {
        throw new Error(`PCB layout exceeds board dimensions: cannot fit ${peripheralCount} peripheral components within ${bl}mm board length without copper collisions (required: ${totalMinSpacing.toFixed(1)}mm, available: ${availableHeight.toFixed(1)}mm).`);
      }
      const extra = availableHeight - totalMinSpacing;
      const extraPerGap = extra / (peripheralCount - 1);
      peripheralItems[0].y = minY;
      for (let i = 0; i < peripheralCount - 1; i++) {
        peripheralItems[i + 1].y = peripheralItems[i].y + minSpacings[i] + extraPerGap;
      }
    }

    const cx = bw / 2;
    for (const pItem of peripheralItems) {
      const y = pItem.y;
      if (pItem.type === 'led') {
        const item = pItem.item;
        const p = item.part;
        const refIdx = pItem.refIdx;
        // Series Resistor Footprint (in-series between MCU GPIO and LED Anode)
        footprints.push(`
  (footprint "Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P7.62mm_Horizontal" (layer "F.Cu")
    (at ${(cx - 5).toFixed(2)} ${y.toFixed(2)})
    (descr "Series Resistor for ${p.id}")
    (fp_text reference "R${refIdx}" (at 0 -2.2) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))
    (fp_text value "${item.resistance} Ω" (at 0 2.2) (layer "F.Fab") (effects (font (size 0.8 0.8) (thickness 0.12))))
    (pad "1" thru_hole circle (at -3.81 0) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net ${item.mcuNetId} "${item.mcuNetName}"))
    (pad "2" thru_hole circle (at 3.81 0) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net ${item.resNetId} "${item.resNetName}"))
  )`);

        // LED Footprint (KiCad convention: Pad 1 is Cathode/K -> GND, Pad 2 is Anode/A -> Resistor output)
        footprints.push(`
  (footprint "LED_THT:LED_D3.0mm" (layer "F.Cu")
    (at ${(cx + 5).toFixed(2)} ${y.toFixed(2)})
    (descr "3mm Through-Hole LED ${p.id}")
    (fp_text reference "D${refIdx}" (at 0 -2.5) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))
    (fp_text value "${p.id}" (at 0 2.5) (layer "F.Fab") (effects (font (size 0.8 0.8) (thickness 0.12))))
    (pad "1" thru_hole rect (at -1.27 0) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 1 "GND"))
    (pad "2" thru_hole circle (at 1.27 0) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net ${item.resNetId} "${item.resNetName}"))
  )`);
      } else if (pItem.type === 'button') {
        const item = pItem.item;
        const p = item.part;
        const refIdx = pItem.refIdx;
        footprints.push(`
  (footprint "Button_Switch_THT:SW_PUSH_6mm" (layer "F.Cu")
    (at ${cx.toFixed(2)} ${y.toFixed(2)})
    (descr "6x6mm Tactile Pushbutton ${p.id}")
    (fp_text reference "SW${refIdx}" (at 0 -4) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))
    (fp_text value "${p.id}" (at 0 4) (layer "F.Fab") (effects (font (size 0.8 0.8) (thickness 0.12))))
    (fp_line (start -3 -3) (end 3 -3) (layer "F.SilkS") (width 0.15))
    (fp_line (start 3 -3) (end 3 3) (layer "F.SilkS") (width 0.15))
    (fp_line (start 3 3) (end -3 3) (layer "F.SilkS") (width 0.15))
    (fp_line (start -3 3) (end -3 -3) (layer "F.SilkS") (width 0.15))
    (pad "1" thru_hole circle (at -3.25 -2.25) (size 2 2) (drill 1.1) (layers "*.Cu" "*.Mask") (net ${item.mcuNetId} "${item.mcuNetName}"))
    (pad "1" thru_hole circle (at 3.25 -2.25) (size 2 2) (drill 1.1) (layers "*.Cu" "*.Mask") (net ${item.mcuNetId} "${item.mcuNetName}"))
    (pad "2" thru_hole circle (at -3.25 2.25) (size 2 2) (drill 1.1) (layers "*.Cu" "*.Mask") (net 1 "GND"))
    (pad "2" thru_hole circle (at 3.25 2.25) (size 2 2) (drill 1.1) (layers "*.Cu" "*.Mask") (net 1 "GND"))
  )`);
      } else if (pItem.type === 'i2c') {
        const item = pItem.item;
        const p = item.part;
        const refIdx = pItem.refIdx;
        footprints.push(`
  (footprint "Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical" (layer "F.Cu")
    (at ${cx.toFixed(2)} ${y.toFixed(2)})
    (descr "4-Pin I2C Header (${p.id})")
    (fp_text reference "J${refIdx}" (at 0 -2.5) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))
    (fp_text value "I2C" (at 0 2.5) (layer "F.Fab") (effects (font (size 0.8 0.8) (thickness 0.12))))
    (pad "1" thru_hole rect (at -3.81 0) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net 2 "+3.3V"))
    (pad "2" thru_hole circle (at -1.27 0) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net 1 "GND"))
    (pad "3" thru_hole circle (at 1.27 0) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net ${item.sdaNetId} "GPIO21_SDA"))
    (pad "4" thru_hole circle (at 3.81 0) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net ${item.sclNetId} "GPIO22_SCL"))
  )`);
      }
    }

    // 4 Corner mounting holes for enclosure standoffs
    footprints.push(`
  (footprint "MountingHole:MountingHole_2.7mm_M2.5" (layer "F.Cu") (at 3 3)
    (descr "M2.5 Mounting Hole")
    (pad "" np_thru_hole circle (at 0 0) (size 2.7 2.7) (drill 2.7) (layers "*.Cu" "*.Mask")))`);
    footprints.push(`
  (footprint "MountingHole:MountingHole_2.7mm_M2.5" (layer "F.Cu") (at ${bw - 3} 3)
    (descr "M2.5 Mounting Hole")
    (pad "" np_thru_hole circle (at 0 0) (size 2.7 2.7) (drill 2.7) (layers "*.Cu" "*.Mask")))`);
    footprints.push(`
  (footprint "MountingHole:MountingHole_2.7mm_M2.5" (layer "F.Cu") (at 3 ${bl - 3})
    (descr "M2.5 Mounting Hole")
    (pad "" np_thru_hole circle (at 0 0) (size 2.7 2.7) (drill 2.7) (layers "*.Cu" "*.Mask")))`);
    footprints.push(`
  (footprint "MountingHole:MountingHole_2.7mm_M2.5" (layer "F.Cu") (at ${bw - 3} ${bl - 3})
    (descr "M2.5 Mounting Hole")
    (pad "" np_thru_hole circle (at 0 0) (size 2.7 2.7) (drill 2.7) (layers "*.Cu" "*.Mask")))`);

    // Invariant 1: Verify every pad's full copper extent stays inside Edge.Cuts [0, bw] x [0, bl]
    // Invariant 2: Verify zero copper collisions across pads of different electrical nets
    const allParsedPads = [];
    for (const fp of footprints) {
      const atMatch = fp.match(/\(at\s+([-\d.]+)\s+([-\d.]+)\)/);
      if (!atMatch) continue;
      const fx = parseFloat(atMatch[1]);
      const fy = parseFloat(atMatch[2]);
      const padLines = fp.split('\n').filter(l => l.includes('(pad '));
      for (const line of padLines) {
        const pm = line.match(/\(pad\s+"([^"]*)"\s+(?:thru_hole|np_thru_hole)\s+(?:rect|circle)\s+\(at\s+([-\d.]+)\s+([-\d.]+)\)\s+\(size\s+([-\d.]+)\s+([-\d.]+)\)/);
        if (!pm) continue;
        const padNum = pm[1];
        const px = parseFloat(pm[2]);
        const py = parseFloat(pm[3]);
        const sx = parseFloat(pm[4]);
        const sy = parseFloat(pm[5]);
        const r = Math.max(sx, sy) / 2;
        const absX = fx + px;
        const absY = fy + py;
        if (absX - r < -1e-4 || absX + r > bw + 1e-4 || absY - r < -1e-4 || absY + r > bl + 1e-4) {
          throw new Error(`Footprint pad ${padNum} at (${absX.toFixed(2)}, ${absY.toFixed(2)}) extends outside PCB boundary [0..${bw}, 0..${bl}]`);
        }
        const netM = line.match(/\(net\s+(\d+)\s+"([^"]*)"\)/);
        const netId = netM ? parseInt(netM[1], 10) : 0;
        const netName = netM ? netM[2] : '';
        allParsedPads.push({
          pad: padNum,
          absX,
          absY,
          radius: r,
          netId,
          netName
        });
      }
    }

    for (let i = 0; i < allParsedPads.length; i++) {
      for (let j = i + 1; j < allParsedPads.length; j++) {
        const p1 = allParsedPads[i];
        const p2 = allParsedPads[j];
        if (p1.netId > 0 && p2.netId > 0 && p1.netId === p2.netId) continue;
        const dist = Math.hypot(p1.absX - p2.absX, p1.absY - p2.absY);
        const clearance = dist - (p1.radius + p2.radius);
        if (clearance < 0.5 - 1e-4) {
          throw new Error(`PCB layout exceeds board dimensions: copper collision between pad at (${p1.absX.toFixed(2)}, ${p1.absY.toFixed(2)}) and pad at (${p2.absX.toFixed(2)}, ${p2.absY.toFixed(2)}): clearance is ${clearance.toFixed(3)}mm < 0.5mm.`);
        }
      }
    }

    // Edge.Cuts board outline
    const outline = `
  (gr_line (start 0 0) (end ${bw} 0) (layer "Edge.Cuts") (width 0.15))
  (gr_line (start ${bw} 0) (end ${bw} ${bl}) (layer "Edge.Cuts") (width 0.15))
  (gr_line (start ${bw} ${bl}) (end 0 ${bl}) (layer "Edge.Cuts") (width 0.15))
  (gr_line (start 0 ${bl}) (end 0 0) (layer "Edge.Cuts") (width 0.15))`;

    // RF Antenna Keepout Zone (under 2.4 GHz PCB meander antenna, clear of U1 pads 1/16 and corner mounting holes)
    const rfMinX = Math.min(bw / 2 - 2, 5.0);
    const rfMaxX = Math.max(bw / 2 + 2, bw - 5.0);
    const rfMaxY = Math.max(1.5, Math.min(9, (bl / 2 - 17.78 - 0.85) - 0.55));
    const rfKeepout = `
  (zone (net 0) (net_name "RF_Antenna_Keepout") (layer "F.Cu") (hatch edge 0.5)
    (connect_pads (clearance 0.5))
    (min_thickness 0.25)
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (fill (thermal_gap 0.5) (thermal_bridge_width 0.5))
    (polygon (pts (xy ${rfMinX.toFixed(2)} 1) (xy ${rfMaxX.toFixed(2)} 1) (xy ${rfMaxX.toFixed(2)} ${rfMaxY.toFixed(2)}) (xy ${rfMinX.toFixed(2)} ${rfMaxY.toFixed(2)})))
  )
  (zone (net 0) (net_name "RF_Antenna_Keepout_B") (layer "B.Cu") (hatch edge 0.5)
    (connect_pads (clearance 0.5))
    (min_thickness 0.25)
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (fill (thermal_gap 0.5) (thermal_bridge_width 0.5))
    (polygon (pts (xy ${rfMinX.toFixed(2)} 1) (xy ${rfMaxX.toFixed(2)} 1) (xy ${rfMaxX.toFixed(2)} ${rfMaxY.toFixed(2)}) (xy ${rfMinX.toFixed(2)} ${rfMaxY.toFixed(2)})))
  )`;

    // Connector Keepout Zone (near USB edge)
    const connKeepout = `
  (zone (net 0) (net_name "Connector_Keepout") (layer "F.Cu") (hatch edge 0.5)
    (connect_pads (clearance 0.5))
    (min_thickness 0.25)
    (keepout (tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed))
    (fill (thermal_gap 0.5) (thermal_bridge_width 0.5))
    (polygon (pts (xy ${bw / 2 - 7} ${bl - 6}) (xy ${bw / 2 + 7} ${bl - 6}) (xy ${bw / 2 + 7} ${bl}) (xy ${bw / 2 - 7} ${bl})))
  )`;

    const pcbText = `(kicad_pcb (version 20211014) (generator "Zephyr Foundry")
  (general (thickness 1.6))
  (layers
    (0 "F.Cu" signal)
    (31 "B.Cu" signal)
    (32 "B.Adhes" user "B.Adhesive")
    (33 "F.Adhes" user "F.Adhesive")
    (34 "B.Paste" user)
    (35 "F.Paste" user)
    (36 "B.SilkS" user "B.Silkscreen")
    (37 "F.SilkS" user "F.Silkscreen")
    (38 "B.Mask" user)
    (39 "F.Mask" user)
    (40 "Edge.Cuts" user)
    (44 "Margin" user)
    (48 "B.Fab" user)
    (49 "F.Fab" user)
  )
  (setup
    (pad_to_mask_clearance 0.05)
    (solder_mask_min_width 0.1)
  )
  ${nets.join('\n  ')}
  ${outline}
  ${rfKeepout}
  ${connKeepout}
  ${footprints.join('\n')}
)
`;
    // Invariant 3 (SYS-030): Internal DRC enforcing zero plated pad overlap with any pads-not-allowed keepout zone
    checkKiCadKeepoutDrc(pcbText);
    return pcbText;
  }

  function parseSExpr(text) {
    const tokens = [];
    let i = 0;
    const len = text.length;
    while (i < len) {
      const ch = text[i];
      if (ch === '(') {
        tokens.push({ type: 'lparen', value: '(' });
        i++;
      } else if (ch === ')') {
        tokens.push({ type: 'rparen', value: ')' });
        i++;
      } else if (ch === '"') {
        let s = '';
        i++;
        let closed = false;
        while (i < len) {
          if (text[i] === '"') {
            closed = true;
            i++;
            break;
          }
          if (text[i] === '\\' && i + 1 < len) {
            i++;
          }
          s += text[i++];
        }
        if (!closed) {
          throw new Error('Unbalanced KiCad S-expression: unclosed quoted string');
        }
        tokens.push({ type: 'atom', value: s });
      } else if (/\s/.test(ch)) {
        i++;
      } else {
        let s = '';
        while (i < len && !/\s/.test(text[i]) && text[i] !== '(' && text[i] !== ')') {
          s += text[i++];
        }
        tokens.push({ type: 'atom', value: s });
      }
    }
    let pos = 0;
    const MAX_SEXPR_DEPTH = 64;
    function readList(depth = 0) {
      if (depth >= MAX_SEXPR_DEPTH) {
        throw new Error('Maximum S-expression nesting depth exceeded');
      }
      const list = [];
      pos++; // skip lparen
      while (pos < tokens.length && tokens[pos].type !== 'rparen') {
        if (tokens[pos].type === 'lparen') list.push(readList(depth + 1));
        else list.push(tokens[pos++].value);
      }
      if (pos >= tokens.length || tokens[pos].type !== 'rparen') {
        throw new Error('Unbalanced KiCad S-expression: missing closing parenthesis');
      }
      pos++; // skip rparen
      return list;
    }
    const roots = [];
    while (pos < tokens.length) {
      if (tokens[pos].type === 'lparen') {
        roots.push(readList(0));
      } else if (tokens[pos].type === 'rparen') {
        throw new Error('Unbalanced KiCad S-expression: unexpected closing parenthesis');
      } else {
        pos++;
      }
    }
    return roots;
  }

  function pointInPolygon(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointToSegmentDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-12) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function clipPolygonHalfPlane(poly, isInside, intersect) {
    const out = [];
    if (poly.length === 0) return out;
    let prev = poly[poly.length - 1];
    let prevIn = isInside(prev);
    for (let i = 0; i < poly.length; i++) {
      const curr = poly[i];
      const currIn = isInside(curr);
      if (currIn) {
        if (!prevIn) out.push(intersect(prev, curr));
        out.push(curr);
      } else if (prevIn) {
        out.push(intersect(prev, curr));
      }
      prev = curr;
      prevIn = currIn;
    }
    return out;
  }

  function polygonSignedArea(poly) {
    let area2 = 0;
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      area2 += p1[0] * p2[1] - p2[0] * p1[1];
    }
    return 0.5 * area2;
  }

  function clipPolygonToRect(poly, minX, maxX, minY, maxY) {
    let res = poly;
    res = clipPolygonHalfPlane(
      res,
      p => p[0] >= minX,
      (a, b) => {
        const t = (minX - a[0]) / (b[0] - a[0]);
        return [minX, a[1] + t * (b[1] - a[1])];
      }
    );
    res = clipPolygonHalfPlane(
      res,
      p => p[0] <= maxX,
      (a, b) => {
        const t = (maxX - a[0]) / (b[0] - a[0]);
        return [maxX, a[1] + t * (b[1] - a[1])];
      }
    );
    res = clipPolygonHalfPlane(
      res,
      p => p[1] >= minY,
      (a, b) => {
        const t = (minY - a[1]) / (b[1] - a[1]);
        return [a[0] + t * (b[0] - a[0]), minY];
      }
    );
    res = clipPolygonHalfPlane(
      res,
      p => p[1] <= maxY,
      (a, b) => {
        const t = (maxY - a[1]) / (b[1] - a[1]);
        return [a[0] + t * (b[0] - a[0]), maxY];
      }
    );
    return res;
  }

  function checkKiCadKeepoutDrc(kicadText) {
    if (typeof kicadText !== 'string') {
      throw new Error('KiCad DRC check requires S-expression string');
    }
    const roots = parseSExpr(kicadText);
    const pcb = roots.find(n => Array.isArray(n) && n[0] === 'kicad_pcb');
    if (!pcb) {
      throw new Error('KiCad DRC check requires a (kicad_pcb ...) root node');
    }
    const findChild = (node, tag) => node.find(c => Array.isArray(c) && c[0] === tag);
    const findChildren = (node, tag) => node.filter(c => Array.isArray(c) && c[0] === tag);

    const zones = [];
    for (const zNode of findChildren(pcb, 'zone')) {
      const keepoutNode = findChild(zNode, 'keepout');
      if (!keepoutNode) continue;
      const padsNotAllowed = findChildren(keepoutNode, 'pads').some(p => p[1] === 'not_allowed');
      if (!padsNotAllowed) continue;
      const polyNode = findChild(zNode, 'polygon');
      const ptsNode = polyNode ? findChild(polyNode, 'pts') : null;
      if (!ptsNode) continue;
      const pts = findChildren(ptsNode, 'xy')
        .map(p => [Number(p[1]), Number(p[2])])
        .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
      if (pts.length < 3) continue;
      const netNameNode = findChild(zNode, 'net_name');
      const nameNode = findChild(zNode, 'name');
      zones.push({
        name: (netNameNode && netNameNode[1]) || (nameNode && nameNode[1]) || 'keepout',
        pts
      });
    }

    const PLATED_PAD_TYPES = new Set(['thru_hole', 'smd', 'connect']);
    const violations = [];
    for (const fp of findChildren(pcb, 'footprint')) {
      const fpAt = findChild(fp, 'at');
      if (!fpAt) continue;
      const fx = Number(fpAt[1]), fy = Number(fpAt[2]);
      const fAngleDeg = fpAt[3] !== undefined ? Number(fpAt[3]) : 0;
      if (!Number.isFinite(fx) || !Number.isFinite(fy) || !Number.isFinite(fAngleDeg)) continue;
      const fRad = (fAngleDeg * Math.PI) / 180;
      const cosF = Math.cos(fRad), sinF = Math.sin(fRad);

      let ref = 'FP';
      const fpRefText = findChildren(fp, 'fp_text').find(n => n[1] === 'reference');
      const fpRefProp = findChildren(fp, 'property').find(n => n[1] === 'Reference');
      if (fpRefText && fpRefText[2]) ref = fpRefText[2];
      else if (fpRefProp && fpRefProp[2]) ref = fpRefProp[2];

      for (const pad of findChildren(fp, 'pad')) {
        const padNum = pad[1] || '';
        const padType = pad[2] || '';
        const padShape = pad[3] || 'rect';
        if (!PLATED_PAD_TYPES.has(padType)) continue;
        const pAt = findChild(pad, 'at');
        const pSize = findChild(pad, 'size');
        if (!pAt || !pSize) continue;
        const px = Number(pAt[1]), py = Number(pAt[2]);
        const pAngleDeg = pAt[3] !== undefined ? Number(pAt[3]) : fAngleDeg;
        const sx = Number(pSize[1]), sy = Number(pSize[2]);
        if (![px, py, pAngleDeg, sx, sy].every(Number.isFinite)) continue;

        // KiCad Y-down CCW footprint transform
        const ax = fx + px * cosF + py * sinF;
        const ay = fy - px * sinF + py * cosF;
        const hw = sx / 2, hh = sy / 2;

        for (const z of zones) {
          let overlaps = false;
          if (padShape === 'circle') {
            const r = Math.max(hw, hh);
            if (pointInPolygon(ax, ay, z.pts)) {
              overlaps = true;
            } else {
              for (let i = 0, j = z.pts.length - 1; i < z.pts.length; j = i++) {
                if (pointToSegmentDist(ax, ay, z.pts[j][0], z.pts[j][1], z.pts[i][0], z.pts[i][1]) < r - 1e-4) {
                  overlaps = true;
                  break;
                }
              }
            }
          } else {
            // Exact Sutherland-Hodgman polygon clipping in pad-local frame against shrunk pad interior
            const pRad = (pAngleDeg * Math.PI) / 180;
            const u0x = Math.cos(pRad), u0y = -Math.sin(pRad);
            const u1x = Math.sin(pRad), u1y = Math.cos(pRad);
            const localPoly = z.pts.map(([zx, zy]) => {
              const dx = zx - ax, dy = zy - ay;
              return [dx * u0x + dy * u0y, dx * u1x + dy * u1y];
            });
            const eps = 1e-4;
            if (hw > eps && hh > eps) {
              const clipped = clipPolygonToRect(localPoly, -hw + eps, hw - eps, -hh + eps, hh - eps);
              if (clipped.length >= 3 && Math.abs(polygonSignedArea(clipped)) > 1e-8) {
                overlaps = true;
              }
            }
          }
          if (overlaps) {
            violations.push(`Keepout DRC violation: pad ${ref}.${padNum} (${padType}/${padShape}) at (${ax.toFixed(2)}, ${ay.toFixed(2)}) overlaps ${z.name}`);
          }
        }
      }
    }
    if (violations.length > 0) {
      throw new Error(violations.join('; '));
    }
    return { pass: true, zonesChecked: zones.length, violations: [] };
  }

  // -------------------------------------------------------------
  // 7. Binary glTF 2.0 (.glb) Exporter
  // -------------------------------------------------------------

  function exportGLB(project, model, options = {}) {
    if (!model || !model.base || !model.lid) {
      throw new Error('Invalid model for GLB export: expected base and lid meshes');
    }

    const baseTris = model.base.tris;
    const lidTris = model.lid.tris;
    if (!Array.isArray(baseTris) || baseTris.length === 0 || !Array.isArray(lidTris) || lidTris.length === 0) {
      throw new Error('Invalid model for GLB export: base and lid meshes must contain at least one triangle (glTF 2.0 requires non-empty accessors)');
    }
    const { x: sx, y: sy, z: sz } = resolveCaliperScale(options.caliperScale || project?.caliperScale);

    // Proper right-handed rotation from Foundry Z-up (x, y, z) to glTF 2.0 Y-up (x, z, -y) (det = +1)
    // Round via Math.fround() and normalize -0 -> 0 before min/max computation so accessor extrema match packed Float32Array bit-for-bit.
    const toScaledYUp = p => {
      if (!Array.isArray(p) || p.length < 3 ||
          !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) {
        throw new Error('Invalid model for GLB export: vertex coordinates must be finite numbers');
      }
      const x = Math.fround(p[0] * sx) || 0;
      const y = Math.fround(p[2] * sz) || 0;
      const z = Math.fround(-(p[1] * sy)) || 0;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new Error('Invalid model for GLB export: scaled float32 vertex coordinates must be finite numbers');
      }
      return [x, y, z];
    };

    function processMesh(tris) {
      const vertices = [];
      const normals = [];
      const indices = [];
      const vertMap = new Map();
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];

      for (const [ra, rb, rc] of tris) {
        const a = toScaledYUp(ra);
        const b = toScaledYUp(rb);
        const c = toScaledYUp(rc);
        const ab = sub(b, a);
        const ac = sub(c, a);
        let n = cross(ab, ac);
        const len = Math.hypot(...n);
        if (len > 1e-9) {
          n = [n[0] / len, n[1] / len, n[2] / len];
        } else {
          n = [0, 1, 0];
        }

        // Split vertices by (position, normal) so perpendicular sharp edges keep crisp flat normals
        const nKey = qKey(n, 1e-4);
        for (const p of [a, b, c]) {
          const key = `${qKey(p)}|${nKey}`;
          let idx = vertMap.get(key);
          if (idx === undefined) {
            idx = vertices.length / 3;
            vertMap.set(key, idx);
            vertices.push(p[0], p[1], p[2]);
            normals.push(n[0], n[1], n[2]);
            if (p[0] < min[0]) min[0] = p[0];
            if (p[1] < min[1]) min[1] = p[1];
            if (p[2] < min[2]) min[2] = p[2];
            if (p[0] > max[0]) max[0] = p[0];
            if (p[1] > max[1]) max[1] = p[1];
            if (p[2] > max[2]) max[2] = p[2];
          }
          indices.push(idx);
        }
      }
      if (vertices.length === 0) {
        throw new Error('Invalid model for GLB export: processed mesh has zero vertices');
      }
      return { vertices, normals, indices, min, max };
    }

    const baseData = processMesh(baseTris);
    const lidData = processMesh(lidTris);

    // Select UNSIGNED_INT (5125) when unique vertex count >= 65535 (0xFFFF is primitive restart in WebGL2 glTF 2.0)
    const baseVertCount = baseData.vertices.length / 3;
    const lidVertCount = lidData.vertices.length / 3;
    const baseUseUint32 = baseVertCount >= 65535;
    const lidUseUint32 = lidVertCount >= 65535;
    const baseIdxElemBytes = baseUseUint32 ? 4 : 2;
    const lidIdxElemBytes = lidUseUint32 ? 4 : 2;
    const baseIdxComponentType = baseUseUint32 ? 5125 : 5123;
    const lidIdxComponentType = lidUseUint32 ? 5125 : 5123;

    // Binary buffers packing
    // Buffer layout:
    // 0: Base Pos (Float32Array)
    // 1: Base Norm (Float32Array)
    // 2: Base Idx (Uint16Array or Uint32Array)
    // 3: Lid Pos (Float32Array)
    // 4: Lid Norm (Float32Array)
    // 5: Lid Idx (Uint16Array or Uint32Array)

    const basePosBytes = baseData.vertices.length * 4;
    const baseNormBytes = baseData.normals.length * 4;
    const baseIdxRawBytes = baseData.indices.length * baseIdxElemBytes;
    const baseIdxBytes = Math.ceil(baseIdxRawBytes / 4) * 4;

    const lidPosBytes = lidData.vertices.length * 4;
    const lidNormBytes = lidData.normals.length * 4;
    const lidIdxRawBytes = lidData.indices.length * lidIdxElemBytes;
    const lidIdxBytes = Math.ceil(lidIdxRawBytes / 4) * 4;

    const totalBinLength = basePosBytes + baseNormBytes + baseIdxBytes + lidPosBytes + lidNormBytes + lidIdxBytes;
    const binBuf = new ArrayBuffer(totalBinLength);
    const binView = new DataView(binBuf);

    let offset = 0;

    // Base Position
    const oBasePos = offset;
    for (let i = 0; i < baseData.vertices.length; i++) {
      binView.setFloat32(offset + i * 4, baseData.vertices[i], true);
    }
    offset += basePosBytes;

    // Base Normal
    const oBaseNorm = offset;
    for (let i = 0; i < baseData.normals.length; i++) {
      binView.setFloat32(offset + i * 4, baseData.normals[i], true);
    }
    offset += baseNormBytes;

    // Base Indices
    const oBaseIdx = offset;
    if (baseUseUint32) {
      for (let i = 0; i < baseData.indices.length; i++) {
        binView.setUint32(offset + i * 4, baseData.indices[i], true);
      }
    } else {
      for (let i = 0; i < baseData.indices.length; i++) {
        binView.setUint16(offset + i * 2, baseData.indices[i], true);
      }
    }
    offset += baseIdxBytes;

    // Lid Position
    const oLidPos = offset;
    for (let i = 0; i < lidData.vertices.length; i++) {
      binView.setFloat32(offset + i * 4, lidData.vertices[i], true);
    }
    offset += lidPosBytes;

    // Lid Normal
    const oLidNorm = offset;
    for (let i = 0; i < lidData.normals.length; i++) {
      binView.setFloat32(offset + i * 4, lidData.normals[i], true);
    }
    offset += lidNormBytes;

    // Lid Indices
    const oLidIdx = offset;
    if (lidUseUint32) {
      for (let i = 0; i < lidData.indices.length; i++) {
        binView.setUint32(offset + i * 4, lidData.indices[i], true);
      }
    } else {
      for (let i = 0; i < lidData.indices.length; i++) {
        binView.setUint16(offset + i * 2, lidData.indices[i], true);
      }
    }
    offset += lidIdxBytes;

    const gltfJson = {
      asset: { version: '2.0', generator: 'Zephyr Foundry' },
      extras: {
        zephyr: {
          schema: 'zephyr.interop.v1',
          source: 'foundry',
          units: 'mm',
          board: typeof project?.board === 'string' ? project.board : 'esp32-devkit',
          partCount: Array.isArray(project?.parts) ? project.parts.length : 0
        }
      },
      scene: 0,
      scenes: [{ nodes: [0, 1] }],
      nodes: [
        { name: 'EnclosureBase', mesh: 0 },
        { name: 'EnclosureLid', mesh: 1, translation: [0, ((project?.height || 22) + 5) * sz, 0] }
      ],
      meshes: [
        {
          name: 'BaseMesh',
          primitives: [{
            attributes: { POSITION: 0, NORMAL: 1 },
            indices: 2,
            material: 0
          }]
        },
        {
          name: 'LidMesh',
          primitives: [{
            attributes: { POSITION: 3, NORMAL: 4 },
            indices: 5,
            material: 1
          }]
        }
      ],
      materials: [
        {
          name: 'CasingBase',
          pbrMetallicRoughness: {
            baseColorFactor: [0.76, 0.49, 0.22, 1.0],
            metallicFactor: 0.1,
            roughnessFactor: 0.7
          }
        },
        {
          name: 'CasingLid',
          alphaMode: 'BLEND',
          pbrMetallicRoughness: {
            baseColorFactor: [0.85, 0.69, 0.55, 0.9],
            metallicFactor: 0.2,
            roughnessFactor: 0.5
          }
        }
      ],
      buffers: [{ byteLength: totalBinLength }],
      bufferViews: [
        { buffer: 0, byteOffset: oBasePos, byteLength: basePosBytes, target: 34962 },
        { buffer: 0, byteOffset: oBaseNorm, byteLength: baseNormBytes, target: 34962 },
        { buffer: 0, byteOffset: oBaseIdx, byteLength: baseIdxRawBytes, target: 34963 },
        { buffer: 0, byteOffset: oLidPos, byteLength: lidPosBytes, target: 34962 },
        { buffer: 0, byteOffset: oLidNorm, byteLength: lidNormBytes, target: 34962 },
        { buffer: 0, byteOffset: oLidIdx, byteLength: lidIdxRawBytes, target: 34963 }
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: baseVertCount, type: 'VEC3', min: baseData.min, max: baseData.max },
        { bufferView: 1, componentType: 5126, count: baseData.normals.length / 3, type: 'VEC3' },
        { bufferView: 2, componentType: baseIdxComponentType, count: baseData.indices.length, type: 'SCALAR' },
        { bufferView: 3, componentType: 5126, count: lidVertCount, type: 'VEC3', min: lidData.min, max: lidData.max },
        { bufferView: 4, componentType: 5126, count: lidData.normals.length / 3, type: 'VEC3' },
        { bufferView: 5, componentType: lidIdxComponentType, count: lidData.indices.length, type: 'SCALAR' }
      ]
    };

    const jsonStr = JSON.stringify(gltfJson);
    const jsonBytes = encodeUTF8(jsonStr);
    const paddedJsonLen = Math.ceil(jsonBytes.length / 4) * 4;

    const totalGlbLen = 12 + 8 + paddedJsonLen + 8 + totalBinLength;
    const glbBuf = new ArrayBuffer(totalGlbLen);
    const glbView = new DataView(glbBuf);
    const glbU8 = new Uint8Array(glbBuf);

    // GLB Header
    glbView.setUint32(0, 0x46546c67, true); // Magic: "glTF"
    glbView.setUint32(4, 2, true);          // Version: 2
    glbView.setUint32(8, totalGlbLen, true); // Total length

    // JSON Chunk Header
    glbView.setUint32(12, paddedJsonLen, true);
    glbView.setUint32(16, 0x4e4f534a, true); // Type: "JSON"
    glbU8.fill(0x20, 20, 20 + paddedJsonLen); // Space padding
    glbU8.set(jsonBytes, 20);

    // BIN Chunk Header
    const binHeaderOffset = 20 + paddedJsonLen;
    glbView.setUint32(binHeaderOffset, totalBinLength, true);
    glbView.setUint32(binHeaderOffset + 4, 0x004e4942, true); // Type: "BIN\0"
    glbU8.set(new Uint8Array(binBuf), binHeaderOffset + 8);

    return glbBuf;
  }

  // -------------------------------------------------------------
  // 8. Caliper Physical Scaling & Calibration Coupon Generator
  // -------------------------------------------------------------

  /**
   * Calculates axis-specific shrinkage compensation factors from caliper measurements.
   * Factor k = nominal / measured. Clamped to [0.8, 1.2] safe window.
   */
  function caliperScale(nominal, measured, options = {}) {
    const minScale = isFiniteNumber(options.minScale) ? options.minScale : 0.8;
    const maxScale = isFiniteNumber(options.maxScale) ? options.maxScale : 1.2;

    function calc(nom, meas) {
      if (!isFiniteNumber(nom) || !isFiniteNumber(meas) || meas <= 0) return 1.0;
      const k = nom / meas;
      return Math.max(minScale, Math.min(maxScale, k));
    }

    return {
      x: calc(nominal.x, measured.x),
      y: calc(nominal.y, measured.y),
      z: calc(nominal.z, measured.z)
    };
  }

  function range(...args) {
    const flat = [];
    for (const a of args) {
      if (Array.isArray(a)) flat.push(...a);
      else flat.push(a);
    }
    return [...new Set(flat)].filter(isFiniteNumber).sort((a, b) => a - b);
  }

  function meshGrid(xs, ys, zs, occupied) {
    const tris = [];
    const nx = xs.length - 1, ny = ys.length - 1, nz = zs.length - 1;
    const filled = (i, j, k) => i >= 0 && i < nx && j >= 0 && j < ny && k >= 0 && k < nz &&
      occupied((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2);
    const quad = (a, b, c, d) => { tris.push([a, b, c], [a, c, d]); };

    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        for (let k = 0; k < nz; k++) {
          if (!filled(i, j, k)) continue;
          const a = xs[i], b = xs[i + 1], c = ys[j], d = ys[j + 1], e = zs[k], f = zs[k + 1];
          const A = [a, c, e], B = [b, c, e], C = [b, d, e], D = [a, d, e];
          const E = [a, c, f], F = [b, c, f], G = [b, d, f], H = [a, d, f];
          if (!filled(i - 1, j, k)) quad(A, E, H, D);
          if (!filled(i + 1, j, k)) quad(B, C, G, F);
          if (!filled(i, j - 1, k)) quad(A, B, F, E);
          if (!filled(i, j + 1, k)) quad(D, H, G, C);
          if (!filled(i, j, k - 1)) quad(A, D, C, B);
          if (!filled(i, j, k + 1)) quad(E, F, G, H);
        }
      }
    }
    return tris;
  }

  /**
   * Generates a conformal 2-manifold genus-1 stepped calibration coupon:
   * - 20x20x15 mm base box with a real 10 mm diameter cylindrical through-bore at (6, 6)
   * - 1.2 mm, 2.0 mm, 3.0 mm stepped wall thickness test gauges (Z in [15, 20], Y in [2, 8])
   * - 5 mm height x 8 mm diameter cylindrical boss at (15.5, 15.5) (Z in [15, 20])
   */
  function calibrationCoupon(options = {}) {
    const w = 20, l = 20, baseH = 15, h = 20;
    const sx = 11.25, sy = 11.25;
    const boreCx = 6, boreCy = 6, boreR = 5;
    const bossCx = 15.5, bossCy = 15.5, bossR = 4;
    const segsPerEdge = Number.isInteger(options.segmentsPerEdge) && options.segmentsPerEdge >= 8
      ? options.segmentsPerEdge
      : 24;

    const linspace = (a, b, n) => {
      const out = [];
      for (let i = 0; i <= n; i++) out.push(a + ((b - a) * i) / n);
      return out;
    };

    const xs0 = linspace(0, sx, segsPerEdge);
    const xs1 = range(linspace(sx, w, segsPerEdge), 12.0, 13.2, 14.2, 16.2, 16.8, 19.8);
    const ys0 = range(linspace(0, sy, segsPerEdge), 2.0, 8.0);
    const ys1 = linspace(sy, l, segsPerEdge);

    const buildRing = (xs, ys) => {
      const ring = [];
      const x0 = xs[0], x1 = xs[xs.length - 1];
      const y0 = ys[0], y1 = ys[ys.length - 1];
      for (let i = 0; i < xs.length - 1; i++) ring.push([xs[i], y0]);
      for (let i = 0; i < ys.length - 1; i++) ring.push([x1, ys[i]]);
      for (let i = xs.length - 1; i > 0; i--) ring.push([xs[i], y1]);
      for (let i = ys.length - 1; i > 0; i--) ring.push([x0, ys[i]]);
      return ring;
    };

    const tris = [];
    const quad = (a, b, c, d) => { tris.push([a, b, c], [a, c, d]); };

    // Cell C0: [0, sx] x [0, sy] with 10 mm cylindrical through-bore
    const ring0 = buildRing(xs0, ys0);
    const borePts = ring0.map(([px, py]) => {
      const ang = Math.atan2(py - boreCy, px - boreCx);
      return [boreCx + boreR * Math.cos(ang), boreCy + boreR * Math.sin(ang)];
    });
    for (let i = 0; i < ring0.length; i++) {
      const j = (i + 1) % ring0.length;
      const p0 = ring0[i], p1 = ring0[j], q0 = borePts[i], q1 = borePts[j];
      // Bottom Z=0 annulus (normal -Z)
      quad([p0[0], p0[1], 0], [q0[0], q0[1], 0], [q1[0], q1[1], 0], [p1[0], p1[1], 0]);
      // Top Z=baseH annulus (normal +Z)
      quad([p0[0], p0[1], baseH], [p1[0], p1[1], baseH], [q1[0], q1[1], baseH], [q0[0], q0[1], baseH]);
      // Bore inner cylinder wall (normal inward toward bore center)
      quad([q0[0], q0[1], 0], [q0[0], q0[1], baseH], [q1[0], q1[1], baseH], [q1[0], q1[1], 0]);
    }

    // Cell C1: [sx, w] x [sy, l] with 8 mm cylindrical boss (Z in [baseH, h])
    const ring1 = buildRing(xs1, ys1);
    const bossPts = ring1.map(([px, py]) => {
      const ang = Math.atan2(py - bossCy, px - bossCx);
      return [bossCx + bossR * Math.cos(ang), bossCy + bossR * Math.sin(ang)];
    });
    for (let i = 0; i < ring1.length; i++) {
      const j = (i + 1) % ring1.length;
      const p0 = ring1[i], p1 = ring1[j], q0 = bossPts[i], q1 = bossPts[j];
      // Bottom Z=0 fan (normal -Z)
      tris.push([[bossCx, bossCy, 0], [p1[0], p1[1], 0], [p0[0], p0[1], 0]]);
      // Top Z=baseH annulus outside boss (normal +Z)
      quad([p0[0], p0[1], baseH], [p1[0], p1[1], baseH], [q1[0], q1[1], baseH], [q0[0], q0[1], baseH]);
      // Boss outer cylinder wall (normal outward away from boss center)
      quad([q0[0], q0[1], baseH], [q1[0], q1[1], baseH], [q1[0], q1[1], h], [q0[0], q0[1], h]);
      // Boss top cap fan Z=h (normal +Z)
      tris.push([[bossCx, bossCy, h], [q0[0], q0[1], h], [q1[0], q1[1], h]]);
    }

    // Cell C2: [sx, w] x [0, sy] with 1.2 mm, 2.0 mm, 3.0 mm stepped wall thickness gauges
    const isStep = (X, Y) => {
      if (Y < 2.0 || Y > 8.0) return false;
      return (X >= 12.0 && X <= 13.2) || (X >= 14.2 && X <= 16.2) || (X >= 16.8 && X <= 19.8);
    };
    const nx2 = xs1.length - 1, ny2 = ys0.length - 1;
    const stepAt = (i, j) => i >= 0 && i < nx2 && j >= 0 && j < ny2 &&
      isStep((xs1[i] + xs1[i + 1]) / 2, (ys0[j] + ys0[j + 1]) / 2);
    for (let i = 0; i < nx2; i++) {
      for (let j = 0; j < ny2; j++) {
        const a = xs1[i], b = xs1[i + 1], c = ys0[j], d = ys0[j + 1];
        // Bottom Z=0 face (normal -Z)
        quad([a, c, 0], [a, d, 0], [b, d, 0], [b, c, 0]);
        if (stepAt(i, j)) {
          // Step top face Z=h (normal +Z)
          quad([a, c, h], [b, c, h], [b, d, h], [a, d, h]);
          if (!stepAt(i - 1, j)) quad([a, d, baseH], [a, c, baseH], [a, c, h], [a, d, h]);
          if (!stepAt(i + 1, j)) quad([b, c, baseH], [b, d, baseH], [b, d, h], [b, c, h]);
          if (!stepAt(i, j - 1)) quad([a, c, baseH], [b, c, baseH], [b, c, h], [a, c, h]);
          if (!stepAt(i, j + 1)) quad([b, d, baseH], [a, d, baseH], [a, d, h], [b, d, h]);
        } else {
          // Flat Z=baseH face (normal +Z)
          quad([a, c, baseH], [b, c, baseH], [b, d, baseH], [a, d, baseH]);
        }
      }
    }

    // Cell C3: [0, sx] x [sy, l] flat region
    for (let i = 0; i < xs0.length - 1; i++) {
      for (let j = 0; j < ys1.length - 1; j++) {
        const a = xs0[i], b = xs0[i + 1], c = ys1[j], d = ys1[j + 1];
        quad([a, c, 0], [a, d, 0], [b, d, 0], [b, c, 0]);
        quad([a, c, baseH], [b, c, baseH], [b, d, baseH], [a, d, baseH]);
      }
    }

    // Outer perimeter vertical walls (Z=0 to Z=baseH) using exact shared ticks
    const xsAll = [...xs0, ...xs1.slice(1)];
    const ysAll = [...ys0, ...ys1.slice(1)];
    for (let i = 0; i < xsAll.length - 1; i++) {
      const a = xsAll[i], b = xsAll[i + 1];
      // South wall Y=0 (normal -Y)
      quad([a, 0, 0], [b, 0, 0], [b, 0, baseH], [a, 0, baseH]);
      // North wall Y=l (normal +Y)
      quad([b, l, 0], [a, l, 0], [a, l, baseH], [b, l, baseH]);
    }
    for (let j = 0; j < ysAll.length - 1; j++) {
      const c = ysAll[j], d = ysAll[j + 1];
      // East wall X=w (normal +X)
      quad([w, c, 0], [w, d, 0], [w, d, baseH], [w, c, baseH]);
      // West wall X=0 (normal -X)
      quad([0, d, 0], [0, c, 0], [0, c, baseH], [0, d, baseH]);
    }

    const expectedVolumeMm3 =
      (w * l * baseH) -
      (Math.PI * boreR * boreR * baseH) +
      (Math.PI * bossR * bossR * (h - baseH)) +
      ((1.2 + 2.0 + 3.0) * 6.0 * (h - baseH));

    return {
      tris,
      features: {
        outerBox: [w, l, h],
        baseHeight: baseH,
        boreDiameter: 10,
        boreCenter: [boreCx, boreCy],
        wallSteps: [1.2, 2.0, 3.0],
        bossHeight: 5,
        bossDiameter: 8,
        bossCenter: [bossCx, bossCy],
        expectedVolumeMm3
      }
    };
  }

  // -------------------------------------------------------------
  // Public Interface
  // -------------------------------------------------------------

  return {
    createZip,
    extractZip,
    build3MFFromTris,
    export3MF,
    parse3MF,
    exportOpenSCAD,
    exportCadQuery,
    exportKiCad,
    checkKiCadKeepoutDrc,
    exportGLB,
    exportSTL,
    caliperScale,
    calibrationCoupon
  };
});
