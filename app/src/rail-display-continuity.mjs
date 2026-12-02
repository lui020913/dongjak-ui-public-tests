// Visual repair only: do not add graph edges to live navigation or claim surveyed geometry.
const X=88300,Y=111320,MAX_GAP=60;
const metric=(a,b)=>[(b[0]-a[0])*X,(b[1]-a[1])*Y];
const distance=(a,b)=>Math.hypot(...metric(a,b));
const dot=(a,b)=>{const den=Math.hypot(...a)*Math.hypot(...b);return den?(a[0]*b[0]+a[1]*b[1])/den:0;};
const key=p=>p.map(x=>x.toFixed(6)).join(',');
const local=p=>p[0]>=126.88&&p[0]<=127.02&&p[1]>=37.46&&p[1]<=37.54;
// A short, display-only bridge follows endpoint tangents; constrain its lateral
// offset to 3m from the original chord. Never change verified track vertices.
function bridgeCurve(a,b,prev,next){
 const v=metric(prev,a),w=metric(b,next),chord=metric(a,b),d=Math.hypot(...chord);
 const n=[-chord[1]/d,chord[0]/d],unit=x=>{const l=Math.hypot(...x);return l?x.map(y=>y/l):[0,0];};
 const u=unit(v),z=unit(w),arm=Math.min(d/3,8);
 const c=[a[0]+u[0]*arm/X,a[1]+u[1]*arm/Y],e=[b[0]-z[0]*arm/X,b[1]-z[1]*arm/Y];
 const points=[a];
 for(let i=1;i<6;i++){const t=i/6,s=1-t,q=[0,1].map(k=>s*s*s*a[k]+3*s*s*t*c[k]+3*s*t*t*e[k]+t*t*t*b[k]);
  const along=metric(a,q),lateral=along[0]*n[0]+along[1]*n[1],excess=lateral-Math.max(-3,Math.min(3,lateral));
  points.push([q[0]-excess*n[0]/X,q[1]-excess*n[1]/Y]);
 }
 return [...points,b];
}
const supported=new Set(['1호선','2호선','4호선','7호선','9호선','신림선']);
export function repairRailDisplayContinuity(collection){
 const features=collection?.features||[],lines=new Map(),bridges=[];
 for(const f of features){
  const line=f.properties?.line,c=f.geometry?.coordinates;if(!supported.has(line)||f.geometry?.type!=='LineString'||c?.length<2)continue;
  if(!lines.has(line))lines.set(line,new Map());
  const nodes=lines.get(line);
  const node=p=>{const k=key(p);if(!nodes.has(k))nodes.set(k,{p,neighbors:new Map(),parent:k});return nodes.get(k);};
  const root=k=>{let a=nodes.get(k);while(a.parent!==key(a.p))a=nodes.get(a.parent);return key(a.p);};
  for(let i=1;i<c.length;i++){
   const a=c[i-1],b=c[i],ka=key(a),kb=key(b);if(ka===kb)continue;
   const na=node(a),nb=node(b);na.neighbors.set(kb,b);nb.neighbors.set(ka,a);
   na.props=f.properties;nb.props=f.properties;
   const ra=root(ka),rb=root(kb);if(ra!==rb)nodes.get(ra).parent=rb;
  }
 }
 for(const [line,nodes] of lines){
  const root=k=>{let a=nodes.get(k);while(a.parent!==key(a.p))a=nodes.get(a.parent);return key(a.p);};
  const ends=[...nodes.values()].filter(n=>n.neighbors.size===1&&local(n.p)&&(n.props.opacity??1)>.18);
  const nearest=new Map();
  for(const a of ends)for(const b of ends){
   if(a===b)continue; // a circular line can have a local gap despite belonging to one component
   const d=distance(a.p,b.p);if(d<.15||d>MAX_GAP)continue;
   const av=metric([...a.neighbors.values()][0],a.p),bv=metric([...b.neighbors.values()][0],b.p),ab=metric(a.p,b.p),ba=metric(b.p,a.p);
   const da=dot(av,ab),db=dot(bv,ba);
   // Permit a short station curve with one perpendicular tangent, but never
   // join back-facing endpoints or side-by-side parallel tracks.
   if(Math.min(da,db)<-.2||Math.max(da,db)<.75||da+db<.7)continue;
   if(!nearest.has(a)||d<nearest.get(a).d)nearest.set(a,{b,d});
  }
  const used=new Set();
  for(const [a,{b}] of nearest){
   if(used.has(a)||used.has(b)||nearest.get(b)?.b!==a)continue;
   used.add(a);used.add(b);
   bridges.push({type:'Feature',properties:{...a.props,line,opacity:Math.min(a.props.opacity??.97,b.props.opacity??.97),source:'display-gap-approximation',schematic:true,displayGap:true},geometry:{type:'LineString',coordinates:bridgeCurve(a.p,b.p,[...a.neighbors.values()][0],[...b.neighbors.values()][0])}});
  }
 }
 return bridges.length?{...collection,features:[...features,...bridges]}:collection;
}

// Cartographic simplification is applied only to a copy used for map rendering.
// Keep endpoints, shared junctions and station-near vertices; never alter routing.
export function simplifyRailDisplay(collection,stations=[],tolerance=6){
 const features=collection?.features||[],shared=new Map(),anchors=new Map();
 for(const f of stations){const line=String(f.properties?.line||'');const p=f.geometry?.coordinates;if(!Array.isArray(p)||p.length!==2)continue;
  const name=line==='신림'?'신림선':line.endsWith('호선')||line==='신림선'?line:line+'호선';if(!anchors.has(name))anchors.set(name,[]);anchors.get(name).push(p);}
 for(const f of features){const c=f.geometry?.coordinates;if(f.geometry?.type!=='LineString'||c?.length<2)continue;const line=f.properties?.line;
  for(const p of [c[0],c.at(-1)]){const k=line+'|'+key(p);shared.set(k,(shared.get(k)||0)+1);}}
 const deviation=(p,a,b)=>{const v=metric(a,b),w=metric(a,p),d=v[0]*v[0]+v[1]*v[1],t=d?Math.max(0,Math.min(1,(w[0]*v[0]+w[1]*v[1])/d)):0;return Math.hypot(w[0]-v[0]*t,w[1]-v[1]*t);};
 let changed=false;
 const output=features.map(f=>{
  const c=f.geometry?.coordinates,line=f.properties?.line;
  if(f.geometry?.type!=='LineString'||c?.length<3||f.properties?.displayGap||f.properties?.schematic!==false||!supported.has(line))return f;
  const keep=new Set([0,c.length-1]),station=anchors.get(line)||[];
  for(let i=1;i<c.length-1;i++)if(shared.has(line+'|'+key(c[i]))||station.some(p=>distance(p,c[i])<=25))keep.add(i);
  const pinned=[...keep].sort((a,b)=>a-b),stack=pinned.slice(1).map((b,i)=>[pinned[i],b]);
  while(stack.length){const [a,b]=stack.pop();let at=-1,max=tolerance;
   for(let i=a+1;i<b;i++){const d=deviation(c[i],c[a],c[b]);if(d>max){max=d;at=i;}}
   if(at!==-1){keep.add(at);stack.push([a,at],[at,b]);}
  }
  const points=[...keep].sort((a,b)=>a-b).map(i=>c[i]);
  if(points.length===c.length)return f;changed=true;
  return {...f,geometry:{...f.geometry,coordinates:points}};
 });
 return changed?{...collection,features:output}:collection;
}

// Round visible bends rather than merely deleting vertices. The original rail
// network remains untouched. Join degree-two, same-style pieces first so
// feature boundaries do not prevent smoothing.
export function roundRailDisplay(collection,stations=[]){
 const features=collection?.features||[],endpoints=new Map(),eligible=new Set(),stationByLine=new Map();
 const lineName=s=>s==='신림'?'신림선':s.endsWith('호선')||s==='신림선'?s:s+'호선';
 for(const s of stations){const line=lineName(String(s.properties?.line||'')),p=s.geometry?.coordinates;if(!stationByLine.has(line))stationByLine.set(line,[]);if(Array.isArray(p)&&p.length===2)stationByLine.get(line).push(p);}
 const endpoint=(f,p)=>f.properties.line+'|'+key(p);
 features.forEach((f,i)=>{const c=f.geometry?.coordinates;if(f.geometry?.type!=='LineString'||c?.length<2||!supported.has(f.properties?.line))return;
  for(const p of [c[0],c.at(-1)]){const k=endpoint(f,p);if(!endpoints.has(k))endpoints.set(k,[]);endpoints.get(k).push(i);}
  if(!f.properties.displayGap)eligible.add(i);
 });
 const used=new Set(),output=[],lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];let changed=false;
 const style=f=>JSON.stringify(f.properties);
 for(let i=0;i<features.length;i++){
  if(used.has(i))continue;const f=features[i];if(!eligible.has(i)){output.push(f);continue;}
  let c=f.geometry.coordinates.slice();used.add(i);
  for(const reverse of [false,true]){
   if(reverse)c.reverse();
   for(;;){const last=c.at(-1),links=endpoints.get(endpoint(f,last))||[];if(links.length!==2)break;
    const next=links.find(j=>!used.has(j));if(next===undefined||!eligible.has(next)||style(features[next])!==style(f))break;
    const q=features[next].geometry.coordinates,oriented=key(q[0])===key(last)?q:q.slice().reverse();
    c.push(...oriented.slice(1));used.add(next);changed=true;
   }
   if(reverse)c.reverse();
  }
  // Preserve the nearest mapped vertex to each station (not all nearby vertices).
  const pinned=new Set([0,c.length-1]);for(const s of stationByLine.get(f.properties.line)||[]){let best=Infinity,at=-1;for(let j=0;j<c.length;j++){const d=distance(s,c[j]);if(d<best){best=d;at=j;}}if(best<=65)pinned.add(at);}
  for(let j=1;j<c.length-1;j++)if((endpoints.get(endpoint(f,c[j]))||[]).length>2)pinned.add(j);
  // Douglas-Peucker with a 10m maximum error, then bounded quadratic fillets.
  const deviation=(p,a,b)=>{const v=metric(a,b),w=metric(a,p),d=v[0]*v[0]+v[1]*v[1],t=d?Math.max(0,Math.min(1,(w[0]*v[0]+w[1]*v[1])/d)):0;return Math.hypot(w[0]-v[0]*t,w[1]-v[1]*t);};
  const fixed=[...pinned].sort((a,b)=>a-b),keep=new Set(fixed),stack=fixed.slice(1).map((b,j)=>[fixed[j],b]);
  while(stack.length){const [a,b]=stack.pop();let at=-1,max=10;for(let j=a+1;j<b;j++){const d=deviation(c[j],c[a],c[b]);if(d>max){max=d;at=j;}}if(at>=0){keep.add(at);stack.push([a,at],[at,b]);}}
  const order=[...keep].sort((a,b)=>a-b),points=order.map(j=>c[j]),rounded=[points[0]];
  for(let j=1;j<points.length-1;j++){
   const a=points[j-1],b=points[j],d=points[j+1],ab=distance(a,b),bc=distance(b,d),cos=dot(metric(a,b),metric(b,d));
   if(pinned.has(order[j])||cos>.998||cos<-.8||Math.min(ab,bc)<3){rounded.push(b);continue;}
   // Cut at most 24m along each adjacent segment; curve remains within 12m
   // of the simplified corner and cannot consume adjacent vertices.
   const cut=Math.min(24,ab*.38,bc*.38),u=lerp(b,a,cut/ab),v=lerp(b,d,cut/bc);
   for(let k=0;k<=8;k++){const t=k/8,s=1-t;rounded.push([0,1].map(n=>s*s*u[n]+2*s*t*b[n]+t*t*v[n]));}
  }
  if(points.length>1)rounded.push(points.at(-1));
  if(rounded.length!==f.geometry.coordinates.length||rounded.some((p,j)=>p[0]!==f.geometry.coordinates[j]?.[0]||p[1]!==f.geometry.coordinates[j]?.[1])){changed=true;output.push({...f,geometry:{...f.geometry,coordinates:rounded}});}else output.push(f);
 }
 return changed?{...collection,features:output}:collection;
}

// Presentation rule for the Saetgang–Daebang corridor: a direct station-to-
// station line, not a literal tunnel trace. Only a validated continuous
// Sillim terminal path is eligible; retain the rest of the line unchanged.
export function straightenSillimTerminalDisplay(collection,stations=[]){
 const anchor=name=>stations.find(f=>['신림','신림선'].includes(f.properties?.line)&&String(f.properties?.name||'').replace(/역$/,'')===name)?.geometry?.coordinates;
 const a=anchor('샛강'),b=anchor('대방');if(!a||!b)return collection;
 const candidates=collection.features.filter(f=>f.properties?.line==='신림선'&&!f.properties?.displayGap&&f.geometry?.type==='LineString');
 if(candidates.length!==1)return collection;
 const f=candidates[0],raw=f.geometry.coordinates;if(raw.length<3)return collection;
 const reverse=distance(raw.at(-1),a)<distance(raw[0],a),c=reverse?raw.slice().reverse():raw;
 if(distance(c[0],a)>250)return collection;
 // Find Daebang on this continuous corridor, not an unrelated nearby branch.
 let at=-1,best=Infinity,along=0;
 for(let i=1;i<c.length;i++){along+=distance(c[i-1],c[i]);if(along>1500)break;const d=distance(c[i],b);if(d<best){best=d;at=i;}}
 if(at<1||at>=c.length-1||best>100)return collection;
 const result=[a,b,...c.slice(at+1)];
 if(reverse)result.reverse();
 return {...collection,features:collection.features.map(x=>x===f?{...f,geometry:{...f.geometry,coordinates:result}}:x)};
}
