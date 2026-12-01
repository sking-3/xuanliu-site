import {mkdtemp, rename, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readHistoryLines} from './a-share-entry-precompute.mjs';
import {fixedMatches, prepare} from './a-share-pattern-regimes.mjs';
import {readStoredJson} from './a-share-retention.mjs';
import {researchRankScore} from './a-share-strategy-research.mjs';

const schema = 'books.a-share.pattern-overview.v1';
const filename = 'pattern-overview-v1.json';
const identityKeys = ['generation', 'sourceId', 'day', 'asOf'];
const statuses = new Set(['effective', 'watch', 'insufficient', 'inactive']);
const mainboard = /^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
const sessionDate = /^\d{4}-\d{2}-\d{2}$/;
const pageSize = 50;
const previewBins = 12;
const similarityPolicy = Object.freeze({
  sessions: 20,
  limit: 20,
  weights: {path: 60, volatility: 25, volume: 15},
  preview: {bins: previewBins, stepPercent: 2, clipPercent: 20},
});
const byCode = (a, b) => a.code.localeCompare(b.code, 'en');
const sameBatch = (a, b) => identityKeys.every(key => a?.[key] === b[key]);
const average = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const round = value => Math.round(value * 10) / 10;

function validBar(bar) {
  return bar && ['open', 'high', 'low', 'close', 'volume'].every(key => Number.isFinite(bar[key]) && bar[key] > 0)
    && bar.high >= Math.max(bar.open, bar.close) && bar.low <= Math.min(bar.open, bar.close);
}

function center(values) {
  const mean = average(values);
  return values.map(value => value - mean);
}

function features(series, index) {
  const size = similarityPolicy.sessions;
  if (!series.validRange(index + 1 - size, index)) return null;
  const window = series.bars.slice(index + 1 - size, index + 1);
  const closes = window.map(bar => Math.log(bar.close));
  const centered = center(closes);
  const scale = Math.sqrt(average(centered.map(value => value ** 2)));
  const changes = center(closes.slice(1).map((value, offset) => value - closes[offset]));
  const quantize = value => Math.max(-10, Math.min(10, Math.round(value / 2)));
  return {
    path: scale > 1e-8 ? centered.map(value => value / scale) : centered.map(() => 0),
    volatility: Math.sqrt(average(changes.map(value => value ** 2))),
    volume: center(window.map(bar => Math.log(bar.volume))),
    preview: Array.from({length: previewBins}, (_, bin) => {
      const bar = window[Math.round(bin * (size - 1) / (previewBins - 1))];
      return ['open','high','low','close'].map(key => quantize((bar[key] / window[0].close - 1) * 100));
    }),
  };
}

function formationDates(series, dates, ids) {
  const pending = new Set(ids);
  const starts = new Map();
  for (let index = dates.length - 2; pending.size && index >= 60 && series.validRange(index - 60, index); index--) {
    const matched = new Set(fixedMatches(series, index));
    for (const id of pending) {
      if (matched.has(id)) continue;
      starts.set(id, dates[index + 1]);
      pending.delete(id);
    }
  }
  return Object.fromEntries(ids.map(id => [id, starts.get(id) ?? null]));
}

function checkBatch(batch) {
  if (!batch || !identityKeys.every(key => typeof batch[key] === 'string' && batch[key])
      || !sessionDate.test(batch.day) || !Number.isFinite(Date.parse(batch.asOf))
      || !Number.isSafeInteger(batch.total) || batch.total < 1 || batch.scope === 'historical-sample') {
    throw Error('形态总览需要已识别的同源主板日线批次');
  }
}

function validatePatterns(report, batch) {
  if (report?.schema !== 'books.a-share.pattern-regimes.v1' || !sameBatch(report, batch)
      || !Array.isArray(report.patterns) || report.patterns.length !== 16
      || new Set(report.patterns.map(row => row.id)).size !== 16
      || report.patterns.some(row => typeof row.id !== 'string' || !row.id || typeof row.label !== 'string'
        || !statuses.has(row.status) || !Number.isSafeInteger(row.currentMatchCount) || row.currentMatchCount < 0)) {
    throw Error('形态验证报告与总览批次不符');
  }
  return report.patterns;
}

/** Stream archived same-source history once. The private index retains no original bars. */
export async function precomputePatternOverview({historyFile, directory, batch, validationReport, createResearch, now = Date.now, signal}) {
  checkBatch(batch);
  const report = typeof validationReport === 'string' ? await readStoredJson(validationReport) : validationReport;
  const validationPatterns = validatePatterns(report, batch);
  const coverage = {total: batch.total, patternReady: 0, similarityReady: 0, riskExcluded: 0, outsideMainboard: 0};
  const seen = new Set();
  const rows = [];
  const researchCurrent = [];
  let dates, researcher;
  for await (const line of readHistoryLines(historyFile)) {
    signal?.throwIfAborted();
    const record = JSON.parse(line);
    if (!dates) {
      const reference = record.reference;
      if (record.schema !== 'books.a-share.history.v1' || !sameBatch(record, batch) || record.total !== batch.total
        || reference?.code !== '000300.SH' || !Array.isArray(reference.bars) || !reference.bars.length
        || reference.bars.length > 640 || reference.bars.at(-1).date !== batch.day
        || reference.bars.some((bar, i) => !validBar(bar) || !sessionDate.test(bar.date) || i > 0 && bar.date <= reference.bars[i - 1].date)) {
        throw Error('形态总览私有历史与批次或指数交易日历不一致');
      }
      dates = reference.bars.map(bar => bar.date);
      researcher = createResearch?.({reference, batch});
      continue;
    }
    const {stock, source} = record;
    if (!stock || typeof stock.code !== 'string' || !stock.code || typeof stock.name !== 'string' || seen.has(stock.code)
        || source?.sourceId !== batch.sourceId || source.day !== batch.day || !['ready', 'unavailable'].includes(source.status)
        || !Array.isArray(source.bars) || source.bars.some(bar => bar.date > batch.day)) {
      throw Error('形态总览发现重复证券或不同日期/来源的行情');
    }
    seen.add(stock.code);
    if (!mainboard.test(stock.code)) { coverage.outsideMainboard++; continue; }
    const identity = {code: stock.code, name: stock.name};
    if (/ST|退市|退$/i.test(stock.name)) {
      coverage.riskExcluded++;
      rows.push({...identity, matches: {}, similarity: null, availability: 'excluded_risk'});
      continue;
    }
    if (source.adjustment !== 'qfq') {
      rows.push({...identity, matches: {}, similarity: null});
      continue;
    }

    const series = prepare(source.bars, dates);
    const researchRows = researcher?.scan(stock, series, source) ?? [];
    for (const {id, label, signalDay, trigger, invalidation, reasons, metrics} of researchRows) {
      researchCurrent.push({code: stock.code, name: stock.name, id, label, signalDay, trigger, invalidation, reasons, metrics,
        rankScore: researchRankScore(metrics), qualified: false, actualFillVerified: false});
    }
    if (source.status !== 'ready') {
      rows.push({...identity, matches: {}, similarity: null});
      continue;
    }
    const index = dates.length - 1;
    const patternReady = series.validRange(index - 60, index);
    if (patternReady) coverage.patternReady++;
    const matched = patternReady ? fixedMatches(series, index) : [];
    const similarity = features(series, index);
    if (similarity) coverage.similarityReady++;
    rows.push({...identity, matches: formationDates(series, dates, matched), similarity});
  }
  if (!dates || seen.size !== batch.total) throw Error('形态总览证券名册不完整');

  const matchesByPattern = new Map(validationPatterns.map(rule => [rule.id, 0]));
  rows.sort(byCode);
  for (const row of rows) for (const id of Object.keys(row.matches)) matchesByPattern.set(id, matchesByPattern.get(id) + 1);
  const patterns = validationPatterns.map(({id, label, status, currentMatchCount}) => {
    const matchCount = matchesByPattern.get(id);
    if (matchCount !== currentMatchCount) throw Error('同批固定形态命中数量与原验证报告不一致');
    return {id, label, status, matchCount};
  });
  coverage.patternUnavailable = coverage.total - coverage.patternReady - coverage.riskExcluded - coverage.outsideMainboard;
  coverage.similarityUnavailable = coverage.total - coverage.similarityReady - coverage.riskExcluded - coverage.outsideMainboard;
  const validation = researcher?.finish() ?? null;
  const result = {
    schema,
    ...Object.fromEntries(identityKeys.map(key => [key, batch[key]])),
    computedAt: new Date(now()).toISOString(),
    coverage,
    patterns,
    rows,
    research: validation ? {definitions: validation.strategies.map(({id, label, rule, source}) => ({id, label, rule, source})), current: researchCurrent, validation} : null,
  };
  const stage = await mkdtemp(join(directory, '.pattern-overview-'));
  try {
    const file = join(stage, filename);
    await writeFile(file, JSON.stringify(result), {mode: 0o600});
    signal?.throwIfAborted();
    await rename(file, join(directory, filename));
  } finally {
    await rm(stage, {recursive: true, force: true});
  }
  return result;
}

function pathScore(a, b) {
  const distance = Math.sqrt(average(a.map((value, i) => (value - b[i]) ** 2)));
  return 100 / (1 + distance);
}

function score(a, b) {
  const path = pathScore(a.path, b.path);
  const larger = Math.max(a.volatility, b.volatility);
  const volatility = larger < 1e-8 ? 100 : 100 * Math.min(a.volatility, b.volatility) / larger;
  const volume = pathScore(a.volume, b.volume);
  const weights = similarityPolicy.weights;
  return {
    score: round((path * weights.path + volatility * weights.volatility + volume * weights.volume) / 100),
    pathScore: round(path),
    volatilityScore: round(volatility),
    volumeScore: round(volume),
  };
}

function similarStocks(rows, code, coverage) {
  const target = rows.find(row => row.code === code);
  const data = {queryCode: code, queryName: target?.name ?? null, preview: target?.similarity?.preview ?? null, coverage, policy: similarityPolicy, rows: []};
  if (!target) return {...data, status: 'not_in_universe'};
  if (!target.similarity) return {...data, status: target.availability ?? 'insufficient_history'};
  for (const row of rows) {
    if (row.code !== code && row.similarity) {
      data.rows.push({code: row.code, name: row.name, preview: row.similarity.preview, ...score(target.similarity, row.similarity)});
    }
  }
  data.rows.sort((a, b) => b.score - a.score || byCode(a, b));
  return {...data, status: 'ready', rows: data.rows.slice(0, similarityPolicy.limit)};
}

function publicResearch(research) {
  if (!research) return null;
  const counts = Object.fromEntries(research.definitions.map(({id}) => [id, 0]));
  for (const row of research.current) counts[row.id]++;
  const current = research.definitions.flatMap(({id}) => research.current.filter(row => row.id === id)
    .sort((a, b) => (b.rankScore ?? -1) - (a.rankScore ?? -1) || byCode(a, b)).slice(0, 20));
  return {...research, current, counts, limitPerStrategy: 20};
}

/** Serve bounded derived matches or relative scores; never return the private vectors. */
export async function readPatternOverview({directory, batch, pattern = null, code = null, page = 1}) {
  checkBatch(batch);
  const index = await readStoredJson(join(directory, filename));
  if (index?.schema !== schema || !sameBatch(index, batch) || index.coverage?.total !== batch.total
      || !Array.isArray(index.patterns) || !Array.isArray(index.rows)) throw Error('形态索引与所选批次不一致');
  if (pattern !== null && !index.patterns.some(rule => rule.id === pattern) || code !== null && !mainboard.test(code)
      || !Number.isSafeInteger(page) || page < 1) return {status: 'invalid_query'};
  const {generation, sourceId, day, asOf, computedAt, coverage, patterns, rows, research} = index;
  const matched = pattern === null ? [] : rows.filter(row => Object.hasOwn(row.matches, pattern));
  const selectedPage = Math.min(Math.max(1, Math.ceil(matched.length / pageSize)), page);
  const matches = matched.slice((selectedPage - 1) * pageSize, selectedPage * pageSize).map(row => ({
    code: row.code,
    name: row.name,
    formedAt: row.matches[pattern],
    preview: row.similarity?.preview ?? null,
  }));
  return {
    schema, status: 'ready', generation, sourceId, day, asOf, computedAt, coverage, patterns,
    selectedPattern: pattern, matches, total: matched.length, page: selectedPage, pageSize,
    similarity: code === null ? null : similarStocks(rows, code, coverage.similarityReady),
    research: pattern === null && code === null ? publicResearch(research) : null,
  };
}
