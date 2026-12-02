import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {repairRailDisplayContinuity,simplifyRailDisplay,roundRailDisplay} from '../src/rail-display-continuity.mjs';import {mappedLocalRailPaths,preferMappedLocalRail,displayRailCollection} from '../src/mapped-local-rail.mjs';import {fixedRailCollection} from '../src/fixed-rail-lines.js';
const asset=JSON.parse(readFileSync(new URL('../public/data/transport/seoul-rail-network-single-fa75e12.geojson',import.meta.url),'utf8'));
const gap=f=>f.properties.displayGap;
const nine=f=>f.properties.line==='9호선';
test('actual line 9 asset gap is connected visually and other local short gaps are inspected',()=>{
 const input={...asset,features:asset.features.map(f=>({...f,properties:{...f.properties,opacity:.97}}))};
 const repaired=repairRailDisplayContinuity(input),bridges=repaired.features.filter(gap);
 const target=bridges.filter(nine).find(f=>f.geometry.coordinates.some(p=>p[0]===126.93838&&p[1]===37.51341));
 assert.ok(target);assert.ok(target.geometry.coordinates.some(p=>p[0]===126.937835&&p[1]===37.51338));assert.equal(target.properties.schematic,true);
 assert.ok(bridges.some(f=>f.properties.line==='1호선'));assert.ok(bridges.some(f=>f.properties.line==='2호선'));
 assert.equal(input.features.some(gap),false);
 assert.equal(repairRailDisplayContinuity(repaired),repaired);
});
test('actual merged line 9 display is repaired without changing the raw routing collection',()=>{
 const result=preferMappedLocalRail(fixedRailCollection(),mappedLocalRailPaths(asset));
 const raw=result.collection,before=JSON.stringify(raw),display=displayRailCollection(raw,x=>x);
 assert.equal(JSON.stringify(raw),before);
 if(result.lines.includes('9'))assert.ok(display.features.some(f=>nine(f)&&gap(f)));
 else assert.ok(raw.features.filter(nine).every(f=>f.properties.schematic));
});
test('never join different lines, parallel tracks, or gaps longer than 60m',()=>{
 const f=(line,c)=>({type:'Feature',properties:{line,opacity:.97},geometry:{type:'LineString',coordinates:c}});
 const a=f('9호선',[[126.94,37.51],[126.941,37.51]]);
 for(const b of [f('7호선',[[126.9413,37.51],[126.942,37.51]]),f('9호선',[[126.941,37.5103],[126.94,37.5103]]),f('9호선',[[126.942,37.51],[126.943,37.51]])]){const c={features:[a,b]};assert.equal(repairRailDisplayContinuity(c),c);}
});

test('display-only rail simplification removes tiny zigzags and preserves stations, bends and endpoints',()=>{
 const c=[[126.94,37.51],[126.9401,37.510025],[126.9402,37.51],[126.9405,37.51],[126.9406,37.5102],[126.9407,37.5104]];
 const f={type:'Feature',properties:{line:'9호선',schematic:false,opacity:.97},geometry:{type:'LineString',coordinates:c}};
 const raw={type:'FeatureCollection',features:[f]},before=JSON.stringify(raw);
 const station={properties:{line:'9'},geometry:{type:'Point',coordinates:c[3]}};
 const out=simplifyRailDisplay(raw,[station]);
 assert.equal(JSON.stringify(raw),before);
 assert.deepEqual(out.features[0].geometry.coordinates[0],c[0]);
 assert.deepEqual(out.features[0].geometry.coordinates.at(-1),c.at(-1));
 const simple=simplifyRailDisplay(raw).features[0].geometry.coordinates;
 assert.ok(simple.length<c.length);assert.ok(simple.includes(c[3]));
 assert.ok(out.features[0].geometry.coordinates.includes(c[3]));
 assert.deepEqual(out.features[0].properties,f.properties);
});

test('rounded presentation joins same-style adjacent pieces, retains station vertices and rounds unpinned corners',()=>{
 const a=[126.94,37.51],b=[126.941,37.51],c=[126.941,37.511],d=[126.942,37.511];
 const f=coordinates=>({type:'Feature',properties:{line:'9호선',schematic:false,opacity:.97},geometry:{type:'LineString',coordinates}});
 const raw={type:'FeatureCollection',features:[f([a,b]),f([b,c]),f([c,d])]},before=JSON.stringify(raw);
 const station={properties:{line:'9'},geometry:{type:'Point',coordinates:c}};
 const display=roundRailDisplay(raw,[station]);assert.equal(JSON.stringify(raw),before);
 assert.equal(display.features.length,1);const points=display.features[0].geometry.coordinates;
 assert.deepEqual(points[0],a);assert.deepEqual(points.at(-1),d);assert.ok(points.some(p=>p[0]===c[0]&&p[1]===c[1]));
 assert.ok(!points.some(p=>p[0]===b[0]&&p[1]===b[1]));assert.ok(points.length>4);
});
test('real mapped rail display is materially changed while raw rail remains identical',()=>{
 const raw=preferMappedLocalRail(fixedRailCollection(),mappedLocalRailPaths(asset)).collection,before=JSON.stringify(raw);
 const shown=displayRailCollection(raw,x=>x);
 for(const line of ['9호선','신림선']){
  const coordinates=c=>c.features.filter(f=>f.properties.line===line&&!f.properties.displayGap).map(f=>f.geometry.coordinates);
  assert.notDeepEqual(coordinates(shown),coordinates(raw),line);
 }
 assert.equal(JSON.stringify(raw),before);
});

test('Saetgang–Daebang is a straight station-anchored display segment in both initial and mapped datasets',()=>{
 for(const raw of [fixedRailCollection(),preferMappedLocalRail(fixedRailCollection(),mappedLocalRailPaths(asset)).collection]){
  const before=JSON.stringify(raw),display=displayRailCollection(raw,x=>x);
  const features=display.features.filter(f=>f.properties.line==='신림선'&&!f.properties.displayGap);
  assert.equal(features.length,1);
  const coords=features[0].geometry.coordinates;
  const a=[126.928422,37.517274],b=[126.926382,37.513342];
  const forward=JSON.stringify(coords[0])===JSON.stringify(a),path=forward?coords:coords.slice().reverse();
  assert.deepEqual(path[0],a);
  assert.deepEqual(path[1],b);
  assert.ok(path.length>5);
  assert.equal(JSON.stringify(raw),before);
 }
});
