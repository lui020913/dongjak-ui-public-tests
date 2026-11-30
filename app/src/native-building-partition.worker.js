import {partitionBuildingTile} from '../server/district-road-tile.mjs';
self.onmessage=({data:{id,input,count}})=>{
 try{
  const parts=partitionBuildingTile(new Uint8Array(input),count).map(p=>p.buffer.slice(p.byteOffset,p.byteOffset+p.byteLength));
  self.postMessage({id,parts},parts);
 }catch(error){self.postMessage({id,error:String(error?.message||error)});}
};
