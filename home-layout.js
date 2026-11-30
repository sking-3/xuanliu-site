'use strict';
(() => {
  const research = document.querySelector('.home-research-fold');
  const narrow = matchMedia('(max-width: 760px)');
  function syncResearch() {
    if (!narrow.matches) {
      research.open = true;
    } else if (!research.contains(document.activeElement)) {
      research.open = false;
    }
  }
  syncResearch();
  narrow.addEventListener('change', syncResearch);
})();
