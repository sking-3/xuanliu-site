export const openingAuctionSourceId = 'tencent-public-opening-auction-trades-v1';
const endpoint = 'https://web.ifzq.gtimg.cn/appstock/app/dealinfo/getMingxiV2';
const tickerPattern = /^(?:sh(?:600|601|603|605)|sz(?:000|001|002|003))\d{3}$/;
const auctionClock = /^09:25:0[0-3]$/;
const tradeClock = /^\d{2}:[0-5]\d:[0-5]\d$/;
const pageSize = 10;
const maxBytes = 8192;

function cents(value) {
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(value)) return 0;
  const [integer, fraction = ''] = value.split('.');
  return Number(integer) * 100 + Number(fraction.padEnd(2, '0'));
}

export function parseOpeningAuction(payload, day) {
  const { date, data } = payload?.data || {};
  if (payload?.code !== 0 || !/^\d{4}-\d{2}-\d{2}$/.test(day) || date !== day.replaceAll('-', '') ||
      !Array.isArray(data) || data.length < 2 || data.length > pageSize) return null;

  let previous = '15:00:59';
  for (let index = 0; index < data.length; index++) {
    const fields = typeof data[index] === 'string' ? data[index].split('/') : [];
    const [sequence, clock] = fields;
    if (fields.length !== 7 || sequence !== String(data.length - index - 1) ||
        !tradeClock.test(clock) || clock > previous) return null;
    if (index < data.length - 1 && clock < '09:30:00') return null;
    previous = clock;
  }

  const [, clock, priceText, , lotsText, amountText] = data.at(-1).split('/');
  const price = cents(priceText), amount = cents(amountText);
  const lots = /^\d{1,10}$/.test(lotsText) ? Number(lotsText) : 0;
  // Tencent displays whole lots. The independent yuan field may include an odd-lot remainder.
  const expectedAmount = price * lots * 100;
  if (!auctionClock.test(clock) || !price || !amount || !lots || !Number.isSafeInteger(expectedAmount) ||
      Math.abs(expectedAmount - amount) >= price * 100 + 100) return null;
  return { price: price / 100, shares: lots * 100, amountYuan: amount / 100, clock };
}

export async function readOpeningAuction({ ticker, day, fetch, signal }) {
  if (!tickerPattern.test(ticker)) return null;
  const url = new URL(endpoint);
  url.search = new URLSearchParams({ code: ticker, limit: String(pageSize), direction: '1', id: String(pageSize - 1) });
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(url, { method: 'GET', redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) throw Error('竞价逐笔 HTTP ' + response.status);

  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let body = '', size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw Error('竞价逐笔响应过大');
      body += decoder.decode(value, { stream: true });
    }
    return parseOpeningAuction(JSON.parse(body + decoder.decode()), day);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
}
