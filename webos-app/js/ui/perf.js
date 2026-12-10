(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  /**
   * Performance overlay (Settings -> 实机诊断 -> 性能浮层), for reading real
   * numbers off the TV. Costs nothing while off: no rAF loop, no observers.
   *
   * Shows: frames per second and the worst frame gap of the last second,
   * key response (keydown -> next frame) last / worst of the last 20 presses,
   * long tasks (>50ms main-thread blocks) in the last 10s, DOM node count and
   * JS heap size.
   */

  var el = null;
  var running = false;
  var rafId = 0;
  var frames = 0;
  var worstGap = 0;
  var lastFrameTs = 0;
  var secondStart = 0;
  var fps = 0;
  var fpsWorstGap = 0;
  var keyLatencies = [];
  var longTasks = [];
  var longTaskObserver = null;
  var unsubKey = null;
  var statsTimer = null;
  var domCount = 0;

  function now() {
    return global.performance && performance.now ? performance.now() : Date.now();
  }

  function frame(ts) {
    if (!running) return;
    if (lastFrameTs) {
      var gap = ts - lastFrameTs;
      if (gap > worstGap) worstGap = gap;
    }
    lastFrameTs = ts;
    frames++;
    if (!secondStart) secondStart = ts;
    if (ts - secondStart >= 1000) {
      fps = Math.round((frames * 1000) / (ts - secondStart));
      fpsWorstGap = Math.round(worstGap);
      frames = 0;
      worstGap = 0;
      secondStart = ts;
      render();
    }
    rafId = global.requestAnimationFrame(frame);
  }

  function onRawKey(info) {
    if (!running || info.type !== 'keydown') return;
    var t0 = now();
    // Raw listeners run before the app handles the key, in the same event:
    // the next animation frame comes after the handler's work.
    global.requestAnimationFrame(function () {
      keyLatencies.push(Math.round(now() - t0));
      if (keyLatencies.length > 20) keyLatencies.shift();
    });
  }

  function colorFor(value, good, ok) {
    if (value <= good) return '#00C060';
    if (value <= ok) return '#F5C04A';
    return '#FF6B6B';
  }

  function render() {
    if (!el) return;
    var cutoff = Date.now() - 10000;
    while (longTasks.length > 0 && longTasks[0].at < cutoff) longTasks.shift();
    var longMax = 0;
    for (var i = 0; i < longTasks.length; i++) longMax = Math.max(longMax, longTasks[i].ms);
    var lastKey = keyLatencies.length ? keyLatencies[keyLatencies.length - 1] : 0;
    var worstKey = 0;
    for (var k = 0; k < keyLatencies.length; k++) worstKey = Math.max(worstKey, keyLatencies[k]);
    var heap = global.performance && performance.memory
      ? Math.round(performance.memory.usedJSHeapSize / 1048576) + 'MB'
      : '—';

    el.innerHTML =
      '<div>FPS <b style="color:' + colorFor(60 - fps, 5, 20) + '">' + fps + '</b>' +
        ' · 最长帧 <b style="color:' + colorFor(fpsWorstGap, 34, 100) + '">' + fpsWorstGap + 'ms</b></div>' +
      '<div>按键响应 <b style="color:' + colorFor(lastKey, 50, 120) + '">' + lastKey + 'ms</b>' +
        ' · 最慢 <b style="color:' + colorFor(worstKey, 50, 120) + '">' + worstKey + 'ms</b></div>' +
      '<div>长任务(10s) <b style="color:' + colorFor(longTasks.length, 0, 3) + '">' + longTasks.length + '</b>' +
        (longMax ? ' · 最长 ' + Math.round(longMax) + 'ms' : '') + '</div>' +
      '<div>DOM ' + domCount + ' · 内存 ' + heap + '</div>';
  }

  function start() {
    if (running) return;
    running = true;
    el = document.createElement('div');
    el.id = 'perf-overlay';
    el.className = 'perf-overlay';
    var canvas = document.getElementById('tv-canvas') || document.body;
    canvas.appendChild(el);
    frames = 0;
    worstGap = 0;
    lastFrameTs = 0;
    secondStart = 0;
    rafId = global.requestAnimationFrame(frame);
    unsubKey = TV.keys.addRawListener(onRawKey);
    try {
      if (typeof global.PerformanceObserver === 'function') {
        longTaskObserver = new PerformanceObserver(function (list) {
          var entries = list.getEntries();
          for (var i = 0; i < entries.length; i++) {
            longTasks.push({ at: Date.now(), ms: entries[i].duration });
          }
        });
        longTaskObserver.observe({ entryTypes: ['longtask'] });
      }
    } catch (e) {
      longTaskObserver = null;
    }
    domCount = document.getElementsByTagName('*').length;
    statsTimer = setInterval(function () {
      domCount = document.getElementsByTagName('*').length;
    }, 2000);
    render();
  }

  function stop() {
    if (!running) return;
    running = false;
    if (rafId) global.cancelAnimationFrame(rafId);
    rafId = 0;
    if (unsubKey) unsubKey();
    unsubKey = null;
    if (longTaskObserver) {
      try { longTaskObserver.disconnect(); } catch (e) {}
      longTaskObserver = null;
    }
    if (statsTimer) clearInterval(statsTimer);
    statsTimer = null;
    if (el && el.parentNode) el.parentNode.removeChild(el);
    el = null;
    keyLatencies = [];
    longTasks = [];
  }

  function setEnabled(on) {
    if (on) start();
    else stop();
  }

  TV.perf = {
    setEnabled: setEnabled,
    isEnabled: function () { return running; },
  };
})(window);
