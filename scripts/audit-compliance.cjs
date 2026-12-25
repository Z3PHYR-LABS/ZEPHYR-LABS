'use strict';
// Initial structural gate, not a complete license or security audit.
const fs=require('node:fs'),assert=require('node:assert/strict');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const allowed=new Set(['MIT','Apache-2.0','BSD-2-Clause','BSD-3-Clause','ISC','CC0-1.0','Zlib','zlib']);
for(const p of ['foundry','dimension','reality','motionscope'])assert(fs.existsSync(p+'/LICENSE'),p+' license missing');
const tasks=read('docs/engineering/ROADMAP_DAG.json').tasks;
assert(tasks.length>=24);const ids=new Set(tasks.map(t=>t.id));assert.equal(ids.size,tasks.length);
const done=new Set();while(done.size<tasks.length){const n=done.size;for(const t of tasks)if(t.dependsOn.every(d=>ids.has(d)&&done.has(d)))done.add(t.id);assert(done.size>n,'DAG cycle or missing dependency')}
for(const p of ['package-lock.json','motionscope/package-lock.json'])if(fs.existsSync(p)){for(const [name,v] of Object.entries(read(p).packages||{})){if(!name||v.dev)continue;assert(allowed.has(v.license),'Unverified runtime license: '+name);assert(v.integrity,'Missing integrity: '+name)}}
const {validateAccounting}=require('./verify-progress-accounting.cjs');
const regPath='docs/engineering/REMEDIATION_REGISTER_HD06.json';
const remediationRegister=fs.existsSync(regPath)?read(regPath):null;
const acct=validateAccounting({ledger:read('docs/engineering/LEDGER.json'),dag:read('docs/engineering/ROADMAP_DAG.json'),metrics:read('docs/engineering/METRICS.json'),remediationRegister,checkGitHistory:true,requireFullHistory:false,repoDir:process.cwd()});
assert(acct.ok,'Progress accounting check failed: '+acct.errors.join('; '));
console.log('Structural checks passed (accounting gitHistoryVerification='+acct.gitHistoryVerification+'); bundled asset/transitive provenance and security require separate audit.');
