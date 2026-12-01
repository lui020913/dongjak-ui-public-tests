// Bounded online learning from genuine provider observations only.
// No raw observation history is persisted. A route/direction/section has a
// compact exponentially weighted duration and a saturating sample count.
export const MAX_SEGMENTS=1024,MAX_SAMPLES=100,MIN_SAMPLES=5;
const KEY='dj-transit-segment-learning-v1',MAX_TRACKS=512,TTL=30*86400000;
export function createSegmentLearning({storage,now=Date.now,maxSegments=MAX_SEGMENTS}={}){
 const profiles=new Map(),tracks=new Map();
 let lastSave=0,dirty=false;
 try{const data=JSON.parse(storage?.getItem(KEY)||'[]');if(Array.isArray(data))for(const [k,v] of data.slice(-maxSegments)){
  if(typeof k==='string'&&k.length<=180&&Number.isFinite(v?.mean)&&v.mean>=8&&v.mean<=900&&Number.isInteger(v.n)&&v.n>0&&v.n<=MAX_SAMPLES&&Number.isFinite(v.at)&&now()-v.at<=TTL&&v.at<=now()+10000)profiles.set(k,v);
 }}catch{}
 function flush(force=false){if(!dirty||!force&&now()-lastSave<15000)return;try{storage?.setItem(KEY,JSON.stringify([...profiles]));dirty=false;lastSave=now();}catch{}}
 function add(key,seconds,at=now()){
  if(typeof key!=='string'||key.length>180||!Number.isFinite(seconds)||seconds<8||seconds>900||!Number.isFinite(at)||at>now()+10000||now()-at>300000)return false;
  const old=profiles.get(key);
  if(old&&old.n>=MIN_SAMPLES&&(seconds<old.mean*.25||seconds>old.mean*4))return false;
  const n=Math.min(MAX_SAMPLES,(old?.n||0)+1),alpha=1/Math.min(n,20);
  const mean=old?old.mean+(seconds-old.mean)*alpha:seconds;
  profiles.delete(key);profiles.set(key,{mean,n,at:now()});
  while(profiles.size>maxSegments)profiles.delete(profiles.keys().next().value);
  dirty=true;flush();return true;
 }
 function estimate(key){const p=profiles.get(key);return p&&p.n>=MIN_SAMPLES&&now()-p.at<=TTL?{seconds:p.mean,samples:p.n}:null;}
 // Retain only one last genuine observation per vehicle; reject duplicate
 // and out-of-order source timestamps even when both screens receive it.
 function observe(id,observation,derive){
  if(!id||!Number.isFinite(observation?.at)||observation.at>now()+10000||now()-observation.at>180000)return false;
  const previous=tracks.get(id);
  if(previous&&observation.at<=previous.at)return false;
  tracks.delete(id);tracks.set(id,observation);
  while(tracks.size>MAX_TRACKS)tracks.delete(tracks.keys().next().value);
  const sample=previous?derive(previous,observation):null;
  return sample?add(sample.key,sample.seconds,observation.at):false;
 }
 return {add,estimate,observe,flush,size:()=>profiles.size};
}
let storage;try{storage=globalThis.localStorage;}catch{}
export const segmentLearning=createSegmentLearning({storage});
if(typeof globalThis.addEventListener==='function')globalThis.addEventListener('pagehide',()=>segmentLearning.flush(true));
export const busSegmentKey=(route,from,to)=>'bus:'+route+':'+from+'>'+to;
export const metroSegmentKey=(line,direction,from,to)=>'metro:'+line+':'+direction+':'+from+'>'+to;
// Estimate a full section duration from two independently observed points
// in the same verified section. Reject short/noisy or stopped samples.
export function observeBusSegment(model,id,match,at,atStop=false){
 if(!match?.confirmedSection||!match.segmentKey||!Number.isFinite(match.sectionStart)||!Number.isFinite(match.sectionEnd))return false;
 const length=Math.abs(match.sectionEnd-match.sectionStart),progress=(match.meters-match.sectionStart)*match.sign;
 if(length<20||progress<0||progress>length)return false;
 return model.observe('bus:'+id,{key:match.segmentKey,at,progress,length,atStop},(a,b)=>{
  const dt=(b.at-a.at)/1000,travel=b.progress-a.progress;
  if(a.key!==b.key||a.atStop||b.atStop||dt<5||dt>90||travel<15||travel/b.length<.12||travel/dt>22)return null;
  return {key:b.key,seconds:dt*b.length/travel};
 });
}
// Departure at A followed by observed arrival at adjacent B, same train and
// direction, is one training sample. A repeated status is not a new event.
export function observeMetroSegment(model,id,observation){
 return model.observe('metro:'+id,observation,(a,b)=>{
  if(a.status!=='2'||b.status!=='1'||a.line!==b.line||a.direction!==b.direction||a.next!==b.station||!a.next||a.station===b.station)return null;
  const seconds=(b.at-a.eventAt)/1000;
  return seconds>=15&&seconds<=600?{key:metroSegmentKey(a.line,a.direction,a.station,b.station),seconds}:null;
 });
}
