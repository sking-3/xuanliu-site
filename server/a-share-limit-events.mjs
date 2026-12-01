import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGuard, openStore } from './a-share-daily.mjs';
import { withWorkerLock, readStoredJson } from './a-share-retention.mjs';
import { openingAuctionSourceId, readOpeningAuction } from './a-share-limit-auction.mjs';
import { sealSourceId, sealSnapshotSourceId, sealSnapshotMaxDelayMs, readLimitSeals, readLimitSealSnapshot } from './a-share-limit-seals.mjs';

const schema = 'books.a-share.limit-events.v1';
const directory = 'limit-recap-events-v1';
const statuses = ['ready', 'partial', 'unavailable', 'restricted'];
const maxAuctionRequests = 120;
const stamp = time => new Date(time).toISOString();
const positive = value => Number.isFinite(value) && value > 0;
const count = value => Number.isSafeInteger(value) && value >= 0;
const sealClock = /^(?:09:25:[0-5]\d|09:[3-5]\d:[0-5]\d|10:[0-5]\d:[0-5]\d|11:(?:[0-2]\d:[0-5]\d|30:00)|1[34]:[0-5]\d:[0-5]\d|15:00:00)$/;
const auctionClock = /^09:25:0[0-3]$/;
const pathFor = (dir, day) => join(dir, directory, day + '.json');

function publicSeal(row, stock) {
  if (row?.result !== stock.result || !sealClock.test(row?.firstClock) ||
      !count(row.openCount) || !positive(row.closePrice) ||
      (positive(stock.closePrice) && stock.closePrice !== row.closePrice)) return null;
  const { firstClock, lastClock, openCount } = row;
  if (lastClock !== null && (!sealClock.test(lastClock) || lastClock < firstClock)) return null;
  if (stock.result === 'sealed' && lastClock !== null && (openCount === 0) !== (lastClock === firstClock)) return null;
  const seal = { result: row.result, closePrice: row.closePrice, firstClock, lastClock, openCount };
  if (row.result === 'sealed' && count(row.sourceBoards) && row.sourceBoards > 0) seal.sourceBoards = row.sourceBoards;
  return seal;
}

function publicAuction(row) {
  if (!auctionClock.test(row?.clock) || !positive(row.price) || !positive(row.amountYuan) ||
      !count(row.shares) || row.shares < 100 || row.shares % 100 !== 0) return null;
  return { clock: row.clock, price: row.price, shares: row.shares, amountYuan: row.amountYuan };
}

function normalizeReport(value, exact, now, sourceId, parse) {
  const captured = Date.parse(value?.capturedAt);
  if (value?.sourceId !== sourceId || !statuses.includes(value.status) ||
      !(captured >= Date.parse(exact.asOf) && captured <= now) || value.capturedAt !== stamp(captured) ||
      !value.byCode || typeof value.byCode !== 'object' || Array.isArray(value.byCode)) return null;
  const byCode = {};
  for (const stock of exact.stocks) {
    const row = parse(value.byCode[stock.code], stock);
    if (row) byCode[stock.code] = row;
  }
  const requested = exact.stocks.length;
  const matched = Object.keys(byCode).length;
  const sourceTime = Date.parse(value.sourceAt);
  const sourceAt = sourceTime >= Date.parse(exact.asOf) && sourceTime <= captured ? stamp(sourceTime) : null;
  if (sourceId === sealSnapshotSourceId && (!sourceAt || sourceTime >= Date.parse(exact.asOf) + sealSnapshotMaxDelayMs)) return null;
  const status = value.status === 'restricted' ? 'restricted' : matched === 0 ? 'unavailable' :
    matched === requested && value.status === 'ready' ? 'ready' : 'partial';
  return { sourceId, sourceAt, capturedAt: value.capturedAt, requested, matched, status, byCode };
}

export async function readLimitEvents({ dir, exact, now = Date.now() }) {
  try {
    const value = await readStoredJson(pathFor(dir, exact.day));
    if (value?.schema !== schema || value.day !== exact.day || value.generation !== exact.generation ||
        value.asOf !== exact.asOf) return null;
    return {
      seal: normalizeReport(value.seal, exact, now,
        value.seal?.sourceId === sealSnapshotSourceId ? sealSnapshotSourceId : sealSourceId, publicSeal),
      auction: normalizeReport(value.auction, exact, now, openingAuctionSourceId, publicAuction)
    };
  } catch {
    return null;
  }
}

function ticker(code) {
  return code.slice(-2).toLowerCase() + code.slice(0, 6);
}

async function save(path, value) {
  const temp = path + '.' + process.pid + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(value), { flag: 'wx', mode: 0o640 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function collectLimitEvents({
  dir, exact, now = Date.now, fetch = globalThis.fetch, wait, signal,
  collectSeals = readLimitSeals, collectSnapshot = readLimitSealSnapshot, collectAuction = readOpeningAuction
}) {
  if (!exact?.stocks.length) return { status: 'waiting' };
  const root = join(dir, directory);
  await mkdir(root, { recursive: true });
  return withWorkerLock(root, async () => {
    const old = await readLimitEvents({ dir, exact, now: now() });
    const db = openStore(join(dir, 'collector.sqlite'));
    const guarded = (sourceId, interval) => createGuard({ db, sourceId, interval, now, fetch, wait, signal });
    const held = sourceId => Boolean(db.prepare('SELECT value FROM settings WHERE key=?').get('source-hold:' + sourceId));
    const makeReport = (sourceId, byCode, complete, prior, parse, sourceAt = null) => normalizeReport({
      sourceId, sourceAt, byCode, capturedAt: stamp(now()), status: held(sourceId) ? 'restricted' : complete ? 'ready' : 'partial'
    }, exact, now(), sourceId, parse) ?? prior;
    let seal = old?.seal ?? null;
    let auction = old?.auction ?? null;
    try {
      if (!seal && held(sealSourceId)) seal = makeReport(sealSourceId, {}, false, null, publicSeal);
      if (!auction && held(openingAuctionSourceId)) auction = makeReport(openingAuctionSourceId, {}, false, null, publicAuction);
      if (seal?.status !== 'ready' && !held(sealSourceId)) {
        try {
          const result = await collectSeals({ day: exact.day, fetch: guarded(sealSourceId, 1800) });
          const prior = seal?.sourceId === sealSourceId ? seal.byCode : {};
          const next = makeReport(sealSourceId, { ...prior, ...result.byCode }, result.complete, seal, publicSeal);
          if (!seal?.matched || next?.matched >= seal.matched) seal = next;
        } catch (error) {
          signal?.throwIfAborted();
          if (!seal?.matched) seal = makeReport(sealSourceId, {}, false, seal, publicSeal);
          console.error('封板事件采集失败', error.message);
        }
      }
      if (!seal?.matched && !held(sealSourceId) && !held(sealSnapshotSourceId)) {
        try {
          const result = await collectSnapshot({ day: exact.day, fetch: guarded(sealSnapshotSourceId, 1800) });
          const byCode = {};
          for (const stock of exact.stocks) {
            const row = result.byCode[stock.code];
            if (row && positive(stock.closePrice) && stock.closePrice === row.closePrice) byCode[stock.code] = row;
          }
          const matched = Object.keys(byCode).length;
          const sealed = exact.stocks.filter(stock => stock.result === 'sealed').length;
          // An overnight page can retain the last pool. Require independent same-session closing-price agreement.
          if (matched > 0 && matched >= Object.keys(result.byCode).length * 0.8 && matched >= sealed * 0.5) {
            seal = makeReport(sealSnapshotSourceId, byCode, false, seal, publicSeal, result.sourceAt);
          }
        } catch (error) {
          signal?.throwIfAborted();
          console.error('封板快照采集失败', error.message);
        }
      }
      if (auction?.status !== 'ready' && !held(openingAuctionSourceId)) {
        const fetchAuction = guarded(openingAuctionSourceId, 2500);
        const byCode = { ...auction?.byCode };
        const pending = exact.stocks.filter(stock => !Object.hasOwn(byCode, stock.code)).slice(0, maxAuctionRequests);
        let failures = 0;
        for (const { code } of pending) {
          try {
            const row = await collectAuction({ ticker: ticker(code), day: exact.day, fetch: fetchAuction, signal });
            if (row) byCode[code] = row;
            failures = 0;
          } catch (error) {
            signal?.throwIfAborted();
            failures++;
            console.error('竞价采集失败', code, error.message);
            if (failures >= 2 || held(openingAuctionSourceId)) break;
          }
        }
        auction = makeReport(openingAuctionSourceId, byCode, true, auction, publicAuction);
      }
      signal?.throwIfAborted();
      await save(pathFor(dir, exact.day), {
        schema, day: exact.day, generation: exact.generation, asOf: exact.asOf, seal, auction
      });
      const summarize = report => report && { status: report.status, matched: report.matched, requested: report.requested };
      return { day: exact.day, seal: summarize(seal), auction: summarize(auction) };
    } finally {
      db.close();
    }
  });
}

async function main() {
  const dir = process.env.BOOKS_A_SHARE_DIR || '/var/lib/books/a-share-daily';
  const control = new AbortController();
  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, () => control.abort());
  const { readLimitRecap } = await import('./a-share-limit-recap.mjs');
  const { exact, expectedDay, expectedClosed } = await readLimitRecap({ dir });
  const day = process.argv[2];
  const value = exact && (day ? exact.day === day : expectedClosed && exact.day === expectedDay)
    ? await collectLimitEvents({ dir, exact, signal: control.signal }) : { status: 'waiting' };
  console.log(JSON.stringify(value));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
