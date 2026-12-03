import {currentPlatform} from './shared/detect-platform.js';
// Shared modules may initialize before this entry; reuse the same marker.
const target=currentPlatform(typeof document==='undefined'?undefined:document);
if(target==='ios-pwa')await import('./ios-pwa/entry.js');
else if(target==='android')await import('./android/entry.js');
else await import('./pc-chromium/entry.js');
// Mobile sheet presentation has its own entry, separate from desktop/MapLibre.
if(target==='ios-pwa'||target==='android')await import('./shared/mobile-panel-layout.js');
export {target};
