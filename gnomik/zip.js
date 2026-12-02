// Based on LAB Search's bounded, STORE-only ZIP32 reader (index.html, openZip/manifest).
// Compressed entries and ZIP64 are rejected; cartridge records do not need media extraction.
const te=new TextDecoder('utf-8',{fatal:true});
const need=(v,m)=>{if(!v)throw Error(m)};
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0});
function crc32(a){let c=0xffffffff;for(const b of a)c=(c>>>8)^crcTable[(c^b)&255];return(c^0xffffffff)>>>0}
async function readPack(file){
 need(file.size>=22&&file.size<=2_000_000_000,'Размер картриджа не поддерживается');
 const tail=new DataView(await file.slice(file.size-22).arrayBuffer());need(tail.getUint32(0,true)===0x06054b50&&tail.getUint16(20,true)===0,'Нужен обычный ZIP32 без комментария');
 const count=tail.getUint16(10,true),len=tail.getUint32(12,true),start=tail.getUint32(16,true);need(count>0&&count<=10001&&len<=2_000_000&&start+len===file.size-22,'Повреждён ZIP-каталог');
 const d=new DataView(await file.slice(start,start+len).arrayBuffer()),entries=new Map();let i=0;
 for(let k=0;k<count;k++){need(i+46<=len&&d.getUint32(i,true)===0x02014b50,'Повреждён ZIP-каталог');const flags=d.getUint16(i+8,true),method=d.getUint16(i+10,true),crc=d.getUint32(i+16,true),size=d.getUint32(i+24,true),n=d.getUint16(i+28,true),extra=d.getUint16(i+30,true),comment=d.getUint16(i+32,true),off=d.getUint32(i+42,true);need((flags&~0x800)===0&&method===0&&d.getUint32(i+20,true)===size&&extra===0&&off+30<=start&&i+46+n+comment<=len,'Картридж сжато упакован или содержит неподдерживаемые записи');const name=te.decode(new Uint8Array(d.buffer,i+46,n));need((name==='manifest.json'||/^media\/[A-Za-z0-9_-]+\.(mp4|webm|wav|mp3|ogg)$/.test(name))&&!entries.has(name),'Недопустимое имя в ZIP');need(size<=(name==='manifest.json'?8_000_000:32_000_000),'Слишком большая запись');entries.set(name,{name,flags,crc,size,off});i+=46+n+comment}
 need(i===len&&entries.has('manifest.json'),'Нет manifest.json');const ranges=[];
 for(const e of entries.values()){const hbuf=await file.slice(e.off,e.off+30+e.name.length).arrayBuffer(),h=new DataView(hbuf);need(h.getUint32(0,true)===0x04034b50&&h.getUint16(6,true)===e.flags&&h.getUint16(8,true)===0&&h.getUint32(14,true)===e.crc&&h.getUint32(18,true)===e.size&&h.getUint32(22,true)===e.size&&h.getUint16(26,true)===e.name.length&&h.getUint16(28,true)===0,'Неверный ZIP-заголовок');e.begin=e.off+30+e.name.length;need(e.begin+e.size<=start&&te.decode(new Uint8Array(hbuf,30,e.name.length))===e.name,'Запись выходит за границы');ranges.push([e.off,e.begin+e.size])}
 ranges.sort((a,b)=>a[0]-b[0]);for(let j=1;j<ranges.length;j++)need(ranges[j][0]>=ranges[j-1][1],'ZIP-записи пересекаются');
 const entry=entries.get('manifest.json'),raw=await file.slice(entry.begin,entry.begin+entry.size).arrayBuffer();need(crc32(new Uint8Array(raw))===entry.crc,'CRC manifest.json не совпадает');
 const m=JSON.parse(te.decode(raw));validateManifest(m,entries);
 for(const [path,d]of Object.entries(m.media)){const e=entries.get(path),bytes=await file.slice(e.begin,e.begin+e.size).arrayBuffer();need(crc32(new Uint8Array(bytes))===e.crc,'CRC не совпадает: '+path);const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');need(digest===d.sha256,'SHA-256 не совпадает: '+path)}
 const source=m.sources[0];need(source,'Нет исходника');
 const rows=m.records.filter(r=>r.kind==='speech'&&r.source_id===source.id).map(r=>({id:r.id,sourceId:r.source_id,inPts:r.in_pts,outPts:r.out_pts,text:r.text,kind:r.kind}));
 return {title:m.title,version:String(m.version??m.material_version??m.schema_version),sourceId:source.dalet_id??source.material_id??source.id,durationPts:source.duration_pts,timeBase:source.time_base,rows};
}
function matchesMaterialId(pack,id){return !!pack&&String(id).trim()!==''&&[pack.sourceId,pack.daletId].some(v=>v!==undefined&&v!==null&&String(v)===String(id).trim())}
function validateManifest(m,entries){
 const str=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n&&!/[\uD800-\uDFFF]/u.test(s),int=n=>Number.isSafeInteger(n)&&n>=0;
 need(m&&m.schema_version==='0.1.0'&&str(m.title,200)&&Array.isArray(m.sources)&&m.sources.length>0&&m.sources.length<=1000&&Array.isArray(m.records)&&m.records.length<=100000,'Схема картриджа не поддерживается');
 const ids=new Map(),seen=new Set();for(const s of m.sources){need(s&&str(s.id,100)&&!ids.has(s.id)&&str(s.name,500)&&Array.isArray(s.time_base)&&s.time_base.length===2&&s.time_base.every(x=>int(x)&&x>0)&&int(s.duration_pts)&&s.duration_pts>0,'Неверный исходник');ids.set(s.id,s)}
 const media=m.media;need(media&&typeof media==='object'&&!Array.isArray(media)&&Object.keys(media).length===entries.size-1,'Неверный список медиа');const mime={mp4:'video/mp4',webm:'video/webm',wav:'audio/wav',mp3:'audio/mpeg',ogg:'audio/ogg'};
 for(const [p,d]of Object.entries(media)){need(p!=='manifest.json'&&entries.has(p)&&d&&d.mime===mime[p.split('.').pop()]&&int(d.size)&&d.size>0&&d.size===entries.get(p).size&&typeof d.sha256==='string'&&/^[a-f0-9]{64}$/.test(d.sha256),'Неверные медиа-метаданные')}
 for(const r of m.records){need(r&&str(r.id,100)&&!seen.has(r.id)&&ids.has(r.source_id)&&['speech','visual','sound'].includes(r.kind)&&int(r.in_pts)&&int(r.out_pts)&&r.in_pts<r.out_pts&&r.out_pts<=ids.get(r.source_id).duration_pts&&str(r.text,4000)&&(!('tags'in r)||(Array.isArray(r.tags)&&r.tags.length<=100&&r.tags.every(t=>str(t,200))))&&(!('preview'in r)||(typeof r.preview==='string'&&Object.hasOwn(media,r.preview))),'Неверная запись');seen.add(r.id)}
}
