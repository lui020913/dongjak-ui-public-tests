import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CURRENT_SIX_FACTORS} from '../src/pri-data.mjs';
import {compareCompositePriRoutes,visualizeCompositePriRoutes,normalizeRoutePriFactors} from '../src/pri-route-exposure.mjs';

const routes={standard:{coords:[[126.94,37.5],[126.9415,37.5]]},gentle:{coords:[[126.94,37.501],[126.9415,37.501]]}};
const segment=(id,coords,lighting,other)=>({id,geometry:{type:'LineString',coordinates:coords},scores:Object.fromEntries(CURRENT_SIX_FACTORS.map(k=>[k,k==='lighting'?lighting:other])),evidence:{}});
const bundle=()=>({segments:[segment('a',routes.standard.coords,95,20),segment('b',routes.gentle.coords,10,90)]});

test('default six and selected factors actually change route recommendation and coloring',()=>{
 const b=bundle();
 assert.deepEqual(normalizeRoutePriFactors(),[...CURRENT_SIX_FACTORS]);
 assert.deepEqual(compareCompositePriRoutes(routes,b),compareCompositePriRoutes(routes,b,[...CURRENT_SIX_FACTORS]));
 assert.equal(compareCompositePriRoutes(routes,b).recommendation,'gentle');
 const result=compareCompositePriRoutes(routes,b,['lighting']);
 assert.equal(result.recommendation,'standard');
 assert.equal(result.standard.risk,5);
 assert.equal(result.gentle.risk,90);
 assert.deepEqual(result.selectedFactors,['lighting']);
 const visuals=visualizeCompositePriRoutes(routes,b,['lighting']);
 assert.equal(visuals.standard.features[0].properties.tone,'low');
 assert.equal(visuals.gentle.features[0].properties.tone,'severe');
});

test('custom subset excludes missing and modeled observations; invalid empty selections rejected',()=>{
 const b=bundle();
 b.segments[0].evidence.lighting={modeled:true};
 assert.equal(compareCompositePriRoutes(routes,b,['lighting']).standard.risk,null);
 assert.equal(compareCompositePriRoutes(routes,b,['lighting']).recommendation,null);
 assert.equal(visualizeCompositePriRoutes(routes,b,['lighting']).standard.features[0].properties.tone,'unknown');
 b.segments[1].scores.crossing=null;
 assert.equal(compareCompositePriRoutes(routes,b,['lighting','crossing']).gentle.risk,null);
 assert.throws(()=>normalizeRoutePriFactors([]),RangeError);
 assert.throws(()=>normalizeRoutePriFactors(['nonexistent']),RangeError);
 assert.deepEqual(normalizeRoutePriFactors(['lighting','lighting']),['lighting']);
});

test('route markers and dialogs have explicit lifecycle guards',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 assert.ok(main.includes("drawRouteMarkers(picking||preview||guiding||app.dataset.transitComparison==='true')"));
 assert.ok(main.includes('routeEndpointMarkerKeys[key]===next'));
 assert.ok(main.includes('routeCandidateMarker?.remove()'));
 assert.ok(main.includes("window.addEventListener('pagehide'"));
 assert.ok(main.includes('routeRequestGeneration'));
 const pref=readFileSync(new URL('../src/route-pri-preferences.js',import.meta.url),'utf8');
 assert.ok(pref.includes('if(isOpen())return'));
 assert.doesNotMatch(pref,/showModal|createElement\('dialog'\)/);
 assert.ok(pref.includes('controllers=new WeakMap()'));
 assert.ok(pref.includes('apply.disabled=count===0'));
 assert.ok(pref.includes('selected=next;'));
 assert.ok(pref.includes('finish();if(changed)onApply'));
});

test('mobile PRI labels keep Korean words together in native and shadow route cards',()=>{
 const css=readFileSync(new URL('../src/route-pri-preferences.css',import.meta.url),'utf8');
 assert.match(css,/:root:is\(\[data-dj-platform="ios-pwa"\],\[data-dj-platform="android"\]\)\{--dj-pri-word-break:keep-all;--dj-pri-overflow-wrap:normal;--dj-pri-text-wrap:balance\}/);
 assert.match(css,/\.dj-route-pri-factors label>span\{word-break:var\(--dj-pri-word-break,inherit\);overflow-wrap:var\(--dj-pri-overflow-wrap,inherit\);text-wrap:var\(--dj-pri-text-wrap,inherit\)\}/);
});

test('mobile PRI cards fill available width while retaining compact height and desktop defaults',()=>{
 const css=readFileSync(new URL('../src/route-pri-preferences.css',import.meta.url),'utf8');
 assert.ok(css.includes('--dj-pri-grid-max:100%;--dj-pri-grid-gap:5px;--dj-pri-card-height:44px'));
 assert.ok(css.includes('--dj-pri-card-font:11px'));
 assert.ok(css.includes('max-width:var(--dj-pri-grid-max,none)'));
 assert.ok(css.includes('min-height:var(--dj-pri-card-height,52px)'));
 assert.ok(css.includes('font-size:var(--dj-pri-card-font,12px)'));
 assert.ok(css.includes('width:var(--dj-pri-check-size,18px)'));
});


test('mobile route mode and PRI actions remain outside the single scroll container',()=>{
 const source=readFileSync(new URL('../src/route-screen-v3.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../src/route-screen-v3.css',import.meta.url),'utf8');
 const pri=readFileSync(new URL('../src/route-pri-preferences.js',import.meta.url),'utf8');
 assert.match(source,/class="transit-mode-toggle"[\s\S]*?<div class="route-content">[\s\S]*?data-pri-slot[\s\S]*?<div class="dj-route-pri-footer" data-pri-footer hidden/);
 assert.ok(source.includes("['ios-pwa','android'].includes(host.dataset.djPlatform)?q('[data-pri-footer]'):null"));
 assert.ok(css.includes('.route-content{display:contents}'));
 assert.ok(css.includes('display:flex;flex-direction:column;overflow:hidden'));
 assert.ok(css.includes('min-height:0;min-width:0;overflow-y:auto;overflow-x:hidden'));
 assert.ok(css.includes('.route-panel > .transit-mode-toggle{flex:0 0 auto}'));
 assert.ok(css.includes('flex:0 0 auto;margin:0;padding-top:4px'));
 assert.ok(pri.includes('const destination=footer||body;'));
 assert.ok(pri.includes('if(footer)footer.hidden=!expanded;'));
 assert.ok(pri.includes('if(footer)footer.hidden=true;'));
 assert.ok(pri.includes('if(footer)footer.hidden=false;'));
});
