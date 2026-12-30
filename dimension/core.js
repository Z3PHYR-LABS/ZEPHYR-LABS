const DimensionFactory=(function makeDimension(){
 const shapes=["cube","sphere","torus"];
 const getCurves = () => {
   if (typeof DimensionCurves !== 'undefined') return DimensionCurves;
   if (typeof globalThis !== 'undefined' && globalThis.DimensionCurves) return globalThis.DimensionCurves;
   if (typeof require === 'function') {
     try { return require('./core/curves.js'); } catch (_) {}
   }
   return null;
 };
 const getStory = () => {
   if (typeof DimensionStory !== 'undefined') return DimensionStory;
   if (typeof globalThis !== 'undefined' && globalThis.DimensionStory) return globalThis.DimensionStory;
   if (typeof require === 'function') {
     try { return require('./core/story.js'); } catch (_) {}
   }
   return null;
 };
 const getExport = () => {
   if (typeof DimensionExport !== 'undefined') return DimensionExport;
   if (typeof globalThis !== 'undefined' && globalThis.DimensionExport) return globalThis.DimensionExport;
   if (typeof require === 'function') {
     try { return require('./core/export.js'); } catch (_) {}
   }
   return null;
 };
 const _propIsEnum=Object.prototype.propertyIsEnumerable;
 const isDenseArray=(arr,pred,expectedLen)=>{if(!Array.isArray(arr))return false;if(expectedLen!==undefined&&arr.length!==expectedLen)return false;for(let i=0;i<arr.length;i++){if(!_propIsEnum.call(arr,i))return false;if(pred&&!pred(arr[i],i))return false;}return true;};
 const timeline=(function timelineTools(){
 const modes=["linear","smooth","hold","ease-in","ease-out","slerp","squad","cubic"];
 const curve=(x,mode)=>mode==="hold"?(x<1?0:1):mode==="smooth"?x*x*(3-2*x):mode==="ease-in"?x*x:mode==="ease-out"?1-(1-x)*(1-x):x;
 const validPose=a=>isDenseArray(a,v=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=20,6);
 function validateKeys(o){if(o.keys===undefined)return true;if(!isDenseArray(o.keys)||o.keys.length>62)return false;let last=0;for(const k of o.keys){if(!k||!Number.isInteger(k.tick)||k.tick<=last||k.tick>=1000||!validPose(k.pose)||!modes.includes(k.easing))return false;last=k.tick;}return true}
 function frames(o){return [{tick:0,pose:o.from,easing:o.easing},...(o.keys||[]),{tick:1000,pose:o.to,easing:o.easing}]}
 function sample(o,t,options={}){
   const tick=Math.max(0,Math.min(1000,t*1000)),list=frames(o);
   const C=getCurves();
   if(options.trajectory||o.trajectory){
     if(C&&typeof C.evaluateTrajectory==='function'){
       const keys=list.map(f=>({tick:f.tick,pose:f.pose,easing:f.easing}));
       const traj=C.evaluateTrajectory(keys,tick/1000,{
         rotationMode:o.easing==='squad'?'squad':'slerp',
         positionMode:o.easing==='cubic'?'cubic':'linear',
         endpoints:o.endpoints||options.endpoints||'clamped',
         ...options
       });
       return traj.pose;
     }
   }
   for(let i=1;i<list.length;i++){
     const b=list[i],a=list[i-1];
     if(tick<=b.tick){
       const dt=b.tick-a.tick;
       const u=dt<=0?0:(tick-a.tick)/dt;
       const easing=a.easing||o.easing||'smooth';
       if(easing==='hold'){
         return (u<1?a.pose:b.pose).slice();
       }
       if(C&&(easing==='slerp'||easing==='squad')){
         const pos=a.pose.slice(0,3).map((x,j)=>x+(b.pose[j]-x)*u);
         let q0=C.fromEuler(a.pose[3],a.pose[4],a.pose[5]);
         let q1=C.fromEuler(b.pose[3],b.pose[4],b.pose[5]);
         let q;
         if(easing==='squad'&&list.length>=3){
           if(C.dot(q0,q1)<0)q1=[-q1[0],-q1[1],-q1[2],-q1[3]];
           const reflectQuat=(qFrom,qMirror)=>{
             let qa=C.normalize(qFrom);
             const qb=C.normalize(qMirror);
             if(C.dot(qa,qb)<0)qa=[-qa[0],-qa[1],-qa[2],-qa[3]];
             return C.normalize(C.multiply(C.multiply(qb,C.inverse(qa)),qb));
           };
           let qPrev=i>1?C.fromEuler(list[i-2].pose[3],list[i-2].pose[4],list[i-2].pose[5]):reflectQuat(q1,q0);
           if(C.dot(qPrev,q0)<0)qPrev=[-qPrev[0],-qPrev[1],-qPrev[2],-qPrev[3]];
           let qNext=i+1<list.length?C.fromEuler(list[i+1].pose[3],list[i+1].pose[4],list[i+1].pose[5]):reflectQuat(q0,q1);
           if(C.dot(q1,qNext)<0)qNext=[-qNext[0],-qNext[1],-qNext[2],-qNext[3]];
           const dtPrev=i>1?(a.tick-list[i-2].tick):dt;
           const dtNext=i+1<list.length?(list[i+1].tick-b.tick):dt;
           const a0=C.squadInnerPoint(qPrev,q0,q1,{dtPrev,dtNext:dt,segSpan:dt,incoming:false});
           const b1=C.squadInnerPoint(q0,q1,qNext,{dtPrev:dt,dtNext,segSpan:dt,incoming:true});
           q=C.squad(q0,a0,b1,q1,u);
         }else{
           q=C.slerp(q0,q1,u,true);
         }
         const rot=C.toEuler(q);
         return [...pos,...rot];
       }
       if(C&&easing==='cubic'){
         const p0=a.pose.slice(0,3),p1=b.pose.slice(0,3);
         const scaleTangent=(pA,pB,dtTotal)=>dtTotal>1e-7&&dt>1e-7?pB.map((v,j)=>(v-pA[j])*(dt/dtTotal)):[0,0,0];
         const m0=i>1?scaleTangent(list[i-2].pose.slice(0,3),p1,b.tick-list[i-2].tick):p1.map((v,j)=>v-p0[j]);
         const m1=i+1<list.length?scaleTangent(p0,list[i+1].pose.slice(0,3),list[i+1].tick-a.tick):p1.map((v,j)=>v-p0[j]);
         const pos=C.hermite(p0,m0,p1,m1,u);
         const q0=C.fromEuler(a.pose[3],a.pose[4],a.pose[5]);
         const q1=C.fromEuler(b.pose[3],b.pose[4],b.pose[5]);
         const rot=C.toEuler(C.slerp(q0,q1,u,true));
         return [...pos,...rot];
       }
       const cu=curve(u,easing);
       return a.pose.map((x,j)=>x+(b.pose[j]-x)*cu);
     }
   }
   return o.to.slice();
 }
 function put(o,tick,pose,easing=o.easing){if(!Number.isInteger(tick)||tick<1||tick>999||!validPose(pose)||!modes.includes(easing))throw Error("Invalid keyframe");const keys=(o.keys||[]).filter(k=>k.tick!==tick);if(keys.length>=62)throw Error("Maximum 62 intermediate keyframes per object");keys.push({tick,pose:pose.slice(),easing});keys.sort((a,b)=>a.tick-b.tick);o.keys=keys;return o.keys.find(k=>k.tick===tick)}
 function remove(o,tick){o.keys=(o.keys||[]).filter(k=>k.tick!==tick)}
 return {modes,curve,validateKeys,frames,sample,put,remove,get curves(){return getCurves();}};
})();
 const assets=(function assetTools(){
 const finite=(x,a,b)=>typeof x==="number"&&Number.isFinite(x)&&x>=a&&x<=b;
 const material=o=>({metalness:o.metalness??.15,roughness:o.roughness??.42,emission:o.emission??0,opacity:o.opacity??1});
 function validMaterial(o){const m=material(o);return finite(m.metalness,0,1)&&finite(m.roughness,.08,1)&&finite(m.emission,0,3)&&finite(m.opacity,.05,1)}
 function validMesh(m){return !!m&&Array.isArray(m.vertices)&&m.vertices.length>=18&&m.vertices.length%6===0&&m.vertices.length<=360000&&isDenseArray(m.vertices,x=>finite(x,-2,2))&&Array.isArray(m.indices)&&m.indices.length>=3&&m.indices.length<=180000&&m.indices.length%3===0&&isDenseArray(m.indices,x=>Number.isInteger(x)&&x>=0&&x<m.vertices.length/6)}
 function parseGLB(buffer, options){
  if (typeof DimensionGLTF !== 'undefined' && typeof DimensionGLTF.parseGLB === 'function') {
    return DimensionGLTF.parseGLB(buffer, options);
  }
  if (typeof require === 'function') {
    for (const rel of ['./gltf.js', './core/gltf.js']) {
      try {
        const gltfMod = require(rel);
        if (gltfMod && typeof gltfMod.parseGLB === 'function') {
          return gltfMod.parseGLB(buffer, options);
        }
      } catch (_) {}
    }
  }
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<28||buffer.byteLength>12*1024*1024)throw Error("GLB must be 28 bytes–12 MB.");
  const d=new DataView(buffer);if(d.getUint32(0,true)!==0x46546c67||d.getUint32(4,true)!==2||d.getUint32(8,true)!==buffer.byteLength)throw Error("Expected GLB 2.0.");
  const safeReviver=(k,v)=>(k==="__proto__"||k==="constructor"||k==="prototype"?undefined:v);
  const decodeUtf8=u8=>{if(typeof TextDecoder==="function")return new TextDecoder("utf-8",{fatal:true}).decode(u8);let s="",c=[],i=0;const fl=()=>{if(c.length){s+=String.fromCharCode.apply(null,c);c.length=0;}};while(i<u8.length){const b0=u8[i++];let cp;if(b0<128)cp=b0;else if((b0&224)===192){if(i>=u8.length)throw Error("Invalid UTF-8.");const b1=u8[i++];if((b1&192)!==128)throw Error("Invalid UTF-8.");cp=((b0&31)<<6)|(b1&63);if(cp<128)throw Error("Invalid UTF-8.");}else if((b0&240)===224){if(i+1>=u8.length)throw Error("Invalid UTF-8.");const b1=u8[i++],b2=u8[i++];if((b1&192)!==128||(b2&192)!==128)throw Error("Invalid UTF-8.");cp=((b0&15)<<12)|((b1&63)<<6)|(b2&63);if(cp<2048||(cp>=55296&&cp<=57343))throw Error("Invalid UTF-8.");}else if((b0&248)===240){if(i+2>=u8.length)throw Error("Invalid UTF-8.");const b1=u8[i++],b2=u8[i++],b3=u8[i++];if((b1&192)!==128||(b2&192)!==128||(b3&192)!==128)throw Error("Invalid UTF-8.");cp=((b0&7)<<18)|((b1&63)<<12)|((b2&63)<<6)|(b3&63);if(cp<65536||cp>1114111)throw Error("Invalid UTF-8.");}else throw Error("Invalid UTF-8.");if(cp<=65535)c.push(cp);else{const u=cp-65536;c.push(55296+(u>>10),56320+(u&1023));}if(c.length>=16384)fl();}fl();return s;};
  const decodeB64Pure=b64=>{const A="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",L=new Int16Array(128).fill(-1);for(let k=0;k<64;k++)L[A.charCodeAt(k)]=k;const pad=b64.endsWith("==")?2:(b64.endsWith("=")?1:0),ol=((b64.length*3)>>2)-pad,out=new Uint8Array(ol);let q=0;for(let i=0;i<b64.length;i+=4){const v=(L[b64.charCodeAt(i)]<<18)|(L[b64.charCodeAt(i+1)]<<12)|((b64.charCodeAt(i+2)===61?0:L[b64.charCodeAt(i+2)])<<6)|(b64.charCodeAt(i+3)===61?0:L[b64.charCodeAt(i+3)]);if(q<ol)out[q++]=(v>>16)&255;if(q<ol)out[q++]=(v>>8)&255;if(q<ol)out[q++]=v&255;}return out;};
  const inspectImg=(dv,off,len,budget)=>{if(len<8)return null;if(dv.getUint32(off,false)===0x89504e47&&dv.getUint32(off+4,false)===0x0d0a1a0a){if(len<24)throw Error("Truncated PNG image buffer.");if(dv.getUint32(off+8,false)!==13)throw Error("Invalid PNG IHDR chunk length.");if(dv.getUint32(off+12,false)!==0x49484452)throw Error("Invalid PNG IHDR chunk.");const w=dv.getUint32(off+16,false),h=dv.getUint32(off+20,false);if(w===0||h===0)throw Error("Invalid PNG image dimensions.");if(w>2048||h>2048)throw Error("Texture dimensions "+w+"x"+h+" exceed limit of 2048.");return {mimeType:"image/png",w,h};}if(dv.getUint16(off,false)===0xffd8){let cur=off+2,end=off+len;while(cur+1<end){if(budget&&++budget.steps>budget.maxSteps)throw Error("JPEG image header scan budget exceeded.");if(dv.getUint8(cur)!==0xff)throw Error("Invalid JPEG marker.");while(cur<end&&dv.getUint8(cur)===0xff){if(budget&&++budget.steps>budget.maxSteps)throw Error("JPEG image header scan budget exceeded.");cur++;}if(cur>=end)break;const mk=dv.getUint8(cur++);if(mk===0)throw Error("Invalid JPEG marker.");if(mk===0xd9||mk===0xda)break;if((mk>=0xd0&&mk<=0xd7)||mk===1||mk===0xd8)continue;const isSof=(mk>=0xc0&&mk<=0xc3)||(mk>=0xc5&&mk<=0xc7)||(mk>=0xc9&&mk<=0xcb)||(mk>=0xcd&&mk<=0xcf);if(cur+2>end)throw Error(isSof?"Truncated JPEG SOF segment.":"Truncated JPEG segment.");const sl=dv.getUint16(cur,false);if(sl<2)throw Error("Invalid JPEG segment length.");if(isSof){if(sl<11||cur+sl>end)throw Error("Truncated JPEG SOF segment.");const nf=dv.getUint8(cur+7);if(nf<1||sl!==8+3*nf)throw Error("Truncated JPEG SOF segment.");const h=dv.getUint16(cur+3,false),w=dv.getUint16(cur+5,false);if(w===0||h===0)throw Error("Invalid JPEG image dimensions.");if(w>2048||h>2048)throw Error("Texture dimensions "+w+"x"+h+" exceed limit of 2048.");return {mimeType:"image/jpeg",w,h};}if(cur+sl>end)throw Error("Truncated JPEG segment.");cur+=sl;}}return null;};
  let offset=12,j=null,bin=null;while(offset<buffer.byteLength){if(offset+8>buffer.byteLength)throw Error("Truncated chunk.");const len=d.getUint32(offset,true),type=d.getUint32(offset+4,true);offset+=8;if(len%4||offset+len>buffer.byteLength)throw Error("Invalid chunk size.");if(type===0x4e4f534a){if(j||bin||len>4*1024*1024)throw Error("Invalid JSON chunk.");j=JSON.parse(decodeUtf8(new Uint8Array(buffer,offset,len)).trim(),safeReviver);}else if(type===0x004e4942){if(!j||bin)throw Error("Invalid binary chunk.");bin=new DataView(buffer,offset,len);}offset+=len}
  if(!j||!bin||j.asset?.version!=="2.0"||(j.extensionsRequired!==undefined&&(!Array.isArray(j.extensionsRequired)||j.extensionsRequired.some(e=>e!=="KHR_materials_unlit")))||j.skins?.length||j.animations?.length||!Array.isArray(j.buffers)||j.buffers.length!==1||!j.buffers[0]||typeof j.buffers[0]!=="object"||Array.isArray(j.buffers[0])||j.buffers[0].uri!==undefined||!Number.isInteger(j.buffers[0].byteLength)||j.buffers[0].byteLength<0||j.buffers[0].byteLength>bin.byteLength)throw Error("Only embedded, uncompressed, static GLB is supported.");
  if(j.scene===null)throw Error("Invalid scene index.");
  const sceneIdx=j.scene===undefined?0:j.scene;if(!Number.isInteger(sceneIdx)||sceneIdx<0||!Array.isArray(j.scenes)||sceneIdx>=j.scenes.length)throw Error("Invalid scene index.");
  const scene=j.scenes[sceneIdx];if(!scene||typeof scene!=="object"||Array.isArray(scene)||!isDenseArray(scene.nodes,x=>Number.isInteger(x)&&x>=0,1)||!Array.isArray(j.nodes)||scene.nodes[0]>=j.nodes.length)throw Error("Use one mesh node with transforms applied and no hierarchy.");
  const node=j.nodes[scene.nodes[0]];if(!node||typeof node!=="object"||Array.isArray(node)||node.children?.length||node.matrix||node.translation||node.rotation||node.scale||node.skin!==undefined||node.weights)throw Error("Use one mesh node with transforms applied and no hierarchy.");
  if(!Number.isInteger(node.mesh)||node.mesh<0||!Array.isArray(j.meshes)||node.mesh>=j.meshes.length||!j.meshes[node.mesh]||typeof j.meshes[node.mesh]!=="object"||Array.isArray(j.meshes[node.mesh]))throw Error("Invalid mesh index: "+node.mesh+".");
  const m=j.meshes[node.mesh],p=m?.primitives?.[0];if(!Array.isArray(m.primitives)||m.primitives.length!==1||m.weights||!p||typeof p!=="object"||Array.isArray(p)||(p.mode===undefined?4:p.mode)!==4||(p.targets!==undefined&&(!Array.isArray(p.targets)||p.targets.length>0))||(p.extensions!==undefined&&(!p.extensions||typeof p.extensions!=="object"||Array.isArray(p.extensions)||Object.keys(p.extensions).length>0)))throw Error("Use one uncompressed triangle primitive.");
  if(p.material===null)throw Error("Invalid material index: null.");
  const hasMatIdx=p.material!==undefined;
  if(hasMatIdx&&(!Number.isInteger(p.material)||p.material<0||!Array.isArray(j.materials)||p.material>=j.materials.length||!j.materials[p.material]||typeof j.materials[p.material]!=="object"||Array.isArray(j.materials[p.material])))throw Error("Invalid material index.");
  const hasMat=hasMatIdx;
  const mat=hasMat?j.materials[p.material]:{};
  if(mat.pbrMetallicRoughness!==undefined&&(!mat.pbrMetallicRoughness||typeof mat.pbrMetallicRoughness!=="object"||Array.isArray(mat.pbrMetallicRoughness)))throw Error("Invalid material pbrMetallicRoughness.");
  if(mat.extensions!==undefined){if(!mat.extensions||typeof mat.extensions!=="object"||Array.isArray(mat.extensions))throw Error("Unsupported material extensions or vertex colors.");for(const ek of Object.keys(mat.extensions)){if(ek!=="KHR_materials_unlit")throw Error("Unsupported material extension: "+ek+".");const ev=mat.extensions[ek];if(!ev||typeof ev!=="object"||Array.isArray(ev))throw Error("Invalid material extension object.");}}
  const pm=mat.pbrMetallicRoughness||{};
  const warnings=[];const addWarn=msg=>{if(!warnings.includes(msg))warnings.push(msg);};
  if(mat&&(mat.normalTexture||mat.occlusionTexture||mat.emissiveTexture||pm.baseColorTexture||pm.metallicRoughnessTexture))addWarn("Embedded glTF textures/images are ignored by the untextured studio shader.");
  if(p.attributes?.COLOR_0!==undefined)throw Error("Unsupported material extensions or vertex colors.");
  const ALLOWED_MIMES=new Set(["image/png","image/jpeg","image/jpg","image/x-png","image/pjpeg"]),mFam=x=>(x==="image/png"||x==="image/x-png")?"png":"jpeg";
  const trimSp=s=>{let a=0,b=s.length;while(a<b&&s.charCodeAt(a)===32)a++;while(b>a&&s.charCodeAt(b-1)===32)b--;return a===0&&b===s.length?s:s.slice(a,b);};
  const maxBufB=Math.min(bin.byteLength,j.buffers[0].byteLength);
  if(j.images!==undefined){if(!Array.isArray(j.images))throw Error("Invalid glTF images.");if(j.images.length>256)throw Error("Image count "+j.images.length+" exceeds limit of 256.");if(j.images.length>0)addWarn("Embedded glTF textures/images are ignored by the untextured studio shader.");const seenR=new Map(),seenRaw=new Map(),seenU=new Map(),scanB={steps:0,maxSteps:12*1024*1024},decB={bytes:0,maxBytes:16*1024*1024};for(const img of j.images){if(!img||typeof img!=="object"||Array.isArray(img))throw Error("Invalid glTF image entry.");if(img.bufferView===undefined&&img.uri===undefined)throw Error("Invalid glTF image entry: missing bufferView or uri.");const dFam=img.mimeType!==undefined?(()=>{if(typeof img.mimeType!=="string"||!ALLOWED_MIMES.has(img.mimeType.toLowerCase()))throw Error("Unsupported image mimeType: only PNG and JPEG are permitted.");return mFam(img.mimeType.toLowerCase());})():null;let bvDetF=null;if(img.bufferView!==undefined){if(!Number.isInteger(img.bufferView)||img.bufferView<0||!Array.isArray(j.bufferViews)||!j.bufferViews[img.bufferView])throw Error("Invalid or out-of-bounds image bufferView.");const bv=j.bufferViews[img.bufferView];if(bv.buffer!==0)throw Error("Invalid bufferView: GLB bufferView must reference buffer 0.");const bo=bv.byteOffset===undefined?0:bv.byteOffset,bl=bv.byteLength;if(!Number.isInteger(bo)||bo<0||!Number.isInteger(bl)||bl<0||bo+bl>maxBufB)throw Error("Invalid or out-of-bounds image bufferView.");const rk=bo+":"+bl;let dm=seenR.get(rk);if(!dm){const det=inspectImg(bin,bo,bl,scanB);if(!det||!det.mimeType)throw Error("Invalid or unrecognized embedded raster image signature.");dm=det.mimeType;seenR.set(rk,dm);}bvDetF=mFam(dm);if(dFam&&bvDetF!==dFam)throw Error("Embedded image bufferView signature mismatch.");}let uDetF=null;if(img.uri!==undefined){if(typeof img.uri!=="string")throw Error("Invalid image uri.");if(img.uri.length>16*1024*1024)throw Error("Embedded image data URI exceeds 16 MB limit.");const cr=seenRaw.get(img.uri);if(cr){uDetF=mFam(cr.detectedMime);if(dFam&&(dFam!==cr.family||dFam!==uDetF))throw Error("Embedded image data URI MIME type mismatch.");}else{const ci=img.uri.indexOf(","),rh=ci>=0?img.uri.slice(0,ci):img.uri;if(rh.length>256)throw Error("Invalid embedded image data URI: header exceeds 256 byte limit.");if(/[\x00-\x1f\x7f-\x9f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/.test(rh))throw Error("Only embedded raster image data: URIs are permitted in offline GLB.");const th=trimSp(rh);if(th.slice(0,5).toLowerCase()!=="data:")throw Error("Only embedded raster image data: URIs are permitted in offline GLB.");if(ci<0)throw Error("Invalid embedded image data URI: missing comma separator.");const parts=th.slice(5).toLowerCase().split(";").map(trimSp);if(parts.some((x,i)=>i>0&&x===""))throw Error("Invalid embedded image data URI: empty parameter.");if(parts[0]==="base64")throw Error("Invalid embedded image data URI: missing raster image MIME type.");const bi=parts.indexOf("base64");if(bi>0&&bi!==parts.length-1)throw Error("Invalid embedded image data URI: malformed base64 parameter.");const isB64=parts.length>1&&parts[parts.length-1]==="base64",pe=isB64?parts.length-1:parts.length;let seenCs=false;for(let pi=1;pi<pe;pi++){if(!/^charset=[a-z0-9._-]+$/i.test(parts[pi]))throw Error("Invalid embedded image data URI: unsupported MIME parameter.");if(seenCs)throw Error("Invalid embedded image data URI: duplicate charset parameter.");seenCs=true;}const mime=parts[0];if(!ALLOWED_MIMES.has(mime))throw Error("Unsupported embedded image MIME type.");const uFam=mFam(mime);if(dFam&&uFam!==dFam)throw Error("Embedded image data URI MIME type mismatch.");const pl=img.uri.slice(ci+1),dk=th.toLowerCase()+","+pl,cd=seenU.get(dk);if(cd){uDetF=mFam(cd);seenRaw.set(img.uri,{family:uFam,detectedMime:cd});if(dFam&&dFam!==uDetF)throw Error("Embedded image data URI signature mismatch.");}else{let b=null;if(isB64){const c64=pl.replace(/[\t\n\f\r ]+/g,"");if(!c64.length||c64.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(c64))throw Error("Invalid base64 payload in embedded image data URI.");if(c64.endsWith("==")&&!/[AQgw]==$/.test(c64))throw Error("Invalid base64 padding bits.");if(!c64.endsWith("==")&&c64.endsWith("=")&&!/[AEIMQUYcgkosw048]=$/.test(c64))throw Error("Invalid base64 padding bits.");decB.bytes+=Math.floor((c64.length*3)/4);if(decB.bytes>decB.maxBytes)throw Error("Embedded image data URI decoded byte budget exceeded.");if(typeof Buffer==="function"){const bf=Buffer.from(c64,"base64");b=new Uint8Array(bf.buffer,bf.byteOffset,bf.byteLength);}else if(typeof atob==="function"){const bs=atob(c64);b=new Uint8Array(bs.length);for(let k=0;k<bs.length;k++)b[k]=bs.charCodeAt(k);}else{b=decodeB64Pure(c64);}}else{const ob=new Uint8Array(pl.length);let ol=0;const hv=c=>(c>=48&&c<=57?c-48:(c>=65&&c<=70?c-55:(c>=97&&c<=102?c-87:-1)));for(let k=0;k<pl.length;k++){const ch=pl.charCodeAt(k);if(ch>127)throw Error("Invalid non-ASCII character in percent-encoded data URI.");if(ch===37){if(k+2>=pl.length)throw Error("Invalid percent-encoding.");const v1=hv(pl.charCodeAt(k+1)),v2=hv(pl.charCodeAt(k+2));if(v1<0||v2<0)throw Error("Invalid percent-encoding.");ob[ol++]=(v1<<4)|v2;k+=2;}else ob[ol++]=ch;if(decB.bytes+ol>decB.maxBytes)throw Error("Embedded image data URI decoded byte budget exceeded.");}decB.bytes+=ol;b=ob.subarray(0,ol);}if(!b||b.byteLength===0)throw Error("Invalid or unrecognized embedded raster image signature.");const det=inspectImg(new DataView(b.buffer,b.byteOffset,b.byteLength),0,b.byteLength,scanB);if(!det||!det.mimeType)throw Error("Invalid or unrecognized embedded raster image signature.");uDetF=mFam(det.mimeType);if(uDetF!==uFam||(dFam&&uDetF!==dFam))throw Error("Embedded image data URI signature mismatch.");seenU.set(dk,det.mimeType);seenRaw.set(img.uri,{family:uFam,detectedMime:det.mimeType});}}}if(bvDetF&&uDetF&&bvDetF!==uDetF)throw Error("Embedded image bufferView and data URI signatures do not match.");}}
  function access(id,kind,max){if(!Array.isArray(j.accessors)||!Array.isArray(j.bufferViews)||!Number.isInteger(id)||id<0||id>=j.accessors.length)throw Error("Unsupported accessor.");const a=j.accessors[id];if(!a||typeof a!=="object"||Array.isArray(a)||a.sparse!==undefined||(a.normalized!==undefined&&a.normalized!==false)||!Number.isInteger(a.bufferView)||a.bufferView<0||a.bufferView>=j.bufferViews.length)throw Error("Unsupported accessor.");const v=j.bufferViews[a.bufferView],n=kind==="VEC3"?3:1;if(!v||typeof v!=="object"||Array.isArray(v)||a.type!==kind||v.buffer!==0||!Number.isInteger(a.count)||a.count<1||a.count>max)throw Error("Unsupported accessor.");const size=({5121:1,5123:2,5125:4,5126:4})[a.componentType];if(!size||(n===3?a.componentType!==5126:a.componentType===5126))throw Error("Unsupported component type.");const base=v.byteOffset===undefined?0:v.byteOffset,skip=a.byteOffset===undefined?0:a.byteOffset,stride=v.byteStride===undefined?n*size:v.byteStride;if(![base,skip,stride,v.byteLength].every(Number.isInteger)||base<0||skip<0||stride<n*size||stride%size||v.byteLength<0||base+v.byteLength>j.buffers[0].byteLength||skip+(a.count-1)*stride+n*size>v.byteLength)throw Error("Accessor exceeds buffer.");const out=[];for(let i=0;i<a.count;i++)for(let k=0;k<n;k++){const x=base+skip+i*stride+k*size;out.push(a.componentType===5126?bin.getFloat32(x,true):a.componentType===5125?bin.getUint32(x,true):a.componentType===5123?bin.getUint16(x,true):bin.getUint8(x));}return out;}
  const pos=access(p.attributes?.POSITION,"VEC3",60000),count=pos.length/3,indices=p.indices===undefined?Array.from({length:count},(_,i)=>i):access(p.indices,"SCALAR",180000);
  if(indices.length%3||indices.some(i=>i>=count)||!pos.every(Number.isFinite))throw Error("Invalid triangles.");
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(let i=0;i<pos.length;i++){const k=i%3;lo[k]=Math.min(lo[k],pos[i]);hi[k]=Math.max(hi[k],pos[i])}
  const ext=Math.max(...hi.map((x,i)=>x-lo[i]));if(!(ext>1e-12)||!Number.isFinite(ext))throw Error("Degenerate bounds.");const positions=pos.map((x,i)=>(x-lo[i%3])/ext*2-(hi[i%3]-lo[i%3])/ext);
  let normals=p.attributes.NORMAL===undefined?Array(pos.length).fill(0):access(p.attributes.NORMAL,"VEC3",60000);if(normals.length!==pos.length||!normals.every(Number.isFinite))throw Error("Invalid normals.");
  if(p.attributes.NORMAL===undefined){for(let i=0;i<indices.length;i+=3){const [a,b,c]=indices.slice(i,i+3).map(x=>x*3),u=[0,1,2].map(k=>positions[b+k]-positions[a+k]),v=[0,1,2].map(k=>positions[c+k]-positions[a+k]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];for(const j of [a,b,c])for(let k=0;k<3;k++)normals[j+k]+=n[k]}}
  const vertices=[];for(let i=0;i<pos.length;i+=3){const n=normals.slice(i,i+3),l=Math.hypot(...n);vertices.push(...positions.slice(i,i+3),...(l>1e-12?n.map(x=>x/l):[0,1,0]))}
  const isFinNum=v=>typeof v==="number"&&Number.isFinite(v);
  const rawBc=pm.baseColorFactor;if(rawBc!==undefined&&!isDenseArray(rawBc,isFinNum,4))throw Error("Invalid material baseColorFactor.");
  if(pm.metallicFactor!==undefined&&!isFinNum(pm.metallicFactor))throw Error("Invalid material metallicFactor.");
  if(pm.roughnessFactor!==undefined&&!isFinNum(pm.roughnessFactor))throw Error("Invalid material roughnessFactor.");
  const clamp01=(v,fb=1)=>isFinNum(v)?Math.max(0,Math.min(1,v)):fb;
  const bc=rawBc!==undefined?[clamp01(rawBc[0],1),clamp01(rawBc[1],1),clamp01(rawBc[2],1),clamp01(rawBc[3],1)]:[1,1,1,1];
  const rawEf=mat.emissiveFactor;if(rawEf!==undefined&&!isDenseArray(rawEf,isFinNum,3))throw Error("Invalid material emissiveFactor.");
  let emission=rawEf!==undefined?Math.min(3,Math.max(0,Math.hypot(clamp01(rawEf[0],0),clamp01(rawEf[1],0),clamp01(rawEf[2],0)))):0;
  if((mat.alphaMode&&mat.alphaMode!=="OPAQUE")||bc[3]<1)addWarn("Translucent/masked glTF alphaMode or baseColorFactor alpha < 1 is rendered opaque by the studio shader.");
  if(mat.extensions?.KHR_materials_unlit)emission=1.0;
  const srgb=x=>x<=.0031308?12.92*x:1.055*Math.pow(x,1/2.4)-.055;
  const result={mesh:{vertices,indices},color:"#"+bc.slice(0,3).map(x=>Math.round(srgb(x)*255).toString(16).padStart(2,"0")).join(""),metalness:hasMat?clamp01(pm.metallicFactor,1):0.15,roughness:hasMat?Math.max(.08,clamp01(pm.roughnessFactor,1)):0.42,emission,...(warnings.length?{warnings}:{})};if(!validMesh(result.mesh)||!validMaterial(result))throw Error("Invalid mesh.");return result;
 }
 return {material,validMaterial,validMesh,parseGLB};
})();
  const num=(v,a,b)=>typeof v==="number"&&Number.isFinite(v)&&v>=a&&v<=b,hex=x=>typeof x==="string"&&/^#[0-9a-f]{6}$/i.test(x);
  const validScale=s=>(typeof s==="number"&&num(s,.1,3))||isDenseArray(s,v=>num(v,.1,3),3);

  function safeClone(obj, depth = 0, maxDepth = 64) {
    if (depth > maxDepth) {
      throw new Error('Maximum clone depth exceeded');
    }
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(item => safeClone(item, depth + 1, maxDepth));
    const out = Object.create(null);
    for (const key of Object.keys(obj)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = safeClone(obj[key], depth + 1, maxDepth);
    }
    return Object.assign({}, out);
  }

  function defaults(){return {schema:1,duration:6,mode:"time",background:"#10101d",camera:{yaw:.35,pitch:.25,distance:8},objects:[{id:"orb",shape:"torus",color:"#a78bfa",scale:1.25,from:[-1.5,0,0,0,0,0],to:[1.5,0,0,0,6.28,1],easing:"smooth"},{id:"core",shape:"sphere",color:"#5eead4",scale:.65,from:[0,.25,0,0,0,0],to:[0,-.25,0,0,3.14,0],easing:"smooth"}]};}

  function migrate(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return defaults();
    const cloned = safeClone(s);
    const base = defaults();
    if (cloned.schema !== undefined && cloned.schema !== 0 && cloned.schema !== 1) {
      throw Error("Unsupported schema version " + String(cloned.schema));
    }
    const schema = 1;
    const migrated = {
      schema,
      duration: typeof cloned.duration === 'number' && Number.isFinite(cloned.duration) ? cloned.duration : base.duration,
      mode: typeof cloned.mode === 'string' && ['time', 'scroll'].includes(cloned.mode) ? cloned.mode : base.mode,
      background: typeof cloned.background === 'string' && hex(cloned.background) ? cloned.background : base.background,
      camera: (cloned.camera && typeof cloned.camera === 'object') ? {
        yaw: typeof cloned.camera.yaw === 'number' && Number.isFinite(cloned.camera.yaw) ? cloned.camera.yaw : base.camera.yaw,
        pitch: typeof cloned.camera.pitch === 'number' && Number.isFinite(cloned.camera.pitch) ? cloned.camera.pitch : base.camera.pitch,
        distance: typeof cloned.camera.distance === 'number' && Number.isFinite(cloned.camera.distance) ? cloned.camera.distance : base.camera.distance
      } : base.camera,
      objects: Array.isArray(cloned.objects) ? (() => {
        const validIdRe = /^[a-z0-9_-]{1,32}$/i;
        const reservedIds = new Set();
        cloned.objects.forEach((o) => {
          if (!o || typeof o !== 'object') return;
          if (typeof o.id === 'string' && validIdRe.test(o.id)) {
            reservedIds.add(o.id.toLowerCase());
          }
        });
        const seenIds = new Set();
        return cloned.objects.map((o, idx) => {
          if (!o || typeof o !== 'object') return null;
          const isResId = (x) => { const lx = x.toLowerCase(); return lx === '__proto__' || lx === 'constructor' || lx === 'prototype' || Object.getOwnPropertyNames(Object.prototype).some(k => k.toLowerCase() === lx); };
          const hasExplicitValidId = typeof o.id === 'string' && validIdRe.test(o.id) && !isResId(o.id);
          const rawId = hasExplicitValidId ? o.id : ('obj_' + (idx + 1));
          let id = rawId;
          if (seenIds.has(id.toLowerCase()) || (!hasExplicitValidId && reservedIds.has(id.toLowerCase()))) {
            let suffix = 1;
            let candidate;
            do {
              const suffixStr = '-' + suffix;
              const baseId = rawId.slice(0, Math.max(1, 32 - suffixStr.length));
              candidate = baseId + suffixStr;
              suffix++;
            } while (seenIds.has(candidate.toLowerCase()) || reservedIds.has(candidate.toLowerCase()));
            id = candidate;
          }
          seenIds.add(id.toLowerCase());
        const shape = shapes.includes(o.shape) || o.shape === 'imported' ? o.shape : 'cube';
        const color = typeof o.color === 'string' && hex(o.color) ? o.color : '#a78bfa';
        const scale = isDenseArray(o.scale, v => num(v, 0.1, 3), 3)
          ? o.scale.slice()
          : (typeof o.scale === 'number' && num(o.scale, 0.1, 3) ? o.scale : 1);
        const from = isDenseArray(o.from, v => num(v, -20, 20), 6) ? o.from.slice() : [0, 0, 0, 0, 0, 0];
        const to = isDenseArray(o.to, v => num(v, -20, 20), 6) ? o.to.slice() : [0, 0, 0, 0, 0, 0];
        const easing = timeline.modes.includes(o.easing) ? o.easing : 'smooth';
        const item = { id, shape, color, scale, from, to, easing };
        if (o.keys && Array.isArray(o.keys)) {
          const validKeys = o.keys.filter(k => k && Number.isInteger(k.tick) && k.tick > 0 && k.tick < 1000 && timeline.modes.includes(k.easing) && isDenseArray(k.pose, v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 20, 6)).map(k => ({ tick: k.tick, pose: k.pose.slice(), easing: k.easing }));
          const byTick = new Map();
          for (const k of validKeys) byTick.set(k.tick, k);
          item.keys = [...byTick.values()].sort((a, b) => a.tick - b.tick);
        }
        if (o.metalness !== undefined) item.metalness = o.metalness;
        if (o.roughness !== undefined) item.roughness = o.roughness;
        if (o.emission !== undefined) item.emission = o.emission;
        if (o.opacity !== undefined) item.opacity = o.opacity;
        if (shape === 'imported' && o.mesh) item.mesh = o.mesh;
        return item;
      }).filter(Boolean); })() : base.objects.map(item => safeClone(item))
    };
    if (cloned.story !== undefined) {
      const storyEngine = getStory();
      migrated.story = storyEngine ? storyEngine.normalizeStory(cloned.story, base) : safeClone(cloned.story);
    }
    const stripRe = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u034f\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\ufffe\uffff\u{E0000}-\u{E007F}]/gu;
    const cleanText = (s, maxU) => {
      let out = '';
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff) {
          const nx = s.charCodeAt(i + 1);
          if (nx >= 0xdc00 && nx <= 0xdfff) { out += s[i] + s[i + 1]; i++; }
        } else if (c >= 0xdc00 && c <= 0xdfff) continue;
        else out += s[i];
      }
      const tr = out.replace(stripRe, '').trim();
      if (tr.length <= maxU) return tr;
      const hi = tr.charCodeAt(maxU - 1);
      const lo = tr.charCodeAt(maxU);
      return (hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff) ? tr.slice(0, maxU - 1) : tr.slice(0, maxU);
    };
    if (typeof cloned.name === 'string') {
      const nm = cleanText(cloned.name, 160);
      if (nm.length > 0) migrated.name = nm;
    }
    if (typeof cloned.description === 'string') {
      const desc = cleanText(cloned.description, 400);
      if (desc.length > 0) migrated.description = desc;
    }
    if (Array.isArray(cloned.specs)) {
      const hasOwn = Object.prototype.hasOwnProperty;
      migrated.specs = cloned.specs
        .filter(item => item && typeof item === 'object' && !Array.isArray(item) && hasOwn.call(item, 'label') && hasOwn.call(item, 'value') && typeof item.label === 'string' && typeof item.value === 'string')
        .map(item => ({ label: cleanText(item.label, 80), value: cleanText(item.value, 160) }))
        .filter(item => item.label.length > 0 && item.value.length > 0)
        .slice(0, 24);
    }
    return migrated;
  }

  function normalize(s) {
    return migrate(s);
  }

  const RESERVED_PROTO_NAMES = new Set(['__proto__', 'constructor', 'prototype', ...Object.getOwnPropertyNames(Object.prototype)].map(x => x.toLowerCase()));
  function isReservedId(id) {
    return typeof id === 'string' && RESERVED_PROTO_NAMES.has(id.toLowerCase());
  }

  function validate(s){
    if(!s||s.schema!==1||!num(s.duration,1,30)||!["time","scroll"].includes(s.mode)||!hex(s.background)||!s.camera||!num(s.camera.yaw,-6.29,6.29)||!num(s.camera.pitch,-1.5,1.5)||!num(s.camera.distance,3,30)||!isDenseArray(s.objects)||s.objects.length>24)throw Error("Invalid scene.");
    if(s.story !== undefined) {
      const storyEngine = getStory();
      if(storyEngine) storyEngine.validateStory(s.story);
    }
    const ids=new Set();
    for(const o of s.objects){
      if(!o||typeof o.id!=="string"||!/^[a-z0-9_-]{1,32}$/i.test(o.id)||isReservedId(o.id)||ids.has(o.id.toLowerCase())||!(shapes.includes(o.shape)||o.shape==="imported"&&assets.validMesh(o.mesh))||!assets.validMaterial(o)||!hex(o.color)||!validScale(o.scale)||!timeline.modes.includes(o.easing)||!timeline.validateKeys(o)||!isDenseArray(o.from,v=>num(v,-20,20),6)||!isDenseArray(o.to,v=>num(v,-20,20),6))throw Error("Invalid object.");
      ids.add(o.id.toLowerCase());
    }
    if(s.objects.reduce((n,o)=>n+(o.shape==="imported"?o.mesh.vertices.length:0),0)>720000)throw Error("Scene geometry budget reached.");
    return safeClone(s);
  }
 function pose(o,t){return timeline.sample(o,t);}
 function mesh(shape){const vertices=[],indices=[];const v=(x,y,z,nx,ny,nz)=>vertices.push(x,y,z,nx,ny,nz);if(shape==="cube"){const faces=[[[1,0,0],[0,1,0],[0,0,1]],[[-1,0,0],[0,1,0],[0,0,-1]],[[0,1,0],[0,0,1],[1,0,0]],[[0,-1,0],[0,0,1],[-1,0,0]],[[0,0,1],[1,0,0],[0,1,0]],[[0,0,-1],[-1,0,0],[0,1,0]]];for(const [n,a,b] of faces){const i=vertices.length/6;for(const [u,w] of [[-1,-1],[1,-1],[1,1],[-1,1]])v(...n.map((x,j)=>x+u*a[j]+w*b[j]),...n);indices.push(i,i+1,i+2,i,i+2,i+3);}}else{const rows=24,cols=40;for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){const u=j/cols*Math.PI*2,t=i/rows*(shape==="sphere"?Math.PI:Math.PI*2);if(shape==="sphere"){const n=[Math.sin(t)*Math.cos(u),Math.cos(t),Math.sin(t)*Math.sin(u)];v(...n,...n);}else{const n=[Math.cos(t)*Math.cos(u),Math.sin(t),Math.cos(t)*Math.sin(u)];v((.8+.3*Math.cos(t))*Math.cos(u),.3*Math.sin(t),(.8+.3*Math.cos(t))*Math.sin(u),...n);}}for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){const a=i*(cols+1)+j,b=a+cols+1;indices.push(a,b,a+1,a+1,b,b+1);}}return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices)};}
 function renderer(canvas){const gl=canvas.getContext("webgl",{antialias:true,alpha:false});if(!gl)throw Error("WebGL is unavailable on this device.");const vs="attribute vec3 aPos,aNormal; uniform vec3 uPos,uRot,uColor,uTarget; uniform vec3 uScale; uniform float uYaw,uPitch,uDist,uAspect,uFov,uNear,uFar; varying vec3 vN,vWorld; varying float vDepth; mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);} mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s,0.,1.,0.,s,0.,c);} mat3 rz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0.,-s,c,0.,0.,0.,1.);} void main(){mat3 model=rz(uRot.z)*ry(uRot.y)*rx(uRot.x); vec3 w=model*(aPos*uScale)+uPos; vec3 safeScale=mix(vec3(-1.),vec3(1.),step(vec3(0.),uScale))*max(abs(uScale),vec3(.001)); vN=model*(aNormal/safeScale); vWorld=w; vec3 p=rx(-uPitch)*ry(-uYaw)*(w-uTarget); p.z-=uDist; vDepth=-p.z; float f=1./tan(uFov*0.00872664626); float n=uNear; float fFar=uFar; float nf=fFar-n; float zClip=((fFar+n)*(-p.z)-2.0*fFar*n)/nf; gl_Position=vec4(p.x*f/uAspect,p.y*f,zClip,-p.z);}";
  const fs="precision mediump float; uniform vec3 uColor,uEye; uniform float uMetal,uRough,uEmission,uOpacity; varying vec3 vN,vWorld; varying float vDepth;\nconst float PI=3.14159265;\nvec3 srgb(vec3 x){return mix(12.92*x,1.055*pow(max(x,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),x));}\nvec3 lin(vec3 x){return mix(x/12.92,pow((x+.055)/1.055,vec3(2.4)),step(vec3(.04045),x));}\nvec3 studio(vec3 r,float rough){float p=mix(70.,3.,rough);float key=pow(max(dot(r,normalize(vec3(-.6,.8,.5))),0.),p);float fill=pow(max(dot(r,normalize(vec3(.85,.25,-.55))),0.),p*.5);return mix(vec3(.035,.047,.075),vec3(.26,.32,.44),clamp(r.y*.5+.5,0.,1.))+vec3(2.6,2.3,2.0)*key+vec3(.65,1.1,1.8)*fill;}\nvec3 light(vec3 N,vec3 V,vec3 L,vec3 base,vec3 F0,float rough,float metal){vec3 H=normalize(V+L);float nv=max(dot(N,V),.001),nl=max(dot(N,L),0.),nh=max(dot(N,H),0.),vh=max(dot(V,H),0.);float a=rough*rough,a2=a*a,den=nh*nh*(a2-1.)+1.;float D=a2/max(PI*den*den,.00001);float k=(rough+1.)*(rough+1.)/8.;float G=nv/(nv*(1.-k)+k)*nl/max(nl*(1.-k)+k,.001);vec3 F=F0+(1.-F0)*pow(1.-vh,5.);return ((1.-F)*(1.-metal)*base/PI+D*G*F/max(4.*nv*nl,.001))*nl;}\nvoid main(){vec3 N=normalize(vN),V=normalize(uEye-vWorld),base=lin(uColor);float rough=max(uRough,.08),metal=uMetal;vec3 F0=mix(vec3(.04),base,metal);vec3 F=F0+(1.-F0)*pow(1.-max(dot(N,V),0.),5.);vec3 c=light(N,V,normalize(vec3(-.6,.8,.5)),base,F0,rough,metal)*3.0+light(N,V,normalize(vec3(.85,.25,-.55)),base,F0,rough,metal)*vec3(.9,1.4,2.1)+base*(1.-metal)*.18+studio(reflect(-V,N),rough)*F+base*uEmission;c=c/(1.+c);gl_FragColor=vec4(srgb(clamp(c,0.,1.)),uOpacity);}";
  function compile(type,src){const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh;}
  const loc={},buffers={},imported=new Map();let prog=null,vsRef=null,fsRef=null,pos=-1,normal=-1,disposed=false,contextLost=false,lastDraw=null;
  function initGl(){imported.clear();vsRef=compile(gl.VERTEX_SHADER,vs);fsRef=compile(gl.FRAGMENT_SHADER,fs);prog=gl.createProgram();gl.attachShader(prog,vsRef);gl.attachShader(prog,fsRef);gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));gl.useProgram(prog);gl.enable(gl.DEPTH_TEST);for(const n of ["uPos","uRot","uColor","uTarget","uScale","uYaw","uPitch","uDist","uAspect","uFov","uNear","uFar","uEye","uMetal","uRough","uEmission","uOpacity"])loc[n]=gl.getUniformLocation(prog,n);pos=gl.getAttribLocation(prog,"aPos");normal=gl.getAttribLocation(prog,"aNormal");gl.enableVertexAttribArray(pos);gl.enableVertexAttribArray(normal);for(const name of shapes){const m=mesh(name),vb=gl.createBuffer(),ib=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,m.vertices,gl.STATIC_DRAW);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,m.indices,gl.STATIC_DRAW);buffers[name]={vb,ib,count:m.indices.length};}}
  initGl();
  const onContextLost=e=>{if(e&&typeof e.preventDefault==="function")e.preventDefault();contextLost=true;};
  const onContextRestored=()=>{if(disposed)return;contextLost=false;try{initGl();}catch(_){contextLost=true;return;}if(lastDraw)draw(lastDraw.s,lastDraw.t,lastDraw.options);};
  if(canvas&&typeof canvas.addEventListener==="function"){canvas.addEventListener("webglcontextlost",onContextLost);canvas.addEventListener("webglcontextrestored",onContextRestored);}
  function getBuffer(o){if(o.shape!=="imported")return buffers[o.shape];let b=imported.get(o.mesh);if(b)return b;const vb=gl.createBuffer(),ib=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(o.mesh.vertices),gl.STATIC_DRAW);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(o.mesh.indices),gl.STATIC_DRAW);b={vb,ib,count:o.mesh.indices.length};imported.set(o.mesh,b);return b;}const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
  function draw(s,t,options){if(disposed)return;lastDraw={s,t,options};if(contextLost||gl.isContextLost())return;const r=canvas.getBoundingClientRect(),d=Math.min(globalThis.devicePixelRatio||1,2),w=Math.max(1,Math.round(r.width*d)),h=Math.max(1,Math.round(r.height*d));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}gl.viewport(0,0,w,h);gl.clearColor(...rgb(s.background),1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);let cam=s.camera;const storyEngine=getStory();const reducedMotion=(options&&typeof options.reducedMotion==='boolean')?options.reducedMotion:(s.reducedMotion!==undefined?!!s.reducedMotion:(typeof globalThis!=='undefined'&&typeof globalThis.matchMedia==='function'?!!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches:false));let objectProgress=t;if(s.mode==='scroll'&&s.story&&storyEngine){cam=storyEngine.sampleCamera(s.story,t,{viewportWidth:w,viewportHeight:h,reducedMotion,activeChapterIndex:options?.activeChapterIndex,useMobileCamera:options?.useMobileCamera});if(reducedMotion){const snapCh=s.story.chapters&&s.story.chapters[cam.activeChapterIndex];objectProgress=snapCh?snapCh.progress:0;}}else if(reducedMotion&&!(options&&options.respectProgress===true)){objectProgress=0;}const effDist=cam.effectiveDistance||cam.distance;const near=(cam&&typeof cam.near==='number'&&Number.isFinite(cam.near))?cam.near:0.1;const far=(cam&&typeof cam.far==='number'&&Number.isFinite(cam.far))?cam.far:Math.max(100.0,(effDist+20)*2.0);gl.uniform1f(loc.uAspect,w/h);gl.uniform1f(loc.uYaw,cam.yaw);gl.uniform1f(loc.uPitch,cam.pitch);gl.uniform1f(loc.uDist,effDist);const fov=(cam&&typeof cam.fov==='number'&&Number.isFinite(cam.fov))?cam.fov:(2*Math.atan(1/2.1)*(180/Math.PI));gl.uniform1f(loc.uFov,fov);gl.uniform1f(loc.uNear,near);gl.uniform1f(loc.uFar,far);const {yaw,pitch}=cam;const tgt=cam.target||[0,0,0];const eye=[tgt[0]+Math.sin(yaw)*Math.cos(pitch)*effDist,tgt[1]-Math.sin(pitch)*effDist,tgt[2]+Math.cos(yaw)*Math.cos(pitch)*effDist];gl.uniform3fv(loc.uTarget,tgt);gl.uniform3fv(loc.uEye,eye);const active=new Set(s.objects.filter(o=>o.shape==="imported").map(o=>o.mesh));for(const [m,b] of imported)if(!active.has(m)){gl.deleteBuffer(b.vb);gl.deleteBuffer(b.ib);imported.delete(m)}const distSq=p=>{const dx=p[0]-eye[0],dy=p[1]-eye[1],dz=p[2]-eye[2];return dx*dx+dy*dy+dz*dz;};const opaqueList=[],translucentList=[];for(const o of s.objects){const m=assets.material(o),p=pose(o,objectProgress);if(m.opacity<1)translucentList.push({o,m,p,d:distSq(p)});else opaqueList.push({o,m,p});}translucentList.sort((a,b)=>b.d-a.d);const drawList=[...opaqueList,...translucentList];for(const {o,m,p} of drawList){const b=getBuffer(o);const isTrans=m.opacity<1;if(isTrans&&gl.enable&&gl.blendFunc&&gl.BLEND!==undefined){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);if(gl.depthMask)gl.depthMask(false);}else if(gl.disable&&gl.BLEND!==undefined){gl.disable(gl.BLEND);if(gl.depthMask)gl.depthMask(true);}gl.uniform1f(loc.uMetal,m.metalness);gl.uniform1f(loc.uRough,m.roughness);gl.uniform1f(loc.uEmission,m.emission);gl.uniform1f(loc.uOpacity,m.opacity);gl.bindBuffer(gl.ARRAY_BUFFER,b.vb);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(normal,3,gl.FLOAT,false,24,12);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b.ib);gl.uniform3fv(loc.uPos,p.slice(0,3));gl.uniform3fv(loc.uRot,p.slice(3));gl.uniform3fv(loc.uColor,rgb(o.color));gl.uniform3fv(loc.uScale,Array.isArray(o.scale)?o.scale:[o.scale,o.scale,o.scale]);gl.drawElements(gl.TRIANGLES,b.count,gl.UNSIGNED_SHORT,0);}if(gl.depthMask)gl.depthMask(true);if(gl.disable&&gl.BLEND!==undefined)gl.disable(gl.BLEND);}
  draw.dispose=function dispose(){if(disposed)return;disposed=true;lastDraw=null;if(canvas&&typeof canvas.removeEventListener==="function"){canvas.removeEventListener("webglcontextlost",onContextLost);canvas.removeEventListener("webglcontextrestored",onContextRestored);}if(!contextLost&&!gl.isContextLost()){for(const name of Object.keys(buffers)){const b=buffers[name];if(typeof gl.deleteBuffer==='function'){gl.deleteBuffer(b.vb);gl.deleteBuffer(b.ib);}delete buffers[name];}for(const b of imported.values()){if(typeof gl.deleteBuffer==='function'){gl.deleteBuffer(b.vb);gl.deleteBuffer(b.ib);}}imported.clear();if(prog){if(vsRef){if(typeof gl.detachShader==='function')gl.detachShader(prog,vsRef);if(typeof gl.deleteShader==='function')gl.deleteShader(vsRef);vsRef=null;}if(fsRef){if(typeof gl.detachShader==='function')gl.detachShader(prog,fsRef);if(typeof gl.deleteShader==='function')gl.deleteShader(fsRef);fsRef=null;}if(typeof gl.deleteProgram==='function')gl.deleteProgram(prog);prog=null;}}};
  return draw;
 }
  function loadProductLaunch(){
    let raw;
    if(typeof require==='function'){
      try{
        const fs=require('fs');
        const path=require('path');
        const p=path.join(__dirname,'examples','product-launch.json');
        if(fs.existsSync(p)){
          raw=JSON.parse(fs.readFileSync(p,'utf8'));
        }
      }catch(_){}
    }
    if(!raw&&typeof globalThis!=='undefined'&&globalThis.__dimensionProductLaunchExample){
      raw=globalThis.__dimensionProductLaunchExample;
    }
    if(!raw){
      raw={schema:1,name:"Zephyr Sentinel-1 IoT Sensor Node Launch",description:"Interactive 3D product launch experience for the Zephyr Sentinel-1 IoT environmental sensor node with scrollytelling chapter choreography, exploded component inspection, PBR studio lighting, and zero external network dependencies.",duration:12,mode:"scroll",background:"#0a0b14",camera:{yaw:0.45,pitch:-0.28,distance:9.5},objects:[{id:"base_enclosure",shape:"cube",color:"#1e2230",scale:[2.8,0.8,1.8],metalness:0.15,roughness:0.45,emission:0,from:[0,-0.6,0,0,0,0],to:[0,-0.6,0,0,0,0],easing:"smooth",keys:[{tick:330,pose:[0,-1.8,0,0,0.4,0],easing:"smooth"},{tick:660,pose:[0,-1.2,0,0,0.2,0],easing:"smooth"}]},{id:"pcb_board",shape:"cube",color:"#105a36",scale:[2.4,0.1,1.4],metalness:0.35,roughness:0.3,emission:0,from:[0,0.32,0,0,0,0],to:[0,0.32,0,0,0,0],easing:"smooth",keys:[{tick:330,pose:[0,-0.25,0,0,0.2,0],easing:"smooth"},{tick:660,pose:[0,0.1,0,0,0.1,0],easing:"smooth"}]},{id:"mcu_shield",shape:"cube",color:"#dbe5f0",scale:[0.9,0.18,0.9],metalness:0.95,roughness:0.12,emission:0,from:[-1.1,0.62,0,0,0,0],to:[-1.1,0.62,0,0,0,0],easing:"smooth",keys:[{tick:330,pose:[-1.3,0.65,0,0,0.3,0],easing:"smooth"},{tick:660,pose:[-1.2,0.55,0,0,0.1,0],easing:"smooth"}]},{id:"bme280_sensor",shape:"cube",color:"#e7b45b",scale:[0.35,0.14,0.35],metalness:0.85,roughness:0.2,emission:0,from:[0.6,0.58,0.75,0,0,0],to:[0.6,0.58,0.75,0,0,0],easing:"smooth",keys:[{tick:330,pose:[0.9,0.85,0.9,0,0.5,0],easing:"smooth"},{tick:660,pose:[0.75,0.62,0.82,0,0.2,0],easing:"smooth"}]},{id:"status_ring",shape:"torus",scale:[0.55,0.2,0.55],color:"#58d9ff",metalness:0.1,roughness:0.2,emission:1.8,from:[0.95,0.52,-0.45,0,0,0],to:[0.95,0.52,-0.45,0,0,0],easing:"smooth",keys:[{tick:330,pose:[1.15,1.25,-0.45,0,1.57,0],easing:"smooth"},{tick:660,pose:[1.05,0.75,-0.45,0,0.78,0],easing:"smooth"}]},{id:"tactile_button",shape:"sphere",scale:[0.2,0.2,0.2],color:"#ff6b4a",metalness:0.2,roughness:0.5,emission:0,from:[0.95,0.64,-0.45,0,0,0],to:[0.95,0.64,-0.45,0,0,0],easing:"smooth",keys:[{tick:330,pose:[1.15,1.05,-0.45,0,0,0],easing:"smooth"},{tick:660,pose:[1.05,0.68,-0.45,0,0,0],easing:"smooth"}]},{id:"transparent_lid",shape:"cube",color:"#8ca8d8",scale:[2.8,0.22,1.8],metalness:0.4,roughness:0.15,emission:0,opacity:0.35,from:[0,1.1,0,0,0,0],to:[0,1.1,0,0,0,0],easing:"smooth",keys:[{tick:330,pose:[0,2.35,0,0,-0.4,0],easing:"smooth"},{tick:660,pose:[0,1.5,0,0,-0.2,0],easing:"smooth"}]}],story:{focalRadius:4.5,chapters:[{id:"hero",progress:0.0,title:"Zephyr Sentinel-1 IoT Sensor Node",badge:"STAGE 01 · 0%",description:"Next-generation offline environmental telemetry in a parametric enclosure concept.",camera:{yaw:0.45,pitch:-0.28,distance:9.0,target:[-1.35,0,0.65],fov:45},mobileCamera:{yaw:0.45,pitch:-0.28,distance:20.0,target:[0,-1.7,0],fov:45}},{id:"exploded",progress:0.33,title:"Precision Modular Architecture",badge:"STAGE 02 · 33%",description:"Exploded inspection revealing ESP32 MCU, BME280 microclimate sensor, and snap-fit enclosure prototype (unrated).",camera:{yaw:1.25,pitch:-0.42,distance:11.5,target:[-0.4,-0.7,1.2],fov:50},mobileCamera:{yaw:1.25,pitch:-0.42,distance:18.0,target:[0,-2.9,0],fov:50}},{id:"telemetry",progress:0.66,focalRadius:3.5,title:"Environmental Sensing & Fast Wake",badge:"STAGE 03 · 66%",description:"Illustrative atmospheric sensing zone (uncalibrated, lid-off prototype) and tactile wake button layout.",camera:{yaw:2.1,pitch:-0.2,distance:7.2,target:[0.58,-0.45,1.05],fov:40},mobileCamera:{yaw:2.1,pitch:-0.2,distance:16.5,target:[0,-2.7,0],fov:40}},{id:"deploy",progress:1.0,title:"Zero-Cloud Field Deployment",badge:"STAGE 04 · 100%",description:"Standalone offline-first HTML export with zero external network requests and strict Content-Security-Policy (prototype, unrated).",camera:{yaw:3.14,pitch:-0.35,distance:8.5,target:[1.35,0,0],fov:45},mobileCamera:{yaw:3.14,pitch:-0.35,distance:20.0,target:[0,-1.7,0],fov:45}}]}};
    }
    return validate(migrate(safeClone(raw)));
  }
 return {shapes,defaults,validate,migrate,normalize,pose,mesh,renderer,timeline,assets,loadProductLaunch,get curves(){return getCurves();},get story(){return getStory();},get export(){return getExport();}};
});const DimensionCore=DimensionFactory();DimensionCore.DimensionFactorySource=DimensionFactory.toString();if(typeof globalThis!=="undefined"){globalThis.DimensionCore=DimensionCore;globalThis.DimensionFactorySource=DimensionCore.DimensionFactorySource;}if(typeof module==="object")module.exports=DimensionCore;
