// One deadline per idle resource, no polling. Generation guards also handle
// callbacks already dispatched when new work cancels the idle deadline.
export function createIdleResourceRelease(release,{delayMs=180000,schedule=setTimeout,cancel=clearTimeout}={}){
 let timer=null,generation=0;
 function clear(){generation++;if(timer!==null){cancel(timer);timer=null;}}
 function arm(){clear();const id=generation;timer=schedule(()=>{if(id!==generation)return;timer=null;generation++;release();},delayMs);timer?.unref?.();}
 return {clear,arm};
}
// Full-span, newly allocated tile views already own the exact bytes.
// Keep a copy for partial views; the caller owns/consumes the returned buffer.
export function exactOwnedBuffer(view){
 return view.buffer instanceof ArrayBuffer&&view.byteOffset===0&&view.byteLength===view.buffer.byteLength?view.buffer:view.slice().buffer;
}
