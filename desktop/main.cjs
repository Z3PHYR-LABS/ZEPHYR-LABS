const {app,BrowserWindow,session}=require('electron');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
app.whenReady().then(()=>{
  const ses=session.defaultSession;
  ses.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));
  ses.setPermissionCheckHandler(()=>false);
  const bundleRootUrl=pathToFileURL(__dirname).href;
  const bundlePrefixUrl=bundleRootUrl.endsWith('/')?bundleRootUrl:bundleRootUrl+'/';
  ses.webRequest.onBeforeRequest((details,callback)=>{
    const raw=details&&typeof details.url==='string'?details.url:'';
    if(raw.startsWith('file://')){
      try{
        const normalized=new URL(raw).href;
        return callback({cancel:!(normalized===bundleRootUrl||normalized.startsWith(bundlePrefixUrl))});
      }catch{
        return callback({cancel:true});
      }
    }
    if(raw.startsWith('blob:file:///')||raw.startsWith('blob:null/')){
      return callback({cancel:false});
    }
    return callback({cancel:true});
  });
  const window=new BrowserWindow({width:1360,height:860,minWidth:650,minHeight:480,backgroundColor:'#15171b',autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webviewTag:false,webSecurity:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  const allowed=new Set(['index.html','spatial.html'].map(name=>pathToFileURL(path.join(__dirname,name)).href));
  window.webContents.on('will-navigate',(e,url)=>{if(!allowed.has(url))e.preventDefault()});
  window.webContents.on('will-attach-webview',e=>e.preventDefault());
  window.loadFile(path.join(__dirname,'index.html'));
});
app.on('window-all-closed',()=>app.quit());
