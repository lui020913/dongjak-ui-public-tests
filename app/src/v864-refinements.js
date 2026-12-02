/* v8.6.4 — disclosure animations and stable guide/transit UI interactions. */
import './v864-refinements.css';

export function installV864Refinements(doc=document,win=window){
  const cleanups=[];
  const guide=doc.getElementById('map-gesture-guide');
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
    if(opening){const body=guide.querySelector('.dj856-guide-body');const section=trigger===summary?install:tips;
      // Keep the active heading visible without moving the document or dialog.
      if(body&&section){const delta=section.getBoundingClientRect().top-body.getBoundingClientRect().top;if(delta<0||delta>body.clientHeight-44)body.scrollTop+=delta;}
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
