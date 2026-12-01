import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {filename as positionFilename,version as positionVersion} from '../server/a-share-market-position.mjs';
import {filename,precomputeAdaptiveMarketState,readAdaptiveMarketState,schema,version} from '../server/a-share-market-state.mjs';

const day='2026-12-01',now=()=>Date.parse(day+'T17:00:00+08:00'),sourceId='tickflow-free-forward-v1';
const dates=[];
for(let time=Date.parse(day);dates.length<82;time-=86400000){
  const date=new Date(time);
  if(date.getUTCDay()!==0&&date.getUTCDay()!==6)dates.unshift(date.toISOString().slice(0,10));
}
const batchOf=(date,id=1)=>({generation:date+'-'+id,sourceId,day:date,asOf:date+'T07:00:00.000Z',total:100});
function positionOf(batch,{trend='bullish_trend',pairs=100,ma20=100,advancers=65,aboveMa20=60,computedAt=batch.day+'T08:00:00.000Z'}={}){
  return {...batch,computedAt,schema:'books.a-share.market-position.v1',version:positionVersion,completed:true,datasetBound:true,eligibleForSelection:false,
    market:{scope:'current_roster_sh_sz_mainboard',coverage:{total:batch.total},benchmark:{benchmark:'000300.SH',regime:trend,day:batch.day,asOf:batch.asOf},
      breadth:{advancers,aboveMa20Count:aboveMa20,validPairs:pairs,ma20Denominator:ma20}}};
}
function indexBars(recentVolatility=.04){
  let close=100;
  return dates.map((date,index)=>{
    close*=Math.exp((index%2===0?1:-1)*(index>=dates.length-10?recentVolatility:.01));
    return {date,close};
  });
}
async function fixture(t,{current,volatility=.04,history=indexBars(volatility)}={}){
  const dir=await mkdtemp(join(tmpdir(),'books-adaptive-state-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const batch=batchOf(day),target=join(dir,'generations',batch.generation),historyFile=join(dir,'history.ndjson');
  await mkdir(target,{recursive:true});
  const position=positionOf(batch,current);
  const header={...batch,schema:'books.a-share.history.v1',reference:{code:'000300.SH',adjustment:'index',fetchedAt:day+'T07:03:00.000Z',bars:history}};
  const saveHeader=()=>writeFile(historyFile,JSON.stringify(header)+'\ninvalid file body must never be parsed\n');
  await saveHeader();
  const prior=async(offset,options,{id=1,zip=false,source=sourceId}={})=>{
    const marker={...batchOf(dates.at(-offset),id),sourceId:source,completed:true};
    const priorTarget=join(dir,'generations',marker.generation);
    await mkdir(priorTarget,{recursive:true});
    const markerBody=JSON.stringify(marker),positionBody=JSON.stringify(positionOf(marker,options));
    const store=async(name,body)=>writeFile(join(priorTarget,name+(zip?'.gz':'')),zip?gzipSync(body):body);
    await store('complete.json',markerBody);
    await store(positionFilename+'.json',positionBody);
  };
  const options={dir,target,historyFile,batch,position,now},run=extra=>precomputeAdaptiveMarketState({...options,...extra});
  return {...options,header,prior,run,saveHeader};
}

test('uses matching plain and gzip completed archives, two-sided breadth and causal benchmark volatility',async t=>{
  const f=await fixture(t);
  await f.prior(2,{}, {zip:true});
  await f.prior(3);
  const result=await f.run();
  assert.equal(result.schema,schema);
  assert.equal(result.version,version);
  assert.equal(result.direction,'broad_uptrend');
  assert.equal(result.status,'ready');
  assert.equal(result.volatility,'elevated');
  assert.ok(Math.abs(result.evidence.volatilityRatio-4)<1e-10);
  assert.equal(result.evidence.confirmations,3);
  assert.equal(result.eligibleForSelection,false);
  assert.deepEqual(result.observations.map(item=>item.day),dates.slice(-3));
  assert.deepEqual(result.observations.map(item=>item.advancersPercent),[65,65,65]);
  assert.ok(result.observations.every(item=>item.pairedCount===100&&item.ma20Count===100&&item.asOf.endsWith('07:00:00.000Z')));
  assert.doesNotMatch(await readFile(join(f.target,filename),'utf8'),/"bars"/);
});

test('broad declines require agreement; a positive wide rebound with few shares above MA20 stays transitional',async t=>{
  const decline={trend:'bearish_trend',advancers:40,aboveMa20:32};
  const a=await fixture(t,{current:decline,volatility:.0025});
  await a.prior(2,decline);
  const down=await a.run();
  assert.equal(down.direction,'broad_downtrend');
  assert.equal(down.evidence.confirmations,2);
  assert.equal(down.volatility,'calm');
  assert.ok(Math.abs(down.evidence.volatilityRatio-.25)<1e-10);
  const b=await fixture(t,{current:{advancers:85,aboveMa20:29}});
  await b.prior(2);
  const conflict=await b.run();
  assert.equal(conflict.direction,'mixed_or_transition');
  assert.equal(conflict.status,'ready');
  assert.equal(conflict.evidence.confirmations,0);
});

test('refuses to jump an absent recent session or mix late archives, providers or low-coverage breadth',async t=>{
  const a=await fixture(t);
  await a.prior(2,{computedAt:day+'T07:00:01.000Z'});
  await a.prior(2,{}, {id:2,source:'another-provider'});
  await a.prior(3);
  const missing=await a.run();
  assert.equal(missing.status,'insufficient');
  assert.equal(missing.direction,'unknown');
  assert.equal(missing.evidence.confirmations,0);
  assert.equal(missing.observations[1].asOf,null);
  assert.equal(missing.observations[2].status,'ready');
  assert.match(missing.evidence.reason,/两个连续交易日/);
  const b=await fixture(t,{current:{pairs:74}});
  await b.prior(2);
  const low=await b.run();
  assert.equal(low.direction,'unknown');
  assert.equal(low.observations[2].pairedCount,74);
});

test('separates unknown volatility from direction and reads immutable cached same-batch report',async t=>{
  const f=await fixture(t,{history:indexBars().slice(-69)});
  await f.prior(2);
  const first=await f.run();
  assert.equal(first.direction,'broad_uptrend');
  assert.equal(first.volatility,'unknown');
  assert.equal(first.evidence.volatilityRatio,null);
  assert.equal(first.asOf,f.batch.asOf);
  await rm(f.historyFile);
  assert.deepEqual(await f.run({now:()=>now()+1000}),first);
  await assert.rejects(readAdaptiveMarketState({target:f.target,batch:{...f.batch,day:'2026-11-30'},now:now()}),/批次不一致/);
});

test('fails closed on misbound or future evidence and explicit precompute cancellation',async t=>{
  const future=await fixture(t);
  future.header.reference.fetchedAt=day+'T22:00:00.000Z';
  await future.saveHeader();
  await assert.rejects(future.run(),/指数日历或行情/);
  await assert.rejects(future.run({position:{...future.position,sourceId:'wrong-source'}}),/同批完整/);
  const control=new AbortController();
  control.abort(Error('cancelled'));
  await assert.rejects(future.run({signal:control.signal}),/cancelled/);
  assert.equal(await readAdaptiveMarketState({target:future.target,batch:future.batch,now:now()}),null);
});
