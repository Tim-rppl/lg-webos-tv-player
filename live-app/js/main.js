(function (global) {
  'use strict';

  var TV = global.TV;

  // BACK on the live screen: a second press within 2s leaves the app
  var EXIT_WINDOW_MS = 2000;
  var backAt = 0;

  function exit() {
    var now = Date.now();
    if (now - backAt > EXIT_WINDOW_MS) {
      backAt = now;
      TV.toast.show('再按一次返回键退出', EXIT_WINDOW_MS);
      return;
    }
    try {
      if (global.webOS && typeof global.webOS.platformBack === 'function') {
        global.webOS.platformBack();
        return;
      }
    } catch (e) {}
    try { global.close(); } catch (e2) {}
  }

  TV.liveApp = { exit: exit };

  function initPreviewScaling() {
    if (String(global.location.search || '').indexOf('preview') === -1) return;
    document.body.classList.add('preview-mode');
    var canvas = document.getElementById('tv-canvas');
    function applyScale() {
      var s = Math.min(global.innerWidth / 1920, global.innerHeight / 1080);
      if (canvas) canvas.style.transform = 'scale(' + s + ')';
    }
    applyScale();
    global.addEventListener('resize', applyScale);
  }

  // Leave the stream running in the background costs the TV for nothing:
  // stop it when the app is hidden and tune in again when it comes back
  function onVisibility() {
    var hidden = document.hidden || document.webkitHidden;
    if (hidden) TV.pages.live.suspend();
    else TV.pages.live.resume();
  }

  function boot() {
    initPreviewScaling();
    TV.keys.init();
    TV.keys.addListener(function (action, meta) {
      return TV.pages.live.handleKey(action, meta);
    });
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('webkitvisibilitychange', onVisibility);
    TV.pages.live.mount(document.getElementById('live-layer'));
  }

  boot();
})(window);
