import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { projectChina, projectUnitedStates, publishCompanyResearch } from '../scripts/publish-books-company-research.mjs';

const now = new Date('2026-12-01T12:00:00.000Z');
const chinaRoute = '/api/a-share-daily/filter-evidence';
const usRoute = '/api/us-selection/snapshot?view=value';
const reports = () => ({
  [chinaRoute]: {
    schema: 'books.a-share.filter-evidence.v1', status: 'partial',
    snapshot: {
      basisDay: '2026-11-30', financePeriod: '2026-09-30', financeReadAt: '2026-11-30T08:48:00.000Z',
      financeStatus: 'ready',
      byCode: {
        '600519.SH': { roe: 0, profitWan: -37, announcedDay: '2026-10-27', revenue: 500, unknown: 10 },
        '000858.SZ': { roe: null, profitWan: null, announcedDay: null, sector: '食品饮料' },
        '001234.SZ': { profitWan: 50, announcedDay: '2026-11-30' },
      },
    },
  },
  [usRoute]: {
    schema: 'books.us.selection.v1', view: 'value', asOf: '2026-11-30', generatedAt: '2026-12-01T11:02:51.426Z',
    source: { sourceTime: '2026-11-30T21:00:00.000Z' },
    fundamentals: {
      schema: 'books.us.fundamentals.v1', status: 'partial',
      scope: { selectionAsOf: '2026-11-30', stale: false },
      rows: [{
        status: 'excluded', kind: 'stock', symbol: 'AAPL', name: 'Apple Inc.', nameZh: '苹果', asOf: '2026-09-26',
        sourceTime: '2026-11-03T13:05:15.000Z', filedAt: '2026-11-03', readAt: '2026-11-26T11:08:54.789Z',
        sources: [{
          name: 'SEC 10-K', url: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/aapl-20260926.htm',
          asOf: '2026-11-03T13:05:15.000Z',
        }],
        metrics: { currency: 'USD', revenueTtm: 100, netIncomeTtm: -12, operatingCashFlowTtm: 24, fcfTtm: 0, pe: 22 },
        financialEvidence: { periodEnd: '2026-09-26' }, quoteBand: { priceBandUsd: '50_or_more' }, bars: [{ close: 253 }],
      }, { symbol: 'C', stale: true, kind: 'stock', quoteBand: { priceBandUsd: '50_or_more' }, metrics: {} }],
    },
  },
});

async function output(t) {
  const dir = await mkdtemp(join(tmpdir(), 'books-company-research-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const readDoc = async (out, symbol) => JSON.parse(await readFile(join(out, symbol + '.json'), 'utf8'));
const provider = feeds => async url => {
  const parsed = new URL(url);
  const data = feeds[parsed.pathname + parsed.search];
  if (!data) throw Error('unavailable');
  return data;
};

test('only verified period metrics are admitted and genuine zero, sign and dates are retained', () => {
  const feeds = reports(), at = now.toISOString();
  const cn = projectChina(feeds[chinaRoute], at);
  assert.equal(cn.rows.length, 1);
  assert.equal(cn.rows[0].statement.filedAt, '2026-10-27');
  assert.equal(cn.rows[0].statement.basis, '报告期累计');
  assert.deepEqual(cn.rows[0].statement.metrics.map(({ key, value, unit }) => [key, value, unit]),
    [['netIncome', -37, '万元人民币'], ['roe', 0, '%']]);
  const us = projectUnitedStates(feeds[usRoute], at);
  assert.equal(us.rows.length, 1);
  assert.equal(us.rows[0].name, '苹果');
  assert.equal(us.rows[0].statement.filedAt, '2026-11-03T13:05:15.000Z');
  assert.equal(us.rows[0].statement.periodEnd, '2026-09-26');
  assert.equal(us.rows[0].statement.basis, '近12个月');
  assert.deepEqual(us.rows[0].statement.metrics.map(({ key, value }) => [key, value]),
    [['revenue', 100], ['netIncome', -12], ['operatingCashFlow', 24], ['freeCashFlow', 0]]);
  assert.ok(!/quoteBand|private|(?:^|")pe"|(?:^|")bars"/.test(JSON.stringify(us)));
  feeds[usRoute].fundamentals.rows[0].sources[0].url = 'https://www.sec.gov.example.org/fake.htm';
  assert.deepEqual(projectUnitedStates(feeds[usRoute], at).rows, []);
});

test('failing input, older batches and missing metrics keep previous validated assets', async t => {
  const out = await output(t), feeds = reports();
  const calculate = input => {
    assert.deepEqual(input, [{ symbol: 'AAPL', revenue: 100, netIncome: -12, cashFlow: 24 }]);
    return { AAPL: { netMargin: -0.12, cashFlowMargin: 0.24 } };
  };
  await publishCompanyResearch({ out, read: provider(feeds), calculate, now });
  const cnBefore = await readDoc(out, '600519.SH'), usBefore = await readDoc(out, 'AAPL');
  assert.equal(usBefore.statement.metrics.at(-1).value, 24);
  assert.equal(usBefore.statement.metrics.at(-1).unit, '%');
  const recovered = reports();
  recovered[chinaRoute].snapshot.basisDay = '2026-11-27';
  delete recovered[usRoute];
  const status = await publishCompanyResearch({ out, read: provider(recovered), calculate, now });
  assert.equal(status.markets.CN.reason, 'older_batch');
  assert.equal(status.markets.US.reason, 'source_unavailable');
  assert.equal(status.markets.US.asOf, '2026-11-30');
  assert.equal(status.markets.US.retained, 1);
  assert.deepEqual(await readDoc(out, '600519.SH'), cnBefore);
  assert.deepEqual(await readDoc(out, 'AAPL'), usBefore);
  feeds[chinaRoute].snapshot.byCode['600519.SH'].roe = null;
  feeds[usRoute].fundamentals.rows[0].metrics.netIncomeTtm = null;
  const partial = await publishCompanyResearch({
    out, read: provider(feeds), calculate: () => ({ AAPL: { netMargin: null, cashFlowMargin: 0.24 } }), now,
  });
  assert.equal(partial.markets.CN.reason, 'retained_statements');
  assert.equal(partial.markets.US.reason, 'retained_statements');
  assert.deepEqual(await readDoc(out, '600519.SH'), cnBefore);
  assert.deepEqual(await readDoc(out, 'AAPL'), usBefore);
});

test('ratio failure has its own status and leaves valid underlying statements available', async t => {
  const out = await output(t);
  const status = await publishCompanyResearch({
    out, read: provider(reports()), calculate: () => { throw Error('subprocess failed'); }, now,
  });
  assert.equal(status.markets.CN.status, 'ready');
  assert.equal(status.markets.US.status, 'partial');
  assert.equal(status.markets.US.reason, 'ratios_unavailable');
  assert.equal((await readDoc(out, 'AAPL')).statement.metrics.length, 4);
});

test('publish run reads fixed loopback routes and runs the real Python ratios', async t => {
  const out = await output(t), read = provider(reports()), received = [];
  const status = await publishCompanyResearch({ out, now, read: url => {
    received.push(url);
    return read(url);
  } });
  assert.deepEqual(received.sort(), [chinaRoute, usRoute].map(path => 'http://127.0.0.1:8930' + path).sort());
  assert.deepEqual((await readdir(out)).sort(), ['600519.SH.json', 'AAPL.json', 'status.json']);
  assert.deepEqual(status, await readDoc(out, 'status'));
  const result = (await readDoc(out, 'AAPL')).statement.metrics.slice(-2);
  assert.deepEqual(result.map(({ key, value }) => [key, value]), [['netMargin', -12], ['cashFlowMargin', 24]]);
  await assert.rejects(publishCompanyResearch({ out, now, base: 'https://example.org', read }), /expected_loopback_origin/);
});
