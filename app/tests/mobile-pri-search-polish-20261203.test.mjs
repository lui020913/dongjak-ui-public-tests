import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mobilePriRenderGeometry,PRI_DETAIL_ZOOM} from '../src/pri-road-transitions.mjs';
import {scopedCompositeFeatures} from '../src/pri-scope-data.mjs';
import {busDirectionLabel} from '../src/bus-search-directions.mjs';
import {searchResultSubtitle} from '../src/map-search-refinement.js';
import {routeResultSubtitle} from '../src/route-search-results.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const f=(id,start,end,score)=>({type:'Feature',geometry:{type:'LineString',coordinates:[[126.95+start/88200,37.5],[126.95+end/88200,37.5]]},properties:{segmentId:id,name:'상도로',networkKind:'vehicle_network',boundaryScope:'fully_inside',evaluated:score!==null,score,displayScore:score??0}});
const opts={continuousSix:true};
test('far zoom uses unsplit geometry, only same-way short connectors, preserves unscored properties',()=>{
 const input={type:'FeatureCollection',features:[f('1_0',0,22,20),f('1_1',25,47,null),f('1_2',50,72,90),f('1_3',90,112,50),f('2_0',115,137,90)]};const original=JSON.stringify(input);
 const far=mobilePriRenderGeometry(input,PRI_DETAIL_ZOOM-.1,opts),near=mobilePriRenderGeometry(input,PRI_DETAIL_ZOOM,opts);
 assert.equal(far.features.length,7);assert.deepEqual(far.features.slice(0,5),input.features);assert.ok(far.features.slice(5).every(x=>x.properties.renderConnector&&x.properties.score===null&&!x.properties.evaluated));assert.ok(near.features.length>far.features.length);assert.equal(JSON.stringify(input),original);
 assert.deepEqual(mobilePriRenderGeometry(input,16,{}),mobilePriRenderGeometry(input,18,{}));
});
test('real PRI source keeps long segments at far zoom, unassessed remains grey and source untouched',()=>{
 const geo=JSON.parse(read('public/data/protection-zone/sangdo1_policy_gap_2factor_adminscope_300m_20261122.geojson'));
 const source=scopedCompositeFeatures(geo,new Map());const old=JSON.stringify(source);const far=mobilePriRenderGeometry(source,15,opts);
 assert.equal(source.features.length,1606);assert.ok(far.features.length>source.features.length);assert.ok(far.features.slice(source.features.length).every(x=>x.properties.renderColor==='#B9C3C2'&&x.properties.score===null));assert.deepEqual(far.features.slice(0,source.features.length),source.features);assert.equal(JSON.stringify(source),old);
});
test('representative bus direction uses one official name only without mutating records or changing desktop format',()=>{
 const p={kind:'bus',name:'상도역',direction:'중앙대 방면',directions:['개포동','교대역','중앙대']};const snapshot=JSON.stringify(p);const mobile={representativeOnly:true};
 assert.equal(busDirectionLabel(p,mobile),'중앙대 방면');assert.equal(searchResultSubtitle(p,mobile),'버스정류장 · 중앙대 방면');assert.equal(routeResultSubtitle(p,mobile),'버스정류장 · 중앙대 방면');assert.equal(busDirectionLabel(p),'중앙대, 개포동, 교대역 방면');assert.equal(JSON.stringify(p),snapshot);assert.equal(busDirectionLabel({name:'상도역',directions:['상도역','노들역']},mobile),'노들역 방면');assert.equal(busDirectionLabel({},mobile),'방면 정보 업데이트 예정');
});
test('PRI is disabled even when an empty map search field receives focus, and zoom geometry changes only across threshold',()=>{
 const pri=read('src/pri-map.js'),search=read('src/map-quick-search.js');assert.match(search,/query\.addEventListener\('focus',\(\)=>\{\s*window\.dispatchEvent\(new Event\('dongjak:map-search-focused'\)\)/);assert.match(pri,/const hideForSearch=\(\)=>\{if\(!mobilePri\(\)\)return;pendingRestore=null;if\(mode\)activate\(null\);\}/);assert.match(pri,/win\.addEventListener\('dongjak:map-search-focused',hideForSearch\)/);assert.match(pri,/win\.addEventListener\('dongjak:map-search-opened',hideForSearch\)/);assert.match(pri,/continuousRoads\(\)&&renderDetail!==detailTier\(\)/);assert.match(pri,/continuousRoads\(\)&&renderDetail\?'butt':'round'/);
});
test('mobile palette and legend use same risk thresholds; keyboard focus remains accessible',()=>{
 const pri=read('src/pri-map.js'),css=read('src/pri-map.css'),layer=read('src/mobile-next.css'),onboarding=read('src/v860-onboarding.css');assert.match(pri,/const displayedColors=mobilePri\(\)\?protectionGapColors:activeColors/);assert.match(pri,/ramp\.style\.background=mobilePri\(\)\|\|id==='protectionGap'\?/);assert.match(onboarding,/#dj860-title:focus \{outline:none!important;box-shadow:none!important;/);assert.match(onboarding,/button:focus-visible/);assert.match(layer,/\.djNext-layer-action\{display:grid[^\n]*font-size:15px!important[^\n]*background:var\(--djNext-tool-soft-face\)/);assert.match(layer,/\.djNext-layer-state\{[^\n]*font-size:12px!important/);assert.match(css,/#dj-pri-legend :is\(\.dj-pri-ends,\.dj-pri-map-key\)\{font-size:12px!important/);
});

test('mobile gradient is identical for each factor and connectors match the same continuous palette without inventing scores',()=>{
 const pri=read('src/pri-map.js');assert.match(pri,/mode!=='speed'&&mobilePri\(\)/);assert.match(pri,/smoothPalette:mobilePri\(\)/);assert.match(pri,/renderColor\(mobilePri\(\)\?protectionGapColors:colors\)/);
 const input={type:'FeatureCollection',features:[f('1_0',0,22,25),f('1_1',25,47,25)]};
 const near=mobilePriRenderGeometry(input,18,{continuousSix:true,smoothPalette:true}),far=mobilePriRenderGeometry(input,15,{continuousSix:true,smoothPalette:true});
 for(const result of [near,far]){const join=result.features.find(x=>x.properties.renderConnector);assert.equal(join.properties.renderColor,'#82AB94');assert.equal(join.properties.score,null);assert.equal(join.properties.evaluated,false);}
 assert.deepEqual(far.features.slice(0,2),input.features);
});
test('mobile bus cards enlarge all four information levels and allow long directions across both columns',()=>{
 const css=read('src/mobile-ui/current.css').split('Mobile bus arrival readability:').at(-1);assert.match(css,/data-dj-platform="ios-pwa"/);assert.match(css,/data-kind="bus"/);assert.match(css,/transport-arrival-main>strong\{[^}]*font-size:16px!important/);assert.match(css,/transport-arrival-main>small\{[^}]*grid-column:1\/-1!important[^}]*font-size:13px!important/);assert.match(css,/dj875-arrival-eta\{font-size:16px!important/);assert.match(css,/dj875-stop-count\{font-size:13px!important/);assert.match(css,/min-height:78px!important/);
});
