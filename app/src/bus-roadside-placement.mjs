// Display-only road matching. Never mutate official stop locations or routing inputs.
const X=88300,Y=111320,CELL=80,MAX=40;
const meters=(a,b)=>Math.hypot((a[0]-b[0])*X,(a[1]-b[1])*Y);
const key=(x,y)=>x+','+y;
const valid=p=>Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1]);
const ROAD_CLASSES=new Set(['motorway','trunk','primary','secondary','tertiary','minor','residential','unclassified','service','living_street','road','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link']);
const major=new Set(['motorway','trunk','primary','secondary']);
export const SANGDO_MAIN_ROAD_STOP_IDS=Object.freeze(['20890','20158','20159']);
const mainRoadIds=new Set(SANGDO_MAIN_ROAD_STOP_IDS);
const throughRoad=new Set(['primary','secondary','tertiary','trunk']);
const roadName=p=>String(p['name:ko']||p.name_ko||p['name:nonlatin']||p.name||'').replace(/\s/g,'');
export function createBusRoadIndex(features=[]){
 const cells=new Map(),seen=new Set(),edges=[];
 for(const f of features){
  const p=f.properties||{},cls=String(p.class||p.highway||'');
  if(!ROAD_CLASSES.has(cls)||p.brunnel==='tunnel'||p.tunnel==='yes')continue;
  const paths=f.geometry?.type==='LineString'?[f.geometry.coordinates]:f.geometry?.type==='MultiLineString'?f.geometry.coordinates:[];
  for(const path of paths)for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i];if(!valid(a)||!valid(b))continue;
   const dx=(b[0]-a[0])*X,dy=(b[1]-a[1])*Y,len=Math.hypot(dx,dy);
   if(len<.1||len>3000)continue;
   const id=[a.join(','),b.join(',')].sort().join('|');if(seen.has(id))continue;seen.add(id);
   const edge={id:edges.length,a,b,dx,dy,len,cls,name:roadName(p),level:String(p.layer??'')+'|'+String(p.brunnel??(p.bridge==='yes'?'bridge':'')),oneway:p.oneway===true||p.oneway===1||p.oneway==='1'||p.oneway==='yes'?1:p.oneway===-1||p.oneway==='-1'?-1:0};edges.push(edge);
   for(let x=Math.floor(Math.min(a[0],b[0])*X/CELL);x<=Math.floor(Math.max(a[0],b[0])*X/CELL);x++)for(let y=Math.floor(Math.min(a[1],b[1])*Y/CELL);y<=Math.floor(Math.max(a[1],b[1])*Y/CELL);y++){const k=key(x,y);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(edge);}
  }
 }
 function routeCandidates(p,heading=null,maxDistance=38,limit=4){
  if(!valid(p))return [];const x=Math.floor(p[0]*X/CELL),y=Math.floor(p[1]*Y/CELL),out=[],visited=new Set();let best=null;
  for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(const e of cells.get(key(i,j))||[]){
   if(visited.has(e.id))continue;visited.add(e.id);
   const t=Math.max(0,Math.min(1,((p[0]-e.a[0])*X*e.dx+(p[1]-e.a[1])*Y*e.dy)/(e.len*e.len)));
   const q=[e.a[0]+e.dx*t/X,e.a[1]+e.dy*t/Y],d=meters(p,q);if(d>maxDistance)continue;
   const angle=(Math.atan2(e.dx,e.dy)*180/Math.PI+360)%360;
   const diff=Number.isFinite(heading)?Math.abs(((angle-heading+540)%360)-180):0;
   const axis=Math.min(diff,180-diff);if(Number.isFinite(heading)&&axis>70)continue;
   const reverse=Number.isFinite(heading)&&e.oneway&&(e.oneway===1?diff>90:diff<90);if(reverse)continue;
   const cost=d+axis*.22+(e.cls==='service'?22:major.has(e.cls)?0:5)+(t===0||t===1?2:0);
   if(limit===1&&best&&cost>=best.cost)continue;
   const candidate={point:q,t,heading:Number.isFinite(heading)&&diff>90?(angle+180)%360:angle,headingKnown:Number.isFinite(heading),distance:d,edge:e,cost};
   if(limit===1)best=candidate;else out.push(candidate);
  }return limit===1?(best?[best]:[]):out.sort((a,b)=>a.cost-b.cost).slice(0,limit);
 }
 return {size:seen.size,edges,routeCandidates,matchVehicle(p,heading=null,maxDistance=38){
  return routeCandidates(p,heading,maxDistance,1)[0]??null;
 },place(stop){
  const p=[stop.lng,stop.lat];if(!valid(p))return p;
  const preferred=mainRoadIds.has(String(stop.arsId||''));
  const x=Math.floor(p[0]*X/CELL),y=Math.floor(p[1]*Y/CELL);let best=null,score=Infinity;
  for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(const e of cells.get(key(i,j))||[]){
   if(preferred&&!throughRoad.has(e.cls))continue;
   const px=(p[0]-e.a[0])*X,py=(p[1]-e.a[1])*Y,t=Math.max(0,Math.min(1,(px*e.dx+py*e.dy)/(e.len*e.len)));
   const q=[e.a[0]+e.dx*t/X,e.a[1]+e.dy*t/Y],d=meters(p,q);if(d>(preferred?65:MAX))continue;
   // Prefer a through-road over a driveway when distances are similar.
   const cost=d+(e.cls==='service'?9:0)+(t===0||t===1?3:0)+(preferred&&!/양녕로|Yangnyeong.ro/i.test(e.name)?100:0);
   if(cost<score){score=cost;best={e,q,d};}
  }
  if(!best)return p;
  const {e,q,d}=best;
  // Retain the official side of the road; median stops stay near the centre.
  const offset=stop.median?Math.min(d,2):Math.min(d,preferred?8:major.has(e.cls)?6:3.5);
  if(d<.05)return p;
  return [+(q[0]+(p[0]-q[0])*offset/d).toFixed(7),+(q[1]+(p[1]-q[1])*offset/d).toFixed(7)];
 }};
}
export function matchBusDisplayRoad(index,coords,heading=null){
 if(!index||!valid(coords))return null;
 // A known route tangent allows a wider search; without direction, stay close
 // to avoid snapping across parallel carriageways or adjacent streets.
 const directed=Number.isFinite(heading);
 return index.matchVehicle(coords,directed?heading:null,directed?38:14)??null;
}

export function visibleBusRoadIndex(map,capture){
 const sources=new Set((map.getStyle?.()?.layers||[]).filter(l=>l['source-layer']==='transportation'&&l.source).map(l=>l.source));
 const features=[];for(const source of sources){try{features.push(...(map.querySourceFeatures(source,{sourceLayer:'transportation'})||[]));}catch{}}
 if(capture)capture(features.map(f=>({geometry:f.geometry,properties:f.properties})));
 return createBusRoadIndex(features);
}

// Render-only right-hand lane displacement. Divided one-way roads already have
// separate carriageway geometry, so never shift those a second time.
export function busLaneDisplayPoint(coords,heading,known,index,atStop=false){
 if(atStop||!known||!valid(coords)||!Number.isFinite(heading)||!index)return coords;
 // Official route vertices can be offset from the visible carriageway. Project
 // to a nearby direction-compatible road even when motion already matched a route.
 const road=index.matchVehicle(coords,heading,12);
 if(!road||!valid(road.point)||!Number.isFinite(road.heading))return coords;
 const diff=Math.abs(((road.heading-heading+540)%360)-180);
 if(diff>35||((road.t<.03||road.t>.97)&&road.distance>2))return coords;
 if(road.edge.oneway||road.t<.03||road.t>.97)return road.point;
 const offset=major.has(road.edge.cls)?2.5:1.4,rad=road.heading*Math.PI/180;
 return [road.point[0]+Math.cos(rad)*offset/X,road.point[1]-Math.sin(rad)*offset/Y];
}
