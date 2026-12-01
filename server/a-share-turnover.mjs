import {open,rename,unlink,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readStoredJson,withWorkerLock} from './a-share-retention.mjs';
import {createTickflowSource,sourceId} from './a-share-tickflow.mjs';

const schema='books.a-share.candidate-turnover.v1';
const keys=['generation','sourceId','day','asOf'];
const same=(a,b)=>keys.every(key=>a?.[key]===b?.[key]);
const codePattern=/^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
const file=(dir,generation)=>join(dir,'generations',generation,'candidate-turnover-v1.json');
const marker=dir=>join(dir,'stock-desk-v1','current.json');
const marketDay=day=>/^\d{4}-\d{2}-\d{2}$/.test(day||'')&&Number.isFinite(Date.parse(day+'T00:00:00Z'))&&new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
const amountValid=value=>Number.isSafeInteger(value)&&value>0;

function validBatch(batch,now){
  const asOf=Date.parse(batch?.asOf);
  return batch?.sourceId===sourceId&&marketDay(batch.day)&&/^\d{4}-\d{2}-\d{2}-\d{1,60}$/.test(batch.generation||'')&&
    batch.generation.startsWith(batch.day+'-')&&Number.isFinite(asOf)&&asOf>=Date.parse(batch.day+'T15:00:00+08:00')&&asOf<=now;
}

export async function readCandidateTurnover({dir,batch,now=Date.now()}){
  if(!validBatch(batch,now))return null;
  try{
    const handle=await open(file(dir,batch.generation),'r');
    let value;
    try{
      const info=await handle.stat();
      if(!info.isFile()||info.size>512*1024)return null;
      value=JSON.parse(await handle.readFile('utf8'));
    }finally{await handle.close();}
    const {byCode,readAt}=value,readTime=Date.parse(readAt);
    if(value.schema!==schema||!same(value,batch)||typeof readAt!=='string'||!Number.isFinite(readTime)||new Date(readTime).toISOString()!==readAt||readTime<Date.parse(batch.asOf)||readTime>now||
      !byCode||typeof byCode!=='object'||Array.isArray(byCode))return null;
    const items=Object.entries(byCode);
    if(!items.length||items.length>4096||items.some(([code,amount])=>!codePattern.test(code)||!amountValid(amount)))return null;
    return {byCode,readAt};
  }catch{return null;}
}

/** Collect only candidate amounts for the current published close; never rewrite its frozen artifacts. */
export async function backfillCandidateTurnover({dir,fetch=globalThis.fetch,now=Date.now,wait,signal,readDesk}={}){
  return withWorkerLock(dir,async()=>{
    const read=readDesk||(await import('./a-share-desk.mjs')).readStockDesk;
    const batch=(await read({dir,now:now()})).close?.data;
    if(!validBatch(batch,now())||batch.completed!==true||batch.datasetBound!==true||!Array.isArray(batch.current)||batch.current.length>16384||
       !same(await readStoredJson(marker(dir)),batch))throw Error('没有可核对的已发布收盘候选批次。');
    const existing=await readCandidateTurnover({dir,batch,now:now()});
    if(existing)return {status:'already_collected',generation:batch.generation,matched:Object.keys(existing.byCode).length,readAt:existing.readAt};
    const closes=new Map();
    for(const row of batch.current){
      const close=row.reference?.close;
      if(!same(row,batch)||row.phase!=='close'||!codePattern.test(row.code)||!Number.isFinite(close)||close<=0)continue;
      if(!closes.has(row.code))closes.set(row.code,close);
      else if(closes.get(row.code)!==close)closes.set(row.code,null);
    }
    const stocks=[...closes].filter(([,close])=>close!==null).map(([code])=>({code}));
    if(stocks.length>4096)throw Error('收盘候选代码超出允许范围。');
    const byCode={};
    if(stocks.length){
      const {createGuard,openStore}=await import('./a-share-daily.mjs');
      const db=openStore(join(dir,'collector.sqlite'));
      try{
        const guarded=createGuard({db,fetch,sourceId,now,wait,signal});
        const api=createTickflowSource({fetch:guarded,now});
        for(let offset=0;offset<stocks.length;offset+=50){
          const result=await api.sessionTurnoverBatch(stocks.slice(offset,offset+50),batch.day);
          for(const [code,value] of result)if(value.close===closes.get(code))byCode[code]=value.amountWan;
        }
      }finally{db.close();}
    }
    if(!same(await readStoredJson(marker(dir)),batch))throw Error('成交额回填期间已有更新批次发布。');
    signal?.throwIfAborted();
    const matched=Object.keys(byCode).length,readAt=matched?new Date(now()).toISOString():null;
    if(matched){
      const path=file(dir,batch.generation),temp=path+'.'+process.pid+'.tmp';
      const value={schema,...Object.fromEntries(keys.map(key=>[key,batch[key]])),readAt,byCode};
      await writeFile(temp,JSON.stringify(value),{flag:'wx',mode:0o640});
      try{await rename(temp,path);}finally{await unlink(temp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
    }
    return {status:matched?'published':'no_verified_match',generation:batch.generation,matched,total:stocks.length,readAt};
  });
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const dir=resolve(process.argv[2]||process.env.BOOKS_A_SHARE_DIR||'/var/lib/books/a-share-daily');
  const controller=new AbortController();
  for(const event of ['SIGTERM','SIGINT'])process.once(event,()=>controller.abort(Error('成交额回填已停止。')));
  backfillCandidateTurnover({dir,signal:controller.signal}).then(value=>console.log(JSON.stringify(value))).catch(error=>{
    console.error(error.message);process.exitCode=1;
  });
}
