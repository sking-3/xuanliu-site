const eventKinds = new Set(['repurchase', 'shareholder_increase', 'shareholder_decrease', 'research_visit']);
const horizons = [1, 5, 20];
const dayFormat = /^\d{4}-\d{2}-\d{2}$/;
const fields = ['id', 'code', 'kind', 'title', 'url', 'summary', 'sourceDate', 'precision', 'publishedAt', 'firstSeenAt'];

function validDay(value) {
  if (typeof value !== 'string' || !dayFormat.test(value)) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function officialDocument(value) {
  if (typeof value !== 'string') return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.username || url.password || url.search || url.hash) return false;
  if (url.origin === 'https://static.cninfo.com.cn') return /^\/finalpage\/\d{4}-\d{2}-\d{2}\/\d{1,30}\.pdf$/i.test(url.pathname);
  return url.origin === 'https://dataclouds.cninfo.com.cn' && /\.pdf$/i.test(url.pathname);
}

function verifiedEvent(event, day, checkedAt) {
  if (!eventKinds.has(event?.kind) || !validDay(event.sourceDate) || event.sourceDate > day ||
      !/^\d{1,30}$/.test(event.id || '') || !/^\d{6}\.(SH|SZ)$/.test(event.code || '') ||
      typeof event.title !== 'string' || !event.title.trim() || typeof event.summary !== 'string' ||
      !officialDocument(event.url)) return false;
  const firstSeen = typeof event.firstSeenAt === 'string' ? Date.parse(event.firstSeenAt) : NaN;
  const sourceDay = Date.parse(event.sourceDate + 'T00:00:00+08:00');
  if (firstSeen < sourceDay || firstSeen > checkedAt || !Number.isFinite(firstSeen)) return false;
  if (event.precision === 'day') return event.publishedAt === null;
  const published = typeof event.publishedAt === 'string' ? Date.parse(event.publishedAt) : NaN;
  return event.precision === 'minute' && published >= sourceDay && published < sourceDay + 24 * 3600000 && published <= firstSeen;
}

function validClose(value) {
  return Number.isFinite(value) && value > 0;
}

function summarize(horizon, outcomes) {
  const values = outcomes.filter(Number.isFinite).sort((a, b) => a - b);
  const sampleCount = values.length;
  const middle = Math.floor(sampleCount / 2);
  return {
    horizon,
    sampleCount,
    meanExcessPercent: sampleCount ? values.reduce((sum, value) => sum + value, 0) / sampleCount : null,
    medianExcessPercent: sampleCount ? (values[middle] + values[Math.floor((sampleCount - 1) / 2)]) / 2 : null,
    upPercent: sampleCount ? 100 * values.filter(value => value > 0).length / sampleCount : null,
    pendingCount: outcomes.filter(value => value === 'pending').length,
    missingCount: outcomes.filter(value => value === 'missing').length
  };
}

/** Descriptive close-to-close excess returns on the exact benchmark sessions. */
export function eventReview({ events, bars, reference, day, checkedAt }) {
  const checked = typeof checkedAt === 'string' ? Date.parse(checkedAt) : checkedAt;
  if (!events?.length || !validDay(day) || !Number.isFinite(checked)) return null;

  const source = Array.isArray(reference) ? reference : reference?.bars;
  const sessions = Array.isArray(source) && source.at(-1)?.date === day && source.every((bar, index) =>
    validDay(bar?.date) && (!index || bar.date > source[index - 1].date)) ? source : [];
  const stockByDay = new Map();
  for (const bar of bars || []) stockByDay.set(bar.date, stockByDay.has(bar.date) || !validClose(bar.volume) ? null : bar.close);
  const rows = [];
  const groups = new Map();
  const seen = new Set();

  for (const event of events) {
    if (!verifiedEvent(event, day, checked)) continue;
    const identity = event.code + ':' + event.id;
    if (seen.has(identity)) continue;
    seen.add(identity);

    const sameSession = event.precision === 'minute' && Date.parse(event.publishedAt) < Date.parse(event.sourceDate + 'T15:00:00+08:00');
    const inHistory = sessions.length && event.sourceDate >= sessions[0].date;
    const anchor = inHistory ? sessions.findIndex(bar => bar.date > event.sourceDate || (sameSession && bar.date === event.sourceDate)) : -1;
    const anchorDay = sessions[anchor]?.date || null;
    const returns = {};
    const outcomes = [];

    for (const horizon of horizons) {
      let outcome = 'missing';
      const target = anchor + horizon;
      if (inHistory && (anchor < 0 || target >= sessions.length)) outcome = 'pending';
      else if (anchor >= 0 && sessions.slice(anchor, target + 1).every(bar => validClose(bar.close) && validClose(stockByDay.get(bar.date)))) {
        const stockChange = stockByDay.get(sessions[target].date) / stockByDay.get(anchorDay);
        const benchmarkChange = sessions[target].close / sessions[anchor].close;
        const excess = (stockChange - benchmarkChange) * 100;
        if (Number.isFinite(excess)) outcome = excess;
      }
      returns[horizon] = Number.isFinite(outcome) ? outcome : null;
      outcomes.push(outcome);
    }

    rows.push({ ...Object.fromEntries(fields.map(field => [field, event[field]])), anchorDay, returns });
    if (!groups.has(event.kind)) groups.set(event.kind, new Map());
    groups.get(event.kind).set(event.code + ':' + (anchorDay || event.sourceDate), outcomes);
  }

  if (!rows.length) return null;
  rows.sort((a, b) => b.sourceDate.localeCompare(a.sourceDate) || b.id.localeCompare(a.id, undefined, { numeric: true }));
  return {
    events: rows,
    groups: [...groups].map(([kind, group]) => ({
      kind,
      counts: horizons.map((horizon, index) => summarize(horizon, [...group.values()].map(outcomes => outcomes[index])))
    })),
    basis: { from: rows.at(-1).sourceDate, to: rows[0].sourceDate }
  };
}
