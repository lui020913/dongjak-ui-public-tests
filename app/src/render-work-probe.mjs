// Explicit diagnostics only. Counters measure submitted work, not GPU time or energy.
export function installRenderWorkProbe(map){
 const counts=Object.create(null),sources=new Map(),undo=[];
 const add=(key,amount=1)=>{counts[key]=(counts[key]||0)+amount;};
 const byteLength=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:ArrayBuffer.isView(value)||value instanceof ArrayBuffer?value.byteLength:0;
 const bufferBytes=(key,args)=>{const offset=key==='bufferData'?1:2,value=args[offset];let n=byteLength(value);if(ArrayBuffer.isView(value)&&Number.isFinite(args[offset+2])&&args[offset+2]>0)n=args[offset+2]*(value.BYTES_PER_ELEMENT||1);else if(ArrayBuffer.isView(value)&&Number.isFinite(args[offset+1])&&args[offset+1]>0&&key==='bufferSubData')n=Math.max(0,n-args[offset+1]*(value.BYTES_PER_ELEMENT||1));return n;};
 const events=['styledata','sourcedata','idle','dongjak:selected-bus-frame'];
 for(const event of events){
   const listener=e=>{add(event);if(event==='sourcedata'&&e?.sourceId){const key=String(e.sourceId);if(sources.has(key)||sources.size<32)sources.set(key,(sources.get(key)||0)+1);else add('otherSourceEvents');}};
   map.on?.(event,listener);undo.push(()=>map.off?.(event,listener));
 }
 function wrap(owner,key,prefix){
   const original=owner?.[key];if(typeof original!=='function')return;
   const descriptor=Object.getOwnPropertyDescriptor(owner,key);
   const wrapped=function(...args){add(prefix+key);const result=Reflect.apply(original,this,args);if(prefix==='gl.'&&(key==='bufferData'||key==='bufferSubData'))add(prefix+key+'.submittedBytes',bufferBytes(key,args));return result;};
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
