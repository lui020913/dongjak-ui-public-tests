import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeRouteIndex} from '../src/navigation-geometry.js';
import {remainingPriRoute,priUnknownHatchImage} from '../src/navigation-pri-display.mjs';

const a=[126.95,37.5],b=[126.951,37.5],c=[126.952,37.5];
const feature=(tone,color,coordinates)=>({type:'Feature',properties:{tone,color},geometry:{type:'LineString',coordinates}});
const measured={type:'FeatureCollection',features:[feature('high','#ef903c',[a,b]),feature('unknown','#8c969c',[b,c])]};
const index=makeRouteIndex([a,b,c]);

test('GPS progress clips PRI by traversal distance, preserving upcoming colors',()=>{
  assert.equal(remainingPriRoute(measured,[a,b,c],0,index.total),measured);
  const halfway=remainingPriRoute(measured,[a,b,c],index.total/4,index.total);
  assert.equal(halfway.features.length,2);
  assert.equal(halfway.features[0].properties.color,'#ef903c');
  assert.ok(Math.abs(halfway.features[0].geometry.coordinates[0][0]-126.9505)<1e-8);
  const later=remainingPriRoute(measured,[b,c],index.total*.75,index.total);
  assert.deepEqual(later.features.map(f=>f.properties.tone),['unknown']);
  assert.ok(Math.abs(later.features[0].geometry.coordinates[0][0]-126.9515)<1e-8);
  assert.equal(remainingPriRoute(measured,[],index.total,index.total).features.length,0);
});
test('unassessed reroute uses only its new remaining geometry',()=>{
  assert.deepEqual(remainingPriRoute(null,[b,c],20,index.total).features[0].geometry.coordinates,[b,c]);
  assert.equal(remainingPriRoute(null,[b,c],20,index.total).features[0].properties.tone,'unknown');
});
test('hatch sprite has opaque alternating diagonal pixels',()=>{
  const {width,height,data}=priUnknownHatchImage();
  assert.equal(data.length,width*height*4);
  const pixel=(x,y)=>Array.from(data.slice((y*width+x)*4,(y*width+x)*4+4));
  assert.deepEqual(pixel(1,1),pixel(0,2));
  assert.notDeepEqual(pixel(0,0),pixel(8,0));
  assert.equal(pixel(8,0)[3],255);
});
test('map keeps a single PRI source active during GPS and updates it on progress',()=>{
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
  assert.match(main,/'line-pattern':'walking-route-pri-hatch'/);
  assert.match(main,/remainingPriRoute\(measured,remaining,navProgress,navIndex.total\)/);
  assert.match(main,/function paintRouteProgress[\s\S]*?syncPriRouteData\(parts.remaining\)/);
  assert.match(main,/!transitPreview&&app.dataset.djWalkArrived!=='1'/);
});
