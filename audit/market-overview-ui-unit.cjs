'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const API=require('../market-overview.js');
const T=Date.parse('2026-11-10T08:00:00Z'),iso=ms=>new Date(ms).toISOString(),clone=v=>JSON.parse(JSON.stringify(v));
function fixture(){
 const meta=(sourceName,sourceUrl)=>({status:'ready',sourceName,sourceUrl,sourceUpdatedAt:iso(T-3600000),fetchedAt:iso(T),lastAttemptAt:iso(T),asOf:iso(T-3600000),errorCode:null});
 return {schemaVersion:1,generatedAt:iso(T),cards:{
  sentiment:{...meta('Alternative.me','https://alternative.me/crypto/fear-and-greed-index/'),data:{value:32,previous:29,classification:'Fear'}},
  valuation:{...meta('中证指数','https://oss-ch.csindex.com.cn/000300factsheet.pdf'),data:{name:'沪深300',indexCode:'000300',pe:12.61,pb:1.3,dividendYield:2.73}},
  flows:{...meta('美国财政部','https://home.treasury.gov/data/treasury-international-capital-tic-system'),asOf:'2026-08-31T00:00:00Z',data:{period:'2026-08',netMillions:300724,treasuryMillions:108908,agencyMillions:-3746,corporateMillions:41620,equityMillions:153942}},
  active:{...meta('Alternative.me','https://alternative.me/crypto/'),asOf:iso(T-1800000),data:{universe:'返回的成交额前10样本 · 含稳定币',items:[{symbol:'USDT',name:'Tether',volumeUsd:120000000000,change24h:null,lastUpdated:iso(T-1800000)},{symbol:'BTC',name:'Bitcoin',volumeUsd:80000000000,change24h:2.1,lastUpdated:iso(T-1800000)},{symbol:'ETH',name:'Ethereum',volumeUsd:50000000000,change24h:-1,lastUpdated:iso(T-1800000)}]}},
  macro:{...meta('BLS','https://www.bls.gov/'),asOf:'2026-11-06T12:50:31.965Z',data:{latest:{title:'Payroll employment rises by 165,000 in October; unemployment rate changes little at 4.1%',url:'https://www.bls.gov/news.release/archives/empsit_11062026.htm',publishedAt:'2026-11-06T12:50:31.965Z',updatedAt:null},events:[{title:'Consumer Price Index',startAt:'2026-11-10T13:30:00Z',url:'https://www.bls.gov/schedule/'},{title:'Producer Price Index',startAt:'2026-11-13T13:30:00Z',url:'https://www.bls.gov/schedule/'}]}}
 }};
}
function chineseFixture(checked=T,published=checked-3600000,title='国家统计局最新发布'){
  const date=iso(published),time=iso(checked);
  const latest={title,url:'https://www.stats.gov.cn/sj/zxfb/test.html',publishedAt:date,updatedAt:null};
  return {schemaVersion:1,generatedAt:time,card:{status:'ready',sourceName:'国家统计局',sourceUrl:'https://www.stats.gov.cn/sj/zxfb/rss.xml',sourceUpdatedAt:date,
    fetchedAt:time,lastAttemptAt:time,asOf:date,errorCode:null,data:{latest,events:[]}}};
}
class Element{
 constructor(doc,tag='div'){
  this.doc=doc;this.tagName=tag;this.children=[];this.attrs={};this.className='';this.own='';
  this.dataset={};
  Object.defineProperty(this.dataset,'state',{
   get:()=>this.getAttribute('data-state'),set:value=>this.setAttribute('data-state',value),
  });
 }
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;this.own='';}
 set textContent(v){this.own=String(v);this.children=[];}
 get textContent(){return this.own+this.children.map(x=>x.textContent).join('');}
 set innerHTML(_){throw Error('HTML injection forbidden');}
 setAttribute(k,v){this.attrs[k]=String(v);}
 getAttribute(k){return this.attrs[k];}
 contains(n){return n===this||this.children.some(x=>x.contains(n));}
 querySelectorAll(q){const out=[];for(const x of this.children){if(q==='a'?x.tagName==='a':q.startsWith('.')&&x.className.split(' ').includes(q.slice(1)))out.push(x);out.push(...x.querySelectorAll(q));}return out;}
 querySelector(q){return this.querySelectorAll(q)[0]||null;}
 focus(){this.doc.activeElement=this;}
}
function dom(){const ids={},doc={visibilityState:'visible',events:{},activeElement:null,getElementById:id=>ids[id],createElement:tag=>new Element(doc,tag),addEventListener(k,f){this.events[k]=f;}};ids['market-insights']=new Element(doc,'section');for(const id of API.IDS){const host=ids['insight-'+id]=new Element(doc,'article'),state=new Element(doc,'span');state.className='insight-state';state.textContent='读取中';host.append(state);ids['market-insights'].append(host);}return {doc,ids};}
function response(p){return new Response(JSON.stringify(p),{headers:{'content-type':'application/json'}});}
let count=0;async function test(name,fn){await fn();count++;console.log('PASS '+name);}
(async()=>{
await test('five validated cards preserve source timestamps and statistical periods',()=>{const p=API.validate(fixture(),T);assert.deepEqual(API.IDS,['sentiment','valuation','flows','active','macro']);assert.equal(p.cards.flows.data.period,'2026-08');assert.equal(p.cards.valuation.data.pe,12.61);assert.equal(p.cards.sentiment.asOf,iso(T-3600000));});
await test('browser accepts collector text bounds and rejects values beyond them',()=>{const p=fixture();p.cards.active.data.universe='u'.repeat(200);p.cards.active.data.items[0].symbol='S'.repeat(24);p.cards.active.data.items[0].name='N'.repeat(100);p.cards.macro.data.latest.title='T'.repeat(1000);assert.equal(API.validate(p,T).cards.macro.data.latest.title.length,1000);for(const mutate of [q=>q.cards.active.data.universe+='x',q=>q.cards.active.data.items[0].symbol+='x',q=>q.cards.active.data.items[0].name+='x',q=>q.cards.macro.data.latest.title+='x']){const q=clone(p);mutate(q);assert.throws(()=>API.validate(q,T));}});
await test('schema, missing cards, fabricated numbers and impossible calendar dates fail',()=>{for(const mutate of [p=>p.schemaVersion=2,p=>delete p.cards.active,p=>p.cards.sentiment.data.value=101,p=>p.cards.sentiment.data.value=32.5,p=>p.cards.valuation.data.pb=NaN,p=>p.cards.valuation.data.indexCode='OTHER',p=>p.cards.flows.data.period='2026-13',p=>p.cards.active.data.items[1].symbol='USDT',p=>p.cards.macro.data.latest.publishedAt='2026-02-30T00:00:00Z',p=>p.generatedAt=iso(T+3600000)]){const p=fixture();mutate(p);assert.throws(()=>API.validate(p,T));}});
await test('source and article links must be safe known HTTPS providers',()=>{for(const url of ['javascript:alert(1)','http://www.bls.gov/','https://bls.gov.evil.invalid/','https://me:secret@www.bls.gov/','https://alternative.me:8080/']){const p=fixture();p.cards.macro.data.latest.url=url;assert.throws(()=>API.validate(p,T));}const p=fixture();p.cards.sentiment.sourceUrl='https://www.alternative.me/crypto/';assert.equal(API.validate(p,T).cards.sentiment.sourceUrl,p.cards.sentiment.sourceUrl);});
await test('as-of dates must match actual item times, publication and monthly flow period',()=>{for(const mutate of [p=>p.cards.active.asOf=iso(T),p=>p.cards.active.data.items.reverse(),p=>p.cards.macro.asOf=iso(T),p=>p.cards.macro.data.latest.updatedAt='2026-11-05T00:00:00Z',p=>p.cards.flows.data.period='2027-01',p=>p.cards.sentiment.sourceUpdatedAt=iso(T+301000)]){const p=fixture();mutate(p);assert.throws(()=>API.validate(p,T));}});
await test('unavailable first-run cards may have null attempts but cannot carry invented data',()=>{const p=fixture();p.cards.active={...p.cards.active,status:'unavailable',fetchedAt:null,lastAttemptAt:null,asOf:null,sourceUpdatedAt:null,errorCode:'source_halted',data:null};assert.equal(API.validate(p,T).cards.active.data,null);p.cards.active.data={};assert.throws(()=>API.validate(p,T));});
await test('unavailable flow components stay blank rather than becoming zeros',()=>{const {doc,ids}=dom(),p=fixture();p.cards.flows.data.treasuryMillions=null;p.cards.flows.data.equityMillions=null;const c=API.validate(p,T).cards.flows;API.renderCard(doc,ids['insight-flows'],'flows',c,T,false);assert.match(ids['insight-flows'].textContent,/3,007.24/);assert.doesNotMatch(ids['insight-flows'].textContent,/美债净买入0|股票净买入0/);p.cards.flows.data.netMillions=null;assert.throws(()=>API.validate(p,T));});
await test('age limits follow each source instead of collection time',()=>{const p=fixture();for(const id of API.IDS){const c=p.cards[id],limit=API.MAX_AGE_DAYS[id]*86400000;c.asOf=iso(T-limit);c.fetchedAt=iso(T);assert.equal(API.stale(id,c,T),false);assert.equal(API.stale(id,c,T+1),true);}assert.equal(API.stale('sentiment',p.cards.sentiment,T,true),true);});
await test('BLS date rendering uses Beijing time and interprets only recognized release language',()=>{assert.match(API.dateLabel('2026-11-10T13:30:00Z',true),/21:30/);assert.match(API.dateLabel('2026-07-10T12:30:00Z',true),/20:30/);assert.equal(API.employmentHeadline(fixture().cards.macro.data.latest.title),'10月非农 +16.5万 · 失业率 4.1%');assert.equal(API.employmentHeadline('Unrecognized research claim'),'Unrecognized research claim');});
await test('all cards show source labels and accurate units without equity-market or ROI substitutions',()=>{const {doc,ids}=dom(),p=API.validate(fixture(),T);for(const id of API.IDS)API.renderCard(doc,ids['insight-'+id],id,p.cards[id],T,false);assert.match(ids['insight-sentiment'].textContent,/比特币.*32.*Alternative.me/);assert.match(ids['insight-valuation'].textContent,/12.61.*PE\(TTM\).*1.30/);assert.doesNotMatch(ids['insight-valuation'].textContent,/百分位/);assert.match(ids['insight-flows'].textContent,/美国长期证券.*3,007.24亿美元.*2026年08月/);assert.match(ids['insight-active'].textContent,/USDT.*BTC.*ETH.*含稳定币/);assert.doesNotMatch(ids['insight-active'].textContent,/热搜|全市场/);assert.match(ids['insight-macro'].textContent,/非农 \+16.5万.*CPI.*21:30.*北京时间/);});
await test('calendar suppresses already released events without fabricating outcomes',()=>{const {doc,ids}=dom(),p=fixture();API.renderCard(doc,ids['insight-macro'],'macro',p.cards.macro,Date.parse('2026-11-11T00:00:00Z'),false);assert.doesNotMatch(ids['insight-macro'].textContent,/CPI/);assert.match(ids['insight-macro'].textContent,/PPI/);});
await test('render uses text nodes for untrusted article content and no inline HTML',()=>{const {doc,ids}=dom(),p=fixture();p.cards.macro.data.latest.title='<img src=x onerror=alert(1)>';API.renderCard(doc,ids['insight-macro'],'macro',API.validate(p,T).cards.macro,T,false);assert.match(ids['insight-macro'].textContent,/<img/);assert.equal(ids['insight-macro'].querySelectorAll('img').length,0);});
await test('both same-origin snapshots share one timeout and coalesce overlapping refreshes',async()=>{
 const {doc,ids}=dom(),calls=[];let release;
 const gate=new Promise(resolve=>release=resolve);
 const app=API.mount(doc,{now:()=>T,fetch:async(url,options)=>{calls.push({url,options});await gate;return response(url==='macro-cn.json'?chineseFixture():fixture());}});
 try{
  const a=app.refresh();
  assert.equal(a,app.refresh());release();await a;
  assert.deepEqual(calls.map(x=>x.url).sort(),['macro-cn.json','market-overview.json']);
  assert.equal(calls[0].options.signal,calls[1].options.signal);
  for(const {options} of calls){assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.ok(options.signal instanceof AbortSignal);}
  assert.equal(ids['insight-sentiment'].attrs['data-state'],'ready');
  assert.match(ids['insight-macro'].textContent,/国家统计局最新发布/);
  assert.doesNotMatch(ids['insight-macro'].textContent,/BLS|美国|日历更新/);
 }finally{app.destroy();}
});
await test('each response paints its available cards without waiting for the other response',async()=>{
 for(const blocked of ['macro-cn.json','market-overview.json']){
  const {doc,ids}=dom();let release;
  const gate=new Promise(resolve=>release=resolve);
  const app=API.mount(doc,{now:()=>T,fetch:async url=>{
   if(url===blocked)await gate;
   return response(url==='macro-cn.json'?chineseFixture():fixture());
  }});
  const finished=app.refresh();
  try{
   await new Promise(setImmediate);
   if(blocked==='macro-cn.json'){
    assert.equal(ids['insight-valuation'].dataset.state,'ready');
    assert.match(ids['insight-macro'].textContent,/美国宏观.*BLS/);
   }else{
    assert.match(ids['insight-macro'].textContent,/国家统计局最新发布/);
    assert.equal(ids['insight-valuation'].dataset.state,undefined);
   }
   release();await finished;
   assert.equal(ids['insight-valuation'].dataset.state,'ready');
   assert.match(ids['insight-macro'].textContent,/国家统计局最新发布/);
  }finally{release();await finished;app.destroy();}
 }
});
await test('removing the active quote widget leaves the four visible cards loading independently and retains focus',async()=>{
 const {doc,ids}=dom(),calls=[];delete ids['insight-active'];
 const app=API.mount(doc,{now:()=>T,fetch:async url=>{calls.push(url);return response(url==='macro-cn.json'?chineseFixture():fixture());}});
 assert.ok(app);
 try{
  await app.refresh();assert.deepEqual(calls.sort(),['macro-cn.json','market-overview.json']);
  for(const id of ['sentiment','valuation','flows','macro'])assert.equal(ids['insight-'+id].dataset.state,'ready');
  assert.match(ids['insight-sentiment'].textContent,/32/);assert.match(ids['insight-valuation'].textContent,/12.61/);
  assert.match(ids['insight-flows'].textContent,/3,007.24/);assert.match(ids['insight-macro'].textContent,/国家统计局最新发布/);
  assert.ok(app.getSnapshot().cards.active.data);
  const link=ids['insight-sentiment'].querySelector('a');link.focus();await app.refresh();assert.equal(doc.activeElement.href,link.href);
 }finally{app.destroy();}
});
await test('no visible snapshot hosts means no fetches, while a single remaining host can render',async()=>{
 const empty=dom();for(const id of API.IDS)delete empty.ids['insight-'+id];let calls=0;
 assert.equal(API.mount(empty.doc,{fetch:async()=>{calls++;throw Error('must not fetch');}}),null);assert.equal(calls,0);
 const {doc,ids}=dom();for(const id of API.IDS)if(id!=='valuation')delete ids['insight-'+id];
 const app=API.mount(doc,{now:()=>T,fetch:async url=>response(url==='macro-cn.json'?chineseFixture():fixture())});
 try{await app.refresh();assert.equal(ids['insight-valuation'].dataset.state,'ready');assert.match(ids['insight-valuation'].textContent,/12.61/);}
 finally{app.destroy();}
});
await test('stored source snapshots render through the VPS octet-stream MIME without changing their data times',async()=>{
 const root=path.join(__dirname,'..'),overview=JSON.parse(fs.readFileSync(path.join(root,'market-overview.json'),'utf8')),macro=JSON.parse(fs.readFileSync(path.join(root,'macro-cn.json'),'utf8'));
 const checked=Math.max(Date.now(),Date.parse(overview.generatedAt),Date.parse(macro.generatedAt))+1000;
 const expected=API.validate(overview,checked),merged=API.macroSnapshot(macro,expected,checked);
 const {doc,ids}=dom(),app=API.mount(doc,{now:()=>checked,fetch:async url=>new Response(JSON.stringify(url==='macro-cn.json'?macro:overview),{headers:{'content-type':'application/octet-stream; charset=utf-8'}})});
 try{
  await app.refresh();const actual=app.getSnapshot();
  assert.deepEqual(actual.cards.sentiment.data,expected.cards.sentiment.data);
  assert.equal(actual.cards.sentiment.asOf,expected.cards.sentiment.asOf);
  assert.equal(actual.cards.macro.asOf,merged.cards.macro.asOf);
  assert.equal(actual.cards.macro.fetchedAt,merged.cards.macro.fetchedAt);
  assert.match(ids['insight-sentiment'].textContent,/加密情绪/);
  assert.ok(ids['insight-sentiment'].textContent.includes(String(expected.cards.sentiment.data.value)));
  assert.ok(ids['insight-macro'].textContent.includes(merged.cards.macro.data.latest.title));
  assert.equal(ids['insight-macro'].querySelector('.insight-fetched').dateTime,merged.cards.macro.fetchedAt);
  assert.match(ids['insight-macro'].textContent,/数据截至.*采集.*2026/);
 }finally{app.destroy();}
});
await test('octet-stream does not make invalid JSON or invalid UTF-8 into usable snapshots',async()=>{
 for(const kind of ['html-body','invalid-encoding']){
  const {doc,ids}=dom(),body=kind==='html-body'?'<h1>Not a snapshot</h1>':new Uint8Array([0xff,0xfe]);
  const app=API.mount(doc,{now:()=>T,fetch:async()=>new Response(body,{headers:{'content-type':'application/octet-stream'}})});
  try{await app.refresh();assert.equal(app.getSnapshot(),null);assert.match(ids['insight-sentiment'].textContent,kind==='html-body'?/不是有效 JSON/:/编码无效/);assert.doesNotMatch(ids['insight-sentiment'].textContent,/0%|采集 /);}finally{app.destroy();}
 }
});
await test('one invalid or missing card cannot clear independent valid cards, while publication validation stays strict',async()=>{
 const {doc,ids}=dom(),broken=fixture();broken.cards.sentiment.data.value=101;delete broken.cards.valuation;
 assert.throws(()=>API.validate(broken,T));
 const app=API.mount(doc,{now:()=>T,fetch:async url=>response(url==='macro-cn.json'?chineseFixture():broken)});
 try{
  await app.refresh();
  assert.equal(ids['insight-sentiment'].dataset.state,'unavailable');assert.match(ids['insight-sentiment'].textContent,/未通过数据校验/);
  assert.equal(ids['insight-valuation'].dataset.state,'unavailable');assert.match(ids['insight-valuation'].textContent,/中证指数/);
  assert.equal(ids['insight-flows'].dataset.state,'ready');assert.match(ids['insight-flows'].textContent,/3,007.24/);
  assert.equal(ids['insight-active'].dataset.state,'ready');assert.match(ids['insight-active'].textContent,/USDT/);
  assert.equal(ids['insight-macro'].dataset.state,'ready');assert.match(ids['insight-macro'].textContent,/国家统计局最新发布/);
 }finally{app.destroy();}
});
await test('an invalid card preserves its last good value and timestamps while other valid cards advance',async()=>{
 const {doc,ids}=dom();let p=fixture();
 const app=API.mount(doc,{now:()=>T+60000,fetch:async url=>response(url==='macro-cn.json'?chineseFixture():p)});
 try{
  await app.refresh();const original=clone(app.getSnapshot().cards.sentiment);
  p=fixture();p.generatedAt=iso(T+30000);p.cards.sentiment.data.value=101;p.cards.sentiment.fetchedAt=iso(T+30000);p.cards.valuation.data.pe=14;
  await app.refresh();const saved=app.getSnapshot().cards.sentiment;
  assert.deepEqual(saved.data,original.data);assert.equal(saved.fetchedAt,original.fetchedAt);assert.equal(saved.asOf,original.asOf);
  assert.equal(ids['insight-sentiment'].dataset.state,'stale');assert.match(ids['insight-sentiment'].textContent,/读取失败 · 保留旧值/);
  assert.equal(ids['insight-valuation'].dataset.state,'ready');assert.match(ids['insight-valuation'].textContent,/14.00/);
 }finally{app.destroy();}
});
await test('an independent release advances with unchanged or failed aggregate and cannot roll back',async()=>{
 const {doc,ids}=dom();let published=T-3600000,checked=T,aggregateDown=false,releaseDown=false;
 const app=API.mount(doc,{now:()=>T+60000,fetch:async url=>{
  if(url==='macro-cn.json'){if(releaseDown)throw Error('offline');return response(chineseFixture(checked,published,'发布 '+published));}
  if(aggregateDown)throw Error('offline');return response(fixture());
 }});
 try{
  await app.refresh();checked+=30000;published+=30000;await app.refresh();
  assert.equal(app.getSnapshot().cards.macro.asOf,iso(published));assert.equal(ids['insight-sentiment'].attrs['data-state'],'ready');
  checked+=30000;published+=30000;aggregateDown=true;await app.refresh();
  assert.equal(ids['insight-sentiment'].attrs['data-state'],'stale');assert.equal(ids['insight-macro'].attrs['data-state'],'ready');
  const lastGood=iso(published);aggregateDown=false;releaseDown=true;await app.refresh();
  assert.equal(ids['insight-sentiment'].attrs['data-state'],'ready');assert.equal(ids['insight-macro'].attrs['data-state'],'stale');
  assert.equal(app.getSnapshot().cards.macro.asOf,lastGood);assert.doesNotMatch(ids['insight-macro'].textContent,/美国|BLS/);
  releaseDown=false;published-=100000;await app.refresh();
  assert.equal(app.getSnapshot().cards.macro.asOf,lastGood);assert.equal(ids['insight-macro'].attrs['data-state'],'stale');
  published+=100000;await app.refresh();assert.equal(ids['insight-macro'].attrs['data-state'],'ready');
 }finally{app.destroy();}
});
await test('an unavailable aggregate on first load still displays the Chinese release',async()=>{
 const {doc,ids}=dom();const app=API.mount(doc,{now:()=>T,fetch:async url=>{
  if(url==='macro-cn.json')return response(chineseFixture());throw Error('offline');
 }});
 try{await app.refresh();assert.match(ids['insight-macro'].textContent,/国家统计局最新发布/);assert.match(ids['insight-valuation'].textContent,/站内快照读取失败/);assert.equal(ids['insight-valuation'].dataset.state,'unavailable');}finally{app.destroy();}
});
await test('the fallback identifies its actual source when no Chinese snapshot can be validated',async()=>{
 const {doc,ids}=dom();const invalid=chineseFixture();invalid.card.data.latest.url='https://www.bls.gov/';
 const app=API.mount(doc,{now:()=>T,fetch:async url=>response(url==='macro-cn.json'?invalid:fixture())});
 try{await app.refresh();assert.match(ids['insight-macro'].textContent,/美国宏观.*BLS/);assert.doesNotMatch(ids['insight-macro'].textContent,/国家统计局/);assert.equal(ids['insight-macro'].attrs['data-state'],'stale');}finally{app.destroy();}
});
await test('a schema-valid unavailable Chinese snapshot keeps the dated aggregate fallback',async()=>{
 const {doc,ids}=dom(),overview=fixture(),available=chineseFixture();let release={...available,card:{...available.card,
  status:'unavailable',sourceUpdatedAt:null,fetchedAt:null,asOf:null,errorCode:'http_429',data:null}};
 const app=API.mount(doc,{now:()=>T,fetch:async url=>response(url==='macro-cn.json'?release:overview)});
 try{
  await app.refresh();
  assert.equal(app.getSnapshot().cards.macro.asOf,overview.cards.macro.asOf);
  assert.equal(API.macroSnapshot(release,overview,T).cards.macro.asOf,overview.cards.macro.asOf);
  assert.match(ids['insight-macro'].textContent,/美国宏观.*BLS/);
  assert.equal(ids['insight-macro'].querySelector('.insight-asof').dateTime,overview.cards.macro.asOf);
  const unavailable=release;release=available;await app.refresh();
  assert.match(ids['insight-macro'].textContent,/国家统计局最新发布/);
  release=unavailable;await app.refresh();
  assert.equal(app.getSnapshot().cards.macro.asOf,available.card.asOf);
  assert.equal(ids['insight-macro'].dataset.state,'stale');
 }finally{app.destroy();}
});
await test('a missed daily collection is distinct from a quiet publication day',()=>{
 const old=chineseFixture(T,T-5*86400000).card;
 assert.equal(API.stale('macro',old,T+2*86400000),false);assert.equal(API.stale('macro',old,T+2*86400000+1),true);
});
await test('network failure retains last good values and visibly marks them stale',async()=>{const {doc,ids}=dom();let failed=false;const app=API.mount(doc,{now:()=>T,fetch:async()=>{if(failed)throw Error('offline');return response(fixture());}});try{await app.refresh();failed=true;await app.refresh();assert.match(ids['insight-sentiment'].textContent,/32/);assert.equal(ids['insight-sentiment'].attrs['data-state'],'stale');assert.match(ids['insight-sentiment'].textContent,/读取失败 · 保留旧值/);}finally{app.destroy();}});
await test('generation rollback and per-card older statistics never replace successful values',async()=>{const {doc,ids}=dom();let p=fixture();const app=API.mount(doc,{now:()=>T+60000,fetch:async()=>response(p)});try{await app.refresh();p=fixture();p.generatedAt=iso(T-60000);p.cards.sentiment.data.value=1;await app.refresh();assert.equal(app.getSnapshot().cards.sentiment.data.value,32);p=fixture();p.generatedAt=iso(T+30000);p.cards.sentiment.data.value=2;p.cards.sentiment.asOf=iso(T-7200000);await app.refresh();assert.equal(app.getSnapshot().cards.sentiment.data.value,32);assert.equal(ids['insight-sentiment'].attrs['data-state'],'stale');}finally{app.destroy();}});
await test('failed first read renders an explanation and source without invented values; HTML and oversized responses fail closed',async()=>{for(const kind of ['html','oversized']){const {doc,ids}=dom();const app=API.mount(doc,{now:()=>T,fetch:async()=>kind==='html'?new Response('<h1>error</h1>',{headers:{'content-type':'text/html'}}):new Response('x'.repeat(API.MAX_BYTES+1),{headers:{'content-type':'application/json'}})});try{await app.refresh();assert.equal(app.getSnapshot(),null);const host=ids['insight-active'];assert.match(host.textContent,/站内快照读取失败/);assert.match(host.textContent,kind==='html'?/响应格式不正确/:/超过大小限制/);assert.match(host.textContent,/数据时间未提供/);assert.equal(host.querySelector('a').href,'https://alternative.me/crypto/');assert.equal(host.dataset.state,'unavailable');assert.doesNotMatch(host.textContent,/USDT|0%|采集 /);}finally{app.destroy();}}});
await test('successful reload clears stale state while retaining source-link keyboard focus',async()=>{const {doc,ids}=dom();let failed=false;const app=API.mount(doc,{now:()=>T,fetch:async()=>{if(failed)throw Error('offline');return response(fixture());}});try{await app.refresh();const link=ids['insight-sentiment'].querySelector('a');link.focus();failed=true;await app.refresh();assert.equal(doc.activeElement.href,link.href);failed=false;await app.refresh();assert.equal(ids['insight-sentiment'].attrs['data-state'],'ready');assert.equal(doc.activeElement.href,link.href);}finally{app.destroy();}});
await test('page integration retains the four visible cards and markets without the removed quote widget',()=>{const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),css=fs.readFileSync(path.join(root,'market-overview.css'),'utf8');assert.equal((html.match(/data-feed-config/g)||[]).length,3);assert.equal((html.match(/class="market-insight(?: pulse-card)?"/g)||[]).length,4);assert.doesNotMatch(html,/id="insight-active"|跨市场报价与成交额/);assert.match(html,/connect-src 'self'(?: [^;]+)?;/);assert.match(html,/data-local-feed="crypto"/);assert.match(html,/market-overview\.js/);assert.match(css,/@media\(max-width:520px\)/);});
console.log('PASS '+count+' market overview UI checks. Stored snapshots and synthetic failure fixtures; no external requests.');
})().catch(error=>{console.error(error);process.exitCode=1;});
