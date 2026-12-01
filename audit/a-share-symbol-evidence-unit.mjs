import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createAShareCache} from '../server/a-share-cache.mjs';
import {closeCandidateVersion} from '../server/a-share-entry-current.mjs';

const siteDir=fileURLToPath(new URL('..',import.meta.url));
const day='2026-11-30',generation=day+'-1796027634802',asOf=day+'T07:00:00.000Z';
const batch={day,generation,asOf,sourceId:'tickflow-free-forward-v1'};
const retrievedAt=day+'T07:03:00.000Z';
const universe=[['600519.SH','贵州茅台'],['000001.SZ','平安银行'],['600116.SH','*ST 三峡'],['600029.SH','南方航空']]
  .map(([code,name])=>({code,name}));
const complete={...batch,total:universe.length,completed:true,universePolicy:{retrievedAt}};
const frozen={schema:'books.a-share.universe.v1',day,retrievedAt,universe};

async function setup(t){
  const directory=await mkdtemp(join(tmpdir(),'books-a-share-symbol-evidence-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const desk=join(directory,'stock-desk-v1'),published=join(directory,'generations',generation);
  await mkdir(desk,{recursive:true});
  await mkdir(published,{recursive:true});
  await writeFile(join(desk,'current.json'),JSON.stringify({schema:'books.a-share.desk.v1',...batch}));
  await writeFile(join(published,'complete.json'),JSON.stringify(complete));
  const db=new DatabaseSync(join(directory,'collector.sqlite'));
  db.exec('CREATE TABLE batches_v2(source_id TEXT,day TEXT,as_of TEXT,snapshot_json TEXT,PRIMARY KEY(source_id,day)); CREATE TABLE history_v2(source_id TEXT,day TEXT,code TEXT,as_of TEXT,source_json TEXT,PRIMARY KEY(source_id,day,code,as_of));');
  db.prepare('INSERT INTO batches_v2 VALUES(?,?,?,?)').run(batch.sourceId,day,asOf,JSON.stringify(frozen));
  const insert=db.prepare('INSERT INTO history_v2 VALUES(?,?,?,?,?)');
  const source={sourceId:batch.sourceId,day,adjustment:'qfq',status:'ready',diagnostic:{code:'ready'},fetchedAt:day+'T07:20:00.000Z',bars:[{open:2}],reason:'private reason must not leave response'};
  insert.run(batch.sourceId,day,'600519.SH',asOf,JSON.stringify(source));
  insert.run(batch.sourceId,day,'000001.SZ',asOf,JSON.stringify({...source,status:'unavailable',diagnostic:{code:'insufficient_history'}}));
  insert.run(batch.sourceId,day,'600029.SH',day+'T07:00:01.000Z',JSON.stringify(source));
  db.close();
  const cache=createAShareCache({directory,siteDir});
  const path='/api/a-share-daily/selection-evidence';
  async function read(code='600519.SH',options={}){
    const {requestGeneration=generation,qs=new URLSearchParams({code,generation:requestGeneration}),method='GET'}=options;
    const url=new URL(path+'?'+qs,'https://example.org'),result={};
    const handled=await cache.handle({method},{},{path,url,json:(_res,status,body)=>Object.assign(result,{status,body})});
    assert.equal(handled,true);
    return result;
  }
  return {read,directory,desk,published};
}

test('selection evidence distinguishes board, frozen roster, risk name, missing data, and verified same-batch readings',async t=>{
  const {read}=await setup(t);
  const expectations=[['300750.SZ','outside_scope'],['888888.BJ','outside_scope'],['600001.SH','not_in_roster'],['600116.SH','risk_excluded'],
    ['000001.SZ','missing_data'],['600029.SH','evidence_unavailable'],['600519.SH','checked']];
  for(const [code,status] of expectations){
    const response=await read(code);
    assert.equal(response.status,200);
    assert.deepEqual(response.body,{schema:'books.a-share.selection-evidence.v1',code,...batch,status,reason:response.body.reason});
    assert.equal(typeof response.body.reason,'string');
    assert.doesNotMatch(JSON.stringify(response.body),/private|bars|collector\.sqlite/);
  }
  assert.match((await read('000001.SZ')).body.reason,/历史日线不足/);
  assert.match((await read()).body.reason,/逐项筛选淘汰原因未留存/);
});

test('selection evidence validates the request and fails closed on an advanced or mismatched batch',async t=>{
  const {read,desk,published,directory}=await setup(t);
  for(const qs of ['','generation='+generation,'code=600519.SH','code=%2Ftmp&generation='+generation,
    'code=600519.SH&code=600116.SH&generation='+generation,'code=600519.SH&generation='+generation+'&day='+day]){
    assert.equal((await read('600519.SH',{qs})).status,400,qs);
  }
  assert.equal((await read('600519.SH',{method:'POST'})).status,405);
  assert.equal((await read('600519.SH',{requestGeneration:'2026-11-27-1795766177233'})).status,409);
  await writeFile(join(published,'complete.json'),JSON.stringify({...complete,asOf:day+'T07:00:01.000Z'}));
  const unbound=(await read()).body;
  assert.equal(unbound.status,'evidence_unavailable');
  assert.equal(unbound.sourceId,null);
  await writeFile(join(published,'complete.json'),JSON.stringify(complete));
  await rm(join(directory,'collector.sqlite'));
  assert.equal((await read()).body.status,'evidence_unavailable');
  assert.equal((await read('300750.SZ')).body.status,'outside_scope');
  await writeFile(join(desk,'current.json'),'{}');
  assert.equal((await read()).body.status,'evidence_unavailable');
});

test('a named trend gate uses the matching candidate version and two frozen source records',async t=>{
  const {read,directory,published}=await setup(t);
  const candles=Array.from({length:61},(_,index)=>({
    date:new Date(Date.parse(day)-(60-index)*86400000).toISOString().slice(0,10),close:100,volume:100
  }));
  const source={sourceId:batch.sourceId,day,status:'ready',diagnostic:{code:'ready'},fetchedAt:day+'T07:20:00.000Z'};
  const db=new DatabaseSync(join(directory,'collector.sqlite'));
  const save=db.prepare('INSERT OR REPLACE INTO history_v2 VALUES(?,?,?,?,?)');
  save.run(batch.sourceId,day,'600519.SH',asOf,JSON.stringify({...source,adjustment:'qfq',bars:candles.map((row,index)=>index===60?{...row,close:120}:row)}));
  save.run(batch.sourceId,day,'000300.SH',asOf,JSON.stringify({...source,adjustment:'index',bars:candles}));
  db.close();
  assert.match((await read()).body.reason,/逐项筛选淘汰原因未留存/);
  await writeFile(join(published,'complete.json'),JSON.stringify({...complete,closeCandidateVersion}));
  const named=(await read()).body;
  assert.equal(named.status,'checked');
  assert.match(named.reason,/趋势初筛，未通过：所选周期涨幅 20\.00% 超过上限 15%/);
  assert.match(named.reason,/其他策略的逐项淘汰原因未留存/);
  assert.doesNotMatch(JSON.stringify(named),/bars|volume|benchmark|fetchedAt/);
});
