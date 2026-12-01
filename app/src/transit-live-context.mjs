// Shared context, identities and observation links for station, schematic and map.
// Never infer an identity from route name, plate suffix, ETA or proximity.
let busRoutes=[];
export function setLiveBusContext(rows=[]){
 busRoutes=[...new Set(rows.map(r=>String(r.routeId||'')).filter(id=>/^\d{5,15}$/.test(id)))].slice(0,8);
}
export function liveBusContext(){return [...busRoutes];}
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
