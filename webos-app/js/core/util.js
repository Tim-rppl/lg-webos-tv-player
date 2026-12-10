(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripHtml(html) {
    if (!html) return '';
    return String(html)
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function formatTime(seconds) {
    var safe = Math.max(0, Math.floor(Number(seconds) || 0));
    var hrs = Math.floor(safe / 3600);
    var mins = Math.floor((safe % 3600) / 60);
    var secs = safe % 60;
    if (hrs > 0) {
      return pad2(hrs) + ':' + pad2(mins) + ':' + pad2(secs);
    }
    return pad2(mins) + ':' + pad2(secs);
  }

  function debounce(fn, delay) {
    var timer = null;
    return function () {
      var ctx = this;
      var args = arguments;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        fn.apply(ctx, args);
      }, delay);
    };
  }

  function clamp(val, min, max) {
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  function clone(obj) {
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (e) {
      return obj;
    }
  }

  function nowClock() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function normalizeBaseUrl(url) {
    if (!url) return '';
    return String(url).trim().replace(/\s+/g, '');
  }

  // Image loader: at most 6 concurrent loads.
  // Every rendered image joins a low-priority queue (so off-screen neighbours
  // still preload); images the IntersectionObserver reports as on screen jump
  // into a high-priority queue. Note that IntersectionObserver clips by
  // overflow:hidden ancestors, so it only ever reports truly visible images.
  // Detached images are skipped, and resetImages() drops everything queued by
  // the previous page so it cannot starve the new one.
  var imgHigh = [];
  var imgLow = [];
  var imgLoading = 0;
  // Poster CDNs speak HTTP/2 (one connection, multiplexed); posters are
  // ~25KB 270x405 webp, so 8 in flight is cheap to decode and hides latency.
  var MAX_CONCURRENT_IMAGES = 8;
  var imgObserver = null;
  var imgGeneration = 1;

  function isAttached(el) {
    if (el.isConnected !== undefined) return el.isConnected;
    return document.documentElement.contains(el);
  }

  function nextQueuedImage() {
    while (imgHigh.length > 0 || imgLow.length > 0) {
      var img = imgHigh.length > 0 ? imgHigh.shift() : imgLow.shift();
      if (img && img.getAttribute && img.getAttribute('data-src') && isAttached(img)) return img;
    }
    return null;
  }

  function pumpImageQueue() {
    while (imgLoading < MAX_CONCURRENT_IMAGES) {
      var img = nextQueuedImage();
      if (!img) return;
      var src = img.getAttribute('data-src');
      img.removeAttribute('data-src');
      if (imgObserver) imgObserver.unobserve(img);
      imgLoading++;
      (function (el, url) {
        var done = false;
        function finish() {
          if (done) return;
          done = true;
          el.onload = null;
          el.onerror = null;
          imgLoading = Math.max(0, imgLoading - 1);
          pumpImageQueue();
        }
        el.onload = function () {
          el.style.opacity = '1';
          var ph = el.previousElementSibling;
          if (ph && ph.className === 'poster-placeholder') ph.style.display = 'none';
          finish();
        };
        el.onerror = function () {
          el.style.display = 'none';
          tryFallback(el, url);
          finish();
        };
        el.src = url;
      })(img, src);
    }
  }

  /**
   * A rankings plugin may know another picture for a poster that failed
   * (TV.rankings.posterFallback(title, url) -> Promise<url or ''>): it is
   * queued like any other image. Tried once per image.
   */
  function tryFallback(el, url) {
    var plugin = global.TV && global.TV.rankings;
    if (!plugin || typeof plugin.posterFallback !== 'function' || el.getAttribute('data-fb')) return;
    el.setAttribute('data-fb', '1');
    plugin.posterFallback(el.getAttribute('alt') || '', url).then(function (alt) {
      if (!alt || alt === url || !isAttached(el)) return;
      el.style.display = '';
      el.setAttribute('data-src', alt);
      imgHigh.push(el);
      pumpImageQueue();
    }, function () {});
  }

  function ensureImgObserver() {
    if (imgObserver || typeof IntersectionObserver === 'undefined') return;
    imgObserver = new IntersectionObserver(function (entries) {
      var added = false;
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          var el = entries[i].target;
          imgObserver.unobserve(el);
          if (el.getAttribute('data-src')) {
            imgHigh.push(el);
            added = true;
          }
        }
      }
      if (added) pumpImageQueue();
    });
  }

  function observeImages(container) {
    if (!container) return;
    var imgs = container.querySelectorAll('img[data-src]');
    ensureImgObserver();
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.getAttribute('data-queued') === String(imgGeneration)) continue;
      img.setAttribute('data-queued', String(imgGeneration));
      imgLow.push(img);
      if (imgObserver) imgObserver.observe(img);
    }
    pumpImageQueue();
  }

  function resetImages() {
    imgGeneration++;
    imgHigh = [];
    imgLow = [];
    if (imgObserver) {
      imgObserver.disconnect();
      imgObserver = null;
    }
  }

  function createSvg(pathD, size, fill) {
    var s = size || 24;
    var f = fill ? 'currentColor' : 'none';
    var st = fill ? 'none' : 'currentColor';
    return (
      '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="' + f +
      '" stroke="' + st + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      pathD +
      '</svg>'
    );
  }

  TV.util = {
    escapeHtml: escapeHtml,
    stripHtml: stripHtml,
    pad2: pad2,
    formatTime: formatTime,
    debounce: debounce,
    clamp: clamp,
    clone: clone,
    nowClock: nowClock,
    normalizeBaseUrl: normalizeBaseUrl,
    observeImages: observeImages,
    resetImages: resetImages,
    createSvg: createSvg,
  };
})(window);
