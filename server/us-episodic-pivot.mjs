import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {gunzipSync, gzipSync} from 'node:zlib';
import {joinSecListings, parseSecExchangeDirectory, secExchangeDirectoryUrl} from './us-sec-universe.mjs';

const eastern = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York', timeZoneName:'longOffset'});
const easternDay = new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'});
const denied = new Set([401, 403, 418, 429, 451]);
const timestamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
const normalize = symbol => symbol.toUpperCase().replaceAll('-', '.');

function easternDate(value) {
  const parts = Object.fromEntries(easternDay.formatToParts(value).map(({type, value}) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}

export function episodicPriceMatch(bars, metrics) {
  const last = bars.at(-1);
  const previous = bars.at(-2);
  if (!last || !previous || !(previous.close > 0) || !(last.open >= previous.close * 1.08) || !(metrics.rvol >= 2)) return null;
  return {gapPercent:(last.open / previous.close - 1) * 100, relativeVolume:metrics.rvol};
}

async function cached(path) {
  try {
    return JSON.parse(gunzipSync(await readFile(path)).toString('utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function store(path, value) {
  const temp = path + '.ep.tmp';
  await writeFile(temp, gzipSync(JSON.stringify(value)));
  await rename(temp, path);
}

function verifiedFilings(submissions, stock, startDay, endDay) {
  if (String(submissions.cik).padStart(10, '0') !== stock.cik ||
      !submissions.tickers?.some(ticker => normalize(ticker) === normalize(stock.symbol))) {
    throw Error('SEC 公司与股票代码未通过核验');
  }
  const recent = submissions.filings?.recent;
  const fields = ['accessionNumber', 'filingDate', 'form', 'items'];
  if (!recent || !fields.every(field => Array.isArray(recent[field]) && recent[field].length === recent.form?.length)) {
    throw Error('SEC 申报索引格式异常');
  }
  return [...new Set(recent.accessionNumber.filter((accession, index) =>
    /^\d{10}-\d{2}-\d{6}$/.test(accession) && recent.form[index] === '8-K' &&
    recent.filingDate[index] >= startDay && recent.filingDate[index] <= endDay &&
    String(recent.items[index]).split(/[\s,;]+/).includes('2.02')
  ))];
}

function indexAcceptedAt(html, accession) {
  // The regular index prints Eastern time. The submissions JSON's Z suffix
  // cannot reliably determine if a disclosure preceded the opening bell.
  const wall = html.match(/<div\s+class=["']infoHead["'][^>]*>\s*Accepted\s*<\/div>\s*<div\s+class=["']info["'][^>]*>\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s*<\/div>/i)?.[1];
  if (!wall || !html.includes(accession) || !/\bItem\s+2\.02:/i.test(html)) throw Error('SEC 申报详情缺少可核验时点');
  const local = wall.replace(' ', 'T');
  const estimate = new Date(local + 'Z');
  if (!Number.isFinite(estimate.getTime()) || estimate.toISOString().slice(0, 19) !== local) throw Error('SEC 申报时点无效');
  const zone = eastern.formatToParts(estimate).find(part => part.type === 'timeZoneName').value.replace('GMT', '');
  return Date.parse(local + zone);
}

export async function collectEpisodicCatalysts({directory, candidates, previousClose, sessionOpen, fetch:request=fetch, now=Date.now, signal}) {
  const result = {bySymbol:new Map(), status:'empty', eligibleCount:candidates.length, checkedCount:0, hitCount:0, reason:null};
  if (!candidates.length) return {...result, reason:'本批没有达到跳空与相对放量门槛的股票'};
  const from = timestamp(previousClose);
  const to = timestamp(sessionOpen);
  if (!(from < to && to <= now())) return {...result, status:'unavailable', reason:'前收盘至本期开盘的时间窗口未核验'};
  const base = join(directory, 'fundamentals', 'private');
  const holdPath = join(base, 'source-holds.json.gz');
  const startDay = easternDate(from);
  const endDay = easternDate(to);
  let holds, requests = 0, lastRequest = 0;
  async function get(url, accept) {
    signal?.throwIfAborted();
    const host = new URL(url).hostname;
    if (holds[host]) throw Error('SEC 来源已暂停：' + holds[host].reason);
    if (requests >= 60) throw Error('已到本批 SEC 查验请求上限');
    const delay = lastRequest + 550 - Date.now();
    if (delay > 0) await sleep(delay, undefined, {signal});
    lastRequest = Date.now();
    requests++;
    const timeout = AbortSignal.timeout(12000);
    const response = await request(url, {
      headers:{'User-Agent':process.env.BOOKS_SEC_USER_AGENT || 'BooksResearch/1.0 contact=https://45-77-39-98.sslip.io', Accept:accept},
      signal:signal ? AbortSignal.any([signal, timeout]) : timeout,
      redirect:'error'
    });
    if (denied.has(response.status)) {
      holds[host] = {reason:'HTTP ' + response.status, stoppedAt:new Date(now()).toISOString()};
      await store(holdPath, holds);
      throw Error('SEC 来源已暂停：HTTP ' + response.status);
    }
    if (!response.ok) throw Error('SEC HTTP ' + response.status);
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > 8 * 1024 ** 2) throw Error('SEC 响应超出处理上限');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, length).toString('utf8');
  }
  async function textCache(key, url, maxAge, notBefore=0) {
    const path = join(base, key + '.json.gz');
    const prior = await cached(path);
    const readAt = timestamp(prior?.readAt);
    if (prior?.url === url && readAt >= notBefore && now() >= readAt && now() - readAt < maxAge) return prior;
    const body = await get(url, 'application/json');
    const value = {body, readAt:new Date(now()).toISOString(), url};
    JSON.parse(body);
    await store(path, value);
    return value;
  }

  let members;
  try {
    await mkdir(base, {recursive:true});
    holds = await cached(holdPath) || {};
    const listing = await textCache('sec-exchange-directory', secExchangeDirectoryUrl, 7 * 86400000);
    members = joinSecListings(candidates, parseSecExchangeDirectory(listing.body)).members;
  } catch (error) {
    signal?.throwIfAborted();
    return {...result, status:'unavailable', reason:'SEC 名册未核验：' + error.message};
  }

  const failures = new Set();
  if (members.length < candidates.length) failures.add((candidates.length - members.length) + ' 只未通过 SEC 证券身份核对');
  for (const stock of members) {
    try {
      const source = 'https://data.sec.gov/submissions/CIK' + stock.cik + '.json';
      const submissions = await textCache('submissions-' + stock.cik, source, 6 * 3600000, to);
      let event, failure;
      for (const accession of verifiedFilings(JSON.parse(submissions.body), stock, startDay, endDay)) {
        const url = 'https://www.sec.gov/Archives/edgar/data/' + Number(stock.cik) + '/' + accession.replaceAll('-', '') + '/' + accession + '-index.html';
        try {
          const html = await get(url, 'text/html');
          const accepted = indexAcceptedAt(html, accession);
          if (from < accepted && accepted <= to && (!event || accepted < timestamp(event.acceptedAt))) {
            event = {source:'SEC 8-K Item 2.02', url, accession, acceptedAt:new Date(accepted).toISOString(), readAt:new Date(now()).toISOString()};
          }
        } catch (error) {
          signal?.throwIfAborted();
          failure = error;
        }
      }
      if (event) result.bySymbol.set(stock.symbol, event);
      if (failure) failures.add(failure.message);
      if (event || !failure) result.checkedCount++;
    } catch (error) {
      signal?.throwIfAborted();
      failures.add(error.message);
    }
  }
  result.hitCount = result.bySymbol.size;
  result.status = failures.size ? (result.checkedCount ? 'partial' : 'unavailable') : (result.hitCount ? 'ready' : 'empty');
  result.reason = failures.size ? [...failures].slice(0, 3).join('；') :
    result.hitCount ? null : '已查候选没有核实前收盘至开盘间的 SEC 8-K Item 2.02';
  return result;
}
