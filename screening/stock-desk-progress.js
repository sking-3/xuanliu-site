'use strict';
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.BooksStockDeskProgress=api;
})(globalThis,()=>{
 const formatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const dateNumber=value=>typeof value==='string'?Date.parse(value):NaN;
 const count=value=>Number.isInteger(value)&&value>=0;
 const number=value=>value.toLocaleString('zh-CN');
 const stamp=value=>formatter.format(new Date(value))+' 北京';
 const validTime=(value,now)=>dateNumber(value)<=now;
 const stageLabel={calendar:'交易日历',market:'证券名册',indices:'指数基准',collecting:'个股日线','pattern-statistics':'形态统计',
  'entry-current':'突破条件','viprasol-study':'策略研究',institutions:'公开披露','desk-watches':'候选筛选',tracking:'跟踪记录',
  'opportunity-tracking':'跟踪记录','market-preference':'市场偏好','market-position':'个股位置','decision-analogues':'同类样本',
  'decision-context':'个股研究','card-evidence':'卡片证据'};

 function taskOnDate(task,day,now){
  if(task?.day!==day||!validTime(task.startedAt,now)||
   (task.finishedAt!=null&&(!validTime(task.finishedAt,now)||dateNumber(task.finishedAt)<dateNumber(task.startedAt))))return null;
  return task;
 }
 function newest(first,second){
  if(!first)return second;
  if(!second)return first;
  return dateNumber(first.finishedAt??first.startedAt)>=dateNumber(second.finishedAt??second.startedAt)?first:second;
 }
 function snapshotDetail(report,phase,day,coverage,now){
  if(!report)return [];
  const rows=report.current;
  const parts=[(report.day===day?'本批 ':'上次发布 ')+report.day];
  if(phase==='close'){
   if(coverage?.day===report.day&&coverage.generation===report.generation&&count(coverage.total)&&coverage.total>0&&
    count(coverage.ready)&&count(coverage.missing)&&coverage.ready+coverage.missing===coverage.total){
    parts.push('有效日线 '+number(coverage.ready)+'/'+number(coverage.total)+' 只');
   }
   parts.push(number(new Set(rows.map(row=>row.code)).size)+' 只候选 · '+number(rows.length)+' 条条件');
   parts.push('触发 '+number(rows.filter(row=>row.state==='triggered_B').length)+' 条');
  }else{
   const shortlist=report.summary?.shortlistCount;
   if(count(shortlist))parts.push('小名单 '+number(shortlist)+' 只');
   parts.push('保留观察 '+number(rows.length)+' 只');
   parts.push('越过观察价 '+number(rows.filter(row=>row.state==='triggered_B').length)+' 只');
   if(Array.isArray(report.missing)){
    const noQuote=report.missing.filter(row=>row.retryable===true).length;
    const excluded=report.missing.filter(row=>row.retryable===false).length;
    if(noQuote)parts.push('未取得可核验报价 '+number(noQuote)+' 只');
    if(excluded)parts.push('复核排除 '+number(excluded)+' 只');
   }
  }
  const verified=rows.filter(row=>row.qualified===true).length;
  parts.push('通过入场验证 '+number(verified)+(phase==='close'?' 条':' 只'));
  if(rows.length&&rows.every(row=>row.active===false||row.displayState==='expired'||dateNumber(row.activeUntil)<=now))parts.push('条件已过期');
  if(phase==='a14'&&!rows.length){
   if(validTime(report.computedAt,now))parts.push('批次计算 '+stamp(report.computedAt));
  }else if(validTime(report.asOf,now))parts.push('来源时点 '+stamp(report.asOf));
  return parts;
 }
 function taskState(task,label,running,afterWindow){
  if(task?.status==='running'&&!afterWindow){
   const {checked,total}=task;
   const amount=count(total)&&total>0&&count(checked)&&checked<=total?' · '+number(checked)+'/'+number(total)+' 只':'';
   return {status:'running',message:running+amount};
  }
  if(task?.status==='held')return {status:'restricted',message:label+'来源访问暂停'};
  if(task?.status==='failed')return {status:'failed',message:label+'任务失败'};
  if(task?.status==='waiting_source'&&!afterWindow)return {status:'waiting',message:label+'等待来源数据'};
  return null;
 }
 function viewProgress({calendar,now=Date.now(),progress={},reports={},readAt,loading,error}={}){
  const local=calendar?.clock('CN',now),day=local?.date??null,session=day&&calendar.session('CN',day);
  const view=(phase,label,due,windowEnded=false)=>{
   const published=reports[phase];
   const report=published&&(!day||published.day<=day)?published:null;
   const detail=snapshotDetail(report,phase,day,progress?.closeCoverage,now);
   if(typeof error==='string'&&error){
    if(validTime(readAt,now))detail.push('最近成功读取 '+stamp(readAt));
    detail.push('本次页面读取失败');
   }
   const output=(status,message)=>({status,message,detail:detail.join(' · ')});
   if(!session?.verified)return output('unverified','交易日历待核验');
   if(!session.open)return output('closed','今日休市');
   if(report?.day===day)return output('published','今日'+label+'已发布');
   if(local.time<due)return output('not_due','今日'+label+'计划 '+due.slice(0,2)+':'+due.slice(2,4)+(due.endsWith('00')?'':':'+due.slice(4))+'（北京）');
   if(error||loading&&!validTime(readAt,now))return output('unverified','今日'+label+'任务状态待核验');
   if(phase==='a14'){
    const task=taskOnDate(progress?.a14,day,now);
    const active=taskState(task,label,'正在复核14:00报价',windowEnded);
    if(active)return output(active.status,active.message);
    return output('waiting',windowEnded?'14:00复核窗口已结束，今日尚无发布':'今日14:00复核尚未发布');
   }
   const daily=taskOnDate(progress?.daily,day,now),desk=taskOnDate(progress?.desk,day,now),task=newest(desk,daily);
   const collecting=['calendar','market','indices','collecting'].includes(daily?.stage);
   const action=task===desk?'正在计算收盘选股':collecting?'正在读取收盘日线':'正在计算收盘数据';
   const active=taskState(task,label,action+(stageLabel[task?.stage]?' · '+stageLabel[task.stage]:''));
   if(active)return output(active.status,active.message);
   if(daily&&['complete','no_new_day'].includes(daily.status))return output('waiting','收盘日线已就绪，等待选股发布');
   return output('waiting','今日收盘任务尚未发布');
  };
  return {day,close:view('close','收盘','151000'),a14:view('a14','14:00复核','140030',local?.time>'141000')};
 }

 return {viewProgress};
});
