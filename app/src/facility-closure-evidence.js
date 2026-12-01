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

// Keep only recent, bounded viewport and explicit-search snapshots. No storage,
// network calls or map frame work here; never use search absence as evidence.
const cache=new Map();
const MAX_SNAPSHOTS=3,TTL=120000;
export function rememberFacilityClosureEvidence(key,closed=[],active=[],now=Date.now()){
 if(!['viewport','search','nearby'].includes(key))return;
 cache.set(key,{closed:closed.slice(0,4000),active:active.slice(0,6000),expires:now+TTL});
 while(cache.size>MAX_SNAPSHOTS)cache.delete(cache.keys().next().value);
}
let compiled=null,lastEntries=null;
export function isCachedClosedFacility(p,now=Date.now()){
 if(!p||typeof p!=='object'||!p.name||!p.address||!p.category)return false;
 if(/^서울 열린데이터광장|^verified-local/.test(String(p.source||'')))return false;
 for(const [key,value] of cache)if(value.expires<=now)cache.delete(key);
 if(!cache.size){compiled=null;lastEntries=null;return false;}
 const entries=[...cache.values()];
 if(!lastEntries||entries.length!==lastEntries.length||entries.some((v,i)=>v!==lastEntries[i])){
   lastEntries=entries;compiled=closureFilter(entries.flatMap(v=>v.closed),entries.flatMap(v=>v.active));
 }
 return compiled(p);
}
