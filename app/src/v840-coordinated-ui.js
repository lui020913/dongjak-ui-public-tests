/** v8.4.0 - one coherent mobile shell state: home, panels, search, hints and theme consent. */
import './v840-coordinated-ui.css';
import {setClassIfChanged,setHiddenIfChanged} from './idle-ui-work.mjs';
import {MAP_TIP_MESSAGES,PRIMARY_PANELS,TRANSIENT_PANELS,hasOpenMapWindow,normalizeBottomTabs} from './v840-ui-core.js';
export {MAP_TIP_MESSAGES,hasOpenMapWindow,normalizeBottomTabs} from './v840-ui-core.js';
export function installCoordinatedShell(doc=document,win=window){
 const app=doc.getElementById('app'),nav=doc.getElementById('bottom-nav');
 if(!app||!nav||app.dataset.dj840Installed)return ()=>{};
 app.dataset.dj840Installed='1';
 const label=doc.createElement('button');label.type='button';label.id='dj840-map-tip';
 label.setAttribute('role','button');label.setAttribute('aria-label','지도 이용 TIP 열기 · 눌러서 지도 조작 안내 보기');
 label.setAttribute('aria-live','off');label.tabIndex=0;
 const tipMark=doc.createElement('strong');tipMark.textContent='TIP';
 const tipViewport=doc.createElement('span');tipViewport.className='dj840-tip-copy-viewport';
 const tipText=doc.createElement('span');tipText.className='dj840-tip-copy';tipText.textContent=MAP_TIP_MESSAGES[0];
 tipViewport.append(tipText);label.append(tipMark,tipViewport);app.append(label);
 const openGuideFromTip=()=>doc.getElementById('map-gesture-guide-open')?.click();
 label.addEventListener('click',openGuideFromTip);
 const onTipKeydown=event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();openGuideFromTip();}
 };
 label.addEventListener('keydown',onTipKeydown);
 // Show the same hints in the ? panel. The list can be collapsed to save space.
 const guide=doc.getElementById('map-gesture-guide');
 const tipGuide=doc.createElement('section');tipGuide.id='dj841-guide-tips';
 const guideToggle=doc.createElement('button');guideToggle.type='button';guideToggle.className='dj852-tip-toggle';
 guideToggle.setAttribute('aria-expanded','false');guideToggle.setAttribute('aria-controls','dj841-guide-tip-list');
 guideToggle.innerHTML='<span class="map-guide-disclosure-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 22h4M8 14a7 7 0 1 1 8 0l-1 2H9z"/></svg><span>지도 이용 TIP</span></span><span class="dj852-tip-chevron" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>';
 const guideList=doc.createElement('ul');guideList.id='dj841-guide-tip-list';guideList.hidden=true;tipGuide.classList.add('is-collapsed');
 const phoneGuide=['ios-pwa','android'].includes(doc.documentElement?.dataset?.djPlatform)||/iPhone|Android/i.test(win.navigator?.userAgent||'');
 const guideTopics=[['실시간 교통정보','역·정류장을 눌러 도착정보를 확인하세요.'],['장소 검색','병원·약국·공원 등 주변 시설을 찾아보세요.'],['안전정보 레이어','보호구역·사고정보·보행 취약도 등을 선택하세요.'],['현재 위치','위치 버튼으로 내 위치를 확인하세요.'],['맞춤형 길찾기','경유지와 도보 평가 항목을 설정하세요.'],['AI 안전정보','지도 사용법과 보행안전 정보를 질문해 보세요.']];
 for(const [i,item] of MAP_TIP_MESSAGES.entries()){const li=doc.createElement('li');if(phoneGuide&&guideTopics[i]){const title=doc.createElement('strong'),desc=doc.createElement('span');[title.textContent,desc.textContent]=guideTopics[i];li.append(title,desc);}else li.textContent=item;guideList.append(li);}
 tipGuide.append(guideToggle,guideList);
 if(guide){const body=guide.querySelector('.dj856-guide-body');(body||guide).append(tipGuide);}
 let tip=0,queued=false,tipTransitionToken=0,hideTimer=0,tipFadeTimer=0,searchFocusTimer=0,tipDeadlineTimer=0,tipScheduledDeadline=null,disposed=false;
 label.hidden=true;
 const isIdleMap=()=>app.dataset.tab==='map'&&app.dataset.communityPicking!=='true'&&app.dataset.djPriVisible!=='true'&&!hasOpenMapWindow(doc,app)
   &&app.dataset.dj860AutoResolved==='true'&&app.dataset.djHudGuideHandoff!=='true'
   &&!doc.querySelector('#map-startup-overlay:not([hidden]),#dj860-onboarding:not([hidden]),#map-gesture-guide:not([hidden]):not([data-dj810-animating="closing"])');
 const showTip=()=>{
   if(hideTimer){win.clearTimeout(hideTimer);hideTimer=0;}
   if(app.dataset.djUserTipDismissed==='true'||app.dataset.djPriVisible==='true')return;
   if(label.hidden){
     setHiddenIfChanged(label,false);setClassIfChanged(label,'is-visible',false);
     (win.requestAnimationFrame||((fn)=>win.setTimeout(fn,0)))(()=>{if(!disposed&&isIdleMap()){setClassIfChanged(label,'is-visible',true);scheduleTipDeadline();}});
   }else setClassIfChanged(label,'is-visible',true);
 };
 const hideTip=()=>{
   // A sheet owns the screen immediately; do not leave a floating hint under its edge.
   if(app.dataset.communityPicking==='true'||app.dataset.djPriVisible==='true'||hasOpenMapWindow(doc,app)){
     if(hideTimer){win.clearTimeout(hideTimer);hideTimer=0;}
     setClassIfChanged(label,'is-visible',false);setHiddenIfChanged(label,true);return;
   }
   if(label.hidden||hideTimer)return;
   setClassIfChanged(label,'is-visible',false);
   hideTimer=win.setTimeout(()=>{hideTimer=0;if(!label.classList.contains('is-visible'))setHiddenIfChanged(label,true);},240);
 };
 const advanceTip=()=>{
   const next=(tip+1)%MAP_TIP_MESSAGES.length;
   const visible=!label.hidden&&label.classList.contains('is-visible')&&isIdleMap();
   const token=++tipTransitionToken;
   const updateText=()=>{
     tipFadeTimer=0;
     if(disposed||token!==tipTransitionToken)return;
     tip=next;tipText.textContent=MAP_TIP_MESSAGES[tip];
     tipText.classList.remove('dj852-tip-copy-fade');
     label.dataset.djTipReadUntil=String(Date.now()+10000);
     scheduleTipDeadline();
   };
   if(!visible){updateText();return;}
   // Keep the TIP pill itself visible; fade only its changing sentence.
   tipText.classList.add('dj852-tip-copy-fade');
   if(tipFadeTimer)win.clearTimeout(tipFadeTimer);
   tipFadeTimer=win.setTimeout(updateText,170);
 };
 const sync=()=>{
   if(disposed||queued)return;queued=true;
   (win.requestAnimationFrame||((fn)=>win.setTimeout(fn,0)))(()=>{
     queued=false;if(disposed)return;
     normalizeBottomTabs(doc,app);
     if(isIdleMap()&&app.dataset.djUserTipDismissed!=='true')showTip();
     else hideTip();
     scheduleTipDeadline();
   });
 };
 const onCommunityPickerVisibility=()=>{if(app.dataset.communityPicking==='true')hideTip();else sync();};
 win.addEventListener('dongjak:community-picker-visibility',onCommunityPickerVisibility);
 const observers=[];
 const observe=(node,opts)=>{if(!node)return;const o=new MutationObserver(sync);o.observe(node,opts);observers.push(o);};
 observe(app,{attributes:true,attributeFilter:['data-tab','data-search-open','data-dj910-sheet-open','data-dj-pri-visible','data-dj-user-tip-dismissed','class']});
 const surfaceIds=new Set([...PRIMARY_PANELS,...TRANSIENT_PANELS,'map-startup-overlay']);
 const panelObserver=new MutationObserver(records=>{
   if(records.some(r=>r.type==='attributes'?surfaceIds.has(r.target.id):[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(surfaceIds.has(n.id)||n.matches?.('.dj-place-detail-popup')||[...surfaceIds].some(id=>n.querySelector?.('#'+id))))))sync();
 });
 panelObserver.observe(app,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','aria-hidden','class','data-dj810-animating']});
 observers.push(panelObserver);
 app.addEventListener('transitionend',sync,true);
 app.addEventListener('animationend',sync,true);
 // Schedule at the actual reading deadline instead of polling twice a second.
 function scheduleTipDeadline(){
   if(disposed||doc.hidden||app.dataset.tab!=='map'||app.dataset.djPriVisible==='true'||!isIdleMap()||label.hidden||!label.classList.contains('is-visible')||tipFadeTimer){if(tipDeadlineTimer)win.clearTimeout(tipDeadlineTimer);tipDeadlineTimer=0;tipScheduledDeadline=null;return;}
   if(!label.dataset.djTipReadUntil)label.dataset.djTipReadUntil=String(Date.now()+10000);
   const deadline=Number(label.dataset.djTipReadUntil);
   if(tipDeadlineTimer&&tipScheduledDeadline===deadline)return;
   if(tipDeadlineTimer)win.clearTimeout(tipDeadlineTimer);
   tipScheduledDeadline=deadline;
   tipDeadlineTimer=win.setTimeout(()=>{
     tipDeadlineTimer=0;tipScheduledDeadline=null;
     if(disposed||doc.hidden||!isIdleMap()||label.hidden||!label.classList.contains('is-visible')||tipFadeTimer)return;
     if(Date.now()<Number(label.dataset.djTipReadUntil)){scheduleTipDeadline();return;}
     advanceTip();sync();
   },Math.max(0,deadline-Date.now()));
 }
 const onDocumentVisibility=()=>{scheduleTipDeadline();if(!doc.hidden)sync();};
 doc.addEventListener('visibilitychange',onDocumentVisibility);
 const selectedMap=()=>{
   if(win.matchMedia('(max-width:699px)').matches){delete app.dataset.djUserTipDismissed;setClassIfChanged(label,'is-visible',false);setHiddenIfChanged(label,true);}
   const picker=doc.getElementById('admin-dong-picker');if(picker)picker.hidden=true;
   const overview=doc.getElementById('overview-sheet');if(overview)overview.hidden=true;
   sync();
 };
 const mapNavButton=nav.querySelector('[data-tab="map"]');
 mapNavButton?.addEventListener('click',selectedMap);
 const afterClose=(event)=>{
   // Keep original controller as the sole owner of the layer state; collapse visual expansion only.
   const target=event.target.closest?.('#map-safety-close,#map-options-mobile-close,#map-options-desktop-close,#map-safety-backdrop,[data-close-page],#news-close-to-map,#admin-dong-close,.dj-sheet-chrome-close,#dj832-data-sheet .dj832-sheet-close');
   if(!target)return;
   win.queueMicrotask?.(()=>{
     for(const b of doc.querySelectorAll('#dj-v794-toolbar .dj832-expanded')){
       b.classList.remove('dj832-expanded');b.setAttribute('aria-expanded','false');
     }
     doc.dispatchEvent(new CustomEvent('dj836:close-overlay-tools'));
     sync();
   });
 };
 doc.addEventListener('click',afterClose);
 const search=doc.getElementById('map-quick-search');
 const onSearchFocusOut=()=>{
   if(searchFocusTimer)win.clearTimeout(searchFocusTimer);
   searchFocusTimer=win.setTimeout(()=>{searchFocusTimer=0;sync();},0);
 };
 search?.addEventListener('focusin',sync);
 search?.addEventListener('focusout',onSearchFocusOut);
 sync();
 return ()=>{
   disposed=true;tipTransitionToken++;
   if(hideTimer)win.clearTimeout(hideTimer);
   if(tipFadeTimer)win.clearTimeout(tipFadeTimer);
   if(searchFocusTimer)win.clearTimeout(searchFocusTimer);
   win.removeEventListener('dongjak:community-picker-visibility',onCommunityPickerVisibility);
   app.removeEventListener('transitionend',sync,true);
   app.removeEventListener('animationend',sync,true);
   observers.forEach(o=>o.disconnect());if(tipDeadlineTimer)win.clearTimeout(tipDeadlineTimer);
   doc.removeEventListener('visibilitychange',onDocumentVisibility);
   doc.removeEventListener('click',afterClose);
   mapNavButton?.removeEventListener('click',selectedMap);
   search?.removeEventListener('focusin',sync);
   search?.removeEventListener('focusout',onSearchFocusOut);
   label.removeEventListener('click',openGuideFromTip);
   label.removeEventListener('keydown',onTipKeydown);
   label.remove();tipGuide.remove();
   delete app.dataset.dj840Installed;
 };
}
if(typeof document!=='undefined'){
 const boot=()=>installCoordinatedShell();
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
}
