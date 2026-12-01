import test from 'node:test';
import assert from 'node:assert/strict';
import {createBusRouteCache,makeBusMotion,addBusPrediction,sampleBusMotion} from '../src/live-bus-motion.js';
import {transitSnapshotUrl} from '../src/features/liveTransit/startup-feed.mjs';
import {onRequestGet} from '../functions/api/transport/live-vehicles.js';
const A=[126.95,37.5],B=[126.951,37.5],route={routeId:'100100123',coordinates:[A,B],stops:[{seq:1,stationId:'1',lng:A[0],lat:A[1]},{seq:2,stationId:'2',lng:B[0],lat:B[1]}]};
test('recent observed ETA advances before first rendered frame and never crosses next stop',()=>{
 const now=1000000,m=makeBusMotion(null,[126.9502,37.5],route,{sectionOrder:1,nextStopId:'2',nextStopEtaSeconds:40},now);
 const predicted=addBusPrediction(m,null,now-20000,undefined);
 assert.ok(Math.abs(sampleBusMotion(predicted,now).coordinates[0]-126.9506)<.00001);
 assert.ok(Math.abs(sampleBusMotion(predicted,now+20000).coordinates[0]-B[0])<.00001);
 const arrived=addBusPrediction(m,null,now-41000,undefined);
 assert.ok(Math.abs(sampleBusMotion(arrived,now).coordinates[0]-B[0])<.00001);
});
test('route geometry is reusable immediately across overlay restarts',async()=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};let calls=0;
 const fetcher=async()=>{calls++;return {ok:true,json:async()=>route};};
 const first=createBusRouteCache(fetcher,undefined,{storage});await first.load(route.routeId);first.destroy();
 const second=createBusRouteCache(fetcher,undefined,{storage});
 assert.deepEqual(second.get(route.routeId).coordinates,route.coordinates);await second.load(route.routeId);
 assert.equal(calls,1);second.destroy();
});
test('cache-only snapshot request without shared DB never invokes official API',async()=>{
 const old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('unexpected');};
 try{const res=await onRequestGet({request:new Request('https://example.test'+transitSnapshotUrl('bus')),env:{SEOUL_BUS_SERVICE_KEY:'test'}});
 assert.equal(res.status,200);const data=await res.json();assert.equal(data.cacheOnly,true);assert.deepEqual(data.bus,[]);assert.equal(calls,0);
 }finally{globalThis.fetch=old;}
});
