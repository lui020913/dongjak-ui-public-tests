import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.match(/<script id="dj-startup-route-selection">([\s\S]*?)<\/script>/)[1];
const ids=['map-startup-route-outline','map-startup-route-track','map-startup-route-fill','map-startup-origin-halo','map-startup-origin-core','map-startup-route-pin','map-startup-route-dot'];
function run({mobile=true,platform,random=0,previous=null,blocked=false,missing=false}={}){
 const nodes=Object.fromEntries(ids.map(id=>[id,{attrs:{},setAttribute(k,v){this.attrs[k]=v;}}]));
 let saved=previous;
 vm.runInNewContext(script,{document:{documentElement:{dataset:{djPlatform:platform},classList:{contains:()=>mobile}},getElementById:id=>missing&&id===ids[0]?null:nodes[id]},localStorage:{getItem(){if(blocked)throw Error('disabled');return previous;},setItem(k,v){if(blocked)throw Error('disabled');saved=v;}},Math:Object.assign(Object.create(Math),{random:()=>random})});
 return {nodes,saved};
}
const geometry=r=>r.nodes[ids[0]].attrs.d;
const origin=r=>r.nodes[ids[3]].attrs;
const dest=r=>r.nodes[ids[5]].attrs.transform;
test('all 25 fixed traces have matching route paths, west/east endpoints and markers',()=>{
 const paths=new Set(),starts=new Set(),ends=new Set();
 for(let i=0;i<25;i++){
  const r=run({random:(i+.5)/25});const d=geometry(r);paths.add(d);assert.equal(r.saved,String(i));
  assert.equal(r.nodes[ids[1]].attrs.d,d);assert.equal(r.nodes[ids[2]].attrs.d,d);
  const coords=d.slice(1).split(' ').map(Number);assert.equal(coords.length%2,0);assert.ok(coords.length>=8);
  for(let j=0;j<coords.length;j+=2){assert.ok(coords[j]>=0&&coords[j]<=393);assert.ok(coords[j+1]>=0&&coords[j+1]<=350);}
  const [x,y]=coords,ex=coords.at(-2),ey=coords.at(-1);assert.ok(x<196.5&&ex>196.5&&ex-x>150);
  assert.deepEqual(origin(r),{cx:String(x),cy:String(y)});assert.deepEqual(r.nodes[ids[4]].attrs,origin(r));
  assert.equal(dest(r),`translate(${ex} ${ey})`);assert.equal(r.nodes[ids[6]].attrs.transform,`translate(${x} ${y})`);
  starts.add(JSON.stringify(origin(r)));ends.add(dest(r));
 }
 assert.equal(paths.size,25);assert.equal(starts.size,5);assert.equal(ends.size,5);
});
test('each subsequent document selects both a different origin and a different destination',()=>{
 for(let last=0;last<25;last++){
  const prior=run({random:(last+.5)/25});
  for(let j=0;j<16;j++){const r=run({previous:String(last),random:(j+.5)/16});assert.notDeepEqual(origin(r),origin(prior));assert.notEqual(dest(r),dest(prior));}
 }
});
test('desktop and missing nodes preserve original SVG; blocked storage and invalid index do not break mobile',()=>{
 for(const r of [run({mobile:false}),run({mobile:true,platform:'pc-chromium'}),run({missing:true})]){assert.equal(geometry(r),undefined);assert.equal(r.saved,null);}
 assert.ok(geometry(run({mobile:false,platform:'android'})));assert.ok(geometry(run({blocked:true,random:.5})));
 for(const invalid of ['', '-1','25','abc','1.5'])assert.ok(geometry(run({previous:invalid,random:.8})));
});
