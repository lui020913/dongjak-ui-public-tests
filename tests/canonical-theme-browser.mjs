import {chromium} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const base=process.env.APPROVED_THEME_BASE||'40ea050f8c419a16cb7d96d0a51035debed64a5d';
const before=execFileSync('git',['show',base+':app/src/theme-contract.css'],{encoding:'utf8'});
const after=readFileSync(new URL('../app/src/theme-contract.css',import.meta.url),'utf8');
const tokens=[...new Set([...before.matchAll(/(--[\w-]+)\s*:/g)].map(m=>m[1]))];
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,375,390,430]){
  const page=await browser.newPage({viewport:{width,height:844},hasTouch:true,isMobile:true});
  await page.setContent('<!doctype html><html data-theme="light"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app" data-theme="light"><div class="page-panel" id="route-panel"><div class="dj-sheet-chrome"></div><div class="dj836-sheet-body"></div></div><div id="dj854-weather-sheet"><button class="dj854-weather-close"></button></div></div><dialog id="dj-ai-search-modal" open><div class="dj-ai-search-body"></div></dialog><dialog id="dj-pri-dialog" class="dj-pri-dialog" open></dialog></body></html>');
  const style=await page.addStyleTag({content:before});
  const capture=()=>page.evaluate(tokens=>{
   const sel=['html','body','#app','#route-panel','.dj-sheet-chrome','.dj836-sheet-body','.dj854-weather-close','#dj-ai-search-modal','.dj-ai-search-body','#dj-pri-dialog'];
   return Object.fromEntries(sel.map(selector=>{const el=document.querySelector(selector);const cs=getComputedStyle(el);return [selector,Object.fromEntries([...tokens,'background-color','color','border-color','box-shadow','backdrop-filter','color-scheme'].map(k=>[k,cs.getPropertyValue(k).trim()]))]}));
  },tokens);
  const a=await capture();
  await style.evaluate((node,value)=>{node.textContent=value},after);
  const b=await capture();
  assert.deepEqual(b,a,'approved theme computed values changed at '+width);
  console.log('CANONICAL_THEME_PARITY_PASS',width);
  await page.close();
 }
}finally{await browser.close();}
