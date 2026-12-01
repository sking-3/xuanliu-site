import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {readLimitRecap} from '../server/a-share-limit-recap.mjs';
import {createAShareCache} from '../server/a-share-cache.mjs';
import {version as positionVersion} from '../server/a-share-market-position.mjs';
import {sourceId} from '../server/a-share-tickflow.mjs';

const method='daily_close_ten_percent_proxy',now=Date.parse('2026-12-01T12:00:00Z');
function records(day,run=1){
  const identity={day,generation:day+'-'+run,sourceId,asOf:day+'T07:00:00.000Z'};
  const batch={...identity,completed:true,fullMarket:true,total:4,finishedAt:day+`T08:00:0${run}.000Z`,dataPolicy:{derivedPublic:true,rawPublic:false}};
  const evidence={...identity,schema:'books.a-share.card-evidence.v1',computedAt:day+'T08:05:00.000Z',ladder:{
    method,previousDay:'2026-11-24',fetchedAt:day+'T07:35:00.000Z',coverage:{total:4,currentComparable:3,currentUnknown:1,currentExcluded:0,priorComparable:2,priorUnknown:1,priorExcluded:1},sections:[
      {boards:1,count:1,onePriceCount:1,priorCount:2,continued:1,comparable:2,meanReturnPercent:4.1,medianReturnPercent:4.1},
      {boards:null,count:1,onePriceCount:0,priorCount:0,continued:0,comparable:0,meanReturnPercent:null,medianReturnPercent:null}
    ]},eventsByCode:{private:'not part of the public recap'}};
  const limitUp={status:'ready',method,atLimit:true,observedConsecutiveCount:1,officialLimitPriceVerified:false,roundedTenPercent:129.97};
  const position={...identity,schema:'books.a-share.market-position.v1',version:positionVersion,computedAt:day+'T08:04:00.000Z',
    completed:true,datasetBound:true,eligibleForSelection:false,market:{scope:'current_roster_sh_sz_mainboard',coverage:{total:4},
      limitUpLike:{count:2,denominator:3,officialLimitPriceVerified:false}},byCode:{
      '603001.SH':{name:'普通一板',sourceFetchedAt:day+'T07:23:00.000Z',limitUp:{...limitUp,onePrice:true,consecutiveCount:1},metrics:{close:129.97}},
      '000002.SZ':{name:'起点缺失',sourceFetchedAt:day+'T07:33:00.000Z',limitUp:{...limitUp,onePrice:false,consecutiveCount:null}},
      '600001.SH':{name:'未触及',limitUp:{status:'ready',atLimit:false}},'000005.SZ':{name:'缺日线',limitUp:{status:'unknown',atLimit:null}}
    }};
  return {batch,evidence,position};
}

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'books-limit-recap-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const save=async({batch,evidence,position},cold=false)=>{
    const target=join(dir,'generations',batch.generation);await mkdir(target,{recursive:true});
    for(const [name,value] of [['complete.json',batch],['card-evidence-v1.json',evidence],['market-position-v1.json',position]]){
      if(value===undefined)continue;
      const bytes=JSON.stringify(value),compress=cold&&name!=='complete.json';
      await writeFile(join(target,name+(compress?'.gz':'')),compress?gzipSync(bytes):bytes);
    }
  };
  const saveExact=async value=>{
    const target=join(dir,'limit-recap-exact-v1','days');await mkdir(target,{recursive:true});
    await writeFile(join(target,value.day+'.json'),JSON.stringify(value));
  };
  return {dir,save,saveExact,read:(day=null)=>readLimitRecap({dir,day,now})};
}

test('lists real eligible dates, reads cold evidence, and projects names and prior comparisons without private prices',async t=>{
  const f=await fixture(t);
  const cold=records('2026-11-27'),warm=records('2026-11-30');
  await f.save(cold,true);await f.save(warm);
  const requested=await f.read('2026-11-27');
  assert.equal(requested.status,'ready');
  assert.deepEqual(requested.availableDays,['2026-11-30','2026-11-27']);
  assert.deepEqual(requested.dateInfo,{'2026-11-30':'candidate','2026-11-27':'estimate','2026-12-01':'waiting'});
  assert.equal(requested.expectedDay,'2026-12-01');
  assert.equal(requested.expectedClosed,true);
  assert.equal(requested.exact,null);
  assert.equal(requested.proxy.proxyCount,2);
  assert.equal(requested.proxy.fetchedAt,cold.evidence.ladder.fetchedAt);
  assert.equal(requested.proxy.computedAt,cold.evidence.computedAt);
  assert.deepEqual(requested.proxy.sections[0],{boards:1,count:1,onePriceCount:1,priorCount:2,continued:1,comparable:2,
    meanReturnPercent:4.1,medianReturnPercent:4.1,stocks:[{code:'603001.SH',name:'普通一板',onePrice:true,observedConsecutiveCount:1}]});
  assert.equal(requested.proxy.sections[1].boards,null);
  assert.doesNotMatch(JSON.stringify(requested),/roundedTenPercent|129\.97|eventsByCode|不该公开/);
  assert.equal((await f.read()).day,'2026-11-30');
  assert.equal((await f.read('2026-11-29')).status,'not_collected');
});

test('skips sample and unauthorized generations and keeps a previous valid version on mismatched totals or evidence',async t=>{
  const f=await fixture(t),valid=records('2026-11-30'),mismatch=records('2026-11-30',2);
  mismatch.position.byCode['603001.SH'].limitUp.onePrice=false;
  const sample=records('2026-11-27');sample.batch.scope='historical-sample';
  const held=records('2026-11-26');held.batch.dataPolicy.derivedPublic=false;
  const incomplete=records('2026-11-25');delete incomplete.position;
  await Promise.all([valid,mismatch,sample,held,incomplete].map(row=>f.save(row)));
  const result=await f.read();
  assert.deepEqual(result.availableDays,['2026-11-30']);
  assert.equal(result.proxy.generation,valid.batch.generation);
  const unavailable=records('2026-11-28');unavailable.position.sourceId='changed';await f.save(unavailable);
  const failed=await f.read('2026-11-28');
  assert.equal(failed.status,'unavailable');assert.equal(failed.proxy,null);
});

test('distinguishes a covered zero-stock day from an absent archive and validates the route query',async t=>{
  const f=await fixture(t),zero=records('2026-11-25');
  zero.evidence.ladder.sections=[];zero.position.market.limitUpLike.count=0;
  delete zero.position.byCode['603001.SH'];delete zero.position.byCode['000002.SZ'];
  await f.save(zero);
  const api=createAShareCache({directory:f.dir,siteDir:f.dir});
  async function get(query='',method='GET'){
    const url=new URL('https://example.invalid/api/a-share-daily/limit-recap'+query);let result;
    assert.equal(await api.handle({method},null,{path:url.pathname,url,json:(_res,status,body)=>{result={status,body};}}),true);
    return result;
  }
  const reply=await get('?day=2026-11-25');
  assert.equal(reply.status,200);assert.equal(reply.body.status,'ready');assert.equal(reply.body.proxy.proxyCount,0);
  const absent=await get('?day=2026-11-26');
  assert.equal(absent.status,200);assert.equal(absent.body.status,'not_collected');assert.equal(absent.body.proxy,null);
  for(const query of ['?day=2026-02-30','?day=','?day=2026-11-25&day=2026-11-26','?generation=2026-11-25-1'])assert.equal((await get(query)).status,400);
  assert.equal((await get('','POST')).status,405);
});

test('admits exact archives, exposing only validated optional close fields and no observation ids',async t=>{
  const f=await fixture(t),{batch}=records('2026-11-30');
  await f.save({batch});
  const exact={schema:'books.a-share.exact-limit-recap.v1',day:batch.day,asOf:batch.asOf,generation:batch.generation,
    basisSourceId:batch.sourceId,sourceId:'tencent-public-stock-quotes-v1',previousDay:'2026-11-27',
    capturedAt:'2026-11-30T08:30:30.000Z',status:'partial',
    coverage:{total:4,requested:4,comparable:2,missing:1,stale:0,untraded:0,noLimit:1,invalid:0,rawAmount:37.5},
    prior:{status:'unavailable',sealed:null,comparable:null,continued:null,touchedUnsealed:null},
    stocks:[{code:'603001.SH',name:'收盘封住',result:'sealed',sourceAt:'2026-11-30T07:00:02.000Z',onePrice:true,boards:null,observedBoards:1,close:12.34},
      {code:'000001.SZ',name:'触及未封',result:'touched_unsealed',sourceAt:'2026-11-30T07:00:05.000Z',onePrice:false,boards:null,observedBoards:null,
        closePrice:10.95,limitPrice:11,amountWan:1213}],
    observedCodes:['603001.SH','000001.SZ']};
  await f.saveExact(exact);
  const response=await f.read();
  assert.equal(response.status,'ready');assert.equal(response.proxy,null);
  assert.deepEqual(response.availableDays,['2026-11-30']);
  assert.equal(response.exact.stocks[0].sourceAt,'2026-11-30T07:00:02.000Z');
  assert.equal(response.exact.stocks[0].closePrice,undefined);
  assert.deepEqual([response.exact.stocks[1].closePrice,response.exact.stocks[1].limitPrice,response.exact.stocks[1].amountWan],[10.95,11,1213]);
  assert.equal(response.dateInfo['2026-11-30'],'partial');
  assert.deepEqual(response.recent,[{day:'2026-11-30',status:'partial',sealed:1,touchedUnsealed:1,
    highestKnownBoards:null,highestObservedBoards:1,boardCountIncomplete:true}]);
  assert.deepEqual(response.exact.progression,{status:'missing_previous',previousDay:'2026-11-27',previousStatus:null,groups:[]});
  assert.doesNotMatch(JSON.stringify(response),/observedCodes|rawAmount|12\.34/);
  await f.saveExact({...exact,stocks:[{...exact.stocks[0],closePrice:10.99,limitPrice:11,amountWan:123},exact.stocks[1]]});
  assert.equal((await f.read()).exact.stocks[0].amountWan,undefined);
  for(const broken of [{...exact,generation:'2026-11-30-99'},{...exact,basisSourceId:'other'},{...exact,status:'ready'},
    {...exact,observedCodes:['603001.SH','603001.SH']},{...exact,coverage:{...exact.coverage,requested:1}},
    {...exact,stocks:exact.stocks.map(row=>({...row,sourceAt:'2026-11-30T06:59:59.000Z'}))}]){
    await f.saveExact(broken);
    const rejected=await f.read('2026-11-30');
    assert.equal(rejected.status,'not_collected');assert.equal(rejected.exact,null);
    assert.deepEqual(rejected.availableDays,[]);
  }
});

function exactRecord(batch,previousDay,observedCodes,stocks,prior={status:'unavailable',sealed:null,comparable:null,continued:null,touchedUnsealed:null}){
  const {day,asOf,generation,sourceId:basisSourceId,total}=batch;
  const missing=total-observedCodes.length;
  return {schema:'books.a-share.exact-limit-recap.v1',day,asOf,generation,basisSourceId,
    sourceId:'tencent-public-stock-quotes-v1',previousDay,capturedAt:day+'T08:30:00.000Z',status:missing?'partial':'ready',
    coverage:{total,requested:total,comparable:observedCodes.length,missing,stale:0,untraded:0,noLimit:0,invalid:0},
    stocks:stocks.map(stock=>({sourceAt:day+'T07:00:02.000Z',onePrice:false,...stock})),observedCodes,prior};
}

test('groups prior sealed stocks by verified board count and uses present-day quote coverage for comparable outcomes',async t=>{
  const f=await fixture(t),friday={...records('2026-11-27').batch,total:8},monday={...records('2026-11-30').batch,total:8};
  const codes=['603001.SH','603002.SH','603003.SH','000004.SZ','000005.SZ','000006.SZ','000007.SZ','600008.SH'];
  const stock=(index,boards,observedBoards=boards,result='sealed')=>({code:codes[index],name:`样本 ${index+1}`,result,boards,observedBoards});
  await Promise.all([f.save({batch:friday}),f.save({batch:monday})]);
  await f.saveExact(exactRecord(friday,'2026-11-26',codes.slice(0,7),[
    ...[0,1,2,3].map(index=>stock(index,1)),stock(4,2),stock(5,null,3),stock(6,null,null,'touched_unsealed')
  ]));
  const today=exactRecord(monday,friday.day,codes.filter((_,index)=>index!==3),[
    stock(0,2),stock(1,null,null,'touched_unsealed'),stock(4,3),stock(5,null,4)
  ],{status:'partial',sealed:6,comparable:5,continued:3,touchedUnsealed:1});
  await f.saveExact(today);
  const result=await f.read();
  const {progression}=result.exact;
  assert.deepEqual(result.recent.map(row=>[row.day,row.highestKnownBoards,row.highestObservedBoards]),[[monday.day,3,4],[friday.day,2,3]]);
  assert.deepEqual((await f.read(friday.day)).recent.map(row=>row.day),[friday.day]);
  assert.deepEqual([progression.status,progression.previousDay,progression.previousStatus],['ready',friday.day,'partial']);
  assert.deepEqual(progression.groups[0],{boards:1,total:4,comparable:3,advanced:1,touchedUnsealed:1,notTouched:1,unavailable:1,
    stocks:['advanced','touched_unsealed','not_touched','unavailable'].map((outcome,index)=>({code:codes[index],name:`样本 ${index+1}`,result:outcome}))});
  assert.deepEqual(progression.groups.slice(1).map(group=>[group.boards,group.comparable,group.advanced]),[[2,1,1],[null,1,1]]);
  assert.doesNotMatch(JSON.stringify(result),/observedCodes|600008\.SH/);

  await f.saveExact({...today,prior:{...today.prior,continued:2}});
  assert.equal((await f.read()).exact.progression.status,'missing_previous');
  const stocks=today.stocks.map((row,index)=>index===0?{...row,boards:3,observedBoards:3}:row);
  await f.saveExact({...today,stocks});
  assert.equal((await f.read()).exact.progression.status,'missing_previous');
});

test('separates a true zero prior cohort from missing exact history or a reference that skips a session',async t=>{
  const f=await fixture(t),thursday=records('2026-11-26').batch,friday=records('2026-11-27'),monday=records('2026-11-30').batch;
  const codes=['603001.SH','603002.SH','603003.SH','000004.SZ'];
  const savedPrior={status:'ready',sealed:0,comparable:0,continued:0,touchedUnsealed:0};
  await Promise.all([f.save({batch:thursday}),f.save(friday),f.save({batch:monday})]);
  const today=exactRecord(monday,friday.batch.day,codes,[],savedPrior);
  await f.saveExact(today);
  assert.equal((await f.read()).exact.progression.status,'missing_previous');
  await f.saveExact(exactRecord(friday.batch,thursday.day,codes,[]));
  assert.deepEqual((await f.read()).exact.progression,{status:'ready',previousDay:friday.batch.day,previousStatus:'ready',groups:[]});
  await f.saveExact(exactRecord(thursday,'2026-11-25',codes,[]));
  await f.saveExact({...today,previousDay:thursday.day});
  assert.equal((await f.read()).exact.progression.status,'missing_previous');
});
