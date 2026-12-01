import test from 'node:test';
import assert from 'node:assert/strict';
import {providerRequest,lookup} from '../scripts/facility-provider-lookup.mjs';
test('new Naver HUB uses correct host and headers',()=>{
 const r=providerRequest('naver','동작구 찬솔약국',{NAVER_HUB_CLIENT_ID:'fake-id',NAVER_HUB_CLIENT_SECRET:'fake-secret'});
 assert.equal(r.url.origin,'https://naverapihub.apigw.ntruss.com');
 assert.equal(r.url.pathname,'/search/v1/local');
 assert.equal(r.url.searchParams.get('query'),'동작구 찬솔약국');
 assert.equal(r.headers['X-NCP-APIGW-API-KEY-ID'],'fake-id');
 assert.equal(r.headers['X-NCP-APIGW-API-KEY'],'fake-secret');
});
test('legacy Naver and Kakao retain separate authentication',()=>{
 const n=providerRequest('naver','동작구 약국',{NAVER_CLIENT_ID:'fake-id',NAVER_CLIENT_SECRET:'fake-secret'});
 assert.equal(n.url.pathname,'/v1/search/local.json');
 assert.equal(n.headers['X-Naver-Client-Id'],'fake-id');
 const k=providerRequest('kakao','동작구 약국',{KAKAO_LOCAL_REST_API_KEY:'fake-key'});
 assert.equal(k.url.origin,'https://dapi.kakao.com');
 assert.equal(k.headers.Authorization,'KakaoAK fake-key');
});
test('unconfigured provider never calls upstream',async()=>{
 const r=await lookup('naver','동작구 약국',{env:{},fetcher:()=>assert.fail('unexpected request')});
 assert.equal(r.status,'not_configured');
});
test('provider results are independent and not cached; failures do not leak details',async()=>{
 const env={KAKAO_LOCAL_REST_API_KEY:'fake-key'};
 const r=await lookup('kakao','동작구 약국',{env,fetcher:async(u,o)=>{
   assert.equal(o.cache,'no-store');assert.equal(o.redirect,'manual');
   return Response.json({documents:[{place_name:'B'},{place_name:'A'}]});
 }});
 assert.deepEqual(r.items.map(x=>x.place_name),['B','A']);
 const bad=await lookup('kakao','동작구 약국',{env,fetcher:async()=>new Response('private details',{status:403})});
 assert.deepEqual(bad,{provider:'kakao',status:'http_error',httpStatus:403});
});

 test('redirects are rejected without sending credentials to another origin',async()=>{
 const env={NAVER_HUB_CLIENT_ID:'fake-id',NAVER_HUB_CLIENT_SECRET:'fake-secret'};
 let calls=0;const r=await lookup('naver','동작구 약국',{env,fetcher:async(url,options)=>{calls++;assert.equal(options.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://example.invalid/'}});}});
 assert.equal(calls,1);assert.deepEqual(r,{provider:'naver',status:'http_error',httpStatus:302});
 });
