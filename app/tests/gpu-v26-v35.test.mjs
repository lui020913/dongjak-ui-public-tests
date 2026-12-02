import test from 'node:test';import assert from 'node:assert/strict';
import {createSpriteUploadScratch} from '../src/gpu-lab.mjs';
test('sprite upload reuses scratch without retaining or altering uploaded bytes',()=>{
 let made=0;const frames=[];const ctx={createImageData(w,h){made++;return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(img){frames.push([...img.data]);}};
 const upload=createSpriteUploadScratch();upload(ctx,{width:1,height:1,data:Uint8Array.of(1,2,3,4)});upload(ctx,{width:1,height:1,data:Uint8Array.of(5,6,7,8)});upload(ctx,{width:2,height:1,data:Uint8Array.of(1,2,3,4,5,6,7,8)});
 assert.equal(made,2);assert.deepEqual(frames,[[1,2,3,4],[5,6,7,8],[1,2,3,4,5,6,7,8]]);
});
