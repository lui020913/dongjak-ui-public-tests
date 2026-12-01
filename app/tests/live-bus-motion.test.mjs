import test from 'node:test';
import assert from 'node:assert/strict';
import {matchBusObservation,makeBusMotion,sampleBusMotion,createBusRouteCache} from '../src/live-bus-motion.js';
import {projectOnLine} from '../src/features/liveTransit/geometry.js';
const A=[126.95,37.5],B=[126.951,37.5],C=[126.951,37.501];
const route={routeId:'100100123',coordinates:[A,B,C],stops:[{seq:1,stationId:'1',lng:A[0],lat:A[1]},{seq:2,stationId:'2',lng:B[0],lat:B[1]},{seq:3,stationId:'3',lng:C[0],lat:C[1]}]};
test('first observation aligns to the official stop section, even without a previous GPS reading',()=>{
 const match=matchBusObservation([126.9505,37.50008],route,{sectionOrder:1,nextStopId:'2'});
 assert.ok(match.headingKnown);assert.equal(Math.round(match.heading),90);assert.equal(match.point[1],37.5);
 assert.equal(matchBusObservation([126.95,37.503],route,{}),null);
});
test('motion follows the corner instead of cutting through buildings; no extrapolation beyond observation',()=>{
 const first=makeBusMotion(null,[126.9505,37.5],route,{sectionOrder:1,nextStopId:'2'},1000);
 const second=makeBusMotion(first,[126.951,37.5005],route,{sectionOrder:2,nextStopId:'3'},2000,4000);
 for(let at=2000;at<=6000;at+=250){const s=sampleBusMotion(second,at);assert.ok(projectOnLine(route.coordinates,s.coordinates).errorMeters<.01);}
 assert.deepEqual(sampleBusMotion(second,10000).coordinates,sampleBusMotion(second,6000).coordinates);
 assert.equal(Math.round(sampleBusMotion(second,6000).heading),0);
});
test('route cache deduplicates concurrent requests and does not fetch during animation',async()=>{
 let calls=0;const cache=createBusRouteCache(async()=>{calls++;return {ok:true,json:async()=>route}});
 const [a,b]=await Promise.all([cache.load(route.routeId),cache.load(route.routeId)]);
 assert.equal(a,b);assert.equal(calls,1);assert.equal(cache.get(route.routeId),route);await cache.load(route.routeId);assert.equal(calls,1);cache.destroy();
});
