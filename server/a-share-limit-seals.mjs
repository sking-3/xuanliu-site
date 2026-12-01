export const sealSourceId = 'eastmoney-public-limit-pools-v1';
export const sealSnapshotSourceId = 'eastmoney-public-limit-pool-snapshot-v1';
export const sealSnapshotMaxDelayMs = (18 * 60 + 15) * 60_000;
const snapshotUrl = 'https://yunqingzou-bit.github.io/cls-news-dashboard/cards/';

const origin = 'https://push2ex.eastmoney.com';
const pageSize = 200;
const maxPages = 4;
const mainBoard = /^(?:60[0135]|00[0123])\d{3}$/;
const validCode = /^\d{6}$/;

function boardClock(value) {
  if (!/^\d{5,6}$/.test(String(value))) return null;
  const clock = String(value).padStart(6, '0');
  if (!/^(?:0[9]|1[0-5])[0-5]\d[0-5]\d$/.test(clock) ||
      !((clock >= '092500' && clock <= '113000') || (clock >= '130000' && clock <= '150000'))) return null;
  return clock.slice(0, 2) + ':' + clock.slice(2, 4) + ':' + clock.slice(4);
}

async function readPool(path, sort, date, fetch) {
  const rows = [];
  let total = null;
  for (let page = 0; page < maxPages; page++) {
    const query = new URLSearchParams({ut: '7eea3edcaed734bea9cbfc24409ed989', dpt: 'wz.ztzt',
      Pageindex: String(page), pagesize: String(pageSize), sort, date});
    let payload;
    try {
      const response = await fetch(`${origin}/${path}?${query}`, {method: 'GET', redirect: 'error',
        credentials: 'omit', headers: {accept: 'application/json'}, signal: AbortSignal.timeout(8_000)});
      if (!response.ok || Number(response.headers.get('content-length')) > 512 * 1024) {
        return {rows, complete: false, stop: true};
      }
      payload = await response.json();
    } catch {
      return {rows, complete: false, stop: true};
    }
    const data = payload?.data;
    if (payload?.rc !== 0 || typeof data?.qdate !== 'number' && typeof data?.qdate !== 'string' ||
        String(data.qdate) !== date || !Array.isArray(data.pool) ||
        !Number.isSafeInteger(data.tc) || data.tc < 0 || data.pool.length > pageSize ||
        rows.length + data.pool.length > data.tc || total !== null && data.tc !== total) {
      return {rows, complete: false, stop: true};
    }
    total = data.tc;
    rows.push(...data.pool);
    if (rows.length === total) return {rows, complete: true, stop: false};
    if (data.pool.length < pageSize) break;
  }
  return {rows, complete: false, stop: false};
}

export async function readLimitSeals({day, fetch = globalThis.fetch}) {
  const byCode = {};
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return {byCode, complete: false};
  const dateAt = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(dateAt) || new Date(dateAt).toISOString().slice(0, 10) !== day) return {byCode, complete: false};
  const date = day.replaceAll('-', '');
  const sealed = await readPool('getTopicZTPool', 'fbt:asc', date, fetch);
  const broken = sealed.stop ? {rows: [], complete: false} : await readPool('getTopicZBPool', 'zbc:desc', date, fetch);
  let complete = sealed.complete && broken.complete;
  const seen = new Set();

  for (const [pool, result] of [[sealed, 'sealed'], [broken, 'touched_unsealed']]) {
    for (const row of pool.rows) {
      if (typeof row?.c !== 'string' || !validCode.test(row.c) || seen.has(row.c)) {
        complete = false;
        if (typeof row?.c === 'string') {
          delete byCode[`${row.c}.SZ`];
          delete byCode[`${row.c}.SH`];
        }
        continue;
      }
      seen.add(row.c);
      if (!mainBoard.test(row.c)) continue;
      const sh = row.c.startsWith('60');
      const closePrice = row.p / 1000;
      const firstClock = boardClock(row.fbt);
      const openCount = row.zbc;
      if (row.m !== Number(sh) || !firstClock || !Number.isSafeInteger(row.p) || row.p <= 0 || row.p % 10 !== 0 ||
          !Number.isSafeInteger(openCount) || openCount < 0) {
        complete = false;
        continue;
      }
      let lastClock = result === 'sealed' ? boardClock(row.lbt) : null;
      if (result === 'sealed' && (!lastClock || lastClock < firstClock || (openCount === 0) !== (lastClock === firstClock))) {
        lastClock = null;
        complete = false;
      }
      const event = {result, closePrice, firstClock, lastClock, openCount};
      if (result === 'sealed' && Number.isSafeInteger(row.lbc) && row.lbc > 0) event.sourceBoards = row.lbc;
      byCode[`${row.c}.${sh ? 'SH' : 'SZ'}`] = event;
    }
  }
  return {byCode, complete};
}

export function parseLimitSealSnapshot(html, day) {
  const empty = {byCode:{}, complete:false, sourceAt:null};
  if (typeof html !== 'string' || html.length > 2_000_000) return empty;
  const published = /生成于\s*(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{2}:\d{2}:\d{2})/.exec(html);
  const section = /<section\b[^>]*\bid="ztpool"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1];
  if (!published || !section || !section.includes('数据来源：东方财富涨停池')) return empty;
  const snapshotDay = [published[1], published[2].padStart(2, '0'), published[3].padStart(2, '0')].join('-');
  const capture = Date.parse(snapshotDay + 'T' + published[4] + '+08:00');
  const close = Date.parse(day + 'T15:00:00+08:00');
  if (!(capture >= close && capture < close + sealSnapshotMaxDelayMs)) return empty;
  const tbody = /<tbody\b[^>]*\bid="ztBody"[^>]*>([\s\S]*?)<\/tbody>/.exec(section)?.[1];
  const expected = Number(/封板\s+(\d+)\s+只/.exec(section)?.[1]);
  if (!tbody || !(expected > 0 && expected <= 400)) return empty;
  const byCode = {}, rows = [...tbody.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/g)];
  if (rows.length !== expected) return empty;
  for (const [, attributes, row] of rows) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match => match[1].trim());
    if (cells.length !== 11) return empty;
    const [, market, digits] = /<span class="zt-code">(sh|sz)(\d{6})<\/span>/.exec(cells[1]) || [];
    if (!digits || !mainBoard.test(digits) || (market === 'sh') !== digits.startsWith('60')) continue;
    const code = digits + '.' + market.toUpperCase();
    if (Object.hasOwn(byCode, code)) return empty;
    const closePrice = /^\d+(?:\.\d{1,2})?$/.test(cells[2]) ? Number(cells[2]) : 0;
    const firstClock = boardClock(cells[5].replaceAll(':', ''));
    const finalClock = boardClock(cells[6].replaceAll(':', ''));
    const openCount = /^\d+$/.test(cells[7]) ? Number(cells[7]) : NaN;
    if (!(closePrice > 0) || !firstClock || !Number.isSafeInteger(openCount)) continue;
    const lastClock = finalClock && finalClock >= firstClock && (openCount === 0) === (finalClock === firstClock)
      ? finalClock : null;
    const event = {result:'sealed', closePrice, firstClock, lastClock, openCount};
    const boardAttribute = /(?:^|\s)data-b="([1-9]\d*)"/.exec(attributes)?.[1];
    const boardBadge = /<span class="zt-badge(?:\s+[^"]*)?">([1-9]\d*)板<\/span>/.exec(cells[0])?.[1];
    const sourceBoards = Number(boardAttribute);
    if (boardAttribute === boardBadge && Number.isSafeInteger(sourceBoards)) event.sourceBoards = sourceBoards;
    byCode[code] = event;
  }
  return {byCode, complete:false, sourceAt:new Date(capture).toISOString()};
}

export async function readLimitSealSnapshot({day, fetch}) {
  const response = await fetch(snapshotUrl, {signal:AbortSignal.timeout(10_000)});
  if (!response.ok) throw Error('涨停池公开快照 HTTP ' + response.status);
  const reader = response.body?.getReader();
  if (!reader) return parseLimitSealSnapshot('', day);
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let html = '', length = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 2_000_000) throw Error('涨停池公开快照响应过大');
      html += decoder.decode(value, {stream:true});
      const start = html.indexOf('id="ztpool"');
      if (start !== -1 && html.indexOf('</section>', start) !== -1) {
        await reader.cancel();
        return parseLimitSealSnapshot(html, day);
      }
    }
    return parseLimitSealSnapshot(html + decoder.decode(), day);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
}
