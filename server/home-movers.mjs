import { createRequire } from 'node:module';
import { join } from 'node:path';

const sourceUrl = 'https://raw.githubusercontent.com/wenyuanw/a-share-heatmap/main/src/lib/data/market-heatmap-fallback.json';
const schema = 'books.home.a-daily-movers.v1';
const searchSchema = 'books.a-share.symbol-search.v1';
const maxBytes = 2 * 1024 * 1024;
const refreshEvery = 15 * 60_000;

async function readSource(response) {
  if (!response.body || Number(response.headers.get('content-length')) > maxBytes) throw Error('invalid_source_body');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw Error('source_body_too_large');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks, size)));
}

export function createHomeMovers({siteDir, fetch: fetchSource = globalThis.fetch, now = Date.now, timeoutMs = 8_000}) {
  const require = createRequire(join(siteDir,'home-daily-movers.js'));
  let snapshot = null, symbols = [], etag, pending, nextCheck = 0, status = 'unavailable';
  const result = () => ({schema, status, snapshot});

  async function update() {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchSource(sourceUrl, {
        credentials:'omit', redirect:'error', signal:controller.signal,
        headers:etag ? {'if-none-match':etag} : {}
      });
      if (response.status === 401 || response.status === 403) {
        status = 'restricted';
      } else if (response.status === 429) {
        status = 'rate_limited';
        const value = response.headers.get('retry-after') || '';
        const until = /^\d+$/.test(value) ? now() + Number(value) * 1000 : Date.parse(value);
        if (Number.isFinite(until)) nextCheck = Math.max(nextCheck, until);
      } else if (response.status === 304 && snapshot) {
        status = 'ready';
      } else {
        if (!response.ok) throw Error('source_unavailable');
        const {summarize} = require('./home-daily-movers.js');
        const checkedAt = now();
        const raw = await readSource(response);
        const next = summarize(raw, checkedAt);
        if (next.tradingDate) {
          const {dailyDates} = require('./home-market-radar.js');
          next.tradingDate = dailyDates(next, require('./market-calendar.js'), checkedAt).tradingDate;
        }
        if (snapshot && (next.collectedAt < snapshot.collectedAt ||
          (snapshot.tradingDate && (!next.tradingDate || next.tradingDate < snapshot.tradingDate)))) throw Error('source_snapshot_older');
        symbols = raw.stocks.map(({code,name}) => ({code,name:name.trim()}));
        snapshot = next;
        etag = response.headers.get('etag');
        status = 'ready';
      }
    } catch {
      status = 'unavailable';
    } finally {
      clearTimeout(timer);
      nextCheck = Math.max(nextCheck, now() + refreshEvery);
    }
    return result();
  }

  function readMovers() {
    if (pending) return pending;
    if (status === 'restricted' || now() < nextCheck) return Promise.resolve(result());
    pending = update().finally(() => { pending = null; });
    return pending;
  }

  readMovers.search = async query => {
    const {status,snapshot} = await readMovers();
    const rows = [];
    if (snapshot) {
      const {stockMatcher} = require('./screening/stock-desk-controller.js');
      const match = stockMatcher(query), exact = query.toLowerCase();
      for (const stock of symbols) {
        if (!match(stock)) continue;
        if ([stock.code,stock.code.slice(0,6),stock.name].some(value => value.normalize('NFKC').toLowerCase() === exact)) rows.unshift(stock);
        else if (rows.length < 8) rows.push(stock);
      }
    }
    return {schema:searchSchema,status,collectedAt:snapshot?.collectedAt ?? null,rows:rows.slice(0,8)};
  };
  return readMovers;
}
