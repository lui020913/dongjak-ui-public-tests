import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chooseStartupDistrict,startupMapSources,startupMapSettled,STARTUP_DISTRICT_SOURCES} from '../src/startup-map-stability.mjs';
const reference={feature:{id:'reference',geometry:{type:'Polygon',coordinates:[]}},features:[]};
const official={id:'official',geometry:{type:'MultiPolygon',coordinates:[]}};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
test('official SGIS geometry wins before publication without waiting for reference',async()=>{
 const local=deferred();const result=await chooseStartupDistrict(local.promise,Promise.resolve(official));
 assert.equal(result.feature,official);assert.equal(result.source,'sgis-20261001');local.reject(Error('late local failure'));
});
test('official failure selects the existing reference and cancels its deadline',async()=>{
 let cancelled=false;const result=await chooseStartupDistrict(Promise.resolve(reference),Promise.reject(Error('offline')),{schedule:()=>12,cancel:id=>{assert.equal(id,12);cancelled=true;}});
 assert.equal(result.feature,reference.feature);assert.equal(result.source,'reference');assert.equal(cancelled,true);
});
test('late official geometry cannot replace the already chosen reference',async()=>{
 const remote=deferred();let deadline;const pending=chooseStartupDistrict(Promise.resolve(reference),remote.promise,{schedule:fn=>{deadline=fn;return 1;},cancel:()=>{}});
 deadline();const result=await pending;assert.equal(result.feature,reference.feature);remote.resolve(official);await remote.promise;assert.equal(result.feature,reference.feature);
});
test('both unavailable fails honestly rather than declaring an empty map ready',async()=>{
 await assert.rejects(chooseStartupDistrict(Promise.reject(Error('local failed')),Promise.reject(Error('SGIS failed'))),/local failed/);
});
test('readiness is scoped to original basemap and the three critical district sources',()=>{
 const ids=new Set(['native',...STARTUP_DISTRICT_SOURCES]);let moving=false;
 const map={getStyle:()=>({sources:{native:{type:'vector'},transit:{type:'geojson'},buildings:{type:'vector'},terrain:{type:'raster-dem'}},layers:[{type:'symbol',source:'native','source-layer':'place'},{type:'line',source:'native','source-layer':'transportation'},{type:'symbol',source:'transit'},{type:'fill',source:'buildings','source-layer':'building'},{source:'terrain',type:'hillshade'}]}),isMoving:()=>moving,getSource:id=>ids.has(id)?{}:undefined,isSourceLoaded:id=>ids.has(id)};
 const required=startupMapSources(map);assert.deepEqual(required,['native',...STARTUP_DISTRICT_SOURCES]);assert.equal(startupMapSettled(map,required),true);
 moving=true;assert.equal(startupMapSettled(map,required),false);moving=false;ids.delete('district-outline');assert.equal(startupMapSettled(map,required),false);
});
test('mobile boundary is chosen before layers and initial camera commits only under splash',()=>{
 const src=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 const start=src.indexOf('async function loadDongjakBoundary()');
 const initial=src.slice(start,src.indexOf('// [경도, 위도]',start));
 assert.ok(initial.indexOf('await chooseStartupDistrict')<initial.indexOf("map.addSource('district-exterior'"));
 assert.match(initial,/else if\(startupLoader\.isCovering\(\)&&!themeReloadState\?\.camera\)/);
 assert.match(initial,/map\.fitBounds\(boundaryBounds,\{[^}]*\}[^\n]*duration:0,animate:false/);
 assert.match(src,/onDistrictBoundary:djPhone\?null:/);
 assert.match(src,/djPhone\?createMapStartupLoader\(\{map,requireSettledMap:true/);
 assert.match(src,/:createMapStartupLoader\(\{map\}\)/);
 assert.match(src,/if\(djPhone&&result===false\)startupLoader\.error\(\)/);
 assert.match(src,/function gotoDongjak\(\)[\s\S]{0,220}duration:800/);
});
