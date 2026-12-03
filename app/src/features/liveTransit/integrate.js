import {startupBusFeed,busStartupUrl,startupSnapshotFeed,transitSnapshotUrl} from './startup-feed.mjs';
import {liveBusWithinScope,vehicleNumberSuffix,nextStopWithEta} from '../../tracked-bus-continuity.mjs';
import {setAttributeIfChanged} from '../../idle-ui-work.mjs';
import {METRO_QUOTA_NOTICE} from './quota-state.js';
/** v8.2.7 integration with the EXISTING Dongjak MapLibre map and verified station geometry. */
import {railGeojson,stationsGeojson,FIXED_RAIL_STATION_ORDER} from '../../fixed-rail-data.js';
import {attachLiveTransitOverlay,LIVE_METRO_LAYER,LIVE_BUS_LAYER} from './index.js';
export const LIVE_PREF_KEY='dongjak_live_vehicle_options_v827';
// Both live layers are independent; preserve saved preferences.
export function normalizeLiveVehicleSelection(raw){
  const bus=raw?.bus===true;
  return {metro:typeof raw?.metro==='boolean'?raw.metro:true,bus};
}
export function toggleLiveVehicleSelection(current,mode){
  if(mode!=='metro'&&mode!=='bus')return normalizeLiveVehicleSelection(current);
  const next=normalizeLiveVehicleSelection(current);return {...next,[mode]:!next[mode]};
}
// Start showing vehicles at a neighborhood zoom, rather than only at street level.
export const METRO_LIVE_MIN_ZOOM=13.0;
export function buildDongjakMetroLines(){
  const lines={};
  // The published rail order is geographical, not a guaranteed API direction.
  // Direction is an approximation, never a GPS claim. The Sillim line is intentionally
  // omitted here because Seoul's official realtimePosition feed does not list it.
  // 2호선 local order 대림→방배 is outer; inner travels 방배→대림.
  const forwardUp={1:true,2:false,4:false,7:true,9:false};
  const terminalDirections={7:{석남:'down',온수:'down',부평구청:'down',장암:'up',도봉산:'up'},9:{중앙보훈병원:'down',개화:'up',김포공항:'up'}};
  for(const [code,names] of Object.entries(FIXED_RAIL_STATION_ORDER)){
    if(!Object.prototype.hasOwnProperty.call(forwardUp,code))continue;
    const name=`${code}호선`;
    const line=railGeojson.features.find(f=>f.properties.line===code);
    if(!line?.geometry?.coordinates?.length)continue;
    const stations=names.map(station=>{
      const feature=stationsGeojson.features.find(f=>f.properties.line===code&&f.properties.name===`${station}역`);
      return feature?{name:station,lngLat:feature.geometry.coordinates}:null;
    });
    if(stations.some(x=>!x))continue;
    const upward=forwardUp[code]?stations:[...stations].reverse();
    lines[name]={up:upward,down:[...upward].reverse(),geometry:line.geometry,terminalDirections:terminalDirections[code]||{},
      // Fixed segment time is a DISPLAY heuristic; never a published train location.
      segmentTimeSeconds:115};
  }
  return lines;
}
function safeText(el,value){el.textContent=String(value??'');}
const textNode=(doc,tag,cls,text='')=>{const n=doc.createElement(tag);if(cls)n.className=cls;safeText(n,text);return n;};
const stationLabel=s=>s?(String(s).endsWith('역')?String(s):String(s)+'역'):'확인 중';
const destinationLabel=s=>s?(String(s).endsWith('행')?String(s):String(s)+'행'):'미제공';
export function createVehiclePopupTracker(map,maplibregl,doc=globalThis.document){
  let active=null;
  const positionDock=()=>{const root=active?.root,nav=doc.getElementById?.('bottom-nav');if(!root||!nav?.getBoundingClientRect)return;const box=nav.getBoundingClientRect(),height=doc.defaultView?.innerHeight;if(Number.isFinite(height)&&box.height>0)root.style.bottom=Math.max(12,height-box.top+8)+'px';};
  doc.defaultView?.addEventListener?.('resize',positionDock);doc.defaultView?.visualViewport?.addEventListener?.('resize',positionDock);
  const stopFollowing=e=>{if(e?.originalEvent&&active){active.follow=false;active.syncFollow();}};
  for(const event of ['dragstart','zoomstart','rotatestart','pitchstart'])map.on?.(event,stopFollowing);
  const notify=item=>map.fire?.('dongjak:bus-selection-change',item?{id:item.id,selectedRoute:item.selectedRoute}:{id:null});
  const setDockPriority=on=>{
    const app=doc.getElementById?.('app');
    if(!app)return;
    if(on)app.dataset.djLiveVehicleDockOpen='true';
    else delete app.dataset.djLiveVehicleDockOpen;
  };
  const close=()=>{const item=active;active=null;item?.root.remove();setDockPriority(false);if(item)notify(null);};
  function open(info){
    close();
    if(!info||!Array.isArray(info.coordinates))return;
    const metro=info.mode==='metro';
    const root=textNode(doc,'section','dj-live-vehicle-dock dj-live-train-card');root.setAttribute('aria-label',metro?'열차 정보':'버스 정보');
    const head=textNode(doc,'div','dj-live-train-head'),badge=textNode(doc,'span','dj-live-train-badge'),heading=textNode(doc,'strong','dj-live-train-title');
    head.append(badge,heading);
    const body=textNode(doc,'dl','dj-live-train-details'),values={};
    for(const [key,label] of metro?[['destination','행선지'],['next','다음 역']]:[['destination','방면'],['next','다음 정류장']]){
      const row=textNode(doc,'div','dj-live-train-row'),dt=textNode(doc,'dt','',label),dd=textNode(doc,'dd','');
      row.append(dt,dd);body.append(row);values[key]=dd;
    }
    const follow=textNode(doc,'button','dj-live-bus-follow','위치 따라가기');follow.type='button';
    const dismiss=textNode(doc,'button','dj-live-dock-close','×');dismiss.type='button';dismiss.setAttribute('aria-label','차량 정보 닫기');dismiss.addEventListener('click',close);head.append(follow,dismiss);root.append(head,body);
    const update=(data,missing=false)=>{
      safeText(badge,metro?data.line||'지하철':data.name||'버스');
      badge.style.backgroundColor=/^#[0-9a-f]{6}$/i.test(data.color||'')?data.color:'#526d64';
      badge.style.color=metro&&['4호선','9호선','신림선'].includes(data.line)?'#112421':'#fff';
      const number=metro?String(data.vehicleLabel||'').trim().replace(/호$/,''):vehicleNumberSuffix(data.vehicleLabel);
      safeText(heading,metro?(data.planned?'예상 열차':number||'열차 번호 미제공'):(data.planned?'예상 버스':number||'버스'));
      safeText(values.destination,metro?destinationLabel(data.destination):data.destination||data.directionName||'확인 중');
      const next=data.nextStation||'';
      safeText(values.next,missing||data.trackingMissing?'확인 중':nextStopWithEta(next?(metro?stationLabel(next):next):'',data.etaMinutes));
    };
    update(info);
    const host=doc.getElementById?.('app')||doc.body||map.getContainer?.();if(!host)return;host.append(root);
    const item={id:info.id,mode:info.mode,root,update,lastPosition:info.coordinates.join(','),lastText:null,follow:false,selectedRoute:info.selectedRoute===true,routeId:info.routeId,lastData:info};
    item.syncFollow=()=>{safeText(follow,item.follow?'따라가기 해제':'위치 따라가기');follow.setAttribute('aria-pressed',String(item.follow));};
    follow.addEventListener('click',()=>{if(active!==item)return;item.follow=!item.follow;item.syncFollow();if(item.follow){map.stop?.();map.jumpTo?.({center:item.lastPosition.split(',').map(Number)});}});
    item.syncFollow();active=item;
    setDockPriority(true);
    positionDock();notify(item);
  }
  function render(collection,selectedRoute=false){
    const item=active;if(!item||Boolean(item.selectedRoute)!==selectedRoute)return;
    if(item.root?.isConnected===false){close();return;}
    const f=(collection?.features||[]).find(x=>x.properties.id===item.id&&x.properties.mode===item.mode);
    if(!f){if(!item.lastData?.planned){if(item.lastText!=='missing'){item.update(item.lastData,true);item.lastText='missing';}return;}close();return;}
    const coord=f.geometry.coordinates,key=coord.join(',');
    if(key!==item.lastPosition){if(item.follow)map.jumpTo?.({center:coord});item.lastPosition=key;map.fire?.('dongjak:live-vehicle-popup-move');}
    const p=f.properties;item.lastData=p;const text=JSON.stringify([p.line,p.color,p.vehicleLabel,p.destination,p.directionName,p.nextStation,p.name,p.planned,p.trackingMissing,p.etaMinutes]);
    if(text!==item.lastText){item.update(p);item.lastText=text;}
  }
  return {open,render,close,getSelectedVehicleId:()=>active?.id,getTrackedBusRoute:()=>active?.mode==='bus'&&!active.selectedRoute&&!active.lastData?.planned?active.routeId:null,getTrackedMetroLine:()=>active?.mode==='metro'&&!active.lastData?.planned?active.lastData.line:null,closeBus(){if(active?.mode==='bus')close();},closeMetro(){if(active?.mode==='metro')close();},destroy(){close();doc.defaultView?.removeEventListener?.('resize',positionDock);doc.defaultView?.visualViewport?.removeEventListener?.('resize',positionDock);for(const event of ['dragstart','zoomstart','rotatestart','pitchstart'])map.off?.(event,stopFollowing);}};
}
export function prefetchDongjakLiveBus(app){
 if(!app||app.dataset.tab!=='map'||globalThis.document?.hidden)return;
 try{const saved=JSON.parse(localStorage.getItem(LIVE_PREF_KEY)||'null');const state=normalizeLiveVehicleSelection(saved);if(state.bus&&app.dataset.baseBus!=='off'){void startupSnapshotFeed.prefetch(transitSnapshotUrl('bus',undefined,[],globalThis.window?.matchMedia?.('(max-width:699px)')?.matches===true));void startupBusFeed.prefetch(busStartupUrl());}if(state.metro&&app.dataset.baseMetro!=='off')void startupSnapshotFeed.prefetch(transitSnapshotUrl('metro'));}catch{}
}
const installedLiveTransit=new WeakMap();
export function installDongjakLiveTransit({map,maplibregl,app,isDongjak,isNearBoundary,onNotice=()=>{},renderLab={}}){
  if(installedLiveTransit.has(map))return installedLiveTransit.get(map);
  const controls=document.getElementById('dj-live-vehicle-controls');
  if(!controls)return null;
  // Preserve the official/fallback subway source, but render only one
  // colored corridor. The secondary overview's geometry remains queryable.
  const synchronizeRailStyle=()=>{
    for(const id of ['transport-real-rail-overview-casing','transport-real-rail-overview']){
      if(!map.getLayer?.(id))continue;
      try{
        if(map.getLayoutProperty?.(id,'visibility')!=='none')
          map.setLayoutProperty(id,'visibility','none');
      }catch{ /* MapLibre style swap can still be in progress */ }
    }
    for(const [id,stops] of [
      ['transport-schematic-subway',[12.2,2.1,13.5,3.0,16,3.2,18,3.7]],
      ['transport-schematic-subway-casing',[12.2,3.3,13.5,4.1,16,4.4,18,4.9]]
    ]){
      if(!map.getLayer?.(id))continue;
      try{
        const desired=['interpolate',['linear'],['zoom'],...stops];
        if(JSON.stringify(map.getPaintProperty?.(id,'line-width'))!==JSON.stringify(desired))
          map.setPaintProperty(id,'line-width',desired);
      }catch{ /* retain existing style as fallback */ }
    }
  };
  map.on?.('style.load',synchronizeRailStyle);
  synchronizeRailStyle();
  const btnMetro=controls.querySelector('[data-live-vehicle="metro"]');
  const btnBus=controls.querySelector('[data-live-vehicle="bus"]');
  const message=controls.querySelector('#dj-live-vehicle-status');
  // Default to visible trains for new users. Explicit saved OFF remains respected.
  // The overlay itself only requests metro data at close map zoom.
  let saved={metro:true,bus:false};
  try{const v=JSON.parse(localStorage.getItem(LIVE_PREF_KEY)||'null');
    for(const mode of ['metro','bus'])if(typeof v?.[mode]==='boolean')saved[mode]=v[mode];
  }catch{}
  const state=normalizeLiveVehicleSelection(saved);
  const setStatus=value=>safeText(message,value);
  function showQuota(until){
    const active=state.metro&&until>Date.now();
    if(btnMetro){
      if(active)btnMetro.dataset.liveQuota='true';else delete btnMetro.dataset.liveQuota;
      btnMetro.title=active?'공식 지하철 API 일일 한도 초과 · 자동 재개 예정':'실시간 지하철 표시';
    }
    // The persistent inline status already explains the quota. Never spam a toast.
    return active;
  }
  const popupTracker=createVehiclePopupTracker(map,maplibregl);
  const selectedClick=e=>popupTracker.open({...e.info,selectedRoute:true});
  const selectedFrame=e=>popupTracker.render(e.collection,true);
  map.on?.('dongjak:selected-bus-click',selectedClick);map.on?.('dongjak:selected-bus-frame',selectedFrame);
  const overlay=attachLiveTransitOverlay(map,{
    demandRender:renderLab.idle,independentRender:renderLab.vehicles,renderDiagnostics:renderLab.enabled,
    stationLines:buildDongjakMetroLines(),minZoom:13.2,metroMinZoom:METRO_LIVE_MIN_ZOOM,intervalMs:60000,maxAgeMs:180000,
    // Rebuilding a live GeoJSON source every 8ms can keep iPhone GPU/CPU awake.
    // 64ms on phones retains interpolated train motion while reducing work ~8x.
    renderIntervalMs:window.matchMedia?.('(max-width:699px)')?.matches?64:32,
    streamBuses:true,startupBusPlanning:window.matchMedia?.('(max-width:699px)')?.matches===true,cullViewport:true,getSelectedVehicleId:popupTracker.getSelectedVehicleId,getTrackedBusRoute:popupTracker.getTrackedBusRoute,getTrackedMetroLine:popupTracker.getTrackedMetroLine,
    withinDistrict:(coord,prop)=>liveBusWithinScope(coord,prop,isDongjak,isNearBoundary,popupTracker.getSelectedVehicleId()),
    onVehicleClick:info=>popupTracker.open(info),
    onVehiclesRendered:collection=>popupTracker.render(collection),
    onVehicleMiss:()=>popupTracker.close(),
    onStatus:info=>{
      const limited=showQuota(info.quotaUntil||overlay.getStatus().metroQuotaUntil);
      if(limited){setStatus(METRO_QUOTA_NOTICE+' · 시간표 기반 예상 운행 표시'+(state.bus&&info.status==='ok'?` · 버스 ${info.bus}대`:state.bus&&info.status==='error'?' · 버스 위치 조회 실패':''));return;}
      if(state.bus&&info.busQuotaUntil>Date.now()){setStatus('버스 API 한도 도달 · 확인된 시간표 기반 예상 운행');return;}
      if(info.status==='ok'){
        const line=[];
        if(state.metro)line.push(map.getZoom?.()<METRO_LIVE_MIN_ZOOM?'열차: 지도 확대 시 표시':`지하철 ${info.metro}대`);
        if(state.bus)line.push(`버스 ${info.bus}대`);
        const warnings=(info.warnings||[]).length;
        setStatus(`${line.join(' · ')||'차량 없음'}${state.metro?' · 역간 이동은 추정':''}${warnings?' · 일부 API 제한':''}`);
        if(state.bus&&!info.availability?.bus)setStatus('버스 위치 API 키가 등록되지 않았습니다.');
        else if(state.bus&&info.availability?.bus&&info.availability.busRoutes===0)
          setStatus('버스 노선 조회 불가 · API 인증/노선 설정 확인');
        else if(state.bus&&!info.bus)setStatus('현재 동작구 및 경계 인접 구간에 수신된 버스 좌표 없음 · 위치 API 및 노선 확인');
      }else if(info.status==='zoom')setStatus('지하철 열차는 지도를 가까이 확대하면 표시됩니다.');
      else if(info.status==='error')setStatus(`위치정보 조회 실패: ${info.error||'API 상태 확인 필요'}`);
      else if(info.status==='render_error')setStatus('지도 차량 레이어 렌더링 오류');
    }
  });
  function sync(){
    const isMap=app.dataset.tab==='map';
    const active=isMap&&!document.hidden&&(state.metro||state.bus);
    const allowMetro=state.metro&&app.dataset.baseMetro!=='off';
    const allowBus=state.bus&&app.dataset.baseBus!=='off';
    setAttributeIfChanged(btnMetro,'aria-pressed',state.metro);
    setAttributeIfChanged(btnBus,'aria-pressed',state.bus);
    if(!isMap||!allowBus&&popupTracker.getTrackedBusRoute())popupTracker.closeBus();
    if(!isMap||!allowMetro)popupTracker.closeMetro();
    overlay.setModes({metro:allowMetro,bus:allowBus});
    if(active&&(allowMetro||allowBus))overlay.start();else overlay.stop();
    if(!state.metro&&!state.bus)setStatus('기본 OFF · 켜면 약 60초마다 공식 API 조회');
    else if(!isMap)setStatus('안전지도 탭에서 차량 위치를 조회합니다.');
    else if(!allowMetro&&!allowBus)setStatus('기본 지도·교통 레이어가 숨겨져 있습니다.');
    else if(showQuota(overlay.getStatus().metroQuotaUntil))setStatus(METRO_QUOTA_NOTICE);
    else if(state.metro&&map.getZoom?.()<METRO_LIVE_MIN_ZOOM&&!state.bus)setStatus('실시간 지하철 ON · 지도를 가까이 확대하면 열차가 표시됩니다.');
    else if(!overlay.getStatus().lastUpdate)setStatus('실시간 위치정보 조회 중 · 역간 위치는 추정');
    if(!state.metro)showQuota(0);
  }
  const toggleListeners=[];
  for(const [button,mode] of [[btnMetro,'metro'],[btnBus,'bus']]){
    if(!button)continue;
    const toggle=()=>{
      Object.assign(state,toggleLiveVehicleSelection(state,mode));
      try{localStorage.setItem(LIVE_PREF_KEY,JSON.stringify(state));}catch{}
      sync();
    };
    button.addEventListener('click',toggle);toggleListeners.push([button,toggle]);
  }
  const observer=new MutationObserver(sync);
  observer.observe(app,{attributes:true,attributeFilter:['data-tab']});
  const onBase=()=>sync();document.addEventListener('dongjak-base-layer-change',onBase);
  const onVisibility=()=>sync();document.addEventListener('visibilitychange',onVisibility);
  const onCovered=event=>overlay.setPresentationPaused(event.detail?.covered===true);
  window.addEventListener('dongjak:composer-map-covered',onCovered);
  sync();
  let destroyed=false;
  const handle={overlay,sync,destroy:()=>{if(destroyed)return;destroyed=true;for(const [button,toggle] of toggleListeners)button.removeEventListener('click',toggle);observer.disconnect();window.removeEventListener('dongjak:composer-map-covered',onCovered);document.removeEventListener('dongjak-base-layer-change',onBase);document.removeEventListener('visibilitychange',onVisibility);map.off?.('style.load',synchronizeRailStyle);map.off?.('dongjak:selected-bus-click',selectedClick);map.off?.('dongjak:selected-bus-frame',selectedFrame);popupTracker.destroy();overlay.destroy();installedLiveTransit.delete(map);}};
  installedLiveTransit.set(map,handle);return handle;
}
