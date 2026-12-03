import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeHistory,resolveConversation,routeRequest,closestRequest,validModel,generateGroundedAnswer,conversationScope,greetingAnswer} from '../supabase/functions/dongjak-safety-ai/conversation.mjs';
const turn={query:'상도역 근처 사고다발지역',answer:'등록 자료를 찾았습니다.',topic:'상도역 근처 사고다발지역',resultIds:['a','b']};
const evidence=[{id:'a',title:'공식 자료 A',description:'2025년 등록 통계',sourceName:'공식 자료',longitude:126.95,latitude:37.50},{id:'b',title:'공식 자료 B',description:'보호구역 지정 기록'}];
const answer=(data,finishReason='STOP')=>({ok:true,json:async()=>({candidates:[{finishReason,content:{parts:[{text:JSON.stringify(data)}]}}]})});
const options={key:'test-key',model:'gemini-test-flash',query:'그중 자세히 알려줘',history:[turn],results:evidence,mode:'adult'};
test('twenty most recent turns within context budget; malformed and oversized fields are bounded',()=>{
 const history=normalizeHistory([null,...Array.from({length:6},(_,i)=>({query:'q'+i+'x'.repeat(500),answer:'a'.repeat(900),topic:'b'.repeat(300),resultIds:Array(9).fill('c'.repeat(100))}))]);
 assert.equal(history.length,6);assert.match(history[0].query,/^q0/);assert.equal(history[0].query.length,220);assert.equal(history[0].answer.length,900);assert.equal(history[0].topic.length,220);assert.equal(history[0].resultIds.length,7);assert.equal(history[0].resultIds[0].length,64);assert.deepEqual(normalizeHistory({}),[]);
});
test('follow-up reuses topic and previously returned result identities; new topic starts clean',()=>{
 const h=normalizeHistory([turn]);
 assert.deepEqual(resolveConversation('그중 가장 가까운 곳은?',h),{topic:turn.topic,followup:true,lookupQuery:turn.topic,previousIds:['a','b']});
 assert.equal(resolveConversation('거기까지 길찾기 해줘',h).lookupQuery,turn.topic);assert.equal(routeRequest('거기까지 길찾기 해줘'),true);assert.equal(closestRequest('그중 가장 가까운 곳은?'),true);
 assert.deepEqual(resolveConversation('노인 보호구역',h).previousIds,[]);assert.equal(resolveConversation('그럼 노인 보호구역은?',h).lookupQuery,'그럼 노인 보호구역은?');
 assert.equal(resolveConversation('그중 가까운 곳은?',[]).followup,false);
});
test('Gemini request contains bounded prior turns, public evidence, no account id or coordinates; returns only original evidence objects',async()=>{
 let called=0;
 const result=await generateGroundedAnswer({...options,fetcher:async(url,request)=>{
  called++;assert.match(url,/^https:\/\/generativelanguage.googleapis.com\/v1beta\/models\/gemini-test-flash:generateContent$/);assert.equal(request.headers['x-goog-api-key'],'test-key');
  const body=JSON.parse(request.body),input=JSON.parse(body.contents[0].parts[0].text);
  assert.equal(input.previousConversation[0].query,turn.query);assert.equal(input.evidence[0].title,evidence[0].title);assert.equal(input.evidence[0].longitude,undefined);assert.equal(input.userId,undefined);assert.equal(body.generationConfig.maxOutputTokens,2048);assert.match(body.systemInstruction.parts[0].text,/현재 evidence/);
  return answer({answer:'공식 자료 B를 확인할 수 있습니다.',evidenceNumbers:[2,2]});
 }});
 assert.equal(called,1);assert.equal(result.results.length,1);assert.equal(result.results[0],evidence[1]);
});
test('invalid, invented, incomplete or unavailable provider responses fail closed',async()=>{
 for(const response of [answer({answer:'가짜 근거',evidenceNumbers:[99]}),answer({answer:'가짜 근거',evidenceNumbers:[]}),answer({answer:'내용',evidenceNumbers:[1]},'MAX_TOKENS'),{ok:false},{ok:true,json:async()=>({candidates:[]})}])assert.equal(await generateGroundedAnswer({...options,fetcher:async()=>response}),null);
 assert.equal(await generateGroundedAnswer({...options,fetcher:async()=>{throw Error('offline');}}),null);
 assert.equal(validModel('../bad'),false);assert.equal(validModel('gemini-test-flash'),true);
 for(const changes of [{key:''},{model:'https://example.com'},{results:[]}])assert.equal(await generateGroundedAnswer({...options,...changes,fetcher:()=>{assert.fail('provider must not be called');}}),null);
});

test('greetings and general safety questions do not require fabricated local evidence',async()=>{
 assert.equal(conversationScope('안녕'),'greeting');assert.match(greetingAnswer('안녕'),/안녕하세요/);assert.equal(conversationScope('노인 보호구역'),'local');assert.equal(conversationScope('야간 보행 주의사항'),'general');
 const turns=Array.from({length:25},(_,i)=>({query:'q'+i,answer:'a',topic:'t',resultIds:[]}));const h=normalizeHistory(turns);assert.equal(h.length,20);assert.equal(h[0].query,'q5');
 const result=await generateGroundedAnswer({...options,scope:'general',results:[],fetcher:async()=>answer({answer:'밝은 길을 이용하세요.',evidenceNumbers:[]})});assert.equal(result.answer,'밝은 길을 이용하세요.');assert.deepEqual(result.results,[]);
});
