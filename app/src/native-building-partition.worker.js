import {exactOwnedBuffer} from './idle-resource-release.mjs';
import {partitionBuildingTile} from '../server/district-road-tile.mjs';
self.onmessage=({data:{id,input,count}})=>{
 try{
  const parts=partitionBuildingTile(new Uint8Array(input),count).map(exactOwnedBuffer);
  self.postMessage({id,parts},parts);
 }catch(error){self.postMessage({id,error:String(error?.message||error)});}
};
