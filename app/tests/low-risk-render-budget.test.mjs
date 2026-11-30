import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeBuildingBundle,decodeBuildingBundle,buildingBundlePath,createBuildingBundleLoader,BUILDING_BUNDLE_TYPE} from '../src/native-building-bundle.mjs';
import {serveNativeBuildingBundle} from '../server/native-building-bundle.mjs';
import {partitionBuildingTile} from '../server/district-road-tile.mjs';
import {registerNativeBuildingProtocol,buildingTileUrl} from '../src/native-building-stream.mjs';
import {removeExistingStyle} from '../src/map-scale-docking.js';
const raw='https://tiles.openfreemap.org/planet/test/14/1/2.pbf',origin='https://example.test',url=origin+buildingBundlePath(raw);
const name=[10,8,...new TextEncoder().encode('building')],payload=[...name,...Array.from({length:9},(_,i)=>[18,2,8,i+1]).flat()],tile=Uint8Array.from([26,payload.length,...payload]);
const expected=()=>partitionBuildingTile(tile,5).map(p=>p.buffer.slice(p.byteOffset,p.byteOffset+p.byteLength));
test('server stage bundle is byte-identical to existing local partition and cached once',async()=>{
 let upstream=0,stored;const cache={match:async()=>stored?.clone(),put:async(k,v)=>{stored=v;}};
 const fetcher=async address=>{upstream++;assert.equal(address,raw);return new Response(tile);};
 const response=await serveNativeBuildingBundle(new Request(url),{fetcher,cache});
 assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),BUILDING_BUNDLE_TYPE);
 assert.deepEqual(decodeBuildingBundle(await response.arrayBuffer()),expected());
 assert.equal((await serveNativeBuildingBundle(new Request(url),{fetcher,cache})).status,200);assert.equal(upstream,1);
});
test('bundle validates version, sizes, and all five stages; rejects arbitrary origins and query',()=>{
 const good=encodeBuildingBundle(expected());assert.deepEqual(decodeBuildingBundle(good.buffer),expected());
 assert.throws(()=>decodeBuildingBundle(good.slice(0,-1).buffer));const bad=good.slice();bad[0]=0;assert.throws(()=>decodeBuildingBundle(bad.buffer));
 assert.equal(buildingBundlePath(raw+'?unknown=1'),null);assert.equal(buildingBundlePath('https://evil.test/planet/test/14/1/2.pbf'),null);
 assert.equal(buildingBundlePath('https://tiles.openfreemap.org/planet/test/14/999999/2.pbf'),null);
});
test('server rejects malformed routes before requesting upstream',async()=>{
 const fetcher=()=>assert.fail('no upstream');
 for(const path of ['/api/basemap/building-v1/planet/test/14/999999/2.pbf','/api/basemap/building-v1/planet/test/14/1/2.pbf?x=1','/api/basemap/tile/planet/test/14/1/2.pbf'])
  assert.equal((await serveNativeBuildingBundle(new Request(origin+path),{fetcher})).status,400);
});
test('successful server path bypasses local raw download and stage partition',async()=>{
 let handler,requests=0;const loadBundle=createBuildingBundleLoader({origin,fetcher:async()=>{requests++;return new Response(encodeBuildingBundle(expected()),{headers:{'content-type':BUILDING_BUNDLE_TYPE}});}});
 registerNativeBuildingProtocol({addProtocol:(name,fn)=>handler=fn},{fetcher:()=>assert.fail('raw request'),partition:()=>assert.fail('local partition'),loadBundle});
 const parts=await Promise.all(Array.from({length:5},(_,i)=>handler({url:buildingTileUrl(raw,i)},new AbortController())));
 assert.deepEqual(parts.map(p=>p.data),expected());assert.equal(requests,1);
});
test('bad server response immediately falls back to original path and opens a cooldown',async()=>{
 let server=0,rawFetch=0,handler;const loadBundle=createBuildingBundleLoader({origin,fetcher:async()=>{server++;return new Response('<html>not a tile</html>');}});
 registerNativeBuildingProtocol({addProtocol:(name,fn)=>handler=fn},{fetcher:async()=>{rawFetch++;return new Response(tile);},partition:async()=>expected(),loadBundle});
 const a=await handler({url:buildingTileUrl(raw,0)},new AbortController());assert.deepEqual(a.data,expected()[0]);
 assert.equal(await loadBundle(raw.replace('/1/2.pbf','/2/2.pbf')),null);assert.equal(server,1);assert.equal(rawFetch,1);
});
test('aborted server fetch never falls back; timeouts do',async()=>{
 const fetcher=(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
 const loader=createBuildingBundleLoader({origin,fetcher,timeoutMs:15}),controller=new AbortController(),p=loader(raw,controller.signal);controller.abort();
 await assert.rejects(p,{name:'AbortError'});assert.equal(await loader(raw),null);
});
test('HUD style removal skips absent declarations but preserves real removal',()=>{
 const values=new Map([['left','12px']]);let removals=0;
 const style={getPropertyValue:k=>values.get(k)||'',removeProperty:k=>{removals++;values.delete(k);}};
 removeExistingStyle(style,'left');removeExistingStyle(style,'left');removeExistingStyle(style,'right');assert.equal(removals,1);assert.equal(values.size,0);
});
