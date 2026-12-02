// Match the DISPLAY route to loaded road topology, not each vertex independently.
// A failed match retains the official geometry; never invent a road connection.
const X=88300,Y=111320;
const dist=(a,b)=>Math.hypot((a[0]-b[0])*X,(a[1]-b[1])*Y);
const heading=(a,b)=>(Math.atan2((b[0]-a[0])*X,(b[1]-a[1])*Y)*180/Math.PI+360)%360;
const nodeKey=(p,level)=>Math.round(p[0]*X)+','+Math.round(p[1]*Y)+'|'+level;
const same=(a,b)=>dist(a,b)<.08;
const graphs=new WeakMap();
function graphFor(index){
 if(graphs.has(index))return graphs.get(index);
 const nodes=new Map(),ends=new Map();
 const node=(p,level)=>{const id=nodeKey(p,level);if(!nodes.has(id))nodes.set(id,{point:p,links:[]});return id;};
 for(const e of index.edges||[]){
  const a=node(e.a,e.level),b=node(e.b,e.level);ends.set(e.id,[a,b]);if(a===b)continue;
  if(e.oneway!==-1)nodes.get(a).links.push({id:b,length:e.len,edge:e});
  if(e.oneway!==1)nodes.get(b).links.push({id:a,length:e.len,edge:e});
 }
 const g={nodes,ends};graphs.set(index,g);return g;
}
function connection(g,start,end,limit){
 if(start===end)return {distance:0,points:[g.nodes.get(start).point]};
 const costs=new Map([[start,0]]),prev=new Map(),queue=[{id:start,cost:0}];let visits=0;
 while(queue.length&&visits++<350){
  queue.sort((a,b)=>b.cost-a.cost);const {id,cost}=queue.pop();
  if(cost!==costs.get(id)||cost>limit)continue;
  if(id===end){const path=[];let n=end;while(n!=null){path.push(g.nodes.get(n).point);n=prev.get(n);}return {distance:cost,points:path.reverse()};}
  for(const link of g.nodes.get(id)?.links||[]){const next=cost+link.length;if(next>limit||next>=(costs.get(link.id)??Infinity))continue;costs.set(link.id,next);prev.set(link.id,id);queue.push({id:link.id,cost:next});}
 }return null;
}
function joinCandidates(g,a,b,limit){
 const e=a.edge,f=b.edge;
 if(e.id===f.id){const d=(b.t-a.t)*e.len;if(Math.abs(d)<=limit&&(e.oneway===0||Math.abs(d)<.08||Math.sign(d)===e.oneway))return {distance:Math.abs(d),points:[a.point,b.point]};}
 const ea=g.ends.get(e.id),eb=g.ends.get(f.id);if(!ea||!eb)return null;
 const exits=[{i:0,d:a.t*e.len},{i:1,d:(1-a.t)*e.len}].filter(x=>e.oneway===0||x.d<.08||(x.i===1?1:-1)===e.oneway);
 const entries=[{i:0,d:b.t*f.len},{i:1,d:(1-b.t)*f.len}].filter(x=>f.oneway===0||x.d<.08||(x.i===0?1:-1)===f.oneway);
 let best=null;
 for(const x of exits)for(const y of entries){
  const left=limit-x.d-y.d;if(left<0)continue;
  const c=connection(g,ea[x.i],eb[y.i],left);if(!c)continue;
  const d=x.d+y.d+c.distance;if(!best||d<best.distance)best={distance:d,points:[a.point,...c.points,b.point]};
 }return best;
}
const push=(out,p)=>{if(!out.length||!same(out.at(-1),p))out.push(p);};
// Take ordered anchors roughly every 26m. The original path still bounds every accepted detour.
// This removes short GPS spikes around corners without moving the route to a disconnected parallel road.
export function alignBusRouteToRoads(coordinates,index,bounds){
 if(!Array.isArray(coordinates)||coordinates.length<2||!index?.size)return {coordinates,matched:0};
 const g=graphFor(index);
 const w=bounds?.getWest?.(),e=bounds?.getEast?.(),s=bounds?.getSouth?.(),n=bounds?.getNorth?.();
 const scoped=[w,e,s,n].every(Number.isFinite);
 const nearby=p=>!scoped||p[0]>=w-.0025&&p[0]<=e+.0025&&p[1]>=s-.002&&p[1]<=n+.002;
 const anchors=[0];let length=0;
 for(let i=1;i<coordinates.length;i++){length+=dist(coordinates[i-1],coordinates[i]);if(length>=26||i===coordinates.length-1){anchors.push(i);length=0;}}
 const candidates=anchors.map((i,k)=>{
  const p=coordinates[i];if(!nearby(p))return [];
  const a=coordinates[anchors[Math.max(0,k-1)]],b=coordinates[anchors[Math.min(anchors.length-1,k+1)]];
  return index.routeCandidates(p,dist(a,b)>5?heading(a,b):null,38,4);
 });
 const spans=[];let matched=0,prior=null;
 for(let k=1;k<anchors.length;k++){
  const from=anchors[k-1],to=anchors[k];let raw=0;
  for(let i=from+1;i<=to;i++)raw+=dist(coordinates[i-1],coordinates[i]);
  let best=null;
  const starts=prior?[prior]:candidates[k-1];
  if(raw<=220&&starts.length&&candidates[k].length)for(const a of starts)for(const b of candidates[k]){
   const limit=Math.min(260,Math.max(40,raw*1.65+18));
   const path=joinCandidates(g,a,b,limit);if(!path)continue;
   const direct=dist(a.point,b.point);
   if(path.distance<.1&&raw>45||path.distance>direct*2.5+35)continue;
   const score=a.cost+b.cost+Math.abs(raw-path.distance)*.17+path.distance*.06;
   if(!best||score<best.score)best={...path,score,b};
  }
  if(best){spans.push({from,to,points:best.points,matched:true});prior=best.b;}
  else{spans.push({from,to,points:coordinates.slice(from,to+1),matched:false});prior=null;}
 }
 // A snapped span next to raw geometry can introduce a perpendicular spur.
 // Retain raw geometry at both edges of an unverified seam instead of inventing a connection.
 let changed=true;
 while(changed){changed=false;
  for(let i=1;i<spans.length;i++){
   const a=spans[i-1],b=spans[i];
   if(dist(a.points.at(-1),b.points[0])<=3)continue;
   for(const span of [a,b])if(span.matched){span.points=coordinates.slice(span.from,span.to+1);span.matched=false;changed=true;}
  }
 }
 const out=[];for(const span of spans){if(span.matched)matched++;for(const p of span.points)push(out,p);}
 return matched&&out.length>=2?{coordinates:out,matched}:{coordinates,matched:0};
}
