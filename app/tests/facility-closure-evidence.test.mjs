import test from 'node:test';
import assert from 'node:assert/strict';
import {closureFilter,rememberFacilityClosureEvidence,isCachedClosedFacility} from '../src/facility-closure-evidence.js';
import {normalizeClosedSeoulPlace,SOURCES} from '../functions/lib/seoul-facility-core.mjs';
const p={name:'테스트약국',category:'약국',address:'서울특별시 동작구 상도로 3',lng:126.95,lat:37.49};
test('exact category, registered name, address and nearby coordinates required',()=>{
 const closed=closureFilter([p]);
 assert.equal(closed({...p,address:'서울 동작구 상도로 3'}),true);
 for(const q of [{...p,name:'새약국'},{...p,category:'병원'},{...p,address:''},{...p,address:'동작구 상도로 5'},{...p,lng:126.951}])assert.equal(closed(q),false);
 assert.equal(closed({...p,registeredName:'다른약국'}),false);
});
test('live identity overrides closure and empty evidence preserves OSM',()=>{
 assert.equal(closureFilter([p],[p])(p),false);
 assert.equal(closureFilter([])(p),false);
});
test('only explicitly closed licensing row is evidence',()=>{
 const row={MGTNO:'1',BPLCNM:'테스트약국',X:197956.2,Y:449638.5,RDNWHLADDR:p.address};
 assert.ok(normalizeClosedSeoulPlace({...row,TRDSTATEGBN:'03',TRDSTATENM:'폐업'},SOURCES[0]));
 for(const state of ['휴업','정상영업','운영 미확인',''])assert.equal(normalizeClosedSeoulPlace({...row,TRDSTATENM:state},SOURCES[0]),null);
});

test('shared search/viewport cache expires, preserves official results, and is vetoed by active identity',()=>{
 const now=Date.now();rememberFacilityClosureEvidence('search',[p],[],now);
 assert.equal(isCachedClosedFacility(p,now),true);
 assert.equal(isCachedClosedFacility({...p,source:'서울 열린데이터광장 / 동작구 인허가정보'},now),false);
 rememberFacilityClosureEvidence('viewport',[],[p],now);
 assert.equal(isCachedClosedFacility(p,now),false);
 rememberFacilityClosureEvidence('viewport',[],[],now);
 assert.equal(isCachedClosedFacility(p,now+120001),false);
});
