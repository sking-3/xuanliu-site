import {readdir,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {readStoredJson} from './a-share-retention.mjs';
import {filename as positionName,version as positionVersion} from './a-share-market-position.mjs';
import {sourceId} from './a-share-tickflow.mjs';
import {readObservedLimitTouches} from './a-share-replay.mjs';
import {readLimitEvents} from './a-share-limit-events.mjs';

export const schema='books.a-share.limit-recap.v1';
const binding=['generation','day','sourceId','asOf'];
const generation=/^\d{4}-\d{2}-\d{2}-[0-9TZ-]{1,64}$/;
const mainBoard=/^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
const method='daily_close_ten_percent_proxy';
const cardFile='card-evidence-v1.json',positionFile=positionName+'.json';
const exactSchema='books.a-share.exact-limit-recap.v1',exactSource='tencent-public-stock-quotes-v1';
const exactDirectory='limit-recap-exact-v1';
const require=createRequire(import.meta.url);
const calendarPath=require.resolve(process.env.BOOKS_SITE_DIR?join(process.env.BOOKS_SITE_DIR,'market-calendar.js'):'../market-calendar.js');
const {clock,session,latestClosed,previousTradingDate}=require(calendarPath);
const coverageKeys=['total','requested','comparable','missing','stale','untraded','noLimit','invalid'];
const priorKeys=['sealed','comparable','continued','touchedUnsealed'];
const dayMs=86400000;
const finite=Number.isFinite,count=value=>Number.isSafeInteger(value)&&value>=0;
const price=value=>finite(value)&&value>0&&value<1e7&&Math.round(value*100)/100===value;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const time=value=>typeof value==='string'?Date.parse(value):NaN;
const same=(report,batch)=>binding.every(key=>report?.[key]===batch[key]);

export function validLimitRecapDay(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=Date.parse(value+'T00:00:00Z');
  return finite(date)&&new Date(date).toISOString().slice(0,10)===value;
}

function validBatch(batch,name,now){
  const date=name.slice(0,10),close=Date.parse(date+'T15:00:00+08:00'),midnight=Date.parse(date+'T00:00:00+08:00');
  const asOf=time(batch?.asOf),finished=time(batch?.finishedAt);
  return batch?.completed===true&&batch.fullMarket===true&&batch.scope!=='historical-sample'&&
    batch.generation===name&&batch.day===date&&validLimitRecapDay(date)&&batch.sourceId===sourceId&&
    batch.dataPolicy?.derivedPublic===true&&count(batch.total)&&batch.total>0&&
    asOf>=close&&asOf<midnight+dayMs&&finished>=asOf&&finished<=now;
}

async function optionalJson(path){
  try{return await readStoredJson(path);}
  catch(error){if(error.code==='ENOENT'||error.code==='Z_DATA_ERROR'||error instanceof SyntaxError)return null;throw error;}
}

async function present(path){
  for(const name of [path,path+'.gz']){
    try{if((await stat(name)).isFile())return true;}
    catch(error){if(error.code!=='ENOENT')throw error;}
  }
  return false;
}

function validCounts(coverage,total){
  return coverage?.total===total&&['current','prior'].every(period=>{
    const values=['Comparable','Unknown','Excluded'].map(key=>coverage[period+key]);
    return values.every(count)&&values.reduce((sum,value)=>sum+value,0)===total;
  });
}

function validGroup(row){
  return object(row)&&(row.boards===null||count(row.boards)&&row.boards>0)&&
    [row.count,row.onePriceCount,row.priorCount,row.continued,row.comparable].every(count)&&
    row.onePriceCount<=row.count&&row.continued<=row.comparable&&row.comparable<=row.priorCount&&
    [row.meanReturnPercent,row.medianReturnPercent].every(value=>row.comparable>0?finite(value):value===null);
}

function validEvidence(evidence,batch,now){
  const stamp=time(evidence?.computedAt),fetched=time(evidence?.ladder?.fetchedAt),asOf=time(batch.asOf),ladder=evidence?.ladder;
  if(evidence?.schema!=='books.a-share.card-evidence.v1'||!same(evidence,batch)||!(stamp>=fetched&&stamp<=now&&fetched>=asOf)||
    ladder?.method!==method||!validLimitRecapDay(ladder.previousDay)||ladder.previousDay>=batch.day||
    !validCounts(ladder.coverage,batch.total)||!Array.isArray(ladder.sections)||!ladder.sections.every(validGroup)||
    new Set(ladder.sections.map(row=>row.boards)).size!==ladder.sections.length)return false;
  return ladder.sections.reduce((sum,row)=>sum+row.count,0)<=ladder.coverage.currentComparable&&
    ladder.sections.reduce((sum,row)=>sum+row.priorCount,0)<=ladder.coverage.priorComparable;
}

function publicProxy(batch,evidence,position){
  const computed=time(position?.computedAt),asOf=time(batch.asOf),ladder=evidence.ladder;
  if(position?.schema!=='books.a-share.market-position.v1'||position.version!==positionVersion||!same(position,batch)||
    position.completed!==true||position.datasetBound!==true||position.eligibleForSelection!==false||
    !(computed>=asOf&&computed<=time(evidence.computedAt))||position.market?.scope!=='current_roster_sh_sz_mainboard'||
    position.market?.coverage?.total!==batch.total||!object(position.byCode)||ladder.coverage.currentComparable<1)return null;

  const sections=new Map(ladder.sections.map(row=>[row.boards,{boards:row.boards,count:row.count,onePriceCount:row.onePriceCount,
    priorCount:row.priorCount,continued:row.continued,comparable:row.comparable,meanReturnPercent:row.meanReturnPercent,
    medianReturnPercent:row.medianReturnPercent,stocks:[]} ]));
  for(const [code,row] of Object.entries(position.byCode)){
    const limit=row?.limitUp;
    if(limit?.atLimit!==true)continue;
    const group=sections.get(limit.consecutiveCount),fetched=time(row.sourceFetchedAt);
    if(!group||!mainBoard.test(code)||typeof row.name!=='string'||!row.name.trim()||row.name.length>120||
      limit.status!=='ready'||limit.method!==method||limit.officialLimitPriceVerified!==false||typeof limit.onePrice!=='boolean'||
      !count(limit.observedConsecutiveCount)||limit.observedConsecutiveCount<1||
      (limit.consecutiveCount!==null&&limit.observedConsecutiveCount!==limit.consecutiveCount)||
      !(fetched>=asOf&&fetched<=time(ladder.fetchedAt)))return null;
    group.stocks.push({code,name:row.name,onePrice:limit.onePrice,observedConsecutiveCount:limit.observedConsecutiveCount});
  }
  let proxyCount=0;
  for(const group of sections.values()){
    if(group.stocks.length!==group.count||group.stocks.filter(stock=>stock.onePrice).length!==group.onePriceCount)return null;
    group.stocks.sort((a,b)=>a.code.localeCompare(b.code));
    proxyCount+=group.count;
  }
  if(position.market.limitUpLike?.count!==proxyCount||position.market.limitUpLike.denominator!==ladder.coverage.currentComparable||
    position.market.limitUpLike.officialLimitPriceVerified!==false)return null;
  const coverage=Object.fromEntries(['total','currentComparable','currentUnknown','currentExcluded','priorComparable','priorUnknown','priorExcluded']
    .map(key=>[key,ladder.coverage[key]]));
  return {...Object.fromEntries(binding.map(key=>[key,batch[key]])),computedAt:evidence.computedAt,fetchedAt:ladder.fetchedAt,
    method,previousDay:ladder.previousDay,coverage,proxyCount,sections:[...sections.values()]};
}

function publicExact(value,batch,now){
  if(!batch||value?.schema!==exactSchema||value.sourceId!==exactSource||value.basisSourceId!==batch.sourceId||
    !['generation','day','asOf'].every(key=>value[key]===batch[key])||!['ready','partial'].includes(value.status)||
    (value.previousDay!==null&&(!validLimitRecapDay(value.previousDay)||value.previousDay>=value.day)))return null;
  const midnight=Date.parse(value.day+'T00:00:00+08:00'),close=Date.parse(value.day+'T15:00:00+08:00');
  const captured=time(value.capturedAt),coverage=value.coverage,prior=value.prior;
  if(!(captured>=Math.max(close,time(batch.asOf))&&captured<midnight+dayMs&&captured<=now)||new Date(captured).toISOString()!==value.capturedAt||
    !object(coverage)||!coverageKeys.every(key=>count(coverage[key]))||coverage.total!==batch.total||
    coverage.requested!==coverage.total||coverageKeys.slice(2).reduce((sum,key)=>sum+coverage[key],0)!==coverage.requested||
    coverage.comparable<1||value.status!==(coverage.missing+coverage.stale+coverage.invalid>0?'partial':'ready')||
    !Array.isArray(value.observedCodes)||value.observedCodes.length!==coverage.comparable||
    !value.observedCodes.every(code=>typeof code==='string'&&mainBoard.test(code))||
    new Set(value.observedCodes).size!==value.observedCodes.length||!Array.isArray(value.stocks)||value.stocks.length>coverage.comparable||
    !['ready','partial','unavailable'].includes(prior?.status))return null;
  if(prior.status==='unavailable'?priorKeys.some(key=>prior[key]!==null):
    !value.previousDay||!priorKeys.every(key=>count(prior[key]))||prior.comparable>prior.sealed||prior.continued+prior.touchedUnsealed>prior.comparable)return null;

  const observed=new Set(value.observedCodes),stocks=[];
  for(const row of value.stocks){
    const sourceAt=time(row?.sourceAt),sealed=row?.result==='sealed';
    if(!row||!observed.delete(row.code)||typeof row.name!=='string'||!row.name.trim()||row.name.length>120||
      (!sealed&&row.result!=='touched_unsealed')||typeof row.onePrice!=='boolean'||
      !(sourceAt>=close&&sourceAt<=captured)||new Date(sourceAt).toISOString()!==row.sourceAt||
      (sealed?(!count(row.observedBoards)||row.observedBoards<1||row.boards!==null&&row.boards!==row.observedBoards):
        (row.onePrice||row.boards!==null||row.observedBoards!==null)))return null;
    const {closePrice,limitPrice,amountWan}=row;
    const stock={code:row.code,name:row.name,result:row.result,sourceAt:row.sourceAt,
      onePrice:row.onePrice,boards:row.boards,observedBoards:row.observedBoards};
    if(price(closePrice)&&price(limitPrice)&&(sealed?closePrice===limitPrice:closePrice<limitPrice)){
      stock.closePrice=closePrice;
      stock.limitPrice=limitPrice;
      if(count(amountWan)&&amountWan>0)stock.amountWan=amountWan;
    }
    stocks.push(stock);
  }
  return {schema:exactSchema,...Object.fromEntries(['generation','day','sourceId','basisSourceId','asOf','previousDay','capturedAt','status']
    .map(key=>[key,value[key]])),coverage:Object.fromEntries(coverageKeys.map(key=>[key,coverage[key]])),stocks,
    prior:{status:prior.status,...Object.fromEntries(priorKeys.map(key=>[key,prior[key]]))}};
}

function publicProgression(exact,previous,observedCodes){
  const missing={status:'missing_previous',previousDay:exact.previousDay,previousStatus:null,groups:[]};
  if(!previous||exact.prior.status!==previous.status)return missing;

  const observed=new Set(observedCodes);
  const todayByCode=new Map(exact.stocks.map(row=>[row.code,row]));
  const groups=new Map(),totals={sealed:0,comparable:0,continued:0,touchedUnsealed:0};
  for(const stock of previous.stocks){
    if(stock.result!=='sealed')continue;
    const {code,name,boards}=stock,today=todayByCode.get(code);
    let group=groups.get(boards);
    if(!group){
      group={boards,total:0,comparable:0,advanced:0,touchedUnsealed:0,notTouched:0,unavailable:0,stocks:[]};
      groups.set(boards,group);
    }
    group.total++;
    totals.sealed++;
    let result='unavailable';
    if(!observed.has(code))group.unavailable++;
    else{
      group.comparable++;
      totals.comparable++;
      if(today?.result==='sealed'){
        const nextBoards=boards===null?null:boards+1;
        if(today.boards!==nextBoards||today.observedBoards!==stock.observedBoards+1)return missing;
        result='advanced';
        group.advanced++;
        totals.continued++;
      }else if(today?.result==='touched_unsealed'){
        result='touched_unsealed';
        group.touchedUnsealed++;
        totals.touchedUnsealed++;
      }else{
        result='not_touched';
        group.notTouched++;
      }
    }
    group.stocks.push({code,name,result});
  }
  if(priorKeys.some(key=>exact.prior[key]!==totals[key]))return missing;
  return {status:'ready',previousDay:previous.day,previousStatus:previous.status,
    groups:[...groups.values()].sort((a,b)=>(a.boards??Infinity)-(b.boards??Infinity))};
}

async function directories(root){
  try{return await readdir(root,{withFileTypes:true});}
  catch(error){if(error.code==='ENOENT')return [];throw error;}
}

function exactSummary(exact){
  let sealed=0,highestKnownBoards=null,highestObservedBoards=null,boardCountIncomplete=exact.status==='partial';
  for(const stock of exact.stocks){
    if(stock.result!=='sealed')continue;
    sealed++;
    highestObservedBoards=Math.max(highestObservedBoards??0,stock.observedBoards);
    const reported=exact.events?.seal?.byCode[stock.code]?.sourceBoards;
    const boards=stock.boards??(Number.isSafeInteger(reported)&&reported>=stock.observedBoards?reported:null);
    if(boards===null)boardCountIncomplete=true;
    else highestKnownBoards=Math.max(highestKnownBoards??0,boards);
  }
  return {day:exact.day,status:exact.status,sealed,touchedUnsealed:exact.stocks.length-sealed,
    highestKnownBoards,highestObservedBoards,boardCountIncomplete};
}

/** Reads only closed, permission-checked archives and projects derived fields. */
export async function readLimitRecap({dir,day=null,now=Date.now()}={}){
  const available=new Map(),batches=new Map(),root=join(dir,'generations');
  for(const entry of await directories(root)){
    if(!entry.isDirectory()||!generation.test(entry.name))continue;
    const target=join(root,entry.name),batch=await optionalJson(join(target,'complete.json'));
    if(!validBatch(batch,entry.name,now))continue;
    batches.set(batch.generation,batch);
    const evidence=await optionalJson(join(target,cardFile));
    if(!validEvidence(evidence,batch,now)||!await present(join(target,positionFile)))continue;
    const versions=available.get(batch.day)||[];
    versions.push({target,batch,evidence:{computedAt:evidence.computedAt,ladder:evidence.ladder}});available.set(batch.day,versions);
  }
  const dateInfo=Object.fromEntries([...available.keys()].map(date=>[date,'candidate']));
  const summaries=new Map(),exactRoot=join(dir,exactDirectory,'days');
  let exact=null,observedCodes;
  for(const item of await directories(exactRoot)){
    const date=item.name.slice(0,-5);
    if(!item.isFile()||!item.name.endsWith('.json')||!validLimitRecapDay(date))continue;
    const value=await optionalJson(join(exactRoot,item.name));
    if(value?.day!==date)continue;
    const valid=publicExact(value,batches.get(value.generation),now);
    if(!valid)continue;
    dateInfo[date]=valid.status;
    summaries.set(date,exactSummary(valid));
    if(day===date||day===null&&(!exact||exact.day<date)){
      exact=valid;observedCodes=value.observedCodes;
    }
  }
  const availableDays=Object.keys(dateInfo).sort().reverse(),selected=day||availableDays[0]||null;
  const local=clock('CN',now),closedDay=latestClosed('CN',now)?.date??null;
  const expectedDay=local&&session('CN',local.date).open?local.date:closedDay;
  const expectedClosed=expectedDay===null?null:expectedDay===closedDay;
  if(expectedDay&&!dateInfo[expectedDay])dateInfo[expectedDay]='waiting';
  if(exact?.day!==selected)exact=null;
  const recent=[];
  if(exact){
    let prior=null;
    if(exact.previousDay&&previousTradingDate('CN',exact.day)===exact.previousDay){
      const priorValue=await optionalJson(join(exactRoot,exact.previousDay+'.json'));
      if(priorValue?.day===exact.previousDay)prior=publicExact(priorValue,batches.get(priorValue.generation),now);
    }
    exact.progression=publicProgression(exact,prior,observedCodes);
    exact.observations=await readObservedLimitTouches({dir,siteDir:dirname(calendarPath),day:selected,stocks:exact.stocks,now});
    exact.events=await readLimitEvents({dir,exact,now});
    summaries.set(selected,exactSummary(exact));
    if(prior){
      prior.events=await readLimitEvents({dir,exact:prior,now});
      summaries.set(prior.day,exactSummary(prior));
    }
    for(let date=selected;recent.length<5&&summaries.has(date);date=previousTradingDate('CN',date))recent.push(summaries.get(date));
  }
  const response={schema,status:exact?'ready':'not_collected',day:selected,availableDays,dateInfo,expectedDay,expectedClosed,recent,exact,proxy:null};
  const versions=available.get(selected);
  if(!versions)return response;
  versions.sort((a,b)=>time(b.batch.asOf)-time(a.batch.asOf)||time(b.batch.finishedAt)-time(a.batch.finishedAt)||
    b.batch.generation.localeCompare(a.batch.generation));
  for(const {target,batch,evidence} of versions){
    const proxy=publicProxy(batch,evidence,await optionalJson(join(target,positionFile)));
    if(proxy){
      if(!exact)dateInfo[selected]='estimate';
      return {...response,status:'ready',proxy};
    }
  }
  if(exact)return response;
  dateInfo[selected]='unavailable';
  return {...response,status:'unavailable'};
}
