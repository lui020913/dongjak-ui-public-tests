// Research switches are never enabled by the normal launch or render-lab=all.
export function gpuLabFlags(search=''){
 const options=new Set((new URLSearchParams(search).get('gpu-lab')||'').split(','));
 return {trainAtlas:options.has('atlas'),tipCompositor:options.has('tip')};
}
// Train artwork already shares identical pixels for lit/unlit; headlights
// are owned by a distinct layer. Preserve legacy IDs outside the experiment.
export function trainArtworkVariants(compact=false){return compact?[true]:[true,false];}
export function trainArtworkLit(lit,compact=false){return compact||Boolean(lit);}
// One scratch image, no persistent additional per-sprite pixel allocations.
// putImageData copies synchronously; callers must not retain the scratch.
export function createSpriteUploadScratch(){
 let image=null;
 return (ctx,art)=>{if(!image||image.width!==art.width||image.height!==art.height){image=ctx.createImageData(art.width,art.height);}
  image.data.set(art.data);ctx.putImageData(image,0,0);
 };
}
