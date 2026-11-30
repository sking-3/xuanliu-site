/* Provider-owned quotes/news. Rotation runs only while the live panel is visible. */
(() => {
  'use strict';
  const chart = new URL('chart.html', location.href).href;
  const rotationMs=3*60*1000,loadTimeoutMs=typeof matchMedia==='function'&&matchMedia('(max-width: 760px)').matches?8000:15000;
  const settings = {
    active: {
      script:'embed-widget-mini-symbol-overview.js', title:'跨市场观察报价',
      config:{colorTheme:'light',dateRange:'1D',locale:'zh_CN',width:'100%',height:180,
        largeChartUrl:chart,isTransparent:true},
      symbols:{a:'SSE:000001',us:'NASDAQ:AAPL',crypto:'BITGET:BTCUSDT'},
      names:{a:'A股 · 上证指数',us:'美股 · Apple',crypto:'加密 · Bitcoin / USDT'},
      notes:{a:'上证指数 · CNY · 日终；来源未提供报价时间',us:'Apple · USD · 可能延迟；来源未提供逐笔时间',crypto:'Bitcoin · Bitget · USDT；来源未提供逐笔时间'},
      note:'观察标的报价 · 时效以来源标记为准'
    },
    macro: {
      script:'embed-widget-timeline.js', title:'市场快讯',
      config:{feedMode:'all_symbols',displayMode:'regular',colorTheme:'light',locale:'zh_CN',width:'100%',height:180},
      note:'新闻按来源发布时间展示'
    }
  };
  for (const card of document.querySelectorAll('[data-pulse]')) {
    const spec=settings[card.dataset.pulse],live=card.querySelector('.pulse-live'),saved=card.querySelector('.pulse-saved');
    const marketName=card.querySelector('.pulse-market-name'),pause=card.querySelector('.pulse-pause');
    const host=card.querySelector('.pulse-host'),state=card.querySelector('.pulse-state'),buttons=card.querySelectorAll('[data-view]');
    const liveButton=[...buttons].find(button=>button.dataset.view==='live'),liveLabel=liveButton.textContent;
    const macro=card.dataset.pulse==='macro';
    const markets=Object.keys(spec.symbols||{});
    const drawer=card.closest?.('details');
    const inactive=()=>document.hidden || (drawer && !drawer.open);
    let onUnavailable;
    let marketIndex=1,paused=false,rotationTimer=null,nextRotationAt=null,remaining=rotationMs;
    let selected=card.dataset.defaultView||'live',observer=null,timer=null,generation=0,failed=false,frameLoaded=false;
    const currentMarket=()=>markets[marketIndex];
    const updateLiveLabel=()=>{liveButton.textContent=failed||macro&&selected==='live'&&frameLoaded?'重试'+liveLabel:liveLabel;};
    const rotationNote=card.querySelector('.pulse-rotation-note');
    function progress(){if(!rotationNote)return;const seconds=Math.max(0,Math.ceil(((nextRotationAt||Date.now()+remaining)-Date.now())/1000));rotationNote.textContent=paused?'轮播已暂停':`自动轮播 · ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} 后切换 · A股 / 美股 / 加密`;}
    function stopRotation(){clearTimeout(rotationTimer);rotationTimer=null;}
    function rotateLater(){
      stopRotation();
      if(markets.length<2||paused||failed||selected!=='live'||inactive())return;
      if(nextRotationAt===null)nextRotationAt=Date.now()+remaining;
      progress();rotationTimer=setTimeout(()=>{if(inactive()||selected!=='live'){stopRotation();return;}marketIndex=(marketIndex+1)%markets.length;nextRotationAt=Date.now()+rotationMs;remaining=rotationMs;clear();show();},Math.max(0,nextRotationAt-Date.now()));
    }
    function clear() {
      generation++;clearTimeout(timer);timer=null;stopRotation();observer?.disconnect();host.replaceChildren();frameLoaded=false;
    }
    function show() {
      if(failed)selected='saved';
      updateLiveLabel();
      live.hidden=selected!=='live';saved.hidden=selected==='live';
      for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.view===selected));
      // Keep pending provider scripts attached; removing their host does not cancel async initialization.
      if(inactive()||live.hidden){clearTimeout(timer);timer=null;stopRotation();return;}
      if(markets.length>1&&!paused&&nextRotationAt!==null&&Date.now()>=nextRotationAt){const steps=1+Math.floor((Date.now()-nextRotationAt)/rotationMs);marketIndex=(marketIndex+steps)%markets.length;nextRotationAt+=steps*rotationMs;clear();}
      if(marketName)marketName.textContent=spec.names[currentMarket()];
      if(host.firstChild){if(host.querySelector('iframe')){if(!frameLoaded&&timer===null)timer=setTimeout(onUnavailable,loadTimeoutMs);rotateLater();}else if(timer===null)timer=setTimeout(onUnavailable,loadTimeoutMs);return;}
      if(failed)return;
      const stamp=++generation;
      const container=document.createElement('div'),slot=document.createElement('div');
      container.className='tradingview-widget-container';slot.className='tradingview-widget-container__widget';
      container.append(slot);host.append(container);frameLoaded=false;host.setAttribute('data-pulse-state','loading');state.textContent='正在连接来源…';
      function unavailable() {
        if(stamp!==generation)return;
        generation++;clearTimeout(timer);stopRotation();observer?.disconnect();
        failed=true;host.setAttribute('data-pulse-state','error');selected='saved';show();
        notice.hidden=false;
        if(pause)pause.disabled=true;
      }
      onUnavailable=unavailable;
      observer=new MutationObserver(()=>{
        const frame=container.querySelector('iframe');
        if(stamp!==generation||!frame)return;
        frame.title=spec.title+' · '+(spec.names?.[currentMarket()]||'市场快讯')+' · TradingView';observer.disconnect();
        frame.addEventListener('load',()=>{
          if(stamp!==generation||failed)return;
          frameLoaded=true;
          clearTimeout(timer);
          host.setAttribute('data-pulse-state','embedded');
          state.textContent=macro?'外部组件已载入，快讯内容待核验。可重试或查看来源。':spec.notes?.[currentMarket()]||spec.note;
          updateLiveLabel();
          rotateLater();
        },{once:true});
        frame.addEventListener('error',unavailable,{once:true});        rotateLater();
      });
      observer.observe(container,{childList:true,subtree:true});
      const script=document.createElement('script');script.async=true;
      script.src='https://s3.tradingview.com/external-embedding/'+spec.script;
      script.textContent=JSON.stringify({...spec.config,...(spec.symbols?{symbol:spec.symbols[currentMarket()]}:{})});script.onerror=unavailable;
      timer=setTimeout(unavailable,loadTimeoutMs);container.append(script);
    }
    const notice=document.createElement('p');notice.className='pulse-state pulse-failure';notice.setAttribute('role','status');
    notice.hidden=true;notice.textContent='动态来源未加载，显示保存的快照。可重试连接。';
    if(card.insertBefore)card.insertBefore(notice,saved);else card.append(notice);
    for(const b of buttons)b.addEventListener('click',()=>{
      if(b===liveButton&&(failed||macro&&selected==='live'&&frameLoaded)){
        clear();failed=false;notice.hidden=true;
        nextRotationAt=null;remaining=rotationMs;if(pause)pause.disabled=false;
      }
      selected=b.dataset.view;show();
    });
    pause?.addEventListener('click',()=>{
      if(!paused)remaining=nextRotationAt===null?rotationMs:Math.max(0,nextRotationAt-Date.now());else nextRotationAt=Date.now()+remaining;
      paused=!paused;pause.setAttribute('aria-pressed',String(paused));pause.textContent=paused?'继续轮播':'暂停轮播';progress();
      if(paused)stopRotation();else rotateLater();
    });
    drawer?.addEventListener('toggle',show);
    document.addEventListener('visibilitychange',show);
    if(markets.length>1)setInterval(()=>{if(!inactive()&&selected==='live')progress();},1000);
    show();
  }
})();
