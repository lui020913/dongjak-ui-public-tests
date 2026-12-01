/** Idempotent DOM writes and renderer-only mutation filtering. */
export function setAttributeIfChanged(node,name,value){
 if(!node)return false;const next=String(value);
 if(node.getAttribute(name)===next)return false;
 node.setAttribute(name,next);return true;
}
export function setTextIfChanged(node,value){
 if(!node||node.textContent===value)return false;
 node.textContent=value;return true;
}
export function setHiddenIfChanged(node,hidden){
 if(!node||node.hidden===Boolean(hidden))return false;
 node.hidden=Boolean(hidden);return true;
}
export function setClassIfChanged(node,name,on){
 if(!node?.classList||node.classList.contains(name)===Boolean(on))return false;
 node.classList.toggle(name,Boolean(on));return true;
}
// MapLibre's WebGL/vehicle canvas and internal marker DOM cannot change
// app panel layout. Never filter popup or map-control mutations.
export function rendererOnlyMutation(record){
 const target=record.target?.nodeType===1?record.target:record.target?.parentElement;
 if(!target?.closest?.('.maplibregl-canvas-container'))return false;
 if(target.closest('.maplibregl-popup,.maplibregl-control-container'))return false;
 if(record.type==='childList'){
   const changed=[...(record.addedNodes||[]),...(record.removedNodes||[])];
   return changed.length>0&&changed.every(n=>n.nodeType!==1||!n.matches?.('.maplibregl-popup,.maplibregl-control-container')&&!n.querySelector?.('.maplibregl-popup,.maplibregl-control-container'));
 }
 return record.type==='attributes';
}
export function hasUiMutation(records){return records.some(record=>!rendererOnlyMutation(record));}
