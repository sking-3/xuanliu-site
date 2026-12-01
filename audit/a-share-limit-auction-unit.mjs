import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOpeningAuction, readOpeningAuction } from '../server/a-share-limit-auction.mjs';

// First two trade records from the public Tencent response for each stock on 2026-12-01.
const tencent = (continuous, auction) => ({ code: 0, data: { date: '20261201', data: [continuous, auction] } });
const day = '2026-12-01';
const vanke = tencent('1/09:30:00/2.84/0.00/1593/451019/B', '0/09:25:00/2.84/0.00/6578/1868152/S');
const huayuan = tencent('1/09:30:01/1.97/0.00/12031/2370107/S', '0/09:25:00/1.97/0.00/42039/8281683/S');
const tianchuang = tencent('1/09:30:02/17.91/0.00/2362/4230342/S', '0/09:25:02/17.91/0.00/3060/5480460/S');
const tuowei = tencent('1/09:30:00/27.91/0.00/66331/185128760/S', '0/09:25:00/27.91/0.00/173869/485269188/S');

test('the 09:25 trade uses the reported price, whole lots and cash ahead of the first continuous trade', () => {
  assert.deepEqual(parseOpeningAuction(vanke, day), { price: 2.84, shares: 657800, amountYuan: 1868152, clock: '09:25:00' });
  assert.deepEqual(parseOpeningAuction(huayuan, day), { price: 1.97, shares: 4203900, amountYuan: 8281683, clock: '09:25:00' });
  assert.deepEqual(parseOpeningAuction(tianchuang, day), { price: 17.91, shares: 306000, amountYuan: 5480460, clock: '09:25:02' });
  assert.deepEqual(parseOpeningAuction(tuowei, day), { price: 27.91, shares: 17386900, amountYuan: 485269188, clock: '09:25:00' });
});

test('stale dates, absent auction rows or an incomplete sequence stay unavailable', () => {
  assert.equal(parseOpeningAuction(vanke, '2026-12-02'), null);
  assert.equal(parseOpeningAuction({ code: 0, data: { date: '20261201', data: [] } }, day), null);
  assert.equal(parseOpeningAuction(tencent(vanke.data.data[0], vanke.data.data[1].replace('09:25:00', '09:30:00')), day), null);
  assert.equal(parseOpeningAuction(tencent(vanke.data.data[0], vanke.data.data[1].replace('09:25:00', '09:24:59')), day), null);
  assert.equal(parseOpeningAuction(tencent(vanke.data.data[0], vanke.data.data[1].replace('1868152', '1800000')), day), null);
  assert.equal(parseOpeningAuction(tencent(vanke.data.data[0].replace(/^1\//, '2/'), vanke.data.data[1]), day), null);
});

test('the guarded request reads only the first ten records and rejects oversized or failing responses', async () => {
  const request = extra => readOpeningAuction({ ticker: 'sz000002', day, ...extra });
  assert.deepEqual(await request({ fetch: async url => {
    assert.equal(url.href, 'https://web.ifzq.gtimg.cn/appstock/app/dealinfo/getMingxiV2?code=sz000002&limit=10&direction=1&id=9');
    return Response.json(vanke);
  } }), parseOpeningAuction(vanke, day));
  await assert.rejects(request({ fetch: async () => new Response(' '.repeat(8193)) }), /过大/);
  await assert.rejects(request({ fetch: async () => new Response(null, { status: 429 }) }), /429/);
  assert.equal(await request({ ticker: 'sh688001', fetch: async () => assert.fail('unexpected request') }), null);
});
