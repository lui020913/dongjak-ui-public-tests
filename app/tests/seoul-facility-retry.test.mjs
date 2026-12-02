import test from 'node:test';
import assert from 'node:assert/strict';
import {onePage,syncFacilitySource} from '../src/workers/seoul-facility-sync.mjs';
import {SOURCES} from '../functions/lib/seoul-facility-core.mjs';

const source=SOURCES.find(s=>s.id==='cafe');
const validRow={MGTNO:'source-1',BPLCNM:'동작구 테스트 카페',TRDSTATEGBN:'01',TRDSTATENM:'정상영업',
  UPTAENM:'커피숍',X:197956.2,Y:449638.5,RDNWHLADDR:'서울특별시 동작구 상도로 3'};
function jsonResponse(rows,total=rows.length){
  return {ok:true,status:200,json:async()=>({
    [source.service]:{RESULT:{CODE:'INFO-000'},list_total_count:total,row:rows}
  })};
}
async function withFetch(mock,fn){
  const old=globalThis.fetch;globalThis.fetch=mock;
  try{return await fn();}finally{globalThis.fetch=old;}
}
test('retries timeout thrown while reading the JSON response body',async()=>{
  let calls=0;
  await withFetch(async()=>{
    calls++;
    if(calls===1)return {ok:true,status:200,json:async()=>{
      const error=new Error('The operation was aborted due to timeout');
      error.name='TimeoutError';throw error;
    }};
    return jsonResponse([validRow]);
  },async()=>{
    const result=await onePage('PLACEHOLDER_TEST_ONLY',source,1);
    assert.equal(result.total,1);
    assert.equal(result.rows[0].MGTNO,'source-1');
  });
  assert.equal(calls,2);
});
test('retries transient HTTP 503 but not permanent HTTP 403',async()=>{
  let calls=0;
  await withFetch(async()=>{
    calls++;
    return calls===1?{ok:false,status:503}:jsonResponse([validRow]);
  },async()=>assert.equal((await onePage('TEST_KEY',source,1)).total,1));
  assert.equal(calls,2);
  calls=0;
  await withFetch(async()=>{calls++;return {ok:false,status:403};},async()=>
    assert.rejects(onePage('DONT_LEAK_THIS_KEY',source,1),/서울시 API HTTP 403/));
  assert.equal(calls,1);
});
test('repeated abort returns sanitized error without exposing API key',async()=>{
  let calls=0;
  await withFetch(async()=>{calls++;const e=new Error('The operation was aborted due to timeout');
    e.name='TimeoutError';throw e;
  },async()=>{
    await assert.rejects(onePage('VERY_SECRET_API_KEY',source,1001),error=>{
      assert.match(error.message,/page 1001/);
      assert.doesNotMatch(error.message,/VERY_SECRET_API_KEY/);
      return true;
    });
  });
  assert.equal(calls,3);
});
test('complete snapshot stages rows and publishes only in final atomic batch',async()=>{
 const batches=[];const db={prepare(sql){return {bind(...args){return {sql,args,async run(){return {success:true};}};}};},async batch(stmts){batches.push(stmts);return [];}};
 const result=await withFetch(async()=>jsonResponse([validRow]),()=>syncFacilitySource({SEOUL_OPEN_API_KEY:'TEST_KEY',SEOUL_FACILITIES_DB:db},source));
 assert.equal(result.stored,1);assert.equal(batches.length,2);
 assert.match(batches[0][0].sql,/INSERT INTO seoul_facility_stage/);
 assert.match(batches[1][0].sql,/INSERT INTO seoul_facilities/);
 assert.match(batches[1][1].sql,/DELETE FROM seoul_facilities/);
 assert.equal(batches[1][2].args[3],1);
});
test('duplicate source IDs abort instead of publishing an incomplete snapshot',async()=>{
 const batches=[];const db={prepare(sql){return {bind(...args){return {sql,args,async run(){return {success:true};}};}};},async batch(stmts){batches.push(stmts);return [];}};
 await withFetch(async()=>jsonResponse([validRow,validRow]),()=>assert.rejects(syncFacilitySource({SEOUL_OPEN_API_KEY:'TEST_KEY',SEOUL_FACILITIES_DB:db},source),/식별자 누락 또는 중복/));
 assert.equal(batches.length,0);
});
test('short page or changing total cannot delete existing facilities',async()=>{
 const batches=[];const db={prepare(sql){return {bind(...args){return {sql,args,async run(){return {success:true};}};}};},async batch(stmts){batches.push(stmts);return [];}};
 await withFetch(async()=>jsonResponse([validRow],2),()=>assert.rejects(syncFacilitySource({SEOUL_OPEN_API_KEY:'TEST_KEY',SEOUL_FACILITIES_DB:db},source),/불완전한/));
 assert.equal(batches.length,0);
});
test('failed sync records a safe stage-specific diagnostic without deleting old data',async()=>{
  const calls=[];
  const db={
    prepare(sql){return {bind(...args){return {sql,args,async run(){calls.push({sql,args});}}}}},
    async batch(){throw new Error('unexpected D1 write');}
  };
  await withFetch(async()=>{const e=new Error('The operation was aborted due to timeout');
    e.name='TimeoutError';throw e;
  },async()=>assert.rejects(syncFacilitySource({SEOUL_OPEN_API_KEY:'SECRET_DO_NOT_LOG',SEOUL_FACILITIES_DB:db},source),e=>{
    assert.match(e.message,/fetch page 1/);
    assert.doesNotMatch(e.message,/SECRET_DO_NOT_LOG/);
    return true;
  }));
  assert.equal(calls.length,1);
  assert.match(calls[0].args[2],/fetch page 1/);
  assert.ok(!calls[0].sql.includes('DELETE FROM'));
});

test('explicit closure is staged separately and published with the active snapshot',async()=>{
 const batches=[];const db={prepare(sql){return {bind(...args){return {sql,args,async run(){return {success:true};}};}};},async batch(stmts){batches.push(stmts);return [];}};
 const closed={...validRow,MGTNO:'closed-1',TRDSTATEGBN:'03',TRDSTATENM:'폐업'};
 await withFetch(async()=>jsonResponse([validRow,closed]),()=>syncFacilitySource({SEOUL_OPEN_API_KEY:'TEST_KEY',SEOUL_FACILITIES_DB:db},source));
 assert.ok(batches[1][0].sql.includes('INSERT INTO seoul_facility_closed_stage'));
 assert.ok(batches.at(-1).some(s=>s.sql.includes('INSERT INTO seoul_facility_closed ')));
 assert.ok(batches.at(-1).some(s=>s.sql.includes('DELETE FROM seoul_facility_closed WHERE')));
});

test('retries a transient overlapping page before staging and publishing',async()=>{
 const batches=[];const db={prepare(sql){return {bind(...args){return {sql,args,async run(){return {success:true};}};}};},async batch(stmts){batches.push(stmts);return [];}};
 const first=Array.from({length:1000},(_,i)=>({...validRow,MGTNO:'id-'+i}));
 let secondCalls=0;
 const result=await withFetch(async(url)=>{
   if(String(url).includes('/1/1000/'))return jsonResponse(first,1001);
   secondCalls++;
   return jsonResponse([{...validRow,MGTNO:secondCalls===1?'id-0':'id-1000'}],1001);
 },()=>syncFacilitySource({SEOUL_OPEN_API_KEY:'TEST_KEY',SEOUL_FACILITIES_DB:db},source));
 assert.equal(secondCalls,2);assert.equal(result.received,1001);assert.equal(result.stored,1001);
 assert.ok(batches.at(-1).some(x=>x.sql.includes('DELETE FROM seoul_facilities WHERE')));
});
test('persistent repeated page reports overlap and preserves published records',async()=>{
 const batches=[];const db={prepare(sql){return {bind(...args){return {sql,args,async run(){return {success:true};}};}};},async batch(stmts){batches.push(stmts);return [];}};
 const first=Array.from({length:1000},(_,i)=>({...validRow,MGTNO:'id-'+i}));
 await withFetch(async(url)=>String(url).includes('/1/1000/')?jsonResponse(first,1001):jsonResponse([first[0]],1001),
 ()=>assert.rejects(syncFacilitySource({SEOUL_OPEN_API_KEY:'TEST_KEY',SEOUL_FACILITIES_DB:db},source),/missing=0, within=0, overlap=1/));
 assert.ok(!batches.flat().some(x=>/DELETE FROM seoul_facilities WHERE|INSERT INTO seoul_facilities \(/.test(x.sql)));
});
