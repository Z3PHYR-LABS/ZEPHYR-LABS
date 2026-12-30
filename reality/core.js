const RealityCore=(function makeCore(){
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function preset(name){
  const body=(id,x,y,vx,vy,m,r,fixed=false)=>({id,x,y,vx,vy,m,r,fixed});
  if(name==="orbit")return {gravity:0,G:4,bounce:.85,wall:false,bodies:[body("star",6,4,0,0,15,.42,true),body("planet",9,4,0,Math.sqrt(20),1,.17),body("moon",6,6,Math.sqrt(30),0,.3,.11)],springs:[]};
  if(name==="spring")return {gravity:3,G:0,bounce:.75,wall:true,bodies:[body("anchor",6,1,0,0,1,.16,true),body("mass",7,4,0,0,1,.23)],springs:[{a:"anchor",b:"mass",length:2.5,k:25,damping:.8}]};
  if(name==="collision")return {gravity:0,G:0,bounce:1,wall:true,bodies:[body("A",3,4,3,0,2,.35),body("B",9,4,-2,0,3,.42)],springs:[]};
  return {gravity:9.81,G:0,bounce:.75,wall:true,bodies:[body("pivot",6,1,0,0,1,.16,true),body("bob",8,3,0,0,1,.24)],springs:[{a:"pivot",b:"bob",length:Math.sqrt(8),k:180,damping:.15}]};
 }
 function validate(s){
  const finite=(v,min,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
  const reserved=new Set(["__proto__","constructor","prototype","tostring","valueof","hasownproperty","isprototypeof","propertyisenumerable","tolocalestring","__definegetter__","__definesetter__","__lookupgetter__","__lookupsetter__"]);
  const isPlain=(o)=>{try{if(!o||typeof o!=="object"||Array.isArray(o)||o===Object.prototype)return false;const pr=Object.getPrototypeOf(o);if(pr===null){const cd=Object.getOwnPropertyDescriptor(o,"constructor"),td=Object.getOwnPropertyDescriptor(o,Symbol.toStringTag);return !(td&&(td.get||td.set))&&!(cd&&(cd.get||cd.set))&&!(cd&&cd.value&&cd.value.prototype===o);}if(pr===Object.prototype){const cd=Object.getOwnPropertyDescriptor(o,"constructor"),td=Object.getOwnPropertyDescriptor(o,Symbol.toStringTag);return !(td&&(td.get||td.set))&&!(cd&&(cd.get||cd.set));}if(Object.getPrototypeOf(pr)!==null)return false;const cd=Object.getOwnPropertyDescriptor(pr,"constructor"),cdO=Object.getOwnPropertyDescriptor(o,"constructor");return !(cdO&&(cdO.get||cdO.set))&&!!cd&&cd.enumerable===false&&typeof cd.value==="function"&&cd.value.name==="Object"&&cd.value.prototype===pr&&/^function Object\(\) \{[ \t\r\n]*\[native code\][ \t\r\n]*\}$/.test(Function.prototype.toString.call(cd.value))&&!Object.getOwnPropertyDescriptor(pr,Symbol.toStringTag)&&!Object.getOwnPropertyDescriptor(o,Symbol.toStringTag)&&Object.prototype.toString.call(o)==="[object Object]";}catch{return false;}};
  if(!isPlain(s)||!finite(s.gravity,-30,30)||!finite(s.G,0,20)||!finite(s.bounce,0,1)||typeof s.wall!=="boolean"||!Array.isArray(s.bodies)||s.bodies.length<1||!Array.isArray(s.springs)||s.bodies.length>80||s.springs.length>160)throw Error("Invalid scene parameters.");
  const ids=new Set(),exactIds=new Set();
  for(const b of s.bodies){if(!isPlain(b)||typeof b.id!=="string"||!/^[a-zA-Z0-9_-]{1,60}$/.test(b.id)||reserved.has(b.id.toLowerCase())||ids.has(b.id.toLowerCase())||!finite(b.x,-100,100)||!finite(b.y,-100,100)||!finite(b.vx,-100,100)||!finite(b.vy,-100,100)||!finite(b.m,.01,100)||!finite(b.r,.02,1)||typeof b.fixed!=="boolean")throw Error("Invalid body.");ids.add(b.id.toLowerCase());exactIds.add(b.id);}
  for(const l of s.springs)if(!isPlain(l)||typeof l.a!=="string"||typeof l.b!=="string"||!exactIds.has(l.a)||!exactIds.has(l.b)||l.a.toLowerCase()===l.b.toLowerCase()||!finite(l.length,.05,20)||!finite(l.k,0,250)||!finite(l.damping,0,20))throw Error("Invalid spring.");
  return {gravity:s.gravity,G:s.G,bounce:s.bounce,wall:s.wall,bodies:s.bodies.map(b=>({id:b.id,x:b.x,y:b.y,vx:b.vx,vy:b.vy,m:b.m,r:b.r,fixed:b.fixed})),springs:s.springs.map(l=>({a:l.a,b:l.b,length:l.length,k:l.k,damping:l.damping}))};
 }
 function step(s,dt=1/240){
  if(typeof dt!=="number"||!Number.isFinite(dt)||dt<=0||dt>1)throw Error("Invalid dt: must be a positive finite number <= 1.");
  if(!s||!Array.isArray(s.bodies))throw Error("Invalid scene.");
  if(typeof s.gravity!=="number"||!Number.isFinite(s.gravity))throw Error("Invalid gravity: must be a finite number.");
  if(typeof s.G!=="number"||!Number.isFinite(s.G)||s.G<0)throw Error("Invalid G: must be a non-negative finite number.");
  if(typeof s.bounce!=="number"||!Number.isFinite(s.bounce)||s.bounce<0||s.bounce>1)throw Error("Invalid bounce: must be a finite number in [0, 1].");
  for(const b of s.bodies){if(typeof b.r!=="number"||!Number.isFinite(b.r)||b.r<=0||(s.wall&&b.r>=4))throw Error(s.wall?"Invalid body radius: must be a positive finite number < 4.":"Invalid body radius: must be a positive finite number.");if(!b.fixed&&(typeof b.m!=="number"||!Number.isFinite(b.m)||b.m<=0))throw Error("Invalid body mass: non-fixed body mass must be a positive finite number.");}
  if(s.springs!==undefined&&!Array.isArray(s.springs))throw Error("Invalid springs");
  const bs=s.bodies, springs=Array.isArray(s.springs)?s.springs:[], f=bs.map(b=>({x:0,y:b.m*s.gravity})), ix=new Map(bs.map((b,i)=>[b.id,i]));
  const omegaSq=new Array(bs.length).fill(0), gamma=new Array(bs.length).fill(0);
  for(const l of springs){const i=ix.get(l.a),j=ix.get(l.b),a=bs[i],b=bs[j];if(!a||!b)continue;if(typeof l.k!=="number"||!Number.isFinite(l.k)||l.k<0||typeof l.damping!=="number"||!Number.isFinite(l.damping)||l.damping<0)throw Error("Invalid spring parameter.");const ia=a.fixed?0:1/a.m,ib=b.fixed?0:1/b.m,mf=ia+ib;if(!a.fixed){omegaSq[i]+=l.k*mf;gamma[i]+=l.damping*mf;}if(!b.fixed){omegaSq[j]+=l.k*mf;gamma[j]+=l.damping*mf;}}
  for(let i=0;i<bs.length;i++){if(!bs[i].fixed&&(gamma[i]+Math.sqrt(omegaSq[i]))*dt>=2)throw Error("Simulation became unstable; lower stiffness or dt.");}
  for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){if(!s.G)continue;const a=bs[i],b=bs[j],dx=b.x-a.x,dy=b.y-a.y,d2=dx*dx+dy*dy+.01,q=s.G*a.m*b.m/Math.pow(d2,1.5);f[i].x+=q*dx;f[i].y+=q*dy;f[j].x-=q*dx;f[j].y-=q*dy;}
  for(const l of springs){const i=ix.get(l.a),j=ix.get(l.b),a=bs[i],b=bs[j];if(!a||!b)continue;const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);if(d<1e-8)continue;const nx=dx/d,ny=dy/d,q=l.k*(d-l.length)+l.damping*((b.vx-a.vx)*nx+(b.vy-a.vy)*ny);f[i].x+=q*nx;f[i].y+=q*ny;f[j].x-=q*nx;f[j].y-=q*ny;}
  bs.forEach((b,i)=>{if(b.fixed)return;b.vx+=f[i].x/b.m*dt;b.vy+=f[i].y/b.m*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;});
  for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){const a=bs[i],b=bs[j],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),rr=a.r+b.r;if(d>=rr)continue;const nx=d>1e-8?dx/d:1,ny=d>1e-8?dy/d:0,ia=a.fixed?0:1/a.m,ib=b.fixed?0:1/b.m,sum=ia+ib;if(!sum)continue;const overlap=rr-d;a.x-=nx*overlap*ia/sum;a.y-=ny*overlap*ia/sum;b.x+=nx*overlap*ib/sum;b.y+=ny*overlap*ib/sum;const rel=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;if(rel<0){const impulse=-(1+s.bounce)*rel/sum;a.vx-=impulse*nx*ia;a.vy-=impulse*ny*ia;b.vx+=impulse*nx*ib;b.vy+=impulse*ny*ib;}}
  if(s.wall)for(const b of bs){if(b.fixed)continue;if(b.x<b.r){b.x=b.r;if(b.vx<0)b.vx=-b.vx*s.bounce;}else if(b.x>12-b.r){b.x=12-b.r;if(b.vx>0)b.vx=-b.vx*s.bounce;}if(b.y<b.r){b.y=b.r;if(b.vy<0)b.vy=-b.vy*s.bounce;}else if(b.y>8-b.r){b.y=8-b.r;if(b.vy>0)b.vy=-b.vy*s.bounce;}}
  if(bs.some(b=>![b.x,b.y,b.vx,b.vy].every(Number.isFinite)))throw Error("Simulation became unstable; reset or lower stiffness.");
  return s;
 }
 function energy(s){let kinetic=0,potential=0;for(const b of s.bodies){if(!b.fixed)kinetic+=.5*b.m*(b.vx*b.vx+b.vy*b.vy);potential+=b.m*s.gravity*(8-b.y);}for(const l of s.springs){const a=s.bodies.find(b=>b.id===l.a),b=s.bodies.find(b=>b.id===l.b);potential+=.5*l.k*(Math.hypot(a.x-b.x,a.y-b.y)-l.length)**2;}for(let i=0;i<s.bodies.length;i++)for(let j=i+1;j<s.bodies.length;j++){const a=s.bodies[i],b=s.bodies[j];potential-=s.G*a.m*b.m/Math.sqrt((a.x-b.x)**2+(a.y-b.y)**2+.01);}return {kinetic,potential,total:kinetic+potential};}
  return {
    preset,
    validate,
    step,
    energy,
    get Expressions() {
      if (typeof RealityExpressions !== 'undefined') return RealityExpressions;
      if (typeof require === 'function') {
        try { return require('./expressions.js'); } catch {}
      }
      return null;
    },
    get Ghost() {
      if (typeof RealityGhost !== 'undefined') return RealityGhost;
      if (typeof require === 'function') {
        try { return require('./ghost.js'); } catch {}
      }
      return null;
    },
    get Sweeps() {
      if (typeof RealitySweeps !== 'undefined') return RealitySweeps;
      if (typeof require === 'function') {
        try { return require('./sweep.js'); } catch {}
      }
      return null;
    },
    get Verification() {
      if (typeof RealityVerification !== 'undefined') return RealityVerification;
      if (typeof require === 'function') {
        try { return require('./verification.js'); } catch {}
      }
      return null;
    }
  };
})();if(typeof module==="object")module.exports=RealityCore;else globalThis.RealityCore=RealityCore;
