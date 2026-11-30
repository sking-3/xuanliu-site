'use strict';
const assert=require('node:assert/strict');
const UI=require('../home-ranking.js');
const T=Date.parse('2026-11-10T10:40:00Z'),iso=n=>new Date(n).toISOString(),copy=v=>JSON.parse(JSON.stringify(v));
const address='0x'+'1'.repeat(40);
function fixture(){return {
 feed:{status:'ready',source:{fetchedAt:iso(T-60000),snapshotAt:iso(T-120000),positionVerification:{completedAt:iso(T-30000)}},traders:[{id:'hl-'+address,accountId:address,name:'Trader A',pnl:12000000,positionCheck:{checkedAt:iso(T-40000)}}]},
 portfolios:{generatedAt:iso(T-10000),accounts:{[address]:{fetchedAt:iso(T-60000),pnl:9000000}}},
 analytics:{generatedAt:iso(T-10000),accounts:{[address]:{fetchedAt:iso(T-60000),value:75,count:40}}}
};}
const Data={
 validateFeed(p){if(p.status!=='ready'||!Array.isArray(p.traders))throw Error('feed');return p;},
 validatePortfolios(p){if(!p.generatedAt||!p.accounts)throw Error('portfolios');return p;},
 validateAnalytics(p){if(!p.generatedAt||!p.accounts)throw Error('analytics');return p;},
 accountHref(a,p){return UI.moreHref(p)+'&account='+encodeURIComponent(a);},
 rank({feed,portfolios,analytics,failures},period){
  const raw=feed.traders[0],long=period!=='30D',w=analytics?.accounts[address],history=portfolios?.accounts[address];
  const rows=(!raw||long&&!history)?[]:[{id:raw.id,name:raw.name,accountId:raw.accountId,currency:'USD',pnl:long?history.pnl:raw.pnl,roi:long?null:40.1,mdd:history?12.3:null,winRate:w?.count>=20?w.value:null,winCount:w?.count||0,winStart:iso(T-7200000),winEnd:iso(T-600000),winFetchedAt:w?.fetchedAt,winStale:failures.analytics,performanceAsOf:feed.source.snapshotAt,performanceFetchedAt:long?history.fetchedAt:feed.source.fetchedAt,performanceStale:failures.feed||long&&failures.portfolios,coverageDays:long?89.2:null,startAt:long?'2026-08-12T10:40:00Z':null,endAt:long?iso(T-120000):null,positionCheckedAt:raw.positionCheck.checkedAt,currentHolding:!failures.feed,stale:failures.feed||long&&failures.portfolios}];
  return {period,rows,eligibleCount:rows.length,stale:rows.some(r=>r.stale),asOf:feed.source.snapshotAt,scope:'本站收录的 Hyperliquid 账户',note:'按同期收益率排序；近期片段胜率不随周期'};
 }
};
class El{
 constructor(doc,tag='div'){this.doc=doc;this.tagName=tag;this.children=[];this.attrs={};this.events={};this.className='';this.own='';}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;this.own='';}
 set textContent(t){this.own=String(t);this.children=[];}
 get textContent(){return this.own+this.children.map(c=>c.textContent).join('');}
 set innerHTML(_){throw Error('HTML injection forbidden');}
 setAttribute(k,v){this.attrs[k]=String(v);}
 getAttribute(k){return this.attrs[k]??null;}
 contains(item){return this===item||this.children.some(c=>c.contains(item));}
 querySelectorAll(selector){const match=el=>selector.startsWith('.')?el.className.split(' ').includes(selector.slice(1)):selector.startsWith('[')?selector.slice(1,-1) in el.attrs:el.tagName===selector;return this.children.flatMap(c=>[...(match(c)?[c]:[]),...c.querySelectorAll(selector)]);}
 querySelector(s){return this.querySelectorAll(s)[0]||null;}
 addEventListener(k,f){(this.events[k]??=[]).push(f);}
 removeEventListener(k,f){this.events[k]=(this.events[k]||[]).filter(x=>x!==f);}
 click(){this.focus();for(const f of this.events.click||[])f({target:this});}
 focus(){this.doc.activeElement=this;}
}
function dom(){const ids={},doc={visibilityState:'visible',activeElement:null,events:{},createElement:t=>new El(doc,t),getElementById:id=>ids[id],addEventListener(k,f){(this.events[k]??=[]).push(f);},removeEventListener(k,f){this.events[k]=(this.events[k]||[]).filter(x=>x!==f);}};const root=ids['home-trader-ranking']=new El(doc,'section');for(const id of ['home-ranking-list','home-ranking-status','home-ranking-note','home-ranking-more']){ids[id]=new El(doc,id==='home-ranking-more'?'a':'div');root.append(ids[id]);}const buttons=UI.PERIODS.map(p=>{const b=new El(doc,'button');b.setAttribute('data-ranking-period',p);root.append(b);return b;});return {doc,ids,buttons};}
const kind=url=>Object.keys(UI.FILES).find(k=>UI.FILES[k].url===url),response=p=>new Response(JSON.stringify(p),{headers:{'content-type':'application/json; charset=utf-8'}});
function summary(model,input,now){
 const addHref=(row,period)=>({...row,roi:row.roi??40.1,href:model.accountHref(row.accountId,period,row.exchange,row.periodOnly)});
 return {schema:'books.home.ranking.v1',checkedAt:iso(now),periods:Object.fromEntries(UI.PERIODS.map(period=>{
  const view=model.rank(input,period,now,Infinity);
  return [period,{...view,rows:view.rows.map(row=>addHref(row,period)),short:(view.short||[]).map(row=>addHref(row,period))}];
 }))};
}
function fixtureGateway(model,inputs,now=T){
 const raw={},accepted={};
 return async (_url,options)=>{
  const failures={};
  await Promise.all(Object.entries(UI.FILES).map(async ([k,spec])=>{
   try{
    const sample=await UI.readJSON(inputs,spec);
    const parsed=model[spec.validate](sample,now);
    UI.rejectOlder(k,sample,raw[k]);
    raw[k]=sample;accepted[k]=parsed;
   }catch{failures[k]=true;}
  }));
  if(!Object.keys(accepted).length)return new Response('{}',{status:503});
  return response(summary(model,{...accepted,failures},now));
 };
}
function mounted(custom){
 const d=dom(),f=fixture(),calls=[],gateway=fixtureGateway(Data,(url,options)=>custom?custom(url,options,f):response(f[kind(url)]));
 const app=UI.mount(d.doc,{fetch(url,options){calls.push({url,options});return gateway(url,options);}});
 return {...d,f,calls,app};
}
let count=0;async function test(name,fn){await fn();count++;console.log('PASS '+name);}
(async()=>{
await test('formats signed USD without inventing missing percentages',()=>{assert.equal(UI.amount(12000000),'+1,200.00万');assert.equal(UI.amount(100000000),'+1.00亿');assert.equal(UI.amount(-30),'−30.00');assert.equal(UI.percent(null),'—');assert.equal(UI.percent(0),'0.00%');assert.match(UI.time('2026-11-10T10:00:00Z'),/18:00/);});
await test('more links preserve allowed rolling period, all public platforms and ROI ordering',()=>{for(const p of UI.PERIODS){const u=new URL(UI.moreHref(p),'https://test.invalid/');assert.equal(u.pathname,'/trader/index.html');assert.equal(u.searchParams.get('period'),p);assert.equal(u.searchParams.get('sort'),'roi');assert.equal(u.searchParams.get('currency'),'all');assert.equal(u.searchParams.get('exchange'),'all');}assert.match(UI.moreHref('javascript:bad'),/period=30D/);});
await test('original ranking row structure retains ROI headline and valid supporting metrics',()=>{
 const d=dom(),f=fixture(),view=Data.rank({...f,failures:{}},'30D');
 UI.render(d.doc,view,'30D',Data);
 const s=d.ids['home-ranking-list'].textContent;
 assert.match(s,/Trader A.*\+40.10%.*同期盈亏 · USD\+1,200.00万.*采样盈亏回撤12.30%.*近期片段胜率75.00%.*收益截至/);assert.doesNotMatch(s,/—/);
 const row=d.ids['home-ranking-list'].children[0];assert.equal(row.children[0].className,'home-rank-top');assert.equal(row.children[1].className,'home-rank-metrics');assert.equal(row.children[2].className,'home-rank-timing');
 assert.equal(row.children[0].querySelector('.home-rank-profit').textContent,'+40.10%');
 assert.match(row.querySelector('.home-rank-metrics').children[2].children[1].getAttribute('title'),/40个近期永续平仓片段.*未计开仓手续费及资金费.*独立于所选周期/);
 assert.match(d.ids['home-ranking-status'].textContent,/仅 1 个账户有同期收益率/);
 assert.match(d.ids['home-ranking-list'].querySelector('a').href,/sort=roi/);
});
await test('unavailable supporting metrics are omitted without changing the ROI headline',()=>{
 const d=dom(),f=fixture(),view=Data.rank({...f,failures:{}},'30D');Object.assign(view.rows[0],{pnl:null,mdd:null,winRate:null});
 UI.render(d.doc,view,'30D',Data);const list=d.ids['home-ranking-list'];assert.match(list.textContent,/\+40.10%.*收益截至/);assert.doesNotMatch(list.textContent,/同期盈亏|采样盈亏回撤|近期片段胜率|—/);assert.equal(list.querySelector('.home-rank-metrics'),null);
});
await test('untrusted names stay text, zero return is retained and stale snapshots are dated',()=>{
 const d=dom(),f=fixture();f.feed.traders[0].name='<img src=x onerror=alert(1)>';
 const view=Data.rank({...f,failures:{feed:true}},'30D');view.rows[0].roi=0;
 UI.render(d.doc,view,'30D',Data);assert.match(d.ids['home-ranking-list'].textContent,/<img src=x onerror=alert\(1\)>.*0.00%/);
 assert.match(d.ids['home-ranking-status'].textContent,/历史快照/);
});
await test('empty period is not labelled as a zero-place ranking',()=>{const d=dom(),f=fixture(),view=Data.rank({feed:f.feed,failures:{}},'90D');UI.render(d.doc,view,'90D',Data);assert.match(d.ids['home-ranking-status'].textContent,/当前周期暂无符合条件排名/);assert.doesNotMatch(d.ids['home-ranking-status'].textContent,/前0名/);});
await test('mount makes only the bounded same-origin snapshot requests',async()=>{const m=mounted();try{assert.equal(m.ids['home-ranking-list'].getAttribute('aria-busy'),'true');await m.app.refresh();assert.deepEqual(m.calls.map(c=>c.url),[UI.SUMMARY.url]);for(const c of m.calls){assert.equal(c.options.credentials,'omit');assert.equal(c.options.redirect,'error');assert.equal(c.options.cache,'no-cache');}assert.match(m.ids['home-ranking-list'].textContent,/Trader A/);assert.equal(m.ids['home-trader-ranking'].getAttribute('aria-busy'),'false');assert.equal(m.ids['home-ranking-list'].getAttribute('aria-busy'),'false');}finally{m.app.destroy();}});
await test('overlapping refreshes share work and period switching never refetches',async()=>{const releases=[],m=mounted(async(url,options,f)=>{await new Promise(resolve=>releases.push(resolve));return response(f[kind(url)]);});try{const a=m.app.refresh(),b=m.app.refresh();assert.equal(a,b);assert.equal(m.calls.length,1);releases.forEach(r=>r());await a;m.buttons[1].click();assert.equal(m.app.getPeriod(),'90D');assert.equal(m.calls.length,1);assert.equal(m.buttons[1].getAttribute('aria-pressed'),'true');assert.equal(m.buttons[0].getAttribute('aria-pressed'),'false');assert.equal(m.doc.activeElement,m.buttons[1]);}finally{m.app.destroy();}});
await test('bookmarked period loads directly and updates only its own query parameter',async()=>{
 const d=dom(),replacements=[],start='https://books.invalid/?test=1&rankingPeriod=365D#rank';
 const browser={location:new URL(start),history:{state:{keep:true},replaceState(state,_title,url){replacements.push({state,url});browser.location=url;}}};
 d.doc.defaultView=browser;
 const app=UI.mount(d.doc,{fetch:async()=>response(summary(Data,{...fixture(),failures:{}},T))});
 try{
  await app.refresh();assert.equal(app.getPeriod(),'365D');
  d.buttons[1].click();
  assert.equal(String(replacements[0].url),start.replace('365D','90D'));
  assert.deepEqual(replacements[0].state,{keep:true});
  assert.match(d.ids['home-ranking-more'].href,/period=90D/);
 }finally{app.destroy();}
});
await test('automatic refresh follows the viewport and tab, with no duplicate re-entry request',async()=>{
 const d=dom();let t=T,requests=0,tick,intersect,disconnected=false;
 d.doc.defaultView={IntersectionObserver:class{
  constructor(callback){intersect=visible=>callback([{isIntersecting:visible}]);}
  observe(node){assert.equal(node,d.ids['home-trader-ranking']);}
  disconnect(){disconnected=true;}
 }};
 const original=global.setInterval;
 global.setInterval=callback=>{tick=callback;return 0;};
 let app;
 try{app=UI.mount(d.doc,{now:()=>t,fetch:async()=>{requests++;return response(summary(Data,{...fixture(),failures:{}},t));}});}
 finally{global.setInterval=original;}
 try{
  await tick();assert.equal(requests,0);
  intersect(true);await app.refresh();assert.equal(requests,1);
  intersect(false);t+=60_000;await tick();assert.equal(requests,1);
  d.doc.visibilityState='hidden';intersect(true);await tick();assert.equal(requests,1);
  d.doc.visibilityState='visible';await d.doc.events.visibilitychange[0]();assert.equal(requests,2);
  intersect(false);intersect(true);await tick();assert.equal(requests,2);
  t+=60_000;await tick();assert.equal(requests,3);
 }finally{app.destroy();}
 assert.equal(disconnected,true);
});
await test('static distribution fetches only the staged summary when its API route is absent',async()=>{
 const d=dom(),calls=[];
 const app=UI.mount(d.doc,{fetch:async url=>{calls.push(url);return url===UI.SUMMARY.url?new Response('{}',{status:404}):response(summary(Data,{...fixture(),failures:{}},T));}});
 try{
  await app.refresh();assert.deepEqual(calls,[UI.SUMMARY.url,UI.STATIC_SUMMARY.url]);
  assert.equal(app.getView().rows[0].stale,true);
  assert.match(d.ids['home-ranking-status'].textContent,/历史快照/);
 }finally{app.destroy();}
});
await test('optional history failures do not block the monthly feed or fabricate values',async()=>{const m=mounted(async(url,options,f)=>{if(kind(url)!=='feed')throw Error('offline');return response(f.feed);});try{await m.app.refresh();assert.match(m.ids['home-ranking-list'].textContent,/Trader A/);assert.equal(m.app.getView().rows[0].winRate,null);m.buttons[1].click();assert.equal(m.app.getView().rows.length,0);assert.match(m.ids['home-ranking-list'].textContent,/缺少可核验的收益率/);}finally{m.app.destroy();}});
await test('a failed refresh retains last good per-file values with failure metadata',async()=>{let failed=false;const m=mounted(async(url,options,f)=>{if(failed)throw Error('offline');return response(f[kind(url)]);});try{await m.app.refresh();failed=true;await m.app.refresh();assert.equal(m.app.getView().rows[0].pnl,12000000);assert.equal(m.app.getView().rows[0].winRate,75);assert.match(m.ids['home-ranking-list'].textContent,/收益截至.*历史快照/);assert.equal(m.app.getView().stale,true);}finally{m.app.destroy();}});
await test('first-read failure shows no rankings and no invented zero values',async()=>{const m=mounted(async()=>{throw Error('offline');});try{await m.app.refresh();assert.equal(m.app.getView(),null);assert.match(m.ids['home-ranking-list'].textContent,/暂未取得可用榜单/);assert.doesNotMatch(m.ids['home-ranking-list'].textContent,/Trader|0.00%/);}finally{m.app.destroy();}});
await test('rollback checks cover source snapshots and per-account collection dates',()=>{const f=fixture();for(const k of Object.keys(f)){const next=copy(f[k]);if(k==='feed')next.source.snapshotAt=iso(T-900000);else next.accounts[address].fetchedAt=iso(T-900000);assert.throws(()=>UI.rejectOlder(k,next,f[k]));}const next=copy(f.feed);next.traders=[];assert.doesNotThrow(()=>UI.rejectOlder('feed',next,f.feed));});
await test('Bitget compares the original capture by account and period across reordering and republishing',()=>{
 const before={generatedAt:iso(T-1000),accounts:[
  {portfolioId:'1471101878518808576',performance:{'30D':{lastSuccessAt:iso(T-9000)},'90D':{lastSuccessAt:iso(T-8000),roi:178.67}}},
  {portfolioId:'1455003034485477376',performance:{'90D':{lastSuccessAt:iso(T-11000)}}}
 ]};
 const next=copy(before);next.generatedAt=iso(T);next.accounts.reverse();
 assert.doesNotThrow(()=>UI.rejectOlder('bitgetPeriods',next,before));
 const current=next.accounts[1].performance;
 current['90D']={lastSuccessAt:iso(T-12000),roi:227.08};
 assert.throws(()=>UI.rejectOlder('bitgetPeriods',next,before));
 current['90D'].lastSuccessAt=iso(T-5000);
 delete current['30D'];
 next.accounts.shift();
 assert.doesNotThrow(()=>UI.rejectOlder('bitgetPeriods',next,before));
});
await test('invalid or older incoming data cannot replace accepted rows',async()=>{let old=false;const m=mounted(async(url,options,f)=>{const p=copy(f[kind(url)]);if(old&&kind(url)==='feed'){p.source.snapshotAt=iso(T-999999);p.traders[0].pnl=1;}return response(p);});try{await m.app.refresh();old=true;await m.app.refresh();assert.equal(m.app.getView().rows[0].pnl,12000000);assert.equal(m.app.getView().stale,true);}finally{m.app.destroy();}});
await test('HTML and oversized responses are rejected before schema validation',async()=>{await assert.rejects(UI.readJSON(async()=>new Response('<html>',{headers:{'content-type':'text/html'}}),UI.FILES.feed));let cancelled=false;const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(UI.FILES.feed.limit+1));},cancel(){cancelled=true;}});await assert.rejects(UI.readJSON(async()=>new Response(stream,{headers:{'content-type':'application/json'}}),UI.FILES.feed));assert.equal(cancelled,true);});
await test('fixed JSON snapshot paths accept the VPS octet-stream MIME while the JS reference stays restricted',async()=>{
 for(const spec of Object.values(UI.FILES).filter(s=>!s.wrapped)){
  const data={source:spec.url};
  assert.deepEqual(await UI.readJSON(async()=>new Response(JSON.stringify(data),{headers:{'content-type':'application/octet-stream; charset=utf-8'}}),spec),data);
 }
 let requested=false;
 for(const url of ['https://outside.invalid/feed.json','//outside.invalid/feed.json','trader/unknown.json']){
  await assert.rejects(UI.readJSON(async()=>{requested=true;return response({});},{...UI.FILES.feed,url}));
 }
 assert.equal(requested,false);
 await assert.rejects(UI.readJSON(async()=>new Response('globalThis.BooksAoyingHistory={};',{headers:{'content-type':'application/octet-stream'}}),UI.FILES.reference));
});
await test('changed-origin responses and redirects are rejected even when they contain valid JSON',async()=>{
 const previous=globalThis.location;
 globalThis.location={href:'https://books.test/index.html',origin:'https://books.test'};
 try{
  for(const url of ['https://outside.invalid/trader/feed.json','https://books.test/trader/unknown.json']){
   const r=response({});Object.defineProperty(r,'url',{value:url});
   await assert.rejects(UI.readJSON(async()=>r,UI.FILES.feed));
  }
  const redirected=response({});Object.defineProperty(redirected,'redirected',{value:true});
  await assert.rejects(UI.readJSON(async()=>redirected,UI.FILES.feed));
  const valid=response({ok:true});Object.defineProperty(valid,'url',{value:'https://books.test/trader/feed.json'});
  assert.deepEqual(await UI.readJSON(async()=>valid,UI.FILES.feed),{ok:true});
 }finally{if(previous===undefined)delete globalThis.location;else globalThis.location=previous;}
});
await test('octet-stream compatibility still rejects HTML, malformed UTF-8, invalid JSON and oversized bodies',async()=>{
 for(const body of ['<html>denied</html>','{"missing":',new Uint8Array([0xc3,0x28])]){
  await assert.rejects(UI.readJSON(async()=>new Response(body,{headers:{'content-type':'application/octet-stream'}}),UI.FILES.feed));
 }
 await assert.rejects(UI.readJSON(async()=>new Response('{}',{headers:{'content-type':'text/html'}}),UI.FILES.feed));
 await assert.rejects(UI.readJSON(async()=>new Response('{}',{headers:{'content-type':'application/octet-stream','content-length':String(UI.FILES.feed.limit+1)}}),UI.FILES.feed));
});
await test('octet-stream snapshots pass through validation and invalid updates retain last good values',async()=>{
 let invalid=false;
 const m=mounted(async(url,options,f)=>new Response(JSON.stringify(invalid?{}:f[kind(url)]),{headers:{'content-type':'application/octet-stream; charset=utf-8'}}));
 try{
  await m.app.refresh();assert.match(m.ids['home-ranking-list'].textContent,/Trader A/);
  assert.equal(m.app.getView().rows[0].winRate,75);
  invalid=true;await m.app.refresh();
  assert.equal(m.app.getView().rows[0].pnl,12000000);assert.equal(m.app.getView().rows[0].winRate,75);
  assert.equal(m.app.getView().stale,true);assert.match(m.ids['home-ranking-list'].textContent,/历史快照/);
 }finally{m.app.destroy();}
});
await test('a Bitget-only successful source can render independently of every other snapshot',async()=>{
 const d=dom(),marker={generatedAt:iso(T),accounts:[]};
 const bitgetData={...Data,validateBitgetPeriods(p){assert.deepEqual(p,marker);return p;},rank(input,period){assert.deepEqual(input.bitgetPeriods,marker);assert.equal(input.feed,undefined);return Data.rank({...fixture(),failures:{}},period);}};
 const app=UI.mount(d.doc,{fetch:fixtureGateway(bitgetData,async url=>{
  if(url===UI.FILES.bitgetPeriods.url)return new Response(JSON.stringify(marker),{headers:{'content-type':'application/octet-stream'}});
  throw Error('source unavailable');
 })});
 try{await app.refresh();assert.equal(app.getView().eligibleCount,1);assert.match(d.ids['home-ranking-list'].textContent,/Trader A/);}
 finally{app.destroy();}
});
await test('focus survives a list refresh and destroy removes listeners',async()=>{const m=mounted();try{await m.app.refresh();const link=m.ids['home-ranking-list'].querySelector('a');link.focus();await m.app.refresh();assert.equal(m.doc.activeElement.href,link.href);assert.notEqual(m.doc.activeElement,link);m.app.destroy();m.buttons[2].click();assert.equal(m.app.getPeriod(),'30D');const calls=m.calls.length;await m.app.refresh();assert.equal(m.calls.length,calls);}finally{m.app.destroy();}});
await test('short histories keep the account or evidence link focused and recover when an account disappears',()=>{
 const {doc,ids,buttons}=dom(),short=ids['home-ranking-short']=doc.createElement('details');
 const toggle=doc.createElement('summary'),body=doc.createElement('div');
 body.setAttribute('data-short-rows','');
 short.append(toggle,body);
 ids['home-trader-ranking'].append(short);
 const first={name:'Trader A',href:'trader/index.html?account=one',accountAgeDays:80,roi:42,evidencePath:'proof/one.json'};
 const second={...first,name:'Trader B',href:'trader/index.html?account=two',evidencePath:'proof/two.json'};
 const render=short=>UI.render(doc,{rows:[],eligibleCount:0,short},'365D',null);
 render([first,second]);short.open=true;
 for(const href of [first.href,'trader/'+first.evidencePath]){
  const previous=body.querySelectorAll('a').find(link=>link.href===href);
  previous.focus();render([second,first]);
  assert.equal(doc.activeElement.href,href);
  assert.equal(body.contains(doc.activeElement),true);
  assert.equal(body.contains(previous),false);
 }
 render([second]);assert.equal(doc.activeElement,toggle);
 render([]);assert.equal(doc.activeElement,buttons[2]);
});
await test('published Binance reference alone enables the three periods with the same ROI, units and account URL as the plaza',async()=>{
 const fs=require('node:fs'),path=require('node:path'),real=require('../home-trader-data.js'),ref=require('../trader/reference-data.js');
 const body=fs.readFileSync(path.join(__dirname,'../trader/aoying-history.js'),'utf8');
 const scriptResponse=()=>new Response(body,{headers:{'content-type':'application/javascript; charset=utf-8'}});
 const raw=await UI.readJSON(scriptResponse,UI.FILES.reference),now=Date.parse(raw.latestPublicFetchAt||raw.fetchedAt)+1_000;
 const d=dom(),app=UI.mount(d.doc,{fetch:fixtureGateway(real,async url=>{
  if(url===UI.FILES.reference.url)return scriptResponse();
  throw Error('other source unavailable');
 },now)});
 try{
  await app.refresh();
  for(const [index,period] of UI.PERIODS.entries()){
   d.buttons[index].click();
   const expected=ref.performance(raw,raw.portfolioId,period,{now}),view=app.getView();
   assert.ok(Number.isFinite(expected.roi));
   if(expected.fullPeriod===false){assert.equal(view.eligibleCount,0);assert.equal(view.short[0].roi,expected.roi);assert.equal(view.short[0].name,'熬鹰资本');continue;}
   assert.equal(view.eligibleCount,1);
   assert.equal(view.rows[0].roi,expected.roi);assert.equal(view.rows[0].performanceAsOf,null);
   assert.equal(view.rows[0].performanceFetchedAt,expected.lastSuccessAt);
   const list=d.ids['home-ranking-list'];
   assert.match(list.textContent,/熬鹰资本/);assert.match(list.textContent,/同期盈亏 · USDT/);
   assert.match(list.textContent,/币安 · 采集于/);assert.doesNotMatch(list.textContent,/近期片段胜率|收益截至/);
   const link=new URL(list.querySelector('a').href,'https://test.invalid');
   assert.equal(link.searchParams.get('account'),raw.portfolioId);assert.equal(link.searchParams.get('exchange'),'Binance');
   assert.equal(link.searchParams.get('currency'),'USDT');assert.equal(link.searchParams.get('period'),period);
  }
  const incomplete=structuredClone(raw);delete incomplete.performanceByPeriod['365D'];
  assert.equal(real.rank({reference:incomplete},'365D',now).short.length,0);
  incomplete.performanceByPeriod['365D']=raw.performanceByPeriod['90D'];
  assert.equal(real.rank({reference:incomplete},'365D',now).short.length,0);
 }finally{app.destroy();}
 const modified=scriptResponse();
 await assert.rejects(UI.readJSON(async()=>new Response(await modified.text()+'alert(1)',{headers:{'content-type':'text/javascript'}}),UI.FILES.reference));
});
console.log('PASS '+count+' homepage ranking UI/DOM checks. Offline fixtures only.');
})().catch(e=>{console.error(e);process.exitCode=1;});
