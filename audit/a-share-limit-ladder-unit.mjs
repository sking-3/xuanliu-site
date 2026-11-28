import assert from 'node:assert/strict';
import test from 'node:test';
import {analyzeDailyPrefix} from '../server/a-share-daily-setups.mjs';
import {createLimitLadder} from '../server/a-share-limit-ladder.mjs';
import {prepare} from '../server/a-share-pattern-regimes.mjs';

test('near-limit ladder groups adjacent trading dates and preserves incomplete prior-cohort outcomes', () => {
  const dates = ['2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23'];
  const bar = (date, close) => ({date, open: close, high: close, low: close, close, volume: 1000});
  const reference = {bars: dates.map(date => bar(date, 100)), fetchedAt: '2026-11-23T08:00:00Z'};
  const position = {day: dates.at(-1), byCode: {}, market: {coverage: {total: 6}}};
  const ladder = createLimitLadder(reference, position);

  function add(index, prices, risk = false) {
    const stock = {code: `${600000 + index}.SH`, name: risk ? 'ST合成' : '合成', listingDate: '2020-01-01'};
    const bars = prices.flatMap((price, i) => price === null ? [] : [bar(dates[i], price)]);
    const source = {bars, fetchedAt: `2026-11-23T08:0${index}:00Z`};
    if (!risk) {
      const series = prepare(bars, dates);
      series.referenceBars = reference.bars;
      position.byCode[stock.code] = {...analyzeDailyPrefix(series, dates.length - 1, stock), sourceFetchedAt: source.fetchedAt};
    }
    ladder.observe(stock, source);
  }

  add(0, [10, 10, 10, 10, 10, 10, 11, 12.1]);
  add(1, [10, 10, 10, 10, 10, 10, 11, 10.45]);
  add(2, [10, 10, 10, 10, 10, 10, 11, null]);
  add(3, [10, 10, 10, 10, null, 10, 11, 11.22]);
  add(4, [10, 10, 10, 10, 10, 10, 10, 11]);
  add(5, [10, 10, 10, 10, 10, 10, 11, 12.1], true);

  const result = ladder.finish();
  assert.equal(result.previousDay, '2026-11-20');
  assert.equal(result.fetchedAt, '2026-11-23T08:04:00Z');
  assert.deepEqual(result.coverage, {total: 6, currentComparable: 4, currentUnknown: 1, currentExcluded: 1, priorComparable: 5, priorUnknown: 0, priorExcluded: 1});
  assert.deepEqual(result.sections.map(({boards, count, onePriceCount, priorCount, comparable, continued}) =>
    [boards, count, onePriceCount, priorCount, comparable, continued]), [[1, 1, 1, 3, 2, 1], [2, 1, 1, 0, 0, 0], [null, 0, 0, 1, 1, 0]]);
  assert(Math.abs(result.sections[0].meanReturnPercent - 2.5) < 1e-10);
  assert(Math.abs(result.sections[0].medianReturnPercent - 2.5) < 1e-10);
  assert.equal(result.sections[1].medianReturnPercent, null);
  assert(Math.abs(result.sections[2].medianReturnPercent - 2) < 1e-10);
  assert.doesNotMatch(JSON.stringify(result), /"bars"|"returns"/);
});
