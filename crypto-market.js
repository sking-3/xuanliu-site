'use strict';
// Read-only crypto quotes. Public endpoints only; no API keys and no order capability.
(() => {
  const pairs = [
    ['BTC-USDT','BTCUSDT','Bitcoin'],['ETH-USDT','ETHUSDT','Ethereum'],['SOL-USDT','SOLUSDT','Solana'],
    ['XRP-USDT','XRPUSDT','XRP'],['DOGE-USDT','DOGEUSDT','Dogecoin'],['ADA-USDT','ADAUSDT','Cardano'],
    ['AVAX-USDT','AVAXUSDT','Avalanche'],['LINK-USDT','LINKUSDT','Chainlink'],['DOT-USDT','DOTUSDT','Polkadot'],
    ['LTC-USDT','LTCUSDT','Litecoin'],['BCH-USDT','BCHUSDT','Bitcoin Cash'],['UNI-USDT','UNIUSDT','Uniswap'],
    ['AAVE-USDT','AAVEUSDT','Aave'],['NEAR-USDT','NEARUSDT','NEAR'],['ATOM-USDT','ATOMUSDT','Cosmos'],
    ['FIL-USDT','FILUSDT','Filecoin'],['XLM-USDT','XLMUSDT','Stellar'],['SHIB-USDT','SHIBUSDT','Shiba Inu'],
    ['SUI-USDT','SUIUSDT','Sui'],['PEPE-USDT','PEPEUSDT','Pepe']
  ].map(([id, instrument, name]) => ({id, instrument, name}));
  const byInstrument = new Map(pairs.map(p => [p.instrument, p]));
  const providerLabel = {bitget:'Bitget'};
  const quoteMaxAge=90_000, pushWait=6_000, retryEvery=15_000, heartbeatEvery=30_000, pongWait=10_000;
  const maxRestBackoff=120_000, maxTargetedPairs=3;
  let sourceUnavailable = false, lastQuoteAt = 0;
  const mounts = document.querySelectorAll('[data-crypto-feed]');
  if (!mounts.length) return;
  const renderedRows = new WeakMap();
  const visiblePairs = mount => mount.dataset.scope === 'full' ? pairs : pairs.slice(0, 8);
  const fresh = (quote,now) => quote && now-quote.ts<=quoteMaxAge;
  const quoteTime = ts => new Date(ts).toLocaleTimeString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'});
  const clean = value => (typeof value === 'number' || (typeof value === 'string' && value.trim())) && Number.isFinite(Number(value)) ? Number(value) : null;
  const pct = (last, open, change) => {
    const direct = clean(change);
    if (direct !== null) return direct * 100;
    const l=clean(last), o=clean(open);
    return l !== null && o ? ((l-o)/o)*100 : null;
  };
  function render(mount, state) {
    const now=Date.now(), displayed=visiblePairs(mount);
    const quotes=displayed.map(pair=>state.get(pair.id)).filter(Boolean);
    const status=quotes.sort((a,b)=>b.ts-a.ts)[0];
    const freshCount=quotes.filter(quote=>fresh(quote,now)).length, staleCount=quotes.length-freshCount;
    const host = mount.querySelector('.crypto-quote-list');
    const unavailable = !status && restChecked;
    const stale = !!status && !freshCount;
    const rateLimited = now < rateLimitUntil;
    const sourceNote = restStopped ? 'REST 来源已拒绝访问，等待推送恢复。' :
      rateLimited ? 'REST 来源限流，稍后重试。' : '可稍后重试。';
    mount.dataset.cryptoState = unavailable ? 'error' : stale ? 'stale' : staleCount ? 'partial-stale' :
      freshCount===displayed.length ? 'ready' : freshCount ? 'partial' : 'loading';
    const rows = unavailable ? '<div class="crypto-quote-empty"><strong>当前列表暂无可用报价</strong><p>' + sourceNote + '</p>' +
      (restStopped || rateLimited ? '' : '<button type="button" data-crypto-retry>重试</button>') + '</div>' : displayed.map(pair => {
      const q=state.get(pair.id), price=q?.price, change=q?.change;
      const quoteStale = !!q && !fresh(q,now);
      const changeText=change === null || change === undefined ? '--' : `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
      const cls=change === null || change === undefined ? '' : change >= 0 ? 'up' : 'down';
      return `<div class="crypto-quote-row" data-quote-state="${!q ? 'loading' : quoteStale ? 'stale' : 'ready'}"><div><strong>${pair.name}</strong><small>${pair.id}</small></div><div class="crypto-quote-value"><strong>${price === null || price === undefined ? '--' : Number(price).toLocaleString('en-US',{maximumFractionDigits:8})}</strong><span class="${cls}">${changeText}</span></div><small class="crypto-quote-source">${q ? `${providerLabel[q.provider]||q.provider}${quoteStale ? ' · 报价已过期' : ''} · ${quoteTime(q.ts)}` : '等待来源'}</small></div>`;
    }).join('');
    let focusStatus = false;
    if (host && renderedRows.get(host) !== rows) {
      const previousRetry = host.querySelector('[data-crypto-retry]');
      const hadRetryFocus = previousRetry && document.activeElement === previousRetry;
      host.innerHTML = rows;
      renderedRows.set(host, rows);
      const retry = host.querySelector('[data-crypto-retry]');
      retry?.addEventListener('click', () => refresh(true));
      if (hadRetryFocus) {
        if (retry) retry.focus({preventScroll:true});
        else focusStatus = true;
      }
    }
    const statusNode=mount.querySelector('[data-crypto-status]');
    const coverage=`${freshCount}/${displayed.length} 对有近期报价`;
    if(statusNode) {
      if(unavailable)statusNode.textContent=coverage+' · '+sourceNote;
      else if(stale)statusNode.textContent=coverage+' · 行情暂未更新 · 上次来源 '+quoteTime(status.ts)+'（北京）';
      else if(status){
        const aged=staleCount?' · '+staleCount+' 个交易对报价已过期':'';
        statusNode.textContent=coverage+' · 来源：Bitget · '+quoteTime(status.ts)+'（北京）'+aged;
      }else statusNode.textContent='正在连接 Bitget 公开行情…';
      if(!unavailable&&freshCount<displayed.length&&(restStopped||rateLimited))statusNode.textContent+=' · '+sourceNote;
      if(focusStatus)statusNode.focus();
    }
  }
  function apply(state, pair, provider, last, open, change, ts) {
    const price = clean(last), timestamp = clean(ts);
    if (price === null || price <= 0 || timestamp === null || timestamp <= 0 || timestamp > Date.now() + 5000) return null;
    if (state.has(pair.id) && timestamp <= state.get(pair.id).ts) return timestamp;
    lastQuoteAt = Math.max(lastQuoteAt, timestamp);
    sourceUnavailable = false;
    state.set(pair.id, {id:pair.id, provider, price, change:pct(last, open, change), ts:timestamp});
    schedulePaint();
    return timestamp;
  }
  function paint() {
    lastPaintAt=Date.now();
    for (const mount of mounts) render(mount,state);
    document.dispatchEvent(new CustomEvent('books:bitget-quotes', {detail:{
      quotes:[...state.values()], total:pairs.length, unavailable:sourceUnavailable
    }}));
  }
  let paintTimer,lastPaintAt=0;
  function schedulePaint() {
    if (paintTimer || document.hidden) return;
    paintTimer = setTimeout(() => { paintTimer = null; paint(); }, 400);
  }
  async function fetchBitget(wanted,signal) {
    const requested=new Set(wanted);
    const targets=wanted.length<=maxTargetedPairs?wanted:[null];
    let useful=false;
    for(const target of targets){
      const url='https://api.bitget.com/api/v2/spot/market/tickers'+(target?'?symbol='+target.instrument:'');
      const response=await fetch(url,{signal,cache:'no-store'});
      if(!response.ok)throw Object.assign(Error('Bitget HTTP '+response.status),{
        status:response.status,retryAfter:response.headers?.get('retry-after')
      });
      const data=await response.json();
      if(signal.aborted)throw Error('Bitget request aborted');
      if(data?.code!=='00000'||!Array.isArray(data.data))continue;
      for(const item of data.data){
        const pair=byInstrument.get(item?.symbol);
        if(!requested.has(pair)||target&&target!==pair||clean(item.ts)>Date.now())continue;
        const stamp=apply(state,pair,'bitget',item.lastPr,item.open,item.change24h,item.ts);
        if(stamp!==null&&Date.now()-stamp<=quoteMaxAge)useful=true;
      }
    }
    if(!useful)throw Error('No usable Bitget ticker');
  }
  for(const mount of mounts) {
    mount.innerHTML='<div class="crypto-native-head"><span data-crypto-status tabindex="-1">正在连接 Bitget 公开行情…</span><a href="crypto.html">完整行情 ↗</a></div><div class="crypto-quote-list"></div><p class="crypto-native-note">公开只读行情 · 来源时间以交易所推送为准 · 不含交易权限</p>';
  }
  const state = new Map(), pushedAt=new Map();
  let socket,interval,pending,connectAfter=0,openingUntil=0,nextPing=0,pongBy=0,restAfter=0;
  let restChecked=false,restStopped=false,restDelay=retryEvery,rateLimitUntil=0;
  function healthyPush(now){
    return socket?.readyState===1&&pairs.every(pair=>now-(pushedAt.get(pair.id)||0)<=quoteMaxAge);
  }
  function missingForRest(now){
    if(socket?.readyState!==1)return pairs;
    return pairs.filter(pair=>now-(pushedAt.get(pair.id)||0)>quoteMaxAge&&now-(state.get(pair.id)?.ts||0)>=retryEvery);
  }
  function disconnect(){
    const active=socket;socket=null;pushedAt.clear();nextPing=0;pongBy=0;
    active?.close();
  }
  function connect(){
    if(typeof WebSocket!=='function')return;
    connectAfter=Date.now()+retryEvery;
    let active;
    try{active=new WebSocket('wss://ws.bitget.com/v2/ws/public');}
    catch{return;}
    socket=active;openingUntil=Date.now()+pushWait;
    const reconnect=()=>{
      if(socket!==active)return;
      disconnect();connectAfter=Date.now()+retryEvery;
      if(Date.now()>=restAfter)refresh();
    };
    active.onopen=()=>{
      if(socket!==active)return;
      nextPing=Date.now()+heartbeatEvery;
      active.send(JSON.stringify({op:'subscribe',args:pairs.map(pair=>({instType:'SPOT',channel:'ticker',instId:pair.instrument}))}));
    };
    active.onmessage=event=>{
      if(socket!==active||document.hidden)return;
      if(event.data==='pong'){pongBy=0;return;}
      let message;
      try{message=JSON.parse(event.data);}catch{return;}
      if(!Array.isArray(message?.data))return;
      for(const item of message.data){
        if(!item||typeof item!=='object')continue;
        const pair=byInstrument.get(item.instId||item.symbol||message.arg?.instId);
        if(!pair)continue;
        const stamp=apply(state,pair,'bitget',item.lastPr,item.open24h||item.open,item.change24h,item.ts);
        if(stamp!==null)pushedAt.set(pair.id,Math.max(pushedAt.get(pair.id)||0,stamp));
      }
      if(healthyPush(Date.now()))pending?.abort();
    };
    active.onerror=reconnect;
    active.onclose=reconnect;
  }
  async function refresh(manual=false) {
    const now=Date.now();
    if(pending||document.hidden||restStopped||now<rateLimitUntil||!manual&&now<restAfter||healthyPush(now))return;
    const wanted=missingForRest(now);
    if(!wanted.length)return;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),pushWait);
    pending=controller;restAfter=now+retryEvery;
    try{
      await fetchBitget(wanted,controller.signal);
      if(!controller.signal.aborted){restChecked=true;restDelay=retryEvery;}
    }catch(error){
      const failedAt=Date.now();
      if(pending!==controller||healthyPush(failedAt))return;
      restChecked=true;
      sourceUnavailable=!lastQuoteAt||failedAt-lastQuoteAt>quoteMaxAge;
      restDelay=Math.min(restDelay*2,maxRestBackoff);
      restAfter=failedAt+restDelay;
      if(error.status===401||error.status===403)restStopped=true;
      else if(error.status===429){
        const retryAt=/^\d+$/.test(error.retryAfter||'')?failedAt+Number(error.retryAfter)*1000:Date.parse(error.retryAfter);
        rateLimitUntil=Math.max(failedAt+maxRestBackoff,Number.isFinite(retryAt)?retryAt:0);
      }
    }
    finally{
      clearTimeout(timer);
      if(pending===controller){pending=null;schedulePaint();}
    }
  }
  function tick(){
    if(document.hidden)return;
    const now=Date.now();
    if(socket&&((pongBy&&now>=pongBy)||(socket.readyState===0&&now>=openingUntil))){
      disconnect();connectAfter=now+retryEvery;
    }
    if(!socket&&now>=connectAfter)connect();
    if(socket?.readyState===1&&nextPing&&now>=nextPing){
      socket.send('ping');nextPing=now+heartbeatEvery;pongBy=now+pongWait;
    }
    if((!socket||now>=openingUntil)&&now>=restAfter)refresh();
    if(now-lastPaintAt>=retryEvery)schedulePaint();
  }
  function start() {
    if (document.hidden || interval) return;
    connectAfter=0;tick();
    interval=setInterval(tick,3000);
  }
  paint();
  start();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { start(); schedulePaint(); return; }
    clearInterval(interval); interval = null;
    const request=pending;pending=null;request?.abort();
    clearTimeout(paintTimer);paintTimer=null;
    disconnect();
  });
})();
