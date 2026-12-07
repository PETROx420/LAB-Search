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
  const m = String(text).match(/(?:длит(?:ельность)?\s*[:=]?\s*)?(\d+(?:[.,]\d+)?)\s*(сек|с|sec|seconds?)(?=$|[^\p{L}\p{N}_])/iu);
  return m ? Number(m[1].replace(',', '.')) : null;
}
function parseRange(text) {
  const m=String(text??'').match(/(?:in\s*[:=]?\s*)?(\d{1,2}:\d{2}:\d{2}[:;]\d{2})\s*(?:-|–|—|\.\.)\s*(?:out\s*[:=]?\s*)?(\d{1,2}:\d{2}:\d{2}[:;]\d{2})/i);
  return m ? {inTc:m[1],outTc:m[2]} : null;
}
const TC_TOKEN=String.raw`\d{1,2}:\d{2}:\d{2}(?:[:;]\d{2})?`;
function normalizeSourceTc(time){return /^\d{1,2}:\d{2}:\d{2}$/u.test(time)?`${time}:00`:time.replace(';',':');}
function normalizeScriptId(value){
  const raw=String(value??'').trim();
  if(/^\d+(?:[\s._-]+\d+)*$/u.test(raw))return raw.replace(/\D/gu,'');
  return raw;
}
function splitTranscriptHeader(header){
  const m=String(header??'').trim().match(/^([\p{L}\p{N}]+(?:[._-][\p{L}\p{N}]+)*(?:\s+\d+)*)(?:\s*[,;|]\s*|\s+)?([\s\S]*)$/u);
  if(!m||!/[\d]/u.test(m[1]))return null;
  return {id:normalizeScriptId(m[1]),label:m[2].trim()};
}
function transcriptPayload(value){
  let text=String(value??'').trim();
  // Transcript exporters vary speaker punctuation: "ГГ: реплика", "ГГ — реплика",
  // or just the dialogue. Strip only a short label before a colon/dash.
  text=text.replace(/^\s*[^:—–-]{1,48}\s*[:—–-]\s*/u,'').trim();
  return text;
}
function makeTranscriptRow(id,label,time,text,sourceLine){
  const cleanId=normalizeScriptId(id);
  if(!cleanId)return null;
  return {type:'sync',id:cleanId,sourceLabel:String(label??'').trim(),text:transcriptPayload(text),sourceTimecode:normalizeSourceTc(time),sourceLine};
}
function parseTranscriptRow(line, sourceLine) {
  const value=String(line??'').trim();
  if(!value)return null;
  // ABSEARCH: (ID, label) TC — quote; also accepts the space-separated
  // header used by transcript copies: (ID label part 1) TC — quote.
  let m=value.match(new RegExp(`^(?:\\(|\\[)\\s*([^)\\]]*?)\\s*(?:\\)|\\])\\s*(${TC_TOKEN})\\s*[-–—:]\\s*(.*)$`,'u'));
  if(m){const header=splitTranscriptHeader(m[1]);if(header)return makeTranscriptRow(header.id,header.label,m[2],m[3],sourceLine);}
  // Bare ID with optional title/source label before the timecode.
  m=value.match(new RegExp(`^([\\p{L}\\p{N}]+(?:[._-][\\p{L}\\p{N}]+)*(?:\\s+\\d+)*)\\s*[,;|]?\\s+(${TC_TOKEN})\\s*[-–—:]\\s*(.*)$`,'u'));
  if(m){const header=splitTranscriptHeader(m[1]);if(header)return makeTranscriptRow(header.id,header.label,m[2],m[3],sourceLine);}
  m=value.match(new RegExp(`^([\\p{L}\\p{N}]+(?:[._-][\\p{L}\\p{N}]+)*(?:\\s+\\d+)*)(?:\\s*[,;|]\\s*|\\s+)([\\s\\S]*?)\\s+(${TC_TOKEN})\\s*[-–—:]\\s*(.*)$`,'u'));
  if(m){const header=splitTranscriptHeader(`${m[1]} ${m[2]}`);if(header)return makeTranscriptRow(header.id,header.label,m[3],m[4],sourceLine);}
  // Minimal ID + TC form remains supported.
  return null;
}
function startsScriptBlock(line){return /^(?:СИНХРОН|СИНХ|SYNC|ДИКТОР|ЗК|VO|ГРАФИКА|ГРАФ|GFX|ЗАМЕТКА|ПРИМЕЧАНИЕ|NOTE)(?=\s|[:—-]|\(|$)/i.test(String(line??'').trim());}
export function parseScript(script) {
  const lines = String(script ?? '').split(/\r?\n/); const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(); if (!line) continue;
    let m;
    const absearch=parseTranscriptRow(line,i+1);
    if(absearch){
      while(i+1<lines.length){
        const continuation=lines[i+1].trim();
        if(!continuation||parseTranscriptRow(continuation,i+2)||startsScriptBlock(continuation))break;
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
      if(!next||parseTranscriptRow(next,i+2)||startsScriptBlock(next)||/^\[[A-ZА-ЯЁ]+(?::[^\]]+)?\]/i.test(next)||/^\(.*\)$/.test(next))break;
      copy+=' '+next;i++;
    }
    blocks.push({type:'voice',text:copy,durationSeconds:parseDuration(copy),sourceLine:i+1});
  }
  return blocks;
}
export function inferAbsearchSourceId(filename, blocks) {
  const stem=String(filename??'').trim().replace(/\.[^.]+$/,'');
  const knownIds=new Set(blocks.filter(block=>block.type==='sync').map(block=>canonicalMediaId(block.id)).filter(Boolean));
  const prefix=stem.match(/^(\d+)(?=$|[\s._-])/u)?.[1];
  if(prefix&&knownIds.has(canonicalMediaId(prefix)))return prefix;
  const tokens=value=>String(value??'').toLocaleLowerCase('ru').match(/[\p{L}\p{N}]+/gu)||[];
  const fileTokens=new Set(tokens(stem));
  const matches=new Set();
  for(const block of blocks){
    if(block.type!=='sync'||!block.sourceLabel)continue;
    const labelTokens=tokens(block.sourceLabel);
    if(!labelTokens.length||labelTokens.some(token=>token.length<4))continue;
    if(labelTokens.every(token=>fileTokens.has(token)))matches.add(String(block.id));
  }
  // Keep the exact catalog ID from the filename even when that source is not
  // referenced in this script. Only use title matching as a legacy bridge
  // when it is unique; never copy one script ID onto every imported file.
  if(matches.size===1)return [...matches][0];
  return prefix||'';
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
function pathKey(path){return String(path??'').trim().replaceAll('/','\\').replace(/\\+/g,'\\').replace(/\\+$/,'').toLocaleLowerCase('ru');}
export function importedFilePath(file){
  const raw=String(file?.path??'').trim();
  if(!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(raw))return '';
  return joinMediaPath(raw,String(file?.name??'').trim());
}
export function filterAlreadyImportedFiles(files, mediaRows){
  const knownPaths=new Set(mediaRows.filter(row=>row.path&&row.name).map(row=>pathKey(joinMediaPath(row.path,row.name))));
  const pending=[];
  for(const file of files){
    const path=importedFilePath(file),key=path?pathKey(path):'';
    if(key&&knownPaths.has(key))continue;
    pending.push(file);
    if(key)knownPaths.add(key);
  }
  return pending;
}
export function normalizeMedia(rows) {
  return rows.map((r,i)=>({id:String(r.id??'').trim(),name:String(r.name??'').trim(),path:String(r.path??'').trim(),fps:Number(r.fps)||0,startTc:String(r.startTc??'').trim(),_index:i}));
}
function canonicalMediaId(value){
  const raw=String(value??'').trim();
  if(/^\d+(?:[\s._-]+\d+)*$/u.test(raw))return raw.replace(/\D/gu,'');
  return raw.toLocaleUpperCase('ru').replace(/[\s._-]+/gu,'');
}
function ocrNumericId(value){
  const raw=String(value??'').trim();
  if(!/^[\d\s._-]*[\p{L}|][\d\s._-]*$/u.test(raw))return '';
  return raw.replace(/[\s._-]+/gu,'').replace(/[OoОо]/gu,'0').replace(/[Il|Іі]/gu,'1');
}
function distanceOne(a,b){
  if(a===b)return false;
  if(Math.abs(a.length-b.length)>1)return false;
  let i=0,j=0,diffs=0;
  while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++diffs>1)return false;if(a.length>=b.length)i++;if(b.length>=a.length)j++;}
  if(i<a.length||j<b.length)diffs++;
  return diffs===1;
}
function sourceLabelMatchesMedia(label,mediaName){
  const tokens=value=>String(value??'').toLocaleLowerCase('ru').match(/[\p{L}]{3,}/gu)||[];
  const expected=[...new Set(tokens(label))],actual=new Set(tokens(mediaName));
  return expected.length>0&&expected.filter(token=>actual.has(token)).length/expected.length>=0.7;
}
function resolveSourceId(requestedId,sourceLabel,media){
  if(!String(requestedId??'').trim())return{matches:[],correction:''};
  const exact=media.filter(row=>canonicalMediaId(row.id)===canonicalMediaId(requestedId));
  if(exact.length)return{matches:exact,correction:''};
  const ocr=ocrNumericId(requestedId);
  if(ocr){const candidates=media.filter(row=>canonicalMediaId(row.id)===ocr);if(candidates.length===1)return{matches:candidates,correction:`${requestedId} → ${candidates[0].id} (OCR)`};}
  const requested=canonicalMediaId(requestedId);
  const fuzzy=media.filter(row=>{
    const candidate=canonicalMediaId(row.id);
    return /^\d+$/u.test(requested)&&/^\d+$/u.test(candidate)&&distanceOne(requested,candidate)&&sourceLabelMatchesMedia(sourceLabel,row.name);
  });
  if(fuzzy.length===1)return{matches:fuzzy,correction:`${requestedId} → ${fuzzy[0].id} (ID отличается на один знак; совпало название источника)`};
  return{matches:[],correction:''};
}
export function compileTimeline(blocks, mediaRows, options={}) {
  const fps=Number(options.fps)||DEFAULT_FPS, wpm=Number(options.wordsPerMinute)||DEFAULT_WPM;
  const media=normalizeMedia(mediaRows), issues=[], timeline=[]; let cursor=0;
  for(const [index,b] of blocks.entries()) {
    if(b.type==='note') { timeline.push({...b,index,startFrame:null,durationFrames:0}); continue; }
    if(b.type==='sync') {
      const resolution=resolveSourceId(b.id,b.sourceLabel,media),matches=resolution.matches;
      if(matches.length!==1){
        issues.push({index,severity:'error',message:matches.length?'ID «'+b.id+'» повторяется в справочнике':'Нет исходника с ID «'+(b.id||'не указан')+'»'});
        let durationFrames=estimateVoiceFrames(b.text,fps,wpm)||Math.round((b.durationSeconds||3)*fps);
        timeline.push({...b,index,startFrame:cursor,durationFrames,missing:true});cursor+=durationFrames;continue;
      }
      const source=matches[0],sourceFps=source.fps||fps,startTc=source.startTc||'00:00:00:00';
      const m={...source,fps:sourceFps,startTc};
      if(resolution.correction)issues.push({index,severity:'warning',message:`ID сценария «${b.id}» сопоставлен с «${m.id}»: ${resolution.correction}`});
      const missing=[]; if(!m.name)missing.push('имя файла');if(!m.path)missing.push('полный путь');
      if(missing.length)issues.push({index,severity:'error',message:`${m.id}: заполнить ${missing.join(', ')}`});
      // Script TCs are source timecodes; clipitem IN/OUT are offsets from
      // the media's first frame, so subtract the source's TC origin.
      const sourceOriginFrame=parseClock(startTc,sourceFps);
      const requestedInTc=b.sourceTimecode||b.range?.inTc;
      const requestedInFrame=requestedInTc?parseClock(requestedInTc,sourceFps):sourceOriginFrame;
      const inFrame=requestedInFrame-sourceOriginFrame;
      if(inFrame<0){issues.push({index,severity:'error',message:`${m.id}: таймкод фрагмента раньше стартового таймкода исходника`});}
      let durationFrames=b.range?Math.round((parseClock(b.range.outTc,sourceFps)-parseClock(b.range.inTc,sourceFps))*fps/sourceFps):0;
      if(durationFrames<=0&&b.sourceTimecode)durationFrames=estimateVoiceFrames(b.text,fps,wpm);
      if(durationFrames<=0&&b.durationSeconds)durationFrames=Math.round(b.durationSeconds*fps);
      if(durationFrames<=0)durationFrames=estimateVoiceFrames(b.text,fps,wpm);
      if(durationFrames<=0){issues.push({index,severity:'error',message:`${m.id}: укажи текст реплики или длительность/IN–OUT`});durationFrames=1;}
      timeline.push({...b,id:m.id,index,startFrame:cursor,durationFrames,media:m,sourceInFrame:inFrame,sourceIdCorrection:resolution.correction||undefined});cursor+=durationFrames;continue;
    }
    const durationFrames=b.type==='voice'?estimateVoiceFrames(b.text,fps,wpm):Math.ceil(((b.durationSeconds||Number(options.defaultGraphicSeconds)||3)*fps));
    timeline.push({...b,index,startFrame:cursor,durationFrames,media:null}); cursor+=durationFrames;
  }
  const dupes=new Set(); for(const m of media){const id=canonicalMediaId(m.id);if(id&&dupes.has(id))issues.push({index:-1,severity:'error',message:`ID «${m.id}» дублируется`});dupes.add(id);}
  const usedIds=new Set(timeline.filter(item=>item.type==='sync'&&item.media).map(item=>canonicalMediaId(item.media.id)));
  for(const m of media){if(m.id&&!usedIds.has(canonicalMediaId(m.id)))issues.push({index:-1,severity:'warning',message:`Исходник ${m.id} не используется в сценарии`});}
  return {fps,items:timeline,issues,totalFrames:cursor,durationSeconds:cursor/fps};
}
export function timelineSegments(compiled) {
  const totalFrames=Math.max(0,Number(compiled?.totalFrames)||0);
  if(!totalFrames)return [];
  return compiled.items.filter(item=>item.type!=='note').map(item=>({
    ...item,
    leftPercent:item.startFrame/totalFrames*100,
    widthPercent:item.durationFrames/totalFrames*100
  }));
}
function esc(v){return String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');}
function rateXml(fps){const ntsc=[23.976,29.97,59.94].some(v=>Math.abs(v-fps)<.01);const tb=ntsc?Math.round(fps*1000/1001):Math.round(fps);return `<rate><timebase>${tb}</timebase><ntsc>${ntsc?'TRUE':'FALSE'}</ntsc></rate>`;}
function pathToUrl(path){const raw=String(path);if(/^\\\\/.test(raw)){const parts=raw.slice(2).split('\\');const server=parts.shift();return 'file://'+server+'/'+parts.map(encodeURIComponent).join('/');}const p=raw.replaceAll('\\','/');if(/^\/\//.test(p)){const parts=p.slice(2).split('/');const server=parts.shift();return 'file://'+server+'/'+parts.map(encodeURIComponent).join('/');}const drive=p.match(/^([A-Za-z]:)\/(.*)$/);if(drive)return 'file://localhost/'+drive[1]+'/'+drive[2].split('/').map(encodeURIComponent).join('/');return p.startsWith('/')?'file://localhost'+p.split('/').map(encodeURIComponent).join('/'):p;}
function tcString(frame,fps){const sec=Math.floor(frame/fps),f=frame%fps;return [Math.floor(sec/3600),Math.floor(sec%3600/60),sec%60].map(x=>String(x).padStart(2,'0')).join(':')+':'+String(f).padStart(2,'0');}
export function buildXmeml(compiled,title='РЫБЕР — рыба') {
  if(compiled.issues.some(i=>i.severity==='error'))throw new Error('Нельзя собрать XML: исправьте ошибки в справочнике.');
  const fps=compiled.fps, rate=rateXml(fps), files=new Map();
  let nextFile=1, videoIndex=0, audioIndex=0, record=0, video='', audio='';
  const sourceEnds=new Map();
  for(const item of compiled.items){if(item.type!=='sync')continue;const key=item.media.path+'\n'+item.media.name;const end=item.sourceInFrame+Math.round(item.durationFrames*item.media.fps/fps);sourceEnds.set(key,Math.max(sourceEnds.get(key)||0,end));}
  const fileFor=m=>{const key=m.path+'\n'+m.name;if(files.has(key))return{id:files.get(key),first:false,key};const id='file-'+nextFile++;files.set(key,id);return{id,first:true,key};};
  const fullFile=(id,m,key)=>{const r=rateXml(m.fps),duration=Math.max(1,sourceEnds.get(key)||1),startTc=m.startTc||'00:00:00:00';return `<file id="${id}"><name>${esc(m.name)}</name><pathurl>${esc(pathToUrl(m.path))}</pathurl>${r}<duration>${duration}</duration><timecode>${r}<string>${esc(startTc)}</string><frame>0</frame><displayformat>NDF</displayformat></timecode><media><video><samplecharacteristics>${r}<width>1920</width><height>1080</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></video><audio><samplecharacteristics><depth>24</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio></media></file>`;};
  const link=(ref,type,track,clip,group='')=>`<link><linkclipref>${ref}</linkclipref><mediatype>${type}</mediatype><trackindex>${track}</trackindex><clipindex>${clip}</clipindex>${group?`<groupindex>${group}</groupindex>`:''}</link>`;
  const matte=(name,red,green,blue)=>`<effect><name>Color</name><effectid>Color</effectid><effectcategory>Matte</effectcategory><effecttype>generator</effecttype><mediatype>video</mediatype><parameter authoringApp="PremierePro"><parameterid>fillcolor</parameterid><name>Color</name><value><alpha>255</alpha><red>${red}</red><green>${green}</green><blue>${blue}</blue></value></parameter></effect>`;
  for(const item of compiled.items){if(item.type==='note')continue;const start=record,end=start+item.durationFrames;videoIndex++;
    if(item.type==='sync'){
      audioIndex++;const f=fileFor(item.media),srcIn=item.sourceInFrame,srcOut=srcIn+Math.round(item.durationFrames*item.media.fps/fps),vId=`v-${videoIndex}`,aId=`a-${audioIndex}`,dur=Math.max(1,sourceEnds.get(f.key)||1);
      const fileRef=f.first?fullFile(f.id,item.media,f.key):`<file id="${f.id}"/>`;
      video+=`<clipitem id="${vId}"><name>${esc(item.media.name)}</name><enabled>TRUE</enabled><duration>${dur}</duration>${rateXml(item.media.fps)}<start>${start}</start><end>${end}</end><in>${srcIn}</in><out>${srcOut}</out>${fileRef}<sourcetrack><mediatype>video</mediatype><trackindex>1</trackindex></sourcetrack>${link(vId,'video',1,videoIndex)}${link(aId,'audio',1,audioIndex,1)}<logginginfo><description>${esc(item.text)}</description></logginginfo></clipitem>`;
      audio+=`<clipitem id="${aId}"><name>${esc(item.media.name)}</name><enabled>TRUE</enabled><duration>${dur}</duration>${rateXml(item.media.fps)}<start>${start}</start><end>${end}</end><in>${srcIn}</in><out>${srcOut}</out><file id="${f.id}"/><sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>${link(vId,'video',1,videoIndex)}${link(aId,'audio',1,audioIndex,1)}</clipitem>`;
    }else{
      const id=`g-${videoIndex}`,name=item.type==='voice'?'ДИКТОР':'ГРАФИКА',color=item.type==='voice'?[36,50,42]:[73,54,34];
      video+=`<generatoritem id="${id}"><name>${name}</name><duration>${item.durationFrames}</duration>${rate}<enabled>TRUE</enabled><in>0</in><out>${item.durationFrames}</out><start>${start}</start><end>${end}</end>${matte(name,...color)}</generatoritem>`;
    }
    record=end;
  }
  const videoFormat=`<format><samplecharacteristics>${rate}<width>1920</width><height>1080</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>`;
  const audioFormat='<numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>24</depth><samplerate>48000</samplerate></samplecharacteristics></format><outputs><group><index>1</index><numchannels>2</numchannels><downmix>0</downmix><channel><index>1</index></channel><channel><index>2</index></channel></group></outputs>';
  const xml=`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="5"><sequence id="sequence-1"><name>${esc(title)}</name><duration>${compiled.totalFrames}</duration>${rate}<timecode>${rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode><media><video>${videoFormat}<track>${video}</track></video><audio>${audioFormat}<track currentExplodedTrackIndex="0" totalExplodedTrackCount="1" premiereTrackType="Stereo">${audio}</track></audio></media></sequence></xmeml>`;
  return xml;
}
export function parseCsv(text){const rows=[];let row=[],cell='',quoted=false;const s=String(text).replace(/^\uFEFF/,'');for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'&&s[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"')quoted=true;else if(c===','){row.push(cell);cell='';}else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell='';}else if(c!=='\r')cell+=c;}row.push(cell);if(row.some(v=>v!==''))rows.push(row);if(!rows.length)return[];const headers=rows.shift().map(v=>v.trim().toLowerCase());return rows.filter(r=>r.some(v=>v!=='')).map(r=>Object.fromEntries(headers.map((h,i)=>{const key=({starttc:'startTc',start_tc:'startTc',таймкод:'startTc',имя:'name',файл:'name',путь:'path',fps:'fps',id:'id'}[h]??h);return [key,key==='fps'?(Number(r[i])||''):r[i]??''];})));}
export function rowsToCsv(rows){const headers=['id','name','path','fps','startTc'];const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';return [headers.join(','),...rows.map(r=>headers.map(h=>quote(r[h])).join(','))].join('\r\n');}
