import {makeRouteIndex,splitRoute} from './navigation-geometry.js';

const cache=new WeakMap();
const collection=features=>({type:'FeatureCollection',features});

export function unknownPriRoute(coords){
  return collection(coords?.length>=2?[{type:'Feature',properties:{tone:'unknown',color:'#8c969c',observed:false},geometry:{type:'LineString',coordinates:coords}}]:[]);
}

// PRI features follow the actual router geometry in traversal order. Cache
// distances once, then trim by cumulative progress (including repeated roads).
export function remainingPriRoute(measured,remainingCoords,progress=0,routeTotal=0){
  if(!measured?.features?.length)return unknownPriRoute(remainingCoords);
  if(routeTotal>0&&progress>=routeTotal)return collection([]);
  if(!(progress>0))return measured;
  let indexed=cache.get(measured);
  if(!indexed){
    let total=0;
    const spans=measured.features.filter(f=>f.geometry?.type==='LineString'&&f.geometry.coordinates.length>=2).map(feature=>{
      const index=makeRouteIndex(feature.geometry.coordinates);
      const start=total;total+=index.total;
      return {feature,index,start,end:total};
    });
    indexed={spans,total};cache.set(measured,indexed);
  }
  // Subdivision of a long router edge can slightly change its geodesic
  // distance. Keep the endpoint aligned with the native navigation index.
  const p=routeTotal>0?progress/routeTotal*indexed.total:progress;
  const features=[];
  for(const {feature,index,start,end} of indexed.spans){
    if(end<=p)continue;
    if(start>=p){features.push(feature);continue;}
    const {remaining}=splitRoute(index,p-start);
    features.push({...feature,geometry:{...feature.geometry,coordinates:remaining}});
  }
  return collection(features);
}

// A single repeating sprite, not a per-segment DOM or map-layer overlay.
// 16x16 at 2x gives a crisp 8px repeat with a light diagonal on gray.
export function priUnknownHatchImage(){
  const size=16,data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const stripe=(x+y)%size<4;
    const i=(y*size+x)*4;
    data.set(stripe?[245,247,248,255]:[133,148,157,255],i);
  }
  return {width:size,height:size,data};
}
