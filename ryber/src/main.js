import './style.css';
import {parseScript,inferAbsearchSourceId,joinMediaPath,compileTimeline,timelineSegments,buildXmeml,formatClock,parseCsv,rowsToCsv,DEFAULT_FPS,DEFAULT_WPM,VOICE_PAD_SECONDS} from './core.js';
const demoMedia=[
{id:'S01',name:'Герой — разговор.mov',path:'\\\\SERVER-01\\Промо\u0020\u0020\u0020\\Исходники\\Герой — разговор.mov',fps:25,startTc:'01:00:00:00'},
{id:'S02',name:'Интервью_2.MXF',path:'\\\\SERVER-01\\Промо\\Исходники\\Интервью_2.MXF',fps:25,startTc:'00:10:12:08'},
{id:'S03',name:'Архивный фрагмент.mp4',path:'D:\\Видео\\Архивный фрагмент.mp4',fps:24,startTc:'00:00:03:12'}
];
const demoScript=`СИНХРОН S02 — Я думал, что этот день будет самым обычным.
ДИКТОР: Но иногда всё меняется за одну встречу.
СИНХРОН S01 — А потом я увидел, что поезд уже уходит.
ГРАФИКА (5 сек): СКОРО В ЭФИРЕ
СИНХРОН S02 — И всё-таки мы успели.`;
let media=JSON.parse(localStorage.getItem('ryber.media')||'null')||demoMedia;
let script=localStorage.getItem('ryber.script')??demoScript;
let wpm=Number(localStorage.getItem('ryber.wpm'))||DEFAULT_WPM;
let title=localStorage.getItem('ryber.title')||'РЫБА — демонстрационный ролик';
let activeTab='script';
let sourceImportStatus='';
const app=document.querySelector('#app');
function render(){
 const blocks=parseScript(script), compiled=compileTimeline(blocks,media,{fps:DEFAULT_FPS,wordsPerMinute:wpm});
 app.innerHTML=`<header class="topbar"><a class="brand" href="#"><span class="brandmark">Р</span><span>РЫБЕР<small>СБОРЩИК МОНТАЖНОЙ РЫБЫ</small></span></a><div class="topright"><a class="home-return" href="../home.html" aria-label="Вернуться в HOME">⌂ HOME</a><span class="local"><i></i>ЛОКАЛЬНО В БРАУЗЕРЕ</span><button class="ghost" id="help">?</button></div></header>
 <main><div class="heading"><div><div class="eyebrow">R001 / WEB STAND <span>·</span> АЛЬФА</div><h1>Собрать рыбу.</h1><p>Сценарий задаёт порядок. Справочник — факты об исходниках. Никакой магии с путями.</p></div><label class="titleinput">НАЗВАНИЕ ПОСЛЕДОВАТЕЛЬНОСТИ<input id="title" value="${escapeHtml(title)}"></label></div>
 <section class="workspace"><div class="editor panel"><div class="panelhead"><div><span class="step">01</span><h2>Сценарий</h2></div><div class="actions"><button class="tiny" id="loadDemo">ДЕМО</button><label class="tiny filebutton">ИМПОРТ<input type="file" id="scriptFile" accept=".txt,.docx"></label></div></div><div class="tabs"><button data-tab="script" class="${activeTab==='script'?'on':''}">Текст сценария</button><button data-tab="guide" class="${activeTab==='guide'?'on':''}">Формат разметки</button></div>${activeTab==='script'?`<textarea id="script" spellcheck="false" placeholder="СИНХРОН S01 — реплика героя\nДИКТОР: текст диктора\nГРАФИКА (4 сек): надпись\nЗАМЕТКА: для редактора">${escapeHtml(script)}</textarea>`:`<div class="guide"><p><b>СИНХРОН ID — текст реплики</b><br>Строки вида ID таймкод — реплика распознаются автоматически. ID связывает фрагмент со справочником; синхроны встанут в порядке сценария. Для точного фрагмента укажи в конце текста IN–OUT, например 00:00:10:00–00:00:14:00.</p><p><b>ДИКТОР: текст</b><br>Создаёт генераторную плашку «ДИКТОР» на V1, не маркер. Длительность: объём текста при заданной скорости + 2 секунды запаса. Обычные непомеченные текстовые абзацы тоже считаются диктором.</p><p><b>ГРАФИКА (5 сек): название</b><br>Создаёт генераторную плашку «ГРАФИКА» заданной длительности.</p><p><b>ЗАМЕТКА: текст</b><br>Останется в предпросмотре и не попадёт в XML.</p><label class="rate">СКОРОСТЬ ДИКТОРА <input type="number" min="60" max="300" id="wpm" value="${wpm}"> слов/мин <span>+ 2 сек запас</span></label></div>`}<div class="panelfoot"><span>${blocks.length} блоков <b>·</b> ${compiled.items.filter(x=>x.type==='sync').length} синхрона <b>·</b> ${compiled.items.filter(x=>x.type==='voice').length} дикторских блоков</span><span>Автосохранение включено</span></div></div>
 <div class="sources panel"><div class="panelhead"><div><span class="step">02</span><h2>Исходники</h2></div><div class="actions"><button class="tiny" id="addRow">+ ДОБАВИТЬ</button><button class="tiny" id="importMedia">ИМПОРТ</button><button class="tiny" id="importCatalog">JSON/CSV</button><button class="tiny" id="exportMedia">ЭКСПОРТ</button><button class="tiny" id="applyPaths">СОБРАТЬ ПУТИ</button><input type="file" id="sourceFiles" accept="video/*,.mov,.mxf,.avi,.mpg,.mpeg,.m4v,.wmv" multiple hidden><input type="file" id="mediaFile" accept=".json,.csv" hidden></div></div><div class="tablewrap"><table><thead><tr><th>ID</th><th>ИМЯ ФАЙЛА · РАСШИРЕНИЕ</th><th>ПОЛНЫЙ ПУТЬ ИЛИ ПАПКА ЭТОГО ФАЙЛА</th><th>FPS · НЕОБЯЗАТЕЛЬНО</th><th>СТАРТ TC · НЕОБЯЗАТЕЛЬНО</th><th></th></tr></thead><tbody>${media.map((r,i)=>`<tr><td><input data-i="${i}" data-k="id" value="${escapeHtml(r.id)}" placeholder="обязат. ID"></td><td><input data-i="${i}" data-k="name" value="${escapeHtml(r.name)}" placeholder="точное имя.mov"></td><td><input data-i="${i}" data-k="path" value="${escapeHtml(r.path)}" placeholder="\\\\server\\папка\\файл или папка"></td><td><input class="fps" data-i="${i}" data-k="fps" type="number" value="${r.fps||''}" placeholder="25 по умолчанию"></td><td><input class="tc" data-i="${i}" data-k="startTc" value="${escapeHtml(r.startTc)}" placeholder="00:00:00:00 по умолчанию"></td><td><button class="remove" data-remove="${i}" title="Удалить">×</button></td></tr>`).join('')}</tbody></table></div><div class="droparea" id="sourceDrop"><strong>ПЕРЕТАЩИ СЮДА ФАЙЛЫ ИСХОДНИКОВ</strong><span>Имя и однозначный ID заполняются автоматически. Для каждого файла укажи его папку или полный путь в своей строке.</span><span class="dropstatus">${escapeHtml(sourceImportStatus||"После заполнения отдельных путей нажми «СОБРАТЬ ПУТИ».")}</span></div><div class="panelfoot"><span><b>${media.length}</b> источника</span><span>Строка пути не проверяет доступность файла</span></div></div></section>
 <section class="timeline panel"><div class="panelhead"><div><span class="step">03</span><h2>Рыба</h2><span class="duration">${formatClock(compiled.totalFrames,compiled.fps)} <em>· ${compiled.durationSeconds.toFixed(1)} сек</em></span></div><div class="legend"><span><i class="video"></i>СИНХРОН</span><span><i class="voice"></i>ДИКТОР</span><span><i class="gfx"></i>ГРАФИКА</span></div></div><div class="timelineScroll"><div class="tracklabels"><span>V1</span></div><div class="trackarea"><div class="ruler">${timelineTicks(compiled.durationSeconds).map(p=>`<span class="${p===0?'start':p===1?'end':''}" style="left:${p*100}%">${formatTimelineTick(compiled.durationSeconds*p)}</span>`).join('')}</div><div class="track videoTrack" aria-hidden="true">${timelineSegments(compiled).map(clipHtml).join('')}</div></div></div><div class="timelineMeta"><span>ВСЕ ФРАГМЕНТЫ <b>В ПОРЯДКЕ СЦЕНАРИЯ</b></span><span>МАСШТАБ <b>ПО ВСЕЙ ДЛИНЕ РЫБЫ</b></span></div></section>
 <section class="bottom"><div class="validation panel"><div class="panelhead"><div><span class="step">04</span><h2>Проверка перед сборкой</h2></div><span class="badge ${compiled.issues.some(i=>i.severity==='error')?'bad':compiled.issues.length?'warn':'good'}">${compiled.issues.some(i=>i.severity==='error')?'ЕСТЬ ОШИБКИ':compiled.issues.length?'НУЖНО ПРОВЕРИТЬ':'ГОТОВО'}</span></div><div class="issues">${compiled.issues.length?compiled.issues.map(i=>`<div class="issue ${i.severity}"><span>${i.severity==='error'?'!':'·'}</span>${escapeHtml(i.message)}</div>`).join(''):'<div class="ok">Все ID сопоставлены. Данные для XML заполнены.</div>'}</div></div><div class="buildbox"><button id="build" class="build" ${compiled.issues.some(i=>i.severity==='error')?'disabled':''}><span>СОБРАТЬ XML</span><b>↗</b></button><p>Final Cut Pro XML · xmeml<br>Импорт: File → Import в Premiere Pro</p></div></section>
 <footer><span>РЫБЕР / R001</span><span>Файлы остаются в этом браузере · никакой облачной обработки</span><button id="clearData">ОЧИСТИТЬ ЛОКАЛЬНЫЕ ДАННЫЕ</button></footer></main><dialog id="modal"><div class="modalbox"><button class="close" id="closeModal">×</button><span class="eyebrow">СТЕНД · ОГРАНИЧЕНИЯ</span><h2>Что делает РЫБЕР</h2><p>Собирает FCP XML в браузере. Указанные локальные и сетевые пути записываются как ссылки — браузер не может подтвердить, что файл существует или доступен.</p><p>Синхроны получают исходное видео и звук с указанного source TC. Диктор получает пустой видеоклип рассчитанной длительности: скорость чтения + 2 секунды. Это обычный filler на V1 без надписи.</p><p>Реальный импорт в Premiere требует проверки на целевой версии программы. На этом стенде Premiere не подключён.</p></div></dialog>`;
 bind();
}
function timelineTicks(durationSeconds){if(durationSeconds<=0)return[0];return durationSeconds<=8?[0,.5,1]:[0,.25,.5,.75,1];}
function formatTimelineTick(seconds){const value=seconds<10?Number(seconds.toFixed(1)):Math.round(seconds);return `${value}s`;}
function clipHtml(x){return `<div class="clip ${x.type} ${x.missing?'missing':''}" style="left:${x.leftPercent}%;width:${x.widthPercent}%"></div>`;}
function escapeHtml(s){return String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');}
function persist(){localStorage.setItem('ryber.media',JSON.stringify(media));localStorage.setItem('ryber.script',script);localStorage.setItem('ryber.wpm',String(wpm));localStorage.setItem('ryber.title',title);}
function bind(){
 document.querySelector('#script')?.addEventListener('input',e=>{script=e.target.value;persist();render();const t=document.querySelector('#script');t.focus();t.setSelectionRange(script.length,script.length);});
 document.querySelector('#title').addEventListener('input',e=>{title=e.target.value;persist();});
 document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab;render();});
 document.querySelector('#wpm')?.addEventListener('input',e=>{wpm=Math.max(60,Math.min(300,Number(e.target.value)||DEFAULT_WPM));persist();render();});
 document.querySelector('#loadDemo').onclick=()=>{script=demoScript;media=structuredClone(demoMedia);persist();render();};
 document.querySelector('#addRow').onclick=()=>{media.push({id:'',name:'',path:'',fps:0,startTc:''});persist();render();};
 document.querySelectorAll('[data-i]').forEach(inp=>inp.addEventListener('change',e=>{const i=Number(e.target.dataset.i),k=e.target.dataset.k;media[i][k]=k==='fps'?Number(e.target.value):e.target.value;persist();render();}));
 document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{media.splice(Number(b.dataset.remove),1);persist();render();});
 document.querySelector('#exportMedia').onclick=()=>{download('ryber-sources.json',JSON.stringify(media,null,2),'application/json');};
 document.querySelector('#applyPaths').onclick=()=>{let count=0;for(const row of media){if(String(row.path||'').trim()&&String(row.name||'').trim()){row.path=joinMediaPath(row.path,row.name);count++;}}sourceImportStatus=count?`Пути собраны/сверены отдельно для ${count} строк.`:'Укажи папку или полный путь в строке каждого исходника.';persist();render();};
 document.querySelector('#importMedia').onclick=()=>document.querySelector('#sourceFiles').click();
 document.querySelector('#importCatalog').onclick=()=>document.querySelector('#mediaFile').click();
 document.querySelector('#sourceFiles').onchange=e=>{importSourceFiles(e.target.files);e.target.value='';};
 const dropPanel=document.querySelector('.sources');
 for(const eventName of ['dragenter','dragover'])dropPanel.addEventListener(eventName,e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();dropPanel.classList.add('dragging');}});
 for(const eventName of ['dragleave','dragend'])dropPanel.addEventListener(eventName,()=>dropPanel.classList.remove('dragging'));
 dropPanel.addEventListener('drop',e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();dropPanel.classList.remove('dragging');importSourceFiles(e.dataTransfer.files);}});
 document.querySelector('#mediaFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const t=await f.text();media=f.name.toLowerCase().endsWith('.csv')?parseCsv(t):JSON.parse(t);if(!Array.isArray(media))throw new Error('Ожидался список исходников');media=media.map(r=>({id:r.id??'',name:r.name??r.filename??'',path:r.path??'',fps:Number(r.fps)||0,startTc:r.startTc??r.start_tc??r.timecode??''}));persist();render();}catch(err){alert('Не удалось прочитать справочник: '+err.message);}};
 document.querySelector('#scriptFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{let text;if(f.name.toLowerCase().endsWith('.docx'))text=await docxText(f);else text=await f.text();script=text;persist();render();}catch(err){alert('Не удалось импортировать сценарий: '+err.message);}};
 document.querySelector('#build').onclick=()=>{const c=compileTimeline(parseScript(script),media,{fps:DEFAULT_FPS,wordsPerMinute:wpm});try{const xml=buildXmeml(c,title);download((title||'ryba').replace(/[\\/:*?"<>|]/g,'_')+'.xml',xml,'application/xml;charset=utf-8');}catch(err){alert(err.message);}};
 document.querySelector('#help').onclick=()=>document.querySelector('#modal').showModal();document.querySelector('#closeModal').onclick=()=>document.querySelector('#modal').close();
 document.querySelector('#clearData').onclick=()=>{if(confirm('Удалить локально сохранённый сценарий и справочник?')){localStorage.removeItem('ryber.media');localStorage.removeItem('ryber.script');localStorage.removeItem('ryber.wpm');localStorage.removeItem('ryber.title');location.reload();}};
}
async function docxText(file){const buf=await file.arrayBuffer();const zip=await import('fflate');const unz=zip.unzipSync(new Uint8Array(buf));const xml=unz['word/document.xml'];if(!xml)throw new Error('В DOCX не найден текст документа');const doc=new DOMParser().parseFromString(new TextDecoder().decode(xml),'application/xml');return [...doc.getElementsByTagName('w:p')].map(p=>[...p.getElementsByTagName('w:t')].map(t=>t.textContent).join('')).join('\n');}
function importSourceFiles(fileList){
 const files=[...fileList].filter(file=>file.name&&!file.name.startsWith('.'));
 if(!files.length)return;
 const blocks=parseScript(script),existingNames=new Set(media.map(row=>row.name.toLocaleLowerCase('ru')));
 const pending=files.filter(file=>!existingNames.has(file.name.trim().toLocaleLowerCase('ru')));
 const candidates=pending.map(file=>inferAbsearchSourceId(file.name,blocks));
 const counts=new Map();for(const id of candidates)if(id)counts.set(id,(counts.get(id)||0)+1);
 let added=0,matched=0,pathCount=0,ambiguous=0;
 for(const [index,file] of pending.entries()){
  const name=file.name.trim();
  const rawPath=typeof file.path==='string'?file.path:'';
  const path=/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(rawPath)?rawPath:'';
  const candidate=candidates[index],id=candidate&&counts.get(candidate)===1?candidate:'';
  if(candidate&&!id)ambiguous++;
  media.push({id,name,path,fps:0,startTc:''});existingNames.add(name.toLocaleLowerCase('ru'));added++;if(id)matched++;if(path)pathCount++;
 }
 sourceImportStatus=added?`Добавлено: ${added}; ID сопоставлен: ${matched}; путь доступен от браузера: ${pathCount}; неоднозначных ID: ${ambiguous}. Заполни папку или полный путь в строке каждого файла.`:'Новых файлов не добавлено: такие имена уже есть в справочнике.';
 persist();render();
}
function download(name,body,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type}));a.download=name;a.click();URL.revokeObjectURL(a.href);}
render();
