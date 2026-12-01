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
export function busPassengerDetails(row,route){
 const stops=route?.stops||[],seq=Number(row.sectionOrder),nextId=String(row.nextStopId||'');
 const matches=nextId?stops.filter(s=>[s.id,s.stationId,s.stopId,s.arsId].some(v=>String(v??'')===nextId)):[];
 let next=Number.isInteger(seq)&&seq>0?stops.find(s=>Number(s.seq)===seq+1):null;
 if(next&&matches.length&&!matches.includes(next))next=null;
 else if(!next&&!(Number.isInteger(seq)&&seq>0)&&matches.length===1)next=matches[0];
 const following=next?stops.find(s=>Number(s.seq)===Number(next.seq)+1):null;
 const name=next?.name||row.nextStation||'';
 return {nextStation:name,destination:row.destination||'',directionName:following?.name&&following.name!==name?following.name:name};
}
