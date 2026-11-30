import test from 'node:test';import assert from 'node:assert/strict';import {correctElevation,STATION_AREAS,affectedTile,correctPixels} from '../src/local-terrain-surface.mjs';
test('only three local areas are leveled, normal hills preserved',()=>{for(const a of STATION_AREAS)assert.equal(correctElevation(...a.center,70),10);assert.equal(correctElevation(126.925,37.525,80),12);for(const p of [[126.95,37.50],[126.97,37.49],[126.96,37.52],[126.90,37.50]])assert.equal(correctElevation(...p,65),65);});
test('unaffected pixels remain byte identical',()=>{const a=new Uint8ClampedArray(64).fill(255),b=a.slice();assert.equal(affectedTile(12,100,100),false);assert.equal(correctPixels(a,4,4,12,100,100),0);assert.deepEqual(a,b);});
test('real tile bounds include Yeouido and preserve other pixels',()=>{const z=12,n=2**z,x=Math.floor((126.925+180)/360*n),y=Math.floor((1-Math.asinh(Math.tan(37.525*Math.PI/180))/Math.PI)/2*n);assert.equal(affectedTile(z,x,y),true);const a=new Uint8ClampedArray(256*256*4);for(let i=0;i<a.length;i+=4){a[i]=128;a[i+1]=60;a[i+3]=255;}assert.ok(correctPixels(a,256,256,z,x,y)>0);let flat=0,original=0;for(let i=0;i<a.length;i+=4){if(a[i]===128&&a[i+1]===12)flat++;if(a[i]===128&&a[i+1]===60)original++;}assert.ok(flat>0&&original>0);});


test('optimized terrain mask keeps every output byte identical to scalar elevation correction',async()=>{
 const {correctElevation,correctPixels,pixelCoordinates}=await import('../src/local-terrain-surface.mjs');
 const z=12,n=2**z,x=Math.floor((126.94+180)/360*n),y=Math.floor((1-Math.asinh(Math.tan(37.52*Math.PI/180))/Math.PI)/2*n),w=128,h=128;
 const a=new Uint8ClampedArray(w*h*4);for(let i=0;i<a.length;i+=4){a[i]=128;a[i+1]=42;a[i+2]=120;a[i+3]=255;}
 const b=a.slice();for(let j=0;j<h;j++)for(let i=0;i<w;i++){const k=(j*w+i)*4,[lng,lat]=pixelCoordinates(z,x,y,i+.5,j+.5,w,h),old=b[k]*256+b[k+1]+b[k+2]/256-32768,v=correctElevation(lng,lat,old);if(v===old)continue;const e=Math.max(0,Math.min(16777215,Math.round((v+32768)*256)));b[k]=(e>>16)&255;b[k+1]=(e>>8)&255;b[k+2]=e&255;}
 correctPixels(a,w,h,z,x,y);assert.deepEqual(a,b);
});
