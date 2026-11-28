import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/server.mjs';

test('static HTTP resolves directory indexes and preserves canonical aliases and MIME types',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-static-mime-'));
 const fixtures=[
  ['module.mjs','export const value = 1;','application/javascript; charset=utf-8'],
  ['script.js','globalThis.value = 1;','application/javascript; charset=utf-8'],
  ['document.pdf','%PDF-1.7 fixture','application/pdf; charset=utf-8'],
  ['opaque.bin','opaque fixture','application/octet-stream; charset=utf-8'],
  ['index.html','<h1>Home</h1>','text/html; charset=utf-8'],
  ['auth.html','<h1>Account</h1>','text/html; charset=utf-8'],
  ['screening/index.html','<h1>Screening</h1>','text/html; charset=utf-8'],
 ];
 let app;
 try{
  await mkdir(join(directory,'screening'));
  await mkdir(join(directory,'without-index'));
  for(const [name,body]of fixtures)await writeFile(join(directory,name),body);
  app=createApp({siteDir:directory,aShareDir:join(directory,'a-share')});
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  const base='http://127.0.0.1:'+app.server.address().port;
  for(const [name,body,type]of fixtures){
   const response=await fetch(base+'/'+name);
   assert.equal(response.status,200,name);
   assert.equal(response.headers.get('content-type'),type,name);
   assert.equal(await response.text(),body,name);
  }
  for(const [route,body]of [['/','<h1>Home</h1>'],['/auth','<h1>Account</h1>'],['/auth/','<h1>Account</h1>'],['/screening/','<h1>Screening</h1>']]){
   const response=await fetch(base+route,{redirect:'manual'});
   assert.equal(response.status,200,route);
   assert.equal(response.headers.get('content-type'),'text/html; charset=utf-8',route);
   assert.equal(await response.text(),body,route);
  }
  const redirect=await fetch(base+'/screening?stock=600022%2BSH',{redirect:'manual'});
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('location'),'/screening/?stock=600022%2BSH');
  for(const route of ['/without-index','/without-index/','/missing/','/script.js/child']){
   const response=await fetch(base+route,{redirect:'manual'});
   assert.equal(response.status,404,route);
   assert.deepEqual(await response.json(),{error:'not_found'},route);
  }
 }finally{
  if(app){await new Promise(resolve=>app.server.close(resolve));app.close();}
  await rm(directory,{recursive:true,force:true});
 }
});
