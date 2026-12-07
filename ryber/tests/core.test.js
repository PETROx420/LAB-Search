import test from 'node:test';import assert from 'node:assert/strict';
import {parseClock,formatClock,estimateVoiceFrames,parseScript,inferAbsearchSourceId,joinMediaPath,importedFilePath,filterAlreadyImportedFiles,compileTimeline,timelineSegments,buildXmeml,parseCsv,rowsToCsv} from '../src/core.js';
const sources=[{id:'A',name:'Тестовый файл.mov',path:'\\\\srv\\медиа\u0020\\Тестовый файл.mov',fps:25,startTc:'01:00:00:00'},{id:'B',name:'second.mp4',path:'D:\\second.mp4',fps:24,startTc:'00:00:01:12'}];
test('timecode conversion is frame precise',()=>{assert.equal(parseClock('01:00:00:00',25),90000);assert.equal(formatClock(90000,25),'01:00:00:00');assert.equal(parseClock('00:00:01:12',24),36);});
test('voice filler duration uses word rate plus exactly two seconds',()=>{assert.equal(estimateVoiceFrames('один два три четыре пять',25,150),100);assert.equal(estimateVoiceFrames('',25,150),0);});
test('scenario order drives timeline and repeated source is allowed',()=>{const b=parseScript('СИНХРОН B — первый\nДИКТОР: раз два три\nСИНХРОН B — повтор');const c=compileTimeline(b,sources,{fps:25,wordsPerMinute:150});assert.deepEqual(c.items.filter(x=>x.type==='sync').map(x=>x.id),['B','B']);assert.equal(c.items[1].durationFrames,80);assert.equal(c.issues.some(x=>x.severity==='error'),false);});
test('visual timeline fills its full width with script-ordered duration ratios and no audio lane',()=>{const blocks=parseScript('СИНХРОН A — первая длинная реплика\nДИКТОР: короткий текст\nЗАМЕТКА: не отображать\nГРАФИКА (2 сек): титр');const compiled=compileTimeline(blocks,sources,{fps:25,wordsPerMinute:150});const segments=timelineSegments(compiled);assert.equal(segments.length,3);assert.equal(segments[0].leftPercent,0);for(let i=1;i<segments.length;i++)assert.ok(Math.abs(segments[i].leftPercent-(segments[i-1].leftPercent+segments[i-1].widthPercent))<1e-9);assert.ok(Math.abs(segments.reduce((sum,x)=>sum+x.widthPercent,0)-100)<1e-9);assert.ok(Math.abs(segments.at(-1).leftPercent+segments.at(-1).widthPercent-100)<1e-9);assert.deepEqual(segments.map(x=>x.type),['sync','voice','graphic']);});
test('ABSEARCH transcript rows are detected automatically and keep source order and timecodes',()=>{const rows=parseScript('(3451643, морис) 00:02:07 - рыжая: ПОРА НАЧИНАТЬ ВАШУ ИСТОРИЮ\n(3451643, морис) 00:02:15 - рыжая: ВАША ИСТОРИЯ...ОНА БУДЕТ ПРО...\n(3451643, морис) 00:04:04 - толпа удивляется\nИСЧЕЗАТЬ');assert.equal(rows.length,3);assert.deepEqual(rows.map(x=>x.id),['3451643','3451643','3451643']);assert.equal(rows[0].sourceTimecode,'00:02:07:00');assert.equal(rows[0].text,'ПОРА НАЧИНАТЬ ВАШУ ИСТОРИЮ');assert.equal(rows[2].text,'толпа удивляется ИСЧЕЗАТЬ');const c=compileTimeline(rows,[{id:'3451643',name:'3481775_Изумительный Морис.mp4',path:'E:\\Source\\Морис.mp4',fps:25,startTc:'00:00:00:00'}]);assert.deepEqual(c.items.map(x=>x.sourceInFrame),[3175,3375,6100]);assert.ok(c.items.every(x=>x.durationFrames>0));assert.equal(c.issues.some(x=>x.severity==='error'),false);});
test('ABSEARCH sync stops before Cyrillic voice, graphics and note headers',()=>{const blocks=parseScript('(123, фильм) 01:02:07 - реплика героя\nГРАФИКА (4 сек): ТИТР\nДИКТОР: Подвод\nЗАМЕТКА: проверить дату');assert.deepEqual(blocks.map(x=>x.type),['sync','graphic','voice','note']);assert.equal(blocks[0].text,'реплика героя');assert.equal(blocks[1].durationSeconds,4);});
test('dropped media id is matched by an unambiguous ABSEARCH source label, never guessed',()=>{const blocks=parseScript('(3451643, морис) 00:02:07 - реплика\n(1234567, другой фильм) 00:00:01 - тест');assert.equal(inferAbsearchSourceId('3481775_Изумительный Морис.mp4',blocks),'3451643');assert.equal(inferAbsearchSourceId('произвольный_файл.mov',blocks),'');const ambiguous=parseScript('(1, морис) 00:00:01 - а\n(2, морис) 00:00:02 - б');assert.equal(inferAbsearchSourceId('Изумительный Морис.mp4',ambiguous),'');});
test('numeric filename ID prefixes map to matching bare-transcript IDs',()=>{const blocks=parseScript('3482022 00:07:41 – Я больше не должен быть единственным, кому известен рецепт.');assert.equal(inferAbsearchSourceId('3482022_Астерикс и тайное зелье.mxf',blocks),'3482022');assert.equal(inferAbsearchSourceId('34820220_Астерикс и тайное зелье.mxf',blocks),'34820220');});
test('same basenames from different folders are retained; only a known identical full path is deduplicated',()=>{const files=[{name:'3482022_Астерикс.mxf',path:'D:\\one\\3482022_Астерикс.mxf'},{name:'3482022_Астерикс.mxf',path:'E:\\two\\3482022_Астерикс.mxf'},{name:'без пути.mxf'},{name:'без пути.mxf'}];const existing=[{name:'3482022_Астерикс.mxf',path:'D:\\one\\3482022_Астерикс.mxf'}];assert.equal(importedFilePath({name:'3482022_Астерикс.mxf',path:'E:\\two'}),'E:\\two\\3482022_Астерикс.mxf');const pending=filterAlreadyImportedFiles(files,existing);assert.equal(pending.length,3);assert.deepEqual(pending.map(x=>x.path),['E:\\two\\3482022_Астерикс.mxf',undefined,undefined]);});
test('each source path can be completed independently and exact file paths stay intact',()=>{assert.equal(joinMediaPath('\\\\SERVER-01\\Промо\\Исходники\\','Морис финал.mov'),'\\\\SERVER-01\\Промо\\Исходники\\Морис финал.mov');assert.equal(joinMediaPath('D:/Other/Folder','файл.mp4'),'D:/Other/Folder/файл.mp4');assert.equal(joinMediaPath('E:\\Archive\\Точный файл.MOV','Точный файл.MOV'),'E:\\Archive\\Точный файл.MOV');assert.equal(joinMediaPath('','файл.mp4'),'');});
test('plain promo copy becomes voiceover while explicit notes stay off timeline',()=>{const blocks=parseScript('(3451643, морис) 00:01:52 - ГГ: КРЫСИНЫЙ КОРОЛЬ НАПАЛ НА НАС!\n\nПРЕМЬЕРА!\nИЗУМИТЕЛЬНЫЙ МОРИС\n\nСЕГОДНЯ/ЗАВТРА\n\nНА КАНАЛЕ ДОМ КИНО ПРЕМИУМ!\n\nЗАМЕТКА: проверить дату\nГРАФИКА (5 сек): СКОРО В ЭФИРЕ');assert.deepEqual(blocks.map(x=>x.type),['sync','voice','voice','voice','note','graphic']);assert.equal(blocks.filter(x=>x.type==='voice').map(x=>x.text).join(' '),'ПРЕМЬЕРА! ИЗУМИТЕЛЬНЫЙ МОРИС СЕГОДНЯ/ЗАВТРА НА КАНАЛЕ ДОМ КИНО ПРЕМИУМ!');const compiled=compileTimeline(blocks,[{id:'3451643',name:'Морис.MXF',path:'\\\\NAS\\one\\Морис.MXF',fps:25,startTc:'00:00:00:00'}]);assert.equal(compiled.items.filter(x=>x.type==='voice').length,3);assert.ok(compiled.items.filter(x=>x.type==='voice').every(x=>x.durationFrames>0));assert.equal(compiled.items.filter(x=>x.type==='note').length,1);});
test('source FPS and start timecode are optional and default to project FPS and zero',()=>{const blocks=parseScript('(3451643, морис) 00:02:07 - рыжая: Реплика');const c=compileTimeline(blocks,[{id:'3451643',name:'Морис.mxf',path:'D:\\Видео\\Морис.mxf'}],{fps:25});assert.equal(c.issues.some(x=>x.severity==='error'),false);assert.equal(c.items[0].media.fps,25);assert.equal(c.items[0].sourceInFrame,3175);const xml=buildXmeml(c);assert.match(xml,/<name>Морис.mxf<\/name>/);});
test('nonzero source timecode maps absolute script TC to clip offset and duration',()=>{const c=compileTimeline(parseScript('(123, источник) 01:02:07 - реплика'),[{id:'123',name:'Исходник.mxf',path:'E:\\Исходники\\Исходник.mxf',fps:25,startTc:'01:00:00:00'}]);assert.equal(c.items[0].sourceInFrame,3175);assert.equal(c.issues.some(x=>x.severity==='error'),false);const xml=buildXmeml(c);assert.match(xml,/<string>01:00:00:00<\/string><frame>0<\/frame>/);assert.match(xml,/<in>3175<\/in><out>3235<\/out>/);});
test('unmatched syncs reserve preview duration in script order instead of collapsing at zero',()=>{const c=compileTimeline(parseScript('СИНХРОН A — первая длинная реплика\nСИНХРОН B — следующая длинная реплика'),[],{fps:25});assert.equal(c.items.length,2);assert.ok(c.items[0].durationFrames>0);assert.equal(c.items[1].startFrame,c.items[0].durationFrames);assert.ok(c.totalFrames>c.items[0].durationFrames);});
test('missing source fields stop XML export',()=>{const c=compileTimeline(parseScript('СИНХРОН Z — текст'),sources,{fps:25});assert.throws(()=>buildXmeml(c),/исправьте ошибки/);});
test('xmeml matches Premiere sequence layout, links source audio/video and uses color generators',()=>{const c=compileTimeline(parseScript('ДИКТОР: слово\nСИНХРОН A — Ёж & ёлка\nСИНХРОН A — повтор\nГРАФИКА (2 сек): титр'),sources,{fps:25});const xml=buildXmeml(c,'Тест & проверка');assert.match(xml,/<xmeml version="5">/);assert.match(xml,/<video><format><samplecharacteristics>/);assert.match(xml,/<audio><numOutputChannels>2<\/numOutputChannels>/);assert.match(xml,/file:\/\/srv\/%D0%BC%D0%B5%D0%B4%D0%B8%D0%B0%20\/%D0%A2%D0%B5%D1%81%D1%82%D0%BE%D0%B2%D1%8B%D0%B9%20%D1%84%D0%B0%D0%B9%D0%BB.mov/);assert.match(xml,/Ёж &amp; ёлка/);assert.match(xml,/<generatoritem id="g-1"><name>ДИКТОР<\/name><duration>60<\/duration>[^]*?<effect><name>Color<\/name><effectid>Color<\/effectid><effectcategory>Matte<\/effectcategory><effecttype>generator<\/effecttype>/);assert.equal((xml.match(/<file id="file-1">/g)||[]).length,1);assert.equal((xml.match(/<file id="file-1"\/>/g)||[]).length,3);assert.equal((xml.match(/<linkclipref>v-2<\/linkclipref>/g)||[]).length,2);assert.equal((xml.match(/<generatoritem/g)||[]).length,2);const clipitems=[...xml.matchAll(/<clipitem\b[^>]*>[\s\S]*?<\/clipitem>/g)].map(m=>m[0]);assert.ok(clipitems.every(x=>x.includes('<file ')));assert.match(xml,/<track currentExplodedTrackIndex="0" totalExplodedTrackCount="1" premiereTrackType="Stereo">/);
const range=compileTimeline(parseScript('СИНХРОН A — точно 01:00:10:00–01:00:12:00'),sources);assert.equal(range.items[0].sourceInFrame,250);assert.equal(range.items[0].durationFrames,50);const rangeXml=buildXmeml(range);assert.match(rangeXml,/<in>250<\/in><out>300<\/out>/);assert.match(rangeXml,/file:\/\/srv\/%D0%BC%D0%B5%D0%B4%D0%B8%D0%B0/);
const drive=buildXmeml(compileTimeline(parseScript('СИНХРОН D — текст 00:00:00:00–00:00:03:00'),[{id:'D',name:'Клип.mp4',path:'D:\\Видео\\Клип.mp4',fps:24,startTc:'00:00:00:00'}]));assert.ok(drive.includes('<pathurl>file://localhost/D:/%D0%92%D0%B8%D0%B4%D0%B5%D0%BE/%D0%9A%D0%BB%D0%B8%D0%BF.mp4</pathurl>'));assert.match(drive,/<out>72<\/out>/);assert.match(drive,/<duration>75<\/duration>/);});
test('csv round trip keeps commas, quotes and cyrillic',()=>{const rows=[{id:'X',name:'файл, "раз".mov',path:'\\\\srv\\файл.mov',fps:25,startTc:'00:00:00:00'}];assert.deepEqual(parseCsv(rowsToCsv(rows)),rows);});
test('bare media ID and source timecode rows become syncs; parenthesized directions become notes',()=>{
 const blocks=parseScript(`(Короткая пауза. Удар или вспышка неудачного опыта. Начало музыки.)

3482022 00:07:41 – Я больше не должен быть единственным, кому известен рецепт волшебного зелья.

3482022 00:07:48 – Я отправлюсь на поиски юного преемника и передам ему секрет.`);
 assert.deepEqual(blocks.map(x=>x.type),['note','sync','sync']);
 assert.deepEqual(blocks.slice(1).map(x=>x.id),['3482022','3482022']);
 assert.deepEqual(blocks.slice(1).map(x=>x.sourceTimecode),['00:07:41:00','00:07:48:00']);
 assert.equal(blocks[0].text,'Короткая пауза. Удар или вспышка неудачного опыта. Начало музыки.');
 const compiled=compileTimeline(blocks,[{id:'3482022',name:'source.mxf',path:'/source.mxf'}]);
 assert.equal(compiled.items.filter(x=>x.type==='sync').length,2);
 assert.equal(compiled.items.filter(x=>x.type==='voice').length,0);
 assert.deepEqual(compiled.items.filter(x=>x.type==='sync').map(x=>x.sourceInFrame),[11525,11700]);
});
test('real ABSEARCH rows with space-separated title inside parentheses parse as syncs',()=>{
 const script=`(3175308 русалки 1) 00:46:49 — ГГ: В ДЮНАХ ТЕЛО НАШЛИ

(3175308 русалки 1) 00:01:51 — детали тела
(3175308 русалки 1) 00:26:27 – врач: ВАШИ ДНК СОВПАДАЮТ
(3175308 русалки 1) 00:34:20 - ГГ закадр: ЭТО МОЯ СЕСТРА, КОТОРУЮ КАКОЙ-ТО МАНЬЯК ДЕРЖАЛ 14 ЛЕТ
(3175308 русалки 1) 00:26:47 — труп девушки, гг смотрит
(3175308 русалки 1) 00:16:44;12 — крылов: СТАРШИЙ ЛЕЙТЕНАНТ МАТВЕЙ КОНЖАХОВ.
БУДЕТ ТВОИМ НАПАРНИКОМ`;
 const blocks=parseScript(script);
 assert.equal(blocks.length,6);
 assert.ok(blocks.every(block=>block.type==='sync'));
 assert.ok(blocks.every(block=>block.id==='3175308'));
 assert.equal(blocks[0].sourceLabel,'русалки 1');
 assert.equal(blocks[0].text,'В ДЮНАХ ТЕЛО НАШЛИ');
 assert.equal(blocks[2].text,'ВАШИ ДНК СОВПАДАЮТ');
 assert.equal(blocks[5].sourceTimecode,'00:16:44:12');
 assert.equal(blocks[5].text,'СТАРШИЙ ЛЕЙТЕНАНТ МАТВЕЙ КОНЖАХОВ. БУДЕТ ТВОИМ НАПАРНИКОМ');
 const media=[
  {id:'3175308',name:'3175308_Русалки. 1 серия.mxf',path:'E:\\Русалки\\3175308_Русалки. 1 серия.mxf',fps:25},
  {id:'3175882',name:'3175882_Русалки. 3 серия.mxf',path:'E:\\Русалки\\3175882_Русалки. 3 серия.mxf',fps:25},
  {id:'3175999',name:'3175999_Русалки. 2 серия.mxf',path:'E:\\Русалки\\3175999_Русалки. 2 серия.mxf',fps:25},
  {id:'3181126',name:'3181126_Русалки. 4 серия.mxf',path:'E:\\Русалки\\3181126_Русалки. 4 серия.mxf',fps:25}
 ];
 const compiled=compileTimeline(blocks,media);
 assert.equal(compiled.items.filter(item=>item.type==='sync').length,6);
 assert.equal(compiled.issues.some(issue=>issue.severity==='error'),false);
 assert.equal(compiled.issues.filter(issue=>issue.severity==='warning').length,3);
});
test('filename ID prefixes remain their own catalog IDs; title fallback only maps a unique legacy name',()=>{
 const blocks=parseScript('(3175308 русалки 1) 00:46:49 — реплика');
 const filenames=['3175308_Русалки. 1 серия.mxf','3175882_Русалки. 3 серия.mxf','3175999_Русалки. 2 серия.mxf','3181126_Русалки. 4 серия.mxf'];
 assert.deepEqual(filenames.map(name=>inferAbsearchSourceId(name,blocks)),['3175308','3175882','3175999','3181126']);
 assert.equal(inferAbsearchSourceId('3481775_Изумительный Морис.mp4',parseScript('(3451643, Изумительный Морис) 00:02:07 — реплика')),'3451643');
});
