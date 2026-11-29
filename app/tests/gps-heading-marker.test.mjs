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
 assert.match(main,/pitchAlignment:'map',rotationAlignment:'map'/);
 assert.match(main,/signedHeadingDelta\(heading,gpsArrowRotation\)/);
 assert.doesNotMatch(main,/heading-map\.getBearing\(\)/);
 assert.match(main,/marker\.append\(pulse,arrow\)/);
 assert.match(main,/if\(owner!==gpsPositionOwner\(\)\|\|!pos.every\(Number.isFinite\)\)return false/);
 assert.match(main,/if\(time<gpsLastFixAt\)return false/);
 for(const owner of ['map','walk','transit'])assert.ok(main.includes("paintGpsPosition('"+owner+"'"));
 assert.doesNotMatch(main,/\b(?:navMarker|transitGuideMarker)\b/);
 assert.equal((main.match(/gpsMarker=new maplibregl\.Marker/g)||[]).length,1);
 assert.match(main,/if\(wasGuiding\)releaseGuideGpsMarker\(\)/);
 assert.match(main,/if\(wasActive\)releaseGuideGpsMarker\(\)/);
});
