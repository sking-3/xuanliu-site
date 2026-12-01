import {DatabaseSync} from 'node:sqlite';
import {mkdir,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {isDeepStrictEqual} from 'node:util';
import {readStoredJson} from './a-share-retention.mjs';
import {readEncodedFile,readPresentedChart} from './a-share-chart-presentation.mjs';
import {runOpportunityTracking,viewOpportunityWorkbench,directoryName as trackingDirectory,version as trackingVersion,schema as trackingSchema} from './a-share-opportunity-tracking.mjs';
import {precomputeMarketPreference,filename as preferenceFilename,version as preferenceVersion} from './a-share-market-preference.mjs';
import {collectInstitutionDisclosures,readInstitutionDisclosures,sourceId as disclosureSourceId} from './a-share-institution-disclosures.mjs';
import {precomputeDeskWatches,filename as watchFilename,version as watchVersion,schema as watchSchema,chartDirectoryName as watchChartDirectory} from './a-share-desk-watches.mjs';
import {writeIntradayCharts} from './a-share-intraday-chart.mjs';
import {precomputeMarketPosition,filename as positionFilename} from './a-share-market-position.mjs';
import {precomputeDecisionAnalogues,filename as analogueFilename} from './a-share-decision-analogues.mjs';
import {precomputeDecisionContext,enrichDecisionContext,validateDecisionContext,filename as contextFilename,version as contextVersion,chartDirectoryName as contextChartDirectory} from './a-share-decision-context.mjs';
import {readHistoryLines} from './a-share-entry-precompute.mjs';
import {createLimitLadder} from './a-share-limit-ladder.mjs';
import {eventReview} from './a-share-event-review.mjs';
import {readCandidateTurnover} from './a-share-turnover.mjs';
import {precomputeAdaptiveMarketState,readAdaptiveMarketState} from './a-share-market-state.mjs';
import {precomputePatternOverview} from './a-share-pattern-overview.mjs';
import {createStrategyResearch} from './a-share-strategy-research.mjs';

export const schema='books.a-share.desk.v1',directoryName='stock-desk-v1';
const require=createRequire(import.meta.url),same=(a,b)=>['generation','sourceId','day','asOf'].every(key=>a?.[key]===b?.[key]);
const generation=value=>/^[0-9TZ-]{1,80}$/.test(value||''),mainBoard=value=>/^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/.test(value||'');
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const cnDay=value=>new Date(value+8*3600000).toISOString().slice(0,10),stamp=now=>new Date(now()).toISOString();
const cardEvidenceFile='card-evidence-v1.json',cardEvidenceSchema='books.a-share.card-evidence.v1';
const invalidCardEvidence='INVALID_CARD_EVIDENCE';
async function optional(file){try{return await readStoredJson(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}}
async function save(file,value){await writeFile(file+'.tmp',JSON.stringify(value));await rename(file+'.tmp',file);}

async function readCardEvidence(target,batch){
  const evidence=await optional(join(target,cardEvidenceFile));
  if(evidence===null)return null;
  const {ladder,disclosures,eventsByCode}=evidence;
  if(evidence.schema!==cardEvidenceSchema||!same(evidence,batch)||
     !Array.isArray(ladder?.sections)||!ladder.coverage||
     disclosures?.sourceId!==disclosureSourceId||typeof disclosures.status!=='string'||
     !eventsByCode||typeof eventsByCode!=='object'||Array.isArray(eventsByCode)){
    throw Object.assign(Error('股票卡片证据与已完成收盘批次不一致。'),{code:invalidCardEvidence});
  }
  return evidence;
}

async function precomputeCardEvidence({target,historyFile,batch,position,institutions,now,signal,onProgress}){
  const checkedAt=institutions.checkedAt||null,status=institutions.status||'unconfigured';
  let cached;
  try{cached=await readCardEvidence(target,batch);}
  catch(error){if(!(error instanceof SyntaxError)&&error.code!==invalidCardEvidence)throw error;}
  if(cached&&cached.disclosures.checkedAt===checkedAt&&cached.disclosures.status===status)return cached;
  const computedAt=stamp(now),eventsByCode={},seen=new Set();
  let reference,ladder;
  for await(const line of readHistoryLines(historyFile)){
    signal?.throwIfAborted();
    const record=JSON.parse(line);
    if(!reference){
      if(record.schema!=='books.a-share.history.v1'||!same(record,batch)||record.total!==batch.total||record.reference?.code!=='000300.SH'||record.reference.bars?.at(-1)?.date!==batch.day)throw Error('股票卡片证据的日线和沪深300与收盘批次不一致。');
      reference=record.reference;ladder=createLimitLadder(reference,position);continue;
    }
    const {stock,source}=record;
    if(!mainBoard(stock?.code)||seen.has(stock.code)||source?.sourceId!==batch.sourceId||source.day!==batch.day||source.adjustment!=='qfq'||!Array.isArray(source.bars))throw Error('股票卡片证据的证券或行情来源不一致。');
    seen.add(stock.code);ladder.observe(stock,source);
    const events=institutions.byCode?.[stock.code];
    if(events?.length){
      const review=eventReview({events,bars:source.bars,reference,day:batch.day,checkedAt:computedAt});
      if(review)eventsByCode[stock.code]=review;
    }
    if(seen.size%200===0)await onProgress({checked:seen.size,total:batch.total});
  }
  if(!ladder||seen.size!==batch.total)throw Error('股票卡片证据的日线名册不完整。');
  const evidence={schema:cardEvidenceSchema,generation:batch.generation,sourceId:batch.sourceId,day:batch.day,asOf:batch.asOf,computedAt,ladder:ladder.finish(),
    disclosures:{sourceId:disclosureSourceId,status,checkedAt,reason:institutions.reason||null},eventsByCode};
  signal?.throwIfAborted();await save(join(target,cardEvidenceFile),evidence);return evidence;
}

function validatePreference(value,batch){
  if(value?.schema!=='books.a-share.market-preference.v1'||value.version!==preferenceVersion||value.completed!==true||value.datasetBound!==true||!same(value,batch)||value.policy?.horizon!==3||value.policy.minSamples!==30||value.policy.minStocks!==10||value.policy.minSignalDays!==10||value.eligibleForSelection!==false||!Array.isArray(value.byRegime)||!Array.isArray(value.adequateRanking))throw Error('Workbench market preference differs from the completed source batch');
}
function publicTrack(track){
  if(track.original?.phase!=='a14'||!Object.hasOwn(track.original,'quoteAmountWan'))return track;
  const {quoteAmountWan,...original}=track.original;
  return {...track,original};
}
function enrichClose(report,preference,institutions,now){
  validatePreference(preference,report);
  const view=viewOpportunityWorkbench(report,{now}),regime=preference.currentRegime.state,patterns=preference.byRegime.find(item=>item.regime===regime)?.patterns||[];
  const preferences={regime,horizon:3,minSamples:30,minStocks:10,minSignalDays:10,patterns,rankingOnly:true,historicalMembership:false,fullMarketCycleVerified:false};
  const current=view.current.map(row=>({...row,research:{...row.research,regimePreference:patterns.filter(item=>row.ruleIds.includes(item.patternId)),institutionalEvidence:institutions.byCode[row.code]||[]}}));
  const ranks=new Map(preference.adequateRanking.filter(item=>item.regime===regime&&item.adequate===true&&item.sampleCount>=preference.policy.minSamples&&item.stockCount>=preference.policy.minStocks&&item.signalDayCount>=preference.policy.minSignalDays&&Number.isInteger(item.rank)&&item.rank>0).map(item=>[item.patternId,item.rank])),layers=new Map();
  current.forEach((row,index)=>{if((row.strategy||'trend')!=='trend')return;const key=row.state+':'+row.qualified;if(!layers.has(key))layers.set(key,[]);layers.get(key).push(index);});
  for(const positions of layers.values()){
    const ordered=positions.map(index=>({row:current[index],index,rank:Math.min(Infinity,...current[index].ruleIds.map(id=>ranks.get(id)??Infinity))}));
    ordered.sort((a,b)=>a.rank===b.rank?a.index-b.index:a.rank-b.rank);
    positions.forEach((position,index)=>{current[position]=ordered[index].row;});
  }
  return {...view,marketContext:{...view.marketContext,preferences,topRanking:preference.adequateRanking},current,tracks:view.tracks.map(publicTrack)};
}

function validateA14(report,now){
  if(report?.schema!==trackingSchema||report.version!==trackingVersion||report.phase!=='a14'||report.completed!==true||report.datasetBound!==true||report.sourceId!=='tencent-public-stock-quotes-v1'||!generation(report.generation)||!generation(report.historyGeneration)||typeof report.historySourceId!=='string'||!day(report.day)||!Number.isFinite(Date.parse(report.computedAt))||Date.parse(report.computedAt)>now||!Array.isArray(report.current)||report.current.length>20||!Array.isArray(report.tracks))throw Error('14:00 snapshot identity is invalid');
  const from=Date.parse(report.day+'T14:00:00+08:00'),until=Date.parse(report.day+'T14:10:00+08:00'),seen=new Set();
  if(Date.parse(report.computedAt)<from||Date.parse(report.computedAt)>until)throw Error('14:00 snapshot was not captured in its source window');
  for(const row of report.current){
    const quote=Date.parse(row.quoteSourceAt),received=Date.parse(row.receivedAt),first=Date.parse(row.firstSeenAt),id=JSON.stringify([row.sourceId,row.ruleVersion,row.familyId,row.setupId,row.code,row.anchorDay]);
    if(!mainBoard(row.code)||seen.has(row.id)||row.id!==id||row.phase!=='a14'||!['generation','sourceId','day'].every(key=>row[key]===report[key])||Date.parse(row.asOf)!==quote||row.anchorDay!==report.day||row.historyGeneration!==report.historyGeneration||row.historySourceId!==report.historySourceId||![quote,received,first].every(Number.isFinite)||quote<from||quote>until||received<quote||received>until||first<received||first>Date.parse(report.computedAt)||row.sourceFetchedAt!==row.receivedAt||row.actualDiscoveryAt!==row.receivedAt||row.qualified!==false||row.actualFillVerified!==false)throw Error('14:00 snapshot row source or capture time is invalid');
    seen.add(row.id);
  }
}
async function readA14(dir,now){
  const root=join(dir,'intraday-preselection-v1'),attempt=await optional(join(root,'status.json')),report=await optional(join(root,'current.json'));
  if(report){validateA14(report,now);const frozen=await readStoredJson(join(root,'days',report.day,'report.json'));if(!isDeepStrictEqual(report,frozen))throw Error('14:00 published snapshot differs from its frozen archive');}
  const issue=(!report||!attempt?.day||attempt.day>=report.day)&&['held','failed','waiting_source'].includes(attempt?.status);
  const status=issue?(attempt.status==='held'?'held':'unavailable'):report?'ready':'not_collected';
  return {status,reason:(issue?attempt.error:null)||(report?null:'尚未取得14:00–14:10的真实小名单快照。'),data:report,attempt:attempt||null};
}
function projectA14(value,close,now){
  if(!value.data)return value;
  const observed=new Map((close?.tracks||[]).map(track=>[track.id,track]));
  const observation=row=>structuredClone(observed.get(row.id)?.observations||row.observations||{});
  const positive=value=>Number.isFinite(value)&&value>0;
  const current=value.data.current.map(({quoteAmountWan,...row})=>{
    const {basisDay,basisClose,quotePrevClose}=row,price=row.reference?.close;
    const change=day(basisDay)&&basisDay<row.day&&[price,quotePrevClose,basisClose].every(positive)&&Math.abs(quotePrevClose-basisClose)<=.011?
      (price/quotePrevClose-1)*100:null;
    const amount=positive(quoteAmountWan)?Math.round(quoteAmountWan):null;
    const amountWan=Number.isSafeInteger(amount)&&amount>0?amount:null;
    const quoteMetrics={changePercent:Number.isFinite(change)?change:null,amountWan,amountReadAt:amountWan===null?null:row.receivedAt};
    const active=Date.parse(row.activeUntil)>now;
    return {...row,quoteMetrics,observations:observation(row),active,displayState:active?row.state:'expired'};
  });
  return {...value,data:{...value.data,current,tracks:value.data.tracks.map(track=>({...publicTrack(track),observations:observation(track)})),observationDay:close?.day||null,observationGeneration:close?.generation||null,observationAsOf:close?.asOf||null,servedAt:new Date(now).toISOString(),liveCandidateCount:current.filter(row=>row.active).length,liveQualifiedCount:0}};
}

const progressStatuses={
  daily:['running','complete','no_new_day','waiting_source','failed'],
  desk:['running','complete','failed'],
  a14:['running','closed','complete','no_new_snapshot','waiting_source','held','failed']
};
const progressStages={
  daily:['calendar','market','indices','collecting','precomputing','pattern-statistics','entry-current','viprasol-study','viprasol-recompute','published','waiting','capacity'],
  desk:['institutions','desk-watches','tracking','opportunity-tracking','market-preference','market-position','decision-analogues','decision-context','card-evidence','published'],
  a14:[]
};
const boundedCount=(value,total)=>Number.isSafeInteger(value)&&value>=0&&value<=total;
function progressTime(value,now){
  const time=typeof value==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(value)?Date.parse(value):NaN;
  return Number.isFinite(time)&&time<=now?value:null;
}
function attemptProgress(value,kind,now){
  if(!progressStatuses[kind].includes(value?.status)||!day(value.day)||value.day>cnDay(now))return null;
  const {status}=value,stage=progressStages[kind].includes(value.stage)?value.stage:null;
  const startedAt=progressTime(value.startedAt,now),finishedAt=progressTime(value.finishedAt,now);
  if(value.startedAt!=null&&!startedAt||value.finishedAt!=null&&!finishedAt)return null;
  if(finishedAt&&startedAt&&Date.parse(finishedAt)<Date.parse(startedAt))return null;
  if((finishedAt||startedAt)&&value.day>cnDay(Date.parse(finishedAt||startedAt)))return null;
  const dailyCounts=kind==='daily'&&(stage==='collecting'&&['running','failed'].includes(status)||stage==='published'&&status==='complete');
  const deskCounts=kind==='desk'&&stage&&stage!=='institutions'&&stage!=='published'&&['running','failed'].includes(status);
  const total=(dailyCounts||deskCounts)&&Number.isSafeInteger(value.total)&&value.total>0?value.total:null;
  const checked=total!==null&&boundedCount(value.checked,total)?value.checked:null;
  const split=dailyCounts&&checked!==null&&boundedCount(value.ready,checked)&&boundedCount(value.missing,checked)&&value.ready+value.missing===checked;
  return {day:value.day,status,stage,startedAt,finishedAt,checked,total,ready:split?value.ready:null,missing:split?value.missing:null};
}

function publishedCoverage(completion){
  const {day,generation,total,ready,missing}=completion;
  if(!Number.isSafeInteger(total)||total<1||!boundedCount(ready,total)||missing!==undefined&&missing!==total-ready)return null;
  return {day,generation,total,ready,missing:total-ready};
}

/** Read-only presentation: never starts collectors, rewrites a frozen episode, or grants eligibility. */
export async function readStockDesk({dir,now=Date.now()}={}){
  let close={status:'unavailable',data:null},a14,institutions,closeCoverage=null;
  const [attempt,daily]=await Promise.all([
    optional(join(dir,directoryName,'status.json')).catch(()=>null),
    optional(join(dir,'status.json')).catch(()=>null)
  ]);
  try{const value=await readInstitutionDisclosures({dataDir:dir});institutions={...value,status:['complete','partial'].includes(value.status)?'ready':['held','failed'].includes(value.status)?value.status:'held',partial:value.status==='partial'};}
  catch(error){institutions={status:'failed',checkedAt:null,byCode:{},reason:error.message};}
  if(attempt?.institutions?.status==='failed'&&(!institutions.checkedAt||Date.parse(attempt.institutions.checkedAt)>=Date.parse(institutions.checkedAt)))institutions={...institutions,...attempt.institutions};
  try{
    const marker=await optional(join(dir,directoryName,'current.json'));
    if(marker){
      if(marker.schema!==schema||!generation(marker.generation))throw Error('Workbench pointer is invalid');
      const target=join(dir,'generations',marker.generation),complete=await readStoredJson(join(target,'complete.json'));
      const report=await readStoredJson(join(target,trackingDirectory,'report.json')),preference=await readStoredJson(join(target,preferenceFilename+'.json'));
      if(complete.completed!==true||!same(complete,marker)||!same(report,marker))throw Error('Workbench report is not bound to a completed generation');
      let view=enrichClose(report,preference,institutions,now);
      if(marker.decisionContextVersion===contextVersion){
        const context=await readStoredJson(join(target,contextFilename+'.json')),position=await readStoredJson(join(target,positionFilename+'.json')),analogues=await readStoredJson(join(target,analogueFilename+'.json'));
        const turnover=await readCandidateTurnover({dir,batch:complete,now}).catch(()=>null);
        view=enrichDecisionContext(view,context,position,analogues,now,turnover);
      }
      const adaptiveState=await readAdaptiveMarketState({target,batch:marker,now}).catch(()=>null);
      if(adaptiveState)view.marketContext={...view.marketContext,adaptiveState};
      try{
        const evidence=await readCardEvidence(target,marker);
        if(evidence){
          const codes=new Set(view.current.map(row=>row.code));
          view.cardEvidence={...evidence,eventsByCode:Object.fromEntries(Object.entries(evidence.eventsByCode).filter(([code])=>codes.has(code)))};
        }
      }catch{view.cardEvidence=null;}
      close={status:'ready',data:view};
      closeCoverage=publishedCoverage(complete);
    }
  }catch(error){close={status:'unavailable',data:null,reason:error.message};}
  if(!Object.hasOwn(close,'reason')){
    const [issue]=[attempt,daily?.attempt].filter(item=>{
      if(!item||typeof item.finishedAt!=='string')return false;
      const finishedAt=Date.parse(item.finishedAt);
      if(!Number.isFinite(finishedAt)||finishedAt>now)return false;
      const dated=day(item.day)&&item.day<=cnDay(finishedAt);
      if(close.data?(!dated||item.day<=close.data.day):(!dated&&item.day!=null))return false;
      if(item===daily?.attempt&&item.status==='waiting_source')return dated;
      return item.status==='failed'&&typeof item.error==='string'&&Boolean(item.error.trim());
    }).sort((a,b)=>(b.day||'').localeCompare(a.day||'')||Date.parse(b.finishedAt)-Date.parse(a.finishedAt));
    if(issue){
      const reason=issue.status==='waiting_source'?'来源尚未发布 '+issue.day+' 的完整日线。':issue.error;
      close={...close,status:'unavailable',reason};
    }
  }
  try{a14=projectA14(await readA14(dir,now),close.data,now);}catch(error){a14={status:'unavailable',reason:error.message,data:null};}
  return {schema,close,a14,institutions,attempt,progress:{
    daily:attemptProgress(daily?.attempt,'daily',now),
    desk:attemptProgress(attempt,'desk',now),
    a14:attemptProgress(a14.attempt,'a14',now),
    closeCoverage
  }};
}

/** Only a published frozen 14:00 row can expose its derived chart; raw quote archives stay private. */
export async function readA14Chart({dir,day:requestedDay,code,window,compressed=false,now=Date.now()}={}){
  if(!day(requestedDay)||!mainBoard(code)||![60,120].includes(Number(window)))return null;
  const value=await readA14(dir,now),report=value.data;
  if(!report||report.day!==requestedDay||!report.current.some(row=>row.code===code))return null;
  const file=join(dir,'intraday-preselection-v1','days',requestedDay,'charts',code+'-'+window+'.svg');
  return {body:await readPresentedChart({dir,binding:report,path:'intraday-preselection-v1/days/'+requestedDay+'/charts/'+code+'-'+window+'.svg',compressed})??await readEncodedFile(file,compressed),compressed};
}

export async function readWorkbenchChart({dir,generation:requestedGeneration,code,window,compressed=false}={}){
  if(!generation(requestedGeneration)||!mainBoard(code)||![60,120].includes(Number(window)))return null;
  const marker=await optional(join(dir,directoryName,'current.json'));
  if(marker?.schema!==schema||marker.generation!==requestedGeneration)return null;
  const target=join(dir,'generations',requestedGeneration),complete=await readStoredJson(join(target,'complete.json')),report=await readStoredJson(join(target,watchFilename+'.json'));
  if(complete.completed!==true||!same(complete,marker)||report.schema!==watchSchema||report.version!==watchVersion||report.completed!==true||report.datasetBound!==true||!same(report,marker)||!Array.isArray(report.current)||!Array.isArray(report.charts))return null;
  const path=watchChartDirectory+'/'+code+'-'+window+'.svg',chart=report.charts.find(item=>item.code===code&&item.window===Number(window));
  if(!report.current.some(row=>row.code===code&&row.qualified===false&&row.state==='watch'&&same(row,marker))||!chart||!same(chart,marker)||chart.path!==path||chart.priceBasis!=='first-close-percent')return null;
  const file=join(target,path);return {body:await readPresentedChart({dir,binding:marker,path:'generations/'+requestedGeneration+'/'+path,compressed})??await readEncodedFile(file,compressed),compressed};
}

export async function readContextChart({dir,generation:requestedGeneration,code,kind,window,compressed=false,now=Date.now()}={}){
  if(!generation(requestedGeneration)||!mainBoard(code)||!['trend-pullback','trend-continuation','range-support','support-reclaim'].includes(kind)||![60,120].includes(Number(window)))return null;
  const marker=await optional(join(dir,directoryName,'current.json'));
  if(marker?.schema!==schema||marker.generation!==requestedGeneration||marker.decisionContextVersion!==contextVersion)return null;
  const target=join(dir,'generations',requestedGeneration),complete=await readStoredJson(join(target,'complete.json')),report=await readStoredJson(join(target,contextFilename+'.json'));
  if(complete.completed!==true||!same(complete,marker))return null;validateDecisionContext(report,marker,now);
  const path=contextChartDirectory+'/'+kind+'/'+code+'-'+window+'.svg',chart=report.charts.find(item=>item.code===code&&item.kind===kind&&item.window===Number(window));
  if(!report.current.some(row=>row.code===code&&row.research.plan.kind===kind)||!chart||!same(chart,marker)||chart.path!==path||chart.priceBasis!=='first-close-percent')return null;
  const file=join(target,path);return {body:await readPresentedChart({dir,binding:marker,path:'generations/'+requestedGeneration+'/'+path,compressed})??await readEncodedFile(file,compressed),compressed};
}

function nextVerifiedSession(calendar,sourceDay){
  for(let index=1;index<=14;index++){
    const date=new Date(Date.parse(sourceDay+'T00:00:00Z')+index*86400000).toISOString().slice(0,10),session=calendar.session('CN',date);
    if(!session.verified)return null;if(session.open)return date;
  }
  return null;
}

function readUniverse(dir,batch){
  const db=new DatabaseSync(join(dir,'collector.sqlite'),{readOnly:true});
  try{
    const frozen=db.prepare('SELECT as_of,snapshot_json FROM batches_v2 WHERE source_id=? AND day=?').get(batch.sourceId,batch.day),snapshot=frozen&&JSON.parse(frozen.snapshot_json);
    if(!frozen||frozen.as_of!==batch.asOf||snapshot?.schema!=='books.a-share.universe.v1'||snapshot.day!==batch.day||!Array.isArray(snapshot.universe)||snapshot.universe.length!==batch.total)throw Error('Institution enrichment has no matching frozen market roster');
    const codes=snapshot.universe.map(stock=>stock.code);if(codes.some(code=>!mainBoard(code))||new Set(codes).size!==codes.length)throw Error('Institution enrichment frozen market roster is invalid');return codes;
  }finally{db.close();}
}

/** Runs after a successful close publication; optional disclosure failures do not discard price tracking. */
export async function runStockDesk({dir,siteDir,now=Date.now,signal,onProgress=()=>{},track=runOpportunityTracking,precompute=precomputeMarketPreference,collectInstitutions=collectInstitutionDisclosures,fetch}={}){
  const root=join(dir,directoryName);await mkdir(root,{recursive:true});
  const previousAttempt=await optional(join(root,'status.json'));
  const attempt={status:'running',stage:'institutions',startedAt:stamp(now),finishedAt:null,error:null,institutions:null};
  const progress=async fields=>{Object.assign(attempt,fields);await save(join(root,'status.json'),attempt);await onProgress({...attempt});};
  try{
    const batch=await readStoredJson(join(dir,'current.json'));if(!generation(batch.generation))throw Error('Workbench source generation is invalid');
    Object.assign(attempt,Object.fromEntries(['generation','sourceId','day','asOf'].map(key=>[key,batch[key]])));await progress({});
    const target=join(dir,'generations',batch.generation),complete=await readStoredJson(join(target,'complete.json'));
    const entry=await readStoredJson(join(target,'entry-current-v2','report.json')),viprasol=await readStoredJson(join(target,'viprasol-study-v1','report.json'));
    if(complete.completed!==true||!same(complete,batch)||[entry,viprasol].some(report=>report.completed!==true||!same(report,batch)||!Array.isArray(report.current)))throw Error('Workbench core reports differ from the completed source batch');
    const existingCodes=new Set([...entry.current,...viprasol.current].map(row=>row.code));let institutions={byCode:{}};
    try{
      institutions=await readInstitutionDisclosures({dataDir:dir});
      const previous=institutions;
      let checked=null;
      if(previous.checkedAt&&cnDay(Date.parse(previous.checkedAt))===cnDay(now()))checked=previous;
      else if(previousAttempt?.institutions?.checkedAt&&cnDay(Date.parse(previousAttempt.institutions.checkedAt))===cnDay(now()))checked=previousAttempt.institutions;
      if(checked)attempt.institutions={status:checked.status,checkedAt:checked.checkedAt,reason:checked.reason||null,skipped:'already_checked_today'};
      else{
        institutions=await collectInstitutions({dataDir:dir,allowedUniverse:readUniverse(dir,batch),selectedCodes:[...existingCodes].slice(0,20),now,fetch});
        attempt.institutions={status:institutions.status,checkedAt:institutions.checkedAt,reason:institutions.reason||null};
      }
    }catch(error){attempt.institutions={status:'failed',checkedAt:stamp(now),reason:error.message};}
    await progress({stage:'desk-watches',checked:0,total:batch.total});
    const historyFile=join(dir,'private','generations',batch.generation,'history-all.ndjson');
    const watches=await precomputeDeskWatches({historyFile,target,batch,institutions,existingCodes,nextSessionDay:nextVerifiedSession(require(join(siteDir,'market-calendar.js')),batch.day),now,writeChart:writeIntradayCharts,signal,onProgress:progress});
    await progress({stage:'tracking',checked:0,total:batch.total});
    const tracked=await track({dir,additionalCurrent:watches.current,now,signal,onProgress:progress});if(!same(tracked,batch))throw Error('Workbench tracker changed source batches');
    await progress({stage:'market-preference',checked:0,total:batch.total});
    const preference=await precompute({historyFile,target,batch,patterns:require(join(siteDir,'screening/trend-patterns.js')),now,signal,onProgress:progress});validatePreference(preference,batch);
    await progress({stage:'market-position',checked:0,total:batch.total});
    const position=await precomputeMarketPosition({historyFile,target,batch,now,signal,onProgress:progress});
    await progress({stage:'decision-analogues',checked:0,total:batch.total});
    const analogues=await precomputeDecisionAnalogues({historyFile,target,batch,position,now,signal,onProgress:progress});
    await progress({stage:'decision-context',checked:0,total:batch.total});
    await precomputeDecisionContext({dir,historyFile,target,batch,position,analogues,nextSessionDay:nextVerifiedSession(require(join(siteDir,'market-calendar.js')),batch.day),writeChart:writeIntradayCharts,now,signal,onProgress:progress});
    const patternDirectory=join(dir,'private','generations',batch.generation);
    const researchResults=await Promise.allSettled([
      precomputeAdaptiveMarketState({dir,target,historyFile,batch,position,now,signal}),
      precomputePatternOverview({directory:patternDirectory,historyFile,batch,patterns:require(join(siteDir,'screening/trend-patterns.js')),validationReport:await optional(join(target,'pattern-regimes.json')).catch(()=>null),createResearch:createStrategyResearch,now,signal})
    ]);
    signal?.throwIfAborted();
    attempt.research=Object.fromEntries(researchResults.map((result,index)=>[['marketState','patternOverview'][index],result.status==='fulfilled'?{status:'ready'}:{status:'failed',reason:result.reason?.message||String(result.reason)}]));
    await progress({stage:'card-evidence',checked:0,total:batch.total,chartHistoryExcluded:watches.summary.chartHistoryExcluded||0});
    try{
      const evidence=await precomputeCardEvidence({target,historyFile,batch,position,institutions,now,signal,onProgress:progress});
      attempt.checked=batch.total;
      attempt.cardEvidence={status:'ready',computedAt:evidence.computedAt,disclosures:evidence.disclosures,limitUpSections:evidence.ladder.sections.length,eventStockCount:Object.keys(evidence.eventsByCode).length};
    }catch(error){
      signal?.throwIfAborted();
      attempt.cardEvidence={status:'failed',reason:error.message};
    }
    const current=await readStoredJson(join(dir,'current.json'));if(!same(current,batch))throw Error('Workbench source generation changed during production');
    signal?.throwIfAborted();await save(join(root,'current.json'),{schema,decisionContextVersion:contextVersion,...Object.fromEntries(['generation','sourceId','day','asOf'].map(key=>[key,batch[key]]))});
    await progress({status:'complete',stage:'published',finishedAt:stamp(now)});return {attempt};
  }catch(error){await progress({status:'failed',finishedAt:stamp(now),error:error.message});return {attempt};}
}
