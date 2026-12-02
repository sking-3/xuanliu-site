import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare} from '../server/a-share-pattern-regimes.mjs';
import {alpha158FactorsAt,summarizeQlibStudy} from '../server/a-share-qlib-factors.mjs';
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

test('Alpha158 uses 20 point-in-time changes and a 20-close sample deviation on a contiguous calendar', () => {
  const raw = Array.from({length:22}, (_,index) => {
    const close = 50+index, volume = index === 20 ? 130 : index%2 ? 100 : 110;
    return {date:dateAt(index),open:close-1,high:close+2,low:close-3,close,volume};
  });
  const dates = raw.map(bar => bar.date);
  const factors = alpha158FactorsAt(prepare(raw,dates),20);
  const expected = {
    KSFT2:1/(5+1e-12), KUP2:2/(5+1e-12), STD20:Math.sqrt(35)/70,
    RSV20:22/(24+1e-12), CNTP20:1, VSUMD20:20/(220+1e-12)
  };
  for (const [name,value] of Object.entries(expected)) {
    assert.ok(Math.abs(factors[name]-value)<1e-12,name);
  }
  assert.deepEqual(alpha158FactorsAt(prepare(raw.slice(0,21),dates),20),factors);
  assert.equal(alpha158FactorsAt(prepare(raw.slice(1),dates),20),null);
});

test('Qlib uses mature picks from the extended archive and leaves the original research window intact', () => {
  const reference = bars(230);
  const items = Array.from({length:12}, (_,index) => {
    const prices = bars(reference.length,index);
    if (index === 11) prices[76]={...prices[76],high:103,low:103,open:103,close:103};
    return [{...stock,code:String(600001+index)+'.SH'},prices];
  });
  const report = add(reference,items).report;
  assert.equal(report.window.firstDay,dateAt(170));
  assert.equal(report.strategies[0].horizons[3].comparisonDays,0);
  assert.equal(report.qlib.window.firstDay,dateAt(50));
  assert.equal(report.qlib.window.sessions,180);
  const {status,comparisonDays,availableDays,firstSignalDay,base} = report.qlib.strategies[0].horizons[3];
  assert.equal(status,'insufficient');
  assert.equal(availableDays,1);
  assert.equal(comparisonDays,1);
  assert.equal(firstSignalDay,dateAt(75));
  assert.equal(base.selected,10);
  assert.equal(base.filled,9);
  assert.equal(base.unfilled,1);
  assert.equal(base.missing,0);
  assert.equal(base.unfilledPercent,10);
  assert.ok(Math.abs(base.drawdownPercent-(1-(101.8+.02)/103.8)*100)<1e-12);
});

test('Qlib picks both top tens before measuring missing or blocked trades and drops immature dates', () => {
  const id = 'test-strategy', dates = Array.from({length:5},(_,index) => dateAt(index));
  const rows = Array.from({length:11},(_,index) => {
    const strength = index === 0 ? 10 : 0;
    return {code:String(600001+index)+'.SH',score:index,
      factors:{KSFT2:strength,KUP2:-strength,STD20:-strength,RSV20:strength,CNTP20:strength,VSUMD20:strength},
      outcomes:{3:[{status:'missing'},{status:'unfilled'}][index] ||
        {status:'simulated',returnPercent:index,drawdownPercent:index}}};
  });
  const ranks = values => values.map(value => 1+values.filter(item => item<value).length+
    (values.filter(item => item===value).length-1)/2);
  const result = summarizeQlibStudy({
    groups:new Map([[id,new Map([[0,rows],[2,rows]])]]),dates,first:0,definitions:[{id,label:'样本策略'}],
    policy:{horizons:[3],topCount:10,minimumDays:10,costPercent:.3},ranks
  }).strategies[0].horizons[3];
  assert.equal(result.availableDays,1);
  assert.equal(result.comparisonDays,1);
  assert.deepEqual(result.base,{selected:10,filled:9,unfilled:1,missing:0,netPercent:6,drawdownPercent:10,unfilledPercent:10});
  assert.deepEqual(result.factor,{selected:10,filled:9,unfilled:0,missing:1,netPercent:6,drawdownPercent:10,unfilledPercent:0});
});
