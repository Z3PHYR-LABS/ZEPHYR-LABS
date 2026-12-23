import test from 'node:test';import assert from 'node:assert/strict';import {percentile,summarize,validateReport} from '../extension/metrics.js';
const sample=(frames=[],events=[],support={})=>({schemaVersion:1,durationMs:10000,frames:frames.map((dt,i)=>({time:i*100,dt})),events,animations:[],support});
test('percentile interpolation',()=>{assert.equal(percentile([40,10,20,30],.5),25);assert.equal(percentile([],0.5),null)});
test('average rate and configurable slow intervals',()=>{const r=sample([10,20,30,40]);const m=summarize(r,25);assert.equal(m.fps,40);assert.equal(m.slow,2);assert.equal(m.slowPercent,50);assert.equal(m.p95,38.5);assert.equal(summarize(r,40).slow,0)});
test('empty capture is not a zero FPS reading',()=>{const m=summarize(sample());assert.equal(m.fps,null);assert.equal(m.cls,null);assert.equal(m.slowPercent,null)});
test('CLS windows and recent input exclusion',()=>{const r=sample([], [{kind:'layout-shift',time:100,value:.1},{kind:'layout-shift',time:500,value:.2},{kind:'layout-shift',time:600,value:.9,hadRecentInput:true},{kind:'layout-shift',time:2000,value:.25}],{'layout-shift':true});assert.ok(Math.abs(summarize(r).cls-.3)<1e-9)});
test('CLS five second session maximum',()=>{const r=sample([],Array.from({length:8},(_,i)=>({kind:'layout-shift',time:i*900,value:.1})),{'layout-shift':true});assert.ok(Math.abs(summarize(r).cls-.6)<1e-9)});
test('invalid schema or measurement rejected',()=>{assert.throws(()=>validateReport({}));assert.throws(()=>validateReport(sample([NaN])));assert.throws(()=>validateReport(sample([-1])))});
