import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveSharedSamples,retainMetroEventTimes,boundedSnapshot,dailyLiveLimit,reserveLiveCall,sharedDatabaseScope,readSharedProfiles} from '../server/shared-transit-learning.mjs';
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

test('shared profiles can be reused on startup before a new network response',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
 const first=createSegmentLearning({now:()=>now,storage});
 first.acceptShared({mode:'server',profiles:[['a',{mean:100,n:10,at:now}]]});
 const second=createSegmentLearning({now:()=>now,storage});
 assert.equal(second.estimate('a').seconds,100);
 assert.equal(second.observe('v',{at:now},()=>({key:'a',seconds:50})),false);
});
test('SQLite-backed shared store enforces atomic quota and caches successful scopes',async t=>{
 let DatabaseSync;try{({DatabaseSync}=await import('node:sqlite'));}catch{t.skip('node:sqlite unavailable');return;}
 const sqlite=new DatabaseSync(':memory:');
 const db={prepare(sql){const stmt=sqlite.prepare(sql);const build=(args=[])=>({bind(...args){return build(args)},async first(){return stmt.get(...args)||null},async all(){return {results:stmt.all(...args)}},async run(){return stmt.run(...args)}});return build();},async batch(items){const out=[];for(const item of items)out.push(await item.run());return out;}};
 try{
  assert.deepEqual(await Promise.all(Array.from({length:5},()=>reserveLiveCall(db,'bus',3,now))),[true,true,true,false,false]);
  assert.equal(await reserveLiveCall(db,'metro',3,now),true);
  assert.equal(await reserveLiveCall(db,'bus',3,now+86400000),true);
  let clock=now,calls=0;
  const row={id:'bus:1',routeId:'100100123',sectionOrder:1,nextStopId:'2',sectionDistanceRaw:.1,fullSectionDistanceRaw:1,observedAt:at(0)};
  const load=async()=>{calls++;return {list:[calls===1?row:{...row,sectionDistanceRaw:.5,observedAt:new Date(clock).toISOString()}]};};
  const one=await sharedDatabaseScope(db,'bus',row.routeId,35,load,()=>true,()=>clock);
  const two=await sharedDatabaseScope(db,'bus',row.routeId,35,load,()=>true,()=>clock);
  assert.deepEqual(one,two);assert.equal(calls,1);
  clock+=40000;
  await sharedDatabaseScope(db,'bus',row.routeId,35,load,()=>true,()=>clock);
  assert.equal(calls,2);
  const profiles=await readSharedProfiles(db,['bus:'+row.routeId],clock);
  assert.equal(profiles.length,1);assert.equal(profiles[0][1].n,1);assert.ok(Math.abs(profiles[0][1].mean-100)<.001);
 }finally{sqlite.close();}
});
