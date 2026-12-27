'use strict';

const FoundryCore = (function makeFoundry() {
  const pins = [16, 17, 18, 19, 23, 25, 26, 27, 32, 33];
  const inputOnlyPins = [34, 35, 36, 39];
  const strapPins = [0, 2, 5, 12, 15];
  const types = {
    led: { label: "LED + resistor", pins: 1, output: true },
    button: { label: "Pushbutton", pins: 1, output: false },
    i2c: { label: "I²C module (3.3 V)", pins: 0, output: false }
  };

  const defaults = () => ({
    schema: 1,
    board: "esp32-devkit-classic",
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 22,
    parts: [
      { id: "led1", type: "led", pin: 18, resistance: 330 },
      { id: "button1", type: "button", pin: 19 },
      { id: "sensor1", type: "i2c", address: 60 }
    ]
  });

  let _utilTypes = null;
  if (typeof require === 'function') {
    try { _utilTypes = require('node:util').types; } catch {}
  }
  const _getProto = Object.getPrototypeOf;
  const _getOwnDesc = Object.getOwnPropertyDescriptor;
  const _getOwnNames = Object.getOwnPropertyNames;
  const _getOwnSyms = Object.getOwnPropertySymbols;
  const _hasOwn = Object.prototype.hasOwnProperty;
  const _objToStr = Object.prototype.toString;
  const _fnToStr = Function.prototype.toString;
  const _isArray = Array.isArray;
  const _isView = ArrayBuffer.isView;
  const _sc = typeof structuredClone === 'function' ? structuredClone : null;
  const _clonedPlainProto = _sc ? _getProto(_sc({})) : null;
  const _isError = typeof Error.isError === 'function' ? Error.isError : null;
  const _subtle = typeof crypto === 'object' && crypto !== null ? crypto.subtle : null;
  const _promiseThen = typeof Promise === 'function' && Promise.prototype ? Promise.prototype.then : null;
  const _inspectSym = Symbol.for('nodejs.util.inspect.custom');

  const _webIdlGetters = [];
  const _platformGetters = [];
  const _jsBuiltinGetters = [];
  const _addG = (arr, Ctor, prop) => {
    if (typeof Ctor === 'function' && Ctor.prototype) {
      const d = _getOwnDesc(Ctor.prototype, prop);
      if (d && typeof d.get === 'function') arr.push(d.get);
    }
  };
  if (typeof Event === 'function') _addG(_webIdlGetters, Event, 'type');
  if (typeof AbortController === 'function') _addG(_webIdlGetters, AbortController, 'signal');
  if (typeof AbortSignal === 'function') _addG(_webIdlGetters, AbortSignal, 'aborted');
  if (typeof TextEncoder === 'function') _addG(_webIdlGetters, TextEncoder, 'encoding');
  if (typeof TextDecoder === 'function') _addG(_webIdlGetters, TextDecoder, 'encoding');
  if (typeof CompressionStream === 'function') _addG(_webIdlGetters, CompressionStream, 'readable');
  if (typeof DecompressionStream === 'function') _addG(_webIdlGetters, DecompressionStream, 'readable');
  if (typeof TextEncoderStream === 'function') _addG(_webIdlGetters, TextEncoderStream, 'encoding');
  if (typeof TextDecoderStream === 'function') _addG(_webIdlGetters, TextDecoderStream, 'encoding');
  if (typeof ByteLengthQueuingStrategy === 'function') _addG(_webIdlGetters, ByteLengthQueuingStrategy, 'highWaterMark');
  if (typeof CountQueuingStrategy === 'function') _addG(_webIdlGetters, CountQueuingStrategy, 'highWaterMark');

  if (typeof URL === 'function') _addG(_platformGetters, URL, 'href');
  if (typeof Blob === 'function') _addG(_platformGetters, Blob, 'size');
  if (typeof Request === 'function') _addG(_platformGetters, Request, 'url');
  if (typeof Response === 'function') _addG(_platformGetters, Response, 'status');
  if (typeof ReadableStream === 'function') _addG(_platformGetters, ReadableStream, 'locked');
  if (typeof WritableStream === 'function') _addG(_platformGetters, WritableStream, 'locked');
  if (typeof TransformStream === 'function') _addG(_platformGetters, TransformStream, 'readable');
  if (typeof MessageChannel === 'function') _addG(_platformGetters, MessageChannel, 'port1');
  if (typeof Intl === 'object' && Intl !== null) _addG(_platformGetters, Intl.Locale, 'baseName');
  if (typeof WebAssembly === 'object' && WebAssembly !== null) {
    _addG(_platformGetters, WebAssembly.Memory, 'buffer');
    _addG(_platformGetters, WebAssembly.Table, 'length');
    _addG(_platformGetters, WebAssembly.Global, 'value');
  }

  _addG(_jsBuiltinGetters, RegExp, 'source');
  _addG(_jsBuiltinGetters, Map, 'size');
  _addG(_jsBuiltinGetters, Set, 'size');
  _addG(_jsBuiltinGetters, ArrayBuffer, 'byteLength');
  if (typeof SharedArrayBuffer === 'function') _addG(_jsBuiltinGetters, SharedArrayBuffer, 'byteLength');
  _addG(_jsBuiltinGetters, DataView, 'byteLength');

  const _platformMethods = [];
  const _jsBuiltinMethods = [];
  const _addM = (arr, proto, prop, args) => {
    if (proto && typeof proto[prop] === 'function') arr.push([proto[prop], args]);
  };
  if (typeof WeakRef === 'function') _addM(_platformMethods, WeakRef.prototype, 'deref', []);
  if (typeof FinalizationRegistry === 'function') _addM(_platformMethods, FinalizationRegistry.prototype, 'unregister', [{}]);
  if (typeof URLSearchParams === 'function') _addM(_platformMethods, URLSearchParams.prototype, 'has', ['']);
  if (typeof Headers === 'function') {
    _addM(_platformMethods, Headers.prototype, 'has', ['x']);
    _addM(_platformMethods, Headers.prototype, _inspectSym, [0, {}]);
  }
  if (typeof FormData === 'function') {
    _addM(_platformMethods, FormData.prototype, 'has', ['x']);
    _addM(_platformMethods, FormData.prototype, _inspectSym, [0, {}]);
  }
  if (typeof Intl === 'object' && Intl !== null) {
    for (const k of ['DateTimeFormat', 'NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'Segmenter', 'DisplayNames']) {
      if (typeof Intl[k] === 'function') _addM(_platformMethods, Intl[k].prototype, 'resolvedOptions', []);
    }
  }

  _addM(_jsBuiltinMethods, Date.prototype, 'getTime', []);
  _addM(_jsBuiltinMethods, WeakMap.prototype, 'has', [null]);
  _addM(_jsBuiltinMethods, WeakSet.prototype, 'has', [null]);
  _addM(_jsBuiltinMethods, Number.prototype, 'valueOf', []);
  _addM(_jsBuiltinMethods, String.prototype, 'valueOf', []);
  _addM(_jsBuiltinMethods, Boolean.prototype, 'valueOf', []);
  if (typeof BigInt === 'function') _addM(_jsBuiltinMethods, BigInt.prototype, 'valueOf', []);
  _addM(_jsBuiltinMethods, Symbol.prototype, 'valueOf', []);

  const _ErrorCtor = Error;
  const _hasCapturedSlot = (v) => {
    if (_isError !== null && _isError(v)) return true;
    for (let i = 0; i < _platformGetters.length; i++) {
      try { _platformGetters[i].call(v); return true; } catch {}
    }
    for (let i = 0; i < _platformMethods.length; i++) {
      try { _platformMethods[i][0].apply(v, _platformMethods[i][1]); return true; } catch {}
    }
    if (!_utilTypes) {
      for (let i = 0; i < _jsBuiltinGetters.length; i++) {
        try { _jsBuiltinGetters[i].call(v); return true; } catch {}
      }
      for (let i = 0; i < _jsBuiltinMethods.length; i++) {
        try { _jsBuiltinMethods[i][0].apply(v, _jsBuiltinMethods[i][1]); return true; } catch {}
      }
      if (_promiseThen !== null) {
        try {
          const p = _promiseThen.call(v, () => {}, () => {});
          if (p && typeof p.catch === 'function') p.catch(() => {});
          return true;
        } catch (e) {
          if (!(e instanceof TypeError)) return true;
        }
      }
    }
    return false;
  };

  const isPlainObj = v => {
    if (v === null || typeof v !== 'object') return false;
    try {
      if (_isArray(v) || _isView(v)) return false;
      if (_getOwnSyms(v).length > 0) return false;
      if (_objToStr.call(v) !== '[object Object]') return false;
      const proto = _getProto(v);
      if (proto !== null && proto !== Object.prototype) {
        if (_getProto(proto) !== null) return false;
        const hopDesc = _getOwnDesc(proto, 'hasOwnProperty');
        const ctorDesc = _getOwnDesc(proto, 'constructor');
        if (!hopDesc || hopDesc.enumerable || typeof hopDesc.value !== 'function') return false;
        if (!ctorDesc || ctorDesc.enumerable || typeof ctorDesc.value !== 'function') return false;
        const ctor = ctorDesc.value;
        const pDesc = _getOwnDesc(ctor, 'prototype');
        if (!pDesc || pDesc.value !== proto || pDesc.writable || pDesc.enumerable || pDesc.configurable) return false;
        if (ctor.name !== 'Object' || typeof ctor.getOwnPropertyDescriptor !== 'function') return false;
        if (!/^function Object\(\)\s*\{\s*\[native code\]\s*\}$/.test(_fnToStr.call(ctor))) return false;
        if (!/^function hasOwnProperty\(\)\s*\{\s*\[native code\]\s*\}$/.test(_fnToStr.call(hopDesc.value))) return false;
        if (!/^function getOwnPropertyDescriptor\(\)\s*\{\s*\[native code\]\s*\}$/.test(_fnToStr.call(ctor.getOwnPropertyDescriptor))) return false;
      }
      if (_subtle !== null && v === _subtle) return false;
      if (_utilTypes) {
        if (
          (typeof _utilTypes.isProxy === 'function' && _utilTypes.isProxy(v)) ||
          (typeof _utilTypes.isDate === 'function' && _utilTypes.isDate(v)) ||
          (typeof _utilTypes.isRegExp === 'function' && _utilTypes.isRegExp(v)) ||
          (typeof _utilTypes.isMap === 'function' && _utilTypes.isMap(v)) ||
          (typeof _utilTypes.isSet === 'function' && _utilTypes.isSet(v)) ||
          (typeof _utilTypes.isWeakMap === 'function' && _utilTypes.isWeakMap(v)) ||
          (typeof _utilTypes.isWeakSet === 'function' && _utilTypes.isWeakSet(v)) ||
          (typeof _utilTypes.isPromise === 'function' && _utilTypes.isPromise(v)) ||
          (typeof _utilTypes.isAnyArrayBuffer === 'function' && _utilTypes.isAnyArrayBuffer(v)) ||
          (typeof _utilTypes.isDataView === 'function' && _utilTypes.isDataView(v)) ||
          (typeof _utilTypes.isBoxedPrimitive === 'function' && _utilTypes.isBoxedPrimitive(v)) ||
          (typeof _utilTypes.isNativeError === 'function' && _utilTypes.isNativeError(v)) ||
          (typeof _utilTypes.isGeneratorObject === 'function' && _utilTypes.isGeneratorObject(v)) ||
          (typeof _utilTypes.isModuleNamespaceObject === 'function' && _utilTypes.isModuleNamespaceObject(v)) ||
          (typeof _utilTypes.isArgumentsObject === 'function' && _utilTypes.isArgumentsObject(v)) ||
          (typeof _utilTypes.isExternal === 'function' && _utilTypes.isExternal(v))
        ) return false;
      }
      let prevStackLimit, silenced = false;
      try {
        prevStackLimit = _ErrorCtor.stackTraceLimit;
        if (typeof prevStackLimit === 'number' && prevStackLimit !== 0) {
          _ErrorCtor.stackTraceLimit = 0;
          silenced = true;
        }
      } catch {}
      try {
        for (let i = 0; i < _webIdlGetters.length; i++) {
          try { _webIdlGetters[i].call(v); return false; } catch {}
        }
        if (_clonedPlainProto !== null) {
          const ownNames = _getOwnNames(v);
          if (ownNames.length <= 16) {
            let shallowSafe = true;
            for (let i = 0; i < ownNames.length; i++) {
              const d = _getOwnDesc(v, ownNames[i]);
              if (!d || !('value' in d) || (d.value !== null && (typeof d.value === 'object' || typeof d.value === 'function' || typeof d.value === 'symbol'))) {
                shallowSafe = false;
                break;
              }
            }
            if (shallowSafe) {
              const cloned = _sc(v);
              if (_getProto(cloned) !== _clonedPlainProto) return false;
              return true;
            }
          }
        }
        if (_hasCapturedSlot(v)) return false;
        return true;
      } finally {
        if (silenced) {
          try { _ErrorCtor.stackTraceLimit = prevStackLimit; } catch {}
        }
      }
    } catch {
      return false;
    }
  };

  const assertDenseBoundedArray = (arr) => {
    if (arr.length > 100000) {
      throw new Error('Maximum array length exceeded');
    }
    if (arr.length > 0) {
      if (_getOwnNames(arr).length < arr.length + 1) {
        throw new Error('Sparse arrays are not supported');
      }
      for (let i = 0; i < arr.length; i++) {
        if (!(i in arr)) throw new Error('Sparse arrays are not supported');
      }
    }
  };

  const safeStr = v => {
    try { return String(v); } catch {
      try { return _objToStr.call(v); } catch { return '[unstringifiable]'; }
    }
  };

  function assertPlainJsonValues(val, path = 'root', depth = 0, maxDepth = 64, active = new Set(), visited = new Map()) {
    if (depth > maxDepth) {
      throw Error("Invalid project file: maximum object nesting depth exceeded at '" + path + "'.");
    }
    if (val === null || val === undefined) return 0;
    const t = typeof val;
    if (t === 'boolean' || t === 'number' || t === 'string') return 0;
    if (t === 'function' || t === 'symbol' || t === 'bigint') {
      throw Error("Invalid project file: unsupported non-JSON value type '" + t + "' at '" + path + "'.");
    }
    if (active.has(val)) {
      throw Error("Invalid project file: circular reference detected at '" + path + "'.");
    }
    if (visited.has(val)) {
      const h = visited.get(val);
      if (depth + h > maxDepth) {
        throw Error("Invalid project file: maximum object nesting depth exceeded at '" + path + "'.");
      }
      return h;
    }
    if (_isArray(val)) {
      assertDenseBoundedArray(val);
      active.add(val);
      let maxChildH = 0;
      for (let i = 0; i < val.length; i++) {
        const ch = assertPlainJsonValues(val[i], path + '[' + i + ']', depth + 1, maxDepth, active, visited);
        if (ch + 1 > maxChildH) maxChildH = ch + 1;
      }
      active.delete(val);
      visited.set(val, maxChildH);
      return maxChildH;
    }
    if (!isPlainObj(val)) {
      throw Error("Invalid project file: expected plain object at '" + path + "'.");
    }
    active.add(val);
    let maxChildH = 0;
    for (const key of Object.keys(val)) {
      const ch = assertPlainJsonValues(val[key], path + '.' + key, depth + 1, maxDepth, active, visited);
      if (ch + 1 > maxChildH) maxChildH = ch + 1;
    }
    active.delete(val);
    visited.set(val, maxChildH);
    return maxChildH;
  }

  function safeClone(obj, depth = 0, maxDepth = 64, memo = new Map(), active = new Set()) {
    const cloneRec = (node, d) => {
      if (d > maxDepth) {
        throw new Error('Maximum clone depth exceeded');
      }
      if (node === null || typeof node !== 'object') return { value: node, height: 0 };
      if (active.has(node)) {
        throw new Error('Circular reference detected');
      }
      if (memo.has(node)) {
        const cached = memo.get(node);
        if (d + cached.height > maxDepth) {
          throw new Error('Maximum clone depth exceeded');
        }
        return cached;
      }
      if (_isArray(node)) {
        assertDenseBoundedArray(node);
        active.add(node);
        const arr = new Array(node.length);
        let maxChildH = 0;
        for (let i = 0; i < node.length; i++) {
          const child = cloneRec(node[i], d + 1);
          arr[i] = child.value;
          if (child.height + 1 > maxChildH) maxChildH = child.height + 1;
        }
        active.delete(node);
        const entry = { value: arr, height: maxChildH };
        memo.set(node, entry);
        return entry;
      }
      active.add(node);
      const out = {};
      let maxChildH = 0;
      for (const key of Object.keys(node)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        const child = cloneRec(node[key], d + 1);
        out[key] = child.value;
        if (child.height + 1 > maxChildH) maxChildH = child.height + 1;
      }
      active.delete(node);
      const entry = { value: out, height: maxChildH };
      memo.set(node, entry);
      return entry;
    };
    return cloneRec(obj, depth).value;
  }

  function migrate(p) {
    if (!isPlainObj(p)) return defaults();
    if (p.schema !== undefined && p.schema !== 0 && p.schema !== 1) {
      throw new Error(`Unsupported Foundry project schema version: ${safeStr(p.schema)}`);
    }
    const cloned = safeClone(p);
    const base = defaults();
    const schema = 1;
    const migrated = {
      schema,
      board: typeof cloned.board === 'string' ? cloned.board : base.board,
      boardWidth: typeof cloned.boardWidth === 'number' ? cloned.boardWidth : base.boardWidth,
      boardLength: typeof cloned.boardLength === 'number' ? cloned.boardLength : base.boardLength,
      clearance: typeof cloned.clearance === 'number' ? cloned.clearance : base.clearance,
      wall: typeof cloned.wall === 'number' ? cloned.wall : base.wall,
      height: typeof cloned.height === 'number' ? cloned.height : base.height,
      parts: Array.isArray(cloned.parts) ? cloned.parts.map(item => safeClone(item)) : base.parts
    };
    if (isPlainObj(p.mechanical)) {
      migrated.mechanical = safeClone(p.mechanical);
    }
    if (isPlainObj(p.layoutSettings)) {
      migrated.layoutSettings = safeClone(p.layoutSettings);
    }
    if (isPlainObj(p.caliperScale)) {
      migrated.caliperScale = safeClone(p.caliperScale);
    }
    return migrated;
  }

  function normalize(p) {
    return migrate(p);
  }

  function parseImport(raw) {
    if (!isPlainObj(raw)) {
      throw Error("Invalid project file: expected a JSON object.");
    }
    if (!Array.isArray(raw.parts)) {
      throw Error("Invalid project file: missing or non-array 'parts' field.");
    }
    if (typeof raw.board !== 'string' || raw.board.trim().length === 0) {
      throw Error("Invalid project file: missing or invalid 'board' identifier.");
    }
    for (const k of ["boardWidth", "boardLength", "clearance", "wall", "height"]) {
      if (typeof raw[k] !== "number" || !Number.isFinite(raw[k])) {
        throw Error("Invalid project file: missing or non-numeric enclosure dimension '" + k + "'.");
      }
    }
    if (raw.caliperScale !== undefined && !isPlainObj(raw.caliperScale)) {
      throw Error("Invalid project file: 'caliperScale' must be an object with finite x, y, z factors within [0.8, 1.2].");
    }
    if (raw.mechanical !== undefined && !isPlainObj(raw.mechanical)) {
      throw Error("Invalid project file: 'mechanical' must be a plain object.");
    }
    if (raw.mechanical && raw.mechanical.buttonApertures !== undefined && raw.mechanical.buttonApertures !== null && !Array.isArray(raw.mechanical.buttonApertures)) {
      throw Error("Invalid project file: 'mechanical.buttonApertures' must be an array.");
    }
    if (raw.layoutSettings !== undefined && !isPlainObj(raw.layoutSettings)) {
      throw Error("Invalid project file: 'layoutSettings' must be a plain object.");
    }
    assertPlainJsonValues(raw);
    const p = migrate(raw);
    const r = inspect(p);
    if (r.errors.length) {
      throw Error(r.errors.join(" "));
    }
    return p;
  }

  function inspect(p) {
    const errors = [];
    const warnings = [];
    const used = new Set();
    const addresses = new Set();
    const ids = new Set();

    if (!isPlainObj(p)) {
      return { errors: ["Invalid project payload: must be a plain object."], warnings: [] };
    }
    if (p.schema !== 1) {
      errors.push("Unsupported schema version " + safeStr(p.schema) + " (expected schema 1).");
    }
    if (p.board !== "esp32-devkit-classic") {
      errors.push("Unsupported board '" + safeStr(p.board) + "': only classic ESP32 DevKit is currently supported.");
    }
    if (!Array.isArray(p.parts) || p.parts.length > 20) {
      errors.push("Project parts must be an array with 0 to 20 components.");
      return { errors, warnings };
    }

    const dimRanges = [
      ["boardWidth", 15, 100],
      ["boardLength", 20, 150],
      ["clearance", 3, 30],
      ["wall", 1.2, 5],
      ["height", 12, 70]
    ];
    for (const [k, min, max] of dimRanges) {
      const v = p[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
        errors.push("Invalid " + k + ": expected finite number between " + min + " and " + max + " mm.");
      }
    }

    if (p.caliperScale !== undefined) {
      if (!isPlainObj(p.caliperScale)) {
        errors.push("Invalid caliperScale: expected an object with finite x, y, z factors within [0.8, 1.2].");
      } else {
        for (const axis of ['x', 'y', 'z']) {
          const sv = p.caliperScale[axis];
          if (sv !== undefined && (typeof sv !== 'number' || !Number.isFinite(sv) || sv < 0.8 || sv > 1.2)) {
            errors.push("Invalid caliperScale." + axis + ": expected finite number between 0.8 and 1.2.");
          }
        }
      }
    }

    const dimsOkForLayout = dimRanges.every(([k, min, max]) => typeof p[k] === "number" && Number.isFinite(p[k]) && p[k] >= min && p[k] <= max);
    if (dimsOkForLayout && (p.height - p.wall - 2) < 1) {
      errors.push("Invalid enclosure interior height: height - wall - 2 must be at least 1 mm.");
    }

    if (p.layoutSettings !== undefined) {
      if (!isPlainObj(p.layoutSettings)) {
        errors.push("Invalid layoutSettings: expected a plain object.");
      } else {
        const ls = p.layoutSettings;
        for (const [k, min, max] of [["gap", 0, 10], ["boardHeight", 1.6, 40], ["boardLift", 0, 20]]) {
          if (ls[k] !== undefined && (typeof ls[k] !== "number" || !Number.isFinite(ls[k]) || ls[k] < min || ls[k] > max)) {
            errors.push("Invalid layoutSettings." + k + ": expected finite number between " + min + " and " + max + " mm.");
          }
        }
        for (const lk of ["lipDepth", "lipWidth"]) {
          if (ls[lk] !== undefined && (typeof ls[lk] !== "number" || !Number.isFinite(ls[lk]) || ls[lk] < 1e-6 || ls[lk] > 20)) {
            errors.push("Invalid layoutSettings." + lk + ": expected finite number in [1e-6, 20] mm.");
          }
        }
        for (const bk of ["enableBoardKeepouts", "enableRfKeepout", "enableThermalKeepout"]) {
          if (ls[bk] !== undefined && typeof ls[bk] !== "boolean") {
            errors.push("Invalid layoutSettings." + bk + ": expected boolean.");
          }
        }
      }
    }

    let mechanicalPlainOk = true;
    if (p.mechanical !== undefined) {
      if (!isPlainObj(p.mechanical)) {
        errors.push("Invalid mechanical: expected a plain object.");
        mechanicalPlainOk = false;
      }
    }

    let MeshMod = null;
    if (typeof require === "function") {
      try { MeshMod = require("./enclosure-mesh.js"); } catch {}
    }
    if (!MeshMod && typeof globalThis !== "undefined" && globalThis.EnclosureMesh) {
      MeshMod = globalThis.EnclosureMesh;
    }
    if (MeshMod && typeof MeshMod.validateMechanical === "function") {
      const mechRes = MeshMod.validateMechanical(p);
      for (const errMsg of mechRes.errors) {
        if (!errors.includes(errMsg)) errors.push(errMsg);
      }
    } else {
      const m = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, portOffset: 0, fit: 0.35, ...(p.mechanical !== undefined && mechanicalPlainOk ? p.mechanical : {}) };
      const eps = 1e-4;
      const extractApDia = ap => typeof ap === 'number' ? ap : (ap.diameter !== undefined ? ap.diameter : (ap.width !== undefined ? ap.width : 6));
      const validateApFields = (ap, label) => {
        if (!isPlainObj(ap)) return;
        for (const fk of ['diameter', 'width']) {
          if (ap[fk] !== undefined && (typeof ap[fk] !== 'number' || !Number.isFinite(ap[fk]) || !(ap[fk] > eps))) {
            errors.push("Invalid " + label + "." + fk + ": expected finite positive number > 0.0001 mm.");
          }
        }
        if (ap.diameter !== undefined && ap.width !== undefined && typeof ap.diameter === 'number' && typeof ap.width === 'number' && Number.isFinite(ap.diameter) && Number.isFinite(ap.width) && Math.abs(ap.diameter - ap.width) > eps) {
          errors.push("Invalid " + label + ": conflicting diameter (" + ap.diameter + ") and width (" + ap.width + ").");
        }
        for (const ck of ['x', 'y']) {
          if (ap[ck] !== undefined && (typeof ap[ck] !== 'number' || !Number.isFinite(ap[ck]))) {
            errors.push("Invalid " + label + "." + ck + ": expected finite number.");
          }
        }
      };

      if (p.mechanical !== undefined && mechanicalPlainOk) {
        if (typeof m.port !== 'boolean') errors.push("mechanical.port must be boolean.");
        for (const [k, min, max] of [
          ["portWidth", 4, 30],
          ["portHeight", 3, 20],
          ["portBottom", 0, 60],
          ["portOffset", -40, 40],
          ["fit", 0.15, 1]
        ]) {
          if (typeof m[k] !== "number" || !Number.isFinite(m[k]) || m[k] < min || m[k] > max) {
            errors.push("Invalid mechanical." + k + ": expected finite number between " + min + " and " + max + " mm.");
          }
        }
        if (p.mechanical.buttonAperture !== undefined && p.mechanical.buttonAperture !== null) {
          const ba = p.mechanical.buttonAperture;
          if (!isPlainObj(ba) && !(typeof ba === 'number' && Number.isFinite(ba) && ba > eps)) {
            errors.push("Invalid mechanical.buttonAperture: expected object or finite positive number.");
          } else {
            validateApFields(ba, "mechanical.buttonAperture");
          }
        }
        if (p.mechanical.buttonApertures !== undefined && p.mechanical.buttonApertures !== null) {
          if (!Array.isArray(p.mechanical.buttonApertures)) {
            errors.push("Invalid mechanical.buttonApertures: expected array.");
          } else {
            if (p.mechanical.buttonApertures.length > 20) {
              errors.push("Invalid mechanical.buttonApertures: exceeds maximum allowed limit of 20 entries.");
            }
            const seenIds = new Set();
            const limit = Math.min(p.mechanical.buttonApertures.length, 20);
            for (let i = 0; i < limit; i++) {
              const ba = p.mechanical.buttonApertures[i];
              if (!isPlainObj(ba) && !(typeof ba === 'number' && Number.isFinite(ba) && ba > eps)) {
                errors.push("Invalid mechanical.buttonApertures entry at index " + i + ": expected object or finite positive number.");
              } else {
                validateApFields(ba, "mechanical.buttonApertures[" + i + "]");
                if (isPlainObj(ba) && typeof ba.id === 'string' && ba.id.trim().length > 0) {
                  const nid = ba.id.trim();
                  if (seenIds.has(nid)) errors.push("Duplicate mechanical.buttonApertures id '" + safeStr(nid) + "'.");
                  else seenIds.add(nid);
                }
              }
            }
          }
        }
      }

      const dimsOk = dimsOkForLayout;
      if (m.port === true && dimsOk && errors.length === 0) {
        const t = p.wall, w = p.boardWidth + 2 * (p.clearance + t), h = p.height;
        const x = w / 2 + m.portOffset - m.portWidth / 2, z = m.portBottom;
        if (x < t + 1 || x + m.portWidth > w - t - 1 || z < t + 1 || z + m.portHeight > h - 1) {
          errors.push("Port opening must leave at least 1 mm of material beyond the floor, side walls and rim (check mechanical.portBottom, portHeight, portWidth, portOffset).");
        }
      }

      // Unconditional fallback aperture collection, cavity bounds & cross-aperture overlap verification when EnclosureMesh is absent
      const t = dimsOk ? p.wall : 0;
      const w = dimsOk ? (p.boardWidth + 2 * (p.clearance + t)) : 0;
      const l = dimsOk ? (p.boardLength + 2 * (p.clearance + t)) : 0;
      const collectedAps = [];
      const secondaryAps = [];
      for (let i = 0; i < p.parts.length; i++) {
        const part = p.parts[i];
        if (!isPlainObj(part) || part.type !== 'button' || !isPlainObj(part.placement) || !part.placement.inside) continue;
        const pl = part.placement;
        const pid = safeStr(part.id !== undefined ? part.id : i);
        for (const field of ['actuatorPath', 'aperture']) {
          const pv = pl[field];
          if (pv === undefined || pv === null || pv === false) continue;
          if (!isPlainObj(pv) && !(typeof pv === 'number' && Number.isFinite(pv) && pv > eps)) {
            errors.push("Invalid part.placement." + field + " for button '" + pid + "': expected object or finite positive number > 0.0001 mm.");
          } else {
            validateApFields(pv, "part.placement." + field + " for button '" + pid + "'");
          }
        }
        const pathInfo = pl.actuatorPath || pl.aperture;
        const buildPartAp = (pv) => {
          if (!pv || (!isPlainObj(pv) && !(typeof pv === 'number' && Number.isFinite(pv)))) return null;
          const dia = extractApDia(pv);
          const px = pl.x !== undefined ? (typeof pl.x === 'number' ? pl.x : NaN) : 0;
          const pyRaw = pl.z !== undefined ? pl.z : (pl.y !== undefined ? pl.y : 0);
          const py = typeof pyRaw === 'number' ? pyRaw : NaN;
          const bx = isPlainObj(pv) && pv.x !== undefined ? (typeof pv.x === 'number' ? pv.x : NaN) : (w / 2 + px);
          const by = isPlainObj(pv) && pv.y !== undefined ? (typeof pv.y === 'number' ? pv.y : NaN) : (l / 2 + py);
          const rad = typeof dia === 'number' ? dia / 2 : NaN;
          return { id: pid, dia, bx, by, x1: bx - rad, x2: bx + rad, y1: by - rad, y2: by + rad };
        };
        const primApObj = pathInfo ? buildPartAp(pathInfo) : null;
        if (primApObj) collectedAps.push(primApObj);
        if (pl.actuatorPath && pl.aperture) {
          const secApObj = buildPartAp(pl.aperture);
          if (secApObj) {
            if (primApObj && (Math.abs(primApObj.dia - secApObj.dia) > eps || Math.abs(primApObj.bx - secApObj.bx) > eps || Math.abs(primApObj.by - secApObj.by) > eps)) {
              errors.push("Conflicting part.placement.actuatorPath and part.placement.aperture for button '" + pid + "': resolved (x, y, diameter) must match within 0.0001 mm.");
            }
            secondaryAps.push(secApObj);
          }
        }
      }
      if (p.mechanical !== undefined && mechanicalPlainOk) {
        if (p.mechanical.buttonAperture !== undefined && p.mechanical.buttonAperture !== null) {
          const ba = p.mechanical.buttonAperture;
          if (isPlainObj(ba) || (typeof ba === 'number' && Number.isFinite(ba))) {
            const dia = extractApDia(ba), rad = typeof dia === 'number' ? dia / 2 : NaN;
            const bx = isPlainObj(ba) && ba.x !== undefined ? (typeof ba.x === 'number' ? ba.x : NaN) : (w / 2);
            const by = isPlainObj(ba) && ba.y !== undefined ? (typeof ba.y === 'number' ? ba.y : NaN) : (l / 2);
            collectedAps.push({ id: 'mech-button', dia, x1: bx - rad, x2: bx + rad, y1: by - rad, y2: by + rad });
          }
        }
        if (Array.isArray(p.mechanical.buttonApertures)) {
          const limit = Math.min(p.mechanical.buttonApertures.length, 20);
          for (let i = 0; i < limit; i++) {
            const ba = p.mechanical.buttonApertures[i];
            if (!isPlainObj(ba) && !(typeof ba === 'number' && Number.isFinite(ba))) continue;
            const dia = extractApDia(ba), rad = typeof dia === 'number' ? dia / 2 : NaN;
            const bx = isPlainObj(ba) && ba.x !== undefined ? (typeof ba.x === 'number' ? ba.x : NaN) : (w / 2);
            const by = isPlainObj(ba) && ba.y !== undefined ? (typeof ba.y === 'number' ? ba.y : NaN) : (l / 2);
            collectedAps.push({ id: (isPlainObj(ba) && ba.id) ? safeStr(ba.id) : ('mech-button-' + (i + 1)), dia, x1: bx - rad, x2: bx + rad, y1: by - rad, y2: by + rad });
          }
        }
      }
      if (dimsOk && typeof m.fit === 'number' && Number.isFinite(m.fit) && m.fit >= 0.15 && m.fit <= 1) {
        const a = t + m.fit, b = w - a, c = l - a, lip = Math.min(1.5, t);
        const minX = a + lip + eps, maxX = b - lip - eps, minY = a + lip + eps, maxY = c - lip - eps;
        for (const ap of [...collectedAps, ...secondaryAps]) {
          if (typeof ap.dia !== 'number' || !Number.isFinite(ap.dia) || !(ap.dia > eps) || !Number.isFinite(ap.x1) || !Number.isFinite(ap.x2) || !Number.isFinite(ap.y1) || !Number.isFinite(ap.y2) || ap.x1 < minX || ap.x2 > maxX || ap.y1 < minY || ap.y2 > maxY) {
            errors.push("buttonAperture '" + ap.id + "' must stay strictly inside inner lid cavity without intersecting the lid locating lip.");
          }
        }
        for (let i = 0; i < collectedAps.length; i++) {
          for (let j = i + 1; j < collectedAps.length; j++) {
            const a1 = collectedAps[i], a2 = collectedAps[j];
            if (a1.x1 <= a2.x2 + eps && a1.x2 >= a2.x1 - eps && a1.y1 <= a2.y2 + eps && a1.y2 >= a2.y1 - eps) {
              errors.push("Non-manifold pinch or overlapping buttonApertures detected between '" + a1.id + "' and '" + a2.id + "': apertures must maintain positive separation (> 0.0001 mm).");
            }
          }
        }
      }
    }

    const validateKeepoutsList = (kos, label) => {
      if (!Array.isArray(kos)) {
        errors.push(label + ": keepouts must be an array.");
        return;
      }
      for (let i = 0; i < kos.length; i++) {
        const ko = kos[i];
        if (!isPlainObj(ko)) {
          errors.push(label + ": keepouts[" + i + "] must be a plain object.");
          continue;
        }
        if (ko.size !== undefined && (!Array.isArray(ko.size) || ko.size.length !== 3 || !ko.size.every(v => typeof v === 'number' && Number.isFinite(v) && v > 0))) {
          errors.push(label + ": keepouts[" + i + "].size must be an array of 3 positive finite numbers.");
        }
        if (ko.offset !== undefined && (!Array.isArray(ko.offset) || ko.offset.length !== 3 || !ko.offset.every(v => typeof v === 'number' && Number.isFinite(v)))) {
          errors.push(label + ": keepouts[" + i + "].offset must be an array of 3 finite numbers.");
        }
        if (ko.rotation !== undefined && (!Array.isArray(ko.rotation) || ko.rotation.length !== 3 || !ko.rotation.every(v => typeof v === 'number' && Number.isFinite(v)))) {
          errors.push(label + ": keepouts[" + i + "].rotation must be an array of 3 finite numbers.");
        }
      }
    };

    for (const x of p.parts) {
      if (!isPlainObj(x) || !Object.hasOwn(types, x.type) || typeof x.id !== "string" || !/^[a-z][a-z0-9_]{0,23}$/.test(x.id) || ids.has(x.id)) {
        errors.push("Invalid or duplicate component ID in parts.");
        continue;
      }
      ids.add(x.id);

      if (x.keepouts !== undefined) {
        validateKeepoutsList(x.keepouts, x.id);
      }

      if (x.placement !== undefined) {
        if (!isPlainObj(x.placement)) {
          errors.push(x.id + ": placement must be a plain object.");
        } else {
          const pl = x.placement;
          if (pl.inside !== undefined && typeof pl.inside !== "boolean") {
            errors.push(x.id + ": placement.inside must be a boolean.");
          }
          if (pl.turn !== undefined && typeof pl.turn !== "boolean") {
            errors.push(x.id + ": placement.turn must be a boolean.");
          }
          for (const dk of ["w", "l", "h"]) {
            if (pl[dk] !== undefined && (typeof pl[dk] !== "number" || !Number.isFinite(pl[dk]) || pl[dk] < 0.5 || pl[dk] > 150)) {
              errors.push(x.id + ": invalid placement." + dk + " (expected finite number in [0.5, 150] mm).");
            }
          }
          for (const ck of ["x", "y", "z"]) {
            if (pl[ck] !== undefined && (typeof pl[ck] !== "number" || !Number.isFinite(pl[ck]) || pl[ck] < -250 || pl[ck] > 250)) {
              errors.push(x.id + ": invalid placement." + ck + " (expected finite number in [-250, 250] mm).");
            }
          }
          if (pl.z !== undefined && pl.y !== undefined && typeof pl.y === "number" && Number.isFinite(pl.y) && pl.y < 0) {
            errors.push(x.id + ": placement.y vertical elevation must be >= 0 mm when placement.z is specified.");
          }
          if (pl.rotation !== undefined && (!Array.isArray(pl.rotation) || pl.rotation.length !== 3 || !pl.rotation.every(v => typeof v === "number" && Number.isFinite(v)))) {
            errors.push(x.id + ": placement.rotation must be an array of 3 finite numbers.");
          }
          if (pl.yaw !== undefined && (typeof pl.yaw !== "number" || !Number.isFinite(pl.yaw))) {
            errors.push(x.id + ": placement.yaw must be a finite number.");
          }
          if (pl.keepouts !== undefined) {
            validateKeepoutsList(pl.keepouts, x.id + ".placement");
          }
        }
      }

      if (x.externalPull !== undefined && typeof x.externalPull !== "boolean") {
        errors.push(x.id + ": externalPull must be a boolean when specified.");
      }

      if (types[x.type].pins) {
        if (inputOnlyPins.includes(x.pin)) {
          if (types[x.type].output) {
            errors.push(x.id + ": GPIO " + x.pin + " is an input-only pin on ESP32 and cannot drive an output.");
          } else if (x.type === "button" && x.externalPull !== true) {
            errors.push(x.id + ": GPIO " + x.pin + " lacks internal pull-up resistors on ESP32 and cannot be used for buttons requiring INPUT_PULLUP without externalPull: true.");
          }
        } else if (!pins.includes(x.pin)) {
          errors.push(x.id + ": GPIO not in supported output/input pool.");
        }
        if (used.has(x.pin)) {
          errors.push(x.id + ": GPIO " + x.pin + " is already assigned.");
        }
        used.add(x.pin);

        if (strapPins.includes(x.pin)) {
          warnings.push(x.id + ": GPIO " + x.pin + " is an ESP32 strapping pin; check state at boot time.");
        }
      }

      if (x.type === "led" && (!Number.isInteger(x.resistance) || x.resistance < 220 || x.resistance > 10000)) {
        errors.push(x.id + ": choose a 220–10000 Ω series resistor.");
      }
      if (x.type === "i2c") {
        if (!Number.isInteger(x.address) || x.address < 8 || x.address > 119) {
          errors.push(x.id + ": use a valid 7-bit I²C address (8–119).");
        } else if (addresses.has(x.address)) {
          errors.push(x.id + ": duplicate I²C address.");
        }
        addresses.add(x.address);
      }
    }

    if (p.parts.some(x => x?.type === "i2c")) {
      warnings.push("Only verified 3.3 V-compatible I²C modules; check pull-up voltage, total bus load and power budget. Address is a label, not automatic detection.");
    }
    if (p.parts.some(x => x?.type === "led")) {
      warnings.push("LED polarity: GPIO → series resistor → anode; cathode → GND. Check actual LED forward voltage and board GPIO limits.");
    }
    warnings.push("Generic classic ESP32 DevKit only. Verify your exact board pinout, dimensions and USB clearance before wiring or printing. No electrical or thermal simulation.");

    // Run datasheet-backed Electrical Rule Checks (ERC)
    let BoardRulesModule = null;
    if (typeof require === "function") {
      try {
        BoardRulesModule = require("./board-rules.cjs");
      } catch {}
    }
    if (!BoardRulesModule && typeof globalThis !== "undefined" && (globalThis.FoundryBoardRules || globalThis.BoardRules)) {
      BoardRulesModule = globalThis.FoundryBoardRules || globalThis.BoardRules;
    }

    let erc = null;
    if (BoardRulesModule && typeof BoardRulesModule.checkRules === "function") {
      erc = BoardRulesModule.checkRules(p);
      for (const err of erc.errors) {
        if (!errors.includes(err.message)) {
          errors.push(err.message);
        }
      }
      for (const warn of erc.warnings) {
        if (!warnings.includes(warn.message)) {
          warnings.push(warn.message);
        }
      }
    }

    return { errors, warnings, erc };
  }

  function requireValid(p) {
    const r = inspect(p);
    if (r.errors.length) throw Error(r.errors.join(" "));
    return p;
  }

  function wiring(p) {
    requireValid(p);
    return p.parts.flatMap(x =>
      x.type === "led"
        ? [
            [x.id, "GPIO" + x.pin, "series " + x.resistance + " Ω resistor → LED anode"],
            [x.id, "GND", "LED cathode"]
          ]
        : x.type === "button"
        ? [
            [x.id, "GPIO" + x.pin, "switch terminal A"],
            [x.id, "GND", "switch terminal B"]
          ]
        : [
            [x.id, "GPIO21", "SDA"],
            [x.id, "GPIO22", "SCL"],
            [x.id, "3V3", "VCC (if module supports 3.3 V)"],
            [x.id, "GND", "GND"]
          ]
    );
  }

  function firmware(p) {
    requireValid(p);
    const leds = p.parts.filter(x => x.type === "led");
    const buttons = p.parts.filter(x => x.type === "button");
    const i2c = p.parts.some(x => x.type === "i2c");
    return [
      "// Generated by Zephyr Foundry — classic ESP32 Arduino core",
      i2c ? "#include <Wire.h>" : "",
      "void setup() {",
      "  Serial.begin(115200);",
      ...(i2c ? ["  Wire.begin(21, 22);", "  // Configure your actual I2C sensor library separately."] : []),
      ...leds.map(x => `  pinMode(${x.pin}, OUTPUT); digitalWrite(${x.pin}, LOW);`),
      ...buttons.map(x => x.externalPull === true
        ? `  pinMode(${x.pin}, INPUT); // external pull resistor required`
        : `  pinMode(${x.pin}, INPUT_PULLUP);`),
      "}",
      "void loop() {",
      "  static unsigned long last = 0;",
      "  if (millis() - last >= 250) {",
      "    last = millis();",
      ...buttons.map(x => `    Serial.println(digitalRead(${x.pin}) == LOW ? "${x.id}: pressed" : "${x.id}: released");`),
      ...leds.map(x => `    digitalWrite(${x.pin}, (millis() / 500) % 2 ? HIGH : LOW);`),
      "  }",
      "}",
      ""
    ].filter((x, i) => x || i === 0).join("\n");
  }

  function enclosure(p) {
    requireValid(p);
    const w = p.boardWidth + 2 * p.clearance + 2 * p.wall;
    const l = p.boardLength + 2 * p.clearance + 2 * p.wall;
    const h = p.height;
    const t = p.wall;
    return `// Zephyr Foundry enclosure concept, units mm.\n// Verify actual board, ports, cable clearance and mounting before printing.\n$fn=32;\nw=${w}; l=${l}; h=${h}; t=${t};\nmodule base(){difference(){cube([w,l,h]);translate([t,t,t])cube([w-2*t,l-2*t,h]);}}\nmodule lid(){cube([w,l,t]);translate([t+.35,t+.35,t]) difference(){cube([w-2*t-.7,l-2*t-.7,2]);translate([t,t,-.1])cube([w-4*t-.7,l-4*t-.7,2.2]);}}\nbase(); translate([w+8,0,0]) lid();\n// No connector cutouts or mounting bosses: customize manually.\n`;
  }

  function bom(p) {
    requireValid(p);
    return [
      ["Classic ESP32 DevKit", 1],
      ...p.parts.flatMap(x =>
        x.type === "led"
          ? [["LED", 1], [`${x.resistance} Ω resistor`, 1]]
          : x.type === "button"
          ? [["Momentary switch", 1]]
          : [["3.3 V I²C module (select exact model)", 1]]
      )
    ].reduce((a, [n, q]) => {
      const r = a.find(x => x[0] === n);
      if (r) r[1] += q;
      else a.push([n, q]);
      return a;
    }, []);
  }

  const sensorNode = () => ({
    schema: 1,
    board: "esp32-devkit-classic",
    boardWidth: 28,
    boardLength: 52,
    clearance: 6,
    wall: 2,
    height: 24,
    layoutSettings: {
      gap: 1,
      boardHeight: 9,
      boardLift: 3,
      lipDepth: 2,
      lipWidth: 2,
      enableBoardKeepouts: true,
      enableRfKeepout: true,
      enableThermalKeepout: true
    },
    mechanical: {
      port: true,
      portWidth: 14,
      portHeight: 10,
      portBottom: 4,
      portOffset: 0,
      fit: 0.35
    },
    caliperScale: {
      x: 1.002,
      y: 1.002,
      z: 1.001
    },
    parts: [
      {
        id: "bme280_sensor",
        type: "i2c",
        address: 118,
        placement: {
          inside: true,
          x: 0,
          z: -4,
          y: 13.5,
          w: 12,
          l: 15,
          h: 4,
          rotation: [0, 0, 0]
        }
      },
      {
        id: "status_led",
        type: "led",
        pin: 18,
        resistance: 330,
        placement: {
          inside: true,
          x: -10,
          z: -4,
          y: 13.5,
          w: 5,
          l: 5,
          h: 5,
          rotation: [0, 0, 0]
        }
      },
      {
        id: "user_button",
        type: "button",
        pin: 19,
        placement: {
          inside: true,
          x: 10,
          z: -4,
          y: 13.5,
          w: 6,
          l: 6,
          h: 5,
          rotation: [0, 0, 0]
        }
      }
    ]
  });

  return {
    pins,
    inputOnlyPins,
    strapPins,
    types,
    defaults,
    sensorNode,
    migrate,
    normalize,
    parseImport,
    inspect,
    requireValid,
    wiring,
    firmware,
    enclosure,
    bom
  };
})();

if (typeof module === "object") module.exports = FoundryCore;
else globalThis.FoundryCore = FoundryCore;
