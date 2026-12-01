'use strict';
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.BooksStockDeskTable=api;
})(globalThis,()=>{
 const stateRank={watch:0,near_B:2,triggered_B:4};
 const keys=['distance','amount','change','state'];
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

 function sortCandidates(groups,key,direction,quotes){
  if(!keys.includes(key)||!['ascending','descending'].includes(direction))return groups.slice();
  const order=direction==='ascending'?1:-1;
  return groups.map(group=>{
   const value=candidateMetrics(group.row,quotes?(quotes.get(group.row.code)||null):undefined)[key];
   return {group,value:key==='distance'&&value!==null?Math.abs(value):value};
  }).sort((a,b)=>{
   if((a.value===null)!==(b.value===null))return a.value===null?1:-1;
   if(a.value!==b.value)return (a.value>b.value?1:-1)*order;
   return a.group.row.code.localeCompare(b.group.row.code,'en');
  }).map(({group})=>group);
 }

 return {candidateMetrics,sortCandidates};
});
