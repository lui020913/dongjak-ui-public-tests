// Memory only: never use localStorage, sessionStorage, IndexedDB or server cache.
export function createKakaoSession({now=Date.now,maxAge=15*60*1000,maxEntries=100,retryAge=60000}={}){
 const entries=new Map(),attempts=new Map();
 const key=p=>JSON.stringify([String(p.name).normalize('NFKC').replace(/\s+/g,'').toLowerCase(),Number(p.lng).toFixed(6),Number(p.lat).toFixed(6)]);
 return {
  get(p){const k=key(p),entry=entries.get(k);if(!entry)return null;if(now()-entry.at>=maxAge){entries.delete(k);return null;}return entry.place;},
  put(p,place){if(!place||!/^https:\/\/place\.map\.kakao\.com\/\d+$/.test(place.url))return;const k=key(p);entries.delete(k);entries.set(k,{at:now(),place:{address:String(place.address||''),phone:String(place.phone||''),url:place.url}});while(entries.size>maxEntries)entries.delete(entries.keys().next().value);},
  claim(p){const k=key(p),at=attempts.get(k);if(at!==undefined&&now()-at<retryAge)return false;attempts.delete(k);attempts.set(k,now());while(attempts.size>maxEntries)attempts.delete(attempts.keys().next().value);return true;},
  clear(){entries.clear();attempts.clear();}
 };
}
export const kakaoSession=createKakaoSession();
if(typeof window!=='undefined'){
 window.addEventListener('pagehide',()=>kakaoSession.clear());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')kakaoSession.clear();});
}

// Only a deliberately opened facility sheet can call this helper. Never prefetch map markers.
export async function autoKakaoDetails(p,{session=kakaoSession,signal,fetcher=fetch,visible=()=>typeof document==='undefined'||document.visibilityState!=='hidden',onLink=()=>{}}={}){
 const active=()=>!signal?.aborted&&visible();
 if(!active())return null;
 const cached=session.get(p);
 if(cached){onLink(cached.url);return cached;}
 if(!session.claim(p))return null;
 try{
  const params=new URLSearchParams({name:p.name,lng:String(p.lng),lat:String(p.lat)});
  const status=await fetcher('/api/facility-kakao?'+params,{signal,cache:'no-store'});
  const data=status.ok?await status.json():null;
  if(!active())return null;
  if(data?.link){
   onLink(data.link);
   if(p.address&&p.phone)return {url:data.link};
  }
  if(!data?.enabled)return null;
  // One Local lookup per explicitly opened facility sheet; never prefetch map markers.
  const response=await fetcher('/api/facility-kakao',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:p.name,lng:p.lng,lat:p.lat,type:p.type||''}),signal,cache:'no-store'});
  if(!response.ok)return null;
  const result=await response.json();
  if(!active()||!result.place||!/^https:\/\/place\.map\.kakao\.com\/\d+$/.test(result.place.url||''))return null;
  session.put(p,result.place);return session.get(p);
 }catch{return null;}
}
