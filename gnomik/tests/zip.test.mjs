import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const source=await readFile(new URL('../zip.js',import.meta.url),'utf8');
const ctx=vm.createContext({TextDecoder,Uint8Array,Uint32Array,DataView,Map,Set,Object,Array,Number,String,JSON,Math,RegExp,Error,Blob,crypto:webcrypto});
vm.runInContext(source,ctx);
const crc32=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0};
const u16=n=>[n&255,n>>>8&255],u32=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24&255];
function fixture(){const manifest={schema_version:'0.1.0',title:'Синтетический тест',version:'v3',sources:[{id:'DAL-7',name:'Тест.mov',time_base:[1,1000],duration_pts:16000}],records:[{id:'r1',source_id:'DAL-7',kind:'speech',in_pts:0,out_pts:2400,text:'Первая реплика'},{id:'r2',source_id:'DAL-7',kind:'speech',in_pts:4200,out_pts:6800,text:'Вторая реплика'},{id:'r3',source_id:'DAL-7',kind:'speech',in_pts:10000,out_pts:13600,text:'Третья реплика'}],media:{}};
 const name=new TextEncoder().encode('manifest.json'),data=new TextEncoder().encode(JSON.stringify(manifest)),crc=crc32(data);
 const local=new Uint8Array([...u32(0x04034b50),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...name,...data]);
 const central=new Uint8Array([...u32(0x02014b50),...u16(20),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(0),...name]);
 const end=new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(1),...u16(1),...u32(central.length),...u32(local.length),...u16(0)]);
 return {manifest,data,bytes:new Uint8Array([...local,...central,...end])}}
test('parses ABSEARCH records and preserves source times with gaps',async()=>{const f=fixture(),p=await ctx.readPack(new Blob([f.bytes]));assert.equal(p.rows.length,3);assert.equal(p.rows[1].inPts-p.rows[0].outPts,1800);assert.equal(p.rows[2].inPts-p.rows[1].outPts,3200);assert.equal(ctx.matchesMaterialId(p,'DAL-7'),true);assert.equal(ctx.matchesMaterialId(p,'wrong'),false)});
test('rejects a damaged manifest CRC',async()=>{const f=fixture();f.bytes[30+'manifest.json'.length+4]^=1;await assert.rejects(()=>ctx.readPack(new Blob([f.bytes])),/CRC manifest\.json/ )});
test('rejects deflated ZIP entries',async()=>{const f=fixture();f.bytes[8]=8;const centralAt=f.bytes.length-22-46-'manifest.json'.length;f.bytes[centralAt+10]=8;await assert.rejects(()=>ctx.readPack(new Blob([f.bytes])),/сжато упакован/ )});
