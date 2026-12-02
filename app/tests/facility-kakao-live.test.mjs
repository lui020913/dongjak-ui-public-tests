import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestGet,onRequestPost,matchKakaoFacility} from '../functions/api/facility-kakao.js';
const q={name:'테스트 독서실',lng:126.95,lat:37.5};
const doc={place_name:q.name,x:'126.95',y:'37.5',road_address_name:'서울 동작구 시험로 1',phone:'02-123-4567',place_url:'http://place.map.kakao.com/123'};
const env={KAKAO_LOCAL_LIVE_ENABLED:'1',KAKAO_LOCAL_REST_API_KEY:'test-key'};
const req=(body=q,origin='https://app.example')=>new Request('https://app.example/api/facility-kakao',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
test('disabled without explicit flag and key; invalid requests never reach provider',async()=>{
 assert.deepEqual(await onRequestGet({env:{}}).json(),{enabled:false});
 for(const ctx of [{request:req(),env:{}},{request:req(q,'https://other.example'),env},{request:req({...q,lng:0}),env}]){const r=await onRequestPost({...ctx,fetcher:()=>assert.fail('unexpected upstream')});assert.ok([400,403,503].includes(r.status));}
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
