// Authenticated, fixed-query operator smoke test. Not a public search proxy.
import {lookup} from '../lib/facility-provider-lookup.mjs';
const respond=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function sameSecret(a,b){
 if(typeof a!=='string'||typeof b!=='string'||b.length<32||a.length>256||b.length>256)return false;
 const enc=new TextEncoder();
 const [x,y]=await Promise.all([crypto.subtle.digest('SHA-256',enc.encode(a)),crypto.subtle.digest('SHA-256',enc.encode(b))]);
 const xx=new Uint8Array(x),yy=new Uint8Array(y);let diff=0;for(let i=0;i<xx.length;i++)diff|=xx[i]^yy[i];return diff===0;
}
export async function probeNaver({request,env,fetcher=fetch}){
 if(request.method!=='POST')return respond({status:'method_not_allowed'},405);
 if(!await sameSecret(request.headers.get('Authorization')?.replace(/^Bearer /,''),env.FACILITY_PROVIDER_TEST_TOKEN))return respond({status:'unauthorized'},401);
 if(!env.NAVER_HUB_CLIENT_ID||!env.NAVER_HUB_CLIENT_SECRET)return respond({provider:'naver',status:'not_configured'},503);
 const result=await lookup('naver','동작구 찬솔약국',{env:{NAVER_HUB_CLIENT_ID:env.NAVER_HUB_CLIENT_ID,NAVER_HUB_CLIENT_SECRET:env.NAVER_HUB_CLIENT_SECRET},fetcher});
 // Never output the provider results, key values, error body, or upstream URL.
 if(result.status!=='ok')return respond({provider:'naver',status:result.status,...(result.httpStatus?{upstreamStatus:result.httpStatus}:{})},502);
 return respond({provider:'naver',status:'ok',authenticated:true,validResponse:true});
}
export async function onRequestPost(context){return probeNaver(context);}
