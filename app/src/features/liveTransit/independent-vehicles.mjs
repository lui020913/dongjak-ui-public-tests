import {TRAIN_ICON_SIZE_STOPS} from './train-lanes.js';
import {createTrainBeamSprite} from './train-beams.js';
import {neutralBusArt,topViewBusArt,busArtCategory,busRouteRoofLabel,BUS_ICON_SIZE} from '../../live-bus-art.js';
export function interpolateStops(stops,z){
 if(z<=stops[0])return stops[1];for(let i=2;i<stops.length;i+=2)if(z<=stops[i])return stops[i-1]+(stops[i+1]-stops[i-1])*(z-stops[i-2])/(stops[i]-stops[i-2]);return stops.at(-1);
}
// Separate flat-map compositor. Pitched maps keep native depth and occlusion.
export function createIndependentVehicles(map,{trainSprite,doc=globalThis.document,metroMinZoom,busMinZoom}={}){
 const parent=map.getCanvasContainer?.();if(!parent||!doc?.createElement)return null;
 const canvas=doc.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)return null;
 Object.assign(canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'1'});
 canvas.setAttribute('aria-hidden','true');canvas.hidden=true;parent.append(canvas);
 const sprites=new Map();let hits=[],signature='',active=false,failed=false;
 const sprite=(key,make,ratio)=>{if(!sprites.has(key)){const art=make();if(!art)return null;const c=doc.createElement('canvas');c.width=art.width;c.height=art.height;const g=c.getContext('2d');if(!g)return null;const pixels=g.createImageData(art.width,art.height);pixels.data.set(art.data);g.putImageData(pixels,0,0);sprites.set(key,{canvas:c,ratio});}return sprites.get(key);};
 function clear(){if(active){canvas.hidden=true;ctx.clearRect(0,0,canvas.width,canvas.height);}active=false;hits=[];signature='';}
 function draw(collection,atlasChanged=false){
  if(failed||Math.abs(map.getPitch?.()||0)>.001||map.getTerrain?.()||typeof map.project!=='function'){clear();return false;}
  try{
   if(atlasChanged)sprites.clear();
   const zoom=map.getZoom(),size=map.getCanvas?.(),w=size?.clientWidth||parent.clientWidth,h=size?.clientHeight||parent.clientHeight,dpr=map.getPixelRatio?.()||1,bearing=map.getBearing?.()||0;
   if(!w||!h){clear();return false;}
   const next=[],center=map.getCenter?.();
   for(const f of collection.features){
    const p=f.properties,metro=p.mode==='metro';if(zoom<(metro?metroMinZoom:busMinZoom))continue;
    const pos=map.project(f.geometry.coordinates),scale=metro?interpolateStops(TRAIN_ICON_SIZE_STOPS,zoom):interpolateStops(BUS_ICON_SIZE.slice(3),zoom);
    if(!Number.isFinite(pos.x)||!Number.isFinite(pos.y)||pos.x<-180||pos.x>w+180||pos.y<-180||pos.y>h+180)continue;
    const rot=(metro?(p.trainRotation||0):((p.headingKnown?p.heading:0)||0)-bearing)*Math.PI/180,offset=metro?(p.trainLaneOffset||0)*scale:0;
    const busId=zoom>=16?p.busIcon:p.busIconSmall,neutral=!busId||busId==='dj-live-bus-neutral';
    const image=metro?sprite(p.trainIcon,()=>trainSprite(p),3):neutral?sprite('bus-neutral',neutralBusArt,3):sprite(busId,()=>topViewBusArt(busArtCategory(p.name,p.routeType),zoom>=16?busRouteRoofLabel(p.name):'',p.headingKnown,doc),4);
    if(!image){clear();return false;}
    const beam=metro&&p.headingKnown?sprite('beam-'+p.trainFacing,()=>createTrainBeamSprite(p.trainFacing),3):null;
    next.push({f,x:pos.x-Math.sin(rot)*offset,y:pos.y+Math.cos(rot)*offset,scale,rot,image,beam,key:metro?p.trainIcon:busId});
   }
   const key=JSON.stringify([w,h,dpr,zoom,center?.lng,center?.lat,bearing,next.map(n=>[n.f.id,n.key,n.x,n.y,n.scale,n.rot,Boolean(n.beam)])]);
   if(active&&!atlasChanged&&signature===key)return true;
   if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
   ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
   const paint=(n,img,alpha=1)=>{ctx.save();ctx.translate(n.x,n.y);ctx.rotate(n.rot);ctx.globalAlpha=alpha;const iw=img.canvas.width/img.ratio*n.scale,ih=img.canvas.height/img.ratio*n.scale;ctx.drawImage(img.canvas,-iw/2,-ih/2,iw,ih);ctx.restore();};
   for(const n of next)if(n.beam)paint(n,n.beam,interpolateStops([11,.75,13.2,.9,15.5,1,18,1,22,1],zoom));
   for(const n of next)paint(n,n.image);
   hits=next;signature=key;active=true;canvas.hidden=!next.length;
   map.fire?.('dongjak:lab-vehicle-frame');return true;
  }catch{failed=true;clear();return false;}
 }
 return {draw,clear,hit(point){for(let i=hits.length-1;i>=0;i--){const n=hits[i],dx=point.x-n.x,dy=point.y-n.y,x=dx*Math.cos(n.rot)+dy*Math.sin(n.rot),y=-dx*Math.sin(n.rot)+dy*Math.cos(n.rot);if(Math.abs(x)<=n.image.canvas.width*n.scale/n.image.ratio/2&&Math.abs(y)<=n.image.canvas.height*n.scale/n.image.ratio/2)return n.f;}return null;},get active(){return active;},count(mode){return hits.filter(n=>n.f.properties.mode===mode).length;},destroy(){clear();canvas.remove();sprites.clear();}};
}
