'use strict';
// Fail closed. Input must be collected from authenticated GitHub API by trusted CI, not PR files.
const fs=require('node:fs');
function gate(x){
 if(!/^[a-f0-9]{40}$/.test(x.headSha)||x.ciPassed!==true)return false;
 const comments=(x.comments||[]).filter(c=>c.authorAssociation==='OWNER'&&c.userId===x.ownerId&&typeof c.body==='string');
 const verdicts=comments.flatMap(c=>{const m=c.body.match(/<!-- ZEPHYR_AI_VERDICT_V3 -->\s*```json\s*([\s\S]*?)```/);try{return m?[JSON.parse(m[1])]:[]}catch{return []}}).filter(v=>v.reviewedHeadSha===x.headSha&&v.prNumber===x.prNumber&&v.reviewerIdentity==='chatgpt-principal-auditor');
 if(verdicts.some(v=>v.verdict==='CHANGES_REQUIRED'||v.findings?.some(f=>['BLOCKER','MAJOR'].includes(f.severity))))return false;
 const bot=(x.reviews||[]).some(r=>r.commitSha===x.headSha&&r.login==='chatgpt-codex-connector[bot]'&&Number.isInteger(x.trustedBotId)&&r.userId===x.trustedBotId&&r.completed===true&&r.unresolvedMajorCount===0);
 if(bot)return true;
 if(x.allowSameAccountAttestation===true&&verdicts.some(v=>v.verdict==='VERIFIED'&&Array.isArray(v.findings)&&!v.findings.some(f=>['BLOCKER','MAJOR'].includes(f.severity))))return true;
 return x.preview===true&&x.allApplicableChecksPassed===true&&x.noKnownBlockers===true&&x.reviewUnavailableHours>=3&&(x.pendingExternalAudits||[]).some(a=>a.headSha===x.headSha&&a.prNumber===x.prNumber&&a.reason);
}
module.exports=gate;
if(require.main===module){try{if(!gate(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))))process.exitCode=1}catch(e){console.error(e.message);process.exitCode=1}}
