'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../trader/watchlist-data.js');

const accountId='0x'+'1'.repeat(40),scope='default_perp_dex';
const base='position-history/hyperliquid/'+accountId+'/';
const start=Date.now()-3*3600000, at=minute=>start+minute*60000;
const stamp=time=>new Date(time).toISOString();
const observed=(minute, positions, {status='complete',source=at(minute)-25}={})=>({
  exchange:'Hyperliquid',accountId,scope,status,observedAt:stamp(at(minute)),sourceTime:stamp(source),
  sourceUrl:'https://api.hyperliquid.xyz/info',evidenceSha256:'a'.repeat(64),positions
});
const position=(quantity,symbol='ETH')=>({key:symbol+':long',symbol,side:'long',quantity,quantityUnit:symbol});
const fill=(minute,overrides={})=>({coin:'ETH',time:at(minute),tid:minute,oid:minute,hash:'0x'+'2'.repeat(64),
  side:'B',px:'1500.25',sz:'2',startPosition:'0',...overrides});

function fixture(snapshots=[],fills=null){
  const requests=[],files=new Map();
  if(snapshots.length){
    const months=new Map();
    for(const observation of snapshots){
      const month=observation.observedAt.slice(0,7);
      if(!months.has(month))months.set(month,[]);
      months.get(month).push(observation);
    }
    for(const [month,rows] of months)files.set(base+month+'.json',{schemaVersion:1,exchange:'Hyperliquid',accountId,month,snapshots:rows});
    const latest=snapshots.at(-1);
    files.set(base+'index.json',{schemaVersion:1,exchange:'Hyperliquid',accountId,months:[...months.keys()],
      latest:{scope,observedAt:latest.observedAt,status:latest.status}});
  }
  if(fills!==null){
    const checkpoint=at(60);
    files.set('hyperliquid-fills.json',{schemaVersion:1,source:{id:'hyperliquid',endpoint:'https://api.hyperliquid.xyz/info',
      intervalMinutes:30,status:'ready',stopCode:null,startedAt:stamp(checkpoint-10000),checkedAt:stamp(checkpoint)},
      accounts:{[accountId]:{checkedAt:stamp(checkpoint),lastSuccessAt:stamp(checkpoint),coveredThrough:checkpoint,
        gap:{from:at(1),to:at(2),reason:'response_cap'},errorCode:null,rows:fills}}});
  }else files.set('hyperliquid-fills.json',{schemaVersion:1,source:{id:'hyperliquid',endpoint:'https://api.hyperliquid.xyz/info',
    intervalMinutes:30,status:'stopped',stopCode:'http_429',startedAt:stamp(at(5)),checkedAt:stamp(at(6))},accounts:{}});
  const env={fetch:async(file,opts)=>{
    assert.ok(file==='hyperliquid-fills.json'||file.startsWith(base),file);
    assert.equal(opts.redirect,'error');requests.push(file);
    const data=files.get(file);
    if(typeof data==='number')return new Response(null,{status:data});
    return data?Response.json(data):new Response(null,{status:404});
  }};
  return {watch:create(env),files,requests};
}

test('reports exact inferred size deltas between complete samples, retaining source clocks and leaving prices absent',async()=>{
  const {watch}=fixture([observed(1,[]),observed(2,[position('1.000000000000000001')]),
    observed(3,[position('1.000000000000000002')]),observed(4,[position('5e-1')]),observed(5,[])]);
  const data=await watch.hyperliquid(accountId,{since:start});
  assert.deepEqual(data.records.map(({action,quantity})=>[action,quantity]),[
    ['close','0.5'],['decrease','0.500000000000000002'],['increase','0.000000000000000001'],['open','1.000000000000000001']]);
  assert.ok(data.records.every(row=>row.source==='仓位快照推断'&&row.side==='long'&&!Object.hasOwn(row,'price')));
  assert.equal(data.records[0].href,base+stamp(at(5)).slice(0,7)+'.json');
  assert.equal(data.records[0].time,at(5)-25);
  assert.equal(data.records[0].from,at(4)-25);
  assert.match(data.coverage[0],/逐笔采集已暂停/);
  assert.match(data.coverage[1],/历史/);
});

test('a first holding is a baseline and partial, missing evidence or nonmonotonic source clocks break inference',async()=>{
  const noReceipt=observed(7,[]);delete noReceipt.evidenceSha256;
  const {watch}=fixture([observed(1,[position('1')]),observed(2,[position('2')],{source:at(1)-25}),
    observed(3,[]),observed(4,[position('9')],{status:'partial'}),observed(5,[position('10')]),
    observed(6,[]),noReceipt,observed(8,[position('1')]),observed(9,[position('3')])]);
  const {records}=await watch.hyperliquid(accountId);
  assert.deepEqual(records.map(row=>[row.action,row.time]),[['increase',at(9)-25],['close',at(6)-25]]);
});

test('uses the validated public fills archive, annotates coverage gaps, and shares archive reads',async()=>{
  const snapshot=observed(3,[position('1')]);
  const {watch,requests}=fixture([snapshot],[fill(12,{startPosition:'3',side:'A',sz:'5'}),fill(10)]);
  const [data,parallel]=await Promise.all([watch.hyperliquid(accountId,{since:at(9)}),watch.hyperliquid(accountId,{since:at(9)})]);
  assert.deepEqual(data,parallel);
  assert.deepEqual(data.records.map(({source,action,side,from,price})=>[source,action,side,from,price]),[
    ['官方逐笔成交','reverse','long',null,'1500.25'],['官方逐笔成交','open','long',null,'1500.25']]);
  assert.ok(data.records.every(row=>row.href==='hyperliquid-fills.json'));
  assert.match(data.coverage[0],/逐笔覆盖截至 .*有覆盖缺口/);
  assert.equal(requests.filter(file=>file==='hyperliquid-fills.json').length,1);
  assert.equal(requests.filter(file=>file===base+'index.json').length,1);
});

test('distinguishes no archive from both streams failing and rejects an invalid identity before fetching',async()=>{
  const empty=fixture(),known=await empty.watch.hyperliquid(accountId);
  assert.equal(known.failed,undefined);
  assert.match(known.coverage[1],/暂无可见资料/);
  const f=fixture([observed(1,[])]);
  f.files.set('hyperliquid-fills.json',503);
  f.files.get(base+'index.json').accountId='0x'+'2'.repeat(40);
  const data=await f.watch.hyperliquid(accountId);
  assert.equal(data.failed,true);
  assert.deepEqual(data.failedSources,['官方逐笔成交','仓位快照推断']);
  assert.deepEqual(data.records,[]);
  assert.equal(f.requests.length,2);
  await assert.rejects(f.watch.hyperliquid('../index'),/watchlist_account/);
  const c=new AbortController();c.abort();
  await assert.rejects(f.watch.hyperliquid(accountId,{signal:c.signal}),{name:'AbortError'});
  assert.equal(f.requests.length,2);
});
