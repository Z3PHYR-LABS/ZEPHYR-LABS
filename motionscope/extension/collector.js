/* MotionScope: user-triggered, isolated-world collector. No network access. */
(() => {
  'use strict';
  if (globalThis.__motionScope) return;
  const MAX_FRAMES = 18000, MAX_EVENTS = 3000, MAX_MS = 120000;
  let current = null;
  const round = n => Math.round(n * 100) / 100;
  const targetName = el => el?.tagName?.toLowerCase() || 'element';
  function start() {
    if (current?.active) return {ok:false, error:'A recording is already running.'};
    const origin = performance.now();
    const s = {active:true, origin, last:null, raf:0, timeout:0, observers:[], removers:[], known:new WeakMap(), nextAnimation:0, live:new Map(), lastScan:-Infinity, data:{schemaVersion:1, recordedAt:new Date().toISOString(), page:location.origin === 'null' ? 'local file' : location.origin, durationMs:0, viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio}, frames:[], events:[], animations:[], support:{}, truncated:false, endReason:null}};
    current = s;
    const now = () => round(performance.now()-origin);
    const emit = (kind, detail={}, time=now()) => {
      if (!s.active || time < 0) return;
      if (s.data.events.length >= MAX_EVENTS) {s.data.truncated=true; return;}
      s.data.events.push({kind,time:round(time),...detail});
    };
    const listen = (obj, event, fn, options) => {obj.addEventListener(event,fn,options);s.removers.push(()=>obj.removeEventListener(event,fn,options));};
    function observe(type, handler) {
      try {
        if (!PerformanceObserver.supportedEntryTypes.includes(type)) {s.data.support[type]=false;return;}
        const o=new PerformanceObserver(list=>{for(const e of list.getEntries()) if(e.startTime>=origin)handler(e);});
        o.observe({type,buffered:false,...(type==='event'?{durationThreshold:16}:{})});
        s.observers.push({o,handler});s.data.support[type]=true;
      } catch {s.data.support[type]=false;}
    }
    observe('longtask',e=>emit('longtask',{duration:round(e.duration)},e.startTime-origin));
    observe('layout-shift',e=>emit('layout-shift',{value:round(e.value*10000)/10000,hadRecentInput:e.hadRecentInput},e.startTime-origin));
    observe('event',e=>emit('event-timing',{name:e.name,duration:round(e.duration),inputDelay:round(e.processingStart-e.startTime)},e.startTime-origin));
    let lastScroll=-Infinity;
    listen(document,'scroll',()=>{const t=now();if(t-lastScroll>180){emit('scroll',{x:round(scrollX),y:round(scrollY)},t);lastScroll=t;}},{capture:true,passive:true});
    listen(document,'pointerdown',e=>emit('pointer',{target:targetName(e.target)}),{capture:true,passive:true});
    listen(document,'keydown',()=>emit('keyboard'),{capture:true,passive:true});
    listen(document,'visibilitychange',()=>{s.last=null;emit('visibility',{state:document.visibilityState});});
    listen(window,'resize',()=>emit('resize',{width:innerWidth,height:innerHeight}),{passive:true});
    function sampleAnimations(t) {
      if (typeof document.getAnimations!=='function') return;
      let list;try{list=document.getAnimations();}catch{return;}
      const seen=new Set();
      for(const a of list.slice(0,250)) {
        let id=s.known.get(a);
        if(id===undefined){
          if(s.data.animations.length>=1000){s.data.truncated=true;continue;}
          id=s.nextAnimation++;s.known.set(a,id);
          const timing=a.effect?.getTiming?.()||{};
          const item={id,name:String(a.animationName||a.transitionProperty||'Web Animation').slice(0,100),target:targetName(a.effect?.target),start:round(t),end:null,duration:typeof timing.duration==='number'&&Number.isFinite(timing.duration)?round(timing.duration):null,iterations:Number.isFinite(timing.iterations)?timing.iterations:null,easing:typeof timing.easing==='string'?timing.easing.slice(0,100):null,state:a.playState};
          s.data.animations.push(item);s.live.set(id,item);
        }
        seen.add(id);const item=s.live.get(id);if(item){item.state=a.playState;if(a.playState==='finished'||a.playState==='idle'){item.end=round(t);s.live.delete(id);}}
      }
      for(const [id,item] of s.live)if(!seen.has(id)){item.end=round(t);s.live.delete(id);}
      if(list.length>250)s.data.truncated=true;
    }
    s.data.support.animations=typeof document.getAnimations==='function';
    function tick(ts) {
      if(!s.active)return;
      if(!document.hidden){
        const t=ts-origin;
        if(s.last!==null&&ts>=s.last&&s.data.frames.length<MAX_FRAMES)s.data.frames.push({time:round(Math.max(0,t)),dt:round(ts-s.last)});
        else if(s.data.frames.length>=MAX_FRAMES)s.data.truncated=true;
        s.last=ts;
        if(t-s.lastScan>=100){sampleAnimations(t);s.lastScan=t;}
      }else s.last=null;
      s.raf=requestAnimationFrame(tick);
    }
    s.raf=requestAnimationFrame(tick);
    s.timeout=setTimeout(()=>finish('time-limit'),MAX_MS);
    emit('record-start');return {ok:true};
  }
  function finish(reason='user') {
    const s=current;if(!s)return {ok:false,error:'No recording found in this page.'};
    if(s.active){
      for(const {o,handler} of s.observers){for(const e of o.takeRecords())if(e.startTime>=s.origin)handler(e);o.disconnect();}
      s.active=false;cancelAnimationFrame(s.raf);clearTimeout(s.timeout);for(const remove of s.removers)remove();
      s.data.durationMs=round(performance.now()-s.origin);s.data.endReason=reason;
      s.data.events.sort((a,b)=>a.time-b.time);
    }
    return {ok:true,report:s.data};
  }
  globalThis.__motionScope={start,stop:()=>finish(),status:()=>({active:!!current?.active,available:!!current,elapsed:current?round(current.active?performance.now()-current.origin:current.data.durationMs):0})};
})();
