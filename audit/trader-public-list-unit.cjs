const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');

const read = (name) => fs.readFileSync(path.join(__dirname, '../trader', name), 'utf8');
const html = read('index.html');
const script = read('plaza.js');
assert.match(html, /data-public-list="true"/);
assert.match(html, /公开历史快照，不构成跟单建议，不代表未来收益/);
assert.match(read('plaza.css'), /\.public-disclaimer\{position:sticky/);
for (const asset of ['period-metrics.js', 'watchlist-data.js', 'plaza.js', 'plaza.css']) {
  const fingerprint=createHash('sha256').update(read(asset)).digest('hex').slice(0, 8);
  assert.ok(html.includes(asset + '?v=' + fingerprint),'index.html must load the current '+asset+'?v='+fingerprint);
}
assert.ok(html.indexOf('src="period-metrics.js?') < html.indexOf('src="plaza.js?'));

const element = (tag) => ({
  tag, children: [], textContent: '', attrs: {}, namespaceURI: 'http://www.w3.org/2000/svg',
  append(...children) { this.children.push(...children); },
  replaceChildren(...children) { this.children = children; },
  setAttribute(name, value) { this.attrs[name] = value; },
  addEventListener() {},
  querySelectorAll() { return []; },
});
const elements = new Map();
const document = {
  body: { dataset: { publicList: 'true' } },
  createElement: element,
  createElementNS(namespace, tag) { return element(tag); },
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element(id));
    return elements.get(id);
  },
};
for(const [id,value,values] of [
  ['exchange','all',['all','Hyperliquid','Binance','OKX','Bitget']],['period','30D',['7D','30D','90D','180D','365D','ALL']],
  ['sort','roi',['roi','pnl','mdd','winRate','directory']],['source','all',['all']],['currency','all',['all']],['search','',[]]
]){
  Object.assign(document.getElementById(id),{value,options:values.map(value=>({value}))});
}
const location={href:'https://example.test/trader/index.html'};
const history={replaceState(_state,_title,url){location.href=new URL(url,location.href).href;}};
const context = {
  document, URL, location, history,
  BooksPeriodMetrics: require('../trader/period-metrics.js'),
  BooksOKXPeriodData: { days:{'7D':7,'30D':30,'90D':90,'365D':365}, performance: (row, period) => row.performance[period] },
  BooksBitgetPeriodData: { performance: (row, period) => row.performance[period], avatarUrl: () => null },
  BinanceData: {
    recordedPeriod: (row, period) => row?.performance[period] || null,
    performance: () => null,
    chart: () => ({ pointCount: 0, periodSupported:false }),
  },
};
vm.runInNewContext(script.split('for(const id of controls)$(id).addEventListener')[0] +
  'globalThis.sample={publicListCard,publicCardData,publicRank,publicPerformance,resolveDetailPeriod,detailAnalysisPeriods,render,readURL,saveURL,state,validatePortfolioCache,validateWinCache};})();', context);
const { publicListCard, publicCardData, publicRank, publicPerformance, resolveDetailPeriod, detailAnalysisPeriods, render, readURL, saveURL, state, validatePortfolioCache, validateWinCache } = context.sample;
const makeCard=(row,failed=false,period='30D')=>publicListCard(publicCardData(row,period),period,failed);
const cut = '2026-11-16T12:00:00Z';
const children = (node) => [node, ...node.children.flatMap(children)];
const content = (node) => children(node).map((item) => item.textContent).join(' ');
const fields = (card) => Object.fromEntries(children(card).filter((item) => item.children[0]?.tag === 'dt')
  .map((item) => [item.children[0].textContent, item.children[1].textContent]));
const fixedFields = (card, exchange='Hyperliquid') => assert.deepEqual(Object.keys(fields(card)),
  exchange==='Hyperliquid'?['来源盈亏','采样回撤','片段胜率']:
    ['来源盈亏','来源回撤',exchange==='OKX'?'盈利日比例':'来源胜率']);
const hl = { id:'hl', name: '示例公开钱包', accountId: '0x' + '1'.repeat(40), exchange: 'Hyperliquid', currency: 'USD', sourceKind: 'public_account',
  windows: { '30D': { roi: 0, pnl: 123.45, mdd: null, asOf: cut, asOfType: 'source', sourcePeriod: 'month', coverageDays: 21 } } };
const okx = { id:'okx', accountId:'1234567890123456', name: '示例 OKX', exchange: 'OKX', sourceKind: 'okx_public_lead', okxRecord: { leadDays: 120,
  performance: { '30D': { roi: 2, mdd: null, beginTs: Date.parse('2026-10-17T12:00:00Z'), endTs: Date.parse(cut), lastSuccessAt: cut } } } };
const bitget = { id:'bitget', accountId:'1455003034485477376', name: '示例 Bitget', exchange: 'Bitget', sourceKind: 'bitget_public_lead', bitgetRecord: { leadDays: 180,
  performance: { '30D': { roi: 1, pnl: 0, mdd: 0, winRate: 0, currency: 'USD', lastSuccessAt: cut,
    curve: [{time: '2026-10-01T00:00:00Z', value: 0}, {time: cut, value: 1}] } } } };
const binance = { id:'binance', accountId:'5075281354358777856', name: '示例 Binance', exchange: 'Binance', sourceKind: 'copy_trade', periodRecord: {
  performance: { '90D': { roi: 5, pnl: 55, mdd: 3, winRate: 62.5, currency: 'USDT', status: 'stale', lastSuccessAt: cut, accountAgeDays: 120 } } } };

const hlCard = makeCard(hl);
fixedFields(hlCard);
assert.match(content(hlCard), /30D 来源收益率.*0\.00%/);
const detailLink = children(hlCard).find(item=>item.className==='public-detail-trigger');
assert.match(detailLink.href,/account=0x1+&detailExchange=Hyperliquid&detailPeriod=30D/);
assert.equal(children(hlCard).find((item) => item.className === 'public-return-label').textContent, '30D 来源收益率');
assert.equal(fields(hlCard)['来源盈亏'], '+123.45 USD');
assert.equal(fields(hlCard)['来源回撤'], undefined);
assert.equal(fields(hlCard)['采样回撤'], '—');
assert.equal(fields(hlCard)['片段胜率'], '—');
assert.match(content(hlCard), /数据说明.*来源最大回撤、带单天数、来源业绩统计区间 · 该来源未提供.*来源时间/);
const okxCard=makeCard(okx);
fixedFields(okxCard,'OKX');
assert.equal(fields(okxCard)['来源回撤'], '—');
assert.equal(fields(okxCard)['来源盈亏'], '—');
assert.equal(fields(okxCard)['盈利日比例'], '—');
assert.match(content(okxCard), /带单 120 天.*来源业绩统计区间 2026.* 至 2026/);
const noYear=makeCard(okx,false,'365D');
assert.match(content(noYear),/采集时已带单 120 天，未满 365 天.*查看 30D.*未覆盖完整周期.*所选周期无快照/);
const shorter=children(noYear).find(item=>item.tag==='a'&&item.textContent==='查看 30D');
assert.equal(new URL(shorter.href).searchParams.get('detailPeriod'),'30D');
assert.match(content(makeCard(okx,false,'180D')),/OKX 不提供此周期/);
assert.match(content(makeCard(okx,true,'365D')),/业绩快照读取失败/);
const bitgetCard = makeCard(bitget,true);
fixedFields(bitgetCard,'Bitget');
assert.equal(fields(bitgetCard)['来源回撤'], '0.00%');
assert.equal(fields(bitgetCard)['来源胜率'], '0.00%');
assert.equal(fields(bitgetCard)['来源盈亏'], '0 USD');
assert.match(content(bitgetCard), /平台来源回撤 0\.00%.*平台来源胜率 0\.00%/);
assert.equal(publicPerformance(bitget,'30D').mdd,0);
assert.equal(publicPerformance(bitget,'30D').winRate,0);
assert.match(content(bitgetCard), /带单 180 天.*采集时间.*读取失败，保留上次有效资料/);
assert.equal(children(bitgetCard).filter((item) => item.tag === 'svg').length, 0);
assert.deepEqual(Array.from(publicCardData(bitget,'30D').record.curve,p=>p.time),[cut]);
const binanceCard = makeCard(binance,false,'90D');
assert.equal(children(binanceCard).find((item) => item.className === 'public-return-label').textContent, '90D 来源收益率');
fixedFields(binanceCard,'Binance');
assert.equal(fields(binanceCard)['来源回撤'], '3.00%');
assert.equal(fields(binanceCard)['来源盈亏'], '+55 USDT');
assert.equal(fields(binanceCard)['来源胜率'], '62.50%');
assert.match(content(binanceCard), /平台来源回撤 3\.00%.*平台来源胜率 62\.50%/);
assert.equal(publicPerformance(binance,'90D').mdd,3);
assert.equal(publicPerformance(binance,'90D').winRate,62.5);
assert.match(content(binanceCard), /业绩曲线.*该周期曲线未接入.*历史快照/);
const lacking30D = makeCard(binance);
assert.match(content(lacking30D), /30D 来源收益率.*该周期业绩未归档.*已存历史周期.*90D/);
assert.equal(children(lacking30D).find(item => item.className?.includes('public-return-value')).textContent, '—');
const archivedPeriod = children(lacking30D).find(item => item.className === 'public-archive-period');
assert.equal(new URL(archivedPeriod.href).searchParams.get('detailPeriod'), '90D');
assert.match(content(makeCard(hl,false,'90D')), /该周期收益率暂无可核验数据/);

// The leaderboard return and the independently sampled PnL must keep their own
// values and dates, even when both are available for the same displayed period.
const startAt = '2026-10-17T12:00:00Z';
const middleAt = '2026-11-01T12:00:00Z';
const window = {
  derived: false, sourcePeriod: 'perpMonth', scope: 'perp_account', curveUnit: 'USD',
  curveBasis: 'pnl_change_from_first_sample', mddUnit: 'percent',
  mddMethod: 'hyperliquid_ui_pnl_peak_equity', requestedDays: null,
  coverageStatus: 'source_window', startAt, endAt: cut, requestedStartAt: null,
  requestedEndAt: cut, sourceHistoryStartAt: startAt, sourceHistoryEndAt: cut,
  sampleCount: 3, sourceSampleCount: 3, mddPairedSampleCount: 3,
  pnl: 50, mdd: 4.5, mddUnavailableReason: null, coverageDays: 30,
  maxSampleGapMs: 15 * 86400000,
  points: [{time: startAt, value: 0}, {time: middleAt, value: -25}, {time: cut, value: 50}],
};
state.portfolioCache = validatePortfolioCache({
  schemaVersion: 1, methodVersion: 'portfolio-periods-v2', generatedAt: cut,
  accounts: {[hl.accountId]: {status: 'ready', fetchedAt: cut, lastAttemptAt: cut,
    errorCode: null, portfolio: {windows: {'30D': window}}}},
}).accounts;
state.winCache = validateWinCache({
  schemaVersion: 1, methodVersion: 'closing-fill-v1', generatedAt: cut,
  accounts: {[hl.accountId]: {status: 'ready', fetchedAt: cut, lastAttemptAt: cut, errorCode: null,
    win: {method: 'closing_fill_net_of_closing_fee', scope: 'default_perp_dex', unit: 'percent',
      feeToken: 'USDC', historyComplete: false, includesOpeningFees: false, includesFunding: false,
      capped: false, winning: 2, losing: 1, breakeven: 0, eligibleCount: 3,
      totalFills: 4, receivedFills: 4, duplicateCount: 0, excludedCount: 1,
      value: 200 / 3, startAt, endAt: cut, sourceSampleStartAt: startAt, sourceSampleEndAt: cut}}},
}).accounts;
const restoredCard = makeCard(hl);
const restoredFields = fields(restoredCard);
assert.equal(restoredFields['来源盈亏'], '+123.45 USD');
assert.equal(restoredFields['来源回撤'], undefined);
assert.equal(restoredFields['采样回撤'], '4.50%');
assert.equal(restoredFields['片段胜率'], '66.67%');
assert.match(content(restoredCard), /盈亏采样 2026.* 至 2026.*3 点.*末点 50 USD/);
assert.match(content(restoredCard), /3 笔近期永续平仓片段，独立于所选表现周期/);
assert.equal(children(restoredCard).filter((item) => item.tag === 'svg').length, 1);
state.portfolioCacheReadFailed = true;
state.winCacheReadFailed = true;
const failedSamples = makeCard(hl);
assert.equal(fields(failedSamples)['采样回撤'], '4.50%');
assert.equal(fields(failedSamples)['片段胜率'], '66.67%');
assert.match(content(failedSamples), /盈亏采集 .*本次读取失败，保留上次有效值/);
assert.match(content(failedSamples), /本次成交快照读取失败/);
assert.match(script, /const winRequest=refreshWinCache\(\),portfolioRequest=refreshPortfolioCache\(\)/);

// Real zero sample values remain zero; official percentages never acquire
// a sample label merely because their numerical value is also zero.
const savedPortfolio=state.portfolioCache[hl.accountId],savedWin=state.winCache[hl.accountId];
state.portfolioCache[hl.accountId]={...savedPortfolio,portfolio:{windows:{'30D':{...window,mdd:0}}}};
state.winCache[hl.accountId]={...savedWin,win:{...savedWin.win,winning:0,losing:3,value:0}};
const zeroSamples=makeCard(hl);
fixedFields(zeroSamples);
assert.equal(fields(zeroSamples)['采样回撤'],'0.00%');
assert.equal(fields(zeroSamples)['片段胜率'],'0.00%');
assert.equal(fields(zeroSamples)['来源盈亏'],'+123.45 USD');
state.portfolioCache[hl.accountId]=savedPortfolio;

// An older fill sample may remain archived, but cannot fill the selected 30D
// percentage or be silently presented as a 0% result in that period.
state.winCache[hl.accountId]={...savedWin,win:{...savedWin.win,startAt:'2026-08-01T00:00:00Z',
  endAt:'2026-08-02T00:00:00Z',sourceSampleStartAt:'2026-08-01T00:00:00Z',sourceSampleEndAt:'2026-08-02T00:00:00Z'}};
assert.equal(fields(makeCard(hl))['片段胜率'],'—');
assert.equal(publicPerformance(hl,'30D').winRate,null);
state.winCache[hl.accountId]=savedWin;
const oldStart='2026-08-17T12:00:00Z',oldEnd='2026-09-16T12:00:00Z';
state.portfolioCache[hl.accountId]={...savedPortfolio,portfolio:{windows:{'30D':{...window,
  startAt:oldStart,endAt:oldEnd,sourceHistoryStartAt:oldStart,sourceHistoryEndAt:oldEnd,
  points:[{time:oldStart,value:0},{time:'2026-09-01T12:00:00Z',value:-25},{time:oldEnd,value:50}]}}}};
const oldRiskCard=makeCard(hl);
assert.equal(fields(oldRiskCard)['采样回撤'],'—');
assert.equal(publicPerformance(hl,'30D').mdd,null);
assert.equal(children(oldRiskCard).filter(item=>item.tag==='svg').length,0);
state.portfolioCache[hl.accountId]=savedPortfolio;

const shortYear={...bitget,bitgetRecord:{...bitget.bitgetRecord,performance:{...bitget.bitgetRecord.performance,
  '365D':{...bitget.bitgetRecord.performance['30D'],fullPeriod:false,accountAgeDays:180}}}};
const shortYearCard=makeCard(shortYear,false,'365D');
fixedFields(shortYearCard,'Bitget');
assert.equal(children(shortYearCard).find(item=>item.className?.includes('public-return-value')).textContent,'—');
assert.deepEqual(Object.values(fields(shortYearCard)),['—','—','—']);
assert.match(content(shortYearCard),/未覆盖完整所选周期/);
assert.match(content(shortYearCard),/采集时已带单 180 天，未满 365 天/);
assert.equal(publicPerformance(shortYear,'365D').periodInvalid,true);
assert.equal(resolveDetailPeriod(binance,'ALL'),'ALL');
assert.equal(Array.from(detailAnalysisPeriods(binance)).includes('ALL'),true);
assert.deepEqual(Object.values(fields(makeCard(binance,false,'ALL'))),['—','—','—']);

state.rows = [hl, okx, bitget, binance, { ...hl, _local: true }, { ...hl, paid: true }];
render();
const list = elements.get('leaders');
assert.deepEqual(Array.from(list.children, (card) => content(children(card).find((item) => item.tag === 'h3')).trim()),
  [okx.name, bitget.name, hl.name, binance.name]);
assert.equal(children(list).some(item=>['dialog','select'].includes(item.tag)),false);
const watchButtons=children(list).filter(item=>item.tag==='button');
assert.equal(watchButtons.length,4);
assert.ok(watchButtons.every(item=>item.className==='watch-account-button'&&item.attrs['aria-pressed']==='false'));
assert.ok(html.indexOf('src="watchlist-data.js?')<html.indexOf('src="plaza.js?'));
state.lastReadFailed = true;
render();
assert.match(elements.get('public-list-status').textContent, /Hyperliquid.*读取失败/);
assert.equal(list.children.length, 4);
assert.match(content(elements.get('public-platform-status')), /Hyperliquid · 读取失败，保留历史资料/);
assert.match(elements.get('public-workflow-note').textContent, /数据时间来自本站已发布快照/);
assert.match(content(restoredCard), /数据说明.*末点 50 USD.*按盈亏峰值时权益计算.*仅扣平仓成交手续费/);
assert.ok(children(restoredCard).some(item => item.tag === 'summary'));
const names=()=>Array.from(list.children,card=>children(card).find(item=>item.tag==='h3')&&content(children(card).find(item=>item.tag==='h3')).trim());
const control=id=>elements.get(id);
control('exchange').value='Hyperliquid';
control('search').value=hl.accountId.toUpperCase();
control('sort').value='winRate';
render();
assert.deepEqual(names(),[hl.name]);
const filteredLink = children(list).find(item=>item.className==='public-detail-trigger');
assert.equal(new URL(filteredLink.href).searchParams.get('q'),hl.accountId.toUpperCase());
assert.equal(new URL(filteredLink.href).searchParams.get('exchange'),'Hyperliquid');
assert.match(content(elements.get('public-platform-status')), /OKX · 历史快照/);
assert.match(control('sort').options.find(option=>option.value==='winRate').textContent,/片段胜率/);
assert.match(control('count').textContent,/30D 可排序 0 个/);
assert.match(content(list),/成交样本未证实完整周期/);
control('search').value='０ｘ１１１１１...１１１ Hyperliquid';
render();
assert.deepEqual(names(),[hl.name]);
control('search').value='0x11111…999';
render();
assert.match(content(list),/没有匹配的账户/);
control('exchange').value='Binance';
control('search').value='币安';
control('period').value='90D';
render();
assert.deepEqual(names(),[binance.name]);
saveURL(true);
assert.match(location.href,/period=90D&exchange=Binance&sort=winRate&q=/);
control('search').value='wrong';
readURL();
assert.equal(control('search').value,'币安');
assert.equal(control('period').value,'90D');
control('search').value='找不到';
render();
assert.match(content(list),/没有匹配的账户/);
assert.equal(control('public-pagination').hidden,true);

const entry=(row,record,currency)=>({row,record,currency});
const entries=[entry(binance,{pnl:150},'USDT'),entry(okx,{pnl:200},'USDT'),
  entry(hl,{pnl:0},'USD'),entry(bitget,{pnl:10},'USD'),entry({id:'partial'},{pnl:9000,fullPeriod:false},'USD')];
assert.deepEqual(Array.from(publicRank(entries,'pnl','all'),e=>e.row.id),['bitget','hl','okx','binance','partial']);
assert.deepEqual(Array.from(publicRank([publicCardData(hl,'30D'),publicCardData(bitget,'30D')],'mdd','all'),e=>e.row.id),['hl','bitget']);
control('exchange').value='all';
control('search').value='';
control('sort').value='mdd';
render();
assert.match(control('public-sort-note').textContent,/选择平台后可按该平台指标排序/);
assert.equal(children(list).some(item=>item.attrs['data-rank-metric']),false);
control('exchange').value='Bitget';
control('period').value='30D';
render();
assert.match(control('count').textContent,/30D 可排序 1 个/);
assert.equal(children(list).find(item=>item.attrs['data-rank-metric']).children[0].textContent,'来源回撤');
const finiteSample={row:hl,record:{winRate:100,metricTimes:{winRate:{kind:'sample',value:100,complete:true,
  startAt,endAt:cut,count:20}}}};
const riskRank=entry=>publicRank([entry],'winRate','Hyperliquid','30D')[0].rank;
assert.equal(riskRank(finiteSample),100);
for(const patch of [{complete:false},{capped:true},{count:1},{startAt:'2026-11-16T11:58:00Z'}]) {
  const metricTimes={winRate:{...finiteSample.record.metricTimes.winRate,...patch}};
  assert.equal(riskRank({...finiteSample,record:{...finiteSample.record,metricTimes}}),null);
}
const stale={row:binance,record:{roi:500,status:'stale'}},fresh={row:bitget,record:{roi:100,status:'ready'}};
assert.deepEqual(Array.from(publicRank([stale,fresh],'roi','all','30D'),row=>row.row.id),['bitget','binance']);
state.rows = [];
render();
assert.match(elements.get('public-list-status').textContent, /暂无可用快照/);
console.log('trader public list unit: ok');
