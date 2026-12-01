import {open,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {isDeepStrictEqual,promisify} from 'node:util';
import {gunzip} from 'node:zlib';
import {liveArchiveSchema,liveDirectory} from './a-share-live.mjs';
import {directoryName as a14Directory} from './a-share-intraday-preselection.mjs';

const require=createRequire(import.meta.url),unzip=promisify(gunzip);
export const replaySchema='books.a-share.replay.v1';
const sourceId='tencent-public-stock-quotes-v1',buyCostRate=.0015,sellCostRate=.0015;
const datePattern=/^\d{4}-\d{2}-\d{2}$/,codePattern=/^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
const maxFiles=72,maxEventRows=360,maxTrades=80,maxFileBytes=1024*1024,maxPayloadBytes=6*1024*1024,maxReadBytes=48*1024*1024;
const stamp=ms=>new Date(ms).toISOString(),positive=value=>Number.isFinite(value)&&value>0;
const validDay=day=>typeof day==='string'&&datePattern.test(day)&&Number.isFinite(Date.parse(day))&&stamp(Date.parse(day)).slice(0,10)===day;
const canonical=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&stamp(Date.parse(value))===value;
const beijing=(day,clock)=>Date.parse(day+'T'+clock+'+08:00');
const method={
  sampling:'只回看实际归档的盘中快照，连续采样通常间隔约五分钟。14:00 冻结快照独立展示，仅证明该时点观察。无法确认快照间的精确触发时刻或成交。',
  break:'先看到未超过观察价、后来看到高于观察价时才记一次快照间穿越；首个样本已在上方时单列。仅使用当时已知、前收一致的条件。',
  assumedThreshold:'模拟可继续使用上一交易日收盘批次中、本日开盘前已知的观察位。原条件到期时间照实保留。',
  entry:'只做多。观察到穿越后，用该股下一次留档报价估算买入。开盘与该报价均不可高于观察价 2%，且保守排除无累计成交额、单一价位或接近普通主板涨跌幅边界的样本。',
  exit:'不做日内卖出。用下一已核验交易日开盘十分钟内的首个可用归档报价估算卖出。次日昨收须与当日冻结收盘价一致。缺少报价或基准时保持待核。次日结果与所选回看时点的判断分开展示。',
  costs:'模拟双边成本各 0.15%，按买入加成本、卖出减成本计算；不表示券商实际费用或可成交。'
};

function empty(day,code,until,simulate){
  return {schema:replaySchema,availableDays:[],day,code,until,status:'not_collected',
    coverage:{snapshots:0,continuousSnapshots:0,a14Snapshots:0,a14Targets:0,a14Observed:0,observed:0,targets:0,marketTargets:0,marketTotal:0,from:null,to:null,rejected:0},events:[],
    simulation:{enabled:simulate,status:simulate?'no_eligible_entry':'disabled',buyCostRate,sellCostRate,totalTrades:0,trades:[]},method};
}

async function directoryEntries(path){
  try{return await readdir(path,{withFileTypes:true});}
  catch(error){if(error.code==='ENOENT')return [];throw error;}
}

async function captureFiles(root,day,calendar,now){
  const files=await directoryEntries(join(root,day));
  return files.flatMap(entry=>{
    const name=entry.name,match=/^(\d{13})\.json\.gz$/.exec(name),time=match?Number(match[1]):NaN;
    return entry.isFile()&&Number.isSafeInteger(time)&&time<=now&&calendar.clock('CN',time)?.date===day?[{name,time}]:[];
  }).sort((a,b)=>a.time-b.time);
}

async function archiveBody(path,compressed=true,limit=maxFileBytes,outputLimit=maxPayloadBytes){
  const handle=await open(path,'r');
  try{
    const info=await handle.stat();if(!info.isFile()||info.size>limit)throw Error('archive bounds');
    const body=await handle.readFile();
    return compressed?await unzip(body,{maxOutputLength:outputLimit}):body;
  }finally{await handle.close();}
}

async function readCapture(path,day,time,calendar){
  const body=await archiveBody(path);
  const value=JSON.parse(body.toString('utf8')),s=value.snapshot;
  if(value.schema!==liveArchiveSchema||s?.day!==day||s.sourceId!==sourceId||!canonical(s.capturedAt)||Date.parse(s.capturedAt)!==time||
     !validDay(s.basisDay)||s.basisDay>=day||!/^\d{4}-\d{2}-\d{2}-\d{1,60}$/.test(s.generation||'')||!s.generation.startsWith(s.basisDay+'-')||
     typeof value.basisSourceId!=='string'||!value.basisSourceId||value.basisSourceId.length>80||!Number.isFinite(Date.parse(value.basisAsOf))||
     calendar.clock('CN',Date.parse(value.basisAsOf))?.date!==s.basisDay||Date.parse(value.basisAsOf)<beijing(s.basisDay,'15:00:00')||Date.parse(value.basisAsOf)>=time||
     !Number.isInteger(s.total)||s.total<1||s.total>16384||s.requested!==Math.min(s.total,1000)||
     !Array.isArray(s.quotes)||!s.quotes.length||s.quotes.length>s.requested)throw Error('archive identity');
  const seen=new Set();
  for(const q of s.quotes){
    const source=Date.parse(q?.sourceAt),local=calendar.clock('CN',source);
    if(!q||!codePattern.test(q.code)||seen.has(q.code)||!positive(q.price)||!positive(q.prevClose)||
       q.amountWan!==null&&(!Number.isSafeInteger(q.amountWan)||q.amountWan<=0)||!canonical(q.sourceAt)||source>time||time-source>360_000||
       local?.date!==day||!calendar.inSession('CN',local))throw Error('archive quote identity');
    seen.add(q.code);
  }
  return {s,conditions:value.conditions,ranges:value.ranges,bytes:body.length,basisSourceId:value.basisSourceId,basisAsOf:value.basisAsOf};
}

async function frozenA14(dir,day,now){
  const path=join(dir,a14Directory,'days',day,'report.json'),limit=512*1024;
  try{
    let body;
    try{body=await archiveBody(path,false,limit);}
    catch(error){if(error.code!=='ENOENT')throw error;body=await archiveBody(path+'.gz',true,limit,limit);}
    if(body.length>limit)return null;
    const report=JSON.parse(body.toString('utf8')),captured=Date.parse(report.computedAt),from=beijing(day,'14:00:00'),to=beijing(day,'14:10:00');
    const basis=report.marketContext?.historyDay,generationTime=Number(report.generation?.slice(11));
    if(report.schema!=='books.a-share.opportunity-workbench.v1'||report.version!=='books.a-share.opportunity-tracking.2026-11-25.v1'||
       report.completed!==true||report.datasetBound!==true||report.phase!=='a14'||report.sourceId!==sourceId||report.day!==day||
       !canonical(report.computedAt)||captured>now||captured<from||captured>to||
       !/^\d{4}-\d{2}-\d{2}-\d{13}$/.test(report.generation||'')||!report.generation.startsWith(day+'-')||generationTime<from||generationTime>captured||
       !validDay(basis)||basis>=day||typeof report.historyGeneration!=='string'||!report.historyGeneration.startsWith(basis+'-')||
       typeof report.historySourceId!=='string'||!report.historySourceId||
       !Array.isArray(report.current)||!Array.isArray(report.missing)||!Array.isArray(report.tracks)||report.tracks.length!==report.current.length||
       report.current.length+report.missing.length>20||report.summary?.shortlistCount!==report.current.length+report.missing.length||
       report.summary.candidateCount!==report.current.length||report.summary.missingCount!==report.missing.length||report.summary.qualifiedCount!==0)return null;
    const seen=new Set(),events=[];
    for(const row of report.current){
      const received=Date.parse(row?.receivedAt),source=Date.parse(row?.quoteSourceAt),known=Date.parse(row?.conditionKnownAfter);
      const {close:price,trigger,invalidation}=row?.reference||{},prevClose=row?.quotePrevClose,active=Date.parse(row?.activeUntil);
      const id=JSON.stringify([row?.sourceId,row?.ruleVersion,row?.familyId,row?.setupId,row?.code,row?.anchorDay]);
      const track=report.tracks.find(item=>item?.id===id);
      if(!row||!codePattern.test(row.code)||seen.has(row.code)||row.id!==id||row.phase!=='a14'||row.day!==day||row.anchorDay!==day||
         row.generation!==report.generation||row.sourceId!==sourceId||row.familyId!=='entry-confirmation-16'||typeof row.setupId!=='string'||!row.setupId||
         row.historyGeneration!==report.historyGeneration||row.historySourceId!==report.historySourceId||row.basisDay!==basis||
         ![source,received,known,active].every(Number.isFinite)||source<from||source>received||received>captured||received-source>120_000||
         Date.parse(row.asOf)!==source||known!==received||Date.parse(row.firstSeenAt)!==received||active!==beijing(day,'15:00:00')||
         ![price,prevClose,trigger,invalidation,row.basisClose].every(positive)||trigger<=invalidation||price<invalidation||price>trigger*1.02||
         Math.abs(prevClose-row.basisClose)>.011||row.qualified!==false||row.actualFillVerified!==false||
         !track||track.firstSeenAt!==row.firstSeenAt||!isDeepStrictEqual(track.original,row)||!isDeepStrictEqual(track.observations,row.observations))return null;
      const state=price>trigger?'first_above':price===trigger?'at_reference':'below';
      const levels={knownAt:stamp(known),activeUntil:stamp(active),familyId:row.familyId,setupId:row.setupId,trigger,invalidation};
      events.push({...event({code:row.code,sourceAt:stamp(source),price,prevClose},{capturedAt:stamp(captured)},levels,state,'as_known'),kind:'a14',receivedAt:stamp(received)});
      seen.add(row.code);
    }
    for(const miss of report.missing){
      if(!miss||!codePattern.test(miss.code)||seen.has(miss.code)||typeof miss.reason!=='string'||!miss.reason||typeof miss.retryable!=='boolean')return null;
      seen.add(miss.code);
    }
    if(Date.parse(report.asOf)!==(events.length?Math.min(...events.map(item=>Date.parse(item.sourceAt))):captured))return null;
    return {captured,events,targets:seen.size};
  }catch{return null;}
}

async function readDay(root,day,files,cutoff,calendar,visit){
  const ordered=files.filter(file=>file.time<=cutoff),summary={snapshots:0,rejected:Math.max(0,ordered.length-maxFiles),targets:0,total:0,partial:false};
  let bytes=0;
  for(const file of ordered.slice(0,maxFiles)){
    if(bytes>=maxReadBytes){summary.rejected++;continue;}
    let view;
    try{view=await readCapture(join(root,day,file.name),day,file.time,calendar);}
    catch{summary.rejected++;continue;}
    bytes+=view.bytes;
    if(bytes>maxReadBytes){summary.rejected++;continue;}
    summary.snapshots++;summary.targets=Math.max(summary.targets,view.s.requested);summary.total=Math.max(summary.total,view.s.total);
    summary.partial||=view.s.quotes.length<view.s.requested||view.s.requested<view.s.total;
    visit(view);
  }
  return summary;
}

/** Find the first captured quote equal to each stock's verified same-day closing limit. */
export async function readObservedLimitTouches({dir,siteDir,day,stocks,now=Date.now()}){
  const byCode={},seen=new Map(),limits=new Map();
  for(const row of stocks){
    if(codePattern.test(row.code)&&positive(row.limitPrice))limits.set(row.code,row.limitPrice);
  }
  const coverage={snapshots:0,rejected:0,eligible:limits.size,observed:0,from:null,to:null};
  if(!limits.size)return {status:'missing_limits',coverage,byCode};
  if(!validDay(day))return {status:'unavailable',coverage,byCode};
  try{
    const calendar=require(join(siteDir||process.env.BOOKS_SITE_DIR||'/opt/books/site','market-calendar.js'));
    if(day>calendar.clock('CN',now)?.date||!calendar.session('CN',day).open)return {status:'not_collected',coverage,byCode};
    const root=join(dir,liveDirectory,'days'),files=await captureFiles(root,day,calendar,now);
    let from=Infinity,to=-Infinity;
    const stats=await readDay(root,day,files,Math.min(now,beijing(day,'15:00:00')),calendar,({s})=>{
      for(const quote of s.quotes){
        const limit=limits.get(quote.code);
        if(limit===undefined)continue;
        const time=Date.parse(quote.sourceAt);
        if(seen.get(quote.code)>=time)continue;
        from=Math.min(from,time);to=Math.max(to,time);
        seen.set(quote.code,time);
        if(quote.price===limit&&!Object.hasOwn(byCode,quote.code)){
          byCode[quote.code]={sourceAt:quote.sourceAt,capturedAt:s.capturedAt};
        }
      }
    });
    coverage.snapshots=stats.snapshots;
    coverage.rejected=stats.rejected;
    coverage.observed=seen.size;
    if(seen.size){coverage.from=stamp(from);coverage.to=stamp(to);}
    const status=stats.snapshots?
      (stats.rejected||stats.partial||seen.size!==stocks.length?'partial':'ready'):
      (stats.rejected?'unavailable':'not_collected');
    return {status,coverage,byCode};
  }catch{return {status:'unavailable',coverage,byCode:{}};}
}

function levels(view,quote){
  const records=view.conditions?.[quote.code];
  if(!Array.isArray(records)||records.length>8)return [];
  return records.filter(c=>c&&typeof c.familyId==='string'&&c.familyId.length>0&&c.familyId.length<=80&&
    typeof c.setupId==='string'&&c.setupId.length>0&&c.setupId.length<=160&&positive(c.close)&&positive(c.trigger)&&positive(c.invalidation)&&
    c.trigger>c.invalidation&&canonical(c.knownAt)&&canonical(c.activeUntil)&&Date.parse(c.knownAt)<=Date.parse(quote.sourceAt));
}

function levelKey(view,c){
  return JSON.stringify([view.s.generation,view.basisSourceId,view.basisAsOf,c.familyId,c.setupId,c.close,c.trigger,c.invalidation,c.knownAt,c.activeUntil]);
}

function usableQuote(q,range){
  if(!Number.isSafeInteger(q.amountWan)||q.amountWan<=0||!range||!positive(range.open)||!positive(range.high)||!positive(range.low)||
     range.high<=range.low||range.high<Math.max(range.open,q.price)||range.low>Math.min(range.open,q.price))return false;
  const cap=Math.round(q.prevClose*110)/100,floor=Math.round(q.prevClose*90)/100;
  return q.price<cap-.011&&q.price>floor+.011;
}

const sample=(q,s)=>({price:q.price,sourceAt:q.sourceAt,capturedAt:s.capturedAt});
function event(q,s,c,state,scope){
  return {code:q.code,state,scope,knownAt:c?.knownAt??null,activeUntil:c?.activeUntil??null,sourceAt:q.sourceAt,capturedAt:s.capturedAt,
    price:q.price,prevClose:q.prevClose,trigger:c?.trigger??null,invalidation:c?.invalidation??null,familyId:c?.familyId??null,setupId:c?.setupId??null};
}

function examine(response,calendar){
  const {code,day,simulation}=response,openAt=beijing(day,'09:30:00'),prior=calendar.previousTradingDate('CN',day);
  const seen=new Map(),states=new Map(),pending=new Map(),trades=new Map();
  let from=Infinity,to=-Infinity,truncated=false;
  function emit(value){if(response.events.length<maxEventRows)response.events.push(value);else truncated=true;}
  function visit(view){
    const {s,ranges}=view;
    for(const q of s.quotes){
      if(code&&q.code!==code)continue;
      const time=Date.parse(q.sourceAt);
      if(seen.has(q.code)&&seen.get(q.code)>=time)continue;
      seen.set(q.code,time);from=Math.min(from,time);to=Math.max(to,time);
      const records=levels(view,q),range=ranges?.[q.code];
      const stored=states.get(q.code)||new Map();states.set(q.code,stored);
      const waiting=pending.get(q.code);
      if(waiting){
        pending.delete(q.code);
        const c=records.find(current=>levelKey(view,current)===waiting.key);
        if(c&&Date.parse(s.capturedAt)>Date.parse(waiting.trigger.capturedAt)&&
           usableQuote(q,range)&&Math.abs(q.prevClose-c.close)<=.011&&q.price>c.trigger&&q.price<=c.trigger*1.02&&
           range.open<=c.trigger*1.02&&range.low>=c.invalidation){
          const scope=Date.parse(s.capturedAt)<Date.parse(c.activeUntil)?waiting.trigger.scope:'assumed_threshold';
          trades.set(q.code,{code:q.code,status:'waiting_next_session',setupId:c.setupId,scope,
            trigger:waiting.trigger,entry:sample(q,s),nextSession:null,exit:null,exitReason:'waiting_opening_quote',grossReturnPercent:null,netReturnPercent:null});
        }
      }
      if(!records.length&&!stored.has('reference')){
        stored.set('reference',true);emit(event(q,s,null,'reference','reference'));
      }
      for(const c of records){
        const key=levelKey(view,c),previous=stored.get(key);
        const active=Date.parse(s.capturedAt)<Date.parse(c.activeUntil),canAssume=simulation.enabled&&s.basisDay===prior&&Date.parse(c.knownAt)<=openAt;
        const scope=active?'as_known':canAssume?'assumed_threshold':'reference';
        if(scope==='reference'||Math.abs(q.prevClose-c.close)>.011){
          const state=scope==='reference'?'reference':'basis_mismatch';
          if(previous?.state!==state)emit(event(q,s,c,state,'reference'));
          stored.set(key,{state,scope,price:null,invalid:previous?.invalid===true});continue;
        }
        if(previous?.invalid)continue;
        const comparableScope=previous?.scope===scope||scope==='assumed_threshold'&&previous?.scope==='as_known';
        let state;
        if(q.price<c.invalidation)state='invalid';
        else if(q.price<c.trigger)state='below';
        else if(q.price===c.trigger)state='at_reference';
        else if(comparableScope&&positive(previous.price)&&previous.price<=c.trigger)state='break';
        else state='first_above';
        const above=['break','first_above'].includes(state);
        const alreadyAbove=comparableScope&&positive(previous.price)&&previous.price>c.trigger;
        if(state==='break'||state==='invalid'||(!above||!alreadyAbove)&&previous?.state!==state){
          const signal=event(q,s,c,state,scope);emit(signal);
          if(state==='break'&&canAssume&&!pending.has(q.code)&&!trades.has(q.code)&&usableQuote(q,range)&&range.low>=c.invalidation){
            pending.set(q.code,{key,trigger:signal});
          }
        }
        stored.set(key,{state,scope,price:q.price,invalid:state==='invalid'});
      }
    }
  }
  function coverage(point){
    for(const quote of point){const time=Date.parse(quote.sourceAt);seen.set(quote.code,time);from=Math.min(from,time);to=Math.max(to,time);}
    return {observed:seen.size,from:Number.isFinite(from)?stamp(from):null,to:Number.isFinite(to)?stamp(to):null};
  }
  return {visit,trades,pending,coverage,truncated:()=>truncated};
}

function nextTradingDay(calendar,day){
  const time=Date.parse(day);
  for(let i=1;i<=14;i++){
    const next=stamp(time+i*86400000).slice(0,10),session=calendar.session('CN',next);
    if(!session.verified)return null;
    if(session.open)return next;
  }
  return null;
}

async function finishSimulation(response,trades,root,calendar,now){
  const model=response.simulation;
  if(!model.enabled||!trades.size)return;
  const next=nextTradingDay(calendar,response.day);
  for(const trade of trades.values())trade.nextSession=next;
  if(next&&next<=calendar.clock('CN',now)?.date){
    const opening=beijing(next,'09:30:00'),window=beijing(next,'09:40:00'),records=await captureFiles(root,next,calendar,now);
    await readDay(root,next,records,Math.min(now,window+120_000),calendar,view=>{
      const {s,ranges}=view;
      for(const q of s.quotes){
        const trade=trades.get(q.code),source=Date.parse(q.sourceAt);
        if(!trade||trade.exit||source<opening||source>=window||!usableQuote(q,ranges?.[q.code]))continue;
        const precedingClose=levels(view,q);
        if(s.basisDay!==response.day||!precedingClose.length||precedingClose.some(c=>Math.abs(q.prevClose-c.close)>.011)){
          trade.exitReason='opening_basis_unverified';continue;
        }
        trade.exit=sample(q,s);trade.status='complete';trade.exitReason=null;
        trade.grossReturnPercent=(q.price/trade.entry.price-1)*100;
        trade.netReturnPercent=(q.price*(1-sellCostRate)/(trade.entry.price*(1+buyCostRate))-1)*100;
      }
    });
  }
  const all=[...trades.values()],completed=all.filter(trade=>trade.status==='complete').length;
  model.status=completed===all.length?'complete':completed?'partial':'waiting_next_session';
  model.totalTrades=all.length;model.trades=all.slice(0,maxTrades);
}

/** Read only actual recorded quotes and their frozen prior-close context. */
export async function readReplay({dir,siteDir,day=null,code=null,until=null,simulate=false,now=Date.now()}={}){
  const cutoff=until??'15:00',response=empty(day,code,cutoff,simulate===true);
  if((day!==null&&!validDay(day))||(code!==null&&!codePattern.test(code))||!/^\d{2}:[0-5]\d$/.test(cutoff)||cutoff<'09:30'||cutoff>'15:00'){
    response.status='invalid_query';return response;
  }
  try{
    const calendar=require(join(siteDir||process.env.BOOKS_SITE_DIR||'/opt/books/site','market-calendar.js'));
    const today=calendar.clock('CN',now)?.date,root=join(dir,liveDirectory,'days'),catalog=new Map();
    const entries=(await Promise.all([directoryEntries(root),directoryEntries(join(dir,a14Directory,'days'))])).flat();
    const dates=[...new Set(entries.filter(entry=>entry.isDirectory()&&validDay(entry.name)&&entry.name<=today&&calendar.session('CN',entry.name).open)
      .map(entry=>entry.name))].sort().reverse().slice(0,35);
    for(const date of dates){
      const [files,a14]=await Promise.all([captureFiles(root,date,calendar,now),frozenA14(dir,date,now)]);
      if(files.length||a14)catalog.set(date,{files,a14});
    }
    response.availableDays=[...catalog.keys()];
    if(day===null)response.day=response.availableDays[0]??null;
    if(!response.day||response.day>today||!calendar.session('CN',response.day).open)return response;
    const cached=catalog.get(response.day),files=cached?.files??await captureFiles(root,response.day,calendar,now);
    const a14=cached?cached.a14:await frozenA14(dir,response.day,now);
    if(!files.length&&!a14)return response;
    const end=Math.min(now,beijing(response.day,cutoff+':59.999')),review=examine(response,calendar);
    const stats=await readDay(root,response.day,files,end,calendar,review.visit);
    const point=a14&&a14.captured<=end?a14:null,events=point?.events.filter(row=>!code||row.code===code)||[];
    const a14Snapshots=Number(Boolean(point)),a14Targets=point?.targets||0,targets=stats.targets||a14Targets;
    const truncated=review.truncated()||response.events.length+events.length>maxEventRows;
    if(events.length){response.events=response.events.slice(0,maxEventRows-events.length);response.events.push(...events);}
    response.coverage={snapshots:stats.snapshots+a14Snapshots,continuousSnapshots:stats.snapshots,a14Snapshots,a14Targets,a14Observed:point?.events.length||0,
      targets:code?Number(Boolean(stats.snapshots||point)):targets,marketTargets:targets,marketTotal:stats.total||a14Targets,rejected:stats.rejected,...review.coverage(events)};
    response.status=stats.snapshots||point?(response.coverage.observed?(stats.rejected||stats.partial||truncated||!stats.snapshots?'partial':'ready'):'no_observations'):
      stats.rejected?'unavailable':'not_collected';
    if(!stats.snapshots&&!point&&stats.rejected&&day===null)response.day=null;
    if(simulate===true&&!review.trades.size&&review.pending.size)response.simulation.status='waiting_next_quote';
    await finishSimulation(response,review.trades,root,calendar,now);
    response.events.sort((a,b)=>a.capturedAt.localeCompare(b.capturedAt)||a.sourceAt.localeCompare(b.sourceAt)||a.code.localeCompare(b.code));
    return response;
  }catch{
    const failed=empty(response.day,code,cutoff,simulate===true);
    failed.availableDays=response.availableDays;failed.status='unavailable';return failed;
  }
}
