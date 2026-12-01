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

import {slimMapTextHalos,LABEL_HALO_MAX_PX} from '../src/map-label-halo.js';
import {installHangangBridgeLabels} from '../src/hangang-bridge-labels.js';
import {clipBasemapLabelsToDistrict,restoreBasemapLabelsOutsideDistrict} from '../src/ui-environment.js';
test('bridge owner and global halo cap reach a fixed point across repeated idle events',()=>{
 const layers=[],sources=new Map(),events=new Map();let writes=0;
 const map={getStyle:()=>({layers}),getLayer:id=>layers.find(l=>l.id===id),addLayer:l=>layers.push(l),addSource:(id,s)=>sources.set(id,s),getSource:id=>sources.get(id),getPaintProperty:(id,k)=>map.getLayer(id)?.paint?.[k],setPaintProperty:(id,k,v)=>{writes++;map.getLayer(id).paint[k]=v;},on:(e,f)=>{if(!events.has(e))events.set(e,new Set());events.get(e).add(f);},off:(e,f)=>events.get(e)?.delete(f),once(){},moveLayer:id=>{const i=layers.findIndex(l=>l.id===id);if(i>=0)layers.push(...layers.splice(i,1));}};
 const dispose=installHangangBridgeLabels(map,{fetchImpl:async()=>({ok:false,status:503})});
 for(let i=0;i<2;i++){slimMapTextHalos(map);for(const cb of events.get('idle')||[])cb();}
 const before=writes;
 for(let i=0;i<10;i++){slimMapTextHalos(map);for(const cb of events.get('idle')||[])cb();}
 assert.equal(writes,before);for(const id of ['dj-hangang-bridge-geometry-labels','dj-hangang-bridge-osm-labels'])assert.equal(map.getPaintProperty(id,'text-halo-width'),LABEL_HALO_MAX_PX);dispose();
});
test('district label clip does not overwrite canonical bus filters, including hidden fallback and border buffer',()=>{
 const ids=['dj-basemap-bus-pictogram','transport-bus-names','transport-bus-names-close','dongjak-zoom-busstop-names','ordinary'];
 const boundary={type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,0]]]};
 const filters=new Map(ids.map(id=>[id,id==='dj-basemap-bus-pictogram'?['==',1,0]:['==',1,1]]));const writes=[];
 const map={getStyle:()=>({layers:ids.map(id=>({id,type:'symbol'}))}),getLayer:()=>true,getFilter:id=>filters.get(id),setFilter:(id,v)=>{writes.push(id);filters.set(id,v);},on(){},off(){}};
 clipBasemapLabelsToDistrict(map,boundary);assert.deepEqual(writes,['ordinary']);assert.deepEqual(filters.get(ids[0]),['==',1,0]);restoreBasemapLabelsOutsideDistrict(map);
});

import {nativeBusRenderFilter,isNativeBusBlockedFilter,busFilterNearDistrict} from '../src/bus-stop-dedup.js';
import {applyBaseLayerVisibility} from '../src/base-layer-controls.js';
test('native bus fallback uses valid constant-false expression and respects both sentinel formats',()=>{
 const hidden=nativeBusRenderFilter(['==',1,0]);assert.deepEqual(hidden,['==',['literal',1],0]);assert.ok(isNativeBusBlockedFilter(hidden));assert.ok(isNativeBusBlockedFilter(['==',1,0]));assert.deepEqual(nativeBusRenderFilter(busFilterNearDistrict(['==',1,1],null)),hidden);
 const normal=['==',['get','class'],'bus'];assert.equal(nativeBusRenderFilter(normal),normal);assert.equal(isNativeBusBlockedFilter(normal),false);
 let visibility='visible';const map={getLayer:id=>id==='dj-basemap-bus-pictogram'?{}:null,getFilter:()=>hidden,getLayoutProperty:()=>visibility,setLayoutProperty:(id,k,v)=>{visibility=v;}};
 applyBaseLayerVisibility(map,{bus:true});assert.equal(visibility,'none');
});

import {vehicleDirtyRegion,vehicleIntersects} from '../src/features/liveTransit/independent-vehicles.mjs';
import {applyBusStopLabelTheme} from '../src/bus-stop-label-theme.js';
test('vehicle dirty region covers old/new rotated footprint and overlapping unchanged sprites',()=>{
 const make=(id,x,y,rot=0)=>({f:{id,properties:{}},key:id,x,y,scale:1,rot,image:{canvas:{width:60,height:30},ratio:3},beam:null});
 const old=[make('a',40,40),make('b',60,40),make('c',250,250)];const next=[make('a',55,40,Math.PI/2),old[1],old[2]];
 const r=vehicleDirtyRegion(old,next,390,844,3);assert.ok(r&&r.x<=28&&r.x+r.w>=62);assert.ok(vehicleIntersects(old[1],r));assert.equal(vehicleIntersects(old[2],r),false);assert.equal(vehicleDirtyRegion(next,next,390,844,3),null);assert.equal(vehicleDirtyRegion(old,[old[1],old[0],old[2]],390,844,3),null);
});
test('bus label style converges without repeated paint/zoom writes at the selected text scale',()=>{
 const id='transport-bus-names',layout={},paint={};let writes=0;const layer={id,minzoom:18,maxzoom:19};const map={getLayer:key=>key===id?layer:null,getStyle:()=>({layers:[layer]}),getLayoutProperty:(_,k)=>layout[k],setLayoutProperty:(_,k,v)=>{writes++;layout[k]=v;},getPaintProperty:(_,k)=>paint[k],setPaintProperty:(_,k,v)=>{writes++;paint[k]=v;},setLayerZoomRange:()=>writes++};applyBusStopLabelTheme(map,'light','large');const count=writes;assert.ok(count>0);applyBusStopLabelTheme(map,'light','large');assert.equal(writes,count);
});

test('phone production defaults enable verified rendering modes without diagnostic UI; explicit baseline overrides',()=>{assert.deepEqual(renderLabFlags('',{production:true}),{enabled:false,idle:true,vehicles:true,terrain:true,buildings:true});assert.deepEqual(renderLabFlags('?render-lab=baseline',{production:true}),{enabled:true,idle:false,vehicles:false,terrain:false,buildings:false});});
test('demand renderer preserves the full latest bus motion animation window',()=>{const features=[{properties:{id:'b',mode:'bus'}}],payload={metro:[],bus:[{id:'b',observedAt:time}]},busMotions=new Map([['b',{started:now,duration:4000}]]);assert.equal(nextVehicleRenderDelay({...base,visible:{metro:false,bus:true},payload,features,busMotions,now:now+3000}),64);assert.ok(nextVehicleRenderDelay({...base,visible:{metro:false,bus:true},payload,features,busMotions,now:now+4001})>64);});

test('demand scheduling retains bounded bus prediction after interpolation',()=>{const features=[{properties:{id:'b',mode:'bus'}}],payload={metro:[],bus:[{id:'b',observedAt:time}]},busMotions=new Map([['b',{started:now,duration:4000,prediction:{duration:10000}}]]);assert.equal(nextVehicleRenderDelay({...base,visible:{metro:false,bus:true},payload,features,busMotions,now:now+9000}),64);assert.ok(nextVehicleRenderDelay({...base,visible:{metro:false,bus:true},payload,features,busMotions,now:now+14001})>64);});
