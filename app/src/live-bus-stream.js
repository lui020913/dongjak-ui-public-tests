import {cellKey} from './transit-stream-grid.mjs';
// Same spatial-cell convention as the transport map. The feed is indexed only on receipt.
export function indexBusCells(rows=[]){
 const cells=new Map(),byId=new Map();
 for(const b of rows){const p=[Number(b.longitude),Number(b.latitude)];if(!b.id||!p.every(Number.isFinite))continue;const id=String(b.id),key=cellKey(...p);byId.set(id,b);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(b);}
 return {cells,byId};
}
export function busesInViewport(index,bounds,selected){
 if(!index)return [];
 const w=bounds?.getWest?.(),e=bounds?.getEast?.(),s=bounds?.getSouth?.(),n=bounds?.getNorth?.();
 if(![w,e,s,n].every(Number.isFinite)||e<w||n<s)return [...index.byId.values()];
 const dx=Math.max(.004,(e-w)*.3),dy=Math.max(.003,(n-s)*.3);
 const [a,b]=cellKey(w-dx,s-dy).split('_').map(Number),[c,d]=cellKey(e+dx,n+dy).split('_').map(Number);
 const out=new Map();
 if((c-a+1)*(d-b+1)>400)return [...index.byId.values()];
 for(let x=a;x<=c;x++)for(let y=b;y<=d;y++)for(const row of index.cells.get(x+'_'+y)||[]){if(Number(row.longitude)>=w-dx&&Number(row.longitude)<=e+dx&&Number(row.latitude)>=s-dy&&Number(row.latitude)<=n+dy)out.set(String(row.id),row);}
 if(selected&&index.byId.has(String(selected)))out.set(String(selected),index.byId.get(String(selected)));
 return [...out.values()];
}
