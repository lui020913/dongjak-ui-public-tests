import test from 'node:test';
import assert from 'node:assert/strict';
import {plannedBusFeatures,plannedMetroRows,serviceDate} from '../src/features/liveTransit/planned-transit.mjs';
import {parseBusRouteSchedule} from '../server/bus-route-path.mjs';
const now=Date.parse('2026-12-01T01:02:30Z'),date=serviceDate(now);
test('published headway and learned travel time produce explicitly synthetic bus slots inside known service windows',()=>{
 const route={routeId:'100100123',coordinates:[[126.95,37.5],[126.955,37.5]],stops:[{seq:1,lng:126.95,lat:37.5,firstTime:'10:00',lastTime:'22:00'},{seq:2,lng:126.955,lat:37.5,firstTime:'10:05',lastTime:'22:05'}],schedule:{serviceDate:date,headwayMinutes:10,firstTime:'10:00',lastTime:'22:00',routeName:'752'}};
 const model={estimate:()=>({seconds:300,samples:10})};const rows=plannedBusFeatures([route],model,now);
 assert.equal(rows.length,1);assert.equal(rows[0].properties.planned,true);assert.match(rows[0].id,/^plan:bus:/);
 assert.ok(Math.abs(rows[0].geometry.coordinates[0]-126.9525)<.00001);
 assert.deepEqual(plannedBusFeatures([{...route,schedule:null}],model,now),[]);
 assert.deepEqual(plannedBusFeatures([route],model,now+86400000),[]);
});
test('metro uses official departure anchor and verified direction without claiming live train number',()=>{
 const lines={'7호선':{up:[{name:'A'},{name:'B'},{name:'C'}],down:[{name:'C'},{name:'B'},{name:'A'}],segmentTimeSeconds:120}};
 const tables=[{line:'7호선',station:'A',direction:'1',serviceDate:date,day:'1',rows:[{directionCode:'1',minute:600,destination:'C',trainNo:'123'}]}];
 const rows=plannedMetroRows(tables,lines,{estimate:()=>({seconds:120,samples:10})},now);
 assert.equal(rows.length,1);assert.equal(rows[0].station,'B');assert.equal(rows[0].planned,true);assert.equal(rows[0].trainNo,'');assert.match(rows[0].id,/^plan:metro:/);
 assert.deepEqual(plannedMetroRows([{...tables[0],rows:[{...tables[0].rows[0],express:true}]}],lines,null,now),[]);
});
test('route schedule parser validates identity and published service hours',()=>{
 const row={busRouteId:'100100123',busRouteNm:'752',term:'8',firstBusTm:'20261201043000',lastBusTm:'20261201230000'};
 const data={msgHeader:{headerCd:0},msgBody:{itemList:[row]}};
 const parsed=parseBusRouteSchedule(data,row.busRouteId,now);
 assert.equal(parsed.serviceDate,'2026-12-01');assert.equal(parsed.headwayMinutes,8);assert.equal(parsed.firstTime,'04:30');assert.equal(parseBusRouteSchedule(data,'other',now),null);
});
