import test from 'node:test';
import assert from 'node:assert/strict';
import {createBusRoadIndex} from '../src/bus-roadside-placement.mjs';
import {alignBusRouteToRoads} from '../src/bus-route-road-alignment.mjs';
const road=(coordinates,p={})=>({properties:{class:'primary',...p},geometry:{type:'LineString',coordinates}});
const A=[126.95,37.5],B=[126.951,37.5],C=[126.951,37.501];
test('a noisy junction is aligned through connected roads rather than drawing a diagonal shortcut',()=>{
 const idx=createBusRoadIndex([road([A,B,C])]);
 const official=[[126.9501,37.50005],[126.95035,37.49993],[126.95065,37.50009],[126.95088,37.50003],[126.95112,37.5002],[126.95094,37.50045],[126.951,37.5008]];
 const saved=JSON.stringify(official),result=alignBusRouteToRoads(official,idx);
 assert.ok(result.matched>=3);
 assert.equal(JSON.stringify(official),saved);
 assert.ok(result.coordinates.some(p=>Math.abs(p[0]-B[0])<1e-7&&Math.abs(p[1]-B[1])<1e-7));
 for(const p of result.coordinates)assert.ok(Math.abs(p[0]-B[0])<1e-7||Math.abs(p[1]-A[1])<1e-7);
});
test('no map tiles means the original official geometry is retained',()=>{
 const original=[A,B,C];assert.equal(alignBusRouteToRoads(original,createBusRoadIndex([])).coordinates,original);
});
test('do not invent links between grade-separated or disconnected roads',()=>{
 // Both anchors are outside the other road's 38m search radius.
 const original=[[126.9501,37.50002],[126.951,37.5008]];
 const idx=createBusRoadIndex([road([A,B]),road([B,C],{brunnel:'bridge'})]);
 const result=alignBusRouteToRoads(original,idx);
 assert.equal(result.matched,0);
 assert.equal(result.coordinates,original,'disconnected road levels must retain the original unverified segment');
});
test('nearby parallel road does not replace a connected route with an invented crossover',()=>{
 const idx=createBusRoadIndex([road([A,B]),road([[126.95,37.50015],[126.951,37.50015]])]);
 const result=alignBusRouteToRoads([[126.9501,37.50001],[126.9504,37.50008],[126.9507,37.50003],[126.9509,37.50001]],idx);
 assert.ok(result.matched>0);assert.ok(result.coordinates.every(p=>Math.abs(p[1]-37.5)<1e-7));
});

test('single nearest road fast path preserves exact stable sorted candidate, including ties and one-way restrictions',()=>{
 const index=createBusRoadIndex([road([A,B,C]),road([[126.95,37.5002],[126.951,37.5002]],{oneway:1}),road([[126.95,37.4998],[126.951,37.4998]],{class:'service'})]);
 for(let i=0;i<15;i++)for(const direction of [null,0,90,180,270])for(const distance of [24,38,65]){const p=[126.95+i*.00008,37.50005];assert.deepEqual(index.matchVehicle(p,direction,distance),index.routeCandidates(p,direction,distance,4)[0]??null);}
});
