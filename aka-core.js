// Reused ABSEARCH main index.html blob a48000ccbae85a4c9879cfc5506cc38a6560acba: ZIP32, manifest, timestamp, XML escaping and ZIP writer.
const LIMIT=2_000_000_000, MAX_ENTRIES=10001, MAX_DIR=2_000_000;
const decoder=new TextDecoder('utf-8',{fatal:true});
function check(ok,msg){if(!ok)throw new Error(msg)}
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=(c>>>8)^crcTable[(c^b)&255];return (c^0xffffffff)>>>0}
// Reader created outside the parser scope: never retains directory buffers or local header batches.
function zipReader(file,entries){
 let closed=false;
 return {entries,async read(name){check(!closed,'Картридж закрыт');const e=entries.get(name);check(e,'Нет записи');const data=await file.slice(e.begin,e.begin+e.size).arrayBuffer();check(!closed,'Картридж закрыт');check(crc32(new Uint8Array(data))===e.crc,'Контрольная сумма не совпадает');return data},close(){closed=true;file=null;entries.clear()}}
}
async function openZip(file,signal){
 const abort=()=>check(!signal?.aborted,'Открытие отменено');abort();
 check(file.size>=22&&file.size<=LIMIT,'Размер картриджа не поддерживается (макс. 2 ГБ)');
 const tail=new DataView(await file.slice(file.size-22).arrayBuffer());
 check(tail.getUint32(0,true)===0x06054b50&&tail.getUint16(20,true)===0,'Неверный ZIP32 / ZIP64 пока не поддерживается');
 const count=tail.getUint16(10,true), len=tail.getUint32(12,true), start=tail.getUint32(16,true);
 check(tail.getUint16(4,true)===0&&tail.getUint16(6,true)===0&&tail.getUint16(8,true)===count&&count>0&&count<=MAX_ENTRIES&&len<=MAX_DIR&&start+len===file.size-22,'Неверный каталог ZIP');
 const dir=new DataView(await file.slice(start,start+len).arrayBuffer()),entries=new Map();let i=0;
 for(let k=0;k<count;k++){
  check(i+46<=len&&dir.getUint32(i,true)===0x02014b50,'Повреждён каталог');
  const flags=dir.getUint16(i+8,true),method=dir.getUint16(i+10,true),crc=dir.getUint32(i+16,true),compressed=dir.getUint32(i+20,true),size=dir.getUint32(i+24,true),n=dir.getUint16(i+28,true),extra=dir.getUint16(i+30,true),comment=dir.getUint16(i+32,true),offset=dir.getUint32(i+42,true);
  check((flags&~0x800)===0&&method===0&&compressed===size&&dir.getUint16(i+34,true)===0&&extra===0&&i+46+n+comment<=len&&offset+30<=start,'Неподдерживаемая запись ZIP');
  const name=decoder.decode(new Uint8Array(dir.buffer,i+46,n));
  check((name==='manifest.json'||/^media\/[A-Za-z0-9_-]+\.(mp4|webm|wav|mp3|ogg)$/.test(name))&&!entries.has(name),'Недопустимый путь');
  check(size<=(name==='manifest.json'?8_000_000:32_000_000),'Слишком большая запись');
  entries.set(name,{name,flags,crc,size,offset});i+=46+n+comment;
 }
 check(i===len&&entries.has('manifest.json'),'Нет манифеста');
 const ranges=[],list=Array.from(entries.values());
 // Read only local headers, in bounded batches. Never read intervening media data.
 for(let batch=0;batch<list.length;batch+=32){abort();
  await Promise.all(list.slice(batch,batch+32).map(async e=>{
   const nExpected=e.name.length; // allowed names are ASCII
   check(nExpected<=256&&e.offset+30+nExpected<=start,'Запись вне архива');
   const raw=await file.slice(e.offset,e.offset+30+nExpected).arrayBuffer(),h=new DataView(raw);
   check(h.getUint32(0,true)===0x04034b50&&h.getUint16(6,true)===e.flags&&h.getUint16(8,true)===0&&h.getUint32(14,true)===e.crc&&h.getUint32(18,true)===e.size&&h.getUint32(22,true)===e.size,'Неверный заголовок');
   const n=h.getUint16(26,true),extra=h.getUint16(28,true);check(extra===0&&n===nExpected,'Неверное имя');
   e.begin=e.offset+30+n;check(e.begin+e.size<=start,'Запись вне архива');
   check(decoder.decode(new Uint8Array(raw,30,n))===e.name,'Несовпадение имени');ranges.push([e.offset,e.begin+e.size]);
  }));
 }
 ranges.sort((a,b)=>a[0]-b[0]);for(let j=1;j<ranges.length;j++)check(ranges[j][0]>=ranges[j-1][1],'Перекрывающиеся записи');
 abort();return zipReader(file,entries);
}

const integer=n=>Number.isSafeInteger(n)&&n>=0, str=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n&&!/[\uD800-\uDFFF]/u.test(s);
function manifest(m,zip){
 check(m&&m.schema_version==='0.1.0'&&str(m.title,200)&&Array.isArray(m.sources)&&m.sources.length>0&&m.sources.length<=1000&&Array.isArray(m.records)&&m.records.length<=100000,'Неверная схема');
 const ids=new Map(),seen=new Set();for(const s of m.sources){check(s&&str(s.id,100)&&!ids.has(s.id)&&str(s.name,500)&&Array.isArray(s.time_base)&&s.time_base.length===2&&s.time_base.every(x=>integer(x)&&x>0)&&integer(s.duration_pts)&&s.duration_pts>0,'Неверный исходник');ids.set(s.id,s)}
 const media=m.media;check(media&&typeof media==='object'&&!Array.isArray(media)&&Object.keys(media).length===zip.entries.size-1,'Неверный список медиа');
 const mime={mp4:'video/mp4',webm:'video/webm',wav:'audio/wav',mp3:'audio/mpeg',ogg:'audio/ogg'};
 for(const [p,d] of Object.entries(media)){check(p!=='manifest.json'&&zip.entries.has(p)&&d&&d.mime===mime[p.split('.').pop()]&&integer(d.size)&&d.size>0&&d.size===zip.entries.get(p).size&&typeof d.sha256==='string'&&/^[a-f0-9]{64}$/.test(d.sha256),'Неверные медиа')}
 for(const r of m.records){check(r&&str(r.id,100)&&!seen.has(r.id)&&ids.has(r.source_id)&&['speech','visual','sound'].includes(r.kind)&&integer(r.in_pts)&&integer(r.out_pts)&&r.in_pts<r.out_pts&&r.out_pts<=ids.get(r.source_id).duration_pts&&str(r.text,4000)&&(!('tags' in r)||(Array.isArray(r.tags)&&r.tags.length<=100&&r.tags.every(t=>str(t,200))))&&(!('preview' in r)||(typeof r.preview==='string'&&Object.hasOwn(media,r.preview))),'Неверный результат');seen.add(r.id)}
 return ids;
}
function stamp(pts,s){const [num,den]=s.time_base.map(BigInt);const ms=(BigInt(pts)*num*2000n+den)/(den*2n);return [ms/3600000n,ms/60000n%60n,ms/1000n%60n].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(ms%1000n).padStart(3,'0')}

function xmlText(v){return String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'\ufffd').replace(/[\uD800-\uDFFF]/gu,'\ufffd').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]))}
const noteEncoder=new TextEncoder();
function zipStore(parts){
 const chunks=[],central=[];let offset=0,dirSize=0;
 const u16=(v,i,x)=>v.setUint16(i,x,true),u32=(v,i,x)=>v.setUint32(i,x,true);
 for(const [name,value] of parts){
  const n=noteEncoder.encode(name),data=typeof value==='string'?noteEncoder.encode(value):value,crc=crc32(data);
  const local=new Uint8Array(30+n.length),v=new DataView(local.buffer);u32(v,0,0x04034b50);u16(v,4,20);u16(v,6,0x800);u16(v,12,33);u32(v,14,crc);u32(v,18,data.length);u32(v,22,data.length);u16(v,26,n.length);local.set(n,30);
  const c=new Uint8Array(46+n.length),d=new DataView(c.buffer);u32(d,0,0x02014b50);u16(d,4,20);u16(d,6,20);u16(d,8,0x800);u16(d,14,33);u32(d,16,crc);u32(d,20,data.length);u32(d,24,data.length);u16(d,28,n.length);u32(d,42,offset);c.set(n,46);
  chunks.push(local,data);central.push(c);offset+=local.length+data.length;dirSize+=c.length
 }
 const tail=new Uint8Array(22),t=new DataView(tail.buffer);u32(t,0,0x06054b50);u16(t,8,parts.length);u16(t,10,parts.length);u32(t,12,dirSize);u32(t,16,offset);
 return [...chunks,...central,tail]
}

const AKA_NS='http://schemas.openxmlformats.org/';
const AKA_XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const akaSort=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
const akaBase=s=>s.split(/[\\/]/).pop().replace(/\.[A-Za-z0-9]{1,6}$/,'').replace(/_LAB$/i,'');
function sourceMeta(s){
 const base=akaBase(s.name),match=base.match(/^(\d+)[_ ]+(.+)$/);
 const explicit=String(s.dalet_id??s.material_id??'');
 const id=/^\d+$/.test(explicit)?explicit:match?.[1]||'';
 const title=(match?.[2]||base).trim()||s.name;
 return {id,title,sourceName:s.name,group:id?'id:'+id:'name:'+base.normalize('NFKC').toLowerCase(),duration:stamp(s.duration_pts,s)};
}
async function digestText(s){
 const buf=await crypto.subtle.digest('SHA-256',noteEncoder.encode(s));
 return Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('');
}
async function readTitles(file){
 const zip=await openZip(file);
 try{
  const m=JSON.parse(decoder.decode(await zip.read('manifest.json')));
  const ids=manifest(m,zip), buckets=new Map([...ids.keys()].map(k=>[k,[]]));
  for(const r of m.records)if(r.kind==='speech')buckets.get(r.source_id).push(r);
  const out=[];
  for(const source of m.sources){
   const rows=buckets.get(source.id).sort((a,b)=>a.in_pts-b.in_pts||a.out_pts-b.out_pts||a.id.localeCompare(b.id));
   if(!rows.length)continue;
   const meta=sourceMeta(source),speech=rows.map(r=>({in:stamp(r.in_pts,source),out:stamp(r.out_pts,source),text:r.text}));
   const signature=await digestText(JSON.stringify([meta.group,source.duration_pts,source.time_base,rows.map(r=>[r.in_pts,r.out_pts,r.text])]));
   out.push({...meta,signature,speech,origin:file.name||'LABPACK',chars:speech.reduce((n,r)=>n+r.text.length,0)});
  }
  return {titles:out,empty:m.sources.length-out.length};
 }finally{zip.close()}
}
function orderedTitles(list){
 const totals=new Map(),seq=new Map();
 for(const t of list)totals.set(t.group,(totals.get(t.group)||0)+1);
 return [...list].sort((a,b)=>akaSort.compare(a.title,b.title)||akaSort.compare(a.id,b.id)).map(t=>{
  const n=(seq.get(t.group)||0)+1;seq.set(t.group,n);
  return {...t,label:t.title+(totals.get(t.group)>1?' · версия '+n:'')};
 });
}
function akaRun(v){
 return String(v).replace(/\r\n?/g,'\n').split(/(\n|\t)/).map(s=>s==='\n'?'<w:br/>':s==='\t'?'<w:tab/>':'<w:t xml:space="preserve">'+xmlText(s)+'</w:t>').join('');
}
function akaP(v,style='Normal',options=''){
 return '<w:p><w:pPr><w:pStyle w:val="'+style+'"/>'+options+'</w:pPr><w:r>'+akaRun(v)+'</w:r></w:p>';
}
function akaHeading(t,i,breakBefore){
 return '<w:p><w:pPr><w:pStyle w:val="Heading1"/>'+(breakBefore?'<w:pageBreakBefore/>':'')+'</w:pPr><w:bookmarkStart w:id="'+i+'" w:name="title_'+i+'"/><w:r>'+akaRun(t.label||t.title)+'</w:r><w:bookmarkEnd w:id="'+i+'"/></w:p>';
}
function akaStyles(){
 const style=(id,name,p,r,base='Normal')=>'<w:style w:type="paragraph" w:styleId="'+id+'"><w:name w:val="'+name+'"/>'+(id==='Normal'?'':'<w:basedOn w:val="'+base+'"/>')+'<w:pPr>'+p+'</w:pPr><w:rPr>'+r+'</w:rPr></w:style>';
 return AKA_XML+'<w:styles xmlns:w="'+AKA_NS+'wordprocessingml/2006/main">'+
 '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="ru-RU"/></w:rPr></w:rPrDefault></w:docDefaults>'+
 style('Normal','Normal','<w:spacing w:after="120" w:line="276" w:lineRule="auto"/>','<w:color w:val="202620"/>')+
 style('Heading1','heading 1','<w:keepNext/><w:keepLines/><w:spacing w:before="120" w:after="180"/><w:outlineLvl w:val="0"/>','<w:b/><w:sz w:val="38"/><w:color w:val="204D3B"/>')+
 style('Meta','Source metadata','<w:keepNext/><w:spacing w:after="240"/>','<w:sz w:val="19"/><w:color w:val="65716A"/>')+
 style('Timecode','Timecode','<w:keepNext/><w:spacing w:before="120" w:after="30"/>','<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:b/><w:sz w:val="19"/><w:color w:val="35634C"/>')+
 style('Contents','Contents','<w:spacing w:after="100"/>','<w:sz w:val="22"/><w:color w:val="204D3B"/>')+'</w:styles>';
}
function docParts(titles,contents=titles.length>1){
 check(titles.length>0,'Нет реплик для экспорта');
 const body=[];
 if(contents){
  body.push(akaP('Расшифровки','Heading1'),akaP('Оглавление · '+titles.length+' материалов','Meta'));
  for(const [i,t] of titles.entries()){
   body.push('<w:p><w:pPr><w:pStyle w:val="Contents"/></w:pPr><w:hyperlink w:anchor="title_'+(i+1)+'" w:history="1"><w:r><w:rPr><w:color w:val="204D3B"/><w:u w:val="single"/></w:rPr>'+akaRun((i+1)+'. '+(t.label||t.title)+(t.id?' · ID '+t.id:''))+'</w:r></w:hyperlink></w:p>');
  }
 }
 for(const [i,t] of titles.entries()){
  body.push(akaHeading(t,i+1,contents||i>0));
  body.push(akaP((t.id?'ID '+t.id+' · ':'')+t.duration+' · '+t.speech.length+' реплик','Meta'));
  if(t.label!==t.title && t.label)body.push(akaP('Источник: '+t.sourceName,'Meta'));
  for(const r of t.speech)body.push(akaP(r.in+' → '+r.out,'Timecode'),akaP(r.text));
 }
 return [
 ['[Content_Types].xml',AKA_XML+'<Types xmlns="'+AKA_NS+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
 ['_rels/.rels',AKA_XML+'<Relationships xmlns="'+AKA_NS+'package/2006/relationships"><Relationship Id="rId1" Type="'+AKA_NS+'officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
 ['word/document.xml',AKA_XML+'<w:document xmlns:w="'+AKA_NS+'wordprocessingml/2006/main"><w:body>'+body.join('')+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>'],
 ['word/styles.xml',akaStyles()],
 ['word/_rels/document.xml.rels',AKA_XML+'<Relationships xmlns="'+AKA_NS+'package/2006/relationships"><Relationship Id="rId1" Type="'+AKA_NS+'officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>']
 ];
}
function docBlob(titles,contents=titles.length>1){return new Blob(zipStore(docParts(titles,contents)),{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})}
function safeName(t){
 const s=((t.id?t.id+'_':'')+(t.label||t.title)).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[ .]+$/,'').slice(0,120).trim();
 return s&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(s)?s:'Материал_'+(t.id||'без_ID');
}
async function separateBlob(titles,progress=()=>{}){
 const parts=[],used=new Set();
 for(const [i,t] of titles.entries()){
  let name=safeName(t),candidate=name+'.docx',j=2;
  while(used.has(candidate.toLowerCase()))candidate=name+'_'+j+++'.docx';
  used.add(candidate.toLowerCase());
  parts.push([candidate,new Uint8Array(await docBlob([t],false).arrayBuffer())]);progress(i+1,titles.length);
 }
 return new Blob(zipStore(parts),{type:'application/zip'});
}
globalThis.AKA=Object.freeze({readTitles,orderedTitles,docBlob,separateBlob,stamp,zipStore,sourceMeta,safeName});
