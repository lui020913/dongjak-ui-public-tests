import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const MOBILE='html:where(:is([data-dj-platform="ios-pwa"],[data-dj-platform="android"]))';
const DESKTOP='html:where(:not(:is([data-dj-platform="ios-pwa"],[data-dj-platform="android"])))';
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

test('shared theme contract defines one app-wide component scale',()=>{
  const css=read('src/theme-contract.css');
  for(const token of [
    '--dj-ui-close-size:44px','--dj-ui-close-radius:50%',
    '--dj-ui-close-icon-size:22px','--dj-ui-sheet-radius:24px',
    '--dj-ui-card-radius:20px','--dj-ui-inset-radius:16px',
    '--dj-ui-control-radius:14px','--dj-ui-action-radius:999px'
  ]) assert.ok(css.includes(token),`missing ${token}`);
});

test('all major map, page, weather and composer dismissers share the same close owner',()=>{
  const js=read('src/v817-dialog-search-safety.js');
  const css=read('src/theme-contract.css');
  for(const selector of [
    '.dj-sheet-chrome-close','.dj-place-header-close','#dj-mobile-utilities-close',
    '.dj833-weather-close','.dj854-weather-close','.dj832-sheet-close',
    '.dj-live-dock-close','.dj-gps-close','.djNext-close','.dj832-boundary-x',
    '.dj-transit-signin-x','.dj-map-settings-close','#dj-user-tip-close',
    '.maplibregl-popup-close-button','#community-compose-close'
  ]) assert.ok(js.includes(selector),`close selector not registered: ${selector}`);
  assert.ok(css.includes(MOBILE+' body #app :is(.dj817-close-button,#map-safety-close)'));
  assert.ok(css.includes(MOBILE+' body #dj-community-editor-portal #community-compose-close'));
  assert.ok(css.includes(MOBILE+' body #dj832-dongjak-boundary .dj832-boundary-x'));
  assert.ok(css.includes(MOBILE+' body #dj-transit-signin-prompt .dj-transit-signin-x'));
  assert.ok(css.includes(MOBILE+' body #dj-gps-safety-popup .dj-gps-close'));
  assert.ok(css.includes('border-radius:var(--dj-ui-close-radius,50%)!important'));
});

test('community composer preserves the vector close glyph across portal moves',()=>{
  const js=read('src/community-composer-portal.js');
  const css=read('src/community-composer-portal.css');
  assert.ok(js.includes("import {makeCloseGlyph} from './v817-dialog-search-safety.js'"));
  assert.match(js,/if\(pc\)closeButton\.replaceChildren\(doc\.createTextNode\('×'\)\);\s*else\s*\{/);
  assert.match(js,/if\(currentPlatform\(doc\)==='pc-chromium'\)closeButton\.replaceChildren\(\);\s*else/);
  assert.ok(js.includes('closeButton.replaceChildren(makeCloseGlyph(doc))'));
  assert.ok(read('src/v832-mobile-interaction.js').includes('makeCloseGlyph(doc)'));
  assert.ok(read('src/v8215-transit-auth-bus-sheet.js').includes('makeCloseGlyph(doc)'));
  assert.ok(read('src/gps-safety-popup.js').includes('makeCloseGlyph(document)'));
  assert.ok(read('src/transit-route-comparison.css').includes('--dj-ui-close-radius,50%'));
  assert.ok(css.includes('--dj-ui-close-radius,50%'));
  assert.ok(css.includes('--dj-ui-action-radius,999px'));
});

test('news and My Info cards use the same neutral content-card surface',()=>{
  const css=read('src/theme-contract.css');
  const news=read('src/phone-six-issues.css');
  const favorites=read('src/v815-map-product.css');
  assert.ok(css.includes('#news-panel .dongjak-news-item'));
  assert.ok(css.includes('#mine-panel .dj815-my-places'));
  assert.ok(css.includes('--dj-ui-card-radius,20px'));
  for(const line of news.split('\n').filter(line=>/dongjak-news-item:nth-child\(3n\+[23]\)/.test(line))) assert.ok(line.includes(DESKTOP),'legacy news alternation must be desktop-only');
  assert.ok(news.includes(MOBILE+' body #app#app#app#app #news-panel .dongjak-news-item'));
  assert.ok(favorites.includes('--dj-ui-card-radius,20px'));
});

test('nested boxes, form fields and primary actions have distinct consistent roles',()=>{
  const css=read('src/theme-contract.css');
  const composer=read('src/community-composer-portal.css');
  assert.ok(css.includes('#community-issue-details:not([hidden])'));
  assert.ok(css.includes('--dj-ui-inset-radius,16px'));
  assert.ok(css.includes('--dj-ui-control-radius,14px'));
  assert.ok(css.includes('--dj-ui-action-radius,999px'));
  assert.ok(composer.includes('--dj-ui-control-radius,14px'));
});
