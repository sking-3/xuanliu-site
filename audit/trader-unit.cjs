// Unit fixtures are synthetic; the published feed is validated separately.
// This DOM model verifies logic, not browser layout.
require('./paper-copy-unit.cjs');
require('./paper-data-unit.cjs');
require('./reference-data-unit.cjs');
require('./trade-chart-unit.cjs');
require('./trade-replay-unit.cjs');
require('./public-focus-unit.cjs');
require('./public-focus-ui-unit.cjs');
require('./public-executions-unit.cjs');
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
class Element {
  constructor(){this.children=[];this.attrs={};this.className='';this.value='';this.options=[];this.textContent='';this.open=false;this.dataset={};this.checked=false;this.hidden=false;this.isConnected=true;this.events={};}
  get classList(){return {add:(...names)=>{this.className=[...new Set(this.className.split(/\s+/).concat(names).filter(Boolean))].join(' ');}};}
  get textContent(){return this._textContent||'';} set textContent(v){this._textContent=String(v);this.children=[];}
  get value(){return this._value||'';} set value(v){this._value=String(v);}
  append(...children){this.children.push(...children);} replaceChildren(...children){this._textContent='';this.children=children;} setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(k,f){this.events[k]=f;} showModal(){this.open=true;} close(){this.open=false;} focus(){document.activeElement=this;}
  closest(){return details;} click(){this.events.click?.();} remove(){} querySelectorAll(){return [];}
}
const details=new Element(),ids={},document={body:new Element(),getElementById:id=>ids[id]??=new Element(),createElement:()=>new Element(),createElementNS:()=>new Element(),querySelectorAll:()=>[]};document.activeElement=document.body;
for(const [id,values]of Object.entries({period:['7D','30D','90D','180D','365D','ALL'],exchange:['all','Binance','OKX','Hyperliquid','Gate','Bitget','Bybit','Polymarket'],source:['all','public','paid','local'],sort:['directory','pnl','roi','mdd','winRate'],currency:['all','USDT','USD','USDC','BTC','ETH']}))document.getElementById(id).options=values.map(value=>({value}));
let remoteBinance,binanceFetches=0,binanceFetchError=false;let remoteFeed,remoteAnalytics={schemaVersion:1,methodVersion:'closing-fill-v1',generatedAt:new Date().toISOString(),accounts:{}},fetches=0,analyticsFetches=0,analyticsFetchError=false,feedGate=null,analyticsGate=null,remotePortfolios={schemaVersion:1,methodVersion:'portfolio-periods-v2',generatedAt:new Date().toISOString(),accounts:{}},portfolioFetches=0,portfolioFetchError=false,portfolioGate=null,storageError=false;const saved=new Map(),localStorage={getItem:key=>saved.get(key)||null,setItem(key,value){if(storageError)throw Error('QUOTA');saved.set(key,value);}};
const location={href:'https://example.com/trader/?page=2&q=SYNTHETIC#main'},history={pushState(_,__,url){location.href=new URL(url,location.href).href;},replaceState(_,__,url){location.href=new URL(url,location.href).href;}};
const requestedUrls=[];
const refreshUrls=['analytics.json','feed.json','period-samples.json','portfolios.json','refresh-health.json'];
const context={document,location,history,URL,Date,Blob,TextDecoder,AbortController,crypto:require('node:crypto').webcrypto,localStorage,confirm:()=>true,setTimeout,clearTimeout,fetch:async url=>{
  requestedUrls.push(url);
  if(url==='period-samples.json')return new Response(JSON.stringify({schemaVersion:1,generatedAt:new Date().toISOString(),accounts:{}}));
  if(url==='refresh-health.json')return new Response(JSON.stringify({schemaVersion:2,recordedAt:new Date().toISOString(),platforms:{}}));
  if(url==='binance/portfolios.json'){binanceFetches++;if(binanceFetchError)throw Error('binance unavailable');return new Response(JSON.stringify(remoteBinance));}
  if(url==='portfolios.json'){portfolioFetches++;if(portfolioGate)await portfolioGate;await new Promise(r=>setTimeout(r,5));if(portfolioFetchError)throw Error('unavailable');return new Response(JSON.stringify(remotePortfolios),{headers:{'Content-Type':'application/json'}});}
  if(url==='analytics.json'){analyticsFetches++;if(analyticsGate)await analyticsGate;await new Promise(r=>setTimeout(r,5));if(analyticsFetchError)throw Error('unavailable');return new Response(JSON.stringify(remoteAnalytics),{headers:{'Content-Type':'application/json'}});}
  if(url!=='feed.json')throw Error('Unexpected fixture request: '+url);
  fetches++;
  if(feedGate)await feedGate;
  await new Promise(r=>setTimeout(r,5));
  return new Response(JSON.stringify(remoteFeed));
}};
const source=fs.readFileSync(path.join(__dirname,'../trader/plaza.js'),'utf8').split("for(const id of controls)$(id).addEventListener")[0]+"globalThis.api={validate,date,win,value,readURL,saveURL,render,refresh,refreshAoyingReference,state,openDetail,acceptDetailPositions,openEditor,saveRecord,captureWindow,changeEditorPeriod,commitLocal,loadLocal,mergeRows,choosePeriod,updateView,stampLabel,hasMetrics,removeRecord,validateSource,sourceIsStale,positionSummary,positionStatus,statusText,renderSource,displayPeriod,isPublicAccount,canReadLive,activateDetailTab,stopLive,renderDetail,liveDirection,liveSide,renderLiveData,qualifiedPosition,eligiblePublicRows,reevaluatePositions,observeEmptyPositions,compactMoney,metrics,card,privateCardActions,privateLeaderRoutingReady,refreshAnalyticsViews,startVisibleAnalytics,validateWinCache,cachedWin,winCacheIsStale,winCacheDescription,refreshWinCache,validatePortfolioCache,refreshPortfolioCache,portfolioSection,performanceWindow,performanceRange,sortValue,binancePerformance,binanceChart,binanceChartArea,hasBinancePerformance,retainedPublicRows,isBinanceTrader,binanceView,currentHolding,selectPlatform,mixPlatforms,installBinance,refreshBinance,savePublicSnapshot,publicCacheKeys,publicSnapshots,hydratePublicSnapshots,rejectOlderFeed,safeAvatarUrl,sourceIdentity,avatar,openLinkedAccount,publicPerformance,periodWin,setPeriodSamples:records=>{periodSamples=records;},setPeriodReturns:records=>{periodReturns=records;}};})();";
vm.createContext(context);for(const file of ['period-roi.js','period-metrics.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../trader/'+file),'utf8'),context);vm.runInContext(source,context);const a=context.api;
const stamp='2026-01-15T12:00:00Z';
const row=i=>({id:`synthetic-${i}`,name:`SYNTHETIC ${i}`,exchange:'Binance',currency:'USDT',featured:false,paid:false,observedAt:stamp,sourceUrl:'https://example.com/synthetic',windows:{'30D':{asOf:stamp,roi:i,pnl:i,mdd:i,wins:i,closedTrades:20,curve:[{time:'2026-01-14T12:00:00Z',value:0},{time:stamp,value:i}]}},positions:[],points:[],orders:[]});
const feed=rows=>({schemaVersion:1,status:'ready',traders:rows}),fixture=()=>feed(Array.from({length:15},(_,i)=>row(i))),plain=()=>({...row(1),id:'local-one',windows:{},accountId:'real-account',note:'A synthetic unit-test note'});
function content(n){return [n.textContent,...n.children.map(content)].join(' ');}
function filters(){ids.search.value='';ids.period.value='30D';ids.exchange.value='all';ids.source.value='all';ids.currency.value='all';ids.sort.value='roi';a.state.page=1;}
let passed=0;const test=async(name,f)=>{await f();passed++;console.log('PASS '+name);};
(async()=>{
await test('valid feed and unknown metrics',()=>{assert.equal(a.validate(fixture()).length,15);const p=fixture();p.traders[0].windows['30D'].roi=null;assert.equal(a.validate(p)[0].windows['30D'].roi,null);});
for(const [name,mutate]of [
  ['impossible date',r=>r.observedAt='2026-02-30T12:00:00Z'],['non ISO date',r=>r.observedAt='January 15, 2026T12:00:00Z'],['future date',r=>r.observedAt='2099-01-01T00:00:00Z'],['window after observation',r=>r.windows['30D'].asOf='2026-01-16T12:00:00Z'],['wins over total',r=>r.windows['30D'].wins=21],['negative drawdown',r=>r.windows['30D'].mdd=-1],['drawdown over 100',r=>r.windows['30D'].mdd=101],['null curve point',r=>r.windows['30D'].curve=[null]],['out of order curve',r=>r.windows['30D'].curve.reverse()],['curve outside period',r=>r.windows['30D'].curve[0].time='2025-01-14T12:00:00Z'],['unsafe URL',r=>r.sourceUrl='javascript:alert(1)'],['URL credentials',r=>r.sourceUrl='https://user:pass@example.com/'],['HTTP source',r=>r.sourceUrl='http://example.com/'],['empty name',r=>r.name='  '],['trade after observation',r=>r.orders=[{time:'2026-01-16T12:00:00Z',symbol:'TEST',side:'buy',price:1,quantity:1,pnl:0}]],['nonfinite return',r=>r.windows['30D'].roi=Infinity],['oversize note',r=>r.note='x'.repeat(501)],['invalid timestamp meaning',r=>r.windows['30D'].asOfType='real-time']
])await test('reject '+name,()=>{const p=fixture();mutate(p.traders[0]);assert.throws(()=>a.validate(p),/校验/);});
await test('reject duplicate IDs and unavailable with records',()=>{const p=fixture();p.traders[1].id=p.traders[0].id;assert.throws(()=>a.validate(p));p.status='unavailable';assert.throws(()=>a.validate(p));});
await test('sanitize unknown and privilege fields',()=>{const r=row(1);r._local=true;r.secret='should not survive';r.windows['30D'].evil=1;const result=a.validate(feed([r]))[0];assert.equal(result._local,undefined);assert.equal(result.secret,undefined);assert.equal(result.windows['30D'].evil,undefined);});
await test('empty profile needs no fabricated performance',()=>{const r=a.validate(feed([plain()]))[0];assert.equal(Object.keys(r.windows).length,0);assert.equal(r.accountId,'real-account');});
await test('tiny crypto and unknown counts retain correct meaning',()=>{assert.equal(a.value(0.000000001),'1.00e-9');assert.equal(a.win({wins:7,closedTrades:20}),35);assert.equal(a.win({wins:0,closedTrades:0}),null);assert.equal(a.win({wins:null,closedTrades:20}),null);});
await test('initial URL and page survive remote refresh',async()=>{a.readURL();assert.equal(a.state.page,2);remoteFeed=fixture();await a.refresh();assert.equal(ids.page.textContent,'2 / 2');assert.equal(ids.leaders.children.length,3);});
await test('query round trip and safe defaults',()=>{ids.search.value='SYNTHETIC 14';a.state.page=1;a.render();a.saveURL();const url=location.href;ids.search.value='';a.saveURL();location.href=url;a.readURL();a.render();assert.equal(ids.leaders.children.length,1);location.href='https://example.com/?period=bad&page=-2&currency=FAKE';a.readURL();assert.equal(ids.currency.value,'all');assert.equal(ids.sort.value,'roi');assert.equal(a.state.page,1);});
await test('missing metrics sort last; all currencies remain visible',()=>{filters();a.state.rows=a.validate(fixture());a.state.rows[14].windows['30D'].pnl=null;a.state.rows[13].currency='USD';ids.sort.value='pnl';ids.currency.value='USDT';a.render();assert.match(content(ids.leaders.children[0]),/SYNTHETIC 12/);ids.currency.value='all';a.render();assert.match(ids.count.textContent,/按币种分组/);assert.equal(ids['total-count'].textContent,'15');});
await test('featured without ALL uses its actual available period',()=>{filters();const r=row(1);r.featured=true;r.windows['90D']=r.windows['30D'];delete r.windows['30D'];a.state.rows=a.validate(feed([r]));a.render();assert.equal(ids['featured-section'].hidden,false);assert.match(content(ids.featured),/90D 收益率/);assert.doesNotMatch(content(ids.featured),/累计 收益率/);});
await test('90D-only records select 90D without overriding explicit URL',()=>{a.state.explicitPeriod=false;a.choosePeriod();assert.equal(ids.period.value,'90D');ids.period.value='7D';a.state.explicitPeriod=true;a.choosePeriod();assert.equal(ids.period.value,'7D');});
await test('no featured rows hides the entire section',()=>{a.state.rows=[];a.render();assert.equal(ids['featured-section'].hidden,true);});
await test('local save is atomic when browser storage is unavailable',()=>{a.state.localRows=[];storageError=true;assert.throws(()=>a.commitLocal([plain()]),/未能保存/);assert.equal(a.state.localRows.length,0);storageError=false;a.commitLocal([plain()]);assert.equal(a.state.localRows.length,1);});
await test('local records retain stable identity through storage',()=>{filters();const r={...row(2),id:'local-two',accountId:'synthetic-2'};a.commitLocal([...a.state.localRows,r]);a.loadLocal();assert.equal(a.state.localRows.find(x=>x.id==='local-two').accountId,'synthetic-2');assert.equal(a.state.localRows.find(x=>x.id==='local-two').name,'SYNTHETIC 2');});
await test('invalid local batch cannot partially overwrite saved records',()=>{const before=JSON.stringify(a.state.localRows),stored=saved.get('books.trader.records.v1'),rows=[...a.state.localRows,row(3),row(4)];rows.at(-1).sourceUrl='http://example.com';assert.throws(()=>a.commitLocal(rows));assert.equal(JSON.stringify(a.state.localRows),before);assert.equal(saved.get('books.trader.records.v1'),stored);});
await test('legacy unknown snapshot timestamp remains readable without false freshness',()=>{const r={...row(5),id:'local-legacy',accountId:'synthetic-5'};r.windows['30D'].asOfType='imported';a.commitLocal([...a.state.localRows,r]);a.loadLocal();const restored=a.state.localRows.find(x=>x.id==='local-legacy');assert.equal(restored.windows['30D'].asOfType,'imported');assert.match(a.stampLabel(restored.windows['30D']),/记录于.*快照日期未知/);assert.doesNotMatch(a.stampLabel(restored.windows['30D']),/数据截至/);});
await test('observed timestamp is not claimed as source update time',()=>{const w=row(1).windows['30D'];w.asOfType='observed';assert.match(a.stampLabel(w),/读取于.*来源更新时间未提供/);});
await test('storage restore round trip has no private privilege fields',()=>{const count=a.state.localRows.length;a.state.localRows=[];a.loadLocal();assert.equal(a.state.localRows.length,count);assert.equal(a.state.localRows[0]._local,undefined);assert.equal(a.state.rows.find(x=>x.id==='local-one')._local,true);});
await test('remote error retains verified public and local records, marks stale and keeps detail open',async()=>{filters();a.state.publicRows=a.validate(fixture());a.mergeRows();const before=a.state.localRows.length;a.openDetail(a.state.rows[0],'30D');remoteFeed={schemaVersion:1,status:'ready',traders:[null]};await a.refresh();assert.equal(a.state.publicRows.length,15);assert.equal(a.state.localRows.length,before);assert.equal(a.state.rows.length,before+15);assert.equal(ids.detail.open,true);assert.equal(a.state.status,'error');assert.equal(a.state.lastReadFailed,true);assert.match(ids.status.textContent,/失败|旧|未更新|暂不可用/);});
await test('source filters distinguish local, public and paid',()=>{filters();const p=row(10),paid=row(11);paid.paid=true;a.state.publicRows=a.validate(feed([p,paid]));a.mergeRows();ids.source.value='public';a.render();assert.equal(ids.leaders.children.length,1);assert.match(content(ids.leaders),/SYNTHETIC 10/);ids.source.value='local';a.render();assert.equal(ids.leaders.children.length,a.state.localRows.length);ids.source.value='paid';a.render();assert.equal(ids.leaders.children.length,1);assert.match(content(ids.leaders),/SYNTHETIC 11/);});
await test('editor saves profile without metrics and exposes it immediately',()=>{filters();a.openEditor();ids['record-name'].value='SYNTHETIC NEW';ids['record-source'].value='https://example.com/new';ids['record-account'].value='new-account';ids['record-note'].value='<img src=x onerror=alert(1)>';a.saveRecord({preventDefault(){}});assert.equal(ids['record-editor'].open,false);assert.equal(ids.source.value,'local');const r=a.state.localRows.find(x=>x.name==='SYNTHETIC NEW');assert.ok(r);assert.equal(Object.keys(r.windows).length,0);assert.ok(content(ids.leaders).includes('<img src=x onerror=alert(1)>'));});
await test('editor rejects metric without date and reveals folded fields',()=>{a.openEditor();ids['record-name'].value='SYNTHETIC INVALID';ids['record-source'].value='https://example.com/';ids['record-roi'].value='12';details.open=false;a.saveRecord({preventDefault(){}});assert.equal(ids['record-editor'].open,true);assert.match(ids['record-error'].textContent,/时间/);assert.equal(details.open,true);assert.equal(document.activeElement,ids['record-asof']);});
await test('editing note preserves other windows and existing curve',()=>{const original=a.state.localRows.find(x=>x.accountId==='synthetic-2'),r=JSON.parse(JSON.stringify(original));r.windows['90D']=JSON.parse(JSON.stringify(r.windows['30D']));a.commitLocal(a.state.localRows.map(x=>x.id===r.id?r:x));a.openEditor({...r,_local:true});ids['record-note'].value='updated note';a.saveRecord({preventDefault(){}});const result=a.state.localRows.find(x=>x.id===r.id);assert.equal(Object.keys(result.windows).length,2);assert.equal(JSON.stringify(result.windows['90D'].curve),JSON.stringify(r.windows['90D'].curve));assert.equal(result.note,'updated note');});
await test('currency cannot silently relabel existing financial figures',()=>{const r=a.state.localRows.find(x=>x.accountId==='synthetic-2');a.openEditor({...r,_local:true});ids['record-currency'].value='BTC';a.saveRecord({preventDefault(){}});assert.match(ids['record-error'].textContent,/计价币种/);assert.equal(a.state.localRows.find(x=>x.id===r.id).currency,'USDT');});
await test('window edits survive period switches',()=>{a.openEditor();ids['record-roi'].value='4.5';ids['record-asof'].value='2026-01-15T12:00';ids['record-period'].value='90D';a.changeEditorPeriod();assert.equal(a.state.editor.windows['30D'].roi,4.5);ids['record-roi'].value='5.5';ids['record-asof'].value='2026-01-15T12:00';ids['record-period'].value='30D';a.changeEditorPeriod();assert.equal(a.state.editor.windows['90D'].roi,5.5);assert.equal(ids['record-roi'].value,'4.5');});
await test('delete affects local record only',()=>{const r=a.state.rows.find(x=>x.id==='local-one'),before=a.state.localRows.length,publicCount=a.state.publicRows.length;a.removeRecord(r);assert.equal(a.state.localRows.length,before-1);assert.equal(a.state.publicRows.length,publicCount);});
await test('corrupt saved data prevents later writes from overwriting original',()=>{const original=saved.get('books.trader.records.v1');saved.set('books.trader.records.v1','{broken');a.loadLocal();assert.equal(a.state.storageReadError,true);assert.throws(()=>a.commitLocal([plain()]),/暂不能写入/);assert.equal(saved.get('books.trader.records.v1'),'{broken');saved.set('books.trader.records.v1',original);a.loadLocal();assert.equal(a.state.storageReadError,false);});
await test('saved low-ranked record is revealed beyond the first page',()=>{const many=Array.from({length:15},(_,i)=>({...row(i),id:'local-bulk-'+i}));a.commitLocal(many);filters();a.openEditor();ids['record-name'].value='SYNTHETIC LOW';ids['record-source'].value='https://example.com/low';ids['record-roi'].value='-50';ids['record-asof'].value='2026-01-15T12:00';a.saveRecord({preventDefault(){}});assert.equal(ids['record-error'].textContent,'');assert.equal(a.state.page,2);assert.match(content(ids.leaders),/SYNTHETIC LOW/);});
await test('removed transfer features have no script entry points',()=>{const script=fs.readFileSync(path.join(__dirname,'../trader/plaza.js'),'utf8');assert.doesNotMatch(script,/importPayload|importFile|exportRecords|BooksTraderImport|import-trigger|import-file|export-records|导入|导出|备份/);});
await test('refresh deduplicates requests by data family and clears busy state',async()=>{
  remoteFeed=fixture();
  const before=requestedUrls.length;
  await Promise.all([a.refresh(),a.refresh(),a.refresh()]);
  assert.deepEqual(requestedUrls.slice(before).sort(),refreshUrls);
  assert.equal(ids.leaders.attrs['aria-busy'],'false');
  assert.equal(ids.refresh.disabled,false);
});
const published=JSON.parse(fs.readFileSync(path.join(__dirname,'../trader/feed.json'),'utf8'));
await test('published source feed passes UI schema and source provenance checks',()=>{const rows=a.validate(published),source=a.validateSource(published,rows);assert.equal(rows.length,published.traders.length);assert.equal(source.selectedAccounts,rows.length);assert.equal(rows[0].sourceKind,'public_account');assert.equal(rows[0].windows['30D'].sourcePeriod,'month');});
for(const [name,mutate]of [
 ['source count mismatch',p=>p.source.selectedAccounts--],['foreign source URL',p=>p.source.url='https://example.com/leaderboard'],['source snapshot after collection',p=>p.source.snapshotAt=p.source.lastAttemptAt=new Date(Date.parse(p.source.fetchedAt)+1000).toISOString()],['attempt before collection',p=>p.source.lastAttemptAt=new Date(Date.parse(p.source.fetchedAt)-1000).toISOString()],['different row collection time',p=>p.traders[0].observedAt=new Date(Date.parse(p.source.fetchedAt)-1000).toISOString()],['false source account link',p=>p.traders[0].sourceUrl='https://app.hyperliquid.xyz/explorer/address/0x'+'1'.repeat(40)],['incorrect native period',p=>p.traders[0].windows['30D'].sourcePeriod='week'],['missing source metadata',p=>delete p.source],['source window on manual record',p=>delete p.traders[0].sourceKind]
])await test('reject '+name,()=>{const p=structuredClone(published);mutate(p);assert.throws(()=>a.validateSource(p,a.validate(p)),/校验/);});
await test('freshness expires from source snapshot even if file status remains ok',()=>{const fetched=Date.parse(stamp),snapshot=fetched-30*60000;a.state.lastReadFailed=false;a.state.source={...published.source,status:'ok',fetchedAt:stamp,snapshotAt:new Date(snapshot).toISOString()};assert.equal(a.sourceIsStale(snapshot+120*60000-1),false);assert.equal(a.sourceIsStale(snapshot+120*60000+1),true);});
await test('missing source snapshot uses collection time without claiming a source timestamp',()=>{const fetched=Date.parse(stamp);a.state.source={...published.source,status:'ok',fetchedAt:stamp,snapshotAt:null};assert.equal(a.sourceIsStale(fetched+120*60000-1),false);assert.equal(a.sourceIsStale(fetched+120*60000+1),true);a.renderSource();assert.match(ids['source-timing'].textContent,/快照文件时间未提供/);});
await test('source failure and network failure independently mark preserved data stale',()=>{a.state.source={...published.source,status:'stale',fetchedAt:stamp,snapshotAt:stamp};assert.equal(a.sourceIsStale(Date.parse(stamp)),true);a.state.source.status='ok';a.state.lastReadFailed=true;assert.equal(a.sourceIsStale(Date.parse(stamp)),true);a.state.lastReadFailed=false;});
await test('native periods never imply exact 30D or per-account trade update',()=>{const w=published.traders[0].windows['30D'];assert.equal(a.displayPeriod('30D',w),'月度');assert.match(a.stampLabel(w),/来源快照/);assert.doesNotMatch(a.stampLabel(w),/成交|数据截至/);});
function qualify(sourceFeed,at=Date.now()-1000) {
  const p=structuredClone(sourceFeed),time=new Date(at).toISOString();
  for(const r of p.traders)r.positionCheck={scope:'default_perp_dex',checkedAt:time,sourceTime:new Date(at-500).toISOString(),count:3};
  p.source.positionVerification={scope:'default_perp_dex',maxAgeMinutes:60,completedAt:time,candidateAccounts:p.traders.length,checkedAccounts:p.traders.length,holdingAccounts:p.traders.length,emptyAccounts:0,failedAccounts:0,unattemptedAccounts:0};
  return p;
}
const qualifiedPublished=qualify(published);
await test('public card and detail retain the full original wallet address',async()=>{filters();remoteFeed=structuredClone(qualifiedPublished);await a.refresh();const r=a.state.rows.find(x=>x.id===qualifiedPublished.traders[0].id);assert.equal(a.isPublicAccount(r),true);const idLine=descendants(a.card(r,'30D')).find(el=>el.className==='platform-id');assert.equal(idLine.attrs.title,'钱包地址 '+r.accountId);assert.match(idLine.textContent,new RegExp(r.accountId.slice(-6)));a.openDetail(r,'30D');assert.ok(ids['detail-meta'].textContent.includes(r.accountId));assert.match(content(ids['detail-body']),/未核验真人身份/);assert.match(content(ids['detail-body']),/平仓片段胜率/);assert.match(content(ids['detail-body']),/收益率沿用来源榜单/);assert.match(content(ids['detail-body']),/曲线与采样盈亏回撤采用永续账户历史/);assert.match(content(ids['detail-body']),/平仓片段胜率仅按.*永续平仓片段统计/);});
await test('background refresh replaces account metrics and title without closing detail',async()=>{const id=a.state.detail.id;remoteFeed=structuredClone(qualifiedPublished);const changed=remoteFeed.traders.find(r=>r.id===id);changed.name='SOURCE NAME CHANGED';changed.windows['30D'].pnl+=1;await a.refresh(true);assert.equal(ids.detail.open,true);assert.equal(a.state.detail.id,id);assert.equal(a.state.detail.name,'SOURCE NAME CHANGED');assert.equal(ids['detail-title'].textContent,'SOURCE NAME CHANGED');assert.equal(a.state.detail.windows['30D'].pnl,changed.windows['30D'].pnl);});
await test('unchanged background snapshot preserves open detail nodes and focus',async()=>{const bodyChild=ids['detail-body'].children[0];document.activeElement=bodyChild;await a.refresh(true);assert.equal(ids['detail-body'].children[0],bodyChild);assert.equal(document.activeElement,bodyChild);});
await test('an unavailable replacement preserves last-good data, detail nodes and focus with a stale status',async()=>{const count=a.state.publicRows.length,bodyChild=ids['detail-body'].children[0];document.activeElement=bodyChild;remoteFeed={schemaVersion:1,status:'unavailable',traders:[]};await a.refresh(true);assert.equal(a.state.publicRows.length,count);assert.equal(a.sourceIsStale(),true);assert.equal(ids.detail.open,true);assert.match(ids['detail-data-status'].textContent,/上次验证的快照/);assert.equal(ids['detail-body'].children[0],bodyChild);assert.equal(document.activeElement,bodyChild);});
await test('expired-source status updates outside the focused detail content',()=>{const bodyChild=ids['detail-body'].children[0];document.activeElement=bodyChild;a.state.lastReadFailed=false;a.state.source={...qualifiedPublished.source,status:'ok',fetchedAt:stamp,snapshotAt:stamp};a.renderSource();assert.equal(a.sourceIsStale(),true);assert.match(ids['detail-data-status'].textContent,/上次验证的快照|待更新/);assert.equal(ids['detail-body'].children[0],bodyChild);assert.equal(document.activeElement,bodyChild);});

await test('homepage deep link opens only its verified public account and selected period once',()=>{const r=qualifiedPublished.traders[0];a.state.publicRows=a.validate(qualifiedPublished);a.state.source=a.validateSource(qualifiedPublished,a.state.publicRows);a.mergeRows();location.href='https://example.com/trader/index.html?period=90D&account='+r.accountId;a.readURL();const calls=requestedUrls.length;assert.equal(a.openLinkedAccount(),true);assert.equal(a.state.detail.accountId,r.accountId);assert.equal(a.state.window,'90D');assert.equal(a.state.tab,'analysis');assert.equal(requestedUrls.length,calls);assert.equal(a.openLinkedAccount(),false);});
await test('deep links reject script text and unknown or local accounts without a fetch',()=>{const calls=requestedUrls.length;for(const value of ['javascript:alert(1)','https://example.com/','0x'+'f'.repeat(40)]){location.href='https://example.com/trader/index.html?period=30D&account='+encodeURIComponent(value);a.readURL();assert.equal(a.openLinkedAccount(true),false);}const local={...qualifiedPublished.traders[0],_local:true};a.state.rows=[local];location.href='https://example.com/trader/index.html?account='+local.accountId;a.readURL();assert.equal(a.openLinkedAccount(true),false);assert.equal(requestedUrls.length,calls);a.mergeRows();});
await test('deep link waits for the validated feed but cannot reopen on background refresh',()=>{const r=qualifiedPublished.traders[1];location.href='https://example.com/trader/index.html?period=365D&account='+r.accountId;a.readURL();a.state.rows=[];assert.equal(a.openLinkedAccount(),false);a.mergeRows();assert.equal(a.openLinkedAccount(true),true);assert.equal(a.state.window,'365D');assert.equal(a.openLinkedAccount(true),false);filters();location.href='https://example.com/trader/index.html';a.readURL();});

const liveInstances=[];
context.BooksAccountLive={create(options){const instance={options,starts:[],stops:0,refreshes:0,start(address){this.starts.push(address);},stop(){this.stops++;},refresh(){this.refreshes++;},setVisible(){}};liveInstances.push(instance);return instance;}};
function liveSnapshot(address){return {address,connection:{status:'live',lastMessageAt:Date.parse(stamp),gap:false},positions:{status:'ready',rows:[],fetchedAt:Date.parse(stamp)},orders:{status:'ready',rows:[],fetchedAt:Date.parse(stamp)},fills:{status:'ready',rows:[{coin:'@107',side:'sell',direction:'Sell',time:Date.parse(stamp),price:2,quantity:3,notional:6,closedPnl:1,fee:-0.001,feeToken:'USDC',orderId:'123'}],receivedCount:1,fetchedAt:Date.parse(stamp)},events:{status:'ready',rows:[],fetchedAt:Date.parse(stamp)},symbols:{spot:{'@107':{base:'HYPE',quote:'USDC',label:'HYPE/USDC'}}}};}
await test('live reads are available only for verified public Hyperliquid account records',()=>{assert.equal(a.canReadLive(row(1)),false);assert.equal(a.canReadLive({...qualifiedPublished.traders[0],_local:true}),false);assert.equal(a.canReadLive({...qualifiedPublished.traders[0],accountId:'wrong'}),false);assert.equal(a.canReadLive({...qualifiedPublished.traders[0],_local:false}),true);});
await test('opening analysis does not initiate account network reads',()=>{a.openDetail({...qualifiedPublished.traders[0],_local:false},'30D');assert.equal(liveInstances.length,0);});
await test('live tab starts one scoped account and renders actual fill directions and quote units',()=>{a.activateDetailTab('live');assert.equal(liveInstances.length,1);const client=liveInstances[0],address=qualifiedPublished.traders[0].accountId;assert.deepEqual(client.starts,[address]);client.options.onChange(liveSnapshot(address));const body=content(ids['detail-body']);assert.match(body,/实时推送已连接/);assert.match(body,/HYPE\/USDC \(@107\)/);assert.match(body,/卖出/);assert.match(body,/6 USDC/);assert.match(body,/-0.001 USDC/);assert.doesNotMatch(body,/买入|开多/);assert.match(body,/历史快照为空，当前仓位未知/);assert.match(body,/历史挂单快照为空，当前挂单未知/);});
await test('re-rendered leaderboard data does not restart the open live account or replace controls',()=>{const panel=ids['detail-body'].children[0],client=a.state.liveClient;a.renderDetail();assert.equal(a.state.liveClient,client);assert.equal(liveInstances.length,1);assert.equal(ids['detail-body'].children[0],panel);});
await test('unknown or failed account sections are not described as empty positions',()=>{const data=liveSnapshot(a.state.detail.accountId);data.positions={status:'error',rows:[],fetchedAt:null};liveInstances[0].options.onChange(data);const target=a.state.liveView.sections.positions;assert.match(content(target.section),/尚未取得有效数据/);assert.doesNotMatch(content(target.section),/当前没有持仓/);});
await test('leaving the live tab stops its client and rejects late updates',()=>{const old=liveInstances[0];a.activateDetailTab('analysis');assert.equal(old.stops,1);const before=content(ids['detail-body']);old.options.onChange(liveSnapshot(qualifiedPublished.traders[0].accountId));assert.equal(content(ids['detail-body']),before);assert.equal(a.state.liveClient,null);});
await test('switching the detail account stops the old stream before the next starts',()=>{a.activateDetailTab('live');const old=liveInstances.at(-1);a.openDetail({...qualifiedPublished.traders[1],_local:false},'30D');assert.equal(old.stops,1);a.activateDetailTab('live');const current=liveInstances.at(-1);assert.equal(current.starts[0],qualifiedPublished.traders[1].accountId);old.options.onChange(liveSnapshot(qualifiedPublished.traders[0].accountId));assert.equal(a.state.liveData,null);current.options.onChange(liveSnapshot(qualifiedPublished.traders[1].accountId));assert.equal(a.state.liveData.address,qualifiedPublished.traders[1].accountId);a.stopLive();assert.equal(current.stops,1);});
await test('manual records cannot enter live mode or create a subscription',()=>{const count=liveInstances.length;a.openDetail({...row(1),_local:true},'30D');a.activateDetailTab('live');assert.equal(a.state.tab,'analysis');assert.equal(liveInstances.length,count);});
await test('fill direction labels preserve close and reversal meaning',()=>{assert.equal(a.liveSide('sell'),'卖');assert.equal(a.liveSide('buy'),'买');assert.equal(a.liveDirection('Close Short'),'买入 · 减仓或平空');assert.equal(a.liveDirection('Long > Short'),'多转空');assert.equal(a.liveDirection('Unknown Future Direction'),'Unknown Future Direction');});


await test('a stale ranking snapshot does not label independent live activity stale',()=>{a.openDetail({...qualifiedPublished.traders[0],_local:false},'30D');a.state.lastReadFailed=true;a.activateDetailTab('live');assert.match(ids['detail-data-status'].textContent,/排行快照待更新.*账户明细独立读取/);a.stopLive();a.state.lastReadFailed=false;});

await test('fresh account observations supersede an expired ranking status only in detail and expire on the source clock',()=>{
 const old=Date.now,at=old(),prior=structuredClone(qualifiedPublished.traders[0]),r={...prior,_local:false},ttl=require('../trader/floating-pnl.js').FRESH;
 r.positionCheck={...r.positionCheck,checkedAt:new Date(at-4000000).toISOString(),sourceTime:new Date(at-4000100).toISOString()};
 a.openDetail(r,'30D');assert.match(ids['detail-data-status'].textContent,/当前仓位未知/);
 const item={coin:'ETH',side:'long',quantity:2,positionValue:3000,unrealizedPnl:10},part={status:'ready',sourceTime:at,fetchedAt:at,rows:[item]};
 try{
   Date.now=()=>at;a.acceptDetailPositions(r,part,ttl);
   const status=ids['detail-data-status'];assert.equal(status.hidden,false);assert.match(status.textContent,/观测时 1 个仓位/);assert.doesNotMatch(status.textContent,/当前仓位未知/);assert.match(content(ids['detail-overview']),/观测时 1 个仓位/);
   assert.equal(a.qualifiedPosition(r),false);const oldCheck=r.positionCheck.checkedAt;
   a.acceptDetailPositions({...r,accountId:qualifiedPublished.traders[1].accountId},{...part,rows:[]},ttl);
   a.acceptDetailPositions(r,{...part,status:'error',rows:[],sourceTime:at+1},ttl);
   a.acceptDetailPositions(r,{...part,sourceTime:at+80000,rows:[]},ttl);
   assert.match(status.textContent,/观测时 1 个仓位/);
   Date.now=()=>at+ttl;a.renderSource();assert.match(status.textContent,/观测时 1 个仓位/);
   Date.now=()=>at+ttl+1;a.renderSource();assert.match(status.textContent,/仓位快照已过期/);assert.match(content(ids['detail-overview']),/观测时 1 个仓位/);
   a.acceptDetailPositions(r,{...part,rows:[],sourceTime:Date.now(),fetchedAt:Date.now()});assert.match(status.textContent,/观测时 0 个仓位/);
   assert.equal(r.positionCheck.checkedAt,oldCheck);assert.equal(a.qualifiedPosition(r),false);
 }finally{Date.now=old;a.openDetail(r,'30D');}
});
await test('an old successful position response is visibly stale independently of the connected stream',()=>{a.openDetail({...qualifiedPublished.traders[0],_local:false},'30D');a.activateDetailTab('live');const current=liveInstances.at(-1),data=liveSnapshot(qualifiedPublished.traders[0].accountId);data.positions.sourceTime=Date.now()-121000;current.options.onChange(data);assert.match(a.state.liveView.connection.textContent,/实时推送已连接/);assert.match(a.state.liveView.sections.positions.status.textContent,/来源快照较旧/);assert.equal(a.state.liveView.sections.positions.status.attrs['data-state'],'stale');a.stopLive();});
function installQualified(p=qualifiedPublished) {a.state.publicRows=a.validate(p);a.state.source=a.validateSource(p,a.state.publicRows);a.state.positionExclusions=Object.create(null);a.state.lastReadFailed=false;filters();a.updateView();return a.state.rows.find(r=>!r._local);}
await test('qualification accepts a later independent position check than the leaderboard read',()=>{const rows=a.validate(qualifiedPublished),source=a.validateSource(qualifiedPublished,rows);assert.equal(rows[0].positionCheck.count,3);assert.equal(rows[0].positionCheck.checkedAt,qualifiedPublished.traders[0].positionCheck.checkedAt);assert.equal(source.positionVerification.checkedAccounts,rows.length);assert.ok(Date.parse(rows[0].positionCheck.checkedAt)>Date.parse(rows[0].observedAt));});
for(const [name,mutate]of [
  ['unknown position scope',p=>p.traders[0].positionCheck.scope='all_markets'],
  ['zero verified positions',p=>p.traders[0].positionCheck.count=0],
  ['noninteger position count',p=>p.traders[0].positionCheck.count=1.2],
  ['position source older than 120 seconds',p=>p.traders[0].positionCheck.sourceTime=new Date(Date.parse(p.traders[0].positionCheck.checkedAt)-120001).toISOString()],
  ['position source more than five seconds ahead',p=>p.traders[0].positionCheck.sourceTime=new Date(Date.parse(p.traders[0].positionCheck.checkedAt)+5001).toISOString()],
  ['missing per-account check in qualified batch',p=>delete p.traders[0].positionCheck],
  ['inconsistent checked count',p=>p.source.positionVerification.checkedAccounts--],
  ['unaccounted candidate',p=>p.source.positionVerification.failedAccounts++],
  ['check after batch completion',p=>p.source.positionVerification.completedAt=new Date(Date.parse(p.traders[0].positionCheck.checkedAt)-1).toISOString()],
  ['extended qualification TTL',p=>p.source.positionVerification.maxAgeMinutes=120]
])await test('reject '+name,()=>{const p=structuredClone(qualifiedPublished);mutate(p);assert.throws(()=>a.validateSource(p,a.validate(p)),/校验/);});
await test('old unqualified public feed remains readable but displays no public account cards',()=>{const p=structuredClone(published);delete p.source.positionVerification;for(const r of p.traders)delete r.positionCheck;installQualified(p);assert.equal(a.eligiblePublicRows().length,0);assert.equal(ids['total-count'].textContent,'0');assert.match(content(ids.leaders),/持仓尚未核验|尚未核验持仓/);assert.doesNotMatch(content(ids.leaders),new RegExp(p.traders[0].accountId));});
await test('unverified personal records stay saved and appear only through the explicit local filter',()=>{const before=saved.get('books.trader.records.v1'),count=a.state.localRows.length;installQualified();assert.ok(!content(ids.leaders).includes('SYNTHETIC LOW'));ids.source.value='local';a.render();assert.equal(ids.leaders.children.length,Math.min(count,12));assert.equal(saved.get('books.trader.records.v1'),before);assert.equal(a.state.localRows.length,count);});
await test('position TTL boundary is independent from leaderboard freshness',()=>{const r=installQualified(),t=Date.parse(r.positionCheck.checkedAt);assert.equal(a.qualifiedPosition(r,t+3600000),true);assert.equal(a.qualifiedPosition(r,t+3600001),false);a.state.source.fetchedAt=stamp;a.state.source.snapshotAt=stamp;assert.equal(a.qualifiedPosition(r,t+2000),true);});
await test('minute or visibility reevaluation retains historical cards without renewing holdings',()=>{const r=installQualified(),before=saved.get('books.trader.records.v1');a.openDetail(r,'30D');const child=ids['detail-body'].children[0],old=Date.now;try{Date.now=()=>Date.parse(r.positionCheck.checkedAt)+3600001;a.reevaluatePositions();assert.equal(ids['total-count'].textContent,String(a.state.publicRows.length));assert.equal(ids['current-count'].textContent,'0');assert.doesNotMatch(content(ids.leaders),/当前仓位未知|上次持仓|核验时持仓/);assert.equal(ids.detail.open,true);assert.equal(ids['detail-body'].children[0],child);assert.match(ids['detail-data-status'].textContent,/核验已过期/);}finally{Date.now=old;}assert.equal(saved.get('books.trader.records.v1'),before);});
await test('partial qualification counts distinguish eligible, empty, failed and unattempted candidates',()=>{const p=qualify({...published,traders:published.traders.slice(0,2)});p.source.selectedAccounts=2;p.source.positionVerification={...p.source.positionVerification,candidateAccounts:10,checkedAccounts:5,holdingAccounts:2,emptyAccounts:3,failedAccounts:4,unattemptedAccounts:1};installQualified(p);assert.equal(ids['total-count'].textContent,'2');assert.equal(ids['source-universe'].textContent,'10');assert.equal(ids['source-selection'].textContent,a.state.source.selection+' · 当前有效：2 个可看持仓');assert.match(ids['source-verification'].textContent,/上次核验：10 个候选.*2 个持仓.*3 个空仓.*4 个读取失败.*1 个待核验.*完成于/);});
await test('a successful all-empty position batch stays ready and does not masquerade as an API failure',()=>{const p=qualify({...published,traders:[]});p.source.selectedAccounts=0;p.source.positionVerification={...p.source.positionVerification,candidateAccounts:10,checkedAccounts:10,holdingAccounts:0,emptyAccounts:10};installQualified(p);assert.match(ids.status.textContent,/本次核验没有可展示/);assert.doesNotMatch(ids.status.textContent,/失败|暂不可用/);});
await test('fresh empty live positions remove the card but keep historical detail; only a newer check restores it',()=>{const r=installQualified(),now=Date.now();a.openDetail(r,'30D');a.observeEmptyPositions(r,{status:'ready',rows:[],fetchedAt:now,sourceTime:now-100});assert.equal(a.state.rows.some(x=>x.id===r.id),true);assert.equal(ids.detail.open,true);assert.match(ids['detail-data-status'].textContent,/确认空仓.*保留历史/);a.reevaluatePositions();assert.equal(a.state.rows.some(x=>x.id===r.id),true);const original=a.state.publicRows.find(x=>x.id===r.id);original.positionCheck.checkedAt=new Date(now+1).toISOString();original.positionCheck.sourceTime=new Date(now).toISOString();a.reevaluatePositions();assert.equal(a.state.rows.some(x=>x.id===r.id),true);});
await test('a failed or stale empty response never becomes a false empty-position exclusion',()=>{const r=installQualified(),now=Date.now();a.observeEmptyPositions(r,{status:'error',rows:[],fetchedAt:now,sourceTime:now});a.observeEmptyPositions(r,{status:'ready',rows:[],fetchedAt:now,sourceTime:now-120001});a.observeEmptyPositions(r,{status:'loading',rows:[],fetchedAt:now,sourceTime:now});assert.equal(a.qualifiedPosition(r),true);assert.equal(a.state.positionExclusions[r.accountId],undefined);});
function freshRanking() {a.state.status='ready';a.state.source.status='ok';a.state.source.fetchedAt=a.state.source.snapshotAt=new Date().toISOString();a.reevaluatePositions();}
for(const [label,offset,eligible]of [['59:59',3599000,1],['60:00',3600000,1],['60:01',3601000,0]])await test('position display keeps the exact 60-minute boundary at '+label,()=>{const base=Date.now()-1000,p=qualify({...published,traders:published.traders.slice(0,1)},base);p.source.selectedAccounts=1;installQualified(p);const original=Date.now;try{Date.now=()=>base+offset;freshRanking();assert.equal(a.eligiblePublicRows().length,eligible);assert.equal(ids['total-count'].textContent,'1');assert.equal(ids['current-count'].textContent,String(eligible));assert.equal(ids.status.attrs['data-state'],eligible?'ready':'stale');assert.match(ids['source-verification'].textContent,/上次核验：1 个候选 · 1 个持仓 · 0 个空仓/);if(!eligible){assert.equal(ids.status.textContent,'上次持仓核验已过期，当前仓位未知。');assert.doesNotMatch(content(ids.leaders),/当前仓位未知|上次持仓|核验时持仓/);assert.doesNotMatch(ids.status.textContent,/已空仓/);}}finally{Date.now=original;}});
await test('partial expiry retains history and separates current counts from the last batch',()=>{const now=Date.now()-1000,p=qualify({...published,traders:published.traders.slice(0,2)},now);p.source.selectedAccounts=2;p.traders[0].positionCheck.checkedAt=new Date(now-3601000).toISOString();p.traders[0].positionCheck.sourceTime=new Date(now-3601500).toISOString();installQualified(p);freshRanking();assert.equal(a.eligiblePublicRows().length,1);assert.equal(ids['total-count'].textContent,'2');assert.equal(ids['current-count'].textContent,'1');assert.equal(ids['source-selection'].textContent,a.state.source.selection+' · 当前有效：1 个可看持仓 · 1 个持仓核验已过期');assert.match(ids['source-verification'].textContent,/2 个持仓 · 0 个空仓/);assert.match(ids.status.textContent,/部分持仓核验已过期.*1 个持仓账户/);assert.equal(ids.status.attrs['data-state'],'stale');});
await test('all expired holdings preserve last-batch empty and failed counts without declaring current emptiness',()=>{const p=qualify({...published,traders:published.traders.slice(0,2)},Date.now()-3601000);p.source.selectedAccounts=2;p.source.positionVerification={...p.source.positionVerification,candidateAccounts:10,checkedAccounts:5,emptyAccounts:3,failedAccounts:4,unattemptedAccounts:1};installQualified(p);freshRanking();assert.equal(ids['source-selection'].textContent,a.state.source.selection+' · 当前有效：0 个可看持仓 · 2 个持仓核验已过期');assert.match(ids['source-verification'].textContent,/上次核验：10 个候选 · 2 个持仓 · 3 个空仓 · 4 个读取失败 · 1 个待核验 · 完成于/);assert.equal(ids.status.textContent,'上次持仓核验已过期，当前仓位未知。');assert.equal(ids.status.attrs['data-state'],'stale');});
await test('snapshot read failure takes priority over expired, fresh, and all-empty state messages',()=>{const p=qualify({...published,traders:published.traders.slice(0,1)},Date.now()-3601000);p.source.selectedAccounts=1;installQualified(p);freshRanking();a.state.lastReadFailed=true;a.reevaluatePositions();assert.match(ids.status.textContent,/快照读取失败.*核验已过期.*当前仓位未知/);assert.doesNotMatch(content(ids.leaders),/当前仓位未知|上次持仓|核验时持仓/);assert.equal(ids.status.attrs['data-state'],'stale');installQualified(qualify(p));freshRanking();a.state.lastReadFailed=true;a.reevaluatePositions();assert.match(ids.status.textContent,/快照读取失败.*当前仓位未知/);assert.equal(a.eligiblePublicRows().length,1);const empty=qualify({...published,traders:[]});empty.source.selectedAccounts=0;empty.source.positionVerification={...empty.source.positionVerification,candidateAccounts:10,checkedAccounts:10,holdingAccounts:0,emptyAccounts:10};installQualified(empty);freshRanking();a.state.lastReadFailed=true;a.reevaluatePositions();assert.match(ids.status.textContent,/快照读取失败.*当前仓位未知/);assert.equal(ids.status.attrs['data-state'],'stale');});
await test('collector failure and failed-only verification never masquerade as confirmed empty accounts',()=>{const p=qualify({...published,traders:published.traders.slice(0,1)},Date.now()-3601000);p.source.selectedAccounts=1;installQualified(p);freshRanking();a.state.source.status='stale';a.reevaluatePositions();assert.match(ids.status.textContent,/采集更新失败.*核验已过期.*当前仓位未知/);const failed=qualify({...published,traders:[]});failed.source.selectedAccounts=0;failed.source.positionVerification={...failed.source.positionVerification,candidateAccounts:10,checkedAccounts:0,holdingAccounts:0,emptyAccounts:0,failedAccounts:10};installQualified(failed);freshRanking();assert.match(ids.status.textContent,/10 个账户读取失败/);assert.doesNotMatch(ids.status.textContent,/已空仓|核验已过期/);assert.equal(ids.status.attrs['data-state'],'stale');assert.match(content(ids.leaders),/10 个账户读取失败/);});
await test('recent all-empty verification is empty while old empty verification becomes unknown',()=>{const now=Date.now()-1000,p=qualify({...published,traders:[]},now);p.source.selectedAccounts=0;p.source.positionVerification={...p.source.positionVerification,candidateAccounts:10,checkedAccounts:10,holdingAccounts:0,emptyAccounts:10};installQualified(p);freshRanking();assert.match(ids.status.textContent,/已核验 10 个空仓/);assert.equal(ids.status.attrs['data-state'],'empty');const original=Date.now;try{Date.now=()=>now+3601000;freshRanking();assert.equal(ids.status.textContent,'上次持仓核验已过期，当前仓位未知。');assert.equal(ids.status.attrs['data-state'],'stale');assert.match(ids['source-verification'].textContent,/0 个持仓 · 10 个空仓/);}finally{Date.now=original;}});
await test('a confirmed empty exclusion keeps its distinct state without rewriting the historical batch',()=>{const p=qualify({...published,traders:published.traders.slice(0,1)});p.source.selectedAccounts=1;const r=installQualified(p);freshRanking();const now=Date.now();a.observeEmptyPositions(r,{status:'ready',rows:[],fetchedAt:now,sourceTime:now-100});assert.match(ids.status.textContent,/确认空仓.*保留历史/);assert.doesNotMatch(ids.status.textContent,/核验已过期/);assert.equal(ids.status.attrs['data-state'],'empty');assert.match(ids['source-selection'].textContent,/当前有效：0 个可看持仓.*1 个已确认空仓（保留历史）/);assert.match(ids['source-verification'].textContent,/1 个持仓 · 0 个空仓/);});
for(const [label,offset,expectedState]of [['60:00',3600000,'empty'],['60:01',3601000,'stale']])await test('confirmed-empty exclusion remains excluded but ages independently at '+label,()=>{const p=qualify({...published,traders:published.traders.slice(0,1)});p.source.selectedAccounts=1;const r=installQualified(p),now=Date.now();freshRanking();a.openDetail(r,'30D');a.observeEmptyPositions(r,{status:'ready',rows:[],fetchedAt:now,sourceTime:now-100});const original=Date.now;try{Date.now=()=>now+offset;freshRanking();assert.equal(a.state.positionExclusions[r.accountId],now);assert.equal(a.qualifiedPosition(r),false);assert.equal(a.eligiblePublicRows().length,0);assert.equal(ids.status.attrs['data-state'],expectedState);if(expectedState==='stale'){assert.equal(ids.status.textContent,'上次持仓核验已过期，当前仓位未知。');assert.match(ids['detail-data-status'].textContent,/空仓核验已过期.*当前仓位未知/);}else{assert.match(ids.status.textContent,/确认空仓.*保留历史/);assert.match(ids['detail-data-status'].textContent,/确认空仓/);}}finally{Date.now=original;}});
await test('large card monetary values retain sign and exact title without stranded decimals',()=>{assert.equal(a.compactMoney(107916807.28,'USD'),'1.08亿');assert.equal(a.compactMoney(-50345.5,'USDT'),'-5.03万');assert.equal(a.compactMoney(0,'USD'),'0');assert.equal(a.compactMoney(0.00001234,'BTC'),'0.00001234');const m=a.metrics({pnl:107916807.28,mdd:null},'USD');assert.equal(m.children[0].children[1].textContent,'+1.08亿');assert.equal(m.children[0].children[1].attrs.title,'+107,916,807.28 USD');const detail=a.metrics({pnl:107916807.28,mdd:null},'USD',true);assert.match(content(detail),/107,916,807.28/);});
const normalizer=require('../trader/account-analytics.js');
const analyticsCalls={targets:[],portfolios:[],portfolioOptions:[],wins:[]};let analyticsOptions;
context.BooksAccountAnalytics={create(options){analyticsOptions=options;return {setPortfolioTargets(addresses){analyticsCalls.targets.push([...addresses]);for(const address of addresses)this.ensurePortfolio(address);},ensurePortfolio(address,options){analyticsCalls.portfolios.push(address);analyticsCalls.portfolioOptions.push(options);return Promise.resolve();},ensureWinRate(address,options){analyticsCalls.wins.push({address,options});return Promise.resolve();},setVisible(){}};}};
function sampleAnchor(address){return Date.parse((a.state.rows.find(r=>r.accountId===address)||published.traders.find(r=>r.accountId===address))?.windows['30D']?.asOf)||Date.now();}
function winFixture(address,winning=3,losing=1,breakeven=0){const now=new Date().toISOString(),end=new Date(sampleAnchor(address)).toISOString(),start=new Date(Date.parse(end)-3600000).toISOString(),eligible=winning+losing+breakeven;return {schemaVersion:1,methodVersion:'closing-fill-v1',generatedAt:now,source:{staleAfterMinutes:60},accounts:{[address]:{status:'ready',fetchedAt:now,lastAttemptAt:now,errorCode:null,win:{startAt:eligible?start:null,endAt:eligible?end:null,sourceSampleStartAt:eligible?start:null,sourceSampleEndAt:eligible?end:null,winning,losing,breakeven,eligibleCount:eligible,totalFills:eligible,receivedFills:eligible,duplicateCount:0,excludedCount:0,value:eligible?winning/eligible*100:null,unit:'percent',capped:false,historyComplete:false,method:'closing_fill_net_of_closing_fee',scope:'default_perp_dex',feeToken:'USDC',includesOpeningFees:false,includesFunding:false}}}};}
await test('only current qualified cards request portfolio; win rate never starts visitor-side成交 requests',()=>{a.state.analyticsClient=null;installQualified();assert.equal(analyticsCalls.targets.at(-1).length,12);assert.equal(analyticsCalls.portfolios.length,12);assert.equal(analyticsCalls.wins.length,0);a.state.page=2;a.render();assert.equal(analyticsCalls.targets.at(-1).length,12);assert.notEqual(analyticsCalls.targets.at(-1)[0],analyticsCalls.targets[0][0]);assert.equal(analyticsCalls.wins.length,0);});
await test('same-period raw perpetual PnL and equity render drawdown above 100 percent',()=>{
 installQualified();const r=a.state.analyticsViews.find(v=>v.kind==='card').r,end=sampleAnchor(r.accountId),start=end-86400000;
 const raw=[['perpMonth',{pnlHistory:[[start,0],[end,-24.9]],accountValueHistory:[[start,11],[end,11]]}]];
 const portfolio=normalizer.normalize.portfolio(raw,end),window=portfolio.windows['30D'];
 assert.equal(window.mdd.toFixed(2),'226.36');assert.equal(window.mddPairedSampleCount,2);
 analyticsOptions.onChange({address:r.accountId,portfolio:{...portfolio,status:'ready',fetchedAt:new Date().toISOString()},win:{status:'idle'}});
 const view=a.state.analyticsViews.find(v=>v.kind==='card'&&v.r.accountId===r.accountId),checked=a.publicPerformance(r,'30D');
 assert.match(content(view.metrics),/采样回撤.*226.36%/);assert.equal(checked.metricTimes.mdd.startAt,new Date(start).toISOString());
 assert.equal(checked.metricTimes.mdd.endAt,r.windows['30D'].asOf);assert.equal(checked.metricTimes.mdd.kind,'sample');
 assert.doesNotMatch(content(view.metrics),/计算|排队中/);assert.match(content(view.graph),/盈亏变化/);
 assert.match(view.graph.children[1].children[0].attrs['aria-label'],/终点 -24.9 USD/);assert.equal(analyticsCalls.wins.length,0);
});
await test('aligned missing period samples keep cards, detail and sorting blank despite older numeric caches',()=>{
 const r=a.state.analyticsViews.find(v=>v.kind==='card').r,at=r.windows['30D'].asOf,now=new Date().toISOString();
 a.state.winCache[r.accountId]=a.validateWinCache(winFixture(r.accountId)).accounts[r.accountId];
 const before=a.publicPerformance(r,'30D');assert.ok(before.mdd>100);assert.equal(before.winRate,75);
 a.setPeriodSamples(context.BooksPeriodMetrics.parseSamples({schemaVersion:1,generatedAt:now,accounts:{[r.accountId]:{'30D':{anchorAt:at,observedAt:now,mdd:null,win:null,curve:[]}}}}));
 try{
  a.openDetail(r,'30D');a.refreshAnalyticsViews(r.accountId);
  for(const view of a.state.analyticsViews.filter(v=>v.r.accountId===r.accountId)){
   const offset=view.kind==='detail'?1:0;assert.equal(view.metrics.children[offset+1].children[1].textContent,'—');
   assert.equal(view.metrics.children[offset+2].children[1].textContent,'—');assert.doesNotMatch(content(view.graph),/226.36|24.9/);
  }
  assert.equal(a.publicPerformance(r,'30D').mdd,null);assert.equal(a.publicPerformance(r,'30D').winRate,null);
  assert.equal(a.sortValue(r,'30D','mdd'),null);assert.equal(a.sortValue(r,'30D','winRate'),null);
 }finally{a.setPeriodSamples(null);a.refreshAnalyticsViews(r.accountId);}
});
await test('cached win rate appears from same-origin aggregate with no account request or manual button',async()=>{const r=a.state.analyticsViews.find(v=>v.kind==='card').r;remoteAnalytics=winFixture(r.accountId);a.state.winCacheGeneratedAt=null;await a.refreshWinCache();const view=a.state.analyticsViews.find(v=>v.kind==='card'&&v.r.accountId===r.accountId);assert.match(content(view.metrics),/75.00%/);assert.equal(view.winNote,undefined);assert.match(view.detailButton.attrs.title,/4 个平仓片段.*至.*（北京）/);assert.doesNotMatch(content(ids.leaders),/永续近期 4 片段/);assert.equal(analyticsCalls.wins.length,0);assert.doesNotMatch(content(ids.leaders),/排队中|计算/);});
await test('closing sample win uses the selected period and detail shows coverage and fetch times',()=>{const r=a.state.analyticsViews.find(v=>v.kind==='card').r;a.openDetail(r,'30D');const body=content(ids['detail-body']);assert.match(body,/片段胜率.*75.00%/);assert.match(body,/4 个所选窗口内永续平仓片段/);assert.match(body,/样本.*至.*采集/);assert.match(body,/仅片段样本，非完整账户胜率/);assert.match(body,/未扣除对应开仓手续费和资金费/);assert.equal(a.state.detail.windows['30D'].wins,null);assert.equal(a.state.analyticsViews.find(v=>v.kind==='detail').winButton,undefined);assert.equal(analyticsCalls.wins.length,0);});
await test('browser portfolio callbacks cannot replace the persisted win result',()=>{const r=a.state.detail,record=a.state.analytics[r.accountId];record.win={status:'ready',value:1};analyticsOptions.onChange(record);const view=a.state.analyticsViews.find(v=>v.kind==='detail');assert.equal(view.metrics.children[3].children[1].textContent,'75.00%');});
await test('cache read failure keeps the previous value, stale cache state and original metric time',async()=>{const address=a.state.detail.accountId,old=a.state.winCache[address].fetchedAt;analyticsFetchError=true;await a.refreshWinCache();analyticsFetchError=false;assert.equal(a.state.winCache[address].fetchedAt,old);assert.equal(a.winCacheIsStale(a.state.winCache[address]),true);const view=a.state.analyticsViews.find(v=>v.kind==='detail');assert.equal(view.metrics.children[3].children[1].textContent,'75.00%');assert.equal(a.publicPerformance(a.state.detail,'30D').metricTimes.winRate.observedAt,old);assert.equal(analyticsCalls.wins.length,0);});
await test('successful cache refresh clears a transient read failure and keeps old-result timestamps honest',async()=>{const address=a.state.detail.accountId;remoteAnalytics=winFixture(address);await a.refreshWinCache();assert.equal(a.state.winCacheReadFailed,false);assert.equal(a.winCacheIsStale(a.state.winCache[address]),false);});
await test('an empty successful sample is blank rather than zero; normal detail still has no win calculation',async()=>{const address=a.state.detail.accountId;remoteAnalytics=winFixture(address,0,0,0);await a.refreshWinCache();const view=a.state.analyticsViews.find(v=>v.kind==='detail');assert.equal(view.metrics.children[3].children[1].textContent,'—');assert.equal(view.winStatus.textContent,'所选周期暂无可核验的平仓片段');assert.equal(a.publicPerformance(a.state.detail,'30D').winRate,null);assert.equal(a.state.winCache[address].win.eligibleCount,0);assert.equal(view.winButton,undefined);});
await test('zero percent with real closing samples remains an actual zero',async()=>{const address=a.state.detail.accountId;remoteAnalytics=winFixture(address,0,2,0);await a.refreshWinCache();assert.equal(a.state.analyticsViews.find(v=>v.kind==='detail').metrics.children[3].children[1].textContent,'0.00%');});
await test('win cache age and source failure produce stale state independently',()=>{const entry={...a.state.winCache[a.state.detail.accountId],status:'ready'},t=Date.parse(entry.fetchedAt);a.state.winCacheReadFailed=false;assert.equal(a.winCacheIsStale(entry,t+3600000),false);assert.equal(a.winCacheIsStale(entry,t+3600001),true);assert.equal(a.winCacheIsStale({...entry,status:'stale'},t),true);});
await test('analytics fetch deduplicates overlapping refreshes',async()=>{const before=analyticsFetches;await Promise.all([a.refreshWinCache(),a.refreshWinCache(),a.refreshWinCache()]);assert.equal(analyticsFetches,before+1);});
const cacheAddress='0x'+'1'.repeat(40);
for(const [name,mutate]of [
 ['wrong schema',p=>p.schemaVersion=2],['wrong formula version',p=>p.methodVersion='other'],['invalid address',p=>{p.accounts.bad=p.accounts[cacheAddress];delete p.accounts[cacheAddress];}],['future file',p=>p.generatedAt='2099-01-01T00:00:00Z'],['missing result fetch time',p=>p.accounts[cacheAddress].fetchedAt=null],['false blank state',p=>p.accounts[cacheAddress].status='unavailable'],['unsafe metric type',p=>p.accounts[cacheAddress].win.value='75'],['incorrect ratio',p=>p.accounts[cacheAddress].win.value=99],['inconsistent counts',p=>p.accounts[cacheAddress].win.winning=1],['too many source fills',p=>p.accounts[cacheAddress].win.receivedFills=2001],['false cap',p=>p.accounts[cacheAddress].win.capped=true],['false full history',p=>p.accounts[cacheAddress].win.historyComplete=true],['incorrect scope',p=>p.accounts[cacheAddress].win.scope='all_markets'],['incorrect fee scope',p=>p.accounts[cacheAddress].win.includesOpeningFees=true],['future sample',p=>p.accounts[cacheAddress].win.endAt='2099-01-01T00:00:00Z'],['missing sample bound',p=>p.accounts[cacheAddress].win.startAt=null],['reversed sample',p=>p.accounts[cacheAddress].win.startAt=new Date(Date.now()+1000).toISOString()],['sample outside source bounds',p=>p.accounts[cacheAddress].win.sourceSampleStartAt=new Date().toISOString()]
])await test('reject aggregate '+name,()=>{const payload=winFixture(cacheAddress);mutate(payload);assert.throws(()=>a.validateWinCache(payload));});
await test('request start and response completion keep their distinct real timestamps',()=>{const payload=winFixture(cacheAddress),entry=payload.accounts[cacheAddress];entry.lastAttemptAt=new Date(Date.parse(entry.fetchedAt)-1000).toISOString();const result=a.validateWinCache(payload);assert.equal(result.accounts[cacheAddress].lastAttemptAt,entry.lastAttemptAt);entry.lastAttemptAt=new Date(Date.parse(entry.fetchedAt)+1000).toISOString();entry.status='stale';assert.equal(a.validateWinCache(payload).accounts[cacheAddress].lastAttemptAt,entry.lastAttemptAt);});
await test('a never-collected account validates as unavailable with null instead of guessed win',()=>{const payload=winFixture(cacheAddress);payload.accounts[cacheAddress]={status:'unavailable',fetchedAt:null,lastAttemptAt:payload.generatedAt,errorCode:'http_403',win:null};assert.equal(a.validateWinCache(payload).accounts[cacheAddress].win,null);});
await test('stale cached result survives an unavailable replacement without gaining a new fetched time',async()=>{const address=a.state.detail.accountId,old=a.state.winCache[address].fetchedAt;remoteAnalytics=winFixture(address);remoteAnalytics.accounts[address]={status:'unavailable',fetchedAt:null,lastAttemptAt:remoteAnalytics.generatedAt,errorCode:'http_403',win:null};await a.refreshWinCache();assert.equal(a.state.winCache[address].fetchedAt,old);assert.equal(a.state.winCache[address].win.value,0);assert.equal(a.state.winCache[address].status,'stale');});
await test('a malformed cache refresh cannot erase usable results',async()=>{const address=a.state.detail.accountId,previous=a.state.winCache[address];remoteAnalytics={schemaVersion:999};await a.refreshWinCache();assert.equal(a.state.winCache[address],previous);assert.equal(a.state.winCacheReadFailed,true);remoteAnalytics=winFixture(address);});
await test('unknown cached accounts cannot enter the qualified visible account list',async()=>{const before=a.state.rows.length;remoteAnalytics=winFixture(cacheAddress);await a.refreshWinCache();assert.equal(a.state.rows.length,before);assert.equal(a.state.rows.some(r=>r.accountId===cacheAddress),false);});
await test('a failed first collection retains its attempt without inventing metric or success time',()=>{const address=a.state.detail.accountId,attempt=new Date().toISOString();a.state.winCache[address]={status:'unavailable',fetchedAt:null,lastAttemptAt:attempt,errorCode:'http_403',win:null};a.refreshAnalyticsViews(address);const view=a.state.analyticsViews.find(v=>v.kind==='detail');assert.equal(view.metrics.children[3].children[1].textContent,'—');assert.equal(view.winStatus.textContent,'所选周期暂无可核验的平仓片段');assert.equal(a.state.winCache[address].lastAttemptAt,attempt);assert.equal(a.state.winCache[address].fetchedAt,null);assert.equal(a.publicPerformance(a.state.detail,'30D').metricTimes.winRate.value,null);});
await test('portfolio errors offer a deliberate force retry without faking an empty or zero curve',()=>{const r=a.state.detail,record=a.state.analytics[r.accountId];record.portfolio={status:'error',error:'source refused'};analyticsOptions.onChange(record);const view=a.state.analyticsViews.find(v=>v.kind==='detail');assert.equal(view.portfolioButton.hidden,false);assert.match(view.portfolioStatus.textContent,/所选周期暂无已核验的曲线采样.*采样回撤留空/);assert.equal(a.portfolioSection(r,'30D').status,'error');view.portfolioButton.click();assert.equal(analyticsCalls.portfolioOptions.at(-1).force,true);assert.match(content(view.graph),/—/);});
await test('nonpositive raw peak equity remains missing without inventing a drawdown',()=>{
 const r=a.state.detail,end=sampleAnchor(r.accountId),start=end-60000;
 const raw=[['perpMonth',{pnlHistory:[[start,0],[end,-10]],accountValueHistory:[[start,-1],[end,-1]]}]];
 const portfolio=normalizer.normalize.portfolio(raw,end),window=portfolio.windows['30D'];
 assert.equal(window.mdd,null);assert.equal(window.mddUnavailableReason,'non_positive_peak_equity');
 analyticsOptions.onChange({address:r.accountId,portfolio:{...portfolio,status:'ready',fetchedAt:new Date().toISOString()}});
 const view=a.state.analyticsViews.find(v=>v.kind==='detail'),mdd=view.metrics.children[2].children[1];
 assert.equal(mdd.textContent,'—');assert.match(view.portfolioStatus.textContent,/采样回撤留空/);
 assert.equal(a.publicPerformance(r,'30D').mdd,null);assert.equal(a.sortValue(r,'30D','mdd'),null);
 assert.doesNotMatch(content(view.metrics),/采样回撤 0.00%/);
});
await test('return and PnL show signed profit/loss colors while drawdown and win retain unsigned percentages',()=>{const w={roi:4.25,pnl:107916807.28,mdd:18.37,wins:3,closedTrades:10},m=a.metrics(w,'USD',true);assert.equal(m.children[0].children[1].textContent,'+4.25%');assert.equal(m.children[0].children[1].className,'positive');assert.equal(m.children[1].children[1].textContent,'+107,916,807.28');assert.equal(m.children[1].children[1].className,'positive');assert.equal(m.children[2].children[1].textContent,'18.37%');assert.equal(m.children[2].children[1].className,'negative');assert.equal(m.children[3].children[1].textContent,'30.00%');assert.equal(m.children[3].children[1].className,'');const negative=a.metrics({...w,roi:-2,pnl:-50345.5},'USD',true);assert.equal(negative.children[0].children[1].textContent,'-2.00%');assert.equal(negative.children[0].children[1].className,'negative');assert.equal(negative.children[1].children[1].textContent,'-50,345.5');assert.equal(negative.children[1].children[1].className,'negative');const zero=a.metrics({...w,roi:0,pnl:0},'USD',true);assert.equal(zero.children[0].children[1].textContent,'0.00%');assert.equal(zero.children[1].children[1].textContent,'0');const card=a.card({...row(1),windows:{'30D':{...row(1).windows['30D'],roi:4.25,pnl:107916807.28}}},'30D');assert.match(content(card),/\+4.25%/);assert.match(content(card),/\+1.08亿/);});
function waitForFeedRender() {
  const leaders=ids.leaders,setAttribute=leaders.setAttribute;
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>{
      leaders.setAttribute=setAttribute;
      reject(Error('Feed did not clear its busy state'));
    },5000);
    leaders.setAttribute=function(name,value){
      setAttribute.call(this,name,value);
      if(name!=='aria-busy'||value!=='false')return;
      clearTimeout(timeout);
      leaders.setAttribute=setAttribute;
      resolve();
    };
  });
}
function prepareWinSortRace() {
  a.state.winCache=Object.create(null);a.state.winCacheGeneratedAt=null;a.state.winCacheReadFailed=false;
  installQualified();ids.sort.value='winRate';a.state.page=1;a.render();
  const rows=a.state.rows.filter(r=>a.isPublicAccount(r)).sort((x,y)=>x.id.localeCompare(y.id)),low=rows[0],high=rows[1];
  const lowPayload=winFixture(low.accountId,1,9),highPayload=winFixture(high.accountId,9,1);
  remoteFeed=qualifiedPublished;remoteAnalytics={...highPayload,accounts:{...lowPayload.accounts,...highPayload.accounts}};
  assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,low.id);
  return {low,high};
}
await test('feed arriving first applies win-rate ordering when delayed aggregates arrive, without any userFills',async()=>{
  const {low,high}=prepareWinSortRace(),beforeTargets=analyticsCalls.targets.length,beforeWins=analyticsCalls.wins.length;
  let release;analyticsGate=new Promise(resolve=>{release=resolve;});feedGate=null;
  const rendered=waitForFeedRender(),pending=a.refresh(true);await rendered;
  assert.equal(a.state.loading,false);assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,low.id);
  release();await pending;analyticsGate=null;
  assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,high.id);
  assert.equal(analyticsCalls.wins.length,beforeWins);assert.equal(analyticsCalls.targets.length,beforeTargets+2);
  assert.doesNotMatch(ids['sort-hint'].textContent,/重新选择/);
});
await test('aggregate arriving first is used by the later feed render with no extra sorting render',async()=>{
  const {high}=prepareWinSortRace(),beforeTargets=analyticsCalls.targets.length;
  let release;feedGate=new Promise(resolve=>{release=resolve;});analyticsGate=null;
  const pending=a.refresh(true);await a.refreshWinCache();
  assert.equal(a.state.loading,true);assert.equal(a.state.winCache[high.accountId].win.value,90);
  release();await pending;feedGate=null;
  assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,high.id);
  assert.equal(analyticsCalls.targets.length,beforeTargets+1);assert.equal(analyticsCalls.wins.length,0);
});
await test('new generation with identical win values preserves card nodes, focused detail action, and order',async()=>{
  const cards=a.state.analyticsViews.filter(v=>v.kind==='card'),firstNode=ids.leaders.children[0],beforeTargets=analyticsCalls.targets.length;
  cards[0].detailButton.focus();const focused=document.activeElement;
  remoteAnalytics=structuredClone(remoteAnalytics);remoteAnalytics.generatedAt=new Date().toISOString();
  for(const entry of Object.values(remoteAnalytics.accounts)){entry.fetchedAt=remoteAnalytics.generatedAt;entry.lastAttemptAt=remoteAnalytics.generatedAt;}
  await a.refreshWinCache();
  assert.equal(ids.leaders.children[0],firstNode);assert.equal(document.activeElement,focused);assert.equal(analyticsCalls.targets.length,beforeTargets);
});
await test('changed win ordering preserves open detail, page and the same focused account action',async()=>{
  const cards=a.state.analyticsViews.filter(v=>v.kind==='card'),focusedAccount=cards[0].r;
  a.openDetail(focusedAccount,'30D');const detailNode=ids['detail-body'].children[0],oldPage=a.state.page;
  cards[0].detailButton.focus();const lower=winFixture(focusedAccount.accountId,0,10),other=cards[1].r,upper=winFixture(other.accountId,10,0);
  remoteAnalytics={...upper,accounts:{...lower.accounts,...upper.accounts}};await a.refreshWinCache();
  assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,other.id);
  assert.equal(ids.detail.open,true);assert.equal(a.state.detail.id,focusedAccount.id);assert.equal(ids['detail-body'].children[0],detailNode);assert.equal(a.state.page,oldPage);
  assert.equal(document.activeElement,a.state.analyticsViews.find(v=>v.kind==='card'&&v.r.id===focusedAccount.id).detailButton);
});
function portfolioFixture(address,scale=1,days=400) {
  const now=sampleAnchor(address),offsets=[days,...[360,180,90,60,30,7,0].filter(d=>d<days)],points=offsets.map((d,i)=>[now-d*86400000,(i%3===1?i-2:i)*100*scale]),equity=points.map(([t])=>[t,1000]);
  const raw=[['perpWeek',{pnlHistory:points.filter(p=>p[0]>=now-7*86400000),accountValueHistory:equity.filter(p=>p[0]>=now-7*86400000)}],['perpMonth',{pnlHistory:points.filter(p=>p[0]>=now-30*86400000),accountValueHistory:equity.filter(p=>p[0]>=now-30*86400000)}],['perpAllTime',{pnlHistory:points,accountValueHistory:equity}]];
  const at=new Date().toISOString();return {schemaVersion:1,methodVersion:'portfolio-periods-v2',generatedAt:at,accounts:{[address]:{status:'ready',fetchedAt:at,lastAttemptAt:at,errorCode:null,portfolio:normalizer.normalize.portfolio(raw,now)}}};
}
function roiPortfolioFixture(address,scale=1,now=Date.now()-100) {
  const points=[400,365,180,90,30,7,0].map((days,i)=>[now-days*86400000,i*100*scale]),equity=points.map(([t,pnl])=>[t,1000+pnl]);
  const raw=[['perpWeek',{pnlHistory:points.filter(p=>p[0]>=now-7*86400000),accountValueHistory:equity.filter(p=>p[0]>=now-7*86400000)}],['perpMonth',{pnlHistory:points.filter(p=>p[0]>=now-30*86400000),accountValueHistory:equity.filter(p=>p[0]>=now-30*86400000)}],['perpAllTime',{pnlHistory:points,accountValueHistory:equity}]],at=new Date(now).toISOString();
  const portfolio=normalizer.normalize.portfolio(raw,now),calculated=require('../trader/period-roi.js').calculate(raw,{rows:[],queryStartAt:now-365*86400000,queryEndAt:now,fetchedAt:at,pageCount:1,exhausted:true},address,now);
  for(const p of ['90D','180D','365D'])Object.assign(portfolio.windows[p],calculated[p]);
  return {schemaVersion:1,methodVersion:'portfolio-periods-v2',generatedAt:at,accounts:{[address]:{status:'ready',fetchedAt:at,lastAttemptAt:at,errorCode:null,portfolio}}};
}
await test('verified long ROI is shared by cards, details and sorting while native source returns stay intact',()=>{const r=installQualified(),p=roiPortfolioFixture(r.accountId);a.state.analytics={};a.state.portfolioCache=a.validatePortfolioCache(p).accounts;for(const period of ['90D','180D','365D']){const expected=p.accounts[r.accountId].portfolio.windows[period],w=a.performanceWindow(r,period);assert.equal(w.roi,null);assert.equal(w.roiUnavailableReason,'history_unverified');assert.equal(expected.roiEvidence.historyComplete,false);a.card(r,period);const v=a.state.analyticsViews.at(-1);assert.equal(v.roi.textContent,'—');assert.equal(a.sortValue(r,period,'roi'),null);a.openDetail(r,period);assert.match(content(ids['detail-body']),/自算收益率/);assert.doesNotMatch(content(ids['detail-body']),/缺少可核验的出入金调整资金基准/);}for(const period of ['7D','30D','ALL'])assert.equal(a.performanceWindow(r,period).roi,r.windows[period].roi);});
await test('newer foreground curves without ledger proof retain the old ROI window as a whole',()=>{const r=installQualified(),old=roiPortfolioFixture(r.accountId,1,Date.now()-2*3600000),entry=a.validatePortfolioCache(old).accounts[r.accountId],newer=portfolioFixture(r.accountId,10).accounts[r.accountId];a.state.portfolioCache={[r.accountId]:entry};a.state.analytics[r.accountId]={portfolio:{...newer.portfolio,status:'ready',fetchedAt:newer.fetchedAt}};for(const period of ['90D','180D','365D']){const w=a.performanceWindow(r,period),expected=entry.portfolio.windows[period];assert.equal(w.roi,null);assert.equal(w.pnl,expected.pnl);assert.equal(w.endAt,expected.endAt);assert.equal(w.roiUnavailableReason,'history_unverified');assert.equal(a.portfolioSection(r,period).fetchedAt,entry.fetchedAt);assert.equal(a.portfolioSection(r,period).windows[period].points.at(-1).value,expected.pnl);assert.match(a.performanceRange(r,period),/旧采样/);}assert.equal(a.portfolioSection(r,'30D').fetchedAt,newer.fetchedAt);});
await test('ROI evidence cannot be removed, moved to another account or detached from its window',()=>{for(const mutate of [w=>delete w.roiEvidence,w=>w.roiEvidence.accountId='0x'+'f'.repeat(40),w=>w.roiEvidence.capitalBase++,w=>w.roiEvidence.startAt=w.endAt,w=>w.roiEvidence.historyComplete=true]){const p=roiPortfolioFixture(cacheAddress);mutate(p.accounts[cacheAddress].portfolio.windows['90D']);assert.throws(()=>a.validatePortfolioCache(p));}});
await test('ledger evidence is bound to its portfolio collection time with at most five seconds clock skew',()=>{const p=roiPortfolioFixture(cacheAddress),e=p.accounts[cacheAddress],w=e.portfolio.windows['90D'];w.roiEvidence.ledgerFetchedAt=new Date(Date.parse(e.fetchedAt)+5000).toISOString();assert.doesNotThrow(()=>a.validatePortfolioCache(p));w.roiEvidence.ledgerFetchedAt=new Date(Date.parse(e.fetchedAt)+5001).toISOString();assert.throws(()=>a.validatePortfolioCache(p));const r=installQualified(),live=roiPortfolioFixture(r.accountId);live.accounts[r.accountId].portfolio.windows['90D'].roiEvidence.ledgerFetchedAt=new Date(Date.parse(live.accounts[r.accountId].fetchedAt)+6000).toISOString();a.state.portfolioCache={};a.state.analytics[r.accountId]={portfolio:{...live.accounts[r.accountId].portfolio,status:'ready',fetchedAt:live.accounts[r.accountId].fetchedAt}};assert.equal(a.performanceWindow(r,'90D'),null);});
await test('portfolio cache accepts real normalizer output for all six windows',()=>{const payload=portfolioFixture(cacheAddress),valid=a.validatePortfolioCache(payload);assert.deepEqual(Object.keys(valid.accounts[cacheAddress].portfolio.windows).sort(),['180D','30D','365D','7D','90D','ALL']);});
await test('manual long-window records retain their supplied return in detail metrics',()=>{const r={...row(1),_local:true},w=r.windows['30D'];const result=a.metrics(w,'USDT',true,r,'90D');assert.equal(result.children[0].children[0].textContent,'收益率');assert.equal(result.children[0].children[1].textContent,'+1.00%');});
await test('long periods without a performance anchor cannot borrow independent cached wins',()=>{
 const r=installQualified();a.state.portfolioCache={};a.state.analytics={};a.state.winCache=a.validateWinCache(winFixture(r.accountId)).accounts;
 for(const period of ['90D','180D','365D']){
  assert.equal(r.windows[period],undefined);assert.equal(a.publicPerformance(r,period),null);
  const card=a.card(r,period),view=a.state.analyticsViews.at(-1);
  assert.equal(view.metrics.children[2].children[1].textContent,'—');assert.match(card.className,/compact-history/);
  assert.equal(a.sortValue(r,period,'winRate'),null);assert.doesNotMatch(content(card),/75.00%/);
 }
 assert.equal(a.state.winCache[r.accountId].win.value,75);
});
await test('all period headlines stay return percentages and derived missing return never duplicates monetary profit',async()=>{const r=installQualified(),nativeReturn=r.windows['30D'].roi,nativePnl=r.windows['30D'].pnl;a.state.portfolioCache={};a.state.portfolioCacheGeneratedAt=null;remotePortfolios=portfolioFixture(r.accountId);await a.refreshPortfolioCache();for(const period of ['90D','180D','365D']){const w=remotePortfolios.accounts[r.accountId].portfolio.windows[period],card=a.card(r,period),view=a.state.analyticsViews.at(-1);assert.equal(a.performanceWindow(r,period).pnl,w.pnl);assert.equal(a.performanceWindow(r,period).roi,null);assert.match(view.roiLabel.textContent,/收益率 · 暂缺/);assert.equal(view.roi.textContent,'—');assert.match(view.roi.attrs.title,/尚无可核验的资金流水和资金基准/);assert.ok(content(view.metrics).includes(String(a.performanceWindow(r,period).pnl)));assert.equal(view.winNote,undefined);assert.match(view.detailButton.attrs.title,/4 个平仓片段.*至/);assert.equal(a.publicPerformance(r,period).metricTimes.winRate.endAt,a.state.winCache[r.accountId].win.endAt);assert.match(content(view.metrics),/采样回撤/);assert.equal(view.metrics.children[1].children[1].textContent,w.mdd.toFixed(2)+'%');assert.equal(view.rangeNote.hidden,true);assert.match(a.performanceRange(r,period),/实际区间.*覆盖/);assert.doesNotMatch(card.className,/compact-history/);assert.ok(view.graph.children[1].children[0].attrs['aria-label'].includes('USD'));}assert.equal(a.performanceWindow(r,'30D').roi,nativeReturn);assert.equal(a.performanceWindow(r,'30D').pnl,nativePnl);});
await test('native week and month retain the source percentage while long-window detail shows return unavailable',()=>{const r=a.state.rows.find(a.isPublicAccount);for(const period of ['7D','30D']){a.card(r,period);const view=a.state.analyticsViews.at(-1),roi=r.windows[period].roi;assert.equal(view.roi.textContent,(roi>0?'+':'')+roi.toFixed(2)+'%');assert.doesNotMatch(view.roiLabel.textContent,/暂缺/);}a.openDetail(r,'180D');const view=a.state.analyticsViews.find(v=>v.kind==='detail');assert.equal(view.metrics.children[0].children[0].textContent,'收益率');assert.equal(view.metrics.children[0].children[1].textContent,'—');assert.match(content(ids['detail-body']),/半年 表现.*覆盖 180 天/);assert.equal(Date.parse(a.publicPerformance(r,'180D').periodRange.endAt)-Date.parse(a.publicPerformance(r,'180D').periodRange.startAt),180*86400000);});
await test('source lifetime is labeled as source cumulative with actual available date range',()=>{const r=a.state.rows.find(a.isPublicAccount),card=a.card(r,'ALL'),view=a.state.analyticsViews.at(-1);assert.match(content(card),/来源累计/);assert.match(a.performanceRange(r,'ALL'),/来源覆盖/);assert.match(view.rangeNote.textContent,/截至/);assert.doesNotMatch(content(card),/完整账户历史/);});
await test('Hyperliquid preserves an explicit cumulative selection while verified history arrives',()=>{
 const r=a.state.rows.find(a.isPublicAccount),previousURL=location.href,previousPortfolioCache=a.state.portfolioCache,previousAnalytics=a.state.analytics;
 try{
   location.href='https://example.com/trader/?account='+r.accountId+'&detailExchange=Hyperliquid&detailPeriod=ALL';
   a.state.analytics={};a.state.portfolioCache={};a.openDetail(r,'ALL');
   assert.equal(a.state.window,'ALL');
   assert.match(ids['public-detail-context'].textContent,/来源累计/);
   assert.doesNotMatch(ids['public-detail-context'].textContent,/来源未提供累计业绩/);
   assert.equal(a.performanceWindow(r,'ALL').roi,r.windows.ALL.roi);
   const waiting={...r,windows:{'30D':r.windows['30D']}};
   a.openDetail(waiting,'ALL');
   assert.equal(a.state.window,'ALL');
   assert.equal(new URL(location.href).searchParams.get('detailPeriod'),'ALL');
   assert.equal(a.publicPerformance(waiting,'ALL'),null);
   a.state.portfolioCache=a.validatePortfolioCache(portfolioFixture(r.accountId)).accounts;
   a.renderDetail();
   assert.equal(a.state.window,'ALL');
   assert.equal(new URL(location.href).searchParams.get('detailPeriod'),'ALL');
   assert.doesNotMatch(ids['public-detail-context'].textContent,/来源未提供累计业绩/);
 }finally{
   location.href=previousURL;a.state.analytics=previousAnalytics;a.state.portfolioCache=previousPortfolioCache;
 }
});
await test('short source histories disclose insufficient coverage rather than inventing a full year',async()=>{const r=a.state.rows.find(a.isPublicAccount);remotePortfolios=portfolioFixture(r.accountId,1,20);await a.refreshPortfolioCache();a.card(r,'365D');const view=a.state.analyticsViews.at(-1);assert.match(a.performanceRange(r,'365D'),/覆盖 20 天 · 历史不足/);assert.equal(view.roi.textContent,'—');assert.equal(a.performanceWindow(r,'365D').roi,null);});
await test('one source sample retains null interval profit and drawdown with a compact card',async()=>{const r=a.state.rows.find(a.isPublicAccount),at=new Date().toISOString(),raw=[['perpAllTime',{pnlHistory:[[Date.parse(at),123]],accountValueHistory:[[Date.parse(at),1000]]}]];remotePortfolios={schemaVersion:1,methodVersion:'portfolio-periods-v2',generatedAt:at,accounts:{[r.accountId]:{status:'ready',fetchedAt:at,lastAttemptAt:at,errorCode:null,portfolio:normalizer.normalize.portfolio(raw)}}};await a.refreshPortfolioCache();const card=a.card(r,'90D'),view=a.state.analyticsViews.at(-1);assert.equal(a.performanceWindow(r,'90D').pnl,null);assert.equal(view.roi.textContent,'—');assert.match(card.className,/compact-history/);assert.doesNotMatch(content(view.metrics),/最大回撤 0.00%/);});
await test('empty all-time source windows validate without turning missing profit into zero',()=>{const p=portfolioFixture(cacheAddress),entry=p.accounts[cacheAddress];entry.portfolio=normalizer.normalize.portfolio([['perpAllTime',{pnlHistory:[],accountValueHistory:[]}]]);const valid=a.validatePortfolioCache(p);assert.equal(valid.accounts[cacheAddress].portfolio.windows['180D'].pnl,null);});
await test('missing perpetual source windows cannot replace a valid cache but explicit empty history remains supported',()=>{const r=installQualified(),payload=portfolioFixture(r.accountId),entry=payload.accounts[r.accountId];a.state.portfolioCache={[r.accountId]:entry};const invalid=structuredClone(payload);invalid.accounts[r.accountId].portfolio={windows:{}};assert.throws(()=>a.validatePortfolioCache(invalid));assert.equal(Object.keys(a.validatePortfolioCache({...payload,accounts:{}}).accounts).length,0);a.state.analytics[r.accountId]={portfolio:{status:'ready',fetchedAt:new Date(Date.parse(entry.fetchedAt)+1).toISOString(),windows:{}}};assert.equal(a.performanceWindow(r,'180D').pnl,entry.portfolio.windows['180D'].pnl);});
await test('portfolio cache failure preserves its last-good aggregate and marks older source sampling',async()=>{const r=a.state.rows.find(a.isPublicAccount);remotePortfolios=portfolioFixture(r.accountId);await a.refreshPortfolioCache();const old=a.state.portfolioCache[r.accountId].fetchedAt;portfolioFetchError=true;await a.refreshPortfolioCache();portfolioFetchError=false;assert.equal(a.state.portfolioCache[r.accountId].fetchedAt,old);assert.equal(a.portfolioSection(r).stale,true);assert.match(a.performanceRange(r,'90D'),/旧采样/);});
for(const [name,mutate]of [['wrong version',p=>p.methodVersion='v0'],['old all-account version',p=>p.methodVersion='portfolio-periods-v1'],['old all-account scope',p=>p.accounts[cacheAddress].portfolio.windows['30D'].scope='all_account'],['old all-account source window',p=>p.accounts[cacheAddress].portfolio.windows['30D'].sourcePeriod='month'],['invented long ROI',p=>p.accounts[cacheAddress].portfolio.windows['90D'].roi=5],['outside cutoff',p=>p.accounts[cacheAddress].portfolio.windows['90D'].requestedStartAt=p.accounts[cacheAddress].portfolio.windows['90D'].endAt],['fake coverage',p=>p.accounts[cacheAddress].portfolio.windows['90D'].coverageDays=365],['nonpaired numeric drawdown',p=>p.accounts[cacheAddress].portfolio.windows['90D'].mddPairedSampleCount=0],['bad native source count',p=>p.accounts[cacheAddress].portfolio.windows.ALL.sourceSampleCount++],['fake cumulative native source',p=>p.accounts[cacheAddress].portfolio.windows.ALL.sourceHistoryStartAt=p.accounts[cacheAddress].portfolio.windows.ALL.endAt],['false drawdown method',p=>p.accounts[cacheAddress].portfolio.windows['90D'].mddMethod='strategy_nav'],['wrong derived flag',p=>p.accounts[cacheAddress].portfolio.windows['90D'].derived=false],['invented sample endpoints',p=>p.accounts[cacheAddress].portfolio.windows['90D'].points[0].value=1]])await test('reject portfolio aggregate '+name,()=>{const payload=portfolioFixture(cacheAddress);mutate(payload);assert.throws(()=>a.validatePortfolioCache(payload));});
await test('late portfolio cache applies selected long-period profit ordering without win requests',async()=>{a.state.portfolioCache={};a.state.portfolioCacheGeneratedAt=null;a.state.analytics={};installQualified();ids.period.value='90D';ids.sort.value='pnl';a.render();const ordered=a.state.rows.filter(a.isPublicAccount).sort((x,y)=>x.id.localeCompare(y.id)),low=ordered[0],high=ordered[1],lowP=portfolioFixture(low.accountId,1),highP=portfolioFixture(high.accountId,10);remotePortfolios={...highP,accounts:{...lowP.accounts,...highP.accounts}};assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,low.id);await a.refreshPortfolioCache();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,high.id);assert.equal(analyticsCalls.wins.length,0);});
await test('incomplete capital history remains visible without entering the ROI ranking',async()=>{a.state.portfolioCache={};a.state.portfolioCacheGeneratedAt=null;a.state.analytics={};installQualified();ids.period.value='90D';ids.sort.value='roi';a.render();const ordered=a.state.rows.filter(a.isPublicAccount).sort((x,y)=>x.id.localeCompare(y.id)),low=ordered[0],high=ordered[1],lowP=roiPortfolioFixture(low.accountId,1),highP=roiPortfolioFixture(high.accountId,10);remotePortfolios={...highP,accounts:{...lowP.accounts,...highP.accounts}};assert.ok(a.state.analyticsViews.some(v=>v.kind==='card'));assert.match(content(ids.leaders),/收益率 · 暂缺/);await a.refreshPortfolioCache();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(a.sortValue(high,'90D','roi'),null);assert.equal(a.sortValue(low,'90D','roi'),null);assert.ok(a.state.analyticsViews.some(v=>v.kind==='card'));assert.match(content(ids.leaders),/收益率 · 暂缺/);assert.equal(analyticsCalls.wins.length,0);});
await test('late portfolio cache and foreground updates reorder both native and derived sampled drawdown',async()=>{for(const period of ['30D','180D']){a.state.portfolioCache={};a.state.portfolioCacheGeneratedAt=null;a.state.analytics={};installQualified();ids.period.value=period;ids.sort.value='mdd';a.render();const ordered=a.state.rows.filter(a.isPublicAccount).sort((x,y)=>x.id.localeCompare(y.id)),first=ordered[0],second=ordered[1],one=portfolioFixture(first.accountId,10),two=portfolioFixture(second.accountId,1);remotePortfolios={...two,accounts:{...one.accounts,...two.accounts}};assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,first.id);await a.refreshPortfolioCache();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,second.id);assert.ok(a.sortValue(second,period,'mdd')<a.sortValue(first,period,'mdd'));assert.match(ids['sort-hint'].textContent,/按各平台来源回撤排序/);const priorCard=a.state.analyticsViews.find(v=>v.kind==='card').cardRoot;remotePortfolios.generatedAt=new Date(Date.parse(remotePortfolios.generatedAt)+1).toISOString();await a.refreshPortfolioCache();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').cardRoot,priorCard);const lower=portfolioFixture(first.accountId,0.1).accounts[first.accountId];analyticsOptions.onChange({address:first.accountId,portfolio:{...lower.portfolio,status:'ready',fetchedAt:lower.fetchedAt}});await new Promise(resolve=>setTimeout(resolve,10));assert.equal(a.state.analyticsViews.find(v=>v.kind==='card').r.id,first.id);}assert.equal(analyticsCalls.wins.length,0);});
await test('all public windows use verified perpetual sampled drawdown while manual MDD remains unchanged',()=>{const r=installQualified();a.state.analytics={};a.state.portfolioCache=a.validatePortfolioCache(portfolioFixture(r.accountId,100)).accounts;for(const period of ['7D','30D','90D','180D','365D','ALL']){const window=a.state.portfolioCache[r.accountId].portfolio.windows[period],result=a.metrics(a.performanceWindow(r,period),'USD',false,r,period),mdd=result.children[1];assert.equal(mdd.children[0].textContent,'采样回撤');assert.equal(mdd.children[1].textContent,window.mdd.toFixed(2)+'%');assert.equal(mdd.children[1].attrs.title,'采样回撤 · '+window.mdd.toFixed(2)+'%');assert.equal(a.publicPerformance(r,period).metricTimes.mdd.kind,'sample');assert.equal(a.sortValue(r,period,'mdd'),window.mdd);}assert.ok(a.sortValue(r,'180D','mdd')>100);const manual=a.metrics({pnl:1,mdd:19.15,wins:1,closedTrades:2},'USD');assert.equal(manual.children[1].children[0].textContent,'最大回撤');assert.equal(manual.children[1].children[1].textContent,'19.15%');});
await test('old all-account and unverified foreground ratios cannot enter public metrics or sorting',()=>{const r=installQualified();a.state.portfolioCache={};const valid=portfolioFixture(r.accountId).accounts[r.accountId];for(const mutate of [w=>w.scope='all_account',w=>w.sourcePeriod='allTime',w=>w.mddMethod='strategy_nav',w=>w.mddPairedSampleCount=0]){const portfolio=structuredClone(valid.portfolio);mutate(portfolio.windows['180D']);a.state.analytics[r.accountId]={portfolio:{...portfolio,status:'ready',fetchedAt:valid.fetchedAt}};assert.equal(a.sortValue(r,'180D','mdd'),null);assert.equal(a.metrics(a.performanceWindow(r,'180D'),'USD',false,r,'180D').children[1].children[1].textContent,'—');}});
await test('a newer wrong-scope foreground result cannot overwrite verified perp curves or interval profit',()=>{const r=installQualified(),entry=portfolioFixture(r.accountId).accounts[r.accountId];a.state.portfolioCache={[r.accountId]:entry};const wrong=structuredClone(entry.portfolio);wrong.windows['180D'].scope='all_account';wrong.windows['180D'].pnl=999999;a.state.analytics[r.accountId]={portfolio:{...wrong,status:'ready',fetchedAt:new Date(Date.parse(entry.fetchedAt)+1).toISOString()}};assert.equal(a.performanceWindow(r,'180D').pnl,entry.portfolio.windows['180D'].pnl);assert.equal(a.sortValue(r,'180D','mdd'),entry.portfolio.windows['180D'].mdd);a.state.portfolioCache={};assert.equal(a.performanceWindow(r,'180D'),null);assert.equal(a.portfolioSection(r).status,'error');const card=a.card(r,'180D');assert.doesNotMatch(content(card),/999,999/);assert.match(card.className,/compact-history/);});
await test('capped selected-period samples preserve source exclusions and fee scope',()=>{
 const r=installQualified(),p=winFixture(r.accountId,931,0,0),entry=p.accounts[r.accountId],w=entry.win;
 w.totalFills=2000;w.receivedFills=2000;w.excludedCount=1069;w.capped=true;
 a.state.analytics={};a.state.portfolioCache=a.validatePortfolioCache(portfolioFixture(r.accountId)).accounts;
 a.state.winCache=a.validateWinCache(p).accounts;a.openDetail(r,'180D');
 const view=a.state.analyticsViews.find(v=>v.kind==='detail'),amount=view.metrics.children[3].children[1],cached=a.state.winCache[r.accountId].win;
 assert.equal(view.metrics.children[3].children[0].textContent,'片段胜率');assert.equal(amount.textContent,'100.00%');
 assert.match(view.winStatus.textContent,/931 个所选窗口内永续平仓片段/);assert.match(view.winStatus.textContent,/来源返回上限可能截断更早历史/);
 assert.equal(cached.receivedFills,2000);assert.equal(cached.excludedCount,1069);assert.equal(cached.capped,true);
 assert.equal(cached.includesOpeningFees,false);assert.equal(cached.includesFunding,false);
 assert.equal(a.publicPerformance(r,'180D').metricTimes.winRate.endAt,w.endAt);
});
await test('a capped source sample without qualifying closes stays blank and retains its receipt',()=>{
 const r=installQualified(),p=winFixture(r.accountId,0,0,0),entry=p.accounts[r.accountId],w=entry.win;
 Object.assign(w,{totalFills:2000,receivedFills:2000,excludedCount:2000,capped:true,sourceSampleStartAt:new Date(sampleAnchor(r.accountId)-3600000).toISOString(),sourceSampleEndAt:new Date(sampleAnchor(r.accountId)).toISOString()});
 a.state.winCache=a.validateWinCache(p).accounts;const card=a.card(r,'30D'),view=a.state.analyticsViews.at(-1);
 assert.equal(view.metrics.children[2].children[1].textContent,'—');assert.equal(view.winNote,undefined);
 assert.match(view.detailButton.attrs['aria-label'],/所选周期暂无可核验的平仓片段/);
 assert.equal(a.state.winCache[r.accountId].win.receivedFills,2000);assert.equal(a.state.winCache[r.accountId].win.excludedCount,2000);
 assert.equal(a.state.winCache[r.accountId].win.capped,true);assert.doesNotMatch(content(card),/100.00%/);
 a.openDetail(r,'30D');const detail=a.state.analyticsViews.find(v=>v.kind==='detail');
 assert.equal(detail.metrics.children[3].children[1].textContent,'—');assert.equal(detail.winStatus.textContent,'所选周期暂无可核验的平仓片段');
 assert.equal(a.sortValue(r,'30D','winRate'),null);
});
function resetPublicMemory() {
  Object.assign(a.state,{source:null,publicRows:[],rows:[],status:'unavailable',feedText:null,lastReadFailed:false,positionExclusions:{},winCache:{},winCacheGeneratedAt:null,winCacheReadFailed:false,portfolioCacheAttempted:false,analyticsViews:[],detail:null});
  a.publicSnapshots.feed=null;a.publicSnapshots.win=null;ids.detail.open=false;
}
function savedSnapshots({at=Date.now()-1000}={}) {
  const feed=qualify(published,at),win=winFixture(feed.traders[0].accountId);
  saved.set(a.publicCacheKeys.feed,JSON.stringify({cacheVersion:1,payload:feed,readFailed:false,positionExclusions:{}}));
  saved.set(a.publicCacheKeys.win,JSON.stringify({cacheVersion:1,payload:win,readFailed:false}));
  return {feed,win,address:feed.traders[0].accountId};
}
await test('reload hydrates validated public cards and win immediately without any network or per-account fallback',()=>{
  resetPublicMemory();const p=savedSnapshots(),calls=[fetches,analyticsFetches,portfolioFetches,analyticsCalls.portfolios.length,analyticsCalls.wins.length];filters();
  assert.equal(a.hydratePublicSnapshots(),true);ids.sort.value='winRate';a.render();a.renderSource();
  const view=a.state.analyticsViews.find(v=>v.kind==='card'&&v.r.accountId===p.address);assert.ok(view);assert.match(content(view.metrics),/75.00%/);
  assert.equal(ids['source-summary'].hidden,false);assert.match(ids['source-timing'].textContent,/采集于/);assert.doesNotMatch(ids.status.textContent,/正在读取|正在检查/);
  assert.equal(a.state.winCache[p.address].fetchedAt,p.win.accounts[p.address].fetchedAt);assert.equal(a.state.publicRows[0].positionCheck.checkedAt,p.feed.traders[0].positionCheck.checkedAt);
  assert.deepEqual([fetches,analyticsFetches,portfolioFetches,analyticsCalls.portfolios.length,analyticsCalls.wins.length],calls);
});
await test('browser cache never renews expired holdings and keeps expired distinct from empty',()=>{
  resetPublicMemory();const p=savedSnapshots({at:Date.now()-3600001});a.hydratePublicSnapshots();a.render();assert.equal(a.eligiblePublicRows().length,0);
  assert.equal(a.positionStatus(),'stale');assert.match(a.statusText(),/过期/);assert.doesNotMatch(a.statusText(),/当前均为空仓/);
  assert.equal(a.state.publicRows[0].positionCheck.checkedAt,p.feed.traders[0].positionCheck.checkedAt);
});
await test('a live empty-position exclusion persists through reload and only a later real check requalifies',()=>{
  resetPublicMemory();const p=savedSnapshots({at:Date.now()-10000});a.hydratePublicSnapshots();const r=a.state.publicRows[0],checked=Date.now()-1000;
  a.observeEmptyPositions(r,{status:'ready',rows:[],fetchedAt:checked,sourceTime:checked-500});assert.equal(a.qualifiedPosition(r),false);
  resetPublicMemory();a.hydratePublicSnapshots();const restored=a.state.publicRows[0];assert.equal(a.qualifiedPosition(restored),false);assert.equal(a.positionSummary().excluded,1);
  assert.equal(a.state.positionExclusions[p.address],checked);
  restored.positionCheck={...restored.positionCheck,checkedAt:new Date(checked+1).toISOString(),sourceTime:new Date(checked).toISOString()};assert.equal(a.qualifiedPosition(restored),true);
});
await test('older win samples retain original coverage, fee scope and stale state after hydration',()=>{
  resetPublicMemory();const p=savedSnapshots(),entry=p.win.accounts[p.address],old=new Date(Date.now()-7200000).toISOString();
  entry.fetchedAt=entry.lastAttemptAt=p.win.generatedAt=old;for(const k of ['startAt','endAt','sourceSampleStartAt','sourceSampleEndAt'])entry.win[k]=old;
  saved.set(a.publicCacheKeys.win,JSON.stringify({cacheVersion:1,payload:p.win,readFailed:false}));a.hydratePublicSnapshots();
  assert.equal(a.winCacheIsStale(a.state.winCache[p.address]),true);assert.equal(a.state.winCache[p.address].win.historyComplete,false);assert.equal(a.state.winCache[p.address].win.includesOpeningFees,false);assert.equal(a.state.winCache[p.address].win.includesFunding,false);assert.equal(a.state.winCache[p.address].win.startAt,old);
});
await test('rotating candidates cannot overflow persisted exclusions or resurrect an empty current account',()=>{
  resetPublicMemory();const p=savedSnapshots({at:Date.now()-10000});a.hydratePublicSnapshots();const checked=Date.now()-1000;
  for(let i=0;i<205;i++)a.state.positionExclusions['0x'+(100000+i).toString(16).padStart(40,'0')]=checked;
  a.observeEmptyPositions(a.state.publicRows[0],{status:'ready',rows:[],fetchedAt:checked,sourceTime:checked-500});
  assert.equal(Object.keys(a.state.positionExclusions).length,206);const persisted=JSON.parse(saved.get(a.publicCacheKeys.feed));assert.deepEqual(Object.keys(persisted.positionExclusions),[p.address]);
  resetPublicMemory();assert.equal(a.hydratePublicSnapshots(),true);assert.equal(a.qualifiedPosition(a.state.publicRows[0]),false);
});
await test('future analytics and invalid exclusion timestamps cannot become a usable browser snapshot',()=>{
  resetPublicMemory();const p=savedSnapshots();p.win.generatedAt='2099-01-01T00:00:00Z';saved.set(a.publicCacheKeys.win,JSON.stringify({cacheVersion:1,payload:p.win,readFailed:false}));
  const f=JSON.parse(saved.get(a.publicCacheKeys.feed));f.positionExclusions[p.address]=Date.now()+60000;saved.set(a.publicCacheKeys.feed,JSON.stringify(f));
  assert.equal(a.hydratePublicSnapshots(),false);assert.equal(Object.keys(a.state.winCache).length,0);
});
for(const [name,corrupt]of [
  ['malformed JSON',()=>'{'],['unknown cache version',v=>JSON.stringify({...JSON.parse(v),cacheVersion:2})],['oversized cache',()=> 'x'.repeat(2097153)],
  ['unknown payload schema',v=>{const p=JSON.parse(v);p.payload.schemaVersion=99;return JSON.stringify(p);}],
])await test('invalid '+name+' cannot prevent normal network revalidation',async()=>{
  resetPublicMemory();const p=savedSnapshots();for(const key of [a.publicCacheKeys.feed,a.publicCacheKeys.win])saved.set(key,corrupt(saved.get(key)));
  assert.equal(a.hydratePublicSnapshots(),false);assert.equal(Object.keys(a.state.winCache).length,0);const before=fetches;remoteFeed=p.feed;remoteAnalytics=p.win;
  await a.refresh(true);assert.equal(fetches,before+1);assert.equal(a.eligiblePublicRows().length,p.feed.traders.length);assert.equal(a.state.winCache[p.address].win.value,75);
});
await test('disabled storage reads and quota failures never block the network or usable in-memory results',async()=>{
  resetPublicMemory();const p=savedSnapshots(),getItem=localStorage.getItem;localStorage.getItem=()=>{throw Error('DENIED');};assert.equal(a.hydratePublicSnapshots(),false);localStorage.getItem=getItem;
  const prior=saved.get(a.publicCacheKeys.feed),before=fetches;storageError=true;remoteFeed=p.feed;remoteAnalytics=p.win;try{await a.refresh(true);}finally{storageError=false;}
  assert.equal(fetches,before+1);assert.equal(a.state.winCache[p.address].win.value,75);assert.equal(saved.get(a.publicCacheKeys.feed),prior);
});
await test('public persisted snapshots exclude private research records and preserve source refusal metadata',async()=>{
  resetPublicMemory();const p=savedSnapshots();a.state.localRows=a.validate(feed([plain()]));remoteFeed=p.feed;remoteFeed.source.positionVerification.stopCode='http_429';remoteAnalytics=p.win;remoteAnalytics.source={stopCode:'http_403'};
  await a.refresh(true);const f=JSON.parse(saved.get(a.publicCacheKeys.feed)),w=JSON.parse(saved.get(a.publicCacheKeys.win));
  assert.ok(f.payload.traders.every(r=>r.sourceKind==='public_account'));assert.ok(!JSON.stringify(f).includes('A synthetic unit-test note'));assert.equal(f.payload.source.positionVerification.stopCode,'http_429');assert.equal(w.payload.source.stopCode,'http_403');
});
await test('network failures preserve last-good snapshot and its stale marker across reload',async()=>{
  resetPublicMemory();const p=savedSnapshots();a.hydratePublicSnapshots();const originalFeedTime=a.state.source.fetchedAt,originalWinTime=a.state.winCache[p.address].fetchedAt;
  remoteFeed={schemaVersion:99};analyticsFetchError=true;try{await a.refresh(true);}finally{analyticsFetchError=false;}
  resetPublicMemory();a.hydratePublicSnapshots();assert.equal(a.state.source.fetchedAt,originalFeedTime);assert.equal(a.state.winCache[p.address].fetchedAt,originalWinTime);assert.equal(a.state.lastReadFailed,true);assert.equal(a.winCacheIsStale(a.state.winCache[p.address]),true);
});
await test('feed rollback is rejected for source, attempt, snapshot, batch and per-account check times',()=>{
  resetPublicMemory();const p=savedSnapshots();a.hydratePublicSnapshots();
  for(const key of ['fetchedAt','snapshotAt','lastAttemptAt']){const source=structuredClone(a.state.source);source[key]=new Date(Date.parse(source[key])-1).toISOString();assert.throws(()=>a.rejectOlderFeed(source,a.state.publicRows));}
  const source=structuredClone(a.state.source);source.positionVerification.completedAt=new Date(Date.parse(source.positionVerification.completedAt)-1).toISOString();assert.throws(()=>a.rejectOlderFeed(source,a.state.publicRows));
  const rows=structuredClone(a.state.publicRows);rows[0].positionCheck.checkedAt=new Date(Date.parse(rows[0].positionCheck.checkedAt)-1).toISOString();assert.throws(()=>a.rejectOlderFeed(a.state.source,rows));
  assert.doesNotThrow(()=>a.rejectOlderFeed(a.state.source,a.state.publicRows));
});
await test('an older remote feed cannot erase the hydrated snapshot or reset its holdings time',async()=>{
  resetPublicMemory();const p=savedSnapshots();a.hydratePublicSnapshots();const checked=a.state.publicRows[0].positionCheck.checkedAt;remoteFeed=qualify(p.feed,Date.parse(checked)-1);remoteAnalytics=p.win;await a.refresh(true);
  assert.equal(a.state.lastReadFailed,true);assert.equal(a.state.publicRows[0].positionCheck.checkedAt,checked);assert.equal(JSON.parse(saved.get(a.publicCacheKeys.feed)).readFailed,true);
});
await test('analytics generation and per-account attempt rollback preserve hydrated last-good values and times',async()=>{
  resetPublicMemory();const p=savedSnapshots();a.hydratePublicSnapshots();const original=a.state.winCache[p.address],attempt=original.lastAttemptAt;
  remoteAnalytics=structuredClone(p.win);remoteAnalytics.generatedAt=new Date(Date.parse(p.win.generatedAt)-1).toISOString();await a.refreshWinCache();assert.equal(a.state.winCacheReadFailed,true);assert.equal(a.state.winCache[p.address].win.value,75);
  remoteAnalytics=structuredClone(p.win);remoteAnalytics.accounts[p.address].lastAttemptAt=new Date(Date.parse(attempt)-1).toISOString();await a.refreshWinCache();
  assert.equal(a.state.winCache[p.address].lastAttemptAt,attempt);assert.equal(a.state.winCache[p.address].fetchedAt,original.fetchedAt);assert.equal(a.state.winCache[p.address].status,'stale');assert.equal(a.state.winCache[p.address].errorCode,'older_result');
});
await test('successful background revalidation replaces the persisted failure marker without rewriting source times',async()=>{
  resetPublicMemory();const p=savedSnapshots();for(const key of [a.publicCacheKeys.feed,a.publicCacheKeys.win]){const cached=JSON.parse(saved.get(key));cached.readFailed=true;saved.set(key,JSON.stringify(cached));}a.hydratePublicSnapshots();
  remoteFeed=p.feed;remoteAnalytics=p.win;await a.refresh(true);assert.equal(a.state.lastReadFailed,false);assert.equal(a.state.winCacheReadFailed,false);
  const feed=JSON.parse(saved.get(a.publicCacheKeys.feed)),win=JSON.parse(saved.get(a.publicCacheKeys.win));assert.equal(feed.readFailed,false);assert.equal(win.readFailed,false);assert.equal(feed.payload.source.fetchedAt,p.feed.source.fetchedAt);assert.equal(win.payload.accounts[p.address].fetchedAt,p.win.accounts[p.address].fetchedAt);
});
await test('overlapping aggregate readers return the same completion promise',async()=>{
  const win=a.refreshWinCache();assert.equal(a.refreshWinCache(),win);await win;const portfolio=a.refreshPortfolioCache();assert.equal(a.refreshPortfolioCache(),portfolio);await portfolio;
});
await test('full refresh remains shared after feed completes while win cache is still pending',async()=>{
  resetPublicMemory();const p=savedSnapshots();a.hydratePublicSnapshots();remoteFeed=p.feed;remoteAnalytics=p.win;let release;analyticsGate=new Promise(resolve=>{release=resolve;});
  const before=requestedUrls.length,rendered=waitForFeedRender(),pending=a.refresh(true);await rendered;assert.equal(a.state.loading,false);assert.equal(a.refresh(true),pending);
  release();await pending;analyticsGate=null;assert.deepEqual(requestedUrls.slice(before).sort(),refreshUrls);assert.equal(a.state.refreshRequest,null);assert.equal(analyticsCalls.wins.length,0);
});
await test('canonical feed comparison and quiet revalidation preserve the focused cached card action',async()=>{
  resetPublicMemory();const p=savedSnapshots();a.hydratePublicSnapshots();filters();ids.sort.value='winRate';a.render();a.renderSource();const canonical=a.state.feedText;
  const view=a.state.analyticsViews.find(v=>v.kind==='card'&&v.r.accountId===p.address);view.detailButton.focus();remoteFeed=p.feed;remoteAnalytics=p.win;
  assert.notEqual(JSON.stringify(remoteFeed),canonical);await a.refresh(true);assert.equal(a.state.feedText,canonical);
  const replacement=a.state.analyticsViews.find(v=>v.kind==='card'&&v.r.accountId===p.address);assert.equal(document.activeElement,replacement.detailButton);assert.doesNotMatch(ids.status.textContent,/正在读取|正在检查/);
  a.reevaluatePositions();assert.equal(document.activeElement,a.state.analyticsViews.find(v=>v.kind==='card'&&v.r.accountId===p.address).detailButton);
});
context.BinanceData=require('../trader/binance-data.js');
const binancePublished=JSON.parse(fs.readFileSync(path.join(__dirname,'../trader/binance/portfolios.json'),'utf8'));
function freshBinance(at=Date.now()-1000) {
 const p=structuredClone(binancePublished),stamp=new Date(at).toISOString();p.generatedAt=stamp;p.source={refreshStopped:false,errorCode:null};
 // Deterministic synthetic holdings for UI checks; the saved production collection is validated separately.
 for(const [i,feed] of p.portfolios.entries()){delete feed.performance;delete feed.chart;const symbol=i===0?'SYNTHETIC-FIRST':'SYNTHETIC-THIRD';feed.snapshot={observedAt:stamp,complete:true,rawCount:i===1?0:1,positions:i===1?[]:[{key:symbol+':LONG:USDT',symbol,side:'LONG',quantity:'1',entryPrice:'100',markPrice:'101',leverage:2,unrealizedPnl:'1',collateral:'USDT'}]};feed.generatedAt=stamp;feed.source={...feed.source,status:'ready',lastAttemptAt:stamp,lastSuccessAt:stamp,errorCode:null,refreshStopped:false};feed.profile.visibility='public';if(feed.snapshot)feed.snapshot.observedAt=stamp;for(const part of Object.values(feed.history)){part.status='ready';part.fetchedAt=stamp;part.errorCode=null;}}
 return p;
}
function unifiedSetup(at=Date.now()-1000,hlAt=Date.now()-3601000) {
 a.state.binanceRows=[];a.state.binanceCollection=null;a.state.binanceReadFailed=false;a.state.binanceText=null;
 installQualified(qualify(published,hlAt));a.state.portfolioCacheAttempted=true;a.state.portfolioCache={};
 const p=context.BinanceData.parseCollection(freshBinance(at));a.installBinance(p,false,new Date().toISOString());filters();ids.sort.value='directory';a.updateView();return p;
}
await test('the first mixed page includes all four Binance identities and retained Hyperliquid history once',()=>{
 unifiedSetup();assert.equal(ids['total-count'].textContent,String(published.traders.length+4));assert.equal(ids['current-count'].textContent,'2');assert.equal(ids.leaders.children.length,12);
 assert.match(content(ids.leaders.children[0]),/熬鹰资本/);const body=content(ids.leaders);for(const name of ['爱喝快乐肥宅水','0xEggg','FaribaFinance','熬鹰资本'])assert.equal(body.split(name).length-1,1);
 assert.doesNotMatch(body,/当前仓位未知|上次持仓|核验时持仓/);assert.equal(a.state.binanceRows.length,4);assert.equal(a.state.binanceRows.every(r=>Object.keys(r.windows).length===0),true);
 assert.match(ids['binance-source-state'].textContent,/已收录 4 个身份.*样本接入 3 个.*有效持仓 2 个.*有效空仓 1 个.*仅身份收录 1 个/);
});
await test('retained stale Hyperliquid cards and Binance cards never add foreground analytics targets',()=>{
 const before=[analyticsCalls.portfolios.length,analyticsCalls.wins.length];unifiedSetup();a.state.portfolioCacheAttempted=true;a.state.portfolioCache={};a.render();
 assert.deepEqual([analyticsCalls.portfolios.length,analyticsCalls.wins.length],before);assert.equal(a.state.analyticsTargets.length,0);assert.ok(a.state.rows.some(a.isPublicAccount));
 for(const r of a.state.binanceRows){assert.equal(a.canReadLive(r),false);a.openDetail(r,'30D');a.activateDetailTab('live');assert.equal(a.state.tab,a.binanceView(r).observedAt?'live':'analysis');assert.equal(a.state.liveClient,null);}
 assert.deepEqual([analyticsCalls.portfolios.length,analyticsCalls.wins.length],before);
});
await test('platform switches, search and numeric sorting share the same grid without inventing Binance metrics',()=>{
 unifiedSetup();a.selectPlatform('Binance');assert.equal(ids.leaders.children.length,4);assert.equal(ids.exchange.value,'Binance');assert.match(location.href,/exchange=Binance/);
 ids.search.value='0xEggg';a.render();assert.equal(ids.leaders.children.length,1);assert.doesNotMatch(content(ids.leaders),/最近核验空仓|核验时持仓|当前仓位未知/);
 a.selectPlatform('Hyperliquid');assert.equal(ids.exchange.value,'Hyperliquid');assert.doesNotMatch(content(ids.leaders),/FaribaFinance/);
 a.selectPlatform('all');ids.sort.value='roi';a.render();for(const r of a.state.binanceRows)assert.equal(a.sortValue(r,'30D','roi')==null,true);
 a.selectPlatform('Binance');ids.currency.value='USD';a.render();assert.match(content(ids.leaders),/没有符合条件|暂无可排名账户/);
});
await test('account cards label each source and keep expired position times distinct from live data',()=>{
 unifiedSetup();
 const binance=a.state.binanceRows.find(r=>!r.referenceOnly),bt=content(a.card(binance,'30D'));
 assert.match(bt,/来源：币安公开资料.*30D 收益采集：/);assert.match(bt,/仓位采集/);
 const hl=a.state.rows.find(a.isPublicAccount),ht=content(a.card(hl,'30D'));
 assert.match(ht,/来源：Hyperliquid 公开资料.*30D 收益/);assert.match(ht,/仓位核验：.*当前状态待更新/);
 const local={...row(1),_local:true};assert.match(content(a.card(local,'30D')),/来源：本浏览器手动资料.*记录时间/);
});
await test('Binance details stay in the shared dialog and never reuse another portfolio payload',()=>{
 unifiedSetup();const [first,empty,third]=a.state.binanceRows;a.openDetail(first,'30D');a.activateDetailTab('positions');assert.match(content(ids['detail-body']),/SYNTHETIC-FIRST/);
 a.openDetail(empty,'30D');a.activateDetailTab('positions');assert.match(content(ids['detail-body']),/核验.*空仓/);assert.doesNotMatch(content(ids['detail-body']),/SYNTHETIC-FIRST/);
 a.openDetail(third,'30D');a.activateDetailTab('positions');assert.match(content(ids['detail-body']),/SYNTHETIC-THIRD/);assert.doesNotMatch(content(ids['detail-body']),/SYNTHETIC-FIRST/);
 let pointContext;context.BooksTradeAnalysis={dispose(){},render(_,value){pointContext=value;}};try{a.activateDetailTab('points');assert.equal(pointContext.r.id,third.id);assert.equal(pointContext.binanceView.positions[0].symbol,'SYNTHETIC-THIRD');assert.doesNotMatch(JSON.stringify(pointContext.binanceView),/SYNTHETIC-FIRST/);}finally{delete context.BooksTradeAnalysis;}a.activateDetailTab('orders');assert.match(content(ids['detail-body']),/订单样本.*历史仓位样本/);assert.match(content(ids['detail-body']),/非完整交割单/);
 assert.equal(ids.detail.open,true);assert.equal(a.state.detail.id,third.id);assert.equal(a.state.liveClient,null);
});
for(const [offset,expected]of [[1799999,2],[1800000,2],[1800001,0]])await test('Binance 30-minute boundary retains every card while current holdings change at '+offset,()=>{
 const base=Date.now()-1000,p=unifiedSetup(base),original=Date.now;try{Date.now=()=>base+offset;a.reevaluatePositions();assert.equal(ids['current-count'].textContent,String(expected));assert.equal(a.state.binanceRows.length,4);assert.equal(ids['total-count'].textContent,String(published.traders.length+4));if(!expected)assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);assert.equal(a.state.binanceRows[0].binance.snapshot.observedAt,p.portfolios[0].snapshot.observedAt);}finally{Date.now=original;}
});
await test('an open Binance dialog expires on the minute tick and unchanged aggregate reads',async()=>{
 const base=Date.now()-1000,p=unifiedSetup(base),original=Date.now;
 try{Date.now=()=>base+1799999;a.openDetail(a.state.binanceRows[0],'30D');a.activateDetailTab('positions');assert.match(content(ids['detail-body']),/最近核验持仓/);
 Date.now=()=>base+1800001;a.reevaluatePositions();assert.match(ids['detail-data-status'].textContent,/已过期/);assert.match(content(ids['detail-body']),/上次持仓快照/);
 Date.now=()=>base+1799999;a.renderDetail();assert.match(content(ids['detail-body']),/最近核验持仓/);
 Date.now=()=>base+1800001;remoteBinance=p;await a.refreshBinance();assert.match(content(ids['detail-body']),/上次持仓快照/);assert.equal(a.state.detail.id,'binance-'+p.portfolios[0].portfolioId);
 }finally{Date.now=original;}
});
await test('Binance snapshot failure keeps original data and affects neither Hyperliquid cache nor its timestamps',async()=>{
 unifiedSetup();const old=a.state.binanceRows[0].binance.snapshot.observedAt,hl=a.state.source.fetchedAt;binanceFetchError=true;await a.refreshBinance();binanceFetchError=false;
 assert.equal(a.state.binanceReadFailed,true);assert.equal(a.state.source.fetchedAt,hl);assert.equal(a.state.lastReadFailed,false);assert.equal(a.state.binanceRows[0].binance.snapshot.observedAt,old);assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);assert.doesNotMatch(content(ids.leaders),/当前仓位未知|上次持仓|核验时持仓/);
});
await test('invalid and older Binance collections preserve last-good snapshots without granting freshness',async()=>{
 const p=unifiedSetup();for(const mutate of [x=>x.portfolios[0].profile.id=x.portfolios[1].portfolioId,x=>x.portfolios.push(x.portfolios[0]),x=>x.generatedAt=new Date(Date.parse(p.generatedAt)-1).toISOString()]){remoteBinance=structuredClone(p);mutate(remoteBinance);await a.refreshBinance();assert.equal(a.state.binanceRows[0].binance.snapshot.observedAt,p.portfolios[0].snapshot.observedAt);assert.equal(a.state.binanceRows.length,4);assert.equal(a.state.binanceReadFailed,true);}
});
await test('collection halt and account privacy override cached public positions in cards and dialogs',async()=>{
 const p=unifiedSetup();remoteBinance=structuredClone(p);remoteBinance.source={refreshStopped:true,errorCode:'http_429'};await a.refreshBinance();for(const r of a.state.binanceRows){assert.equal(a.binanceView(r).currentPositionCount,null);assert.equal(a.binanceView(r).refreshStopped,!r.referenceOnly);}assert.equal(ids['current-count'].textContent,'0');
 remoteBinance=structuredClone(p);remoteBinance.portfolios[0].profile.visibility='restricted';remoteBinance.portfolios[0].source.status='restricted';remoteBinance.portfolios[0].source.refreshStopped=true;remoteBinance.portfolios[0].source.errorCode='restricted';await a.refreshBinance();
 const r=a.state.binanceRows[0],view=a.binanceView(r);assert.equal(view.status,'restricted');assert.equal(view.positions.length,0);assert.equal(view.orders.rows.length,0);assert.equal(view.closedPositions.rows.length,0);a.openDetail(r,'30D');for(const tab of ['positions','points','orders']){a.activateDetailTab(tab);assert.doesNotMatch(content(ids['detail-body']),/SYNTHETIC-FIRST/);}assert.match(ids['detail-data-status'].textContent,/不可见.*当前仓位未知/);
});
await test('older privacy and stop notifications persist before rollback rejection and cannot be undone by the same public version',async()=>{
 for(const kind of ['restricted','unknown','account-stop','batch-stop']){
  const original=unifiedSetup(),first=original.portfolios[0],oldTime=new Date(Date.parse(original.generatedAt)-1).toISOString();
  remoteBinance=structuredClone(original);remoteBinance.generatedAt=oldTime;remoteBinance.portfolios[0].snapshots=[structuredClone(first.snapshot)];remoteBinance.portfolios[0].pendingAbsent=[{symbol:'SYNTHETIC-FIRST'}];
  if(kind==='batch-stop')remoteBinance.source={refreshStopped:true,errorCode:'http_429'};
  else if(kind==='account-stop'){remoteBinance.portfolios[0].source.refreshStopped=true;remoteBinance.portfolios[0].source.errorCode='http_429';}
  else {remoteBinance.portfolios[0].profile.visibility=kind;remoteBinance.portfolios[0].source.status=kind==='restricted'?'restricted':'unavailable';remoteBinance.portfolios[0].source.lastAttemptAt=oldTime;}
  await a.refreshBinance();const safe=a.state.binanceRows[0],view=a.binanceView(safe);
  assert.equal(a.state.binanceCollection.generatedAt,original.generatedAt);assert.equal(a.state.binanceReadFailed,true);assert.equal(view.currentPositionCount,null);
  const hidden=kind==='restricted'||kind==='unknown';
  if(hidden){assert.equal(safe.binance.snapshot,null);assert.equal(safe.binance.snapshots,undefined);assert.equal(safe.binance.pendingAbsent,undefined);assert.equal(safe.binance.observations.length,0);for(const part of Object.values(safe.binance.history))assert.equal(part.rows.length,0);assert.equal(safe.binance.source.lastAttemptAt,oldTime);assert.equal(view.observedAt,null);}
  else {assert.equal(view.refreshStopped,true);assert.equal(view.observedAt,first.snapshot.observedAt);assert.equal(view.lastPositionCount,first.snapshot.positions.length);}
  a.openDetail(safe,'30D');for(const tab of ['positions','points','orders']){a.activateDetailTab(tab);if(hidden)assert.doesNotMatch(content(ids['detail-body']),/SYNTHETIC-FIRST/);}
  const stored=JSON.parse(saved.get(a.publicCacheKeys.binance));assert.equal(stored.payload.generatedAt,original.generatedAt);if(hidden)assert.equal(stored.payload.portfolios[0].snapshot,null);
  a.state.binanceRows=[];a.state.binanceCollection=null;a.state.binanceText=null;a.hydratePublicSnapshots();assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);if(hidden)assert.equal(a.binanceView(a.state.binanceRows[0]).positions.length,0);
  remoteBinance=structuredClone(original);await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);if(hidden)assert.equal(a.binanceView(a.state.binanceRows[0]).positions.length,0);else assert.equal(a.binanceView(a.state.binanceRows[0]).refreshStopped,true);
  remoteBinance=structuredClone(original);remoteBinance.generatedAt=new Date(Date.parse(original.generatedAt)+1).toISOString();await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);if(hidden)assert.equal(a.binanceView(a.state.binanceRows[0]).positions.length,0);else assert.equal(a.binanceView(a.state.binanceRows[0]).refreshStopped,true);
  remoteBinance=freshBinance(Date.parse(original.generatedAt)+1);await a.refreshBinance();assert.equal(a.state.binanceReadFailed,false);assert.equal(a.binanceView(a.state.binanceRows[0]).status,'ready');assert.equal(a.binanceView(a.state.binanceRows[0]).positions.length,first.snapshot.positions.length);
 }
});
await test('batch halt remains while only one account has a new attempt',async()=>{
 const original=unifiedSetup();remoteBinance=structuredClone(original);remoteBinance.source={refreshStopped:true,errorCode:'http_429'};await a.refreshBinance();
 remoteBinance=structuredClone(original);remoteBinance.generatedAt=new Date(Date.parse(original.generatedAt)+1).toISOString();remoteBinance.portfolios[0].source.lastAttemptAt=remoteBinance.generatedAt;await a.refreshBinance();
 assert.equal(a.state.binanceReadFailed,true);for(const row of a.state.binanceRows){assert.equal(a.binanceView(row).refreshStopped,!row.referenceOnly);assert.equal(a.binanceView(row).currentPositionCount,null);}
});
await test('a fresh unknown or restricted feed is persisted without hidden trading payload',async()=>{
 for(const visibility of ['restricted','unknown']){const original=unifiedSetup();remoteBinance=freshBinance(Date.parse(original.generatedAt)+1);remoteBinance.portfolios[0].profile.visibility=visibility;await a.refreshBinance();assert.equal(a.state.binanceReadFailed,false);const feed=a.state.binanceRows[0].binance;assert.equal(feed.snapshot,null);assert.equal(feed.observations.length,0);assert.equal(feed.history.orders.rows.length,0);assert.equal(feed.history.closedPositions.rows.length,0);assert.equal(a.binanceView(a.state.binanceRows[0]).positions.length,0);}
});
await test('Binance browser hydration retains its original old time and failed-read status independently',()=>{
 const p=unifiedSetup(Date.now()-1801000),old=p.portfolios[0].snapshot.observedAt;a.savePublicSnapshot('binance',p,true);a.state.binanceRows=[];a.state.binanceCollection=null;a.state.binanceText=null;a.state.binanceReadFailed=false;
 const calls=binanceFetches;assert.equal(a.hydratePublicSnapshots(),true);assert.equal(binanceFetches,calls);assert.equal(a.state.binanceRows.length,4);assert.equal(a.state.binanceReadFailed,true);assert.equal(a.state.binanceRows[0].binance.snapshot.observedAt,old);assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);
});
await test('combined refresh reads only the same-origin Binance aggregate and retains current detail identity',async()=>{
 const p=unifiedSetup();a.selectPlatform('Binance');a.openDetail(a.state.binanceRows[2],'30D');remoteBinance=p;remoteFeed=qualify(published);remoteAnalytics=winFixture(remoteFeed.traders[0].accountId);remotePortfolios={schemaVersion:1,methodVersion:'portfolio-periods-v2',generatedAt:new Date().toISOString(),accounts:{}};
 const before=binanceFetches;await a.refresh(true);assert.equal(binanceFetches,before+1);assert.equal(a.state.detail.id,'binance-'+p.portfolios[2].portfolioId);assert.equal(a.state.binanceReadFailed,false);assert.equal(ids.detail.open,true);
});
await test('a first Binance read failure retains only the four registered identity cards with unknown positions',async()=>{
 a.state.binanceRows=[];a.state.binanceCollection=null;a.state.binanceText=null;a.publicSnapshots.binance=null;saved.delete(a.publicCacheKeys.binance);binanceFetchError=true;await a.refreshBinance();binanceFetchError=false;
 assert.equal(a.state.binanceRows.length,4);for(const r of a.state.binanceRows){assert.equal(a.binanceView(r).currentPositionCount,null);assert.equal(a.binanceView(r).lastPositionCount,null);assert.equal(a.binanceView(r).observedAt,null);}assert.equal(a.state.binanceCollection,null);assert.equal(saved.has(a.publicCacheKeys.binance),false);a.selectPlatform('Binance');assert.equal(ids.leaders.children.length,4);assert.doesNotMatch(content(ids.leaders),/当前仓位未知|上次持仓|核验时持仓/);
});
await test('Aoying is a visible reference identity with no invented metrics, times or source requests',()=>{
 unifiedSetup();const row=a.state.binanceRows.find(r=>r.accountId==='5075281354358777856'),before=[binanceFetches,analyticsCalls.portfolios.length,analyticsCalls.wins.length];assert.ok(row);assert.equal(row.referenceOnly,true);assert.equal(row.binance,null);assert.equal(a.currentHolding(row),false);assert.equal(a.canReadLive(row),false);
 const view=a.binanceView(row);for(const key of ['checkedAt','observedAt','lastAttemptAt','lastSuccessAt','currentPositionCount','lastPositionCount'])assert.equal(view[key],null);assert.equal(view.visibility,'unknown');
 const card=a.card(row,'30D');assert.match(content(card),/熬鹰资本/);assert.match(content(card),/身份关注/);assert.doesNotMatch(content(card),/未接入该周期|收益率.*—/);assert.equal(card.children.some(c=>c.className==='binance-card-summary'),false);assert.match(content(card),/组合 ID 5075281354358777856/);
 a.openDetail(row,'30D');for(const tab of ['analysis','positions','points','orders']){a.activateDetailTab(tab);if(tab==='points')assert.match(content(ids['detail-body']),/暂未加载交易点位/);else{assert.match(content(ids['detail-body']),/未取得/);assert.match(content(ids['detail-body']),/不代表空仓或零订单/);}assert.doesNotMatch(content(ids['detail-body']),/SYNTHETIC-FIRST|SYNTHETIC-THIRD/);}assert.equal(a.state.liveClient,null);assert.deepEqual([binanceFetches,analyticsCalls.portfolios.length,analyticsCalls.wins.length],before);
 assert.equal(row.sourceUrl,'https://www.binance.com/en/copy-trading/lead-details/5075281354358777856');
});
await test('reference-only Aoying survives expiry, failed reads and identity filtering without sharing batch state',async()=>{
 unifiedSetup(Date.now()-1801000);binanceFetchError=true;await a.refreshBinance();binanceFetchError=false;a.selectPlatform('Binance');ids.search.value='5075281354358777856';a.render();assert.equal(ids.leaders.children.length,1);assert.match(content(ids.leaders),/熬鹰资本/);assert.doesNotMatch(content(ids.leaders),/当前仓位未知/);
 const row=a.state.binanceRows.find(r=>r.referenceOnly);assert.equal(a.binanceView(row).checkedAt,null);assert.equal(a.binanceView(row).refreshStopped,false);assert.equal(a.binanceView(row).currentPositionCount,null);assert.equal(a.state.binanceCollection.portfolios.some(p=>p.portfolioId===row.accountId),false);
});
await test('Aoying transaction payload is rejected without replacing the registered source aggregate',async()=>{
 const original=unifiedSetup();remoteBinance=structuredClone(original);const feed=remoteBinance.portfolios[0];feed.portfolioId='5075281354358777856';feed.profile.id=feed.portfolioId;feed.profile.name='熬鹰资本';feed.profile.sourceUrl='https://www.binance.com/en/copy-trading/lead-details/'+feed.portfolioId;await a.refreshBinance();
 assert.equal(a.state.binanceReadFailed,true);assert.equal(a.state.binanceCollection.portfolios[0].portfolioId,original.portfolios[0].portfolioId);assert.equal(a.state.binanceRows.find(r=>r.referenceOnly).binance,null);
});
function performanceCollection(at=Date.now()-1000) {const data=freshBinance(at),stamp=new Date(at).toISOString();for(const [i,feed]of data.portfolios.entries())feed.performance={schemaVersion:1,byPeriod:{'30D':{status:'ready',lastAttemptAt:stamp,lastSuccessAt:stamp,sourceAsOf:null,sourcePeriod:'30D',currency:'USDT',roi:12.34+i,pnl:1234.56+i,mdd:-7.89-i,winRate:65.43+i,errorCode:null,evidence:{sha256:'a'.repeat(64),bytes:120,httpStatus:200,code:'000000',receivedAt:stamp}}}};return data;}
function installPerformance(data=performanceCollection()){a.installBinance(context.BinanceData.parseCollection(data),false,new Date().toISOString());a.mergeRows();a.render();return data;}
await test('Binance cards show four source metrics and provenance with no invented source curve',()=>{
 unifiedSetup();const before=Number(ids['coverage-count'].textContent),data=installPerformance(),row=a.state.binanceRows[0],card=a.card(row,'30D'),text=content(card);
 assert.match(text,/12.34%/);assert.match(text,/盈亏 USDT.*1,234.56/);assert.match(text,/币安来源回撤.*-7.89%/);assert.match(text,/已平仓仓位胜率.*65.43%/);assert.doesNotMatch(text,/尚无可用曲线/);assert.doesNotMatch(text,/业绩采集|历史业绩|表现采集/);assert.match(card.children.at(-1).attrs.title,/来源未提供统计截止时间/);assert.equal(Number(ids['coverage-count'].textContent),before+3);assert.equal(row.windows['30D'],undefined);assert.equal(a.binanceView(row).observedAt,data.portfolios[0].snapshot.observedAt);
 a.openDetail(row,'30D');assert.match(content(ids['detail-body']),/12.34%/);assert.match(content(ids['detail-body']),/不等同于 Hyperliquid/);
});
await test('Binance periods, sorting and reference metrics are independent and use neutral mixed labels',()=>{
 unifiedSetup();installPerformance();const row=a.state.binanceRows[0],ref=a.state.binanceRows.find(r=>r.referenceOnly);
 for(const [sort,expected]of [['roi',12.34],['pnl',1234.56],['mdd',-7.89],['winRate',65.43]]){assert.equal(a.sortValue(row,'30D',sort),expected);assert.equal(a.sortValue(row,'7D',sort),null);assert.equal(a.sortValue(ref,'30D',sort),null);}
 assert.doesNotMatch(content(a.card(row,'7D')),/未接入该周期|收益率.*—/);assert.doesNotMatch(content(a.card(row,'7D')),/12.34%|65.43%/);assert.match(content(a.card(ref,'30D')),/身份关注/);assert.equal(a.hasBinancePerformance(ref),false);
 ids.exchange.value='all';ids.sort.value='mdd';a.render();assert.equal(ids.sort.options.find(o=>o.value==='mdd').textContent,'来源回撤 ↑');ids.sort.value='winRate';a.render();assert.equal(ids.sort.options.find(o=>o.value==='winRate').textContent,'胜率 ↓');assert.match(ids['sort-hint'].textContent,/各平台来源胜率/);
 a.selectPlatform('Binance');assert.equal(ids.sort.options.find(o=>o.value==='winRate').textContent,'已平仓仓位胜率 ↓');
});
await test('performance freshness cannot extend position validity and position refresh cannot renew performance',()=>{
 unifiedSetup();const now=Date.now(),data=performanceCollection(now-3600001);for(const f of data.portfolios){f.source.lastSuccessAt=new Date(now-1000).toISOString();f.snapshot.observedAt=f.source.lastSuccessAt;}installPerformance(data);const row=a.state.binanceRows[0];assert.equal(a.binanceView(row).status,'ready');assert.equal(a.binancePerformance(row,'30D').status,'stale');const staleCard=a.card(row,'30D');assert.doesNotMatch(content(staleCard),/历史业绩/);assert.match(staleCard.children.at(-1).attrs.title,/上次成功结果，待更新/);
 const fresh=performanceCollection(now-1000);for(const f of fresh.portfolios){f.source.lastSuccessAt=new Date(now-1800001).toISOString();f.snapshot.observedAt=f.source.lastSuccessAt;}installPerformance(fresh);assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').status,'ready');
});
await test('per-period performance rollback and missing successful metrics retain old values despite newer aggregate and positions',async()=>{
 unifiedSetup();const original=installPerformance(),old=original.portfolios[0].performance.byPeriod['30D'];
 for(const key of ['lastAttemptAt','lastSuccessAt','missing']){remoteBinance=performanceCollection(Date.parse(original.generatedAt)+100);if(key==='missing')delete remoteBinance.portfolios[0].performance;else remoteBinance.portfolios[0].performance.byPeriod['30D'][key]=new Date(Date.parse(old[key])-1).toISOString();if(key==='lastSuccessAt')remoteBinance.portfolios[0].performance.byPeriod['30D'].evidence.receivedAt=remoteBinance.portfolios[0].performance.byPeriod['30D'].lastSuccessAt;await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').lastSuccessAt,old.lastSuccessAt);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').roi,old.roi);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').status,'stale');}
});
await test('invalid performance cannot replace saved values, while hidden downgrade clears it from persistent storage',async()=>{
 unifiedSetup();const original=installPerformance();remoteBinance=performanceCollection(Date.parse(original.generatedAt)+1);remoteBinance.portfolios[0].performance.byPeriod['30D'].roi='not-number';await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').roi,12.34);
 remoteBinance=structuredClone(original);remoteBinance.generatedAt=new Date(Date.parse(original.generatedAt)-1).toISOString();remoteBinance.portfolios[0].profile.visibility='restricted';remoteBinance.portfolios[0].source.status='restricted';remoteBinance.portfolios[0].performance.byPeriod['30D'].roi='bad-private-field';await a.refreshBinance();assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').roi,null);assert.deepEqual(Object.keys(a.state.binanceRows[0].binance.performance.byPeriod),[]);assert.deepEqual(Object.keys(JSON.parse(saved.get(a.publicCacheKeys.binance)).payload.portfolios[0].performance.byPeriod),[]);
});
await test('new performance timestamps cannot release hidden or stopped position safety state',async()=>{
 for(const kind of ['restricted','stop']){unifiedSetup();const original=installPerformance();remoteBinance=structuredClone(original);if(kind==='restricted'){remoteBinance.portfolios[0].profile.visibility='restricted';remoteBinance.portfolios[0].source.status='restricted';}else remoteBinance.portfolios[0].source.refreshStopped=true;await a.refreshBinance();
 remoteBinance=structuredClone(original);remoteBinance.generatedAt=new Date(Date.parse(original.generatedAt)+1).toISOString();const part=remoteBinance.portfolios[0].performance.byPeriod['30D'];part.lastAttemptAt=remoteBinance.generatedAt;part.lastSuccessAt=remoteBinance.generatedAt;part.evidence.receivedAt=remoteBinance.generatedAt;await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);if(kind==='restricted')assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').roi,null);else assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').status,'stale');}
});
await test('a newer failed performance attempt cannot erase retained successful metric fields',async()=>{
 unifiedSetup();const original=installPerformance(),old=original.portfolios[0].performance.byPeriod['30D'];remoteBinance=performanceCollection(Date.parse(original.generatedAt)+1);const part=remoteBinance.portfolios[0].performance.byPeriod['30D'];part.status='stale';part.errorCode='request_failed';part.lastSuccessAt=old.lastSuccessAt;part.evidence=structuredClone(old.evidence);for(const key of ['roi','pnl','mdd','winRate'])part[key]=null;
 await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').roi,old.roi);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').lastSuccessAt,old.lastSuccessAt);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').status,'stale');
});
await test('out-of-range Binance win rate cannot enter the cards or replace last-good performance',async()=>{
 unifiedSetup();const original=installPerformance();for(const winRate of [-0.01,100.01]){remoteBinance=performanceCollection(Date.parse(original.generatedAt)+1);remoteBinance.portfolios[0].performance.byPeriod['30D'].winRate=winRate;await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').winRate,65.43);assert.match(content(a.card(a.state.binanceRows[0],'30D')),/65.43%/);}
});
await test('halt safety persists while older, missing or invalid performance cannot replace last-good metrics',async()=>{
 for(const scope of ['batch','account'])for(const kind of ['older','missing','invalid']){
 unifiedSetup();const original=installPerformance(),old=original.portfolios[0].performance.byPeriod['30D'];remoteBinance=performanceCollection(Date.parse(original.generatedAt)+1000);
 if(scope==='batch')remoteBinance.source={refreshStopped:true,errorCode:'http_429'};else{remoteBinance.portfolios[0].source.refreshStopped=true;remoteBinance.portfolios[0].source.errorCode='http_429';}
 const next=remoteBinance.portfolios[0].performance.byPeriod['30D'];if(kind==='older'){next.lastSuccessAt=new Date(Date.parse(old.lastSuccessAt)-1).toISOString();next.evidence.receivedAt=next.lastSuccessAt;next.roi=999;}else if(kind==='missing')delete remoteBinance.portfolios[0].performance;else next.roi='not-numeric';
 await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);let row=a.state.binanceRows[0];assert.equal(a.binanceView(row).refreshStopped,true);assert.equal(a.binanceView(row).currentPositionCount,null);assert.equal(a.binancePerformance(row,'30D').roi,old.roi);assert.equal(a.binancePerformance(row,'30D').lastSuccessAt,old.lastSuccessAt);assert.equal(a.binancePerformance(row,'30D').status,'stale');
 const savedFeed=JSON.parse(saved.get(a.publicCacheKeys.binance)).payload;assert.equal(savedFeed.portfolios[0].performance.byPeriod['30D'].roi,old.roi);assert.equal(scope==='batch'?savedFeed.source.refreshStopped:savedFeed.portfolios[0].source.refreshStopped,true);
 a.state.binanceRows=[];a.state.binanceCollection=null;a.state.binanceText=null;a.hydratePublicSnapshots();row=a.state.binanceRows[0];assert.equal(a.binanceView(row).refreshStopped,true);assert.equal(a.binancePerformance(row,'30D').roi,old.roi);assert.equal(a.binancePerformance(row,'30D').lastSuccessAt,old.lastSuccessAt);
 }
});
function descendants(root){return [root,...root.children.flatMap(descendants)];}
await test('platform avatars accept only source-specific HTTPS image origins and fail to letters once',()=>{
 const good='https://public.bnbstatic.com/image/pgc/source.png',wallet='0x'+'1'.repeat(40);
 for(const [exchange,url]of [['Binance',good],['Binance','https://public-1306379396.file.myqcloud.com/image/avatar/source.jpg'],['OKX','https://static.okx.com/cdn/okex/users/headimages/source.png']])assert.equal(a.safeAvatarUrl(url,exchange),url);
 for(const url of ['http://public.bnbstatic.com/image/a.png','https://public.bnbstatic.com.evil.example/image/a.png','https://u:p@public.bnbstatic.com/image/a.png','https://public.bnbstatic.com:444/image/a.png','https://public.bnbstatic.com/redirect.png','https://public.bnbstatic.com/image/a.png#fragment','//public.bnbstatic.com/image/a.png','data:image/svg+xml,unsafe','javascript:alert(1)','https://public.bnbstatic.com/image/white space.png','https://public.bnbstatic.com/image/control'+String.fromCharCode(0)+'.png'])assert.equal(a.safeAvatarUrl(url,'Binance'),null);
 assert.equal(a.safeAvatarUrl(good,'OKX'),null);assert.equal(a.safeAvatarUrl(good,'Hyperliquid'),null);
 const wrapper=a.avatar({exchange:'Binance',avatarUrl:good}),image=wrapper.children.find(c=>c.src);assert.ok(image);assert.equal(image.referrerPolicy,'no-referrer');assert.equal(image.loading,'eager');assert.equal(image.alt,'');assert.equal(image.hidden,true);image.events.load();assert.equal(image.hidden,false);image.events.error();assert.equal(wrapper.children.length,1);assert.equal(wrapper.children[0].textContent,'Bi');assert.equal(wrapper.children[0].hidden,false);image.events.load();assert.equal(wrapper.children.length,1);
 assert.equal(a.sourceIdentity({exchange:'Binance',sourceKind:'copy_trade',accountId:'0012345678901234567'}),'组合 ID 0012345678901234567');assert.equal(a.sourceIdentity({exchange:'Hyperliquid',sourceKind:'public_account',accountId:wallet}),'钱包地址 '+wallet);assert.equal(a.sourceIdentity({exchange:'OKX',accountId:'ABCDEF1234567890'}),'带单代码 ABCDEF1234567890');assert.doesNotMatch(a.sourceIdentity({exchange:'OKX',id:'internal-only'}),/internal-only|UID/);
});
await test('Bitget profile image and Binance period fallback stay bound to the matching account',()=>{
 context.BooksBitgetPeriodData=require('../trader/bitget-period-data.js');
 const bitget='https://img.bgstatic.com/otc/images/20260806/1786008410868.png';
 assert.equal(a.safeAvatarUrl(bitget,'Bitget'),bitget);
 assert.equal(a.safeAvatarUrl(bitget,'Binance'),null);
 assert.equal(a.safeAvatarUrl('https://img.bgstatic.com.attacker.invalid/otc/images/test.png','Bitget'),null);
 unifiedSetup();
 const catalog=context.BinanceData.parsePeriodReturns(require('../trader/binance/period-returns.json'));
 const source=a.state.binanceRows[0],id=source.accountId,saved=source.avatarUrl;
 const period=catalog.accounts.find(r=>r.portfolioId===id);
 try {
  source.avatarUrl=null;a.setPeriodReturns(catalog);a.mergeRows();
  assert.equal(a.state.rows.find(r=>r.accountId===id).avatarUrl,period.avatarUrl);
  source.avatarUrl='https://public.bnbstatic.com/image/avatar/new.jpg';a.mergeRows();
  assert.equal(a.state.rows.find(r=>r.accountId===id).avatarUrl,source.avatarUrl);
 } finally {source.avatarUrl=saved;a.setPeriodReturns(null);a.mergeRows();}
});
await test('source avatars and original identifiers survive normalization and appear in card and detail',()=>{
 const raw=structuredClone(qualifiedPublished);raw.traders[0].avatarUrl='https://public.bnbstatic.com/image/unsafe-for-hl.png';assert.equal(a.validate(raw)[0].avatarUrl,null);
 const source=structuredClone(qualifiedPublished.traders[0]);delete source.sourceKind;delete source.positionCheck;source.exchange='OKX';source.currency='USDT';source.accountId='ABCDEF1234567890';source.avatarUrl='https://static.okx.com/cdn/okex/users/headimages/source.png';source.windows={};const row=a.validate({schemaVersion:1,status:'ready',traders:[source]})[0];assert.equal(row.avatarUrl,source.avatarUrl);assert.equal(row.accountId,source.accountId);const card=a.card(row,'30D');assert.match(content(card),/带单代码 ABCDEF1234567890/);assert.ok(descendants(card).some(e=>e.src===source.avatarUrl));a.openDetail(row,'30D');assert.match(ids['detail-meta'].textContent,/带单代码 ABCDEF1234567890/);assert.ok(descendants(ids['detail-avatar']).some(e=>e.src===source.avatarUrl));
});
await test('directory preserves missing-period identities without empty performance blocks',()=>{
 unifiedSetup();installPerformance();ids.sort.value='directory';a.render();
 const rows=a.state.binanceRows;
 for(const row of rows){const card=a.card(row,'7D');assert.equal(card.children[0].className,'card-top');assert.equal(card.children[1].className,'card-context');
 assert.equal(card.children.some(e=>e.className.includes('performance-body')),false);
 assert.equal(card.children.some(e=>e.className==='card-data-status'),false);}
 const row=rows.find(r=>!r.referenceOnly);a.openDetail(row,'7D');a.activateDetailTab('orders');assert.match(content(ids['detail-body']),/订单样本/);
});
await test('legacy mixed URL selects ROI and excludes identities without the period',()=>{
 unifiedSetup();location.href='https://example.com/trader/?period=7D&sort=mixed';a.readURL();a.render();
 assert.equal(ids.sort.value,'roi');assert.doesNotMatch(content(ids.leaders),/熬鹰资本/);
 assert.doesNotMatch(content(ids.leaders),/当前仓位未知|核验时持仓/);
});
await test('Aoying reference avatar has a public identity source but no trading time or payload',()=>{
 unifiedSetup();const row=a.state.binanceRows.find(r=>r.referenceOnly);assert.equal(row.avatarUrl,'https://public.bnbstatic.com/image/pgc/202412/e891a1e22f14b5223e15f43c4b195abc.png');assert.equal(row.avatarSourceUrl,'https://www.binance.com/zh-CN/square/profile/god_of_trader_tony');assert.equal(row.binance,null);assert.equal(a.binanceView(row).lastAttemptAt,null);assert.equal(a.binancePerformance(row,'30D').roi,null);assert.ok(descendants(a.card(row,'30D')).some(e=>e.src===row.avatarUrl));
});
function chartCollection(at=Date.now()-1000,points=null){const data=performanceCollection(at),stamp=new Date(at).toISOString();for(const feed of data.portfolios)feed.chart={schemaVersion:1,byPeriod:{'30D':{status:'ready',lastAttemptAt:stamp,lastSuccessAt:stamp,sourceAsOf:null,sourcePeriod:'30D',dataType:'PNL',currency:'USDT',points:points||[{time:new Date(at-120000).toISOString(),value:125},{time:new Date(at-110000).toISOString(),value:145.25},{time:new Date(at-1000).toISOString(),value:-30}],errorCode:null,evidence:{sha256:'b'.repeat(64),bytes:180,httpStatus:200,code:'000000',receivedAt:stamp}}}};return data;}
function installChart(data=chartCollection()){a.installBinance(context.BinanceData.parseCollection(data),false,new Date().toISOString());a.savePublicSnapshot('binance',data,false);a.mergeRows();a.render();return data;}
await test('Binance card and detail draw only actual source PNL samples with irregular time spacing',()=>{
 unifiedSetup();const data=installChart(),row=a.state.binanceRows[0],card=a.card(row,'30D'),elements=descendants(card),svg=elements.find(e=>e.attrs.role==='img'&&String(e.attrs['aria-label']).includes('来源盈亏采样曲线'));assert.ok(svg);assert.match(svg.attrs['aria-label'],/首点 125 USDT，末点 -30 USDT/);assert.match(svg.attrs['aria-label'],/原值未归零，非逐笔成交或账户净值/);
 const line=svg.children.find(e=>e.attrs.points),pairs=line.attrs.points.split(' ').map(pair=>pair.split(',').map(Number));assert.equal(pairs.length,3);assert.equal(pairs[0][0],8);assert.equal(pairs[2][0],292);assert.ok(pairs[1][0]<50);assert.ok(pairs.flat().every(Number.isFinite));assert.match(content(card),/30D 盈亏 · USDT/);assert.doesNotMatch(content(card),/来源曲线未接入/);
 a.openDetail(row,'30D');assert.match(content(ids['detail-body']),/来源采样 3 点/);assert.match(content(ids['detail-body']),/曲线采集/);assert.match(content(ids['detail-body']),/不减首点、不拼接旧片段/);assert.equal(a.binanceChart(row,'30D').startAt,data.portfolios[0].chart.byPeriod['30D'].points[0].time);
});
await test('zero and one chart point, unsupported periods and Aoying never become synthetic lines',()=>{
 unifiedSetup();for(const count of [0,1]){const original=chartCollection(),points=original.portfolios[0].chart.byPeriod['30D'].points.slice(0,count);installChart(chartCollection(Date.now()-1000,points));const row=a.state.binanceRows[0],graph=a.binanceChartArea(row,'30D');assert.equal(descendants(graph).some(e=>e.attrs.role==='img'),false);assert.match(content(graph),count?/仅 1 个来源采样点/:/来源返回 0 个采样点/);a.openDetail(row,'30D');assert.match(content(ids['detail-body']),new RegExp('来源采样 '+count+' 点'));if(count)assert.match(content(ids['detail-body']),/来源唯一采样点.*125/);}
 const row=a.state.binanceRows[0],ref=a.state.binanceRows.find(r=>r.referenceOnly);const unsupported=a.binanceChartArea(row,'7D');assert.equal(a.binanceChart(row,'7D').status,'unavailable');assert.equal(descendants(unsupported).some(e=>e.attrs.role==='img'),false);assert.equal(a.binanceChart(ref,'30D').pointCount,0);assert.equal(descendants(a.binanceChartArea(ref,'30D')).some(e=>e.attrs.role==='img'),false);
});
await test('equal zero values and extreme finite PNL produce finite coordinates without altering values',()=>{
 unifiedSetup();const at=Date.now()-1000;for(const values of [[0,0],[10,10],[-1e308,1e308]]){const points=values.map((value,i)=>({time:new Date(at-2000+i*1000).toISOString(),value}));installChart(chartCollection(at,points));const row=a.state.binanceRows[0],graph=a.binanceChartArea(row,'30D'),line=descendants(graph).find(e=>e.attrs.points);assert.ok(line);const pairs=line.attrs.points.split(' ').map(p=>p.split(',').map(Number));assert.ok(pairs.flat().every(Number.isFinite));if(values[0]===values[1])assert.equal(pairs[0][1],pairs[1][1]);assert.equal(a.binanceChart(row,'30D').points[0].value,values[0]);assert.equal(a.binanceChart(row,'30D').points[1].value,values[1]);}
});
await test('chart time is independent from both positions and scalar performance and expires in an open dialog',()=>{
 unifiedSetup();const at=Date.now()-1000,data=chartCollection(at),old=new Date(at-3600001).toISOString();for(const f of data.portfolios){f.chart.byPeriod['30D'].lastAttemptAt=old;f.chart.byPeriod['30D'].lastSuccessAt=old;f.chart.byPeriod['30D'].evidence.receivedAt=old;f.chart.byPeriod['30D'].points=f.chart.byPeriod['30D'].points.map(p=>({...p,time:new Date(Date.parse(p.time)-3600001).toISOString()}));}installChart(data);assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').status,'stale');assert.equal(a.binanceView(a.state.binanceRows[0]).status,'ready');assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').status,'ready');assert.match(content(a.card(a.state.binanceRows[0],'30D')),/旧采样/);
 const original=Date.now;try{installChart(chartCollection(at));a.openDetail(a.state.binanceRows[0],'30D');Date.now=()=>at+3600001;a.reevaluatePositions();assert.match(content(ids['detail-body']),/上次成功样本，待更新/);assert.equal(a.binanceChart(a.state.detail,'30D').lastSuccessAt,new Date(at).toISOString());}finally{Date.now=original;}
});
await test('old, missing, invalid or rewritten chart cannot replace last-good samples even during a halt',async()=>{
 for(const scope of ['none','batch','account'])for(const kind of ['old','missing','invalid','failed-rewrite','same-success']){
 unifiedSetup();const original=installChart(),old=original.portfolios[0].chart.byPeriod['30D'];remoteBinance=chartCollection(Date.parse(original.generatedAt)+1000);const next=remoteBinance.portfolios[0].chart.byPeriod['30D'];
 if(scope==='batch')remoteBinance.source={refreshStopped:true,errorCode:'http_429'};else if(scope==='account'){remoteBinance.portfolios[0].source.refreshStopped=true;remoteBinance.portfolios[0].source.errorCode='http_429';}
 if(kind==='missing')delete remoteBinance.portfolios[0].chart;else if(kind==='invalid')next.points[0].value='bad';else {next.lastSuccessAt=kind==='old'?new Date(Date.parse(old.lastSuccessAt)-1).toISOString():old.lastSuccessAt;next.evidence.receivedAt=next.lastSuccessAt;next.points=structuredClone(old.points);next.points[0].value=999;if(kind==='failed-rewrite'){next.status='stale';next.errorCode='request_failed';}}
 await a.refreshBinance();const row=a.state.binanceRows[0];assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binanceChart(row,'30D').points[0].value,125);assert.equal(a.binanceChart(row,'30D').lastSuccessAt,old.lastSuccessAt);assert.equal(a.binanceChart(row,'30D').status,'stale');assert.equal(a.binanceView(row).refreshStopped,scope!=='none');assert.equal(JSON.parse(saved.get(a.publicCacheKeys.binance)).payload.portfolios[0].chart.byPeriod['30D'].points[0].value,125);
 }
});
await test('restricted and unknown visibility clear curve payload before rollback and persist after hydration',async()=>{
 for(const visibility of ['restricted','unknown']){unifiedSetup();const original=installChart();remoteBinance=structuredClone(original);remoteBinance.generatedAt=new Date(Date.parse(original.generatedAt)-1).toISOString();remoteBinance.portfolios[0].profile.visibility=visibility;remoteBinance.portfolios[0].source.status=visibility==='restricted'?'restricted':'unavailable';remoteBinance.portfolios[0].chart.byPeriod['30D'].points[0].value='private-invalid';await a.refreshBinance();assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').pointCount,0);assert.deepEqual(Object.keys(JSON.parse(saved.get(a.publicCacheKeys.binance)).payload.portfolios[0].chart.byPeriod),[]);a.state.binanceRows=[];a.state.binanceCollection=null;a.state.binanceText=null;a.hydratePublicSnapshots();assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').pointCount,0);}
});
await test('new chart timestamps alone cannot unlock hidden or stopped source safety',async()=>{
 for(const scope of ['restricted','account','batch']){unifiedSetup();const original=installChart();remoteBinance=structuredClone(original);if(scope==='restricted'){remoteBinance.portfolios[0].profile.visibility='restricted';remoteBinance.portfolios[0].source.status='restricted';}else if(scope==='account')remoteBinance.portfolios[0].source.refreshStopped=true;else remoteBinance.source={refreshStopped:true,errorCode:'http_429'};await a.refreshBinance();
 remoteBinance=structuredClone(original);remoteBinance.generatedAt=new Date(Date.parse(original.generatedAt)+1000).toISOString();const chart=remoteBinance.portfolios[0].chart.byPeriod['30D'];chart.lastAttemptAt=remoteBinance.generatedAt;chart.lastSuccessAt=remoteBinance.generatedAt;chart.evidence.receivedAt=remoteBinance.generatedAt;await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);if(scope==='restricted')assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').pointCount,0);else assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').status,'stale');}
});
await test('an older public response cannot revive hidden samples merely because it remains halted',async()=>{
 for(const visibility of ['unknown','restricted']){unifiedSetup();const original=installChart();remoteBinance=structuredClone(original);remoteBinance.portfolios[0].profile.visibility=visibility;remoteBinance.portfolios[0].source.status=visibility==='restricted'?'restricted':'unavailable';remoteBinance.portfolios[0].source.refreshStopped=true;await a.refreshBinance();assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').pointCount,0);
 remoteBinance=structuredClone(original);remoteBinance.generatedAt=new Date(Date.parse(original.generatedAt)+1000).toISOString();remoteBinance.portfolios[0].source.refreshStopped=true;await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.state.binanceRows[0].binance.profile.visibility,visibility);assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').pointCount,0);assert.equal(a.binancePerformance(a.state.binanceRows[0],'30D').roi,null);assert.equal(a.binanceView(a.state.binanceRows[0]).currentPositionCount,null);assert.deepEqual(Object.keys(JSON.parse(saved.get(a.publicCacheKeys.binance)).payload.portfolios[0].chart.byPeriod),[]);
 }
});
await test('equivalent ISO success timestamps cannot disguise a rewritten successful curve',async()=>{
 unifiedSetup();const at=Math.floor((Date.now()-1000)/1000)*1000,original=installChart(chartCollection(at)),old=original.portfolios[0].chart.byPeriod['30D'];remoteBinance=chartCollection(at+1000);const next=remoteBinance.portfolios[0].chart.byPeriod['30D'];next.lastSuccessAt=old.lastSuccessAt.replace('.000Z','Z');next.evidence.receivedAt=next.lastSuccessAt;next.points=structuredClone(old.points);next.points[0].value=999;assert.equal(Date.parse(next.lastSuccessAt),Date.parse(old.lastSuccessAt));assert.notEqual(next.lastSuccessAt,old.lastSuccessAt);
 await a.refreshBinance();assert.equal(a.state.binanceReadFailed,true);assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').points[0].value,125);assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').lastSuccessAt,old.lastSuccessAt);assert.equal(a.binanceChart(a.state.binanceRows[0],'30D').status,'stale');
});
await test('independent Aoying public performance participates in default Binance ROI ranking',()=>{
 unifiedSetup();context.BooksReferenceData=require('../trader/reference-data.js');const bundle={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../trader/aoying-history.js'),'utf8'),bundle);context.BooksAoyingHistory=bundle.BooksAoyingHistory;
 ids.exchange.value='Binance';ids.sort.value='roi';ids.period.value='30D';a.render();assert.equal(ids.leaders.children.length,a.state.binanceRows.length);assert.match(content(ids.leaders.children[0]),/熬鹰资本/);assert.match(content(ids.leaders.children[1]),/暂无已核实收益率/);const r=a.state.binanceRows.find(x=>x.accountId==='5075281354358777856');assert.equal(a.sortValue(r,'30D','roi'),bundle.BooksAoyingHistory.performance.roi);assert.equal(a.binanceView(r).currentPositionCount,null);assert.equal(a.binanceChart(r,'30D').pointCount,30);
});
await test('an explicit Aoying cumulative link stays cumulative and leaves unsupported metrics blank',()=>{
 const previousURL=location.href;let shown;
 context.BooksBinancePublicRecords=require('../trader/public-executions.js');
 context.BooksTradeAnalysis={dispose(){},render(_,value){shown=value;}};
 try{
   location.href='https://example.com/trader/?account=5075281354358777856&detailExchange=Binance&detailPeriod=ALL&q=%E7%86%AC%E9%B9%B0';
   a.readURL();assert.equal(a.openLinkedAccount(true),true);
   const params=new URL(location.href).searchParams;
   assert.equal(shown.period,'ALL');assert.equal(shown.analysisPeriods.includes('ALL'),true);
   assert.equal(shown.metrics?.roi??null,null);assert.equal(shown.curve.pointCount,0);
   assert.equal(params.get('detailPeriod'),'ALL');assert.equal(params.get('q'),'熬鹰');
   assert.equal(ids['public-detail-context'].textContent,'累计 · 业绩时间未提供');assert.doesNotMatch(ids['public-detail-context'].textContent,/已切换/);
   shown.setPeriod('365D');assert.equal(shown.period,'365D');
   assert.equal(a.binancePerformance(a.state.detail,'365D').fullPeriod,false);assert.equal(shown.metrics.roi,null);assert.equal(shown.metrics.periodInvalid,true);assert.equal(shown.curve.pointCount,0);assert.equal(context.BooksReferenceData.chart(context.BooksAoyingHistory,a.state.detail.accountId,'365D').pointCount,365);
   shown.setPeriod('7D');assert.equal(shown.period,'7D');assert.equal(new URL(location.href).searchParams.get('detailPeriod'),'7D');
 }finally{
   location.href=previousURL;delete context.BooksTradeAnalysis;delete context.BooksBinancePublicRecords;filters();
 }
});
await test('search finds Aoying by name and exact public ID without switching away from ROI',()=>{
 for(const query of ['熬鹰','5075281354358777856']){ids.search.value=query;a.render();assert.equal(ids.leaders.children.length,1);assert.match(content(ids.leaders),/熬鹰资本/);assert.equal(ids.sort.value,'roi');}
});
await test('search keeps a missing-period identity visible without borrowing monthly performance',()=>{
 ids.period.value='90D';ids.search.value='熬鹰';a.render();assert.equal(ids.leaders.children.length,1);assert.doesNotMatch(content(ids.leaders),/95\.90|95\.9%/);assert.match(ids['sort-hint'].textContent,/不计入收益率排名/);ids.search.value='not-a-registered-account';const before=binanceFetches;a.render();assert.doesNotMatch(content(ids.leaders),/熬鹰资本/);assert.match(content(ids.leaders),/没有符合条件的账户/);assert.equal(binanceFetches,before);
 delete context.BooksReferenceData;delete context.BooksAoyingHistory;
});
await test('card name opens public research and unavailable owner actions explain the selected account',()=>{
 const r=a.state.binanceRows.find(x=>x.accountId==='5075281354358777856');a.state.cardControls=[];a.card(r,'30D');const controls=a.state.cardControls.at(-1);
 assert.equal(controls.detailButton.textContent,r.name);
 if(!a.privateLeaderRoutingReady)assert.equal(controls.followLink.href,undefined);
 const unavailable=a.privateCardActions(r,false);
 for(const [control,label] of [[unavailable.paperLink,'模拟'],[unavailable.followLink,'跟单']]){
   assert.equal(control.href,undefined);assert.equal(control.type,'button');assert.equal(control.attrs['aria-haspopup'],'dialog');
   const previous=location.href;control.click();const dialog=document.body.children.at(-1);
   assert.equal(dialog.open,true);assert.equal(dialog.children[0].textContent,r.name+' · '+label);
   assert.equal(dialog.attrs['aria-labelledby'],dialog.children[0].id);assert.equal(dialog.attrs['aria-describedby'],dialog.children[1].id);
   assert.equal(dialog.children[1].textContent,'账户设置暂不可用，请稍后重试。');assert.equal(dialog.children[2],document.activeElement);
   dialog.children[2].click();assert.equal(dialog.open,false);assert.equal(location.href,previous);
 }
 controls.detailButton.click();assert.equal(a.state.detail.accountId,r.accountId);for(const tab of ['paper','follow','api']){a.activateDetailTab(tab);assert.equal(a.state.tab,'analysis');}
 a.card({...r,_local:true},'30D');assert.equal(a.state.cardControls.at(-1).followLink,undefined);
});
await test('enabled owner actions URL-encode only the selected public account and mode',()=>{
 const r={...a.state.binanceRows[0],name:'甲 & 乙#?mode=other'},actions=a.privateCardActions(r,true);
 for(const [mode,link,title] of [['paper',actions.paperLink,'模拟'],['follow',actions.followLink,'跟单']]){
   const url=new URL(link.href);assert.equal(url.origin,'https://books-private-follow.rr7jp4d56w.chatgpt.site');assert.equal(url.pathname,'/');assert.equal(url.hash,'');assert.deepEqual(Object.fromEntries(url.searchParams),{exchange:'Binance',sourceAccountId:r.accountId,name:r.name,mode});assert.equal(link.rel,'noopener noreferrer');assert.equal(link.textContent,title);
 }
 assert.equal(a.privateCardActions({...r,accountId:'https://example.com/'},true),null);
 assert.equal(a.privateCardActions({...r,_local:true},true),null);
});
await test('cards omit repeated position warnings while the source notice preserves stale state',()=>{
 const before={source:a.state.source,lastReadFailed:a.state.lastReadFailed,positionExclusions:a.state.positionExclusions};const exchange=ids.exchange.value;ids.exchange.value='Hyperliquid';try{const f=qualify(published,Date.now()-3700000),rows=a.validate(f);a.state.source=a.validateSource(f,rows);a.state.lastReadFailed=false;a.state.positionExclusions={};const r=rows[0];assert.doesNotMatch(content(a.card(r,'7D')),/当前仓位未知|上次持仓|核验时持仓|快照过期|北京时间/);a.renderSource();assert.match(ids['position-notice'].textContent,/核验已过期.*当前仓位未知/);assert.match(ids['position-notice'].textContent,/详情查看/);assert.equal(a.currentHolding(r),false);a.state.lastReadFailed=true;assert.doesNotMatch(content(a.card(r,'7D')),/快照读取失败|当前仓位未知/);a.renderSource();assert.match(ids['position-notice'].textContent,/快照读取失败/);}finally{ids.exchange.value=exchange;Object.assign(a.state,before);}
});
await test('Bitget and OKX details render controlled visible, protected and hidden position states',async()=>{
 const read=rel=>JSON.parse(fs.readFileSync(path.resolve(__dirname,'../trader',rel),'utf8'));
 const bitget=context.BooksBitgetPeriodData=require('../trader/bitget-period-data.js');
 const okx=context.BooksOKXPeriodData=require('../trader/okx-period-data.js');
 require('../trader/okx-trades.js').parse(read('okx/trades.json'));
 const bg=bitget.parse(read('bitget/period-returns.json')),ox=okx.parse(read('okx/period-returns.json'));
 const real=(r,adapter,group)=>({...adapter.trader(r),activity:group,windows:{},positions:[],points:[],orders:[]});
 const captured=new Date(Date.now()-1000).toISOString(),opened=new Date(Date.now()-7200000).toISOString(),closed=new Date(Date.now()-3600000).toISOString();
 const position={symbol:'SYNTHETIC-OPEN',side:'long',openedAt:opened,entryPrice:100,markPrice:105,quantity:2,leverage:3,unit:'TEST',currency:'USDT',unrealizedPnl:10};
 const historical={...position,symbol:'SYNTHETIC-CLOSE',closedAt:closed,exitPrice:105,realizedPnl:10};
 const history={status:'ready',fetchedAt:captured,rows:[historical],hasMore:false,pagesFetched:1,truncated:false};
 const visible=structuredClone(bg.accounts[0]);
 visible.performance['30D']={...(visible.performance['30D']||visible.performance['90D']),roi:12,pnl:100,mdd:8,winRate:50,sourceAsOf:captured,lastSuccessAt:captured,curve:[{time:opened,value:0},{time:closed,value:12}]};
 visible.activity={...visible.activity,positions:{status:'ready',fetchedAt:captured,rows:[position],publicDelayMinutes:60},history};
 const b=real(visible,bitget,visible.activity);
 a.selectPlatform('Bitget');assert.ok(ids['position-notice'].hidden);assert.doesNotMatch(content(ids.status),/Hyperliquid/);assert.ok(ids['source-summary'].hidden);
 const shown=a.card(b,'30D');assert.match(content(shown),/同期盈亏 USD/);assert.match(content(shown),/来源回撤/);assert.match(content(shown),/来源累计收益率（日点）/);assert.match(content(shown),/历史仓位/);
 assert.match(content(shown),/来源：Bitget 公开资料/);assert.match(content(shown),/30D 收益采集：/);assert.match(content(shown),/持仓快照.*采集.*来源标注延迟 60 分钟/);
 const unknownDelay=structuredClone(visible);delete unknownDelay.activity.positions.publicDelayMinutes;
 assert.match(content(a.card(real(unknownDelay,bitget,unknownDelay.activity),'30D')),/来源延迟未标注/);
 const missingYear=structuredClone(visible);delete missingYear.performance['365D'];
 a.openDetail(real(missingYear,bitget,missingYear.activity),'365D');assert.equal(a.state.window,'365D');assert.match(content(ids['detail-body']),/365D 暂无可核实/);assert.doesNotMatch(content(ids['detail-body']),/Bitget 90D 收益率/);
 a.openDetail(b,'30D');
 assert.match(content(ids['detail-body']),/已平仓样本分析/);assert.match(content(ids['detail-overview']),/Bitget.*持仓快照/);
 a.activateDetailTab('positions');assert.match(content(ids['detail-body']),new RegExp(visible.activity.history.rows[0].symbol));assert.match(content(ids['detail-body']),/已平仓仓位/);
 a.activateDetailTab('live');assert.match(content(ids['detail-body']),new RegExp(visible.activity.positions.rows[0].symbol));assert.match(content(ids['detail-body']),/延迟约 1 小时/);
 a.activateDetailTab('orders');assert.equal(a.state.tab,'live');
 const shielded=structuredClone(visible);shielded.activity.positions={status:'restricted',fetchedAt:captured,rows:[]};
 a.openDetail(real(shielded,bitget,shielded.activity),'30D');assert.match(content(ids['detail-body']),/策略保护/);a.activateDetailTab('live');assert.equal(a.state.tab,'analysis');
 const hidden={positions:{status:'partial',fetchedAt:captured,hiddenCount:3,rows:[]},history,orders:{status:'unsupported',fetchedAt:captured,rows:[]}};
 const record=ox.accounts[0];
 assert.match(content(a.card(real(record,okx,hidden),'90D')),/来源：OKX 公开资料.*收益采集：.*来源隐藏了 3 条明细.*采集/);
 a.selectPlatform('OKX');assert.ok(ids['position-notice'].hidden);assert.match(ids.status.textContent,/OKX/);
 a.openDetail(real(record,okx,hidden),'90D');assert.match(content(ids['detail-overview']),/来源隐藏了 3 条明细/);assert.doesNotMatch(content(ids['detail-overview']),/敞口.*0/);assert.match(content(ids['detail-body']),/来源隐藏了 3 条明细/);a.activateDetailTab('positions');assert.match(content(ids['detail-body']),/SYNTHETIC-CLOSE/);
 delete context.BooksBitgetPeriodData;delete context.BooksOKXPeriodData;
});
await test('ROI ordering retains accounts with missing selected-period returns across platforms',()=>{
 unifiedSetup();const bitget=context.BooksBitgetPeriodData=require('../trader/bitget-period-data.js'),okx=context.BooksOKXPeriodData=require('../trader/okx-period-data.js');
 const read=rel=>JSON.parse(fs.readFileSync(path.resolve(__dirname,'../trader',rel),'utf8'));
 const b=structuredClone(bitget.parse(read('bitget/period-returns.json')).accounts[0]),o=structuredClone(okx.parse(read('okx/period-returns.json')).accounts[0]);
 delete b.performance['7D'];delete o.performance['7D'];
 const bg={...bitget.trader(b),activity:b.activity,windows:{},positions:[],points:[],orders:[]},ox={...okx.trader(o),windows:{},positions:[],points:[],orders:[]};
 const hl=a.state.rows.find(a.isPublicAccount),missing={...hl,id:hl.id+'-missing',name:'SYNTHETIC MISSING',windows:{...hl.windows,'7D':undefined}};
 const binance=a.state.binanceRows.find(r=>!r.referenceOnly);assert.ok(Number.isFinite(a.sortValue(hl,'7D','roi')));
 try{
  filters();ids.period.value='7D';a.state.rows=[bg,missing,ox,binance,hl];const before=analyticsCalls.portfolios.length;a.render();
  assert.equal(ids.leaders.children.length,5);
  const ranked=a.state.cardControls.map(v=>a.sortValue(v.r,'7D','roi'));
  assert.ok(Number.isFinite(ranked[0]));assert.ok(ranked.slice(1).every(v=>v==null||v<=ranked[0]));
  assert.equal(a.sortValue(missing,'7D','roi'),null);assert.match(content(ids.leaders),/收益率 · 暂缺/);
  const missingView=a.state.analyticsViews.find(v=>v.kind==='card'&&v.r.id===missing.id);assert.equal(missingView.roi.hidden,true);assert.equal(missingView.roiLabel.hidden,false);
  assert.match(content(ids.leaders),/7D 暂无已核验收益率/);assert.match(ids['sort-hint'].textContent,/缺数.*列在其后/);
  assert.equal(analyticsCalls.portfolios.length,before);
  for(const [exchange,id] of [['Hyperliquid',missing.id],['Binance',binance.id],['OKX',ox.id],['Bitget',bg.id]]){
   ids.exchange.value=exchange;a.render();assert.ok(a.state.cardControls.some(v=>v.r.id===id),exchange+' missing-period account remains visible');
  }
 }finally{delete context.BooksBitgetPeriodData;delete context.BooksOKXPeriodData;}
});
await test('official OKX and Bitget ROI and PnL controls use their source series; Bitget capital stays in its own units',async()=>{
 const read=pathName=>fs.readFileSync(path.join(__dirname,'../trader',pathName));
 const bitget=require('../trader/bitget-period-data.js'),okx=require('../trader/okx-period-data.js');
 const saved=context.fetch;context.crypto=require('node:crypto').webcrypto;context.TextDecoder=TextDecoder;
 const find=(element,predicate)=>{if(predicate(element))return element;for(const item of element.children||[]){const child=find(item,predicate);if(child)return child;}};
 try{
   const seenCurves=[];
   context.BooksDetailPerformanceCurve={mount(_,points,options){seenCurves.push({points,options});return points.length>=2;}};
   context.BooksBitgetPeriodData=bitget;context.BooksOKXPeriodData=okx;
   context.fetch=async url=>{const bytes=read(url);return {ok:true,headers:{get:()=>String(bytes.length)},arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};};
   for(const [exchange,adapter] of [['bitget',bitget],['okx',okx]]){
     const row=adapter.parse(JSON.parse(read(exchange+'/period-returns.json'))).accounts[0];
     const r={...adapter.trader(row),activity:row.activity,windows:{},positions:[],points:[],orders:[]};a.openDetail(r,'30D');
     const view=find(ids['detail-body'],x=>x.className==='ta-analysis-section detail-performance-panel'&&x.children.some(child=>child.className==='lead-metric-switch'));
     const controls=find(view,x=>x.attrs['aria-label']==='官方日线指标');
     assert.equal(controls.className,'lead-metric-switch');assert.equal(controls.attrs.role,'group');
     assert.equal(find(view,x=>x.className==='period-switch'),undefined);
     const periodGroup=find(ids['detail-body'],x=>x.className==='period-switch');assert.equal(periodGroup.attrs['aria-label'],'收益统计周期');
     if(exchange==='okx')for(let i=0;i<40&&!find(view,x=>x.textContent==='盈亏');i++)await new Promise(res=>setTimeout(res,2));
     const pnl=find(view,x=>x.textContent==='盈亏');assert.ok(pnl);pnl.click();assert.match(content(view),exchange==='bitget'?/来源累计盈亏（日点）/:/来源盈亏曲线/);
     assert.equal(seenCurves.at(-1).options.unit,r.currency);
     assert.equal(seenCurves.at(-1).points.at(-1).value,row.performance['30D'].pnlCurve?.at(-1)?.value??row.performance['30D'].pnl);
     find(view,x=>x.textContent==='收益率').click();
     assert.equal(seenCurves.at(-1).options.unit,'%');
     assert.match(content(view),exchange==='bitget'?/来源累计收益率（日点）/:/来源收益率曲线/);
     if(exchange==='bitget'){
       assert.match(content(ids['detail-body']),/组合资产与资金调拨/);assert.match(content(ids['detail-body']),/组合净值.*USD/);
       assert.match(content(ids['detail-body']),/USDT/);assert.match(content(ids['detail-body']),/调拨凭证/);
     }
   }
 }finally{context.fetch=saved;delete context.BooksDetailPerformanceCurve;delete context.BooksBitgetPeriodData;delete context.BooksOKXPeriodData;}
});
await test('Aoying distinguishes hidden official holdings and never reads third-party archives',()=>{
 const before=context.fetch,requests=[];
 try{
   context.BooksReferenceData=require('../trader/reference-data.js');
   vm.runInContext(fs.readFileSync(path.join(__dirname,'../trader/aoying-history.js'),'utf8'),context);
   context.BooksAoyingPublicArchive={parse(){throw Error('old archive adapter must not be used');}};
   context.fetch=(url,...options)=>{requests.push(url);return before(url,...options);};
   const r=a.state.binanceRows.find(r=>r.accountId==='5075281354358777856');a.openDetail(r,'30D');
   assert.equal(a.binanceView(r).currentPositionCount,null);
   assert.match(content(ids['detail-overview']),/持仓概览.*币安未公开当前仓位/);
   assert.doesNotMatch(content(ids['detail-overview']),/AlphaFox|第三方公开档案|最后观测持仓/);
   a.activateDetailTab('live');assert.equal(a.state.tab,'analysis');
   assert.deepEqual(requests,[]);
   for(const name of ['index.html','trade-analysis.js','plaza.js']){
     assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'../trader',name),'utf8'),/AlphaFox|BooksAoyingPublicArchive|aoying-public-archive/i);
   }
 }finally{context.fetch=before;delete context.BooksAoyingPublicArchive;delete context.BooksReferenceData;}
});
await test('OKX and Bitget preserve explicit cumulative selections and allow recorded periods',()=>{
 const read=rel=>JSON.parse(fs.readFileSync(path.resolve(__dirname,'../trader',rel),'utf8'));
 context.BooksOKXPeriodData=require('../trader/okx-period-data.js');
 context.BooksBitgetPeriodData=require('../trader/bitget-period-data.js');
 try{
   for(const [adapter,file,name,expected] of [
     [context.BooksOKXPeriodData,'okx/period-returns.json','CchrisBbtc','90D'],
     [context.BooksBitgetPeriodData,'bitget/period-returns.json','盗野','365D']
   ]){
     const account=adapter.parse(read(file)).accounts.find(row=>row.name===name);
     const row={...adapter.trader(account),windows:{},positions:[],orders:[],points:[]};
     a.openDetail(row,'ALL');
     const switches=descendants(ids['detail-body']).find(element=>element.className==='period-switch');
     assert.equal(a.state.window,'ALL');
     assert.ok(switches.children.some(child=>child.textContent==='累计'&&child.attrs['aria-pressed']==='true'));
     assert.equal(a.publicPerformance(row,'ALL')?.roi??null,null);
     assert.doesNotMatch(ids['public-detail-context'].textContent,/已切换/);
     a.openDetail(row,expected);assert.equal(a.state.window,expected);assert.ok(a.publicPerformance(row,expected));
   }
 }finally{delete context.BooksOKXPeriodData;delete context.BooksBitgetPeriodData;}
});
await test('mk4 opens via its verified research address without joining the ranked or live portfolio set',()=>{
 const address='0x77375a8c9d13bf79afb2a87f1b0ac1dfd5f5bf66';
 location.href='https://example.com/trader/?exchange=Hyperliquid&account='+address+'&period=30D';
 a.readURL();a.openLinkedAccount(true);assert.equal(a.state.detail.name,'mk4');assert.equal(a.state.detail.accountId,address);assert.ok(a.canReadLive(a.state.detail));
 assert.equal(a.state.detail.windows['30D'],undefined);assert.ok(!a.state.rows.some(r=>r.id==='research-'+address));
 a.openDetail(a.state.detail,'ALL');assert.equal(a.state.window,'ALL');
 assert.equal(a.publicPerformance(a.state.detail,'ALL'),null);
 assert.equal(ids['public-detail-context'].textContent,'累计 · 业绩时间未提供');
 assert.doesNotMatch(ids['public-detail-context'].textContent,/已切换至/);
});
await test('Aoying same-origin polling accepts an updated archive, rejects corrupt data and stops on refusal',async()=>{
 const oldFetch=context.fetch,refs=require('../trader/reference-data.js'),box={};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../trader/aoying-history.js'),'utf8'),box);
 const known=box.BooksAoyingHistory;
 context.BooksReferenceData=refs;context.BooksAoyingHistory=known;
 let reads=0;
 const reply=(body,status=200)=>{context.fetch=async (url,options)=>{
  assert.equal(url,'binance/aoying-reference.json');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-cache');
  reads++;return new Response(JSON.stringify(body),{status});
 };};
 try{
  const next=structuredClone(known);
  next.profile.fetchedAt=next.latestPublicFetchAt=new Date(Date.parse(known.latestPublicFetchAt)+1000).toISOString();
  reply(next);await a.refreshAoyingReference();
  assert.equal(context.BooksAoyingHistory.latestPublicFetchAt,next.latestPublicFetchAt);
  const accepted=context.BooksAoyingHistory;
  reply({...next,portfolioId:'wrong'});await a.refreshAoyingReference();assert.equal(context.BooksAoyingHistory,accepted);
  reply({},429);await a.refreshAoyingReference();await a.refreshAoyingReference();
  assert.equal(context.BooksAoyingHistory,accepted);assert.equal(reads,3);
 }finally{context.fetch=oldFetch;delete context.BooksReferenceData;delete context.BooksAoyingHistory;}
});
console.log(`${passed} logic and DOM-model tests passed. Synthetic fixtures stay local; the published feed is checked separately.`);
})().catch(e=>{console.error(e);process.exitCode=1;});

require('./position-history-view-unit.cjs');
require('./paper-ui-unit.cjs');
require('./follow-privacy-unit.cjs');
require('./floating-pnl-unit.cjs');
