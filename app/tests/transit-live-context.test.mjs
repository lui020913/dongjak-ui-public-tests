import test from 'node:test';
import assert from 'node:assert/strict';
import {setLiveBusContext,liveBusContext,busArrivalVehicleId,metroVehicleId,linkBusArrival,linkMetroArrival} from '../src/transit-live-context.mjs';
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
