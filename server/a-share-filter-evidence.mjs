import {mkdir,open,rename,unlink,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {withWorkerLock} from './a-share-retention.mjs';

export const filterEvidenceSchema='books.a-share.filter-evidence.v1';
const sectorUrl='https://raw.githubusercontent.com/wenyuanw/a-share-heatmap/main/src/lib/data/market-heatmap-fallback.json';
const financeUrl='https://datacenter-web.eastmoney.com/api/data/v1/get';
const marketCodes={SH:'069001001001',SZ:'069001002001'};
const binding=['day','generation','sourceId','asOf'];
const codePattern=/^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
const maxCandidates=1000,pageSize=50,cacheBytes=512*1024;
const stamp=time=>new Date(time).toISOString();
const marketDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&stamp(Date.parse(value)).slice(0,10)===value;
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&stamp(Date.parse(value))===value;
const same=(a,b)=>binding.every(key=>a?.[key]===b?.[key]);
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const sectorName=value=>typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=64&&value!=='未分类'&&!/[\x00-\x1f\x7f]/.test(value);
const finiteOrNull=value=>value===null||Number.isFinite(value);
const directory='filter-evidence-v1';
const envelope=(status,snapshot=null)=>({schema:filterEvidenceSchema,status,snapshot});

function latestPeriodBefore(day){
  const date=new Date(day+'T00:00:00Z');
  return stamp(Date.UTC(date.getUTCFullYear(),Math.floor(date.getUTCMonth()/3)*3,0)).slice(0,10);
}

async function localJson(path,maximum=cacheBytes){
  const handle=await open(path,'r');
  try{
    const info=await handle.stat();
    if(!info.isFile()||info.size>maximum)throw Error('invalid evidence file');
    return JSON.parse(await handle.readFile('utf8'));
  }finally{await handle.close();}
}

async function currentBatch(dir,now){
  const batch=await localJson(join(dir,'stock-desk-v1','current.json'),16*1024);
  const asOf=Date.parse(batch?.asOf);
  if(batch?.schema!=='books.a-share.desk.v1'||!marketDay(batch.day)||
     !/^\d{4}-\d{2}-\d{2}-\d{1,60}$/.test(batch.generation||'')||!batch.generation.startsWith(batch.day+'-')||
     typeof batch.sourceId!=='string'||!batch.sourceId||!Number.isFinite(asOf)||
     asOf<Date.parse(batch.day+'T15:00:00+08:00')||asOf>now)throw Error('invalid close pointer');
  return batch;
}

const evidencePath=(dir,batch)=>join(dir,directory,batch.generation+'.json');

function validatedEvidence(value,batch,now){
  if(value?.schema!==filterEvidenceSchema||!same(value,batch)||!Number.isSafeInteger(value.total)||value.total<1||value.total>16384||
     !iso(value.attemptAt)||Date.parse(value.attemptAt)>now||Date.parse(value.attemptAt)<Date.parse(batch.asOf)||
     !['ready','partial','unavailable'].includes(value.sectorStatus)||!['ready','partial','unavailable'].includes(value.financeStatus))throw Error('invalid evidence binding');
  const {sector,finance}=value;
  for(const source of [sector,finance]){
    if(source===null)continue;
    if(!object(source?.byCode)||!iso(source.readAt)||source.readAt>value.attemptAt||Date.parse(source.readAt)<Date.parse(batch.asOf))throw Error('invalid evidence time');
    const entries=Object.entries(source.byCode);
    if(!entries.length||entries.length>Math.min(value.total,maxCandidates)||entries.some(([code])=>!codePattern.test(code)))throw Error('invalid evidence count');
  }
  if(sector&&(!iso(sector.asOf)||sector.asOf>sector.readAt||Object.values(sector.byCode).some(name=>!sectorName(name))))throw Error('invalid sector evidence');
  if(finance&&(finance.period!==latestPeriodBefore(batch.day)||Object.values(finance.byCode).some(row=>
    !marketDay(row?.announcedDay)||!marketDay(row?.revisedDay)||row.announcedDay<finance.period||row.revisedDay<row.announcedDay||row.revisedDay>=batch.day||
    !finiteOrNull(row.roe)||!finiteOrNull(row.profitWan)||(row.roe===null&&row.profitWan===null))))throw Error('invalid financial evidence');
  return value;
}

async function loadEvidence(dir,batch,now){
  return validatedEvidence(await localJson(evidencePath(dir,batch)),batch,now);
}

function present(value){
  const {day:basisDay,generation,sector,finance,total,sectorStatus,financeStatus,attemptAt}=value;
  if(!sector&&!finance)return envelope('unavailable');
  const sectorRows=sector?.byCode||{},financeRows=finance?.byCode||{},byCode={};
  for(const code of new Set([...Object.keys(sectorRows),...Object.keys(financeRows)])){
    const row=financeRows[code];
    byCode[code]={sector:sectorRows[code]??null,roe:row?.roe??null,profitWan:row?.profitWan??null,announcedDay:row?.announcedDay??null};
  }
  const readAt=[sector?.readAt,finance?.readAt].filter(Boolean).sort().at(-1);
  const status=sectorStatus==='ready'&&financeStatus==='ready'?'ready':'partial';
  return envelope(status,{basisDay,generation,readAt,attemptAt,sectorAt:sector?.asOf??null,sectorReadAt:sector?.readAt??null,
    financePeriod:finance?.period??null,financeReadAt:finance?.readAt??null,total,sectorCount:Object.keys(sectorRows).length,
    financeCount:Object.keys(financeRows).length,sectorStatus,financeStatus,byCode});
}

/** This reader only inspects the current presentation pointer and its cached evidence. */
export async function readFilterEvidence({dir,now=Date.now()}={}){
  try{
    const batch=await currentBatch(dir,now);
    return present(await loadEvidence(dir,batch,now));
  }catch(error){return envelope(error.code==='ENOENT'?'waiting':'unavailable');}
}

async function externalJson(fetch,url,limit,signal){
  const deadline=AbortSignal.timeout(8_000);
  const response=await fetch(url,{redirect:'error',credentials:'omit',signal:signal?AbortSignal.any([signal,deadline]):deadline,headers:{accept:'application/json'}});
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>limit){
    await response.body?.cancel();
    throw Error('source unavailable');
  }
  const chunks=[];
  let length=0;
  for await(const chunk of response.body){
    length+=chunk.byteLength;
    if(length>limit)throw Error('source body too large');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,length)));
}

async function collectSectors({codes,fetch,now,signal}){
  const raw=await externalJson(fetch,sectorUrl,2*1024*1024,signal);
  const sourceAt=Date.parse(raw?.updatedAt),readAt=now();
  if(typeof raw?.updatedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(raw.updatedAt)||
     !marketDay(raw.updatedAt.slice(0,10))||!Number.isFinite(sourceAt)||sourceAt>readAt||
     !Array.isArray(raw.stocks)||raw.stockCount!==raw.stocks.length||raw.stocks.length>20000)throw Error('invalid sector source');
  const scope=new Set(codes),seen=new Set(),byCode={};
  for(const stock of raw.stocks){
    const code=stock?.code,sector=typeof stock?.boardName==='string'?stock.boardName.trim():null;
    if(!scope.has(code)||stock.exchange!==code.slice(-2)||!sectorName(sector))continue;
    if(seen.has(code))delete byCode[code];
    else byCode[code]=sector;
    seen.add(code);
  }
  return Object.keys(byCode).length?{asOf:stamp(sourceAt),readAt:stamp(readAt),byCode}:null;
}

function sourceDay(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:[ T]00:00:00)?$/.test(value))return null;
  const day=value.slice(0,10);
  return marketDay(day)?day:null;
}

async function collectFinance({codes,cutoff,fetch,now,signal,wait}){
  const period=latestPeriodBefore(cutoff),byCode={};
  let readAt=null;
  for(let start=0;start<codes.length;start+=pageSize){
    signal?.throwIfAborted();
    if(start)await wait(500,undefined,{signal});
    const page=codes.slice(start,start+pageSize),scope=new Map(page.map(code=>[code.slice(0,6),code]));
    const filter=`(REPORTDATE='${period}')(SECURITY_CODE in (${[...scope.keys()].map(code=>'"'+code+'"').join(',')}))`;
    const query=new URLSearchParams({reportName:'RPT_LICO_FN_CPD',columns:'ALL',filter,pageNumber:'1',pageSize:String(pageSize),source:'WEB',client:'WEB'});
    let rows;
    try{
      const response=await externalJson(fetch,financeUrl+'?'+query,512*1024,signal);
      rows=response?.result?.data;
      if(response?.success!==true||!Array.isArray(rows)||rows.length>pageSize)break;
    }catch(error){if(signal?.aborted)throw error;break;}
    const seen=new Set();
    for(const row of rows){
      const code=scope.get(row?.SECURITY_CODE);
      if(!code||row.TRADE_MARKET_CODE!==marketCodes[code.slice(-2)]||sourceDay(row.REPORTDATE)!==period)continue;
      const announcedDay=sourceDay(row.NOTICE_DATE),revisedDay=sourceDay(row.UPDATE_DATE);
      if(!announcedDay||!revisedDay||announcedDay<period||revisedDay<announcedDay||revisedDay>=cutoff)continue;
      const roe=Number.isFinite(row.WEIGHTAVG_ROE)?row.WEIGHTAVG_ROE:null;
      const profitWan=Number.isFinite(row.PARENT_NETPROFIT)?row.PARENT_NETPROFIT/10000:null;
      if(roe===null&&profitWan===null)continue;
      if(seen.has(code))delete byCode[code];
      else byCode[code]={roe,profitWan,announcedDay,revisedDay};
      seen.add(code);
    }
    readAt=stamp(now());
  }
  return Object.keys(byCode).length?{period,readAt,byCode}:null;
}

function keepCovered(previous,next,stillVerified){
  if(!next)return previous;
  if(!previous||Object.keys(previous.byCode).every(code=>Object.hasOwn(next.byCode,code)&&stillVerified(code)))return next;
  return previous;
}

async function saveEvidence(path,value){
  const temporary=path+'.'+process.pid+'.tmp';
  await writeFile(temporary,JSON.stringify(value),{flag:'wx',mode:0o640});
  try{await rename(temporary,path);}
  finally{await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

export async function collectFilterEvidence({dir,now=Date.now,fetch=globalThis.fetch,signal,wait=pause,readDesk}={}){
  const lockDir=join(dir,directory);
  await mkdir(lockDir,{recursive:true});
  return withWorkerLock(lockDir,async()=>{
    const started=now();
    let batch;
    try{batch=await currentBatch(dir,started);}
    catch(error){return envelope(error.code==='ENOENT'?'waiting':'unavailable');}
    const read=readDesk||(await import('./a-share-desk.mjs')).readStockDesk;
    const published=(await read({dir,now:started})).close?.data;
    if(!same(batch,published)||published?.completed!==true||published.datasetBound!==true||!Array.isArray(published.current)||published.current.length>16384)return envelope('waiting');
    const verified=[...new Set(published.current.filter(row=>row?.phase==='close'&&same(row,batch)&&typeof row.code==='string'&&codePattern.test(row.code)).map(row=>row.code))];
    if(!verified.length)return envelope('waiting');
    const codes=verified.slice(0,maxCandidates);
    const previous=await loadEvidence(dir,batch,started).catch(()=>null);
    const [sectorResult,financeResult]=await Promise.allSettled([
      collectSectors({codes,fetch,now,signal}),collectFinance({codes,cutoff:batch.day,fetch,now,signal,wait})
    ]);
    signal?.throwIfAborted();
    const incomingSector=sectorResult.value??null,incomingFinance=financeResult.value??null;
    const priorSector=previous?.sector??null,priorFinance=previous?.finance??null;
    const sector=keepCovered(priorSector,incomingSector,()=>incomingSector.asOf>=priorSector.asOf);
    const finance=keepCovered(priorFinance,incomingFinance,code=>{
      const next=incomingFinance.byCode[code],old=priorFinance.byCode[code];
      return next.revisedDay>=old.revisedDay&&(old.roe===null||next.roe!==null)&&(old.profitWan===null||next.profitWan!==null);
    });
    const sectorStatus=incomingSector?(sector===incomingSector&&Object.keys(sector.byCode).length===verified.length?'ready':'partial'):'unavailable';
    const financeCount=Object.values(incomingFinance?.byCode||{}).filter(row=>row.roe!==null&&row.profitWan!==null).length;
    const financeStatus=incomingFinance?(finance===incomingFinance&&financeCount===verified.length?'ready':'partial'):'unavailable';
    const finished=now();
    try{if(!same(batch,await currentBatch(dir,finished)))return envelope('waiting');}
    catch(error){return envelope(error.code==='ENOENT'?'waiting':'unavailable');}
    const value={schema:filterEvidenceSchema,...Object.fromEntries(binding.map(key=>[key,batch[key]])),total:verified.length,
      attemptAt:stamp(finished),sectorStatus,financeStatus,sector,finance};
    validatedEvidence(value,batch,finished);
    await saveEvidence(evidencePath(dir,batch),value);
    return present(value);
  });
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const dir=process.env.BOOKS_A_SHARE_DIR||'/var/lib/books/a-share-daily';
  const controller=new AbortController();
  for(const event of ['SIGTERM','SIGINT'])process.once(event,()=>controller.abort());
  collectFilterEvidence({dir,signal:controller.signal}).then(({status,snapshot})=>{
    console.log(JSON.stringify({status,day:snapshot?.basisDay??null,total:snapshot?.total??null,
      sectorCount:snapshot?.sectorCount??null,financeCount:snapshot?.financeCount??null}));
    if(status==='unavailable')process.exitCode=1;
  }).catch(()=>{console.error('板块与财务筛选任务未能保存证据。');process.exitCode=1;});
}
