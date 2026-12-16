(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var KEY_MAP = {
    38: 'UP',
    40: 'DOWN',
    37: 'LEFT',
    39: 'RIGHT',
    13: 'OK',
    461: 'BACK',
    27: 'BACK',
    8: 'BACK',
    415: 'PLAY',
    19: 'PAUSE',
    413: 'STOP',
    417: 'FF',
    412: 'RW',
    403: 'RED',
    404: 'GREEN',
    405: 'YELLOW',
    406: 'BLUE',
    33: 'CH_UP',     // LG remote CH+ (PageUp)
    34: 'CH_DOWN',   // LG remote CH- (PageDown)
  };

  var listeners = [];
  var rawListeners = [];
  var lastDirTime = 0;
  var DIR_THROTTLE_MS = 120;

  var okDownTime = 0;
  var okLongTimer = null;
  var okLongFired = false;

  var dirHoldKey = null;
  var dirHoldStart = 0;

  function resolveKey(e) {
    var code = e.keyCode || e.which || 0;
    if (KEY_MAP[code]) return KEY_MAP[code];
    if (code >= 48 && code <= 57) return 'DIGIT_' + (code - 48);
    if (e.key === 'ArrowUp') return 'UP';
    if (e.key === 'ArrowDown') return 'DOWN';
    if (e.key === 'ArrowLeft') return 'LEFT';
    if (e.key === 'ArrowRight') return 'RIGHT';
    if (e.key === 'Enter') return 'OK';
    if (e.key === 'Escape' || e.key === 'Backspace') return 'BACK';
    return null;
  }

  function dispatch(action, meta) {
    for (var i = listeners.length - 1; i >= 0; i--) {
      var handled = listeners[i](action, meta || {});
      if (handled) return true;
    }
    return false;
  }

  function onKeyDown(e) {
    var code = e.keyCode || e.which || 0;
    for (var r = 0; r < rawListeners.length; r++) {
      rawListeners[r]({ key: e.key || '', keyCode: code, type: 'keydown' });
    }

    var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
    var action = resolveKey(e);

    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (code === 461 || code === 27) {
        e.preventDefault();
        e.target.blur();
        dispatch('BACK', { fromInput: true });
      }
      return;
    }

    if (!action) return;

    // Prevent browser default scrolling or back navigation
    if (
      action === 'UP' ||
      action === 'DOWN' ||
      action === 'LEFT' ||
      action === 'RIGHT' ||
      action === 'OK' ||
      action === 'BACK' ||
      action === 'RED' ||
      action === 'GREEN' ||
      action === 'YELLOW' ||
      action === 'BLUE'
    ) {
      e.preventDefault();
    }

    // Direction key repeat throttle (120ms/step) + hold duration tracking
    if (action === 'UP' || action === 'DOWN' || action === 'LEFT' || action === 'RIGHT') {
      var now = Date.now();
      if (!e.repeat || dirHoldKey !== action) {
        dirHoldKey = action;
        dirHoldStart = now;
        lastDirTime = now;
        dispatch(action, { repeat: false, holdMs: 0, keyCode: code });
      } else if (now - lastDirTime >= DIR_THROTTLE_MS) {
        lastDirTime = now;
        dispatch(action, { repeat: true, holdMs: now - dirHoldStart, keyCode: code });
      }
      return;
    }

    // OK long-press detection (>600ms)
    if (action === 'OK') {
      if (e.repeat) return;
      okDownTime = Date.now();
      okLongFired = false;
      if (okLongTimer) clearTimeout(okLongTimer);
      okLongTimer = setTimeout(function () {
        okLongFired = true;
        dispatch('OK_LONG', { keyCode: code });
      }, 600);
      return;
    }

    dispatch(action, { repeat: Boolean(e.repeat), keyCode: code });
  }

  function onKeyUp(e) {
    var code = e.keyCode || e.which || 0;
    var action = resolveKey(e);
    if (!action) return;

    if (action === 'LEFT' || action === 'RIGHT' || action === 'UP' || action === 'DOWN') {
      if (dirHoldKey === action) {
        var held = Date.now() - dirHoldStart;
        dirHoldKey = null;
        dirHoldStart = 0;
        dispatch(action + '_UP', { holdMs: held, keyCode: code });
      }
      return;
    }

    if (action === 'OK') {
      if (okLongTimer) {
        clearTimeout(okLongTimer);
        okLongTimer = null;
      }
      if (!okLongFired && okDownTime > 0) {
        okDownTime = 0;
        dispatch('OK', { keyCode: code });
      }
      okLongFired = false;
    }
  }

  /**
   * Opening the app again while it runs in the background (HOME, then its
   * icon): webOS brings it back by itself, since appinfo.json does not set
   * handlesRelaunch. Should a webOSRelaunch event still arrive, the app asks
   * to be shown, as LG documents; without that it would stay hidden.
   */
  function bringToFront() {
    var sys = global.webOSSystem || global.PalmSystem;
    try {
      if (sys && typeof sys.activate === 'function') sys.activate();
    } catch (e) {}
  }

  function init() {
    global.addEventListener('keydown', onKeyDown, true);
    global.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('webOSRelaunch', bringToFront, true);
  }

  function addListener(fn) {
    listeners.push(fn);
    return function () {
      var idx = listeners.indexOf(fn);
      if (idx >= 0) listeners.splice(idx, 1);
    };
  }

  function addRawListener(fn) {
    rawListeners.push(fn);
    return function () {
      var idx = rawListeners.indexOf(fn);
      if (idx >= 0) rawListeners.splice(idx, 1);
    };
  }

  TV.keys = {
    init: init,
    addListener: addListener,
    addRawListener: addRawListener,
    dispatch: dispatch,
  };
})(window);
