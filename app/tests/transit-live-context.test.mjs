import test from 'node:test';
import assert from 'node:assert/strict';
import {setLiveArrivalContext,liveArrivalSummary,createLiveObservationStore,decorateContextBus,setLiveBusContext,liveBusContext,busArrivalVehicleId,metroVehicleId,linkBusArrival,linkMetroArrival} from '../src/transit-live-context.mjs';
import {parseSeoulBusArrival,parseSeoulSubwayArrival} from '../src/transport-data.js';
import {sharedLiveScope} from '../functions/api/transport/live-vehicles.js';
import {routeVehicleGroups} from '../src/bus-route-detail-model.mjs';
test('arrival identities are preserved and never guessed from route or plate',()=>{
 const [row]=parseSeoulBusArrival({msgBody:{itemList:[{rtNm:'752',busRouteId:'100100752',vehId1:'123456789',vehId2:'0',arrmsg1:'6분 후'}]}});
 assert.equal(row.arrivalVehicleId,'bus:123456789');assert.equal(row.nextArrivalVehicleId,undefined);
 assert.equal(linkBusArrival(row,[{id:'bus:other',routeId:row.routeId}]).state,'unlocated');
 assert.equal(linkBusArrival(row,[{id:row.arrivalVehicleId,routeId:row.routeId}]).state,'matched');
 assert.equal(linkBusArrival({...row,arrivalVehicleId:''},[]).state,'unidentified');
 assert.equal(busArrivalVehicleId('0'),'');
});
test('metro identity uses line, train number and verified direction',()=>{
 const [row]=parseSeoulSubwayArrival({realtimeArrivalList:[{subwayId:'1007',btrainNo:'77',updnLine:'상행',recptnDt:'2026-12-01 19:19:00',arvlMsg2:'6분 후'}]});
 assert.equal(row.trainNo,'77');assert.equal(row.observedAt,'2026-12-01T10:19:00.000Z');
 assert.equal(metroVehicleId('7호선','77','상행'),metroVehicleId('7호선','77','0'));
 assert.equal(linkMetroArrival(row,[{line:'7호선',trainNo:'77',direction:'1'}]).state,'unlocated');
 assert.equal(linkMetroArrival(row,[{line:'7호선',trainNo:'77',direction:'0'}]).state,'matched');
});
test('map context prioritizes real route IDs with a bounded provider budget',()=>{
 setLiveBusContext([{routeId:'100100752'},{routeId:'100100752'},{routeId:'bad'},...Array.from({length:10},(_,i)=>({routeId:String(100100000+i)}))]);
 assert.equal(liveBusContext()[0],'100100752');assert.equal(liveBusContext().length,8);setLiveBusContext([]);
});
test('aggregate and selected route requests share the same successful scoped snapshot',async()=>{
 const cache=new Map(),store={match:async key=>cache.get(key.url)?.clone(),put:async(key,value)=>{cache.set(key.url,value.clone());}};
 const request=new Request('https://example.test/api/transport/live-vehicles?modes=bus');
 const selected=new Request(request.url+'&routeId=100100752');let loads=0;
 const load=async()=>({list:[{id:'bus:1'}],serial:++loads});
 const [a,b]=await Promise.all([sharedLiveScope(store,request,'bus','100100752',10,load),sharedLiveScope(store,selected,'bus','100100752',10,load)]);
 assert.deepEqual(a,b);assert.equal(loads,1);
 assert.deepEqual(await sharedLiveScope(store,selected,'bus','100100752',10,load),a);
 assert.equal(loads,1);
 assert.notDeepEqual(await sharedLiveScope(store,request,'metro','7호선',20,load),a);
});
test('conflicting official stop identifiers do not falsely place a bus near the stop',()=>{
 const stops=[{seq:1,stationId:'a'},{seq:2,stationId:'b'},{seq:3,stationId:'c'}];
 const v={id:'bus:1',nextStopId:'c',sectionOrder:1};
 assert.deepEqual(routeVehicleGroups(stops,[v]).unplaced,[v]);
});

test('newer scoped client snapshots propagate without erasing other lines or regressing',()=>{
 const now=Date.parse('2026-12-01T10:19:30Z'),store=createLiveObservationStore({now:()=>now}),events=[];
 const unsubscribe=store.subscribe(r=>events.push(r.scope));
 const payload=(scope,at,rows)=>({ok:true,updatedAt:at,observations:{bus:{[scope]:at}},bus:rows});
 const first='2026-12-01T10:19:00Z',second='2026-12-01T10:19:20Z';
 store.accept(payload('100100752',first,[{id:'bus:1',routeId:'100100752'}]));
 store.accept(payload('100100751',first,[{id:'bus:2',routeId:'100100751'}]));
 store.accept(payload('100100752',second,[{id:'bus:3',routeId:'100100752'}]));
 const old=store.accept(payload('100100752',first,[{id:'bus:1',routeId:'100100752'}]));
 assert.equal(old.bus[0].id,'bus:3');assert.equal(store.read('bus','100100751').rows[0].id,'bus:2');
 assert.deepEqual(events,['100100752','100100751','100100752']);
 unsubscribe();store.accept(payload('100100752','2026-12-01T10:19:25Z',[]));
 assert.equal(store.read('bus','100100752').rows.length,0);assert.equal(events.length,3);
});
test('context route labels remain human-readable after a scoped position response',()=>{
 setLiveBusContext([{routeId:'100100752',route:'752',routeType:'3'}]);
 assert.deepEqual(decorateContextBus({id:'bus:1',routeId:'100100752',routeName:'100100752'}),{id:'bus:1',routeId:'100100752',routeName:'752',routeType:'3'});
 setLiveBusContext([]);
});

test('same vehicle but contradictory stop sequence is reported rather than silently reconciled',()=>{
 const [row]=parseSeoulBusArrival({msgBody:{itemList:[{rtNm:'752',busRouteId:'100100752',vehId1:'123',sectOrd1:'12',staOrd:'17',repTm1:'20261201191900',arrmsg1:'6분 후'}]}});
 assert.equal(row.arrivalObservedAt,'2026-12-01T10:19:00.000Z');
 assert.equal(row.arrivalSectionOrder,12);assert.equal(row.arrivalStopOrder,17);
 assert.equal(linkBusArrival(row,[{id:'bus:123',routeId:'100100752',sectionOrder:16}]).conflict,true);
 const now=Date.parse('2026-12-01T10:19:30Z');
 setLiveArrivalContext('bus',{name:'남성역'},[row],now);
 assert.equal(liveArrivalSummary({mode:'bus',id:'bus:123',routeId:'100100752'},now),'남성역 도착정보: 6분 후');
 assert.equal(liveArrivalSummary({mode:'bus',id:'bus:123',routeId:'100100752'},now+46000),'');
 assert.equal(liveArrivalSummary({mode:'bus',id:'bus:123',routeId:'100100751'},now),'');
 setLiveArrivalContext('bus',null,[]);
});
test('later request receipt cannot regress the provider observation for a vehicle',()=>{
 const now=Date.parse('2026-12-01T10:19:30Z'),store=createLiveObservationStore({now:()=>now});
 const payload=(stamp,observedAt,sectionOrder)=>({ok:true,observations:{bus:{'100100752':stamp}},bus:[{id:'bus:1',routeId:'100100752',observedAt,sectionOrder}]});
 store.accept(payload('2026-12-01T10:19:10Z','2026-12-01T10:19:09Z',5));
 store.accept(payload('2026-12-01T10:19:20Z','2026-12-01T10:19:00Z',4));
 assert.equal(store.read('bus','100100752').rows[0].sectionOrder,5);
});

test('follow-mode sparse route snapshots retain public route number, color and new coordinates for every bus',async()=>{
 const {busArtCategory,busArtColor,busRouteRoofLabel}=await import('../src/live-bus-art.js');
 const {busToFeatures}=await import('../src/features/liveTransit/normalize.js');
 let now=Date.parse('2026-12-02T08:18:00Z');
 const store=createLiveObservationStore({now:()=>now});
 const id='100100029',other='100100752',stamp=()=>new Date(now).toISOString();
 const bus=(id,routeId,routeName,routeType,longitude=126.94)=>({id,routeId,routeName,routeType,longitude,latitude:37.51,observedAt:stamp()});
 const accept=(route,rows)=>store.accept({ok:true,observations:{bus:{[route]:stamp()}},bus:rows});
 accept(id,[bus('bus:1',id,'150','3'),bus('bus:2',id,'150','3')]);
 accept(other,[bus('bus:4',other,'5517','4')]);
 now+=12000;
 const next=accept(id,[bus('bus:1',id,id,'',126.941),bus('bus:2',id,'','',126.942),bus('bus:3',id,id,'',126.943)]);
 assert.equal(next.bus.length,3);
 assert.ok(next.bus.every(r=>r.routeName==='150'&&r.routeType==='3'));
 assert.equal(next.bus[0].longitude,126.941);
 assert.equal(store.read('bus',other).rows[0].routeName,'5517');
 const features=busToFeatures(next.bus,{},now);
 assert.ok(features.every(f=>f.properties.name==='150'&&f.properties.color===busArtColor(busArtCategory('150','3'))));
 assert.ok(features.every(f=>busRouteRoofLabel(f.properties.name)==='150'));
 now+=12000;accept(id,[]);now+=12000;
 assert.equal(accept(id,[bus('bus:5',id,id,'')]).bus[0].routeName,'150');
 const unknown=busToFeatures([bus('bus:6','100100030','100100030','')],{},now)[0];
 assert.equal(unknown.properties.name,'버스');assert.equal(busRouteRoofLabel(unknown.properties.name),'');
});
test('verified route metadata survives context clearing and never leaks to another route',()=>{
 const id='100100028';setLiveBusContext([{routeId:id,route:'5517',routeType:'4'}]);setLiveBusContext([]);
 assert.equal(decorateContextBus({id:'bus:x',routeId:id,routeName:id}).routeName,'5517');
 assert.equal(decorateContextBus({id:'bus:x',routeId:'100100027',routeName:'100100027'}).routeName,'100100027');
});
