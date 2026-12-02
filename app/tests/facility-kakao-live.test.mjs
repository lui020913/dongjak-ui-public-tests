import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestGet,onRequestPost,matchKakaoFacility,reserveKakaoQuota,DAILY_LIMIT,QUOTA_SQL,storeKakaoLink,readKakaoLink} from '../functions/api/facility-kakao.js';
const q={name:'테스트 독서실',lng:126.95,lat:37.5};
const doc={place_name:q.name,x:'126.95',y:'37.5',road_address_name:'서울 동작구 시험로 1',phone:'02-123-4567',place_url:'http://place.map.kakao.com/123'};
const db={prepare:()=>({bind:()=>({first:async()=>({calls:1})})})};
const env={SEOUL_FACILITIES_DB:db,KAKAO_LOCAL_LIVE_ENABLED:'1',KAKAO_LOCAL_REST_API_KEY:'test-key'};
const req=(body=q,origin='https://app.example')=>new Request('https://app.example/api/facility-kakao',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
test('disabled without explicit flag and key; invalid requests never reach provider',async()=>{
 assert.deepEqual(await (await onRequestGet({env:{}})).json(),{enabled:false});
 for(const ctx of [{request:req(),env:{}},{request:req(q,'https://other.example'),env},{request:req({...q,lng:0}),env}]){const r=await onRequestPost({...ctx,fetcher:()=>assert.fail('unexpected upstream')});assert.ok([400,403,503].includes(r.status));}
});
test('Kakao capability remains disabled until the shared daily-quota table exists',async()=>{
 const missing={prepare:()=>({first:async()=>{throw Error('no migration');}})};
 const response=await onRequestGet({env:{...env,SEOUL_FACILITIES_DB:missing},request:new Request('https://app.example/api/facility-kakao')});
 assert.equal((await response.json()).enabled,false);
});
test('exact nearby unique match only; no spoofed URLs or distant same name',()=>{
 assert.equal(matchKakaoFacility([doc,doc],q),null);
 assert.equal(matchKakaoFacility([{...doc,x:'127'}],q),null);
 assert.equal(matchKakaoFacility([{...doc,place_url:'https://evil.example/123'}],q),null);
 assert.equal(matchKakaoFacility([doc],q).phone,'02-123-4567');
});
test('live lookup stays no-store and strips raw provider data and credentials',async()=>{
 const r=await onRequestPost({request:req(),env,fetcher:async(url,o)=>{assert.equal(url.searchParams.get('radius'),'100');assert.equal(o.headers.Authorization,'KakaoAK test-key');assert.equal(o.redirect,'manual');return Response.json({documents:[{...doc,secret:'PRIVATE'}]});}});
 assert.equal(r.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(await r.json(),{status:'ok',place:{address:doc.road_address_name,phone:doc.phone,url:'https://place.map.kakao.com/123'}});
});

test('shared quota is atomic and fails closed before external requests',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {readFileSync}=await import('node:fs');
 const sqlite=new DatabaseSync(':memory:');
 try{
  sqlite.exec(readFileSync(new URL('../migrations/0003_kakao_local_daily_quota.sql',import.meta.url),'utf8'));
  const makeDb=()=>({prepare(sql){assert.equal(sql,QUOTA_SQL);return {bind(...args){return {async first(){return sqlite.prepare(sql).get(...args)??null;}};}};}});
  const before=Date.parse('2026-12-02T14:59:59Z');
  const after=before+1000;
  const results=await Promise.all(Array.from({length:DAILY_LIMIT+20},()=>reserveKakaoQuota(makeDb(),before)));
  assert.equal(results.filter(Boolean).length,DAILY_LIMIT);
  assert.equal(await reserveKakaoQuota(makeDb(),before),false);
  assert.equal(await reserveKakaoQuota(makeDb(),after),true);
  assert.equal(sqlite.prepare('SELECT calls FROM kakao_local_daily_quota WHERE day=?').get('2026-12-02').calls,DAILY_LIMIT);
  assert.equal(sqlite.prepare('SELECT calls FROM kakao_local_daily_quota WHERE day=?').get('2026-12-03').calls,1);
 }finally{sqlite.close();}
 for(const [database,status] of [[undefined,503],[{prepare(){throw Error('offline');}},503],[{prepare:()=>({bind:()=>({first:async()=>null})})},429]]){
  const response=await onRequestPost({request:req(),env:{...env,SEOUL_FACILITIES_DB:database},fetcher:()=>assert.fail('quota not reserved')});
  assert.equal(response.status,status);
 }
});

test('persistent references contain only independent key and Kakao ID/link; link GET never spends quota',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {readFileSync}=await import('node:fs');
 const sqlite=new DatabaseSync(':memory:');
 try{
  sqlite.exec(readFileSync(new URL('../migrations/0004_kakao_facility_links.sql',import.meta.url),'utf8'));
  const database={prepare(sql){return {bind(...args){return {async first(){return sqlite.prepare(sql).get(...args)??null;},async run(){return sqlite.prepare(sql).run(...args);}};}};}};
  await storeKakaoLink(database,q,'https://place.map.kakao.com/123');
  await storeKakaoLink(database,q,'https://evil.example/999');
  assert.equal(await readKakaoLink(database,q),'https://place.map.kakao.com/123');
  assert.equal(await readKakaoLink(database,{...q,name:'다른 시설'}),'');
  const row=sqlite.prepare('SELECT * FROM kakao_facility_links').get();
  assert.deepEqual(Object.keys(row),['facility_key','place_id','place_url']);
  assert.equal(row.place_id,'123');
  const query=new URLSearchParams(q);
  const response=await onRequestGet({env:{SEOUL_FACILITIES_DB:database},request:new Request('https://app.example/api/facility-kakao?'+query)});
  assert.deepEqual(await response.json(),{enabled:false,link:'https://place.map.kakao.com/123'});
 }finally{sqlite.close();}
});
test('session memory reuses matched facts only until expiry or clear; no persisted data',async()=>{
 const {createKakaoSession}=await import('../src/facility-kakao-session.mjs');
 let clock=0;const session=createKakaoSession({now:()=>clock,maxAge:100,maxEntries:2});
 const place={address:doc.road_address_name,phone:doc.phone,url:'https://place.map.kakao.com/123',secret:'raw'};
 session.put(q,place);
 assert.deepEqual(session.get(q),{address:place.address,phone:place.phone,url:place.url});
 assert.equal(session.get({...q,name:'other'}),null);
 clock=100;assert.equal(session.get(q),null);
 session.put(q,place);session.clear();assert.equal(session.get(q),null);
 session.put(q,{...place,url:'https://evil.example/123'});assert.equal(session.get(q),null);
});

test('auto lookup resolves a Kakao map link even when other sources filled facts; cached result avoids new calls',async()=>{
 const {createKakaoSession,autoKakaoDetails}=await import('../src/facility-kakao-session.mjs');
 const session=createKakaoSession();let calls=[];
 const place={address:'서울 동작구 시험로 1',phone:'02-123-4567',url:'https://place.map.kakao.com/123'};
 const fetcher=async(url,options)=>{calls.push(options.method||'GET');return Response.json(options.method==='POST'?{place}:{enabled:true});};
 assert.deepEqual(await autoKakaoDetails({...q,address:'known',phone:'known'},{session,fetcher}),place);
 assert.deepEqual(calls,['GET','POST']);
 assert.deepEqual(await autoKakaoDetails(q,{session,fetcher}),place);
 assert.deepEqual(calls,['GET','POST']);
});
test('auto lookup deduplicates failed and concurrent requests and respects hidden or closed sheets',async()=>{
 const {createKakaoSession,autoKakaoDetails}=await import('../src/facility-kakao-session.mjs');
 let now=0,posts=0;const session=createKakaoSession({now:()=>now,retryAge:60});
 const fetcher=async(url,o)=>{if(o.method==='POST'){posts++;return Response.json({status:'not_found'});}return Response.json({enabled:true});};
 await Promise.all([autoKakaoDetails(q,{session,fetcher}),autoKakaoDetails(q,{session,fetcher})]);
 await autoKakaoDetails(q,{session,fetcher});assert.equal(posts,1);
 now=61;await autoKakaoDetails(q,{session,fetcher});assert.equal(posts,2);
 const closed=new AbortController();closed.abort();
 await autoKakaoDetails(q,{session,fetcher,signal:closed.signal});
 await autoKakaoDetails(q,{session,fetcher,visible:()=>false});assert.equal(posts,2);
});
test('auto lookup requests missing facts after capability check and preserves saved link',async()=>{
 const {createKakaoSession,autoKakaoDetails}=await import('../src/facility-kakao-session.mjs');
 let link='',posts=0;
 await autoKakaoDetails(q,{session:createKakaoSession(),onLink:v=>{link=v;},fetcher:async(url,o)=>{
  if(o.method==='POST'){posts++;return Response.json({place:{address:'서울 동작구 시험로 1',phone:'02-123-4567',url:'https://place.map.kakao.com/123'}});}
  return Response.json({enabled:true,link:'https://place.map.kakao.com/123'});
 }});
 assert.equal(link,'https://place.map.kakao.com/123');assert.equal(posts,1);
});

test('conservative nearby clinic and postal variants match only with category and unique identity',()=>{
 const clinic={...q,name:'프라임피부과',type:'의원'};
 const candidate={...doc,place_name:'프라임의원',category_name:'의료,건강 > 병원 > 의원',x:String(q.lng+0.0001)};
 assert.equal(matchKakaoFacility([candidate],clinic)?.phone,doc.phone);
 assert.equal(matchKakaoFacility([candidate],{...clinic,type:'카페'}),null);
 assert.equal(matchKakaoFacility([{...candidate,category_name:'음식점'}],clinic),null);
 assert.equal(matchKakaoFacility([{...candidate,x:String(q.lng+0.0005)}],clinic),null);
 assert.equal(matchKakaoFacility([candidate,{...candidate,place_name:'프라임피부과의원'}],clinic),null);
 const post={...q,name:'노량진우편취급국',type:'우체국'};
 const postal={...doc,place_name:'서울노량진1동우편취급국',category_name:'공공기관 > 우체국'};
 assert.equal(matchKakaoFacility([postal],post)?.phone,doc.phone);
 assert.equal(matchKakaoFacility([postal,{...postal,place_name:'서울노량진2동우편취급국'}],post),null);
 assert.equal(matchKakaoFacility([postal],{...post,name:'노량진2동우편취급국'}),null);
 assert.equal(matchKakaoFacility([{...postal,x:''}],post),null);
});

test('postal name fallback remains local, unique and spends a separate quota reservation',async()=>{
 const input={...q,name:'노량진우편취급국',type:'우체국'};
 let reservations=0,queries=[];
 const database={prepare(sql){return {bind(){return {first:async()=>{assert.equal(sql,QUOTA_SQL);return {calls:++reservations};},run:async()=>{}};}};}};
 const response=await onRequestPost({request:req(input),env:{...env,SEOUL_FACILITIES_DB:database},fetcher:async url=>{
  queries.push(url.searchParams.get('query'));
  return Response.json({documents:queries.length===1?[]:[{...doc,place_name:'서울노량진1동우편취급국',category_name:'공공기관 > 우체국'}]});
 }});
 assert.equal((await response.json()).status,'ok');
 assert.deepEqual(queries,['노량진우편취급국','우편취급국']);assert.equal(reservations,2);
});
