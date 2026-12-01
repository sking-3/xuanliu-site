import {open} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {directoryName, schema as deskSchema} from './a-share-desk.mjs';
import {closeCandidateVersion} from './a-share-entry-current.mjs';
import {sourceId as tickflow} from './a-share-tickflow.mjs';
import {universeSchema} from './a-share-universe.mjs';

const require=createRequire(import.meta.url);
const schema='books.a-share.selection-evidence.v1';
const binding=['generation','day','asOf','sourceId'];
const unavailable='本批逐股证据暂不可核验。';
const missingReasons={
  series_absent:'日线来源未返回该证券序列。',
  empty_history:'日线来源未提供有效历史。',
  insufficient_history:'有效历史日线不足，未通过采集覆盖要求。',
  target_day_missing:'未取得该批交易日的日线。',
  recent_invalid_bars:'近期日线包含无效或零成交记录。'
};

async function smallJson(path){
  const file=await open(path,'r');
  try{
    const stat=await file.stat();
    if(!stat.isFile()||stat.size>128*1024)throw Error('invalid evidence metadata');
    return JSON.parse(await file.readFile('utf8'));
  }finally{await file.close();}
}

function matchesSource(source,batch,adjustment){
  const fetchedAt=Date.parse(source?.fetchedAt);
  return source?.sourceId===batch.sourceId&&source.day===batch.day&&source.adjustment===adjustment&&
    Number.isFinite(fetchedAt)&&fetchedAt>=Date.parse(batch.asOf)&&fetchedAt<=Date.now();
}

function reviewStrength(stock,benchmark,batch,siteDir){
  if(!matchesSource(benchmark,batch,'index')||benchmark.status!=='ready'||benchmark.diagnostic!=='ready')return null;
  const bars=JSON.parse(stock.bars),referenceBars=JSON.parse(benchmark.bars);
  if(!Array.isArray(bars)||!Array.isArray(referenceBars)||bars.length>500||referenceBars.length>500)return null;
  const {evaluate}=require(join(siteDir,'screening/trend-screen.js'));
  const checked=evaluate({mode:'strength',bars:bars.slice(-61),referenceBars:referenceBars.slice(-61),day:batch.day,lookback:20});
  if(checked.status!=='ready'||checked.matched!==false||typeof checked.reason!=='string'||!checked.reason||checked.reason.length>160)return null;
  return checked.reason.replace(/^未满足：/,'');
}

function readFrozenRoster(db,batch,mainBoard){
  const frozen=db.prepare(`SELECT as_of,snapshot_json FROM batches_v2
    WHERE source_id=? AND day=? AND length(CAST(snapshot_json AS BLOB))<=1048576`).get(batch.sourceId,batch.day);
  const snapshot=frozen&&JSON.parse(frozen.snapshot_json);
  const retrieved=Date.parse(snapshot?.retrievedAt);
  if(frozen?.as_of!==batch.asOf||snapshot?.schema!==universeSchema||snapshot.day!==batch.day||
     !Array.isArray(snapshot.universe)||snapshot.universe.length!==batch.total||
     snapshot.retrievedAt!==batch.universePolicy?.retrievedAt||!Number.isFinite(retrieved)||retrieved>Date.now())throw Error('invalid frozen roster');
  const stocks=new Map();
  for(const stock of snapshot.universe){
    if(!stock||!mainBoard(stock)||typeof stock.name!=='string'||!stock.name.trim()||stocks.has(stock.code))throw Error('invalid frozen roster stock');
    stocks.set(stock.code,stock);
  }
  return {stocks,collectedAt:snapshot.retrievedAt};
}

function readStock(dir,batch,code,siteDir,mainBoard,riskName){
  const db=new DatabaseSync(join(dir,'collector.sqlite'),{readOnly:true});
  try{
    const {stocks}=readFrozenRoster(db,batch,mainBoard);
    const stock=stocks.get(code);
    if(!stock||riskName(stock))return {stock};
    const readSource=db.prepare(`SELECT json_extract(source_json,'$.sourceId') AS sourceId,
      json_extract(source_json,'$.day') AS day, json_extract(source_json,'$.status') AS status,
      json_extract(source_json,'$.adjustment') AS adjustment, json_extract(source_json,'$.fetchedAt') AS fetchedAt,
      json_extract(source_json,'$.diagnostic.code') AS diagnostic, json_extract(source_json,'$.bars') AS bars
      FROM history_v2 WHERE source_id=? AND day=? AND code=? AND as_of=?
      AND length(CAST(source_json AS BLOB))<=262144`);
    const source=readSource.get(batch.sourceId,batch.day,code,batch.asOf);
    let strengthFailure=null;
    if(batch.closeCandidateVersion===closeCandidateVersion&&matchesSource(source,batch,'qfq')&&source.status==='ready'&&source.diagnostic==='ready'){
      try{strengthFailure=reviewStrength(source,readSource.get(batch.sourceId,batch.day,'000300.SH',batch.asOf),batch,siteDir);}catch{}
    }
    return {stock,source,strengthFailure};
  }finally{db.close();}
}

async function readPublishedMarker(dir){
  const marker=await smallJson(join(dir,directoryName,'current.json'));
  const midnight=Date.parse(marker?.day+'T00:00:00Z');
  if(marker?.schema!==deskSchema||!/^\d{4}-\d{2}-\d{2}-\d+$/.test(marker.generation||'')||
     marker.generation.slice(0,10)!==marker.day||!Number.isFinite(midnight)||
     new Date(midnight).toISOString().slice(0,10)!==marker.day||!Number.isFinite(Date.parse(marker.asOf)))throw Error('invalid published desk marker');
  return marker;
}

async function readPublishedBatch(dir,marker){
  const batch=await smallJson(join(dir,'generations',marker.generation,'complete.json'));
  const closedAt=Date.parse(batch?.day+'T15:00:00+08:00'),sourceAt=Date.parse(batch?.asOf);
  if(batch?.completed!==true||batch.sourceId!==tickflow||!Number.isFinite(closedAt)||
     !Number.isFinite(sourceAt)||sourceAt<closedAt||sourceAt>Date.now()||!binding.every(key=>batch[key]===marker[key])||
     !Number.isInteger(batch.total)||batch.total<1||batch.total>10000)throw Error('invalid published batch');
  return batch;
}

export async function readFrozenSymbolSearch({dir,siteDir,query}){
  try{
    const batch=await readPublishedBatch(dir,await readPublishedMarker(dir));
    const {mainBoard}=require(join(siteDir,'screening/market-pool.js'));
    const {stockMatcher}=require(join(siteDir,'screening/stock-desk-controller.js'));
    const db=new DatabaseSync(join(dir,'collector.sqlite'),{readOnly:true});
    try{
      const {stocks,collectedAt}=readFrozenRoster(db,batch,mainBoard);
      const match=stockMatcher(query),normalized=query.normalize('NFKC').toUpperCase();
      const exact=stock=>[stock.code,stock.code.slice(0,6),stock.name.normalize('NFKC').toUpperCase()].includes(normalized);
      const rows=[...stocks.values()].filter(match).sort((a,b)=>Number(exact(b))-Number(exact(a)))
        .slice(0,8).map(({code,name})=>({code,name:name.trim()}));
      return {schema:'books.a-share.symbol-search.v1',status:'ready',scope:'sh_sz_mainboard_frozen',collectedAt,rows};
    }finally{db.close();}
  }catch{return null;}
}

/** Project only verified batch evidence. Never open raw history files or trigger collection. */
export async function readSelectionEvidence({dir,siteDir,code,generation}){
  let batch;
  const result=(status,reason)=>({schema,code,generation,day:batch?.day??null,asOf:batch?.asOf??null,sourceId:batch?.sourceId??null,status,reason});
  try{
    const marker=await readPublishedMarker(dir);
    if(marker.generation!==generation)return result('batch_changed','发布批次已变化，请重新读取选股结果。');
    batch=await readPublishedBatch(dir,marker);
    const {mainBoard,riskName}=require(join(siteDir,'screening/market-pool.js'));
    if(!mainBoard({code}))return result('outside_scope','该证券不在本批沪深主板选股范围。');
    const {stock,source,strengthFailure}=readStock(dir,batch,code,siteDir,mainBoard,riskName);
    if(!stock)return result('not_in_roster','该股票未纳入本批冻结名册。');
    if(riskName(stock))return result('risk_excluded','本批冻结简称命中风险名称排除规则。');
    if(!matchesSource(source,batch,'qfq'))return result('evidence_unavailable',unavailable);
    if(source.status==='unavailable')return result('missing_data',Object.hasOwn(missingReasons,source.diagnostic)?missingReasons[source.diagnostic]:'该股票本批日线资料未达到覆盖要求。');
    if(source.status==='ready'&&source.diagnostic==='ready')return result('checked',strengthFailure?
      '用同批日线复核趋势初筛，未通过：'+strengthFailure+'。其他策略的逐项淘汰原因未留存。':
      '该股票在本批冻结名册内，且有符合采集要求的同批日线。逐项筛选淘汰原因未留存。');
    return result('evidence_unavailable',unavailable);
  }catch{return result('evidence_unavailable',unavailable);}
}
