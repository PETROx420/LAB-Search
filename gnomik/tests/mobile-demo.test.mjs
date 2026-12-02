import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const html=await readFile(new URL('../gnomik-mobile-demo.html',import.meta.url),'utf8');
test('mobile demo is self-contained for Android file handlers',()=>{
 assert.match(html,/<meta name="viewport"/);
 assert.match(html,/<style>[\s\S]*@media\(max-width:600px\)/);
 assert.match(html,/<script>[\s\S]*video\.addEventListener/);
 assert.match(html,/prefers-reduced-motion:reduce/);
 assert.match(html,/row-in/);
 assert.match(html,/showCaption/);
 assert.match(html,/grid-template-columns:clamp\(98px,15vw,180px\) minmax\(280px,340px\)/);
 assert.match(html,/\.player-shell[^}]*height:100%/);
 assert.match(html,/\.panel\{height:100%/);
 assert.match(html,/#800000/);
 assert.match(html,/\.row \.utterance\{[^}]*font-weight:750/);
 assert.doesNotMatch(html,/<link[^>]+stylesheet|<script[^>]+src=/i);
});
