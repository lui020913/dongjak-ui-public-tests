// Opt-in device measurement: no animation timer, GPU wrappers or repaint requests.
export function createGestureFpsMeter({now=()=>performance.now(),limit=32}={}){
 let current=null;const samples=[];
 const start=()=>{current={started:now(),last:null,frames:0,slow:0,intervals:0,maxMs:0,hist:new Uint32Array(1001)};};
 const frame=()=>{if(!current)return;const t=now();current.frames++;if(current.last!==null){const ms=Math.max(0,t-current.last);current.intervals++;if(ms>1000/45)current.slow++;current.maxMs=Math.max(current.maxMs,ms);current.hist[Math.min(1000,Math.ceil(ms))]++;}current.last=t;};
 const end=()=>{if(!current)return null;const c=current;current=null;const elapsed=Math.max(0,now()-c.started);if(elapsed<100||c.frames<1)return null;let p95=null,seen=0;for(let i=0;i<c.hist.length&&c.intervals;i++){seen+=c.hist[i];if(seen>=Math.ceil(c.intervals*.95)){p95=i;break;}}const row={elapsedMs:Math.round(elapsed),frames:c.frames,fps:+(c.frames*1000/elapsed).toFixed(2),p95Ms:p95,maxMs:+c.maxMs.toFixed(2),over22msPct:c.intervals?+(100*c.slow/c.intervals).toFixed(1):null};samples.push(row);if(samples.length>limit)samples.shift();return row;};
 return {start,frame,end,cancel(){current=null;},reset(){current=null;samples.length=0;},history:()=>samples.slice()};
}
export function installGestureFpsDiagnostics(map,{search=globalThis.location?.search||'',doc=globalThis.document,now=()=>performance.now()}={}){
 if(new URLSearchParams(search).get('gesture-fps')!=='1'||!doc)return null;
 const meter=createGestureFpsMeter({now}),start=()=>{if(!doc.hidden)meter.start();},frame=()=>{if(!doc.hidden&&map.isMoving?.())meter.frame();},end=()=>{if(!doc.hidden)meter.end();},visibility=()=>{if(doc.hidden)meter.cancel();};
 map.on('movestart',start);map.on('render',frame);map.on('moveend',end);doc.addEventListener('visibilitychange',visibility);
 const button=doc.createElement('button');button.type='button';button.textContent='이동 FPS';Object.assign(button.style,{position:'fixed',top:'max(150px, calc(env(safe-area-inset-top) + 120px))',right:'10px',zIndex:'29000',padding:'8px',background:'#fff',color:'#15483b',border:'1px solid #82978e',borderRadius:'8px',fontSize:'12px'});
 const panel=doc.createElement('section');panel.hidden=true;Object.assign(panel.style,{position:'fixed',top:'max(185px, calc(env(safe-area-inset-top) + 155px))',right:'10px',zIndex:'29000',padding:'10px',background:'#fff',color:'#15483b',border:'1px solid #82978e',borderRadius:'8px',maxWidth:'calc(100vw - 20px)'});
 const details=doc.createElement('pre'),reset=doc.createElement('button'),close=doc.createElement('button');reset.type=close.type='button';reset.textContent='초기화';close.textContent='닫기';
 const show=()=>{const rows=meter.history();details.textContent=rows.slice(-8).map((r,i)=>String(i+1)+' · '+r.fps+' FPS / P95 '+(r.p95Ms===1000?'≥1000':r.p95Ms??'-')+'ms / '+r.elapsedMs+'ms').join('\n')||'지도를 이동한 후 다시 확인하세요.';};
 button.onclick=()=>{show();panel.hidden=!panel.hidden;};close.onclick=()=>{panel.hidden=true;};reset.onclick=()=>{meter.reset();show();};panel.append(details,reset,close);doc.body.append(button,panel);
 const destroy=()=>{map.off('movestart',start);map.off('render',frame);map.off('moveend',end);map.off('remove',destroy);doc.removeEventListener('visibilitychange',visibility);meter.cancel();button.remove();panel.remove();};
 map.on('remove',destroy);return {history:meter.history,reset:meter.reset,destroy};
}
