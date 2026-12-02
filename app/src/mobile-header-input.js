// One window-level continuation listener per gesture event. The accepted
// header owns its pointer/touch stream; inactive sheets never process moves.
// Touch and pointer streams are mutually exclusive on touch-capable browsers.
const hubs=new WeakMap();
const OPTIONS={capture:true,passive:false};
function acquireHub(win){
 let hub=hubs.get(win);if(hub)return hub;
 const pointers=new Map(),touches=new Map();let refs=0;
 const pointerMove=e=>pointers.get(e.pointerId)?.move(e);
 const endPointer=(e,aborted)=>{const owner=pointers.get(e.pointerId);if(!owner)return;pointers.delete(e.pointerId);(aborted?owner.cancel:owner.up)(e);};
 const touchMove=e=>{for(const t of Array.from(e.touches||[])){const owner=touches.get(t.identifier);if(owner){if(e.cancelable)e.preventDefault();owner.move(owner.normalize(e,t));}}};
 const endTouch=(e,aborted)=>{for(const t of Array.from(e.changedTouches||[])){const owner=touches.get(t.identifier);if(!owner)continue;touches.delete(t.identifier);if(e.cancelable)e.preventDefault();(aborted?owner.cancel:owner.up)(owner.normalize(e,t));}};
 const handlers=[['pointermove',pointerMove],['pointerup',e=>endPointer(e,false)],['pointercancel',e=>endPointer(e,true)]];
 const touchCapable=typeof win.TouchEvent==='function'||'ontouchstart' in win;
 if(touchCapable)handlers.push(['touchmove',touchMove],['touchend',e=>endTouch(e,false)],['touchcancel',e=>endTouch(e,true)]);
 for(const [type,fn] of handlers)win.addEventListener(type,fn,OPTIONS);
 hub={pointers,touches,touchCapable,retain(){refs++;},release(owner){
  for(const map of [pointers,touches])for(const [id,value] of map)if(value===owner)map.delete(id);
  if(--refs===0){for(const [type,fn] of handlers)win.removeEventListener(type,fn,OPTIONS);hubs.delete(win);}
 }};
 hubs.set(win,hub);return hub;
}
export function bindHeaderDragInput(header,win,{down,move,up,cancel}){
 const hub=acquireHub(win);hub.retain();let disposed=false;
 const normalize=(e,t)=>({
  pointerId:'touch:'+t.identifier,clientX:t.clientX,clientY:t.clientY,
  target:e.target,currentTarget:header,pointerType:'touch',isPrimary:true,
  cancelable:e.cancelable,preventDefault:()=>{if(e.cancelable)e.preventDefault()},
  stopPropagation:()=>e.stopPropagation()
 });
 const owner={move,up,cancel,normalize};
 const pd=e=>{
  if(disposed||(e.pointerType==='touch'&&hub.touchCapable)||hub.pointers.has(e.pointerId))return;
  if(down(e)===true&&!disposed)hub.pointers.set(e.pointerId,owner);
 };
 const ts=e=>{
  if(disposed||e.touches.length!==1)return;
  const t=e.changedTouches[0];if(!t||hub.touches.has(t.identifier))return;
  if(down(normalize(e,t))!==true||disposed)return;
  hub.touches.set(t.identifier,owner);
  if(e.cancelable)e.preventDefault();
 };
 header.addEventListener('pointerdown',pd,OPTIONS);
 if(hub.touchCapable)header.addEventListener('touchstart',ts,OPTIONS);
 return ()=>{
  if(disposed)return;disposed=true;
  header.removeEventListener('pointerdown',pd,OPTIONS);
  if(hub.touchCapable)header.removeEventListener('touchstart',ts,OPTIONS);
  hub.release(owner);
 };
}
