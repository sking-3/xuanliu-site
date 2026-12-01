import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {test} from 'node:test';
import calendar from '../market-calendar.js';
import {collectLive,liveSchema,liveArchiveSchema,liveDirectory,readLiveSnapshot} from '../server/a-share-live.mjs';

const day='2026-12-01',basisDay='2026-11-30',clock='2026-12-01T09:40:10+08:00';
const binding={day:basisDay,sourceId:'tickflow-free-forward-v1',generation:basisDay+'-1796027634802',asOf:basisDay+'T07:00:00.000Z'};
const candidate=code=>({...binding,code,phase:'close',familyId:'key-k-entry-16',setupId:code+':'+basisDay,
  conditionKnownAfter:basisDay+'T15:00:00+08:00',actualDiscoveryAt:basisDay+'T16:00:00+08:00',activeUntil:day+'T09:30:00+08:00',reference:{close:10,trigger:10.2,invalidation:9}});
const localStamp=ms=>new Date(ms+8*3600000).toISOString().slice(0,19).replace(/[-:T]/g,'');
function line(symbol,time,extra={}){
  const fields=Array(48).fill('');Object.assign(fields,{1:'Stock',2:symbol.slice(2),3:'10.25',4:'10',5:'10.01',30:localStamp(time),33:'10.30',34:'9.99',
    35:'10.25/252557/258449759',36:'252557',37:'25845'},extra);
  return 'v_'+symbol+'="'+fields.join('~')+'";';
}

async function fixture(t,count=1){
  const dir=await mkdtemp(join(tmpdir(),'books-a-share-live-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let time=Date.parse(clock);
  const calls=[],rows=Array.from({length:count},(_,index)=>candidate((600001+index)+'.SH'));
  const now=()=>time,advance=ms=>{time+=ms;},set=value=>{time=Date.parse(value);};
  const readDesk=async()=>({close:{data:{...binding,completed:true,datasetBound:true,current:rows}}});
  function fetchWith(converter){return async url=>{
    const symbols=String(url).split('/q=')[1].split(',');calls.push(symbols);
    return new Response(symbols.map((symbol,index)=>converter(symbol,index,time,calls.length)).filter(Boolean).join('\n'));
  };}
  const options={dir,calendar,readDesk,fetch:fetchWith((symbol,i,ms)=>line(symbol,ms-1000)),now,wait:async ms=>advance(ms)};
  return {dir,calls,rows,options,now,advance,set,fetchWith};
}

test('session snapshots are independently timed, coverage is truthful, and private replay fields never reach latest reads',async t=>{
  const f=await fixture(t,51);
  f.rows.push({...f.rows[0],setupId:'duplicate-alternative'});
  const fetch=f.fetchWith((symbol,i,time,group)=>group===1&&i===1?line(symbol,time+5000):
    group===1&&i===2?line(symbol,time-121000):line(symbol,time-1000));
  const result=await collectLive({...f.options,fetch});
  assert.equal(result.schema,liveSchema);assert.equal(result.status,'partial');
  assert.equal(result.snapshot.basisDay,basisDay);assert.equal(result.snapshot.generation,binding.generation);
  assert.equal(result.snapshot.total,51);assert.equal(result.snapshot.requested,51);assert.equal(result.snapshot.quotes.length,49);
  assert.deepEqual(f.calls.map(x=>x.length),[50,1]);
  const quote=result.snapshot.quotes[0];
  assert.equal(quote.sourceAt,'2026-12-01T01:40:09.000Z');assert.equal(quote.amountWan,25845);
  assert.equal(quote.prevClose,10);assert.ok(Math.abs(quote.changePercent-2.5)<1e-9);
  assert.doesNotMatch(JSON.stringify(quote),/"open"|"low"|"high"/);
  const folder=join(f.dir,liveDirectory,'days',day),[file]=await readdir(folder);
  assert.equal(file,Date.parse(result.snapshot.capturedAt)+'.json.gz');
  const replay=JSON.parse(gunzipSync(await readFile(join(folder,file))));
  assert.equal(replay.schema,liveArchiveSchema);assert.deepEqual(replay.snapshot,result.snapshot);
  assert.equal(replay.basisAsOf,binding.asOf);assert.equal(replay.basisSourceId,binding.sourceId);
  assert.equal(replay.conditions[quote.code].length,2);assert.equal(replay.conditions[quote.code][0].trigger,10.2);
  assert.equal(replay.conditions[quote.code][0].knownAt,'2026-11-30T08:00:00.000Z');
  assert.equal(replay.conditions[quote.code][0].activeUntil,'2026-12-01T01:30:00.000Z');
  assert.equal(replay.ranges[quote.code].low,9.99);
  assert.deepEqual(await readLiveSnapshot({dir:f.dir,calendar,now:f.now()}),result);
  assert.doesNotMatch(await readFile(join(f.dir,liveDirectory,'latest.json'),'utf8'),/conditions|ranges|basisAsOf/);
  f.advance(8*60_000+1);assert.equal((await readLiveSnapshot({dir:f.dir,calendar,now:f.now()})).status,'stale');
});

test('retained success survives denial and failed attempts without creating synthetic archive points',async t=>{
  const f=await fixture(t),success=await collectLive(f.options);
  assert.equal(success.status,'ready');
  const frozen=Date.parse(success.snapshot.quotes[0].sourceAt);
  f.advance(2000);
  const duplicate=await collectLive({...f.options,fetch:f.fetchWith(symbol=>line(symbol,frozen))});
  assert.equal(duplicate.status,'stale');assert.deepEqual(duplicate.snapshot,success.snapshot);
  let calls=0;
  const attempt=await collectLive({...f.options,fetch:async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'3600'}});}});
  assert.equal(attempt.status,'restricted');assert.deepEqual(attempt.snapshot,success.snapshot);
  const repeated=await collectLive({...f.options,fetch:async()=>{calls++;return new Response();}});
  assert.equal(repeated.status,'restricted');assert.equal(calls,1);
  assert.equal((await readdir(join(f.dir,liveDirectory,'days',day))).length,1);
});

test('calendar and the separate 14:00 check prevent intraday quote requests outside the authorized window',async t=>{
  const f=await fixture(t);
  for(const [time,status] of [['09:29:59','closed'],['11:59:59','closed'],['13:55:00','reserved'],['14:00:30','reserved'],['14:10:00','reserved'],['15:00:00','closed']]){
    f.set(day+'T'+time+'+08:00');
    assert.equal((await collectLive(f.options)).status,status);
    assert.equal((await readLiveSnapshot({dir:f.dir,calendar,now:f.now()})).status,status);
  }
  f.set('2026-12-05T09:30:00+08:00');assert.equal((await collectLive(f.options)).status,'closed');
  assert.equal(f.calls.length,0);
});

test('priority order is stable and a larger candidate batch exposes its real population and hard request cap',async t=>{
  const f=await fixture(t,1002),value=await collectLive(f.options);
  assert.equal(value.status,'ready');assert.equal(value.snapshot.total,1002);
  assert.equal(value.snapshot.requested,1000);assert.equal(value.snapshot.quotes.length,1000);
  assert.equal(f.calls.length,20);assert.equal(value.snapshot.quotes[999].code,f.rows[999].code);
  assert.ok(f.calls.every(symbols=>symbols.length===50));
});

test('archive joins same-day 14:00 conditions only after publication against the matching close batch',async t=>{
  const f=await fixture(t),code=f.rows[0].code,phaseSource='tencent-public-stock-quotes-v1',generation=day+'-1796104848000';
  const active={code,day,generation,sourceId:phaseSource,phase:'a14',familyId:'entry-confirmation-16',setupId:'14:00',
    basisDay,basisClose:10,historyGeneration:binding.generation,historySourceId:binding.sourceId,
    conditionKnownAfter:day+'T14:00:36+08:00',actualDiscoveryAt:day+'T14:00:36+08:00',
    activeUntil:day+'T15:00:00+08:00',reference:{close:10.15,trigger:10.2,invalidation:9}};
  const a14={completed:true,datasetBound:true,day,generation,sourceId:phaseSource,historyGeneration:binding.generation,
    historySourceId:binding.sourceId,computedAt:day+'T06:17:00.000Z',current:[active,{...active,code:'600099.SH'}]};
  const readDesk=async()=>({...await f.options.readDesk(),a14:{data:a14}});
  const capture=async time=>{
    f.set(day+'T'+time+'+08:00');
    const value=await collectLive({...f.options,readDesk});
    const path=join(f.dir,liveDirectory,'days',day,Date.parse(value.snapshot.capturedAt)+'.json.gz');
    return JSON.parse(gunzipSync(await readFile(path)));
  };
  assert.equal((await capture('14:16:00')).conditions[code].length,1);
  const archive=await capture('14:20:00');
  assert.equal(archive.snapshot.quotes.length,1);
  assert.equal(archive.conditions[code].length,2);
  assert.deepEqual(archive.conditions[code][1],{familyId:'entry-confirmation-16',setupId:'14:00',close:10,trigger:10.2,invalidation:9,
    knownAt:day+'T06:17:00.000Z',activeUntil:day+'T07:00:00.000Z'});
});
