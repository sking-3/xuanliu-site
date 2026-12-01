import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openStore } from '../server/a-share-daily.mjs';
import { collectExactLimitRecap, exactLimitDirectory, parseClosingQuotes, summarizeClosingLimits } from '../server/a-share-exact-limit-recap.mjs';
import { sourceId } from '../server/a-share-intraday-preselection.mjs';
import { withWorkerLock } from '../server/a-share-retention.mjs';

const day = '2026-12-01', previousDay = '2026-11-30';
const asOf = day + 'T07:00:00.000Z';
const now = () => Date.parse(day + 'T13:30:00.000Z');
const calendar = {
  clock: (_, time) => ({ date: new Date(time + 8 * 3600000).toISOString().slice(0, 10) }),
  latestClosed: (_, time) => ({ date: time < Date.parse(asOf) ? previousDay : day }),
};
const roster = [519, 520, 521, 522, 523, 525].map(code => ({ code: 600000 + code + '.SH', name: 'Example ' + code }));
const symbols = roster.map(({ code }) => 'sh' + code.slice(0, 6));

function quote(symbol, { close = '11.00', high = '11.00', low = '10.05', upper = '11.000', lower = '9.00', volume = '100', clock = '20261201161500', amountWan = '1213' } = {}) {
  const fields = Array(49).fill('');
  fields[2] = symbol.slice(2);
  [fields[3], fields[6], fields[30], fields[33], fields[34], fields[47], fields[48]] = [close, volume, clock, high, low, upper, lower];
  [fields[35], fields[36], fields[37]] = [`${close}/10000/12134000`, '10000', amountWan];
  return 'v_' + symbol + '="' + fields.join('~') + '";';
}

test('compares Tencent close and high against the same-day quote limit in whole cents', () => {
  const input = [
    quote(symbols[0], { low: '11.00' }),
    quote(symbols[1], { close: '10.99', amountWan: '12' }),
    quote(symbols[2], { close: '10.99', high: '10.99' }),
    quote(symbols[3], { upper: '0.000', lower: '0.00' }),
    quote(symbols[4], { upper: '10.999' }),
    quote(symbols[5], { volume: '0' }),
  ].join('\n');
  const rows = [...parseClosingQuotes(input, symbols, day, now()).values()];
  assert.deepEqual(rows.map(row => [row.status, row.result, row.onePrice]), [
    ['comparable', 'sealed', true], ['comparable', 'touched_unsealed', false],
    ['comparable', null, false], ['noLimit', undefined, undefined],
    ['invalid', undefined, undefined], ['untraded', undefined, undefined],
  ]);
  assert.equal(rows[0].sourceAt, '2026-12-01T08:15:00.000Z');
  assert.deepEqual(rows.slice(0, 2).map(({ closePrice, limitPrice, amountWan }) => [closePrice, limitPrice, amountWan]), [
    [11, 11, 1213], [10.99, 11, null],
  ]);
});

test('rejects quote identity corruption and counts date/time freshness explicitly', () => {
  const old = quote(symbols[0], { clock: '20261130161500' });
  const early = quote(symbols[1], { clock: '20261201145959' });
  const future = quote(symbols[2], { clock: '20261201213001' });
  const empty = 'v_' + symbols[3] + '="";';
  const rows = parseClosingQuotes([old, early, future, empty].join('\r\n'), symbols, day, now());
  assert.deepEqual([...rows.values()].map(row => row.status), ['stale', 'stale', 'invalid', 'missing']);
  assert.throws(() => parseClosingQuotes(empty + empty, symbols, day, now()), /证券身份/);
  assert.throws(() => parseClosingQuotes(quote('sh600989'), symbols, day, now()), /证券身份/);
});

test('does not promote a current seal to a confirmed first board without the previous trade-day observation', () => {
  const quotes = parseClosingQuotes(
    quote(symbols[0]) + quote(symbols[1]) + quote(symbols[2]) + quote(symbols[3], { close: '10.99' }), symbols, day, now(),
  );
  const prior = {
    status: 'partial',
    observedCodes: roster.filter((_, index) => index !== 2).map(row => row.code),
    stocks: [
      { code: roster[0].code, result: 'sealed', boards: 2, observedBoards: 2 },
      { code: roster[3].code, result: 'sealed', boards: null, observedBoards: 1 },
      { code: roster[4].code, result: 'sealed', boards: null, observedBoards: 1 },
    ],
  };
  const report = summarizeClosingLimits(roster, quotes, prior);
  assert.deepEqual(report.stocks.map(row => [row.result, row.boards, row.observedBoards]), [
    ['sealed', 3, 3], ['sealed', 1, 1], ['sealed', null, 1], ['touched_unsealed', null, null],
  ]);
  assert.deepEqual(report.prior, { status: 'partial', sealed: 3, comparable: 2, continued: 1, touchedUnsealed: 1 });
  assert.equal(report.coverage.missing, 2);
  assert.equal(summarizeClosingLimits(roster, quotes).prior.comparable, null);
});

async function sourceBatch(t) {
  const dir = await mkdtemp(join(tmpdir(), 'books-exact-limit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const marker = { generation: day + '-1796105231000', sourceId: 'tickflow-free-forward-v1', day, asOf, total: roster.length };
  const target = join(dir, 'generations', marker.generation);
  await mkdir(target, { recursive: true });
  await writeFile(join(dir, 'current.json'), JSON.stringify(marker));
  await writeFile(join(target, 'complete.json'), JSON.stringify({ ...marker, completed: true, fullMarket: true }));
  const db = openStore(join(dir, 'collector.sqlite'));
  db.prepare('INSERT INTO batches_v2 VALUES(?,?,?,?)').run(marker.sourceId, day, asOf, JSON.stringify({
    schema: 'books.a-share.universe.v1', day, universe: roster,
  }));
  db.close();
  return { dir, marker };
}

test('can freeze verified same-day data while the daily worker runs and keeps it on retries', async t => {
  const { dir, marker } = await sourceBatch(t);
  let requests = 0;
  const state = await withWorkerLock(dir, () => collectExactLimitRecap({ dir, now, calendar, fetch: async url => {
    requests++;
    assert.equal(url, 'https://qt.gtimg.cn/q=' + symbols.join(','));
    return new Response(quote(symbols[0]) + quote(symbols[1], { close: '10.99' }));
  } }));
  assert.equal(state.status, 'partial');
  const path = join(dir, exactLimitDirectory, 'days', day + '.json');
  const raw = await readFile(path, 'utf8'), report = JSON.parse(raw);
  assert.equal(report.previousDay, previousDay);
  assert.equal(report.generation, marker.generation);
  assert.equal(report.asOf, asOf);
  assert.equal(report.coverage.comparable, 2);
  assert.equal(report.coverage.missing, 4);
  assert.deepEqual(report.stocks.map(({ closePrice, limitPrice, amountWan }) => [closePrice, limitPrice, amountWan]), [
    [11, 11, 1213], [10.99, 11, 1213],
  ]);
  assert.doesNotMatch(raw, /"(?:open|close|high|low|upper|lower)":/);
  await collectExactLimitRecap({ dir, now, calendar, fetch: () => { throw Error('never called'); } });
  assert.equal(requests, 1);
  assert.equal(await readFile(path, 'utf8'), raw);
});

test('a Tencent refusal stops collection and future attempts share the existing source hold', async t => {
  const { dir } = await sourceBatch(t);
  let requests = 0;
  const fetch = async () => {
    requests++;
    return new Response('', { status: 429 });
  };
  assert.equal((await collectExactLimitRecap({ dir, now, calendar, fetch })).status, 'restricted');
  assert.equal((await collectExactLimitRecap({ dir, now, calendar, fetch })).status, 'restricted');
  assert.equal(requests, 1);
  await assert.rejects(readFile(join(dir, exactLimitDirectory, 'days', day + '.json')), { code: 'ENOENT' });
  const db = openStore(join(dir, 'collector.sqlite'));
  t.after(() => db.close());
  assert.equal(JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get('source-hold:' + sourceId).value).httpStatus, 429);
});
