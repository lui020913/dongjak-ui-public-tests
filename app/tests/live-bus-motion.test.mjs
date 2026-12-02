import test from 'node:test';
import assert from 'node:assert/strict';
import {matchBusObservation,makeBusMotion,sampleBusMotion,addBusPrediction,busMotionActive,createBusRouteCache,DEFAULT_BUS_SPEED_KMH} from '../src/live-bus-motion.js';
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
 const end=second.started+second.duration;
 for(let at=2000;at<=end;at+=250){const s=sampleBusMotion(second,at);assert.ok(projectOnLine(route.coordinates,s.coordinates).errorMeters<.01);}
 assert.ok(second.duration>4000);
 assert.deepEqual(sampleBusMotion(second,end+1000).coordinates,sampleBusMotion(second,end).coordinates);
 assert.equal(Math.round(sampleBusMotion(second,end).heading),0);
});
test('route cache deduplicates concurrent requests and does not fetch during animation',async()=>{
 let calls=0;const cache=createBusRouteCache(async()=>{calls++;return {ok:true,json:async()=>route}});
 const [a,b]=await Promise.all([cache.load(route.routeId),cache.load(route.routeId)]);
 assert.equal(a,b);assert.equal(calls,1);assert.equal(cache.get(route.routeId),route);await cache.load(route.routeId);assert.equal(calls,1);cache.destroy();
});

test('moving bus predicts continuously from last rendered position, stays on route and stops at next stop',()=>{
 const first=makeBusMotion(null,[126.9501,37.5],route,{sectionOrder:1,nextStopId:'2'},1000);
 const next=makeBusMotion(first,[126.9504,37.5],route,{sectionOrder:1,nextStopId:'2'},11000,3000);
 const motion=addBusPrediction(next,first,11000,1000);
 assert.ok(motion.prediction);
 assert.deepEqual(sampleBusMotion(motion,11000).coordinates,sampleBusMotion(first,11000).coordinates);
 const a=sampleBusMotion(motion,15000),b=sampleBusMotion(motion,23000);
 assert.ok(b.meters>a.meters);
 assert.ok(projectOnLine(route.coordinates,b.coordinates).errorMeters<.01);
 assert.ok(sampleBusMotion(motion,90000).meters<=motion.match.sectionEnd+.01);
 assert.equal(busMotionActive(motion,90000),false);
});

test('official next-stop ETA supports continuous first-observation movement and respects stop status',()=>{
 const props={sectionOrder:1,nextStopId:'2',nextStopEtaSeconds:40};
 const initial=makeBusMotion(null,[126.9502,37.5],route,props,1000);
 const moving=addBusPrediction(initial,null,1000,undefined);
 assert.equal(moving.prediction.source,'next-stop-eta');
 const halfway=sampleBusMotion(moving,21000);
 assert.ok(Math.abs(halfway.coordinates[0]-126.9506)<.00001);
 assert.ok(Math.abs(sampleBusMotion(moving,41000).coordinates[0]-B[0])<.00001);
 assert.equal(busMotionActive(moving,42000),false);
 const stopped=makeBusMotion(null,[126.9502,37.5],route,{...props,atStop:true},1000);
 assert.equal(addBusPrediction(stopped,null,1000,undefined).prediction,undefined);
});

test('unmatched official path uses measured velocity along a verified road edge only',()=>{
 const edge={a:A,b:B,oneway:1};const roadIndex={matchVehicle:()=>({edge,heading:90})};
 const first=makeBusMotion(null,[126.9501,37.5],null,{heading:90,headingKnown:true,roadIndex},1000);
 const next=makeBusMotion(first,[126.9504,37.5],null,{heading:90,headingKnown:true,roadIndex},11000,8000);
 const motion=addBusPrediction(next,first,11000,1000);
 assert.ok(motion.roadPrediction);
 assert.ok(sampleBusMotion(motion,16000).coordinates[0]>sampleBusMotion(motion,11000).coordinates[0]);
 assert.ok(sampleBusMotion(motion,90000).coordinates[0]<=B[0]+1e-9);
 assert.equal(busMotionActive(motion,90000),false);
});

 test('unknown travel direction retains the horizontal road axis without claiming forward direction',()=>{
 const roadIndex={matchVehicle:()=>({edge:{a:A,b:B,oneway:0},heading:90})};
 const m=makeBusMotion(null,[126.9505,37.5],null,{roadIndex,headingKnown:false},1000);
 assert.equal(sampleBusMotion(m,1000).heading,90);
 assert.equal(sampleBusMotion(m,1000).headingKnown,false);
 assert.equal(addBusPrediction(m,null,1000,undefined).roadPrediction,undefined);
 const prior=makeBusMotion(null,[126.9505,37.5],null,{heading:270,headingKnown:true},1000);
 const stopped=makeBusMotion(prior,[126.9505,37.5],null,{roadIndex,atStop:true},2000);
 assert.equal(sampleBusMotion(stopped,2000).heading,270);
 assert.equal(sampleBusMotion(stopped,2000).headingKnown,false);
 });
 test('independent canvas rotates unknown-direction buses by their visual road axis',async()=>{
 const {readFileSync}=await import('node:fs');
 const src=readFileSync(new URL('../src/features/liveTransit/independent-vehicles.mjs',import.meta.url),'utf8');
 assert.ok(src.includes('(Number.isFinite(p.heading)?p.heading:0)-bearing'));
 assert.ok(!src.includes('p.headingKnown?p.heading:0'));
 });

 test('verified route without stop metadata predicts measured motion through a corner',()=>{
 const path={coordinates:[A,B,C]};
 const first=makeBusMotion(null,[126.9504,37.5],path,{heading:90,headingKnown:true},1000);
 const next=makeBusMotion(first,[126.9508,37.5],path,{heading:90,headingKnown:true},11000);
 const moving=addBusPrediction(next,first,11000,1000);
 assert.ok(moving.prediction);
 const a=sampleBusMotion(moving,15000),b=sampleBusMotion(moving,30000);
 assert.ok(b.meters>a.meters);
 assert.ok(projectOnLine(path.coordinates,b.coordinates).errorMeters<.01);
 assert.ok(sampleBusMotion(moving,90000).meters<=moving.match.data.length+.01);
 assert.equal(addBusPrediction({...next,atStop:true},first,11000,1000).prediction,undefined);
 });

test('large confirmed correction starts at previous displayed position and cannot exceed 15m/s along the route',()=>{
 const first=makeBusMotion(null,A,route,{sectionOrder:1,nextStopId:'2'},1000);
 const next=makeBusMotion(first,[126.9508,37.5],route,{sectionOrder:1,nextStopId:'2',nextStopEtaSeconds:20},11000,3000);
 const motion=addBusPrediction(next,first,11000,1000);
 const start=sampleBusMotion(motion,11000),later=sampleBusMotion(motion,12000);
 assert.deepEqual(start.coordinates,A);assert.ok(later.meters-start.meters<=15.01);assert.ok(later.meters>start.meters);
});


test('city average fallback moves from first verified GPS position without ETA or training',()=>{
 const long={routeId:'100100999',coordinates:[[126.95,37.5],[126.96,37.5]],stops:[{seq:1,stationId:'1',lng:126.95,lat:37.5},{seq:2,stationId:'2',lng:126.96,lat:37.5}]};
 const m=makeBusMotion(null,[126.9501,37.5],long,{sectionOrder:1,nextStopId:'2'},1000);
 const predicted=addBusPrediction(m,null,1000,undefined);
 assert.equal(predicted.prediction.source,'city-average');
 assert.equal(DEFAULT_BUS_SPEED_KMH,17.1);
 const a=sampleBusMotion(predicted,1000),b=sampleBusMotion(predicted,31000);
 assert.ok(Math.abs(b.meters-a.meters-142.5)<.01);
 assert.equal(b.estimated,true);
 assert.ok(projectOnLine(long.coordinates,b.coordinates).errorMeters<.01);
 assert.equal(busMotionActive(predicted,91000),false);
 assert.equal(sampleBusMotion(predicted,95000).meters,sampleBusMotion(predicted,91000).meters);
});

test('city average prediction begins after real GPS reconciliation; never jumps ahead or crosses next stop',()=>{
 const props={sectionOrder:1,nextStopId:'2'};
 const first=makeBusMotion(null,[126.9501,37.5],route,props,1000);
 const next=makeBusMotion(first,[126.9503,37.5],route,props,2000,3000);
 const predicted=addBusPrediction(next,first,2000,1000);
 assert.equal(predicted.prediction.source,'city-average');
 assert.ok(predicted.duration>0);
 assert.deepEqual(sampleBusMotion(predicted,2000).coordinates,sampleBusMotion(first,2000).coordinates);
 const reconciled=sampleBusMotion(predicted,2000+predicted.duration);
 assert.ok(Math.abs(reconciled.meters-next.match.meters)<.01);
 const moving=sampleBusMotion(predicted,2000+predicted.duration+2000);
 assert.ok(Math.abs(moving.meters-reconciled.meters-9.5)<.01);
 const final=sampleBusMotion(predicted,92000);
 assert.ok(Math.abs(final.meters-next.match.sectionEnd)<.01);
 assert.equal(busMotionActive(predicted,92000),false);
});

test('city average cannot invent direction, leave verified route, move a stopped bus, or reuse stale data',()=>{
 const props={sectionOrder:1,nextStopId:'2'};
 const known=makeBusMotion(null,[126.9502,37.5],route,props,1000);
 for(const m of [{...known,atStop:true},{...known,nextStopEtaSeconds:0},{...known,match:null},{...known,match:{...known.match,sign:0}}])assert.equal(addBusPrediction(m,null,1000,undefined).prediction,undefined);
 assert.equal(addBusPrediction({...known,started:92000},null,1000,undefined).prediction,undefined);
});
