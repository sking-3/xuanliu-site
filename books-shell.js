/* Progressive enhancement only: no data requests, storage or research calculations. */
(() => {
  'use strict';
  const root = document.documentElement;
  root.classList.add('books-shell-preparing');
  const init = () => {
  try {
  const body = document.body;
  const sidebar = document.querySelector('.books-sidebar');
  const nav = sidebar && sidebar.querySelector('.books-nav');
  if (!body?.classList.contains('books-shell') || !nav || sidebar.querySelector('.books-menu-toggle')) return;

  const sections = new Map([
    ['市场总览', 'market'], ['A股选股', 'a-shares'], ['美股选股', 'us'],
    ['带单员广场', 'traders'], ['公司研究', 'companies'], ['交易员研习', 'library'], ['研究工具', 'tools'],
  ]);
  for (const link of nav.querySelectorAll('a')) {
    if (link.getAttribute('href') === '../../screening/history.html') {
      link.remove();
      continue;
    }
    const section = sections.get(link.textContent.trim());
    if (section) link.setAttribute('data-books-nav', section);
  }

  const mobile = window.matchMedia('(max-width: 760px)');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'books-menu-toggle';
  toggle.textContent = '导航菜单';
  if (!nav.id) nav.id = 'books-primary-navigation';
  const panel = document.createElement('div');
  panel.id = 'books-menu-panel';
  panel.className = 'books-menu-panel';
  toggle.setAttribute('aria-controls', panel.id);
  toggle.setAttribute('aria-expanded', 'false');
  sidebar.insertBefore(toggle, nav);
  sidebar.insertBefore(panel, nav);
  panel.appendChild(nav);
  const shortcuts = sidebar.querySelector('.books-shortcuts');
  if (shortcuts) panel.appendChild(shortcuts);
  nav.hidden = false;
  body.classList.add('books-shell-enhanced');

  const menuIsOpen = () => toggle.getAttribute('aria-expanded') === 'true';
  const setOpen = (open, restoreFocus = false) => {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '收起导航' : '导航菜单';
    panel.hidden = mobile.matches && !open;
    panel.inert = panel.hidden;
    if (restoreFocus) toggle.focus();
    showNavigation();
    scheduleHide();
  };
  const navigationState = {hidden:null, pointer:false};
  const recall = document.createElement('button');
  recall.type = 'button';
  recall.className = 'books-nav-recall';
  recall.textContent = '导航';
  recall.setAttribute('aria-label', '显示导航');
  if (!sidebar.id) sidebar.id = 'books-navigation-shell';
  recall.setAttribute('aria-controls', sidebar.id);
  body.appendChild(recall);
  let hideTimer = null;
  let lastScrollY = window.scrollY;
  let revealBottom = 0;

  function renderNavigation(hidden) {
    if (navigationState.hidden === hidden) return;
    navigationState.hidden = hidden;
    sidebar.setAttribute('data-nav-hidden', String(hidden));
    recall.hidden = !hidden;
  }
  function cancelHide() {
    window.clearTimeout(hideTimer);
    hideTimer = null;
  }
  function showNavigation() {
    cancelHide();
    renderNavigation(false);
  }
  function updateRevealBoundary() {
    revealBottom = Number.parseFloat(getComputedStyle(sidebar).top) + sidebar.offsetHeight + 12;
  }
  function canHide() {
    return !document.hidden && (window.innerWidth >= 1100 || mobile.matches) && window.scrollY > 160;
  }
  function isPinned() {
    return navigationState.pointer || menuIsOpen()
      || sidebar.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
  }
  function scheduleHide() {
    if (!canHide() || isPinned()) {
      showNavigation();
      return;
    }
    if (hideTimer !== null || navigationState.hidden) return;
    hideTimer = window.setTimeout(() => {
      hideTimer = null;
      if (canHide() && !isPinned()) renderNavigation(true);
    }, 2400);
  }
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y < lastScrollY || !canHide()) showNavigation();
    lastScrollY = y;
    scheduleHide();
  }, {passive:true});
  window.addEventListener('pointermove', (event) => {
    if (mobile.matches || event.pointerType === 'touch') return;
    const inside = event.clientY >= 0 && event.clientY <= revealBottom;
    if (inside === navigationState.pointer) return;
    navigationState.pointer = inside;
    if (inside) showNavigation();
    else scheduleHide();
  }, {passive:true});
  document.addEventListener('pointerleave', () => {
    navigationState.pointer = false;
    scheduleHide();
  });
  sidebar.addEventListener('focusin', () => {
    showNavigation();
    scheduleHide();
  });
  sidebar.addEventListener('focusout', () => window.setTimeout(() => {
    if (mobile.matches && menuIsOpen() && !sidebar.contains(document.activeElement)) setOpen(false);
    else scheduleHide();
  }, 0));
  window.addEventListener('resize', () => {
    navigationState.pointer = false;
    updateRevealBoundary();
    showNavigation();
    scheduleHide();
  });
  document.addEventListener('visibilitychange', () => {
    navigationState.pointer = false;
    showNavigation();
    scheduleHide();
  });
  recall.addEventListener('click', () => {
    showNavigation();
    if (mobile.matches) setOpen(true, true);
    else scheduleHide();
  });
  toggle.addEventListener('click', () => setOpen(!menuIsOpen()));
  document.addEventListener('click', (event) => {
    if (mobile.matches && menuIsOpen() && !sidebar.contains(event.target) && !recall.contains(event.target)) {
      setOpen(false, sidebar.contains(document.activeElement));
    }
  });
  panel.addEventListener('click', (event) => {
    if (mobile.matches && event.target.closest?.('a')) setOpen(false, true);
  });
  sidebar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mobile.matches && menuIsOpen()) {
      event.preventDefault();
      setOpen(false, true);
    }
  });
  const syncViewport = () => {
    const focusInPanel = panel.contains(document.activeElement);
    setOpen(false, mobile.matches && focusInPanel);
    // A hidden mobile toggle must not retain keyboard focus on desktop.
    if (!mobile.matches && document.activeElement === toggle) {
      (nav.querySelector('[aria-current]') || nav.querySelector('a')).focus();
    }
  };
  mobile.addEventListener('change', syncViewport);
  syncViewport();
  updateRevealBoundary();
  if (typeof ResizeObserver === 'function') {
    const navigationResize = new ResizeObserver(updateRevealBoundary);
    navigationResize.observe(sidebar);
    const ticker = document.getElementById('index-ticker');
    if (ticker) navigationResize.observe(ticker);
  }
  // Restore a consistent navigation state when returning through the browser cache.
  window.addEventListener('pageshow', event => {
    if (event.persisted) { syncViewport(); updateRevealBoundary(); }
  });

  // All existing skip links must move keyboard focus, not only the viewport.
  document.querySelectorAll('.skip, .skip-link').forEach((link) => {
    const href = link.getAttribute('href');
    if (!href || !href.startsWith('#')) return;
    const target = document.getElementById(href.slice(1));
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    link.addEventListener('click', () => target.focus({ preventScroll: true }));
  });
  } finally {
    root.classList.remove('books-shell-preparing');
  }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
