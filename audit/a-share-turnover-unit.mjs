import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {backfillCandidateTurnover,readCandidateTurnover} from '../server/a-share-turnover.mjs';
import {openStore} from '../server/a-share-daily.mjs';
import {withWorkerLock} from '../server/a-share-retention.mjs';

const day='2026-11-30';
const now=()=>Date.parse('2026-12-01T05:00:00.000Z');
const binding={generation:day+'-1796027634802',sourceId:'tickflow-free-forward-v1',day,asOf:day+'T07:00:00.000Z'};
const bar=(close,amount)=>({timestamp:[Date.parse(day+'T00:00:00+08:00')],open:[close],high:[close+.30],low:[close-.20],close:[close],volume:[695424],amount:[amount]});
const row=(code,close)=>({...binding,code,phase:'close',reference:{close}});

async function setup(t,rows){
  const dir=await mkdtemp(join(tmpdir(),'books-a-share-turnover-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const folder=join(dir,'generations',binding.generation);
  await mkdir(folder,{recursive:true});
  await mkdir(join(dir,'stock-desk-v1'));
  const pointer=join(dir,'stock-desk-v1','current.json'),sidecar=join(folder,'candidate-turnover-v1.json');
  await writeFile(pointer,JSON.stringify({...binding,schema:'books.a-share.desk.v1'}));
  const batch={...binding,current:rows,completed:true,datasetBound:true};
  return {dir,pointer,sidecar,batch,readDesk:async()=>({close:{status:'ready',data:batch}})};
}

test('close backfill joins only exact frozen price and day from bounded batches and is idempotent',async t=>{
  const rows=Array.from({length:52},(_,i)=>row((600001+i)+'.SH',22.9));
  rows.push({...rows[2],reference:{close:23}});
  rows.push(row('300750.SZ',22.9));
  const h=await setup(t,rows),calls=[];
  const fetch=async address=>{
    const url=new URL(address);calls.push(url);
    return Response.json({data:Object.fromEntries(url.searchParams.get('symbols').split(',').map((code,i)=>[code,
      i===2?bar(22.91,1576847402):i===3?{...bar(22.9,1576847402),timestamp:[Date.parse('2026-11-27T00:00:00+08:00')]}:bar(22.9,1576847402)]))});
  };
  const before=await readFile(h.pointer,'utf8');
  const result=await backfillCandidateTurnover({...h,fetch,now,wait:async()=>{}});
  assert.equal(result.status,'published');assert.equal(result.total,51);assert.equal(result.matched,49);
  assert.equal(calls.length,2);
  assert.deepEqual(calls.map(url=>url.searchParams.get('symbols').split(',').length),[50,1]);
  for(const url of calls){assert.equal(url.searchParams.get('count'),'2');assert.equal(url.searchParams.get('period'),'1d');assert.equal(url.searchParams.get('adjust'),'forward');}
  assert.equal(await readFile(h.pointer,'utf8'),before);
  const {byCode,readAt}=await readCandidateTurnover({dir:h.dir,batch:h.batch,now:now()});
  assert.equal(readAt,new Date(now()).toISOString());assert.equal(byCode['600001.SH'],157685);
  for(const code of ['300750.SZ','600003.SH','600004.SH','600005.SH'])assert.equal(byCode[code],undefined);
  assert.doesNotMatch(await readFile(h.sidecar,'utf8'),/volume|close|1576847402/);
  assert.equal((await backfillCandidateTurnover({...h,fetch,now})).status,'already_collected');assert.equal(calls.length,2);
});

test('a provider hold or active worker prevents later requests and leaves the frozen pointer and sidecar untouched',async t=>{
  const h=await setup(t,[row('000792.SZ',22.9)]);let calls=0;
  const fetch=async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'30'}});};
  await withWorkerLock(h.dir,async()=>assert.rejects(backfillCandidateTurnover({...h,now,fetch}),error=>error.code==='a_share_worker_busy'));
  assert.equal(calls,0);
  await assert.rejects(backfillCandidateTurnover({...h,now,fetch}),/HTTP 429/);assert.equal(calls,1);
  await assert.rejects(backfillCandidateTurnover({...h,now,fetch}),/已暂停/);assert.equal(calls,1);
  assert.equal(await readCandidateTurnover({dir:h.dir,batch:h.batch,now:now()}),null);
  const db=openStore(join(h.dir,'collector.sqlite'));
  const hold=JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get('source-hold:'+binding.sourceId).value);db.close();
  assert.equal(hold.retryAfter,'2026-12-01T05:00:30.000Z');
});

test('reader refuses mismatched, invalid, or future sidecars without exposing the content',async t=>{
  const h=await setup(t,[row('000792.SZ',22.9)]);
  const good={schema:'books.a-share.candidate-turnover.v1',...binding,readAt:new Date(now()).toISOString(),byCode:{'000792.SZ':157685}};
  for(const changes of [{sourceId:'other'},{asOf:'2026-11-30T07:00:02.000Z'},{readAt:'2026-12-01T05:00:01.000Z'},
    {readAt:'2026-11-30T06:59:59.000Z'},{byCode:{'000792.SZ':0}},{byCode:{'000792.SZ':157685.1}},{byCode:{bad:157685}}]){
    await writeFile(h.sidecar,JSON.stringify({...good,...changes}));
    assert.equal(await readCandidateTurnover({dir:h.dir,batch:h.batch,now:now()}),null);
  }
  await writeFile(h.sidecar,JSON.stringify(good));
  assert.deepEqual(await readCandidateTurnover({dir:h.dir,batch:h.batch,now:now()}),{readAt:good.readAt,byCode:good.byCode});
});
