import {retainTrackedBusRows,busPassengerDetails,busEtaMinutes} from './tracked-bus-continuity.mjs';
import {liveObservationStore} from './transit-live-context.mjs';
import {busBadgeColor} from './bus-route-colors.mjs';
import {ensureNeutralBusImage,busMapIconProperties,BUS_ICON_SIZE,BUS_ICON_EXPRESSION,LIVE_BUS_MIN_ZOOM,advanceBusObservation,TRACKED_BUS_MIN_ZOOM,TRACKED_BUS_ICON_SIZE} from './live-bus-art.js';
import {visibleBusRoadIndex,busLaneDisplayPoint} from './bus-roadside-placement.mjs';
import {alignBusRouteToRoads} from './bus-route-road-alignment.mjs';
import {createRoadAlignmentWorker} from './road-alignment-worker-client.mjs';
import {indexBusCells,busesInViewport} from './live-bus-stream.js';
import {segmentLearning} from './transit-segment-learning.mjs';
import {makeBusMotion,sampleBusMotion,learnAndPredictBus,busMotionActive} from './live-bus-motion.js';
export const BUS_ROUTE_SOURCE='dj-selected-bus-route';
const CASE=BUS_ROUTE_SOURCE+'-casing',LINE=BUS_ROUTE_SOURCE+'-line';
export const BUS_ROUTE_STOPS=BUS_ROUTE_SOURCE+'-stops',BUS_ROUTE_STOP_NAMES=BUS_ROUTE_SOURCE+'-stop-names';
export const BUS_ROUTE_STOP_ICONS=BUS_ROUTE_SOURCE+'-stop-icons';
export const BASE_BUS_STOP_LAYERS=['transport-bus-stop','dj-transport-bus-pictogram','transport-bus-names','transport-bus-names-close','dj-basemap-bus-pictogram'];
const empty=()=>({type:'FeatureCollection',features:[]});
const VEHICLES=BUS_ROUTE_SOURCE+'-vehicles',VEHICLE_LAYER=VEHICLES+'-icon';
export const SELECTED_BUS_VEHICLE_LAYER=VEHICLE_LAYER;
export const TRACKED_ROUTE_BUS_LAYER=VEHICLE_LAYER+'-tracked';
export const SELECTED_BUS_MIN_ZOOM=15.3;
export const BUS_ROUTE_VEHICLE_REFRESH_MS=15000;
const selectedVehicles=new WeakMap();
export const selectedBusVehicleRoute=map=>selectedVehicles.get(map)||null;
export const BUS_ROUTE_LINE_WIDTH=['interpolate',['linear'],['zoom'],10,1.4,12,2,14,2.8,16,3.5,18,4.5,20,5.5];
const CASING_WIDTH=['interpolate',['linear'],['zoom'],10,2.2,12,3.2,14,4.2,16,5.4,18,6.5,20,7.5];
export function routeVehicleFeatures(rows,routeId,route,color,previous=new Map(),now=Date.now()){
 const seen=new Set(),features=[];
 for(const b of Array.isArray(rows)?rows:[]){
  const coord=[b.longitude,b.latitude],at=Date.parse(b.observedAt||b.receivedAt||'');
  if(String(b.routeId)!==routeId||!b.id||seen.has(b.id)||!coord.every(Number.isFinite)||coord[0]<125||coord[0]>129||coord[1]<36||coord[1]>39||!Number.isFinite(at)||at>now+10000||now-at>150000)continue;
  seen.add(b.id);const prior=previous.get(b.id);
  const observation=advanceBusObservation(prior,{coord,at,routeId});
  const {heading,headingKnown}=observation;
  previous.set(b.id,observation);
  features.push({type:'Feature',properties:{id:String(b.id),routeId,route,color,heading,headingKnown,observedAt:b.observedAt||'',receivedAt:b.receivedAt||'',
    ...(b.trackingMissing?{trackingMissing:true}:{}),...(b.destination?{destination:b.destination}:{}),...(b.vehicleNumber?{vehicleNumber:b.vehicleNumber}:{}),...(b.nextStopId?{nextStopId:b.nextStopId}:{}),...(Number.isFinite(b.nextStopEtaSeconds)?{nextStopEtaSeconds:b.nextStopEtaSeconds}:{}),...(typeof b.atStop==='boolean'?{atStop:b.atStop}:{}),...(Number.isInteger(b.sectionOrder)&&b.sectionOrder>0?{sectionOrder:b.sectionOrder}:{}),...(b.busType?{busType:b.busType}:{}),...(b.congestion?{congestion:b.congestion}:{})},geometry:{type:'Point',coordinates:coord}});
 }
 for(const id of previous.keys())if(!seen.has(id))previous.delete(id);
 return {type:'FeatureCollection',features};
}
export function busRouteColor(type,route=''){
  if(route)return busBadgeColor(route,type);
  return ({'1':'#52B5E5','2':'#4a9c39','3':'#3566c1','4':'#3d9b46','5':'#e5b928','6':'#c63d42','7':'#2b9d65','8':'#3566c1','9':'#3566c1'})[String(type)]||'#267f92';
}
export function createBusRouteOverlay({map,apiBase,fetcher=globalThis.fetch,vehicleFetcher=null,onState=()=>{},workerAlignment=new URLSearchParams(globalThis.location?.search||'').get('thermal-v10')==='road-worker'}){
  let active=null,sequence=0,controller=null,geometry=empty(),vehicles=empty(),vehicleController=null,vehicleTimer=null,lastVehicleRows=[];
  const previousVehicles=new Map(),baseVisibility=new Map(),motions=new Map();
  let motionTimer=null,renderedVehicles=empty(),roadIndex=null,roadIndexAt=0,selectedId=null,vehicleIndex=null,visibleIds=null;
  let alignedGeometry=null,alignedIndex=null,alignmentTimer=null,lastGeometryWrite=null,lastVehicleWrite=null,presentationPaused=false;
  const alignWorker=workerAlignment?createRoadAlignmentWorker():null;
  let roadFeatures=null,pendingAlignment=null;
  const applyAlignment=(result,line,index)=>{alignedIndex=index;alignedGeometry=result.matched?{...geometry,features:geometry.features.map(f=>f===line?{...f,geometry:{...f.geometry,coordinates:result.coordinates}}:f)}:geometry;return alignedGeometry;};
  function displayedGeometry(){
    const line=geometry.features.find(f=>f.geometry.type==='LineString');
    if(!line||!roadIndex?.size)return geometry;
    if(alignedGeometry&&alignedIndex===roadIndex)return alignedGeometry;
    if(alignWorker&&roadFeatures){
      if(!pendingAlignment){
        const index=roadIndex,seq=sequence,sourceGeometry=geometry,b=map.getBounds?.();
        const bounds=[b?.getWest?.(),b?.getEast?.(),b?.getSouth?.(),b?.getNorth?.()];
        const pending=alignWorker.run({features:roadFeatures,coordinates:line.geometry.coordinates,bounds});
        pendingAlignment=pending;
        pending.then(result=>{
          if(pendingAlignment!==pending)return;
          pendingAlignment=null;
          if(seq!==sequence||geometry!==sourceGeometry||roadIndex!==index)return;
          applyAlignment(result??alignBusRouteToRoads(line.geometry.coordinates,index,b),line,index);
          if(mapVisible)writeRouteGeometry();
        });
      }
      return alignedGeometry||geometry;
    }
    return applyAlignment(alignBusRouteToRoads(line.geometry.coordinates,roadIndex,map.getBounds?.()),line,roadIndex);
  }
  function writeRouteGeometry(){
    const source=map.getSource(BUS_ROUTE_SOURCE);if(!source)return;
    const data=mapVisible?displayedGeometry():empty();
    if(lastGeometryWrite?.source===source&&lastGeometryWrite.data===data)return;
    const signature=JSON.stringify(data);
    if(lastGeometryWrite?.source===source&&lastGeometryWrite.signature===signature){lastGeometryWrite.data=data;return;}
    source.setData(data);lastGeometryWrite={source,signature,data};
  }
  function scheduleRouteAlignment(){
    if(!active||active.status!=='shown'||!mapVisible||globalThis.document?.hidden||alignmentTimer!==null||map.isMoving?.())return;
    alignmentTimer=setTimeout(()=>{alignmentTimer=null;if(!active||!mapVisible||map.isMoving?.())return;updateVehicleScope();writeRouteGeometry();},180);
  }
  function updateVehicleScope(){
    if(!roadIndex||Date.now()-roadIndexAt>=1200){roadIndex=visibleBusRoadIndex(map,alignWorker?features=>{roadFeatures=features;}:undefined);roadIndexAt=Date.now();}
    visibleIds=new Set(busesInViewport(vehicleIndex,map.getBounds?.(),selectedId).map(b=>String(b.id)));
  }
  const stopMotion=()=>{if(motionTimer!==null)clearTimeout(motionTimer);motionTimer=null;};
  let mapVisible=true;
  const cache=new Map();
  function draw(){
    try{
      if(!map.getSource(BUS_ROUTE_SOURCE)){
        if(!geometry.features.length)return;
        map.addSource(BUS_ROUTE_SOURCE,{type:'geojson',data:mapVisible?displayedGeometry():empty(),tolerance:0,buffer:128,maxzoom:19});
      }
      const anchor=map.getLayer('transport-bus-stop')?'transport-bus-stop':undefined;
      for(const [id,paint] of [[CASE,{'line-color':'#ffffff','line-width':CASING_WIDTH,'line-opacity':0.8}],[LINE,{'line-color':['get','color'],'line-width':BUS_ROUTE_LINE_WIDTH,'line-opacity':0.92}]]){
        if(!map.getLayer(id))map.addLayer({id,type:'line',source:BUS_ROUTE_SOURCE,filter:['==',['geometry-type'],'LineString'],layout:{'line-join':'round','line-cap':'round'},paint},anchor);
      }
      const filter=['==',['geometry-type'],'Point'];
      const hasStopIcon=Boolean(map.hasImage?.('dj-bus-blue-marker'));
      if(!map.getLayer(BUS_ROUTE_STOPS))map.addLayer({id:BUS_ROUTE_STOPS,type:'circle',source:BUS_ROUTE_SOURCE,filter,minzoom:14.5,...(hasStopIcon?{maxzoom:16.4}:{}),paint:{'circle-radius':['interpolate',['linear'],['zoom'],14.5,2.4,16,3.2,18,4.2,20,4.8],'circle-color':'#fff','circle-stroke-color':['get','color'],'circle-stroke-width':['interpolate',['linear'],['zoom'],14.5,1.4,18,1.8]}});
      if(hasStopIcon&&!map.getLayer(BUS_ROUTE_STOP_ICONS))map.addLayer({id:BUS_ROUTE_STOP_ICONS,type:'symbol',source:BUS_ROUTE_SOURCE,filter,minzoom:16.4,layout:{'icon-image':'dj-bus-blue-marker','icon-size':['interpolate',['linear'],['zoom'],16.4,.262,18.2,.331,20,.393],'icon-anchor':'center','icon-allow-overlap':true,'icon-ignore-placement':true,'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'}});
      if(!map.getLayer(BUS_ROUTE_STOP_NAMES))map.addLayer({id:BUS_ROUTE_STOP_NAMES,type:'symbol',source:BUS_ROUTE_SOURCE,filter,minzoom:16,layout:{'text-field':['get','name'],'text-size':['interpolate',['linear'],['zoom'],16,10,18,11.5],'text-anchor':'top','text-offset':[0,1.15],'text-allow-overlap':false},paint:{'text-color':'#203d32','text-halo-color':'#fff','text-halo-width':1.7}});
      writeRouteGeometry();
      syncStopFilters();drawVehicles();
    }catch{/* a theme style reload will redraw on style.load */}
  }
  function syncStopFilters(){
    if(!map.setLayoutProperty||!map.getLayoutProperty)return;
    const routeOwnsStops=mapVisible&&geometry.features.some(f=>f.geometry.type==='Point');
    for(const id of BASE_BUS_STOP_LAYERS){
      if(!map.getLayer(id))continue;
      const current=map.getLayoutProperty(id,'visibility')||'visible';
      if(routeOwnsStops){
        if(!baseVisibility.has(id))baseVisibility.set(id,current);
        if(current!=='none')map.setLayoutProperty(id,'visibility','none');
      }else if(baseVisibility.has(id)){
        const desired=globalThis.document?.getElementById('app')?.dataset.baseBus==='off'?'none':baseVisibility.get(id);
        if(current!==desired)map.setLayoutProperty(id,'visibility',desired);
        baseVisibility.delete(id);
      }
    }
  }
  function drawVehicles(){
    if(!vehicleFetcher||presentationPaused||globalThis.document?.hidden){stopMotion();return;}
    try{
      if(!map.getSource(VEHICLES)){if(!vehicles.features.length)return;map.addSource(VEHICLES,{type:'geojson',data:mapVisible?vehicles:empty()});}
      const neutral=ensureNeutralBusImage(map);
      if(neutral&&map.getLayer(VEHICLE_LAYER)?.type==='circle')map.removeLayer(VEHICLE_LAYER);
      if(!map.getLayer(VEHICLE_LAYER))map.addLayer(neutral?{id:VEHICLE_LAYER,type:'symbol',source:VEHICLES,minzoom:SELECTED_BUS_MIN_ZOOM,filter:['!=',['get','tracked'],true],layout:{
        'icon-image':BUS_ICON_EXPRESSION,'icon-size':BUS_ICON_SIZE,
        'icon-anchor':'center','icon-rotate':['coalesce',['get','heading'],0],
        'icon-rotation-alignment':'map','icon-pitch-alignment':'map',
        'icon-allow-overlap':true,'icon-ignore-placement':true
      }}:{id:VEHICLE_LAYER,type:'circle',source:VEHICLES,minzoom:SELECTED_BUS_MIN_ZOOM,filter:['!=',['get','tracked'],true],paint:{'circle-color':['get','color'],'circle-radius':5,'circle-stroke-color':'#fff','circle-stroke-width':1.5}});
      if(neutral&&!map.getLayer(TRACKED_ROUTE_BUS_LAYER))map.addLayer({id:TRACKED_ROUTE_BUS_LAYER,type:'symbol',source:VEHICLES,minzoom:TRACKED_BUS_MIN_ZOOM,filter:['==',['get','tracked'],true],layout:{'icon-image':BUS_ICON_EXPRESSION,'icon-size':TRACKED_BUS_ICON_SIZE,'icon-anchor':'center','icon-rotate':['coalesce',['get','heading'],0],'icon-rotation-alignment':'map','icon-pitch-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true}});
      const now=Date.now(),zoom=map.getZoom?.()??20,near=zoom>=SELECTED_BUS_MIN_ZOOM,show=mapVisible&&(near||selectedId&&zoom>=TRACKED_BUS_MIN_ZOOM);
      const decorated={...vehicles,features:show?vehicles.features.filter(f=>now-Date.parse(f.properties.observedAt||f.properties.receivedAt)<=150000&&(f.properties.id===selectedId||near&&(!visibleIds||visibleIds.has(f.properties.id)))).map(f=>{
        const motion=motions.get(f.properties.id),sample=motion?sampleBusMotion(motion,now):null;
        const coords=sample?.coordinates??f.geometry.coordinates;
        const road=motion?.match?null:roadIndex?.matchVehicle(coords,sample?.headingKnown?sample.heading:null,38);
        const p={...f.properties,...busPassengerDetails(f.properties,cache.get(active?.id),motion,sample),tracked:f.properties.id===selectedId,mode:'bus',name:f.properties.route,vehicleLabel:f.properties.vehicleNumber||'',heading:sample?.headingKnown?sample.heading:f.properties.headingKnown?f.properties.heading:road?.heading??sample?.heading??f.properties.heading,headingKnown:Boolean(sample?.headingKnown||f.properties.headingKnown||road?.headingKnown),accuracyText:f.properties.trackingMissing?'실시간 위치 갱신 대기 · 마지막 관측 기반':sample?.estimated?(motion?.prediction?.source==='learned-section'?'학습된 정류장 간 소요시간 기반 이동 추정':'이전 실측 GPS 기반 이동 추정 · 다음 정류장 이내'):motion?.match||road?'실측 GPS · 노선 및 도로 보정':'버스 위치 API 좌표'};
        p.etaMinutes=busEtaMinutes(p,cache.get(active?.id),motion,sample,coords,now,segmentLearning);
        return {...f,geometry:{...f.geometry,coordinates:busLaneDisplayPoint(road?.point??coords,p.heading,p.headingKnown,roadIndex,motion?.atStop===true||f.properties.atStop===true)},properties:{...p,...busMapIconProperties(map,f.properties.route,active?.routeType,p.headingKnown)}};
      }):[]};
      const source=map.getSource(VEHICLES),signature=JSON.stringify(decorated);
      renderedVehicles=decorated;
      if(lastVehicleWrite?.source!==source||lastVehicleWrite.signature!==signature){source.setData(decorated);lastVehicleWrite={source,signature};map.fire?.('dongjak:selected-bus-frame',{collection:decorated});}
      stopMotion();if(show&&!globalThis.document?.hidden&&decorated.features.some(f=>busMotionActive(motions.get(f.properties.id),now)))motionTimer=setTimeout(drawVehicles,64);
    }catch{}
  }
  function updateVehicleState(status,code=null){if(active){active={...active,vehicleStatus:status,vehicleError:code,vehicleCount:vehicles.features.length};onState(active);}}
  const observationOrigin={};
  function applyVehicleRows(rows,id){
      lastVehicleRows=retainTrackedBusRows(rows,lastVehicleRows,selectedId,id);
      vehicles=routeVehicleFeatures(lastVehicleRows,id,active.route,active.color,previousVehicles);
      const route=cache.get(id),now=Date.now(),ids=new Set();
      vehicleIndex=indexBusCells(vehicles.features.map(f=>({id:f.properties.id,longitude:f.geometry.coordinates[0],latitude:f.geometry.coordinates[1]})));updateVehicleScope();
      for(const f of vehicles.features){const key=f.properties.id;ids.add(key);const prior=motions.get(key),at=Date.parse(f.properties.observedAt||f.properties.receivedAt);if(prior&&at<=prior.observedAt&&prior.route===route)continue;const m=makeBusMotion(prior,f.geometry.coordinates,route,{...f.properties,roadIndex},now,Math.min(12000,Math.max(4000,(at-(prior?.observedAt??at))*.65)));motions.set(key,{...learnAndPredictBus(m,prior,at,prior?.observedAt,key,f.properties.observedAt),observedAt:at,route});}
      for(const key of motions.keys())if(!ids.has(key))motions.delete(key);
      if(mapVisible&&vehicles.features.length)selectedVehicles.set(map,id);else selectedVehicles.delete(map);
      drawVehicles();updateVehicleState(vehicles.features.length?'live':'empty');
  }
  const unsubscribeObservations=liveObservationStore.subscribe(record=>{if(record.origin!==observationOrigin&&record.mode==='bus'&&active?.status==='shown'&&active.id===record.scope&&!globalThis.document?.hidden)applyVehicleRows(record.rows,active.id);});
  async function refreshVehicles(){
    if(!vehicleFetcher||!active||active.status!=='shown'||vehicleController||globalThis.document?.hidden)return;
    const id=active.id,seq=sequence,ac=new AbortController();vehicleController=ac;
    const timeout=setTimeout(()=>ac.abort(),27000);
    try{
      const res=await vehicleFetcher(apiBase+'/live-vehicles?'+new URLSearchParams({modes:'bus',routeId:id}),{signal:ac.signal});
      const body=await res.json();
      if(seq!==sequence)return;if(ac.signal.aborted)throw Error('vehicle request timeout');
      if(!res.ok||body.ok!==true||!Array.isArray(body.bus)){const err=Error('vehicle feed unavailable');err.code=body.code;throw err;}
      const canonical=liveObservationStore.accept(body,{routeId:id,origin:observationOrigin});
      applyVehicleRows(canonical.bus,id);
    }catch(error){if(seq===sequence){applyVehicleRows([],id);updateVehicleState('error',error.code);}}
    finally{clearTimeout(timeout);if(vehicleController===ac)vehicleController=null;}
  }
  function startVehiclePoll(){
    if(!vehicleFetcher)return;
    void refreshVehicles();vehicleTimer=setInterval(()=>void refreshVehicles(),BUS_ROUTE_VEHICLE_REFRESH_MS);
  }
  const onVisibility=()=>{if(globalThis.document?.hidden)stopMotion();else{drawVehicles();void refreshVehicles();}};
  function setPresentationPaused(value){const next=Boolean(value);if(next===presentationPaused)return;presentationPaused=next;if(next)stopMotion();else drawVehicles();}
  const onCovered=e=>setPresentationPaused(e.detail?.covered===true);
  globalThis.window?.addEventListener?.('dongjak:composer-map-covered',onCovered);
  globalThis.document?.addEventListener?.('visibilitychange',onVisibility);
  const onStyle=()=>{baseVisibility.clear();roadIndex=null;alignedIndex=null;lastGeometryWrite=null;lastVehicleWrite=null;draw();drawVehicles();scheduleRouteAlignment();};
  const onZoomEnd=()=>{if(active){updateVehicleScope();writeRouteGeometry();drawVehicles();scheduleRouteAlignment();}};
  const onMoveEnd=e=>{if(active&&(e?.originalEvent||Date.now()-roadIndexAt>=1200)){updateVehicleScope();writeRouteGeometry();drawVehicles();scheduleRouteAlignment();}};
  const onVehicleClick=e=>{if(!mapVisible||!map.getLayer(VEHICLE_LAYER))return;const hit=map.queryRenderedFeatures?.(e.point,{layers:[VEHICLE_LAYER,TRACKED_ROUTE_BUS_LAYER].filter(id=>map.getLayer(id))})?.[0];const f=hit&&renderedVehicles.features.find(x=>x.properties.id===hit.properties.id);if(f){selectedId=f.properties.id;map.fire?.('dongjak:selected-bus-click',{info:{...f.properties,coordinates:f.geometry.coordinates}});}};
  map.on?.('zoomend',onZoomEnd);map.on?.('moveend',onMoveEnd);map.on?.('click',VEHICLE_LAYER,onVehicleClick);map.on?.('click',TRACKED_ROUTE_BUS_LAYER,onVehicleClick);
  const onSelection=e=>{if(e?.selectedRoute&&e.id)selectedId=e.id;else selectedId=null;drawVehicles();};map.on?.('dongjak:bus-selection-change',onSelection);
  const onIdle=()=>{syncStopFilters();if(active&&!roadIndex?.size)scheduleRouteAlignment();};
  map.on?.('idle',onIdle);
  map.on?.('style.load',onStyle);
  function clear(){
    sequence++;pendingAlignment=null;alignWorker?.cancel();roadFeatures=null;if(alignmentTimer!==null)clearTimeout(alignmentTimer);alignmentTimer=null;alignedGeometry=null;alignedIndex=null;controller?.abort();controller=null;vehicleController?.abort();vehicleController=null;if(vehicleTimer!==null)clearInterval(vehicleTimer);vehicleTimer=null;active=null;geometry=empty();vehicles=empty();lastVehicleRows=[];previousVehicles.clear();motions.clear();stopMotion();selectedId=null;vehicleIndex=null;visibleIds=null;roadIndex=null;selectedVehicles.delete(map);syncStopFilters();draw();drawVehicles();onState(null);
  }
  async function select({routeId,route,routeType}){
    const id=String(routeId||'');
    if(!/^\d{5,15}$/.test(id))return;
    if(active?.id===id)return; // Explicit clear or another route changes the selection.
    clear();
    const seq=sequence;
    active={id,route,status:'loading'};onState(active);
    const ac=new AbortController();controller=ac;
    const timer=setTimeout(()=>ac.abort(),18000);
    try{
      let coordinates=cache.get(id)?.coordinates,routeStops=cache.get(id)?.stops||[];
      if(!coordinates||Date.now()-cache.get(id).at>3600000){
        const response=await fetcher(apiBase+'/bus/route-path?'+new URLSearchParams({routeId:id}),{signal:ac.signal});
        const data=await response.json();
        if(!response.ok){const error=new Error('route unavailable');error.code=data.code;throw error;}
        if(data.routeId!==id||!Array.isArray(data.coordinates)||data.coordinates.length<2||
          data.coordinates.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw new Error('invalid route');
        coordinates=data.coordinates;
        routeStops=Array.isArray(data.stops)?data.stops.filter(s=>s&&typeof s.name==='string'&&Number.isFinite(s.lng)&&Number.isFinite(s.lat)&&s.lng>=124&&s.lng<=132&&s.lat>=33&&s.lat<=39):[];
        if(cache.size>=40)cache.delete(cache.keys().next().value);
        cache.set(id,{routeId:id,coordinates,stops:routeStops,at:Date.now()});
      }
      if(seq!==sequence)return;
      const color=busRouteColor(routeType,route);
      geometry={type:'FeatureCollection',features:[{type:'Feature',properties:{routeId:id,color},geometry:{type:'LineString',coordinates}},...routeStops.map(s=>({type:'Feature',properties:{routeId:id,color,name:s.name,seq:s.seq,arsId:s.arsId},geometry:{type:'Point',coordinates:[s.lng,s.lat]}}))]};
      updateVehicleScope();draw();active={id,route,routeType,color,status:'shown',stopCount:routeStops.length,vehicleStatus:vehicleFetcher?'loading':'off',vehicleCount:0};onState(active);startVehiclePoll();scheduleRouteAlignment();
    }catch(error){
      if(seq!==sequence)return;
      active=null;onState({id,route,status:'error',code:error?.code||'ROUTE_PATH_UPSTREAM'});
    }finally{clearTimeout(timer);if(controller===ac)controller=null;}
  }
  return {select,clear,refreshVehicles,setPresentationPaused,setMapVisible(value){mapVisible=Boolean(value);if(mapVisible&&active&&vehicles.features.length)selectedVehicles.set(map,active.id);else selectedVehicles.delete(map);syncStopFilters();draw();drawVehicles();},getActive:()=>active,
    hasVisibleRouteStops:()=>mapVisible&&geometry.features.some(f=>f.geometry.type==='Point'),
    getRouteStops:()=>active?.status==='shown'?(cache.get(active.id)?.stops||[]):[],
    getRouteVehicles:()=>vehicles.features.map(f=>({...f.properties,longitude:f.geometry.coordinates[0],latitude:f.geometry.coordinates[1]})),
    getRouteCoordinates:()=>geometry.features.find(feature=>feature.geometry?.type==='LineString')?.geometry?.coordinates||[],
    destroy(){unsubscribeObservations();clear();alignWorker?.destroy();map.off?.('style.load',onStyle);map.off?.('idle',onIdle);map.off?.('zoomend',onZoomEnd);map.off?.('moveend',onMoveEnd);map.off?.('click',VEHICLE_LAYER,onVehicleClick);map.off?.('click',TRACKED_ROUTE_BUS_LAYER,onVehicleClick);map.off?.('dongjak:bus-selection-change',onSelection);globalThis.document?.removeEventListener?.('visibilitychange',onVisibility);globalThis.window?.removeEventListener?.('dongjak:composer-map-covered',onCovered);}};
}
