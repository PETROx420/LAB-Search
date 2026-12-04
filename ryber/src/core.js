export const DEFAULT_FPS = 25;
export const DEFAULT_WPM = 150;
export const VOICE_PAD_SECONDS = 2;

export function parseClock(value, fps = DEFAULT_FPS) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[:;](\d{2})$/);
  if (!match) return 0;
  const [, hh, mm, ss, ff] = match;
  return (((+hh * 60 + +mm) * 60 + +ss) * fps) + +ff;
}
export function formatClock(frames, fps = DEFAULT_FPS) {
  const f = Math.max(0, Math.round(frames)); const totalSeconds = Math.floor(f / fps); const ff = f % fps;
  const hh = Math.floor(totalSeconds / 3600), mm = Math.floor((totalSeconds % 3600) / 60), ss = totalSeconds % 60;
  return [hh, mm, ss].map(v => String(v).padStart(2, '0')).join(':') + ':' + String(ff).padStart(2, '0');
}
export function estimateVoiceFrames(text, fps = DEFAULT_FPS, wordsPerMinute = DEFAULT_WPM, paddingSeconds = VOICE_PAD_SECONDS) {
  const words = String(text ?? '').trim().split(/\s+/u).filter(Boolean).length;
  if (!words) return 0;
  return Math.ceil((words / wordsPerMinute * 60 + paddingSeconds) * fps);
}
function parseDuration(text) {
  const m = String(text).match(/(?:длит(?:ельность)?\s*[:=]?\s*)?(\d+(?:[.,]\d+)?)\s*(сек|с|sec|seconds?)\b/i);
  return m ? Number(m[1].replace(',', '.')) : null;
}
function parseRange(text) {
  const m=String(text??'').match(/(?:in\s*[:=]?\s*)?(\d{1,2}:\d{2}:\d{2}[:;]\d{2})\s*(?:-|–|—|\.\.)\s*(?:out\s*[:=]?\s*)?(\d{1,2}:\d{2}:\d{2}[:;]\d{2})/i);
  return m ? {inTc:m[1],outTc:m[2]} : null;
}
function parseAbsearchRow(line, sourceLine) {
  const m=String(line).match(/^\((\d+)\s*,\s*([^)]*)\)\s+(\d{1,2}:\d{2}:\d{2}(?::\d{2})?)\s*[-–—]\s*(.*)$/);
  if(!m)return null;
  const [,id,sourceLabel,time,text]=m;
  const tc=time.split(':').length===3?`${time}:00`:time;
  const quote=text.replace(/^\s*[^:]{1,48}:\s*/,'').trim();
  return {type:'sync',id:id.trim(),sourceLabel:sourceLabel.trim(),text:quote,sourceTimecode:tc,sourceLine};
}
export function parseScript(script) {
  const lines = String(script ?? '').split(/\r?\n/); const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(); if (!line) continue;
    let m;
    const absearch=parseAbsearchRow(line,i+1);
    if(absearch){
      while(i+1<lines.length){
        const continuation=lines[i+1].trim();
        if(!continuation||parseAbsearchRow(continuation,i+2)||/^(?:СИНХРОН|СИНХ|SYNC|ДИКТОР|ЗК|VO|ГРАФИКА|ГРАФ|GFX|ЗАМЕТКА|ПРИМЕЧАНИЕ|NOTE)\b/i.test(continuation))break;
        absearch.text+=(absearch.text?' ':'')+continuation;i++;
      }
      blocks.push(absearch);continue;
    }
    if ((m = line.match(/^(?:СИНХРОН|СИНХ|SYNC)\s*\[?([^\]—:]+)\]?\s*(?:—|:)?\s*(.*)$/i))) {
      const id = m[1].trim(); const quote = m[2].trim() || (lines[++i] ?? '').trim();
      const range=parseRange(quote); const clean=quote.replace(/\s+(?:in\s*[:=]?\s*)?\d{1,2}:\d{2}:\d{2}[:;]\d{2}\s*(?:-|–|—|\.\.)\s*(?:out\s*[:=]?\s*)?\d{1,2}:\d{2}:\d{2}[:;]\d{2}\s*$/i,'').trim();
      blocks.push({type:'sync',id,text:clean,range,sourceLine:i+1}); continue;
    }
    if ((m = line.match(/^(?:ДИКТОР|ЗК|VO)\s*(?:\((.*?)\))?\s*[:—-]?\s*(.*)$/i))) {
      const label = m[1] ?? ''; const text = m[2].trim() || (lines[++i] ?? '').trim();
      const explicit = parseDuration(label) ?? parseDuration(line);
      blocks.push({type:'voice',text,durationSeconds:explicit,sourceLine:i+1}); continue;
    }
    if ((m = line.match(/^(?:ГРАФИКА|ГРАФ|GFX)\s*(?:\((.*?)\))?\s*[:—-]?\s*(.*)$/i))) {
      const label=m[1]??''; blocks.push({type:'graphic',text:m[2].trim(),durationSeconds:parseDuration(label)??parseDuration(line),sourceLine:i+1}); continue;
    }
    if ((m = line.match(/^(?:ЗАМЕТКА|ПРИМЕЧАНИЕ|NOTE)\s*[:—-]?\s*(.*)$/i))) { blocks.push({type:'note',text:m[1],sourceLine:i+1}); continue; }
    if ((m = line.match(/^\[([A-ZА-ЯЁ]+)(?::([^\]]+))?\]\s*(.*)$/i))) {
      const typeMap={СИНХРОН:'sync',СИНХ:'sync',ДИКТОР:'voice',ЗК:'voice',ГРАФИКА:'graphic',ЗАМЕТКА:'note'};
      const type=typeMap[m[1].toUpperCase()]; if(type){blocks.push({type,id:type==='sync'?(m[2]??'').trim():undefined,text:m[3].trim(),durationSeconds:parseDuration(m[2]??'')??parseDuration(m[3]),sourceLine:i+1});continue;}
    }
    // Plain copy in an editing script is normally voiceover. Join consecutive
    // unlabelled lines in one paragraph; explicit blocks remain separate.
    let copy=line;
    while(i+1<lines.length){
      const next=lines[i+1].trim();
      if(!next||parseAbsearchRow(next,i+2)||/^(?:СИНХРОН|СИНХ|SYNC|ДИКТОР|ЗК|VO|ГРАФИКА|ГРАФ|GFX|ЗАМЕТКА|ПРИМЕЧАНИЕ|NOTE)\b/i.test(next)||/^\[[A-ZА-ЯЁ]+(?::[^\]]+)?\]/i.test(next))break;
      copy+=' '+next;i++;
    }
    blocks.push({type:'voice',text:copy,durationSeconds:parseDuration(copy),sourceLine:i+1});
  }
  return blocks;
}
export function inferAbsearchSourceId(filename, blocks) {
  const tokens=value=>String(value??'').toLocaleLowerCase('ru').match(/[\p{L}\p{N}]+/gu)||[];
  const fileTokens=new Set(tokens(String(filename).replace(/\.[^.]+$/,'')));
  const matches=new Set();
  for(const block of blocks){
    if(block.type!=='sync'||!block.sourceLabel)continue;
    const labelTokens=tokens(block.sourceLabel);
    if(!labelTokens.length||labelTokens.some(token=>token.length<4))continue;
    if(labelTokens.every(token=>fileTokens.has(token)))matches.add(String(block.id));
  }
  return matches.size===1?[...matches][0]:'';
}
export function joinMediaPath(folderOrPath, filename) {
  const entered=String(folderOrPath??'').trim();
  const file=String(filename??'').trim().replace(/^[\\/]+/,'');
  if(!entered||!file)return '';
  const normalized=entered.replaceAll('\\','/').replace(/\/+$/,'');
  const enteredName=normalized.slice(normalized.lastIndexOf('/')+1);
  // A full path to this exact filename is already complete.
  if(enteredName.toLocaleLowerCase('ru')===file.toLocaleLowerCase('ru'))return normalized.replaceAll('/',entered.includes('\\')?'\\':'/');
  const separator=entered.includes('\\')?'\\':'/';
  const base=entered.replace(/[\\/]+$/,'');
  if(!base&&entered.startsWith('/'))return '/'+file.replace(/[\\/]+/g,separator);
  return base+separator+file.replace(/[\\/]+/g,separator);
}
export function normalizeMedia(rows) {
  return rows.map((r,i)=>({id:String(r.id??'').trim(),name:String(r.name??'').trim(),path:String(r.path??'').trim(),fps:Number(r.fps)||0,startTc:String(r.startTc??'').trim(),_index:i}));
}
export function compileTimeline(blocks, mediaRows, options={}) {
  const fps=Number(options.fps)||DEFAULT_FPS, wpm=Number(options.wordsPerMinute)||DEFAULT_WPM;
  const media=normalizeMedia(mediaRows), issues=[], timeline=[]; let cursor=0;
  for(const [index,b] of blocks.entries()) {
    if(b.type==='note') { timeline.push({...b,index,startFrame:null,durationFrames:0}); continue; }
    if(b.type==='sync') {
      const matches=media.filter(m=>m.id===String(b.id??'').trim());
      if(matches.length!==1){issues.push({index,severity:'error',message:matches.length?'ID «'+b.id+'» повторяется в справочнике':'Нет исходника с ID «'+(b.id||'не указан')+'»'});timeline.push({...b,index,startFrame:cursor,durationFrames:0,missing:true});continue;}
      const m=matches[0]; const missing=[]; if(!m.name)missing.push('имя файла');if(!m.path)missing.push('полный путь');if(!m.fps)missing.push('FPS');if(!m.startTc)missing.push('стартовый таймкод');
      if(missing.length)issues.push({index,severity:'error',message:`${m.id}: заполнить ${missing.join(', ')}`});
      const baseFrame=parseClock(m.startTc,m.fps);
      const inFrame=b.sourceTimecode?baseFrame+parseClock(b.sourceTimecode,m.fps):b.range?parseClock(b.range.inTc,m.fps):baseFrame;
      let durationFrames=b.range?Math.round((parseClock(b.range.outTc,m.fps)-inFrame)*fps/m.fps):0;
      if(durationFrames<=0&&b.sourceTimecode)durationFrames=estimateVoiceFrames(b.text,fps,wpm);
      if(durationFrames<=0&&b.durationSeconds)durationFrames=Math.round(b.durationSeconds*fps);
      if(durationFrames<=0)durationFrames=estimateVoiceFrames(b.text,fps,wpm);
      if(durationFrames<=0){issues.push({index,severity:'error',message:`${m.id}: укажи текст реплики или длительность/IN–OUT`});durationFrames=1;}
      timeline.push({...b,index,startFrame:cursor,durationFrames,media:m,sourceInFrame:inFrame});cursor+=durationFrames;continue;
    }
    const durationFrames=b.type==='voice'?estimateVoiceFrames(b.text,fps,wpm):Math.ceil(((b.durationSeconds||Number(options.defaultGraphicSeconds)||3)*fps));
    timeline.push({...b,index,startFrame:cursor,durationFrames,media:null}); cursor+=durationFrames;
  }
  const dupes=new Set(); for(const m of media){if(m.id&&dupes.has(m.id))issues.push({index:-1,severity:'error',message:`ID «${m.id}» дублируется`});dupes.add(m.id);}
  for(const m of media){if(m.id&&!blocks.some(b=>b.type==='sync'&&String(b.id).trim()===m.id))issues.push({index:-1,severity:'warning',message:`Исходник ${m.id} не используется в сценарии`});}
  return {fps,items:timeline,issues,totalFrames:cursor,durationSeconds:cursor/fps};
}
function esc(v){return String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');}
function rateXml(fps){const ntsc=[23.976,29.97,59.94].some(v=>Math.abs(v-fps)<.01);const tb=ntsc?Math.round(fps*1000/1001):Math.round(fps);return `<rate><timebase>${tb}</timebase><ntsc>${ntsc?'TRUE':'FALSE'}</ntsc></rate>`;}
function pathToUrl(path){const raw=String(path);if(/^\\\\/.test(raw)){const parts=raw.slice(2).split('\\');const server=parts.shift();return 'file://'+server+'/'+parts.map(encodeURIComponent).join('/');}const p=raw.replaceAll('\\','/');if(/^\/\//.test(p)){const parts=p.slice(2).split('/');const server=parts.shift();return 'file://'+server+'/'+parts.map(encodeURIComponent).join('/');}const drive=p.match(/^([A-Za-z]:)\/(.*)$/);if(drive)return 'file://localhost/'+drive[1]+'/'+drive[2].split('/').map(encodeURIComponent).join('/');return p.startsWith('/')?'file://localhost'+p.split('/').map(encodeURIComponent).join('/'):p;}
function tcString(frame,fps){const sec=Math.floor(frame/fps),f=frame%fps;return [Math.floor(sec/3600),Math.floor(sec%3600/60),sec%60].map(x=>String(x).padStart(2,'0')).join(':')+':'+String(f).padStart(2,'0');}
export function buildXmeml(compiled,title='РЫБЕР — рыба') {
  if(compiled.issues.some(i=>i.severity==='error'))throw new Error('Нельзя собрать XML: исправьте ошибки в справочнике.');
  const fps=compiled.fps; let nextFile=1, nextClip=1; const files=new Map();
  const fileFor=(m)=>{let key=m.path+'\n'+m.name;if(files.has(key))return files.get(key);const id='file-'+nextFile++;files.set(key,id);return id;};
  let video='',audio=''; let record=0;
  for(const item of compiled.items){if(item.type==='note')continue;const start=record, end=start+item.durationFrames; let v,a='';
    if(item.type==='sync'){
      const f=fileFor(item.media), clip=nextClip++, srcIn=iteu��5����k�w��Bь рыбу.</h1><p>Сценарий задаёт порядок. Справочник — факты об исходниках. Никакой магии с путями.</p></div><label class="titleinput">НАЗВАНИЕ ПОСЛЕДОВАТЕЛЬНОСТИ<input id="title" value="${S(N)}"></label></div>
 <section class="workspace"><div class="editor panel"><div class="panelhead"><div><span class="step">01</span><h2>Сценарий</h2></div><div class="actions"><button class="tiny" id="loadDemo">ДЕМО</button><label class="tiny filebutton">ИМПОРТ<input type="file" id="scriptFile" accept=".txt,.docx"></label></div></div><div class="tabs"><button data-tab="script" class="${q==="script"?"on":""}">Текст сценария</button><button data-tab="guide" class="${q==="guide"?"on":""}">Формат разметки</button></div>${q==="script"?`<textarea id="script" spellcheck="false" placeholder="СИНХРОН S01 — реплика героя
ДИКТОР: текст диктора
ГРАФИКА (4 сек): надпись
ЗАМЕТКА: для редактора">${S(F)}</textarea>`:`<div class="guide"><p><b>СИНХРОН ID — текст реплики</b><br>Здесь ID связывает фрагмент со строкой справочника. Каждый синхрон встанет на таймлайн в порядке сценария. Для точного фрагмента укажи в конце текста IN–OUT, например 00:00:10:00–00:00:14:00.</p><p><b>ДИКТОР: текст</b><br>Создаёт пустой клип с именем «ДИКТОР» (это имя клипа, не маркер и не графический титр). Длительность: объём текста при заданной скорости + 2 секунды запаса. Обычные непомеченные текстовые абзацы тоже считаются диктором.</p><p><b>ГРАФИКА (5 сек): название</b><br>Пустой клип с именем «ГРАФИКА» заданной длительности.</p><p><b>ЗАМЕТКА: текст</b><br>Останется в предпросмотре и не попадёт в XML.</p><label class="rate">СКОРОСТЬ ДИКТОРА <input type="number" min="60" max="300" id="wpm" value="${I}"> слов/мин <span>+ 2 сек запас</span></label></div>`}<div class="panelfoot"><span>${r.length} блоков <b>·</b> ${s.items.filter(t=>t.type==="sync").length} синхрона <b>·</b> ${s.items.filter(t=>t.type==="voice").length} дикторских блоков</span><span>Автосохранение включено</span></div></div>
 <div class="sources panel"><div class="panelhead"><div><span class="step">02</span><h2>Исходники</h2></div><div class="actions"><button class="tiny" id="addRow">+ ДОБАВИТЬ</button><button class="tiny" id="importMedia">ИМПОРТ</button><button class="tiny" id="importCatalog">JSON/CSV</button><button class="tiny" id="exportMedia">ЭКСПОРТ</button><button class="tiny" id="applyPaths">СОБРАТЬ ПУТИ</button><input type="file" id="sourceFiles" accept="video/*,.mov,.mxf,.avi,.mpg,.mpeg,.m4v,.wmv" multiple hidden><input type="file" id="mediaFile" accept=".json,.csv" hidden></div></div><div class="tablewrap"><table><thead><tr><th>ID</th><th>ИМЯ ФАЙЛА · РАСШИРЕНИЕ</th><th>ПОЛНЫЙ ПУТЬ ИЛИ ПАПКА ЭТОГО ФАЙЛА</th><th>FPS</th><th>СТАРТ TC</th><th></th></tr></thead><tbody>${g.map((t,e)=>`<tr><td><input data-i="${e}" data-k="id" value="${S(t.id)}" placeholder="обязат. ID"></td><td><input data-i="${e}" data-k="name" value="${S(t.name)}" placeholder="точное имя.mov"></td><td><input data-i="${e}" data-k="path" value="${S(t.path)}" placeholder="\\\\server\\папка\\файл или папка"></td><td><input class="fps" data-i="${e}" data-k="fps" type="number" value="${t.fps||""}" placeholder="25"></td><td><input class="tc" data-i="${e}" data-k="startTc" value="${S(t.startTc)}" placeholder="00:00:00:00"></td><td><button class="remove" data-remove="${e}" title="Удалить">×</button></td></tr>`).join("")}</tbody></table></div><div class="droparea" id="sourceDrop"><strong>ПЕРЕТАЩИ СЮДА ФАЙЛЫ ИСХОДНИКОВ</strong><span>Имя и однозначный ID заполняются автоматически. Для каждого файла укажи его папку или полный путь в своей строке.</span><span class="dropstatus">${S(V||"После заполнения отдельных путей нажми «СОБРАТЬ ПУТИ».")}</span></div><div class="panelfoot"><span><b>${g.length}</b> источника</span><span>Строка пути не проверяет доступность файла</span></div></div></section>
 <section class="timeline panel"><div class="panelhead"><div><span class="step">03</span><h2>Рыба</h2><span class="duration">${_(s.totalFrames,s.fps)} <em>· ${s.durationSeconds.toFixed(1)} сек</em></span></div><div class="legend"><span><i class="video"></i>СИНХРОН</span><span><i class="voice"></i>ДИКТОР</span><span><i class="gfx"></i>ГРАФИКА</span></div></div><div class="timelineScroll"><div class="tracklabels"><span>V1</span><span>A1</span></div><div class="trackarea"><div class="ruler">${Array.from({length:Math.max(1,Math.ceil(s.durationSeconds/5)+1)},(t,e)=>`<span style="left:${s.durationSeconds?Math.min(100,e*5/s.durationSeconds*100):0}%">${e*5}s</span>`).join("")}</div><div class="track videoTrack">${s.items.filter(t=>t.type!=="note").map(t=>oe(t,s)).join("")}</div><div class="track audioTrack">${s.items.filter(t=>t.type==="sync").map(t=>{var e;return`<div class="audioclip" style="left:${A(t.startFrame,s)}%;width:${A(t.durationFrames,s)}%"><span>♫ ${S(((e=t.media)==null?void 0:e.name)||t.id)}</span></div>`}).join("")}</div></div></div><div class="timelineMeta"><span>СИНХРОНЫ <b>В ПОРЯДКЕ СЦЕНАРИЯ</b></span><span>ПРОВЕРКА ФАЙЛА <b>НЕ ВЫПОЛНЯЕТСЯ БРАУЗЕРОМ</b></span></div></section>
 <section class="bottom"><div class="validation panel"><div class="panelhead"><div><span class="step">04</span><h2>Проверка перед сборкой</h2></div><span class="badge ${s.issues.some(t=>t.severity==="error")?"bad":s.issues.length?"warn":"good"}">${s.issues.some(t=>t.severity==="error")?"ЕСТЬ ОШИБКИ":s.issues.length?"НУЖНО ПРОВЕРИТЬ":"ГОТОВО"}</span></div><div class="issues">${s.issues.length?s.issues.map(t=>`<div class="issue ${t.severity}"><span>${t.severity==="error"?"!":"·"}</span>${S(t.message)}</div>`).join(""):'<div class="ok">Все ID сопоставлены. Данные для XML заполнены.</div>'}</div></div><div class="buildbox"><button id="build" class="build" ${s.issues.some(t=>t.severity==="error")?"disabled":""}><span>СОБРАТЬ XML</span><b>↗</b></button><p>Final Cut Pro XML · xmeml<br>Импорт: File → Import в Premiere Pro</p></div></section>
 <footer><span>РЫБЕР / R001</span><span>Файлы остаются в этом браузере · никакой облачной обработки</span><button id="clearData">ОЧИСТИТЬ ЛОКАЛЬНЫЕ ДАННЫЕ</button></footer></main><dialog id="modal"><div class="modalbox"><button class="close" id="closeModal">×</button><span class="eyebrow">СТЕНД · ОГРАНИЧЕНИЯ</span><h2>Что делает РЫБЕР</h2><p>Собирает FCP XML в браузере. Указанные локальные и сетевые пути записываются как ссылки — браузер не может подтвердить, что файл существует или доступен.</p><p>Синхроны получают исходное видео и звук с указанного source TC. Диктор получает пустой видеоклип рассчитанной длительности: скорость чтения + 2 секунды. Это обычный filler на V1 без надписи.</p><p>Реальный импорт в Premiere требует проверки на целевой версии программы. На этом стенде Premiere не подключён.</p></div></dialog>`,ce()}function A(r,s){return s.totalFrames?r/s.totalFrames*100:0}function oe(r,s){var o,l,c;const t=A(r.durationFrames,s),e=r.type;let a=e==="sync"?`${r.id} · ${((o=r.media)==null?void 0:o.name)||"НЕТ ИСХОДНИКА"}`:e==="voice"?"ДИКТОР":"ГРАФИКА",n=e==="voice"?`${(r.durationFrames/s.fps).toFixed(1)} с · текст + 2 с`:e==="sync"?`${_(r.sourceInFrame||0,((l=r.media)==null?void 0:l.fps)||s.fps)} → ${_((r.sourceInFrame||0)+r.durationFrames,((c=r.media)==null?void 0:c.fps)||s.fps)}`:`${(r.durationFrames/s.fps).toFixed(1)} сек`;return`<div class="clip ${e} ${r.missing?"missing":""}" style="left:${A(r.startFrame,s)}%;width:${t}%" title="${S(a)}"><span class="cliptype">${e==="sync"?"● СИНХРОН":e==="voice"?"ДИКТОР":"ГРАФИКА"}</span><strong>${S(a)}</strong><small>${n}</small></div>`}function S(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function $(){localStorage.setItem("ryber.media",JSON.stringify(g)),localStorage.setItem("ryber.script",F),localStorage.setItem("ryber.wpm",String(I)),localStorage.setItem("ryber.title",N)}function ce(){var s,t;(s=document.querySelector("#script"))==null||s.addEventListener("input",e=>{F=e.target.value,$(),b();const a=document.querySelector("#script");a.focus(),a.setSelectionRange(F.length,F.length)}),document.querySelector("#title").addEventListener("input",e=>{N=e.target.value,$()}),document.querySelectorAll("[data-tab]").forEach(e=>e.onclick=()=>{q=e.dataset.tab,b()}),(t=document.querySelector("#wpm"))==null||t.addEventListener("input",e=>{I=Math.max(60,Math.min(300,Number(e.target.value)||D)),$(),b()}),document.querySelector("#loadDemo").onclick=()=>{F=G,g=structuredClone(J),$(),b()},document.querySelector("#addRow").onclick=()=>{g.push({id:"",name:"",path:"",fps:0,startTc:""}),$(),b()},document.querySelectorAll("[data-i]").forEach(e=>e.addEventListener("change",a=>{const n=Number(a.target.dataset.i),o=a.target.dataset.k;g[n][o]=o==="fps"?Number(a.target.value):a.target.value,$(),b()})),document.querySelectorAll("[data-remove]").forEach(e=>e.onclick=()=>{g.splice(Number(e.dataset.remove),1),$(),b()}),document.querySelector("#exportMedia").onclick=()=>{W("ryber-sources.json",JSON.stringify(g,null,2),"application/json")},document.querySelector("#applyPaths").onclick=()=>{let e=0;for(const a of g)String(a.path||"").trim()&&String(a.name||"").trim()&&(a.path=ae(a.path,a.name),e++);V=e?`Пути собраны/сверены отдельно для ${e} строк.`:"Укажи папку или полный путь в строке каждого исходника.",$(),b()},document.querySelector("#importMedia").onclick=()=>document.querySelector("#sourceFiles").click(),document.querySelector("#importCatalog").onclick=()=>document.querySelector("#mediaFile").click(),document.querySelector("#sourceFiles").onchange=e=>{B(e.target.files),e.target.value=""};const r=document.querySelector(".sources");for(const e of["dragenter","dragover"])r.addEventListener(e,a=>{[...a.dataTransfer.types].includes("Files")&&(a.preventDefault(),r.classList.add("dragging"))});for(const e of["dragleave","dragend"])r.addEventListener(e,()=>r.classList.remove("dragging"));r.addEventListener("drop",e=>{[...e.dataTransfer.types].includes("Files")&&(e.preventDefault(),r.classList.remove("dragging"),B(e.dataTransfer.files))}),document.querySelector("#mediaFile").onchange=async e=>{const a=e.target.files[0];if(a)try{const n=await a.text();if(g=a.name.toLowerCase().endsWith(".csv")?re(n):JSON.parse(n),!Array.isArray(g))throw new Error("Ожидался список исходников");g=g.map(o=>({id:o.id??"",name:o.name??o.filename??"",path:o.path??"",fps:Number(o.fps)||0,startTc:o.startTc??o.start_tc??o.timecode??""})),$(),b()}catch(n){alert("Не удалось прочитать справочник: "+n.message)}},document.querySelector("#scriptFile").onchange=async e=>{const a=e.target.files[0];if(a)try{let n;a.name.toLowerCase().endsWith(".docx")?n=await le(a):n=await a.text(),F=n,$(),b()}catch(n){alert("Не удалось импортировать сценарий: "+n.message)}},document.querySelector("#build").onclick=()=>{const e=H(X(F),g,{fps:M,wordsPerMinute:I});try{const a=ie(e,N);W((N||"ryba").replace(/[\\/:*?"<>|]/g,"_")+".xml",a,"application/xml;charset=utf-8")}catch(a){alert(a.message)}},document.querySelector("#help").onclick=()=>document.querySelector("#modal").showModal(),document.querySelector("#closeModal").onclick=()=>document.querySelector("#modal").close(),document.querySelector("#clearData").onclick=()=>{confirm("Удалить локально сохранённый сценарий и справочник?")&&(localStorage.removeItem("ryber.media"),localStorage.removeItem("ryber.script"),localStorage.removeItem("ryber.wpm"),localStorage.removeItem("ryber.title"),location.reload())}}async function le(r){const s=await r.arrayBuffer(),a=(await K(()=>import("./browser-BzBbrBKd.js"),[],import.meta.url)).unzipSync(new Uint8Array(s))["word/document.xml"];if(!a)throw new Error("В DOCX не найден текст документа");return[...new DOMParser().parseFromString(new TextDecoder().decode(a),"application/xml").getElementsByTagName("w:p")].map(o=>[...o.getElementsByTagName("w:t")].map(l=>l.textContent).join("")).join(`
`)}function B(r){const s=[...r].filter(i=>i.name&&!i.name.startsWith("."));if(!s.length)return;const t=X(F),e=new Set(g.map(i=>i.name.toLocaleLowerCase("ru"))),a=s.filter(i=>!e.has(i.name.trim().toLocaleLowerCase("ru"))),n=a.map(i=>te(i.name,t)),o=new Map;for(const i of n)i&&o.set(i,(o.get(i)||0)+1);let l=0,c=0,u=0,d=0;for(const[i,p]of a.entries()){const v=p.name.trim(),m=typeof p.path=="string"?p.path:"",h=/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(m)?m:"",y=n[i],L=y&&o.get(y)===1?y:"";y&&!L&&d++,g.push({id:L,name:v,path:h,fps:0,startTc:""}),e.add(v.toLocaleLowerCase("ru")),l++,L&&c++,h&&u++}V=l?`Добавлено: ${l}; ID сопоставлен: ${c}; путь доступен от браузера: ${u}; неоднозначных ID: ${d}. Заполни папку или полный путь в строке каждого файла.`:"Новых файлов не добавлено: такие имена уже есть в справочнике.",$(),b()}function W(r,s,t){const e=document.createElement("a");e.href=URL.createObjectURL(new Blob([s],{type:t})),e.download=r,e.click(),URL.revokeObjectURL(e.href)}b();
