(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.BooksUsSelection = api;
    if (root.document) api.mount(root);
  }
})(globalThis, function () {
  'use strict';

  const SCHEMA = 'books.us.selection.v1';
  const MODES = ['short', 'value', 'dca'];
  const shortResearchRules = { MOMENTUM_BURST: '短线动量突增', EP: '公告跳空观察' };
  const shortStatusLabels = {
    sold: '失效观察', invalidated: '条件失效', data_missing: '跟踪资料待核',
    overextended: '超过观察上限', tracking: '突破后跟踪', watch: '等待触发', triggered: '突破观察价已越过'
  };
  const shortStatusOrder = Object.keys(shortStatusLabels);
  const shortSortKeys = ['distance', 'amount', 'change', 'status'];
  const finite = Number.isFinite;
  const reasonText = reason => typeof reason === 'string' ? reason : reason.message;
  const modeRows = (snapshot, mode) => snapshot ? (mode === 'short' ? snapshot.short : mode === 'value' ? snapshot.fundamentals : snapshot.dca).rows : [];
  const sectorNames = {
    'Information Technology': '信息技术', Technology: '信息技术', Semiconductors: '半导体',
    Financials: '金融', 'Health Care': '医疗保健', Industrials: '工业',
    'Consumer Discretionary': '可选消费', 'Consumer Staples': '必需消费',
    Communication: '通信服务', 'Communication Services': '通信服务', Energy: '能源',
    Utilities: '公用事业', Materials: '原材料', 'Real Estate': '房地产'
  };
  const sectorName = name => sectorNames[name] || name;
  const sectorLabels = { trough: '低谷条件成立', weak_price: '行情偏弱', weak_business: '经营承压', not_trough: '低谷条件未达', pending: '证据不足' };
  const sectorQualified = row => row.sectorValue?.state === 'confirmed_relative';
  const valueViews = { de_rating: '估值下杀', industry_leader: '行业龙头', industry_strength: '行业领涨' };
  const isValueView = status => Object.hasOwn(valueViews, status);
  const priceBands = { under_5: '低于 5', '5_to_under_10': '5 至不足 10', '10_to_under_20': '10 至不足 20', '20_to_under_50': '20 至不足 50', '50_or_more': '50 及以上' };
  const searchText = value => String(value || '').normalize('NFKC').toLowerCase().trim();
  const tickerText = value => searchText(value).replace(/\b(?:nasdaq|nyse(?: arca| american)?|amex|cboe|us)\s*[:：]\s*/gi, '').replace(/\.us\b/gi, '').replaceAll('-', '.');

  function stockMatches(row, query) {
    const terms = tickerText(query).split(/\s+/).filter(Boolean);
    if (!terms.length) return true;
    const symbol = tickerText(row.symbol);
    const names = [row.name, row.nameZh, row.shortName, row.nameEn].filter(Boolean).map(searchText);
    return terms.every(term => symbol === term || names.some(name => name.includes(term)));
  }

  function initialState() {
    return {
      mode: 'short', search: '', strategy: '', pageSize: '24', page: 1,
      shortSort: { key: 'status', direction: 'descending' }, detailSymbol: null,
      minPrice: 5, minTurnover: 10, minStrength: 0, shortStatus: '',
      valuePe: 20, valueFcf: 4, valueDebt: 3, valuePriceBand: '', valueStatus: 'low_multiple',
      dcaFee: .2, dcaYears: 3, dcaStatus: 'candidate',
      snapshot: null, loadedViews: new Set(), progress: null, phase: 'loading', error: '', readAt: null,
      chartWindows: {}, chartErrors: {}, requestId: 0
    };
  }

  function validateSnapshot(value) {
    if (!value || value.schema !== SCHEMA || !value.short || !value.fundamentals || !value.dca) throw Error('结果格式未通过核验');
    for (const group of [value.short, value.fundamentals, value.dca]) {
      if (!Array.isArray(group.rows) || group.rows.some(row => !row || typeof row.symbol !== 'string' || !row.symbol)) throw Error('股票结果格式未通过核验');
    }
    return value;
  }

  function shortStatus(row) {
    const position = row.trendPosition;
    if (position?.state === 'sold') return 'sold';
    if (position?.state === 'data_missing') return 'data_missing';
    if (position?.state === 'holding') return position.entry?.date && position.entry.date === position.asOf ? 'triggered' : 'tracking';
    if (row.status === 'data_missing') return 'data_missing';
    if (row.status === 'invalid' || row.status === 'invalidated') return 'invalidated';
    if (row.phase === 'tracking' || row.isNewB === false && row.status === 'B') return 'tracking';
    if (row.status === 'B' || row.status === 'triggered') return 'triggered';
    if (row.status === 'overextended' || finite(row.close) && finite(row.maxEntry) && row.close > row.maxEntry) return 'overextended';
    return 'watch';
  }

  function shortReference(row) {
    return row.trendPosition?.reference || { trigger: row.trigger, defense: row.invalidation, maxEntry: row.maxEntry };
  }

  function shortTableMetrics(row, asOf) {
    const { trigger } = shortReference(row);
    const quote = row.quoteMetrics?.asOf === asOf ? row.quoteMetrics : null;
    return {
      distance: row.asOf === asOf && finite(row.close) && row.close > 0 && finite(trigger) && trigger > 0 ? (row.close / trigger - 1) * 100 : null,
      amount: finite(quote?.amount) && quote.amount > 0 ? quote.amount : null,
      approximate: quote?.amountBasis === 'close_times_provider_volume_proxy',
      change: finite(quote?.changePercent) ? quote.changePercent : null,
      status: shortStatusOrder.indexOf(shortStatus(row))
    };
  }

  function sortShortRows(rows, sort, asOf) {
    const { key, direction } = sort;
    const order = direction === 'ascending' ? 1 : -1;
    return rows.map(row => {
      const value = shortTableMetrics(row, asOf)[key];
      return { row, value: key === 'distance' && value !== null ? Math.abs(value) : value };
    }).sort((a, b) => {
      if ((a.value === null) !== (b.value === null)) return a.value === null ? 1 : -1;
      return (a.value - b.value) * order || a.row.symbol.localeCompare(b.row.symbol, 'en');
    }).map(({ row }) => row);
  }

  function strategyKey(row, mode) {
    return mode === 'short' ? row.rule : mode === 'value' ? row.sectorValue?.sector || row.industry : row.kind;
  }

  function shortStrategy(row, rule) {
    if (!rule) return row;
    const view = row.strategyViews?.[rule];
    if (view) return { ...row, ...view, chartRule: rule };
    const hit = row.hits?.find(item => item.rule === rule);
    if (!hit) return row.rule === rule ? row : null;
    return { ...row, ...hit, hits: [hit], phase: '', trendPosition: null, followup: null, triggerFollowup: null, chartUrl: null };
  }

  function batchPriceBand(row, snapshot) {
    const basis = row.quoteBand || row.valuationBasis;
    return snapshot.asOf && (row.quoteBand || (!snapshot.fundamentals.scope?.stale && !row.stale)) && typeof basis?.priceAsOf === 'string' &&
      basis.priceAsOf.slice(0, 10) === snapshot.asOf && Object.hasOwn(priceBands, basis.priceBandUsd) ? basis.priceBandUsd : null;
  }

  function compressionWindows(row, asOf) {
    if (!asOf || row.stale || row.valuationHistory?.asOf !== asOf) return [];
    return [60, 120].flatMap(sessions => {
      const evidence = row.valuationHistory.windows?.[sessions];
      return evidence?.status === 'ready' && evidence.endDate === asOf && finite(evidence.peChangePct)
        ? [{ sessions, ...evidence }] : [];
    }).sort((a, b) => a.peChangePct - b.peChangePct);
  }

  function rankKey(view) {
    return view === 'industry_leader' ? 'businessRank' : 'priceRank';
  }

  function valueViewSummary(snapshot, view) {
    const { fundamentals, asOf } = snapshot || {};
    if (!asOf || !fundamentals || fundamentals.scope?.stale) return null;
    if (view === 'de_rating') {
      const history = fundamentals.valuationHistory;
      return history?.asOf === asOf ? {
        count: history.compared > 0 ? history.candidateCount : null,
        coverage: history.compared, total: history.requested, reason: history.reason,
        threshold: finite(history.thresholdPct) ? history.thresholdPct : 20
      } : null;
    }
    const sectors = fundamentals.sectors;
    if (sectors?.asOf !== asOf || !sectors.leaderCounts) return null;
    const business = view === 'industry_leader', key = rankKey(view);
    const coverage = fundamentals.rows?.filter(row => !row.stale && finite(row.sectorValue?.[key]?.rank)).length;
    return { count: coverage ? sectors.leaderCounts[business ? 'businessLeaders' : 'priceLeaders'] : null, coverage, reason: sectors.reason };
  }

  function sortValueView(rows, view, asOf) {
    const rank = row => view === 'de_rating' ? compressionWindows(row, asOf)[0]?.peChangePct : row.sectorValue?.[rankKey(view)]?.rank;
    return rows.slice().sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol, 'en'));
  }

  function filterRows(snapshot, state) {
    const search = state.search.trim();
    const valueView = state.mode === 'value' && isValueView(state.valueStatus) ? state.valueStatus : null;
    const summary = valueView ? valueViewSummary(snapshot, valueView) : null;
    let rows = modeRows(snapshot, state.mode);
    if (state.mode === 'short' && state.strategy) rows = rows.map(row => shortStrategy(row, state.strategy)).filter(Boolean);
    return rows.filter(row => {
      if (search && !stockMatches(row, search)) return false;
      if (state.mode !== 'short' && state.strategy && strategyKey(row, state.mode) !== state.strategy) return false;
      const metrics = row.metrics || {};
      if (state.mode === 'short') {
        if (finite(row.close) ? row.close < state.minPrice : !row.trendPosition || state.minPrice !== 5) return false;
        const turnover = finite(metrics.dollarVolume20) ? metrics.dollarVolume20 : metrics.dollarVolume20Proxy;
        if (finite(turnover) ? turnover < state.minTurnover * 1e6 : state.minTurnover !== 10) return false;
        if (finite(metrics.excess20Percent) ? metrics.excess20Percent < state.minStrength : state.minStrength !== 0) return false;
        return !state.shortStatus || shortStatus(row) === state.shortStatus;
      }
      if (state.mode === 'value') {
        if (state.valuePriceBand && batchPriceBand(row, snapshot) !== state.valuePriceBand) return false;
        if (valueView) {
          if (!(summary?.coverage > 0) || row.stale) return false;
          if (valueView === 'de_rating') return compressionWindows(row, snapshot.asOf).some(window => window.peChangePct <= -summary.threshold);
          const rank = row.sectorValue?.[rankKey(valueView)];
          return rank?.qualifies === true && finite(rank.rank) && finite(rank.sampleCount) && rank.rank >= 1 && rank.rank <= rank.sampleCount;
        }
        if (state.valueStatus === 'candidate') return row.financialPassed === true;
        if (state.valueStatus === 'pending') return row.status === 'pending';
        if (state.valueStatus === 'excluded') return row.status === 'excluded';
        if (state.valueStatus === '') return true;
        if (state.valueStatus === 'relative_discount') return sectorQualified(row);
        if (state.valueStatus === 'trough_value') return sectorQualified(row) && row.sectorValue.opportunity === true;
        if (state.valueStatus === 'low_multiple' && !(row.valuationStatus === 'low_multiple' && row.status === 'candidate' && row.financialPassed === true)) return false;
        if (finite(metrics.normalizedPe) && (metrics.normalizedPe <= 0 || metrics.normalizedPe > state.valuePe)) return false;
        if (finite(metrics.normalizedFcfYield) && metrics.normalizedFcfYield < state.valueFcf) return false;
        if (finite(metrics.netDebtToFcf) && metrics.netDebtToFcf > state.valueDebt) return false;
        return true;
      }
      if (state.dcaStatus && row.status !== state.dcaStatus) return false;
      if (state.dcaStatus !== 'candidate') return true;
      if (row.kind === 'etf') return !finite(metrics.expenseRatio) || metrics.expenseRatio <= state.dcaFee;
      return !finite(metrics.annualProfitYears) || metrics.annualProfitYears >= state.dcaYears;
    });
  }

  function reviewCounts(snapshot, mode) {
    const rows = modeRows(snapshot, mode);
    const candidate = row => mode === 'value' ? row.status === 'candidate' && row.financialPassed === true && row.valuationStatus === 'low_multiple' : row.status === 'candidate';
    return { candidate: rows.filter(candidate).length, pending: rows.filter(row => row.status === 'pending').length, excluded: rows.filter(row => row.status === 'excluded').length, all: rows.length };
  }

  function paginate(rows, pageSize, page) {
    const size = pageSize === 'all' ? Math.max(rows.length, 1) : Number(pageSize);
    const pages = Math.max(1, Math.ceil(rows.length / size));
    const selected = Math.min(Math.max(page, 1), pages);
    return { rows: rows.slice((selected - 1) * size, selected * size), page: selected, pages, total: rows.length };
  }

  function number(value, digits = 2) {
    return finite(value) ? new Intl.NumberFormat('zh-CN', { maximumFractionDigits: digits }).format(value) : '—';
  }

  function percent(value, signed = false) {
    return finite(value) ? (signed && value > 0 ? '+' : '') + number(value) + '%' : '待形成';
  }

  function money(value) {
    if (!finite(value)) return '—';
    if (Math.abs(value) >= 1e9) return number(value / 1e9) + '十亿美元';
    if (Math.abs(value) >= 1e6) return number(value / 1e6) + '百万美元';
    return number(value) + '美元';
  }

  function compactAmount(amount) {
    if (amount >= 1e8) return number(amount / 1e8) + ' 亿';
    if (amount >= 1e4) return number(amount / 1e4) + ' 万';
    return number(amount, 0);
  }

  function time(value) {
    if (!value) return '待核';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date = new Date(value);
    if (!finite(date.getTime())) return '待核';
    return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date) + ' 北京';
  }

  function sourceUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  }

  function chartUrl(value, symbol, window, rule) {
    try {
      const url = new URL(value, 'https://45-77-39-98.sslip.io');
      if (url.origin !== 'https://45-77-39-98.sslip.io' || url.pathname !== '/api/us-selection/chart' || url.searchParams.get('symbol') !== symbol || ![60, 120].includes(window)) return null;
      url.searchParams.set('window', String(window));
      if (rule) url.searchParams.set('rule', rule);
      return url.pathname + url.search;
    } catch { return null; }
  }

  function taskParts(task) {
    if (!task) return [];
    const names = { not_started: '尚未运行', collecting: '采集中', computing: '计算中', ready: '已完成', complete: '已完成', idle: '已有最新批次', waiting_source: '等待来源更新', source_pending: '等待可用来源', source_blocked: '来源已停止', coverage_pending: '行情覆盖不足', source_cooldown: '等待来源限流恢复', error: '本轮失败' };
    const phases = { universe: '读取名册', daily_bars: '日线采集', episodic_pivot: '核对跳空公告', tracking: '后续跟踪', fundamentals: '财报核对', fundamentals_universe: '核对财报名册', fundamentals_complete: '财报核对完成', valuation_history: '核对估值历史', complete: '完成' };
    const progress = (task.phase === 'fundamentals' && task.fundamentalsProgress) || task.progress || task;
    const processed = finite(progress.processed) ? progress.processed : progress.completed;
    const total = finite(progress.total) ? progress.total : finite(progress.expected) ? progress.expected : task.expected;
    const parts = [];
    if (task.status) parts.push('任务 ' + (names[task.status] || task.status));
    if (progress.phase) parts.push('阶段 ' + (phases[progress.phase] || progress.phase));
    if (progress.phase !== 'valuation_history' && finite(processed) && finite(total) && total > 0) parts.push(number(processed, 0) + '/' + number(total, 0));
    if (typeof task.message === 'string' && task.message) parts.push(task.message);
    if (task.error || task.failureReason) parts.push('失败原因 ' + String(task.error || task.failureReason));
    if (task.coverageGate?.passed === false) parts.push('有效日线 ' + task.coverageGate.covered + '/' + task.coverageGate.eligible);
    if (task.sourceCooldown?.retryAt) parts.push('来源冷却至 ' + time(task.sourceCooldown.retryAt));
    const failures = Array.isArray(task.fundamentalsFailures) ? task.fundamentalsFailures : [];
    if (task.fundamentalsStatus === 'partial' || failures.length) parts.push('公开财报部分失败 · ' + failures.length + '项');
    else if (task.fundamentalsStatus === 'unavailable') parts.push('公开财报暂不可用');
    for (const failure of failures.slice(0, 3)) parts.push(typeof failure === 'string' ? failure : [failure.symbol || failure.source, failure.reason || failure.message].filter(Boolean).join('：'));
    if (failures.length > 3) parts.push('其余' + (failures.length - 3) + '项原因见研究控制台');
    return parts;
  }

  function etfLabel(style) {
    if (['dividend', 'dividend_quality'].includes(style)) return '红利风格ETF';
    if (['broad', 'broad_equity'].includes(style)) return '宽基ETF';
    return 'ETF研究';
  }

  function valueLabel(row) {
    if (row.status === 'pending') return '资料待核';
    if (sectorQualified(row)) return row.sectorValue.opportunity ? '低谷中的相对低估' : '相对低估';
    if (row.valuationStatus === 'low_multiple') {
      if (row.status === 'candidate' && row.financialPassed === true) return '低倍数候选';
      return row.status === 'excluded' ? '低倍数 · 财务未通过' : '低倍数 · 财务待核';
    }
    if (row.valuationStatus === 'not_low') return '估值未达低倍数条件';
    if (row.financialPassed === true) return '财务通过 · 估值待核';
    return row.status === 'excluded' ? '条件未通过' : '财报／估值待核';
  }

  function valueGaps(row) {
    const fields = (row.financialEvidence?.missingFields || []).map(field => field.label).filter(Boolean);
    const labels = {
      annual_period_missing: '多年年度口径未对齐', share_class_pending: '多类股票合计估值',
      sector_method_pending: '行业专用估值口径', share_count_pending: '可核验期末股数',
      financial_period_stale: '新鲜财报', price_permission_or_freshness_pending: '可用估值价格',
      price_before_latest_filing: '财报公开后的股价', collection_failed_retained: '本轮来源更新'
    };
    for (const issue of row.reasons || []) {
      if (labels[issue.code]) fields.push(labels[issue.code]);
      if (!row.financialEvidence && issue.code === 'financial_fields_missing') fields.push('同期间财务字段');
    }
    return [...new Set(fields)];
  }

  function sourceTimeLabel(source) {
    return source.sourceTimeKind === 'scheduled_regular_close' || source.id === 'tickflow-free-us-forward-v1' ? '收盘时点' : '源时间';
  }

  function mount(env = globalThis) {
    const doc = env.document, host = doc.getElementById('us-selection');
    if (!host) return null;
    const state = initialState();
    const desktop = env.matchMedia?.('(min-width: 1051px)');
    let lookupTimer, lookupToken = 0;
    const get = id => doc.getElementById(id);
    const node = (tag, text, className) => {
      const element = doc.createElement(tag);
      if (text !== undefined && text !== null) element.textContent = String(text);
      if (className) element.className = className;
      return element;
    };

    function levels(items) {
      const list = node('dl', null, 'us-selection-levels');
      for (const [label, value] of items) {
        const cell = node('div');
        cell.append(node('dt', label), node('dd', value));
        list.append(cell);
      }
      return list;
    }

    function sources(items, metadata = {}) {
      const block = node('div', null, 'us-selection-sources');
      for (const item of items || []) {
        const url = sourceUrl(item.url);
        if (!url) continue;
        const link = node('a', item.name || '原始来源');
        link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        block.append(link);
        if (item.asOf) block.append(node('span', '来源日期 ' + time(item.asOf)));
      }
      if (metadata.sourceTime) block.append(node('span', sourceTimeLabel(metadata) + ' ' + time(metadata.sourceTime)));
      if (metadata.readAt) block.append(node('span', '本站读取 ' + time(metadata.readAt)));
      return block;
    }

    function empty(target, title, message) {
      const block = node('div', null, 'us-selection-empty');
      block.append(node('strong', title), node('span', message));
      target.replaceChildren(block);
    }

    function trendPosition(row) {
      const position = row.trendPosition;
      if (!position?.entry) return null;
      const group = node('div', null, 'us-selection-tracking us-selection-trend-position');
      const fields = [
        ['突破记录 · ' + time(position.entry.date), number(position.entry.price) + ' USD'],
        ['观察交易日', finite(position.heldSessions) ? number(position.heldSessions, 0) + '日' : '待核']
      ];
      if (position.state === 'sold' && position.exit) {
        fields.push(['失效记录 · ' + time(position.exit.date), number(position.exit.price) + ' USD']);
        fields.push(['突破至失效参考变化', percent(position.returnPercent, true)]);
      } else {
        fields.push(['截至本批收盘参考变化', percent(position.returnPercent, true)]);
      }
      group.append(levels(fields));
      if (position.exit?.reason) group.append(node('p', '失效依据 · ' + reasonText(position.exit.reason)));
      if (position.state === 'data_missing') group.append(node('p', '跟踪路径数据不足，等待补齐后核验。'));
      return group;
    }

    function followup(row) {
      const tracking = row.triggerFollowup;
      const pending = !tracking ? '突破后跟踪尚未生成。' : tracking.status === 'not_triggered' ? '等待触发突破观察价。' :
        tracking.status === 'price_missing' ? '触发收盘价记录不足，参考变化待核。' : '';
      const group = node(pending ? 'div' : 'details', null, 'us-selection-tracking');
      if (pending) { group.append(node('p', pending)); return group; }
      const items = [];
      for (const horizon of ['1', '2', '3', '5', '15']) {
        const result = tracking.horizons?.[horizon];
        items.push(['触发后' + horizon + '个交易日', result?.status === 'ready' ? percent(result.returnPercent, true) : result?.status === 'data_missing' ? '数据缺口' : '待形成']);
      }
      const three = tracking.horizons?.['3'];
      items.push(['3日最大不利变动', three?.status === 'ready' ? percent(three.maxAdversePercent, true) : '待形成']);
      items.push(['3日收盘回撤', three?.status === 'ready' ? percent(three.maxCloseDrawdownPercent, true) : '待形成']);
      items.push(['3日成熟样本', three?.status === 'ready' ? '1条' : '0条']);
      group.append(node('summary', '突破后跟踪'), levels(items));
      group.append(node('p', '触发收盘 ' + time(tracking.referenceDate) + ' · 参考价 ' + number(tracking.referenceClose) + ' USD · 确认时间 ' + time(tracking.firstSeenAt) + ' · 以收盘价计算观察变化。'));
      return group;
    }

    function observationReview(row) {
      const tracking = row.followup, details = node('details', null, 'us-selection-inline');
      details.append(node('summary', '首次观察后复盘'));
      const items = [];
      for (const horizon of ['1', '2', '3', '5', '15']) {
        const result = tracking.horizons?.[horizon];
        items.push(['观察后' + horizon + '个交易日', result?.status === 'ready' ? percent(result.returnPercent, true) : result?.status === 'data_missing' ? '数据缺口' : '待形成']);
      }
      details.append(levels(items), node('p', '首次观察日 ' + time(tracking.referenceDate) + ' · 观察收盘 ' + number(tracking.referenceClose) + ' USD'));
      return details;
    }

    function chart(row) {
      const container = node('div');
      const heading = node('div', null, 'us-selection-chart-heading');
      heading.append(node('span', '日K · MA5 / MA20 · 收盘条件观察'));
      const select = node('select'); select.dataset.usChartWindow = row.symbol;
      select.setAttribute('aria-label', row.symbol + '日K显示范围');
      for (const window of [60, 120]) {
        const option = node('option', '近' + window + '个交易日'); option.value = String(window); select.append(option);
      }
      heading.append(select);
      const figure = node('figure', null, 'us-selection-chart');
      let activeImage;
      function draw(window) {
        select.value = String(window);
        const url = chartUrl(row.chartUrl, row.symbol, window, row.chartRule), key = url;
        activeImage = null;
        if (!url || state.chartErrors[key]) {
          renderChartError(figure, url ? '日K暂未读取成功，更新结果后可重新核对。' : '本批日K尚未生成；等待真实日线采集完成。');
          return;
        }
        const image = doc.createElement('img');
        image.src = url; image.alt = (row.name || row.symbol) + '近' + window + '个交易日日K、均线与观察价位';
        image.loading = 'lazy'; image.decoding = 'async'; image.width = 960; image.height = 480;
        image.addEventListener('error', () => {
          state.chartErrors[key] = true;
          if (activeImage === image) renderChartError(figure);
        }, { once: true });
        activeImage = image;
        figure.replaceChildren(image, node('figcaption', 'B 突破记录 · S 失效记录 · X 风险记录。虚线为突破观察价和失效参考位。'));
      }
      draw(state.chartWindows[row.symbol] || 60);
      select.addEventListener('change', () => {
        const window = Number(select.value);
        if (![60, 120].includes(window)) return;
        state.chartWindows[row.symbol] = window;
        draw(window);
      });
      container.append(heading, figure);
      return container;
    }

    function renderChartError(figure, message = '日K暂未读取成功，更新结果后可重新核对。') {
      figure.replaceChildren(node('div', message, 'us-selection-chart-empty'));
    }

    function companyDetails(row) {
      const details = node('details', null, 'us-selection-inline');
      details.append(node('summary', '公司、财报与核验详情'));
      const fundamental = state.snapshot.fundamentals.rows.find(item => item.symbol === row.symbol) || row.financialReview;
      const financial = fundamental || row;
      if (state.mode !== 'short' && row.name) details.append(node('p', row.name));
      if (row.description) details.append(node('p', row.description));
      if (financial.industry) details.append(node('p', '产业：' + financial.industry));
      if (fundamental || state.mode === 'value' || row.kind === 'stock') {
        const m = financial.metrics || {};
        details.append(levels([
          ['营业收入 · TTM', money(m.revenueTtm)], ['净利润 · TTM', money(m.netIncomeTtm)],
          ['自由现金流 · TTM', money(m.fcfTtm)], ['净负债／自由现金流', finite(m.netDebtToFcf) ? number(m.netDebtToFcf) + '倍' : '待核']
        ]));
        details.append(node('p', '财报期／TTM截至 ' + time(financial.asOf) + ' · 财报公开 ' + time(financial.filedAt)));
        details.append(node('p', '连续盈利 ' + (finite(m.annualProfitYears) ? m.annualProfitYears + '年' : '待核') + ' · 连续正自由现金流 ' + (finite(m.annualFcfYears) ? m.annualFcfYears + '年' : '待核')));
        if (state.mode === 'value') {
          if (financial.valuationStatus === 'not_low') details.append(node('p', '估值核验：未达低倍数条件。'));
          if (financial.valuationStatus === 'low_multiple') details.append(node('p', '估值核验：达到低倍数条件；财务与资料完整性另行核验。'));
          details.append(node('p', 'TTM市盈率 ' + (finite(m.pe) ? number(m.pe) + '倍' : '待核') + ' · TTM自由现金流收益率 ' + (finite(m.fcfYield) ? percent(m.fcfYield) : '待核')));
          if (financial.normalization) details.append(node('p', '中周期参考：取TTM与最近3个完整财年中位数中较低的利润、自由现金流计算；不是公允价值或已验证收益预测。'));
        }
      } else details.append(node('p', '本批尚无完整的公司财报记录，未据此认定低估。'));
      const reasons = financial === row ? row.reasons || [] : [...financial.reasons || [], ...row.reasons || []];
      if (state.mode !== 'value' && reasons.length) {
        const list = node('ul');
        for (const reason of new Set(reasons.map(reasonText))) list.append(node('li', reason));
        details.append(list);
      }
      if (row.followup) details.append(observationReview(row));
      details.append(sources(financial.sources, financial));
      return details;
    }

    function resultHeading(row, status, tone) {
      const header = node('header', null, 'us-selection-result-heading');
      const title = node('h3', row.name || row.symbol);
      title.append(node('span', row.symbol, 'us-selection-symbol'));
      const badge = node('span', status, 'us-selection-badge');
      if (tone) badge.dataset.tone = tone;
      header.append(title, badge);
      return header;
    }

    function shortCard(row) {
      const card = node('article', null, 'us-selection-result'); card.dataset.usSymbol = row.symbol;
      const status = shortStatus(row);
      card.append(resultHeading(row, shortStatusLabels[status] + (row.qualified === true ? '' : ' · 未验证'), ['invalidated', 'sold'].includes(status) ? 'negative' : ['overextended', 'data_missing'].includes(status) ? 'warning' : null));
      const reference = shortReference(row);
      card.append(levels([['参考收盘 · USD', number(row.close)], ['突破观察价', number(reference.trigger)], ['失效参考位', number(reference.defense)], ['最高观察价', number(reference.maxEntry)]]));
      const m = row.metrics || {};
      card.append(node('p', (row.label || row.rule || '规则待核') + ' · ' + (row.membership === 'new' ? '新入选' : row.membership === 'continuing' ? '持续观察' : '本批观察') + ' · 20日 ' + percent(m.return20Percent, true) + ' · 相对SPY ' + percent(m.excess20Percent, true) + ' · 量比 ' + number(m.rvol) + '倍', 'us-selection-reasons'));
      for (const hit of row.hits || []) {
        if (!Object.hasOwn(shortResearchRules, hit.rule)) continue;
        const evidence = [shortResearchRules[hit.rule], '突破观察价 ' + number(hit.trigger), '失效参考位 ' + number(hit.invalidation)];
        const momentum = hit.momentum;
        if (finite(momentum?.dayGainPercent)) evidence.push('当日涨幅 ' + percent(momentum.dayGainPercent, true));
        if (finite(momentum?.baseWidthPercent)) evidence.push('前 3 日区间 ' + percent(momentum.baseWidthPercent));
        if (finite(momentum?.volumeRatio)) evidence.push('成交量为前一日 ' + number(momentum.volumeRatio) + ' 倍');
        if (finite(hit.gapPercent)) evidence.push('跳空 ' + percent(hit.gapPercent, true));
        if (finite(hit.relativeVolume)) evidence.push('量比 ' + number(hit.relativeVolume) + '倍');
        card.append(node('p', evidence.join(' · '), 'us-selection-reasons'));
        if (!hit.catalyst) continue;
        const { source, url, acceptedAt, readAt } = hit.catalyst;
        const link = { name: (source || 'SEC EDGAR') + ' 公告 ↗', url };
        const provenance = sources([link], { readAt });
        if (acceptedAt) provenance.append(node('span', 'SEC 接收 ' + time(acceptedAt)));
        card.append(provenance);
      }
      const position = trendPosition(row);
      if (position) card.append(position);
      card.append(chart(row), followup(row), companyDetails(row));
      const date = node('p', '数据日 ' + time(row.asOf || state.snapshot.asOf), 'us-selection-sources');
      card.append(date, sources([], { ...state.snapshot.source, sourceTime: row.sourceTime || state.snapshot.source?.sourceTime, readAt: row.readAt || state.snapshot.source?.fetchedAt }));
      return card;
    }

    function valueCard(row) {
      const m = row.metrics || {};
      const evidence = node('div', null, 'us-value-evidence');
      const value = row.sectorValue;
      const facts = [];
      const priceBand = batchPriceBand(row, state.snapshot);
      if (priceBand) facts.push('收盘股价 · ' + priceBands[priceBand] + ' 美元');
      if (value?.sector) facts.push(sectorName(value.sector) + ' · ' + (sectorLabels[value.sectorState] || '景气待核'));
      if (value?.peerGroup && row.status === 'candidate') {
        const companyCount = value.peerGroup.memberCompanies;
        facts.push('SEC SIC ' + value.peerGroup.code + (finite(companyCount) ? ' · 同码样本 ' + companyCount + ' 家' : '') + ' · ' + number(value.peerCount, 0) + ' 家可比');
      }
      if (finite(value?.peDiscountPct)) facts.push('中周期 PE 折价 ' + percent(value.peDiscountPct) + '（同业中位 ' + number(value.peerMedianPe) + ' 倍）');
      if (finite(value?.fcfMultipleDiscountPct)) facts.push('市值／FCF 折价 ' + percent(value.fcfMultipleDiscountPct) + '（同业中位 ' + number(value.peerMedianPriceToFcf) + ' 倍）');
      if (facts.length) evidence.append(node('p', facts.join(' · '), 'us-sector-note'));
      const gaps = valueGaps(row);
      if (gaps.length) evidence.append(node('p', '待补 ' + gaps.join('、'), 'us-sector-note'));
      const reasons = [...new Set([
        ...(row.reasons || []).filter(reason => !gaps.length || reason.code !== 'financial_fields_missing').map(reasonText),
        ...(value?.reasons || [])
      ])];
      if (reasons.length) evidence.append(node('p', reasons.join('。'), 'us-sector-note'));
      if (row.status === 'candidate' && !sectorQualified(row) && !value?.reasons?.length) evidence.append(node('p', '财务与低倍数门槛已通过，同业折价待核。', 'us-sector-note'));
      const peers = peerReview(row);
      if (!peers && value?.peerSymbols?.length) evidence.append(node('p', '可比样本 ' + value.peerSymbols.join('、'), 'us-sector-note'));
      const card = researchRow(row, '估值研究', valueLabel(row), [
        ['中周期PE', finite(m.normalizedPe) ? number(m.normalizedPe) + '倍' : '待核'],
        ['中周期FCF收益率', finite(m.normalizedFcfYield) ? percent(m.normalizedFcfYield) : '待核'],
        ['净负债／FCF', finite(m.netDebtToFcf) ? number(m.netDebtToFcf) + '倍' : '待核'],
        ['年度营收同比', finite(m.annualRevenueGrowthPct) ? percent(m.annualRevenueGrowthPct, true) : '待核']
      ], evidence);
      if (peers) card.append(peers);
      return card;
    }

    function peerReview(row) {
      const sectors = state.snapshot.fundamentals.sectors, value = row.sectorValue;
      if (!state.snapshot.asOf || row.stale || state.snapshot.fundamentals.scope?.stale || sectors?.asOf !== state.snapshot.asOf || !value?.peerDetails?.length) return null;
      const details = node('details', null, 'us-selection-inline');
      const list = node('ul');
      for (const peer of value.peerDetails) {
        const line = node('li', [
          peer.symbol, '中周期 PE ' + number(peer.pe) + ' 倍', '市值／FCF ' + number(peer.priceToFcf) + ' 倍',
          '财报期 ' + time(peer.financialPeriod), peer.sourceTime ? '披露 ' + time(peer.sourceTime) : ''
        ].filter(Boolean).join(' · '));
        const url = sourceUrl(peer.filingUrl);
        if (url) {
          const link = node('a', ' SEC 财报 ↗');
          link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
          line.append(link);
        }
        list.append(line);
      }
      const coverage = finite(value.peerCount) ? value.peerDetails.length + '／' + value.peerCount : String(value.peerDetails.length);
      details.append(node('summary', '同行对照 · ' + coverage + ' 家'), list);
      return details;
    }

    function valueBoardCard(row, view) {
      const label = valueViews[view], asOf = state.snapshot.asOf;
      const evidence = node('div', null, 'us-value-evidence');
      const industry = row.sectorValue?.sector;
      if (industry) evidence.append(node('p', sectorName(industry) + ' · 行情日 ' + time(asOf), 'us-sector-note'));
      const priceBand = batchPriceBand(row, state.snapshot);
      if (priceBand) evidence.append(node('p', '收盘股价 · ' + priceBands[priceBand] + ' 美元', 'us-sector-note'));
      const asPp = value => finite(value) ? (value > 0 ? '+' : '') + number(value) + ' 个百分点' : '待核';
      let items, details;
      if (view === 'de_rating') {
        const [strongest] = compressionWindows(row, asOf);
        const dates = time(strongest.startDate) + ' 至 ' + time(strongest.endDate);
        items = [
          ['近' + strongest.sessions + '日中周期 PE 变化', percent(strongest.peChangePct, true)],
          ['中周期 PE 对照', number(strongest.startPe) + ' → ' + number(strongest.endPe) + ' 倍'],
          ['不复权股价变化', percent(strongest.priceChangePct, true)],
          ['中周期净利变化', percent(strongest.earningsChangePct, true)]
        ];
        evidence.append(node('p', dates + ' · 按两端当时已公开的财报计算', 'us-sector-note'));
        details = node('details', null, 'us-selection-inline');
        details.append(node('summary', '60／120 交易日估值对照'));
        for (const sessions of [60, 120]) {
          const window = row.valuationHistory.windows?.[sessions];
          if (window?.status === 'ready' && window.endDate === asOf) {
            details.append(node('p', [
              sessions + ' 日 ' + time(window.startDate) + ' 至 ' + time(window.endDate),
              '中周期 PE ' + number(window.startPe) + ' → ' + number(window.endPe) + ' 倍',
              'PE 变化 ' + percent(window.peChangePct, true), '股价 ' + percent(window.priceChangePct, true),
              '中周期净利 ' + percent(window.earningsChangePct, true),
              '财报期 ' + time(window.startReportPeriod) + ' → ' + time(window.endReportPeriod),
              '披露日 ' + time(window.startFilingDate) + ' → ' + time(window.endFilingDate)
            ].join(' · ')));
          } else details.append(node('p', sessions + ' 日资料待核' + (window?.reason ? ' · ' + window.reason : '')));
        }
        const history = state.snapshot.fundamentals.valuationHistory, { quoteReadAt, factsReadAt } = row.valuationHistory;
        const provenance = [history.priceSource, quoteReadAt ? '行情读取 ' + time(quoteReadAt) : '', history.financialSource, factsReadAt ? '财报读取 ' + time(factsReadAt) : ''].filter(Boolean);
        if (provenance.length) details.append(node('p', provenance.join(' · '), 'us-sector-note'));
      } else {
        const rank = row.sectorValue[rankKey(view)];
        const ranking = ['同行样本内排名', '第 ' + number(rank.rank, 0) + '／' + number(rank.sampleCount, 0) + ' 家'];
        items = view === 'industry_leader' ? [
          ranking, ['营业收入 · TTM', money(rank.revenueTtm)], ['自由现金流 · TTM', money(rank.fcfTtm)], ['净利率 · TTM', percent(rank.netMarginPct)]
        ] : [
          ranking, ['近20日相对同行', asPp(rank.industryExcess20Pp)], ['近60日相对同行', asPp(rank.industryExcess60Pp)], ['20日均成交额', (rank.dollarVolumeBasis === 'close_times_provider_volume_proxy' ? '约 ' : '') + money(rank.dollarVolume20)]
        ];
        evidence.append(node('p', view === 'industry_leader'
          ? '同行排名按近12月营收 · 财报期 ' + time(rank.financialPeriod) + ' · 披露 ' + time(rank.sourceTime)
          : '近20／60日相对 SPY ' + asPp(rank.spyExcess20Pp) + '／' + asPp(rank.spyExcess60Pp), 'us-sector-note'));
      }
      const card = researchRow(row, label, label + '观察', items, evidence, false);
      if (details) card.append(details);
      const peers = peerReview(row);
      if (peers) card.append(peers);
      return card;
    }

    function dcaCard(row) {
      const etf = row.kind === 'etf', label = etf ? etfLabel(row.style) : '长期个股研究';
      const m = row.metrics || {};
      return researchRow(row, label, row.status === 'candidate' ? '条件通过' : row.status === 'excluded' ? '条件未通过' : '资料待核', etf ? [
        ['年费率', finite(m.expenseRatio) ? percent(m.expenseRatio) : '待核'], ['持仓数量', finite(m.holdingsCount) ? number(m.holdingsCount, 0) : '待核'],
        ['前十大占比', finite(m.top10Weight) ? percent(m.top10Weight) : '待核'], ['组合市盈率', finite(m.portfolioPe) ? number(m.portfolioPe) + '倍' : '待核']
      ] : [
        ['连续盈利', finite(m.annualProfitYears) ? m.annualProfitYears + '年' : '待核'], ['连续正自由现金流', finite(m.annualFcfYears) ? m.annualFcfYears + '年' : '待核'],
        ['中周期PE', finite(m.normalizedPe) ? number(m.normalizedPe) + '倍' : '待核'], ['中周期FCF收益率', finite(m.normalizedFcfYield) ? percent(m.normalizedFcfYield) : '待核']
      ]);
    }

    function researchRow(row, label, status, items, evidence, warn = row.status !== 'candidate') {
      const card = node('article', null, 'us-research-row'); card.dataset.usSymbol = row.symbol;
      const identity = node('header', null, 'us-research-identity');
      const title = row.nameZh || row.shortName || row.symbol;
      const heading = node('h3', title);
      heading.append(node('small', title === row.symbol ? label : row.symbol));
      const name = node('p', row.name || row.symbol, 'us-research-name'); name.title = row.name || row.symbol;
      identity.append(heading, name);
      const badge = node('span', status, 'us-research-status');
      if (warn) badge.dataset.tone = 'warning';
      const etf = row.kind === 'etf', dates = etf ? '持仓资料 ' + time(row.asOf) + (finite(row.metrics?.portfolioPe) ? ' · 组合PE截至 ' + time(row.metrics.portfolioPeAsOf) : '') : '财报期／TTM截至 ' + time(row.asOf) + ' · 财报公开 ' + time(row.filedAt) + (row.valuationBasis?.priceAsOf ? ' · 估值日期 ' + time(row.valuationBasis.priceAsOf) : '');
      const details = etf ? etfDetails(row) : companyDetails(row);
      card.append(identity, levels(items), badge, node('p', dates, 'us-research-dates'));
      if (evidence?.children.length) card.append(evidence);
      card.append(details);
      return card;
    }

    function etfDetails(row) {
      const details = node('details', null, 'us-selection-inline');
      details.append(node('summary', '策略、风险与来源'), node('p', row.name));
      if (row.benchmark) details.append(node('p', '跟踪指数：' + row.benchmark));
      const list = node('ul');
      for (const reason of row.reasons || []) list.append(node('li', reasonText(reason)));
      details.append(list, sources(row.sources, row));
      return details;
    }

    function reviewStatusBar(mode) {
      const counts = reviewCounts(state.snapshot, mode), bar = node('div', null, 'us-review-statuses');
      bar.setAttribute('aria-label', '本批研究状态');
      const selected = mode === 'value' ? state.valueStatus : state.dcaStatus;
      const candidateCounts = state.snapshot.fundamentals.sectors?.candidateCounts;
      const choices = mode === 'value' && candidateCounts ? [
        ['trough_value', '低谷折价', candidateCounts.troughOpportunities],
        ['relative_discount', '相对低估', candidateCounts.confirmedRelative]
      ] : [];
      if (mode === 'value') {
        for (const [view, label] of Object.entries(valueViews)) choices.push([view, label, valueViewSummary(state.snapshot, view)?.count]);
      }
      choices.push([mode === 'value' ? 'low_multiple' : 'candidate', mode === 'value' ? '低倍数' : '条件通过', counts.candidate], ['pending', '待核', counts.pending], ['excluded', '未通过', counts.excluded], ['', '全部', counts.all]);
      for (const [value, label, count] of choices) {
        const button = node('button', label); button.type = 'button';
        button.dataset.usReviewStatus = value; button.dataset.usReviewMode = mode;
        button.setAttribute('aria-pressed', String(selected === value));
        button.append(node('strong', number(count, 0))); bar.append(button);
      }
      return bar;
    }

    function renderReview(target, page, board, summary, priceBandMissing) {
      const mode = state.mode, status = mode === 'value' ? state.valueStatus : state.dcaStatus;
      target.append(reviewStatusBar(mode));
      if (board) {
        const scope = status === 'de_rating' ? '近 60／120 交易日中周期 PE 压缩至少 ' + number(summary?.threshold ?? 20, 0) + '%'
          : status === 'industry_leader' ? '同业近 12 个月营收居前，且净利、自由现金流为正'
            : '短期领涨，近 20／60 日均跑赢同行样本与 SPY';
        const coverage = summary?.coverage > 0 ? ' · 已比较 ' + number(summary.coverage, 0) + (finite(summary.total) ? '／' + number(summary.total, 0) : '') + ' 家' : '';
        target.append(node('p', scope + coverage + (summary?.reason ? ' · ' + summary.reason : '') + ' · 当前筛选 ' + number(page.total, 0) + ' 家', 'us-review-scope'));
      } else target.append(node('p', status === 'low_multiple' ? '数值条件作用于本批低倍数候选。上方数量为本批总数。' : '上方为本批总数，可按产业或股票搜索。', 'us-review-scope'));
      if (mode === 'value' && status === 'pending') {
        const counts = new Map();
        for (const row of filterRows(state.snapshot, state)) for (const gap of valueGaps(row)) counts.set(gap, (counts.get(gap) || 0) + 1);
        const frequent = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, count]) => label + ' ' + count + ' 只');
        if (frequent.length) target.append(node('p', '主要待补项（可重叠） ' + frequent.join(' · '), 'us-review-scope'));
      }
      if (!page.rows.length) {
        const boardMissing = board && !(summary?.coverage > 0);
        const block = node('div', null, 'us-selection-empty');
        if (boardMissing) block.append(node('strong', valueViews[status] + '资料待核'), node('span', '等待含同日核验资料的新批次。'));
        else if (priceBandMissing) block.append(node('strong', '本批股价区间待核'), node('span', '可选择全部区间，查看本批已核验的记录。'));
        else block.append(node('strong', '当前筛选下没有记录'), node('span', '可调整筛选，或切换上方研究范围查看本批资料。'));
        target.append(block); return;
      }
      if (mode === 'value') { target.append(...page.rows.map(row => board ? valueBoardCard(row, status) : valueCard(row))); return; }
      for (const [kind, title] of [['etf', '基金定投'], ['stock', '个股长期观察']]) {
        const rows = page.rows.filter(row => row.kind === kind);
        if (!rows.length) continue;
        const group = node('section', null, 'us-review-group'), heading = node('header', null, 'us-review-group-heading');
        heading.append(node('h2', title), node('span', '显示' + rows.length + '只'));
        group.append(heading, ...rows.map(dcaCard)); target.append(group);
      }
    }

    function sectorRow(group, benchmark) {
      const card = node('article', null, 'us-research-row');
      const heading = node('h3');
      const open = node('button', sectorName(group.name), 'us-sector-open');
      open.type = 'button'; open.dataset.usSector = group.name;
      open.setAttribute('aria-label', '查看' + sectorName(group.name) + '个股');
      heading.append(open);
      const identity = node('header', null, 'us-research-identity');
      identity.append(heading);
      const label = node('span', sectorLabels[group.state] || '证据不足', 'us-research-status');
      if (group.state === 'pending') label.dataset.tone = 'warning';
      const metric = (value, suffix = '%') => finite(value) ? number(value) + suffix : '待核';
      const period = group.financialPeriodRange;
      const coverage = [
        '日线 ' + group.priceSamples + '/' + group.members + ' 家',
        '同期财报 ' + group.financialSamples + '/' + group.members + ' 家',
        period ? '财报期 ' + (period.first === period.last ? period.last : period.first + ' 至 ' + period.last) : '',
        group.classificationCode ? 'SEC SIC ' + group.classificationCode : group.classification === 'SEC SIC 3674' ? group.classification : '',
        group.state === 'trough' ? '低谷折价 ' + group.candidates + ' 只' : ''
      ].filter(Boolean);
      card.append(identity, levels([
        ['近60交易日等权涨跌', metric(group.return60Pct)],
        ['相对 ' + benchmark, metric(group.excess60Pp, ' 个百分点')],
        ['低于50日均线', metric(group.belowMa50Pct)],
        ['营收／净利同比下降', metric(group.decliningRevenuePct) + ' ／ ' + metric(group.decliningProfitPct)]
      ]), label, node('p', coverage.join(' · '), 'us-sector-note'));
      if (group.reasons?.length) card.append(node('p', group.reasons.join('。'), 'us-sector-note'));
      return card;
    }

    function renderSectors() {
      const sectors = state.snapshot?.fundamentals.sectors;
      const context = get('us-value-sectors-context');
      const leading = get('us-value-sectors-leading');
      const remaining = get('us-value-sectors-remaining');
      const more = get('us-value-sectors-more');
      if (sectors?.status !== 'ready') {
        context.textContent = sectors?.reason || (state.phase === 'loading' ? '正在读取本批产业证据…' : '当前批次没有可用的产业核验证据。');
        leading.replaceChildren(); remaining.replaceChildren(); more.hidden = true;
        return;
      }
      const groups = sectors.groups;
      const benchmark = sectors.benchmark || 'SPY';
      const troughs = groups.filter(group => group.state === 'trough');
      const selected = groups.find(group => group.name === state.strategy);
      const featured = selected ? [selected] : troughs.length ? troughs : groups.filter(group => ['weak_price', 'weak_business'].includes(group.state)).sort((a, b) => (a.excess60Pp ?? 0) - (b.excess60Pp ?? 0)).slice(0, 3);
      const rest = groups.filter(group => !featured.includes(group));
      context.textContent = [
        '行情日 ' + time(sectors.asOf),
        troughs.length ? '低谷 ' + troughs.length + ' / ' + groups.length : '本批暂无行情与财报同时支持的低谷',
        '证据不足 ' + groups.filter(group => group.state === 'pending').length + ' 个产业',
        sectors.unclassifiedCompanyCount ? '未分类 ' + sectors.unclassifiedCompanyCount + ' 家' : ''
      ].filter(Boolean).join(' · ');
      const rule = sectors.thresholds;
      const evidence = node('p', null, 'us-sector-note');
      if (rule) evidence.textContent = '行情与财报各至少 ' + rule.minMembers + ' 家、覆盖 ' + rule.minCoveragePct + '%。低谷要求近60交易日等权涨幅不高于 ' + rule.maxReturn60Pct + '%、相对 ' + benchmark + ' 不高于 ' + rule.maxExcess60Pp + ' 个百分点，低于50日均线的公司至少 ' + rule.minBelowMa50Pct + '%，营收与净利同比下降的公司各至少 ' + rule.minDecliningPct + '%。相对低估要求至少 ' + rule.minPeers + ' 家可比公司，PE 与市值／FCF 各折价至少 ' + rule.minDiscountPct + '%。';
      const price = sectors.source?.price, financial = sectors.source?.financial, universe = sectors.source?.universe;
      const scope = state.snapshot.fundamentals.scope;
      const index = scope?.industrySource ? { name: 'SEC 细分产业索引', url: scope.industrySource, asOf: scope.industryIndexAsOf } : null;
      const provenance = sources([price, financial, universe, index].filter(Boolean), { sourceTime: sectors.sourceTime, readAt: price?.readAt });
      if (scope?.readAt) provenance.append(node('span', '名册读取 ' + time(scope.readAt)));
      if (scope?.industryIndexReadAt) provenance.append(node('span', '产业索引读取 ' + time(scope.industryIndexReadAt)));
      if (financial?.readAt) provenance.append(node('span', '财报核验 ' + time(financial.readAt)));
      leading.replaceChildren(evidence, provenance, ...featured.map(group => sectorRow(group, benchmark)));
      get('us-value-sectors-summary').textContent = '查看其余 ' + rest.length + ' 个产业的依据';
      remaining.replaceChildren(...rest.map(group => sectorRow(group, benchmark)));
      more.hidden = rest.length === 0;
    }

    function renderStrategies() {
      const select = get('us-selection-strategy'), current = state.strategy, choices = new Map();
      for (const row of modeRows(state.snapshot, state.mode)) {
        const key = strategyKey(row, state.mode);
        if (key) choices.set(key, state.mode === 'short' ? row.label || key : state.mode === 'dca' ? key === 'etf' ? 'ETF' : '个股' : sectorName(key));
        if (state.mode === 'short') {
          for (const hit of row.hits || []) if (hit.rule) choices.set(hit.rule, hit.label || hit.rule);
          for (const [rule, view] of Object.entries(row.strategyViews || {})) if (!choices.has(rule)) choices.set(rule, view.label || rule);
        }
      }
      if (state.mode === 'short') {
        const counts = state.snapshot?.short.hitCounts || {};
        for (const [rule, title] of Object.entries(shortResearchRules)) if (finite(counts[rule])) choices.set(rule, title);
      }
      const label = state.mode === 'short' ? '策略' : state.mode === 'value' ? '产业' : '类型';
      get('us-selection-strategy-label').textContent = label;
      select.replaceChildren();
      const all = node('option', '全部' + label); all.value = ''; select.append(all);
      for (const [value, text] of choices) {
        const option = node('option', text); option.value = value; select.append(option);
      }
      state.strategy = choices.has(current) ? current : ''; select.value = state.strategy;
    }

    function renderContext() {
      const snapshot = state.snapshot;
      if (!snapshot) return;
      const scope = snapshot.scope || {}, market = snapshot.market || {};
      const labels = { weak: '市场偏弱', strong: '市场走强', mixed: '市场分化' };
      const coverage = finite(scope.covered) && finite(scope.expected) ? number(scope.covered, 0) + '/' + number(scope.expected, 0) + '只覆盖' : '';
      const breadth = finite(market.breadth?.percent) ? '站上MA20占比 ' + percent(market.breadth.percent) : '';
      const tracking = snapshot.tracking || {};
      const samples = finite(tracking.observations) ? '累计观察' + number(tracking.observations, 0) + '条 · 观察后3日成熟' + number(tracking.matured3 || 0, 0) + '条 · 突破后3日成熟' + (finite(tracking.maturedTriggered3) ? number(tracking.maturedTriggered3, 0) + '条' : '待形成') : '';
      const triggeredReturn = finite(tracking.meanTriggeredReturn3Percent) ? '突破后3日平均 ' + percent(tracking.meanTriggeredReturn3Percent, true) : '';
      get('us-short-context').textContent = [scope.name, coverage, '数据日 ' + time(snapshot.asOf), labels[market.regime], breadth, samples, triggeredReturn].filter(Boolean).join(' · ');
      const participation = market.breadth || {};
      const counts = snapshot.short.hitCounts || {};
      const event = snapshot.short.strategyStatus?.EP;
      const research = [];
      if (finite(participation.advancing) && finite(participation.declining) && finite(participation.unchanged)) {
        research.push('市场广度 涨 ' + number(participation.advancing, 0) + '／跌 ' + number(participation.declining, 0) + '／平 ' + number(participation.unchanged, 0));
      }
      if (finite(participation.aboveMA50) && participation.total > 0) research.push('站上 MA50 ' + number(participation.aboveMA50, 0) + '／' + number(participation.total, 0));
      if (finite(counts.MOMENTUM_BURST)) research.push(shortResearchRules.MOMENTUM_BURST + ' ' + number(counts.MOMENTUM_BURST, 0) + ' 只');
      if (event) {
        const eventCount = event.status !== 'unavailable' && finite(event.hitCount) ? number(event.hitCount, 0) + ' 只' : '待核';
        research.push(shortResearchRules.EP + ' ' + eventCount);
        if (finite(event.checkedCount) && finite(event.eligibleCount) && event.eligibleCount > 0) research.push('公告核验 ' + number(event.checkedCount, 0) + '／' + number(event.eligibleCount, 0) + ' 只');
        if (event.status === 'partial' || event.status === 'unavailable') research.push(event.reason || (event.status === 'partial' ? '公告来源覆盖不全' : '公告来源暂不可用'));
        else if (event.eligibleCount === 0) research.push(event.reason || '本批无符合量价条件的跳空股票');
      }
      get('us-short-research').textContent = research.join(' · ');
      const valueScope = snapshot.fundamentals.scope, coverageCount = valueScope?.coverage;
      get('us-value-context').textContent = [
        valueScope?.name || 'SEC公开财报研究',
        coverageCount ? 'SEC 匹配 ' + number(coverageCount.matched, 0) + ' 只／行情名册 ' + number(valueScope.listingCount, 0) + ' 只' : '',
        coverageCount ? '本批核验 ' + number(coverageCount.companyCount, 0) + ' 家独立公司' : '',
        valueScope?.expansionFailure ? '扩池待更新：' + valueScope.expansionFailure : '',
        '财报期以个股披露为准'
      ].filter(Boolean).join(' · ');
      get('us-dca-context').textContent = '宽基ETF、红利ETF与个股分别评价；费用与持仓按各自官方日期展示。';
    }

    function renderSource() {
      const parts = [], snapshot = state.snapshot;
      if (snapshot) {
        const source = snapshot.source || {};
        if (source.name || source.id) parts.push(source.name || source.id);
        parts.push(sourceTimeLabel(source) + ' ' + time(source.sourceTime));
        parts.push('本站读取 ' + time(source.fetchedAt));
        parts.push('计算／发布 ' + time(snapshot.generatedAt));
        if (source.stale === true || snapshot.status === 'stale') parts.push('保留上次成功批次');
      }
      parts.push(...taskParts(state.progress));
      if (snapshot?.asOf && state.progress?.targetDate > snapshot.asOf) parts.push('当前展示 ' + snapshot.asOf + ' · 等待 ' + state.progress.targetDate + ' 批次');
      if (state.progress?.lastSuccess) parts.push('最近成功 ' + time(state.progress.lastSuccess.asOf) + ' · ' + time(state.progress.lastSuccess.generatedAt));
      if (state.error) parts.push(state.error + (snapshot ? '；保留当前已完成结果' : ''));
      if (state.readAt) parts.push('页面读取 ' + time(state.readAt));
      get('us-selection-source').textContent = parts.join(' · ') || '正在读取已完成批次；本页不会逐股扫描。';
    }

    function resetShortTable() {
      state.detailSymbol = null;
      get('us-short-table').hidden = true;
      get('us-short-rows').replaceChildren();
      get('us-short-layout').dataset.detailOpen = 'false';
      get('us-short-details').hidden = false;
      get('us-short-close-detail').hidden = true;
    }

    function renderShortRows(target, rows, focusSymbol) {
      if (!desktop?.matches) {
        resetShortTable();
        target.replaceChildren(...rows.map(shortCard));
        return;
      }
      const selected = rows.find(row => row.symbol === state.detailSymbol);
      state.detailSymbol = selected?.symbol ?? null;
      get('us-short-table').hidden = false;
      get('us-short-layout').dataset.detailOpen = String(Boolean(selected));
      get('us-short-details').hidden = !selected;
      get('us-short-close-detail').hidden = !selected;
      for (const key of shortSortKeys) {
        const header = get('us-short-th-' + key), active = state.shortSort.key === key;
        if (active) header.setAttribute('aria-sort', state.shortSort.direction);
        else header.removeAttribute('aria-sort');
        get('us-short-arrow-' + key).textContent = active ? (state.shortSort.direction === 'ascending' ? '↑' : '↓') : '↕';
      }
      const focused = focusSymbol || doc.activeElement?.dataset?.usShortSymbol;
      let focusButton;
      const tableRows = rows.map(row => {
        const tr = node('tr'), stock = node('th'), button = node('button');
        const expanded = row.symbol === state.detailSymbol, { distance, amount, approximate, change } = shortTableMetrics(row, state.snapshot.asOf);
        tr.dataset.selected = String(expanded);
        stock.setAttribute('scope', 'row');
        button.type = 'button'; button.dataset.usShortSymbol = row.symbol; button.title = row.name || row.symbol;
        button.setAttribute('aria-expanded', String(expanded)); button.setAttribute('aria-controls', 'us-short-results');
        button.append(node('span', row.name || row.symbol, 'us-short-stock-name'), node('span', row.symbol, 'us-short-symbol'));
        button.addEventListener('click', () => {
          state.detailSymbol = expanded ? null : row.symbol;
          renderResults(row.symbol);
        });
        if (row.symbol === focused) focusButton = button;
        stock.append(button);
        const turnover = node('td', amount === null ? '—' : (approximate ? '约 ' : '') + compactAmount(amount));
        if (amount !== null) turnover.title = number(amount) + ' 美元 · ' + (approximate ? '收盘价乘成交量估算' : '来源成交额');
        const priceChange = node('td', change === null ? '—' : percent(change, true));
        if (change !== null && change !== 0) priceChange.dataset.change = change > 0 ? 'up' : 'down';
        tr.append(stock, node('td', distance === null ? '—' : percent(distance, true)), turnover, priceChange, node('td', shortStatusLabels[shortStatus(row)]));
        return tr;
      });
      get('us-short-rows').replaceChildren(...tableRows);
      if (selected) target.replaceChildren(shortCard(selected));
      else target.replaceChildren();
      focusButton?.focus({ preventScroll: true });
    }

    function renderResults(focusSymbol) {
      const mode = state.mode, target = get('us-' + mode + '-results');
      const board = mode === 'value' && isValueView(state.valueStatus);
      target.className = 'us-selection-results' + (mode === 'short' ? '' : ' us-selection-ledger');
      get('us-value-status').value = state.valueStatus;
      get('us-dca-status').value = state.dcaStatus;
      get('us-short-access').hidden = state.snapshot?.short.requiresAuth !== true;
      if (mode === 'value') {
        for (const id of ['us-value-pe', 'us-value-fcf', 'us-value-debt']) get(id).disabled = state.valueStatus !== 'low_multiple';
        get('us-value-sectors').hidden = board;
        if (!board) renderSectors();
      }
      if (mode !== 'short' && state.snapshot?.short.requiresAuth === true) {
        resetShortTable();
        get('us-short-results').replaceChildren();
      }
      if (!state.snapshot || !state.loadedViews.has(mode)) {
        if (mode === 'short') resetShortTable();
        empty(target, state.phase === 'loading' ? '正在读取已完成结果' : '结果暂未取得', state.error || '页面直接读取服务器批次，不在浏览器逐股扫描。');
        get('us-selection-count').textContent = state.phase === 'loading' ? '读取批次中' : '尚未取得可显示的批次';
        get('us-selection-pages').hidden = true;
        return;
      }
      if (mode === 'short' && state.snapshot.short.requiresAuth === true) {
        resetShortTable();
        empty(target, '短线数据限定本人研究', '登录后可查看当前候选与日K；公开财报和长期ETF研究可直接切换查看。');
        get('us-selection-count').textContent = '本人研究需要登录';
        get('us-selection-pages').hidden = true;
        return;
      }
      const rows = filterRows(state.snapshot, state);
      const summary = board ? valueViewSummary(state.snapshot, state.valueStatus) : null;
      const priceBandMissing = mode === 'value' && state.valuePriceBand && !state.snapshot.fundamentals.rows.some(row => batchPriceBand(row, state.snapshot));
      const ordered = mode === 'short' && desktop?.matches ? sortShortRows(rows, state.shortSort, state.snapshot.asOf)
        : board ? sortValueView(rows, state.valueStatus, state.snapshot.asOf) : rows;
      const page = paginate(ordered, state.pageSize, state.page);
      state.page = page.page;
      const group = mode === 'short' ? state.snapshot.short : mode === 'value' ? state.snapshot.fundamentals : state.snapshot.dca;
      if (mode !== 'short') {
        target.replaceChildren(); renderReview(target, page, board, summary, priceBandMissing);
      } else if (!rows.length) {
        resetShortTable();
        const strategy = group.strategyStatus?.[state.strategy];
        const unavailable = group.status === 'source_pending' || group.status === 'unavailable' || strategy?.status === 'unavailable';
        const noHits = finite(group.hitCounts?.[state.strategy]) && group.hitCounts[state.strategy] === 0;
        let title = '当前条件下没有结果';
        if (unavailable) title = '等待可用数据批次';
        else if (noHits) title = strategy?.status === 'partial' ? '已核验部分没有命中' : '本批没有命中';
        const message = group.reason || group.message || ((unavailable || noHits) && strategy?.reason) || (noHits ? '选择其他策略可查看本批候选。' : '可调整条件查看本批其他记录。');
        empty(target, title, message);
      } else renderShortRows(target, page.rows, focusSymbol);
      get('us-selection-count').textContent = board && !(summary?.coverage > 0) ? '该项资料待核'
        : priceBandMissing ? '股价区间待核'
          : number(rows.length, 0) + '只符合本页条件 · 本批' + number(modeRows(state.snapshot, mode).length, 0) + '条记录';
      get('us-selection-pages').hidden = state.pageSize === 'all' || page.pages <= 1;
      get('us-selection-page').textContent = page.page + ' / ' + page.pages;
      get('us-selection-prev').disabled = page.page <= 1;
      get('us-selection-next').disabled = page.page >= page.pages;
      refreshSearch(rows.length);
    }

    function render() {
      for (const mode of MODES) {
        const tab = get('us-tab-' + mode), selected = state.mode === mode;
        tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1;
        get('us-panel-' + mode).hidden = !selected;
      }
      get('us-selection-refresh').disabled = state.phase === 'loading';
      get('us-selection-refresh').textContent = state.phase === 'loading' ? '读取中…' : '更新结果';
      get('us-selection-search').value = state.search;
      renderStrategies(); renderContext(); renderResults(); renderSource();
    }

    function refreshSearch(count) {
      const target = get('us-selection-lookup');
      if (!target) return;
      const query = state.search.trim(), mode = state.mode, token = ++lookupToken;
      env.clearTimeout(lookupTimer);
      target.hidden = true; target.replaceChildren();
      if (count || !query || query.length > 80 || state.snapshot?.short.requiresAuth && mode === 'short') return;
      lookupTimer = env.setTimeout(async () => {
        try {
          const response = await env.fetch('/api/us-selection/symbol-search?' + new URLSearchParams({ q: query }), { credentials: 'same-origin', signal: AbortSignal.timeout(8000) });
          if (!response.ok) throw Error('查询暂不可用');
          const data = await response.json();
          if (data.schema !== 'books.us.selection.symbol-search.v1' || !Array.isArray(data.rows)) throw Error('查询暂不可用');
          if (token !== lookupToken) return;
          target.hidden = false;
          if (!data.rows.length) {
            target.textContent = data.readAt ? '名册未找到匹配证券' : '名册暂未核验';
            return;
          }
          const list = node('ul');
          for (const row of data.rows) {
            const item = node('li', [row.symbol, row.name, row[mode]].filter(Boolean).join(' · '));
            const exchange = String(row.exchange || '').trim().toUpperCase();
            const venue = ['NYSE AMERICAN', 'NYSE ARCA'].includes(exchange) ? 'AMEX' : exchange;
            const symbol = String(row.symbol || '').trim().toUpperCase();
            if (row.source === 'SEC' && /^(NASDAQ|NYSE|AMEX)$/.test(venue) &&
                symbol.length <= 20 && /^[A-Z][A-Z0-9]*(?:[.-][A-Z0-9]+)?$/.test(symbol)) {
              const link = node('a', '查看 K 线');
              link.href = 'chart.html?' + new URLSearchParams({ tvwidgetsymbol: venue + ':' + symbol });
              link.setAttribute('aria-label', '查看 ' + symbol + ' K 线');
              item.append(node('span', ' · '), link);
            }
            list.append(item);
          }
          target.append(node('strong', '证券查询 · 批次 ' + time(data.asOf)), list);
          if (data.readAt) target.append(node('span', 'SEC 名册读取 ' + time(data.readAt)));
        } catch {
          if (token === lookupToken) { target.hidden = false; target.textContent = '证券查询暂不可用'; }
        }
      }, 300);
    }

    async function load(view = state.mode) {
      const requestId = ++state.requestId;
      state.phase = 'loading'; state.error = ''; render();
      const controller = new AbortController(), deadline = env.setTimeout(() => controller.abort(), 15000);
      try {
        const response = await env.fetch('/api/us-selection/snapshot?view=' + view, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal });
        if (requestId !== state.requestId) return;
        if (response.status === 401) {
          state.snapshot = { schema: SCHEMA, short: { requiresAuth: true, rows: [] }, fundamentals: { rows: [] }, dca: { rows: [] } };
          state.loadedViews = new Set(MODES);
        } else {
          if (!response.ok) throw Error('选股结果读取失败（HTTP ' + response.status + '）');
          const snapshot = validateSnapshot(await response.json());
          if (requestId !== state.requestId) return;
          if (snapshot.view && snapshot.view !== view) throw Error('选股视图与请求不一致');
          if ((view === 'value' || !snapshot.view) && !state.loadedViews.has('value') && snapshot.fundamentals.sectors?.candidateCounts?.confirmedRelative > 0) state.valueStatus = 'relative_discount';
          if (!snapshot.view) {
            state.snapshot = snapshot; state.loadedViews = new Set(MODES);
          } else {
            const sameBatch = state.snapshot?.generatedAt === snapshot.generatedAt && state.snapshot?.asOf === snapshot.asOf;
            if (sameBatch) {
              for (const [mode, key] of [['short', 'short'], ['value', 'fundamentals'], ['dca', 'dca']]) {
                if (mode !== view && state.loadedViews.has(mode)) snapshot[key] = state.snapshot[key];
              }
            } else state.loadedViews.clear();
            state.loadedViews.add(view); state.snapshot = snapshot;
          }
          if (snapshot.task) state.progress = snapshot.task;
        }
        state.chartErrors = {}; state.phase = 'ready'; state.readAt = new Date().toISOString();
      } catch (error) {
        if (requestId !== state.requestId) return;
        state.error = error.name === 'AbortError' ? '选股结果读取超时，请更新结果重试' : error.message;
        state.phase = 'error';
      } finally {
        env.clearTimeout(deadline);
        if (requestId === state.requestId) render();
      }
      await loadProgress(requestId);
    }

    async function loadProgress(requestId = state.requestId, follow = false) {
      if (follow && (doc.hidden || state.phase === 'loading')) return;
      try {
        const response = await env.fetch('/api/us-selection/state', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
        if (!response.ok || requestId !== state.requestId) return;
        const progress = await response.json();
        if (requestId !== state.requestId) return;
        state.progress = progress;
        renderSource();
        if (follow && progress.lastSuccess?.generatedAt && progress.lastSuccess.generatedAt !== state.snapshot?.generatedAt) await load();
      } catch { /* The completed snapshot stays usable when the progress endpoint is unavailable. */ }
    }

    function selectMode(mode) {
      state.mode = mode; state.search = ''; state.strategy = ''; state.page = 1;
      refreshSearch(0);
      if (state.loadedViews.has(mode)) render();
      else void load(mode);
    }

    host.addEventListener('click', event => {
      const status = event.target.closest('[data-us-review-status]');
      if (status && Object.hasOwn(status.dataset, 'usReviewStatus')) {
        if (status.dataset.usReviewMode === 'value') state.valueStatus = status.dataset.usReviewStatus;
        else state.dcaStatus = status.dataset.usReviewStatus;
        const focused = doc.activeElement === status;
        state.page = 1; renderResults();
        if (focused) {
          const bar = get('us-' + state.mode + '-results').children[0];
          Array.from(bar?.children || []).find(button => button.dataset.usReviewStatus === status.dataset.usReviewStatus)?.focus({ preventScroll: true });
        }
        return;
      }
      const sector = event.target.closest('[data-us-sector]');
      if (state.mode === 'value' && sector?.dataset.usSector) {
        state.strategy = sector.dataset.usSector; state.valueStatus = ''; state.search = ''; state.page = 1;
        render(); get('us-selection-strategy').focus(); return;
      }
      const tab = event.target.closest('[data-us-tab]');
      if (!tab) return;
      selectMode(tab.dataset.usTab);
    });
    host.addEventListener('keydown', event => {
      const tab = event.target.closest('[data-us-tab]');
      if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const index = MODES.indexOf(state.mode);
      const mode = event.key === 'Home' ? MODES[0] : event.key === 'End' ? MODES.at(-1) : MODES[(index + (event.key === 'ArrowRight' ? 1 : 2)) % MODES.length];
      selectMode(mode); get('us-tab-' + mode).focus();
    });
    get('us-selection-search').addEventListener('input', event => { state.search = event.target.value; state.page = 1; renderResults(); });
    get('us-selection-strategy').addEventListener('change', event => { state.strategy = event.target.value; state.page = 1; renderResults(); });
    get('us-selection-page-size').addEventListener('change', event => { state.pageSize = event.target.value; state.page = 1; renderResults(); });
    const filters = {
      'us-min-price': 'minPrice', 'us-min-turnover': 'minTurnover', 'us-min-strength': 'minStrength', 'us-short-status': 'shortStatus',
      'us-value-pe': 'valuePe', 'us-value-fcf': 'valueFcf', 'us-value-debt': 'valueDebt', 'us-value-status': 'valueStatus', 'us-value-price-band': 'valuePriceBand',
      'us-dca-fee': 'dcaFee', 'us-dca-years': 'dcaYears', 'us-dca-status': 'dcaStatus'
    };
    for (const [id, property] of Object.entries(filters)) {
      const update = event => {
        const input = event.target;
        if (input.type === 'number' && (!input.validity.valid || input.value === '')) return;
        const value = input.type === 'number' ? Number(input.value) : input.value;
        if (state[property] === value) return;
        state[property] = value;
        state.page = 1; renderResults();
      };
      get(id).addEventListener('input', update);
      get(id).addEventListener('change', update);
    }
    for (const id of ['us-value-status', 'us-dca-status']) {
      const option = node('option', '未通过记录'); option.value = 'excluded'; get(id).append(option);
    }
    for (const key of shortSortKeys) get('us-short-sort-' + key).addEventListener('click', () => {
      const direction = state.shortSort.key === key ? (state.shortSort.direction === 'ascending' ? 'descending' : 'ascending') : (key === 'distance' ? 'ascending' : 'descending');
      state.shortSort = { key, direction }; state.page = 1; renderResults();
    });
    function closeShortDetail() {
      const focusSymbol = state.detailSymbol;
      state.detailSymbol = null; renderResults(focusSymbol);
    }
    get('us-short-close-detail').addEventListener('click', closeShortDetail);
    get('us-short-layout').addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !state.detailSymbol) return;
      event.preventDefault(); closeShortDetail();
    });
    desktop?.addEventListener?.('change', () => { if (state.mode === 'short') renderResults(); });
    get('us-selection-prev').addEventListener('click', () => { state.page--; renderResults(); });
    get('us-selection-next').addEventListener('click', () => { state.page++; renderResults(); });
    get('us-selection-refresh').addEventListener('click', () => load());
    env.setInterval?.(() => { void loadProgress(state.requestId, true); }, 45000);
    doc.addEventListener?.('visibilitychange', () => { void loadProgress(state.requestId, true); });
    const ready = load();
    return { state, ready, refresh: () => load() };
  }

  return { initialState, validateSnapshot, filterRows, reviewCounts, paginate, shortStatus, chartUrl, sourceUrl, taskParts, etfLabel, valueLabel, sourceTimeLabel, number, percent, money, time, mount };
});
