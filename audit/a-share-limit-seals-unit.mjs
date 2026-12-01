import assert from 'node:assert/strict';
import test from 'node:test';
import {parseLimitSealSnapshot, readLimitSeals} from '../server/a-share-limit-seals.mjs';

// Synthetic payloads exercise the public Eastmoney field contract.
const day = '2026-12-01';
const row = (overrides = {}) => ({c: '600001', m: 1, p: 11830, fbt: 92500, lbt: 105925, zbc: 2, ...overrides});
const payload = (pool, overrides = {}) => Response.json({rc: 0, data: {qdate: 20261201, tc: pool.length, pool, ...overrides}});

test('projects same-day sealed and broken pools, preserving a single seal and the unknown last time', async () => {
  const fetched = [];
  const {byCode, complete} = await readLimitSeals({day, fetch: async input => {
    const url = new URL(input);
    fetched.push(url);
    if (url.pathname === '/getTopicZTPool') return payload([
      row({lbc: 4, zttj: {days: 7, ct: 5}}),
      row({c: '000002', m: 0, fbt: 103015, lbt: 103015, zbc: 0, lbc: 0}), row({c: '300001', m: 0})
    ]);
    return payload([row({c: '000003', m: 0, lbc: 2})]);
  }});
  assert.equal(complete, true);
  assert.deepEqual(byCode, {
    '600001.SH': {result: 'sealed', closePrice: 11.83, firstClock: '09:25:00', lastClock: '10:59:25', openCount: 2, sourceBoards: 4},
    '000002.SZ': {result: 'sealed', closePrice: 11.83, firstClock: '10:30:15', lastClock: '10:30:15', openCount: 0},
    '000003.SZ': {result: 'touched_unsealed', closePrice: 11.83, firstClock: '09:25:00', lastClock: null, openCount: 2}
  });
  assert.deepEqual(fetched.map(url => [url.searchParams.get('date'), url.searchParams.get('sort')]),
    [['20261201', 'fbt:asc'], ['20261201', 'zbc:desc']]);
});

test('rejects another session and stops querying after a provider refusal', async () => {
  for (const response of [payload([row()], {qdate: 20261202}), new Response('', {status: 429})]) {
    let requests = 0;
    const result = await readLimitSeals({day, fetch: async () => { requests++; return response; }});
    assert.deepEqual(result, {byCode: {}, complete: false});
    assert.equal(requests, 1);
  }
});

test('keeps verified first times while excluding inconsistent last times and duplicate pool identities', async () => {
  const {byCode, complete} = await readLimitSeals({day, fetch: async input => input.includes('getTopicZTPool')
    ? payload([row(), row({c: '600002', lbt: 92500}), row({c: '600003', fbt: 124203}), row({c: '600004', m: 0})])
    : payload([row()])});
  assert.equal(complete, false);
  assert.deepEqual(Object.keys(byCode), ['600002.SH']);
  assert.equal(byCode['600002.SH'].lastClock, null);
});

test('only marks paginated results complete when consistent totals are covered', async () => {
  const page0 = Array.from({length: 200}, (_, i) => row({c: String(600001 + i)}));
  for (const lastPageTotal of [201, 202]) {
    const result = await readLimitSeals({day, fetch: async input => {
      const url = new URL(input);
      if (url.pathname === '/getTopicZBPool') return payload([]);
      if (url.searchParams.get('Pageindex') === '0') return payload(page0, {tc: 201});
      return payload([row({c: '600201'})], {tc: lastPageTotal});
    }});
    assert.equal(result.complete, lastPageTotal === 201);
    assert.equal(Object.keys(result.byCode).length, lastPageTotal === 201 ? 201 : 200);
  }
});

test('reads a corroborated badge streak from the dated snapshot without treating a rolling count as a streak', () => {
  const cells = ['<span class="zt-badge mid">3板</span><span class="zt-days">6天4板</span>',
    '<span class="zt-code">sh600743</span>','1.97','10.06%','0.22',
    '09:25:00','11:04:12','1','3.64%','房地产','1.6'];
  const html = '<div>生成于 2026/12/2 00:01:31</div><section id="ztpool">封板 1 只' +
    '<table><tbody id="ztBody"><tr data-b="3">' + cells.map(value => '<td>' + value + '</td>').join('') +
    '</tr></tbody></table>数据来源：东方财富涨停池</section>';
  const result = parseLimitSealSnapshot(html, day);
  assert.equal(result.sourceAt, '2026-12-01T16:01:31.000Z');
  assert.equal(result.byCode['600743.SH'].lastClock, '11:04:12');
  assert.equal(result.byCode['600743.SH'].sourceBoards, 3);
  assert.equal(parseLimitSealSnapshot(html.replace('data-b="3"','data-b="4"'),day).byCode['600743.SH'].sourceBoards, undefined);
  assert.deepEqual(parseLimitSealSnapshot(html,'2026-12-02').byCode, {});
  assert.deepEqual(parseLimitSealSnapshot(html.replace('封板 1 只','封板 2 只'),day).byCode, {});
});
