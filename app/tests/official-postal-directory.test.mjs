import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedPlaceRecord,verifiedDisplayName} from '../src/verified-place-directory.js';
import {normalizeFacilityCategory} from '../src/facility-display-names.js';
const names=["서울동작우체국","서울노량진우체국","서울사당동우체국","서울상도동우체국","서울흑석동우체국","서울노량진1동우편취급국","서울노량진2동우편취급국","서울사당5동우편취급국","서울사당우성우편취급국","서울동작약수우편취급국","중앙대학교우편취급국","숭실대학교우편취급국"];
test('all twelve confirmed official postal branches have directory records',()=>{
 for(const name of names){const row=verifiedPlaceRecord(name);assert.ok(row,name);assert.equal(verifiedDisplayName(name),name);assert.match(row.address,/서울특별시 동작구/);assert.match(row.phone,/^02-\d{3,4}-\d{4}$/);assert.equal(normalizeFacilityCategory('post_office',name),'우체국');}
 assert.notEqual(verifiedDisplayName('노량진1동우편취급국'),verifiedDisplayName('노량진2동우편취급국'));
 assert.equal(verifiedPlaceRecord('노량진우편취급국'),null);
});
