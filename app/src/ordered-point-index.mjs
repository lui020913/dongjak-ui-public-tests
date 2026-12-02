// Conservative, ordered point query over immutable bounding boxes.
 // Null means the caller must use its original full scan. No feature is dropped
 // for invalid coordinates, extreme extents, or a bounded index budget.
export function createOrderedPointIndex(entries,bounds,cellX,cellY,{minEntries=64,maxReferences=50000}={}){
 if(entries.length<minEntries||!(cellX>0&&cellY>0))return null;
 const grid=new Map();let refs=0;
 for(let i=0;i<entries.length;i++){
  const b=bounds(entries[i]);if(!b||!b.every(Number.isFinite))return null;
  const [w,s,e,n]=[Math.floor(b[0]/cellX),Math.floor(b[1]/cellY),Math.floor(b[2]/cellX),Math.floor(b[3]/cellY)];
  if(![w,s,e,n].every(Number.isSafeInteger)||w>e||s>n)return null;
  const count=(e-w+1)*(n-s+1);
  if(!Number.isSafeInteger(count)||refs+count>maxReferences)return null;
  refs+=count;
  for(let x=w;x<=e;x++)for(let y=s;y<=n;y++){
   const key=x+','+y;let bucket=grid.get(key);if(!bucket)grid.set(key,bucket=[]);bucket.push(i);
  }
 }
 const empty=Object.freeze([]);
 return p=>{
  const x=Math.floor(p?.[0]/cellX),y=Math.floor(p?.[1]/cellY);
  return Number.isSafeInteger(x)&&Number.isSafeInteger(y)?grid.get(x+','+y)||empty:null;
 };
}
