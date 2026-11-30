import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHomeRanking } from '../server/home-ranking.mjs';
import { createApp } from '../server/server.mjs';
import UI from '../home-ranking.js';
import Data from '../home-trader-data.js';

const site=fileURLToPath(new URL('..',import.meta.url));
const fixed=Date.now();
const raw=async spec=>UI.decodeSnapshot(await readFile(join(site,spec.url),'utf8'),spec);

test('ranking summary reproduces the existing periods and exposes display fields only',async()=>{
  const summary=await createHomeRanking({siteDir:site,now:()=>fixed})();
  const input={};
  for(const [kind,spec] of Object.entries(UI.FILES))input[kind]=Data[spec.validate](await raw(spec),fixed);
  const sameProjection=(rows,period)=>rows.map(row=>[row.name,row.roi,row.href??Data.accountHref(row.accountId,period,row.exchange,row.periodOnly),row.evidencePath]);
  for(const period of UI.PERIODS){
    const original=Data.rank(input,period,fixed,Infinity),view=summary.periods[period];
    assert.equal(view.stale,original.stale);
    assert.equal(view.eligibleCount,original.eligibleCount);
    assert.deepEqual(sameProjection(view.rows,period),sameProjection(original.rows,period));
    assert.deepEqual(sameProjection(view.short,period),sameProjection(original.short,period));
  }
  const packed=JSON.stringify(summary);
  assert.ok(Buffer.byteLength(packed)<UI.SUMMARY.limit);
  assert.doesNotMatch(packed,/"(?:positions|portfolio|accounts|fills|raw|ledgerRecords)"\s*:/);
  assert.throws(()=>UI.validateSummary({...summary,periods:{...summary.periods,'30D':{...summary.periods['30D'],rows:summary.periods['30D'].rows.map(row=>({...row,href:'javascript:foo'}))}}}));
});

test('ranking cache keeps a verified partial source on corrupt and older replacement',async t=>{
  const scratch=await mkdtemp(join(tmpdir(),'books-home-rank-'));
  t.after(()=>rm(scratch,{recursive:true,force:true}));
  for(const p of ['home-ranking.js','home-trader-data.js'])await symlink(join(site,p),join(scratch,p));
  const spec=UI.FILES.reference,target=join(scratch,spec.url);
  await mkdir(dirname(target),{recursive:true});
  const published=await readFile(join(site,spec.url));
  await writeFile(target,published);
  let now=fixed;
  const readRanking=createHomeRanking({siteDir:scratch,now:()=>now,ttlMs:30_000});
  const read=readRanking();assert.equal(read,readRanking());
  const accepted=await read;
  assert.equal(accepted.periods['30D'].rows[0].name,'熬鹰资本');
  await writeFile(target,'<html>wrong rewrite</html>');
  assert.equal(await readRanking(),accepted);
  now+=31_000;
  const retained=await readRanking();
  assert.equal(retained.periods['30D'].rows[0].roi,accepted.periods['30D'].rows[0].roi);
  assert.equal(retained.periods['30D'].rows[0].stale,true);
  assert.equal(new Date(retained.checkedAt).getTime(),now);
  const older=UI.decodeSnapshot(published.toString('utf8'),spec);
  older.latestPublicFetchAt='2020-01-01T00:00:00.000Z';
  await writeFile(target,'globalThis.BooksAoyingHistory='+JSON.stringify(older)+';');
  now+=31_000;
  assert.equal((await readRanking()).periods['30D'].rows[0].performanceFetchedAt,accepted.periods['30D'].rows[0].performanceFetchedAt);
});

test('ranking route serves only public GET and does not accept filters',async t=>{
  const avatars=await mkdtemp(join(tmpdir(),'books-home-avatar-'));
  const app=createApp({siteDir:site,avatarDirectory:avatars});
  t.after(async()=>{app.close();await rm(avatars,{recursive:true,force:true});});
  async function request(suffix='',method='GET'){
    const result={};
    await app.handle({url:'/api/home/ranking'+suffix,method,headers:{host:'localhost'}},{
      writeHead(status,headers){Object.assign(result,{status,headers});},
      end(body){result.body=JSON.parse(body);}
    });
    return result;
  }
  const res=await request();
  assert.equal(res.status,200);
  assert.equal(res.headers['cache-control'],'public, max-age=30');
  assert.equal(UI.validateSummary(res.body).schema,'books.home.ranking.v1');
  assert.equal((await request('?source=private')).status,400);
  assert.equal((await request('','POST')).status,405);
});
