import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const DISPLAY_FIELDS=['name','exchange','currency','roi','pnl','mdd','winRate','roiMethod','roiUnavailableReason',
  'mddAsOf','mddFetchedAt','mddStale','winCount','winStart','winEnd','winFetchedAt','winStale','startAt','endAt',
  'positionCheckedAt','performanceAsOf','performanceFetchedAt','performanceStale','stale','evidencePath'];
const SHORT_FIELDS=['name','roi','accountAgeDays','evidencePath'];

// The site directory is also where the public snapshots and their publication policy live.
export function createHomeRanking({siteDir, now=Date.now, ttlMs=60_000}) {
  const require=createRequire(join(siteDir,'home-ranking.js'));
  const ui=()=>require('./home-ranking.js');
  const data=()=>require('./home-trader-data.js');
  const previous=new Map();
  let expires=0, result=null, pending;

  async function readSource(kind,spec,checkedAt,model,adapter) {
    const prior=previous.get(kind);
    try {
      const file=await open(join(siteDir,spec.url),'r');
      try {
        const stat=await file.stat();
        if(!stat.isFile()||stat.size>spec.limit)throw Error('invalid_public_snapshot');
        const version=[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
        if(prior?.version===version)return {value:prior.value,failed:false};
        const bytes=Buffer.allocUnsafe(stat.size+1);let length=0;
        while(length<bytes.length){
          const {bytesRead}=await file.read(bytes,length,bytes.length-length,length);
          if(!bytesRead)break;
          length+=bytesRead;
        }
        if(length!==stat.size)throw Error('public_snapshot_changed');
        const raw=adapter.decodeSnapshot(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,length)),spec);
        const value=model[spec.validate](raw,checkedAt);
        adapter.rejectOlder(kind,raw,prior?.raw);
        previous.set(kind,{version,value,raw});
        return {value,failed:false};
      }finally{await file.close();}
    }catch{return {value:prior?.value,failed:true};}
  }

  async function build(checkedAt) {
    const adapter=ui(),model=data(),sources=Object.entries(adapter.FILES);
    const published=await Promise.all(sources.map(([kind,spec])=>readSource(kind,spec,checkedAt,model,adapter)));
    const input={failures:{}};
    sources.forEach(([kind],index)=>{
      input[kind]=published[index].value;
      input.failures[kind]=published[index].failed;
    });
    if(!published.some(item=>item.value))return null;
    function rowView(row,period,fields) {
      const visible=Object.fromEntries(fields.filter(field=>row[field]!==undefined).map(field=>[field,row[field]]));
      if(fields===DISPLAY_FIELDS&&row.roiEvidence){
        const {capitalBase,startAt,endAt,ledgerFetchedAt}=row.roiEvidence;
        visible.roiEvidence={capitalBase,startAt,endAt,ledgerFetchedAt};
      }
      return {...visible,href:model.accountHref(row.accountId,period,row.exchange,row.periodOnly)};
    }
    const periods=Object.fromEntries(model.PERIODS.map(period=>{
      const view=model.rank(input,period,checkedAt,Infinity);
      return [period,{...view,rows:view.rows.map(row=>rowView(row,period,DISPLAY_FIELDS)),short:view.short.map(row=>rowView(row,period,SHORT_FIELDS))}];
    }));
    return adapter.validateSummary({schema:'books.home.ranking.v1',checkedAt:new Date(checkedAt).toISOString(),periods});
  }

  return function readRanking(){
    if(pending)return pending;
    const checkedAt=now();
    if(checkedAt<expires)return Promise.resolve(result);
    pending=build(checkedAt).then(summary=>{
      result=summary;expires=now()+ttlMs;return result;
    }).finally(()=>{pending=null;});
    return pending;
  };
}
