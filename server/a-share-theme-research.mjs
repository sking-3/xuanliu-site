import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStoredJson, withWorkerLock } from './a-share-retention.mjs';
import { createGuard, openStore } from './a-share-daily.mjs';

export const themeResearchSchema = 'books.a-share.theme-research.v1';
export const themeResearchDirectory = 'theme-research-v1';
const publishedSource = 'daytrading-monster-public-anomaly-v1';
const legacySource = 'supplied-legacy-theme-archive-v1';
const sourceLabels = {
  [publishedSource]: 'DayTrading Monster 公开归档（同花顺等行情）',
  [legacySource]: '龙头挖掘 2.2 旧复盘档案'
};
const snapshotUrl = 'https://daytrading.monster/api/chinastock-anomaly';
const tags = new Set(['大涨','大跌','涨停','跌停']);
const sourceTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const isDay = value => typeof value === 'string' && datePattern.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const tickerPattern = /^(?:\d{6}\.SH|\d{6}\.SZ|\d{6}\.BJ)$/;
const excerpt = (value, max = 60) => typeof value === 'string' && value.trim() && value.trim().length <= max &&
  !/[<>&\x00-\x1f\ufffd]/.test(value) ? value.trim() : null;
const change = value => Number.isFinite(value) && Math.abs(value) <= 1000 ? value : null;
const safeTotal = value => Number.isSafeInteger(value) && value >= 0 && value <= 20000;

function validateGroups(value) {
  if (!Array.isArray(value) || value.length > 300) return null;
  const groupNames = new Set();
  const groups = [];
  for (const group of value) {
    const name = excerpt(group?.name);
    if (!name || groupNames.has(name) || !Array.isArray(group.stocks) || group.stocks.length > 1000 ||
      group.count !== (group.stocks.length || null) ||
      (group.sampleCount !== null && (!safeTotal(group.sampleCount) || group.sampleCount < group.stocks.length)) ||
      (group.changePct !== null && change(group.changePct) === null)) return null;
    groupNames.add(name);
    const byCode = new Set();
    const stocks = [];
    for (const stock of group.stocks) {
      const name = excerpt(stock?.name);
      if (!name || !tickerPattern.test(stock.code) || byCode.has(stock.code) ||
        (stock.changePct !== null && change(stock.changePct) === null)) return null;
      byCode.add(stock.code);
      stocks.push({ code:stock.code, name, changePct:stock.changePct });
    }
    groups.push({ name, count:group.count, sampleCount:group.sampleCount, changePct:group.changePct, stocks });
  }
  return groups;
}

function validateArchive(value, day, now) {
  const { sourceId, sourceAt, capturedAt, eligible, matched, anomalySourceAt = null, anomalyCapturedAt = null,
    anomalies = [] } = value || {};
  if (value?.schema !== themeResearchSchema || value.day !== day || !Object.hasOwn(sourceLabels, sourceId) ||
    !sourceTime(capturedAt) || Date.parse(capturedAt) > now ||
    (sourceId === publishedSource && (!sourceTime(sourceAt) || sourceAt > capturedAt ||
      Date.parse(sourceAt) < Date.parse(day + 'T15:00:00+08:00') || !safeTotal(eligible) || !safeTotal(matched) ||
      matched > eligible)) ||
    (sourceId === legacySource && (sourceAt !== null || eligible !== null || matched !== null)) ||
    !Array.isArray(anomalies) || anomalies.length > 500 ||
    (anomalies.length > 0 && (!sourceTime(anomalySourceAt) || !sourceTime(anomalyCapturedAt) ||
      anomalySourceAt > anomalyCapturedAt || anomalyCapturedAt > capturedAt)) ||
    (anomalies.length === 0 && (anomalySourceAt !== null || anomalyCapturedAt !== null))) return null;
  const limitGroups = validateGroups(value.limitGroups);
  const activeGroups = validateGroups(value.activeGroups);
  const themeGroups = validateGroups(value.themeGroups);
  if (!limitGroups || !activeGroups || !themeGroups || !limitGroups.length && !activeGroups.length && !themeGroups.length && !anomalies.length ||
    (sourceId === publishedSource && matched !== new Set(limitGroups.flatMap(group => group.stocks.map(row => row.code))).size)) return null;
  const seen = new Set();
  for (const row of anomalies) {
    if (!tickerPattern.test(row?.code) || !excerpt(row.name) || !tags.has(row.label) || row.clock !== null ||
      (row.detail !== null && !excerpt(row.detail, 110)) || seen.has(row.code)) return null;
    seen.add(row.code);
  }
  return { schema:themeResearchSchema, day, sourceId, sourceLabel:sourceLabels[sourceId], sourceAt, capturedAt,
    eligible, matched, limitGroups, activeGroups, themeGroups, anomalySourceAt, anomalyCapturedAt,
    anomalies:anomalies.map(({ code, name, clock, label, detail }) => ({code, name, clock, label, detail})) };
}

export async function readThemeResearch({ dir, day, now = Date.now() }) {
  const root = join(dir, themeResearchDirectory);
  const files = await readdir(root, { withFileTypes:true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const availableDays = files.filter(file => file.isFile() && file.name.endsWith('.json')).map(file => file.name.slice(0, -5))
    .filter(value => isDay(value) && Date.parse(value + 'T15:00:00+08:00') <= now).sort().reverse();
  const selected = day || availableDays[0] || null;
  let archive = null;
  if (availableDays.includes(selected)) {
    archive = validateArchive(await readStoredJson(join(root, selected + '.json')).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    }), selected, now);
  }
  return { schema:themeResearchSchema, status:archive ? (archive.sourceId === legacySource ? 'historical' : 'partial') : 'unavailable',
    day:selected, availableDays, archive };
}

function group({ name, stocks = [], sampleCount = null, changePct = null }) {
  return { name, stocks, count:stocks.length || null, sampleCount, changePct };
}

function clockOnDay(value, day, now, afterClose = false) {
  const time = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || time > now ||
    new Date(time + 8 * 3600000).toISOString().slice(0, 10) !== day ||
    afterClose && time < Date.parse(day + 'T15:00:00+08:00')) return null;
  return new Date(time).toISOString();
}

function projectStock(value) {
  const { thscode:code, ticker, name, changePercent } = value || {};
  const clean = excerpt(name);
  if (!clean || !tickerPattern.test(code) || code.slice(0, 6) !== ticker) return null;
  return { code, name:clean, changePct:change(changePercent) };
}

function sourceGroups(value, allow) {
  const groups = [];
  const seen = new Set();
  for (const source of value) {
    const name = excerpt(source?.name);
    if (!name || seen.has(name) || !safeTotal(source.count) ||
      !Array.isArray(source.stocks) || source.stocks.length > source.count) continue;
    const stocks = new Map();
    for (const row of source.stocks) {
      const stock = projectStock(row);
      if (stock && allow(row, stock)) stocks.set(stock.code, stock);
    }
    seen.add(name);
    groups.push(group({ name, sampleCount:source.count, stocks:[...stocks.values()] }));
  }
  return groups;
}

export function buildThemeResearchArchive({ payload, day, exact, now = Date.now() }) {
  if (!isDay(day) || exact?.day !== day || !Array.isArray(exact.stocks) || payload?.ok !== true ||
    payload.schemaVersion !== 1 || payload.timezone !== 'Asia/Shanghai') return null;
  const { limitUpPool:pool, anomaly } = payload.latest || {};
  const poolAt = pool?.date === day && pool.available === true && pool.summary?.closeMergeReady === true &&
    pool.summary?.date === day && pool.asofBasis === 'source_updated_time' &&
    Array.isArray(pool.limitUpConcepts) && Array.isArray(pool.rows) && pool.rows.length <= 1000
    ? clockOnDay(pool.sourceUpdatedAt, day, now, true) : null;
  const anomalyFetched = anomaly?.date === day && anomaly.available === true && anomaly.lastAttemptFailed === false &&
    Array.isArray(anomaly.themes) && Array.isArray(anomaly.anomalies)
    ? clockOnDay(anomaly.fetchedAt, day, now, true) : null;
  const anomalyUpdated = anomalyFetched && clockOnDay(anomaly.sourceUpdatedAt, day, Date.parse(anomalyFetched));
  const sealed = new Map(exact.stocks.filter(stock => stock?.result === 'sealed').map(stock => [stock.code, stock]));
  const byCode = new Map((poolAt ? pool.rows : []).filter(row => row?.date === day && projectStock(row) &&
    Number.isFinite(row.lastPrice) && row.lastPrice > 0).map(row => [row.thscode, row]));
  const expected = exact.events?.seal?.byCode || {};
  const limitGroups = poolAt ? sourceGroups(pool.limitUpConcepts, (row, { code }) => {
    const record = sealed.get(code);
    if (!record || byCode.get(code)?.lastPrice !== row.lastPrice) return false;
    const price = record.closePrice ?? expected[code]?.closePrice;
    return !Number.isFinite(price) || price === row.lastPrice;
  }).sort((a, b) => (b.count || 0) - (a.count || 0)) : [];
  const themeGroups = anomalyUpdated ? sourceGroups(anomaly.themes, row => row.tag === '大涨' || row.tag === '涨停') : [];
  const activeGroups = themeGroups.map(({ name, sampleCount }) => group({ name, sampleCount }));
  const rows = new Map();
  for (const row of anomalyUpdated ? anomaly.anomalies : []) {
    const stock = projectStock(row);
    if (stock && tags.has(row.tag) && !rows.has(stock.code)) {
      const keywords = Array.isArray(row.keywords) ? row.keywords.slice(0, 3).map(value => excerpt(value, 30)).filter(Boolean) : [];
      rows.set(stock.code, {code:stock.code, name:stock.name, label:row.tag, clock:null, detail:keywords.join(' · ') || null});
    }
    if (rows.size >= 500) break;
  }
  return validateArchive({ schema:themeResearchSchema, day, sourceId:publishedSource, sourceAt:poolAt || anomalyFetched,
    capturedAt:new Date(now).toISOString(), limitGroups, activeGroups, themeGroups, eligible:sealed.size,
    anomalySourceAt:rows.size ? anomalyUpdated : null, anomalyCapturedAt:rows.size ? anomalyFetched : null,
    anomalies:[...rows.values()],
    matched:new Set(limitGroups.flatMap(group => group.stocks.map(row => row.code))).size }, day, now);
}

function legacyTicker(value) {
  if (/^(?:60[0135]|68[89])\d{3}$/.test(value)) return value + '.SH';
  if (/^(?:00[0-3]|30[01])\d{3}$/.test(value)) return value + '.SZ';
  if (/^(?:43|8[2379]|92)\d{4}$/.test(value)) return value + '.BJ';
  return null;
}

export function importLegacyThemeArchives({ limitData, activityText, now = Date.now() }) {
  const days = new Map();
  const get = day => {
    if (!days.has(day)) days.set(day, { limitGroups:[], activeGroups:[], themeGroups:[] });
    return days.get(day);
  };
  for (const [day, raw] of Object.entries(limitData || {})) {
    if (!isDay(day) || !raw || typeof raw !== 'object') continue;
    const record = get(day);
    for (const [title, members] of Object.entries(raw)) {
      const name = excerpt(title);
      if (!name || ['炸扳股票','炸板股票','大幅回撤','北交所','其他'].includes(name) || !Array.isArray(members)) continue;
      const found = new Map();
      for (const stock of members) {
        const code = legacyTicker(stock?.gpdm);
        const name = excerpt(stock?.gpmc);
        if (code && name && !found.has(code)) found.set(code, { code, name, changePct:null });
      }
      if (found.size) record.limitGroups.push(group({ name, stocks:[...found.values()] }));
    }
    record.limitGroups.sort((a, b) => b.count - a.count);
    record.themeGroups = record.limitGroups;
  }
  for (const line of (activityText || '').split(/\r?\n/)) {
    const [day, values] = line.split('=');
    if (!isDay(day) || !values) continue;
    const record = get(day);
    const groups = new Map();
    for (const value of values.split('|')) {
      const match = /^\d{6}!([^@]+)@([+-]?\d+(?:\.\d+)?)$/.exec(value.trim());
      const name = excerpt(match?.[1]);
      if (name && !groups.has(name)) groups.set(name, group({ name, changePct:change(Number(match[2])) }));
    }
    if (groups.size && !record.activeGroups.length) record.activeGroups = [...groups.values()];
  }
  return [...days].map(([day, record]) => validateArchive({ schema:themeResearchSchema, day, sourceId:legacySource,
    sourceAt:null, capturedAt:new Date(now).toISOString(), eligible:null, matched:null, ...record }, day, now)).filter(Boolean);
}

export async function storeThemeResearch({ dir, archive, now = Date.now() }) {
  const { day } = archive || {};
  if (!isDay(day) || !validateArchive(archive, day, now)) throw Error('题材归档验证失败');
  const root = join(dir, themeResearchDirectory);
  await mkdir(root, { recursive:true });
  await withWorkerLock(root, async () => {
    const path = join(root, day + '.json');
    const temp = path + '.' + process.pid + '.tmp';
    try {
      await writeFile(temp, JSON.stringify(archive), { flag:'wx', mode:0o640 });
      await rename(temp, path);
    } finally {
      await rm(temp, { force:true });
    }
  });
}

export async function collectThemeResearch({ dir, exact, fetch = globalThis.fetch, now = Date.now }) {
  if (!exact?.day) return { status:'waiting' };
  const prior = await readThemeResearch({ dir, day:exact.day, now:now() });
  if (prior.archive?.limitGroups.length && prior.archive?.anomalies.length) return prior;
  const response = await fetch(snapshotUrl, { signal:AbortSignal.timeout(10000), redirect:'error' });
  if (!response.ok || !response.body) return { status:'unavailable' };
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 2_000_000) return { status:'unavailable' };
    chunks.push(chunk);
  }
  const payload = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  const archive = buildThemeResearchArchive({ payload, day:exact.day, exact, now:now() });
  if (!archive) return { status:'unavailable' };
  await storeThemeResearch({ dir, archive, now:now() });
  return { status:'partial', day:archive.day, matched:archive.matched, eligible:archive.eligible };
}

async function main() {
  const dir = process.env.BOOKS_A_SHARE_DIR || '/var/lib/books/a-share-daily';
  const {readLimitRecap} = await import('./a-share-limit-recap.mjs');
  const {exact,expectedDay,expectedClosed} = await readLimitRecap({dir});
  if (!expectedClosed || exact?.day !== expectedDay) {
    console.log(JSON.stringify({status:'waiting'}));
    return;
  }
  const db = openStore(join(dir,'collector.sqlite'));
  try {
    const fetch = createGuard({db,fetch:globalThis.fetch,sourceId:publishedSource});
    const value = await collectThemeResearch({dir,exact,fetch});
    if (value.archive) delete value.archive;
    console.log(JSON.stringify(value));
  } finally {
    db.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch(error => {
    console.error('题材归档未更新',error.message);
    process.exitCode = 1;
  });
}
