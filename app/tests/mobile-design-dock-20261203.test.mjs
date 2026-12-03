import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MOBILE_DOCK_PATHS,syncMobileDockIcons} from '../src/v910-request-completion.js';
import {MOBILE_DESIGN_MOTION,mobileDesignDuration} from '../src/mobile-window-motion.js';
const tabs=['route','participate','map','news','mine'];
const fixture=platform=>{
 const icons=Object.fromEntries(tabs.map(tab=>[tab,{innerHTML:'original-'+tab,querySelector(){return this.innerHTML.includes('data-dj-dock-glyph')?{}:null;}}]));
 const doc={documentElement:{dataset:{djPlatform:platform}},querySelector:s=>icons[/data-tab="([^"]+)"/.exec(s)?.[1]]};return {doc,icons};
};
test('only mobile platforms receive one canonical five-tab icon set; repeated sync preserves markup and PC remains unchanged',()=>{
 assert.deepEqual(Object.keys(MOBILE_DOCK_PATHS),tabs);
 for(const platform of ['ios-pwa','android','pc-chromium']){
  const {doc,icons}=fixture(platform);const mobile=platform!=='pc-chromium';
  assert.equal(syncMobileDockIcons(doc,{}),mobile);
  for(const tab of tabs){if(mobile){assert.match(icons[tab].innerHTML,new RegExp('data-dj-dock-glyph="'+tab+'"'));assert.match(icons[tab].innerHTML,/stroke-width="1\.8"/);}else assert.equal(icons[tab].innerHTML,'original-'+tab);}
  const before=tabs.map(t=>icons[t].innerHTML);syncMobileDockIcons(doc,{});assert.deepEqual(tabs.map(t=>icons[t].innerHTML),before);
 }
});
test('mobile motion roles use the approved timings; desktop retains its existing values',()=>{
 assert.deepEqual(MOBILE_DESIGN_MOTION,{press:120,selection:200,tab:250,popup:250,sheet:300,settings:250});
 for(const platform of ['ios-pwa','android','pc-chromium']){const {doc}=fixture(platform);for(const [role,value] of Object.entries(MOBILE_DESIGN_MOTION))assert.equal(mobileDesignDuration(doc,role,987),platform==='pc-chromium'?987:value);}
 assert.equal(mobileDesignDuration({},'tab',220),220);
 const css=readFileSync(new URL('../src/theme-contract.css',import.meta.url),'utf8');assert.match(css,/--dj-ui-nav-press:120ms/);assert.match(css,/--dj-ui-nav-select:200ms/);assert.match(css,/prefers-reduced-motion:reduce/);
});
