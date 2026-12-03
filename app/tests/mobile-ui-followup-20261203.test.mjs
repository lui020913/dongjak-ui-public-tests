import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bridgeSampleGaps,roadEndpointTransitions} from '../src/pri-road-transitions.mjs';
import {scopedCompositeFeatures} from '../src/pri-scope-data.mjs';
import {MOBILE_DOCK_PATHS} from '../src/v910-request-completion.js';
import {mountCommunityPostEditor} from '../src/community-post-edit.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const x=126.95,y=37.5;
const row=(id,start,end,score,extra={})=>({type:'Feature',geometry:{type:'LineString',coordinates:[[x+start/88200,y],[x+end/88200,y]]},properties:{segmentId:id,name:'상도로',networkKind:'vehicle_network',boundaryScope:'fully_inside',evaluated:score!==null,score,displayScore:score??0,...extra}});
const fc=(...features)=>({type:'FeatureCollection',features});
test('six-factor rendering connects same-way evaluated and unknown sampling gaps and keeps original risk data',()=>{
 const input=fc(row('1_0',0,22,20),row('1_1',25,47,null),row('1_2',50,72,90),row('1_3',75,97,null),row('1_4',100,122,null));const snapshot=JSON.stringify(input);
 const bridges=bridgeSampleGaps(input).features.filter(f=>f.properties.renderConnector);assert.equal(bridges.length,4);assert.ok(bridges.every(f=>f.properties.score===null&&f.properties.evaluated===false&&f.properties.lengthM===0));
 const result=roadEndpointTransitions(input,{continuousSix:true});assert.equal(JSON.stringify(input),snapshot);
 const grey=result.features.filter(f=>f.properties.segmentId==='1_1');assert.ok(grey.length>8);assert.ok(grey.every(f=>f.properties.score===null&&!f.properties.evaluated));assert.ok(new Set(grey.map(f=>f.properties.renderColor)).size>5);assert.ok(grey.some(f=>f.properties.renderColor==='#B9C3C2'));assert.ok(result.features.some(f=>f.properties.renderConnector&&f.properties.renderColor==='#B9C3C2'));
 assert.deepEqual(roadEndpointTransitions(input),input);
});
test('never bridges separate ways, boundary-clipped samples, duplicate indices, missing or long gaps',()=>{
 for(const input of [fc(row('1_0',0,22,10),row('2_1',25,47,90)),fc(row('1_0',0,22,10),row('1_2',25,47,90)),fc(row('1_0',0,22,10),row('1_1',26,47,90)),fc(row('1_0',0,22,10),row('1_1',25,47,90,{boundaryScope:'crossing'})),fc(row('1_0',0,22,10),row('1_1',25,47,90),row('1_1',25,47,90))])assert.equal(bridgeSampleGaps(input).features.length,input.features.length);
});
test('real scoped roads have short connectors; original IDs, unknown scores and geometry remain unchanged',()=>{
 const geo=JSON.parse(read('public/data/protection-zone/sangdo1_policy_gap_2factor_adminscope_300m_20261122.geojson'));const scores=new Map();const source=scopedCompositeFeatures(geo,scores);const before=JSON.stringify(source);const result=roadEndpointTransitions(source,{continuousSix:true});const joins=result.features.filter(f=>f.properties.renderConnector);
 assert.ok(joins.length>500);assert.equal(JSON.stringify(source),before);assert.ok(result.features.every(f=>f.properties.score===null));assert.ok(joins.every(f=>f.properties.renderColor==='#B9C3C2'));console.log('real source road features:',source.features.length,'unknown-only display joins:',joins.length);
});
test('dock path primitives share one stroke contract and news/records share a single segmented style',()=>{const css=read('src/theme-contract.css');assert.equal(Object.keys(MOBILE_DOCK_PATHS).length,5);assert.match(css,/svg\[data-dj-dock-glyph\] :is\(path,rect,circle,line,polyline,polygon\)/);assert.match(css,/stroke-width:var\(--dj-ui-nav-stroke\)!important/);assert.match(css,/:is\(\.dongjak-news-tabs,\.dj-record-tabs\)>button/);assert.match(css,/--dj-ui-segment-height:44px/);});
test('own post editor excludes other authors, preserves original values and uses service-only moderation',()=>{assert.equal(mountCommunityPostEditor({ownerDocument:{}},{shared:true,mine:false}),null);const main=read('src/main.js'),cloud=read('src/community-cloud.js'),sql=read('supabase/community_post_edit.sql'),edge=read('supabase/functions/community-moderation/index.ts');assert.match(main,/if\(post.shared&&post.mine\)actions.append\(communityButton\('수정'/);assert.match(cloud,/kind:'edit_post',post_id:id,title,body/);assert.match(edge,/p_user:auth.user.id,p_post:postId/);assert.match(edge,/await classify\(key!,model!,/);assert.match(sql,/where id=p_post and author_id=p_user/);assert.match(sql,/update public.community_posts set title=p_title,body=p_body where id=a.post_id and author_id=p_user/);assert.match(sql,/revoke all on function public.community_edit_finish[^;]+from public,anon,authenticated/);assert.doesNotMatch(sql,/insert into public.community_posts/i);assert.match(sql,/if p_decision='published' then/);});

test('mobile AI chat controls use the fixed header, consent before activation, and only the transcript scrolls',()=>{const js=read('src/v880-supabase-safety-ai.js'),css=read('src/v880-supabase-safety-ai.css');assert.match(js,/\['ios-pwa','android'\]\.includes\(document\.documentElement\.dataset\.djPlatform\)/);assert.match(js,/chatActions\.prepend\(profileButton\);header\.append\(chatActions,consentPanel\)/);assert.match(js,/composer\.append\(chatActions,privacy\)/);assert.match(js,/aiConsent\.hidden=true;foot\.hidden=true;input\.placeholder=[^;]+;chatActions\.prepend/);assert.match(js,/if\(mobileChat\(\)&&!generationConsent\)\{consentQuery=query;input\.value=query;input\.blur\(\);consentPanel\.hidden=false;consentConfirm\.focus\(\{preventScroll:true\}\);return;/);assert.match(js,/consentConfirm\.addEventListener\('click',\(\)=>\{if\(!pending&&consentQuery&&conversationOwner\)\{const query=consentQuery;generationConsent=true/);assert.match(js,/transcript\.scrollTop=0;hideConsent\(\)/);assert.match(css,/\.dj-ai-consent-panel\[hidden\]\{display:none!important\}/);assert.match(css,/\.dj-ai-transcript\{flex:1 1 0!important;min-height:0!important;overflow-y:auto!important/);assert.match(css,/\.dj-ai-composer\{position:relative!important;flex:0 0 auto!important/);assert.match(css,/\.dj-ai-result-actions\{display:grid;grid-template-columns:1fr 1fr/);});

test('mobile community photo control is exempt from generic pill radius and keeps the native page controls',()=>{
 const css=read('src/mobile-next.css'),html=read('index.html'),main=read('src/main.js');
 assert.match(css,/button:not\(\.record-item\)[^\n]*:not\(\.community-photo-trigger\)/);
 assert.match(css,/\.community-photo-trigger\{[^}]*border-radius:12px!important/);
 assert.match(css,/\.community-photo-trigger--thumb\{[^}]*width:80px!important[^}]*height:80px!important/);
 assert.match(css,/\.community-feed-text \.community-post-title\{[^}]*font-weight:750!important/);
 for(const id of ['community-search','community-sort','community-compose-toggle','community-dong-filter','community-refresh'])assert.ok(html.includes(`id="${id}"`));
 assert.match(main,/event\.stopPropagation\(\);openCommunityPhotoPreview\(src,button\)/);
});
test('community photo viewer fits the full image and uses gestures instead of a visible zoom button',()=>{
 const css=read('src/mobile-ui/current.css'),main=read('src/main.js');
 const viewer=main.slice(main.indexOf('function openCommunityPhotoPreview('),main.indexOf('function communityPhotoTrigger('));
 assert.match(css,/#community-photo-lightbox img\{[^}]*width:100%;height:100%[^}]*object-fit:contain;border-radius:0/);
 assert.doesNotMatch(viewer,/community-photo-zoom/);
 assert.match(viewer,/lastTap&&now-lastTap\.time<320/);
 assert.match(viewer,/pointers\.size===2&&initial\?\.distance>0/);
 assert.match(viewer,/trigger\.focus\(\{preventScroll:true\}\)/);
 assert.match(viewer,/resize\?\.disconnect\(\)/);
});
