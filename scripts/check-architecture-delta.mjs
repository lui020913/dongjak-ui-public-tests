import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
export const isVersionPatch=path=>/^(?:app\/src|frontend\/production)\/(?:.*\/)?(?:dj[-_])?v\d[\w.-]*\.(?:css|[cm]?js|ts|tsx)$/i.test(path);
export function addedPatchViolations(changes){
 return changes.filter(c=>['A','C','R'].includes(c.status[0])&&isVersionPatch(c.path)).map(c=>'New version-numbered runtime patch: '+c.path);
}
function git(args){return execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});}
export function parseNameStatus(raw){
 const fields=raw.split('\0');const changes=[];
 for(let i=0;i<fields.length-1;){
  const status=fields[i++];if(!status)break;
  if(status.startsWith('R')||status.startsWith('C')){const from=fields[i++],path=fields[i++];changes.push({status,path,from});}
  else changes.push({status,path:fields[i++]});
 }
 return changes;
}
function run(base,head){
 if(!/^[a-f0-9]{40}$/.test(base)||!/^[a-f0-9]{40}$/.test(head))throw Error('Use full immutable base and head SHA');
 const changes=parseNameStatus(git(['diff','--name-status','-z','--find-renames',base,head,'--','app/src','frontend/production']));
 const violations=addedPatchViolations(changes);
 const ledger=JSON.parse(readFileSync(resolve(root,'docs/architecture/ownership.json'),'utf8'));
 if(!Array.isArray(ledger.domains)||ledger.domains.length<8)throw Error('Ownership ledger incomplete');
 for(const d of ledger.domains){
  if(!['canonical','transitional','unknown'].includes(d.status)||!d.rule||!Array.isArray(d.owners))throw Error('Invalid domain '+d.domain);
  if(d.status==='canonical'&&!d.owners.length)throw Error('Canonical domain has no owner: '+d.domain);
  for(const path of d.owners)if(!existsSync(resolve(root,path)))throw Error('Stale owner path '+path);
 }
 console.log(JSON.stringify({changedRuntimeFiles:changes.length,domains:ledger.domains.map(d=>({domain:d.domain,status:d.status})),violations},null,2));
 if(violations.length)process.exitCode=1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))run(process.argv[2],process.argv[3]);
