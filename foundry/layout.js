const FoundryLayout=(function layoutFactory(){
 const sizes={led:[6,6,9],button:[6,6,6],i2c:[13,8,5]},finite=(v,a,b)=>typeof v==="number"&&Number.isFinite(v)&&v>=a&&v<=b;
 const settings=p=>({gap:1,boardHeight:9,boardLift:3,...p.layoutSettings});
 const get=x=>({inside:false,x:0,z:0,y:0,w:sizes[x.type]?.[0]??10,l:sizes[x.type]?.[1]??10,h:sizes[x.type]?.[2]??10,turn:false,...x.placement});
 function bounds(p){const s=settings(p),w=p.boardWidth+2*p.clearance,l=p.boardLength+2*p.clearance,top=p.height-p.wall-2;if(!finite(s.gap,0,10)||!finite(s.boardHeight,1.6,40)||!finite(s.boardLift,0,20)||!finite(w,1,220)||!finite(l,1,250)||!finite(top,1,70)||!finite(p.boardWidth,15,100)||!finite(p.boardLength,20,150))throw Error("Invalid board envelope, interior or clearance.");return {w,l,top,...s}}
 const box=(id,x,z,y,w,l,h)=>({id,min:[x-w/2,y,z-l/2],max:[x+w/2,y+h,z+l/2]});
 function component(x){const v=get(x);if(typeof v.inside!=="boolean"||typeof v.turn!=="boolean"||![v.x,v.z,v.y].every(q=>finite(q,-250,250))||![v.w,v.l,v.h].every(q=>finite(q,.5,150)))throw Error(x.id+": invalid placement dimensions.");return box(x.id,v.x,v.z,v.y,v.turn?v.l:v.w,v.turn?v.w:v.l,v.h)}
 function separation(a,b){return {distance:Math.hypot(...a.min.map((v,i)=>Math.max(0,v-b.max[i],b.min[i]-a.max[i]))),overlap:a.min.every((v,i)=>Math.min(a.max[i],b.max[i])-Math.max(v,b.min[i])>1e-8)}}
 const wallMargin=(b,d)=>Math.min(b.min[0]+d.w/2,d.w/2-b.max[0],b.min[2]+d.l/2,d.l/2-b.max[2],b.min[1],d.top-b.max[1]);
 const board=(p,d)=>box("ESP32 board envelope",0,0,d.boardLift,p.boardWidth,p.boardLength,d.boardHeight);
 function inspect(p){const d=bounds(p),boxes=[board(p,d)],findings=[],excluded=[];for(const item of p.parts){const b=component(item);if(get(item).inside)boxes.push(b);else excluded.push(item.id)}
 for(const b of boxes){const m=wallMargin(b,d);if(m< -1e-8)findings.push({severity:"error",a:b.id,message:"Outside usable interior by "+(-m).toFixed(2)+" mm",margin:m});else if(m+1e-8<d.gap)findings.push({severity:"warning",a:b.id,message:"Wall/floor/lid clearance "+m.toFixed(2)+" mm below target "+d.gap+" mm",margin:m})}
 for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j],s=separation(a,b);if(s.overlap)findings.push({severity:"error",a:a.id,b:b.id,message:"Envelope interference",margin:0});else if(s.distance+1e-8<d.gap)findings.push({severity:"warning",a:a.id,b:b.id,message:"Component clearance "+s.distance.toFixed(2)+" mm below target "+d.gap+" mm",margin:s.distance})}
 return {dimensions:d,boxes,excluded,findings,pass:findings.length===0,scope:"Axis-aligned measured or estimated envelopes only; excludes wires, connector insertion, thermal and mounting checks."}}
 function pack(p){const result=JSON.parse(JSON.stringify(p)),d=bounds(result),placed=[board(result,d)],unplaced=[];for(const item of result.parts)component(item);
 const items=result.parts.filter(x=>get(x).inside).sort((a,b)=>{const x=get(a),y=get(b);return y.w*y.l*y.h-x.w*x.l*x.h||a.id.localeCompare(b.id)});
 // Previously failed items remain in place and obstruct later candidates.
 
 for(const item of items){const q=get(item);let best=null;
 for(const turn of [false,true]){const w=turn?q.l:q.w,l=turn?q.w:q.l,y=d.gap;if(y+q.h+d.gap>d.top+1e-8)continue;
 const minX=-d.w/2+w/2+d.gap,maxX=d.w/2-w/2-d.gap,minZ=-d.l/2+l/2+d.gap,maxZ=d.l/2-l/2-d.gap;
 // Limit search cost on large projects: 1 mm grid, largest first; only already placed and previously failed bodies obstruct candidates.
 for(let z=minZ;z<=maxZ+1e-8;z+=1)for(let x=minX;x<=maxX+1e-8;x+=1){const b=box(item.id,x,z,y,w,l,q.h);if(placed.some(a=>{const s=separation(a,b);return s.overlap||s.distance+1e-8<d.gap}))continue;const score=x*x+z*z;if(!best||score<best.score-1e-8)best={x,z,y,turn,score,b}}}
 if(best){item.placement={...q,x:best.x,z:best.z,y:best.y,turn:best.turn};placed.push(best.b)}else{unplaced.push(item.id);placed.push(component(item))}}
 return {project:result,unplaced,report:inspect(result)}}
 return {settings,get,bounds,component,separation,inspect,pack};
})();if(typeof module==="object")module.exports=FoundryLayout;else globalThis.FoundryLayout=FoundryLayout;
