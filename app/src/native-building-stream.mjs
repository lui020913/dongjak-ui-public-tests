import {createIdleResourceRelease,exactOwnedBuffer} from './idle-resource-release.mjs';
import {partitionBuildingTile} from '../server/district-road-tile.mjs';
import {createBuildingBundleLoader} from './native-building-bundle.mjs';
const PREFIX='dj-building://';
export const NATIVE_BUILDING_SOURCE='dj-native-building-stream';
// One-frame stage gap instead of two; retain one active decode and all five stages.
export const NATIVE_BUILDING_STAGE_MS=16;
export const NATIVE_BUILDING_STAGES=5;
export const NATIVE_BUILDING_CACHE_BYTES=32*1024*1024;
const abortError=()=>new DOMException('Aborted','AbortError');
const splitLocally=(bytes,count)=>partitionBuildingTile(bytes,count).map(exactOwnedBuffer);
// This partitioner is called by the single active native-tile queue. Transfer a
// copy to the worker so the original remains available for exact fallback.
export function createNativeBuildingPartitioner({makeWorker=()=>new Worker(new URL('./native-building-partition.worker.js',import.meta.url),{type:'module'}),local=splitLocally,timeoutMs=15000,idleReleaseMs=180000,scheduleIdle=setTimeout,cancelIdle=clearTimeout}={}){
 let worker=null,disabled=false,sequence=0;
 const stop=()=>{const old=worker;worker=null;try{old?.terminate();}catch{}};
 const idle=createIdleResourceRelease(stop,{delayMs:idleReleaseMs,schedule:scheduleIdle,cancel:cancelIdle});
 return async(bytes,count,signal)=>{
  if(signal?.aborted)throw abortError();
  if(disabled)return local(bytes,count);
  idle.clear();
  if(!worker){try{worker=makeWorker();}catch{disabled=true;return local(bytes,count);}}
  const active=worker,id=++sequence;
  try{
   return await new Promise((resolve,reject)=>{
    let done=false,timer;
    const finish=(fn,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',onAbort);active.onmessage=null;active.onerror=null;active.onmessageerror=null;if(worker===active)idle.arm();fn(value);};
    const onAbort=()=>{stop();finish(reject,abortError());};
    const failed=()=>{stop();disabled=true;finish(reject,Error('Native building worker unavailable'));};
    active.onmessage=({data})=>{if(data?.id!==id)return;if(data.error||!Array.isArray(data.parts)||data.parts.length!==count||!data.parts.every(p=>p instanceof ArrayBuffer)){failed();return;}finish(resolve,data.parts);};
    active.onerror=failed;active.onmessageerror=failed;
    signal?.addEventListener('abort',onAbort,{once:true});timer=setTimeout(failed,timeoutMs);
    if(signal?.aborted){onAbort();return;}
    try{const input=bytes.slice().buffer;active.postMessage({id,input,count},[input]);}catch{failed();}
   });
  }catch(error){if(signal?.aborted||error?.name==='AbortError')throw abortError();return local(bytes,count);}
 };
}
// Keep the previous 32-tile allowance plus an explicit byte ceiling. An
// oversized tile is still served intact, even when it cannot fit in the cache.
export function createNativeBuildingCache({limit=32,byteLimit=NATIVE_BUILDING_CACHE_BYTES}={}){
 const entries=new Map();let bytes=0;
 return {get(key){const value=entries.get(key);if(!value)return null;entries.delete(key);entries.set(key,value);return value.parts;},set(key,parts){const old=entries.get(key);if(old){bytes-=old.bytes;entries.delete(key);}const size=parts.reduce((sum,p)=>sum+p.byteLength,0);if(size>byteLimit)return;entries.set(key,{parts,bytes:size});bytes+=size;while(entries.size>limit||bytes>byteLimit){const first=entries.keys().next().value;bytes-=entries.get(first).bytes;entries.delete(first);}},stats:()=>({entries:entries.size,bytes})};
}
// FIFO follows MapLibre's center-first tile demand. Canceled viewport work
// never occupies a slot. Only building tiles are throttled.
export function createBuildingTileQueue(load,{concurrency=1,gap=65,schedule=setTimeout}={}){
 let active=0;const pending=[];
 function drain(){
  while(active<concurrency&&pending.length){
   const job=pending.shift();job.detach();if(job.signal?.aborted){job.reject(new DOMException('Aborted','AbortError'));continue;}
   active++;
   Promise.resolve().then(()=>load(job.url,job.signal)).then(job.resolve,job.reject).finally(()=>schedule(()=>{active--;drain();},gap));
  }
 }
 return (url,signal)=>new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(new DOMException('Aborted','AbortError'));return;}
  const abort=()=>{const i=pending.indexOf(job);if(i>=0){pending.splice(i,1);job.detach();reject(new DOMException('Aborted','AbortError'));}};
  const job={url,signal,resolve,reject,detach:()=>signal?.removeEventListener('abort',abort)};pending.push(job);
  signal?.addEventListener('abort',abort,{once:true});
  drain();
 });
}
export function buildingTileUrl(template,stage=0){
 const clean=template.replace(/[?&]dj-road-mode=[^&]*/g,'');
 return PREFIX+clean+(clean.includes('?')?'&':'?')+'dj-building-stage='+stage;
}
export function nativeBuildingLayer(layer){
 return layer?.source==='openmaptiles'&&layer['source-layer']==='building'&&['fill','line','fill-extrusion'].includes(layer.type);
}
// Warm stages bypass unrelated cold work, but retain shared frame pacing. Cached buffers are
// never transferred directly: MapLibre owns and may detach its response.
export function registerNativeBuildingProtocol(maplibre,{fetcher=fetch,partition=createNativeBuildingPartitioner(),loadBundle=fetcher===globalThis.fetch?createBuildingBundleLoader():async()=>null,schedule=setTimeout}={}){
 const cache=createNativeBuildingCache(),inflight=new Map();
 const parse=url=>{
  const full=url.slice(PREFIX.length),match=full.match(/[?&]dj-building-stage=(\d+)$/),stage=Number(match?.[1]||0),raw=match?full.slice(0,match.index):full;
  if(!url.startsWith(PREFIX)||stage>=NATIVE_BUILDING_STAGES)throw Error('Invalid building stage');
  if(!/^https:\/\/tiles\.openfreemap\.org\/(?:planet|backup_planet)\/[A-Za-z0-9_-]+\/\d+\/\d+\/\d+\.pbf(?:\?.*)?$/.test(raw))throw Error('Invalid building tile');
  return {raw,stage};
 };
 const load=createBuildingTileQueue(async(raw,signal)=>{
  if(signal?.aborted)throw abortError();
  const hit=cache.get(raw);if(hit)return hit;
  const prepared=await loadBundle(raw,signal);
  if(signal?.aborted)throw abortError();
  if(prepared){cache.set(raw,prepared);return prepared;}
  const response=await fetcher(raw,{signal,cache:'force-cache'});if(!response.ok)throw Error('Building tile HTTP '+response.status);
  if(signal?.aborted)throw abortError();
  let bytes=new Uint8Array(await response.arrayBuffer());
  if(signal?.aborted)throw abortError();
  if(bytes[0]===31&&bytes[1]===139)bytes=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  if(signal?.aborted)throw abortError();
  const parts=await partition(bytes,NATIVE_BUILDING_STAGES,signal);
  if(signal?.aborted)throw abortError();
  cache.set(raw,parts);return parts;
 },{concurrency:1,gap:NATIVE_BUILDING_STAGE_MS,schedule});
 const deliver=createBuildingTileQueue(async(job,signal)=>{
  if(signal?.aborted)throw abortError();
  return {data:job.parts[job.stage].slice(0)};
 },{concurrency:1,gap:NATIVE_BUILDING_STAGE_MS,schedule});
 // One shared cold job per exact URL; cancellation is consumer-scoped.
 // Removing an abandoned entry before abort allows a fresh request to recover.
 function obtain(raw,signal){
  if(signal?.aborted)return Promise.reject(abortError());
  const hit=cache.get(raw);if(hit)return Promise.resolve(hit);
  let entry=inflight.get(raw);
  if(!entry){
   const controller=new AbortController();
   entry={controller,users:0,settled:false,promise:null};
   inflight.set(raw,entry);
   const current=entry;
   current.promise=load(raw,controller.signal).finally(()=>{
    current.settled=true;if(inflight.get(raw)===current)inflight.delete(raw);
   });
   // A canceled last subscriber still leaves a handled shared rejection.
   current.promise.catch(()=>{});
  }
  const current=entry;current.users++;
  return new Promise((resolve,reject)=>{
   let done=false;
   const finish=(fn,value)=>{
    if(done)return;done=true;signal?.removeEventListener('abort',abort);current.users--;
    if(!current.users&&!current.settled){if(inflight.get(raw)===current)inflight.delete(raw);current.controller.abort();}
    fn(value);
   };
   const abort=()=>finish(reject,abortError());
   signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted){abort();return;}
   current.promise.then(parts=>finish(resolve,parts),error=>finish(reject,error));
  });
 }
 maplibre.addProtocol('dj-building',async(request,controller)=>{
  const signal=controller?.signal;if(signal?.aborted)throw abortError();
  const {raw,stage}=parse(request.url),parts=await obtain(raw,signal);
  if(signal?.aborted)throw abortError();
  // One paced delivery lane, separate from decode. A cached tile does not
  // wait for an unrelated network request or partition operation.
  return deliver({parts,stage},signal);
 });
}
export function isolateNativeBuildingTiles(map,{visibleGeometryOnly=false}={}){
 const style=map.getStyle?.(),source=map.getSource?.('openmaptiles');
 if(!style||!source||map.getSource?.(NATIVE_BUILDING_SOURCE))return false;
 const templates=source.tiles||style.sources?.openmaptiles?.tiles;
 if(!Array.isArray(templates)||!templates.length||!templates.every(t=>typeof t==='string'&&t.startsWith('https://tiles.openfreemap.org/')))return false;
 const original=style.layers.filter(l=>nativeBuildingLayer(l)&&(!visibleGeometryOnly||l.type==='fill'));
 if(!original.length)return false;
 const ids=new Set(original.map(l=>l.id)),installed=[];
 try{
  const spec=style.sources?.openmaptiles||{};
  for(let stage=0;stage<NATIVE_BUILDING_STAGES;stage++)map.addSource(stage?NATIVE_BUILDING_SOURCE+'-'+stage:NATIVE_BUILDING_SOURCE,{type:'vector',tiles:templates.map(t=>buildingTileUrl(t,stage)),minzoom:source.minzoom??spec.minzoom??0,maxzoom:source.maxzoom??spec.maxzoom??14,...(spec.bounds?{bounds:spec.bounds}:{}),...(spec.attribution?{attribution:spec.attribution}:{})});
  // Keep original IDs, filters, layer ordering and all paint/layout properties.
  for(const layer of original){
   const i=style.layers.findIndex(l=>l.id===layer.id),before=style.layers.slice(i+1).find(l=>!ids.has(l.id)&&map.getLayer(l.id))?.id;
   map.removeLayer(layer.id);installed.push({layer,before});
   for(let stage=0;stage<NATIVE_BUILDING_STAGES;stage++)map.addLayer({...layer,id:stage?layer.id+'-building-stage-'+stage:layer.id,source:stage?NATIVE_BUILDING_SOURCE+'-'+stage:NATIVE_BUILDING_SOURCE},before);
  }
  return true;
 }catch(error){
  // If the source cannot be separated, restore the original native style.
  for(const {layer,before} of installed){try{for(let stage=0;stage<NATIVE_BUILDING_STAGES;stage++){const id=stage?layer.id+'-building-stage-'+stage:layer.id;if(map.getLayer(id))map.removeLayer(id);}map.addLayer(layer,before);}catch{}}
  for(let stage=0;stage<NATIVE_BUILDING_STAGES;stage++)try{const id=stage?NATIVE_BUILDING_SOURCE+'-'+stage:NATIVE_BUILDING_SOURCE;if(map.getSource(id))map.removeSource(id);}catch{}
  return false;
 }
}
