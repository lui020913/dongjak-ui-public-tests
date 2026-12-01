import test from 'node:test';import assert from 'node:assert/strict';
import {predictBuildingWarmSheet} from '../src/building-prewarm.js';
import {createStreamArrivalFade} from '../src/map-stream-arrivals.mjs';
import {validateMatchedRoad} from '../src/transit-road-match.mjs';
import {installRenderWorkProbe} from '../src/render-work-probe.mjs';
import {createDataLayerFader} from '../src/map-layer-fade-v815.js';
test('visible buildings always outrank bounded predictive prewarm',()=>{
 const box=[0,0,1,1],center=[.5,.5],prior={lng:.4,lat:.5,zoom:17,at:100},now={lng:.5,lat:.5,zoom:17,at:400};
 const visible={sheet:1,bbox:[.8,.2,1,.8]},ahead={sheet:2,bbox:[1.1,.2,1.2,.8]},behind={sheet:3,bbox:[-.2,.2,-.1,.8]},far={sheet:4,bbox:[1.3,.2,1.4,.8]};
 assert.equal(predictBuildingWarmSheet([ahead,visible],box,center,prior,now),visible);
 assert.equal(predictBuildingWarmSheet([ahead,behind,far],box,center,prior,now),ahead);
 assert.equal(predictBuildingWarmSheet([behind,far],box,center,prior,now),null);
 assert.equal(predictBuildingWarmSheet([ahead],box,center,prior,{...now,zoom:18}),null);
 assert.equal(predictBuildingWarmSheet([ahead],box,center,prior,{...now,at:2000}),null);
});
test('authoritative non-fading snapshots bound ID history without changing retained IDs',()=>{
 let data;const src={setData:d=>data=d};const map={getSource:()=>src,on(){},isSourceLoaded:()=>true,setFeatureState:()=>assert.fail('no fades')};
 const owner=createStreamArrivalFade(map,'bus',{incremental:false,fade:false});
 const fc=ids=>({type:'FeatureCollection',features:ids.map(osmId=>({type:'Feature',geometry:{type:'Point',coordinates:[1,2]},properties:{osmId}}))});
 owner.publish(fc(['keep','0']));const id=data.features[0].id;
 for(let i=1;i<=10000;i++)owner.publish(fc(['keep',String(i)]));
 assert.deepEqual(owner.stats(),{retainedIds:2,seen:0,active:2});assert.equal(data.features[0].id,id);
 owner.publish(fc([]));assert.equal(owner.stats().retainedIds,0);
});
function reference(original,matched){
 const metres=(a,b)=>Math.hypot((a[0]-b[0])*88180,(a[1]-b[1])*111195),length=c=>c.slice(1).reduce((s,p,i)=>s+metres(p,c[i]),0);
 const nearest=(p,line,start=0)=>{let best=Infinity,at=start;for(let i=start;i<line.length-1;i++){const a=line[i],b=line[i+1],dx=(b[0]-a[0])*88180,dy=(b[1]-a[1])*111195,d=dx*dx+dy*dy,t=d?Math.max(0,Math.min(1,((p[0]-a[0])*88180*dx+(p[1]-a[1])*111195*dy)/d)):0,q=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],v=metres(p,q);if(v<best){best=v;at=i;}}return {distance:best,index:at};};
 const r=length(matched)/length(original);if(!Number.isFinite(r)||r<.85||r>1.2||metres(original[0],matched[0])>25||metres(original.at(-1),matched.at(-1))>25)return false;
 let at=0;for(const p of original){const n=nearest(p,matched,at);if(n.distance>22)return false;at=n.index;}return matched.every(p=>nearest(p,original).distance<=22);
}
test('spatial corridor rejection preserves brute-force results across routes, loops and near-threshold shifts',()=>{
 let seed=17;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 for(let i=0;i<350;i++){const a=Array.from({length:60},(_,j)=>[126.94+(i%3===0?Math.sin(j/8)*.002:j*.0001),37.5+Math.cos(j/9)*.001]);const b=a.map((p,j)=>[p[0]+(rand()-.5)*.00035,p[1]+(rand()-.5)*.00035]);if(i%7===0)b.reverse();if(i%11===0)b.splice(15,1);assert.equal(validateMatchedRoad(a,b),reference(a,b),'route '+i);}
});
test('already hidden layer does not repeat layout writes; external visibility is restored',()=>{
 let visibility='none',writes=0;const map={getLayer:()=>({type:'fill'}),getLayoutProperty:()=>visibility,setLayoutProperty:(id,key,value)=>{visibility=value;writes++;}};
 const fade=createDataLayerFader(map);for(let i=0;i<100;i++)fade.apply('a',false);assert.equal(writes,0);visibility='visible';fade.apply('a',false);assert.equal(writes,1);
});
test('opt-in GL counters report submitted buffer bytes, not physical allocation',()=>{
 const gl={bufferData(){return 1;},bufferSubData(){return 2;}},map={painter:{context:{gl}},on(){},off(){}};
 const probe=installRenderWorkProbe(map);assert.equal(gl.bufferData(1,new Uint8Array(64),2),1);assert.equal(gl.bufferSubData(1,0,new Float32Array(8),0,2),2);
 const c=probe.snapshot().counts;assert.equal(c['gl.bufferData.submittedBytes'],64);assert.equal(c['gl.bufferSubData.submittedBytes'],8);probe.destroy();
});
