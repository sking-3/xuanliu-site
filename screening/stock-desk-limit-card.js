(() => {
  'use strict';

  const dialog = document.getElementById('stock-desk-limit-card');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const field = name => document.getElementById(`${dialog.id}-${name}`);
  const close = field('close');
  const latest = field('latest');
  const recap = field('recap');
  const status = field('status');
  const seal = field('seal');
  const auction = field('auction');
  const touch = field('touch');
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
  let activeStock;
  let latestMode = false;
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
      return {day, open: o, close: c, high: h, low: l};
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

  async function readTrend(code, endDay, signal) {
    const digits = code.slice(0, 6);
    const ticker = code.slice(-2).toLowerCase() + digits;
    for (const host of hosts) {
      if (signal.aborted || !sourceAllowed()) return null;
      const url = new URL(`${host}/appstock/app/fqkline/get`);
      url.searchParams.set('param', `${ticker},day,,${endDay || ''},30,`);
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
        const bars = readBars(entry.day, today).filter(bar => !endDay || bar.day <= endDay);
        if (!bars.length) continue;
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
    const high = Math.max(...series.map(bar => bar.high)), low = Math.min(...series.map(bar => bar.low));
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
    const position = price => high === low ? (top + bottom) / 2 : bottom - (bottom - top) * (price - low) / (high - low);
    const step = (right - left) / series.length;
    const bodyWidth = Math.min(7, step * .65);
    series.forEach((bar, index) => {
      const x = left + step * (index + .5);
      const yOpen = position(bar.open), yClose = position(bar.close);
      context.strokeStyle = context.fillStyle = bar.close < bar.open ? '#14675c' : '#ae4640';
      context.beginPath(); context.moveTo(x, position(bar.high)); context.lineTo(x, position(bar.low)); context.stroke();
      context.fillRect(x - bodyWidth / 2, Math.min(yOpen, yClose), bodyWidth, Math.max(1, Math.abs(yOpen - yClose)));
    });
    context.fillStyle = '#536673';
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

  const positive = value => Number.isFinite(value) && value > 0;
  const formatPrice = value => positive(value) ? `${priceFormat.format(value)} 元` : '暂无可核验数据';
  const formatAmount = value => {
    if (!positive(value)) return '暂无可核验数据';
    return value >= 10000 ? `${amountFormat.format(value / 10000)} 亿元` : `${amountFormat.format(value)} 万元`;
  };

  function showChart(bars) {
    series = bars;
    chart.hidden = !bars.length;
    if (chart.hidden) return;
    chart.setAttribute('aria-label', `腾讯财经 ${bars.length} 个交易日不复权日 K，截至 ${bars.at(-1).day}`);
    drawChart();
  }

  function showRecap(stock, trend, message) {
    const day = stock.recapDay;
    const readAt = trend?.readAt ?? Date.now();
    const archiveAt = Date.parse(stock.sourceAt);
    const archived = archiveAt >= Date.parse(`${day}T15:00:00+08:00`) && archiveAt <= readAt && dayFormat.format(archiveAt) === day;
    const closePrice = archived && positive(stock.closePrice) ? stock.closePrice : null;
    const limitPrice = archived && positive(stock.limitPrice) ? stock.limitPrice : null;
    const amount = archived && positive(stock.amountWan) ? stock.amountWan : null;
    const bars = trend?.bars || [];
    const bar = bars.at(-1);
    const hasDay = bar?.day === day;
    const finalBar = hasDay && (closePrice === null || bar.close === closePrice) &&
      (day !== trend.today || trend.quote.closed || closePrice !== null);
    const quote = finalBar && trend.quote.closed ? trend.quote : null;
    const chartBars = hasDay && !finalBar ? bars.slice(0, -1) : bars;
    showMetrics([
      ['当日收盘价', formatPrice(closePrice ?? (finalBar ? bar.close : null))],
      ['当日涨停价', formatPrice(limitPrice)],
      ['当日成交额', formatAmount(amount ?? quote?.amountWan)]
    ]);
    const capturedAt = Date.parse(stock.capturedAt);
    const captured = archived && capturedAt >= archiveAt && capturedAt <= readAt && dayFormat.format(capturedAt) === day;
    status.textContent = [
      archived ? `腾讯行情归档 ${timeFormat.format(archiveAt)}` : null,
      captured ? `采集 ${timeFormat.format(capturedAt)}` : null,
      chartBars.length ? `腾讯财经不复权日 K 截至 ${chartBars.at(-1).day}` : null,
      quote && (!archived || amount === null && quote.amountWan !== null) ? `行情 ${timeFormat.format(quote.sourceAt)}` : null,
      message || (finalBar ? null : hasDay ? '当日日线有出入或收盘未核验' : '暂缺所选日可核验日线'),
      `本页读取 ${timeFormat.format(readAt)}（北京）`
    ].filter(Boolean).join(' · ');
    showChart(chartBars);
  }

  function showLatest(trend) {
    const {bars, today, quote, readAt} = trend;
    const last = bars.at(-1);
    const live = last.day === today && !quote.closed;
    showMetrics([
      [live ? '最新日线价' : '最近收盘', formatPrice(last.close)],
      [live ? '行情日累计成交额' : '行情日成交额', formatAmount(quote.amountWan)]
    ]);
    const sourceTime = quote.sourceAt === null ? '报价时点未核验' : `行情 ${timeFormat.format(quote.sourceAt)}`;
    status.textContent = `腾讯财经 · 不复权日 K 截至 ${last.day}${live ? '（收盘未核验）' : ''} · ${sourceTime} · 本页读取 ${timeFormat.format(readAt)}（北京）`;
    showChart(bars);
  }

  async function load(stock, current) {
    const endDay = latestMode ? null : stock.recapDay;
    const trend = await readTrend(stock.code, endDay, current.signal);
    if (current.signal.aborted || request !== current || !dialog.open) return;
    const message = trend ? '' : sourceAllowed() ? '腾讯暂未返回可核验日线。' : stoppedMessage;
    if (endDay) showRecap(stock, trend, message);
    else if (trend) showLatest(trend);
    else status.textContent = message;
  }

  function showEventEvidence(node, label, details, values) {
    if (!node) return;
    node.hidden = latestMode;
    if (latestMode) return;
    const empty = !details ? '该交易日暂无归档' :
      details.status === 'restricted' ? '来源访问受限' :
        details.status === 'unavailable' ? '来源暂不可用' : '本股暂无可核验记录';
    node.textContent = [label, ...values, values.length ? null : empty, details?.source].filter(Boolean).join(' · ');
  }

  function showSessionEvents() {
    const details = activeStock.eventDetails;
    const sealRow = details?.seal?.row;
    const sealValues = [];
    if (sealRow?.firstClock) {
      sealValues.push(sealRow.firstClock);
      if (sealRow.openCount > 0) {
        sealValues.push(`开板 ${sealRow.openCount} 次`, sealRow.lastClock > sealRow.firstClock ? `最后回封 ${sealRow.lastClock}` : '最后回封待核');
      } else if (sealRow.openCount === 0) {
        sealValues.push('开板 0 次');
      }
    }
    showEventEvidence(seal, '首封', details?.seal, sealValues);

    const auctionRow = details?.auction?.row;
    const auctionValues = [];
    if (auctionRow?.clock) {
      auctionValues.push(formatPrice(auctionRow.price));
      if (positive(auctionRow.shares)) auctionValues.push(`成交 ${amountFormat.format(auctionRow.shares / 100)} 手`);
      if (positive(auctionRow.amountYuan)) auctionValues.push(`成交额 ${amountFormat.format(auctionRow.amountYuan)} 元`);
      auctionValues.push(`源时点 ${auctionRow.clock}`);
    }
    showEventEvidence(auction, '09:25 集合竞价', details?.auction, auctionValues);
  }

  function selectMode() {
    request?.abort();
    const current = new AbortController();
    request = current;
    const {recapDay, label, ladder} = activeStock;
    recap.textContent = latestMode ? '最新行情' : [`${recapDay} 复盘`, label, ladder === '—' ? '' : ladder].filter(Boolean).join(' · ');
    showSessionEvents();
    if (touch) {
      const sourceAt = Date.parse(activeStock.observedTouch?.sourceAt);
      const capturedAt = Date.parse(activeStock.observedTouch?.capturedAt);
      const verified = !latestMode && Number.isFinite(sourceAt) && capturedAt >= sourceAt && capturedAt <= Date.now() &&
        dayFormat.format(sourceAt) === recapDay && dayFormat.format(capturedAt) === recapDay;
      touch.hidden = !verified;
      touch.textContent = verified ? `首次快照观察到涨停价 · 报价 ${timeFormat.format(sourceAt)} · 采集 ${timeFormat.format(capturedAt)}（北京）` : '';
    }
    if (latest) {
      latest.hidden = !recapDay;
      latest.textContent = latestMode ? '返回所选日复盘' : '查看最新行情';
    }
    metrics.hidden = chart.hidden = true;
    series = [];
    const loading = '正在读取腾讯日线…';
    if (latestMode) status.textContent = loading;
    else showRecap(activeStock, null, loading);
    void load(activeStock, current);
  }

  function open(stock, opener) {
    const {code, name, recapDay} = stock || {};
    if (!/^(?:(?:60[0135]|68[89])\d{3}\.SH|(?:00[0123]|30[01])\d{3}\.SZ)$/.test(code || '')) return false;
    trigger = opener;
    const day = validDay(recapDay) && recapDay <= dayFormat.format(Date.now()) ? recapDay : null;
    activeStock = {...stock, recapDay: day};
    latestMode = !day;
    field('title').textContent = `${name || code} · ${code}`;
    field('archive').href = `../company-dossier.html?symbol=${encodeURIComponent(code)}`;
    field('mobile').href = `https://m.10jqka.com.cn/stockpage/hs_${code.slice(0, 6)}/`;
    if (!dialog.open) dialog.showModal();
    selectMode();
    close.focus();
    return true;
  }

  function onSourceStopped() {
    if (!dialog.open || sourceAllowed()) return;
    request?.abort();
    if (activeStock && !latestMode) showRecap(activeStock, null, stoppedMessage);
    else {
      metrics.hidden = true;
      showChart([]);
      status.textContent = stoppedMessage;
    }
  }

  close.addEventListener('click', () => dialog.close());
  latest?.addEventListener('click', () => {
    if (!activeStock?.recapDay) return;
    latestMode = !latestMode;
    selectMode();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    request?.abort();
    if (trigger?.isConnected) trigger.focus({preventScroll: true});
    trigger = null;
    activeStock = null;
  });
  window.addEventListener('books:technical-source-state', onSourceStopped);
  window.addEventListener('storage', event => { if (event.key === stopKey && event.newValue) onSourceStopped(); });
  window.addEventListener('resize', drawChart);
  window.BooksLimitCard = {open};
})();
