import test from 'node:test';import assert from 'node:assert/strict';import {createBusRoadIndex,matchBusDisplayRoad,busLaneDisplayPoint} from '../src/bus-roadside-placement.mjs';
const road=(cls,coords,properties={})=>({properties:{class:cls,...properties},geometry:{type:'LineString',coordinates:coords}});
test('bus markers move to the same roadside without mutating official stops or merging opposite sides',()=>{const idx=createBusRoadIndex([road('primary',[[126.94,37.5],[126.96,37.5]])]);const a={lng:126.95,lat:37.5002},b={lng:126.95,lat:37.4998};const p=idx.place(a),q=idx.place(b);assert.ok(p[1]>37.5&&p[1]<37.50007);assert.ok(q[1]<37.5&&q[1]>37.49993);assert.deepEqual(a,{lng:126.95,lat:37.5002});assert.deepEqual(b,{lng:126.95,lat:37.4998});});
test('only eligible nearby road geometry matches; median remains near centre',()=>{const idx=createBusRoadIndex([road('primary',[[126.94,37.5],[126.96,37.5]]),road('rail',[[126.94,37.501],[126.96,37.501]]),road('primary',[[126.94,37.502],[126.96,37.502]],{brunnel:'tunnel'})]);assert.equal(idx.size,1);assert.deepEqual(idx.place({lng:126.95,lat:37.501}),[126.95,37.501]);assert.ok(idx.place({lng:126.95,lat:37.5002,median:true})[1]<37.50002);});

 test('reviewed Sangdo stops prefer Yangnyeong-ro carriageway over nearer service or side roads',()=>{const idx=createBusRoadIndex([road('primary',[[126.949,37.503],[126.949,37.505]],{name:'양녕로'}),road('residential',[[126.9495,37.503],[126.9495,37.505]]),road('secondary',[[126.9496,37.503],[126.9496,37.505]],{name:'다른도로'})]);for(const arsId of ['20890','20158','20159']){const stop={arsId,lng:126.9495,lat:37.504};const p=idx.place(stop);assert.ok(p[0]>126.949&&p[0]<126.9491);assert.deepEqual(stop,{arsId,lng:126.9495,lat:37.504});}assert.ok(idx.place({arsId:'other',lng:126.9495,lat:37.504})[0]>126.9494);});

test('right-hand bus display offset is directional and never double shifts one-way roads',()=>{
 const p=[126.95,37.5],coords=[[126.94,37.5],[126.96,37.5]];
 const index=createBusRoadIndex([road('primary',coords)]);
 assert.ok(busLaneDisplayPoint(p,90,true,index)[1]<p[1]);
 assert.ok(busLaneDisplayPoint(p,270,true,index)[1]>p[1]);
 assert.deepEqual(busLaneDisplayPoint(p,90,false,index),p);
 assert.deepEqual(busLaneDisplayPoint(p,90,true,createBusRoadIndex([road('primary',coords,{oneway:'yes'})])),p);
 const off=[p[0],p[1]+.00005];assert.deepEqual(busLaneDisplayPoint(off,90,true,index),busLaneDisplayPoint(p,90,true,index));
 assert.deepEqual(busLaneDisplayPoint(off,90,true,index,true),off);
 const far=[p[0],p[1]+.0002];assert.deepEqual(busLaneDisplayPoint(far,90,true,index),far);
 assert.deepEqual(busLaneDisplayPoint(off,0,true,index),off);
 const oneWay=createBusRoadIndex([road('primary',coords,{oneway:'yes'})]);
 assert.deepEqual(busLaneDisplayPoint(off,90,true,oneWay),p);
 assert.deepEqual(busLaneDisplayPoint(off,270,true,oneWay),off);
});


test('live bus GPS is snapped to a nearby road even when its official route match already exists',()=>{
 const index=createBusRoadIndex([road('primary',[[126.94,37.5],[126.96,37.5]])]);
 const gps=[126.95,37.50008];
 const matched=matchBusDisplayRoad(index,gps,null);
 assert.ok(matched);assert.ok(Math.abs(matched.point[1]-37.5)<1e-7);
 const adjacent=[126.95,37.5002];
 assert.equal(matchBusDisplayRoad(index,adjacent,null),null);
});
