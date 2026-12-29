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
  const _reflectApply = Reflect.apply;
  const _TypeError = TypeError;
  const _getProto = Object.getPrototypeOf;
  const _getOwnDesc = Object.getOwnPropertyDescriptor;
  const _getOwnNames = Object.getOwnPropertyNames;
  const _getOwnSyms = Object.getOwnPropertySymbols;
  const _keys = Object.keys;
  const _hasOwn = Object.prototype.hasOwnProperty;
  const _propIsEnum = Object.prototype.propertyIsEnumerable;
  const _objProto = Object.prototype;
  const _ObjCtor = Object;
  const _objToStr = Object.prototype.toString;
  const _fnToStr = Function.prototype.toString;
  const _isArray = Array.isArray;
  const _isView = ArrayBuffer.isView;
  const _sc = typeof structuredClone === 'function' ? structuredClone : null;
  const _clonedPlainProto = _sc ? _getProto(_sc({})) : null;
  const _isError = typeof Error.isError === 'function' ? Error.isError : null;
  const _subtle = typeof crypto === 'object' && crypto !== null ? crypto.subtle : null;
  const _promiseThen = typeof Promise === 'function' && Promise.prototype ? Promise.prototype.then : null;
  const _symSpecies = typeof Symbol === 'function' ? Symbol.species : null;
  const _MessagePort = typeof MessagePort === 'function' ? MessagePort : null;
  const _wasmModExports = (typeof WebAssembly === 'object' && WebAssembly !== null && typeof WebAssembly.Module === 'function' && typeof WebAssembly.Module.exports === 'function') ? WebAssembly.Module.exports : null;
  const _wasmModCtor = _wasmModExports ? WebAssembly.Module : null;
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
    _addG(_platformGetters, WebAssembly.Instance, 'exports');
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
    if (typeof Intl.Segmenter === 'function') {
      try {
        const segProto = _getProto(new Intl.Segmenter().segment(''));
        _addM(_platformMethods, segProto, 'containing', [0]);
      } catch {}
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

  const _noop = () => {};
  const ownGet = (o, k) => (o != null && _reflectApply(_propIsEnum, o, [k]) ? o[k] : undefined);
  let _nonPromisePlainMsg = null;
  let _nonPromiseNullMsg = null;
  if (_promiseThen !== null) {
    try { _reflectApply(_promiseThen, {}, [_noop, _noop]); } catch (e) { _nonPromisePlainMsg = e && e.message; }
    try { _reflectApply(_promiseThen, Object.create(null), [_noop, _noop]); } catch (e) { _nonPromiseNullMsg = e && e.message; }
  }
  const _MessagePortProto = _MessagePort ? _MessagePort.prototype : null;
  const _mpBrandGetter = _MessagePortProto ? ((_getOwnDesc(_MessagePortProto, 'onmessage') || {}).get || null) : null;
  const _isMessagePortVal = (x) => {
    if (x === null || typeof x !== 'object') return false;
    if (_reflectApply(_objToStr, x, []) === '[object MessagePort]') return true;
    if (_MessagePortProto && _getProto(x) === _MessagePortProto) return true;
    if (_mpBrandGetter) { try { _reflectApply(_mpBrandGetter, x, []); return true; } catch {} }
    return false;
  };
  const _isMessageChannelLike = (v) => {
    if (!_MessagePort || !_reflectApply(_hasOwn, v, ['port1']) || !_reflectApply(_hasOwn, v, ['port2'])) return false;
    const d1 = _getOwnDesc(v, 'port1');
    const d2 = _getOwnDesc(v, 'port2');
    return Boolean(d1 && 'value' in d1 && d2 && 'value' in d2 && _isMessagePortVal(d1.value) && _isMessagePortVal(d2.value));
  };

  const _ctorCanHijackSpecies = (C) => {
    if (C === null || (typeof C !== 'object' && typeof C !== 'function')) return false;
    if (typeof C === 'function') return true;
    if (_clonedPlainProto === null) return true;
    const cProto = _getProto(C);
    if (cProto !== null && cProto !== _objProto) return true;
    if (_symSpecies !== null && (_getOwnDesc(C, _symSpecies) !== undefined || (cProto === _objProto && _getOwnDesc(_objProto, _symSpecies) !== undefined))) return true;
    if (_getOwnSyms(C).length > 0) return true;
    if (!_isBoundedCloneable(C)) return true;
    try { _sc(C); } catch { return true; }
    return false;
  };

  const _hasCapturedSlot = (v) => {
    if (_isError !== null && _isError(v)) return true;
    if (_isMessageChannelLike(v)) return true;
    if (_wasmModExports !== null) {
      try { _reflectApply(_wasmModExports, _wasmModCtor, [v]); return true; } catch {}
    }
    for (let i = 0; i < _platformGetters.length; i++) {
      try { _reflectApply(_platformGetters[i], v, []); return true; } catch {}
    }
    for (let i = 0; i < _platformMethods.length; i++) {
      try { _reflectApply(_platformMethods[i][0], v, _platformMethods[i][1]); return true; } catch {}
    }
    if (!_utilTypes) {
      for (let i = 0; i < _jsBuiltinGetters.length; i++) {
        try { _reflectApply(_jsBuiltinGetters[i], v, []); return true; } catch {}
      }
      for (let i = 0; i < _jsBuiltinMethods.length; i++) {
        try { _reflectApply(_jsBuiltinMethods[i][0], v, _jsBuiltinMethods[i][1]); return true; } catch {}
      }
      if (_promiseThen !== null) {
        const cDesc = _getOwnDesc(v, 'constructor');
        if (cDesc && (!('value' in cDesc) || _ctorCanHijackSpecies(cDesc.value))) return true;
        const vProto = _getProto(v);
        if (!cDesc && vProto !== null) {
          const protoCtorDesc = _getOwnDesc(vProto, 'constructor');
          if (!protoCtorDesc || !('value' in protoCtorDesc) || typeof protoCtorDesc.value !== 'function') return true;
          if (vProto === _objProto) {
            if (protoCtorDesc.value !== _ObjCtor) return true;
          } else {
            if (!/^function Object\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr, protoCtorDesc.value, []))) return true;
          }
          let cur = protoCtorDesc.value, depth = 0;
          while (cur !== null) {
            if (++depth > 32) return true;
            if (_symSpecies !== null && _getOwnDesc(cur, _symSpecies) !== undefined) return true;
            cur = _getProto(cur);
          }
        }
        try {
          const p = _reflectApply(_promiseThen, v, [_noop, _noop]);
          if (p && typeof p.catch === 'function') p.catch(_noop);
          return true;
        } catch (e) {
          if (
            !(e instanceof _TypeError) ||
            (cDesc && 'value' in cDesc && _nonPromisePlainMsg !== null && e && e.message !== _nonPromisePlainMsg && e.message !== _nonPromiseNullMsg)
          ) return true;
        }
      }
    }
    return false;
  };

  const _isPlainProto = (proto) => {
    if (proto === null || proto === Object.prototype) return true;
    if (_getProto(proto) !== null) return false;
    const hopDesc = _getOwnDesc(proto, 'hasOwnProperty');
    const ctorDesc = _getOwnDesc(proto, 'constructor');
    if (!hopDesc || hopDesc.enumerable || typeof hopDesc.value !== 'function') return false;
    if (!ctorDesc || ctorDesc.enumerable || typeof ctorDesc.value !== 'function') return false;
    const ctor = ctorDesc.value;
    const pDesc = _getOwnDesc(ctor, 'prototype');
    if (!pDesc || pDesc.value !== proto || pDesc.writable || pDesc.enumerable || pDesc.configurable) return false;
    const ctorNameDesc = _getOwnDesc(ctor, 'name');
    if (!ctorNameDesc || !('value' in ctorNameDesc) || ctorNameDesc.value !== 'Object') return false;
    const gopdDesc = _getOwnDesc(ctor, 'getOwnPropertyDescriptor');
    if (!gopdDesc || !('value' in gopdDesc) || typeof gopdDesc.value !== 'function') return false;
    if (!/^function Object\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr, ctor, []))) return false;
    if (!/^function hasOwnProperty\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr, hopDesc.value, []))) return false;
    if (!/^function getOwnPropertyDescriptor\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr, gopdDesc.value, []))) return false;
    return true;
  };

  const _isBoundedCloneable = (root) => {
    const stack = [root];
    const seen = new Set();
    let budget = 256;
    while (stack.length > 0) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      if (--budget < 0) return false;
      seen.add(cur);
      if (cur !== root) {
        if (_getOwnSyms(cur).length > 0) return false;
        if (!_isArray(cur) && !_isPlainProto(_getProto(cur))) return false;
      }
      if (_isArray(cur)) {
        const len = cur.length;
        if (len > 256) return false;
        const names = _getOwnNames(cur);
        if (names.length < len + 1 || names.length > 257) return false;
        for (let i = 0; i < len; i++) {
          const d = _getOwnDesc(cur, i);
          if (!d || !('value' in d)) return false;
          const val = d.value;
          if (val !== null) {
            const t = typeof val;
            if (t === 'function' || t === 'symbol') return false;
            if (t === 'object') {
              if (_isView(val)) return false;
              stack.push(val);
            }
          }
        }
        continue;
      }
      const ownNames = _getOwnNames(cur);
      if (ownNames.length > 256) return false;
      for (let i = 0; i < ownNames.length; i++) {
        const d = _getOwnDesc(cur, ownNames[i]);
        if (!d || !('value' in d)) return false;
        const val = d.value;
        if (val !== null) {
          const t = typeof val;
          if (t === 'function' || t === 'symbol') return false;
          if (t === 'object') {
            if (_isView(val)) return false;
            stack.push(val);
          }
        }
      }
    }
    return true;
  };

  // Note: In pure browser JS without node:util.types, ECMAScript provides no non-invasive predicate to distinguish
  // an arbitrary Proxy or iterator/generator carrying any clone-throwing child (Proxy, functions, getters, >256 keys)
  // from a plain object, a port-deleted null-prototype Node MessageChannel has no internal slots, and pure-browser
  // mode rejects own function-valued constructor properties (never present in JSON) to prevent Promise species spoofing.
  const isPlainObj = v => {
    if (v === null || typeof v !== 'object') return false;
    try {
      if (_isArray(v) || _isView(v)) return false;
      if (_getOwnSyms(v).length > 0) return false;
      if (_reflectApply(_objToStr, v, []) !== '[object Object]') return false;
      if (!_isPlainProto(_getProto(v))) return false;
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
          (typeof _utilTypes.isExternal === 'function' && _utilTypes.isExternal(v)) ||
          (typeof _utilTypes.isMapIterator === 'function' && _utilTypes.isMapIterator(v)) ||
          (typeof _utilTypes.isSetIterator === 'function' && _utilTypes.isSetIterator(v)) ||
          (typeof _utilTypes.isCryptoKey === 'function' && _utilTypes.isCryptoKey(v)) ||
          (typeof _utilTypes.isKeyObject === 'function' && _utilTypes.isKeyObject(v))
        ) return false;
      }
      if (_isMessageChannelLike(v)) return false;
      for (let i = 0; i < _webIdlGetters.length; i++) {
        try { _reflectApply(_webIdlGetters[i], v, []); return false; } catch {}
      }
      if (_clonedPlainProto !== null && _isBoundedCloneable(v)) {
        try {
          const cloned = _sc(v);
          return _getProto(cloned) === _clonedPlainProto;
        } catch {
          const ownNames = _getOwnNames(v);
          let childThrew = false;
          for (let i = 0; i < ownNames.length; i++) {
            const d = _getOwnDesc(v, ownNames[i]);
            if (!d || !('value' in d)) continue;
            try { _sc(d.value); } catch { childThrew = true; break; }
          }
          if (!childThrew) return false;
        }
      }
      if (_hasCapturedSlot(v)) return false;
      return true;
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
        if (!_reflectApply(_propIsEnum, arr, [i])) throw new Error('Sparse arrays are not supported');
      }
    }
  };

  const safeStr = v => {
    try { return String(v); } catch {
      try { return _reflectApply(_objToStr, v, []); } catch { return '[unstringifiable]'; }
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
    for (const key of _keys(val)) {
      const ch = assertPlainJsonValues(val[key], path + '.' + key, depth + 1, maxDepth, active, visited);
      if (ch + 1 > maxChildH) maxChildH = ch + 1;
    }
    active.delete(val);
    visited.set(val, maxChildH);
    return maxChildH;
  }

  function clonePlainJsonValues(root, maxDepth = 64) {
    const active = new Set();
    const memo = new Map();
    const walk = (val, path, depth) => {
      if (depth > maxDepth) {
        throw Error("Invalid project file: maximum object nesting depth exceeded at '" + path + "'.");
      }
      if (val === null || val === undefined) return { value: val, height: 0 };
      const t = typeof val;
      if (t === 'boolean' || t === 'number' || t === 'string') return { value: val, height: 0 };
      if (t === 'function' || t === 'symbol' || t === 'bigint') {
        throw Error("Invalid project file: unsupported non-JSON value type '" + t + "' at '" + path + "'.");
      }
      if (active.has(val)) {
        throw Error("Invalid project file: circular reference detected at '" + path + "'.");
      }
      if (memo.has(val)) {
        const cached = memo.get(val);
        if (depth + cached.height > maxDepth) {
          throw Error("Invalid project file: maximum object nesting depth exceeded at '" + path + "'.");
        }
        return cached;
      }
      if (_isArray(val)) {
        assertDenseBoundedArray(val);
        active.add(val);
        const out = new Array(val.length);
        let maxChildH = 0;
        for (let i = 0; i < val.length; i++) {
          const ch = walk(val[i], path + '[' + i + ']', depth + 1);
          out[i] = ch.value;
          if (ch.height + 1 > maxChildH) maxChildH = ch.height + 1;
        }
        active.delete(val);
        const entry = { value: out, height: maxChildH };
        memo.set(val, entry);
        return entry;
      }
      if (!isPlainObj(val)) {
        throw Error("Invalid project file: expected plain object at '" + path + "'.");
      }
      active.add(val);
      const out = {};
      let maxChildH = 0;
      for (const key of _keys(val)) {
        const childVal = val[key];
        const ch = walk(childVal, path + '.' + key, depth + 1);
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        out[key] = ch.value;
        if (ch.height + 1 > maxChildH) maxChildH = ch.height + 1;
      }
      active.delete(val);
      const entry = { value: out, height: maxChildH };
      memo.set(val, entry);
      return entry;
    };
    return walk(root, 'root', 0).value;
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
      for (const key of _keys(node)) {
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
    const rawSnap = {};
    for (const key of _keys(p)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      rawSnap[key] = p[key];
    }
    const schemaVal = ownGet(rawSnap, 'schema');
    if (schemaVal !== undefined && schemaVal !== 0 && schemaVal !== 1) {
      throw new Error(`Unsupported Foundry project schema version: ${safeStr(schemaVal)}`);
    }
    const cloned = safeClone(rawSnap);
    const base = defaults();
    const schema = 1;
    const cBoard = ownGet(cloned, 'board');
    const cBw = ownGet(cloned, 'boardWidth');
    const cBl = ownGet(cloned, 'boardLength');
    const cCl = ownGet(cloned, 'clearance');
    const cWall = ownGet(cloned, 'wall');
    const cHeight = ownGet(cloned, 'height');
    const cParts = ownGet(cloned, 'parts');
    const migrated = {
      schema,
      board: typeof cBoard === 'string' ? cBoard : base.board,
      boardWidth: typeof cBw === 'number' ? cBw : base.boardWidth,
      boardLength: typeof cBl === 'number' ? cBl : base.boardLength,
      clearance: typeof cCl === 'number' ? cCl : base.clearance,
      wall: typeof cWall === 'number' ? cWall : base.wall,
      height: typeof cHeight === 'number' ? cHeight : base.height,
      parts: _isArray(cParts) ? cParts.map(item => safeClone(item)) : base.parts
    };
    if (isPlainObj(ownGet(rawSnap, 'mechanical'))) {
      migrated.mechanical = ownGet(cloned, 'mechanical');
    }
    if (isPlainObj(ownGet(rawSnap, 'layoutSettings'))) {
      migrated.layoutSettings = ownGet(cloned, 'layoutSettings');
    }
    if (isPlainObj(ownGet(rawSnap, 'caliperScale'))) {
      migrated.caliperScale = ownGet(cloned, 'caliperScale');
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
    const clean = clonePlainJsonValues(raw);
    const partsVal = _reflectApply(_propIsEnum, clean, ['parts']) ? clean.parts : undefined;
    if (!_isArray(partsVal)) {
      throw Error("Invalid project file: missing or non-array 'parts' field.");
    }
    const boardVal = _reflectApply(_propIsEnum, clean, ['board']) ? clean.board : undefined;
    if (typeof boardVal !== 'string' || boardVal.trim().length === 0) {
      throw Error("Invalid project file: missing or invalid 'board' identifier.");
    }
    for (const k of ["boardWidth", "boardLength", "clearance", "wall", "height"]) {
      const dv = _reflectApply(_propIsEnum, clean, [k]) ? clean[k] : undefined;
      if (typeof dv !== "number" || !Number.isFinite(dv)) {
        throw Error("Invalid project file: missing or non-numeric enclosure dimension '" + k + "'.");
      }
    }
    const calVal = _reflectApply(_propIsEnum, clean, ['caliperScale']) ? clean.caliperScale : undefined;
    if (calVal !== undefined && !isPlainObj(calVal)) {
      throw Error("Invalid project file: 'caliperScale' must be an object with finite x, y, z factors within [0.8, 1.2].");
    }
    const mechVal = _reflectApply(_propIsEnum, clean, ['mechanical']) ? clean.mechanical : undefined;
    if (mechVal !== undefined && !isPlainObj(mechVal)) {
      throw Error("Invalid project file: 'mechanical' must be a plain object.");
    }
    const mechBas = mechVal ? ownGet(mechVal, 'buttonApertures') : undefined;
    if (mechBas !== undefined && mechBas !== null && !_isArray(mechBas)) {
      throw Error("Invalid project file: 'mechanical.buttonApertures' must be an array.");
    }
    const lsVal = _reflectApply(_propIsEnum, clean, ['layoutSettings']) ? clean.layoutSettings : undefined;
    if (lsVal !== undefined && !isPlainObj(lsVal)) {
      throw Error("Invalid project file: 'layoutSettings' must be a plain object.");
    }
    const p = migrate(clean);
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
    const schemaVal = _reflectApply(_propIsEnum, p, ['schema']) ? p.schema : undefined;
    const boardVal = _reflectApply(_propIsEnum, p, ['board']) ? p.board : undefined;
    const partsVal = _reflectApply(_propIsEnum, p, ['parts']) ? p.parts : undefined;
    const calVal = _reflectApply(_propIsEnum, p, ['caliperScale']) ? p.caliperScale : undefined;
    const lsVal = _reflectApply(_propIsEnum, p, ['layoutSettings']) ? p.layoutSettings : undefined;
    const mechVal = _reflectApply(_propIsEnum, p, ['mechanical']) ? p.mechanical : undefined;

    if (schemaVal !== 1) {
      errors.push("Unsupported schema version " + safeStr(schemaVal) + " (expected schema 1).");
    }
    if (boardVal !== "esp32-devkit-classic") {
      errors.push("Unsupported board '" + safeStr(boardVal) + "': only classic ESP32 DevKit is currently supported.");
    }
    if (!_isArray(partsVal) || partsVal.length > 20) {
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
    const dimVals = {};
    let dimsOkForLayout = true;
    for (const [k, min, max] of dimRanges) {
      const v = _reflectApply(_propIsEnum, p, [k]) ? p[k] : undefined;
      dimVals[k] = v;
      if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
        errors.push("Invalid " + k + ": expected finite number between " + min + " and " + max + " mm.");
        dimsOkForLayout = false;
      }
    }

    if (calVal !== undefined) {
      if (!isPlainObj(calVal)) {
        errors.push("Invalid caliperScale: expected an object with finite x, y, z factors within [0.8, 1.2].");
      } else {
        for (const axis of ['x', 'y', 'z']) {
          const sv = _reflectApply(_propIsEnum, calVal, [axis]) ? calVal[axis] : undefined;
          if (sv !== undefined && (typeof sv !== 'number' || !Number.isFinite(sv) || sv < 0.8 || sv > 1.2)) {
            errors.push("Invalid caliperScale." + axis + ": expected finite number between 0.8 and 1.2.");
          }
        }
      }
    }

    if (dimsOkForLayout && (dimVals.height - dimVals.wall - 2) < 1) {
      errors.push("Invalid enclosure interior height: height - wall - 2 must be at least 1 mm.");
    }

    if (lsVal !== undefined) {
      if (!isPlainObj(lsVal)) {
        errors.push("Invalid layoutSettings: expected a plain object.");
      } else {
        const ls = lsVal;
        for (const [k, min, max] of [["gap", 0, 10], ["boardHeight", 1.6, 40], ["boardLift", 0, 20]]) {
          const lv = ownGet(ls, k);
          if (lv !== undefined && (typeof lv !== "number" || !Number.isFinite(lv) || lv < min || lv > max)) {
            errors.push("Invalid layoutSettings." + k + ": expected finite number between " + min + " and " + max + " mm.");
          }
        }
        for (const lk of ["lipDepth", "lipWidth"]) {
          const lv = ownGet(ls, lk);
          if (lv !== undefined && (typeof lv !== "number" || !Number.isFinite(lv) || lv < 1e-6 || lv > 20)) {
            errors.push("Invalid layoutSettings." + lk + ": expected finite number in [1e-6, 20] mm.");
          }
        }
        for (const bk of ["enableBoardKeepouts", "enableRfKeepout", "enableThermalKeepout"]) {
          const bv = ownGet(ls, bk);
          if (bv !== undefined && typeof bv !== "boolean") {
            errors.push("Invalid layoutSettings." + bk + ": expected boolean.");
          }
        }
      }
    }

    let mechanicalPlainOk = true;
    if (mechVal !== undefined) {
      if (!isPlainObj(mechVal)) {
        errors.push("Invalid mechanical: expected a plain object.");
        mechanicalPlainOk = false;
      }
    }

    const snapApRaw = (ap) => {
      if (typeof ap === 'number' || !isPlainObj(ap)) return ap;
      const out = {};
      for (const k of ['id', 'diameter', 'width', 'x', 'y']) {
        if (_reflectApply(_propIsEnum, ap, [k])) out[k] = ap[k];
      }
      return out;
    };

    const partsSnapRaw = new Array(partsVal.length);
    for (let i = 0; i < partsVal.length; i++) {
      if (!_reflectApply(_propIsEnum, partsVal, [i])) continue;
      const x = partsVal[i];
      if (!isPlainObj(x)) {
        partsSnapRaw[i] = x;
        continue;
      }
      const pOut = {};
      for (const k of ['id', 'type', 'pin', 'resistance', 'address', 'externalPull', 'keepouts']) {
        if (_reflectApply(_propIsEnum, x, [k])) pOut[k] = x[k];
      }
      if (_reflectApply(_propIsEnum, x, ['placement'])) {
        const rawPl = x.placement;
        if (!isPlainObj(rawPl)) {
          pOut.placement = rawPl;
        } else {
          const plOut = {};
          for (const pk of ['inside', 'turn', 'w', 'l', 'h', 'x', 'y', 'z', 'rotation', 'yaw', 'keepouts']) {
            if (_reflectApply(_propIsEnum, rawPl, [pk])) plOut[pk] = rawPl[pk];
          }
          if (ownGet(pOut, 'type') === 'button' && ownGet(plOut, 'inside')) {
            if (_reflectApply(_propIsEnum, rawPl, ['actuatorPath'])) plOut.actuatorPath = snapApRaw(rawPl.actuatorPath);
            if (_reflectApply(_propIsEnum, rawPl, ['aperture'])) plOut.aperture = snapApRaw(rawPl.aperture);
          }
          pOut.placement = plOut;
        }
      }
      partsSnapRaw[i] = pOut;
    }

    let mechSnap = mechVal;
    if (mechVal !== undefined && mechanicalPlainOk) {
      mechSnap = {};
      for (const k of ['port', 'portWidth', 'portHeight', 'portBottom', 'portOffset', 'fit']) {
        if (_reflectApply(_propIsEnum, mechVal, [k])) mechSnap[k] = mechVal[k];
      }
      if (_reflectApply(_propIsEnum, mechVal, ['buttonAperture'])) {
        mechSnap.buttonAperture = snapApRaw(mechVal.buttonAperture);
      }
      if (_reflectApply(_propIsEnum, mechVal, ['buttonApertures'])) {
        const bas = mechVal.buttonApertures;
        if (!_isArray(bas)) {
          mechSnap.buttonApertures = bas;
        } else {
          const allocLen = bas.length > 20 ? 21 : bas.length;
          const arr = new Array(allocLen);
          const lim = Math.min(bas.length, 20);
          for (let i = 0; i < lim; i++) {
            if (_reflectApply(_propIsEnum, bas, [i])) arr[i] = snapApRaw(bas[i]);
          }
          mechSnap.buttonApertures = arr;
        }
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
      const snap = {
        boardWidth: dimVals.boardWidth,
        boardLength: dimVals.boardLength,
        clearance: dimVals.clearance,
        wall: dimVals.wall,
        height: dimVals.height,
        parts: partsSnapRaw
      };
      if (mechVal !== undefined) snap.mechanical = mechSnap;
      const mechRes = MeshMod.validateMechanical(snap);
      for (const errMsg of mechRes.errors) {
        if (!errors.includes(errMsg)) errors.push(errMsg);
      }
    } else {
      const m = { port: true, portWidth: 12, portHeight: 8, portBottom: 4, portOffset: 0, fit: 0.35 };
      if (mechSnap !== undefined && mechanicalPlainOk) {
        for (const k of ['port', 'portWidth', 'portHeight', 'portBottom', 'portOffset', 'fit']) {
          if (_reflectApply(_propIsEnum, mechSnap, [k])) m[k] = mechSnap[k];
        }
      }
      const eps = 1e-4;
      const extractApDia = ap => {
        if (typeof ap === 'number') return ap;
        const dv = ownGet(ap, 'diameter');
        if (dv !== undefined) return dv;
        const wv = ownGet(ap, 'width');
        return wv !== undefined ? wv : 6;
      };
      const validateApFields = (ap, label) => {
        if (!isPlainObj(ap)) return;
        const dv = ownGet(ap, 'diameter');
        const wv = ownGet(ap, 'width');
        if (dv !== undefined && (typeof dv !== 'number' || !Number.isFinite(dv) || !(dv > eps))) {
          errors.push("Invalid " + label + ".diameter: expected finite positive number > 0.0001 mm.");
        }
        if (wv !== undefined && (typeof wv !== 'number' || !Number.isFinite(wv) || !(wv > eps))) {
          errors.push("Invalid " + label + ".width: expected finite positive number > 0.0001 mm.");
        }
        if (dv !== undefined && wv !== undefined && typeof dv === 'number' && typeof wv === 'number' && Number.isFinite(dv) && Number.isFinite(wv) && Math.abs(dv - wv) > eps) {
          errors.push("Invalid " + label + ": conflicting diameter (" + dv + ") and width (" + wv + ").");
        }
        for (const ck of ['x', 'y']) {
          const cv = ownGet(ap, ck);
          if (cv !== undefined && (typeof cv !== 'number' || !Number.isFinite(cv))) {
            errors.push("Invalid " + label + "." + ck + ": expected finite number.");
          }
        }
      };

      const mechBa = (mechSnap !== undefined && mechanicalPlainOk) ? ownGet(mechSnap, 'buttonAperture') : undefined;
      const mechBas = (mechSnap !== undefined && mechanicalPlainOk) ? ownGet(mechSnap, 'buttonApertures') : undefined;

      if (mechSnap !== undefined && mechanicalPlainOk) {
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
        if (mechBa !== undefined && mechBa !== null) {
          if (!isPlainObj(mechBa) && !(typeof mechBa === 'number' && Number.isFinite(mechBa) && mechBa > eps)) {
            errors.push("Invalid mechanical.buttonAperture: expected object or finite positive number.");
          } else {
            validateApFields(mechBa, "mechanical.buttonAperture");
          }
        }
        if (mechBas !== undefined && mechBas !== null) {
          if (!_isArray(mechBas)) {
            errors.push("Invalid mechanical.buttonApertures: expected array.");
          } else {
            if (mechBas.length > 20) {
              errors.push("Invalid mechanical.buttonApertures: exceeds maximum allowed limit of 20 entries.");
            }
            const seenIds = new Set();
            const limit = Math.min(mechBas.length, 20);
            for (let i = 0; i < limit; i++) {
              const ba = _reflectApply(_propIsEnum, mechBas, [i]) ? mechBas[i] : undefined;
              if (!isPlainObj(ba) && !(typeof ba === 'number' && Number.isFinite(ba) && ba > eps)) {
                errors.push("Invalid mechanical.buttonApertures entry at index " + i + ": expected object or finite positive number.");
              } else {
                validateApFields(ba, "mechanical.buttonApertures[" + i + "]");
                const baId = isPlainObj(ba) ? ownGet(ba, 'id') : undefined;
                if (typeof baId === 'string' && baId.trim().length > 0) {
                  const nid = baId.trim();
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
        const t = dimVals.wall, w = dimVals.boardWidth + 2 * (dimVals.clearance + t), h = dimVals.height;
        const x = w / 2 + m.portOffset - m.portWidth / 2, z = m.portBottom;
        if (x < t + 1 || x + m.portWidth > w - t - 1 || z < t + 1 || z + m.portHeight > h - 1) {
          errors.push("Port opening must leave at least 1 mm of material beyond the floor, side walls and rim (check mechanical.portBottom, portHeight, portWidth, portOffset).");
        }
      }

      // Unconditional fallback aperture collection, cavity bounds & cross-aperture overlap verification when EnclosureMesh is absent
      const t = dimsOk ? dimVals.wall : 0;
      const w = dimsOk ? (dimVals.boardWidth + 2 * (dimVals.clearance + t)) : 0;
      const l = dimsOk ? (dimVals.boardLength + 2 * (dimVals.clearance + t)) : 0;
      const collectedAps = [];
      const secondaryAps = [];
      for (let i = 0; i < partsSnapRaw.length; i++) {
        const part = _reflectApply(_propIsEnum, partsSnapRaw, [i]) ? partsSnapRaw[i] : undefined;
        if (!isPlainObj(part) || ownGet(part, 'type') !== 'button') continue;
        const pl = ownGet(part, 'placement');
        if (!isPlainObj(pl) || !ownGet(pl, 'inside')) continue;
        const rawPid = ownGet(part, 'id');
        const pid = safeStr(rawPid !== undefined ? rawPid : i);
        const apPrim = ownGet(pl, 'actuatorPath');
        const apSec = ownGet(pl, 'aperture');
        for (const [field, pv] of [['actuatorPath', apPrim], ['aperture', apSec]]) {
          if (pv === undefined || pv === null || pv === false) continue;
          if (!isPlainObj(pv) && !(typeof pv === 'number' && Number.isFinite(pv) && pv > eps)) {
            errors.push("Invalid part.placement." + field + " for button '" + pid + "': expected object or finite positive number > 0.0001 mm.");
          } else {
            validateApFields(pv, "part.placement." + field + " for button '" + pid + "'");
          }
        }
        const pathInfo = apPrim || apSec;
        const plX = ownGet(pl, 'x');
        const plZ = ownGet(pl, 'z');
        const plY = ownGet(pl, 'y');
        const buildPartAp = (pv) => {
          if (!pv || (!isPlainObj(pv) && !(typeof pv === 'number' && Number.isFinite(pv)))) return null;
          const dia = extractApDia(pv);
          const px = plX !== undefined ? (typeof plX === 'number' ? plX : NaN) : 0;
          const pyRaw = plZ !== undefined ? plZ : (plY !== undefined ? plY : 0);
          const py = typeof pyRaw === 'number' ? pyRaw : NaN;
          const pvX = isPlainObj(pv) ? ownGet(pv, 'x') : undefined;
          const pvY = isPlainObj(pv) ? ownGet(pv, 'y') : undefined;
          const bx = pvX !== undefined ? (typeof pvX === 'number' ? pvX : NaN) : (w / 2 + px);
          const by = pvY !== undefined ? (typeof pvY === 'number' ? pvY : NaN) : (l / 2 + py);
          const rad = typeof dia === 'number' ? dia / 2 : NaN;
          return { id: pid, dia, bx, by, x1: bx - rad, x2: bx + rad, y1: by - rad, y2: by + rad };
        };
        const primApObj = pathInfo ? buildPartAp(pathInfo) : null;
        if (primApObj) collectedAps.push(primApObj);
        if (apPrim && apSec) {
          const secApObj = buildPartAp(apSec);
          if (secApObj) {
            if (primApObj && (Math.abs(primApObj.dia - secApObj.dia) > eps || Math.abs(primApObj.bx - secApObj.bx) > eps || Math.abs(primApObj.by - secApObj.by) > eps)) {
              errors.push("Conflicting part.placement.actuatorPath and part.placement.aperture for button '" + pid + "': resolved (x, y, diameter) must match within 0.0001 mm.");
            }
            secondaryAps.push(secApObj);
          }
        }
      }
      if (mechSnap !== undefined && mechanicalPlainOk) {
        if (mechBa !== undefined && mechBa !== null) {
          if (isPlainObj(mechBa) || (typeof mechBa === 'number' && Number.isFinite(mechBa))) {
            const dia = extractApDia(mechBa), rad = typeof dia === 'number' ? dia / 2 : NaN;
            const baX = isPlainObj(mechBa) ? ownGet(mechBa, 'x') : undefined;
            const baY = isPlainObj(mechBa) ? ownGet(mechBa, 'y') : undefined;
            const bx = baX !== undefined ? (typeof baX === 'number' ? baX : NaN) : (w / 2);
            const by = baY !== undefined ? (typeof baY === 'number' ? baY : NaN) : (l / 2);
            collectedAps.push({ id: 'mech-button', dia, x1: bx - rad, x2: bx + rad, y1: by - rad, y2: by + rad });
          }
        }
        if (_isArray(mechBas)) {
          const limit = Math.min(mechBas.length, 20);
          for (let i = 0; i < limit; i++) {
            const ba = _reflectApply(_propIsEnum, mechBas, [i]) ? mechBas[i] : undefined;
            if (!isPlainObj(ba) && !(typeof ba === 'number' && Number.isFinite(ba))) continue;
            const dia = extractApDia(ba), rad = typeof dia === 'number' ? dia / 2 : NaN;
            const baX = isPlainObj(ba) ? ownGet(ba, 'x') : undefined;
            const baY = isPlainObj(ba) ? ownGet(ba, 'y') : undefined;
            const baId = isPlainObj(ba) ? ownGet(ba, 'id') : undefined;
            const bx = baX !== undefined ? (typeof baX === 'number' ? baX : NaN) : (w / 2);
            const by = baY !== undefined ? (typeof baY === 'number' ? baY : NaN) : (l / 2);
            collectedAps.push({ id: baId ? safeStr(baId) : ('mech-button-' + (i + 1)), dia, x1: bx - rad, x2: bx + rad, y1: by - rad, y2: by + rad });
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

    const isFiniteVec3 = (arr, posOnly = false) => {
      if (!_isArray(arr) || arr.length !== 3) return false;
      for (let k = 0; k < 3; k++) {
        if (!_reflectApply(_propIsEnum, arr, [k])) return false;
        const v = arr[k];
        if (typeof v !== 'number' || !Number.isFinite(v) || (posOnly && !(v > 0))) return false;
      }
      return true;
    };

    const validateKeepoutsList = (kos, label) => {
      if (!_isArray(kos)) {
        errors.push(label + ": keepouts must be an array.");
        return;
      }
      if (kos.length > 50) {
        errors.push(label + ": keepouts exceeds maximum allowed limit of 50 entries.");
        return;
      }
      const limit = Math.min(kos.length, 50);
      for (let i = 0; i < limit; i++) {
        if (!_reflectApply(_propIsEnum, kos, [i])) {
          errors.push(label + ": keepouts[" + i + "] must be a plain object.");
          continue;
        }
        const ko = kos[i];
        if (!isPlainObj(ko)) {
          errors.push(label + ": keepouts[" + i + "] must be a plain object.");
          continue;
        }
        const koSize = ownGet(ko, 'size');
        if (koSize !== undefined && !isFiniteVec3(koSize, true)) {
          errors.push(label + ": keepouts[" + i + "].size must be an array of 3 positive finite numbers.");
        }
        const koOffset = ownGet(ko, 'offset');
        if (koOffset !== undefined && !isFiniteVec3(koOffset, false)) {
          errors.push(label + ": keepouts[" + i + "].offset must be an array of 3 finite numbers.");
        }
        const koRot = ownGet(ko, 'rotation');
        if (koRot !== undefined && !isFiniteVec3(koRot, false)) {
          errors.push(label + ": keepouts[" + i + "].rotation must be an array of 3 finite numbers.");
        }
      }
    };

    const RESERVED_PART_IDS = new Set(['__proto__', 'constructor', 'prototype', ...Object.getOwnPropertyNames(Object.prototype).map(k => k.toLowerCase())]);
    const partsSnap = [];
    for (let pi = 0; pi < partsSnapRaw.length; pi++) {
      const x = _reflectApply(_propIsEnum, partsSnapRaw, [pi]) ? partsSnapRaw[pi] : undefined;
      const xType = isPlainObj(x) ? ownGet(x, 'type') : undefined;
      const xId = isPlainObj(x) ? ownGet(x, 'id') : undefined;
      if (!isPlainObj(x) || typeof xType !== "string" || !_reflectApply(_hasOwn, types, [xType]) || typeof xId !== "string" || !/^[a-z][a-z0-9_]{0,23}$/.test(xId) || RESERVED_PART_IDS.has(xId.toLowerCase()) || ids.has(xId)) {
        errors.push("Invalid or duplicate component ID in parts.");
        continue;
      }
      ids.add(xId);

      const xPin = ownGet(x, 'pin');
      const xRes = ownGet(x, 'resistance');
      const xAddr = ownGet(x, 'address');
      const xExtPull = ownGet(x, 'externalPull');
      const xPl = ownGet(x, 'placement');
      const xKeepouts = ownGet(x, 'keepouts');
      const pSnap = { id: xId, type: xType };
      if (xPin !== undefined) pSnap.pin = xPin;
      if (xRes !== undefined) pSnap.resistance = xRes;
      if (xAddr !== undefined) pSnap.address = xAddr;
      if (xExtPull !== undefined) pSnap.externalPull = xExtPull;
      partsSnap.push(pSnap);

      if (xKeepouts !== undefined) {
        validateKeepoutsList(xKeepouts, xId);
      }

      if (xPl !== undefined) {
        if (!isPlainObj(xPl)) {
          errors.push(xId + ": placement must be a plain object.");
        } else {
          const pl = xPl;
          const plInside = ownGet(pl, 'inside');
          const plTurn = ownGet(pl, 'turn');
          if (plInside !== undefined && typeof plInside !== "boolean") {
            errors.push(xId + ": placement.inside must be a boolean.");
          }
          if (plTurn !== undefined && typeof plTurn !== "boolean") {
            errors.push(xId + ": placement.turn must be a boolean.");
          }
          for (const dk of ["w", "l", "h"]) {
            const dv = ownGet(pl, dk);
            if (dv !== undefined && (typeof dv !== "number" || !Number.isFinite(dv) || dv < 0.5 || dv > 150)) {
              errors.push(xId + ": invalid placement." + dk + " (expected finite number in [0.5, 150] mm).");
            }
          }
          const plCoords = {};
          for (const ck of ["x", "y", "z"]) {
            const cv = ownGet(pl, ck);
            plCoords[ck] = cv;
            if (cv !== undefined && (typeof cv !== "number" || !Number.isFinite(cv) || cv < -250 || cv > 250)) {
              errors.push(xId + ": invalid placement." + ck + " (expected finite number in [-250, 250] mm).");
            }
          }
          if (plCoords.z !== undefined && plCoords.y !== undefined && typeof plCoords.y === "number" && Number.isFinite(plCoords.y) && plCoords.y < 0) {
            errors.push(xId + ": placement.y vertical elevation must be >= 0 mm when placement.z is specified.");
          }
          const plRot = ownGet(pl, 'rotation');
          if (plRot !== undefined && !isFiniteVec3(plRot, false)) {
            errors.push(xId + ": placement.rotation must be an array of 3 finite numbers.");
          }
          const plYaw = ownGet(pl, 'yaw');
          if (plYaw !== undefined && (typeof plYaw !== "number" || !Number.isFinite(plYaw))) {
            errors.push(xId + ": placement.yaw must be a finite number.");
          }
          const plKeepouts = ownGet(pl, 'keepouts');
          if (plKeepouts !== undefined) {
            validateKeepoutsList(plKeepouts, xId + ".placement");
          }
        }
      }

      if (xExtPull !== undefined && typeof xExtPull !== "boolean") {
        errors.push(xId + ": externalPull must be a boolean when specified.");
      }

      if (types[xType].pins) {
        if (inputOnlyPins.includes(xPin)) {
          if (types[xType].output) {
            errors.push(xId + ": GPIO " + xPin + " is an input-only pin on ESP32 and cannot drive an output.");
          } else if (xType === "button" && xExtPull !== true) {
            errors.push(xId + ": GPIO " + xPin + " lacks internal pull-up resistors on ESP32 and cannot be used for buttons requiring INPUT_PULLUP without externalPull: true.");
          }
        } else if (!pins.includes(xPin)) {
          errors.push(xId + ": GPIO not in supported output/input pool.");
        }
        if (used.has(xPin)) {
          errors.push(xId + ": GPIO " + xPin + " is already assigned.");
        }
        used.add(xPin);

        if (strapPins.includes(xPin)) {
          warnings.push(xId + ": GPIO " + xPin + " is an ESP32 strapping pin; check state at boot time.");
        }
      }

      if (xType === "led" && (!Number.isInteger(xRes) || xRes < 220 || xRes > 10000)) {
        errors.push(xId + ": choose a 220–10000 Ω series resistor.");
      }
      if (xType === "i2c") {
        if (!Number.isInteger(xAddr) || xAddr < 8 || xAddr > 119) {
          errors.push(xId + ": use a valid 7-bit I²C address (8–119).");
        } else if (addresses.has(xAddr)) {
          errors.push(xId + ": duplicate I²C address.");
        }
        addresses.add(xAddr);
      }
    }

    if (partsSnap.some(x => x.type === "i2c")) {
      warnings.push("Only verified 3.3 V-compatible I²C modules; check pull-up voltage, total bus load and power budget. Address is a label, not automatic detection.");
    }
    if (partsSnap.some(x => x.type === "led")) {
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
      erc = BoardRulesModule.checkRules({
        schema: schemaVal,
        board: boardVal,
        boardWidth: dimVals.boardWidth,
        boardLength: dimVals.boardLength,
        clearance: dimVals.clearance,
        wall: dimVals.wall,
        height: dimVals.height,
        parts: partsSnap
      });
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
