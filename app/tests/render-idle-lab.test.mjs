import test from 'node:test';import assert from 'node:assert/strict';
import {renderLabFlags,wantTerrain,disableLabTerrain} from '../src/render-idle-lab.mjs';
import {nextVehicleRenderDelay} from '../src/features/liveTransit/demand-render.mjs';
import {interpolateStops,createIndependentVehicles} from '../src/features/liveTransit/independent-vehicles.mjs';
import {isolateNativeBuildingTiles} from '../src/native-building-stream.mjs';
const now=Date.parse('2026-11-30T17:00:00Z'),time=new Date(now).toISOString();
const base={payload:{metro:[],bus:[]},visible:{metro:true,bus:false},now,lastUpdate:now,frameMs:64,staleMs:180000,transitionMs:2200,stationLines:{'2호선':{segmentTimeSeconds:115}}};
test('lab flags are isolated from ordinary launch; terrain retains all relief except flat experiment',()=>{
 assert.equal(renderLabFlags('').enabled,false);assert.deepEqual(renderLabFlags('?render-lab=all'),{enabled:true,idle:true,vehicles:true,terrain:true,buildings:true});
 assert.equal(wantTerrain({flatExperiment:false,pitch:0}),true);assert.equal(wantTerrain({flatExperiment:true,pitch:0}),false);assert.equal(wantTerrain({flatExperiment:true,pitch:.1}),true);assert.equal(wantTerrain({flatExperiment:true,pitch:0,pitching:true}),true);
});
test('stationary train, empty feed and offscreen moving train use deadlines not continuous frames',()=>{
 const payload={metro:[{id:'a',line:'2호선',status:'1',observedAt:time}],bus:[]};
 assert.equal(nextVehicleRenderDelay({...base,payload}),180001);assert.equal(nextVehicleRenderDelay({...base,below:true}),null);
 payload.metro[0].status='2';assert.equal(nextVehicleRenderDelay({...base,payload}),500);
 assert.equal(nextVehicleRenderDelay({...base,payload,features:[{properties:{id:'a',mode:'metro'}}]}),64);
 assert.equal(nextVehicleRenderDelay({...base,payload,now:now+110000}),70001);assert.equal(nextVehicleRenderDelay({...base,payload,now:now+180001}),null);
});
test('independent draw preserves zoom interpolation and falls back with pitch or terrain',()=>{
 assert.ok(Math.abs(interpolateStops([11,.8,16,1.3],13.5)-1.05)<1e-9);
 let pitch=0,terrain=null,draws=0;const ctx={clearRect(){},setTransform(){},save(){},restore(){},translate(){},rotate(){},drawImage(){draws++;},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},putImageData(){}};
 const parent={clientWidth:390,clientHeight:844,append(){}},doc={createElement:()=>({style:{},getContext:()=>ctx,setAttribute(){},remove(){}})};
 const map={getCanvasContainer:()=>parent,getPitch:()=>pitch,getTerrain:()=>terrain,getZoom:()=>15,getPixelRatio:()=>3,project:()=>({x:100,y:100})};
 const overlay=createIndependentVehicles(map,{doc,metroMinZoom:13,busMinZoom:13});const data={features:[{id:'b',properties:{id:'b',mode:'bus'},geometry:{coordinates:[126.9,37.5]}}]};
 assert.equal(overlay.draw(data),true);assert.equal(draws,1);assert.equal(overlay.draw(data),true);assert.equal(draws,1);assert.equal(overlay.hit({x:100,y:100}).id,'b');pitch=20;assert.equal(overlay.draw(data),false);assert.equal(overlay.active,false);pitch=0;terrain={};assert.equal(overlay.draw(data),false);overlay.destroy();
});
test('building experiment preserves 5 fill stages and avoids duplicate unused outline/extrusion layers',()=>{
 const source={tiles:['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf']},sources=new Map([['openmaptiles',source]]);
 const layers=['fill','line','fill-extrusion'].map(type=>({id:type,type,source:'openmaptiles','source-layer':'building'}));
 const map={getStyle:()=>({layers:layers.slice(),sources:{openmaptiles:{}}}),getLayer:id=>layers.find(l=>l.id===id),getSource:id=>sources.get(id),addSource:(id,v)=>sources.set(id,v),removeLayer:id=>layers.splice(layers.findIndex(l=>l.id===id),1),addLayer:(l,before)=>{const i=layers.findIndex(x=>x.id===before);layers.splice(i<0?layers.length:i,0,l);}};
 assert.equal(isolateNativeBuildingTiles(map,{visibleGeometryOnly:true}),true);assert.equal(layers.filter(l=>l.type==='fill').length,5);assert.equal(layers.filter(l=>l.type==='line').length,1);assert.equal(layers.filter(l=>l.type==='fill-extrusion').length,1);
});

test('terrain detach is explicitly lab-only, and never occurs on oblique cameras',()=>{
 let pitch=0,calls=0;const map={getPitch:()=>pitch,setTerrain(v){assert.equal(v,null);calls++;}};
 assert.equal(disableLabTerrain(map,renderLabFlags('')),false);
 assert.equal(disableLabTerrain(map,renderLabFlags('?render-lab=terrain')),true);
 pitch=30;assert.equal(disableLabTerrain(map,renderLabFlags('?render-lab=all')),false);assert.equal(calls,1);
});
