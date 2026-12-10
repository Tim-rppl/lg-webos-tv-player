(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var memCache = {};

  function applyDomainRules(url) {
    if (!url || typeof url !== 'string') return url || '';
    var settings = TV.store.peekSettings();
    var rules = settings.domainRules || [];
    var out = url;
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r && r.from && r.to && out.indexOf(r.from) !== -1) {
        out = out.split(r.from).join(r.to);
      }
    }
    return out;
  }

  function buildProxiedUrl(url) {
    var settings = TV.store.peekSettings();
    var proxy = (settings.proxyUrl || '').trim();
    if (!proxy) return url;
    var base = proxy.replace(/\/+$/, '');
    return base + '/?url=' + encodeURIComponent(url);
  }

  function resolveImageUrl(url) {
    return applyDomainRules(url) || '';
  }

  function fetchWithTimeout(url, timeoutMs) {
    var ms = timeoutMs || 8000;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = null;
    var options = {
      method: 'GET',
      credentials: 'omit',
    };
    if (controller) {
      options.signal = controller.signal;
    }

    return new Promise(function (resolve, reject) {
      var settled = false;
      timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        if (controller) {
          try { controller.abort(); } catch (e) {}
        }
        reject(new Error('请求超时 (' + ms + 'ms)'));
      }, ms);

      fetch(url, options).then(
        function (res) {
          if (settled) return;
          clearTimeout(timer);
          if (!res.ok) {
            settled = true;
            reject(new Error('HTTP ' + res.status));
            return;
          }
          res.text().then(
            function (text) {
              if (settled) return;
              settled = true;
              resolve(text);
            },
            function (err) {
              if (settled) return;
              settled = true;
              reject(err);
            }
          );
        },
        function (err) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  /**
   * Unified JSON request wrapper:
   * - optional memory + localStorage cache (with stale fallback)
   * - optional proxy prefix (<proxy>/?url=<encoded>)
   * - 8s timeout + 1 retry
   * - optional persistTransform(data): slimmer copy written to localStorage
   *   (memory cache keeps the full response)
   */
  function requestJson(url, opts) {
    var o = opts || {};
    var timeoutMs = o.timeoutMs || 8000;
    var retries = o.retries !== undefined ? o.retries : 1;
    var cacheKey = o.cacheKey || '';
    var cacheTtl = o.cacheTtl || 0;
    var allowStale = Boolean(o.allowStale);
    var persistTransform = typeof o.persistTransform === 'function' ? o.persistTransform : null;
    var persist = o.persist !== false; // false: memory cache only

    // 1. Check memory cache
    if (cacheKey && memCache[cacheKey]) {
      var m = memCache[cacheKey];
      if (Date.now() - m.ts < m.ttl) {
        return Promise.resolve(m.data);
      }
    }

    // 2. Check localStorage cache
    var staleEntry = null;
    if (cacheKey && persist) {
      var lsEntry = TV.store.getCacheEntry(cacheKey);
      if (lsEntry) {
        if (Date.now() - lsEntry.ts < (lsEntry.ttl || cacheTtl)) {
          memCache[cacheKey] = lsEntry;
          return Promise.resolve(lsEntry.data);
        }
        staleEntry = lsEntry;
      }
    }

    var finalUrl = buildProxiedUrl(url);

    function attempt(left) {
      return fetchWithTimeout(finalUrl, timeoutMs).then(
        function (text) {
          var parsed;
          try {
            parsed = JSON.parse(text);
          } catch (e) {
            throw new Error('JSON 解析失败');
          }
          if (cacheKey && cacheTtl > 0) {
            memCache[cacheKey] = { ts: Date.now(), ttl: cacheTtl, data: parsed };
            if (persist) {
              var toPersist = parsed;
              if (persistTransform) {
                try { toPersist = persistTransform(parsed); } catch (e) { toPersist = parsed; }
              }
              TV.store.setCacheEntry(cacheKey, toPersist, cacheTtl);
            }
          }
          return parsed;
        },
        function (err) {
          if (left > 0) {
            return attempt(left - 1);
          }
          if (allowStale && staleEntry) {
            return staleEntry.data;
          }
          throw err;
        }
      );
    }

    return attempt(retries);
  }

  function clearMemoryCache() {
    memCache = {};
  }

  // Keep the in-memory cache bounded during long sessions
  setInterval(function () {
    var keys = Object.keys(memCache);
    if (keys.length <= 120) return;
    keys.sort(function (a, b) { return memCache[a].ts - memCache[b].ts; });
    for (var i = 0; i < keys.length - 120; i++) delete memCache[keys[i]];
  }, 60000);

  TV.net = {
    applyDomainRules: applyDomainRules,
    buildProxiedUrl: buildProxiedUrl,
    resolveImageUrl: resolveImageUrl,
    fetchWithTimeout: fetchWithTimeout,
    requestJson: requestJson,
    clearMemoryCache: clearMemoryCache,
  };
})(window);
