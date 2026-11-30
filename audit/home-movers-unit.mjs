import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHomeMovers } from '../server/home-movers.mjs';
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
