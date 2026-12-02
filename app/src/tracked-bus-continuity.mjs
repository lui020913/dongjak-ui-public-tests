import {haversineMeters} from './features/liveTransit/geometry.js';
// Preserve only one explicitly selected real vehicle; never invent an identity or timestamp.
export const LIVE_BUS_BORDER_METERS=350;
export const TRACKED_BUS_MAX_AGE_MS=150000;
const validRoute=id=>/^\d{5,15}$/.test(String(id||''));
export function liveBusWithinScope([lng,lat],prop,inside,near,selectedId){
 if(!Number.isFinite(lng)||!Number.isFinite(lat))return false;
 if(inside(lng,lat)===true)return true;
 if(!prop?.planned&&selectedId&&prop?.id===selectedId)return true;
 if(prop?.mode!=='bus')return false;
 return near?.(lng,lat,LIVE_BUS_BORDER_METERS)===true;
}
export function prioritizeTrackedRoute(context=[],tracked,prior=[]){
 if(!validRoute(tracked))return context;
 return [...new Set([String(tracked),...(context.length?context:prior)].filter(validRoute).map(String))].slice(0,8);
}
export function retainTrackedBusRows(rows=[],prior=[],id,routeId,now=Date.now()){
 if(!id||!validRoute(routeId)||rows.some(r=>String(r.id)===String(id)))return rows;
 const row=prior.find(r=>String(r.id)===String(id)&&String(r.routeId)===String(routeId)&&!r.planned);
 const at=Date.parse(row?.observedAt||row?.receivedAt||'');
 if(!row||!Number.isFinite(at)||at>now+10000||now-at>TRACKED_BUS_MAX_AGE_MS)return rows;
 return [...rows,{...row,trackingMissing:true}];
}

// Preserve one selected train only while its genuine observation remains fresh.
export function retainTrackedMetroRows(rows=[],prior=[],id,line,now=Date.now()){
 if(!id||!line||rows.some(r=>String(r.id)===String(id)))return rows;
 const row=prior.find(r=>String(r.id)===String(id)&&r.line===line&&!r.planned);
 const at=Date.parse(row?.observedAt||'');
 if(!row||!Number.isFinite(at)||at>now+10000||now-at>180000)return rows;
 return [...rows,{...row,trackingMissing:true}];
}
// Use official stop identities and sequence; no nearest-stop guess or invented terminal.
function resolveBusNextStop(row,route){
 const stops=route?.stops||[],seq=Number(row.sectionOrder),nextId=String(row.nextStopId||'');
 const matches=nextId?stops.filter(s=>[s.id,s.stationId,s.stopId,s.arsId].some(v=>String(v??'')===nextId)):[];
 let next=Number.isInteger(seq)&&seq>0?stops.find(s=>Number(s.seq)===seq+1):null;
 if(next&&matches.length&&!matches.includes(next))next=null;
 else if(!next&&!(Number.isInteger(seq)&&seq>0)&&matches.length===1)next=matches[0];
 return next;
}
// Geometry fallback only when an oriented route match exists and no official
// section identity conflicts. Never select a stop solely by straight-line proximity.
function nextFromMotion(row,motion,sampled){
 if(row.nextStopId||Number(row.sectionOrder)>0)return null;
 const m=motion?.match;
 if(!m?.headingKnown||!m.sign||!Array.isArray(m.data?.stops))return null;
 const meters=Number.isFinite(sampled?.meters)?sampled.meters:m.meters;
 if(!Number.isFinite(meters))return null;
 const candidates=m.data.stops.filter(s=>Number.isFinite(s.projection?.meters)&&(s.projection.meters-meters)*m.sign>=-2&&(s.projection.meters-meters)*m.sign<=1500).sort((a,b)=>(a.projection.meters-b.projection.meters)*m.sign);
 const next=candidates[0],other=candidates[1];
 if(!next||other&&Math.abs(next.projection.meters-other.projection.meters)<8)return null;
 return next;
}
export function busPassengerDetails(row,route,motion,sampled){
 const stops=route?.stops||[],next=resolveBusNextStop(row,route)||nextFromMotion(row,motion,sampled);
 const following=next?stops.find(s=>Number(s.seq)===Number(next.seq)+1):null;
 const name=next?.name||row.nextStation||'';
 return {nextStation:name,destination:row.destination||'',directionName:following?.name&&following.name!==name?following.name:name};
}

export const vehicleNumberSuffix=value=>String(value??'').trim().match(/\d{1,4}$/)?.[0]||'';
export const etaMinuteBucket=seconds=>Number.isFinite(seconds)&&seconds>=0?Math.max(1,Math.ceil(Math.min(1800,seconds)/60)):null;
export function nextStopWithEta(name,minutes){
 return name?(Number.isFinite(minutes)&&minutes>0?name+' (약 '+minutes+'분)':name):'확인 중';
}
// Official next-stop ETA first; otherwise learned section travel time and remaining
// distance. A conservative speed fallback (5.5 m/s = 19.8 km/h) needs no network.
export function busEtaMinutes(row,route,motion,sampled,coords,now=Date.now(),learning){
 if(!row.nextStation||row.trackingMissing)return null;
 const at=Date.parse(row.observedAt||row.receivedAt||''),age=Number.isFinite(at)?Math.max(0,(now-at)/1000):0;
 if(Number.isFinite(row.nextStopEtaSeconds)&&row.nextStopEtaSeconds>=0&&row.nextStopEtaSeconds<=1800&&Number.isFinite(at)&&age<=90&&row.nextStopEtaSeconds>=age)return etaMinuteBucket(row.nextStopEtaSeconds-age);
 const m=motion?.match,next=resolveBusNextStop(row,route)||nextFromMotion(row,motion,sampled);
 if(m?.confirmedSection&&Number.isFinite(m.sectionStart)&&Number.isFinite(m.sectionEnd)&&Number.isFinite(m.sign)&&m.sign!==0){
  const length=Math.abs(m.sectionEnd-m.sectionStart);
  const position=Number.isFinite(sampled?.meters)?sampled.meters:m.meters;
  const remaining=Math.max(0,Math.min(length,(m.sectionEnd-position)*m.sign));
  const learned=m.segmentKey?learning?.estimate(m.segmentKey)?.seconds:null;
  if(length>0&&Number.isFinite(remaining))return etaMinuteBucket(Number.isFinite(learned)&&learned>0?remaining/length*learned:remaining/5.5);
 }
 if(next&&Array.isArray(coords)&&coords.length===2&&coords.every(Number.isFinite)&&Number.isFinite(next.lng)&&Number.isFinite(next.lat)){
  const distance=haversineMeters(coords,[next.lng,next.lat]);
  if(Number.isFinite(distance))return etaMinuteBucket(distance*1.25/5.5);
 }
 // No geometry yet, but the next stop is known: default section-time estimate.
 return etaMinuteBucket(Math.max(15,90-Math.min(75,age)));
}
export function metroEtaMinutes({status,time,eventTime,now,nextTime}){
 const duration=Number.isFinite(time)&&time>0?time:115;
 const age=Number.isFinite(eventTime)?Math.max(0,(now-eventTime)/1000):0;
 if(status==='0')return etaMinuteBucket(Math.max(0,Math.min(20,duration*.07)-age));
 if(status==='1')return etaMinuteBucket((Number.isFinite(nextTime)&&nextTime>0?nextTime:115)+Math.max(0,25-age));
 return etaMinuteBucket(Math.max(0,duration-age));
}
