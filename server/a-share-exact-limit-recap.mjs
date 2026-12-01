import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createGuard, openStore } from './a-share-daily.mjs';
import { quoteAmount, sourceId } from './a-share-intraday-preselection.mjs';
import { readStoredJson, withWorkerLock } from './a-share-retention.mjs';

export const exactLimitDirectory = 'limit-recap-exact-v1';
export const exactLimitSchema = 'books.a-share.exact-limit-recap.v1';
export const exactLimitStateSchema = 'books.a-share.exact-limit-recap.state.v1';
const codePattern = /^(?:60[0135]\d{3}\.SH|00[0123]\d{3}\.SZ)$/;
const require = createRequire(import.meta.url);
const stamp = time => new Date(time).toISOString();
const limitStates = ['comparable', 'missing', 'stale', 'untraded', 'noLimit', 'invalid'];
const quoteSymbol = code => code.slice(-2).toLowerCase() + code.slice(0, 6);
const sessionClose = day => Date.parse(day + 'T15:00:00+08:00');

function cents(value) {
  const match = /^(0|[1-9]\d{0,6})(?:\.(\d{1,2})0?)?$/.exec(value || '');
  return match ? 100 * Number(match[1]) + Number((match[2] || '').padEnd(2, '0')) : null;
}

export function parseClosingQuotes(body, symbols, day, receivedAt) {
  const requested = new Set(symbols), rows = new Map(), payload = body.trim();
  const pattern = /\s*v_((?:sh|sz)\d{6})="([^"\r\n]*)";/y;
  while (pattern.lastIndex < payload.length) {
    const match = pattern.exec(payload);
    if (!match || !requested.has(match[1]) || rows.has(match[1])) throw Error('腾讯收盘报价证券身份或格式异常');
    const [, symbol, raw] = match;
    const fields = raw.split('~'), clock = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(fields[30] || '');
    if (!raw) {
      rows.set(symbol, { status: 'missing' });
      continue;
    }
    if (fields[2] !== symbol.slice(2) || !clock) {
      rows.set(symbol, { status: 'invalid' });
      continue;
    }
    const [, year, month, date, hour, minute, second] = clock;
    const sourceDay = [year, month, date].join('-');
    const quoteAt = Date.parse(sourceDay + 'T' + [hour, minute, second].join(':') + '+08:00');
    if (!Number.isFinite(quoteAt) || quoteAt > receivedAt) {
      rows.set(symbol, { status: 'invalid' });
      continue;
    }
    if (sourceDay !== day || quoteAt < sessionClose(day)) {
      rows.set(symbol, { status: 'stale' });
      continue;
    }
    if (/^0+$/.test(fields[6] || '')) {
      rows.set(symbol, { status: 'untraded' });
      continue;
    }
    const [close, high, low, upper, lower] = [3, 33, 34, 47, 48].map(index => cents(fields[index]));
    if ([close, high, low].some(value => !Number.isSafeInteger(value) || value <= 0) ||
        high < close || low > close || !/^\d+$/.test(fields[6] || '')) {
      rows.set(symbol, { status: 'invalid' });
      continue;
    }
    if (upper === 0 && lower === 0) {
      rows.set(symbol, { status: 'noLimit' });
      continue;
    }
    if (!upper || !lower || lower >= upper || high > upper || low < lower) {
      rows.set(symbol, { status: 'invalid' });
      continue;
    }
    const result = close === upper ? 'sealed' : high === upper ? 'touched_unsealed' : null;
    const closePrice = close / 100;
    rows.set(symbol, {
      status: 'comparable', result, onePrice: result === 'sealed' && high === low, sourceAt: stamp(quoteAt),
      closePrice, limitPrice: upper / 100, amountWan: result ? quoteAmount(fields, closePrice) : null,
    });
  }
  return rows;
}

export function summarizeClosingLimits(roster, quotes, previous) {
  const observedCodes = [], stocks = [];
  const coverage = { total: roster.length, requested: roster.length, ...Object.fromEntries(limitStates.map(state => [state, 0])) };
  const before = new Set(previous?.observedCodes || []);
  const priorSealed = new Map((previous?.stocks || []).filter(row => row.result === 'sealed').map(row => [row.code, row]));
  const prior = previous
    ? { status: previous.status, sealed: priorSealed.size, comparable: 0, continued: 0, touchedUnsealed: 0 }
    : { status: 'unavailable', sealed: null, comparable: null, continued: null, touchedUnsealed: null };
  for (const { code, name } of roster) {
    const row = quotes.get(quoteSymbol(code));
    coverage[row?.status || 'missing']++;
    if (row?.status !== 'comparable') continue;
    observedCodes.push(code);
    const priorRow = priorSealed.get(code);
    if (priorRow) {
      prior.comparable++;
      if (row.result === 'sealed') prior.continued++;
      if (row.result === 'touched_unsealed') prior.touchedUnsealed++;
    }
    if (!row.result) continue;
    let boards = null, observedBoards = null;
    if (row.result === 'sealed') {
      boards = Number.isSafeInteger(priorRow?.boards) ? priorRow.boards + 1 : before.has(code) && !priorRow ? 1 : null;
      observedBoards = (priorRow?.observedBoards || 0) + 1;
    }
    stocks.push({
      code, name, result: row.result, sourceAt: row.sourceAt, onePrice: row.onePrice, boards, observedBoards,
      closePrice: row.closePrice, limitPrice: row.limitPrice, amountWan: row.amountWan,
    });
  }
  return { coverage, observedCodes, stocks, prior };
}

async function optional(path) {
  try { return await readStoredJson(path); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function saveJson(path, value) {
  const temp = path + '.' + process.pid + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(value), { flag: 'wx', mode: 0o640 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

async function frozenRoster(dir, db, day) {
  const current = await optional(join(dir, 'current.json'));
  if (!current || current.day !== day || !/^[0-9TZ-]{1,80}$/.test(current.generation || '') ||
      !current.generation.startsWith(day + '-') || Date.parse(current.asOf) !== sessionClose(day)) return null;
  const complete = await optional(join(dir, 'generations', current.generation, 'complete.json'));
  if (complete?.completed !== true || complete.fullMarket !== true ||
      ['generation', 'sourceId', 'day', 'asOf', 'total'].some(key => complete[key] !== current[key])) return null;
  const row = db.prepare('SELECT as_of,snapshot_json FROM batches_v2 WHERE source_id=? AND day=?').get(current.sourceId, day);
  const snapshot = row && JSON.parse(row.snapshot_json);
  if (row?.as_of !== current.asOf || snapshot?.schema !== 'books.a-share.universe.v1' ||
      snapshot.day !== day || !Array.isArray(snapshot.universe) || snapshot.universe.length !== complete.total ||
      complete.total < 1 || complete.total > 16384) return null;
  const roster = snapshot.universe.map(({ code, name }) => ({ code, name }));
  if (roster.some(({ code, name }) => !codePattern.test(code || '') || typeof name !== 'string' || !name.trim() || name.length > 80) ||
      new Set(roster.map(row => row.code)).size !== roster.length) throw Error('收盘归档的沪深主板名册证券身份异常');
  return { current, roster };
}

async function quoteBody(response) {
  if (!response.ok || !response.body) throw Error('腾讯收盘报价不可用');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 256 * 1024) throw Error('腾讯收盘报价超过读取上限');
    chunks.push(chunk);
  }
  return new TextDecoder('gb18030', { fatal: true }).decode(Buffer.concat(chunks, size));
}

const archived = (value, day) => value?.schema === exactLimitSchema && value.sourceId === sourceId && value.day === day &&
  ['ready', 'partial'].includes(value.status) && Array.isArray(value.observedCodes) && Array.isArray(value.stocks);

export async function collectExactLimitRecap({ dir, siteDir, now = Date.now, fetch = globalThis.fetch, calendar, wait, signal } = {}) {
  calendar ||= require(join(siteDir || process.env.BOOKS_SITE_DIR || '/opt/books/site', 'market-calendar.js'));
  const directory = join(dir, exactLimitDirectory), days = join(directory, 'days');
  await mkdir(days, { recursive: true });
  return withWorkerLock(directory, async () => {
    const startedAt = now(), day = calendar.clock('CN', startedAt)?.date || null;
    async function state(status, reason = null) {
      const value = { schema: exactLimitStateSchema, status, day, attemptAt: stamp(now()), reason };
      await saveJson(join(directory, 'status.json'), value);
      return value;
    }
    if (!day || calendar.latestClosed('CN', startedAt)?.date !== day) return state('waiting', '等待已经核验的当日交易收盘');
    const target = join(days, day + '.json');
    const old = await optional(target);
    if (archived(old, day)) return state(old.status);
    const db = openStore(join(dir, 'collector.sqlite'));
    try {
      const frozen = await frozenRoster(dir, db, day);
      if (!frozen) return state('waiting', '等待当日完成批次和沪深主板名册');
      const { current, roster } = frozen;
      const previousDay = calendar.latestClosed('CN', Date.parse(day + 'T00:00:00+08:00'))?.date || null;
      const previous = previousDay ? await optional(join(days, previousDay + '.json')) : null;
      const guarded = createGuard({ db, now, wait, sourceId, interval: 6500, signal, fetch: (url, options) => {
        if (calendar.clock('CN', now())?.date !== day) throw Error('收盘报价采集跨日，未发布');
        return fetch(url, options);
      } });
      const quotes = new Map();
      for (let offset = 0; offset < roster.length; offset += 100) {
        const symbols = roster.slice(offset, offset + 100).map(row => quoteSymbol(row.code));
        const response = await guarded('https://qt.gtimg.cn/q=' + symbols.join(','), { method: 'GET' });
        const body = await quoteBody(response);
        for (const [symbol, quote] of parseClosingQuotes(body, symbols, day, now())) quotes.set(symbol, quote);
      }
      const result = summarizeClosingLimits(roster, quotes, archived(previous, previousDay) ? previous : null);
      const { coverage } = result;
      if (!coverage.comparable) return state('unavailable', '当日收盘报价和涨停价无可比记录');
      const status = coverage.missing || coverage.stale || coverage.invalid ? 'partial' : 'ready';
      const capturedAt = stamp(now());
      if (calendar.clock('CN', Date.parse(capturedAt))?.date !== day) return state('unavailable', '收盘报价采集跨日，未发布');
      signal?.throwIfAborted();
      await saveJson(target, { schema: exactLimitSchema, status, day, generation: current.generation,
        asOf: current.asOf, basisSourceId: current.sourceId, sourceId, previousDay, capturedAt, ...result });
      return state(status);
    } catch (error) {
      if (signal?.aborted) throw error;
      const held = db.prepare('SELECT value FROM settings WHERE key=?').get('source-hold:' + sourceId);
      return state(held ? 'restricted' : 'unavailable', error.message);
    } finally {
      db.close();
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.env.BOOKS_A_SHARE_DIR || '/var/lib/books/a-share-daily';
  const control = new AbortController();
  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, () => control.abort());
  try {
    const value = await collectExactLimitRecap({ dir, signal: control.signal });
    console.log(JSON.stringify(value));
    if (value.status === 'unavailable') process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
