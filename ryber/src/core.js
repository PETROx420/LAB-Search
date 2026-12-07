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
function parseTimedMediaRow(line, sourceLine) {
  const m=String(line).match(/^(\d{4,})\s+(\d{1,2}:\d{2}:\d{2}(?::\d{2})?)\s*[-–—]\s*(.*)$/);
  if(!m)return null;
  const [,id,time,text]=m;
  const tc=time.split(':').length===3?`${time}:00`:time;
  return {type:'sync',id:id.trim(),sourceLabel:'',text:text.trim(),sourceTimecode:tc,sourceLine};
}
function parseTranscriptRow(line, sourceLine) { return parseAbsearchRow(line,sourceLine)??parseTimedMediaRow(line,sourceLine); }
export function parseScript(script) {
  const lines = String(script ?? '').split(/\r?\n/); const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(); if (!line) continue;
    let m;
    const absearch=parseTranscriptRow(line,i+1);
    if(absearch){
      while(i+1<lines.length){
        const continuation=lines[i+1].trim();
        if(!continuation||parseTranscriptRow(continuation,i+2)||/^(?:СИНХРОН|СИНХ|SYNC|ДИКТОР|ЗК|VO|ГРАФИКА|ГРАФ|GFX|ЗАМЕТКА|ПРИМЕЧАНИЕ|NOTE)(?=\s|[:—-]|\(|$)/i.test(continuation))break;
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
    if (/^\(.*\)$/.test(line)) { blocks.push({type:'note',text:line.slice(1,-1).trim(),sourceLine:i+1}); continue; }
    // Plain copy in an editing script is normally voiceover. Join consecutive
    // unlabelled lines in one paragraph; explicit blocks remain separate.
    let copy=line;
    while(i+1<lines.length){
      const next=lines[i+1].trim();
      if(!next||parseTranscriptRow(next,i+2)||/^(?:СИНХРОН|СИНХ|SYNC|ДИКТОР|ЗК|VO|ГРАФИКА|ГРАФ|GFX|ЗАМЕТКА|ПРИМЕЧАНИЕ|NOTE)(?=\s|[:—-]|\(|$)/i.test(next)||/^\[[A-ZА-ЯЁ]+(?::[^\]]+)?\]/i.test(next)||/^\(.*\)$/.test(next))break;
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
      if(matches.length!==1){
        issues.push({index,severity:'error',message:matches.length?'ID «'+b.id+'» повторяется в справочнике':'Нет исходника с ID «'+(b.id||'не указан')+'»'});
        let durationFrames=estimateVoiceFrames(b.text,fps,wpm)||Math.round((b.durationSeconds||3)*fps);
        timeline.push({...b,index,startFrame:cursor,durationFrames,missing:true});cursor+=durationFrames;continue;
      }
      const source=matches[0],sourceFps=source.fps||fps,startTc=source.startTc||'00:00:00:00';
      const m={...source,fps:sourceFps,startTc};
      const missing=[]; if(!m.name)missing.push('имя файла');if(!m.path)missing.push('полный путь');
      if(missing.length)issues.push({index,severity:'error',message:`${m.id}: заполнить ${missing.join(', ')}`});
      const baseFrame=parseClock(startTc,sourceFps);
      const inFrame=b.sourceTimecode?baseFrame+parseClock(b.sourceTimecode,sourceFps):b.range?parseClock(b.range.inTc,sourceFps):baseFrame;
      let durationFrames=b.range?Math.round((parseClock(b.range.outTc,sourceFps)-inFrame)*fps/sourceFps):0;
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
      const f=fileFor(item.media), clip=nextClip++, srcIn=item.sourceInFrame, srcDuration=Math.round(item.durationFrames*item.media.fps/fps), srcOut=srcIn+srcDuration;
      const rate=rateXml(item.media.fps);
      const file=`<file id="${f}"><name>${esc(item.media.name)}</name><pathurl>${esc(pathToUrl(item.media.path))}</pathurl>${rate}<duration>${srcOut}</duration><timecode>${rate}<string>${tcString(srcIn,item.media.fps)}</string><frame>${srcIn}</frame><displayformat>NDF</displayformat></timecode><media><video><track><samplecharacteristics>${rate}<width>1920</width><height>1080</height></samplecharacteristics></track></video><audio><track><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></track></audio></media></file>`;
      v=`<clipitem id="clipitem-${clip}"><name>${esc(item.media.name)}</name><duration>${item.durationFrames}</duration>${rateXml(fps)}<start>${start}</start><end>${end}</end><in>${srcIn}</in><out>${srcOut}</out><file id="${f}"><name>${esc(item.media.name)}</name><pathurl>${esc(pathToUrl(item.media.path))}</pathurl>${rate}<duration>${srcOut}</duration><timecode>${rate}<string>${tcString(srcIn,item.media.fps)}</string><frame>${srcIn}</frame><displayformat>NDF</displayformat></timecode><media><video><track><samplecharacteristics>${rate}<width>1920</width><height>1080</height></samplecharacteristics></track></video><audio><track><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></track></audio></media></file><sourcetrack><mediatype>video</mediatype><trackindex>1</trackindex></sourcetrack><logginginfo><description>${esc(item.text)}</description></logginginfo></clipitem>`;
      a=`<clipitem id="clipitem-${nextClip++}"><name>${esc(item.media.name)} — звук</name><duration>${item.durationFrames}</duration>${rateXml(fps)}<start>${start}</start><end>${end}</end><in>${srcIn}</in><out>${srcOut}</out><file id="${f}"><name>${esc(item.media.name)}</name><pathurl>${esc(pathToUrl(item.media.path))}</pathurl>${rate}<duration>${srcOut}</duration><timecode>${rate}<string>${tcString(srcIn,item.media.fps)}</string><frame>${srcIn}</frame><displayformat>NDF</displayformat></timecode><media><video><track><samplecharacteristics>${rate}<width>1920</width><height>1080</height></samplecharacteristics></track></video><audio><track><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></track></audio></media></file><sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack></clipitem>`;
    } else if(item.type==='voice') {v=`<clipitem id="clipitem-${nextClip++}"><name>ДИКТОР</name><duration>${item.durationFrames}</duration>${rateXml(fps)}<start>${start}</start><end>${end}</end><in>0</in><out>${item.durationFrames}</out><enabled>TRUE</enabled></clipitem>`;}
    else {v=`<clipitem id="clipitem-${nextClip++}"><name>ГРАФИКА</name><duration>${item.durationFrames}</duration>${rateXml(fps)}<start>${start}</start><end>${end}</end><in>0</in><out>${item.durationFrames}</out><enabled>TRUE</enabled></clipitem>`;}
    video+=v;audio+=a;record=end;
  }
  const xml=`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4"><sequence id="sequence-1"><name>${esc(title)}</name><duration>${compiled.totalFrames}</duration>${rateXml(fps)}<timecode>${rateXml(fps)}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode><media><video><track>${video}</track></video><audio><track>${audio}</track></audio></media></sequence></xmeml>`;
  return xml;
}
export function parseCsv(text){const rows=[];let row=[],cell='',quoted=false;const s=String(text).replace(/^\uFEFF/,'');for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'&&s[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"')quoted=true;else if(c===','){row.push(cell);cell='';}else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell='';}else if(c!=='\r')cell+=c;}row.push(cell);if(row.some(v=>v!==''))rows.push(row);if(!rows.length)return[];const headers=rows.shift().map(v=>v.trim().toLowerCase());return rows.filter(r=>r.some(v=>v!=='')).map(r=>Object.fromEntries(headers.map((h,i)=>{const key=({starttc:'startTc',start_tc:'startTc',таймкод:'startTc',имя:'name',файл:'name',путь:'path',fps:'fps',id:'id'}[h]??h);return [key,key==='fps'?(Number(r[i])||''):r[i]??''];})));}
export function rowsToCsv(rows){const headers=['id','name','path','fps','startTc'];const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';return [headers.join(','),...rows.map(r=>headers.map(h=>quote(r[h])).join(','))].join('\r\n');}
