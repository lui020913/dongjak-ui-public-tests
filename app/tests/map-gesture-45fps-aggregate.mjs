import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const baseline='9ab17a0aa684b41372aed0058c1d70ecf83b4443',candidate='deb17d16fbae5e89fce5b52722e57d9556d851e9';
mkdirSync('gesture-aggregate',{recursive:true});
for(const engine of ['chromium','webkit']){
 const report={baseline,candidate,engine,samples:[]};
 for(const round of [1,2,3]){
  const r=JSON.parse(readFileSync('gesture-input/gesture-45fps-'+engine+'-'+round+'/results.json','utf8'));
  assert.equal(r.baseline,baseline);assert.equal(r.candidate,candidate);
  assert.equal(r.samples.length,4,'all four site/variant samples required');
  for(const variant of ['baseline','candidate'])for(const site of ['Sangdo','Noryangjin']){
   const matches=r.samples.filter(x=>x.round===round&&x.variant===variant&&x.site===site);assert.equal(matches.length,1);
   const sample=matches[0];assert.equal(sample.sweeps.length,7);assert.ok(sample.frames.length>=10&&sample.sweeps.every(x=>x.frames>=2));assert.ok(sample.work?.length===2,'both diagnostic pitches required');
   report.samples.push(sample);
  }
 }
  const stats=rows=>{const a=rows.flatMap(x=>x.frames).sort((x,y)=>x-y);return {samples:a.length,p50:a[Math.floor((a.length-1)*.5)],p95:a[Math.floor((a.length-1)*.95)],slowPct:100*a.filter(x=>x>32).length/a.length,gestureWrites:rows.reduce((n,x)=>n+Object.values(x.writes).reduce((s,v)=>s+v,0),0)};};
 report.summary=Object.fromEntries(['baseline','candidate'].map(v=>[v,stats(report.samples.filter(x=>x.variant===v))]));
 for(const variant of ['baseline','candidate']){const rows=report.samples.filter(x=>x.variant===variant);const post=rows.flatMap(x=>x.settle.flatMap(s=>s.frames)).sort((a,b)=>a-b);const tasks=rows.flatMap(x=>x.longTasks);report.summary[variant].postMoveP95=post[Math.floor((post.length-1)*.95)];report.summary[variant].longTaskCount=tasks.length;report.summary[variant].longTaskMax=tasks.reduce((m,x)=>Math.max(m,x.duration),0);}
 for(const variant of ['baseline','candidate']){const rows=report.samples.filter(x=>x.variant===variant),sweeps=rows.flatMap(x=>x.sweeps);report.summary[variant].byGesture=Object.fromEntries([...new Set(sweeps.map(x=>x.kind))].map(kind=>{const q=sweeps.filter(x=>x.kind===kind);return [kind,{mapFPS:q.map(x=>+(x.frames*1000/x.elapsedMs).toFixed(2)),rafFPS:q.map(x=>+(x.rafFrames*1000/x.elapsedMs).toFixed(2))}]}));}console.log('MAP_GESTURE_COMPARISON',JSON.stringify(report.summary));
 // Do not conceal a regression or claim a physical-device guarantee.
 assert.equal(report.summary.candidate.gestureWrites,0,'candidate must not mutate monitored POI or label sources/styles during camera motion');
 const a=report.summary.baseline,z=report.summary.candidate;
 assert.ok(z.p95<=a.p95*1.20+8&&z.slowPct<=a.slowPct+5,'candidate materially regressed compared with pre-transit source');
 writeFileSync('gesture-aggregate/'+engine+'.json',JSON.stringify(report,null,2));
}
