import test from 'node:test';import assert from 'node:assert/strict';
import {registerNativeBuildingProtocol,buildingTileUrl,NATIVE_BUILDING_STAGES} from '../src/native-building-stream.mjs';
const raw=i=>'https://tiles.openfreemap.org/planet/test/14/'+i+'/2.pbf';
const stages=()=>Array.from({length:NATIVE_BUILDING_STAGES},(_,i)=>Uint8Array.of(i,42).buffer);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const tick=()=>new Promise(r=>setImmediate(r));
function setup(loadBundle){let handler;const timers=[];registerNativeBuildingProtocol({addProtocol:(name,fn)=>handler=fn},{loadBundle,fetcher:async()=>{throw Error('unexpected upstream')},schedule:fn=>timers.push(fn)});return {request:(i,stage=0,c=new AbortController())=>handler({url:buildingTileUrl(raw(i),stage)},c),async drain(){for(let i=0;i<20;i++){await tick();while(timers.length)timers.shift()();}}};}
test('warm stages bypass blocked cold work, retain exact bytes and independent buffers',async()=>{
 const blocked=deferred();let calls=0;const q=setup(async url=>{calls++;return url===raw(1)?stages():blocked.promise;});
 const a=await q.request(1);await q.drain();const cold=q.request(2);await tick();
 const warm=await q.request(1,3);assert.deepEqual([...new Uint8Array(warm.data)],[3,42]);assert.equal(calls,2);new Uint8Array(warm.data)[0]=99;await q.drain();assert.deepEqual([...new Uint8Array((await q.request(1,3)).data)],[3,42]);blocked.resolve(stages());await q.drain();await cold;assert.deepEqual([...new Uint8Array(a.data)],[0,42]);
});
test('same tile consumers share decode; one abort never cancels remaining consumers',async()=>{
 const d=deferred(),c=new AbortController();let calls=0,shared;const q=setup(async(url,signal)=>{calls++;shared=signal;return d.promise;});const a=q.request(1,0,c).catch(e=>e.name),b=q.request(1,4);await tick();c.abort();assert.equal(await a,'AbortError');assert.equal(shared.aborted,false);d.resolve(stages());await q.drain();assert.deepEqual([...new Uint8Array((await b).data)],[4,42]);assert.equal(calls,1);
});
test('last subscriber aborts cold job; immediate same URL retry uses fresh signal',async()=>{
 let calls=0,signals=[];const q=setup((url,signal)=>{calls++;signals.push(signal);return calls===1?new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})):Promise.resolve(stages());});const c=new AbortController(),a=q.request(1,0,c).catch(e=>e.name);await tick();c.abort();const b=q.request(1,1);assert.equal(await a,'AbortError');await q.drain();assert.equal(signals[0].aborted,true);assert.equal(signals[1].aborted,false);assert.equal(calls,2);assert.deepEqual([...new Uint8Array((await b).data)],[1,42]);
});
test('five concurrent stages share one decode and remain paced',async()=>{
 let calls=0;const q=setup(async()=>{calls++;return stages()});let completed=0;const all=Array.from({length:5},(_,i)=>q.request(1,i).then(r=>{completed++;return r}));await tick();assert.equal(completed,1);await q.drain();const result=await Promise.all(all);assert.equal(calls,1);assert.deepEqual(result.map(r=>[...new Uint8Array(r.data)]),[[0,42],[1,42],[2,42],[3,42],[4,42]]);
});
