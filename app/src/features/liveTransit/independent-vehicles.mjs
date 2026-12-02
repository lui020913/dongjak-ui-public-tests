import {createSpriteUploadScratch} from '../../gpu-lab.mjs';
import {TRAIN_ICON_SIZE_STOPS} from './train-lanes.js';
import {createTrainBeamSprite} from './train-beams.js';
import {neutralBusArt,topViewBusArt,busArtCategory,busRouteRoofLabel,BUS_ICON_SIZE,withBusHeadlights,TRACKED_BUS_MIN_ZOOM,TRACKED_BUS_ICON_SIZE} from '../../live-bus-art.js';
export function interpolateStops(stops,z){
 if(z<=stops[0])return stops[1];for(let i=2;i<stops.length;i+=2)if(z<=stops[i])return stops[i-1]+(stops[i+1]-stops[i-1])*(z-stops[i-2])/(stops[i]-stops[i-2]);return stops.at(-1);
}
// Dirty rectangles include both old and new rotated sprite/beam extents.
export function vehiclePaintKey(n){return [n.f.id,n.key,n.x,n.y,n.scale,n.rot,Boolean(n.beam),n.f.properties.trainFacing,n.f.properties.planned===true];}
export function sameVehiclePaint(a,b){
 return a.f.id===b.f.id&&a.key===b.key&&a.x===b.x&&a.y===b.y&&a.scale===b.scale&&a.rot===b.rot&&Boolean(a.beam)===Boolean(b.beam)&&a.f.properties.trainFacing===b.f.properties.trainFacing&&(a.f.properties.planned===true)===(b.f.properties.planned===true);
}
export function createVehicleSpriteCache(limitBytes=24*1024*1024){
 const entries=new Map();let bytes=0;
 return {get(key){const value=entries.get(key);if(value){entries.delete(key);entries.set(key,value);}return value;},set(key,value){const old=entries.get(key);if(old){bytes-=old.bytes;entries.delete(key);}const size=value.canvas.width*value.canvas.height*4;if(size>limitBytes)return value;entries.set(key,{...value,bytes:size});bytes+=size;while(bytes>limitBytes){const first=entries.keys().next().value;bytes-=entries.get(first).bytes;entries.delete(first);}return entries.get(key);},clear(){entries.clear();bytes=0;},get bytes(){return bytes;},get size(){return entries.size;}};
}
function extent(n){
 let rx=0,ry=0;const c=Math.abs(Math.cos(n.rot)),s=Math.abs(Math.sin(n.rot));
 for(const img of [n.image,n.beam])if(img){const w=img.canvas.width/img.ratio*n.scale/2,h=img.canvas.height/img.ratio*n.scale/2;rx=Math.max(rx,c*w+s*h);ry=Math.max(ry,s*w+c*h);}
 return {x:n.x-rx-2,y:n.y-ry-2,r:n.x+rx+2,b:n.y+ry+2};
}
export function vehicleIntersects(n,region){const a=extent(n);return a.x<region.x+region.w&&a.r>region.x&&a.y<region.y+region.h&&a.b>region.y;}
export function vehicleDirtyRegion(previous,next,w,h,dpr){
 const a=new Map(previous.map(n=>[n.f.id,n])),b=new Map(next.map(n=>[n.f.id,n]));
 let x=Infinity,y=Infinity,r=-Infinity,bottom=-Infinity;
 const add=n=>{if(!n)return;const e=extent(n);x=Math.min(x,e.x);y=Math.min(y,e.y);r=Math.max(r,e.r);bottom=Math.max(bottom,e.b);};
 // Order changes can alter occlusion, even when the sprite positions do not.
 if(previous.map(n=>n.f.id).filter(id=>b.has(id)).join('|')!==next.map(n=>n.f.id).filter(id=>a.has(id)).join('|'))return null;
 for(const id of new Set([...a.keys(),...b.keys()])){const old=a.get(id),current=b.get(id);if(old&&current&&sameVehiclePaint(old,current))continue;add(old);add(current);}
 x=Math.max(0,Math.floor(x*dpr)/dpr);y=Math.max(0,Math.floor(y*dpr)/dpr);r=Math.min(w,Math.ceil(r*dpr)/dpr);bottom=Math.min(h,Math.ceil(bottom*dpr)/dpr);
 return r>x&&bottom>y?{x,y,w:r-x,h:bottom-y}:null;
}
// Separate flat-map compositor. Pitched maps keep native depth and occlusion.
export function createIndependentVehicles(map,{trainSprite,doc=globalThis.document,metroMinZoom,busMinZoom}={}){
 const parent=map.getCanvasContainer?.();if(!parent||!doc?.createElement)return null;
 const canvas=doc.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)return null;
 Object.assign(canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'1'});
 canvas.setAttribute('aria-hidden','true');canvas.hidden=true;parent.append(canvas);
 const sprites=createVehicleSpriteCache(),uploadSprite=createSpriteUploadScratch();let hits=[],cameraSignature='',active=false,failed=false,releaseTimer=null;
 const cancelRelease=()=>{if(releaseTimer!==null)clearTimeout(releaseTimer);releaseTimer=null;};
 const scheduleRelease=()=>{if(releaseTimer!==null||canvas.width===1&&canvas.height===1)return;releaseTimer=setTimeout(()=>{releaseTimer=null;if(!hits.length&&canvas.hidden){canvas.width=1;canvas.height=1;}},30000);};
 const sprite=(key,make,ratio)=>{const cached=sprites.get(key);if(cached)return cached;const art=make();if(!art)return null;const c=doc.createElement('canvas');c.width=art.width;c.height=art.height;const g=c.getContext('2d');if(!g)return null;uploadSprite(g,art);return sprites.set(key,{canvas:c,ratio});};
 function clear(){if(active){if(!canvas.hidden)canvas.hidden=true;if(hits.length){ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);}}active=false;hits=[];cameraSignature='';scheduleRelease();}
 function draw(collection,atlasChanged=false){
  if(failed||Math.abs(map.getPitch?.()||0)>.001||map.getTerrain?.()||typeof map.project!=='function'){clear();return false;}
  try{
   if(atlasChanged)sprites.clear();
   const zoom=map.getZoom(),size=map.getCanvas?.(),w=size?.clientWidth||parent.clientWidth,h=size?.clientHeight||parent.clientHeight,dpr=map.getPixelRatio?.()||1,bearing=map.getBearing?.()||0;
   if(!w||!h){clear();return false;}
   // Do not allocate a full-screen DPR canvas when no vehicle is visible.
   // Retain the native-source suppression contract (true = canvas owner).
   const next=[],center=map.getCenter?.();
   for(const f of collection.features){
    const p=f.properties,metro=p.mode==='metro';if(zoom<(metro?metroMinZoom:p.tracked?TRACKED_BUS_MIN_ZOOM:busMinZoom))continue;
    const pos=map.project(f.geometry.coordinates),scale=metro?interpolateStops(TRAIN_ICON_SIZE_STOPS,zoom):interpolateStops((p.tracked?TRACKED_BUS_ICON_SIZE:BUS_ICON_SIZE).slice(3),zoom);
    if(!Number.isFinite(pos.x)||!Number.isFinite(pos.y)||pos.x<-180||pos.x>w+180||pos.y<-180||pos.y>h+180)continue;
    const rot=(metro?(p.trainRotation||0):(Number.isFinite(p.heading)?p.heading:0)-bearing)*Math.PI/180,offset=metro?(p.trainLaneOffset||0)*scale:0;
    const busId=zoom>=16?p.busIcon:p.busIconSmall,neutral=!busId||busId==='dj-live-bus-neutral';
    const flipLabel=Math.cos(rot+Math.PI/2)<-0.0001,artKey=busId+'-'+(flipLabel?'flip':'normal');
    const image=metro?sprite(p.trainIcon,()=>trainSprite(p),3):neutral?sprite('bus-neutral',neutralBusArt,3):sprite(artKey,()=>{const category=busArtCategory(p.name,p.routeType),art=topViewBusArt(category,busRouteRoofLabel(p.name),p.headingKnown,doc,flipLabel);return art?withBusHeadlights(art,category,p.headingKnown):art;},4);
    if(!image){clear();return false;}
    const beam=metro&&p.headingKnown?sprite('beam-'+p.trainFacing,()=>createTrainBeamSprite(p.trainFacing),3):null;
    next.push({f,x:pos.x-Math.sin(rot)*offset,y:pos.y+Math.cos(rot)*offset,scale,rot,image,beam,key:metro?p.trainIcon:artKey});
   }
   if(!next.length){if(active&&hits.length){ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);}hits=[];cameraSignature='';active=true;if(!canvas.hidden)canvas.hidden=true;scheduleRelease();return true;}
   const cameraKey=JSON.stringify([w,h,dpr,zoom,center?.lng,center?.lat,bearing]);
   cancelRelease();
   if(active&&!atlasChanged&&cameraSignature===cameraKey&&hits.length===next.length&&hits.every((old,i)=>sameVehiclePaint(old,next[i]))){hits=next;return true;}
   const resized=canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr);
   if(resized){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
   const region=active&&!resized&&!atlasChanged&&cameraSignature===cameraKey?vehicleDirtyRegion(hits,next,w,h,dpr):null;
   const partial=region&&region.w*region.h<w*h*.5&&typeof ctx.clip==='function'&&typeof ctx.rect==='function'&&typeof ctx.beginPath==='function';
   ctx.setTransform(dpr,0,0,dpr,0,0);ctx.save();
   if(partial){ctx.beginPath();ctx.rect(region.x,region.y,region.w,region.h);ctx.clip();ctx.clearRect(region.x,region.y,region.w,region.h);}else ctx.clearRect(0,0,w,h);
   ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
   const paint=(n,img,alpha=1)=>{ctx.save();ctx.translate(n.x,n.y);ctx.rotate(n.rot);ctx.globalAlpha=alpha*(n.f?.properties?.planned===true ? .45 : 1);const iw=img.canvas.width/img.ratio*n.scale,ih=img.canvas.height/img.ratio*n.scale;ctx.drawImage(img.canvas,-iw/2,-ih/2,iw,ih);ctx.restore();};
   const visible=partial?next.filter(n=>vehicleIntersects(n,region)):next;
   try{for(const n of visible)if(n.beam)paint(n,n.beam,interpolateStops([11,.75,13.2,.9,15.5,1,18,1,22,1],zoom));
   for(const n of visible)paint(n,n.image);}finally{ctx.restore();}
   hits=next;cameraSignature=cameraKey;active=true;if(canvas.hidden)canvas.hidden=false;
   map.fire?.('dongjak:lab-vehicle-frame');return true;
  }catch{failed=true;clear();return false;}
 }
 return {draw,clear,hit(point){for(let i=hits.length-1;i>=0;i--){const n=hits[i],dx=point.x-n.x,dy=point.y-n.y,x=dx*Math.cos(n.rot)+dy*Math.sin(n.rot),y=-dx*Math.sin(n.rot)+dy*Math.cos(n.rot);if(Math.abs(x)<=n.image.canvas.width*n.scale/n.image.ratio/2&&Math.abs(y)<=n.image.canvas.height*n.scale/n.image.ratio/2)return n.f;}return null;},get active(){return active;},count(mode){return hits.filter(n=>n.f.properties.mode===mode).length;},destroy(){clear();cancelRelease();canvas.width=1;canvas.height=1;canvas.remove();sprites.clear();}};
}
