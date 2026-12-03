import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createMapStartupLoader} from '../src/map-startup-loader.js';
function fixture({reduced=false,noRaf=false,noMap=false,noOverlay=false,timeout=8500,withRoute=false,requireSettledMap=false}={}){
 let now=0,seq=0;const jobs=new Map();const callbacks=new Set();
 function schedule(fn,delay){const id=++seq;jobs.set(id,{at:now+delay,fn});return id;}
 function tick(ms){const until=now+ms;for(;;){const next=[...jobs.entries()].sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!next||next[1].at>until)break;const [id,job]=next; jobs.delete(id);now=job.at;job.fn(now);}now=until;}
 const win={setTimeout:schedule,clearTimeout:id=>jobs.delete(id),matchMedia:()=>({matches:reduced})};if(!noRaf){win.requestAnimationFrame=fn=>schedule(fn,16);win.cancelAnimationFrame=id=>jobs.delete(id);}
 function node(hidden=false){const props=new Map(),classes=new Set(),handlers=new Map();return {hidden,textContent:'',props,classes,handlers,style:{setProperty:(k,v)=>props.set(k,v)},classList:{add:k=>classes.add(k),contains:k=>classes.has(k)},setAttribute:(k,v)=>props.set(k,v),addEventListener:(k,fn)=>handlers.set(k,fn),removeEventListener:(k,fn)=>{if(handlers.get(k)===fn)handlers.delete(k);},click:()=>handlers.get('click')?.()};}
 const pane=node(),message=node(),button=node(true),els={'map-startup-overlay':pane,'map-startup-message':message,'map-startup-continue':button};
 const route=node(),dot=node(),pin=node();
 if(withRoute){Object.assign(route,{getTotalLength:()=>100,getPointAtLength:x=>({x:x+20,y:40})});Object.assign(els,{'map-startup-route-fill':route,'map-startup-route-dot':dot,'map-startup-pin-shape':pin});}
  const events=new Map();let settled=false,repaints=0;
 const map={on:(n,f)=>{callbacks.add(f);events.set(n,f);},off:(n,f)=>{callbacks.delete(f);events.delete(n);},triggerRepaint:()=>{repaints++;}};
 const loader=createMapStartupLoader({map:noMap?undefined:map,documentRef:{defaultView:win,getElementById:id=>noOverlay?null:els[id]},timeoutMs:timeout,requireSettledMap,isMapSettled:()=>settled});
 return {loader,pane,message,button,tick,progress:()=>Number(pane.props.get('--start-progress')||0),idle:()=>events.get('idle')?.(),render:()=>events.get('render')?.(),settle:value=>{settled=value;},repaints:()=>repaints,callbacks,jobs,route,dot,pin};
}
test('normal milestone progression, fill hold, fade and cleanup',()=>{let f=fixture();assert.equal(f.progress(),.12);f.loader.baseReady();assert.equal(f.progress(),.58);f.loader.boundaryReady();assert.equal(f.progress(),.87);f.tick(31);assert.equal(f.progress(),.87);f.tick(1);assert.equal(f.progress(),1);f.tick(419);assert.equal(f.pane.classes.has('is-hidden'),false);f.tick(1);assert.equal(f.pane.classes.has('is-hidden'),true);assert.equal(f.pane.props.get('aria-busy'),'false');f.tick(350);assert.equal(f.pane.hidden,true);assert.equal(f.callbacks.size,0);assert.equal(f.jobs.size,0);});
test('duplicate milestones and map idle cannot queue repeated finish',()=>{let f=fixture();for(let i=0;i<10;i++){f.loader.baseReady();f.loader.boundaryReady();f.idle();}assert.equal(f.jobs.size,2);f.tick(32);assert.equal(f.jobs.size,1);f.tick(770);assert.equal(f.jobs.size,0);assert.equal(f.pane.hidden,true);});
test('boundary signal arriving before base remains monotonic',()=>{let f=fixture();f.loader.boundaryReady();assert.equal(f.progress(),.12);f.loader.baseReady();assert.equal(f.progress(),.87);f.tick(32);assert.equal(f.progress(),1);});
test('optional transit before or after base does not alter initial gate',()=>{let f=fixture();f.loader.transportReady();assert.equal(f.progress(),.12);f.loader.baseReady();f.loader.transportReady();f.tick(1000);assert.equal(f.progress(),.58);assert.equal(f.pane.hidden,false);});
test('base unavailable: timeout offers existing manual recovery, no fake completion',()=>{let f=fixture();f.tick(8500);assert.equal(f.button.hidden,false);assert.equal(f.progress(),.12);f.idle();assert.match(f.message.textContent,/지연/);f.button.click();f.tick(350);assert.equal(f.pane.hidden,true);assert.equal(f.progress(),.12);});
test('base ready but boundary delayed: closes on timeout without full bar',()=>{let f=fixture();f.loader.baseReady();f.tick(8500);assert.equal(f.progress(),.58);f.tick(350);assert.equal(f.pane.hidden,true);});
test('boundary error after base yields partial bar and recovery',()=>{let f=fixture();f.loader.baseReady();f.loader.error();f.loader.boundaryReady();f.tick(1000);assert.equal(f.progress(),.58);assert.equal(f.pane.hidden,true);});
test('late successful data after recovery offer resumes genuine completion',()=>{let f=fixture();f.tick(8500);f.loader.baseReady();f.loader.boundaryReady();f.tick(32);assert.equal(f.progress(),1);assert.equal(f.button.hidden,true);f.tick(770);assert.equal(f.pane.hidden,true);});
test('manual dismiss during queued render cancels stale callbacks',()=>{let f=fixture();f.loader.baseReady();f.loader.boundaryReady();f.loader.dismiss();f.loader.dismiss();f.tick(1000);assert.equal(f.progress(),.87);assert.equal(f.pane.hidden,true);assert.equal(f.jobs.size,0);});
test('motion reduction preserves actual milestone values and immediate close',()=>{let f=fixture({reduced:true});f.loader.baseReady();f.loader.boundaryReady();f.tick(32);assert.equal(f.progress(),1);assert.equal(f.pane.hidden,true);});
test('no requestAnimationFrame fallback works',()=>{let f=fixture({noRaf:true,noMap:true});f.loader.baseReady();f.loader.boundaryReady();f.tick(802);assert.equal(f.progress(),1);assert.equal(f.pane.hidden,true);});
test('missing overlay yields harmless no-op public API',()=>{let f=fixture({noOverlay:true});for(const k of ['baseReady','boundaryReady','transportReady','error','dismiss'])f.loader[k]();assert.equal(f.jobs.size,0);});
test('unpainted map timeout avoids false completion',()=>{let f=fixture({timeout:5});f.loader.baseReady();f.loader.boundaryReady();f.tick(400);assert.equal(f.progress(),.87);assert.equal(f.pane.hidden,true);});


test('startup progress has one status paragraph, no secondary message owner',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const belowBar=html.match(/<div class="map-startup-progress"[^>]*>[\s\S]*?<\/div>([\s\S]*?)<button id="map-startup-continue"/)[1];
 assert.equal((belowBar.match(/<p\b/g)||[]).length,1);
 assert.match(belowBar,/id="map-startup-message"/);
 for(const rel of ['index.html','src/map-startup-loader.js','src/style.css','src/v811-mobile-experience.css']){
  assert.doesNotMatch(readFileSync(new URL('../'+rel,import.meta.url),'utf8'),/map-startup-note/);
 }
});
test('single status paragraph reports milestones and timeout recovery',()=>{
 const f=fixture();f.loader.baseReady();assert.equal(f.message.textContent,'동작구 지도 정보를 준비하고 있습니다');
 f.loader.boundaryReady();assert.equal(f.message.textContent,'지도 화면을 표시하고 있습니다');
 f.tick(32);assert.equal(f.message.textContent,'지도 준비가 완료되었습니다');
 const g=fixture();g.tick(8500);assert.match(g.message.textContent,/지연/);assert.equal(g.button.hidden,false);
});
test('pre-bundle timeout updates the same status and keeps manual recovery',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const script=html.match(/window\.setTimeout\(function\(\)\{\s*var pane=document\.getElementById\('map-startup-overlay'\);[\s\S]*?\},25000\);/)[0];
 const pane={hidden:false,classList:{contains:()=>false},getAttribute:()=>null}, message={textContent:''}, button={hidden:true};
 const nodes={'map-startup-overlay':pane,'map-startup-message':message,'map-startup-continue':button};
 let fire;vm.runInNewContext(script,{window:{setTimeout:fn=>{fire=fn;}},document:{getElementById:id=>nodes[id]}});
 fire();assert.match(message.textContent,/시간이 걸리고/);assert.equal(button.hidden,false);button.onclick();assert.equal(pane.hidden,true);
});

test('road route follows milestone progress and removes the moving dot on completion',()=>{
 const f=fixture({withRoute:true});f.tick(320);assert.equal(f.route.props.get('stroke-dasharray'),'12 100');assert.equal(f.dot.props.get('transform'),'translate(32 40)');
 f.loader.baseReady();f.tick(320);assert.equal(f.route.props.get('stroke-dasharray'),'57.99999999999999 100');
 f.loader.boundaryReady();f.tick(370);assert.equal(f.route.props.get('stroke-dasharray'),'100 100');assert.equal(f.dot.props.get('visibility'),'hidden');assert.equal(f.pin.props.get('fill'),'#0a9770');f.tick(800);assert.equal(f.jobs.size,0);
});
test('reduced motion and manual recovery do not leave route animation running',()=>{
 const f=fixture({withRoute:true,reduced:true});assert.equal(f.dot.props.get('transform'),'translate(32 40)');f.loader.dismiss();assert.equal(f.jobs.size,0);
 const g=fixture({withRoute:true});g.loader.dismiss();g.tick(350);assert.equal(g.jobs.size,0);
});
test('route has a valid static start coordinate and fixed public version',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/id="map-startup-route-dot"[^>]*transform="translate\(96\.68 274\.31\)"[^>]*visibility="hidden"/);assert.match(html,/id="map-startup-version" aria-label="앱 버전">버전 1\.0/);assert.match(html,/href="\/icons\/startup-road-map.webp"/);
});

// Mobile only: the existing PC completion/recovery tests above remain unchanged.
test('mobile waits for a genuine settled render after final district readiness',()=>{
 const f=fixture({requireSettledMap:true});f.loader.baseReady();f.settle(true);f.render();
 f.loader.boundaryReady();assert.equal(f.repaints(),1);f.idle();f.tick(500);assert.equal(f.progress(),.87);
 f.settle(false);f.render();f.tick(1000);assert.equal(f.progress(),.87);assert.equal(f.loader.isCovering(),true);
 f.settle(true);f.render();f.tick(32);assert.equal(f.progress(),1);f.tick(770);assert.equal(f.pane.hidden,true);assert.equal(f.callbacks.size,0);
});
test('mobile rejects a render if camera or sources become unsettled before completion',()=>{
 const f=fixture({requireSettledMap:true});f.loader.baseReady();f.loader.boundaryReady();f.settle(true);f.render();
 f.tick(16);f.settle(false);f.tick(16);assert.equal(f.progress(),.87);assert.equal(f.repaints(),2);
 f.settle(true);f.render();f.tick(802);assert.equal(f.pane.hidden,true);
});
test('mobile timeout offers manual recovery without a false completion or forced reveal',()=>{
 const f=fixture({requireSettledMap:true,timeout:50});f.loader.baseReady();f.loader.boundaryReady();f.tick(50);
 assert.equal(f.progress(),.87);assert.equal(f.button.hidden,false);assert.equal(f.loader.isCovering(),true);
 f.button.click();assert.equal(f.loader.isCovering(),false);f.settle(true);f.render();f.tick(1000);
 assert.equal(f.pane.hidden,true);assert.equal(f.progress(),.87);assert.equal(f.callbacks.size,0);
});
test('mobile can finish normally after the recovery button appeared',()=>{
 const f=fixture({requireSettledMap:true,timeout:50});f.loader.baseReady();f.tick(50);assert.equal(f.button.hidden,false);
 f.loader.boundaryReady();f.settle(true);f.render();f.tick(32);assert.equal(f.progress(),1);assert.equal(f.button.hidden,true);
 f.tick(770);assert.equal(f.pane.hidden,true);assert.equal(f.callbacks.size,0);
});
