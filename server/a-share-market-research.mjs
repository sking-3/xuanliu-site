import { createReadStream } from 'node:fs';
import { link, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { readStoredJson } from './a-share-retention.mjs';
import { sourceId } from './a-share-tickflow.mjs';
import { filename as contextFile, validateDecisionContext } from './a-share-decision-context.mjs';

export const marketResearchSchema = 'books.a-share.market-research.v1';
const directoryName = 'market-research-v1';
const binding = ['generation', 'day', 'asOf', 'sourceId'];
const generationPattern = /^\d{4}-\d{2}-\d{2}-[0-9TZ-]{1,64}$/;
const mainBoard = /^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
const states = ['watch', 'near_B', 'triggered_B'];
const windowSize = 100;
const pageSize = 50;
const maxDays = 120;
const timestamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
const stamp = value => new Date(value).toISOString();
const same = (value, batch) => binding.every(key => value?.[key] === batch[key]);
const positive = value => Number.isFinite(value) && value > 0;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const nameValid = value => typeof value === 'string' && value.trim().length > 0 && value.length < 120;

export function validMarketResearchDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(date) && stamp(date).slice(0, 10) === value;
}

async function optional(file) {
  try { return await readStoredJson(file); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'Z_DATA_ERROR' || error instanceof SyntaxError) return null;
    throw error;
  }
}

async function publishedBatches(dir, now, wanted) {
  const root = join(dir, 'generations');
  const entries = await readdir(root, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const names = entries.filter(entry => entry.isDirectory() && generationPattern.test(entry.name)).map(entry => entry.name);
  const days = [...new Set(names.map(name => name.slice(0, 10)))].sort().reverse().slice(0, maxDays);
  const selected = new Set(wanted ? [...days, wanted] : days);
  const records = new Map();
  for (const name of names.filter(value => selected.has(value.slice(0, 10)))) {
    const batch = await optional(join(root, name, 'complete.json'));
    const day = name.slice(0, 10);
    const close = Date.parse(day + 'T15:00:00+08:00');
    const finished = timestamp(batch?.finishedAt);
    if (batch?.completed !== true || batch.fullMarket !== true || batch.scope === 'historical-sample' ||
        batch.generation !== name || batch.day !== day || !validMarketResearchDay(day) || batch.sourceId !== sourceId ||
        batch.dataPolicy?.derivedPublic !== true || !integer(batch.total) || batch.total < 1 ||
        !integer(batch.ready) || batch.ready > batch.total || timestamp(batch.asOf) !== close ||
        !(finished >= close && finished <= now)) continue;
    const previous = records.get(day);
    if (!previous || finished > timestamp(previous.finishedAt) ||
        finished === timestamp(previous.finishedAt) && name > previous.generation) records.set(day, batch);
  }
  return records;
}

function validBar(bar) {
  return validMarketResearchDay(bar?.date) && ['open', 'high', 'low', 'close', 'volume'].every(key => positive(bar[key])) &&
    bar.high >= Math.max(bar.open, bar.close) && bar.low <= Math.min(bar.open, bar.close);
}

async function* archiveLines(file, signal) {
  const compressed = await stat(file).then(() => false, error => {
    if (error.code === 'ENOENT') return true;
    throw error;
  });
  const source = createReadStream(compressed ? file + '.gz' : file, { signal });
  const stream = compressed ? source.pipe(createGunzip()) : source;
  if (compressed) source.on('error', error => stream.destroy(error));
  stream.setEncoding('utf8');
  let pending = '';
  try {
    for await (const chunk of stream) {
      pending += chunk;
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end).trim();
        pending = pending.slice(end + 1);
        if (line) yield line;
      }
      if (pending.length > 1024 * 1024) throw Error('Daily archive row too large');
    }
    if (pending.trim()) yield pending.trim();
  } finally {
    source.destroy();
    if (stream !== source) stream.destroy();
  }
}

async function buildHighs({ dir, batch, now, signal }) {
  if (batch.historyRequested !== 500 || batch.dataPolicy?.rawPublic !== false) return null;
  const path = join(dir, 'private', 'generations', batch.generation, 'history-all.ndjson');
  const seen = new Set();
  const rows = [];
  let dates;
  let comparable = 0;
  for await (const line of archiveLines(path, signal)) {
    const record = JSON.parse(line);
    if (!dates) {
      const reference = record.reference;
      if (record.schema !== 'books.a-share.history.v1' || !same(record, batch) ||
          record.total !== batch.total || record.historyRequested !== 500 ||
          reference?.code !== '000300.SH' || reference.adjustment !== 'index' ||
          !(timestamp(reference.fetchedAt) >= timestamp(batch.asOf) && timestamp(reference.fetchedAt) <= now) ||
          !Array.isArray(reference.bars) || reference.bars.length < windowSize || reference.bars.length > 500 ||
          reference.bars.at(-1)?.date !== batch.day ||
          reference.bars.some((bar, index) => !validBar(bar) || index > 0 && bar.date <= reference.bars[index - 1].date)) {
        throw Error('100-day calendar does not match the verified archive');
      }
      dates = reference.bars.slice(-windowSize).map(bar => bar.date);
      continue;
    }
    const { stock, source } = record;
    if (!mainBoard.test(stock?.code) || !nameValid(stock?.name) || seen.has(stock.code) ||
        source?.sourceId !== batch.sourceId || source.day !== batch.day) throw Error('Invalid daily archive identity');
    seen.add(stock.code);
    if (source.status !== 'ready' || source.adjustment !== 'qfq' || source.historyRequested !== 500 ||
        !(timestamp(source.fetchedAt) >= timestamp(batch.asOf) && timestamp(source.fetchedAt) <= now) ||
        !Array.isArray(source.bars) || source.bars.length < windowSize || source.bars.length > 500) continue;
    const window = source.bars.slice(-windowSize);
    if (window.some((bar, index) => !validBar(bar) || bar.date !== dates[index])) continue;
    comparable++;
    const previousHigh = Math.max(...window.slice(0, -1).map(bar => bar.high));
    const high = window.at(-1).high;
    if (high > previousHigh) rows.push({
      code: stock.code, name: stock.name, breakoutPct: (high - previousHigh) / previousHigh * 100, sourceAt: source.fetchedAt
    });
  }
  if (!dates || seen.size !== batch.total) throw Error('Daily archive roster is incomplete');
  rows.sort((a, b) => b.breakoutPct - a.breakoutPct || a.code.localeCompare(b.code));
  return {
    computedAt: stamp(now), coverage: { total: batch.total, comparable, missing: batch.total - comparable },
    summary: { window: windowSize, adjustment: 'qfq', benchmark: '000300.SH' }, rows
  };
}

async function buildPool({ dir, batch, now }) {
  const target = join(dir, 'generations', batch.generation);
  const report = await optional(join(target, 'opportunity-workbench-v1', 'report.json'));
  if (report?.schema !== 'books.a-share.opportunity-workbench.v1' || report.completed !== true ||
      report.datasetBound !== true || !same(report, batch) ||
      !(timestamp(report.computedAt) >= timestamp(batch.asOf) && timestamp(report.computedAt) <= now) ||
      !Array.isArray(report.current) || report.current.length > batch.total * 20) return null;
  let context = await optional(join(target, contextFile + '.json'));
  if (context) {
    try {
      validateDecisionContext(context, batch, now);
      if (timestamp(context.computedAt) < timestamp(batch.asOf) || context.current.length > batch.total * 20 ||
          context.summary?.candidateCount !== context.current.length ||
          context.summary?.stockCount !== new Set(context.current.map(row => row.code)).size ||
          context.summary?.qualifiedCount !== 0) context = null;
    } catch { context = null; }
  }
  const { candidateCount, stockCount } = report.summary ?? {};
  if (candidateCount !== report.current.length || stockCount !== new Set(report.current.map(row => row.code)).size ||
      report.summary.qualifiedCount !== report.current.filter(row => row.qualified === true).length) return null;
  const grouped = new Map();
  const seen = new Set();
  let qualifiedCount = 0;
  for (const archive of context ? [report, context] : [report]) for (const row of archive.current) {
    if (!same(row, batch) || !mainBoard.test(row.code) || !nameValid(row.name) || row.phase !== 'close' ||
        row.anchorDay !== batch.day || typeof row.id !== 'string' || !row.id || seen.has(row.id) ||
        !states.includes(row.state) || typeof row.qualified !== 'boolean' || row.actualFillVerified !== false ||
        !(timestamp(row.sourceFetchedAt) >= timestamp(batch.asOf) &&
        timestamp(row.sourceFetchedAt) <= timestamp(archive.computedAt))) return null;
    seen.add(row.id);
    const item = grouped.get(row.code) ?? {
      code: row.code, name: row.name, conditionCount: 0, qualifiedCount: 0, state: row.state, sourceAt: row.sourceFetchedAt
    };
    if (item.name !== row.name) return null;
    grouped.set(row.code, item);
    item.conditionCount++;
    item.qualifiedCount += Number(row.qualified);
    qualifiedCount += Number(row.qualified);
    if (states.indexOf(row.state) > states.indexOf(item.state)) item.state = row.state;
    if (timestamp(row.sourceFetchedAt) > timestamp(item.sourceAt)) item.sourceAt = row.sourceFetchedAt;
  }
  const rows = [...grouped.values()].sort((a, b) => b.qualifiedCount - a.qualifiedCount ||
    states.indexOf(b.state) - states.indexOf(a.state) || a.code.localeCompare(b.code));
  return {
    computedAt: stamp(Math.max(timestamp(report.computedAt), timestamp(context?.computedAt) || 0)),
    coverage: { total: batch.total, comparable: batch.ready, missing: batch.total - batch.ready },
    summary: {
      candidateCount: seen.size, stockCount: grouped.size, qualifiedCount,
      scope: context ? 'full_desk' : 'frozen_opportunity_only'
    }, rows
  };
}

const reportFor = (path, generation, kind, core = false) =>
  join(path, generation + '-' + (kind === 'pool' ? (core ? 'pool-core' : 'pool-desk') : kind) + '.json');
const validReport = (value, batch, kind, now) => value?.schema === marketResearchSchema && value.kind === kind &&
  same(value, batch) && timestamp(value.computedAt) >= timestamp(batch.asOf) && timestamp(value.computedAt) <= now &&
  value.coverage?.total === batch.total && integer(value.coverage.comparable) && integer(value.coverage.missing) &&
  value.coverage.comparable + value.coverage.missing === batch.total && Array.isArray(value.rows) &&
  (kind !== 'pool' || ['full_desk', 'frozen_opportunity_only'].includes(value.summary?.scope)) &&
  value.rows.length <= value.coverage.total && value.rows.every(row =>
    mainBoard.test(row.code) && nameValid(row.name) && timestamp(row.sourceAt) >= timestamp(batch.asOf) &&
    timestamp(row.sourceAt) <= timestamp(value.computedAt) &&
    (kind === 'highs' ? positive(row.breakoutPct) : integer(row.conditionCount) && row.conditionCount > 0 &&
      integer(row.qualifiedCount) && row.qualifiedCount <= row.conditionCount && states.includes(row.state)));

async function publish(path, value, signal) {
  const temp = path + '.' + randomUUID() + '.tmp';
  await writeFile(temp, JSON.stringify(value), { flag: 'wx', mode: 0o640 });
  try {
    signal?.throwIfAborted();
    await link(temp, path).catch(error => { if (error.code !== 'EEXIST') throw error; });
  } finally { await rm(temp, { force: true }); }
}

export async function precomputeMarketResearch({
  dir, day = null, outputDir = join(dir, directoryName), now = Date.now(), signal
}) {
  if (day !== null && !validMarketResearchDay(day)) throw Error('Invalid research session');
  const batches = await publishedBatches(dir, now, day);
  const date = day ?? [...batches.keys()].sort().at(-1);
  const batch = batches.get(date);
  if (!batch) return { status: 'not_collected', day: date ?? null };
  const result = { day: date, generation: batch.generation };
  await mkdir(outputDir, { recursive: true, mode: 0o750 });
  for (const [kind, build] of [['highs', buildHighs], ['pool', buildPool]]) {
    let path = reportFor(outputDir, batch.generation, kind);
    try {
      const cached = await optional(path);
      if (!validReport(cached, batch, kind, now)) {
        if (cached) throw Error('Existing archive does not match this generation');
        const data = await build({ dir, batch, now, signal });
        if (!data) throw Error('No verified source for this archive');
        if (data.summary.scope === 'frozen_opportunity_only') path = reportFor(outputDir, batch.generation, kind, true);
        await publish(path, {
          schema: marketResearchSchema, kind, ...Object.fromEntries(binding.map(key => [key, batch[key]])), ...data
        }, signal);
      }
      const report = await optional(path);
      if (!validReport(report, batch, kind, now)) throw Error('Published archive validation failed');
      result[kind] = { status: report.coverage.comparable ? 'ready' : 'unavailable', total: report.rows.length, coverage: report.coverage, summary: report.summary };
    } catch (error) {
      signal?.throwIfAborted();
      result[kind] = { status: 'unavailable', reason: error.message };
    }
  }
  return result;
}

export async function readMarketResearch({ dir, day = null, kind, page = 1, now = Date.now() }) {
  if (!['highs', 'pool'].includes(kind) || day !== null && !validMarketResearchDay(day) ||
      !Number.isSafeInteger(page) || page < 1) throw Error('Invalid market research query');
  const batches = await publishedBatches(dir, now, day);
  const reports = new Map();
  for (const [date, batch] of batches) {
    const path = join(dir, directoryName);
    const primary = await optional(reportFor(path, batch.generation, kind));
    const report = kind === 'pool' && !validReport(primary, batch, kind, now)
      ? await optional(reportFor(path, batch.generation, kind, true)) : primary;
    if (validReport(report, batch, kind, now)) reports.set(date, report);
  }
  const availableDays = [...reports.keys()].sort().reverse();
  const selected = day ?? availableDays[0] ?? [...batches.keys()].sort().at(-1) ?? null;
  const report = reports.get(selected);
  const batch = batches.get(selected);
  return {
    schema: marketResearchSchema, kind, day: selected, availableDays, readAt: stamp(now), page, pageSize,
    generation: batch?.generation ?? null, sourceId: batch?.sourceId ?? null, asOf: batch?.asOf ?? null,
    status: report ? report.coverage.comparable ? 'ready' : 'unavailable' : 'not_collected',
    computedAt: report?.computedAt ?? null, coverage: report?.coverage ?? null, summary: report?.summary ?? null,
    total: report?.rows.length ?? null, rows: report?.rows.slice((page - 1) * pageSize, page * pageSize) ?? []
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const control = new AbortController();
  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, () => control.abort());
  const dir = process.env.BOOKS_A_SHARE_DIR || '/var/lib/books/a-share-daily';
  const day = process.argv[2] || null;
  precomputeMarketResearch({ dir, day, outputDir: process.env.BOOKS_MARKET_RESEARCH_OUTPUT_DIR, signal: control.signal })
    .then(report => console.log(JSON.stringify(report)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
