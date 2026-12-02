// One scratch image, no persistent additional per-sprite pixel allocations.
// putImageData copies synchronously; callers must not retain the scratch.
export function createSpriteUploadScratch(){
 let image=null;
 return (ctx,art)=>{if(!image||image.width!==art.width||image.height!==art.height){image=ctx.createImageData(art.width,art.height);}
  image.data.set(art.data);ctx.putImageData(image,0,0);
 };
}
