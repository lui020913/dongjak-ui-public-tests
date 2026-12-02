import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const appRoot=fileURLToPath(new URL('../../',import.meta.url));
export const runtimeStyleManifest=JSON.parse(readFileSync(path.join(appRoot,'src/runtime-style-manifest.json'),'utf8'));

/**
 * Return the original stylesheet cascade in document order. Aggregated links
 * expose their ordered source list through data-runtime-stylesheets so tests
 * can continue to assert the effective source without requiring one network
 * request per historical stylesheet.
 */
export function runtimeStylesheetSources(html){
  const result=[];
  for(const match of html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)){
    const tag=match[0];
    const manifest=tag.match(/\bdata-runtime-stylesheets=["']([^"']*)["']/i)?.[1];
    if(manifest){result.push(...manifest.trim().split(/\s+/).filter(Boolean));continue;}
    const href=tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if(href?.startsWith('/src/')&&!href.includes('/runtime-linked-'))result.push(href);
  }
  return result;
}

export function hasRuntimeStylesheet(html,filename){
  return runtimeStylesheetSources(html).includes('/src/'+filename);
}
