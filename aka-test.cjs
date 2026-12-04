const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http'),{spawn}=require('node:child_process');
require('./aka-core.js');
const a=globalThis.AKA,base=__dirname,qa=path.join(base,'qa');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function put(name,parts){const buf=Buffer.from(await new Blob(a.zipStore(parts)).arrayBuffer());await fs.writeFile(path.join(qa,name),buf);return new File([buf],name)}
const s=(id,name,duration=70000,time=[1,1000])=>({id,name,duration_pts:duration,time_base:time});
const row=(id,source_id,in_pts,out_pts,text)=>({id,source_id,kind:'speech',in_pts,out_pts,text});
const m=(sources,records)=>({schema_version:'0.1.0',title:'QA fixture',sources,records,media:{}});
async function fixture(name,manifest){return put(name,[['manifest.json',JSON.stringify(manifest)]])}
async function browser(){
 const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'};
 const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'); if(u.pathname==='/favicon.ico'){res.statusCode=204;res.end();return}const p=path.join(base,u.pathname==='/'?'home.html':u.pathname.slice(1));if(!Object.hasOwn(types,path.extname(p)))throw Error();res.setHeader('Content-Type',types[path.extname(p)]);res.end(await fs.readFile(p))}catch{res.statusCode=404;res.end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 const profile=path.join(qa,'chrome-'+Date.now());await fs.mkdir(profile);
 const chrome=spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 let ws,seq=0,pending=new Map(),errors=[];
 try{
 let debug;for(let i=0;i<80;i++){try{debug=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];break}catch{await delay(100)}}
 assert(debug,'Chrome remote debugging port');const targets=await (await fetch('http://127.0.0.1:'+debug+'/json/list')).json();ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
 await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
 ws.addEventListener('message',e=>{const x=JSON.parse(e.data);if(x.id&&pending.has(x.id)){const [r,j]=pending.get(x.id);pending.delete(x.id);x.error?j(Error(x.error.message)):r(x.result)}else if(x.method==='Runtime.exceptionThrown'||x.method==='Log.entryAdded'&&x.params.entry.level==='error')errors.push(x.params.exceptionDetails?.text||[x.params.entry.text,x.params.entry.url].join(' '))});
 const c=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,[r,j]);ws.send(JSON.stringify({id,method,params}))});
 const ev=async expression=>{const v=await c('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw Error(v.exceptionDetails.text);return v.result.value};
 const until=async(expr)=>{for(let i=0;i<80;i++){if(await ev(expr))return;await delay(100)}throw Error('Timeout: '+expr)};
 await c('Page.enable');await c('Runtime.enable');await c('Log.enable');
 await c('Page.setDownloadBehavior',{behavior:'allow',downloadPath:qa});
 const url='http://127.0.0.1:'+port+'/';
 await c('Page.navigate',{url:url+'home.html'});await until("document.readyState==='complete'&&document.querySelectorAll('.tile').length===3");
 assert.deepEqual(await ev("Array.from(document.querySelectorAll('.tile'),x=>x.getAttribute('href'))"),['index.html','gnomik.html','aka.html']);
 await c('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});assert(await ev('document.documentElement.scrollWidth <= innerWidth'));
 await c('Page.navigate',{url:url+'aka.html'});await until("document.readyState==='complete'&&!!globalThis.AKA");
 assert(await ev('document.documentElement.scrollWidth <= innerWidth'));
 const root=(await c('DOM.getDocument')).root.nodeId,id=(await c('DOM.querySelector',{nodeId:root,selector:'#files'})).nodeId;
 await c('DOM.setFileInputFiles',{nodeId:id,files:['one.labpack','two.labpack','duplicate.labpack','version.labpack','empty.labpack','bad.labpack'].map(x=>path.join(qa,x))});
 await until("document.querySelector('#status').textContent.startsWith('Добавлено:')");
 assert.equal(await ev("document.querySelectorAll('#list .item').length"),3);
 assert((await ev("document.querySelector('#status').textContent")).includes('дубли: 1'));
 assert((await ev("document.querySelector('#status').textContent")).includes('без речи: 1'));
 assert((await ev("document.querySelector('#errors').textContent")).includes('bad.labpack'));
 await ev("document.querySelector('#export').click()");await until("document.querySelector('#status').textContent.startsWith('Готово')");
 for(let i=0;i<100;i++){try{const st=await fs.stat(path.join(qa,'АКА_Расшифровки.docx'));if(st.size>1000)break}catch{}await delay(100)}
 assert((await fs.stat(path.join(qa,'АКА_Расшифровки.docx'))).size>1000);
 await ev("document.querySelector('input[value=many]').click();document.querySelector('#export').click()");
 await until("document.querySelector('#status').textContent.startsWith('Готово')");
 for(let i=0;i<100;i++){try{const st=await fs.stat(path.join(qa,'АКА_Расшифровки.zip'));if(st.size>1000)break}catch{}await delay(100)}
 assert((await fs.stat(path.join(qa,'АКА_Расшифровки.zip'))).size>1000);
 await ev("document.querySelector('#clear').click()");assert(await ev("document.querySelector('#export').disabled"));
 await c('Page.navigate',{url:url+'gnomik.html'});await until("document.readyState==='complete'&&document.querySelector('h1')?.textContent==='ГНОМИК.'");
 assert(await ev("!!document.querySelector('a[href=\"gnomik-demo.html\"]')"));
 await c('Page.navigate',{url:url+'gnomik-demo.html'});await until("document.readyState==='complete'&&document.title.includes('ГНОМИК')");
 await c('Page.navigate',{url:url+'index.html'});await until("document.readyState==='complete'&&!!document.querySelector('header a[href=\"home.html\"]')");
 assert(await ev("document.querySelector('header a[href=\"home.html\"]').getBoundingClientRect().width>0"));
 await c('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
 assert(await ev("document.querySelector('header a[href=\"home.html\"]').getBoundingClientRect().width>0"));
 await ev("document.querySelector('header a[href=\"home.html\"]').click()");await until("document.readyState==='complete'&&document.querySelectorAll('.tile').length===3");
 assert.deepEqual(errors,[]);
 console.log('PASS Chrome UI: HOME 3 cards, mobile widths, batch file selection, dedup, empty/corrupt, both actual downloads, clear, Gnomik link, no JS/CSP errors');
 }finally{ws?.close();chrome.kill();server.close()}
}
(async()=>{await fs.mkdir(qa,{recursive:true});for(const n of ['АКА_Расшифровки.docx','АКА_Расшифровки.zip'])await fs.rm(path.join(qa,n),{force:true});
const one=m([s('a','1000001_Тест. Серия 2.mp4')],[row('r1','a',1234,3456,'Тест & <слово>\nНовая строка'),row('r2','a',9000,12000,'Дальше')]);
const two=m([s('b','1000002_Тест. Серия 10.mp4',2500,[1,25])],[row('r3','b',25,50,'Другой тайтл')]);
const oneF=await fixture('one.labpack',one),twoF=await fixture('two.labpack',two);
const dupF=await fixture('duplicate.labpack',{...one,title:'Аудио версия',sources:[{...one.sources[0],name:'1000001_Тест. Серия 2_LAB.wav'}]});
const versionF=await fixture('version.labpack',{...one,records:[row('r1','a',1234,3456,'Изменённая версия')]});
const emptyF=await fixture('empty.labpack',m([s('z','1000003_Пусто.mp4')],[]));
const colF=await fixture('collection.labpack',m([...one.sources,...two.sources],[...one.records,...two.records]));
const bad=Buffer.from(await oneF.arrayBuffer());bad[80]^=1;await fs.writeFile(path.join(qa,'bad.labpack'),bad);
const A=(await a.readTitles(oneF)).titles[0],B=(await a.readTitles(twoF)).titles[0],D=(await a.readTitles(dupF)).titles[0],V=(await a.readTitles(versionF)).titles[0];
assert.equal(A.signature,D.signature);assert.notEqual(A.signature,V.signature);assert.equal(A.speech[0].in,'00:00:01.234');assert.equal(A.speech[1].in,'00:00:09.000');assert.equal(B.speech[0].in,'00:00:01.000');assert.equal((await a.readTitles(emptyF)).empty,1);assert.equal((await a.readTitles(colF)).titles.length,2);
await assert.rejects(a.readTitles(new File([bad],'bad.labpack')));
assert.deepEqual(a.orderedTitles([B,A]).map(t=>t.id),['1000001','1000002']);
assert(a.orderedTitles([A,V]).every(t=>t.label.includes('версия')));
await fs.writeFile(path.join(qa,'core_combined.docx'),Buffer.from(await a.docBlob(a.orderedTitles([A,B,V])).arrayBuffer()));
await fs.writeFile(path.join(qa,'core_separate.zip'),Buffer.from(await (await a.separateBlob(a.orderedTitles([A,B,V]))).arrayBuffer()));
console.log('PASS core: timestamps, gap, rational timebase, duplicate across source naming, conflict versions, multi-source, empty, corrupt CRC, natural sort, both exports');
await browser();})().catch(e=>{console.error(e);process.exitCode=1});
