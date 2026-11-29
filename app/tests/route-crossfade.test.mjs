import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');

test('route crossfade covers real native surfaces and honors reduced motion',()=>{
  const css=read('route-crossfade.css'),ui=read('route-experience-20261123.js');
  assert.match(ui,/import '\.\/route-crossfade\.css'/);
  for(const id of ['route-map-card','nav-live-card','route-pick-hint','route-transit-confirm','route-search-confirm','dj-route-turn-banner','dj-walk-arrival','dj-route-pri-dialog','dj-route-pri-preferences-dialog'])assert.ok(css.includes('#'+id),id);
  assert.match(css,/display 220ms allow-discrete/);
  assert.match(css,/@starting-style/);
  assert.match(css,/prefers-reduced-motion: no-preference/);
  assert.match(css,/not\(\.dj-reduced-animation\)/);
  assert.match(css,/not\(\[data-dj-primary-transition\]\)/);
  assert.match(css,/not\(\.dj-sheet-dragging\)/);
  assert.doesNotMatch(css,/#map[\s,{]/);
  assert.match(ui,/if\(crossfade\(\)\)\{byId\(id\)\?\.click\(\);return;\}/);
});
test('search and comparison reveal incoming content without waiting for exit completion',()=>{
  const search=read('route-screen-v3.js'),css=read('route-screen-v3.css'),comparison=read('transit-route-comparison.js'),transitCSS=read('transit-route-comparison.css');
  assert.match(search,/delete view.dataset.searchOpen[\s\S]*?if\(wasVisible&&!host.hidden&&!crossfade\)/);
  assert.match(css,/\.search-screen\[hidden\]\{opacity:0/);
  assert.match(comparison,/delete view.dataset.transitResults;[\s\S]*?cancelSurfaceMotion\(panel\);\s*panel.hidden=true;panel.inert=true/);
  assert.doesNotMatch(comparison,/exitSurface\(panel/);
  assert.match(transitCSS,/\.transit-results\[hidden\]\{display:none!important/);
  assert.match(comparison,/ghost.inert=true;ghost.setAttribute\('aria-hidden','true'\)/);
  assert.match(comparison,/panel.hidden=true;panel.inert=true[\s\S]*?panel.style.setProperty\('display','none','important'\)/);
  assert.match(comparison,/panel.style.setProperty\('display','none','important'\)/);
  assert.match(comparison,/function show\(ps\)\{clearOutgoing\(\)/);
  assert.match(transitCSS,/opacity:0;visibility:hidden;pointer-events:none;transition:opacity 220ms/);
  assert.match(transitCSS,/prefers-reduced-motion:reduce/);
});
test('detail and guide do not stack the old fallback on supported browsers',()=>{
  const detail=read('transit-route-detail.js'),css=read('route-crossfade.css');
  assert.match(detail,/if\(!crossfade\(\)\)revealSurface\(root\)/);
  assert.match(detail,/root.hidden=true;root.inert=true;if\(!crossfade\(\)\)root.replaceChildren\(\)/);
  for(const name of ['.dj-tr-start','.dj-tr-step-guide','.dj-tr-guide-body'])assert.ok(css.includes(name));
});
