// A feed or camera event wakes the renderer. Only moving vehicles require
// frequent calculations; preserve the original stale-time removal deadline.
export function nextVehicleRenderDelay({payload,features=[],visible,now,lastUpdate,frameMs,staleMs,transitionMs,stationLines={},busMotions=new Map(),below=false}){
 if(!payload||below||now-lastUpdate>staleMs||(!visible.metro&&!visible.bus))return null;
 let expiry=lastUpdate+staleMs+1,animated=false,visibleAnimated=false;
 const displayed=new Set(features.map(f=>String(f.properties.id)));
 if(visible.metro)for(const item of payload.metro||[]){
  const observed=Date.parse(item.observedAt||'');if(!Number.isFinite(observed)||observed+staleMs<now)continue;
  expiry=Math.min(expiry,observed+staleMs+1);
  const event=Date.parse(item.eventAt||item.observedAt||''),duration=(stationLines[item.line]?.segmentTimeSeconds||120)*1000;
  const fraction=String(item.status)==='0'?.5:['2','3'].includes(String(item.status))?.88:0;
  if(fraction&&Number.isFinite(event)&&now<event+duration*fraction){
   animated=true;if(displayed.has(String(item.id)))visibleAnimated=true;
  }
 }
 if(visible.bus)for(const item of payload.bus||[]){
  const observed=Date.parse(item.observedAt||item.receivedAt||'');if(Number.isFinite(observed)&&observed+staleMs>=now)expiry=Math.min(expiry,observed+staleMs+1);
 }
 if(visible.bus&&features.some(f=>f.properties.mode==='bus'&&((busMotions.get(f.properties.id)?.duration>0&&now<busMotions.get(f.properties.id).started+busMotions.get(f.properties.id).duration)||(!busMotions.has(f.properties.id)&&now-lastUpdate<transitionMs))))visibleAnimated=true;
 return Math.max(8,Math.min(expiry-now,visibleAnimated?frameMs:animated?500:Infinity));
}
