import test from 'node:test';import assert from 'node:assert/strict';
import {gpuLabFlags,trainArtworkVariants,trainArtworkLit,createSpriteUploadScratch} from '../src/gpu-lab.mjs';
import {ensureTrainImages} from '../src/features/liveTransit/index.js';
test('GPU research switches never alter standard launch or existing lab all',()=>{
 assert.deepEqual(gpuLabFlags(''),{trainAtlas:false,tipCompositor:false});assert.deepEqual(gpuLabFlags('?render-lab=all'),gpuLabFlags(''));
 assert.deepEqual(gpuLabFlags('?gpu-lab=atlas,tip'),{trainAtlas:true,tipCompositor:true});assert.deepEqual(trainArtworkVariants(),[true,false]);assert.deepEqual(trainArtworkVariants(true),[true]);assert.equal(trainArtworkLit(false,true),true);assert.equal(trainArtworkLit(false),false);
});
test('sprite upload reuses scratch without retaining or altering uploaded bytes',()=>{
 let made=0;const frames=[];const ctx={createImageData(w,h){made++;return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(img){frames.push([...img.data]);}};
 const upload=createSpriteUploadScratch();upload(ctx,{width:1,height:1,data:Uint8Array.of(1,2,3,4)});upload(ctx,{width:1,height:1,data:Uint8Array.of(5,6,7,8)});upload(ctx,{width:2,height:1,data:Uint8Array.of(1,2,3,4,5,6,7,8)});
 assert.equal(made,2);assert.deepEqual(frames,[[1,2,3,4],[5,6,7,8],[1,2,3,4,5,6,7,8]]);
});
test('compact train artwork registers exactly one identical image per line and facing',()=>{
 const art={width:96,height:96,data:new Uint8Array(96*96*4)};const atlas={get:()=>art};
 const fixture=()=>{const images=new Map();return {images,hasImage:id=>images.has(id),addImage:(id,im,options)=>images.set(id,{im,options}),updateImage:(id,im)=>images.set(id,{im,options:{pixelRatio:3}})};};
 const a=fixture(),b=fixture();assert.equal(ensureTrainImages(a,atlas),true);assert.equal(ensureTrainImages(b,atlas,false,undefined,true),true);assert.equal(a.images.size,b.images.size*2);for(const [id,value] of b.images){assert.deepEqual(a.images.get(id),value);assert.deepEqual(a.images.get(id+'-unlit'),value);}
});
