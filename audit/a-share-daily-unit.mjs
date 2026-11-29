import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, mkdir, readdir,symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import { collect, createGuard, openStore, precompute, recomputeFromCache, retryAfter, INDICES,SCHEDULE } from '../server/a-share-daily.mjs';
import {signalChartVersion} from '../server/a-share-signal-chart.mjs';
import {sourceId,dataPolicy,barSchema,hasOHLC,historyCount} from '../server/a-share-tickflow.mjs';
import {universeSchema,universeSourceId} from '../server/a-share-universe.mjs';
import {gzipSync,gunzipSync} from 'node:zlib';
import patterns from '../screening/trend-patterns.js';
import {version as viprasolStudyVersion,definitions as viprasolRules,familyId as viprasolFamilyId,sourceCommit as viprasolSourceCommit} from '../server/a-share-viprasol-study.mjs';
import {viprasolStudyDirectory} from '../server/a-share-viprasol-precompute.mjs';

const now = () => Date.parse('2026-11-21T00:00:00Z');
const asOf = '2026-11-20T07:00:00.000Z';
const latest = { date: '2026-11-20', closeTime: '2026-11-20T07:00:00.000Z' };
const stocks = Array.from({ length: 1000 }, (_, i) => ({ code: String(600000 + i) + '.SH', name: '测试' + i, exchange: 'SH', sector: '测试' }));
async function fixture(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'books-daily-test-'));
  try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
function options(dir, changes = {}) {
  const input={ dir, siteDir: resolve('.'), now, wait: async () => {}, calendar: { latestClosed: () => latest }, pool: { build: value => ({ day: value.updatedAt.slice(0, 10), rows: stocks }), select: rows => rows }, fetch: async () => Response.json({ updatedAt: asOf }), technicalFactory: () => ({ history: async (stock, day, signal, settings) => ({ status: 'ready', adjustment: settings.index ? 'index' : 'qfq', bars: [{ date: day, close: 1, volume: 1 }], fetchedAt: new Date(now()).toISOString() }) }), compute: async value => ({ generation: '2026-11-20-1', day: value.day, asOf: value.asOf, total: value.universe.length, ready: [...value.sources.values()].filter(source=>source.status==='ready').length }), ...changes };
  if(!Object.hasOwn(changes,'universeFactory'))input.universeFactory=async({fetch,day,now})=>{
    const response=await fetch('https://raw.githubusercontent.com/wenyuanw/a-share-heatmap/main/src/lib/data/market-heatmap-fallback.json');
    const snapshot=await response.json(),rows=input.pool.select(input.pool.build(snapshot).rows,{universe:'main',excludeRiskNames:false});
    const retrievedAt=new Date(now()).toISOString();return {schema:universeSchema,day,retrievedAt,universe:rows,universePolicy:{sourceId:universeSourceId,retrievedAt,historicalMembership:false}};
  };
  const compute=input.compute;
  input.compute=async value=>{
    const completeOHLC=value.sources&&value.references&&[...value.sources.values()].filter(source=>source.status==='ready').every(source=>hasOHLC(source.bars))&&INDICES.every(code=>hasOHLC(value.references.get(code)?.bars));
    const reference=value.references?.get(INDICES[0]);
    const result={...await compute(value),sourceId:value.sourceId,dataPolicy:value.dataPolicy,barSchema:completeOHLC?barSchema:'close-volume-v1',historyRequested:reference?.historyRequested||reference?.bars.length||0,universePolicy:value.snapshot?.universePolicy||null,fullMarket:true};
    const directory=join(dir,'generations',result.generation);await mkdir(directory,{recursive:true});
    for(const code of INDICES)for(const mode of ['consensus','market','strength'])for(const lookback of [20,60]){const body=JSON.stringify({generation:result.generation,mode,lookback,reference:{code},records:[]}),path=join(directory,'result-'+mode+'-'+lookback+'-all-'+code+'.json');await writeFile(path,body);await writeFile(path+'.gz',gzipSync(body));}
    await writeFile(join(directory,'complete.json'),JSON.stringify({...result,completed:true}));
    if(value.dataPolicy.rawPublic===false&&value.universe&&value.references){
      const location=join(dir,'private','generations',result.generation);await mkdir(location,{recursive:true});
      const lines=[JSON.stringify({schema:'books.a-share.history.v1',generation:result.generation,sourceId:value.sourceId,day:value.day,asOf:value.asOf,total:value.universe.length,historyRequested:result.historyRequested,universePolicy:result.universePolicy,reference:{code:INDICES[0],bars:value.references.get(INDICES[0]).bars}})];
      if(value.historyRecords)for await(const row of value.historyRecords())lines.push(JSON.stringify(row));
      await writeFile(join(location,'history-all.ndjson'),lines.join('\n')+'\n');
    }
    return result;
  };
  return input;
}

test('429 reads full Retry-After and prevents every subsequent request, including after restart', async () => fixture(async dir => {
  let calls = 0;
  let db = openStore(join(dir, 'test.sqlite'));
  let fetch = createGuard({ db, now, fetch: async () => { calls++; return new Response('', { status: 429, headers: { 'Retry-After': '120' } }); } });
  await assert.rejects(fetch('https://example.test'), /429/);
  const hold = JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get('source-hold').value);
  assert.equal(hold.retryAfter, '2026-11-21T00:02:00.000Z');
  await assert.rejects(fetch('https://example.test'), /暂停/);
  db.close();
  db = openStore(join(dir, 'test.sqlite'));
  fetch = createGuard({ db, now, fetch: async () => { calls++; } });
  await assert.rejects(fetch('https://example.test'), /暂停/);
  assert.equal(calls, 1);
  db.close();
}));

test('418, 403 and 451 stop without fallback requests', async () => fixture(async dir => {
  for (const status of [418, 403, 451]) {
    const db = openStore(join(dir, status + '.sqlite'));
    let calls = 0;
    const fetch = createGuard({ db, fetch: async () => { calls++; return new Response('', { status }); } });
    await assert.rejects(fetch('https://example.test'), new RegExp(String(status)));
    await assert.rejects(fetch('https://other.test'), /暂停/);
    assert.equal(calls, 1);
    db.close();
  }
}));

test('all external requests share the minimum interval', async () => fixture(async dir => {
  const db = openStore(join(dir, 'test.sqlite')); let time = 0; const waits = [];
  const fetch = createGuard({ db, now: () => time, wait: async ms => { waits.push(ms); time += ms; }, fetch: async () => new Response('{}') });
  await fetch('https://example.test'); await fetch('https://example.test'); await fetch('https://example.test');
  assert.deepEqual(waits, [1500, 1500]); db.close();
}));

test('Retry-After HTTP date is retained', () => {
  assert.equal(retryAfter('Sat, 21 Nov 2026 00:10:00 GMT', now()), '2026-11-21T00:10:00.000Z');
  assert.equal(retryAfter('invalid', now()), null);
});

test('interrupted compute resumes same-day history; completed day skips all external requests', async () => fixture(async dir => {
  let historyCalls = 0, computes = 0;
  let externalCalls = 0;
  const input = options(dir, { fetch: async () => { externalCalls++; return Response.json({ updatedAt: asOf }); }, technicalFactory: () => ({ history: async () => { historyCalls++; return { status: 'ready', adjustment: 'qfq', bars: [], fetchedAt: new Date(now()).toISOString() }; } }), compute: async value => { computes++; assert.equal(value.sources.size, 1000); assert.equal(value.references.size, 3); if (computes === 1) throw Error('interrupted'); return { generation: '2026-11-20-1', day: value.day, asOf: value.asOf, total: 1000, ready: 1000 }; } });
  assert.equal((await collect(input)).attempt.status, 'failed');
  assert.equal(historyCalls, 1003);
  assert.equal((await collect(input)).attempt.resumed, 1003);
  assert.equal(historyCalls, 1003); assert.equal(computes, 2);
  assert.equal((await collect(input)).attempt.status, 'no_new_day'); assert.equal(externalCalls, 1);
  assert.equal(JSON.parse(await readFile(join(dir, 'current.json'))).day, latest.date);
}));

test('late market date fails before stock requests and retains last success', async () => fixture(async dir => {
  const old = { generation: '2026-11-19-1', day: '2026-11-19', asOf: '2026-11-19T08:00:00Z' };
  await writeFile(join(dir, 'current.json'), JSON.stringify(old));
  let calls = 0;
  const result = await collect(options(dir, { fetch: async () => Response.json({ updatedAt: '2026-11-19T08:00:00Z' }), technicalFactory: () => ({ history: () => { calls++; } }) }));
  assert.equal(result.attempt.status, 'failed'); assert.match(result.attempt.error, /未覆盖最近收盘日/);
  assert.equal(calls, 0); assert.deepEqual(JSON.parse(await readFile(join(dir, 'current.json'))), old);
}));

test('the normal source uses current official metadata and verified close time despite an expired quote roster',async()=>fixture(async dir=>{
  const old={updatedAt:'2026-11-11T08:00:00Z',stocks:[]},db=openStore(join(dir,'collector.sqlite'));db.prepare('INSERT INTO batches_v2 VALUES(?,?,?,?)').run(sourceId,'2026-11-11',old.updatedAt,JSON.stringify(old));db.close();
  let metadata=0,history=0;
  const input=options(dir,{technicalFactory:undefined,fetch:async url=>{assert.equal(String(url).includes('raw.githubusercontent.com'),false);return tickflowResponse(url);},universeFactory:async({day,now,fetch})=>{
    metadata++;assert.equal(day,latest.date);assert.equal(typeof fetch,'function');return {schema:universeSchema,day,retrievedAt:new Date(now()).toISOString(),universe:stocks,universePolicy:{sourceId:universeSourceId,historicalMembership:false,retrievedAt:new Date(now()).toISOString()}};
  },compute:async value=>{history=value.sources.size;assert.equal(value.asOf,latest.closeTime);assert.equal(value.snapshot.retrievedAt,new Date(now()).toISOString());return {generation:'2026-11-20-3',day:value.day,asOf:value.asOf,total:1000,ready:1000};}});
  const result=await collect(input);assert.equal(result.attempt.status,'complete');assert.equal(metadata,1);assert.equal(history,1000);assert.equal(result.attempt.requests,21);assert.equal(result.lastSuccess.universePolicy.historicalMembership,false);
}));

test('future or mismatched current roster cannot start historical requests or overwrite last success',async()=>fixture(async dir=>{
  const prior={generation:'2026-11-19-1',day:'2026-11-19'};await writeFile(join(dir,'current.json'),JSON.stringify(prior));
  for(const snapshot of [{schema:universeSchema,day:latest.date,retrievedAt:'2026-11-22T00:00:00Z',universe:stocks},{schema:universeSchema,day:'2026-11-19',retrievedAt:asOf,universe:stocks}]){
    let calls=0;const result=await collect(options(dir,{technicalFactory:undefined,universeFactory:async()=>snapshot,sourceFactory:()=>({historyBatch:async()=>{calls++;}})}));assert.equal(result.attempt.status,'failed');assert.match(result.attempt.error,/官方名册/);assert.equal(calls,0);assert.deepEqual(JSON.parse(await readFile(join(dir,'current.json'))),prior);
  }
}));

test('coverage below 80% does not precompute or overwrite last success', async () => fixture(async dir => {
  await writeFile(join(dir, 'current.json'), '{"generation":"2026-11-19-1"}');
  let computed = false;
  const result = await collect(options(dir, { technicalFactory: () => ({ history: async (stock, day, signal, settings) => settings.index ? { status: 'ready', bars: [] } : { status: 'unavailable', reason: '缺目标日' } }), compute: async () => { computed = true; } }));
  assert.equal(result.attempt.status, 'failed'); assert.match(result.attempt.error, /覆盖不足80%/); assert.equal(computed, false);
  assert.equal(JSON.parse(await readFile(join(dir, 'current.json'))).generation, '2026-11-19-1');
}));

test('unverified calendar makes zero external requests', async () => fixture(async dir => {
  let calls = 0;
  const result = await collect(options(dir, { calendar: { latestClosed: () => null }, fetch: async () => { calls++; } }));
  assert.match(result.attempt.error, /交易日历未核验/); assert.equal(calls, 0);
}));

test('failed precompute retains previous pointer and reports exact stage', async () => fixture(async dir => {
  await writeFile(join(dir, 'current.json'), '{"generation":"2026-11-19-1"}');
  const result = await collect(options(dir, { compute: async ({ onProgress }) => { onProgress({ stage: 'precomputing' }); throw Error('disk full'); } }));
  assert.equal(result.attempt.status, 'failed'); assert.equal(result.attempt.stage, 'precomputing'); assert.equal(result.attempt.error, 'disk full');
  assert.equal(JSON.parse(await readFile(join(dir, 'current.json'))).generation, '2026-11-19-1');
}));

test('stopping collection records a failure, retains last result and makes no subsequent request', async () => fixture(async dir => {
  await writeFile(join(dir, 'current.json'), '{"generation":"2026-11-19-1","day":"2026-11-19"}');
  const control = new AbortController(); let calls = 0;
  const result = await collect(options(dir, { signal: control.signal, technicalFactory: () => ({ history: async () => { calls++; control.abort(Error('任务被停止')); return { status: 'ready', bars: [] }; } }) }));
  assert.equal(result.attempt.status, 'failed'); assert.match(result.attempt.error, /任务被停止/); assert.equal(calls, 1);
  assert.equal(JSON.parse(await readFile(join(dir, 'current.json'))).day, '2026-11-19');
}));

test('transport failure ends the batch immediately rather than counting every stock as missing', async () => fixture(async dir => {
  let calls=0;
  const result=await collect(options(dir,{technicalFactory:()=>({history:async(stock,day,signal,settings)=>{calls++;return settings.index?{status:'ready',bars:[]}:{status:'unavailable',transportError:true,reason:'HTTP 501'};}})}));
  assert.equal(result.attempt.status,'failed');assert.match(result.attempt.error,/HTTP 501/);assert.equal(calls,4);assert.equal(result.attempt.checked,0);assert.equal(result.attempt.missing,0);
}));

function series(seed=100){
  const dates=[];for(let date=new Date(latest.date+'T00:00:00Z');dates.length<61;date.setUTCDate(date.getUTCDate()-1))if(![0,6].includes(date.getUTCDay()))dates.unshift(date.toISOString().slice(0,10));
  return {timestamp:dates.map(day=>Date.parse(day+'T00:00:00+08:00')),open:dates.map((_,i)=>seed+i/10),high:dates.map((_,i)=>seed+i/10+2),low:dates.map((_,i)=>seed+i/10-1),close:dates.map((_,i)=>seed+i/10+1),volume:dates.map((_,i)=>1000+i)};
}
function tickflowResponse(url){
  const parsed=new URL(url);
  if(parsed.hostname==='raw.githubusercontent.com')return Response.json({updatedAt:asOf});
  assert.equal(parsed.origin,'https://free-api.tickflow.org');
  const codes=parsed.searchParams.get('symbols').split(',');assert(codes.length<=50);
  return Response.json({data:Object.fromEntries(codes.map(code=>[code,series(100+Number(code.slice(0,6))%17)]))});
}
function publicationFixture(){
  const state={indices:Object.fromEntries(INDICES.map(code=>[code,'lag']))},calls=[];
  const request=async input=>{
    const url=new URL(input),codes=url.searchParams.get('symbols')?.split(',')||[];calls.push({path:url.pathname,codes});
    if(url.pathname.includes('/exchanges/')){
      const exchange=url.pathname.split('/')[3],data=Array.from({length:500},(_,i)=>{const code=String((exchange==='SH'?600000:0)+i).padStart(6,'0');return {code,symbol:code+'.'+exchange,exchange,region:'CN',type:'stock',name:'合成名册'+i};});
      return Response.json({exchange,count:data.length,data});
    }
    const data={};for(const code of codes){
      const status=state.indices[code]||'ready';if(status==='absent')continue;
      const raw=series();if(status==='lag'){
        const dates=[];for(let date=new Date('2026-11-19T00:00:00Z');dates.length<61;date.setUTCDate(date.getUTCDate()-1))if(![0,6].includes(date.getUTCDay()))dates.unshift(date.toISOString().slice(0,10));
        raw.timestamp=dates.map(day=>Date.parse(day+'T00:00:00+08:00'));
      }
      data[code]=raw;
    }
    return Response.json({data});
  };
  return {state,calls,request};
}
async function previousPublication(dir){
  const value=await options(dir,{compute:async()=>({generation:'2026-11-19-1',day:'2026-11-19',asOf:'2026-11-19T07:00:00.000Z',total:1000,ready:999})}).compute({sourceId,dataPolicy});
  await writeFile(join(dir,'current.json'),JSON.stringify(value));return value;
}

test('missing target-day indices wait without stock scans, retain all three diagnostics, and publish only after the source becomes ready',async()=>fixture(async dir=>{
  const old=await previousPublication(dir),pointer=await readFile(join(dir,'current.json')),f=publicationFixture();let computes=0;
  const input=options(dir,{technicalFactory:undefined,universeFactory:undefined,fetch:f.request,compute:async value=>{computes++;return {generation:'2026-11-20-1',day:value.day,asOf:value.asOf,total:value.universe.length,ready:value.sources.size};}});
  const first=await collect(input);assert.equal(first.attempt.status,'waiting_source');assert.equal(first.attempt.stage,'indices');assert.equal(first.attempt.requests,3);assert.equal(first.attempt.checked,0);assert.equal(first.attempt.error,null);assert.equal(first.attempt.errorDetails,null);assert.match(first.attempt.message,/来源尚未发布/);assert.equal(computes,0);assert.deepEqual(first.lastSuccess,old);assert.deepEqual(await readFile(join(dir,'current.json')),pointer);
  assert.equal(first.attempt.sourcePending.requestedDay,latest.date);assert.equal(first.attempt.sourcePending.observedAt,new Date(now()).toISOString());assert.equal(first.attempt.sourcePending.indices.length,3);
  for(const item of first.attempt.sourcePending.indices){assert.equal(item.sourceDay,'2026-11-19');assert.equal(item.fetchedAt,new Date(now()).toISOString());assert.equal(item.diagnostic.code,'target_day_missing');assert.equal(item.status,'unavailable');assert.equal('bars' in item,false);}
  const db=openStore(join(dir,'collector.sqlite')),saved=db.prepare('SELECT source_json FROM history_v2 WHERE source_id=?').all(sourceId);db.close();assert.equal(saved.length,3);assert(saved.every(row=>JSON.parse(row.source_json).diagnostic.code==='target_day_missing'));
  const again=await collect({...input,now:()=>now()+600000});assert.equal(again.attempt.status,'waiting_source');assert.equal(again.attempt.requests,1);assert.equal(f.calls.length,4);assert(f.calls.filter(call=>call.codes.length).every(call=>call.codes.every(code=>INDICES.includes(code))));assert.equal(computes,0);
  for(const code of INDICES)f.state.indices[code]='ready';const complete=await collect({...input,now:()=>now()+1200000});assert.equal(complete.attempt.status,'complete');assert.equal(complete.attempt.requests,21);assert.equal(computes,1);assert.equal(complete.lastSuccess.day,latest.date);assert.notDeepEqual(await readFile(join(dir,'current.json')),pointer);
  const count=f.calls.length;assert.equal((await collect({...input,now:()=>now()+1800000})).attempt.status,'no_new_day');assert.equal(f.calls.length,count);assert.equal(computes,1);
}));

test('a mixed ready/pending index probe resumes ready indices and keeps source holds intact',async()=>fixture(async dir=>{
  await previousPublication(dir);const pointer=await readFile(join(dir,'current.json')),f=publicationFixture();f.state.indices[INDICES[0]]='ready';
  const input=options(dir,{technicalFactory:undefined,universeFactory:undefined,fetch:f.request});
  const first=await collect(input);assert.equal(first.attempt.status,'waiting_source');assert.deepEqual(first.attempt.sourcePending.indices.map(item=>item.sourceDay),[latest.date,'2026-11-19','2026-11-19']);
  const hold={reason:'HTTP 429',retryAfter:'2026-11-21T01:00:00Z'},db=openStore(join(dir,'collector.sqlite'));db.prepare('INSERT INTO settings VALUES(?,?)').run('source-hold:'+sourceId,JSON.stringify(hold));db.close();
  const callCount=f.calls.length,held=await collect(input);assert.equal(held.attempt.status,'failed');assert.match(held.attempt.error,/来源访问已暂停/);assert.equal(held.attempt.requests,0);assert.equal(f.calls.length,callCount);assert.deepEqual(await readFile(join(dir,'current.json')),pointer);
  const check=openStore(join(dir,'collector.sqlite'));assert.deepEqual(JSON.parse(check.prepare('SELECT value FROM settings WHERE key=?').get('source-hold:'+sourceId).value),hold);check.close();
}));

test('mixed ready/pending indices later fetch only the missing index pair before a full collection',async()=>fixture(async dir=>{
  await previousPublication(dir);const f=publicationFixture();f.state.indices[INDICES[0]]='ready';const input=options(dir,{technicalFactory:undefined,universeFactory:undefined,fetch:f.request});
  assert.equal((await collect(input)).attempt.status,'waiting_source');const before=f.calls.length;for(const code of INDICES)f.state.indices[code]='ready';
  const result=await collect({...input,now:()=>now()+600000});assert.equal(result.attempt.status,'complete');assert.equal(result.attempt.resumed,1);assert.equal(result.attempt.requests,21);assert.deepEqual(f.calls[before].codes,INDICES.slice(1));assert.equal(f.calls.filter(call=>call.path.includes('/exchanges/')).length,2);
}));

test('an unavailable index with a different diagnosis remains a hard failure even alongside target-day lag',async()=>fixture(async dir=>{
  await previousPublication(dir);const pointer=await readFile(join(dir,'current.json')),f=publicationFixture();f.state.indices[INDICES[1]]='absent';let computes=0;
  const result=await collect(options(dir,{technicalFactory:undefined,universeFactory:undefined,fetch:f.request,compute:async()=>{computes++;}}));
  assert.equal(result.attempt.status,'failed');assert.equal(result.attempt.stage,'indices');assert.match(result.attempt.error,/000001.SH.*来源未返回/);assert.equal(result.attempt.sourcePending,undefined);assert.equal(result.attempt.requests,3);assert.equal(result.attempt.checked,0);assert.equal(computes,0);assert.deepEqual(await readFile(join(dir,'current.json')),pointer);assert(f.calls.filter(call=>call.codes.length).every(call=>call.codes.every(code=>INDICES.includes(code))));
}));

test('after-close timer checks every ten minutes from 15:10 through 23:50 without a 15:00 run',async()=>{
  const timer=await readFile(new URL('../server/books-a-share-daily.timer',import.meta.url),'utf8');
  assert.deepEqual(timer.split('\n').filter(line=>line.startsWith('OnCalendar=')),['OnCalendar=Mon..Fri *-*-* 15:10/10:00 Asia/Shanghai','OnCalendar=Mon..Fri *-*-* 16..23:00/10:00 Asia/Shanghai']);assert.match(timer,/Persistent=true/);assert.match(SCHEDULE,/15:10–23:50.*每10分钟/);assert.match(SCHEDULE,/来源就绪/);
});

test('the real CLI exits successfully while waiting for source data and skips saved-scheme execution',async()=>fixture(async dir=>{
  await previousPublication(dir);const pointer=await readFile(join(dir,'current.json')),booksDb=join(dir,'books.sqlite'),db=openStore(booksDb);db.close();
  const preload=`
    Date.now=()=>${now()};
    globalThis.fetch=async input=>{
      const url=new URL(input);
      if(url.pathname.includes('/exchanges/')){
        const exchange=url.pathname.split('/')[3],data=Array.from({length:500},(_,i)=>{const code=String((exchange==='SH'?600000:0)+i).padStart(6,'0');return {code,symbol:code+'.'+exchange,exchange,region:'CN',type:'stock',name:'synthetic-'+i};});
        return Response.json({exchange,count:data.length,data});
      }
      const dates=[];for(let time=Date.parse('2026-11-19T00:00:00Z');dates.length<61;time-=86400000)if(![0,6].includes(new Date(time).getUTCDay()))dates.unshift(new Date(time).toISOString().slice(0,10));
      const series={timestamp:dates.map(day=>Date.parse(day+'T00:00:00+08:00')),open:dates.map(()=>100),high:dates.map(()=>102),low:dates.map(()=>99),close:dates.map(()=>101),volume:dates.map(()=>1000)};
      return Response.json({data:Object.fromEntries(url.searchParams.get('symbols').split(',').map(code=>[code,series]))});
    };
  `;
  const result=await new Promise((complete,reject)=>{
    const child=spawn(process.execPath,['--max-old-space-size=192','--import','data:text/javascript,'+encodeURIComponent(preload),resolve('server/a-share-daily.mjs')],{cwd:resolve('.'),env:{...process.env,BOOKS_SITE_DIR:resolve('.'),BOOKS_A_SHARE_DIR:dir,BOOKS_DB:booksDb,A_SHARE_ARCHIVE_RESERVE_BYTES:'1',A_SHARE_BATCH_RESERVE_BYTES:'1'}});let stdout='',stderr='';
    child.stdout.on('data',chunk=>{stdout+=chunk;});child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-8000);});child.once('error',reject);child.once('close',(code,signal)=>complete({code,signal,stdout,stderr}));
  });
  assert.equal(result.code,0,result.stderr);assert.equal(result.signal,null);const receipt=JSON.parse(result.stdout.trim());assert.equal(receipt.attempt.status,'waiting_source');assert.equal(receipt.attempt.requests,3);assert.equal(receipt.schemes,undefined);assert.equal(receipt.attempt.sourcePending.indices.length,3);assert.deepEqual(await readFile(join(dir,'current.json')),pointer);
}));
test('default source batches all main-board records including risk names through one guard, keeps legacy cache private and skips only completed same-source days',async()=>fixture(async dir=>{
  const db=openStore(join(dir,'collector.sqlite'));db.prepare('INSERT INTO history VALUES(?,?,?,?)').run(latest.date,stocks[0].code,asOf,JSON.stringify({status:'ready',bars:[{close:999999}]}));db.close();
  let computes=0;const requests=[],waits=[],rows=stocks.map((stock,i)=>({...stock,name:i===0?'*ST测试':stock.name}));
  const input=options(dir,{technicalFactory:undefined,wait:async ms=>waits.push(ms),fetch:async url=>{requests.push(String(url));return tickflowResponse(url);},pool:{build:value=>({day:value.updatedAt.slice(0,10),rows}),select:(values,settings)=>{assert.equal(settings.excludeRiskNames,false);return values;}},compute:async value=>{
    computes++;assert.equal(value.sourceId,sourceId);assert.equal(value.dataPolicy.rawPublic,false);assert.equal(value.universe.length,1000);assert.equal(value.universe[0].name,'*ST测试');assert.equal(value.references.size,3);assert.equal(value.sources.get(stocks[0].code).bars.length,61);assert.notEqual(value.sources.get(stocks[0].code).bars[0].close,999999);
    for(const [code,source]of value.references){assert.equal(source.sourceId,sourceId);assert.equal(source.adjustment,'index');assert.equal(source.bars.at(-1).date,latest.date);assert(INDICES.includes(code));}
    return {generation:'2026-11-20-2',day:value.day,asOf:value.asOf,total:value.universe.length,ready:value.sources.size};
  }});
  const result=await collect(input);assert.equal(result.attempt.status,'complete');assert.equal(result.attempt.checked,1000);assert.equal(result.attempt.resumed,0);assert.equal(result.attempt.requests,22);
  assert.equal(result.lastSuccess.barSchema,barSchema);
  assert.equal(requests.filter(url=>url.includes('tickflow')).length,21);assert(requests.every(url=>!url.includes('gtimg')&&!url.includes('finance.qq')));assert.equal(waits.length,21);assert(waits.every(ms=>ms===1500));
  const check=openStore(join(dir,'collector.sqlite'));assert.equal(check.prepare('SELECT count(*) AS n FROM history').get().n,1);assert.equal(check.prepare('SELECT count(*) AS n FROM history_v2 WHERE source_id=?').get(sourceId).n,1003);check.close();
  assert.equal((await collect(input)).attempt.status,'no_new_day');assert.equal(requests.length,22);
  await rm(join(dir,'generations','2026-11-20-2','result-strength-60-all-399001.SZ.json.gz'));
  const rebuilt=await collect(input);assert.equal(rebuilt.attempt.status,'complete');assert.equal(rebuilt.attempt.resumed,1003);assert.equal(computes,2);assert.equal(requests.length,22);
}));
test('same-day close-only caches are upgraded through the existing guarded source without erasing the last completed result on failure',async()=>fixture(async dir=>{
  const input=options(dir,{technicalFactory:undefined,fetch:tickflowResponse});
  const first=await collect(input);assert.equal(first.attempt.status,'complete');assert.equal(first.lastSuccess.barSchema,barSchema);
  const pointer={...first.lastSuccess};delete pointer.barSchema;
  const markerPath=join(dir,'generations',pointer.generation,'complete.json'),marker=JSON.parse(await readFile(markerPath));delete marker.barSchema;
  await writeFile(join(dir,'current.json'),JSON.stringify(pointer));await writeFile(markerPath,JSON.stringify(marker));
  const db=openStore(join(dir,'collector.sqlite'));
  const rows=db.prepare('SELECT code,source_json FROM history_v2 WHERE source_id=?').all(sourceId);
  for(const row of rows){const record=JSON.parse(row.source_json);record.bars=record.bars.map(({date,close,volume})=>({date,close,volume}));db.prepare('UPDATE history_v2 SET source_json=? WHERE source_id=? AND code=?').run(JSON.stringify(record),sourceId,row.code);}
  db.close();
  let calls=0;const failed=await collect({...input,fetch:async()=>{calls++;return new Response('',{status:501});}});
  assert.equal(failed.attempt.status,'failed');assert.equal(calls,1);assert.equal(failed.attempt.resumed,0);assert.deepEqual(JSON.parse(await readFile(join(dir,'current.json'))),pointer);
  const upgraded=await collect(input);assert.equal(upgraded.attempt.status,'complete');assert.equal(upgraded.attempt.requests,21);assert.equal(upgraded.attempt.resumed,0);assert.equal(upgraded.lastSuccess.barSchema,barSchema);
  const check=openStore(join(dir,'collector.sqlite'));assert.equal(check.prepare('SELECT count(*) AS n FROM history_v2 WHERE source_id=?').get(sourceId).n,1003);
  for(const row of check.prepare('SELECT source_json FROM history_v2 WHERE source_id=?').all(sourceId))assert.equal(hasOHLC(JSON.parse(row.source_json).bars),true);
  check.close();assert.equal((await collect(input)).attempt.status,'no_new_day');
}));
test('an injected ready source with incomplete OHLC cannot be published or overwrite the prior pointer',async()=>fixture(async dir=>{
  const old={generation:'2026-11-19-1',day:'2026-11-19'};await writeFile(join(dir,'current.json'),JSON.stringify(old));
  const sourceFactory=()=>({historyBatch:async(rows,day,{index})=>new Map(rows.map(stock=>[stock.code,{status:'ready',sourceId,day,adjustment:index?'index':'qfq',bars:[{date:day,close:1,volume:1}],fetchedAt:new Date(now()).toISOString()}]))});
  const result=await collect(options(dir,{technicalFactory:undefined,sourceFactory,fetch:tickflowResponse}));
  assert.equal(result.attempt.status,'failed');assert.match(result.attempt.error,/开高低收/);assert.equal(result.attempt.checked,0);assert.deepEqual(JSON.parse(await readFile(join(dir,'current.json'))),old);
}));
test('a failed batch preserves exact successful codes and frozen snapshot for source-aware continuation without inventing remaining missing rows',async()=>fixture(async dir=>{
  let calls=0,failed=true;
  const input=options(dir,{technicalFactory:undefined,fetch:async url=>{
    calls++;const parsed=new URL(url);if(failed&&parsed.hostname==='free-api.tickflow.org'&&parsed.searchParams.get('symbols').split(',')[0]===stocks[50].code)return new Response('',{status:501});
    if(!failed)assert.notEqual(parsed.hostname,'raw.githubusercontent.com','resume uses frozen source/day snapshot');return tickflowResponse(url);
  }});
  const first=await collect(input);assert.equal(first.attempt.status,'failed');assert.equal(first.attempt.checked,50);assert.equal(first.attempt.missing,0);assert.match(first.attempt.error,/501/);assert.equal(calls,4);
  failed=false;const second=await collect(input);assert.equal(second.attempt.status,'complete');assert.equal(second.attempt.resumed,53);assert.equal(second.attempt.checked,1000);assert.equal(second.attempt.requests,19);assert.equal(second.lastSuccess.asOf,asOf);
  const check=openStore(join(dir,'collector.sqlite'));assert.equal(check.prepare('SELECT as_of FROM batches_v2 WHERE source_id=? AND day=?').get(sourceId,latest.date).as_of,asOf);assert.equal(check.prepare('SELECT count(*) AS n FROM history_v2 WHERE source_id=?').get(sourceId).n,1003);check.close();
}));
test('a same-day pointer from another source cannot suppress the new provider, and an unfinished compute cannot publish',async()=>fixture(async dir=>{
  const old={generation:'2026-11-20-1',day:latest.date,asOf,total:1000,ready:1000,sourceId:'tencent-public-history-v1',fullMarket:true};
  await writeFile(join(dir,'current.json'),JSON.stringify(old));await mkdir(join(dir,'generations',old.generation),{recursive:true});await writeFile(join(dir,'generations',old.generation,'complete.json'),JSON.stringify({...old,completed:true}));
  let called=false;const input=options(dir,{technicalFactory:undefined,fetch:tickflowResponse});
  input.compute=async value=>{called=true;return {generation:'2026-11-20-2',day:value.day,asOf:value.asOf,total:1000,ready:1000,sourceId};};
  const result=await collect(input);assert.equal(called,true);assert.equal(result.attempt.status,'failed');assert.match(result.attempt.error,/未完整结束/);assert.deepEqual(JSON.parse(await readFile(join(dir,'current.json'))),old);
}));
test('429 persists only its provider hold and prevents every automatic continuation request',async()=>fixture(async dir=>{
  const db=openStore(join(dir,'collector.sqlite'));db.prepare('INSERT INTO settings VALUES(?,?)').run('source-hold',JSON.stringify({reason:'旧腾讯停止记录'}));db.close();
  let requests=0;const input=options(dir,{technicalFactory:undefined,fetch:async url=>{requests++;return String(url).includes('tickflow')?new Response('',{status:429,headers:{'Retry-After':'120'}}):tickflowResponse(url);}});
  const first=await collect(input);assert.equal(first.attempt.status,'failed');assert.match(first.attempt.error,/429/);assert.equal(first.attempt.checked,0);assert.equal(requests,2);
  const next=await collect(input);assert.equal(next.attempt.status,'failed');assert.match(next.attempt.error,/暂停/);assert.equal(requests,2);
  const check=openStore(join(dir,'collector.sqlite'));assert.equal(JSON.parse(check.prepare('SELECT value FROM settings WHERE key=?').get('source-hold:'+sourceId).value).retryAfter,'2026-11-21T00:02:00.000Z');assert.equal(JSON.parse(check.prepare('SELECT value FROM settings WHERE key=?').get('source-hold').value).reason,'旧腾讯停止记录');check.close();
}));
test('batch transport diagnostics are preserved with zero fake progress or additional source requests',async()=>fixture(async dir=>{
  const details={sourceId,url:'https://free-api.tickflow.org/v1/klines/batch',httpStatus:501,contentType:'text/plain',server:'test',retryAfter:null,summary:'upstream unavailable'};
  let batches=0;const input=options(dir,{technicalFactory:undefined,sourceFactory:()=>({historyBatch:async()=>{batches++;throw Object.assign(Error('TickFlow HTTP 501'),{transportError:true,details});}})});
  const result=await collect(input);assert.equal(batches,1);assert.equal(result.attempt.status,'failed');assert.equal(result.attempt.checked,0);assert.equal(result.attempt.missing,0);assert.deepEqual(result.attempt.errorDetails,details);
  const status=JSON.parse(await readFile(join(dir,'status.json')));assert.deepEqual(status.attempt.errorDetails,details);await assert.rejects(readFile(join(dir,'current.json')),/ENOENT/);
}));
test('public precomputation contains derived metrics only while raw bars stay private and risk-name eligibility never shrinks the collected universe',async()=>fixture(async dir=>{
  const raw=series(),bars=raw.timestamp.map(stamp=>({date:new Date(stamp+8*3600000).toISOString().slice(0,10),close:100,volume:100}));
  [99,99,99,99,99,99.5,100,100.5,101,101.5].forEach((close,i)=>{bars[bars.length-10+i].close=close;});
  for(const bar of bars)Object.assign(bar,{open:bar.close-.1,high:bar.close+.2,low:bar.close-.2});
  const universe=stocks.slice(0,40).map((stock,i)=>({...stock,name:i===0?'*ST测试':stock.name})),sources=new Map(universe.map(stock=>[stock.code,{status:'ready',sourceId,day:latest.date,adjustment:'qfq',adjustmentMethod:'比例前复权',volumeUnit:'手',bars,fetchedAt:new Date(now()).toISOString()}]));
  const references=new Map(INDICES.map((code,i)=>[code,{status:'ready',sourceId,adjustment:'index',bars:bars.map(bar=>({...bar,open:bar.open*(i+1),high:bar.high*(i+1),low:bar.low*(i+1),close:bar.close*(i+1)})),fetchedAt:new Date(now()).toISOString()}]));
  const input={dir,siteDir:resolve('.'),snapshot:{updatedAt:asOf,stocks:[{price:987654321}]},universe,sources,references,sourceId,dataPolicy,day:latest.date,asOf,startedAt:asOf,now};
  const published=await precompute(input);
  assert.equal(published.signalChartVersion,signalChartVersion);
  assert.equal(published.entrySummary.signalChartVersion,signalChartVersion);
  const mainChart=JSON.parse(await readFile(join(dir,'generations',published.generation,'signals',universe[1].code+'.json')));
  assert.equal(mainChart.generation,published.generation);assert.equal(mainChart.chartAvailable,true);assert.doesNotMatch(JSON.stringify(mainChart),/"(?:bars|open|high|low|close|volume)"/);
  const location=join(dir,'generations',published.generation),files=await readdir(location);assert.equal(files.some(name=>name.startsWith('dataset-')||name.startsWith('market.')),false);
  assert.equal(published.dataPolicy.rawPublic,false);assert.equal(published.sourceId,sourceId);assert.equal(published.barSchema,barSchema);assert.equal(published.total,40);assert.equal(published.coverage,1);
  const privateData=JSON.parse(await readFile(join(dir,'private','generations',published.generation,'dataset-all-000300.SH.json')));assert.equal(privateData.records.length,40);assert.deepEqual(privateData.records[0].source.bars,bars);assert.equal(privateData.barSchema,barSchema);
  assert.equal(Object.hasOwn(privateData,'dataPolicy'),false);assert.equal(Object.hasOwn(privateData,'sourceId'),false);
  const model=(await import('../control/model.js')).default,engine=(await import('../screening/trend-screen.js')).default;assert.equal(model.normalizeDataset(privateData).records.length,40);
  for(const mode of ['consensus','market','strength'])for(const lookback of [20,60]){
    const value=JSON.parse(await readFile(join(location,'result-'+mode+'-'+lookback+'-all-000300.SH.json')));
    assert.equal(value.records.length,40);assert.equal(value.sourceId,sourceId);assert.equal(value.dataPolicy.rawPublic,false);assert.equal(value.records[0].result.matched,false);assert.match(value.records[0].result.reason,/风险名称/);assert.doesNotMatch(JSON.stringify(value),/startClose|endClose|987654321|"bars"/);
    assert(value.records.every(record=>record.result.status!=='ready'||record.result.metrics.endAt===latest.date));
    assert.equal(value.patternVersion,patterns.version);assert.equal(value.patternProfile.id,'daily-close-volume-v1');assert.equal(value.patternDefinitions.length,16);
    assert(value.records.every(record=>record.patterns.version===value.patternVersion&&record.patterns.day===latest.date&&record.patterns.lookback===lookback));
    for(const record of value.records){
      const facts=record.patterns.facts,m=record.result.metrics,window=bars.slice(-lookback-1).map(bar=>bar.close),range=(Math.max(...window)/Math.min(...window)-1)*100;
      assert.equal(facts.version,patterns.version);assert.equal(facts.day,value.day);assert.equal(facts.lookback,lookback);assert.equal(facts.sampleCount,bars.length);assert.deepEqual(facts.profile,patterns.profile);
      assert.deepEqual(patterns.classifyFacts({facts,day:value.day,lookback}).labels,record.patterns.labels);
      assert.doesNotMatch(JSON.stringify(facts),/"(?:bars|prices|volumes|close|price|high|low|open|ma5|ma20|volumeAvg5|volumeAvgPrevious20)"/);
      assert(Math.abs(m.periodRangePercent-range)<1e-10);assert.equal(m.crossSearchDays,20);assert(m.crossAgeDays===null||Number.isInteger(m.crossAgeDays)&&m.crossAgeDays>=0&&m.crossAgeDays<m.crossSearchDays);
      assert.equal(typeof m.periodRangePercent,'number');assert.equal(typeof m.crossSearchDays,'number');
    }
    const risk=value.records[0].result,normal=value.records[1].result;
    assert.equal(risk.candidateMatched,true);assert.equal(risk.eligible,false);assert.equal(risk.baseMatched,false);assert.deepEqual(risk.eligibilityCodes,['risk_name']);assert.equal(normal.candidateMatched,true);assert.equal(normal.eligible,true);assert.equal(normal.matched,true);assert.equal(risk.marketQualified,normal.marketQualified);
    const heated=engine.applyLimits(risk,{enabled:true},lookback),restored=engine.applyLimits(heated,{enabled:false},lookback);
    assert.equal(restored.candidateMatched,true);assert.equal(restored.matched,false);assert.equal(restored.eligible,false);assert.match(restored.reason,/风险名称/);assert.deepEqual(restored.eligibilityCodes,['risk_name']);assert.equal(engine.applyLimits(normal,{enabled:true},lookback).matched,true);
  }
  for(const code of INDICES){const raw=JSON.parse(await readFile(join(dir,'private','generations',published.generation,'dataset-all-'+code+'.json')));assert.equal(raw.reference.bars[0].close,references.get(code).bars[0].close);}
  const next=await precompute({...input,now:()=>now()+1});
  for(const mode of ['consensus','market','strength'])for(const lookback of [20,60]){
    const value=JSON.parse(await readFile(join(dir,'generations',next.generation,'result-'+mode+'-'+lookback+'-all-000300.SH.json')));
    const cached=engine.applyLimits(value.records[0].result,{enabled:false},lookback);
    assert.equal(cached.candidateMatched,true);assert.equal(cached.eligible,false);assert.equal(cached.matched,false);assert.deepEqual(cached.eligibilityCodes,['risk_name']);
  }
}));

async function privateReplay(dir){
  const raw=series(),bars=raw.timestamp.map((stamp,i)=>({date:new Date(stamp+8*3600000).toISOString().slice(0,10),close:raw.close[i],volume:raw.volume[i]})),fetchedAt=new Date(now()).toISOString();
  const records=stocks.map((stock,i)=>({stock,source:i===stocks.length-1?{status:'unavailable',sourceId,day:latest.date,bars:[],adjustment:null,fetchedAt,reason:'缺少原始日线'}:{status:'ready',sourceId,day:latest.date,bars,adjustment:'qfq',adjustmentMethod:'比例前复权',volumeUnit:'手',fetchedAt}}));
  const dataset={schema:'books.research.dataset.v1',day:latest.date,asOf,completed:true,collectionStatus:'complete',expectedCount:stocks.length,totalUniverseCount:stocks.length,universe:stocks,records};
  const writer=options(dir,{compute:async()=>({generation:'2026-11-20-1',day:latest.date,asOf,total:stocks.length,ready:stocks.length-1})}).compute;
  const previous=await writer({sourceId,dataPolicy});
  await writeFile(join(dir,'current.json'),JSON.stringify(previous));
  const location=join(dir,'private','generations',previous.generation);await mkdir(location,{recursive:true});
  for(const [index,code]of INDICES.entries())await writeFile(join(location,'dataset-all-'+code+'.json'),JSON.stringify({...dataset,reference:{code,adjustment:'index',bars:bars.map(bar=>({...bar,close:bar.close*(index+1)})),fetchedAt}}));
  await writeFile(join(dir,'status.json'),'中止或完成的原始采集回执保持不变');
  return {previous,dataset,location};
}
test('offline replay bypasses same-day collection skip, publishes complete derived pattern profiles and preserves source dates and collection receipts',async t=>fixture(async dir=>{
  const f=await privateReplay(dir),before=await readFile(join(f.location,'dataset-all-000300.SH.json'),'utf8');
  t.mock.method(globalThis,'fetch',()=>{throw Error('offline replay must not request external data');});
  const replay=await recomputeFromCache({dir,siteDir:resolve('.'),now:()=>now()+1000});
  assert.equal(replay.attempt.jobType,'recompute');assert.equal(replay.attempt.status,'complete');assert.equal(replay.attempt.requests,0);assert.equal(replay.lastSuccess.recomputedFrom,f.previous.generation);assert.equal(replay.lastSuccess.patternVersion,patterns.version);assert.equal(replay.lastSuccess.patternProfile.id,'daily-close-volume-v1');
  assert.equal(replay.lastSuccess.barSchema,'close-volume-v1');
  assert.equal(replay.lastSuccess.day,latest.date);assert.equal(replay.lastSuccess.asOf,asOf);assert.equal(replay.lastSuccess.total,1000);assert.equal(replay.lastSuccess.ready,999);
  assert.equal(await readFile(join(dir,'status.json'),'utf8'),'中止或完成的原始采集回执保持不变');assert.equal(await readFile(join(f.location,'dataset-all-000300.SH.json'),'utf8'),before);
  assert.equal(JSON.parse(await readFile(join(dir,'current.json'))).generation,replay.lastSuccess.generation);
  const marker=JSON.parse(await readFile(join(dir,'generations',replay.lastSuccess.generation,'complete.json')));assert.equal(marker.recomputedFrom,f.previous.generation);assert.equal(marker.completed,true);
  const policyDb=openStore(join(dir,'collector.sqlite')),policyBefore=policyDb.prepare("SELECT value FROM settings WHERE key LIKE 'entry-policy-known-at:%'").get().value;policyDb.close();
  assert.equal(policyBefore,new Date(now()+1000).toISOString());
  let policyAfter,nextSessionDay;
  await assert.rejects(recomputeFromCache({dir,siteDir:resolve('.'),now:()=>now()+2000,compute:async options=>{policyAfter=options.policyKnownAt;nextSessionDay=options.nextSessionDay;throw Error('check metadata only');}}),/check metadata only/);
  assert.equal(policyAfter,policyBefore);assert.equal(nextSessionDay,'2026-11-23');
  for(const code of INDICES)for(const mode of ['consensus','market','strength'])for(const lookback of [20,60]){
    const value=JSON.parse(await readFile(join(dir,'generations',replay.lastSuccess.generation,'result-'+mode+'-'+lookback+'-all-'+code+'.json')));
    assert.equal(value.records.length,1000);assert.equal(value.patternDefinitions.length,16);assert.equal(value.records[0].fetchedAt,new Date(now()).toISOString());assert.equal(value.dataPolicy.rawPublic,false);
    assert.equal(value.patternVersion,patterns.version);assert.equal(value.records[0].patterns.facts.version,patterns.version);assert.equal(value.records[0].patterns.facts.day,value.day);assert.equal(value.records[0].patterns.facts.lookback,lookback);assert.deepEqual(value.records[0].patterns.facts.profile,patterns.profile);
    assert.equal(value.records.at(-1).patterns.status,'unavailable');assert.equal(value.records.at(-1).patterns.labels.length,0);
    assert.doesNotMatch(JSON.stringify(value),/"bars"|"startClose"|"endClose"/);
  }
}));
test('offline replay rejects inconsistent private calendars, sources or incomplete universes before compute and keeps the published pointer',async()=>fixture(async dir=>{
  const f=await privateReplay(dir),pointer=await readFile(join(dir,'current.json'),'utf8'),path=join(f.location,'dataset-all-000001.SH.json'),original=JSON.parse(await readFile(path));let computes=0;
  for(const change of [data=>{data.reference.code='399001.SZ';},data=>{data.records[0].source.sourceId='another-source';},data=>{data.records.pop();},data=>{data.records[0].source.bars[1].close+=1;},data=>{[data.records[0],data.records[1]]=[data.records[1],data.records[0]];},data=>{[data.universe[0],data.universe[1]]=[data.universe[1],data.universe[0]];}]){
    const invalid=JSON.parse(JSON.stringify(original));change(invalid);await writeFile(path,JSON.stringify(invalid));
    await assert.rejects(recomputeFromCache({dir,siteDir:resolve('.'),compute:async()=>{computes++;}}));assert.equal(computes,0);assert.equal(await readFile(join(dir,'current.json'),'utf8'),pointer);
  }
}));

test('offline replay loads and validates 3460 by 61 synthetic OHLC records within a 192MB old-space subprocess',async t=>fixture(async dir=>{
  const count=3460,generation='2026-11-20-192',universe=Array.from({length:count},(_,i)=>({code:String(600000+i)+'.SH',name:'固定合成测试'+i,sector:'测试',exchange:'SH'}));
  const sourceSeries=series(),bars=sourceSeries.timestamp.map((stamp,i)=>({date:new Date(stamp+8*3600000).toISOString().slice(0,10),open:100.1234+i/100,high:102.5678+i/100,low:99.1234+i/100,close:101.4321+i/100,volume:1000123+i}));
  const fetchedAt=new Date(now()).toISOString(),records=universe.map(stock=>({stock,source:{sourceId,day:latest.date,status:'ready',adjustment:'qfq',adjustmentMethod:'比例前复权',volumeUnit:'手',fetchedAt,bars}}));
  const location=join(dir,'private','generations',generation),publicDir=join(dir,'generations',generation);await mkdir(location,{recursive:true});await mkdir(publicDir,{recursive:true});
  const marker={generation,sourceId,dataPolicy,barSchema,day:latest.date,asOf,total:count,ready:count,fullMarket:true};await writeFile(join(dir,'current.json'),JSON.stringify(marker));await writeFile(join(publicDir,'complete.json'),JSON.stringify({...marker,completed:true}));
  for(const code of INDICES){
    const dataset={schema:'books.research.dataset.v1',day:latest.date,asOf,completed:true,collectionStatus:'complete',expectedCount:count,totalUniverseCount:count,universe,records,reference:{code,adjustment:'index',bars,fetchedAt}};
    await writeFile(join(location,'dataset-all-'+code+'.json'),JSON.stringify(dataset));
    for(const mode of ['consensus','market','strength'])for(const lookback of [20,60])for(const suffix of ['.json','.json.gz'])await writeFile(join(publicDir,'result-'+mode+'-'+lookback+'-all-'+code+suffix),'storage fixture');
  }
  const pointer=await readFile(join(dir,'current.json')),script=`
    import assert from 'node:assert/strict';
    import {recomputeFromCache} from ${JSON.stringify(new URL('../server/a-share-daily.mjs',import.meta.url).href)};
    globalThis.fetch=()=>{throw Error('memory probe cannot read a source');};
    let loaded=false;
    await assert.rejects(recomputeFromCache({dir:process.argv[1],siteDir:process.argv[2],now:()=>${now()},compute:async input=>{
      assert.equal(input.sources.size,3460);assert.equal(input.universe.length,3460);assert.equal(input.references.size,3);
      assert.equal(input.sources.get('600000.SH').bars.length,61);assert.equal(input.sources.get('600000.SH').volumeUnit,'手');assert.equal(input.sources.get('600000.SH').adjustmentMethod,'比例前复权');
      assert(Math.abs(input.sources.get('603459.SH').bars[60].close-102.0321)<1e-10);assert.equal(input.day,'2026-11-20');assert.equal(input.asOf,'2026-11-20T07:00:00.000Z');
      loaded=true;process.stdout.write(JSON.stringify({loaded,synthetic:true,stocks:input.sources.size,bars:61,heapUsed:process.memoryUsage().heapUsed,maxRSS:process.resourceUsage().maxRSS})+'\\n');
      throw Error('memory_probe_loaded_without_research');
    }}),/memory_probe_loaded_without_research/);assert.equal(loaded,true);
  `;
  const result=await new Promise((complete,reject)=>{
    const child=spawn(process.execPath,['--max-old-space-size=192','--input-type=module','-e',script,dir,resolve('.')],{cwd:resolve('.')});let stdout='',stderr='';
    child.stdout.on('data',chunk=>{stdout+=chunk;});child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-8000);});child.once('error',reject);child.once('close',(code,signal)=>complete({code,signal,stdout,stderr}));
  });
  assert.equal(result.code,0,result.stderr);assert.equal(result.signal,null);const receipt=JSON.parse(result.stdout.trim());assert.equal(receipt.loaded,true);assert.equal(receipt.synthetic,true);assert.equal(receipt.stocks,count);assert.equal(receipt.bars,61);assert.deepEqual(await readFile(join(dir,'current.json')),pointer);
  t.diagnostic('Synthetic loader only: '+JSON.stringify(receipt));
}));
test('offline compute failures or unfinished artifacts cannot replace a complete pointer or source receipt',async()=>fixture(async dir=>{
  await privateReplay(dir);const pointer=await readFile(join(dir,'current.json'),'utf8'),receipt=await readFile(join(dir,'status.json'),'utf8');
  for(const compute of [async()=>{throw Error('disk full');},async input=>({generation:'2026-11-20-2',day:input.day,asOf:input.asOf,sourceId,total:1000,ready:999})]){
    await assert.rejects(recomputeFromCache({dir,siteDir:resolve('.'),compute}));assert.equal(await readFile(join(dir,'current.json'),'utf8'),pointer);assert.equal(await readFile(join(dir,'status.json'),'utf8'),receipt);
  }
}));

test('long private history streams each code once while existing screens keep exactly 61 bars; offline recompute preserves the long archive',async()=>fixture(async dir=>{
  const dates=[];for(let date=new Date(latest.date+'T00:00:00Z');dates.length<500;date.setUTCDate(date.getUTCDate()-1))if(![0,6].includes(date.getUTCDay()))dates.unshift(date.toISOString().slice(0,10));
  const bars=dates.map((date,i)=>({date,open:100+i/100,high:102+i/100,low:99+i/100,close:101+i/100,volume:1000+i}));
  const gap=bars.map(bar=>({...bar}));gap[0]={date:dates[0],open:0,high:0,low:0,close:0,volume:0};
  const universe=stocks.slice(0,2).map(stock=>({...stock,listingDate:'2010-01-04'})),all=new Map(universe.map((stock,i)=>[stock.code,{status:'ready',sourceId,day:latest.date,adjustment:'qfq',adjustmentMethod:'比例前复权',volumeUnit:'手',historyRequested:500,bars:i?bars:gap,fetchedAt:new Date(now()).toISOString()}]));
  const sources=new Map([...all].map(([code,source])=>[code,{...source,bars:source.bars.slice(-61)}])),references=new Map(INDICES.map(code=>[code,{status:'ready',sourceId,adjustment:'index',bars,historyRequested:500,fetchedAt:new Date(now()).toISOString()}]));
  const historyRecords=async function*(){for(const stock of universe)yield {stock,source:all.get(stock.code)};};
  const stages=[],input={dir,siteDir:await isolatedSite(dir),snapshot:{universePolicy:{basis:'provider_current_reference',historicalMembership:false}},universe,sources,references,historyRecords,sourceId,dataPolicy,day:latest.date,asOf,startedAt:asOf,now,onProgress:fields=>stages.push(fields.stage)};
  const first=await precompute(input),path=join(dir,'private','generations',first.generation,'history-all.ndjson'),lines=(await readFile(path,'utf8')).trim().split('\n'),header=JSON.parse(lines[0]);
  assert.equal(lines.length,3);assert.equal(header.schema,'books.a-share.history.v1');assert.equal(header.reference.bars.length,500);assert.equal(first.historyRequested,500);assert.equal(first.universePolicy.historicalMembership,false);assert.equal(JSON.parse(lines[1]).source.bars.length,500);assert.equal(JSON.parse(lines[1]).source.bars[0].volume,0);
  const dataset=JSON.parse(await readFile(join(dir,'private','generations',first.generation,'dataset-all-000300.SH.json')));assert.equal(dataset.reference.bars.length,61);assert(dataset.records.every(row=>row.source.bars.length===61));
  const publicResult=JSON.parse(await readFile(join(dir,'generations',first.generation,'result-strength-20-all-000300.SH.json')));assert.equal(publicResult.records[0].patterns.facts.sampleCount,61);assert.equal(publicResult.records[0].patterns.status,'ready');assert.doesNotMatch(JSON.stringify(publicResult),/"bars"/);
  const second=await precompute({...input,snapshot:null,historyRecords:undefined,historyFile:path,now:()=>now()+1}),copied=(await readFile(join(dir,'private','generations',second.generation,'history-all.ndjson'),'utf8')).trim().split('\n');
  assert.equal(JSON.parse(copied[0]).generation,second.generation);assert.equal(second.historyRequested,500);assert.deepEqual(copied.slice(1),lines.slice(1));
  for(const result of [first,second]){
    assert.equal(result.viprasolStudyVersion,viprasolStudyVersion);assert.equal(result.viprasolImplementationCommit,null);
    const location=join(dir,'generations',result.generation,viprasolStudyDirectory),body=await readFile(join(location,'report.json')),report=JSON.parse(body);
    assert.deepEqual(gunzipSync(await readFile(join(location,'report.json.gz'))),body);assert.equal(report.datasetBound,true);assert.equal(report.summary.nativeApprovedCount,0);assert.equal(report.rules.length,13);assert.deepEqual(report.charts,[]);assert.equal(report.coverage.historyDays,500);
    for(const key of ['generation','sourceId','day','asOf'])assert.equal(report[key],result[key]);
  }
  assert(stages.indexOf('pattern-statistics')<stages.indexOf('viprasol-study'));
  await writeFile(join(input.siteDir,'quant-research/viprasol-build.json'),JSON.stringify({implementationCommit:'e'.repeat(40)}));
  await assert.rejects(precompute({...input,viprasolImplementationCommit:null,now:()=>now()+2}),/implementation changed after its policy-known timestamp/);
  await assert.rejects(readFile(join(dir,'generations',latest.date+'-'+(now()+2),'complete.json')),/ENOENT/);
}));

test('a completed 61-bar cache cannot suppress the explicit long-history upgrade and upgrade failure preserves the previous pointer',async()=>fixture(async dir=>{
  const input=options(dir,{technicalFactory:undefined,fetch:tickflowResponse}),first=await collect(input);assert.equal(first.attempt.status,'complete');
  const prior={...first.lastSuccess,historyRequested:61},marker=join(dir,'generations',prior.generation,'complete.json');await writeFile(join(dir,'current.json'),JSON.stringify(prior));await writeFile(marker,JSON.stringify({...prior,completed:true}));
  const db=openStore(join(dir,'collector.sqlite'));for(const row of db.prepare('SELECT code,source_json FROM history_v2 WHERE source_id=?').all(sourceId)){const source=JSON.parse(row.source_json);source.historyRequested=61;db.prepare('UPDATE history_v2 SET source_json=? WHERE source_id=? AND code=?').run(JSON.stringify(source),sourceId,row.code);}db.close();
  let attempted=0;const failed=await collect({...input,sourceFactory:()=>({historyBatch:async()=>{attempted++;throw Error('long-history upgrade interrupted');}})});
  assert.equal(failed.attempt.status,'failed');assert.equal(attempted,1);assert.deepEqual(JSON.parse(await readFile(join(dir,'current.json'))),prior);
  const rebuilt=await collect(input);assert.equal(rebuilt.attempt.status,'complete');assert.equal(rebuilt.attempt.resumed,0);assert.equal(rebuilt.lastSuccess.historyRequested,historyCount);
}));

test('completed collection restores source counts after historical statistics report a different research subset',async()=>fixture(async dir=>{
  const result=await collect(options(dir,{compute:async value=>{
    value.onProgress({stage:'pattern-statistics',checked:997,ready:800});
    return {generation:'2026-11-20-99',day:value.day,asOf:value.asOf,total:1000,ready:1000};
  }}));
  assert.equal(result.attempt.status,'complete');
  assert.equal(result.attempt.checked,1000);assert.equal(result.attempt.ready,1000);assert.equal(result.attempt.missing,0);
  assert.deepEqual(JSON.parse(await readFile(join(dir,'status.json'))).attempt,result.attempt);
}));

async function isolatedSite(dir){
  const siteDir=join(dir,'site');await mkdir(join(siteDir,'quant-research/native-audit'),{recursive:true});
  for(const name of ['screening','control','market-calendar.js'])await symlink(resolve(name),join(siteDir,name));
  return siteDir;
}
test('same-day native version/implementation upgrades replay private raw offline, preserve rule evidence and policy times, and repair missing derived gzip',async()=>fixture(async dir=>{
  const siteDir=await isolatedSite(dir),build=join(siteDir,'quant-research/viprasol-build.json'),commitA='a'.repeat(40),commitB='b'.repeat(40);await writeFile(build,JSON.stringify({implementationCommit:commitA}));
  const input={...options(dir,{technicalFactory:undefined,fetch:tickflowResponse}),siteDir,compute:precompute,calendar:{latestClosed:()=>latest,session:(_market,day)=>({verified:true,open:day==='2026-11-23'})}};
  const first=await collect(input);assert.equal(first.attempt.status,'complete');assert.equal(first.lastSuccess.viprasolImplementationCommit,commitA);
  const firstRaw=join(dir,'private','generations',first.lastSuccess.generation),rawBefore=await readFile(join(firstRaw,'history-all.ndjson'));
  // Metadata fixture exercises rebinding only; it does not grant a tick or native approval.
  const originalMetadata={[stocks[0].code]:{sourceKind:'exchange-rule-derived',generation:first.lastSuccess.generation,sourceId,sourceDay:latest.date,sourceAsOf:asOf,mintickVerified:false,mintick:null,reasons:['storage_fixture_not_tick_evidence']}};
  await writeFile(join(firstRaw,'market-metadata.json'),JSON.stringify(originalMetadata));
  const policy=openStore(join(dir,'collector.sqlite')),oldKnown=policy.prepare("SELECT value FROM settings WHERE key LIKE 'entry-policy-known-at:%'").get().value;policy.close();
  await writeFile(build,JSON.stringify({implementationCommit:commitB}));
  let requests=0;const offline={...input,now:()=>now()+1000,fetch:async()=>{requests++;throw Error('offline upgrade must not read source');},universeFactory:async()=>{throw Error('offline upgrade must not refresh roster');},sourceFactory:()=>{throw Error('offline upgrade must not start source');}};
  const upgraded=await collect(offline);assert.equal(upgraded.attempt.status,'complete');assert.equal(upgraded.attempt.jobType,'recompute');assert.equal(upgraded.attempt.requests,0);assert.equal(requests,0);assert.equal(upgraded.lastSuccess.recomputedFrom,first.lastSuccess.generation);assert.equal(upgraded.lastSuccess.viprasolImplementationCommit,commitB);assert.equal(upgraded.lastSuccess.day,latest.date);assert.equal(upgraded.lastSuccess.asOf,asOf);
  const newRaw=join(dir,'private','generations',upgraded.lastSuccess.generation),metadata=JSON.parse(await readFile(join(newRaw,'market-metadata.json')));
  assert.deepEqual(metadata[stocks[0].code],{...originalMetadata[stocks[0].code],generation:upgraded.lastSuccess.generation,reboundFromGeneration:first.lastSuccess.generation});assert.deepEqual(await readFile(join(firstRaw,'history-all.ndjson')),rawBefore);assert.deepEqual(JSON.parse(await readFile(join(firstRaw,'market-metadata.json'))),originalMetadata);
  const report=JSON.parse(await readFile(join(dir,'generations',upgraded.lastSuccess.generation,viprasolStudyDirectory,'report.json')));assert.equal(report.summary.nativeApprovedCount,0);assert.equal(report.summary.qualifiedCurrentCount,0);assert(report.rules.some(rule=>rule.counts.missingDependencies>0));
  const check=openStore(join(dir,'collector.sqlite'));assert.equal(check.prepare("SELECT value FROM settings WHERE key LIKE 'entry-policy-known-at:%'").get().value,oldKnown);assert.equal(check.prepare('SELECT value FROM settings WHERE key=?').get('viprasol-policy-known-at:'+viprasolStudyVersion+':'+commitA).value,new Date(now()).toISOString());assert.equal(check.prepare('SELECT value FROM settings WHERE key=?').get('viprasol-policy-known-at:'+viprasolStudyVersion+':'+commitB).value,new Date(now()+1000).toISOString());check.close();
  const oldVersion={...upgraded.lastSuccess,viprasolStudyVersion:'archived-study-version'},oldReport={...report,version:oldVersion.viprasolStudyVersion},oldBody=JSON.stringify(oldReport),oldDir=join(dir,'generations',upgraded.lastSuccess.generation);
  await writeFile(join(dir,'current.json'),JSON.stringify(oldVersion));await writeFile(join(oldDir,'complete.json'),JSON.stringify({...oldVersion,completed:true}));await writeFile(join(oldDir,viprasolStudyDirectory,'report.json'),oldBody);await writeFile(join(oldDir,viprasolStudyDirectory,'report.json.gz'),gzipSync(oldBody));
  const versionFixed=await collect({...offline,now:()=>now()+2000});assert.equal(versionFixed.attempt.status,'complete');assert.equal(versionFixed.attempt.requests,0);assert.equal(versionFixed.lastSuccess.viprasolStudyVersion,viprasolStudyVersion);assert.equal(versionFixed.lastSuccess.viprasolImplementationCommit,commitB);
  assert.equal((await collect({...offline,now:()=>now()+3000})).attempt.status,'no_new_day');
  await rm(join(dir,'generations',versionFixed.lastSuccess.generation,viprasolStudyDirectory,'report.json.gz'));
  const repaired=await collect({...offline,now:()=>now()+4000});assert.equal(repaired.attempt.status,'complete');assert.equal(repaired.attempt.requests,0);assert.notEqual(repaired.lastSuccess.generation,versionFixed.lastSuccess.generation);assert.equal(requests,0);
  const pointer=await readFile(join(dir,'current.json'));
  await writeFile(join(siteDir,'quant-research/native-audit/a-share-approvals.json'),'{broken');await writeFile(build,JSON.stringify({implementationCommit:'c'.repeat(40)}));
  const failed=await collect({...offline,now:()=>now()+5000});assert.equal(failed.attempt.status,'failed');assert.equal(failed.attempt.stage,'viprasol-study');assert.deepEqual(await readFile(join(dir,'current.json')),pointer);assert.equal(requests,0);
}));

test('offline metadata from another source/day/asOf/generation cannot be rebound or publish a new pointer',async()=>fixture(async dir=>{
  const f=await privateReplay(dir),pointer=await readFile(join(dir,'current.json'));
  // Long OHLC input activates the new family while keeping all originals private.
  const raw=series(),bars=raw.timestamp.map((stamp,i)=>({date:new Date(stamp+8*3600000).toISOString().slice(0,10),open:raw.open[i],high:raw.high[i],low:raw.low[i],close:raw.close[i],volume:raw.volume[i]}));
  const universe=stocks.slice(0,2),rows=universe.map(stock=>({stock,source:{status:'ready',sourceId,day:latest.date,adjustment:'qfq',historyRequested:500,bars,fetchedAt:new Date(now()).toISOString()}}));
  const header={schema:'books.a-share.history.v1',generation:f.previous.generation,sourceId,day:latest.date,asOf,historyRequested:500,total:universe.length,reference:{code:INDICES[0],bars}};
  const historyFile=join(f.location,'history-all.ndjson');await writeFile(historyFile,[header,...rows].map(JSON.stringify).join('\n'));
  const sources=new Map(rows.map(row=>[row.stock.code,row.source])),references=new Map(INDICES.map(code=>[code,{bars,historyRequested:500,fetchedAt:new Date(now()).toISOString()}]));
  let serial=0;for(const change of [{generation:'2026-11-19-1'},{sourceId:'other'},{sourceDay:'2026-11-19'},{sourceAsOf:'2026-11-20T06:00:00Z'}]){
    await writeFile(join(f.location,'market-metadata.json'),JSON.stringify({[stocks[0].code]:{sourceKind:'exchange-rule-derived',generation:f.previous.generation,sourceId,sourceDay:latest.date,sourceAsOf:asOf,...change}}));
    await assert.rejects(precompute({dir,siteDir:resolve('.'),universe,sources,references,historyFile,sourceId,dataPolicy,day:latest.date,asOf,startedAt:asOf,now:()=>now()+1+(serial++)}),/archived metadata does not bind/);assert.deepEqual(await readFile(join(dir,'current.json')),pointer);
  }
}));

test('incomplete, corrupt or wrong-bound native reports cannot pass completed-manifest publication',async()=>fixture(async dir=>{
  await privateReplay(dir);const pointer=await readFile(join(dir,'current.json'));
  let serial=0;for(const variant of ['missing-json','missing-gzip','gzip-mismatch','wrong-day','wrong-commit','short-rules']){
    const compute=options(dir,{compute:async input=>({generation:'2026-11-20-'+(10+(serial++)),day:input.day,asOf:input.asOf,total:1000,ready:999,viprasolStudyVersion,viprasolImplementationCommit:null})}).compute;
    await assert.rejects(recomputeFromCache({dir,siteDir:resolve('.'),now:()=>now()+10000+serial,compute:async input=>{
      const result=await compute(input),location=join(dir,'generations',result.generation,viprasolStudyDirectory);await mkdir(location);
      const report={schema:'books.a-share.viprasol-study.v1',version:viprasolStudyVersion,familyId:viprasolFamilyId,sourceCommit:viprasolSourceCommit,implementationCommit:null,completed:true,datasetBound:true,generation:result.generation,sourceId,day:latest.date,sourceDay:latest.date,asOf,coverage:{universeCount:1000},rules:viprasolRules.map(rule=>({id:rule.id})),current:[],charts:[]};
      if(variant==='wrong-day')report.day='2026-11-19';if(variant==='wrong-commit')report.implementationCommit='f'.repeat(40);if(variant==='short-rules')report.rules.pop();
      const body=JSON.stringify(report);if(variant!=='missing-json')await writeFile(join(location,'report.json'),body);if(variant!=='missing-gzip')await writeFile(join(location,'report.json.gz'),gzipSync(variant==='gzip-mismatch'?'different':body));return result;
    }}),/未完整结束/);assert.deepEqual(await readFile(join(dir,'current.json')),pointer);
  }
}));

test('capacity preflight records the verified target day instead of reusing previous progress',async()=>fixture(async dir=>{
  const siteDir=join(dir,'site'),statusFile=join(dir,'status.json'),calendar=join(siteDir,'market-calendar.js');
  await mkdir(siteDir);
  for(const directory of ['quant-research','screening'])await symlink(resolve(directory),join(siteDir,directory),'dir');
  const pointer=JSON.stringify({day:'2026-11-19',generation:'2026-11-19-1'});
  await writeFile(join(dir,'current.json'),pointer);
  const env={...process.env,BOOKS_A_SHARE_DIR:dir,BOOKS_SITE_DIR:siteDir,BOOKS_DB:'',A_SHARE_BATCH_RESERVE_BYTES:String(Number.MAX_SAFE_INTEGER)};
  const command=new URL('../server/a-share-daily.mjs',import.meta.url);
  for(const day of [latest.date,null]){
    await writeFile(calendar,`module.exports={latestClosed:()=>(${JSON.stringify(day&&{date:day})})}`);
    await writeFile(statusFile,JSON.stringify({configured:true,attempt:{day:'2026-11-19',status:'complete',total:1000,checked:1000,requests:90}}));
    const failed=spawnSync(process.execPath,[command.pathname],{env,encoding:'utf8'});
    assert.equal(failed.status,1);
    assert.match(failed.stderr,/归档空间不足/);
    const {attempt}=JSON.parse(await readFile(statusFile,'utf8'));
    assert.equal(attempt.day,day);
    assert.equal(attempt.status,'failed');
    assert.equal(attempt.stage,'capacity');
    assert.equal(attempt.checked,0);
    assert.equal(attempt.requests,0);
    assert.ok(attempt.finishedAt>=attempt.startedAt);
    assert.ok(attempt.errorDetails.requiredBytes>attempt.errorDetails.freeBytes);
    assert.equal(await readFile(join(dir,'current.json'),'utf8'),pointer);
  }
}));
