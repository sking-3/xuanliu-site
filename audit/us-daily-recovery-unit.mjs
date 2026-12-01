import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import calendar from '../market-calendar.js';
import {readPublished,runDaily} from '../server/us-daily.mjs';

function series(asOf){
 const dates=[];
 for(let stamp=Date.parse(asOf);dates.length<220;stamp-=86400000){
  const date=new Date(stamp).toISOString().slice(0,10);
  if(calendar.session('US',date).open)dates.unshift(date);
 }
 return dates.map(date=>({date,open:10,high:11,low:9,close:10,volume:1000000}));
}

async function fixture(){
 const directory=await mkdtemp(join(tmpdir(),'books-us-recovery-'));
 let time=Date.parse('2026-12-01T00:15Z');
 const options={directory,calendar,now:()=>time,wait:async()=>{},enrich:async()=>({}),collectEpisodic:async()=>({bySymbol:new Map()})};
 return {directory,options,time:value=>time=Date.parse(value),clean:()=>rm(directory,{recursive:true,force:true})};
}

test('low coverage preserves prior publication, retries same date, and counts new listings separately',async()=>{
 const env=await fixture();
 let universe=[{symbol:'TEST'}],available=true,calls=0;
 const provider={async universe(){return {universe,scope:{}};},async history(stocks,target){
  calls++;
  const bars=series(target.date);
  return new Map(stocks.map(({symbol})=>[symbol,{bars:symbol.startsWith('NEW')?bars.slice(-4):symbol==='TEST'&&!available?[]:bars,fetchedAt:target.closeTime}]));
 }};
 const options={...env.options,provider};
 try{
  env.time('2026-11-28T00:15Z');
  assert.equal((await runDaily(options)).status,'ready');
  const prior=await readPublished(env.directory);
  available=false;
  env.time('2026-12-01T00:15Z');
  const bad=await runDaily(options);
  assert.equal(bad.status,'waiting_source');
  assert.equal(bad.coverageGate.passed,false);
  assert.equal(bad.coverageGate.retainedCovered,0);
  assert.equal(bad.lastSuccess.asOf,'2026-11-27');
  assert.deepEqual(await readPublished(env.directory),prior);
  available=true;
  universe=[{symbol:'TEST'},...Array.from({length:7},(_,i)=>({symbol:'NEW'+i}))];
  const priorCalls=calls;
  env.time('2026-12-01T01:15Z');
  const fresh=await runDaily(options);
  assert.equal(fresh.status,'ready');
  assert(calls>priorCalls);
  assert.deepEqual([fresh.coverageGate.eligible,fresh.coverageGate.onboarding,fresh.coverageGate.retainedCovered],[1,7,1]);
  const published=await readPublished(env.directory);
  assert.equal(published.asOf,'2026-11-30');
  assert.equal(published.source.previousTradingDate,'2026-11-27');
  assert.deepEqual([published.scope.expected,published.scope.covered],[8,1]);
  available=false;
  universe.push({symbol:'REPLACEMENT'});
  env.time('2026-12-02T00:15Z');
  const lostExisting=await runDaily(options);
  assert.equal(lostExisting.status,'waiting_source');
  assert.deepEqual([lostExisting.coverageGate.eligible,lostExisting.coverageGate.covered,lostExisting.coverageGate.retainedCovered],[2,1,0]);
  assert.deepEqual(await readPublished(env.directory),published);
 }finally{await env.clean();}
});

for(const old of ['blank legacy file','dead directory owner'])test(`${old} is recoverable but a live owner excludes concurrent runs`,async()=>{
 const env=await fixture(),lock=join(env.directory,'worker.lock');
 let enter,release,universeCalls=0;
 const entered=new Promise(resolve=>{enter=resolve;}),resume=new Promise(resolve=>{release=resolve;});
 const provider={async universe(){universeCalls++;enter();await resume;return {universe:[{symbol:'TEST'}],scope:{}};},async history(stocks,target){
  return new Map(stocks.map(({symbol})=>[symbol,{bars:series(target.date),fetchedAt:target.closeTime}]));
 }};
 const options={...env.options,provider};
 try{
  if(old==='blank legacy file')await writeFile(lock,'');
  else{await mkdir(lock);await writeFile(join(lock,'2147483647-.worker-stale'),'');}
  const first=runDaily(options);
  await Promise.race([entered,first.then(()=>{throw Error('worker never acquired the lock');})]);
  const others=await Promise.all(Array.from({length:8},()=>runDaily(options)));
  assert(others.every(run=>run.status==='already_running'));
  assert.equal(universeCalls,1);
  release();
  assert.equal((await first).status,'ready');
  assert.equal((await runDaily(options)).status,'idle');
 }finally{release();await env.clean();}
});

test('429 from optional valuation quotes preserves the core batch and retries after the shared cooldown',async()=>{
 const env=await fixture();
 let asOf='2026-11-30',closeTime='2026-11-30T21:00:00.000Z',nominal=0,core=0;
 function quote(){
  const bars=series(asOf);
  return Object.fromEntries(['timestamp','open','high','low','close','volume'].map(field=>[field,bars.map(bar=>field==='timestamp'?Date.parse(bar.date+'T12:00Z'):bar[field])]));
 }
 const fetch=async raw=>{
  const url=new URL(raw);
  if(url.hostname==='www.sec.gov')return Response.json({fields:['symbol'],data:[['FUND']]});
  if(url.pathname.endsWith('/instruments')){core++;return Response.json({exchange:'US',count:1,data:[{symbol:'TEST.US',exchange:'US',region:'US',type:'stock',name:'Fixture Corporation'}]});}
  if(url.searchParams.get('adjust')==='none'){
   nominal++;
   if(nominal===1)return new Response('fixture throttling',{status:429,headers:{'retry-after':'120'}});
  }else core++;
  return Response.json({data:Object.fromEntries(url.searchParams.get('symbols').split(',').map(symbol=>[symbol,quote()]))});
 };
 const options={...env.options,fetch,enrich:async()=>({fundamentals:{scope:{},status:'ready',parameters:{},rows:[{symbol:'TEST',cik:'0000000001',metrics:{currency:'USD',normalizedPe:10},valuationBasis:{priceAsOf:closeTime}}]},dca:{status:'ready'}})};
 try{
  const first=await runDaily(options);
  assert.equal(first.status,'ready');
  assert.equal(first.sourceHold,undefined);
  assert.equal(first.sourceCooldown.phase,'valuation_history');
  assert.equal(first.sourceCooldown.retryAt,'2026-12-01T00:17:00.000Z');
  assert.equal((await readPublished(env.directory)).asOf,asOf);
  env.time('2026-12-01T00:16Z');
  assert.equal((await runDaily(options)).status,'waiting_source');
  assert.equal(nominal,1);
  env.time('2026-12-01T00:18Z');
  const firstCore=core;
  const retry=await runDaily(options);
  assert.equal(retry.status,'ready');
  assert.equal(retry.sourceCooldown,null);
  assert.equal(nominal,2);
  assert.equal(core,firstCore);
  assert.equal((await readPublished(env.directory)).source.collectionMode,'from_cache');
  asOf='2026-12-01';closeTime='2026-12-01T21:00:00.000Z';
  env.time('2026-12-02T00:15Z');
  assert.equal((await runDaily(options)).status,'ready');
  assert.equal((await readPublished(env.directory)).asOf,asOf);
  assert(core>firstCore);
 }finally{await env.clean();}
});
