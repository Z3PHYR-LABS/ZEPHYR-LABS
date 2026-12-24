import { saveReport } from './storage.js';
const $=id=>document.getElementById(id);let tab;
function status(s){$('status').textContent=s;}
async function invoke(method){const [r]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:m=>globalThis.__motionScope?.[m](),args:[method]});return r?.result;}
async function refresh(){try{[tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||!/^https?:\/\//.test(tab.url||''))throw new Error('Open a regular HTTP(S) website first.');await chrome.scripting.executeScript({target:{tabId:tab.id},files:['collector.js']});const s=await invoke('status');$('start').disabled=s.active;$('stop').disabled=!s.available;status(s.active?`Recording · ${Math.round(s.elapsed/1000)}s elapsed`:s.available?'Recording available.':'Ready to record this tab.');}catch(e){status(e.message||'This page cannot be recorded.');}}
async function openReport(){await chrome.tabs.create({url:chrome.runtime.getURL('report.html')});}
$('start').onclick=async()=>{try{const r=await invoke('start');if(!r?.ok)throw new Error(r?.error||'Could not start.');await refresh();window.close();}catch(e){status(e.message);}};
$('stop').onclick=async()=>{try{const r=await invoke('stop');if(!r?.ok)throw new Error(r?.error||'Recording lost.');await saveReport(r.report);await openReport();window.close();}catch(e){status(e.message);}};
$('report').onclick=()=>openReport().catch(e=>status(e.message));refresh();

