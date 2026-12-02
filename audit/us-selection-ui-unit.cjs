'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ui = require('../us-selection.js');

const snapshot = {
  schema: 'books.us.selection.v1', asOf: '2026-11-25',
  source: { id: 'tickflow-free-us-forward-v1', sourceTimeKind: 'scheduled_regular_close', sourceTime: '2026-11-25T21:00:00Z', fetchedAt: '2026-11-26T00:00:00Z' },
  tracking: { observations: 2, matured3: 2, maturedTriggered3: 1, meanTriggeredReturn3Percent: 3 },
  short: { rows: [
    { symbol: 'FIRST', name: 'First Company', close: 20, rule: 'breakout', status: 'B', metrics: { dollarVolume20Proxy: 30e6, excess20Percent: 5 }, triggerFollowup: { status: 'tracking', referenceDate: '2026-11-20', referenceClose: 18, firstSeenAt: '2026-11-21T01:00:00Z', horizons: { 1: { status: 'ready', returnPercent: 1 }, 2: { status: 'ready', returnPercent: 2 }, 3: { status: 'ready', returnPercent: 3, maxAdversePercent: -2, maxCloseDrawdownPercent: -1 }, 5: { status: 'pending' }, 15: { status: 'pending' } } }, followup: { referenceDate: '2026-11-19', referenceClose: 10, firstSeenAt: '2026-11-20T01:00:00Z', horizons: { 1: { status: 'ready', returnPercent: 99 } } } },
    { symbol: 'SECOND', name: 'Second Company', close: 15, rule: 'pullback', status: 'waiting', metrics: { dollarVolume20Proxy: 20e6, excess20Percent: -2 } },
    { symbol: 'THIRD', name: 'Third Company', close: 12, rule: 'breakout', status: 'waiting', hits: [{ rule: 'pullback' }], maxEntry: 11, metrics: { dollarVolume20Proxy: 40e6, excess20Percent: 8 }, triggerFollowup: { status: 'not_triggered', referenceDate: null, referenceClose: null, firstSeenAt: null, horizons: {} }, followup: { referenceDate: '2026-11-19', referenceClose: 10, firstSeenAt: '2026-11-20T01:00:00Z', horizons: { 1: { status: 'ready', returnPercent: 77 } } } },
    { symbol: 'ILLIQUID', name: 'Thin Stock', close: 10, rule: 'breakout', status: 'waiting', metrics: { dollarVolume20Proxy: 9e6, excess20Percent: 10 } }
  ] },
  fundamentals: { rows: [
    { symbol: 'LOW', name: 'Low Multiple', status: 'candidate', financialPassed: true, valuationStatus: 'low_multiple', asOf: '2026-09-30', filedAt: '2026-10-28', metrics: { pe: 10, fcfYield: 9, normalizedPe: 12, normalizedFcfYield: 8, netDebtToFcf: 2 } },
    { symbol: 'EXPENSIVE', name: 'Expensive', status: 'excluded', financialPassed: true, valuationStatus: 'not_low', metrics: { pe: 18, fcfYield: 5, normalizedPe: 35, normalizedFcfYield: 2, netDebtToFcf: 1 } },
    { symbol: 'UNKNOWN', name: 'Price Missing', status: 'pending', financialPassed: true, valuationStatus: 'pending', metrics: { pe: null, fcfYield: null, normalizedPe: 80, normalizedFcfYield: .1, netDebtToFcf: 1 }, reasons: [{ message: '来源价格待核' }] }
  ] },
  dca: { rows: [
    { symbol: 'BROAD', kind: 'etf', status: 'candidate', metrics: { expenseRatio: .03 }, reasons: [{ message: '完整风险说明应在详情中保留' }] },
    { symbol: 'COSTLY', kind: 'etf', status: 'candidate', metrics: { expenseRatio: .75 } },
    { symbol: 'DURABLE', kind: 'stock', status: 'candidate', metrics: { annualProfitYears: 5 } },
    { symbol: 'NEW', kind: 'stock', status: 'pending', metrics: { annualProfitYears: 1 } }
  ] }
};
snapshot.short.rows[0].reasons = ['固定规则技术观察；尚无独立滚动验证优势', '普通股交易资格尚未独立核验', '免费源历史复权因子明细不可逐笔核验'];

assert.equal(ui.validateSnapshot(snapshot), snapshot);
assert.throws(() => ui.validateSnapshot({ ...snapshot, schema: 'old' }));
assert.throws(() => ui.validateSnapshot({ ...snapshot, short: { rows: [{ name: 'missing symbol' }] } }));

const state = ui.initialState();
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['FIRST', 'THIRD']);
const exactTurnover = structuredClone(snapshot);
exactTurnover.short.rows[3].metrics.dollarVolume20 = 11e6;
assert.ok(ui.filterRows(exactTurnover, state).some(row => row.symbol === 'ILLIQUID'), 'prefer provider turnover over close-times-volume proxy');
state.minStrength = -5;
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['FIRST', 'SECOND', 'THIRD']);
state.strategy = 'pullback';
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['SECOND', 'THIRD']);
state.shortStatus = 'overextended';
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['THIRD']);
state.search = 'second';
assert.equal(ui.filterRows(snapshot, state).length, 0);
state.shortStatus = ''; state.search = 'second';
assert.equal(ui.filterRows(snapshot, state)[0].symbol, 'SECOND');

Object.assign(state, ui.initialState(), { mode: 'value' });
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['LOW']);
state.valueStatus = '';
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['LOW', 'EXPENSIVE', 'UNKNOWN']);
state.valueStatus = 'low_multiple';
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['LOW']);
state.valueStatus = 'pending';
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['UNKNOWN']);
state.valueStatus = 'excluded';
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['EXPENSIVE'], 'excluded browsing does not reapply candidate numeric gates');
state.valueStatus = ''; state.valuePe = 40; state.valueFcf = 0;
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['LOW', 'EXPENSIVE', 'UNKNOWN']);
assert.deepEqual(ui.reviewCounts(snapshot, 'value'), { candidate: 1, pending: 1, excluded: 1, all: 3 });

Object.assign(state, ui.initialState(), { mode: 'dca' });
assert.equal(state.dcaStatus, 'candidate');
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['BROAD', 'DURABLE']);
state.strategy = 'etf';
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['BROAD']);
state.dcaFee = 1;
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['BROAD', 'COSTLY']);
Object.assign(state, ui.initialState(), { mode: 'dca', dcaStatus: 'pending' });
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['NEW'], 'pending long-term records remain visible despite candidate history thresholds');
state.dcaStatus = '';
assert.deepEqual(ui.filterRows(snapshot, state).map(row => row.symbol), ['BROAD', 'COSTLY', 'DURABLE', 'NEW']);
assert.equal(ui.percent(.06), '0.06%');
assert.equal(ui.percent(5, true), '+5%');
assert.equal(ui.percent(null), '待形成');
assert.equal(ui.number(null), '—');
assert.equal(ui.shortStatus({ status: 'B', phase: 'tracking', isNewB: false }), 'tracking', 'historical B remains tracking rather than a new B');
assert.equal(ui.shortStatus({ status: 'B', phase: 'current_B', isNewB: true }), 'triggered');
const openedToday = { state: 'holding', entry: { date: '2026-11-25' }, asOf: '2026-11-25' };
assert.equal(ui.shortStatus({ trendPosition: openedToday }), 'triggered');
assert.equal(ui.shortStatus({ isNewB: true, trendPosition: { ...openedToday, asOf: '2026-11-27' } }), 'tracking', 'another candidate cannot re-label an existing position as a new B');

assert.deepEqual(ui.paginate([1, 2, 3], 'all', 20), { rows: [1, 2, 3], page: 1, pages: 1, total: 3 });
assert.deepEqual(ui.paginate(Array.from({ length: 26 }, (_, index) => index), '12', 9), { rows: [24, 25], page: 3, pages: 3, total: 26 });
assert.equal(ui.chartUrl('/api/us-selection/chart?symbol=FIRST&window=60', 'FIRST', 120), '/api/us-selection/chart?symbol=FIRST&window=120');
assert.equal(ui.chartUrl('https://other.example/api/us-selection/chart?symbol=FIRST', 'FIRST', 60), null);
assert.equal(ui.chartUrl('/api/us-selection/chart?symbol=OTHER', 'FIRST', 60), null);
assert.equal(ui.chartUrl('/api/us-selection/chart?symbol=FIRST', 'FIRST', 999), null);
assert.equal(ui.sourceUrl('javascript:alert(1)'), null);
assert.equal(ui.sourceUrl('https://user:password@example.com/'), null);
assert.equal(ui.sourceUrl('https://www.sec.gov/Archives/'), 'https://www.sec.gov/Archives/');
assert.ok(ui.taskParts({ status: 'collecting', processed: 50, expected: 200, phase: 'daily_bars', message: '采集中' }).includes('50/200'));
assert.ok(ui.taskParts({ status: 'computing', progress: { processed: 3, total: 10, phase: 'tracking' } }).includes('阶段 后续跟踪'));
assert.ok(ui.taskParts({ status: 'computing', phase: 'episodic_pivot' }).includes('阶段 核对跳空公告'));
assert.ok(ui.taskParts({ status: 'computing', phase: 'valuation_history' }).includes('阶段 核对估值历史'));
assert.ok(ui.taskParts({ status: 'error', error: 'HTTP 503' }).includes('失败原因 HTTP 503'));
const idleParts = ui.taskParts({ status: 'idle', processed: 0, expected: 0, error: '保留旧失败记录' });
assert.ok(idleParts.includes('任务 已有最新批次'));
assert.ok(!idleParts.includes('0/0'));
assert.ok(idleParts.includes('失败原因 保留旧失败记录'));
assert.equal(ui.etfLabel('dividend_quality'), '红利风格ETF');
assert.equal(ui.etfLabel('broad_equity'), '宽基ETF');
assert.equal(ui.etfLabel('unknown'), 'ETF研究');
assert.equal(ui.valueLabel({ valuationStatus: 'low_multiple', status: 'candidate', financialPassed: true }), '低倍数候选');
assert.equal(ui.valueLabel({ valuationStatus: 'low_multiple', status: 'pending', financialPassed: false }), '资料待核');
assert.equal(ui.valueLabel({ valuationStatus: 'not_low', status: 'pending', financialPassed: false }), '资料待核');
assert.equal(ui.valueLabel({ valuationStatus: 'low_multiple', status: 'excluded', financialPassed: false }), '低倍数 · 财务未通过');
assert.equal(ui.sourceTimeLabel({ id: 'tickflow-free-us-forward-v1' }), '收盘时点');
assert.equal(ui.sourceTimeLabel({ sourceTimeKind: 'scheduled_regular_close' }), '收盘时点');
assert.equal(ui.sourceTimeLabel({}), '源时间');
const failedFinancials = structuredClone(snapshot);
failedFinancials.fundamentals.rows[0].financialPassed = false;
failedFinancials.fundamentals.rows[0].status = 'pending';
assert.equal(ui.filterRows(failedFinancials, { ...ui.initialState(), mode: 'value', valueStatus: 'low_multiple' }).length, 0, 'low multiple alone does not pass full candidate conditions');
const partialFinancials = ui.taskParts({ status: 'ready', fundamentalsStatus: 'partial', fundamentalsFailures: [{ source: 'SEC', reason: 'HTTP 403' }] });
assert.ok(partialFinancials.includes('任务 已完成'));
assert.ok(partialFinancials.includes('公开财报部分失败 · 1项'));
assert.ok(partialFinancials.includes('SEC：HTTP 403'));

const html = fs.readFileSync(path.join(__dirname, '../us.html'), 'utf8');
const oldHtml = require('node:child_process').execFileSync('git', ['show', 'HEAD:us.html'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
const csp = body => body.match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)[0];
assert.equal(csp(html), csp(oldHtml), 'existing CSP remains byte-identical');
for (const id of ['us-issuer-refresh', 'us-issuer-status', 'us-issuer-body', 'review-rows', 'review-picker', 'research-file', 'back-page', 'next-page']) assert.ok(html.includes('id="' + id + '"'), 'preserve existing feature hook ' + id);
for (const mode of ['short', 'value', 'dca']) {
  assert.ok(html.includes('id="us-tab-' + mode + '"'));
  assert.ok(html.includes('id="us-panel-' + mode + '"'));
}
assert.ok(html.includes('value="24" selected>每页24只'));
assert.ok(html.indexOf('id="us-selection"') < html.indexOf('class="stock-public-market"'));
assert.ok(html.includes('auth.html?next=us.html'));
assert.ok(html.includes('value="low_multiple" selected>低倍数候选'));
assert.ok(html.includes('value="candidate" selected>条件通过'));
assert.match(html, /id="us-finviz-check" href="https:\/\/finviz\.com\/screener\.ashx\?v=111&amp;f=geo_usa,sh_price_o5,sh_relvol_o1\.5,ta_sma20_pa" target="_blank" rel="noopener noreferrer"/);
const js = fs.readFileSync(path.join(__dirname, '../us-selection.js'), 'utf8');
assert.ok(!js.includes('localStorage'), 'private results are not persisted in browser storage');
assert.ok(!js.includes('innerHTML'), 'external company text uses DOM text nodes');
class Element {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.dataset = {}; this.attributes = {}; this.listeners = {}; this.value = ''; this._text = ''; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; this._text = ''; }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  focus() { this.focused = true; }
}

async function stateFlow() {
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
  const document = { getElementById: id => elements.get(id), createElement: tag => new Element(tag) };
  let fail = false, unauthorized = false;
  const requests = [];
  const env = {
    document, setTimeout, clearTimeout,
    fetch: async url => {
      requests.push(url);
      if (url.endsWith('/state')) return { ok: true, json: async () => ({ status: 'ready', completed: 4, total: 4, fundamentalsStatus: 'partial', fundamentalsFailures: [{ source: 'SEC', reason: 'HTTP 403' }] }) };
      if (fail) throw Error('network unavailable');
      if (unauthorized) return { ok: false, status: 401 };
      return { ok: true, json: async () => structuredClone(snapshot) };
    }
  };
  const app = ui.mount(env);
  await app.ready;
  app.state.snapshot.fundamentals.rows.push({ symbol: 'FIRST', name: 'First Company', status: 'pending', valuationStatus: 'pending', financialPassed: false, metrics: {}, reasons: [{ message: '财报字段待核' }] });
  const currentTab = elements.get('us-tab-short'); currentTab.dataset.usTab = 'short';
  elements.get('us-selection').listeners.click({ target: { closest: () => currentTab } });
  assert.equal(app.state.phase, 'ready');
  assert.equal(elements.get('us-short-results').children.length, 2);
  assert.ok(elements.get('us-selection-source').textContent.includes('4/4'));
  assert.ok(elements.get('us-selection-source').textContent.includes('公开财报部分失败'));
  assert.ok(elements.get('us-selection-source').textContent.includes('SEC：HTTP 403'));
  assert.ok(elements.get('us-selection-source').textContent.includes('收盘时点'));
  assert.ok(!elements.get('us-selection-source').textContent.includes('源时间'));
  assert.ok(elements.get('us-short-results').textContent.includes('收盘时点'));
  const { short } = app.state.snapshot;
  const selector = elements.get('us-selection-strategy');
  const research = elements.get('us-short-research');
  app.state.snapshot.market = { breadth: { advancing: 3, declining: 2, unchanged: 1, aboveMA50: 4, total: 6 } };
  short.hitCounts = { MOMENTUM_BURST: 0, EP: 0 };
  short.strategyStatus = { EP: { status: 'unavailable', eligibleCount: 2, checkedCount: 0, hitCount: 0, reason: 'SEC 公告暂未读取' } };
  elements.get('us-selection').listeners.click({ target: { closest: () => currentTab } });
  assert.match(research.textContent, /市场广度 涨 3／跌 2／平 1.*站上 MA50 4／6.*短线动量突增 0 只.*公告跳空观察 待核.*公告核验 0／2 只/);
  assert.ok(selector.children.some(option => option.value === 'MOMENTUM_BURST' && option.textContent === '短线动量突增'));
  assert.ok(selector.children.some(option => option.value === 'EP' && option.textContent === '公告跳空观察'));
  selector.listeners.change({ target: { value: 'MOMENTUM_BURST' } });
  assert.match(elements.get('us-short-results').textContent, /本批没有命中/);
  selector.listeners.change({ target: { value: 'EP' } });
  assert.match(elements.get('us-short-results').textContent, /等待可用数据批次.*SEC 公告暂未读取/);
  short.strategyStatus.EP = { status: 'partial', eligibleCount: 2, checkedCount: 1, hitCount: 0, reason: '只核验部分公告' };
  selector.listeners.change({ target: { value: 'EP' } });
  assert.match(elements.get('us-short-results').textContent, /已核验部分没有命中.*只核验部分公告/);
  short.strategyStatus.EP = { status: 'empty', eligibleCount: 0, checkedCount: 0, hitCount: 0 };
  elements.get('us-selection').listeners.click({ target: { closest: () => currentTab } });
  assert.match(research.textContent, /本批无符合量价条件的跳空股票/);
  assert.doesNotMatch(research.textContent, /公告核验 0／0/);
  short.rows[0].hits = [{
    rule: 'EP', label: '公告跳空观察', trigger: 21, invalidation: 17, gapPercent: 8, relativeVolume: 2,
    catalyst: { source: 'SEC EDGAR', url: 'https://www.sec.gov/Archives/edgar/data/12345/', acceptedAt: '2026-11-25T15:00:00Z', readAt: '2026-11-25T22:00:00Z' }
  }, {
    rule: 'MOMENTUM_BURST', label: '短线动量突增', trigger: 21, invalidation: 17,
    momentum: { dayGainPercent: 5, baseWidthPercent: 4, volumeRatio: 2.1 }
  }];
  short.hitCounts.EP = 1;
  short.strategyStatus.EP = { status: 'ready', eligibleCount: 2, checkedCount: 2, hitCount: 1 };
  selector.listeners.change({ target: { value: 'EP' } });
  const eventCard = elements.get('us-short-results').children[0];
  assert.equal(eventCard.dataset.usSymbol, 'FIRST', 'EP remains selectable when it is a secondary rule for the same stock');
  assert.match(eventCard.textContent, /公告跳空观察 · 突破观察价 21 · 失效参考位 17 · 跳空 \+8% · 量比 2倍/);
  assert.doesNotMatch(eventCard.textContent, /短线动量突增/, 'another strategy cannot supply the selected card evidence');
  const provenance = eventCard.children.find(child => child.textContent.includes('SEC 接收'));
  assert.match(provenance.textContent, /SEC EDGAR 公告.*本站读取.*SEC 接收.*北京/);
  assert.equal(provenance.children[0].href, 'https://www.sec.gov/Archives/edgar/data/12345/');
  selector.listeners.change({ target: { value: '' } });
  assert.match(elements.get('us-short-results').textContent, /短线动量突增.*当日涨幅 \+5% · 前 3 日区间 4% · 成交量为前一日 2\.1 倍/);
  app.state.snapshot.short.rows[0].close = 281.34;
  elements.get('us-selection-search').listeners.input({ target: { value: 'FIRST' } });
  elements.get('us-short-status').listeners.change({ target: { type: 'select-one', value: 'triggered' } });
  assert.equal(elements.get('us-short-results').children.length, 1);
  const priceInput = elements.get('us-min-price');
  Object.assign(priceInput, { type: 'number', value: '300', validity: { valid: true } });
  priceInput.listeners.input?.({ target: priceInput });
  assert.equal(app.state.minPrice, 300, 'typing a valid price updates the filter without relying on blur/change');
  assert.ok(elements.get('us-selection-count').textContent.startsWith('0只'), 'prices below the entered minimum disappear immediately');
  priceInput.value = '5';
  priceInput.listeners.input?.({ target: priceInput });
  assert.equal(app.state.minPrice, 5);
  assert.equal(elements.get('us-short-results').children.length, 1, 'restoring the valid minimum preserves search and status filters');
  elements.get('us-selection-search').listeners.input({ target: { value: '' } });
  elements.get('us-short-status').listeners.change({ target: { type: 'select-one', value: '' } });
  assert.equal(elements.get('us-short-results').children.length, 2, 'clearing search and status restores all matching rows');
  priceInput.value = '';
  priceInput.listeners.input?.({ target: priceInput });
  assert.equal(app.state.minPrice, 5, 'unfinished empty input does not change the last valid threshold');
  priceInput.value = '5';
  const firstCard = elements.get('us-short-results').children[0];
  const visibleCopy = firstCard.children.filter(child => child.tagName !== 'details').map(child => child.textContent).join('');
  assert.ok(!visibleCopy.includes('普通股交易资格尚未独立核验'), 'repeated technical checks stay out of the main chart area');
  assert.ok(visibleCopy.includes('未验证'), 'the concise research qualification remains visible');
  assert.ok(visibleCopy.includes('突破观察价'));
  assert.ok(visibleCopy.includes('失效参考位'));
  assert.doesNotMatch(visibleCopy, /买入门槛|卖出信号/);
  const company = firstCard.children.find(child => child.tagName === 'details' && child.textContent.includes('公司、财报'));
  assert.ok(company.textContent.includes('普通股交易资格尚未独立核验'), 'technical checks remain available inside the existing details');
  assert.ok(company.textContent.includes('财报字段待核'), 'matched financial checks are preserved alongside the short-rule checks');
  const firstTracking = firstCard.children.find(child => child.className === 'us-selection-tracking');
  assert.equal(firstTracking.tagName, 'details', 'fixed windows are available on demand');
  assert.ok(firstTracking.textContent.includes('触发后3个交易日+3%'));
  assert.ok(firstTracking.textContent.includes('触发后15个交易日待形成'));
  assert.ok(!firstTracking.textContent.includes('+99%'), 'first-observation return is not presented as a B-trigger return');
  assert.ok(firstCard.textContent.includes('首次观察后复盘'));
  assert.ok(firstCard.textContent.includes('观察后1个交易日+99%'));
  const waitingCard = elements.get('us-short-results').children[1];
  const waitingTracking = waitingCard.children.find(child => child.className === 'us-selection-tracking');
  assert.equal(waitingTracking.textContent, '等待触发突破观察价。');
  assert.ok(!waitingTracking.textContent.includes('+77%'));
  assert.ok(elements.get('us-short-context').textContent.includes('观察后3日成熟2条'));
  assert.ok(elements.get('us-short-context').textContent.includes('突破后3日成熟1条'));
  assert.deepEqual(requests.filter(url => !url.includes('symbol-search')), ['/api/us-selection/snapshot?view=short', '/api/us-selection/state']);
  const tracked = app.state.snapshot.short.rows[0];
  tracked.trendPosition = {
    state: 'sold', entry: { date: '2026-11-20', price: 18 },
    exit: { date: '2026-11-25', price: 19.8, reason: '收盘低于防守结构' },
    reference: { trigger: 17.5, defense: 16.5, maxEntry: 18.5 },
    heldSessions: 3, returnPercent: 10
  };
  tracked.metrics.excess20Percent = -5;
  elements.get('us-short-status').listeners.change({ target: { type: 'select-one', value: 'sold' } });
  const soldResults = elements.get('us-short-results');
  assert.match(soldResults.textContent, /当前条件下没有结果/, 'tracking uses the chosen strength threshold');
  const strengthInput = elements.get('us-min-strength');
  Object.assign(strengthInput, { type: 'number', value: '-10', validity: { valid: true } });
  strengthInput.listeners.input({ target: strengthInput });
  assert.match(soldResults.textContent, /失效观察.*突破观察价17\.5失效参考位16\.5/);
  assert.match(soldResults.textContent, /突破记录 · 2026-11-2018 USD观察交易日3日失效记录 · 2026-11-2519\.8 USD突破至失效参考变化\+10%/);
  assert.match(soldResults.textContent, /失效依据 · 收盘低于防守结构.*突破后跟踪.*触发后15个交易日待形成/);
  tracked.trendPosition.state = 'data_missing';
  tracked.trendPosition.exit = null;
  tracked.close = null;
  elements.get('us-short-status').listeners.change({ target: { type: 'select-one', value: 'data_missing' } });
  assert.equal(soldResults.children.length, 1);
  assert.match(soldResults.textContent, /跟踪资料待核.*跟踪路径数据不足/);
  assert.doesNotMatch(soldResults.textContent, /失效记录 · 2026/);
  delete tracked.trendPosition;
  tracked.close = 281.34;
  tracked.metrics.excess20Percent = 5;
  elements.get('us-short-status').listeners.change({ target: { type: 'select-one', value: '' } });
  const valueTab = elements.get('us-tab-value'); valueTab.dataset.usTab = 'value';
  elements.get('us-selection-search').listeners.input({ target: { value: 'FIRST' } });
  app.state.valuePe = 15;
  elements.get('us-selection').listeners.click({ target: { closest: () => valueTab } });
  assert.equal(app.state.search, '', 'switching workspaces clears the previous stock query');
  assert.equal(elements.get('us-selection-search').value, '');
  assert.equal(app.state.valuePe, 15, 'workspace switching preserves numeric conditions');
  assert.ok(elements.get('us-value-results').textContent.includes('财报期／TTM截至 2026-09-30'));
  assert.ok(elements.get('us-value-results').textContent.includes('财报公开 2026-10-28'));
  const statusClick = value => {
    const button = elements.get('us-value-results').children[0].children.find(child => child.dataset.usReviewStatus === value);
    assert.ok(button, 'status category exists: ' + value);
    elements.get('us-selection').listeners.click({ target: { closest: selector => selector === '[data-us-review-status]' ? button : null } });
  };
  app.state.snapshot.fundamentals.rows.find(row => row.symbol === 'UNKNOWN').valuationStatus = 'not_low';
  statusClick('pending');
  assert.equal(app.state.valueStatus, 'pending');
  assert.equal(elements.get('us-value-status').value, 'pending');
  assert.ok(elements.get('us-value-results').textContent.includes('UNKNOWN'));
  assert.ok(elements.get('us-value-results').textContent.includes('来源价格待核'));
  const pendingRow = elements.get('us-value-results').children.find(child => child.dataset.usSymbol === 'UNKNOWN');
  assert.equal(pendingRow.children.find(child => child.className === 'us-research-status').textContent, '资料待核');
  assert.ok(pendingRow.children.find(child => child.tagName === 'details').textContent.includes('估值核验：未达低倍数条件。'), 'valuation results remain in details without replacing the pending status');
  statusClick('excluded');
  assert.ok(elements.get('us-value-results').textContent.includes('EXPENSIVE'));
  statusClick('');
  assert.ok(elements.get('us-value-results').textContent.includes('LOW'));
  assert.ok(elements.get('us-value-results').textContent.includes('EXPENSIVE'));
  assert.ok(elements.get('us-value-results').textContent.includes('UNKNOWN'));
  assert.match(elements.get('us-value-sectors-context').textContent, /当前批次没有可用/);
  const fundamentals = app.state.snapshot.fundamentals;
  fundamentals.sectors = {
    status: 'ready', asOf: '2026-11-25', benchmark: 'SPY', sourceTime: '2026-11-25T21:00:00Z',
    source: { financial: { name: 'SEC EDGAR', url: 'https://www.sec.gov/edgar/search/', readAt: '2026-11-26T00:00:00Z' } },
    thresholds: { minMembers: 5, minCoveragePct: 60, maxReturn60Pct: 0, maxExcess60Pp: -5, minBelowMa50Pct: 60, minDecliningPct: 60, minPeers: 5, minDiscountPct: 25 },
    groups: [
      { name: 'Semiconductors', state: 'trough', members: 8, priceSamples: 8, financialSamples: 7, return60Pct: -11, excess60Pp: -6, belowMa50Pct: 75, decliningRevenuePct: 71.43, decliningProfitPct: 85.71, financialPeriodRange: { first: '2026-08-31', last: '2026-09-30' }, reasons: [], candidates: 1 },
      { name: 'Energy', state: 'pending', members: 3, priceSamples: 1, financialSamples: 2, reasons: ['同批收盘价覆盖不足'] }
    ], candidateCounts: { confirmedRelative: 1, troughOpportunities: 1 }
  };
  Object.assign(fundamentals.rows[0], {
    industry: 'Information Technology',
    sectorValue: { state: 'confirmed_relative', sector: 'Semiconductors', sectorState: 'trough', opportunity: true, peerCount: 5, peerGroup: { code: '3674' }, peerSymbols: ['A', 'B', 'C', 'D', 'E'], peDiscountPct: 33, peerMedianPe: 18, fcfMultipleDiscountPct: 37.5, peerMedianPriceToFcf: 20 }
  });
  fundamentals.rows.find(row => row.symbol === 'UNKNOWN').financialEvidence = { missingFields: [{ label: '同期间短期借款' }, { label: '近12个月资本支出' }] };
  statusClick('pending');
  const review = elements.get('us-value-results'), leading = elements.get('us-value-sectors-leading');
  assert.match(review.textContent, /主要待补项.*同期间短期借款 1 只.*近12个月资本支出 1 只/);
  assert.match(review.children.find(child => child.dataset.usSymbol === 'UNKNOWN').children.find(child => child.className === 'us-value-evidence').textContent, /同期间短期借款、近12个月资本支出/);
  assert.match(leading.textContent, /SEC EDGAR.*半导体.*低谷条件成立.*日线 8\/8 家.*同期财报 7\/8 家.*2026-09-30/);
  assert.match(elements.get('us-value-sectors-remaining').textContent, /能源.*证据不足.*同批收盘价覆盖不足/);
  statusClick('trough_value');
  assert.match(review.textContent, /低谷中的相对低估.*PE 折价 33%.*市值／FCF 折价 37.5%/);
  assert.ok(!review.textContent.includes('UNKNOWN'), 'the trough opportunity view only shows qualified rows');
  statusClick('de_rating');
  assert.match(review.textContent, /估值下杀—.*估值下杀资料待核/);
  assert.equal(elements.get('us-selection-count').textContent, '该项资料待核', 'older batches show missing evidence rather than zero selections');
  const [low, expensive, unknown] = fundamentals.rows;
  const asOf = app.state.snapshot.asOf;
  const readyWindow = { status: 'ready', startDate: '2026-08-31', endDate: asOf, peChangePct: -22, priceChangePct: -5, earningsChangePct: 21, startPe: 15, endPe: 11.7, startReportPeriod: '2026-06-30', endReportPeriod: '2026-09-30', startFilingDate: '2026-08-01', endFilingDate: '2026-10-28' };
  const history = peChangePct => ({ asOf, status: 'partial', windows: { 60: { ...readyWindow, peChangePct }, 120: { status: 'pending', reason: '资料缺失' } } });
  fundamentals.valuationHistory = { asOf, status: 'partial', requested: 3, compared: 2, candidateCount: 2, thresholdPct: 20 };
  fundamentals.sectors.leaderCounts = { businessLeaders: 1, priceLeaders: 1 };
  low.valuationBasis = { priceBandUsd: '10_to_under_20', priceAsOf: asOf + 'T21:00:00Z' };
  low.valuationHistory = history(-22);
  low.sectorValue.peerDetails = [{ symbol: 'AAA', pe: 18, priceToFcf: 20, financialPeriod: '2026-09-30', sourceTime: '2026-10-28T12:30:00Z', filingUrl: 'https://www.sec.gov/Archives/edgar/data/12345/' }];
  expensive.valuationBasis = { priceBandUsd: '50_or_more', priceAsOf: asOf + 'T21:00:00Z' };
  expensive.valuationHistory = history(-38);
  expensive.sectorValue = {
    sector: 'Energy',
    businessRank: { rank: 1, sampleCount: 6, qualifies: true, revenueTtm: 12e9, fcfTtm: 1.5e9, netMarginPct: 15, financialPeriod: '2026-09-30', sourceTime: '2026-10-27' },
    priceRank: { rank: 3, sampleCount: 6, qualifies: true, industryExcess20Pp: 5, industryExcess60Pp: 11, spyExcess20Pp: 2, spyExcess60Pp: 7, dollarVolume20: 50e6 }
  };
  unknown.stale = true;
  unknown.valuationHistory = history(-50);
  unknown.valuationBasis = { priceBandUsd: '10_to_under_20', priceAsOf: '2026-11-24T21:00:00Z' };
  const shown = () => review.children.filter(row => row.dataset.usSymbol).map(row => row.dataset.usSymbol);
  statusClick('de_rating');
  assert.equal(elements.get('us-value-status').value, 'de_rating');
  assert.equal(elements.get('us-value-pe').disabled, true);
  assert.deepEqual(shown(), ['EXPENSIVE', 'LOW'], 'largest same-batch compression first and stale rows ignored');
  assert.match(review.textContent, /估值下杀2.*已比较 2／3 家.*-38%.*不复权股价变化.*中周期净利变化.*60／120 交易日估值对照.*120 日资料待核/);
  assert.match(review.textContent, /同行对照 · 1／5 家.*AAA.*中周期 PE 18 倍.*财报期 2026-09-30/);
  const priceBand = elements.get('us-value-price-band');
  priceBand.listeners.change({ target: { type: 'select-one', value: '10_to_under_20' } });
  assert.deepEqual(shown(), ['LOW']);
  assert.match(review.textContent, /收盘股价 · 10 至不足 20 美元/);
  priceBand.listeners.change({ target: { type: 'select-one', value: '' } });
  statusClick('industry_leader');
  assert.deepEqual(shown(), ['EXPENSIVE'], 'company leaders bypass valuation multiples');
  assert.match(review.textContent, /行业龙头1.*第 1／6 家.*12十亿美元/);
  const statusDropdown = elements.get('us-value-status');
  statusDropdown.listeners.change({ target: { type: 'select-one', value: 'industry_strength' } });
  assert.deepEqual(shown(), ['EXPENSIVE']);
  assert.match(review.textContent, /行业领涨1.*第 3／6 家.*近20日相对同行\+5 个百分点.*近20／60日相对 SPY \+2 个百分点／\+7 个百分点/);
  selector.listeners.change({ target: { value: 'Semiconductors' } });
  assert.deepEqual(shown(), []);
  assert.match(review.textContent, /当前筛选下没有记录/);
  selector.listeners.change({ target: { value: '' } });
  fundamentals.sectors.asOf = '2026-11-24';
  statusClick('industry_strength');
  assert.deepEqual(shown(), []);
  assert.match(review.textContent, /行业领涨—.*行业领涨资料待核/);
  fundamentals.sectors.asOf = asOf;
  statusClick('trough_value');
  assert.equal(elements.get('us-value-pe').disabled, true, 'relative evidence is not filtered by absolute multiples');
  const sectorButton = leading.children.find(child => child.tagName === 'article').children[0].children[0].children[0];
  elements.get('us-selection').listeners.click({ target: { closest: selector => selector === '[data-us-sector]' ? sectorButton : null } });
  assert.equal(app.state.strategy, 'Semiconductors');
  assert.equal(app.state.valueStatus, '');
  assert.match(review.textContent, /LOW/);
  assert.ok(!review.textContent.includes('EXPENSIVE'));
  const dcaTab = elements.get('us-tab-dca'); dcaTab.dataset.usTab = 'dca';
  elements.get('us-selection').listeners.click({ target: { closest: () => dcaTab } });
  const groups = elements.get('us-dca-results').children.filter(child => child.className === 'us-review-group');
  assert.equal(groups.length, 2);
  assert.ok(groups[0].textContent.includes('基金定投'));
  assert.ok(groups[1].textContent.includes('个股长期观察'));
  const etf = groups[0].children[1];
  assert.ok(!etf.children.filter(child => child.tagName !== 'details').map(child => child.textContent).join('').includes('完整风险说明应在详情中保留'));
  assert.ok(etf.children.find(child => child.tagName === 'details').textContent.includes('完整风险说明应在详情中保留'));
  const shortTab = elements.get('us-tab-short'); shortTab.dataset.usTab = 'short';
  elements.get('us-selection').listeners.click({ target: { closest: () => shortTab } });
  const old = app.state.snapshot;
  fail = true;
  await app.refresh();
  assert.equal(app.state.snapshot, old, 'failed reads preserve last successful result');
  assert.ok(elements.get('us-selection-source').textContent.includes('保留当前已完成结果'));
  fail = false; unauthorized = true;
  await app.refresh();
  assert.equal(app.state.snapshot.short.requiresAuth, true);
  assert.equal(elements.get('us-short-access').hidden, false);
  assert.equal(elements.get('us-short-research').textContent, '', 'signing out clears market breadth and strategy counts');
  assert.ok(elements.get('us-short-results').textContent.includes('登录'));
  elements.get('us-selection').listeners.click({ target: { closest: () => valueTab } });
  assert.equal(app.state.mode, 'value');
  assert.equal(elements.get('us-panel-value').hidden, false);
  assert.equal(elements.get('us-panel-short').hidden, true);
  console.log('US selection UI: filters, ratio units, pending evidence, pagination, chart routes, retained results, auth state and legacy/CSP checks passed.');
}

async function refreshRace() {
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
  const document = { getElementById: id => elements.get(id), createElement: tag => new Element(tag) };
  const snapshots = [], progress = [];
  const env = { document, setTimeout, clearTimeout, fetch: url => {
    const queue = url.includes('/snapshot?view=') ? snapshots : progress;
    return new Promise(resolve => queue.push(resolve));
  } };
  const success = () => ({ ok: true, json: async () => structuredClone(snapshot) });
  const signedOut = { ok: false, status: 401 };
  const ready = completed => ({ status: 'ready', completed, total: 12 });
  const settleRequests = () => new Promise(resolve => setImmediate(resolve));
  const app = ui.mount(env);
  const newest = app.refresh();
  snapshots[1](success());
  await settleRequests();
  progress.shift()({ ok: true, json: async () => ready(6) });
  await newest;
  snapshots[0](signedOut);
  await settleRequests();
  for (const resolve of progress.splice(0)) resolve({ ok: true, json: async () => ready(1) });
  await app.ready;
  assert.equal(app.state.snapshot.short.rows.length, snapshot.short.rows.length, 'an earlier 401 never clears a newer authorized batch');
  assert.equal(app.state.progress.completed, 6);

  const earlier = app.refresh();
  snapshots[2](success());
  await settleRequests();
  let resolveOldProgress;
  progress.shift()({ ok: true, json: () => new Promise(resolve => { resolveOldProgress = resolve; }) });
  await settleRequests();
  const latest = app.refresh();
  snapshots[3](signedOut);
  await settleRequests();
  progress.shift()({ ok: true, json: async () => ready(9) });
  await latest;
  resolveOldProgress(ready(7));
  await earlier;
  assert.equal(app.state.progress.completed, 9, 'an earlier progress body never overwrites newer progress');
  assert.equal(app.state.snapshot.short.requiresAuth, true, 'the latest real 401 still clears private rows');
  assert.deepEqual(app.state.snapshot.short.rows, []);
}

async function desktopFlow() {
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
  const get = id => elements.get(id);
  const document = { getElementById: get, createElement: tag => new Element(tag) };
  const display = { matches: true, addEventListener(type, listener) { this[type] = listener; } };
  const data = structuredClone(snapshot);
  const [first, second, third] = data.short.rows;
  Object.assign(first, { asOf: data.asOf, trigger: 20.3, invalidation: 18,
    chartUrl: '/api/us-selection/chart?symbol=FIRST&window=60',
    quoteMetrics: { asOf: data.asOf, amount: 310e6, amountBasis: 'provider_amount', changePercent: 3.25 } });
  second.metrics.excess20Percent = 1;
  Object.assign(second, { asOf: '2026-11-24', trigger: 15,
    quoteMetrics: { asOf: '2026-11-24', amount: 1e9, amountBasis: 'provider_amount', changePercent: 9 } });
  Object.assign(third, { asOf: data.asOf, trigger: 12.1,
    quoteMetrics: { asOf: data.asOf, amount: 1.1e6, amountBasis: 'close_times_provider_volume_proxy', changePercent: -1.25 } });
  let requiresAuth = false, lookupRead;
  const app = ui.mount({ document, setTimeout, clearTimeout, matchMedia(query) {
    assert.equal(query, '(min-width: 1051px)'); return display;
  }, fetch: async url => {
    if (url.endsWith('/state')) return { ok: false };
    if (url === '/api/us-selection/symbol-search?q=OUT') {
      return { ok: true, json: async () => {
        lookupRead();
        return {
          schema: 'books.us.selection.symbol-search.v1', asOf: data.asOf, rows: [
            { symbol: 'OUT', name: 'Outside Inc.', exchange: 'Nasdaq', source: 'SEC', short: '本批未命中短线规则' },
            { symbol: 'OUT.A', name: 'Outside Fund', exchange: 'NYSE Arca', source: 'SEC' },
            { symbol: 'OUTB', name: 'No listing', exchange: 'NYSE', source: 'Books' },
            { symbol: 'OUTC', name: 'Unsupported venue', exchange: 'IEX', source: 'SEC' }
          ]
        };
      } };
    }
    return requiresAuth ? { ok: false, status: 401 } : { ok: true, json: async () => structuredClone(data) };
  } });
  await app.ready;
  const table = get('us-short-rows'), detail = get('us-short-results'), pane = get('us-short-details'), close = get('us-short-close-detail');
  const buttons = () => table.children.map(row => row.children[0].children[0]);
  const codes = () => buttons().map(button => button.dataset.usShortSymbol);
  const sort = key => get('us-short-sort-' + key).listeners.click();
  assert.equal(get('us-short-table').hidden, false);
  assert.equal(pane.hidden, true);
  assert.equal(detail.children.length, 0, 'desktop list does not mount charts until a stock is selected');
  assert.deepEqual(codes(), ['FIRST', 'SECOND', 'THIRD']);
  assert.equal(get('us-short-th-status').attributes['aria-sort'], 'descending');
  sort('amount');
  assert.deepEqual(codes(), ['FIRST', 'THIRD', 'SECOND']);
  assert.equal(get('us-short-th-status').attributes['aria-sort'], undefined);
  assert.equal(table.children[0].children[2].textContent, '3.1 亿');
  assert.equal(table.children[1].children[2].textContent, '约 110 万');
  assert.match(table.children[1].children[2].title, /1,100,000.*收盘价乘成交量/);
  assert.deepEqual(table.children[2].children.slice(1, 4).map(cell => cell.textContent), ['—', '—', '—'], 'stale quotes and distances stay unknown');
  sort('amount');
  assert.deepEqual(codes(), ['THIRD', 'FIRST', 'SECOND'], 'missing amount stays last even in ascending order');
  sort('distance');
  assert.deepEqual(codes(), ['THIRD', 'FIRST', 'SECOND'], 'distance uses the absolute gap and leaves stale rows last');
  assert.equal(table.children[0].children[3].dataset.change, 'down');
  buttons()[1].listeners.click();
  assert.equal(pane.hidden, false);
  assert.equal(detail.children.length, 1);
  assert.equal(detail.children[0].dataset.usSymbol, 'FIRST');
  assert.equal(buttons()[1].attributes['aria-expanded'], 'true');
  assert.equal(get('us-short-layout').dataset.detailOpen, 'true');
  const chart = detail.children[0].children.find(child => child.children.some(item => item.tagName === 'figure'));
  const [heading, figure] = chart.children, window = heading.children[1];
  window.value = '120'; window.listeners.change();
  assert.match(figure.children[0].src, /window=120$/);
  assert.equal(detail.children[0].children.includes(chart), true, 'changing the window updates the chart without remounting the pane');
  let prevented = false;
  get('us-short-layout').listeners.keydown({ key: 'Escape', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(pane.hidden, true);
  assert.equal(buttons()[1].focused, true);
  buttons()[1].listeners.click();
  assert.match(detail.children[0].children.find(child => child.children.some(item => item.tagName === 'figure')).children[1].children[0].src, /window=120$/);
  close.listeners.click();
  assert.equal(detail.children.length, 0);
  const search = get('us-selection-search');
  const lookupReady = new Promise(resolve => { lookupRead = resolve; });
  search.listeners.input({ target: { value: 'OUT' } });
  await lookupReady;
  await new Promise(resolve => setImmediate(resolve));
  const lookup = get('us-selection-lookup');
  const lookupRows = lookup.children.find(child => child.tagName === 'ul').children;
  assert.equal(lookup.hidden, false);
  assert.match(lookupRows[0].textContent, /本批未命中短线规则.*查看 K 线/);
  assert.deepEqual(lookupRows.map(row => row.children.find(child => child.tagName === 'a')?.href), [
    'chart.html?tvwidgetsymbol=NASDAQ%3AOUT', 'chart.html?tvwidgetsymbol=AMEX%3AOUT.A', undefined, undefined
  ]);
  search.listeners.input({ target: { value: '' } });
  display.matches = false; display.change();
  assert.equal(get('us-short-table').hidden, true);
  assert.equal(table.children.length, 0);
  assert.equal(detail.children.length, 3, 'narrow mode still uses the original card list');
  display.matches = true; display.change();
  buttons()[1].listeners.click();
  requiresAuth = true;
  await app.refresh();
  assert.equal(table.children.length, 0, 'a newly private batch clears desktop table data');
  assert.equal(get('us-short-table').hidden, true);
  assert.match(detail.textContent, /登录/);
}

stateFlow().then(refreshRace).then(desktopFlow).catch(error => { console.error(error); process.exitCode = 1; });
