import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const svg=html.match(/<svg[^>]*class="map-startup-route"[^>]*>[\s\S]*?<\/svg>/)[0];
const firstPaint=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
function prepaint(nav){
  const classes=new Set();
  const root={dataset:{},style:{},classList:{toggle(name,enabled){if(enabled)classes.add(name);else classes.delete(name);}}};
  vm.runInNewContext(firstPaint,{navigator:nav,window:{matchMedia:()=>({matches:false})},document:{documentElement:root,getElementById:()=>null}});
  return classes;
}
test('mobile first paint chooses the radial fade without waiting for the bundle',()=>{
  for(const nav of [{userAgent:'iPhone'},{userAgent:'Android'},{platform:'MacIntel',maxTouchPoints:5}])assert.ok(prepaint(nav).has('dj-startup-mobile'));
  assert.ok(!prepaint({userAgent:'Windows Chrome',platform:'Win32'}).has('dj-startup-mobile'));
  assert.match(html,/html:is\(\[data-dj-platform="ios-pwa"\],\[data-dj-platform="android"\],\.dj-startup-mobile:not\(\[data-dj-platform\]\)\) \.map-startup-route > \.map-startup-map-art\{/);
});
test('elliptical alpha fade has opaque center and transparent outer edge',()=>{
  assert.match(svg,/<radialGradient id="dj-startup-map-gradient" cx="50%" cy="50%" r="50%">/);
  assert.match(svg,/<stop offset="0%" stop-color="white" stop-opacity="1"\/>/);
  assert.match(svg,/<stop offset="68%" stop-color="white" stop-opacity="1"\/>/);
  assert.match(svg,/<stop offset="84%" stop-color="white" stop-opacity="\.85"\/>/);
  assert.match(svg,/<stop offset="94%" stop-color="white" stop-opacity="\.30"\/>/);
  assert.match(svg,/<stop offset="100%" stop-color="white" stop-opacity="0"\/>/);
  assert.match(svg,/<mask id="dj-startup-map-fade" maskUnits="objectBoundingBox" maskContentUnits="objectBoundingBox"/);
});
test('only the map image is masked; progress path and markers remain independent',()=>{
  assert.match(html,/\.map-startup-route > \.map-startup-map-art\{\s*-webkit-mask:url\(#dj-startup-map-fade\);mask:url\(#dj-startup-map-fade\);/);
  const art=svg.match(/<image[^>]*>/g);
  assert.equal(art.length,1);
  assert.match(art[0],/class="map-startup-map-art" href="\/icons\/startup-road-map\.webp"/);
  assert.equal((svg.match(/class="map-startup-map-art"/g)||[]).length,1);
  assert.doesNotMatch(svg,/\bmask="/);
  const foreground=svg.slice(svg.indexOf('</defs>')+7).replace(art[0],'');
  assert.match(foreground,/id="map-startup-route-fill"/);
  assert.match(foreground,/id="map-startup-route-pin"/);
  assert.match(foreground,/id="map-startup-route-dot"/);
  assert.match(foreground,/id="map-startup-pin-shape"[^>]*stroke="#fff"/);
});
