import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const pkg='kr.dongjak.nativepreview',dir='native-smoke-evidence';
mkdirSync(dir,{recursive:true});
const adb=(...args)=>execFileSync('adb',args,{encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const log=()=>adb('logcat','-d','-v','brief','-s','DJNativePreview:V','MapLibre:V','Mbgl:V','Mbgl-Style:V','AndroidRuntime:E','chromium:W','Capacitor:W','*:S');
async function until(fn,timeout,label){
 const end=Date.now()+timeout;let last;
 while(Date.now()<end){try{last=await fn();if(last)return last;}catch(e){last=e.message;}await wait(1000);}
 throw Error(label+' timed out: '+String(last));
}
// Real touch input must target the app, not a background Launcher ANR.
async function ensureAppFocus(){
 return until(async()=>{
  const focus=adb('shell','dumpsys','window').split('\n').filter(line=>/mCurrentFocus|mFocusedApp/.test(line)).join('\n');
  if(/Application Not Responding.*(?:nexuslauncher|Pixel Launcher)/i.test(focus)){
   console.log('Background Pixel Launcher ANR; stopping launcher only');
   adb('shell','am','force-stop','com.google.android.apps.nexuslauncher');return false;
  }
  if(/mCurrentFocus=.*(?:Application Not Responding|Application Error)/i.test(focus))throw Error('Unexpected foreground system dialog: '+focus);
  return /mCurrentFocus=.*kr\.dongjak\.nativepreview\//.test(focus);
 },25000,'foreground app without blocking dialog');
}
function screen(name){writeFileSync(dir+'/'+name+'.png',execFileSync('adb',['exec-out','screencap','-p'],{timeout:30000,maxBuffer:32*1024*1024}));}
let socket,seq=0;const pending=new Map();
async function evaluate(expression){
 const id=++seq;
 const p=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout'));},10000);
  pending.set(id,{resolve,reject,timer});
 });
 socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));
 const r=await p;
 if(r.exceptionDetails)throw Error('CDP evaluation exception');
 return r.result?.value;
}
try{
 adb('install','-r',process.argv[2]);adb('shell','settings','put','global','anr_show_background','0');adb('logcat','-c');
 adb('shell','am','start','-W','-n',pkg+'/kr.dongjak.safetyapp.MainActivity');
 // Emulator-only: stop the unused background home process, not the tested app.
 adb('shell','am','force-stop','com.google.android.apps.nexuslauncher');
 await ensureAppFocus();
 const pid=await until(()=>adb('shell','pidof',pkg).trim(),30000,'app process');
 adb('forward','tcp:9223','localabstract:webview_devtools_remote_'+pid.split(/\s+/)[0]);
 const page=await until(async()=>{const res=await fetch('http://127.0.0.1:9223/json/list');if(!res.ok)return null;return (await res.json()).find(p=>p.type==='page'&&p.webSocketDebuggerUrl);},60000,'debug WebView');
 socket=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
 socket.addEventListener('message',event=>{const msg=JSON.parse(event.data),p=pending.get(msg.id);if(!p)return;clearTimeout(p.timer);pending.delete(msg.id);if(msg.error)p.reject(Error(msg.error.message));else p.resolve(msg.result);});
 await until(()=>evaluate("Boolean(document.querySelector('#app')&&document.querySelector('[aria-label=\"Native 실험 렌더러 전환\"]'))"),60000,'existing app and native bridge');
 // The earlier test falsely accepted an onboarding flag while its
 // visible dialog still covered the map. Use actual visible elements.
 const dismissOverlays=()=>evaluate("(()=>{const visible=e=>e&&!e.hidden&&e.getClientRects().length&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden'&&Number(getComputedStyle(e).opacity)>0.01;const o=document.getElementById('dj860-onboarding'),s=document.getElementById('map-startup-overlay');if(visible(o)){o.querySelector('[data-dj860-action=skip]')?.click();return false;}if(visible(s)){const b=document.getElementById('map-startup-continue');if(visible(b))b.click();return false;}const a=document.getElementById('app');return a?.dataset.djBoundaryReady==='true'&&a?.dataset.djAuthState!=='checking'&&a?.dataset.dj860OnboardingInstalled==='1';})()");
 await until(dismissOverlays,120000,'actual onboarding and startup overlays closed; Dongjak boundary loaded');
 screen('01-app');
 const basemap=await evaluate("document.querySelector('#app')?.dataset.djBasemapSource");
 assert.equal(basemap,'openfreemap-bright','Normal vector basemap required; emergency OSM is a network failure, not Native validation');
 let previousStatus='';
 await until(async()=>{
  if(!await dismissOverlays())return false;
  const status=await evaluate("(()=>{const b=document.querySelector('[aria-label=\"Native 실험 렌더러 전환\"]');const a=document.querySelector('#app');if(a?.dataset.dj860OnboardingOpen==='true')document.querySelector('#dj860-onboarding [data-dj860-action=skip]')?.click();return {ready:document.documentElement.classList.contains('dj-native-preview'),label:b?.textContent,error:b?.dataset.nativeError,phase:b?.dataset.nativePhase,onboarding:a?.dataset.dj860OnboardingOpen};})()");
  const serialized=JSON.stringify(status);if(serialized!==previousStatus){console.log('Native state: '+serialized);previousStatus=serialized;}
  if(status?.phase==='fallback'||status?.label?.includes('GL 복귀'))throw Error('Native fallback: '+status.label+' '+status.error);
  return status?.ready&&status.phase==='ready'&&log().includes('native-ready')&&log().includes('native-texture-verified')&&log().includes('native-composite-verified');
 },240000,'Native render readiness');
 // Honor the existing startup controller: accept its actual degraded-map
 // continue action if offered, rather than forcibly hiding the overlay.
 await until(async()=>evaluate("(()=>{const o=document.getElementById('map-startup-overlay'),b=document.getElementById('map-startup-continue');if(!o||o.hidden)return true;if(b&&!b.hidden&&b.getClientRects().length)b.click();return false;})()"),60000,'startup overlay dismissed through app controller');
 await ensureAppFocus();
 assert.equal(await dismissOverlays(),true,'Actual map UI must be uncovered before recording a Native frame');
 const paint=await evaluate("['html','body','#app','#map','#map .maplibregl-canvas-container'].map(s=>({selector:s,bg:getComputedStyle(document.querySelector(s)).backgroundColor}))");
 console.log('Map compositor backgrounds: '+JSON.stringify(paint));
 assert.ok(paint.every(p=>p.bg==='rgba(0, 0, 0, 0)'||p.bg==='transparent'),'All map background surfaces must be transparent');
 screen('02-native-mirror');
 // Observe the actual DOM switch that used to reveal WebGL on every
 // structural refresh. A ready Native mirror must stay visible.
 await evaluate("(()=>{window.__nativeFlickerCount=0;const root=document.documentElement;new MutationObserver(records=>{for(const record of records){if((record.oldValue||'').split(/\\s+/).includes('dj-native-preview')){const next=records[records.indexOf(record)+1];const after=next?next.oldValue:root.className;if(!String(after||'').split(/\\s+/).includes('dj-native-preview'))window.__nativeFlickerCount++;}}}).observe(root,{attributes:true,attributeFilter:['class'],attributeOldValue:true});})()");
 await wait(7000);
 assert.equal(await evaluate("document.documentElement.classList.contains('dj-native-preview')"),true,'Native mirror remained visible during startup refresh');
 assert.equal(await evaluate("window.__nativeFlickerCount"),0,'No Native-to-WebGL flicker during refresh');
 screen('02b-native-stable');
 assert.equal(await evaluate("Boolean(document.querySelector('#map')&&document.querySelector('#app'))"),true);
 await evaluate("document.querySelector('[aria-label=\"Native 지도 직접 조작 비교\"]')?.click()");
 await until(()=>log().includes('direct-ready'),110000,'direct mode (single queued request)');
 await ensureAppFocus();
 screen('03-native-direct');
 const size=adb('shell','wm','size').match(/(\d+)x(\d+)/g).at(-1).split('x').map(Number);
 const [w,h]=size;
 adb('shell','input','swipe',String(Math.round(w*.7)),String(Math.round(h*.55)),String(Math.round(w*.3)),String(Math.round(h*.55)),'700');
 await wait(1500);await ensureAppFocus();screen('04-native-pan');
 adb('shell','uiautomator','dump','/sdcard/native-smoke.xml');
 const xml=adb('shell','cat','/sdcard/native-smoke.xml');
 const node=xml.match(/<node\b[^>]*text="기존 화면으로 복귀"[^>]*>/)?.[0];
 const bounds=node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
 assert.ok(bounds,'Native return button not accessible');
 const [,x1,y1,x2,y2]=bounds.map(Number);
 await ensureAppFocus();
 adb('shell','input','tap',String(Math.round((x1+x2)/2)),String(Math.round((y1+y2)/2)));
 await until(()=>log().includes('direct-return moved=true'),20000,'native camera movement and return');
 await ensureAppFocus();
 await until(()=>evaluate("Boolean(document.querySelector('#app')&&document.querySelector('[aria-label=\"Native 지도 직접 조작 비교\"]')&&!document.querySelector('[aria-label=\"Native 지도 직접 조작 비교\"]').disabled)"),30000,'web UI restored');
 assert.equal(await dismissOverlays(),true,'Actual map UI must be uncovered after direct return');
 screen('05-return');
 console.log('Native Android smoke passed: launch, rendered mirror, native pan, camera return, UI restoration');
}finally{
 try{const logs=log();writeFileSync(dir+'/native-log.txt',logs);console.log('Native bridge milestones:\n'+logs.split('\n').filter(line=>line.includes('DJNativePreview')||line.includes('Sending plugin error')).slice(-50).join('\n'));console.log('Native diagnostic log tail:\n'+logs.slice(-24000));}catch(e){console.warn('Could not collect log',e.message);}
 try{writeFileSync(dir+'/all-log.txt',adb('logcat','-d','-v','brief'));}catch{}
 try{screen('final');}catch{}
 socket?.close();
 try{adb('forward','--remove','tcp:9223');}catch{}
}
