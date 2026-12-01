import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoadAlignmentWorker} from '../src/road-alignment-worker-client.mjs';
test('worker result is matched to request; cancellation prevents stale replies and recreates worker',async()=>{
 let workers=[],terminations=0;
 const client=createRoadAlignmentWorker({makeWorker:()=>{const w={postMessage(m){this.message=m;},terminate(){terminations++;}};workers.push(w);return w;}});
 try{const p=client.run({coordinates:[]});const first=workers[0];assert.equal(await client.run({}),null);client.cancel();assert.equal(await p,null);const next=client.run({});const second=workers[1];first.onmessage({data:{id:first.message.id,result:{matched:9}}});const result={coordinates:[[1,2]],matched:1};second.onmessage({data:{id:second.message.id,result}});assert.deepEqual(await next,result);assert.equal(terminations,1);}finally{client.destroy();}
});
test('worker failure resolves null for exact synchronous fallback and disables repeated attempts',async()=>{
 let attempts=0;const c=createRoadAlignmentWorker({makeWorker:()=>{attempts++;return {postMessage(){queueMicrotask(()=>this.onerror());},terminate(){}};}});
 assert.equal(await c.run({}),null);assert.equal(await c.run({}),null);assert.equal(attempts,1);c.destroy();
});
