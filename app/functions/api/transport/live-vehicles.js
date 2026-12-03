import {mergeBusRouteMetadata,publicBusRouteName} from '../../../src/bus-route-identity.mjs';
import {sharedDatabaseScope,readSharedProfiles,readRecentTransit,reserveLiveCall,blockLiveCalls,dailyLiveLimit,liveBudgetExhausted,readBusPlanRoutes} from '../../../server/shared-transit-learning.mjs';
import {toSeoulPoint} from '../../../server/topis-road-incidents.mjs';
/** Seoul live vehicles — Cloudflare Pages GET /api/transport/live-vehicles.
 * No public credentials, no simulated data and no dependency on existing arrival handlers.
 * Seoul metro: realtimePosition; Seoul bus: getBusPosByRtid.
 */
import {metroVehicleId} from '../../../src/transit-live-context.mjs';
import {normalizeBusServiceKey} from '../../../src/bus-service-key.js';
import {fetchBusRouteStops} from '../../../server/bus-route-path.mjs';
import {metroQuotaUntil,markMetroQuota,metroQuotaResponse} from '../../../server/metro-quota.mjs';
const METRO_LINES=['1호선','2호선','4호선','7호선','9호선'];
const METRO_LINE_IDS={'1001':'1호선','1002':'2호선','1004':'4호선','1007':'7호선','1009':'9호선'};
const DEFAULT_STATIONS=['20011','20151','20160','20125'];
let discoveredRoutesCache={until:0,keyTag:'',routes:[]}; // Official Seoul stop ARS IDs within Dongjak
const asCsv=v=>String(v??'').split(',').map(x=>x.trim()).filter(Boolean);
const pick=(env,...keys)=>keys.map(k=>env?.[k]).find(x=>typeof x==='string'&&x.trim())?.trim()||'';
const todayKST=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export function normalizeKST(value,now=new Date()){
  if(!value)return ''; // Don't attach a fabricated timestamp to old/unknown source records.
  const s=String(value).trim();
  if(/^\d{14}$/.test(s))return `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}T${s.slice(8,10)}:${s.slice(10,12)}:${s.slice(12,14)}+09:00`;
  if(/^\d{4}-\d{2}-\d{2}\s+\d\d:\d\d:\d\d(?:\.\d+)?$/.test(s))return `${s.replace(' ','T')}+09:00`;
  if(/^\d\d:\d\d:\d\d$/.test(s))return `${todayKST(now)}T${s}+09:00`;
  const epoch=Date.parse(s);return Number.isFinite(epoch)?new Date(epoch).toISOString():'';
}
const xy=(lng,lat)=>Number.isFinite(lng)&&Number.isFinite(lat)&&lng>125&&lng<129&&lat>36&&lat<39;
// Decode only known provider row containers and validate their actual field names.
export function metroRows(body,kind='position'){
  const list=kind==='position'?'realtimePositionList':'realtimeArrivalList';
  const service=kind==='position'?'realtimePosition':'realtimeStationArrival';
  const train=kind==='position'?'trainNo':'btrainNo';
  const asRows=x=>Array.isArray(x)?x:x&&typeof x==='object'?[x]:null;
  for(const box of [body,body?.[service],body?.response?.body,body?.body,body?.data,body?.data?.[service]]){
    if(!box||typeof box!=='object')continue;
    const candidate=Array.isArray(box)?box:box[list]??box.row??box.rows??box.itemList??box.items;
    const rows=asRows(candidate?.row??candidate?.item??candidate);
    if(rows&&(rows.length===0||rows.some(r=>r?.[train]!=null&&r?.statnNm!=null)))return rows;
  }
  return null;
}
function metroSourceTime(row,now){
  const day=String(row.lastRecptnDt??'').trim().replace(/[-./]/g,'');
  const time=String(row.recptnDt??'').trim();
  if(/^\d{8}$/.test(day)&&/^\d{2}:?\d{2}:?\d{2}$/.test(time))return normalizeKST(day+time.replace(/:/g,''),now);
  return normalizeKST(time||(/^\d{14}$/.test(day)?day:''),now);
}
export function parseMetroResponse(json,line,now=new Date()){
  const rows=metroRows(json)??[];
  return rows.filter(r=>r.trainNo&&r.statnNm).map(r=>({
    id:metroVehicleId(String(r.subwayNm||line),r.trainNo,r.updnLine)||`metro:${r.subwayNm||line}:${r.trainNo}:unknown`,
    trainNo:String(r.trainNo),line:String(r.subwayNm||line),station:String(r.statnNm),
    destination:String(r.statnTnm??''),direction:String(r.updnLine??''),status:String(r.trainSttus??''),
    observedAt:metroSourceTime(r,now),positionSource:'position'
  })).filter(x=>x.observedAt);
}
function xmlTag(block,tag){return block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`,'i'))?.[1]?.trim()||'';}
export function parseBusResponse(xml,routeId,now=new Date(),routeName=''){
  const root=xml?.ServiceResult??xml;
  const box=root?.msgBody??root?.MsgBody??root?.response?.body??root?.body??root;
  const raw=box?.itemList??box?.item??box?.items??[];
  const rows=raw?.itemList??raw?.item??raw;
  const blocks=typeof xml==='string'?(xml.match(/<itemList(?:\s[^>]*)?>[\s\S]*?<\/itemList>/gi)||[]):
    (Array.isArray(rows)?rows:rows?[rows]:[]);
  return blocks.map(block=>{
    const field=key=>typeof block==='string'?xmlTag(block,key):String(block?.[key]??'');
    const directLng=Number(field('gpsX')||field('gpsx')||field('longitude')||field('x'));
    const directLat=Number(field('gpsY')||field('gpsy')||field('latitude')||field('y'));
    const projectedX=Number(field('posX')||field('posx')||field('tmX')||field('tmx'));
    const projectedY=Number(field('posY')||field('posy')||field('tmY')||field('tmy'));
    const direct=xy(directLng,directLat)?[directLng,directLat]:null;
    const converted=direct||toSeoulPoint(projectedX,projectedY);
    const lng=converted?.[0]??NaN,lat=converted?.[1]??NaN;
    const id=field('vehId')||field('plainNo');
    return {id:id?`bus:${id}`:'',routeId:String(field('routeId')||field('busRouteId')||routeId),routeName:field('rtNm')||field('busRouteNm')||routeName||String(routeId),
      ...(field('routeType')||field('busRouteType')?{routeType:field('routeType')||field('busRouteType')}:{}),vehicleNumber:field('plainNo'),longitude:lng,latitude:lat,observedAt:normalizeKST(field('dataTm')||field('gpsTime')||field('tm'),now),receivedAt:now.toISOString(),
      ...(field('nextStId')?{nextStopId:field('nextStId')}:{}),
      ...(/^\d+$/.test(field('nextStTm'))&&Number(field('nextStTm'))<=1800?{nextStopEtaSeconds:Number(field('nextStTm'))}:{}),
      ...(['0','1'].includes(field('stopFlag'))?{atStop:field('stopFlag')==='1'}:{}),
      ...(/^\d+(?:\.\d+)?$/.test(field('sectDist'))?{sectionDistanceRaw:Number(field('sectDist'))}:{}),
      ...(/^\d+(?:\.\d+)?$/.test(field('fullSectDist'))&&Number(field('fullSectDist'))>0?{fullSectionDistanceRaw:Number(field('fullSectDist'))}:{}),
      ...(/^\d+$/.test(field('sectOrd'))&&Number(field('sectOrd'))>0?{sectionOrder:Number(field('sectOrd'))}:{}),
      ...(['0','1'].includes(field('busType'))?{busType:field('busType')}:{}),
      ...(['3','4','5','6'].includes(field('congetion'))?{congestion:field('congetion')}:{})};
  }).filter(b=>b.id&&b.routeId===String(routeId)&&xy(b.longitude,b.latitude));
}
async function load(url,format='json',fetcher=globalThis.fetch){
  const response=await fetcher(url,{signal:AbortSignal.timeout(7000),headers:{Accept:format==='json'?'application/json':format==='raw'?'application/json, application/xml, text/xml':'application/xml','User-Agent':'DongjakSafetyMap-Beta/1.0'}});
  if(!response.ok)throw new Error('PROVIDER_HTTP_'+response.status);
  const text=await response.text();
  if(text.length>1500000)throw new Error('PROVIDER_RESPONSE_TOO_LARGE');
  if(format==='text'||format==='raw')return text;
  try{return JSON.parse(text);}catch{throw new Error('PROVIDER_INVALID_JSON');}
}
function validProviderJson(json){
  const result=json?.errorMessage||json?.RESULT||json?.result;
  const code=String(result?.CODE||result?.code||'').trim();
  if(code&&!['INFO-000','INFO-200'].includes(code))throw new Error('PROVIDER_'+code.replace(/[^A-Z0-9-]/g,''));
}
export function decodeMetroPayload(raw,kind='position'){
  const source=String(raw??'').replace(/^\uFEFF/,'').trim();
  const list=kind==='position'?'realtimePositionList':'realtimeArrivalList';
  let body,format='json';
  if(source.startsWith('<')){
    format='xml';
    const code=xmlTag(source,'CODE')||xmlTag(source,'code');
    const fields=kind==='position'?['subwayId','subwayNm','statnId','statnNm','trainNo','lastRecptnDt','recptnDt','updnLine','statnTid','statnTnm','trainSttus']:['subwayId','statnNm','btrainNo','updnLine','arvlCd','recptnDt','bstatnNm'];
    // Prefer leaf records; an outer list wrapper may contain multiple row nodes.
    let blocks=[...source.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)];
    if(!blocks.length)blocks=[...source.matchAll(/<itemList\b[^>]*>([\s\S]*?)<\/itemList>/gi)];
    if(!blocks.length)blocks=[...source.matchAll(new RegExp('<'+list+'\\b[^>]*>([\\s\\S]*?)<\\/'+list+'>','gi'))];
    const rows=blocks.map(m=>Object.fromEntries(fields.map(k=>[k,xmlTag(m[1],k)]))).filter(r=>r.statnNm&&(r.trainNo||r.btrainNo));
    body={RESULT:{CODE:code},...(rows.length||code==='INFO-200'?{[list]:rows}:{})};
  }else{
    try{body=JSON.parse(source);}catch{const e=new Error('PROVIDER_INVALID_JSON');e.details={format:'unknown'};throw e;}
  }
  const wrapper=body?.[kind==='position'?'realtimePosition':'realtimeStationArrival'];
  const header=body?.errorMessage??body?.RESULT??wrapper?.RESULT??body?.response?.header;
  const rawCode=String(header?.code??header?.CODE??header?.resultCode??body?.code??body?.CODE??'').trim();
  const code=/^(?:INFO|ERROR)-\d{3}$/.test(rawCode)?rawCode:'';
  // Only report allowlisted field names, never raw upstream data or arbitrary keys.
  const known=['realtimePositionList','realtimeArrivalList','realtimePosition','realtimeStationArrival','errorMessage','RESULT','result','response','body','data','row','rows','items','itemList','list_total_count','code','status','message','error'];
  const shape=known.filter(key=>Object.hasOwn(body??{},key));
  const rows=metroRows(body,kind);
  const details={format,shape,code:code||null,rawRows:rows?.length??null};
  if(code&&!['INFO-000','INFO-200'].includes(code)){const e=new Error('PROVIDER_'+code);e.details=details;throw e;}
  if(!rows&&code!=='INFO-200'){const e=new Error('METRO_FEED_UNAVAILABLE');e.details=details;throw e;}
  return {body:{[list]:rows??[]},details};
}
async function loadMetroPayload(url,kind,fetcher){
  try{return decodeMetroPayload(await load(url,'raw',fetcher),kind);}catch(e){
    // Explicit provider rejection or lack of service is not an invitation to retry.
    if(!['METRO_FEED_UNAVAILABLE','PROVIDER_INVALID_JSON'].includes(e.message))throw e;
    const first=e.details;
    try{return decodeMetroPayload(await load(url.replace('/json/','/xml/'),'text',fetcher),kind);}catch(second){second.details={json:first??null,xml:second.details??null};throw second;}
  }
}
async function metroLine(key,line,fetcher){
  const url='http://swopenapi.seoul.go.kr/api/subway/'+encodeURIComponent(key)+'/json/realtimePosition/0/250/'+encodeURIComponent(line);
  const {body,details}=await loadMetroPayload(url,'position',fetcher);
  const list=parseMetroResponse(body,line);
  return {list,details};
}
// Real arrival observations are a fallback only when the positions service is unavailable.
// 0/1/2 identify an actual observed station event. Never infer a train from ETA-only rows.
export function parseMetroArrivalPositions(json,lines=METRO_LINES,now=new Date()){
 const rows=metroRows(json,'arrival')??[],byTrain=new Map();
 for(const r of rows){
   const line=METRO_LINE_IDS[String(r.subwayId)],status=String(r.arvlCd??''),station=String(r.statnNm??'').trim(),trainNo=String(r.btrainNo??'').trim();
   if(!lines.includes(line)||!['0','1','2'].includes(status)||!station||!trainNo)continue;
   const observedAt=normalizeKST(r.recptnDt,now),age=now.getTime()-Date.parse(observedAt);
   if(!Number.isFinite(age)||age< -10000||age>180000)continue;
   const direction=/상행|내선/.test(r.updnLine||'')?'0':/하행|외선/.test(r.updnLine||'')?'1':'';
   const candidate={id:metroVehicleId(line,trainNo,direction)||'metro:'+line+':'+trainNo+':unknown',line,station,trainNo,destination:String(r.bstatnNm??''),direction,status,observedAt,positionSource:'arrival'};
   const previous=byTrain.get(candidate.id);
   if(!previous||Date.parse(observedAt)>Date.parse(previous.observedAt))byTrain.set(candidate.id,candidate);
 }
 return [...byTrain.values()];
}
async function arrivalPositionFallback(key,lines,fetcher){
 const url='http://swopenapi.seoul.go.kr/api/subway/'+encodeURIComponent(key)+'/json/realtimeStationArrival/ALL';
 const {body,details}=await loadMetroPayload(url,'arrival',fetcher);return {list:parseMetroArrivalPositions(body,lines),details};
}
function safeMetroError(err){
 const m=String(err?.message??'');
 return /^(?:PROVIDER_(?:HTTP_[0-9]{3}|INFO-[0-9]{3}|ERROR-[0-9]{3}|INVALID_JSON|RESPONSE_TOO_LARGE)|METRO_FEED_UNAVAILABLE)$/.test(m)?m:'FEED_UNAVAILABLE';
}
async function busRouteAtStop(key,arsId,fetcher){
  const url=`http://ws.bus.go.kr/api/rest/stationinfo/getRouteByStation?ServiceKey=${encodeURIComponent(key)}&arsId=${arsId}&resultType=json`;
  const json=await load(url,'json',fetcher);validProviderJson(json);
  if(json?.msgHeader?.headerCd!=null&&Number(json.msgHeader.headerCd)!==0)throw new Error('BUS_ROUTES_UNAVAILABLE');
  const raw=json?.msgBody?.itemList||json?.msgBody?.item||[];
  const items=Array.isArray(raw)?raw:[raw];
  return items.filter(x=>/^\d{6,12}$/.test(String(x.busRouteId||''))).map(x=>({id:String(x.busRouteId),name:String(x.busRouteNm||x.rtNm||x.busRouteId)}));
}
/** Prefer lines crossing multiple representative Dongjak stops, but don't invent route IDs. */
export function selectBusRoutes(groups=[],limit=8){
  const routes=new Map();
  for(const group of groups){
    const unique=new Set();
    for(const r of group){if(!/^\d{6,12}$/.test(String(r.id))||unique.has(r.id))continue;unique.add(r.id);
      const old=routes.get(r.id)||{...r,seen:0};old.seen++;routes.set(r.id,old);
    }
  }
  return [...routes.values()].sort((a,b)=>b.seen-a.seen||a.id.localeCompare(b.id)).slice(0,limit);
}
// Decode the response actually returned, not the requested resultType. Never
// treat a gateway error document or malformed coordinates as an empty route.
export function decodeBusPosition(raw,route,now=new Date()){
  const text=String(raw??'').replace(/^\uFEFF/,'').trim();
  let data,format,header='',gateway='',known=false,rowCount=0;
  if(text.startsWith('{')){
    format='json';try{data=JSON.parse(text);}catch{return {code:'BUS_POSITION_FORMAT',format};}
    const root=data?.ServiceResult??data,box=root?.msgBody??root?.MsgBody??root?.response?.body??root?.body;
    const h=root?.msgHeader??root?.MsgHeader,g=data?.OpenAPI_ServiceResponse?.cmmMsgHeader??data?.cmmMsgHeader??data?.response?.header;
    header=String(h?.headerCd??'');gateway=String(g?.returnReasonCode??g?.returnCode??g?.resultCode??g?.errCode??'');
    const rawRows=box?.itemList??box?.item??box?.items;
    const rows=rawRows?.itemList??rawRows?.item??rawRows;
    rowCount=Array.isArray(rows)?rows.length:rows?1:0;
    known=!!box||!!h;
  }else if(text.startsWith('<')){
    format='xml';data=text;header=xmlTag(text,'headerCd');gateway=xmlTag(text,'returnReasonCode')||xmlTag(text,'returnCode')||xmlTag(text,'resultCode');
    rowCount=(text.match(/<itemList(?:\s[^>]*)?>[\s\S]*?<\/itemList>/gi)||[]).length;known=/<(?:msgBody|msgHeader)\b/i.test(text)||rowCount>0;
  }else return {code:'BUS_POSITION_FORMAT',format:'unknown'};
  const safe=v=>/^\d{1,3}$/.test(v)?v:null;
  const details={format,headerCode:safe(header),gatewayCode:safe(gateway),rawRows:rowCount};
  if(gateway&&!['0','00'].includes(gateway)){
    if(gateway==='03')return {list:[],details};
    return {code:['20','21','30','31','32','33'].includes(gateway)?'BUS_POSITION_AUTH':gateway==='22'?'BUS_POSITION_RATE_LIMIT':'BUS_POSITION_UPSTREAM',details};
  }
  if(header&&!['0','00'].includes(header)){
    if(['3','4','7','8'].includes(header))return {list:[],details};
    return {code:header==='1'?'BUS_POSITION_AUTH':['2','5'].includes(header)?'BUS_POSITION_FORMAT':'BUS_POSITION_UPSTREAM',details};
  }
  if(!known)return {code:'BUS_POSITION_FORMAT',details};
  const list=parseBusResponse(data,route.id,now,route.name);
  if(rowCount&&!list.length)return {code:'BUS_POSITION_FORMAT',details};
  return {list,details};
}
async function requestBusPosition(key,route,operation,params={},fetcher=globalThis.fetch){
  const url='http://ws.bus.go.kr/api/rest/buspos/'+operation+'?'+new URLSearchParams({ServiceKey:key,busRouteId:route.id,resultType:'json',...params});
  try{
    const response=await fetcher(url,{signal:AbortSignal.timeout(7000),headers:{Accept:'application/json, application/xml, text/xml'}});
    const raw=await response.text();
    const decoded=raw.length<=1500000?decodeBusPosition(raw,route):{code:'BUS_POSITION_FORMAT'};
    const details={...(decoded.details??{}),http:response.status,operation};
    if([401,403].includes(response.status))return {code:'BUS_POSITION_AUTH',details};
    if(response.status===429)return {code:'BUS_POSITION_RATE_LIMIT',details};
    if(!response.ok)return {code:['BUS_POSITION_AUTH','BUS_POSITION_RATE_LIMIT'].includes(decoded.code)?decoded.code:'BUS_POSITION_UPSTREAM',details};
    return {...decoded,details};
  }catch{return {code:'BUS_POSITION_UPSTREAM',details:{operation,http:null}};}
}
async function busRoute(key,route,routeKey,allowFallback,fetcher){
  const first=await requestBusPosition(key,route,'getBusPosByRtid',{},fetcher);
  if(!first.code||!allowFallback||['BUS_POSITION_AUTH','BUS_POSITION_RATE_LIMIT'].includes(first.code))return first;
  // Route stops are real official sequences, not a fabricated range.
  const stops=await fetchBusRouteStops(routeKey||key,route.id,{fetcher});
  if(!stops.length)return first;
  const second=await requestBusPosition(key,route,'getBusPosByRouteSt',{startOrd:String(stops[0].seq),endOrd:String(stops[stops.length-1].seq)},fetcher);
  return {...second,details:{...second.details,primary:first.details,primaryCode:first.code}};
}
// The aggregate map and selected route/line endpoints share provider snapshots.
// Cache only successful, scoped observations. Errors never replace good data.
const pendingScopes=new Map();
export async function sharedLiveScope(store,request,mode,scope,ttl,load,isGood=()=>true){
 const loadStamped=async()=>({...await load(),snapshotAt:new Date().toISOString()});
 if(!store)return loadStamped();
 const url=new URL('/__dongjak_live_scope_v1/'+mode+'/'+encodeURIComponent(scope),request.url);
 const key=new Request(url.toString());
 const tag=url.toString();
 try{const hit=await store.match(key);if(hit)return await hit.json();}catch{}
 if(pendingScopes.has(tag))return pendingScopes.get(tag);
 const task=(async()=>{const value=await loadStamped();if(isGood(value))try{await store.put(key,new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json','Cache-Control':'public, max-age='+ttl}}));}catch{}return value;})();
 pendingScopes.set(tag,task);
 try{return await task;}finally{if(pendingScopes.get(tag)===task)pendingScopes.delete(tag);}
}
export async function onRequestGet({request,env={}}){
  const headers={'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'public, max-age=0, s-maxage=20'};
  const result=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,...(status>=400?{'Cache-Control':'no-store'}:{})}});
  const arrivalKey=pick(env,'SEOUL_SUBWAY_API_KEY','SEOUL_METRO_API_KEY');
  const metroKey=pick(env,'SEOUL_SUBWAY_POSITION_API_KEY')||arrivalKey;
  const routeKey=normalizeBusServiceKey(pick(env,'SEOUL_BUS_SERVICE_KEY','SEOUL_BUS_API_KEY','BUS_API_KEY'));
  const busKey=normalizeBusServiceKey(pick(env,'SEOUL_BUS_POSITION_API_KEY','SEOUL_BUS_POSITION_SERVICE_KEY'))||routeKey;
  if(!metroKey&&!busKey)return result({ok:false,code:'MISSING_KEYS',error:'교통 위치 API 키가 설정되지 않았습니다.',metro:[],bus:[]},503);
  const store=typeof caches!=='undefined'?caches.default:null;
  // Production uses an existing D1 binding; tables are isolated from facility data.
  const sharedDb=env.TRANSIT_SHARED_DB||env.SEOUL_FACILITIES_DB;
  // The app ceiling supports an operational traffic grant; Seoul's upstream daily/per-second limits remain authoritative and trigger a shared stop.
  const limits={bus:dailyLiveLimit(env.LIVE_TRANSIT_BUS_DAILY_LIMIT,30000),metro:dailyLiveLimit(env.LIVE_TRANSIT_METRO_DAILY_LIMIT,800)};
  const guarded=mode=>async (...args)=>{
    if(sharedDb&&!await reserveLiveCall(sharedDb,mode,limits[mode]))throw Error('LIVE_DAILY_BUDGET');
    const response=await fetch(...args);
    if(sharedDb&&response.status===429)await blockLiveCalls(sharedDb,mode,limits[mode]);
    return response;
  };
  const busFetch=guarded('bus'),metroFetch=guarded('metro');
  const scopeLoad=(mode,scope,ttl,loader,good)=>{
    // Only the explicitly selected route/line gets a shorter shared refresh lease.
    // Daily quota reservation and single-flight locking remain unchanged.
    const priority=mode==='bus'&&selectedRoute===scope||mode==='metro'&&selectedLine===scope;
    const effective=priority?(mode==='bus'?12:15):mode==='bus'?Math.max(ttl,35):mode==='metro'?Math.max(ttl,60):ttl;
    return sharedDb?sharedDatabaseScope(sharedDb,mode,scope,effective,loader,good):sharedLiveScope(store,request,mode,scope,priority?effective:ttl,loader,good);
  };
  const query=new URL(request.url).searchParams;
  const modes=String(query.get('modes')||'metro,bus').split(',').filter(x=>['metro','bus'].includes(x));
  if(!modes.length)return result({ok:false,code:'INVALID_MODES',error:'지원하지 않는 교통수단 요청입니다.',metro:[],bus:[]},400);
  const wantMetro=modes.includes('metro'),wantBus=modes.includes('bus');
  const selectedRoute=query.get('routeId');
  const selectedLine=query.get('line');
  const contextRaw=query.get('routeIds');
  const contextRoutes=contextRaw?contextRaw.split(','):[];
  if(contextRaw!==null&&(!wantBus||selectedRoute!==null||contextRoutes.length>8||contextRoutes.some(id=>!/^\d{5,15}$/.test(id))))return result({ok:false,code:'INVALID_ROUTE_CONTEXT',metro:[],bus:[]},400);
  if(selectedLine!==null&&(!wantMetro||wantBus||!METRO_LINES.includes(selectedLine)))return result({ok:false,code:'INVALID_METRO_LINE',metro:[],bus:[]},400);
  if(selectedRoute!==null&&(!/^\d{5,15}$/.test(selectedRoute)||!wantBus||wantMetro))return result({ok:false,code:'INVALID_ROUTE_ID',metro:[],bus:[]},400);
  // Selected-route polling runs every 15s; keep the shared cache shorter.
  if(selectedRoute||selectedLine)headers['Cache-Control']='public, max-age=0, s-maxage=5';
  // No aggregate cache: per-line/per-route caches are the common source of truth.
  const requestedLines=env?.LIVE_TRANSIT_METRO_LINES?asCsv(env.LIVE_TRANSIT_METRO_LINES):METRO_LINES;
  const lines=METRO_LINES.filter(line=>requestedLines.includes(line)&&(!selectedLine||line===selectedLine));
  const manual=asCsv(env?.LIVE_TRANSIT_BUS_ROUTE_IDS).filter(id=>/^\d{6,12}$/.test(id)).slice(0,8);
  const stopIds=asCsv(env?.LIVE_TRANSIT_BUS_STATION_IDS||DEFAULT_STATIONS.join(',')).filter(id=>/^\d{5}$/.test(id)).slice(0,4);
  if(query.get('snapshot')==='1'){
    try{
      const [busScopes,metroScopes]=sharedDb?await Promise.all([wantBus?readRecentTransit(sharedDb,'bus',selectedRoute?[selectedRoute]:contextRoutes.length?contextRoutes:manual):[],wantMetro?readRecentTransit(sharedDb,'metro',lines):[]]):[[],[]];
      const observations={bus:Object.fromEntries(busScopes.map(x=>[x.scope,x.stamp])),metro:Object.fromEntries(metroScopes.map(x=>[x.scope,x.stamp]))};
      const now=Date.now(),tomorrow=(Math.floor((now+9*3600000)/86400000)+1)*86400000-9*3600000,retryAfterSeconds=Math.max(1,Math.ceil((tomorrow-now)/1000));
      const busLimited=Boolean(sharedDb&&wantBus&&await liveBudgetExhausted(sharedDb,'bus',limits.bus)),metroLimited=Boolean(wantMetro&&(sharedDb&&await liveBudgetExhausted(sharedDb,'metro',limits.metro)||await metroQuotaUntil(request,metroKey)));
      const routePlans=sharedDb&&wantBus&&(busLimited||query.get('startupPlan')==='1')?await readBusPlanRoutes(sharedDb,selectedRoute?[selectedRoute]:contextRoutes.length?contextRoutes:manual):[];
      const profiles=sharedDb?await readSharedProfiles(sharedDb,[...busScopes.map(x=>'bus:'+x.scope),...routePlans.map(x=>'bus:'+x.routeId),...(wantMetro?lines.map(x=>'metro:'+x):[])]):[];
      return new Response(JSON.stringify({ok:true,cacheOnly:true,bus:busScopes.flatMap(x=>x.rows),metro:metroScopes.flatMap(x=>x.rows),observations,routePlans,...(busLimited?{busQuota:{retryAfterSeconds}}:{}),...(metroLimited?{metroQuota:{code:'ERROR-337',retryAfterSeconds}}:{}),learning:{mode:sharedDb?'server':'local-fallback',profiles}}),{headers:{...headers,'Cache-Control':'no-store'}});
    }catch{return new Response(JSON.stringify({ok:false,cacheOnly:true,bus:[],metro:[]}),{status:503,headers:{...headers,'Cache-Control':'no-store'}});}
  }
  const warningCodes=[],metro=[],bus=[],metroDiagnostics={},busDiagnostics={},observations={bus:{},metro:{}};
  let quotaUntil=wantMetro?await metroQuotaUntil(request,metroKey):0;
  if(quotaUntil&&!wantBus)return metroQuotaResponse(quotaUntil,{metro:[],bus:[],warnings:['METRO_DAILY_QUOTA'],availability:{metro:!!metroKey,bus:!!busKey,busRoutes:0},metroDiagnostics:{quota:{state:'error',code:'PROVIDER_ERROR-337'}}});
  // A single probe before the remaining lines avoids five simultaneous rejects on an exhausted key.
  const loadLine=async line=>{
    if(quotaUntil){metroDiagnostics[line]={state:'error',code:'PROVIDER_ERROR-337'};return {mode:'metro',list:[]};}
    try{const {list,details,snapshotAt}=await scopeLoad('metro',line,20,()=>metroLine(metroKey,line,metroFetch));observations.metro[line]=snapshotAt;metroDiagnostics[line]={state:'ok',rows:list.length,...details};return {mode:'metro',list};}
    catch(e){const code=safeMetroError(e);metroDiagnostics[line]={state:'error',code,response:e.details??null};if(code==='PROVIDER_ERROR-337'){quotaUntil=await markMetroQuota(request,metroKey);if(sharedDb)await blockLiveCalls(sharedDb,'metro',limits.metro);}return {mode:'metro',list:[],failed:true};}
  };
  const metroTasks=wantMetro&&metroKey&&lines.length?[ (async()=>{const first=await loadLine(lines[0]);const rest=quotaUntil?[]:await Promise.all(lines.slice(1).map(loadLine));if(quotaUntil)for(const line of lines)if(!metroDiagnostics[line])metroDiagnostics[line]={state:'error',code:'PROVIDER_ERROR-337'};return {mode:'metro',list:[first,...rest].flatMap(x=>x.list),failed:[first,...rest].every(x=>x.failed||!x.list.length)&&Object.values(metroDiagnostics).every(x=>x.state==='error')};})() ]:[];
  let busRoutes=(selectedRoute?[selectedRoute]:contextRoutes.length?[...new Set(contextRoutes)]:manual).map(id=>discoveredRoutesCache.routes.find(r=>r.id===id)||{id,name:id});
  if(wantBus&&busKey&&!busRoutes.length){
    const tag=stopIds.join(',');
    if(discoveredRoutesCache.keyTag===tag&&discoveredRoutesCache.until>Date.now())busRoutes=discoveredRoutesCache.routes;
    else {
      // Persist successful discovery across cold edge workers: no repeated stop lookup before each initial vehicle request.
      const discovery=await scopeLoad('bus-discovery',tag,900,async()=>{
        const groups=await Promise.allSettled(stopIds.map(id=>busRouteAtStop(routeKey||busKey,id,busFetch)));
        return {routes:selectBusRoutes(groups.filter(x=>x.status==='fulfilled').map(x=>x.value),8),partial:groups.some(x=>x.status==='rejected')};
      },value=>value.routes.length>0&&!value.partial);
      busRoutes=discovery.routes;
      if(discovery.partial)warningCodes.push('BUS_ROUTE_DISCOVERY_UNAVAILABLE');
      if(busRoutes.length&&!discovery.partial)discoveredRoutesCache={until:Date.now()+15*60_000,keyTag:tag,routes:busRoutes};
    }
  }
  const tasks=[...metroTasks,...(wantBus&&busKey?busRoutes.map(async route=>{
    const value=await scopeLoad('bus',route.id,10,()=>busRoute(busKey,route,routeKey,Boolean(selectedRoute||contextRoutes.length),busFetch),v=>!v.code);
    if(!value.code)observations.bus[route.id]=value.snapshotAt;
    busDiagnostics[route.id]={state:value.code?'error':value.list.length?'ok':'empty',...(value.code?{code:value.code}:{}),rows:value.list?.length??0,...value.details};
    if(value.code){warningCodes.push(value.code);if(sharedDb&&value.code==='BUS_POSITION_RATE_LIMIT')await blockLiveCalls(sharedDb,'bus',limits.bus);}
    return {mode:'bus',list:mergeBusRouteMetadata(value.list??[],[{routeId:route.id,routeName:publicBusRouteName(route.name,route.id),routeType:route.routeType}]),failed:!!value.code};
  }):[])];
  const results=await Promise.allSettled(tasks);
  let fulfilled=0;
  for(const r of results){if(r.status==='fulfilled'){
    if(!r.value.failed)fulfilled++;else warningCodes.push('FEED_UNAVAILABLE');if(r.value.mode==='metro')metro.push(...r.value.list);else bus.push(...r.value.list);
  }else warningCodes.push(r.reason?.message?.startsWith('PROVIDER_')?'PROVIDER_UNAVAILABLE':r.reason?.message==='BUS_POSITION_UNAVAILABLE'?'BUS_POSITION_UNAVAILABLE':'FEED_UNAVAILABLE');}
  const missingLines=lines.filter(line=>metroDiagnostics[line]?.state==='error');
  if(wantMetro&&arrivalKey&&missingLines.length&&!(arrivalKey===metroKey&&quotaUntil)&&!await metroQuotaUntil(request,arrivalKey)){
    try{
      const {list:fallback,details}=await scopeLoad('metro-fallback',missingLines.sort().join(','),60,()=>arrivalPositionFallback(arrivalKey,missingLines,metroFetch));
      if(fallback.length){metro.push(...fallback);fulfilled++;warningCodes.push('METRO_ARRIVAL_FALLBACK');}
      metroDiagnostics.arrivalFallback={state:fallback.length?'ok':'empty',rows:fallback.length,...details};
    }catch(e){const code=safeMetroError(e);metroDiagnostics.arrivalFallback={state:'error',code,response:e.details??null};if(code==='PROVIDER_ERROR-337'){const until=await markMetroQuota(request,arrivalKey);quotaUntil=Math.max(quotaUntil,until);}}
  }
  let busQuotaUntil=0;
  if(sharedDb){try{const tomorrow=(Math.floor((Date.now()+9*3600000)/86400000)+1)*86400000-9*3600000;
    if(wantBus&&await liveBudgetExhausted(sharedDb,'bus',limits.bus))busQuotaUntil=tomorrow;
    if(wantMetro&&await liveBudgetExhausted(sharedDb,'metro',limits.metro))quotaUntil=Math.max(quotaUntil,tomorrow);
  }catch{}}
  if(wantBus&&warningCodes.includes('BUS_POSITION_RATE_LIMIT'))busQuotaUntil=(Math.floor((Date.now()+9*3600000)/86400000)+1)*86400000-9*3600000;
  if(busQuotaUntil)warningCodes.unshift('BUS_DAILY_QUOTA');
  if(quotaUntil)warningCodes.unshift('METRO_DAILY_QUOTA');
  let learnedProfiles=[];
  if(sharedDb)try{learnedProfiles=await readSharedProfiles(sharedDb,[...busRoutes.map(r=>'bus:'+r.id),...lines.filter(()=>wantMetro).map(l=>'metro:'+l)]);}catch{warningCodes.push('SHARED_LEARNING_UNAVAILABLE');}
  const errors=[...new Set(warningCodes)].slice(0,5);
  const data={ok:fulfilled>0,updatedAt:new Date().toISOString(),metro,bus,observations,learning:{mode:sharedDb?'server':'local-fallback',profiles:learnedProfiles},
    availability:{metro:!!metroKey,bus:!!busKey,busRoutes:wantBus?busRoutes.length:0},warnings:errors,metroDiagnostics,busDiagnostics,
    ...(busQuotaUntil?{busQuota:{code:'BUS_DAILY_QUOTA',retryAfterSeconds:Math.max(1,Math.ceil((busQuotaUntil-Date.now())/1000))}}:{}),
    ...(quotaUntil?{metroQuota:{code:'ERROR-337',retryAfterSeconds:Math.max(1,Math.ceil((quotaUntil-Date.now())/1000))}}:{ }),
    source:{metro:'서울시 realtimePosition / 실패 시 realtimeStationArrival 실제 역 상태 (추정)',bus:'서울시 getBusPosByRtid (실측 좌표)'}};
  if(quotaUntil&&!metro.length&&!wantBus)return metroQuotaResponse(quotaUntil,data);
  if(!data.ok){const codes=[...Object.values(metroDiagnostics),...Object.values(busDiagnostics)].map(x=>x.code).filter(Boolean);const busCode=selectedRoute?busDiagnostics[selectedRoute]?.code:null;return result({...data,...(busCode?{code:busCode}:{}),error:codes.length?'실시간 위치정보 조회 실패 · '+[...new Set(codes)].join(', '):'실시간 위치 API 응답을 확인하지 못했습니다.'},busCode==='BUS_POSITION_RATE_LIMIT'?429:busCode==='BUS_POSITION_AUTH'?503:502);}
  const response=result(data);
  return response;
}
export async function onRequest(context){
  if(context.request.method!=='GET')return new Response(JSON.stringify({ok:false,code:'METHOD_NOT_ALLOWED'}),{status:405,headers:{'Content-Type':'application/json'}});
  return onRequestGet(context);
}
