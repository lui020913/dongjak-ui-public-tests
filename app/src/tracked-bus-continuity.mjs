// Preserve only one explicitly selected real vehicle; never invent an identity or timestamp.
export const LIVE_BUS_BORDER_METERS=350;
export const TRACKED_BUS_MAX_AGE_MS=150000;
const validRoute=id=>/^\d{5,15}$/.test(String(id||''));
export function liveBusWithinScope([lng,lat],prop,inside,near,selectedId){
 if(!Number.isFinite(lng)||!Number.isFinite(lat))return false;
 if(inside(lng,lat)===true)return true;
 if(prop?.mode!=='bus')return false;
 if(!prop.planned&&selectedId&&prop.id===selectedId)return true;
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
