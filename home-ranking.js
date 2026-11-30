(function (global) {
'use strict';
const PERIODS=['30D','90D','365D'];
const LABELS={'30D':'月度','90D':'季度','365D':'年度'};
const FILES={bitgetPeriods:{url:'trader/bitget/period-returns.json',limit:2097152,validate:'validateBitgetPeriods'},okxPeriods:{url:'trader/okx/period-returns.json',limit:1048576,validate:'validateOKXPeriods'},periodReturns:{url:'trader/binance/period-returns.json',limit:524288,validate:'validatePeriodReturns'},feed:{url:'trader/feed.json',limit:2097152,validate:'validateFeed'},portfolios:{url:'trader/portfolios.json',limit:4194304,validate:'validatePortfolios'},analytics:{url:'trader/analytics.json',limit:2097152,validate:'validateAnalytics'},binance:{url:'trader/binance/portfolios.json',limit:2097152,validate:'validateBinance'},reference:{url:'trader/aoying-history.js',limit:2097152,validate:'validateReference',wrapped:true}};
const SUMMARY={url:'api/home/ranking',limit:524288};
const STATIC_SUMMARY={url:'trader/home-ranking-summary.json',limit:SUMMARY.limit};
function fail(){throw Error('Invalid ranking snapshot');}
const numbers=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const dateOptions={timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false};
const shortTime=new Intl.DateTimeFormat('zh-CN',dateOptions),fullTime=new Intl.DateTimeFormat('zh-CN',{...dateOptions,year:'numeric'});
function decimal(value){return numbers.format(value);}
function amount(value){if(!Number.isFinite(value))return '—';const prefix=value>0?'+':value<0?'−':'',n=Math.abs(value);return prefix+(n>=1e8?decimal(n/1e8)+'亿':n>=1e4?decimal(n/1e4)+'万':decimal(n));}
function percent(value,signed=false){return Number.isFinite(value)?(signed&&value>0?'+':'')+decimal(value)+'%':'—';}
function time(value,full=false){if(!value||!Number.isFinite(Date.parse(value)))return '—';return (full?fullTime:shortTime).format(new Date(value));}
function day(value,year=false){return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',...(year?{year:'numeric'}:{}),month:'2-digit',day:'2-digit'}).format(new Date(value));}
function moreHref(period){if(!PERIODS.includes(period))period='30D';return 'trader/index.html?'+new URLSearchParams({period,exchange:'all',source:'public',sort:'roi',currency:'all'}).toString();}
function node(doc,tag,text,cls){const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
function title(el,text){el.setAttribute('title',text);return el;}
function metric(doc,label,value,description,cls=''){const box=node(doc,'div',undefined,'home-rank-metric');box.append(node(doc,'span',label),title(node(doc,'strong',value,cls),description));return box;}
function roiDescription(row,period){
  if(row.exchange==='Bitget')return 'Bitget 公布的近'+parseInt(period,10)+'天带单收益率。';
  if(row.exchange==='OKX')return 'OKX 公布的近'+parseInt(period,10)+'天带单收益率。';
  if(row.exchange==='Binance')return '币安公布的近'+parseInt(period,10)+'天收益率。';
  if(period==='30D')return Number.isFinite(row.roi)?'来源公布的同期收益率。':'来源未提供同期收益率，不以收益额代替。';
  const e=row.roiEvidence;
  if(Number.isFinite(row.roi)&&e)return `自算收益率 = 区间盈亏 ÷ max(100 USD，期初权益 + 区间最大累计净入金) × 100%；公开资金流水与权益逐段对账，资金基准 ${decimal(e.capitalBase)} USD。实际区间 ${time(e.startAt,true)} 至 ${time(e.endAt,true)}；流水采集 ${time(e.ledgerFetchedAt,true)}。非 TWR、非官方直接值；仅核验返回的公开流水与采样，不承诺完整账户历史。`;
  const reasons={history_unverified:'完整资金流水和周期边界尚未证实',cash_flow_adjusted_return_unavailable:'尚无可核验的资金流水和资金基准',insufficient_history:'实际历史不足所选周期',insufficient_samples:'有效权益采样不足',unpaired_samples:'权益与盈亏采样未对齐',ledger_unavailable:'公开资金流水暂不可用',ledger_incomplete:'公开资金流水尚未完整读取',unknown_ledger_event:'存在尚未支持的资金流水类型',invalid_ledger_event:'资金流水字段未通过校验',ambiguous_ledger_order:'同一时间的流水顺序无法确定',ledger_reconciliation_failed:'资金流水与权益变化未能对账',invalid_capital_basis:'资金基准无法可靠计算',invalid_portfolio:'来源历史未通过校验'};
  return `自算收益率暂不可用：${reasons[row.roiUnavailableReason]||'计算证据不足或未通过校验'}；不以收益额代替。`;
}
function renderRow(doc,row,index,period,Data){
  const el=node(doc,'article',undefined,'home-rank-row');el.setAttribute('role','listitem');el.setAttribute('data-stale',String(!!row.stale));
  const top=node(doc,'div',undefined,'home-rank-top'),identity=node(doc,'a',undefined,'home-rank-identity');
  identity.href=row.href||Data.accountHref(row.accountId,period,row.exchange,row.periodOnly);identity.setAttribute('aria-label',`查看 ${row.name} 的${LABELS[period]}详情`);
  identity.append(node(doc,'span',String(index+1),'home-rank-number'),title(node(doc,'span',row.name,'home-rank-name'),row.name));
  const headline=title(node(doc,'strong',percent(row.roi,true),row.roi<0?'home-rank-negative':'home-rank-positive'),roiDescription(row,period));
  const value=node(doc,'div',undefined,'home-rank-profit');value.append(headline);
  top.append(identity,value);
  const metrics=node(doc,'div',undefined,'home-rank-metrics');
  const platform=row.exchange==='Binance'?'币安':row.exchange||'Hyperliquid',sourcePeriod=['币安','OKX','Bitget'].includes(platform),currency=row.currency||'USD';
  if(Number.isFinite(row.pnl))metrics.append(metric(doc,'同期盈亏 · '+currency,amount(row.pnl),decimal(row.pnl)+' '+currency+' · 采集 '+time(row.performanceFetchedAt,true),row.pnl<0?'home-rank-negative':'home-rank-positive'));
  if(sourcePeriod){
    if(Number.isFinite(row.mdd))metrics.append(metric(doc,'同期最大回撤',percent(row.mdd),platform+'在所选周期公布的最大回撤。'));
    if(Number.isFinite(row.winRate))metrics.append(metric(doc,platform==='OKX'?'盈利日比例':'同期胜率',percent(row.winRate),platform==='OKX'?'OKX 在所选周期公布的盈利日占非持平日的比例。':platform+'在所选周期公布的胜率。'));
  }else{
  if(Number.isFinite(row.mdd))metrics.append(metric(doc,'采样盈亏回撤',percent(row.mdd),'基于来源盈亏及权益采样，可能超过100%；不是资金流调整净值最大回撤。采样截至 '+time(row.mddAsOf,true)+'；采集 '+time(row.mddFetchedAt,true)+'。'+(row.mddStale?' 历史采样，等待更新。':'')));
  if(Number.isFinite(row.winRate))metrics.append(metric(doc,'近期片段胜率',percent(row.winRate),`${row.winCount}个近期永续平仓片段；样本 ${time(row.winStart,true)} 至 ${time(row.winEnd,true)}；采集 ${time(row.winFetchedAt,true)}。已扣平仓手续费，未计开仓手续费及资金费；独立于所选周期，不参与排行。${row.winStale?' 历史样本，等待更新。':''}`));
  }
  const timing=row.performanceAsOf?'收益截至 '+time(row.performanceAsOf,true):'采集于 '+time(row.performanceFetchedAt,true);
  const meta=node(doc,'p',platform+' · '+timing+(row.performanceStale?' · 历史快照':''),'home-rank-timing');
  title(meta,sourcePeriod?platform+'周期统计 · '+(row.performanceAsOf?'来源标注截止时间。':'来源未标明统计截止时刻。'):(row.startAt&&row.endAt?'实际采样区间 '+time(row.startAt,true)+' 至 '+time(row.endAt,true)+'；':'')+'收益采集 '+time(row.performanceFetchedAt,true)+'；持仓核验 '+time(row.positionCheckedAt,true)+'。');
  if(row.evidencePath){
    const proof=node(doc,'a','收益凭证','home-rank-evidence');
    proof.href='trader/'+row.evidencePath;proof.setAttribute('target','_blank');proof.setAttribute('rel','noopener');
    meta.append(node(doc,'span',' · '),proof);
  }
  el.append(top);if(metrics.children.length)el.append(metrics);el.append(meta);return el;
}
function render(doc,view,period,Data,pending=false){
  const root=doc.getElementById('home-trader-ranking'),list=doc.getElementById('home-ranking-list'),status=doc.getElementById('home-ranking-status'),note=doc.getElementById('home-ranking-note'),more=doc.getElementById('home-ranking-more');
  const short=doc.getElementById('home-ranking-short'),summary=short?.querySelector('summary'),body=short?.querySelector('[data-short-rows]');
  const focused=doc.activeElement,focusedHref=focused?.href;
  const focusInList=list.contains(focused)&&focused!==list,focusInShort=short?.contains(focused);
  const scrollTop=list.getAttribute('data-period')===period ? list.scrollTop : 0;
  const shortScrollTop=short?.getAttribute('data-period')===period ? body.scrollTop : 0;
  list.setAttribute('data-period',period);
  list.tabIndex=view?.rows.length>3 ? 0 : -1;
  root.setAttribute('aria-busy',String(pending));list.setAttribute('aria-busy',String(pending));root.setAttribute('data-stale',String(!!view?.stale));
  let activePeriodButton;
  for(const button of root.querySelectorAll('[data-ranking-period]')){
    const active=button.getAttribute('data-ranking-period')===period;
    button.setAttribute('aria-pressed',String(active));
    if(active)activePeriodButton=button;
  }
  more.href=moreHref(period);more.textContent='查看'+LABELS[period]+'榜单 ↗';
  status.hidden=false;note.hidden=!view?.rows.length;
  list.replaceChildren();
  if(short){
    short.hidden=!view?.short?.length;
    if(short.getAttribute('data-period')!==period){short.open=false;short.setAttribute('data-period',period);}
    body.replaceChildren();
    if(!short.hidden){
      summary.textContent='未满 '+parseInt(period,10)+' 天 · '+view.short.length+' 个账户';
      for(const row of view.short){
        const entry=node(doc,'p',undefined,'home-rank-short-row'),link=node(doc,'a',row.name);
        link.href=row.href||Data.accountHref(row.accountId,period,row.exchange,row.periodOnly);
        entry.append(link,node(doc,'span',' · 已带单 '+row.accountAgeDays+' 天 · 官方窗口 '+percent(row.roi,true)));
        if(row.evidencePath){
          const proof=node(doc,'a','收益凭证','home-rank-evidence');proof.href='trader/'+row.evidencePath;proof.target='_blank';proof.rel='noopener';
          entry.append(node(doc,'span',' · '),proof);
        }
        body.append(entry);
      }
    }
    body.scrollTop=shortScrollTop;
  }
  if(!view){
    list.append(node(doc,'p',pending?'正在读取榜单…':'暂未取得可用榜单','home-rank-empty'));
    status.textContent=pending?'正在读取广场快照…':'榜单暂不可用';
    note.textContent='与带单员广场共用公开数据快照。';
  }else{
    if(view.rows.length){view.rows.forEach((row,index)=>list.append(renderRow(doc,row,index,period,Data)));}
    else list.append(node(doc,'p',pending?'正在读取当前周期数据…':'该周期缺少可核验的收益率，暂无排名。','home-rank-empty'));
    const sample=view.eligibleCount===1?'仅 1 个账户有同期收益率':view.rows.length>3?view.eligibleCount+' 个账户按收益率排序':view.rows.length?'收益率前 '+view.rows.length+' 名 · '+view.eligibleCount+' 个账户可比较':'当前周期暂无符合条件排名';
    status.textContent=(view.stale?'历史快照 · ':'')+'近 '+parseInt(period,10)+' 天 · '+sample;
    note.textContent=[view.scope,view.note].filter(Boolean).join(' · ');
  }
  list.scrollTop=scrollTop;
  if(focusInList||focusInShort){
    const links=focusInList?list:short.open&&!short.hidden?body:null;
    const replacement=focusedHref&&links&&[...links.querySelectorAll('a')].find(link=>link.href===focusedHref);
    if(replacement)replacement.focus({preventScroll:focusInList});
    else if(focusInShort&&!short.hidden)summary.focus();
    else activePeriodButton?.focus();
  }
}
function stamp(value){const parsed=Date.parse(value||'');return Number.isFinite(parsed)?parsed:null;}
function rejectOlder(kind,next,before){
  if(!before)return;
  const compare=(a,b)=>{const newer=stamp(a),older=stamp(b);if(older!==null&&(newer===null||newer<older))fail();};
  if(kind==='feed'){
    compare(next.source?.fetchedAt,before.source?.fetchedAt);compare(next.source?.snapshotAt,before.source?.snapshotAt);compare(next.source?.positionVerification?.completedAt,before.source?.positionVerification?.completedAt);
    const old=new Map((before.traders||[]).map(row=>[row.accountId,row]));
    for(const row of next.traders||[]){const previous=old.get(row.accountId);if(previous)compare(row.positionCheck?.checkedAt,previous.positionCheck?.checkedAt);}
  }else{
    if(kind==='reference'){
      compare(next.latestPublicFetchAt||next.fetchedAt,before.latestPublicFetchAt||before.fetchedAt);
      for(const p of PERIODS){
        const incoming=p==='30D'?next.performance:next.performanceByPeriod?.[p];
        const prior=p==='30D'?before.performance:before.performanceByPeriod?.[p];
        if(incoming?.fetchedAt&&prior?.fetchedAt)compare(incoming.fetchedAt,prior.fetchedAt);
      }
      return;
    }
    compare(next.generatedAt,before.generatedAt);
    if(kind==='bitgetPeriods'){
      const older=new Map(before.accounts.map(row=>[row.portfolioId,row.performance]));
      for(const item of next.accounts){
        const prior=older.get(item.portfolioId);
        for(const [period,capture] of Object.entries(item.performance))compare(capture.lastSuccessAt,prior?.[period]?.lastSuccessAt);
      }
      return;
    }
    if(kind==='periodReturns'||kind==='okxPeriods'){
      const key=kind==='periodReturns'?'portfolioId':'uniqueCode';
      const older=new Map(before.accounts.map(row=>[row[key],row]));
      for(const item of next.accounts){
        const prior=older.get(item[key])?.performance,current=item.performance.byPeriod||item.performance;
        for(const [p,w] of Object.entries(prior?.byPeriod||prior||{}))compare(current[p]?.lastSuccessAt,w.lastSuccessAt);
      }
      return;
    }
    if(kind==='binance'){
      for(const item of next.portfolios){
        const old=before.portfolios.find(feed=>feed.portfolioId===item.portfolioId);
        if(item.profile.visibility!=='public'||item.source.status==='restricted'||item.source.errorCode==='restricted')continue;
        for(const p of PERIODS){
          const prior=old?.performance?.byPeriod?.[p],incoming=item.performance?.byPeriod?.[p];
          if(prior?.lastSuccessAt)compare(incoming?.lastSuccessAt,prior.lastSuccessAt);
        }
      }
      return;
    }
    for(const [address,row]of Object.entries(next.accounts||{})){const old=before.accounts?.[address];if(old?.fetchedAt)compare(row.fetchedAt,old.fetchedAt);}
  }
}
function decodeSnapshot(body,spec){
  if(spec.wrapped){
    // The existing collector publishes a single JS assignment. Read its JSON as data only.
    const match=/^\s*(?:\/\*[\s\S]*?\*\/\s*)?globalThis\.BooksAoyingHistory\s*=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(body);
    if(!match)fail();
    body=match[1];
  }
  return JSON.parse(body);
}
async function readJSON(fetcher,spec){
  if(spec!==SUMMARY&&spec!==STATIC_SUMMARY&&!Object.values(FILES).includes(spec))fail();
  const expected=global.location?new URL(spec.url,global.location.href):null;
  if(expected&&expected.origin!==global.location.origin)fail();
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
    const response=await fetcher(spec.url,{cache:'no-cache',credentials:'omit',redirect:'error',signal:controller.signal});
    if(response.redirected||expected&&response.url&&response.url!==expected.href)fail();
    if(response.status===404&&(spec===SUMMARY||spec===STATIC_SUMMARY))return null;
    const contentType=response.headers.get('content-type')||'';
    // The VPS serves these fixed JSON snapshots as octet-stream. Their UTF-8,
    // size, JSON schema and rollback checks still apply; JS is never executed.
    const appropriateType=spec.wrapped?/^(?:application|text)\/(?:x-)?javascript(?:\s*;|$)/i.test(contentType):/^application\/(?:(?:[\w.+-]*\+)?json|octet-stream)(?:\s*;|$)/i.test(contentType);
    if(!response.ok||!appropriateType||!response.body||Number(response.headers.get('content-length'))>spec.limit)fail();
    const reader=response.body.getReader(),chunks=[];let bytes=0;
    for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>spec.limit){await reader.cancel();fail();}chunks.push(value);}
    const payload=new Uint8Array(bytes);let offset=0;
    for(const chunk of chunks){payload.set(chunk,offset);offset+=chunk.byteLength;}
    return decodeSnapshot(new TextDecoder('utf-8',{fatal:true}).decode(payload),spec);
  }finally{clearTimeout(timer);}
}
function validateSummary(summary){
  if(summary?.schema!=='books.home.ranking.v1'||stamp(summary.checkedAt)===null)fail();
  for(const period of PERIODS){
    const view=summary.periods?.[period];
    if(view?.period!==period||!Array.isArray(view.rows)||!Array.isArray(view.short)||view.eligibleCount!==view.rows.length)fail();
    for(const row of [...view.rows,...view.short]){
      if(typeof row.name!=='string'||!Number.isFinite(row.roi)||typeof row.href!=='string'||!/^trader\/index\.html\?[a-zA-Z0-9%&=+._-]+$/.test(row.href))fail();
      if(row.evidencePath&&!/^(?:binance|okx|bitget)\/evidence\/[a-zA-Z0-9_/.-]+\.json$/.test(row.evidencePath))fail();
      if(row.evidencePath?.split('/').some(part=>part==='..'||part==='.'))fail();
    }
  }
  return summary;
}
function readSummary(fetcher){
  return readJSON(fetcher,SUMMARY).then(async summary=>{
    if(summary)return validateSummary(summary);
    const saved=validateSummary(await readJSON(fetcher,STATIC_SUMMARY));
    return {...saved,staticSnapshot:true};
  });
}
function selectedPeriod(location){
  const value=new URLSearchParams(location?.search).get('rankingPeriod');
  return PERIODS.includes(value)?value:'30D';
}
function mount(doc,options={}){
  const root=doc.getElementById('home-trader-ranking');if(!root)return null;
  for(const id of ['home-ranking-list','home-ranking-status','home-ranking-note','home-ranking-more'])if(!doc.getElementById(id))return null;
  const fetcher=options.fetch||global.fetch.bind(global),browser=doc.defaultView||global;
  const desktop=doc.defaultView?.matchMedia?.('(min-width:1141px)');
  const radar=doc.getElementById('market-radar');
  function measureRadar(){
    if(desktop?.matches && radar)root.style.setProperty('--ranking-radar-height',radar.getBoundingClientRect().height+'px');
  }
  const observer=radar && doc.defaultView?.ResizeObserver ? new doc.defaultView.ResizeObserver(measureRadar) : null;
  observer?.observe(radar);
  measureRadar();
  let period=selectedPeriod(browser.location),inflight=null,destroyed=false,pending=true,summary,fetchFailed=false;
  const refreshEvery=60_000, now=options.now||Date.now;
  let lastRefresh=-Infinity, nearViewport=!browser.IntersectionObserver;
  function view(){
    const value=summary?.periods[period];if(!value)return null;
    const visible=desktop?.matches?value.rows:value.rows.slice(0,3);
    const rows=fetchFailed||summary.staticSnapshot?visible.map(row=>({...row,stale:true,performanceStale:true})):visible;
    return {...value,rows,stale:rows.some(row=>row.stale)};
  }
  function draw(){if(!destroyed)render(doc,view(),period,null,pending);}
  function onLayout(){measureRadar();draw();}
  desktop?.addEventListener('change',onLayout);
  async function revalidate(){
    pending=true;if(!summary)draw();
    try{
      const next=await readSummary(fetcher);
      if(summary&&stamp(next.checkedAt)<stamp(summary.checkedAt))fail();
      if(destroyed)return;
      summary=next;fetchFailed=false;
    }catch{fetchFailed=true;}
    finally{pending=false;draw();}
  }
  function refresh(){
    if(destroyed)return Promise.resolve();if(inflight)return inflight;
    lastRefresh=now();inflight=revalidate().finally(()=>{inflight=null;});return inflight;
  }
  const buttons=[...root.querySelectorAll('[data-ranking-period]')],listeners=[];
  for(const button of buttons){const select=()=>{
    const next=button.getAttribute('data-ranking-period');if(!PERIODS.includes(next)||next===period)return;
    period=next;
    if(browser.location?.href&&browser.history?.replaceState){
      const url=new URL(browser.location.href);url.searchParams.set('rankingPeriod',next);browser.history.replaceState(browser.history.state,'',url);
    }
    draw();
  };button.addEventListener('click',select);listeners.push([button,select]);}
  const onHistory=()=>{period=selectedPeriod(browser.location);draw();};
  browser.addEventListener?.('popstate',onHistory);
  function refreshVisible(){
    if(nearViewport&&doc.visibilityState==='visible'&&now()-lastRefresh>=refreshEvery)return refresh();
  }
  const viewport=browser.IntersectionObserver?new browser.IntersectionObserver(entries=>{
    nearViewport=entries.at(-1)?.isIntersecting??nearViewport;
    refreshVisible();
  },{rootMargin:'160px 0px'}):null;
  viewport?.observe(root);
  doc.addEventListener('visibilitychange',refreshVisible);
  const timer=setInterval(refreshVisible,refreshEvery);
  refreshVisible();return {refresh,render:draw,getPeriod:()=>period,getView:view,destroy(){destroyed=true;clearInterval(timer);observer?.disconnect();viewport?.disconnect();desktop?.removeEventListener('change',onLayout);doc.removeEventListener?.('visibilitychange',refreshVisible);browser.removeEventListener?.('popstate',onHistory);for(const[button,listener]of listeners)button.removeEventListener?.('click',listener);}};
}
const api={PERIODS,FILES,SUMMARY,STATIC_SUMMARY,amount,percent,time,moreHref,renderRow,render,rejectOlder,decodeSnapshot,readJSON,validateSummary,mount};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
if(global.document)mount(global.document);
})(typeof window!=='undefined'?window:globalThis);
