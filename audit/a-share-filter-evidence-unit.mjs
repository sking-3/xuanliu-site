import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {collectFilterEvidence,filterEvidenceSchema,readFilterEvidence} from '../server/a-share-filter-evidence.mjs';

const start=Date.parse('2026-12-01T01:15:00.000Z');
const sectorAt='2026-11-30T08:15:00.000Z';
const period='2026-09-30';
const stockCodes=['600519.SH','000792.SZ'];
const binding={schema:'books.a-share.desk.v1',day:'2026-11-30',generation:'2026-11-30-1234',sourceId:'tickflow-free-forward-v1',asOf:'2026-11-30T07:02:00.000Z'};
const out=(status,snapshot=null)=>({schema:filterEvidenceSchema,status,snapshot});
const cash=(code,exchange,fields={})=>({SECURITY_CODE:code,TRADE_MARKET_CODE:exchange==='SH'?'069001001001':'069001002001',REPORTDATE:period+' 00:00:00',
  NOTICE_DATE:'2026-10-30 00:00:00',UPDATE_DATE:'2026-10-31 00:00:00',WEIGHTAVG_ROE:18.96,PARENT_NETPROFIT:8940273911.78,...fields});
const company=(code,exchange,boardName)=>({code,exchange,boardName});
const board=[company(stockCodes[0],'SH','食品饮料'),company(stockCodes[1],'SZ','基础化工')];
const statements=[cash('600519','SH',{WEIGHTAVG_ROE:24.47,PARENT_NETPROFIT:64467425981.95}),cash('000792','SZ')];
const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});

async function workspace(t){
  const dir=await mkdtemp(join(tmpdir(),'books-filter-evidence-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'stock-desk-v1');
  await mkdir(path,{recursive:true});
  const publish=batch=>writeFile(join(path,'current.json'),JSON.stringify(batch));
  await publish(binding);
  const readDesk=async()=>({close:{data:{...binding,completed:true,datasetBound:true,
    current:[...stockCodes.map(code=>({...binding,code,phase:'close'})),{...binding,code:stockCodes[0],phase:'close'},
      {...binding,code:'600000.SH',phase:'a14'},{...binding,code:'600001.SH',generation:'2026-11-30-42',phase:'close'},
      {...binding,code:'688000.SH',phase:'close'}]}}});
  return {dir,publish,readDesk};
}

function source({stocks=board,rows=statements,updatedAt=sectorAt,requests=[],sectorStatus=200,financeStatus=200}={}){
  return async url=>{
    const target=new URL(url);
    requests.push(target);
    if(target.hostname==='raw.githubusercontent.com')return sectorStatus===200?json({stockCount:stocks.length,stocks,updatedAt}):new Response(null,{status:sectorStatus});
    assert.equal(target.hostname,'datacenter-web.eastmoney.com');
    return financeStatus===200?json({success:true,result:{data:rows}}):new Response(null,{status:financeStatus});
  };
}

test('published close candidate codes receive scoped source values with explicit date and coverage',async t=>{
  const {dir,readDesk}=await workspace(t),requests=[];
  const now=()=>start;
  assert.deepEqual(await readFilterEvidence({dir,now:start}),out('waiting'));
  const result=await collectFilterEvidence({dir,readDesk,now,fetch:source({requests})});
  assert.equal(result.status,'ready');
  assert.equal(requests.length,2);
  const query=requests.find(url=>url.hostname==='datacenter-web.eastmoney.com').searchParams;
  assert.equal(query.get('reportName'),'RPT_LICO_FN_CPD');
  assert.equal(query.get('filter'),`(REPORTDATE='${period}')(SECURITY_CODE in ("600519","000792"))`);
  assert.deepEqual(result.snapshot,{basisDay:binding.day,generation:binding.generation,readAt:new Date(start).toISOString(),attemptAt:new Date(start).toISOString(),
    sectorAt,sectorReadAt:new Date(start).toISOString(),financePeriod:period,financeReadAt:new Date(start).toISOString(),
    total:2,sectorCount:2,financeCount:2,sectorStatus:'ready',financeStatus:'ready',byCode:{
      '600519.SH':{sector:'食品饮料',roe:24.47,profitWan:64467425981.95/10000,announcedDay:'2026-10-30'},
      '000792.SZ':{sector:'基础化工',roe:18.96,profitWan:8940273911.78/10000,announcedDay:'2026-10-30'}
    }});
  assert.deepEqual(await readFilterEvidence({dir,now:start}),result);
  assert.equal(requests.length,2);
  assert.deepEqual(await readFilterEvidence({dir,now:start-1}),out('unavailable'));
});

test('quarantines later filings, mismatched exchanges, future sector snapshots and extra securities',async t=>{
  const {dir,readDesk}=await workspace(t);
  const result=await collectFilterEvidence({dir,readDesk,now:()=>start,fetch:source({updatedAt:'2026-12-01T01:16:00.000Z',rows:[
    cash('600519','SH',{UPDATE_DATE:'2026-11-30 00:00:00'}),cash('600519','SZ'),cash('600001','SH'),
    cash('000792','SZ',{WEIGHTAVG_ROE:0,PARENT_NETPROFIT:-12345})
  ]})});
  assert.equal(result.status,'partial');
  assert.equal(result.snapshot.sectorAt,null);
  assert.equal(result.snapshot.sectorReadAt,null);
  assert.equal(result.snapshot.sectorStatus,'unavailable');
  assert.equal(result.snapshot.financeStatus,'partial');
  assert.deepEqual(result.snapshot.byCode,{'000792.SZ':{sector:null,roe:0,profitWan:-1.2345,announcedDay:'2026-10-30'}});
});

test('retains complete evidence from the same generation while reporting source refresh failures',async t=>{
  const {dir,readDesk,publish}=await workspace(t);
  const initial=await collectFilterEvidence({dir,readDesk,now:()=>start,fetch:source()});
  const result=await collectFilterEvidence({dir,readDesk,now:()=>start+60_000,fetch:source({sectorStatus:429,financeStatus:403})});
  assert.equal(result.status,'partial');
  assert.equal(result.snapshot.readAt,initial.snapshot.readAt);
  assert.notEqual(result.snapshot.attemptAt,result.snapshot.readAt);
  assert.equal(result.snapshot.sectorStatus,'unavailable');
  assert.equal(result.snapshot.financeStatus,'unavailable');
  assert.deepEqual(result.snapshot.byCode,initial.snapshot.byCode);
  await publish({...binding,generation:'2026-11-30-4321'});
  assert.deepEqual(await readFilterEvidence({dir,now:start+60_000}),out('waiting'));
});

test('publish change during source work does not attach stale evidence to either generation',async t=>{
  const {dir,readDesk,publish}=await workspace(t),fetch=source();
  const result=await collectFilterEvidence({dir,readDesk,now:()=>start,fetch:async (...args)=>{
    if(new URL(args[0]).hostname==='raw.githubusercontent.com')await publish({...binding,generation:'2026-11-30-4321'});
    return fetch(...args);
  }});
  assert.deepEqual(result,out('waiting'));
  await assert.rejects(readFile(join(dir,'filter-evidence-v1',binding.generation+'.json')),{code:'ENOENT'});
  assert.deepEqual(await readFilterEvidence({dir,now:start}),out('waiting'));
});

test('an unbound workbench never requests either source',async t=>{
  const {dir}=await workspace(t),requests=[];
  const result=await collectFilterEvidence({dir,readDesk:async()=>({close:{data:{...binding,completed:true,datasetBound:false,current:[]}}}),
    now:()=>start,fetch:source({requests})});
  assert.deepEqual(result,out('waiting'));
  assert.deepEqual(requests,[]);
});
