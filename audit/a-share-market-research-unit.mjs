import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { dataPolicy, sourceId } from '../server/a-share-tickflow.mjs';
import { precomputeMarketResearch, readMarketResearch } from '../server/a-share-market-research.mjs';
import { filename as contextFile, version as contextVersion, schema as contextSchema } from '../server/a-share-decision-context.mjs';
import { version as ruleVersion } from '../server/a-share-daily-setups.mjs';

const day = '2026-12-01';
const asOf = day + 'T07:00:00.000Z';
const sourceAt = day + 'T08:00:00.000Z';
const finishedAt = day + 'T09:00:00.000Z';
const now = Date.parse(day + 'T10:00:00.000Z');
const generation = day + '-1';
const bars = Array.from({ length: 100 }, (_, index) => ({
  date: new Date(Date.parse(day + 'T00:00:00Z') - (99 - index) * 86_400_000).toISOString().slice(0, 10),
  high: 11, low: 9, open: 10, close: 10, volume: 1
}));

async function write(path, content) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function setup(t, { cold = false, withPool = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'market-research-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const batch = {
    day, generation, sourceId, asOf, dataPolicy, finishedAt, total: 3, ready: 3, historyRequested: 500,
    completed: true, fullMarket: true
  };
  await write(join(dir, 'generations', generation, 'complete.json'), JSON.stringify(batch));
  const header = {
    schema: 'books.a-share.history.v1', ...batch,
    reference: { code: '000300.SH', adjustment: 'index', fetchedAt: sourceAt, bars }
  };
  const stockRow = (code, name, history) => ({
    stock: { code, name }, source: { sourceId, day, status: 'ready', adjustment: 'qfq', historyRequested: 500, fetchedAt: sourceAt, bars: history }
  });
  const raw = [header, stockRow('000001.SZ', '首位', [...bars.slice(0, -1), { ...bars.at(-1), high: 12 }]),
    stockRow('600002.SH', '等高', bars), stockRow('600003.SH', '缺口', bars.slice(1))]
    .map(row => JSON.stringify(row)).join('\n');
  await write(join(dir, 'private', 'generations', generation, 'history-all.ndjson' + (cold ? '.gz' : '')), cold ? gzipSync(raw) : raw);
  if (withPool) {
    const row = { ...batch, code: '000001.SZ', name: '首位', phase: 'close', anchorDay: day, sourceFetchedAt: sourceAt, actualFillVerified: false };
    const report = {
      ...batch, schema: 'books.a-share.opportunity-workbench.v1', datasetBound: true, computedAt: finishedAt,
      current: [{ ...row, id: '1', state: 'watch', qualified: false }, { ...row, id: '2', state: 'near_B', qualified: true }],
      summary: { candidateCount: 2, stockCount: 1, qualifiedCount: 1 }
    };
    await write(join(dir, 'generations', generation, 'opportunity-workbench-v1', 'report.json.gz'), gzipSync(JSON.stringify(report)));
  }
  return dir;
}

test('read stays read-only until running the worker, then publishes strictly new highs and a frozen pool', async t => {
  const dir = await setup(t);
  const before = await readMarketResearch({ dir, day, kind: 'highs', now });
  assert.equal(before.status, 'not_collected');
  assert.deepEqual(before.availableDays, []);
  const report = await precomputeMarketResearch({ dir, day, now });
  assert.equal(report.highs.total, 1);
  assert.deepEqual(report.highs.coverage, { total: 3, comparable: 2, missing: 1 });
  assert.equal(report.pool.total, 1);
  const highs = await readMarketResearch({ dir, kind: 'highs', now });
  assert.equal(highs.day, day);
  assert.equal(highs.rows[0].code, '000001.SZ');
  assert.equal(highs.rows[0].breakoutPct, 100 / 11);
  assert.deepEqual(Object.keys(highs.rows[0]).sort(), ['breakoutPct', 'code', 'name', 'sourceAt']);
  const pool = await readMarketResearch({ dir, day, kind: 'pool', now });
  assert.deepEqual(pool.summary, { candidateCount: 2, stockCount: 1, qualifiedCount: 1, scope: 'frozen_opportunity_only' });
  assert.deepEqual(pool.rows, [{ code: '000001.SZ', name: '首位', conditionCount: 2, qualifiedCount: 1, state: 'near_B', sourceAt }]);
  assert.equal((await readMarketResearch({ dir, day: '2026-11-30', kind: 'pool', now })).status, 'not_collected');
  assert.deepEqual((await readMarketResearch({ dir, day, kind: 'pool', page: 2, now })).rows, []);
});

test('a verified same-generation decision context upgrades the pool without rewriting the original snapshot', async t => {
  const dir = await setup(t);
  const initial = await precomputeMarketResearch({ dir, day, now });
  assert.equal(initial.pool.summary.scope, 'frozen_opportunity_only');
  const kind = 'trend-pullback';
  const code = '600002.SH';
  const familyId = 'daily-setup-watch';
  const setupId = kind + ':' + day;
  const id = JSON.stringify([sourceId, ruleVersion, familyId, setupId, code, day]);
  const batch = { day, generation, sourceId, asOf };
  const row = {
    ...batch, id, code, name: '等高', ruleVersion, anchorDay: day, phase: 'close', state: 'near_B',
    familyId, setupId, actualFillVerified: false, qualified: false, firstSeenAt: finishedAt, sourceFetchedAt: sourceAt,
    reference: { close: 10, trigger: 11, invalidation: 9 },
    research: { plan: { ...batch, kind, priceBasis: 'same_batch_qfq', qualified: false, actualFillVerified: false, trigger: 11, invalidation: 9 } }
  };
  const context = {
    ...batch, schema: contextSchema, version: contextVersion, completed: true, datasetBound: true,
    computedAt: finishedAt, current: [row], tracks: [{ id, firstSeenAt: finishedAt, original: row }],
    charts: [], eligibleForSelection: false, summary: { candidateCount: 1, stockCount: 1, qualifiedCount: 0 }
  };
  await write(join(dir, 'generations', generation, contextFile + '.json.gz'), gzipSync(JSON.stringify(context)));
  const revised = await precomputeMarketResearch({ dir, day, now });
  assert.deepEqual(revised.pool.summary, { candidateCount: 3, stockCount: 2, qualifiedCount: 1, scope: 'full_desk' });
  const pool = await readMarketResearch({ dir, day, kind: 'pool', now });
  assert.deepEqual(pool.rows.map(item => item.code), ['000001.SZ', code]);
  assert.equal(pool.summary.scope, 'full_desk');
});

test('cold source supports high calculation independently from an unavailable frozen pool', async t => {
  const dir = await setup(t, { cold: true, withPool: false });
  const report = await precomputeMarketResearch({ dir, day, now });
  assert.equal(report.highs.status, 'ready');
  assert.equal(report.pool.status, 'unavailable');
  const previous = await readMarketResearch({ dir, kind: 'highs', now });
  await precomputeMarketResearch({ dir, day, now: now + 1_000 });
  assert.equal((await readMarketResearch({ dir, kind: 'highs', now: now + 1_000 })).computedAt, previous.computedAt);
});
