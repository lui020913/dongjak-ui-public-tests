// Data and identity only. All ordinary school rendering is owned by the shared
// native facility symbol system; universities are owned by featured-place-labels.
import {OFFICIAL_SCHOOL_SNAPSHOT} from './official-school-points.mjs';

export function schoolIdentity(name=''){
  const n=String(name||'').replace(/\s/g,'');
  // 캠퍼스와 건물로 분산 등록된 같은 교육기관은 대표 아이콘 하나만 표시합니다.
  const unis=['중앙대학교','숭실대학교','총신대학교'];
  for(const u of unis)if(n.startsWith(u)&&!/(초등학교|중학교|고등학교)$/.test(n))return u;
  return n.replace(/(서울캠퍼스|본교|후문|정문|본관)$/,'');
}
export function officialSchoolPlaces(isDongjak=()=>true){
  return OFFICIAL_SCHOOL_SNAPSHOT.places.filter(p=>isDongjak(p.lng,p.lat)).map(p=>({...p,note:'공공데이터포털 전국초중등학교위치표준데이터'}));
}
export function classifySchool(name='',amenity=''){
  const label=String(name).trim();
  if(/초등학교$/.test(label))return 'elementary';
  if(/중학교$/.test(label))return 'middle';
  if(/고등학교$/.test(label))return 'high';
  if(amenity==='university'||amenity==='college'||/대학교/.test(label))return 'university';
  if(amenity==='school'||/(초등학교|중학교|고등학교)/.test(label)){
    if(/초등학교/.test(label))return 'elementary';
    if(/중학교/.test(label))return 'middle';
    if(/고등학교/.test(label))return 'high';
  }
  return null;
}


const SOURCE='공공데이터포털 전국초중등학교위치표준데이터';
export function schoolFacilityRecords(isDongjak=()=>true){
  return officialSchoolPlaces(isDongjak).map(p=>({...p,category:'학교',source:SOURCE,updated:OFFICIAL_SCHOOL_SNAPSHOT.acquired}));
}
// Only deterministic, institution-specific aliases. Do not collapse numbered
// branches, university affiliates, or similarly named unrelated schools.
function schoolAliases(name){
  const compact=String(name).normalize('NFKC').replace(/\s+/g,'');
  const bases=[compact];
  if(/^서울.+초등학교$/.test(compact))bases.push(compact.slice(2));
  const aliases=new Set([name]);
  for(const base of bases){
    aliases.add(base);
    for(let i=1;i<base.length;i++)aliases.add(base.slice(0,i)+' '+base.slice(i));
    if(base.startsWith('서울')){
      const rest=base.slice(2),suffix=rest.match(/(?:초등학교|중학교|고등학교)$/)?.[0];
      if(suffix)aliases.add('서울 '+rest.slice(0,-suffix.length)+' '+suffix);
    }
  }
  return [...aliases];
}
const aliasesByIdentity=new Map();
const names=new Set();
for(const p of schoolFacilityRecords()){
  for(const name of schoolAliases(p.name)){
    names.add(name);
    const key=String(name).normalize('NFKC').replace(/\s+/g,'');
    const existing=aliasesByIdentity.get(key);
    // Fail closed if an alias would ever identify two institutions.
    if(aliasesByIdentity.has(key)&&existing?.id!==p.id)aliasesByIdentity.set(key,null);
    else aliasesByIdentity.set(key,p);
  }
}
export const OFFICIAL_SCHOOL_TILE_ALIASES=Object.freeze([...names].filter(n=>aliasesByIdentity.get(n.normalize('NFKC').replace(/\s+/g,''))).sort());
export function officialSchoolByName(name){
  return aliasesByIdentity.get(String(name||'').normalize('NFKC').replace(/\s+/g,''))||null;
}
export function mergeSchoolFacilities(rows=[],isDongjak=()=>true){
  const canonical=schoolFacilityRecords(isDongjak);
  const verifiedIds=new Set(canonical.map(p=>p.id));
  return [...canonical,...rows.filter(p=>!verifiedIds.has(p.id)&&!(p.category==='학교'&&officialSchoolByName(p.name)))];
}
