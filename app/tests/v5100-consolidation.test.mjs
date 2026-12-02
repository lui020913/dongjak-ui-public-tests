import {APP_VERSION} from '../src/app-version.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {schoolFacilityRecords,officialSchoolByName,OFFICIAL_SCHOOL_TILE_ALIASES} from '../src/education-layer.js';
import {markerBoxHidden} from '../src/map-marker-occlusion.js';
import {namedBridgeLines,HANGANG_BRIDGE_REFERENCES} from '../src/hangang-bridge-labels.js';
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

test('v5.10 single responsive CSS authority is imported after legacy visual skins',()=>{
 const main=read('src/main.js');
 const core=read('src/layout-core.css');
 assert.ok(main.indexOf("import './layout-core.css'")>main.indexOf("import './map-patch/dj-v5911-place-polish.css'"));
 for(const item of ['#app .topbar','#app #bottom-nav','#app #map-tools-toggle','#app .sheet.overview-sheet']){
   assert.ok(core.includes(item),item);
 }
 assert.match(core,/grid-template-areas:'brand search tools'/);
 assert.match(core,/@media\(max-width:700px\)/);
});

test('verified schools are available without vector tile coverage or a network request',()=>{
 assert.equal(schoolFacilityRecords().length,45);
 assert.ok(schoolFacilityRecords().every(p=>p.category==='학교'));
});
test('school tile fallback exclusion is based on known institution aliases, not screen pixels',()=>{
 const p=officialSchoolByName('노량진초등학교');assert.ok(p);
 assert.equal(officialSchoolByName('서울 노량진초등학교').id,p.id);
 assert.ok(OFFICIAL_SCHOOL_TILE_ALIASES.includes('노량진초등학교'));
 assert.notEqual(officialSchoolByName('상도중학교')?.id,p.id);
 assert.equal(officialSchoolByName('미확인학교'),null);
});

test('logo occlusion uses the full marker rectangle and ignores distant controls',()=>{
 const nav={left:12,right:100,top:80,bottom:470};
 assert.equal(markerBoxHidden({x:120,y:200,width:400,height:600,boxWidth:90,boxHeight:44,obstacles:[nav]}),true);
 assert.equal(markerBoxHidden({x:340,y:200,width:400,height:600,boxWidth:70,boxHeight:44,obstacles:[nav]}),false);
 assert.equal(markerBoxHidden({x:390,y:200,width:400,height:600,boxWidth:52,boxHeight:40,obstacles:[]}),true);
});

test('verified OSM lines become bridge-shaped GeoJSON instead of arbitrary point labels',()=>{
 const ref=HANGANG_BRIDGE_REFERENCES.find(x=>x.name==='동작대교');
 const way={tags:{name:'동작대교',bridge:'yes'},geometry:[
   {lon:ref.lng,lat:ref.lat-.0015},{lon:ref.lng,lat:ref.lat},
   {lon:ref.lng,lat:ref.lat+.0015}]};
 const result=namedBridgeLines([way]);
 assert.equal(result.length,1);
 assert.equal(result[0].geometry.type,'LineString');
 assert.equal(result[0].properties.name,'동작대교');
 assert.deepEqual(result[0].geometry.coordinates[0],[ref.lng,ref.lat-.0015]);
 assert.equal(namedBridgeLines([{tags:{name:'없는교량'},geometry:way.geometry}]).length,0);
});

test('release information and package are synchronized to the integrated version',()=>{
   assert.doesNotMatch(read('index.html'),/>업데이트<\/button>/);
 assert.equal(JSON.parse(read('package.json')).version,APP_VERSION);
 assert.equal(JSON.parse(read('public/version.json')).version,APP_VERSION);
});
