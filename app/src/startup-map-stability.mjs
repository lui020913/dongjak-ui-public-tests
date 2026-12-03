// Choose one district polygon before publishing any mobile boundary layers.
// A slow preferred request must never overwrite the chosen fallback later.
export const STARTUP_DISTRICT_PREFERENCE_MS=2500;
export async function chooseStartupDistrict(reference,official,{timeoutMs=STARTUP_DISTRICT_PREFERENCE_MS,schedule=setTimeout,cancel=clearTimeout}={}){
  // Attach both rejection handlers immediately, even if the other source wins.
  const fallback=Promise.resolve(reference).then(value=>({value}),error=>({error}));
  const preferred=Promise.resolve(official).then(feature=>feature?.geometry?feature:null,()=>null);
  let timer;
  const feature=await Promise.race([preferred,new Promise(resolve=>{timer=schedule(()=>resolve(null),timeoutMs);})]);
  cancel(timer);
  if(feature)return {feature,features:[feature],source:'sgis-20261001'};
  const result=await fallback;
  if(result.error)throw result.error;
  return {...result.value,source:'reference'};
}
// Only map sources that determine the first visible outline/labels/camera
// are required. Never wait for live transit, news or detailed GIS sheets.
export const STARTUP_DISTRICT_SOURCES=['district-exterior','district-outline','neighbor-district-names'];
export function startupMapSources(map){
  const style=map.getStyle?.()||{};
  const ids=new Set();
  for(const layer of style.layers||[]){
    const id=layer.source,source=style.sources?.[id];
    if(!id||!source)continue;
    if(source.type==='vector'&&['place','transportation','transportation_name','boundary','water','landcover','landuse'].includes(layer['source-layer']))ids.add(id);
    if(source.type==='raster'&&layer.type==='raster')ids.add(id);
  }
  return [...ids,...STARTUP_DISTRICT_SOURCES];
}
export function startupMapSettled(map,sourceIds){
  if(!map||map.isMoving?.())return false;
  try{return sourceIds.every(id=>Boolean(map.getSource?.(id))&&map.isSourceLoaded?.(id)===true);}
  catch{return false;}
}
