import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {allowMovingBuildingLoad,createBuildingStageScheduler,BUILDING_MOVING_START_MS,BUILDING_STAGE_GAP_MS,prepareBuildingChunks} from '../src/progressive-building-stream.mjs';
import {NATIVE_BUILDING_STAGE_MS,NATIVE_BUILDING_STAGES} from '../src/native-building-stream.mjs';
test('normal mobile profile streams during pan, economy still defers detailed publication',()=>{
 assert.equal(allowMovingBuildingLoad({phone:true,moving:true,economy:false}),true);
 assert.equal(allowMovingBuildingLoad({phone:true,moving:true,economy:true}),false);
 assert.equal(allowMovingBuildingLoad({phone:true,moving:false,economy:true}),true);
 assert.equal(allowMovingBuildingLoad({phone:false,moving:true,economy:true}),true);
});
test('continuous movement cannot starve the first visible building pass',()=>{
 let nextId=0,now=0,runs=0;const tasks=new Map();
 const scheduler=createBuildingStageScheduler(()=>runs++,{schedule:(fn,delay)=>{tasks.set(++nextId,{fn,at:now+delay});return nextId;},cancel:id=>tasks.delete(id)});
 const advance=ms=>{now+=ms;for(const [id,t] of [...tasks])if(t.at<=now){tasks.delete(id);t.fn();}};
 for(let i=0;i<4;i++){scheduler.request(BUILDING_MOVING_START_MS);advance(8);}
 assert.equal(now,32);assert.equal(runs,1);
 scheduler.request(BUILDING_STAGE_GAP_MS);const old=[...tasks.values()][0].fn;scheduler.cancel();scheduler.request(BUILDING_MOVING_START_MS);old();assert.equal(runs,1);advance(32);assert.equal(runs,2);assert.equal(tasks.size,0);
});
test('moving preparation preserves feature order and cancels when viewport leaves sheet',async()=>{
 let visible=true;const values=[1,2,3,4];
 assert.deepEqual(await prepareBuildingChunks(values,x=>x,{batch:2,canContinue:()=>visible,yieldFrame:async()=>{}}),values);
 assert.equal(await prepareBuildingChunks(values,x=>x,{batch:2,canContinue:()=>visible,yieldFrame:async()=>{visible=false;}}),null);
});
test('native building stages remain lossless and sequential with shorter stage pacing',()=>{
 assert.equal(NATIVE_BUILDING_STAGES,5);assert.equal(NATIVE_BUILDING_STAGE_MS,16);
});
test('main has no movement-end blocking wait and preserves single sheet ownership guard',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 assert.doesNotMatch(main,/while\(djPhone&&map\.isMoving/);
 assert.match(main,/map\.on\('move',\(\)=>\{if\(djPhone\)\{void prefetchMovingBuilding\(\);scheduleBuildingLoad\(\);\}\}\)/);
 assert.match(main,/if\(buildingHandoff.pending&&map.loaded\(\)\)syncBuildingSheetOwnership\(true\)/);
 assert.match(main,/const sheet=next\(\);/);
 assert.match(main,/await waitForBuildingSource/);
});
