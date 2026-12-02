import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TAB_SURFACE_MOTION,tabSurfaceProgress,tabSurfaceAlpha,tabSurfaceFrameDelta} from '../src/mobile-window-motion.js';
import {facilitySymbolLayout} from '../src/v912-poi-presentation.js';
const read=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
test('one palette declaration per semantic token; compatibility aliases preserve approved colors',()=>{
 const css=read('theme-contract.css');
 const palette={bg:'#edf3ef',surface:'#ffffff',raised:'#e9f2ed',ink:'#20312e',muted:'#53675e',line:'#d3e0d8',selected:'#e1ecec',accent:'#0d8875'};
 for(const [key,value] of Object.entries(palette)){
  const declarations=[...css.matchAll(new RegExp('--dj-theme-'+key+':([^;]+);','g'))].map(x=>x[1]);
  assert.deepEqual(declarations,[value],key);
 }
 const aliases=[...css.matchAll(/(--[\w-]+):var\(--dj-theme-([\w-]+),(#[a-f0-9]+)\)!important;/g)];
 assert.ok(aliases.length>=30);
 for(const [,alias,key,fallback] of aliases)assert.equal(fallback,palette[key],alias);
});
test('shared full-screen motion retains exact duration, smoothstep and delivered-frame caps',()=>{
 assert.equal(TAB_SURFACE_MOTION.dissolve,300);
 for(let t=0;t<=300;t+=10){const p=t/300;assert.equal(tabSurfaceProgress(t),p);assert.equal(tabSurfaceAlpha(p),p*p*(3-2*p));}
 assert.equal(tabSurfaceFrameDelta(100),48);
 assert.equal(tabSurfaceFrameDelta(100,true),32);
 assert.equal(tabSurfaceFrameDelta(-2),0);
 assert.match(read('bottom-tab-navigation.js'),/tabSurfaceAlpha\(p\)/);
 assert.match(read('primary-surface-transition.js'),/tabSurfaceAlpha\(progress\)/);
});
test('both existing native facility symbol sources use shared layout without changing semantic priorities',()=>{
 const a=facilitySymbolLayout(),b=facilitySymbolLayout();
 assert.deepEqual(a,b);assert.notEqual(a,b);assert.notEqual(a['text-font'],b['text-font']);
 assert.equal(a['icon-anchor'],'center');assert.equal(a['icon-allow-overlap'],false);assert.equal(a['icon-padding'],5);assert.equal(a['icon-optional'],false);
 assert.deepEqual(a['text-offset'],[0,1.25]);
 assert.match(read('civic-facility-layer.js'),/\.\.\.facilitySymbolLayout\(\)/);
 assert.match(read('seoul-official-facilities.js'),/\.\.\.facilitySymbolLayout\(\)/);
});

test('facility lifecycle removes its category, gesture and map subscriptions and stops fetch publication',()=>{
 const owner=read('seoul-official-facilities.js'),categories=read('v912-poi-presentation.js');
 assert.match(owner,/facilityControllers\.get\(map\)/);
 assert.match(owner,/lifetime\.abort\(\)/);
 assert.match(owner,/disposeFacilityCategories\(app\)/);
 assert.match(categories,/transitObserver\.disconnect\(\)/);
 assert.match(categories,/languageObserver\.disconnect\(\)/);
 assert.match(categories,/removeIntegration\(\);shell\.remove\(\)/);
});

test('live vehicle integration owns control listeners for exactly one mounted overlay lifetime',()=>{
 const code=read('features/liveTransit/integrate.js');
 assert.ok(code.indexOf("if(!controls)return null;")<code.indexOf("map.on?.('style.load',synchronizeRailStyle)"));
 assert.match(code,/toggleListeners\.push\(\[button,toggle\]\)/);
 assert.match(code,/for\(const \[button,toggle\] of toggleListeners\)button\.removeEventListener\('click',toggle\)/);
 assert.match(code,/if\(destroyed\)return;destroyed=true/);
});

test('sheet frame/fallback start is exclusive and cancelable',async()=>{
 const {scheduleWindowMotionStart}=await import('../src/mobile-window-motion.js');
 let id=0,calls=0;const frames=new Map(),timers=new Map();
 const win={requestAnimationFrame:f=>{frames.set(++id,f);return id;},cancelAnimationFrame:i=>frames.delete(i),setTimeout:f=>{timers.set(++id,f);return id;},clearTimeout:i=>timers.delete(i)};
 const stop=scheduleWindowMotionStart(win,()=>calls++);
 const frame=[...frames.values()][0],fallback=[...timers.values()][0];frame();fallback();stop();
 assert.equal(calls,1);assert.equal(frames.size+timers.size,0);
 const cancel=scheduleWindowMotionStart(win,()=>calls++);const late=[...timers.values()][0];cancel();late();assert.equal(calls,1);assert.equal(frames.size+timers.size,0);
});
