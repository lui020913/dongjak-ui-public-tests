import test from 'node:test';
import assert from 'node:assert/strict';
import {attachLiveTransitOverlay,vehicleSourceDiff,vehicleViewportContains,LIVE_SOURCE} from '../src/features/liveTransit/index.js';
const f=(id,x,props={})=>({type:'Feature',id,geometry:{type:'Point',coordinates:[x,37.5]},properties:{id,mode:'bus',...props}});
const fc=(...features)=>({type:'FeatureCollection',features});
test('incremental vehicle changes preserve identity and only send changed geometry/properties',()=>{
 const a=f('a',126.94,{label:'old',expired:true,offset:[0,12]}),b=f('b',126.95);
 const next=f('a',126.941,{label:'new',offset:[0,12]});
 assert.deepEqual(vehicleSourceDiff(fc(a,b),fc(next,f('c',126.96))),{remove:['b'],add:[f('c',126.96)],update:[{id:'a',newGeometry:next.geometry,removeProperties:['expired'],addOrUpdateProperties:[{key:'label',value:'new'}]}]});
 assert.deepEqual(vehicleSourceDiff(fc(a),fc(f('a',126.94,{label:'old',expired:true,offset:[0,12]}))),{remove:[],add:[],update:[]});
});
function mockMap(){return {sources:new Map(),layers:new Map(),events:new Map(),zoom:17,
 getZoom(){return this.zoom},isStyleLoaded(){return true},getSource(id){return this.sources.get(id)},
 addSource(id,v){this.sources.set(id,{...v,writes:0,setData(data){this.data=data;this.writes++}})},
 removeSource(id){this.sources.delete(id)},getLayer(id){return this.layers.get(id)},addLayer(v){this.layers.set(v.id,v)},removeLayer(id){this.layers.delete(id)},on(n,fn){this.events.set(n,fn)},off(n){this.events.delete(n)}};}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('viewport culling keeps padded edge and selected vehicle, fails open for invalid bounds',()=>{
 const bounds={getWest:()=>126.94,getEast:()=>126.95,getSouth:()=>37.50,getNorth:()=>37.51};
 assert(vehicleViewportContains(bounds,[126.952,37.51]));
 assert(!vehicleViewportContains(bounds,[127.02,37.55]));
 assert(vehicleViewportContains(bounds,[127.02,37.55],true));
 assert(vehicleViewportContains({},[127.02,37.55]));
});
test('offscreen vehicle enters source when viewport moves; selected vehicle remains tracked',async()=>{
 const map=mockMap();let west=126.94,selected=null;
 map.getBounds=()=>({getWest:()=>west,getEast:()=>west+.01,getSouth:()=>37.49,getNorth:()=>37.51});
 const bus=id=>({id,longitude:id==='a'?126.945:126.98,latitude:37.5,observedAt:new Date().toISOString()});
 const overlay=attachLiveTransitOverlay(map,{cullViewport:true,getSelectedVehicleId:()=>selected,renderIntervalMs:16,getVehicles:async()=>({bus:[bus('a'),bus('b')],metro:[]})});
 try{overlay.setModes({metro:false,bus:true});overlay.start();await wait(45);
 const ids=()=>map.getSource(LIVE_SOURCE).data.features.map(f=>f.id);
 assert.deepEqual(ids(),['a']);selected='a';west=126.975;await wait(45);
 assert.deepEqual(ids(),['a','b']);selected=null;await wait(45);assert.deepEqual(ids(),['b']);
 }finally{overlay.destroy();}
});
test('invisible zoom avoids repeated district checks and source writes; zooming back wakes the overlay',async()=>{
 const map=mockMap();map.zoom=10;let checks=0;
 const overlay=attachLiveTransitOverlay(map,{renderIntervalMs:16,minZoom:13.2,withinDistrict:()=>{checks++;return true;},getVehicles:async()=>({bus:[{id:'b',longitude:126.95,latitude:37.5,observedAt:new Date().toISOString()}],metro:[]})});
 try{overlay.setModes({metro:false,bus:true});overlay.start();await wait(35);
 const source=map.getSource(LIVE_SOURCE),before=checks,writes=source.writes;
 assert.equal(source.data.features.length,0);await wait(550);
 assert.equal(checks,before);assert.equal(source.writes,writes);
 map.zoom=17;map.events.get('zoom')();await wait(35);
 assert(checks>before);assert.equal(source.data.features[0].id,'b');
 map.zoom=15;map.events.get('zoom')();await wait(35);
 assert.equal(map.getLayer('dongjak-live-bus-v827').minzoom,15.7);
 // Below all visible thresholds the retained snapshot is deliberately not repainted.
 assert.equal(map.getLayer('dongjak-live-bus-v827').minzoom>map.zoom,true);
 }finally{overlay.destroy();}
});
test('incremental updates fall back to full source on rejection',async()=>{
 const map=mockMap();let lng=126.95;
 const overlay=attachLiveTransitOverlay(map,{renderIntervalMs:16,transitionMs:2200,getVehicles:async()=>({bus:[{id:'b',longitude:lng,latitude:37.5,observedAt:new Date().toISOString()}],metro:[]})});
 try{overlay.setModes({metro:false,bus:true});overlay.start();await wait(35);const source=map.getSource(LIVE_SOURCE);let attempted=0;
 source.updateData=()=>{attempted++;return Promise.reject(new Error('unsupported'));};
 lng=126.951;await overlay.refresh();const writes=source.writes;await wait(100);
 assert.equal(attempted,1);assert(source.writes>writes);assert.equal(source.data.features[0].id,'b');
 }finally{overlay.destroy();}
});

test('road-snap prefilter retains viewport edge margin and tracked vehicles',()=>{const bounds={getWest:()=>126.94,getEast:()=>126.95,getSouth:()=>37.5,getNorth:()=>37.51};assert.equal(vehicleViewportContains(bounds,[126.9542,37.505]),false);assert.equal(vehicleViewportContains(bounds,[126.9542,37.505],false,.001),true);assert.equal(vehicleViewportContains(bounds,[126.957,37.505],false,.001),false);assert.equal(vehicleViewportContains(bounds,[127.1,37.6],true,.001),true);});
