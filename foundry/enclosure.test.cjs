console.log("Passed",(function tests(C){let count=0;const ok=(x,m)=>{if(!x)throw Error(m);count++},near=(a,b)=>Math.abs(a-b)<1e-7;const p={boardWidth:28,boardLength:52,clearance:6,wall:2,height:22};
 const m=C.build(p),d=m.d,A=C.audit(m.base.tris),B=C.audit(m.lid.tris);
 ok(A.watertight&&B.watertight,"closed outward meshes");ok(A.bounds[1].join(",")==="44,68,22","base bounds");ok(B.bounds[1].join(",")==="44,68,4","lid bounds");
 const expected=d.w*d.l*d.h-(d.w-2*d.t)*(d.l-2*d.t)*(d.h-d.t)-d.m.portWidth*d.m.portHeight*d.t;
 ok(near(A.volume,expected),"analytical base volume");
 const a=d.t+d.m.fit,W=d.w-2*a,L=d.l-2*a;ok(near(B.volume,d.w*d.l*d.t+(W*L-(W-2*d.lip)*(L-2*d.lip))*d.depth),"analytical lid volume");
 const closed=C.build({...p,mechanical:{port:false}});ok(near(C.audit(closed.base.tris).volume-A.volume,192),"port subtraction");
 const stl=C.stl(m.base.tris);ok(stl.byteLength===84+50*A.triangles&&new DataView(stl).getUint32(80,true)===A.triangles,"binary STL length and count");
 ok(C.scad(m).includes("module base")&&C.scad(m).includes("module lid"),"editable SCAD");
 let bad=false;try{C.build({...p,mechanical:{portBottom:0}})}catch{bad=true}ok(bad,"reject floor breach");
 bad=false;try{C.build({...p,mechanical:{portOffset:30}})}catch{bad=true}ok(bad,"reject side breach");
 for(const t of [1.2,2,5]){const q=C.build({...p,wall:t,mechanical:{port:false,fit:.8}});ok(C.audit(q.base.tris).watertight&&C.audit(q.lid.tris).watertight,"wall variation");}
 return count;})(require("./enclosure-mesh.js")),"enclosure mesh checks");
