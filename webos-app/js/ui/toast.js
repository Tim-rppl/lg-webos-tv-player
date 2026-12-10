(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var timer = null;

  function show(message, durationMs) {
    var el = document.getElementById('toast-banner');
    if (!el) return;
    el.textContent = String(message || '');
    el.classList.remove('hidden');
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      el.classList.add('hidden');
      timer = null;
    }, durationMs || 2600);
  }

  function hide() {
    var el = document.getElementById('toast-banner');
    if (el) el.classList.add('hidden');
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  TV.toast = {
    show: show,
    hide: hide,
  };
})(window);
