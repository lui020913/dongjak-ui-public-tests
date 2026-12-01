import test from 'node:test';import assert from 'node:assert/strict';
import {createIdleResourceRelease,exactOwnedBuffer} from '../src/idle-resource-release.mjs';
import {createBuildingTileLoader} from '../src/building-assets.js';
import {createNativeBuildingPartitioner} from '../src/native-building-stream.mjs';
import {renderLabFlags} from '../src/render-idle-lab.mjs';
const clocks=()=>{let id=0;const tasks=new Map();return {tasks,schedule:(f,ms)=>{assert.equal(ms,180000);tasks.set(++id,f);return id;},cancel:i=>tasks.delete(i),flush(){for(const [i,f] of [...tasks]){tasks.delete(i);f();}}};};
test('idle release uses one deadline; already queued stale callbacks cannot release new work',()=>{
 const c=clocks();let released=0;const idle=createIdleResourceRelease(()=>released++,{schedule:c.schedule,cancel:c.cancel});
 idle.arm();const stale=[...c.tasks.values()][0];idle.clear();idle.arm();stale();assert.equal(released,0);assert.equal(c.tasks.size,1);c.flush();assert.equal(released,1);assert.equal(c.tasks.size,0);
});
test('building worker is retained during parallel requests and recreated after idle expiry',async()=>{
 const c=clocks(),workers=[];let terminated=0;const load=createBuildingTileLoader({scheduleIdle:c.schedule,cancelIdle:c.cancel,local:()=>assert.fail('unexpected local fallback'),makeWorker:()=>{const worker={jobs:[],postMessage(msg){this.jobs.push(msg);},terminate(){terminated++;}};workers.push(worker);return worker;}});
 const a=load({sheet:'a'}),b=load({sheet:'b'});const first=workers[0];assert.equal(c.tasks.size,0);
 first.onmessage({data:{id:first.jobs[0].id,result:'a'}});assert.equal(await a,'a');assert.equal(c.tasks.size,0);
 first.onmessage({data:{id:first.jobs[1].id,result:'b'}});assert.equal(await b,'b');assert.equal(c.tasks.size,1);
 const p=load({sheet:'c'});assert.equal(c.tasks.size,0);first.onmessage({data:{id:first.jobs[2].id,result:'c'}});assert.equal(await p,'c');c.flush();assert.equal(terminated,1);
 const next=load({sheet:'d'});assert.equal(workers.length,2);first.onerror();workers[1].onmessage({data:{id:workers[1].jobs[0].id,result:'d'}});assert.equal(await next,'d');c.flush();assert.equal(terminated,2);
});
test('native tile worker releases only after completion; next request recreates it with exact input',async()=>{
 const c=clocks();let made=0,ended=0;const partition=createNativeBuildingPartitioner({scheduleIdle:c.schedule,cancelIdle:c.cancel,local:()=>assert.fail('unexpected fallback'),makeWorker:()=>{made++;return {postMessage({id,input,count}){assert.equal(count,1);queueMicrotask(()=>this.onmessage({data:{id,parts:[input]}}));},terminate(){ended++;}};}});
 const input=Uint8Array.of(1,2,3);assert.deepEqual(await partition(input,1),[input.buffer]);assert.equal(c.tasks.size,1);
 const next=partition(input,1);assert.equal(c.tasks.size,0);assert.deepEqual(await next,[input.buffer]);assert.equal(made,1);c.flush();assert.equal(ended,1);
 assert.deepEqual(await partition(input,1),[input.buffer]);assert.equal(made,2);assert.deepEqual([...input],[1,2,3]);c.flush();
});
test('tile result reuses exactly owned buffer but preserves subarray boundaries',()=>{
 const bytes=Uint8Array.of(1,2,3,4);assert.equal(exactOwnedBuffer(bytes),bytes.buffer);const part=exactOwnedBuffer(bytes.subarray(1,3));assert.notEqual(part,bytes.buffer);assert.deepEqual([...new Uint8Array(part)],[2,3]);
});
test('diagnostic-only URL retains all default quality and render options on phone and desktop',()=>{
 for(const production of [true,false]){const normal=renderLabFlags('',{production});assert.deepEqual(renderLabFlags('?render-work=1',{production}),{...normal,enabled:true});}
 assert.deepEqual(renderLabFlags('?render-lab=baseline&render-work=1',{production:true}),renderLabFlags('?render-lab=baseline',{production:true}));
});
