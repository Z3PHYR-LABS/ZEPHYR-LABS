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
