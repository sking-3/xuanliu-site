'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const calendar=require('../market-calendar.js');
const {viewProgress}=require('../screening/stock-desk-progress.js');

const date='2026-12-01',previous='2026-11-30';
const at=(time,day=date)=>day+'T'+time+'+08:00';
const task=(status,started,fields={})=>({day:date,status,startedAt:at(started),finishedAt:null,...fields});
const report=(day,source,fields={})=>({day,generation:day+'-1',asOf:at(source,day),current:[],...fields});
const row=(code='600000.SH',extra={})=>({code,state:'near_B',qualified:false,activeUntil:at('09:30:00'),...extra});
const show=(clock,fields={})=>viewProgress({calendar,now:Date.parse(at(clock)),...fields});

test('today’s schedules are shown independently from the dated previous publications',()=>{
 const reports={close:report(previous,'15:00:00',{current:[row()]}),a14:report(previous,'14:00:31',{current:[row(undefined,{activeUntil:at('15:00:00',previous)})]})};
 const state=show('00:30:00',{reports});
 assert.equal(state.day,date);
 assert.equal(state.close.status,'not_due');
 assert.match(state.close.message,/计划 15:10/);
 assert.match(state.close.detail,/上次发布 2026-11-30.*1 只候选.*来源时点/);
 assert.doesNotMatch(state.close.detail,/已过期/);
 assert.equal(state.a14.status,'not_due');
 assert.match(state.a14.message,/计划 14:00:30/);
 assert.match(state.a14.detail,/上次发布 2026-11-30.*保留观察 1 只.*条件已过期/);
 assert.equal(show('14:00:29').a14.status,'not_due');
 assert.equal(show('14:00:30').a14.status,'waiting');
 assert.equal(show('15:09:59').close.status,'not_due');
 assert.equal(show('15:10:00').close.status,'waiting');
});

test('verified holidays and unsupported calendar years use historical context without claiming active jobs',()=>{
 const reports={close:report(previous,'15:00:00')};
 const holiday=viewProgress({calendar,now:Date.parse(at('17:00:00','2027-02-12')),reports});
 const unknown=viewProgress({calendar,now:Date.parse(at('17:00:00','2028-02-03')),reports});
 assert.equal(holiday.close.status,'closed');
 assert.equal(holiday.a14.status,'closed');
 assert.equal(unknown.close.status,'unverified');
 assert.match(unknown.close.detail,/上次发布 2026-11-30/);
 const missing=viewProgress({now:Date.parse(at('17:00:00')),reports});
 assert.equal(missing.day,null);
 assert.equal(missing.close.status,'unverified');
 assert.match(missing.close.detail,/上次发布 2026-11-30/);
});

test('only same date trustworthy collector progress is presented as running',()=>{
 const reports={close:report(previous,'15:00:00',{current:[row()]})};
 const daily=task('running','15:10:01',{stage:'collecting',total:3460,checked:2300,ready:2299,missing:1});
 const live=show('16:00:00',{reports,progress:{daily}});
 assert.equal(live.close.status,'running');
 assert.match(live.close.message,/正在读取收盘日线.*2,300\/3,460/);
 assert.match(live.close.detail,/上次发布 2026-11-30.*已过期/);
 for(const change of [{day:previous},{startedAt:at('17:00:00')},{finishedAt:at('15:10:00')}]){
  const old=show('16:00:00',{reports,progress:{daily:{...daily,...change}}});
  assert.equal(old.close.status,'waiting');
  assert.doesNotMatch(old.close.message,/运行|正在|2,300/);
 }
});

test('collector wait, downstream computation and failed refresh do not publish a batch',()=>{
 const ready=task('complete','15:10:00',{finishedAt:at('15:32:00')});
 const desk=task('running','15:35:00',{stage:'market-position',checked:1000,total:3460});
 assert.match(show('16:00:00',{progress:{daily:task('waiting_source','15:10:00')}}).close.message,/等待来源数据/);
 assert.match(show('16:00:00',{progress:{daily:ready}}).close.message,/日线已就绪，等待选股发布/);
 assert.match(show('16:00:00',{progress:{daily:ready,desk}}).close.message,/正在计算收盘选股.*1,000\/3,460/);
 const failed=show('16:00:00',{progress:{daily:ready,desk:{...desk,status:'failed',finishedAt:at('15:46:00')}}});
 assert.equal(failed.close.status,'failed');
 assert.match(failed.close.message,/任务失败/);
});

test('after 14:00 task window, stale running or wait-source state cannot imply continued capture',()=>{
 const a14=task('waiting_source','14:03:00',{finishedAt:at('14:03:30')});
 assert.match(show('14:06:00',{progress:{a14}}).a14.message,/等待来源数据/);
 assert.match(show('14:11:00',{progress:{a14}}).a14.message,/窗口已结束.*尚无发布/);
 assert.equal(show('14:11:00',{progress:{a14:{...a14,status:'failed'}}}).a14.status,'failed');
 assert.equal(show('14:11:00',{progress:{a14:{...a14,status:'held'}}}).a14.status,'restricted');
});

test('a verified publication takes precedence, counts unique stocks and reports only matching coverage',()=>{
 const current=[row('600000.SH',{state:'triggered_B',qualified:true,activeUntil:at('09:30:00','2026-12-02')}),row('600000.SH'),row('000001.SZ')];
 const reports={close:report(date,'15:00:00',{current}),a14:report(date,'14:00:34',{summary:{shortlistCount:5},current:[
  row('600000.SH',{state:'triggered_B',activeUntil:at('15:00:00')}),row('000001.SZ',{activeUntil:at('15:00:00')})
 ],missing:[{retryable:true},{retryable:true},{retryable:false}]})};
 const closeCoverage={day:date,generation:reports.close.generation,total:3460,ready:3450,missing:10};
 const progress={closeCoverage,desk:task('failed','15:55:00',{finishedAt:at('15:58:00')})};
 const state=show('16:00:00',{reports,progress});
 assert.equal(state.close.status,'published');
 assert.match(state.close.detail,/有效日线 3,450\/3,460 只.*2 只候选.*3 条条件.*触发 1 条.*通过入场验证 1 条/);
 assert.doesNotMatch(state.close.detail,/已过期/);
 assert.equal(state.a14.status,'published');
 assert.match(state.a14.detail,/小名单 5 只.*保留观察 2 只.*越过观察价 1 只.*未取得可核验报价 2 只.*复核排除 1 只.*通过入场验证 0 只.*已过期.*来源时点/);
 for(const change of [{day:previous},{generation:'other'},{missing:9}]){
  const other=show('16:00:00',{reports,progress:{closeCoverage:{...closeCoverage,...change}}});
  assert.doesNotMatch(other.close.detail,/有效日线/);
 }
});

test('published real zero and read outage are distinct',()=>{
 const a14=report(date,'14:00:31',{summary:{shortlistCount:0},missing:[]});
 const reports={a14,close:report(previous,'15:00:00',{current:[row()]})};
 const before=show('16:10:00',{loading:true});
 assert.equal(before.close.status,'unverified');
 assert.doesNotMatch(before.close.detail,/0/);
 const failed=show('16:10:00',{reports,error:'读取超时',readAt:at('16:02:00')});
 assert.equal(failed.close.status,'unverified');
 assert.match(failed.close.detail,/上次发布.*最近成功读取.*页面读取失败/);
 assert.equal(failed.a14.status,'published');
 assert.match(failed.a14.detail,/小名单 0 只.*通过入场验证 0 只.*页面读取失败/);
 assert.doesNotMatch(failed.a14.detail,/条件已过期/);
});
