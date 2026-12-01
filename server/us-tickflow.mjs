import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';

export const sourceId='tickflow-free-us-forward-v1';
export const dataPolicy=Object.freeze({id:sourceId,name:'TickFlow · 美股盘后日线',provider:'TickFlow',documentation:'https://docs.tickflow.org/zh-Hans/faq',policyCheckedAt:'2026-11-26',collectionAllowed:true,analysisAllowed:true,permissionsVerified:true,rawPublic:false,derivedPublic:true,redistributionAllowed:false,accessScope:'derived_public',adjustment:'forward',adjustmentMethod:'比例前复权',corporateActionsVerified:false,volumeUnit:'股',maxRequestsPerMinute:60});
const endpoint='https://free-api.tickflow.org/v1';
const secFundDirectory='https://www.sec.gov/files/company_tickers_mf.json';
const confirmedFunds=new Map([
 ['USDU','https://www.wisdomtree.com/us/products/currency/usdu'],
 ['UUP','https://www.invesco.com/us/en/financial-products/etfs/invesco-db-us-dollar-index-bullish-fund.html'],
 ['PDI','https://www.pimco.com/us/en/investments/closed-end-fund/pimco-dynamic-income-fund'],
]);
const tickerKey=value=>String(value).trim().toUpperCase().replaceAll('-','.');
const dateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
export function usDate(timestamp){
 const parts=Object.fromEntries(dateFormatter.formatToParts(new Date(timestamp)).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}
export function parseSeries(series,day){
 const fields=['timestamp','open','high','low','close','volume'];
 if(!object(series)||fields.some(field=>!Array.isArray(series[field]))||fields.some(field=>series[field].length!==series.timestamp.length))throw Error('TickFlow US daily arrays are malformed');
 let previous='';return series.timestamp.map((timestamp,i)=>{
  if(!Number.isSafeInteger(timestamp))throw Error('TickFlow US daily timestamp is invalid');
  const date=usDate(timestamp),bar=Object.fromEntries(fields.slice(1).map(field=>[field,series[field][i]]));
  if(date<=previous||date>day||Object.values(bar).some(value=>!Number.isFinite(value)||value<0)||bar.high<Math.max(bar.open,bar.close)||bar.low>Math.min(bar.open,bar.close))throw Error('TickFlow US daily date/values are invalid');
  previous=date;
  if(Number.isFinite(series.amount?.[i])&&series.amount[i]>0)bar.amount=series.amount[i];
  return {date,...bar};
 });
}
export function filterUniverse(payload){
 if(payload?.exchange!=='US'||!Array.isArray(payload.data)||payload.count!==payload.data.length||!payload.count)throw Error('TickFlow US directory is incomplete');
 const excluded=[],universe=[],seen=new Set();
 const product=/\b(?:ETF|ETN|fund|trust|warrants?|preferred|units?|rights?|depositary|acquisition)\b|优先股|认股权|认购权|基金|存托凭证/i;
 for(const item of payload.data){
  if(item.exchange!=='US'||item.region!=='US'||item.type!=='stock'||typeof item.symbol!=='string'||seen.has(item.symbol))throw Error('TickFlow US directory identity/type is malformed');
  seen.add(item.symbol);
  if(!/^[-A-Z0-9.]+\.US$/.test(item.symbol)){excluded.push({symbol:item.symbol,name:item.name,reason:'来源证券代码含不支持标记，保留原值待核'});continue;}
  if(product.test(item.name||'')){excluded.push({symbol:item.symbol.slice(0,-3),name:item.name,reason:'名称明确表示基金、ETF或非普通股产品'});continue;}
  universe.push({symbol:item.symbol.slice(0,-3),providerSymbol:item.symbol,name:item.name||item.code,exchange:'US',securityQualified:false,securityType:'provider_stock_type_unverified',totalShares:item.ext?.total_shares??null});
 }
 universe.sort((a,b)=>a.symbol.localeCompare(b.symbol));
 return {universe,excluded,scope:{name:'TickFlow收录美股权益池 · 已排除名称明确的基金等产品',providerCount:payload.count,expected:universe.length,securityQualification:'普通股与主交易所资格尚未独立核验',fullUSMarket:false,directorySource:endpoint+'/exchanges/US/instruments?type=stock'}};
}

export function parseSecFundSymbols(payload){
 const index=payload?.fields?.indexOf('symbol');
 if(!Number.isInteger(index)||index<0||!Array.isArray(payload.data))throw Error('SEC 基金名册字段缺失');
 const symbols=[...new Set(payload.data.filter(row=>Array.isArray(row)&&typeof row[index]==='string').map(row=>tickerKey(row[index])).filter(Boolean))];
 if(!symbols.length)throw Error('SEC 基金名册为空');
 return symbols;
}

export async function filterFundListings(listed,{directory,request=globalThis.fetch,now=Date.now,allowFetch=true}){
 const cache=join(directory,'sec-fund-symbols.json');
 let catalog;
 try{catalog=JSON.parse(await readFile(cache,'utf8'));}catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}
 const checkedAt=now();
 if(allowFetch&&!catalog?.blocked&&!(Date.parse(catalog?.retryAt)>checkedAt)&&!(checkedAt-Date.parse(catalog?.checkedAt)<86400000)){
  const saved={...catalog,checkedAt:new Date(checkedAt).toISOString()};
  try{
   const response=await request(secFundDirectory,{headers:{Accept:'application/json','User-Agent':process.env.BOOKS_SEC_USER_AGENT||'BooksResearch/1.0 (https://45-77-39-98.sslip.io)'},signal:AbortSignal.timeout(15000),redirect:'error'});
   if([401,403,418,451].includes(response.status))saved.blocked='HTTP '+response.status;
   if(response.status===429){
    const header=response.headers.get('retry-after'),until=/^\d+$/.test(header||'')?checkedAt+Number(header)*1000:Date.parse(header);
    if(Number.isFinite(until)&&until>checkedAt)saved.retryAt=new Date(Math.min(until,8640000000000000)).toISOString();
   }
   if(!response.ok)throw Error('HTTP '+response.status);
   saved.symbols=parseSecFundSymbols(await response.json());
   saved.readAt=saved.checkedAt;
   saved.error=null;
  }catch(error){saved.error=error.message;}
  await writeFile(cache+'.tmp',JSON.stringify(saved));
  await rename(cache+'.tmp',cache);
  catalog=saved;
 }
 const funds=new Set([...(catalog?.symbols||[]),...confirmedFunds.keys()]);
 const universe=[],removed=[];
 for(const stock of listed.universe){
  const key=tickerKey(stock.symbol);
  if(funds.has(key))removed.push({symbol:stock.symbol,name:stock.name,reason:'基金或交易所交易产品',source:confirmedFunds.get(key)||secFundDirectory});
  else universe.push(stock);
 }
 return {...listed,universe,excluded:[...(listed.excluded||[]),...removed],scope:{...listed.scope,expected:universe.length,fundDirectory:{source:secFundDirectory,readAt:catalog?.readAt||null,excluded:removed.length,error:catalog?.error||null}}};
}
export function createTickflowUSSource({request,now=Date.now}){
 async function json(url){
  const response=await request(url,{method:'GET',redirect:'error'});
  if(!response.ok)throw Object.assign(Error('TickFlow US HTTP '+response.status),{httpStatus:response.status});
  const payload=await response.json();return {payload,fetchedAt:new Date(now()).toISOString()};
 }
 async function universe(){const {payload,fetchedAt}=await json(endpoint+'/exchanges/US/instruments?type=stock');return {...filterUniverse(payload),payload,fetchedAt};}
 async function history(stocks,{date,closeTime,close='160000'},{adjust='forward',count=500}={}){
  if(!Array.isArray(stocks)||stocks.length<1||stocks.length>50)throw Error('TickFlow US batch requires 1–50 instruments');
  const symbols=stocks.map(stock=>stock.providerSymbol||stock.symbol+'.US');
  if(symbols.some(symbol=>!/^[-A-Z0-9.]+\.US$/.test(symbol))||new Set(symbols).size!==symbols.length)throw Error('TickFlow US symbols are malformed or duplicated');
  const closeHour=Number(close.slice(0,2)),closeMinute=Number(close.slice(2,4));
  const endTime=Date.parse(closeTime)+(24-closeHour)*3600000-closeMinute*60000;
  const url=new URL(endpoint+'/klines/batch');
  for(const [key,value] of Object.entries({symbols:symbols.join(','),period:'1d',count:String(count),end_time:String(endTime),adjust}))url.searchParams.set(key,value);
  const {payload,fetchedAt}=await json(url.href);
  if(!object(payload?.data))throw Error('TickFlow US batch has no data map');
  const result=new Map();
  for(const stock of stocks){const key=stock.providerSymbol||stock.symbol+'.US',series=payload.data[key];result.set(stock.symbol,{bars:series?parseSeries(series,date):[],fetchedAt,adjustment:adjust,sourceBarTime:series?.timestamp?.length?new Date(series.timestamp.at(-1)).toISOString():null,reason:series?null:'来源未返回该证券日线'});}
  return result;
 }
 return {universe,history,nominalHistory:(stocks,target)=>history(stocks,target,{adjust:'none',count:121})};
}
