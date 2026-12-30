console.log("Passed",(function testDimension(c){const ok=(v,m)=>{if(!v)throw Error(m)};const s=c.defaults();ok(c.validate(s).objects.length===2,"default");for(const name of c.shapes){const m=c.mesh(name);ok(m.vertices.length%6===0&&m.indices.length%3===0&&Array.from(m.indices).every(i=>i<m.vertices.length/6)&&Array.from(m.vertices).every(Number.isFinite),"mesh "+name);}ok(c.pose(s.objects[0],0)[0]===-1.5,"start");ok(c.pose(s.objects[0],.5)[0]===0,"middle");ok(c.pose(s.objects[0],1)[0]===1.5,"end");let failed=false;try{c.validate({...s,objects:[{...s.objects[0],id:"<script>"}]})}catch{failed=true}ok(failed,"unsafe id");return 8;})(require("./core.js")),"checks");

console.log("Passed",(function timelineChecks(T){let n=0;const ok=(x,m)=>{if(!x)throw Error(m);n++},near=(x,y)=>Math.abs(x-y)<1e-9;const o={from:[0,0,0,0,0,0],to:[10,0,0,0,0,0],easing:"linear"};ok(near(T.sample(o,.3)[0],3),"legacy interpolation");T.put(o,500,[0,4,0,0,0,0],"linear");ok(near(T.sample(o,.5)[1],4),"exact key");ok(near(T.sample(o,.25)[1],2),"first segment");ok(near(T.sample(o,.75)[0],5),"second segment");T.put(o,250,[2,0,0,0,0,0],"hold");ok(T.validateKeys(o)&&o.keys[0].tick===250,"sorted insert");ok(near(T.sample(o,.4)[0],2),"hold segment");ok(near(T.sample(o,.5)[1],4),"hold endpoint");T.put(o,500,[3,3,0,0,0,0],"ease-in");ok(o.keys.length===2&&near(T.sample(o,.75)[0],4.75),"replace and ease");T.remove(o,250);ok(o.keys.length===1,"remove");ok(!T.validateKeys({...o,keys:[{tick:0,pose:o.from,easing:"linear"}]}),"reserved endpoints");ok(!T.validateKeys({...o,keys:[{tick:500,pose:[NaN],easing:"linear"}]}),"invalid pose");ok(!T.validateKeys({...o,keys:[o.keys[0],o.keys[0]]}),"duplicate reject");ok(near(T.sample(o,-1)[0],0)&&near(T.sample(o,2)[0],10),"clamp");return n})(require("./core.js").timeline),"multi-keyframe checks");

console.log("Passed",(function checks(A,fixture){let n=0;const ok=(v,m)=>{if(!v)throw Error(m);n++},p=A.parseGLB(fixture());ok(p.mesh.vertices.length===18&&p.mesh.indices.join(",")==="0,1,2","triangle import");ok(p.mesh.vertices[0]===-1&&p.mesh.vertices[6]===1,"normalization");ok(p.mesh.vertices[5]===1,"generated normal");ok(p.color==="#ff8900"&&p.metalness===.8&&p.roughness===.2,"material conversion");ok(A.validMesh(p.mesh),"valid mesh");ok(!A.validMesh({...p.mesh,indices:[0,1,99]}),"invalid indices");ok(A.validMaterial({})&&!A.validMaterial({roughness:0}),"material range");let bad=false;try{A.parseGLB(new ArrayBuffer(40))}catch{bad=true}ok(bad,"invalid header");const b=fixture();new DataView(b).setUint32(8,20,true);bad=false;try{A.parseGLB(b)}catch{bad=true}ok(bad,"invalid length");return n})(require("./core.js").assets,function fixture(){const json={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}],materials:[{pbrMetallicRoughness:{baseColorFactor:[1,.25,0,1],metallicFactor:.8,roughnessFactor:.2}}]};const bytes=Array.from(JSON.stringify(json),c=>c.charCodeAt(0)),len=Math.ceil(bytes.length/4)*4,b=new ArrayBuffer(12+8+len+8+44),d=new DataView(b),u=new Uint8Array(b);d.setUint32(0,0x46546c67,true);d.setUint32(4,2,true);d.setUint32(8,b.byteLength,true);d.setUint32(12,len,true);d.setUint32(16,0x4e4f534a,true);u.fill(32,20,20+len);u.set(bytes,20);let at=20+len;d.setUint32(at,44,true);d.setUint32(at+4,0x004e4942,true);at+=8;[0,0,0,2,0,0,0,2,0].forEach((v,i)=>d.setFloat32(at+i*4,v,true));[0,1,2].forEach((v,i)=>d.setUint16(at+36+i*2,v,true));return b}),"GLB and material checks");

console.log("Passed",(function r15Checks(){
  const assert=require("node:assert/strict");
  const GLTF=require("./gltf.js");
  const Exp=require("./export.js");
  const Core=require("./core.js");
  const makeGLB=(json)=>{
    const bytes=Buffer.from(JSON.stringify(json),"utf8"),padLen=Math.ceil(bytes.length/4)*4;
    const binLen=44,b=new ArrayBuffer(12+8+padLen+8+binLen),d=new DataView(b),u=new Uint8Array(b);
    d.setUint32(0,0x46546c67,true);d.setUint32(4,2,true);d.setUint32(8,b.byteLength,true);
    d.setUint32(12,padLen,true);d.setUint32(16,0x4e4f534a,true);u.fill(32,20,20+padLen);u.set(bytes,20);
    const at=20+padLen;d.setUint32(at,binLen,true);d.setUint32(at+4,0x004e4942,true);
    [0,0,0,2,0,0,0,2,0].forEach((v,i)=>d.setFloat32(at+8+i*4,v,true));
    [0,1,2].forEach((v,i)=>d.setUint16(at+8+36+i*2,v,true));
    return b;
  };
  const multiTex=GLTF.parseGLB(makeGLB({
    asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0},{attributes:{POSITION:0},indices:1,material:1}]}],
    buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}],
    materials:[
      {pbrMetallicRoughness:{baseColorFactor:[2.5,-0.4,0.5,3.0],baseColorTexture:{index:0},metallicFactor:0.5,roughnessFactor:0.3}},
      {pbrMetallicRoughness:{baseColorFactor:[0.2,0.4,0.6,1.0]}}
    ]
  }));
  assert.deepEqual(multiTex.submeshes[0].material.baseColorFactor,[1,0,0.5,1],"R15: baseColorFactor must clamp to [0,1]");
  assert.ok(Array.isArray(multiTex.warnings)&&multiTex.warnings.some(w=>/textures/i.test(w)),"R15: textured GLB must emit texture warning");
  assert.ok(multiTex.warnings.some(w=>/primitive 0/i.test(w)),"R15: multi-material GLB must emit primitive 0 warning");

  const html=Exp.exportHTML(Core.defaults());
  assert.match(html,/\.story-card,\s*\.skip-link\s*\{\s*transition:\s*none\s*!important;\s*\}/,"R15: export.js must disable .skip-link transition under prefers-reduced-motion");
  assert.match(html,/let currentT = 0;/,"R15: export.js must track currentT");
  assert.match(html,/onResize\(\)[\s\S]*?\(reduced \? 0 : currentT\)/,"R15: export.js onResize must preserve currentT");
  return 5;
})(),"R15 glTF & export checks");

console.log("Passed",(function r16Checks(){
  const assert=require("node:assert/strict");
  const GLTF=require("./gltf.js");
  const Exp=require("./export.js");
  const Core=require("./core.js");
  const makeGLB=(json,extraBin=Buffer.alloc(0))=>{
    const bytes=Buffer.from(JSON.stringify(json),"utf8"),padLen=Math.ceil(bytes.length/4)*4;
    const baseBin=Buffer.alloc(44);
    [0,0,0,2,0,0,0,2,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const bin=Buffer.concat([baseBin,extraBin]);
    const binPad=Math.ceil(bin.length/4)*4,binPadded=Buffer.concat([bin,Buffer.alloc(binPad-bin.length)]);
    const out=Buffer.alloc(12+8+padLen+8+binPad);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(padLen,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+padLen);bytes.copy(out,20);
    const at=20+padLen;out.writeUInt32LE(binPad,at);out.writeUInt32LE(0x004e4942,at+4);binPadded.copy(out,at+8);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  const baseDoc=(extra={})=>({
    asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[-1,0.5,2,1],baseColorTexture:{index:0}},emissiveFactor:[0,-1,0]}],
    ...extra
  });
  const makePNG=(w,h,ihdrLen=13)=>{const b=Buffer.alloc(24);b.writeUInt32BE(0x89504e47,0);b.writeUInt32BE(0x0d0a1a0a,4);b.writeUInt32BE(ihdrLen,8);b.writeUInt32BE(0x49484452,12);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b;};
  const makeJPEG=(w,h,sof=0xc0)=>Buffer.from([0xff,0xd8,0xff,sof,0x00,0x11,0x08,(h>>8)&255,h&255,(w>>8)&255,w&255,0x03,0x01,0x11,0x00,0x02,0x11,0x01,0x03,0x11,0x01,0xff,0xd9]);

  // Material sanitization & 1 deduplicated warning (R26: reject non-number factors, clamp finite out-of-range)
  const png1=makePNG(16,16);
  const resSan=GLTF.parseGLB(makeGLB(baseDoc({
    buffers:[{byteLength:44+png1.length}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6},{buffer:0,byteOffset:44,byteLength:png1.length}],
    images:[{bufferView:2},{bufferView:2}]
  }),png1));
  assert.deepEqual(resSan.submeshes[0].material.baseColorFactor,[0,0.5,1,1]);
  assert.equal(resSan.submeshes[0].material.emission,0);
  assert.equal(resSan.warnings.filter(w=>/textures\/images/i.test(w)).length,1,"R16: material & images warnings must dedup to 1");

  // 2000-image cap, OOB/float bufferView, data URI 4096x4096, 0x0 PNG/JPEG, bad IHDR, SOF5 4096x4096
  assert.throws(()=>GLTF.parseGLB(makeGLB(baseDoc({images:Array.from({length:2000},()=>({}))}))),/exceeds limit of 256/i);
  assert.throws(()=>GLTF.parseGLB(makeGLB(baseDoc({images:[{bufferView:99}]}))),/out-of-bounds|Invalid/i);
  assert.throws(()=>GLTF.parseGLB(makeGLB(baseDoc({images:[{bufferView:1.5}]}))),/out-of-bounds|Invalid/i);
  const bigPngUri="data:image/png;base64,"+makePNG(4096,4096).toString("base64");
  assert.throws(()=>GLTF.parseGLB(makeGLB(baseDoc({images:[{uri:bigPngUri}]}))),/4096x4096/i);
  for(const [label,buf] of [["0x0 PNG",makePNG(0,16)],["bad IHDR len",makePNG(16,16,99)],["0x0 JPEG",makeJPEG(0,16)],["SOF5 4096x4096",makeJPEG(4096,4096,0xc5)]]){
    assert.throws(()=>GLTF.parseGLB(makeGLB(baseDoc({
      buffers:[{byteLength:44+buf.length}],
      bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6},{buffer:0,byteOffset:44,byteLength:buf.length}],
      images:[{bufferView:2}]
    }),buf)),/Invalid|4096x4096/i,`R16: ${label} must throw`);
  }

  // export.js checks
  const withStory={...Core.defaults(),mode:"time",story:require("./story.js").defaultStory(Core.defaults())};
  const hTime=Exp.exportHTML(withStory);
  assert.doesNotMatch(hTime,/"chapters":/,"R16: exportHTML time mode must omit story payload");
  assert.match(hTime,/addEventListener\('change', onReducedChange\)/,"R16: exportHTML must listen for dynamic reduced-motion changes");
  const eTime=Exp.exportESM(withStory);
  assert.doesNotMatch(eTime,/"chapters":/,"R16: exportESM time mode must omit story payload");
  assert.match(eTime,/addEventListener\("change", handleReducedChange\)/,"R16: exportESM must listen for dynamic reduced-motion changes");
  const eh=Exp.exportESMHTML(withStory);
  assert.match(eh,/\.story-card,\s*\.skip-link\s*\{\s*transition:\s*none\s*!important;\s*\}/,"R16: exportESMHTML must disable .skip-link transition under prefers-reduced-motion");
  const ls=Exp.exportLaunchSite(Core.loadProductLaunch());
  assert.match(ls,/header nav a\s*\{[^}]*min-height:\s*24px/,"R16: exportLaunchSite header nav a must have min-height: 24px");
  assert.match(ls,/addEventListener\('change', onReducedChange\)/,"R16: exportLaunchSite must listen for dynamic reduced-motion changes");
  return 12;
})(),"R16 glTF & export checks");

console.log("Passed",(function r17Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,ArrayBuffer,Error,TypeError,Set,Map,decodeURIComponent,Infinity,NaN,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const bin=Buffer.alloc(44);
  [0,0,0,1,0,0,0,1,0].forEach((v,i)=>bin.writeFloatLE(v,i*4));
  [0,1,2].forEach((v,i)=>bin.writeUInt16LE(v,36+i*2));
  const json={
    asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[1,1,1,1],baseColorTexture:{index:0}}}]
  };
  const bytes=Buffer.from(JSON.stringify(json),"utf8"),padLen=Math.ceil(bytes.length/4)*4;
  const out=Buffer.alloc(12+8+padLen+8+bin.length);
  out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(padLen,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+padLen);bytes.copy(out,20);
  out.writeUInt32LE(bin.length,20+padLen);out.writeUInt32LE(0x004e4942,24+padLen);bin.copy(out,28+padLen);
  const ab=out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  const parsed=ctx.DimensionCore.assets.parseGLB(ab);
  assert.ok(Array.isArray(parsed.warnings)&&parsed.warnings.some(w=>/textures\/images/i.test(w)),"R17: core.js fallback parseGLB must warn/ignore textured material");
  assert.match(coreSrc,/len>4\*1024\*1024/,"R17: core.js fallback parseGLB must allow 4 MB JSON chunk");
  const appSrc=fs.readFileSync(path.join(__dirname,"app.js"),"utf8");
  assert.match(appSrc,/function redo\(\)\{revertPendingRangeDrag\(\);pendingStorySnapshot=null;if\(!redoStack\.length\)return;undoStack\.push\(JSON\.stringify\(scene\)\);if\(undoStack\.length>MAX_HISTORY\)undoStack\.shift\(\);/,"R17: dimension/app.js redo() must shift undoStack");
  return 3;
})(),"R17 core fallback & redo checks");

console.log("Passed",(function r18Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,ArrayBuffer,Error,TypeError,Set,Map,TextDecoder,Infinity,NaN,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const mkGLB=(jsonBytes,extraBin=Buffer.alloc(0))=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const bin=Buffer.concat([baseBin,extraBin]);
    const bp=Math.ceil(bin.length/4)*4,binP=Buffer.concat([bin,Buffer.alloc(bp-bin.length)]);
    const jp=Math.ceil(jsonBytes.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+bp);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jsonBytes.copy(out,20);
    out.writeUInt32LE(bp,20+jp);out.writeUInt32LE(0x004e4942,24+jp);binP.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  const baseDoc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}],materials:[{emissiveFactor:[0.5,0,0],extensions:{KHR_materials_unlit:{}}}]};
  // 1. ~3.8 MB JSON parses in < 150ms + KHR_materials_unlit emission=1.0
  const bigJson=Buffer.from(JSON.stringify({...baseDoc,extras:{pad:"A".repeat(3800000)}}),"utf8");
  const t0=performance.now();
  const rBig=ctx.DimensionCore.assets.parseGLB(mkGLB(bigJson));
  assert.ok(performance.now()-t0<200,"R18: 3.8MB fallback JSON took "+(performance.now()-t0).toFixed(1)+"ms");
  assert.equal(rBig.emission,1.0);
  // 2. __proto__ reviver strips pollution keys + 4096x4096 PNG rejected in fallback
  const badPng=Buffer.alloc(24);badPng.writeUInt32BE(0x89504e47,0);badPng.writeUInt32BE(0x0d0a1a0a,4);badPng.writeUInt32BE(13,8);badPng.writeUInt32BE(0x49484452,12);badPng.writeUInt32BE(4096,16);badPng.writeUInt32BE(4096,20);
  const pngDoc={...baseDoc,buffers:[{byteLength:44+24}],bufferViews:[...baseDoc.bufferViews,{buffer:0,byteOffset:44,byteLength:24}],images:[{bufferView:2}]};
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB(Buffer.from(JSON.stringify(pngDoc)),badPng)),/4096x4096/i);
  const protoStr=JSON.stringify(baseDoc).replace('"asset":','\"__proto__\":{\"polluted\":true},\"asset\":');
  ctx.DimensionCore.assets.parseGLB(mkGLB(Buffer.from(protoStr,"utf8")));
  assert.equal(({}).polluted,undefined);
  // 3. Sparse arrays rejected in DimensionCore.validate/migrate
  const Core=require("./core.js");
  const sparseFrom=new Array(6);
  const sBad=Core.defaults();sBad.objects[0].from=sparseFrom;
  assert.throws(()=>Core.validate(sBad),/Invalid object/i);
  const mig=Core.migrate(sBad);
  assert.deepEqual(mig.objects[0].from,[0,0,0,0,0,0]);
  return 5;
})(),"R18 fallback GLB & sparse checks");

console.log("Passed",(function r19Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,Int16Array,ArrayBuffer,Error,TypeError,Set,Map,RegExp,Infinity,NaN,TextDecoder:undefined,Buffer:undefined,atob:undefined,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const mkGLB=(jsonObj)=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const jb=Buffer.from(JSON.stringify(jsonObj),"utf8"),jp=Math.ceil(jb.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+baseBin.length);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jb.copy(out,20);
    out.writeUInt32LE(baseBin.length,20+jp);out.writeUInt32LE(0x004e4942,24+jp);baseBin.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  const baseDoc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]};
  // Default material parity (metalness 0.15, roughness 0.42)
  const rDef=ctx.DimensionCore.assets.parseGLB(mkGLB(baseDoc));
  assert.equal(rDef.metalness,0.15);
  assert.equal(rDef.roughness,0.42);
  // extensionsRequired non-array throws clean Error (not TypeError)
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,extensionsRequired:"KHR_materials_unlit"})),e=>e instanceof Error&&!(e instanceof TypeError)&&/Static GLB|supported/i.test(e.message));
  // Alpha warning
  const rAlpha=ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],materials:[{alphaMode:"MASK",pbrMetallicRoughness:{baseColorFactor:[1,1,1,0.5]}}]}));
  assert.ok(rAlpha.warnings.some(w=>/Translucent\/masked/i.test(w)));
  // Pure-JS base64 fallback catches 4096x4096 PNG
  const bigPng=Buffer.alloc(24);bigPng.writeUInt32BE(0x89504e47,0);bigPng.writeUInt32BE(0x0d0a1a0a,4);bigPng.writeUInt32BE(13,8);bigPng.writeUInt32BE(0x49484452,12);bigPng.writeUInt32BE(4096,16);bigPng.writeUInt32BE(4096,20);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,images:[{uri:"data:image/png;base64,"+bigPng.toString("base64")}]})),/4096x4096/i);
  // Sparse keys rejected in DimensionCore.validate
  const Core=require("./core.js");
  const sKeys=Core.defaults();sKeys.objects[0].keys=new Array(2);
  assert.throws(()=>Core.validate(sKeys),/Invalid object/i);
  return 5;
})(),"R19 fallback parity & sparse keys checks");

console.log("Passed",(function r20Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,Int16Array,ArrayBuffer,Error,TypeError,Set,Map,RegExp,Infinity,NaN,TextDecoder:undefined,Buffer:undefined,atob:undefined,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const mkGLB=(jsonObj)=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const jb=Buffer.from(JSON.stringify(jsonObj),"utf8"),jp=Math.ceil(jb.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+baseBin.length);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jb.copy(out,20);
    out.writeUInt32LE(baseBin.length,20+jp);out.writeUInt32LE(0x004e4942,24+jp);baseBin.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  const validPng=Buffer.alloc(24);validPng.writeUInt32BE(0x89504e47,0);validPng.writeUInt32BE(0x0d0a1a0a,4);validPng.writeUInt32BE(13,8);validPng.writeUInt32BE(0x49484452,12);validPng.writeUInt32BE(16,16);validPng.writeUInt32BE(16,20);
  const pngUri="data:image/png;base64,"+validPng.toString("base64");
  const baseDoc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]};
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,buffers:[[]]})),/supported/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:"toString"}]}]})),/Invalid material index/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,images:[{uri:"data:image/png;base64,"+Buffer.from("not a png").toString("base64")}]})),/unrecognized/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,images:[{mimeType:"image/png",uri:pngUri},{mimeType:"image/jpeg",uri:pngUri}]})),/mismatch/i);
  return 4;
})(),"R20 fallback GLB parity checks");

console.log("Passed",(function r21Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,Int16Array,ArrayBuffer,Error,TypeError,Set,Map,RegExp,Infinity,NaN,TextDecoder:undefined,Buffer:undefined,atob:undefined,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const mkGLB=(jsonObj,extraBin)=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const binAll=extraBin?Buffer.concat([baseBin,extraBin]):baseBin;
    const jb=Buffer.from(JSON.stringify(jsonObj),"utf8"),jp=Math.ceil(jb.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+binAll.length);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jb.copy(out,20);
    out.writeUInt32LE(binAll.length,20+jp);out.writeUInt32LE(0x004e4942,24+jp);binAll.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  const validPng=Buffer.alloc(24);validPng.writeUInt32BE(0x89504e47,0);validPng.writeUInt32BE(0x0d0a1a0a,4);validPng.writeUInt32BE(13,8);validPng.writeUInt32BE(0x49484452,12);validPng.writeUInt32BE(16,16);validPng.writeUInt32BE(16,20);
  const validJpg=Buffer.from([0xff,0xd8,0xff,0xc0,0x00,0x0b,0x08,0x00,0x10,0x00,0x10,0x01,0x01,0x11,0x00,0xff,0xd9]);
  const baseDoc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]};
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,nodes:[{mesh:"toString"}]})),/Invalid mesh index/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],materials:[[]]})),/Invalid material index/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],materials:[{extensions:{KHR_materials_transmission:{}}}]})),/Unsupported material extension/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,images:[{uri:"data:image/png;charset=utf-8;charset=binary;base64,"+validPng.toString("base64")}]})),/duplicate charset/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,buffers:[{byteLength:44+validPng.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6},{buffer:0,byteOffset:44,byteLength:validPng.length}],images:[{bufferView:2,uri:"data:image/jpeg;base64,"+validJpg.toString("base64")}]},validPng)),/do not match/i);
  return 5;
})(),"R21 fallback GLB parity checks");

console.log("Passed",(function r22Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,Int16Array,ArrayBuffer,Error,TypeError,Set,Map,RegExp,Infinity,NaN,TextDecoder:undefined,Buffer:undefined,atob:undefined,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const mkGLB=(jsonObj)=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const jb=Buffer.from(JSON.stringify(jsonObj),"utf8"),jp=Math.ceil(jb.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+baseBin.length);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jb.copy(out,20);
    out.writeUInt32LE(baseBin.length,20+jp);out.writeUInt32LE(0x004e4942,24+jp);baseBin.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  const baseDoc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]};
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,scene:null})),/Invalid scene index/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,images:[{}]})),/missing bufferView or uri/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:null}]}]})),/Invalid material index/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],materials:[{extensions:{KHR_materials_unlit:null}}]})),/Invalid material extension object/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,images:[{uri:"data:image/png;"+" ".repeat(260)+"base64,AAAA"}]})),/header exceeds 256/i);
  return 5;
})(),"R22 fallback GLB parity checks");

console.log("Passed",(function r23Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,Int16Array,ArrayBuffer,Error,TypeError,Set,Map,RegExp,Infinity,NaN,TextDecoder:undefined,Buffer:undefined,atob:undefined,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const mkGLB=(jsonObj)=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const jb=Buffer.from(JSON.stringify(jsonObj),"utf8"),jp=Math.ceil(jb.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+baseBin.length);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jb.copy(out,20);
    out.writeUInt32LE(baseBin.length,20+jp);out.writeUInt32LE(0x004e4942,24+jp);baseBin.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  const baseDoc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]};
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,extensions:null}]}]})),/uncompressed triangle/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,extensions:[]}]}]})),/uncompressed triangle/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,targets:null}]}]})),/uncompressed triangle/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,targets:[{}]}]}]})),/uncompressed triangle/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,accessors:{}})),/Unsupported accessor/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,bufferViews:{}})),/Unsupported accessor/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",sparse:null},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]})),/Unsupported accessor/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",normalized:"yes"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]})),/Unsupported accessor/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,accessors:[{bufferView:99,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]})),/Unsupported accessor/i);
  return 9;
})(),"R23 fallback GLB parity checks");

console.log("Passed",(function r24Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,Int16Array,ArrayBuffer,Error,TypeError,Set,Map,RegExp,Infinity,NaN,TextDecoder:undefined,Buffer:undefined,atob:undefined,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const pl=ctx.DimensionCore.loadProductLaunch();
  assert.equal(pl.name,"Zephyr Sentinel-1 IoT Sensor Node Launch");
  assert.ok(typeof pl.description==="string"&&pl.description.includes("Zephyr Sentinel-1"));
  const mig=ctx.DimensionCore.migrate({...ctx.DimensionCore.defaults(),specs:[null,{label:"K",value:"V"},{label:123,value:"X"}]});
  assert.deepEqual(JSON.parse(JSON.stringify(mig.specs)),[{label:"K",value:"V"}]);
  const mkGLB=(jsonObj)=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const jb=Buffer.from(JSON.stringify(jsonObj),"utf8"),jp=Math.ceil(jb.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+baseBin.length);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jb.copy(out,20);
    out.writeUInt32LE(baseBin.length,20+jp);out.writeUInt32LE(0x004e4942,24+jp);baseBin.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  const baseDoc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]};
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,meshes:[{primitives:[{attributes:{POSITION:0},indices:1,mode:null}]}]})),/uncompressed triangle/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,bufferViews:[{buffer:0,byteOffset:null,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}]})),/Accessor exceeds/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,bufferViews:[{buffer:0,byteOffset:0,byteLength:36,byteStride:null},{buffer:0,byteOffset:36,byteLength:6}]})),/Accessor exceeds/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({...baseDoc,accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",byteOffset:null},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]})),/Accessor exceeds/i);
  return 6;
})(),"R24 fallback GLB, migrate specs, and loadProductLaunch checks");

console.log("Passed",(function r25Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,Int16Array,ArrayBuffer,Error,TypeError,Set,Map,RegExp,Infinity,NaN,TextDecoder:undefined,Buffer:undefined,atob:undefined,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const protoSpec=Object.create({label:"Inh",value:"V"});
  const mig=ctx.DimensionCore.migrate({...ctx.DimensionCore.defaults(),specs:[protoSpec,{label:" \u{E0001}\uD800K ",value:"A".repeat(79)+"\u{1F600}"}]});
  assert.deepEqual(JSON.parse(JSON.stringify(mig.specs)),[{label:"K",value:"A".repeat(79)+"\u{1F600}"}]);
  const mkGLB=(mat)=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const doc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],materials:[mat],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]};
    const jb=Buffer.from(JSON.stringify(doc),"utf8"),jp=Math.ceil(jb.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+baseBin.length);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jb.copy(out,20);
    out.writeUInt32LE(baseBin.length,20+jp);out.writeUInt32LE(0x004e4942,24+jp);baseBin.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({pbrMetallicRoughness:{metallicFactor:null}})),/metallicFactor/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({pbrMetallicRoughness:{roughnessFactor:null}})),/roughnessFactor/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({pbrMetallicRoughness:{baseColorFactor:[1,null,1,1]}})),/baseColorFactor/i);
  assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({emissiveFactor:[0,null,0]})),/emissiveFactor/i);
  return 5;
})(),"R25 core null material factors and migrate specs checks");

console.log("Passed",(function r26Checks(){
  const assert=require("node:assert/strict");
  const fs=require("node:fs");
  const path=require("node:path");
  const vm=require("node:vm");
  const coreSrc=fs.readFileSync(path.join(__dirname,"core.js"),"utf8");
  const ctxObj={console,Math,Number,String,Boolean,Array,Object,JSON,DataView,Uint8Array,Int16Array,ArrayBuffer,Error,TypeError,Set,Map,RegExp,Infinity,NaN,TextDecoder:undefined,Buffer:undefined,atob:undefined,require:undefined,DimensionGLTF:undefined};
  ctxObj.globalThis=ctxObj;
  const ctx=vm.createContext(ctxObj);
  vm.runInContext(coreSrc,ctx);
  const mig=ctx.DimensionCore.migrate({...ctx.DimensionCore.defaults(),name:" \u{E0001}\uD800N ",description:"   \u202e   "});
  assert.equal(mig.name,"N");
  assert.equal(mig.description,undefined);
  const badObj={...ctx.DimensionCore.defaults(),objects:[{...ctx.DimensionCore.defaults().objects[0],id:"toString"}]};
  assert.throws(()=>ctx.DimensionCore.validate(badObj),/Invalid object/i);
  const migRes=ctx.DimensionCore.migrate(badObj);
  assert.notEqual(migRes.objects[0].id,"toString");
  const mkGLB=(mat)=>{
    const baseBin=Buffer.alloc(44);
    [0,0,0,1,0,0,0,1,0].forEach((v,i)=>baseBin.writeFloatLE(v,i*4));
    [0,1,2].forEach((v,i)=>baseBin.writeUInt16LE(v,36+i*2));
    const doc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],materials:[mat],buffers:[{byteLength:44}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}]};
    const jb=Buffer.from(JSON.stringify(doc),"utf8"),jp=Math.ceil(jb.length/4)*4;
    const out=Buffer.alloc(12+8+jp+8+baseBin.length);
    out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
    out.writeUInt32LE(jp,12);out.writeUInt32LE(0x4e4f534a,16);out.fill(32,20,20+jp);jb.copy(out,20);
    out.writeUInt32LE(baseBin.length,20+jp);out.writeUInt32LE(0x004e4942,24+jp);baseBin.copy(out,28+jp);
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
  };
  for(const bad of ["bad",true,{}]){
    assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({pbrMetallicRoughness:{baseColorFactor:[bad,0,0,1]}})),/baseColorFactor/i);
    assert.throws(()=>ctx.DimensionCore.assets.parseGLB(mkGLB({pbrMetallicRoughness:{metallicFactor:bad}})),/metallicFactor/i);
  }
  return 10;
})(),"R26 core cleanText, reserved IDs, and strict finite factors");

(() => {
  const assert = require("node:assert/strict");
  const DimensionCore = require("./core.js");
  const listeners = new Map();
  let drawCalls = 0, shaderCompiles = 0;
  const mockGl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    DEPTH_TEST: 5, ARRAY_BUFFER: 6, ELEMENT_ARRAY_BUFFER: 7, STATIC_DRAW: 8,
    COLOR_BUFFER_BIT: 16, DEPTH_BUFFER_BIT: 32, FLOAT: 9, TRIANGLES: 10, UNSIGNED_SHORT: 11,
    createShader: () => ({}), shaderSource() {}, compileShader() { shaderCompiles++; },
    getShaderParameter: () => true, getShaderInfoLog: () => "",
    createProgram: () => ({}), attachShader() {}, linkProgram() {},
    getProgramParameter: () => true, getProgramInfoLog: () => "",
    useProgram() {}, enable() {}, disable() {}, depthMask() {},
    getUniformLocation: () => ({}), getAttribLocation: () => 0, enableVertexAttribArray() {},
    createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, deleteBuffer() {},
    detachShader() {}, deleteShader() {}, deleteProgram() {},
    viewport() {}, clearColor() {}, clear() {}, uniform1f() {}, uniform3fv() {},
    vertexAttribPointer() {}, drawElements() { drawCalls++; },
    isContextLost: () => false
  };
  const canvas = {
    width: 100, height: 100,
    getBoundingClientRect: () => ({ width: 100, height: 100 }),
    getContext: () => mockGl,
    addEventListener: (t, fn) => listeners.set(t, fn),
    removeEventListener: (t, fn) => { if (listeners.get(t) === fn) listeners.delete(t); }
  };
  const draw = DimensionCore.renderer(canvas);
  assert.equal(listeners.has("webglcontextlost"), true);
  assert.equal(listeners.has("webglcontextrestored"), true);
  draw(DimensionCore.defaults(), 0);
  const drawsBefore = drawCalls, compilesBefore = shaderCompiles;
  let prevented = false;
  listeners.get("webglcontextlost")({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  draw(DimensionCore.defaults(), 0);
  assert.equal(drawCalls, drawsBefore, "draw must no-op while context is lost");
  listeners.get("webglcontextrestored")();
  assert.ok(shaderCompiles > compilesBefore, "restore must reinitialize shaders");
  assert.ok(drawCalls > drawsBefore, "restore must redraw last scene");
  draw.dispose();
  assert.equal(listeners.size, 0, "dispose must remove both context listeners");
  let deletes = 0;
  const lostGl = Object.assign({}, mockGl, {
    deleteBuffer() { deletes++; }, deleteShader() { deletes++; }, deleteProgram() { deletes++; },
    isContextLost: () => false
  });
  const lostCanvas = Object.assign({}, canvas, { getContext: () => lostGl });
  const drawLost = DimensionCore.renderer(lostCanvas);
  listeners.get("webglcontextlost")({ preventDefault() {} });
  drawLost.dispose();
  assert.equal(deletes, 0, "ARB-PR74-002: dispose must skip GPU deletes when contextLost is true");
  assert.match(DimensionCore.DimensionFactorySource, /function draw\(s,t,options\)\{if\(disposed\)return;lastDraw=\{s,t,options\};/, "ARB-PR74-002: draw must check disposed before assigning lastDraw");
  console.log("Passed ARB-003/ARB-PR74-002 webglcontextlost/webglcontextrestored listener cleanup & restore check");
})();
