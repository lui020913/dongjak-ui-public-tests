import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveSharedSamples,retainMetroEventTimes,boundedSnapshot,dailyLiveLimit} from '../server/shared-transit-learning.mjs';
import {createSegmentLearning} from '../src/transit-segment-learning.mjs';
const now=Date.parse('2026-12-01T10:20:00Z'),at=delta=>new Date(now+delta).toISOString();
test('server learns only from actual same-vehicle same-section provider observations',()=>{
 const a={id:'bus:1',routeId:'100100123',sectionOrder:1,nextStopId:'2',sectionDistanceRaw:.1,fullSectionDistanceRaw:1,observedAt:at(-20000)};
 const b={...a,sectionDistanceRaw:.3,observedAt:at(0)};
 assert.equal(deriveSharedSamples('bus',a.routeId,[a],[b],now)[0].key,'bus:100100123:1>2');
 assert.ok(Math.abs(deriveSharedSamples('bus',a.routeId,[a],[b],now)[0].seconds-100)<.001);
 assert.deepEqual(deriveSharedSamples('bus',a.routeId,[a],[{...b,observedAt:a.observedAt}],now),[]);
 assert.deepEqual(deriveSharedSamples('bus',a.routeId,[a],[{...b,sectionOrder:2}],now),[]);
});
test('metro requires same train, verified adjacent station and departure/arrival',()=>{
 const a={id:'metro:7호선:1:0',trainNo:'1',line:'7호선',direction:'0',station:'상도',status:'2',observedAt:at(-90000)};
 const b={...a,station:'숭실대입구',status:'1',observedAt:at(0)};
 assert.deepEqual(deriveSharedSamples('metro','7호선',[a],[b],now),[{key:'metro:7호선:up:상도>숭실대입구',seconds:90}]);
 assert.deepEqual(deriveSharedSamples('metro','7호선',[a],[{...b,station:'남성'}],now),[]);
 assert.equal(retainMetroEventTimes([a],[{...a,observedAt:at(-60000)}])[0].eventAt,a.observedAt);
});
test('server profiles override private estimates and do not allow local training to overwrite shared results',()=>{
 const model=createSegmentLearning({now:()=>now});
 for(let i=0;i<5;i++)model.add('a',50);
 model.acceptShared({mode:'server',profiles:[['a',{mean:100,n:10,at:now}]]});
 assert.equal(model.estimate('a').seconds,100);
 assert.equal(model.observe('vehicle',{at:now},()=>({key:'a',seconds:1})),false);
 model.acceptShared({mode:'server',profiles:[['a',{mean:70,n:9,at:now-1000}]]});
 assert.equal(model.estimate('a').seconds,100);
});
test('server snapshots and budget defaults are bounded',()=>{
 assert.equal(dailyLiveLimit(undefined),800);assert.equal(dailyLiveLimit('0'),0);
 assert.equal(dailyLiveLimit('invalid'),800);assert.equal(dailyLiveLimit('5000'),5000);
 assert.equal(JSON.parse(boundedSnapshot({list:Array.from({length:500},(_,i)=>({id:i}))})).list.length,256);
});
