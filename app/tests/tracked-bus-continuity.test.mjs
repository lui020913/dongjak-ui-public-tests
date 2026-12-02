import test from 'node:test';
import assert from 'node:assert/strict';
import {liveBusWithinScope,prioritizeTrackedRoute,retainTrackedBusRows,retainTrackedMetroRows,busPassengerDetails,busEtaMinutes,metroEtaMinutes,vehicleNumberSuffix,nextStopWithEta} from '../src/tracked-bus-continuity.mjs';
import {makeBusMotion,sampleBusMotion} from '../src/live-bus-motion.js';
import {haversineMeters} from '../src/features/liveTransit/geometry.js';
test('only buses gain a 350m border buffer; exact tracked bus stays eligible outside',()=>{
 const inside=()=>false,near=(x,y,m)=>m===350&&x===126.95;
 assert.equal(liveBusWithinScope([126.95,37.5],{mode:'bus'},inside,near),true);
 assert.equal(liveBusWithinScope([126.95,37.5],{mode:'metro'},inside,near),false);
 assert.equal(liveBusWithinScope([126.9,37.5],{mode:'bus',id:'bus:150'},inside,near,'bus:150'),true);
 assert.equal(liveBusWithinScope([126.9,37.5],{mode:'bus',id:'bus:150',planned:true},inside,near,'bus:150'),false);
});
test('tracked route is pinned within eight-route API budget',()=>{
 const prior=Array.from({length:8},(_,i)=>String(100000+i));
 assert.deepEqual(prioritizeTrackedRoute([],'200150',prior),['200150',...prior.slice(0,7)]);
 assert.deepEqual(prioritizeTrackedRoute(prior,null),prior);
});
test('missing selected bus keeps original timestamp, expires and recovers with exact id',()=>{
 const now=Date.parse('2026-12-01T12:00:00Z'),row={id:'bus:150',routeId:'200150',observedAt:new Date(now-20000).toISOString()};
 const retained=retainTrackedBusRows([], [row],row.id,row.routeId,now);
 assert.deepEqual(retained,[{...row,trackingMissing:true}]);
 assert.deepEqual(retainTrackedBusRows([],retained,row.id,row.routeId,now+150000),[]);
 assert.deepEqual(retainTrackedBusRows([row],retained,row.id,row.routeId,now),[row]);
 assert.deepEqual(retainTrackedBusRows([], [row],row.id,'200151',now),[]);
});
test('new GPS fix corrects accumulated smoothing lag continuously at no more than 15 m/s',()=>{
 const old=makeBusMotion(null,[126.95,37.5],null,{},1000);
 const next=makeBusMotion(old,[126.951,37.5],null,{},21000,25000);
 assert.ok(next.duration>1800);
 assert.ok(next.duration<10000);
 const start=sampleBusMotion(next,21000).coordinates;
 const early=sampleBusMotion(next,22800).coordinates;
 assert.deepEqual(start,[126.95,37.5]);
 assert.ok(early[0]>start[0]&&early[0]<126.951);
 assert.ok(haversineMeters(start,early)/1.8<=15.01);
 assert.deepEqual(sampleBusMotion(next,next.started+next.duration+1).coordinates,[126.951,37.5]);
});

test('bus passenger details resolve exact official sequence, reject conflicting stop ID',()=>{
 const route={stops:[{seq:1,name:'대방역',stationId:'1'},{seq:2,name:'공군호텔',stationId:'2'},{seq:3,name:'다음 정류장',stationId:'3'}]};
 assert.deepEqual(busPassengerDetails({sectionOrder:1,nextStopId:'2'},route),{nextStation:'공군호텔',destination:'',directionName:'다음 정류장'});
 assert.equal(busPassengerDetails({sectionOrder:1,nextStopId:'3'},route).nextStation,'');
});
test('selected train continuity uses exact identity and original observation time',()=>{
 const now=Date.parse('2026-12-01T12:00:00Z'),row={id:'metro:7:7374:0',line:'7호선',observedAt:new Date(now-30000).toISOString()};
 assert.deepEqual(retainTrackedMetroRows([], [row],row.id,row.line,now),[{...row,trackingMissing:true}]);
 assert.deepEqual(retainTrackedMetroRows([], [row],row.id,row.line,now+180000),[]);
});

test('short registration number and approximate ETA labels',()=>{
 assert.equal(vehicleNumberSuffix('서울70사1234'),'1234');
 assert.equal(vehicleNumberSuffix('서울70사0012'),'0012');
 assert.equal(nextStopWithEta('공군호텔',2),'공군호텔 (약 2분)');
 assert.equal(nextStopWithEta('공군호텔',null),'공군호텔');
});
test('bus ETA prefers fresh provider data then learned remaining section then speed fallback',()=>{
 const now=Date.parse('2026-12-01T12:00:00Z'),row={nextStation:'공군호텔',observedAt:new Date(now-20000).toISOString(),nextStopEtaSeconds:100};
 assert.equal(busEtaMinutes(row,null,null,null,[],now),2);
 const motion={match:{confirmedSection:true,sectionStart:0,sectionEnd:600,sign:1,meters:300,segmentKey:'test'}};
 const learning={estimate:()=>({seconds:240})};
 assert.equal(busEtaMinutes({...row,nextStopEtaSeconds:null},null,motion,{meters:300},[],now,learning),2);
 assert.equal(busEtaMinutes({...row,nextStopEtaSeconds:null},null,motion,{meters:300},[],now),1);
 assert.equal(busEtaMinutes({...row,nextStopEtaSeconds:null},null,null,null,[],now),2);
 assert.equal(busEtaMinutes({...row,trackingMissing:true},null,null,null,[],now),null);
});
test('metro ETA uses remaining learned duration, dwell and station entry',()=>{
 const now=100000;
 assert.equal(metroEtaMinutes({status:'2',time:180,eventTime:now-70000,now}),2);
 assert.equal(metroEtaMinutes({status:'1',time:100,nextTime:150,eventTime:now-10000,now}),3);
 assert.equal(metroEtaMinutes({status:'0',time:115,eventTime:now-2000,now}),1);
});

test('missing stop identifiers use only unambiguous oriented route progress',()=>{
 const stops=[{seq:1,name:'A',projection:{meters:0}},{seq:2,name:'B',projection:{meters:100}},{seq:3,name:'C',projection:{meters:220}}];
 const route={stops};
 const motion={match:{headingKnown:true,sign:1,meters:40,data:{stops}}};
 assert.equal(busPassengerDetails({},route,motion).nextStation,'B');
 assert.equal(busPassengerDetails({},route,motion,{meters:120}).nextStation,'C');
 assert.equal(busPassengerDetails({nextStopId:'unknown'},route,motion).nextStation,'');
 assert.equal(busPassengerDetails({},route,{match:{...motion.match,headingKnown:false}}).nextStation,'');
});
