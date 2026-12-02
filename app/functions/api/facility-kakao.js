// Only place ID/URL may persist for KakaoMap linking; other provider facts are live display only.
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const keyFor=env=>env.KAKAO_LOCAL_REST_API_KEY||env.KAKAO_REST_API_KEY;
const enabled=env=>env.KAKAO_LOCAL_LIVE_ENABLED==='1'&&!!keyFor(env)&&!!env.SEOUL_FACILITIES_DB;
const clean=(s,n=160)=>String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
const normalized=s=>clean(s).normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const distance=(x,y,lng,lat)=>Math.hypot((x-lng)*88300,(y-lat)*111320);
export function matchKakaoFacility(documents,query){
 const candidates=(Array.isArray(documents)?documents:[]).filter(d=>d&&normalized(d.place_name)===normalized(query.name)&&Number.isFinite(Number(d.x))&&Number.isFinite(Number(d.y))&&distance(Number(d.x),Number(d.y),query.lng,query.lat)<=80);
 // Ambiguous duplicates are not silently attributed to the selected facility.
 if(candidates.length!==1)return null;
 const d=candidates[0];let url;
 try{url=new URL(d.place_url);if(!['http:','https:'].includes(url.protocol)||url.hostname!=='place.map.kakao.com'||!/^\/\d+\/?$/.test(url.pathname))return null;if(url.username||url.password||url.port)return null;url=new URL('https://place.map.kakao.com/'+url.pathname.split('/')[1]);}catch{return null;}
 const phone=clean(d.phone,35),address=clean(d.road_address_name||d.address_name,220);
 return {address,phone:/^\+?[0-9()\-\s]{7,24}$/.test(phone)?phone:'',url:url.href};
}
// Supplementary local burst guard; the shared D1 counter is authoritative.
// Count attempted requests, including upstream failures, before external I/O.
export const DAILY_LIMIT=1000;
export const QUOTA_SQL=`INSERT INTO kakao_local_daily_quota (day, calls) VALUES (?, 1)
 ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls < ? RETURNING calls`;
export async function reserveKakaoQuota(db,now=Date.now()){
 const day=new Date(now+9*60*60*1000).toISOString().slice(0,10);
 const row=await db.prepare(QUOTA_SQL).bind(day,DAILY_LIMIT).first();
 return row!==null&&Number.isInteger(row?.calls)&&row.calls>=1&&row.calls<=DAILY_LIMIT;
}
let windowStart=0,count=0;
function budget(now){if(now-windowStart>=60000){windowStart=now;count=0;}return ++count<=30;}
const validQuery=({name,lng,lat})=>name.length>=2&&Number.isFinite(lng)&&Number.isFinite(lat)&&lng>=126.87&&lng<=127.05&&lat>=37.43&&lat<=37.57;
export async function ownFacilityKey(q){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([normalized(q.name),q.lng.toFixed(6),q.lat.toFixed(6)])));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function storeKakaoLink(db,q,url){
 const match=/^https:\/\/place\.map\.kakao\.com\/(\d+)$/.exec(url);
 if(!match)return;
 await db.prepare('INSERT INTO kakao_facility_links (facility_key, place_id, place_url) VALUES (?, ?, ?) ON CONFLICT(facility_key) DO UPDATE SET place_id=excluded.place_id,place_url=excluded.place_url').bind(await ownFacilityKey(q),match[1],url).run();
}
export async function readKakaoLink(db,q){
 const row=await db.prepare('SELECT place_id,place_url FROM kakao_facility_links WHERE facility_key=?').bind(await ownFacilityKey(q)).first();
 return row&&/^\d+$/.test(row.place_id)&&row.place_url==='https://place.map.kakao.com/'+row.place_id?row.place_url:'';
}
export async function onRequestGet({env,request}){
 const result={enabled:enabled(env)};
 if(!request||!env.SEOUL_FACILITIES_DB)return reply(result);
 const params=new URL(request.url).searchParams;
 const q={name:clean(params.get('name'),90),lng:Number(params.get('lng')),lat:Number(params.get('lat'))};
 if(validQuery(q))try{const link=await readKakaoLink(env.SEOUL_FACILITIES_DB,q);if(link)result.link=link;}catch{}
 return reply(result);
}
export async function onRequestPost({request,env,fetcher=fetch}){
 if(!enabled(env))return reply({status:'disabled'},503);
 if(request.headers.get('origin')!==new URL(request.url).origin||!request.headers.get('content-type')?.startsWith('application/json'))return reply({status:'invalid_request'},403);
 if(Number(request.headers.get('content-length')||0)>1024)return reply({status:'invalid_request'},400);
 let input;try{const body=await request.text();if(body.length>1024)throw Error();input=JSON.parse(body);}catch{return reply({status:'invalid_request'},400);}
 const name=clean(input?.name,90),lng=input?.lng,lat=input?.lat;
 if(!validQuery({name,lng,lat}))return reply({status:'invalid_request'},400);
 if(!budget(Date.now()))return reply({status:'rate_limited'},429);
 try{if(!await reserveKakaoQuota(env.SEOUL_FACILITIES_DB))return reply({status:'rate_limited'},429);}catch{return reply({status:'unavailable'},503);}
 try{
  const url=new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
  url.search=new URLSearchParams({query:name,x:String(lng),y:String(lat),radius:'100',size:'15',sort:'distance'});
  const upstream=await fetcher(url,{headers:{Authorization:'KakaoAK '+keyFor(env),Accept:'application/json'},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(7000)});
  if(!upstream.ok)return reply({status:'unavailable'},502);
  const place=matchKakaoFacility((await upstream.json()).documents,{name,lng,lat});
  if(place)try{await storeKakaoLink(env.SEOUL_FACILITIES_DB,{name,lng,lat},place.url);}catch{/* Link storage is optional; never persist live facts. */}
  return place?reply({status:'ok',place}):reply({status:'not_found'});
 }catch{return reply({status:'unavailable'},502);}
}
