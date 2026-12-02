'use strict';
(() => {
  const schema = 'books.a-share.pattern-overview.v1';
  const requests = ['summary', 'pattern', 'similar'];
  const direction = {broad_uptrend:'上行扩散', broad_downtrend:'下行扩散', mixed_or_transition:'震荡或过渡', unknown:'方向待核'};
  const volatility = {elevated:'波动偏高', typical:'波动常态', calm:'波动偏低', unknown:'波动待核'};
  const nearestStatus = {not_in_universe:'本批主板名册没有这只股票。', insufficient_history:'连续20个交易日的日线不足。', excluded_risk:'这只股票属于本批风险排除范围。'};
  const identityKeys = ['generation', 'sourceId', 'day', 'asOf'];
  const number = value => Number.isFinite(value) ? value.toLocaleString('zh-CN', {maximumFractionDigits:1}) : '—';
  const percent = (value, digits = 1) => Number.isFinite(value) ? value.toLocaleString('zh-CN', {maximumFractionDigits:digits}) + '%' : '—';
  const time = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
  const stamp = value => Number.isFinite(Date.parse(value)) ? time.format(new Date(value)) + ' 北京' : '时间待核';

  function codeOf(value) {
    const code = value.trim().toUpperCase();
    if (/^(600|601|603|605)\d{3}(?:\.SH)?$/.test(code)) return code.includes('.') ? code : code + '.SH';
    if (/^(000|001|002|003)\d{3}(?:\.SZ)?$/.test(code)) return code.includes('.') ? code : code + '.SZ';
    return null;
  }

  function mount(doc, options = {}) {
    const el = name => doc.getElementById('stock-desk-insights-' + name);
    if (!el('source')) return null;
    const env = doc.defaultView;
    const read = options.fetch || env.fetch.bind(env);
    const state = {batch:null, summary:null, pattern:null, similar:null, error:{}, busy:{}, selection:'', code:null, page:1};
    const active = {};
    const listeners = [];
    const text = (tag, value) => {
      const element = doc.createElement(tag);
      element.textContent = value;
      return element;
    };
    const chart = row => {
      const a = text('a', row.name + ' ' + row.code);
      a.href = '../chart.html?tvwidgetsymbol=' + encodeURIComponent((row.code.endsWith('.SH') ? 'SSE:' : 'SZSE:') + row.code.slice(0, 6));
      return a;
    };
    const listen = (name, event, fn) => {
      const element = el(name);
      element.addEventListener(event, fn);
      listeners.push(() => element.removeEventListener(event, fn));
    };

    function preview(values) {
      if (!Array.isArray(values) || values.length !== 12 || values.some(candle => !Array.isArray(candle) || candle.length !== 4 ||
        candle.some(value => !Number.isInteger(value) || Math.abs(value) > 10))) return null;
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 96 30');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', '20日归一化K线抽样');
      const y = value => 15 - value * 1.35;
      for (const [i, [open, high, low, close]] of values.entries()) {
        const x = 4 + i * 8;
        const candle = doc.createElementNS(svg.namespaceURI, 'path');
        candle.setAttribute('d', 'M' + x + ' ' + y(high) + 'V' + y(low) + 'M' + x + ' ' + y(Math.max(open, close)) + 'v' + Math.max(1, Math.abs(y(open) - y(close))));
        candle.setAttribute('stroke', 'currentColor');
        candle.setAttribute('stroke-width', '1.2');
        const body = doc.createElementNS(svg.namespaceURI, 'rect');
        body.setAttribute('x', x - 1.75);
        body.setAttribute('y', y(Math.max(open, close)));
        body.setAttribute('width', '3.5');
        body.setAttribute('height', Math.max(1, Math.abs(y(open) - y(close))));
        body.setAttribute('fill', 'currentColor');
        const group = doc.createElementNS(svg.namespaceURI, 'g');
        group.setAttribute('class', close >= open ? 'stock-desk-mini-up' : 'stock-desk-mini-down');
        group.append(candle, body);
        svg.append(group);
      }
      return svg;
    }

    function rows(items, description) {
      return items.map(row => {
        const line = doc.createElement('li'), spark = preview(row.preview);
        line.append(chart(row));
        if (spark) line.append(spark);
        line.append(text('small', description(row)));
        return line;
      });
    }

    function renderMarket() {
      const market = state.batch?.marketContext?.adaptiveState;
      const recent = market?.observations?.at(-1);
      if (!market || !recent) {
        el('market').replaceChildren(text('p', state.batch ? '该收盘批次的市场宽度尚未核验。' : ''));
        return;
      }
      const nodes = [
        text('strong', direction[market.direction] + ' · ' + volatility[market.volatility]),
        text('p', '上涨 ' + percent(recent.advancersPercent) + '（' + number(recent.pairedCount) + ' 只可比） · MA20 上方 ' + percent(recent.aboveMa20Percent) + '（' + number(recent.ma20Count) + ' 只可比）'),
        text('small', '数据日 ' + market.day + ' · 确认 ' + number(market.evidence.confirmations) + ' 日 · 用于研究排序' + (market.direction === 'broad_downtrend' ? ' · 关注失效与回撤' : ''))
      ];
      if (market.status === 'insufficient') nodes.push(text('small', '连续交易日或市场覆盖不足。'));
      el('market').replaceChildren(...nodes);
    }

    function renderQlib(summary) {
      const study = summary.research?.validation?.qlib;
      const section = doc.createElement('section');
      section.append(text('h3', 'Qlib 量价因子排序对照'));
      if (!study) {
        section.append(text('p', '本批尚无 Qlib 排序对照。等待后续收盘批次发布。'));
        return section;
      }
      if (study.schema !== 'books.a-share.qlib-study.v1' || !/^[0-9a-f]{40}$/.test(study.revision)
        || !Array.isArray(study.factors) || !Array.isArray(study.strategies) || !study.policy || !study.window) {
        section.append(text('p', '本批 Qlib 对照资料校验未通过。'));
        return section;
      }
      const {policy, window: sample} = study;
      const source = text('a', 'Qlib Alpha158 源码 ' + study.revision.slice(0, 7) + ' ↗');
      source.href = 'https://github.com/microsoft/qlib/blob/' + study.revision + '/qlib/contrib/data/loader.py';
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      section.append(
        text('p', '日线来源 ' + summary.sourceId + ' · ' + stamp(summary.asOf) + ' · 批次计算 ' + stamp(summary.computedAt)),
        text('p', '回看 ' + number(sample.sessions) + ' 个交易日（' + (sample.firstDay || '—') + ' 至 ' + (sample.lastDay || '—') + '） · 按当前名册回溯'),
        text('p', '因子 ' + study.factors.map(factor => factor.label).join('、')),
        source,
        text('p', '两组从同日因子齐全的候选各取前 ' + number(policy.topCount) + ' 名。加因子排序按 ' + percent(policy.baseWeight * 100)
          + ' 原研究分位和 ' + percent((1 - policy.baseWeight) * 100) + ' 因子分位加权，分位均按当天候选计算。'),
      );

      const wrap = doc.createElement('div');
      wrap.className = 'stock-desk-table-wrap';
      const table = doc.createElement('table');
      table.className = 'stock-desk-candidate-table';
      const caption = text('caption', 'Qlib 同日排序回放比较');
      caption.className = 'stock-desk-sr-only';
      const head = doc.createElement('thead'), body = doc.createElement('tbody'), columns = doc.createElement('tr');
      for (const label of ['策略与持有期', '原研究分前 ' + policy.topCount, '加因子前 ' + policy.topCount]) {
        const column = text('th', label);
        column.scope = 'col';
        columns.append(column);
      }
      head.append(columns);
      const format = (metrics, hasComparison) => {
        const cell = doc.createElement('td');
        if (hasComparison) cell.append(text('p', '日均净收益 ' + percent(metrics?.netPercent, 2)), text('p', '最差回撤 ' + percent(metrics?.drawdownPercent, 2)));
        cell.append(text('p', '模拟成交 ' + number(metrics?.filled) + ' / ' + number(metrics?.selected)),
          text('p', '无法成交 ' + percent(metrics?.unfilledPercent, 2) + '（' + number(metrics?.unfilled) + '）'),
          text('p', '缺数据 ' + number(metrics?.missing)));
        return cell;
      };
      for (const rule of study.strategies) {
        for (const horizon of [3, 5]) {
          const result = rule.horizons?.[horizon];
          if (!result) continue;
          const ready = result.status === 'comparison_ready', row = doc.createElement('tr');
          const label = doc.createElement('th');
          label.scope = 'row';
          label.append(text('strong', rule.label + ' · T+' + horizon),
            text('p', '可比 ' + number(result.comparisonDays) + ' / ' + number(result.availableDays) + ' 日'),
            text('small', ready && result.firstSignalDay && result.lastSignalDay ? result.firstSignalDay + ' 至 ' + result.lastSignalDay
              : '样本不足 · 最少 ' + number(policy.minimumDays) + ' 个可比信号日'));
          const hasComparison = result.comparisonDays > 0;
          row.append(label, format(result.base, hasComparison), format(result.factor, hasComparison));
          body.append(row);
        }
      }
      table.append(caption, head, body);
      wrap.append(table);
      section.append(body.children.length ? wrap : text('p', '本批没有可比较的策略样本。'),
        text('p', '信号日收盘确定，次日开盘至第 3 或第 5 日收盘模拟，扣往返成本 ' + number(policy.costPercent)
          + ' 个百分点。只用两组同日模拟成交的样本计算日均净收益和单笔收盘路径最差回撤。样本不足时，数值仅描述已观察样本。无法成交与缺数据分别统计。'));
      return section;
    }

    function renderResearch() {
      const research = state.summary?.research;
      const target = el('study');
      if (!research) {
        const notice = text('p', state.error.summary || (state.summary ? '本批未发布策略回放结果。' : '等待读取策略回放结果。'));
        target.replaceChildren(notice, ...(state.summary ? [renderQlib(state.summary)] : []));
        return;
      }
      const intro = text('p', '以收盘时已知条件筛选，按次日开盘和后续收盘模拟，扣固定往返成本。策略只作为研究观察。');
      const panels = research.validation.strategies.map(rule => {
        const section = doc.createElement('section');
        section.append(text('h3', rule.label + ' · 当批 ' + number(rule.currentCount) + ' 只'));
        section.append(text('p', rule.rule));
        for (const horizon of [3, 5]) {
          const test = rule.horizons[horizon];
          const measures = '样本 ' + number(test.simulated) + ' · 无法成交 ' + number(test.unfilled) + ' · 缺数据 ' + number(test.missing) + ' · 前十可比 ' + number(test.comparisonDays) + ' 日';
          const comparison = Number.isFinite(test.rankedTop10Percent) ?
            ' · 新排序前10 ' + percent(test.rankedTop10Percent) + ' · 代码排序前10 ' + percent(test.codeOrderTop10Percent) + ' · 同策略等权 ' + percent(test.equalWeightPercent) :
            ' · 可比日期不足';
          const evidence = test.status === 'insufficient' ? ' · 样本不足' : '';
          section.append(text('p', 'T+' + horizon + ' · ' + measures + comparison + evidence));
        }
        const picks = research.current.filter(row => row.id === rule.id);
        const list = doc.createElement('ul');
        list.className = 'stock-desk-insights-matches';
        list.replaceChildren(...rows(picks, row => '研究分 ' + number(row.rankScore) + ' · 观察价 ' + row.trigger + ' · 失效参考 ' + row.invalidation));
        if (picks.length) section.append(list);
        return section;
      });
      const methodology = text('a', '同日排名检验方法 ↗');
      methodology.href = 'https://github.com/stefan-jansen/alphalens-reloaded/blob/0.5.1/src/alphalens/performance.py';
      methodology.target = '_blank';
      methodology.rel = 'noopener noreferrer';
      target.replaceChildren(intro, ...panels, renderQlib(state.summary), methodology);
    }

    function render() {
      const summary = state.summary, pattern = state.pattern, similar = state.similar;
      const all = state.batch?.current || [], candidates = new Set(all.map(row => row.code));
      const sameShape = all.filter(row => row.ruleIds.includes(state.selection));
      const triggered = new Set(sameShape.filter(row => row.state === 'triggered_B').map(row => row.code));
      const qualified = new Set(sameShape.filter(row => row.qualified).map(row => row.code));
      el('source').textContent = summary ?
        '沪深普通主板 · 形态覆盖 ' + number(summary.coverage.patternReady) + '/' + number(summary.coverage.total) +
        ' · 来源 ' + summary.sourceId + ' ' + stamp(summary.asOf) + ' · 计算 ' + stamp(summary.computedAt) :
        state.error.summary || (state.batch ? '正在读取 ' + state.batch.day + ' 的形态索引' : '等待读取已核验的收盘批次');
      renderMarket();
      const select = el('pattern');
      const opts = summary ? summary.patterns.map(rule => {
        const option = text('option', rule.label + ' · ' + number(rule.matchCount) + ' 只');
        option.value = rule.id;
        return option;
      }) : [text('option', '等待读取形态')];
      if (!summary) opts[0].value = '';
      select.replaceChildren(...opts);
      select.disabled = !summary;
      if (summary) select.value = state.selection;
      el('pattern-status').textContent = state.error.pattern || (state.busy.pattern ? '正在读取同形态股票…' : pattern ?
        '当日命中 ' + number(pattern.total) + ' 只 · 同形态越过观察价 ' + number(triggered.size) + ' 只 · 通过验证 ' + number(qualified.size) + ' 只 · 同尺度 K 线抽样，以首日收盘为起点，按 2 个百分点分档' : '');
      el('matches').replaceChildren(...rows(pattern?.matches || [], row => [
        row.formedAt ? '形成 ' + row.formedAt : '形成日待核',
        qualified.has(row.code) ? '通过验证' : triggered.has(row.code) ? '越过观察价' : candidates.has(row.code) ? '在候选中' : '仅匹配形态'
      ].join(' · ')));
      const pages = pattern ? Math.max(1, Math.ceil(pattern.total / pattern.pageSize)) : 1;
      el('pages').hidden = pages <= 1;
      el('page').textContent = pattern ? pattern.page + ' / ' + pages : '';
      el('prev').disabled = state.busy.pattern || !pattern || pattern.page <= 1;
      el('next').disabled = state.busy.pattern || !pattern || pattern.page >= pages;
      el('similar-status').textContent = state.error.similar || (state.busy.similar ? '正在比较同批日线…' : similar ?
        (similar.status === 'ready' ? similar.queryName + ' ' + similar.queryCode + ' · 近20日 · 从 ' + number(similar.coverage) + ' 只有连续数据的股票中比较' : nearestStatus[similar.status] || '此批无可比较结果') : '');
      el('neighbors').replaceChildren(...rows(similar?.rows || [], row => '相似 ' + number(row.score) + '/100 · 走势 ' + number(row.pathScore) + ' · 波动 ' + number(row.volatilityScore) + ' · 量能 ' + number(row.volumeScore)));
      renderResearch();
    }

    async function query(kind, params = {}) {
      if (!state.batch) return;
      active[kind]?.abort();
      const attempt = new AbortController();
      const batch = state.batch;
      active[kind] = attempt;
      state.busy[kind] = true;
      state.error[kind] = '';
      render();
      try {
        const url = '/api/a-share-daily/pattern-overview?' + new URLSearchParams({generation:batch.generation, ...params});
        const response = await read(url, {signal:attempt.signal});
        if (!response.ok) throw Error(response.status === 409 ? '收盘批次已切换，等待页面同步。' : '本批形态资料暂不可读取。');
        const value = await response.json();
        if (attempt.signal.aborted || state.batch.generation !== batch.generation) return;
        if (value.schema !== schema || !identityKeys.every(key => value[key] === batch[key])) throw Error('形态资料与收盘批次不一致。');
        state[kind] = kind === 'similar' ? value.similarity : value;
        if (kind === 'summary') state.selection = value.patterns.find(rule => rule.matchCount > 0)?.id || value.patterns[0]?.id || '';
      } catch (error) {
        if (!attempt.signal.aborted) state.error[kind] = error.message;
      } finally {
        if (active[kind] === attempt) {
          delete active[kind];
          state.busy[kind] = false;
          render();
          if (kind === 'summary' && state.summary && el('patterns').open) loadPattern();
        }
      }
    }

    function loadPattern() {
      if (state.selection) query('pattern', {pattern:state.selection, page:String(state.page)});
    }
    function setBatch(batch) {
      if (state.batch?.generation === batch?.generation) return;
      for (const key of requests) active[key]?.abort();
      Object.assign(state, {batch, summary:null, pattern:null, similar:null, error:{}, busy:{}, selection:'', code:null, page:1});
      render();
      if (batch) query('summary');
    }

    listen('patterns', 'toggle', () => {
      if (!el('patterns').open) return;
      if (!state.summary && !state.busy.summary) query('summary');
      else if (!state.pattern && !state.busy.pattern) loadPattern();
    });
    listen('pattern', 'change', () => { state.selection = el('pattern').value; state.page = 1; state.pattern = null; loadPattern(); });
    listen('prev', 'click', () => { state.page = state.pattern.page - 1; loadPattern(); });
    listen('next', 'click', () => { state.page = state.pattern.page + 1; loadPattern(); });
    listen('query', 'submit', event => {
      event.preventDefault();
      state.code = codeOf(el('code').value);
      state.similar = null;
      if (state.code && state.batch) query('similar', {code:state.code});
      else {
        active.similar?.abort();
        state.error.similar = state.code ? '等待读取收盘批次。' : '请输入沪深主板股票代码。';
        render();
      }
    });
    return {setBatch, destroy() {
      for (const key of requests) { active[key]?.abort(); delete active[key]; }
      for (const remove of listeners) remove();
    }};
  }
  globalThis.BooksStockDeskInsights = {mount};
})();
