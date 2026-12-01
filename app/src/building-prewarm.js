/** Compute initial 3D building prewarm priority without starting downloads.
 * A small nearby subset avoids parsing the full district at map startup. */
export function nearestBuildingSheets(manifest,center,limit=3){
  if(!Array.isArray(manifest?.sheets))return [];
  const [lng,lat]=center;
  const distance=(sheet)=>{
    const [west,south,east,north]=sheet.bbox||[];
    if(![west,south,east,north].every(Number.isFinite))return Infinity;
    const dx=Math.max(west-lng,0,lng-east)*Math.cos(lat*Math.PI/180);
    const dy=Math.max(south-lat,0,lat-north);
    return dx*dx+dy*dy;
  };
  return [...manifest.sheets].sort((a,b)=>distance(a)-distance(b)).slice(0,Math.max(0,limit));
}

// Current visible demand always wins; only one adjacent sheet may warm ahead.
// No extrapolation for a stale sample, stationary camera, or zoom-only motion.
export function predictBuildingWarmSheet(sheets,bbox,center,previous,current){
 const overlaps=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
 const visible=sheets.filter(s=>overlaps(s.bbox,bbox));
 if(visible.length)return nearestBuildingSheets({sheets:visible},center,1)[0]||null;
 if(!previous||!current||current.at-previous.at<=0||current.at-previous.at>850||Math.abs(current.zoom-previous.zoom)>.05)return null;
 const w=bbox[2]-bbox[0],h=bbox[3]-bbox[1],dx=current.lng-previous.lng,dy=current.lat-previous.lat;
 if(!(w>0&&h>0)||Math.hypot(dx/w,dy/h)<.025)return null;
 const shift=(v,size)=>Math.sign(v)*Math.min(Math.abs(v)*1.5,size*.18);
 const x=shift(dx,w),y=shift(dy,h);
 const ahead=[bbox[0]+Math.min(0,x),bbox[1]+Math.min(0,y),bbox[2]+Math.max(0,x),bbox[3]+Math.max(0,y)];
 return nearestBuildingSheets({sheets:sheets.filter(s=>overlaps(s.bbox,ahead))},[center[0]+x,center[1]+y],1)[0]||null;
}
