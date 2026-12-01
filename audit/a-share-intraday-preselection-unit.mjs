import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {gzipSync} from 'node:zlib';
import {collectIntradayPreselection,recheckIntradayCandidate,parseTencentQuotes,sourceId} from '../server/a-share-intraday-preselection.mjs';
import {closeCandidateVersion} from '../server/a-share-entry-current.mjs';
import calendar from '../market-calendar.js';

test('14:00 timer has bounded same-day checks and never replays a missed market snapshot',async()=>{
 const timer=await readFile(new URL('../server/books-a-share-a14.timer',import.meta.url),'utf8');
 const service=await readFile(new URL('../server/books-a-share-a14.service',import.meta.url),'utf8');
 assert.deepEqual(timer.match(/^OnCalendar=.+$/gm),['OnCalendar=Mon..Fri *-*-* 14:00:30 Asia/Shanghai','OnCalendar=Mon..Fri *-*-* 14:03:00 Asia/Shanghai','OnCalendar=Mon..Fri *-*-* 14:07:00 Asia/Shanghai']);
 assert.match(timer,/^Persistent=false$/m);assert.match(service,/--max-old-space-size=128 .*a-share-intraday-preselection\.mjs$/m);
 assert.match(service,/^User=books$/m);assert.doesNotMatch(service,/EnvironmentFile=|API_KEY|TOKEN/);
});

const historySource='tickflow-free-forward-v1',historyDay='2026-11-25',day='2026-11-26',generation='2026-11-25-1',receivedAt=day+'T14:00:31+08:00';
const prices=[];for(let date=Date.parse(historyDay+'T00:00:00Z');prices.length<61;date-=86400000){const day=new Date(date).toISOString().slice(0,10);if(calendar.session('CN',day).open)prices.unshift({date:day,open:10,high:10.1,low:9.9,close:10,volume:100});}
const parent=(code='600001.SH')=>({code,name:'Fixture',day:historyDay,stage:'waiting_breakout',remainingSessions:2,setupId:code+':2026-11-23',patternIds:['regain-ma-20'],trigger:{above:10.2},invalidation:{below:9.5},distanceToTriggerPct:-1.96});
const source=()=>({sourceId:historySource,day:historyDay,status:'ready',adjustment:'qfq',fetchedAt:historyDay+'T16:00:00+08:00',bars:structuredClone(prices)});
const quote=(code='600001.SH')=>({code,name:'Fixture',price:10.25,prevClose:10,open:10.01,high:10.3,low:10,sourceAt:day+'T14:00:30+08:00'});
const input=()=>({parent:parent(),source:source(),reference:{code:'000300.SH',bars:structuredClone(prices)},quote:quote(),day,receivedAt,historyGeneration:generation});
function line(symbol,at='20261126140030',overrides={}){
 const fields=Array(88).fill('');Object.assign(fields,{1:'Fixture',2:symbol.slice(2),3:'10.25',4:'10',5:'10.01',6:'9999',30:at,33:'10.3',34:'10'},overrides);return 'v_'+symbol+'="'+fields.join('~')+'";';
}
test('accepts omitted symbols but rejects malformed, wrong and duplicate public quote records',()=>{
 const rows=parseTencentQuotes(line('sh600001')+'\r\n',['sh600001','sh600002']);assert.equal(rows.get('sh600001').price,10.25);assert.equal(rows.get('sh600001').sourceAt,day+'T14:00:30+08:00');assert.equal(rows.has('sh600002'),false);
 assert.equal(parseTencentQuotes(' \r\n',['sh600001']).size,0);
 assert.throws(()=>parseTencentQuotes(line('sh600002'),['sh600001']),/身份/);
 assert.throws(()=>parseTencentQuotes(line('sh600001')+line('sh600001'),['sh600001']),/重复/);
 assert.throws(()=>parseTencentQuotes(line('sh600001')+'\nv_sh600002="broken', ['sh600001','sh600002']),/格式/);
 assert.throws(()=>parseTencentQuotes(line('sh600001',undefined,{2:'600002'}),['sh600001']),/格式/);
 assert.throws(()=>parseTencentQuotes('globalThis.compromised=true',['sh600001']),/格式/);assert.equal(globalThis.compromised,undefined);
});
test('Tencent cumulative amount requires matching integer yuan, lots, price, and display units',()=>{
 const sampleA={3:'22.79',4:'22.9',5:'23',33:'23.01',34:'22.79',35:'22.79/252557/576449759',36:'252557',37:'57645'};
 const sampleB={3:'1471.17',4:'1465.5',5:'1470',33:'1475',34:'1460',35:'1471.17/17351/2538052956',36:'17351',37:'253805'};
 const read=overrides=>parseTencentQuotes(line('sh600001',undefined,overrides),['sh600001']).get('sh600001');
 assert.equal(read(sampleA).quoteAmountWan,57645);
 assert.equal(read(sampleB).quoteAmountWan,253805);
 assert.equal(read({...sampleA,37:'57644'}).quoteAmountWan,57645);
 for(const changes of [{35:''},{35:'22.80/252557/576449759'},{35:'22.79/252557/576449759.1'},
   {35:'22.79/252557/0'},{36:'252558'},{37:'57647'},{37:''}]){
  const row=read({...sampleA,...changes});assert.equal(row.price,22.79);assert.equal(row.quoteAmountWan,undefined);
 }
});
test('fresh current-day trigger is a distinct unvalidated observation with real quote and receipt timestamps',()=>{
 const result=recheckIntradayCandidate(input());assert.equal(result.accepted,true);assert.equal(result.row.state,'triggered_B');assert.equal(result.row.qualified,false);assert.equal(result.row.phase,'a14');assert.equal(result.row.sourceId,sourceId);assert.equal(result.row.historySourceId,historySource);assert.equal(result.row.anchorDay,day);assert.equal(result.row.basisDay,historyDay);assert.equal(result.row.firstSeenAt,receivedAt);assert.equal(result.bars.at(-1).volume,null);assert.equal(result.bars.at(-1).close,10.25);
});
test('never bridges mismatched price bases, reuses yesterday triggered B, or accepts expired or stale quotes',()=>{
 for(const change of [v=>v.quote.prevClose=9.8,v=>v.parent.stage='triggered_at_close',v=>v.parent.remainingSessions=0,v=>v.quote.sourceAt=historyDay+'T14:00:30+08:00',v=>v.quote.sourceAt=day+'T13:59:59+08:00',v=>v.receivedAt=day+'T14:11:00+08:00',v=>v.quote.name='*ST Fixture']){const value=input();change(value);assert.equal(recheckIntradayCandidate(value).accepted,false);}
});
test('invalidation, opening gap and overheating remove candidates while an untriggered near price stays near B',()=>{
 for(const change of [v=>v.quote.low=9.4,v=>v.quote.open=10.5,v=>{v.quote.price=10.5;v.quote.high=10.6;},v=>{v.source.bars.at(-5).close=9;},v=>{v.source.bars.at(-20).close=8;}]){const value=input();change(value);assert.equal(recheckIntradayCandidate(value).accepted,false);}
 const near=input();near.quote.price=10.15;assert.equal(recheckIntradayCandidate(near).row.state,'near_B');
});
async function fixture(t,count=6,createParent=parent){
 const dir=await mkdtemp(join(tmpdir(),'books-a14-'));t.after(()=>rm(dir,{recursive:true,force:true}));const target=join(dir,'generations',generation),raw=join(dir,'private','generations',generation);await mkdir(join(target,'entry-current-v2'),{recursive:true});await mkdir(raw,{recursive:true});
 const batch={generation,sourceId:historySource,day:historyDay,asOf:historyDay+'T15:00:00+08:00',total:1000,ready:1000,fullMarket:true},parents=Array.from({length:count},(_,i)=>createParent(String(600001+i)+'.SH'));
 const entryFile=join(target,'entry-current-v2/report.json');
 await writeFile(join(dir,'current.json'),JSON.stringify(batch));await writeFile(join(target,'complete.json'),JSON.stringify({...batch,completed:true,closeCandidateVersion}));await writeFile(entryFile,JSON.stringify({...batch,schema:'books.a-share.entry-current.v1',version:closeCandidateVersion,datasetBound:true,completed:true,current:parents}));
 await writeFile(join(raw,'history-all.ndjson'),[{schema:'books.a-share.history.v1',...batch,historyRequested:500,reference:{code:'000300.SH',bars:prices}},...parents.map(stock=>({stock,source:source()}))].map(JSON.stringify).join('\n'));
 let clock=Date.parse(receivedAt);const requests=[],waits=[],calendar={clock:()=>({date:day,time:'140031'}),session:()=>({verified:true,open:true}),latestClosed:()=>({date:historyDay})};
 const fetch=async url=>{requests.push(String(url));const symbols=String(url).split('/q=')[1].split(',');const at=new Date(clock-1000+8*3600000).toISOString().slice(0,19).replace(/[-:T]/g,'');return new Response(symbols.map(symbol=>line(symbol,at)).join('\n'));};
 return {dir,entryFile,parents,requests,waits,setClock:value=>clock=Date.parse(value),options:{dir,siteDir:process.cwd(),calendar,fetch,now:()=>clock,wait:async ms=>{waits.push(ms);clock+=ms;}}};
}
async function appendParents(fixture,...parents){
 const entry=JSON.parse(await readFile(fixture.entryFile));
 entry.current.push(...parents);
 await writeFile(fixture.entryFile,JSON.stringify(entry));
}
async function legacyCapture(fixture,filename){
 const file=join(fixture.dir,'intraday-preselection-v1/days',day,filename),report=JSON.parse(await readFile(file));
 delete report.method.shortlistPolicy;
 const body=JSON.stringify(report);
 await writeFile(file,body);
 await writeFile(file+'.gz',gzipSync(body));
 await appendParents(fixture,...fixture.parents.map(row=>({...row,setupId:row.code+':2026-11-24',trigger:{above:10.1},invalidation:{below:9.7},distanceToTriggerPct:-.99})));
 return report;
}

test('a verified amount is frozen with the original quote, while refetching a completed batch makes no request',async t=>{
 const f=await fixture(t,1),target=join(f.dir,'intraday-preselection-v1/days',day);
 const fetch=async()=>new Response(line('sh600001',undefined,{35:'10.25/252557/258449759',36:'252557',37:'25845'}));
 const {attempt,lastSuccess}=await collectIntradayPreselection({...f.options,fetch});
 assert.equal(attempt.status,'complete');assert.equal(attempt.requests,1);
 assert.equal(lastSuccess.current[0].quoteAmountWan,25845);
 assert.equal(lastSuccess.tracks[0].original.quoteAmountWan,25845);
 const raw=JSON.parse(await readFile(join(target,'private-quotes-'+Date.parse(receivedAt)+'-0.json'),'utf8'));
 assert.equal(raw.quotes[0].quoteAmountWan,25845);
 const frozen=await readFile(join(target,'report.json'),'utf8');
 const next=await collectIntradayPreselection(f.options);
 assert.equal(next.attempt.status,'no_new_snapshot');assert.equal(next.attempt.requests,0);
 assert.equal(await readFile(join(target,'report.json'),'utf8'),frozen);
});

test('a new shortlist keeps the nearest setup per stock, the previous tie choice and the 20-stock limit',async t=>{
 const f=await fixture(t,21),[nearest,tied]=f.parents;
 const farther={...nearest,setupId:nearest.code+':2026-11-24',trigger:{above:10.4},invalidation:{below:9.7},distanceToTriggerPct:-3.85};
 const sameDistance={...tied,setupId:tied.code+':2026-11-24',invalidation:{below:9.7}};
 await appendParents(f,farther,sameDistance);

 const {attempt,lastSuccess}=await collectIntradayPreselection(f.options);
 assert.equal(attempt.status,'complete');
 assert.equal(attempt.requests,4);
 assert.equal(lastSuccess.summary.shortlistCount,20);
 assert.deepEqual(lastSuccess.current.map(row=>row.code),f.parents.slice(0,20).map(row=>row.code));
 const [first,second]=lastSuccess.current;
 assert.equal(first.setupId,nearest.setupId);
 assert.equal(first.state,'triggered_B');
 assert.deepEqual(first.reference,{close:10.25,trigger:10.2,invalidation:9.5});
 assert.equal(second.setupId,sameDistance.setupId);
 assert.equal(second.reference.invalidation,9.7);
 assert.equal(lastSuccess.method.shortlistPolicy,'closest-b-per-symbol-v1');
});

test('an unmarked completed shortlist restores its original setup and published pointer without new quotes',async t=>{
 const f=await fixture(t,1),root=join(f.dir,'intraday-preselection-v1'),target=join(root,'days',day);
 await collectIntradayPreselection(f.options);
 const legacy=await legacyCapture(f,'report.json'),archive=await readFile(join(target,'report.json'));
 const chart=await readFile(join(target,'charts/600001.SH-60.svg'));
 await unlink(join(root,'current.json'));
 await unlink(join(root,'current.json.gz'));

 const restored=await collectIntradayPreselection(f.options);
 assert.equal(restored.attempt.status,'no_new_snapshot');
 assert.equal(restored.attempt.requests,0);
 assert.equal(f.requests.length,1);
 assert.deepEqual(restored.lastSuccess,legacy);
 assert.deepEqual(await readFile(join(root,'current.json')),archive);
 assert.deepEqual(await readFile(join(target,'report.json')),archive);
 assert.deepEqual(await readFile(join(target,'charts/600001.SH-60.svg')),chart);
});

test('an unmarked pending shortlist only retries missing quotes with the original setups and capture times',async t=>{
 const f=await fixture(t,2),target=join(f.dir,'intraday-preselection-v1/days',day);
 const first=await collectIntradayPreselection({...f.options,fetch:async()=>new Response(line('sh600001')+line('sh600002','20261126135959'))});
 assert.equal(first.attempt.status,'waiting_source');
 const legacy=await legacyCapture(f,'pending.json'),chart=await readFile(join(target,'charts/600001.SH-60.svg'));
 f.setClock(day+'T14:03:01+08:00');

 const {attempt,lastSuccess}=await collectIntradayPreselection(f.options);
 assert.equal(attempt.status,'complete');
 assert.deepEqual(f.requests,['https://qt.gtimg.cn/q=sh600002']);
 assert.equal(lastSuccess.method.shortlistPolicy,undefined);
 assert.equal(lastSuccess.generation,legacy.generation);
 assert.deepEqual(lastSuccess.current[0],legacy.current[0]);
 assert.deepEqual(lastSuccess.tracks[0],legacy.tracks[0]);
 assert.deepEqual(await readFile(join(target,'charts/600001.SH-60.svg')),chart);
 assert.equal(lastSuccess.current[1].setupId,f.parents[1].setupId);
 assert.equal(lastSuccess.current[1].firstSeenAt,'2026-11-26T06:03:01.000Z');
});

test('quotes exactly 2% below B are near B while one cent lower remains a watch',()=>{
 const value=input();
 value.parent.trigger.above=10.5;
 value.quote.price=10.29;
 assert.equal(recheckIntradayCandidate(value).row.state,'near_B');
 value.quote.price=10.28;
 assert.equal(recheckIntradayCandidate(value).row.state,'watch');
});

test('completed and pending captures without a near-B policy preserve their original boundary classification',async t=>{
 for(const completed of [true,false]){
  const f=await fixture(t,completed?1:2,code=>({...parent(code),trigger:{above:10.5}}));
  const file=join(f.dir,'intraday-preselection-v1/days',day,completed?'report.json':'pending.json');
  const first=await collectIntradayPreselection({...f.options,fetch:async()=>new Response(line('sh600001',undefined,{3:'10.29'}))});
  assert.equal(first.attempt.status,completed?'complete':'waiting_source');
  const legacy=JSON.parse(await readFile(file));
  assert.equal(legacy.method.nearBPolicy,'inclusive-2-percent-v1');
  assert.equal(legacy.current[0].state,'near_B');
  delete legacy.method.nearBPolicy;
  legacy.current[0].state='watch';
  legacy.tracks[0].original.state='watch';
  const original=JSON.stringify(legacy);
  await writeFile(file,original);
  await writeFile(file+'.gz',gzipSync(original));
  f.setClock(day+'T14:03:01+08:00');

  const calls=[],result=await collectIntradayPreselection({...f.options,fetch:async url=>{calls.push(url);return new Response(line('sh600002','20261126140300',{3:'10.29'}));}});
  assert.equal(result.attempt.status,completed?'no_new_snapshot':'complete');
  assert.deepEqual(calls,completed?[]:['https://qt.gtimg.cn/q=sh600002']);
  assert.deepEqual(result.lastSuccess.current[0],legacy.current[0]);
  assert.deepEqual(result.lastSuccess.tracks[0],legacy.tracks[0]);
  assert.equal(result.lastSuccess.method.nearBPolicy,undefined);
  if(completed)assert.equal(await readFile(file,'utf8'),original);
  else assert.equal(result.lastSuccess.current[1].state,'watch');
 }
});

test('collects at most five symbols per request, freezes one cohort, and a second scheduled check makes no requests',async t=>{
 const f=await fixture(t);const first=await collectIntradayPreselection(f.options);assert.equal(first.attempt.status,'complete');assert.equal(f.requests.length,2);assert.equal(f.waits.length,1);assert.equal(f.waits[0],6500);assert.equal(first.lastSuccess.current.length,6);assert(first.lastSuccess.current.every(row=>row.generation===first.lastSuccess.generation));assert(first.lastSuccess.current.every(row=>row.qualified===false&&row.phase==='a14'));assert.equal(new Set(first.lastSuccess.current.map(row=>row.receivedAt)).size,2);
 const frozen=await readFile(join(f.dir,'intraday-preselection-v1/days',day,'report.json'));const second=await collectIntradayPreselection(f.options);assert.equal(second.attempt.status,'no_new_snapshot');assert.equal(f.requests.length,2);assert.deepEqual(await readFile(join(f.dir,'intraday-preselection-v1/days',day,'report.json')),frozen);
 const svg=await readFile(join(f.dir,'intraday-preselection-v1/days',day,'charts/600001.SH-60.svg'),'utf8');assert.match(svg,/data-phase="a14"/);assert.match(svg,/data-kind="B" data-day="2026-11-26"/);
});
test('closed hours make zero requests and an explicit 403 keeps the stock source stopped on the next run',async t=>{
 const f=await fixture(t,1);const closed=await collectIntradayPreselection({...f.options,calendar:{...f.options.calendar,clock:()=>({date:day,time:'180000'})}});assert.equal(closed.attempt.status,'closed');assert.equal(closed.attempt.requests,0);
 let calls=0;const denied={...f.options,fetch:async()=>{calls++;return new Response('Denied',{status:403});}};const first=await collectIntradayPreselection(denied);assert.equal(first.attempt.status,'held');assert.equal(first.lastSuccess,null);assert.equal(calls,1);const second=await collectIntradayPreselection(denied);assert.equal(second.attempt.status,'held');assert.equal(second.attempt.requests,0);assert.equal(calls,1);
});
test('recent missing trading sessions are not replaced with older bars and old invalid prices only shorten the real chart prefix',()=>{
 const missing=input();missing.source.bars.splice(-10,1);assert.equal(recheckIntradayCandidate(missing).accepted,false);const halted=input();halted.source.bars.at(-4).volume=0;assert.equal(recheckIntradayCandidate(halted).accepted,false);
 const old=input();old.source.bars[0].close=0;const result=recheckIntradayCandidate(old);assert.equal(result.accepted,true);assert.equal(result.bars.length,61);assert.equal(result.bars[0].date,prices[1].date);
});
test('a stale quote with a mismatched previous close remains retryable until a fresh quote arrives',async t=>{
 const f=await fixture(t,1);const first=await collectIntradayPreselection({...f.options,fetch:async()=>new Response(line('sh600001','20261125145900',{4:'9.80'}))});assert.equal(first.attempt.status,'waiting_source');assert.equal(first.lastSuccess,null);await assert.rejects(readFile(join(f.dir,'intraday-preselection-v1/days',day,'report.json')),/ENOENT/);
 f.setClock(day+'T14:03:01+08:00');
 const next=await collectIntradayPreselection(f.options);assert.equal(next.attempt.status,'complete');assert.equal(next.lastSuccess.current.length,1);
});
test('wrong source bindings and future history reads fail before contacting the public quote source',async t=>{
 const f=await fixture(t,1),file=join(f.dir,'generations',generation,'entry-current-v2/report.json'),entry=JSON.parse(await readFile(file));entry.sourceId='other';await writeFile(file,JSON.stringify(entry));const failed=await collectIntradayPreselection(f.options);assert.equal(failed.attempt.status,'failed');assert.equal(f.requests.length,0);
});

test('a mixed fresh/stale first pass stays private and later requests only retryable stocks without changing first-seen episodes',async t=>{
 const f=await fixture(t),root=join(f.dir,'intraday-preselection-v1'),target=join(root,'days',day),calls=[];
 const first=await collectIntradayPreselection({...f.options,fetch:async url=>{
  const symbols=String(url).split('/q=')[1].split(',');calls.push(symbols);return new Response(symbols.map(symbol=>line(symbol,symbol==='sh600006'?'20261126135959':'20261126140030')).join('\n'));
 }});assert.equal(first.attempt.status,'waiting_source');assert.equal(first.lastSuccess,null);await assert.rejects(readFile(join(target,'report.json')),/ENOENT/);await assert.rejects(readFile(join(root,'current.json')),/ENOENT/);
 const staged=JSON.parse(await readFile(join(target,'pending.json'))),firstChart=await readFile(join(target,'charts/600001.SH-60.svg'));assert.equal(staged.completed,false);assert.equal(staged.current.length,5);assert.deepEqual(staged.missing.map(row=>row.code),['600006.SH']);
 f.setClock(day+'T14:03:01+08:00');const next=await collectIntradayPreselection({...f.options,fetch:async url=>{const symbols=String(url).split('/q=')[1].split(',');calls.push(symbols);return new Response(symbols.map(symbol=>line(symbol,'20261126140300')).join('\n'));}});
 assert.equal(next.attempt.status,'complete');assert.deepEqual(calls.at(-1),['sh600006']);assert.equal(next.lastSuccess.current.length,6);assert.deepEqual(next.lastSuccess.current.slice(0,5),staged.current);assert.deepEqual(next.lastSuccess.tracks.slice(0,5),staged.tracks);assert.deepEqual(await readFile(join(target,'charts/600001.SH-60.svg')),firstChart);assert(next.lastSuccess.current.every(row=>row.generation===staged.generation));
});

test('the 14:07 check publishes real partial rows when Tencent keeps omitting a symbol, then freezes them',async t=>{
 const f=await fixture(t),target=join(f.dir,'intraday-preselection-v1/days',day),calls=[];
 const fetch=async url=>{calls.push(url);return new Response(String(url).split('/q=')[1].split(',').filter(symbol=>symbol!=='sh600004').map(symbol=>line(symbol)).join('\n'));};
 assert.equal((await collectIntradayPreselection({...f.options,fetch})).attempt.status,'waiting_source');const staged=JSON.parse(await readFile(join(target,'pending.json')));
 f.setClock(day+'T14:07:01+08:00');const last=await collectIntradayPreselection({...f.options,fetch});assert.equal(last.attempt.status,'complete');assert.equal(last.lastSuccess.current.length,5);assert.deepEqual(last.lastSuccess.missing,[{code:'600004.SH',reason:'腾讯响应未返回该证券报价',retryable:true}]);assert.equal(last.lastSuccess.method.partial,true);assert.match(last.lastSuccess.method.reason,/最后补查.*缺项/);assert.deepEqual(last.lastSuccess.current,staged.current);assert.deepEqual(last.lastSuccess.tracks,staged.tracks);
 assert.equal(calls.at(-1),'https://qt.gtimg.cn/q=sh600004');
 const original=await readFile(join(target,'report.json'));const frozen=await collectIntradayPreselection({...f.options,fetch});assert.equal(frozen.attempt.requests,0);assert.equal(calls.length,3);assert.deepEqual(await readFile(join(target,'report.json')),original);
});

test('the last check records an actionable failure when all usable quotes remain unavailable',async t=>{
 const f=await fixture(t,1),root=join(f.dir,'intraday-preselection-v1'),target=join(root,'days',day);
 f.setClock(day+'T14:07:01+08:00');const result=await collectIntradayPreselection({...f.options,fetch:async()=>new Response(line('sh600001','20261126135959'))});
 assert.equal(result.attempt.status,'failed');assert.match(result.attempt.error,/最后补查.*检查腾讯行情/);
 assert.equal(result.lastSuccess,null);assert.deepEqual(JSON.parse(await readFile(join(root,'status.json'))),result.attempt);
 await assert.rejects(readFile(join(target,'report.json')),/ENOENT/);assert.equal(JSON.parse(await readFile(join(target,'pending.json'))).completed,false);
});

test('an empty shortlist shares one batch time even when the clock advances on every read',async t=>{
 const f=await fixture(t,0);let clock=Date.parse(receivedAt);
 const {attempt,lastSuccess}=await collectIntradayPreselection({...f.options,now:()=>clock++});
 assert.equal(attempt.status,'complete');assert.equal(attempt.requests,0);
 assert.equal(lastSuccess.summary.shortlistCount,0);assert.equal(lastSuccess.asOf,lastSuccess.computedAt);
});

test('a validated frozen day restores a missing or malformed pointer without requests or archive rewrites',async t=>{
 const f=await fixture(t,1),root=join(f.dir,'intraday-preselection-v1'),target=join(root,'days',day);const first=await collectIntradayPreselection(f.options),archive=await readFile(join(target,'report.json'));
 await unlink(join(root,'current.json'));await unlink(join(root,'current.json.gz'));
 for(const malformed of [false,true]){
  if(malformed)await writeFile(join(root,'current.json'),'{broken');
  await writeFile(join(root,'status.json'),JSON.stringify({status:'failed',error:'simulated current pointer I/O failure'}));
  const restored=await collectIntradayPreselection(f.options);assert.equal(restored.attempt.status,'no_new_snapshot');assert.equal(restored.attempt.requests,0);assert.deepEqual(await readFile(join(root,'current.json')),archive);assert.deepEqual(await readFile(join(target,'report.json')),archive);assert.deepEqual(restored.lastSuccess,first.lastSuccess);assert.equal(JSON.parse(await readFile(join(root,'status.json'))).status,'no_new_snapshot');
 }
 assert.equal(f.requests.length,1);
});

test('an unreadable frozen archive or a malformed pointer without an archive records a failed attempt offline',async t=>{
 const archived=await fixture(t,1),root=join(archived.dir,'intraday-preselection-v1'),archive=join(root,'days',day,'report.json');
 await collectIntradayPreselection(archived.options);
 const previous=await readFile(join(root,'current.json'));
 for(const content of ['{broken','null']){
  await writeFile(archive,content);
  const failed=await collectIntradayPreselection(archived.options);
  assert.equal(failed.attempt.status,'failed');assert.match(failed.attempt.error,/冻结归档读取失败/);
  assert.deepEqual(JSON.parse(await readFile(join(root,'status.json'))),failed.attempt);
  assert.deepEqual(await readFile(join(root,'current.json')),previous);assert.equal(await readFile(archive,'utf8'),content);assert.equal(archived.requests.length,1);
 }

 const missing=await fixture(t,1),brokenRoot=join(missing.dir,'intraday-preselection-v1');
 await mkdir(brokenRoot);await writeFile(join(brokenRoot,'current.json'),'{}');
 const noArchive=await collectIntradayPreselection(missing.options);
 assert.equal(noArchive.attempt.status,'failed');assert.match(noArchive.attempt.error,/发布指针读取失败.*冻结归档/);
 assert.equal(await readFile(join(brokenRoot,'current.json'),'utf8'),'{}');assert.equal(missing.requests.length,0);
});

test('wrong day, source, shortlist policy, cohort identity, history binding or changed frozen episodes cannot be recovered into the published pointer',async t=>{
 const changes=[report=>report.day=historyDay,report=>report.generation=day+'-1',report=>report.sourceId='wrong-source',report=>report.phase='close',report=>report.historyGeneration='2026-11-25-2',report=>report.computedAt=day+'T14:11:00+08:00',report=>report.method.shortlistPolicy='unknown',report=>report.method.nearBPolicy='unknown',report=>report.current[0].id='wrong',report=>report.current[0].firstSeenAt=day+'T13:59:59+08:00',report=>{report.current[0].state='watch';report.tracks[0].original.state='watch';},report=>report.tracks[0].original.reference.close=12,report=>report.current[0].chartUrls[60]='/private/wrong.svg'];
 for(const change of changes){const f=await fixture(t,1),root=join(f.dir,'intraday-preselection-v1');await collectIntradayPreselection(f.options);const before=await readFile(join(root,'current.json')),file=join(root,'days',day,'report.json'),report=JSON.parse(await readFile(file));change(report);await writeFile(file,JSON.stringify(report));const bad=await collectIntradayPreselection({...f.options,fetch:()=>{throw Error('invalid recovery must not contact source');}});assert.equal(bad.attempt.status,'failed');assert.equal(bad.attempt.requests,0);assert.deepEqual(await readFile(join(root,'current.json')),before);assert.equal(await readFile(file,'utf8'),JSON.stringify(report));}
});

test('a source refusal after staging never publishes private partial rows or retries the denied source',async t=>{
 const f=await fixture(t),root=join(f.dir,'intraday-preselection-v1');await collectIntradayPreselection({...f.options,fetch:async url=>new Response(String(url).split('/q=')[1].split(',').map(symbol=>line(symbol,symbol==='sh600006'?'20261126135959':'20261126140030')).join('\n'))});f.setClock(day+'T14:07:01+08:00');
 let calls=0;const denied={...f.options,fetch:async()=>{calls++;return new Response('Denied',{status:403});}};const stopped=await collectIntradayPreselection(denied);assert.equal(stopped.attempt.status,'held');assert.equal(stopped.lastSuccess,null);await assert.rejects(readFile(join(root,'days',day,'report.json')),/ENOENT/);const again=await collectIntradayPreselection(denied);assert.equal(again.attempt.status,'held');assert.equal(again.attempt.requests,0);assert.equal(calls,1);assert.equal(JSON.parse(await readFile(join(root,'days',day,'pending.json'))).current.length,5);
});
