// HOME-PC only; Node24 built-in CDP/WebSocket, installed Edge, no server or npm.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const [html,out]=process.argv.slice(2);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
async function main(){
 assert(process.platform==='win32','HOME-PC Windows only');
 const edge=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].flatMap(root=>['Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe'].map(p=>path.join(root,p))).find(p=>fs.existsSync(p));
 assert(edge,'No installed Chromium browser');
 const profile=path.join(path.dirname(out),'edge-qa-'+Date.now());fs.mkdirSync(profile);
 const child=spawn(edge,['--headless=new','--no-first-run','--disable-background-networking',
   '--autoplay-policy=no-user-gesture-required','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 let ws;const requests=[],errors=[];
 try{
  const active=path.join(profile,'DevToolsActivePort');
  for(let i=0;i<150&&!fs.existsSync(active);i++)await wait(100);
  assert(fs.existsSync(active),'Edge debugging startup failed');
  const port=fs.readFileSync(active,'utf8').split(/\r?\n/)[0];
  const pages=await fetch('http://127.0.0.1:'+port+'/json/list').then(x=>x.json());
  ws=new WebSocket(pages.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
  let next=1;const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result)}
   else if(m.method==='Network.requestWillBeSent'&&/^(https?|wss?):/.test(m.params.request.url))requests.push(m.params.request.url);
   else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text)};
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=next++;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
  const js=async(expression,awaitPromise=false)=>{const v=await cdp('Runtime.evaluate',{expression,returnByValue:true,userGesture:true,awaitPromise});if(v.exceptionDetails)throw Error(JSON.stringify(v.exceptionDetails));return v.result.value};
  const until=async expression=>{for(let i=0;i<150;i++){if(await js(expression))return;await wait(100)}throw Error('Timed out: '+expression)};
  await cdp('Network.enable');await cdp('Runtime.enable');await cdp('DOM.enable');
  await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  const visible=id=>`(()=>{const e=document.getElementById('${id}');if(!e)return false;const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight&&e.checkVisibility()})()`;
  const click=async id=>{assert(await js(visible(id)),'Unreachable '+id);const pos=await js(`(()=>{const b=document.getElementById('${id}').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...pos,button:'left',clickCount:1});await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...pos,button:'left',clickCount:1})};
  const escape=async()=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})};
  const tests=[];
  for(const width of (process.argv.includes('--mobile')?[480]:[1366])){
   await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
   await js('window.__paneTestOld=true');
   await cdp('Page.navigate',{url:pathToFileURL(html).href});
   await until("document.readyState==='complete' && !window.__paneTestOld && typeof sbToggle==='function'");
   await cdp('Page.bringToFront');await js('sbProjectsReady',true);await until('sbOpen');await until(visible('sbSearchFull'));
   const content=await js('JSON.stringify({...sbModel.state,view:undefined})');
   await click('sbSearchFull');
   const reachable=await js(visible('sbSearchHalf'));
   if(process.argv.includes('--before')){assert(!reachable,'Expected original missing controls');tests.push({width,original_controls_disappeared:true});break}
   assert(reachable,'Search fullscreen hides return controls');
   await click('sbSearchHalf');await wait(250);await until("sbOpen&&sbModel.state.view.mode==='split'&&sbModel.state.view.width===50");
   await click('sbSearchFull');await escape();await until("sbOpen&&sbModel.state.view.mode==='split'");
   await click('sbBoardFull');await until("sbModel.state.view.mode==='focus'");
   await wait(250);const native=await js("document.fullscreenElement===document.getElementById('sbRoot')");
   for(const id of ['sbSearchHalf','sbSearchFull','sbBoardHalf','sbBoardFull'])assert(await js(visible(id)),'Canvas fullscreen clips '+id+' at '+width);
   await click('sbSearchHalf');await wait(250);await until("!document.fullscreenElement&&sbOpen&&sbModel.state.view.mode==='split'");
   assert(content===await js('JSON.stringify({...sbModel.state,view:undefined})'),'Pane navigation changed project content');
   tests.push({width,search_full_return:true,escape_return:true,canvas_full_return:true,native_fullscreen:native,project_content_preserved:true});
  }
  assert(!requests.length&&!errors.length,'Network requests or JS errors: '+JSON.stringify(errors));
  const result={status:'PASS',tests,http_ws_requests:requests,js_errors:errors};
  fs.writeFileSync(out,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
  await cdp('Browser.close').catch(()=>{});
 }finally{if(ws)ws.close();child.kill();}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1});
