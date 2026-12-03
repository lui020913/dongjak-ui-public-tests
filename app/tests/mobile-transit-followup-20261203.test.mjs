import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {smoothNoryangjinRailDisplay,mappedLocalRailPaths,preferMappedLocalRail,displayRailCollection} from '../src/mapped-local-rail.mjs';
import {fixedRailCollection} from '../src/fixed-rail-lines.js';
import {alignNamseongDisplayRail} from '../src/namseong-display-alignment.mjs';
import {featuredPlaceCollection,NORYANGJIN_MARKET} from '../src/featured-place-labels.js';
import {placeData} from '../src/place-details.js';
import {plannedBusFeatures,serviceDate} from '../src/features/liveTransit/planned-transit.mjs';
import {DEFAULT_BUS_SPEED_KMH,makeBusMotion,addBusPrediction,sampleBusMotion} from '../src/live-bus-motion.js';
import {transitSnapshotUrl} from '../src/features/liveTransit/startup-feed.mjs';
import {attachLiveTransitOverlay,LIVE_SOURCE} from '../src/features/liveTransit/index.js';
import {haversineMeters} from '../src/features/liveTransit/geometry.js';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const now=Date.parse('2026-12-03T01:01:00Z');
const route={routeId:'100100123',coordinates:[[126.94,37.513],[126.945,37.513]],stops:[{seq:1,lng:126.94,lat:37.513,firstTime:'10:00',lastTime:'22:00',name:'A'},{seq:2,lng:126.945,lat:37.513,firstTime:'10:05',lastTime:'22:05',name:'B'}],schedule:{serviceDate:serviceDate(now),headwayMinutes:10,routeName:'150',routeType:'3'}};
function mockMap(){return {sources:new Map(),layers:new Map(),events:new Map(),getZoom:()=>17,isStyleLoaded:()=>true,getSource(id){return this.sources.get(id)},addSource(id,s){this.sources.set(id,{...s,setData(data){this.data=data}})},getLayer(id){return this.layers.get(id)},addLayer(l){this.layers.set(l.id,l)},removeLayer(id){this.layers.delete(id)},removeSource(id){this.sources.delete(id)},on(n,f){this.events.set(n,f)},off(n){this.events.delete(n)}};}

test('mobile line 9 display straightens the actual bundled market-front gap without mutating raw or other lines',()=>{
 const paths=mappedLocalRailPaths(JSON.parse(read('public/data/transport/seoul-rail-network-single-fa75e12.geojson')));
 const raw=preferMappedLocalRail(fixedRailCollection(),paths).collection,before=JSON.stringify(raw);
 const desktop=displayRailCollection(raw,alignNamseongDisplayRail),mobile=displayRailCollection(raw,alignNamseongDisplayRail,{mobile:true});
 assert.equal(JSON.stringify(raw),before);assert.notDeepEqual(mobile,desktop);
 assert.equal(mobile.features.length,desktop.features.length);
 let changed=0;
 for(let i=0;i<mobile.features.length;i++){
  const a=desktop.features[i],b=mobile.features[i];if(a.properties.line!=='9호선'){assert.deepEqual(b,a);continue;}
  assert.equal(a.geometry.coordinates.length,b.geometry.coordinates.length);
  for(let j=0;j<a.geometry.coordinates.length;j++){
   const x=a.geometry.coordinates[j],y=b.geometry.coordinates[j];assert.equal(x[0],y[0]);assert.ok(haversineMeters(x,y)<=12.1);
   if(x[0]<=126.93633||x[0]>=126.94456)assert.deepEqual(x,y);
   if(x[1]!==y[1])changed++;
  }
 }
 assert.ok(changed>0);assert.deepEqual(smoothNoryangjinRailDisplay({features:[]}),{features:[]});
 const bridges=mobile.features.filter(f=>f.properties.line==='9호선'&&f.properties.displayGap&&f.geometry.coordinates.some(p=>p[0]>126.937&&p[0]<126.939));
 assert.ok(bridges.length>0);
 for(const f of bridges)for(const p of f.geometry.coordinates){const expected=37.51338+(p[0]-126.93633)/(.94456-.93633)*.00037;assert.ok(Math.abs(expected-p[1])<1e-8);}
});
test('mobile market point has official address/contact and desktop five-place collection stays unchanged',()=>{
 assert.equal(featuredPlaceCollection().features.length,5);
 const market=featuredPlaceCollection({includeMarket:true}).features.find(f=>f.properties.name==='노량진수산시장');
 assert.deepEqual(market.geometry.coordinates,[126.941373,37.515236]);
 assert.equal(market.properties.facilityIcon,'dj912-poi-store');
 const data=placeData(NORYANGJIN_MARKET);assert.equal(data.address,'서울특별시 동작구 노들로 674');assert.equal(data.phone,'02-2254-8000');assert.equal(data.website,'https://www.susansijang.co.kr/');
 assert.match(read('src/featured-place-labels.js'),/includeMarket\?\[\.\.\.IMPORTANT_PLACES,NORYANGJIN_MARKET\]/);
});
test('startup estimated bus uses city average ahead of learned time; quota fallback retains published/learned time',()=>{
 const learning={estimate:()=>({seconds:300,samples:10})};
 const [a]=plannedBusFeatures([route],learning,now,{startupAverage:true});
 const [b]=plannedBusFeatures([route],learning,now);
 assert.ok(a.properties.planned);assert.match(a.properties.planSource,/표정속도/);
 assert.ok(Math.abs(haversineMeters(route.coordinates[0],a.geometry.coordinates)-60*DEFAULT_BUS_SPEED_KMH/3.6)<1);
 assert.ok(a.geometry.coordinates[0]>b.geometry.coordinates[0]);
 assert.deepEqual(plannedBusFeatures([{...route,schedule:null}],learning,now,{startupAverage:true}),[]);
 assert.deepEqual(plannedBusFeatures([route],learning,now+86400000,{startupAverage:true}),[]);
 assert.equal(transitSnapshotUrl('bus',undefined,[],true),'/api/transport/live-vehicles?modes=bus&snapshot=1&startupPlan=1');
 assert.equal(transitSnapshotUrl('metro',undefined,[],true),'/api/transport/live-vehicles?modes=metro&snapshot=1');
});
test('startup cache estimate moves before the first live response and disappears when actual vehicle arrives',async()=>{
 const originalNow=Date.now,originalWindow=globalThis.window;
 let clock=now;Date.now=()=>clock;
 globalThis.window={localStorage:{getItem:k=>k==='dj-bus-route-geometry-v2'?JSON.stringify([[route.routeId,{at:now,route}]]):null,setItem(){}}};
 const map=mockMap();let resolveFeed,calls=0;
 const overlay=attachLiveTransitOverlay(map,{streamBuses:true,startupBusPlanning:true,renderIntervalMs:16,getVehicles:()=>{calls++;return new Promise(r=>resolveFeed=r);}});
 const get=()=>map.getSource(LIVE_SOURCE)?.data?.features||[];
 try{
  overlay.setModes({metro:false,bus:true});overlay.start();await wait(30);
  assert.equal(calls,1);assert.ok(get().some(f=>f.properties.planned));const start=get()[0].geometry.coordinates[0];
  clock+=5000;await wait(45);assert.ok(get()[0].geometry.coordinates[0]>start);
  resolveFeed({bus:[{id:'bus:real',routeId:route.routeId,longitude:126.941,latitude:37.513,observedAt:new Date(clock).toISOString()}],metro:[]});
  await wait(50);assert.equal(get().length,1);assert.equal(get()[0].id,'bus:real');assert.ok(!get()[0].properties.planned);assert.equal(calls,1);
 }finally{overlay.destroy();Date.now=originalNow;if(originalWindow===undefined)delete globalThis.window;else globalThis.window=originalWindow;}
});
test('terminal grid collapses hidden tracks, arrival message is inset, and TIP and close share live dock ownership',()=>{
 const css=read('src/mobile-ui/current.css'),coordinator=read('src/public-ui-mobile-surface-coordinator.js'),marquee=read('src/v854-tip-marquee.js');
 const block=css.split('/* Mobile terminal adjacency and empty arrival inset:')[1];assert.ok(block);
 assert.match(block,/@layer request-completion/);assert.match(block,/:has\(>\.metro-rail-previous\[hidden\]\)/);
 assert.match(block,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important/);assert.match(block,/\.dj-metro-direction-empty\{[^}]*padding:12px 10px!important/);
 assert.match(block,/data-dj-live-vehicle-dock-open="true"\] :is\(#dj840-map-tip,#dj-user-tip-close\)/);
 assert.match(coordinator,/djLiveVehicleDockOpen!==\'true\'/);assert.match(coordinator,/attributeFilter:\[\'hidden\',\'data-tab\',\'data-dj-live-vehicle-dock-open\'\]/);
 assert.match(marquee,/djLiveVehicleDockOpen===\'true\'/);
});

test('confirmed cached vehicle prefers average while waiting and fresh ETA regains precedence; stopped bus does not move',()=>{
 const actualRoute={...route,stops:route.stops.map((s,i)=>({...s,stationId:String(i+1)}))};
 const props={nextStopId:'2',sectionOrder:1,nextStopEtaSeconds:120};
 const m=makeBusMotion(null,[126.941,37.513],actualRoute,props,now);
 assert.ok(m.match.confirmedSection);
 const cached=addBusPrediction(m,null,now,undefined,null,{startupAverage:true});
 assert.equal(cached.prediction.source,'city-average');
 assert.ok(Math.abs(haversineMeters(sampleBusMotion(cached,now).coordinates,sampleBusMotion(cached,now+5000).coordinates)-5*DEFAULT_BUS_SPEED_KMH/3.6)<.2);
 const fresh=addBusPrediction(m,null,now,undefined,null);assert.equal(fresh.prediction.source,'next-stop-eta');
 assert.equal(addBusPrediction({...m,atStop:true},null,now,undefined,null,{startupAverage:true}).prediction,undefined);
});

test('market uses one native facility symbol, not a second featured dot, and the native click owner is retained',async()=>{
 const {installFeaturedPlaceLabels,FEATURED_MARKET_ICON,FEATURED_PLACES_DOTS,FEATURED_PLACES_SOURCE}=await import('../src/featured-place-labels.js');
 const prev=globalThis.window;
 globalThis.window={innerWidth:390,matchMedia:()=>({matches:true}),addEventListener(){},removeEventListener(){}};
 const map=mockMap();
 try{
  const dispose=installFeaturedPlaceLabels({map});
  assert.equal(map.getSource(FEATURED_PLACES_SOURCE).data.features.filter(f=>f.properties.name===NORYANGJIN_MARKET.name).length,1);
  const layer=map.getLayer(FEATURED_MARKET_ICON);
  assert.equal(layer.type,'symbol');assert.deepEqual(layer.layout['icon-image'],['get','facilityIcon']);
  assert.deepEqual(layer.filter,['==',['get','name'],NORYANGJIN_MARKET.name]);
  assert.deepEqual(map.getLayer(FEATURED_PLACES_DOTS).filter,['!=',['get','name'],NORYANGJIN_MARKET.name]);
  dispose();
 }finally{if(prev===undefined)delete globalThis.window;else globalThis.window=prev;}
});
