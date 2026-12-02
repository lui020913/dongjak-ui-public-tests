// Memory only: never use localStorage, sessionStorage, IndexedDB or server cache.
export function createKakaoSession({now=Date.now,maxAge=15*60*1000,maxEntries=100}={}){
 const entries=new Map();
 const key=p=>JSON.stringify([String(p.name).normalize('NFKC').replace(/\s+/g,'').toLowerCase(),Number(p.lng).toFixed(6),Number(p.lat).toFixed(6)]);
 return {
  get(p){const k=key(p),entry=entries.get(k);if(!entry)return null;if(now()-entry.at>=maxAge){entries.delete(k);return null;}return entry.place;},
  put(p,place){if(!place||!/^https:\/\/place\.map\.kakao\.com\/\d+$/.test(place.url))return;const k=key(p);entries.delete(k);entries.set(k,{at:now(),place:{address:String(place.address||''),phone:String(place.phone||''),url:place.url}});while(entries.size>maxEntries)entries.delete(entries.keys().next().value);},
  clear(){entries.clear();}
 };
}
export const kakaoSession=createKakaoSession();
if(typeof window!=='undefined'){
 window.addEventListener('pagehide',()=>kakaoSession.clear());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')kakaoSession.clear();});
}
