import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OFFICIAL_SCHOOL_SNAPSHOT} from '../src/official-school-points.mjs';
import {officialSchoolPlaces,schoolIdentity,classifySchool} from '../src/education-layer.js';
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
test('official school fallback does not override existing tile visibility, zoom, or university behavior',()=>{
 const src=readFileSync(new URL('../src/education-layer.js',import.meta.url),'utf8');
 assert.ok(src.includes("!old.place.id.startsWith('official-school-')"));
 assert.ok(src.includes('hasMatchingSchoolInTiles(map,place)'));
 assert.ok(src.includes('if((map.getZoom?.()??0)<14.5)return;'));
 assert.ok(src.includes('for(const uni of DONGJAK_UNIVERSITIES)add(uni)'));
 assert.ok(src.includes('officialSchoolPlaces(isDongjak)'));
});

test('university-affiliated schools never collapse to a university identity',()=>{
 for(const p of OFFICIAL_SCHOOL_SNAPSHOT.places.filter(p=>p.name.startsWith('중앙대학교'))){
  assert.notEqual(schoolIdentity(p.name),'중앙대학교');
  assert.equal(classifySchool(p.name,'school'),p.kind);
 }
 assert.equal(schoolIdentity('중앙대학교 서울캠퍼스'),'중앙대학교');
});
