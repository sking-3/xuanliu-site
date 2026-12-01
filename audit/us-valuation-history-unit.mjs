import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import calendar from '../market-calendar.js';
import {attachValuationHistory} from '../server/us-valuation-history.mjs';
import {readFileSync} from 'node:fs';

const {parameters} = JSON.parse(readFileSync(new URL('../research-data/us-fundamental-universe.json', import.meta.url), 'utf8'));
const asOf = '2026-11-30';
const sourceTime = '2026-11-30T21:00:00.000Z';
const source = {id:'forward-test',sourceTime, dataAsOf: asOf, permissionsVerified: true, derivedPublic: true};
const fetchedAt = '2026-12-01T09:30:00.000Z';
const cik = '0000036001';
const money = 1e6;
const reference = [];
for (let day = asOf; reference.length < 121; day = calendar.previousTradingDate('US', day)) {
  reference.unshift({date: day});
}
const end60 = reference.at(-61).date;
const end120 = reference.at(-121).date;
const row = {
  symbol: 'TEST', cik, name: 'Example', metrics: {currency: 'USD', normalizedPe: 5},
  valuationBasis: {priceAsOf: sourceTime}, reasons: [],
};
const fundamentals = {scope: {stale: false}, rows: [row], parameters};

function syntheticFilings() {
  const filings = [
    ['0000036001-26-000110', '10-Q/A', asOf, '2026-09-30'],
    ['0000036001-26-000109', '10-Q', '2026-11-10', '2026-09-30'],
    ['0000036001-26-000108', '10-Q', '2026-08-06', '2026-06-30'],
    ['0000036001-26-000107', '10-Q', '2026-05-05', '2026-03-31'],
    ['0000036001-26-000106', '10-K', '2026-02-06', '2025-12-31'],
    ['0000036001-25-000105', '10-Q', '2025-11-07', '2025-09-30'],
    ['0000036001-25-000104', '10-Q', '2025-08-05', '2025-06-30'],
    ['0000036001-25-000103', '10-Q', '2025-05-06', '2025-03-31'],
    ['0000036001-25-000102', '10-K', '2025-02-07', '2024-12-31'],
    ['0000036001-24-000101', '10-K', '2024-02-06', '2023-12-31'],
  ];
  const recent = {
    accessionNumber: filings.map(([accn]) => accn),
    form: filings.map(([, form]) => form),
    filingDate: filings.map(([, , filed]) => filed),
    reportDate: filings.map(([, , , end]) => end),
    primaryDocument: filings.map(() => 'company.htm'),
    acceptanceDateTime: filings.map(([, , filed]) => filed + 'T22:00:00Z'),
  };
  const submissions = {cik: Number(cik), name: row.name, tickers: [row.symbol], sic: '3571', filings: {recent}};
  const values = [950, 120, 65, 20, 100, 60, 50, 10, 300, 300];
  const make = fn => filings.map(([accn, form, filed, end], index) => ({
    accn, form, filed, end, start: end.slice(0, 4) + '-01-01', val: fn(values[index]) * money,
  }));
  const shares = filings.map(([accn, form, filed, end], index) => ({
    accn, form, filed, end, val: (index === 0 ? 30 : 10) * money,
  }));
  const series = (unit, values) => ({units: {[unit]: values}});
  const facts = {cik: Number(cik), facts: {
    dei: {EntityCommonStockSharesOutstanding: series('shares', shares)},
    'us-gaap': {
      RevenueFromContractWithCustomerExcludingAssessedTax: series('USD', make(value => value * 3)),
      NetIncomeLoss: series('USD', make(value => value)),
      NetCashProvidedByUsedInOperatingActivities: series('USD', make(value => value * 2)),
      PaymentsToAcquirePropertyPlantAndEquipment: series('USD', make(value => value / 2)),
      WeightedAverageNumberOfDilutedSharesOutstanding: series('shares', make(() => 10)),
    },
  }};
  return {submissions, facts};
}

async function withCache(fn) {
  const directory = await mkdtemp(join(tmpdir(), 'books-us-valuation-history-'));
  try {
    const cache = join(directory, 'fundamentals', 'private');
    await mkdir(cache, {recursive: true});
    for (const [key, data] of Object.entries(syntheticFilings())) {
      await writeFile(join(cache, key + '-' + cik + '.json.gz'), gzipSync(JSON.stringify({readAt: fetchedAt, body: JSON.stringify(data)})));
    }
    const forward=join(directory,'raw','history');
    await mkdir(forward,{recursive:true});
    await writeFile(join(forward,'TEST.json.gz'),gzipSync(JSON.stringify({sourceId:source.id,bars:prices})));
    return await fn(directory);
  } finally { await rm(directory, {recursive: true, force: true}); }
}

const prices = [
  {date: end120, close: 110}, {date: end60, close: 100}, {date: asOf, close: 65},
];
const quote = (bars = prices, extra = {}) => new Map([[row.symbol, {bars, fetchedAt, adjustment: 'none', ...extra}]]);
const exercise = (directory, options = {}) => attachValuationHistory(fundamentals, {
  directory, reference, asOf, calendar, source, loadQuotes: async () => quote(), ...options,
});

test('PIT history uses exact trading-session anchors and excludes after-close amended earnings and share count', async () => {
  await withCache(async directory => {
    const result = await exercise(directory, {loadQuotes: async stocks => {
      assert.deepEqual(stocks, [{symbol: 'TEST'}]);
      return quote();
    }});
    const sixty = result.rows[0].valuationHistory.windows[60];
    const long = result.rows[0].valuationHistory.windows[120];
    assert.equal(result.rows[0].valuationHistory.status, 'ready');
    assert.equal(sixty.startDate, end60);
    assert.equal(long.startDate, end120);
    assert.equal(sixty.endDate, asOf);
    assert.equal(sixty.startPe, 1000 / 115);
    assert.equal(sixty.endPe, 650 / 160);
    assert.equal(sixty.priceChangePct, -35);
    assert(Math.abs(sixty.peChangePct - (650 / 160 / (1000 / 115) - 1) * 100) < 1e-9);
    assert(Math.abs(sixty.earningsChangePct - (160 / 115 - 1) * 100) < 1e-9);
    assert.equal(sixty.startReportPeriod, '2026-06-30');
    assert.equal(sixty.endReportPeriod, '2026-09-30');
    assert.equal(sixty.endFilingDate, '2026-11-10');
    assert.equal(sixty.marketCapChangePct, -35);
    assert.equal(result.valuationHistory.candidateCount, 1);
    assert.deepEqual(result.valuationHistory.comparedByWindow, {60: 1, 120: 1});
    assert.equal(result.rows[0].metrics.normalizedPe, 5);
  });
});

test('nominal and forward histories detect a split after the latest reported share count',async()=>{
  await withCache(async directory=>{
    const splitPrices = [prices[0],prices[1],{date:asOf,close:prices[2].close/4}];
    const forward = splitPrices.map(bar=>({...bar,close:bar.date===asOf?bar.close:bar.close/4}));
    await writeFile(join(directory,'raw','history','TEST.json.gz'),gzipSync(JSON.stringify({sourceId:source.id,bars:forward})));
    const result=await exercise(directory,{loadQuotes:async()=>quote(splitPrices)});
    assert.equal(result.valuationHistory.candidateCount,0);
    assert.equal(result.rows[0].valuationHistory.windows[60].status,'pending');
    assert.match(result.rows[0].valuationHistory.windows[60].reason,/拆并股/);
  });
});

test('missing exact nominal bars, SPY gaps and unusable optional quote source preserve other results', async () => {
  await withCache(async directory => {
    const partial = await exercise(directory, {loadQuotes: async () => quote(prices.slice(1))});
    assert.equal(partial.valuationHistory.status, 'partial');
    assert.equal(partial.rows[0].valuationHistory.windows[120].status, 'pending');
    assert.equal(partial.rows[0].valuationHistory.windows[120].startDate, end120);
    assert.equal(partial.rows[0].valuationHistory.windows[60].status, 'ready');
    const gap = await exercise(directory, {reference: reference.filter(value => value.date !== reference.at(-24).date)});
    assert.equal(gap.valuationHistory.compared, 0);
    const denied = await exercise(directory, {source: {...source, derivedPublic: false}, loadQuotes: async () => assert.fail()});
    assert.equal(denied.valuationHistory.status, 'pending');
    const forward = await exercise(directory, {loadQuotes: async () => quote(prices, {adjustment: 'forward'})});
    assert.equal(forward.valuationHistory.candidateCount, 0);
    const failed = await exercise(directory, {loadQuotes: async () => { throw new Error('unavailable'); }});
    assert.equal(failed.valuationHistory.status, 'pending');
    assert.equal(failed.rows[0].metrics.normalizedPe, 5);
    assert.equal(failed.rows[0].valuationHistory.windows[60].peChangePct, undefined);
    const {submissions} = syntheticFilings();
    submissions.filings.recent.accessionNumber[1] = null;
    const malformed = {readAt: fetchedAt, body: JSON.stringify(submissions)};
    await writeFile(join(directory, 'fundamentals', 'private', 'submissions-' + cik + '.json.gz'), gzipSync(JSON.stringify(malformed)));
    const missingFiling = await exercise(directory);
    assert.equal(missingFiling.valuationHistory.compared, 0);
    assert.equal(missingFiling.rows[0].metrics.normalizedPe, 5);
  });
});
