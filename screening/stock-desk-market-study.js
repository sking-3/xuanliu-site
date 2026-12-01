(() => {
  const nav = document.getElementById('stock-desk-market-nav');
  if (!nav) return;
  const field = name => document.getElementById('stock-desk-market-' + name);
  const section = field('study');
  const day = field('day');
  const status = field('status');
  const results = field('results');
  const pages = field('pages');
  const buttons = [...nav.querySelectorAll('[data-market-view]')];
  const number = new Intl.NumberFormat('zh-CN', {maximumFractionDigits:2});
  const time = new Intl.DateTimeFormat('zh-CN', {
    timeZone:'Asia/Shanghai', year:'numeric', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  });
  const sessionDay = /^\d{4}-\d{2}-\d{2}$/;
  const providerFields = {
    'limit-themes':'limitGroups', 'active-themes':'activeGroups', themes:'themeGroups', anomalies:'anomalies'
  };
  const scope = {
    'limit-themes':'以当日封板档核对题材股票，一股可属于多个题材。',
    'active-themes':'按来源收录的交易日查看当日活跃板块。',
    themes:'展开题材可看来源样本成分。',
    anomalies:'日期和时间是源快照口径，只有提供逐条时刻时才显示。',
    highs:'前复权日内最高价超过前 99 个交易日最高价。',
    pool:'当日收盘冻结的候选池。'
  };
  const stateLabels = {triggered_B:'已触发观察',near_B:'接近观察价',watch:'观察中'};
  const asTime = value => Number.isFinite(Date.parse(value)) ? time.format(new Date(value)) : null;
  const labelTime = (label,value) => asTime(value) ? label + ' ' + asTime(value) : null;
  const percent = value => !Number.isFinite(value) ? null :
    value > 0 && value < 0.005 ? '<+0.01%' : (value > 0 ? '+' : '') + number.format(value) + '%';
  let view = '';
  let request;
  let archive = null;
  let shownPage = 1;

  function stockLink(row) {
    const label = `${row.name || row.code} · ${row.code}`;
    if (!/^\d{6}\.(SH|SZ)$/.test(row.code)) return document.createTextNode(label);
    const anchor = document.createElement('a');
    anchor.textContent = label;
    anchor.href = '../company-dossier.html?symbol=' + encodeURIComponent(row.code);
    return anchor;
  }

  function renderTable(headings, rows, cellsFor) {
    const table = document.createElement('table');
    table.className = 'stock-desk-limit-table';
    const head = table.createTHead().insertRow();
    for (const label of headings) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      head.append(th);
    }
    const body = table.createTBody();
    for (const data of rows) {
      const row = body.insertRow();
      for (const value of cellsFor(data)) row.insertCell().append(value ?? '—');
    }
    results.replaceChildren(table);
  }

  function showPages(total, pageSize, current) {
    const last = Math.max(1, Math.ceil(total / pageSize));
    shownPage = current;
    pages.hidden = last < 2;
    field('prev').disabled = current <= 1;
    field('next').disabled = current >= last;
    field('page').textContent = `第 ${current}/${last} 页 · 共 ${number.format(total)} 条`;
  }

  function renderGroups(groups) {
    const list = document.createElement('ul');
    list.className = 'stock-desk-market-groups';
    for (const group of groups) {
      const item = document.createElement('li');
      const details = document.createElement('details');
      const title = document.createElement('summary');
      const counted = Number.isInteger(group.count) ? (view === 'limit-themes' ? '封板 ' : '样本 ') + number.format(group.count) + ' 只' : null;
      const provider = Number.isInteger(group.sampleCount) && group.sampleCount !== group.count ? '来源收录 ' + number.format(group.sampleCount) + ' 只' : null;
      const heading = [group.name, counted, provider, percent(group.changePct)].filter(Boolean).join(' · ');
      if (!group.stocks?.length) item.textContent = heading;
      else {
        title.textContent = heading;
        const members = document.createElement('div');
        members.className = 'stock-desk-market-members';
        for (const stock of group.stocks) members.append(stockLink(stock));
        details.append(title, members);
        item.append(details);
      }
      list.append(item);
    }
    results.replaceChildren(list);
  }

  function renderAnomalies(current) {
    const size = 24;
    const rows = archive.anomalies;
    const events = rows.slice((current - 1) * size, current * size);
    const timed = rows.some(row => row.clock);
    renderTable(timed ? ['股票','时点','类型','关键词'] : ['股票','类型','关键词'], events,
      row => [stockLink(row), ...(timed ? [row.clock] : []), row.label, row.detail]);
    showPages(rows.length,size,current);
  }

  function renderTheme(report) {
    archive = report.archive;
    const groups = archive?.[providerFields[view]];
    const source = archive && [
      archive.sourceLabel, view === 'anomalies' ? labelTime('来源更新',archive.anomalySourceAt) : labelTime('数据时点',archive.sourceAt),
      view === 'anomalies' ? labelTime('来源读取',archive.anomalyCapturedAt) : null,
      labelTime('本站归档',archive.capturedAt), labelTime('页面读取',new Date().toISOString())
    ];
    const coverage = view === 'limit-themes' && Number.isInteger(archive?.matched)
      ? `匹配 ${archive.matched}/${archive.eligible} 只当日封板股` : null;
    const unavailable = groups?.length ? null : '该交易日暂无本项归档，可切换其他交易日。';
    status.textContent = [report.day, ...(source || []), coverage, scope[view], unavailable].filter(Boolean).join(' · ');
    if (!groups?.length) return;
    if (view === 'anomalies') renderAnomalies(1);
    else renderGroups(groups);
  }

  function renderResearch(report) {
    const coverage = report.coverage ? `可比 ${number.format(report.coverage.comparable)}/${number.format(report.coverage.total)} 只主板股` : null;
    const counts = view === 'pool' && Number.isInteger(report.summary?.candidateCount)
      ? `${number.format(report.summary.stockCount)} 只股票 · ${number.format(report.summary.candidateCount)} 条条件`
      : view === 'highs' && Number.isInteger(report.total) ? `${number.format(report.total)} 只创新高` : null;
    const empty = report.status === 'ready' && !report.total ? '当日没有符合条件的股票。' :
      report.status !== 'ready' ? '该交易日暂无可核验归档，可切换其他交易日。' : null;
    const basis = view === 'pool' && report.summary?.scope === 'frozen_opportunity_only' ? '该档仅有原始候选' : null;
    status.textContent = [report.day, report.sourceId ? 'TickFlow 前复权日线' : null, labelTime('收盘',report.asOf),
      labelTime('计算',report.computedAt),labelTime('页面读取',report.readAt),coverage,counts,scope[view],basis,empty].filter(Boolean).join(' · ');
    if (!report.rows?.length) return;
    if (view === 'highs') renderTable(['股票','突破前高幅度'],report.rows,row => [stockLink(row),percent(row.breakoutPct)]);
    else renderTable(['股票','收盘状态','条件','通过'],report.rows,
      row => [stockLink(row),stateLabels[row.state],String(row.conditionCount),String(row.qualifiedCount)]);
    showPages(report.total,report.pageSize,report.page);
  }

  async function load(selectedDay = '', page = 1) {
    request?.abort();
    const current = new AbortController();
    request = current;
    archive = null;
    pages.hidden = true;
    results.replaceChildren();
    status.textContent = '正在读取归档…';
    const theme = Object.hasOwn(providerFields,view);
    const params = new URLSearchParams();
    if (selectedDay) params.set('day',selectedDay);
    if (!theme) {
      params.set('kind',view);
      params.set('page',String(page));
    }
    try {
      const response = await fetch('/api/a-share-daily/' + (theme ? 'theme-research' : 'market-research') + '?' + params,
        {signal:current.signal});
      if (!response.ok) throw Error('read failed');
      const report = await response.json();
      if (current.signal.aborted) return;
      if (report.schema !== (theme ? 'books.a-share.theme-research.v1' : 'books.a-share.market-research.v1') ||
          !Array.isArray(report.availableDays) || selectedDay && report.day !== selectedDay) throw Error('archive mismatch');
      const choices = [...new Set([report.day,...report.availableDays].filter(value => sessionDay.test(value)))].sort().reverse();
      day.replaceChildren(...choices.map(value => new Option(value,value)));
      day.value = report.day || '';
      day.disabled = choices.length < 2;
      if (theme) renderTheme(report);
      else renderResearch(report);
    } catch {
      if (!current.signal.aborted) status.textContent = '归档读取失败，可切换日期或重新打开。';
    }
  }

  for (const button of buttons) button.addEventListener('click', () => {
    if (view === button.dataset.marketView && !section.hidden) {
      section.hidden = true;
      button.setAttribute('aria-pressed','false');
      request?.abort();
      return;
    }
    view = button.dataset.marketView;
    for (const item of buttons) item.setAttribute('aria-pressed',String(item === button));
    section.hidden = false;
    day.replaceChildren();
    day.disabled = true;
    field('title').textContent = button.textContent;
    field('replay-link').hidden = view !== 'anomalies';
    void load();
  });
  day.addEventListener('change',() => load(day.value));
  for (const [id,change] of [['prev',-1],['next',1]]) field(id).addEventListener('click',() => {
    if (view === 'anomalies' && archive) renderAnomalies(shownPage + change);
    else void load(day.value,shownPage + change);
  });
  for (const link of [nav.querySelector('a'),field('replay-link')]) link.addEventListener('click', () => {
    const panel = document.getElementById(link.hash.slice(1));
    if (panel) panel.open = true;
  });
})();
