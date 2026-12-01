// Use official route sequence to resolve missing or repeated next-stop IDs.
// Never infer position from the closest GPS point on overlapping return routes.
export function routeVehicleGroups(stops,vehicles){
  const groups=new Map(),unplaced=[];
  for(const v of vehicles||[]){
    const nextId=String(v.nextStopId??'');
    const usableId=/^[1-9]\d*$/.test(nextId)||(/[^\d]/.test(nextId)&&nextId!=='undefined'&&nextId!=='null');
    const matches=usableId?stops.filter(s=>String(s.stationId??'')===nextId):[];
    // sectOrd identifies the last passed stop; the vehicle belongs before the next stop.
    const current=Number.isInteger(v.sectionOrder)&&v.sectionOrder>0?stops.findIndex(s=>s.seq===v.sectionOrder):-1;
    const candidate=current>=0&&current+1<stops.length?stops[current+1]:null;
    const byOrder=candidate&&candidate.seq===v.sectionOrder+1&&(!matches.length||matches.includes(candidate))?candidate:null;
    const match=matches.length===1?(candidate&&candidate!==matches[0]?null:matches[0]):byOrder;
    if(!match||stops.indexOf(match)===0){unplaced.push(v);continue;}
    const seq=match.seq;
    if(!groups.has(seq))groups.set(seq,[]);
    groups.get(seq).push(v);
  }
  return {groups,unplaced};
}
const congestion={'3':'여유','4':'보통','5':'혼잡','6':'매우 혼잡'};
export function vehicleDisplay(v){
  const number=String(v.vehicleNumber??'').trim().match(/\d{4}$/)?.[0]||'번호 미제공';
  const code=String(v.congestion??'');
  return {number,congestion:congestion[code]||'',tone:({'3':'low','4':'medium','5':'high','6':'high'})[code]||'unknown',lowFloor:String(v.busType)==='1'};
}
export function vehicleLabel(v){const d=vehicleDisplay(v);return [d.number,d.congestion,d.lowFloor?'저상':null].filter(Boolean).join(' · ');}
export function stopHours(s){return s.firstTime||s.lastTime?`${s.firstTime||'미제공'} – ${s.lastTime||'미제공'}`:'첫·막차 정보 미제공';}


// GPS-derived schematic progress within an already confirmed official stop interval.
// Project onto the local stop-to-stop chord, not a different route segment.
// If coordinates are absent or the curved road makes this approximation unreliable,
// return null: the UI uses an explicitly labelled interval marker instead.
export function vehicleIntervalProgress(previous,next,vehicle){
 const values=[previous?.lng,previous?.lat,next?.lng,next?.lat,vehicle?.longitude,vehicle?.latitude];
 if(!values.every(Number.isFinite))return null;
 const [ax,ay,bx,by,x,y]=values;
 const scale=Math.cos((ay+by)*Math.PI/360);
 const dx=(bx-ax)*scale,dy=by-ay,px=(x-ax)*scale,py=y-ay;
 const length2=dx*dx+dy*dy;
 if(length2<1e-12)return null;
 const t=(px*dx+py*dy)/length2;
 const clamped=Math.max(0,Math.min(1,t));
 const error=Math.hypot(px-clamped*dx,py-clamped*dy)*111000;
 if(error>80||t<-.15||t>1.15)return null;
 return clamped;
}
