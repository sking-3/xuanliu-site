'use strict';
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./stock-desk-filters.js'):root.BooksStockDeskFilters);
 if(typeof module==='object'&&module.exports)module.exports=api;
 else{
  root.BooksStockDeskResearch=api;
  if(root.document&&root.BooksStockDeskApp)root.BooksStockDeskResearchApp=api.mount(root.document,root.BooksStockDeskApp);
 }
})(globalThis,filters=>{
 const storageKey='books.stock-desk.research.v1',version=1,maxPresets=20,maxWatch=100;
 const phases=['close','a14'],strategies=['all','trend','short-term','institution','t-plan'];
 const sortKeys=['priority','distance','amount','change','state'],sortDirections=['ascending','descending'];
 const localNote='方案与自选保存在当前浏览器。';
 const boardCodes={SH:/^(?:600|601|603|605)\d{3}$/,SZ:/^(?:000|001|002|003)\d{3}$/};
 const dateText=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
 const timeText=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const clean=(value,max)=>typeof value==='string'&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value);
 const emptyData=()=>({version,presets:[],watches:[]});
 const validTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
 const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&validTime(value+'T00:00:00Z')&&new Date(value).toISOString().slice(0,10)===value;
 const displayTime=value=>validTime(value)?timeText.format(new Date(value)):'—';
 const num=(value,digits=2)=>Number.isFinite(value)?value.toLocaleString('zh-CN',{maximumFractionDigits:digits}):'—';

 function stockCode(value){
  if(typeof value!=='string')return null;
  const text=value.normalize('NFKC').trim().toUpperCase();
  const suffix=/^(\d{6})(?:\.(SH|SZ))?$/.exec(text),prefix=/^(SH|SZ)(\d{6})$/.exec(text);
  if(!suffix&&!prefix)return null;
  const digits=suffix?suffix[1]:prefix[2],market=boardCodes.SH.test(digits)?'SH':boardCodes.SZ.test(digits)?'SZ':null;
  return market&&(!suffix?.[2]||suffix[2]===market)&&(!prefix||prefix[1]===market)?digits+'.'+market:null;
 }

 function normalizedPreset(value){
  const {phase,strategy,shape,query,sort,combination,liveEnabled}=value||{};
  const normalized=filters.normalize(combination);
  if(!phases.includes(phase)||!strategies.includes(strategy)||!clean(shape,220)||!shape||!clean(query,48)||
     !sortKeys.includes(sort?.key)||!sortDirections.includes(sort?.direction)||typeof liveEnabled!=='boolean'||!normalized)return null;
  return {phase,strategy,shape,query,sort:{key:sort.key,direction:sort.direction},combination:normalized,liveEnabled};
 }

 function readStorage(storage){
  let raw;
  try{if(!storage)return {data:emptyData(),status:'unavailable'};raw=storage.getItem(storageKey);}
  catch{return {data:emptyData(),status:'unavailable'};}
  if(raw===null)return {data:emptyData(),status:'ready'};
  const data=emptyData();
  let stored;
  try{if(typeof raw==='string'&&raw.length<=96*1024)stored=JSON.parse(raw);}
  catch{return {data,status:'invalid'};}
  if(stored?.version!==version||!Array.isArray(stored.presets)||!Array.isArray(stored.watches))return {data,status:'invalid'};
  let invalid=stored.presets.length>maxPresets||stored.watches.length>maxWatch;
  for(const entry of stored.presets.slice(0,maxPresets)){
   const name=entry?.name,value=normalizedPreset(entry?.value);
   if(clean(name,36)&&name&&name.trim()===name&&value&&!data.presets.some(item=>item.name===name))data.presets.push({name,value});
   else invalid=true;
  }
  for(const entry of stored.watches.slice(0,maxWatch)){
   const code=stockCode(entry?.code),label=entry?.label;
   if(code&&clean(label,48)&&!data.watches.some(item=>item.code===code))data.watches.push({code,label});
   else invalid=true;
  }
  return {data,status:invalid?'invalid':'ready'};
 }

 function mount(doc,desk,options={}){
  const el=id=>doc.getElementById('stock-desk-'+id),env=doc.defaultView||globalThis;
  if(!el('saved')||!el('replay')||!desk)return null;
  let storage;
  try{storage=Object.hasOwn(options,'storage')?options.storage:env.localStorage;}catch{}
  const fetchSource=options.fetch||env.fetch.bind(env),now=options.now||Date.now,listeners=[];
  let local=readStorage(storage);
  const text=(tag,value)=>{const node=doc.createElement(tag);node.textContent=value;return node;};
  const listen=(node,event,handler)=>{node.addEventListener(event,handler);listeners.push(()=>node.removeEventListener(event,handler));};
  const savedNote=value=>{el('saved-status').textContent=value;};
  function storageNote(){
   savedNote(local.status==='unavailable'?'无法读取当前浏览器的本机存储。':local.status==='invalid'?'部分本机方案或自选无法读取。':localNote);
  }
  function selectOptions(id,placeholder,rows,selected){
   const select=el(id),entries=[{value:'',label:placeholder},...rows];
   select.replaceChildren(...entries.map(({value,label})=>{const option=text('option',label);option.value=value;return option;}));
   select.value=entries.some(entry=>entry.value===selected)?selected:'';
  }
  function savedButtons(){
   const preset=!el('preset-list').value,watch=!el('watch-list').value;
   el('load-preset').disabled=preset;el('delete-preset').disabled=preset;
   el('open-watch').disabled=watch;el('delete-watch').disabled=watch;
  }
  function renderSaved(preset=el('preset-list').value,watch=el('watch-list').value){
   selectOptions('preset-list',local.data.presets.length?'请选择方案':'暂无保存',local.data.presets.map(({name})=>({value:name,label:name})),preset);
   selectOptions('watch-list',local.data.watches.length?'请选择自选股':'暂无自选',local.data.watches.map(({code,label})=>({value:code,label:label?label+' '+code:code})),watch);
   savedButtons();
  }
  function publishWatch(){desk.dispatch({type:'watchlist',value:local.data.watches.map(item=>item.code)});}

  function save(change,message,{preset,watch,watchChanged=false}={}){
   const latest=readStorage(storage);
   if(latest.status==='unavailable'){savedNote('无法写入本机存储。');return false;}
   const issue=change(latest.data);
   if(issue){savedNote(issue);return false;}
   try{storage.setItem(storageKey,JSON.stringify(latest.data));}
   catch{savedNote('本机存储写入失败，当前保存内容未提交。');return false;}
   local={data:latest.data,status:'ready'};
   renderSaved(preset,watch);
   if(watchChanged)publishWatch();
   savedNote(message);
   return true;
  }

  function savePreset(){
   const name=el('preset-name').value.normalize('NFKC').trim();
   if(!name||!clean(name,36)){savedNote('请输入 1 至 36 字的方案名称。');return;}
   const {phase,strategy,shape,query,sort,live}=desk.getState();
   const value=normalizedPreset({phase,strategy,shape,query,sort,combination:desk.getCombinationFilters(),liveEnabled:live?.enabled});
   if(!value){savedNote('当前筛选条件无法保存。');return;}
   save(data=>{
    const index=data.presets.findIndex(item=>item.name===name);
    if(index>=0)data.presets[index]={name,value};
    else if(data.presets.length>=maxPresets)return '本机最多保存 '+maxPresets+' 个方案。';
    else data.presets.push({name,value});
   },'已保存「'+name+'」。',{preset:name});
  }
  function applyPreset(){
   const preset=local.data.presets.find(item=>item.name===el('preset-list').value);
   if(!preset)return;
   const applied=desk.dispatch({type:'restore-filters',value:normalizedPreset(preset.value)});
   savedNote(applied===false?'当前页面无法应用该方案。':'已应用「'+preset.name+'」。');
  }
  function removePreset(){
   const name=el('preset-list').value;
   if(name)save(data=>{data.presets=data.presets.filter(item=>item.name!==name);},'已删除「'+name+'」。',{preset:''});
  }
  function addWatch(input,label=''){
   const code=stockCode(input);
   if(!code){savedNote('请输入有效的沪深主板代码，例如 000792.SZ。');return false;}
   return save(data=>{
    const existing=data.watches.find(item=>item.code===code),name=clean(label,48)?label.trim():'';
    if(existing){if(name)existing.label=name;return;}
    if(data.watches.length>=maxWatch)return '本机最多保存 '+maxWatch+' 只自选股。';
    data.watches.push({code,label:name});
   },'已将 '+code+' 加入本机自选。',{watch:code,watchChanged:true});
  }
  function removeWatch(code){
   if(!code)return;
   save(data=>{data.watches=data.watches.filter(item=>item.code!==code);},'已从本机自选移除 '+code+'。',{watch:'',watchChanged:true});
  }

  const replay=mountReplay({doc,env,el,text,listen,fetchSource,now});
  listen(el('save-preset'),'click',savePreset);
  listen(el('load-preset'),'click',applyPreset);
  listen(el('delete-preset'),'click',removePreset);
  listen(el('preset-list'),'change',savedButtons);
  listen(el('watch-list'),'change',savedButtons);
  listen(el('add-watch'),'click',()=>{if(addWatch(el('watch-code').value))el('watch-code').value='';});
  listen(el('open-watch'),'click',()=>{
   const code=el('watch-list').value;
   if(code&&desk.dispatch({type:'lookup-watch',value:code})!==false)savedNote('正在候选中查找 '+code+'。');
  });
  listen(el('delete-watch'),'click',()=>removeWatch(el('watch-list').value));
  listen(el('results'),'click',event=>{
   const button=event.target.closest?.('[data-stock-desk-watch]'),code=stockCode(button?.dataset.watchCode);
   if(!code)return;
   if(local.data.watches.some(item=>item.code===code))removeWatch(code);
   else addWatch(code,button.dataset.watchName);
  });
  listen(env,'storage',event=>{
   if(event.key!==null&&event.key!==storageKey)return;
   local=readStorage(storage);renderSaved();publishWatch();storageNote();
  });
  renderSaved();publishWatch();storageNote();
  return {destroy(){replay.cancel();for(const remove of listeners)remove();}};
 }

 const replaySchema='books.a-share.replay.v1',replayStatus=['ready','partial','no_observations','not_collected','unavailable'];
 const eventLabels={below:'低于突破观察价',at_reference:'等于突破观察价',first_above:'首个快照已在观察价上方',break:'快照间观察到突破',invalid:'低于失效参考位',reference:'历史参考',basis_mismatch:'前收基准不一致'};
 const scopeLabels={as_known:'当时有效条件',assumed_threshold:'按假设延续观察位',reference:'仅作参考'};
 const setupLabels={'trend-pullback':'上升结构回踩收复','trend-continuation':'趋势延续观察','range-support':'箱体支撑观察','support-reclaim':'支撑收复观察'};
 const familyLabels={'entry-confirmation-16':'关键 K 复核','key-k-entry-16':'关键 K','daily-setup-watch':'日线形态','close-limitup-watch':'近涨停观察',
  'institution-disclosure-watch':'机构披露观察','viprasol-original-long-next-open-13':'Viprasol 趋势观察'};
 function conditionLabel(row){
  if(typeof row.setupId!=='string'||!row.setupId)return '—';
  const date=/(?:^|:)(\d{4}-\d{2}-\d{2})$/.exec(row.setupId)?.[1];
  const key=row.setupId.split(':',1)[0];
  const label=Object.hasOwn(setupLabels,key)?setupLabels[key]:Object.hasOwn(familyLabels,row.familyId)?familyLabels[row.familyId]:'观察条件';
  return date?label+' · '+date:label;
 }
 const tradeLabels={no_eligible_entry:'本时段未形成可模拟的买入记录。',waiting_next_quote:'已观察到突破，所选时段内尚无后续归档报价用于估算买入。',
  waiting_next_session:'已估算买入，下一交易日开盘报价待核。',partial:'部分记录的下一交易日开盘报价待核。',complete:'已按下一交易日开盘留档估算卖出。'};

 function validReplay(value,query){
  if(value?.schema!==replaySchema||!replayStatus.includes(value.status)||value.until!==query.until||value.code!==query.code||
     !(value.day===null||validDay(value.day))||query.day&&value.day!==query.day||
     !Array.isArray(value.availableDays)||value.availableDays.length>35||!value.availableDays.every(validDay)||
     !Array.isArray(value.events)||value.events.length>360||!value.events.every(row=>row&&stockCode(row.code)===row.code&&Object.hasOwn(eventLabels,row.state)&&Object.hasOwn(scopeLabels,row.scope))||
     value.simulation?.enabled!==query.simulate||!Array.isArray(value.simulation.trades)||value.simulation.trades.length>80||
     !value.simulation.trades.every(row=>row&&stockCode(row.code)===row.code&&row.entry&&(!row.exit||typeof row.exit==='object')))return false;
  const count=value=>Number.isSafeInteger(value)&&value>=0;
  const coverage=value.coverage;
  return coverage&&[coverage.snapshots,coverage.observed,coverage.targets,coverage.rejected,value.simulation.totalTrades].every(count)&&
   [coverage.marketTargets,coverage.marketTotal].every(value=>value===undefined||count(value));
 }

 function replayTable(doc,text,label,headers,records){
  const wrap=doc.createElement('div');wrap.className='stock-desk-table-wrap';
  const table=doc.createElement('table');table.className='stock-desk-candidate-table';table.setAttribute('aria-label',label);
  const head=doc.createElement('thead'),titles=doc.createElement('tr'),body=doc.createElement('tbody');
  for(const title of headers){const cell=text('th',title);cell.setAttribute('scope','col');titles.append(cell);}
  for(const {values,detail} of records){
   const row=doc.createElement('tr'),label=text('th',values[0]);label.setAttribute('scope','row');row.append(label);
   for(const [index,value] of values.slice(1).entries()){
    const cell=text('td',value);if(index===0&&detail)cell.title=detail;row.append(cell);
   }
   body.append(row);
  }
  head.append(titles);table.append(head,body);wrap.append(table);return wrap;
 }

 function renderReplay(doc,text,el,value){
  const {availableDays,coverage,status,events,simulation,day,until,method}=value,result=el('replay-result');
  el('replay-days').textContent=availableDays.length?'有归档的日期 · '+availableDays.join('、'):'暂无可选归档日期。';
  const outcome={
   ready:'已读取盘中归档。',partial:'归档或报价覆盖不完整，以下是已核验的观察记录。',
   no_observations:value.code?'所选股票在这段已归档时段内没有报价。':
    coverage.a14Snapshots?'14:00 复核已完成，本批没有保留候选。':'已读归档内没有可核验报价。',unavailable:'盘中归档暂时无法读取，可重新提交。',
   not_collected:!day?'暂无已保存的盘中归档。':availableDays.includes(day)?'该日截至 '+until+' 还没有可核验的归档。':day+' 截至 '+until+' 未读到盘中归档。'
  };
  el('replay-status').textContent=outcome[status];
  const children=[];
  if(coverage.snapshots){
   const captures=Number.isInteger(coverage.continuousSnapshots)?'盘中快照 '+coverage.continuousSnapshots+' 份 · 14:00 复核 '+coverage.a14Snapshots+' 份':'归档 '+coverage.snapshots+' 份';
   const parts=['来源 腾讯公开行情',captures,'有报价 '+coverage.observed+' 只'];
   if(coverage.a14Snapshots)parts.push('14:00 保留 '+coverage.a14Observed+' / '+coverage.a14Targets+' 只');
   if(coverage.marketTotal)parts.push('单次最多请求 '+coverage.marketTargets+' / '+coverage.marketTotal+' 只候选');
   else parts.push('单次请求最多 '+coverage.targets+' 只');
   if(validTime(coverage.from)&&validTime(coverage.to))parts.push('行情时间 '+displayTime(coverage.from)+' 至 '+displayTime(coverage.to)+' 北京');
   if(coverage.rejected)parts.push('未纳入 '+coverage.rejected+' 份');
   const summary=text('p',parts.join(' · '));summary.className='stock-desk-source';children.push(summary);
  }
  if(events.length){
   const records=events.map(row=>({values:[row.code,(row.kind==='a14'?'14:00 复核 · ':'')+(row.state==='reference'&&!row.setupId?'有报价，暂无对应条件':eventLabels[row.state]),scopeLabels[row.scope],
    conditionLabel(row),num(row.price,4),num(row.trigger,4),num(row.invalidation,4),displayTime(row.sourceAt),displayTime(row.capturedAt)],
    detail:[validTime(row.knownAt)?'条件已知 '+displayTime(row.knownAt)+' · 有效至 '+displayTime(row.activeUntil)+' 北京':null,row.setupId?'归档编号 '+row.setupId:null].filter(Boolean).join(' · ')}));
   children.push(replayTable(doc,text,'盘中快照观察记录',['股票','快照状态','条件类型','条件','行情价','突破观察价','失效参考位','行情时间（北京）','归档时间（北京）'],records));
  }
  if(simulation.enabled&&coverage.snapshots){
   children.push(text('h3','做多模拟 · T+1'));
   const cost=[simulation.buyCostRate,simulation.sellCostRate].every(Number.isFinite)?' · 买入成本 '+num(simulation.buyCostRate*100)+'% · 卖出成本 '+num(simulation.sellCostRate*100)+'%':'';
   children.push(text('p',(tradeLabels[simulation.status]||'等待核验模拟结果。')+cost));
   if(simulation.trades.length){
    const records=simulation.trades.map(row=>({values:[row.code,scopeLabels[row.scope]||'—',num(row.entry.price,4),displayTime(row.entry.sourceAt),
     row.nextSession||'待核',row.exit?num(row.exit.price,4):row.exitReason==='opening_basis_unverified'?'前收基准待核':'开盘报价待核',row.exit?displayTime(row.exit.sourceAt):'—',
     Number.isFinite(row.grossReturnPercent)?num(row.grossReturnPercent)+'%':'—',Number.isFinite(row.netReturnPercent)?num(row.netReturnPercent)+'%':'—'],
     detail:'买入归档 '+displayTime(row.entry.capturedAt)+(row.exit?' · 卖出归档 '+displayTime(row.exit.capturedAt):'')+' 北京'}));
    children.push(replayTable(doc,text,'T+1 做多模拟记录',['股票','模拟依据','估算买入价','买入行情时间（北京）','下一交易日','估算卖出价','卖出行情时间（北京）','毛收益率','扣成本收益率'],records));
   }
   if(simulation.totalTrades>simulation.trades.length)children.push(text('p','已显示 '+simulation.trades.length+' 条，共 '+simulation.totalTrades+' 条模拟记录。'));
  }
  if(coverage.snapshots){
   const keys=simulation.enabled?['sampling','break','assumedThreshold','entry','exit','costs']:['sampling','break'];
   const copy=keys.map(key=>method?.[key]).filter(value=>clean(value,250)&&value);
   if(copy.length){const list=doc.createElement('ul');list.className='stock-desk-source';list.append(...copy.map(line=>text('li',line)));children.push(list);}
  }
  result.replaceChildren(...children);
 }

 function mountReplay({doc,env,el,text,listen,fetchSource,now}){
  const details=el('replay'),form=el('replay-form'),result=el('replay-result'),status=el('replay-status'),dayInput=el('replay-day');
  let request=null;
  function cancel(){
   if(!request)return;
   request.controller.abort();env.clearTimeout(request.timer);request=null;result.setAttribute('aria-busy','false');
  }
  async function read(automatic=false){
   cancel();result.replaceChildren();
   const day=dayInput.value||null,until=el('replay-until').value,typed=el('replay-code').value.trim();
   const code=typed?stockCode(typed):null,simulate=el('replay-simulate').checked;
   if((day||!automatic)&&(!validDay(day)||day>dateText.format(new Date(now())))){status.textContent='请选择今天或以前的有效日期。';return;}
   if(!/^\d{2}:[0-5]\d$/.test(until)||until<'09:30'||until>'15:00'){status.textContent='截至时间需为北京时间 09:30 至 15:00。';return;}
   if(typed&&!code){status.textContent='请输入有效的沪深主板代码，或留空。';return;}
   const controller=new AbortController(),active={controller,timer:null};request=active;
   active.timer=env.setTimeout(()=>controller.abort(),12_000);
   status.textContent='正在读取已保存的盘中归档…';result.setAttribute('aria-busy','true');
   const query=new URLSearchParams({until});
   if(day)query.set('day',day);if(code)query.set('code',code);if(simulate)query.set('simulate','1');
   try{
    const response=await fetchSource('/api/a-share-daily/replay?'+query,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
    if(!response.ok)throw Error('replay response');
    const data=await response.json();
    if(request!==active)return;
    if(controller.signal.aborted||!validReplay(data,{day,until,code,simulate}))throw Error('replay response');
    if(!day)dayInput.value=data.day||dateText.format(new Date(now()));
    renderReplay(doc,text,el,data);
   }catch{
    if(request===active)status.textContent='盘中归档读取失败，可重新提交。';
   }finally{
    env.clearTimeout(active.timer);
    if(request===active){request=null;result.setAttribute('aria-busy','false');}
   }
  }
  listen(details,'toggle',()=>{if(details.open)void read(true);else cancel();});
  listen(form,'submit',event=>{event.preventDefault();void read();});
  listen(form,'input',()=>{cancel();result.replaceChildren();status.textContent='条件已修改，提交后重新读取。';});
  listen(env,'pagehide',cancel);
  if(details.open)void read(true);
  return {cancel};
 }

 return {mount,storageKey,stockCode};
});
