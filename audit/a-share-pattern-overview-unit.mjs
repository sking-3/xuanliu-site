import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import catalogue from '../screening/trend-patterns.js';
import {fixedMatches, prepare} from '../server/a-share-pattern-regimes.mjs';
import {precomputePatternOverview, readPatternOverview} from '../server/a-share-pattern-overview.mjs';

const dates = Array.from({length: 85}, (_, index) => new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10));
const day = dates.at(-1);
const batch = {generation: '2026-03-26-100', sourceId: 'test-qfq-archive', day, asOf: day + 'T15:00:00+08:00'};

function bars(multiplier = 1, reverse = false) {
  return dates.map((date, index) => {
    const close = multiplier * (index < 84 ? 100 + Math.sin(index / 3) : 110);
    const price = reverse ? multiplier * 220 - close : close;
    return {date, open: price, high: price + 0.5, low: price - 0.5, close: price, volume: multiplier * (2000 + index % 10 * 100)};
  });
}

function record(code, sourceBars, {status = 'ready', name = code} = {}) {
  return {stock: {code, name}, source: {sourceId: batch.sourceId, day, status, adjustment: 'qfq', bars: sourceBars}};
}

async function fixture(t, records) {
  const directory = await mkdtemp(join(tmpdir(), 'books-pattern-overview-test-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const historyFile = join(directory, 'history-all.ndjson');
  const ref = {code: '000300.SH', bars: bars()};
  const header = {schema: 'books.a-share.history.v1', ...batch, total: records.length, reference: ref};
  await writeFile(historyFile, [header, ...records].map(record => JSON.stringify(record)).join('\n'));
  const patterns = catalogue.definitions.map(({id, label}) => ({
    id, label, status: 'inactive', currentMatchCount: records.filter(({stock, source}) => source.status === 'ready'
      && !/ST|退市|退$/i.test(stock.name) && fixedMatches(prepare(source.bars, dates), dates.length - 1).includes(id)).length,
  }));
  const validationReport = {schema: 'books.a-share.pattern-regimes.v1', ...batch, patterns};
  return {directory, historyFile, validationReport, batch: {...batch, total: records.length}, now: () => Date.parse(day + 'T16:00:00+08:00')};
}

test('same-day roster contains unvalidated matches and keeps unknown history separate', async t => {
  const options = await fixture(t, [
    record('000001.SZ', bars()),
    record('000002.SZ', bars().slice(-20)),
    record('000003.SZ', [], {status: 'unavailable'}),
    record('000004.SZ', bars(), {name: 'ST测试'}),
  ]);
  await precomputePatternOverview(options);
  const response = await readPatternOverview({...options, pattern: 'close-breakout'});
  assert.deepEqual(response.coverage, {total: 4, patternReady: 1, similarityReady: 2, riskExcluded: 1, outsideMainboard: 0, patternUnavailable: 2, similarityUnavailable: 1});
  assert.equal(response.patterns.find(rule => rule.id === 'close-breakout').status, 'inactive');
  assert.equal(response.patterns.find(rule => rule.id === 'close-breakout').matchCount, 1);
  assert.equal(response.total, 1);
  assert.equal(response.matches[0].code, '000001.SZ');
  assert.equal(response.matches[0].formedAt, day);
  assert.equal(response.matches[0].preview.length, 12);
  assert.ok(response.matches[0].preview.every(candle => candle.length === 4 && candle.every(value => Number.isInteger(value) && Math.abs(value) <= 10)));
  assert.deepEqual(Object.keys(response.matches[0]).sort(), ['code', 'formedAt', 'name', 'preview']);
});

test('similarity normalizes price and volume, ranks deterministically, and withholds private vectors', async t => {
  const options = await fixture(t, [record('000001.SZ', bars()), record('000002.SZ', bars(2)), record('000003.SZ', bars(1, true)),
    record('000004.SZ', bars().slice(-15)), record('000005.SZ', bars(), {name: 'ST测试'})]);
  await precomputePatternOverview(options);
  const {similarity} = await readPatternOverview({...options, code: '000001.SZ'});
  assert.equal(similarity.coverage, 3);
  assert.equal(similarity.status, 'ready');
  assert.equal(similarity.rows.length, 2);
  const {preview, ...nearest} = similarity.rows[0];
  assert.deepEqual(nearest, {code: '000002.SZ', name: '000002.SZ', score: 100, pathScore: 100, volatilityScore: 100, volumeScore: 100});
  assert.deepEqual(preview.map(candle => candle[3]), similarity.preview.map(candle => candle[3]));
  assert.ok(similarity.rows[1].pathScore < 50);
  const unavailable = async code => (await readPatternOverview({...options, code})).similarity.status;
  assert.equal(await unavailable('000004.SZ'), 'insufficient_history');
  assert.equal(await unavailable('000005.SZ'), 'excluded_risk');
  assert.equal(await unavailable('000006.SZ'), 'not_in_universe');
  assert.equal((await readPatternOverview({...options, code: '688001.SH'})).status, 'invalid_query');
});

test('roster pagination stays bounded and absence of prior comparable history leaves formation date unknown', async t => {
  const rows = Array.from({length: 63}, (_, index) => record(String(index + 1).padStart(6, '0') + '.SZ', bars().slice(-61)));
  const options = await fixture(t, rows);
  await precomputePatternOverview(options);
  const first = await readPatternOverview({...options, pattern: 'close-breakout'});
  const last = await readPatternOverview({...options, pattern: 'close-breakout', page: 3});
  assert.equal(first.matches.length, 50);
  assert.equal(first.total, 63);
  assert.equal(first.matches[0].formedAt, null);
  assert.equal(last.page, 2);
  assert.equal(last.matches.length, 13);
  assert.equal(last.matches[0].code, '000051.SZ');
});

test('research receives ordinary aligned historical rows and publication only treats them as watches', async t => {
  const options = await fixture(t, [record('000001.SZ', bars()), record('000002.SZ', bars().slice(0, -1), {status: 'unavailable'})]);
  let scanned = 0;
  const row = {id: 'test', label: '测试观察', signalDay: day, trigger: 10, invalidation: 9, reasons: ['测试'], metrics: {distanceAtr: 1, riskAtr: 2}, qualified: true};
  await precomputePatternOverview({...options, createResearch: ({reference}) => ({
    scan(_stock, series) { scanned++; assert.equal(series.bars.length, reference.bars.length); return scanned === 1 ? Array(21).fill(row) : []; },
    finish: () => ({strategies: [{id: 'test', label: '测试观察', source: '测试条件'}]}),
  })});
  assert.equal(scanned, 2);
  const summary = await readPatternOverview(options);
  assert.equal(summary.research.counts.test, 21);
  assert.equal(summary.research.current.length, 20);
  assert.ok(summary.research.current.every(item => item.qualified === false));
  assert.equal((await readPatternOverview({...options, pattern: 'close-breakout'})).research, null);
});

test('binds the index to validated batch identity and rejects incomplete or conflicting archives', async t => {
  const options = await fixture(t, [record('000001.SZ', bars())]);
  await assert.rejects(precomputePatternOverview({...options, batch: {...options.batch, total: 2}}), /历史/);
  await assert.rejects(precomputePatternOverview({...options, validationReport: {...options.validationReport, day: '2026-03-25'}}), /验证报告/);
  const mismatched = {...options.validationReport, patterns: options.validationReport.patterns.map(row => ({...row, currentMatchCount: 0}))};
  await assert.rejects(precomputePatternOverview({...options, validationReport: mismatched}), /数量/);
  await precomputePatternOverview(options);
  await assert.rejects(readPatternOverview({...options, batch: {...options.batch, sourceId: 'different'}}), /索引/);
});
