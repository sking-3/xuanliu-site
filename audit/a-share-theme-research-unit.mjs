import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildThemeResearchArchive, collectThemeResearch, importLegacyThemeArchives, readThemeResearch,
  storeThemeResearch } from '../server/a-share-theme-research.mjs';

const day = '2026-12-01', now = Date.parse('2026-12-01T16:22:00.000Z');
const north = {thscode:'600111.SH', ticker:'600111', name:'北方稀土', lastPrice:35.83, changePercent:10.0092, day, date:day};
const central = {thscode:'600259.SH', ticker:'600259', name:'中稀有色', lastPrice:58.52, changePercent:10, date:day};
const exact = {day, stocks:[
  {code:north.thscode, result:'sealed', closePrice:north.lastPrice},
  {code:central.thscode, result:'sealed', closePrice:58.51}
]};
const payload = {ok:true, schemaVersion:1, timezone:'Asia/Shanghai', date:'2026-12-02', latest:{
  limitUpPool:{date:day, available:true, asofBasis:'source_updated_time', sourceUpdatedAt:'2026-12-01T15:05:09.797000+08:00',
    summary:{date:day, closeMergeReady:true}, rows:[north,central], limitUpConcepts:[{name:'稀土永磁', count:2, stocks:[north,central]}]},
  anomaly:{date:day, available:true, lastAttemptFailed:false, fetchedAt:'2026-12-01T07:05:01.277097Z',
    sourceUpdatedAt:'2026-12-01T14:52:46.941000+08:00', themes:[{name:'稀土永磁',count:2,
      stocks:[{...north,tag:'涨停'},{...central,tag:'大涨'}]}],
    anomalies:[{...north,tag:'涨停',keywords:['稀土永磁','国企改革'],analysis:'Drop source writing and dates in its prose'}]}
}};

test('joins date-aligned themes to sealed stocks while preserving a separate anomaly observation time', () => {
  const archive = buildThemeResearchArchive({payload, day, exact, now});
  assert.equal(archive.limitGroups[0].count, 1);
  assert.equal(archive.limitGroups[0].sampleCount, 2);
  assert.equal(archive.limitGroups[0].stocks[0].code, north.thscode);
  assert.equal(archive.themeGroups[0].count, 2);
  assert.equal(archive.activeGroups[0].sampleCount, 2);
  assert.equal(archive.eligible, 2);
  assert.equal(archive.matched, 1);
  assert.equal(archive.sourceAt, '2026-12-01T07:05:09.797Z');
  assert.equal(archive.anomalySourceAt, '2026-12-01T06:52:46.941Z');
  assert.equal(archive.anomalyCapturedAt, '2026-12-01T07:05:01.277Z');
  assert.deepEqual(archive.anomalies,[{code:north.thscode, name:north.name, label:'涨停',clock:null,detail:'稀土永磁 · 国企改革'}]);
});

test('never borrows a prior pool, assumes timezone, or returns an archive with no verified component', () => {
  const prior = structuredClone(payload);
  prior.latest.limitUpPool.date = '2026-11-30';
  assert.equal(buildThemeResearchArchive({payload:prior, day, exact, now}).limitGroups.length, 0);
  prior.latest.anomaly.fetchedAt = '2026-12-01T07:05:01.277';
  assert.equal(buildThemeResearchArchive({payload:prior, day, exact, now}), null);
});

test('legacy source has a documented date but no fabricated source clock, and reads without filling gaps', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'books-theme-test-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const legacy = importLegacyThemeArchives({now, limitData:{'2024-04-15':{
    '机器人':[ {gpdm:'600111',gpmc:'北方稀土'}, {gpdm:'600111',gpmc:'马虎副本'} ],
    '炸板股票':[ {gpdm:'600259',gpmc:'中稀有色'} ]
  }}, activityText:'2024-04-15=801530!中字头@3.64|801842!TMA@-5.16|\r\n2024-02-30=801530!坏日期@3.64|'});
  assert.equal(legacy.length,1);
  assert.equal(legacy[0].limitGroups.length,1);
  assert.equal(legacy[0].limitGroups[0].count,1);
  assert.equal(legacy[0].activeGroups[1].changePct,-5.16);
  assert.equal(legacy[0].sourceAt,null);
  await storeThemeResearch({dir,archive:legacy[0],now});
  const recent = await collectThemeResearch({dir,exact,now:()=>now,fetch:async () => Response.json(payload)});
  assert.equal(recent.matched,1);
  const active = await readThemeResearch({dir,day:'2024-04-15',now});
  assert.equal(active.status,'historical');
  assert.equal(active.archive.sourceAt,null);
  assert.deepEqual(active.availableDays,[day,'2024-04-15']);
  assert.equal((await readThemeResearch({dir,day:'2026-11-30',now})).archive,null);
});
