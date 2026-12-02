import {kakaoSession} from './facility-kakao-session.mjs';
import {normalizeFacilityName,normalizeFacilityCategory,facilityDisplayType,isUnavailableFacility,isFormerPoliceFacility,isUnverifiedPoliceFacility,isRepurposedPoliceFacility} from './facility-display-names.js';
import {usableMapSelectionOffset} from './transport-selection-marker.js';
import {markAiSurfaceDismissal} from './ai-surface-dismiss-guard.js';
import {setMobileSheetExpanded,dismissMobileSheet,interruptMobileSheetMotion,settleMobileSheetDrag,clearMobileSheetDrag} from './v889-mobile-sheet-motion.js';
import {bindHeaderDragInput} from './mobile-header-input.js';
import {bindReliablePopupClose} from './popup-close-input.js';
import {sheetDragOffset,sheetStageAction} from './mobile-window-motion.js';
import {installPlaceReviews} from './v834-place-reviews.js';
import {verifiedPlaceRecord} from './verified-place-directory.js';
import {facilityRoadAddress} from './map-search-refinement.js';
import {createSelectedLocationPin} from './selected-location-pin.js';
import {toggleSavedPlace,isPlaceSaved,recordRecentPlace,placeShareUrl,shareMapUrl} from './v815-place-store.js';
import {enableAnchoredPopupDragging} from './draggable-floats.js';
/** Fact-first detail popup. Brief AI explanations are generated server-side only;
 * no invented contact/address and no telephone dialing action. */
const tidy=(s,n=240)=>String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
const phoneFormat=/^\+?[0-9()\-\s]{7,24}$/;
export function verifiedPhone(value){
  const v=tidy(value,35).split(/[;,]/)[0].trim();
  return phoneFormat.test(v)&&v.replace(/\D/g,'').length>=7?v:'';
}
export function verifiedWeb(value){
  try{const u=new URL(tidy(value,400));return ['https:','http:'].includes(u.protocol)?u.href:'';}catch{return '';}
}
export function placeData(raw={}){
  const name=tidy(normalizeFacilityName(raw.name,raw.type||raw.category),90)||'이름 미등록';
  const lon=Number(raw.lng), lat=Number(raw.lat);
  const trusted=verifiedPlaceRecord(name);
  const former=isFormerPoliceFacility(raw.name)||isUnverifiedPoliceFacility(raw.name);
  const incomingAddress=tidy(facilityRoadAddress(raw),220);
  // A generic label such as '동작구 대표 장소' is not a street address.
  // An OSM-sourced address may belong to another Seoul borough (e.g. 노들섬 in 용산구).
  // Keep only a full street address with a building number, not a generic district label.
  const validAddress=/^(?:서울특별시|서울시|서울)\s+[^\s]+구\s+.+(?:로|길)\s*\d+(?:[-–]\d+)?/u.test(incomingAddress);
  return {
    name,type:tidy(facilityDisplayType(raw.type||raw.category||'장소',raw.name),30),
    address:trusted?.address|| (validAddress?incomingAddress:''), phone:former||isRepurposedPoliceFacility(name)?verifiedPhone(trusted?.phone):verifiedPhone(trusted?.phone||raw.phone),
    website:former?'':verifiedWeb(trusted?.website||raw.website),
    source:tidy(trusted?.source||raw.source||'© OpenStreetMap 기여자',140),
    note:tidy(raw.note,250),
    lng:Number.isFinite(lon)&&lon>=125&&lon<=128?lon:null,
    lat:Number.isFinite(lat)&&lat>=36&&lat<=39?lat:null
  };
}
/** Stable non-AI fallback, displayed when the Workers AI binding is absent.
 * Explicitly avoids claiming named-site-specific opening hours or services.
 */
export function facilityFallbackDescription(name,type){
  if(isUnverifiedPoliceFacility(name))return '현재 운영 여부가 확인되지 않은 경찰 관련 시설입니다. 공식 지구대·파출소를 이용해 주세요. 긴급 신고는 112입니다.';
  if(isFormerPoliceFacility(name))return '이곳은 운영을 종료한 옛 치안센터입니다. 상도동 관할 경찰 업무는 동작경찰서의 상도지구대 등 현행 공식 관서를 확인하세요. 긴급 신고는 112입니다.';
  if(isRepurposedPoliceFacility(name))return '청소년 대상 범죄예방 교육과 경찰 체험을 위한 교육시설입니다. 현행 지구대·파출소가 아니며, 방문과 프로그램 예약은 경찰청 청소년경찰학교 공식 안내를 확인하세요.';
  const subject=String(name||'해당 시설').trim();
  const value=`${subject} ${type||''}`;
  const guidance=[
    [/우체국|우편취급/, '우편물 접수·발송 관련 시설입니다. 등기·택배 업무와 접수 마감시간은 공식 안내를 확인하세요.'],
    [/도서관/, '독서와 자료 이용을 위한 시설입니다. 대출 가능 여부, 휴관일과 프로그램은 해당 도서관의 안내에서 확인하세요.'],
    [/노들섬|문화공간|공연장|전시장/, '공연·전시와 휴식을 즐길 수 있는 문화공간입니다. 방문 예정인 행사와 실내시설 운영 여부는 공식 홈페이지의 일정·공지에서 확인하세요.'],
    [/초등학교|중학교|고등학교|유치원|어린이집/, '학생·어린이 교육 또는 돌봄 시설입니다. 등·하교 시간 주변을 지날 때 어린이 보행을 살피고, 방문 절차는 기관에 확인하세요.'],
    [/경로당|노인정|노인복지|복지관/, '지역 주민의 복지·교류를 위한 시설입니다. 이용 대상과 프로그램 운영 여부를 기관에 확인하세요.'],
    [/병원|의원|보건소/, '의료·건강 관련 서비스를 이용하는 시설입니다. 진료 과목과 접수·예약 여부를 방문 전에 확인하세요.'],
    [/약국/, '의약품 구매와 처방 조제 관련 시설입니다. 필요한 의약품 취급 여부 및 영업시간을 사전에 확인하세요.'],
    [/주민센터|행정복지센터|동사무소|구청/, '행정민원과 생활지원 관련 업무를 안내하는 기관입니다. 방문 전 담당 창구와 필요 서류를 확인하세요.'],
    [/대학교|대학/, '교육·연구 시설입니다. 방문할 학과 또는 건물 위치와 출입 절차를 캠퍼스 안내에서 확인하세요.'],
    [/공원|녹지|놀이터/, '산책·휴식 또는 놀이 공간입니다. 출입구와 이용시설은 현장 안내를 통해 확인하세요.'],
    [/경찰|지구대|파출소|치안센터/, '주민 치안 관련 시설입니다. 긴급 상황은 112에 신고하고 일반 민원은 관할 기관의 안내를 확인하세요.'],
    [/소방서|119안전센터/, '소방·구조·응급 관련 시설입니다. 긴급 상황은 119에 신고하고 일반 방문 사항은 기관에 문의하세요.'],
    [/횡단보도|횡단/, '도로 횡단 지점입니다. 신호와 접근하는 차량을 확인하고 보행자 주의사항을 지켜 이용하세요.'],
  ];
  const found=guidance.find(([pattern])=>pattern.test(value));
  return `${subject}: ${found?.[1]||'등록된 유형을 기준으로 안내하는 장소입니다. 이용 방법과 운영시간은 해당 시설의 공식 안내에서 확인하세요.'}`;
}
function text(tag,content,cls){const el=document.createElement(tag);el.textContent=content;if(cls)el.className=cls;return el;}
function row(parent,label,value){
  const wrap=document.createElement('div');wrap.className='dj-place-row';
  wrap.append(text('span',label),text('strong',value||'등록된 정보 없음'));
  parent.append(wrap);return wrap;
}
const mem=new Map();
const aiMemo=new Map();
function cacheKey(p){return `${p.name}|${p.lat?.toFixed(4)}|${p.lng?.toFixed(4)}`;}
const EARTH_METERS=111000;
export function matchingOsmContact(elements=[],p){
  if(isFormerPoliceFacility(p?.name)||isUnverifiedPoliceFacility(p?.name)||isRepurposedPoliceFacility(p?.name))return {};
  const candidates=[];
  for(const el of elements){
    const tag=el.tags||{};
    const n=tidy(normalizeFacilityName(tag['name:ko']||tag.name,p.type),90);
    if(n.replace(/\s+/g,'')!==p.name.replace(/\s+/g,''))continue;
    const lng=Number(el.center?.lon??el.lon),lat=Number(el.center?.lat??el.lat);
    if(!Number.isFinite(lng)||!Number.isFinite(lat))continue;
    const distance=Math.hypot((lng-p.lng)*EARTH_METERS*Math.cos(p.lat*Math.PI/180),(lat-p.lat)*EARTH_METERS);
    if(distance>180)continue;
    candidates.push({tag,distance});
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  const tags=candidates[0]?.tag;
  if(!tags)return {};
  const phone=verifiedPhone(tags['contact:phone']||tags.phone||'');
  const website=verifiedWeb(tags['contact:website']||tags.website||'');
  const street=tidy(tags['addr:street']||'',100),number=tidy(tags['addr:housenumber']||'',20);
  const district=tidy(tags['addr:city']||'',80);
  const address=tidy(tags['addr:full']||tags['addr:place']||[district,street,number].filter(Boolean).join(' '),220);
  return {phone,website,address};
}
async function enrich(p,signal){
  if(p.lat==null||p.lng==null||isFormerPoliceFacility(p.name)||isUnverifiedPoliceFacility(p.name)||isRepurposedPoliceFacility(p.name))return {};
  const id=cacheKey(p);
  if(mem.has(id))return mem.get(id);
  // First use the app's same-origin facility proxy; validate name and distance.
  if(p.name.length>=2&&p.name.length<=40&&!signal?.aborted){
    const child=new AbortController(),abort=()=>child.abort();
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,10000);
    try{
      const response=await fetch('/api/osm-name-search?q='+encodeURIComponent(p.name),{signal:child.signal});
      if(response.ok){
        const answer=matchingOsmContact((await response.json()).elements||[],p);
        if(answer.phone||answer.website||answer.address){mem.set(id,answer);return answer;}
      }
    }catch{}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  const safe=p.name.replace(/["\\]/g,'').slice(0,80);
  if(!safe||!/[가-힣]/.test(safe))return {};
  const q=`[out:json][timeout:6];(nwr["name"="${safe}"](around:180,${p.lat},${p.lng});nwr["name:ko"="${safe}"](around:180,${p.lat},${p.lng}););out center tags 12;`;
  for(const host of ['https://overpass.kumi.systems/api/interpreter','https://overpass-api.de/api/interpreter']){
    if(signal?.aborted)break;
    try{
      const child=new AbortController();
      const abort=()=>child.abort();
      signal?.addEventListener('abort',abort,{once:true});
      const timeout=setTimeout(abort,4500);
      try{
        const result=await fetch(`${host}?data=${encodeURIComponent(q)}`,{signal:child.signal});
        if(!result.ok)continue;
        const answer=matchingOsmContact((await result.json()).elements||[],p);
        mem.set(id,answer);return answer;
      }finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);}
    }catch{ /* Data may be incomplete or the external service may be offline. */ }
  }
  throw new Error('Facility details service unavailable');
}
/** Call only after an explicit place click. */
export function openPlaceDetails({map,maplibregl,place,lngLat,fromResultMap=false,onBack,layerContent=null}={}){
  if(!map||!maplibregl?.Popup||isUnavailableFacility(place))return null;
  // Facility overlays have their own click handlers; HTML markers may stop
  // propagation before MapLibre's generic click handler. Route-picking wins:
  // send a route candidate and never open the facility details popup or move
  // the camera into the facility zoom level.
  if(document.getElementById('app')?.classList.contains('route-picking')){
    const lng=Number(place?.lng??lngLat?.lng),lat=Number(place?.lat??lngLat?.lat);
    if(Number.isFinite(lng)&&Number.isFinite(lat)){
      window.dispatchEvent(new CustomEvent('dongjak:route-map-place',{
        detail:{name:String(normalizeFacilityName(place?.name,place?.type||place?.category)||'선택한 장소').slice(0,90),lng,lat,category:normalizeFacilityCategory(place?.type||place?.category||'시설',place?.name),address:placeData({...place,lng,lat}).address}
      }));
    }
    return null;
  }
  const p=placeData({...place,lng:place?.lng??lngLat?.lng,lat:place?.lat??lngLat?.lat});
  if(p.lat==null||p.lng==null)return null;
  const root=document.createElement('section');root.className='dj-place-detail';
  const sharedSheet=true;
  let popup=null;

  // One real header is used at every width. On phones its top 24px is a
  // dedicated drag-to-dismiss edge; controls below it remain ordinary buttons.
  const header=document.createElement('header');header.className='dj-place-header dj-place-desktop-header';
  const edge=text('span','','dj-place-edge-drag');edge.setAttribute('aria-hidden','true');
  const titleGroup=document.createElement('div');titleGroup.className='dj-place-header-title';
  const kicker=text('span',/보건소$/.test(p.name)?'보건소':p.type,'dj-place-kicker');
  const title=text('h3',p.name);
  titleGroup.append(kicker,title);
  const headerActions=document.createElement('div');headerActions.className='dj-place-header-actions';
  header.append(edge,titleGroup,headerActions);
  root.append(header);
  const body=document.createElement('div');body.className='dj-place-body';root.append(body);
  if(fromResultMap&&typeof onBack==='function'){
    const back=document.createElement('button');back.type='button';back.className='dj-place-result-back';back.textContent='‹ 검색 결과 지도로 돌아가기';
    back.addEventListener('click',()=>{popup?.once('close',onBack);closeButton.click();});body.append(back);
  }

  const infoCard=document.createElement('section');infoCard.className='dj-place-info-card';
  const meta=document.createElement('div');meta.className='dj-place-meta';infoCard.append(meta);body.append(infoCard);
  const addressRow=row(meta,'도로명 주소',p.address||'');
  const phoneRow=row(meta,'전화번호',p.phone||'');
  const siteRow=row(meta,'홈페이지','');
  // Hidden must win over legacy mobile card display rules.
  const show=(node,on)=>{node.hidden=!on;if(on)node.style.removeProperty('display');else node.style.setProperty('display','none','important');};
  const external=document.createElement('a');external.className='dj-place-official-lookup';
  external.href='https://map.naver.com/p/search/'+encodeURIComponent(p.address?p.name+' '+p.address:p.name+' '+p.lng+','+p.lat);
  external.target='_blank';external.rel='noopener noreferrer';external.textContent='외부 지도에서 상세정보 확인';
  if(!layerContent)infoCard.append(external);
  const kakaoButton=document.createElement('button');kakaoButton.type='button';kakaoButton.className='dj-place-official-lookup';kakaoButton.textContent='카카오맵 시설정보 조회';
  const kakaoResult=document.createElement('section');kakaoResult.setAttribute('aria-live','polite');
  show(kakaoResult,false);show(kakaoButton,false);
  if(!layerContent)infoCard.append(kakaoButton,kakaoResult);
  function syncFacts(){
    addressRow.querySelector('strong').textContent=p.address||'';
    phoneRow.querySelector('strong').textContent=p.phone||'';
    show(addressRow,Boolean(p.address));show(phoneRow,Boolean(p.phone));show(siteRow,Boolean(p.website));
    show(meta,Boolean(p.address||p.phone||p.website));
    show(external,!p.address||!p.phone||!p.website);
    show(infoCard,Boolean(layerContent||p.note||p.address||p.phone||p.website||!external.hidden));
  }
  function displayWebsite(){
    if(!p.website)return;
    const value=siteRow.querySelector('strong')||siteRow.querySelector('a');
    if(!value)return;
    const link=document.createElement('a');link.href=p.website;link.target='_blank';link.rel='noopener noreferrer';
    const hostname=new URL(p.website).hostname.replace(/^www\./,'');
    link.textContent=`홈페이지 열기 (${hostname})`;value.replaceWith(link);
  }
  displayWebsite();syncFacts();
  if(p.note)infoCard.append(text('p',p.note,'dj-place-note'));
  if(layerContent)infoCard.replaceChildren(layerContent);

  const routeActions=document.createElement('div');routeActions.className='dj-place-route-actions';
  for(const [which,label] of [['start','출발'],['end','도착']]){
    const button=document.createElement('button');button.type='button';button.className=`dj-place-route-button dj-place-route-${which}`;
    button.textContent=label;
    button.setAttribute('aria-label',which==='start'?'여기서 출발':'여기로 도착');
    button.title=which==='start'?'여기서 출발':'여기로 도착';
    button.addEventListener('click',event=>{
      event.preventDefault();
      event.stopPropagation();
      // The route owner validates the endpoint and dismisses this specific
      // facility BEFORE revealing its editor. Rejected endpoints keep the sheet.
      const request={which,place:{name:p.name,lng:p.lng,lat:p.lat,kind:'facility',address:p.address},dismiss:()=>popup?.remove(),accepted:false};
      window.dispatchEvent(new CustomEvent('dongjak:route-select',{detail:request}));
    });
    routeActions.append(button);
  }
  headerActions.append(routeActions);

  // Save directly without opening a second surface; groups are managed in Saved Places.
  const personalActions=document.createElement('div');personalActions.className='dj815-place-actions';

  const saveButton=document.createElement('button');saveButton.type='button';saveButton.className='dj854-place-favorite';
  saveButton.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/></svg>';
  const syncFavorite=({saved=isPlaceSaved(p),error=false}={})=>{
    saveButton.setAttribute('aria-pressed',String(Boolean(saved)));
    const label=error?'저장 공간을 확인해 주세요.':saved?'즐겨찾기 해제':'즐겨찾기 추가';
    saveButton.setAttribute('aria-label',label);saveButton.title=label;
    saveButton.dataset.error=error?'true':'false';
  };
  syncFavorite();
  saveButton.addEventListener('click',()=>{
    const result=toggleSavedPlace(p);
    if(result.ok){syncFavorite({saved:result.saved});}
    else syncFavorite({saved:isPlaceSaved(p),error:true});
  });
  const shareButton=document.createElement('button');shareButton.type='button';shareButton.className='dj856-place-share';
  shareButton.setAttribute('aria-label','장소 공유');shareButton.title='장소 공유';
  shareButton.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.7 6.6-4.4m-6.6 7.4 6.6 4.4"/></svg>';
  shareButton.addEventListener('click',()=>{void shareMapUrl(placeShareUrl(p),`${p.name} · 동작지도`);});
  personalActions.append(saveButton,shareButton);
  if(!layerContent)headerActions.append(personalActions);

  const closeButton=document.createElement('button');closeButton.type='button';closeButton.className='dj-place-header-close';
  closeButton.setAttribute('aria-label','시설 정보 닫기');closeButton.title='닫기';
  closeButton.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  const disposeCloseInput=bindReliablePopupClose(closeButton,()=>{
    markAiSurfaceDismissal();
    document.dispatchEvent(new CustomEvent('dongjak:facility-dismiss-start'));
    const element=popup?.getElement?.();
    const motion=element?.querySelector?.('.maplibregl-popup-content');
    if(element?.dataset.dj912ImmediateDismiss==='true'||!sharedSheet||!motion||window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){popup?.remove();return;}
    if(element.dataset.dj870Closing==='true')return;
    element.dataset.dj870Closing='true';element.style.pointerEvents='none';
    let closed=false,closeWatchdog=0;
    const finish=()=>{if(closed)return;closed=true;window.clearTimeout(closeWatchdog);popup?.remove();};
    // Native cleanup must run even if another surface cancels the motion.
    closeWatchdog=window.setTimeout(finish,1000);
    if(window.DongjakWindowMotion){window.DongjakWindowMotion.close(motion,finish);return;}
    finish();
  });
  header.append(closeButton);
  // Dispose the tap fallback with the native MapLibre popup lifecycle.

  if(!layerContent)recordRecentPlace(p);
  
  const aiSection=document.createElement('section');aiSection.className='dj-place-ai-section';if(!layerContent)body.append(aiSection);
  aiSection.append(text('strong','AI 시설 안내','dj-place-ai-heading'));
  const lacksFacilityEvidence=()=>/OpenStreetMap|OSM/i.test(p.source||'')&&!/횡단보도|횡단|crossing/i.test(p.type||'')&&![p.address,p.phone,p.website].some(v=>String(v||'').trim());
  const unverifiedDescription='등록된 위치 외에 시설의 현재 운영 여부와 연락처를 확인하지 못했습니다. 방문 전 최신 시설 정보를 확인해 주세요.';
  const fallbackDescription=lacksFacilityEvidence()?unverifiedDescription:facilityFallbackDescription(p.name,p.type);
  const policeNotice=isFormerPoliceFacility(p.name)||isUnverifiedPoliceFacility(p.name)||isRepurposedPoliceFacility(p.name);
  const hasInsightEvidence=()=>Boolean(verifiedPlaceRecord(p.name)&&p.address&&(p.phone||p.website));
  show(aiSection,Boolean(!layerContent&&policeNotice));
  const feedback=text('div',fallbackDescription,'dj-place-ai-response');
  feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');aiSection.append(feedback);
  const actions=document.createElement('div');actions.className='dj-place-actions';aiSection.append(actions);
  const retry=document.createElement('button');retry.type='button';retry.className='dj-place-action dj-place-ai';
  retry.textContent='AI 설명 다시 시도';retry.hidden=true;actions.append(retry);
  if(policeNotice)aiSection.querySelector('.dj-place-ai-heading').textContent='시설 이용 안내';
  const reviewController=layerContent?null:installPlaceReviews(body,p);
  const aiEndpoint=String(import.meta.env?.VITE_PLACE_AI_API_URL||'/api/place-insight');
  const controllerAI=new AbortController();
  if(!layerContent&&!policeNotice&&(!p.address||!p.phone||!p.website)){
    const kakaoSignal=controllerAI.signal;
    const renderKakaoLink=url=>{
      if(!/^https:\/\/place\.map\.kakao\.com\/\d+$/.test(url||''))return;
      const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='카카오맵 상세정보';kakaoResult.append(link);show(kakaoResult,true);
    };
    const renderKakaoFacts=place=>{
      kakaoResult.replaceChildren();
      const facts=document.createElement('div');facts.className='dj-place-meta';
      if(place.address)row(facts,'주소',place.address);
      if(place.phone)row(facts,'전화번호',place.phone);
      kakaoResult.append(text('small','카카오맵 · 실시간 조회'),facts);
      renderKakaoLink(place.url);show(kakaoButton,false);
    };
    let cachedLink='';
    const cached=kakaoSession.get(p);
    if(cached)renderKakaoFacts(cached);
    else{
      // Saved link lookup only; no provider request until a tap.
      const params=new URLSearchParams({name:p.name,lng:String(p.lng),lat:String(p.lat)});
      fetch('/api/facility-kakao?'+params,{signal:kakaoSignal,cache:'no-store'}).then(r=>r.ok?r.json():null).then(data=>{
        if(kakaoSignal.aborted||kakaoSession.get(p))return;
        if(data?.link){cachedLink=data.link;kakaoResult.replaceChildren();renderKakaoLink(data.link);}
        if(data?.enabled)show(kakaoButton,true);
      }).catch(()=>{});
    }
    kakaoButton.addEventListener('click',async()=>{
      if(kakaoButton.disabled||kakaoSignal.aborted)return;
      const cached=kakaoSession.get(p);if(cached){renderKakaoFacts(cached);return;}
      kakaoButton.disabled=true;kakaoButton.textContent='조회 중…';
      try{
        const response=await fetch('/api/facility-kakao',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:p.name,lng:p.lng,lat:p.lat}),signal:kakaoSignal,cache:'no-store'});
        const data=await response.json();if(kakaoSignal.aborted)return;
        if(!response.ok||!data.place){
          kakaoResult.replaceChildren(text('p',data.status==='not_found'?'일치하는 시설을 찾지 못했습니다.':'카카오맵 정보를 불러오지 못했습니다.'));show(kakaoResult,true);
          if(cachedLink)renderKakaoLink(cachedLink);
          return;
        }
        // Provider facts remain in current page memory, never in p, AI or persistent storage.
        if(document.visibilityState!=='hidden')kakaoSession.put(p,data.place);
        renderKakaoFacts(data.place);
      }catch{if(!kakaoSignal.aborted){kakaoResult.replaceChildren(text('p','카카오맵 조회에 실패했습니다.'));show(kakaoResult,true);if(cachedLink)renderKakaoLink(cachedLink);}}
      finally{kakaoButton.disabled=false;kakaoButton.textContent='카카오맵 시설정보 조회';}
    });
  }
  popup=new maplibregl.Popup({offset:22,maxWidth:'min(520px, calc(100vw - 24px))',closeButton:false,anchor:'top',className:'dj-place-detail-popup'})
    .setLngLat([p.lng,p.lat]).setDOMContent(root).addTo(map);
  popup.on('close',disposeCloseInput);
  // The sheet does not exist before addTo(). Measuring it beforehand placed
  // the pin beneath a tall iPhone card. One post-layout camera move only.
  const focusSelectedPlace=()=>{
    if(!popup?.getElement?.()?.isConnected)return;
    try{
      const isPhone=window.matchMedia?.('(max-width:699px)')?.matches===true;
      const offsetY=isPhone?usableMapSelectionOffset({map,panel:popup.getElement(),doc:document,win:window}):0;
      map.easeTo?.({center:[p.lng,p.lat],zoom:Math.max(15.4,map.getZoom?.()||0),
        offset:[0,offsetY],duration:380});
    }catch(error){console.info('[시설 가시영역 중심 이동]',error?.message);}
  };
  if(typeof window.requestAnimationFrame==='function')window.requestAnimationFrame(focusSelectedPlace);
  else focusSelectedPlace();

  // Shared mobile-first detail sheet: the non-interactive part of the header is the gesture
  // surface at every viewport. Swipe up to expand; down to collapse or dismiss. Actions retain
  // ordinary click semantics. The map anchor never changes.
  if(sharedSheet){
    const popupElement=popup.getElement?.();
    // Shared coordinator animates only the inner content; old parent fades compete with it.
    if(window.matchMedia?.('(max-width:699px)')?.matches&&popupElement){popupElement.style.setProperty('animation','none','important');popupElement.style.setProperty('transition','none','important');popupElement.style.setProperty('opacity','1','important');}
    const INTERACTIVE='button,a,input,textarea,select,label,summary,[role="button"]';
    let gesture=null;
    const reset=()=>clearMobileSheetDrag(popupElement);
    const down=event=>{
      if(!popupElement||popupElement.dataset.dj870Closing==='true'||gesture||event.isPrimary===false)return;
      if(event.button!==undefined&&event.button!==0)return;
      if(event.target?.closest?.(INTERACTIVE))return;
      window.DongjakWindowMotion?.cancel(popupElement.querySelector('.maplibregl-popup-content'));
      interruptMobileSheetMotion(popupElement);
      gesture={id:event.pointerId,x:event.clientX,y:event.clientY,lastY:event.clientY,lastTime:performance.now(),velocity:0,delta:0,active:false,upLimit:Math.max(0,popupElement.getBoundingClientRect().top-16)};
      if(typeof event.pointerId==='number')try{header.setPointerCapture?.(event.pointerId);}catch{}
      event.stopPropagation();return true;
    };
    const move=event=>{
      if(!gesture||gesture.id!==event.pointerId)return;
      const now=performance.now();gesture.velocity=(event.clientY-gesture.lastY)/Math.max(1,now-gesture.lastTime);
      gesture.lastY=event.clientY;gesture.lastTime=now;gesture.delta=event.clientY-gesture.y;
      if(!gesture.active){if(Math.abs(gesture.delta)<7)return;if(Math.abs(event.clientX-gesture.x)>Math.abs(gesture.delta)){gesture=null;reset();return;}gesture.active=true;}
      popupElement.classList.add('dj-sheet-dragging');
      const offset=sheetDragOffset(gesture.delta,gesture.upLimit);
      popupElement.style.setProperty('--dj-sheet-drag-y',`${offset}px`);
      popupElement.style.setProperty('translate',`0 ${offset}px`,'important');
      popupElement.style.setProperty('transition','none','important');
      popupElement.style.setProperty('--dj-sheet-drag-opacity','1');
      if(event.cancelable)event.preventDefault();event.stopPropagation();
    };
    const finish=event=>{
      if(!gesture||gesture.id!==event.pointerId)return;
      const {delta,velocity,active}=gesture;gesture=null;
      if(!active){reset();return;}
      const action=sheetStageAction(delta,velocity,popupElement.classList.contains('dj871-sheet-expanded'));
      if(action==='expand'){setMobileSheetExpanded(popupElement,true,document,window);}
      else if(action==='collapse'){
        setMobileSheetExpanded(popupElement,false,document,window);
      }else if(action==='dismiss'&&popupElement){
        markAiSurfaceDismissal();
        document.dispatchEvent(new CustomEvent('dongjak:facility-dismiss-start'));
        popupElement.style.setProperty('--dj-sheet-drag-y',`${delta}px`);
        dismissMobileSheet(popupElement,document,window,()=>popup?.remove());
      }else settleMobileSheetDrag(popupElement,window);
      event.stopPropagation();
    };
    const disposeDrag=bindHeaderDragInput(header,window,{down,move,up:finish,cancel:()=>{gesture=null;settleMobileSheetDrag(popupElement,window);}});
    popup.on('close',disposeDrag);
  }
  // The same header drag and edge-dismiss behavior is used on every viewport.
  if(!sharedSheet)enableAnchoredPopupDragging(popup,titleGroup);
  // Ephemeral selection pin: same verified POI coordinate, not an invented location.
  const pin=createSelectedLocationPin(document);pin.setAttribute('aria-hidden','true');
  // Keep the selected pin offset consistent with the shared detail sheet.
  const mobilePin=true;
  const marker=fromResultMap?null:new maplibregl.Marker({element:pin,anchor:'bottom',offset:[0,mobilePin?-15:-4]})
    .setLngLat([p.lng,p.lat]).addTo(map);
  popup.on('close',()=>{reviewController?.close();});
  popup.on('close',()=>{controllerAI.abort();marker?.remove();});
  const cachedInfo=mem.get(cacheKey(p));
  let enriched=Promise.resolve();
  if(!layerContent&&(!p.phone||!p.address||!p.website)){
    const controller=new AbortController();
    popup.on('close',()=>controller.abort());
    enriched=enrich(p,controller.signal).then(found=>{
      if(controller.signal.aborted||controllerAI.signal.aborted)return;
      if(!p.phone&&found.phone)p.phone=verifiedPhone(found.phone);
      if(!p.address&&found.address)p.address=placeData({...p,address:found.address}).address;
      if(!p.website&&found.website){p.website=verifiedWeb(found.website);displayWebsite();}
      syncFacts();
    }).catch(()=>{}); // Unknown fields stay hidden; never show provider error strings.
  }
  let pending=false;
  async function loadExplanation(){
    if(controllerAI.signal.aborted||pending||isFormerPoliceFacility(p.name)||isUnverifiedPoliceFacility(p.name)||isRepurposedPoliceFacility(p.name))return;
    if(!hasInsightEvidence())return;
    pending=true;retry.hidden=true;
    try{
      // Give fast, verified OSM enrichment a chance, but never delay the popup
      // behind a potentially unavailable third-party Overpass endpoint.
      await Promise.race([enriched,new Promise(resolve=>setTimeout(resolve,cachedInfo?0:800))]);
      if(controllerAI.signal.aborted)return;
      if(!hasInsightEvidence())return;
      const memoKey=cacheKey(p);
      if(aiMemo.has(memoKey)){feedback.textContent=aiMemo.get(memoKey);show(aiSection,true);return;}
      const res=await fetch(aiEndpoint,{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify(p),signal:controllerAI.signal});
      const data=await res.json().catch(()=>({}));
      if(!res.ok)throw new Error([data.message||'AI 안내를 생성하지 못했습니다.',data.code?`(오류 코드: ${data.code})`:''].filter(Boolean).join(' '));
      const insight=String(data.text||'').trim();
      if(data.templateFallback||!insight||insight===fallbackDescription||/확인하지 못했|설명 내용이 없|현재 이용할 수 없|정보가 부족/.test(insight))return;
      feedback.textContent=insight;show(aiSection,true);
      if(aiMemo.size>180)aiMemo.delete(aiMemo.keys().next().value);aiMemo.set(memoKey,insight);
    }catch{ /* No empty or failed AI card. */ }
    finally{pending=false;}
  }
  retry.addEventListener('click',loadExplanation);
  // Do not generate generic advice for unverified or sparse facilities.
  if(!layerContent&&!policeNotice&&hasInsightEvidence())void loadExplanation();
  return popup;
}
