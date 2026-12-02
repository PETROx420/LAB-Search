import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_FILE = 2_000_000_000, MAX_DIR = 2_000_000, MAX_ENTRIES = 10001;
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0); return n>>>0; });
const crc32 = b => { let c=0xffffffff; for(const x of b)c=(c>>>8)^crcTable[(c^x)&255]; return (c^0xffffffff)>>>0; };
const fail = msg => { throw new Error(msg); };
function parsePack(bytes) {
  if (bytes.length < 22 || bytes.length > MAX_FILE) fail('Invalid file size');
  const tail = bytes.length - 22, e = bytes.readUInt32LE(tail), count=bytes.readUInt16LE(tail+10), dirLen=bytes.readUInt32LE(tail+12), dirStart=bytes.readUInt32LE(tail+16);
  if (e!==0x06054b50 || bytes.readUInt16LE(tail+20)!==0 || bytes.readUInt16LE(tail+4)!==0 || bytes.readUInt16LE(tail+6)!==0 || bytes.readUInt16LE(tail+8)!==count || count<1 || count>MAX_ENTRIES || dirLen>MAX_DIR || dirStart+dirLen!==tail) fail('Invalid ZIP32 central directory');
  const entries=new Map(); let p=dirStart;
  for(let i=0;i<count;i++) {
    if(p+46>tail || bytes.readUInt32LE(p)!==0x02014b50) fail('Damaged central directory');
    const flags=bytes.readUInt16LE(p+8), method=bytes.readUInt16LE(p+10), crc=bytes.readUInt32LE(p+16), compressed=bytes.readUInt32LE(p+20), size=bytes.readUInt32LE(p+24), n=bytes.readUInt16LE(p+28), extra=bytes.readUInt16LE(p+30), comment=bytes.readUInt16LE(p+32), offset=bytes.readUInt32LE(p+42);
    if((flags&~0x800)!==0 || method!==0 || compressed!==size || extra!==0 || bytes.readUInt16LE(p+34)!==0 || p+46+n+comment>tail) fail('Unsupported ZIP features');
    const name=bytes.subarray(p+46,p+46+n).toString('utf8');
    if(!['manifest.json'].includes(name) && !/^media\/[A-Za-z0-9_-]+\.(mp4|webm|wav|mp3|ogg)$/.test(name)) fail('Invalid entry path');
    if(entries.has(name) || size>(name==='manifest.json'?8_000_000:32_000_000) || offset+30>dirStart) fail('Invalid or duplicate entry');
    if(bytes.readUInt32LE(offset)!==0x04034b50) fail('Invalid local header');
    const ln=bytes.readUInt16LE(offset+26), le=bytes.readUInt16LE(offset+28), begin=offset+30+ln;
    if(le!==0 || ln!==n || bytes.subarray(offset+30,begin).toString('utf8')!==name || bytes.readUInt16LE(offset+6)!==flags || bytes.readUInt16LE(offset+8)!==0 || bytes.readUInt32LE(offset+14)!==crc || bytes.readUInt32LE(offset+18)!==size || bytes.readUInt32LE(offset+22)!==size || begin+size>dirStart) fail('Invalid local record');
    const data=bytes.subarray(begin,begin+size); if(crc32(data)!==crc) fail('ZIP CRC mismatch');
    entries.set(name,{size,data,crc}); p+=46+n+comment;
  }
  if(p!==tail || !entries.has('manifest.json')) fail('Missing manifest');
  return entries;
}
function validate(manifest, entries, expected) {
  if(!manifest || manifest.schema_version!=='0.1.0' || typeof manifest.title!=='string' || !manifest.title.trim() || manifest.title.length>200 || !Array.isArray(manifest.sources) || !manifest.sources.length || manifest.sources.length>1000 || !Array.isArray(manifest.records) || manifest.records.length>100000 || !manifest.media || typeof manifest.media!=='object' || Array.isArray(manifest.media)) fail('LABPACK schema mismatch');
  const id=String(manifest.id || manifest.material_id || '');
  // LABPACK 0.1.0 has no catalogue ID field. Validate it when present; otherwise
  // the trusted local producer receipt supplies the catalogue association.
  if(id && id!==expected.id) fail('Material ID mismatch');
  if(manifest.material_type && manifest.material_type!==expected.type) fail('Material type mismatch');
  if(manifest.pack_type && manifest.pack_type!==expected.variant) fail('Variant mismatch');
  const ids=new Map();
  for(const src of manifest.sources){if(!src||typeof src.id!=='string'||!src.id||src.id.length>100||ids.has(src.id)||typeof src.name!=='string'||!src.name||src.name.length>500||!Array.isArray(src.time_base)||src.time_base.length!==2||!src.time_base.every(x=>Number.isSafeInteger(x)&&x>0)||!Number.isSafeInteger(src.duration_pts)||src.duration_pts<=0)fail('Invalid source metadata');ids.set(src.id,src)}
  const mime={mp4:'video/mp4',webm:'video/webm',wav:'audio/wav',mp3:'audio/mpeg',ogg:'audio/ogg'};
  for(const [name,meta] of Object.entries(manifest.media)) {
    const item=entries.get(name); if(!item || !meta || item.size!==meta.size || item.size===0 || mime[name.split('.').pop()]!==meta.mime || !/^[a-f0-9]{64}$/.test(meta.sha256)) fail('Media metadata mismatch');
    if(crypto.createHash('sha256').update(item.data).digest('hex')!==meta.sha256) fail('Media SHA-256 mismatch');
  }
  if(Object.keys(manifest.media).length!==entries.size-1) fail('Unlisted archive entry');
  const recordIds=new Set();
  for(const r of manifest.records){const src=ids.get(r?.source_id);if(!r||!src||typeof r.id!=='string'||!r.id||r.id.length>100||recordIds.has(r.id)||!['speech','visual','sound'].includes(r.kind)||!Number.isSafeInteger(r.in_pts)||r.in_pts<0||!Number.isSafeInteger(r.out_pts)||r.out_pts<=r.in_pts||r.out_pts>src.duration_pts||typeof r.text!=='string'||!r.text||r.text.length>4000||(r.tags!==undefined&&(!Array.isArray(r.tags)||r.tags.length>100||r.tags.some(t=>typeof t!=='string'||!t||t.length>200)))||(r.preview!==undefined&&(typeof r.preview!=='string'||!Object.hasOwn(manifest.media,r.preview))))fail('Invalid record');recordIds.add(r.id)}
  return { title:manifest.title, records:manifest.records.length, id };
}
async function publish({ file, root, id, type, variant, version='1.0.0' }) {
  if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id) || !['film','series','program'].includes(type) || !['TEXT','AUDIO','FULL'].includes(variant)) fail('Invalid catalogue metadata');
  if(!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))fail('Invalid producer version');
  const bytes=await fs.readFile(file); const entries=parsePack(bytes), manifest=JSON.parse(entries.get('manifest.json').data.toString('utf8'));
  const result=validate(manifest,entries,{id,type,variant});
  const digest=crypto.createHash('sha256').update(bytes).digest('hex'), size=bytes.length;
  const safeRoot=path.resolve(root), object=path.posix.join('objects',id,`${variant}-${digest}.labpack`), dest=path.resolve(safeRoot,object);
  if(!dest.startsWith(safeRoot+path.sep)) fail('Invalid destination');
  const catalogFile=path.join(safeRoot,'catalog.json'); let cat={version:1,items:[]}; try{cat=JSON.parse(await fs.readFile(catalogFile,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  let item=cat.items.find(x=>x.id===id);
  if(!item){item={id,title:result.title,type,variants:{}};cat.items.push(item);}
  if(item.type!==type) fail('Catalogue type mismatch');
  const existing=item.variants?.[variant];
  if(existing?.sha256===digest && existing.size===size) return {id,type,variant,size,sha256:digest,records:result.records,object:existing.object,deduplicated:true};
  await fs.mkdir(path.dirname(dest),{recursive:true});
  const temp=dest+'.part'; await fs.writeFile(temp,bytes,{flag:'wx'}); await fs.rename(temp,dest);
  item.title=result.title; item.variants[variant]={object,size,sha256:digest,version}; cat.version++;
  const tmp=catalogFile+'.part'; await fs.writeFile(tmp,JSON.stringify(cat,null,2)+'\n',{flag:'w'}); await fs.rename(tmp,catalogFile);
  return {id,type,variant,size,sha256:digest,records:result.records,object};
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href) {
  const [file,receiptPath,root]=process.argv.slice(2);
  try {
    if(!file||!receiptPath||!root)fail('Usage: node publish.mjs <labpack> <signed-receipt.json> <staging-root>');
    const secret=process.env.PUBLISH_RECEIPT_SECRET;if(!secret||secret.length<32)fail('PUBLISH_RECEIPT_SECRET is required');
    const receipt=JSON.parse(await fs.readFile(receiptPath,'utf8')),signature=receipt.signature;delete receipt.signature;
    const canonical=value=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'?`{${Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')}}`:JSON.stringify(value);
    const expected=crypto.createHmac('sha256',secret).update(canonical(receipt)).digest('hex');
    if(typeof signature!=='string'||!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))fail('Receipt signature mismatch');
    const bytes=await fs.readFile(file),digest=crypto.createHash('sha256').update(bytes).digest('hex');
    if(receipt.pack_sha256!==digest)fail('Receipt file SHA-256 mismatch');
    console.log(JSON.stringify(await publish({file,root,id:receipt.material_id,type:receipt.type,variant:receipt.variant,version:receipt.version}),null,2));
  }
  catch(e) { console.error(`REJECTED: ${e.message}`); process.exitCode=1; }
}
export { parsePack, validate, publish };
