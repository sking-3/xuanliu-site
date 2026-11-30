'use strict';
(() => {
  const research = document.querySelector('.home-research-fold');
  const narrow = matchMedia('(max-width: 760px)');
  let narrowOpen = false;

  function restoreNarrow() {
    research.open = narrowOpen || research.contains(document.activeElement);
  }

  if (narrow.matches) restoreNarrow();
  else research.open = true;
  narrow.addEventListener('change', event => {
    if (event.matches) {
      restoreNarrow();
    } else {
      narrowOpen = research.open;
      research.open = true;
    }
  });
})();
