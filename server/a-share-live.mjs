import {mkdir,open,rename,unlink,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {promisify} from 'node:util';
import {gzip} from 'node:zlib';
import {parseTencentQuotes,sourceId} from './a-share-intraday-preselection.mjs';
import {createGuard,openStore} from './a-share-daily.mjs';
import {withWorkerLock} from './a-share-retention.mjs';

const require=createRequire(import.meta.url),compress=promisify(gzip);
export const liveSchema='books.a-share.live.v1',liveDirectory='live-market-v1';
export const liveArchiveSchema='books.a-share.live-archive.v1',liveMaxAge=8*60_000;
const statuses=new Set(['waiting','ready','partial','unavailable','restricted','closed','reserved','stale']);
const codePattern=/^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
const datePattern=/^\d{4}-\d{2}-\d{2}$/;
const generationPattern=/^\d{4}-\d{2}-\d{2}-\d{1,60}$/;
const binding=['generation','sourceId','day','asOf'];
const positive=value=>Number.isFinite(value)&&value>0;
const amount=value=>Number.isSafeInteger(value)&&value>0;
const stamp=value=>new Date(value).toISOString();
const marketDay=value=>typeof value==='string'&&datePattern.test(value)&&Number.isFinite(Date.parse(value))&&stamp(Date.parse(value)).slice(0,10)===value;
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&stamp(Date.parse(value))===value;
const base=(status,attemptAt=null,snapshot=null)=>({schema:liveSchema,status,attemptAt,snapshot});

function calendarFor(siteDir){return require(join(siteDir||process.env.BOOKS_SITE_DIR||'/opt/books/site','market-calendar.js'));}

function captureWindow(calendar,time){
  const local=calendar.clock('CN',time);
  if(!local||!calendar.session('CN',local.date)?.verified)return 'unavailable';
  if(!calendar.inSession('CN',local))return 'closed';
  if(local.time>='135500'&&local.time<='141000')return 'reserved';
  return 'open';
}

function validateSnapshot(value,now){
  if(!value||!marketDay(value.day)||!marketDay(value.basisDay)||value.basisDay>=value.day||
     !generationPattern.test(value.generation||'')||!value.generation.startsWith(value.basisDay+'-')||
     value.sourceId!==sourceId||!iso(value.capturedAt)||Date.parse(value.capturedAt)>now||
     !Number.isSafeInteger(value.total)||value.total<1||value.total>16384||!Number.isSafeInteger(value.requested)||
     value.requested!==Math.min(value.total,1000)||!Array.isArray(value.quotes)||!value.quotes.length||value.quotes.length>value.requested)throw Error('invalid live snapshot');
  const seen=new Set(),quotes=[];
  const openAt=Date.parse(value.day+'T09:30:00+08:00'),lunchAt=Date.parse(value.day+'T11:30:00+08:00');
  const resumeAt=Date.parse(value.day+'T13:00:00+08:00'),closeAt=Date.parse(value.day+'T15:00:00+08:00');
  for(const quote of value.quotes){
    const sourceAtMs=Date.parse(quote?.sourceAt);
    if(!quote||!codePattern.test(quote.code)||seen.has(quote.code)||!positive(quote.price)||!positive(quote.prevClose)||
       !Number.isFinite(quote.changePercent)||Math.abs(quote.changePercent-(quote.price/quote.prevClose-1)*100)>1e-9||
       quote.amountWan!==null&&!amount(quote.amountWan)||!iso(quote.sourceAt)||
       sourceAtMs>Date.parse(value.capturedAt)||sourceAtMs<openAt||sourceAtMs>=lunchAt&&sourceAtMs<resumeAt||sourceAtMs>=closeAt)throw Error('invalid live quote');
    seen.add(quote.code);
    const {code,price,prevClose,changePercent,amountWan,sourceAt}=quote;
    quotes.push({code,price,prevClose,changePercent,amountWan,sourceAt});
  }
  const {day,basisDay,generation,capturedAt,total,requested}=value;
  return {day,basisDay,generation,sourceId,capturedAt,total,requested,quotes};
}

async function readLatest(dir,now){
  try{
    const handle=await open(join(dir,liveDirectory,'latest.json'),'r');
    let value;
    try{
      const stat=await handle.stat();if(!stat.isFile()||stat.size>512*1024)throw Error('invalid live file');
      value=JSON.parse(await handle.readFile('utf8'));
    }finally{await handle.close();}
    if(value.schema!==liveSchema||!statuses.has(value.status)||!iso(value.attemptAt)||Date.parse(value.attemptAt)>now)throw Error('invalid live state');
    const snapshot=value.snapshot===null?null:validateSnapshot(value.snapshot,now);
    if(['ready','partial'].includes(value.status)&&!snapshot)throw Error('missing live success');
    return base(value.status,value.attemptAt,snapshot);
  }catch(error){return base(error.code==='ENOENT'?'waiting':'unavailable');}
}

/** The public reader never runs source requests or reads private replay context. */
export async function readLiveSnapshot({dir,siteDir,now=Date.now(),calendar}={}){
  const state=await readLatest(dir,now);
  try{
    calendar||=calendarFor(siteDir);
    const window=captureWindow(calendar,now),snapshot=state.snapshot,current=calendar.clock('CN',now);
    if(window!=='open')return {...state,status:window};
    if(snapshot&&(snapshot.day!==current.date||now-Date.parse(snapshot.capturedAt)>liveMaxAge)&&
       ['ready','partial','closed','reserved'].includes(state.status))return {...state,status:'stale'};
    if(['closed','reserved'].includes(state.status))return {...state,status:snapshot?'stale':'waiting'};
    return state;
  }catch{return {...state,status:'unavailable'};}
}

async function atomic(path,content){
  const temporary=path+'.'+process.pid+'.tmp';
  await writeFile(temporary,content,{flag:'wx',mode:0o640});
  try{await rename(temporary,path);}finally{await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

function keepCondition(conditions,row,close,time,computedAt=null){
  const {code,reference,familyId,setupId}=row,records=conditions[code]||[];
  const known=[row.conditionKnownAfter,row.actualDiscoveryAt,...(row.firstSeenAt==null?[]:[row.firstSeenAt]),...(computedAt===null?[]:[computedAt])];
  const knownAt=Math.max(...known.map(value=>Date.parse(value))),activeUntil=Date.parse(row.activeUntil);
  if(records.length>=8||!Number.isFinite(knownAt)||knownAt>time||!Number.isFinite(activeUntil)||
     typeof familyId!=='string'||!familyId||familyId.length>80||typeof setupId!=='string'||!setupId||setupId.length>160||
     !positive(close)||!positive(reference?.trigger)||!positive(reference?.invalidation)||reference.trigger<=reference.invalidation)return;
  records.push({familyId,setupId,close,trigger:reference.trigger,invalidation:reference.invalidation,knownAt:stamp(knownAt),activeUntil:stamp(activeUntil)});
  conditions[code]=records;
}

function candidateScope(batch,a14,day,time){
  if(!batch||batch.completed!==true||batch.datasetBound!==true||!marketDay(batch.day)||batch.day>=day||
     !generationPattern.test(batch.generation||'')||!batch.generation.startsWith(batch.day+'-')||
     !Array.isArray(batch.current)||batch.current.length>16384)return null;
  const codes=new Set(),conditions={};
  for(const row of batch.current){
    const {code,reference}=row;
    if(row.phase!=='close'||!binding.every(key=>row[key]===batch[key])||!codePattern.test(code))continue;
    codes.add(code);
    if(codes.size<=1000||Object.hasOwn(conditions,code))keepCondition(conditions,row,reference?.close,time);
  }
  const requested=new Set([...codes].slice(0,1000));
  if(a14?.completed===true&&a14.datasetBound===true&&a14.day===day&&a14.sourceId===sourceId&&
     a14.historyGeneration===batch.generation&&a14.historySourceId===batch.sourceId&&iso(a14.computedAt)&&
     Array.isArray(a14.current)&&a14.current.length<=20){
    for(const row of a14.current){
      if(row.phase!=='a14'||!requested.has(row.code)||row.day!==day||row.generation!==a14.generation||row.sourceId!==sourceId||
         row.basisDay!==batch.day||row.historyGeneration!==batch.generation||row.historySourceId!==batch.sourceId||Date.parse(row.activeUntil)<=time)continue;
      keepCondition(conditions,row,row.basisClose,time,a14.computedAt);
    }
  }
  return {codes:[...requested],total:codes.size,conditions};
}

async function quotePayload(response){
  if(!response.ok||!response.body)throw Error('quote unavailable');
  const chunks=[];let size=0;
  for await(const chunk of response.body){
    size+=chunk.byteLength;if(size>256*1024)throw Error('quote payload too large');chunks.push(chunk);
  }
  return new TextDecoder('gb18030',{fatal:true}).decode(Buffer.concat(chunks,size));
}

export async function collectLive({dir,siteDir,fetch=globalThis.fetch,now=Date.now,calendar,wait,signal,readDesk}={}){
  calendar||=calendarFor(siteDir);
  await mkdir(dir,{recursive:true});
  return withWorkerLock(dir,async()=>{
    const directory=join(dir,liveDirectory),started=now(),attemptAt=stamp(started),day=calendar.clock('CN',started)?.date;
    const previous=await readLatest(dir,started);
    await mkdir(directory,{recursive:true});
    async function publish(status,snapshot=previous.snapshot){
      const value=base(status,attemptAt,snapshot);
      await atomic(join(directory,'latest.json'),JSON.stringify(value));
      return value;
    }
    const window=captureWindow(calendar,started);
    if(window!=='open')return publish(window);
    let db;
    try{
      const read=readDesk||(await import('./a-share-desk.mjs')).readStockDesk;
      const desk=await read({dir,now:started}),batch=desk.close?.data,scope=candidateScope(batch,desk.a14?.data,day,started);
      if(!scope?.codes.length)return publish('waiting');
      db=openStore(join(dir,'collector.sqlite'));
      const guarded=createGuard({db,now,wait,sourceId,interval:6500,signal,fetch:(url,options)=>{
        if(calendar.clock('CN',now())?.date!==day||captureWindow(calendar,now())!=='open')throw Error('capture window ended');
        return fetch(url,options);
      }});
      const quotes=[],ranges={},conditions={};
      const past=new Map((previous.snapshot?.day===day&&previous.snapshot?.generation===batch.generation?previous.snapshot.quotes:[]).map(quote=>[quote.code,quote.sourceAt]));
      for(let offset=0;offset<scope.codes.length;offset+=50){
        signal?.throwIfAborted();
        const symbols=scope.codes.slice(offset,offset+50).map(code=>(code.endsWith('.SH')?'sh':'sz')+code.slice(0,6));
        const response=await guarded('https://qt.gtimg.cn/q='+symbols.join(','),{method:'GET'});
        const source=parseTencentQuotes(await quotePayload(response),symbols),fetchedAt=now();
        for(const value of source.values()){
          const sourceTime=Date.parse(value.sourceAt),local=calendar.clock('CN',sourceTime),prior=past.get(value.code);
          if(!value.sourceAt.startsWith(day+'T')||local?.date!==day||!calendar.inSession('CN',local)||sourceTime>fetchedAt||fetchedAt-sourceTime>120_000||prior&&sourceTime<=Date.parse(prior))continue;
          const {code,price,prevClose,open,high,low,quoteAmountWan}=value,changePercent=(price/prevClose-1)*100;
          if(!Number.isFinite(changePercent))continue;
          quotes.push({code,price,prevClose,changePercent,amountWan:amount(quoteAmountWan)?quoteAmountWan:null,sourceAt:stamp(sourceTime)});
          ranges[code]={open,high,low};
          if(scope.conditions[code]?.length)conditions[code]=scope.conditions[code];
        }
      }
      if(!quotes.length)return publish(previous.snapshot?'stale':'unavailable');
      const captured=now(),snapshot=validateSnapshot({day,basisDay:batch.day,generation:batch.generation,sourceId,capturedAt:stamp(captured),total:scope.total,requested:scope.codes.length,quotes},captured);
      const dayPath=join(directory,'days',day);
      await mkdir(dayPath,{recursive:true});
      signal?.throwIfAborted();
      await atomic(join(dayPath,captured+'.json.gz'),await compress(JSON.stringify({schema:liveArchiveSchema,snapshot,basisSourceId:batch.sourceId,basisAsOf:batch.asOf,conditions,ranges})));
      return publish(quotes.length===scope.codes.length?'ready':'partial',snapshot);
    }catch(error){
      if(signal?.aborted)throw error;
      const held=db?.prepare('SELECT value FROM settings WHERE key=?').get('source-hold:'+sourceId);
      return publish(held?'restricted':'unavailable');
    }finally{db?.close();}
  });
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const dir=process.env.BOOKS_A_SHARE_DIR||'/var/lib/books/a-share-daily';
  const controller=new AbortController();
  for(const event of ['SIGTERM','SIGINT'])process.once(event,()=>controller.abort());
  collectLive({dir,signal:controller.signal}).then(({status,snapshot})=>{
    console.log(JSON.stringify({status,day:snapshot?.day??null,requested:snapshot?.requested??0,returned:snapshot?.quotes.length??0}));
    if(status==='unavailable')process.exitCode=1;
  }).catch(()=>{console.error('盘中报价任务未能保存状态。');process.exitCode=1;});
}
