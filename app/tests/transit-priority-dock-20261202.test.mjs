import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('selected transit refresh calls scoped live endpoint rather than cache-only snapshot',()=>{
 const client=read('src/features/liveTransit/index.js'),server=read('functions/api/transport/live-vehicles.js');
 const section=client.slice(client.indexOf('async function refreshTrackedSnapshot()'),client.indexOf('function start(){',client.indexOf('async function refreshTrackedSnapshot()')));
 assert.match(section,/new URLSearchParams\(query\)/);assert.doesNotMatch(section,/snapshot:'1'/);
 assert.match(section,/routeId:String\(route\)/);assert.match(section,/line:String\(line\)/);
 assert.match(server,/priority\?\(mode==='bus'\?12:15\)/);
 assert.match(server,/Math.max\(ttl,35\)/);assert.match(server,/Math.max\(ttl,60\)/);
 assert.match(server,/reserveLiveCall/);assert.match(section,/isMetroDailyQuota/);
});
test('TIP is temporarily suppressed while either transit dock is present',()=>{
 const css=read('src/features/liveTransit/live-transit.css'),ui=read('src/features/liveTransit/integrate.js');
 assert.match(css,/data-dj-live-vehicle-dock-open=\"true\"[^\{]*#dj840-map-tip\s*\{\s*display:none!important/);
 assert.match(ui,/setDockPriority\(true\)/);assert.match(ui,/setDockPriority\(false\)/);assert.match(ui,/dj-live-vehicle-dock/);
});
