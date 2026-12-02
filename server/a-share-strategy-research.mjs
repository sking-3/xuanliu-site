import {policy as closePolicy} from './a-share-pattern-regimes.mjs';
import {alpha158FactorsAt,qlibWindowSessions,summarizeQlibStudy} from './a-share-qlib-factors.mjs';

const squeezeSource = 'https://github.com/fasiondog/hikyuu_hub/blob/main/sys/%E5%B8%83%E6%9E%97%E7%BA%BF%E6%8C%A4%E5%8E%8B%E7%AD%96%E7%95%A5/part.py';
const pullbackSource = 'https://github.com/fasiondog/hikyuu_hub/blob/main/sys/%E5%B8%83%E6%9E%97%E7%BA%BF%E5%9B%9E%E8%B8%A9%E7%AD%96%E7%95%A51/part.py';
const rankSource = 'https://github.com/stefan-jansen/alphalens-reloaded/blob/0.5.1/src/alphalens/performance.py';
const mainBoard = /^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
const riskName = /^(?:S?\*?ST)|退/i;
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const average = values => values.length ? mean(values) : null;
const clamp = value => Math.max(0, Math.min(100, value));

export const researchStrategyDefinitions = Object.freeze([
  Object.freeze({
    id: 'bollinger-compression-breakout',
    label: '布林收窄突破',
    rule: '20 日布林带先缩窄，随后收盘越过过去 20 日前高和前一日上轨，成交量至少为过去 20 日均量的 1.2 倍。',
    source: {project:'Hikyuu Hub', license:'MIT', url:squeezeSource}
  }),
  Object.freeze({
    id: 'breakout-first-pullback',
    label: '突破后首次回踩',
    rule: '前 1 至 8 个交易日曾放量突破 20 日压力，首次下探前压力附近，缩量阳线收复。',
    source: {project:'Hikyuu Hub', license:'MIT', url:pullbackSource}
  })
]);

export const strategyResearchPolicy = Object.freeze({
  windowSessions: 60, horizons: Object.freeze([3, 5]), topCount: 10, minimumDays: 10,
  minimumRankPairs: 5, costPercent: closePolicy.roundTripCostPercent
});

export function researchRankScore({return20, volumeRatio20, riskAtr} = {}) {
  if (![return20, volumeRatio20, riskAtr].every(Number.isFinite) || riskAtr < 0 || volumeRatio20 <= 0) return null;
  return .45 * clamp(50 + 2.5 * return20) + .30 * clamp(volumeRatio20 * 50) + .25 * clamp(100 - 25 * riskAtr);
}

function factsAt(series, index) {
  if (index < 20 || !series.validRange(index - 20, index)) return null;
  const {bars, volumes, mas} = series;
  const current = bars[index], ma20 = mas.get(20)[index];
  let variance = 0, priorHigh = -Infinity, trueRange = 0;
  for (let i = index - 20; i <= index; i++) {
    if (i > index - 20) variance += (bars[i].close - ma20) ** 2;
    if (i < index) priorHigh = Math.max(priorHigh, bars[i].high);
    if (i >= index - 13) trueRange += Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - bars[i - 1].close), Math.abs(bars[i].low - bars[i - 1].close));
  }
  const deviation = Math.sqrt(variance / 20), atr = trueRange / 14;
  const return20 = (current.close / bars[index - 20].close - 1) * 100;
  const return5 = (current.close / bars[index - 5].close - 1) * 100;
  const volumeRatio20 = current.volume / ((volumes[index] - volumes[index - 20]) / 20);
  const hot = return5 > closePolicy.maxReturn5 || return20 > closePolicy.maxReturn20 ||
    (current.close / ma20 - 1) * 100 > closePolicy.maxMa20Deviation;
  return {current, priorHigh, atr, return20, volumeRatio20, bandwidth: 400 * deviation / ma20,
    upperBand: ma20 + 2 * deviation, breakout: !hot && atr > 0 && current.high > current.low &&
      current.close > priorHigh && current.close > current.open && volumeRatio20 >= 1.2,
    hot};
}

function observation(definition, facts, invalidation, reasons) {
  const {current, atr, return20, volumeRatio20} = facts;
  if (!(invalidation > 0 && invalidation < current.close && current.close <= current.high && atr > 0)) return null;
  return {id: definition.id, label: definition.label, signalDay: current.date, trigger: current.high,
    invalidation, reasons, metrics: {return20, volumeRatio20, riskAtr: (current.close - invalidation) / atr,
      distanceAtr: (current.close - current.high) / atr}, qualified:false, actualFillVerified:false};
}

function dailyObservations(series, index, facts) {
  const today = facts[index], yesterday = facts[index - 1];
  if (!today || today.hot || !(today.atr > 0)) return [];
  const {current, atr} = today, rows = [];
  if (today.breakout && yesterday && current.close > yesterday.upperBand && yesterday.bandwidth <= 6) {
    const priorBands = facts.slice(index - 21, index - 1);
    if (priorBands.length === 20 && priorBands.every(Boolean) &&
        yesterday.bandwidth <= mean(priorBands.map(value => value.bandwidth)) * .75) {
      const invalidation = Math.min(today.priorHigh, current.low) - .5 * atr;
      const row = observation(researchStrategyDefinitions[0], today, invalidation,
        ['前一交易日布林带宽低于 6% 且不高于过去 20 个带宽均值的 75%', '收盘突破前 20 日最高价和前一交易日布林上轨，成交量至少为过去 20 日均量的 1.2 倍']);
      if (row) rows.push(row);
    }
  }
  if (current.high === current.low || current.close <= current.open || today.volumeRatio20 > 1) return rows;
  for (let anchor = index - 1; anchor >= index - 8 && anchor >= 20; anchor--) {
    const breakout = facts[anchor];
    if (!breakout?.breakout || !series.validRange(anchor, index)) continue;
    const floor = breakout.priorHigh * .985, upper = breakout.priorHigh * 1.015;
    if (current.low < floor || current.low > upper || current.close <= breakout.priorHigh) continue;
    if (series.bars.slice(anchor + 1, index).some(bar => bar.low <= upper)) continue;
    const row = observation(researchStrategyDefinitions[1], today, Math.min(breakout.priorHigh, current.low) - .5 * atr,
      ['前期放量突破日 '+breakout.current.date+'，首次回踩突破水平上下 1.5%', '回踩缩量，收阳并收复原突破水平']);
    if (row) rows.push(row);
    break;
  }
  return rows;
}

function simulatedOutcome(series, index, horizon) {
  const end = index + horizon;
  if (end >= series.bars.length) return {status:'pending'};
  if (!series.validRange(index, end)) return {status:'missing'};
  const bar = series.bars[index], next = series.bars[index + 1], exit = series.bars[end];
  if (next.high === next.low || next.open / bar.close >= 1.098) return {status:'unfilled'};
  if (exit.high === exit.low && exit.close < series.bars[end - 1].close) return {status:'unfilled'};
  let peak = next.open, drawdownPercent = 0;
  for (let day = index+1; day <= end; day++) {
    const close = series.bars[day].close;
    peak = Math.max(peak,close);
    drawdownPercent = Math.max(drawdownPercent,(1-close/peak)*100);
  }
  return {status:'simulated', returnPercent:(exit.close / next.open - 1) * 100 - strategyResearchPolicy.costPercent,drawdownPercent};
}

function ranks(values) {
  const sorted = values.map((value,index) => ({value,index})).sort((a,b)=>a.value-b.value);
  const output = Array(values.length);
  for (let start = 0; start < sorted.length;) {
    let end = start + 1;
    while (end < sorted.length && sorted[end].value === sorted[start].value) end++;
    for (let rank = start; rank < end; rank++) output[sorted[rank].index] = (start + end + 1) / 2;
    start = end;
  }
  return output;
}

// Alphalens Reloaded's factor_information_coefficient uses same-date Spearman ranks.
// Compute the statistic directly in Node with average ranks for tied values.
export function spearmanRankIC(scores, returns) {
  if (scores.length !== returns.length || scores.length < 2 ||
      !scores.every(Number.isFinite) || !returns.every(Number.isFinite)) return null;
  const xs = ranks(scores), ys = ranks(returns), midpoint = (xs.length + 1) / 2;
  let covariance = 0, varianceX = 0, varianceY = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i] - midpoint, y = ys[i] - midpoint;
    covariance += x * y; varianceX += x * x; varianceY += y * y;
  }
  return varianceX && varianceY ? covariance / Math.sqrt(varianceX * varianceY) : null;
}

function summarize(groups, horizon) {
  const {minimumDays, minimumRankPairs, topCount} = strategyResearchPolicy;
  const counts = {simulated:0, unfilled:0, missing:0, pending:0};
  const rankDays = [], rankedTop = [], codeOrderTop = [], equalWeight = [], sampleDays = [];
  let comparedSignals = 0, comparedFills = 0;
  for (const [day, candidates] of groups) {
    const executable = candidates.filter(candidate => candidate.outcomes[horizon].status === 'simulated');
    for (const candidate of candidates) counts[candidate.outcomes[horizon].status]++;
    if (executable.length) sampleDays.push(day);
    const scored = candidates.filter(candidate => Number.isFinite(candidate.score));
    const matched = executable.filter(candidate => Number.isFinite(candidate.score));
    if (matched.length >= minimumRankPairs) {
      const ic = spearmanRankIC(matched.map(item=>item.score),matched.map(item=>item.outcomes[horizon].returnPercent));
      if (ic !== null) rankDays.push(ic);
    }
    if (scored.length <= topCount) continue;
    const byCode = scored.slice().sort((a,b) => a.code.localeCompare(b.code,'en'));
    const ranked = byCode.slice().sort((a,b) => b.score-a.score).slice(0,topCount);
    const codeOrder = byCode.slice(0,topCount);
    // Select before looking at fills. Never replace an unfilled selection with another stock.
    const filledReturns = rows => rows.filter(item => item.outcomes[horizon].status === 'simulated')
      .map(item => item.outcomes[horizon].returnPercent);
    const rankedValues = filledReturns(ranked), codeValues = filledReturns(codeOrder), allValues = filledReturns(scored);
    comparedSignals += ranked.length;
    comparedFills += rankedValues.length;
    if (!rankedValues.length || !codeValues.length || !allValues.length) continue;
    rankedTop.push(mean(rankedValues)); codeOrderTop.push(mean(codeValues)); equalWeight.push(mean(allValues));
  }
  sampleDays.sort();
  return {status:rankDays.length >= minimumDays && rankedTop.length >= minimumDays ? 'comparison_ready' : 'insufficient',
    ...counts, signalDays:sampleDays.length, firstSignalDay:sampleDays[0]||null, lastSignalDay:sampleDays.at(-1)||null,
    rankICDays:rankDays.length, meanRankIC:average(rankDays), comparisonDays:rankedTop.length,
    rankedTop10Percent:average(rankedTop), codeOrderTop10Percent:average(codeOrderTop), equalWeightPercent:average(equalWeight),
    comparedSignals, comparedFills, actualFillVerified:false};
}

export function createStrategyResearch({reference, rankScore = researchRankScore} = {}) {
  const dates = reference.bars.map(bar => bar.date), last = dates.length - 1;
  const first = Math.max(40, last - strategyResearchPolicy.windowSessions + 1);
  const qlibFirst = Math.max(40,last-qlibWindowSessions+1);
  const groups = new Map(researchStrategyDefinitions.map(definition => [definition.id,new Map()]));
  const qlibGroups = new Map(researchStrategyDefinitions.map(definition => [definition.id,new Map()]));
  const maxHorizon = Math.max(...strategyResearchPolicy.horizons);
  const currentCounts = new Map(researchStrategyDefinitions.map(definition => [definition.id,0]));
  let stocks = 0;
  return {
    scan(stock, series, {status = 'ready'} = {}) {
      if (!mainBoard.test(stock.code) || riskName.test((stock.name||'').replace(/\s/g,'')) || !/^\d{4}-\d{2}-\d{2}$/.test(stock.listingDate||'')) return [];
      stocks++;
      const facts = Array(dates.length), startingIndex = Math.max(20, qlibFirst-21);
      const reserved = new Map(), qlibReserved = new Map(), current = [];
      for (let index = startingIndex; index <= last; index++) {
        facts[index] = factsAt(series, index);
        if (index < qlibFirst || index === last && status !== 'ready' || stock.listingDate > dates[index - 5]) continue;
        const observations = dailyObservations(series, index, facts);
        if (index === last) {
          for (const row of observations) currentCounts.set(row.id,currentCounts.get(row.id)+1);
          current.push(...observations);
        }
        const factors = observations.length ? alpha158FactorsAt(series,index) : null;
        for (const row of observations) {
          const original = index >= first && index > (reserved.get(row.id) ?? -1);
          const qlib = index > (qlibReserved.get(row.id) ?? -1);
          if (!original && !qlib) continue;
          const outcomes = Object.fromEntries(strategyResearchPolicy.horizons.map(horizon =>
            [horizon,simulatedOutcome(series,index,horizon)]));
          if (original) {
            reserved.set(row.id,index+maxHorizon);
            const byDay = groups.get(row.id);
            if (!byDay.has(dates[index])) byDay.set(dates[index],[]);
            byDay.get(dates[index]).push({code:stock.code,score:rankScore(row.metrics),outcomes});
          }
          if (qlib) {
            qlibReserved.set(row.id,index+maxHorizon);
            const score = researchRankScore(row.metrics);
            if (!Number.isFinite(score) || !factors || !Object.values(factors).every(Number.isFinite)) continue;
            const byDay = qlibGroups.get(row.id);
            if (!byDay.has(index)) byDay.set(index,[]);
            byDay.get(index).push({code:stock.code,score,factors,outcomes});
          }
        }
      }
      return current;
    },
    finish() {
      return {schema:'books.a-share.strategy-research.v1', policy:strategyResearchPolicy, eligibleStocks:stocks,
        researchOnly:true, eligibleForSelection:false, historicalMembershipVerified:false,
        window:{firstDay:dates[first]||null, lastDay:dates[last]||null},
        outcomeBasis:'信号日收盘确定；次日开盘至第 3/5 个交易日收盘；固定往返成本 0.30 个百分点；停牌缺口和保守推定无法成交单列',
        comparisonBasis:'固定规则回溯最近交易日。日内先选前十再看可模拟收益，正收益、排序相关和历史数据均不授予入选资格。旧榜同状态以代码作为基线。',
        rankSource:{project:'Alphalens Reloaded',license:'Apache-2.0',url:rankSource,method:'same-date-spearman-average-ranks'},
        qlib:summarizeQlibStudy({groups:qlibGroups,dates,first:qlibFirst,definitions:researchStrategyDefinitions,policy:strategyResearchPolicy,ranks}),
        strategies:researchStrategyDefinitions.map(definition => ({...definition,currentCount:currentCounts.get(definition.id),
          horizons:Object.fromEntries(strategyResearchPolicy.horizons.map(horizon=>[horizon,summarize(groups.get(definition.id),horizon)]))}))};
    }
  };
}
