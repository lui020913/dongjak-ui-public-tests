// Operator-only, one explicit live search; no database, cache, or provider-data export.
import {pathToFileURL} from 'node:url';
import {lookup} from '../functions/lib/facility-provider-lookup.mjs';
export {providerRequest,lookup} from '../functions/lib/facility-provider-lookup.mjs';
function render(result){
 console.log('\n'+(result.provider==='naver'?'NAVER 검색 결과':'카카오맵 검색 결과'));
 if(result.status!=='ok'){console.log(result.status,result.httpStatus||'');return;}
 // Provider lists remain independent, in upstream order. No merge/ranking/scoring.
 for(const item of result.items){
   const fields=result.provider==='naver'?[item.title,item.roadAddress||item.address,item.link]:[item.place_name,item.road_address_name||item.address_name,item.place_url];
   console.log(fields.map(x=>String(x||'').replace(/<\/?b>/gi,'').replace(/[\u0000-\u001f\u007f]/g,' ')).join(' | '));
 }
}
async function main(){
 const [provider,...terms]=process.argv.slice(2);
 if(!['naver','kakao'].includes(provider)||terms.length!==1||!process.stdin.isTTY||!process.stdout.isTTY){
   console.error('Run interactively: node scripts/facility-provider-lookup.mjs naver "동작구 찬솔약국" (or kakao).');
   process.exitCode=2;return;
 }
 const result=await lookup(provider,terms[0],{env:process.env});render(result);
 if(result.status!=='ok')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
