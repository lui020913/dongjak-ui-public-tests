// Shared context, identities and observation links for station, schematic and map.
// Never infer an identity from route name, plate suffix, ETA or proximity.
let busRoutes=[],busInfo=new Map(),contextAt=0;
export function setLiveBusContext(rows=[]){
 busInfo=new Map(rows.filter(r=>/^\d{5,15}$/.test(String(r.routeId||''))).map(r=>[String(r.routeId),{routeName:String(r.route||''),routeType:String(r.routeType||'')}]));
 busRoutes=[...busInfo.keys()].slice(0,8);contextAt=Date.now();
}
export function liveBusContext(){return Date.now()-contextAt<=180000?[...busRoutes]:[];}
export function decorateContextBus(row){const meta=liveBusContext().includes(String(row.routeId))?busInfo.get(String(row.routeId)):null;return meta?{...row,routeName:meta.routeName||row.routeName,routeType:meta.routeType||row.routeType}:row;}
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
 return matches.length===1?{state:'matched',vehicle:matches[0]}:{state:'unlocated',vehicle:null};
}
export function linkMetroArrival(row,trains=[]){
 const id=metroVehicleId(row?.line,row?.trainNo,row?.directionType||row?.direction);
 if(!id)return {state:'unidentified',vehicle:null};
 const matches=trains.filter(v=>metroVehicleId(v.line,v.trainNo,v.direction)===id);
 return matches.length===1?{state:'matched',vehicle:matches[0]}:{state:'unlocated',vehicle:null};
}

// Browser-side canonical observations. A scoped success can replace only its own scope;
// an older snapshot cannot overwrite a newer one. No polling or animation in this store.
export function createLiveObservationStore({now=Date.now}={}){
 const scopes=new Map(),listeners=new Set();
 const key=(mode,scope)=>mode+':'+scope;
 function publish(mode,scope,rows,snapshotAt,origin){
  const at=Date.parse(snapshotAt),id=key(mode,scope);
  if(!scope||!Number.isFinite(at)||at>now()+10000||now()-at>180000)return null;
  const prior=scopes.get(id);
  if(prior&&prior.at>=at)return prior;
  const record={mode,scope,rows:[...rows],at,origin};
  scopes.set(id,record);
  for(const [k,v] of scopes)if(now()-v.at>180000)scopes.delete(k);
  for(const listener of [...listeners])try{listener(record);}catch{}
  return record;
 }
 function read(mode,scope){const record=scopes.get(key(mode,scope));return record&&now()-record.at<=(mode==='bus'?150000:180000)?record:null;}
 function accept(body,{origin,routeId,line}={}){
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
