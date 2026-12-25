const AssemblyGeometry=(function assemblyGeometry(project,exploded=0,mechanicalModel=null,fitReport=null){
 const w=project.boardWidth,l=project.boardLength,t=project.wall,h=project.height,c=project.clearance;
 if(![w,l,t,h,c,exploded].every(Number.isFinite)||Math.min(w,l,t,h,c)<=0)throw Error("Invalid assembly dimensions");
 const ew=w+2*(t+c),el=l+2*(t+c),k=0.1,objects=[];
 function part(id,shape,color,p,size,rot=[0,0,0]){const from=[...p.map(x=>x*k),...rot];objects.push({id,shape,color,scale:size.map(x=>x*k/2),from,to:from,easing:"linear"});}
 const box=(id,color,p,size)=>part(id,"cube",color,p,size);
 const y=-h/2,pcbY=y+t+(fitReport?.dimensions.boardLift??3)+.8;
 if(mechanicalModel){
  const {d,base,lid}=mechanicalModel;
  for(const [i,[p,s]] of base.boxes.entries())box("case-cell-"+i,"#535e6d",[p[0]+s[0]/2-ew/2,y+p[2]+s[2]/2,p[1]+s[1]/2-el/2],[s[0],s[2],s[1]]);
  for(const [i,[p,s]] of lid.boxes.entries())box("lid-cell-"+i,"#8292a6",[p[0]+s[0]/2-ew/2,y+h+t-p[2]-s[2]/2+exploded*35,p[1]+s[1]/2-el/2+exploded*el*.8],[s[0],s[2],s[1]]);
 }else{
 box("case-base","#343c48",[0,y+t/2,0],[ew,t,el]);
 for(const side of [-1,1]){
  box("wall-x"+side,"#5c6674",[side*(ew-t)/2,y+h/2,0],[t,h,el]);
  box("wall-z"+side,"#5c6674",[0,y+h/2,side*(el-t)/2],[ew-2*t,h,t]);
 }
 box("lid","#727f90",[0,y+h+t/2+exploded*35,exploded*el*.8],[ew,t,el]);
 }
 box("pcb","#17654c",[0,pcbY,0],[w,1.6,l]);
 box("module-shield","#c2c8ca",[0,pcbY+2.2,-l*.18],[w*.66,2.8,l*.37]);
 box("antenna","#252e30",[0,pcbY+1.3,-l*.41],[w*.67,1.2,l*.13]);
 box("usb-connector","#c9cdd1",[0,pcbY+2.6,l*.43],[Math.min(9,w*.4),3.8,7]);
 box("regulator","#25262b",[-w*.2,pcbY+1.9,l*.18],[4,1.8,5]);
 box("controller","#262a31",[w*.19,pcbY+1.8,l*.17],[5,1.5,5]);
 const rows=Math.max(2,Math.min(19,Math.floor((l-8)/2.54)));
 for(const side of [-1,1]){
  box("header"+side,"#202328",[side*(w/2-2),pcbY+2,0],[2.6,2.4,rows*2.54]);
  for(let i=0;i<rows;i++){const z=(i-(rows-1)/2)*2.54;box("pin"+side+"-"+i,"#d5b373",[side*(w/2-2),pcbY+3.5,z],[.65,3,.65]);}
 }
 for(let i=0;i<project.parts.length;i++){
  const item=project.parts[i],inside=fitReport?.boxes.find(b=>b.id===item.id);if(inside){const bad=fitReport.findings.some(i=>i.severity==="error"&&(i.a===item.id||i.b===item.id));const color=bad?"#ef5b57":item.type==="i2c"?"#286ca8":"#74b9a0";if(inside.isOBB&&Array.isArray(inside.center)&&Array.isArray(inside.halfExtents)&&Array.isArray(inside.axes)){const [u0,u1,u2]=inside.axes;const sy=Math.max(-1,Math.min(1,-u0[2]));const ry=Math.asin(sy);const cy=Math.cos(ry);const rx=Math.abs(cy)>1e-6?Math.atan2(u1[2],u2[2]):Math.atan2(-u2[1],u1[1]);const rz=Math.abs(cy)>1e-6?Math.atan2(u0[1],u0[0]):0;part("fit-"+item.id,"cube",color,[inside.center[0],y+t+inside.center[1],inside.center[2]],inside.halfExtents.map(v=>v*2),[rx,ry,rz]);}else{const mid=inside.min.map((v,j)=>(v+inside.max[j])/2),size=inside.max.map((v,j)=>v-inside.min[j]);box("fit-"+item.id,color,[mid[0],y+t+mid[1],mid[2]],size);}continue;}const side=i%2?-1:1,z=(Math.floor(i/2)-2.5)*7;
  const x=side*(ew/2+11);
  if(item.type==="led"){part(item.id,"sphere","#e95e48",[x,pcbY+3,z],[5,6,5]);box(item.id+"-leg1","#c9cdd1",[x-1,pcbY,z],[.5,5,.5]);box(item.id+"-leg2","#c9cdd1",[x+1,pcbY,z],[.5,5,.5]);}
  else if(item.type==="button"){box(item.id,"#474d57",[x,pcbY,z],[6,3,6]);box(item.id+"-cap","#161a20",[x,pcbY+2,z],[3,2,3]);}
  else {box(item.id,"#286ca8",[x,pcbY,z],[13,1.6,8]);box(item.id+"-chip","#25272c",[x,pcbY+1.5,z],[4,1.5,4]);}
 }
 return {objects,outer:[ew,el,h],board:[w,l],scale:k};
});if(typeof module==="object")module.exports=AssemblyGeometry;else globalThis.AssemblyGeometry=AssemblyGeometry;
