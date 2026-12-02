import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runtimeStyleManifest,runtimeStylesheetSources} from './helpers/runtime-stylesheets.mjs';

const appRoot=fileURLToPath(new URL('../',import.meta.url));
const html=readFileSync(path.join(appRoot,'index.html'),'utf8');
const linkedCss=new Set(runtimeStylesheetSources(html).map(value=>path.posix.normalize(value.replace(/^\//,''))));

function* walk(dir){
  for(const entry of readdirSync(dir,{withFileTypes:true})){
    const name=path.join(dir,entry.name);
    if(entry.isDirectory())yield* walk(name);
    else if(/\.m?js$/.test(entry.name))yield name;
  }
}

test('an active stylesheet is not both HTML-linked and JS-imported',()=>{
  const duplicate=[];
  for(const directory of ['src','platforms']){
    for(const file of walk(path.join(appRoot,directory))){
      const code=readFileSync(file,'utf8');
      for(const match of code.matchAll(/\bimport\s*['"]([^'"]+\.css)['"]/g)){
        if(!match[1].startsWith('.'))continue;
        const absolute=path.resolve(path.dirname(file),match[1]);
        const local=path.relative(appRoot,absolute).split(path.sep).join('/');
        if(linkedCss.has(local))duplicate.push({source:path.relative(appRoot,file),css:local});
      }
    }
  }
  assert.deepEqual(duplicate,[],`Duplicate stylesheet entrypoints: ${JSON.stringify(duplicate)}`);
});

test('the phone toolbar styles remain linked for first paint',()=>{
  for(const name of [
    'v831-swipe-feature-toolbar.css',
    'v832-priority-feature-toolbar.css',
    'v836-sheet-toolbar-controls.css'
  ])assert.ok(linkedCss.has('src/'+name),name);
});

test('ordered stylesheet bundles preserve every original linked source and cascade boundary',()=>{
  const expected=[
    ...runtimeStyleManifest.platformFirstPaint.map(x=>'/src/'+x),
    ...runtimeStyleManifest.beforePretendard.map(x=>'/src/'+x),
    ...runtimeStyleManifest.afterPretendardBeforeLocalFont.map(x=>'/src/'+x),
    '/src/'+runtimeStyleManifest.localFont,
    ...runtimeStyleManifest.afterLocalFont.map(x=>'/src/'+x)
  ];
  assert.deepEqual(runtimeStylesheetSources(html),expected);
  const tags=[...html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)].map(x=>x[0]);
  assert.equal(tags.length,runtimeStyleManifest.runtimeStylesheetLinkCount);
  const groups=[
    ['runtime-linked-before-pretendard.css',runtimeStyleManifest.beforePretendard],
    ['runtime-linked-after-pretendard-before-local-font.css',runtimeStyleManifest.afterPretendardBeforeLocalFont],
    ['runtime-linked-after-local-font.css',runtimeStyleManifest.afterLocalFont]
  ];
  for(const [filename,sources] of groups){
    const css=readFileSync(path.join(appRoot,'src',filename),'utf8');
    const imports=[...css.matchAll(/@import\s+url\(['"]\.\/([^'"]+)['"]\);/g)].map(x=>x[1]);
    assert.deepEqual(imports,sources,filename+' import order');
    for(const source of sources)assert.ok(readFileSync(path.join(appRoot,'src',source),'utf8').length>0,source);
    assert.ok(tags.some(tag=>tag.includes('/src/'+filename)),'HTML link for '+filename);
  }
  assert.ok(html.indexOf(runtimeStyleManifest.externalFont)<html.indexOf('/src/v806-unified-ui.css'));
  assert.ok(html.indexOf('/src/v821-panel-visibility.css')<html.indexOf('/src/local-font.css'));
  assert.ok(html.indexOf('/src/local-font.css')<html.indexOf('/src/v825-typography-facility-transport.css'));
  assert.equal(expected.length,runtimeStyleManifest.originalLocalStylesheetCount);
  assert.equal(tags.length,10,'69 local stylesheets + remote font are reduced to ten links');
});
