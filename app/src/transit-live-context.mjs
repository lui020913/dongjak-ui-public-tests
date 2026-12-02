import {rememberBusRouteMetadata,applyBusRouteMetadata} from './bus-route-identity.mjs';
import {segmentLearning} from './transit-segment-learning.mjs';
// Shared context, identities and observation links for station, schematic and map.
// Never infer an identity from route name, plate suffix, ETA or proximity.
let busRoutes=[],busInfo=new Map(),contextAt=0;
const knownBusRoutes=new Map();
export function setLiveBusContext(rows=[]){
 busInfo=new Map(rows.filter(r=>/^\d{5,15}$/.test(String(r.routeId||''))).map(r=>[String(r.routeId),{routeName:String(r.route||''),routeType:String(r.routeType||'')}]));
 rememberBusRouteMetadata(knownBusRoutes,[...busInfo].map(([routeId,meta])=>({routeId,...meta})));
 busRoutes=[...busInfo.keys()].slice(0,8);contextAt=Date.now();
}
export function liveBusContext(){return Date.now()-contextAt<=180000?[...busRoutes]:[];}
export function decorateContextBus(row){rememberBusRouteMetadata(knownBusRoutes,[row]);return applyBusRouteMetadata(row,knownBusRoutes);}
export function resolveContextBus(row){return applyBusRouteMetadata(row,knownBusRoutes);}
export function busArrivalVehicleId(value){
 const id=String(value??'').trim();
 return /^\d{1,15}$/.test(id)&&!/^0+$/.test(id)?'bus:'+id:'';
}
export function metroDirectionKey(value){
 const s=String(value??'').trim();
 return /^(0|상행|내선)(?:$|[\s·])/.test(s)?'0':/^(1|하행|외선)(?:$|[\s·])/.test(s)?'1':'';
}
export function metroVehicleId(line,trainNo,direction){
 const d=metroDirectionKey(direction),n=String(trainNo??'').trim();
 return line&&n&&d!==''?'metro:'+line+':'+n+':'+d:'';
}
export function linkBusArrival(row,vehicles=[]){
 const id=row?.arrivalVehicleId;
 if(!id)return {state:'unidentified',vehicle:null};
 const matches=vehicles.filter(v=>String(v.id)===id&&String(v.routeId)===String(row.routeId));
 if(matches.length!==1)return {state:'unlocated',vehicle:null};
 const vehicle=matches[0],arrivalOrder=row.arrivalSectionOrder,positionOrder=vehicle.sectionOrder;
 const conflict=Number.isInteger(arrivalOrder)&&Number.isInteger(positionOrder)&&Math.abs(arrivalOrder-positionOrder)>1;
 return {state:'matched',vehicle,conflict};
}
export function linkMetroArrival(row,trains=[]){
 const id=metroVehicleId(row?.line,row?.trainNo,row?.directionType||row?.direction);
 if(!id)return {state:'unidentified',vehicle:null};
 const matches=trains.filter(v=>metroVehicleId(v.line,v.trainNo,v.direction)===id);
 if(matches.length!==1)return {state:'unlocated',vehicle:null};
 const vehicle=matches[0],station=s=>String(s??'').replace(/\s|\([^)]*\)/g,'').replace(/역$/,'');
 const conflict=['0','1','2'].includes(row.arrivalStatus)&&Boolean(row.station)&&station(row.station)!==station(vehicle.station);
 return {state:'matched',vehicle,conflict};
}

// Browser-side canonical observations. A scoped success can replace only its own scope;
// an older snapshot cannot overwrite a newer one. No polling or animation in this store.
export function createLiveObservationStore({now=Date.now}={}){
 const scopes=new Map(),listeners=new Set(),routeMetadata=new Map();
 const key=(mode,scope)=>mode+':'+scope;
 function publish(mode,scope,rows,snapshotAt,origin){
  const at=Date.parse(snapshotAt),id=key(mode,scope);
  if(!scope||!Number.isFinite(at)||at>now()+10000||now()-at>180000)return null;
  const prior=scopes.get(id);
  if(prior&&prior.at>=at)return prior;
  const oldById=new Map((prior?.rows||[]).map(v=>[String(v.id),v]));
  if(mode==='bus'){rememberBusRouteMetadata(routeMetadata,prior?.rows||[]);rememberBusRouteMetadata(routeMetadata,rows);}
  const resolved=rows.map(v=>{const old=oldById.get(String(v.id)),oldAt=Date.parse(old?.observedAt||old?.receivedAt||''),newAt=Date.parse(v.observedAt||v.receivedAt||'');const current=old&&Number.isFinite(oldAt)&&oldAt>newAt&&now()-oldAt<=180000?old:v;return mode==='bus'?applyBusRouteMetadata(current,routeMetadata):current;});
  const record={mode,scope,rows:resolved,at,origin};
  scopes.set(id,record);
  for(const [k,v] of scopes)if(now()-v.at>180000)scopes.delete(k);
  for(const listener of [...listeners])try{listener(record);}catch{}
  return record;
 }
 function read(mode,scope){const record=scopes.get(key(mode,scope));return record&&now()-record.at<=(mode==='bus'?150000:180000)?record:null;}
 function accept(body,{origin,routeId,line}={}){
  segmentLearning.acceptShared(body?.learning);
  if(body?.ok!==true)return {bus:body?.bus||[],metro:body?.metro||[]};
  const out={bus:[],metro:[]};
  for(const mode of ['bus','metro']){
   const rows=Array.isArray(body[mode])?body[mode]:[],field=mode==='bus'?'routeId':'line';
   const scopeTimes=body.observations?.[mode]||{};
   const diagnostics=body[mode+'Diagnostics']||{};
   const ids=new Set([...Object.keys(scopeTimes),...rows.map(r=>String(r[field]||'')).filter(Boolean)]);
   if(mode==='bus'&&routeId&&diagnostics[routeId]?.state!=='error')ids.add(String(routeId));
   if(mode==='metro'&&line&&diagnostics[line]?.state!=='error')ids.add(String(line));
   for(const scope of ids){
    const group=rows.filter(r=>String(r[field])===scope);
    if(diagnostics[scope]?.state==='error'&&!group.length)continue;
    const record=publish(mode,scope,group,scopeTimes[scope]||body.updatedAt||new Date(now()).toISOString(),origin);
    out[mode].push(...(record?.rows||group));
   }
  }
  return out;
 }
 return {accept,read,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}};
}
export const liveObservationStore=createLiveObservationStore();

// Only the currently inspected stop/station supplies ETA context to a vehicle
// popup. Receipt time limits display lifetime; it is NOT a provider timestamp.
const arrivalContext={bus:new Map(),metro:new Map()};
export function setLiveArrivalContext(mode,place,rows=[],receivedAt=Date.now()){
 if(!Object.hasOwn(arrivalContext,mode))return;
 const next=new Map(),station=String(place?.name||'').trim();
 if(station)for(const row of rows){
  if(row.isPlanned)continue;
  const id=mode==='bus'?row.arrivalVehicleId:metroVehicleId(row.line,row.trainNo,row.directionType||row.direction);
  if(!id||!row.message)continue;
  next.set(id,{station,routeId:row.routeId,receivedAt,row});
 }
 arrivalContext[mode]=next;
}
export function liveArrivalForVehicle(vehicle,now=Date.now()){
 const mode=vehicle?.mode;
 if(!Object.hasOwn(arrivalContext,mode))return null;
 const record=arrivalContext[mode].get(String(vehicle.id||''));
 if(!record||now-record.receivedAt>(mode==='bus'?45000:60000)||now<record.receivedAt-10000)return null;
 if(mode==='bus'&&String(record.routeId)!==String(vehicle.routeId))return null;
 return record;
}
export function liveArrivalSummary(vehicle,now=Date.now()){
 const record=liveArrivalForVehicle(vehicle,now);
 if(!record)return '';
 return record.station+' 도착정보: '+record.row.message;
}
