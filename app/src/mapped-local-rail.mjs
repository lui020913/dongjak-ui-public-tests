import {mergeOfficialRail} from './rail-official-shapes.js';
import {repairRailDisplayContinuity,roundRailDisplay,straightenSillimTerminalDisplay} from './rail-display-continuity.mjs';
import {stationsGeojson} from './fixed-rail-data.js';
import {completeSillimPath,replaceSillimDisplay} from './sillim-single-alignment.mjs';
export const MAPPED_RAIL_ASSET='/data/transport/seoul-rail-network-single-fa75e12.geojson';
const codes=new Set(['1','2','4','7','9','신림']);
export function mappedLocalRailPaths(data){
 return (data?.features||[]).flatMap(f=>{
  const line=String(f.properties?.line||'').replace(/호선$/,'').replace('신림선','신림');
  const coordinates=f.geometry?.coordinates;
  return codes.has(line)&&f.geometry?.type==='LineString'&&coordinates?.length>=2?[{line,coordinates,origin:'OpenStreetMap_ODbL'}]:[];
 });
}
export async function fetchMappedLocalRailPaths(fetcher=globalThis.fetch){
 const response=await fetcher(MAPPED_RAIL_ASSET,{cache:'force-cache'});if(!response.ok)throw Error('mapped rail '+response.status);
 const paths=mappedLocalRailPaths(await response.json());if(!paths.length)throw Error('mapped rail empty');return paths;
}
export function preferMappedLocalRail(base,mapped=[],remote=[]){
 const official=mergeOfficialRail(base,remote);
 const local=mergeOfficialRail(official.collection,mapped);
 const sillim=completeSillimPath(mapped);
 return {collection:replaceSillimDisplay(local.collection,sillim),lines:[...new Set([...official.lines,...local.lines,...(sillim?['신림']:[])])]};
}
// Noryangjin market frontage: straighten only the local, almost straight mapped
// corridor and its small cartographic gap. Limit displacement to 12m; preserve
// the original survey/source geometry, station data and every other corridor.
export function smoothNoryangjinRailDisplay(collection){
 const west=[126.93633,37.51338],east=[126.94456,37.51375];
 let changed=false;
 const features=(collection?.features||[]).map(f=>{
  const props=f.properties||{};
  if(props.line!=='9호선'||f.geometry?.type!=='LineString'||(props.source!=='OpenStreetMap_ODbL'&&!props.displayGap))return f;
  let local=false;
  const coordinates=f.geometry.coordinates.map(p=>{
   const t=(p[0]-west[0])/(east[0]-west[0]);
   if(t<=0||t>=1)return p;
   const lat=west[1]+t*(east[1]-west[1]),error=(lat-p[1])*111320;
   if(Math.abs(error)>12||Math.abs(error)<.001)return p;
   // Ease onto the shared chord at each end; do not create a new corner.
   const blend=Math.min(1,t/.12,(1-t)/.12);
   local=true;return [p[0],p[1]+(lat-p[1])*blend];
  });
  if(!local)return f;changed=true;return {...f,geometry:{...f.geometry,coordinates}};
 });
 return changed?{...collection,features}:collection;
}
export function displayRailCollection(collection,approximate,{mobile=false}={}){
 // Keep raw track geometry for navigation; display uses a bounded simplification.
 const display=straightenSillimTerminalDisplay(roundRailDisplay(repairRailDisplayContinuity(collection.features.some(f=>f.properties?.line==='7호선'&&f.properties?.schematic===false)?collection:approximate(collection)),stationsGeojson.features),stationsGeojson.features);
 return mobile?smoothNoryangjinRailDisplay(display):display;
}
