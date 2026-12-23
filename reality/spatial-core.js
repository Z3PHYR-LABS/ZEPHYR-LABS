const SpatialCore=(function spatialCore(){
 const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),sub=(a,b)=>a.map((x,i)=>x-b[i]),mag=a=>Math.hypot(...a),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const colors=["#75e4c1","#c3a6ff","#f5bc76","#75baff"];
 function body(i,p,v=[0,0,0],fixed=false,r=.42){return{id:"body-"+i,p:[...p],v:[...v],m:1,r,fixed,color:fixed?"#dfb36f":colors[i%4]}}
 function preset(name){
  if(name==="pendulum")return{gravity:9.8,bounce:.75,bodies:[body(0,[0,3.5,0],[0,0,0],true,.22),body(1,[2,1.2,.8],[0,0,1.5],false,.45)],springs:[{a:0,b:1,length:3.1,k:180,damping:.08}]};
  if(name==="chain"){const bs=[body(0,[-2.6,3.6,0],[0,0,0],true,.2)];for(let i=1;i<=5;i++)bs.push(body(i,[-2.6+i*.85,3.6-i*.78,i*.22],[0,0,i*.25],false,.26));return{gravity:9.8,bounce:.75,bodies:bs,springs:bs.slice(1).map((_,i)=>({a:i,b:i+1,length:1.18,k:220,damping:.15}))}}
  if(name==="oscillator")return{gravity:0,bounce:1,bodies:[body(0,[-2,0,0],[0,0,0],true,.22),body(1,[1,0,0],[0,0,0],false,.45)],springs:[{a:0,b:1,length:2,k:12,damping:0}]};
  return{gravity:9.8,bounce:.8,bodies:Array.from({length:8},(_,i)=>body(i,[(i%4-1.5)*1.35,1+Math.floor(i/4)*1.1,((i*3)%5-2)*.65],[Math.sin(i)*1.8,0,Math.cos(i)*1.8])),springs:[]}
 }
 function validate(s){const f=(x,a,b)=>typeof x==="number"&&Number.isFinite(x)&&x>=a&&x<=b,vec=(x,lim)=>Array.isArray(x)&&x.length===3&&x.every(v=>f(v,-lim,lim));
 if(!s||!f(s.gravity,0,20)||!f(s.bounce,0,1)||!Array.isArray(s.bodies)||s.bodies.length>32||!Array.isArray(s.springs??[])||(s.springs??[]).length>64)throw Error("Invalid experiment");
 const ids=new Set();for(let i=0;i<s.bodies.length;i++){const b=s.bodies[i];if(!b||!vec(b.p,100)||!vec(b.v,100)||!f(b.m,.05,100)||!f(b.r,.05,1)||!(b.fixed===undefined||typeof b.fixed==="boolean")||!/^#[0-9a-f]{6}$/i.test(b.color))throw Error("Invalid body "+i);const id=b.id??"body-"+i;if(typeof id!=="string"||id.length>64||ids.has(id))throw Error("Invalid body ID");ids.add(id)}
 for(const j of s.springs??[])if(!j||!Number.isInteger(j.a)||!Number.isInteger(j.b)||j.a<0||j.b<0||j.a>=s.bodies.length||j.b>=s.bodies.length||j.a===j.b||!f(j.length,.1,12)||!f(j.k,0,250)||!f(j.damping,0,10))throw Error("Invalid spring");
 return{gravity:s.gravity,bounce:s.bounce,bodies:s.bodies.map((b,i)=>({...b,id:b.id??"body-"+i,fixed:!!b.fixed,p:[...b.p],v:b.fixed?[0,0,0]:[...b.v]})),springs:(s.springs??[]).map(j=>({...j}))}}
 function step(s,dt=1/240){const bs=s.bodies,forces=bs.map(b=>[0,-s.gravity*b.m,0]);
 for(const j of s.springs??[]){const a=bs[j.a],b=bs[j.b],d=sub(b.p,a.p),l=mag(d);if(l<1e-9)continue;const n=d.map(x=>x/l),q=j.k*(l-j.length)+j.damping*dot(sub(b.v,a.v),n);for(let i=0;i<3;i++){forces[j.a][i]+=q*n[i];forces[j.b][i]-=q*n[i]}}
 bs.forEach((b,i)=>{if(b.fixed)return;for(let k=0;k<3;k++){b.v[k]+=forces[i][k]/b.m*dt;b.p[k]+=b.v[k]*dt}});
 for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){const a=bs[i],b=bs[j],d=sub(b.p,a.p),l=mag(d),r=a.r+b.r;if(l>=r)continue;const n=l>1e-9?d.map(x=>x/l):[1,0,0],u=a.fixed?0:1/a.m,v=b.fixed?0:1/b.m;if(!u&&!v)continue;const q=dot(sub(b.v,a.v),n),imp=q<0?-(1+s.bounce)*q/(u+v):0;for(let k=0;k<3;k++){a.p[k]-=n[k]*(r-l)*u/(u+v);b.p[k]+=n[k]*(r-l)*v/(u+v);a.v[k]-=n[k]*imp*u;b.v[k]+=n[k]*imp*v}}
 for(const b of bs){if(b.fixed)continue;for(let k=0;k<3;k++){const lo=k===1?-2+b.r:-4+b.r,hi=k===1?5-b.r:4-b.r;if(b.p[k]<lo){b.p[k]=lo;if(b.v[k]<0)b.v[k]*=-s.bounce}if(b.p[k]>hi){b.p[k]=hi;if(b.v[k]>0)b.v[k]*=-s.bounce}}if(![...b.p,...b.v].every(Number.isFinite))throw Error("Numerical instability")}
 return s}
 function energy(s){let kinetic=0,gravity=0,elastic=0;for(const b of s.bodies){kinetic+=.5*b.m*dot(b.v,b.v);gravity+=b.m*s.gravity*(b.p[1]+2)}for(const j of s.springs??[])elastic+=.5*j.k*(mag(sub(s.bodies[j.a].p,s.bodies[j.b].p))-j.length)**2;return {kinetic,gravity,elastic,total:kinetic+gravity+elastic}}
 function linkPose(a,b){const d=sub(b,a),l=mag(d);return {length:l,pose:[...a.map((v,i)=>(v+b[i])/2),0,-Math.asin(clamp(d[2]/Math.max(l,1e-9),-1,1)),Math.atan2(d[1],d[0])]}}
 return{preset,validate,step,energy,linkPose,body}
})();if(typeof module==="object")module.exports=SpatialCore;else globalThis.SpatialCore=SpatialCore;
