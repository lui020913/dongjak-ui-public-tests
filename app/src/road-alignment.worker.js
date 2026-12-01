import {createBusRoadIndex} from './bus-roadside-placement.mjs';
import {alignBusRouteToRoads} from './bus-route-road-alignment.mjs';
self.onmessage=({data:{id,input}})=>{
 try{const [w,e,s,n]=input.bounds||[];const bounds={getWest:()=>w,getEast:()=>e,getSouth:()=>s,getNorth:()=>n};self.postMessage({id,result:alignBusRouteToRoads(input.coordinates,createBusRoadIndex(input.features),bounds)});}
 catch{self.postMessage({id,result:null});}
};
