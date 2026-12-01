import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHomeMovers } from '../server/home-movers.mjs';
import { createApp } from '../server/server.mjs';
import { summarize } from '../home-daily-movers.js';

const siteDir = fileURLToPath(new URL('..',import.meta.url));
const minutes = 60_000;
const capturedAt = '2026-11-27T08:12:01.000Z';
const start = Date.parse('2026-11-30T12:25:41Z');
const stocks = Array.from({length:5001}, (_, i) => {
  const exchange = ['SH','SZ','BJ'][i % 3];
  return {code:String(i + 1).padStart(6,'0')+'.'+exchange,exchange,name:'股票 '+i,price:5,changePct:i-2500};
});
const raw = {updatedAt:capturedAt,stockCount:stocks.length,stocks};
const ok = (value = raw, etag = '"v1"') => new Response(JSON.stringify(value), {headers:{etag}});
const lookupStock = {code:'600519.SH',exchange:'SH',name:'贵州茅台'};
const lookupRaw = {...raw,stocks:stocks.slice(0,-1).concat(lookupStock)};

test('concurrent loads share one bounded source request and reuse an unchanged result',async()=>{
  let now=start,release;
  const requests=[];
  const read=createHomeMovers({siteDir,now:()=>now,fetch:(url,options)=>{
    requests.push({url,options});
    return requests.length===1 ? new Promise(resolve=>{release=resolve;}) : new Response(null,{status:304});
  }});
  const first=read();assert.equal(first,read());
  assert.equal(requests.length,1);
  release(ok());
  const value=await first;
  assert.equal(value.schema,'books.home.a-daily-movers.v1');
  assert.equal(value.status,'ready');
  assert.deepEqual(value.snapshot,summarize(raw,start));
  assert.equal(value.snapshot.tradingDate,null);
  assert.deepEqual(Object.keys(value.snapshot.gainers[0]),['code','name']);
  assert.ok(JSON.stringify(value).length<1000);
  assert.doesNotMatch(JSON.stringify(value),/"(?:stocks|price|changePct)"/);
  assert.equal(requests[0].url,'https://raw.githubusercontent.com/wenyuanw/a-share-heatmap/main/src/lib/data/market-heatmap-fallback.json');
  assert.equal(requests[0].options.redirect,'error');
  assert.equal(requests[0].options.credentials,'omit');
  now+=14*minutes;assert.deepEqual(await read(),value);assert.equal(requests.length,1);
  now+=minutes;assert.deepEqual(await read(),value);
  assert.equal(requests[1].options.headers['if-none-match'],'"v1"');
});

test('older, undated replacement and insufficient coverage retain the last published rows and report failure',async()=>{
  let now=start;
  const known={...raw,tradingDate:'2026-11-27'};
  const newer={...raw,updatedAt:'2026-11-30T08:12:01.000Z'};
  const responses=[ok(known),ok({...known,updatedAt:'2026-11-26T08:12:01.000Z'}),ok(newer),
    ok({...newer,tradingDate:'2026-11-28'}),ok({...known,stocks:stocks.slice(0,10)})];
  const read=createHomeMovers({siteDir,now:()=>now,fetch:async()=>responses.shift()});
  const accepted=await read();
  assert.equal(accepted.snapshot.tradingDate,'2026-11-27');
  for(let i=0;i<4;i++){
    now+=15*minutes;
    assert.deepEqual(await read(),{...accepted,status:'unavailable'});
  }
});

test('explicit refusals stop upstream requests while retaining the previous data',async()=>{
  for(const denial of [401,403]){
    let now=start,calls=0;
    const read=createHomeMovers({siteDir,now:()=>now,fetch:async()=>++calls===1?ok():new Response(null,{status:denial})});
    const {snapshot}=await read();
    now+=15*minutes;
    assert.deepEqual(await read(),{schema:'books.home.a-daily-movers.v1',status:'restricted',snapshot});
    now+=1440*minutes;assert.equal((await read()).status,'restricted');assert.equal(calls,2);
  }
});

test('server waits for Retry-After before trying again and never renews the historical data time',async()=>{
  let now=start,calls=0;
  const read=createHomeMovers({siteDir,now:()=>now,fetch:async()=>++calls===2?
    new Response(null,{status:429,headers:{'retry-after':'3600'}}):ok()});
  const readied=await read();
  now+=15*minutes;
  assert.deepEqual(await read(),{...readied,status:'rate_limited'});
  now+=59*minutes;assert.equal((await read()).status,'rate_limited');assert.equal(calls,2);
  now+=minutes;assert.deepEqual(await read(),readied);assert.equal(calls,3);
});

test('unbounded bodies and transfer timeouts fail without inventing a first snapshot',async()=>{
  const oversize=new Response(new Uint8Array(2*1024*1024+1));
  let now=start;
  const fetchers=[() => oversize, (_url,{signal}) => new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))];
  const read=createHomeMovers({siteDir,now:()=>now,timeoutMs:10,fetch:(...args)=>fetchers.shift()(...args)});
  assert.deepEqual(await read(),{schema:'books.home.a-daily-movers.v1',status:'unavailable',snapshot:null});
  now+=15*minutes;
  assert.equal((await read()).snapshot,null);
  assert.equal(fetchers.length,0);
});

test('symbol search and homepage share one verified roster and keep prior identities through source refusal',async()=>{
  let now=start,calls=0,finish;
  const read=createHomeMovers({siteDir,now:()=>now,fetch:async()=>++calls===1?
    new Promise(resolve=>{finish=resolve;}) : new Response(null,{status:403})});
  const searching=read.search('sh600519'),homepage=read();
  assert.equal(calls,1);
  finish(ok(lookupRaw));
  const expected={schema:'books.a-share.symbol-search.v1',status:'ready',collectedAt:capturedAt,rows:[{code:'600519.SH',name:'贵州茅台'}]};
  assert.deepEqual(await searching,expected);
  assert.deepEqual((await homepage).snapshot,summarize(lookupRaw,start));
  assert.deepEqual(await read.search('贵州茅台'),expected);
  assert.deepEqual((await read.search('600519.SZ')).rows,[]);
  assert.equal((await read.search('股票')).rows.length,8);
  assert.equal(calls,1);
  now+=15*minutes;
  assert.deepEqual(await read.search('600519'),{...expected,status:'restricted'});
  assert.equal((await read()).status,'restricted');
  assert.equal(calls,2);
});

test('symbol search route validates one normalized query and distinguishes unavailable from no match',async t=>{
  const scratch=await mkdtemp(join(tmpdir(),'books-symbol-search-'));
  const fetchBefore=globalThis.fetch;
  let calls=0,ready=true,app,offlineApp;
  try {
    globalThis.fetch=async()=>{calls++;return ready ? ok(lookupRaw) : new Response(null,{status:503});};
    app=createApp({siteDir,aShareDir:scratch,avatarDirectory:scratch});
    offlineApp=createApp({siteDir,aShareDir:scratch,avatarDirectory:scratch});
  } finally {
    globalThis.fetch=fetchBefore;
  }
  t.after(async()=>{app.close();offlineApp.close();await rm(scratch,{recursive:true,force:true});});
  async function request(suffix,method='GET',service=app){
    const result={};
    await service.handle({url:'/api/a-share-daily/symbol-search'+suffix,method,headers:{host:'localhost'}},{
      writeHead(status,headers){Object.assign(result,{status,headers});},
      end(body){result.body=JSON.parse(body);}
    });
    return result;
  }
  for(const suffix of ['', '?q=6', '?q=茅', '?q=%00aa', '?q=600519&q=贵州茅台','?q=600519&extra=0','?q='+('x'.repeat(49))]){
    assert.equal((await request(suffix)).status,400,suffix);
  }
  assert.equal((await request('?q=600519','POST')).status,405);
  assert.equal(calls,0);
  const match=await request('?q='+encodeURIComponent(' ６００５１９．ＳＨ '));
  assert.equal(match.status,200);
  assert.equal(match.headers['cache-control'],'no-store');
  assert.deepEqual(match.body.rows,[{code:'600519.SH',name:'贵州茅台'}]);
  const missing=await request('?q=不存在');
  assert.equal(missing.status,200);
  assert.deepEqual(missing.body,{...match.body,rows:[]});
  assert.equal(calls,1);
  ready=false;
  const unavailable=await request('?q=600519','GET',offlineApp);
  assert.equal(unavailable.status,503);
  assert.deepEqual(unavailable.body,{...match.body,status:'unavailable',collectedAt:null,rows:[]});
  assert.equal(calls,2);
});

test('symbol search reads a same-batch frozen mainboard roster when the public roster has no answer',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'books-symbol-search-frozen-'));
  const day='2026-11-30',generation=day+'-1796027634802',asOf=day+'T07:00:00.000Z',retrievedAt=day+'T07:03:00.000Z';
  const identity={day,generation,asOf,sourceId:'tickflow-free-forward-v1'};
  const published=join(directory,'generations',generation),desk=join(directory,'stock-desk-v1');
  await mkdir(published,{recursive:true});
  await mkdir(desk);
  await writeFile(join(desk,'current.json'),JSON.stringify({schema:'books.a-share.desk.v1',...identity}));
  const complete={...identity,completed:true,total:2,universePolicy:{retrievedAt}};
  await writeFile(join(published,'complete.json'),JSON.stringify(complete));
  const db=new DatabaseSync(join(directory,'collector.sqlite'));
  db.exec('CREATE TABLE batches_v2(source_id TEXT,day TEXT,as_of TEXT,snapshot_json TEXT)');
  db.prepare('INSERT INTO batches_v2 VALUES(?,?,?,?)').run(identity.sourceId,day,asOf,
    JSON.stringify({schema:'books.a-share.universe.v1',day,retrievedAt,universe:[
      {code:'600029.SH',name:'南方航空',sector:'private field'},
      {code:'600519.SH',name:'旧冻结简称'}
    ]}));
  db.close();
  const fetchBefore=globalThis.fetch;
  let online,offline;
  try{
    const beijing={code:'833171.BJ',name:'国航远洋',exchange:'BJ'};
    globalThis.fetch=async()=>ok({...lookupRaw,stocks:lookupRaw.stocks.slice(1).concat(beijing)});
    online=createApp({siteDir,aShareDir:directory,avatarDirectory:directory});
    globalThis.fetch=async()=>new Response(null,{status:503});
    offline=createApp({siteDir,aShareDir:directory,avatarDirectory:directory});
  }finally{globalThis.fetch=fetchBefore;}
  t.after(async()=>{online.close();offline.close();await rm(directory,{recursive:true,force:true});});
  async function request(query,app=online){
    const output={};
    await app.handle({url:'/api/a-share-daily/symbol-search?'+new URLSearchParams({q:query}),method:'GET',headers:{host:'localhost'}},{
      writeHead(status){output.status=status;},
      end(body){output.body=JSON.parse(body);}
    });
    return output;
  }
  const expected={status:200,body:{schema:'books.a-share.symbol-search.v1',status:'ready',scope:'sh_sz_mainboard_frozen',
    collectedAt:retrievedAt,rows:[{code:'600029.SH',name:'南方航空'}]}};
  assert.deepEqual(await request('ＳＨ６０００２９'),expected);
  assert.deepEqual(await request('南方航空',offline),expected);
  assert.deepEqual((await request('600519')).body.rows,[{code:'600519.SH',name:'贵州茅台'}]);
  assert.deepEqual((await request('833171.BJ')).body.rows,[{code:'833171.BJ',name:'国航远洋'}]);
  assert.deepEqual(await request('833171.BJ',offline),{...expected,body:{...expected.body,rows:[]}});
  assert.equal((await request('不在名册')).body.scope,undefined);
  await writeFile(join(published,'complete.json'),JSON.stringify({...complete,asOf:day+'T07:00:01.000Z'}));
  assert.equal((await request('600029',offline)).status,503);
});
