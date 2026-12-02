import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const src=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
test('planned and live vehicles use the same configured timer cadence without changing API polling',()=>{const s=src('features/liveTransit/index.js');assert.match(s,/if\(plannedActive\(\)&&!belowVisibleZoom\(\)\)\{rendering=setTimeout\(.*?,frameMs\);return;\}/);assert.match(src('features/liveTransit/integrate.js'),/renderIntervalMs:window\.matchMedia\?\.\('\(max-width:699px\)'\)\?\.matches\?64:32/);});
test('pitch opacity changes do not rewrite unchanged extrusion color',()=>{assert.match(src('main.js'),/if\(info\.lastColor!==color\)map\.setPaintProperty\(info\.layerId,'fill-extrusion-color',color\)/);});
