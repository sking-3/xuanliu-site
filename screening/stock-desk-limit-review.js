(() => {
  const panel = document.getElementById('stock-desk-limit-review');
  if (!panel) return;

  const field = name => document.getElementById('stock-desk-limit-' + name);
  const day = field('day');
  const group = field('group');
  const status = field('status');
  const source = field('source');
  const stocks = field('stocks');
  const table = stocks.closest('table');
  const pages = field('prev').parentElement;
  const ladder = field('ladder');
  const progression = field('progression');
  const progressionTable = field('progression-table');
  const boardGroups = [['first-board', '首板'], ['second-board', '二板'], ['higher-board', '三板及以上'], ['unknown-board', '板数待确认']];
  const outcomeLabels = {advanced: '晋级', touched_unsealed: '触板未封', not_touched: '未触板', unavailable: '无可比报价'};
  const number = new Intl.NumberFormat('zh-CN');
  const dateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const timestamp = value => Number.isFinite(Date.parse(value)) ? dateTime.format(new Date(value)) : '';
  const pageSize = 24;
  let rows = [];
  let page = 0;
  let wantedDay = '';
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
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (window.BooksLimitCard?.open({...stock, recapDay}, link)) event.preventDefault();
    });
    return link;
  }

  function boardGroup(boards) {
    if (boards === 1) return 'first-board';
    if (boards === 2) return 'second-board';
    return boards > 2 ? 'higher-board' : 'unknown-board';
  }

  function showLadder(data, estimate) {
    field('ladder-title').textContent = estimate ? '收盘近涨停梯队（估算）' : '收盘梯队';
    const groups = boardGroups.map(([key, label]) => [key, label, data.filter(stock => stock.boardGroup === key).length]);
    const unknown = groups[3][2];
    const cells = groups.map(([key, label, count]) => {
      const cell = document.createElement('div');
      const term = document.createElement('dt');
      const value = document.createElement('dd');
      term.textContent = label;
      value.textContent = key !== 'unknown-board' && unknown > 0 && count === 0 ? '—' : `${number.format(count)} 只`;
      cell.append(term, value);
      return cell;
    });
    field('ladder-counts').replaceChildren(...cells);
    ladder.hidden = false;
    return groups;
  }

  function showProgression(report, previousDay) {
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
        item.append(stockLink({...stock, label: outcomeLabels[stock.result], ladder: '前一交易日晋级'}), ` · ${outcomeLabels[stock.result]}`);
        stocks.append(item);
      }
      details.append(title, stocks);
      cell.append(details);
      for (const value of [cohort.total, cohort.comparable, cohort.advanced, cohort.touchedUnsealed, cohort.notTouched, cohort.unavailable]) {
        row.insertCell().textContent = number.format(value);
      }
      row.insertCell().textContent = cohort.comparable ? `${(cohort.advanced / cohort.comparable * 100).toFixed(1)}%` : '—';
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
    row.insertCell().textContent = stock.label;
    row.insertCell().textContent = stock.ladder;
    return row;
  }

  function renderRows() {
    const list = group.value ? rows.filter(stock => stock.group === group.value || stock.boardGroup === group.value) : rows;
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
    status.textContent = `收盘封板 ${number.format(sealed)} 只 · 触板未封 ${number.format(opened)} 只${rate}`;
    source.textContent = `腾讯行情 · 沪深主板股票池 · 收盘 ${timestamp(exact.asOf)} · 采集 ${timestamp(exact.capturedAt)}（北京） · 可比 ${number.format(coverage.comparable)}/${number.format(coverage.total)} 只${exact.status === 'partial' ? ' · 报价覆盖不完整' : ''}`;
    const data = exact.stocks.map(stock => ({
      ...stock,
      group: stock.result,
      boardGroup: stock.result === 'sealed' ? boardGroup(stock.boards) : null,
      label: stock.result === 'sealed' ? stock.onePrice ? '收盘封板 · 一字' : '收盘封板' : '触板未封',
      ladder: stock.result === 'sealed' ? ladderLabel(stock.boards, stock.observedBoards) : '—'
    }));
    data.sort((a, b) => Number(b.group === 'sealed') - Number(a.group === 'sealed') ||
      (b.boards || b.observedBoards || 0) - (a.boards || a.observedBoards || 0) || a.code.localeCompare(b.code));
    const groups = showLadder(data, false);
    showProgression(exact.progression, exact.previousDay);
    return {rows: data, groups: [['sealed', '收盘封板', sealed], ['touched_unsealed', '触板未封', opened], ...groups]};
  }

  function showProxy(proxy) {
    const coverage = proxy.coverage;
    status.textContent = `收盘近涨停 ${number.format(proxy.proxyCount)} 只（估算）`;
    source.textContent = `TickFlow 前复权日线 · 沪深主板股票池 · 收盘 ${timestamp(proxy.asOf)} · 计算 ${timestamp(proxy.computedAt)}（北京） · 可比 ${number.format(coverage.currentComparable)}/${number.format(coverage.total)} 只 · 当日缺少涨停价和触板记录`;
    const sections = proxy.sections.filter(section => section.count > 0)
      .sort((a, b) => (b.boards || 0) - (a.boards || 0));
    const data = sections.flatMap(section => section.stocks.map(stock => ({
      ...stock,
      group: String(section.boards),
      boardGroup: boardGroup(section.boards),
      label: '收盘近涨停',
      ladder: ladderLabel(section.boards, stock.observedConsecutiveCount)
    })));
    showLadder(data, true);
    return {rows: data, groups: sections.map(section => [String(section.boards), ladderLabel(section.boards), section.count])};
  }

  function render(data) {
    const days = data.availableDays;
    day.replaceChildren(...days.map(value => new Option(value, value)));
    if (!days.includes(data.day)) day.prepend(new Option(data.day || '暂无收盘归档', data.day || ''));
    day.value = data.day || '';
    day.disabled = days.length === 0;
    wantedDay = day.value;
    if (!data.exact && !data.proxy) {
      status.textContent = data.status === 'unavailable' ? '当日复盘归档暂不可用' : '当日暂无复盘归档';
      return;
    }
    const result = data.exact ? showExact(data.exact) : showProxy(data.proxy);
    group.replaceChildren(new Option(`全部 · ${result.rows.length} 只`, ''),
      ...result.groups.filter(([, , count]) => count > 0).map(([value, label, count]) => new Option(`${label} · ${count} 只`, value)));
    group.disabled = group.options.length < 2;
    group.parentElement.hidden = group.disabled;
    source.hidden = false;
    rows = result.rows;
    renderRows();
  }

  async function load(value) {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    wantedDay = value;
    loaded = false;
    page = 0;
    group.parentElement.hidden = source.hidden = table.hidden = pages.hidden = ladder.hidden = progression.hidden = true;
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
