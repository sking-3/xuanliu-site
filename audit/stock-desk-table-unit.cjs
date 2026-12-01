'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {candidateMetrics,sortCandidates}=require('../screening/stock-desk-table.js');

const row=(code,patch={})=>({code,state:'watch',qualified:false,...patch});
const group=row=>({row,alternatives:[]});
const codes=groups=>groups.map(({row})=>row.code);

test('table metrics preserve signed distance, native monetary unit and a verified zero change',()=>{
 const stock=row('600000.SH',{state:'near_B',qualified:true,reference:{close:99,trigger:100},quoteMetrics:{amountWan:1252.45,changePercent:0}});
 assert.deepEqual(candidateMetrics(stock),{distance:-1,amount:1252.45,change:0,state:3});
 stock.reference.close=100;
 assert.equal(candidateMetrics(stock).distance,0);
 stock.reference.close=102;
 assert.equal(candidateMetrics(stock).distance,2);
});

test('unavailable, non-numeric or unsafe quantities have no sort value',()=>{
 const unknown=row('600000.SH',{state:'expired',reference:{close:10,trigger:null}});
 assert.deepEqual(candidateMetrics(unknown),{distance:null,amount:null,change:null,state:null});
 for(const [amountWan,changePercent] of [[0,Infinity],[-1,'2.1'],[Number.MAX_SAFE_INTEGER+1,NaN],['300',null]]){
  const value=candidateMetrics(row('600000.SH',{reference:{close:Number.MAX_VALUE,trigger:Number.MIN_VALUE},quoteMetrics:{amountWan,changePercent}}));
  assert.equal(value.distance,null);
  assert.equal(value.amount,null);
  assert.equal(value.change,null);
 }
});

test('distance is sorted by proximity, retaining zero first and leaving missing levels last',()=>{
 const groups=[
  group(row('600003.SH',{reference:{close:96,trigger:100}})),
  group(row('600004.SH',{reference:{close:103,trigger:100}})),
  group(row('600002.SH')),
  group(row('600001.SH',{reference:{close:100,trigger:100}}))
 ];
 assert.deepEqual(codes(sortCandidates(groups,'distance','ascending')),['600001.SH','600004.SH','600003.SH','600002.SH']);
 assert.deepEqual(codes(sortCandidates(groups,'distance','descending')),['600003.SH','600004.SH','600001.SH','600002.SH']);
});

test('amount and change sort real values in either direction with absent observations last',()=>{
 const groups=[
  group(row('600003.SH',{quoteMetrics:{amountWan:101.25,changePercent:-4}})),
  group(row('600002.SH',{quoteMetrics:{amountWan:null,changePercent:null}})),
  group(row('600004.SH',{quoteMetrics:{amountWan:50,changePercent:0}})),
  group(row('600001.SH',{quoteMetrics:{amountWan:50,changePercent:3.2}}))
 ];
 assert.deepEqual(codes(sortCandidates(groups,'amount','ascending')),['600001.SH','600004.SH','600003.SH','600002.SH']);
 assert.deepEqual(codes(sortCandidates(groups,'amount','descending')),['600003.SH','600001.SH','600004.SH','600002.SH']);
 assert.deepEqual(codes(sortCandidates(groups,'change','ascending')),['600003.SH','600004.SH','600001.SH','600002.SH']);
 assert.deepEqual(codes(sortCandidates(groups,'change','descending')),['600001.SH','600004.SH','600003.SH','600002.SH']);
});

test('trigger state outranks qualification and ordering keeps representatives and alternatives intact',()=>{
 const first=Object.freeze({row:Object.freeze(row('600003.SH',{state:'near_B',qualified:true})),alternatives:Object.freeze([row('600003.SH')])});
 const same=group(row('600003.SH',{state:'near_B',qualified:true}));
 const groups=Object.freeze([
  first,same,group(row('600005.SH',{state:'watch',qualified:true})),group(row('600004.SH',{state:'triggered_B'})),
  group(row('600001.SH',{state:'triggered_B',qualified:true})),group(row('600006.SH',{state:'expired'}))
 ]);
 const sorted=sortCandidates(groups,'state','descending');
 assert.deepEqual(codes(sorted),['600001.SH','600004.SH','600003.SH','600003.SH','600005.SH','600006.SH']);
 assert.deepEqual(codes(sortCandidates(groups,'state','ascending')),['600005.SH','600003.SH','600003.SH','600004.SH','600001.SH','600006.SH']);
 assert.equal(sorted[2],first);
 assert.equal(sorted[3],same);
 assert.equal(sorted[2].alternatives,first.alternatives);
 assert.equal(groups[0],first);
 assert.notEqual(sortCandidates(groups,'','ascending'),groups);
 assert.deepEqual(sortCandidates(groups,'','ascending'),groups);
});

test('research priority puts verification first and follows market ordering only within that tier',()=>{
 const features={position:{strength:{return20Percentile:70},metrics:{atr14:1,volumeRatio20:1.5,rangePosition60Percent:20}}};
 const item=(code,kind,qualified=false)=>group(row(code,{qualified,reference:{trigger:11,invalidation:10},research:{...features,plan:{kind}}}));
 const groups=[item('600001.SH','range-support'),item('600002.SH','trend-pullback'),item('600003.SH','trend-continuation',true)];
 assert.deepEqual(codes(sortCandidates(groups,'priority','descending',null,'mixed_or_transition')),['600003.SH','600001.SH','600002.SH']);
 assert.deepEqual(codes(sortCandidates(groups,'priority','descending',null,'broad_uptrend')),['600003.SH','600002.SH','600001.SH']);
 assert.equal(groups[1].row.qualified,false);
});
