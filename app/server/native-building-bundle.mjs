import {partitionBuildingTile,parseRoadTilePath} from './district-road-tile.mjs';
import {encodeBuildingBundle,BUILDING_BUNDLE_TYPE,BUILDING_BUNDLE_MAX_BYTES} from '../src/native-building-bundle.mjs';
// Only canonical OpenFreeMap coordinates; no client-controlled origin or URL.
export async function serveNativeBuildingBundle(request,{fetcher=fetch,cache}={}){
 const url=new URL(request.url);
 const parsed=parseRoadTilePath(url.pathname.replace(/^\/api\/basemap\/building-v1\//,'/api/basemap/tile/'));
 const failure=(status)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
 if(request.method!=='GET'||!url.pathname.startsWith('/api/basemap/building-v1/')||url.search||!parsed)return failure(400);
 const key=new Request(url.origin+url.pathname);
 try{const hit=await cache?.match(key);if(hit)return hit;}catch{}
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
  const upstream=await fetcher(parsed.url,{signal:controller.signal,redirect:'error'});
  if(!upstream.ok||Number(upstream.headers?.get('content-length')||0)>BUILDING_BUNDLE_MAX_BYTES)return failure(502);
  let bytes=new Uint8Array(await upstream.arrayBuffer());
  if(bytes.byteLength>BUILDING_BUNDLE_MAX_BYTES)return failure(502);
  if(bytes[0]===31&&bytes[1]===139)bytes=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  if(bytes.byteLength>BUILDING_BUNDLE_MAX_BYTES)return failure(502);
  const bundle=encodeBuildingBundle(partitionBuildingTile(bytes,5));
  const response=new Response(bundle,{headers:{'Content-Type':BUILDING_BUNDLE_TYPE,'Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
  try{await cache?.put(key,response.clone());}catch{}
  return response;
 }catch{return failure(502);}
 finally{clearTimeout(timer);}
}
