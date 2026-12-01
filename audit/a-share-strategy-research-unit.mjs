import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare} from '../server/a-share-pattern-regimes.mjs';
import {createStrategyResearch,researchRankScore,spearmanRankIC} from '../server/a-share-strategy-research.mjs';

const stock = {code:'600001.SH', name:'样本公司', listingDate:'2020-01-01'};
const dateAt = index => new Date(Date.UTC(2026,0,index+1)).toISOString().slice(0,10);

function bars(length = 85, stockNumber = 0) {
  return Array.from({length}, (_, index) => {
    const close = index < 50 ? 100 + 2 * Math.sin(index * 1.9) : 100 + .07 * Math.sin(index);
    const date = dateAt(index);
    if (index === 75) return {date,open:100.75,high:103,low:100.6,close:102.3 + stockNumber / 100,volume:1200 + stockNumber * 65};
    if (index === 76) return {date,open:102.6,high:104,low:102.3,close:103,volume:900};
    if (index === 77) return {date,open:103.2,high:104,low:102.8,close:103.8,volume:900};
    if ([78,79].includes(index)) return {date,open:100.9,high:102.3 + stockNumber / 100,low:100.4,close:101.8 + stockNumber / 100,volume:700};
    if (index >= 80) return {date,open:102.4,high:103.5,low:102.1,close:102.8 + stockNumber / 100,volume:900};
    return {date,open:close,high:close+.1,low:close-.1,close,volume:1000};
  });
}

function add(raw, items = [[stock,raw]]) {
  const reference = {bars:raw};
  const study = createStrategyResearch({reference});
  const rows = items.map(([symbol, prices, source]) => study.scan(symbol, prepare(prices, raw.map(bar => bar.date)),source));
  return {rows, report:study.finish()};
}

test('Band width alone never gives a signal; a later close above prior pressure and band gives a research observation', () => {
  assert.deepEqual(add(bars(75)).rows,[[]]);
  const {rows:[rows], report} = add(bars(76));
  assert.deepEqual(rows.map(row=>row.id),['bollinger-compression-breakout']);
  assert.equal(rows[0].signalDay,dateAt(75));
  assert.equal(rows[0].trigger,103);
  assert.ok(rows[0].invalidation<rows[0].trigger);
  assert.equal(rows[0].qualified,false);
  assert.equal(report.strategies[0].horizons[3].pending,1);
});

test('The first support retest is distinct from subsequent touches, and missing history cannot confirm it', () => {
  assert.deepEqual(add(bars(79)).rows[0].map(row=>row.id),['breakout-first-pullback']);
  assert.deepEqual(add(bars(80)).rows,[[]]);
  const raw = bars(79);
  assert.deepEqual(add(raw,[[stock,raw.filter(bar=>bar.date!==dateAt(77))]]).rows,[[]]);
  assert.deepEqual(add(raw,[[{...stock,name:' ST 样本'},raw],[{...stock,listingDate:'2026-03-16'},raw]]).rows,[[],[]]);
});

test('Simulated T+1 open and exit close consume only mature unbroken sessions and charge the fixed cost', () => {
  const raw = bars(), stats = add(raw).report.strategies[0].horizons[3];
  assert.equal(stats.simulated,1);
  assert.equal(stats.status,'insufficient');
  assert.equal(add(raw,[[stock,raw,{status:'unavailable'}]]).report.strategies[0].horizons[3].simulated,1);
  assert.deepEqual(add(bars(76),[[stock,bars(76),{status:'unavailable'}]]).rows,[[]]);
  const onePrice = raw.map((bar,index)=>index===76?{...bar,open:103,high:103,low:103,close:103}:bar);
  assert.equal(add(raw,[[stock,onePrice]]).report.strategies[0].horizons[3].unfilled,1);
  assert.equal(add(raw,[[stock,raw.filter(bar=>bar.date!==dateAt(77))]]).report.strategies[0].horizons[3].missing,1);
});

test('Spearman uses tied average ranks and abstains on constant or incomplete data', () => {
  assert.equal(spearmanRankIC([1,2,2,4],[1,3,3,4]),1);
  assert.equal(spearmanRankIC([1,2,3],[3,2,1]),-1);
  assert.equal(spearmanRankIC([1,1],[1,2]),null);
  assert.equal(spearmanRankIC([1,null],[1,2]),null);
  assert.equal(researchRankScore({return20:0,volumeRatio20:1,riskAtr:2}),50);
  assert.equal(researchRankScore({return20:0,volumeRatio20:1}),null);
});

test('Same-date top-ten comparison keeps an unfilled initial choice and charges costs on all other fills', () => {
  const reference = bars();
  const items = Array.from({length:12}, (_, index) => {
    const prices = bars(85,index);
    if (index===11) prices[76]={...prices[76],high:103,low:103,open:103,close:103};
    return [{...stock,code:String(600001+index)+'.SH'},prices];
  });
  const result = add(reference,items).report.strategies[0].horizons[3];
  assert.equal(result.simulated,11);
  assert.equal(result.unfilled,1);
  assert.equal(result.rankICDays,1);
  assert.equal(result.comparisonDays,1);
  assert.equal(result.comparedSignals,10);
  assert.equal(result.comparedFills,9);
  const expected = items.slice(0,10).reduce((sum,[_,raw])=>sum+(raw[78].close/raw[76].open-1)*100-.3,0)/10;
  assert.ok(Math.abs(result.codeOrderTop10Percent-expected)<1e-12);
  assert.equal(result.actualFillVerified,false);
});
