const EnclosureMesh=(function makeEnclosure(){
 let _utilTypes=null;if(typeof require==="function"){try{_utilTypes=require("node:util").types;}catch{}}
 const _reflectApply=Reflect.apply,_TypeError=TypeError,_getProto=Object.getPrototypeOf,_getOwnDesc=Object.getOwnPropertyDescriptor,_getOwnNames=Object.getOwnPropertyNames,_getOwnSyms=Object.getOwnPropertySymbols,_hasOwn=Object.prototype.hasOwnProperty,_propIsEnum=Object.prototype.propertyIsEnumerable,_objProto=Object.prototype,_ObjCtor=Object,_objToStr=Object.prototype.toString,_fnToStr=Function.prototype.toString,_isArray=Array.isArray,_isView=ArrayBuffer.isView;
 const _sc=typeof structuredClone==="function"?structuredClone:null,_clonedPlainProto=_sc?_getProto(_sc({})):null,_isError=typeof Error.isError==="function"?Error.isError:null,_subtle=typeof crypto==="object"&&crypto!==null?crypto.subtle:null,_promiseThen=typeof Promise==="function"&&Promise.prototype?Promise.prototype.then:null,_symSpecies=typeof Symbol==="function"?Symbol.species:null,_MessagePort=typeof MessagePort==="function"?MessagePort:null,_wasmModExports=(typeof WebAssembly==="object"&&WebAssembly!==null&&typeof WebAssembly.Module==="function"&&typeof WebAssembly.Module.exports==="function")?WebAssembly.Module.exports:null,_wasmModCtor=_wasmModExports?WebAssembly.Module:null,_inspectSym=Symbol.for("nodejs.util.inspect.custom");
 const _webIdlGetters=[],_platformGetters=[],_jsBuiltinGetters=[],_addG=(arr,C,k)=>{if(typeof C==="function"&&C.prototype){const d=_getOwnDesc(C.prototype,k);if(d&&typeof d.get==="function")arr.push(d.get);}};
 if(typeof Event==="function")_addG(_webIdlGetters,Event,"type");if(typeof AbortController==="function")_addG(_webIdlGetters,AbortController,"signal");if(typeof AbortSignal==="function")_addG(_webIdlGetters,AbortSignal,"aborted");if(typeof TextEncoder==="function")_addG(_webIdlGetters,TextEncoder,"encoding");if(typeof TextDecoder==="function")_addG(_webIdlGetters,TextDecoder,"encoding");if(typeof CompressionStream==="function")_addG(_webIdlGetters,CompressionStream,"readable");if(typeof DecompressionStream==="function")_addG(_webIdlGetters,DecompressionStream,"readable");if(typeof TextEncoderStream==="function")_addG(_webIdlGetters,TextEncoderStream,"encoding");if(typeof TextDecoderStream==="function")_addG(_webIdlGetters,TextDecoderStream,"encoding");if(typeof ByteLengthQueuingStrategy==="function")_addG(_webIdlGetters,ByteLengthQueuingStrategy,"highWaterMark");if(typeof CountQueuingStrategy==="function")_addG(_webIdlGetters,CountQueuingStrategy,"highWaterMark");
 if(typeof URL==="function")_addG(_platformGetters,URL,"href");if(typeof Blob==="function")_addG(_platformGetters,Blob,"size");if(typeof Request==="function")_addG(_platformGetters,Request,"url");if(typeof Response==="function")_addG(_platformGetters,Response,"status");if(typeof ReadableStream==="function")_addG(_platformGetters,ReadableStream,"locked");if(typeof WritableStream==="function")_addG(_platformGetters,WritableStream,"locked");if(typeof TransformStream==="function")_addG(_platformGetters,TransformStream,"readable");if(typeof MessageChannel==="function")_addG(_platformGetters,MessageChannel,"port1");if(typeof Intl==="object"&&Intl!==null)_addG(_platformGetters,Intl.Locale,"baseName");if(typeof WebAssembly==="object"&&WebAssembly!==null){_addG(_platformGetters,WebAssembly.Memory,"buffer");_addG(_platformGetters,WebAssembly.Table,"length");_addG(_platformGetters,WebAssembly.Global,"value");_addG(_platformGetters,WebAssembly.Instance,"exports");}
 _addG(_jsBuiltinGetters,RegExp,"source");_addG(_jsBuiltinGetters,Map,"size");_addG(_jsBuiltinGetters,Set,"size");_addG(_jsBuiltinGetters,ArrayBuffer,"byteLength");if(typeof SharedArrayBuffer==="function")_addG(_jsBuiltinGetters,SharedArrayBuffer,"byteLength");_addG(_jsBuiltinGetters,DataView,"byteLength");
 const _platformMethods=[],_jsBuiltinMethods=[],_addM=(arr,pr,k,a)=>{if(pr&&typeof pr[k]==="function")arr.push([pr[k],a]);};
 if(typeof WeakRef==="function")_addM(_platformMethods,WeakRef.prototype,"deref",[]);if(typeof FinalizationRegistry==="function")_addM(_platformMethods,FinalizationRegistry.prototype,"unregister",[{}]);if(typeof URLSearchParams==="function")_addM(_platformMethods,URLSearchParams.prototype,"has",[""]);if(typeof Headers==="function"){_addM(_platformMethods,Headers.prototype,"has",["x"]);_addM(_platformMethods,Headers.prototype,_inspectSym,[0,{}]);}if(typeof FormData==="function"){_addM(_platformMethods,FormData.prototype,"has",["x"]);_addM(_platformMethods,FormData.prototype,_inspectSym,[0,{}]);}if(typeof Intl==="object"&&Intl!==null){for(const k of ["DateTimeFormat","NumberFormat","Collator","PluralRules","RelativeTimeFormat","ListFormat","Segmenter","DisplayNames"])if(typeof Intl[k]==="function")_addM(_platformMethods,Intl[k].prototype,"resolvedOptions",[]);if(typeof Intl.Segmenter==="function"){try{_addM(_platformMethods,_getProto(new Intl.Segmenter().segment("")),"containing",[0]);}catch{}}}
 _addM(_jsBuiltinMethods,Date.prototype,"getTime",[]);_addM(_jsBuiltinMethods,WeakMap.prototype,"has",[null]);_addM(_jsBuiltinMethods,WeakSet.prototype,"has",[null]);_addM(_jsBuiltinMethods,Number.prototype,"valueOf",[]);_addM(_jsBuiltinMethods,String.prototype,"valueOf",[]);_addM(_jsBuiltinMethods,Boolean.prototype,"valueOf",[]);if(typeof BigInt==="function")_addM(_jsBuiltinMethods,BigInt.prototype,"valueOf",[]);_addM(_jsBuiltinMethods,Symbol.prototype,"valueOf",[]);
 const _noop=()=>{};
 const ownGet=(o,k)=>(o!=null&&_reflectApply(_propIsEnum,o,[k])?o[k]:undefined);
 let _nonPromisePlainMsg=null,_nonPromiseNullMsg=null;
 if(_promiseThen!==null){try{_reflectApply(_promiseThen,{},[_noop,_noop]);}catch(e){_nonPromisePlainMsg=e&&e.message;}try{_reflectApply(_promiseThen,Object.create(null),[_noop,_noop]);}catch(e){_nonPromiseNullMsg=e&&e.message;}}
 const _MessagePortProto=_MessagePort?_MessagePort.prototype:null,_mpBrandGetter=_MessagePortProto?((_getOwnDesc(_MessagePortProto,"onmessage")||{}).get||null):null,_isMessagePortVal=x=>{if(x===null||typeof x!=="object")return false;if(_reflectApply(_objToStr,x,[])==="[object MessagePort]")return true;if(_MessagePortProto&&_getProto(x)===_MessagePortProto)return true;if(_mpBrandGetter){try{_reflectApply(_mpBrandGetter,x,[]);return true;}catch{}}return false;};
 const _isMessageChannelLike=v=>{if(!_MessagePort||!_reflectApply(_hasOwn,v,["port1"])||!_reflectApply(_hasOwn,v,["port2"]))return false;const d1=_getOwnDesc(v,"port1"),d2=_getOwnDesc(v,"port2");return Boolean(d1&&"value" in d1&&d2&&"value" in d2&&_isMessagePortVal(d1.value)&&_isMessagePortVal(d2.value));};
 const _ctorCanHijackSpecies=C=>{if(C===null||(typeof C!=="object"&&typeof C!=="function"))return false;if(typeof C==="function")return true;if(_clonedPlainProto===null)return true;const cProto=_getProto(C);if(cProto!==null&&cProto!==_objProto)return true;if(_symSpecies!==null&&(_getOwnDesc(C,_symSpecies)!==undefined||(cProto===_objProto&&_getOwnDesc(_objProto,_symSpecies)!==undefined)))return true;if(_getOwnSyms(C).length>0)return true;if(!_isBoundedCloneable(C))return true;try{_sc(C);}catch{return true;}return false;};
 const _hasCapturedSlot=v=>{if(_isError!==null&&_isError(v))return true;if(_isMessageChannelLike(v))return true;if(_wasmModExports!==null){try{_reflectApply(_wasmModExports,_wasmModCtor,[v]);return true;}catch{}}for(let i=0;i<_platformGetters.length;i++){try{_reflectApply(_platformGetters[i],v,[]);return true;}catch{}}for(let i=0;i<_platformMethods.length;i++){try{_reflectApply(_platformMethods[i][0],v,_platformMethods[i][1]);return true;}catch{}}if(!_utilTypes){for(let i=0;i<_jsBuiltinGetters.length;i++){try{_reflectApply(_jsBuiltinGetters[i],v,[]);return true;}catch{}}for(let i=0;i<_jsBuiltinMethods.length;i++){try{_reflectApply(_jsBuiltinMethods[i][0],v,_jsBuiltinMethods[i][1]);return true;}catch{}}if(_promiseThen!==null){const cDesc=_getOwnDesc(v,"constructor");if(cDesc&&(!("value" in cDesc)||_ctorCanHijackSpecies(cDesc.value)))return true;const vProto=_getProto(v);if(!cDesc&&vProto!==null){const protoCtorDesc=_getOwnDesc(vProto,"constructor");if(!protoCtorDesc||!("value" in protoCtorDesc)||typeof protoCtorDesc.value!=="function")return true;if(vProto===_objProto){if(protoCtorDesc.value!==_ObjCtor)return true;}else if(!/^function Object\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr,protoCtorDesc.value,[])))return true;let cur=protoCtorDesc.value,depth=0;while(cur!==null){if(++depth>32)return true;if(_symSpecies!==null&&_getOwnDesc(cur,_symSpecies)!==undefined)return true;cur=_getProto(cur);}}try{const p=_reflectApply(_promiseThen,v,[_noop,_noop]);if(p&&typeof p.catch==="function")p.catch(_noop);return true;}catch(e){if(!(e instanceof _TypeError)||(cDesc&&"value" in cDesc&&_nonPromisePlainMsg!==null&&e&&e.message!==_nonPromisePlainMsg&&e&&e.message!==_nonPromiseNullMsg))return true;}}}return false;};
 const _isPlainProto=proto=>{if(proto===null||proto===Object.prototype)return true;if(_getProto(proto)!==null)return false;const hopDesc=_getOwnDesc(proto,"hasOwnProperty"),ctorDesc=_getOwnDesc(proto,"constructor");if(!hopDesc||hopDesc.enumerable||typeof hopDesc.value!=="function")return false;if(!ctorDesc||ctorDesc.enumerable||typeof ctorDesc.value!=="function")return false;const ctor=ctorDesc.value,pDesc=_getOwnDesc(ctor,"prototype");if(!pDesc||pDesc.value!==proto||pDesc.writable||pDesc.enumerable||pDesc.configurable)return false;const ctorNameDesc=_getOwnDesc(ctor,"name");if(!ctorNameDesc||!("value" in ctorNameDesc)||ctorNameDesc.value!=="Object")return false;const gopdDesc=_getOwnDesc(ctor,"getOwnPropertyDescriptor");if(!gopdDesc||!("value" in gopdDesc)||typeof gopdDesc.value!=="function")return false;if(!/^function Object\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr,ctor,[])))return false;if(!/^function hasOwnProperty\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr,hopDesc.value,[])))return false;if(!/^function getOwnPropertyDescriptor\(\)\s*\{\s*\[native code\]\s*\}$/.test(_reflectApply(_fnToStr,gopdDesc.value,[])))return false;return true;};
 const _isBoundedCloneable=root=>{const stack=[root],seen=new Set();let budget=256;while(stack.length>0){const cur=stack.pop();if(seen.has(cur))continue;if(--budget<0)return false;seen.add(cur);if(cur!==root){if(_getOwnSyms(cur).length>0)return false;if(!_isArray(cur)&&!_isPlainProto(_getProto(cur)))return false;}if(_isArray(cur)){const len=cur.length;if(len>256)return false;const names=_getOwnNames(cur);if(names.length<len+1||names.length>257)return false;for(let i=0;i<len;i++){const d=_getOwnDesc(cur,i);if(!d||!("value" in d))return false;const val=d.value;if(val!==null){const t=typeof val;if(t==="function"||t==="symbol")return false;if(t==="object"){if(_isView(val))return false;stack.push(val);}}}continue;}const ownNames=_getOwnNames(cur);if(ownNames.length>256)return false;for(let i=0;i<ownNames.length;i++){const d=_getOwnDesc(cur,ownNames[i]);if(!d||!("value" in d))return false;const val=d.value;if(val!==null){const t=typeof val;if(t==="function"||t==="symbol")return false;if(t==="object"){if(_isView(val))return false;stack.push(val);}}}}return true;};
 // Note: In pure browser JS without node:util.types, ECMAScript provides no non-invasive predicate to distinguish
 // an arbitrary Proxy or iterator/generator carrying any clone-throwing child (Proxy, functions, getters, >256 keys)
 // from a plain object, a port-deleted null-prototype Node MessageChannel has no internal slots, and pure-browser
 // mode rejects own function-valued constructor properties (never present in JSON) to prevent Promise species spoofing.
 const isPlainObj=v=>{if(v===null||typeof v!=="object")return false;try{if(_isArray(v)||_isView(v))return false;if(_getOwnSyms(v).length>0)return false;if(_reflectApply(_objToStr,v,[])!=="[object Object]")return false;if(!_isPlainProto(_getProto(v)))return false;if(_subtle!==null&&v===_subtle)return false;if(_utilTypes){if((typeof _utilTypes.isProxy==="function"&&_utilTypes.isProxy(v))||(typeof _utilTypes.isDate==="function"&&_utilTypes.isDate(v))||(typeof _utilTypes.isRegExp==="function"&&_utilTypes.isRegExp(v))||(typeof _utilTypes.isMap==="function"&&_utilTypes.isMap(v))||(typeof _utilTypes.isSet==="function"&&_utilTypes.isSet(v))||(typeof _utilTypes.isWeakMap==="function"&&_utilTypes.isWeakMap(v))||(typeof _utilTypes.isWeakSet==="function"&&_utilTypes.isWeakSet(v))||(typeof _utilTypes.isPromise==="function"&&_utilTypes.isPromise(v))||(typeof _utilTypes.isAnyArrayBuffer==="function"&&_utilTypes.isAnyArrayBuffer(v))||(typeof _utilTypes.isDataView==="function"&&_utilTypes.isDataView(v))||(typeof _utilTypes.isBoxedPrimitive==="function"&&_utilTypes.isBoxedPrimitive(v))||(typeof _utilTypes.isNativeError==="function"&&_utilTypes.isNativeError(v))||(typeof _utilTypes.isGeneratorObject==="function"&&_utilTypes.isGeneratorObject(v))||(typeof _utilTypes.isModuleNamespaceObject==="function"&&_utilTypes.isModuleNamespaceObject(v))||(typeof _utilTypes.isArgumentsObject==="function"&&_utilTypes.isArgumentsObject(v))||(typeof _utilTypes.isExternal==="function"&&_utilTypes.isExternal(v))||(typeof _utilTypes.isMapIterator==="function"&&_utilTypes.isMapIterator(v))||(typeof _utilTypes.isSetIterator==="function"&&_utilTypes.isSetIterator(v))||(typeof _utilTypes.isCryptoKey==="function"&&_utilTypes.isCryptoKey(v))||(typeof _utilTypes.isKeyObject==="function"&&_utilTypes.isKeyObject(v)))return false;}if(_isMessageChannelLike(v))return false;for(let i=0;i<_webIdlGetters.length;i++){try{_reflectApply(_webIdlGetters[i],v,[]);return false;}catch{}}if(_clonedPlainProto!==null&&_isBoundedCloneable(v)){try{const cloned=_sc(v);return _getProto(cloned)===_clonedPlainProto;}catch{const ownNames=_getOwnNames(v);let childThrew=false;for(let i=0;i<ownNames.length;i++){const d=_getOwnDesc(v,ownNames[i]);if(!d||!("value" in d))continue;try{_sc(d.value);}catch{childThrew=true;break;}}if(!childThrew)return false;}}if(_hasCapturedSlot(v))return false;return true;}catch{return false;}};
 const safeStr=v=>{try{return String(v);}catch{try{return _reflectApply(_objToStr,v,[]);}catch{return "[unstringifiable]";}}};
 const settingsFromMech=mechRaw=>{if(!isPlainObj(mechRaw))return {port:true,portWidth:12,portHeight:8,portBottom:4,portOffset:0,fit:.35};const out={port:true,portWidth:12,portHeight:8,portBottom:4,portOffset:0,fit:.35};for(const k of ["port","portWidth","portHeight","portBottom","portOffset","fit"]){if(_reflectApply(_propIsEnum,mechRaw,[k]))out[k]=mechRaw[k];}return out;};
 const settings=p=>settingsFromMech(ownGet(p,"mechanical"));
 const finite=(x,a,b)=>typeof x==="number"&&Number.isFinite(x)&&x>=a&&x<=b;
 const extractApertureDia=ap=>{if(typeof ap==="number")return ap;const d=ownGet(ap,"diameter");if(d!==undefined)return d;const w=ownGet(ap,"width");return w!==undefined?w:6;};
 function collectButtonApertures(p,w,l,mechOverride,partsOverride,baOverride,basOverride){
 const buttonApertures=[];
 const parts=partsOverride!==undefined?partsOverride:ownGet(p,"parts");
 const mech=mechOverride!==undefined?mechOverride:ownGet(p,"mechanical");
 if(_isArray(parts)){
   const pLimit=Math.min(parts.length,20);
   for(let i=0;i<pLimit;i++){
     if(!_reflectApply(_propIsEnum,parts,[i]))continue;
     const part=parts[i];
     if(!isPlainObj(part))continue;
     const pl=ownGet(part,"placement");
     if(ownGet(part,"type")==='button'&&isPlainObj(pl)&&ownGet(pl,"inside")){
       const pathInfo=ownGet(pl,"actuatorPath")||ownGet(pl,"aperture");
        if(pathInfo&&(isPlainObj(pathInfo)||(typeof pathInfo==='number'&&Number.isFinite(pathInfo)))){
          const dia=extractApertureDia(pathInfo);
          const rawPx=ownGet(pl,"x");
          const px=rawPx!==undefined?(typeof rawPx==='number'?rawPx:NaN):0;
          const rawPz=ownGet(pl,"z"),rawPy=ownGet(pl,"y");
          const pyRaw=rawPz!==undefined?rawPz:(rawPy!==undefined?rawPy:0);
          const py=typeof pyRaw==='number'?pyRaw:NaN;
          const apX=isPlainObj(pathInfo)?ownGet(pathInfo,"x"):undefined,apY=isPlainObj(pathInfo)?ownGet(pathInfo,"y"):undefined;
          const bx=apX!==undefined?(typeof apX==='number'?apX:NaN):(w/2+px);
          const by=apY!==undefined?(typeof apY==='number'?apY:NaN):(l/2+py);
          const rad=typeof dia==='number'?dia/2:NaN;
          buttonApertures.push({x1:bx-rad,x2:bx+rad,y1:by-rad,y2:by+rad,dia,id:ownGet(part,"id"),bx,by});
        }
      }
    }
  }
  const baSingle=baOverride!==undefined?baOverride:(isPlainObj(mech)?ownGet(mech,"buttonAperture"):undefined);
  if(baSingle!==undefined&&baSingle!==null){
    const ba=baSingle;
    if(isPlainObj(ba)||(typeof ba==='number'&&Number.isFinite(ba))){
      const dia=extractApertureDia(ba),rad=typeof dia==='number'?dia/2:NaN;
      const apX=isPlainObj(ba)?ownGet(ba,"x"):undefined,apY=isPlainObj(ba)?ownGet(ba,"y"):undefined;
      const bx=apX!==undefined?(typeof apX==='number'?apX:NaN):w/2,by=apY!==undefined?(typeof apY==='number'?apY:NaN):l/2;
      buttonApertures.push({x1:bx-rad,x2:bx+rad,y1:by-rad,y2:by+rad,dia,id:'mech-button',bx,by});
    }
  }
  const baArr=basOverride!==undefined?basOverride:(isPlainObj(mech)?ownGet(mech,"buttonApertures"):undefined);
  if(_isArray(baArr)){
    const baLimit=Math.min(baArr.length,20);
    for(let i=0;i<baLimit;i++){
      if(!_reflectApply(_propIsEnum,baArr,[i]))continue;
      const ba=baArr[i];
      if(!isPlainObj(ba)&&!(typeof ba==='number'&&Number.isFinite(ba)))continue;
      const dia=extractApertureDia(ba),rad=typeof dia==='number'?dia/2:NaN;
      const apX=isPlainObj(ba)?ownGet(ba,"x"):undefined,apY=isPlainObj(ba)?ownGet(ba,"y"):undefined;
      const bx=apX!==undefined?(typeof apX==='number'?apX:NaN):w/2,by=apY!==undefined?(typeof apY==='number'?apY:NaN):l/2;
      buttonApertures.push({x1:bx-rad,x2:bx+rad,y1:by-rad,y2:by+rad,dia,id:(isPlainObj(ba)&&ownGet(ba,"id"))||('mech-button-'+(i+1)),bx,by});
    }
  }
  return buttonApertures;}
  function validateMechanical(p){const errors=[];const snapshotAp=ap=>{if(!isPlainObj(ap))return ap;const out={};for(const k of ["id","diameter","width","x","y"]){if(_reflectApply(_propIsEnum,ap,[k]))out[k]=ap[k];}return out;};const validateApertureFields=(ap,label)=>{if(!isPlainObj(ap))return;const dVal=ownGet(ap,"diameter"),wVal=ownGet(ap,"width");if(dVal!==undefined&&(typeof dVal!=="number"||!Number.isFinite(dVal)||!(dVal>1e-4))){errors.push("Invalid "+label+".diameter: expected finite positive number > 0.0001 mm.");}if(wVal!==undefined&&(typeof wVal!=="number"||!Number.isFinite(wVal)||!(wVal>1e-4))){errors.push("Invalid "+label+".width: expected finite positive number > 0.0001 mm.");}if(dVal!==undefined&&wVal!==undefined&&typeof dVal==="number"&&typeof wVal==="number"&&Number.isFinite(dVal)&&Number.isFinite(wVal)&&Math.abs(dVal-wVal)>1e-4){errors.push("Invalid "+label+": conflicting diameter ("+dVal+") and width ("+wVal+").");}for(const ck of ["x","y"]){const cv=ownGet(ap,ck);if(cv!==undefined&&(typeof cv!=="number"||!Number.isFinite(cv))){errors.push("Invalid "+label+"."+ck+": expected finite number.");}}};if(!isPlainObj(p))return {ok:false,errors:["Invalid enclosure dimensions"]};const mechRaw=ownGet(p,"mechanical");const partsRaw=ownGet(p,"parts");const mechOk=mechRaw===undefined||isPlainObj(mechRaw);if(!mechOk){errors.push("Invalid mechanical: expected a plain object.");}const m=settingsFromMech(mechOk?mechRaw:undefined);if(typeof m.port!=="boolean")errors.push("mechanical.port must be boolean.");for(const [k,a,b] of [["portWidth",4,30],["portHeight",3,20],["portBottom",0,60],["portOffset",-40,40],["fit",.15,1]]){if(!finite(m[k],a,b))errors.push("Invalid mechanical."+k+": expected finite number between "+a+" and "+b+" mm.");}const mechBaRaw=(mechOk&&mechRaw!==undefined)?ownGet(mechRaw,"buttonAperture"):undefined;const mechBasRaw=(mechOk&&mechRaw!==undefined)?ownGet(mechRaw,"buttonApertures"):undefined;const mechBa=mechBaRaw!==undefined?snapshotAp(mechBaRaw):undefined;if(mechBa!==undefined&&mechBa!==null){if(!isPlainObj(mechBa)&&!(typeof mechBa==="number"&&Number.isFinite(mechBa)))errors.push("Invalid mechanical.buttonAperture: expected object or finite number.");else validateApertureFields(mechBa,"mechanical.buttonAperture");}const dualSecondaryAps=[];const partsSnap=_isArray(partsRaw)?[]:undefined;if(_isArray(partsRaw)){if(partsRaw.length>20)errors.push("Project parts must be an array with 0 to 20 components.");const pLimit=Math.min(partsRaw.length,20);for(let i=0;i<pLimit;i++){if(!_reflectApply(_propIsEnum,partsRaw,[i])){errors.push("Invalid parts entry at index "+i+": expected plain object.");partsSnap.push(undefined);continue;}const part=partsRaw[i];if(!isPlainObj(part)){errors.push("Invalid parts entry at index "+i+": expected plain object.");partsSnap.push(undefined);continue;}const rawPid=ownGet(part,"id"),pid=safeStr(rawPid!==undefined?rawPid:i);const partType=ownGet(part,"type");const pl=ownGet(part,"placement");if(pl!==undefined&&!isPlainObj(pl)){errors.push("Invalid part.placement for '"+pid+"': expected plain object.");partsSnap.push({id:rawPid,type:partType,placement:undefined});continue;}if(partType==="button"&&isPlainObj(pl)){const plSnap={};const insideVal=ownGet(pl,"inside");if(_reflectApply(_propIsEnum,pl,["inside"])||insideVal!==undefined)plSnap.inside=insideVal;if(insideVal){for(const coord of ["x","y","z"]){if(_reflectApply(_propIsEnum,pl,[coord])){const cv=pl[coord];plSnap[coord]=cv;if(cv!==undefined&&(typeof cv!=="number"||!Number.isFinite(cv))){errors.push("Invalid part.placement."+coord+" for button '"+pid+"': expected finite number.");}}}const apPrimRaw=ownGet(pl,"actuatorPath"),apSecRaw=ownGet(pl,"aperture");const apPrim=apPrimRaw!==undefined?snapshotAp(apPrimRaw):undefined;const apSec=apSecRaw!==undefined?snapshotAp(apSecRaw):undefined;if(apPrim!==undefined)plSnap.actuatorPath=apPrim;if(apSec!==undefined)plSnap.aperture=apSec;for(const [field,pv] of [["actuatorPath",apPrim],["aperture",apSec]]){if(pv!==undefined&&pv!==null&&pv!==false){if(!isPlainObj(pv)&&!(typeof pv==="number"&&Number.isFinite(pv)&&pv>1e-4))errors.push("Invalid part.placement."+field+" for button '"+pid+"': expected object or finite positive number > 0.0001 mm.");else validateApertureFields(pv,"part.placement."+field+" for button '"+pid+"'");}}if(apPrim&&apSec&&(isPlainObj(apSec)||(typeof apSec==="number"&&Number.isFinite(apSec)))){dualSecondaryAps.push({pl:plSnap,pid,prim:apPrim,ap:apSec});}}partsSnap.push({id:rawPid,type:partType,placement:plSnap});}else{partsSnap.push({id:rawPid,type:partType,placement:undefined});}}}const mechBasSnap=_isArray(mechBasRaw)?[]:null;if(mechBasRaw!==undefined&&mechBasRaw!==null){if(!_isArray(mechBasRaw)){errors.push("Invalid mechanical.buttonApertures: expected array.");}else{if(mechBasRaw.length>20)errors.push("Invalid mechanical.buttonApertures: exceeds maximum allowed limit of 20 entries.");const seenIds=new Set();const limit=Math.min(mechBasRaw.length,20);for(let i=0;i<limit;i++){if(!_reflectApply(_propIsEnum,mechBasRaw,[i])){errors.push("Invalid mechanical.buttonApertures entry at index "+i+": expected object or finite number.");mechBasSnap.push(undefined);continue;}const ba=snapshotAp(mechBasRaw[i]);mechBasSnap.push(ba);if(!isPlainObj(ba)&&!(typeof ba==="number"&&Number.isFinite(ba)))errors.push("Invalid mechanical.buttonApertures entry at index "+i+": expected object or finite number.");else{validateApertureFields(ba,"mechanical.buttonApertures["+i+"]");const baId=isPlainObj(ba)?ownGet(ba,"id"):undefined;if(typeof baId==="string"&&baId.trim().length>0){const nid=baId.trim();if(seenIds.has(nid))errors.push("Duplicate mechanical.buttonApertures id '"+safeStr(nid)+"'.");else seenIds.add(nid);}}}}}const bw=ownGet(p,"boardWidth"),bl=ownGet(p,"boardLength"),cl=ownGet(p,"clearance"),wl=ownGet(p,"wall"),ht=ownGet(p,"height");const dimsOk=finite(bw,15,100)&&finite(bl,20,150)&&finite(cl,3,30)&&finite(wl,1.2,5)&&finite(ht,12,70);if(!dimsOk){errors.push("Invalid enclosure dimensions");}const eps=1e-4,t=dimsOk?wl:0,w=dimsOk?bw+2*(cl+t):0,l=dimsOk?bl+2*(cl+t):0,aps=collectButtonApertures(p,w,l,m,partsSnap||[],mechBa===undefined?null:mechBa,mechBasSnap);for(const ap of aps){const apId=safeStr(ap.id);if(typeof ap.dia!=="number"||!Number.isFinite(ap.dia)||!(ap.dia>eps)||typeof ap.x1!=="number"||!Number.isFinite(ap.x1)||typeof ap.x2!=="number"||!Number.isFinite(ap.x2)||typeof ap.y1!=="number"||!Number.isFinite(ap.y1)||typeof ap.y2!=="number"||!Number.isFinite(ap.y2)||!(ap.x2-ap.x1>eps)||!(ap.y2-ap.y1>eps)){errors.push("buttonAperture '"+apId+"' must have finite coordinates and a finite positive diameter > "+eps+" mm (got "+safeStr(ap.dia)+").");}}if(m.port&&dimsOk&&errors.length===0){const h=ht,x=w/2+m.portOffset-m.portWidth/2,z=m.portBottom;if(x<t+1||x+m.portWidth>w-t-1||z<t+1||z+m.portHeight>h-1)errors.push("Port opening must leave at least 1 mm of material beyond the floor, side walls and rim (check mechanical.portBottom, portHeight, portWidth, portOffset).");}if(dimsOk){const secRects=[];if(finite(m.fit,.15,1)){const a=t+m.fit,b=w-a,c=l-a,lip=Math.min(1.5,t),minX=a+lip+eps,maxX=b-lip-eps,minY=a+lip+eps,maxY=c-lip-eps;for(const ap of aps){const apId=safeStr(ap.id);if(typeof ap.x1!=="number"||!Number.isFinite(ap.x1)||typeof ap.x2!=="number"||!Number.isFinite(ap.x2)||typeof ap.y1!=="number"||!Number.isFinite(ap.y1)||typeof ap.y2!=="number"||!Number.isFinite(ap.y2)||ap.x1<minX||ap.x2>maxX||ap.y1<minY||ap.y2>maxY){errors.push("buttonAperture '"+apId+"' must stay strictly inside inner lid cavity ["+minX.toFixed(4)+", "+maxX.toFixed(4)+"] x ["+minY.toFixed(4)+", "+maxY.toFixed(4)+"] mm without intersecting or corner-pinching the lid locating lip.");}}for(const {pl,pid,prim,ap} of dualSecondaryAps){const dia=extractApertureDia(ap),primDia=extractApertureDia(prim),rad=typeof dia==="number"?dia/2:NaN,rawPx=ownGet(pl,"x"),px=rawPx!==undefined?(typeof rawPx==="number"?rawPx:NaN):0,rawPz=ownGet(pl,"z"),rawPy=ownGet(pl,"y"),pyRaw=rawPz!==undefined?rawPz:(rawPy!==undefined?rawPy:0),py=typeof pyRaw==="number"?pyRaw:NaN,primX=isPlainObj(prim)?ownGet(prim,"x"):undefined,primY=isPlainObj(prim)?ownGet(prim,"y"):undefined,apX=isPlainObj(ap)?ownGet(ap,"x"):undefined,apY=isPlainObj(ap)?ownGet(ap,"y"):undefined,primBx=primX!==undefined?(typeof primX==="number"?primX:NaN):(w/2+px),primBy=primY!==undefined?(typeof primY==="number"?primY:NaN):(l/2+py),bx=apX!==undefined?(typeof apX==="number"?apX:NaN):(w/2+px),by=apY!==undefined?(typeof apY==="number"?apY:NaN):(l/2+py),x1=bx-rad,x2=bx+rad,y1=by-rad,y2=by+rad;if(typeof dia!=="number"||!Number.isFinite(dia)||!(dia>eps)||!Number.isFinite(x1)||!Number.isFinite(x2)||!Number.isFinite(y1)||!Number.isFinite(y2)||x1<minX||x2>maxX||y1<minY||y2>maxY){errors.push("part.placement.aperture for button '"+pid+"' must stay strictly inside inner lid cavity ["+minX.toFixed(4)+", "+maxX.toFixed(4)+"] x ["+minY.toFixed(4)+", "+maxY.toFixed(4)+"] mm with diameter > "+eps+" mm.");}else if(Math.abs(primDia-dia)>eps||Math.abs(primBx-bx)>eps||Math.abs(primBy-by)>eps){errors.push("Conflicting part.placement.actuatorPath and part.placement.aperture for button '"+pid+"': resolved (x, y, diameter) must match within 0.0001 mm.");}else{secRects.push({id:pid,x1,x2,y1,y2});}}}for(let i=0;i<aps.length;i++){for(let j=i+1;j<aps.length;j++){const a1=aps[i],a2=aps[j];if(a1.x1<=a2.x2+eps&&a1.x2>=a2.x1-eps&&a1.y1<=a2.y2+eps&&a1.y2>=a2.y1-eps){errors.push("Non-manifold pinch or overlapping buttonApertures detected between '"+safeStr(a1.id)+"' and '"+safeStr(a2.id)+"': apertures must maintain positive separation (> 0.0001 mm).");}}}for(const sr of secRects){for(const ap of aps){if(safeStr(ap.id)===sr.id)continue;if(sr.x1<=ap.x2+eps&&sr.x2>=ap.x1-eps&&sr.y1<=ap.y2+eps&&sr.y2>=ap.y1-eps){errors.push("Non-manifold pinch or overlapping buttonApertures detected between '"+sr.id+"' and '"+safeStr(ap.id)+"': apertures must maintain positive separation (> 0.0001 mm).");}}}}return {ok:errors.length===0,errors,m,_dims:dimsOk?{bw,bl,cl,wl,ht,w,l,h:ht,t:wl}:null,_aps:aps};}
 function dimensions(p){const mechCheck=validateMechanical(p);if(!mechCheck.ok||!mechCheck._dims)throw Error(mechCheck.errors.join(" ")||"Invalid enclosure dimensions");
 const {w,l,h,t}=mechCheck._dims,m=mechCheck.m;
 const x=w/2+m.portOffset-m.portWidth/2, z=m.portBottom, lip= Math.min(1.5,t),depth=2;
 return {w,l,h,t,m,x,z,lip,depth};}
 const range=(...a)=>{const s=[...a].filter(Number.isFinite).sort((x,y)=>x-y),out=[];for(let i=0;i<s.length;i++){const v=s[i];if(!out.length||v-out[out.length-1]>1e-4)out.push(v);else if(i===s.length-1&&out.length>1)out[out.length-1]=v;}return out;};
 // Coordinate-compressed orthogonal solid: emit only faces between occupied and empty cells.
 function mesh(xs,ys,zs,occupied){const tris=[],boxes=[],nx=xs.length-1,ny=ys.length-1,nz=zs.length-1;
 const filled=(i,j,k)=>i>=0&&i<nx&&j>=0&&j<ny&&k>=0&&k<nz&&occupied((xs[i]+xs[i+1])/2,(ys[j]+ys[j+1])/2,(zs[k]+zs[k+1])/2);
 const quad=(a,b,c,d)=>{tris.push([a,b,c],[a,c,d])};
 for(let i=0;i<nx;i++)for(let j=0;j<ny;j++)for(let k=0;k<nz;k++){if(!filled(i,j,k))continue;const a=xs[i],b=xs[i+1],c=ys[j],d=ys[j+1],e=zs[k],f=zs[k+1];boxes.push([[a,c,e],[b-a,d-c,f-e]]);
 const A=[a,c,e],B=[b,c,e],C=[b,d,e],D=[a,d,e],E=[a,c,f],F=[b,c,f],G=[b,d,f],H=[a,d,f];
 if(!filled(i-1,j,k))quad(A,E,H,D);if(!filled(i+1,j,k))quad(B,C,G,F);
 if(!filled(i,j-1,k))quad(A,B,F,E);if(!filled(i,j+1,k))quad(D,H,G,C);
 if(!filled(i,j,k-1))quad(A,D,C,B);if(!filled(i,j,k+1))quad(E,F,G,H);
 }return {tris,boxes};}
 function build(p){const mechCheck=validateMechanical(p);if(!mechCheck.ok||!mechCheck._dims)throw Error(mechCheck.errors.join(" ")||"Invalid enclosure dimensions");
 const {w,l,h,t}=mechCheck._dims,m=mechCheck.m,x=w/2+m.portOffset-m.portWidth/2,z=m.portBottom,lip=Math.min(1.5,t),depth=2,d={w,l,h,t,m,x,z,lip,depth};
 const base=mesh(range(0,t,w-t,w,...(m.port?[x,x+m.portWidth]:[])),range(0,t,l-t,l),range(0,t,h,...(m.port?[z,z+m.portHeight]:[])),(X,Y,Z)=>{
 if(Z<t)return true;const wall=X<t||X>w-t||Y<t||Y>l-t;
 const hole=m.port&&Y>l-t&&X>x&&X<x+m.portWidth&&Z>z&&Z<z+m.portHeight;return wall&&!hole;});
 const a=t+m.fit,b=w-a,c=l-a;
 const buttonApertures=mechCheck._aps;
 const clampX=v=>Math.max(0,Math.min(w,v)),clampY=v=>Math.max(0,Math.min(l,v));
 const lidXs=range(0,a,a+lip,b-lip,b,w,...buttonApertures.flatMap(ap=>[clampX(ap.x1),clampX(ap.x2)]));
 const lidYs=range(0,a,a+lip,c-lip,c,l,...buttonApertures.flatMap(ap=>[clampY(ap.y1),clampY(ap.y2)]));
 const lid=mesh(lidXs,lidYs,range(0,t,t+depth),(X,Y,Z)=>{
   if(X<=0||X>=w||Y<=0||Y>=l)return false;
   const inHole=buttonApertures.some(ap=>X>ap.x1&&X<ap.x2&&Y>ap.y1&&Y<ap.y2);
   if(inHole)return false;
   return Z<t||(X>a&&X<b&&Y>a&&Y<c&&(X<a+lip||X>b-lip||Y<a+lip||Y>c-lip));
 });
 return {d,base,lid,buttonApertures};}
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
 // Conservative Shewchuk-style 8.0x bound (e.g. [[1e9,0,0],[1e9+1,0,0],[1e9+0.5,1e-6,0]] ratio=2.60x, rotZ(1e-6)+shift 1e9 ratio=2.79x, well inside 8.0x).
 const isTriCanceled=(a,b,c,sab,sac,eScale,sLen)=>{const bc=[sac[0]-sab[0],sac[1]-sab[1],sac[2]-sab[2]];const constX=a[0]===b[0]&&c[0]===a[0],constY=a[1]===b[1]&&c[1]===a[1],constZ=a[2]===b[2]&&c[2]===a[2];const maxX=constX?0:Math.max(Math.abs(a[0]),Math.abs(b[0]),Math.abs(c[0]))/eScale,maxY=constY?0:Math.max(Math.abs(a[1]),Math.abs(b[1]),Math.abs(c[1]))/eScale,maxZ=constZ?0:Math.max(Math.abs(a[2]),Math.abs(b[2]),Math.abs(c[2]))/eScale;const cMax=Math.max(maxX,maxY,maxZ);const effX=constX?0:cMax,effY=constY?0:cMax,effZ=constZ?0:cMax;const sX=Math.hypot(sab[0],sac[0],bc[0]),sY=Math.hypot(sab[1],sac[1],bc[1]),sZ=Math.hypot(sab[2],sac[2],bc[2]);const eX=((effY>0&&sZ>0?effY*sZ:0)+(effZ>0&&sY>0?effZ*sY:0))*Number.EPSILON,eY=((effZ>0&&sX>0?effZ*sX:0)+(effX>0&&sZ>0?effX*sZ:0))*Number.EPSILON,eZ=((effX>0&&sY>0?effX*sY:0)+(effY>0&&sX>0?effY*sX:0))*Number.EPSILON;return sLen<=8.0*Math.hypot(eX,eY,eZ);};
 const MAX_TRIANGLES=200000;
 function snapshotTris(tris,maxTris=MAX_TRIANGLES){if(!_isArray(tris))throw Error("Malformed triangle array");const len=tris.length;if(!Number.isInteger(len)||len<0||len>maxTris)throw Error("Triangle count "+len+" exceeds maximum allowed limit of "+maxTris);const snap=[];for(let i=0;i<len;i++){if(!_reflectApply(_propIsEnum,tris,[i]))throw Error("Malformed or sparse triangle at index "+i);const tri=tris[i];if(!_isArray(tri)||tri.length<3||!_reflectApply(_propIsEnum,tri,[0])||!_reflectApply(_propIsEnum,tri,[1])||!_reflectApply(_propIsEnum,tri,[2]))throw Error("Non-finite coordinate in triangle "+i);const sTri=new Array(3);for(let vi=0;vi<3;vi++){const p=tri[vi];if(!_isArray(p)||p.length<3||!_reflectApply(_propIsEnum,p,[0])||!_reflectApply(_propIsEnum,p,[1])||!_reflectApply(_propIsEnum,p,[2]))throw Error("Non-finite coordinate in triangle "+i);const x=p[0],y=p[1],z=p[2];if(typeof x!=="number"||!Number.isFinite(x)||typeof y!=="number"||!Number.isFinite(y)||typeof z!=="number"||!Number.isFinite(z))throw Error("Non-finite coordinate in triangle "+i);sTri[vi]=[x,y,z];}snap.push(sTri);}return snap;}
 function audit(tris){const snap=snapshotTris(tris);const edges=new Map();const bounds=[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]];for(let i=0;i<snap.length;i++)for(const p of snap[i])for(let k=0;k<3;k++){bounds[0][k]=Math.min(bounds[0][k],p[k]);bounds[1][k]=Math.max(bounds[1][k],p[k]);}const span=snap.length>0?Math.max(bounds[1][0]-bounds[0][0],bounds[1][1]-bounds[0][1],bounds[1][2]-bounds[0][2]):0;if(snap.length>0&&!Number.isFinite(span))throw Error("Invalid mesh: bounding span overflowed finite float64 bounds");const vScale=span>0?span:1;let scaledVolume=0,area=0,ref=snap.length>0?snap[0][0]:null;
 const key=p=>p.join(",");
 for(let i=0;i<snap.length;i++){const [a,b,c]=snap[i];const ab=sub(b,a),ac=sub(c,a);const eScale=Math.max(Math.abs(ab[0]),Math.abs(ab[1]),Math.abs(ab[2]),Math.abs(ac[0]),Math.abs(ac[1]),Math.abs(ac[2]));if(!Number.isFinite(eScale))throw Error("Invalid mesh: triangle edge span overflowed finite float64 bounds");if(eScale===0)throw Error("Degenerate triangle");const sab=[ab[0]/eScale,ab[1]/eScale,ab[2]/eScale],sac=[ac[0]/eScale,ac[1]/eScale,ac[2]/eScale],sn=cross(sab,sac);const sLen=Math.hypot(sn[0],sn[1],sn[2]);const halfScaledLen2=((eScale*0.5)*sLen)*eScale;const canceled=isTriCanceled(a,b,c,sab,sac,eScale,sLen);if(!Number.isFinite(sLen))throw Error("Invalid mesh: triangle edge span overflowed finite float64 bounds");if(sLen===0||canceled||(Number.isFinite(halfScaledLen2)?halfScaledLen2<=0.5e-9:sLen<=1e-12))throw Error("Degenerate triangle");area+=halfScaledLen2;const da=[(a[0]-ref[0])/vScale,(a[1]-ref[1])/vScale,(a[2]-ref[2])/vScale],db=[(b[0]-ref[0])/vScale,(b[1]-ref[1])/vScale,(b[2]-ref[2])/vScale],dc=[(c[0]-ref[0])/vScale,(c[1]-ref[1])/vScale,(c[2]-ref[2])/vScale];scaledVolume+=dot(da,cross(db,dc))/6;
 for(const [u,v] of [[a,b],[b,c],[c,a]]){const U=key(u),V=key(v),edge=U<V?U+"|"+V:V+"|"+U,old=edges.get(edge)||[0,0];old[0]++;old[1]+=U<V?1:-1;edges.set(edge,old);}}
 const volume=scaledVolume*vScale*vScale*vScale;
 if(snap.length>0&&(!Number.isFinite(area)||!Number.isFinite(volume)))throw Error("Invalid mesh: surface area or volume overflowed finite float64 bounds");
 return {watertight:[...edges.values()].every(([count,dir])=>count===2&&dir===0)&&Number.isFinite(area)&&Number.isFinite(volume)&&scaledVolume>0,volume,area,bounds,triangles:snap.length};}
 function stl(tris,name="ZephyrFoundry"){const snap=snapshotTris(tris);const MAX_F32=3.4028234663852886e+38;const out=new ArrayBuffer(84+50*snap.length),v=new DataView(out),bytes=new Uint8Array(out);for(let i=0;i<Math.min(name.length,80);i++)bytes[i]=name.charCodeAt(i)&127;v.setUint32(80,snap.length,true);let offset=84;for(const [a,b,c] of snap){for(const p of [a,b,c])for(const x of p){if(Math.abs(x)>MAX_F32||!Number.isFinite(Math.fround(x)))throw Error("Invalid mesh: vertex coordinate exceeds finite float32 bounds for binary STL");}const ab=sub(b,a),ac=sub(c,a);const eScale=Math.max(Math.abs(ab[0]),Math.abs(ab[1]),Math.abs(ab[2]),Math.abs(ac[0]),Math.abs(ac[1]),Math.abs(ac[2]));let n=[0,0,0];if(eScale>0&&Number.isFinite(eScale)){const sab=[ab[0]/eScale,ab[1]/eScale,ab[2]/eScale],sac=[ac[0]/eScale,ac[1]/eScale,ac[2]/eScale],sn=cross(sab,sac);const sLen=Math.hypot(sn[0],sn[1],sn[2]);const halfScaledLen2=((eScale*0.5)*sLen)*eScale;const f64Ok=sLen>0&&Number.isFinite(sLen)&&!isTriCanceled(a,b,c,sab,sac,eScale,sLen)&&!(Number.isFinite(halfScaledLen2)?halfScaledLen2<=0.5e-9:sLen<=1e-12);if(f64Ok){const qa=[Math.fround(a[0]),Math.fround(a[1]),Math.fround(a[2])],qb=[Math.fround(b[0]),Math.fround(b[1]),Math.fround(b[2])],qc=[Math.fround(c[0]),Math.fround(c[1]),Math.fround(c[2])];const qab=sub(qb,qa),qac=sub(qc,qa),qScale=Math.max(Math.abs(qab[0]),Math.abs(qab[1]),Math.abs(qab[2]),Math.abs(qac[0]),Math.abs(qac[1]),Math.abs(qac[2]));if(qScale>0&&Number.isFinite(qScale)){const qsab=[qab[0]/qScale,qab[1]/qScale,qab[2]/qScale],qsac=[qac[0]/qScale,qac[1]/qScale,qac[2]/qScale],qsn=cross(qsab,qsac),qLen=Math.hypot(qsn[0],qsn[1],qsn[2]),qHalfScaledLen2=((qScale*0.5)*qLen)*qScale;if(qLen>0&&Number.isFinite(qLen)&&!isTriCanceled(qa,qb,qc,qsab,qsac,qScale,qLen)&&!(Number.isFinite(qHalfScaledLen2)?qHalfScaledLen2<=0.5e-9:qLen<=1e-12))n=[qsn[0]/qLen,qsn[1]/qLen,qsn[2]/qLen];}}}for(const x of [...n,...a,...b,...c]){v.setFloat32(offset,x,true);offset+=4}v.setUint16(offset,0,true);offset+=2;}return out;}
 function scad(model){const {d,base,lid}=model;const block=([p,s])=>"  translate("+JSON.stringify(p)+") cube("+JSON.stringify(s)+");";return "// Zephyr Foundry enclosure, millimeters. Verify connector and board fit before printing.\nw="+d.w+"; l="+d.l+"; h="+d.h+";\nmodule base(){union(){\n"+base.boxes.map(block).join("\n")+"\n}}\nmodule lid(){union(){\n"+lid.boxes.map(block).join("\n")+"\n}}\nbase(); translate([w+8,0,0]) lid();\n";}
  const MAX_ASCII_STL_BYTES = 32 * 1024 * 1024;
  function parseSTL(input) {
    let tris = [];
    if (typeof input === 'string') {
      if (input.length > MAX_ASCII_STL_BYTES) {
        throw Error('ASCII STL size exceeds maximum allowed limit of ' + MAX_ASCII_STL_BYTES + ' bytes');
      }
      tris = parseAsciiSTL(input);
    } else {
      let ab, byteOffset, byteLength;
      if (input instanceof ArrayBuffer) {
        ab = input;
        byteOffset = 0;
        byteLength = input.byteLength;
      } else if (_isView(input)) {
        ab = input.buffer;
        byteOffset = input.byteOffset;
        byteLength = input.byteLength;
      } else {
        throw Error('Invalid STL input: expected ArrayBuffer, Uint8Array, Buffer, or string');
      }

      const isWsByte = b => b === 32 || b === 9 || b === 10 || b === 13 || b === 11 || b === 12;
      const isBadRawCtrl = (bytesArr, i, lim) => {
        const b = bytesArr[i];
        if ((b < 32 && !isWsByte(b)) || b === 0x7f) return true;
        if (b === 0xc2 && i + 1 < lim && bytesArr[i + 1] >= 0x80 && bytesArr[i + 1] <= 0x9f) return true;
        return false;
      };
      const bytes = new Uint8Array(ab, byteOffset, byteLength);
      const matchAsciiKw = (pos, kw) => {
        if (pos + kw.length > bytes.length) return false;
        for (let k = 0; k < kw.length; k++) {
          if ((bytes[pos + k] | 32) !== kw.charCodeAt(k)) return false;
        }
        return pos + kw.length === bytes.length || isWsByte(bytes[pos + kw.length]);
      };
      const skipWsBytes = (start, maxBytes) => {
        const lim = Math.min(bytes.length, start + maxBytes);
        let p = start;
        while (p < lim && isWsByte(bytes[p])) p++;
        return { p, capped: p === lim && lim < bytes.length && isWsByte(bytes[p]) };
      };
      const isValidAsciiNumBytes = (start, end) => {
        if (start >= end) return false;
        let i = start;
        if (bytes[i] === 43 || bytes[i] === 45) i++;
        let digits = 0;
        while (i < end && bytes[i] >= 48 && bytes[i] <= 57) { digits++; i++; }
        if (i < end && bytes[i] === 46) {
          i++;
          while (i < end && bytes[i] >= 48 && bytes[i] <= 57) { digits++; i++; }
        }
        if (digits === 0) return false;
        if (i < end && (bytes[i] === 69 || bytes[i] === 101)) {
          i++;
          if (i < end && (bytes[i] === 43 || bytes[i] === 45)) i++;
          let expDigits = 0;
          while (i < end && bytes[i] >= 48 && bytes[i] <= 57) { expDigits++; i++; }
          if (expDigits === 0) return false;
        }
        return i === end;
      };
      const hasFacetHeaderAt = (facetPos) => {
        const lim = Math.min(bytes.length, facetPos + 4096);
        const readTok = (cur) => {
          while (cur < lim && isWsByte(bytes[cur])) cur++;
          if (cur >= lim) return null;
          const s = cur;
          while (cur < lim && !isWsByte(bytes[cur])) cur++;
          return { s, e: cur };
        };
        const eqKw = (tok, kw) => {
          if (!tok || tok.e - tok.s !== kw.length) return false;
          for (let k = 0; k < kw.length; k++) {
            if ((bytes[tok.s + k] | 32) !== kw.charCodeAt(k)) return false;
          }
          return true;
        };
        const t0 = readTok(facetPos);
        if (!eqKw(t0, 'facet')) return false;
        const t1 = readTok(t0.e);
        if (!eqKw(t1, 'normal')) return false;
        const nx = readTok(t1.e);
        const ny = nx ? readTok(nx.e) : null;
        const nz = ny ? readTok(ny.e) : null;
        if (!nx || !ny || !nz || !isValidAsciiNumBytes(nx.s, nx.e) || !isValidAsciiNumBytes(ny.s, ny.e) || !isValidAsciiNumBytes(nz.s, nz.e)) return false;
        const tOuter = readTok(nz.e);
        const tLoop = tOuter ? readTok(tOuter.e) : null;
        return eqKw(tOuter, 'outer') && eqKw(tLoop, 'loop');
      };
      const sniffAsciiSolid = () => {
        let start = 0;
        if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
        const leadRes = skipWsBytes(start, 4096);
        if (leadRes.capped || !matchAsciiKw(leadRes.p, 'solid')) return false;
        const scanStart = leadRes.p + 5;
        const scanEnd = Math.min(bytes.length, scanStart + 65536);
        let nlPos = -1;
        let allWs = true;
        for (let i = scanStart; i < scanEnd; i++) {
          const b = bytes[i];
          if (isBadRawCtrl(bytes, i, bytes.length)) return false;
          if (b === 10 || b === 13) { nlPos = i; break; }
          if (!isWsByte(b)) allWs = false;
        }
        if (nlPos >= 0) {
          const wsAfter = skipWsBytes(nlPos + 1, 131072);
          if (wsAfter.capped) return false;
          const p = wsAfter.p;
          if (p >= bytes.length) return true;
          if (matchAsciiKw(p, 'endsolid')) {
            const endLim = Math.min(bytes.length, p + 8 + 65536);
            let e = p + 8;
            let sawNl = false;
            while (e < endLim) {
              const b = bytes[e];
              if (b === 10 || b === 13) { sawNl = true; e++; break; }
              if (isBadRawCtrl(bytes, e, bytes.length)) return false;
              e++;
            }
            if (sawNl) {
              const wsEnd = Math.min(bytes.length, e + 131072);
              while (e < wsEnd && isWsByte(bytes[e])) e++;
              const tailLim = Math.min(bytes.length, e + 256);
              while (e < tailLim) {
                if (isBadRawCtrl(bytes, e, bytes.length)) return false;
                e++;
              }
            }
            const hasNoBinaryCtrlBytes = (fromPos) => {
              for (let k = fromPos; k < bytes.length; k++) {
                const b = bytes[k];
                if (b >= 32 && b < 127) continue;
                if (isBadRawCtrl(bytes, k, bytes.length)) return false;
              }
              return true;
            };
            if (bytes.length > MAX_ASCII_STL_BYTES) {
              const scanFrom = Math.max(0, Math.min(bytes.length, sawNl ? e : endLim) - 1);
              if (!hasNoBinaryCtrlBytes(scanFrom)) return false;
            }
            return true;
          }
          if (matchAsciiKw(p, 'facet')) {
            if (!hasFacetHeaderAt(p)) return false;
            if (bytes.length > MAX_ASCII_STL_BYTES) {
              for (let k = p; k < bytes.length; k++) {
                const b = bytes[k];
                if (b >= 32 && b < 127) continue;
                if (isBadRawCtrl(bytes, k, bytes.length)) return false;
              }
            }
            return true;
          }
          return false;
        }
        if (bytes.length <= 65536 && allWs && scanEnd === bytes.length) return true;
        for (let i = scanStart; i + 5 <= scanEnd; i++) {
          if (isWsByte(bytes[i - 1]) && matchAsciiKw(i, 'facet') && hasFacetHeaderAt(i)) {
            if (bytes.length > MAX_ASCII_STL_BYTES) {
              for (let k = i; k < bytes.length; k++) {
                const b = bytes[k];
                if (b >= 32 && b < 127) continue;
                if (isBadRawCtrl(bytes, k, bytes.length)) return false;
              }
            }
            return true;
          }
        }
        return false;
      };
      const decodeAsciiStrict = () => {
        if (typeof TextDecoder === 'function') {
          try {
            return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          } catch (err) {
            throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
          }
        }
        let s = '', c = [], i = 0;
        const fl = () => { if (c.length) { s += String.fromCharCode.apply(null, c); c.length = 0; } };
        while (i < bytes.length) {
          const b0 = bytes[i++];
          let cp;
          if (b0 < 0x80) cp = b0;
          else if ((b0 & 0xe0) === 0xc0) {
            if (i >= bytes.length) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
            const b1 = bytes[i++];
            if ((b1 & 0xc0) !== 0x80) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
            cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
            if (cp < 0x80) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
          } else if ((b0 & 0xf0) === 0xe0) {
            if (i + 1 >= bytes.length) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
            const b1 = bytes[i++], b2 = bytes[i++];
            if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
            cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
            if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
          } else if ((b0 & 0xf8) === 0xf0) {
            if (i + 2 >= bytes.length) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
            const b1 = bytes[i++], b2 = bytes[i++], b3 = bytes[i++];
            if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
            cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
            if (cp < 0x10000 || cp > 0x10ffff) throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
          } else {
            throw Error('Invalid ASCII STL: invalid UTF-8 encoding');
          }
          if (cp <= 0xffff) c.push(cp);
          else { const u = cp - 0x10000; c.push(0xd800 + (u >> 10), 0xdc00 + (u & 0x3ff)); }
          if (c.length >= 16384) fl();
        }
        fl();
        return s;
      };

      if (byteLength < 84) {
        if (sniffAsciiSolid()) {
          tris = parseAsciiSTL(decodeAsciiStrict());
        } else {
          throw Error('Invalid STL buffer: length must be at least 84 bytes (received ' + byteLength + ')');
        }
      } else {
        const view = new DataView(ab, byteOffset, byteLength);
        const count = view.getUint32(80, true);
        const expectedBytes = 84 + 50 * count;

        if (byteLength === expectedBytes) {
          if (count > MAX_TRIANGLES) {
            throw Error('Triangle count ' + count + ' exceeds maximum allowed limit of ' + MAX_TRIANGLES);
          }
          let offset = 84;
          for (let i = 0; i < count; i++) {
            const floats = [];
            for (let f = 0; f < 12; f++) {
              const val = view.getFloat32(offset, true);
              if (!Number.isFinite(val)) {
                throw Error('Non-finite coordinate in STL facet ' + i + ' at float index ' + f);
              }
              floats.push(val);
              offset += 4;
            }
            offset += 2;
            const v0 = [floats[3], floats[4], floats[5]];
            const v1 = [floats[6], floats[7], floats[8]];
            const v2 = [floats[9], floats[10], floats[11]];
            tris.push([v0, v1, v2]);
          }
        } else if (byteLength > MAX_ASCII_STL_BYTES) {
          if (sniffAsciiSolid()) {
            throw Error('ASCII STL size exceeds maximum allowed limit of ' + MAX_ASCII_STL_BYTES + ' bytes');
          }
          if (count > MAX_TRIANGLES) {
            throw Error('Triangle count ' + count + ' exceeds maximum allowed limit of ' + MAX_TRIANGLES);
          }
          throw Error('Invalid binary STL: buffer size ' + byteLength + ' does not match facet count ' + count + ' (expected ' + expectedBytes + ' bytes)');
        } else if (sniffAsciiSolid()) {
          tris = parseAsciiSTL(decodeAsciiStrict());
        } else if (count > MAX_TRIANGLES) {
          throw Error('Triangle count ' + count + ' exceeds maximum allowed limit of ' + MAX_TRIANGLES);
        } else {
          throw Error('Invalid binary STL: buffer size ' + byteLength + ' does not match facet count ' + count + ' (expected ' + expectedBytes + ' bytes)');
        }
      }
    }

    return auditTopology(tris);
  }

  function parseAsciiSTL(text) {
    if (text.length > 0 && text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const n = text.length;
    let pos = 0;
    const isWs = ch => ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 11 || ch === 12;
    const checkCharAt = (idx) => {
      const ch = text.charCodeAt(idx);
      if ((ch < 32 && !isWs(ch)) || (ch >= 127 && ch <= 159)) {
        throw Error('Invalid ASCII STL: unexpected control character');
      }
      if (ch >= 0xd800 && ch <= 0xdbff) {
        const next = idx + 1 < n ? text.charCodeAt(idx + 1) : 0;
        if (next < 0xdc00 || next > 0xdfff) throw Error('Invalid ASCII STL: unexpected control character');
      } else if (ch >= 0xdc00 && ch <= 0xdfff) {
        const prev = idx > 0 ? text.charCodeAt(idx - 1) : 0;
        if (prev < 0xd800 || prev > 0xdbff) throw Error('Invalid ASCII STL: unexpected control character');
      }
      return ch;
    };
    const isValidAsciiNumStr = (s) => {
      const len = s.length;
      if (len === 0) return false;
      let i = 0;
      const c0 = s.charCodeAt(0);
      if (c0 === 43 || c0 === 45) i++;
      let digits = 0;
      while (i < len) {
        const c = s.charCodeAt(i);
        if (c >= 48 && c <= 57) { digits++; i++; } else break;
      }
      if (i < len && s.charCodeAt(i) === 46) {
        i++;
        while (i < len) {
          const c = s.charCodeAt(i);
          if (c >= 48 && c <= 57) { digits++; i++; } else break;
        }
      }
      if (digits === 0) return false;
      if (i < len) {
        const ce = s.charCodeAt(i);
        if (ce === 69 || ce === 101) {
          i++;
          if (i < len) {
            const cs = s.charCodeAt(i);
            if (cs === 43 || cs === 45) i++;
          }
          let expDigits = 0;
          while (i < len) {
            const c = s.charCodeAt(i);
            if (c >= 48 && c <= 57) { expDigits++; i++; } else break;
          }
          if (expDigits === 0) return false;
        }
      }
      return i === len;
    };
    const clipTok = t => {
      let out = '', count = 0;
      for (const cp of t) {
        if (count === 64) return out + '…';
        out += cp;
        count++;
      }
      return out;
    };
    const skipWs = () => {
      while (pos < n) {
        const ch = checkCharAt(pos);
        if (isWs(ch)) { pos++; continue; }
        break;
      }
    };
    const nextTok = () => {
      skipWs();
      if (pos >= n) return null;
      const start = pos;
      while (pos < n) {
        const ch = checkCharAt(pos);
        if (isWs(ch)) break;
        pos++;
      }
      return text.slice(start, pos);
    };
    const first = nextTok();
    if (!first || first.toLowerCase() !== 'solid') {
      throw Error('Invalid ASCII STL: must begin with solid header');
    }
    // O(N) single-pass token state machine finding 'facet normal <num> <num> <num> outer loop' (zero regex, zero backtracking)
    const findInlineFacetStart = (src, fromPos, toPos) => {
      let i = fromPos, state = 0, facetStart = -1;
      while (i < toPos) {
        while (i < toPos && isWs(src.charCodeAt(i))) i++;
        if (i >= toPos) break;
        const ts = i;
        while (i < toPos && !isWs(src.charCodeAt(i))) i++;
        const tok = src.slice(ts, i);
        const low = tok.toLowerCase();
        if (state === 0) {
          if (low === 'facet') { state = 1; facetStart = ts; }
        } else if (state === 1) {
          if (low === 'normal') state = 2;
          else if (low === 'facet') { state = 1; facetStart = ts; }
          else state = 0;
        } else if (state >= 2 && state <= 4) {
          if (isValidAsciiNumStr(tok)) state++;
          else if (low === 'facet') { state = 1; facetStart = ts; }
          else state = 0;
        } else if (state === 5) {
          if (low === 'outer') state = 6;
          else if (low === 'facet') { state = 1; facetStart = ts; }
          else state = 0;
        } else if (state === 6) {
          if (low === 'loop') return facetStart;
          else if (low === 'facet') { state = 1; facetStart = ts; }
          else state = 0;
        }
      }
      return -1;
    };
    let nlIdx = -1;
    for (let k = pos; k < n; k++) {
      const ch = checkCharAt(k);
      if (ch === 10 || ch === 13) { nlIdx = k; break; }
    }
    if (nlIdx >= 0) {
      let hasNonWsAfter = false;
      for (let k = nlIdx + 1; k < n; k++) {
        const ch = checkCharAt(k);
        if (!isWs(ch)) { hasNonWsAfter = true; break; }
      }
      const tryParseInlineChain = (src, startPos, endPos) => {
        let i = startPos;
        let count = 0;
        let endAfterValid = startPos;
        let lastTokStart = startPos;
        const rd = () => {
          while (i < endPos && isWs(src.charCodeAt(i))) i++;
          if (i >= endPos) { lastTokStart = endPos; return null; }
          lastTokStart = i;
          while (i < endPos && !isWs(src.charCodeAt(i))) i++;
          return src.slice(lastTokStart, i);
        };
        const kw = (expected) => { const t = rd(); return t !== null && t.toLowerCase() === expected; };
        const n3 = () => {
          for (let k = 0; k < 3; k++) {
            const t = rd();
            if (t === null || !isValidAsciiNumStr(t)) return false;
          }
          return true;
        };
        while (true) {
          while (i < endPos && isWs(src.charCodeAt(i))) i++;
          if (i >= endPos) return { count, endAfterValid, failPos: i };
          if (!kw('facet') || !kw('normal') || !n3() || !kw('outer') || !kw('loop')) {
            return { count, endAfterValid, failPos: lastTokStart };
          }
          let vOk = true;
          for (let v = 0; v < 3; v++) {
            if (!kw('vertex') || !n3()) { vOk = false; break; }
          }
          if (!vOk || !kw('endloop') || !kw('endfacet')) {
            return { count, endAfterValid, failPos: lastTokStart };
          }
          count++;
          endAfterValid = i;
        }
      };
      const isPartialFacetPrefixExact = (src, startPos, endPos, firstAfter) => {
        let i = startPos;
        const rd = () => {
          while (i < endPos && isWs(src.charCodeAt(i))) i++;
          if (i >= endPos) return null;
          const ts = i;
          while (i < endPos && !isWs(src.charCodeAt(i))) i++;
          return src.slice(ts, i);
        };
        const toks = [];
        let t;
        while ((t = rd()) !== null) {
          if (toks.length > 20) return false;
          toks.push(t);
        }
        if (toks.length < 5 || toks[0].toLowerCase() !== 'facet' || toks[1].toLowerCase() !== 'normal') return false;
        if (!isValidAsciiNumStr(toks[2]) || !isValidAsciiNumStr(toks[3]) || !isValidAsciiNumStr(toks[4])) return false;
        if (toks.length < 7 || toks[5].toLowerCase() !== 'outer' || toks[6].toLowerCase() !== 'loop') return false;
        let idx = 7;
        let vCount = 0;
        while (idx < toks.length && vCount < 3) {
          if (toks[idx].toLowerCase() !== 'vertex') break;
          if (idx + 3 >= toks.length) return false;
          if (!isValidAsciiNumStr(toks[idx + 1]) || !isValidAsciiNumStr(toks[idx + 2]) || !isValidAsciiNumStr(toks[idx + 3])) return false;
          idx += 4;
          vCount++;
        }
        if (firstAfter === 'vertex') return vCount < 3 && idx === toks.length;
        if (firstAfter === 'endloop') return vCount === 3 && idx === toks.length;
        if (firstAfter === 'endfacet') return vCount === 3 && idx === toks.length - 1 && toks[idx].toLowerCase() === 'endloop';
        return false;
      };
      const lineEndsWithSplitFacet = (src, startPos, endPos, firstAfter) => {
        const toks = [];
        let i = endPos;
        while (toks.length < 6 && i > startPos) {
          while (i > startPos && isWs(src.charCodeAt(i - 1))) i--;
          if (i <= startPos) break;
          const te = i;
          while (i > startPos && !isWs(src.charCodeAt(i - 1))) i--;
          toks.push({ text: src.slice(i, te), start: i });
        }
        const matchTail = (spec) => {
          if (toks.length < spec.length) return -1;
          for (let k = 0; k < spec.length; k++) {
            const t = toks[spec.length - 1 - k].text;
            const rule = spec[k];
            if (rule === '#num') { if (!isValidAsciiNumStr(t)) return -1; }
            else if (t.toLowerCase() !== rule) return -1;
          }
          return toks[spec.length - 1].start;
        };
        if (firstAfter === 'normal') return matchTail(['facet']);
        if (isValidAsciiNumStr(firstAfter)) {
          let m = matchTail(['facet', 'normal', '#num', '#num']);
          if (m >= 0) return m;
          m = matchTail(['facet', 'normal', '#num']);
          if (m >= 0) return m;
          return matchTail(['facet', 'normal']);
        }
        if (firstAfter === 'outer') return matchTail(['facet', 'normal', '#num', '#num', '#num']);
        if (firstAfter === 'loop') return matchTail(['facet', 'normal', '#num', '#num', '#num', 'outer']);
        return -1;
      };
      const isTrailingAccepted = (endAfterValid, endPos, firstAfter) => {
        let p0 = endAfterValid;
        while (p0 < endPos && isWs(text.charCodeAt(p0))) p0++;
        if (p0 >= endPos) return true;
        let p1 = p0;
        while (p1 < endPos && !isWs(text.charCodeAt(p1))) p1++;
        if (text.slice(p0, p1).toLowerCase() === 'endsolid') return true;
        if (firstAfter === 'vertex' || firstAfter === 'endloop' || firstAfter === 'endfacet') {
          if (findInlineFacetStart(text, p0, endPos) === p0 && isPartialFacetPrefixExact(text, p0, endPos, firstAfter)) return true;
        }
        return lineEndsWithSplitFacet(text, p0, endPos, firstAfter) === p0;
      };
      let inlineStart = findInlineFacetStart(text, pos, nlIdx);
      if (!hasNonWsAfter) {
        pos = inlineStart >= 0 ? inlineStart : n;
      } else {
        let a = nlIdx + 1;
        while (a < n && isWs(text.charCodeAt(a))) a++;
        let b = a;
        while (b < n && !isWs(text.charCodeAt(b))) b++;
        const firstAfter = text.slice(a, b).toLowerCase();
        let matchedInline = -1;
        let scanFrom = inlineStart;
        while (scanFrom >= 0) {
          const chRes = tryParseInlineChain(text, scanFrom, nlIdx);
          if (chRes.count > 0 && isTrailingAccepted(chRes.endAfterValid, nlIdx, firstAfter)) {
            matchedInline = scanFrom;
            break;
          }
          const jumpTo = Math.max(scanFrom + 5, chRes.endAfterValid, chRes.failPos);
          if (jumpTo >= nlIdx) break;
          const nextCand = findInlineFacetStart(text, jumpTo, nlIdx);
          if (nextCand < jumpTo) break;
          scanFrom = nextCand;
        }
        if (matchedInline >= 0) {
          pos = matchedInline;
        } else if (firstAfter === 'vertex' || firstAfter === 'endloop' || firstAfter === 'endfacet') {
          let bestSplit = -1;
          let sFrom = inlineStart;
          while (sFrom >= 0) {
            if (isPartialFacetPrefixExact(text, sFrom, nlIdx, firstAfter)) bestSplit = sFrom;
            const nc = findInlineFacetStart(text, sFrom + 5, nlIdx);
            if (nc <= sFrom) break;
            sFrom = nc;
          }
          pos = bestSplit >= 0 ? bestSplit : nlIdx + 1;
        } else {
          const splitStart = lineEndsWithSplitFacet(text, pos, nlIdx, firstAfter);
          pos = splitStart >= 0 ? splitStart : nlIdx + 1;
        }
      }
    } else {
      const found = findInlineFacetStart(text, pos, n);
      pos = found >= 0 ? found : n;
    }
    const tris = [];
    let foundFacets = 0;
    let sawEnd = false;
    const readFinite3 = (label) => {
      const a = nextTok(), b = nextTok(), c = nextTok();
      if (a === null || b === null || c === null) {
        throw Error('Invalid ASCII STL: non-finite ' + label + ' coordinate');
      }
      if (!isValidAsciiNumStr(a) || !isValidAsciiNumStr(b) || !isValidAsciiNumStr(c)) {
        throw Error('Invalid ASCII STL: non-finite ' + label + ' coordinate');
      }
      const x = Number(a), y = Number(b), z = Number(c);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw Error('Invalid ASCII STL: non-finite ' + label + ' coordinate');
      }
      return [x, y, z];
    };
    while (pos < n) {
      const tok = nextTok();
      if (tok === null) break;
      const low = tok.toLowerCase();
      if (low === 'endsolid') {
        sawEnd = true;
        // Skip optional solid name on the same line, rejecting disallowed control chars
        while (pos < n) {
          const ch = checkCharAt(pos);
          if (ch === 10 || ch === 13) { pos++; break; }
          pos++;
        }
        skipWs();
        if (pos < n) {
          const rem = nextTok();
          throw Error('Invalid ASCII STL: unexpected trailing token ' + clipTok(rem));
        }
        break;
      }
      if (low === 'facet') {
        const normKw = nextTok();
        if (!normKw || normKw.toLowerCase() !== 'normal') {
          throw Error('Invalid ASCII STL: expected normal after facet');
        }
        readFinite3('normal');
        foundFacets++;
        if (foundFacets > MAX_TRIANGLES) {
          throw Error('Triangle count ' + foundFacets + ' exceeds maximum allowed limit of ' + MAX_TRIANGLES);
        }
        const outerKw = nextTok();
        const loopKw = nextTok();
        if (!outerKw || outerKw.toLowerCase() !== 'outer' || !loopKw || loopKw.toLowerCase() !== 'loop') {
          throw Error('Invalid ASCII STL: expected outer loop inside facet');
        }
        const tri = [];
        let kw = nextTok();
        while (kw !== null && kw.toLowerCase() === 'vertex') {
          tri.push(readFinite3('vertex'));
          if (tri.length > 3) {
            throw Error('Invalid ASCII STL: facet must contain exactly 3 vertices');
          }
          kw = nextTok();
        }
        if (tri.length !== 3) {
          throw Error('Invalid ASCII STL: facet must contain exactly 3 vertices');
        }
        if (!kw || kw.toLowerCase() !== 'endloop') {
          throw Error('Invalid ASCII STL: missing endloop');
        }
        const endFacetKw = nextTok();
        if (!endFacetKw || endFacetKw.toLowerCase() !== 'endfacet') {
          throw Error('Invalid ASCII STL: missing endfacet');
        }
        tris.push(tri);
      } else {
        throw Error('Invalid ASCII STL: unexpected token ' + clipTok(tok));
      }
    }
    if (foundFacets === 0 || !sawEnd) {
      throw Error('Invalid ASCII STL: missing endsolid or no valid facets found');
    }
    return tris;
  }

  function auditTopology(tris) {
    const snap = snapshotTris(tris);
    const triCount = snap.length;
    if (triCount === 0) {
      throw Error('Empty mesh: expected at least one triangle.');
    }
    const ref = snap[0][0];
    const bounds = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    let maxAbs = 0;
    for (let i = 0; i < triCount; i++) {
      const tri = snap[i];
      for (let vi = 0; vi < 3; vi++) {
        const p = tri[vi];
        for (let k = 0; k < 3; k++) {
          const val = p[k];
          if (val < bounds[0][k]) bounds[0][k] = val;
          if (val > bounds[1][k]) bounds[1][k] = val;
          const av = Math.abs(val);
          if (av > maxAbs) maxAbs = av;
        }
      }
    }
    const span = Math.max(bounds[1][0] - bounds[0][0], bounds[1][1] - bounds[0][1], bounds[1][2] - bounds[0][2]);
    if (triCount > 0 && !Number.isFinite(span)) {
      throw Error('Invalid mesh: bounding span overflowed finite float64 bounds');
    }
    const qEps = Math.max(1e-5, span / 1e15);
    const coordUlp = maxAbs * Number.EPSILON;
    const isShifted = span > 0 && maxAbs > 10 * span;
    if (!Number.isFinite(qEps) || !(qEps > 0) || (span / qEps) > Number.MAX_SAFE_INTEGER || coordUlp >= qEps || (isShifted && coordUlp > 1e-4 * span)) {
      throw Error('Invalid mesh: vertex coordinates exceed topology quantization precision.');
    }
    const qKey = p => `${Math.round((p[0] - ref[0]) / qEps)},${Math.round((p[1] - ref[1]) / qEps)},${Math.round((p[2] - ref[2]) / qEps)}`;
    const edges = new Map();
    const vertMap = new Map();
    const vertTris = [];
    const triVerts = new Array(triCount);
    const triNormals = new Array(triCount);
    const triPlaneD = new Float64Array(triCount);
    const triAxes = new Array(triCount);
    const triMinX = new Float64Array(triCount);
    const triMaxX = new Float64Array(triCount);
    const triMinY = new Float64Array(triCount);
    const triMaxY = new Float64Array(triCount);
    const triMinZ = new Float64Array(triCount);
    const triMaxZ = new Float64Array(triCount);
    let volume = 0;
    let area = 0;
    let degenerateFaces = 0;

    const getVid = (k) => {
      let id = vertMap.get(k);
      if (id === undefined) {
        id = vertTris.length;
        vertMap.set(k, id);
        vertTris.push([]);
      }
      return id;
    };

    const projectAxis = (n) => {
      const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
      if (ax >= ay && ax >= az) return [1, 2];
      if (ay >= az) return [0, 2];
      return [0, 1];
    };

    const ptInTri2D = (p, a, b, c, i0, i1, tol = 1e-9) => {
      const a0 = a[i0], a1 = a[i1], b0 = b[i0], b1 = b[i1], c0 = c[i0], c1 = c[i1], p0 = p[i0], p1 = p[i1];
      const ar = (b0 - a0) * (c1 - a1) - (b1 - a1) * (c0 - a0);
      if (Math.abs(ar) <= 1e-18) return false;
      const inv = 1 / ar;
      const w1 = ((p0 - a0) * (c1 - a1) - (p1 - a1) * (c0 - a0)) * inv;
      const w2 = ((b0 - a0) * (p1 - a1) - (b1 - a1) * (p0 - a0)) * inv;
      const w0 = 1 - w1 - w2;
      return w0 >= -tol && w1 >= -tol && w2 >= -tol;
    };

    const trisOverlap2D = (t1, t2, i0, i1, sepTol = 1e-8) => {
      const p1 = [[t1[0][i0], t1[0][i1]], [t1[1][i0], t1[1][i1]], [t1[2][i0], t1[2][i1]]];
      const p2 = [[t2[0][i0], t2[0][i1]], [t2[1][i0], t2[1][i1]], [t2[2][i0], t2[2][i1]]];
      const ox = p1[0][0], oy = p1[0][1];
      const polys = [p1, p2];
      for (let pi = 0; pi < 2; pi++) {
        const poly = polys[pi];
        for (let e = 0; e < 3; e++) {
          const u = poly[e], v = poly[(e + 1) % 3];
          const ex = v[0] - u[0], ey = v[1] - u[1], elen = Math.hypot(ex, ey);
          if (!(elen > 1e-12)) continue;
          const nx = -ey / elen, ny = ex / elen;
          let min1 = Infinity, max1 = -Infinity, min2 = Infinity, max2 = -Infinity;
          for (let k = 0; k < 3; k++) {
            const pr1 = (p1[k][0] - ox) * nx + (p1[k][1] - oy) * ny;
            if (pr1 < min1) min1 = pr1;
            if (pr1 > max1) max1 = pr1;
            const pr2 = (p2[k][0] - ox) * nx + (p2[k][1] - oy) * ny;
            if (pr2 < min2) min2 = pr2;
            if (pr2 > max2) max2 = pr2;
          }
          if (max1 <= min2 + sepTol || max2 <= min1 + sepTol) return false;
        }
      }
      return true;
    };

    const segTri2D = (p, q, tri, i0, i1) => {
      if (ptInTri2D(p, tri[0], tri[1], tri[2], i0, i1, 1e-9) || ptInTri2D(q, tri[0], tri[1], tri[2], i0, i1, 1e-9)) return true;
      const s0 = [p[i0], p[i1]], s1 = [q[i0], q[i1]], dx = s1[0] - s0[0], dy = s1[1] - s0[1];
      const segLen = Math.hypot(dx, dy);
      const uTol = segLen > 1e-12 ? Math.min(1e-8, 1e-9 / segLen) : 1e-9;
      const t = [[tri[0][i0], tri[0][i1]], [tri[1][i0], tri[1][i1]], [tri[2][i0], tri[2][i1]]];
      for (let e = 0; e < 3; e++) {
        const a = t[e], b = t[(e + 1) % 3], rx = b[0] - a[0], ry = b[1] - a[1], denom = dx * ry - dy * rx;
        if (Math.abs(denom) <= 1e-14) continue;
        const edgeLen = Math.hypot(rx, ry);
        const vTol = edgeLen > 1e-12 ? Math.min(1e-8, 1e-9 / edgeLen) : 1e-9;
        const qpx = a[0] - s0[0], qpy = a[1] - s0[1], u = (qpx * ry - qpy * rx) / denom, v = (qpx * dy - qpy * dx) / denom;
        if (u >= -uTol && u <= 1 + uTol && v >= -vTol && v <= 1 + vTol) return true;
      }
      return false;
    };

    const segTri3D = (p, q, tri, n, d, i0, i1) => {
      const t0 = tri[0];
      const dp = n[0] * (p[0] - t0[0]) + n[1] * (p[1] - t0[1]) + n[2] * (p[2] - t0[2]);
      const dq = n[0] * (q[0] - t0[0]) + n[1] * (q[1] - t0[1]) + n[2] * (q[2] - t0[2]);
      const segScale = Math.max(
        Math.hypot(p[0] - t0[0], p[1] - t0[1], p[2] - t0[2]),
        Math.hypot(q[0] - t0[0], q[1] - t0[1], q[2] - t0[2]),
        Math.hypot(tri[1][0] - t0[0], tri[1][1] - t0[1], tri[1][2] - t0[2]),
        Math.hypot(tri[2][0] - t0[0], tri[2][1] - t0[1], tri[2][2] - t0[2])
      );
      const sepTol = Math.max(1e-9, 1e-14 * segScale);
      if ((dp > sepTol && dq > sepTol) || (dp < -sepTol && dq < -sepTol)) return false;
      const denom = dp - dq;
      if (Math.abs(denom) <= Math.max(1e-12, 1e-14 * segScale)) return segTri2D(p, q, tri, i0, i1);
      const t = dp / denom;
      if (t < -1e-9 || t > 1 + 1e-9) return false;
      const hit = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])];
      return ptInTri2D(hit, tri[0], tri[1], tri[2], i0, i1, 1e-9);
    };

    const pairCoordScale = (t1, t2) => {
      let m = 0;
      for (let k = 0; k < 3; k++) {
        const a = t1[k], b = t2[k];
        const ma = Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(a[2]));
        const mb = Math.max(Math.abs(b[0]), Math.abs(b[1]), Math.abs(b[2]));
        if (ma > m) m = ma;
        if (mb > m) m = mb;
      }
      return m;
    };

    const trisSelfX = (t1, v1, n1, d1, ax1, t2, v2, n2, d2, ax2) => {
      let shared = 0, s1a = -1, s1b = -1, s2a = -1, s2b = -1;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          if (v1[i] === v2[j]) {
            if (shared === 0) { s1a = i; s2a = j; }
            else if (shared === 1) { s1b = i; s2b = j; }
            shared++;
          }
        }
      }
      if (shared >= 3) return true;
      const cScale = pairCoordScale(t1, t2);
      const satSepTol = Math.max(1e-8, 16 * Number.EPSILON * cScale);
      if (shared === 2) {
        const opp1 = 3 - s1a - s1b, opp2 = 3 - s2a - s2b;
        const u = t1[s1a], v = t1[s1b], w1 = t1[opp1], w2 = t2[opp2];
        const ex = v[0] - u[0], ey = v[1] - u[1], ez = v[2] - u[2];
        const eLen = Math.hypot(ex, ey, ez);
        if (!(eLen > 0) || !Number.isFinite(eLen)) return false;
        const eHx = ex / eLen, eHy = ey / eLen, eHz = ez / eLen;
        const a1x = w1[0] - u[0], a1y = w1[1] - u[1], a1z = w1[2] - u[2];
        const a2x = w2[0] - u[0], a2y = w2[1] - u[1], a2z = w2[2] - u[2];
        const c1x = eHy * a1z - eHz * a1y, c1y = eHz * a1x - eHx * a1z, c1z = eHx * a1y - eHy * a1x;
        const c2x = eHy * a2z - eHz * a2y, c2y = eHz * a2x - eHx * a2z, c2z = eHx * a2y - eHy * a2x;
        const h1 = Math.hypot(c1x, c1y, c1z), h2 = Math.hypot(c2x, c2y, c2z);
        if (!(h1 > 0 && h2 > 0) || !Number.isFinite(h1) || !Number.isFinite(h2)) return false;
        const n1x = c1x / h1, n1y = c1y / h1, n1z = c1z / h1;
        const n2x = c2x / h2, n2y = c2y / h2, n2z = c2z / h2;
        const b1x = n1y * eHz - n1z * eHy, b1y = n1z * eHx - n1x * eHz, b1z = n1x * eHy - n1y * eHx;
        const b2x = n2y * eHz - n2z * eHy, b2y = n2z * eHx - n2x * eHz, b2z = n2x * eHy - n2y * eHx;
        const sr1 = b1x * a1x + b1y * a1y + b1z * a1z;
        const sr2 = b2x * a2x + b2y * a2y + b2z * a2z;
        const beta1 = Math.abs(sr1) > 0 ? (a2x * b1x + a2y * b1y + a2z * b1z) / sr1 : Infinity;
        const alpha1 = Number.isFinite(beta1) ? ((a2x - beta1 * a1x) * eHx + (a2y - beta1 * a1y) * eHy + (a2z - beta1 * a1z) * eHz) / eLen : Infinity;
        const bs1 = Number.isFinite(alpha1) ? (1 + Math.abs(1 - alpha1 - beta1) + Math.abs(alpha1) + Math.abs(beta1)) : Infinity;
        const beta2 = Math.abs(sr2) > 0 ? (a1x * b2x + a1y * b2y + a1z * b2z) / sr2 : Infinity;
        const alpha2 = Number.isFinite(beta2) ? ((a1x - beta2 * a2x) * eHx + (a1y - beta2 * a2y) * eHy + (a1z - beta2 * a2z) * eHz) / eLen : Infinity;
        const bs2 = Number.isFinite(alpha2) ? (1 + Math.abs(1 - alpha2 - beta2) + Math.abs(alpha2) + Math.abs(beta2)) : Infinity;
        const use1 = bs1 <= bs2;
        const refBarySum = use1 ? bs1 : bs2;
        const wR = use1 ? w1 : w2, wO = use1 ? w2 : w1;
        const _f64Buf = new ArrayBuffer(8);
        const _f64Dv = new DataView(_f64Buf);
        const decompF64 = (val) => {
          if (val === 0) return null;
          _f64Dv.setFloat64(0, val, false);
          const bits = _f64Dv.getBigUint64(0, false);
          const neg = (bits >> 63n) === 1n;
          const expRaw = Number((bits >> 52n) & 0x7ffn);
          const frac = bits & ((1n << 52n) - 1n);
          let m, e;
          if (expRaw === 0) { m = frac; e = -1074; }
          else { m = (1n << 52n) | frac; e = expRaw - 1075; }
          return { m: neg ? -m : m, e };
        };
        const exactDetPow2 = () => {
          const pts = [u, v, wR, wO];
          const ds = [];
          let eMin = Infinity;
          for (let pi = 0; pi < 4; pi++) {
            for (let k = 0; k < 3; k++) {
              const d = decompF64(pts[pi][k]);
              ds.push(d);
              if (d && d.e < eMin) eMin = d.e;
            }
          }
          if (eMin === Infinity) return null;
          const I = (idx) => ds[idx] ? (ds[idx].m << BigInt(ds[idx].e - eMin)) : 0n;
          const ax = I(3) - I(0), ay = I(4) - I(1), az = I(5) - I(2);
          const bx = I(6) - I(0), by = I(7) - I(1), bz = I(8) - I(2);
          const cx = I(9) - I(0), cy = I(10) - I(1), cz = I(11) - I(2);
          let det = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
          if (det === 0n) return null;
          if (det < 0n) det = -det;
          const hex = det.toString(16);
          const topNib = parseInt(hex[0], 16);
          const topBits = topNib >= 8 ? 4 : (topNib >= 4 ? 3 : (topNib >= 2 ? 2 : 1));
          const bitLen = (hex.length - 1) * 4 + topBits;
          const shift = Math.max(0, bitLen - 53);
          return { mant: Number(det >> BigInt(shift)), exp2: 3 * eMin + shift };
        };
        const ldexpSafe = (x, exp) => {
          if (x === 0) return 0;
          const effExp = Math.log2(Math.abs(x)) + exp;
          if (effExp > 1024.5) return x > 0 ? Infinity : -Infinity;
          if (effExp < -1076) return 0;
          let r = x, e = exp;
          while (e > 1020) { r *= Math.pow(2, 1020); e -= 1020; }
          while (e < -1020) { r *= Math.pow(2, -1020); e += 1020; }
          return r * Math.pow(2, e);
        };
        const dp = exactDetPow2();
        const eDec = decompF64(eLen);
        const hDec = decompF64(use1 ? h1 : h2);
        const distOpp = (!dp || !eDec || !hDec) ? 0 : ldexpSafe(dp.mant / (Number(eDec.m) * Number(hDec.m)), dp.exp2 - eDec.e - hDec.e);
        const hOpp = use1 ? h2 : h1;
        const distFloor = hOpp > 0 ? Math.min(1e-12, 1e-8 * hOpp) : 1e-12;
        const distTol = Number.isFinite(refBarySum)
          ? Math.max(distFloor, 1.5 * Math.sqrt(3) * 0.5 * cScale * Number.EPSILON * refBarySum)
          : Infinity;
        if (distOpp > distTol) return false;
        const sRef = use1 ? sr1 : sr2;
        const sOpp = use1 ? (b1x * a2x + b1y * a2y + b1z * a2z) : (b2x * a1x + b2y * a1y + b2z * a1z);
        return (sRef > 0 ? sOpp : -sOpp) > (hOpp > 0 ? 1e-6 * hOpp : 1e-12);
      }
      if (shared === 1) {
        const o1a = (s1a + 1) % 3, o1b = (s1a + 2) % 3, o2a = (s2a + 1) % 3, o2b = (s2a + 2) % 3;
        const dotN = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
        if (Math.abs(Math.abs(dotN) - 1) <= 1e-6) {
          const refPt = t1[s1a];
          const p0x = t2[o2a][0] - refPt[0], p0y = t2[o2a][1] - refPt[1], p0z = t2[o2a][2] - refPt[2];
          const p1x = t2[o2b][0] - refPt[0], p1y = t2[o2b][1] - refPt[1], p1z = t2[o2b][2] - refPt[2];
          const s10 = n1[0] * p0x + n1[1] * p0y + n1[2] * p0z;
          const s11 = n1[0] * p1x + n1[1] * p1y + n1[2] * p1z;
          const pairScale = Math.max(Math.hypot(p0x, p0y, p0z), Math.hypot(p1x, p1y, p1z));
          const sepTol = Math.max(1e-9, 1e-14 * pairScale, 16 * Number.EPSILON * cScale);
          if ((s10 > sepTol && s11 > sepTol) || (s10 < -sepTol && s11 < -sepTol)) return false;
          const d10 = Math.abs(s10);
          const d11 = Math.abs(s11);
          const copTol = Math.max(1e-7, 1e-12 * pairScale, 16 * Number.EPSILON * cScale);
          if (d10 <= copTol && d11 <= copTol) return trisOverlap2D(t1, t2, ax1[0], ax1[1], satSepTol);
        }
        return segTri3D(t1[o1a], t1[o1b], t2, n2, d2, ax2[0], ax2[1]) || segTri3D(t2[o2a], t2[o2b], t1, n1, d1, ax1[0], ax1[1]);
      }
      const r1 = t1[0], r2 = t2[0];
      const d20 = n1[0] * (t2[0][0] - r1[0]) + n1[1] * (t2[0][1] - r1[1]) + n1[2] * (t2[0][2] - r1[2]);
      const d21 = n1[0] * (t2[1][0] - r1[0]) + n1[1] * (t2[1][1] - r1[1]) + n1[2] * (t2[1][2] - r1[2]);
      const d22 = n1[0] * (t2[2][0] - r1[0]) + n1[1] * (t2[2][1] - r1[1]) + n1[2] * (t2[2][2] - r1[2]);
      const pairScale = Math.max(
        Math.hypot(t2[0][0] - r1[0], t2[0][1] - r1[1], t2[0][2] - r1[2]),
        Math.hypot(t2[1][0] - r1[0], t2[1][1] - r1[1], t2[1][2] - r1[2]),
        Math.hypot(t2[2][0] - r1[0], t2[2][1] - r1[1], t2[2][2] - r1[2]),
        Math.hypot(t1[1][0] - r2[0], t1[1][1] - r2[1], t1[1][2] - r2[2]),
        Math.hypot(t1[2][0] - r2[0], t1[2][1] - r2[1], t1[2][2] - r2[2])
      );
      const sepTol = Math.max(1e-9, 1e-14 * pairScale, 16 * Number.EPSILON * cScale);
      if ((d20 > sepTol && d21 > sepTol && d22 > sepTol) || (d20 < -sepTol && d21 < -sepTol && d22 < -sepTol)) return false;
      const d10 = n2[0] * (t1[0][0] - r2[0]) + n2[1] * (t1[0][1] - r2[1]) + n2[2] * (t1[0][2] - r2[2]);
      const d11 = n2[0] * (t1[1][0] - r2[0]) + n2[1] * (t1[1][1] - r2[1]) + n2[2] * (t1[1][2] - r2[2]);
      const d12 = n2[0] * (t1[2][0] - r2[0]) + n2[1] * (t1[2][1] - r2[1]) + n2[2] * (t1[2][2] - r2[2]);
      if ((d10 > sepTol && d11 > sepTol && d12 > sepTol) || (d10 < -sepTol && d11 < -sepTol && d12 < -sepTol)) return false;
      const copTol = Math.max(1e-7, 1e-12 * pairScale, 16 * Number.EPSILON * cScale);
      const dotN0 = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
      if (Math.abs(Math.abs(dotN0) - 1) <= 1e-6 && Math.abs(d20) <= copTol && Math.abs(d21) <= copTol && Math.abs(d22) <= copTol) return trisOverlap2D(t1, t2, ax1[0], ax1[1], satSepTol);
      for (let e = 0; e < 3; e++) {
        if (segTri3D(t1[e], t1[(e + 1) % 3], t2, n2, d2, ax2[0], ax2[1]) || segTri3D(t2[e], t2[(e + 1) % 3], t1, n1, d1, ax1[0], ax1[1])) return true;
      }
      return false;
    };

    if (triCount > 0 && !Number.isFinite(span)) {
      throw Error('Invalid mesh: bounding span overflowed finite float64 bounds');
    }
    const vScale = span > 0 ? span : 1;
    let scaledVolume = 0;

    for (let i = 0; i < triCount; i++) {
      const [a, b, c] = snap[i];

      const ab = sub(b, a);
      const ac = sub(c, a);
      const eScale = Math.max(Math.abs(ab[0]), Math.abs(ab[1]), Math.abs(ab[2]), Math.abs(ac[0]), Math.abs(ac[1]), Math.abs(ac[2]));
      const ka = qKey(a);
      const kb = qKey(b);
      const kc = qKey(c);

      if (!Number.isFinite(eScale)) {
        degenerateFaces++;
        throw Error('Invalid mesh: triangle edge span overflowed finite float64 bounds in STL facet ' + i);
      }
      if (eScale === 0) {
        degenerateFaces++;
        throw Error('Degenerate triangle detected in STL facet ' + i);
      }

      const sab = [ab[0] / eScale, ab[1] / eScale, ab[2] / eScale];
      const sac = [ac[0] / eScale, ac[1] / eScale, ac[2] / eScale];
      const sn = cross(sab, sac);
      const sLen = Math.hypot(sn[0], sn[1], sn[2]);
      const halfScaledLen2 = ((eScale * 0.5) * sLen) * eScale;
      const canceled = isTriCanceled(a, b, c, sab, sac, eScale, sLen);

      if (!Number.isFinite(sLen) || sLen === 0 || canceled || (Number.isFinite(halfScaledLen2) ? halfScaledLen2 <= 0.5e-9 : sLen <= 1e-12) || ka === kb || kb === kc || kc === ka) {
        degenerateFaces++;
        throw Error('Degenerate triangle detected in STL facet ' + i);
      }

      const un = [sn[0] / sLen, sn[1] / sLen, sn[2] / sLen];
      triNormals[i] = un;
      triPlaneD[i] = un[0] * a[0] + un[1] * a[1] + un[2] * a[2];
      triAxes[i] = projectAxis(un);
      triMinX[i] = Math.min(a[0], b[0], c[0]); triMaxX[i] = Math.max(a[0], b[0], c[0]);
      triMinY[i] = Math.min(a[1], b[1], c[1]); triMaxY[i] = Math.max(a[1], b[1], c[1]);
      triMinZ[i] = Math.min(a[2], b[2], c[2]); triMaxZ[i] = Math.max(a[2], b[2], c[2]);

      const va = getVid(ka);
      const vb = getVid(kb);
      const vc = getVid(kc);
      triVerts[i] = [va, vb, vc];
      vertTris[va].push(i);
      vertTris[vb].push(i);
      vertTris[vc].push(i);

      area += halfScaledLen2;
      const da = [(a[0] - ref[0]) / vScale, (a[1] - ref[1]) / vScale, (a[2] - ref[2]) / vScale];
      const db = [(b[0] - ref[0]) / vScale, (b[1] - ref[1]) / vScale, (b[2] - ref[2]) / vScale];
      const dc = [(c[0] - ref[0]) / vScale, (c[1] - ref[1]) / vScale, (c[2] - ref[2]) / vScale];
      scaledVolume += dot(da, cross(db, dc)) / 6;

      const faceEdges = [[va, vb], [vb, vc], [vc, va]];
      for (const [u, v] of faceEdges) {
        const lo = u < v ? u : v;
        const hi = u < v ? v : u;
        const edgeKey = lo + '|' + hi;
        const dir = u < v ? 1 : -1;
        let rec = edges.get(edgeKey);
        if (!rec) {
          rec = { count: 0, dir: 0, u: lo, v: hi, t0: i, t1: -1 };
          edges.set(edgeKey, rec);
        } else if (rec.count === 1) {
          rec.t1 = i;
        }
        rec.count++;
        rec.dir += dir;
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
      throw Error('Non-manifold edge detected: edge shared by more than 2 faces (' + nonManifoldEdges + ' non-manifold edges)');
    }
    if (flippedEdges > 0) {
      throw Error('Inconsistent triangle winding / flipped face detected: ' + flippedEdges + ' edges have matching orientation');
    }
    if (openEdges > 0) {
      if (!Number.isFinite(area)) {
        throw Error('Invalid mesh: surface area or volume overflowed finite float64 bounds (volume=' + volume + ', area=' + area + ')');
      }
      throw Error('Open boundary edges detected: mesh is not watertight (' + openEdges + ' open edges)');
    }
    volume = scaledVolume * vScale * vScale * vScale;
    if (!Number.isFinite(scaledVolume)) {
      throw Error('Invalid mesh: scaled signed volume is non-finite');
    }
    if (!(scaledVolume > 0)) {
      if (!Number.isFinite(volume) || !Number.isFinite(area)) {
        throw Error('Invalid mesh: surface area or volume overflowed finite float64 bounds (volume=' + volume + ', area=' + area + ')');
      }
      throw Error('Inverted mesh: signed volume is negative or zero (volume=' + volume + ', area=' + area + ')');
    }

    // O(|T|) single edge-connected shell, per-vertex star-fan connectivity & 3D BVH self-intersection check
    if (triCount > 0) {
      const triAdj = Array.from({ length: triCount }, () => []);
      const vertFanAdj = Array.from({ length: vertTris.length }, () => new Map());
      const addFanLink = (vid, tA, tB) => {
        let arr = vertFanAdj[vid].get(tA);
        if (!arr) { arr = []; vertFanAdj[vid].set(tA, arr); }
        arr.push(tB);
      };
      for (const rec of edges.values()) {
        triAdj[rec.t0].push(rec.t1);
        triAdj[rec.t1].push(rec.t0);
        addFanLink(rec.u, rec.t0, rec.t1);
        addFanLink(rec.u, rec.t1, rec.t0);
        addFanLink(rec.v, rec.t0, rec.t1);
        addFanLink(rec.v, rec.t1, rec.t0);
      }

      const visited = new Uint8Array(triCount);
      const queue = [0];
      visited[0] = 1;
      let qHead = 0;
      while (qHead < queue.length) {
        const cur = queue[qHead++];
        const nbs = triAdj[cur];
        for (let j = 0; j < nbs.length; j++) {
          const nb = nbs[j];
          if (!visited[nb]) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }
      if (queue.length !== triCount) {
        throw Error('Disconnected mesh shells detected: visited ' + queue.length + ' of ' + triCount + ' triangles');
      }

      for (let vid = 0; vid < vertTris.length; vid++) {
        const inc = vertTris[vid];
        if (inc.length === 0) continue;
        const fanMap = vertFanAdj[vid];
        const seenFan = new Set([inc[0]]);
        const fq = [inc[0]];
        let fHead = 0;
        while (fHead < fq.length) {
          const cur = fq[fHead++];
          const nbs = fanMap.get(cur);
          if (!nbs) continue;
          for (let j = 0; j < nbs.length; j++) {
            const nb = nbs[j];
            if (!seenFan.has(nb)) {
              seenFan.add(nb);
              fq.push(nb);
            }
          }
        }
        if (seenFan.size !== inc.length) {
          throw Error('Non-manifold pinch vertex detected at vertex ' + vid);
        }
      }

      // 3D AABB BVH self-intersection check
      const triCx = new Float64Array(triCount);
      const triCy = new Float64Array(triCount);
      const triCz = new Float64Array(triCount);
      const bvhIdx = new Int32Array(triCount);
      for (let i = 0; i < triCount; i++) {
        triCx[i] = 0.5 * (triMinX[i] + triMaxX[i]);
        triCy[i] = 0.5 * (triMinY[i] + triMaxY[i]);
        triCz[i] = 0.5 * (triMinZ[i] + triMaxZ[i]);
        bvhIdx[i] = i;
      }
      const bvhNodes = [];
      const buildNode = (start, count) => {
        let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity, bMinZ = Infinity, bMaxZ = -Infinity;
        let cMinX = Infinity, cMaxX = -Infinity, cMinY = Infinity, cMaxY = -Infinity, cMinZ = Infinity, cMaxZ = -Infinity;
        for (let k = start; k < start + count; k++) {
          const ti = bvhIdx[k];
          if (triMinX[ti] < bMinX) bMinX = triMinX[ti];
          if (triMaxX[ti] > bMaxX) bMaxX = triMaxX[ti];
          if (triMinY[ti] < bMinY) bMinY = triMinY[ti];
          if (triMaxY[ti] > bMaxY) bMaxY = triMaxY[ti];
          if (triMinZ[ti] < bMinZ) bMinZ = triMinZ[ti];
          if (triMaxZ[ti] > bMaxZ) bMaxZ = triMaxZ[ti];
          const cx = triCx[ti], cy = triCy[ti], cz = triCz[ti];
          if (cx < cMinX) cMinX = cx;
          if (cx > cMaxX) cMaxX = cx;
          if (cy < cMinY) cMinY = cy;
          if (cy > cMaxY) cMaxY = cy;
          if (cz < cMinZ) cMinZ = cz;
          if (cz > cMaxZ) cMaxZ = cz;
        }
        const nid = bvhNodes.length;
        if (count <= 8) {
          bvhNodes.push({ minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY, minZ: bMinZ, maxZ: bMaxZ, start, count, left: -1, right: -1 });
          return nid;
        }
        const spX = cMaxX - cMinX, spY = cMaxY - cMinY, spZ = cMaxZ - cMinZ;
        if (!(Math.max(spX, spY, spZ) > 1e-12)) {
          bvhNodes.push({ minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY, minZ: bMinZ, maxZ: bMaxZ, start, count, left: -1, right: -1 });
          return nid;
        }
        const cArr = spX >= spY && spX >= spZ ? triCx : (spY >= spZ ? triCy : triCz);
        const midVal = spX >= spY && spX >= spZ ? 0.5 * (cMinX + cMaxX) : (spY >= spZ ? 0.5 * (cMinY + cMaxY) : 0.5 * (cMinZ + cMaxZ));
        let lo = start, hi = start + count - 1;
        while (lo <= hi) {
          if (cArr[bvhIdx[lo]] < midVal) lo++;
          else { const tmp = bvhIdx[lo]; bvhIdx[lo] = bvhIdx[hi]; bvhIdx[hi] = tmp; hi--; }
        }
        let lc = lo - start;
        if (lc === 0 || lc === count) lc = count >> 1;
        bvhNodes.push({ minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY, minZ: bMinZ, maxZ: bMaxZ, start, count: 0, left: -1, right: -1 });
        const li = buildNode(start, lc);
        const ri = buildNode(start + lc, count - lc);
        bvhNodes[nid].left = li;
        bvhNodes[nid].right = ri;
        return nid;
      };
      const rootIdx = buildNode(0, triCount);
      const meshScale = Math.max(
        1,
        Math.abs(bounds[0][0]), Math.abs(bounds[1][0]),
        Math.abs(bounds[0][1]), Math.abs(bounds[1][1]),
        Math.abs(bounds[0][2]), Math.abs(bounds[1][2])
      );
      const aabbEps = Math.max(1e-9, 1e-12 * meshScale);
      const ov = (a, b) => a.minX <= b.maxX + aabbEps && a.maxX >= b.minX - aabbEps && a.minY <= b.maxY + aabbEps && a.maxY >= b.minY - aabbEps && a.minZ <= b.maxZ + aabbEps && a.maxZ >= b.minZ - aabbEps;
      const sp = n => (n.maxX - n.minX) + (n.maxY - n.minY) + (n.maxZ - n.minZ);
      const testPair = (i, j) => {
        if (triMaxX[i] + aabbEps < triMinX[j] || triMaxX[j] + aabbEps < triMinX[i]) return false;
        if (triMaxY[i] + aabbEps < triMinY[j] || triMaxY[j] + aabbEps < triMinY[i]) return false;
        if (triMaxZ[i] + aabbEps < triMinZ[j] || triMaxZ[j] + aabbEps < triMinZ[i]) return false;
        return trisSelfX(snap[i], triVerts[i], triNormals[i], triPlaneD[i], triAxes[i], snap[j], triVerts[j], triNormals[j], triPlaneD[j], triAxes[j]);
      };
      const sA = [rootIdx], sB = [rootIdx];
      while (sA.length > 0) {
        const ia = sA.pop(), ib = sB.pop(), na = bvhNodes[ia], nb = bvhNodes[ib];
        if (ia !== ib && !ov(na, nb)) continue;
        const aL = na.left < 0, bL = nb.left < 0;
        if (aL && bL) {
          if (ia === ib) {
            const end = na.start + na.count;
            for (let p = na.start; p < end; p++) {
              const ti = bvhIdx[p];
              for (let q = p + 1; q < end; q++) {
                const tj = bvhIdx[q];
                if (testPair(ti, tj)) throw Error('Self-intersecting mesh detected between triangles ' + Math.min(ti, tj) + ' and ' + Math.max(ti, tj));
              }
            }
          } else {
            const endA = na.start + na.count, endB = nb.start + nb.count;
            for (let p = na.start; p < endA; p++) {
              const ti = bvhIdx[p];
              for (let q = nb.start; q < endB; q++) {
                const tj = bvhIdx[q];
                if (testPair(ti, tj)) throw Error('Self-intersecting mesh detected between triangles ' + Math.min(ti, tj) + ' and ' + Math.max(ti, tj));
              }
            }
          }
        } else if (ia === ib) {
          sA.push(na.left, na.right, na.left); sB.push(na.left, na.right, na.right);
        } else if (aL) {
          sA.push(ia, ia); sB.push(nb.left, nb.right);
        } else if (bL) {
          sA.push(na.left, na.right); sB.push(ib, ib);
        } else if (sp(na) >= sp(nb)) {
          sA.push(na.left, na.right); sB.push(ib, ib);
        } else {
          sA.push(ia, ia); sB.push(nb.left, nb.right);
        }
      }
    }

    if (!Number.isFinite(area) || !Number.isFinite(volume)) {
      throw Error('Invalid mesh: surface area or volume overflowed finite float64 bounds (volume=' + volume + ', area=' + area + ')');
    }
    if (!(volume > 0)) {
      throw Error('Inverted mesh: signed volume is negative or zero (volume=' + volume + ', area=' + area + ')');
    }

    return {
      watertight: openEdges === 0 && nonManifoldEdges === 0 && flippedEdges === 0 && volume > 0,
      volume,
      area,
      bounds,
      triangles: triCount,
      vertices: vertMap.size,
      openEdges,
      nonManifoldEdges,
      flippedEdges,
      degenerateFaces
    };
  }

 return {settings,validateMechanical,dimensions,build,audit,stl,scad,parseSTL,auditTopology};
})();if(typeof module==="object")module.exports=EnclosureMesh;else globalThis.EnclosureMesh=EnclosureMesh;
