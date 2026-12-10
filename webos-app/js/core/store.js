(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var DATA_VERSION = 1;
  var CACHE_PREFIX = 'tv.cache.';
  var CACHE_LIMIT_BYTES = 2 * 1024 * 1024; // 2MB

  var NAV_TABS = [
    { id: 'search', label: '搜索' },
    { id: 'home', label: '首页' },
    { id: 'movie', label: '电影' },
    { id: 'tv', label: '电视剧' },
    { id: 'variety', label: '综艺' },
    { id: 'anime', label: '动漫' },
    { id: 'short', label: '短剧' },
    { id: 'sports', label: '体育' },
    { id: 'history', label: '历史' },
    { id: 'settings', label: '设置' },
  ];

  /**
   * Film sources come from sources.js (window.TV_SOURCES), not from the code.
   * sig changes whenever that file's list changes, so a reinstall with an
   * edited sources.js replaces the list saved on the TV.
   */
  function readSourceConfig() {
    var cfg = global.TV_SOURCES || {};
    var used = {};
    var sources = (Array.isArray(cfg.vod) ? cfg.vod : []).filter(function (s) {
      return s && /^https?:\/\//i.test(String(s.url || ''));
    }).map(function (s) {
      var host = (/^https?:\/\/([^\/?#]+)/i.exec(s.url) || [])[1] || 'source';
      var id = s.id || ('src-' + host.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
      while (used[id]) id += '-2';
      used[id] = true;
      return {
        id: id,
        name: s.name || host,
        url: s.url,
        group: s.group || '',
        enabled: s.enabled !== false,
        latencyMs: null,
        status: 'idle',
      };
    });
    var rules = (Array.isArray(cfg.domainRules) ? cfg.domainRules : []).filter(function (r) {
      return r && r.from && r.to;
    }).map(function (r, i) {
      return { id: 'rule-' + (i + 1), from: r.from, to: r.to, note: r.note || '' };
    });
    var sig = JSON.stringify(sources.map(function (s) { return [s.id, s.url, s.group]; }));
    return { sources: sources, domainRules: rules, sig: sig };
  }

  var CONFIG = readSourceConfig();

  var DEFAULT_SETTINGS = {
    version: DATA_VERSION,
    sources: CONFIG.sources,
    sourcesSig: CONFIG.sig,
    lastGoodSourceId: CONFIG.sources.length ? CONFIG.sources[0].id : '',
    domainRules: CONFIG.domainRules,
    proxyUrl: '',
    rankingsEnabled: true, // a rankings plugin, if installed (see js/data/plugins.js)
    preferredLine: 'm3u8',
    autoPlayNext: true,
    perfOverlay: false,
    playerEngine: 'hlsjs', // 'hlsjs' | 'native'
    defaultSkipIntro: 0,
    defaultSkipOutro: 0,
    navOrder: NAV_TABS.map(function (t) { return t.id; }),
    homeRows: {
      continueWatching: true,
      hotMovies: true,
      hotTv: true,
      hotVariety: true,
      hotAnime: true,
      recentUpdates: true,
    },
  };

  function safeGet(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function safeSet(key, value) {
    var payload = JSON.stringify(value);
    try {
      global.localStorage.setItem(key, payload);
      return true;
    } catch (e) {
      // Quota exceeded: clear cache and retry once
      clearAllCache();
      try {
        global.localStorage.setItem(key, payload);
        return true;
      } catch (e2) {
        return false;
      }
    }
  }

  // Settings are parsed from localStorage once and then served from memory.
  // peekSettings() returns the shared object (read-only, for hot paths);
  // getSettings() returns a private copy that callers may mutate and save.
  var settingsCache = null;

  function loadSettingsFromStorage() {
    var saved = safeGet('tv.settings', null);
    if (!saved || typeof saved !== 'object') {
      return TV.util.clone(DEFAULT_SETTINGS);
    }
    var merged = TV.util.clone(DEFAULT_SETTINGS);
    var keys = Object.keys(saved);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === 'homeRows' && saved.homeRows && typeof saved.homeRows === 'object') {
        var rKeys = Object.keys(saved.homeRows);
        for (var j = 0; j < rKeys.length; j++) {
          merged.homeRows[rKeys[j]] = saved.homeRows[rKeys[j]];
        }
      } else if (saved[k] !== undefined) {
        merged[k] = saved[k];
      }
    }
    // sources.js changed since the list was saved (or nothing saved yet):
    // the file wins, together with its domain rules
    if (!Array.isArray(merged.sources) || merged.sources.length === 0 || saved.sourcesSig !== CONFIG.sig) {
      merged.sources = TV.util.clone(CONFIG.sources);
      merged.domainRules = TV.util.clone(CONFIG.domainRules);
      merged.sourcesSig = CONFIG.sig;
      merged.lastGoodSourceId = DEFAULT_SETTINGS.lastGoodSourceId;
    }
    return merged;
  }

  function peekSettings() {
    if (!settingsCache) settingsCache = loadSettingsFromStorage();
    return settingsCache;
  }

  function getSettings() {
    return TV.util.clone(peekSettings());
  }

  function saveSettings(settings) {
    settings.version = DATA_VERSION;
    settingsCache = null; // re-merged with defaults on next read
    return safeSet('tv.settings', settings);
  }

  // History, favorites and the skip map are memoized in memory; the player
  // saves progress every 10s and should not re-parse 200 records each time.
  var historyCache = null;
  var favoritesCache = null;
  var skipCache = null;

  function getHistory() {
    if (historyCache) return historyCache;
    var data = safeGet('tv.history', { version: DATA_VERSION, items: [] });
    if (Array.isArray(data)) historyCache = data;
    else historyCache = Array.isArray(data.items) ? data.items : [];
    return historyCache;
  }

  function saveHistory(items) {
    historyCache = items.slice(0, 200);
    return safeSet('tv.history', { version: DATA_VERSION, items: historyCache });
  }

  function upsertHistory(record) {
    var list = getHistory().filter(function (r) {
      return !(r.mediaId === record.mediaId && r.sourceId === record.sourceId);
    });
    list.unshift(record);
    return saveHistory(list.slice(0, 200));
  }

  function removeHistory(mediaId) {
    var list = getHistory().filter(function (r) {
      return r.mediaId !== mediaId;
    });
    return saveHistory(list);
  }

  function clearHistory() {
    return saveHistory([]);
  }

  function getFavorites() {
    if (favoritesCache) return favoritesCache;
    var data = safeGet('tv.favorites', { version: DATA_VERSION, items: [] });
    if (Array.isArray(data)) favoritesCache = data;
    else favoritesCache = Array.isArray(data.items) ? data.items : [];
    return favoritesCache;
  }

  function saveFavorites(items) {
    favoritesCache = items.slice(0, 500);
    return safeSet('tv.favorites', { version: DATA_VERSION, items: favoritesCache });
  }

  function isFavorite(mediaId) {
    var favs = getFavorites();
    for (var i = 0; i < favs.length; i++) {
      if (favs[i].id === mediaId) return true;
    }
    return false;
  }

  function toggleFavorite(mediaSummary) {
    var favs = getFavorites();
    var idx = -1;
    for (var i = 0; i < favs.length; i++) {
      if (favs[i].id === mediaSummary.id) {
        idx = i;
        break;
      }
    }
    if (idx >= 0) {
      favs.splice(idx, 1);
      saveFavorites(favs);
      return false;
    }
    favs.unshift({
      id: mediaSummary.id,
      vodId: mediaSummary.vodId || mediaSummary.id,
      sourceId: mediaSummary.sourceId || '',
      extId: mediaSummary.extId || (mediaSummary.doubanId ? 'douban:' + mediaSummary.doubanId : ''),
      title: mediaSummary.title || '',
      pic: mediaSummary.pic || '',
      year: mediaSummary.year || '',
      score: mediaSummary.score || '',
      remarks: mediaSummary.remarks || '',
      category: mediaSummary.category || '',
      addedAt: Date.now(),
    });
    saveFavorites(favs.slice(0, 500));
    return true;
  }

  function getSearchHistory() {
    var data = safeGet('tv.searchHistory', { version: DATA_VERSION, items: [] });
    if (Array.isArray(data)) return data;
    return Array.isArray(data.items) ? data.items : [];
  }

  function addSearchHistory(term) {
    var clean = String(term || '').trim();
    if (!clean) return;
    var list = getSearchHistory().filter(function (t) { return t !== clean; });
    list.unshift(clean);
    safeSet('tv.searchHistory', { version: DATA_VERSION, items: list.slice(0, 12) });
  }

  function clearSearchHistory() {
    safeSet('tv.searchHistory', { version: DATA_VERSION, items: [] });
  }

  function getSkipMap() {
    if (skipCache) return skipCache;
    var data = safeGet('tv.skip', { version: DATA_VERSION, map: {} });
    skipCache = data && data.map ? data.map : {};
    return skipCache;
  }

  function getSkipConfig(mediaId) {
    var map = getSkipMap();
    if (map[mediaId]) return map[mediaId];
    var s = peekSettings();
    return {
      introSec: s.defaultSkipIntro || 0,
      outroSec: s.defaultSkipOutro || 0,
    };
  }

  function setSkipConfig(mediaId, introSec, outroSec) {
    var map = getSkipMap();
    map[mediaId] = {
      introSec: Math.max(0, Math.floor(introSec || 0)),
      outroSec: Math.max(0, Math.floor(outroSec || 0)),
      updatedAt: Date.now(),
    };
    var keys = Object.keys(map);
    if (keys.length > 300) {
      keys.sort(function (a, b) {
        return (map[a].updatedAt || 0) - (map[b].updatedAt || 0);
      });
      for (var i = 0; i < keys.length - 300; i++) {
        delete map[keys[i]];
      }
    }
    skipCache = map;
    safeSet('tv.skip', { version: DATA_VERSION, map: map });
  }

  function getMatchMap() {
    var data = safeGet('tv.match', { version: DATA_VERSION, map: {} });
    return data && data.map ? data.map : {};
  }

  function getMatch(extId) {
    var map = getMatchMap();
    return map[String(extId)] || null;
  }

  function setMatch(extId, entry) {
    var map = getMatchMap();
    map[String(extId)] = {
      vodId: entry.vodId,
      sourceId: entry.sourceId || '',
      title: entry.title || '',
      updatedAt: Date.now(),
    };
    var keys = Object.keys(map);
    if (keys.length > 1000) {
      keys.sort(function (a, b) {
        return (map[a].updatedAt || 0) - (map[b].updatedAt || 0);
      });
      for (var i = 0; i < keys.length - 1000; i++) {
        delete map[keys[i]];
      }
    }
    safeSet('tv.match', { version: DATA_VERSION, map: map });
  }

  // LRU cache in localStorage with a 2MB cap.
  // Sizes and last-access times live in a small separate index (tv.cacheIndex),
  // so reading an entry never rewrites it and enforcing the cap never has to
  // parse every cached payload.
  var INDEX_KEY = 'tv.cacheIndex';
  var cacheIndex = null;
  var indexSaveTimer = null;

  function loadCacheIndex() {
    if (cacheIndex) return cacheIndex;
    var saved = safeGet(INDEX_KEY, null);
    if (saved && saved.map && typeof saved.map === 'object') {
      cacheIndex = saved.map;
      return cacheIndex;
    }
    // First run / migration: rebuild from keys without parsing payloads
    cacheIndex = {};
    try {
      for (var i = 0; i < global.localStorage.length; i++) {
        var k = global.localStorage.key(i);
        if (k && k.indexOf(CACHE_PREFIX) === 0) {
          var v = global.localStorage.getItem(k) || '';
          cacheIndex[k.slice(CACHE_PREFIX.length)] = { size: (k.length + v.length) * 2, access: 0 };
        }
      }
    } catch (e) {}
    scheduleIndexSave();
    return cacheIndex;
  }

  function scheduleIndexSave() {
    if (indexSaveTimer) return;
    indexSaveTimer = setTimeout(function () {
      indexSaveTimer = null;
      try {
        global.localStorage.setItem(INDEX_KEY, JSON.stringify({ version: DATA_VERSION, map: cacheIndex || {} }));
      } catch (e) {}
    }, 3000);
  }

  function getCacheEntry(name) {
    var entry = safeGet(CACHE_PREFIX + name, null);
    if (!entry || typeof entry !== 'object') return null;
    var idx = loadCacheIndex();
    if (idx[name]) {
      idx[name].access = Date.now();
      scheduleIndexSave();
    }
    return entry;
  }

  function setCacheEntry(name, data, ttlMs) {
    var entry = {
      version: DATA_VERSION,
      ts: Date.now(),
      ttl: ttlMs || 6 * 3600 * 1000,
      data: data,
    };
    var payload;
    try {
      payload = JSON.stringify(entry);
    } catch (e) {
      return;
    }
    var size = (CACHE_PREFIX.length + name.length + payload.length) * 2;
    if (size > CACHE_LIMIT_BYTES / 2) return; // never let one entry evict everything
    var idx = loadCacheIndex();
    enforceCacheLimit(size, name);
    var ok = false;
    try {
      global.localStorage.setItem(CACHE_PREFIX + name, payload);
      ok = true;
    } catch (e) {
      // Quota: drop half of the cache and retry once
      enforceCacheLimit(CACHE_LIMIT_BYTES, name);
      try {
        global.localStorage.setItem(CACHE_PREFIX + name, payload);
        ok = true;
      } catch (e2) {}
    }
    if (ok) {
      idx[name] = { size: size, access: Date.now() };
      scheduleIndexSave();
    }
  }

  function getCacheBytes() {
    var idx = loadCacheIndex();
    var total = 0;
    var keys = Object.keys(idx);
    for (var i = 0; i < keys.length; i++) total += idx[keys[i]].size || 0;
    return total;
  }

  function enforceCacheLimit(incomingSize, keepName) {
    var idx = loadCacheIndex();
    var keys = Object.keys(idx);
    var total = incomingSize || 0;
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] !== keepName) total += idx[keys[i]].size || 0;
    }
    if (total <= CACHE_LIMIT_BYTES) return;
    keys.sort(function (a, b) { return (idx[a].access || 0) - (idx[b].access || 0); });
    for (var j = 0; j < keys.length && total > CACHE_LIMIT_BYTES * 0.75; j++) {
      if (keys[j] === keepName) continue;
      try { global.localStorage.removeItem(CACHE_PREFIX + keys[j]); } catch (e) {}
      total -= idx[keys[j]].size || 0;
      delete idx[keys[j]];
    }
    scheduleIndexSave();
  }

  function clearAllCache() {
    try {
      var toRemove = [];
      for (var i = 0; i < global.localStorage.length; i++) {
        var k = global.localStorage.key(i);
        if (k && k.indexOf(CACHE_PREFIX) === 0) toRemove.push(k);
      }
      for (var j = 0; j < toRemove.length; j++) {
        global.localStorage.removeItem(toRemove[j]);
      }
      global.localStorage.removeItem(INDEX_KEY);
    } catch (e) {}
    cacheIndex = {};
  }

  /** Data of the removed Douban lists: poster lookups and cached Douban pages. */
  function dropLegacyData() {
    try {
      global.localStorage.removeItem('tv.poster');
      // Live TV moved to its own app (webOS直播), which has its own storage
      global.localStorage.removeItem('tv.livePlaylist');
      global.localStorage.removeItem('tv.liveHealth');
      global.localStorage.removeItem('tv.liveLast');
      var idx = loadCacheIndex();
      var gone = [];
      for (var i = 0; i < global.localStorage.length; i++) {
        var k = global.localStorage.key(i);
        if (k && k.indexOf(CACHE_PREFIX + 'db_') === 0) gone.push(k);
      }
      for (var j = 0; j < gone.length; j++) {
        global.localStorage.removeItem(gone[j]);
        delete idx[gone[j].slice(CACHE_PREFIX.length)];
      }
      if (gone.length) scheduleIndexSave();
    } catch (e) {}
  }

  function exportAll() {
    return {
      version: DATA_VERSION,
      exportedAt: new Date().toISOString(),
      settings: getSettings(),
      history: getHistory(),
      favorites: getFavorites(),
      searchHistory: getSearchHistory(),
      skip: getSkipMap(),
    };
  }

  function importAll(payload) {
    if (!payload || typeof payload !== 'object') {
      throw new Error('无效的备份数据');
    }
    if (payload.settings) saveSettings(payload.settings);
    if (Array.isArray(payload.history)) saveHistory(payload.history);
    if (Array.isArray(payload.favorites)) saveFavorites(payload.favorites);
    if (Array.isArray(payload.searchHistory)) {
      safeSet('tv.searchHistory', { version: DATA_VERSION, items: payload.searchHistory.slice(0, 12) });
    }
    if (payload.skip && typeof payload.skip === 'object') {
      skipCache = payload.skip;
      safeSet('tv.skip', { version: DATA_VERSION, map: payload.skip });
    }
  }

  dropLegacyData();

  TV.store = {
    NAV_TABS: NAV_TABS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    getSettings: getSettings,
    peekSettings: peekSettings,
    saveSettings: saveSettings,
    getHistory: getHistory,
    saveHistory: saveHistory,
    upsertHistory: upsertHistory,
    removeHistory: removeHistory,
    clearHistory: clearHistory,
    getFavorites: getFavorites,
    saveFavorites: saveFavorites,
    isFavorite: isFavorite,
    toggleFavorite: toggleFavorite,
    getSearchHistory: getSearchHistory,
    addSearchHistory: addSearchHistory,
    clearSearchHistory: clearSearchHistory,
    getSkipConfig: getSkipConfig,
    setSkipConfig: setSkipConfig,
    getMatch: getMatch,
    setMatch: setMatch,
    getCacheEntry: getCacheEntry,
    setCacheEntry: setCacheEntry,
    getCacheBytes: getCacheBytes,
    clearAllCache: clearAllCache,
    exportAll: exportAll,
    importAll: importAll,
  };
})(window);
