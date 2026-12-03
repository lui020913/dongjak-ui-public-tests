import test from 'node:test';
import assert from 'node:assert/strict';
import {createTransitResumeCache,createSegmentLearning,busSegmentKey,metroSegmentKey,observeBusSegment,observeMetroSegment} from '../src/transit-segment-learning.mjs';
import {makeBusMotion,addBusPrediction,sampleBusMotion} from '../src/live-bus-motion.js';
import {metroToFeatures} from '../src/features/liveTransit/normalize.js';
test('learning is capped, persists aggregates only and continues adapting',()=>{
 let now=1000000,saved='';const storage={getItem:()=>saved,setItem:(_,s)=>saved=s};
 const model=createSegmentLearning({now:()=>now,storage,maxSegments:2});
 for(let i=0;i<150;i++)model.add('a',100);
 assert.equal(model.estimate('a').samples,100);
 model.add('a',150);assert.ok(model.estimate('a').seconds>100);
 model.add('b',50);model.add('c',60);assert.equal(model.size(),2);assert.equal(model.estimate('a'),null);
 for(let i=0;i<5;i++)model.add('c',60);model.flush(true);
 const restored=createSegmentLearning({now:()=>now,storage,maxSegments:2});
 assert.equal(restored.estimate('c').seconds,60);assert.ok(saved.length<250);assert.equal(restored.size(),2);
});
test('bus learns only verified consecutive observations and rejects duplicate timestamps',()=>{
 let now=1000000;const model=createSegmentLearning({now:()=>now});
 const key=busSegmentKey('100100123',1,2),match={confirmedSection:true,segmentKey:key,sectionStart:0,sectionEnd:100,sign:1};
 for(let i=0;i<5;i++){const at=now-10000;observeBusSegment(model,'v'+i,{...match,meters:10},at);observeBusSegment(model,'v'+i,{...match,meters:30},now);observeBusSegment(model,'v'+i,{...match,meters:30},now);}
 assert.equal(model.estimate(key).samples,5);assert.equal(model.estimate(key).seconds,50);
});
test('bus predicts from learned section even with no previous observation, never crosses stop',()=>{
 const now=1000000,model=createSegmentLearning({now:()=>now}),A=[126.95,37.5],B=[126.951,37.5];
 const route={routeId:'100100123',coordinates:[A,B],stops:[{seq:1,stationId:'1',lng:A[0],lat:A[1]},{seq:2,stationId:'2',lng:B[0],lat:B[1]}]};
 for(let i=0;i<5;i++)model.add(busSegmentKey(route.routeId,1,2),40);
 const motion=makeBusMotion(null,[126.9502,37.5],route,{sectionOrder:1,nextStopId:'2'},now);
 const predicted=addBusPrediction(motion,null,now,undefined,model);
 assert.equal(predicted.prediction.source,'learned-section');assert.ok(sampleBusMotion(predicted,now+10000).meters>motion.match.meters);
 assert.ok(sampleBusMotion(predicted,now+100000).meters<=motion.match.sectionEnd+.001);
 assert.equal(addBusPrediction({...motion,atStop:true},null,now,undefined,model).prediction,undefined);
});
test('metro learns departure to adjacent arrival only, same direction and train',()=>{
 let now=1000000;const model=createSegmentLearning({now:()=>now}),key=metroSegmentKey('7호선','up','A','B');
 for(let i=0;i<5;i++){const base={line:'7호선',direction:'up'};observeMetroSegment(model,'t'+i,{...base,at:now-90000,eventAt:now-90000,status:'2',station:'A',next:'B'});observeMetroSegment(model,'t'+i,{...base,at:now,eventAt:now,status:'1',station:'B'});}
 assert.equal(model.estimate(key).seconds,90);assert.equal(model.estimate(key).samples,5);
});

test('resume caches only the latest short-lived genuine observations with a hard row limit',()=>{
 let now=1000000;const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
 const cache=createTransitResumeCache({storage,now:()=>now});
 const rows=Array.from({length:200},(_,i)=>({id:'bus:'+i,routeId:'100100123',longitude:126.95,latitude:37.5,observedAt:new Date(now).toISOString(),prediction:{meters:99}}));
 cache.save('bus',rows);assert.equal(cache.load('bus').length,128);assert.equal(cache.load('bus')[0].prediction,undefined);
 cache.save('bus',[rows[0]]);assert.equal(cache.load('bus').length,1);
 now+=45001;assert.equal(cache.load('bus').length,1);
 now+=105000;assert.equal(cache.load('bus').length,0);
 cache.save('metro',[{id:'m',line:'7호선',trainNo:'77',station:'A',observedAt:new Date(now).toISOString()}]);
 assert.equal(cache.load('metro').length,1);now+=60001;assert.equal(cache.load('metro').length,0);
});
