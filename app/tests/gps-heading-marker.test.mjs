import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {startNavigationCompass,signedHeadingDelta,deviceCompassHeading,shouldFollowMapGps} from '../src/navigation-experience.js';

test('stationary phone rotation supplies absolute heading independently of GPS fixes',()=>{
 const listeners=new Map(),headings=[];let now=0;
 const win={DeviceOrientationEvent:class {},addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:type=>listeners.delete(type)};
 const compass=startNavigationCompass(win,value=>headings.push(value),{now:()=>now,interval:100});
 listeners.get('deviceorientation')({webkitCompassHeading:350,webkitCompassAccuracy:10});
 now=150;listeners.get('deviceorientation')({webkitCompassHeading:10,webkitCompassAccuracy:10});
 assert.equal(headings.length,2);assert.equal(headings[0],350);assert.ok(Math.abs(signedHeadingDelta(headings[1],3))<.01);
 assert.equal(deviceCompassHeading({absolute:true,alpha:270}),90);
 assert.equal(signedHeadingDelta(5,355),10);
 compass.stop();assert.equal(listeners.size,0);
});
test('one ground-aligned GPS marker is shared by all three modes',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 assert.match(main,/gpsCompass=startNavigationCompass\(window,updateGpsDirection,\{requestPermission:false\}\)/);
 assert.match(main,/pitchAlignment:'map',rotationAlignment:'map'/);
 assert.match(main,/signedHeadingDelta\(heading,gpsArrowRotation\)/);
 assert.doesNotMatch(main,/heading-map\.getBearing\(\)/);
 assert.match(main,/marker\.append\(pulse,arrow\)/);
 assert.match(main,/if\(owner!==gpsPositionOwner\(\)\|\|!pos.every\(Number.isFinite\)\)return false/);
 assert.match(main,/if\(time<gpsLastFixAt\)return false/);
 for(const owner of ['map','walk','transit'])assert.ok(main.includes("paintGpsPosition('"+owner+"'"));
 assert.doesNotMatch(main,/\b(?:navMarker|transitGuideMarker)\b/);
 assert.equal((main.match(/gpsMarker=new maplibregl\.Marker/g)||[]).length,1);
 assert.match(main,/if\(wasGuiding\)releaseGuideGpsMarker\(\)/);
 assert.match(main,/if\(wasActive\)releaseGuideGpsMarker\(\)/);
});


test('map GPS keeps the camera still through stationary jitter and bounds follow frequency',()=>{
 const policy=(distance,accuracy,now,lastCameraAt=0,extra={})=>shouldFollowMapGps({distance,accuracy,now,lastCameraAt,...extra});
 assert.equal(policy(0,10,0,0,{initial:true}),true);
 assert.equal(policy(100,10,0,0,{initial:true,moving:true}),false);
 for(let t=1000;t<=60000;t+=1000)assert.equal(policy(22,40,t),false);
 assert.equal(policy(80,10,1000),false);
 assert.equal(policy(80,10,3000),true);
 assert.equal(policy(80,10,3000,0,{moving:true}),false);
 assert.equal(policy(80,10,4000,3000),false);
 assert.equal(policy(80,10,6000,3000),true);
 assert.equal(policy(18,0,6000),false);
});
test('normal map GPS updates raw position independently of camera and status UI',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 const callback=main.slice(main.indexOf('function onGpsPosition('),main.indexOf('function stopGpsTracking('));
 assert.match(callback,/paintGpsPosition\('map'/);
 assert.match(callback,/shouldFollowMapGps\(/);
 assert.match(callback,/moving:map\.isMoving\(\)/);
 assert.doesNotMatch(callback,/renderGpsStatus\(/);
 assert.match(callback,/else map\.easeTo\(\{center:\[lng,lat\],duration:250\}\)/);
 assert.match(main,/gpsLastFixAt=time;gpsLastPosition=pos/);
});


// Execute the actual production camera methods with deterministic GPS and map
// inputs. Keep the source as the only implementation, not a copied policy.
function routeGpsHarness({alreadyWatching=false}={}){
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 const code=main.slice(main.indexOf('function routeEntryGpsActive(){'),main.indexOf("document.getElementById('current-location').addEventListener"));
 const calls=[],watches=[];
 const ctx={app:{dataset:{tab:'route',djRouteScreenV3:'1'},classList:{contains:()=>false}},
 document:{hidden:false,getElementById:()=>({shadowRoot:{querySelector:s=>({getBoundingClientRect:()=>s==='.route-panel'?{bottom:500}:{top:750}})}})},
 mapReady:true,map:{getContainer:()=>({getBoundingClientRect:()=>({top:0,bottom:850})}),getZoom:()=>12.5,easeTo:opts=>calls.push(opts),flyTo:opts=>calls.push(opts)},
 performance:{now:()=>100},gpsFollow:true,gpsCameraNeedsCenter:true,gpsLastCameraAt:-Infinity,routeGpsCenterPending:false,gpsWatchId:alreadyWatching?1:null,gpsStarting:false,gpsLastPosition:alreadyWatching?[126.95,37.50]:null,gpsLastAccuracy:8,gpsCompass:null,
 gpsPositionOwner:()=> 'map',paintGpsPosition:()=>true,outsideDistrictAlert:{check(){}},boundaryGeometry:null,hasLocationSupport:()=>true,startNavigationCompass:()=>({stop(){}}),window:{},updateGpsDirection(){},toast(){},renderGpsStatus(){},startDeviceWatch:async callback=>{watches.push(callback);return 1;}};
 vm.createContext(ctx);vm.runInContext(code,ctx);
 return {ctx,calls,watches,fix:()=>ctx.onGpsPosition({coords:{longitude:126.96,latitude:37.51,accuracy:8},timestamp:100})};
}
test('route editor GPS uses the crosshair and delegates only to current-location',()=>{
 const src=readFileSync(new URL('../src/route-screen-v3.js',import.meta.url),'utf8');
 const tools=src.slice(src.indexOf('<div class="tools"'),src.indexOf('<button type="button" class="action"'));
 assert.equal((tools.match(/<button /g)||[]).length,1);
 assert.match(tools,/data-v3="locate"[^>]*>[\s\S]*?<circle/);
 assert.match(src,/listen\(q\('\[data-v3="locate"\]'\),'click',\(\)=>byId\('current-location'\)\?\.click\(\)\)/);
 assert.doesNotMatch(src,/byId\('center-dongjak'\)/);
});
test('route GPS first permission fix recenters once in visible gap, not district overview',async()=>{
 const {ctx,calls,watches,fix}=routeGpsHarness();
 await ctx.startGpsTracking({manual:true});assert.equal(watches.length,1);assert.equal(calls.length,0);
 fix();assert.equal(calls.length,1);assert.equal(calls[0].center[0],126.96);assert.equal(calls[0].center[1],37.51);assert.equal(calls[0].offset[1],200);assert.equal(calls[0].zoom,15.5);
 fix();assert.equal(calls.length,1);assert.equal(ctx.routeGpsCenterPending,false);
});
test('route GPS existing watch recenters immediately without another watch',async()=>{
 const {ctx,calls,watches,fix}=routeGpsHarness({alreadyWatching:true});
 await ctx.startGpsTracking({manual:true});assert.equal(calls.length,1);assert.equal(calls[0].center[0],126.95);assert.equal(watches.length,0);
 fix();assert.equal(calls.length,1);
});
test('route GPS does not move hidden route camera after leaving before the fix',async()=>{
 const {ctx,calls,fix}=routeGpsHarness();await ctx.startGpsTracking({manual:true});ctx.app.dataset.tab='community';fix();assert.equal(calls.length,0);assert.equal(ctx.routeGpsCenterPending,false);
});
