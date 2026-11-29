import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startNavigationCompass,signedHeadingDelta,deviceCompassHeading} from '../src/navigation-experience.js';

test('stationary phone rotation supplies absolute heading independently of GPS fixes',()=>{
 const listeners=new Map(),headings=[];let now=0;
 const win={DeviceOrientationEvent:class {},addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:type=>listeners.delete(type)};
 const compass=startNavigationCompass(win,value=>headings.push(value),{now:()=>now,interval:100});
 listeners.get('deviceorientation')({webkitCompassHeading:350,webkitCompassAccuracy:10});
 now=150;listeners.get('deviceorientation')({webkitCompassHeading:10,webkitCompassAccuracy:10});
 assert.equal(headings.length,2);assert.equal(headings[0],350);assert.ok(Math.abs(signedHeadingDelta(headings[1],3))<.01);
 assert.equal(deviceCompassHeading({absolute:true,alpha:270}),90);
 assert.equal(signedHeadingDelta(5,355),10);
 compass.stop();assert.equal(listeners.size,0);
});
test('one ground-aligned GPS marker is shared by all three modes',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 assert.match(main,/gpsCompass=startNavigationCompass\(window,updateGpsDirection\)/);
 const renderer=readFileSync(new URL('../src/ground-gps-renderer.mjs',import.meta.url),'utf8');
 assert.match(renderer,/'circle-pitch-alignment':'map'/);
 assert.match(renderer,/'icon-pitch-alignment':'map','icon-rotation-alignment':'map'/);
 assert.match(main,/signedHeadingDelta\(heading,gpsArrowRotation\)/);
 assert.doesNotMatch(main,/heading-map\.getBearing\(\)/);
 assert.match(main,/gpsRenderer.set\(gpsLastPosition,gpsArrowRotation\)/);
 assert.match(main,/if\(owner!==gpsPositionOwner\(\)\|\|!pos.every\(Number.isFinite\)\)return false/);
 assert.match(main,/if\(time<gpsLastFixAt\)return false/);
 for(const owner of ['map','walk','transit'])assert.ok(main.includes("paintGpsPosition('"+owner+"'"));
 assert.doesNotMatch(main,/\b(?:navMarker|transitGuideMarker)\b/);
 assert.equal((main.match(/gpsRenderer\?\?=createGroundGpsRenderer/g)||[]).length,1);
 assert.match(main,/if\(wasGuiding\)releaseGuideGpsMarker\(\)/);
 assert.match(main,/if\(wasActive\)releaseGuideGpsMarker\(\)/);
});
