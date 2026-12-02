import test from 'node:test';import assert from 'node:assert/strict';
import {createOrderedPointIndex} from '../src/ordered-point-index.mjs';
import {validateMatchedRoad} from '../src/transit-road-match.mjs';
import {installTipMarquee} from '../src/v854-tip-marquee.js';
// Preserve the official route's ordered trace; never replace it with a
// fastest driving route between endpoints or a fabricated straight line.
const metres=(a,b)=>Math.hypot((a[0]-b[0])*88180,(a[1]-b[1])*111195);
const length=c=>c.slice(1).reduce((s,p,i)=>s+metres(p,c[i]),0);
function segments(line){return line.slice(1).map((b,i)=>{const a=line[i],dx=(b[0]-a[0])*88180,dy=(b[1]-a[1])*111195;return {a,b,dx,dy,d:dx*dx+dy*dy,w:Math.min(a[0],b[0]),e:Math.max(a[0],b[0]),s:Math.min(a[1],b[1]),n:Math.max(a[1],b[1])};});}
function outside(p,e,r){return p[0]<e.w-r/88180-1e-12||p[0]>e.e+r/88180+1e-12||p[1]<e.s-r/111195-1e-12||p[1]>e.n+r/111195+1e-12;}
function segmentDistance(p,e){const {a,b,dx,dy,d}=e;const t=d?Math.max(0,Math.min(1,((p[0]-a[0])*88180*dx+(p[1]-a[1])*111195*dy)/d)):0;return metres(p,[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
// Conservative box rejection with exact projection and original tie ordering.
function nearestWithin(p,line,start=0,r=22){let best=Infinity,at=start;for(let i=start;i<line.length;i++){const e=line[i];if(outside(p,e,Math.min(r,best)))continue;const d=segmentDistance(p,e);if(d<best){best=d;at=i;}}return {distance:best,index:at};}
function anyWithin(p,line,r=22){for(const e of line)if(!outside(p,e,r)&&segmentDistance(p,e)<=r)return true;return false;}
function reference(original,matched){
 if(!Array.isArray(original)||!Array.isArray(matched)||original.length<2||matched.length<2||!matched.every(p=>p.length===2&&p.every(Number.isFinite)))return false;
 const ratio=length(matched)/length(original);
 if(!Number.isFinite(ratio)||ratio<.85||ratio>1.2||metres(original[0],matched[0])>25||metres(original.at(-1),matched.at(-1))>25)return false;
 // Every original and matched vertex stays near the opposite polyline; original
 // trace must remain in forward order, including loops.
 const a=segments(original),b=segments(matched);
 let at=0;for(const p of original){const n=nearestWithin(p,b,at);if(n.distance>22)return false;at=n.index;}
 return matched.every(p=>anyWithin(p,a));
}

test('ordered index preserves boundary candidates and bounds resource use',()=>{
 const boxes=Array.from({length:100},(_,i)=>[i-1,-1,i+1,1]);
 const q=createOrderedPointIndex(boxes,x=>x,2,2);
 for(let x=-2;x<102;x+=.25){const actual=q([x,0]);assert.deepEqual(actual,[...actual].sort((a,b)=>a-b));for(let i=0;i<boxes.length;i++)if(boxes[i][0]<=x&&x<=boxes[i][2])assert.ok(actual.includes(i));}
 assert.equal(q([NaN,0]),null);
 assert.equal(createOrderedPointIndex(boxes,x=>x,2,2,{maxReferences:1}),null);
});
test('road matching exact reference parity across offsets, loops, reverse, ties, long and short segments',()=>{
 let seed=815;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 let accepted=0,rejected=0;
 for(let k=0;k<420;k++){
  const n=64+k%180,original=[[126.95,37.5]];
  for(let i=1;i<n;i++){const p=original.at(-1);original.push([p[0]+(random()-.35)*.00032,p[1]+(random()-.45)*.00032]);}
  let matched=original.map(p=>[p[0]+(random()-.5)*(k%4===0?.0008:.00018),p[1]+(random()-.5)*.00012]);
  if(k%7===0)matched=[...matched].reverse();if(k%11===0)matched=original.slice();if(k%13===0)matched=matched.filter((_,i)=>i%2===0||i===n-1);
  const expected=reference(original,matched);expected?accepted++:rejected++;assert.equal(validateMatchedRoad(original,matched),expected,'case '+k);
 }
 assert.ok(accepted>30&&rejected>30);
});
test('TIP root observer skips renderer-only child changes, not UI changes',()=>{
 let id=0;const frames=new Map(),observers=[];const node={hidden:true,closest:()=>null,querySelector:()=>({}),classList:{contains:()=>false,toggle(){}} ,dataset:{},style:{removeProperty(){}}};const app={};
 const media={matches:true};const doc={getElementById:k=>k==='app'?app:k==='dj840-map-tip'?node:null,addEventListener(){},removeEventListener(){}};
 const win={matchMedia:()=>media,MutationObserver:class{constructor(fn){this.fn=fn;observers.push(this)}observe(){}disconnect(){}},requestAnimationFrame(fn){frames.set(++id,fn);return id;},cancelAnimationFrame(k){frames.delete(k)},addEventListener(){},removeEventListener(){}};
 const dispose=installTipMarquee(doc,win);const flush=()=>{const jobs=[...frames.values()];frames.clear();for(const fn of jobs)fn()};flush();
 const inside={nodeType:1,closest(s){return s==='.maplibregl-canvas-container'?this:null;}};
 const child={nodeType:1,matches:()=>false,querySelector:()=>null};
 for(let i=0;i<100;i++)observers[0].fn([{type:'childList',target:inside,addedNodes:[child]}]);
 assert.equal(frames.size,0);
 observers[0].fn([{type:'childList',target:{nodeType:1,closest:()=>null},addedNodes:[child]}]);assert.equal(frames.size,1);flush();dispose();
});
