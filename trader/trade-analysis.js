/* A single public-data analysis surface for every trader. No trading permissions. */
(function(env){
'use strict';
// Preserve the existing saved-data detail when a dependency failed to load.
if(!env.BooksTradeReplayModel||!env.BooksTradeReplayData)return;
const M=env.BooksTradeReplayModel,D=env.BooksTradeReplayData.create(env);
const aoyingDisplayAudit=env.BooksBinancePublicRecords?.displayAudit?.(env);
let current=null;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const fmt=(x,d=4)=>x===null||x===undefined||!Number.isFinite(Number(x))?'—':Number(x).toLocaleString('zh-CN',{maximumFractionDigits:d});
const signed=(x,d=2)=>x===null||x===undefined?'—':(Number(x)>0?'+':'')+fmt(x,d);
const percentage=x=>x===null||x===undefined?'—':Number(x).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
const date=x=>x?new Date(x).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
const orderTime=t=>date(t)+'.'+String(t%1000).padStart(3,'0');
const shortDate=x=>x?new Date(x).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const side=s=>({long:'多',short:'空',unknown:'开平未知',both:'净方向未知'})[s]||'—';
const btn=(text,fn,cls='ta-button')=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b;};
function icon(kind){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','17');svg.setAttribute('height','17');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',kind==='replay'?'M3 10a9 9 0 1 1 1 7M3 4v6h6M12 7v5l3 2':'M5 3v3m0 8v6M2 6h6v8H2zm10-4v7m0 7v4M9 9h6v7H9zm7-5v6m0 7v3m-3-10h6v7h-6z');svg.append(path);return svg;}
function tone(n,value){if(value!==null&&value!==undefined&&Number.isFinite(Number(value)))n.classList.add(Number(value)>=0?'ta-positive':'ta-negative');return n;}
function table(headers,records=false){
 const wrap=el('div',undefined,records?'ta-table-wrap detail-records':'ta-table-wrap');
 const t=el('table',undefined,'ta-table'),head=el('thead'),tr=el('tr'),body=el('tbody');
 if(records)t.setAttribute('role','table');
 for(const x of headers){const th=el('th',x);th.scope='col';tr.append(th);}
 head.append(tr);t.append(head,body);wrap.append(t);
 const appendRecord=row=>{for(const [i,td]of Array.from(row.children).entries())td.setAttribute('data-label',headers[i]);body.append(row);};
 return {wrap,body,appendRecord};
}
function cell(tr,text,cls){const td=el('td',text,cls);tr.append(td);return td;}
function note(text){return el('p',text,'ta-note');}
function empty(title,text){const n=el('div',undefined,'ta-empty');n.append(el('strong',title),note(text));return n;}
function isHL(r){return r.exchange==='Hyperliquid'&&/^0x[0-9a-f]{40}$/.test(r.accountId);}
function official(c){return c.context.binanceView?.closedPositions?.rows||[];}
function isAoying(r){return !r._local&&r.exchange==='Binance'&&r.sourceKind==='copy_trade'&&r.accountId==='5075281354358777856';}
const marketDefaults={Binance:'BTCUSDT',Hyperliquid:'BTC',OKX:'BTC-USDT-SWAP',Bitget:'BTCUSDT'};
function archiveAt(c){
 const r=c.context.r;
 return isAoying(r)?c.pointRecords?.checkedAt:isHL(r)?c.pointHistory?.fetchedAt:c.context.binanceView?.orders?.fetchedAt;
}
function freezePointArchive(c){
 c.pointRecords=c.records;
 if(isHL(c.context.r)){
  c.pointArchive=D.archiveState(c.context.r.accountId);
  c.pointHistory=c.pointArchive.history;
 }
}
function rebuild(c){
 const inPoints=c.context.tab==='points',records=inPoints?c.pointRecords:c.records,history=inPoints?c.pointHistory:c.history;
 c.events=c.context.r.exchange==='Binance'?M.binanceEvents(records?.allRows||c.context.binanceView?.orders?.rows||[]):isHL(c.context.r)?M.hyperliquidEvents(history?.rows||[]):[];
 const extra=isAoying(c.context.r)?c.officialHistory?.rows||[]:official(c);
 if(inPoints&&history?.gap){
  const {from,to}=history.gap,groups=[[],[],[]];
  for(const event of c.events)groups[event.time<from?0:event.time<=to?1:2].push(event);
  c.cycles=groups.flatMap(group=>M.cycles(group)).sort((a,b)=>b.lastTime-a.lastTime);
 }else c.cycles=M.cycles(c.events,extra);
 if(!c.cycles.some(x=>x.id===c.selected))c.selected=c.cycles[0]?.id||null;
}
function status(c){
 const aoying=isAoying(c.context.r);
 const at=aoying?c.records?.checkedAt:c.history?.fetchedAt||c.context.binanceView?.orders?.fetchedAt;
 const old=at&&Date.now()-new Date(at).getTime()>120000;
 const stopped=c.records?.stopped?'成交采集已暂停'+(c.records.stopReason==='http_403'?'（403）':c.records.stopReason==='http_429'?'（429）':''):null;
 return [stopped|| (c.loading?'正在读取公开记录':c.error?'本次读取未成功，保留历史':old?'历史记录 · 待更新':'已保存的公开记录'),
  `${c.events.length} 条操作 · ${c.cycles.filter(x=>x.official).length} 条官方历史仓位`,at?(aoying?'成交采集 ':'最近读取 ')+date(at):'尚未取得逐条记录'].join(' · ');
}
function teardown(c){c.focusEvent=null;clearInterval(c.marketTimer);c.marketTimer=null;if(c.playTimer)clearInterval(c.playTimer);c.playTimer=null;if(c.chartView)c.chartView.destroy();else c.chart?.remove();c.chartView=null;c.chart=null;c.chartVersion=(c.chartVersion||0)+1;}
function stopFloating(c){c.floating?.destroy();c.floating=null;c.floatingHost=null;}
function draw(c){
 if(c!==current||!c.root.isConnected)return;
 teardown(c);c.root.replaceChildren();c.root.classList.add('trade-analysis');
 const splitPoints=Object.hasOwn(marketDefaults,c.context.r.exchange)&&c.context.tab==='points';
 if(splitPoints){
   if(c.context.marketOnly){
     c.root.append(note('暂无可核实的账户点位。下方为公开市场行情。'));
     marketPoints(c);return;
   }
   const modes=el('div',undefined,'period-switch ta-point-modes');modes.setAttribute('role','group');modes.setAttribute('aria-label','交易点位视图');
   for(const [mode,label]of [['market','实时行情'],['archive','成交回放']]){const control=btn(label,()=>{if(c.pointMode===mode)return;c.pointMode=mode;draw(c);});control.setAttribute('aria-pressed',String(c.pointMode===mode));modes.append(control);}
   c.root.append(modes);
   if(c.pointMode==='market'){marketPoints(c);return;}
   points(c);loadPointArchive(c);return;
 }
 const toolbar=el('div',undefined,'ta-toolbar'),s=el('p',status(c),'ta-status');s.setAttribute('role','status');
 const refresh=btn(c.loading?'更新中…':'刷新记录',()=>load(c,true));refresh.disabled=!!c.loading;toolbar.append(s);if(!splitPoints)toolbar.append(refresh);c.root.append(toolbar);
 if(c.context.tab==='analysis')analysis(c);
 if(c.context.tab==='positions')positions(c);
 if(c.context.tab==='orders')orders(c,c.root,c.events);
 if(c.context.tab==='points')points(c);
 const details=el('details',undefined,'ta-method'),summary=el('summary','来源、覆盖范围与计算口径');details.append(summary);
 const r=c.context.r;
 details.append(note(r.exchange==='Binance'?'币安公开操作记录是聚合成交记录，没有订单 ID；更新时间不等于每笔撮合时间。“开仓 / 加仓方向”不能单独确认新开仓。历史仓位汇总来自币安官方历史接口，逐条操作只包含本站已保存的有限样本。当前持仓与挂单未取得时均显示未知。':'Hyperliquid 只读 userFills 返回最近最多 2000 笔成交；默认永续市场之外的现货不混入仓位重建。以每笔 startPosition 校验数量连续性，发生缺口便中断归组，不把样本当完整账户历史。'));
 details.append(note('观测数量净变化 = 已见开 / 加方向数量 − 已见减 / 平方向数量。期初仓位未知或记录版本存在歧义时，不据此断言当前持仓。官方仓位的开平均价只是汇总，不伪造成图上的逐笔买卖点。'));
 if(c.context.metricNote)details.append(note(c.context.metricNote));
 const periodMetric=c.context.metrics;
 const receipt=periodMetric?.evidencePath||'';
 const officialPath=/^binance\/evidence\/(?:aoying-analysis-(?:current|[0-9]{8})\/performance-(?:7D|30D|90D|180D|365D)|aoying-reference-v1\/performance-(?:7D|30D|90D|180D|365D)-[a-f0-9]{64}|performance-v1\/\d{19}\/(?:30D|90D|365D)-[a-f0-9]{64})\.json$/;
 if(r.exchange==='Binance'&&!r._local&&officialPath.test(receipt)){const proof=el('a','收益凭证');proof.href=receipt;proof.target='_blank';proof.rel='noopener';details.append(proof);}
 if(Number.isFinite(periodMetric?.accountAgeDays))details.append(note('采集时已带单 '+periodMetric.accountAgeDays+' 天'+(periodMetric.fullPeriod===false?'，未满所选周期，平台窗口值只涵盖已带单时段。':'。')));

 if(c.error)details.append(note('更新状态：'+c.error+'。403 / 429 会停止相应来源请求，不切换接口绕过。'));
 if(isHL(r))details.append(note('成交流水的来源已实现盈亏未扣手续费、资金费；手续费按原费用币单列。首次发现时间是本机读取此成交的时间，不当作开仓时间。'));
 if(c.officialHistory)details.append(note(`历史仓位分页：${c.officialHistory.rows.length} / 来源本次总数 ${c.officialHistory.sourceTotal}；${c.officialHistory.pages} 页，每页 20 条。读取 ${date(c.officialHistory.fetchedAt)}；不是账户完整交割单。`));
 if(c.officialHistory?.performanceByPeriod)details.append(note('熬鹰 7D、30D、90D、180D、365D 表现和对应 PNL 曲线均直接读取币安公开接口；每个周期单独保存采集时间与证据，不用操作样本估算。来源未提供独立统计截止时间；当前仓位由来源标记为不可见，不能按空数组判定空仓。'));
 const link=el('a','打开官方来源 ↗');link.href=r.sourceUrl||r.url||(isHL(r)?'https://app.hyperliquid.xyz/explorer/address/'+r.accountId:'https://www.binance.com/zh-CN/copy-trading/lead-details/'+r.accountId);link.target='_blank';link.rel='noopener noreferrer';details.append(link);c.root.append(details);
}
function analysis(c){
 const live=!c.context.compact&&isHL(c.context.r)&&env.BooksFloatingPnl;
 if(live)realized(c);
 if(live){if(!c.floatingHost){c.floatingHost=el('section');c.floating=env.BooksFloatingPnl.mount(c.floatingHost,c.context.r,{onPositions:s=>{c.context.onPositions?.(s);const signature=JSON.stringify(s.rows.map(x=>[x.coin,x.signedSize]));if(signature!==c.positionSignature){const previous=c.positionSignature;c.positionSignature=signature;if((previous!==undefined||s.rows.length===0)&&Date.now()-(c.lastFillRefreshAt||0)>=30000){c.lastFillRefreshAt=Date.now();load(c,true);}}},data:D});}c.root.append(c.floatingHost);}
 const historical=el('details',undefined,'ta-historical'),summary=el('summary','历史周期统计与已平仓分析');historical.append(summary);c.root.append(historical);
 const statsRoot=live?historical:c.root;if(!live)historical.remove();
 const period=el('div',undefined,'ta-period-bar');period.append(el('strong','分析周期'));const switches=el('div',undefined,'ta-period-switch');
 for(const p of c.context.analysisPeriods||['7D','30D','90D','180D','365D']){const b=btn(p==='ALL'?'累计':p,()=>c.context.setPeriod(p),'ta-period');b.setAttribute('aria-pressed',String(c.context.period===p));switches.append(b);}period.append(switches);statsRoot.append(period);
 const profile=c.context.profile;
 if(profile){
  const top=el('div',undefined,'ta-account-facts');
  const recent=c.records?.allRows?.[0]?.updatedAt;
  const facts=[['带单保证金余额 · USDT',fmt(profile.marginBalance,2)],['资产管理规模 AUM · USDT',fmt(profile.aumAmount,2)],
   ['跟单用户数',fmt(profile.currentCopyCount,0)+' / '+fmt(profile.maxCopyCount,0)],['当前持仓',profile.positionShow?'以有效公开快照为准':'币安未公开'],
   ['组合资料最近交易',profile.lastTradeAt?date(profile.lastTradeAt):'来源未提供'],['最新归档成交更新',recent?date(recent):'尚无归档']];
  for(const [label,value]of facts){const item=el('div');item.append(el('small',label),el('strong',value));top.append(item);}
  statsRoot.append(top,note('币安余额采集 '+date(profile.fetchedAt)+'（北京）'+(profile.status==='stale'?' · 历史快照':'')));
  if(isAoying(c.context.r)){
   // Previous published, source-validated profile at 2026-11-16 15:36:39 Beijing.
   const previous={fetchedAt:'2026-11-16T07:36:39.212Z',marginBalance:'360859.41764310'};
   const comparable=Date.parse(profile.fetchedAt)>Date.parse(previous.fetchedAt);
   const difference=comparable?M.add(profile.marginBalance,M.neg(previous.marginBalance)):null;
   const change=difference===null?'—':Number(difference).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'});
   const flows=el('dl',undefined,'ta-balance-flow');
   for(const [label,value]of [['余额变化 · USDT',change],['已确认转入','—'],['已确认转出','—']]){
    const item=el('div');item.append(el('dt',label),el('dd',value));flows.append(item);
   }
   statsRoot.append(flows,note((comparable?'较 '+date(previous.fetchedAt)+' 的 '+fmt(previous.marginBalance,2)+' USDT 快照。':'')+
    '余额受盈亏等因素影响。暂无可核对的划转流水。'));
  }
 }
 const w=c.context.metrics||{},grid=el('div',undefined,'ta-metrics');
 const fieldDate=key=>{
  const field=w.metricTimes?.[key];
  if(!Number.isFinite(field?.value))return '资料不足时留空';
  if(field.kind==='sample')return '样本 '+date(field.startAt)+' 至 '+date(field.endAt);
  return field.sourceAt?'来源 '+date(field.sourceAt):field.observedAt?'核对 '+date(field.observedAt):'数据时间未提供';
 };
 const data=[['所选周期收益率',w.roi===null||w.roi===undefined?'—':(w.roi>0?'+':'')+percentage(w.roi),w.roi,w.metricTimes?fieldDate('roi'):w.coverageLabel||c.context.periodLabel||c.context.period],
 ['来源盈亏 · '+(w.currency||c.context.r.currency||'USD'),signed(w.pnl),w.pnl,w.metricTimes?fieldDate('pnl'):w.asOf||w.sourceAsOf?'数据截至 '+date(w.asOf||w.sourceAsOf):w.fetchedAt||w.lastSuccessAt?'读取 '+date(w.fetchedAt||w.lastSuccessAt):'缺少有效周期数据'],
 [c.context.r.exchange==='Binance'?'币安来源回撤':'采样盈亏回撤',percentage(w.mdd),null,w.metricTimes?fieldDate('mdd'):c.context.r.exchange==='Binance'?'沿用平台口径':c.context.curve?.points?.length?'采样 '+date(c.context.curve.points[0].time)+' 至 '+date(c.context.curve.points.at(-1).time):'非标准净值最大回撤'],
 [c.context.r.exchange==='Binance'?'已平仓仓位胜率':'近期平仓片段胜率',percentage(w.winRate),null,w.metricTimes?fieldDate('winRate'):c.context.winNote||'资料不足时留空']];
 for(const [label,value,n,caption]of data){const item=el('div',undefined,'ta-metric');item.append(el('span',label),tone(el('strong',value),n),el('small',caption));grid.append(item);}statsRoot.append(grid);
 const end=new Date(c.context.metrics?.periodRange?.endAt||c.officialHistory?.fetchedAt||c.context.binanceView?.closedPositions?.fetchedAt||c.history?.fetchedAt||Date.now()).getTime(),days=Number.parseInt(c.context.period,10)||Math.max(1,Math.ceil((end-Math.min(end,...c.cycles.map(x=>x.closed||end)))/86400000)+1),stats=M.summary(c.cycles,days,end);
 const {r,curve,performanceAt,winAt,winNote,periodLabel,period:window}=c.context;
 const hl=isHL(r),exchange=r._local?undefined:r.exchange;
 const drawCurve = profit => {
  profit.append(el('h3','来源盈亏曲线'));
  profitCurve(profit,curve,r.exchange);
 };
 if (!env.BooksDetailRadar) {
  const profit=el('section',undefined,'ta-analysis-section detail-performance-panel');
  statsRoot.append(profit);
  drawCurve(profit);
 } else env.BooksDetailRadar.mountPerformance(statsRoot,{
  exchange,periodLabel:periodLabel||window,metrics:w,performanceAt,capital:profile,
  curve,
  winSample:hl?{value:w.winRate,fetchedAt:winAt,label:winNote}:null,
  leverage:stats.leverageCount?{
   average:stats.averageLeverage,count:stats.leverageCount,
   fetchedAt:c.officialHistory?.fetchedAt||c.context.binanceView?.closedPositions?.fetchedAt
  }:null
 },drawCurve);
 const sampleDetail=el('details',undefined,'ta-sample-detail');
 sampleDetail.append(el('summary','已平仓样本分析'));statsRoot.append(sampleDetail);
 const samples=el('div',undefined,'ta-sample-metrics');
 for(const [label,value,caption]of [['分析仓位样本',String(stats.count),'官方已平仓 / 连续闭合样本'],['平均持仓时间',stats.averageDuration===null?'—':duration(1,stats.averageDuration+1),'按样本数量等权'],['历史样本杠杆均值',stats.averageLeverage===null?'—':fmt(stats.averageLeverage,2)+'×',stats.leverageCount+' 个有来源杠杆的样本'],['多 / 空样本',stats.longs+' / '+stats.shorts,'按已闭合仓位数量']]){const item=el('div',undefined,'ta-sample-metric');item.append(el('span',label),el('strong',value),el('small',caption));samples.append(item);}sampleDetail.append(samples);
 sampleDetail.append(note(`样本区间（按平仓时间）${shortDate(stats.start)} — ${shortDate(stats.end)} · 已返回历史中的 ${stats.count} 个样本，独立于平台收益与胜率统计。`));
 const structure=el('section',undefined,'ta-analysis-section');
 if(stats.count){distribution(structure,'方向分布',[['多仓',stats.longs,'#28a58c'],['空仓',stats.shorts,'#dc607a']],stats.count);distribution(structure,'来源盈利分布',[['盈利',stats.wins,'#28a58c'],['亏损',stats.losses,'#dc607a'],['持平',stats.breakeven,'#9ca9b6']],stats.count);structure.append(note('按每个闭合样本的来源已实现盈亏分类；各来源的费用口径不同。'));}else structure.append(note('所选区间暂无闭合样本。'));
 sampleDetail.append(structure);
 const coins=el('section',undefined,'ta-analysis-section ta-coins');coins.append(el('h3','币种盈亏汇总'),note('仅统计上方区间内的已闭合样本；盈利占比按来源盈亏大于零计数，持平计入分母。不同报价币分列，不合并金额。'));
 if(stats.bySymbol.length){const t=table(['合约','仓位样本','来源盈亏合计','盈利占比','多 / 空']);for(const row of stats.bySymbol){const tr=el('tr');cell(tr,row.symbol,'ta-contract');cell(tr,String(row.count));tone(cell(tr,signed(row.pnl)+' '+row.quote),row.pnl);cell(tr,fmt(row.winRate,1)+'%');const entries=stats.rows.filter(x=>x.symbol===row.symbol&&x.quote===row.quote);cell(tr,entries.filter(x=>x.positionSide==='long').length+' / '+entries.filter(x=>x.positionSide==='short').length);t.body.append(tr);}coins.append(t.wrap);}else coins.append(note('所选区间暂无闭合仓位，不合并未实现盈亏。'));sampleDetail.append(coins);
 const heading=el('div',undefined,'ta-section-head');heading.append(el('h3','仓位观察'),el('span','实际当前仓位以官方新鲜快照为准'));c.root.append(heading);
 if(!c.events.length)c.root.append(empty('尚无可重建的操作记录',isHL(c.context.r)?'正在读取此账户官方近期成交；读取成功后会建立样本回放。':'该来源没有可用的逐条操作。历史汇总仍可在“历史仓位”查看。'));
 else{
  const t=table(['合约 / 方向','已见操作','观测数量净变化','覆盖情况','查看']);
  for(const group of c.cycles.filter(x=>!x.official).slice(0,20)){const tr=el('tr');cell(tr,group.symbol+' · '+side(group.positionSide),'ta-contract');cell(tr,String(group.events.length));cell(tr,group.ambiguous?'记录版本待核':signed(group.observedChange,8));cell(tr,group.status);cell(tr).append(btn('查看点位',()=>jump(c,group),'ta-link'));t.body.append(tr);}if(t.body.children.length)c.root.append(t.wrap);else c.root.append(note('当前操作已关联到官方历史仓位；当前仓位未知。'));
 }
 const foot=el('div',undefined,'ta-summary-links');foot.append(btn(`历史仓位与片段 ${c.cycles.length}`,()=>c.context.activate('positions')),btn(`成交流水 ${c.events.length}`,()=>c.context.activate('orders')));c.root.append(foot);
}
function realized(c){
 const box=el('section',undefined,'ta-realized'),end=c.history?.fetchedAt||Date.now(),days=Number.parseInt(c.context.period,10)||30,report=M.realizedSummary(c.events,days,end),heading=el('div',undefined,'ta-section-head');heading.append(el('h3','已实现收益'),el('span',days+'D · 已返回的公开成交'));box.append(heading);c.root.append(box);
 if(!c.history){box.append(note(c.error?'成交读取未成功，收益未知。':'正在读取官方成交收益…'));return;}
 if(!report.groups.length){box.append(note('所选区间未返回可统计成交，收益未知；当前空仓不代表历史收益为零。'));return;}
 for(const g of report.groups){const grid=el('div',undefined,'ta-sample-metrics');for(const [label,value,n]of [['已实现盈亏 · '+g.quote,g.missingPnl?'—':signed(g.pnl,6),g.missingPnl?null:g.pnl],['手续费 · '+g.quote,fmt(g.fees,6),null],['扣手续费后 · '+g.quote,signed(g.net,6),g.net],['已返回 / 平仓成交',g.count+' / '+g.closingCount,null]]){const item=el('div',undefined,'ta-sample-metric');item.append(el('span',label),tone(el('strong',value),n));grid.append(item);}box.append(grid,note('成交 '+date(g.firstTime)+' — '+date(g.lastTime)+' · 读取 '+date(end)+' · 未含资金费；最近最多 2000 笔，不代表完整账户周期收益。'+(g.missingFees?'费用缺失或费用币不同，净额待核。':'')+(g.missingPnl?'存在缺失盈亏，合计待核。':'')));for(const [token,fee]of Object.entries(g.otherFees))box.append(note('其他费用币：'+fmt(fee,6)+' '+token+'，未换算合并。'));}
}
function distribution(target,title,rows,total){
 const group=el('div',undefined,'ta-distribution');group.append(el('h4',title));const bar=el('div',undefined,'ta-distribution-bar');bar.setAttribute('aria-label',rows.map(([name,count])=>name+' '+count+' 个').join('，'));
 for(const [name,count,color]of rows){if(count){const part=el('span');part.style.width=count/total*100+'%';part.style.background=color;bar.append(part);}}group.append(bar);
 const legend=el('div',undefined,'ta-distribution-legend');for(const [name,count,color]of rows){const item=el('span'),dot=el('i');dot.style.background=color;item.append(dot,document.createTextNode(name+' '+count+' · '+fmt(count/total*100,1)+'%'));legend.append(item);}group.append(legend);target.append(group);
}
function profitCurve(target,data,exchange){
 const points=data?.points||[],unit=data?.currency||'USD';
 const mounted=env.BooksDetailPerformanceCurve?.mount(target,points,{unit,label:'来源盈亏曲线'});
 if(!mounted){
  target.append(note(points.length===1?'仅有 1 个来源采样点。':data?.status==='restricted'?'来源未公开此周期曲线。':'暂无此周期的已核验曲线。'));
  if(points.length===1)target.append(note(date(points[0].time)+' · '+signed(points[0].value)+' '+unit+' · 北京时间'));
 }
 if(data?.lastSuccessAt)target.append(note((exchange==='Binance'?'币安原始盈亏':'永续盈亏变化，自首个采样点归零')+' · '+points.length+' 点 · 采集 '+date(data.lastSuccessAt)+'（北京）'+(data.status==='stale'?' · 历史快照':'')));
}
function duration(a,b){if(!a||!b)return '—';const m=Math.max(0,Math.round((b-a)/60000));return (m>=1440?Math.floor(m/1440)+'天 ':'')+(m>=60?Math.floor(m%1440/60)+'时 ':'')+m%60+'分';}
function positions(c){
 c.root.append(note('官方历史仓位与公开操作片段分开标注。展开查看已归档操作；回放仅使用这些操作，不补造缺失买卖点。'));
 if(!c.cycles.length){c.root.append(empty('暂无历史仓位或操作片段','数据读入后自动显示；未取得历史不代表账户没有交易。'));return;}
 const t=table(['合约','来源 / 状态','来源已实现盈亏','平仓数量','开仓均价','平仓均价','持有时长','结束 / 最近操作','操作'],true);
 for(const [i,x]of c.cycles.entries()){
  const tr=el('tr'),contract=cell(tr,undefined,'ta-contract');contract.append(el('span',side(x.positionSide),'ta-side ta-'+x.positionSide),el('strong',x.symbol));
  const coverage=cell(tr);coverage.append(el('span',x.status,'ta-tag'),el('small',x.official?'币安官方 · '+x.events.length+' 条已见操作':x.events.length+' 条操作 · 非完整仓位'));
  tone(cell(tr,signed(x.pnl)+' '+x.quote+(x.pnlEstimated?' · 估算':'')),x.pnl);cell(tr,fmt(x.quantity,8));cell(tr,fmt(x.avgEntry,8));cell(tr,fmt(x.avgExit,8));cell(tr,duration(x.opened,x.closed));cell(tr,shortDate(x.lastTime));
  const actions=cell(tr,undefined,'ta-row-actions'),replay=btn('',()=>jump(c,x),'ta-button ta-replay'),expand=btn('',()=>{const open=!detail.hidden;detail.hidden=open;expand.setAttribute('aria-expanded',String(!open));if(open)c.expanded.delete(x.id);else c.expanded.add(x.id);},'ta-button ta-expand');replay.append(icon('replay'),document.createTextNode('回放'));expand.append(icon('points'));expand.title='查看这笔仓位的已见操作';
  expand.setAttribute('aria-label','展开 '+x.symbol+' 的已见操作');expand.setAttribute('aria-expanded',String(c.expanded.has(x.id)));expand.setAttribute('aria-controls','ta-events-'+i);actions.append(replay,expand);t.appendRecord(tr);
  const detail=el('tr',undefined,'ta-expanded');detail.id='ta-events-'+i;detail.hidden=!c.expanded.has(x.id);const td=cell(detail);td.colSpan=9;td.append(note(x.coverage));orders(c,td,x.events,true);t.body.append(detail);
 }c.root.append(t.wrap);
}
function orders(c,target,events,compact=false){
 if(!compact)target.append(note('实际公开成交 / 聚合成交记录；不包含未成交挂单。来源时间与本系统首次发现时间独立展示。'));
 if(!compact&&isAoying(c.context.r)){
  const archive=el('a','按合约查公开成交归档 →','source-link');
  archive.href='exchange.html';
  target.append(archive);
 }
 if(!events.length){target.append(empty('尚未归档逐条操作','仅有开平仓汇总时可查看均价；无法回放未取得的操作。'));return;}
 const trackDisplay=!compact&&isAoying(c.context.r)&&!!aoyingDisplayAudit;
 const t=table(['来源时间（北京）','合约','动作 / 方向','买卖','成交均价','数量','来源已实现盈亏','手续费',isHL(c.context.r)?'本机首次发现':'系统首次发现',...(trackDisplay?['本机页面首次写入']:[]),'订单 ID'],true);
 const displayCells=new Map();
 for(const x of [...events].reverse()){const tr=el('tr');cell(tr,orderTime(x.time));cell(tr,x.symbol,'ta-contract');cell(tr,x.action+(x.ambiguous?' · 版本待核':''));cell(tr,x.side==='buy'?'买':'卖');cell(tr,fmt(x.price,8)+' '+x.quote);cell(tr,fmt(x.quantity,8));tone(cell(tr,signed(x.pnl)+' '+x.quote+(x.pnlEstimated?' · 估算':'')),x.pnl);cell(tr,x.fee===null?'—':fmt(x.fee,8)+' '+(x.feeToken||'来源费用币未知'));cell(tr,date(x.firstSeenAt));if(trackDisplay)displayCells.set(x.id,cell(tr,'—'));cell(tr,x.orderId==null?'来源未提供':String(x.orderId));t.appendRecord(tr);}target.append(t.wrap);
 if(trackDisplay){
  const sourceRows=c.records?.allRows||[];
  const visibleRows=sourceRows.filter(row=>displayCells.has(row.id));
  const measured=document.visibilityState==='visible'&&t.wrap.isConnected?aoyingDisplayAudit.record(visibleRows,c.records?.checkedAt):aoyingDisplayAudit.load();
  for(const [id,td] of displayCells){const sample=measured[id];if(sample){td.textContent=date(sample.pageInsertedAt);td.title=sample.kind==='initial_page_load'?'首次打开页面时已有的记录，不能视为新成交':'本页运行后写入；若页面或采集中断，不能证明连续监测';}}
  target.append(note('本机页面首次写入仅记录此浏览器打开流水时的时间；首次打开时已有的记录为基线，时间不代表成交时间，也不证明持续监测。'));
 }
}
function jump(c,x){c.selected=x.id;c.filter='all';c.pointMode='archive';c.context.activate('points');}
function timeframe(value,change){
 const input=el('select');input.setAttribute('aria-label','K 线周期');
 for(const [key,label]of Object.entries({'15m':'15 分钟','1h':'1 小时','4h':'4 小时','1d':'日线'})){const option=el('option',label);option.value=key;input.append(option);}
 input.value=value;input.onchange=()=>change(input.value);return input;
}
function marketSymbols(c){
 const r=c.context.r,venue=r.exchange;
 const allowed=({Binance:/^[A-Z0-9]{1,50}USDT$/,OKX:/^[A-Z0-9]{1,24}-[A-Z0-9]{1,12}-SWAP$/,Bitget:/^[A-Z0-9]{1,24}(?:USDT|PERP)$/,Hyperliquid:/^(?:[a-z0-9]+:)?[A-Za-z0-9._-]{1,50}$/})[venue];
 if(!allowed)return [];
 const symbols=[marketDefaults[venue],c.context.pointSymbol,...c.cycles.map(row=>row.symbol),
  ...['history','positions'].flatMap(key=>(r.activity?.[key]?.rows||[]).map(row=>row.symbol))];
 return [...new Set(symbols.filter(value=>typeof value==='string'&&allowed.test(value)))];
}
function marketPoints(c){
 const root=el('section',undefined,'ta-replay-main ta-market-panel'),tools=el('div',undefined,'ta-chart-tools');
 const venue=c.context.r.exchange,kind=venue.toLowerCase(),symbols=marketSymbols(c);
 const selected=c.marketSymbol||c.context.pointSymbol,symbol=symbols.includes(selected)?selected:marketDefaults[venue];
 const interval=c.marketInterval||'15m',seconds=({'15m':900,'1h':3600,'4h':14400,'1d':86400})[interval];
 const picker=el('select');picker.setAttribute('aria-label','行情合约');
 for(const value of symbols){const option=el('option',value);option.value=value;picker.append(option);}
 picker.value=symbol;picker.onchange=()=>{c.marketSymbol=picker.value;draw(c);};
 const frame=timeframe(interval,value=>{c.marketInterval=value;draw(c);});
 const status=note('正在读取公开 K 线…');status.classList.add('ta-market-status');status.setAttribute('role','status');
 const chart=el('div',undefined,'ta-chart');chart.hidden=true;chart.setAttribute('aria-label',symbol+' 实时 K 线');
 const refresh=btn('刷新行情',read);tools.append(picker,frame,refresh);root.append(tools,status,chart);c.root.append(root);
 const version=c.chartVersion;let pending=false,lastRead='';
 const active=()=>current===c&&version===c.chartVersion&&root.isConnected;
 async function read(){
  if(!active()||pending||document.visibilityState==='hidden')return;
  if(D.blocker(kind,true)){clearInterval(c.marketTimer);refresh.disabled=true;status.textContent='行情来源已停止 · —';return;}
  pending=true;refresh.disabled=true;
  try{
   const data=await D.recentCandles(venue,symbol,interval);
   if(!active())return;
   if(!data.bars.length){status.textContent=lastRead?'暂无新行情 · 上次 '+lastRead:'暂无公开 K 线 · —';return;}
   chart.hidden=false;
   if(c.chartView)c.chartView.updateMarket(data.bars);
   else c.chartView=env.BooksTradeChart.mount(chart,el('div'),{bars:data.bars,events:[],seconds,cycle:{symbol},name:symbol,toolbar:tools});
   lastRead=`${data.source} · 行情读取 ${date(data.fetchedAt)} · 最新 K 线 ${date(data.bars.at(-1).time*1000)}（北京）`;
   status.textContent=lastRead;
  }catch{
   if(active()){const stopped=!!D.blocker(kind,true);status.textContent=(stopped?'行情来源已停止':'行情更新失败')+(lastRead?' · 上次 '+lastRead:' · —');if(stopped)clearInterval(c.marketTimer);}
  }finally{pending=false;if(active())refresh.disabled=!!D.blocker(kind,true);}
 }
 c.marketTimer=setInterval(read,30000);read();
}
function fillsArchiveNote(c){
 const {history,account,source,unavailable}=c.pointArchive||{};
 const labels=[];
 if(history?.archiveKind==='published')labels.push('Hyperliquid 官方成交归档 · GitHub 发布 · 账户采集 '+date(history.fetchedAt)+'（北京）');
 else if(history)labels.push('本机成交归档最近采集 '+date(history.fetchedAt)+'（北京）');
 else labels.push('暂无可用的成交归档');
 if(history?.archiveKind==='published')labels.push('保留 '+history.receivedCount+' 条归档成交 · 覆盖截至 '+date(history.coveredThrough)+'（北京）');
 else if(account?.fetchedAt&&!account.rows.length)labels.push('发布归档 '+date(account.fetchedAt)+'（北京） · 当前归档未包含成交');
 if(account?.gap)labels.push('发布归档覆盖有缺口 '+date(account.gap.from)+' 至 '+date(account.gap.to)+'（北京），该时段内成交可能未归档');
 if(source?.status==='stopped')labels.push('官方归档采集已暂停（'+source.stopCode.slice(-3)+'）');
 else if(account?.errorCode)labels.push('该账户有未完成的采集检查');
 if(unavailable)labels.push('未能读取最新发布的归档');
 if(history)labels.push('点位采用来源成交时间与成交价');
 return labels.join(' · ');
}
async function loadPointArchive(c){
 if(!isHL(c.context.r)||c.pointArchiveLoading||c.paused)return;
 c.pointArchiveLoading=true;
 try{
  const next=await D.savedFills(c.context.r.accountId);
  if(current!==c||c.paused||c.context.tab!=='points'||c.pointMode!=='archive')return;
  c.pointArchive=next;
  if(next.history===c.pointHistory){
   const status=c.root.querySelector('.ta-archive-source');
   const text=fillsArchiveNote(c);
   if(status&&status.textContent!==text)status.textContent=text;
   return;
  }
  c.pointHistory=next.history;
  rebuild(c);
  if(c.filter!=='all'){
   const matches=c.cycles.filter(x=>x.symbol===c.filter);
   if(!matches.length)c.filter='all';
   else if(!matches.some(x=>x.id===c.selected))c.selected=matches[0].id;
  }
  const scroller=c.root.closest('dialog'),offset=scroller.scrollTop;
  draw(c);scroller.scrollTop=offset;
 }finally{c.pointArchiveLoading=false;}
}
function points(c){
 const archived=archiveAt(c),exchange=c.context.r.exchange,orders=exchange==='Binance';
 const hl=isHL(c.context.r);
 if(hl){const provenance=note(fillsArchiveNote(c));provenance.classList.add('ta-archive-source');provenance.setAttribute('role','status');c.root.append(provenance);}
 if(!c.cycles.length){c.root.append(hl?empty('暂无成交回放','当前归档没有可回放的永续成交。'):empty('暂无成交归档',c.context.archiveNote||'当前账户没有可回放的逐条成交记录。'));return;}
 const layout=el('div',undefined,'ta-replay-layout'),left=el('aside',undefined,'ta-cycle-list'),right=el('section',undefined,'ta-replay-main');left.setAttribute('aria-label','选择历史仓位');
 const label=el('label','合约筛选','ta-filter'),select=el('select');select.setAttribute('aria-label','按合约筛选历史仓位');
 for(const s of ['all',...new Set(c.cycles.map(x=>x.symbol))]){const option=el('option',s==='all'?'全部合约':s);option.value=s;select.append(option);}select.value=c.filter||'all';select.onchange=()=>{c.filter=select.value;const matches=c.cycles.filter(x=>c.filter==='all'||x.symbol===c.filter);if(!matches.some(x=>x.id===c.selected))c.selected=matches[0]?.id;draw(c);};label.append(select);left.append(label);
 for(const x of c.cycles.filter(x=>!c.filter||c.filter==='all'||x.symbol===c.filter)){
  const b=btn('',()=>{c.selected=x.id;draw(c);},'ta-cycle');b.setAttribute('aria-pressed',String(c.selected===x.id));b.append(el('strong',side(x.positionSide)+' '+x.symbol),el('span',x.status),el('small',shortDate(x.firstTime)+' → '+shortDate(x.lastTime)),el('small',x.events.length+' 条已见操作'));left.append(b);
 }
 const x=c.cycles.find(x=>x.id===c.selected);layout.append(left,right);c.root.append(layout);if(!x)return;
 const head=el('div',undefined,'ta-replay-title');head.append(el('h3',x.symbol+' · '+side(x.positionSide)),el('span',x.status,'ta-tag'));right.append(head);
 const info=el('div',undefined,'ta-replay-info');for(const [name,value]of [['开仓均价',fmt(x.avgEntry,8)],['平仓均价',fmt(x.avgExit,8)],['已见操作',x.events.length+' 条'],['覆盖范围',x.official?'官方仓位 · 操作有限':x.status]]){const item=el('div');item.append(el('small',name),el('strong',value));info.append(item);}right.append(info);
 const tools=el('div',undefined,'ta-chart-tools'),interval=timeframe(c.interval||'1h',value=>{c.interval=value;draw(c);});tools.append(el('span','历史 K 线与归档买卖点'),interval);right.append(tools);
 const chart=el('div',undefined,'ta-chart'),message=note('正在读取官方 K 线…');chart.setAttribute('aria-label',x.symbol+' K 线及公开操作点位');right.append(chart,message);
 if(!hl)right.append(note((orders?'币安成交归档最近采集':'本机成交归档最近采集')+' '+date(archived)+'（北京）'+(orders?' · 点位时间为订单更新时间，价格为聚合成交均价。':' · 点位采用来源成交时间与成交价。')));
 const attribution=el('p',undefined,'ta-attribution'),a=el('a','TradingView Lightweight Charts™');a.href='https://www.tradingview.com/';a.target='_blank';a.rel='noopener noreferrer';const license=el('a','Apache 2.0');license.href='../vendor/lightweight-charts-5.3.0/LICENSE';license.target='_blank';const notice=el('a','署名');notice.href='../vendor/lightweight-charts-5.3.0/NOTICE';notice.target='_blank';attribution.append(a,document.createTextNode(' · '),license,document.createTextNode(' · '),notice);right.append(attribution);
 if(!x.events.length)right.append(note('仅有仓位汇总，尚无可关联的逐条操作。'));
 else right.append(note('鼠标悬浮标记查看明细；点击可固定，手机可轻触查看。'+x.events[0].precision+'；多笔操作逐条打点，过密时保留汇总入口。'));
 const playback=el('div',undefined,'ta-playback');right.append(playback);
 const events=el('div',undefined,'ta-event-list');for(const e of x.events){const b=btn('',()=>c.focusEvent?.(e),'ta-event');b.append(el('span',e.side==='buy'?'买':'卖','ta-side '+(e.side==='buy'?'ta-long':'ta-short')),el('strong',e.action),el('span',fmt(e.price,8)+' '+e.quote),el('small',orderTime(e.time)+' · '+fmt(e.quantity,8)));events.append(b);}right.append(events);
 buildChart(c,x,chart,message,playback,tools);
}
async function buildChart(c,x,container,message,playback,toolbar){
 const version=++c.chartVersion,interval=c.interval||'1h',sec=({'15m':900,'1h':3600,'4h':14400,'1d':86400})[interval];
 const begin=Math.floor((x.firstTime-24*sec*1000)/(sec*1000))*sec*1000,end=Math.floor(Math.min(Date.now(),x.lastTime+24*sec*1000)/(sec*1000))*sec*1000,start=Math.max(begin,end-1480*sec*1000);
 try{
  const data=await D.candles(c.context.r.exchange,x.symbol,interval,Math.floor(start),Math.floor(end));
  if(current!==c||version!==c.chartVersion||!container.isConnected)return;
  if(!data.bars.length){message.textContent='官方来源未返回此区间的 K 线；保留操作记录，不绘制假行情。';return;}
  if(!env.LightweightCharts)throw Error('chart_library_unavailable');
  if(!env.BooksTradeChart)throw Error('chart_interaction_module_unavailable');
  const view=env.BooksTradeChart.mount(container,playback,{bars:data.bars,events:x.events,seconds:sec,cycle:x,name:c.context.r.name,toolbar,exactPrices:true,orderTimes:c.context.r.exchange==='Binance',onOutside:()=>{message.textContent='该操作超出本次 K 线覆盖范围；请选择更大的 K 线周期查看。';}});
  c.chartView=view;c.chart=view.chart;c.focusEvent=e=>view.focusEvent(e);
  message.textContent=`${data.source} · ${x.symbol} · ${interval} · ${data.bars.length} 根真实 K 线 · 读取 ${date(data.fetchedAt)} · 图表与操作均为北京时间`+(start>begin?' · 受单次 1500 根限制，左侧区间已裁剪':'');
 }catch(e){if(current===c&&version===c.chartVersion)message.textContent='K 线暂不可用（'+e.message+'）。已归档的操作仍可查看。';}
}
async function load(c,force=false){
 if(c.context.tab==='points'){if(c.pointMode==='archive')loadPointArchive(c);return;}
 if(c.loading)return;c.loading=true;c.error=null;const before=c.events.map(x=>x.id).join('|'),r=c.context.r;syncStatus(c);
 try{
  if(isAoying(r)){const data=await c.context.publicReader.read();if(current!==c)return;c.records=data;}
  else if(isHL(r)){const data=await D.fills(r.accountId,force);if(current!==c)return;c.history=data;}
  // Other exchanges retain their validated saved samples; no speculative requests.
 }catch(e){c.error=e.message;}
 finally{c.loading=false;if(current===c&&c.context.tab!=='points'){rebuild(c);if(!c.paused){if(before!==c.events.map(x=>x.id).join('|'))draw(c);else syncStatus(c);}}}
}
function syncStatus(c){if(c.paused)return;const s=c.root.querySelector('.ta-status'),b=c.root.querySelector('.ta-toolbar button');if(s){s.textContent=status(c);s.title=c.error||'';}if(b){b.textContent=c.loading?'更新中…':'刷新记录';b.disabled=!!c.loading;}}
function render(root,context){
 root.closest('dialog').classList.add('ta-detail');
 const key=context.r.exchange+':'+context.r.accountId;
 if(!current||current.key!==key){dispose();root.closest('dialog').classList.add('ta-detail');current={key,root,context,events:[],cycles:[],expanded:new Set(),filter:'all',selected:null,chartVersion:0,pointMode:'market'};
  current.records=isAoying(context.r)?context.publicReader?.last():null;current.history=isHL(context.r)?D.cached(context.r.accountId):null;
  if(context.tab==='points')freezePointArchive(current);
  if(isAoying(context.r)&&env.BooksAoyingHistory)current.officialHistory=env.BooksAoyingHistory;
  rebuild(current);draw(current);load(current);const owner=current;current.refreshTimer=setInterval(()=>{if(current===owner&&!owner.paused&&document.visibilityState!=='hidden'&&root.closest('dialog').open&&owner.context.tab!=='live')load(owner);},60000);return;
 }
 const changed=current.context.tab!==context.tab||current.context.period!==context.period||current.context.pointSymbol!==context.pointSymbol;
 const leavingPoints=current.context.tab==='points'&&context.tab!=='points';
 if(context.tab==='points'&&current.context.tab!=='points')freezePointArchive(current);
 if(context.pointSymbol&&context.pointSymbol!==current.context.pointSymbol)current.marketSymbol=context.pointSymbol;
 const reference=isAoying(context.r)?env.BooksAoyingHistory:null;
 const historyChanged=reference?.fetchedAt!==current.officialHistory?.fetchedAt;
 const updated=context.tab==='analysis'&&(JSON.stringify(current.context.metrics)!==JSON.stringify(context.metrics)||
  JSON.stringify(current.context.curve)!==JSON.stringify(context.curve)||JSON.stringify(current.context.profile)!==JSON.stringify(context.profile)||
  String(current.context.analysisPeriods)!==String(context.analysisPeriods)||current.context.winAt!==context.winAt);
 const pointsKey=()=>current.pointMode==='market'?marketSymbols(current).join('|'):
  [archiveAt(current),current.context.archiveNote,...current.cycles.map(x=>x.id),...current.events.map(x=>x.id)].join('|');
 const previousPoints=context.tab==='points'?pointsKey():null;
 if(context.tab!=='analysis')stopFloating(current);
 current.context=context;current.officialHistory=reference;current.root=root;current.paused=false;rebuild(current);
 const pointsChanged=context.tab==='points'&&previousPoints!==pointsKey();
 if(changed||updated||historyChanged||pointsChanged||current.needsDraw||!root.firstChild){const scroller=root.closest('dialog'),offset=scroller.scrollTop;current.needsDraw=false;draw(current);scroller.scrollTop=changed?0:offset;}
 if(leavingPoints)load(current);
}
function dispose(){if(current){current.root.closest('dialog')?.classList.remove('ta-detail');stopFloating(current);teardown(current);clearInterval(current.refreshTimer);}current=null;}
env.BooksTradeAnalysis={render,dispose,pause(){if(current){stopFloating(current);teardown(current);current.needsDraw=true;current.paused=true;current.root.classList.remove('trade-analysis');}}};
})(globalThis);
