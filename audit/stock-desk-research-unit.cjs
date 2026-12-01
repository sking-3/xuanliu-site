'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mount,storageKey,stockCode}=require('../screening/stock-desk-research.js');
const {defaults}=require('../screening/stock-desk-filters.js');

class Element{
 constructor(tag='div'){this.tagName=tag;this.events=new Map();this.children=[];this.dataset={};this.attrs={};this.value='';this.open=false;this.checked=false;this.own='';}
 addEventListener(type,fn){if(!this.events.has(type))this.events.set(type,new Set());this.events.get(type).add(fn);}
 removeEventListener(type,fn){this.events.get(type)?.delete(fn);}
 send(type,props){for(const fn of this.events.get(type)||[])fn({target:this,preventDefault(){},...props});}
 set textContent(value){this.replaceChildren();this.own=String(value);}
 get textContent(){return this.own+this.children.map(node=>node.textContent).join(' ');}
 setAttribute(key,value){this.attrs[key]=value;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.own='';this.children=nodes;}
 closest(value){return value==='[data-stock-desk-watch]'&&this.dataset.watchCode?this:null;}
}
const fieldIds=['saved','preset-name','save-preset','preset-list','load-preset','delete-preset','watch-code','add-watch','watch-list','open-watch','delete-watch','saved-status','results',
 'replay','replay-form','replay-day','replay-until','replay-code','replay-simulate','replay-days','replay-status','replay-result'];
const now=()=>Date.parse('2026-12-02T07:01:00.000Z');
const lastDay='2026-12-01',code='000792.SZ';
const closeFilter={phase:'close',strategy:'trend',shape:'entry:shape',query:'盐湖股份',sort:{key:'amount',direction:'descending'},live:{enabled:false}};
const combo={...defaults,board:'SZ',sector:'基础化工',minRoe:8,minAmountWan:10000};
const settle=async()=>{for(let index=0;index<3;index++)await new Promise(setImmediate);};

function memory(raw=null){
 return {key:storageKey,failGet:false,failSet:false,value:raw,
  getItem(name){assert.equal(name,this.key);if(this.failGet)throw Error('storage denied');return this.value;},
  setItem(name,value){assert.equal(name,this.key);if(this.failSet)throw Error('storage full');this.value=value;}
 };
}
function fixture(t,{storage=memory(),responses=[]}={}){
 const env=new Element(),nodes=new Map(fieldIds.map(id=>[id,new Element()])),actions=[],calls=[];
 const doc={defaultView:env,getElementById:id=>nodes.get(id.slice('stock-desk-'.length)),createElement:tag=>new Element(tag)};
 const el=id=>nodes.get(id);el('replay-until').value='15:00';
 env.setTimeout=setTimeout;env.clearTimeout=clearTimeout;
 let state=structuredClone(closeFilter);
 const desk={getState:()=>state,getCombinationFilters:()=>combo,dispatch:action=>{actions.push(action);return true;}};
 const app=mount(doc,desk,{storage,now,fetch:(url,init)=>{
  calls.push({url:new URL(url,'https://books.test'),init});
  if(!responses.length)throw Error('unexpected request');
  const response=responses.shift();return typeof response==='function'?response(url,init):Promise.resolve({ok:true,json:async()=>response});
 }});
 t.after(()=>app.destroy());
 return {el,env,actions,calls,storage,app,setState:value=>{state=value;},click:id=>el(id).send('click'),replayOpen:()=>{el('replay').open=true;el('replay').send('toggle');}};
}

test('stock codes normalize fullwidth, input prefixes and suffixes while keeping the recognized board',()=>{
 assert.equal(stockCode('０００７９２．ｓｚ'),code);
 assert.equal(stockCode('sz000792'),code);
 assert.equal(stockCode('600519'),'600519.SH');
 for(const text of ['000792.SH','600519.SZ','300750.SZ','688001.SH','920001.BJ','盐湖股份'])assert.equal(stockCode(text),null);
});

test('saving, updating, applying and deleting a named preset use one browser storage key',t=>{
 const f=fixture(t),{el,storage,actions,calls}=f;
 assert.equal(el('load-preset').disabled,true);
 el('preset-name').value='  午后筛选  ';f.click('save-preset');
 const saved=JSON.parse(storage.value);
 assert.deepEqual(saved,{version:1,presets:[{name:'午后筛选',value:{phase:'close',strategy:'trend',shape:'entry:shape',query:'盐湖股份',
  sort:{key:'amount',direction:'descending'},combination:combo,liveEnabled:false}}],watches:[]});
 assert.equal(el('preset-list').value,'午后筛选');
 assert.equal(el('load-preset').disabled,false);
 f.setState({...closeFilter,phase:'a14',query:'000792',live:{enabled:true}});f.click('save-preset');
 assert.equal(JSON.parse(storage.value).presets.length,1);
 f.click('load-preset');
 assert.deepEqual(actions.at(-1),{type:'restore-filters',value:{...saved.presets[0].value,phase:'a14',query:'000792',liveEnabled:true}});
 f.click('delete-preset');
 assert.equal(JSON.parse(storage.value).presets.length,0);
 assert.equal(el('delete-preset').disabled,true);
 assert.equal(calls.length,0);
});

test('manual self selection persists across reload and card toggle dispatches only normalized published codes',t=>{
 const f=fixture(t),{el,storage,actions}=f;
 el('watch-code').value='000792.SH';f.click('add-watch');
 assert.match(el('saved-status').textContent,/请输入有效/);
 assert.equal(storage.value,null);
 el('watch-code').value='０００７９２．ｓｚ';f.click('add-watch');
 assert.deepEqual(actions.at(-1),{type:'watchlist',value:[code]});
 assert.equal(el('watch-code').value,'');
 f.click('open-watch');assert.deepEqual(actions.at(-1),{type:'lookup-watch',value:code});
 const button=new Element('button');button.dataset={watchCode:'600519.SH',watchName:'贵州茅台'};
 el('results').send('click',{target:button});
 assert.deepEqual(actions.at(-1),{type:'watchlist',value:[code,'600519.SH']});
 const second=fixture(t,{storage});
 assert.match(second.el('watch-list').textContent,/贵州茅台 600519.SH/);
 assert.deepEqual(second.actions.at(-1),{type:'watchlist',value:[code,'600519.SH']});
 el('results').send('click',{target:button});
 assert.deepEqual(actions.at(-1),{type:'watchlist',value:[code]});
 second.env.send('storage',{key:storageKey});
 assert.deepEqual(second.actions.at(-1),{type:'watchlist',value:[code]});
 second.el('watch-list').value=code;second.el('watch-list').send('change');second.click('delete-watch');
 assert.deepEqual(second.actions.at(-1),{type:'watchlist',value:[]});
 assert.equal(f.calls.length+second.calls.length,0);
});

test('malformed storage degrades locally and failed writes preserve previous rendered selections',t=>{
 const storage=memory('{');const f=fixture(t,{storage});
 assert.match(f.el('saved-status').textContent,/无法读取/);
 f.el('preset-name').value='重建';f.click('save-preset');
 assert.equal(JSON.parse(storage.value).presets[0].name,'重建');
 storage.failSet=true;
 f.el('watch-code').value=code;f.click('add-watch');
 assert.match(f.el('saved-status').textContent,/写入失败/);
 assert.deepEqual(JSON.parse(storage.value).watches,[]);
 assert.deepEqual(f.actions.at(-1),{type:'watchlist',value:[]});
 assert.equal(f.el('load-preset').disabled,false);
 const denied=memory();denied.failGet=true;
 const second=fixture(t,{storage:denied});
 assert.match(second.el('saved-status').textContent,/无法读取/);
 second.el('preset-name').value='尝试';second.click('save-preset');
 assert.match(second.el('saved-status').textContent,/无法写入/);
 assert.equal(f.calls.length+second.calls.length,0);
});

const emptyCoverage={snapshots:0,observed:0,targets:0,rejected:0,from:null,to:null};
function replay({day=lastDay,until='15:00',stock=null,availableDays=[lastDay],status='not_collected',coverage=emptyCoverage,events=[],enabled=false,trades=[],simulationStatus=enabled?'no_eligible_entry':'disabled'}={}){
 return {schema:'books.a-share.replay.v1',day,code:stock,until,availableDays,status,coverage,events,
  simulation:{enabled,status:simulationStatus,buyCostRate:.0015,sellCostRate:.0015,totalTrades:trades.length,trades},
  method:{sampling:'只回看实际归档的盘中快照。',assumedThreshold:'延续上一批观察位属于假设。',exit:'下一交易日开盘报价。'}};
}
const sample={price:10.25,sourceAt:'2026-12-01T01:35:06.000Z',capturedAt:'2026-12-01T01:35:10.000Z'};
const coverage={...emptyCoverage,snapshots:2,observed:1,targets:4,marketTargets:4,marketTotal:5,from:sample.sourceAt,to:'2026-12-01T01:40:00.000Z'};
const crossing={...sample,code,state:'break',scope:'as_known',knownAt:'2026-11-30T08:00:00.000Z',activeUntil:'2026-12-01T07:00:00.000Z',
 trigger:10.2,invalidation:9.6,familyId:'daily-setup-watch',setupId:'range-support:2026-11-30'};

test('replay open defaults to the actual latest archive; cutoff and no-archive states are distinct',async t=>{
 const f=fixture(t,{responses:[replay({day:lastDay,status:'ready',coverage,events:[crossing]}),replay({until:'09:30'}),replay({day:'2026-11-26',availableDays:[lastDay]})]});
 f.replayOpen();await settle();
 assert.equal(f.calls[0].url.searchParams.has('day'),false);
 assert.equal(f.el('replay-day').value,lastDay);
 assert.match(f.el('replay-result').textContent,/腾讯公开行情.*单次最多请求 4 \/ 5 只候选.*行情时间（北京）.*归档时间（北京）.*快照间观察到突破/);
 assert.match(f.el('replay-result').textContent,/箱体支撑观察 · 2026-11-30/);
 assert.doesNotMatch(f.el('replay-result').textContent,/range-support:/);
 assert.match(f.el('replay-days').textContent,/2026-12-01/);
 f.el('replay-until').value='09:30';f.el('replay-form').send('submit');await settle();
 assert.match(f.el('replay-status').textContent,/该日截至 09:30 还没有可核验/);
 assert.equal(f.el('replay-result').textContent,'');
 f.el('replay-day').value='2026-11-26';f.el('replay-until').value='15:00';f.el('replay-form').send('submit');await settle();
 assert.match(f.el('replay-status').textContent,/2026-11-26 截至 15:00 未读到/);
 assert.equal(f.calls[2].url.searchParams.get('day'),'2026-11-26');
 assert.equal(f.calls[2].init.credentials,'omit');
});

test('only the current replay response can render and T+1 simulation stays visibly modeled',async t=>{
 let finishOld;
 const old=new Promise(resolve=>{finishOld=resolve;});
 const exit={price:10.4,sourceAt:'2026-12-02T01:33:00.000Z',capturedAt:'2026-12-02T01:35:00.000Z'};
 const view=replay({stock:code,status:'partial',coverage,events:[crossing],enabled:true,simulationStatus:'complete',trades:[{
  code,scope:'assumed_threshold',entry:sample,exit,nextSession:'2026-12-02',grossReturnPercent:1.46,netReturnPercent:1.16
 }]});
 const f=fixture(t,{responses:[()=>old,view]});
 f.replayOpen();
 const stale=f.calls[0];
 f.el('replay-day').value=lastDay;f.el('replay-code').value='000792';f.el('replay-simulate').checked=true;
 f.el('replay-form').send('input');
 assert.equal(stale.init.signal.aborted,true);
 f.el('replay-form').send('submit');await settle();
 assert.equal(f.calls[1].url.searchParams.get('simulate'),'1');assert.equal(f.calls[1].url.searchParams.get('code'),code);
 const result=f.el('replay-result').textContent;
 assert.match(result,/做多模拟 · T\+1.*买入成本 0.15%.*卖出成本 0.15%/);
 assert.match(result,/扣成本收益率.*按假设延续观察位.*1.16%/);
 assert.match(f.el('replay-status').textContent,/覆盖不完整/);
 finishOld({ok:true,json:async()=>replay({day:null,availableDays:[]})});await settle();
 assert.match(f.el('replay-result').textContent,/估算卖出价/);
});

test('invalid replay values stay local; observed crossing without a later quote keeps simulation pending',async t=>{
 const f=fixture(t,{responses:[replay({status:'ready',coverage,events:[crossing],enabled:true,simulationStatus:'waiting_next_quote'})]});
 f.el('replay-day').value='2026-12-03';f.el('replay-form').send('submit');
 assert.match(f.el('replay-status').textContent,/今天或以前/);
 f.el('replay-day').value=lastDay;f.el('replay-until').value='09:15';f.el('replay-form').send('submit');
 assert.match(f.el('replay-status').textContent,/09:30 至 15:00/);
 assert.equal(f.calls.length,0);
 f.el('replay-until').value='15:00';f.el('replay-simulate').checked=true;f.el('replay-form').send('submit');await settle();
 assert.match(f.el('replay-result').textContent,/尚无后续归档报价用于估算买入/);
 assert.doesNotMatch(f.el('replay-result').textContent,/估算卖出价/);
});
