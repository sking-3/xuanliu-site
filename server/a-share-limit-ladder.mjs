import {analyzeDailyPrefix} from './a-share-daily-setups.mjs';
import {prepare} from './a-share-pattern-regimes.mjs';

export function createLimitLadder(reference, position) {
  const dates = reference.bars.map(bar => bar.date);
  const priorIndex = dates.length - 2;
  if (priorIndex < 0 || dates.at(-1) !== position.day) {
    throw Error('近涨停梯队缺少同批相邻交易日');
  }

  const coverage = {
    total: 0, currentComparable: 0, currentUnknown: 0, currentExcluded: 0,
    priorComparable: 0, priorUnknown: 0, priorExcluded: 0
  };
  const groups = new Map();
  let fetchedAt = reference.fetchedAt;

  function groupFor(boards) {
    if (!groups.has(boards)) {
      groups.set(boards, {boards, count: 0, onePriceCount: 0, priorCount: 0, continued: 0, returns: []});
    }
    return groups.get(boards);
  }

  function observe(stock, source) {
    coverage.total++;
    const stockPosition = position.byCode[stock.code];
    if (!stockPosition) {
      coverage.currentExcluded++;
      coverage.priorExcluded++;
      return;
    }
    if (stockPosition.sourceFetchedAt !== source.fetchedAt) {
      throw Error('近涨停梯队与市场位置的个股日线读取时间不一致');
    }
    if (Date.parse(source.fetchedAt) > Date.parse(fetchedAt)) fetchedAt = source.fetchedAt;

    const current = stockPosition.limitUp;
    if (current.status === 'ready') coverage.currentComparable++;
    else if (current.status === 'excluded') coverage.currentExcluded++;
    else coverage.currentUnknown++;

    if (current.atLimit === true) {
      const group = groupFor(current.consecutiveCount);
      group.count++;
      if (current.onePrice === true) group.onePriceCount++;
    }

    const series = prepare(source.bars, dates);
    series.referenceBars = reference.bars;
    const {limitUp: prior} = analyzeDailyPrefix(series, priorIndex, stock);
    if (prior.status === 'ready') coverage.priorComparable++;
    else if (prior.status === 'excluded') coverage.priorExcluded++;
    else coverage.priorUnknown++;
    if (prior.atLimit !== true) return;

    const group = groupFor(prior.consecutiveCount);
    group.priorCount++;
    if (current.status !== 'ready') return;
    const {close, prevClose} = stockPosition.metrics;
    group.returns.push((close / prevClose - 1) * 100);
    if (current.atLimit === true) group.continued++;
  }

  function finish() {
    if (coverage.total !== position.market.coverage.total) {
      throw Error('近涨停梯队的名册覆盖与同批市场位置不一致');
    }
    const sections = [...groups.values()].sort((left, right) =>
      (left.boards ?? Infinity) - (right.boards ?? Infinity)
    ).map(({returns, ...group}) => {
      returns.sort((left, right) => left - right);
      const comparable = returns.length;
      const middle = Math.floor(comparable / 2);
      return {
        ...group,
        comparable,
        meanReturnPercent: comparable ? returns.reduce((total, value) => total + value, 0) / comparable : null,
        medianReturnPercent: comparable ? (returns[middle] + returns[Math.floor((comparable - 1) / 2)]) / 2 : null
      };
    });
    return {previousDay: dates[priorIndex], sections, coverage, fetchedAt, method: 'daily_close_ten_percent_proxy'};
  }

  return {observe, finish};
}
