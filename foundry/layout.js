const FoundryLayout = (function layoutFactory() {
  const sizes = { led: [6, 6, 9], button: [6, 6, 6], i2c: [13, 8, 5] };
  const finite = (v, a, b) => typeof v === "number" && Number.isFinite(v) && v >= a && v <= b;

  let _utilTypes = null;
  if (typeof require === "function") {
    try { _utilTypes = require("node:util").types; } catch {}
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
  const _sc = typeof structuredClone === "function" ? structuredClone : null;
  const _clonedPlainProto = _sc ? _getProto(_sc({})) : null;
  const _isError = typeof Error.isError === "function" ? Error.isError : null;
  const _subtle = typeof crypto === "object" && crypto !== null ? crypto.subtle : null;
  const _promiseThen = typeof Promise === "function" && Promise.prototype ? Promise.prototype.then : null;
  const _symSpecies = typeof Symbol === "function" ? Symbol.species : null;
  const _MessagePort = typeof MessagePort === "function" ? MessagePort : null;
  const _wasmModExports = (typeof WebAssembly === "object" && WebAssembly !== null && typeof WebAssembly.Module === "function" && typeof WebAssembly.Module.exports === "function") ? WebAssembly.Module.exports : null;
  const _wasmModCtor = _wasmModExports ? WebAssembly.Module : null;
  const _inspectSym = Symbol.for("nodejs.util.inspect.custom");

  const _webIdlGetters = [];
  const _platformGetters = [];
  const _jsBuiltinGetters = [];
  const _addG = (arr, Ctor, prop) => {
    if (typeof Ctor === "function" && Ctor.prototype) {
      const d = _getOwnDesc(Ctor.prototype, prop);
      if (d && typeof d.get === "function") arr.push(d.get);
    }
  };
  if (typeof Event === "function") _addG(_webIdlGetters, Event, "type");
  if (typeof AbortController === "function") _addG(_webIdlGetters, AbortController, "signal");
  if (typeof AbortSignal === "function") _addG(_webIdlGetters, AbortSignal, "aborted");
  if (typeof TextEncoder === "function") _addG(_webIdlGetters, TextEncoder, "encoding");
  if (typeof TextDecoder === "function") _addG(_webIdlGetters, TextDecoder, "encoding");
  if (typeof CompressionStream === "function") _addG(_webIdlGetters, CompressionStream, "readable");
  if (typeof DecompressionStream === "function") _addG(_webIdlGetters, DecompressionStream, "readable");
  if (typeof TextEncoderStream === "function") _addG(_webIdlGetters, TextEncoderStream, "encoding");
  if (typeof TextDecoderStream === "function") _addG(_webIdlGetters, TextDecoderStream, "encoding");
  if (typeof ByteLengthQueuingStrategy === "function") _addG(_webIdlGetters, ByteLengthQueuingStrategy, "highWaterMark");
  if (typeof CountQueuingStrategy === "function") _addG(_webIdlGetters, CountQueuingStrategy, "highWaterMark");

  if (typeof URL === "function") _addG(_platformGetters, URL, "href");
  if (typeof Blob === "function") _addG(_platformGetters, Blob, "size");
  if (typeof Request === "function") _addG(_platformGetters, Request, "url");
  if (typeof Response === "function") _addG(_platformGetters, Response, "status");
  if (typeof ReadableStream === "function") _addG(_platformGetters, ReadableStream, "locked");
  if (typeof WritableStream === "function") _addG(_platformGetters, WritableStream, "locked");
  if (typeof TransformStream === "function") _addG(_platformGetters, TransformStream, "readable");
  if (typeof MessageChannel === "function") _addG(_platformGetters, MessageChannel, "port1");
  if (typeof Intl === "object" && Intl !== null) _addG(_platformGetters, Intl.Locale, "baseName");
  if (typeof WebAssembly === "object" && WebAssembly !== null) {
    _addG(_platformGetters, WebAssembly.Memory, "buffer");
    _addG(_platformGetters, WebAssembly.Table, "length");
    _addG(_platformGetters, WebAssembly.Global, "value");
    _addG(_platformGetters, WebAssembly.Instance, "exports");
  }

  _addG(_jsBuiltinGetters, RegExp, "source");
  _addG(_jsBuiltinGetters, Map, "size");
  _addG(_jsBuiltinGetters, Set, "size");
  _addG(_jsBuiltinGetters, ArrayBuffer, "byteLength");
  if (typeof SharedArrayBuffer === "function") _addG(_jsBuiltinGetters, SharedArrayBuffer, "byteLength");
  _addG(_jsBuiltinGetters, DataView, "byteLength");

  const _platformMethods = [];
  const _jsBuiltinMethods = [];
  const _addM = (arr, proto, prop, args) => {
    if (proto && typeof proto[prop] === "function") arr.push([proto[prop], args]);
  };
  if (typeof WeakRef === "function") _addM(_platformMethods, WeakRef.prototype, "deref", []);
  if (typeof FinalizationRegistry === "function") _addM(_platformMethods, FinalizationRegistry.prototype, "unregister", [{}]);
  if (typeof URLSearchParams === "function") _addM(_platformMethods, URLSearchParams.prototype, "has", [""]);
  if (typeof Headers === "function") {
    _addM(_platformMethods, Headers.prototype, "has", ["x"]);
    _addM(_platformMethods, Headers.prototype, _inspectSym, [0, {}]);
  }
  if (typeof FormData === "function") {
    _addM(_platformMethods, FormData.prototype, "has", ["x"]);
    _addM(_platformMethods, FormData.prototype, _inspectSym, [0, {}]);
  }
  if (typeof Intl === "object" && Intl !== null) {
    for (const k of ["DateTimeFormat", "NumberFormat", "Collator", "PluralRules", "RelativeTimeFormat", "ListFormat", "Segmenter", "DisplayNames"]) {
      if (typeof Intl[k] === "function") _addM(_platformMethods, Intl[k].prototype, "resolvedOptions", []);
    }
    if (typeof Intl.Segmenter === "function") {
      try {
        const segProto = _getProto(new Intl.Segmenter().segment(""));
        _addM(_platformMethods, segProto, "containing", [0]);
      } catch {}
    }
  }

  _addM(_jsBuiltinMethods, Date.prototype, "getTime", []);
  _addM(_jsBuiltinMethods, WeakMap.prototype, "has", [null]);
  _addM(_jsBuiltinMethods, WeakSet.prototype, "has", [null]);
  _addM(_jsBuiltinMethods, Number.prototype, "valueOf", []);
  _addM(_jsBuiltinMethods, String.prototype, "valueOf", []);
  _addM(_jsBuiltinMethods, Boolean.prototype, "valueOf", []);
  if (typeof BigInt === "function") _addM(_jsBuiltinMethods, BigInt.prototype, "valueOf", []);
  _addM(_jsBuiltinMethods, Symbol.prototype, "valueOf", []);

  const _noop = () => {};
  const ownGet = (o, k) => (o != null && _reflectApply(_propIsEnum, o, [k]) ? o[k] : undefined);
  let _nonPromisePlainMsg = null;
  let _nonPromiseNullMsg = null;
  if (_promiseThen !== null) {
    try { _reflectApply(_promiseThen, {}, [_noop, _noop]); } catch (e) { _nonPromisePlainMsg = e && e.message; }
    try { _reflectApply(_promiseThen, Object.create(null), [_noop, _noop]); } catch (e) { _nonPromiseNullMsg = e && e.message; }
  }
  const _MessagePortProto = _MessagePort ? _MessagePort.prototype : null;
  const _mpBrandGetter = _MessagePortProto ? ((_getOwnDesc(_MessagePortProto, "onmessage") || {}).get || null) : null;
  const _isMessagePortVal = (x) => {
    if (x === null || typeof x !== "object") return false;
    if (_reflectApply(_objToStr, x, []) === "[object MessagePort]") return true;
    if (_MessagePortProto && _getProto(x) === _MessagePortProto) return true;
    if (_mpBrandGetter) { try { _reflectApply(_mpBrandGetter, x, []); return true; } catch {} }
    return false;
  };
  const _isMessageChannelLike = (v) => {
    if (!_MessagePort || !_reflectApply(_hasOwn, v, ["port1"]) || !_reflectApply(_hasOwn, v, ["port2"])) return false;
    const d1 = _getOwnDesc(v, "port1");
    const d2 = _getOwnDesc(v, "port2");
    return Boolean(d1 && "value" in d1 && d2 && "value" in d2 && _isMessagePortVal(d1.value) && _isMessagePortVal(d2.value));
  };

  const _ctorCanHijackSpecies = (C) => {
    if (C === null || (typeof C !== "object" && typeof C !== "function")) return false;
    if (typeof C === "function") return true;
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
        const cDesc = _getOwnDesc(v, "constructor");
        if (cDesc && (!("value" in cDesc) || _ctorCanHijackSpecies(cDesc.value))) return true;
        const vProto = _getProto(v);
        if (!cDesc && vProto !== null) {
          const protoCtorDesc = _getOwnDesc(vProto, "constructor");
          if (!protoCtorDesc || !("value" in protoCtorDesc) || typeof protoCtorDesc.value !== "function") return true;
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
          if (p && typeof p.catch === "function") p.catch(_noop);
          return true;
        } catch (e) {
          if (
            !(e instanceof _TypeError) ||
            (cDesc && "value" in cDesc && _nonPromisePlainMsg !== null && e && e.message !== _nonPromisePlainMsg && e.message !== _nonPromiseNullMsg)
          ) return true;
        }
      }
    }
    return false;
  };

  const _isPlainProto = (proto) => {
    if (proto === null || proto === Object.prototype) return true;
    if (_getProto(proto) !== null) return false;
    const hopDesc = _getOwnDesc(proto, "hasOwnProperty");
    const ctorDesc = _getOwnDesc(proto, "constructor");
    if (!hopDesc || hopDesc.enumerable || typeof hopDesc.value !== "function") return false;
    if (!ctorDesc || ctorDesc.enumerable || typeof ctorDesc.value !== "function") return false;
    const ctor = ctorDesc.value;
    const pDesc = _getOwnDesc(ctor, "prototype");
    if (!pDesc || pDesc.value !== proto || pDesc.writable || pDesc.enumerable || pDesc.configurable) return false;
    const ctorNameDesc = _getOwnDesc(ctor, "name");
    if (!ctorNameDesc || !("value" in ctorNameDesc) || ctorNameDesc.value !== "Object") return false;
    const gopdDesc = _getOwnDesc(ctor, "getOwnPropertyDescriptor");
    if (!gopdDesc || !("value" in gopdDesc) || typeof gopdDesc.value !== "function") return false;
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
          if (!d || !("value" in d)) return false;
          const val = d.value;
          if (val !== null) {
            const t = typeof val;
            if (t === "function" || t === "symbol") return false;
            if (t === "object") {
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
        if (!d || !("value" in d)) return false;
        const val = d.value;
        if (val !== null) {
          const t = typeof val;
          if (t === "function" || t === "symbol") return false;
          if (t === "object") {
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
    if (v === null || typeof v !== "object") return false;
    try {
      if (_isArray(v) || _isView(v)) return false;
      if (_getOwnSyms(v).length > 0) return false;
      if (_reflectApply(_objToStr, v, []) !== "[object Object]") return false;
      if (!_isPlainProto(_getProto(v))) return false;
      if (_subtle !== null && v === _subtle) return false;
      if (_utilTypes) {
        if (
          (typeof _utilTypes.isProxy === "function" && _utilTypes.isProxy(v)) ||
          (typeof _utilTypes.isDate === "function" && _utilTypes.isDate(v)) ||
          (typeof _utilTypes.isRegExp === "function" && _utilTypes.isRegExp(v)) ||
          (typeof _utilTypes.isMap === "function" && _utilTypes.isMap(v)) ||
          (typeof _utilTypes.isSet === "function" && _utilTypes.isSet(v)) ||
          (typeof _utilTypes.isWeakMap === "function" && _utilTypes.isWeakMap(v)) ||
          (typeof _utilTypes.isWeakSet === "function" && _utilTypes.isWeakSet(v)) ||
          (typeof _utilTypes.isPromise === "function" && _utilTypes.isPromise(v)) ||
          (typeof _utilTypes.isAnyArrayBuffer === "function" && _utilTypes.isAnyArrayBuffer(v)) ||
          (typeof _utilTypes.isDataView === "function" && _utilTypes.isDataView(v)) ||
          (typeof _utilTypes.isBoxedPrimitive === "function" && _utilTypes.isBoxedPrimitive(v)) ||
          (typeof _utilTypes.isNativeError === "function" && _utilTypes.isNativeError(v)) ||
          (typeof _utilTypes.isGeneratorObject === "function" && _utilTypes.isGeneratorObject(v)) ||
          (typeof _utilTypes.isModuleNamespaceObject === "function" && _utilTypes.isModuleNamespaceObject(v)) ||
          (typeof _utilTypes.isArgumentsObject === "function" && _utilTypes.isArgumentsObject(v)) ||
          (typeof _utilTypes.isExternal === "function" && _utilTypes.isExternal(v)) ||
          (typeof _utilTypes.isMapIterator === "function" && _utilTypes.isMapIterator(v)) ||
          (typeof _utilTypes.isSetIterator === "function" && _utilTypes.isSetIterator(v)) ||
          (typeof _utilTypes.isCryptoKey === "function" && _utilTypes.isCryptoKey(v)) ||
          (typeof _utilTypes.isKeyObject === "function" && _utilTypes.isKeyObject(v))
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
            if (!d || !("value" in d)) continue;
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

  const _readFiniteVec3 = (arr, posOnly = false) => {
    if (!_isArray(arr) || arr.length !== 3) return null;
    if (!_reflectApply(_propIsEnum, arr, [0]) || !_reflectApply(_propIsEnum, arr, [1]) || !_reflectApply(_propIsEnum, arr, [2])) return null;
    const x = arr[0], y = arr[1], z = arr[2];
    if (typeof x !== "number" || !Number.isFinite(x) || (posOnly && !(x > 0))) return null;
    if (typeof y !== "number" || !Number.isFinite(y) || (posOnly && !(y > 0))) return null;
    if (typeof z !== "number" || !Number.isFinite(z) || (posOnly && !(z > 0))) return null;
    return [x, y, z];
  };

  const _isFiniteVec3 = (arr) => _readFiniteVec3(arr, false) !== null;

  const assertBoundedKeepouts = (kos, label) => {
    if (kos === undefined) return;
    if (!_isArray(kos)) throw Error(label + ": keepouts must be an array.");
    if (kos.length > 50) throw Error(label + ": keepouts exceeds maximum allowed limit of 50 entries.");
    for (let i = 0; i < kos.length; i++) {
      if (!_reflectApply(_propIsEnum, kos, [i])) throw Error(label + ": sparse keepouts array is not supported.");
    }
  };

  const snapshotKeepout = (ko, label) => {
    if (!isPlainObj(ko)) return null;
    const out = {};
    for (const k of ["id", "type"]) {
      if (_reflectApply(_propIsEnum, ko, [k])) out[k] = ko[k];
    }
    if (_reflectApply(_propIsEnum, ko, ["size"])) {
      const sv = ko.size;
      if (sv !== undefined) {
        const vec = _readFiniteVec3(sv, true);
        if (!vec) throw Error(label + ".size: expected array of 3 positive finite numbers.");
        out.size = vec;
      }
    }
    for (const fk of ["offset", "rotation", "direction"]) {
      if (_reflectApply(_propIsEnum, ko, [fk])) {
        const fv = ko[fk];
        if (fv !== undefined) {
          const vec = _readFiniteVec3(fv, false);
          if (!vec) throw Error(label + "." + fk + ": expected array of 3 finite numbers.");
          out[fk] = vec;
        }
      }
    }
    return out;
  };

  const snapshotKeepoutsArray = (kos, label) => {
    if (kos === undefined) return undefined;
    assertBoundedKeepouts(kos, label);
    const out = [];
    for (let i = 0; i < kos.length; i++) {
      const ko = kos[i];
      if (!isPlainObj(ko)) continue;
      out.push(snapshotKeepout(ko, label + ".keepouts[" + i + "]"));
    }
    return out;
  };

  const assertDenseBoundedArray = (arr) => {
    if (arr.length > 100000) {
      throw new Error("Maximum array length exceeded");
    }
    if (arr.length > 0) {
      if (_getOwnNames(arr).length < arr.length + 1) {
        throw new Error("Sparse arrays are not supported");
      }
      for (let i = 0; i < arr.length; i++) {
        if (!_reflectApply(_propIsEnum, arr, [i])) throw new Error("Sparse arrays are not supported");
      }
    }
  };

  const safeClone = (obj, depth = 0, maxDepth = 64, memo = new Map(), active = new Set()) => {
    const cloneRec = (node, d) => {
      if (d > maxDepth) {
        throw new Error("Maximum clone depth exceeded");
      }
      if (node === null || typeof node !== "object") return { value: node, height: 0 };
      if (active.has(node)) {
        throw new Error("Circular reference detected");
      }
      if (memo.has(node)) {
        const cached = memo.get(node);
        if (d + cached.height > maxDepth) {
          throw new Error("Maximum clone depth exceeded");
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
        if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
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
  };

  const settingsFromLs = lsRaw => {
    const ls = isPlainObj(lsRaw) ? lsRaw : null;
    const out = {
      gap: 1,
      boardHeight: 9,
      boardLift: 3,
      lipDepth: 2,
      lipWidth: 2,
      enableBoardKeepouts: false,
      enableRfKeepout: false,
      enableThermalKeepout: false
    };
    if (ls) {
      for (const k of ["gap", "boardHeight", "boardLift", "lipDepth", "lipWidth", "enableBoardKeepouts", "enableRfKeepout", "enableThermalKeepout"]) {
        if (_reflectApply(_propIsEnum, ls, [k])) out[k] = ls[k];
      }
    }
    return out;
  };

  const settings = p => {
    const lsRaw = (p && typeof p === "object" && _reflectApply(_propIsEnum, p, ["layoutSettings"])) ? p.layoutSettings : undefined;
    return settingsFromLs(lsRaw);
  };

  const mechanicalSettingsFromMech = mRaw => {
    const m = isPlainObj(mRaw) ? mRaw : null;
    const out = {
      port: true,
      portWidth: 12,
      portHeight: 8,
      portBottom: 4,
      portOffset: 0,
      fit: 0.35
    };
    if (m) {
      for (const k of ["port", "portWidth", "portHeight", "portBottom", "portOffset", "fit"]) {
        if (_reflectApply(_propIsEnum, m, [k])) out[k] = m[k];
      }
    }
    return out;
  };

  const mechanicalSettings = p => {
    const mRaw = (p && typeof p === "object" && _reflectApply(_propIsEnum, p, ["mechanical"])) ? p.mechanical : undefined;
    return mechanicalSettingsFromMech(mRaw);
  };

  const snapshotPart = item => {
    if (!isPlainObj(item)) {
      throw Error("Invalid part entry: expected a plain object.");
    }
    const id = ownGet(item, "id");
    if (typeof id !== "string" || id.trim().length === 0) {
      throw Error("Invalid part id: expected non-empty string.");
    }
    const type = ownGet(item, "type");
    const plRaw = ownGet(item, "placement");
    if (plRaw !== undefined && !isPlainObj(plRaw)) {
      throw Error(id + ": invalid placement: expected a plain object.");
    }
    const ownKoRaw = ownGet(item, "keepouts");
    const ownKeepouts = snapshotKeepoutsArray(ownKoRaw, id);
    let plSnap = undefined;
    if (plRaw !== undefined) {
      plSnap = {};
      for (const k of ["inside", "x", "y", "z", "w", "l", "h", "turn", "yaw"]) {
        if (_reflectApply(_propIsEnum, plRaw, [k])) {
          plSnap[k] = plRaw[k];
        }
      }
      if (_reflectApply(_propIsEnum, plSnap, ["yaw"]) && plSnap.yaw !== undefined && (typeof plSnap.yaw !== "number" || !Number.isFinite(plSnap.yaw))) {
        throw Error(id + ": invalid placement.yaw: expected finite number.");
      }
      if (_reflectApply(_propIsEnum, plRaw, ["rotation"])) {
        const rotRaw = plRaw.rotation;
        if (rotRaw !== undefined) {
          const rotVec = _readFiniteVec3(rotRaw, false);
          if (!rotVec) throw Error(id + ": invalid placement.rotation: expected array of 3 finite numbers.");
          plSnap.rotation = rotVec;
        }
      }
      if (_reflectApply(_propIsEnum, plRaw, ["keepouts"])) {
        plSnap.keepouts = snapshotKeepoutsArray(plRaw.keepouts, id + ".placement");
      }
    }
    return { id, type, placement: plSnap, keepouts: ownKeepouts };
  };

  const getFromPlacement = (x, plRaw) => {
    const pl = isPlainObj(plRaw) ? plRaw : {};
    const plKoRaw = ownGet(pl, "keepouts");
    const ownKoRaw = (x && typeof x === "object") ? ownGet(x, "keepouts") : undefined;
    const plKeepouts = _isArray(plKoRaw) ? plKoRaw : null;
    const ownKeepouts = _isArray(ownKoRaw) ? ownKoRaw : null;
    const keepouts = (plKeepouts && plKeepouts.length > 0)
      ? plKeepouts
      : (ownKeepouts && ownKeepouts.length > 0 ? ownKeepouts : (plKeepouts || []));
    const hasRot = _reflectApply(_propIsEnum, pl, ["rotation"]);
    const plRot = hasRot ? pl.rotation : undefined;
    const hasYaw = _reflectApply(_propIsEnum, pl, ["yaw"]);
    const plYaw = hasYaw ? pl.yaw : undefined;
    const plTurn = ownGet(pl, "turn");
    const rotVec = hasRot && plRot !== undefined ? _readFiniteVec3(plRot, false) : null;
    const resolvedRotation = rotVec
      ? rotVec
      : (typeof plYaw === "number" && Number.isFinite(plYaw)
          ? [0, plYaw, 0]
          : (plTurn === true ? [0, 90, 0] : [0, 0, 0]));
    const xType = (x && typeof x === "object") ? ownGet(x, "type") : undefined;
    const defaultSize = (typeof xType === "string" && _reflectApply(_hasOwn, sizes, [xType])) ? sizes[xType] : null;
    const out = {
      inside: false,
      x: 0,
      z: 0,
      y: 0,
      w: defaultSize ? defaultSize[0] : 10,
      l: defaultSize ? defaultSize[1] : 10,
      h: defaultSize ? defaultSize[2] : 10,
      turn: false
    };
    for (const k of ["inside", "x", "z", "y", "w", "l", "h", "turn", "yaw"]) {
      if (_reflectApply(_propIsEnum, pl, [k])) out[k] = pl[k];
    }
    if (hasRot && plRot !== undefined && !rotVec) {
      out.rotation = plRot;
    } else {
      out.rotation = resolvedRotation;
    }
    out.keepouts = keepouts;
    return out;
  };

  const get = x => {
    const plRaw = (x && typeof x === "object" && _reflectApply(_propIsEnum, x, ["placement"])) ? x.placement : undefined;
    return getFromPlacement(x, plRaw);
  };

  function readBoundsAndMech(p) {
    if (!isPlainObj(p)) throw Error("Invalid project definition.");
    const lsRaw = _reflectApply(_propIsEnum, p, ["layoutSettings"]) ? p.layoutSettings : undefined;
    if (lsRaw !== undefined && !isPlainObj(lsRaw)) {
      throw Error("Invalid layoutSettings: expected a plain object.");
    }
    const mechRaw = _reflectApply(_propIsEnum, p, ["mechanical"]) ? p.mechanical : undefined;
    if (mechRaw !== undefined && !isPlainObj(mechRaw)) {
      throw Error("Invalid mechanical: expected a plain object.");
    }
    const s = settingsFromLs(lsRaw);
    const mech = mechanicalSettingsFromMech(mechRaw);
    const wall = _reflectApply(_propIsEnum, p, ["wall"]) ? p.wall : undefined;
    const bw = _reflectApply(_propIsEnum, p, ["boardWidth"]) ? p.boardWidth : undefined;
    const bl = _reflectApply(_propIsEnum, p, ["boardLength"]) ? p.boardLength : undefined;
    const cl = _reflectApply(_propIsEnum, p, ["clearance"]) ? p.clearance : undefined;
    const ht = _reflectApply(_propIsEnum, p, ["height"]) ? p.height : undefined;
    if (!finite(wall, 1.2, 5)) {
      throw Error("Invalid board envelope, interior or clearance.");
    }
    const w = bw + 2 * cl;
    const l = bl + 2 * cl;
    const top = ht - wall - 2;
    if (
      !finite(s.gap, 0, 10) ||
      !finite(s.boardHeight, 1.6, 40) ||
      !finite(s.boardLift, 0, 20) ||
      !finite(s.lipDepth, 1e-6, 20) ||
      !finite(s.lipWidth, 1e-6, 20) ||
      !finite(cl, 3, 30) ||
      !finite(ht, 12, 70) ||
      !finite(w, 1, 220) ||
      !finite(l, 1, 250) ||
      !finite(top, 1, 70) ||
      !finite(bw, 15, 100) ||
      !finite(bl, 20, 150)
    ) {
      throw Error("Invalid board envelope, interior or clearance.");
    }
    return {
      d: { w, l, top, wall, ...s },
      bw,
      bl,
      mech
    };
  }

  function bounds(p) {
    return readBoundsAndMech(p).d;
  }

  // --- 3D Vector and Rotation Math ---
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
  const len3 = v => Math.hypot(v[0], v[1], v[2]);
  const norm3 = v => {
    const d = len3(v);
    return d > 1e-12 ? [v[0] / d, v[1] / d, v[2] / d] : [0, 0, 0];
  };

  function eulerToMatrix(rot) {
    const rad = _isArray(rot)
      ? rot.map(deg => (Number.isFinite(deg) ? (deg * Math.PI) / 180 : 0))
      : [0, (Number(rot) * Math.PI) / 180 || 0, 0];
    const [rx, ry, rz] = rad;
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);

    // Composite Euler rotation R = Ry * Rx * Rz
    // Columns of R are the rotated local basis vectors u0 (X), u1 (Y), u2 (Z)
    const u0 = [
      cy * cz + sy * sx * sz,
      cx * sz,
      -sy * cz + cy * sx * sz
    ];
    const u1 = [
      -cy * sz + sy * sx * cz,
      cx * cz,
      sy * sz + cy * sx * cz
    ];
    const u2 = [
      sy * cx,
      -sx,
      cy * cx
    ];

    return [norm3(u0), norm3(u1), norm3(u2)];
  }

  function mulMat3(parentAxes, childAxes) {
    const [c0, c1, c2] = parentAxes;
    return childAxes.map(k => norm3([
      k[0] * c0[0] + k[1] * c1[0] + k[2] * c2[0],
      k[0] * c0[1] + k[1] * c1[1] + k[2] * c2[1],
      k[0] * c0[2] + k[1] * c1[2] + k[2] * c2[2]
    ]));
  }

  function matrixToEulerDeg([u0, u1, u2]) {
    const RAD2DEG = 180 / Math.PI;
    const sx = Math.max(-1, Math.min(1, -u2[1]));
    const rx = Math.asin(sx);
    let ry = 0;
    let rz = 0;
    if (Math.abs(Math.cos(rx)) > 1e-6) {
      ry = Math.atan2(u2[0], u2[2]);
      rz = Math.atan2(u0[1], u1[1]);
    } else {
      ry = Math.atan2(-u0[2], u0[0]);
      rz = 0;
    }
    return [rx * RAD2DEG, ry * RAD2DEG, rz * RAD2DEG];
  }

  function _validateUnitAxes(axes, id) {
    if (!_isArray(axes) || axes.length !== 3 || !_reflectApply(_propIsEnum, axes, [0]) || !_reflectApply(_propIsEnum, axes, [1]) || !_reflectApply(_propIsEnum, axes, [2])) {
      throw Error(`${id}: invalid OBB axes: expected 3 orthonormal right-handed vectors.`);
    }
    const out = new Array(3);
    for (let k = 0; k < 3; k++) {
      const vec = _readFiniteVec3(axes[k], false);
      if (!vec || Math.abs(len3(vec) - 1) > 1e-3) {
        throw Error(`${id}: invalid OBB axes: expected unit-length finite vectors.`);
      }
      out[k] = vec;
    }
    const [u0, u1, u2] = out;
    if (Math.abs(dot3(u0, u1)) > 1e-3 || Math.abs(dot3(u0, u2)) > 1e-3 || Math.abs(dot3(u1, u2)) > 1e-3) {
      throw Error(`${id}: invalid OBB axes: axes must be pairwise orthogonal.`);
    }
    const det = dot3(u0, cross3(u1, u2));
    if (!Number.isFinite(det) || Math.abs(det - 1) > 1e-2) {
      throw Error(`${id}: invalid OBB axes: expected right-handed orthonormal basis (det=+1).`);
    }
    return out;
  }

  function buildObbFromAxes(id, center, halfExtents, axes, rotationDeg, metadata = {}, minHalfExtent = 0.05) {
    const cVec = _readFiniteVec3(center, false);
    if (!cVec) {
      throw Error(`${id}: invalid OBB center.`);
    }
    const heVec = _readFiniteVec3(halfExtents, false);
    if (!heVec || !finite(heVec[0], minHalfExtent, 300) || !finite(heVec[1], minHalfExtent, 300) || !finite(heVec[2], minHalfExtent, 300)) {
      throw Error(`${id}: invalid OBB half-extents.`);
    }
    const axVecs = _validateUnitAxes(axes, id);
    const rotVec = _readFiniteVec3(rotationDeg, false);
    if (!rotVec) {
      throw Error(`${id}: invalid OBB rotation.`);
    }

    const [u0, u1, u2] = axVecs;
    const [e0, e1, e2] = heVec;

    // 8 Corner vertices
    const corners = [];
    for (const s0 of [-1, 1]) {
      for (const s1 of [-1, 1]) {
        for (const s2 of [-1, 1]) {
          corners.push([
            cVec[0] + s0 * e0 * u0[0] + s1 * e1 * u1[0] + s2 * e2 * u2[0],
            cVec[1] + s0 * e0 * u0[1] + s1 * e1 * u1[1] + s2 * e2 * u2[1],
            cVec[2] + s0 * e0 * u0[2] + s1 * e1 * u1[2] + s2 * e2 * u2[2]
          ]);
        }
      }
    }

    // Enclosing AABB for backward-compatibility
    const r0 = e0 * Math.abs(u0[0]) + e1 * Math.abs(u1[0]) + e2 * Math.abs(u2[0]);
    const r1 = e0 * Math.abs(u0[1]) + e1 * Math.abs(u1[1]) + e2 * Math.abs(u2[1]);
    const r2 = e0 * Math.abs(u0[2]) + e1 * Math.abs(u1[2]) + e2 * Math.abs(u2[2]);

    const min = [cVec[0] - r0, cVec[1] - r1, cVec[2] - r2];
    const max = [cVec[0] + r0, cVec[1] + r1, cVec[2] + r2];

    return {
      id,
      center: cVec,
      halfExtents: heVec,
      axes: [u0, u1, u2],
      rotation: rotVec,
      corners,
      min,
      max,
      isOBB: true,
      metadata
    };
  }

  // --- Oriented Bounding Box (OBB) Construction ---
  function obb(id, center, halfExtents, rotation = [0, 0, 0], metadata = {}) {
    let rotDeg;
    if (_isArray(rotation)) {
      rotDeg = _readFiniteVec3(rotation, false);
      if (!rotDeg) throw Error(`${id}: invalid OBB rotation.`);
    } else if (typeof rotation === "number" && Number.isFinite(rotation)) {
      rotDeg = [0, rotation, 0];
    } else {
      throw Error(`${id}: invalid OBB rotation.`);
    }
    return buildObbFromAxes(id, center, halfExtents, eulerToMatrix(rotDeg), rotDeg, metadata);
  }

  // Legacy helper wrapping obb as an axis-aligned box
  const box = (id, x, z, y, w, l, h, rot = [0, 0, 0]) =>
    obb(id, [x, y + h / 2, z], [w / 2, h / 2, l / 2], rot);

  function componentFromSnap(snap) {
    const partId = snap.id;
    const v = getFromPlacement(snap, snap.placement);
    if (
      typeof v.inside !== "boolean" ||
      typeof v.turn !== "boolean" ||
      ![v.x, v.z, v.y].every(q => finite(q, -250, 250)) ||
      ![v.w, v.l, v.h].every(q => finite(q, 0.5, 150))
    ) {
      throw Error(partId + ": invalid placement dimensions.");
    }
    if (_reflectApply(_propIsEnum, v, ["yaw"]) && v.yaw !== undefined && (typeof v.yaw !== "number" || !Number.isFinite(v.yaw))) {
      throw Error(partId + ": invalid placement.yaw: expected finite number.");
    }
    const rot = _readFiniteVec3(v.rotation, false);
    if (!rot) {
      throw Error(partId + ": invalid placement.rotation: expected array of 3 finite numbers.");
    }

    return {
      obb: obb(partId, [v.x, v.y + v.h / 2, v.z], [v.w / 2, v.h / 2, v.l / 2], rot, {
        type: snap.type,
        keepouts: (_isArray(v.keepouts) && v.keepouts.length > 0) ? v.keepouts : (_isArray(snap.keepouts) ? snap.keepouts : [])
      }),
      v
    };
  }

  function component(x) {
    return componentFromSnap(snapshotPart(x)).obb;
  }

  /**
   * 3D Separating Axis Theorem (SAT) interference & separation query between two boxes.
   * For separated rotated OBBs, the returned `distance` is the maximum projection gap
   * across the 15 Gottschalk et al. (1996) candidate separating axes — a conservative
   * lower bound on true Euclidean distance (exact when the closest feature pair aligns
   * with one of the 15 tested axes, and exact for two axis-aligned boxes in separation()).
   */
  function satTest(a, b) {
    const obbA = a.isOBB ? a : obb(a.id || "boxA", [(a.min[0] + a.max[0]) / 2, (a.min[1] + a.max[1]) / 2, (a.min[2] + a.max[2]) / 2], [(a.max[0] - a.min[0]) / 2, (a.max[1] - a.min[1]) / 2, (a.max[2] - a.min[2]) / 2], [0, 0, 0]);
    const obbB = b.isOBB ? b : obb(b.id || "boxB", [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2], [(b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2], [0, 0, 0]);

    const D = [
      obbB.center[0] - obbA.center[0],
      obbB.center[1] - obbA.center[1],
      obbB.center[2] - obbA.center[2]
    ];

    const [uA0, uA1, uA2] = obbA.axes;
    const [uB0, uB1, uB2] = obbB.axes;
    const [eA0, eA1, eA2] = obbA.halfExtents;
    const [eB0, eB1, eB2] = obbB.halfExtents;

    // Rotation matrix between frames: Rij = uAi . uBj
    const R00 = dot3(uA0, uB0), R01 = dot3(uA0, uB1), R02 = dot3(uA0, uB2);
    const R10 = dot3(uA1, uB0), R11 = dot3(uA1, uB1), R12 = dot3(uA1, uB2);
    const R20 = dot3(uA2, uB0), R21 = dot3(uA2, uB1), R22 = dot3(uA2, uB2);

    // Numerical epsilon to guard degenerate cross products of parallel edges
    const EPS = 1e-7;
    const Q00 = Math.abs(R00) + EPS, Q01 = Math.abs(R01) + EPS, Q02 = Math.abs(R02) + EPS;
    const Q10 = Math.abs(R10) + EPS, Q11 = Math.abs(R11) + EPS, Q12 = Math.abs(R12) + EPS;
    const Q20 = Math.abs(R20) + EPS, Q21 = Math.abs(R21) + EPS, Q22 = Math.abs(R22) + EPS;

    // Translation vector in A's basis
    const t0 = dot3(D, uA0);
    const t1 = dot3(D, uA1);
    const t2 = dot3(D, uA2);

    let maxSeparation = -Infinity;

    const checkAxis = (d, r, len = 1) => {
      const sep = (d - r) / len;
      if (sep > maxSeparation) maxSeparation = sep;
    };

    // 15 Gottschalk et al. (1996) candidate axes — evaluate all 15 to obtain the maximum projection gap:
    // 3 axes of A
    checkAxis(Math.abs(t0), eA0 + (eB0 * Q00 + eB1 * Q01 + eB2 * Q02));
    checkAxis(Math.abs(t1), eA1 + (eB0 * Q10 + eB1 * Q11 + eB2 * Q12));
    checkAxis(Math.abs(t2), eA2 + (eB0 * Q20 + eB1 * Q21 + eB2 * Q22));

    // 3 axes of B
    checkAxis(Math.abs(dot3(D, uB0)), (eA0 * Q00 + eA1 * Q10 + eA2 * Q20) + eB0);
    checkAxis(Math.abs(dot3(D, uB1)), (eA0 * Q01 + eA1 * Q11 + eA2 * Q21) + eB1);
    checkAxis(Math.abs(dot3(D, uB2)), (eA0 * Q02 + eA1 * Q12 + eA2 * Q22) + eB2);

    // 9 edge cross-product axes: uAi x uBj
    let len;

    // uA0 x uB0
    len = Math.hypot(R10, R20);
    if (len >= 1e-6) checkAxis(Math.abs(t2 * R10 - t1 * R20), eA1 * Q20 + eA2 * Q10 + eB1 * Q02 + eB2 * Q01, len);

    // uA0 x uB1
    len = Math.hypot(R11, R21);
    if (len >= 1e-6) checkAxis(Math.abs(t2 * R11 - t1 * R21), eA1 * Q21 + eA2 * Q11 + eB0 * Q02 + eB2 * Q00, len);

    // uA0 x uB2
    len = Math.hypot(R12, R22);
    if (len >= 1e-6) checkAxis(Math.abs(t2 * R12 - t1 * R22), eA1 * Q22 + eA2 * Q12 + eB0 * Q01 + eB1 * Q00, len);

    // uA1 x uB0
    len = Math.hypot(R00, R20);
    if (len >= 1e-6) checkAxis(Math.abs(t0 * R20 - t2 * R00), eA0 * Q20 + eA2 * Q00 + eB1 * Q12 + eB2 * Q11, len);

    // uA1 x uB1
    len = Math.hypot(R01, R21);
    if (len >= 1e-6) checkAxis(Math.abs(t0 * R21 - t2 * R01), eA0 * Q21 + eA2 * Q01 + eB0 * Q12 + eB2 * Q10, len);

    // uA1 x uB2
    len = Math.hypot(R02, R22);
    if (len >= 1e-6) checkAxis(Math.abs(t0 * R22 - t2 * R02), eA0 * Q22 + eA2 * Q02 + eB0 * Q11 + eB1 * Q10, len);

    // uA2 x uB0
    len = Math.hypot(R00, R10);
    if (len >= 1e-6) checkAxis(Math.abs(t1 * R00 - t0 * R10), eA0 * Q10 + eA1 * Q00 + eB1 * Q22 + eB2 * Q21, len);

    // uA2 x uB1
    len = Math.hypot(R01, R11);
    if (len >= 1e-6) checkAxis(Math.abs(t1 * R01 - t0 * R11), eA0 * Q11 + eA1 * Q01 + eB0 * Q22 + eB2 * Q20, len);

    // uA2 x uB2
    len = Math.hypot(R02, R12);
    if (len >= 1e-6) checkAxis(Math.abs(t1 * R02 - t0 * R12), eA0 * Q12 + eA1 * Q02 + eB0 * Q21 + eB1 * Q20, len);

    // If maxSeparation > 1e-8 on any of the 15 axes, boxes are separated by maxSeparation
    if (maxSeparation > 1e-8) {
      return { overlap: false, distance: maxSeparation };
    }
    return {
      overlap: maxSeparation > -1e-8 ? false : true,
      distance: 0
    };
  }

  function separation(a, b) {
    // If both boxes are orthogonally axis-aligned (0/90/180/270 deg), preserve exact AABB distance and touching boundary semantics
    const isOrthoAligned = (box) => {
      if (!box.isOBB) return true;
      let usedAxes = 0;
      for (let i = 0; i < 3; i++) {
        const u = box.axes[i];
        let domIdx = -1;
        for (let k = 0; k < 3; k++) {
          const av = Math.abs(u[k]);
          if (Math.abs(av - 1) <= 1e-9) {
            if (domIdx !== -1) return false;
            domIdx = k;
          } else if (av > 1e-9) {
            return false;
          }
        }
        if (domIdx === -1 || (usedAxes & (1 << domIdx))) return false;
        usedAxes |= (1 << domIdx);
      }
      return usedAxes === 7;
    };

    if (isOrthoAligned(a) && isOrthoAligned(b)) {
      const aMin = a.min, aMax = a.max;
      const bMin = b.min, bMax = b.max;
      const overlap = aMin.every((v, i) => Math.min(aMax[i], bMax[i]) - Math.max(v, bMin[i]) > 1e-8);
      const distance = Math.hypot(
        Math.max(0, aMin[0] - bMax[0], bMin[0] - aMax[0]),
        Math.max(0, aMin[1] - bMax[1], bMin[1] - aMax[1]),
        Math.max(0, aMin[2] - bMax[2], bMin[2] - aMax[2])
      );
      return { distance, overlap };
    }

    return satTest(a, b);
  }

  // --- Wall Margins & Lid Locating Lip Clearance ---
  function wallMargin(b, d) {
    if (!b.isOBB) {
      return Math.min(b.min[0] + d.w / 2, d.w / 2 - b.max[0], b.min[2] + d.l / 2, d.l / 2 - b.max[2], b.min[1], d.top - b.max[1]);
    }
    let minMargin = Infinity;
    for (const [vx, vy, vz] of b.corners) {
      const mx = Math.min(vx + d.w / 2, d.w / 2 - vx);
      const mz = Math.min(vz + d.l / 2, d.l / 2 - vz);
      const myBottom = vy;
      const myTop = d.top - vy;
      const m = Math.min(mx, mz, myBottom, myTop);
      if (m < minMargin) minMargin = m;
    }
    return minMargin;
  }

  function checkLidLocatingLip(b, d) {
    const lipWidth = d.lipWidth ?? 2;
    const lipDepth = d.lipDepth ?? 2;
    if (!Number.isFinite(lipWidth) || !Number.isFinite(lipDepth) || lipWidth <= 0 || lipDepth <= 0) {
      return { interferes: false, excess: 0 };
    }
    const band = Math.max(0.5, lipWidth + 0.5);
    const perimeterX = d.w / 2 - band;
    const perimeterZ = d.l / 2 - band;
    const loweredCeiling = d.top - lipDepth;
    const obbB = b.isOBB ? b : obb(
      b.id || "box",
      [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2],
      [(b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2],
      [0, 0, 0]
    );

    // 4 perimeter lip OBBs spanning y in [loweredCeiling, d.top]
    if (obbB.max[1] <= loweredCeiling + 1e-8) {
      return { interferes: false, excess: 0 };
    }
    const midY = (loweredCeiling + d.top) / 2;
    const halfY = Math.max(1e-7, lipDepth / 2);
    const halfBand = Math.max(1e-7, band / 2);
    const identityAxes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const lipStrips = [
      buildObbFromAxes("lip-neg-x", [-d.w / 2 + halfBand, midY, 0], [halfBand, halfY, d.l / 2], identityAxes, [0, 0, 0], {}, 1e-7),
      buildObbFromAxes("lip-pos-x", [d.w / 2 - halfBand, midY, 0], [halfBand, halfY, d.l / 2], identityAxes, [0, 0, 0], {}, 1e-7),
      buildObbFromAxes("lip-neg-z", [0, midY, -d.l / 2 + halfBand], [Math.max(1e-7, perimeterX), halfY, halfBand], identityAxes, [0, 0, 0], {}, 1e-7),
      buildObbFromAxes("lip-pos-z", [0, midY, d.l / 2 - halfBand], [Math.max(1e-7, perimeterX), halfY, halfBand], identityAxes, [0, 0, 0], {}, 1e-7)
    ];

    for (const lip of lipStrips) {
      if (satTest(obbB, lip).overlap) {
        const cornerExcess = obbB.corners.reduce((mx, [vx, vy, vz]) => {
          if (Math.abs(vx) > perimeterX || Math.abs(vz) > perimeterZ) {
            return Math.max(mx, vy - loweredCeiling);
          }
          return mx;
        }, 0);
        const topExcess = Math.max(0, obbB.max[1] - loweredCeiling);
        return {
          interferes: true,
          excess: cornerExcess > 0 ? cornerExcess : topExcess,
          ceiling: loweredCeiling
        };
      }
    }
    return { interferes: false, excess: 0 };
  }

  function checkPlugWallAperture(ko, d, p) {
    const m = wallMargin(ko, d);
    if (m >= -1e-8) {
      return { valid: true, margin: m };
    }

    const corners = ko.corners;
    const breachesNegX = corners.some(v => v[0] < -d.w / 2 - 1e-8);
    const breachesPosX = corners.some(v => v[0] > d.w / 2 + 1e-8);
    const breachesNegZ = corners.some(v => v[2] < -d.l / 2 - 1e-8);
    const breachesFloor = corners.some(v => v[1] < -1e-8);
    const breachesCeiling = corners.some(v => v[1] > d.top + 1e-8);
    const breachesPosZ = corners.some(v => v[2] > d.l / 2 + 1e-8);

    if (breachesNegX || breachesPosX || breachesNegZ || breachesFloor || breachesCeiling || !breachesPosZ) {
      return {
        valid: false,
        reason: "no_cutout",
        message: "Connector insertion blocked by enclosure wall (no port cutout)",
        margin: m
      };
    }

    const mech = mechanicalSettings(p);
    if (!mech.port) {
      return {
        valid: false,
        reason: "port_disabled",
        message: "Connector insertion blocked by enclosure wall (no port cutout)",
        margin: m
      };
    }

    const wallThickness = typeof p?.wall === "number" && Number.isFinite(p.wall) ? p.wall : (d.wall ?? 2);
    const portMinX = mech.portOffset - mech.portWidth / 2;
    const portMaxX = mech.portOffset + mech.portWidth / 2;
    const portMinY = mech.portBottom - wallThickness;
    const portMaxY = mech.portBottom - wallThickness + mech.portHeight;

    for (const [vx, vy, vz] of corners) {
      if (vz >= d.l / 2 - 1e-8) {
        if (vx < portMinX - 1e-8 || vx > portMaxX + 1e-8 || vy < portMinY - 1e-8 || vy > portMaxY + 1e-8) {
          return {
            valid: false,
            reason: "exceeds_aperture",
            message: "Connector insertion blocked by enclosure wall (no port cutout)",
            margin: m
          };
        }
      }
    }

    const edgeIndices = [
      [0, 1], [2, 3], [4, 5], [6, 7],
      [0, 2], [1, 3], [4, 6], [5, 7],
      [0, 4], [1, 5], [2, 6], [3, 7]
    ];
    const zPlane = d.l / 2;
    for (const [i1, i2] of edgeIndices) {
      const v1 = corners[i1], v2 = corners[i2];
      const z1 = v1[2], z2 = v2[2];
      if ((z1 < zPlane && z2 > zPlane) || (z1 > zPlane && z2 < zPlane)) {
        const t = (zPlane - z1) / (z2 - z1);
        const ix = v1[0] + t * (v2[0] - v1[0]);
        const iy = v1[1] + t * (v2[1] - v1[1]);
        if (ix < portMinX - 1e-8 || ix > portMaxX + 1e-8 || iy < portMinY - 1e-8 || iy > portMaxY + 1e-8) {
          return {
            valid: false,
            reason: "exceeds_aperture",
            message: "Connector insertion blocked by enclosure wall (no port cutout)",
            margin: m
          };
        }
      }
    }

    return { valid: true, margin: m };
  }

  // --- Parametric Keep-Out Zones ---
  function getKeepoutsFromSnap(itemKeepouts, componentOBB, compIdOverride) {
    const keepouts = [];
    if (!_isArray(itemKeepouts) || itemKeepouts.length === 0) return keepouts;
    const compId = compIdOverride !== undefined ? compIdOverride : ownGet(componentOBB, "id");
    const compCenter = _readFiniteVec3(ownGet(componentOBB, "center"), false);
    if (!compCenter) throw Error(`${compId}: invalid OBB center.`);
    const [u0, u1, u2] = _validateUnitAxes(ownGet(componentOBB, "axes"), compId);
    const koLimit = Math.min(itemKeepouts.length, 50);
    for (let i = 0; i < koLimit; i++) {
      const ko = itemKeepouts[i];
      if (!isPlainObj(ko)) continue;
      const type = ownGet(ko, "type") || "generic";
      const size = ownGet(ko, "size") || [10, 6, 8];
      const offset = ownGet(ko, "offset") || [0, 0, 0];
      const rot = ownGet(ko, "rotation") || [0, 0, 0];
      const dir = ownGet(ko, "direction") || [0, 0, 1];

      // Transform local keepout offset to world coordinates
      const worldCenter = [
        compCenter[0] + offset[0] * u0[0] + offset[1] * u1[0] + offset[2] * u2[0],
        compCenter[1] + offset[0] * u0[1] + offset[1] * u1[1] + offset[2] * u2[1],
        compCenter[2] + offset[0] * u0[2] + offset[1] * u1[2] + offset[2] * u2[2]
      ];

      // Compose world orientation R_world = R_component * R_keepout
      const worldAxes = mulMat3([u0, u1, u2], eulerToMatrix(rot));
      const worldRot = matrixToEulerDeg(worldAxes);
      const koOBB = buildObbFromAxes(
        `${compId}:${ownGet(ko, "id") || type}`,
        worldCenter,
        [size[0] / 2, size[1] / 2, size[2] / 2],
        worldAxes,
        worldRot,
        { parentId: compId, type, direction: dir }
      );
      keepouts.push(koOBB);
    }

    return keepouts;
  }

  function getKeepouts(item, componentOBB, d) {
    const obbId = (componentOBB && typeof componentOBB === "object") ? ownGet(componentOBB, "id") : "component";
    const compId = obbId !== undefined ? obbId : "component";
    const plRaw = (item && typeof item === "object") ? ownGet(item, "placement") : undefined;
    const pl = isPlainObj(plRaw) ? plRaw : null;
    const plKoRaw = pl ? ownGet(pl, "keepouts") : undefined;
    const ownKoRaw = (item && typeof item === "object") ? ownGet(item, "keepouts") : undefined;
    const plKeepouts = plKoRaw !== undefined ? snapshotKeepoutsArray(plKoRaw, compId + ".placement") : null;
    const ownKeepouts = ownKoRaw !== undefined ? snapshotKeepoutsArray(ownKoRaw, compId) : null;
    const itemKeepouts = (plKeepouts && plKeepouts.length > 0)
      ? plKeepouts
      : (ownKeepouts && ownKeepouts.length > 0 ? ownKeepouts : (plKeepouts || ownKeepouts || []));
    return getKeepoutsFromSnap(itemKeepouts, componentOBB, obbId);
  }

  function board(p, d) {
    const obbBoard = box("ESP32 board envelope", 0, 0, d.boardLift, p.boardWidth, p.boardLength, d.boardHeight);
    obbBoard.keepouts = [];

    const pcbY = d.boardLift + 0.8;
    const l = p.boardLength;
    const w = p.boardWidth;

    // ESP32 USB connector plug keepout (faces +Z towards front wall)
    if (d.enableBoardKeepouts) {
      obbBoard.keepouts.push(
        obb(
          "ESP32:usb-plug",
          [0, pcbY + 2.6, l * 0.43 + 7.5],
          [6, 4, 7.5],
          [0, 0, 0],
          { parentId: "ESP32 board envelope", type: "plug", direction: [0, 0, 1] }
        )
      );
    }

    // ESP32 PCB Antenna RF Keepout (at -Z towards back wall)
    if (d.enableRfKeepout) {
      obbBoard.keepouts.push(
        obb(
          "ESP32:rf-antenna",
          [0, pcbY + 2, -l * 0.41 - 4],
          [w * 0.45, 6, 7.5],
          [0, 0, 0],
          { parentId: "ESP32 board envelope", type: "rf" }
        )
      );
    }

    // Voltage regulator thermal keepout
    if (d.enableThermalKeepout) {
      obbBoard.keepouts.push(
        obb(
          "ESP32:regulator-thermal",
          [-w * 0.2, pcbY + 3.5, l * 0.18],
          [4, 4, 4],
          [0, 0, 0],
          { parentId: "ESP32 board envelope", type: "thermal" }
        )
      );
    }

    return obbBoard;
  }

  // --- Full System Inspection ---
  function inspect(p) {
    const { d, bw, bl, mech } = readBoundsAndMech(p);
    const partsRaw = ownGet(p, "parts");
    if (!_isArray(partsRaw)) {
      throw Error("Invalid project parts.");
    }
    assertDenseBoundedArray(partsRaw);
    const pSnapForBoard = { boardWidth: bw, boardLength: bl, wall: d.wall, mechanical: mech };
    const espBoard = board(pSnapForBoard, d);
    const boxes = [espBoard];
    const keepouts = [...(espBoard.keepouts || [])];
    const findings = [];
    const excluded = [];
    const seenIds = new Set();

    for (let i = 0; i < partsRaw.length; i++) {
      const snap = snapshotPart(partsRaw[i]);
      const { obb: b, v } = componentFromSnap(snap);
      if (seenIds.has(b.id)) throw Error("Duplicate part id '" + b.id + "'.");
      seenIds.add(b.id);
      if (v.inside) {
        boxes.push(b);
        const itemKeepouts = getKeepoutsFromSnap(v.keepouts, b);
        keepouts.push(...itemKeepouts);
      } else {
        excluded.push(b.id);
      }
    }

    // 1. Wall and Ceiling Clearance
    for (const b of boxes) {
      const m = wallMargin(b, d);
      if (m < -1e-8) {
        findings.push({
          severity: "error",
          a: b.id,
          message: "Outside usable interior by " + (-m).toFixed(2) + " mm",
          margin: m
        });
      } else if (m + 1e-8 < d.gap) {
        findings.push({
          severity: "warning",
          a: b.id,
          message: "Wall/floor/lid clearance " + m.toFixed(2) + " mm below target " + d.gap + " mm",
          margin: m
        });
      }

      // Lid locating lip perimeter check
      if (b.id !== "ESP32 board envelope") {
        const lip = checkLidLocatingLip(b, d);
        if (lip.interferes) {
          findings.push({
            severity: "error",
            a: b.id,
            message: `Lid locating lip interference: exceeds lowered perimeter clearance by ${lip.excess.toFixed(2)} mm`,
            margin: -lip.excess
          });
        }
        // Upper-deck PCB overhang warning
        if (b.min[1] >= d.boardLift + d.boardHeight - 1e-6) {
          const halfBw = bw / 2;
          const halfBl = bl / 2;
          let maxOverhang = 0;
          const pts = b.isOBB ? b.corners : [[b.min[0], b.min[1], b.min[2]], [b.max[0], b.min[1], b.max[2]]];
          for (const pt of pts) {
            const ox = Math.abs(pt[0]) - halfBw;
            const oz = Math.abs(pt[2]) - halfBl;
            if (ox > maxOverhang) maxOverhang = ox;
            if (oz > maxOverhang) maxOverhang = oz;
          }
          if (maxOverhang > 1e-6) {
            findings.push({
              severity: "warning",
              a: b.id,
              message: "Upper-deck placement overhangs ESP32 PCB footprint without mechanical support",
              margin: -maxOverhang
            });
          }
        }
      }
    }

    // 2. Solid Body Pairwise Interference (3D OBB SAT)
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const s = separation(a, b);
        if (s.overlap) {
          findings.push({
            severity: "error",
            a: a.id,
            b: b.id,
            message: "Envelope interference",
            margin: 0
          });
        } else if (s.distance + 1e-8 < d.gap) {
          findings.push({
            severity: "warning",
            a: a.id,
            b: b.id,
            message: "Component clearance " + s.distance.toFixed(2) + " mm below target " + d.gap + " mm",
            margin: s.distance
          });
        }
      }
    }

    // 3. Keep-Out Zone Violations
    for (const ko of keepouts) {
      const parentId = ko.metadata?.parentId;
      const type = ko.metadata?.type;

      // Check keep-out against other solid component bodies
      for (const b of boxes) {
        if (b.id === parentId) continue;
        const s = separation(ko, b);
        if (s.overlap) {
          if (type === "plug") {
            findings.push({
              severity: "error",
              a: parentId,
              b: b.id,
              message: `Connector insertion path obstructed by ${b.id}`,
              margin: 0
            });
          } else if (type === "rf") {
            findings.push({
              severity: "warning",
              a: parentId,
              b: b.id,
              message: `RF antenna keep-out violation by ${b.id}`,
              margin: 0
            });
          } else if (type === "thermal") {
            findings.push({
              severity: "warning",
              a: parentId,
              b: b.id,
              message: `Thermal dissipation keep-out violation by ${b.id}`,
              margin: 0
            });
          } else if (type === "bend") {
            findings.push({
              severity: "warning",
              a: parentId,
              b: b.id,
              message: `Cable bend keep-out obstructed by ${b.id}`,
              margin: 0
            });
          }
        }
      }

      // Check plug insertion keep-outs against enclosure perimeter walls and port cutout aperture
      if (type === "plug") {
        const m = wallMargin(ko, d);
        if (m < -1e-8) {
          const aperture = checkPlugWallAperture(ko, d, pSnapForBoard);
          if (!aperture.valid) {
            findings.push({
              severity: "error",
              a: parentId,
              message: `Connector insertion blocked by enclosure wall (no port cutout)`,
              margin: m
            });
          }
        }
      }
    }

    return {
      dimensions: d,
      boxes,
      keepouts,
      excluded,
      findings,
      pass: findings.length === 0,
      scope: "3D Oriented Bounding Box (OBB) SAT interference, lid lip clearance, and parametric keep-out zones."
    };
  }

  // --- Multi-Angle Deterministic Auto-Placement ---
  function pack(p) {
    if (!isPlainObj(p)) throw Error("Invalid project definition.");
    const clonePartOnce = (rawItem) => {
      if (!isPlainObj(rawItem)) throw Error("Invalid part entry: expected a plain object.");
      const idVal = ownGet(rawItem, "id");
      if (typeof idVal !== "string" || idVal.trim().length === 0) {
        throw Error("Invalid part id: expected non-empty string.");
      }
      const partId = idVal;
      const out = { id: partId };
      for (const k of _keys(rawItem)) {
        if (k === "id" || k === "__proto__" || k === "constructor" || k === "prototype") continue;
        const val = rawItem[k];
        if (k === "keepouts") {
          if (val !== undefined) out.keepouts = snapshotKeepoutsArray(val, partId);
        } else if (k === "placement") {
          if (val !== undefined && !isPlainObj(val)) throw Error(partId + ": invalid placement: expected a plain object.");
          if (val !== undefined) {
            const plOut = {};
            for (const pk of _keys(val)) {
              if (pk === "__proto__" || pk === "constructor" || pk === "prototype") continue;
              const pv = val[pk];
              if (pk === "keepouts") {
                if (pv !== undefined) plOut.keepouts = snapshotKeepoutsArray(pv, partId + ".placement");
              } else if (pk === "rotation") {
                if (pv !== undefined) {
                  const rv = _readFiniteVec3(pv, false);
                  if (!rv) throw Error(partId + ": invalid placement.rotation: expected array of 3 finite numbers.");
                  plOut.rotation = rv;
                }
              } else if (pk === "yaw") {
                if (pv !== undefined && (typeof pv !== "number" || !Number.isFinite(pv))) {
                  throw Error(partId + ": invalid placement.yaw: expected finite number.");
                }
                if (pv !== undefined) plOut.yaw = pv;
              } else {
                plOut[pk] = safeClone(pv);
              }
            }
            out.placement = plOut;
          }
        } else {
          out[k] = safeClone(val);
        }
      }
      return out;
    };

    const result = {};
    let hasParts = false;
    for (const key of _keys(p)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const val = p[key];
      if (key === "layoutSettings") {
        if (val !== undefined && !isPlainObj(val)) throw Error("Invalid layoutSettings: expected a plain object.");
        result.layoutSettings = safeClone(val);
      } else if (key === "mechanical") {
        if (val !== undefined && !isPlainObj(val)) throw Error("Invalid mechanical: expected a plain object.");
        result.mechanical = safeClone(val);
      } else if (key === "parts") {
        if (!_isArray(val)) throw Error("Invalid project parts.");
        assertDenseBoundedArray(val);
        const clonedParts = new Array(val.length);
        const seenIds = new Set();
        for (let i = 0; i < val.length; i++) {
          const clonedItem = clonePartOnce(val[i]);
          if (seenIds.has(clonedItem.id)) throw Error("Duplicate part id '" + clonedItem.id + "'.");
          seenIds.add(clonedItem.id);
          clonedParts[i] = clonedItem;
        }
        result.parts = clonedParts;
        hasParts = true;
      } else {
        result[key] = safeClone(val);
      }
    }
    if (!hasParts) throw Error("Invalid project parts.");

    const d = bounds(result);
    const espBoard = board(result, d);
    const placedBoxes = [espBoard];
    const placedKeepouts = [...(espBoard.keepouts || [])];
    const unplaced = [];

    // Pre-validate all components
    for (const item of result.parts) component(item);

    // Sort unplaced parts by volume descending, breaking ties by id
    const items = result.parts
      .filter(x => get(x).inside)
      .sort((a, b) => {
        const x = get(a), y = get(b);
        return y.w * y.l * y.h - x.w * x.l * x.h || String(a.id || "").localeCompare(String(b.id || ""));
      });

    for (const item of items) {
      const q = get(item);
      let best = null;

      // Evaluate 4 orthogonal yaw angles: 0, 90, 180, 270
      const angles = [0, 90, 180, 270];

      const upperY = d.boardLift + d.boardHeight + d.gap;
      const yPlanes = (upperY > d.gap + 1e-6 && upperY < d.top) ? [d.gap, upperY] : [d.gap];

      for (const y of yPlanes) {
        for (const yaw of angles) {
          const turn = yaw === 90 || yaw === 270;
          const w = turn ? q.l : q.w;
          const l = turn ? q.w : q.l;

          // Skip if component exceeds usable interior height
          if (y + q.h + d.gap > d.top + 1e-8) continue;

          const onUpperDeck = y > d.gap + 1e-6;
          const minX = onUpperDeck ? Math.max(-d.w / 2 + w / 2 + d.gap, -result.boardWidth / 2 + w / 2) : (-d.w / 2 + w / 2 + d.gap);
          const maxX = onUpperDeck ? Math.min(d.w / 2 - w / 2 - d.gap, result.boardWidth / 2 - w / 2) : (d.w / 2 - w / 2 - d.gap);
          const minZ = onUpperDeck ? Math.max(-d.l / 2 + l / 2 + d.gap, -result.boardLength / 2 + l / 2) : (-d.l / 2 + l / 2 + d.gap);
          const maxZ = onUpperDeck ? Math.min(d.l / 2 - l / 2 - d.gap, result.boardLength / 2 - l / 2) : (d.l / 2 - l / 2 - d.gap);
          if (minX > maxX + 1e-8 || minZ > maxZ + 1e-8) continue;

          // Search 1 mm grid
          for (let z = minZ; z <= maxZ + 1e-8; z += 1) {
            for (let x = minX; x <= maxX + 1e-8; x += 1) {
              const candidateOBB = obb(
                item.id,
                [x, y + q.h / 2, z],
                [q.w / 2, q.h / 2, q.l / 2],
                [0, yaw, 0],
                { type: item.type }
              );

              // 1. Lid locating lip check
              const lip = checkLidLocatingLip(candidateOBB, d);
              if (lip.interferes) continue;

              // 2. Collision with placed solid bodies
              const solidCollision = placedBoxes.some(placed => {
                const s = separation(placed, candidateOBB);
                return s.overlap || s.distance + 1e-8 < d.gap;
              });
              if (solidCollision) continue;

              // 3. Keepouts evaluation
              const itemKeepouts = getKeepouts({ ...item, placement: { ...q, x, z, y, rotation: [0, yaw, 0] } }, candidateOBB, d);

              // Candidate must not violate existing keep-outs
              const violatesPlacedKeepouts = placedKeepouts.some(ko => {
                const s = separation(ko, candidateOBB);
                return s.overlap;
              });
              if (violatesPlacedKeepouts) continue;

              // Candidate's own keep-outs must not violate placed boxes or walls
              let candidateKeepoutsValid = true;
              for (const ko of itemKeepouts) {
                const hitsSolid = placedBoxes.some(b => separation(ko, b).overlap);
                if (hitsSolid) {
                  candidateKeepoutsValid = false;
                  break;
                }
                if (ko.metadata?.type === "plug") {
                  const aperture = checkPlugWallAperture(ko, d, result);
                  if (!aperture.valid) {
                    candidateKeepoutsValid = false;
                    break;
                  }
                }
              }
              if (!candidateKeepoutsValid) continue;

              // Preference score: floor plane preferred, then distance from center
              const score = (y > d.gap + 1e-6 ? 1e6 : 0) + x * x + z * z;
              if (!best || score < best.score - 1e-8) {
                best = { x, z, y, yaw, turn, score, b: candidateOBB, keepouts: itemKeepouts };
              }
            }
          }
        }
      }

      if (best) {
        item.placement = {
          ...q,
          x: best.x,
          z: best.z,
          y: best.y,
          turn: best.turn,
          rotation: [0, best.yaw, 0],
          keepouts: (_isArray(q.keepouts) && q.keepouts.length > 0) ? q.keepouts : (_reflectApply(_propIsEnum, item, ["keepouts"]) && _isArray(item.keepouts) ? item.keepouts : [])
        };
        delete item.placement.yaw;
        placedBoxes.push(best.b);
        placedKeepouts.push(...best.keepouts);
      } else {
        unplaced.push(item.id);
        placedBoxes.push(component(item));
        placedKeepouts.push(...getKeepouts(item, component(item), d));
      }
    }

    return {
      project: result,
      unplaced,
      report: inspect(result)
    };
  }

  return {
    settings,
    mechanicalSettings,
    get,
    bounds,
    component,
    separation,
    satTest,
    obb,
    box,
    wallMargin,
    checkLidLocatingLip,
    checkPlugWallAperture,
    getKeepouts,
    inspect,
    pack
  };
})();

if (typeof module === "object") module.exports = FoundryLayout;
else globalThis.FoundryLayout = FoundryLayout;
