import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSectorValue, observeSectorPrice, sectorBenchmark} from '../server/us-sector-value.mjs';

const asOf = '2026-11-25';
const sourceTime = asOf + 'T21:00:00.000Z';
const source = {
  id: 'test-provider', name: 'Test provider', sourceTime, dataAsOf: asOf,
  permissionsVerified: true, derivedPublic: true,
};
const dates = Array.from({length: 61}, (_, index) => new Date(Date.parse(asOf) - (60 - index) * 86400000).toISOString().slice(0, 10));
const reference = dates.map(date => ({date, close: 100}));
const benchmark = sectorBenchmark(reference, asOf);
const weakPrice = observeSectorPrice(dates.map((date, index) => ({date, close: 100 - index / 4})), benchmark);
const strongPrice = observeSectorPrice(reference, benchmark);

function row(index, overrides = {}) {
  return {
    symbol: 'TEST' + index, cik: String(index).padStart(10, '0'), sic: '3674', sicDescription: 'Semiconductors',
    industry: 'Information Technology', status: index === 1 ? 'candidate' : 'excluded', financialPassed: true,
    valuationStatus: index === 1 ? 'low_multiple' : 'not_low', asOf: '2026-09-30',
    sourceTime: '2026-10-30T22:00:00Z', sourceTimePrecision: 'timestamp',
    operatingCycle: {periodEnd: '2026-09-30', basis: 'fiscal_ytd', revenueGrowthPct: -9, profitGrowthPct: -12},
    valuationBasis: {priceAsOf: sourceTime, priceSource: source.id, financialPeriod: '2026-09-30'},
    metrics: {currency: 'USD', normalizedPe: index === 1 ? 10 : 20, normalizedFcfYield: index === 1 ? 8 : 4},
    ...overrides,
  };
}

function evaluate(rows, priceObservations = new Map(rows.map(stock => [stock.symbol, weakPrice])), overrides = {}) {
  return evaluateSectorValue({scope: {name: 'Reference pool', stale: false}, parameters: {maxReportAgeDays: 200}, rows}, {
    priceObservations, benchmark, asOf, source, ...overrides,
  });
}

test('sector price observations align 61 consecutive reference sessions and never fill gaps', () => {
  assert.equal(weakPrice.belowMa50, true);
  assert(Math.abs(weakPrice.return60Pct + 15) < 1e-10);
  assert(Math.abs(weakPrice.return20Pct - (85 / 90 - 1) * 100) < 1e-10);
  assert.equal(weakPrice.dollarVolume20, null);
  const dollars = observeSectorPrice(reference.map(bar => ({...bar, amount: 1e7, volume: 2e5})), benchmark);
  assert.equal(dollars.dollarVolume20, 1e7);
  assert.equal(dollars.dollarVolumeBasis, 'provider_amount');
  const proxy = observeSectorPrice(reference.map(bar => ({...bar, volume: 2e5})), benchmark);
  assert.equal(proxy.dollarVolume20, 2e7);
  assert.equal(proxy.dollarVolumeBasis, 'close_times_provider_volume_proxy');
  assert.equal(observeSectorPrice(reference.slice(1), benchmark), null);
  const wrongDay = reference.map((bar, index) => index === 2 ? {...bar, date: dates[1]} : bar);
  assert.equal(observeSectorPrice(wrongDay, benchmark), null);
  assert.equal(sectorBenchmark(wrongDay, asOf), null);
  assert.equal(sectorBenchmark(reference, '2026-11-27'), null);
});

test('trough and relative discounts both require source-backed evidence and count companies once', () => {
  const comparable = [1, 2, 3, 4, 5, 6].map(index => row(index));
  const duplicate = {...comparable[1], symbol: 'SECONDCLASS'};
  const unrelated = row(7, {sic: '3571', metrics: {currency: 'USD', normalizedPe: 1000, normalizedFcfYield: 0.01}});
  const result = evaluate([...comparable, duplicate, unrelated]);
  const sector = result.sectors.groups.find(group => group.name === 'Semiconductors');
  assert.equal(result.sectors.status, 'ready');
  assert.equal(sector.state, 'trough');
  assert.equal(sector.members, 6);
  assert.equal(sector.financialSamples, 6);
  assert.deepEqual(sector.financialPeriodRange, {first: '2026-09-30', last: '2026-09-30'});
  assert.equal(sector.candidates, 1);
  assert.deepEqual(result.sectors.candidateCounts, {confirmedRelative: 1, troughOpportunities: 1});
  const item = result.rows[0].sectorValue;
  assert.equal(item.peerCount, 5);
  assert.equal(item.peerMedianPe, 20);
  assert.equal(item.peerMedianPriceToFcf, 25);
  assert.equal(item.peDiscountPct, 50);
  assert.equal(item.fcfMultipleDiscountPct, 50);
  assert.equal(item.opportunity, true);
  assert.equal(result.rows[5].status, 'excluded');
});

test('same-close peer details remain available above the old low-multiple cut and never invent poor samples', () => {
  const stocks = Array.from({length: 8}, (_, index) => row(index + 1, {
    sources: [{name: 'SEC 10-Q', url: `https://www.sec.gov/Archives/edgar/data/${index}/latest.htm`}],
  }));
  stocks[0].sourceTime = '2026-11-25T22:00:00Z';
  const result = evaluate([...stocks, {...stocks[2], symbol: 'TEST3.SECOND'}]);
  const aboveThreshold = result.rows[1].sectorValue;
  assert.equal(aboveThreshold.state, 'not_candidate');
  assert.equal(aboveThreshold.peerCount, 6);
  assert.equal(aboveThreshold.peerDetails.length, 5);
  assert.equal(aboveThreshold.peerMedianPe, 20);
  assert.equal(aboveThreshold.peDiscountPct, 0);
  assert.deepEqual(aboveThreshold.peerDetails[0], {
    symbol: 'TEST3', pe: 20, priceToFcf: 25, financialPeriod: '2026-09-30', sourceTime: '2026-10-30T22:00:00Z',
    filingUrl: 'https://www.sec.gov/Archives/edgar/data/2/latest.htm',
  });
  assert(!aboveThreshold.peerSymbols.includes('TEST2'));
  assert(!aboveThreshold.peerSymbols.includes('TEST1'));
  assert(!aboveThreshold.peerSymbols.includes('TEST3.SECOND'));
  assert.equal(result.sectors.candidateCounts.confirmedRelative, 0);
});

test('relative discount uses independently qualified peer evidence even above the absolute cut',()=>{
  const stocks=[1,2,3,4,5,6].map(index=>row(index,{
    status:'excluded',valuationStatus:'not_low',
    metrics:{currency:'USD',normalizedPe:index===1?24:38,normalizedFcfYield:index===1?4:2},
  }));
  const qualified=evaluate(stocks).rows[0];
  assert.equal(qualified.status,'excluded');
  assert.equal(qualified.sectorValue.state,'confirmed_relative');
  stocks[0].financialPassed=false;
  assert.equal(evaluate(stocks).sectors.candidateCounts.confirmedRelative,0);
});

test('leadership is independently scoped to verified companies, with explicit profitability and price gates', () => {
  const stocks = [1, 2, 3, 4, 5, 6].map(index => row(index, {
    financialPassed: false,
    metrics: {currency: 'USD', revenueTtm: 7 - index, netIncomeTtm: 1, fcfTtm: index === 1 ? -1 : 1},
  }));
  const prices = new Map(stocks.map((stock, index) => [stock.symbol, observeSectorPrice(dates.map((date, day) => ({
    date, close: 100 + (2.8 - index) * day / 6, volume: index === 0 ? 10_000 : 200_000,
  })), benchmark)]));
  prices.set('DUPLICATE', prices.get('TEST2'));
  prices.set('TEST7', prices.get('TEST1'));
  const result = evaluate([...stocks, {...stocks[1], symbol: 'DUPLICATE'}, row(7, {stale: true})], prices);
  const [unprofitable, second, third, fourth] = result.rows.map(stock => stock.sectorValue);
  assert.equal(unprofitable.businessRank.rank, 1);
  assert.equal(unprofitable.businessRank.qualifies, false);
  assert.equal(second.businessRank.rank, 2);
  assert.equal(second.businessRank.sampleCount, 6);
  assert.equal(second.businessRank.qualifies, true);
  assert.equal(second.businessRank.financialPeriod, '2026-09-30');
  assert.equal(unprofitable.priceRank.qualifies, false);
  assert.equal(second.priceRank.rank, 2);
  assert.equal(second.priceRank.qualifies, true);
  assert.equal(second.priceRank.sampleCount, 6);
  assert(second.priceRank.industryExcess20Pp > 0);
  assert(second.priceRank.spyExcess60Pp > 0);
  assert.equal(second.priceRank.dollarVolumeBasis, 'close_times_provider_volume_proxy');
  assert.equal(third.priceRank.qualifies, true);
  assert.equal(fourth.priceRank.qualifies, false);
  assert(result.rows.slice(-2).every(stock => stock.sectorValue.businessRank === null && stock.sectorValue.priceRank === null));
  assert.equal(result.sectors.groups[0].businessSamples, 6);
  assert.equal(result.sectors.groups[0].priceLeaderSamples, 6);
  assert.deepEqual(result.sectors.leaderCounts, {businessLeaders: 2, priceLeaders: 2});
  const insufficient = evaluate(stocks.slice(0, 4), prices);
  assert(insufficient.rows.every(stock => stock.sectorValue.businessRank === null && stock.sectorValue.priceRank === null));
});

test('future filings, stale prices and other industries cannot supply missing peer observations', () => {
  const stocks = [1, 2, 3, 4, 5, 6, 7].map(index => row(index));
  stocks[4].sourceTime = '2026-11-25T22:00:00Z';
  stocks[5].valuationBasis.priceAsOf = '2026-11-24T21:00:00Z';
  stocks[6].sic = '3571';
  const result = evaluate(stocks);
  assert.equal(result.rows[0].sectorValue.state, 'insufficient_peers');
  assert.equal(result.rows[0].sectorValue.peerCount, 3);
  assert.equal(result.sectors.groups.find(group => group.name === 'Semiconductors').financialSamples, 5);
  assert.equal(result.rows[0].status, 'candidate');
  assert.equal(result.rows[0].sectorValue.opportunity, false);
});

test('relative undervaluation remains separate from a low sector, and price permission is enforced', () => {
  const stocks = [1, 2, 3, 4, 5, 6].map(index => row(index));
  const price = new Map(stocks.map(stock => [stock.symbol, strongPrice]));
  const relativeOnly = evaluate(stocks, price);
  assert.equal(relativeOnly.sectors.groups[0].state, 'weak_business');
  assert.equal(relativeOnly.rows[0].sectorValue.state, 'confirmed_relative');
  assert.equal(relativeOnly.rows[0].sectorValue.opportunity, false);

  stocks[0].metrics.normalizedFcfYield = 4.5;
  const oneRatio = evaluate(stocks, price);
  assert.equal(oneRatio.rows[0].sectorValue.state, 'peer_discount_not_met');
  assert.equal(oneRatio.sectors.candidateCounts.confirmedRelative, 0);

  const blocked = evaluate(stocks, price, {source: {...source, derivedPublic: false}});
  assert.equal(blocked.sectors.status, 'pending');
  assert.equal(blocked.sectors.groups.length, 0);
  assert.equal(blocked.rows[0].sectorValue, undefined);
});

test('precise SEC subindustries split a broad industry and keep missing filings in the coverage denominator', () => {
  const stocks = Array.from({length: 9}, (_, index) => row(index + 1, {
    sic: '3571', sicDescription: 'Electronic Computers', operatingCycle: index < 5 ? row(index + 1).operatingCycle : null,
  }));
  stocks.push(row(10), row(11, {sic: null}));
  const result = evaluate(stocks);
  const computers = result.sectors.groups.find(group => group.classificationCode === '3571');
  assert.equal(computers.name, 'Electronic Computers · SIC 3571');
  assert.equal(computers.members, 9);
  assert.equal(computers.priceSamples, 9);
  assert.equal(computers.financialSamples, 5);
  assert.equal(computers.state, 'pending');
  assert.equal(result.sectors.groups.find(group => group.classificationCode === '3674').members, 1);
  assert.equal(result.sectors.unclassifiedCompanyCount, 1);
});

test('miscellaneous business services cannot establish industry troughs or comparable valuation', () => {
  const stocks = [1, 2, 3, 4, 5, 6].map(index => row(index, {
    sic: '7389', sicDescription: 'Services-Business Services, NEC',
  }));
  const result = evaluate(stocks);
  const group = result.sectors.groups[0];
  assert.equal(group.members, 6);
  assert.equal(group.financialSamples, 6);
  assert.equal(group.state, 'pending');
  assert.equal(group.classificationVerified, false);
  assert.match(group.reasons[0], /缺主营业务证据/);
  assert.equal(result.rows[0].sectorValue.peerGroup.memberCompanies, 6);
  assert.equal(result.rows[0].sectorValue.state, 'insufficient_peers');
  assert.equal(result.rows[0].sectorValue.peerCount, 0);
  assert.equal(result.rows[0].sectorValue.peerMedianPe, null);
  assert.equal(result.rows[0].sectorValue.businessRank, null);
  assert.equal(result.rows[0].sectorValue.priceRank, null);
  assert.equal(result.rows[0].status, 'candidate');
  assert.deepEqual(result.sectors.candidateCounts, {confirmedRelative: 0, troughOpportunities: 0});
});
