import test from 'node:test';
import assert from 'node:assert/strict';
import {createBusRoadIndex} from '../src/bus-roadside-placement.mjs';
import {indexBusCells,busesInViewport} from '../src/live-bus-stream.js';
import {makeBusMotion,addBusPrediction,sampleBusMotion,busMotionActive} from '../src/live-bus-motion.js';
const A=[126.95,37.5],B=[126.954,37.5],C=[126.954,37.504];
const route={coordinates:[A,B,C],stops:[{seq:1,stationId:'a',lng:A[0],lat:A[1]},{seq:2,stationId:'b',lng:B[0],lat:B[1]},{seq:3,stationId:'c',lng:C[0],lat:C[1]}]};
test('visible road centerline matching prefers heading-compatible roads, rejects remote points',()=>{
 const features=[{properties:{class:'primary'},geometry:{type:'LineString',coordinates:[A,B]}},{properties:{class:'service'},geometry:{type:'LineString',coordinates:[[126.951,37.499],[126.951,37.501]]}}];
 const index=createBusRoadIndex(features);
 const m=index.matchVehicle([126.951,37.5001],90);
 assert.equal(m.point[1],37.5);assert.equal(Math.round(m.heading),90);
 assert.equal(index.matchVehicle([126.96,37.51],90),null);
});
test('viewport stream includes nearby cells and only explicitly selected remote vehicle',()=>{
 const rows=[{id:'near',longitude:126.95,latitude:37.5},{id:'far',longitude:127.04,latitude:37.55},{id:'other',longitude:127.05,latitude:37.55}];
 const bounds={getWest:()=>126.949,getEast:()=>126.951,getSouth:()=>37.499,getNorth:()=>37.501};
 assert.deepEqual(busesInViewport(indexBusCells(rows),bounds,'far').map(b=>b.id).sort(),['far','near']);
});
test('prediction advances on route only with credible speed and stops after bounded time and distance',()=>{
 const old={...makeBusMotion(null,[126.9505,37.5],route,{sectionOrder:1,nextStopId:'b'},1000),observedAt:1000};
 const m=addBusPrediction(makeBusMotion(old,[126.9515,37.5],route,{sectionOrder:1,nextStopId:'b'},21000,1000),old,21000,1000);
 assert.ok(m.prediction);const first=sampleBusMotion(m,22000),later=sampleBusMotion(m,32000),last=sampleBusMotion(m,100000);
 assert.ok(later.coordinates[0]>first.coordinates[0]);assert.equal(later.coordinates[1],37.5);assert.equal(later.estimated,true);assert.ok(last.coordinates[0]<=B[0]);assert.equal(busMotionActive(m,100000),false);
 assert.equal(addBusPrediction(m,old,21000,21000).prediction,m.prediction);
});
