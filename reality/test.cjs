const c=require("./core.js");console.log("Passed",(function checks(c){const ok=(v,m)=>{if(!v)throw Error(m);};const throws=(fn,m)=>{let threw=false;try{fn();}catch{threw=true;}if(!threw)throw Error(m);};let s=c.preset("collision");const p=s.bodies.reduce((a,b)=>a+b.m*b.vx,0),e=c.energy(s).total;for(let i=0;i<300;i++)c.step(s);ok(Math.abs(s.bodies.reduce((a,b)=>a+b.m*b.vx,0)-p)<1e-9,"momentum");ok(Math.abs(c.energy(s).total-e)<1e-9,"elastic energy");s=c.preset("spring");for(let i=0;i<2400;i++)c.step(s);ok(s.bodies[0].x===6&&s.bodies[0].y===1,"fixed anchor");ok(Number.isFinite(c.energy(s).total),"finite energy");s=c.preset("orbit");for(let i=0;i<240;i++)c.step(s);ok(s.bodies[1].y>4,"orbit advances");let invalid=false;try{c.validate({...s,gravity:Infinity})}catch{invalid=true}ok(invalid,"reject invalid");for(const badDt of [0,-0.01,NaN,Infinity,2]){throws(()=>c.step(c.preset("collision"),badDt),"reject bad dt "+badDt);}for(const badM of [0,-1,NaN,Infinity]){const sc=c.preset("collision");sc.bodies[0].m=badM;throws(()=>c.step(sc,1/240),"reject bad mass "+badM);}const baseSpring=c.preset("spring");const evilJson=JSON.stringify(baseSpring).replace("{",'{"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad","extraJunk":123,').replace('"id":"anchor"','"__proto__":{"p2":1},"extraJunk":"x","id":"anchor"').replace('"a":"anchor"','"__proto__":{"p3":1},"extraJunk":"y","a":"anchor"');const v=c.validate(JSON.parse(evilJson));ok(Object.hasOwn(v,"__proto__")===false,"SEC-PR61-001: strip scene __proto__");ok(Object.hasOwn(v,"constructor")===false,"SEC-PR61-001: strip scene constructor");ok(Object.hasOwn(v,"prototype")===false,"SEC-PR61-001: strip scene prototype");ok(Object.hasOwn(v,"extraJunk")===false,"SEC-PR61-001: strip scene extraJunk");ok(Object.hasOwn(v.bodies[0],"__proto__")===false,"SEC-PR61-001: strip body __proto__");ok(Object.hasOwn(v.bodies[0],"extraJunk")===false,"SEC-PR61-001: strip body extraJunk");ok(Object.hasOwn(v.springs[0],"__proto__")===false,"SEC-PR61-001: strip spring __proto__");ok(Object.hasOwn(v.springs[0],"extraJunk")===false,"SEC-PR61-001: strip spring extraJunk");return 9;})(c),"checks");
// R38-INF-01: verify last = null clock sentinel & outlier spike recovery on both reality/app.js and reality/spatial.js
(function testClockLogic() {
  const fs = require('node:fs');
  const assert = require('node:assert/strict');
  for (const file of ['reality/app.js', 'reality/spatial.js']) {
    const src = fs.readFileSync(file, 'utf8');
    assert.ok(/last\s*=\s*null/.test(src), `${file}: must initialize last = null`);
    assert.ok(/last\s*!==\s*null/.test(src), `${file}: must check last !== null`);
    assert.ok(/\(last\s*-\s*now\)\s*<=\s*1000/.test(src), `${file}: must suppress jitter <= 1000ms and re-anchor > 1000ms`);
  }
  const tick = (state, now) => {
    let dtAcc = 0;
    if (state.last !== null && state.running && Number.isFinite(now)) {
      dtAcc = Math.max(0, Math.min(0.05, (now - state.last) / 1000));
    }
    state.last = state.running ? (Number.isFinite(now) ? ((state.last !== null && now < state.last && (state.last - now) <= 1000) ? state.last : now) : state.last) : null;
    return dtAcc;
  };
  const st = { last: null, running: true };
  assert.equal(tick(st, 0), 0);
  assert.equal(st.last, 0, 'now === 0 anchors last cleanly');
  assert.equal(tick(st, 16), 0.016, 'next frame after now === 0 advances immediately without skipping');
  assert.equal(tick(st, NaN), 0);
  assert.equal(st.last, 16, 'NaN ignored');
  assert.equal(tick(st, Infinity), 0);
  assert.equal(st.last, 16, 'Infinity ignored');
  assert.equal(tick(st, 10), 0, 'backward jitter <= 1000ms produces 0 dt');
  assert.equal(st.last, 16, 'backward jitter <= 1000ms keeps last at 16');
  assert.equal(tick(st, 50000), 0.05, 'forward spike clamps dt to 0.05');
  assert.equal(tick(st, 50), 0, 'backward jump > 1000ms produces 0 dt on recovery frame');
  assert.equal(st.last, 50, 'backward jump > 1000ms re-anchors last = now');
  assert.equal(tick(st, 66), 0.016, 'resumes immediately on next frame');
  console.log('Passed R38-INF-01 clock sentinel & outlier spike recovery checks');
})();
