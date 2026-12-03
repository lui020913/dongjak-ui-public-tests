/* v8.6.4 — disclosure animations and stable guide/transit UI interactions. */
import './v864-refinements.css';
import {installEnvironment} from './browser-install-menu.mjs';

export function installV864Refinements(doc=document,win=window){
  const cleanups=[];
  const guide=doc.getElementById('map-gesture-guide');
  const installHelp=guide?.querySelector('details.dj803-ios-install-help');
  const environment=installEnvironment(win);
  if(installHelp&&environment.platform!=='other'){
    const installed=environment.mode==='pwa'||environment.mode==='native';
    if(installed){installHelp.open=false;installHelp.hidden=true;installHelp.querySelector('summary')?.setAttribute('aria-expanded','false');}
    else if(environment.platform==='android'){
      const label=installHelp.querySelector('.map-guide-disclosure-label span');if(label)label.textContent='Android에서 앱처럼 사용하기';
      installHelp.setAttribute('aria-label','Android 홈 화면 앱 안내');
      const caption=installHelp.querySelector('.dj856-ios-install-caption');if(caption)caption.textContent='Chrome · 홈 화면 추가';
      const steps=installHelp.querySelectorAll('.dj856-ios-install-steps>div>span');
      ['Chrome에서 동작하는 안전지도를 엽니다.','브라우저 메뉴(⋮)를 누릅니다.','앱 설치 또는 홈 화면에 추가를 선택합니다.'].forEach((text,i)=>{if(steps[i])steps[i].textContent=text;});
    }
  }
  // One disclosure owner, with no delayed height writes or extra observers.
  // Both disclosures share a state transition; the dialog itself never resizes.
  const onDisclosure=event=>{
    const trigger=event.target.closest?.('summary,.dj852-tip-toggle');
    if(!trigger||!guide?.contains(trigger))return;
    const install=guide.querySelector('details.dj803-ios-install-help');
    const summary=install?.querySelector('summary');
    const tips=guide.querySelector('#dj841-guide-tips');
    const toggle=tips?.querySelector('.dj852-tip-toggle');
    const list=tips?.querySelector('#dj841-guide-tip-list');
    if(trigger!==summary&&trigger!==toggle)return;
    event.preventDefault();
    const opening=trigger===summary?!install.open:Boolean(list?.hidden);
    if(install){install.open=trigger===summary&&opening;summary?.setAttribute('aria-expanded',String(install.open));}
    if(list&&toggle){const expanded=trigger===toggle&&opening;list.hidden=!expanded;tips.classList.toggle('is-collapsed',!expanded);toggle.setAttribute('aria-expanded',String(expanded));}
    const body=guide.querySelector('.dj856-guide-body');const section=trigger===summary?install:tips;
    if(body&&section){
      // The scroll area, not the dialog, moves. Show the complete active heading
      // and as much of its newly opened content as the viewport allows.
      if(opening){const rect=body.getBoundingClientRect();const target=section.getBoundingClientRect();
        if(target.bottom>rect.bottom-8){const delta=Math.min(target.top-rect.top-8,target.bottom-rect.bottom+8);if(delta>0)body.scrollTop+=delta;}
        else if(target.top<rect.top+8)body.scrollTop+=target.top-rect.top-8;
      }
    }
  };
  guide?.addEventListener('click',onDisclosure);
  cleanups.push(()=>guide?.removeEventListener('click',onDisclosure));

  // Keep the first-run guide from being reopened by a stale delayed timer.
  // The map-control owner handles actual visibility; this only marks a close
  // as a completed initial presentation when the X is pressed.
  const close=doc.getElementById('map-gesture-guide-close');
  const onGuideClose=()=>{
    try{win.sessionStorage.setItem('dj-map-guide-initial-shown-v7121','1');}catch{}
  };
  close?.addEventListener('click',onGuideClose,true);
  cleanups.push(()=>close?.removeEventListener('click',onGuideClose,true));

  return ()=>cleanups.forEach(fn=>fn());
}

if(typeof document!=='undefined'&&typeof window!=='undefined'){
  const start=()=>installV864Refinements(document,window);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
}
