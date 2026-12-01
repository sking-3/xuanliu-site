import {mkdtemp,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readHistoryLines} from './a-share-entry-precompute.mjs';
import {filename as positionFilename,version as positionVersion} from './a-share-market-position.mjs';
import {readStoredJson} from './a-share-retention.mjs';

export const filename='market-state-v1.json';
export const schema='books.a-share.market-state.v1';
export const version='breadth-benchmark-volatility-v1';
const scope='current_roster_sh_sz_mainboard',historySessions=3,confirmationSessions=2;
const minimumCount=30,minimumCoverage=.75,upThreshold=55,downThreshold=45;
const currentWindow=10,baselineWindows=60;
const binding=['generation','sourceId','day','asOf'];
const trends=['bullish_trend','bearish_trend','mixed_or_range','unknown'];
const directions=['broad_uptrend','broad_downtrend','mixed_or_transition','unknown'];
const volatilities=['elevated','typical','calm','unknown'];
const count=value=>Number.isSafeInteger(value)&&value>=0;
const same=(a,b)=>binding.every(key=>a?.[key]===b?.[key]);
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const stamp=value=>new Date(value).toISOString();

async function optional(path){
  try{return await readStoredJson(path);}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
}

function positionFits(position,batch,cutoff){
  const {market,computedAt}=position||{};
  return position?.schema==='books.a-share.market-position.v1'&&position.version===positionVersion&&
    position.completed===true&&position.datasetBound===true&&position.eligibleForSelection===false&&same(position,batch)&&
    Date.parse(computedAt)>=Date.parse(position.asOf)&&Date.parse(computedAt)<=cutoff&&
    market?.scope===scope&&market.coverage?.total===batch.total&&
    market.benchmark?.benchmark==='000300.SH'&&market.benchmark.day===batch.day&&market.benchmark.asOf===batch.asOf&&
    trends.includes(market.benchmark.regime);
}

function observe(date,position){
  const breadth=position?.market?.breadth,total=position?.market?.coverage?.total??null;
  const {validPairs,ma20Denominator,advancers,aboveMa20Count}=breadth||{};
  const benchmark=position?.market?.benchmark?.regime??'unknown';
  const valid=[total,validPairs,ma20Denominator,advancers,aboveMa20Count].every(count)&&
    validPairs<=total&&ma20Denominator<=total&&advancers<=validPairs&&aboveMa20Count<=ma20Denominator;
  const status=valid&&benchmark!=='unknown'&&Math.min(validPairs,ma20Denominator)>=Math.max(minimumCount,total*minimumCoverage)?'ready':'insufficient';
  return {day:date,benchmark,status,total,pairedCount:valid?validPairs:null,ma20Count:valid?ma20Denominator:null,
    advancersPercent:valid&&validPairs?100*advancers/validPairs:null,aboveMa20Percent:valid&&ma20Denominator?100*aboveMa20Count/ma20Denominator:null,
    asOf:position?.asOf??null};
}

function agreement(observation){
  if(observation.status!=='ready')return null;
  const {benchmark,advancersPercent,aboveMa20Percent}=observation;
  if(benchmark==='bullish_trend'&&Math.min(advancersPercent,aboveMa20Percent)>=upThreshold)return 'broad_uptrend';
  if(benchmark==='bearish_trend'&&Math.max(advancersPercent,aboveMa20Percent)<=downThreshold)return 'broad_downtrend';
  return 'mixed_or_transition';
}

function identifyDirection(observations){
  const latest=observations.at(-1),current=agreement(latest);
  if(!current)return {status:'insufficient',direction:'unknown',confirmations:0,reason:'本批指数趋势或主板宽度覆盖不足，暂不判断方向。'};
  const recent=observations.slice(-confirmationSessions);
  if(recent.length!==confirmationSessions||recent.some(value=>value.status!=='ready')){
    return {status:'insufficient',direction:'unknown',confirmations:0,reason:'缺少最近两个连续交易日的同源收盘宽度，暂不判断方向。'};
  }
  let confirmations=0;
  if(current!=='mixed_or_transition'){
    for(let index=observations.length-1;index>=0&&agreement(observations[index])===current;index--)confirmations++;
  }
  const confirmed=confirmations>=confirmationSessions;
  const reason=confirmed?'至少两个连续交易日，指数趋势、上涨家数比例和站上MA20比例均同向。':
    '指数趋势与两项市场宽度未连续同向，先列为震荡或过渡。';
  return {status:'ready',direction:confirmed?current:'mixed_or_transition',confirmations,reason};
}

function volatilityFrom(bars){
  const requiredBars=currentWindow+baselineWindows+1,samples=bars.slice(-requiredBars);
  if(samples.length<requiredBars)return {volatility:'unknown',volatilityRatio:null};
  const logReturns=samples.slice(1).map((bar,index)=>Math.log(bar.close/samples[index].close));
  const windows=[];
  for(let start=0;start<=baselineWindows;start++){
    const changes=logReturns.slice(start,start+currentWindow);
    const avg=changes.reduce((sum,value)=>sum+value,0)/currentWindow;
    windows.push(Math.sqrt(changes.reduce((sum,value)=>sum+(value-avg)**2,0)/currentWindow));
  }
  const latest=windows.pop(),sorted=windows.sort((a,b)=>a-b);
  const middle=Math.floor(sorted.length/2),baseline=sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
  const ratio=latest/baseline;
  if(!Number.isFinite(ratio))return {volatility:'unknown',volatilityRatio:null};
  return {volatility:ratio>=1.25?'elevated':ratio<=.75?'calm':'typical',volatilityRatio:ratio};
}

async function priorPositions(dir,batch,dates,signal){
  const root=join(dir,'generations'),entries=await readdir(root,{withFileTypes:true}),positions=new Map();
  const cutoff=Date.parse(batch.asOf),wanted=new Set(dates.slice(0,-1));
  for(const entry of entries){
    signal?.throwIfAborted();
    const date=entry.name.slice(0,10);
    if(!entry.isDirectory()||!wanted.has(date)||!/^\d{4}-\d{2}-\d{2}-[0-9TZ-]{1,64}$/.test(entry.name))continue;
    const target=join(root,entry.name),marker=await optional(join(target,'complete.json'));
    if(marker?.day!==date||marker.generation!==entry.name||marker.completed!==true||marker.sourceId!==batch.sourceId||
      !Number.isSafeInteger(marker.total)||marker.total<1||!(Date.parse(marker.asOf)>=Date.parse(date+'T15:00:00+08:00'))||
      !(Date.parse(marker.asOf)<cutoff))continue;
    const position=await optional(join(target,positionFilename+'.json'));
    if(positionFits(position,marker,cutoff)&&(!positions.has(date)||Date.parse(position.computedAt)>Date.parse(positions.get(date).computedAt)))positions.set(date,position);
  }
  return positions;
}

async function benchmarkBars(historyFile,batch,checkedAt){
  for await(const line of readHistoryLines(historyFile)){
    const header=JSON.parse(line),reference=header.reference,bars=reference?.bars,asOf=Date.parse(batch.asOf);
    if(header.schema==='books.a-share.history.v1'&&same(header,batch)&&header.total===batch.total&&reference?.code==='000300.SH'&&
      reference.adjustment==='index'&&Date.parse(reference.fetchedAt)>=asOf&&Date.parse(reference.fetchedAt)<=checkedAt&&
      Array.isArray(bars)&&bars.length<=500&&bars.at(-1)?.date===batch.day&&
      bars.every((bar,index)=>day(bar.date)&&Number.isFinite(bar.close)&&bar.close>0&&(!index||bar.date>bars[index-1].date)))return bars;
    break;
  }
  throw Error('市场状态的指数日历或行情与收盘批次不一致。');
}

export async function readAdaptiveMarketState({target,batch,now=Date.now()}){
  const report=await optional(join(target,filename));
  if(report===null)return null;
  const computedAt=Date.parse(report.computedAt),observations=report.observations;
  if(report.schema!==schema||report.version!==version||!same(report,batch)||report.scope!==scope||report.eligibleForSelection!==false||
    !(computedAt>=Date.parse(batch.asOf)&&computedAt<=now)||!['ready','insufficient'].includes(report.status)||
    !directions.includes(report.direction)||!volatilities.includes(report.volatility)||
    !Array.isArray(observations)||observations.length<1||observations.length>historySessions||observations.at(-1)?.day!==batch.day||
    observations.some((value,index)=>!day(value?.day)||index&&value.day<=observations[index-1].day)||
    !Number.isInteger(report.evidence?.confirmations)||typeof report.evidence?.reason!=='string'){
    throw Error('市场状态与收盘批次不一致。');
  }
  return report;
}

/** The optional market description never changes candidate membership, qualification or execution. */
export async function precomputeAdaptiveMarketState({dir,target,historyFile,batch,position,now=Date.now,signal}){
  signal?.throwIfAborted();
  const checkedAt=now();
  if(!day(batch?.day)||!(Date.parse(batch.asOf)>=Date.parse(batch.day+'T15:00:00+08:00'))||
    !Number.isSafeInteger(batch.total)||batch.total<1||!positionFits(position,batch,checkedAt)){
    throw Error('市场状态缺少同批完整收盘资料。');
  }
  const cached=await readAdaptiveMarketState({target,batch,now:checkedAt});
  if(cached)return cached;
  const bars=await benchmarkBars(historyFile,batch,checkedAt),dates=bars.slice(-historySessions).map(bar=>bar.date);
  const priors=await priorPositions(dir,batch,dates,signal);
  const observations=dates.map(date=>observe(date,date===batch.day?position:priors.get(date)));
  const {status,direction,confirmations,reason}=identifyDirection(observations);
  const {volatility,volatilityRatio}=volatilityFrom(bars);
  const report={schema,version,...Object.fromEntries(binding.map(key=>[key,batch[key]])),computedAt:stamp(checkedAt),scope,status,direction,volatility,
    observations,evidence:{confirmations,volatilityRatio,reason},eligibleForSelection:false};
  signal?.throwIfAborted();
  const temporary=await mkdtemp(join(target,'.market-state-')),file=join(temporary,filename);
  try{
    await writeFile(file,JSON.stringify(report));
    signal?.throwIfAborted();
    await rename(file,join(target,filename));
  }finally{await rm(temporary,{recursive:true,force:true});}
  return report;
}
