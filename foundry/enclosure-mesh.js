const EnclosureMesh=(function makeEnclosure(){
 const settings=p=>({port:true,portWidth:12,portHeight:8,portBottom:4,portOffset:0,fit:.35,...p.mechanical});
 const finite=(x,a,b)=>typeof x==="number"&&Number.isFinite(x)&&x>=a&&x<=b;
 function dimensions(p){if(!p||![["boardWidth",15,100],["boardLength",20,150],["clearance",3,30],["wall",1.2,5],["height",12,70]].every(([k,a,b])=>finite(p[k],a,b)))throw Error("Invalid enclosure dimensions");
 const m=settings(p),t=p.wall,w=p.boardWidth+2*(p.clearance+t),l=p.boardLength+2*(p.clearance+t),h=p.height;
 if(typeof m.port!=="boolean"||!finite(m.portWidth,4,30)||!finite(m.portHeight,3,20)||!finite(m.portBottom,0,60)||!finite(m.portOffset,-40,40)||!finite(m.fit,.15,1))throw Error("Invalid mechanical settings");
 const x=w/2+m.portOffset-m.portWidth/2, z=m.portBottom, lip= Math.min(1.5,t),depth=2;
 if(m.port&&(x<t+1||x+m.portWidth>w-t-1||z<t+1||z+m.portHeight>h-1))throw Error("Port opening must leave at least 1 mm of material beyond the floor, side walls and rim.");
 return {w,l,h,t,m,x,z,lip,depth};}
 const range=(...a)=>[...new Set(a)].sort((a,b)=>a-b);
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
 function build(p){const d=dimensions(p),{w,l,h,t,m,x,z,lip,depth}=d;
 const base=mesh(range(0,t,w-t,w,...(m.port?[x,x+m.portWidth]:[])),range(0,t,l-t,l),range(0,t,h,...(m.port?[z,z+m.portHeight]:[])),(X,Y,Z)=>{
 if(Z<t)return true;const wall=X<t||X>w-t||Y<t||Y>l-t;
 const hole=m.port&&Y>l-t&&X>x&&X<x+m.portWidth&&Z>z&&Z<z+m.portHeight;return wall&&!hole;});
 const a=t+m.fit,b=w-a,c=l-a;
 const lid=mesh(range(0,a,a+lip,b-lip,b,w),range(0,a,a+lip,c-lip,c,l),range(0,t,t+depth),(X,Y,Z)=>Z<t||(X>a&&X<b&&Y>a&&Y<c&&(X<a+lip||X>b-lip||Y<a+lip||Y>c-lip)));
 return {d,base,lid};}
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
 function audit(tris){const edges=new Map();let volume=0,area=0;const bounds=[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]];
 const key=p=>p.join(",");
 for(const [a,b,c] of tris){const n=cross(sub(b,a),sub(c,a));const len=Math.hypot(...n);if(!(len>0))throw Error("Degenerate triangle");area+=len/2;volume+=dot(a,cross(b,c))/6;for(const p of [a,b,c])for(let k=0;k<3;k++){bounds[0][k]=Math.min(bounds[0][k],p[k]);bounds[1][k]=Math.max(bounds[1][k],p[k]);}
 for(const [u,v] of [[a,b],[b,c],[c,a]]){const U=key(u),V=key(v),edge=U<V?U+"|"+V:V+"|"+U,old=edges.get(edge)||[0,0];old[0]++;old[1]+=U<V?1:-1;edges.set(edge,old);}}
 return {watertight:[...edges.values()].every(([count,dir])=>count===2&&dir===0)&&volume>0,volume,area,bounds,triangles:tris.length};}
 function stl(tris,name="ZephyrFoundry"){const out=new ArrayBuffer(84+50*tris.length),v=new DataView(out),bytes=new Uint8Array(out);for(let i=0;i<Math.min(name.length,80);i++)bytes[i]=name.charCodeAt(i)&127;v.setUint32(80,tris.length,true);let offset=84;for(const [a,b,c] of tris){let n=cross(sub(b,a),sub(c,a));const len=Math.hypot(...n);n=n.map(x=>x/len);for(const x of [...n,...a,...b,...c]){v.setFloat32(offset,x,true);offset+=4}v.setUint16(offset,0,true);offset+=2;}return out;}
 function scad(model){const {d,base,lid}=model;const block=([p,s])=>"  translate("+JSON.stringify(p)+") cube("+JSON.stringify(s)+");";return "// Zephyr Foundry enclosure, millimeters. Verify connector and board fit before printing.\nw="+d.w+"; l="+d.l+"; h="+d.h+";\nmodule base(){union(){\n"+base.boxes.map(block).join("\n")+"\n}}\nmodule lid(){union(){\n"+lid.boxes.map(block).join("\n")+"\n}}\nbase(); translate([w+8,0,0]) lid();\n";}
 return {settings,dimensions,build,audit,stl,scad};
})();if(typeof module==="object")module.exports=EnclosureMesh;else globalThis.EnclosureMesh=EnclosureMesh;
