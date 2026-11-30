'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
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
  const a = stockView(data,'a',now);
  assert.equal(a.count,2);assert.equal(a.alerts.length,0);
  assert.equal(stockView(data,'us',now).count,0);
  const old = stockView(data,'a',now+180000);
  assert.equal(old.count,0);assert.equal(old.last,now-30000);
});
test('future and historical alerts do not count as active signals', () => {
  const data = {observations:[],alerts:[row(now,'000001',{level:'watch'}),row(now+60000,'000002',{level:'confirmed'}),row(now-180000,'000003',{level:'confirmed'})]};
  const a = stockView(data,'a',now);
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
