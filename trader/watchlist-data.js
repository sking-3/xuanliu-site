/* Watchlist research uses only the public archives already served by Books. */
(function(root,factory){
  if(typeof module==='object'&&module.exports){
    module.exports=factory(require('./trade-replay-data.js'),require('./trade-replay-model.js'),require('./position-observations.js'));
  }else root.BooksTraderWatchData=factory(root.BooksTradeReplayData,root.BooksTradeReplayModel,root.BooksPositionObservations);
})(globalThis,function(replayData,model,observations){
  'use strict';
  const day=86400000, archiveLimit=4*1024*1024;
  const wallet=/^0x[0-9a-f]{40}$/, monthPattern=/^\d{4}-(?:0[1-9]|1[0-2])$/;
  const stampPattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const scope='default_perp_dex';
  const statuses={complete:'完整公开快照',partial:'部分可见',hidden:'未公开',unavailable:'来源不可用',stale:'历史快照'};
  const displayTime=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const month=time=>new Date(time).toISOString().slice(0,7);
  const validTime=(value,now)=>typeof value==='string'&&stampPattern.test(value)&&Number.isFinite(Date.parse(value))&&
    Date.parse(value)<=now+5000&&new Date(value).toISOString()===value;
  function validIndex(index,accountId,now){
    const latest=index?.latest;
    if(index?.schemaVersion!==1||index.exchange!=='Hyperliquid'||index.accountId!==accountId||!Array.isArray(index.months)||
      index.months.length>120||new Set(index.months).size!==index.months.length||!index.months.every(value=>typeof value==='string'&&monthPattern.test(value))||
      !validTime(latest?.observedAt,now)||latest.scope!==scope||!Object.hasOwn(statuses,latest.status)||!index.months.includes(latest.observedAt.slice(0,7))){
      throw Error('archive_index');
    }
    return index;
  }
  function validMonth(data,accountId,name,now){
    if(data?.schemaVersion!==1||data.exchange!=='Hyperliquid'||data.accountId!==accountId||data.month!==name||
      !Array.isArray(data.snapshots)||data.snapshots.length>5000)throw Error('archive_month');
    let previous=-Infinity;
    return data.snapshots.map(raw=>{
      if(raw.exchange!=='Hyperliquid'||raw.accountId!==accountId||raw.scope!==scope||!validTime(raw.observedAt,now)||
        raw.observedAt.slice(0,7)!==name||Date.parse(raw.observedAt)<=previous)throw Error('archive_observation');
      previous=Date.parse(raw.observedAt);
      const value=observations.clean(raw);
      return {...value,observed:previous,source:validTime(value.sourceTime,now)?Date.parse(value.sourceTime):NaN};
    });
  }
  function decimal(quantity){
    const [coefficient,exponent]=quantity.toLowerCase().split('e');
    if(exponent===undefined)return coefficient;
    const [whole,fraction='']=coefficient.split('.'),digits=whole+fraction,point=whole.length+Number(exponent);
    if(point<=0)return '0.'+'0'.repeat(-point)+digits;
    if(point>=digits.length)return digits.padEnd(point,'0');
    return digits.slice(0,point)+'.'+digits.slice(point);
  }
  function complete(snapshot){
    return snapshot.status==='complete'&&Boolean(snapshot.evidenceSha256)&&Number.isFinite(snapshot.source)&&
      snapshot.source>=snapshot.observed-120000&&snapshot.source<=snapshot.observed+5000&&
      snapshot.positions.every(row=>row.key===row.symbol+':'+row.side&&['long','short'].includes(row.side)&&row.quantityUnit===row.symbol&&row.quantity!==null);
  }
  function changes(snapshots,accountId,since,now){
    const records=[];
    let before=null,clock=-Infinity;
    for(const after of snapshots){
      if(!complete(after)||after.source<=clock){before=null;continue;}
      clock=after.source;
      if(before&&after.source>=since&&after.source<=now){
        const old=new Map(before.positions.map(row=>[row.key,row])), current=new Map(after.positions.map(row=>[row.key,row]));
        for(const key of new Set([...old.keys(),...current.keys()])){
          const prior=old.get(key),next=current.get(key),row=next||prior;
          const delta=model.add(next?decimal(next.quantity):'0',prior?model.neg(decimal(prior.quantity)):'0');
          if(delta==='0')continue;
          const action=!prior?'open':!next?'close':delta.startsWith('-')?'decrease':'increase';
          records.push({id:JSON.stringify(['hl-observation',accountId,key,before.source,after.source]),time:after.source,from:before.source,
            symbol:row.symbol,side:row.side,action,quantity:delta.replace(/^-/,'') ,source:'仓位快照推断',
            href:'position-history/hyperliquid/'+accountId+'/'+after.observedAt.slice(0,7)+'.json'});
        }
      }
      before=after;
    }
    return records;
  }
  async function boundedJson(response){
    if(!response.body||Number(response.headers.get('content-length'))>archiveLimit)throw Error('archive_size');
    const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),parts=[];
    let done=false, size=0;
    try{
      while(!done){
        const result=await reader.read();done=result.done;
        if(done)break;
        size+=result.value.byteLength;
        if(size>archiveLimit)throw Error('archive_size');
        parts.push(decoder.decode(result.value,{stream:true}));
      }
      parts.push(decoder.decode());
      return JSON.parse(parts.join(''));
    }finally{if(!done)await reader.cancel().catch(()=>{});}
  }
  function create(env){
    const replay=replayData.create(env),pending=new Map();
    function archive(path){
      if(pending.has(path))return pending.get(path);
      const request=(async()=>{
        const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
        try{
          const response=await env.fetch(path,{signal:controller.signal,cache:'no-cache',credentials:'omit',redirect:'error'});
          if(response.status===404)return null;
          if(!response.ok)throw Error('archive_read');
          return await boundedJson(response);
        }finally{clearTimeout(timer);}
      })().finally(()=>pending.delete(path));
      pending.set(path,request);
      return request;
    }
    async function publicPositions(accountId,since,now){
      const base='position-history/hyperliquid/'+accountId+'/';
      try{
        const index=await archive(base+'index.json');
        if(!index)return {records:[],coverage:'仓位归档暂无可见资料'};
        validIndex(index,accountId,now);
        const names=index.months.filter(name=>name>=month(since)&&name<=month(now)).sort().slice(-2);
        const monthly=await Promise.all(names.map(async name=>validMonth(await archive(base+name+'.json'),accountId,name,now)));
        const state=now-Date.parse(index.latest.observedAt)>3600000?'历史 · ':'';
        return {records:changes(monthly.flat(),accountId,since,now),
          coverage:'仓位归档 '+displayTime.format(Date.parse(index.latest.observedAt))+' · '+state+statuses[index.latest.status]};
      }catch{
        return {records:[],coverage:'仓位归档读取或校验失败',failed:true};
      }
    }
    async function publicFills(accountId,since,now){
      try{
        const {account,source,unavailable}=await replay.savedFills(accountId);
        if(!account)return {records:[],failed:unavailable,coverage:unavailable?'逐笔归档读取失败':source?.status==='stopped'?'逐笔采集已暂停 · 暂无账户样本':'逐笔归档暂无账户样本'};
        const notes=[account.coveredThrough?'逐笔覆盖截至 '+displayTime.format(account.coveredThrough):'逐笔归档当前无已核验覆盖'];
        if(account.gap)notes.push('有覆盖缺口');
        if(account.receivedCount>=50)notes.push('至多最近 50 笔');
        if(source?.status==='stopped')notes.push('采集已暂停');
        if(account.errorCode||unavailable)notes.push('新资料未取得');
        const records=model.hyperliquidEvents(account.rows).filter(row=>row.time>=since&&row.time<=now)
          .map(row=>({id:accountId+':'+row.id,time:row.time,from:null,symbol:row.symbol,side:row.positionSide,action:row.effect,
            quantity:row.quantity,price:row.price,source:'官方逐笔成交',href:'hyperliquid-fills.json'}));
        return {records,coverage:notes.join(' · ')};
      }catch{
        return {records:[],coverage:'逐笔归档读取或校验失败',failed:true};
      }
    }
    async function hyperliquid(accountId,{since,signal}={}){
      signal?.throwIfAborted();
      if(typeof accountId!=='string'||!wallet.test(accountId))throw Error('watchlist_account');
      const now=Date.now(),start=Number.isFinite(since)?Math.max(since,now-7*day):now-7*day;
      const results=await Promise.all([publicFills(accountId,start,now),publicPositions(accountId,start,now)]);
      signal?.throwIfAborted();
      const records=results.flatMap(result=>result.records).sort((a,b)=>b.time-a.time||a.id.localeCompare(b.id));
      const failedSources=['官方逐笔成交','仓位快照推断'].filter((_,index)=>results[index].failed);
      return {records,coverage:results.map(result=>result.coverage),failedSources,...(failedSources.length===2?{failed:true}:{})};
    }
    return {hyperliquid};
  }
  return {create};
});
