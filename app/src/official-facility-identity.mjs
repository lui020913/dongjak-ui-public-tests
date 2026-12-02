import {normalizeFacilityRecord,normalizeFacilityCategory} from './facility-display-names.js';
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'').trim();
const phone=s=>String(s??'').replace(/\D/g,'');
const category=p=>normalizeFacilityCategory(p?.category||p?.type,p?.name);
const sourceIds={'약국':'pharmacy','동물약국':'animal_pharmacy','의원':'clinic','병원':'hospital','음식점':'restaurant','카페':'cafe','휴게음식점':'cafe','편의점':'cafe','제과점':'bakery'};
export const officialCategory=p=>Object.hasOwn(sourceIds,category(p))?category(p):'';
export function freshOfficialSource(p,sync=[],now=Date.now()){
 const source=sourceIds[officialCategory(p)],row=sync.find(s=>s.source_id===source);
 const age=now-Date.parse(row?.last_success||'');
 return !!source&&row?.status==='ok'&&Number.isFinite(age)&&age>=0&&age<=72*3600000;
}
const address=s=>norm(String(s??'').replace(/^(서울특별시|서울시|서울)\s*/,'').replace(/\s*\([^)]*\)\s*$/,''));
const distance=(a,b)=>{
 const values=[a?.lng,a?.lat,b?.lng,b?.lat];
 if(values.some(v=>v==null||v===''||!Number.isFinite(Number(v))))return Infinity;
 const [x,y,u,v]=values.map(Number);
 return Math.hypot((x-u)*111195*Math.cos((y+v)*Math.PI/360),(y-v)*111195);
};
const clinicStem=s=>norm(s).replace(/의원$/,'').replace(/(?:피부과|내과|외과|정형외과|이비인후과|안과|소아청소년과|소아과|산부인과|가정의학과|신경과|비뇨의학과|비뇨기과)$/,'');
export function matchOfficialFacility(place,official=[]){
 const kind=officialCategory(place);
 if(!kind)return null;
 const a=normalizeFacilityRecord(place),n=norm(a.name),addr=address(a.address),tel=phone(a.phone);
 if(!n)return null;
 const hits=official.filter(b=>{
  if(!b?.id||officialCategory(b)!==kind)return false;
  const d=distance(a,b);if(d>35)return false;
  const candidate=normalizeFacilityRecord(b),cn=norm(candidate.name),ca=address(candidate.address),ct=phone(candidate.phone);
  if(!cn||!ca)return false;
  const sameAddress=!!addr&&addr===ca,samePhone=tel.length>=9&&tel===ct;
  if(addr&&!sameAddress||tel.length>=9&&ct.length>=9&&!samePhone)return false;
  if(n===cn)return d<=15||sameAddress||samePhone;
  // Never merge different businesses merely because they share a building.
  if(sameAddress&&samePhone)return true;
  if(kind==='의원'&&sameAddress&&d<=15){const stem=clinicStem(n);return stem.length>=2&&stem===clinicStem(cn);}
  return false;
 });
 return hits.length===1?hits[0]:null;
}
export async function lookupOfficialFacility(place,{fetcher=fetch,signal,now=Date.now()}={}){
 const kind=officialCategory(place);
 if(!kind||distance(place,place)===Infinity||signal?.aborted)return null;
 const x=Number(place.lng),y=Number(place.lat),dx=.0005,dy=.0004;
 const params=new URLSearchParams({bbox:[x-dx,y-dy,x+dx,y+dy].join(','),category:kind,limit:'100'});
 const response=await fetcher('/api/seoul-facilities?'+params,{signal,cache:'no-store'});
 if(!response.ok)return null;
 const data=await response.json();
 if(signal?.aborted||data.ok!==true||data.hasMore||!Array.isArray(data.places)||!freshOfficialSource(place,data.sync||[],now))return null;
 return matchOfficialFacility(place,data.places);
}
