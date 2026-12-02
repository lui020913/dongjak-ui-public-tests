import {mergeBusRouteMetadata} from '../src/bus-route-identity.mjs';
import {FIXED_RAIL_STATION_ORDER} from '../src/fixed-rail-data.js';
import {resolveRailDirection} from '../src/features/liveTransit/train-lanes.js';
import {busSegmentKey,metroSegmentKey,MAX_SEGMENTS,MAX_SAMPLES} from '../src/transit-segment-learning.mjs';
const DAY=86400000,KST=9*3600000,TTL=30*DAY,MAX_SCOPES=64,MAX_ROWS=256,MAX_BYTES=180000;
const initialized=new WeakMap();
const name=s=>String(s??'').replace(/\s|\([^)]*\)/g,'').replace(/역$/,'');
const epoch=r=>Date.parse(r?.observedAt||'');
const dayKey=now=>new Date(now+KST).toISOString().slice(0,10);
const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
export function dailyLiveLimit(value,fallback=800){const n=Number(value);return Number.isSafeInteger(n)&&n>=0&&n<=100000?n:fallback;}
export async function initSharedTransit(db){
 if(!initialized.has(db)){
  const init=db.batch([
   db.prepare('CREATE TABLE IF NOT EXISTS dj_transit_scope_v1 (id TEXT PRIMARY KEY, stamp INTEGER NOT NULL DEFAULT 0, lease INTEGER NOT NULL DEFAULT 0, token TEXT NOT NULL DEFAULT \'\', data TEXT NOT NULL DEFAULT \'null\')'),
   db.prepare('CREATE TABLE IF NOT EXISTS dj_transit_budget_v1 (mode TEXT NOT NULL, day TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(mode,day))'),
   db.prepare('CREATE TABLE IF NOT EXISTS dj_transit_profile_v1 (id TEXT PRIMARY KEY, scope TEXT NOT NULL, mean REAL NOT NULL, n INTEGER NOT NULL, stamp INTEGER NOT NULL)')
  ]).catch(e=>{initialized.delete(db);throw e;});
  initialized.set(db,init);
 }
 await initialized.get(db);
}
export async function reserveLiveCall(db,mode,limit,now=Date.now()){
 await initSharedTransit(db);
 if(limit<=0)return false;
 const row=await statement(db,'INSERT INTO dj_transit_budget_v1(mode,day,used) VALUES(?,?,1) ON CONFLICT(mode,day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used',mode,dayKey(now),limit).first();
 return Boolean(row);
}
export async function blockLiveCalls(db,mode,limit,now=Date.now()){
 await initSharedTransit(db);
 await statement(db,'INSERT INTO dj_transit_budget_v1(mode,day,used) VALUES(?,?,?) ON CONFLICT(mode,day) DO UPDATE SET used=max(used,excluded.used)',mode,dayKey(now),limit).run();
}
export function boundedSnapshot(value){
 const copy={...value,list:Array.isArray(value.list)?value.list.slice(0,MAX_ROWS):[]};
 if(Array.isArray(value.routes))copy.routes=value.routes.slice(0,8);
 let raw=JSON.stringify(copy);
 while(raw.length>MAX_BYTES&&copy.list.length){copy.list.pop();raw=JSON.stringify(copy);}
 return raw.length<=MAX_BYTES?raw:null;
}
function metroSequence(line,direction,station,destination){
 const code=line.replace('호선',''),names=FIXED_RAIL_STATION_ORDER[code];
 if(!names)return null;
 const up=['1','7'].includes(code)?names:[...names].reverse();
 const a=up.indexOf(station),b=up.indexOf(name(String(destination??'').replace(/행$/,'')));
 const terminal=code==='7'?({석남:'down',온수:'down',부평구청:'down',장암:'up',도봉산:'up'})[name(destination)]:code==='9'?({중앙보훈병원:'down',개화:'up',김포공항:'up'})[name(destination)]:null;
 const dir=resolveRailDirection(line,direction,a,b,terminal);
 if(!dir)return null;
 const ordered=dir==='up'?up:[...up].reverse();
 return {dir,next:ordered[ordered.indexOf(station)+1],known:ordered.includes(station)};
}
export function deriveSharedSamples(mode,scope,before=[],after=[],now=Date.now()){
 const old=new Map(before.map(r=>[String(r.id),r])),groups=new Map();
 for(const b of after){
  const a=old.get(String(b.id)),t=epoch(b),previous=epoch(a),dt=(t-previous)/1000;
  if(!a||!Number.isFinite(dt)||dt<5||dt>180||t>now+10000||now-t>180000)continue;
  let key,seconds;
  if(mode==='bus'){
   const ord=b.sectionOrder,full=b.fullSectionDistanceRaw,priorFull=a.fullSectionDistanceRaw;
   const x=a.sectionDistanceRaw,y=b.sectionDistanceRaw;
   if(String(a.routeId)!==scope||String(b.routeId)!==scope||!Number.isInteger(ord)||ord<1||a.sectionOrder!==ord||a.atStop||b.atStop||a.nextStopId!==b.nextStopId||!Number.isFinite(full)||full<=0||!Number.isFinite(priorFull)||Math.abs(priorFull/full-1)>.05||!Number.isFinite(x)||!Number.isFinite(y)||x<0||y>full||y<=x)continue;
   const progress=(y-x)/full;
   if(progress<.12||progress>1)continue;
   key=busSegmentKey(scope,ord,ord+1);seconds=dt/progress;
  }else if(mode==='metro'){
   if(a.line!==scope||b.line!==scope||a.trainNo!==b.trainNo||String(a.direction)!==String(b.direction)||String(a.status)!=='2'||String(b.status)!=='1')continue;
   const from=name(a.station),to=name(b.station),seq=metroSequence(scope,a.direction,from,a.destination);
   if(!seq?.known||seq.next!==to)continue;
   key=metroSegmentKey(scope,seq.dir,from,to);seconds=(t-(Date.parse(a.eventAt||a.observedAt)))/1000;
  }
  if(!key||key.length>180||!Number.isFinite(seconds)||seconds<8||seconds>900)continue;
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(seconds);
 }
 // One robust representative sample per segment per provider snapshot.
 return [...groups].map(([key,values])=>{values.sort((a,b)=>a-b);const mid=Math.floor(values.length/2);return {key,seconds:values.length%2?values[mid]:(values[mid-1]+values[mid])/2};});
}
export function retainMetroEventTimes(before,after){
 const old=new Map(before.map(r=>[String(r.id),r]));
 return after.map(row=>{const a=old.get(String(row.id));return {...row,eventAt:a&&a.station===row.station&&a.status===row.status&&a.direction===row.direction?(a.eventAt||a.observedAt):row.observedAt};});
}
export async function readSharedProfiles(db,scopes,now=Date.now()){
 if(!scopes.length)return [];
 await initSharedTransit(db);
 const ids=[...new Set(scopes)].slice(0,16);
 const rows=await statement(db,'SELECT id,mean,n,stamp FROM dj_transit_profile_v1 WHERE scope IN ('+ids.map(()=>'?').join(',')+') AND stamp>=? ORDER BY stamp DESC LIMIT ?',...ids,now-TTL,MAX_SEGMENTS).all();
 return (rows.results||[]).map(r=>[r.id,{mean:r.mean,n:r.n,at:r.stamp}]);
}
export async function sharedDatabaseScope(db,mode,scope,ttl,load,isGood=()=>true,now=Date.now){
 await initSharedTransit(db);
 const id=mode+':'+scope,at=now(),token=crypto.randomUUID();
 const row=await statement(db,'SELECT stamp,lease,data FROM dj_transit_scope_v1 WHERE id=?',id).first();
 const parse=r=>{try{return JSON.parse(r?.data||'null');}catch{return null;}};
 const cached=parse(row);
 if(cached&&at-row.stamp<ttl*1000)return cached;
 const usable=cached&&at-row.stamp<=(mode==='bus'?120000:mode==='metro'?150000:mode==='bus-geometry'?86400000:900000)?cached:null;
 const lease=await statement(db,'INSERT INTO dj_transit_scope_v1(id,lease,token) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET lease=excluded.lease,token=excluded.token WHERE lease<=? AND stamp<=? RETURNING token',id,at+45000,token,at,at-ttl*1000).first();
 if(!lease){
  const latest=await statement(db,'SELECT stamp,data FROM dj_transit_scope_v1 WHERE id=?',id).first();
  if(latest&&now()-latest.stamp<=(mode==='bus'?120000:mode==='metro'?150000:mode==='bus-geometry'?86400000:900000)){const value=parse(latest);if(value)return value;}
  throw Error('LIVE_SCOPE_PENDING');
 }
 try{
  let value={...await load(),snapshotAt:new Date(now()).toISOString()};
  if(!isGood(value)){if(usable)return usable;return value;}
  if(mode==='bus'&&Array.isArray(value.list))value={...value,list:mergeBusRouteMetadata(value.list,cached?.list||[])};
  if(mode==='metro'&&Array.isArray(value.list))value={...value,list:retainMetroEventTimes(cached?.list||[],value.list)};
  const raw=boundedSnapshot(value);if(!raw){if(mode==='bus-geometry')return value;throw Error('LIVE_SCOPE_TOO_LARGE');}
  const stored=JSON.parse(raw),stamp=now();
  const samples=deriveSharedSamples(mode,scope,cached?.list||[],stored.list||[],stamp);
  const writes=samples.map(({key,seconds})=>statement(db,`INSERT INTO dj_transit_profile_v1(id,scope,mean,n,stamp)
    SELECT ?,?,?,1,? WHERE EXISTS(SELECT 1 FROM dj_transit_scope_v1 WHERE id=? AND token=?)
    ON CONFLICT(id) DO UPDATE SET mean=mean+(excluded.mean-mean)*1.0/min(n+1,20),n=min(n+1,?),stamp=excluded.stamp
    WHERE n<5 OR excluded.mean BETWEEN mean*.25 AND mean*4`,key,id,seconds,stamp,id,token,MAX_SAMPLES));
  writes.push(statement(db,'UPDATE dj_transit_scope_v1 SET stamp=?,data=?,lease=0,token=\'\' WHERE id=? AND token=?',stamp,raw,id,token));
  writes.push(statement(db,'DELETE FROM dj_transit_profile_v1 WHERE stamp<? OR id IN (SELECT id FROM dj_transit_profile_v1 ORDER BY stamp DESC,id LIMIT -1 OFFSET ?)',stamp-TTL,MAX_SEGMENTS));
  writes.push(statement(db,'DELETE FROM dj_transit_scope_v1 WHERE lease<=? AND id IN (SELECT id FROM dj_transit_scope_v1 WHERE lease<=? ORDER BY stamp DESC,id LIMIT -1 OFFSET ?)',stamp,stamp,MAX_SCOPES));
  writes.push(statement(db,'DELETE FROM dj_transit_budget_v1 WHERE day<?',dayKey(stamp-2*DAY)));
  await db.batch(writes);
  return stored;
 }catch(error){if(usable)return usable;throw error;}
 finally{await statement(db,'UPDATE dj_transit_scope_v1 SET lease=0,token=\'\' WHERE id=? AND token=?',id,token).run().catch(()=>{});}
}

// Read-only fast path: no provider call, no lease or quota reservation.
export async function readRecentTransit(db,mode,scopes=[],now=Date.now()){
 if(!['bus','metro'].includes(mode))return [];
 await initSharedTransit(db);
 const age=mode==='bus'?150000:60000,ids=[...new Set(scopes)].slice(0,8).map(x=>mode+':'+x);
 const args=[now-age,mode+':%'];
 const where=ids.length?' AND id IN ('+ids.map(()=>'?').join(',')+')':'';
 const result=await statement(db,'SELECT id,stamp,data FROM dj_transit_scope_v1 WHERE stamp>=? AND id LIKE ?'+where+' ORDER BY stamp DESC LIMIT 8',...args,...ids).all();
 return (result.results||[]).flatMap(r=>{try{
  const data=JSON.parse(r.data),scope=r.id.slice(mode.length+1);
  const rows=(data.list||[]).filter(v=>{const t=epoch(v);return Number.isFinite(t)&&t<=now+10000&&now-t<=age;});
  return rows.length?[{scope,rows,stamp:data.snapshotAt||new Date(r.stamp).toISOString()}]:[];
 }catch{return [];}});
}

export async function liveBudgetExhausted(db,mode,limit,now=Date.now()){
 if(limit<=0)return true;
 await initSharedTransit(db);const row=await statement(db,'SELECT used FROM dj_transit_budget_v1 WHERE mode=? AND day=?',mode,dayKey(now)).first();return Number(row?.used||0)>=limit;
}

export async function readBusPlanRoutes(db,scopes=[],now=Date.now()){
 await initSharedTransit(db);
 const ids=[...new Set(scopes)].slice(0,8).map(x=>'bus-geometry:'+x),args=[now-86400000,'bus-geometry:%'];
 const rows=await statement(db,'SELECT data FROM dj_transit_scope_v1 WHERE stamp>=? AND id LIKE ?'+(ids.length?' AND id IN ('+ids.map(()=>'?').join(',')+')':'')+' ORDER BY stamp DESC LIMIT 8',...args,...ids).all();
 const routes=[];let bytes=0;
 for(const row of rows.results||[])try{const route=JSON.parse(row.data);if(!route?.schedule||!Array.isArray(route.coordinates)||route.coordinates.length<2||!Array.isArray(route.stops))continue;const size=row.data.length;if(bytes+size>400000)continue;bytes+=size;routes.push(route);}catch{}
 return routes;
}
