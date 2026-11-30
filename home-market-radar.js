'use strict';
(function (root, factory) {
  const radar = factory();
  if (typeof module === 'object' && module.exports) module.exports = radar;
  else for (const host of document.querySelectorAll('[data-home-radar]')) radar.mount(host, root);
})(globalThis, function () {
  const minute = 60000;
  const fresh = (ts, now, maxAge) => Number.isFinite(ts) && ts <= now + 5000 && ts >= now - maxAge;
  const percent = value => (value > 0 ? '+' : '') + value.toFixed(2) + '%';
  const localTime = ts => new Date(ts).toLocaleTimeString('zh-CN', {timeZone:'Asia/Shanghai', hour12:false});
  const stamp = ts => new Date(ts).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai', hour12:false});

  // Keep one exchange-timestamped sample per five seconds. A suspended tab cannot bridge a gap.
  function track(history, quotes, now) {
    for (const quote of quotes) {
      if (!fresh(quote.ts, now, 90000) || !(quote.price > 0)) continue;
      const series = (history.get(quote.id) || []).filter(point => point.ts >= quote.ts - 70000);
      if (series.length && series[series.length-1].ts >= quote.ts) continue;
      if (series.length && Math.floor(series[series.length-1].ts / 5000) === Math.floor(quote.ts / 5000)) series.pop();
      series.push({ts:quote.ts, price:quote.price});
      history.set(quote.id, series);
    }
  }
  function cryptoRows(history, quotes, now) {
    return quotes.filter(q => fresh(q.ts, now, 90000) && q.price > 0).map(q => {
      const historyPoints = history.get(q.id) || [];
      let base = null;
      for (const point of historyPoints) {
        const lag = Math.abs((q.ts - point.ts) - minute);
        if (lag <= 5000 && (!base || lag < Math.abs((q.ts - base.ts) - minute))) base = point;
      }
      return {...q, delta:base ? 100 * (q.price / base.price - 1) : null};
    });
  }

  function stockView(data, market, now, calendar) {
    function eligible(row) {
      if (row.market !== market) return false;
      const time = Date.parse(row.sourceTime);
      return time <= now + 5000 && calendar?.inSession(market,calendar.clock(market,time));
    }
    const observations = (data.observations || []).filter(eligible);
    const alertsInSession = (data.alerts || []).filter(eligible);
    const records = [...observations,...alertsInSession];
    const recent = records.filter(row => fresh(Date.parse(row.sourceTime), now, 120000));
    const alerts = alertsInSession.filter(row => fresh(Date.parse(row.sourceTime),now,120000))
      .sort((a,b) => Date.parse(b.sourceTime) - Date.parse(a.sourceTime));
    const last = records.reduce((max,item) => Math.max(max, Date.parse(item.sourceTime)), 0);
    return {last, count:new Set(recent.map(row => row.symbol)).size, alerts};
  }

  function dailyDates(data, calendar, now) {
    const collectedAt = data.collectedAt ?? data.asOf;
    const collected = Date.parse(collectedAt);
    const latest = calendar?.latestClosed('CN', now);
    const sourceDay = data.tradingDate;
    const tradingDate = calendar?.session('CN', sourceDay).open &&
      sourceDay <= calendar.latestClosed('CN', collected)?.date ? sourceDay : null;
    const historical = !!latest && (tradingDate ? tradingDate < latest.date : collected < Date.parse(latest.closeTime));
    return {collectedAt, tradingDate, historical};
  }

  function minuteState(snapshot, market, now, calendar, readError) {
    const empty = {alerts:[]};
    if (!snapshot) return {...empty, status:readError?'source_failure':'loading', text:readError?'公开分钟文件暂时无法读取':'正在读取分钟记录…'};
    const info = stockView(snapshot,market,now,calendar);
    const sourceStatus = snapshot.markets?.[market]?.status;
    const last = info.last ? ' · 最近样本 '+stamp(info.last) : '';
    if (!info.last && sourceStatus === 'not_configured') return {...empty, status:'not_configured', text:'还没有接入公开分钟样本'};
    if (!info.count && sourceStatus === 'unavailable') return {...empty, status:'source_failure', text:'分钟数据来源读取失败'+last};
    if (!info.count && sourceStatus === 'restricted') return {...empty, status:'restricted', text:'分钟数据展示权限待核验'+last};
    const marketClock = calendar?.clock(market,now);
    const day = marketClock && calendar.session(market,marketClock.date);
    if (!day?.verified) return {...empty, status:'calendar_unverified', text:'交易日历待核验'+last};
    if (!calendar.inSession(market,marketClock)) {
      const label = !day.open?'休市':marketClock.time>=day.close?'已收盘':marketClock.time<day.intervals[0][0]?'盘前':'午间休市';
      return {...empty, status:'closed', text:label+last};
    }
    if (!info.last) return {...empty, status:'no_samples', text:'本批暂无公开分钟样本'};
    if (!info.count) return {...empty, status:'stale', text:'分钟样本已过期'+last};
    const result = info.alerts.length ? info.alerts.length+' 条异动' : '本批未触发异动';
    return {status:info.alerts.length?'alerts':'no_alerts', text:info.count+' 只证券有分钟样本 · '+result+' · '+localTime(info.last), alerts:info.alerts};
  }

  function moverConfig(market, direction = 'gainers') {
    const common = {width:'100%', height:'100%', locale:'zh_CN', colorTheme:'light'};
    const china = 'https://www.tradingview.com/markets/stocks-china/';
    if (market === 'watch') return {
      label:'沪深观察', script:'market-overview', source:china,
      widget:{...common, showChart:false, showSymbolLogo:false, tabs:[{title:'沪深观察', symbols:[
        {s:'SSE:600519',d:'贵州茅台'}, {s:'SZSE:000858',d:'五粮液'},
        {s:'SSE:601398',d:'工商银行'}, {s:'SZSE:000333',d:'美的集团'},
        {s:'SSE:600036',d:'招商银行'}, {s:'SZSE:002594',d:'比亚迪'},
        {s:'SSE:601318',d:'中国平安'}, {s:'SZSE:300750',d:'宁德时代'}
      ]}]}
    };
    if (market !== 'us' || !['gainers','losers'].includes(direction)) throw Error('未知榜单');
    return {
      label:direction === 'gainers' ? '美股涨幅榜' : '美股跌幅榜', script:'screener',
      source:'https://www.tradingview.com/markets/stocks-usa/market-movers-' + direction + '/',
      widget:{...common, market:'america', defaultScreen:'top_' + direction,
        defaultColumn:'overview', showToolbar:false}
    };
  }

  function mount(host, env) {
    const doc = host.ownerDocument;
    const calendar = env.BooksMarketCalendar;
    const el = (tag, text, cls) => {
      const node = doc.createElement(tag);
      if (text != null) node.textContent = text;
      if (cls) node.className = cls;
      return node;
    };
    const link = (label, href) => {
      const anchor = el('a', label);
      anchor.href = href;
      return anchor;
    };
    const title = el('h2', '市场异动');
    const header = el('header', null, 'radar-head');
    header.append(title, el('span', '北京时间'));
    const crypto = el('section', null, 'radar-crypto');
    const cryptoHead = el('div', null, 'radar-section-heading');
    cryptoHead.append(el('h3','加密现货'), link('Bitget 行情 ↗','crypto.html'));
    const cryptoStatus = el('p','正在连接 Bitget 现货报价…','radar-status');
    const cryptoRowsNode = el('ul',null,'radar-rows');
    const cryptoColumns = el('div', null, 'radar-crypto-columns');
    const cryptoWindow = el('span');
    cryptoColumns.append(el('span','交易对'), cryptoWindow);
    cryptoColumns.hidden = true;
    crypto.append(cryptoHead, cryptoStatus, cryptoColumns, cryptoRowsNode);

    const stockNodes = {};
    const stocks = el('div', null, 'radar-stocks');
    const rules = el('details', null, 'radar-rules');
    rules.append(el('summary', '异动计算规则'),
      el('p', '加密现货比较最新价格与约 60 秒前的价格（允许相差 5 秒）。涨跌达到 ±1% 时，按涨跌绝对值列出最多 3 对。积累样本期间或没有触发时，展示滚动 24 小时涨跌绝对值最大的 3 对。'),
      el('p', '股票分钟成交额达到过去同一交易时段、同一分钟成交额中位数的 3 倍，标记为放量观察。最多取最近 20 个有效交易日，至少需 10 天。同时一分钟涨跌达到 ±1%，标记为量价异动。A 股日榜按同一批公开快照的日涨跌幅分别降序、升序排列，涨榜和跌榜各取 3 只，同幅按代码升序。仅纳入有有效价格和涨跌幅的证券。'));
    const minutes = el('section', null, 'radar-minutes');
    minutes.setAttribute('aria-label','股票分钟异动');
    host.replaceChildren(header,stocks,minutes,rules);

    function mountQuotePanel(panel, market, toolbar, board) {
      const tabs = el('div', null, 'radar-mover-tabs');
      tabs.setAttribute('role','group');
      tabs.setAttribute('aria-label', market === 'us' ? '美股榜单方向' : '沪深观察视图');
      const stage = el('div', null, 'radar-mover-stage');
      const source = link('', '');
      source.target = '_blank'; source.rel = 'noopener nofollow';
      const alternate = link('', '');
      alternate.hidden = true; alternate.target = '_blank'; alternate.rel = 'noopener nofollow';
      const sources = el('div', null, 'radar-mover-sources');
      sources.hidden = true;
      sources.append(source, alternate);
      const feedback = el('p', '', 'radar-mover-feedback');
      feedback.setAttribute('role','status');
      const retry = el('button', '重新连接', 'radar-retry');
      retry.type = 'button'; retry.hidden = true;
      const recovery = el('div', null, 'radar-recovery');
      recovery.append(feedback, retry);
      toolbar.append(tabs);
      panel.append(stage, recovery, sources);

      let direction = 'gainers', cleanup, retryTimer, lastFailure = 0;
      const buttons = new Map();
      let watchView = 'compact';
      const choices = market === 'us' ? [['gainers','涨幅'],['losers','跌幅']] : [['compact','简表'],['quotes','报价']];
      for (const [kind, label] of choices) {
        const button = el('button',label);
        button.type = 'button';
        if (market === 'us') button.dataset.kind = kind;
        else button.dataset.watchView = kind;
        button.addEventListener('click', () => {
          if (market === 'us') {
            if (kind === direction) return;
            direction = kind;
          } else {
            if (kind === watchView && board.dataset.watchMode !== 'fallback') return;
            watchView = kind;
          }
          load(true);
        });
        tabs.append(button);
        buttons.set(kind,button);
      }
      function load(autoRetry, fallback = false) {
        cleanup?.();
        clearTimeout(retryTimer);
        lastFailure = 0;
        const config = moverConfig(market,direction);
        const compact = market === 'watch' && watchView === 'compact' && !fallback;
        const selected = market === 'us' ? direction : compact ? 'compact' : 'quotes';
        if (market === 'watch') board.dataset.watchMode = compact ? 'compact' : fallback ? 'fallback' : 'quotes';
        for (const [kind, button] of buttons) button.setAttribute('aria-pressed',String(kind === selected));
        source.href = config.source;
        source.textContent = market === 'us' ? config.label + '原榜 ↗' : '中国股票行情 ↗';
        if (market === 'us') {
          const opposite = moverConfig('us', direction === 'gainers' ? 'losers' : 'gainers');
          alternate.href = opposite.source;
          alternate.textContent = opposite.label + '原榜 ↗';
        }
        retry.setAttribute('aria-disabled','true');
        stage.hidden = false;
        stage.setAttribute('aria-busy','true');
        feedback.textContent = '正在读取' + config.label + '…';

        let active = true, timer, observer, messageListener;
        function observeFrame(frame) {
          frame.addEventListener('load', () => {
            if (!active) return;
            clearTimeout(timer);
            stage.setAttribute('aria-busy','false');
            feedback.textContent = fallback ? '简表暂不可用，外部报价内容待核验。' : '外部组件已载入，报价内容待核验。';
            sources.hidden = false;
            retry.hidden = false;
            retry.setAttribute('aria-disabled','false');
          }, {once:true});
          frame.addEventListener('error', unavailable, {once:true});
        }
        function dispose() {
          active = false;
          clearTimeout(timer);
          observer?.disconnect();
          if (messageListener) env.removeEventListener('message',messageListener);
          stage.replaceChildren();
        }
        function unavailable() {
          if (!active) return;
          dispose();
          stage.hidden = true;
          stage.setAttribute('aria-busy','false');
          lastFailure = Date.now();
          sources.hidden = false;
          alternate.hidden = market !== 'us';
          feedback.textContent = config.label + (autoRetry ? '连接失败，稍后自动重试。' : '暂时无法加载，可打开行情来源。');
          retry.hidden = false;
          retry.setAttribute('aria-disabled','false');
          if (autoRetry) retryTimer = setTimeout(() => { if (!doc.hidden) load(false, fallback); }, 20000);
        }
        cleanup = dispose;
        if (compact) {
          const frame = el('iframe');
          frame.title = '沪深八股日涨跌';
          frame.src = 'home-watch-quotes.html?v=1cc79a42';
          const useFullQuotes = () => { if (active) load(autoRetry,true); };
          messageListener = event => {
            if (!active || event.origin !== env.location.origin || event.source !== frame.contentWindow ||
                event.data?.type !== 'books:watch-widget') return;
            if (event.data.status === 'ready' && event.data.count === 8) {
              clearTimeout(timer);
              stage.setAttribute('aria-busy','false');
              feedback.textContent = '';
              sources.hidden = false;
              retry.setAttribute('aria-disabled','false');
            } else if (event.data.status === 'unavailable') useFullQuotes();
          };
          env.addEventListener('message', messageListener);
          frame.addEventListener('error',useFullQuotes,{once:true});
          timer = setTimeout(useFullQuotes,20000);
          stage.replaceChildren(frame);
          return;
        }
        timer = setTimeout(unavailable,15000);
        const wrapper = el('div',null,'tradingview-widget-container');
        const target = el('div',null,'tradingview-widget-container__widget');
        const credit = el('div',null,'tradingview-widget-copyright');
        const attribution = link(config.label + ' · TradingView',config.source);
        attribution.target = '_blank'; attribution.rel = 'noopener nofollow';
        credit.append(attribution);
        wrapper.append(target,credit);
        stage.replaceChildren(wrapper);
        observer = new env.MutationObserver(() => {
          const frame = wrapper.querySelector('iframe');
          if (!frame || !active) return;
          observer.disconnect();
          frame.title = config.label + ' · TradingView';
          observeFrame(frame);
        });
        observer.observe(wrapper, {subtree:true,childList:true});
        const script = el('script');
        script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-' + config.script + '.js';
        script.async = true;
        script.textContent = JSON.stringify(config.widget);
        script.addEventListener('error',unavailable,{once:true});
        wrapper.append(script);
      }
      retry.addEventListener('click', () => {
        if (retry.getAttribute('aria-disabled') !== 'true') load(true, board.dataset.watchMode === 'fallback');
      });
      env.addEventListener('online', () => { if (lastFailure && !doc.hidden) load(true, board.dataset.watchMode === 'fallback'); });
      doc.addEventListener('visibilitychange', () => {
        if (!doc.hidden && lastFailure && Date.now()-lastFailure >= 20000) load(true, board.dataset.watchMode === 'fallback');
      });
      load(true);
    }
    function mountDailyBoard(panel) {
      const path = 'wenyuanw/a-share-heatmap/main/src/lib/data/market-heatmap-fallback.json';
      const source = link('数据来源 ↗', 'https://github.com/' + path.replace('/main/', '/blob/main/'));
      source.target = '_blank'; source.rel = 'noopener';
      const footer = el('div', null, 'radar-mover-sources');
      const info = el('p', '正在读取最近涨跌榜…', 'radar-cadence');
      info.dataset.dailyState = 'loading';
      const distribution = el('div', null, 'radar-day-lists');
      const refreshStatus = el('span', '', 'radar-cadence');
      footer.append(source, refreshStatus);
      panel.append(info, distribution, footer);
      const cacheKey = 'books-home-daily-ranks-v1';
      let current, origin, polling = false, archivePending = true, lastCheck = 0;
      let nearViewport = !env.IntersectionObserver;
      function describe() {
        if (!current) return;
        const {collectedAt,tradingDate,historical} = dailyDates(current,calendar,Date.now());
        const when = el('time', new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'short'}).format(new Date(collectedAt)));
        when.dateTime = collectedAt;
        when.dataset.dailyAsof = '';
        info.dataset.dailyOrigin = origin;
        info.dataset.dailyState = historical?'historical':tradingDate?'close':'unverified';
        const period = (historical?'历史快照 · ':'') + (tradingDate?tradingDate+' 收盘 · ':'');
        const coverage = ' 北京 · ' + current.priced.toLocaleString('zh-CN') + ' 只有效报价' + (tradingDate?'':' · 行情交易日待核验');
        info.replaceChildren(period+'采集 ',when,coverage);
      }
      function show(data, nextOrigin) {
        const collected = Date.parse(data?.collectedAt ?? data?.asOf);
        if (!Number.isFinite(collected) || collected > Date.now() || !Number.isInteger(data.priced) || data.priced < 1) throw Error('涨跌榜快照未通过校验');
        if (!['gainers','losers'].every(key => Array.isArray(data[key]) && data[key].length <= 3 &&
          data[key].every(row => row && /^\d{6}$/.test(row.code) && typeof row.name === 'string'))) throw Error('涨跌榜名单未通过校验');
        if (current) {
          const before = dailyDates(current,calendar,Date.now()), next = dailyDates(data,calendar,Date.now());
          if (Date.parse(before.collectedAt) > collected ||
              (Date.parse(before.collectedAt) === collected && origin === 'upstream') ||
              (before.tradingDate && (!next.tradingDate || next.tradingDate < before.tradingDate))) return;
        }
        current = data;
        origin = nextOrigin;
        if (origin === 'upstream') {
          refreshStatus.textContent = '';
          try { env.localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
        }
        describe();
        distribution.replaceChildren();
        for (const [key,title] of [['gainers','涨幅前三'],['losers','跌幅前三']]) {
          const group = el('section');
          group.dataset.dailySide = key;
          group.append(el('h4',title));
          const list = el('ol');
          for (const row of data[key]) {
            const item = el('li');
            item.dataset.code = row.code;
            item.append(el('strong',row.name),el('span',row.code));
            list.append(item);
          }
          if (list.childElementCount) group.append(list);
          else group.append(el('p','本批无符合方向的股票','radar-cadence'));
          distribution.append(group);
        }
      }
      function showUnavailable() {
        if (current || archivePending || polling || !lastCheck) return;
        info.dataset.dailyState = 'unavailable';
        info.textContent = '暂无可核验的涨跌榜，可打开数据来源查看。';
      }
      async function json(url, timeoutMs, allowFailure = false) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(),timeoutMs);
        try {
          const response = await env.fetch(url, {credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-cache',signal:controller.signal});
          if (!response.ok && !(allowFailure && response.status === 503)) throw Error('行情来源无法读取');
          return await response.json();
        } finally {
          clearTimeout(timer);
        }
      }
      async function refresh() {
        if (!nearViewport || doc.hidden) return;
        describe();
        if (polling || Date.now() - lastCheck < 15 * minute) return;
        polling = true;
        lastCheck = Date.now();
        try {
          const result = await json('api/home/a-daily-movers',10_000,true);
          if (result?.schema !== 'books.home.a-daily-movers.v1' || (result.status === 'ready' && !result.snapshot)) throw Error('涨跌榜格式未通过校验');
          if (result.snapshot) show(result.snapshot, 'upstream');
          refreshStatus.textContent = result.status === 'ready' ? '' :
            result.status === 'restricted' ? '数据来源拒绝访问' :
            result.status === 'rate_limited' ? '数据来源限流，稍后更新' : '上游本次未能刷新';
        } catch {
          refreshStatus.textContent = '上游本次未能刷新';
        } finally {
          polling = false;
          showUnavailable();
        }
      }
      try { show(JSON.parse(env.localStorage.getItem(cacheKey)), 'cached'); } catch {}
      json('research-data/a-daily-movers.json',8000).then(data => show(data,'bundled')).catch(() => {}).finally(() => {
        archivePending = false;
        showUnavailable();
      });
      if (env.IntersectionObserver) new env.IntersectionObserver(entries => {
        nearViewport = entries.at(-1)?.isIntersecting ?? nearViewport;
        refresh();
      }, {rootMargin:'160px 0px'}).observe(panel);
      refresh();
      setInterval(refresh, 15 * minute);
      doc.addEventListener('visibilitychange',refresh);
    }
    function marketHeading(name, action, href) {
      const heading = el('div',null,'radar-section-heading');
      heading.append(el('h3',name),link(action,href));
      return heading;
    }

    const daily = el('section',null,'radar-stock-board radar-daily');
    daily.dataset.moverMarket = 'a';
    const dailyBody = el('div',null,'radar-main-body');
    daily.append(marketHeading('A 股涨跌榜','A 股筛选 →','screening/index.html#stock-desk'),dailyBody);
    const us = el('section',null,'radar-stock-board radar-quotes');
    us.dataset.moverMarket = 'us';
    const watch = el('section',null,'radar-equity-watch radar-quotes');
    watch.dataset.equityWatch = '';
    stocks.append(daily,crypto,us,watch);
    mountDailyBoard(dailyBody);

    function quoteBoard(board, market, heading, cadence) {
      const toolbar = el('div',null,'radar-quote-toolbar');
      toolbar.append(el('span',cadence,'radar-cadence'));
      const panel = el('div',null,'radar-main-body');
      board.append(heading,toolbar,panel);
      mountQuotePanel(panel,market,toolbar,board);
    }
    quoteBoard(us,'us',marketHeading('美股日涨跌榜','美股筛选 →','us.html#public-market-title'),'交易日涨跌 · 可能延迟');
    const watchHeading = el('div',null,'radar-section-heading');
    watchHeading.append(el('h3','沪深观察'));
    quoteBoard(watch,'watch',watchHeading,'8 只观察股 · 日终');

    function minuteMarket(market, name, sourceLabel, sourceUrl) {
      const group = el('section',null,'radar-minute-market');
      group.dataset.minuteMarket = market;
      const status = el('p','正在读取分钟记录…','radar-status');
      const list = el('ul',null,'radar-rows');
      const source = link(sourceLabel,sourceUrl);
      source.target = '_blank'; source.rel = 'noopener';
      group.append(el('h4',name + '分钟异动'),status,source,list);
      minutes.append(group);
      stockNodes[market] = {status,list};
    }
    minuteMarket('a','A 股','盘口异动 ↗','https://quote.eastmoney.com/changes/');
    minuteMarket('us','美股','停复牌公告 ↗','https://www.nasdaqtrader.com/trader.aspx?id=TradeHalts');
    const history = new Map();
    let feed = {quotes:[], total:20, unavailable:false};
    let snapshot, stockError = false, pending = false;
    const openedAt = Date.now();
    function renderCrypto() {
      const now = Date.now();
      const rows = cryptoRows(history,feed.quotes,now);
      cryptoRowsNode.replaceChildren();
      cryptoColumns.hidden = !rows.length;
      if (!rows.length) {
        const last = feed.quotes.reduce((t,row)=>Math.max(t,row.ts),0);
        cryptoStatus.textContent = last ? '报价已过期 · 最近来源时间 ' + stamp(last) :
          feed.unavailable || now - openedAt > 9000 ? '暂时连不上 Bitget · 页面打开时会重试' : '正在连接 Bitget 现货报价…';
        return;
      }
      const comparable = rows.filter(r => r.delta !== null);
      const alerts = comparable.filter(r => Math.abs(r.delta) >= 1).sort((a,b) => Math.abs(b.delta) - Math.abs(a.delta));
      const observed = rows.filter(r => Number.isFinite(r.change)).sort((a,b) => Math.abs(b.change) - Math.abs(a.change));
      const latest = Math.max(...rows.map(r => r.ts));
      const minuteState = alerts.length ? alerts.length + ' 个分钟异动' : comparable.length ?
        comparable.length + ' 对有分钟对照，未触发 1%' : '正在积累 1 分钟对照';
      cryptoStatus.textContent = rows.length + '/' + feed.total + ' 对有报价 · ' + minuteState + ' · ' + localTime(latest);
      cryptoWindow.textContent = alerts.length ? '近 1 分钟异动' : '24 小时涨跌';
      for (const row of (alerts.length ? alerts : observed).slice(0,3)) {
        const item = el('li'), value = alerts.length ? row.delta : row.change;
        item.append(el('strong',row.id),el('span',alerts.length ? '近 1 分钟异动' : '24 小时涨跌','sr-only'),el('b',percent(value),value>0?'radar-up':value<0?'radar-down':''));
        cryptoRowsNode.append(item);
      }
    }
    doc.addEventListener('books:bitget-quotes', event => {
      feed = event.detail;
      track(history,feed.quotes,Date.now());
      renderCrypto();
    });
    function renderStocks() {
      for (const [market, nodes] of Object.entries(stockNodes)) {
        nodes.list.replaceChildren();
        const info = minuteState(snapshot,market,Date.now(),calendar,stockError);
        nodes.status.dataset.state = info.status;
        nodes.status.textContent = info.text + (snapshot && stockError?' · 本次刷新失败':'');
        for (const row of info.alerts.slice(0,3)) {
          const item = el('li');
          item.append(el('strong',row.name ? row.name + ' ' + row.symbol : row.symbol),el('span',row.level==='confirmed'?'量价异动':'放量观察'),el('b',percent(row.priceChange1m*100)));
          nodes.list.append(item);
        }
      }
    }
    async function read() {
      if (pending || doc.hidden) return;
      pending = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await env.fetch('research-data/snapshot.json',{cache:'no-cache', credentials:'omit',redirect:'error', signal:controller.signal});
        if (!response.ok) throw Error();
        const next = env.BooksStockWorkspace.validate(await response.json());
        if (snapshot && Date.parse(next.publishedAt) < Date.parse(snapshot.publishedAt)) throw Error();
        snapshot = next; stockError = false;
      } catch {stockError = true;}
      finally {clearTimeout(timeout); pending = false; renderStocks();}
    }
    let clock, poll;
    function resume() {
      clearInterval(clock); clearInterval(poll);
      if (doc.hidden) return;
      read(); renderCrypto();
      clock = setInterval(() => {renderCrypto();renderStocks();},10000);
      poll = setInterval(read,60000);
    }
    doc.addEventListener('visibilitychange',resume);
    resume();
  }
  return {track,cryptoRows,stockView,dailyDates,minuteState,moverConfig,mount};
});
