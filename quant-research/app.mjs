import { runResearch, normalizeBars, METHOD_VERSION, STRATEGY_GRID } from './engine.mjs?v=workbench-20261202';
import { barDay, DAY, MIN_BARS, parseSpotCsv, studyWindow } from './workbench-data.mjs?v=workbench-20261202';

const $ = id => document.getElementById(id);
const STORE = 'books.quant-research.web.v1';
let current = null;
let dataset = null;
let imported = null;
let importing = false;
let fileError = '';
let importRevision = 0;
let records = [];
let busy = false;
let loading = false;
let latestSnapshot = null;
let refreshError = null;
let lastCheckedAt = null;
let lastRefreshAttemptAt = 0;
const SNAPSHOT_REFRESH_MS = 5 * 60_000;
const RESUME_REFRESH_MS = 30_000;
const percent = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';
const decimal = value => Number.isFinite(value) ? value.toFixed(2) : '—';
const date = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('zh-CN', {hour12:false,timeZoneName:'short'}) : '尚无';
const day = value => value ? new Date(value).toISOString().slice(0,10) : '—';
const strategyName = s => s?.family === 'trend' ? `均线趋势 · ${s.fast} / ${s.slow} 日` : s?.family === 'meanReversion' ? `均值回归 · ${s.lookback} 日 / ${s.entryZ}σ` : '买入持有';
function message(text) { $('message').textContent = text; $('message').hidden = !text; }
function node(tag, text, className) { const el = document.createElement(tag); if(text !== undefined) el.textContent = text; if(className) el.className = className; return el; }
function cells(parent, values) { const row = node('tr'); values.forEach(v => row.append(node('td',v))); parent.append(row); }
function emptyRow(parent, count, text) {
  const row = node('tr'), cell = node('td', text);
  cell.colSpan = count;
  row.append(cell);
  parent.append(row);
}
function rangeText(range) { return range ? `${day(range.startTimestamp)} — ${day(range.endTimestamp)}` : ''; }
async function hash(value) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(v=>v.toString(16).padStart(2,'0')).join(''); }
function download(name, value) { const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})); const a=node('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
function warningText(w) {
  const text = typeof w === 'string' ? w : w.message ?? w.code ?? JSON.stringify(w);
  const translations = [
    ['Research only:', '仅用于研究；历史结果不能确认未来最优策略，也不触发任何真实交易。'],
    ['Final holdout', '最终留存集已经展示；看到结果后继续修改参数会污染检验，需保留新的未使用数据。'],
    ['Long/flat', '模型只包含无杠杆现货多仓和空仓，按全额资金及可分割数量计算；不含融资、资金费、税费和流动性冲击。'],
    ['Signals use', '使用前一根已完成收盘信号，在下一根开盘成交；每段从现金开始，期末按最后收盘价扣成本平仓。'],
    ['Drawdown and', '回撤与 Sharpe 按日线收盘净值计算，日内损失可能更大；Sharpe 使用零无风险利率。'],
    ['No strategy meets', '没有策略满足训练段的最低交易数与有效 Sharpe 要求；当前选择仅用于诊断。'],
    ['Validation or', '验证段或留存段完成交易太少，结论尚不稳定。'],
    ['The frozen candidate loses', '固定候选在验证段或最终留存段扣除成本后亏损。'],
    ['The frozen candidate underperforms', '固定候选在最终留存段落后于同成本的买入持有基准。'],
  ];
  const trials = /^(\d+) predefined trials/.exec(text);
  if (trials) return `本次检查 ${trials[1]} 组参数。训练、验证和滚动窗口存在重叠，请独立解读各段结果。`;
  if(text.includes('rows have zero volume'))return '数据中存在零成交量日线，模型假设可成交，真实执行可能不可行。';
  return translations.find(([prefix])=>text.startsWith(prefix))?.[1] ?? text;
}
function drawEquity(report) {
  const svg=$('equity'); svg.replaceChildren();
  const width=Math.max(280,svg.clientWidth || 960);svg.setAttribute('viewBox',`0 0 ${width} 230`);
  const a=report.holdout.equity, b=report.baseline.holdout.equity;
  const values=[...a,...b].map(p=>p.value); const low=Math.min(...values)*.99, high=Math.max(...values)*1.01;
  const ns='http://www.w3.org/2000/svg';
  function add(tag,attrs,text){const el=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))el.setAttribute(k,v);if(text)el.textContent=text;svg.append(el);return el;}
  const minTime=Math.min(a[0]?.timestamp ?? 0,b[0]?.timestamp ?? 0);const maxTime=Math.max(a.at(-1)?.timestamp ?? 1,b.at(-1)?.timestamp ?? 1);
  const x=t=>60+(t-minTime)/Math.max(1,maxTime-minTime)*(width-75);const y=v=>185-(v-low)/Math.max(1,high-low)*155;
  for(let i=0;i<4;i++){const v=low+(high-low)*i/3;add('line',{x1:60,y1:y(v),x2:width-15,y2:y(v),stroke:'#e2e8e7'});add('text',{x:52,y:y(v)+4,'text-anchor':'end'},Math.round(v).toLocaleString());}
  for(const [data,cls] of [[b,'baseline'],[a,'strategy']]) add('path',{d:data.map((p,i)=>`${i?'L':'M'}${x(p.timestamp).toFixed(2)} ${y(p.value).toFixed(2)}`).join(' '),class:cls});
  add('text',{x:60,y:215},day(minTime));add('text',{x:width-15,y:215,'text-anchor':'end'},day(maxTime));
}
const strategyDescriptions = {
  all:'分别用训练段为两种规则选参，再比较后续行情的表现。',
  trend:'短均线在长均线上方时做多，跌回长均线下方时离场。',
  meanReversion:'价格偏离近期均值到指定幅度时做多，回到均值附近离场。',
};
const activeDataset = () => $('data-source').value === 'file' ? imported : dataset;

function draft(source = activeDataset()) {
  const dateMode = $('date-mode').value;
  const bars = source ? studyWindow(source.bars, dateMode, $('start-day').value, $('end-day').value) : [];
  return { bars, config: {
    intervalMs: DAY,
    initialCapital: Number($('capital').value),
    feeBps: Number($('fee').value),
    slippageBps: Number($('slippage').value),
    strategyMode: $('strategy-mode').value,
    strategyId: $('parameter').disabled ? null : $('parameter').value || null,
  } };
}

function updateDraftStatus(input = draft(), source = activeDataset()) {
  if (!current) return;
  const {bars, config} = input, report = current.report;
  const settingsChanged = ['initialCapital', 'feeBps', 'slippageBps'].some(key => config[key] !== report.config[key]);
  const strategyChanged = config.strategyMode !== (report.workbench?.strategyMode ?? 'all') || config.strategyId !== (report.workbench?.strategyId ?? null);
  const sourceChanged = !source || source.source.name !== current.source?.name || source.dataHash !== (current.sourceHash ?? current.dataHash);
  const rangeChanged = !bars.length || barDay(bars[0]) !== day(report.data.start) || barDay(bars.at(-1)) !== day(report.data.end);
  $('draft-status').textContent = settingsChanged || strategyChanged || sourceChanged || rangeChanged
    ? '上方条件与这份记录不同。点击开始回测可按当前条件重算。'
    : current.origin === 'website' ? '归档结果 · 网站定时计算' : '浏览器研究记录';
}

function updateDates(reset = false) {
  const source = activeDataset();
  for (const id of ['start-day', 'end-day']) {
    const field = $(id);
    field.min = source ? barDay(source.bars[0]) : '';
    field.max = source ? barDay(source.bars.at(-1)) : '';
    if (reset || !field.value) field.value = id === 'start-day' ? field.min : field.max;
  }
}

function updateWorkbench() {
  const source = activeDataset(), input = draft(source);
  const { bars } = input;
  const fileSelected = $('data-source').value === 'file';
  const customWindow = $('date-mode').value === 'custom';
  $('file-panel').hidden = !fileSelected;
  $('price-file').disabled = !fileSelected;
  $('custom-dates').hidden = !customWindow;
  for (const id of ['start-day','end-day']) $(id).disabled = !customWindow;
  const enough = bars.length >= MIN_BARS;
  let status;
  if (fileSelected && importing) status = '正在检查 CSV…';
  else if (fileSelected && fileError) status = fileError;
  else if (!source) status = fileSelected ? '请选择 CSV 文件。' : '等待网站提供可核验的日线。';
  else if (!enough) status = `区间内有 ${bars.length} 根日线。至少需要 300 根，请拉长区间。`;
  else status = `${bars.length} 根日线 · ${barDay(bars[0])} 至 ${barDay(bars.at(-1))}（UTC 开盘日）`;
  $('data-status').textContent = status;
  $('run-button').disabled = busy || !enough;
  $('run-button').textContent = busy ? '回测中…' : '开始回测';
  updateDraftStatus(input, source);
}

function updateParameters() {
  const mode = $('strategy-mode').value, field = $('parameter');
  $('strategy-description').textContent = strategyDescriptions[mode];
  field.disabled = mode === 'all';
  $('parameter-field').hidden = field.disabled;
  field.replaceChildren(new Option('由训练数据选参数', ''));
  for (const rule of STRATEGY_GRID.filter(rule => rule.family === mode)) {
    const option = new Option(strategyName(rule).split(' · ')[1], rule.id);
    field.append(option);
  }
}

function showResult(record) {
  render(record);
  $('results').focus();
}
function render(record) {
  current=record;const r=record.report;
  $('empty').hidden=true;$('report').hidden=false;$('export').disabled=false;
  const hold=r.holdout.metrics, val=r.validation.metrics;
  const enough=r.selected.eligible && hold.tradeCount>=10 && val.tradeCount>=10;
  const ahead=hold.netReturn>r.baseline.holdout.metrics.netReturn && val.netReturn>0 && hold.netReturn>0 && r.walkForward.filter(x=>x.test.metrics.netReturn>0).length>=2;
  $('verdict').textContent=!enough?'证据不足 · 样本外交易次数偏少':ahead?'可继续观察 · 留存段跑赢买入持有':'样本外尚未形成稳定优势';
  $('holdout-return').textContent = percent(hold.netReturn);
  $('holdout-baseline').textContent = percent(r.baseline.holdout.metrics.netReturn);
  $('holdout-drawdown').textContent = percent(hold.maxDrawdown);
  $('holdout-count').textContent = hold.tradeCount;
  $('selection').textContent=`${r.workbench?.strategyId ? '手动固定' : '训练段选中'} · ${strategyName(r.selected.strategy)}`;
  $('result-cost').textContent=`本记录固定成本：单边手续费 ${r.config.feeBps} 基点，单边滑点 ${r.config.slippageBps} 基点 · 初始资金 ${r.config.initialCapital.toLocaleString()} · 数据 ${day(r.data.start)} 至 ${day(r.data.end)}（UTC 开盘日）`;
  updateDraftStatus();
  $('provenance').textContent=`${record.source?.name ?? record.source ?? '公开行情'} · ${r.data?.rows ?? record.bars?.length ?? '—'} 根日线 · 方法 ${r.methodVersion ?? METHOD_VERSION} · SHA-256 ${(record.dataHash ?? r.data?.suppliedSha256 ?? '').slice(0,16)} · ${date(record.createdAt)}`;
  $('metrics').replaceChildren();
  for(const [key,label] of [['training','训练 60%'],['validation','验证 20%'],['holdout','最终留存 20%']]){const m=r[key].metrics;cells($('metrics'),[label,percent(m.netReturn),percent(r.baseline[key].metrics.netReturn),percent(m.maxDrawdown),decimal(m.sharpe),m.tradeCount,percent(m.winRate)]);}
  $('cost-rows').replaceChildren();for(const[key,label]of[['training','训练'],['validation','验证'],['holdout','最终留存']]){const m=r[key].metrics;cells($('cost-rows'),[label,percent(m.annualizedReturn),percent(m.exposure),decimal(m.fees),decimal(m.slippageCost)]);}
  $('trial-rows').replaceChildren();
  $('trial-title').textContent = `训练集参数比较 · ${r.experiments.length} 组`;
  for(const trial of r.experiments){const m=trial.metrics;cells($('trial-rows'),[`${strategyName(trial.strategy)}${trial.strategyId===r.selected.strategyId?' · 训练选中':''}`,percent(m.netReturn),percent(m.maxDrawdown),decimal(m.sharpe),m.tradeCount]);}
  $('fold-rows').replaceChildren();
  for(const fold of r.walkForward){const m=fold.test.metrics;cells($('fold-rows'),[rangeText(fold.test.range)||`第 ${fold.fold} 段`,strategyName(fold.selected.strategy),percent(m.netReturn),percent(m.maxDrawdown),m.tradeCount]);}
  const comparison = r.workbench?.familyComparison ?? [];
  $('family-comparison').hidden = !comparison.length;
  $('family-rows').replaceChildren();
  for (const example of comparison) {
    const {strategy, validation, holdout, eligible} = example;
    cells($('family-rows'), [strategyName(strategy) + (eligible ? '' : ' · 训练样本较少'),
      percent(validation.netReturn), percent(holdout.netReturn), percent(holdout.maxDrawdown), holdout.tradeCount]);
  }
  $('trade-rows').replaceChildren();
  if (!r.holdout.trades.length) emptyRow($('trade-rows'), 7, '留存段没有完成的交易。');
  for (const trade of r.holdout.trades) {
    cells($('trade-rows'), [day(trade.entryTimestamp), day(trade.exitTimestamp), decimal(trade.entryPrice),
      decimal(trade.exitPrice), decimal(trade.netPnl), percent(trade.netReturn), trade.exitReason === 'segmentEnd' ? '区间结束平仓' : '策略信号']);
  }
  $('warnings').replaceChildren();
  for(const warning of r.warnings ?? []) $('warnings').append(node('li',warningText(warning)));
  $('warnings').append(node('li','该留存集已经展示。若依据此结果修改规则、成本或参数，请使用新的未来数据做确认；重复回测不增加独立证据。'));
  drawEquity(r);
}
function readBrowserRecords(){try{const data=JSON.parse(localStorage.getItem(STORE) ?? '[]');records=Array.isArray(data)?data.filter(x=>x?.report?.methodVersion===METHOD_VERSION).slice(0,5):[];}catch{records=[];message('浏览器记录暂时无法读取，仍可查看网站提供的结果。');}}
function saveBrowserRecord(record){records=[record,...records.filter(x=>x.id!==record.id)].slice(0,5);try{localStorage.setItem(STORE,JSON.stringify(records));}catch{message('本次研究已完成，但浏览器未能保存记录，可导出备份。');}}
function renderHistory() {
  const list=$('history-list');
  list.replaceChildren();
  if (!records.length) {
    list.append(node('p','完成一次回测后，可在这里打开保存的结果。','muted'));
    return;
  }
  for (const r of records) {
    const item=node('div',undefined,'history-item');
    const info=node('div',strategyName(r.report.selected.strategy));
    info.append(node('small',`${r.source?.name ?? '公开行情'} · ${day(r.report.data.start)} 至 ${day(r.report.data.end)} · 保存于 ${date(r.createdAt)}`));
    const button=node('button','查看');
    button.type='button';
    button.addEventListener('click',()=>showResult(r));
    item.append(info,button);
    list.append(item);
  }
}
const sourceErrors={source_blocked:'行情来源拒绝访问或限制请求，自动采集已停止。',source_stopped:'行情来源拒绝访问或限制请求，自动采集已停止。',source_unavailable:'行情来源暂时无法连接。',source_error:'行情来源返回异常。',invalid_data:'本次行情未通过数据校验。',invalid_archive:'历史数据完整性校验未通过。'};
function statusFor(data){
  const last=Date.parse(data.latestClosedAt || ''),age=Date.now()-last;
  if(data.status==='blocked'||data.status==='stopped')return ['来源已停止更新',sourceErrors[data.error?.code]||'行情来源暂时无法读取，需核实来源状态。'];
  if(data.status==='error')return ['最新更新未完成',sourceErrors[data.error?.code]||'本次未能取得可核验的数据。'];
  if(data.status==='stale'||!Number.isFinite(last)||age>2*DAY)return data.bars?.length?['行情已过期',data.report?'当前显示上次成功采集的行情与研究结果。':'当前保留上次成功采集的行情，尚无网站研究结果。']:['尚无可用行情','尚未取得可核验的完整日线。'];
  if(!data.report)return ['行情已更新，研究结果待生成','网站已取得公开行情，可运行策略研究。'];
  return ['公开行情已更新','网站提供最近一次成功采集的公开行情和研究结果。'];
}
function renderRuntimeStatus(){
  if(!latestSnapshot){
    if(refreshError){$('runtime-status').textContent='网站数据暂不可用';$('runtime-detail').textContent=refreshError;$('runtime-data').textContent='尚无可用行情。';}
    return;
  }
  const data=latestSnapshot;
  const expired=Number.isFinite(Date.parse(data.latestClosedAt||''))&&Date.now()-Date.parse(data.latestClosedAt)>2*DAY;
  const [status,detail]=statusFor(data);
  $('runtime-status').textContent=refreshError?(expired?'行情已过期 · 网站数据暂不可用':'网站数据暂不可用'):status;
  $('runtime-detail').textContent=(refreshError?`${refreshError} 保留本页上次读取的结果。 ${detail}`:detail)
    +(data.lastAttempt?` 最近采集尝试：${date(data.lastAttempt)}。`:'')
    +(lastCheckedAt?` 网页最近检查：${date(lastCheckedAt)}。`:'');
  $('runtime-data').textContent=data.retrievedAt?`上次成功采集：${date(data.retrievedAt)} · 最新完整日线结束：${date(data.latestClosedAt)}${expired?' · 行情已过期':''}`:'尚无成功采集记录。';
}
async function validateDataset(data){
  if(!data||data.schemaVersion!==1||!['ready','stale','blocked','stopped','error'].includes(data.status))throw Error('网站数据格式异常。');
  if(data.bars==null){if(data.dataHash!=null||data.report!=null||data.reportHash!=null||data.status==='ready')throw Error('网站研究记录不完整。');return null;}
  if(!Array.isArray(data.bars)||data.bars.length<300||data.bars.length>720||!(/^[a-f0-9]{64}$/.test(data.dataHash||'')))throw Error('网站行情记录不完整。');
  if(typeof data.source?.name!=='string'||!data.source.name)throw Error('网站行情来源信息不完整。');
  if(!Number.isFinite(Date.parse(data.retrievedAt||''))||!Number.isFinite(Date.parse(data.latestClosedAt||''))||Date.parse(data.retrievedAt)>Date.now()+60000)throw Error('网站行情时间异常。');
  if(await hash(data.bars)!==data.dataHash)throw Error('网站行情校验未通过。');
  const normalized=normalizeBars(data.bars,{intervalMs:DAY});
  const last=normalized.bars.at(-1).timestamp+DAY;
  if(last>Date.now()||last>Date.parse(data.retrievedAt)||last!==Date.parse(data.latestClosedAt))throw Error('网站行情包含未完成日线或时间不一致。');
  if(data.report&&(data.report.methodVersion!==METHOD_VERSION||data.report.data?.suppliedSha256!==data.dataHash||!(/^[a-f0-9]{64}$/.test(data.reportHash||''))||await hash(data.report)!==data.reportHash))throw Error('网站研究结果与行情记录不一致。');
  if(!data.report&&data.reportHash!=null)throw Error('网站研究记录不完整。');
  return data;
}
async function refresh(){
  if(loading)return;loading=true;lastRefreshAttemptAt=Date.now();$('refresh-status').disabled=true;
  renderRuntimeStatus();
  try{
    const response=await fetch('data/latest.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error(response.status===404?'网站尚未发布第一份行情与研究结果。':'网站数据暂时无法读取。');
    const data=await response.json();const verified=await validateDataset(data);
    dataset=verified ?? dataset;latestSnapshot=data;refreshError=null;lastCheckedAt=new Date().toISOString();renderRuntimeStatus();
    if (verified?.report && $('data-source').value === 'website' && (!current || current.origin === 'website')) {
      const {dataHash,runAt:createdAt,source,bars,report} = verified;
      render({id:dataHash,createdAt,source,dataHash,bars,report,origin:'website'});
    }
  }catch(e){
    refreshError=e.message||'请稍后刷新。';renderRuntimeStatus();
  }finally{
    loading=false;
    $('refresh-status').disabled=false;
    updateDates();
    updateWorkbench();
  }
}

$('data-source').addEventListener('change', () => {
  updateDates(true);
  updateWorkbench();
});
$('strategy-mode').addEventListener('change', () => {
  updateParameters();
  updateWorkbench();
});
for (const id of ['fee','slippage','capital','start-day','end-day']) $(id).addEventListener('input', () => updateWorkbench());
for (const id of ['date-mode','parameter']) $(id).addEventListener('change', () => updateWorkbench());

$('price-file').addEventListener('change', async () => {
  const revision = ++importRevision;
  const file = $('price-file').files[0];
  imported = null;
  fileError = '';
  importing = Boolean(file);
  updateWorkbench();
  if (!file) return;
  try {
    if (file.size > 1_500_000) throw Error('CSV 文件太大，请选用 1.5 MB 以内的日线文件。');
    const bars = parseSpotCsv(await file.text()), dataHash = await hash(bars);
    if (revision === importRevision) imported = {source:{name:file.name},bars,dataHash};
  } catch (error) {
    if (revision === importRevision) fileError = error.message;
  } finally {
    if (revision === importRevision) {
      importing = false;
      if ($('data-source').value === 'file') updateDates(true);
      updateWorkbench();
    }
  }
});

$('research-form').addEventListener('submit', async event => {
  event.preventDefault();
  const data = activeDataset();
  const { bars, config } = draft(data);
  if (busy || !data || bars.length < MIN_BARS) return;
  busy = true;
  message('');
  updateWorkbench();
  try {
    const source = data.source, sourceHash = data.dataHash;
    const dataHash = bars === data.bars ? sourceHash : await hash(bars);
    const id = (await hash({dataHash,source,config,method:METHOD_VERSION})).slice(0,24);
    let result = records.find(record => record.id === id);
    if (!result) {
      await new Promise(resolve => setTimeout(resolve, 0));
      const report = runResearch(bars, {...config,dataHash,source:source.name,snapshotId:sourceHash});
      result = {id,createdAt:new Date().toISOString(),source,dataHash,sourceHash,bars,report};
      saveBrowserRecord(result);
    } else {
      message('已打开相同数据和条件的已有记录。');
    }
    showResult(result);
    renderHistory();
  } catch (error) {
    message(`回测未完成。 ${error.message}`);
  } finally {
    busy = false;
    updateWorkbench();
  }
});
$('export').addEventListener('click',()=>{if(current)download(`books-research-${current.id}.json`,current);});
$('refresh-status').addEventListener('click',refresh);
readBrowserRecords();renderHistory();updateParameters();refresh();
function checkSnapshot(maxAge){
  renderRuntimeStatus();
  if(!document.hidden&&!busy&&Date.now()-lastRefreshAttemptAt>=maxAge)refresh();
}
// Recheck the source candle time even when the published file is unchanged.
// These GETs read the existing website snapshot; they never start collection.
setInterval(()=>checkSnapshot(SNAPSHOT_REFRESH_MS),60_000);
document.addEventListener('visibilitychange',()=>checkSnapshot(RESUME_REFRESH_MS));
addEventListener('focus',()=>checkSnapshot(RESUME_REFRESH_MS));
addEventListener('pageshow',()=>checkSnapshot(RESUME_REFRESH_MS));
addEventListener('online',()=>checkSnapshot(RESUME_REFRESH_MS));
let resizeTimer;addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(current)drawEquity(current.report);},50);});
