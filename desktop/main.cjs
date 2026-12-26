const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL,fileURLToPath}=require('node:url');

const OFFLINE_PROBE_URL='https://example.invalid/zephyr-offline-smoke';

const PRODUCT_SMOKE_SPECS={
  reality:{
    globals:['RealityIntegrators','RealityRotation','RealityContacts','RealityExpressions','RealityGhost','RealitySweeps','RealityVerification','RealityCore'],
    selectors:['#clock','#view','#run-verification','#export-verif-report']
  },
  dimension:{
    globals:['DimensionCurves','DimensionStory','DimensionGLTF','DimensionExport','DimensionCore','DimensionRenderer'],
    selectors:['#view','#export','#position']
  },
  foundry:{
    globals:['DimensionCore','FoundryLayout','AssemblyGeometry','EnclosureMesh','FoundryBoardRules','FoundryFabrication','FoundrySlicer','FoundryCore'],
    selectors:['#assembly-view','#valid','#stl-base']
  }
};

function buildFunctionalProbeSnippet(product){
  if(product==='foundry'){
    return `(function(){
      try{
        if(!globalThis.FoundryCore||!globalThis.EnclosureMesh||!globalThis.FoundryFabrication||!globalThis.FoundrySlicer){
          return {ok:false,product:'foundry',error:'Missing Foundry runtime globals'};
        }
        const project=globalThis.FoundryCore.defaults();
        const built=globalThis.EnclosureMesh.build(project);
        const stlBuf=globalThis.EnclosureMesh.stl(built.base.tris,'zephyr-smoke-base');
        const topo=globalThis.EnclosureMesh.auditTopology(built.base.tris);
        const parsed=globalThis.EnclosureMesh.parseSTL(stlBuf);
        const watertight=Boolean(topo&&topo.watertight===true&&parsed&&parsed.watertight===true);
        const stlBytes=stlBuf&&typeof stlBuf.byteLength==='number'?stlBuf.byteLength:0;
        const ok=Boolean(watertight&&stlBytes>84&&topo.triangles>0&&Number.isFinite(topo.volume)&&topo.volume>0);
        return {ok,product:'foundry',watertight,stlBytes,triangles:topo?topo.triangles:0,volume:topo?topo.volume:0};
      }catch(err){
        return {ok:false,product:'foundry',error:String(err&&err.message?err.message:err)};
      }
    })()`;
  }
  if(product==='dimension'){
    return `(function(){
      try{
        if(!globalThis.DimensionCore||!globalThis.DimensionExport){
          return {ok:false,product:'dimension',error:'Missing Dimension runtime globals'};
        }
        const scene=globalThis.DimensionCore.defaults();
        const html=globalThis.DimensionExport.exportHTML(scene);
        const hasCsp=typeof html==='string'&&/Content-Security-Policy/i.test(html);
        const hasStrictSha256Csp=typeof html==='string'&&/script-src[^"']*['"]sha256-[A-Za-z0-9+/=]+['"]/.test(html);
        const htmlLength=typeof html==='string'?html.length:0;
        const ok=Boolean(htmlLength>1000&&hasCsp&&hasStrictSha256Csp);
        return {ok,product:'dimension',htmlLength,hasCsp,hasStrictSha256Csp};
      }catch(err){
        return {ok:false,product:'dimension',error:String(err&&err.message?err.message:err)};
      }
    })()`;
  }
  if(product==='reality'){
    return `(function(){
      try{
        if(!globalThis.RealityCore||!globalThis.RealityIntegrators||!globalThis.RealityVerification){
          return {ok:false,product:'reality',error:'Missing Reality runtime globals'};
        }
        const scene=globalThis.RealityCore.preset('spring');
        const e0=globalThis.RealityCore.energy(scene).total;
        globalThis.RealityCore.step(scene,1/240);
        const e1=globalThis.RealityCore.energy(scene).total;
        const energyDrift=Math.abs(e1-e0);
        const ok=Boolean(Number.isFinite(e0)&&Number.isFinite(e1)&&e0>0&&Number.isFinite(energyDrift)&&energyDrift<0.05);
        return {ok,product:'reality',initialEnergy:e0,finalEnergy:e1,energyDrift};
      }catch(err){
        return {ok:false,product:'reality',error:String(err&&err.message?err.message:err)};
      }
    })()`;
  }
  return `({ok:false,product:${JSON.stringify(product||null)},error:'Unknown smoke product'})`;
}

function detectProduct(envProduct){
  if(envProduct&&Object.hasOwn(PRODUCT_SMOKE_SPECS,envProduct))return envProduct;
  try{
    const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'package.json'),'utf8'));
    const suffix=String(pkg.name||'').replace(/^zephyr-/,'');
    if(Object.hasOwn(PRODUCT_SMOKE_SPECS,suffix))return suffix;
  }catch{}
  return null;
}

function normalizeCanonicalPath(inputPath,platform){
  const isWin=platform==='win32';
  const pMod=isWin?path.win32:path.posix;
  let cleaned=String(inputPath||'');
  if(isWin&&/^\/[A-Za-z]:[\\/]/.test(cleaned)){
    cleaned=cleaned.slice(1);
  }
  const resolved=pMod.resolve(cleaned);
  return isWin?resolved.toLowerCase():resolved;
}

function decodeFileUrlToCanonicalPath(raw,platform){
  if(typeof raw!=='string'||!raw.startsWith('file://'))return null;
  if(/%2f|%5c|\0/i.test(raw))return null;
  let parsed;
  try{
    parsed=new URL(raw);
  }catch{
    return null;
  }
  if(parsed.protocol!=='file:')return null;
  // Reject non-empty hostnames (blocks UNC paths like file://evil-host/share/file)
  if(parsed.hostname&&parsed.hostname!=='')return null;
  let filePath;
  try{
    if(platform==='win32'&&typeof process!=='undefined'&&process.platform!=='win32'){
      filePath=decodeURIComponent(parsed.pathname);
    }else{
      filePath=fileURLToPath(parsed);
    }
  }catch{
    return null;
  }
  if(filePath.includes('\0'))return null;
  return normalizeCanonicalPath(filePath,platform);
}

function isAllowedAppFileUrl(raw,bundleDir,platform=(typeof process!=='undefined'&&process.platform)||'linux'){
  const target=decodeFileUrlToCanonicalPath(raw,platform);
  if(!target)return false;
  const isWin=platform==='win32';
  const sep=isWin?'\\':'/';
  const root=normalizeCanonicalPath(bundleDir,platform);
  const rootPrefix=root.endsWith(sep)?root:root+sep;
  return target===root||target.startsWith(rootPrefix);
}

function isAllowedNavigationUrl(raw,bundleDir,allowedNames,platform=(typeof process!=='undefined'&&process.platform)||'linux'){
  const target=decodeFileUrlToCanonicalPath(raw,platform);
  if(!target)return false;
  const isWin=platform==='win32';
  const pMod=isWin?path.win32:path.posix;
  for(const name of allowedNames){
    const allowedTarget=normalizeCanonicalPath(pMod.join(bundleDir,name),platform);
    if(target===allowedTarget)return true;
  }
  return false;
}

function shouldBlockRequest(raw,bundleDir,platform=(typeof process!=='undefined'&&process.platform)||'linux'){
  if(typeof raw!=='string'||!raw)return true;
  if(raw.startsWith('file://')){
    return !isAllowedAppFileUrl(raw,bundleDir,platform);
  }
  if(raw.startsWith('blob:file:///')||raw.startsWith('blob:null/')){
    return false;
  }
  return true;
}

function resolveCanonicalAppRoot(dir){
  try{
    if(fs.realpathSync&&typeof fs.realpathSync.native==='function'){
      return fs.realpathSync.native(dir);
    }
    return fs.realpathSync(dir);
  }catch{
    return path.resolve(dir);
  }
}

function writeSmokeReport(reportPath,report){
  if(reportPath){
    try{
      fs.mkdirSync(path.dirname(reportPath),{recursive:true});
      fs.writeFileSync(reportPath,JSON.stringify(report,null,2));
    }catch(err){
      console.error('Failed to write smoke report:',err);
    }
  }
  console.log(JSON.stringify(report));
}

if(app&&typeof app.whenReady==='function'){
  app.whenReady().then(()=>{
    const appRoot=resolveCanonicalAppRoot(__dirname);
    const isSmokeMode=typeof process!=='undefined'&&process.env&&(process.env.ZEPHYR_PACKAGED_SMOKE==='1'||process.env.ZEPHYR_SMOKE_MODE==='1');
    const smokeReportPath=isSmokeMode&&process.env.ZEPHYR_SMOKE_REPORT?process.env.ZEPHYR_SMOKE_REPORT:null;
    const smokeProduct=isSmokeMode?detectProduct(process.env.ZEPHYR_SMOKE_PRODUCT):null;
    const smokeSettleMs=isSmokeMode&&Number(process.env.ZEPHYR_SMOKE_SETTLE_MS)>=0?Math.min(10000,Number(process.env.ZEPHYR_SMOKE_SETTLE_MS)):1500;
    const smokeBlockedUrls=[];
    let probeActive=false;

    const ses=session.defaultSession;
    ses.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));
    ses.setPermissionCheckHandler(()=>false);
    ses.webRequest.onBeforeRequest((details,callback)=>{
      const raw=details&&typeof details.url==='string'?details.url:'';
      const blocked=shouldBlockRequest(raw,appRoot);
      if(blocked&&isSmokeMode&&smokeBlockedUrls.length<50){
        smokeBlockedUrls.push(raw.slice(0,200));
      }
      if(blocked)return callback({cancel:true});
      return callback({cancel:false});
    });

    const window=new BrowserWindow({
      width:1360,
      height:860,
      minWidth:650,
      minHeight:480,
      show:!isSmokeMode,
      backgroundColor:'#15171b',
      autoHideMenuBar:true,
      webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webviewTag:false,webSecurity:true}
    });
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    const allowedPages=['index.html','spatial.html'];
    window.webContents.on('will-navigate',(e,url)=>{if(!isAllowedNavigationUrl(url,appRoot,allowedPages))e.preventDefault()});
    window.webContents.on('will-attach-webview',e=>e.preventDefault());

    if(isSmokeMode){
      const report={
        product:smokeProduct,
        passed:false,
        windowCreated:true,
        didFinishLoad:false,
        readyState:null,
        domReadyTextLength:0,
        consoleErrors:[],
        didFailLoadErrors:[],
        renderProcessGone:null,
        unresponsive:false,
        missingGlobals:[],
        missingSelectors:[],
        missingLocalScripts:[],
        functionalCheck:null,
        offlineBlocking:{
          handlerAllBlocked:false,
          rendererFetchBlocked:false,
          probeInterceptedByWebRequest:false,
          allBlocked:false,
          handlerChecks:{},
          blockedRequestsObserved:smokeBlockedUrls
        },
        error:null
      };
      let finished=false;
      let watchdog=null;
      const finalize=(errMessage)=>{
        if(finished)return;
        finished=true;
        if(watchdog&&typeof clearTimeout==='function')clearTimeout(watchdog);
        if(errMessage)report.error=String(errMessage);
        report.passed=(
          !report.error&&
          report.windowCreated===true&&
          report.didFinishLoad===true&&
          report.readyState==='complete'&&
          report.domReadyTextLength>0&&
          report.consoleErrors.length===0&&
          report.didFailLoadErrors.length===0&&
          report.renderProcessGone===null&&
          report.unresponsive===false&&
          report.missingGlobals.length===0&&
          report.missingSelectors.length===0&&
          report.missingLocalScripts.length===0&&
          Boolean(report.functionalCheck&&report.functionalCheck.ok===true)&&
          report.offlineBlocking.allBlocked===true
        );
        writeSmokeReport(smokeReportPath,report);
        if(typeof app.exit==='function')app.exit(report.passed?0:1);
        else app.quit();
      };

      if(typeof setTimeout==='function'){
        watchdog=setTimeout(()=>finalize('Timed out waiting for packaged renderer smoke check'),20000);
      }

      window.on('unresponsive',()=>{
        report.unresponsive=true;
        finalize('Renderer window became unresponsive');
      });

      window.webContents.on('render-process-gone',(_e,details)=>{
        report.renderProcessGone=details||{reason:'unknown'};
        finalize('Renderer process terminated unexpectedly');
      });

      window.webContents.on('console-message',(event,level,message)=>{
        if(probeActive)return;
        if(event&&typeof event==='object'&&typeof event.level==='string'){
          if(event.level==='error'){
            report.consoleErrors.push(String(event.message||'console.error'));
          }
        }else if(level===3||level==='error'){
          report.consoleErrors.push(String(message||'console.error'));
        }
      });

      window.webContents.on('did-fail-load',(_e,errorCode,errorDescription,validatedURL,isMainFrame)=>{
        if(probeActive)return;
        if(errorCode===0||errorCode===-3)return;
        report.didFailLoadErrors.push({errorCode,errorDescription:String(errorDescription||''),url:String(validatedURL||''),isMainFrame:Boolean(isMainFrame)});
      });

      window.webContents.on('did-finish-load',()=>{
        report.didFinishLoad=true;
        const runChecks=async()=>{
          try{
            const spec=smokeProduct&&Object.hasOwn(PRODUCT_SMOKE_SPECS,smokeProduct)?PRODUCT_SMOKE_SPECS[smokeProduct]:{globals:[],selectors:[]};
            const functionalSnippet=buildFunctionalProbeSnippet(smokeProduct);
            const probeCode=`(function(){
              const globals=${JSON.stringify(spec.globals)};
              const selectors=${JSON.stringify(spec.selectors)};
              const missingGlobals=globals.filter(g=>typeof globalThis[g]==='undefined');
              const missingSelectors=selectors.filter(s=>!document.querySelector(s));
              const localScripts=Array.from(document.querySelectorAll('script[src]')).map(el=>el.getAttribute('src')||'').filter(s=>s&&!/^(https?|data|blob):/i.test(s));
              const functionalCheck=${functionalSnippet};
              return {
                readyState:document.readyState,
                domReadyTextLength:(document.body&&document.body.innerText||'').trim().length,
                missingGlobals,
                missingSelectors,
                localScripts,
                functionalCheck
              };
            })()`;
            const domState=await window.webContents.executeJavaScript(probeCode,false);
            report.readyState=domState&&domState.readyState||null;
            report.domReadyTextLength=Number(domState&&domState.domReadyTextLength)||0;
            report.missingGlobals=Array.isArray(domState&&domState.missingGlobals)?domState.missingGlobals:[];
            report.missingSelectors=Array.isArray(domState&&domState.missingSelectors)?domState.missingSelectors:[];
            const localScripts=Array.isArray(domState&&domState.localScripts)?domState.localScripts:[];
            report.missingLocalScripts=localScripts.filter(rel=>!fs.existsSync(path.resolve(appRoot,rel.split(/[?#]/)[0])));
            report.functionalCheck=domState&&domState.functionalCheck&&typeof domState.functionalCheck==='object'?domState.functionalCheck:{ok:false,product:smokeProduct,error:'Missing functionalCheck result'};

            const blockedSamples=['https://example.com/smoke','http://example.com/smoke','ws://example.com/smoke','wss://example.com/smoke','ftp://example.com/smoke','file:///etc/passwd'];
            const handlerChecks={};
            let handlerAllBlocked=true;
            for(const u of blockedSamples){
              const blocked=shouldBlockRequest(u,appRoot);
              handlerChecks[u]=blocked;
              if(!blocked)handlerAllBlocked=false;
            }
            const idxUrl=pathToFileURL(path.join(appRoot,'index.html')).href;
            handlerChecks[idxUrl]=shouldBlockRequest(idxUrl,appRoot);
            if(handlerChecks[idxUrl]!==false)handlerAllBlocked=false;

            // 1. Verify product window renderer (with strict <meta> CSP) cannot fetch external HTTPS URLs.
            probeActive=true;
            let rendererFetchBlocked=false;
            try{
              rendererFetchBlocked=Boolean(await window.webContents.executeJavaScript(`fetch(${JSON.stringify(OFFLINE_PROBE_URL)}).then(()=>false).catch(()=>true)`,false));
            }catch{
              rendererFetchBlocked=true;
            }finally{
              probeActive=false;
            }

            // 2. Verify session.defaultSession.webRequest.onBeforeRequest intercepts external HTTPS even without <meta> CSP
            //    using a dedicated hidden about:blank probe window destroyed immediately in finally.
            let probeWin=null;
            let probeFetchBlocked=false;
            try{
              probeWin=new BrowserWindow({
                width:100,
                height:100,
                show:false,
                webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webviewTag:false,webSecurity:true}
              });
              probeWin.webContents.setWindowOpenHandler(()=>({action:'deny'}));
              probeWin.webContents.on('will-navigate',e=>e.preventDefault());
              probeWin.webContents.on('will-attach-webview',e=>e.preventDefault());
              await probeWin.loadURL('about:blank');
              probeFetchBlocked=Boolean(await probeWin.webContents.executeJavaScript(`fetch(${JSON.stringify(OFFLINE_PROBE_URL)}).then(()=>false).catch(()=>true)`,false));
            }catch{
              probeFetchBlocked=false;
            }finally{
              if(probeWin&&typeof probeWin.destroy==='function')probeWin.destroy();
            }
            const probeInterceptedByWebRequest=smokeBlockedUrls.some(u=>u.startsWith(OFFLINE_PROBE_URL));
            report.offlineBlocking={
              handlerAllBlocked,
              rendererFetchBlocked,
              probeFetchBlocked,
              probeInterceptedByWebRequest,
              allBlocked:handlerAllBlocked&&rendererFetchBlocked&&probeFetchBlocked&&probeInterceptedByWebRequest,
              handlerChecks,
              blockedRequestsObserved:smokeBlockedUrls
            };
            finalize(null);
          }catch(err){
            finalize(err&&err.message?err.message:String(err));
          }
        };
        if(typeof setTimeout==='function'&&smokeSettleMs>0){
          setTimeout(runChecks,smokeSettleMs);
        }else{
          runChecks();
        }
      });
    }

    window.loadFile(path.join(appRoot,'index.html'));
  });
  app.on('window-all-closed',()=>app.quit());
}

if(typeof module==='object'&&module.exports){
  module.exports={
    OFFLINE_PROBE_URL,
    PRODUCT_SMOKE_SPECS,
    buildFunctionalProbeSnippet,
    resolveCanonicalAppRoot,
    isAllowedAppFileUrl,
    isAllowedNavigationUrl,
    shouldBlockRequest
  };
}
