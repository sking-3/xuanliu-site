'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {track,cryptoRows,stockView,dailyDates,minuteState} = require('../home-market-radar.js');
const calendar = require('../market-calendar.js');
const now = Date.parse('2026-11-16T05:30:00Z');
const q = (ts, price) => ({id:'TEST-USDT', ts, price, change:4});
const row = (ts,symbol,extra={}) => ({market:'a', symbol, sourceTime:new Date(ts).toISOString(), ...extra});

test('minute comparisons require two genuine timestamps about a minute apart', () => {
  const history = new Map();
  track(history,[q(now-60000,100)],now-60000);
  const live = q(now,102);
  track(history,[live],now);
  assert.ok(Math.abs(cryptoRows(history,[live],now)[0].delta-2) < 0.0001);
  const later = q(now+150000,118);
  track(history,[later],later.ts);
  assert.equal(cryptoRows(history,[later],later.ts)[0].delta,null);
});
test('stale, future and nonpositive quotes cannot enter the radar', () => {
  const quotes = [q(now-100000,100),q(now+120000,100),q(now,0)];
  const history = new Map();track(history,quotes,now);
  assert.equal(history.size,0);assert.deepEqual(cryptoRows(history,quotes,now),[]);
});
test('stock coverage counts distinct symbols including samples without a hit', () => {
  const rows = [row(now-60000,'000001'), row(now-30000,'000001'), row(now-30000,'000002')];
  const data = {observations:rows,alerts:[]};
  const a = stockView(data,'a',now,calendar);
  assert.equal(a.count,2);assert.equal(a.alerts.length,0);
  assert.equal(stockView(data,'us',now,calendar).count,0);
  const old = stockView(data,'a',now+180000,calendar);
  assert.equal(old.count,0);assert.equal(old.last,now-30000);
});
test('future and historical alerts do not count as active signals', () => {
  const data = {observations:[],alerts:[row(now,'000001',{level:'watch'}),row(now+60000,'000002',{level:'confirmed'}),row(now-180000,'000003',{level:'confirmed'})]};
  const a = stockView(data,'a',now,calendar);
  assert.deepEqual(a.alerts.map(item=>item.symbol),['000001']);assert.equal(a.last,now);
});
test('daily ranks distinguish validated trading dates from collection times and old archives', () => {
  const now = Date.parse('2026-11-29T08:00:00Z');
  const old = {asOf:'2026-11-13T08:15:00.000Z'};
  assert.deepEqual(dailyDates(old,calendar,now),{collectedAt:old.asOf,tradingDate:null,historical:true});
  const weekend = {collectedAt:'2026-11-29T07:00:00Z'};
  assert.deepEqual(dailyDates(weekend,calendar,now),{collectedAt:weekend.collectedAt,tradingDate:null,historical:false});
  assert.equal(dailyDates({...weekend,tradingDate:'2026-11-29'},calendar,now).tradingDate,null);
  assert.equal(dailyDates({...weekend,tradingDate:'2026-11-27'},calendar,now).tradingDate,'2026-11-27');
  assert.equal(dailyDates({...weekend,tradingDate:'2026-11-26'},calendar,now).historical,true);
  assert.equal(dailyDates({collectedAt:'2026-11-27T06:59:59Z',tradingDate:'2026-11-27'},calendar,now).tradingDate,null);
});

function mountDaily(fetch, cached = null, withViewport = false) {
  let timestamp = Date.parse('2026-11-30T10:00:00Z');
  const timers = new Map(), intervals = new Map();
  class Clock extends Date { static now() { return timestamp; } }
  function element() {
    return {
      dataset:{}, children:[], textContent:'',
      get childElementCount() { return this.children.length; },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      setAttribute() {}, addEventListener() {}
    };
  }
  const host = element();
  const document = {hidden:false, createElement:element, addEventListener() {}, querySelectorAll:() => [host]};
  host.ownerDocument = document;
  const minuteFile = 'research-data/snapshot.json';
  let setViewport;
  const IntersectionObserver = withViewport ? class {
    constructor(callback) { setViewport = (isIntersecting) => callback([{isIntersecting}]); }
    observe() {}
  } : undefined;
  vm.runInNewContext(fs.readFileSync(require.resolve('../home-market-radar.js'),'utf8'), {
    document, Date:Clock, AbortController, BooksMarketCalendar:calendar,
    localStorage:{getItem:() => cached, setItem() {}},
    fetch:(url,options) => url === minuteFile ? Promise.resolve({ok:false}) : fetch(url,options),
    addEventListener() {}, MutationObserver:class { observe() {} }, IntersectionObserver,
    setTimeout:(callback,delay) => { const key = Symbol(); timers.set(key,{callback,delay}); return key; },
    clearTimeout:key => timers.delete(key),
    setInterval:(callback,delay) => intervals.set(delay,callback), clearInterval() {}
  });
  const daily = host.children[1].children.find(node => node.dataset.moverMarket === 'a');
  const [info, rows, footer] = daily.children[1].children;
  return {
    info, rows, notice:footer.children[1],
    viewport: setViewport,
    timeout(delay) { for (const value of [...timers.values()]) if (value.delay === delay) value.callback(); },
    refresh() { timestamp += 900000; return intervals.get(900000)(); }
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const response = data => ({ok:true, json:async () => data});
const compactUrl = 'api/home/a-daily-movers';
const compact = (snapshot,status='ready') => ({schema:'books.home.a-daily-movers.v1',status,snapshot});

test('an invalid bundled response plus upstream failure leaves the first-load state', async () => {
  const view = mountDaily(async url => url === compactUrl ? {ok:false} : response({schemaVersion:'wrong'}));
  await settle();
  assert.equal(view.info.dataset.dailyState,'unavailable');
  assert.match(view.info.textContent,/暂无可核验的涨跌榜/);
  assert.match(view.notice.textContent,/上游本次未能刷新/);
});

test('a stalled archive body is aborted and a later valid empty ranking recovers', async () => {
  let recovered = false;
  const view = mountDaily(async (url,{signal}) => {
    if (url === compactUrl) return recovered ? response(compact({asOf:'2026-11-30T08:00:00Z',priced:5579,gainers:[],losers:[]})) : {ok:false};
    return {ok:true, json:() => new Promise((resolve,reject) => signal.addEventListener('abort',() => reject(signal.reason),{once:true}))};
  });
  await settle();
  assert.equal(view.info.dataset.dailyState,'loading');
  view.timeout(8000);
  await settle();
  assert.equal(view.info.dataset.dailyState,'unavailable');
  recovered = true;
  await view.refresh();
  assert.equal(view.info.dataset.dailyState,'unverified');
  assert.equal(view.info.dataset.dailyOrigin,'upstream');
  assert.equal(view.notice.textContent,'');
  assert.deepEqual(view.rows.children.map(group => group.children[1].textContent),['本批无符合方向的股票','本批无符合方向的股票']);
});

test('a valid older response preserves the cached rows without reporting a read failure', async () => {
  const previous = require('../research-data/a-daily-movers.json');
  const old = {...previous, asOf:'2026-11-12T08:15:00Z', gainers:[], losers:[]};
  const view = mountDaily(async url => url === compactUrl ? response(compact(old)) : response(null),JSON.stringify(previous));
  await settle();
  assert.equal(view.info.dataset.dailyState,'historical');
  assert.equal(view.info.dataset.dailyOrigin,'cached');
  assert.equal(view.notice.textContent,'');
  assert.equal(view.rows.children[0].children[1].children[0].dataset.code,previous.gainers[0].code);
});

test('compact source failure preserves the archive and explicitly labels access and rate failures', async () => {
  const previous = require('../research-data/a-daily-movers.json');
  const requests = [];
  let status = 'restricted';
  const view = mountDaily(async url => {
    requests.push(url);
    return url === compactUrl ? {ok:false,status:503,json:async () => compact(null,status)} : response(previous);
  });
  await settle();
  assert.deepEqual(requests.sort(),[compactUrl,'research-data/a-daily-movers.json']);
  assert.equal(view.info.dataset.dailyOrigin,'bundled');
  assert.match(view.notice.textContent,/拒绝访问/);
  status = 'rate_limited';
  await view.refresh();
  assert.match(view.notice.textContent,/来源限流/);
  assert.equal(view.rows.children[0].children[1].children[0].dataset.code,previous.gainers[0].code);
});

test('daily archive remains visible on entry and compact requests pause outside the viewport', async () => {
  const previous = require('../research-data/a-daily-movers.json');
  let reads = 0;
  const view = mountDaily(async url => url === compactUrl ? (reads++,response(compact(previous))) : response(previous),null,true);
  await settle();
  assert.equal(reads,0);
  assert.equal(view.info.dataset.dailyOrigin,'bundled');
  view.viewport(true);
  await settle();assert.equal(reads,1);
  view.viewport(false);
  await view.refresh();assert.equal(reads,1);
  view.viewport(true);
  await settle();assert.equal(reads,2);
});

test('minute panel separates missing sources, read failure, true zero, stale rows and closed sessions', () => {
  const data = (status, observations = [], alerts = []) => ({markets:{a:{status}},observations,alerts});
  const state = (snapshot,t=now,error=false) => minuteState(snapshot,'a',t,calendar,error).status;
  assert.equal(state(null,now,true),'source_failure');
  assert.equal(state(data('not_configured')),'not_configured');
  assert.equal(state(data('unavailable')),'source_failure');
  assert.equal(state(data('ready')),'no_samples');
  assert.equal(state(data('ready',[row(now-60000,'000001')])),'no_alerts');
  assert.equal(state(data('ready',[row(now-180000,'000001')])),'stale');
  assert.equal(state(data('ready',[],[row(now-60000,'000001')])),'alerts');
  assert.equal(state(data('ready'),Date.parse('2026-11-16T04:00:00Z')),'closed');
  assert.equal(state(data('ready'),Date.parse('2026-11-29T08:00:00Z')),'closed');
});
test('opening auction, preopen and lunch rows never count in the next active interval', () => {
  for (const [open, excluded] of [
    ['2026-11-30T01:30:00Z',['2026-11-30T01:25:00Z','2026-11-30T01:29:50Z']],
    ['2026-11-30T05:00:00Z',['2026-11-30T04:59:50Z']]
  ]) {
    const start = Date.parse(open), checkedAt = start + 30000, active = row(start,'600519');
    const outOfHours = excluded.map((time,i) => row(Date.parse(time),'00000'+i));
    const prices = {markets:{a:{status:'ready'}}, observations:outOfHours, alerts:[...outOfHours]};
    assert.equal(minuteState(prices,'a',checkedAt,calendar).status,'no_samples');
    prices.observations.push(active);
    assert.equal(minuteState(prices,'a',checkedAt,calendar).status,'no_alerts');
    prices.alerts.push(active);
    const result = minuteState(prices,'a',checkedAt,calendar);
    assert.deepEqual(result.alerts,[active]);
    assert.match(result.text,/^1 只证券有分钟样本/);
  }
});
test('observations honor the cash close and a known early close', () => {
  for (const [market,time,symbol] of [['a','2026-11-30T07:00:00Z','600519'],['us','2026-11-27T18:00:00Z','XYZ']]) {
    const close = Date.parse(time), before = row(close-1000,symbol,{market});
    const quotes = {markets:{[market]:{status:'ready'}}, alerts:[before,row(close,symbol,{market})]};
    assert.deepEqual(stockView(quotes,market,close,calendar).alerts,[before]);
    assert.equal(minuteState(quotes,market,close,calendar).status,'closed');
  }
  const unknown = Date.parse('2028-01-04T01:31:00Z');
  const data = {markets:{a:{status:'ready'}},alerts:[row(unknown,'600519')]};
  assert.equal(minuteState(data,'a',unknown,calendar).status,'calendar_unverified');
});
test('A-share quote widget has four Shanghai and four Shenzhen stocks', () => {
  const {moverConfig} = require('../home-market-radar.js');
  const watch = moverConfig('watch');
  assert.equal(watch.script,'market-overview');
  const codes = watch.widget.tabs[0].symbols.map(row=>row.s);
  assert.equal(new Set(codes).size,8);
  assert.equal(codes.filter(code=>code.startsWith('SSE:')).length,4);
  assert.equal(codes.filter(code=>code.startsWith('SZSE:')).length,4);
});
test('US gainers and losers map to the proper screen and original list', () => {
  const {moverConfig} = require('../home-market-radar.js');
  for (const direction of ['gainers','losers']) {
    const list = moverConfig('us',direction);
    assert.equal(list.widget.market,'america');
    assert.equal(list.widget.defaultScreen,'top_'+direction);
    assert.equal(list.source,'https://www.tradingview.com/markets/stocks-usa/market-movers-'+direction+'/');
  }
  assert.throws(()=>moverConfig('unrecognised','gainers'));
});
