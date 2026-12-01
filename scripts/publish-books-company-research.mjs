import { spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const companySchema = 'books.company.research.v1';
const statusSchema = 'books.company.research.status.v1';
const defaultBase = 'http://127.0.0.1:8930';
const maxBytes = 12 * 1024 * 1024;
const chinaSource = { name: '东方财富 · 上市公司业绩报表', url: 'https://data.eastmoney.com/bbsj/' };
const cnCode = /^(?:60[0135]\d{3}\.SH|00[0123]\d{3}\.SZ)$/;
const usCode = /^[A-Z][A-Z0-9]{0,9}(?:\.[A-Z0-9]{1,4})?$/;
const secForm = /^SEC 10-[KQ](?:\/A)?$/;
const secUrl = /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/[0-9]+\/[0-9]{18}\/[A-Za-z0-9._-]+\.html?$/;
const usFields = [
  ['revenueTtm', 'revenue', '营业收入'],
  ['netIncomeTtm', 'netIncome', '净利润'],
  ['operatingCashFlowTtm', 'operatingCashFlow', '经营现金流'],
  ['fcfTtm', 'freeCashFlow', '自由现金流'],
];
const ratioFields = [['netMargin', '净利率'], ['cashFlowMargin', '经营现金流率']];
const ratioKeys = new Set(ratioFields.map(([key]) => key));

const finite = value => typeof value === 'number' && Number.isFinite(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  day(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
const evidenceTime = value => day(value) || instant(value);
const timestamp = value => evidenceTime(value) ? Date.parse(value) : 0;
const cleanName = value => typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : null;
const metric = (key, label, value, unit) => ({ key, label, value, unit });

function validSource(market, source) {
  if (market === 'CN') return source?.name === chinaSource.name && source.url === chinaSource.url;
  return secForm.test(source?.name || '') && secUrl.test(source?.url || '');
}

function validStatement(statement, market, asOf) {
  const { periodEnd, filedAt, readAt, basis, source, metrics } = statement || {};
  return day(periodEnd) && periodEnd <= asOf && evidenceTime(filedAt) && periodEnd <= filedAt.slice(0, 10) &&
    instant(readAt) && timestamp(filedAt) <= timestamp(readAt) &&
    basis === (market === 'CN' ? '报告期累计' : '近12个月') && validSource(market, source) &&
    Array.isArray(metrics) && metrics.some(row => row && !ratioKeys.has(row.key)) &&
    metrics.every(row => row && typeof row.key === 'string' && typeof row.label === 'string' && finite(row.value) && typeof row.unit === 'string');
}

function validCompany(doc) {
  if (doc?.schema !== companySchema || !day(doc.asOf)) return false;
  const code = doc.market === 'CN' ? cnCode : doc.market === 'US' ? usCode : null;
  return typeof doc.symbol === 'string' && !!code?.test(doc.symbol) && (doc.name === null || typeof doc.name === 'string') &&
    validStatement(doc.statement, doc.market, doc.asOf);
}

export function projectChina(payload, now) {
  const data = payload?.snapshot;
  if (payload?.schema !== 'books.a-share.filter-evidence.v1' || !['ready', 'partial'].includes(payload.status) ||
      !day(data?.basisDay) || data.basisDay > now.slice(0, 10) || !object(data.byCode) ||
      !day(data.financePeriod) || !instant(data.financeReadAt) || timestamp(data.financeReadAt) > timestamp(now)) return null;
  const rows = [];
  for (const [symbol, row] of Object.entries(data.byCode)) {
    if (!cnCode.test(symbol) || !day(row?.announcedDay) || row.announcedDay >= data.basisDay) continue;
    const metrics = [
      metric('netIncome', '归母净利润', row.profitWan, '万元人民币'),
      metric('roe', '加权平均净资产收益率', row.roe, '%'),
    ].filter(item => finite(item.value));
    const statement = {
      periodEnd: data.financePeriod, filedAt: row.announcedDay, readAt: data.financeReadAt,
      basis: '报告期累计', source: chinaSource, metrics,
    };
    if (validStatement(statement, 'CN', data.basisDay)) {
      rows.push({ schema: companySchema, market: 'CN', symbol, name: null, asOf: data.basisDay, statement });
    }
  }
  return { rows, asOf: data.basisDay, sourceReadAt: data.financeReadAt, complete: data.financeStatus === 'ready' };
}

export function projectUnitedStates(payload, now) {
  const data = payload?.fundamentals;
  if (payload?.schema !== 'books.us.selection.v1' || payload.view !== 'value' || data?.schema !== 'books.us.fundamentals.v1' ||
      !day(payload.asOf) || payload.asOf > now.slice(0, 10) || !instant(payload.generatedAt) ||
      timestamp(payload.generatedAt) > timestamp(now) || data.scope?.selectionAsOf !== payload.asOf ||
      data.scope?.stale === true || !Array.isArray(data.rows)) return null;
  const rows = [];
  for (const row of data.rows) {
    if (row?.kind !== 'stock' || typeof row.symbol !== 'string' || !usCode.test(row.symbol) || row.stale === true ||
        row.metrics?.currency !== 'USD' || row.financialEvidence?.periodEnd !== row.asOf || !day(row.filedAt) ||
        !instant(row.readAt) || timestamp(row.readAt) > timestamp(payload.generatedAt)) continue;
    const filing = Array.isArray(row.sources) && row.sources.find(source => validSource('US', source));
    if (!filing || !evidenceTime(filing.asOf) ||
        (filing.asOf !== row.sourceTime && filing.asOf !== row.filedAt)) continue;
    const knownAtClose = instant(filing.asOf) && instant(payload.source?.sourceTime)
      ? timestamp(filing.asOf) <= timestamp(payload.source.sourceTime)
      : row.filedAt < payload.asOf;
    if (!knownAtClose) continue;
    const metrics = usFields.map(([field, key, label]) => metric(key, label, row.metrics[field], '美元')).filter(item => finite(item.value));
    const statement = {
      periodEnd: row.asOf, filedAt: filing.asOf, readAt: row.readAt, basis: '近12个月',
      source: { name: filing.name, url: filing.url }, metrics,
    };
    if (validStatement(statement, 'US', payload.asOf)) {
      rows.push({ schema: companySchema, market: 'US', symbol: row.symbol, name: cleanName(row.nameZh) || cleanName(row.name), asOf: payload.asOf, statement });
    }
  }
  return { rows, asOf: payload.asOf, sourceReadAt: payload.generatedAt, complete: data.status === 'ready' };
}

function calculateRatios(rows) {
  const script = fileURLToPath(new URL('company-research-ratios.py', import.meta.url));
  const result = spawnSync('python3', ['-B', script], {
    input: JSON.stringify(rows), encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw Error('ratios_unavailable');
  return JSON.parse(result.stdout);
}

function addRatios(rows, calculate) {
  if (!rows.length) return true;
  const inputs = rows.map(({ symbol, statement }) => {
    const values = Object.fromEntries(statement.metrics.map(({ key, value }) => [key, value]));
    return { symbol, revenue: values.revenue ?? null, netIncome: values.netIncome ?? null, cashFlow: values.operatingCashFlow ?? null };
  });
  try {
    const results = calculate(inputs);
    if (!object(results) || inputs.some(({ symbol }) => !object(results[symbol]) ||
      ratioFields.some(([key]) => {
        const value = results[symbol][key];
        return value !== null && (!finite(value) || !finite(value * 100));
      }))) return false;
    for (const { symbol, statement } of rows) {
      for (const [key, label] of ratioFields) {
        const value = results[symbol][key];
        if (finite(value)) statement.metrics.push(metric(key, label, value * 100, '%'));
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function retainCompany(previous, incoming) {
  if (!validCompany(previous)) return incoming;
  const before = previous.statement, after = incoming.statement;
  if (incoming.asOf < previous.asOf || after.periodEnd < before.periodEnd) return previous;
  if (after.periodEnd !== before.periodEnd) return incoming;
  const filingOrder = timestamp(after.filedAt) - timestamp(before.filedAt);
  if (filingOrder < 0 || (filingOrder === 0 && timestamp(after.readAt) < timestamp(before.readAt))) return previous;
  if (filingOrder > 0) return incoming;
  const metrics = new Map(after.metrics.map(row => [row.key, row.value]));
  const oldBase = before.metrics.filter(row => !ratioKeys.has(row.key));
  if (oldBase.some(row => !metrics.has(row.key))) return previous;
  if (oldBase.every(row => metrics.get(row.key) === row.value)) {
    const retained = before.metrics.filter(row => ratioKeys.has(row.key) && !metrics.has(row.key));
    if (retained.length) return { ...incoming, statement: { ...after, metrics: [...after.metrics, ...retained] } };
  }
  return incoming;
}

async function getJson(url) {
  const result = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!result.ok || !result.body) throw Error('public_api_unavailable');
  let size = 0;
  const chunks = [];
  for await (const chunk of result.body) {
    size += chunk.length;
    if (size > maxBytes) throw Error('public_api_too_large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}

function loopback(base) {
  const url = new URL(base);
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error('expected_loopback_origin');
  return url.origin;
}

async function savedJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    return null;
  }
}

async function writeJson(file, value) {
  const temp = file + '.' + process.pid + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(value) + '\n', { mode: 0o644 });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function publishCompanyResearch({ out, base = defaultBase, read = getJson, calculate = calculateRatios, now = new Date() }) {
  const origin = loopback(base), generatedAt = now.toISOString();
  await mkdir(out, { recursive: true });
  const previous = new Map();
  for (const filename of await readdir(out)) {
    const symbol = filename.slice(0, -5);
    if (!filename.endsWith('.json') || (!cnCode.test(symbol) && !usCode.test(symbol))) continue;
    const doc = await savedJson(join(out, filename));
    if (validCompany(doc) && doc.symbol === symbol) previous.set(symbol, doc);
  }
  const statusFile = join(out, 'status.json'), saved = await savedJson(statusFile);
  const requests = [
    ['CN', '/api/a-share-daily/filter-evidence', projectChina],
    ['US', '/api/us-selection/snapshot?view=value', projectUnitedStates],
  ];
  const responses = await Promise.allSettled(requests.map(async ([, path, project]) => project(await read(origin + path), generatedAt)));
  const markets = {};
  for (const [index, [market]] of requests.entries()) {
    const earliest = saved?.schema === statusSchema ? saved.markets?.[market] : null;
    const response = responses[index];
    const data = response.status === 'fulfilled' ? response.value : null;
    const known = [...previous.values()].filter(doc => doc.market === market);
    const knownDay = [earliest?.asOf, ...known.map(doc => doc.asOf)].filter(day).sort().at(-1) || null;
    const older = data && (data.asOf < knownDay ||
      (data.asOf === earliest?.asOf && timestamp(data.sourceReadAt) < timestamp(earliest.sourceReadAt)));
    if (!data || older || !data.rows.length) {
      markets[market] = {
        status: 'unavailable', asOf: knownDay, sourceReadAt: earliest?.sourceReadAt || null,
        published: known.length, retained: known.length,
        reason: older ? 'older_batch' : data ? 'no_verified_statements' : 'source_unavailable',
      };
      continue;
    }
    const ratiosReady = market === 'CN' || addRatios(data.rows, calculate);
    const incoming = new Set();
    for (const doc of data.rows) {
      if (incoming.has(doc.symbol)) continue;
      const old = previous.get(doc.symbol);
      const selected = retainCompany(old, doc);
      if (selected === old) continue;
      incoming.add(doc.symbol);
      if (JSON.stringify(old) !== JSON.stringify(selected)) await writeJson(join(out, doc.symbol + '.json'), selected);
    }
    const retained = known.filter(doc => !incoming.has(doc.symbol)).length;
    markets[market] = {
      status: data.complete && ratiosReady && !retained ? 'ready' : 'partial', asOf: data.asOf,
      sourceReadAt: data.sourceReadAt, published: incoming.size + retained, retained,
      reason: !ratiosReady ? 'ratios_unavailable' : retained ? 'retained_statements' : data.complete ? null : 'source_partial',
    };
  }
  const status = { schema: statusSchema, generatedAt, markets };
  await writeJson(statusFile, status);
  return status;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { out: { type: 'string' }, base: { type: 'string' } } });
    if (!values.out) throw Error('expected --out');
    console.log(JSON.stringify(await publishCompanyResearch(values)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
