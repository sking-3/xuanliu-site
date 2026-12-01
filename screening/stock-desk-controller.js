'use strict';
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else{root.BooksStockDesk=api;if(root.document)root.BooksStockDeskApp=api.mount(root.document);}
})(globalThis,()=>{
 const schema='books.a-share.desk.v1',reportSchema='books.a-share.opportunity-workbench.v1',version='books.a-share.opportunity-tracking.2026-11-25.v1';
 const phases=['close','a14'],states={near_B:'接近 B 突破位',triggered_B:'收盘条件已触发',watch:'观察',expired:'已过期'};
 const breakthroughLabel='B 突破观察价',invalidationLabel='S 失效参考位';
 const phaseLabels={close:'收盘',a14:'14:00'},strategies=['all','trend','short-term','institution','t-plan'];
 const pageSizes={candidates:12,tracking:30};
 const calendar=typeof module==='object'&&module.exports?require('../market-calendar.js'):globalThis.BooksMarketCalendar;
 const progressView=typeof module==='object'&&module.exports?require('./stock-desk-progress.js'):globalThis.BooksStockDeskProgress;
 const tableView=typeof module==='object'&&module.exports?require('./stock-desk-table.js'):globalThis.BooksStockDeskTable;
 const filterView=typeof module==='object'&&module.exports?require('./stock-desk-filters.js'):globalThis.BooksStockDeskFilters;
 const sortKeys=['priority','distance','amount','change','state'];
 const liveLabels={waiting:'等待首轮行情',ready:'已更新',partial:'部分股票缺报价',unavailable:'读取失败',restricted:'来源暂停',closed:'非交易时段',reserved:'14:00 复核进行中',stale:'报价已陈旧'};
 const contextKinds=['trend-pullback','trend-continuation','range-support','support-reclaim'];
 const eventKinds={repurchase:'回购',shareholder_increase:'股东增持',shareholder_decrease:'股东减持',research_visit:'机构调研'};
 const finite=Number.isFinite,time=value=>typeof value==='string'&&finite(Date.parse(value));
 const count=value=>Number.isInteger(value)&&value>=0;
 const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&time(value+'T00:00:00Z')&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
 const binding=(a,b)=>['generation','sourceId','day','asOf'].every(key=>a[key]===b[key]);
 const observationKeys=[['observationDay','day'],['observationGeneration','generation'],['observationAsOf','asOf']];
 const hasObservationBinding=report=>observationKeys.some(([key])=>report?.[key]!=null);
 const formatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const clockFormatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const stamp=value=>time(value)?formatter.format(new Date(value))+' 北京':'未提供';
 const number=value=>finite(value)?value.toLocaleString('zh-CN',{maximumFractionDigits:4}):'—';
 const percent=value=>finite(value)?(value>0?'+':'')+value.toLocaleString('zh-CN',{maximumFractionDigits:2})+'%':'—';
 const amountText=value=>!finite(value)?'—':value>=10000?number(value/10000)+' 亿':number(value)+' 万';
 const liveQuoteText=quote=>'盘中价 '+number(quote.price)+' · 涨幅 '+percent(quote.changePercent)+' · 成交额 '+amountText(quote.amountWan)+' · 行情 '+stamp(quote.sourceAt);
 const activeAt=(row,now)=>row.active!==false&&row.displayState!=='expired'&&Date.parse(row.activeUntil)>now;
 const conditionLabel=row=>row.state==='triggered_B'&&row.phase==='a14'?'价格已越过 B':states[row.state];
 const stateLabel=row=>conditionLabel(row)+(row.qualified?' · 验证通过':row.state==='watch'?'':' · 未验证');
 function datedState(row){
  const label=row.familyId==='close-limitup-watch'||row.research?.plan?.modelState==='limit_up_next_session_recheck'?'收盘近涨停（次日待核验）':row.state==='watch'?(finite(row.reference.trigger)?'尚未突破':'条件观察'):conditionLabel(row);
  return '截至'+row.day+' '+phaseLabels[row.phase]+'：'+label+(row.qualified?' · 验证通过':row.state==='watch'?'':' · 未通过验证');
 }
 function referenceText(row){
  const values=['参考价 '+number(row.reference.close)];
  if(finite(row.reference.trigger))values.push(breakthroughLabel+' > '+number(row.reference.trigger));
  if(finite(row.reference.invalidation))values.push(invalidationLabel+' < '+number(row.reference.invalidation));
  return values.join(' · ');
 }
 function positionText(row){
  const position=row.research?.position;if(!position)return '个股位置：本时点资料暂缺';
  const values=[],metrics=position.metrics||{},strength=position.strength||{},limit=position.limitUp||{};
  if(finite(strength.return20Percentile))values.push('20日强于 '+number(strength.return20Percentile)+'%（'+number(strength.return20Denominator)+'只）');
  if(finite(metrics.rangePosition60Percent))values.push('60日区间位置 '+number(metrics.rangePosition60Percent)+'%');
  const bands={low:'低位',middle:'中位',mid:'中位',high:'高位',lower:'低位',upper:'高位'};
  if(bands[row.research.analogue?.positionBand])values.push(bands[row.research.analogue.positionBand]);
  if(finite(metrics.return5))values.push('5日 '+percent(metrics.return5));
  if(finite(metrics.ma20Deviation))values.push('距MA20 '+percent(metrics.ma20Deviation));
  if(limit.status==='ready'&&limit.atLimit===true&&Number.isInteger(limit.consecutiveCount))values.push('连续近涨停 '+limit.consecutiveCount+'日'+(limit.onePrice?'（一字价）':''));
  else if(limit.status==='unknown')values.push('近涨停连数未核验');
  return values.length?values.join(' · '):'个股位置：本时点资料暂缺';
 }
 function marketPositionText(report){
  const position=report?.marketContext?.position;if(!position)return '市场位置：本时点资料暂缺';
  const labels={bullish_trend:'上行',bearish_trend:'下行',mixed_or_range:'震荡',unknown:'资料不足'},breadth=position.breadth||{},values=['沪深300 '+(labels[position.benchmark?.regime]||'资料不足')];
  if(Number.isInteger(breadth.validPairs)&&breadth.validPairs>0)values.push('主板 涨'+number(breadth.advancers)+' / 跌'+number(breadth.decliners)+' / 平'+number(breadth.flat)+'（可比'+number(breadth.validPairs)+'只）');
  if(Number.isInteger(breadth.ma20Denominator)&&breadth.ma20Denominator>0)values.push('MA20上方 '+number(breadth.aboveMa20Count)+'/'+number(breadth.ma20Denominator)+'（'+number(breadth.aboveMa20Percent)+'%）');
  if(Number.isInteger(position.limitUpLike?.count))values.push('收盘近涨停 '+number(position.limitUpLike.count)+'只');
  if(position.coverage)values.push('覆盖 '+number(position.coverage.ready)+'/'+number(position.coverage.total));
  return values.join(' · ');
 }
 function validateResearch(row){
  const plan=row.research?.plan;
  if(plan){
   const zone=value=>value===null||value&&finite(value.low)&&finite(value.high)&&value.low>0&&value.high>=value.low;
   if(!contextKinds.includes(plan.kind)||typeof plan.label!=='string'||plan.signalDay!==row.day||!['next_session_watch','existing_position_T_watch','countertrend_watch','limit_up_next_session_recheck'].includes(plan.modelState)||!zone(plan.buyZone)||!zone(plan.reduceZone)||['trigger','invalidation'].some(key=>plan[key]!==null&&(!finite(plan[key])||plan[key]<=0))||typeof plan.holdingRequired!=='boolean'||plan.qualified!==false||plan.actualFillVerified!==false||!Array.isArray(plan.reason)||plan.reason.some(value=>typeof value!=='string'))throw Error('条件计划的日期、价位或观察资格不完整，保留上次结果。');
  }
  const analogue=row.research?.analogue;if(!analogue)return;
  if(analogue.method!=='historical_close_path_not_forecast_or_trade_return'||!analogue.horizons||typeof analogue.horizons!=='object')throw Error('同类历史路径口径不完整，保留上次结果。');
  for(const stats of [...Object.values(analogue.horizons),analogue.path].filter(Boolean)){
   if(['sampleCount','stockCount','signalDayCount'].some(key=>!Number.isInteger(stats[key])||stats[key]<0)||typeof stats.adequate!=='boolean'||!Array.isArray(stats.reasons))throw Error('同类历史样本数不完整，保留上次结果。');
   for(const key of ['medianReturnPercent','meanReturnPercent','positiveRate','meanDrawdownPercent','worstDrawdownPercent'])if(stats[key]!==undefined&&stats[key]!==null&&!finite(stats[key]))throw Error('同类历史收益或回撤不是有效数值，保留上次结果。');
  }
  if(analogue.path)for(const key of ['median','p25','p75']){const values=analogue.path[key];if(values!==null&&(!Array.isArray(values)||values.length!==16||values.some(value=>value!==null&&!finite(value))))throw Error('同类历史路径必须对应完整的15个后续交易日，保留上次结果。');}
 }
 function validateChart(path,row,window){
  if(typeof path!=='string'||!path.startsWith('/api/a-share-daily/'))return false;
  const url=new URL(path,'https://books.invalid');
  if(url.origin!=='https://books.invalid'||url.hash||!day(row.day)||row.anchorDay!==row.day)return false;
  const matchesRoute=(route,query)=>{
   const entries=Object.entries({...query,code:row.code,window:String(window)});
   return url.pathname==='/api/a-share-daily/'+route&&[...url.searchParams.keys()].length===entries.length&&entries.every(([key,value])=>url.searchParams.get(key)===value);
  };
  if(row.phase==='a14')return row.familyId==='entry-confirmation-16'&&matchesRoute('a14-chart',{day:row.day});
  const generation=row.generation;
  if(row.familyId==='daily-setup-watch'){
   const kind=row.research?.plan?.kind;
   return row.qualified===false&&['watch','near_B'].includes(row.state)&&contextKinds.includes(kind)&&row.ruleIds.length===1&&row.ruleIds[0]===kind&&row.setupId===kind+':'+row.day&&matchesRoute('context-chart',{generation,kind});
  }
  if(['close-limitup-watch','institution-disclosure-watch'].includes(row.familyId))return row.state==='watch'&&row.qualified===false&&row.reference.trigger===null&&row.reference.invalidation===null&&matchesRoute('workbench-chart',{generation});
  if(row.familyId==='viprasol-original-long-next-open-13')return row.state==='triggered_B'&&/^[a-z0-9-]+$/.test(row.setupId)&&row.ruleIds.length===1&&row.ruleIds[0]===row.setupId&&matchesRoute('viprasol-current-chart',{generation,rule:row.setupId});
  const setup=row.setupId.slice(row.code.length+1);
  return row.familyId==='key-k-entry-16'&&row.setupId===row.code+':'+setup&&day(setup)&&setup<row.day&&matchesRoute('entry-current-chart',{generation,setup});
 }
 function validateObservation(value,horizon,report,firstSeenAt,reportPhase){
  if(!value||value.horizon!==horizon||!['pending','ready','unavailable','not_observable'].includes(value.status)||!time(value.checkedAt)||typeof value.reason!=='string'||value.targetDay!==null&&!day(value.targetDay)||value.status==='ready'&&(!finite(value.returnPercent)||!day(value.targetDay))||value.status!=='ready'&&value.returnPercent!==null)throw Error('后续观察记录不完整，保留上次结果。');
  const observedDay=reportPhase==='a14'&&report.observationDay?report.observationDay:report.day;
  if(value.status==='ready'&&value.targetDay>observedDay)throw Error('后续观察尚未满交易日，不能显示收益。');
  if(value.status==='ready'&&reportPhase==='a14'&&(!day(report.observationDay)||typeof report.observationGeneration!=='string'||!report.observationGeneration||!time(report.observationAsOf)||typeof value.generation!=='string'||!value.generation||value.sourceId!==report.historySourceId||!time(value.asOf)||!time(value.sourceFetchedAt)||Date.parse(value.asOf)>Date.parse(report.observationAsOf)||Date.parse(value.asOf)<Date.parse(value.targetDay+'T15:00:00+08:00')||Date.parse(value.sourceFetchedAt)<Date.parse(value.asOf)||Date.parse(value.checkedAt)<Date.parse(value.sourceFetchedAt)))throw Error('14:00后续观察的独立日线来源或时点不一致。');
  if(value.status==='ready'&&time(firstSeenAt)&&Date.parse(value.targetDay+'T15:00:00+08:00')<=Date.parse(firstSeenAt))throw Error('后续观察早于首次发现，不能显示为入选后收益。');
 }
 function validateRow(row,report,phase,current=true,reportPhase=phase){
  if(typeof row?.id!=='string'||!row.id||!/^\d{6}\.(SH|SZ)$/.test(row.code)||typeof row.name!=='string'||row.phase!==phase||!Object.hasOwn(states,row.state)||row.state==='expired'||typeof row.qualified!=='boolean'||!day(row.anchorDay)||!Array.isArray(row.ruleIds)||!row.ruleIds.length||row.ruleIds.some(id=>typeof id!=='string')||typeof row.familyId!=='string'||typeof row.ruleVersion!=='string'||typeof row.setupId!=='string'||current&&!time(row.firstSeenAt)||!['asOf','sourceFetchedAt','actualDiscoveryAt','conditionKnownAfter','activeUntil'].every(key=>time(row[key]))||!finite(row.reference?.close)||row.reference.close<=0||['trigger','invalidation'].some(key=>row.reference[key]!==null&&!finite(row.reference[key]))||!Array.isArray(row.reasons)||row.reasons.some(reason=>typeof reason!=='string'))throw Error('候选身份、来源时点或条件不完整，保留上次结果。');
  validateResearch(row);
  if(current&&phase==='close'&&!binding(row,report))throw Error('候选与选股批次不一致，保留上次结果。');
  if(current&&phase==='a14'){
   const source=Date.parse(row.asOf),quoted=Date.parse(row.quoteSourceAt),received=Date.parse(row.receivedAt),from=Date.parse(row.day+'T14:00:00+08:00'),until=Date.parse(row.day+'T14:10:00+08:00');
   if(!['generation','sourceId','day','historyGeneration','historySourceId'].every(key=>row[key]===report[key])||typeof report.historyGeneration!=='string'||!report.historyGeneration||!finite(quoted)||!finite(received)||quoted!==source||row.receivedAt!==row.sourceFetchedAt||source<Date.parse(report.asOf)||quoted<from||quoted>until||received<quoted||received>until||received-quoted>120000||received>Date.parse(report.computedAt)||row.qualified!==false)throw Error('14:00报价时段、读取时间或日线依据不一致，保留上次结果。');
  }
  for(const window of [60,120])if(row.chartUrls?.[window]&&!validateChart(row.chartUrls[window],row,window))throw Error('日K不属于当前候选条件，保留上次结果。');
  for(const value of row.research?.regimePreference||[]){
   if(!row.ruleIds.includes(value.patternId)||typeof value.label!=='string'||!['bull','bear','sideways'].includes(value.regime)||value.eligibleForSelection!==false||typeof value.adequate!=='boolean'||['sampleCount','stockCount','signalDayCount'].some(key=>!Number.isInteger(value[key])||value[key]<0)||['meanReturnPercent','worstDrawdownPercent'].some(key=>value[key]!==null&&!finite(value[key]))||current&&(report.marketContext?.preferences?.horizon!==3||report.marketContext.preferences.regime!==value.regime))throw Error('同市场状态的3日观察样本或口径不一致。');
  }
  for(const [key,value]of Object.entries(row.observations||{})){if(![1,2,3].includes(Number(key)))throw Error('后续观察周期不符。');validateObservation(value,Number(key),report,row.firstSeenAt,reportPhase);}
 }
 function validateReport(report,phase,previous,allowUnprojected=false){
  if(report?.schema!==reportSchema||report.version!==version||report.completed!==true||report.datasetBound!==true||typeof report.generation!=='string'||!report.generation||typeof report.sourceId!=='string'||!report.sourceId||!day(report.day)||!time(report.asOf)||!time(report.computedAt)||!Array.isArray(report.current)||!Array.isArray(report.tracks))throw Error('选股批次尚未完整，保留上次结果。');
  if(previous&&(report.day<previous.day||Date.parse(report.asOf)<Date.parse(previous.asOf)||Date.parse(report.computedAt)<Date.parse(previous.computedAt)))throw Error(phaseLabels[phase]+'数据时间回退，保留上次结果。');
  if(phase==='a14'&&previous?.observationDay&&(!allowUnprojected||hasObservationBinding(report))&&(!day(report.observationDay)||report.observationDay<previous.observationDay||!time(report.observationAsOf)||Date.parse(report.observationAsOf)<Date.parse(previous.observationAsOf)))throw Error('14:00后续观察截止时间回退，保留上次结果。');
  if(phase==='a14'&&report.missing!==undefined&&(!Array.isArray(report.missing)||report.missing.some(item=>typeof item?.reason!=='string'||!item.reason.trim()||item.code!==undefined&&!/^\d{6}\.(SH|SZ)$/.test(item.code)||item.retryable!==undefined&&typeof item.retryable!=='boolean')))throw Error('14:00复核明细不完整，保留上次结果。');
  const ids=new Set();for(const row of report.current){validateRow(row,report,phase);if(ids.has(row.id))throw Error('候选记录重复。');ids.add(row.id);}
  const tracks=new Set();for(const track of report.tracks){
   if(!phases.includes(track.original?.phase)||phase==='a14'&&track.original.phase!=='a14')throw Error('跟踪记录时点不一致。');
   validateRow(track.original,report,track.original.phase,false,phase);
   if(track.id!==track.original.id||tracks.has(track.id)||!time(track.firstSeenAt)||!track.observations)throw Error('跟踪记录身份不一致。');
   for(const [key,value]of Object.entries(track.observations)){if(![1,2,3].includes(Number(key)))throw Error('跟踪周期不符。');validateObservation(value,Number(key),report,track.firstSeenAt,phase);}
   tracks.add(track.id);
  }
  return report;
 }
 function validate(value,previous={}){
  if(value?.schema!==schema||!value.institutions||typeof value.institutions.status!=='string'||!value.institutions.byCode||typeof value.institutions.byCode!=='object'||Array.isArray(value.institutions.byCode))throw Error('选股工作台响应不完整，保留上次结果。');
  for(const phase of phases){const slot=value[phase];if(!slot||!(phase==='close'?['ready','unavailable']:['ready','unavailable','held','not_collected']).includes(slot.status)||slot.status==='ready'&&!slot.data||slot.data===undefined)throw Error('选股时点状态不完整，保留上次结果。');if(slot.data)validateReport(slot.data,phase,previous[phase],value.close.data===null);}
  if(hasObservationBinding(value.a14.data)&&(!value.close.data||!observationKeys.every(([key,source])=>value.a14.data[key]===value.close.data[source])))throw Error('14:00后续观察与独立收盘批次不一致。');
  for(const [code,events]of Object.entries(value.institutions.byCode)){
   if(!/^\d{6}\.(SH|SZ)$/.test(code)||!Array.isArray(events))throw Error('机构披露记录不完整。');
   for(const event of events){
    const precision=event?.precision==='day'&&event.publishedAt===null||event?.precision==='minute'&&time(event.publishedAt);
    if(typeof event?.id!=='string'||event.code!==code||typeof event.title!=='string'||!event.title||typeof event.url!=='string'||!/^https?:\/\//.test(event.url)||!day(event.sourceDate)||!precision||!time(event.firstSeenAt)||!['research_visit','shareholder_increase','investment_fund_partnership','shareholder_decrease','fund_holding','shareholder_holding','repurchase','employee_share_plan','other'].includes(event.kind)||typeof event.summary!=='string')throw Error('机构披露日期、类型或原始出处不完整。');
   }
  }
  return value;
 }
 const eventsFor=(institutions,code)=>institutions?.byCode?.[code]||[];
 const institutionKinds=['research_visit','fund_holding','investment_fund_partnership'];
 const hasInstitutionEvidence=(institutions,code)=>eventsFor(institutions,code).some(event=>institutionKinds.includes(event.kind));
 function ladderFor(report){
  const ladder=report.cardEvidence?.ladder;
  if(!Array.isArray(ladder?.sections)||!ladder.sections.length||!count(ladder.coverage?.currentComparable)||!day(ladder.previousDay)||!time(ladder.fetchedAt))return null;
  return ladder.sections.every(section=>section&&(section.boards===null||count(section.boards)&&section.boards>0)&&['count','onePriceCount','priorCount','continued','comparable'].every(key=>count(section[key]))&&(section.meanReturnPercent===null||finite(section.meanReturnPercent)))?ladder:null;
 }
 function reviewFor(report,code){
  const evidence=report.cardEvidence,review=evidence?.eventsByCode?.[code];
  if(!time(evidence?.computedAt)||!day(review?.basis?.from)||!day(review.basis.to)||review.basis.from>review.basis.to||!Array.isArray(review.events)||!review.events.length||!Array.isArray(review.groups)||!review.groups.length)return null;
  const eventsValid=review.events.every(event=>typeof event?.id==='string'&&typeof event.url==='string'&&(event.anchorDay===null||day(event.anchorDay)));
  const groupsValid=review.groups.every(group=>group&&Object.hasOwn(eventKinds,group.kind)&&Array.isArray(group.counts)&&group.counts.length&&group.counts.every(item=>item&&[1,5,20].includes(item.horizon)&&['sampleCount','pendingCount','missingCount'].every(key=>count(item[key]))&&['medianExcessPercent','upPercent'].every(key=>item[key]===null||finite(item[key]))));
  return eventsValid&&groupsValid?review:null;
 }
 const markets={SSE:'SH',SHSE:'SH',SH:'SH',SZSE:'SZ',SZ:'SZ',BSE:'BJ',BJ:'BJ'};
 const searchText=value=>String(value??'').normalize('NFKC').trim().toUpperCase();
 const compact=value=>value.replace(/\s+/g,'');
 const mainBoardCode=/^(?:(?:600|601|603|605)\d{3}\.SH|(?:000|001|002|003)\d{3}\.SZ)$/;
 function stockMatcher(query){
  const value=searchText(query),needle=compact(value);
  if(!needle)return ()=>true;
  const symbol=/(?<!\d)(?:(SSE|SHSE|SZSE|BSE|SH|SZ|BJ)[\s.:_-]*)?(\d{6})(?!\d)(?:[\s.:_-]*(SSE|SHSE|SZSE|BSE|SH|SZ|BJ)(?![A-Z]))?/.exec(value);
  if(!symbol)return row=>row.code.startsWith(needle)||compact(searchText(row.name)).includes(needle);
  const [token,head,code,tail]=symbol,market=markets[head||tail];
  if(head&&tail&&markets[head]!==markets[tail])return ()=>false;
  const name=compact(value.slice(0,symbol.index)+value.slice(symbol.index+token.length));
  return row=>row.code.slice(0,6)===code&&(!market||row.code.endsWith('.'+market))&&(!name||compact(searchText(row.name)).includes(name));
 }
 function matchesStrategy(row,value,institutions){
  const strategy=row.strategy||'trend';
  if(value==='t-plan')return row.research?.plan?.holdingRequired===true;
  if(value==='institution')return hasInstitutionEvidence(institutions,row.code);
  return value==='all'||strategy===value;
 }
 function rowMatcher(filters,institutions){
  const stock=stockMatcher(filters.query);
  return row=>matchesStrategy(row,filters.strategy,institutions)&&
    (filters.shape==='all'||row.ruleIds.some(id=>row.familyId+':'+id===filters.shape))&&stock(row);
 }
 function selectRows(report,filters,institutions,now=Date.now()){
  const matches=rowMatcher(filters,institutions);
  return (report?.current||[]).filter(row=>activeAt(row,now)&&matches(row));
 }
 function selectTracks(report,filters,institutions){
  const matches=rowMatcher(filters,institutions);
  return (report?.tracks||[]).filter(track=>(!filters.phase||track.original.phase===filters.phase)&&matches(track.original));
 }
 function mergeTracking(reports,phase,captured=(reports.a14?.tracks||[]).map(track=>[track.id,track])){
  const close=reports.close?.tracks||[];
  if(phase==='close')return close.filter(track=>track.original.phase==='close');
  const merged=new Map(captured);
  for(const track of close){
   if(track.original.phase!=='a14')continue;
   const frozen=merged.get(track.id);merged.set(track.id,frozen?{...frozen,observations:{...frozen.observations,...track.observations}}:track);
  }
  return [...merged.values()];
 }
 function groupRows(rows,preferVerified=false){
  const groups=new Map(),rank={triggered_B:0,near_B:1,watch:2};
  const distance=row=>finite(row.reference.trigger)&&row.reference.trigger>0?Math.abs(row.reference.close/row.reference.trigger-1):Infinity;
  for(const row of rows){if(!groups.has(row.code))groups.set(row.code,[]);groups.get(row.code).push(row);}
  return [...groups.values()].map(values=>{values.sort((a,b)=>(preferVerified?Number(b.qualified)-Number(a.qualified):0)||rank[a.state]-rank[b.state]||Number(b.qualified)-Number(a.qualified)||distance(a)-distance(b)||a.id.localeCompare(b.id));return {row:values[0],alternatives:values.slice(1)};});
 }
 const intradayClose=report=>Date.parse(report.day+'T15:00:00+08:00');
 function defaultPhase(reports,now){
  const a14=reports.a14,close=reports.close;
  return a14&&now>=Date.parse(a14.day+'T14:00:00+08:00')&&now<intradayClose(a14)&&(!close||a14.day>close.day)?'a14':'close';
 }
 function observationLabel(value){return value?.status==='ready'?percent(value.returnPercent):value?.status==='unavailable'?'— / 缺资料':value?.status==='not_observable'?'— / 发现较晚':'— / 待满';}
 function validateLive(payload,now){
  if(payload?.schema!=='books.a-share.live.v1'||!Object.hasOwn(liveLabels,payload.status))throw Error('行情状态格式异常');
  const snapshot=payload.snapshot;
  if(!snapshot)return {status:payload.status,snapshot:null,byCode:new Map()};
  const {day:quoteDay,basisDay,capturedAt,sourceId,total,requested,quotes}=snapshot;
  if(sourceId!=='tencent-public-stock-quotes-v1'||!day(quoteDay)||!day(basisDay)||basisDay>=quoteDay||!time(capturedAt)||Date.parse(capturedAt)>now||
     !count(total)||!count(requested)||requested>total||!Array.isArray(quotes)||quotes.length>requested||requested>1000)throw Error('行情批次格式异常');
  const byCode=new Map();
  for(const quote of quotes){
   if(!mainBoardCode.test(quote?.code)||byCode.has(quote.code)||!finite(quote.price)||quote.price<=0||!finite(quote.prevClose)||quote.prevClose<=0||
      !finite(quote.changePercent)||(quote.amountWan!==null&&(!count(quote.amountWan)||quote.amountWan===0))||
      !time(quote.sourceAt)||Date.parse(quote.sourceAt)>Date.parse(capturedAt)||calendar.clock('CN',Date.parse(quote.sourceAt))?.date!==quoteDay)throw Error('单股行情格式异常');
   byCode.set(quote.code,quote);
  }
  return {status:payload.status,snapshot,byCode};
 }
 function mount(doc,options={}){
  const el=id=>doc.getElementById('stock-desk'+(id?'-'+id:'')),env=doc.defaultView||globalThis;
  if(!el(''))return null;
  const now=options.now||Date.now,listeners=[];
  const desktop=env.matchMedia?.('(min-width:1051px)');
  const hasPriority=Boolean(el('sort-priority'));
  const insights=env.BooksStockDeskInsights?.mount(doc,options);
  const state={reports:{close:null,a14:null},slots:{close:{status:'unavailable'},a14:{status:'not_collected'}},institutions:{status:'not_collected',byCode:{}},phase:'close',phaseExplicit:false,tab:'candidates',pages:{candidates:1,tracking:1},strategy:'all',shape:'all',query:'',lookup:null,showPast:false,pastMode:'auto',sort:{key:'state',direction:'descending'},detailCode:null,progress:null,loading:false,error:null,readAt:null,a14Tracks:new Map(),cards:new Map(),expanded:new Map(),windows:new Map(),chartErrors:new Set()};
  state.watched=new Set();
  state.lookupEnabled=true;
  state.live={status:'waiting',snapshot:null,byCode:new Map(),readAt:null,enabled:true};
  state.combination={...filterView.defaults};
  state.filterEvidence={generation:null,status:'waiting',snapshot:null,nextRead:0};
  if(hasPriority)state.sort.key='priority';
  const combinationFields={board:'board',sector:'sector','min-amount':'minAmountWan','max-deviation':'maxMa20Deviation','positive-profit':'positiveProfit','min-roe':'minRoe'};
  let filterRequest=null;
  let rowFocus=null;
  let composing=false;
  let sequence=0,controller=null,liveController=null,poll=null,deadline=null,expiry=null,destroyed=false,suspended=false;
  function text(tag,value,className){const node=doc.createElement(tag);node.textContent=value;if(className)node.className=className;return node;}
  function listen(node,event,fn){node.addEventListener(event,fn);listeners.push(()=>node.removeEventListener(event,fn));}
  function reasonFor(phase){const slot=state.slots[phase];return slot.reason||(phase==='a14'?'14:00候选尚未采集。':'收盘批次尚未完成。');}
  function renderChart(record,row){
   const window=state.windows.get(record.key)||60,path=row.chartUrls?.[window];
   record.range.value=String(window);
   if(!path||state.chartErrors.has(path)){
    record.image=null;
    record.plot.replaceChildren(text('p',path?'本批日K载入失败，参考条件仍保留。':'本条件暂无可发布的同批日K。'));
    return;
   }
   const current=record.image;
   if(current?.getAttribute('src')===path&&current.parentNode===record.plot&&!(current.complete&&!current.naturalWidth))return;
   const image=doc.createElement('img');image.alt=row.name+' '+row.day+' '+phaseLabels[row.phase]+'日K与当前条件'+(row.phase==='a14'?'（末根未收盘）':'');image.loading='lazy';image.decoding='async';
   image.addEventListener('error',()=>{
    if(record.image!==image||state.cards.get(record.key)!==record||record.node.parentNode!==el('results'))return;
    state.chartErrors.add(path);
    renderChart(record,row);
   },{once:true});
   record.image=image;image.setAttribute('src',path);record.plot.replaceChildren(image);
  }
  function renderPlan(record,row){
   const plan=row.research?.plan,levels=[],add=(label,value)=>{const item=doc.createElement('div');item.append(text('dt',label),text('dd',value));levels.push(item);};
   if(plan?.buyZone)add('B 买入观察区',number(plan.buyZone.low)+'–'+number(plan.buyZone.high));
   if(plan?.reduceZone)add('减仓观察区',number(plan.reduceZone.low)+'–'+number(plan.reduceZone.high));
   const trigger=plan?plan.trigger:row.reference.trigger,invalidation=plan?plan.invalidation:row.reference.invalidation;
   if(finite(trigger))add(breakthroughLabel,'> '+number(trigger));
   if(finite(invalidation))add(invalidationLabel,'< '+number(invalidation));
   const limitWatch=row.familyId==='close-limitup-watch';
   record.part('plan').hidden=!levels.length&&!limitWatch;
   record.part('plan-title').textContent=row.phase==='a14'?'盘中条件观察 · 收盘待确认':'下一交易日条件计划';
   record.part('plan-levels').replaceChildren(...levels);
   const labels={next_session_watch:'待下一交易日重新核验',existing_position_T_watch:'日线波段T观察',countertrend_watch:'逆势收复观察，尚未确认转强',limit_up_next_session_recheck:'本日近涨停，仅待下一交易日复核'};
   const notes=[plan?plan.label+' · '+labels[plan.modelState]:row.phase==='a14'?'盘中只复核价格条件':'原关键 K 条件待下一交易日核验'];
   if(limitWatch)notes[0]='次日持续一字、封死或无法核实可成交则跳过。开板后等待新的回踩或突破条件';
   if(finite(trigger))notes.push('越过 B 后仍须复核入场条件');
   if(finite(invalidation))notes.push('空仓跌破 S 就取消观察，有可卖持仓才考虑退出');
   if(plan?.holdingRequired||plan?.reduceZone)notes.push('减仓或做 T 须有可卖底仓');
   if(levels.length)notes.push('当天新买的普通 A 股最早下一交易日卖出（T+1）');
   record.part('plan-note').textContent=notes.join('。')+'。';
  }
  function renderAnalogue(host,row){
   const value=row.research?.analogue;host.hidden=false;
   if(!value){host.replaceChildren(text('p','同类历史：尚无本条件的成熟路径资料。'));return;}
   const nodes=[text('p',(value.label||'同类条件')+' · 历史收盘路径，非预测或交易收益')],table=doc.createElement('table'),head=doc.createElement('tr');
   for(const label of ['周期','样本','均值','中位数','最差回撤']){const cell=text('th',label);cell.setAttribute('scope','col');head.append(cell);}table.append(head);
   for(const horizon of [3,15]){
    const stats=value.horizons[horizon],line=doc.createElement('tr');
    for(const label of [horizon+'交易日',stats?number(stats.sampleCount):'未提供',percent(stats?.meanReturnPercent),percent(stats?.medianReturnPercent),finite(stats?.worstDrawdownPercent)?number(stats.worstDrawdownPercent)+'%':'—'])line.append(text('td',label));
    table.append(line);
    if(stats&&!stats.adequate)nodes.push(text('p',horizon+'日样本不足：'+(stats.reasons.length?stats.reasons.join('；'):'未达到同类统计门槛')));
   }
   nodes.splice(1,0,table);
   const path=value.path,complete=path&&path.sampleCount>0&&['median','p25','p75'].every(key=>Array.isArray(path[key])&&path[key].length===16&&path[key].every(finite));
   if(complete){
    const make=(tag,attrs)=>{const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,entry]of Object.entries(attrs))node.setAttribute(key,entry);return node;};
    const svg=make('svg',{viewBox:'0 0 320 150',role:'img','aria-label':'同类历史15个交易日收盘价格变化的中位数与25%至75%区间，非预测'}),values=[...path.p25,...path.p75,...path.median],minimum=Math.min(0,...values),maximum=Math.max(0,...values),span=Math.max(1,maximum-minimum),low=minimum-span*.1,high=maximum+span*.1;
    const x=index=>36+index*17.4,y=value=>115-(value-low)/(high-low)*98,points=values=>values.map((value,index)=>x(index).toFixed(2)+','+y(value).toFixed(2)).join(' ');
    svg.append(make('line',{x1:36,y1:y(0),x2:297,y2:y(0),stroke:'#c4cdd2','stroke-dasharray':'3 4'}));
    svg.append(make('polygon',{points:points(path.p75)+' '+path.p25.map((value,index)=>x(index).toFixed(2)+','+y(value).toFixed(2)).reverse().join(' '),fill:'#d7e2e9'}));
    svg.append(make('polyline',{points:points(path.median),fill:'none',stroke:'#286178','stroke-width':2}));
    for(const [label,xx,yy,anchor]of [['T0',36,139,'start'],['+3日',x(3),139,'middle'],['+15日',297,139,'end'],[number(maximum)+'%',31,22,'end'],[number(minimum)+'%',31,116,'end']]){const node=make('text',{x:xx,y:yy,'text-anchor':anchor,fill:'#53636e','font-size':11});node.textContent=label;svg.append(node);}
    nodes.push(svg,text('p','实线：中位数 · 色带：25%–75% · 完整15日路径 '+number(path.sampleCount)+'例 / '+number(path.stockCount)+'只 / '+number(path.signalDayCount)+'个信号日'+(path.adequate?'':' · 样本不足')));
   }else nodes.push(text('p','完整15日路径：'+(path?number(path.sampleCount)+'例':'样本未提供')+'，尚无可绘制的成熟路径。'));
   nodes.push(text('p','历史价格变化未扣交易成本；采用当前名册回看，不替代本股实际3日跟踪。'));
   host.replaceChildren(...nodes);
  }
  function renderResearch(host,row,report,alternatives){
   const nodes=[text('p',row.qualified?'通过原验证门槛':'未通过验证'),text('p',datedState(row)+' · '+referenceText(row))];
   if(row.reasons.length)nodes.push(text('p',row.reasons.join('；')));
   if(row.research?.plan?.reason.length)nodes.push(text('p',row.research.plan.reason.join('；')));
   for(const rule of row.research?.rules||[]){
    nodes.push(text('p',rule.label||rule.id));
    for(const [key,label]of [['fit','拟合'],['recent','近期'],['validation','留出']]){const stats=rule[key];if(stats)nodes.push(text('p',label+' · 样本 '+number(stats.sampleCount)+' · 15日平均变化 '+percent(stats.meanReturnPercent)+' · 最差回撤 '+(finite(stats.worstDrawdownPercent)?number(stats.worstDrawdownPercent)+'%':'—')));}
   }
   for(const value of row.research?.regimePreference||[])nodes.push(text('p',preferenceText(value)));
   const regimes={bullish_trend:'上行',bearish_trend:'下行',mixed_or_range:'震荡',unknown:'资料不足'};
   if(report.marketContext?.regime)nodes.push(text('p','沪深300：'+(regimes[report.marketContext.regime]||'资料不足')));
   nodes.push(text('p','条件可知 '+stamp(row.conditionKnownAfter)+' · 首次发现 '+stamp(row.firstSeenAt)+' · 有效至 '+stamp(row.activeUntil)));
   if(alternatives.length)nodes.push(text('p','其他条件 · 同股不重复计数'));
   for(const item of alternatives){
    nodes.push(text('p',datedState(item)+' · '+item.setupId),text('p',referenceText(item)));
    if(item.research?.plan){const plan=item.research.plan;nodes.push(text('p',plan.label+(plan.buyZone?' · 买入观察 '+number(plan.buyZone.low)+'–'+number(plan.buyZone.high):'')+(plan.reduceZone?' · 压力减仓 '+number(plan.reduceZone.low)+'–'+number(plan.reduceZone.high):'')));}
    if(item.reasons.length)nodes.push(text('p',item.reasons.join('；')));
    for(const rule of item.research?.rules||[])for(const [key,label]of [['recent','近期'],['validation','留出']]){const stats=rule[key];if(stats)nodes.push(text('p',(rule.label||rule.id)+' · '+label+' · 样本 '+number(stats.sampleCount)+' · 15日平均变化 '+percent(stats.meanReturnPercent)+' · 最差回撤 '+(finite(stats.worstDrawdownPercent)?number(stats.worstDrawdownPercent)+'%':'—')));}
    for(const value of item.research?.regimePreference||[])nodes.push(text('p',preferenceText(value)));
    nodes.push(text('p','条件可知 '+stamp(item.conditionKnownAfter)+' · 首次发现 '+stamp(item.firstSeenAt)));
   }
   host.replaceChildren(...nodes);
  }
  function preferenceText(value){
   const labels={bull:'上升趋势',bear:'下降趋势',sideways:'震荡或过渡'};
   return '同市场状态 '+labels[value.regime]+' · '+value.label+' · 3日样本 '+number(value.sampleCount)+'（'+number(value.stockCount)+'只 / '+number(value.signalDayCount)+'个信号日） · 平均价格变化 '+percent(value.meanReturnPercent)+' · 最差回撤 '+(finite(value.worstDrawdownPercent)?number(value.worstDrawdownPercent)+'%':'—')+' · 未扣成本'+(value.adequate?'':' · 样本不足');
  }
  function renderInstitutions(host,row,review){
   const events=eventsFor(state.institutions,row.code);
   if(!events.length){host.replaceChildren(text('p',state.institutions.reason||'暂无已核验的机构披露。'));return;}
   const returnsById=new Map((review?.events||[]).map(event=>[event.id,event]));
   const nodes=[];if(state.institutions.status!=='ready'||state.institutions.partial)nodes.push(text('p',state.institutions.reason||'机构披露仅含已完成的部分记录。'));
   for(const event of events){
    nodes.push(text('p',event.title));
    if(event.summary)nodes.push(text('p',event.summary));
    const published=event.precision==='day'?event.sourceDate+'（日期精度）':event.sourceDate+' '+clockFormatter.format(new Date(event.publishedAt))+' 北京（分钟精度）';
    nodes.push(text('p','披露 '+published+' · 首次发现 '+stamp(event.firstSeenAt)+' · 读取检查 '+stamp(state.institutions.checkedAt)));
    const match=returnsById.get(event.id);
    if(match&&match.url===event.url&&match.anchorDay){
     const returns=[1,5,20].filter(horizon=>finite(match.returns?.[horizon])).map(horizon=>horizon+'日 '+percent(match.returns[horizon]).replace('%','')+' 个百分点');
     if(returns.length)nodes.push(text('p','回看基准 '+match.anchorDay+' · '+returns.join(' · ')));
    }
    const link=text('a','原始披露');link.href=event.url;link.target='_blank';link.rel='noopener noreferrer';nodes.push(link);
   }host.replaceChildren(...nodes);
  }
  function evidenceTable(label,headers,rows){
   const table=doc.createElement('table'),head=doc.createElement('tr'),body=doc.createElement('tbody');
   table.setAttribute('aria-label',label);
   for(const header of headers){
    const cell=text('th',header);cell.setAttribute('scope','col');head.append(cell);
   }
   for(const cells of rows){
    const tr=doc.createElement('tr');tr.append(...cells.map(value=>text('td',value)));body.append(tr);
   }
   const thead=doc.createElement('thead');thead.append(head);table.append(thead,body);return table;
  }
  function renderLadder(host,row,report,ladder){
   const limit=row.research?.position?.limitUp;
   host.hidden=row.phase!=='close'||(limit?.atLimit!==true&&row.familyId!=='close-limitup-watch');
   if(host.hidden)return;
   if(!ladder){host.replaceChildren(text('p','本批近涨停梯队暂不可用。'));return;}
   const name=boards=>boards===null?'板数待核':boards===1?'首板':boards+'连板';
   const title=text('h3','收盘近涨停梯队');
   const own=limit?name(limit.consecutiveCount)+(limit.onePrice?' · 一字形态，等待下个交易日重新核验':''):'';
   const source=text('p',[own,'沪深主板 '+number(ladder.coverage.currentComparable)+' 只可核',report.day+' 收盘','TickFlow 前复权日线','读取 '+stamp(ladder.fetchedAt)].filter(Boolean).join(' · '));
   const rows=ladder.sections.map(section=>[
    name(section.boards),number(section.count)+(section.onePriceCount?'（'+section.onePriceCount+' 一字）':''),
    section.priorCount?section.continued+'/'+section.comparable+'（原 '+section.priorCount+'）':'—',
    percent(section.meanReturnPercent)
   ]);
   host.replaceChildren(title,source,evidenceTable('收盘近涨停梯队和前日晋级',['梯队','今日只数','前日晋级／可比','前日组均涨跌'],rows),
    text('p','前日组取 '+ladder.previousDay+' 同档股票，按今收盘核对。日线估算，首封、开板次数及板块待核。'));
  }
  function renderEventReview(host,row,report,review){
   host.hidden=row.phase!=='close';
   if(host.hidden)return;
   const evidence=report.cardEvidence,events=evidence?.eventsByCode,title=text('h3','事件回看');
   if(!review){
    const absent=time(evidence?.computedAt)&&events&&typeof events==='object'&&!Array.isArray(events)&&!Object.hasOwn(events,row.code);
    host.replaceChildren(title,text('p',absent?'目前归档里暂无可回看的已核验事件。':'本批事件回看暂不可用。'));return;
   }
   const nodes=[title,text('p','巨潮公告 '+review.basis.from+' 至 '+review.basis.to+' · TickFlow 日线截至 '+report.day+' · 计算 '+stamp(evidence.computedAt)),
    text('p','以公告后首个可用的交易日收盘为基准，精确到分钟且在收盘前披露的可用当日收盘。收益为个股相对沪深300的百分点。')];
   for(const group of review.groups){
    const name=eventKinds[group.kind];
    const rows=group.counts.map(value=>[
     value.horizon+'日',number(value.sampleCount),percent(value.medianExcessPercent).replace('%',''),finite(value.upPercent)?number(value.upPercent)+'%':'—',
     value.pendingCount+'/'+value.missingCount
    ]);
    nodes.push(text('p',name),evidenceTable(name+'相对收益',['区间','样本','中位超额','跑赢比例','待满／缺价'],rows));
   }
   host.replaceChildren(...nodes);
  }
  function card(row,report,alternatives){
   const key=row.phase+':'+row.code;let record=state.cards.get(key);
   if(!record){
    const node=el('card-template').content.firstElementChild.cloneNode(true),part=name=>node.querySelector('[data-stock-desk-'+name+']');
    const range=doc.createElement('select'),plot=doc.createElement('div'),label=text('label','图表：');range.setAttribute('aria-label',row.name+'图表交易日范围');
    for(const window of [60,120]){const option=text('option','近'+window+'个交易日');option.value=String(window);range.append(option);}
    label.append(range);part('chart').append(label,plot);record={key,node,part,range,plot,image:null};state.cards.set(key,record);
    range.addEventListener('change',()=>{
     const window=Number(range.value);
     if(![60,120].includes(window)||state.cards.get(key)!==record)return;
     state.windows.set(key,window);
     renderChart(record,record.row);
    });
    for(const name of ['research','institution']){
     const detail=part(name),remember=open=>{if(state.cards.get(key)!==record)return;const expanded=state.expanded.get(key)||new Set();if(open)expanded.add(name);else expanded.delete(name);state.expanded.set(key,expanded);};
     detail.querySelector('summary').addEventListener('click',()=>remember(!detail.open));
     detail.addEventListener('toggle',()=>remember(detail.open));
    }
   }else{
    state.cards.delete(key);
    state.cards.set(key,record);
   }
   record.row=row;record.node.dataset.code=row.code;record.node.dataset.phase=row.phase;record.node.dataset.conditionId=row.id;
   record.part('name').textContent=row.name;record.part('code').textContent=row.code;
   const ladder=ladderFor(report),review=reviewFor(report,row.code),hasLadder=ladder&&(row.research?.position?.limitUp?.atLimit===true||row.familyId==='close-limitup-watch');
   record.part('research').querySelector('summary').textContent=hasLadder?'个股研究与涨停梯队':'个股研究';
   record.part('institution').querySelector('summary').textContent=review?'公开披露与事件回看':hasInstitutionEvidence(state.institutions,row.code)?'机构与公开披露':'公开披露';
   record.part('stage').textContent=datedState(row);
   record.part('reason').textContent=referenceText(row)+(alternatives.length?' · 共 '+(alternatives.length+1)+' 条条件':'');
   record.part('position').hidden=false;record.part('position').textContent=positionText(row);renderPlan(record,row);
   record.part('source').textContent=row.sourceId+' · '+row.day+' '+phaseLabels[row.phase]+' · 来源 '+stamp(row.asOf)+' · 读取 '+stamp(row.sourceFetchedAt);
   renderResearch(record.part('research-body'),row,report,alternatives);renderLadder(record.part('ladder'),row,report,ladder);renderAnalogue(record.part('analogue'),row);
   renderInstitutions(record.part('institution-body'),row,review);renderEventReview(record.part('event-review'),row,report,review);renderChart(record,row);
   for(const name of ['research','institution'])record.part(name).open=state.expanded.get(key)?.has(name)||false;
   return record.node;
  }
  function pageRows(tab,rows){
   const size=pageSizes[tab],totalPages=Math.max(1,Math.ceil(rows.length/size));
   const page=Math.min(totalPages,Math.max(1,state.pages[tab]));
   state.pages[tab]=page;
   el(tab+'-pages').hidden=totalPages<=1;
   el(tab+'-page').textContent='第 '+page+' / '+totalPages+' 页';
   el(tab+'-prev').disabled=page===1;
   el(tab+'-next').disabled=page===totalPages;
   return rows.slice((page-1)*size,page*size);
  }
  function pendingResults(){
   if(state.loading)return '正在读取选股批次…';
   return state.error?'尚未取得选股批次':reasonFor(state.phase);
  }
  function renderIntradayBatch(report){
   el('a14-report').hidden=!report;
   if(!report)return;
   const shortlist=report.summary?.shortlistCount;
   const counts=[Number.isInteger(shortlist)&&shortlist>=0?'前一交易日关键 K 候选 '+number(shortlist)+' 只':'前一交易日关键 K 候选数待核验',
    '保留观察 '+number(report.current.length)+' 只','接近 B '+number(report.current.filter(row=>row.state==='near_B').length)+' 只',
    '价格越过 B '+number(report.current.filter(row=>row.state==='triggered_B').length)+' 只',
    '通过入场验证 '+number(report.current.filter(row=>row.qualified).length)+' 只（盘中仅复核价格）'];
   el('a14-counts').textContent=counts.join(' · ');
   const reasons=new Map();
   for(const item of Array.isArray(report.missing)?report.missing:[]){
    const kind=item.retryable===false?'排除':item.retryable===true?'缺少可用报价':'未复核';
    const label=kind+' · '+item.reason;
    if(!reasons.has(label))reasons.set(label,[]);
    if(item.code)reasons.get(label).push(item.code);
   }
   const list=el('a14-reasons');
   list.hidden=reasons.size===0;
   list.replaceChildren(...Array.from(reasons,([label,codes])=>text('li',label+(codes.length?'（'+codes.join('、')+'）':''))));
  }
  function renderProgress(){
   const view=progressView.viewProgress({calendar,now:now(),progress:state.progress,reports:state.reports,readAt:state.readAt,loading:state.loading,error:state.error});
   const put=(id,value)=>{const node=el(id);if(node.textContent!==value)node.textContent=value;};
   put('today-date',view.day||'');
   for(const phase of phases){
    const prefix='today-'+phase,item=view[phase];
    el(prefix).dataset.status=item.status;
    const label=phaseLabels[phase]+(phase==='close'?'筛选':' 复核');
    put(prefix,item.message.includes(phaseLabels[phase])?item.message:label+' · '+item.message);
    put(prefix+'-detail',item.detail||'');
   }
  }
  function boundLiveQuotes(report,local=calendar.clock('CN',now())){
   const {snapshot,byCode}=state.live;
   return calendar.inSession('CN',local)&&state.tab==='candidates'&&state.phase==='close'&&snapshot?.day===local?.date&&
    report?.generation===snapshot.generation&&report.day===snapshot.basisDay&&byCode.size>0?byCode:null;
  }
  function quoteView(report){
   const {status,snapshot,readAt,enabled,byCode}=state.live;
   const local=calendar.clock('CN',now()),quotes=boundLiveQuotes(report,local);
   const outsideSession=snapshot&&snapshot.day===local?.date&&!calendar.inSession('CN',local);
   const delayed=snapshot&&(snapshot.day!==local?.date||now()-Date.parse(snapshot.capturedAt)>8*60000);
   const viewStatus=outsideSession&&['ready','partial','reserved','stale'].includes(status)?'closed':delayed&&status==='ready'?'stale':status;
   const sourceAt=snapshot?.quotes.reduce((oldest,quote)=>!oldest||quote.sourceAt<oldest?quote.sourceAt:oldest,null);
   const detail=snapshot?' · '+snapshot.day+' · '+byCode.size+'/'+snapshot.total+' 只候选（请求 '+snapshot.requested+' 只） · 行情自 '+stamp(sourceAt)+' · 本站采集 '+stamp(snapshot.capturedAt):'';
   el('live-status').textContent=(outsideSession?'末次盘中快照':'盘中行情')+' · 腾讯 · '+liveLabels[viewStatus]+detail+(readAt?' · 页面读取 '+stamp(readAt):'');
   el('live-basis').hidden=!quotes;
   el('live-toggle').checked=enabled;
   return quotes;
  }
  function combinationCheck(report,quotes){
   if(!filterView.hasFilters(state.combination))return ()=>null;
   const evidence=filterView.boundEvidence(state.filterEvidence.snapshot,report,state.phase);
   return row=>filterView.exclusion(row,state.combination,evidence,tableView.candidateMetrics(row,quotes?quotes.get(row.code)||null:undefined).amount);
  }
  function renderCombination(report,rows,quotes,unknown){
   const host=el('combination');
   host.hidden=state.tab!=='candidates';
   if(host.hidden)return;
   const {snapshot,status}=state.filterEvidence;
   const evidence=filterView.boundEvidence(snapshot,report,state.phase);
   const facts=rows.map(row=>evidence?.byCode[row.code]);
   const sectors=[...new Set(facts.map(item=>item?.sector).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
   if(state.combination.sector!=='all'&&!sectors.includes(state.combination.sector))sectors.push(state.combination.sector);
   const sector=el('sector'),choices=[['all','全部行业'],...sectors.map(name=>[name,name])];
   if(choices.length!==sector.children.length||choices.some(([value],i)=>sector.children[i]?.value!==value)){
    sector.replaceChildren(...choices.map(([value,label])=>{const option=text('option',label);option.value=value;return option;}));
   }
   el('combination-fields').disabled=!report;
   sector.disabled=!facts.some(item=>item?.sector);
   el('max-deviation').disabled=!rows.some(row=>filterView.deviation(row)!==null);
   el('positive-profit').disabled=!facts.some(item=>finite(item?.profitWan));
   el('min-roe').disabled=!facts.some(item=>finite(item?.roe));
   for(const [id,key] of Object.entries(combinationFields)){
    const value=state.combination[key],node=el(id);
    if(node===doc.activeElement&&node.tagName==='INPUT')continue;
    const display=key==='positiveProfit'?(value?'positive':'all'):key==='minAmountWan'&&value!==null?String(value/10000):value===null?'':String(value);
    if(node.value!==display)node.value=display;
   }
   const messages=['成交额依据 '+(quotes?'盘中报价':state.phase==='a14'?'14:00 冻结报价':'所选收盘批次')];
   if(evidence?.sectorAt)messages.push('行业公开热力图 '+stamp(evidence.sectorAt)+'（读取 '+stamp(evidence.sectorReadAt)+'）');
   if(evidence?.financePeriod)messages.push('东方财富财务报告期 '+evidence.financePeriod+'（读取 '+stamp(evidence.financeReadAt)+'）');
   if(evidence&&status==='unavailable')messages.push('本次读取失败，已保留核验资料');
   if(!evidence?.sectorAt||!evidence?.financePeriod)messages.push(snapshot&&!evidence?'当前时点无同批行业或财务资料':
    status==='loading'||status==='waiting'?'行业或财务资料待核验':'行业或财务资料未齐');
   if(el('max-deviation').disabled)messages.push('当前时点缺少同批20日线资料');
   if(unknown)messages.push(unknown+' 只缺少所选条件的资料');
   el('combination-source').textContent=messages.join(' · ');
  }
  function renderTable(page,hasRows,quotes){
   const table=el('table'),tbody=el('table-rows');
   if(el('live-price'))el('live-price').hidden=!quotes;
   if(hasPriority)el('sort-priority').disabled=state.phase==='a14';
   const basis=el('table-basis');
   if(basis)basis.textContent=(quotes?'距离、成交额和涨幅采用本次盘中报价，状态沿用批次。':'距离、成交额、涨幅和状态采用所选批次。')+'距离按绝对值排序，正号表示已越过观察价。缺资料排在最后。'+(hasPriority&&state.phase==='close'?'研究排序先分验证状态和策略，再比较同策略内的强弱、量能和风险。':'');
   table.hidden=!desktop?.matches||!hasRows;
   if(table.hidden){if(tbody.firstElementChild)tbody.replaceChildren();return;}
   const {key,direction}=currentSort();
   for(const field of sortKeys){
    const th=el('th-'+field),selected=field===key;
    if(!th)continue;
    if(selected)th.setAttribute('aria-sort',direction);else th.removeAttribute('aria-sort');
    el('arrow-'+field).textContent=selected?(direction==='ascending'?'↑':'↓'):'↕';
   }
   const focused=rowFocus||doc.activeElement?.dataset.deskCode,buttons=new Map();rowFocus=null;
   const rows=page.map(({row})=>{
    const tr=doc.createElement('tr'),stock=doc.createElement('th'),action=text('button',row.name);
    const expanded=row.code===state.detailCode;
    tr.dataset.code=row.code;tr.dataset.selected=String(expanded);
    stock.setAttribute('scope','row');action.type='button';action.dataset.deskCode=row.code;
    action.setAttribute('aria-expanded',String(expanded));action.setAttribute('aria-controls','stock-desk-results');
    action.append(text('span',row.code));action.addEventListener('click',()=>dispatch({type:'detail',value:row.code}));
    buttons.set(row.code,action);stock.append(action);tr.append(stock);
    if(hasPriority){
     const rank=tableView.candidatePriority(row);
     const cell=text('td',rank.score===null?'—':rank.score.toFixed(0),'stock-desk-priority');
     cell.append(text('small',rank.label));cell.title=rank.reason;tr.append(cell);
    }
    const quote=quotes?.get(row.code);
    const {distance,amount,change}=tableView.candidateMetrics(row,quotes?quote||null:undefined);
    const values=[[distance,percent(distance)],[amount,amountText(amount)],[change,percent(change)]];
    for(const [index,[value,label]] of values.entries()){
     const td=text('td',label);td.dataset.value=value===null?'':String(value);
     if(value===null)td.title=quotes?'缺报价或前收基准不同':'本记录缺少可核验资料';
     else if(quote)td.title='腾讯行情 '+stamp(quote.sourceAt);
     else if(index===1&&time(row.quoteMetrics?.amountReadAt))td.title='交易日 '+row.day+' · 读取 '+stamp(row.quoteMetrics.amountReadAt);
     tr.append(td);
    }
    tr.append(text('td',(state.showPast?'已过期 · ':'')+stateLabel(row)));
    if(quotes){
     const cell=text('td',quote?number(quote.price):'—');
     if(quote)cell.title=liveQuoteText(quote);
     tr.append(cell);
    }
    return tr;
   });
   tbody.replaceChildren(...rows);
   buttons.get(focused)?.focus({preventScroll:true});
  }
  function renderCandidateCards(groups,report,live){
   const host=el('results');
   const cards=groups.map(group=>{
    const node=card(group.row,report,group.alternatives);
    const watch=node.querySelector('[data-stock-desk-watch]');
    if(watch){
     const watched=state.watched.has(group.row.code);
     watch.hidden=false;watch.dataset.watchCode=group.row.code;watch.dataset.watchName=group.row.name;
     watch.textContent=watched?'移除自选':'加入自选';watch.setAttribute('aria-pressed',String(watched));
    }
    const line=node.querySelector('[data-stock-desk-live]'),quote=live?.get(group.row.code);
    if(line){line.hidden=!quote;line.textContent=quote?liveQuoteText(quote):'';}
    if(state.showPast){const stage=node.querySelector('[data-stock-desk-stage]');stage.textContent='已过期 · '+stage.textContent;}
    return node;
   });
   if(host.children.length!==cards.length||cards.some((node,index)=>host.children[index]!==node))host.replaceChildren(...cards);
  }
  function currentSort(){
   return state.phase==='a14'&&state.sort.key==='priority'?{key:'state',direction:'descending'}:state.sort;
  }
  function renderCandidates(report,rows,stockCount,hasActive,hasPast,live){
   const sort=currentSort(),ranked=sort.key==='priority';
   const groups=groupRows(rows,ranked);
   const intraday=state.phase==='a14';
   renderIntradayBatch(intraday?report:null);
   el('past').hidden=!hasPast||!intraday&&!hasActive;
   el('past').setAttribute('aria-pressed',String(state.showPast));
   el('past').textContent=state.showPast?'只看有效候选':'查看已过期候选';
   const count=stockCount+' 只 · '+rows.length+' 条条件';
   const archive=report&&state.showPast?(!intraday&&!hasActive?'当前有效 0 只 · ':'')+report.day+(intraday?' 14:00':' 收盘')+'归档 · 条件已过期 · ':null;
   el('count').textContent=report?(archive??(intraday?'当前显示 ':''))+count:pendingResults();
   const quotes=state.live.enabled?live:null;
   const page=pageRows('candidates',desktop?.matches||ranked?tableView.sortCandidates(groups,sort.key,sort.direction,quotes,report?.marketContext?.adaptiveState?.direction):groups);
   const selected=desktop?.matches?page.find(group=>group.row.code===state.detailCode):null;
   if(!selected)state.detailCode=null;
   el('candidate-layout').dataset.detailOpen=String(!!selected);
   el('details').hidden=!!desktop?.matches&&!selected;
   el('close-detail').hidden=!selected;
   renderTable(page,groups.length>0,quotes);
   renderCandidateCards(desktop?.matches?(selected?[selected]:[]):page,report,live);
   while(state.cards.size>pageSizes.candidates*2)state.cards.delete(state.cards.keys().next().value);
   el('empty').hidden=groups.length>0;
   const empty=intraday&&report?.current.length===0?'本批 14:00 没有通过复核的候选，可切换到收盘查看。':'暂无符合当前筛选条件的股票。';
   el('empty').replaceChildren(text('p',!report?pendingResults():intraday&&hasPast&&!hasActive&&!state.showPast?
     '本批条件已过期，可在 3日跟踪 中查看后续表现。':state.strategy==='institution'&&state.institutions.status!=='ready'&&report.current.length?(state.institutions.reason||'机构披露尚未采集。'):empty));
  }
  function renderTracking(report,allTracks,tracks){
   const table=el('tracking-rows').parentNode,through=state.reports.close?.day||report?.observationDay;
   const basis=state.phase==='a14'?'14:00 观察价到后续收盘变化':'收盘到收盘变化';
   const headers=['股票','观察日','条件状态','+1日','+2日','+3日','来源时点'],head=doc.createElement('tr');for(const label of headers){const th=text('th',label);th.setAttribute('scope','col');head.append(th);}table.querySelector('thead').replaceChildren(head);
   const rows=[];for(const track of pageRows('tracking',tracks)){const original=track.original,row=doc.createElement('tr'),values=[original.name+' '+original.code,original.anchorDay,stateLabel(original)+' · '+original.setupId,...[1,2,3].map(h=>observationLabel(track.observations[h])),stamp(original.asOf)];
    values.forEach((value,index)=>{const cell=text('td',value);cell.dataset.label=headers[index];if(index>=3&&index<=5){const observation=track.observations[index-2];cell.title=observation?'目标 '+(observation.targetDay||'待满')+' · 来源 '+observation.sourceId+' '+stamp(observation.asOf)+' · 读取 '+stamp(observation.sourceFetchedAt)+' · 核验 '+stamp(observation.checkedAt)+' · '+observation.reason:'尚未满对应交易日';}row.append(cell);});rows.push(row);
   }
   const available=!!report||allTracks.length>0;
   el('tracking-rows').replaceChildren(...rows);el('tracking-count').textContent=available?new Set(tracks.map(track=>track.original.code)).size+' 只 · '+tracks.length+' 条条件记录 · '+basis+(through?' · 跟踪截至 '+through:''):pendingResults();el('tracking-empty').hidden=tracks.length>0;el('tracking-empty').textContent=available?'暂无匹配当前筛选的跟踪记录。':pendingResults();
  }
  function cancelLookup(){
   if(!state.lookup)return;
   const {timer,deadline,controller}=state.lookup;
   cancelEvidence(state.lookup);
   state.lookup=null;
   env.clearTimeout(timer);env.clearTimeout(deadline);controller.abort();
  }
  function cancelEvidence(lookup){
   if(!lookup.evidence)return;
   env.clearTimeout(lookup.evidence.timer);
   lookup.evidence.controller.abort();lookup.evidence=null;
  }
  function stockReason(code,report){
   if(!mainBoardCode.test(code))return '该股不在当前选股覆盖范围。工作台计算覆盖沪深主板，科创板、创业板及北交所目前不参与。';
   if(!report)return '该时点尚无已发布批次，可以在上方查看今日任务进度。';
   const listed=report.current.filter(row=>row.code===code),label=report.day+' '+phaseLabels[state.phase]+'批次';
   if(listed.length){
    if(state.tab==='tracking')return label+'曾列为候选；当前跟踪筛选没有匹配记录。';
    const checkTime=now(),active=listed.filter(row=>activeAt(row,checkTime));
    if(state.showPast&&active.length===listed.length)return label+'已列为候选且条件仍有效。返回当前有效候选即可查看。';
    if(!active.length&&!state.showPast){
     const last=Math.max(...listed.map(row=>Date.parse(row.activeUntil)));
     return label+'曾列为候选；条件已过期'+(Number.isFinite(last)?'（截至 '+stamp(new Date(last).toISOString())+'）':'')+'，可查看已过期候选。';
    }
    const relevant=state.showPast?listed.filter(row=>!activeAt(row,checkTime)):active;
    const strategyRows=relevant.filter(row=>matchesStrategy(row,state.strategy,state.institutions));
    const shapeRows=strategyRows.filter(row=>state.shape==='all'||row.ruleIds.some(id=>row.familyId+':'+id===state.shape));
    if(shapeRows.length){
     const check=combinationCheck(report,state.live.enabled?boundLiveQuotes(report):null),issues=shapeRows.map(check);
     if(issues.every(Boolean)){
      const issue=issues.find(item=>item.kind==='unknown')||issues[0];
      return label+'已列为候选。'+issue.reason+'，暂不能通过组合筛选。';
     }
    }
    const filter=strategyRows.length?'形态':'策略';
    return label+'已列为候选，目前被'+filter+'筛选隐藏。清除筛选后可查看。';
   }
   if(state.phase==='a14'){
    const missing=Array.isArray(report.missing)?report.missing:[];
    const skipped=missing.find(item=>item?.code===code);
    if(skipped)return label+' · '+(skipped.retryable===true?'缺少可核验报价':skipped.retryable===false?'已排除':'未复核')+'。'+skipped.reason;
    if(Number.isInteger(report.summary?.shortlistCount)&&report.current.length+missing.length===report.summary.shortlistCount){
     return label+'未进入冻结复核名单。此任务仅复核前一交易日形成的部分有效条件股。';
    }
    return label+'未找到该股复核记录，归档名单完整性待核验。';
   }
   return null;
  }
  function showEvidence(lookup){
   if(!lookup.note||!lookup.selected)return;
   const report=state.reports[state.phase],code=lookup.selected;
   const write=value=>{if(lookup.note.textContent!==value)lookup.note.textContent=value;};
   const known=stockReason(code,report);
   if(known){cancelEvidence(lookup);write(known);return;}
   const label=report.day+' 收盘批次',key=report.generation+':'+code;
   if(lookup.evidence?.key===key)return;
   cancelEvidence(lookup);
   write('正在核对 '+label+' 的逐股证据…');
   const evidence={key,controller:new AbortController()};lookup.evidence=evidence;
   evidence.timer=env.setTimeout(()=>evidence.controller.abort(),10000);
   const complete=message=>{if(state.lookup===lookup&&lookup.evidence===evidence)write(message);};
   (async()=>{
    try{
     const response=await env.fetch('/api/a-share-daily/selection-evidence?'+new URLSearchParams({code,generation:report.generation}),{credentials:'same-origin',redirect:'error',signal:evidence.controller.signal});
     if(response.status===409){complete('收盘批次刚更新，等待页面刷新后重新核验。');return;}
     const result=response.ok?await response.json():null;
     if(result?.schema!=='books.a-share.selection-evidence.v1'||result.code!==code||result.generation!==report.generation||
        result.day!==report.day||result.sourceId!==report.sourceId||result.asOf!==report.asOf||typeof result.reason!=='string')throw Error('证据不可用');
     const headings={outside_scope:'不在扫描范围',not_in_roster:'未进入冻结名册',risk_excluded:'风险名称排除',missing_data:'资料不足',checked:'本批没有生成该股候选',evidence_unavailable:'逐股证据待核验'};
     if(!Object.hasOwn(headings,result.status))throw Error('证据状态无效');
     complete(label+' · '+headings[result.status]+'。'+result.reason);
    }catch{complete(label+'的逐股证据暂不可用。');}
    finally{env.clearTimeout(evidence.timer);}
   })();
  }
  function renderLookup(){
   const host=el('symbol-lookup'),lookup=state.lookup;
   host.hidden=!lookup;
   if(!lookup)return;
   const result=lookup.result;
   const rows=[...new Map([...lookup.localRows,...(result?.rows||[])].map(row=>[row.code,row])).values()]
     .filter(row=>!lookup.visible.has(row.code)).slice(0,8);
   const when=result?.collectedAt?' · 采集 '+stamp(result.collectedAt):'';
   const frozen=result?.scope==='sh_sz_mainboard_frozen';
   const sourceLabel=frozen?'收盘批次沪深主板名册':'公开名册';
   if(!rows.length){
    host.textContent=!result?'正在查询公开名册…':
      lookup.visible.size?'匹配股票已在下方候选或跟踪结果中。':
      result.status==='ready'?sourceLabel+'未匹配该输入'+when+'。':'公开名册暂不可用，暂时无法核验该股票。';
    return;
   }
   const header=text('p',(result?.collectedAt?sourceLabel+when+(result.status==='ready'?'':' · 本次刷新未成功'):'本批股票'+(lookup.localOnly?'':' · '+(!result?'正在查询公开名册':'公开名册暂不可用')))+' · 以下股票未出现在当前列表。');
   const list=doc.createElement('ul');
   for(const row of rows){
    const item=text('li',row.name+' '+row.code),[code,market]=row.code.split('.');
    if(market!=='BJ'){
     const chart=text('a',' · 查看 K 线');
     chart.href='../chart.html?tvwidgetsymbol='+encodeURIComponent((market==='SH'?'SSE:':'SZSE:')+code);
     item.append(chart);
    }
    if(rows.length>1){
     const action=text('button','查原因');action.type='button';action.setAttribute('aria-label','查看'+row.name+'的筛选原因');
     action.addEventListener('click',()=>{lookup.selected=row.code;showEvidence(lookup);});item.append(action);
    }
    list.append(item);
   }
   const source=text('a','名册来源 ↗');source.href='https://github.com/wenyuanw/a-share-heatmap';source.target='_blank';source.rel='noopener noreferrer';
   const selected=rows.some(row=>row.code===lookup.selected)?lookup.selected:rows.length===1?rows[0].code:null;
   if(!lookup.note||lookup.selected!==selected){
    cancelEvidence(lookup);
    lookup.note=text('span','');
    lookup.note.setAttribute('aria-live','polite');
   }
   lookup.selected=selected;
   host.replaceChildren(header,list,lookup.note,...(result?.collectedAt&&!frozen?[source]:[]));
   showEvidence(lookup);
  }
  function lookupStocks(visible){
   const query=searchText(state.query);
   const exactSymbol=/^(?:(?:SSE|SHSE|SZSE|BSE|SH|SZ|BJ)[\s.:_-]*)?\d{6}(?:[\s.:_-]*(?:SSE|SHSE|SZSE|BSE|SH|SZ|BJ))?$/.test(query);
   if(!state.lookupEnabled||exactSymbol&&visible.size||composing||query.length<2||query.length>48||doc.hidden){cancelLookup();renderLookup();return;}
   const known=new Map();
   const match=stockMatcher(query);
   for(const row of state.reports[state.phase]?.current||[])if(match(row)&&known.size<8)known.set(row.code,{code:row.code,name:row.name});
   const localRows=[...known.values()],localOnly=exactSymbol&&localRows.length>0;
   const localKey=[...known.keys()].join(',')+'|'+[...visible].sort().join(',');
   if(query===state.lookup?.query&&localKey===state.lookup.localKey){showEvidence(state.lookup);return;}
   cancelLookup();
   const lookup={query,localKey,visible,localRows,localOnly,controller:new AbortController(),result:null};state.lookup=lookup;renderLookup();
   if(localOnly)return;
   lookup.timer=env.setTimeout(async()=>{
    const unavailable={status:'unavailable',collectedAt:null,rows:[]};
    lookup.deadline=env.setTimeout(()=>lookup.controller.abort(),10000);
    try{
     const response=await env.fetch('/api/a-share-daily/symbol-search?'+new URLSearchParams({q:query}),{credentials:'same-origin',redirect:'error',signal:lookup.controller.signal});
     const result=response.ok?await response.json():null;
     const valid=result?.schema==='books.a-share.symbol-search.v1'&&time(result.collectedAt)&&
       ['ready','unavailable','restricted','rate_limited'].includes(result.status)&&Array.isArray(result.rows)&&result.rows.length<=8&&
       result.rows.every(row=>row&&/^\d{6}\.(SH|SZ|BJ)$/.test(row.code)&&typeof row.name==='string'&&row.name.trim());
     lookup.result=valid?result:unavailable;
    }catch{lookup.result=unavailable;}
    finally{env.clearTimeout(lookup.deadline);if(state.lookup===lookup)renderLookup();}
   },250);
  }
  function render(resetUnavailableShape=false){
   if(!state.phaseExplicit){const next=defaultPhase(state.reports,now());if(next!==state.phase){state.phase=next;state.shape='all';state.pastMode='auto';state.detailCode=null;state.pages={candidates:1,tracking:1};}}
   const report=state.reports[state.phase],slot=state.slots[state.phase],intraday=state.phase==='a14';
   const live=el('live-status')?quoteView(report):null;
   const sourceRows=report?.current||[],checked=now(),activeRows=[],pastRows=[];
   for(const row of sourceRows)(activeAt(row,checked)?activeRows:pastRows).push(row);
   state.showPast=pastRows.length>0&&(state.pastMode==='past'||!activeRows.length&&(!intraday||state.pastMode==='auto'));
   const candidateRows=state.showPast?pastRows:activeRows;
   const quotes=state.live.enabled?live:null,checkCombination=combinationCheck(report,quotes);
   const retained=new Set(phases.flatMap(phase=>(state.reports[phase]?.current||[]).map(row=>phase+':'+row.code)));
   for(const cache of [state.cards,state.expanded,state.windows])for(const id of cache.keys())if(!retained.has(id))cache.delete(id);
   el('').dataset.state=state.loading?'loading':state.error?'error':report?'ready':'unavailable';
   el('date').textContent=report?'数据日 '+report.day:'数据日待核验';
   renderProgress();
   insights?.setBatch(state.reports.close);
   el('status').textContent=report?(intraday?'14:00 复核批次'+(report.method?.partial?' · 报价覆盖不完整':''):'收盘批次 · '+new Set(report.current.map(row=>row.code)).size+' 只候选')+(slot.status!=='ready'?' · '+reasonFor(state.phase)+' 保留上次数据。':''):pendingResults();
   el('source').textContent=report?'来源 '+report.sourceId+' · '+(intraday&&report.current.length===0?'批次时点 ':'来源时点 ')+stamp(report.asOf)+' · 计算 '+stamp(report.computedAt)+' · 页面读取 '+stamp(state.readAt):pendingResults();
   if(intraday&&report?.method?.partial&&typeof report.method.reason==='string')el('source').textContent+=' · '+report.method.reason;
   el('market-position').hidden=!report;el('market-position').textContent=marketPositionText(report);
   el('error').hidden=!state.error;el('error').textContent=state.error?(report?state.error:state.error.replace(/，保留上次结果。$/,'，请重新读取。')):'';el('refresh').hidden=!state.error;el('refresh').disabled=state.loading;
   el('filters').disabled=false;
   for(const key of ['phase','strategy'])el(key).value=state[key];
   if(!composing&&el('query').value!==state.query)el('query').value=state.query;
   const tracks=state.tab==='tracking'?mergeTracking(state.reports,state.phase,state.a14Tracks):[];
   const shapes=new Map(),shapeRows=state.tab==='tracking'?tracks.map(track=>track.original):candidateRows;
   for(const row of shapeRows){
    if(!matchesStrategy(row,state.strategy,state.institutions)||state.tab==='candidates'&&checkCombination(row))continue;
    for(const id of row.ruleIds){const rule=row.research?.rules?.find(rule=>rule.id===id),plan=row.research?.plan;shapes.set(row.familyId+':'+id,rule?.label||(plan?.kind===id?plan.label:id));}
   }
   if(state.shape!=='all'&&!shapes.has(state.shape)){
    if(resetUnavailableShape)state.shape='all';
    else shapes.set(state.shape,'所选形态（当前无记录）');
   }
   const shapeOptions=[text('option','全部形态')];shapeOptions[0].value='all';for(const [key,label]of shapes){const option=text('option',label);option.value=key;shapeOptions.push(option);}el('shape').replaceChildren(...shapeOptions);el('shape').value=state.shape;
   el('reset-filters').hidden=state.strategy==='all'&&state.shape==='all'&&!state.query&&!(state.tab==='candidates'&&filterView.hasFilters(state.combination));
   for(const tab of ['candidates','tracking']){const selected=state.tab===tab;el(tab+'-tab').disabled=false;el(tab+'-tab').setAttribute('aria-selected',String(selected));el(tab+'-tab').tabIndex=selected?0:-1;el(tab).hidden=!selected;el(tab).setAttribute('aria-busy',String(state.loading));}
   if(state.tab==='candidates'){
    const match=rowMatcher(state,state.institutions),rows=[],unknown=new Set();
    for(const row of candidateRows){
     if(!match(row))continue;
     const issue=checkCombination(row);
     if(!issue)rows.push(row);
     else if(issue.kind==='unknown')unknown.add(row.code);
    }
    const codes=new Set(rows.map(row=>row.code));
    for(const code of codes)unknown.delete(code);
    renderCombination(report,candidateRows,quotes,unknown.size);
    el('tracking-rows').replaceChildren();
    renderCandidates(report,rows,codes.size,activeRows.length>0,pastRows.length>0,live);
    lookupStocks(codes);
   }else{
    renderCombination(report,[],null,0);
    const matches=rowMatcher(state,state.institutions),visible=tracks.filter(track=>matches(track.original));
    el('results').replaceChildren();
    state.detailCode=null;
    renderTracking(report,tracks,visible);
    lookupStocks(new Set(visible.map(track=>track.original.code)));
   }
   armExpiry();
  }
  function armExpiry(){
   env.clearTimeout(expiry);expiry=null;
   if(destroyed||suspended||doc.hidden)return;
   const deadlines=phases.flatMap(phase=>(state.reports[phase]?.current||[]).filter(row=>activeAt(row,now())).map(row=>Date.parse(row.activeUntil)));
   if(!state.phaseExplicit&&state.phase==='a14')deadlines.push(intradayClose(state.reports.a14));
   if(deadlines.length)expiry=env.setTimeout(()=>{expiry=null;render();},Math.min(2147483647,Math.max(1,Math.min(...deadlines)-now())));
  }
  function dispatch(action){
   if(action.type==='restore-filters'){
    const value=action.value,filters=filterView.normalize(value?.combination),sort=value?.sort;
    if(!filters||!phases.includes(value.phase)||!strategies.includes(value.strategy)||typeof value.shape!=='string'||value.shape.length>220||
      typeof value.query!=='string'||value.query.length>48||!sortKeys.includes(sort?.key)||!['ascending','descending'].includes(sort.direction)||
      typeof value.liveEnabled!=='boolean')return false;
    const {phase,strategy,shape,query}=value;
    Object.assign(state,{phase,strategy,shape,query,phaseExplicit:true,tab:'candidates',combination:filters,sort:{...sort},pastMode:'auto',detailCode:null,lookupEnabled:false,pages:{candidates:1,tracking:1}});
    state.live.enabled=value.liveEnabled;
    if(filterView.hasFilters(filters)&&el('combination'))el('combination').open=true;
   }
   if(action.type==='watchlist'){
    if(!Array.isArray(action.value)||action.value.some(code=>!mainBoardCode.test(code)))return false;
    state.watched=new Set(action.value);
   }
   if(action.type==='lookup-watch'){
    if(!mainBoardCode.test(action.value))return false;
    Object.assign(state,{tab:'candidates',phase:'close',phaseExplicit:true,strategy:'all',shape:'all',query:action.value,
     combination:{...filterView.defaults},pastMode:'auto',detailCode:null,lookupEnabled:true,pages:{candidates:1,tracking:1}});
   }
   if(action.type==='tab'&&['candidates','tracking'].includes(action.value))state.tab=action.value;
   if(action.type==='phase'&&phases.includes(action.value)){state.phase=action.value;state.phaseExplicit=true;state.shape='all';state.pastMode='auto';state.detailCode=null;}
   if(action.type==='past'){
    if(el('past').hidden)return false;
    state.pastMode=state.showPast?'current':'past';state.shape='all';state.detailCode=null;state.pages.candidates=1;
   }
   if(action.type==='live'){state.live.enabled=action.value===true;state.pages.candidates=1;}
   if(action.type==='sort'&&sortKeys.includes(action.value)){
    const key=action.value;
    const direction=state.sort.key===key?(state.sort.direction==='ascending'?'descending':'ascending'):key==='distance'?'ascending':'descending';
    state.sort={key,direction};state.pages.candidates=1;
   }
   if(action.type==='detail'){
    rowFocus=state.detailCode||action.value;
    state.detailCode=state.detailCode===action.value?null:action.value;
    if(state.detailCode)rowFocus=state.detailCode;
   }
   if(action.type==='strategy'&&strategies.includes(action.value))state.strategy=action.value;
   if(action.type==='shape')state.shape=action.value;
   if(action.type==='query'){state.query=String(action.value);state.lookupEnabled=true;}
   if(action.type==='combination'){
    const filters=filterView.normalize(action.value);
    if(!filters)return false;
    state.combination=filters;state.pages.candidates=1;
   }
   if(action.type==='reset-filters'){state.strategy='all';state.shape='all';state.query='';if(state.tab==='candidates')state.combination={...filterView.defaults};}
   if(['phase','strategy','shape','query','reset-filters'].includes(action.type))state.pages={candidates:1,tracking:1};
   if(action.type==='page'&&[1,-1].includes(action.value))state.pages[state.tab]+=action.value;
   render(action.type==='strategy'||action.type==='tab');
   if(['combination','phase','tab','restore-filters'].includes(action.type))void refreshFilterEvidence();
   return true;
  }
  async function refresh(){
   if(destroyed||suspended||doc.hidden)return;
   controller?.abort();env.clearTimeout(deadline);const token=++sequence,active=new AbortController();controller=active;
   state.loading=true;render();deadline=env.setTimeout(()=>active.abort(),state.reports[state.phase]?10000:20000);
   try{
    const response=await env.fetch('/api/a-share-daily/workbench',{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:active.signal});
    if(!response.ok)throw Error('选股读取失败（HTTP '+response.status+'），保留上次结果。');
    const value=validate(await response.json(),state.reports);if(destroyed||token!==sequence)return;
    for(const phase of phases){
     state.slots[phase]=value[phase];
     const next=value[phase].data;
     if(!next)continue;
     if(state.phase===phase&&state.reports[phase]?.generation!==next.generation){state.pastMode='auto';state.detailCode=null;}
     state.reports[phase]=next;
    }
    const a14=value.a14.data;
    for(const track of a14?.tracks||[])if(hasObservationBinding(a14)||!state.a14Tracks.has(track.id))state.a14Tracks.set(track.id,track);
    state.institutions=value.institutions;
    state.progress=value.progress||null;
    if(phases.some(phase=>value[phase].status==='ready'))state.chartErrors.clear();
    state.readAt=new Date(now()).toISOString();state.error=null;
   }catch(error){if(!destroyed&&token===sequence)state.error=error.name==='AbortError'?'选股读取超时，保留上次结果。':error.message;}
   finally{if(token===sequence){env.clearTimeout(deadline);deadline=null;controller=null;state.loading=false;if(!destroyed)render();}}
   if(token===sequence)await Promise.all([el('live-status')?refreshLive():null,refreshFilterEvidence()]);
  }
  async function refreshFilterEvidence(){
   const close=state.reports.close,host=el('combination');
   if(!close||destroyed||suspended||doc.hidden||state.tab!=='candidates'||!host.open&&!filterView.needsEvidence(state.combination))return;
   const {generation}=close;
   if(filterRequest?.generation===generation)return;
   if(state.filterEvidence.generation===generation&&now()<state.filterEvidence.nextRead)return;
   filterRequest?.controller.abort();
   const active={generation,controller:new AbortController()};filterRequest=active;
   if(state.filterEvidence.generation!==generation)state.filterEvidence={generation,status:'loading',snapshot:null,nextRead:0};
   render();
   const timeout=env.setTimeout(()=>active.controller.abort(),7000);
   let result=null;
   try{
    const response=await env.fetch('/api/a-share-daily/filter-evidence',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:active.controller.signal});
    if(response.ok)result=filterView.readEvidence(await response.json(),close,now());
   }catch{}finally{
    env.clearTimeout(timeout);
    if(filterRequest===active){
     filterRequest=null;
     if(state.reports.close?.generation===generation){
      const status=result?.status||'unavailable';
      state.filterEvidence={generation,status,snapshot:result?.snapshot||state.filterEvidence.snapshot,nextRead:status==='ready'?Infinity:now()+120000};
      if(!destroyed)render();
     }
    }
   }
  }
  async function refreshLive(){
   liveController?.abort();
   const active=new AbortController();liveController=active;
   const timeout=env.setTimeout(()=>active.abort(),7000);
   try{
    const response=await env.fetch('/api/a-share-daily/intraday-live',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:active.signal});
    if(!response.ok)throw Error('行情读取失败');
    const data=validateLive(await response.json(),now());
    if(liveController===active)Object.assign(state.live,data,{readAt:new Date(now()).toISOString()});
   }catch{if(liveController===active)state.live.status='unavailable';}
   finally{
    env.clearTimeout(timeout);
    if(liveController===active){liveController=null;if(!destroyed)render();}
   }
  }
  function stop(){env.clearInterval(poll);poll=null;env.clearTimeout(deadline);deadline=null;env.clearTimeout(expiry);expiry=null;controller?.abort();controller=null;liveController?.abort();liveController=null;filterRequest?.controller.abort();filterRequest=null;cancelLookup();sequence++;state.loading=false;}
  function start(){if(!destroyed&&!suspended&&!doc.hidden&&poll===null)poll=env.setInterval(()=>refresh(),60000);}
  for(const key of ['phase','strategy','shape'])listen(el(key),'change',()=>dispatch({type:key,value:el(key).value}));
  listen(el('combination'),'toggle',()=>{if(el('combination').open)void refreshFilterEvidence();});
  for(const [id,key] of Object.entries(combinationFields)){
   const field=el(id),numeric=['minAmountWan','maxMa20Deviation','minRoe'].includes(key);
   function applyField(event){
    const value=field.value;
    if(numeric&&field.validity?.badInput)return;
    const selected=numeric?(value===''?null:Number(value)*(key==='minAmountWan'?10000:1)):key==='positiveProfit'?value==='positive':value;
    if(selected===state.combination[key])return;
    if(!dispatch({type:'combination',value:{...state.combination,[key]:selected}})&&event.type==='change'){field.reportValidity?.();render();}
   }
   listen(field,'change',applyField);
   if(numeric)listen(field,'input',applyField);
  }
  listen(el('query'),'compositionstart',()=>{composing=true;cancelLookup();renderLookup();});
  listen(el('query'),'compositionend',()=>{composing=false;dispatch({type:'query',value:el('query').value});});
  listen(el('query'),'input',event=>{if(!composing&&!event.isComposing)dispatch({type:'query',value:el('query').value});});
  listen(el('reset-filters'),'click',()=>{dispatch({type:'reset-filters'});el('query').focus();});
  listen(el('past'),'click',()=>dispatch({type:'past'}));
  if(el('live-toggle'))listen(el('live-toggle'),'change',()=>dispatch({type:'live',value:el('live-toggle').checked}));
  for(const key of sortKeys)if(el('sort-'+key))listen(el('sort-'+key),'click',()=>dispatch({type:'sort',value:key}));
  listen(el('close-detail'),'click',()=>dispatch({type:'detail',value:null}));
  listen(el('details'),'keydown',event=>{if(event.key==='Escape'&&state.detailCode){event.preventDefault();dispatch({type:'detail',value:null});}});
  if(desktop)listen(desktop,'change',()=>{state.detailCode=null;render();});
  for(const tab of ['candidates','tracking']){
   listen(el(tab+'-tab'),'click',()=>dispatch({type:'tab',value:tab}));
   listen(el(tab+'-prev'),'click',()=>dispatch({type:'page',value:-1}));
   listen(el(tab+'-next'),'click',()=>dispatch({type:'page',value:1}));
  }
  listen(el('tabs'),'keydown',event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();dispatch({type:'tab',value:event.key==='Home'?'candidates':event.key==='End'?'tracking':state.tab==='candidates'?'tracking':'candidates'});el(state.tab+'-tab').focus();}});
  listen(el('filter-form'),'submit',event=>event.preventDefault());listen(el('refresh'),'click',refresh);
  listen(doc,'visibilitychange',()=>{if(doc.hidden)stop();else{render();refresh();start();}});
  listen(env,'pagehide',()=>{suspended=true;stop();});listen(env,'pageshow',event=>{if(!suspended&&!event.persisted)return;suspended=false;render();refresh();start();});
  render();if(options.autoLoad!==false)refresh();start();
  return {refresh,dispatch,getState:()=>state,getCombinationFilters:()=>({...state.combination}),
   applyCombinationFilters(value){
    const applied=dispatch({type:'combination',value});
    if(applied&&filterView.hasFilters(state.combination))el('combination').open=true;
    return applied;
   },
   destroy(){destroyed=true;stop();insights?.destroy();for(const remove of listeners)remove();state.cards.clear();}};
 }
 return {schema,version,validate,validateReport,stockMatcher,selectRows,selectTracks,mergeTracking,groupRows,defaultPhase,observationLabel,mount};
});
