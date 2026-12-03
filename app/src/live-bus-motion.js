import {busSegmentKey,segmentLearning,observeBusSegment} from './transit-segment-learning.mjs';
import {projectOnLine,linePointAtMeters,haversineMeters,lineLengthMeters} from './features/liveTransit/geometry.js';
const finite=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
const bearing=(a,b)=>(Math.atan2((b[0]-a[0])*Math.cos(a[1]*Math.PI/180),b[1]-a[1])*180/Math.PI+360)%360;
const delta=(a,b)=>((b-a+540)%360)-180;
const compiled=new WeakMap();
function compile(route){
 if(!route||!Array.isArray(route.coordinates)||route.coordinates.length<2||!route.coordinates.every(finite))return null;
 if(compiled.has(route))return compiled.get(route);
 const coords=route.coordinates,length=lineLengthMeters(coords);
 const stops=(route.stops||[]).filter(s=>Number.isFinite(s.lng)&&Number.isFinite(s.lat)).map(s=>({...s,projection:projectOnLine(coords,[s.lng,s.lat])})).filter(s=>s.projection?.errorMeters<=40);
 const data={coords,length,stops};compiled.set(route,data);return data;
}
function projectRange(coords,p,start,end){
 let best=null,progress=0;
 for(let i=1;i<coords.length;i++){
  const length=haversineMeters(coords[i-1],coords[i]),next=progress+length;
  if(next>=start&&progress<=end){
   const q=projectOnLine([coords[i-1],coords[i]],p);
   if(q&&progress+q.meters>=start-1&&progress+q.meters<=end+1&&(!best||q.errorMeters<best.errorMeters))best={...q,meters:progress+q.meters};
  }
  progress=next;
 }
 return best;
}
function tangent(data,m,sign=1){
 const a=linePointAtMeters(data.coords,Math.max(0,m-5)),b=linePointAtMeters(data.coords,Math.min(data.length,m+5));
 return a&&b&&haversineMeters(a,b)>0.2?bearing(sign<0?b:a,sign<0?a:b):0;
}
export function matchBusObservation(coord,route,props={},prior=null){
 const data=compile(route);if(!data||!finite(coord))return null;
 // Use the official consecutive stop sequence when it uniquely identifies a section.
 const nextId=String(props.nextStopId||'');
 const candidates=data.stops.filter(s=>nextId&&[s.id,s.stopId,s.stationId,s.arsId].some(v=>String(v??'')===nextId));
 const current=data.stops.find(s=>Number(s.seq)===Number(props.sectionOrder));
 const next=candidates.length===1?(!current||Number(candidates[0].seq)===Number(current.seq)+1?candidates[0]:null):current?data.stops.find(s=>Number(s.seq)===Number(current.seq)+1&&(!candidates.length||candidates.includes(s))):null;
 const previous=next?data.stops.find(s=>Number(s.seq)===Number(next.seq)-1):null;
 let q=null,sign=0;
 if(previous&&next){
  const a=previous.projection.meters,b=next.projection.meters;
  if(Math.abs(b-a)>5&&Math.abs(b-a)<2500){q=projectRange(data.coords,coord,Math.max(0,Math.min(a,b)-15),Math.min(data.length,Math.max(a,b)+15));if(q?.errorMeters<=25)sign=Math.sign(b-a);else q=null;}
 }
 if(!q&&prior?.data===data){
  q=projectRange(data.coords,coord,Math.max(0,prior.meters-500),Math.min(data.length,prior.meters+500));
  if(q?.errorMeters>25)q=null;
 }
 q=q||projectOnLine(data.coords,coord);
 if(!q||q.errorMeters>25)return null;
 if(!sign&&prior?.data===data&&Math.abs(q.meters-prior.meters)>=12&&Math.abs(q.meters-prior.meters)<1500)sign=Math.sign(q.meters-prior.meters);
 if(!sign&&props.headingKnown){const h=tangent(data,q.meters);sign=Math.abs(delta(h,props.heading))<=90?1:-1;}
 if(!sign&&prior?.data===data)sign=prior.sign||0;
 return {data,meters:q.meters,point:q.point,sign,heading:tangent(data,q.meters,sign||1),headingKnown:!!sign,confirmedSection:!!(previous&&next&&sign&&q.meters>=Math.min(previous.projection.meters,next.projection.meters)-15&&q.meters<=Math.max(previous.projection.meters,next.projection.meters)+15),sectionStart:previous?.projection.meters,segmentKey:previous&&next&&route.routeId?busSegmentKey(route.routeId,previous.seq,next.seq):null,sectionEnd:next?.projection.meters??(sign?data.stops.map(s=>s.projection.meters).filter(v=>(v-q.meters)*sign>3).sort((a,b)=>(a-b)*sign)[0]:undefined)};
}
export function makeBusMotion(prior,coord,route,props,now,duration=4000){
 const match=matchBusObservation(coord,route,props,prior?.match);
 const target=match?.point||coord;
 const from=prior?sampleBusMotion(prior,now):null;
 const distance=from?haversineMeters(from.coordinates,target):0;
 const observedCoord=coord;
 const road=props.roadIndex?.matchVehicle(coord,props.headingKnown?props.heading:null,25);
 const inferredHeading=props.headingKnown?props.heading:road?.edge?.oneway?((road.heading+(road.edge.oneway===-1?180:0))%360):null;
 // Road axis is usable for drawing even when forward travel is unknown.
 // Keep directional certainty separate so an ambiguous axis cannot enable prediction.
 const axis=match?.heading??road?.heading;
 const reference=Number.isFinite(inferredHeading)?inferredHeading:from?.heading;
 const visualHeading=Number.isFinite(axis)?(Number.isFinite(reference)&&Math.abs(delta(axis,reference))>90?(axis+180)%360:axis):inferredHeading??from?.heading??0;
 const projected=match&&from?projectOnLine(match.data.coords,from.coordinates):null;
 const fromMeters=prior?.match?.data===match?.data&&from?.meters!=null?from.meters:projected?.errorMeters<=15?projected.meters:null;
 const along=match&&fromMeters!=null&&Math.abs(match.meters-fromMeters)<=1000;
 const animate=from&&distance>=1&&distance<=1000&&(along||distance<=300);
 const correctionDistance=along?Math.abs(match.meters-fromMeters):distance;
 return {match,target,observedCoord,road,atStop:props.atStop===true,nextStopEtaSeconds:props.nextStopEtaSeconds,from:animate?{...from,meters:fromMeters}:null,along:!!along,started:now,duration:animate?Math.max(Math.min(duration,3000),correctionDistance/15*1000):0,heading:match?.headingKnown?match.heading:visualHeading,headingKnown:!!(match?.headingKnown||Number.isFinite(inferredHeading))};
}
// Bounded dead reckoning uses two genuine, map-matched observations; never runs past the known next stop.
function addObservedBusPrediction(m,prior,at,previousAt,learning=null){
 const match=m.match,old=prior?.match,dt=(at-previousAt)/1000;
 if(m.atStop)return m;
 // Large reconciliation must finish at a bounded speed rather than restarting
 // a prediction at the new observation and visibly teleporting.
 const largeCorrection=Boolean(m.from&&haversineMeters(m.from.coordinates,m.target)>35);
 if(largeCorrection&&!match?.sign)return m;
 // Prefer the provider's next-stop ETA when the adjacent section is identified.
 const eta=m.nextStopEtaSeconds;
 if(!largeCorrection&&match?.sign&&Number.isFinite(match.sectionEnd)&&Number.isFinite(eta)&&eta>0&&eta<=1800&&Number.isFinite(at)){
  const remaining=(match.sectionEnd-match.meters)*match.sign;
  const speed=remaining/eta,age=Math.max(0,(m.started-at)/1000);
  if(remaining>=3&&speed>=.15&&speed<=22&&age<=90&&age<eta){
   const sampled=old?.data===match.data?sampleBusMotion(prior,m.started):null;
   const advanced=match.meters+match.sign*Math.min(remaining,speed*age);
   const initial=sampled?.meters!=null&&Math.abs(sampled.meters-advanced)<=35&&Math.abs(sampled.meters-match.meters)<=35&&(match.sectionEnd-sampled.meters)*match.sign>=0?sampled.meters:advanced;
   const toStop=(match.sectionEnd-initial)*match.sign;
   if(toStop>0){
    const seconds=Math.max(1,eta-age);
    const velocity=Math.min(22,Math.max(.15,toStop/seconds));
    const duration=Math.min(90-age,seconds,toStop/velocity);
    const distance=Math.min(toStop,velocity*duration);
    if(distance>.1)return {...m,from:null,along:false,duration:0,prediction:{fromMeters:initial,meters:initial+distance*match.sign,duration:duration*1000,source:'next-stop-eta'}};
   }
  }
 }
 if(eta===0)return m;
 // A cached observation whose ETA has elapsed may reach the next confirmed stop,
 // but must never continue to another section without a fresh observation.
 if(!largeCorrection&&match?.confirmedSection&&match.sign&&Number.isFinite(eta)&&eta>0&&Number.isFinite(at)&&m.started-at>=eta*1000&&m.started-at<=90000){
  const end=match.sectionEnd,remaining=(end-match.meters)*match.sign;
  if(remaining>=0&&remaining/eta<=22)return {...m,from:null,duration:0,target:linePointAtMeters(match.data.coords,end),holdMeters:end,heading:tangent(match.data,end,match.sign)};
 }
 // Learned duration is a fallback when no usable official ETA exists.
 // Remain within the last confirmed section; never cross an unobserved stop.
 const learned=match?.confirmedSection&&match.segmentKey?learning?.estimate(match.segmentKey):null;
 if(!largeCorrection&&learned&&match.sign&&Number.isFinite(at)){
  const remaining=(match.sectionEnd-match.meters)*match.sign,length=Math.abs(match.sectionEnd-match.sectionStart),speed=length/learned.seconds,age=Math.max(0,(m.started-at)/1000);
  if(remaining>=3&&speed>=.15&&speed<=22&&age<=75){
   const initial=match.meters+match.sign*Math.min(remaining,speed*age),left=(match.sectionEnd-initial)*match.sign;
   const duration=Math.min(75-age,left/speed);
   if(left<=.1)return {...m,from:null,duration:0,target:linePointAtMeters(match.data.coords,match.sectionEnd),holdMeters:match.sectionEnd};
   if(duration>0)return {...m,from:null,along:false,duration:0,prediction:{fromMeters:initial,meters:initial+match.sign*speed*duration,duration:duration*1000,source:'learned-section',samples:learned.samples}};
  }
 }
 if(dt<3||dt>120||!prior?.observedCoord)return m;
 // Before a verified route arrives, use only the same connected road edge,
 // measured velocity and a short time bound; never predict through a junction.
 if(!match||!match.sign){
  const road=m.road,edge=road?.edge;
  if(!edge)return m;
  const a=edge.a,b=edge.b,edgeHeading=bearing(a,b),observedHeading=haversineMeters(prior.observedCoord,m.observedCoord)>=3?bearing(prior.observedCoord,m.observedCoord):m.headingKnown?m.heading:NaN,sign=Number.isFinite(observedHeading)?(Math.abs(delta(edgeHeading,observedHeading))<=60?1:Math.abs(delta(edgeHeading,observedHeading))>=120?-1:0):0;
  if(!sign||(edge.oneway&&edge.oneway!==sign))return m;
  const prev=projectOnLine([a,b],prior.observedCoord),current=projectOnLine([a,b],m.observedCoord);
  if(!prev||!current||prev.errorMeters>18||current.errorMeters>18)return m;
  const speed=(current.meters-prev.meters)*sign/dt;
  if(speed<.5||speed>22)return m;
  const origin=sampleBusMotion(prior,m.started),projected=projectOnLine([a,b],origin.coordinates);
  const initial=projected?.errorMeters<=12&&Math.abs(projected.meters-current.meters)<35?projected.meters:current.meters;
  const length=lineLengthMeters([a,b]),remaining=sign>0?length-initial:initial;
  const seconds=Math.min(25,Number.isFinite(eta)&&eta>0?eta:25),distance=Math.min(remaining,90,speed*seconds);
  if(distance<1)return m;
  return {...m,from:null,along:false,duration:0,roadPrediction:{coords:[a,b],fromMeters:initial,meters:initial+sign*distance,duration:distance/speed*1000,heading:(edgeHeading+(sign<0?180:0))%360}};
 }
 const projected=old?.data===match.data?old:projectOnLine(match.data.coords,prior.observedCoord);
 if(!projected||projected.errorMeters>25)return m;
 const travel=(match.meters-projected.meters)*match.sign,speed=travel/dt;
 // If stop metadata is missing, follow the verified route only, with a short
 // measured-speed horizon and no extrapolation beyond its endpoint.
 const end=Number.isFinite(match.sectionEnd)?match.sectionEnd:match.sign>0?match.data.length:0;
 const remaining=(end-match.meters)*match.sign;
 if(speed<.5||speed>22||remaining<3||travel>1500)return m;
 // Start at the already displayed point, rather than replaying the GPS jump.
 // Blend the observation error into the speed, and stop at the next known stop.
 const from=prior?sampleBusMotion(prior,m.started):null;
 const origin=old?.data===match.data&&from?.meters!=null?from:from?projectOnLine(match.data.coords,from.coordinates):null;
 const fromMeters=origin?.meters;
 if(fromMeters==null||origin.errorMeters>20)return m;
 const initial=Math.max(0,Math.min(match.data.length,fromMeters));
 const correction=(initial-match.meters)*match.sign;
 const horizon=Math.min(45,Math.max(25,dt*1.25));
 const displaySpeed=Math.min(largeCorrection?15:22,speed*1.5,Math.max(speed*.35,speed-correction/8));
 const forward=Math.max(0,Math.min((end-initial)*match.sign,240,speed*horizon-correction,displaySpeed*horizon));
 if(forward<.5)return {...m,from:null,duration:0,target:linePointAtMeters(match.data.coords,initial),heading: tangent(match.data,initial,match.sign),match:{...match,meters:match.meters},holdMeters:initial};
 return {...m,from:null,along:false,duration:0,prediction:{fromMeters:initial,meters:initial+forward*match.sign,duration:forward/displaySpeed*1000}};
}
// Seoul 2025 city-bus average travel speed (official national indicator).
// It is a common fallback, not a measured speed for this individual vehicle.
export const DEFAULT_BUS_SPEED_KMH=17.1;
const DEFAULT_BUS_SPEED_MPS=DEFAULT_BUS_SPEED_KMH/3.6, DEFAULT_BUS_PREDICTION_MAX_AGE_MS=90000;
function averageBusPrediction(m,at){
 if(m.prediction||m.roadPrediction||m.holdMeters!=null||m.atStop||m.nextStopEtaSeconds===0)return m;
 const match=m.match;
 if(!match?.sign||!Number.isFinite(match.meters)||!Number.isFinite(at)||at>m.started+10000)return m;
 const end=Number.isFinite(match.sectionEnd)?match.sectionEnd:match.sign>0?match.data.length:0;
 const remaining=(end-match.meters)*match.sign;
 // Preserve the actual GPS reconciliation animation first. Estimate only
 // afterwards, within the verified route and the last known stop boundary.
 const correctionDuration=m.duration||0;
 const seconds=(DEFAULT_BUS_PREDICTION_MAX_AGE_MS-Math.max(0,m.started-at)-correctionDuration)/1000;
 const distance=Math.min(remaining,DEFAULT_BUS_SPEED_MPS*seconds);
 if(!Number.isFinite(distance)||distance<=.1)return m;
 return {...m,prediction:{fromMeters:match.meters,meters:match.meters+match.sign*distance,duration:distance/DEFAULT_BUS_SPEED_MPS*1000,source:'city-average'}};
}
export function addBusPrediction(m,prior,at,previousAt,learning=null,{startupAverage=false}={}){
 // An old cached ETA can be misleading during the first live request. Apply
 // city-average motion first only in a confirmed section, never at a stop.
 if(startupAverage&&m.match?.confirmedSection&&Number.isFinite(m.match.sectionEnd)){
  const elapsed=Number.isFinite(m.nextStopEtaSeconds)&&m.nextStopEtaSeconds>0&&m.started-at>=m.nextStopEtaSeconds*1000;
  if(!elapsed){const estimated=averageBusPrediction(m,at);if(estimated!==m)return estimated;}
 }
 const preferred=addObservedBusPrediction(m,prior,at,previousAt,learning);
 // A fresh provider ETA, learned section or measured velocity has precedence.
 if(preferred!==m)return preferred;
 return averageBusPrediction(m,at);
}
export function busMotionActive(m,now){return !!m&&now<m.started+m.duration+(m.prediction?.duration||m.roadPrediction?.duration||0);}
export function sampleBusMotion(m,now){
 if(m.roadPrediction){const p=m.roadPrediction,f=Math.min(1,Math.max(0,(now-m.started)/p.duration)),meters=p.fromMeters+(p.meters-p.fromMeters)*f;return {coordinates:linePointAtMeters(p.coords,meters),heading:p.heading,headingKnown:true,estimated:f>0};}
 if(m.prediction&&now>=m.started+m.duration){const f=Math.min(1,Math.max(0,(now-m.started-m.duration)/m.prediction.duration));const origin=m.prediction.fromMeters??m.match.meters;const meters=origin+(m.prediction.meters-origin)*f;return {coordinates:linePointAtMeters(m.match.data.coords,meters),meters,heading:tangent(m.match.data,meters,m.match.sign),headingKnown:true,estimated:f>0};}
 const f=m.duration>0?Math.max(0,Math.min(1,(now-m.started)/m.duration)):1;
 if(m.along&&m.from&&m.match){
  const meters=m.from.meters+(m.match.meters-m.from.meters)*f;
  const sign=Math.sign(m.match.meters-m.from.meters)||m.match.sign||1;
  return {coordinates:linePointAtMeters(m.match.data.coords,meters),meters,heading:tangent(m.match.data,meters,sign),headingKnown:m.headingKnown};
 }
 if(m.from&&f<1){const a=m.from.coordinates,b=m.target;return {coordinates:[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f],heading:(m.from.heading+delta(m.from.heading,m.heading)*f+360)%360,headingKnown:m.headingKnown};}
 return {coordinates:m.target,meters:m.holdMeters??m.match?.meters,heading:m.heading,headingKnown:m.headingKnown,estimated:m.holdMeters!=null};
}
// One bounded route cache per overlay; never fetch on animation frames.
export function createBusRouteCache(fetcher=globalThis.fetch,endpoint='/api/transport/bus/route-path',options={}){
 let storage;try{storage=options.storage??(typeof window!=='undefined'?window.localStorage:null);}catch{}
 const cacheKey='dj-bus-route-geometry-v2',maxBytes=400000,ttl=24*3600000,maxSaved=8;
 const saved=new Map();
 try{const raw=storage?.getItem(cacheKey)||storage?.getItem('dj-bus-route-geometry-v1')||'[]';if(raw.length<=maxBytes)for(const [id,entry] of JSON.parse(raw).slice(-maxSaved))if(/^\d{5,15}$/.test(id)&&entry?.at<=Date.now()&&Date.now()-entry.at<=ttl&&String(entry.route?.routeId)===id&&compile(entry.route))saved.set(id,entry);}catch{}
 function persist(id,data){
  if(!storage)return;
  saved.delete(id);saved.set(id,{at:Date.now(),route:{routeId:id,coordinates:data.coordinates,stops:data.stops||[],schedule:data.schedule||null}});
  while(saved.size>maxSaved)saved.delete(saved.keys().next().value);
  try{let raw=JSON.stringify([...saved]);while(raw.length>maxBytes&&saved.size){saved.delete(saved.keys().next().value);raw=JSON.stringify([...saved]);}storage.setItem(cacheKey,raw);}catch{}
 }
 const routes=new Map([...saved].map(([id,entry])=>[id,entry.route])),pending=new Map(),failed=new Map(),controllers=new Map();let queue=[],active=0,closed=false;
 function pump(){while(!closed&&active<2&&queue.length){const {id,done}=queue.shift();active++;const controller=new AbortController();controllers.set(id,controller);const timeout=setTimeout(()=>controller.abort(),12000);
  Promise.resolve().then(()=>fetcher(endpoint+'?'+new URLSearchParams({routeId:id}),{signal:controller.signal})).then(async res=>{
   if(controller.signal.aborted||!res.ok)throw Error('route unavailable');const data=await res.json();
   if(controller.signal.aborted||closed||String(data.routeId)!==id||!compile(data))throw Error('invalid route');
   if(routes.size>=40)routes.delete(routes.keys().next().value);routes.set(id,data);persist(id,data);return data;
  }).catch(()=>{if(!controller.signal.aborted)failed.set(id,Date.now());return null;}).then(done).finally(()=>{clearTimeout(timeout);active--;controllers.delete(id);pending.delete(id);pump();});
 }}
 function retain(ids){const wanted=new Set(ids.map(String));queue=queue.filter(item=>{if(wanted.has(item.id))return true;pending.delete(item.id);item.done(null);return false;});for(const [id,c] of controllers)if(!wanted.has(id))c.abort();}
 function seed(data){const id=String(data?.routeId||'');if(!/^\d{5,15}$/.test(id)||!compile(data))return false;if(routes.size>=40&&!routes.has(id))routes.delete(routes.keys().next().value);routes.set(id,data);persist(id,data);return true;}
 return {seed,all:()=>[...routes.values()],get:id=>routes.get(String(id)),load(id){id=String(id);if(closed||!/^\d{5,15}$/.test(id)||typeof fetcher!=='function')return Promise.resolve(null);if(routes.has(id))return Promise.resolve(routes.get(id));if(pending.has(id))return pending.get(id);if(Date.now()-(failed.get(id)||0)<120000)return Promise.resolve(null);const p=new Promise(done=>queue.push({id,done}));pending.set(id,p);pump();return p;},retain,destroy(){closed=true;retain([]);routes.clear();failed.clear();}};
}

export function learnAndPredictBus(m,prior,at,previousAt,vehicleId,sourceAt,model=segmentLearning,options={}){
 const genuine=Date.parse(sourceAt||'');
 if(Number.isFinite(genuine))observeBusSegment(model,vehicleId,m.match,genuine,m.atStop);
 return addBusPrediction(m,prior,at,previousAt,model,options);
}
