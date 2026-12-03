/** Shared mobile window motion policy, used by CSS and JS owners. */
export const WINDOW_MOTION=Object.freeze({open:350,close:300,easing:'cubic-bezier(.25,.20,.40,1)'});
function cubicProgress(t,x1,x2,y1=0,y2=1){
  const x=Math.max(0,Math.min(1,Number(t)||0));let lo=0,hi=1;
  for(let i=0;i<18;i++){const k=(lo+hi)/2,u=1-k;const bx=3*u*u*k*x1+3*u*k*k*x2+k*k*k;if(bx<x)lo=k;else hi=k;}
  if(x===0||x===1)return x;
  const k=(lo+hi)/2,u=1-k;return 3*u*u*k*y1+3*u*k*k*y2+k*k*k;
}
export function windowMotionProgress(t){return cubicProgress(t,.25,.40,.20,1);}
export function windowMotionFrame(progress,opening,distance,height,docked=false){
  const p=windowMotionProgress(progress),offset=Math.max(0,distance)*(opening?1-p:p);
  return {offset,opacity:1,clip:docked?Math.min(Math.max(0,height),offset):0};
}

/**
 * Unified visible fade layered onto the existing sheet translation.
 * The slide's geometry remains the sole movement owner; tab replacements
 * still use their faster stationary transition and dialogs stay in place.
 */
export function sheetFadeOpacity(progress,opening,startOpacity){
  const input=Math.max(0,Math.min(1,Number(progress)||0));
  const p=windowMotionProgress(Math.max(0,Math.min(1,(input-.06)/.88)));
  const from=Number.isFinite(startOpacity)?Math.max(0,Math.min(1,startOpacity)):(opening?.12:1);
  const to=opening?1:.07;
  return from+(to-from)*p;
}

/** Confirmations are stationary; fade the entire overlay and backdrop together. */
export const CONFIRM_MOTION=Object.freeze({open:200,close:180});
export const TAB_MOTION=Object.freeze({open:145,close:105});
// Existing full-screen tab motion policy; no new transition owner.
export const TAB_SURFACE_MOTION=Object.freeze({contentReveal:260,mapReturn:220,dissolve:300,normalFrameCap:48,primaryFrameCap:32});
export function tabSurfaceProgress(elapsed,duration=TAB_SURFACE_MOTION.dissolve){return Math.max(0,Math.min(1,(Number(elapsed)||0)/Math.max(1,duration)));}
export function tabSurfaceAlpha(progress){const p=Math.max(0,Math.min(1,Number(progress)||0));return p*p*(3-2*p);}
export function tabSurfaceFrameDelta(delta,primary=false){return Math.max(0,Math.min(primary?TAB_SURFACE_MOTION.primaryFrameCap:TAB_SURFACE_MOTION.normalFrameCap,Number(delta)||0));}
// Keep at least two intermediate samples even when the map drops frames.
// At normal 60/120Hz the combined 250ms target retains smooth intermediate frames.
export function tabMotionFrameDelta(delta){return Math.max(0,Math.min(32,Number(delta)||0));}
export function confirmMotionOpacity(progress,opening){const p=cubicProgress(progress,.42,.58);return opening?p:1-p;}

// Apple HIG / WWDC fluid motion principles; web-specific tuning, not UIKit constants.
export const INTERACTION_MOTION=Object.freeze({press:100,tab:240,settle:350,feedback:220,spring:'cubic-bezier(.22,.80,.32,1.04)'});
export function rubberBand(delta,limit=72){
  const d=Number(delta)||0,l=Math.max(1,Number(limit)||72);
  return Math.sign(d)*l*(1-1/(1+Math.abs(d)*.55/l));
}
export function sheetDragOffset(delta,upLimit,expandable=true){
  const d=Number(delta)||0,min=expandable?-Math.max(0,Number(upLimit)||0):0;
  return d<min?min+rubberBand(d-min):d;
}
export function projectedDrag(delta,velocity){
  return (Number(delta)||0)+Math.max(-180,Math.min(180,(Number(velocity)||0)*110));
}
export function continuationOffset(offset,progress,opening,distance){
  const p=windowMotionProgress(progress),to=opening?0:Math.max(0,distance);
  return offset+(to-offset)*p;
}

/** A downward drag in an expanded sheet must first collapse it. */
export function sheetStageAction(delta,velocity,expanded,expandable=true){const d=Number(delta)||0,p=projectedDrag(d,velocity);if(expandable&&expanded)return d>=28?'collapse':'settle';if(expandable&&d<-25&&p<-65)return 'expand';return d>90||(d>45&&p>105)?'dismiss':'settle';}

// Shared frame/fallback start for sheet geometry transitions. Exactly one
// callback commits the motion; interruption cancels both pending callbacks.
export function scheduleWindowMotionStart(win,begin,delay=80){
 let frame=null,timer=null,settled=false;
 const clear=()=>{if(frame!==null){win.cancelAnimationFrame?.(frame);frame=null;}if(timer!==null){win.clearTimeout(timer);timer=null;}};
 const start=()=>{if(settled)return;settled=true;clear();begin();};
 if(typeof win.requestAnimationFrame==='function')frame=win.requestAnimationFrame(start);
 if(!settled)timer=win.setTimeout(start,delay);
 return ()=>{settled=true;clear();};
}

/** Public mobile timings; desktop and unclassified test fixtures keep legacy policy. */
export const MOBILE_DESIGN_MOTION=Object.freeze({press:120,selection:200,tab:250,popup:250,sheet:300,settings:250});
export function usesMobileDesign(doc){return ['ios-pwa','android'].includes(doc?.documentElement?.dataset?.djPlatform);}
export function mobileDesignDuration(doc,role,fallback){return usesMobileDesign(doc)?(MOBILE_DESIGN_MOTION[role]??fallback):fallback;}
