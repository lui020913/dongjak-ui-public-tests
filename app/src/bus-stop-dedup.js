/**
 * Bus stops may be supplied by Seoul ARS, high-zoom OSM and OpenFreeMap tiles.
 * Merge duplicate descriptions of the SAME platform, never distinct ARS
 * boarding points merely because they share a name across the street.
 */
export function busStopMeters(a,b){
  const avg=(Number(a.lat)+Number(b.lat))*Math.PI/360;
  const dx=(Number(a.lng)-Number(b.lng))*111320*Math.cos(avg);
  const dy=(Number(a.lat)-Number(b.lat))*111320;
  return Math.hypot(dx,dy);
}
const placeholder=/^(?:정류장명 미등록|이름 미등록(?: 버스정류장)?|버스정류장)$/;
export function normalizedBusStopName(name){
  const value=String(name||'').normalize('NFKC').replace(/\s+/g,'').replace(/[·.,()（）\[\]\-]/g,'').toLowerCase();
  return placeholder.test(String(name||'').trim())?'':value;
}
function origin(p){
  if(p.source==='seoul-official-bus-stop'||String(p.arsId||'').trim())return 'official';
  if(p.source==='osm-visible-stop'||/^osm-viewport-/.test(String(p.id||'')))return 'osm-viewport';
  if(p.source==='basemap-poi'||/^basemap\//.test(String(p.id||'')))return 'basemap';
  return 'osm';
}
function priority(p){
  return (origin(p)==='official'?100:origin(p)==='osm-viewport'?60:origin(p)==='osm'?50:20)
    +(normalizedBusStopName(p.name)?8:0)+(p.arsId?10:0);
}
export function matchingBusName(a,b){
 const x=normalizedBusStopName(a),y=normalizedBusStopName(b);
 if(!x||!y)return false;
 if(x===y)return true;
 // Native tiles often abbreviate a compound stop name or omit CTS/TV.
 // Never conflate explicit median and curbside stops.
 if(/\(중\)|중앙차로/.test(a)!==/\(중\)|중앙차로/.test(b))return false;
 const clean=n=>n.replace(/cts|tv/g,'');
 const p=clean(x),q=clean(y);
 return p===q||Math.min(p.length,q.length)>=7&&(p.startsWith(q)||q.startsWith(p));
}
export function samePhysicalBusStop(a,b){
  if(!a||!b||a.kind!=='bus'||b.kind!=='bus')return false;
  const idA=String(a.arsId||'').trim(),idB=String(b.arsId||'').trim();
  // Different official identifiers designate distinct boarding platforms.
  if(idA&&idB)return idA===idB;
  if(a.id&&b.id&&a.id===b.id)return true;
  const distance=busStopMeters(a,b);
  if(!Number.isFinite(distance))return false;
  const nameA=normalizedBusStopName(a.name),nameB=normalizedBusStopName(b.name);
  const dirA=String(a.direction||'').trim(),dirB=String(b.direction||'').trim();
  if(dirA&&dirB&&dirA!==dirB)return false;
  if(nameA&&nameB&&!matchingBusName(a.name,b.name))return false;
  // Unnamed records cannot be merged loosely: they may be opposite stops.
  if(!nameA||!nameB)return distance<=8;
  // Two separate OSM/official features from the same feed are normally
  // different stops. Only near-exact geometry can eliminate tile seams.
  if(origin(a)===origin(b))return distance<=5;
  // Two feeds frequently place the same platform a few metres apart.
  return distance<=(idA||idB?65:27);
}
export function deduplicateBusStops(records=[]){
  const sorted=[...records].filter(p=>p?.kind==='bus'&&Number.isFinite(p.lng)&&Number.isFinite(p.lat))
    .sort((a,b)=>priority(b)-priority(a));
  const result=[],cells=new Map();const key=(x,y)=>x+':'+y;
  for(const stop of sorted){const x=Math.floor(stop.lng*1000),y=Math.floor(stop.lat*1000);let duplicate=false;for(let i=x-1;i<=x+1&&!duplicate;i++)for(let j=y-1;j<=y+1&&!duplicate;j++)duplicate=(cells.get(key(i,j))||[]).some(p=>samePhysicalBusStop(p,stop));if(duplicate)continue;result.push(stop);const k=key(x,y);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(stop);}
  return result;
}

export function representedNativeBusStops(native,canonical){
 const cells=new Map(),key=(x,y)=>x+':'+y;for(const p of canonical){const k=key(Math.floor(p.lng*1000),Math.floor(p.lat*1000));if(!cells.has(k))cells.set(k,[]);cells.get(k).push(p);}
 return native.filter(p=>{const x=Math.floor(p.lng*1000),y=Math.floor(p.lat*1000);for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)if((cells.get(key(i,j))||[]).some(q=>samePhysicalBusStop(p,q)))return true;return false;});
}
export const BASEMAP_BUS_FILTER=['any',
  ['==',['get','class'],'bus'],
  ['==',['get','subclass'],'bus_stop'],
  ['==',['get','subclass'],'bus_station']];
/** Tiles have no knowledge of the app's administrative boundary.
 * Apply this to the OSM tile fallback, not just the official GeoJSON source.
 * No boundary => no bus symbols, instead of leaking out-of-district stops.
 */
export function busFilterInsideDistrict(filter,geometry){
  if(!['Polygon','MultiPolygon'].includes(geometry?.type)||!Array.isArray(geometry.coordinates))
    return ['==',1,0];
  return ['all',filter,['within',{type:geometry.type,coordinates:geometry.coordinates}]];
}
function ringAroundStop(stop,radiusMeters=16){
  const dLat=radiusMeters/111320;
  const dLng=radiusMeters/(111320*Math.max(0.25,Math.cos(stop.lat*Math.PI/180)));
  return Array.from({length:13},(_,i)=>{
    const angle=2*Math.PI*i/12;
    return [stop.lng+Math.cos(angle)*dLng,stop.lat+Math.sin(angle)*dLat];
  });
}
/** Hide a tile marker only where the unified GeoJSON already has a stop.
 * Nearby unmatched tile stops remain visible if the official API is missing.
 * The small exclusion radius protects opposite-side boarding platforms.
 */
export function busTileFallbackFilter(stops=[],center=null,{limit=100,radiusMeters=16,allScoped=false}={}){
  if(!allScoped&&(!center||!Number.isFinite(center.lng)||!Number.isFinite(center.lat)))return BASEMAP_BUS_FILTER;
  const valid=stops.filter(p=>p?.kind==='bus'&&Number.isFinite(p.lng)&&Number.isFinite(p.lat));
  // Scoped inventory is stable across camera movement.
  const selected=allScoped?valid.sort((a,b)=>String(a.id).localeCompare(String(b.id))):valid.map(p=>({p,d:busStopMeters(p,center)})).filter(x=>x.d<1250)
    .sort((a,b)=>a.d-b.d).slice(0,limit).map(x=>x.p);
  if(!selected.length)return BASEMAP_BUS_FILTER;
  return ['all',BASEMAP_BUS_FILTER,['!', ['within',{
    type:'MultiPolygon',coordinates:selected.map(p=>[ringAroundStop(p,radiusMeters)])
  }]]];
}

// Safety map context includes nearby stops on either side of the district border.
export const BUS_BORDER_BUFFER_METERS=350;
export function busFilterNearDistrict(filter,geometry){
 if(!['Polygon','MultiPolygon'].includes(geometry?.type)||!Array.isArray(geometry.coordinates))return ['==',1,0];
 return ['all',filter,['any',['within',{type:geometry.type,coordinates:geometry.coordinates}],['<=',['distance',{type:geometry.type,coordinates:geometry.coordinates}],BUS_BORDER_BUFFER_METERS]]];
}

// Raw tile symbols are a startup/failure safety net, never a second renderer
// over the canonical GeoJSON inventory. The latter also receives unmatched POIs.
export function nativeBusFallbackNeeded({cityScope=false,nearbyReady=false,streamReady=false,streamFailed=0,busCells=false}={}){
 return !(!cityScope&&nearbyReady||streamReady&&streamFailed===0&&busCells);
}

// A complete official inventory is the sole marker authority. Name/distance
// heuristics cannot establish that an extra POI is a real boarding platform.
export function selectBusMarkerInventory(official,fallback,coverage){
 return nativeBusFallbackNeeded(coverage)?deduplicateBusStops([...official,...fallback]):deduplicateBusStops(official);
}

export function nativeBusRenderFilter(filter){
 // The old constant comparison is parsed as a legacy property filter by
 // MapLibre; the explicit literal expression is valid and always false.
 return JSON.stringify(filter)==='["==",1,0]'?['==',['literal',1],0]:filter;
}
export function isNativeBusBlockedFilter(filter){
 return JSON.stringify(nativeBusRenderFilter(filter))==='["==",["literal",1],0]';
}
