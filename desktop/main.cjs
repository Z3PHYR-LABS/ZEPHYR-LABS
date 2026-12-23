const {app,BrowserWindow,session}=require('electron');
const path=require('node:path');
app.whenReady().then(()=>{
  const ses=session.defaultSession;
  ses.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));
  ses.setPermissionCheckHandler(()=>false);
  ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_details,callback)=>callback({cancel:true}));
  const window=new BrowserWindow({width:1360,height:860,minWidth:650,minHeight:480,backgroundColor:'#15171b',autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webviewTag:false,webSecurity:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',e=>e.preventDefault());
  window.webContents.on('will-attach-webview',e=>e.preventDefault());
  window.loadFile(path.join(__dirname,'index.html'));
});
app.on('window-all-closed',()=>app.quit());
