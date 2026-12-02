/** Unified UI theme contract. MapLibre remains the existing instance.
 * PWA metadata ownership: iOS standalone -> mobile-pwa-status-tone-v793;
 * other environments -> this controller. No screen reload or app remount. */
import css from './theme-contract.css?raw';
import {isIosHomeScreenPhone} from './mobile-pwa-status-tone-v793.js';

const STYLE_ID='dj-theme-contract';
const EDGE='#edf3ef';
const activeThemeOwners=new WeakMap();
function acquireThemeOwner(app,record){
  record.refs++;let released=false;
  return ()=>{if(released)return;released=true;if(--record.refs===0){activeThemeOwners.delete(app);record.cleanup();}};
}
export function syncThemeSurface({app,doc,win,force=false}) {
  const root=doc.documentElement;
  const theme='light';
  if(app&&app.dataset.theme!==theme)app.dataset.theme=theme;
  const meta=doc.querySelector('meta[name="theme-color"]');
  const manifest=doc.getElementById('dj-app-manifest');
  if(root.dataset.theme!==theme)root.dataset.theme=theme;
  if(root.style.colorScheme!==theme)root.style.colorScheme=theme;
  if(doc.body&&doc.body.dataset.djThemeContract!==theme)doc.body.dataset.djThemeContract=theme;
  if(manifest){const href='/manifest-light.webmanifest';if(manifest.getAttribute('href')!==href)manifest.setAttribute('href',href);}
  // iOS owns the native status-tone sampling and modal-specific colors.
  // Do not fight the existing standalone PWA status controller's meta writes.
  if((force||meta?.content!==EDGE)&&!isIosHomeScreenPhone(win)&&meta)meta.content=EDGE;
  return theme;
}
export function installThemeContract(doc=document,win=window) {
  const app=doc.getElementById('app');
  if(!app)return ()=>{};
  const existing=activeThemeOwners.get(app);
  if(existing)return acquireThemeOwner(app,existing);
  let style=doc.getElementById(STYLE_ID);
  let owned=false;
  if(!style){
    style=doc.createElement('style');
    style.id=STYLE_ID;
    style.textContent=css;
    doc.head.appendChild(style);
    owned=true;
  }
  const sync=()=>syncThemeSurface({app,doc,win});
  const observer=new MutationObserver(records=>{
    if(records.some(record=>record.attributeName==='data-theme'))sync();
  });
  observer.observe(app,{attributes:true,attributeFilter:['data-theme']});
  win.addEventListener('dongjak:manual-theme-change',sync);
  win.addEventListener('pageshow',sync);
  sync();
  const record={refs:0,cleanup:()=>{
    observer.disconnect();
    win.removeEventListener('dongjak:manual-theme-change',sync);
    win.removeEventListener('pageshow',sync);
    if(owned)style.remove();
  }};
  activeThemeOwners.set(app,record);
  return acquireThemeOwner(app,record);
}
if(typeof document!=='undefined'){
  const boot=()=>installThemeContract(document,window);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});
  else boot();
}
