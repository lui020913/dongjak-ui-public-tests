import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve,relative,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const paths=execFileSync('git',['ls-files','-z','app/src','app/index.html','app/vite.config.js','app/vite.config.mjs','scripts','frontend/production'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
const all=new Set(paths),texts=new Map();
const source=p=>{if(!texts.has(p))texts.set(p,readFileSync(resolve(root,p),'utf8'));return texts.get(p);};
const src=paths.filter(p=>p.startsWith('app/src/')&&/\.(?:css|[cm]?js|ts|tsx)$/.test(p));
function resolveLocal(from,s){
 const path=s.split('?')[0].split('#')[0];if(!path.startsWith('.'))return null;
 const base=relative(root,resolve(root,dirname(from),path));
 return [base,base+'.js',base+'.mjs',base+'.css',base+'/index.js',base+'/index.mjs'].find(p=>all.has(p))||null;
}
function imports(path){
 const content=source(path);
 const out=new Set();
 // Conservative lexical inventory, not a JS/CSS parser: dynamic computed imports,
 // generated CSS, HTML and release-time injections need independent confirmation.
 const re=/(?:\b(?:import|export)\s+(?:[^'";\n]*?\sfrom\s*)?|\bimport\s*\(|@import\s+(?:url\(\s*)?)['"]([^'"]+)['"]/g;
 for(const m of content.matchAll(re)){const p=resolveLocal(path,m[1]);if(p)out.add(p);}
 return [...out].sort();
}
const reachable=new Set(),visit=p=>{if(reachable.has(p)||!all.has(p))return;reachable.add(p);for(const q of imports(p))visit(q);};
visit('app/src/main.js');
const count=(s,re)=>(s.match(re)||[]).length;
const css=src.filter(p=>p.endsWith('.css')).map(path=>{const s=source(path);return {path,bytes:Buffer.byteLength(s),important:count(s,/!important\b/g),customPropertyDeclarations:count(s,/--[\w-]+\s*:/g),staticReachable:reachable.has(path)};});
const js=src.filter(p=>!p.endsWith('.css')).map(path=>{const s=source(path);return {path,bytes:Buffer.byteLength(s),listenerSites:count(s,/\.addEventListener\s*\(|\.on\s*\(/g),listenerCleanupSites:count(s,/\.removeEventListener\s*\(|\.off\s*\(/g),timerSites:count(s,/\bsetTimeout\s*\(|\bsetInterval\s*\(/g),rafSites:count(s,/\brequestAnimationFrame\s*\(/g),fetchSites:count(s,/\bfetch\s*\(/g),domMarkerSites:count(s,/new\s+(?:maplibregl|maplibre)\.Marker\s*\(/g),styleInjectionSites:count(s,/createElement\(\s*['"]style['"]\s*\)|\.insertRule\s*\(/g),staticReachable:reachable.has(path)};});
const injectionReferences=[];
for(const p of paths.filter(p=>p.startsWith('scripts/')&&/\.(?:sh|mjs|js|py)$/.test(p))){
 const matches=source(p).split('\n').map((s,i)=>({line:i+1,text:s.trim()})).filter(x=>/mobile-next\.css|mobile-ui\/current\.css|app\/src\/main\.js|theme-contract\.css|button-material\.css|public-ui-production-overlay\.css/.test(x.text));
 if(matches.length)injectionReferences.push({path:p,lines:matches.map(x=>x.line)});
}
const report={limitations:['Lexical source inventory only; counts include comments/strings and cannot establish actual runtime work or duplicate ownership.','Static reachability from main.js is a lower-bound estimate; non-reachable does NOT mean safe to delete.','Release-time injection references are candidates, not confirmed active.'],summary:{cssFiles:css.length,jsFiles:js.length,staticReachableCss:css.filter(x=>x.staticReachable).length,staticReachableJs:js.filter(x=>x.staticReachable).length,importantDeclarations:css.reduce((n,x)=>n+x.important,0),injectionReferenceFiles:injectionReferences.length},css:css.sort((a,b)=>b.important-a.important),js:js.sort((a,b)=>b.listenerSites-a.listenerSites),injectionReferences,staticImportGraph:Object.fromEntries([...reachable].filter(p=>/\.(?:js|mjs|css)$/.test(p)).map(p=>[p,imports(p)]))};
const output=process.argv[2]||'architecture-report/inventory.json';
mkdirSync(dirname(resolve(root,output)),{recursive:true});
writeFileSync(resolve(root,output),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report.summary,null,2));
console.log('Highest !important counts (triage, not proof of overlap):',JSON.stringify(css.slice(0,10)));
console.log('Highest listener-site counts (triage, not proof of leaks):',JSON.stringify(js.slice(0,10)));
