// Conservative explicit-closure matcher, independent of display aliases.
const nameKey=p=>String(p?.registeredName||p?.name||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'').trim();
const addressKey=p=>String(p?.address||'').normalize('NFKC').replace(/^서울특별시\s*|^서울시\s*|^서울\s*/,'').replace(/\s+/g,'').trim();
const identity=p=>String(p?.category||'')+'|'+nameKey(p);
function closeCoordinates(a,b,meters){
 const values=[a?.lng,a?.lat,b?.lng,b?.lat];if(values.some(v=>v==null||v===''||!Number.isFinite(Number(v))))return false;
 const [x,y,u,v]=values.map(Number);
 return Math.hypot((x-u)*111195*Math.cos((y+v)*Math.PI/360),(y-v)*111195)<=meters;
}
function matches(a,b){
 if(!nameKey(a)||identity(a)!==identity(b))return false;
 const x=addressKey(a),y=addressKey(b);
 return !!x&&!!y&&x===y&&closeCoordinates(a,b,15);
}
export function closureFilter(closed=[],active=[]){
 const index=new Map(),live=new Map();
 for(const [records,map] of [[closed,index],[active,live]])for(const p of records){const k=identity(p);if(!map.has(k))map.set(k,[]);map.get(k).push(p);}
 return p=>!(live.get(identity(p))||[]).some(a=>matches(a,p))&&(index.get(identity(p))||[]).some(c=>matches(c,p));
}
