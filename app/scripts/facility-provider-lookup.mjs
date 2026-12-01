// Operator-only, one explicit live search; no database, cache, or provider-data export.
import {pathToFileURL} from 'node:url';
export function providerRequest(provider,query,env={}){
 const q=String(query||'').trim();
 if(q.length<2||q.length>100)throw new Error('Enter one search term (2–100 characters).');
 let url,headers;
 if(provider==='naver'){
   const hubId=env.NAVER_HUB_CLIENT_ID,hubSecret=env.NAVER_HUB_CLIENT_SECRET;
   const legacyId=env.NAVER_CLIENT_ID||env.NAVER_SEARCH_CLIENT_ID,legacySecret=env.NAVER_CLIENT_SECRET||env.NAVER_SEARCH_CLIENT_SECRET;
   if(hubId&&hubSecret){
     url=new URL('https://naverapihub.apigw.ntruss.com/search/v1/local');
     headers={'X-NCP-APIGW-API-KEY-ID':hubId,'X-NCP-APIGW-API-KEY':hubSecret};
     url.searchParams.set('format','json');
   }else if(legacyId&&legacySecret){
     url=new URL('https://openapi.naver.com/v1/search/local.json');
     headers={'X-Naver-Client-Id':legacyId,'X-Naver-Client-Secret':legacySecret};
   }else return null;
   url.searchParams.set('query',q);url.searchParams.set('display','5');url.searchParams.set('start','1');
 }else if(provider==='kakao'){
   const key=env.KAKAO_LOCAL_REST_API_KEY||env.KAKAO_REST_API_KEY;
   if(!key)return null;
   url=new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
   headers={Authorization:'KakaoAK '+key};
   url.searchParams.set('query',q);url.searchParams.set('size','5');
 }else throw new Error('Unknown provider.');
 return {url,headers:{...headers,Accept:'application/json'}};
}
export async function lookup(provider,query,{env=process.env,fetcher=fetch}={}){
 const request=providerRequest(provider,query,env);
 if(!request)return {provider,status:'not_configured'};
 try{
   const response=await fetcher(request.url,{headers:request.headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!response.ok)return {provider,status:'http_error',httpStatus:response.status};
   const body=await response.json(),items=provider==='naver'?body.items:body.documents;
   if(!Array.isArray(items))return {provider,status:'invalid_response'};
   return {provider,status:'ok',items};
 }catch{return {provider,status:'request_failed'};}
}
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
 const result=await lookup(provider,terms[0]);render(result);
 if(result.status!=='ok')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
