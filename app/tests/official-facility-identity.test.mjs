import test from 'node:test';
import assert from 'node:assert/strict';
import {matchOfficialFacility,freshOfficialSource,lookupOfficialFacility} from '../src/official-facility-identity.mjs';
const p={name:'프라임피부과',category:'의원',lng:126.93839,lat:37.50431,address:'서울특별시 동작구 상도로 174, 5층 (상도동)'};
const official={...p,name:'프라임의원',id:'clinic:test',phone:'02-123-4567'};
test('registered medical name wins only with close coordinates and matching full address',()=>{
 assert.equal(matchOfficialFacility(p,[official]),official);
 assert.equal(matchOfficialFacility({...p,address:''},[official]),null);
 assert.equal(matchOfficialFacility({...p,address:'서울특별시 동작구 상도로 174, 6층'},[official]),null);
 assert.equal(matchOfficialFacility({...p,lng:p.lng+.001},[official]),null);
 assert.equal(matchOfficialFacility(p,[official,{...official,id:'clinic:other'}]),null);
 assert.equal(matchOfficialFacility({...p,name:'다른의원'},[official]),null);
 assert.equal(matchOfficialFacility({...p,phone:'02-999-9999'},[official]),null);
});
test('confirmed legacy pharmacy alias matches official location, not another branch',()=>{
 const row={id:'pharmacy:test',name:'찬솔약국',category:'약국',address:'서울특별시 동작구 만양로 86 (노량진동)',lng:126.9446149,lat:37.5112085};
 const old={name:'신천지약국',category:'약국',lng:row.lng,lat:row.lat};
 assert.equal(matchOfficialFacility(old,[row]),row);
 assert.equal(matchOfficialFacility({...old,lat:37.512},[row]),null);
});
test('official lookup is bounded, unique and requires fresh complete successful source',async()=>{
 const now=Date.parse('2026-12-02T00:00:00Z');
 const sync=[{source_id:'clinic',status:'ok',last_success:new Date(now-1000).toISOString()}];
 const result=await lookupOfficialFacility(p,{now,fetcher:async url=>{assert.match(url,/category=/);return Response.json({ok:true,places:[official],sync,hasMore:false});}});
 assert.deepEqual(result,official);
 assert.equal(freshOfficialSource(p,[{...sync[0],status:'error'}],now),false);
 assert.equal(freshOfficialSource(p,sync,now+73*3600000),false);
 assert.equal(await lookupOfficialFacility(p,{now,fetcher:async()=>Response.json({ok:true,places:[official],sync,hasMore:true})}),null);
});
