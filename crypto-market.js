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
  let sourceUnavailable = false, lastQuoteAt = 0;
  const mounts = document.querySelectorAll('[data-crypto-feed]');
  if (!mounts.length) return;
  const visiblePairs = mount => mount.dataset.scope === 'full' ? pairs : pairs.slice(0, 8);
  const clean = value => (typeof value === 'number' || (typeof value === 'string' && value.trim())) && Number.isFinite(Number(value)) ? Number(value) : null;
  const pct = (last, open, change) => {
    const direct = clean(change);
    if (direct !== null) return direct * 100;
    const l=clean(last), o=clean(open);
    return l !== null && o ? ((l-o)/o)*100 : null;
  };
  function render(mount, state) {
    const status = [...state.values()].sort((a,b) => b.ts - a.ts)[0];
    const host = mount.querySelector('.crypto-quote-list');
    const unavailable = sourceUnavailable && !status;
    const stale = Boolean(lastQuoteAt && Date.now() - lastQuoteAt > quoteMaxAge);
    const stalePairs = visiblePairs(mount).filter(pair => state.has(pair.id) && Date.now() - state.get(pair.id).ts > quoteMaxAge);
    mount.dataset.cryptoState = unavailable ? 'error' : stale ? 'stale' : stalePairs.length ? 'partial-stale' : status ? 'ready' : 'loading';
    const rows = unavailable ? '<div class="crypto-quote-empty"><strong>交易所行情暂未连接</strong><p>Bitget 当前没有返回公开报价。请检查网络后重试。</p><button type="button" data-crypto-retry>重试</button></div>' : visiblePairs(mount).map(pair => {
      const q=state.get(pair.id), price=q?.price, change=q?.change;
      const quoteStale = Boolean(q && Date.now() - q.ts > quoteMaxAge);
      const changeText=change === null || change === undefined ? '--' : `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
      const cls=change === null || change === undefined ? '' : change >= 0 ? 'up' : 'down';
      return `<div class="crypto-quote-row" data-quote-state="${!q ? 'loading' : quoteStale ? 'stale' : 'ready'}"><div><strong>${pair.name}</strong><small>${pair.id}</small></div><div class="crypto-quote-value"><strong>${price === null || price === undefined ? '--' : Number(price).toLocaleString('en-US',{maximumFractionDigits:8})}</strong><span class="${cls}">${changeText}</span></div><small class="crypto-quote-source">${q ? `${providerLabel[q.provider]||q.provider}${quoteStale ? ' · 报价已过期' : ''} · ${new Date(q.ts).toLocaleTimeString('zh-CN',{hour12:false})}` : '等待来源'}</small></div>`;
    }).join('');
    if (host) { host.innerHTML = rows; host.querySelector('[data-crypto-retry]')?.addEventListener('click', refresh); }
    const statusNode=mount.querySelector('[data-crypto-status]');
    if(statusNode) statusNode.textContent = stalePairs.length && !stale ? `${stalePairs.length} 个交易对报价已过期 · 请按各行时间核对` : unavailable ? '交易所公开行情暂未连接，请重试或检查网络。' : stale ? `行情暂未更新 · 上次成功 ${new Date(lastQuoteAt).toLocaleTimeString('zh-CN',{hour12:false})}` : status ? `来源：${providerLabel[status.provider]||status.provider} · 公开行情 · ${new Date(status.ts).toLocaleTimeString('zh-CN',{hour12:false})}` : '正在连接 Bitget 公开行情…';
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
  async function fetchBitget(state,signal) {
    const response=await fetch('https://api.bitget.com/api/v2/spot/market/tickers',{signal,cache:'no-store'});
    if(!response.ok)throw Error(`HTTP ${response.status}`);
    const data=await response.json();
    if(signal.aborted)return;
    if (data?.code !== '00000' || !Array.isArray(data.data) || !data.data.some(item => byInstrument.has(item.symbol) && clean(item.lastPr)>0 && clean(item.ts)>0)) throw Error('Bitget ticker unavailable');
    for(const item of data.data) { const p=byInstrument.get(item.symbol); if(p) apply(state,p,'bitget',item.lastPr,item.open,item.change24h,item.ts); }
  }
  for(const mount of mounts) {
    mount.innerHTML='<div class="crypto-native-head"><span data-crypto-status>正在连接 Bitget 公开行情…</span><a href="crypto.html">完整行情 ↗</a></div><div class="crypto-quote-list"></div><p class="crypto-native-note">公开只读行情 · 来源时间以交易所推送为准 · 不含交易权限</p>';
  }
  const state = new Map(), pushedAt=new Map();
  let socket,interval,pending,connectAfter=0,openingUntil=0,nextPing=0,pongBy=0,restAfter=0;
  function healthyPush(now){
    return socket?.readyState===1&&pairs.every(pair=>now-(pushedAt.get(pair.id)||0)<=quoteMaxAge);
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
  async function refresh() {
    if(pending||document.hidden||healthyPush(Date.now()))return;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),pushWait);
    pending=controller;restAfter=Date.now()+retryEvery;
    try{await fetchBitget(state,controller.signal);}
    catch{if(pending===controller&&!healthyPush(Date.now()))sourceUnavailable=!lastQuoteAt||Date.now()-lastQuoteAt>quoteMaxAge;}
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
    if(now>=restAfter&&(!socket||now>=openingUntil)&&!healthyPush(now))refresh();
    if(now-lastPaintAt>=retryEvery)schedulePaint();
  }
  function start() {
    if (document.hidden || interval) return;
    connectAfter=0;restAfter=0;tick();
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
