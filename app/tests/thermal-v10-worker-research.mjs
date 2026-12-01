import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {createBusRoadIndex} from '../src/bus-roadside-placement.mjs';
import {alignBusRouteToRoads} from '../src/bus-route-road-alignment.mjs';
const road=(coordinates,properties={})=>({geometry:{type:'LineString',coordinates},properties:{class:'primary',...properties}});
function evaluate({features,coordinates}){return alignBusRouteToRoads(coordinates,createBusRoadIndex(features));}
if(!isMainThread){
 parentPort.on('message',({id,input})=>{const start=performance.now();const result=evaluate(input);parentPort.postMessage({id,result,computeMs:performance.now()-start});});
}else{
 const features=[],coordinates=[];
 for(let i=0;i<36;i++){const y=37.5+i*.00025;features.push(road(Array.from({length:40},(_,j)=>[126.95+j*.00025,y])));}
 for(let j=0;j<40;j++){const x=126.95+j*.00025;features.push(road(Array.from({length:36},(_,i)=>[x,37.5+i*.00025])));}
 for(let i=0;i<36;i++){for(let j=0;j<40;j++){const x=i%2===0?j:39-j;coordinates.push([126.95+x*.00025,37.5+i*.00025]);}}
 const input={features,coordinates},worker=new Worker(new URL(import.meta.url)),rows=[];
 const call=(id)=>new Promise((resolve,reject)=>{const onError=e=>{worker.off('message',onMessage);reject(e);};const onMessage=m=>{if(m.id!==id)return;worker.off('error',onError);worker.off('message',onMessage);resolve(m);};worker.on('error',onError);worker.on('message',onMessage);worker.postMessage({id,input});});
 try{
  for(let round=0;round<3;round++){
   const start=performance.now(),baseline=evaluate(input),syncMs=performance.now()-start;
   let ticks=0;const tick=setInterval(()=>ticks++,4);const off=performance.now();let reply;try{reply=await call(round);}finally{clearInterval(tick);}
   const elapsedMs=performance.now()-off;assert.deepEqual(reply.result,baseline);assert.ok(baseline.matched>0);
   rows.push({round,syncMs,workerComputeMs:reply.computeMs,workerElapsedMs:elapsedMs,mainThreadHeartbeatTicks:ticks,matched:baseline.matched,points:baseline.coordinates.length});
  }
  console.log('ROAD_WORKER_RESEARCH',JSON.stringify(rows));
 }finally{await worker.terminate();}
}
