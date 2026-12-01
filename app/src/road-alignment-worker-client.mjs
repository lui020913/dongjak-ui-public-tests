// Explicit opt-in experiment. No worker is allocated in the production default.
export function createRoadAlignmentWorker({makeWorker=()=>new Worker(new URL('./road-alignment.worker.js',import.meta.url),{type:'module'}),timeoutMs=15000}={}){
 let worker=null,pending=null,serial=0,disabled=false;
 function finish(value){if(!pending)return;const p=pending;pending=null;clearTimeout(p.timer);p.resolve(value);}
 function fail(){disabled=true;worker?.terminate();worker=null;finish(null);}
 function cancel(){if(worker){worker.terminate();worker=null;}finish(null);}
 function run(input){
   if(disabled||pending)return Promise.resolve(null);
   try{if(!worker){worker=makeWorker();worker.onmessage=e=>{if(pending&&e.data?.id===pending.id)finish(e.data.result??null);};worker.onerror=fail;worker.onmessageerror=fail;}}
   catch{fail();return Promise.resolve(null);}
   return new Promise(resolve=>{const id=++serial;pending={id,resolve,timer:setTimeout(fail,timeoutMs)};try{worker.postMessage({id,input});}catch{fail();}});
 }
 return {run,cancel,destroy(){disabled=true;cancel();}};
}
