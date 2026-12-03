/** Map-loading gate: initial vector tiles and district layers.
 * External timetable, news and individual bus stop responses are NOT global
 * prerequisites. On timeout the user can continue rather than being trapped. */
export function createMapStartupLoader({map,documentRef=globalThis.document,timeoutMs=8500,requireSettledMap=false,isMapSettled=()=>true}={}){
  const element=documentRef?.getElementById?.('map-startup-overlay');
  const message=documentRef?.getElementById?.('map-startup-message');
  const button=documentRef?.getElementById?.('map-startup-continue');
  const route=documentRef?.getElementById?.('map-startup-route-fill');
  const dot=documentRef?.getElementById?.('map-startup-route-dot');
  const pin=documentRef?.getElementById?.('map-startup-pin-shape');
  if(!element)return {baseReady(){},boundaryReady(){},transportReady(){},error(){},dismiss(){},isCovering(){return false;}};
  // Milestone-based visual estimate, not network-byte progress. Optional
  // transit/live data stays outside the initial navigable-map gate.
  const win=documentRef?.defaultView||globalThis;
  const done={base:false,boundary:false};
  let ended=false,renderQueued=false,complete=false,recoveryOffered=false;
  let progress=0,timer=null,finishTimer=null,frame=null;
  let routeFrame=null,visual=0,routeLength=0;
  try{routeLength=route?.getTotalLength?.()||0;}catch{}
  const reduced=()=>Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const requestFrame=fn=>typeof win.requestAnimationFrame==='function'
    ?win.requestAnimationFrame(fn):win.setTimeout(fn,16);
  const cancelFrame=id=>typeof win.requestAnimationFrame==='function'
    ?win.cancelAnimationFrame?.(id):win.clearTimeout(id);
  const stage=text=>{if(message&&!ended&&message.textContent!==text)message.textContent=text;};
  const paintRoute=value=>{
    visual=value;
    if(!route||!dot||!routeLength)return;
    route.setAttribute('stroke-dasharray',`${value*100} 100`);
    route.setAttribute('visibility',value>0?'visible':'hidden');
    const p=route.getPointAtLength(routeLength*value);
    dot.setAttribute('transform',`translate(${p.x} ${p.y})`);
    dot.setAttribute('visibility',value>0&&value<1?'visible':'hidden');
    pin?.setAttribute('fill',value>=1?'#0a9770':'#91b5a4');
  };
  const animateRoute=target=>{
    if(!route||!dot||!routeLength)return;
    if(routeFrame!==null)cancelFrame(routeFrame);
    routeFrame=null;
    if(reduced()){paintRoute(target);return;}
    const from=visual;
    let started=null;
    const tick=now=>{
      routeFrame=null;
      if(ended||element.hidden)return;
      if(started===null)started=now;
      const t=Math.min(1,Math.max(0,(now-started)/280));
      paintRoute(from+(target-from)*(1-(1-t)**2));
      if(t<1)routeFrame=requestFrame(tick);
    };
    // Without a native animation frame use a synchronous update, avoiding a
    // second timer loop and handling browsers with reduced animation support.
    if(typeof win.requestAnimationFrame!=='function'){paintRoute(target);return;}
    routeFrame=requestFrame(tick);
  };
  const advance=value=>{
    if(ended||element.hidden||value<=progress)return;
    progress=Math.min(1,value);
    element.style.setProperty('--start-progress',String(progress));
    animateRoute(progress);
  };
  const dismiss=()=>{
    if(ended)return;
    ended=true;
    if(timer!==null)win.clearTimeout(timer);
    if(finishTimer!==null)win.clearTimeout(finishTimer);
    if(frame!==null)cancelFrame(frame);
    frame=null;
    if(routeFrame!==null)cancelFrame(routeFrame);
    routeFrame=null;
    button?.removeEventListener('click',dismiss);
    map?.off?.('idle',onIdle);
    if(requireSettledMap)map?.off?.('render',onRender);
    element.classList.add('is-hidden');
    element.setAttribute('aria-busy','false');
    if(reduced())element.hidden=true;
    else win.setTimeout(()=>{element.hidden=true;},350);
  };
  const update=(rendered=false)=>{
    if(ended||complete||element.hidden)return;
    if(!done.base){
      if(!recoveryOffered)stage('지도를 불러오는 중입니다');
      return;
    }
    advance(.58);
    if(!done.boundary){
      if(!recoveryOffered)stage('동작구 지도 정보를 준비하고 있습니다');
      return;
    }
    advance(.87);
    if(!recoveryOffered)stage('지도 화면을 표시하고 있습니다');
    // A mobile completion needs a real map render AFTER the final boundary
    // and camera commit, not only two unrelated browser animation frames.
    if(requireSettledMap&&(!rendered||!isMapSettled()))return;
    // Queue once even if map idle, duplicate callbacks, or late transit arrive.
    if(renderQueued)return;
    renderQueued=true;
    frame=requestFrame(()=>{
      frame=requestFrame(()=>{
        frame=null;
        if(ended||element.hidden)return;
        if(requireSettledMap&&!isMapSettled()){
          renderQueued=false;
          map?.triggerRepaint?.();
          return;
        }
        complete=true;
        if(timer!==null)win.clearTimeout(timer);
        if(button)button.hidden=true;
        advance(1);
        stage('지도 준비가 완료되었습니다');
        // Let the route reach its endpoint before starting the overlay fade.
        finishTimer=win.setTimeout(dismiss,reduced()?0:420);
      });
    });
  };
  function onIdle(){update();}
  function onRender(){update(true);}
  const recover=()=>{
    if(ended||complete||element.hidden)return;
    // Do not fake a full bar when taking the existing degraded/timeout path.
    if(done.base&&!requireSettledMap){dismiss();return;}
    recoveryOffered=true;
    stage('일부 지도 자료 연결이 지연되고 있습니다');
    if(button)button.hidden=false;
  };
  timer=win.setTimeout(recover,timeoutMs);
  button?.addEventListener('click',dismiss);
  map?.on?.('idle',onIdle);
  if(requireSettledMap)map?.on?.('render',onRender);
  element.setAttribute('data-dj-startup-controller','true');
  advance(.12);
  return {
    baseReady(){if(!ended){done.base=true;update();}},
    boundaryReady(){if(!ended){done.boundary=true;update();if(requireSettledMap)map?.triggerRepaint?.();}},
    transportReady(){/* Optional layer: never blocks or completes initial startup. */},
    error(){recover();},
    isCovering(){return !ended&&!element.hidden&&!element.classList.contains('is-hidden');},
    dismiss
  };
}
