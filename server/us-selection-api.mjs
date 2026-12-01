import {readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync,gzipSync} from 'node:zlib';
import {trendExitVersion} from './us-selection-engine.mjs';

const prefix='/api/us-selection/';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const positive=value=>finite(value)&&value>0;
const money=value=>finite(value)?value.toLocaleString('en-US',{maximumFractionDigits:2}):'—';
const signalLabels={B:'B 突破观察记录',S:'S 失效观察记录',X:'X 风险记录','+':'＋ 波段加仓','−':'− 波段减仓','-':'− 波段减仓'};

function publishedMarker(marker){
  if((marker.kind||marker.type)!=='S')return marker;
  if(marker.exitVersion===trendExitVersion&&['structure_close','ma20_two_closes'].includes(marker.exitRule)&&finite(marker.price)&&marker.price>0)return marker;
  return {...marker,kind:'X',type:'X',label:'历史触及失效参考位'};
}

const empty=()=>({schema:'books.us.selection.v1',generatedAt:null,asOf:null,scope:{name:'等待美股收盘采集',expected:0,covered:0},source:{derivedPublic:false},market:{},short:{rows:[],status:'pending'},fundamentals:{rows:[],status:'pending'},dca:{rows:[],status:'pending'},tracking:{rows:[]}});
function acceptsGzip(header=''){
  return header.split(',').some(part=>{
    const [name,...options]=part.trim().split(';');
    const quality=options.find(option=>option.trim().startsWith('q='));
    return name.trim().toLowerCase()==='gzip'&&(!quality||Number(quality.trim().slice(2))>0);
  });
}

async function jsonFile(file){
  try{const bytes=await readFile(file);return JSON.parse((file.endsWith('.gz')?gunzipSync(bytes):bytes).toString('utf8'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
}

function currentDailyBar(row,asOf){
  const last=row.bars?.at(-1);
  return last?.date===asOf&&row.asOf===asOf&&positive(last?.close)&&last.close===row.close?last:null;
}

function dailyQuoteMetrics(row,asOf,previousDay){
  const last=currentDailyBar(row,asOf);
  if(!last)return null;
  const providerAmount=positive(last.amount),estimatedAmount=last.close*last.volume;
  const amount=providerAmount?last.amount:positive(last.volume)&&positive(estimatedAmount)?estimatedAmount:null;
  const amountBasis=providerAmount?'provider_amount':amount!==null?'close_times_provider_volume_proxy':null;
  const previous=row.bars.at(-2);
  const changePercent=previousDay&&previous?.date===previousDay&&positive(previous.close)?(last.close/previous.close-1)*100:null;
  return {asOf,amount,amountBasis,changePercent:finite(changePercent)?changePercent:null};
}

/** Public results contain derived research only, never a raw-bar data service. */
export function publicSnapshot(snapshot){
  const project=value=>{
    if(Array.isArray(value))return value.map(project);
    if(!value||typeof value!=='object')return value;
    return Object.fromEntries(Object.entries(value).filter(([key])=>!['bars','raw','rawResponse','companyFacts','payload','headers','privatePath'].includes(key)).map(([key,item])=>[key,project(item)]));
  };
  const result=project(snapshot);
  if(snapshot.source?.derivedPublic!==true){
    result.short={status:'source_pending',rows:[],reason:'行情来源尚未允许公开派生研究'};
    result.market={status:'source_pending'};
    result.tracking={status:'source_pending',rows:[]};
    return result;
  }
  const rows=snapshot.short?.rows||[];
  // A current candidate has passed the worker's consecutive-session check against SPY.
  const verifiedRow=rows.find(row=>!row.trackingOnly&&currentDailyBar(row,snapshot.asOf)&&row.bars.at(-2)?.date<snapshot.asOf);
  const previousDay=verifiedRow?.bars.at(-2).date;
  result.short={...result.short,rows:(result.short?.rows||[]).map((row,index)=>({...row,quoteMetrics:dailyQuoteMetrics(rows[index],snapshot.asOf,previousDay),markers:(row.markers||[]).map(publishedMarker),chartUrl:`${prefix}chart?symbol=${encodeURIComponent(row.symbol)}&window=60`}))};
  return result;
}

export function renderUSChart(row,window=60,source){
  const all=(row.bars||[]).filter(bar=>['open','high','low','close'].every(key=>positive(bar[key]))&&finite(bar.volume)&&bar.volume>=0),bars=all.slice(-window);
  if(!bars.length)return null;
  const width=960,height=480,left=82,right=740,top=86,bottom=335,volumeTop=388,volumeBottom=439,step=(right-left)/bars.length;
  const base=bars[0].close,toPercent=price=>(price/base-1)*100;
  const reference=row.trendPosition?.reference||{trigger:row.trigger,defense:row.invalidation};
  const levels=[{kind:'entry',label:'B 突破观察价',price:reference.trigger,color:'#286178'},{kind:'defense',label:'S 失效参考位',price:reference.defense,color:'#a45045'}].filter(level=>positive(level.price));
  const values=[...bars.flatMap(bar=>[toPercent(bar.low),toPercent(bar.high)]),...levels.map(level=>toPercent(level.price))];
  const low=Math.min(...values),high=Math.max(...values),padding=Math.max(.1,(high-low)*.14),min=low-padding,max=high+padding;
  const yPercent=value=>bottom-(value-min)/(max-min)*(bottom-top),y=price=>yPercent(toPercent(price)),x=index=>left+(index+.5)*step;
  const references=levels.map(level=>({...level,anchorY:y(level.price),labelY:Math.max(top+14,Math.min(bottom-14,y(level.price)))})).sort((a,b)=>a.anchorY-b.anchorY);
  for(let i=1;i<references.length;i++)references[i].labelY=Math.max(references[i].labelY,references[i-1].labelY+28);
  const overflow=references.length?Math.max(0,references.at(-1).labelY-(bottom-14)):0;
  for(const level of references)level.labelY-=overflow;
  const maxVolume=Math.max(...bars.map(bar=>bar.volume),1),parts=[];
  const sourceLabel=source?.provider||source?.name;
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-normalization="first-close-percent" role="img" aria-labelledby="title desc"><title id="title">${escape(row.name||row.symbol)} · 近${bars.length}个交易日日K · 研究观察</title><desc id="desc">纵轴以窗口首日收盘为0%。B为突破观察记录，S为失效观察记录，X为风险记录。虚线为突破观察价和失效参考位，价位单位为USD。</desc><rect width="100%" height="100%" fill="#fff"/><g font-family="system-ui,sans-serif" font-size="18" fill="#53636e" style="font-variant-numeric:tabular-nums"><text x="${left}" y="28" font-size="22" fill="#26394b">${escape(row.name||row.symbol)} · 日K</text><text x="${left}" y="55" font-size="16">近${bars.length}个交易日 · 前复权 · 窗口首日收盘为 0%${sourceLabel?' · '+escape(sourceLabel):''}</text><text x="${right-122}" y="28" fill="#9c783f">MA5</text><text x="${right-62}" y="28" fill="#606a89">MA20</text>`);
  for(let i=0;i<5;i++){const value=min+(max-min)*i/4,yy=yPercent(value);parts.push(`<path d="M${left} ${yy}H${right}" stroke="#e5e9eb"/><text data-axis-label="percent" x="${left-8}" y="${yy+6}" text-anchor="end" font-size="16">${money(value)}%</text>`);}
  const points=period=>bars.map((bar,index)=>{const original=all.length-bars.length+index;if(original+1<period)return null;return `${x(index)},${y(all.slice(original-period+1,original+1).reduce((sum,item)=>sum+item.close,0)/period)}`;}).filter(Boolean).join(' ');
  bars.forEach((bar,index)=>{const xx=x(index),color=bar.close>=bar.open?'#be4d52':'#16816e',body=Math.max(2,Math.min(10,step*.6)),yy=Math.min(y(bar.open),y(bar.close)),hh=Math.max(1,Math.abs(y(bar.open)-y(bar.close))),volume=bar.volume/maxVolume*(volumeBottom-volumeTop);parts.push(`<path d="M${xx} ${y(bar.high)}V${y(bar.low)}" stroke="${color}"/><rect x="${xx-body/2}" y="${yy}" width="${body}" height="${hh}" fill="${color}"/><rect x="${xx-body/2}" y="${volumeBottom-volume}" width="${body}" height="${volume}" fill="${color}" opacity=".4"/>`);});
  for(const [period,color]of [[5,'#9c783f'],[20,'#606a89']])parts.push(`<polyline points="${points(period)}" fill="none" stroke="${color}" stroke-width="1.4"/>`);
  for(const level of references){const {kind,label,price,color,anchorY,labelY}=level;parts.push(`<g data-reference="${kind}" data-price-y="${anchorY}" data-label-y="${labelY}"><path d="M${left} ${anchorY}H${right}" stroke="${color}" stroke-dasharray="6 4"/><path d="M${right} ${anchorY}L${right+12} ${labelY}" fill="none" stroke="${color}"/><text x="${right+17}" y="${labelY+6}" fill="${color}" font-size="16">${label} ${money(price)} USD</text></g>`);}
  for(const rawMarker of row.markers||[]){
    const marker=publishedMarker(rawMarker),day=marker.day||marker.date,kind=marker.kind||marker.type;
    const index=bars.findIndex(bar=>bar.date===day);
    if(index<0||!Object.hasOwn(signalLabels,kind))continue;
    const bar=bars[index],xx=x(index),above=['S','X','−','-'].includes(kind);
    const edge=y(above?bar.high:bar.low),yy=edge+(above?-19:19),color=above?'#a45045':'#286178';
    const title=[signalLabels[kind]+' '+day,finite(marker.price)?money(marker.price)+' USD':null,marker.label||marker.reason].filter(Boolean).join(' · ');
    parts.push(`<g data-signal="${kind}"><title>${escape(title)}</title><path d="M${xx} ${edge}V${yy+(above?12:-12)}" stroke="${color}"/><circle cx="${xx}" cy="${yy}" r="12" fill="#fff" stroke="${color}"/><text x="${xx}" y="${yy+6}" text-anchor="middle" font-size="17" font-weight="600" fill="${color}">${kind}</text></g>`);
  }
  parts.push(`<path d="M${left} ${volumeTop-11}H${right}" stroke="#e5e9eb"/><text x="${left}" y="${volumeTop-19}" font-size="16">成交量 · 股</text><text x="${left}" y="465">${escape(bars[0].date)}</text>${bars.length>1?`<text x="${right}" y="465" text-anchor="end">${escape(bars.at(-1).date)}</text>`:''}</g></svg>`);
  return parts.join('');
}

export function createUSSelectionCache({directory}){
  let cached=null,stamp='';const charts=new Map();
  async function published(){
    const pointer=await jsonFile(join(directory,'published.json'));if(!pointer)return null;
    if(!/^[a-zA-Z0-9_.-]{1,100}$/.test(pointer.generation||''))throw Error('invalid_generation');
    const relative=`batches/${pointer.generation}/snapshot.json.gz`;
    if(pointer.snapshot!==relative)throw Error('invalid_snapshot_pointer');
    const file=join(directory,relative),info=await stat(file),key=pointer.generation+':'+info.mtimeMs;
    if(stamp!==key){const data=await jsonFile(file);if(data?.schema!=='books.us.selection.v1'||data.asOf!==pointer.asOf)throw Error('invalid_snapshot');cached=data;stamp=key;charts.clear();}
    return cached;
  }
  return {async handle(req,res,{path,url,json}){
    if(!path.startsWith(prefix))return false;
    const reply=(status,value)=>json(res,status,value,{'cache-control':'no-cache'});
    if(req.method!=='GET'){reply(405,{error:'method_not_allowed'});return true;}
    const route=path.slice(prefix.length);if(!['snapshot','state','chart'].includes(route)){reply(404,{error:'not_found'});return true;}
    try{
      const state=await jsonFile(join(directory,'state.json'))||{status:'pending',message:'等待首次美股收盘任务'};
      if(route==='state'){reply(200,state);return true;}
      const snapshot=await published();
      if(route==='snapshot'){
        const result={...publicSnapshot(snapshot||empty()),task:state};
        if(acceptsGzip(req.headers['accept-encoding'])){
          res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-cache','content-encoding':'gzip',vary:'Accept-Encoding'});
          res.end(gzipSync(JSON.stringify(result)));
        }else reply(200,result);
        return true;
      }
      const symbol=url.searchParams.get('symbol'),window=Number(url.searchParams.get('window')||60);
      if(!/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(symbol||'')||![60,120].includes(window)||[...url.searchParams.keys()].some(key=>!['symbol','window'].includes(key))){reply(400,{error:'invalid_query'});return true;}
      if(snapshot?.source?.derivedPublic!==true){reply(404,{error:'chart_not_published'});return true;}
      const row=snapshot.short?.rows?.find(item=>item.symbol===symbol);
      if(!row){reply(404,{error:'chart_not_published'});return true;}
      const key=symbol+':'+window;
      if(!charts.has(key)){const svg=renderUSChart(row,window,snapshot.source);if(!svg){reply(404,{error:'chart_not_published'});return true;}if(charts.size>=128)charts.delete(charts.keys().next().value);charts.set(key,{plain:svg,gzip:gzipSync(svg)});}
      const body=charts.get(key),gzip=acceptsGzip(req.headers['accept-encoding']);
      res.writeHead(200,{'content-type':'image/svg+xml; charset=utf-8','cache-control':'no-cache',vary:'Accept-Encoding',...(gzip?{'content-encoding':'gzip'}:{})});res.end(gzip?body.gzip:body.plain);
    }catch{reply(503,{error:'us_selection_read_failed',message:'美股结果暂时读取失败，保留已发布批次；请稍后更新。'});}
    return true;
  }};
}
