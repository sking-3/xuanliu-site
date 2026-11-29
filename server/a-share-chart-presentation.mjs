import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {gzip} from 'node:zlib';
import {readStoredFile} from './a-share-retention.mjs';

export const presentationVersion='bs-v2';
export const presentationSchema='books.a-share.chart-presentation.v1';
export const presentationDirectory=join('presentation',presentationVersion);
export const samePresentationSource=(a,b)=>['generation','sourceId','day','asOf','historyGeneration'].every(key=>a?.[key]===b?.[key]);
const generation=value=>/^[0-9TZ-]{1,80}$/.test(value||'');
export function validChartPath(path){return typeof path==='string'&&/^[A-Za-z0-9./-]+\.svg$/.test(path)&&!path.startsWith('/')&&!path.split('/').some(part=>!part||part==='.'||part==='..');}

const compress=promisify(gzip);
export async function readEncodedFile(path,compressed){
  if(!compressed)return readStoredFile(path);
  try{return await readFile(path+'.gz');}
  catch(error){if(error.code!=='ENOENT')throw error;}
  return compress(await readFile(path));
}

/** Called only after the original route's source, eligibility and path guards. */
export async function readPresentedChart({dir,binding,path,compressed=false}){
  if(!generation(binding?.generation)||!validChartPath(path))return null;
  for(const version of [presentationVersion,'bs-v1']){
    const root=join(dir,'presentation',version,binding.generation);
    try{
      const manifest=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));
      if(manifest.schema!==presentationSchema||manifest.version!==version||manifest.completed!==true||!samePresentationSource(manifest,binding)||!Array.isArray(manifest.files)||!manifest.files.includes(path))continue;
      return await readEncodedFile(join(root,path),compressed);
    }catch{}
  }
  return null;
}
