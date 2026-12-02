// Alpha158 formula reference: https://github.com/microsoft/qlib/blob/54355232463878d2eebb91fe0ee5fa7fa1f5976c/qlib/contrib/data/loader.py
// Qlib Copyright (c) Microsoft Corporation. MIT License.

const revision = '54355232463878d2eebb91fe0ee5fa7fa1f5976c';
const epsilon = 1e-12;
const factorDefinitions = [
  {id:'KSFT2', label:'收盘位置偏移', direction:1},
  {id:'KUP2', label:'上影线占比', direction:-1},
  {id:'STD20', label:'20日收盘价波动', direction:-1},
  {id:'RSV20', label:'20日价格区间位置', direction:1},
  {id:'CNTP20', label:'20日上涨占比', direction:1},
  {id:'VSUMD20', label:'20日成交量变化偏向', direction:1}
];
const baseWeight = .7;
export const qlibWindowSessions = 180;

export function alpha158FactorsAt(series, index) {
  const {bars, mas} = series;
  if (index < 20 || index >= bars.length || !series.validRange(index-20,index)) return null;
  const {open, high, low, close} = bars[index], average = mas.get(20)[index];
  let low20 = Infinity, high20 = -Infinity, squaredDeviation = 0;
  let upDays = 0, volumeIncrease = 0, volumeDecrease = 0;
  for (let day = index-19; day <= index; day++) {
    const bar = bars[day], previous = bars[day-1];
    const volumeChange = bar.volume - previous.volume;
    low20 = Math.min(low20,bar.low);
    high20 = Math.max(high20,bar.high);
    squaredDeviation += (bar.close-average) ** 2;
    upDays += Number(bar.close>previous.close);
    volumeIncrease += Math.max(volumeChange,0);
    volumeDecrease += Math.max(-volumeChange,0);
  }
  const volumeVariation = volumeIncrease+volumeDecrease;
  return {
    KSFT2:(2*close-high-low)/(high-low+epsilon),
    KUP2:(high-Math.max(open,close))/(high-low+epsilon),
    STD20:Math.sqrt(squaredDeviation/19)/close,
    RSV20:(close-low20)/(high20-low20+epsilon),
    CNTP20:upDays/20,
    VSUMD20:(volumeIncrease-volumeDecrease)/(volumeVariation+epsilon)
  };
}

function topPicks(candidates, ranks, topCount) {
  const originalRanks = ranks(candidates.map(row => row.score));
  const factorRanks = factorDefinitions.map(({id,direction}) =>
    ranks(candidates.map(row => direction*row.factors[id])));
  const percentile = rank => (rank-1)/(candidates.length-1);
  const scores = candidates.map((row,index) => {
    const factorPercentile = factorRanks.reduce((sum,field) => sum+percentile(field[index]),0)/factorRanks.length;
    return {row, score:baseWeight*percentile(originalRanks[index])+(1-baseWeight)*factorPercentile};
  });
  const codeOrder = (a,b) => a.code.localeCompare(b.code,'en');
  return {
    base:candidates.slice().sort((a,b) => b.score-a.score || codeOrder(a,b)).slice(0,topCount),
    factor:scores.sort((a,b) => b.score-a.score || codeOrder(a.row,b.row)).slice(0,topCount).map(({row}) => row)
  };
}

const arm = () => ({selected:0,filled:0,unfilled:0,missing:0,netPercent:null,drawdownPercent:null,unfilledPercent:null});

function measureDay(rows, horizon, total) {
  const fills = [];
  total.selected += rows.length;
  for (const row of rows) {
    const outcome = row.outcomes[horizon];
    if (outcome.status === 'simulated') fills.push(outcome);
    if (outcome.status === 'unfilled') total.unfilled++;
    if (outcome.status === 'missing') total.missing++;
  }
  total.filled += fills.length;
  return fills;
}

function summarizeHorizon(days, dates, horizon, minimumDays) {
  const base = arm(), factor = arm(), arms = {base,factor};
  const netTotals = {base:0,factor:0};
  let comparisonDays = 0, availableDays = 0, firstSignalDay = null, lastSignalDay = null;
  for (const {index,picks} of days) {
    if (index+horizon >= dates.length) continue;
    availableDays++;
    firstSignalDay ??= dates[index];
    lastSignalDay = dates[index];
    const baseFills = measureDay(picks.base,horizon,base);
    const factorFills = measureDay(picks.factor,horizon,factor);
    if (!baseFills.length || !factorFills.length) continue;
    comparisonDays++;
    for (const [method,fills] of [['base',baseFills],['factor',factorFills]]) {
      const stats = arms[method];
      netTotals[method] += fills.reduce((sum,fill) => sum+fill.returnPercent,0)/fills.length;
      stats.drawdownPercent = Math.max(stats.drawdownPercent ?? 0,...fills.map(fill => fill.drawdownPercent));
    }
  }
  for (const [method,stats] of Object.entries(arms)) {
    if (comparisonDays) stats.netPercent = netTotals[method]/comparisonDays;
    if (stats.selected) stats.unfilledPercent = stats.unfilled/stats.selected*100;
  }
  return {status:comparisonDays >= minimumDays ? 'comparison_ready' : 'insufficient',
    comparisonDays,availableDays,firstSignalDay,lastSignalDay,base,factor};
}

export function summarizeQlibStudy({groups,dates,first,definitions,policy,ranks}) {
  const {horizons,topCount,minimumDays,costPercent} = policy;
  return {
    schema:'books.a-share.qlib-study.v1', revision,
    factors:factorDefinitions.map(({id,label}) => ({id,label})),
    window:{firstDay:dates[first]||null,lastDay:dates[first] ? dates.at(-1) : null,sessions:Math.max(0,dates.length-first)},
    policy:{baseWeight,topCount,minimumDays,costPercent},
    strategies:definitions.map(({id,label}) => {
      const days = [];
      for (const [index,candidates] of groups.get(id)) {
        if (candidates.length > topCount) days.push({index,picks:topPicks(candidates,ranks,topCount)});
      }
      days.sort((a,b) => a.index-b.index);
      return {id,label,horizons:Object.fromEntries(horizons.map(horizon =>
        [horizon,summarizeHorizon(days,dates,horizon,minimumDays)]))};
    })
  };
}
