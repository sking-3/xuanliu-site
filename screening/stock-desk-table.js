'use strict';
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.BooksStockDeskTable=api;
})(globalThis,()=>{
 const stateRank={watch:0,near_B:2,triggered_B:4};
 const keys=['priority','distance','amount','change','state'];
 const finite=Number.isFinite;

 function candidateMetrics(row,quote){
  const {close:reference,trigger}=row.reference||{};
  const close=quote===undefined?reference:quote&&Math.abs(quote.prevClose-reference)<=.011?quote.price:null;
  const {amountWan,changePercent}=(quote===undefined?row.quoteMetrics:quote)||{};
  const distance=finite(close)&&close>0&&finite(trigger)&&trigger>0?(close-trigger)/trigger*100:null;
  return {
   distance:finite(distance)?distance:null,
   amount:finite(amountWan)&&amountWan>0&&amountWan<=Number.MAX_SAFE_INTEGER?amountWan:null,
   change:finite(changePercent)?changePercent:null,
   state:Object.hasOwn(stateRank,row.state)?stateRank[row.state]+Number(row.qualified===true):null
  };
 }

 const modelNames={'trend-pullback':'趋势回踩','trend-continuation':'趋势延续','range-support':'箱体底仓','support-reclaim':'低位收复','close-limitup-watch':'涨停观察','institution-disclosure-watch':'机构披露','key-k-entry-16':'关键K','viprasol-original-long-next-open-13':'原始策略'};
 const modelOf=row=>row.research?.plan?.kind||row.familyId;
 const defaultModels=['key-k-entry-16','trend-pullback','trend-continuation','range-support','support-reclaim','close-limitup-watch','institution-disclosure-watch'];
 const modelOrder={
  broad_uptrend:['trend-pullback','trend-continuation','key-k-entry-16','close-limitup-watch','support-reclaim','range-support','institution-disclosure-watch'],
  broad_downtrend:['support-reclaim','range-support','key-k-entry-16','trend-pullback','trend-continuation','close-limitup-watch','institution-disclosure-watch'],
  mixed_or_transition:['range-support','trend-pullback','key-k-entry-16','trend-continuation','support-reclaim','close-limitup-watch','institution-disclosure-watch']
 };
 const clamp=value=>Math.max(0,Math.min(100,value));

 function candidatePriority(row){
  const {metrics,strength}=row.research?.position||{};
  const {trigger,invalidation}=row.reference||{};
  const model=modelOf(row),label=modelNames[model]||'其他观察';
  const riskAtr=finite(metrics?.atr14)&&metrics.atr14>0&&finite(trigger)&&finite(invalidation)&&trigger>invalidation?(trigger-invalidation)/metrics.atr14:null;
  const percentile=strength?.return20Percentile,volume=metrics?.volumeRatio20;
  if(!finite(volume)||!finite(riskAtr)||!finite(percentile))return {score:null,label,reason:'缺强弱、相对量能或观察位的完整资料'};
  const range=model==='range-support'&&finite(metrics?.rangePosition60Percent);
  const strengthScore=range?100-clamp(metrics.rangePosition60Percent):clamp(percentile);
  const score=.45*strengthScore+.3*clamp(volume*50)+.25*clamp(100-25*riskAtr);
  return {score,label,reason:[range?'60日价格位置 '+metrics.rangePosition60Percent.toFixed(1)+'%':'主板20日强度分位 '+percentile.toFixed(1)+'%', '相对量能 '+volume.toFixed(2)+' 倍','观察位到失效位 '+riskAtr.toFixed(2)+' 倍 ATR'].join(' · ')};
 }

 function sortCandidates(groups,key,direction,quotes,marketDirection){
  if(!keys.includes(key)||!['ascending','descending'].includes(direction))return groups.slice();
  const order=direction==='ascending'?1:-1;
  if(key==='priority'){
   const models=modelOrder[marketDirection]||defaultModels;
   const rank=row=>models.includes(modelOf(row))?models.indexOf(modelOf(row)):models.length;
   return groups.map(group=>({group,priority:candidatePriority(group.row)})).sort((a,b)=>{
    const left=a.group.row,right=b.group.row;
    return Number(right.qualified===true)-Number(left.qualified===true)||rank(left)-rank(right)||
      Number(a.priority.score===null)-Number(b.priority.score===null)||
      (a.priority.score===null||b.priority.score===null?0:(a.priority.score-b.priority.score)*order)||
      left.code.localeCompare(right.code,'en');
   }).map(({group})=>group);
  }
  return groups.map(group=>{
   const value=candidateMetrics(group.row,quotes?(quotes.get(group.row.code)||null):undefined)[key];
   return {group,value:key==='distance'&&value!==null?Math.abs(value):value};
  }).sort((a,b)=>{
   if((a.value===null)!==(b.value===null))return a.value===null?1:-1;
   if(a.value!==b.value)return (a.value>b.value?1:-1)*order;
   return a.group.row.code.localeCompare(b.group.row.code,'en');
  }).map(({group})=>group);
 }

 return {candidateMetrics,candidatePriority,sortCandidates};
});
