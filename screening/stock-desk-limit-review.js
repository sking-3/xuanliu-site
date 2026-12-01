(() => {
  const panel = document.getElementById('stock-desk-limit-review');
  if (!panel) return;

  const field = name => document.getElementById('stock-desk-limit-' + name);
  const day = field('day');
  const group = field('group');
  const filters = field('filters');
  const search = field('search');
  const sort = field('sort');
  const overview = field('overview');
  const recent = field('recent');
  const industries = field('industries');
  const observations = field('observations');
  const eventNotes = {seal:field('seal-source'),auction:field('auction-source')};
  const eventSources = {
    'eastmoney-public-limit-pools-v1':'东方财富涨停股池',
    'eastmoney-public-limit-pool-snapshot-v1':'东方财富涨停股池（公开复盘快照转引）',
    'tencent-public-opening-auction-trades-v1':'腾讯财经成交明细'
  };
  const eventHeadings = {seal:'首封与回封',auction:'09:25 集合竞价'};
  const status = field('status');
  const source = field('source');
  const stocks = field('stocks');
  const table = stocks.closest('table');
  const pages = field('prev').parentElement;
  const ladder = field('ladder');
  const progression = field('progression');
  const progressionTable = field('progression-table');
  const outcomeLabels = {advanced: '晋级', touched_unsealed: '触板未封', not_touched: '未触板', unavailable: '无可比报价'};
  const dateLabels = {ready:'已归档', partial:'已归档 · 覆盖不全', candidate:'日线估算待核', estimate:'仅估算', waiting:'待更新', unavailable:'归档不可用'};
  const number = new Intl.NumberFormat('zh-CN');
  const amount = new Intl.NumberFormat('zh-CN', {maximumFractionDigits:2});
  const dateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const timestamp = value => Number.isFinite(Date.parse(value)) ? dateTime.format(new Date(value)) : '';
  const pageSize = 24;
  const quickFilters = new Map();
  const dateStates = new Map();
  let rows = [];
  let page = 0;
  let wantedDay = '';
  let currentExact = null;
  let industryDay = null;
  let industryRequest = null;
  let request = null;
  let loaded = false;

  function ladderLabel(boards, observed) {
    if (boards === 1) return '首板';
    if (boards > 1) return `${boards} 连板`;
    return observed > 1 ? `至少 ${observed} 连板` : '板数待确认';
  }

  function stockLink(stock) {
    const link = document.createElement('a');
    link.href = '../company-dossier.html?symbol=' + encodeURIComponent(stock.code);
    link.textContent = stock.name;
    link.dataset.limitCard = '';
    const recapDay = wantedDay;
    const capturedAt = currentExact?.capturedAt;
    const {seal, auction} = currentExact?.events || {};
    const eventDetails = {seal:eventDetailsFor(seal, stock.code),auction:eventDetailsFor(auction, stock.code)};
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (window.BooksLimitCard?.open({...stock, recapDay, capturedAt, eventDetails}, link)) event.preventDefault();
    });
    return link;
  }

  function boardGroup(boards) {
    return Number.isSafeInteger(boards) && boards > 0 ? 'board-' + boards : 'unknown-board';
  }

  function showLadder(data, estimate) {
    field('ladder-title').textContent = estimate ? '收盘近涨停梯队（估算）' : '收盘梯队';
    const counts = new Map();
    for (const stock of data) {
      if (stock.boardGroup) counts.set(stock.boardGroup, (counts.get(stock.boardGroup) || 0) + 1);
    }
    const groups = [...counts].sort(([a],[b]) =>
      (Number(a.slice(6)) || Infinity) - (Number(b.slice(6)) || Infinity)).map(([key,count]) => [
      key, key === 'unknown-board' ? '板数待确认' : ladderLabel(Number(key.slice(6))), count
    ]);
    const cells = groups.map(([key, label, count]) => {
      const cell = document.createElement('div');
      const term = document.createElement('dt');
      const value = document.createElement('dd');
      term.textContent = label;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${number.format(count)} 只`;
      button.setAttribute('aria-label', `${label}，${number.format(count)} 只`);
      button.addEventListener('click', () => chooseGroup(key));
      quickFilters.set(button, key);
      value.append(button);
      cell.append(term, value);
      return cell;
    });
    field('ladder-counts').replaceChildren(...cells);
    ladder.hidden = false;
    return groups;
  }

  function chooseGroup(value) {
    group.value = group.value === value ? '' : value;
    page = 0;
    renderRows();
  }

  function setSummary(name, label, value, filter) {
    const button = field(name);
    button.querySelector('span').textContent = label;
    button.querySelector('strong').textContent = value;
    button.disabled = !filter;
    if (filter) quickFilters.set(button, filter);
  }

  function highestLabel(known, observed, incomplete) {
    const boards = Math.max(known || 0, observed || 0);
    if (!boards) return '—';
    return incomplete ? `至少 ${boards} 板` : `${boards} 板`;
  }

  function showRecent(days) {
    recent.hidden = days.length < 2;
    field('recent-days').replaceChildren(...days.map(item => {
      const row = document.createElement('li');
      const touched = item.sealed + item.touchedUnsealed;
      const rate = touched ? ` · 封板率 ${(item.sealed / touched * 100).toFixed(1)}%` : '';
      row.textContent = `${item.day} · 封板 ${item.sealed} · 触板未封 ${item.touchedUnsealed}${rate} · ${highestLabel(item.highestKnownBoards, item.highestObservedBoards, item.boardCountIncomplete)}${item.status === 'partial' ? ' · 覆盖不全' : ''}`;
      return row;
    }));
  }

  function showProgression(report, previousDay, stocksByCode) {
    progression.hidden = false;
    progressionTable.hidden = true;
    const status = field('progression-status');
    if (report?.status !== 'ready') {
      status.textContent = `${previousDay ? previousDay + ' ' : ''}缺少可用于对照的同口径收盘归档，晋级和掉队待核。`;
      return;
    }
    if (report.groups.length === 0) {
      status.textContent = `${report.previousDay} 的可比样本中没有收盘封板股票。`;
      return;
    }
    const partial = report.previousStatus === 'partial' ? '前日归档覆盖不完整。' : '';
    status.textContent = `对照 ${report.previousDay} 收盘。${partial}晋级率按今日有可比报价的前日封板股计算。展开梯队可查看个股。`;
    const resultRows = report.groups.map(cohort => {
      const row = document.createElement('tr');
      const cell = row.insertCell();
      const details = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = cohort.boards === null ? '板数待确认' : `${ladderLabel(cohort.boards)} → ${cohort.boards + 1} 板`;
      const stocks = document.createElement('ul');
      for (const stock of cohort.stocks) {
        const item = document.createElement('li');
        item.append(stockLink({...stocksByCode.get(stock.code), ...stock, label: outcomeLabels[stock.result], ladder: '前日封板对照'}), ` · ${outcomeLabels[stock.result]}`);
        stocks.append(item);
      }
      details.append(title, stocks);
      cell.append(details);
      const cells = [
        ['前日封板', number.format(cohort.total)], ['今日可比', number.format(cohort.comparable)],
        ['晋级', number.format(cohort.advanced)], ['触板未封', number.format(cohort.touchedUnsealed)],
        ['未触板', number.format(cohort.notTouched)], ['无可比报价', number.format(cohort.unavailable)],
        ['晋级率', cohort.comparable ? `${(cohort.advanced / cohort.comparable * 100).toFixed(1)}%` : '—']
      ];
      for (const [label, value] of cells) {
        const cell = row.insertCell();
        cell.dataset.label = label;
        cell.textContent = value;
      }
      return row;
    });
    field('progression-groups').replaceChildren(...resultRows);
    progressionTable.hidden = false;
  }

  function stockRow(stock) {
    const row = document.createElement('tr');
    const name = row.insertCell();
    const code = document.createElement('small');
    code.textContent = stock.code;
    name.append(stockLink(stock), ' ', code);
    const result = row.insertCell();
    result.textContent = stock.label;
    const seal = eventDetailsFor(currentExact?.events?.seal, stock.code)?.row;
    if (seal?.firstClock) {
      const line = document.createElement('div');
      const times = document.createElement('small');
      const last = seal.openCount > 0 && seal.lastClock > seal.firstClock ? ` · 回封 ${seal.lastClock}` : '';
      times.textContent = `首封 ${seal.firstClock}${last}`;
      line.append(times);
      result.append(line);
    }
    row.insertCell().textContent = stock.ladder;
    row.insertCell().textContent = !Number.isFinite(stock.amountWan) ? '—' :
      stock.amountWan >= 10000 ? `${amount.format(stock.amountWan / 10000)} 亿` : `${amount.format(stock.amountWan)} 万`;
    return row;
  }

  function renderRows() {
    const match = window.BooksStockDesk.stockMatcher(search.value);
    const active = group.value;
    const list = rows.filter(stock => match(stock) && (!active || stock.filters.includes(active)));
    if (sort.value === 'amount') list.sort((a, b) => (b.amountWan ?? -1) - (a.amountWan ?? -1));
    for (const [button, value] of quickFilters) button.setAttribute('aria-pressed', String(active === value));
    const empty = field('empty');
    empty.hidden = list.length > 0;
    empty.textContent = search.value.trim() ? '这一日期和分组没有匹配的股票，可修改搜索或切回全部。' : '所选交易日没有符合此分组的记录。';
    const pageCount = Math.ceil(list.length / pageSize);
    const start = page * pageSize;
    stocks.replaceChildren(...list.slice(start, start + pageSize).map(stockRow));
    table.hidden = list.length === 0;
    pages.hidden = pageCount < 2;
    field('prev').disabled = page === 0;
    field('next').disabled = page + 1 >= pageCount;
    field('page').textContent = `${start + 1}–${Math.min(start + pageSize, list.length)} / ${list.length} 只`;
  }

  function showExact(exact) {
    const {coverage} = exact;
    const sealed = exact.stocks.filter(stock => stock.result === 'sealed').length;
    const opened = exact.stocks.length - sealed;
    const rate = sealed + opened ? ` · 样本封板率 ${(sealed / (sealed + opened) * 100).toFixed(1)}%` : '';
    status.textContent = `${wantedDay} · ${dateLabels[exact.status]}${rate}`;
    source.textContent = `腾讯行情 · 沪深主板 · 收盘 ${timestamp(exact.asOf)} · 采集 ${timestamp(exact.capturedAt)} · 页面读取 ${timestamp(new Date().toISOString())}（北京） · 可比 ${number.format(coverage.comparable)}/${number.format(coverage.total)} 只`;
    const report = exact.progression;
    const advanced = report?.status === 'ready'
      ? new Set(report.groups.flatMap(item => item.stocks.filter(stock => stock.result === 'advanced').map(stock => stock.code))) : null;
    const seal = exact.events?.seal;
    let sourceMatched = 0;
    const data = exact.stocks.map(stock => {
      const isSealed = stock.result === 'sealed';
      const sourceBoards = isSealed ? eventDetailsFor(seal, stock.code)?.row?.sourceBoards : null;
      const sourceKnown = stock.boards === null && Number.isSafeInteger(sourceBoards) && sourceBoards >= stock.observedBoards;
      const displayBoards = isSealed ? stock.boards ?? (sourceKnown ? sourceBoards : null) : null;
      if (sourceKnown) sourceMatched++;
      const board = isSealed ? boardGroup(displayBoards) : null;
      const filters = [stock.result, board];
      if (advanced?.has(stock.code)) filters.push('advanced');
      return {...stock, displayBoards, boardGroup:board, filters, observedTouch:exact.observations?.byCode?.[stock.code],
        label:isSealed ? stock.onePrice ? '收盘封板 · 一字' : '收盘封板' : '触板未封',
        ladder:isSealed ? ladderLabel(displayBoards, stock.observedBoards) : '—'};
    });
    const known = data.filter(stock => stock.displayBoards > 0);
    const highest = known.reduce((max, stock) => Math.max(max, stock.displayBoards), 0);
    for (const stock of known) if (stock.displayBoards === highest) stock.filters.push('highest');
    const ladderSource = field('ladder-source');
    ladderSource.hidden = false;
    const sealSource = sourceMatched ? eventDetailsFor(seal)?.source : null;
    ladderSource.textContent = `已核连板 ${number.format(known.length)}/${number.format(sealed)} 只封板股${sourceMatched ? ' · ' + number.format(sourceMatched) + ' 只由同日涨停池补足 · ' + sealSource : ''}`;
    data.sort((a, b) => Number(b.result === 'sealed') - Number(a.result === 'sealed') ||
      (b.displayBoards || b.observedBoards || 0) - (a.displayBoards || a.observedBoards || 0) || a.code.localeCompare(b.code));
    const groups = showLadder(data, false);
    showProgression(report, exact.previousDay, new Map(data.map(stock => [stock.code, stock])));
    setSummary('sealed', '收盘封板', `${number.format(sealed)} 只`, sealed && 'sealed');
    setSummary('opened', '触板未封', `${number.format(opened)} 只`, opened && 'touched_unsealed');
    setSummary('highest', '最高已核连板', highestLabel(highest, highest, false), highest && 'highest');
    setSummary('advanced', '前日封板后晋级', advanced ? `${number.format(advanced.size)} 只` : '—', advanced?.size && 'advanced');
    overview.hidden = false;
    return {rows: data, groups: [['sealed', '收盘封板', sealed], ['touched_unsealed', '触板未封', opened],
      ['highest', '最高连板样本', data.filter(stock => stock.filters.includes('highest')).length],
      ['advanced', '前日封板后晋级', advanced?.size || 0], ...groups]};
  }

  function showProxy(proxy) {
    field('ladder-source').hidden = true;
    const coverage = proxy.coverage;
    status.textContent = `${wantedDay} · 仅估算 · 收盘近涨停 ${number.format(proxy.proxyCount)} 只`;
    source.textContent = `TickFlow 前复权日线 · 沪深主板 · 收盘 ${timestamp(proxy.asOf)} · 计算 ${timestamp(proxy.computedAt)} · 页面读取 ${timestamp(new Date().toISOString())}（北京） · 可比 ${number.format(coverage.currentComparable)}/${number.format(coverage.total)} 只 · 当日缺少涨停价和触板记录`;
    const sections = proxy.sections.filter(section => section.count > 0)
      .sort((a, b) => (b.boards || 0) - (a.boards || 0));
    const data = sections.flatMap(section => section.stocks.map(stock => ({
      ...stock,
      filters: [boardGroup(section.boards)],
      boardGroup: boardGroup(section.boards),
      label: '收盘近涨停',
      ladder: ladderLabel(section.boards, stock.observedConsecutiveCount)
    })));
    return {rows:data, groups:showLadder(data, true)};
  }

  function showObservationCoverage(report) {
    observations.hidden = !report;
    if (!report) return;
    const coverage = report.coverage;
    observations.textContent = coverage.snapshots
      ? `候选盘中快照 · ${coverage.snapshots} 份 · ${coverage.observed}/${coverage.eligible} 只有可比报价${coverage.from ? ` · 报价 ${timestamp(coverage.from)} 至 ${timestamp(coverage.to)}（北京）` : ''} · 只记录实际观测到的涨停价`
      : report.status === 'missing_limits' ? '该归档缺少同日涨停价，无法与盘中快照核对。'
      : report.status === 'unavailable' ? '该日期盘中快照暂时无法读取。' : '该日期没有可用于核对触板的盘中快照。';
  }

  function eventDetailsFor(report, code) {
    const capturedAt = Date.parse(report?.capturedAt);
    const label = eventSources[report?.sourceId];
    if (!label || !(capturedAt >= Date.parse(wantedDay + 'T15:00:00+08:00') && capturedAt <= Date.now())) return null;
    const published = timestamp(report.sourceAt);
    const source = `${label}${published ? ' · 快照发布 ' + published : ''} · 本站采集 ${timestamp(report.capturedAt)}（北京）`;
    return {source,row:report.byCode?.[code],status:report.status};
  }

  function showEventCoverage(exact) {
    for (const [kind, node] of Object.entries(eventNotes)) {
      if (!node) continue;
      node.hidden = !exact;
      if (!exact) continue;
      const report = exact.events?.[kind];
      const details = eventDetailsFor(report);
      const state = !details ? '所选交易日暂无归档'
        : report.status === 'restricted' ? `来源访问受限 · 保留 ${number.format(report.matched)} 只已核验记录`
        : !['ready','partial'].includes(report.status) ? '来源暂不可用'
        : `已匹配 ${number.format(report.matched)}/${number.format(report.requested)} 只${report.status === 'partial' ? ' · 覆盖不全' : ''}`;
      const scope = report?.sourceId === 'eastmoney-public-limit-pool-snapshot-v1' ? '快照仅收录收盘封板股' : null;
      node.textContent = [eventHeadings[kind], state, scope, details?.source].filter(Boolean).join(' · ');
    }
  }

  async function loadIndustries() {
    const exact = currentExact;
    if (!industries.open || !exact || industryRequest || industryDay === exact.day) return;
    const controller = new AbortController();
    industryRequest = controller;
    const message = field('industry-source');
    const list = field('industry-rows');
    message.textContent = '正在读取行业分类…';
    try {
      const response = await fetch('/api/a-share-daily/filter-evidence', {signal:controller.signal});
      if (!response.ok) throw Error('行业来源不可用');
      const payload = await response.json();
      if (controller.signal.aborted || currentExact !== exact) return;
      const evidence = window.BooksStockDeskFilters.readEvidence(payload, exact, Date.now())?.snapshot;
      if (!evidence?.sectorAt || Date.parse(evidence.sectorAt) > Date.parse(exact.asOf)) {
        message.textContent = '该日期没有与复盘批次对应的行业分类。';
        industryDay = exact.day;
        return;
      }
      const grouped = new Map();
      let sealed = 0, classified = 0;
      for (const stock of exact.stocks) {
        if (stock.result !== 'sealed') continue;
        sealed++;
        const sector = evidence.byCode[stock.code]?.sector;
        if (!sector) continue;
        classified++;
        grouped.set(sector, (grouped.get(sector) || 0) + 1);
      }
      const items = [...grouped].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'));
      list.replaceChildren(...items.map(([name, count]) => {
        const item = document.createElement('li');
        item.textContent = `${name} · ${number.format(count)} 只`;
        return item;
      }));
      message.textContent = `候选样本行业分类 · 已匹配 ${classified}/${sealed} 只封板股 · 来源快照 ${timestamp(evidence.sectorAt)} · 本站采集 ${timestamp(evidence.sectorReadAt)}（北京）`;
      industryDay = exact.day;
    } catch {
      if (!controller.signal.aborted) message.textContent = '行业分类读取失败，重新展开可再试。';
    } finally {
      if (industryRequest === controller) industryRequest = null;
    }
  }

  function render(data) {
    for (const [value, state] of Object.entries(data.dateInfo || {})) {
      if (state !== 'candidate' || !dateStates.has(value)) dateStates.set(value, state);
    }
    if (data.day) dateStates.set(data.day, data.exact?.status || (data.proxy ? 'estimate' :
      data.status === 'unavailable' ? 'unavailable' : 'waiting'));
    const days = [...new Set([data.day, data.expectedDay, ...data.availableDays].filter(Boolean))].sort().reverse();
    day.replaceChildren(...days.map(value => new Option(`${value}${dateStates.has(value) ? ' · ' + dateLabels[dateStates.get(value)] : ''}`, value)));
    if (!days.length) day.add(new Option('暂无收盘归档', ''));
    day.value = data.day || data.expectedDay || '';
    day.disabled = !days.length;
    wantedDay = day.value;
    if (!data.exact && !data.proxy) {
      status.textContent = data.status === 'unavailable' ? '该日期复盘归档暂不可用，可切换其他交易日。'
        : wantedDay === data.expectedDay && data.expectedClosed === false ? `${wantedDay} · 等待收盘` :
          wantedDay ? `${wantedDay} · 等待收盘归档，可查看往期数据。` : '暂无可用的收盘归档。';
      return;
    }
    currentExact = data.exact;
    const result = data.exact ? showExact(data.exact) : showProxy(data.proxy);
    if (data.expectedDay && data.expectedDay !== wantedDay && dateStates.get(data.expectedDay) === 'waiting') {
      status.textContent += ` · ${data.expectedDay} ${data.expectedClosed ? '待归档' : '待收盘'}`;
    }
    showRecent(data.recent || []);
    showObservationCoverage(data.exact?.observations);
    showEventCoverage(data.exact);
    industries.hidden = !data.exact;
    if (data.exact) void loadIndustries();
    group.replaceChildren(new Option(`全部 · ${result.rows.length} 只`, ''),
      ...result.groups.filter(([, , count]) => count > 0).map(([value, label, count]) => new Option(`${label} · ${count} 只`, value)));
    group.disabled = group.options.length < 2;
    const hasAmount = result.rows.some(stock => Number.isFinite(stock.amountWan));
    sort.options[1].disabled = !hasAmount;
    sort.options[1].textContent = hasAmount ? '复盘日成交额从高到低' : '该批次缺归档成交额';
    if (!hasAmount) sort.value = 'boards';
    filters.hidden = false;
    source.hidden = false;
    rows = result.rows;
    renderRows();
  }

  async function load(value) {
    request?.abort();
    industryRequest?.abort();
    industryRequest = null;
    industryDay = null;
    currentExact = null;
    field('industry-rows').replaceChildren();
    const controller = new AbortController();
    request = controller;
    wantedDay = value;
    loaded = false;
    page = 0;
    quickFilters.clear();
    source.hidden = table.hidden = pages.hidden = ladder.hidden = progression.hidden = filters.hidden = overview.hidden =
      recent.hidden = industries.hidden = observations.hidden = field('empty').hidden = true;
    for (const node of Object.values(eventNotes)) if (node) node.hidden = true;
    status.textContent = '正在读取收盘归档…';
    try {
      const query = value ? '?' + new URLSearchParams({day: value}) : '';
      const response = await fetch('/api/a-share-daily/limit-recap' + query, {signal: controller.signal});
      if (!response.ok) throw new Error('复盘接口不可用');
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (data.schema !== 'books.a-share.limit-recap.v1' || !Array.isArray(data.availableDays) || (value && value !== data.day)) {
        throw new Error('复盘归档身份不一致');
      }
      render(data);
      loaded = true;
    } catch {
      if (controller.signal.aborted) return;
      status.textContent = '复盘暂时无法读取，重新展开可再试。';
    } finally {
      if (request === controller) request = null;
    }
  }

  day.addEventListener('change', () => load(day.value));
  group.addEventListener('change', () => { page = 0; renderRows(); });
  search.addEventListener('input', () => { page = 0; renderRows(); });
  sort.addEventListener('change', () => { page = 0; renderRows(); });
  industries.addEventListener('toggle', loadIndustries);
  for (const name of ['sealed', 'opened', 'highest', 'advanced']) {
    const button = field(name);
    button.addEventListener('click', () => chooseGroup(quickFilters.get(button)));
  }
  field('prev').addEventListener('click', () => { page -= 1; renderRows(); });
  field('next').addEventListener('click', () => { page += 1; renderRows(); });
  panel.addEventListener('toggle', () => {
    if (panel.open && !loaded && !request) load(wantedDay);
  });
  const openLinkedReview = () => {
    if (location.hash === '#' + panel.id) panel.open = true;
  };
  window.addEventListener('hashchange', openLinkedReview);
  openLinkedReview();
})();
