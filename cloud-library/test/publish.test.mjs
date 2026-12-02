import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { parsePack, publish } from '../publish.mjs';

const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0});
function crc32(b){let c=0xffffffff;for(const x of b)c=(c>>>8)^crcTable[(c^x)&255];return(c^0xffffffff)>>>0}
function pack(manifest){
 const name=Buffer.from('manifest.json'), data=Buffer.from(JSON.stringify(manifest)), crc=crc32(data),local=Buffer.alloc(30+name.length+data.length);
 local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);name.copy(local,30);data.copy(local,30+name.length);
 const central=Buffer.alloc(46+name.length);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);name.copy(central,46);
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(local.length,16);return Buffer.concat([local,central,end]);
}
const base={schema_version:'0.1.0',title:'Синтетический тест',sources:[{id:'src1',name:'test.wav',time_base:[1,25],duration_pts:25}],records:[],media:{}};
test('accepts valid synthetic LABPACK and verifies CRC',()=>assert.equal(parsePack(pack(base)).get('manifest.json').size,Buffer.byteLength(JSON.stringify(base))));
test('rejects damaged bytes',()=>{const b=pack(base);b[30+Buffer.byteLength('manifest.json')+3]^=1;assert.throws(()=>parsePack(b),/CRC/)});
test('publishes metadata, digest, deduplicates and rejects type mismatch',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'absearch-library-'));
 try{
  const file=path.join(root,'synthetic.labpack'), bytes=pack(base);await fs.writeFile(file,bytes);
  const first=await publish({file,root:path.join(root,'store'),id:'SYNTH-01',type:'film',variant:'TEXT'});
  assert.equal(first.size,bytes.length);assert.equal(first.sha256,crypto.createHash('sha256').update(bytes).digest('hex'));
  const again=await publish({file,root:path.join(root,'store'),id:'SYNTH-01',type:'film',variant:'TEXT'});assert.equal(again.deduplicated,true);
  await assert.rejects(()=>publish({file,root:path.join(root,'store'),id:'SYNTH-01',type:'series',variant:'TEXT'}),/Catalogue type mismatch/);
  const catalog=JSON.parse(await fs.readFile(path.join(root,'store','catalog.json'),'utf8'));assert.equal(catalog.items.length,1);
 } finally { await fs.rm(root,{recursive:true,force:true}); }
});
