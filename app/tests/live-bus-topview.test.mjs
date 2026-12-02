import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {busArtCategory,busArtColor,busRouteRoofLabel,busObservationHeading,updateBusObservations,topViewBusArt,BUS_ICON_EXPRESSION,LIVE_BUS_MIN_ZOOM,advanceBusObservation,withBusHeadlights,TRACKED_BUS_MIN_ZOOM} from '../src/live-bus-art.js';

test('branch and village buses share green with a unified shape; night is blue',()=>{
 assert.equal(busArtCategory('5511'),'branch');assert.equal(busArtCategory('동작03'),'village');
 assert.equal(busArtColor('branch'),busArtColor('village'));
 assert.equal(busArtCategory('N37'),'trunk');
 assert.equal(busArtCategory('6009'),'airport');
 assert.equal(busArtCategory('9401'),'metro');
 assert.equal(busArtCategory('01','5'),'circular');
 assert.equal(busRouteRoofLabel('동작03'),'동작03');
 assert.equal(busRouteRoofLabel('100100389'),'');
});
test('bearing follows geographic motion; stationary and duplicate samples preserve heading',()=>{
 const first={coord:[126.95,37.5],at:1000};
 const north={coord:[126.95,37.5002],at:2000};
 assert.deepEqual(busObservationHeading(first,north),{heading:0,headingKnown:true});
 const east={coord:[126.9503,37.5],at:2000};
 assert.deepEqual(busObservationHeading(first,east),{heading:90,headingKnown:true});
 assert.deepEqual(busObservationHeading({...east,heading:90,headingKnown:true},east),{heading:90,headingKnown:true});
 const rows=[{id:'bus:1',longitude:126.95,latitude:37.5,observedAt:new Date(1000).toISOString()}];
 const a=updateBusObservations(rows);assert.equal(a.get('bus:1').headingKnown,false);
 const b=updateBusObservations([{...rows[0],longitude:126.9503,observedAt:new Date(2000).toISOString()}],a);
 assert.equal(b.get('bus:1').heading,90);
});
test('top view has an equal village body and draws actual route label once',()=>{
 const rects=[],labels=[];const g={beginPath(){},roundRect(...a){rects.push(a)},fill(){},stroke(){},arc(){},moveTo(){},lineTo(){},measureText(t){return {width:t.length*15}},fillText(...a){labels.push(a)},getImageData(){return {data:new Uint8Array(84*168*4)}}};
 const doc={createElement(){return {getContext(){return g}}}};
 assert.equal(topViewBusArt('branch','5511',true,doc).height,168);
 const long=rects[0][3];rects.length=0;
 topViewBusArt('village','동작03',true,doc);
 assert.equal(rects[0][3],long);assert.deepEqual(labels.map(x=>x[0]),['5511','동작03']);
 assert.equal(LIVE_BUS_MIN_ZOOM,15.7);assert.equal(BUS_ICON_EXPRESSION[0],'step');assert.equal(BUS_ICON_EXPRESSION[3],16);
});
test('both bus overlays align icons and rotation to the map without changing metro alignment',()=>{
 const general=readFileSync(new URL('../src/features/liveTransit/index.js',import.meta.url),'utf8');
 const route=readFileSync(new URL('../src/bus-route-overlay.js',import.meta.url),'utf8');
 for(const s of [general,route]){assert.ok(s.includes("'icon-image':BUS_ICON_EXPRESSION"));assert.ok(s.includes("'icon-rotation-alignment':'map','icon-pitch-alignment':'map'"));}
 assert.ok(general.includes("'icon-rotation-alignment':'viewport','icon-pitch-alignment':'viewport'"));
 assert.ok(general.includes('minzoom:busMinZoom'));assert.ok(route.includes('minzoom:SELECTED_BUS_MIN_ZOOM'));
 assert.ok(general.includes("!includeOffscreen&&!busZoomReady()"));
});

test('short GPS steps accumulate without pointing north; stale jumps and route changes reset heading',()=>{
 const routeId='123',a=advanceBusObservation(null,{coord:[126.95,37.5],at:1000,routeId});
 const b=advanceBusObservation(a,{coord:[126.95008,37.5],at:11000,routeId});
 assert.equal(b.headingKnown,false);
 const c=advanceBusObservation(b,{coord:[126.95022,37.5],at:21000,routeId});
 assert.equal(c.headingKnown,true);assert.equal(c.heading,90);
 const duplicate=advanceBusObservation(c,{coord:[126.95,37.51],at:21000,routeId});
 assert.equal(duplicate,c);
 const jump=advanceBusObservation(c,{coord:[126.96,37.51],at:22000,routeId});
 assert.equal(jump.headingKnown,false);
 const changed=advanceBusObservation(c,{coord:[126.9503,37.5],at:31000,routeId:'456'});
 assert.equal(changed.headingKnown,false);
 const stale=advanceBusObservation(c,{coord:[126.9503,37.5],at:221000,routeId});
 assert.equal(stale.headingKnown,false);
});

test('unknown heading does not project an arbitrary directional headlight',()=>{
 const width=84,height=168,data=new Uint8Array(width*height*4);
 for(let y=5;y<163;y++)for(let x=13;x<71;x++)data.set([35,70,120,255],(y*width+x)*4);
 const a=withBusHeadlights({width,height,data},'trunk',false),b=withBusHeadlights({width,height,data},'trunk',true);
 assert.equal(a.height,b.height);
 const bright=y=>{let count=0;for(let k=y;k<y+12;k++)for(let x=13;x<71;x++){const j=(k*width+x)*4;if(a.data[j]>200&&a.data[j+3])count++;}return count;};
 assert.equal(bright(69),0);assert.notDeepEqual(a.data,b.data);assert.deepEqual(a.data.slice(64*width*4,(64+height)*width*4),data);assert.equal(TRACKED_BUS_MIN_ZOOM,12.5);
});
