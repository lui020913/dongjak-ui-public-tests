import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const html=read('../index.html');
const policy=html.match(/\/\* DJ_INTERACTION_FOCUS_START \*\/([\s\S]*?)\/\* DJ_INTERACTION_FOCUS_END \*\//)?.[1];
assert.ok(policy);
const css=['style.css','v840-coordinated-ui.css','v854-integrated-ui.css','v869-safety-home-tip.css','map-search-refinement.css'].map(p=>read('../src/'+p)).join('\n')+'\n'+read('../src/mobile-next.css');
const idleHelpers=read('../src/idle-ui-work.mjs').replaceAll('export function','function');
const tipJS=idleHelpers+'\n'+read('../src/gpu-lab.mjs').replaceAll('export function','function')+'\n'+read('../src/v854-tip-marquee.js').replace("import {gpuLabFlags} from './gpu-lab.mjs';",'').replace("import {setClassIfChanged} from './idle-ui-work.mjs';",'').replace('export function','function');
const fadeJS=read('../src/map-toolbar-crossfade.js').replace('export function','function');
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
  await page.clock.install();
  const fixture=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${policy}\n${css}</style></head><body><div id="app" data-tab="map"><nav id="djNext-toolbar"><div id="djNext-rail"><button class="djNext-tool">주변정보</button><button class="djNext-tool">레이어</button></div></nav><div id="dj-search-entry-actions" hidden><button>이 지도에서 검색</button><button>내 주변 검색</button></div><button id="dj840-map-tip" class="is-visible" style="position:fixed!important;left:12px!important;right:12px!important;top:250px!important;bottom:auto!important;width:calc(100% - 24px)!important;max-width:none!important"><strong>TIP</strong><span class="dj840-tip-copy-viewport"><span class="dj840-tip-copy">역이나 정류장을 누르면 대중교통 정보를 확인할 수 있습니다.</span></span></button><button id="dj-user-tip-close" style="position:fixed!important;right:20px!important;top:250px!important;bottom:auto!important;width:36px!important;height:36px!important">×</button></div></body></html>`;
  await page.setContent(fixture);
  await page.addScriptTag({content:tipJS+'\n'+fadeJS+'\nwindow.testEntry=createSearchToolbarCrossfade(document.getElementById("app"),document.getElementById("dj-search-entry-actions"));'});
  await page.clock.runFor(150);
  const geometry=()=>page.evaluate(()=>{
   const n=document.querySelector('#dj840-map-tip'),c=n.querySelector('.dj840-tip-copy'),v=c.parentElement;
   const r=document.createRange();r.selectNodeContents(c);
   const text=r.getBoundingClientRect(),lane=v.getBoundingClientRect(),x=document.querySelector('#dj-user-tip-close').getBoundingClientRect();
   return {left:text.left,right:text.right,laneLeft:lane.left,laneRight:lane.right,xLeft:x.left,width:text.width,overflow:-parseFloat(n.style.getPropertyValue('--dj854-tip-overflow')),deadline:+n.dataset.djTipReadUntil,now:Date.now()};
  });
  const first=await geometry();
  assert.ok(first.overflow>0,JSON.stringify(first));
  assert.ok(first.laneRight<=first.xLeft-6,JSON.stringify(first));
  assert.ok(Math.abs(first.left-first.laneLeft)<3,JSON.stringify(first));
  const travel=Math.max(1.8,first.overflow/24);
  await page.clock.runFor(Math.ceil((1+travel+.2)*1000));
  const last=await geometry();
  assert.ok(last.left<first.left-10,JSON.stringify(last));
  assert.ok(last.right<=last.laneRight+2,JSON.stringify(last));
  assert.ok(last.right>=last.laneRight-4,JSON.stringify(last));
  assert.ok(last.deadline>last.now);
  await page.clock.runFor(Math.ceil((travel+1.3)*1000));
  const back=await geometry();assert.ok(Math.abs(back.left-first.left)<3,JSON.stringify(back));

  // Research only: the real existing TIP lane and CSS are used; disable legacy
  // animation on both elements before evaluating an independent compositor path.
  const result=await page.evaluate(async({overflow,travel})=>{
    const node=document.querySelector('#dj840-map-tip'),copy=node.querySelector('.dj840-tip-copy'),lane=copy.parentElement;
    const total=(travel*2+2)*1000;
    for(const element of [copy,lane])element.style.setProperty('animation','none','important');
    copy.style.removeProperty('transform');
    const transform=x=>'translate3d('+x+'px,0,0)';
    const animation=copy.animate([
      {transform:transform(0),offset:0},{transform:transform(0),offset:1000/total},
      {transform:transform(-overflow),offset:(1000+travel*1000)/total},
      {transform:transform(-overflow),offset:(2000+travel*1000)/total},
      {transform:transform(0),offset:1}
    ],{duration:total,easing:'linear',fill:'both'});
    animation.pause();
    const samples=[];
    for(const t of [0,1000,1000+travel*500,1000+travel*1000,2000+travel*1000,total]){
      animation.currentTime=t;
      const range=document.createRange();range.selectNodeContents(copy);
      const text=range.getBoundingClientRect(),rect=lane.getBoundingClientRect();
      samples.push({t,left:text.left,right:text.right,laneLeft:rect.left,laneRight:rect.right});
    }
    animation.cancel();
    return {samples,overflow,travel};
  },{overflow:first.overflow,travel});
  console.log('TIP_COMPOSITOR_RESEARCH',JSON.stringify({engine:engine.name(),...result}));
  const sample=result.samples;
  // No change is shipped if the production CSS overrides or alters these frames.
  assert.ok(Math.abs(sample[0].left-first.left)<3,JSON.stringify(result));
  assert.ok(Math.abs(sample[3].left-last.left)<3,JSON.stringify(result));
  assert.ok(Math.abs(sample[5].left-first.left)<3,JSON.stringify(result));
  assert.ok(Math.abs(sample[2].left-(sample[0].left-first.overflow/2))<3,JSON.stringify(result));
  // Exercise the real opt-in installer, rather than only a hand-built animation.
  const opt=await browser.newPage({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
  try{
    await opt.route('http://thermal.test/**',route=>route.fulfill({contentType:'text/html',body:fixture}));
    await opt.goto('http://thermal.test/?thermal-v10=compositor');
    await opt.addScriptTag({content:tipJS});
    await opt.waitForFunction(()=>{const copy=document.querySelector('.dj840-tip-copy');return copy.getAnimations().some(a=>a.constructor.name==='Animation');});
    const actual=await opt.evaluate(()=>{
      const node=document.querySelector('#dj840-map-tip'),copy=node.querySelector('.dj840-tip-copy'),lane=copy.parentElement;
      const anim=copy.getAnimations().find(a=>a.constructor.name==='Animation');
      anim.pause();const duration=anim.effect.getTiming().duration,overflow=-parseFloat(node.style.getPropertyValue('--dj854-tip-overflow'));
      const travel=Math.max(1.8,overflow/24),samples=[];
      for(const time of [0,1000+travel*500,1000+travel*1000,duration]){anim.currentTime=time;const range=document.createRange();range.selectNodeContents(copy);samples.push(range.getBoundingClientRect().left);}
      node.hidden=true;
      return {samples,overflow,duration};
    });
    assert.ok(Math.abs(actual.samples[1]-(actual.samples[0]-actual.overflow/2))<3,JSON.stringify(actual));
    assert.ok(Math.abs(actual.samples[2]-(actual.samples[0]-actual.overflow))<3,JSON.stringify(actual));
    assert.ok(Math.abs(actual.samples[3]-actual.samples[0])<3,JSON.stringify(actual));
    await opt.waitForFunction(()=>document.querySelector('.dj840-tip-copy').getAnimations().every(a=>a.constructor.name!=='Animation'));
    console.log('TIP_COMPOSITOR_INSTALLED',JSON.stringify({engine:engine.name(),...actual}));
  }finally{await opt.close();}

 }finally{await browser.close()}
}
