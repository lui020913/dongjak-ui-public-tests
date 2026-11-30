import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBuildingPartitioner,createNativeBuildingCache,NATIVE_BUILDING_STAGES} from '../src/native-building-stream.mjs';
import {partitionBuildingTile} from '../server/district-road-tile.mjs';
import {installIdleHaloMaintenance} from '../src/map-label-halo.js';
const name=[10,8,...new TextEncoder().encode('building')],payload=[...name,...Array.from({length:9},(_,i)=>[18,2,8,i+1]).flat()],tile=Uint8Array.from([26,payload.length,...payload]);
const baseline=()=>partitionBuildingTile(tile,NATIVE_BUILDING_STAGES).map(p=>p.buffer.slice(p.byteOffset,p.byteOffset+p.byteLength));
test('worker transfers exact staged building bytes, preserves fallback input and reuses worker',async()=>{
 let workers=0,requests=0;
 const partition=createNativeBuildingPartitioner({makeWorker:()=>{workers++;return {postMessage(message,transfers){requests++;assert.equal(transfers[0],message.input);const received=structuredClone(message,{transfer:transfers});assert.equal(message.input.byteLength,0);queueMicrotask(()=>this.onmessage({data:{id:received.id,parts:partitionBuildingTile(new Uint8Array(received.input),received.count).map(p=>p.buffer)}}));},terminate(){}};}});
 const input=tile.slice();assert.deepEqual(await partition(input,5),baseline());assert.deepEqual(input,tile);
 assert.deepEqual(await partition(input,5),baseline());assert.equal(workers,1);assert.equal(requests,2);
});
test('worker infrastructure failure falls back to exact local bytes',async()=>{
 let attempts=0;const partition=createNativeBuildingPartitioner({makeWorker:()=>{attempts++;return {postMessage(){queueMicrotask(()=>this.onerror());},terminate(){}};}});
 assert.deepEqual(await partition(tile,5),baseline());assert.deepEqual(await partition(tile,5),baseline());assert.equal(attempts,1);
});
test('canceled tile terminates its worker, never falls back or blocks subsequent tiles',async()=>{
 let calls=0,terminated=0;const partition=createNativeBuildingPartitioner({makeWorker:()=>{const first=++calls===1;return {postMessage({id}){if(!first)queueMicrotask(()=>this.onmessage({data:{id,parts:baseline()}}));},terminate(){terminated++;}};},local:()=>assert.fail('canceled work must not fall back')});
 const controller=new AbortController(),pending=partition(tile,5,controller.signal);controller.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(terminated,1);
 assert.deepEqual(await partition(tile,5),baseline());assert.equal(calls,2);
});
test('native tile cache limits bytes and preserves recent tiles, oversized data is not truncated',()=>{
 const cache=createNativeBuildingCache({limit:3,byteLimit:12});const parts=n=>[new ArrayBuffer(n)];
 cache.set('a',parts(5));cache.set('b',parts(5));cache.get('a');cache.set('c',parts(5));
 assert.equal(cache.get('b'),null);assert.equal(cache.stats().bytes,10);assert.ok(cache.get('a'));assert.ok(cache.get('c'));
 cache.set('large',parts(20));assert.equal(cache.get('large'),null);assert.equal(cache.stats().bytes,10);
 cache.set('a',parts(2));assert.equal(cache.stats().bytes,7);
});
test('halo maintenance ignores unrelated idle frames but responds to late style changes',()=>{
 const events=new Map();let calls=0;const map={on:(e,f)=>events.set(e,f),off:e=>events.delete(e)};
 const dispose=installIdleHaloMaintenance(map,{apply:()=>calls++});for(let i=0;i<100;i++)events.get('idle')();assert.equal(calls,1);
 events.get('styledata')();events.get('styledata')();events.get('idle')();events.get('idle')();assert.equal(calls,2);
 events.get('style.load')();events.get('idle')();assert.equal(calls,3);dispose();assert.equal(events.size,0);
});
