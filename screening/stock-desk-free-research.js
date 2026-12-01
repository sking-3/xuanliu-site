(function () {
  'use strict';
  const panel = document.getElementById('stock-desk-free-research');
  if (!panel) return;
  const status = document.getElementById('stock-desk-free-research-status');
  const results = document.getElementById('stock-desk-free-research-results');
  const count = value => Number.isSafeInteger(value) && value >= 0;
  const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const time = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
  const format = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const clock = value => format.format(new Date(value));
  const numeric = new Intl.NumberFormat('zh-CN');
  const text = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  const note = value => {
    const node = text('p', value);
    node.className = 'stock-desk-source';
    return node;
  };
  const link = (label, url) => {
    const node = text('a', label);
    node.href = url;
    return node;
  };

  function table(label, headers, rows) {
    const wrapper = document.createElement('div');
    wrapper.className = 'stock-desk-table-wrap';
    const node = document.createElement('table');
    node.className = 'stock-desk-candidate-table';
    node.setAttribute('aria-label', label);
    const header = node.createTHead().insertRow();
    for (const name of headers) {
      const cell = text('th', name);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = node.createTBody();
    for (const values of rows) {
      const row = body.insertRow();
      const cell = text('th', values[0]);
      cell.scope = 'row';
      row.append(cell, ...values.slice(1).map(value => text('td', value)));
    }
    wrapper.append(node);
    return wrapper;
  }

  function renderReplay(replay) {
    const check = replay?.crossCheck;
    if (!day(replay?.day) || !day(replay.previousDay) || !time(replay.dataAsOf) ||
        !time(replay.generatedAt) || replay.intervalMinutes !== 1 ||
        !count(replay.targetCount) || !count(replay.stockCount) || replay.stockCount > replay.targetCount ||
        !Array.isArray(replay.rows) || replay.rows.length !== replay.stockCount || replay.rows.length > 100 ||
        check?.engine !== 'Hikyuu' || check.version !== '3.0.2' || !count(check.comparisons) ||
        !replay.rows.every(row => /^[0-9]{6}\.(SH|SZ)$/.test(row.code) &&
          typeof row.name === 'string' && row.bars === 240 &&
          (row.firstObservedAt === null || time(row.firstObservedAt))) ||
        check.comparisons !== 240 * replay.stockCount ||
        replay.hitCount !== replay.rows.filter(row => row.firstObservedAt !== null).length) {
      throw new Error('invalid minute research report');
    }
    const heading = text('h3', '历史分钟回放');
    const scope = text('p', replay.day + '全日 · 前一交易日已知条件 · ' +
      replay.stockCount + ' / ' + replay.targetCount + ' 只资料齐全 · ' + replay.hitCount + ' 只符合观察条件');
    const source = note('来源 ');
    source.append(link('东方财富分钟趋势归档', 'https://quote.eastmoney.com/'),
      ' · 行情截至 ' + clock(replay.dataAsOf) + ' · 报告生成 ' + clock(replay.generatedAt) + '（北京）');
    return [heading, scope, table('历史分钟观察', ['股票', '核对分钟数', '首次符合条件（北京）'],
      replay.rows.map(row => [row.name + ' ' + row.code, row.bars,
        row.firstObservedAt ? clock(row.firstObservedAt) : '未观察到'])),
    note('Hikyuu 3.0.2 交叉核对 ' + numeric.format(check.comparisons) +
      ' 次严格越价。记录只覆盖该历史名单，成交与收益待核。'), source];
  }

  function renderEtf(etf) {
    const heading = text('h3', 'ETF 申赎核验');
    const source = note('来源 ');
    source.append(link('上交所官方申赎清单',
      'https://www.sse.com.cn/disclosure/fund/etflist/detail.shtml?fundid=510050'));
    if (etf?.status === 'unavailable') {
      if (time(etf.readAt)) source.append(' · 尝试读取 ' + clock(etf.readAt) + '（北京）');
      return [heading, text('p', '官方清单暂未取得完整核验。'), source];
    }
    const switchValue = value => value === null || typeof value === 'boolean';
    if (etf?.status !== 'pcf_only' || etf.code !== '510050' || typeof etf.name !== 'string' ||
        !day(etf.day) || !time(etf.readAt) || !count(etf.minimumShares) || !etf.minimumShares ||
        !count(etf.componentCount) || !etf.componentCount ||
        !switchValue(etf.creationAllowed) || !switchValue(etf.redemptionAllowed)) {
      throw new Error('invalid ETF research report');
    }
    const allowed = value => value === true ? '允许' : value === false ? '暂停' : '待核';
    source.append(' · 读取 ' + clock(etf.readAt) + '（北京）');
    return [heading, table('ETF 申赎条件快照', ['ETF', '清单交易日', '申购 / 赎回', '最小申赎单位', '清单成分'],
      [[etf.name + ' ' + etf.code, etf.day, allowed(etf.creationAllowed) + ' / ' + allowed(etf.redemptionAllowed),
        numeric.format(etf.minimumShares) + ' 份', etf.componentCount + ' 项']]),
    note('同步盘口资料待补，暂无净价差或可成交判断。'), source];
  }

  let loading = false;
  let ready = false;
  async function load() {
    if (!panel.open || ready || loading) return;
    loading = true;
    status.textContent = '正在读取免费数据研究结果…';
    try {
      const response = await fetch('../research-data/a-share-free-research.json', {
        cache: 'no-store', credentials: 'same-origin',
      });
      if (!response.ok) throw new Error('research report unavailable');
      const report = await response.json();
      if (report.schema !== 'books.a-share.free-research.v1') throw new Error('invalid schema');
      results.replaceChildren(...renderReplay(report.replay), ...renderEtf(report.etf));
      status.textContent = '已读取两项独立研究结果。';
      ready = true;
    } catch {
      status.textContent = '研究结果暂未读到，收起后重新展开可重试。';
    } finally {
      loading = false;
    }
  }
  panel.addEventListener('toggle', load);
  load();
})();
