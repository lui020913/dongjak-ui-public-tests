// Only place ID/URL may persist for KakaoMap linking; other provider facts are live display only.
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const keyFor=env=>env.KAKAO_LOCAL_REST_API_KEY||env.KAKAO_REST_API_KEY;
const enabled=env=>env.KAKAO_LOCAL_LIVE_ENABLED==='1'&&!!keyFor(env)&&!!env.SEOUL_FACILITIES_DB;
const clean=(s,n=160)=>String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
const normalized=s=>clean(s).normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const distance=(x,y,lng,lat)=>Math.hypot((x-lng)*88300,(y-lat)*111320);
// Exact names retain the original distance bound. Conservative category-aware
// variants require a much closer point and uniqueness, never arbitrary fuzzy text.
const clinicSpecialty=/(?:피부과|내과|외과|정형외과|이비인후과|안과|소아청소년과|소아과|산부인과|가정의학과|신경과|비뇨의학과|비뇨기과)$/;
function variantMatch(document,query){
 const a=normalized(query.name),b=normalized(document.place_name);
 const category=String(document.category_name||'');
 if(!a||!b)return false;
 if(category.includes('병원')&&(/의원|병원|의료시설|피부과/.test(query.type||''))){
  const clinicStem=n=>n.replace(/의원$/,'').replace(clinicSpecialty,'');
  return clinicStem(a).length>=2&&clinicStem(a)===clinicStem(b)&&
    (clinicSpecialty.test(a.replace(/의원$/,''))||clinicSpecialty.test(b.replace(/의원$/,'')))&&
    !(/병원$/.test(a)||/병원$/.test(b));
 }
 if(/우체국|우편취급국/.test(query.type||'')&&/우체국|우편취급국/.test(category)&&a.endsWith('우편취급국')&&b.endsWith('우편취급국')){
  const postStem=n=>n.replace(/^서울/,'');
  const x=postStem(a),y=postStem(b);
  if(x===y)return true;
  // Never collapse two explicitly different numbered branches.
  return x.replace(/\d+동우편취급국$/,'우편취급국')===y.replace(/\d+동우편취급국$/,'우편취급국')&&
    (!/\d+동우편취급국$/.test(x)||!/\d+동우편취급국$/.test(y));
 }
 return false;
}
export function matchKakaoFacility(documents,query){
 const nearby=(Array.isArray(documents)?documents:[]).filter(d=>d&&d.x!==''&&d.y!==''&&d.x!=null&&d.y!=null&&Number.isFinite(Number(d.x))&&Number.isFinite(Number(d.y))&&distance(Number(d.x),Number(d.y),query.lng,query.lat)<=80);
 const exact=nearby.filter(d=>normalized(d.place_name)===normalized(query.name));
 const candidates=exact.length?exact:nearby.filter(d=>distance(Number(d.x),Number(d.y),query.lng,query.lat)<=35&&variantMatch(d,query));
 if(candidates.length!==1)return null;
 const d=candidates[0];let url;
 try{url=new URL(d.place_url);if(!['http:','https:'].includes(url.protocol)||url.hostname!=='place.map.kakao.com'||!/^\/\d+\/?$/.test(url.pathname))return null;if(url.username||url.password||url.port)return null;url=new URL('https://place.map.kakao.com/'+url.pathname.split('/')[1]);}catch{return null;}
 const phone=clean(d.phone,35),address=clean(d.road_address_name||d.address_name,220);
 return {address,phone:/^\+?[0-9()\-\s]{7,24}$/.test(phone)?phone:'',url:url.href};
}
// Supplementary local burst guard; the shared D1 counter is authoritative.
// Count attempted requests, including upstream failures, before external I/O.
export const DAILY_LIMIT=1000;
const quotaStoreReady=new WeakMap();
async function hasQuotaStore(db){
 if(!db||typeof db!=='object')return false;
 const until=quotaStoreReady.get(db)||0;if(Date.now()<until)return true;
 try{await db.prepare('SELECT day FROM kakao_local_daily_quota LIMIT 1').first();quotaStoreReady.set(db,Date.now()+60000);return true;}catch{return false;}
}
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
 const configured=enabled(env),result={enabled:configured&&await hasQuotaStore(env.SEOUL_FACILITIES_DB)};
 if(!request||!env.SEOUL_FACILITIES_DB)return reply(result);
 const params=new URL(request.url).searchParams;
 const q={name:clean(params.get('name'),90),lng:Number(params.get('lng')),lat:Number(params.get('lat'))};
 if(validQuery(q))try{const link=await readKakaoLink(env.SEOUL_FACILITIES_DB,q);if(link)result.link=link;}catch{}
 return reply(result);
}
// At most one additional category/name query, still subject to the same unique nearby match and shared quota.
export function alternateKakaoQuery(name,type){
 const n=normalized(name);
 if(/우체국|우편취급국/.test(type)&&n.endsWith('우편취급국'))return '우편취급국';
 if(/의원|병원|의료시설|피부과/.test(type)&&clinicSpecialty.test(n.replace(/의원$/,''))){
  const stem=n.replace(/의원$/,'').replace(clinicSpecialty,'');
  if(stem.length>=2)return stem+'의원';
 }
 return '';
}
export async function onRequestPost({request,env,fetcher=fetch}){
 if(!enabled(env))return reply({status:'disabled'},503);
 if(request.headers.get('origin')!==new URL(request.url).origin||!request.headers.get('content-type')?.startsWith('application/json'))return reply({status:'invalid_request'},403);
 if(Number(request.headers.get('content-length')||0)>1024)return reply({status:'invalid_request'},400);
 let input;try{const body=await request.text();if(body.length>1024)throw Error();input=JSON.parse(body);}catch{return reply({status:'invalid_request'},400);}
 const name=clean(input?.name,90),lng=input?.lng,lat=input?.lat,type=clean(input?.type,30);
 if(!validQuery({name,lng,lat}))return reply({status:'invalid_request'},400);
 if(!budget(Date.now()))return reply({status:'rate_limited'},429);
 try{if(!await reserveKakaoQuota(env.SEOUL_FACILITIES_DB))return reply({status:'rate_limited'},429);}catch{return reply({status:'unavailable'},503);}
 try{
  const lookup=async query=>{
   const url=new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
   url.search=new URLSearchParams({query,x:String(lng),y:String(lat),radius:'100',size:'15',sort:'distance'});
   const upstream=await fetcher(url,{headers:{Authorization:'KakaoAK '+keyFor(env),Accept:'application/json'},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(7000)});
   if(!upstream.ok)throw Error('provider unavailable');
   return (await upstream.json()).documents||[];
  };
  const documents=await lookup(name),query={name,lng,lat,type};
  let place=matchKakaoFacility(documents,query);
  const alternate=alternateKakaoQuery(name,type);
  if(!place&&alternate&&normalized(alternate)!==normalized(name)&&budget(Date.now())&&await reserveKakaoQuota(env.SEOUL_FACILITIES_DB)){
   const combined=new Map();
   for(const d of [...documents,...await lookup(alternate)])if(d?.place_url)combined.set(d.place_url,d);
   place=matchKakaoFacility([...combined.values()],query);
  }
  if(place)try{await storeKakaoLink(env.SEOUL_FACILITIES_DB,{name,lng,lat},place.url);}catch{/* Link storage is optional; never persist live facts. */}
  return place?reply({status:'ok',place}):reply({status:'not_found'});
 }catch{return reply({status:'unavailable'},502);}
}
