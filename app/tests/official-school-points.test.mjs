import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OFFICIAL_SCHOOL_SNAPSHOT} from '../src/official-school-points.mjs';
import {officialSchoolPlaces,schoolIdentity,classifySchool,schoolFacilityRecords,officialSchoolByName,mergeSchoolFacilities,OFFICIAL_SCHOOL_TILE_ALIASES} from '../src/education-layer.js';
test('verified active Dongjak school snapshot has 45 unique points and metadata',()=>{
 const rows=OFFICIAL_SCHOOL_SNAPSHOT.places;
 assert.equal(rows.length,45);
 assert.equal(new Set(rows.map(p=>p.id)).size,45);
 assert.equal(new Set(rows.map(p=>schoolIdentity(p.name))).size,45);
 assert.ok(rows.every(p=>p.id.startsWith('official-school-')&&p.address.startsWith('서울특별시 동작구')&&p.lng>=126.89&&p.lng<=127.01&&p.lat>=37.44&&p.lat<=37.54&&['elementary','middle','high'].includes(p.kind)));
 assert.equal(OFFICIAL_SCHOOL_SNAPSHOT.acquired,'2026-12-02');
 assert.match(OFFICIAL_SCHOOL_SNAPSHOT.sha256,/^[0-9a-f]{64}$/);
 assert.equal(officialSchoolPlaces(()=>true).length,45);
 assert.deepEqual(officialSchoolPlaces(()=>false),[]);
});
test('official school owns one identity across source coordinates and names',()=>{
 const school=schoolFacilityRecords().find(p=>p.name.startsWith('서울노량진'))||schoolFacilityRecords()[0];
 const same={...school,id:'osm-1',name:school.name.replace(/^서울/,'서울 '),lng:school.lng+.001};
 const other={id:'other',name:'미확인학교',category:'학교',lng:school.lng,lat:school.lat};
 const merged=mergeSchoolFacilities([same,other]);
 assert.equal(merged.length,46);
 assert.equal(merged.find(p=>p.id===school.id).lng,school.lng);
 assert.equal(merged.some(p=>p.id==='osm-1'),false);
 assert.equal(merged.some(p=>p.id==='other'),true);
 assert.equal(officialSchoolByName(same.name)?.id,school.id);
 assert.ok(OFFICIAL_SCHOOL_TILE_ALIASES.includes(same.name));
 assert.equal(officialSchoolByName('중앙대학교'),null);
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 assert.doesNotMatch(main,/installEducationLayer\(/);
 const shared=readFileSync(new URL('../src/seoul-official-facilities.js',import.meta.url),'utf8');
 assert.match(shared,/mergeSchoolFacilities\(result\.merged/);
 const civic=readFileSync(new URL('../src/civic-facility-layer.js',import.meta.url),'utf8');
 assert.match(civic,/OFFICIAL_SCHOOL_TILE_ALIASES/);
});

test('university-affiliated schools never collapse to a university identity',()=>{
 for(const p of OFFICIAL_SCHOOL_SNAPSHOT.places.filter(p=>p.name.startsWith('중앙대학교'))){
  assert.notEqual(schoolIdentity(p.name),'중앙대학교');
  assert.equal(classifySchool(p.name,'school'),p.kind);
 }
 assert.equal(schoolIdentity('중앙대학교 서울캠퍼스'),'중앙대학교');
});
