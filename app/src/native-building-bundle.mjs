// Versioned, lossless container for the existing five complete MVT stages.
export const BUILDING_BUNDLE_TYPE='application/vnd.dongjak.building-stages';
export const BUILDING_BUNDLE_MAX_BYTES=32*1024*1024;
const MAGIC=0x444a4231,COUNT=5,HEADER=4+COUNT*4;
export function encodeBuildingBundle(parts){
 if(parts.length!==COUNT)throw Error('Invalid stage count');
 const length=HEADER+parts.reduce((n,p)=>n+p.byteLength,0);
 if(length>BUILDING_BUNDLE_MAX_BYTES)throw Error('Building bundle too large');
 const output=new Uint8Array(length),view=new DataView(output.buffer);view.setUint32(0,MAGIC);
 let offset=HEADER;
 for(let i=0;i<COUNT;i++){const p=parts[i] instanceof Uint8Array?parts[i]:new Uint8Array(parts[i]);view.setUint32(4+i*4,p.byteLength);output.set(p,offset);offset+=p.byteLength;}
 return output;
}
export function decodeBuildingBundle(buffer){
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<HEADER||buffer.byteLength>BUILDING_BUNDLE_MAX_BYTES)throw Error('Invalid bundle size');
 const view=new DataView(buffer);if(view.getUint32(0)!==MAGIC)throw Error('Invalid bundle version');
 let offset=HEADER;const parts=[];
 for(let i=0;i<COUNT;i++){const end=offset+view.getUint32(4+i*4);if(end>buffer.byteLength)throw Error('Truncated building bundle');parts.push(buffer.slice(offset,end));offset=end;}
 if(offset!==buffer.byteLength)throw Error('Trailing building bundle bytes');
 return parts;
}
export function buildingBundlePath(raw){
 // Exact upstream tiles only. Unknown query options always use the old path.
 const match=/^https:\/\/tiles\.openfreemap\.org\/(planet|backup_planet)\/([A-Za-z0-9_-]{1,50})\/(\d{1,2})\/(\d{1,8})\/(\d{1,8})\.pbf$/.exec(raw);
 if(!match)return null;
 const [,planet,version,z,x,y]=match;
 if(+z>16||+x>=2**(+z)||+y>=2**(+z))return null;
 return '/api/basemap/building-v1/'+[planet,version,z,x,y].join('/')+'.pbf';
}
// Opportunistic fast path. It must never become a new dependency for a map
// tile: on timeout, HTTP failure, old deployment, or bad data, return null.
export function createBuildingBundleLoader({fetcher=globalThis.fetch,origin=globalThis.location?.origin,timeoutMs=900,now=Date.now,cooldownMs=60000}={}){
 let retryAt=0;
 return async(raw,signal)=>{
  const path=buildingBundlePath(raw);
  if(!path||!origin?.startsWith('https://')||/^https:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)||now()<retryAt)return null;
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const controller=new AbortController(),abort=()=>controller.abort();
  signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,timeoutMs);
  try{
   const response=await fetcher(origin+path,{signal:controller.signal,cache:'force-cache'});
   if(!response.ok||response.headers.get('content-type')?.split(';')[0]!==BUILDING_BUNDLE_TYPE)throw Error('Building bundle unavailable');
   const length=response.headers.get('content-length');
   if(length!==null&&Number(length)>BUILDING_BUNDLE_MAX_BYTES)throw Error('Building bundle too large');
   const parts=decodeBuildingBundle(await response.arrayBuffer());
   if(signal?.aborted)throw new DOMException('Aborted','AbortError');
   if(controller.signal.aborted)throw Error('Building bundle timeout');
   return parts;
  }catch(error){if(signal?.aborted)throw new DOMException('Aborted','AbortError');retryAt=now()+cooldownMs;return null;}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 };
}
