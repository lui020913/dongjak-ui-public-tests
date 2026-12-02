import {installRenderWorkProbe} from './render-work-probe.mjs';
// Phone release defaults to the verified optimized modes; explicit query overrides allow comparison.
export function renderLabFlags(search='',{production=false}={}){
 const params=new URLSearchParams(search),requested=params.get('render-lab'),observe=params.get('render-work')==='1';
 if(requested===null)return {enabled:observe,idle:production,vehicles:production,terrain:production,buildings:production};
 const modes=new Set((requested||'').split(','));
 const on=key=>modes.has('all')||modes.has(key);
 return {enabled:['idle','vehicles','terrain','buildings'].some(on)||modes.has('baseline'),idle:on('idle'),vehicles:on('vehicles'),terrain:on('terrain'),buildings:on('buildings')};
}
export function wantTerrain({flatExperiment,pitch,pitching=false}){
 return !flatExperiment||pitching||Math.abs(Number(pitch)||0)>.001;
}
export function installRenderLabDiagnostics(map,app,flags,{doc=document,now=()=>performance.now()}={}){
 if(!flags.enabled)return null;
 const probe=installRenderWorkProbe(map);
 let start=now(),frames=0,still=0,moving=0,vehicles=0,sourceWrites=0,calculations=0;
 const snapshot=()=>({seconds:Math.round((now()-start)/100)/10,frames,still,moving,vehicleFrames:vehicles,vehicleSourceWrites:sourceWrites,vehicleCalculations:calculations,terrain:!!map.getTerrain?.(),pitch:map.getPitch?.(),dpr:map.getPixelRatio?.(),buildingMode:app.dataset.djNativeBuildingStream,flags,work:probe.snapshot()});
 const reset=()=>{start=now();frames=still=moving=vehicles=sourceWrites=calculations=0;probe.reset();};
 map.on('render',()=>{frames++;if(map.isMoving?.())moving++;else still++;});
 map.on('dongjak:lab-vehicle-frame',()=>vehicles++);
 map.on('dongjak:lab-vehicle-write',()=>sourceWrites++);
 map.on('dongjak:lab-vehicle-calculate',()=>calculations++);
 const button=doc.createElement('button');button.type='button';button.textContent='렌더 진단';
 Object.assign(button.style,{position:'fixed',top:'max(86px, calc(env(safe-area-inset-top) + 56px))',right:'10px',zIndex:'29000',padding:'6px 10px',background:'#fff',color:'#15483b',border:'1px solid #82978e',borderRadius:'9px',fontSize:'12px'});
 const panel=doc.createElement('section');panel.hidden=true;Object.assign(panel.style,{position:'fixed',top:'max(122px, calc(env(safe-area-inset-top) + 92px))',right:'10px',zIndex:'29000',padding:'12px',background:'#fff',color:'#152b24',border:'1px solid #82978e',borderRadius:'10px',maxWidth:'calc(100vw - 20px)',fontSize:'12px',whiteSpace:'pre-wrap'});
 const details=doc.createElement('div'),refresh=doc.createElement('button'),clear=doc.createElement('button'),close=doc.createElement('button');
 refresh.textContent='측정값 확인';clear.textContent='측정 시작/초기화';close.textContent='닫기';
 for(const b of [refresh,clear,close]){b.type='button';b.style.margin='7px 4px 0 0';}
 const show=()=>{const v=snapshot();details.textContent='측정 '+v.seconds+'초\n지도 전체 '+v.frames+'프레임 · 정지 '+v.still+' · 이동 '+v.moving+'\n차량 계산 '+v.vehicleCalculations+' · 별도 캔버스 '+v.vehicleFrames+'\n차량 지도 소스 갱신 '+v.vehicleSourceWrites+'\n지형 '+(v.terrain?'ON':'OFF')+' · DPR '+v.dpr+' · 기울기 '+v.pitch+'\n건물 '+(v.buildingMode||'-')+'\nWebGL draw '+((v.work.counts['gl.drawArrays']||0)+(v.work.counts['gl.drawElements']||0)+(v.work.counts['gl.drawArraysInstanced']||0)+(v.work.counts['gl.drawElementsInstanced']||0))+' · context '+(v.work.glObserved?'ON':'unavailable')+'\n'+JSON.stringify(v.work.counts)+'\n'+JSON.stringify(v.work.sources);};
 refresh.onclick=show;clear.onclick=()=>{reset();panel.hidden=true;};close.onclick=()=>{panel.hidden=true;};button.onclick=()=>{show();panel.hidden=!panel.hidden;};
 const checkpoints=[];
 const checkpoint=()=>{const v=snapshot();checkpoints.push(v);if(checkpoints.length>32)checkpoints.shift();return v;};
 const save=doc.createElement('button');save.type='button';save.textContent='측정 기록';save.style.margin='7px 4px 0 0';save.onclick=()=>{checkpoint();show();details.textContent+='\n기록 '+checkpoints.length+'개 (최대 32개)';};
 let exportArea=null;
 const exportButton=doc.createElement('button');exportButton.type='button';exportButton.textContent='기록 복사';exportButton.onclick=async()=>{const report=JSON.stringify({checkpoints,current:snapshot()},null,2);try{await globalThis.navigator.clipboard.writeText(report);exportButton.textContent='복사 완료';}catch{if(!exportArea){exportArea=doc.createElement('textarea');exportArea.readOnly=true;exportArea.style.width='100%';panel.append(exportArea);}exportArea.value=report;exportArea.select();}};
 panel.style.maxHeight='min(60vh, 460px)';panel.style.overflow='auto';
 panel.append(details,refresh,clear,close,save,exportButton);doc.body.append(button,panel);
 return {snapshot,reset,checkpoint,history:()=>checkpoints.slice()};
}

// Detach terrain only in the enabled flat-map mode; pitched views restore it.
export function disableLabTerrain(map,flags){
 if(!flags?.terrain||wantTerrain({flatExperiment:true,pitch:map.getPitch?.()}))return false;
 try{map.setTerrain(null);return true;}catch{return false;}
}
