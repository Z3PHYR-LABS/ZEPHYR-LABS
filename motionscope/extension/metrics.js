/* Pure metrics, shared by report and tests. */
export function percentile(values,p){if(!values.length)return null;const a=[...values].sort((x,y)=>x-y);const index=(a.length-1)*p;const lo=Math.floor(index),hi=Math.ceil(index);return a[lo]+(a[hi]-a[lo])*(index-lo);}
export function validateReport(r){
  if(!r||r.schemaVersion!==1||!Number.isFinite(r.durationMs)||r.durationMs<0||!Array.isArray(r.frames)||!Array.isArray(r.events)||!Array.isArray(r.animations))throw new Error('Not a supported MotionScope report.');
  if(r.frames.length>18000||r.events.length>3000||r.animations.length>1000)throw new Error('Report exceeds safety limits.');
  if(!r.frames.every(f=>f&&Number.isFinite(f.time)&&f.time>=0&&Number.isFinite(f.dt)&&f.dt>=0)||!r.events.every(e=>e&&Number.isFinite(e.time)&&typeof e.kind==='string')||!r.animations.every(a=>a&&Number.isFinite(a.start)&&typeof a.name==='string'&&(a.end==null||Number.isFinite(a.end))))throw new Error('Report contains invalid measurements.');
  return r;
}
export function summarize(r,threshold=25){
  validateReport(r);const d=r.frames.map(f=>f.dt),total=d.reduce((a,b)=>a+b,0);
  const shifts=r.events.filter(e=>e.kind==='layout-shift'&&!e.hadRecentInput&&Number.isFinite(e.value));
  // CLS session window: maximum sum, gaps <1s, window <5s.
  let cls=0,windowStart=-Infinity,last=-Infinity,sum=0;
  for(const e of [...shifts].sort((a,b)=>a.time-b.time)){if(e.time-last>=1000||e.time-windowStart>=5000){sum=0;windowStart=e.time;}sum+=e.value;last=e.time;cls=Math.max(cls,sum);}
  const slow=d.filter(x=>x>threshold).length;
  return {frames:d.length,fps:total>0?1000*d.length/total:null,median:percentile(d,.5),p95:percentile(d,.95),max:d.length?Math.max(...d):null,slow,slowPercent:d.length?100*slow/d.length:null,longTasks:r.events.filter(e=>e.kind==='longtask').length,cls:r.support?.['layout-shift']?cls:null,animations:r.animations.length};
}
export function format(n,d=1){return n==null||!Number.isFinite(n)?'—':n.toFixed(d);}
