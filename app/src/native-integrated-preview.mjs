import {Capacitor,registerPlugin} from '@capacitor/core';
const PROD='https://dongjak-walk-safety-preview.pages.dev';
const native=registerPlugin('NativeIntegratedPreview');
const relative=value=>typeof value==='string'&&value.startsWith('/')?PROD+value:value;
export function normalizeNativeSnapshot(input){
 const style=JSON.parse(JSON.stringify(input));
 const sources=style.sources||{};
 // A Native renderer does not need the five separate JS partition sources.
 // Merge disjoint stages back into the same unpartitioned native vector tile.
 for(const id of Object.keys(sources))if(/^dj-native-building-stream-[1-4]$/.test(id))delete sources[id];
 style.layers=(style.layers||[]).filter(layer=>!/^dj-native-building-stream-[1-4]$/.test(layer.source||''));
 for(const [id,source] of Object.entries(sources)){
  if(typeof source.url==='string')source.url=relative(source.url);
  if(typeof source.data==='string')source.data=relative(source.data);
  if(Array.isArray(source.tiles))source.tiles=source.tiles.map(tile=>{
   if(tile.startsWith('dj-local-terrain://'))return tile.replace('dj-local-terrain://','https://s3.amazonaws.com/elevation-tiles-prod/terrarium/');
   if(tile.startsWith('dj-building://'))return tile.slice('dj-building://'.length).replace(/[?&]dj-building-stage=\d+/g,'');
   if(tile.startsWith('dj-reduced://'))return tile.slice('dj-reduced://'.length);
   const mode=/[?&]dj-road-mode=(reduced|full)/.exec(tile);
   if(mode){const raw=tile.replace(/[?&]dj-road-mode=(?:reduced|full)/g,'');if(mode[1]==='reduced'&&raw.startsWith('https://tiles.openfreemap.org/'))return PROD+'/api/basemap/tile/'+raw.slice('https://tiles.openfreemap.org/'.length);return raw;}
   return relative(tile);
  });
 }
 // OpenFreeMap provides individual font stacks; the browser's composed
 // fallback stack can request nonexistent PBF files on Android. Preserve
 // label text and font weight; Android generates Korean/CJK locally.
 for(const layer of style.layers||[]){
  const font=layer.layout?.['text-font'];
  if(layer.type==='symbol'&&Array.isArray(font)&&font.length&&font.every(f=>typeof f==='string')){
   layer.layout['text-font']=[font[0]];
  }
 }
 if(typeof style.glyphs==='string')style.glyphs=relative(style.glyphs);
 if(typeof style.sprite==='string')style.sprite=relative(style.sprite);
 // Default Mercator needs no projection member in the Android style format.
 if(style.projection?.type==='mercator')delete style.projection;
 delete style.center;delete style.zoom;delete style.bearing;delete style.pitch;
 return style;
}
// Canonical object ordering avoids full reloads for equivalent styles.
 // Array order is significant: layers, expressions and coordinates retain it.
export function stableNativeSignature(value){
 if(Array.isArray(value))return '['+value.map(stableNativeSignature).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+stableNativeSignature(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
// GeoJSON payload changes alone must not reset the Native style or base tiles.
export function splitNativeSnapshot(input){
 const style=normalizeNativeSnapshot(input),data={};
 for(const [id,source] of Object.entries(style.sources||{})){
  if(source.type==='geojson'&&source.data&&typeof source.data==='object'){
   data[id]=JSON.stringify(source.data);
   source.data={type:'FeatureCollection',features:[]};
  }
 }
 return {style,signature:stableNativeSignature(style),data};
}
export function changedNativeGeoJson(previous,next){
 return Object.fromEntries(Object.entries(next).filter(([id,value])=>previous[id]!==value));
}
// GL's isStyleLoaded() also reflects outstanding source work. A busy
// transport/terrain source must not indefinitely block Native bootstrap.
export function nativeSnapshotReady(style){
 return style?.version===8&&Array.isArray(style.layers)&&style.layers.length>0&&style.sources&&Object.keys(style.sources).length>0;
}
// Never replace the complete Dongjak map with an early generic basemap.
export function nativeDongjakReady(style){
 if(!nativeSnapshotReady(style))return false;
 const ids=new Set(style.layers.map(layer=>layer.id));
 return Boolean(style.sources['district-outline']&&style.sources['walking-route']&&style.sources['registered-points']&&ids.has('district-border')&&ids.has('walking-route-line'));
}
function customImages(map){
 const result=[];
 for(const id of map.listImages?.()||[]){
  try{
   const image=map.getImage?.(id),data=image?.data;
   // Runtime markers are small. Do not resend entire base sprite sheets.
   if(!data?.data||!data.width||!data.height||data.width*data.height>262144)continue;
   const canvas=document.createElement('canvas');canvas.width=data.width;canvas.height=data.height;
   const ctx=canvas.getContext('2d');const raw=new Uint8ClampedArray(data.data);
   if(raw.length!==data.width*data.height*4)continue;
   ctx.putImageData(new ImageData(raw,data.width,data.height),0,0);
   result.push({id,png:canvas.toDataURL('image/png').split(',')[1],sdf:Boolean(image.sdf)});
  }catch{}
 }
 return result.sort((a,b)=>a.id.localeCompare(b.id));
}
export function installNativeIntegratedPreview({map,app}){
 if(Capacitor.getPlatform()!=='android'||!Capacitor.isPluginAvailable('NativeIntegratedPreview'))return;
 let requested=true,active=false,dirty=true,timer=null,busy=false,last='',previousData={},lastImages='',generation=0,queuedCamera=false,cameraBusy=false,cameraPending=false,direct=false,directRequested=false,hasReady=false,lastStructural=0,structuralFirst=0,structuralCandidate='',structuralChanged=0;
 const tag=document.createElement('button');tag.type='button';tag.textContent='Native 실험 준비 중';
 tag.setAttribute('aria-label','Native 실험 렌더러 전환');
 Object.assign(tag.style,{position:'fixed',top:'calc(env(safe-area-inset-top) + 112px)',left:'50%',transform:'translateX(-50%)',zIndex:'2100',padding:'5px 9px',borderRadius:'12px',background:'#fff',color:'#173b30',border:'1px solid #c7d8d1',fontSize:'11px',fontWeight:'700'});
 document.body.append(tag);
 const directButton=tag.cloneNode();directButton.textContent='Native 직접 조작';directButton.setAttribute('aria-label','Native 지도 직접 조작 비교');directButton.style.top='calc(env(safe-area-inset-top) + 143px)';directButton.hidden=true;document.body.append(directButton);
 const css=document.createElement('style');css.textContent='html.dj-native-preview,html.dj-native-preview body,html.dj-native-preview #app,html.dj-native-preview #map,html.dj-native-preview #map .maplibregl-canvas-container{background:transparent!important}html.dj-native-preview #map canvas.maplibregl-canvas{opacity:0!important}';document.head.append(css);
 const visibleOverlay=id=>{
  const e=document.getElementById(id);
  if(!e||e.hidden||!e.getClientRects().length)return false;
  const s=getComputedStyle(e);return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0.01;
 };
 const onboardingVisible=()=>visibleOverlay('dj860-onboarding');
 const startupVisible=()=>visibleOverlay('map-startup-overlay');
 const mapElement=map.getContainer();
 // Map wrappers can paint opaque backgrounds even if #map is transparent.
 // Only the ancestors of the map are cleared, never unrelated UI cards.
 for(let e=mapElement;e&&e!==document.documentElement;e=e.parentElement)e.classList.add('dj-native-map-ancestor');
 css.textContent+='html.dj-native-preview .dj-native-map-ancestor{background-color:transparent!important;background-image:none!important}';
 // Theme CSS uses repeated ID selectors with !important. A normal
 // transparent class cannot win that cascade. Save and restore only the
 // inline declarations owned by this experimental compositor.
 const ownedBackgrounds=new Map();
 function clearMapBackgrounds(){
  const nodes=[document.documentElement,document.body,app,mapElement,map.getCanvasContainer?.(),map.getCanvas?.()].filter(Boolean);
  for(const e of new Set(nodes)){
   if(!ownedBackgrounds.has(e))ownedBackgrounds.set(e,['background-color','background-image'].map(p=>[p,e.style.getPropertyValue(p),e.style.getPropertyPriority(p)]));
   e.style.setProperty('background-color','transparent','important');
   e.style.setProperty('background-image','none','important');
  }
 }
 function restoreMapBackgrounds(){
  for(const [e,props] of ownedBackgrounds)for(const [p,v,priority] of props){if(v)e.style.setProperty(p,v,priority);else e.style.removeProperty(p);}
  ownedBackgrounds.clear();
 }
 css.textContent+='html.dj-native-preview body #app#app#app#app#app#app#app#app#app#app#app #map::before,html.dj-native-preview body #app#app#app#app#app#app#app#app#app#app#app #map::after{background:transparent!important;background-image:none!important;box-shadow:none!important}';
 let bootDeadline=Date.now()+120000;
 const camera=()=>{const p=map.getCenter();return {lng:p.lng,lat:p.lat,zoom:map.getZoom(),pitch:map.getPitch(),bearing:map.getBearing()};};
 const revealWeb=()=>{active=false;directButton.hidden=!hasReady;document.documentElement.classList.remove('dj-native-preview');restoreMapBackgrounds();};
 const hide=()=>{generation++;hasReady=false;directRequested=false;directButton.disabled=false;directButton.textContent='Native 직접 조작';revealWeb();last='';previousData={};lastImages='';lastStructural=0;structuralFirst=0;structuralCandidate='';structuralChanged=0;void native.hide().catch(()=>{});};
 function schedule(){if(!requested||direct||directRequested||timer!==null)return;timer=setTimeout(()=>{timer=null;void flush();},900);}
 async function flush(){
  if(!requested||direct||directRequested||busy||!dirty)return;
  const style=map.getStyle?.();
  // Do not mirror the emergency OSM raster: it is a degraded recovery
  // path, not the intended Native vector map. Preserve the WebGL recovery.
  if(app.dataset.djBasemapSource==='emergency-osm'||style?.sources?.['osm-emergency']){
   requested=false;hide();tag.textContent='GL 임시지도 · Native 재시도';tag.dataset.nativePhase='fallback';tag.dataset.nativeError='정상 벡터 지도 연결 실패';return;
  }
  const waiting=onboardingVisible()?'onboarding':startupVisible()?'startup-overlay':app.dataset.tab&&app.dataset.tab!=='map'?'map-tab':map.isMoving?.()?'camera-moving':!nativeDongjakReady(style)?'dongjak-layers-missing':null;
  if(waiting){
   tag.dataset.nativePhase=waiting;
   if(!hasReady&&waiting==='dongjak-layers-missing'&&Date.now()>bootDeadline){requested=false;hide();tag.textContent='GL · Native 재시도';tag.dataset.nativeError='동작구 필수 레이어 준비 지연';return;}
   schedule();return;
  }
  const token=generation;dirty=false;busy=true;
  try{
   if(!active)tag.dataset.nativePhase='serialize-style';
   const snapshot=splitNativeSnapshot(style);
   const images=customImages(map),imageSignature=JSON.stringify(images);
   if(snapshot.signature===last&&active&&imageSignature===lastImages){
    structuralFirst=0;structuralCandidate='';structuralChanged=0;
    const changed=changedNativeGeoJson(previousData,snapshot.data);
    if(Object.keys(changed).length){
     await native.updateSources({sources:changed});
     if(token===generation&&requested)previousData=snapshot.data;
    }
    return;
   }
   // Coalesce transient startup and style mutations, but bound waiting.
   // The current Native frame stays visible while the replacement renders.
   if(active){
    const now=Date.now(),candidate=snapshot.signature+'|'+imageSignature;
    if(!structuralFirst)structuralFirst=now;
    if(structuralCandidate!==candidate){structuralCandidate=candidate;structuralChanged=now;}
    if(now-lastStructural<2000||(now-structuralChanged<1400&&now-structuralFirst<5500)){
     dirty=true;return;
    }
   }
   for(const [id,value] of Object.entries(snapshot.data))snapshot.style.sources[id].data=JSON.parse(value);
   if(!active){tag.textContent='Native 레이어 동기화 중';tag.dataset.nativePhase='native-loading';}
   else{tag.dataset.nativePhase='native-refresh';}
   await native.show({style:JSON.stringify(snapshot.style),images,...camera()});
   if(token!==generation||!requested)return;
   last=snapshot.signature;previousData=snapshot.data;lastImages=imageSignature;lastStructural=Date.now();structuralFirst=0;structuralCandidate='';structuralChanged=0;
   const first=!active;
   document.documentElement.classList.add('dj-native-preview');clearMapBackgrounds();
   if(first){
    tag.dataset.nativePhase='verify-composite';
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const surfaces=[document.documentElement,document.body,app,mapElement,map.getCanvasContainer?.()].filter(Boolean);
    if(surfaces.some(e=>getComputedStyle(e).backgroundColor!=='rgba(0, 0, 0, 0)'&&getComputedStyle(e).backgroundColor!=='transparent'))throw Error('Native compositor background remains opaque');
    await native.checkComposite();
    if(token!==generation||!requested)return;
   }
   active=true;hasReady=true;tag.dataset.nativePhase='ready';delete tag.dataset.nativeError;
   tag.textContent='Native 실험 · GL 전환';directButton.hidden=false;move();
  }catch(error){if(token===generation){requested=false;hide();tag.textContent='GL 복귀 · Native 재시도';tag.title=String(error?.message||error);tag.dataset.nativeError=tag.title;tag.dataset.nativePhase='fallback';console.warn('[Native experiment]',error);}}
  finally{busy=false;if(directRequested)void enterDirect();else if(requested&&dirty)schedule();}
 }
 function move(){
  if(!requested||direct||directRequested||(!active&&!busy))return;
  cameraPending=true;
  if(queuedCamera||cameraBusy)return;
  queuedCamera=true;
  requestAnimationFrame(async()=>{
   queuedCamera=false;if(!requested||direct||directRequested||(!active&&!busy))return;
   cameraPending=false;cameraBusy=true;
   try{await native.camera(camera());}catch{}finally{
    cameraBusy=false;if(directRequested)void enterDirect();else if(cameraPending)move();
   }
  });
 }
 const mark=()=>{dirty=true;schedule();};
 map.on('styledata',mark);map.on('sourcedata',mark);map.on('idle',schedule);map.on('move',move);
 map.on('moveend',()=>{if(directRequested)void enterDirect();else{move();schedule();}});
 async function enterDirect(){
  if(!requested||!directRequested||direct||busy||cameraBusy||map.isMoving?.())return;
  if(!active){directRequested=false;directButton.disabled=false;directButton.textContent='Native 직접 조작';schedule();return;}
  directRequested=false;direct=true;directButton.textContent='Native 직접 조작 중';
  try{
   const p=await native.direct(camera());
   if(p&&Number.isFinite(p.lng)&&Number.isFinite(p.lat))map.jumpTo({center:[p.lng,p.lat],zoom:p.zoom,pitch:p.pitch,bearing:p.bearing});
  }catch(error){directButton.title=String(error?.message||error);console.warn('[Native direct comparison]',error);}
  finally{direct=false;directButton.disabled=false;directButton.textContent='Native 직접 조작';dirty=true;move();schedule();}
 }
 directButton.addEventListener('click',()=>{
  if(!requested||!hasReady||direct||directRequested)return;
  // User intent takes priority over the next snapshot, even if a current
  // style or camera call is still in flight. Never silently drop the click.
  directRequested=true;directButton.disabled=true;directButton.textContent='Native 조작 준비 중';
  if(timer!==null){clearTimeout(timer);timer=null;}
  void enterDirect();
 });
 tag.addEventListener('click',()=>{requested=!requested;if(!requested){hide();tag.textContent='GL · Native 실험';}else{dirty=true;bootDeadline=Date.now()+120000;tag.textContent='Native 실험 준비 중';schedule();}});
 // Keep GL functional and preserve all current application UI behavior.
 // This is a compatibility mirror, not a single-renderer FPS benchmark.
 schedule();
}
