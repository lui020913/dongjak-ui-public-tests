// Explicit diagnostics only. Counters measure submitted work, not GPU time or energy.
export function installRenderWorkProbe(map){
 const counts=Object.create(null),sources=new Map(),undo=[];
 const add=(key,amount=1)=>{counts[key]=(counts[key]||0)+amount;};
 const byteLength=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:ArrayBuffer.isView(value)||value instanceof ArrayBuffer?value.byteLength:0;
 const bufferBytes=(key,args)=>{const value=args[key==='bufferData'?1:2],offset=args[3],length=args[4];const n=byteLength(value);if(!ArrayBuffer.isView(value))return n;const unit=value.BYTES_PER_ELEMENT||1,remaining=Math.max(0,n-(Number.isFinite(offset)&&offset>0?offset*unit:0));return Number.isFinite(length)&&length>0?Math.min(remaining,length*unit):remaining;};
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
 for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','bufferData','bufferSubData','texImage2D','texSubImage2D','createBuffer','deleteBuffer','createTexture','deleteTexture','bindBuffer','bindTexture','createProgram','deleteProgram','useProgram','compileShader','linkProgram','createFramebuffer','deleteFramebuffer','bindFramebuffer','renderbufferStorage','texStorage2D','generateMipmap'])wrap(gl,key,'gl.');
 const snapshot=()=>({counts:{...counts},sources:Object.fromEntries(sources),glObserved:Boolean(gl)});
 const reset=()=>{for(const key of Object.keys(counts))delete counts[key];sources.clear();};
 const destroy=()=>{while(undo.length)undo.pop()();map.off?.('remove',destroy);};
 map.on?.('remove',destroy);
 return {snapshot,reset,destroy};
}
