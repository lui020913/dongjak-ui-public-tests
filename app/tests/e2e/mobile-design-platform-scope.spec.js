import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const css=name=>readFileSync(new URL(`../../src/${name}`,import.meta.url),'utf8');
const componentStyles=['community-composer-portal.css','gps-safety-popup.css','mobile-first-overhaul.css','mobile-ui/current.css','phone-six-issues.css','safety-polish-v7104.css','theme-contract.css','v815-map-product.css','v817-dialog-search-safety.css','v8215-transit-auth-bus-sheet.css','v824-favorites.css','v832-mobile-interaction.css','v833-toolbar-personalization.css','v834-my-info.css','v835-news-style-drawer.css','v854-integrated-ui.css','v880-supabase-safety-ai.css'];

// Render the actual feature CSS on a small component fixture. This avoids network,
// map tiles and location services; the full app's own E2E suite remains separate.
test('mobile visual contract is isolated from PC, including narrow PC and iPad widths',async({page})=>{
  for(const [platform,width] of [['pc-chromium',1440],['pc-chromium',390],['ios-pwa',390],['android',390],['ios-pwa',820]]){
    await page.setViewportSize({width,height:900});
    await page.setContent(`<html data-theme="light" data-dj-platform="${platform}"><body><div id="app" data-theme="light"><div id="overview-sheet"><button id="overview-sheet-close" class="dj817-close-button"><svg class="dj817-x-svg" viewBox="0 0 24 24"><path d="M5 5L19 19"/></svg></button></div><div id="news-panel"><div class="dongjak-news-item">one</div><div class="dongjak-news-item">two</div><div class="dongjak-news-item">three</div></div><div id="mine-panel"><div class="dj815-my-places">favorites</div></div></div><div id="host"></div></body></html>`);
    for(const name of componentStyles)await page.addStyleTag({content:css(name)});
    await page.evaluate(([style,platform])=>{const host=document.querySelector('#host');host.dataset.djPlatform=platform;const shadow=host.attachShadow({mode:'open'});shadow.innerHTML=`<style>${style}</style><div class="tr-header"><div class="tr-head"><button><svg></svg></button></div></div>`;},[css('transit-route-comparison.css'),platform]);
    const mobile=platform!=='pc-chromium';
    const root=await page.locator('html').evaluate(e=>getComputedStyle(e).getPropertyValue('--dj-ui-close-size').trim());
    expect(root).toBe(mobile?'44px':'');
    const close=await page.locator('#overview-sheet-close').evaluate(e=>{const s=getComputedStyle(e);return [s.width,s.height,s.borderTopLeftRadius];});
    expect(close).toEqual(['44px','44px',mobile?'50%':'13px']);
    const shadow=await page.locator('#host').evaluate(e=>{const s=getComputedStyle(e.shadowRoot.querySelector('button'));return [s.width,s.height,s.borderTopLeftRadius];});
    expect(shadow).toEqual(['44px','44px',mobile?'50%':'14px']);
    if(mobile&&width===390){const cards=await page.locator('#news-panel .dongjak-news-item').evaluateAll(es=>es.map(e=>getComputedStyle(e).backgroundColor));expect(new Set(cards).size).toBe(1);}
  }
});

// The actual runtime icon installer and actual CSS, without external map services.
test('canonical mobile dock is evenly sized, has one active chip and honors reduced motion',async({page})=>{
 const markup=readFileSync(new URL('../../index.html',import.meta.url),'utf8').match(/<nav id="bottom-nav"[\s\S]*?<\/nav>/)[0];
 const platform=readFileSync(new URL('../../platforms/shared/detect-platform.js',import.meta.url),'utf8');
 const dock=css('v910-request-completion.js');
 const bundle=[platform,dock].map(s=>s.replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'')).join('\n');
 for(const target of ['ios-pwa','android','pc-chromium']){
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setContent(`<html data-theme="light" data-dj-platform="${target}"><body><div id="app" data-theme="light" data-tab="map">${markup}</div></body></html>`);
  await page.addStyleTag({content:css('v910-cascade-order.css')});
  for(const name of componentStyles)await page.addStyleTag({content:css(name)});
  await page.addScriptTag({content:'(()=>{'+bundle+'\nsyncMobileDockIcons(document,window);})();'});
  const mobile=target!=='pc-chromium';
  expect(await page.locator('[data-dj-dock-glyph]').count()).toBe(mobile?5:0);
  if(!mobile)continue;
  const properties=await page.locator('#bottom-nav .nav-tab').evaluateAll(es=>es.map(e=>{const g=getComputedStyle(e.querySelector('svg')),i=getComputedStyle(e.querySelector('.nav-icon'));return {tab:e.dataset.tab,width:e.offsetWidth,height:e.offsetHeight,icon:[g.width,g.height,g.strokeWidth],chip:i.backgroundColor};}));
  expect(properties.map(p=>p.tab)).toEqual(['route','participate','map','news','mine']);
  for(const p of properties){expect(p.icon).toEqual(['24px','24px','1.8px']);expect(p.height).toBeGreaterThanOrEqual(44);}
  expect(Math.max(...properties.map(p=>p.width))-Math.min(...properties.map(p=>p.width))).toBeLessThanOrEqual(1);
  expect(properties.filter(p=>p.chip==='rgb(225, 236, 236)').map(p=>p.tab)).toEqual(['map']);
  await page.emulateMedia({reducedMotion:'reduce'});
  expect(await page.locator('#bottom-nav .nav-icon').first.evaluate(e=>getComputedStyle(e).transitionDuration)).toBe('0s');
 }
});
