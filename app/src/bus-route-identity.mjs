// Route identity is keyed only by the provider's exact route ID, never by plate or proximity.
export function publicBusRouteName(value,id=''){
 const s=String(value??'').trim();
 return s&&s!==String(id)&&!/^\d{7,}$/.test(s)&&!['버스','확인 중','미제공'].includes(s)?s:'';
}
const routeId=r=>String(r?.routeId??'');
const validType=v=>{const s=String(v??'').trim();return /^(?:[1-8]|공항|마을|광역|간선|지선|순환|심야|airport|village|metropolitan|trunk|branch|circulation|night)$/i.test(s)?s:'';};
export function rememberBusRouteMetadata(registry,rows=[],max=256){
 for(const row of rows){
  const id=routeId(row);if(!/^\d{5,15}$/.test(id))continue;
  const name=publicBusRouteName(row.routeName,id),type=validType(row.routeType);
  if(!name&&!type)continue;
  const prior=registry.get(id)||{};
  // Keep a verified name/type even when a subsequent feed only has an internal ID.
  registry.delete(id);registry.set(id,{routeName:prior.routeName||name,routeType:prior.routeType||type});
 }
 while(registry.size>max)registry.delete(registry.keys().next().value);
 return registry;
}
export function applyBusRouteMetadata(row,registry){
 const id=routeId(row),meta=registry.get(id),name=meta?.routeName||publicBusRouteName(row.routeName,id),type=meta?.routeType||validType(row.routeType);
 return {...row,...(name?{routeName:name}:{}),...(type?{routeType:type}:{})};
}
export function mergeBusRouteMetadata(rows=[],prior=[]){
 const registry=rememberBusRouteMetadata(new Map(),prior);
 rememberBusRouteMetadata(registry,rows);return rows.map(row=>applyBusRouteMetadata(row,registry));
}
