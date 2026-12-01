import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createUSSelectionCache,publicSnapshot,renderUSChart} from '../server/us-selection-api.mjs';
import {trendExitVersion} from '../server/us-selection-engine.mjs';

const bars=Array.from({length:130},(_,i)=>({date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),open:100+i/10,high:102+i/10,low:99+i/10,close:101+i/10,volume:1000+i}));
const snapshot={schema:'books.us.selection.v1',asOf:bars.at(-1).date,generatedAt:'2026-11-26T10:00:00.000Z',source:{provider:'TickFlow',derivedPublic:true,rawPublic:false},short:{rows:[{symbol:'TEST',name:'Test company',asOf:bars.at(-1).date,close:bars.at(-1).close,trigger:114,invalidation:111,bars,markers:[{date:bars.at(-1).date,type:'B'}]}]},fundamentals:{rows:[{symbol:'TEST',metrics:{pe:12},companyFacts:{raw:'private'}}]},dca:{rows:[]}};
test('public projection retains computed research and removes nested raw data',()=>{
  const result=publicSnapshot(snapshot);
  assert.equal(result.short.rows[0].bars,undefined);assert.equal(result.fundamentals.rows[0].companyFacts,undefined);
  assert.equal(result.short.rows[0].trigger,114);assert.match(result.short.rows[0].chartUrl,/symbol=TEST/);
  assert.equal(publicSnapshot({...snapshot,source:{derivedPublic:false}}).short.rows.length,0);
  const privateData=publicSnapshot({...snapshot,source:{derivedPublic:false},market:{benchmarks:{SPY:{close:100}}},tracking:{rows:[{referenceClose:100}]}});
  assert.equal(privateData.market.benchmarks,undefined);assert.deepEqual(privateData.tracking.rows,[]);
});
test('public quote metrics keep verified daily scope and distinguish turnover from its proxy',()=>{
  const row=snapshot.short.rows[0],last=bars.at(-1),prior=bars.at(-2);
  const exact={...row,symbol:'EXACT',bars:[...bars.slice(0,-1),{...last,amount:2941000}]};
  const stale={...row,symbol:'STALE',trackingOnly:true,asOf:prior.date,close:prior.close,bars:bars.slice(0,-1)};
  const gap={...row,symbol:'GAP',trackingOnly:true,bars:[...bars.slice(0,-2),last]};
  const noVolume={...row,symbol:'NOVOL',trackingOnly:true,bars:[...bars.slice(0,-1),{...last,volume:0}]};
  const data=publicSnapshot({...snapshot,short:{rows:[row,exact,stale,gap,noVolume]}}).short.rows;
  const expected={asOf:snapshot.asOf,amount:last.close*last.volume,amountBasis:'close_times_provider_volume_proxy',changePercent:(last.close/prior.close-1)*100};
  assert.deepEqual(data[0].quoteMetrics,expected);
  assert.deepEqual(data[1].quoteMetrics,{...expected,amount:2941000,amountBasis:'provider_amount'});
  assert.equal(data[2].quoteMetrics,null);
  assert.deepEqual(data[3].quoteMetrics,{...expected,changePercent:null});
  assert.deepEqual(data[4].quoteMetrics,{...expected,amount:null,amountBasis:null});
  assert(data.every(row=>row.bars===undefined));
  assert.equal(publicSnapshot({...snapshot,short:{rows:[gap]}}).short.rows[0].quoteMetrics.changePercent,null);
});
test('the primary public strategy cannot borrow another strategy’s breakout and markers',()=>{
  const row={...snapshot.short.rows[0],rule:'MOMENTUM_BURST',status:'B',trendPosition:{state:'holding',reference:{trigger:109}},
    strategyViews:{MOMENTUM_BURST:{rule:'MOMENTUM_BURST',status:'waiting',trigger:119,trendPosition:null,markers:[]}}};
  const selected=publicSnapshot({...snapshot,short:{rows:[row]}}).short.rows[0];
  assert.equal(selected.status,'waiting');assert.equal(selected.trigger,119);assert.equal(selected.trendPosition,null);
  assert.deepEqual(selected.markers,[]);
});
test('chart window is trading-bar count and markers use their original dates',()=>{
  const svg=renderUSChart(snapshot.short.rows[0],60,snapshot.source);
  assert.match(svg,/近60个交易日/);assert.ok(svg.includes(bars.at(-60).date));assert.ok(!svg.includes(bars[0].date));
  assert.ok(svg.includes(`data-signal="B"><title>B 突破观察记录 ${bars.at(-1).date}</title>`));
  assert.match(svg,/viewBox="0 0 960 480" data-normalization="first-close-percent"/);
  assert.match(svg,/前复权 · 窗口首日收盘为 0% · TickFlow/);assert.match(svg,/成交量 · 股/);
  assert.equal(renderUSChart({bars:[]}),null);
});
test('observation labels stay separate without moving their true lines in both chart windows',()=>{
  const row={...snapshot.short.rows[0],trigger:110,invalidation:109.99};
  for(const window of [60,120]){
    const svg=renderUSChart(row,window);
    const labels=[...svg.matchAll(/data-reference="(entry|defense)" data-price-y="([\d.]+)" data-label-y="([\d.]+)"/g)].map(([,kind,priceY,labelY])=>({kind,priceY:Number(priceY),labelY:Number(labelY)}));
    assert.equal(labels.length,2);assert(Math.abs(labels[0].labelY-labels[1].labelY)>=28);
    assert(Math.abs(labels[0].priceY-labels[1].priceY)<1,'close reference prices must retain their true chart positions');
    assert.equal([...svg.matchAll(/data-axis-label="percent" x="74"/g)].length,5);
    assert.match(svg,/B 突破观察价 110 USD/);assert.match(svg,/S 失效参考位 109\.99 USD/);
    assert.doesNotMatch(svg,/data-reference="[BS]"|data-signal="S"|买入门槛|防守位/);
    assert.doesNotMatch(svg,/<g data-reference="entry"[^>]*>[^]*?<rect[^]*?<\/g>/);
  }
  assert.equal(row.trigger,110);assert.equal(row.invalidation,109.99);assert.equal(row.markers[0].date,bars.at(-1).date);
});
test('a recorded exit has its own candle and price while a legacy S remains a historical risk',()=>{
  const oldDate=bars.at(-5).date,exitDate=bars.at(-3).date;
  const row={...snapshot.short.rows[0],trendPosition:{state:'sold',reference:{trigger:112,defense:108}},markers:[
    {type:'S',date:oldDate,price:110.1,label:'日线触及失效位'},
    {type:'S',date:exitDate,price:112.15,exitVersion:trendExitVersion,exitRule:'ma20_two_closes',reason:'连续两个交易日收盘低于MA20'}
  ]};
  const before=structuredClone(row),result=publicSnapshot({...snapshot,short:{rows:[row]}}).short.rows[0];
  assert.equal(result.markers[0].type,'X');
  assert.equal(result.markers[0].date,oldDate);
  assert.equal(result.markers[1].type,'S');
  const svg=renderUSChart(row,120);
  assert.ok(svg.includes(`data-signal="X"><title>X 风险记录 ${oldDate} · 110.1 USD · 历史触及失效参考位</title>`));
  assert.ok(svg.includes(`data-signal="S"><title>S 失效观察记录 ${exitDate} · 112.15 USD · 连续两个交易日收盘低于MA20</title>`));
  assert.equal([...svg.matchAll(/data-signal="S"/g)].length,1);
  assert.match(svg,/B 突破观察价 112 USD/);assert.match(svg,/S 失效参考位 108 USD/);
  assert.deepEqual(row,before);
});
test('a failed current task retains the completed snapshot and never starts collection',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'books-us-api-'));
  try{
    const generation='test-v1';await mkdir(join(directory,'batches',generation),{recursive:true});
    await writeFile(join(directory,'batches',generation,'snapshot.json.gz'),gzipSync(JSON.stringify(snapshot)));
    await writeFile(join(directory,'published.json'),JSON.stringify({generation,asOf:snapshot.asOf,snapshot:`batches/${generation}/snapshot.json.gz`}));
    await writeFile(join(directory,'state.json'),JSON.stringify({status:'failed',message:'Provider HTTP 501',processed:50,total:100}));
    await mkdir(join(directory,'fundamentals','private'),{recursive:true});
    await writeFile(join(directory,'fundamentals','private','sec-exchange-directory.json.gz'),gzipSync(JSON.stringify({
      body:JSON.stringify({fields:['cik','name','ticker','exchange'],data:[[123,'Outside Inc.','OUT','NYSE']]}),
      readAt:'2026-11-26T12:00:00Z'
    })));
    const cache=createUSSelectionCache({directory});
    async function get(path,encoding=''){
      let status,value,headers;
      const res={writeHead(s,h){status=s;headers=h;},end(body){value=body;}};
      const url=new URL(path,'http://localhost');
      const handled=await cache.handle({method:'GET',headers:{'accept-encoding':encoding}},res,{path:url.pathname,url,json(_res,s,v){status=s;value=v;}});
      return {handled,status,value,headers};
    }
    const result=await get('/api/us-selection/snapshot');assert.equal(result.status,200);assert.equal(result.value.asOf,snapshot.asOf);assert.equal(result.value.task.status,'failed');assert.equal(result.value.short.rows[0].bars,undefined);
    const zipped=await get('/api/us-selection/snapshot','gzip');assert.deepEqual(JSON.parse(gunzipSync(zipped.value)),result.value);
    const single=await get('/api/us-selection/snapshot?view=short','gzip');
    const shortView=JSON.parse(gunzipSync(single.value));
    assert.equal(shortView.view,'short');assert.deepEqual(shortView.fundamentals.rows,[]);assert.equal(shortView.tracking.rows,undefined);
    const lookup=await get('/api/us-selection/symbol-search?q='+encodeURIComponent('NYSE:ＯＵＴ'));
    assert.equal(lookup.value.rows[0].symbol,'OUT');assert.equal(lookup.value.rows[0].short,'本批短线覆盖待核');
    assert.match(result.value.short.rows[0].chartUrl,/batch=test-v1/);
    assert.equal((await get('/api/us-selection/chart?symbol=TEST&batch=older-v1')).status,409);
    assert.equal((await get('/api/us-selection/chart?symbol=TEST&rule=MOMENTUM_BURST')).status,404);
    const chart=await get('/api/us-selection/chart?symbol=TEST&window=120','gzip');assert.equal(chart.status,200);assert.match(gunzipSync(chart.value).toString(),/近120个交易日/);
    const plain=await get('/api/us-selection/chart?symbol=TEST&window=60','gzip;q=0');assert.equal(plain.headers['content-encoding'],undefined);
    assert.equal((await get('/api/us-selection/chart?symbol=UNKNOWN')).status,404);
    assert.equal((await get('/api/us-selection/chart?symbol=TEST&window=1000')).status,400);
  }finally{await rm(directory,{recursive:true,force:true});}
});
