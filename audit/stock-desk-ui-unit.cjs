'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const ui=require('../screening/stock-desk-controller.js');
const clone=value=>JSON.parse(JSON.stringify(value)),settle=async()=>{for(let i=0;i<4;i++)await new Promise(setImmediate);};
const batch=()=>({generation:'2026-11-25-123',sourceId:'tickflow-free-forward-v1',day:'2026-11-25',asOf:'2026-11-25T07:00:00Z'});
const stats=()=>({sampleCount:61,meanReturnPercent:1.5,medianReturnPercent:.7,worstDrawdownPercent:8.3});
function observation(horizon,patch={}){return {horizon,targetDay:null,status:'pending',returnPercent:null,reason:'awaiting_completed_trading_session',checkedAt:'2026-11-25T08:30:00Z',...batch(),sourceFetchedAt:'2026-11-25T08:00:00Z',...patch};}
function row(code='600000.SH',patch={}){
 const source=batch();return {...source,id:code+':key-k:2026-11-25',code,name:code==='600000.SH'?'研究甲':'研究乙',familyId:'key-k-entry-16',ruleVersion:'frozen-v1',setupId:code+':2026-11-24',ruleIds:['regain-ma-20'],anchorDay:source.day,phase:'close',state:'near_B',qualified:true,sourceFetchedAt:'2026-11-25T07:10:00Z',actualDiscoveryAt:'2026-11-25T08:00:00Z',conditionKnownAfter:'2026-11-25T07:00:00Z',activeUntil:'2026-11-26T01:30:00Z',firstSeenAt:'2026-11-25T08:30:00Z',reference:{close:10,trigger:10.1,invalidation:9.5},chartUrls:Object.fromEntries([60,120].map(window=>[window,'/api/a-share-daily/entry-current-chart?'+new URLSearchParams({generation:source.generation,code,setup:'2026-11-24',window:String(window)})])),reasons:[],research:{rules:[{id:'regain-ma-20',label:'收回20日线',status:'effective',fit:stats(),recent:stats(),validation:stats()}]},observations:Object.fromEntries([1,2,3].map(h=>[h,observation(h)])),...patch};
}
function report(phase='close'){
 const rows=[row(),row('000001.SZ',{qualified:false,state:'triggered_B',reasons:['独立留出验证未通过'],strategy:'short-term'})];
 for(const [index,item]of rows.entries()){item.phase=phase;item.id=phase+':'+item.id;if(phase==='a14')Object.assign(item,{familyId:'entry-confirmation-16',qualified:false,historyGeneration:'2026-11-24-123',historySourceId:'tickflow-free-forward-v1',firstSeenAt:'2026-11-25T06:00:30Z',actualDiscoveryAt:'2026-11-25T06:00:30Z',conditionKnownAfter:'2026-11-25T06:00:30Z',asOf:'2026-11-25T06:00:0'+index+'Z',quoteSourceAt:'2026-11-25T06:00:0'+index+'Z',sourceFetchedAt:'2026-11-25T06:00:30Z',receivedAt:'2026-11-25T06:00:30Z',activeUntil:'2026-11-25T07:00:00Z',chartUrls:Object.fromEntries([60,120].map(window=>[window,'/api/a-share-daily/a14-chart?'+new URLSearchParams({day:item.day,code:item.code,window:String(window)})]))});}
 return {schema:'books.a-share.opportunity-workbench.v1',version:ui.version,completed:true,datasetBound:true,...batch(),...(phase==='a14'?{asOf:rows[0].asOf,historyGeneration:rows[0].historyGeneration,historySourceId:rows[0].historySourceId}:{}),computedAt:phase==='a14'?'2026-11-25T06:01:00Z':'2026-11-25T08:30:00Z',marketContext:{regime:'mixed_or_range'},current:rows,tracks:rows.map(item=>{const original=clone(item);delete original.firstSeenAt;return {id:item.id,firstSeenAt:item.firstSeenAt,original,observations:clone(item.observations)};}),summary:{candidateCount:rows.length}};
}
const priorClose=()=>({...JSON.parse(JSON.stringify(report()).replaceAll('2026-11-24','2026-11-23').replaceAll('2026-11-25','2026-11-24').replaceAll('2026-11-26','2026-11-25')),version:ui.version});
function envelope(){return {schema:ui.schema,close:{status:'ready',data:report()},a14:{status:'not_collected',reason:'14:00候选尚未采集。',data:null},institutions:{status:'not_collected',reason:'机构披露尚未采集。',checkedAt:null,byCode:{}},attempt:{status:'ready'}};}
class Target{
 constructor(){this.events=new Map();}
 addEventListener(type,fn){if(!this.events.has(type))this.events.set(type,new Set());this.events.get(type).add(fn);}
 removeEventListener(type,fn){this.events.get(type)?.delete(fn);}
 dispatchEvent(event){for(const fn of this.events.get(event.type)||[])fn({...event,target:this,preventDefault:event.preventDefault||(()=>{})});}
}
class Element extends Target{
 constructor(tag='div'){super();this.tagName=tag;this.children=[];this.parentNode=null;this.dataset={};this.attrs={};this.own='';this.value='';this.hidden=false;this.disabled=false;this.open=false;}
 get textContent(){return this.own+this.children.map(node=>node.textContent).join('');}
 set textContent(value){this.replaceChildren();this.own=String(value);}
 get firstElementChild(){return this.children[0]||null;}
 append(...nodes){for(const node of nodes){if(node.parentNode){const old=node.parentNode.children;old.splice(old.indexOf(node),1);}node.parentNode=this;this.children.push(node);}}
 replaceChildren(...nodes){for(const node of this.children)node.parentNode=null;this.children=[];this.own='';this.append(...nodes);}
 setAttribute(name,value){this.attrs[name]=String(value);}
 getAttribute(name){return this.attrs[name]??null;}
 removeAttribute(name){delete this.attrs[name];}
 querySelector(selector){return find(this,node=>{if(['thead','summary'].includes(selector))return node.tagName===selector;const attr=selector.match(/^\[([^\]]+)\]$/);if(attr)return Object.hasOwn(node.attrs,attr[1]);const option=selector.match(/^option\[value="([^"]+)"\]$/);return option&&node.tagName==='option'&&node.value===option[1];});}
 cloneNode(deep){const node=new Element(this.tagName);node.dataset={...this.dataset};node.attrs={...this.attrs};node.own=this.own;node.value=this.value;if(deep)for(const child of this.children)node.append(child.cloneNode(true));return node;}
 focus(){this.focused=true;}
}
function find(root,fn){if(fn(root))return root;for(const child of root.children){const node=find(child,fn);if(node)return node;}return null;}
function all(root,fn){const nodes=fn(root)?[root]:[];for(const child of root.children)nodes.push(...all(child,fn));return nodes;}
function template(){
 const root=new Element('article');root.setAttribute('data-stock-desk-card','');
 const watch=new Element('button');watch.setAttribute('data-stock-desk-watch','');root.append(watch);
 for(const name of ['name','code','stage','reason','position','plan','chart','source','research','institution']){const node=new Element(['research','institution'].includes(name)?'details':'div');node.setAttribute('data-stock-desk-'+name,'');if(['research','institution'].includes(name)){const summary=new Element('summary');summary.textContent=name==='research'?'个股研究':'机构披露';const body=new Element();body.setAttribute('data-stock-desk-'+name+'-body','');node.append(summary,body);for(const key of name==='research'?['ladder','analogue']:['event-review']){const detail=new Element();detail.setAttribute('data-stock-desk-'+key,'');node.append(detail);}}if(name==='plan')for(const key of ['title','levels','note']){const child=new Element(key==='title'?'h3':key==='levels'?'dl':'p');child.setAttribute('data-stock-desk-plan-'+key,'');node.append(child);}root.append(node);}
 const fragment=new Element();fragment.append(root);return {content:fragment};
}
function fixture(options={}){
 const env=new Target(),doc=new Target(),ids=new Map(),calls=[],intervals=new Map(),timeouts=new Map();let sequence=0,data=envelope(),response=null,live=options.live,clock=Date.parse('2026-11-25T09:00:00Z');
 const media=new Target();media.matches=!!options.desktop;env.matchMedia=()=>media;
 for(const id of ['','date','status','source','market-position','error','tabs','candidates-tab','tracking-tab','filter-form','filters','phase','strategy','shape','query','reset-filters','symbol-lookup','candidates','tracking','count','refresh','a14-report','a14-counts','a14-reasons','results','empty','tracking-count','tracking-rows','tracking-empty','past','today-date','today-close','today-close-detail','today-a14','today-a14-detail','table','table-rows','table-basis','candidate-layout','details','close-detail',...['amount','state','distance','change'].flatMap(key=>['sort','th','arrow'].map(prefix=>prefix+'-'+key)),...['candidates','tracking'].flatMap(tab=>['pages','page','prev','next'].map(name=>tab+'-'+name))])ids.set('stock-desk'+(id?'-'+id:''),new Element());
 for(const [id,tag] of [['combination','details'],['combination-fields','fieldset'],['combination-source','p'],['board','select'],['sector','select'],['min-amount','INPUT'],['max-deviation','INPUT'],['positive-profit','select'],['min-roe','INPUT']])ids.set('stock-desk-'+id,new Element(tag));
 const table=new Element('table'),head=new Element('thead');table.append(head,ids.get('stock-desk-tracking-rows'));
 if(options.live)for(const id of ['live-status','live-basis','live-toggle','live-price'])ids.set('stock-desk-'+id,new Element());
 for(const value of ['close','a14']){const option=new Element('option');option.value=value;ids.get('stock-desk-phase').append(option);}
 ids.set('stock-desk-card-template',template());
 env.setInterval=fn=>{const id=++sequence;intervals.set(id,fn);return id;};env.clearInterval=id=>intervals.delete(id);env.setTimeout=(fn,ms)=>{const id=++sequence;timeouts.set(id,{fn:()=>{timeouts.delete(id);fn();},ms});return id;};env.clearTimeout=id=>timeouts.delete(id);
 env.fetch=async(path,init)=>{calls.push({path,init});if(path.endsWith('/intraday-live'))return {ok:!!live,json:async()=>clone(live)};return response?response(path,init):{ok:true,json:async()=>clone(data)};};
 doc.hidden=false;doc.defaultView=env;doc.getElementById=id=>ids.get(id);doc.createElement=tag=>new Element(tag);doc.createElementNS=(ns,tag)=>new Element(tag);
 const component=ui.mount(doc,{autoLoad:options.autoLoad??false,now:()=>clock});
 const el=id=>ids.get('stock-desk'+(id?'-'+id:''));
 return {env,doc,component,calls,intervals,timeouts,el,table,setDesktop:matches=>{media.matches=matches;media.dispatchEvent({type:'change'});},setPayload:value=>data=value,setLive:value=>live=value,setResponse:fn=>response=fn,setNow:value=>clock=Date.parse(value),change:(id,value)=>{el(id).value=value;el(id).dispatchEvent({type:id==='query'?'input':'change'});},click:id=>el(id).dispatchEvent({type:'click'}),tick:async()=>{for(const fn of intervals.values())fn();await settle();}};
}
const cards=f=>all(f.el('results'),node=>node.tagName==='article');
const part=(card,name)=>card.querySelector('[data-stock-desk-'+name+']');
const lookupCalls=f=>f.calls.filter(({path})=>path.startsWith('/api/a-share-daily/symbol-search?'));
const evidenceCalls=f=>f.calls.filter(({path})=>path.startsWith('/api/a-share-daily/selection-evidence?'));
const combinationCalls=f=>f.calls.filter(({path})=>path==='/api/a-share-daily/filter-evidence');
const filterEnvelope=(byCode,changes={})=>({schema:'books.a-share.filter-evidence.v1',status:'ready',snapshot:{basisDay:batch().day,generation:batch().generation,
 readAt:'2026-11-25T08:48:00.000Z',sectorAt:'2026-11-24T08:05:00.000Z',sectorReadAt:'2026-11-25T08:47:00.000Z',financePeriod:'2026-09-30',financeReadAt:'2026-11-25T08:47:00.000Z',byCode,...changes}});
const openCombination=f=>{f.el('combination').open=true;f.el('combination').dispatchEvent({type:'toggle'});};
const lookupPayload=rows=>({schema:'books.a-share.symbol-search.v1',status:'ready',collectedAt:'2026-11-25T07:12:00Z',rows});
async function runSymbolLookup(f){
 const timer=[...f.timeouts.values()].find(({ms})=>ms===250);
 assert.ok(timer,'stock roster lookup is debounced');
 timer.fn();
 await settle();
}
function contextRow(kind='range-support',patch={}){
 const item=row('600002.SH',{id:'daily:'+kind,familyId:'daily-setup-watch',setupId:kind+':2026-11-25',ruleIds:[kind],state:'watch',qualified:false,strategy:'trend',reference:{close:10,trigger:10.5,invalidation:9.4},research:{rules:[],plan:{version:'daily-plan-v1',kind,label:'真实日线条件',modelState:kind==='range-support'?'existing_position_T_watch':'next_session_watch',signalDay:'2026-11-25',buyZone:{low:9.8,high:10.2},reduceZone:{low:11.5,high:12},trigger:10.5,invalidation:9.4,reason:['只使用形成时已知日线'],holdingRequired:kind==='range-support',qualified:false,actualFillVerified:false},position:{metrics:{return5:2,rangePosition60Percent:24,ma20Deviation:1.3},strength:{return20Percentile:85,return20Denominator:3000},limitUp:{status:'ready',consecutiveCount:0,atLimit:false,onePrice:false}}},...patch});
 item.chartUrls=Object.fromEntries([60,120].map(window=>[window,'/api/a-share-daily/context-chart?'+new URLSearchParams({generation:item.generation,code:item.code,kind,window:String(window)})]));return item;
}
function analogue(){
 const values=Array.from({length:16},(_,index)=>index*.2),stats={sampleCount:40,stockCount:12,signalDayCount:14,meanReturnPercent:1.2,medianReturnPercent:.8,positiveRate:.6,meanDrawdownPercent:2,worstDrawdownPercent:6,adequate:true,reasons:[]};
 return {key:'causal-key',label:'同类真实条件',regime:'sideways',positionBand:'low',horizons:{3:clone(stats),15:clone(stats)},path:{sampleCount:40,stockCount:12,signalDayCount:14,fromDay:'2026-01-02',toDay:'2026-11-01',median:values,p25:values.map(value=>value-1),p75:values.map(value=>value+1),adequate:true,reasons:[]},method:'historical_close_path_not_forecast_or_trade_return',currentRosterBias:true};
}

test('single workbench mount reads only the unified same-origin GET and retains the static source slots',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/api/a-share-daily/workbench');assert.deepEqual(Object.fromEntries(['method','credentials','cache','redirect'].map(key=>[key,f.calls[0].init[key]])),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error'});assert.equal(cards(f).length,2);assert.equal(f.el('filters').disabled,false);assert.equal(f.el('candidates-tab').disabled,false);assert.match(f.el('date').textContent,/2026-11-25/);assert.match(f.el('source').textContent,/来源时点.*计算.*页面读取/);assert.equal(f.timeouts.size,1);
});
test('candidate and tracking pages limit DOM work while filters and counts use the full batch',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 const payload=envelope(),report=payload.close.data;
 for(let i=1;i<=38;i++){
  const item=row(String(600000+i)+'.SH',{name:'分页样本 '+i});
  report.current.push(item);
  report.tracks.push({id:item.id,firstSeenAt:item.firstSeenAt,original:clone(item),observations:clone(item.observations)});
 }
 const alternate=row('600000.SH',{id:'additional-condition',ruleIds:['close-volume']});
 report.current.push(alternate);
 f.setPayload(payload);
 await f.component.refresh();
 assert.equal(cards(f).length,12);
 assert.equal(f.el('tracking-rows').children.length,0);
 assert.equal(f.el('count').textContent,'40 只 · 41 条条件');
 assert.equal(f.el('candidates-page').textContent,'第 1 / 4 页');
 assert.equal(f.el('candidates-prev').disabled,true);
 const initial=cards(f)[0],research=part(initial,'research'),range=find(part(initial,'chart'),node=>node.tagName==='select');
 research.open=true;research.dispatchEvent({type:'toggle'});
 range.value='120';range.dispatchEvent({type:'change'});
 f.click('candidates-next');
 f.click('candidates-next');
 assert.equal(f.el('candidates-page').textContent,'第 3 / 4 页');
 assert.ok(f.component.getState().cards.size<=24);
 assert.equal(f.component.getState().cards.has('close:600000.SH'),false);
 f.click('tracking-tab');
 assert.equal(cards(f).length,0);
 assert.equal(f.el('tracking-rows').children.length,30);
 assert.match(f.el('tracking-count').textContent,/40 只 · 40 条条件记录/);
 f.click('tracking-next');
 assert.equal(f.el('tracking-rows').children.length,10);
 assert.equal(f.el('tracking-page').textContent,'第 2 / 2 页');
 assert.equal(f.el('tracking-next').disabled,true);
 f.click('candidates-tab');
 assert.equal(f.el('candidates-page').textContent,'第 3 / 4 页');
 assert.equal(f.el('tracking-rows').children.length,0);
 f.click('candidates-next');
 assert.equal(cards(f).length,4);
 assert.equal(f.el('candidates-next').disabled,true);
 f.change('query','600038');
 assert.equal(f.el('count').textContent,'1 只 · 1 条条件');
 assert.equal(cards(f)[0].dataset.code,'600038.SH');
 assert.equal(f.el('candidates-pages').hidden,true);
 f.change('query','');
 assert.equal(f.el('candidates-page').textContent,'第 1 / 4 页');
 assert.equal(cards(f)[0].dataset.code,'600000.SH');
 assert.notEqual(cards(f)[0],initial);
 assert.equal(part(cards(f)[0],'research').open,true);
 assert.match(find(part(cards(f)[0],'chart'),node=>node.tagName==='img').getAttribute('src'),/window=120$/);
 f.click('tracking-tab');
 assert.equal(f.el('tracking-page').textContent,'第 1 / 2 页');
 f.click('tracking-next');
 report.tracks.splice(10);
 await f.component.refresh();
 assert.equal(f.el('tracking-rows').children.length,10);
 assert.equal(f.el('tracking-page').textContent,'第 1 / 1 页');
 assert.equal(f.el('tracking-pages').hidden,true);
});
test('initial non-BFCache pageshow does not duplicate or abort the automatic startup request',async t=>{
 const f=fixture({autoLoad:true});t.after(()=>f.component.destroy());assert.equal(f.calls.length,1);const initial=f.calls[0].init.signal;f.env.dispatchEvent({type:'pageshow',persisted:false});await settle();assert.equal(f.calls.length,1);assert.equal(initial.aborted,false);assert.equal(f.intervals.size,1);assert.equal(cards(f).length,2);assert.equal(f.el('error').hidden,true);f.env.dispatchEvent({type:'pagehide',persisted:true});f.env.dispatchEvent({type:'pageshow',persisted:true});await settle();assert.equal(f.calls.length,2);assert.equal(f.intervals.size,1);
});
test('mechanical B and its independent qualification are both visible with inline 15-session statistics',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();const [qualified,unqualified]=cards(f);assert.equal(part(qualified,'stage').textContent,'截至2026-11-25 收盘：接近 B 突破位 · 验证通过');assert.equal(part(unqualified,'stage').textContent,'截至2026-11-25 收盘：收盘条件已触发 · 未通过验证');assert.match(part(unqualified,'research-body').textContent,/未通过验证.*截至2026-11-25 收盘：收盘条件已触发.*独立留出验证未通过/);assert.match(part(qualified,'research-body').textContent,/样本 61.*15日平均变化 \+1.5%.*最差回撤 8.3%/);assert.equal(all(f.el('results'),node=>node.tagName==='a').length,0);assert.match(part(qualified,'institution-body').textContent,/尚未采集/);
 assert.match(part(qualified,'reason').textContent,/B 突破观察价 > 10.1 · S 失效参考位 < 9.5/);assert.match(part(qualified,'plan-levels').textContent,/B 突破观察价> 10.1S 失效参考位< 9.5/);assert.match(part(qualified,'plan-note').textContent,/越过 B 后仍须复核入场条件.*空仓跌破 S 就取消观察，有可卖持仓才考虑退出.*T\+1/);assert.equal(f.component.getState().reports.close.current[0].state,'near_B');assert.equal(f.component.getState().reports.close.current[1].state,'triggered_B');
});
test('duplicate-code conditions become one stock card after filtering without mixing representative references or charts',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),extra=row('600000.SH',{id:'close:second-setup',setupId:'600000.SH:2026-11-23',state:'triggered_B',qualified:false,ruleIds:['breakout-box'],reference:{close:10.25,trigger:10.2,invalidation:9.8},research:{rules:[{id:'breakout-box',label:'箱体突破',recent:stats(),validation:stats()}]}});extra.chartUrls=Object.fromEntries([60,120].map(window=>[window,'/api/a-share-daily/entry-current-chart?'+new URLSearchParams({generation:extra.generation,code:extra.code,setup:'2026-11-23',window:String(window)})]));data.close.data.current.push(extra);data.close.data.tracks.push({id:extra.id,firstSeenAt:extra.firstSeenAt,original:clone(extra),observations:clone(extra.observations)});f.setPayload(data);await f.component.refresh();assert.equal(cards(f).length,2);assert.equal(f.el('count').textContent,'2 只 · 3 条条件');const card=cards(f)[0];assert.equal(card.dataset.conditionId,extra.id);assert.equal(part(card,'stage').textContent,'截至2026-11-25 收盘：收盘条件已触发 · 未通过验证');assert.match(part(card,'reason').textContent,/参考价 10.25.*B 突破观察价 > 10.2.*S 失效参考位 < 9.8.*共 2 条条件/);assert.match(find(part(card,'chart'),node=>node.tagName==='img').getAttribute('src'),/setup=2026-11-23/);assert.match(part(card,'research-body').textContent,/其他条件.*同股不重复计数.*接近 B 突破位.*验证通过.*参考价 10.*B 突破观察价 > 10.1/s);
 part(card,'research').open=true;part(card,'research').dispatchEvent({type:'toggle'});f.change('shape','key-k-entry-16:regain-ma-20');assert.equal(cards(f)[0],card);assert.equal(part(card,'research').open,true);assert.match(part(card,'reason').textContent,/参考价 10 · B 突破观察价 > 10.1/);assert.match(find(part(card,'chart'),node=>node.tagName==='img').getAttribute('src'),/setup=2026-11-24/);f.change('shape','all');f.click('tracking-tab');assert.match(f.el('tracking-count').textContent,/2 只 · 3 条条件记录/);assert.equal(f.el('tracking-rows').children.length,3);
});
test('representative order is mechanical state then qualification then nearest trigger, without mutating source rows',()=>{
 const a=row(),b=row('600000.SH',{id:'second',state:'triggered_B',qualified:false}),c=row('600000.SH',{id:'third',state:'triggered_B',qualified:true,reference:{close:10.3,trigger:10.1,invalidation:9.5}}),d=row('600000.SH',{id:'fourth',state:'triggered_B',qualified:true,reference:{close:10.12,trigger:10.1,invalidation:9.5}}),rows=[a,b,c,d],before=clone(rows);assert.equal(ui.groupRows(rows)[0].row,d);assert.deepEqual(rows,before);assert.equal(ui.groupRows([a,b])[0].row,b);assert.equal(ui.groupRows([a])[0].row,a);
});
test('same-regime three-session descriptive samples stay inline and never grant original fifteen-session eligibility',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),item=data.close.data.current[0],value={regime:'sideways',patternId:'regain-ma-20',label:'收回20日线',sampleCount:0,stockCount:0,signalDayCount:0,meanReturnPercent:null,worstDrawdownPercent:null,eligibleForSelection:false,adequate:false};item.qualified=false;item.research.regimePreference=[value];data.close.data.marketContext.preferences={regime:'sideways',horizon:3,minSamples:30,minStocks:10,minSignalDays:10,rankingOnly:true};f.setPayload(data);await f.component.refresh();assert.match(part(cards(f)[0],'research-body').textContent,/15日平均变化 \+1.5%/);assert.match(part(cards(f)[0],'research-body').textContent,/同市场状态 震荡或过渡.*3日样本 0.*平均价格变化 —.*最差回撤 —.*未扣成本.*样本不足/);assert.equal(part(cards(f)[0],'stage').textContent,'截至2026-11-25 收盘：接近 B 突破位 · 未通过验证');Object.assign(value,{sampleCount:35,stockCount:12,signalDayCount:11,meanReturnPercent:0,worstDrawdownPercent:4.5,adequate:true});f.setPayload(data);await f.component.refresh();assert.match(part(cards(f)[0],'research-body').textContent,/3日样本 35.*平均价格变化 0%.*最差回撤 4.5%/);assert.equal(f.component.getState().reports.close.current[0].qualified,false);assert.equal(all(f.el('results'),node=>node.tagName==='a').length,0);f.click('tracking-tab');assert.equal(f.el('tracking-rows').children[0].children.length,7);assert.match(f.table.querySelector('thead').textContent,/\+1日\+2日\+3日/);
 for(const patch of [{regime:'bull'},{patternId:'other-rule'},{eligibleForSelection:true}]){const invalid=clone(data);Object.assign(invalid.close.data.current[0].research.regimePreference[0],patch);assert.throws(()=>ui.validate(invalid),/3日观察/);}
});
test('strategy shape query and institution filters return real matching rows without new requests',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope();data.institutions={status:'ready',checkedAt:'2026-11-25T08:00:00Z',byCode:{'600000.SH':[{id:'cninfo-1',code:'600000.SH',title:'真实机构调研',sourceDate:'2026-11-24',publishedAt:null,precision:'day',firstSeenAt:'2026-11-25T08:00:00Z',kind:'research_visit',summary:'已披露机构调研记录。',url:'https://www.cninfo.com.cn/disclosure/sample'}]}};f.setPayload(data);await f.component.refresh();f.change('strategy','short-term');assert.equal(cards(f).length,1);assert.match(f.el('results').textContent,/研究乙/);f.change('strategy','trend');assert.equal(cards(f).length,1);assert.match(f.el('results').textContent,/研究甲/);f.change('strategy','institution');assert.equal(cards(f).length,1);assert.match(part(cards(f)[0],'institution-body').textContent,/真实机构调研.*已披露机构调研记录.*2026-11-24（日期精度）/);assert.doesNotMatch(part(cards(f)[0],'institution-body').textContent,/00:00/);assert.equal(all(f.el('results'),node=>node.tagName==='a')[0].href,'https://www.cninfo.com.cn/disclosure/sample');f.change('query','不存在');assert.equal(cards(f).length,0);f.change('query','600000');assert.equal(cards(f).length,1);f.change('shape','other:shape');assert.equal(cards(f).length,0);assert.equal(f.calls.length,1);
});
test('stock matching accepts trading code formats, full-width digits and name with code',()=>{
 const stock={code:'600519.SH',name:'贵州茅台'};
 for(const query of ['600519','600519.SH','sh600519','SH:600519','SSE:600519','６００５１９','  贵州茅台  ','600519 贵州茅台','贵州茅台 600519','ＳＨ：６００５１９　贵州茅台']){
  assert.equal(ui.stockMatcher(query)(stock),true,query);
 }
 for(const query of ['SZ600519','600519.SZ','600519 深圳','600529','盐湖股份']){
  assert.equal(ui.stockMatcher(query)(stock),false,query);
 }
});
test('shape choices follow strategy and live phase, with batch count independent of search and tracking',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope();
 const close=data.close.data;
 close.current.push(contextRow('support-reclaim'),row('600000.SH',{id:'additional-trend-condition',ruleIds:['second-condition']}));
 close.current.push(contextRow('range-support',{id:'expired-shape',activeUntil:'2026-11-25T09:00:00Z'}));
 data.a14={status:'ready',data:report('a14')};
 f.setPayload(data);await f.component.refresh();
 const shapes=()=>f.el('shape').children.map(node=>node.value);
 assert.ok(shapes().includes('daily-setup-watch:support-reclaim'));
 assert.ok(!shapes().includes('daily-setup-watch:range-support'));
 assert.match(f.el('status').textContent,/收盘批次 · 3 只候选/);
 f.change('shape','daily-setup-watch:support-reclaim');
 assert.equal(cards(f)[0].dataset.code,'600002.SH');
 f.change('strategy','short-term');
 assert.equal(f.el('shape').value,'all');
 assert.ok(!shapes().includes('daily-setup-watch:support-reclaim'));
 assert.equal(cards(f)[0].dataset.code,'000001.SZ');
 f.change('query','没匹配');
 assert.equal(cards(f).length,0);
 assert.ok(shapes().includes('key-k-entry-16:regain-ma-20'));
 assert.match(f.el('status').textContent,/收盘批次 · 3 只候选/);
 f.click('tracking-tab');
 assert.equal(f.el('tracking-rows').children.length,0);
 assert.match(f.el('status').textContent,/收盘批次 · 3 只候选/);
 f.change('phase','a14');
 assert.ok(!shapes().includes('daily-setup-watch:support-reclaim'));
 f.click('reset-filters');
 assert.equal(f.el('phase').value,'a14');
 assert.equal(f.el('tracking').hidden,false);
 assert.equal(f.el('strategy').value,'all');
 assert.equal(f.el('shape').value,'all');
 assert.equal(f.el('query').value,'');
 assert.equal(f.el('tracking-rows').children.length,2);
 assert.equal(f.calls.length,1);
});
test('a missing latest 14:00 report can still show and filter prior tracking',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope();
 data.close.data.tracks.push(report('a14').tracks[0]);
 f.setPayload(data);await f.component.refresh();f.change('phase','a14');f.click('tracking-tab');
 assert.equal(f.component.getState().reports.a14,null);
 assert.equal(f.el('tracking-rows').children.length,1);
 f.change('query','盐湖股份');
 assert.equal(f.el('tracking-rows').children.length,0);
 assert.match(f.el('tracking-empty').textContent,/筛选|匹配/);
 assert.doesNotMatch(f.el('tracking-empty').textContent,/尚未采集/);
 f.click('reset-filters');
 assert.equal(f.el('tracking-rows').children.length,1);
});
test('candidate combinations use the same turnover basis, board, industry, risk and known financials',async t=>{
 const f=fixture({desktop:true});t.after(()=>f.component.destroy());
 const data=envelope(),[sh,sz]=data.close.data.current;
 sh.quoteMetrics={amountWan:150000};
 sz.quoteMetrics={amountWan:300000};
 sh.research.position={...batch(),metrics:{ma20Deviation:-4}};
 sz.research.position={...batch(),metrics:{ma20Deviation:13}};
 const filters=filterEnvelope({'600000.SH':{sector:'银行',roe:12,profitWan:300,announcedDay:'2026-10-15'},'000001.SZ':{sector:'银行',roe:10,profitWan:0,announcedDay:'2026-10-15'}});
 f.setResponse(async path=>({ok:true,json:async()=>clone(path.endsWith('/filter-evidence')?filters:data)}));
 await f.component.refresh();
 assert.equal(combinationCalls(f).length,0);
 openCombination(f);await settle();
 assert.equal(combinationCalls(f).length,1);
 assert.deepEqual(f.el('sector').children.map(node=>node.value),['all','银行']);
 f.change('board','SH');f.change('sector','银行');f.change('min-amount','15');f.change('max-deviation','4');f.change('positive-profit','positive');f.change('min-roe','12');
 assert.deepEqual(f.el('table-rows').children.map(node=>node.dataset.code),['600000.SH']);
 assert.match(f.el('combination-source').textContent,/所选收盘批次.*公开热力图.*财务报告期 2026-09-30/);
 assert.equal(f.component.getCombinationFilters().minAmountWan,150000);
 assert.equal(f.component.applyCombinationFilters({minAmountWan:-1}),false);
 assert.equal(f.component.getCombinationFilters().minAmountWan,150000);
 f.el('min-roe').value='13';f.el('min-roe').dispatchEvent({type:'input'});
 assert.equal(f.el('table-rows').children.length,0);
 f.el('min-roe').value='12';f.el('min-roe').dispatchEvent({type:'input'});
 assert.equal(f.el('table-rows').children.length,1);
 f.click('tracking-tab');assert.equal(f.el('combination').hidden,true);assert.equal(f.el('tracking-rows').children.length,2);
 f.click('candidates-tab');assert.deepEqual(f.el('table-rows').children.map(node=>node.dataset.code),['600000.SH']);
 await f.component.refresh();assert.equal(combinationCalls(f).length,1);
 f.click('reset-filters');assert.equal(f.el('table-rows').children.length,2);
 assert.equal(f.component.getCombinationFilters().minAmountWan,null);
});
test('a missing same-batch amount and a verified amount below threshold receive different explanations',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 const data=envelope();data.close.data.current[0].quoteMetrics={amountWan:5000};
 f.setPayload(data);await f.component.refresh();
 f.change('min-amount','1');assert.equal(cards(f).length,0);
 assert.match(f.el('combination-source').textContent,/1 只缺少所选条件的资料/);
 f.change('query','600000');assert.match(f.el('symbol-lookup').textContent,/成交额低于门槛/);
 f.change('query','000001');assert.match(f.el('symbol-lookup').textContent,/缺少可核验的成交额/);
 assert.equal(lookupCalls(f).length,0);
 assert.equal(combinationCalls(f).length,0);
});
test('finance excludes same-day announcements and one close generation cannot supply newer intraday evidence',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 const data=envelope();data.a14={status:'ready',data:report('a14')};
 const filters=filterEnvelope({'600000.SH':{sector:'银行',roe:12,profitWan:300,announcedDay:'2026-11-25'},'000001.SZ':{sector:'银行',roe:0,profitWan:0,announcedDay:'2026-10-15'}});
 f.setResponse(async path=>({ok:true,json:async()=>clone(path.endsWith('/filter-evidence')?filters:data)}));
 await f.component.refresh();openCombination(f);await settle();
 f.change('query','600000');f.change('positive-profit','positive');
 assert.match(f.el('symbol-lookup').textContent,/缺少可核验的归母净利润/);
 f.change('query','000001');assert.match(f.el('symbol-lookup').textContent,/所用报告期未盈利/);
 f.change('query','');f.change('phase','a14');
 assert.equal(f.el('sector').disabled,true);
 assert.equal(f.el('positive-profit').disabled,true);
 assert.match(f.el('combination-source').textContent,/当前时点无同批/);
 assert.equal(cards(f).length,0);
 assert.equal(combinationCalls(f).length,1);
});
test('advancing the close generation aborts old industry evidence, and partial readiness retries only after its cooldown',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 let data=envelope(),resolveOld;
 const old=filterEnvelope({'600000.SH':{sector:'旧行业'}});
 const next=filterEnvelope({'600000.SH':{sector:'新行业'}},{generation:'2026-11-25-456'});
 next.status='partial';next.snapshot.financePeriod=null;next.snapshot.financeReadAt=null;
 f.setResponse(async path=>{
  if(!path.endsWith('/filter-evidence'))return {ok:true,json:async()=>clone(data)};
  if(combinationCalls(f).length===1)return new Promise(resolve=>{resolveOld=resolve;});
  return {ok:true,json:async()=>clone(next)};
 });
 await f.component.refresh();openCombination(f);await settle();
 assert.equal(combinationCalls(f).length,1);
 data=JSON.parse(JSON.stringify(data).replaceAll(batch().generation,'2026-11-25-456'));
 await f.component.refresh();
 assert.equal(combinationCalls(f).length,2);
 assert.equal(combinationCalls(f)[0].init.signal.aborted,true);
 assert.deepEqual(f.el('sector').children.map(node=>node.value),['all','新行业']);
 assert.equal(f.el('positive-profit').disabled,true);
 resolveOld({ok:true,json:async()=>clone(old)});await settle();
 assert.deepEqual(f.el('sector').children.map(node=>node.value),['all','新行业']);
 f.setNow('2026-11-25T09:01:00Z');await f.component.refresh();assert.equal(combinationCalls(f).length,2);
 f.setNow('2026-11-25T09:02:00Z');await f.component.refresh();assert.equal(combinationCalls(f).length,3);
});
test('public roster lookup debounces unresolved exact codes and keeps rows outside candidates',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();
 f.setResponse(async path=>{
  const q=new URL(path,'https://books.invalid').searchParams.get('q');
  return {ok:true,json:async()=>lookupPayload(q==='000792'?[{code:'000792.SZ',name:'盐湖股份'}]:[])};
 });
 f.change('query','盐');
 assert.equal(cards(f).length,0);
 assert.equal(lookupCalls(f).length,0);
 assert.equal([...f.timeouts.values()].some(({ms})=>ms===250),false);
 f.change('query','600000');
 assert.equal(cards(f).length,1);
 assert.equal([...f.timeouts.values()].some(({ms})=>ms===250),false);
 f.change('query','0007');f.change('query','000792');
 assert.equal(cards(f).length,0);
 assert.equal(lookupCalls(f).length,0);
 assert.match(f.el('symbol-lookup').textContent,/公开名册/);
 await runSymbolLookup(f);
 assert.equal(lookupCalls(f).length,1);
 assert.match(lookupCalls(f)[0].path,/\?q=000792$/);
 assert.match(f.el('symbol-lookup').textContent,/公开名册.*盐湖股份.*000792\.SZ|公开名册.*000792\.SZ.*盐湖股份/s);
 assert.equal(cards(f).length,0);
 f.change('query','不存在的股票');
 await runSymbolLookup(f);
 assert.match(f.el('symbol-lookup').textContent,/公开名册/);
 assert.match(f.el('symbol-lookup').textContent,/未找到|未匹配|无匹配|没有.*匹配/);
 f.click('reset-filters');
 assert.equal(f.el('query').value,'');
 assert.equal(f.el('symbol-lookup').hidden,true);
 assert.equal(cards(f).length,2);
});
test('an older roster lookup response never replaces the latest query state',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();
 let answerFirst;
 f.setResponse(async path=>{
  const q=new URL(path,'https://books.invalid').searchParams.get('q');
  if(q==='000792')return new Promise(resolve=>{answerFirst=resolve;});
  return {ok:true,json:async()=>lookupPayload([{code:'601728.SH',name:'中国电信'}])};
 });
 f.change('query','000792');
 await runSymbolLookup(f);
 assert.equal(typeof answerFirst,'function');
 f.change('query','601728');
 await runSymbolLookup(f);
 assert.match(f.el('symbol-lookup').textContent,/中国电信/);
 answerFirst({ok:true,json:async()=>lookupPayload([{code:'000792.SZ',name:'盐湖股份'}])});
 await settle();
 assert.equal(lookupCalls(f).length,2);
 assert.equal(lookupCalls(f)[0].init.signal.aborted,true);
 assert.match(f.el('symbol-lookup').textContent,/中国电信/);
 assert.doesNotMatch(f.el('symbol-lookup').textContent,/盐湖股份/);
});
test('an unavailable public roster stays distinct from a verified lookup with no matches',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();
 f.setResponse(async()=>({ok:false,status:503,json:async()=>({...lookupPayload([]),status:'unavailable',collectedAt:null})}));
 f.change('query','000792');
 await runSymbolLookup(f);
 assert.match(f.el('symbol-lookup').textContent,/公开名册/);
 assert.match(f.el('symbol-lookup').textContent,/暂|无法|失败|不可|待/);
 assert.doesNotMatch(f.el('symbol-lookup').textContent,/未找到|未匹配|无匹配/);
 assert.equal(f.el('error').hidden,true);
 assert.equal(cards(f).length,0);
});
test('a frozen 14:00 shortage and an unselected stock receive different search explanations',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 const data=envelope(),a14=report('a14');
 a14.summary.shortlistCount=3;
 a14.missing=[{code:'000792.SZ',retryable:true,reason:'腾讯响应未返回该证券报价'}];
 data.a14={status:'ready',data:a14};
 f.setPayload(data);await f.component.refresh();f.change('phase','a14');
 f.setResponse(async path=>{
  const q=new URL(path,'https://books.invalid').searchParams.get('q');
  return {ok:true,json:async()=>lookupPayload([q==='000792'?{code:'000792.SZ',name:'盐湖股份'}:{code:'600519.SH',name:'贵州茅台'}])};
 });
 f.change('query','000792');await runSymbolLookup(f);
 assert.match(f.el('symbol-lookup').textContent,/盐湖股份.*2026-11-25 14:00批次.*缺少可核验报价.*腾讯响应未返回该证券报价/s);
 assert.doesNotMatch(f.el('symbol-lookup').textContent,/未进入冻结复核名单/);
 f.change('query','600519');await runSymbolLookup(f);
 assert.match(f.el('symbol-lookup').textContent,/贵州茅台.*2026-11-25 14:00批次未进入冻结复核名单/s);
 assert.equal(evidenceCalls(f).length,0);
 assert.equal(cards(f).length,0);
});
test('matching a filtered stock uses the known batch and persists the query when the filter changes',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();
 f.change('strategy','short-term');f.change('query','600000');
 assert.equal(cards(f).length,0);
 assert.match(f.el('symbol-lookup').textContent,/本批股票.*研究甲.*被策略筛选隐藏/s);
 assert.equal(f.calls.length,1);
 f.change('strategy','all');
 assert.equal(f.el('query').value,'600000');
 assert.deepEqual(cards(f).map(card=>card.dataset.code),['600000.SH']);
 assert.equal(f.el('symbol-lookup').hidden,true);
 assert.equal(f.calls.length,1);
});
test('a new close generation cancels outstanding evidence for the same search',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 let payload=envelope(),previous=payload.close.data,answerPrevious;
 const code='000792.SZ';
 const response=(report,status,reason)=>({ok:true,json:async()=>({schema:'books.a-share.selection-evidence.v1',code,generation:report.generation,day:report.day,sourceId:report.sourceId,asOf:report.asOf,status,reason})});
 f.setResponse(async path=>{
  const {pathname,searchParams}=new URL(path,'https://books.invalid');
  if(pathname.endsWith('/workbench'))return {ok:true,json:async()=>clone(payload)};
  if(pathname.endsWith('/symbol-search'))return {ok:true,json:async()=>lookupPayload([{code,name:'盐湖股份'}])};
  assert.equal(pathname,'/api/a-share-daily/selection-evidence');
  assert.equal(searchParams.get('code'),code);
  if(searchParams.get('generation')===previous.generation)return new Promise(resolve=>{answerPrevious=resolve;});
  assert.equal(searchParams.get('generation'),payload.close.data.generation);
  return response(payload.close.data,'missing_data','新批次未取得当日日线。');
 });
 await f.component.refresh();
 f.change('query','000792');await runSymbolLookup(f);
 assert.equal(evidenceCalls(f).length,1);
 assert.equal(typeof answerPrevious,'function');
 assert.match(f.el('symbol-lookup').textContent,/正在核对.*逐股证据/);
 payload=JSON.parse(JSON.stringify(payload).replaceAll(previous.generation,'2026-11-25-456'));
 await f.component.refresh();await settle();
 assert.equal(evidenceCalls(f).length,2);
 assert.equal(evidenceCalls(f)[0].init.signal.aborted,true);
 assert.equal(lookupCalls(f).length,1);
 assert.match(f.el('symbol-lookup').textContent,/资料不足.*新批次未取得当日日线/);
 answerPrevious(response(previous,'checked','旧批次完成规则核验。'));await settle();
 assert.match(f.el('symbol-lookup').textContent,/新批次未取得当日日线/);
 assert.doesNotMatch(f.el('symbol-lookup').textContent,/旧批次完成/);
});
test('institution filter recognizes explicit institution classes but preserves ordinary shareholder and repurchase notices only as public evidence',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),event={id:'fact',code:'600000.SH',title:'真实公开披露',url:'https://static.cninfo.com.cn/finalpage/2026-11-25/123.PDF',sourceDate:'2026-11-25',publishedAt:null,precision:'day',firstSeenAt:'2026-11-25T08:00:00Z',summary:'仅说明公告事实，不推断机构买入。'};data.institutions={status:'ready',checkedAt:event.firstSeenAt,byCode:{'600000.SH':[]}};
 for(const kind of ['other','shareholder_increase','shareholder_holding','shareholder_decrease','repurchase','employee_share_plan']){data.institutions.byCode['600000.SH']=[{...event,kind}];f.setPayload(data);await f.component.refresh();f.change('strategy','institution');assert.equal(cards(f).length,0,kind);f.change('strategy','all');const card=cards(f).find(card=>part(card,'code').textContent==='600000.SH');assert.match(part(card,'institution-body').textContent,/真实公开披露/);assert.equal(part(card,'institution').querySelector('summary').textContent,'公开披露');}
 for(const kind of ['research_visit','fund_holding','investment_fund_partnership']){data.institutions.byCode['600000.SH']=[{...event,kind}];f.setPayload(data);await f.component.refresh();f.change('strategy','institution');assert.equal(cards(f).length,1,kind);assert.equal(part(cards(f)[0],'institution').querySelector('summary').textContent,'机构与公开披露');}
 assert.equal(f.calls.length,9);assert.equal(f.component.getState().reports.close.current[0].qualified,true);
});
test('missing 14:00 phase is selectable with its own reason and never borrows close candidates',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();f.change('phase','a14');assert.equal(cards(f).length,0);assert.match(f.el('empty').textContent,/14:00候选尚未采集/);assert.equal(f.el('phase').querySelector('option[value="a14"]').disabled,false);assert.equal(f.component.getState().reports.a14,null);f.change('phase','close');assert.equal(cards(f).length,2);assert.equal(f.calls.length,1);
});
test('14:00 and close retain separate report binding and filters during refresh',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),a14=report('a14');a14.current=[a14.current[0]];a14.tracks=[a14.tracks[0]];a14.current[0].name='盘中记录';data.a14={status:'ready',data:a14};f.setPayload(data);f.setNow('2026-11-25T06:05:00Z');await f.component.refresh();f.change('phase','a14');assert.equal(cards(f).length,1);assert.match(f.el('results').textContent,/盘中记录/);await f.component.refresh();assert.equal(f.el('phase').value,'a14');assert.match(f.el('source').textContent,/14:00/);f.change('phase','close');assert.equal(cards(f).length,2);assert.doesNotMatch(f.el('results').textContent,/盘中记录/);
});
test('14:00 cohort preserves each real quote timestamp while requiring the same frozen batch and history',()=>{
 const data=envelope();data.a14={status:'ready',data:report('a14')};assert.equal(ui.validate(data),data);assert.notEqual(data.a14.data.current[0].asOf,data.a14.data.current[1].asOf);
 for(const patch of [{generation:'other'},{historyGeneration:'other'},{receivedAt:'2026-11-25T06:11:00Z',sourceFetchedAt:'2026-11-25T06:11:00Z'},{quoteSourceAt:'2026-11-25T05:59:00Z'},{qualified:true}]){const invalid=clone(data);Object.assign(invalid.a14.data.current[0],patch);assert.throws(()=>ui.validate(invalid),/14:00/);}
 const badChart=clone(data);badChart.a14.data.current[0].chartUrls[60]+='&generation=other';assert.throws(()=>ui.validate(badChart),/日K/);
});
test('14 batch counts and distinct missing or rejected reasons survive filters, source holds and expiry',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 const data=envelope(),a14=report('a14');
 a14.summary.shortlistCount=4;
 a14.method={partial:true};
 a14.missing=[
  {code:'600001.SH',reason:'未取得14:00时段内的新鲜报价',retryable:true},
  {code:'600002.SH',reason:'条件失效、跳空追高或已明显拉升',retryable:false}
 ];
 data.a14={status:'ready',data:a14};
 f.setNow('2026-11-25T06:05:00Z');f.setPayload(data);await f.component.refresh();
 assert.equal(f.el('a14-report').hidden,true);
 f.change('phase','a14');
 assert.equal(f.el('a14-report').hidden,false);
 assert.equal(cards(f).length,2);
 assert.match(f.el('results').textContent,/价格已越过 B · 未通过验证/);
 const counts=f.el('a14-counts').textContent;
 assert.match(counts,/关键 K 候选 4 只.*保留观察 2 只.*接近 B 1 只.*价格越过 B 1 只.*通过入场验证 0 只/);
 assert.match(f.el('status').textContent,/报价覆盖不完整/);
 assert.match(f.el('a14-reasons').textContent,/缺少可用报价.*新鲜报价（600001\.SH）.*排除.*跳空追高.*（600002\.SH）/);
 assert.match(f.el('source').textContent,/来源时点/);
 f.change('query','999999');
 assert.match(f.el('count').textContent,/当前显示 0 只/);
 assert.match(f.el('empty').textContent,/筛选条件/);
 assert.equal(f.el('a14-counts').textContent,counts);
 data.a14.status='held';data.a14.reason='来源暂停';f.setPayload(data);await f.component.refresh();
 assert.match(f.el('status').textContent,/报价覆盖不完整.*来源暂停.*保留上次数据/);
 f.setNow('2026-11-25T07:05:00Z');await f.component.refresh();
 assert.equal(f.el('a14-counts').textContent,counts);
 assert.match(f.el('count').textContent,/已过期/);
 assert.match(f.el('empty').textContent,/筛选条件/);
 f.click('past');
 assert.match(f.el('empty').textContent,/已过期.*3日跟踪/);
 f.change('query','');f.click('tracking-tab');
 assert.equal(f.el('tracking-rows').children.length,2);
 assert.match(f.el('tracking-rows').textContent,/价格已越过 B/);
});
test('a completed 14 batch with all candidates rejected identifies the actual zero',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 const data=envelope(),a14=report('a14');
 a14.current=[];a14.tracks=[];a14.asOf=a14.computedAt;
 a14.summary={shortlistCount:2,candidateCount:0,missingCount:2};
 a14.missing=['003013.SZ','002387.SZ'].map(code=>({code,reason:'条件失效、跳空追高或已明显拉升',retryable:false}));
 data.a14={status:'ready',data:a14};f.setPayload(data);await f.component.refresh();f.change('phase','a14');
 assert.match(f.el('a14-counts').textContent,/候选 2 只.*保留观察 0 只.*价格越过 B 0 只/);
 assert.match(f.el('empty').textContent,/没有通过复核.*切换到收盘/);
 assert.equal(f.el('a14-reasons').children.length,1);
 assert.match(f.el('a14-reasons').textContent,/排除.*跳空追高.*003013\.SZ、002387\.SZ/);
 assert.doesNotMatch(f.el('status').textContent,/报价覆盖不完整/);
 assert.match(f.el('source').textContent,/批次时点/);
 const before=f.el('a14-reasons').textContent;
 a14.missing=[null];f.setPayload(data);await f.component.refresh();
 assert.match(f.el('error').textContent,/复核明细不完整.*保留上次结果/);
 assert.equal(f.el('a14-reasons').textContent,before);
});
test('an empty 14 batch opens automatically and returns to close at 15:00 without polling',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 const data=envelope(),a14=report('a14');
 data.close.data=priorClose();
 a14.current=[];a14.tracks=[];a14.asOf=a14.computedAt;a14.summary.shortlistCount=0;
 data.a14={status:'ready',data:a14};
 f.setNow('2026-11-25T06:03:00Z');f.setPayload(data);await f.component.refresh();
 assert.equal(f.el('phase').value,'a14');
 assert.match(f.el('empty').textContent,/本批 14:00/);
 const timer=[...f.timeouts.values()].find(timer=>timer.ms===57*60000);assert.ok(timer);
 f.setNow('2026-11-25T07:00:00Z');timer.fn();
 assert.equal(f.el('phase').value,'close');
 assert.equal(f.calls.length,1);
 f.change('phase','a14');
 assert.match(f.el('empty').textContent,/本批 14:00/);
});
test('automatic phase prefers the newer live 14 snapshot then the published same-day close, while explicit phase stays chosen',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope();data.close.data=priorClose();data.a14={status:'ready',data:report('a14')};f.setNow('2026-11-25T06:05:00Z');f.setPayload(data);await f.component.refresh();assert.equal(f.component.getState().phase,'a14',f.el('error').textContent);assert.equal(f.component.getState().phaseExplicit,false);assert.match(f.el('results').textContent,/14:00/);
 f.setNow('2026-11-25T08:35:00Z');data.close.data=report();f.setPayload(data);await f.component.refresh();assert.equal(f.el('phase').value,'close');assert.equal(cards(f).length,2);f.change('phase','a14');await f.component.refresh();assert.equal(f.el('phase').value,'a14');assert.equal(f.component.getState().phaseExplicit,true);assert.equal(cards(f).length,2);assert.match(part(cards(f)[0],'stage').textContent,/已过期/);
 const g=fixture();t.after(()=>g.component.destroy());g.setNow('2026-11-25T06:05:00Z');g.change('phase','close');const prior=envelope();prior.close={status:'unavailable',data:null};prior.a14={status:'ready',data:report('a14')};g.setPayload(prior);await g.component.refresh();assert.equal(g.el('phase').value,'close');assert.equal(cards(g).length,0);
});
test('matured 14:00 outcomes use the later closed-ledger date and provenance without retiming the origin snapshot',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),a14=JSON.parse(JSON.stringify(report('a14')).replaceAll('2026-11-25','2026-11-26'));a14.version=ui.version;Object.assign(a14,{observationDay:'2026-12-01',observationGeneration:'2026-12-01-456',observationAsOf:'2026-12-01T07:00:00Z'});const result=observation(3,{targetDay:'2026-12-01',status:'ready',returnPercent:5.2,checkedAt:'2026-12-01T08:30:00Z',generation:a14.observationGeneration,sourceId:a14.historySourceId,asOf:a14.observationAsOf,sourceFetchedAt:'2026-12-01T07:10:00Z'});a14.current[0].observations[3]=clone(result);a14.tracks[0].observations[3]=clone(result);data.a14={status:'ready',data:a14};data.close.data={...report(),day:a14.observationDay,generation:a14.observationGeneration,asOf:a14.observationAsOf,computedAt:result.checkedAt,current:[],tracks:[clone(a14.tracks[0])]};const frozen=clone(data);f.setPayload(data);f.setNow('2026-12-01T09:00:00Z');await f.component.refresh();f.change('phase','a14');f.click('tracking-tab');assert.equal(f.component.getState().reports.a14.day,'2026-11-26');assert.equal(f.component.getState().reports.a14.computedAt,'2026-11-26T06:01:00Z');assert.equal(cards(f).length,0);assert.match(f.el('tracking-count').textContent,/14:00 观察价到后续收盘变化.*跟踪截至 2026-12-01/);assert.match(f.el('tracking-rows').textContent,/\+5.2%/);assert.match(f.el('tracking-rows').children[0].children[5].title,/12\/01.*读取/);assert.deepEqual(data,frozen);
 for(const patch of [{targetDay:'2026-12-02'},{sourceId:'other-source'},{asOf:'2026-12-02T07:00:00Z'}]){const invalid=clone(data);Object.assign(invalid.a14.data.current[0].observations[3],patch);assert.throws(()=>ui.validate(invalid));}
 const wrongBatch=clone(data);wrongBatch.close={status:'ready',data:report()};assert.throws(()=>ui.validate(wrongBatch),/独立收盘批次/);
 wrongBatch.close={status:'unavailable',data:null};assert.throws(()=>ui.validate(wrongBatch),/独立收盘批次/);
 const accepted=f.component.getState().reports.a14,older=clone(data);Object.assign(older.a14.data,{observationDay:'2026-11-30',observationGeneration:'2026-11-30-456',observationAsOf:'2026-11-30T07:00:00Z'});older.a14.data.current[0].observations[3]=observation(3);older.a14.data.tracks[0].observations[3]=observation(3);f.setPayload(older);await f.component.refresh();assert.equal(f.component.getState().reports.a14,accepted);assert.match(f.el('error').textContent,/后续观察截止时间回退/);assert.match(f.el('tracking-rows').textContent,/\+5.2%/);
});
test('a close ledger may retain frozen 14 episodes but selected-phase tracking never labels them as close records',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),intraday=report('a14').tracks[0];data.close.data.tracks.push(intraday);f.setPayload(data);await f.component.refresh();assert.equal(f.component.getState().reports.close.tracks.length,3);f.click('tracking-tab');assert.equal(f.el('tracking-rows').children.length,2);assert.match(f.el('tracking-count').textContent,/2 只 · 2 条条件记录 · 收盘到收盘变化/);assert.equal(ui.selectTracks(data.close.data,{phase:'a14',strategy:'all',shape:'all',query:''},data.institutions).length,1);
});
test('a new 14:00 batch remains usable during a close outage and keeps earlier trusted tracking',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 const data=envelope(),captured=report('a14');
 const close={...report(),day:'2026-11-26',generation:'2026-11-26-123',asOf:'2026-11-26T07:00:00Z',computedAt:'2026-11-26T08:30:00Z',current:[],tracks:[]};
 Object.assign(captured,{observationDay:close.day,observationGeneration:close.generation,observationAsOf:close.asOf});
 const result=observation(1,{status:'ready',targetDay:close.day,returnPercent:5.2,generation:close.generation,asOf:close.asOf,sourceFetchedAt:'2026-11-26T07:10:00Z',checkedAt:close.computedAt});
 captured.tracks[0].observations[1]=result;
 close.tracks.push(clone(captured.tracks[0]));
 data.close={status:'ready',data:close};data.a14={status:'ready',data:captured};
 f.setNow('2026-11-26T09:00:00Z');f.setPayload(data);await f.component.refresh();
 f.change('phase','a14');f.click('tracking-tab');
 assert.match(f.el('tracking-count').textContent,/2 条条件记录.*跟踪截至 2026-11-26/);

 const next=envelope(),incoming=JSON.parse(JSON.stringify(report('a14')).replaceAll('2026-11-25','2026-11-27'));
 Object.assign(incoming,{version:ui.version,observationDay:null,observationGeneration:null,observationAsOf:null});
 next.close={status:'unavailable',data:null,reason:'收盘批次暂不可读'};next.a14={status:'ready',data:incoming};
 f.setNow('2026-11-27T06:05:00Z');f.setPayload(next);await f.component.refresh();
 assert.equal(f.el('error').hidden,true);
 assert.equal(f.component.getState().reports.a14.day,'2026-11-27');
 assert.equal(f.component.getState().slots.close.status,'unavailable');
 assert.match(f.el('tracking-count').textContent,/4 条条件记录.*跟踪截至 2026-11-26/);
 assert.match(f.el('tracking-rows').textContent,/\+5.2%/);
 assert.match(f.el('tracking-rows').children.find(row=>row.textContent.includes('+5.2%')).children[3].title,/11\/26.*读取/);
 assert.ok(f.el('tracking-rows').children.filter(row=>row.children[1].textContent==='2026-11-27').every(row=>!row.textContent.includes('+5.2%')));

 const fabricated=clone(next);fabricated.a14.data.tracks[0].observations[1]=clone(result);
 assert.throws(()=>ui.validate(fabricated),/后续观察/);
 f.click('candidates-tab');assert.equal(cards(f).length,2);
 f.change('phase','close');assert.match(f.el('status').textContent,/收盘批次暂不可读.*保留上次数据/);
});
test('new daily 14 snapshots retain older episodes through the third future session using the close ledger without retiming originals',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 function dated(phase,day){const value=JSON.parse(JSON.stringify(report(phase)).replaceAll('2026-11-25',day));value.version=ui.version;return value;}
 function intraday(day,label){const value=dated('a14',day),item=value.current[0];item.name=label;item.observations={};if(day==='2026-11-26'){item.ruleIds=['old-26-shape'];item.research={rules:[{id:'old-26-shape',label:'11/26原形态'}]};}value.current=[item];value.tracks=[{id:item.id,firstSeenAt:item.firstSeenAt,original:clone(item),observations:{}}];return value;}
 const snapshots=['2026-11-26','2026-11-27','2026-11-30','2026-12-01'].map(day=>intraday(day,day+'原14观察')),origin=clone(snapshots[0].tracks[0]),data=envelope(),ledger=[];
 data.close.data=report();data.a14={status:'ready',data:snapshots[0]};f.setNow('2026-11-26T06:05:00Z');f.setPayload(data);await f.component.refresh();f.change('phase','a14');f.click('tracking-tab');assert.equal(f.el('tracking-rows').children.length,1);
 for(let index=1;index<snapshots.length;index++){ledger.push(clone(snapshots[index-1].tracks[0]));data.a14={status:'ready',data:snapshots[index]};const close=dated('close',snapshots[index-1].day);close.tracks.push(...clone(ledger));data.close={status:'ready',data:close};f.setNow(snapshots[index].day+'T06:05:00Z');f.setPayload(data);await f.component.refresh();assert.equal(f.el('tracking-rows').children.length,index+1);assert.match(f.el('tracking-rows').textContent,/2026-11-26原14观察/);}
 const latest=snapshots.at(-1),matured=clone(origin);matured.observations=Object.fromEntries([['2026-11-27',1],['2026-11-30',2],['2026-12-01',5.2]].map(([targetDay,value],index)=>[index+1,observation(index+1,{targetDay,status:'ready',returnPercent:value,checkedAt:'2026-12-01T08:30:00Z',generation:'2026-12-01-456',sourceId:origin.original.historySourceId,asOf:'2026-12-01T07:00:00Z',sourceFetchedAt:'2026-12-01T07:10:00Z'})]));const close=dated('close','2026-12-01');close.tracks.push(matured,...ledger.slice(1),{...clone(latest.tracks[0]),observations:{1:observation(1)}});data.close={status:'ready',data:close};f.setNow('2026-12-01T09:00:00Z');f.setPayload(data);const before=clone(data);await f.component.refresh();assert.equal(f.el('tracking-rows').children.length,4);const oldRow=f.el('tracking-rows').children.find(row=>row.textContent.includes('2026-11-26原14观察'));assert.ok(oldRow);assert.match(oldRow.textContent,/\+5.2%/);assert.match(oldRow.children[6].textContent,/11\/26 14:00/);assert.match(f.el('tracking-count').textContent,/跟踪截至 2026-12-01/);assert.ok(f.el('shape').children.some(option=>option.value==='entry-confirmation-16:old-26-shape'));
 const merged=ui.mergeTracking(f.component.getState().reports,'a14'),latestMerged=merged.find(track=>track.id===latest.tracks[0].id);assert.equal(latestMerged.original,f.component.getState().reports.a14.tracks[0].original);assert.equal(merged.find(track=>track.id===origin.id).original.firstSeenAt,origin.original.firstSeenAt);assert.equal(merged.every(track=>track.original.qualified===false),true);assert.deepEqual(data,before);f.change('shape','entry-confirmation-16:old-26-shape');assert.equal(f.el('tracking-rows').children.length,1);assert.match(f.el('tracking-rows').textContent,/\+5.2%/);f.change('phase','close');assert.equal(f.el('tracking-rows').children.length,2);assert.doesNotMatch(f.el('tracking-rows').textContent,/原14观察/);
});
test('official disclosure minute timestamps retain their precision without assigning midnight to date-only entries',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope();data.institutions={status:'ready',checkedAt:'2026-11-25T08:00:00Z',byCode:{'600000.SH':[{id:'cninfo-minute',code:'600000.SH',title:'回购进展公告',url:'https://static.cninfo.com.cn/finalpage/2026-11-25/123.PDF',sourceDate:'2026-11-25',publishedAt:'2026-11-25T02:15:00Z',precision:'minute',firstSeenAt:'2026-11-25T08:00:00Z',kind:'repurchase',summary:'公司回购进展披露；不等于外部机构买入。'}]}};f.setPayload(data);await f.component.refresh();assert.match(part(cards(f)[0],'institution-body').textContent,/2026-11-25 10:15 北京（分钟精度）.*不等于|不等于.*2026-11-25 10:15 北京（分钟精度）/);assert.doesNotMatch(part(cards(f)[0],'institution-body').textContent,/00:00/);
 const invalid=clone(data);invalid.institutions.byCode['600000.SH'][0].precision='day';assert.throws(()=>ui.validate(invalid),/机构披露/);
});
test('institution source pauses stay visible beside retained dated evidence and a successful empty snapshot does not fabricate matches',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope();data.institutions={status:'ready',checkedAt:'2026-11-25T08:00:00Z',byCode:{'600000.SH':[{id:'retained',code:'600000.SH',title:'已保存公告',url:'https://static.cninfo.com.cn/finalpage/2026-11-24/123.PDF',sourceDate:'2026-11-24',publishedAt:null,precision:'day',firstSeenAt:'2026-11-25T08:00:00Z',kind:'research_visit',summary:'已发布的调研活动记录。'}]}};f.setPayload(data);await f.component.refresh();f.change('strategy','institution');assert.equal(cards(f).length,1);data.institutions.partial=true;data.institutions.reason='仅核验已完成分页中的真实公告。';f.setPayload(data);await f.component.refresh();assert.equal(f.component.getState().institutions.status,'ready');assert.match(part(cards(f)[0],'institution-body').textContent,/仅核验已完成分页.*已保存公告/);data.institutions.status='held';data.institutions.reason='公告来源暂停，保留已保存记录。';data.institutions.checkedAt='2026-11-25T08:40:00Z';f.setPayload(data);await f.component.refresh();assert.equal(f.component.getState().institutions.status,'held');assert.match(part(cards(f)[0],'institution-body').textContent,/公告来源暂停.*已保存公告.*2026-11-24（日期精度）.*读取检查/);data.institutions={status:'ready',checkedAt:'2026-11-25T08:50:00Z',byCode:{}};f.setPayload(data);await f.component.refresh();assert.equal(cards(f).length,0);
});
test('tracking displays +1 +2 +3 from observations and never replaces future or missing values with zero',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),track=data.close.data.tracks[0];Object.assign(track.original,{anchorDay:'2026-11-20',day:'2026-11-20',generation:'2026-11-20-123',asOf:'2026-11-20T07:00:00Z',sourceFetchedAt:'2026-11-20T07:10:00Z',actualDiscoveryAt:'2026-11-20T08:00:00Z',conditionKnownAfter:'2026-11-20T07:00:00Z',activeUntil:'2026-11-23T01:30:00Z',chartUrls:{}});track.firstSeenAt='2026-11-20T08:00:00Z';track.observations[1]=observation(1,{targetDay:'2026-11-23',status:'ready',returnPercent:0});track.observations[3]=observation(3,{targetDay:'2026-11-25',status:'unavailable',reason:'suspension_missing_or_zero_trade_session'});f.setPayload(data);await f.component.refresh();f.click('tracking-tab');assert.equal(f.el('candidates').hidden,true);assert.equal(f.el('tracking').hidden,false);assert.match(f.table.querySelector('thead').textContent,/\+1日\+2日\+3日/);assert.match(f.el('tracking-rows').textContent,/0%— \/ 待满— \/ 缺资料/);assert.equal(f.el('tracking-rows').children[0].children[4].dataset.label,'+2日');assert.match(f.el('tracking-rows').children[0].children[5].title,/suspension_missing/);f.el('tabs').dispatchEvent({type:'keydown',key:'Home'});assert.equal(f.el('candidates-tab').focused,true);assert.equal(f.el('candidates').hidden,false);
});
test('polling preserves expanded evidence and chart DOM; 120-day switching uses only the mapped source URL',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();const first=cards(f)[0],detail=part(first,'research'),chart=part(first,'chart'),range=find(chart,node=>node.tagName==='select'),image=find(chart,node=>node.tagName==='img');detail.open=true;detail.dispatchEvent({type:'toggle'});range.value='120';range.dispatchEvent({type:'change'});const larger=find(chart,node=>node.tagName==='img');assert.match(larger.getAttribute('src'),/window=120$/);assert.notEqual(larger,image);await f.component.refresh();assert.equal(cards(f)[0],first);assert.equal(detail.open,true);assert.equal(find(chart,node=>node.tagName==='img'),larger);assert.equal(range.value,'120');assert.equal(f.calls.length,2);
});
test('native summary activation preserves both disclosures through range changes and refresh before asynchronous non-bubbling toggle arrives',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();f.change('strategy','trend');const card=cards(f)[0],research=part(card,'research'),institution=part(card,'institution'),range=find(part(card,'chart'),node=>node.tagName==='select'),pending=[];let prevented=false;
 function nativeActivation(detail){detail.querySelector('summary').dispatchEvent({type:'click',preventDefault(){prevented=true;}});detail.open=!detail.open;pending.push(()=>detail.dispatchEvent({type:'toggle',bubbles:false}));}
 nativeActivation(institution);nativeActivation(research);assert.equal(pending.length,2);range.value='120';range.dispatchEvent({type:'change'});assert.equal(research.open,true);assert.equal(institution.open,true);await f.component.refresh();assert.equal(cards(f)[0],card);assert.equal(research.open,true);assert.equal(institution.open,true);assert.equal(range.value,'120');assert.equal(f.el('strategy').value,'trend');for(const toggle of pending.splice(0))toggle();assert.equal(research.open,true);assert.equal(institution.open,true);
 nativeActivation(research);await f.component.refresh();assert.equal(research.open,false);assert.equal(institution.open,true);for(const toggle of pending)toggle();assert.equal(research.open,false);assert.equal(prevented,false);assert.equal(f.component.getState().expanded.get('close:600000.SH').has('research'),false);
});
test('HTTP failure malformed response and older report preserve previous rows charts times and selected filters',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();f.change('strategy','trend');const saved=f.component.getState().reports.close,card=cards(f)[0];f.setResponse(async()=>({ok:false,status:503}));await f.component.refresh();assert.equal(f.component.getState().reports.close,saved);assert.equal(cards(f)[0],card);assert.match(f.el('error').textContent,/503.*保留上次结果/);assert.equal(f.el('refresh').hidden,false);f.setResponse(null);const invalid=envelope();invalid.close.data.current[0].generation='different';f.setPayload(invalid);await f.component.refresh();assert.equal(f.component.getState().reports.close,saved);assert.match(f.el('error').textContent,/批次不一致/);const older=envelope();older.close.data.computedAt='2026-11-25T08:00:00Z';f.setPayload(older);await f.component.refresh();assert.equal(f.component.getState().reports.close,saved);assert.match(f.el('error').textContent,/时间回退/);assert.equal(f.el('strategy').value,'trend');
});
test('an unloaded batch never presents a zero count, while successfully loaded empty results do',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());
 assert.doesNotMatch(f.el('count').textContent,/0 只/);
 f.setResponse((path,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true})));
 const pending=f.component.refresh();
 assert.match(f.el('count').textContent,/正在读取/);
 assert.match(f.el('empty').textContent,/正在读取/);
 f.click('tracking-tab');assert.match(f.el('tracking-count').textContent,/正在读取/);f.click('candidates-tab');
 const deadline=[...f.timeouts.values()].find(timer=>timer.ms===20000);assert.ok(deadline);deadline.fn();await pending;
 assert.match(f.el('count').textContent,/尚未取得/);
 assert.match(f.el('error').textContent,/超时.*重新读取/);
 assert.doesNotMatch(f.el('error').textContent,/保留上次/);
 assert.equal(f.el('refresh').hidden,false);
 const data=envelope(),a14=report('a14');a14.current=[];a14.tracks=[];data.a14={status:'ready',data:a14};
 f.setResponse(null);f.setPayload(data);await f.component.refresh();
 assert.equal(cards(f).length,2);
 f.change('query','999999');assert.match(f.el('count').textContent,/0 只/);assert.match(f.el('empty').textContent,/暂无符合/);
 f.change('phase','a14');assert.match(f.el('count').textContent,/0 只/);assert.match(f.el('empty').textContent,/本批 14:00 没有通过复核的候选.*收盘/);
});
test('unavailable response retains a successful phase without copying it into the other phase',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();const saved=f.component.getState().reports.close;const data=envelope();data.close={status:'unavailable',data:null,reason:'本轮资料缺失'};f.setPayload(data);await f.component.refresh();assert.equal(f.component.getState().reports.close,saved);assert.match(f.el('status').textContent,/本轮资料缺失.*保留上次数据/);f.change('phase','a14');assert.equal(cards(f).length,0);
});
test('expired conditions leave the current pool but retain dated ledger and available 3-day tracking',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();f.setNow('2026-11-26T01:30:00Z');f.change('query','');assert.equal(cards(f).length,2);assert.ok(cards(f).every(card=>part(card,'stage').textContent.startsWith('已过期')));assert.equal(f.component.getState().reports.close.current.length,2);f.click('tracking-tab');assert.equal(f.el('tracking-rows').children.length,2);
});
test('fully expired close batches retain their dated archive and roster search',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());f.setNow('2026-11-26T01:35:00Z');await f.component.refresh();
 assert.equal(f.el('past').hidden,true);
 assert.match(f.el('count').textContent,/当前有效 0 只.*2026-11-25 收盘归档.*2 只/);
 assert.equal(cards(f).length,2);
 assert.ok(cards(f).every(card=>part(card,'stage').textContent.startsWith('已过期')));
 f.click('past');
 assert.equal(cards(f).length,2);
 assert.equal(f.el('empty').hidden,true);
 f.setResponse(async()=>({ok:true,json:async()=>lookupPayload([{code:'000792.SZ',name:'盐湖股份'}])}));
 f.change('query','000792');
 await runSymbolLookup(f);
 assert.match(f.el('symbol-lookup').textContent,/盐湖股份.*查看 K 线/s);
 assert.match(f.el('count').textContent,/当前有效 0 只/);
 assert.equal(cards(f).length,0);
 f.click('reset-filters');
 assert.equal(cards(f).length,2);
});
test('a partial name keeps matching candidates and shows other matches from the public roster',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();
 f.setResponse(async()=>({ok:true,json:async()=>lookupPayload([
  {code:'600000.SH',name:'研究甲'}, {code:'000792.SZ',name:'研究丙'}
 ])}));
 f.change('query','研究');
 assert.equal(cards(f).length,2);
 await runSymbolLookup(f);
 const panel=f.el('symbol-lookup').textContent;
 assert.match(panel,/研究丙.*000792\.SZ/s);
 assert.doesNotMatch(panel,/600000\.SH/);
 assert.equal(cards(f).length,2);
 assert.equal(lookupCalls(f).length,1);
});
test('desktop sorts the full candidate list, mounts a single stock card and retains the narrow card layout',async t=>{
 const f=fixture({desktop:true});t.after(()=>f.component.destroy());
 const data=envelope(),first=data.close.data.current[0],second=data.close.data.current[1];
 first.quoteMetrics={amountWan:32000,changePercent:-1.2};second.quoteMetrics={amountWan:61000,changePercent:3.1};
 for(let index=2;index<14;index++){
  const code='6000'+String(index).padStart(2,'0')+'.SH';
  data.close.data.current.push(row(code,{state:'near_B',quoteMetrics:{amountWan:index===13?130000:null,changePercent:0}}));
 }
 const rows=()=>f.el('table-rows').children;
 const codes=()=>rows().map(entry=>entry.dataset.code);
 const action=()=>rows()[0].firstElementChild.firstElementChild;
 f.setPayload(data);await f.component.refresh();
 assert.equal(rows().length,12);
 assert.equal(cards(f).length,0);
 assert.equal(f.el('th-state').getAttribute('aria-sort'),'descending');
 f.click('sort-amount');
 assert.deepEqual(codes().slice(0,3),['600013.SH','000001.SZ','600000.SH']);
 assert.equal(f.el('th-amount').getAttribute('aria-sort'),'descending');
 f.click('sort-amount');
 assert.deepEqual(codes().slice(0,3),['600000.SH','000001.SZ','600013.SH']);
 assert.equal(f.el('th-amount').getAttribute('aria-sort'),'ascending');
 action().dispatchEvent({type:'click'});
 assert.equal(cards(f).length,1);
 assert.equal(part(cards(f)[0],'code').textContent,'600000.SH');
 assert.equal(action().getAttribute('aria-expanded'),'true');
 await f.component.refresh();
 assert.equal(cards(f).length,1);
 f.click('close-detail');
 assert.equal(cards(f).length,0);
 assert.equal(action().focused,true);
 f.click('sort-change');
 assert.equal(codes()[0],'000001.SZ');
 assert.equal(f.el('th-change').getAttribute('aria-sort'),'descending');
 f.click('sort-distance');
 assert.equal(f.el('th-distance').getAttribute('aria-sort'),'ascending');
 action().dispatchEvent({type:'click'});
 f.change('query','999999');
 assert.equal(cards(f).length,0);
 assert.equal(f.el('details').hidden,true);
 f.change('query','');
 f.setDesktop(false);
 assert.equal(f.el('table').hidden,true);
 assert.equal(cards(f).length,12);
});
test('same-day worker progress is separate from the last published dated batch',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());f.setNow('2026-11-26T08:00:00Z');
 const data=envelope();data.a14={status:'ready',data:report('a14')};
 data.progress={daily:{day:'2026-11-26',status:'running',stage:'collecting',startedAt:'2026-11-26T07:10:00Z',total:3460,checked:300},
  a14:{day:'2026-11-26',status:'failed',startedAt:'2026-11-26T06:07:00Z',finishedAt:'2026-11-26T06:07:45Z'},
  closeCoverage:{...batch(),total:3460,ready:3455,missing:5}};
 f.setPayload(data);await f.component.refresh();
 assert.equal(f.el('today-date').textContent,'2026-11-26');
 assert.equal(f.el('today-close').dataset.status,'running');
 assert.match(f.el('today-close').textContent,/读取收盘日线.*300\/3,460/);
 assert.match(f.el('today-close-detail').textContent,/上次发布 2026-11-25.*有效日线 3,455\/3,460.*条件已过期/);
 assert.equal(f.el('today-a14').dataset.status,'failed');
 assert.match(f.el('today-a14-detail').textContent,/上次发布 2026-11-25.*条件已过期/);
 f.change('phase','a14');
 assert.match(f.el('date').textContent,/2026-11-25/);
 assert.equal(f.el('today-close').dataset.status,'running');
 assert.equal(f.el('today-a14').dataset.status,'failed');
 assert.equal(f.calls.length,1);
});
test('restoring a preset keeps saved search local until an explicit watchlist lookup',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();
 const prefs={phase:'close',strategy:'trend',shape:'all',query:'999999',sort:{key:'amount',direction:'ascending'},liveEnabled:false,combination:{board:'SH'}};
 assert.equal(f.component.dispatch({type:'restore-filters',value:prefs}),true);
 assert.equal(f.el('query').value,'999999');
 assert.equal(f.component.getState().sort.key,'amount');
 assert.equal(f.component.getCombinationFilters().board,'SH');
 assert.equal([...f.timeouts.values()].some(timer=>timer.ms===250),false);
 assert.equal(f.component.dispatch({type:'watchlist',value:['600000.SH']}),true);
 assert.equal(f.component.dispatch({type:'lookup-watch',value:'600000.SH'}),true);
 assert.equal(cards(f).length,1);
 assert.equal(part(cards(f)[0],'watch').dataset.watchCode,'600000.SH');
 assert.equal(part(cards(f)[0],'watch').getAttribute('aria-pressed'),'true');
 assert.equal(f.component.getCombinationFilters().board,'all');
 assert.equal(f.component.dispatch({type:'restore-filters',value:{...prefs,sort:{key:'invalid'}}}),false);
});
test('same-batch intraday quotes update table metrics without promoting the expired condition',async t=>{
 const live={schema:'books.a-share.live.v1',status:'partial',snapshot:{day:'2026-11-26',basisDay:'2026-11-25',generation:batch().generation,sourceId:'tencent-public-stock-quotes-v1',capturedAt:'2026-11-26T05:10:10Z',total:2,requested:2,quotes:[{code:'600000.SH',price:10.3,prevClose:10,changePercent:3,amountWan:42141,sourceAt:'2026-11-26T05:10:00Z'}]}};
 const f=fixture({desktop:true,live});t.after(()=>f.component.destroy());
 f.setNow('2026-11-26T05:11:00Z');await f.component.refresh();
 assert.deepEqual(f.calls.map(x=>x.path),['/api/a-share-daily/workbench','/api/a-share-daily/intraday-live']);
 assert.match(f.el('live-status').textContent,/部分股票缺报价.*1\/2/);
 assert.equal(f.el('live-basis').hidden,false);
 f.click('sort-amount');
 let [quoted,missing]=f.el('table-rows').children;
 assert.equal(quoted.dataset.code,'600000.SH');
 assert.equal(quoted.children[2].dataset.value,'42141');
 assert.equal(quoted.children[3].dataset.value,'3');
 assert.match(quoted.children[4].textContent,/已过期/);
 assert.equal(quoted.children[5].textContent,'10.3');
 assert.equal(missing.children[2].dataset.value,'');
 live.snapshot.quotes[0].prevClose=10.15;
 await f.component.refresh();
 [quoted]=f.el('table-rows').children;
 assert.equal(quoted.children[1].dataset.value,'');
 assert.equal(quoted.children[2].dataset.value,'42141');
 f.el('live-toggle').checked=false;f.el('live-toggle').dispatchEvent({type:'change'});
 assert.equal(f.el('live-price').hidden,true);
 assert.equal(f.el('table-rows').children[0].children.length,5);
 f.el('live-toggle').checked=true;f.el('live-toggle').dispatchEvent({type:'change'});
 assert.equal(f.el('live-price').hidden,false);
 f.setNow('2026-11-26T07:00:00Z');await f.component.refresh();
 assert.match(f.el('live-status').textContent,/末次盘中快照.*非交易时段.*1\/2/);
 assert.equal(f.el('live-basis').hidden,true);
 assert.equal(f.el('live-price').hidden,true);
 assert.equal(f.el('table-rows').children[0].children.length,5);
 assert.ok(f.el('table-rows').children.every(row=>row.children[2].dataset.value!=='42141'));
 assert.match(f.el('count').textContent,/2026-11-25 收盘归档 · 条件已过期/);
 assert.equal(f.el('live-toggle').checked,true);
 f.setNow('2026-11-27T05:11:00Z');await f.component.refresh();
 assert.equal(f.el('live-basis').hidden,true);
});
test('expiry timer removes B at the exact deadline even while the next report request is still pending',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();let release;f.setResponse(()=>new Promise(resolve=>release=resolve));const pending=f.component.refresh();const timer=[...f.timeouts.values()].find(timer=>timer.ms>10000);assert.ok(timer);assert.equal(f.component.getState().loading,true);f.setNow('2026-11-26T01:30:00Z');timer.fn();assert.equal(cards(f).length,2);assert.ok(cards(f).every(card=>part(card,'stage').textContent.startsWith('已过期')));assert.equal(f.calls.length,2);f.click('past');assert.equal(cards(f).length,2);assert.equal(f.el('past').hidden,true);release({ok:false,status:503});await pending;assert.equal(cards(f).length,2);assert.equal(f.component.getState().reports.close.current.length,2);
});
test('BFCache restoration demotes expired cards before a delayed refresh can resolve',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();f.env.dispatchEvent({type:'pagehide',persisted:true});assert.equal(f.timeouts.size,0);f.setNow('2026-11-26T01:30:00Z');let release;f.setResponse(()=>new Promise(resolve=>release=resolve));f.env.dispatchEvent({type:'pageshow',persisted:true});assert.equal(cards(f).length,2);assert.equal(f.component.getState().loading,true);assert.ok(cards(f).every(card=>part(card,'stage').textContent.startsWith('已过期')));release({ok:false,status:503});await settle();assert.equal(cards(f).length,2);assert.equal(f.intervals.size,1);
});
test('refresh recovery stays on the tracking tab',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();f.click('tracking-tab');
 f.setResponse(async()=>({ok:false,status:503}));await f.component.refresh();
 assert.match(f.el('error').textContent,/503/);assert.equal(f.el('refresh').hidden,false);assert.equal(f.el('candidates').hidden,true);
 f.setResponse(null);f.click('refresh');await settle();
 assert.equal(f.el('refresh').hidden,true);assert.equal(f.el('tracking').hidden,false);
 assert.equal(f.el('tracking-rows').children.length,2);
});
test('native missing-chart records remain honest observations with no legacy chart request',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope();data.close.data.current[0].chartUrls={};data.close.data.current[0].qualified=false;f.setPayload(data);await f.component.refresh();assert.match(part(cards(f)[0],'chart').textContent,/暂无可发布的同批日K/);assert.equal(all(part(cards(f)[0],'chart'),node=>node.tagName==='img').length,0);assert.deepEqual(f.calls.map(call=>call.path),['/api/a-share-daily/workbench']);
});
test('a broken optional ladder or event review leaves candidate and chart rendering recoverable',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),item=data.close.data.current[0];
 item.research.position={limitUp:{status:'ready',atLimit:true,consecutiveCount:1}};
 const group={kind:'repurchase',counts:[{horizon:1,sampleCount:1,medianExcessPercent:1.5,upPercent:100,pendingCount:0,missingCount:0}]};
 const review={basis:{from:'2026-11-24',to:'2026-11-24'},events:[{id:'1',url:'https://static.cninfo.com.cn/finalpage/2026-11-24/1.PDF',anchorDay:'2026-11-25',returns:{1:1.5}}],groups:[group]};
 const ladder={coverage:{currentComparable:3000},previousDay:'2026-11-24',fetchedAt:'2026-11-25T07:10:00Z',sections:[{boards:1,count:15,onePriceCount:3,priorCount:12,continued:2,comparable:12,meanReturnPercent:0.5}]};
 data.close.data.cardEvidence={computedAt:data.close.data.computedAt,ladder,eventsByCode:{'600000.SH':review,'000001.SZ':clone(review)}};
 const good=clone(data);f.setPayload(data);await f.component.refresh();
 const chart=find(part(cards(f)[0],'chart'),node=>node.tagName==='img');
 assert.match(part(cards(f)[0],'ladder').textContent,/首板.*3,000|3,000.*首板/);
 assert.match(part(cards(f)[0],'event-review').textContent,/巨潮公告.*回购/);
 ladder.sections=[null];review.basis=undefined;
 f.setPayload(data);await f.component.refresh();
 assert.equal(f.el('error').hidden,true);assert.equal(cards(f).length,2);
 assert.equal(find(part(cards(f)[0],'chart'),node=>node.tagName==='img'),chart);
 assert.match(part(cards(f)[0],'ladder').textContent,/梯队暂不可用/);
 assert.match(part(cards(f)[0],'event-review').textContent,/回看暂不可用/);
 assert.match(part(cards(f)[1],'event-review').textContent,/巨潮公告.*回购/);
 f.setPayload(good);await f.component.refresh();
 assert.equal(f.calls.length,3);assert.match(part(cards(f)[0],'event-review').textContent,/巨潮公告.*回购/);
});
test('listed close-watch families use only their bound workbench chart without granting B or fabricating missing levels',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),item=row('600001.SH',{id:'listed-watch',familyId:'close-limitup-watch',setupId:'close-limitup:2026-11-25',ruleIds:['close-limitup'],strategy:'short-term',state:'watch',qualified:false,reference:{close:12,trigger:null,invalidation:null},research:{rules:[{id:'close-limitup',label:'收盘涨停观察'}]}});item.chartUrls=Object.fromEntries([60,120].map(window=>[window,'/api/a-share-daily/workbench-chart?'+new URLSearchParams({generation:item.generation,code:item.code,window:String(window)})]));data.close.data.current=[item];data.close.data.tracks=[];f.setPayload(data);await f.component.refresh();assert.equal(cards(f).length,1);assert.equal(part(cards(f)[0],'stage').textContent,'截至2026-11-25 收盘：收盘近涨停（次日待核验）');assert.equal(part(cards(f)[0],'reason').textContent,'参考价 12');assert.equal(part(cards(f)[0],'plan').hidden,false);assert.equal(part(cards(f)[0],'plan-levels').textContent,'');assert.match(part(cards(f)[0],'plan-note').textContent,/持续一字、封死或无法核实可成交则跳过.*开板后等待新的回踩或突破条件/);assert.doesNotMatch(part(cards(f)[0],'reason').textContent,/[<>] —/);assert.match(find(part(cards(f)[0],'chart'),node=>node.tagName==='img').getAttribute('src'),/^\/api\/a-share-daily\/workbench-chart\?/);assert.doesNotMatch(part(cards(f)[0],'research-body').textContent,/样本 0|验证通过|15日平均变化 0/);
 for(const patch of [{qualified:true},{state:'triggered_B'},{familyId:'key-k-entry-16'},{reference:{close:12,trigger:12.1,invalidation:null}}]){const invalid=clone(data);Object.assign(invalid.close.data.current[0],patch);assert.throws(()=>ui.validate(invalid),/日K/);}
 const invalid=clone(data);invalid.close.data.current[0].chartUrls[60]+='&raw=true';assert.throws(()=>ui.validate(invalid),/日K/);
});
test('network overlap cannot overwrite a newer successful report',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());let release;f.setResponse(()=>new Promise(resolve=>release=resolve));const pending=f.component.refresh();await settle();f.setResponse(null);const newer=envelope();newer.close.data.computedAt='2026-11-25T08:50:00Z';f.setPayload(newer);await f.component.refresh();release({ok:true,json:async()=>envelope()});await pending;assert.equal(f.calls[0].init.signal.aborted,true);assert.equal(f.component.getState().reports.close.computedAt,newer.close.data.computedAt);assert.equal(f.timeouts.size,1);
});
test('hidden and BFCache lifecycle stop requests and timers then resume one visible poll',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();assert.equal(f.intervals.size,1);f.doc.hidden=true;f.doc.dispatchEvent({type:'visibilitychange'});assert.equal(f.intervals.size,0);await f.tick();await f.component.refresh();assert.equal(f.calls.length,1);f.doc.hidden=false;f.doc.dispatchEvent({type:'visibilitychange'});await settle();assert.equal(f.calls.length,2);assert.equal(f.intervals.size,1);f.env.dispatchEvent({type:'pagehide',persisted:true});assert.equal(f.intervals.size,0);f.env.dispatchEvent({type:'pageshow',persisted:true});await settle();assert.equal(f.calls.length,3);assert.equal(f.intervals.size,1);f.component.destroy();assert.equal(f.intervals.size,0);assert.equal(f.timeouts.size,0);assert.equal([...f.doc.events.values()].reduce((n,events)=>n+events.size,0),0);
});
test('chart failures only affect the current visible image and retry after the next successful batch read',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();
 const chart=part(cards(f)[0],'chart'),image=()=>find(chart,node=>node.tagName==='img'),range=find(chart,node=>node.tagName==='select');
 const select=value=>{range.value=value;range.dispatchEvent({type:'change'});};
 const old60=image();
 select('120');
 const detached120=image(),url=detached120.getAttribute('src');
 assert.match(url,/window=120$/);
 old60.dispatchEvent({type:'error'});
 assert.equal(image(),detached120,'the previous range cannot replace the current image');
 assert.equal(f.component.getState().chartErrors.size,0);
 f.change('query','000001');
 Object.assign(detached120,{complete:true,naturalWidth:0});
 detached120.dispatchEvent({type:'error'});
 assert.equal(f.component.getState().chartErrors.size,0,'a filtered-out card cannot publish an image failure');
 f.change('query','');
 assert.notEqual(image(),detached120);
 const sibling=cards(f)[1],siblingBody=part(sibling,'research-body'),siblingChild=siblingBody.firstElementChild;
 image().dispatchEvent({type:'error'});
 assert.match(chart.textContent,/日K载入失败/);
 assert.match(f.el('results').textContent,/B 突破观察价 > 10.1/);
 assert.equal(siblingBody.firstElementChild,siblingChild,'a single broken image does not rerender the other cards');
 select('60');
 assert.match(image().getAttribute('src'),/window=60$/);
 select('120');
 assert.equal(image(),null);
 assert.equal(f.calls.length,1,'an image event does not start a batch poll');
 f.setResponse(()=>({ok:false,status:503}));await f.component.refresh();
 assert.match(chart.textContent,/日K载入失败/);
 const siblingImage=find(part(sibling,'chart'),node=>node.tagName==='img');
 f.setResponse(null);await f.component.refresh();
 assert.equal(image().getAttribute('src'),url,'the same generation and window can retry after a good batch read');
 assert.equal(find(part(sibling,'chart'),node=>node.tagName==='img'),siblingImage);
 assert.equal(f.component.getState().chartErrors.size,0);
});
test('changing one chart window preserves sibling card content and the current select',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();
 const [first,second]=cards(f),select=find(part(first,'chart'),el=>el.tagName==='select');
 const sibling=part(second,'research-body').firstElementChild;
 select.focus();select.value='120';select.dispatchEvent({type:'change'});
 assert.equal(part(second,'research-body').firstElementChild,sibling);
 assert.equal(find(part(first,'chart'),el=>el.tagName==='select'),select);
 assert.equal(select.focused,true);
 assert.match(find(part(first,'chart'),el=>el.tagName==='img').getAttribute('src'),/window=120$/);
});
test('schema and phase contract reject incomplete batches external charts fabricated observations and mixed phase rows',()=>{
 for(const mutate of [v=>v.schema='other',v=>v.close.data.completed=false,v=>v.close.data.datasetBound=false,v=>v.close.data.current[0].phase='a14',v=>v.close.data.current[0].reference.close=null,v=>v.close.data.current[0].chartUrls[60]='https://other.invalid/chart.svg',v=>v.close.data.tracks[0].observations[1].returnPercent=0,v=>v.close.data.tracks[0].observations[1]=observation(1,{targetDay:'2026-11-26',status:'ready',returnPercent:0}),v=>v.close.data.tracks[0].observations[1]=observation(1,{targetDay:'2026-11-24',status:'ready',returnPercent:0}),v=>v.close.data.current.push(clone(v.close.data.current[0]))]){const data=envelope();mutate(data);assert.throws(()=>ui.validate(data));}
 assert.equal(ui.observationLabel(observation(3)),'— / 待满');assert.equal(ui.observationLabel(observation(3,{status:'ready',targetDay:'2026-11-30',returnPercent:-1.2})),'-1.2%');assert.equal(ui.validate(envelope()).close.data.tracks[0].original.firstSeenAt,undefined);
});
test('active chart identity includes the stock family, setup date or original rule and exact parameters',()=>{
 const data=envelope(),native=data.close.data.current[1];
 Object.assign(native,{familyId:'viprasol-original-long-next-open-13',setupId:'trend-structure',ruleIds:['trend-structure']});
 native.chartUrls=Object.fromEntries([60,120].map(window=>[window,'/api/a-share-daily/viprasol-current-chart?'+new URLSearchParams({generation:native.generation,code:native.code,rule:native.setupId,window:String(window)})]));
 assert.equal(ui.validate(data),data);
 for(const [index,mutate] of [
  [0,url=>url.replace('setup=2026-11-24','setup=2026-11-23')],
  [0,url=>url+'&setup=2026-11-24'],
  [0,url=>url+'&raw=true'],
  [1,url=>url.replace('rule=trend-structure','rule=alternate')],
  [1,url=>url.replace('viprasol-current-chart','entry-current-chart')],
  [1,url=>url+'#section']
 ]){
  const invalid=clone(data),item=invalid.close.data.current[index];item.chartUrls[60]=mutate(item.chartUrls[60]);
  assert.throws(()=>ui.validate(invalid),/日K/);
 }
 const differentDay=clone(data),item=differentDay.close.data.current[0];
 item.setupId=item.code+':'+item.day;item.chartUrls[60]=item.chartUrls[60].replace('setup=2026-11-24','setup=2026-11-25');
 assert.throws(()=>ui.validate(differentDay),/日K/);
});
test('only the new controller mounts the workbench; retired page controllers and old import workspace remain absent',()=>{
 const html=fs.readFileSync(require.resolve('../screening/index.html'),'utf8');assert.equal([...html.matchAll(/src="stock-desk-controller\.js\?/g)].length,1);for(const id of ['stock-desk','stock-desk-card-template','stock-desk-tracking-rows'])assert.match(html,new RegExp('id="'+id+'"'));assert.doesNotMatch(html,/src="(?:trend-controller|entry-opportunities-controller|viprasol-opportunities-controller|schemes-controller|review)\.js/);assert.doesNotMatch(html,/id="(?:entry-opportunities|viprasol-opportunities|trend-research-view|pick-file)"/);const source=fs.readFileSync(require.resolve('../screening/stock-desk-controller.js'),'utf8');assert.doesNotMatch(source,/signal-chart|research-data\/snapshot|\.style\.|localStorage|location\.(?:href|assign)/);assert.equal(ui.mount({getElementById:()=>null}),null);
});

test('chart controls name trading sessions and keep dated state distinct from holding or prediction periods',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());await f.component.refresh();const card=cards(f)[0],range=find(part(card,'chart'),node=>node.tagName==='select');assert.equal(range.getAttribute('aria-label'),'研究甲图表交易日范围');assert.equal(range.children[0].textContent,'近60个交易日');assert.equal(range.children[1].textContent,'近120个交易日');assert.match(part(card,'stage').textContent,/截至2026-11-25 收盘：接近 B 突破位/);assert.doesNotMatch(part(card,'stage').textContent,/今日|卖出|失效/);assert.equal(f.calls.length,1);const html=fs.readFileSync(require.resolve('../screening/index.html'),'utf8');assert.match(html,/窗口不是持仓或预测期/);assert.match(html,/纵轴以窗口首日收盘为0%/);
});
test('market position uses explicit denominators and phase-local data instead of borrowing the close into 14:00',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope();data.close.data.marketContext.position={scope:'current_roster_sh_sz_mainboard',benchmark:{regime:'bullish_trend'},breadth:{validPairs:3000,advancers:1700,decliners:1200,flat:100,aboveMa20Count:1800,ma20Denominator:2900,aboveMa20Percent:62.07},limitUpLike:{count:42},coverage:{ready:3100,total:3460},sector:{status:'unavailable',knownCount:0}};f.setPayload(data);await f.component.refresh();assert.match(f.el('market-position').textContent,/沪深300 上行.*涨1,700.*跌1,200.*平100.*可比3,000只.*1,800\/2,900.*62.07%.*覆盖 3,100\/3,460/);assert.doesNotMatch(f.el('market-position').textContent,/主力|热点|行业领先/);data.a14={status:'ready',data:report('a14')};f.setPayload(data);f.setNow('2026-11-25T06:02:00Z');await f.component.refresh();f.change('phase','a14');assert.equal(f.el('market-position').textContent,'市场位置：本时点资料暂缺');
});
test('daily plan zones and existing-position T filter stay unqualified and show only the selected model references',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),item=contextRow();data.close.data.current.push(item);f.setPayload(data);await f.component.refresh();f.change('strategy','t-plan');assert.equal(cards(f).length,1);assert.equal(f.el('shape').querySelector('option[value="daily-setup-watch:range-support"]').textContent,'真实日线条件');const card=cards(f)[0];assert.equal(card.dataset.conditionId,item.id);assert.match(part(card,'plan-levels').textContent,/B 买入观察区9.8–10.2.*减仓观察区11.5–12.*B 突破观察价> 10.5.*S 失效参考位< 9.4/);assert.match(part(card,'plan-note').textContent,/已有|可卖底仓/);assert.match(part(card,'plan-note').textContent,/当天新买的普通 A 股最早下一交易日卖出/);assert.match(part(card,'position').textContent,/强于 85%（3,000只）.*60日区间位置 24%.*5日 \+2%/);assert.doesNotMatch(part(card,'position').textContent,/连续近涨停|0连/);assert.equal(f.component.getState().reports.close.current.at(-1).qualified,false);assert.doesNotMatch(part(card,'stage').textContent,/验证通过|价格触发/);assert.match(find(part(card,'chart'),node=>node.tagName==='img').getAttribute('src'),/context-chart.*kind=range-support/);
});
test('same-code context models keep coherent plan zones and exact chart kind after shape changes',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),first=contextRow(),second=contextRow('support-reclaim');second.reference={close:10,trigger:10.8,invalidation:8.9};second.research.plan={...second.research.plan,trigger:10.8,invalidation:8.9,buyZone:{low:9,high:9.3},reduceZone:null,holdingRequired:false};data.close.data.current=[first,second];data.close.data.tracks=[];f.setPayload(data);await f.component.refresh();assert.equal(cards(f).length,1);f.change('shape','daily-setup-watch:support-reclaim');assert.match(part(cards(f)[0],'plan-levels').textContent,/B 买入观察区9–9.3.*B 突破观察价> 10.8.*S 失效参考位< 8.9/);assert.doesNotMatch(part(cards(f)[0],'plan-levels').textContent,/11.5|9.8/);assert.match(find(part(cards(f)[0],'chart'),node=>node.tagName==='img').getAttribute('src'),/kind=support-reclaim/);assert.match(part(cards(f)[0],'reason').textContent,/B 突破观察价 > 10.8/);
});
test('same-class historical path stays inline with its own counts horizons and distribution, never replaces actual three-day tracking',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),item=contextRow();item.research.analogue=analogue();data.close.data.current=[item];data.close.data.tracks=[{id:item.id,firstSeenAt:item.firstSeenAt,original:clone(item),observations:clone(item.observations)}];f.setPayload(data);await f.component.refresh();const host=part(cards(f)[0],'analogue');assert.match(host.textContent,/历史收盘路径，非预测或交易收益.*3交易日40.*15交易日40.*完整15日路径 40例 \/ 12只 \/ 14个信号日/);assert.equal(all(host,node=>node.tagName==='svg').length,1);assert.equal(all(host,node=>node.tagName==='polyline').length,1);assert.equal(all(host,node=>node.tagName==='polygon').length,1);assert.equal(all(host,node=>node.tagName==='a').length,0);assert.match(host.textContent,/当前名册回看.*不替代本股实际3日跟踪/);f.click('tracking-tab');assert.match(f.el('tracking-rows').textContent,/待满/);assert.doesNotMatch(f.el('tracking-rows').textContent,/1.2%|0.8%/);
});
test('zero mature analogues keep genuine counts and missing returns, and never draw a synthetic flat path',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),item=contextRow(),value=analogue();for(const stats of Object.values(value.horizons))Object.assign(stats,{sampleCount:0,stockCount:0,signalDayCount:0,meanReturnPercent:null,medianReturnPercent:null,worstDrawdownPercent:null,adequate:false,reasons:['尚无成熟样本']});Object.assign(value.path,{sampleCount:0,stockCount:0,signalDayCount:0,median:null,p25:null,p75:null,adequate:false,reasons:['尚无成熟路径']});item.research.analogue=value;data.close.data.current=[item];data.close.data.tracks=[];f.setPayload(data);await f.component.refresh();const host=part(cards(f)[0],'analogue');assert.match(host.textContent,/3交易日0———.*15交易日0———/);assert.match(host.textContent,/完整15日路径：0例.*尚无可绘制的成熟路径/);assert.doesNotMatch(host.textContent,/0%|\+0/);assert.equal(all(host,node=>node.tagName==='svg').length,0);
});
test('context routes and plans reject a different model wrong dates or promoted qualification and preserve last success',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),item=contextRow();data.close.data.current=[item];data.close.data.tracks=[];f.setPayload(data);await f.component.refresh();const previous=f.component.getState().reports.close;
 for(const mutate of [v=>v.research.plan.signalDay='2026-11-24',v=>v.research.plan.qualified=true,v=>v.research.plan.buyZone={low:11,high:10},v=>v.chartUrls[60]=v.chartUrls[60].replace('range-support','support-reclaim'),v=>v.chartUrls[60]+='&raw=true',v=>v.qualified=true,v=>v.state='triggered_B']){const invalid=clone(data);mutate(invalid.close.data.current[0]);assert.throws(()=>ui.validate(invalid),/计划|日K/);f.setPayload(invalid);await f.component.refresh();assert.equal(f.component.getState().reports.close,previous);assert.equal(cards(f).length,1);}
 const invalid=clone(data);invalid.close.data.current[0].research.analogue=analogue();invalid.close.data.current[0].research.analogue.path.median.pop();assert.throws(()=>ui.validate(invalid),/15个后续交易日/);
});

test('consecutive near-limit sessions appear only for an actually near-limit current observation',async t=>{
 const f=fixture();t.after(()=>f.component.destroy());const data=envelope(),item=contextRow();data.close.data.current=[item];data.close.data.tracks=[];f.setPayload(data);await f.component.refresh();assert.doesNotMatch(part(cards(f)[0],'position').textContent,/连续近涨停/);item.research.position.limitUp={status:'ready',atLimit:true,consecutiveCount:3,onePrice:true};f.setPayload(data);await f.component.refresh();assert.match(part(cards(f)[0],'position').textContent,/连续近涨停 3日（一字价）/);assert.equal(f.component.getState().reports.close.current[0].qualified,false);
});
