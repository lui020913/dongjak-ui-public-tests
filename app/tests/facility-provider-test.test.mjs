import test from 'node:test';
import assert from 'node:assert/strict';
import {probeNaver} from '../functions/api/facility-provider-test.js';
const token='test-token-'.repeat(4);
const req=(authorization='Bearer '+token,method='POST')=>new Request('https://example.pages.dev/api/facility-provider-test',{method,headers:{Authorization:authorization}});
const env={FACILITY_PROVIDER_TEST_TOKEN:token,NAVER_HUB_CLIENT_ID:'fake-id',NAVER_HUB_CLIENT_SECRET:'fake-secret'};
test('probe requires independent operator token before any upstream calls',async()=>{
 for(const context of [{request:req('Bearer wrong'),env},{request:req(),env:{...env,FACILITY_PROVIDER_TEST_TOKEN:''}},{request:req('Bearer '+token,'GET'),env}]){
   const r=await probeNaver({...context,fetcher:()=>assert.fail('upstream called')});assert.ok([401,405].includes(r.status));
 }
});
test('missing preview bindings are explicit and do not call Naver',async()=>{
 const r=await probeNaver({request:req(),env:{FACILITY_PROVIDER_TEST_TOKEN:token},fetcher:()=>assert.fail('upstream called')});
 assert.equal(r.status,503);assert.equal((await r.json()).status,'not_configured');
});
test('fixed sample authenticates with registered server bindings and leaks no provider content',async()=>{
 const r=await probeNaver({request:req(),env,fetcher:async(url,opts)=>{
  assert.equal(url.origin,'https://naverapihub.apigw.ntruss.com');assert.equal(url.searchParams.get('query'),'동작구 찬솔약국');
  assert.equal(opts.headers['X-NCP-APIGW-API-KEY-ID'],'fake-id');assert.equal(opts.headers['X-NCP-APIGW-API-KEY'],'fake-secret');
  return Response.json({items:[{title:'PRIVATE_PROVIDER_RESULT'}]});
 }});
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
 assert.deepEqual(await r.json(),{provider:'naver',status:'ok',authenticated:true,validResponse:true});
});
test('Naver auth rejection reports status without raw error or key',async()=>{
 const r=await probeNaver({request:req(),env,fetcher:async()=>new Response('PRIVATE_UPSTREAM_ERROR',{status:401})});
 assert.equal(r.status,502);assert.deepEqual(await r.json(),{provider:'naver',status:'http_error',upstreamStatus:401});
});
