import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,renameSync,rmSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {gzipSync,gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import {createApp} from '../server/server.mjs';
import {version as viprasolStudyVersion,familyId as viprasolFamilyId,sourceCommit as viprasolSourceCommit,definitions as viprasolRules} from '../server/a-share-viprasol-study.mjs';

const generation='2026-11-20T173000Z-1795195800000';
const lastSuccess={generation,day:'2026-11-20',asOf:'2026-11-20T08:15:00Z',finishedAt:'2026-11-20T09:35:00Z',total:120,ready:119};
const status={configured:true,schedule:'工作日16:30 北京时间',attempt:{status:'complete',stage:'published',day:'2026-11-20',total:120,checked:120,ready:119,missing:1,requests:121,startedAt:'2026-11-20T08:30:00Z',finishedAt:'2026-11-20T09:35:00Z',error:null,currentCode:null}};
function writeJson(file,value){mkdirSync(dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(value));}
async function fixture(t){
  const directory=mkdtempSync(join(tmpdir(),'books-daily-cache-'));
  const app=createApp({siteDir:join(directory,'site'),aShareDir:join(directory,'cache')});
  const cache=join(directory,'cache');
  t.after(()=>{app.close();rmSync(directory,{recursive:true,force:true});});
  async function request(path,headers={},method='GET'){
    const response={headers:{},body:Buffer.alloc(0),setHeader(key,value){this.headers[key.toLowerCase()]=value;},
      writeHead(status,values){this.status=status;Object.assign(this.headers,values);return this;},
      end(body){this.body=Buffer.from(body||'');},json(){return JSON.parse(this.body);}};
    await app.handle({url:path,headers:{host:'localhost',...headers},method,socket:{}},response);
    return response;
  }
  function publish(name=generation,value={day:'2026-11-20',counts:{total:120,ready:119}}){
    const location=join(cache,'generations',name);mkdirSync(location,{recursive:true});
    for(const filename of ['result-consensus-20-120-000300.SH.json','result-market-60-all-399001.SZ.json','dataset-120-000300.SH.json','market.json']){
      writeJson(join(location,filename),value);writeFileSync(join(location,filename+'.gz'),gzipSync(JSON.stringify(value)));
    }
    writeJson(join(location,'complete.json'),{...lastSuccess,generation:name,completed:true});
    writeJson(join(cache,'current.json'),{...lastSuccess,generation:name});writeJson(join(cache,'status.json'),status);
  }
  function publishHistorical(){
    const value={...lastSuccess,generation:generation+'-120',scope:'historical-sample',sampleCount:120,marketUniverseCount:3052,fullMarket:false,archiveId:'completed-archive',publishedAt:'2026-11-21T00:00:00Z'};
    const location=join(cache,'generations',value.generation);
    for(const filename of ['result-consensus-20-120-000300.SH.json','result-market-20-all-000300.SH.json','dataset-120-000300.SH.json','dataset-all-000300.SH.json','market.json']){
      writeJson(join(location,filename),value);writeFileSync(join(location,filename+'.gz'),gzipSync(JSON.stringify(value)));
    }
    writeJson(join(location,'complete.json'),{...value,completed:true});writeJson(join(cache,'historical-current.json'),value);
    return value;
  }
  return {app,cache,request,publish,publishHistorical};
}
test('public cache state observes first collection while missing results return503 without any source request',async t=>{
  const f=await fixture(t),originalFetch=globalThis.fetch;let sourceCalls=0;
  globalThis.fetch=()=>{sourceCalls++;throw Error('external requests prohibited');};t.after(()=>{globalThis.fetch=originalFetch;});
  writeJson(join(f.cache,'status.json'),{...status,attempt:{...status.attempt,status:'running',checked:13}});
  const state=await f.request('/api/a-share-daily/state');assert.equal(state.status,200);assert.equal(state.headers['cache-control'],'no-cache');
  assert.equal(state.json().configured,true);assert.equal(state.json().available,false);assert.equal(state.json().attempt.checked,13);assert.equal(state.json().lastSuccess,null);
  assert.equal(state.json().stockDesk,null);assert.equal(state.json().intraday,null);
  for(const route of ['result','dataset','market'])assert.equal((await f.request('/api/a-share-daily/'+route)).status,503);
  assert.equal(sourceCalls,0);assert.equal((await f.request('/api/research-control/state')).status,401);
  assert.equal(f.app.db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE name='research_control_runs'").get().count,0);
});
test('shape overview is bound to the active same-source desk batch and keeps private features off the wire',async t=>{
  const f=await fixture(t),sourceId='tickflow-free-forward-v1';
  const batch={...lastSuccess,sourceId,completed:true,dataPolicy:{derivedPublic:true}};
  const path='/api/a-share-daily/pattern-overview?generation='+generation;
  writeJson(join(f.cache,'stock-desk-v1/current.json'),{schema:'books.a-share.desk.v1',generation,day:batch.day,asOf:batch.asOf,sourceId});
  writeJson(join(f.cache,'generations',generation,'complete.json'),batch);
  writeJson(join(f.cache,'private','generations',generation,'pattern-overview-v1.json'),{
    schema:'books.a-share.pattern-overview.v1',generation,day:batch.day,asOf:batch.asOf,sourceId,computedAt:batch.finishedAt,
    coverage:{total:batch.total,patternReady:1,similarityReady:1},patterns:[{id:'trend-up',label:'均线多头',status:'watch',matchCount:1}],
    rows:[{code:'600519.SH',name:'示例',matches:{'trend-up':batch.day},similarity:{path:[1,2,3],preview:Array(12).fill([0,1,-1,0])}}]
  });
  const res=await f.request(path+'&pattern=trend-up');
  assert.equal(res.status,200);
  assert.equal(res.json().matches[0].code,'600519.SH');
  assert.equal(res.json().matches[0].preview.length,12);
  assert.equal(Object.hasOwn(res.json().matches[0],'similarity'),false);
  assert.equal((await f.request(path+'&pattern=unknown')).status,400);
  assert.equal((await f.request(path+'-changed')).status,400);
  assert.equal((await f.request(path+'-1')).status,409);
  writeJson(join(f.cache,'generations',generation,'complete.json'),{...batch,dataPolicy:{derivedPublic:false}});
  assert.equal((await f.request(path)).status,404);
});
test('published cache preserves source dates and independent failed attempt without claiming fresh data',async t=>{
  const f=await fixture(t);f.publish();
  writeJson(join(f.cache,'status.json'),{...status,attempt:{...status.attempt,status:'failed',day:'2026-11-23',checked:8,error:'http_429'}});
  const state=(await f.request('/api/a-share-daily/state')).json();assert.equal(state.available,true);assert.equal(state.attempt.status,'failed');assert.deepEqual(state.lastSuccess,lastSuccess);
  const result=await f.request('/api/a-share-daily/result?mode=consensus&lookback=20&sampleSize=120&benchmark=000300.SH');
  assert.equal(result.status,200);assert.equal(result.headers['cache-control'],'no-cache');assert.equal(result.json().day,'2026-11-20');assert.equal(result.json().counts.ready,119);
  assert.equal((await f.request('/api/a-share-daily/dataset?sampleSize=120&benchmark=000300.SH')).status,200);
  assert.equal((await f.request('/api/a-share-daily/market')).status,200);
});
test('desk and intraday progress or failure remain distinct from the last successful close, without reading full reports or collecting',async t=>{
  const f=await fixture(t);f.publish();const pointer=readFileSync(join(f.cache,'current.json')),originalFetch=globalThis.fetch;let requests=0;
  globalThis.fetch=()=>{requests++;throw Error('state must not collect');};t.after(()=>{globalThis.fetch=originalFetch;});
  writeJson(join(f.cache,'stock-desk-v1/current.json'),{invalid:'must not be read by state'});mkdirSync(join(f.cache,'intraday-preselection-v1'));writeFileSync(join(f.cache,'intraday-preselection-v1/current.json'),'broken full snapshot');
  const desk={status:'running',stage:'market-preference',checked:125,total:3460,generation,day:'2026-11-20',sourceId:'tickflow-free-forward-v1',error:null};
  const intraday={status:'held',day:'2026-11-23',requests:1,error:'HTTP 403; held without retry'};
  writeJson(join(f.cache,'stock-desk-v1/status.json'),desk);writeJson(join(f.cache,'intraday-preselection-v1/status.json'),intraday);
  let response=await f.request('/api/a-share-daily/state'),state=response.json();assert.equal(response.status,200);assert.deepEqual(state.stockDesk,desk);assert.deepEqual(state.intraday,intraday);assert.deepEqual(state.attempt,status.attempt);assert.deepEqual(state.lastSuccess,lastSuccess);assert.equal(state.available,true);
  desk.status='failed';desk.error='archive read failed';intraday.status='running';intraday.error=null;intraday.requests=2;
  writeJson(join(f.cache,'stock-desk-v1/status.json'),desk);writeJson(join(f.cache,'intraday-preselection-v1/status.json'),intraday);
  state=(await f.request('/api/a-share-daily/state')).json();assert.deepEqual(state.stockDesk,desk);assert.deepEqual(state.intraday,intraday);assert.deepEqual(state.attempt,status.attempt);assert.deepEqual(state.lastSuccess,lastSuccess);assert.equal(requests,0);assert.deepEqual(readFileSync(join(f.cache,'current.json')),pointer);
});
test('gzip negotiation serves stored bytes and honors explicit q=0',async t=>{
  const f=await fixture(t);f.publish();
  const compressed=await f.request('/api/a-share-daily/market',{'accept-encoding':'br, gzip'});
  assert.equal(compressed.status,200);assert.equal(compressed.headers['content-encoding'],'gzip');assert.equal(compressed.headers.vary,'Accept-Encoding');
  assert.equal(JSON.parse(gunzipSync(compressed.body)).day,'2026-11-20');
  for(const encoding of ['identity','gzip;q=0','gzip;q=0, *;q=1']){
    const plain=await f.request('/api/a-share-daily/market',{'accept-encoding':encoding});assert.equal(plain.status,200);assert.equal(plain.headers['content-encoding'],undefined);assert.equal(plain.json().day,'2026-11-20');
  }
});
test('gzip clients get the same data when only the plain artifact is present',async t=>{
  const f=await fixture(t);f.publish();
  const path='/api/a-share-daily/market';
  const plain=await f.request(path,{'accept-encoding':'identity'});
  unlinkSync(join(f.cache,'generations',generation,'market.json.gz'));
  const encoded=await f.request(path,{'accept-encoding':'gzip'});
  assert.equal(encoded.status,200);
  assert.equal(encoded.headers['content-encoding'],'gzip');
  assert.deepEqual(gunzipSync(encoded.body),plain.body);
});
test('cold generations serve gzip-only results without changing source export policy',async t=>{
  const f=await fixture(t);f.publish();
  const location=join(f.cache,'generations',generation),file=join(location,'result-consensus-20-120-000300.SH.json');
  const original=readFileSync(file);unlinkSync(file);
  for(const headers of [{},{'accept-encoding':'gzip'}]){
    const response=await f.request('/api/a-share-daily/result?generation='+generation,headers);
    assert.equal(response.status,200);assert.deepEqual(headers['accept-encoding']?gunzipSync(response.body):response.body,original);
  }
  const publication={...lastSuccess,sourceId:'tickflow-free-forward-v1',dataPolicy:{rawPublic:false,derivedPublic:true}};
  writeJson(join(location,'complete.json'),{...publication,completed:true});
  const patterns={schema:'books.a-share.pattern-regimes.v1',...publication,patterns:[],candidates:[]};
  writeFileSync(join(location,'pattern-regimes.json.gz'),gzipSync(JSON.stringify(patterns)));
  assert.deepEqual((await f.request('/api/a-share-daily/patterns?generation='+generation)).json(),patterns);
  for(const route of ['dataset','market'])assert.equal((await f.request('/api/a-share-daily/'+route+'?generation='+generation)).status,403);
});
test('parameters are allowlisted and nonconsensus requests always use the full pool file',async t=>{
  const f=await fixture(t);f.publish();
  for(const query of ['mode=other','lookback=365','sampleSize=20','benchmark=600519.SH','command=run','mode=market&mode=strength','generation=..%2fsecret','generation=abc']){
    assert.equal((await f.request('/api/a-share-daily/result?'+query)).status,400,query);
  }
  assert.equal((await f.request('/api/a-share-daily/market?sampleSize=all')).status,400);
  assert.equal((await f.request('/api/a-share-daily/state?refresh=true')).status,400);
  assert.equal((await f.request('/api/a-share-daily/result?mode=market&lookback=60&sampleSize=120&benchmark=399001.SZ')).status,200);
  assert.equal((await f.request('/api/a-share-daily/state',{},'POST')).status,405);
  assert.equal((await f.request('/api/a-share-daily/unknown')).status,404);
});
test('only a pointer swap publishes a new generation and pinned old results remain consistent',async t=>{
  const f=await fixture(t);f.publish();const newer='2026-11-23T173000Z-1795455000000',location=join(f.cache,'generations',newer);
  mkdirSync(location,{recursive:true});writeJson(join(location,'market.json'),{day:'2026-11-23'});
  assert.equal((await f.request('/api/a-share-daily/market')).json().day,'2026-11-20');
  writeJson(join(location,'complete.json'),{...lastSuccess,generation:newer,day:'2026-11-23',completed:true});
  writeJson(join(f.cache,'current.tmp'),{...lastSuccess,generation:newer,day:'2026-11-23'});renameSync(join(f.cache,'current.tmp'),join(f.cache,'current.json'));
  assert.equal((await f.request('/api/a-share-daily/market')).json().day,'2026-11-23');
  assert.equal((await f.request('/api/a-share-daily/market?generation='+generation)).json().day,'2026-11-20');
  assert.equal((await f.request('/api/a-share-daily/market?generation=2026-11-24')).status,404);
});
test('partial generation files stay unreadable until a matching completed marker exists',async t=>{
  const f=await fixture(t);f.publish();const partial='2026-11-23T173000Z-1795455000000',location=join(f.cache,'generations',partial);
  mkdirSync(location,{recursive:true});
  for(const file of ['result-consensus-20-120-000300.SH.json','dataset-120-000300.SH.json','market.json'])writeJson(join(location,file),{day:'2026-11-23'});
  for(const route of ['result','dataset','market'])assert.equal((await f.request('/api/a-share-daily/'+route+'?generation='+partial)).status,404);
  assert.equal((await f.request('/api/a-share-daily/result?generation='+generation)).status,200);
  writeJson(join(f.cache,'current.json'),{...lastSuccess,generation:partial,day:'2026-11-23'});
  assert.equal((await f.request('/api/a-share-daily/state')).json().available,false);
  assert.equal((await f.request('/api/a-share-daily/result')).status,503);
  for(const completion of [{generation:partial,completed:false},{generation,completed:true}]){
    writeJson(join(location,'complete.json'),completion);assert.equal((await f.request('/api/a-share-daily/result?generation='+partial)).status,404);
  }
  writeJson(join(location,'complete.json'),{generation:partial,completed:true});
  assert.equal((await f.request('/api/a-share-daily/result?generation='+partial)).status,200);
  assert.equal((await f.request('/api/a-share-daily/result?generation='+generation)).status,200);
});
test('malformed worker files produce bounded cache errors without changing the lastGood pointer',async t=>{
  const f=await fixture(t);f.publish();const before=readFileSync(join(f.cache,'current.json'),'utf8');
  writeFileSync(join(f.cache,'status.json'),'not-json secret diagnostics');
  const response=await f.request('/api/a-share-daily/state');assert.equal(response.status,503);assert.deepEqual(response.json(),{error:'cache_read_failed'});
  assert.equal(readFileSync(join(f.cache,'current.json'),'utf8'),before);assert.equal((await f.request('/api/a-share-daily/market')).status,200);
});
test('completed historical sample remains separate from failed full collection and exposes only archived coverage',async t=>{
  const f=await fixture(t),historical=f.publishHistorical();
  const attempt={...status.attempt,status:'failed',total:3052,checked:430,ready:430,error:'HTTP 501'};
  writeJson(join(f.cache,'status.json'),{...status,attempt});
  const state=(await f.request('/api/a-share-daily/state')).json();
  assert.equal(state.available,true);assert.equal(state.lastFullSuccess,null);assert.deepEqual(state.lastSuccess,historical);assert.deepEqual(state.historical,historical);assert.deepEqual(state.attempt,attempt);
  assert.equal(state.scope,'historical-sample');assert.equal(state.sampleCount,120);assert.equal(state.marketUniverseCount,3052);assert.equal(state.fullMarket,false);
  assert.equal((await f.request('/api/a-share-daily/result')).json().scope,'historical-sample');
  assert.equal((await f.request('/api/a-share-daily/result?mode=market')).json().total,120);
  for(const sample of ['120','all'])assert.equal((await f.request('/api/a-share-daily/dataset?sampleSize='+sample)).status,200);
  for(const query of ['sampleSize=240','sampleSize=all','benchmark=000001.SH'])assert.equal((await f.request('/api/a-share-daily/result?'+query)).status,503);
});
test('only valid complete full generations supersede the historical sample, independently of publication time',async t=>{
  const f=await fixture(t),historical=f.publishHistorical();f.publish();
  let state=(await f.request('/api/a-share-daily/state')).json();
  assert.equal(state.lastSuccess.generation,generation);assert.equal(state.lastFullSuccess.generation,generation);assert.equal(state.historical.generation,historical.generation);assert.equal(state.fullMarket,true);
  const partial='2026-11-23-1';writeJson(join(f.cache,'current.json'),{...lastSuccess,generation:partial});
  for(const completion of [null,{generation:partial,completed:false},{generation,completed:true}]){
    if(completion)writeJson(join(f.cache,'generations',partial,'complete.json'),completion);
    state=(await f.request('/api/a-share-daily/state')).json();
    assert.equal(state.lastFullSuccess,null);assert.equal(state.lastSuccess.generation,historical.generation);assert.equal(state.fullMarket,false);
    assert.equal((await f.request('/api/a-share-daily/result')).json().scope,'historical-sample');
  }
});
test('historical market requests stay unavailable even when fake quote files exist and full publication supersedes its pointer',async t=>{
  const f=await fixture(t),historical=f.publishHistorical();
  assert.equal((await f.request('/api/a-share-daily/market')).status,503);
  f.publish();unlinkSync(join(f.cache,'historical-current.json'));
  assert.equal((await f.request('/api/a-share-daily/market')).status,200);
  for(const headers of [{},{'accept-encoding':'gzip'}]){
    const response=await f.request('/api/a-share-daily/market?generation='+historical.generation,headers);
    assert.equal(response.status,503);assert.deepEqual(response.json(),{error:'historical_market_unavailable'});
  }
  assert.equal((await f.request('/api/a-share-daily/result?generation='+historical.generation)).json().scope,'historical-sample');
});
test('unfinished historical pointers never become available or masquerade as full generations',async t=>{
  const f=await fixture(t),historical=f.publishHistorical(),marker=join(f.cache,'generations',historical.generation,'complete.json');
  for(const completion of [{...historical,completed:false},{...historical,completed:true,scope:undefined},{...historical,completed:true,generation}]){
    writeJson(marker,completion);assert.equal((await f.request('/api/a-share-daily/state')).json().available,false);
    assert.equal((await f.request('/api/a-share-daily/result')).status,503);
  }
  writeJson(marker,{...historical,completed:true});writeJson(join(f.cache,'current.json'),historical);unlinkSync(join(f.cache,'historical-current.json'));
  const state=(await f.request('/api/a-share-daily/state')).json();assert.equal(state.available,false);assert.equal(state.lastFullSuccess,null);
});
test('invalid pointer JSON or historical markers cannot hide a valid full result and invalid full JSON falls back to history',async t=>{
  const f=await fixture(t);f.publish();const historical=f.publishHistorical(),pointer=join(f.cache,'historical-current.json');
  writeFileSync(pointer,'invalid-json');
  assert.equal((await f.request('/api/a-share-daily/state')).json().lastFullSuccess.generation,generation);assert.equal((await f.request('/api/a-share-daily/market')).status,200);
  writeJson(pointer,historical);const marker=join(f.cache,'generations',historical.generation,'complete.json');writeFileSync(marker,'invalid-json');
  assert.equal((await f.request('/api/a-share-daily/state')).json().lastFullSuccess.generation,generation);
  writeJson(marker,{...historical,completed:true});writeFileSync(join(f.cache,'current.json'),'invalid-json');
  const state=(await f.request('/api/a-share-daily/state')).json();assert.equal(state.lastFullSuccess,null);assert.equal(state.lastSuccess.generation,historical.generation);assert.equal(state.scope,'historical-sample');
});
test('derived-only source state retains provenance and rejects raw routes even if raw files exist, while old historical datasets remain readable',async t=>{
  const f=await fixture(t),historical=f.publishHistorical();f.publish();
  const policy={rawPublic:false,derivedPublic:true,provider:'TickFlow',attribution:'TickFlow'},publication={...lastSuccess,total:3194,ready:3160,missing:34,coverage:3160/3194,sourceId:'tickflow-free-forward-v1',dataPolicy:policy,fullMarket:true};
  writeJson(join(f.cache,'current.json'),publication);writeJson(join(f.cache,'generations',generation,'complete.json'),{...publication,completed:true});
  const state=(await f.request('/api/a-share-daily/state')).json();assert.equal(state.sourceId,publication.sourceId);assert.deepEqual(state.dataPolicy,policy);assert.equal(state.marketUniverseCount,3194);assert.equal(state.lastFullSuccess.coverage,publication.coverage);assert.equal(state.lastSuccess.missing,34);assert.equal(state.lastSuccess.sourceId,publication.sourceId);assert.deepEqual(state.lastSuccess.dataPolicy,policy);
  for(const query of ['','?generation='+generation])for(const [route,error]of [['dataset','source_policy_raw_export_disabled'],['market','source_policy_raw_market_disabled']]){
    const response=await f.request('/api/a-share-daily/'+route+query,{'accept-encoding':'gzip'});assert.equal(response.status,403);assert.deepEqual(response.json(),{error});
  }
  assert.equal((await f.request('/api/a-share-daily/result?generation='+generation)).status,200);
  assert.equal((await f.request('/api/a-share-daily/dataset?generation='+historical.generation)).status,200);
  assert.equal((await f.request('/api/a-share-daily/market?generation='+historical.generation)).status,503);
});

test('pattern statistics read only completed matching derived batches and never start collection',async t=>{
  const f=await fixture(t);f.publish();
  const publication={...lastSuccess,sourceId:'tickflow-free-forward-v1',dataPolicy:{rawPublic:false,derivedPublic:true}};
  writeJson(join(f.cache,'generations',generation,'complete.json'),{...publication,completed:true});
  const file=join(f.cache,'generations',generation,'pattern-regimes.json');
  const value={schema:'books.a-share.pattern-regimes.v1',generation,day:publication.day,asOf:publication.asOf,sourceId:publication.sourceId,patterns:[],candidates:[],summary:{recommendedCount:0}};
  assert.equal((await f.request('/api/a-share-daily/patterns')).status,503);
  writeJson(file,value);
  const originalFetch=globalThis.fetch;let calls=0;
  globalThis.fetch=()=>{calls++;throw Error('not allowed');};t.after(()=>{globalThis.fetch=originalFetch;});
  const response=await f.request('/api/a-share-daily/patterns?generation='+generation,{'accept-encoding':'gzip'});
  assert.equal(response.status,200);assert.equal(response.headers['cache-control'],'no-cache');assert.deepEqual(response.json(),value);assert.equal(calls,0);
  for(const field of ['generation','day','asOf','sourceId']){
    writeJson(file,{...value,[field]:'different'});
    assert.equal((await f.request('/api/a-share-daily/patterns')).json().error,'pattern_statistics_mismatch');
  }
  assert.equal((await f.request('/api/a-share-daily/patterns?benchmark=000300.SH')).status,400);
  assert.equal((await f.request('/api/a-share-daily/patterns',{},'POST')).status,405);
  assert.equal((await f.request('/api/a-share-daily/dataset')).status,403);
});

class Element{
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.listeners={};this.dataset={};this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.checked=false;}
  addEventListener(event,fn){this.listeners[event]=fn;}
  append(child){this.children.push(child);if(this.tagName==='SELECT'&&!this.value)this.value=child.value;}
  replaceChildren(){this.children=[];if(this.tagName==='SELECT')this.value='';}
  querySelectorAll(){return [];}
}
test('console polling updates only automation status and preserves the unsaved draft, active config and archive job UI',async()=>{
  const require=createRequire(import.meta.url),model=require('../control/model.js'),config=model.normalizeConfig({name:'服务器默认'});
  const directory=fileURLToPath(new URL('../control/',import.meta.url)),html=readFileSync(join(directory,'index.html'),'utf8');
  const elements=new Map([...html.matchAll(/<(\w+)[^>]*\bid="([^"]+)"/g)].map(match=>[match[2],new Element(match[1])]));
  const documentEvents={},windowEvents={},timers=new Map(),requests=[];let timerId=0,automation=copy(status),failAutomation=false;
  const archiveState={currentRevision:1,activeRevision:1,activeConfig:config,config,versions:[{revision:1,config,createdAt:'2026-11-21T00:00:00Z'}],datasets:[],runs:[],job:null};
  const context={Intl,Date,JSON,Number,Set,Blob,AbortController,URL,console,
    document:{hidden:false,getElementById:id=>elements.get(id),createElement:tag=>new Element(tag),addEventListener:(event,fn)=>{documentEvents[event]=fn;}},
    window:{BooksControlModel:model,addEventListener:(event,fn)=>{windowEvents[event]=fn;}},
    setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),
    fetch:async path=>{requests.push(path);let body;if(path==='/api/auth/me')body={authenticated:true,user:{role:'admin',displayName:'测试管理员'}};
      else if(path==='/api/research-control/state')body=archiveState;
      else if(path==='/api/a-share-daily/state'){if(failAutomation)throw Error('unavailable');body={...automation,lastSuccess,available:true};}
      else throw Error('unexpected route '+path);return {ok:true,status:200,json:async()=>copy(body)};}
  };
  vm.runInNewContext(readFileSync(join(directory,'control.js'),'utf8'),context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(elements.get('automation-status').textContent,/2026-11-20/);assert.match(elements.get('capability-summary').textContent,/已配置/);
  elements.get('cfg-name').value='尚未保存的草稿';elements.get('config-form').listeners.input();const jobText=elements.get('job-status').textContent,configText=elements.get('config-compare').textContent;
  automation={...status,attempt:{...status.attempt,status:'running',checked:8}};
  const timer=[...timers.values()].find(value=>value.ms===30000);assert.ok(timer);await timer.fn();
  assert.match(elements.get('automation-status').textContent,/8\/120/);assert.equal(elements.get('cfg-name').value,'尚未保存的草稿');assert.equal(elements.get('job-status').textContent,jobText);assert.equal(elements.get('config-compare').textContent,configText);
  assert.equal(requests.filter(path=>path==='/api/research-control/state').length,1);
  failAutomation=true;await [...timers.values()].find(value=>value.ms===30000).fn();
  assert.match(elements.get('automation-status').textContent,/保留上次显示/);assert.match(elements.get('automation-status').textContent,/2026-11-20/);
  windowEvents.pagehide();assert.equal([...timers.values()].some(value=>value.ms===30000),false);
});
function copy(value){return JSON.parse(JSON.stringify(value));}


test('independent entry statistics require their own completed version and remain isolated from raw exports and old generations',async t=>{
  const f=await fixture(t);f.publish();
  const entryPolicyVersion='books.entry-bars.2026-11-24.v1',entryValidationVersion='books.entry-validation.2026-11-24.v1',publication={...lastSuccess,sourceId:'tickflow-free-forward-v1',dataPolicy:{rawPublic:false,derivedPublic:true},entryPolicyVersion,entryValidationVersion};
  const location=join(f.cache,'generations',generation),file=join(location,'entry-validation.json');writeJson(join(location,'complete.json'),{...publication,completed:true});
  const value={schema:'books.a-share.entry-validation.v1',generation,sourceId:publication.sourceId,day:publication.day,asOf:publication.asOf,entryPolicyVersion,version:entryValidationVersion,patterns:Array.from({length:16},(_,i)=>({id:'fixed-'+i,status:'insufficient'})),current:[],summary:{qualifiedCount:0}};
  assert.equal((await f.request('/api/a-share-daily/entry-validation')).status,503);writeJson(file,value);
  const before=readFileSync(join(f.cache,'current.json'),'utf8');t.mock.method(globalThis,'fetch',()=>{throw Error('a read must not collect');});
  assert.deepEqual((await f.request('/api/a-share-daily/entry-validation?generation='+generation)).json(),value);
  writeFileSync(file+'.gz',gzipSync(JSON.stringify(value)));unlinkSync(file);assert.deepEqual((await f.request('/api/a-share-daily/entry-validation?generation='+generation,{'accept-encoding':'gzip'})).json(),value);
  for(const route of ['dataset','market'])assert.equal((await f.request('/api/a-share-daily/'+route+'?generation='+generation)).status,403);
  for(const field of ['schema','generation','sourceId','day','asOf','entryPolicyVersion','version']){
    writeJson(file,{...value,[field]:'different'});const response=await f.request('/api/a-share-daily/entry-validation?generation='+generation);assert.equal(response.status,503,field);assert.equal(response.json().error,'entry_validation_mismatch',field);
  }
  writeFileSync(file,'not-json with private diagnostics');const malformed=await f.request('/api/a-share-daily/entry-validation');assert.equal(malformed.status,503);assert.deepEqual(malformed.json(),{error:'cache_read_failed'});
  unlinkSync(file);writeFileSync(file+'.gz','bad gzip');assert.equal((await f.request('/api/a-share-daily/entry-validation')).status,503);
  assert.equal((await f.request('/api/a-share-daily/entry-validation?generation=2026-11-23')).status,404);
  assert.equal((await f.request('/api/a-share-daily/entry-validation?mode=market')).status,400);assert.equal((await f.request('/api/a-share-daily/entry-validation',{},'POST')).status,405);
  assert.equal(readFileSync(join(f.cache,'current.json'),'utf8'),before);
});

test('Viprasol reports stay bound to the completed source batch, frozen family and implementation',async t=>{
  const f=await fixture(t);f.publish();
  const implementationCommit='a'.repeat(40),marker={...lastSuccess,sourceId:'tickflow-free-forward-v1',dataPolicy:{rawPublic:false,derivedPublic:true},viprasolStudyVersion,viprasolImplementationCommit:implementationCommit,completed:true};
  const location=join(f.cache,'generations',generation),file=join(location,'viprasol-study-v1','report.json');
  writeJson(join(location,'complete.json'),marker);
  const value={schema:'books.a-share.viprasol-study.v1',version:viprasolStudyVersion,familyId:viprasolFamilyId,sourceCommit:viprasolSourceCommit,implementationCommit,generation,sourceId:marker.sourceId,day:marker.day,asOf:marker.asOf,completed:true,datasetBound:true,rules:viprasolRules.map(rule=>({id:rule.id,eligibleForSelection:false})),current:[],charts:[],summary:{effectiveCount:0}};
  assert.equal((await f.request('/api/a-share-daily/viprasol-study')).status,503);
  writeJson(file,value);const before=readFileSync(join(f.cache,'current.json'),'utf8');
  t.mock.method(globalThis,'fetch',()=>{throw Error('cache reads must not collect');});
  const response=await f.request('/api/a-share-daily/viprasol-study');assert.equal(response.status,200);assert.equal(response.json().liveQualifiedCurrentCount,0);assert.deepEqual(response.json().rules,value.rules);assert.ok(Number.isFinite(Date.parse(response.json().servedAt)));
  writeFileSync(file+'.gz',gzipSync(JSON.stringify(value)));unlinkSync(file);
  assert.equal((await f.request('/api/a-share-daily/viprasol-study')).status,200);
  for(const field of ['schema','version','familyId','sourceCommit','implementationCommit','generation','sourceId','day','asOf','completed','datasetBound']){
    writeJson(file,{...value,[field]:'different'});const invalid=await f.request('/api/a-share-daily/viprasol-study');assert.equal(invalid.status,503,field);assert.equal(invalid.json().error,'viprasol_study_mismatch',field);
  }
  writeJson(file,{...value,rules:[...value.rules.slice(1),value.rules[1]]});assert.equal((await f.request('/api/a-share-daily/viprasol-study')).status,503);
  for(const route of ['dataset','market'])assert.equal((await f.request('/api/a-share-daily/'+route)).status,403);
  assert.equal((await f.request('/api/a-share-daily/viprasol-study?mode=market')).status,400);
  assert.equal(readFileSync(join(f.cache,'current.json'),'utf8'),before);
});

test('Viprasol charts expose only current qualified source-day B markers and stop serving expired opportunities',async t=>{
  const f=await fixture(t);f.publish();
  const implementationCommit='b'.repeat(40),marker={...lastSuccess,sourceId:'tickflow-free-forward-v1',viprasolStudyVersion,viprasolImplementationCommit:implementationCommit,completed:true};
  const location=join(f.cache,'generations',generation,'viprasol-study-v1'),file=join(location,'report.json'),ruleId=viprasolRules[0].id,code='600000.SH',leaf=ruleId+'-'+code+'-'+marker.day+'-60.svg';
  writeJson(join(f.cache,'generations',generation,'complete.json'),marker);
  const item={familyId:viprasolFamilyId,ruleId,code,generation,sourceId:marker.sourceId,day:marker.day,signalDay:marker.day,asOf:marker.asOf,stage:'source_today_long_close',actualFillVerified:false,eligibleForSelection:true,activeUntil:'2099-01-01T01:30:00Z',charts:{60:leaf}};
  const value={schema:'books.a-share.viprasol-study.v1',version:viprasolStudyVersion,familyId:viprasolFamilyId,sourceCommit:viprasolSourceCommit,implementationCommit,generation,sourceId:marker.sourceId,day:marker.day,asOf:marker.asOf,completed:true,datasetBound:true,rules:viprasolRules.map(rule=>({id:rule.id,eligibleForSelection:rule.id===ruleId,statisticalGatePassed:rule.id===ruleId,nativeGate:{passed:rule.id===ruleId}})),current:[item],charts:[{ruleId,code,day:marker.day,generation,sourceId:marker.sourceId,asOf:marker.asOf,window:60,path:leaf}]};
  writeJson(file,value);writeFileSync(join(location,leaf),'<svg data-normalization="first-close-percent">B</svg>');writeFileSync(join(location,leaf+'.gz'),gzipSync(readFileSync(join(location,leaf))));
  const route='/api/a-share-daily/viprasol-current-chart?generation='+generation+'&rule='+ruleId+'&code='+code+'&window=60';
  const report=(await f.request('/api/a-share-daily/viprasol-study')).json();assert.equal(report.liveQualifiedCurrentCount,1);assert.equal(report.current[0].liveEligibleForSelection,true);
  const chart=await f.request(route,{'accept-encoding':'gzip'});assert.equal(chart.status,200);assert.match(chart.headers['content-type'],/image\/svg/);assert.match(gunzipSync(chart.body).toString(),/>B</);
  for(const patch of [{activeUntil:'2026-01-01T00:00:00Z'},{activeUntil:null},{eligibleForSelection:false}]){
    writeJson(file,{...value,current:[{...item,...patch}]});assert.equal((await f.request(route)).status,404);assert.equal((await f.request('/api/a-share-daily/viprasol-study')).json().liveQualifiedCurrentCount,0);
  }
  for(const patch of [{signalDay:'2026-11-19'},{actualFillVerified:true},{generation:'2026-11-19'},{familyId:'original-sixteen'}]){
    writeJson(file,{...value,current:[{...item,...patch}]});assert.equal((await f.request(route)).status,503);
  }
  writeJson(file,{...value,charts:[{...value.charts[0],path:'unrelated.svg'}]});assert.equal((await f.request(route)).status,404);
  writeJson(file,{...value,rules:value.rules.map(rule=>({...rule,nativeGate:{passed:false}}))});assert.equal((await f.request(route)).status,503);
  for(const tail of ['&code='+code,'&window=30','&setup=0'])assert.equal((await f.request(route+tail)).status,400);
  assert.equal((await f.request(route.replace(ruleId,'unknown-rule'))).status,400);
});
