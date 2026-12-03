// One early bus request per map startup, shared with the actual overlay.
export function createStartupBusFeed({fetcher=(...args)=>globalThis.fetch(...args),now=Date.now,maxAgeMs=15000,timeoutMs=19000}={}){
 const entries=new Map();
 function prefetch(url){
  const entry=entries.get(url);if(entry&&(entry.pending||now()-entry.completedAt<=maxAgeMs))return entry.promise;
  const controller=new AbortController(),record={url,pending:true,completedAt:0,promise:null};
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  record.promise=Promise.resolve().then(()=>fetcher(url,{signal:controller.signal,cache:'no-store'})).then(response=>{
   if(!response.ok)throw Error('startup bus HTTP '+response.status);
   return response;
  }).catch(()=>null).finally(()=>{clearTimeout(timer);record.pending=false;record.completedAt=now();});
  entries.delete(url);entries.set(url,record);while(entries.size>4)entries.delete(entries.keys().next().value);return record.promise;
 }
 async function take(url){
  const record=entries.get(url);
  if(!record||record.url!==url||!record.pending&&now()-record.completedAt>maxAgeMs)return null;
  // Only the first consumer can take the prefetched network response.
  entries.delete(url);
  return record.promise;
 }
 return {prefetch,take};
}
export const startupBusFeed=createStartupBusFeed();
export function busStartupUrl(endpoint='/api/transport/live-vehicles'){
 return endpoint+(endpoint.includes('?')?'&':'?')+'modes=bus';
}

export const startupSnapshotFeed=createStartupBusFeed({maxAgeMs:10000,timeoutMs:5000});
export function transitSnapshotUrl(mode,endpoint='/api/transport/live-vehicles',routeIds=[],startupPlan=false){return endpoint+(endpoint.includes('?')?'&':'?')+'modes='+encodeURIComponent(mode)+'&snapshot=1'+(mode==='bus'&&routeIds.length?'&routeIds='+encodeURIComponent(routeIds.join(',')):'')+(mode==='bus'&&startupPlan?'&startupPlan=1':'');}
