"""Local resource, document semantics and truthful-preview regression checks."""
from pathlib import Path
from lxml import html
from urllib.parse import urlsplit, unquote, parse_qs
import hashlib,json,re,math
from datetime import datetime
root=Path(__file__).resolve().parents[1]
checks=0

def check(ok,msg):
 global checks
 assert ok,msg
 checks+=1

excluded_dirs={'_source','private-follow','control','node_modules','audit','.git','work'}
pages=sorted(p for p in root.rglob('*.html') if not excluded_dirs.intersection(p.relative_to(root).parts))
nav_destinations=[('市场总览','index.html'),('A股选股','screening/index.html'),('美股选股','us.html'),('带单员广场','trader/index.html'),('公司研究','research.html'),('交易员研习','academy/index.html'),('研究工具','tools.html')]
ui_baseline=json.loads((root/'audit/ui-baseline.json').read_text())['files']
source_manifest=json.loads((root/'academy/source-manifest.json').read_text())
legacy_reader_pages={f'academy/{slug}/index.html' for slug in source_manifest['readers'] if slug!='laoemo'}
check(source_manifest['repository']=='suoha888/Trader-Archives' and source_manifest['commit']=='5e18e9a752719264508dc00be093e75c8b7f1824','reader runtime assets retain the published pinned upstream')
source_assets={}
for record in source_manifest['files']:
 path=Path(record['path']); parts=path.parts[1:] if path.parts[0]=='_source' else path.parts
 check(not path.is_absolute() and '..' not in path.parts and parts[0] in source_manifest['readers'] and path.suffix.lower() not in {'.js','.css'},f'raw reader asset is scoped separately from UI code: {path}')
 check(isinstance(record['bytes'],int) and record['bytes']>0 and bool(re.fullmatch('[0-9a-f]{64}',record['sha256'])) and bool(re.fullmatch('[0-9a-f]{40}',record['gitBlobSha'])),f'raw reader asset has pinned size and digests: {path}')
 source_assets[(root/'academy'/path).resolve()]=record
check(len(source_assets)==len(source_manifest['files']) and len(source_manifest['readers'])==16,'reader asset manifest has sixteen readers and unique paths')
for name,record in ui_baseline.items():
 target=root/name
 check(target.is_file() and len(target.read_bytes())==record['bytes'] and hashlib.sha256(target.read_bytes()).hexdigest()==record['sha256'],f'published UI baseline retained: {name}')

def local_target(page,url):
 path=unquote(url.path)
 target=(root/path.lstrip('/') if path.startswith('/') else page.parent/path) if path else page
 return (target/'index.html' if target.is_dir() else target).resolve()

def local_asset(target):
 record=source_assets.get(target)
 if target.is_file():
  if record:check(target.stat().st_size==record['bytes'] and hashlib.sha256(target.read_bytes()).hexdigest()==record['sha256'],f'installed reader asset matches pinned source: {target}')
  return True
 return record is not None
attribution_counts={'index.html':4,'a-shares.html':1,'screening/index.html':0,'chart.html':1}
for p in pages:
 tree=html.fromstring(p.read_text())
 ids=tree.xpath('//@id')
 check(len(ids)==len(set(ids)),f'{p.name}: duplicate IDs')
 for node in tree.xpath('//*[@href or @src]'):
  ref=node.get('href') or node.get('src');u=urlsplit(ref)
  if u.scheme or u.netloc:continue
  if u.path.startswith('/api/'):continue  # Covered by server route tests, not static files.
  target=local_target(p,u)
  check(local_asset(target),f'{p}: missing undeclared local resource {ref}')
  if u.fragment and target.suffix.lower()=='.html' and target.is_file():
   targettree=html.fromstring(target.read_text());check(bool(targettree.xpath('//*[@id=$id]',id=unquote(u.fragment))),f'{p}: missing fragment {ref}')
 attributions=tree.xpath('//*[@data-books-attribution or contains(concat(" ",normalize-space(@class)," ")," tradingview-widget-copyright ") or contains(concat(" ",normalize-space(@class)," ")," books-market-credit ")]')
 check(len(attributions)==attribution_counts.get(str(p.relative_to(root)),0),f'{p}: attribution nodes match the providers still mounted on this page')
 if p==root/'index.html':
  check(len(tree.xpath('//a[@href="#market-insights" and normalize-space(.)="浏览研究信号"]'))==1 and len(tree.xpath('//details[@id="home-research"]//*[@id="market-insights"]'))==1,'home research link reaches the content inside the mobile disclosure')
  for container,url in [('//article[@data-pulse="macro"]','https://www.tradingview.com/news/top-providers/tradingview/'),('//section[@aria-labelledby="market-a"]','https://www.tradingview.com/markets/stocks-china/'),('//section[@aria-labelledby="market-us"]','https://www.tradingview.com/markets/stocks-usa/'),('//section[@aria-labelledby="market-crypto"]','https://www.tradingview.com/markets/cryptocurrencies/')]:
   check(len(tree.xpath(container+'//*[@data-books-attribution]//a[@href=$url]',url=url))==1,f'{p}: current market module retains its original attribution {url}')
 if p==root/'us.html':
  check(len(tree.xpath('//*[@id="us-market-source" and not(@hidden) and @href="https://www.tradingview.com/markets/stocks-usa/"]'))==1,'US market source credit is visible and linkable')
 for node in attributions:
  if 'data-home-movers-source' in node.attrib:
   check('hidden' not in node.attrib and node.text_content().strip().endswith('by TradingView'),f'{p}: native hot-list attribution remains visible')
   check(bool(node.xpath('.//a[@href="https://www.tradingview.com/markets/stocks-china/"]')),f'{p}: native hot-list source link retained')
   continue
  check('hidden' in node.attrib and 'data-books-attribution' in node.attrib,f'{p}: user-hidden duplicate caption preserved')
  check(not node.xpath('ancestor::*[@id="chart-widget" or contains(concat(" ",normalize-space(@class)," ")," feed-widget-area ")]'),f'{p}: attribution outside provider and retry hosts')
  check(bool(node.xpath('.//a[@href]')) and bool(node.text_content().strip()),f'{p}: original attribution text and link retained')
 visible_text=' '.join(tree.xpath('//body//text()[not(ancestor::script) and not(ancestor::style) and not(ancestor::*[@hidden])]'))
 # Provider frames supply their own native branding; duplicate site captions stay hidden.
 if not tree.xpath('//body[contains(@class,"books-shell")]'):continue
 check(len(tree.xpath('//main'))==1,f'{p}: one main landmark')
 check(len(tree.xpath('//h1'))==1,f'{p}: one page heading')
 check(len(tree.xpath('//script[contains(@src,"books-shell.js")]'))==1,f'{p}: shared navigation loaded once')
 navs=tree.xpath('//nav[contains(concat(" ",normalize-space(@class)," ")," books-nav ")]')
 check(len(navs)==1,f'{p}: one shared navigation landmark')
 links=navs[0].xpath('.//a')
 if str(p.relative_to(root)) in legacy_reader_pages:
  retired=navs[0].xpath('./a[@href="../../screening/history.html" and normalize-space(.)="历史研究" and not(@aria-current)]')
  check(len(retired)<=1 and (not retired or bool(tree.xpath('//link[contains(@href,"/desk-skin.css?")]'))),f'{p}: legacy reader navigation has the shared no-script stylesheet')
  links=[a for a in links if a not in retired]
 check([(a.text_content().strip(),str((p.parent/urlsplit(a.get('href')).path).resolve().relative_to(root))) for a in links]==nav_destinations+([("账户中心","account.html")] if p==root/"account.html" else []),f'{p}: common navigation names and destinations remain aligned')
 check(len(navs[0].xpath('.//a[@aria-current="page" or @aria-current="location"]'))==1,f'{p}: one active navigation destination')
 for name in ('books-shell.js','books-ui.css'):
  refs=tree.xpath('//*[@src or @href]/@src | //*[@src or @href]/@href')
  matching=[ref for ref in refs if urlsplit(ref).path.rsplit('/',1)[-1]==name]
  check(len(matching)==1 and parse_qs(urlsplit(matching[0]).query).get('v',[''])[0] in ui_baseline[name]['versions'],f'{p}: loads the pinned published shared {name} exactly once')
 check(bool(tree.xpath('//a[contains(@class,"skip")]')),f'{p}: keyboard bypass exists')
 if p not in {root/'academy/index.html',root/'trader/bitget-book-demo.html'}:
  check(bool(tree.xpath('//meta[@http-equiv="Content-Security-Policy"]')),f'{p}: CSP retained')
 frames=tree.xpath('//*[@id="index-ticker"]/iframe')
 if p.name=='company-dossier.html':
  check(not tree.xpath('//iframe | //script[starts-with(@src,"http")]'), 'personal API key page only runs local code')
  links=tree.xpath('//nav[@id="index-ticker"]/a/@href')
  check(len(links)==4 and all(urlsplit(link).path=='chart.html' for link in links),'personal API key page has four local index chart links')
 elif p==root/'tools.html':
  check(not frames,'research tool directory has no scrolling market feed')
 else:
  check(len(frames)==1 and (p.parent/urlsplit(frames[0].get('src')).path).resolve()==root/'market-strip.html',f'{p}: one shared local ticker')
 for table in tree.xpath('//table'):
  columns=len(table.xpath('.//thead/tr[1]/th'))
  for td in table.xpath('.//tbody/tr/td[@colspan]'):check(int(td.get('colspan'))==columns,f'{p}: empty row matches {columns} columns')
 for section in tree.xpath('//section[contains(concat(" ",@class," ")," public-feed ") and not(contains(concat(" ",@class," ")," stock-public-market "))]'):
  if p==root/'crypto.html' and section.get('data-local-feed')=='crypto':
   check(len(section.xpath('.//*[@data-crypto-feed and @data-scope="full"]'))==1,f'{p}: full Bitget feed')
   check(bool(section.xpath('.//header/a[starts-with(@href,"https://www.bitget.com/")]')),f'{p}: Bitget attribution')
   check(bool(section.xpath('.//nav/a[contains(@href,"BITGET%3ABTCUSDT")]')),f'{p}: native crypto chart navigation')
   continue
  configs=section.xpath('.//script[@data-feed-config]');check(len(configs)==1,f'{p}: one feed config')
  config=json.loads(configs[0].text)
  for cls in ['feed-status','feed-source']:
   check(len(section.xpath('.//*[contains(concat(" ",@class," "),$cls)]',cls=' '+cls+' '))==1,f'{p}: feed {cls}')
  retries=section.xpath('.//button[contains(concat(" ",@class," ")," feed-retry ")]')
  check(len(retries)==(0 if p==root/'index.html' else 1),f'{p}: only full market pages offer manual retry')
  check(not section.xpath('.//*[contains(concat(" ",@class," ")," feed-toggle ")]'),f'{p}: removed persistent collapse control')
  check(bool(section.xpath('.//div[contains(@class,"feed-controls")][@hidden]')),f'{p}: recovery controls hidden before JS')
  check(bool(section.xpath('.//details[contains(@class,"symbol-shortcuts")][@hidden]')),f'{p}: direct chart fallback initially hidden')
  check(len(section.xpath('.//div[@data-books-attribution][@hidden]'))==1,f'{p}: duplicate market caption stays hidden')
  check(not section.xpath('.//script[@src]'),f'{p}: provider mounted only by recovery code')
  check('largeChartUrl' in config,f'{p}: stays in site charts')
  check(bool(section.xpath('.//details[contains(@class,"symbol-shortcuts")]')),f'{p}: direct chart fallback')
  check(bool(tree.xpath('//script[contains(@src,"market-feed-status.js")]')),f'{p}: recovery code included')
chart_source=(root/'chart.js').read_text()
supported=set(re.findall(r"['\"]([A-Z0-9]+:[A-Z0-9]+)['\"]",chart_source))
for p in pages:
 tree=html.fromstring(p.read_text())
 for link in tree.xpath('//a[@href]'):
  q=parse_qs(urlsplit(link.get('href')).query)
  if 'tvwidgetsymbol' in q:
   requested=q['tvwidgetsymbol'][0]
   dynamic_a=bool(re.fullmatch(r'(?:SSE|SZSE):\d{6}',requested))
   dynamic_us=bool(re.fullmatch(r'(?:NASDAQ|NYSE|AMEX):[A-Z][A-Z0-9]*(?:[.-][A-Z0-9]+)?',requested)) and len(requested.split(':')[1])<=20
   check(requested in supported or dynamic_a or dynamic_us,f'{p}: unsupported chart link {requested}')
feed=json.loads((root/'trader/feed.json').read_text())
check(feed.get('schemaVersion')==1 and feed.get('status') in ('ready','unavailable'), 'public feed declares readiness or a truthful failure')
rows=feed.get('traders',[]); source=feed.get('source',{})
check(isinstance(rows,list) and 0<=len(rows)<=200 and len((root/'trader/feed.json').read_bytes())<2097152, 'bounded public-account snapshot permits verified empty results')
check(source.get('id')=='hyperliquid' and source.get('selectedAccounts')==len(rows), 'public source and selected-account count match')
check(type(source.get('totalAccounts')) is int and source['totalAccounts']>=len(rows), 'selected subset does not claim complete coverage')
check(source.get('refreshIntervalMinutes')==30 and source.get('staleAfterMinutes')==120, 'collection cadence and freshness threshold explicitly declared')
verification=source.get('positionVerification')
if feed['status']=='ready':
 check(source.get('status') in ('ok','stale'), 'snapshot failure state declared')
 check(bool(re.fullmatch('[0-9a-f]{64}',source.get('rawSha256',''))), 'source-response digest retained without publishing the raw payload')
 for key in ('fetchedAt','lastAttemptAt'):
  check(isinstance(source.get(key),str) and datetime.fromisoformat(source[key].replace('Z','+00:00')).tzinfo is not None, 'source timestamps include timezone: '+key)
 if source.get('snapshotAt') is not None:
  check(datetime.fromisoformat(source['snapshotAt'].replace('Z','+00:00'))<=datetime.fromisoformat(source['fetchedAt'].replace('Z','+00:00')), 'snapshot generation does not postdate collection')
else:
 check(rows==[] and source.get('status')=='error' and source.get('fetchedAt') is None, 'failed initial collection does not invent a successful snapshot')
 check(bool(source.get('errorCode')) and bool(source.get('lastAttemptAt')), 'unavailable source records failure and attempt time')
if verification is not None:
 check(verification.get('scope')=='default_perp_dex' and verification.get('maxAgeMinutes')==60, 'holding qualification declares exact market scope and one-hour lifetime')
 for key in ('candidateAccounts','checkedAccounts','holdingAccounts','emptyAccounts','failedAccounts','unattemptedAccounts'):
  check(type(verification.get(key)) is int and 0<=verification[key]<=200, 'bounded qualification count: '+key)
 check(verification['candidateAccounts']==verification['checkedAccounts']+verification['failedAccounts']+verification['unattemptedAccounts'], 'all candidates are accounted for once')
 check(verification['checkedAccounts']==verification['holdingAccounts']+verification['emptyAccounts'] and verification['holdingAccounts']==len(rows), 'readable empty accounts are separate from failures and omitted from published rows')
 completed=datetime.fromisoformat(verification['completedAt'].replace('Z','+00:00'))
 check(datetime.fromisoformat(source['fetchedAt'].replace('Z','+00:00'))<=completed<=datetime.fromisoformat(source['lastAttemptAt'].replace('Z','+00:00')), 'position verification time is separate from leaderboard collection')
else:
 check(all('positionCheck' not in row for row in rows), 'legacy unqualified input cannot contain unverified mixed qualification')
seen=set()
for row in rows:
 address=row.get('accountId','').lower()
 check(bool(re.fullmatch('0x[0-9a-f]{40}',address)) and address not in seen, 'distinct on-chain public account')
 seen.add(address)
 if verification is not None:
  position=row.get('positionCheck',{})
  check(position.get('scope')=='default_perp_dex' and type(position.get('count')) is int and position['count']>0, 'every published qualified account has nonzero verified holdings')
  checked=datetime.fromisoformat(position['checkedAt'].replace('Z','+00:00')); position_source=datetime.fromisoformat(position['sourceTime'].replace('Z','+00:00'))
  check(checked.tzinfo is not None and position_source.tzinfo is not None and checked<=completed, 'holding verification uses timezone-aware source and retrieval timestamps')
  check(-5<=(checked-position_source).total_seconds()<=120, 'only fresh position responses qualify at collection time')
 check(row.get('sourceKind')=='public_account' and row.get('exchange')=='Hyperliquid' and row.get('currency')=='USD' and not row.get('featured') and not row.get('paid'), 'source currency and public scope retained')
 check(row.get('sourceUrl')=='https://app.hyperliquid.xyz/explorer/address/'+address, 'account links point to the exact official address')
 check(set(row.get('windows',{}))=={'7D','30D','ALL'}, 'only source-supported windows are published')
 for period,native in [('7D','week'),('30D','month'),('ALL','allTime')]:
  window=row['windows'][period]
  check(window.get('sourcePeriod')==native, 'native performance window is retained')
  check(all(window.get(k) is None for k in ('mdd','wins','closedTrades')) and window.get('curve')==[], 'no inferred drawdown, win rate or fabricated curve')
  check(all(window.get(k) is None or isinstance(window[k],(int,float)) and math.isfinite(window[k]) for k in ('roi','pnl')), 'public metrics are finite or explicitly missing')
 check(all(row.get(k)==[] for k in ('positions','points','orders')), 'unfetched account records stay empty')
# The original payload stays outside the published tree. When present, independently
# compare the complete selected set and every source metric with that actual response.
raw_path=root.parent/'hl_live_20261110/leaderboard-source.json'
if raw_path.is_file() and source.get('rawSha256')==hashlib.sha256(raw_path.read_bytes()).hexdigest():
 raw=json.loads(raw_path.read_text())['leaderboardRows']
 by_address={r['ethAddress'].lower():r for r in raw}
 metric='roi' if '月度收益率' in source['selection'] else 'pnl'
 ranked=sorted(raw,key=lambda r:(-float(dict(r['windowPerformances'])['month'][metric]),r['ethAddress'].lower()))[:200]
 ranked_addresses={r['ethAddress'].lower() for r in ranked}
 check(set(seen)<=ranked_addresses if verification is not None else set(seen)==ranked_addresses, 'published accounts come from the actual declared monthly top candidates, reduced only by qualification')
 for row in rows:
  native=dict(by_address[row['accountId'].lower()]['windowPerformances'])
  for period,key in [('7D','week'),('30D','month'),('ALL','allTime')]:
   for metric,multiplier in [('roi',100),('pnl',1)]:
    check(math.isclose(row['windows'][period][metric],float(native[key][metric])*multiplier,rel_tol=1e-12,abs_tol=1e-9), 'published performance equals source value with correct unit conversion')
trader_page=html.fromstring((root/'trader/index.html').read_text())

# Binance account observations use the saved checkpoint; direct reads are only public market candles.
csp=trader_page.xpath('//meta[@http-equiv="Content-Security-Policy"]/@content')[0]
connect=next((part.strip().split()[1:] for part in csp.split(';') if part.strip().startswith('connect-src ')),[])
check(set(connect)=={"'self'",'https://api.hyperliquid.xyz','wss://api.hyperliquid.xyz','https://fapi.binance.com/fapi/v1/klines','https://www.okx.com/api/v5/market/history-candles','https://www.okx.com/api/v5/market/candles','https://api.bitget.com/api/v2/mix/market/history-candles','https://api.bitget.com/api/v2/mix/market/candles','https://raw.githubusercontent.com/sking-3/xuanliu-site/binance-public-orders-state/monitor-state/5075281354358777856.json','https://raw.githubusercontent.com/sking-3/xuanliu-site/main/trader/hyperliquid-fills.json'}, 'CSP limits market reads to official paths and the exact Binance checkpoint')
live_scripts=trader_page.xpath('//script[starts-with(@src,"account-live.js")]')
check(len(live_scripts)==1 and 'defer' in live_scripts[0].attrib, 'public live-data module loaded exactly once without blocking page')
live_ref=live_scripts[0].get('src')
check(bool(re.fullmatch('[0-9a-f]{8}',parse_qs(urlsplit(live_ref).query).get('v',[''])[0])), 'live-data module has a content hash version')
script_sources=trader_page.xpath('//script[@src]/@src')
order_refs=[ref for ref in script_sources if ref.startswith('public-executions.js')]
check(len(order_refs)==1 and script_sources.index(order_refs[0])<next(i for i,ref in enumerate(script_sources) if ref.startswith('plaza.js')), 'saved public execution reader initializes before detail UI')
check(script_sources.index(live_ref)<next(i for i,ref in enumerate(script_sources) if ref.startswith('plaza.js')), 'public live client initializes before detail UI')
analytics_scripts=trader_page.xpath('//script[starts-with(@src,"account-analytics.js")]')
check(len(analytics_scripts)==1 and 'defer' in analytics_scripts[0].attrib, 'public analytics module loaded exactly once without blocking page')
analytics_ref=analytics_scripts[0].get('src')
check(bool(re.fullmatch('[0-9a-f]{8}',parse_qs(urlsplit(analytics_ref).query).get('v',[''])[0])), 'analytics module has a content hash version')
check(script_sources.index(analytics_ref)<next(i for i,ref in enumerate(script_sources) if ref.startswith('plaza.js')), 'analytics client initializes before card UI')
plaza_source=(root/'trader/plaza.js').read_text()
check("state.publicRows.filter(r=>qualifiedPosition(r))" in plaza_source and "!state.source?.positionVerification||!check" in plaza_source, 'legacy unqualified public snapshots are gated from visible rows')
check('now-checked<=3600000' in plaza_source and 'setInterval(()=>{reevaluatePositions();' in plaza_source, 'qualification expires independently of the collection workflow')
check("startVisibleAnalytics(analyticsRows)" in plaza_source and "visibleRows.filter(r=>Number.isFinite(sortValue(r,p,'roi')))" in plaza_source and 'client?.setPortfolioTargets(accounts)' in plaza_source and 'ensureWinRate(' not in plaza_source, 'browser account requests are limited to visible ranked curves; win rates come from the public cache')
check("publicAccount?'采样回撤':'最大回撤'" in plaza_source and "publicAccount?'片段胜率':'逐笔胜率'" in plaza_source, 'calculated metrics distinguish sampled drawdown and closing-fill rate')
check("cachedWin(r)" in plaza_source and "fetch('analytics.json'" in plaza_source and "button('计算'" not in plaza_source, 'closing-fill rate reads persistent aggregates without a calculate button')
check("'performance-body'" in plaza_source and "'performance-stats'" in plaza_source and "'performance-chart'" in plaza_source and 'compactMoney(w?.pnl,currency)' in plaza_source, 'compact card separates its return and numeric metrics from the source curve')
check("const w=publicPerformance(r,period),points=w?.alignedCurve?.points;" in plaza_source and "chart({curve:points},'pnl')" in plaza_source, 'public sparkline uses verified selected-period points rather than a placeholder curve')
check((root/'audit/account-analytics-unit.cjs').is_file(), 'analytics edge cases have dedicated offline regression coverage')
check(len(trader_page.xpath('//*[@id="tabs"]//button[@data-tab="live"][@hidden]'))==1, 'live tab is initially hidden until an eligible public account is selected')
check(not trader_page.xpath('//input[@type="password"]'), 'public account reads do not introduce credential collection')

check(not trader_page.xpath('//*[@id="import-trigger" or @id="export-records" or @id="import-file"]'), 'trader file import/export controls removed')
check(not trader_page.xpath('//script[contains(@src,"okx-import.js")]'), 'trader page does not load the offline file adapter')
check('导入' not in trader_page.text_content() and '导出' not in trader_page.text_content(), 'trader page contains no removed import/export instructions')
check('本页无外部请求' not in (root/'screening/history.html').read_text(),'External source disclosure correct')
old_archive=html.fromstring((root/'screening/history.html').read_text())
old_sample=old_archive.xpath('//section[@aria-labelledby="archive-sample-title"]')[0]
research_archive=html.fromstring((root/'research.html').read_text()).xpath('//*[@id="historical-sample"]')[0]
check(bool(old_archive.xpath('//nav[contains(concat(" ",normalize-space(@class)," ")," books-nav ")]/a[@aria-current="location" and @href="../research.html"]')),'legacy archive belongs to Company Research')
check(bool(old_archive.xpath('//a[@href="../research.html#historical-sample"]')),'legacy archive points to the Company Research sample')
for selector in ('.//h2/text()','.//time/@datetime','.//dl//dt/text()','.//dl//dd/text()','./p/text()'):
 expected=old_sample.xpath(selector)
 check(bool(expected) and expected==research_archive.xpath(selector),'Company Research preserves the dated archive evidence')
check('"showChart":false' in (root/'index.html').read_text(),'Home compact market cards preserved')
# The navigation is intentionally restyled; validate shared semantics and compact
# sizing, while protecting the independent ticker behavior from incidental edits.

ticker_source=(root/'index-ticker.js').read_text()
check(all(token in ticker_source for token in ['books-market-strip-size','books-market-strip-measure','--books-ticker-height','event.origin !== location.origin','event.source !== frame.contentWindow','Number.isFinite(data.height)']),'ticker retains the same-origin frame protocol and finite height guard')
shell_script=(root/'books-shell.js').read_text(); shell_style=re.sub(r'\s+','',(root/'books-ui.css').read_text())
check('--books-side:92px' in shell_style and 'min-height:44px' in shell_style,'shared text rail stays compact and keeps touch targets')
check("link.setAttribute('data-books-nav', section)" in shell_script and 'link.replaceChildren' not in shell_script,'enhancement keeps independently accessible native link text')
# Verify the six navigable index quotes that first paint uses even with no external connection.
strip=html.fromstring((root/'market-strip.html').read_text())
symbols=['SSE:000001','SZSE:399001','SZSE:399006','SSE:000688','HSI:HSI','FRED:NDQCOM']
titles=['上证指数','深证成指','创业板指','科创50','恒生指数','纳斯达克综合']
items=strip.xpath('//*[@data-tape-group]//a')
check(len(items)==len(symbols),'all six first-paint ticker quotes are available offline')
for item,symbol,title in zip(items,symbols,titles):
 url=urlsplit(item.get('href'))
 check(url.path=='chart.html' and parse_qs(url.query).get('tvwidgetsymbol')==[symbol], 'ticker opens the matching local chart')
 check(title in item.text_content() and item.get('target')=='_parent', 'ticker chart has a visible index name and opens in its parent')
 points=float(item.get('data-close'))
 previous=float(item.get('data-previous-close'))
 check(all(math.isfinite(value) and value>0 for value in [points,previous]),'index snapshot has positive finite closes')
 index_day=item.xpath('.//time/@datetime')
 check(len(index_day)==1 and datetime.strptime(index_day[0],'%Y-%m-%d').date()<=datetime.now().date(),'every index displays its own market date')
 source=urlsplit(item.get('data-source-url') or '')
 check(source.scheme=='https' and bool(source.netloc),'each initial index value has a source URL')
check(not strip.xpath('//iframe | //script[starts-with(@src,"http")]'),'an external widget cannot cover the local moving quotes')
check('--books-ticker-height:37px' in re.sub(r'\s+','',(root/'index-ticker.css').read_text()),'published compact header starts at 37px')
for path in ['market-feed.css','chart.css']:
 check('[data-books-attribution][hidden]{display:none!important}' in re.sub(r'\s+','',(root/path).read_text()),f'{path}: site duplicate caption follows hidden attribute')
for p in pages:
 tree=html.fromstring(p.read_text())
 for node in tree.xpath('//*[@href or @src]'):
  ref=node.get('href') or node.get('src');u=urlsplit(ref);version=parse_qs(u.query).get('v',[''])[0]
  if u.scheme or u.netloc or not re.fullmatch(r'[0-9a-f]{8}',version):continue
  target=local_target(p,u)
  check(hashlib.sha256(target.read_bytes()).hexdigest()[:8]==version,f'{p}: content version matches {ref}')
print(f'PASS {checks} static assertions across {len(pages)} HTML documents.')
