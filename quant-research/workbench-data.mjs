import { normalizeBars } from './engine.mjs?v=workbench-20261202';

export const DAY = 86_400_000;
export const MIN_BARS = 300;

export function barDay(bar) {
  return new Date(bar.time ?? bar.timestamp).toISOString().slice(0, 10);
}

export function studyWindow(bars, mode, first, last) {
  if (mode === 'all') return bars;
  if (mode === '365' || mode === '540') return bars.slice(-Number(mode));
  return bars.filter(bar => {
    const date = barDay(bar);
    return date >= first && date <= last;
  });
}

export function parseSpotCsv(text, now = Date.now()) {
  const lines = text.trim().split(/\r?\n/);
  const fields = line => line.split(',').map(value => value.trim().replace(/^"(.*)"$/, '$1'));
  const header = fields(lines.shift() ?? '').map(value => value.toLowerCase());
  if (header.join(',') !== 'date,open,high,low,close,volume') throw Error('CSV 表头应为 date,open,high,low,close,volume。');
  if (lines.length < MIN_BARS || lines.length > 1500) throw Error('请导入 300 至 1,500 根完整现货日线。');
  const rows = lines.map((line, index) => {
    const row = fields(line);
    if (row.length !== 6 || !/^\d{4}-\d{2}-\d{2}$/.test(row[0])) throw Error(`第 ${index + 2} 行应有日期及 5 列量价数据。`);
    return row;
  });
  let bars;
  try {
    ({ bars } = normalizeBars(rows, { intervalMs: DAY }));
  } catch (error) {
    const row = /Row (\d+)/.exec(error.message);
    throw Error(row
      ? `第 ${Number(row[1]) + 1} 行的日期或量价格式有误，请检查日期升序及开高低收关系。`
      : '行情日期不连续。请检查缺日，使用每日交易的现货数据。');
  }
  if (bars.at(-1).timestamp + DAY > now) throw Error('CSV 含有当前尚未收盘或未来的日线。');
  return bars;
}
