import test from 'node:test';
import assert from 'node:assert/strict';
import {addedPatchViolations,isVersionPatch,parseNameStatus} from '../scripts/check-architecture-delta.mjs';
test('new version overlays fail while edits to existing owners and real semantic modules remain allowed',()=>{
 assert.equal(isVersionPatch('app/src/v999-new-patch.css'),true);
 assert.equal(isVersionPatch('app/src/map-patch/dj-v5911-place-polish.css'),true);
 assert.equal(isVersionPatch('app/src/mobile-ui/sheet.css'),false);
 const changes=parseNameStatus('A\0app/src/v999-patch.css\0M\0app/src/v912-poi-presentation.js\0R100\0app/src/old.css\0app/src/v1000-overlay.css\0A\0app/src/design-tokens.css\0');
 assert.equal(addedPatchViolations(changes).length,2);
});
