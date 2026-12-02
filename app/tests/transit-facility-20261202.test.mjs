import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeBusMotion,addBusPrediction,sampleBusMotion} from '../src/live-bus-motion.js';
import {repairRailDisplayContinuity} from '../src/rail-display-continuity.mjs';
const A=[126.95,37.5],B=[126.951,37.5],C=[126.951,37.501];
const route={routeId:'100100123',coordinates:[A,B,C],stops:[{seq:1,stationId:'1',lng:A[0],lat:A[1]},{seq:2,stationId:'2',lng:B[0],lat:B[1]},{seq:3,stationId:'3',lng:C[0],lat:C[1]}]};
test('expired ETA on a confirmed section corrects a tracked bus to its next stop, not back to its old GPS point',()=>{
 const props={sectionOrder:1,nextStopId:'2',nextStopEtaSeconds:20};
 const prior=makeBusMotion(null,[126.9502,37.5],route,props,1000);
 const next=makeBusMotion(prior,[126.9503,37.5],route,props,45000);
 const corrected=addBusPrediction(next,prior,2000,1000);
 assert.ok(Math.abs(sampleBusMotion(corrected,45000).coordinates[0]-B[0])<1e-7);
});
test('rail display bridge retains verified vertices and stays within a short local gap',()=>{
 const f=coordinates=>({type:'Feature',properties:{line:'9호선',opacity:.97},geometry:{type:'LineString',coordinates}});
 const raw={features:[f([[126.94,37.51],[126.9403,37.51]]),f([[126.9406,37.51004],[126.9409,37.5101]])]};
 const display=repairRailDisplayContinuity(raw);assert.equal(display.features[0],raw.features[0]);
 const bridge=display.features.find(f=>f.properties.displayGap);assert.ok(bridge);assert.equal(bridge.properties.schematic,true);
 assert.deepEqual(bridge.geometry.coordinates[0],raw.features[0].geometry.coordinates[1]);assert.deepEqual(bridge.geometry.coordinates.at(-1),raw.features[1].geometry.coordinates[0]);assert.ok(bridge.geometry.coordinates.length>2);
});
test('ordinary facility details hide unverified rows, truthful missing values, and only necessary safety notices',()=>{
 const s=readFileSync(new URL('../src/place-details.js',import.meta.url),'utf8');
 assert.doesNotMatch(s,/조회 지연|등록된 전화번호 없음|AI 설명 내용이 없습니다|카카오맵 시설정보 조회/);
 assert.match(s,/phone=p\.phone\|\|liveFacts\?\.phone\|\|''/);
 assert.match(s,/textContent=value\|\|'미확인'/);
 assert.match(s,/show\(addressRow,Boolean\(address\)\);show\(phoneRow,Boolean\(phone\)\);show\(siteRow,Boolean\(p.website\)\)/);
 assert.match(s,/if\(!layerContent&&policeNotice\)/);
 assert.doesNotMatch(s,/void loadExplanation\(|AI 시설 안내/);
 assert.match(s,/facilityFallbackDescription\(p\.name,p\.type\)/);
});
