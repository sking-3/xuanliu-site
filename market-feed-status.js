'use strict';
// Provider frames update their own quotes; loading a frame never verifies prices.
(() => {
  if (window.BooksMarketFeeds) { window.BooksMarketFeeds.scan(); return; }
  const sourceScript = 'https://s3.tradingview.com/external-embedding/embed-widget-market-overview.js';
  const states = new Map(), queue = [];
  let active = 0, suspended = false, pumping = false, viewport = null;
  // Mobile browsers frequently keep a blocked provider frame alive without a load
  // event. Do not leave a large blank card on screen while waiting for it.
  const mobileMode = typeof matchMedia==='function' && matchMedia('(max-width: 760px)').matches;
  const loadTimeoutMs = mobileMode ? 3500 : 12000;
  const frameTimeoutMs = mobileMode ? 1800 : 5000;
  const queueTimeoutMs = loadTimeoutMs;
  function phase(s, value) { s.phase = value; s.section.setAttribute('data-feed-state', value); }
  function recovery(s, expand) {
    s.controls.hidden = false;
    if (s.shortcuts) { s.shortcuts.hidden = false; if (expand) s.shortcuts.open = true; }
  }
  function setRetry(s, available) {
    if (!s.retry) return;
    s.retry.disabled = !available && s.controls.hidden;
    s.retry.setAttribute('aria-disabled', String(!available));
  }
  function stopWatching(s) {
    clearTimeout(s.timer); clearTimeout(s.queueTimer); s.timer = null; s.queueTimer = null; s.observer?.disconnect(); s.observer = null;
    if (s.frame && s.onLoad) s.frame.removeEventListener?.('load', s.onLoad);
    s.onLoad = null;
  }
  function release(s) { if (s.loading) { s.loading = false; active--; } }
  function armQueueTimeout(s) {
    if (s.phase !== 'queued' || suspended || document.hidden || !eligible(s)) {
      clearTimeout(s.queueTimer); s.queueTimer = null;
      return;
    }
    if (s.queueTimer !== null) return;
    const timer = setTimeout(() => {
      if (s.queueTimer !== timer) return;
      s.queueTimer = null;
      if (s.phase === 'queued' && !suspended && !document.hidden && eligible(s)) fail(s, '行情等待超时，可打开站内图表。');
    }, queueTimeoutMs);
    s.queueTimer = timer;
  }
  function embedded(s, message) {
    stopWatching(s); release(s); phase(s, 'embedded');
    s.status.textContent = message;
    s.area.hidden = false; recovery(s, false); setRetry(s, true); pump();
  }
  function fail(s, message) {
    stopWatching(s); release(s); phase(s, 'error');
    s.status.textContent = message;
    s.area.hidden = true; recovery(s, true); setRetry(s, true); pump();
  }
  function watch(s) {
    const generation = s.generation, container = s.container;
    const observer = new MutationObserver(() => {
      const frame = container.querySelector('iframe');
      if (!frame || s.observer !== observer || generation !== s.generation || suspended) return;
      frame.title = s.label + '（TradingView）'; s.frame = frame;
      s.onLoad = () => {
        if (s.observer === observer && generation === s.generation && !suspended) embedded(s, 'TradingView 组件已载入，报价内容待核验。');
      };
      frame.addEventListener('load', s.onLoad, {once:true});
      observer.disconnect();
    });
    s.observer = observer; observer.observe(container, {childList:true, subtree:true});
    s.timer = setTimeout(() => {
      if (s.observer !== observer || generation !== s.generation || suspended) return;
      const frame=s.area.querySelector('iframe');
      if (frame) {
        s.status.textContent='组件已建立，仍在等待来源完成加载…';
        s.timer=setTimeout(()=>{if(s.observer===observer&&generation===s.generation&&!suspended)fail(s,'来源未完成加载，可打开站内图表。');},frameTimeoutMs);
      } else fail(s, '行情组件未能建立，可打开站内图表。');
    }, loadTimeoutMs);
  }
  function start(s) {
    const generation = ++s.generation;
    stopWatching(s); s.loading = true; active++; phase(s, 'loading');
    setRetry(s, false); s.status.textContent = '正在加载行情组件，报价将由来源逐项更新…';
    s.area.hidden = false; s.pendingError = false;
    const container = document.createElement('div'), widget = document.createElement('div');
    container.className = 'tradingview-widget-container'; widget.className = 'tradingview-widget-container__widget';
    container.append(widget); s.area.replaceChildren(container); s.container = container; s.frame = null;
    watch(s);
    const script = document.createElement('script'); script.src = sourceScript; script.async = true;
    script.textContent = JSON.stringify(s.config);
    script.onerror = () => {
      if (generation !== s.generation || s.phase === 'queued') return;
      if (suspended) s.pendingError = true;
      else fail(s, '行情组件加载失败，可打开站内图表。');
    };
    container.append(script);
  }
  function eligible(s) { return s.near && !s.section.closest?.('details:not([open])'); }
  function pump() {
    if (pumping || suspended || document.hidden) return;
    pumping = true;
    try {
      while (active < 2) {
        const index = queue.findIndex(s => s.phase === 'queued' && eligible(s));
        if (index < 0) break;
        const [s] = queue.splice(index, 1); start(s);
      }
    } finally { pumping = false; }
  }
  function enqueue(s) {
    phase(s, 'queued'); setRetry(s, false);
    s.status.textContent = '行情组件等待载入；进入可视区域后连接来源。';
    if (!queue.includes(s)) queue.push(s); armQueueTimeout(s); pump();
  }
  function observe(s) {
    if (viewport) {
      const rect = s.section.getBoundingClientRect?.();
      s.near = !!rect && rect.top < (innerHeight || 0) + 240 && rect.bottom > -240;
      viewport.observe(s.section); armQueueTimeout(s); pump();
    } else { s.near = true; armQueueTimeout(s); pump(); }
  }
  function createViewport() {
    if (!window.IntersectionObserver) return;
    viewport = new window.IntersectionObserver(entries => {
      for (const entry of entries) { const s = states.get(entry.target); if (s) { s.near = entry.isIntersecting; armQueueTimeout(s); } }
      pump();
    }, {rootMargin:'240px 0px'});
  }
  function scan() {
    if (suspended) return;
    document.querySelectorAll('.public-feed').forEach((section, index) => {
      if (section.dataset?.localFeed === 'crypto' || states.has(section)) return;
      const area = section.querySelector('.feed-widget-area'), status = section.querySelector('.feed-status');
      const controls = section.querySelector('.feed-controls'), retry = section.querySelector('.feed-retry');
      const configNode = section.querySelector('script[data-feed-config]');
      if (!area || !status || !controls || !configNode) return;
      const s = {section,area,status,controls,retry,shortcuts:section.querySelector('.symbol-shortcuts'),generation:0,timer:null,queueTimer:null,observer:null,frame:null,onLoad:null,loading:false,near:false,phase:null,
        label:section.querySelector('h2,h3')?.textContent || '市场行情'};
      states.set(section, s);
      if (!area.id) area.id = 'market-feed-area-' + index;
      try { s.config = JSON.parse(configNode.textContent); }
      catch {
        fail(s, '行情暂时无法加载，可打开站内图表。');
        if (retry) { retry.disabled = true; retry.setAttribute('aria-disabled', 'true'); }
        return;
      }
      retry?.addEventListener('click', () => { if (s.phase === 'error' || s.phase === 'embedded') enqueue(s); });
      enqueue(s); observe(s);
    });
    pump();
  }
  window.addEventListener('message', event => {
    if (suspended || event.origin !== 'https://www.tradingview-widget.com') return;
    for (const s of states.values()) {
      if (s.phase === 'queued') continue;
      const frame = s.area.querySelector('iframe');
      if (!frame || event.source !== frame.contentWindow) continue;
      const name = event.data && event.data.name;
      if (name === 'tv-widget-ready' || name === 'tv-widget-load') embedded(s, 'TradingView 组件已响应，报价内容待核验。');
      else if (name === 'tv-widget-no-data') fail(s, '来源暂无可用行情，可打开站内图表。');
    }
  });
  function updateQueue() {
    for (const s of queue) armQueueTimeout(s);
    pump();
  }
  document.addEventListener?.('visibilitychange', updateQueue);
  document.addEventListener?.('toggle', event => { if (event.target?.tagName === 'DETAILS') updateQueue(); }, true);
  window.addEventListener('pagehide', () => {
    suspended = true; viewport?.disconnect(); viewport = null;
    for (const s of states.values()) {
      // Retain unfinished embeds for BFCache; detaching an async script cannot cancel it safely.
      stopWatching(s); release(s);
    }
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted || !suspended) return;
    suspended = false;
    for (const s of states.values()) {
      if (s.phase === 'queued') s.near = false;
      if (s.phase === 'loading') { s.loading = true; active++; }
    }
    createViewport();
    for (const s of states.values()) {
      if (s.phase === 'queued') observe(s);
      else if (s.phase === 'loading') {
        if (s.pendingError) fail(s, '行情组件加载失败，可打开站内图表。');
        else {
          const frame = s.area.querySelector('iframe');
          if (frame) { frame.title = s.label + '（TradingView）'; s.frame = frame; embedded(s, '已保留原组件，报价内容待核验。'); }
          else watch(s);
        }
      }
    }
    pump();
  });
  window.BooksMarketFeeds = {scan};
  createViewport(); scan();
})();
