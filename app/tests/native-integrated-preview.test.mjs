import test from 'node:test';import assert from 'node:assert/strict';import {normalizeNativeSnapshot,splitNativeSnapshot,changedNativeGeoJson,nativeSnapshotReady,stableNativeSignature,nativeDongjakReady} from '../src/native-integrated-preview.mjs';
test('native preview preserves domain layers and collapses disjoint web building stage sources',()=>{
 const s={version:8,sources:{'openmaptiles':{tiles:['https://tiles.openfreemap.org/planet/v/{z}/{x}/{y}.pbf?dj-road-mode=reduced']},'dj-native-building-stream':{tiles:['dj-building://https://tiles.openfreemap.org/planet/v/{z}/{x}/{y}.pbf?dj-building-stage=0']},'dj-native-building-stream-1':{tiles:['stage']},terrain:{tiles:['dj-local-terrain://{z}/{x}/{y}.png']},pri:{type:'geojson',data:{type:'FeatureCollection',features:[]}}},layers:[{id:'district',source:'openmaptiles'},{id:'base-building',source:'dj-native-building-stream'},{id:'extra-building',source:'dj-native-building-stream-1'},{id:'pri',source:'pri'}]};
 const n=normalizeNativeSnapshot(s);assert.equal(n.layers.length,3);assert.equal(n.sources['dj-native-building-stream-1'],undefined);assert.ok(n.sources.openmaptiles.tiles[0].includes('/api/basemap/tile/'));assert.ok(n.sources.terrain.tiles[0].includes('terrarium'));assert.equal(n.sources['dj-native-building-stream'].tiles[0],'https://tiles.openfreemap.org/planet/v/{z}/{x}/{y}.pbf');assert.deepEqual(n.sources.pri,s.sources.pri);assert.equal(s.layers.length,4);
});

test('GeoJSON-only updates keep native topology signature and transmit only changed sources',()=>{
 const feature=(n)=>({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:[126.95,37.5]},properties:{n}}]});
 const s={version:8,sources:{vehicles:{type:'geojson',data:feature(1)},pri:{type:'geojson',data:feature(2)},remote:{type:'geojson',data:'/data/example.json'}},layers:[{id:'vehicles',type:'circle',source:'vehicles'}]};
 const a=splitNativeSnapshot(s);s.sources.vehicles.data=feature(3);const b=splitNativeSnapshot(s);
 assert.equal(a.signature,b.signature);
 assert.deepEqual(Object.keys(changedNativeGeoJson(a.data,b.data)),['vehicles']);
 assert.deepEqual(changedNativeGeoJson(b.data,b.data),{});
 assert.equal(b.style.sources.remote.data,'https://dongjak-walk-safety-preview.pages.dev/data/example.json');
 assert.equal(JSON.parse(b.data.vehicles).features[0].properties.n,3);
 s.layers[0].paint={'circle-color':'red'};assert.notEqual(splitNativeSnapshot(s).signature,b.signature);
});

test('native bootstrap does not require all GL sources to finish loading',()=>{assert.ok(nativeSnapshotReady({version:8,sources:{basemap:{type:'vector'}},layers:[{id:'road',source:'basemap'}]}));assert.ok(!nativeSnapshotReady({version:8,sources:{},layers:[]}));assert.ok(!nativeSnapshotReady(undefined));});

test('native symbol labels preserve text and primary font without composite glyph requests',()=>{const input={version:8,sources:{},layers:[{id:'label',type:'symbol',layout:{'text-font':['Noto Sans Bold','Noto Sans Regular','Open Sans Regular'],'text-field':'상도1동'}}]};const n=normalizeNativeSnapshot(input);assert.deepEqual(n.layers[0].layout['text-font'],['Noto Sans Bold']);assert.equal(n.layers[0].layout['text-field'],'상도1동');assert.equal(input.layers[0].layout['text-font'].length,3);});

test('native style signature ignores object key ordering but respects layer order and expressions',()=>{assert.equal(stableNativeSignature({paint:{b:2,a:1},id:'x'}),stableNativeSignature({id:'x',paint:{a:1,b:2}}));assert.notEqual(stableNativeSignature({layers:[{id:'x'},{id:'y'}]}),stableNativeSignature({layers:[{id:'y'},{id:'x'}]}));});

test('generic base map cannot replace the Dongjak map before domain layers are installed',()=>{const s={version:8,sources:{basemap:{type:'vector'}},layers:[{id:'road'}]};assert.equal(nativeDongjakReady(s),false);Object.assign(s.sources,{'district-outline':{},'walking-route':{},'registered-points':{}});s.layers.push({id:'district-border'},{id:'walking-route-line'});assert.equal(nativeDongjakReady(s),true);});
