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
export async function lookup(provider,query,{env={},fetcher=fetch}={}){
 const request=providerRequest(provider,query,env);
 if(!request)return {provider,status:'not_configured'};
 try{
   const response=await fetcher(request.url,{headers:request.headers,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!response.ok)return {provider,status:'http_error',httpStatus:response.status};
   const body=await response.json(),items=provider==='naver'?body.items:body.documents;
   if(!Array.isArray(items))return {provider,status:'invalid_response'};
   return {provider,status:'ok',items};
 }catch{return {provider,status:'request_failed'};}
}
