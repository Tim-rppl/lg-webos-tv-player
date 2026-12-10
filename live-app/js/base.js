(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  /** The few helpers the live screen needs (the movie app's are far larger). */

  var SETTINGS_KEY = 'tv.liveSettings';
  var DEFAULTS = {
    liveShowAll: false,     // false: only the usual channels (TV.live FAVORITES)
    playerEngine: 'hlsjs',  // 'hlsjs' | 'native'
  };
  var settings = null;

  function peekSettings() {
    if (!settings) {
      var saved = {};
      try { saved = JSON.parse(global.localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch (e) {}
      settings = Object.assign({}, DEFAULTS, saved);
    }
    return settings;
  }

  function saveSettings(patch) {
    settings = Object.assign({}, peekSettings(), patch);
    try { global.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
    return settings;
  }

  TV.store = { peekSettings: peekSettings, saveSettings: saveSettings };

  function fetchWithTimeout(url, timeoutMs) {
    var ms = timeoutMs || 8000;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var options = { method: 'GET', credentials: 'omit' };
    if (controller) options.signal = controller.signal;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        if (controller) { try { controller.abort(); } catch (e) {} }
        reject(new Error('timeout'));
      }, ms);
      fetch(url, options).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      }).then(function (text) {
        clearTimeout(timer);
        resolve(text);
      }, function (err) {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  TV.net = { fetchWithTimeout: fetchWithTimeout };

  TV.util = {
    escapeHtml: function (s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
  };

  var toastTimer = null;
  TV.toast = {
    show: function (message, durationMs) {
      var el = document.getElementById('toast-banner');
      if (!el) return;
      el.textContent = String(message || '');
      el.classList.remove('hidden');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        el.classList.add('hidden');
        toastTimer = null;
      }, durationMs || 2600);
    },
  };
})(window);
