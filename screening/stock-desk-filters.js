'use strict';
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.BooksStockDeskFilters=api;
})(globalThis,()=>{
 const defaults=Object.freeze({board:'all',sector:'all',minAmountWan:null,maxMa20Deviation:null,positiveProfit:false,minRoe:null});
 const finite=Number.isFinite,number=(value,min)=>value===null||finite(value)&&value>=min&&Math.abs(value)<=Number.MAX_SAFE_INTEGER;
 const label=value=>typeof value==='string'&&value.length<=64&&value.trim()===value&&value.length>0;
 const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&finite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().startsWith(value);
 const stamp=(value,now)=>typeof value==='string'&&finite(Date.parse(value))&&Date.parse(value)<=now&&new Date(value).toISOString()===value;

 function normalize(input){
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  const {board,sector,minAmountWan,maxMa20Deviation,positiveProfit,minRoe}={...defaults,...input};
  if(!['all','SH','SZ'].includes(board)||!label(sector)||!number(minAmountWan,0)||!number(maxMa20Deviation,0)||
     typeof positiveProfit!=='boolean'||!number(minRoe,-Number.MAX_SAFE_INTEGER))return null;
  return {board,sector,minAmountWan,maxMa20Deviation,positiveProfit,minRoe};
 }
 function hasFilters(filters){return Object.keys(defaults).some(key=>filters[key]!==defaults[key]);}
 function needsEvidence(filters){return filters.sector!=='all'||filters.positiveProfit||filters.minRoe!==null;}

 function readEvidence(payload,close,now){
  if(payload?.schema!=='books.a-share.filter-evidence.v1'||!['ready','partial','unavailable','waiting'].includes(payload.status))return null;
  const snapshot=payload.snapshot;
  if(!snapshot)return ['unavailable','waiting'].includes(payload.status)?{status:payload.status,snapshot:null}:null;
  const {basisDay,generation,readAt,sectorAt,sectorReadAt,financePeriod,financeReadAt,byCode}=snapshot;
  if(basisDay!==close.day||generation!==close.generation||!stamp(readAt,now)||!byCode||typeof byCode!=='object'||Array.isArray(byCode))return null;
  const stocks=Object.entries(byCode);
  if(stocks.length>10000)return null;
  const hasSector=stamp(sectorAt,now)&&stamp(sectorReadAt,now)&&sectorAt<=sectorReadAt&&sectorReadAt<=readAt;
  const hasFinance=date(financePeriod)&&financePeriod<basisDay&&stamp(financeReadAt,now)&&financeReadAt<=readAt;
  if(payload.status==='ready'&&(!hasSector||!hasFinance))return null;
  const rows=Object.create(null);
  for(const [code,row] of stocks){
   if(!/^\d{6}\.(SH|SZ)$/.test(code)||!row||typeof row!=='object')continue;
   const known=hasFinance&&date(row.announcedDay)&&row.announcedDay>=financePeriod&&row.announcedDay<basisDay;
   rows[code]={sector:hasSector&&label(row.sector)&&!['未分类','未知','未知行业','all'].includes(row.sector)?row.sector:null,
    roe:known&&finite(row.roe)?row.roe:null,profitWan:known&&finite(row.profitWan)?row.profitWan:null,announcedDay:known?row.announcedDay:null};
  }
  return {status:payload.status,snapshot:{basisDay,generation,readAt,sectorAt:hasSector?sectorAt:null,sectorReadAt:hasSector?sectorReadAt:null,
   financePeriod:hasFinance?financePeriod:null,financeReadAt:hasFinance?financeReadAt:null,byCode:rows}};
 }

 function boundEvidence(snapshot,report,phase){
  if(!snapshot||!report)return null;
  if(phase==='a14')return snapshot.generation===report.historyGeneration&&snapshot.basisDay<report.day?snapshot:null;
  return snapshot.generation===report.generation&&snapshot.basisDay===report.day?snapshot:null;
 }
 function deviation(row){
  const position=row.research?.position,value=position?.metrics?.ma20Deviation;
  return finite(value)&&['day','generation','sourceId','asOf'].every(key=>position[key]===row[key])?Math.abs(value):null;
 }
 function exclusion(row,filters,evidence,amount){
  const fields=evidence?.byCode[row.code];
  if(filters.board!=='all'&&!row.code.endsWith('.'+filters.board))return {kind:'excluded',reason:'不属于所选主板市场'};
  let unknown=null;
  const conditions=[
   [filters.sector!=='all',fields?.sector,value=>value===filters.sector,'行业归属','行业不符'],
   [filters.minAmountWan!==null,amount,value=>value>=filters.minAmountWan,'成交额','成交额低于门槛'],
   [filters.maxMa20Deviation!==null,deviation(row),value=>value<=filters.maxMa20Deviation,'同批20日线资料','距20日线超过设定上限'],
   [filters.positiveProfit,fields?.profitWan,value=>value>0,'归母净利润','所用报告期未盈利'],
   [filters.minRoe!==null,fields?.roe,value=>value>=filters.minRoe,'ROE','ROE低于门槛']
  ];
  for(const [enabled,value,accept,field,reason] of conditions){
   if(!enabled)continue;
   if(value==null){unknown??={kind:'unknown',reason:'缺少可核验的'+field};continue;}
   if(!accept(value))return {kind:'excluded',reason};
  }
  return unknown;
 }

 return {defaults,normalize,hasFilters,needsEvidence,readEvidence,boundEvidence,deviation,exclusion};
});
