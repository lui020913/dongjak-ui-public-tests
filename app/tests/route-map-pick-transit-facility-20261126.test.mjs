import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRouteMapPickArbiter} from '../src/route-map-pick-arbiter.js';
const read=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
test('named bus, metro and facility win over a generic coordinate in the same click',()=>{
 for(const name of ['중앙대학교','상도역','중앙대학교 정류장']){
  const jobs=[],calls=[],picker=createRouteMapPickArbiter(fn=>jobs.push(fn));
  picker.defer(()=>calls.push('coordinate'));
  picker.named(()=>calls.push(name));
  jobs.forEach(fn=>fn());
  assert.deepEqual(calls,[name]);
 }
});
test('empty map still opens coordinate fallback; cancellation and rejected named hits do not',()=>{
 const jobs=[],calls=[],picker=createRouteMapPickArbiter(fn=>jobs.push(fn));
 picker.defer(()=>calls.push('coordinate'));jobs.shift()();assert.deepEqual(calls,['coordinate']);
 picker.defer(()=>calls.push('stale'));picker.cancel();jobs.shift()();
 picker.defer(()=>calls.push('ground'));assert.equal(picker.named(()=>false),false);jobs.shift()();
 assert.deepEqual(calls,['coordinate']);
});
test('all transport marker click owners support picking and route buttons do not close before validation',()=>{
 const s=read('transport-map.js'),m=read('main.js'),p=read('place-details.js');
 assert.ok(s.includes("if(canPickRoute())onRoutePick(place);"));
 assert.ok(s.includes("if(picking)onRoutePick(candidates[0]);"));
 const buttons=s.slice(s.indexOf("for(const [buttonId,which] of [['transport-use-start'"),s.indexOf("map.addSource('transport-bus'"));
 assert.ok(buttons.includes('onRouteSelect(which,{...selected})'));assert.ok(!buttons.includes('close(false)'));
 assert.ok(m.includes('routeMapPickArbiter.defer(()=>'));
 assert.ok(m.includes('routeMapPickArbiter.named(()=>showTransitRouteConfirmation'));
 assert.ok(m.includes("source:'facility',lines:[]"));
 assert.ok(p.includes('address:placeData({...place,lng,lat}).address'));
});

test('route location confirmation shows place metadata without redundant confirmation question',()=>{
 const m=read('main.js');
 const s=m.slice(m.indexOf('function showTransitRouteConfirmation(place)'),m.indexOf('// Some HTML-based facility pins'));
 assert.doesNotMatch(s,/이곳이 맞습니까|역명과 호선을 확인해 주세요/);
 assert.ok(s.includes('place.address'));
});


function pickHarness(mode='start'){
 const main=read('main.js'), events=[],jobs=[],nodes=new Map();
 const make=(id,initial=true)=>{let h=initial;return {get hidden(){return h},set hidden(v){events.push([id,v]);h=v},textContent:'',replaceChildren(){},append(){}}};
 for(const id of ['route-pick-hint','route-transit-confirm','route-transit-confirm-name','route-transit-confirm-desc','route-transit-confirm-lines','route-transit-accept'])nodes.set(id,make(id,id!=='route-pick-hint'));
 const ctx={app:{dataset:{tab:'map'}},routePickMode:mode,communityPickMode:false,addMode:false,routeTransitCandidate:null,routeCandidateMarker:null,
  routeMapPickArbiter:createRouteMapPickArbiter(fn=>jobs.push(fn)),document:{getElementById:id=>nodes.get(id),createElement:()=>({style:{setProperty(){}}})},
  maplibregl:{Marker:class{setLngLat(){return this}addTo(){events.push(['marker','add']);return this}remove(){events.push(['marker','remove'])}getElement(){return {classList:{add(){}}}}}},
  map:{},immersiveChrome:{restore(){}},requireRouteEndpoint:()=>true,subwayLineColor:()=> '#008000',fetchRouteRoadAddress:async()=>null};
 vm.createContext(ctx);
 vm.runInContext(main.slice(main.indexOf('function syncRoutePickHint(){'),main.indexOf('function syncRoutePresentation()')),ctx);
 vm.runInContext(main.slice(main.indexOf('function selectNamedRouteMapPlace('),main.indexOf('// Some HTML-based facility pins')),ctx);
 vm.runInContext(main.slice(main.indexOf('function closeTransitRouteConfirmation()'),main.indexOf('function closeRouteSearch()')),ctx);
 return {ctx,events,jobs,nodes};
}
test('named facility, bus and metro swap the hint for one confirmation, without any reopen or intermediate visibility write',()=>{
 for(const place of [{kind:'point',source:'facility',name:'보라매공원',category:'공원'},{kind:'bus',name:'보라매공원 정류장'},{kind:'subway',name:'보라매공원역',lines:['신림선']}]){
  const {ctx,events,jobs,nodes}=pickHarness();Object.assign(place,{lng:126.92,lat:37.49});
  ctx.routeMapPickArbiter.defer(()=>ctx.showTransitRouteConfirmation({kind:'point',name:'wrong',lng:1,lat:1}));
  assert.equal(ctx.selectNamedRouteMapPlace(place),true);jobs.forEach(fn=>fn());
  assert.equal(ctx.selectNamedRouteMapPlace(place),false);ctx.syncRoutePickHint();
  assert.deepEqual(events,[['route-pick-hint',true],['marker','add'],['route-transit-confirm',false]]);
  assert.equal(nodes.get('route-transit-confirm-name').textContent,place.name);
  assert.equal(nodes.get('route-transit-accept').textContent,'여기서 출발');
 }
});
test('retry restores the picker once; accept or cancel does not briefly reopen it',()=>{
 const {ctx,events,nodes}=pickHarness('end');const place={kind:'point',source:'facility',name:'중앙대학교',lng:126.96,lat:37.50};
 ctx.showTransitRouteConfirmation(place);events.length=0;ctx.closeTransitRouteConfirmation();ctx.closeTransitRouteConfirmation();
 assert.deepEqual(events,[['route-transit-confirm',true],['marker','remove'],['route-pick-hint',false]]);
 assert.equal(ctx.showTransitRouteConfirmation(place),true);assert.equal(nodes.get('route-transit-accept').textContent,'여기로 도착');
 events.length=0;ctx.routePickMode=null;ctx.closeTransitRouteConfirmation();ctx.syncRoutePickHint();
 assert.deepEqual(events,[['route-transit-confirm',true],['marker','remove']]);
});
test('coordinate lookup stays on the same candidate; stale responses do not modify a reopened selection',async()=>{
 const {ctx,events,nodes}=pickHarness('waypoint');let resolve;ctx.fetchRouteRoadAddress=()=>new Promise(r=>resolve=r);
 assert.equal(ctx.showTransitRouteConfirmation({kind:'point',name:'지도에서 선택한 위치',lng:126.92,lat:37.49}),true);
 assert.equal(nodes.get('route-transit-confirm-name').textContent,'주변 도로명 주소 확인 중…');
 assert.equal(nodes.get('route-transit-accept').textContent,'경유지 추가');
 ctx.closeTransitRouteConfirmation();ctx.showTransitRouteConfirmation({kind:'point',source:'facility',name:'공원',lng:126.92,lat:37.49});
 resolve('이전 주소');await Promise.resolve();assert.equal(nodes.get('route-transit-confirm-name').textContent,'공원');
});
test('picker entry does not create a second instruction toast and exit clears mode before closing',()=>{
 const s=read('main.js'),begin=s.slice(s.indexOf('function beginRoutePick('),s.indexOf('function pickRouteLocation('));
 assert.doesNotMatch(begin,/\btoast\(/);assert.match(begin,/clearTimeout\(toastTimeout\)/);
 assert.match(s,/const which=routePickMode;\s*routePickMode=null;\s*closeTransitRouteConfirmation\(\)/);
});
