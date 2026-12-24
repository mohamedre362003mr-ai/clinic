'use strict';
/* Real visible height for phone drawers/menus.
   100dvh still over-reports on some Android browsers while their bottom
   address/nav bar overlays the page, which hid the last drawer items
   («عرض الموقع» / logout) under that bar on a real device. visualViewport
   reports the area actually visible, so publish it as --app-height and
   keep it fresh on resize / visualViewport changes / rotation. CSS falls
   back to 100dvh/100svh when this has not run yet. */
(function () {
  var root = document.documentElement;
  var queued = false;
  function apply() {
    queued = false;
    var vv = window.visualViewport;
    var h = vv && vv.height ? vv.height : window.innerHeight;
    if (h > 0) root.style.setProperty('--app-height', Math.round(h) + 'px');
  }
  function queue() {
    if (queued) return;
    queued = true;
    if (window.requestAnimationFrame) requestAnimationFrame(apply);
    else setTimeout(apply, 16);
  }
  apply();
  window.addEventListener('resize', queue, { passive: true });
  window.addEventListener('orientationchange', function () { queue(); setTimeout(queue, 250); }, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', queue, { passive: true });
    window.visualViewport.addEventListener('scroll', queue, { passive: true });
  }
})();
