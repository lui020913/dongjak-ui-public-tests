import test from 'node:test';
import assert from 'node:assert/strict';
import {createStartupBusFeed,busStartupUrl} from '../src/features/liveTransit/startup-feed.mjs';
import {attachLiveTransitOverlay,LIVE_SOURCE} from '../src/features/liveTransit/index.js';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('startup feed is consumed once, without a duplicate network request',async()=>{
 let calls=0,finish;
 const feed=createStartupBusFeed({fetcher:()=>{calls++;return new Promise(r=>finish=r);}});
 const url=busStartupUrl();
 const prefetched=feed.prefetch(url),taken=feed.take(url);await wait(0);
 assert.equal(calls,1);assert.equal(await feed.take(url),null);
 finish(new Response(JSON.stringify({ok:true,bus:[]})));
 assert.equal((await prefetched).ok,true);assert.equal((await taken).ok,true);
});
test('expired startup response is not reused',async()=>{
 let now=1000;
 const feed=createStartupBusFeed({now:()=>now,fetcher:async()=>new Response('{}'),maxAgeMs:100});
 await feed.prefetch(busStartupUrl());now+=101;
 assert.equal(await feed.take(busStartupUrl()),null);
});
test('streamed bus mode fetches once before visible zoom, renders at threshold without polling delay',async()=>{
 const map={zoom:12,sources:new Map(),layers:new Map(),events:new Map(),getZoom(){return this.zoom},isStyleLoaded:()=>true,getSource(id){return this.sources.get(id)},addSource(id,s){this.sources.set(id,{...s,setData(data){this.data=data;}})},getLayer(id){return this.layers.get(id)},addLayer(l){this.layers.set(l.id,l)},removeLayer(id){this.layers.delete(id)},removeSource(id){this.sources.delete(id)},on(n,fn){this.events.set(n,fn)},off(n){this.events.delete(n)}};
 let calls=0;
 const overlay=attachLiveTransitOverlay(map,{streamBuses:true,renderIntervalMs:16,getVehicles:async()=>{calls++;return {bus:[{id:'bus:1',longitude:126.95,latitude:37.5,observedAt:new Date().toISOString()}],metro:[]};}});
 try{
  overlay.setModes({metro:false,bus:true});overlay.start();await wait(30);
  assert.equal(calls,1);assert.equal(map.getSource(LIVE_SOURCE).data.features.length,0);
  map.zoom=17;map.events.get('zoom')();await wait(30);
  assert.equal(calls,1);assert.equal(map.getSource(LIVE_SOURCE).data.features[0].id,'bus:1');
 }finally{overlay.destroy();}
});
test('disabled bus mode does not prefetch bus data',async()=>{
 const map={sources:new Map(),layers:new Map(),getZoom:()=>17,isStyleLoaded:()=>true,getSource(id){return this.sources.get(id)},addSource(id,s){this.sources.set(id,{...s,setData(data){this.data=data;}})},getLayer(id){return this.layers.get(id)},addLayer(l){this.layers.set(l.id,l)},removeLayer(id){this.layers.delete(id)},removeSource(id){this.sources.delete(id)},on(){},off(){}};
 const requests=[];
 const overlay=attachLiveTransitOverlay(map,{streamBuses:true,getVehicles:async({modes})=>{requests.push(modes);return {bus:[],metro:[]};}});
 try{overlay.setModes({metro:true,bus:false});overlay.start();await wait(30);assert.deepEqual(requests,[['metro']]);}finally{overlay.destroy();}
});

test('zooming out and back retains the prior movement and does not refetch fresh bus data',async()=>{
 const routeId='100100123',A=[126.95,37.5],B=[126.954,37.5],route={routeId,coordinates:[A,B],stops:[{seq:1,stationId:'1',lng:A[0],lat:A[1]},{seq:2,stationId:'2',lng:B[0],lat:B[1]}]};
 const map={zoom:17,sources:new Map(),layers:new Map(),events:new Map(),getZoom(){return this.zoom},isStyleLoaded:()=>true,getSource(id){return this.sources.get(id)},addSource(id,s){this.sources.set(id,{...s,setData(data){this.data=data;}})},getLayer(id){return this.layers.get(id)},addLayer(l){this.layers.set(l.id,l)},removeLayer(id){this.layers.delete(id)},removeSource(id){this.sources.delete(id)},on(n,fn){this.events.set(n,fn)},off(n){this.events.delete(n)}};
 let calls=0,geometryCalls=0;
 const at=new Date(Date.now()-10000).toISOString();
 const overlay=attachLiveTransitOverlay(map,{streamBuses:true,renderIntervalMs:16,routeFetcher:async()=>{geometryCalls++;return {ok:true,json:async()=>route};},getVehicles:async()=>{calls++;return {bus:[{id:'bus:1',routeId,longitude:126.9505,latitude:37.5,observedAt:at,sectionOrder:1,nextStopId:'2',nextStopEtaSeconds:40}],metro:[]};}});
 try{
  overlay.setModes({metro:false,bus:true});overlay.start();await wait(70);
  const get=()=>map.getSource(LIVE_SOURCE).data.features.find(f=>f.id==='bus:1');
  const first=get().geometry.coordinates[0];assert.equal(geometryCalls,1);
  map.zoom=12;map.events.get('zoom')();await wait(100);
  map.zoom=17;map.events.get('zoom')();await wait(70);
  assert.ok(get().geometry.coordinates[0]>first,'motion progresses during hidden zoom instead of restarting');
  assert.equal(calls,1);assert.equal(geometryCalls,1);
 }finally{overlay.destroy();}
});
