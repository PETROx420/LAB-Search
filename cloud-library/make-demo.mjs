import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const root=path.resolve(process.argv[2]||'./demo-data');
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0});
const crc32=b=>{let c=0xffffffff;for(const x of b)c=(c>>>8)^table[(c^x)&255];return(c^0xffffffff)>>>0};
function zipOne(name,data){const n=Buffer.from(name),crc=crc32(data),local=Buffer.alloc(30+n.length+data.length);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(n.length,26);n.copy(local,30);data.copy(local,30+n.length);const central=Buffer.alloc(46+n.length);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(n.length,28);n.copy(central,46);const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(local.length,16);return Buffer.concat([local,central,end])}
const samples=[
 {id:'DEMO-FILM-001',title:'Тестовый фильм: Лесной сигнал',type:'film',variants:['TEXT','AUDIO']},
 {id:'DEMO-SER-001-S01E01',title:'Соседи по орбите · серия 1',type:'series',series_id:'DEMO-SER-001',series_title:'Соседи по орбите',season:1,episode:1,variants:['TEXT','FULL']},
 {id:'DEMO-SER-001-S01E02',title:'Соседи по орбите · серия 2',type:'series',series_id:'DEMO-SER-001',series_title:'Соседи по орбите',season:1,episode:2,variants:['TEXT']},
 {id:'DEMO-SER-001-S02E01',title:'Соседи по орбите · серия 1',type:'series',series_id:'DEMO-SER-001',series_title:'Соседи по орбите',season:2,episode:1,variants:['TEXT','AUDIO']},
 {id:'DEMO-PROG-001',title:'Минуты до эфира',type:'program',variants:['TEXT','AUDIO','FULL']}
];
const items=[];
for(const sample of samples){const item={id:sample.id,title:sample.title,type:sample.type};for(const k of ['series_id','series_title','season','episode'])if(sample[k]!==undefined)item[k]=sample[k];item.variants={};for(const variant of sample.variants){const m={schema_version:'0.1.0',title:sample.title,sources:[{id:'src1',name:'Демо_Источник.wav',time_base:[1,25],duration_pts:250}],records:[{id:'r1',source_id:'src1',kind:'speech',in_pts:25,out_pts:100,text:'Это синтетическая реплика для проверки облачной библиотеки.'}],media:{}};const bytes=zipOne('manifest.json',Buffer.from(JSON.stringify(m)));const name=`${variant}.labpack`,rel=path.posix.join('objects',sample.id,name),dest=path.join(root,...rel.split('/'));await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,bytes);item.variants[variant]={object:rel,size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),version:'demo-1'};}items.push(item)}
await fs.writeFile(path.join(root,'catalog.json'),JSON.stringify({version:1,items},null,2)+'\n');console.log(`Created ${items.length} synthetic materials at ${root}`);
