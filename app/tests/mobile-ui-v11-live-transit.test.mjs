import test from 'node:test';import assert from 'node:assert/strict';
import {pointBetweenDisplayedStations,snapToDisplayedRail,projectOnLine,haversineMeters,setDisplayedRailPaths,getDisplayedRailPaths,setVisualRailPaths,getVisualRailPaths} from '../src/features/liveTransit/geometry.js';
import {metroToFeatures,payloadToCollection,LINE_COLORS} from '../src/features/liveTransit/normalize.js';
import {trainFacing,attachLiveTransitOverlay,preserveMetroEvents,LIVE_METRO_LAYER,LIVE_BUS_LAYER,LIVE_SOURCE} from '../src/features/liveTransit/index.js';
import {createVehiclePopupTracker,buildDongjakMetroLines} from '../src/features/liveTransit/integrate.js';
const A=[126.94,37.51],B=[126.946,37.516],C=[126.952,37.51];
const paths=[[A,B],[B,C]], rendered=new Map([['9호선',paths]]);
const routes={'9호선':{stations:[{name:'A',lngLat:A},{name:'C',lngLat:C}],geometry:{coordinates:[A,C]},segmentTimeSeconds:100}};
const NOW=Date.parse('2026-11-19T05:45:00Z');
const metro=(over={})=>({id:'metro:9:9120:0',line:'9호선',trainNo:'9120',station:'A',destination:'C',direction:'0',status:'2',observedAt:new Date(NOW-50000).toISOString(),...over});
const ons=(p,segments=paths)=>segments.some(s=>projectOnLine(s,p).errorMeters<.04);
const feature=(p={})=>({type:'Feature',properties:{id:'selected',mode:'metro',line:'9호선',vehicleLabel:'9120',color:LINE_COLORS['9호선'],destination:'중앙보훈병원',station:'샛강',nextStation:'노량진',status:'2',observedAt:new Date(NOW).toISOString(),...p},geometry:{type:'Point',coordinates:A}});
const collection=(...features)=>({type:'FeatureCollection',features});
const fd=(p={})=>({...feature(p).properties,coordinates:A});
function mockMap(){return {sources:new Map(),layers:new Map(),events:new Map(),zoom:15,
  getSource(id){return this.sources.get(id)},addSource(id,v){this.sources.set(id,{...v,setData(data){this.data=data}})},removeSource(id){this.sources.delete(id)},getLayer(id){return this.layers.get(id)},addLayer(v){this.layers.set(v.id,v)},removeLayer(id){this.layers.delete(id)},on(name,fn){this.events.set(name,fn)},off(name,fn){if(this.events.get(name)===fn)this.events.delete(name)},getZoom(){return this.zoom},isStyleLoaded(){return true},queryRenderedFeatures(){return this.hits??[]}};}
function fakeDoc(){
 const create=()=>({className:'',textContent:'',children:[],style:{},hidden:false,isConnected:true,dataset:{},attrs:{},events:{},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,fn){this.events[k]=fn},append(...items){for(const child of items){child.parentElement=this;child.isConnected=true;this.children.push(child)}},remove(){this.isConnected=false;if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(c=>c!==this);}});
 const body=create(),nav={getBoundingClientRect:()=>({top:780,height:70})};return {body,createElement:create,getElementById:id=>id==='bottom-nav'?nav:id==='app'?body:null,defaultView:{innerHeight:850}};
}
const dock=doc=>doc.body.children.at(-1);
const followButton=card=>card.children[0].children.find(n=>n.className==='dj-live-bus-follow');
const flatten=n=>[n.textContent,...n.children.flatMap(flatten)].join(' ');
const wait=(ms=5)=>new Promise(r=>setTimeout(r,ms));
async function waitUntil(predicate,timeout=3000){const end=Date.now()+timeout;while(!predicate()){if(Date.now()>=end)assert.fail('Expected render state was not reached');await wait(10);}}
test('curved connected displayed geometry, not the fallback chord',()=>{const p=pointBetweenDisplayedStations(paths,A,C,.5);assert(ons(p));assert(haversineMeters(p,B)<2);for(let i=0;i<=20;i++)assert(ons(pointBetweenDisplayedStations(paths,A,C,i/20)))});
test('reverse traversal and split reversed official segments',()=>{const rev=[[C,B],[B,A]];assert(haversineMeters(pointBetweenDisplayedStations(rev,C,A,.25),pointBetweenDisplayedStations(paths,A,C,.75))<1);});
test('disconnected railway paths do not create invented connector',()=>{const broken=[[A,[126.942,37.512]],[[126.950,37.512],C]];assert.equal(pointBetweenDisplayedStations(broken,A,C,.5),null);assert.equal(pointBetweenDisplayedStations([],A,C,.5),null)});
test('station snapping stays on displayed track and rejects unreachable stations',()=>{assert(ons(snapToDisplayedRail(paths,[126.9401,37.5101])));assert.equal(snapToDisplayedRail(paths,[127,37.6]),null)});
test('metro positions are drawn on updated rendered curves at every frame',()=>{for(let i=0;i<20;i++){const f=metroToFeatures([metro()],routes,NOW+i*1000,90000,rendered)[0];assert(ons(f.geometry.coordinates));assert.equal(f.properties.nextStation,'C');assert.equal(f.properties.accuracy,'estimated')}});
test('geometric gaps and missing line in rendered index suppress markers',()=>{const broken=new Map([['9호선',[[A,[126.942,37.512]],[[126.950,37.512],C]]]]);assert.equal(metroToFeatures([metro()],routes,NOW,90000,broken).length,0);assert.equal(metroToFeatures([metro()],routes,NOW,90000,new Map()).length,0)});
test('legacy fallback works only before rendered index is published',()=>{const f=metroToFeatures([metro()],routes,NOW);assert.equal(f.length,1);assert.equal(f[0].geometry.coordinates[1],37.51)});
test('arrival and unknown direction do not invent movement',()=>{const f=metroToFeatures([metro({status:'1',station:'C',destination:''})],routes,NOW,90000,rendered)[0];assert(haversineMeters(f.geometry.coordinates,C)<1);const g=metroToFeatures([metro({direction:'',destination:''})],routes,NOW,90000,rendered)[0];assert(haversineMeters(g.geometry.coordinates,A)<1)});
test('destination priority corrects contradictory direction code',()=>{const f=metroToFeatures([metro({station:'C',destination:'A',direction:'0'})],routes,NOW,90000,rendered)[0];assert.equal(f.properties.nextStation,'A');assert(ons(f.geometry.coordinates));const cfg=buildDongjakMetroLines();assert.equal(cfg['9호선'].terminalDirections.중앙보훈병원,'down');assert.equal(cfg['7호선'].terminalDirections.석남,'down')});
test('prior departure progresses along the same line, status/stale guard',()=>{const f=metroToFeatures([metro({status:'3',station:'C',destination:'',direction:'0'})],routes,NOW,90000,rendered)[0];assert(ons(f.geometry.coordinates));const later=metroToFeatures([metro({status:'3',station:'C',destination:'',direction:'0'})],routes,NOW+5000,90000,rendered)[0];assert(haversineMeters(f.geometry.coordinates,later.geometry.coordinates)>1);assert.equal(metroToFeatures([metro({observedAt:new Date(NOW-100000).toISOString()})],routes,NOW,90000,rendered).length,0)});
test('shared map geometry replacement does not affect another map',()=>{const m={},other={};setDisplayedRailPaths(m,rendered);assert.equal(getDisplayedRailPaths(m),rendered);assert.equal(getDisplayedRailPaths(other),undefined);const newer=new Map();setDisplayedRailPaths(m,newer);assert.equal(getDisplayedRailPaths(m),newer)});
test('repeated provider update keeps same event clock',()=>{const item=metro(),old=preserveMetroEvents([item]);assert.equal(preserveMetroEvents([{...item,observedAt:new Date(NOW).toISOString()}],old)[0].eventAt,item.observedAt)});
test('fixed card updates only selected ID and remains in its dock',()=>{const doc=fakeDoc(),tracker=createVehiclePopupTracker({}, {},doc);tracker.open(fd());const card=dock(doc);assert.equal(card.style.bottom,'78px');assert(!flatten(card).includes('GPS'));assert(flatten(card).includes('중앙보훈병원행'));tracker.render(collection({...feature({id:'other'}),geometry:{coordinates:C}}, {...feature({station:'노량진',status:'1',nextStation:''}),geometry:{coordinates:B}}));assert.equal(dock(doc),card);assert(flatten(card).includes('확인 중'));tracker.render(collection(feature({id:'other'})));assert.equal(dock(doc),card);tracker.close();assert.equal(doc.body.children.length,0)});
test('manual close and fast reselect cannot reopen a detached card',()=>{const doc=fakeDoc(),tracker=createVehiclePopupTracker({}, {},doc);tracker.open(fd());const first=dock(doc);tracker.open(fd({id:'next'}));const second=dock(doc);assert(!first.isConnected&&second.isConnected);tracker.render(collection(feature({id:'next'})));assert.equal(dock(doc),second);second.children[0].children.at(-1).events.click();tracker.render(collection(feature({id:'next'})));assert(!second.isConnected);assert.equal(doc.body.children.length,0);tracker.close()});
test('missing fields show explicit unknown, no double destination suffix',()=>{const doc=fakeDoc(),tracker=createVehiclePopupTracker({}, {},doc);tracker.open(fd({vehicleLabel:'',destination:'석남행',nextStation:'',station:'장승배기역',status:'bad',observedAt:'bad'}));const text=flatten(dock(doc));assert(text.includes('열차 번호 미제공'));assert(text.includes('석남행'));assert(!text.includes('석남행행'));assert(!text.includes('장승배기역역'));assert(!text.includes('수신'));tracker.close()});
test('bus card follows only after explicit opt-in and manual drag cancels tracking',()=>{const events={},centers=[],doc=fakeDoc();const map={on(k,fn){events[k]=fn},off(){},jumpTo(o){centers.push(o.center)}};const tracker=createVehiclePopupTracker(map,{},doc);tracker.open({id:'b',mode:'bus',name:'500',coordinates:A});const card=dock(doc);assert(flatten(card).includes('500'));const follow=followButton(card);assert.equal(follow.attrs['aria-pressed'],'false');follow.events.click();assert.equal(follow.attrs['aria-pressed'],'true');const busFrame=coordinates=>collection({...feature({id:'b',mode:'bus',name:'500'}),geometry:{coordinates}});tracker.render(busFrame(B));assert.deepEqual(centers.at(-1),B);events.dragstart({originalEvent:{}});assert.equal(follow.attrs['aria-pressed'],'false');tracker.render(busFrame(C));assert.deepEqual(centers.at(-1),B);assert.equal(dock(doc),card);const f=payloadToCollection({bus:[{id:'b',routeName:'500',longitude:A[0],latitude:A[1],observedAt:new Date(NOW).toISOString()}]}, {},NOW);assert.deepEqual(f.features[0].geometry.coordinates,A);tracker.close()});
test('render loop tracks exact drawn coordinates and no metro chord after refresh',async()=>{const map=mockMap();let frames=[],click=null,miss=0;setDisplayedRailPaths(map,rendered);const actual=()=>metro({observedAt:new Date(Date.now()-20000).toISOString()});let next=actual();const overlay=attachLiveTransitOverlay(map,{stationLines:routes,renderIntervalMs:100,getVehicles:async()=>({metro:[next],bus:[]}),onVehiclesRendered:f=>frames.push(f),onVehicleClick:f=>click=f,onVehicleMiss:()=>miss++});try{overlay.start();await wait();const f=map.getSource(LIVE_SOURCE).data.features[0];assert(ons(f.geometry.coordinates));map.hits=[{properties:f.properties,geometry:{coordinates:C}}];map.events.get('click')({point:{}});assert.deepEqual(click.coordinates,f.geometry.coordinates);await wait(120);const nextF=frames.at(-1).features[0];assert(ons(nextF.geometry.coordinates));next=metro({observedAt:new Date().toISOString(),station:'C',status:'1'});await overlay.refresh();assert(ons(frames.at(-1).features[0].geometry.coordinates));assert(haversineMeters(frames.at(-1).features[0].geometry.coordinates,C)<1);map.hits=[];map.events.get('click')({point:{}});assert.equal(miss,1);overlay.setVisible('metro',false);assert.equal(frames.at(-1).features.length,0);assert.equal(map.layers.size,2)}finally{overlay.destroy()}assert.equal(map.layers.size,0);assert.equal(map.sources.size,0)});
test('stop/restart ignores old in-flight response and clears selection',async()=>{const map=mockMap();setDisplayedRailPaths(map,rendered);const resolvers=[];const frames=[];const overlay=attachLiveTransitOverlay(map,{stationLines:routes,getVehicles:({signal})=>new Promise(resolve=>resolvers.push({resolve,signal})),onVehiclesRendered:f=>frames.push(f)});const payload={metro:[metro({observedAt:new Date().toISOString()})],bus:[]};try{overlay.start();assert.equal(resolvers.length,1);overlay.stop();assert(resolvers[0].signal.aborted);overlay.start();assert.equal(resolvers.length,2);resolvers[0].resolve(payload);await wait();assert.equal(overlay.getStatus().vehicles,0);resolvers[1].resolve(payload);await wait();assert.equal(overlay.getStatus().vehicles,1);map.zoom=10;await wait(550);assert.equal(frames.at(-1).features.length,0)}finally{overlay.destroy()}});

const heading=(a,b)=>({headingKnown:true,headingFromLng:a[0],headingFromLat:a[1],headingToLng:b[0],headingToLat:b[1]});
test('opposite directions on same displayed track have opposite horizontal icons',()=>{
 const a=metroToFeatures([metro()],routes,NOW-10000,90000,rendered)[0];
 const b=metroToFeatures([metro({station:'C',destination:'A',direction:'1'})],routes,NOW-10000,90000,rendered)[0];
 assert.equal(trainFacing({},a.properties),'right');assert.equal(trainFacing({},b.properties),'left');
});
test('local curve changes facing without changing train direction code',()=>{
 const P=[126.946,37.51],Q=[126.951,37.514],R=[126.947,37.518];
 const curve=new Map([['9호선',[[P,Q],[Q,R]]]]);
 const cfg={'9호선':{stations:[{name:'A',lngLat:P},{name:'C',lngLat:R}],geometry:{coordinates:[P,R]},segmentTimeSeconds:100}};
 const first=metroToFeatures([metro()],cfg,NOW-30000,90000,curve)[0];
 const last=metroToFeatures([metro()],cfg,NOW+30000,90000,curve)[0];
 assert.equal(trainFacing({},first.properties),'right');assert.equal(trainFacing({},last.properties),'left');
});
test('rotated viewport reverses facing, projection failures use geographic tangent',()=>{
 const p=heading(A,C);assert.equal(trainFacing({project:([x,y])=>({x:-x,y:y})},p),'left');
 assert.equal(trainFacing({project(){throw Error('not ready')}},p),'right');
});
test('vertical near-zero screen tangent preserves known facing; missing direction remains unknown',()=>{
 const p=heading(A,[A[0],A[1]+.001]);assert.equal(trainFacing({},p,'left'),'left');assert.equal(trainFacing({},p,'right'),'right');
 assert.notEqual(trainFacing({},p),trainFacing({},heading([A[0],A[1]+.001],A)));
 assert.equal(trainFacing({}, {headingKnown:false}),null);
 const f=metroToFeatures([metro({direction:'',destination:''})],routes,NOW,90000,rendered)[0];assert.equal(f.properties.headingKnown,false);
});
test('stopped train uses outgoing tangent; terminal uses incoming tangent',()=>{
 const a=metroToFeatures([metro({status:'1'})],routes,NOW,90000,rendered)[0];
 const c=metroToFeatures([metro({station:'C',destination:'',status:'1',direction:'0'})],routes,NOW,90000,rendered)[0];
 assert.equal(trainFacing({},a.properties),'right');assert.equal(trainFacing({},c.properties),'right');
});
test('rendered icon key flips with map orientation without moving train',async()=>{
 const map=mockMap();setDisplayedRailPaths(map,rendered);let sign=1;map.project=([x,y])=>({x:sign*x,y});
 const overlay=attachLiveTransitOverlay(map,{stationLines:routes,renderIntervalMs:100,getVehicles:async()=>({metro:[metro({status:'1',observedAt:new Date().toISOString()})],bus:[]})});
 try{overlay.start();const current=()=>map.getSource(LIVE_SOURCE)?.data.features[0];await waitUntil(()=>current()?.properties.trainIcon==='dj-live-train-9호선');const coords=current().geometry.coordinates;sign=-1;await waitUntil(()=>current()?.properties.trainIcon==='dj-live-train-9호선-left');assert.deepEqual(current().geometry.coordinates,coords);sign=1;await waitUntil(()=>current()?.properties.trainIcon==='dj-live-train-9호선');assert.deepEqual(current().geometry.coordinates,coords);}finally{overlay.destroy()}
});

test('high-DPI train icons retain full raster and mirror all pixels',async()=>{
 const {trainIconImage}=await import('../src/features/liveTransit/index.js');
 const ctx=new Proxy({getImageData(x,y,w,h){const data=new Uint8ClampedArray(w*h*4);for(let i=0;i<w*h;i++){data[i*4]=i%w;data[i*4+3]=255}return {data}}},{get(t,k){return k in t?t[k]:()=>{}},set(t,k,v){t[k]=v;return true}});
 const doc={createElement:()=>({getContext:()=>ctx})};
 const right=trainIconImage('#123456',doc,'right'),left=trainIconImage('#123456',doc,'left');
 assert.equal(right.width,96);assert.equal(left.height,96);assert.equal(right.data.length,96*96*4);assert.equal(left.data.length,right.data.length);
 for(let y=0;y<96;y++)for(let x=0;x<96;x++)assert.equal(left.data[(y*96+x)*4],right.data[(y*96+95-x)*4]);
});

test('top-view train rotation follows the exact local tangent, including vertical paths and mirrored raster',async()=>{
 const {trainRotation}=await import('../src/features/liveTransit/index.js');
 const m={project:([x,y])=>({x,y})};
 for(const [a,b,facing,angle] of [[[0,0],[1,0],'right',0],[[0,0],[0,1],'right',90],[[0,0],[-1,0],'left',0],[[0,0],[0,-1],'left',90]]){
  assert.equal(trainRotation(m,heading(a,b),facing),angle);
 }
 assert.equal(trainRotation(m,{headingKnown:false},'right',38),38);
});

test('train artwork uses white roof and route belt without any number or text drawing',async()=>{const {trainIconImage}=await import('../src/features/liveTransit/index.js');const colors=[],methods=[];const ctx=new Proxy({getImageData(){return {data:new Uint8ClampedArray(96*96*4)}}},{get(t,k){return k in t?t[k]:(...args)=>methods.push(k)},set(t,k,v){if(k==='fillStyle')colors.push(v);t[k]=v;return true;}});const sprite=trainIconImage('#3253a2',{createElement:()=>({getContext:()=>ctx})});assert.equal(sprite.width,96);assert.ok(colors.includes('#fafcfd'));assert.ok(colors.includes('#3253a2'));assert.ok(colors.includes('#202b33'));assert.ok(methods.includes('bezierCurveTo'));assert.ok(!methods.includes('fillText')&&!methods.includes('strokeText'));});

test('reference side-view sprite has four perspective windows and a compact end-cap windshield',async()=>{
 const {trainIconImage}=await import('../src/features/liveTransit/index.js');
 let path=[],cab=[],windows=[];
 const ctx=new Proxy({getImageData(){return {data:new Uint8ClampedArray(96*96*4)}},beginPath(){path=[]},moveTo(...a){path.push(['M',...a])},lineTo(...a){path.push(['L',...a])},quadraticCurveTo(...a){path.push(['Q',...a])},bezierCurveTo(...a){path.push(['C',...a])},fill(){if(this.fillStyle==='#202b33')cab=path.slice();if(this.fillStyle==='#28343c')windows.push(path.slice())}},{get(t,k){return k in t?t[k]:()=>{}},set(t,k,v){t[k]=v;return true}});
 trainIconImage('#3253a2',{createElement:()=>({getContext:()=>ctx})});
 assert.deepEqual(cab[0],['M',26,11.9]);
 assert.ok(cab.flatMap(x=>x.slice(1).filter((_,i)=>i%2===0)).every(x=>x>=25.2&&x<=29));
 assert.equal(windows.length,4);assert.ok(windows.every(x=>x[0][2]===17.8));
 assert.ok(windows.every(x=>x.filter(y=>y[0]==='L').length>=3));
});

test('user train atlas contains all 12 unique transparent source crops in the correct facing order',async()=>{
 const {TRAIN_ATLAS_CELLS,extractTrainAtlas}=await import('../src/features/liveTransit/train-atlas.js');
 const {readFileSync}=await import('node:fs');const bytes=readFileSync(new URL('../src/features/liveTransit/train-atlas.webp',import.meta.url));
 assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WEBP');assert.equal(bytes.length,6320);
 assert.equal(bytes.readUIntLE(24,3)+1,288);assert.equal(bytes.readUIntLE(27,3)+1,96);
 assert.deepEqual(Object.keys(TRAIN_ATLAS_CELLS).sort(),Object.keys(LINE_COLORS).sort());
 assert.deepEqual(TRAIN_ATLAS_CELLS['9호선'],{left:[2,0],right:[3,0]});
 const calls=[];const image={width:288,height:96};const ctx={clearRect(){},drawImage(...args){calls.push(args.slice(1));},getImageData(){const data=new Uint8ClampedArray(96*96*4);for(let i=3;i<1600;i+=4)data[i]=255;return {data}}};
 const atlas=extractTrainAtlas(image,{createElement:()=>({getContext:()=>ctx})});
 assert.equal(atlas.size,12);assert.equal(new Set(calls.map(c=>c.slice(0,2).join(','))).size,12);
 assert.deepEqual(calls[0],[0,0,72,32,3,28,90,40]);assert.equal(atlas.get('7호선:right').data.length,96*96*4);
 assert.throws(()=>extractTrainAtlas({width:1,height:1}),/dimensions/);
});

test('delayed atlas never hides train layer; stationary train recovers and new art survives style reload',async()=>{
 const {TRAIN_ATLAS_CELLS}=await import('../src/features/liveTransit/train-atlas.js');
 const map=mockMap();let styleReady=true,resolveAtlas;map.isStyleLoaded=()=>styleReady;
 map.images=new Map();map.hasImage=id=>map.images.has(id);map.addImage=(id,image)=>map.images.set(id,image);map.updateImage=(id,image)=>{assert(map.images.has(id));map.images.set(id,image);};map.removeImage=id=>map.images.delete(id);
 const ctx=new Proxy({getImageData(){const data=new Uint8ClampedArray(96*96*4);data[3]=255;return {data}}},{get(t,k){return k in t?t[k]:()=>{}},set(t,k,v){t[k]=v;return true}});
 const doc={createElement:()=>({getContext:()=>ctx})};
 const atlas=new Map(Object.keys(TRAIN_ATLAS_CELLS).flatMap(line=>['left','right'].map(facing=>[line+':'+facing,{width:96,height:96,data:new Uint8Array(96*96*4).fill(127)}])));
 setDisplayedRailPaths(map,rendered);map.zoom=12.5;
 const overlay=attachLiveTransitOverlay(map,{stationLines:routes,metroMinZoom:12.5,trainIconDocument:doc,loadTrainAtlas:()=>new Promise(r=>{resolveAtlas=r}),getVehicles:async()=>({metro:[metro({status:'1',observedAt:new Date().toISOString()})],bus:[]})});
 try{
  overlay.start();await waitUntil(()=>typeof resolveAtlas==='function');
  assert.equal(map.getLayer(LIVE_METRO_LAYER).type,'symbol');assert.equal(map.getLayer(LIVE_METRO_LAYER).minzoom,12.5);assert.equal([...map.images.keys()].filter(id=>id.startsWith('dj-live-train-')).length,30);assert(map.images.has('dj-live-bus-neutral'));assert.equal(map.getLayer(LIVE_BUS_LAYER).type,'symbol');assert(map.images.has('dj-live-train-beam-left'));assert(map.images.has('dj-live-train-beam-right'));
  assert(map.images.has('dj-live-train-9호선-unlit'));assert(map.images.has('dj-live-train-9호선-left-unlit'));
  assert.deepEqual(map.images.get('dj-live-train-9호선'),map.images.get('dj-live-train-9호선-unlit'),'no added headlight paint');
  const marker=map.getSource(LIVE_SOURCE);await waitUntil(()=>marker.data?.features?.length===1);
  const before=marker.data.features[0].geometry.coordinates;
  styleReady=false;resolveAtlas(atlas);await wait();assert.notEqual(map.images.get('dj-live-train-9호선'),atlas.get('9호선:right'));
  styleReady=true;map.events.get('idle')();await waitUntil(()=>map.images.get('dj-live-train-9호선')===atlas.get('9호선:right'));assert.deepEqual(marker.data.features[0].geometry.coordinates,before);
  map.images.clear();map.layers.clear();map.sources.clear();map.events.get('style.load')();
  assert.equal(map.getLayer(LIVE_METRO_LAYER).type,'symbol');assert.equal(map.images.get('dj-live-train-9호선-left'),atlas.get('9호선:left'));assert.equal(map.getSource(LIVE_SOURCE).data.features.length,1);
 }finally{overlay.destroy()}
});

 test('district overview keeps stationary train source current below symbol minzoom',async()=>{
 const map=mockMap();map.zoom=10.8;setDisplayedRailPaths(map,rendered);const frames=[];
 const overlay=attachLiveTransitOverlay(map,{stationLines:routes,metroMinZoom:11,getVehicles:async()=>({metro:[metro({status:'1',observedAt:new Date().toISOString()})],bus:[]}),onVehiclesRendered:f=>frames.push(f)});
 try{overlay.start();await waitUntil(()=>map.getSource(LIVE_SOURCE)?.data?.features?.length===1);assert.equal(map.getLayer(LIVE_METRO_LAYER).minzoom,11);assert.equal(frames.at(-1).features.length,0);map.zoom=12.1;assert.equal(map.getSource(LIVE_SOURCE).data.features.length,1);}finally{overlay.destroy()}
 });

 test('only official 429 daily quota is a managed provider limit',async()=>{const {isMetroDailyQuota,metroQuotaRetryMs,isMixedMetroQuota}=await import('../src/features/liveTransit/quota-state.js');const body={ok:false,code:'ERROR-337',retryAfterSeconds:3600};assert(isMetroDailyQuota(429,body));assert(!isMetroDailyQuota(502,body));assert(!isMetroDailyQuota(429,{ok:false,code:'OTHER'}));assert(!isMetroDailyQuota(429,{ok:true,code:'ERROR-337'}));assert.equal(metroQuotaRetryMs(body),3600000);assert(isMixedMetroQuota({warnings:['METRO_DAILY_QUOTA'],metroQuota:{code:'ERROR-337'}}));assert(!isMixedMetroQuota({warnings:['METRO_DAILY_QUOTA']}));});
 test('official quota stops repeated metro calls but leaves bus polling enabled',async()=>{const map=mockMap(),statuses=[],calls=[];const original=globalThis.fetch;globalThis.fetch=async url=>{calls.push(String(url));return String(url).includes('modes=metro')?new Response(JSON.stringify({ok:false,code:'ERROR-337',retryAfterSeconds:3600}),{status:429}):new Response(JSON.stringify({ok:true,metro:[],bus:[],availability:{bus:true,busRoutes:1}}));};const o=attachLiveTransitOverlay(map,{stationLines:routes,onStatus:s=>statuses.push(s)});try{o.setVisible('bus',false);o.start();await waitUntil(()=>statuses.some(s=>s.status==='quota'));await o.refresh();assert.equal(calls.length,1);assert(o.getStatus().metroQuotaUntil>Date.now());o.setVisible('bus',true);await o.refresh();assert.equal(calls.length,2);assert(calls[1].endsWith('modes=bus'));assert.equal(statuses.at(-1).status,'ok');assert(statuses.at(-1).quotaUntil>Date.now());}finally{o.destroy();globalThis.fetch=original;}});


test('live vehicle buttons are independent and preserve dual-enabled settings',async()=>{
 const {normalizeLiveVehicleSelection,toggleLiveVehicleSelection}=await import('../src/features/liveTransit/integrate.js');
 assert.deepEqual(normalizeLiveVehicleSelection(null),{metro:true,bus:false});
 assert.deepEqual(normalizeLiveVehicleSelection({metro:true,bus:true}),{metro:true,bus:true});
 assert.deepEqual(toggleLiveVehicleSelection({metro:true,bus:false},'bus'),{metro:true,bus:true});
 assert.deepEqual(toggleLiveVehicleSelection({metro:false,bus:true},'metro'),{metro:true,bus:true});
 assert.deepEqual(toggleLiveVehicleSelection({metro:false,bus:true},'bus'),{metro:false,bus:false});
});
test('switching from metro to bus aborts the stale request and renders only buses even from a mixed provider response',async()=>{
 const map=mockMap(),requests=[];map.zoom=17;setDisplayedRailPaths(map,rendered);
 const overlay=attachLiveTransitOverlay(map,{stationLines:routes,getVehicles:({signal,modes})=>new Promise(resolve=>requests.push({signal,modes,resolve}))});
 try{
  overlay.setModes({metro:true,bus:false});overlay.start();assert.deepEqual(requests[0].modes,['metro']);
  overlay.setModes({metro:false,bus:true});assert.equal(requests[0].signal.aborted,true);
  const pending=overlay.refresh();assert.deepEqual(requests[1].modes,['bus']);
  const observedAt=new Date().toISOString();const mixed={metro:[metro({observedAt})],bus:[{id:'b',routeName:'500',longitude:A[0],latitude:A[1],observedAt}]};
  requests[1].resolve(mixed);await pending;
  requests[0].resolve(mixed);await wait();
  assert.deepEqual(map.getSource(LIVE_SOURCE).data.features.map(f=>f.properties.mode),['bus']);
  overlay.setModes({metro:false,bus:false});assert.equal(map.getSource(LIVE_SOURCE).data.features.length,0);
 }finally{overlay.destroy()}
});

test('metro zoom out and back preserves event clock and avoids a duplicate provider request',async()=>{
 const map=mockMap();map.zoom=17;setDisplayedRailPaths(map,rendered);let calls=0;
 const observedAt=new Date(Date.now()-20000).toISOString();
 const overlay=attachLiveTransitOverlay(map,{streamBuses:true,stationLines:routes,metroMinZoom:13,renderIntervalMs:16,getVehicles:async()=>{calls++;return {metro:[metro({observedAt})],bus:[]};}});
 try{overlay.setModes({metro:true,bus:false});overlay.start();await waitUntil(()=>map.getSource(LIVE_SOURCE)?.data?.features?.length===1);const first=map.getSource(LIVE_SOURCE).data.features[0].geometry.coordinates;
 map.zoom=11;map.events.get('zoom')();map.events.get('zoomend')();await wait(100);
 map.zoom=17;map.events.get('zoom')();map.events.get('zoomend')();await wait(50);
 assert.equal(calls,1);assert(haversineMeters(first,map.getSource(LIVE_SOURCE).data.features[0].geometry.coordinates)>0);
 }finally{overlay.destroy();}
});


test('tracked bus card survives a missing snapshot and resumes only the exact bus',()=>{
 const doc=fakeDoc(),centers=[],tracker=createVehiclePopupTracker({jumpTo:o=>centers.push(o.center)}, {},doc);
 tracker.open({id:'bus:150',mode:'bus',routeId:'100100150',name:'150',coordinates:A,observedAt:new Date(NOW).toISOString()});
 const card=dock(doc);assert.equal(tracker.getTrackedBusRoute(),'100100150');followButton(card).events.click();
 tracker.render(collection());assert(card.isConnected);assert(flatten(card).includes('확인 중'));
 tracker.render(collection({...feature({id:'bus:other',mode:'bus'}),geometry:{coordinates:B}}));assert.deepEqual(centers.at(-1),A);
 tracker.render(collection({...feature({id:'bus:150',mode:'bus',name:'150',routeId:'100100150'}),geometry:{coordinates:C}}));assert.deepEqual(centers.at(-1),C);
 tracker.close();assert.equal(tracker.getTrackedBusRoute(),null);
});
test('metro and bus share explicit follow button and passenger-only fields',()=>{
 const centers=[],events={},doc=fakeDoc(),map={on(k,fn){events[k]=fn},off(){},jumpTo(o){centers.push(o.center)}};
 const tracker=createVehiclePopupTracker(map,{},doc);
 tracker.open(fd());let card=dock(doc),follow=followButton(card);
 assert.equal(follow.attrs['aria-pressed'],'false');assert.equal(centers.length,0);follow.events.click();
 tracker.render(collection({...feature(),geometry:{coordinates:B}}));assert.deepEqual(centers.at(-1),B);
 assert.match(flatten(card),/다음 역/);assert(!/GPS|수신|기준역|이동 방향|운행 상태/.test(flatten(card)));
 events.dragstart({originalEvent:{}});assert.equal(follow.attrs['aria-pressed'],'false');
 tracker.open({id:'b',mode:'bus',name:'150',vehicleLabel:'서울70사1234',directionName:'공군호텔',nextStation:'대방역',etaMinutes:2,coordinates:A});
 card=dock(doc);assert.match(flatten(card),/150.*1234.*방면.*공군호텔.*다음 정류장.*대방역 \(약 2분\)/);
 assert(!/GPS|수신|실시간 위치 반영|보정|서울70사|차량 번호/.test(flatten(card)));tracker.close();
});
test('bus registration suffix appears in heading without separate row',()=>{
 const doc=fakeDoc(),tracker=createVehiclePopupTracker({}, {},doc);
 tracker.open({id:'b',mode:'bus',name:'150',vehicleLabel:'서울70사0012',nextStation:'공군호텔',coordinates:A});
 const card=dock(doc),head=card.children[0],details=card.children[1];
 assert.equal(head.children[0].textContent,'150');assert.equal(head.children[1].textContent,'0012');assert.equal(details.children.length,2);
 tracker.close();tracker.open({id:'b',mode:'bus',name:'150',coordinates:A});assert.equal(dock(doc).children[0].children[1].textContent,'버스');tracker.close();
});
test('fresh metro correction is bounded on the connected displayed path and never rewinds',()=>{
 const state=new Map();
 const first=metroToFeatures([metro({eventAt:new Date(NOW-10000).toISOString()})],routes,NOW,90000,rendered,null,state)[0];
 const second=metroToFeatures([metro({eventAt:new Date(NOW-50000).toISOString()})],routes,NOW+1000,90000,rendered,null,state)[0];
 assert(ons(second.geometry.coordinates));assert(haversineMeters(first.geometry.coordinates,second.geometry.coordinates)<=22.1);
 const third=metroToFeatures([metro({eventAt:new Date(NOW+1000).toISOString()})],routes,NOW+2000,90000,rendered,null,state)[0];
 assert(haversineMeters(second.geometry.coordinates,third.geometry.coordinates)<.1);
});

test('visual rail index is separate from the original routing graph',()=>{
 const map={},other={},visual=new Map([['9호선',[[A,C]]]]);
 setDisplayedRailPaths(map,rendered);setVisualRailPaths(map,visual);
 assert.equal(getDisplayedRailPaths(map),rendered);assert.equal(getVisualRailPaths(map),visual);
 setDisplayedRailPaths(other,rendered);assert.equal(getVisualRailPaths(other),rendered);
});
