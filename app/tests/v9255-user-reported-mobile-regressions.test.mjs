import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const css=(()=>{try{return read('src/mobile-next.css')}catch(e){if(e?.code!=='ENOENT')throw e;return read('../frontend/production/mobile-next.css')}})();
test('community classification remains one fixed-height horizontal scroll lane',()=>{
 assert.match(css,/community-category-tabs\{[^}]*flex:0 0 auto!important;height:52px!important/);
 assert.match(css,/community-category-tabs>\.community-filter\{[^}]*height:42px!important/);
 assert.doesNotMatch(css,/community-category-tabs\{[^}]*flex:1 1 auto!important/);
});
test('weather sheet is excluded from the canonical expandable registry and retains safe viewport bounds',()=>{
 const drag=read('src/dj-v8212-sheet-controller.js');
 const match=drag.match(/const EXPANDABLE_SHEETS=new Set\(\[([^\]]+)\]\);/);
 assert.ok(match,'one canonical expandable-sheet registry');
 const ids=[...match[1].matchAll(/'([^']+)'/g)].map(x=>x[1]);
 for(const id of ['map-safety-controls','map-advanced-controls','detail-sheet','entry-sheet','pza-road-sheet','night-visibility-float','road-width-legend','ped-tools-panel'])assert.ok(ids.includes(id),id);
 assert.ok(!ids.includes('dj854-weather-sheet'),'weather is a fixed-size information card, not an expandable sheet');
 assert.equal((drag.match(/EXPANDABLE_SHEETS\.has\(id\)/g)||[]).length,2,'drag and release phases share the same registry');
 assert.doesNotMatch(drag,/const expandable=.*\.includes\(id\)/,'no duplicated inline expandable-sheet declarations');
 assert.match(css,/#app #dj854-weather-sheet:not\(\[hidden\]\):not\(\.dj871-sheet-expanded\)\{height:auto!important;min-height:0!important;max-height:min\(55dvh,430px\)!important/);
});

test('live metro is initially enabled but never fetched while hidden by the zoom cutoff',()=>{
 const integrate=read('src/features/liveTransit/integrate.js'),overlay=read('src/features/liveTransit/index.js');
 assert.match(integrate,/let saved=\{metro:true,bus:false\}/);
 assert.match(overlay,/const metroZoomReady=\(\)=>/);
 assert.match(overlay,/\(!quotaActive\(\)&&metroZoomReady\(\)\)/);
 assert.match(overlay,/map\.on\?\.\('zoomend',onZoomEnd\)/);
 assert.match(overlay,/map\.off\?\.\('zoomend',onZoomEnd\)/);
 assert.match(integrate,/METRO_QUOTA_NOTICE/);
});
