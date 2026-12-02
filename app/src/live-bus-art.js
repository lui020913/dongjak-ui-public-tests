// Shared live bus glyph. A front-view neutral badge conveys no geographic heading.
export const NEUTRAL_BUS_IMAGE='dj-live-bus-neutral';
export function neutralBusArt(){
 const width=48,height=48,data=new Uint8Array(width*height*4);
 const rect=(x0,y0,x1,y1,r,color)=>{
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const dx=Math.max(x0+r-x,0,x-(x1-r-1)),dy=Math.max(y0+r-y,0,y-(y1-r-1));
   if(dx*dx+dy*dy>r*r)continue;
   data.set(color,(y*width+x)*4);
  }
 };
 const white=[255,255,255,255],blue=[38,114,188,255],glass=[216,234,248,255],dark=[35,77,118,255];
 rect(5,3,43,45,9,white);rect(8,6,40,42,7,blue);
 rect(13,12,35,27,3,glass);rect(20,30,28,33,1,white);
 rect(13,34,18,39,2,white);rect(30,34,35,39,2,white);
 rect(12,40,19,44,1,dark);rect(29,40,36,44,1,dark);
 return {width,height,data};
}
export function ensureNeutralBusImage(map){
 try{if(map.hasImage?.(NEUTRAL_BUS_IMAGE))return true;if(!map.addImage)return false;map.addImage(NEUTRAL_BUS_IMAGE,neutralBusArt(),{pixelRatio:3});return true;}catch{return false;}
}

import {withTrainHeadlights} from './features/liveTransit/train-headlights.js';
import {createTrainBeamSprite} from './features/liveTransit/train-beams.js';
import {classifyBusRoute,BUS_CATEGORY_COLOR} from './bus-route-colors.mjs';

export const LIVE_BUS_MIN_ZOOM=15.7;
export const TRACKED_BUS_MIN_ZOOM=12.5;
export const TRACKED_BUS_ICON_SIZE=['interpolate',['linear'],['zoom'],12.5,1.2,16,1.2,18,1.3,20,1.45];
export const BUS_ICON_SIZE=['interpolate',['linear'],['zoom'],15.3,.68,16.5,.85,18,1.05,20,1.25];
export const BUS_ICON_EXPRESSION=['step',['zoom'],['coalesce',['get','busIconSmall'],NEUTRAL_BUS_IMAGE],16,['coalesce',['get','busIcon'],NEUTRAL_BUS_IMAGE]];
export function busArtCategory(route,type=''){
 const c=classifyBusRoute(route,type);
 return c==='night'?'trunk':c;
}
export function busArtColor(category){
 return BUS_CATEGORY_COLOR[category==='village'?'branch':category]||BUS_CATEGORY_COLOR.unknown;
}
export function busRouteRoofLabel(route){
 const value=String(route??'').trim();
 return value.length<=10&&value.length>0&&!/^\d{7,}$/.test(value)?value:'';
}
// Reference-inspired orthographic bus: front points NORTH (zero map bearing).
// No shadow, badge, or route-specific asset downloads; register each sprite once.
export function topViewBusArt(category,label='',known=true,doc=globalThis.document,flipLabel=false){
 const canvas=doc?.createElement?.('canvas');if(!canvas)return null;
 const width=84,height=168;canvas.width=width;canvas.height=height;
 const g=canvas.getContext?.('2d');if(!g||typeof g.roundRect!=='function')return null;
 const top=5,bottom=163;
 const rr=(x,y,w,h,r,fill,stroke=null)=>{g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill();if(stroke){g.strokeStyle=stroke;g.lineWidth=1.5;g.stroke();}};
 const body=busArtColor(category),glass='#26343b';
 rr(13,top,58,bottom-top,13,body,'rgba(23,38,45,.38)');
 rr(20,top+8,44,bottom-top-16,9,body,'rgba(0,0,0,.12)');
 for(let y=top+27;y<bottom-24;y+=19){rr(15,y,5,14,1.5,glass);rr(64,y,5,14,1.5,glass);}
 // The unknown-heading version has matching end caps instead of implying travel direction.
 const end=(y)=>rr(19,y,46,12,4,glass);
 end(top+10);if(known){
  rr(19,top+3,10,3,1.5,'#fff');rr(55,top+3,10,3,1.5,'#fff');
  rr(22,bottom-7,7,3,1.5,'#9d2929');rr(55,bottom-7,7,3,1.5,'#9d2929');
 }else end(bottom-22);
 // Unobstructed roof: the route number occupies the body length.
 if(label){const available=bottom-top-48;g.save?.();g.translate?.(42,(top+bottom)/2);g.rotate?.(flipLabel?-Math.PI/2:Math.PI/2);
  g.font='bold 44px system-ui, sans-serif';g.textAlign='center';g.textBaseline='middle';
  const size=Math.min(44,44*available/Math.max(1,g.measureText(label).width));g.font='bold '+size+'px system-ui, sans-serif';
  g.fillStyle=category==='airport'||category==='circular'?'#20352c':'#fff';g.fillText(label,0,0,available);g.restore?.();
 }
 const image=g.getImageData(0,0,width,height);return {width,height,data:new Uint8Array(image.data)};
}
// Rotate the shared rail headlight artwork into the north-facing bus coordinate system.
// Symmetric transparent padding retains the original icon centre and physical body size.
export function withBusHeadlights(sprite,category,known=true){
 const {width:w,height:h,data}=sprite,pad=64;
 if(!known){const height=h+pad*2,out=new Uint8Array(w*height*4);out.set(data,pad*w*4);return {width:w,height,data:out};}
 const horizontal=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)horizontal.set(data.subarray((y*w+x)*4,(y*w+x)*4+4),(x*h+h-1-y)*4);
 const front=withTrainHeadlights({width:h,height:w,data:horizontal},'right');
 const lit=front.data;
 const height=h+pad*2,out=new Uint8Array(w*height*4);
 const beam=createTrainBeamSprite('right'),scale=w/96,nose=pad+5;
 for(let y=0;y<nose;y++)for(let x=0;x<w;x++){
  const bx=Math.round((beam.width-1)/2+44+(nose-y)/scale),by=Math.round((beam.height-1)/2+(x-(w-1)/2)/scale);
  if(bx>=0&&bx<beam.width&&by>=0&&by<beam.height){const i=(by*beam.width+bx)*4;out.set(beam.data.subarray(i,i+4),(y*w+x)*4);}
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(x*h+h-1-y)*4;out.set(lit.subarray(i,i+4),((y+pad)*w+x)*4);}
 return {width:w,height,data:out};
}
export function busMapIconProperties(map,route,type='',known=false){
 const category=busArtCategory(route,type),label=busRouteRoofLabel(route);
 const prefix='dj-live-topbus-v4-'+category+'-'+(known?'headed':'neutral');
 const register=(id,text)=>{try{if(map.hasImage?.(id))return id;const art=topViewBusArt(category,text,known);if(!art||!map.addImage)return NEUTRAL_BUS_IMAGE;map.addImage(id,withBusHeadlights(art,category,known),{pixelRatio:4});return id;}catch{return NEUTRAL_BUS_IMAGE;}};
 const busIcon=register(label?prefix+'-'+encodeURIComponent(label):prefix,label);
 return {busIcon,busIconSmall:busIcon};
}
// Geographic bearing from two genuine observations, not camera or interpolation.
export function busObservationHeading(previous,current){
 const prior=previous?.headingKnown===true?{heading:previous.heading,headingKnown:true}:{heading:0,headingKnown:false};
 if(!previous||!current||!(current.at>previous.at))return prior;
 const dx=(current.coord[0]-previous.coord[0])*Math.cos(current.coord[1]*Math.PI/180),dy=current.coord[1]-previous.coord[1];
 const distance=Math.hypot(dx,dy)*111000;
 if(!Number.isFinite(distance)||current.at-previous.at>180000||distance>=3000||distance/((current.at-previous.at)/1000)>35)return {heading:0,headingKnown:false};
 if(distance<15)return prior;
 return {heading:(Math.atan2(dx,dy)*180/Math.PI+360)%360,headingKnown:true};
}
// Keep a movement anchor across short GPS steps; duplicate or out-of-order provider timestamps never replace it.
export function advanceBusObservation(prior,current){
 if(!prior||prior.routeId!==current.routeId)return {...current,heading:0,headingKnown:false};
 if(current.at<=prior.at)return prior;
 const anchor=prior.anchor??{coord:prior.coord,at:prior.at};
 const elapsed=current.at-anchor.at;
 const dx=(current.coord[0]-anchor.coord[0])*Math.cos(current.coord[1]*Math.PI/180),dy=current.coord[1]-anchor.coord[1];
 const distance=Math.hypot(dx,dy)*111000;
 if(elapsed>180000||distance>=3000||distance/(elapsed/1000)>35)return {...current,heading:0,headingKnown:false};
 if(distance<15)return {...current,anchor,heading:prior.heading??0,headingKnown:prior.headingKnown===true};
 return {...current,...busObservationHeading({...anchor,heading:prior.heading,headingKnown:prior.headingKnown},current)};
}
export function updateBusObservations(rows,previous=new Map()){
 const next=new Map();
 for(const b of Array.isArray(rows)?rows:[]){
  const coord=[Number(b.longitude),Number(b.latitude)],at=Date.parse(b.observedAt||b.receivedAt||'');
  if(!b.id||!coord.every(Number.isFinite)||!Number.isFinite(at))continue;
  const id=String(b.id),prior=previous.get(id);
  next.set(id,advanceBusObservation(prior,{coord,at,routeId:String(b.routeId??'')}));
 }
 return next;
}
