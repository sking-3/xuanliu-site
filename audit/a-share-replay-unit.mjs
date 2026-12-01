import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {test} from 'node:test';
import {readObservedLimitTouches,readReplay,replaySchema} from '../server/a-share-replay.mjs';
import {liveArchiveSchema,liveDirectory} from '../server/a-share-live.mjs';

const siteDir=fileURLToPath(new URL('..',import.meta.url));
const day='2026-12-01',basisDay='2026-11-30',code='000792.SZ',sourceId='tencent-public-stock-quotes-v1';
const next='2026-12-02',time=(date,clock)=>Date.parse(date+'T'+clock+'+08:00'),iso=(date,clock)=>new Date(time(date,clock)).toISOString();
const now=time(next,'10:00:00');
const condition={familyId:'key-k-entry-16',setupId:code+':2026-11-25',close:10,trigger:10,invalidation:9.6,
  knownAt:iso(basisDay,'17:00:00'),activeUntil:iso(day,'15:00:00')};
const marketRange={open:9.95,high:10.8,low:9.8};

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'books-live-replay-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  async function save(clock,price,{date=day,prior=basisDay,source=clock,terms=condition,previous=10,amountWan=10000,
    range=marketRange,symbol=code,targets=1,total=targets,includePrivate=true}={}){
    const path=join(dir,liveDirectory,'days',date);await mkdir(path,{recursive:true});
    const q={code:symbol,price,prevClose:previous,changePercent:(price/previous-1)*100,amountWan,sourceAt:iso(date,source)};
    const snapshot={day:date,basisDay:prior,generation:prior+'-'+time(prior,'17:00:00'),sourceId,capturedAt:iso(date,clock),total,requested:targets,quotes:[q]};
    const record={schema:liveArchiveSchema,snapshot,basisSourceId:'tickflow-free-forward-v1',basisAsOf:iso(prior,'15:00:00'),
      conditions:terms?{[symbol]:Array.isArray(terms)?terms:[terms]}:{},ranges:includePrivate?{[symbol]:range}:undefined};
    const file=join(path,time(date,clock)+'.json.gz');await writeFile(file,gzipSync(JSON.stringify(record)));return file;
  }
  async function freezeA14({date='2026-11-30',basis='2026-11-27',price=10.10,missing=[],overrides={},rowOverrides={},gzipOnly=false}={}){
    const sourceAt=iso(date,'14:00:33'),receivedAt=iso(date,'14:00:34'),computedAt=iso(date,'14:03:12');
    const generation=date+'-'+time(date,'14:00:34'),historyGeneration=basis+'-'+time(basis,'16:00:00'),historySourceId='tickflow-free-forward-v1';
    const familyId='entry-confirmation-16',ruleVersion='books.a-share.a14.2026-11-25.v1',setupId=code+':'+basis;
    const row={id:JSON.stringify([sourceId,ruleVersion,familyId,setupId,code,date]),phase:'a14',day:date,anchorDay:date,sourceId,generation,
      historyGeneration,historySourceId,basisDay:basis,code,familyId,ruleVersion,setupId,basisClose:10,quotePrevClose:10,
      quoteSourceAt:sourceAt,asOf:sourceAt,receivedAt,conditionKnownAfter:receivedAt,firstSeenAt:receivedAt,activeUntil:iso(date,'15:00:00'),
      reference:{close:price,trigger:10,invalidation:9.6},qualified:false,actualFillVerified:false,observations:{},...rowOverrides};
    const current=price===null?[]:[row];
    const report={schema:'books.a-share.opportunity-workbench.v1',version:'books.a-share.opportunity-tracking.2026-11-25.v1',
      phase:'a14',completed:true,datasetBound:true,generation,sourceId,day:date,historyGeneration,historySourceId,
      asOf:current.length?sourceAt:computedAt,computedAt,marketContext:{historyDay:basis},current,missing,
      tracks:current.map(value=>({id:value.id,firstSeenAt:value.firstSeenAt,original:value,observations:value.observations})),
      summary:{candidateCount:current.length,shortlistCount:current.length+missing.length,missingCount:missing.length,qualifiedCount:0},...overrides};
    const folder=join(dir,'intraday-preselection-v1','days',date);await mkdir(folder,{recursive:true});
    const body=JSON.stringify(report);await writeFile(join(folder,'report.json'+(gzipOnly?'.gz':'')),gzipOnly?gzipSync(body):body);
  }
  return {dir,save,freezeA14,read:input=>readReplay({dir,siteDir,now,...input})};
}

test('no invented date when recording is absent, and explicit future or unobserved dates stay empty',async t=>{
  const f=await fixture(t),empty=await f.read();
  assert.equal(empty.schema,replaySchema);assert.equal(empty.day,null);assert.equal(empty.status,'not_collected');
  assert.deepEqual(empty.availableDays,[]);assert.deepEqual(empty.events,[]);
  await f.save('09:35:05',9.95);
  const other=await f.read({day:'2026-11-30',code});assert.equal(other.status,'not_collected');
  const before=await f.read({day,until:'09:30',code});assert.equal(before.status,'not_collected');
  const missing=await f.read({day,code:'600519.SH'});assert.equal(missing.status,'no_observations');assert.equal(missing.coverage.observed,0);
  assert.equal((await f.read({day:'2026-02-30'})).status,'invalid_query');
  assert.equal((await f.read({code:'../../secrets'})).status,'invalid_query');
});

test('replay honors both point-in-time clocks and recognizes only captured comparable crossings, invalidation and first above',async t=>{
  const f=await fixture(t);
  await f.save('09:36:01',10.04,{source:'09:35:58'});
  await f.save('09:30:20',9.95);
  await f.save('09:40:10',9.50,{range:{...marketRange,low:9.5}});
  await f.save('09:45:00',10.12);
  const first=f.read({day,code,until:'09:35'}),complete=f.read({day,code});
  assert.deepEqual((await first).events.map(x=>x.state),['below']);
  const observed=await complete;
  assert.equal(observed.status,'ready');assert.equal(observed.coverage.snapshots,4);
  assert.deepEqual(observed.events.map(x=>x.state),['below','break','invalid']);
  assert.equal(observed.events[1].scope,'as_known');assert.equal(observed.events[1].sourceAt,iso(day,'09:35:58'));
  assert.equal(observed.events[1].capturedAt,iso(day,'09:36:01'));assert.equal(observed.simulation.status,'disabled');
  const firstAbove=await fixture(t);await firstAbove.save('09:40:00',10.04);await firstAbove.save('09:45:00',10.1);
  const unproven=await firstAbove.read({day,code,simulate:true});
  assert.deepEqual(unproven.events.map(x=>x.state),['first_above']);assert.deepEqual(unproven.simulation.trades,[]);
});

test('expiry, future condition metadata, non-advancing samples, basis mismatch and partial archives never imply real triggers',async t=>{
  const f=await fixture(t),expired={...condition,activeUntil:iso(day,'09:30:00')};
  await f.save('09:35:00',9.95,{terms:expired});await f.save('09:40:00',10.04,{terms:expired});
  assert.deepEqual((await f.read({day,code})).events.map(x=>x.state),['reference']);
  const later={...condition,knownAt:iso(day,'09:41:00')};
  const uncertain=await fixture(t);
  await uncertain.save('09:35:00',9.95,{terms:later});await uncertain.save('09:40:00',9.96,{previous:9.8});
  await uncertain.save('09:45:00',10.04,{targets:2});
  await uncertain.save('09:46:10',10.10,{source:'09:45:00'});
  const result=await uncertain.read({day,code,simulate:true});
  assert.equal(result.status,'partial');assert.deepEqual(result.events.map(x=>x.state),['reference','basis_mismatch','first_above']);
  assert.equal(result.events[1].scope,'reference');assert.deepEqual(result.simulation.trades,[]);
  assert.equal(result.coverage.to,iso(day,'09:45:00'));
  const bad=await uncertain.save('09:48:30',10.1);await writeFile(bad,'not gzip');
  assert.equal((await uncertain.read({day,code})).coverage.rejected,1);
});

test('exactly touching the boundary is an observation and a subsequent move above counts as crossing',async t=>{
  const f=await fixture(t);
  await f.save('09:35:00',10);
  const touching=await f.read({day,code,until:'09:35'});
  assert.deepEqual(touching.events.map(row=>row.state),['at_reference']);
  await f.save('09:40:00',10.01);
  const later=await f.read({day,code});
  assert.deepEqual(later.events.map(row=>row.state),['at_reference','break']);
});

test('limit recap uses its actual same-day cap and the first advancing sample at that price',async t=>{
  const f=await fixture(t),limitPrice=10.5,stocks=[{code,limitPrice},{code:'600519.SH',limitPrice:1300}];
  const read=options=>readObservedLimitTouches({dir:f.dir,siteDir,day,now,stocks,...options});
  assert.equal((await read()).status,'not_collected');
  assert.equal((await read({stocks:[{code}]})).status,'missing_limits');
  await f.save('09:45:00',10.8,{source:'09:44:30'});
  await f.save('09:30:30',10.2,{range:{...marketRange,high:limitPrice}});
  await f.save('09:34:30',limitPrice,{source:'09:30:25'});
  await f.save('09:40:15',limitPrice,{source:'09:40:09'});
  await f.save('09:46:00',limitPrice);
  await f.save('09:40:00',1300,{date:next,prior:day,symbol:'600519.SH',previous:1250});
  const result=await read();
  assert.equal(result.status,'partial');
  assert.deepEqual(result.coverage,{snapshots:5,rejected:0,eligible:2,observed:1,from:iso(day,'09:30:30'),to:iso(day,'09:46:00')});
  assert.deepEqual(result.byCode,{[code]:{sourceAt:iso(day,'09:40:09'),capturedAt:iso(day,'09:40:15')}});
});

test('long-only estimates require the next quote, cap chase, and compute fees only from next-day opening evidence',async t=>{
  const f=await fixture(t),expired={...condition,activeUntil:iso(day,'09:30:00')};
  await f.save('09:35:00',9.95,{terms:expired});
  await f.save('09:40:00',10.04,{terms:expired});
  assert.equal((await f.read({day,code,until:'09:40',simulate:true})).simulation.status,'waiting_next_quote');
  await f.save('09:45:00',10.11,{terms:expired});
  await f.save('14:55:00',10.15,{terms:expired});
  const stillWaiting=await f.read({day,code,simulate:true});
  assert.equal(stillWaiting.simulation.status,'waiting_next_session');
  assert.equal(stillWaiting.simulation.trades[0].entry.price,10.11);
  assert.equal(stillWaiting.simulation.trades[0].entry.sourceAt,iso(day,'09:45:00'));
  assert.equal(stillWaiting.simulation.trades[0].nextSession,next);assert.equal(stillWaiting.simulation.trades[0].exit,null);
  assert.equal(stillWaiting.simulation.trades[0].scope,'assumed_threshold');
  const closeOfEntryDay={...condition,close:10.15,knownAt:iso(day,'16:00:00'),activeUntil:iso(next,'09:30:00')};
  await f.save('09:33:03',10.50,{date:next,prior:day,terms:closeOfEntryDay,previous:10.15,range:{open:10.50,high:10.50,low:10.50}});
  await f.save('09:34:03',10.50,{date:next,prior:day,terms:closeOfEntryDay,previous:10.20,range:{open:10.50,high:10.55,low:10.40}});
  const mismatch=(await f.read({day,code,simulate:true})).simulation.trades[0];
  assert.equal(mismatch.exit,null);assert.equal(mismatch.netReturnPercent,null);assert.equal(mismatch.exitReason,'opening_basis_unverified');
  await f.save('09:35:03',10.50,{date:next,prior:day,terms:closeOfEntryDay,previous:10.15,range:{open:10.50,high:10.55,low:10.40}});
  const model=(await f.read({day,code,simulate:true})).simulation,trade=model.trades[0];
  assert.equal(model.status,'complete');assert.equal(trade.exit.sourceAt,iso(next,'09:35:03'));
  assert.ok(Math.abs(trade.netReturnPercent-((10.5*(1-.0015)/(10.11*(1+.0015))-1)*100))<1e-9);
  assert.ok(trade.grossReturnPercent>trade.netReturnPercent);
  assert.equal(trade.exitReason,null);
  const blocked=await fixture(t);await blocked.save('09:35:00',9.95);await blocked.save('09:40:00',10.04);
  await blocked.save('09:45:00',10.25);await blocked.save('09:50:00',10.08);
  assert.equal((await blocked.read({day,code,simulate:true})).simulation.totalTrades,0);
});

test('a frozen 14:00-only day is selectable at its real publication time and cannot produce a crossing or modeled entry',async t=>{
  const f=await fixture(t);await f.freezeA14({gzipOnly:true});
  const result=await f.read({code,simulate:true});
  assert.equal(result.day,'2026-11-30');assert.deepEqual(result.availableDays,['2026-11-30']);
  assert.equal(result.status,'partial');assert.equal(result.coverage.snapshots,1);assert.equal(result.coverage.continuousSnapshots,0);
  assert.equal(result.coverage.a14Snapshots,1);assert.equal(result.coverage.a14Observed,1);assert.equal(result.coverage.a14Targets,1);
  assert.deepEqual(result.events.map(row=>[row.kind,row.state,row.scope]),[['a14','first_above','as_known']]);
  assert.equal(result.events[0].sourceAt,iso('2026-11-30','14:00:33'));
  assert.equal(result.events[0].receivedAt,iso('2026-11-30','14:00:34'));
  assert.equal(result.events[0].capturedAt,iso('2026-11-30','14:03:12'));
  assert.equal(result.simulation.totalTrades,0);
  const earlier=await f.read({day:'2026-11-30',code,until:'14:00',simulate:true});
  assert.equal(earlier.status,'not_collected');assert.deepEqual(earlier.events,[]);
  const wrong=await f.read({day:'2026-11-30',code:'600519.SH'});
  assert.equal(wrong.status,'no_observations');assert.equal(wrong.coverage.a14Snapshots,1);
});

test('verified zero-candidate 14:00 archive gives completed-zero coverage and invalid or future archives are never listed',async t=>{
  const f=await fixture(t);await f.freezeA14({date:'2026-11-27',basis:'2026-11-26',price:null,
    missing:[{code:'601728.SH',reason:'条件失效',retryable:false},{code:'000166.SZ',reason:'已拉升',retryable:false}]});
  await f.freezeA14({overrides:{completed:false}});
  await f.freezeA14({date:day,basis:basisDay,rowOverrides:{conditionKnownAfter:iso(day,'14:04:00')}});
  await f.freezeA14({date:next,basis:day});
  const result=await f.read({simulate:true});
  assert.deepEqual(result.availableDays,['2026-11-27']);assert.equal(result.day,'2026-11-27');
  assert.equal(result.status,'no_observations');assert.equal(result.coverage.a14Snapshots,1);assert.equal(result.coverage.a14Targets,2);
  assert.equal(result.coverage.a14Observed,0);assert.deepEqual(result.events,[]);assert.equal(result.simulation.totalTrades,0);
});
