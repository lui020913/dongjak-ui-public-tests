// A geographic point rendered by the map, not by a screen-space HTML overlay.
export const GPS_SOURCE='dj-ground-gps';
export const GPS_LAYERS=['dj-ground-gps-halo','dj-ground-gps-ring','dj-ground-gps-dot','dj-ground-gps-heading'];
const IMAGE='dj-ground-gps-arrow';
const empty=()=>({type:'FeatureCollection',features:[]});
export function gpsMapFeature(position,heading){
 if(!position||!position.every(Number.isFinite))return empty();
 return {type:'FeatureCollection',features:[{type:'Feature',properties:{heading:Number.isFinite(heading)?((heading%360)+360)%360:0,hasHeading:Number.isFinite(heading)},geometry:{type:'Point',coordinates:position}}]};
}
export function gpsArrowImage(doc){
 const canvas=doc.createElement('canvas');canvas.width=128;canvas.height=128;
 const ctx=canvas.getContext('2d');ctx.scale(2,2);
 ctx.fillStyle='#2183ef';ctx.beginPath();ctx.moveTo(32,2);ctx.lineTo(40,21);ctx.lineTo(32,16);ctx.lineTo(24,21);ctx.closePath();ctx.fill();
 return {width:128,height:128,data:ctx.getImageData(0,0,128,128).data};
}
export function gpsMapLayers(){
 const circle=(id,radius,color,opacity=1,stroke=0)=>({id,type:'circle',source:GPS_SOURCE,paint:{'circle-radius':radius,'circle-color':color,'circle-opacity':opacity,'circle-stroke-width':stroke,'circle-stroke-color':'#fff','circle-pitch-alignment':'map','circle-pitch-scale':'map'}});
 return [
  circle(GPS_LAYERS[0],19,'#2877ea',.12),
  circle(GPS_LAYERS[1],14,'#2877ea',.23),
  circle(GPS_LAYERS[2],7,'#2877ea',1,3),
  {id:GPS_LAYERS[3],type:'symbol',source:GPS_SOURCE,filter:['==',['get','hasHeading'],true],layout:{'icon-image':IMAGE,'icon-size':1,'icon-anchor':'center','icon-rotate':['get','heading'],'icon-pitch-alignment':'map','icon-rotation-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true}}
 ];
}
export function createGroundGpsRenderer(map,doc){
 let data=empty(),key='',image=null;
 function ensure(){
  if(!data.features.length&&!map.getSource(GPS_SOURCE))return false;
  if(!map.isStyleLoaded()&&!map.getSource(GPS_SOURCE))return false;
  if(!map.getSource(GPS_SOURCE))map.addSource(GPS_SOURCE,{type:'geojson',data});
  if(!map.hasImage(IMAGE)){image??=gpsArrowImage(doc);map.addImage(IMAGE,image,{pixelRatio:2});}
  for(const layer of gpsMapLayers())if(!map.getLayer(layer.id))map.addLayer(layer);
  return true;
 }
 function restore(){
  if(!data.features.length)return;
  if(!map.getSource(GPS_SOURCE)||GPS_LAYERS.some(id=>!map.getLayer(id))||!map.hasImage(IMAGE)){
   if(ensure())map.getSource(GPS_SOURCE).setData(data);
  }
 }
 map.on('style.load',restore);map.on('idle',restore);
 function set(position,heading){
  const next=gpsMapFeature(position,heading),nextKey=JSON.stringify(next);
  if(nextKey===key){restore();return;}
  key=nextKey;data=next;
  if(ensure())map.getSource(GPS_SOURCE).setData(data);
 }
 return {set,clear:()=>set(null,NaN)};
}
