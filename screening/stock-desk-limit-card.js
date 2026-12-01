(() => {
  'use strict';

  const dialog = document.getElementById('stock-desk-limit-card');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const field = name => document.getElementById(`${dialog.id}-${name}`);
  const close = field('close');
  const status = field('status');
  const metrics = field('metrics');
  const chart = field('chart');
  const hosts = ['https://web.ifzq.gtimg.cn', 'https://proxy.finance.qq.com/ifzqgtimg'];
  const stopKey = 'books.screening.tencent-source-stop.v1';
  const stoppedMessage = '腾讯日线已停止访问。可打开手机行情或个股档案查看。';
  const dayFormat = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'});
  const timeFormat = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const priceFormat = new Intl.NumberFormat('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const amountFormat = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
  let request;
  let trigger;
  let series = [];
  let stopped = false;
  let storageChecked = false;

  function sourceAllowed() {
    if (stopped) return false;
    try {
      if (localStorage.getItem(stopKey) !== null) return false;
      if (!storageChecked) {
        const probe = `${stopKey}.storage-check`;
        localStorage.setItem(probe, '1');
        localStorage.removeItem(probe);
        storageChecked = true;
      }
      return true;
    } catch {
      return false;
    }
  }

  function stopSource(httpStatus, source) {
    stopped = true;
    try {
      localStorage.setItem(stopKey, JSON.stringify({httpStatus, source, stoppedAt: new Date().toISOString()}));
    } catch { /* The current page still holds the stop. */ }
    window.dispatchEvent(new Event('books:technical-source-state'));
  }

  function validDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  }

  function readBars(rows, today) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 30) throw Error('日线缺失');
    const days = new Set();
    const bars = rows.map(row => {
      if (!Array.isArray(row) || row.length < 5) throw Error('日线字段缺失');
      const [day, open, close, high, low] = row;
      if (!validDay(day) || day > today || days.has(day)) throw Error('日线日期异常');
      const prices = [open, close, high, low].map(value => {
        if (typeof value === 'number' || typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)) return Number(value);
        return NaN;
      });
      const [o, c, h, l] = prices;
      if (prices.some(price => !Number.isFinite(price) || price <= 0) || h < Math.max(o, c) || l > Math.min(o, c)) throw Error('日线价格异常');
      days.add(day);
      return {day, close: c};
    });
    return bars.sort((a, b) => a.day.localeCompare(b.day));
  }

  function quoteEvidence(fields, digits, latest, readAt) {
    const unavailable = {sourceAt: null, amountWan: null, closed: false};
    if (!Array.isArray(fields) || fields[2] !== digits || !/^\d+(?:\.\d+)?$/.test(fields[3]) || Number(fields[3]) !== latest.close) return unavailable;
    const stamp = /^(\d{4})(\d{2})(\d{2})((?:[01]\d|2[0-3]))([0-5]\d)([0-5]\d)$/.exec(fields[30]);
    if (!stamp) return unavailable;
    const [, year, month, date, hour, minute, second] = stamp;
    const sourceDay = `${year}-${month}-${date}`;
    const sourceAt = Date.parse(`${sourceDay}T${hour}:${minute}:${second}+08:00`);
    if (sourceDay !== latest.day || !Number.isFinite(sourceAt) || sourceAt > readAt) return unavailable;

    const evidence = {sourceAt, amountWan: null, closed: `${hour}${minute}${second}` >= '150000'};
    const parts = typeof fields[35] === 'string' ? fields[35].split('/') : [];
    if (parts.length !== 3 || !/^\d+(?:\.\d+)?$/.test(parts[0]) || Number(parts[0]) !== latest.close ||
      ![parts[1], parts[2], fields[36], fields[37]].every(value => /^\d+$/.test(value))) return evidence;
    const [lots, yuan, totalLots, displayWan] = [parts[1], parts[2], fields[36], fields[37]].map(Number);
    const amountWan = Math.round(yuan / 10000);
    if ([lots, yuan, totalLots, displayWan, amountWan].every(value => Number.isSafeInteger(value) && value > 0) &&
      lots === totalLots && Math.abs(amountWan - displayWan) <= 1) evidence.amountWan = amountWan;
    return evidence;
  }

  async function readTrend(code, signal) {
    const digits = code.slice(0, 6);
    const ticker = code.slice(-2).toLowerCase() + digits;
    for (const host of hosts) {
      if (signal.aborted || !sourceAllowed()) return null;
      const url = new URL(`${host}/appstock/app/fqkline/get`);
      url.searchParams.set('param', `${ticker},day,,,30,`);
      const control = new AbortController();
      const abort = () => control.abort();
      signal.addEventListener('abort', abort, {once: true});
      const timer = setTimeout(abort, 6500);
      try {
        const response = await fetch(url, {signal: control.signal, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'});
        if ([401, 403, 418, 429].includes(response.status)) {
          stopSource(response.status, url.origin);
          return null;
        }
        if (!response.ok) continue;
        const payload = await response.json();
        if (signal.aborted || !sourceAllowed()) return null;
        const entry = payload?.data?.[ticker];
        if (![0, '0'].includes(payload?.code) || !entry) continue;
        const readAt = Date.now();
        const today = dayFormat.format(readAt);
        const bars = readBars(entry.day, today);
        return {bars, readAt, today, quote: quoteEvidence(entry.qt?.[ticker], digits, bars.at(-1), readAt)};
      } catch { /* A transport or content error may use the other Tencent host. */ }
      finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
      }
    }
    return null;
  }

  function drawChart() {
    if (chart.hidden || !series.length) return;
    const {width, height} = chart.getBoundingClientRect();
    const context = chart.getContext('2d');
    if (!width || !height || !context) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    chart.width = Math.round(width * ratio);
    chart.height = Math.round(height * ratio);
    context.scale(ratio, ratio);
    const closes = series.map(bar => bar.close), high = Math.max(...closes), low = Math.min(...closes);
    const left = 62, right = width - 8, top = 12, bottom = height - 22;
    if (right <= left || bottom <= top) return;
    context.font = '11px sans-serif';
    context.textBaseline = 'middle';
    context.fillStyle = '#536673';
    context.strokeStyle = '#dae2e1';
    for (const [y, price] of high === low ? [[(top + bottom) / 2, high]] : [[top, high], [bottom, low]]) {
      context.beginPath(); context.moveTo(left, y); context.lineTo(right, y); context.stroke();
      context.fillText(priceFormat.format(price), 2, y, left - 6);
    }
    context.beginPath();
    context.strokeStyle = '#14675c';
    context.lineWidth = 2;
    closes.forEach((price, index) => {
      const x = left + (right - left) * index / Math.max(1, closes.length - 1);
      const y = high === low ? (top + bottom) / 2 : bottom - (bottom - top) * (price - low) / (high - low);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
      if (closes.length === 1) context.fillRect(x - 2, y - 2, 4, 4);
    });
    context.stroke();
    context.fillText(series[0].day, left, height - 8);
    if (series.length > 1) {
      context.textAlign = 'right';
      context.fillText(series.at(-1).day, right, height - 8);
    }
  }

  function showMetrics(values) {
    metrics.replaceChildren(...values.map(([name, value]) => {
      const wrapper = document.createElement('div');
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = name;
      detail.textContent = value;
      wrapper.append(term, detail);
      return wrapper;
    }));
    metrics.hidden = false;
  }

  async function load(code, current) {
    const trend = await readTrend(code, current.signal);
    if (current.signal.aborted || request !== current || !dialog.open) return;
    if (!trend) {
      status.textContent = sourceAllowed() ? '腾讯暂未返回可核验日线。仍可打开手机行情或个股档案。' : stoppedMessage;
      return;
    }
    const {bars, today, quote, readAt} = trend;
    const latest = bars.at(-1), amount = quote.amountWan;
    const live = latest.day === today && !quote.closed;
    showMetrics([
      [live ? '最新日线价' : '最近收盘', `${priceFormat.format(latest.close)} 元`],
      [live ? '行情日累计成交额' : '行情日成交额', amount === null ? '暂无可核验数据' :
        amount >= 10000 ? `${amountFormat.format(amount / 10000)} 亿元` : `${amountFormat.format(amount)} 万元`]
    ]);
    const sourceTime = quote.sourceAt === null ? '报价时点未核验' : `行情 ${timeFormat.format(quote.sourceAt)}`;
    status.textContent = `腾讯财经 · 不复权日线截至 ${latest.day}${live ? '（收盘未核验）' : ''} · ${sourceTime} · 本页读取 ${timeFormat.format(readAt)}（北京）`;
    series = bars;
    chart.setAttribute('aria-label', `腾讯财经 ${bars.length} 个交易日收盘走势，截至 ${latest.day}${live ? '，当日收盘未核验' : ''}`);
    chart.hidden = false;
    drawChart();
  }

  function open(stock, opener) {
    const {code, name, label, ladder, recapDay} = stock || {};
    if (!/^(?:(?:60[0135]|68[89])\d{3}\.SH|(?:00[0123]|30[01])\d{3}\.SZ)$/.test(code || '')) return false;
    request?.abort();
    const current = new AbortController();
    request = current;
    trigger = opener;
    series = [];
    field('title').textContent = `${name || code} · ${code}`;
    field('recap').textContent = [validDay(recapDay) ? `${recapDay} 复盘` : '涨停复盘', label, ladder === '—' ? '' : ladder].filter(Boolean).join(' · ');
    field('archive').href = `../company-dossier.html?symbol=${encodeURIComponent(code)}`;
    field('mobile').href = `https://m.10jqka.com.cn/stockpage/hs_${code.slice(0, 6)}/`;
    metrics.hidden = chart.hidden = true;
    status.textContent = '正在读取腾讯日线…';
    if (!dialog.open) dialog.showModal();
    close.focus();
    void load(code, current);
    return true;
  }

  function onSourceStopped() {
    if (!dialog.open || sourceAllowed()) return;
    request?.abort();
    status.textContent = stoppedMessage;
  }

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    request?.abort();
    if (trigger?.isConnected) trigger.focus({preventScroll: true});
    trigger = null;
  });
  window.addEventListener('books:technical-source-state', onSourceStopped);
  window.addEventListener('storage', event => { if (event.key === stopKey && event.newValue) onSourceStopped(); });
  window.addEventListener('resize', drawChart);
  window.BooksLimitCard = {open};
})();
