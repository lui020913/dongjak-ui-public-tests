import {prioritizeTrackedRoute,retainTrackedBusRows,retainTrackedMetroRows,busPassengerDetails,busEtaMinutes} from '../../tracked-bus-continuity.mjs';
import {plannedBusFeatures,plannedMetroRows,createPlannedMetroLoader,PLAN_NOTICE} from './planned-transit.mjs';
import {metroToFeatures} from './normalize.js';
import {segmentLearning,transitResumeCache} from '../../transit-segment-learning.mjs';
import {learnMetroObservations} from './normalize.js';
import {startupBusFeed,startupSnapshotFeed,transitSnapshotUrl} from './startup-feed.mjs';
import {liveBusContext,decorateContextBus,resolveContextBus,liveObservationStore} from '../../transit-live-context.mjs';
import {isMetroDailyQuota,isMixedMetroQuota,metroQuotaRetryMs,METRO_QUOTA_NOTICE} from './quota-state.js';
/** MapLibre real-time vehicle overlay. Isolated GeoJSON sources and layers; no GPS permission. */
import {payloadToCollection,LINE_COLORS} from './normalize.js';
import {loadTrainAtlas} from './train-atlas.js';
import {ensureNeutralBusImage,busMapIconProperties,busArtCategory,busArtColor,BUS_ICON_SIZE,BUS_ICON_EXPRESSION,updateBusObservations,LIVE_BUS_MIN_ZOOM,TRACKED_BUS_MIN_ZOOM,TRACKED_BUS_ICON_SIZE} from '../../live-bus-art.js';
import {createBusRouteCache,makeBusMotion,sampleBusMotion,learnAndPredictBus,busMotionActive} from '../../live-bus-motion.js';
import {indexBusCells,busesInViewport} from '../../live-bus-stream.js';
import {visibleBusRoadIndex,matchBusDisplayRoad,busLaneDisplayPoint} from '../../bus-roadside-placement.mjs';
import {selectedBusVehicleRoute,SELECTED_BUS_VEHICLE_LAYER,TRACKED_ROUTE_BUS_LAYER} from '../../bus-route-overlay.js';
import {haversineMeters,getVisualRailPaths} from './geometry.js';
import {TRAIN_ICON_SIZE_STOPS,trainLaneOffset,trainLaneOffsetExpression} from './train-lanes.js';
import {TRAIN_BEAM_LAYER,trainBeamImageId,ensureTrainBeamImages} from './train-beams.js';
import {nextVehicleRenderDelay} from './demand-render.mjs';
import {createIndependentVehicles} from './independent-vehicles.mjs';
export const LIVE_SOURCE='dongjak-live-vehicles-v827';
export const LIVE_METRO_LAYER='dongjak-live-metro-v827';
export const LIVE_BUS_LAYER='dongjak-live-bus-v827';
export const TRACKED_BUS_LAYER='dongjak-live-bus-tracked';
const empty=()=>({type:'FeatureCollection',features:[]});
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const sameValue=(a,b)=>a===b||(Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]));
// Stable top-level IDs let MapLibre update only changed objects; keep properties.id for existing UI.
export function vehicleSourceDiff(before,after){
  const old=new Map(before.features.map(f=>[f.id??f.properties.id,f]));
  const add=[],update=[];
  for(const f of after.features){
    const id=f.id??f.properties.id,prior=old.get(id);
    if(!prior){add.push(f);continue;}
    old.delete(id);
    const change={id},a=prior.properties,b=f.properties;
    if(!sameValue(prior.geometry.coordinates,f.geometry.coordinates))change.newGeometry=f.geometry;
    const removeProperties=Object.keys(a).filter(k=>a[k]!==undefined&&b[k]===undefined);
    const addOrUpdateProperties=Object.keys(b).filter(k=>b[k]!==undefined&&!sameValue(a[k],b[k])).map(key=>({key,value:b[key]}));
    if(removeProperties.length)change.removeProperties=removeProperties;
    if(addOrUpdateProperties.length)change.addOrUpdateProperties=addOrUpdateProperties;
    if(Object.keys(change).length>1)update.push(change);
  }
  return {remove:[...old.keys()],add,update};
}
const diffHasChanges=d=>d.remove.length||d.add.length||d.update.length;
// Padded geographic viewport avoids popping markers during a quick pan; fail open for unavailable bounds.
export function vehicleViewportContains(bounds,coords,selected=false,margin=0){
  if(selected||!bounds)return true;
  const w=bounds.getWest?.(),e=bounds.getEast?.(),s=bounds.getSouth?.(),n=bounds.getNorth?.();
  if(![w,e,s,n,...coords].every(Number.isFinite)||e<w||n<s)return true;
  const dx=Math.max(.004,(e-w)*.3)+margin,dy=Math.max(.003,(n-s)*.3)+margin;
  return coords[0]>=w-dx&&coords[0]<=e+dx&&coords[1]>=s-dy&&coords[1]<=n+dy;
}
// Local user-supplied train atlas, preserving the established directional image keys.
const trainImageId=(line,facing='right',lit=true)=>'dj-live-train-'+line+(facing==='left'?'-left':'')+(lit?'':'-unlit');
// A fixed-size top-view vehicle follows the local screen-space track tangent.
// Mirrored rasters keep the existing stable facing contract at vertical bends.
function screenTangent(map,props){
  if(!props?.headingKnown)return null;
  const a=[props.headingFromLng,props.headingFromLat],b=[props.headingToLng,props.headingToLat];
  if(![...a,...b].every(Number.isFinite))return null;
  let dx=(b[0]-a[0])*Math.cos(a[1]*Math.PI/180),dy=-(b[1]-a[1]);
  try{if(typeof map?.project==='function'){
    const p=map.project(a),q=map.project(b);
    if([p?.x,p?.y,q?.x,q?.y].every(Number.isFinite)){dx=q.x-p.x;dy=q.y-p.y;}
  }}catch{}
  return Math.hypot(dx,dy)>0?{dx,dy}:null;
}
export function trainFacing(map,props,previous=null){
  const v=screenTangent(map,props);if(!v)return null;
  if(Math.abs(v.dx)<=Math.hypot(v.dx,v.dy)*.08){
    if(previous==='left'||previous==='right')return previous;
    return v.dy>0?'left':'right';
  }
  return v.dx<0?'left':'right';
}
export function trainRotation(map,props,facing='right',previous=0){
  const v=screenTangent(map,props);if(!v)return Number.isFinite(previous)?previous:0;
  const angle=Math.atan2(v.dy,v.dx)*180/Math.PI-(facing==='left'?180:0);
  return ((angle+180)%360+360)%360-180;
}
export function trainIconImage(color,doc=globalThis.document,facing='right'){
  const canvas=doc?.createElement?.('canvas');if(!canvas)return null;
  const size=96;canvas.width=size;canvas.height=size;const ctx=canvas.getContext?.('2d');if(!ctx)return null;
  ctx.scale(3,3);ctx.clearRect(0,0,32,32);
  // Reference-inspired three-quarter side view: long carriage, shallow roof,
  // a single row of side glazing, and a compact transverse front windshield.
  const contour=()=>{ctx.beginPath();ctx.moveTo(4.2,10.3);ctx.lineTo(24.2,10.3);ctx.bezierCurveTo(28.4,10.3,30.0,12.2,30.0,15.7);ctx.bezierCurveTo(30.0,19.4,27.8,21.7,24.0,21.7);ctx.lineTo(4.2,21.7);ctx.quadraticCurveTo(1.5,21.7,1.5,18.9);ctx.lineTo(1.5,13.0);ctx.quadraticCurveTo(1.5,10.3,4.2,10.3);ctx.closePath();};
  ctx.save();ctx.shadowColor='rgba(30,45,55,.25)';ctx.shadowBlur=1.1;ctx.shadowOffsetY=.65;contour();ctx.fillStyle='#65717b';ctx.fill();ctx.restore();
  contour();ctx.fillStyle='#fafcfd';ctx.fill();
  ctx.save();contour();ctx.clip();
  // The visible side is narrow, as in the supplied perspective, with a soft crease.
  ctx.beginPath();ctx.moveTo(1.5,17.1);ctx.lineTo(24.0,17.1);ctx.quadraticCurveTo(27.5,17.1,30.0,15.8);ctx.lineTo(30.0,22.0);ctx.lineTo(1.5,22.0);ctx.closePath();ctx.fillStyle='#e7ebee';ctx.fill();
  // One clean route stripe wraps around the carriage, without a route badge.
  ctx.beginPath();ctx.moveTo(13.5,10.1);ctx.lineTo(17.1,10.1);ctx.quadraticCurveTo(17.8,14.0,17.2,17.1);ctx.lineTo(16.8,22.0);ctx.lineTo(13.2,22.0);ctx.lineTo(13.6,17.1);ctx.quadraticCurveTo(14.1,14.0,13.5,10.1);ctx.closePath();ctx.fillStyle=color;ctx.fill();
  // Side-window quadrilaterals follow the actual side plane, not the roof.
  for(const [x,w] of [[3.5,4.0],[8.3,3.9],[18.5,3.8],[23.0,2.7]]){
    ctx.beginPath();ctx.moveTo(x+.55,17.8);ctx.lineTo(x+w,17.8);
    ctx.quadraticCurveTo(x+w+.15,17.8,x+w-.1,18.3);
    ctx.lineTo(x+w-.65,19.9);ctx.lineTo(x,19.9);
    ctx.quadraticCurveTo(x-.2,19.9,x,19.5);ctx.lineTo(x+.55,17.8);ctx.closePath();
    ctx.fillStyle='#28343c';ctx.fill();
  }
  // Short transverse glass tucked into the tapered end cap; a thin white
  // perimeter separates it from both the roof and the passenger windows.
  ctx.beginPath();ctx.moveTo(26.0,11.9);
  ctx.bezierCurveTo(27.35,12.15,28.45,13.3,28.65,14.6);
  ctx.quadraticCurveTo(29.0,16.25,28.15,17.7);
  ctx.lineTo(26.65,18.25);ctx.quadraticCurveTo(26.1,18.4,26.25,17.65);
  ctx.quadraticCurveTo(26.9,15.0,25.45,12.55);
  ctx.quadraticCurveTo(25.2,11.9,26.0,11.9);ctx.closePath();ctx.fillStyle='#202b33';ctx.fill();
  ctx.restore();
  contour();ctx.strokeStyle='#b6c1c7';ctx.lineWidth=.30;ctx.stroke();
  const image=ctx.getImageData(0,0,size,size);const data=new Uint8Array(image.data);
  if(facing==='left'){
    const mirrored=new Uint8Array(data.length);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const offset=(y*size+x)*4;mirrored.set(data.subarray(offset,offset+4),(y*size+size-1-x)*4);
    }
    return {width:size,height:size,data:mirrored};
  }
  return {width:size,height:size,data};
}
export function ensureTrainImages(map,atlas=null,replace=false,doc=globalThis.document){
  if(typeof map.addImage!=='function'||typeof map.hasImage!=='function')return false;
  try{for(const [line,color] of Object.entries({...LINE_COLORS,unknown:'#596c75'})){
    for(const facing of ['right','left']){
      const sprite=atlas?.get(line+':'+facing);
      if([true,false].every(lit=>map.hasImage(trainImageId(line,facing,lit)))&&!(replace&&sprite))continue;
      const base=sprite??trainIconImage(color,doc,facing);if(!base)return false;
      for(const lit of [true,false]){
        const id=trainImageId(line,facing,lit),image=base;
        if(map.hasImage(id)){if(replace&&sprite){if(typeof map.updateImage!=='function')return false;map.updateImage(id,image);}continue;}
        map.addImage(id,image,{pixelRatio:3});
      }
    }
  }return true;}catch{return false;}
}
/** A repeated provider update of the SAME event must not reset simulated motion. */
export function preserveMetroEvents(newItems,oldItems=[]){
  const previous=new Map(oldItems.map(x=>[`${x.id}/${x.station}/${x.status}/${x.direction}`,x]));
  return newItems.map(x=>{
    const key=`${x.id}/${x.station}/${x.status}/${x.direction}`;
    const same=previous.get(key);
    return {...x,eventAt:same?.eventAt || x.eventAt || x.observedAt};
  });
}
export function attachLiveTransitOverlay(map,opts={}){
  if(!map||typeof map.addSource!=='function'||typeof map.getSource!=='function')throw new TypeError('MapLibre instance needed');
  let payload=null,display=empty(),previous=new Map(),busObservations=new Map(),lastUpdate=0;
  const observationOrigin={},scopes={bus:new Set(),metro:new Set()};let unsubscribeObservations=null;let resumeGeneration=0;const liveFeedGeneration={bus:0,metro:0};
  const metroMotionState=new Map();
  const busMotions=new Map(),routeCache=createBusRouteCache(opts.routeFetcher??(typeof window!=='undefined'?globalThis.fetch:null),opts.busRouteEndpoint);
  let busIndex=null,streamRows=[],roadIndex=null,busPoll=0,lastRoadIndexAt=0,lastBusFetchAt=0,lastMetroFetchAt=0;
  let trackedSnapshotPoll=0,trackedSnapshotRequest=null;
  let rendering=0,poll=0,started=false,destroyed=false,request=null,renderPending=false,renderGeneration=0;const pendingModes=new Set();
  let wasBelowVisibleZoom=false,incrementalDisabled=false,presentationPaused=false;
  let visible={metro:true,bus:true},metroQuotaUntil=0,busQuotaUntil=0,startupBusUntil=0;
  const startupBusActive=(now=Date.now())=>opts.startupBusPlanning===true&&visible.bus&&!lastBusFetchAt&&now<startupBusUntil;
  const beginStartupBus=()=>{if(opts.startupBusPlanning===true&&visible.bus&&!lastBusFetchAt)startupBusUntil=Date.now()+30000;};
  const plannedLoader=typeof opts.getVehicles!=='function'&&opts.streamBuses&&typeof window!=='undefined'?createPlannedMetroLoader():null;
  const plannedActive=()=>visible.metro&&quotaActive()||visible.bus&&(busQuotaUntil>Date.now()||startupBusActive()&&routeCache.all().length>0);
  function ensurePlannedMetro(){if(plannedLoader&&visible.metro&&metroZoomReady()&&quotaActive())void plannedLoader.load(opts.stationLines).then(()=>{if(started&&!destroyed)wakeRender();});}
  const quotaActive=()=>metroQuotaUntil>Date.now();
  let trainAtlas=null,atlasState=typeof map.addImage==='function'&&typeof map.hasImage==='function'?'pending':'unavailable',atlasRequested=false,atlasApplied=false,lastAttachAttempt=0;
  const minimumZoom=Number(opts.minZoom??13.2),metroMinZoom=Number(opts.metroMinZoom??minimumZoom),busMinZoom=Math.max(minimumZoom,LIVE_BUS_MIN_ZOOM);
  const busZoomReady=()=>typeof map.getZoom!=='function'||map.getZoom()>=busMinZoom;
  const trackedBusId=()=>{const id=opts.getSelectedVehicleId?.();return id&&(opts.getTrackedBusRoute?.()||busIndex?.byId.has(String(id))||busMotions.has(String(id)))?String(id):null;};
  const trackedZoomReady=()=>!!trackedBusId()&&(typeof map.getZoom!=='function'||map.getZoom()>=TRACKED_BUS_MIN_ZOOM);
  const busFeedReady=()=>busZoomReady()||trackedZoomReady();
  // Avoid spending the limited public metro quota on invisible trains.
  const metroZoomReady=()=>typeof map.getZoom!=='function'||map.getZoom()>=metroMinZoom;
  const belowVisibleZoom=()=>typeof map.getZoom==='function'&&map.getZoom()<Math.min(visible.metro?metroMinZoom:Infinity,visible.bus?(trackedBusId()?TRACKED_BUS_MIN_ZOOM:busMinZoom):Infinity);
  const pageHidden=()=>typeof document!=='undefined'&&document.visibilityState==='hidden';
  let lastMetroZoomReady=metroZoomReady(),lastBusZoomReady=busZoomReady();
  function reportArtwork(value){const node=map.getContainer?.();if(node?.dataset)node.dataset.djLiveTrainArtwork=value;}
  const pollMs=clamp(Number(opts.intervalMs??25000),20000,120000);
  const frameMs=clamp(Number(opts.renderIntervalMs??16),8,2000);
  const transitionMs=clamp(Number(opts.transitionMs??2200),0,6000);
  const staleMs=clamp(Number(opts.maxAgeMs??90000),15000,180000);
  const emit=typeof opts.onStatus==='function'?opts.onStatus:()=>{};
  const safeWithin=(p,prop)=>typeof opts.withinDistrict!=='function'||opts.withinDistrict(p,prop);
  const normOpts={...opts,withinDistrict:safeWithin,maxAgeMs:staleMs,segmentLearning};
  const labEvent=name=>{if(opts.renderDiagnostics)map.fire?.('dongjak:lab-vehicle-'+name);};
  const independent=opts.independentRender?createIndependentVehicles(map,{metroMinZoom,busMinZoom,trainSprite:p=>trainAtlas?.get(p.line+':'+(p.trainFacing==='left'?'left':'right'))??trainIconImage(LINE_COLORS[p.line]||'#596c75',globalThis.document,p.trainFacing==='left'?'left':'right')}):null;
  let independentActive=false,independentAtlas=null;
  function attachLayers(){
    if(destroyed||!started||!map.isStyleLoaded?.())return;
    lastAttachAttempt=Date.now();
    if(!map.getSource(LIVE_SOURCE))map.addSource(LIVE_SOURCE,{type:'geojson',data:empty()});
    const common={'circle-stroke-color':'#ffffff','circle-stroke-width':2.1,'circle-opacity':['case',['==',['get','planned'],true],.45,.98]};
    // Never delay the layer while the artwork downloads. Install recognizable fallback icons first.
    let trainImages=ensureTrainImages(map,trainAtlas,!!trainAtlas&&!atlasApplied,opts.trainIconDocument??globalThis.document);
    if(trainImages&&trainAtlas)atlasApplied=true;
    let beamImages=false;
    try{beamImages=trainImages&&ensureTrainBeamImages(map);}catch{beamImages=false;}
    if(!trainImages&&map.getLayer(LIVE_METRO_LAYER)?.type==='symbol')trainImages=true;
    if(trainImages&&map.getLayer(LIVE_METRO_LAYER)?.type==='circle')map.removeLayer(LIVE_METRO_LAYER);
    if(!map.getLayer(LIVE_METRO_LAYER))map.addLayer(trainImages?{id:LIVE_METRO_LAYER,type:'symbol',source:LIVE_SOURCE,minzoom:metroMinZoom,
      filter:['==',['get','mode'],'metro'],layout:{'icon-image':['coalesce',['get','trainIcon'],trainImageId('unknown','right',false)],
        'icon-size':['interpolate',['linear'],['zoom'],...TRAIN_ICON_SIZE_STOPS],
        'icon-offset':trainLaneOffsetExpression(),
        'icon-allow-overlap':true,'icon-ignore-placement':true,'icon-anchor':'center','icon-rotation-alignment':'viewport','icon-pitch-alignment':'viewport','icon-rotate':['coalesce',['get','trainRotation'],0]},paint:{'icon-opacity':['case',['==',['get','planned'],true],.45,1]}}:
      {id:LIVE_METRO_LAYER,type:'circle',source:LIVE_SOURCE,minzoom:metroMinZoom,filter:['==',['get','mode'],'metro'],paint:{...common,'circle-color':['get','color'],
        'circle-radius':['interpolate',['linear'],['zoom'],11,6,13.2,7.5,15.5,10,18,12.8]}});
    // Put one soft radial light pool BELOW the unchanged train artwork.
    // Both layers share zoom, rotation and lane offsets.
    if(beamImages&&map.getLayer(LIVE_METRO_LAYER)?.type==='symbol'&&!map.getLayer(TRAIN_BEAM_LAYER)){
      map.addLayer({id:TRAIN_BEAM_LAYER,type:'symbol',source:LIVE_SOURCE,minzoom:metroMinZoom,
        filter:['all',['==',['get','mode'],'metro'],['==',['get','headingKnown'],true],['!=',['get','planned'],true]],
        layout:{'icon-image':['get','trainBeam'],
          'icon-size':['interpolate',['linear'],['zoom'],...TRAIN_ICON_SIZE_STOPS],
          'icon-offset':trainLaneOffsetExpression(),
          'icon-allow-overlap':true,'icon-ignore-placement':true,'icon-anchor':'center',
          'icon-rotation-alignment':'viewport','icon-pitch-alignment':'viewport',
          'icon-rotate':['coalesce',['get','trainRotation'],0]},
        paint:{'icon-opacity':['interpolate',['linear'],['zoom'],11,.75,13.2,.9,15.5,1,18,1,22,1]}
      },LIVE_METRO_LAYER);
    }
    const busArt=ensureNeutralBusImage(map);
    if(busArt&&map.getLayer(LIVE_BUS_LAYER)?.type==='circle')map.removeLayer(LIVE_BUS_LAYER);
    if(!map.getLayer(LIVE_BUS_LAYER))map.addLayer(busArt?{id:LIVE_BUS_LAYER,type:'symbol',source:LIVE_SOURCE,minzoom:busMinZoom,
      filter:['all',['==',['get','mode'],'bus'],['!=',['get','tracked'],true]],layout:{'icon-image':BUS_ICON_EXPRESSION,'icon-size':BUS_ICON_SIZE,
        'icon-anchor':'center','icon-rotate':['coalesce',['get','heading'],0],'icon-rotation-alignment':'map','icon-pitch-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true},paint:{'icon-opacity':['case',['==',['get','planned'],true],.45,1]}}:
      {id:LIVE_BUS_LAYER,type:'circle',source:LIVE_SOURCE,minzoom:busMinZoom,filter:['all',['==',['get','mode'],'bus'],['!=',['get','tracked'],true]],paint:{...common,'circle-color':['get','color'],'circle-radius':6}});
    if(busArt&&!map.getLayer(TRACKED_BUS_LAYER))map.addLayer({id:TRACKED_BUS_LAYER,type:'symbol',source:LIVE_SOURCE,minzoom:TRACKED_BUS_MIN_ZOOM,filter:['all',['==',['get','mode'],'bus'],['==',['get','tracked'],true]],layout:{'icon-image':BUS_ICON_EXPRESSION,'icon-size':TRACKED_BUS_ICON_SIZE,'icon-anchor':'center','icon-rotate':['coalesce',['get','heading'],0],'icon-rotation-alignment':'map','icon-pitch-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true}});
    reportArtwork(atlasApplied?'atlas':trainImages?'fallback':'circle');
    map.getSource(LIVE_SOURCE)?.setData?.(independentActive?empty():display);
  }
  function updateBusMotion(rows,now){
    const ids=new Set();
    for(const b of rows||[]){
      const id=String(b.id),coord=[Number(b.longitude),Number(b.latitude)];if(!b.id||!coord.every(Number.isFinite))continue;ids.add(id);
      const observation=busObservations.get(id),route=routeCache.get(b.routeId)||opts.busRoutes?.[String(b.routeId)];
      const prior=busMotions.get(id),props={...b,...observation,roadIndex};
      const target=observation?.coord??coord;
      const at=observation?.at??Date.parse(b.observedAt||b.receivedAt||'');
      if(prior&&at<=prior.observedAt&&prior.route===route){if(!route&&/^\d{5,15}$/.test(String(b.routeId??'')))requestBusRoute(b,id,target,props,at);continue;}
      const m=makeBusMotion(prior,target,route,props,now,opts.streamBuses?Math.min(25000,Math.max(8000,(at-(prior?.observedAt??at))*.95)):4000);
      busMotions.set(id,{...(opts.streamBuses?learnAndPredictBus(m,prior,at,prior?.observedAt,id,b.observedAt,segmentLearning,{startupAverage:startupBusActive(now)&&b.resumedObservation===true}):m),observedAt:at,route,previousObservation:prior&&at>prior.observedAt?{observedCoord:prior.observedCoord,observedAt:prior.observedAt,match:prior.match}:prior?.previousObservation});
      if(!route&&/^\d{5,15}$/.test(String(b.routeId??'')))requestBusRoute(b,id,target,props,at);
    }
    // Viewport changes only affect drawing. Keep genuine observation/motion state
    // for offscreen vehicles; evict only absent/stale feed rows or oldest offscreen entries.
    if(opts.streamBuses){
      const current=new Set((payload?.bus||rows||[]).filter(b=>{const at=Date.parse(b.observedAt||b.receivedAt||'');return Number.isFinite(at)&&now-at<=Math.min(staleMs,150000);}).map(b=>String(b.id)));
      for(const id of busMotions.keys())if(!current.has(id))busMotions.delete(id);
      if(busMotions.size>512)for(const id of busMotions.keys()){if(busMotions.size<=512)break;if(!ids.has(id)&&id!==trackedBusId())busMotions.delete(id);}
    }else for(const id of busMotions.keys())if(!ids.has(id))busMotions.delete(id);
  }
  const pendingBusRoutes=new Map();
  function requestBusRoute(b,id,target,props,at){
    if(pendingBusRoutes.get(id)===b)return;
    pendingBusRoutes.set(id,b);
    void routeCache.load(b.routeId).then(loaded=>{
      if(!loaded||!started||destroyed)return;
      if(loaded.schedule)decorateContextBus({routeId:String(b.routeId),routeName:loaded.schedule.routeName,routeType:loaded.schedule.routeType});
      if(!payload?.bus?.includes(b)){wakeRender();return;}
      const old=busMotions.get(id);if(old&&old.observedAt===at){const m=makeBusMotion(old,target,loaded,{...props,roadIndex},Date.now(),8000);const history=old.previousObservation;const baseline=history?{...old,...history,from:null,along:false,duration:0,prediction:null,roadPrediction:null,target:history.observedCoord}:old;busMotions.set(id,{...learnAndPredictBus(m,baseline,at,history?.observedAt??old.observedAt,id,b.observedAt,segmentLearning,{startupAverage:startupBusActive()&&b.resumedObservation===true}),observedAt:at,route:loaded,previousObservation:history});}wakeRender();
    }).finally(()=>{if(pendingBusRoutes.get(id)===b)pendingBusRoutes.delete(id);});
  }
  function updateBusStream(reindex=false){
    if(!opts.streamBuses)return;
    if(reindex&&busZoomReady()&&(!roadIndex||Date.now()-lastRoadIndexAt>=1200)){roadIndex=visibleBusRoadIndex(map);lastRoadIndexAt=Date.now();}
    const tracked=trackedBusId();
    streamRows=visible.bus?(busZoomReady()?busesInViewport(busIndex,map.getBounds?.(),tracked):trackedZoomReady()?[busIndex?.byId.get(tracked)].filter(Boolean):[]):[];
    // Finish already requested route geometry even if the map zooms out.
    // Only a feed change or overlay stop cancels irrelevant pending work.
    routeCache.retain((payload?.bus||[]).map(b=>b.routeId));
    updateBusMotion(streamRows,Date.now());
  }
  function calculate(now,includeOffscreen=false){
    labEvent('calculate');
    const liveFresh=payload&&now-lastUpdate<=staleMs;
    if(!liveFresh&&!plannedActive())return empty();
    const collection=payloadToCollection({metro:liveFresh&&visible.metro&&!quotaActive()?payload.metro:[],bus:liveFresh&&visible.bus?(opts.streamBuses&&!includeOffscreen?streamRows:payload.bus):[]},{...normOpts,metroMotionState:includeOffscreen?null:metroMotionState,renderedRailPaths:visible.metro?getVisualRailPaths(map):null},now);
    if(visible.metro&&quotaActive()&&(includeOffscreen||metroZoomReady()))collection.features.push(...metroToFeatures(plannedMetroRows(plannedLoader?.get()||[],opts.stationLines,segmentLearning,now),opts.stationLines,now,staleMs,getVisualRailPaths(map),segmentLearning));
    if(visible.bus&&(busQuotaUntil>now||startupBusActive(now))&&(includeOffscreen||busZoomReady())){
      const actualRoutes=new Set(collection.features.filter(f=>f.properties.mode==='bus').map(f=>String(f.properties.routeId)));
      if(liveFresh&&opts.startupBusPlanning===true)for(const b of payload?.bus||[])actualRoutes.add(String(b.routeId));
      collection.features.push(...plannedBusFeatures(routeCache.all(),segmentLearning,now,{startupAverage:startupBusActive(now)&&busQuotaUntil<=now}).filter(f=>!actualRoutes.has(String(f.properties.routeId))));
    }
    const bounds=opts.cullViewport&&!includeOffscreen?map.getBounds?.():null;
    const selected=opts.getSelectedVehicleId?.();
    const filtered=[],priorById=new Map(display.features.map(f=>[f.properties.id,f.properties]));
    for(const f of collection.features){
      if(!visible[f.properties.mode])continue;
      if(f.properties.mode==='bus'&&!includeOffscreen&&!busZoomReady()&&!(trackedZoomReady()&&f.properties.id===trackedBusId()))continue;
      if(f.properties.mode==='bus'&&f.properties.routeId&&f.properties.routeId===selectedBusVehicleRoute(map))continue;
      const motion=f.properties.mode==='bus'?busMotions.get(f.properties.id):null;
      const sampled=motion?sampleBusMotion(motion,now):null;
      let coords=sampled?.coordinates??f.geometry.coordinates;
      const earlier=previous.get(f.properties.id),isSelected=f.properties.id===selected||f.properties.mode==='bus'&&f.properties.id===trackedBusId();
      const transitionVisible=f.properties.mode==='bus'&&earlier&&now-lastUpdate<transitionMs&&vehicleViewportContains(bounds,earlier);
      // 0.001 degree exceeds the maximum 38m road snap in both axes. Only reject points guaranteed to remain outside the existing padded viewport.
      if(f.properties.mode==='bus'&&!vehicleViewportContains(bounds,coords,isSelected,.001)&&!transitionVisible)continue;
      const roadHeading=sampled?.headingKnown?sampled.heading:motion?.headingKnown?motion.heading:null;
      const road=f.properties.mode==='bus'&&!f.properties.planned&&opts.streamBuses&&!includeOffscreen
        ?matchBusDisplayRoad(roadIndex,coords,roadHeading):null;
      if(road)coords=road.point;
      if(!vehicleViewportContains(bounds,coords,isSelected)&&!transitionVisible)continue;
      if(f.properties.mode==='metro'){
        const prior=priorById.get(f.properties.id);
        const facing=trainFacing(map,f.properties,prior?.trainFacing);
        f.properties.trainFacing=facing||'unknown';
        f.properties.trainBeam=facing&&f.properties.headingKnown?trainBeamImageId(facing):'';
        f.properties.trainRotation=trainRotation(map,f.properties,facing||'right',prior?.trainRotation);
        f.properties.trainLaneOffset=trainLaneOffset(f.properties.line,facing,f.properties.headingKnown);
        f.properties.trainIcon=trainImageId(Object.hasOwn(LINE_COLORS,f.properties.line)?f.properties.line:'unknown',facing||'right',Boolean(facing&&f.properties.headingKnown));
      }
      if(f.properties.mode==='bus'){
        const observation=busObservations.get(f.properties.id);
        const axis=road?.heading??sampled?.heading??observation?.heading??f.properties.heading??priorById.get(f.properties.id)?.heading??0;
         const reference=sampled?.heading??priorById.get(f.properties.id)?.heading;
         f.properties.heading=road&&!road.headingKnown&&Number.isFinite(reference)&&Math.abs(((axis-reference+540)%360)-180)>90?(axis+180)%360:axis;
        f.properties.headingKnown=Boolean(sampled?.headingKnown||observation?.headingKnown||road?.headingKnown||f.properties.headingKnown);
        f.properties.tracked=f.properties.id===trackedBusId();
        if(!f.properties.planned){const route=routeCache.get(f.properties.routeId)||opts.busRoutes?.[String(f.properties.routeId)];Object.assign(f.properties,busPassengerDetails(f.properties,route,motion,sampled));f.properties.etaMinutes=busEtaMinutes(f.properties,route,motion,sampled,coords,now,segmentLearning);}
        if(sampled?.estimated||motion?.match||road){f.properties.accuracy='map-matched';f.properties.accuracyText=sampled?.estimated?(motion?.prediction?.source==='learned-section'?'학습된 정류장 간 소요시간 기반 이동 추정':motion?.prediction?.source==='city-average'?'서울시 평균 통행속도 기반 위치 추정':'이전 실측 GPS 기반 이동 추정 · 다음 정류장 이내'):'실측 GPS · 노선 및 도로 보정';}
        if(!f.properties.planned){const route=routeCache.get(f.properties.routeId)||opts.busRoutes?.[String(f.properties.routeId)];const meta=resolveContextBus({routeId:f.properties.routeId,routeName:f.properties.name==='버스'?route?.schedule?.routeName:f.properties.name,routeType:f.properties.routeType||route?.schedule?.routeType});
          if(meta.routeName&&meta.routeName!==f.properties.routeId)f.properties.name=meta.routeName;
          if(meta.routeType)f.properties.routeType=meta.routeType;
          f.properties.color=busArtColor(busArtCategory(f.properties.name,f.properties.routeType));}
        Object.assign(f.properties,busMapIconProperties(map,f.properties.name,f.properties.routeType,f.properties.headingKnown));
      }
      // Straight-line smoothing stays bus-only; metro coordinates are on the displayed track already.
      if(f.properties.mode==='bus'&&!motion&&earlier&&transitionMs>0&&now-lastUpdate<transitionMs&&haversineMeters(earlier,coords)<250){
        const frac=clamp((now-lastUpdate)/transitionMs,0,1);
        coords=[earlier[0]+(coords[0]-earlier[0])*frac,earlier[1]+(coords[1]-earlier[1])*frac];
      }
      if(f.properties.planned){f.properties.accuracy='estimated';f.properties.accuracyText=PLAN_NOTICE;}
      if(f.properties.resumedObservation)f.properties.accuracyText='최근 관측값 기반 추정 · 새 위치 조회 중';
      if(f.properties.trackingMissing)f.properties.accuracyText='실시간 위치 갱신 대기 · 마지막 관측 기반';
      if(f.properties.mode==='bus'&&!f.properties.planned)coords=busLaneDisplayPoint(coords,f.properties.heading,f.properties.headingKnown,roadIndex,motion?.atStop===true||f.properties.atStop===true);
      if(!safeWithin(coords,f.properties))continue;
      filtered.push({...f,id:f.properties.id,geometry:{...f.geometry,coordinates:coords}});
    }
    return {type:'FeatureCollection',features:filtered};
  }
  let renderingSync=false;
  function render(force=false){if(presentationPaused||renderingSync)return;renderingSync=true;try{renderFrame(force);}finally{renderingSync=false;}}
  function renderFrame(force=false){
    const now=Date.now();
    // The interval itself provides throttling; avoid skipping a frame due to timer jitter.
    if(!force&&typeof document!=='undefined'&&document.visibilityState==='hidden')return;
    // Recover missing layers even for stationary trains / unchanged data, before the equality shortcut.
    if(started&&now-lastAttachAttempt>=300&&(!map.getSource(LIVE_SOURCE)||!map.getLayer(LIVE_METRO_LAYER)||!map.getLayer(LIVE_BUS_LAYER)||(trainAtlas&&!atlasApplied)))onStyle();
    const below=belowVisibleZoom();
    // Keep the last source snapshot for zoom transitions, but do not recalculate invisible vehicles every frame.
    if(below&&(!wasBelowVisibleZoom||force))opts.onVehiclesRendered?.(empty());
    wasBelowVisibleZoom=below;
    if(!force&&(below||renderPending||!payload&&!plannedActive()&&!display.features.length))return;
    const next=calculate(now),diff=vehicleSourceDiff(display,next);
    const wasIndependent=independentActive;
    independentActive=Boolean(independent?.draw(next,independentAtlas!==trainAtlas));independentAtlas=trainAtlas;
    if(independentActive){
      display=next;if(!wasIndependent){labEvent('write');map.getSource(LIVE_SOURCE)?.setData?.(empty());}
      if(!below&&(force||diffHasChanges(diff)))opts.onVehiclesRendered?.(display);
      return;
    }
    if(wasIndependent)force=true;
    if(!force&&!diffHasChanges(diff))return;
    display=next;
    try{
      const needsAttach=started&&(!map.getSource(LIVE_SOURCE)||!map.getLayer(LIVE_METRO_LAYER)||!map.getLayer(LIVE_BUS_LAYER));
      if(needsAttach)attachLayers();
      const source=map.getSource(LIVE_SOURCE);if(!source)return;
      const generation=++renderGeneration;
      // Forced snapshots (feed/mode/style changes) keep the existing full replacement contract.
      const incremental=!force&&!needsAttach&&!incrementalDisabled&&typeof source.updateData==='function';
      let result;labEvent('write');
      if(incremental){
        try{result=source.updateData(diff);}catch{incrementalDisabled=true;result=source.setData(display);}
      }else result=source.setData(display);
      if(result&&typeof result.then==='function'){
        renderPending=true;
        Promise.resolve(result).catch(async error=>{
          if(!incremental||generation!==renderGeneration||!started||map.getSource(LIVE_SOURCE)!==source)return;
          incrementalDisabled=true;
          try{await source.setData(display);}catch(e){emit({status:'render_error',error:String(e.message||e)});}
        }).finally(()=>{if(generation===renderGeneration)renderPending=false;});
      }else renderPending=false;
      if(!below)opts.onVehiclesRendered?.(display);
    }catch(e){emit({status:'render_error',error:String(e.message||e)});}
  }
  async function refresh(onlyMode,{initialBus=false}={}){
    if(!started||destroyed||(typeof document!=='undefined'&&document.visibilityState==='hidden'))return;
    if(request){if(opts.streamBuses&&onlyMode)pendingModes.add(onlyMode);return;}
    if(!visible.metro&&!visible.bus)return;
    const modes=Object.keys(visible).filter(k=>(!onlyMode||k===onlyMode)&&visible[k]&&(k!=='metro'||(!quotaActive()&&metroZoomReady()))&&(k!=='bus'||busQuotaUntil<=Date.now()&&(!opts.streamBuses||busFeedReady()||initialBus)));
    if(!modes.length){
      if(visible.metro&&quotaActive()){ensurePlannedMetro();emit({status:'quota',error:METRO_QUOTA_NOTICE,quotaUntil:metroQuotaUntil});}
      else if(visible.metro&&!metroZoomReady())emit({status:'zoom',minimum:metroMinZoom});
      return;
    }
    const ac=new AbortController();request=ac;const timeout=setTimeout(()=>ac.abort(),19000);
    try{
      let next;
      if(typeof opts.getVehicles==='function')next=await opts.getVehicles({signal:ac.signal,modes});
      else {const path=opts.endpoint??'/api/transport/live-vehicles';
        const separator=path.includes('?')?'&':'?';
        const context=modes.includes('bus')?prioritizeTrackedRoute(liveBusContext(),opts.getTrackedBusRoute?.(),[...scopes.bus]):[];
        const target=path+separator+'modes='+encodeURIComponent(modes.join(','))+(context.length?'&routeIds='+encodeURIComponent(context.join(',')):'');
        const prefetched=initialBus&&modes.length===1&&modes[0]==='bus'&&!context.length&&!opts.endpoint?await startupBusFeed.take(target):null;
        if(!started||destroyed||request!==ac||ac.signal.aborted)return;
        const res=prefetched??await fetch(target,{signal:ac.signal,cache:'no-store'});const body=await res.json().catch(()=>({}));
        if(!started||destroyed||request!==ac||ac.signal.aborted)return;
        if(body?.learning)segmentLearning.acceptShared(body.learning);
        if(body?.busQuota?.retryAfterSeconds>0){const newlyLimited=busQuotaUntil<=Date.now();busQuotaUntil=Date.now()+Math.min(86400,body.busQuota.retryAfterSeconds)*1000;if(newlyLimited&&opts.streamBuses)void restoreServerSnapshot();}
        if(isMetroDailyQuota(res.status,body)||isMixedMetroQuota(body)){metroQuotaUntil=Date.now()+metroQuotaRetryMs(body.metroQuota??body,res.headers.get('Retry-After'));ensurePlannedMetro();}
        if(!res.ok&&body?.busQuota){lastUpdate=Date.now();render(true);clearTimeout(rendering);rendering=0;scheduleRender();emit({status:'quota',error:PLAN_NOTICE,quotaUntil:quotaActive()?metroQuotaUntil:0,busQuotaUntil});return;}
        if(!res.ok){if(isMetroDailyQuota(res.status,body)){payload={bus:payload?.bus||[],metro:[]};lastUpdate=Date.now();render(true);clearTimeout(rendering);rendering=0;scheduleRender();emit({status:'quota',error:METRO_QUOTA_NOTICE,quotaUntil:metroQuotaUntil});return;}throw new Error(body.error||`실시간 차량 API HTTP ${res.status}`);}next=body;}
      if(!started||destroyed||request!==ac||ac.signal.aborted)return;
      if(!next||next.ok===false)throw new Error(next?.error||'실시간 차량 응답 오류');
      if(typeof opts.getVehicles!=='function'){
        const canonical=liveObservationStore.accept(next,{origin:observationOrigin});
        for(const mode of modes){const field=mode==='bus'?'routeId':'line';scopes[mode]=new Set([...Object.keys(next.observations?.[mode]||{}),...canonical[mode].map(r=>String(r[field]))]);next[mode]=mode==='bus'?canonical.bus.map(decorateContextBus):canonical.metro;}
      }
      if(isMixedMetroQuota(next))metroQuotaUntil=Date.now()+metroQuotaRetryMs(next.metroQuota);
      if(quotaActive())next.metro=[];else if(modes.includes('metro'))metroQuotaUntil=0;
      next.metro=modes.includes('metro')||(!onlyMode&&typeof opts.getVehicles==='function')?preserveMetroEvents(next.metro||[],payload?.metro||[]):payload?.metro||[];
      if(!modes.includes('bus')&&(onlyMode||typeof opts.getVehicles!=='function'))next.bus=payload?.bus||[];
      if(modes.includes('metro'))learnMetroObservations(next.metro,opts.stationLines);
      if(typeof opts.getVehicles!=='function')for(const mode of modes)transitResumeCache.save(mode,next[mode]||[]);
      if(modes.includes('metro')&&!quotaActive())next.metro=retainTrackedMetroRows(next.metro||[],payload?.metro||[],opts.getSelectedVehicleId?.(),opts.getTrackedMetroLine?.());
      if(modes.includes('bus'))next.bus=retainTrackedBusRows(next.bus||[],payload?.bus||[],opts.getSelectedVehicleId?.(),opts.getTrackedBusRoute?.());
      previous=new Map(display.features.map(f=>[f.properties.id,f.geometry.coordinates]));
      busObservations=updateBusObservations(next.bus,busObservations);
      payload=next;for(const mode of modes)liveFeedGeneration[mode]++;lastUpdate=Date.now();if(modes.includes('bus'))lastBusFetchAt=lastUpdate;if(modes.includes('metro'))lastMetroFetchAt=lastUpdate;if(opts.streamBuses){busIndex=indexBusCells(next.bus||[]);updateBusStream(true);}else updateBusMotion(next.bus,lastUpdate);render(true);clearTimeout(rendering);rendering=0;scheduleRender();
      const items=calculate(Date.now(),true).features;
      const node=map.getContainer?.();if(opts.renderDiagnostics!==false&&node?.dataset){const motions=[...busMotions.values()];node.dataset.djLiveBusDiagnostics=JSON.stringify({feed:next.bus?.length||0,visible:streamRows.length,active:motions.filter(m=>busMotionActive(m,Date.now())).length,routeMatched:motions.filter(m=>m.match).length,predicted:motions.filter(m=>m.prediction||m.roadPrediction).length,atStop:motions.filter(m=>m.atStop).length,latestObservation:Math.max(0,...motions.map(m=>Number(m.observedAt)||0))});}
      emit({status:'ok',metro:items.filter(f=>f.properties.mode==='metro').length,
        bus:items.filter(f=>f.properties.mode==='bus').length,warnings:next.warnings||[],availability:next.availability||{},busQuotaUntil,quotaUntil:quotaActive()?metroQuotaUntil:0});
    }catch(e){if(request===ac&&started&&!destroyed)emit({status:'error',error:String(e?.message||e),quotaUntil:quotaActive()?metroQuotaUntil:0});}finally{clearTimeout(timeout);if(request===ac){request=null;const pending=pendingModes.values().next().value;if(pending){pendingModes.delete(pending);void refresh(pending);}}}
  }
  function handleMapClick(e){
    if(!visible.metro&&!visible.bus)return;
    const selectedLayers=[SELECTED_BUS_VEHICLE_LAYER,TRACKED_ROUTE_BUS_LAYER].filter(id=>map.getLayer(id));if(selectedLayers.length&&map.queryRenderedFeatures?.(e.point,{layers:selectedLayers})?.length)return;
    if(independentActive){const actual=independent.hit(e.point);if(actual)opts.onVehicleClick?.({...actual.properties,coordinates:actual.geometry.coordinates});else opts.onVehicleMiss?.();return;}
    const layers=[LIVE_METRO_LAYER,LIVE_BUS_LAYER,TRACKED_BUS_LAYER].filter(id=>map.getLayer(id));
    const hit=layers.length?map.queryRenderedFeatures?.(e.point,{layers})?.[0]:null;
    const actual=hit&&display.features.find(f=>f.properties.id===hit.properties.id&&f.properties.mode===hit.properties.mode);
    if(actual)opts.onVehicleClick?.({...actual.properties,coordinates:actual.geometry.coordinates});
    else opts.onVehicleMiss?.();
  }
  const onStyle=()=>{try{attachLayers();}catch(e){emit({status:'render_error',error:String(e.message||e)});}};
  const onStyleReload=()=>{atlasApplied=false;onStyle();};
  let lastMeasure=0;
  function measureRenderedTrains(){
    const node=map.getContainer?.(),now=Date.now();
    if(!started||!node?.dataset||now-lastMeasure<500||!map.getLayer(LIVE_METRO_LAYER)||typeof map.queryRenderedFeatures!=='function')return;
    lastMeasure=now;
    if(!visible.metro||!metroZoomReady()){if(node.dataset.djLiveTrainRendered!=='0')node.dataset.djLiveTrainRendered='0';return;}
    try{
      const rendered=independentActive?[]:map.queryRenderedFeatures({layers:[LIVE_METRO_LAYER]});
      const count=String(independentActive?independent.count('metro'):new Set(rendered.map(f=>f.properties.id)).size);if(node.dataset.djLiveTrainRendered!==count)node.dataset.djLiveTrainRendered=count;
      if(opts.renderDiagnostics!==false)node.dataset.djLiveTrainDiagnostics=JSON.stringify({zoom:map.getZoom?.(),minimum:metroMinZoom,feed:payload?.metro?.length??0,features:display.features.filter(f=>f.properties.mode==='metro').length,rendered:node.dataset.djLiveTrainRendered,railLines:[...(getVisualRailPaths(map)?.keys()??[])],visible:visible.metro,layer:map.getLayer(LIVE_METRO_LAYER)?.type});
    }catch{}
  }
  const onIdle=()=>{
    if(started&&(!map.getLayer(LIVE_METRO_LAYER)||(trainAtlas&&!atlasApplied)))onStyle();
    if(!presentationPaused)measureRenderedTrains();
  };
  const onVisible=()=>{if(document.visibilityState==='visible'){refresh();wakeRender();}};
  // A timer matches the configured vehicle cadence, rather than waking the JS thread at display refresh rate.
  // Idle / invisible layers only perform a lightweight check; zoom threshold crossing wakes immediately.
  function scheduleRender(){
    if(!started||destroyed||pageHidden()||presentationPaused)return;
    const active=payload&&Date.now()-lastUpdate<=staleMs&&!belowVisibleZoom()&&(visible.metro||visible.bus&&(!opts.streamBuses||[...busMotions.values()].some(m=>busMotionActive(m,Date.now()))));
    if(plannedActive()&&!belowVisibleZoom()){rendering=setTimeout(()=>{rendering=0;if(started&&!destroyed){render(false);scheduleRender();}},frameMs);return;}
    if(!opts.demandRender&&opts.streamBuses&&!visible.metro&&!active){rendering=setTimeout(()=>{rendering=0;if(started&&!destroyed&&payload&&Date.now()-lastUpdate>staleMs&&display.features.length)render(false);},Math.max(500,staleMs-(Date.now()-lastUpdate)+1));return;}
    const delay=opts.demandRender?(renderPending?frameMs:nextVehicleRenderDelay({payload,features:display.features,visible,now:Date.now(),lastUpdate,frameMs,staleMs,transitionMs,stationLines:opts.stationLines,busMotions,below:belowVisibleZoom()})):active?frameMs:500;
    if(delay===null)return;
    rendering=setTimeout(()=>{rendering=0;if(!started||destroyed)return;render(false);scheduleRender();},delay);
  }
  function wakeRender(){if(renderingSync)return;clearTimeout(rendering);rendering=0;if(!started||destroyed||pageHidden())return;render(false);scheduleRender();}
  let lastCameraRender=0;
  const onCamera=()=>{if(renderingSync||!started||pageHidden()||presentationPaused)return;if(independentActive&&Math.abs(map.getPitch?.()||0)<=.001&&!map.getTerrain?.())independent.draw(display);const now=Date.now();if(now-lastCameraRender>=frameMs){lastCameraRender=now;wakeRender();}};
  const onCameraEnd=e=>{const updateStream=opts.streamBuses&&visible.bus&&busZoomReady()&&(e?.originalEvent||Date.now()-lastRoadIndexAt>=1200);if(updateStream)updateBusStream(true);if(updateStream||opts.demandRender||independent)wakeRender();};
  let lastFeedReady=busFeedReady();
  const onZoom=()=>{const ready=busZoomReady(),feedReady=busFeedReady(),changed=ready!==lastBusZoomReady||feedReady!==lastFeedReady;lastBusZoomReady=ready;lastFeedReady=feedReady;if(opts.streamBuses&&changed){updateBusStream(ready);if(independentActive)independent?.draw(display);if(feedReady&&visible.bus&&(!lastBusFetchAt||Date.now()-lastBusFetchAt>=20000)&&(!payload?.bus?.some(b=>{const at=Date.parse(b.observedAt||b.receivedAt||'');return Number.isFinite(at)&&Date.now()-at<=35000;})||!lastBusFetchAt))void refresh('bus');}if(belowVisibleZoom()!==wasBelowVisibleZoom||changed)wakeRender();};
  const onBusSelection=()=>{if(!started||!opts.streamBuses)return;updateBusStream(false);wakeRender();if(visible.bus&&opts.getTrackedBusRoute?.()||visible.metro&&opts.getTrackedMetroLine?.())void refreshTrackedSnapshot();};
  const onZoomEnd=()=>{
    const current=metroZoomReady();
    if(current&&!lastMetroZoomReady&&visible.metro&&(!lastMetroFetchAt||Date.now()-lastMetroFetchAt>=pollMs)&&!payload?.metro?.some(r=>{const at=Date.parse(r.observedAt||'');return Number.isFinite(at)&&Date.now()-at<=pollMs;}))void refresh('metro');
    lastMetroZoomReady=current;if(current&&quotaActive())ensurePlannedMetro();onZoom();
  };
  function onSharedObservation(record){
    if(record.origin===observationOrigin||!started||destroyed||pageHidden()||!visible[record.mode]||!payload)return;
    const mode=record.mode,field=mode==='bus'?'routeId':'line';
    if(mode==='metro'&&(!metroZoomReady()||quotaActive())||mode==='bus'&&!busFeedReady())return;
    if(!scopes[mode].has(record.scope)&&!(mode==='bus'&&(liveBusContext().includes(record.scope)||String(opts.getTrackedBusRoute?.())===record.scope))&&!(mode==='metro'&&String(opts.getTrackedMetroLine?.())===record.scope))return;
    scopes[mode].add(record.scope);
    const rows=[...(payload[mode]||[]).filter(r=>String(r[field])!==record.scope),...record.rows];
    if(mode==='metro'){payload={...payload,metro:retainTrackedMetroRows(preserveMetroEvents(rows,payload.metro||[]),payload.metro||[],opts.getSelectedVehicleId?.(),opts.getTrackedMetroLine?.())};learnMetroObservations(payload.metro,opts.stationLines);}
    else {const bus=retainTrackedBusRows(rows.map(decorateContextBus),payload.bus||[],opts.getSelectedVehicleId?.(),opts.getTrackedBusRoute?.());payload={...payload,bus};busObservations=updateBusObservations(bus,busObservations);if(opts.streamBuses){busIndex=indexBusCells(bus);updateBusStream(false);}else updateBusMotion(bus,Date.now());}
    if(typeof opts.getVehicles!=='function')transitResumeCache.save(mode,payload[mode]||[]);
    lastUpdate=Date.now();wakeRender();
  }
  function restoreRecentObservations(){
    if(typeof opts.getVehicles==='function'||pageHidden())return;
    const context=liveBusContext(),bus=visible.bus?transitResumeCache.load('bus').filter(r=>!context.length||context.includes(String(r.routeId))).map(decorateContextBus):[],metro=visible.metro&&!quotaActive()?transitResumeCache.load('metro'):[];
    if(!bus.length&&!metro.length)return;
    if(payload&&(payload.bus?.length||payload.metro?.length))return;
    payload={bus:bus.map(r=>({...r,resumedObservation:true})),metro:metro.map(r=>({...r,resumedObservation:true}))};lastUpdate=Date.now();scopes.bus=new Set(bus.map(r=>String(r.routeId)));scopes.metro=new Set(metro.map(r=>String(r.line)));
    busObservations=updateBusObservations(payload.bus,busObservations);if(opts.streamBuses){busIndex=indexBusCells(payload.bus);updateBusStream(false);}else updateBusMotion(payload.bus,lastUpdate);
    render(true);
  }
  async function restoreServerSnapshot(){
    if(typeof opts.getVehicles==='function'||opts.endpoint||pageHidden())return;
    const generation=++resumeGeneration;
    await Promise.all(['bus','metro'].filter(mode=>visible[mode]&&(mode!=='metro'||!quotaActive())).map(async mode=>{
    const liveGeneration=liveFeedGeneration[mode],context=mode==='bus'?liveBusContext():[];
    const url=transitSnapshotUrl(mode,undefined,context,opts.startupBusPlanning===true);
    try{
      let response=await startupSnapshotFeed.take(url);if(!response){startupSnapshotFeed.prefetch(url);response=await startupSnapshotFeed.take(url);}
      if(!response?.ok)return;
      const data=await response.json();
      if(!started||destroyed||pageHidden()||generation!==resumeGeneration||!visible[mode]||!data?.ok||!data.cacheOnly)return;
      segmentLearning.acceptShared(data.learning);
      if(mode==='bus'&&data.busQuota?.retryAfterSeconds>0){busQuotaUntil=Date.now()+Math.min(86400,data.busQuota.retryAfterSeconds)*1000;for(const route of (data.routePlans||[]).slice(0,8))routeCache.seed(route);wakeRender();}
      else if(mode==='bus'&&startupBusActive()&&liveGeneration===liveFeedGeneration.bus){for(const route of (data.routePlans||[]).slice(0,8))routeCache.seed(route);wakeRender();}
      if(mode==='metro'&&data.metroQuota?.retryAfterSeconds>0){metroQuotaUntil=Date.now()+Math.min(86400,data.metroQuota.retryAfterSeconds)*1000;ensurePlannedMetro();wakeRender();}
      if(liveGeneration!==liveFeedGeneration[mode])return;
      const now=Date.now(),maxAge=mode==='bus'?150000:60000,rows=(data[mode]||[]).filter(row=>{const at=Date.parse(row.observedAt||'');return Number.isFinite(at)&&at<=now+10000&&now-at<=maxAge;});
      if(!rows.length)return;
      const existing=payload?.[mode]||[],newest=items=>Math.max(0,...items.map(x=>Date.parse(x.observedAt||'')||0));
      if(existing.length&&newest(existing)>=newest(rows))return;
      const normalized=mode==='bus'?rows.map(decorateContextBus):rows;
      payload={bus:payload?.bus||[],metro:payload?.metro||[],[mode]:normalized.map(r=>({...r,resumedObservation:true}))};
      scopes[mode]=new Set(normalized.map(r=>String(mode==='bus'?r.routeId:r.line)));lastUpdate=now;
      transitResumeCache.save(mode,normalized);
      if(mode==='bus'){busObservations=updateBusObservations(payload.bus,busObservations);if(opts.streamBuses){busIndex=indexBusCells(payload.bus);updateBusStream(false);}else updateBusMotion(payload.bus,now);}
      wakeRender();
    }catch{}
    }));
  }
  async function refreshTrackedSnapshot(){
    if(!started||destroyed||pageHidden()||presentationPaused||trackedSnapshotRequest||typeof opts.getVehicles==='function'||opts.endpoint)return;
    const route=opts.getTrackedBusRoute?.(),line=opts.getTrackedMetroLine?.();
    const query=route&&visible.bus&&busFeedReady()&&busQuotaUntil<=Date.now()?{modes:'bus',routeId:String(route)}:line&&visible.metro&&metroZoomReady()&&!quotaActive()?{modes:'metro',line:String(line)}:null;
    if(!query)return;
    const ac=new AbortController();trackedSnapshotRequest=ac;const timeout=setTimeout(()=>ac.abort(),8000);
    try{
      const res=await fetch('/api/transport/live-vehicles?'+new URLSearchParams(query),{signal:ac.signal,cache:'no-store'});
      if(ac.signal.aborted||!started||destroyed)return;
      const data=await res.json();
      if(ac.signal.aborted||!started||destroyed)return;
      if(data?.busQuota?.retryAfterSeconds>0)busQuotaUntil=Date.now()+Math.min(86400,data.busQuota.retryAfterSeconds)*1000;
      if(isMetroDailyQuota(res.status,data)||isMixedMetroQuota(data)||data?.metroQuota?.retryAfterSeconds>0){metroQuotaUntil=Date.now()+metroQuotaRetryMs(data.metroQuota??data,res.headers.get('Retry-After'));ensurePlannedMetro();}
      if(!res.ok||!data?.ok)return;
      if(query.routeId!==undefined&&String(opts.getTrackedBusRoute?.())!==query.routeId||query.line!==undefined&&String(opts.getTrackedMetroLine?.())!==query.line)return;
      // Use the server's shared per-route/per-line freshness window and quota.
      // Reuse canonical notifications; duplicate observations do not reset motion.
      const scope=query.routeId??query.line;
      if(!data.observations?.[query.modes]?.[scope])return;
      liveObservationStore.accept(data);
    }catch{}finally{clearTimeout(timeout);if(trackedSnapshotRequest===ac)trackedSnapshotRequest=null;}
  }
  function start(){
    if(started||destroyed)return;started=true;
    if(opts.streamBuses&&typeof opts.getVehicles!=='function'&&!opts.endpoint)trackedSnapshotPoll=setInterval(()=>void refreshTrackedSnapshot(),10000);
    if(typeof opts.getVehicles!=='function')unsubscribeObservations=liveObservationStore.subscribe(onSharedObservation);
    onStyle();lastMetroZoomReady=metroZoomReady();lastBusZoomReady=busZoomReady();lastFeedReady=busFeedReady();map.on?.('style.load',onStyleReload);map.on?.('idle',onIdle);if(!opts.demandRender)map.on?.('render',measureRenderedTrains);map.on?.('click',handleMapClick);map.on?.('zoom',onZoom);map.on?.('zoomend',onZoomEnd);
    if(opts.streamBuses)map.on?.('dongjak:bus-selection-change',onBusSelection);
    if(opts.streamBuses||opts.demandRender||independent)map.on?.('moveend',onCameraEnd);
    if(opts.demandRender||independent)map.on?.('move',onCamera);
    if(atlasState==='pending'&&!atlasRequested){atlasRequested=true;void Promise.resolve().then(()=> (opts.loadTrainAtlas??loadTrainAtlas)()).catch(()=>null).then(atlas=>{trainAtlas=atlas;atlasState=atlas?'ready':'unavailable';if(started&&!destroyed){onStyle();if(opts.demandRender||independent)wakeRender();}});}
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',onVisible);
    beginStartupBus();restoreRecentObservations();if(opts.streamBuses)void restoreServerSnapshot();if(startupBusActive())render(true);scheduleRender();
    poll=setInterval(()=>{if(!opts.streamBuses)void refresh();else if(visible.metro)void refresh('metro');},pollMs);if(opts.streamBuses)busPoll=setInterval(()=>{if(visible.bus&&busFeedReady())void refresh('bus');},20000);if(opts.streamBuses&&visible.bus){if(visible.metro&&metroZoomReady())pendingModes.add('metro');void refresh('bus',{initialBus:true});}else void refresh();
  }
  function stop(){if(!started&&!payload&&!display.features.length&&!request&&!rendering&&!poll&&!busPoll)return;started=false;resumeGeneration++;request?.abort();request=null;pendingModes.clear();clearTimeout(rendering);rendering=0;clearInterval(poll);clearInterval(busPoll);clearInterval(trackedSnapshotPoll);trackedSnapshotPoll=0;trackedSnapshotRequest?.abort();trackedSnapshotRequest=null;poll=busPoll=0;renderGeneration++;renderPending=false;wasBelowVisibleZoom=false;
    map.off?.('style.load',onStyleReload);map.off?.('idle',onIdle);map.off?.('render',measureRenderedTrains);map.off?.('click',handleMapClick);map.off?.('zoom',onZoom);map.off?.('zoomend',onZoomEnd);map.off?.('move',onCamera);map.off?.('moveend',onCameraEnd);
    if(opts.streamBuses)map.off?.('dongjak:bus-selection-change',onBusSelection);
    independent?.clear();independentActive=false;
    const node=map.getContainer?.();if(node?.dataset){node.dataset.djLiveTrainRendered='0';delete node.dataset.djLiveTrainDiagnostics;}
    if(typeof document!=='undefined')document.removeEventListener('visibilitychange',onVisible);
    unsubscribeObservations?.();unsubscribeObservations=null;scopes.bus.clear();scopes.metro.clear();
    payload=null;previous.clear();busObservations.clear();busMotions.clear();metroMotionState.clear();pendingBusRoutes.clear();routeCache.retain([]);busIndex=null;streamRows=[];roadIndex=null;display=empty();lastUpdate=0;lastBusFetchAt=0;lastMetroFetchAt=0;startupBusUntil=0;
    try{map.getSource(LIVE_SOURCE)?.setData(display);}catch{}
    opts.onVehiclesRendered?.(display);
  }
  function destroy(){if(destroyed)return;stop();destroyed=true;routeCache.destroy();independent?.destroy();
    for(const id of [LIVE_METRO_LAYER,LIVE_BUS_LAYER,TRACKED_BUS_LAYER])if(map.getLayer(id))map.removeLayer(id);
    if(map.getSource(LIVE_SOURCE))map.removeSource(LIVE_SOURCE);
    for(const line of [...Object.keys(LINE_COLORS),'unknown'])for(const facing of ['right','left'])for(const lit of [true,false])if(map.hasImage?.(trainImageId(line,facing,lit)))map.removeImage?.(trainImageId(line,facing,lit));
  }
  function setVisible(mode,on){if(!(mode in visible))throw new Error('Unknown mode');visible[mode]=Boolean(on);render(true);clearTimeout(rendering);rendering=0;scheduleRender();}
  // Atomically switch UI modes and invalidate an older in-flight feed.
  // Keep the low-level independent setVisible API for other callers/tests.
  function setModes(next){
    const desired={metro:Boolean(next?.metro),bus:Boolean(next?.bus)};
    if(visible.metro===desired.metro&&visible.bus===desired.bus)return;
    const enableBus=desired.bus&&!visible.bus,enableMetro=desired.metro&&!visible.metro;
    const previousModes=visible;visible=desired;resumeGeneration++;
    if(enableBus)beginStartupBus();if(!desired.bus)startupBusUntil=0;
    if(request&&(!desired.bus&&previousModes.bus||!desired.metro&&previousModes.metro||!opts.streamBuses)){request.abort();request=null;pendingModes.clear();}
    render(true);clearTimeout(rendering);rendering=0;scheduleRender();
    if(started&&opts.streamBuses){if(enableBus)void refresh('bus',{initialBus:true});if(enableMetro)void refresh('metro');if(desired.bus||desired.metro)void restoreServerSnapshot();}
  }
  // Keep the last drawn image, cached feed, motion history and selection.
  // No map source clearing or network cadence change while fully covered.
  function setPresentationPaused(value){const next=Boolean(value);if(presentationPaused===next)return;presentationPaused=next;clearTimeout(rendering);rendering=0;if(!next&&started){render(true);scheduleRender();}}
  return {start,stop,destroy,refresh,setVisible,setModes,setPresentationPaused,getStatus:()=>({started,visible:{...visible},lastUpdate,metroQuotaUntil:quotaActive()?metroQuotaUntil:0,features:display.features.length,vehicles:display.features.length,trainArtwork:atlasApplied?'atlas':atlasState}),sourceId:LIVE_SOURCE};
}
