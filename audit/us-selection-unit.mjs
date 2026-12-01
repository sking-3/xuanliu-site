import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {gunzipSync} from 'node:zlib';
import {classify,buildSelection,evaluateTrendExit,latestSession,needsTrendHistory,parameters,trendExitVersion} from '../server/us-selection-engine.mjs';
import {parseSeries,filterUniverse,usDate,dataPolicy} from '../server/us-tickflow.mjs';
import {runDaily,readPublished,readState,sourcePolicyAllowed} from '../server/us-daily.mjs';
const require=createRequire(import.meta.url),calendar=require('../market-calendar.js'),day='2026-11-25',clock=Date.parse('2026-11-26T09:00:00Z');
const dates=[];for(let value=Date.parse(day+'T00:00Z');dates.length<220;value-=86400000){const date=new Date(value).toISOString().slice(0,10);if(calendar.session('US',date).open)dates.unshift(date);}
const reference=dates.map(date=>({date,open:10,high:10.1,low:9.9,close:10,volume:5000000}));
function stockBars(){return dates.map((date,index)=>{const close=10+index*.06;return {date,open:close-.02,high:close+.04,low:close-.04,close,volume:1000000,amount:0};});}
function breakoutBars(){const bars=stockBars(),last=bars.at(-1);bars[bars.length-1]={...last,close:last.close+.03,high:last.high+.08,volume:2000000};return bars;}
function input(bars=breakoutBars()){return {asOf:day,scope:{name:'synthetic test universe'},universe:[{symbol:'TEST',name:'合成测试',securityQualified:false}],series:{TEST:bars},benchmarks:{SPY:reference,QQQ:reference},source:{...dataPolicy,sourceTime:'2026-11-25T21:00:00Z',fetchedAt:new Date(clock).toISOString()}};}
const provider={async universe(){return {universe:input().universe,scope:{name:'synthetic test universe'},payload:{},fetchedAt:new Date(clock).toISOString()};},async history(stocks){return new Map(stocks.map(stock=>[stock.symbol,{bars:['SPY','QQQ'].includes(stock.symbol)?reference:breakoutBars(),fetchedAt:new Date(clock).toISOString()}]));}};

test('US latest completed session obeys DST, Thanksgiving and early close, unknown years fail closed',()=>{
 assert.equal(latestSession(calendar,clock).date,day);
 assert.equal(latestSession(calendar,Date.parse('2026-11-27T17:59Z')).date,day);
 assert.equal(latestSession(calendar,Date.parse('2026-11-27T18:01Z')).date,'2026-11-27');
 assert.equal(latestSession(calendar,Date.parse('2026-07-06T20:01Z')).closeTime,'2026-07-06T20:00:00.000Z');
 assert.equal(latestSession(calendar,Date.parse('2027-01-04T22:00Z')).date,'2027-01-04');
 assert.throws(()=>latestSession(calendar,Date.parse('2028-01-04T22:00Z')),/calendar/);
});
test('TickFlow US daily midnight is America/New_York rather than UTC or China time',()=>{
 assert.equal(usDate(1795582800000),day);
 const value=parseSeries({timestamp:[1795582800000],open:[10],high:[11],low:[9],close:[10.5],volume:[100],amount:[0]},day);
 assert.equal(value[0].date,day);assert.equal(value[0].amount,undefined);
 assert.throws(()=>parseSeries({timestamp:[1795582800000],open:[10],high:[9],low:[8],close:[10],volume:[100]},day),/invalid/);
});
test('source type=stock does not certify an ETF as ordinary equity and known products are excluded',()=>{
 const data=[{symbol:'TEST.US',exchange:'US',code:'TEST',name:'Normal Company',region:'US',type:'stock'},{symbol:'ETF1.US',exchange:'US',code:'ETF1',name:'iShares Test ETF',region:'US',type:'stock'}];
 const result=filterUniverse({exchange:'US',count:2,data});assert.equal(result.universe.length,1);assert.equal(result.excluded.length,1);assert.equal(result.universe[0].securityQualified,false);assert.equal(result.scope.fullUSMarket,false);
});
test('zero provider amount uses an explicit close-volume proxy and does not exclude every real US share',()=>{
 const result=classify(breakoutBars(),reference);assert(result.metrics.dollarVolume20Proxy>1e7);assert.equal(result.metrics.dollarVolume20,null);assert.equal(result.metrics.turnoverMethod,'close_times_provider_volume_proxy');assert(result.hits.some(hit=>hit.rule==='U2'));
 const exact=breakoutBars().map(bar=>({...bar,amount:2e7}));assert.equal(classify(exact,reference).metrics.dollarVolume20,2e7);
});
test('original U2 volume threshold remains strict and a fractional-high move is not a cent-price B',()=>{
 assert.equal(parameters.breakVolume,1.5);const bars=breakoutBars();bars.at(-1).volume=1499999;assert(!classify(bars,reference).hits.some(hit=>hit.rule==='U2'));
 bars.at(-1).volume=1500000;const high=Math.max(...bars.slice(-21,-1).map(bar=>bar.high));bars.at(-1).close=high+.001;bars.at(-1).high=high+.05;
 const result=classify(bars,reference).hits.find(hit=>hit.rule==='U2');assert(result);assert.equal(result.status,'waiting');assert(result.trigger>bars.at(-1).close);
});
test('Stockbee Momentum Burst uses a compact prior base, a 4% close and rising volume',()=>{
 const bars=stockBars(),last=bars.at(-1),prior=bars.at(-2);
 Object.assign(last,{open:prior.close,low:prior.close-.05,close:prior.close*1.05,high:prior.close*1.05+.03,volume:prior.volume*1.2});
 const {snapshot,ledger}=buildSelection(input(bars),{now:clock});
 const hit=snapshot.short.rows[0].hits.find(item=>item.rule==='MOMENTUM_BURST');
 assert.equal(snapshot.short.hitCounts.MOMENTUM_BURST,1);
 assert.equal(hit.status,'waiting');
 assert.equal(hit.qualified,false);
 assert.equal(hit.trigger,Math.round((last.high+.01)*100)/100);
 assert.equal(hit.invalidation,Math.round(last.low*100)/100);
 assert(hit.momentum.dayGainPercent>=4);
 assert.deepEqual(ledger.records.find(record=>record.rule===hit.rule).signalEvidence.momentum,hit.momentum);
 last.volume=prior.volume;
 assert(!classify(bars,reference).hits.some(item=>item.rule==='MOMENTUM_BURST'));
 last.volume=prior.volume*1.2;
 bars.at(-3).high+=5;
 assert(!classify(bars,reference).hits.some(item=>item.rule==='MOMENTUM_BURST'));
});
test('market breadth counts directions and averages for all date-aligned equities including non-candidates',()=>{
 const source=input(),stock=symbol=>({symbol,name:symbol}),ahead=stockBars(),down=stockBars(),flat=stockBars();
 const replaceClose=(bars,value)=>Object.assign(bars.at(-1),{open:value,high:value+.04,low:value-.04,close:value,volume:1});
 replaceClose(down,down.at(-2).close-.02);replaceClose(flat,flat.at(-2).close);
 source.universe=['UP','DOWN','FLAT','GAP'].map(stock);
 source.series={UP:ahead,DOWN:down,FLAT:flat,GAP:ahead.slice(0,-1)};
 const {market,scope,short}=buildSelection(source,{now:clock}).snapshot;
 assert.equal(scope.covered,3);
 assert.equal(short.diagnostics.length,1);
 assert.deepEqual(market.breadth,{asOf:day,sourceId:dataPolicy.id,basis:'tickflow_61_session_covered_cohort',aboveMA20:3,aboveMA50:3,advancing:1,declining:1,unchanged:1,total:3,percent:100,aboveMA50Percent:100});
});
test('source date gaps, stale rows and future suffixes cannot form current qualified B signals',()=>{
 const source=input();source.series.TEST=source.series.TEST.filter((_,i)=>i!==210);const gap=buildSelection(source,{now:clock});assert.equal(gap.snapshot.short.rows.length,0);assert.equal(gap.snapshot.short.diagnostics.length,1);
 const future=input();future.series.TEST.push({...future.series.TEST.at(-1),date:'2026-11-27',close:9000,high:9001});assert.equal(buildSelection(future,{now:clock}).snapshot.short.rows.length,0);
 const current=buildSelection(input(),{now:clock});assert(current.snapshot.short.rows.every(row=>row.qualified===false));assert.equal(current.snapshot.short.rows[0].markers[0].researchOnly,true);
});
test('prospective tracking freezes price plans and separates close returns, adverse lows and close drawdown',()=>{
 const initial=buildSelection(input(),{now:clock});const source=input();const last=source.series.TEST.at(-1),next='2026-11-27';
 source.asOf=next;source.series.TEST.push({...last,date:next,open:last.close+.1,high:last.close+.3,low:last.low+.01,close:last.close+.2,volume:2000000});
 for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:next}];
 const second=buildSelection(source,{previousLedger:initial.ledger,previousSnapshot:initial.snapshot,now:clock+86400000});const record=second.ledger.records.find(r=>r.id===initial.ledger.records[0].id);
 assert.equal(record.trigger,initial.ledger.records[0].trigger);assert.equal(record.referenceDate,day);assert.equal(record.followup.horizons[1].status,'ready');assert.equal(record.followup.horizons[3].status,'pending');assert.equal(record.followup.basis,'first_observed_close_not_trade_fill');
 assert(record.followup.horizons[1].returnPercent>0);assert(record.followup.horizons[1].maxAdversePercent<=0);assert(record.followup.horizons[1].maxCloseDrawdownPercent<=0);
 const row=second.snapshot.short.rows[0];if(row){const tracked=second.ledger.records.find(r=>r.id===row.hits[0].trackingId);assert.equal(row.trigger,tracked.trigger);assert.equal(row.status,tracked.status);assert.equal(row.isNewB,false);}
});
test('a missing subsequent stock session stays missing rather than advancing on the next available bar',()=>{
 const initial=buildSelection(input(),{now:clock}),source=input();source.asOf='2026-11-30';source.series.TEST.push({...source.series.TEST.at(-1),date:source.asOf});
 for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:'2026-11-27'},{...reference.at(-1),date:'2026-11-30'}];
 const next=buildSelection(source,{previousLedger:initial.ledger,now:clock+4*86400000});assert.equal(next.ledger.records[0].followup.horizons[1].status,'data_missing');assert.notEqual(next.ledger.records[0].membership,'exited');
});
test('worker publishes one complete immutable gzip batch, skips duplicate daily runs and retains success on failure',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-unit-'));let time=clock;
 try{
  const first=await runDaily({directory,calendar,now:()=>time,wait:async()=>{},provider,enrich:async()=>({fundamentals:{rows:[]},dca:{rows:[]}})});assert.equal(first.status,'ready');const saved=await readPublished(directory);assert.equal(saved.asOf,day);assert.equal(saved.source.sourceTimeKind,'scheduled_regular_close');assert.equal(saved.source.providerPublishedAt,null);
  const pointer=JSON.parse(await readFile(join(directory,'published.json')));assert(gunzipSync(await readFile(join(directory,pointer.snapshot))).length>0);
  assert.equal((await runDaily({directory,calendar,now:()=>time,provider})).status,'idle');
  time+=1000;const broken={...provider,async history(){throw Error('fixture source failure');}};assert.equal((await runDaily({directory,calendar,now:()=>time,provider:broken,force:true})).status,'error');assert.deepEqual(await readPublished(directory),saved);assert.match((await readState(directory)).error,/fixture/);
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('worker publishes an EP only after SEC verification and retains the normal breadth denominator',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-ep-worker-'));
 try{
  const bars=stockBars(),prior=bars.at(-2);
  Object.assign(bars.at(-1),{open:prior.close*1.09,high:prior.close*1.12,low:prior.close*1.07,close:prior.close*1.1,volume:prior.volume*2.1});
  const current={...provider,async history(stocks){
   return new Map(stocks.map(({symbol})=>[symbol,{bars:symbol==='TEST'?bars:reference,fetchedAt:new Date(clock).toISOString()}]));
  }};
  const event={source:'SEC 8-K Item 2.02',url:'https://www.sec.gov/test',acceptedAt:'2026-11-25T13:00:00Z',readAt:new Date(clock).toISOString(),accession:'0000000001-26-000001'};
  const completed=await runDaily({directory,calendar,now:()=>clock,provider:current,enrich:async()=>({}),collectEpisodic:async({candidates,previousClose,sessionOpen})=>{
   assert.deepEqual(candidates.map(stock=>stock.symbol),['TEST']);
   assert.equal(previousClose,'2026-11-24T21:00:00.000Z');
   assert.equal(sessionOpen,'2026-11-25T14:30:00.000Z');
   return {bySymbol:new Map([['TEST',event]]),status:'ready',eligibleCount:1,checkedCount:1,hitCount:1};
  }});
  assert.equal(completed.status,'ready');
  const batch=await readPublished(directory);
  assert.equal(batch.short.hitCounts.EP,1);
  assert.deepEqual(batch.short.rows[0].hits.find(hit=>hit.rule==='EP').catalyst,event);
  assert.equal(batch.short.strategyStatus.EP.checkedCount,1);
  assert.equal(batch.market.breadth.total,1);
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('refused sources remain held without timer retries; unverified collection policy makes no requests',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-hold-'));let requests=0;
 try{
  assert.equal(sourcePolicyAllowed({id:'nasdaq-public',collectionAllowed:true,analysisAllowed:true,permissionsVerified:true}),false);
  const pending=await runDaily({directory,calendar,now:()=>clock,sourcePolicy:{id:'pending'},fetch:async()=>{requests++;}});assert.equal(pending.status,'source_pending');assert.equal(requests,0);
  const denied=await runDaily({directory,calendar,now:()=>clock,wait:async()=>{},fetch:async()=>{requests++;return new Response('denied',{status:403});}});assert.equal(denied.status,'source_blocked');assert.equal(requests,1);
  const repeat=await runDaily({directory,calendar,now:()=>clock,fetch:async()=>{requests++;}});assert.equal(repeat.status,'source_blocked');assert.equal(requests,1);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('an exited waiting cohort keeps forward returns but cannot later reappear as a newly triggered B',()=>{
 const bars=stockBars();bars.at(-1).close=23.10;const initial=buildSelection(input(bars),{now:clock});assert(initial.ledger.records.length);assert.equal(initial.ledger.records[0].triggerDate,null);
 const source=input(bars);source.asOf='2026-11-27';source.series.TEST=[...bars,{...bars.at(-1),date:source.asOf,open:23.08,high:23.12,low:22.95,close:23.10}];
 for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{date:source.asOf,open:13,high:13.1,low:12.9,close:13,volume:5000000}];
 const exited=buildSelection(source,{previousLedger:initial.ledger,now:clock+86400000});assert.equal(exited.ledger.records[0].membership,'exited');
 source.asOf='2026-11-30';source.series.TEST.push({...source.series.TEST.at(-1),date:source.asOf,high:23.3,close:23.15});for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol].push({...source.benchmarks[symbol].at(-1),date:source.asOf});
 const later=buildSelection(source,{previousLedger:exited.ledger,now:clock+4*86400000});assert.equal(later.ledger.records[0].triggerDate,null);assert.equal(later.ledger.records[0].followup.horizons[1].status,'ready');
});
test('an untriggered 15-session observation expires and cannot generate a B on session 16',()=>{
 const bars=stockBars();bars.at(-1).close=23.10;const initial=buildSelection(input(bars),{now:clock});const source=input(bars);let count=0;
 for(let value=Date.parse(day+'T00:00Z')+86400000;count<16;value+=86400000){const date=new Date(value).toISOString().slice(0,10);if(!calendar.session('US',date).open)continue;count++;source.asOf=date;source.series.TEST.push({date,open:23.08,high:count===16?23.3:23.12,low:22.95,close:count===16?23.15:23.10,volume:1000000});for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...source.benchmarks[symbol],{...reference.at(-1),date}];}
 const result=buildSelection(source,{previousLedger:initial.ledger,now:clock+30*86400000}),record=result.ledger.records[0];assert.equal(record.triggerDate,null);assert.equal(record.membership,'completed');assert.equal(record.status,'invalid');assert.equal(record.followup.horizons[15].status,'ready');assert.equal(record.markers.length,0);
});

test('incremental gzip changes restore cumulative raw histories without deleting baseline dates',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-restore-'));let time=clock,data=input();
 const dynamic={async universe(){return {universe:data.universe,scope:data.scope,payload:{},fetchedAt:new Date(time).toISOString()};},async history(stocks){return new Map(stocks.map(stock=>[stock.symbol,{bars:data.benchmarks[stock.symbol]||data.series[stock.symbol],fetchedAt:new Date(time).toISOString()}]));}};
 try{
  await runDaily({directory,calendar,now:()=>time,provider:dynamic,enrich:async()=>({})});
  const before=JSON.parse(gunzipSync(await readFile(join(directory,'raw/history/TEST.json.gz'))));
  time=Date.parse('2026-11-28T09:00Z');data.asOf='2026-11-27';data.series.TEST.push({...data.series.TEST.at(-1),date:data.asOf});for(const symbol of ['SPY','QQQ'])data.benchmarks[symbol]=[...reference,{...reference.at(-1),date:data.asOf}];
  const completed=await runDaily({directory,calendar,now:()=>time,provider:dynamic,enrich:async()=>({})});assert.equal(completed.status,'ready');
  const pointer=JSON.parse(await readFile(join(directory,'published.json'))),lines=gunzipSync(await readFile(join(directory,'batches',pointer.generation,'changes.jsonl.gz'))).toString().trim().split('\n').map(line=>JSON.parse(line));
  const restored=new Map(before.bars.map(bar=>[bar.date,bar]));for(const line of lines.filter(line=>line.symbol==='TEST'))for(const bar of line.bars)restored.set(bar.date,bar);
  const actual=JSON.parse(gunzipSync(await readFile(join(directory,'raw/history/TEST.json.gz'))));assert.deepEqual([...restored.values()].sort((a,b)=>a.date.localeCompare(b.date)),actual.bars);assert.equal(actual.bars.length,before.bars.length+1);assert(lines.every(line=>line.bars.length===1));
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('a new B in another branch takes card priority over an older B being tracked',()=>{
 const bars=breakoutBars();bars.at(-1).low=22.8;const first=buildSelection(input(bars),{now:clock});assert.equal(first.snapshot.short.rows[0].hits.length,2);
 const source=input(bars);source.asOf='2026-11-27';source.source.sourceTime='2026-11-27T18:00:00Z';source.series.TEST.push({date:source.asOf,open:23.15,high:23.35,low:22.9,close:23.30,volume:2000000});for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:source.asOf}];
 const result=buildSelection(source,{previousLedger:first.ledger,now:Date.parse('2026-11-27T18:05:00Z')}),row=result.snapshot.short.rows[0];assert.equal(row.rule,'PULLBACK');assert.equal(row.isNewB,true);assert.equal(row.signalDate,source.asOf);assert.equal(row.label,'趋势回踩后转强');assert.equal(row.trigger,first.ledger.records.find(record=>record.rule==='PULLBACK').trigger);
});
test('a completed short batch exposes partial fundamentals and keeps the warning on daily idle checks',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-warning-'));
 try{
  const enrichment={fundamentals:{status:'partial',rows:[],failures:[{source:'SEC',reason:'source refused'}]},dca:{status:'partial',rows:[],failures:[{source:'SEC',reason:'source refused'}]}};
  const result=await runDaily({directory,calendar,now:()=>clock,provider,enrich:async()=>enrichment});assert.equal(result.status,'ready');assert.equal(result.fundamentalsStatus,'partial');assert.equal(result.fundamentalsFailures.length,1);assert(result.warning);assert.equal(result.error,null);
  const idle=await runDaily({directory,calendar,now:()=>clock,provider});assert.equal(idle.status,'idle');assert.equal(idle.fundamentalsStatus,'partial');assert.equal(idle.warning,result.warning);assert.deepEqual(idle.fundamentalsFailures,result.fundamentalsFailures);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('a failed SEC expansion preserves the previous broad research batch and its date',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-industry-hold-'));
 try{
  const previous={scope:{basis:'sec_exchange_listing_and_report_industry',total:467},rows:[],asOf:day,status:'ready'};
  const first=await runDaily({directory,calendar,now:()=>clock,provider,enrich:async()=>({fundamentals:previous})});
  assert.equal(first.status,'ready');
  const original=(await readPublished(directory)).fundamentals;
  const failed={scope:{expansionFailed:true,expansionFailure:'fixture SEC source refused',total:109},rows:[],status:'partial'};
  const result=await runDaily({directory,calendar,now:()=>clock+1000,provider,force:true,enrich:async()=>({fundamentals:failed})});
  assert.equal(result.status,'ready');
  const retained=(await readPublished(directory)).fundamentals;
  assert.equal(retained.scope.total,467);
  assert.equal(retained.scope.stale,true);
  assert.equal(retained.scope.expansionFailure,failed.scope.expansionFailure);
  assert.deepEqual(retained.sectors,original.sectors);
  assert.equal(retained.asOf,original.asOf);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('B-trigger returns start at the actual trigger close after waiting days, independent of observation returns',()=>{
 const bars=stockBars();bars.at(-1).close=23.10;const initial=buildSelection(input(bars),{now:clock});assert.equal(initial.snapshot.short.rows[0].triggerFollowup.status,'not_triggered');assert.equal(initial.snapshot.short.rows[0].triggerFollowup.horizons[3].status,'pending');
 const source=input(bars),future=[['2026-11-27',23.10],['2026-11-30',23.15],['2026-12-01',23.20],['2026-12-02',23.25],['2026-12-03',23.30]];
 let result=initial;
 for(const [date,close] of future){
  const now=Date.parse(date+'T23:00Z');
  source.asOf=date;source.source.sourceTime=latestSession(calendar,now).closeTime;
  source.series.TEST.push({date,open:close-.02,high:close+.03,low:22.95,close,volume:1000000});for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...source.benchmarks[symbol],{...reference.at(-1),date}];
  result=buildSelection(source,{previousLedger:result.ledger,now});
 }
 const record=result.ledger.records[0];assert.equal(record.triggerDate,'2026-11-30');assert.equal(record.triggerClose,23.15);assert.equal(record.triggerFollowup.referenceDate,'2026-11-30');assert.equal(record.triggerFollowup.referenceClose,23.15);assert.equal(record.triggerFollowup.horizons[3].date,'2026-12-03');assert(Math.abs(record.triggerFollowup.horizons[3].returnPercent-(23.30/23.15-1)*100)<1e-8);assert.notEqual(record.followup.horizons[3].returnPercent,record.triggerFollowup.horizons[3].returnPercent);assert.equal(result.snapshot.tracking.maturedTriggered3,1);assert.equal(result.snapshot.tracking.meanTriggeredReturn3Percent,record.triggerFollowup.horizons[3].returnPercent);
 const missed=buildSelection(source,{previousLedger:initial.ledger,now:Date.parse(source.asOf+'T23:00Z')}).ledger.records[0];
 assert.equal(missed.triggerDate,null);
 assert.match(missed.reason,/较早交易日/);
 assert(!missed.markers.some(marker=>marker.type==='B'));
});
test('legacy B records restore only the saved real trigger-day close and label the research price source',()=>{
 const original=buildSelection(input(),{now:clock}),legacy=structuredClone(original.ledger);delete legacy.records[0].triggerClose;delete legacy.records[0].triggerFollowup;delete legacy.records[0].triggerObservedAt;
 const result=buildSelection(input(),{previousLedger:legacy,now:clock+1000}),record=result.ledger.records[0];assert.equal(record.triggerClose,input().series.TEST.at(-1).close);assert.equal(record.triggerFollowup.priceSource,'restored_saved_daily_close');assert.equal(record.triggerFollowup.basis,'trigger_day_close_not_execution');assert.equal(record.triggerFollowup.researchOnly,true);assert.equal(result.snapshot.short.rows[0].triggerFollowup.referenceClose,record.triggerClose);
});

test('strategy views keep a current waiting setup and another rule’s tracked price and markers independent',()=>{
 const started=buildSelection(input(),{now:clock}),original=started.ledger.records[0],source=input(),next='2026-11-27';
 const last=source.series.TEST.at(-1),latest={...last,date:next};
 source.asOf=next;source.source.sourceTime=next+'T18:00:00Z';source.series.TEST.push(latest);
 for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:next}];
 const current={rule:'MOMENTUM_BURST',label:'Stockbee',status:'waiting',trigger:last.high+1,invalidation:last.low,maxEntry:last.high+2,momentum:{dayGainPercent:5}};
 source.screenedRows=[{symbol:'TEST',name:'TEST',asOf:next,close:last.close,rule:current.rule,trigger:current.trigger,reasons:[],hits:[current]}];
 const result=buildSelection(source,{previousLedger:started.ledger,now:Date.parse(next+'T19:00:00Z')}).snapshot.short.rows[0];
 assert.equal(result.trendPosition.reference.trigger,original.trigger);
 const burst=result.strategyViews.MOMENTUM_BURST,threshold=result.strategyViews.U2;
 assert.equal(burst.trigger,current.trigger);
 assert.equal(burst.status,'waiting');
 assert.equal(burst.trendPosition,null);
 assert.deepEqual(burst.markers,[]);
 assert.equal(burst.hits[0].momentum.dayGainPercent,5);
 assert.equal(threshold.trigger,original.trigger);
 assert.equal(threshold.trendPosition.state,'holding');
 assert.equal(threshold.trackingOnly,true);
 assert.deepEqual(threshold.markers.map(marker=>marker.type),['B']);
});

test('corroborating price anchors normalize a split without modifying frozen research prices, and incomplete evidence stays pending',()=>{
 const started=buildSelection(input(),{now:clock}),original=started.ledger.records[0],source=input(),next='2026-11-27';
 source.asOf=next;source.source.sourceTime=next+'T18:00:00Z';
 source.series.TEST=source.series.TEST.map(bar=>({...bar,open:bar.open/2,high:bar.high/2,low:bar.low/2,close:bar.close/2}));
 const close=original.triggerClose/2*1.04;
 source.series.TEST.push({date:next,open:close-.02,high:close+.02,low:close-.03,close,volume:1000000});
 for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:next}];
 const opts={previousLedger:started.ledger,now:Date.parse(next+'T19:00:00Z')};
 const finished=buildSelection(source,opts),held=finished.ledger.records[0];
 assert.equal(held.triggerClose,original.triggerClose);
 assert.equal(held.invalidation,original.invalidation);
 assert.equal(held.trendPosition.reference.defense,original.invalidation/2);
 assert.equal(held.trendPosition.priceAdjustment.status,'adjusted');
 assert.equal(held.trendPosition.state,'holding');
 assert(Math.abs(held.trendPosition.returnPercent-4)<1e-8);
 assert(Math.abs(held.triggerFollowup.horizons[1].returnPercent-4)<1e-8);
 assert.equal(finished.snapshot.tracking.rows[0].priceBasis,undefined);
 const legacy=structuredClone(started.ledger);delete legacy.records[0].priceBasis;
 const unverified=buildSelection(source,{...opts,previousLedger:legacy}).ledger.records[0];
 assert.equal(unverified.trendPosition.state,'data_missing');
 assert.equal(unverified.trendPosition.reference.defense,null);
 assert.equal(unverified.triggerFollowup.horizons[1].status,'data_missing');
 assert(!unverified.markers.some(marker=>marker.type==='S'));
 const missing=buildSelection({...source,series:{TEST:source.series.TEST.slice(-1)}},opts).ledger.records[0];
 assert.equal(missing.trendPosition.state,'data_missing');
 assert.equal(missing.triggerFollowup.horizons[1].status,'data_missing');
});

test('a non-trading placeholder cannot trigger invalidation or a -100% maturity, and a corrected session replaces a legacy false outcome',()=>{
 const started=buildSelection(input(),{now:clock}),source=input(),next='2026-11-27',first=started.ledger.records[0];
 source.asOf=next;source.source.sourceTime=next+'T18:00:00Z';
 source.series.TEST.push({date:next,open:0,high:0,low:0,close:0,volume:0});
 for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:next}];
 const pending={...structuredClone(first),id:first.id+'-waiting',status:'waiting',triggerDate:null,triggerClose:null,triggerObservedAt:null,trendPosition:null,triggerFollowup:null,markers:[]};
 const generated=Date.parse(next+'T19:00:00Z');
 const missing=buildSelection(source,{previousLedger:{...started.ledger,records:[first,pending]},now:generated}).ledger;
 assert.equal(missing.records[0].trendPosition.state,'data_missing');
 assert.equal(missing.records[0].triggerFollowup.horizons[1].status,'data_missing');
 assert.equal(missing.records[1].status,'waiting');
 assert.equal(missing.records[1].checkedThrough,day);
 assert.deepEqual(missing.records[1].markers,[]);
 const legacy={status:'ready',date:next,returnPercent:-100,maxAdversePercent:-100,maxCloseDrawdownPercent:-100};
 missing.records[0].followup.horizons[1]=legacy;
 missing.records[0].triggerFollowup.horizons[1]=legacy;
 source.series.TEST[source.series.TEST.length-1]={...source.series.TEST.at(-2),date:next};
 const repaired=buildSelection(source,{previousLedger:missing,now:generated+1000}).ledger.records[0];
 assert.equal(repaired.followup.horizons[1].returnPercent,0);
 assert.equal(repaired.triggerFollowup.horizons[1].returnPercent,0);
});

test('trend exits need a protective close or two consecutive post-B closes below MA20',()=>{
 const window=dates.slice(-24),entryDate=window.at(-3),asOf=window.at(-1);
 const bars=window.map(date=>({date,open:100,high:101,low:99,close:100,volume:100}));
 const check=(sample=bars,overrides={})=>evaluateTrendExit({bars:sample,dates:window,asOf,entryDate,invalidation:90,...overrides});
 bars.at(-1).low=85;
 bars.at(-1).close=96;
 assert.equal(check().state,'holding');
 bars.at(-2).low=95;
 bars.at(-2).close=97;
 const crossed=check();
 assert.equal(crossed.exit.rule,'ma20_two_closes');
 assert.equal(crossed.exit.date,asOf);
 assert.equal(crossed.exit.price,96);
 assert(crossed.exit.level>96&&crossed.previousMa20>97);
 assert.equal(check(bars,{entryDate:window.at(-2)}).state,'holding');
 assert.equal(check(bars.filter(bar=>bar.date!==window.at(-5))).state,'data_missing');
 assert.equal(check(bars.slice(0,-1)).state,'data_missing');
 bars.at(-1).close=89;
 assert.equal(check().exit.rule,'structure_close');
 assert.equal(check(bars,{entryDate:asOf}).state,'holding');
});

test('a dropped B publishes its actual current S and preserves the independent outcomes',()=>{
 const initial=buildSelection(input(),{now:clock}),old=initial.ledger.records[0],source=input(),next='2026-11-27';
 source.asOf=next;
 source.source.sourceTime='2026-11-27T18:00:00Z';
 source.series.TEST.push({date:next,open:22.60,high:22.70,low:22.30,close:22.50,volume:1000000});
 for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:next}];
 const options={previousLedger:initial.ledger,now:Date.parse('2026-11-27T18:10:00Z')};
 const sold=buildSelection(source,options),record=sold.ledger.records[0],row=sold.snapshot.short.rows[0];
 assert.equal(row.trackingOnly,true);
 assert.equal(row.close,22.50);
 assert.deepEqual(row.trendPosition.entry,{date:day,price:old.triggerClose,observedAt:old.triggerObservedAt});
 assert.deepEqual(row.trendPosition.reference,{trigger:old.trigger,defense:old.invalidation,maxEntry:old.maxEntry});
 assert.equal(row.trendPosition.state,'sold');
 assert.equal(row.trendPosition.heldSessions,1);
 assert.equal(row.trendPosition.exit.price,22.50);
 assert.equal(row.markers.find(marker=>marker.type==='S').exitVersion,trendExitVersion);
 assert.equal(row.markers.find(marker=>marker.type==='S').exitRule,'structure_close');
 assert.equal(row.triggerFollowup.horizons[1].status,'ready');
 assert.equal(needsTrendHistory(record),true);
 const again=buildSelection(source,{previousLedger:sold.ledger,now:options.now+1000});
 assert.deepEqual(again.ledger.records[0].trendPosition,record.trendPosition);
 assert.equal(again.ledger.records[0].markers.filter(marker=>marker.type==='S').length,1);

 const overlap=structuredClone(initial.snapshot.short.rows[0]);
 overlap.close=22.50;
 overlap.hits=[{...overlap.hits[0],status:'B',signalDate:next,trigger:22.48,invalidation:22.30,maxEntry:22.90}];
 const noReentry=buildSelection({...source,screenedRows:[overlap]},{...options,previousLedger:sold.ledger});
 assert.equal(noReentry.ledger.records.length,1);
 assert.equal(noReentry.snapshot.short.rows[0].isNewB,false);
 assert.equal(noReentry.snapshot.short.rows[0].trendPosition.state,'sold');

 const late=structuredClone(initial.ledger);
 late.records[0].triggerObservedAt='2026-11-27T18:05:00Z';
 const delayed=buildSelection(source,{...options,previousLedger:late});
 assert.equal(delayed.ledger.records[0].trendPosition.state,'data_missing');
 assert(!delayed.ledger.records[0].markers.some(marker=>marker.type==='S'));

 const legacy=structuredClone(initial.ledger);
 delete legacy.records[0].trendPosition;
 const oldMark={date:next,type:'S',price:22.50,observedAt:'2026-11-27T18:06:00Z',researchOnly:true};
 legacy.records[0].markers.push(oldMark);
 const preserved=buildSelection(source,{...options,previousLedger:legacy});
 assert.deepEqual(preserved.ledger.records[0].markers.filter(marker=>marker.type==='S'),[oldMark]);
 assert.equal(preserved.ledger.records[0].trendPosition,undefined);
});

test('a trend position can close on session 16 and keeps matured 15-day results with partial history',()=>{
 const original=input(),first=buildSelection(original,{now:clock}),source=input();
 let session=0;
 for(let value=Date.parse(day+'T00:00Z')+86400000;session<16;value+=86400000){
  const date=new Date(value).toISOString().slice(0,10);
  if(!calendar.session('US',date).open)continue;
  session++;
  const close=session===16?21:23.4;
  source.asOf=date;
  source.series.TEST.push({date,open:close-.02,high:close+.02,low:close-.03,close,volume:1000000});
  for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...source.benchmarks[symbol],{...reference.at(-1),date}];
 }
 const now=Date.parse(source.asOf+'T23:00Z');
 source.source.sourceTime=latestSession(calendar,now).closeTime;
 const before=buildSelection({...source,asOf:source.series.TEST.at(-2).date,source:{...source.source,sourceTime:latestSession(calendar,now-86400000).closeTime},series:{TEST:source.series.TEST.slice(0,-1)},benchmarks:{SPY:source.benchmarks.SPY.slice(0,-1),QQQ:source.benchmarks.QQQ.slice(0,-1)}},{previousLedger:first.ledger,now:now-86400000});
 const tracked=before.ledger.records[0];
 assert.equal(tracked.membership,'completed');
 assert.equal(tracked.trendPosition.state,'holding');
 assert.equal(tracked.triggerFollowup.horizons[15].status,'ready');
 assert.equal(needsTrendHistory(tracked),true);
 const result=buildSelection({...source,series:{TEST:source.series.TEST.slice(-6)}},{previousLedger:before.ledger,now}),record=result.ledger.records[0];
 assert.equal(record.trendPosition.heldSessions,16);
 assert.equal(record.trendPosition.state,'sold');
 assert.deepEqual(record.triggerFollowup.horizons[15],tracked.triggerFollowup.horizons[15]);
 assert.deepEqual(record.followup.horizons[15],tracked.followup.horizons[15]);
 assert.equal(needsTrendHistory(record),false);
});

test('from-cache recomputes a source-bound current session without any quote requests or duplicate first observations',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-cache-'));let time=clock,requests=0;
 try{
  await runDaily({directory,calendar,now:()=>time,provider,enrich:async()=>({})});const old=JSON.parse(await readFile(join(directory,'published.json'))),oldSnapshot=await readPublished(directory);time+=1000;
  const result=await runDaily({directory,calendar,now:()=>time,fromCache:true,fetch:async()=>{requests++;throw Error('quotes must not be fetched');},enrich:async()=>({})});assert.equal(result.status,'ready');assert.equal(requests,0);assert.equal(result.requests,0);assert.equal(result.collectionMode,'from_cache');
  const saved=await readPublished(directory),pointer=JSON.parse(await readFile(join(directory,'published.json')));assert.notEqual(pointer.generation,old.generation);assert.equal(saved.recomputedFrom.generation,old.generation);assert.equal(saved.recomputedFrom.sourceId,dataPolicy.id);assert.equal(saved.short.rows[0].followup.firstSeenAt,oldSnapshot.short.rows[0].followup.firstSeenAt);assert.equal(saved.short.rows[0].triggerFollowup.referenceClose,oldSnapshot.short.rows[0].triggerFollowup.referenceClose);
  time=Date.parse('2026-11-28T09:00Z');const stale=await runDaily({directory,calendar,now:()=>time,fromCache:true,fetch:async()=>{requests++;},enrich:async()=>({})});assert.equal(stale.status,'error');assert.match(stale.error,/latest closed/);assert.deepEqual(JSON.parse(await readFile(join(directory,'published.json'))),pointer);assert.equal(requests,0);
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('from-cache refuses corrupted current history instead of publishing a newly empty screen',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-cache-gap-'));
 try{
  await runDaily({directory,calendar,now:()=>clock,provider,enrich:async()=>({})});const old=await readPublished(directory),file=join(directory,'raw/history/TEST.json.gz'),stored=JSON.parse(gunzipSync(await readFile(file)));stored.bars.splice(210,1);
  const {gzipSync}=await import('node:zlib');await writeFile(file,gzipSync(JSON.stringify(stored)));
  const result=await runDaily({directory,calendar,now:()=>clock+1000,fromCache:true,fetch:async()=>{throw Error('no quote request allowed');},enrich:async()=>({})});assert.equal(result.status,'error');assert.match(result.error,/stale\/incomplete: TEST/);assert.deepEqual(await readPublished(directory),old);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('same-session invalid conditions are idempotent, while a new session can form a new observation id',()=>{
 const bars=breakoutBars();bars.at(-1).close+=.4;bars.at(-1).high+=.5;const source=input(bars),first=buildSelection(source,{now:clock});assert.equal(first.snapshot.short.rows[0].status,'invalid');assert.equal(first.ledger.records.length,1);
 const second=buildSelection(source,{previousLedger:first.ledger,now:clock+1000}),third=buildSelection(source,{previousLedger:second.ledger,now:clock+2000});assert.equal(second.ledger.records.length,1);assert.equal(third.ledger.records.length,1);assert.equal(second.ledger.records[0].firstSeenAt,first.ledger.records[0].firstSeenAt);assert.equal(second.ledger.records[0].trigger,first.ledger.records[0].trigger);assert.equal(second.ledger.records[0].referenceClose,first.ledger.records[0].referenceClose);assert.equal(second.snapshot.short.rows[0].hits[0].trackingId,first.ledger.records[0].id);
 source.asOf='2026-11-27';const prior=source.series.TEST.at(-1);source.series.TEST.push({...prior,date:source.asOf,open:prior.close,close:prior.close+.4,high:prior.close+.5,volume:2000000});for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:source.asOf}];
 const next=buildSelection(source,{previousLedger:third.ledger,now:clock+86400000});assert.equal(next.ledger.records.filter(record=>record.rule==='U2').length,2);assert.equal(new Set(next.ledger.records.map(record=>record.id)).size,next.ledger.records.length);assert(next.ledger.records.some(record=>record.referenceDate===source.asOf));
});
test('legacy duplicate ids preserve the earliest frozen observation and never inflate future samples',()=>{
 const bars=breakoutBars();bars.at(-1).close+=.4;bars.at(-1).high+=.5;const source=input(bars),first=buildSelection(source,{now:clock}),original=first.ledger.records[0];
 const duplicate={...structuredClone(original),firstSeenAt:new Date(clock+60000).toISOString(),trigger:original.trigger+5,invalidation:original.invalidation+5,maxEntry:original.maxEntry+5,referenceClose:original.referenceClose+5};const legacy={...structuredClone(first.ledger),records:[duplicate,structuredClone(original)]},unchanged=structuredClone(legacy);
 const repaired=buildSelection(source,{previousLedger:legacy,now:clock+120000});assert.equal(repaired.ledger.records.length,1);assert.equal(repaired.ledger.summary.duplicateIdsCollapsed,1);assert.equal(repaired.snapshot.tracking.observations,1);assert.equal(repaired.ledger.records[0].firstSeenAt,original.firstSeenAt);assert.equal(repaired.ledger.records[0].trigger,original.trigger);assert.equal(repaired.ledger.records[0].referenceClose,original.referenceClose);assert.deepEqual(legacy,unchanged);
 const again=buildSelection(source,{previousLedger:repaired.ledger,now:clock+180000});assert.equal(again.ledger.records.length,1);assert.equal(again.ledger.summary.duplicateIdsCollapsed,0);assert.equal(again.snapshot.tracking.maturedTriggered3,0);
});

test('membership remains new on same-session recomputation and changes to continuing only across reference sessions',()=>{
 const source=input(),first=buildSelection(source,{now:clock}),second=buildSelection(source,{previousLedger:first.ledger,now:clock+1000});assert.equal(first.snapshot.short.rows[0].membership,'new');assert.equal(second.snapshot.short.rows[0].membership,'new');assert.equal(second.ledger.records.length,first.ledger.records.length);
 source.asOf='2026-11-27';source.series.TEST.push({date:source.asOf,open:23.25,high:23.35,low:23.11,close:23.30,volume:2000000});for(const symbol of ['SPY','QQQ'])source.benchmarks[symbol]=[...reference,{...reference.at(-1),date:source.asOf}];
 const later=buildSelection(source,{previousLedger:second.ledger,now:clock+86400000}),row=later.snapshot.short.rows[0];assert.equal(row.followup.referenceDate,day);assert.equal(row.membership,'continuing');assert.equal(later.ledger.records[0].firstSeenAt,first.ledger.records[0].firstSeenAt);
 const invalidBars=breakoutBars();invalidBars.at(-1).close+=.4;invalidBars.at(-1).high+=.5;const invalidSource=input(invalidBars),invalidFirst=buildSelection(invalidSource,{now:clock}),invalidAgain=buildSelection(invalidSource,{previousLedger:invalidFirst.ledger,now:clock+1000});assert.equal(invalidAgain.snapshot.short.rows[0].status,'invalid');assert.equal(invalidAgain.snapshot.short.rows[0].membership,'new');assert.equal(invalidAgain.ledger.records.length,1);
});

test('same-day and Thanksgiving idle checks retain authoritative completed counts and failure warnings',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'books-us-idle-counts-'));let time=Date.parse('2026-11-25T22:00:00Z'),requests=0;
 try{
  const data=input(),mixed={...provider,async universe(){return {universe:[...data.universe,{symbol:'MISSING',name:'missing test'}],scope:{name:'two-symbol test pool'},payload:{},fetchedAt:new Date(time).toISOString()};},async history(stocks){return new Map(stocks.map(stock=>[stock.symbol,{bars:stock.symbol==='MISSING'?[]:['SPY','QQQ'].includes(stock.symbol)?reference:breakoutBars(),fetchedAt:new Date(time).toISOString()}]));}};
  const warning={fundamentals:{status:'partial',rows:[],failures:[{source:'SEC',reason:'source refused'}]},dca:{status:'partial',rows:[],failures:[{source:'SEC',reason:'source refused'}]}};
  const completed=await runDaily({directory,calendar,now:()=>time,provider:mixed,enrich:async()=>warning});assert.equal(completed.status,'ready');assert.equal(completed.covered,1);assert.equal(completed.missing,1);assert.equal(completed.candidates,1);
  const pointerBefore=await readFile(join(directory,'published.json'),'utf8');
  // Simulate the already-deployed idle bug's state; the completed snapshot must repair these zeroes.
  await writeFile(join(directory,'state.json'),JSON.stringify({...completed,covered:0,missing:0,candidates:0,error:'previous transport failed',failedAt:new Date(time-1000).toISOString()}));
  for(const instant of ['2026-11-25T23:00:00Z','2026-11-26T17:00:00Z']){
   time=Date.parse(instant);const idle=await runDaily({directory,calendar,now:()=>time,fetch:async()=>{requests++;throw Error('idle must not request data');}});
   assert.equal(idle.status,'idle');assert.equal(idle.targetDate,day);assert.equal(idle.processed,0);assert.equal(idle.expected,0);assert.equal(idle.requests,0);assert.equal(idle.covered,1);assert.equal(idle.missing,1);assert.equal(idle.candidates,1);assert.equal(idle.countsAsOf,day);assert.equal(idle.countsBasis,'last_completed_batch');assert.deepEqual(idle.lastCompletedCounts,{asOf:day,expected:2,covered:1,missing:1,candidates:1});assert.equal(idle.fundamentalsStatus,'partial');assert.equal(idle.warning,completed.warning);assert.deepEqual(idle.fundamentalsFailures,completed.fundamentalsFailures);assert.equal(idle.lastFailure.error,'previous transport failed');assert.equal(idle.error,null);assert.equal(await readFile(join(directory,'published.json'),'utf8'),pointerBefore);
  }
  assert.equal(requests,0);
 }finally{await rm(directory,{recursive:true,force:true});}
});
