import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectLimitEvents, readLimitEvents } from '../server/a-share-limit-events.mjs';
import { sealSnapshotSourceId } from '../server/a-share-limit-seals.mjs';

const day = '2026-12-01';
const asOf = day + 'T07:00:00.000Z';
const sourceAt = '2026-12-01T16:01:31.000Z';
const now = () => Date.parse('2026-12-01T16:30:00.000Z');
const exact = {
  day, asOf, generation:day + '-42',
  stocks:[
    {code:'600743.SH', result:'sealed', closePrice:1.97, boards:null},
    {code:'000002.SZ', result:'touched_unsealed', closePrice:2.84}
  ]
};
const candidate = {result:'sealed',closePrice:1.97,firstClock:'09:25:00',lastClock:'11:04:12',openCount:1,sourceBoards:1};
const auction = {price:2.84,shares:657800,amountYuan:1868152,clock:'09:25:00'};

test('independently validates and date-binds a closing-price-matched snapshot and auction', async t => {
  const dir = await mkdtemp(join(tmpdir(),'books-limit-events-test-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await collectLimitEvents({
    dir,exact,now,
    collectSeals:async () => ({byCode:{},complete:false}),
    collectSnapshot:async () => ({sourceAt,byCode:{'600743.SH':candidate}}),
    collectAuction:async ({ticker}) => ticker === 'sz000002' ? auction : null
  });
  const events = await readLimitEvents({dir,exact,now:now()});
  assert.equal(events.seal.sourceId,sealSnapshotSourceId);
  assert.deepEqual(events.seal.byCode,{'600743.SH':candidate});
  assert.equal(exact.stocks[0].boards,null);
  assert.deepEqual(events.auction.byCode,{'000002.SZ':auction});
  assert.equal(events.seal.status,'partial');
  assert.equal(await readLimitEvents({dir,exact:{...exact,generation:day+'-43'},now:now()}),null);
});

test('projects legacy sealed rows and excludes invalid source streaks without discarding other event facts', async t => {
  const dir = await mkdtemp(join(tmpdir(),'books-limit-events-test-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const {sourceBoards,...legacy} = candidate;
  for (const event of [legacy, {...legacy,sourceBoards:'1'}, {...legacy,sourceBoards:0}]) {
    await collectLimitEvents({
      dir,exact,now,
      collectSeals:async () => ({byCode:{'600743.SH':event},complete:true}),
      collectSnapshot:async () => ({sourceAt,byCode:{}}),
      collectAuction:async () => auction
    });
    const events = await readLimitEvents({dir,exact,now:now()});
    assert.deepEqual(events.seal.byCode['600743.SH'],legacy);
  }
});

test('a price mismatch suppresses snapshot evidence while preserving valid auction data', async t => {
  const dir = await mkdtemp(join(tmpdir(),'books-limit-events-test-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await collectLimitEvents({
    dir,exact,now,
    collectSeals:async () => ({byCode:{},complete:false}),
    collectSnapshot:async () => ({sourceAt,byCode:{'600743.SH':{...candidate,closePrice:1.96}}}),
    collectAuction:async () => auction
  });
  const events = await readLimitEvents({dir,exact,now:now()});
  assert.equal(events.seal.matched,0);
  assert.equal(events.seal.status,'unavailable');
  assert.equal(events.auction.matched,2);
});
