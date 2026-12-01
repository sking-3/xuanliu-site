import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {evaluateCompany} from './us-fundamentals.mjs';

const horizons = [60, 120];
const thresholdPct = 20;
const nominalSource = 'tickflow-free-us-nominal-v1';
const positive = value => Number.isFinite(value) && value > 0;
const dayMs = 86400000;

function sessionAnchor(calendar, day) {
  const close = calendar?.latestClosed('US', Date.parse(day + 'T23:59:59Z'));
  if (close?.date !== day || !Number.isFinite(Date.parse(close.closeTime))) return null;
  return {day, closeTime: close.closeTime, filingCutoff: new Date(Date.parse(day) - dayMs).toISOString().slice(0, 10)};
}

function tradingAnchors(reference, asOf, calendar) {
  const end = reference.at(-1)?.date === asOf ? sessionAnchor(calendar, asOf) : null;
  const start = Object.fromEntries(horizons.map(horizon => {
    const window = reference.slice(-horizon - 1);
    const consecutive = window.length === horizon + 1 && window.every((bar, index) =>
      !index || calendar?.previousTradingDate('US', bar.date) === window[index - 1].date);
    return [horizon, end && consecutive ? sessionAnchor(calendar, window[0].date) : null];
  }));
  return {start, end};
}

async function readSecCache(directory, key) {
  const encoded = await readFile(join(directory, key + '.json.gz'));
  const record = JSON.parse(gunzipSync(encoded).toString('utf8'));
  return {data: JSON.parse(record.body), readAt: record.readAt};
}

function valuationPoint(stock, anchor, bars, facts, submissions, parameters, readAt) {
  if (!anchor) return null;
  const close = bars.get(anchor.day);
  if (!positive(close)) return null;
  const basis = {close, asOf: anchor.closeTime, sourceId: nominalSource, permissionsVerified: true, derivedPublic: true};
  const {fundamental: row} = evaluateCompany({
    stock, facts, submissions, parameters, readAt, price: basis,
    now: Date.parse(anchor.closeTime), filingCutoff: anchor.filingCutoff,
  });
  const {normalizedPe: pe, normalizedNetIncome: earnings, normalizedFcfYield: fcfYield} = row.metrics;
  if (!row.filedAt || row.filedAt >= anchor.day || !row.valuationBasis || !positive(pe) ||
      !positive(earnings) || row.reasons.some(reason => ['sector_method_pending', 'financial_period_stale'].includes(reason.code))) return null;
  const cap = pe * earnings;
  if (!positive(cap)) return null;
  return {close, pe, earnings, cap, pfcf: positive(fcfYield) ? 100 / fcfYield : null, reportPeriod: row.asOf, filedAt: row.filedAt};
}

function changePct(before, after) {
  if (!positive(before) || !positive(after)) return null;
  const value = 100 * (after / before - 1);
  return Number.isFinite(value) ? value : null;
}

function pendingHistory(asOf, start, reason) {
  const windows = Object.fromEntries(horizons.map(horizon => [horizon, {
    status: 'pending', startDate: start[horizon]?.day ?? null, endDate: asOf, reason,
  }]));
  return {asOf, status: 'pending', windows};
}

function observeStock(stock, history, anchors, facts, submissions, parameters) {
  const {start, end} = anchors;
  const result = pendingHistory(end.day, start, '缺确切交易日报价或当时已申报的盈利、股本资料');
  const bars = new Map(history.bars.map(bar => [bar.date, bar.close]));
  const close = valuationPoint(stock, end, bars, facts.data, submissions.data, parameters, facts.readAt);
  if (!close) return result;
  let compared = 0;
  for (const horizon of horizons) {
    const open = valuationPoint(stock, start[horizon], bars, facts.data, submissions.data, parameters, facts.readAt);
    const peChangePct = changePct(open?.pe, close.pe);
    if (peChangePct === null) continue;
    compared++;
    result.windows[horizon] = {
      status: 'ready', startDate: start[horizon].day, endDate: end.day,
      startPe: open.pe, endPe: close.pe, peChangePct,
      priceChangePct: changePct(open.close, close.close),
      earningsChangePct: changePct(open.earnings, close.earnings),
      marketCapChangePct: changePct(open.cap, close.cap),
      startPfcf: open.pfcf, endPfcf: close.pfcf, pfcfChangePct: changePct(open.pfcf, close.pfcf),
      startReportPeriod: open.reportPeriod, endReportPeriod: close.reportPeriod,
      startFilingDate: open.filedAt, endFilingDate: close.filedAt,
    };
  }
  result.status = compared === horizons.length ? 'ready' : compared ? 'partial' : 'pending';
  result.quoteReadAt = history.fetchedAt;
  result.factsReadAt = facts.readAt || null;
  return result;
}

export async function attachValuationHistory(fundamentals, {directory, reference = [], asOf, calendar, source, loadQuotes, signal}) {
  const anchors = tradingAnchors(reference, asOf, calendar);
  const summary = {
    asOf, status: 'pending', requested: 0, compared: 0, candidateCount: 0,
    comparedByWindow: {60: 0, 120: 0},
    thresholdPct, adjustment: 'none', filingBasis: 'filed_before_trade_date',
    priceSource: nominalSource, financialSource: 'SEC companyfacts', reason: null,
  };
  let reason = '当前批次尚无可核对的估值记录';
  const rows = fundamentals.rows || [];
  const results = new Map();
  const finish = () => ({...fundamentals, valuationHistory: summary, rows: rows.map(row => ({
    ...row, valuationHistory: results.get(row.symbol) || pendingHistory(asOf, anchors.start, reason),
  }))});
  if (!anchors.end || !horizons.some(horizon => anchors.start[horizon]) ||
      source?.permissionsVerified !== true || source.derivedPublic !== true || source.dataAsOf !== asOf ||
      Date.parse(source.sourceTime) !== Date.parse(anchors.end.closeTime) || fundamentals.scope?.stale ||
      typeof loadQuotes !== 'function' || !fundamentals.parameters) {
    reason = summary.reason = '缺同批交易日、可公开派生行情或估值参数，估值历史待核验';
    return finish();
  }
  const eligible = rows.filter(row =>
    row.stale !== true && /^\d{10}$/.test(row.cik || '') && row.valuationBasis?.priceAsOf === source.sourceTime &&
    positive(row.metrics?.normalizedPe) && row.metrics.currency === 'USD' &&
    !row.reasons?.some(reason => reason.code === 'sector_method_pending'));
  summary.requested = eligible.length;
  if (!eligible.length) {
    summary.reason = reason;
    return finish();
  }
  const secDirectory = join(directory, 'fundamentals', 'private');
  let sourceUnavailable = false;
  for (let index = 0; index < eligible.length; index += 50) {
    signal?.throwIfAborted();
    const stocks = eligible.slice(index, index + 50);
    let prices;
    try {
      prices = await loadQuotes(stocks.map(({symbol}) => ({symbol})));
      if (!(prices instanceof Map)) throw new Error('不复权报价返回不完整');
    } catch {
      signal?.throwIfAborted();
      sourceUnavailable = true;
      break;
    }
    for (const stock of stocks) {
      signal?.throwIfAborted();
      const history = prices.get(stock.symbol);
      if (history?.adjustment !== 'none' || !Array.isArray(history.bars) ||
          !(Date.parse(history.fetchedAt) >= Date.parse(anchors.end.closeTime))) {
        results.set(stock.symbol, pendingHistory(asOf, anchors.start, '同批不复权报价待核验'));
        continue;
      }
      let observed;
      try {
        const facts = await readSecCache(secDirectory, 'facts-' + stock.cik);
        const submissions = await readSecCache(secDirectory, 'submissions-' + stock.cik);
        observed = observeStock(stock, history, anchors, facts, submissions, fundamentals.parameters);
      } catch {
        results.set(stock.symbol, pendingHistory(asOf, anchors.start, 'SEC 历史财报缓存或估值计算待核验'));
        continue;
      }
      results.set(stock.symbol, observed);
      if (observed.status !== 'pending') summary.compared++;
      for (const horizon of horizons) if (observed.windows[horizon].status === 'ready') summary.comparedByWindow[horizon]++;
      if (horizons.some(horizon => observed.windows[horizon].peChangePct <= -thresholdPct)) summary.candidateCount++;
    }
  }
  summary.status = summary.compared === eligible.length && horizons.every(horizon => summary.comparedByWindow[horizon] === eligible.length)
    ? 'ready' : summary.compared ? 'partial' : 'pending';
  summary.reason = sourceUnavailable ? '部分不复权报价暂不可用' :
    summary.status === 'ready' ? null : '部分股票缺少同日报价或当时已申报的盈利、股本资料';
  if (sourceUnavailable) reason = '同批不复权报价暂不可用';
  return finish();
}
