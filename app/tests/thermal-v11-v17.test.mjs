import test from 'node:test';import assert from 'node:assert/strict';
import {markerOcclusionContext,applyMarkerPresentation} from '../src/map-marker-occlusion.js';
import {streamFeatureDiff} from '../src/map-stream-arrivals.mjs';
import {installRenderWorkProbe} from '../src/render-work-probe.mjs';
test('marker batch shares map and obstacle measurements; unchanged presentation never writes',()=>{
 let reads=0,queries=0,writes=0;
 const rect={left:5,top:10,right:395,bottom:854,width:390,height:844},node={getBoundingClientRect(){reads++;return rect;}};
 const context=markerOcclusionContext({getContainer:()=>node},{querySelector(){queries++;return node;}},()=>({display:'block'}));
 assert.equal(reads,9);assert.equal(queries,8);assert.equal(context.obstacles.length,8);
 const values={},classes=new Set(),el={style:new Proxy(values,{set(o,k,v){writes++;o[k]=v;return true;}}),classList:{contains:k=>classes.has(k),toggle(k,on){writes++;if(on)classes.add(k);else classes.delete(k);}}};
 applyMarkerPresentation(el,true,{compact:true});assert.equal(writes,3);
 for(let i=0;i<100;i++)applyMarkerPresentation(el,true,{compact:true});assert.equal(writes,3);
 applyMarkerPresentation(el,false,{compact:false});assert.equal(writes,6);
});
test('shared geometry identity skips serialization but changed content still publishes',()=>{
 let serialized=0;const geometry={type:'Point',coordinates:[1,2],toJSON(){serialized++;return {type:this.type,coordinates:this.coordinates};}};
 const a={id:1,geometry,properties:{name:'A'}};
 assert.deepEqual(streamFeatureDiff([a],[{...a,properties:{name:'A'}}]),{remove:[],add:[],update:[]});assert.equal(serialized,0);
 const next={...a,geometry:{type:'Point',coordinates:[2,3]},properties:{name:'B'}};
 assert.deepEqual(streamFeatureDiff([a],[next]).update,[{id:1,newGeometry:next.geometry,removeAllProperties:true,addOrUpdateProperties:[{key:'name',value:'B'}]}]);assert.equal(serialized,1);
});
test('explicit probe preserves return values and receiver, bounds source names, restores methods',()=>{
 const listeners=new Map(),gl={drawElements(){assert.equal(this,gl);return 7;}};
 const original=gl.drawElements;const map={painter:{context:{gl}},on(k,f){listeners.set(k,f);},off(k,f){if(listeners.get(k)===f)listeners.delete(k);},triggerRepaint(){return this;}};
 const probe=installRenderWorkProbe(map);assert.equal(gl.drawElements(),7);assert.equal(map.triggerRepaint(),map);
 for(let i=0;i<100;i++)listeners.get('sourcedata')({sourceId:'s'+i});
 const v=probe.snapshot();assert.equal(v.counts['gl.drawElements'],1);assert.equal(v.counts['map.triggerRepaint'],1);assert.equal(Object.keys(v.sources).length,32);assert.equal(v.counts.otherSourceEvents,68);
 probe.reset();assert.deepEqual(probe.snapshot().counts,{});probe.destroy();assert.equal(gl.drawElements,original);assert.equal(listeners.size,0);
});
