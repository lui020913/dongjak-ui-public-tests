import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installDistrictBuildingScope,containsDistrictPoint,districtBuildingFilter,sheetBuildingMask} from '../src/district-building-scope.mjs';
import {strictRoutePreviewPadding,routeProjectionCorrection} from '../src/route-map-focus.js';
const boundary={type:'Polygon',coordinates:[[[0,0],[2,0],[2,2],[0,2],[0,0]]]};
test('district scope applies only to building geometry and updates once per boundary',()=>{
 const layers=[{id:'building',type:'fill','source-layer':'building'},{id:'building-top',type:'fill-extrusion','source-layer':'building'},{id:'building-outline',type:'line','source-layer':'building'},{id:'road',type:'line','source-layer':'transportation'},{id:'park',type:'fill','source-layer':'park'}];
 const original=['==',['get','class'],'building'];const filters=new Map([['building',original]]),writes=[];
 const map={getStyle:()=>({layers}),getFilter:id=>filters.get(id),setFilter:(id,filter)=>{filters.set(id,filter);writes.push(id);},on(){}};
 const scope=installDistrictBuildingScope(map);scope.update(boundary);scope.update(boundary);
 assert.equal(writes.length,6);assert.deepEqual(filters.get('building'),['all',original,districtBuildingFilter(boundary)]);
 assert.equal(filters.has('road'),false);assert.equal(filters.has('park'),false);
 assert.equal(containsDistrictPoint(boundary,1,1),true);assert.equal(containsDistrictPoint(boundary,3,1),false);
});
test('route framing never reduces the real occlusion padding',()=>{
 assert.deepEqual(strictRoutePreviewPadding({mapTop:0,viewportHeight:844,toolbarBottom:110,sheetTop:410}),{top:136,bottom:460,left:34,right:34});
 assert.equal(strictRoutePreviewPadding({mapTop:0,viewportHeight:500,toolbarBottom:110,sheetTop:150}),null);
});
test('route candidate confirmation suppresses the picker hint and normal-profile building cache is retained',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 assert.match(main,/function showTransitRouteConfirmation\(place\) \{[\s\S]*?syncRoutePickHint\(\);[\s\S]*?panel\.hidden=false;\s*return true;/);
 assert.doesNotMatch(main,/building-tile-worker/);
 assert.match(main,/function djTrimOffscreenBuildings\(sheets\)\{\s*if\(\(!djPhone&&!djRenderBudget.isEconomy\(\)\)/);
 const civic=readFileSync(new URL('../src/civic-facility-layer.js',import.meta.url),'utf8');
 assert.match(civic,/map.on\('moveend',scheduleReconcile\)/);
 assert.match(civic,/const matches=new Set\(matchedIds\)/);
});

test('post-fit correction checks projected points and preserves the usable strip',()=>{
 const padding={top:120,bottom:430,left:30,right:30};
 assert.equal(routeProjectionCorrection([{x:80,y:170},{x:260,y:390}],390,844,padding),null);
 const correction=routeProjectionCorrection([{x:100,y:220},{x:250,y:650}],390,844,padding);
 assert.ok(correction.zoomOut>0);assert.ok(correction.y>435);
 const scale=2**(-correction.zoomOut);
 for(const point of [{x:100,y:220},{x:250,y:650}]){
  const x=195+(point.x-correction.x)*scale,y=422+(point.y-correction.y)*scale;
  assert.ok(x>=30&&x<=360&&y>=120&&y<=414);
 }
});

test('walking-only footer uses one full-width column without expanding the compact scroll area',()=>{
 const css=readFileSync(new URL('../src/route-experience.css',import.meta.url),'utf8');
 for(const source of [css]){const tail=source.slice(source.lastIndexOf('/* '));assert.match(tail,/:not\(\[data-dj-transit-preview\]\)/);assert.match(tail,/grid-template-columns:minmax\(0,1fr\)!important/);assert.match(tail,/#route-guide-start\{grid-column:1\/-1!important;width:100%!important/);}
});

test('native building scope keeps original rendering and repairs overwritten filters only at idle',()=>{
 const layers=[{id:'building',type:'fill','source-layer':'building'},{id:'building-top',type:'fill','source-layer':'building'},{id:'dongjak-buildings-footprint-1',type:'fill',source:'dongjak-buildings-data-1'}],events={},filters=new Map(),writes=[];
 const map={getStyle:()=>({layers}),getFilter:id=>filters.get(id),setFilter:(id,v)=>{filters.set(id,v);writes.push(id);},on:(k,fn)=>events[k]=fn};
 const owner=installDistrictBuildingScope(map);owner.update(boundary);const rule=districtBuildingFilter(boundary);
 assert.deepEqual(rule[1],['<=',['distance',boundary],0]);assert.equal(rule[2][0],'>');assert.deepEqual(rule[2][1][1].coordinates[0][1],boundary.coordinates[0]);
 filters.set('building-top',null);events.styledata();assert.equal(writes.length,4);events.idle();assert.equal(writes.length,5);assert.deepEqual(filters.get('building-top'),rule);events.styledata();events.idle();assert.equal(writes.length,5);assert.equal(filters.has('dongjak-buildings-footprint-1'),false);
});

test('ready GIS sheets exclusively own all native building geometries without relying on feature IDs or apartment shapes',()=>{const layers=[{id:'building',type:'fill','source-layer':'building'},{id:'building-outline',type:'line','source-layer':'building'},{id:'building-3d',type:'fill-extrusion','source-layer':'building'},{id:'building-label',type:'symbol','source-layer':'building'},{id:'road',type:'line','source-layer':'transportation'},{id:'dongjak-buildings-footprint-2',type:'fill'}],filters=new Map(),writes=[];const map={getStyle:()=>({layers}),getFilter:id=>filters.get(id),setFilter:(id,v)=>{filters.set(id,v);writes.push(id)},on(){}};const owner=installDistrictBuildingScope(map);owner.update(boundary);const box=[0,0,1,1];owner.setCoveredSheets([box]);for(const id of ['building','building-outline','building-3d'])assert.deepEqual(filters.get(id),['all',districtBuildingFilter(boundary),sheetBuildingMask(box)]);for(const id of ['building-label','road','dongjak-buildings-footprint-2'])assert.equal(filters.has(id),false);const count=writes.length;owner.setCoveredSheets([box]);assert.equal(writes.length,count);owner.setCoveredSheets([]);assert.deepEqual(filters.get('building'),districtBuildingFilter(boundary));});

test('large district filters reuse a single ownership expression and still repair foreign writes and new style layers',()=>{
 const layers=Array.from({length:15},(_,i)=>({id:'building-stage-'+i,type:'fill','source-layer':'building'}));
 const filters=new Map(),events={},writes=[];let reads=0;
 const map={getStyle:()=>({layers}),getFilter:id=>{reads++;return filters.get(id);},setFilter:(id,v)=>{filters.set(id,v);writes.push(id);},on:(k,fn)=>events[k]=fn};
 const owner=installDistrictBuildingScope(map);
 owner.update(boundary);owner.setCoveredSheets([[0,0,1,1]]);
 const shared=filters.get(layers[0].id);
 for(const layer of layers)assert.equal(filters.get(layer.id),shared);
 reads=0;const count=writes.length;events.styledata();events.idle();
 assert.equal(reads,layers.length);assert.equal(writes.length,count);
 filters.set(layers[0].id,null);events.styledata();events.idle();
 assert.equal(filters.get(layers[0].id),shared);assert.equal(writes.length,count+1);
 layers.push({id:'late-building',type:'fill','source-layer':'building'});
 events.styledata();events.idle();assert.equal(filters.get('late-building'),shared);
 owner.setCoveredSheets([]);assert.deepEqual(filters.get('late-building'),districtBuildingFilter(boundary));
});
