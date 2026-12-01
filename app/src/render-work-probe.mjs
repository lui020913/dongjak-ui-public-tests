// Explicit diagnostics only. Counters measure submitted work, not GPU time or energy.
export function installRenderWorkProbe(map){
 const counts=Object.create(null),sources=new Map(),undo=[];
 const add=key=>{counts[key]=(counts[key]||0)+1;};
 const events=['styledata','sourcedata','idle','dongjak:selected-bus-frame'];
 for(const event of events){
   const listener=e=>{add(event);if(event==='sourcedata'&&e?.sourceId){const key=String(e.sourceId);if(sources.has(key)||sources.size<32)sources.set(key,(sources.get(key)||0)+1);else add('otherSourceEvents');}};
   map.on?.(event,listener);undo.push(()=>map.off?.(event,listener));
 }
 function wrap(owner,key,prefix){
   const original=owner?.[key];if(typeof original!=='function')return;
   const descriptor=Object.getOwnPropertyDescriptor(owner,key);
   const wrapped=function(...args){add(prefix+key);return Reflect.apply(original,this,args);};
   try{owner[key]=wrapped;if(owner[key]!==wrapped)return;}catch{return;}
   undo.push(()=>{try{if(owner[key]===wrapped){if(descriptor)Object.defineProperty(owner,key,descriptor);else delete owner[key];}}catch{}});
 }
 for(const key of ['triggerRepaint','setPaintProperty','setLayoutProperty','setFilter','setFeatureState','removeFeatureState','addSource','removeSource','addImage','removeImage'])wrap(map,key,'map.');
 // Observe the existing context only: no getContext, allocation, timer, or extra render.
 const gl=map.painter?.context?.gl;
 for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','bufferData','bufferSubData','texImage2D','texSubImage2D','createBuffer','deleteBuffer','createTexture','deleteTexture'])wrap(gl,key,'gl.');
 const snapshot=()=>({counts:{...counts},sources:Object.fromEntries(sources),glObserved:Boolean(gl)});
 const reset=()=>{for(const key of Object.keys(counts))delete counts[key];sources.clear();};
 const destroy=()=>{while(undo.length)undo.pop()();map.off?.('remove',destroy);};
 map.on?.('remove',destroy);
 return {snapshot,reset,destroy};
}
