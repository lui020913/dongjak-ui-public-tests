import {etaMinuteBucket} from '../../tracked-bus-continuity.mjs';
import {seoulServiceClock} from '../../metro-planned-arrivals.js';
import {verifiedKorailLine1Timetable} from '../../metro-korail-line1.js';
import {loadTimetable,saveTimetable} from '../../transport-timetable-cache.js';
import {busSegmentKey,metroSegmentKey} from '../../transit-segment-learning.mjs';
import {projectOnLine,linePointAtMeters} from './geometry.js';
import {DEFAULT_BUS_SPEED_KMH} from '../../live-bus-motion.js';
import {busArtColor,busArtCategory} from '../../live-bus-art.js';
export const PLAN_NOTICE='시간표·학습 기반 예상 운행 · 실제 차량 위치 아님';
export const serviceDate=now=>new Date(now+5*3600000).toISOString().slice(0,10);
function secondsAt(time){
 const m=/^(\d{1,2}):([0-5]\d)$/.exec(String(time||''));
 if(!m||Number(m[1])>27)return null;
 const h=Number(m[1]);return (h<4?h+24:h)*3600+Number(m[2])*60;
}
const normalized=s=>String(s||'').replace(/\s|\([^)]*\)/g,'').replace(/역$|행$/g,'');
const compiled=new WeakMap();
function sections(route){
 if(compiled.has(route))return compiled.get(route);
 const out=[],stops=route.stops||[],coords=route.coordinates;
 if(Array.isArray(coords)&&coords.length>1)for(let i=1;i<stops.length;i++){
  const a=stops[i-1],b=stops[i];if(Number(b.seq)!==Number(a.seq)+1)continue;
  const pa=projectOnLine(coords,[a.lng,a.lat]),pb=projectOnLine(coords,[b.lng,b.lat]);
  if(!pa||!pb||pa.errorMeters>35||pb.errorMeters>35||pb.meters-pa.meters<10||pb.meters-pa.meters>3000)continue;
  const first=secondsAt(a.firstTime)??(i===1?secondsAt(route.schedule?.firstTime):null),last=secondsAt(a.lastTime)??(i===1?secondsAt(route.schedule?.lastTime):null),next=secondsAt(b.firstTime);
  if(first===null||last===null||last<first)continue;
  out.push({a,b,from:pa.meters,to:pb.meters,first,last,scheduledSeconds:next===null?null:next-first});
 }
 compiled.set(route,out);return out;
}
// Only published service windows and headways with learned or published segment durations.
// Synthetic slot IDs never represent a particular live vehicle.
export function plannedBusFeatures(routes,learning,now=Date.now(),{startupAverage=false}={}){
 const clock=seoulServiceClock(new Date(now)),second=clock.minute*60+clock.second,date=serviceDate(now),slots=new Map();
 for(const route of routes.slice(0,8)){
  const schedule=route.schedule,headway=Number(schedule?.headwayMinutes)*60;
  if(schedule?.serviceDate!==date||!Number.isFinite(headway)||headway<60||headway>7200)continue;
  for(const segment of sections(route)){
   const {a,b,from,to,first,last,scheduledSeconds}=segment,learned=learning?.estimate(busSegmentKey(route.routeId,a.seq,b.seq)),duration=startupAverage?Math.max(8,(to-from)/(DEFAULT_BUS_SPEED_KMH/3.6)):learned?.seconds??scheduledSeconds;
   if(!Number.isFinite(duration)||duration<8||duration>900||(to-from)/duration>22||second<first)continue;
   const latest=Math.floor((second-first)/headway);
   for(let n=latest;n>=Math.max(0,latest-3);n--){
    const departure=first+n*headway,elapsed=second-departure;if(departure>last||elapsed<0||elapsed>=duration)continue;
    const id='plan:bus:'+route.routeId+':'+date+':'+n;if(slots.get(id)?.departure>=departure)continue;
    const meters=from+(to-from)*elapsed/duration,point=linePointAtMeters(route.coordinates,meters),ahead=linePointAtMeters(route.coordinates,Math.min(to,meters+5)),behind=linePointAtMeters(route.coordinates,Math.max(from,meters-5));
    if(!point||!ahead||!behind)continue;
    const heading=(Math.atan2((ahead[0]-behind[0])*Math.cos(point[1]*Math.PI/180),ahead[1]-behind[1])*180/Math.PI+360)%360;
    const routeName=schedule.routeName||route.routeId,routeType=schedule.routeType||'';
    slots.set(id,{departure,feature:{type:'Feature',id,geometry:{type:'Point',coordinates:point},properties:{id,mode:'bus',routeId:route.routeId,name:routeName,routeType,heading,headingKnown:true,color:busArtColor(busArtCategory(routeName,routeType)),planned:true,accuracy:'estimated',accuracyText:PLAN_NOTICE,nextStation:b.name||'',etaMinutes:etaMinuteBucket(duration-elapsed),planSource:startupAverage?'서울 시내버스 표정속도·공식 배차간격':learned?'학습 소요시간·공식 배차간격':'공식 첫차 간격·배차간격'}}});
   }
  }
 }
 return [...slots.values()].slice(0,64).map(x=>x.feature);
}
export function plannedMetroRows(tables,lines,learning,now=Date.now()){
 const clock=seoulServiceClock(new Date(now)),second=clock.minute*60+clock.second,date=serviceDate(now),out=[];
 for(const table of tables){
  if(table.day!==clock.day||table.serviceDate!==date)continue;
  const conf=lines[table.line],direction=table.direction==='1'?'up':'down',stations=conf?.[direction]||[];
  const origin=stations.findIndex(x=>normalized(x.name)===normalized(table.station));
  if(origin<0||origin===stations.length-1)continue;
  for(const row of table.rows){
   if(String(row.directionCode)!==table.direction||row.line&&row.line!==table.line||row.express===true)continue;
   let minute=Number(row.minute);if(!Number.isFinite(minute)||minute<0||minute>=1680)continue;if(minute<240)minute+=1440;
   let elapsed=second-minute*60;if(elapsed<0||elapsed>1800)continue;
   let start=minute*60;
   const dest=stations.findIndex(x=>normalized(x.name)===normalized(row.destination));if(dest>=0&&dest<=origin)continue;
   for(let i=origin;i<stations.length-1&&(dest<0||i<dest);i++){
    const a=stations[i].name,b=stations[i+1].name,learned=learning?.estimate(metroSegmentKey(table.line,direction,a,b)),duration=learned?.seconds??conf.segmentTimeSeconds;
    if(!Number.isFinite(duration)||duration<15||duration>600)break;
    if(elapsed<duration){
     const eventAt=new Date(now-(second-start)*1000).toISOString(),id='plan:metro:'+table.line+':'+direction+':'+date+':'+minute+':'+String(row.trainNo||row.destination||'');
     out.push({id,line:table.line,trainNo:'',station:a,destination:row.destination,direction:direction==='up'?'0':'1',status:'2',positionSource:'planned',planned:true,observedAt:new Date(now).toISOString(),eventAt,planSource:learned?'공식 출발시각·학습 역간 소요시간':'공식 출발시각·기본 역간 소요시간'});break;
    }
    elapsed-=duration;start+=duration;
   }
  }
 }
 return out.slice(0,64);
}
export function createPlannedMetroLoader({fetcher=globalThis.fetch,now=Date.now}={}){
 let current=[],loadedDate='',pending=null,attemptAt=0;
 async function load(lines){
  const t=now(),date=serviceDate(t),clock=seoulServiceClock(new Date(t));
  if(loadedDate===date&&t-attemptAt<15*60_000)return current;if(pending)return pending;attemptAt=t;
  pending=(async()=>{
   let korail=null;const tasks=[];
   for(const [line,conf] of Object.entries(lines||{}))for(const direction of ['1','2']){
    const seq=conf[direction==='1'?'up':'down']||[];if(seq.length<2)continue;
    tasks.push({line,direction,station:line==='1호선'?'노량진':seq[0].name});
   }
   const results=[];
   for(let i=0;i<tasks.length;i+=2)await Promise.all(tasks.slice(i,i+2).map(async task=>{
    try{
     const place={kind:'subway',name:task.station,selectedLine:task.line};
     let body=loadTimetable(place,clock.day);
     if(!body&&task.line==='1호선'){
      if(!korail)korail=Promise.resolve(fetcher('/data/transport/korail-line1-stations.json')).then(r=>r.ok?r.json():null).catch(()=>null);
      body=verifiedKorailLine1Timetable(await korail,task.station,clock.day);
     }
     if(!body){
      const query=new URLSearchParams({kind:'subway',station:task.station,line:task.line,day:clock.day});
      const res=await fetcher('/api/transport/service-hours?'+query,{signal:AbortSignal.timeout(15000)});
      if(!res.ok)return;body=await res.json();if(body.status==='ok')saveTimetable(place,clock.day,body);
     }
     if(body?.status==='ok'&&Array.isArray(body.timetable))results.push({...task,day:clock.day,serviceDate:date,rows:body.timetable.filter(r=>String(r.directionCode)===task.direction).slice(0,500)});
    }catch{}
   }));
   current=results;loadedDate=date;return current;
  })().finally(()=>{pending=null;});return pending;
 }
 return {load,get:()=>current};
}
