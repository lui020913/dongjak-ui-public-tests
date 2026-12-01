import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {syncFacilitySource} from '../src/workers/seoul-facility-sync.mjs';
import {SOURCES} from '../functions/lib/seoul-facility-core.mjs';
const def=SOURCES[0];
function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const file of ['0001_seoul_facility_cache.sql','0002_seoul_facility_stage.sql'])sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 let failFinalize=false;
 const db={prepare(q){return {bind(...args){return {q,args,async run(){return sql.prepare(q).run(...args);}};}};},async batch(stmts){
   sql.exec('BEGIN');try{for(const s of stmts){if(failFinalize&&s.q.includes('INSERT INTO seoul_facility_closed ('))throw new Error('injected publish failure');sql.prepare(s.q).run(...s.args);}sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}
 }};
 const row={MGTNO:'a',BPLCNM:'기존약국',TRDSTATEGBN:'01',TRDSTATENM:'정상영업',X:197956.2,Y:449638.5,RDNWHLADDR:'서울특별시 동작구 상도로 3'};
 const oldFetch=globalThis.fetch;
 const sync=async(rows,total=rows.length)=>{globalThis.fetch=async()=>Response.json({[def.service]:{RESULT:{CODE:'INFO-000'},list_total_count:total,row:rows}});try{return await syncFacilitySource({SEOUL_OPEN_API_KEY:'TEST_ONLY',SEOUL_FACILITIES_DB:db},def);}finally{globalThis.fetch=oldFetch;}};
 return {sql,row,sync,fail(){failFinalize=true;},recover(){failFinalize=false;}};
}
test('real SQLite migration and atomic publication, including rollback and reopening',async()=>{
 const {sql,row,sync,fail,recover}=fixture();
 try{
 await sync([row]);assert.equal(sql.prepare('SELECT name FROM seoul_facilities').get().name,'기존약국');
 await assert.rejects(sync([row],2),/불완전한/);assert.equal(sql.prepare('SELECT count(*) AS n FROM seoul_facilities').get().n,1);
 const closed={...row,TRDSTATEGBN:'03',TRDSTATENM:'폐업'};
 const active={...row,MGTNO:'b',BPLCNM:'신규약국'};
 fail();await assert.rejects(sync([closed,active]),/injected publish failure/);
 assert.equal(sql.prepare('SELECT name FROM seoul_facilities').get().name,'기존약국');
 assert.equal(sql.prepare('SELECT count(*) AS n FROM seoul_facility_closed').get().n,0);
 recover();await sync([closed,active]);
 assert.equal(sql.prepare('SELECT name FROM seoul_facilities').get().name,'신규약국');
 assert.equal(sql.prepare('SELECT name FROM seoul_facility_closed').get().name,'기존약국');
 await sync([row,active]);assert.equal(sql.prepare('SELECT count(*) AS n FROM seoul_facilities').get().n,2);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM seoul_facility_closed').get().n,0);
 for(const table of ['seoul_facility_stage','seoul_facility_closed_stage'])assert.equal(sql.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
 }finally{sql.close();}
});
