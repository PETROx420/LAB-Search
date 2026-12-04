'use strict';
(()=>{const $=s=>document.getElementById(s),a=globalThis.AKA,items=new Map();let busy=false,errors=[];
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function render(){
 const list=$('list'),titles=a.orderedTitles([...items.values()]);list.replaceChildren();list.classList.toggle('hidden',!titles.length);
 let count=0;for(const t of titles){count+=t.speech.length;const el=node('div',undefined,'item'),name=node('div',undefined,'item-name');name.append(node('strong',t.label),node('span',(t.id?'ID '+t.id+' · ':'')+t.duration+' · '+t.speech.length+' реплик','meta'));const b=node('button','×','remove');b.type='button';b.disabled=busy;b.setAttribute('aria-label','Удалить '+t.label);b.onclick=()=>{items.delete(t.signature);render()};el.append(name,b);list.append(el)}
 $('summary').textContent=titles.length+' материалов · '+count.toLocaleString('ru-RU')+' реплик';
 $('errors').textContent=errors.join('\n');$('clear').disabled=busy||(!titles.length&&!errors.length);$('export').disabled=busy||!titles.length;$('pick').disabled=$('folderPick').disabled=busy;
 document.querySelectorAll('input[name=mode]').forEach(x=>x.disabled=busy);
}
async function importFiles(input){
 if(busy)return;
 const files=Array.from(input).filter(f=>/\.labpack$/i.test(f.name));
 if(!files.length){$('status').textContent='Выбери файлы .labpack';return}
 busy=true;render();let added=0,dupes=0,empty=0;let rows=0,chars=0;
 for(const t of items.values()){rows+=t.speech.length;chars+=t.chars}
 try{
 for(const [i,f] of files.entries()){
 $('status').textContent='Читаю '+(i+1)+'/'+files.length+' · '+f.name;
 try{
 const result=await a.readTitles(f);empty+=result.empty;
 for(const t of result.titles){
 if(items.has(t.signature)){dupes++;continue}
 if(items.size>=1000||rows+t.speech.length>200000||chars+t.chars>20000000)throw Error('Лимит сессии: экспортируйте текущую подборку отдельно');
 items.set(t.signature,t);rows+=t.speech.length;chars+=t.chars;added++;
 }
 }catch(e){errors.push(f.name+': '+e.message)}
 }
 $('status').textContent='Добавлено: '+added+' · дубли: '+dupes+' · без речи: '+empty+(errors.length?' · проверь замечания':'');
 }finally{busy=false;render()}
}
function download(blob,name){const url=URL.createObjectURL(blob),link=node('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
$('pick').onclick=()=>$('files').click();$('folderPick').onclick=()=>$('folder').click();
for(const id of ['files','folder'])$(id).onchange=e=>{const f=Array.from(e.target.files);e.target.value='';importFiles(f)};
document.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();$('drop').classList.add('active')}});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').classList.remove('active')});
document.addEventListener('drop',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();$('drop').classList.remove('active');importFiles(e.dataTransfer.files)}});
$('clear').onclick=()=>{items.clear();errors=[];$('status').textContent='Готов к импорту';render()};
$('export').onclick=async()=>{if(busy||!items.size)return;busy=true;render();try{const titles=a.orderedTitles([...items.values()]);$('status').textContent='Собираю Word…';await new Promise(r=>setTimeout(r,25));const many=document.querySelector('input[name=mode]:checked').value==='many';
 if(many&&titles.length>1){const blob=await a.separateBlob(titles,(i,n)=>{$('status').textContent='Документы '+i+'/'+n});download(blob,'АКА_Расшифровки.zip')}
 else{const name=titles.length===1?a.safeName(titles[0])+'.docx':'АКА_Расшифровки.docx';download(a.docBlob(titles),name)}
 $('status').textContent='Готово · файл отправлен в загрузки браузера';
 }catch(e){$('status').textContent='Экспорт не удался: '+e.message}finally{busy=false;render()}};
render();
})();