(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var CHANNEL_PID_MAP = {
    movie: 1,
    tv: 2,
    variety: 3,
    anime: 4,
    short: 2, // 子分类 46 (短剧)
    sports: 36,
  };

  var FALLBACK_SUBCATS = {
    movie: [
      { id: 6, name: '动作片' }, { id: 7, name: '喜剧片' }, { id: 8, name: '爱情片' },
      { id: 9, name: '科幻片' }, { id: 10, name: '恐怖片' }, { id: 11, name: '剧情片' },
      { id: 12, name: '战争片' }, { id: 20, name: '记录片' }, { id: 34, name: '伦理片' },
      { id: 45, name: '预告片' }, { id: 47, name: '动画电影' },
    ],
    tv: [
      { id: 13, name: '国产剧' }, { id: 14, name: '香港剧' }, { id: 15, name: '韩国剧' },
      { id: 16, name: '欧美剧' }, { id: 21, name: '台湾剧' }, { id: 22, name: '日本剧' },
      { id: 23, name: '海外剧' }, { id: 24, name: '泰国剧' }, { id: 46, name: '短剧' },
    ],
    variety: [
      { id: 25, name: '大陆综艺' }, { id: 26, name: '港台综艺' },
      { id: 27, name: '日韩综艺' }, { id: 28, name: '欧美综艺' },
    ],
    anime: [
      { id: 29, name: '国产动漫' }, { id: 30, name: '日韩动漫' },
      { id: 31, name: '欧美动漫' }, { id: 32, name: '港台动漫' }, { id: 33, name: '海外动漫' },
    ],
    short: [
      { id: 46, name: '短剧' },
    ],
    sports: [
      { id: 37, name: '足球' }, { id: 38, name: '篮球' },
      { id: 39, name: '网球' }, { id: 40, name: '斯诺克' },
    ],
  };

  var cachedClasses = null;

  /**
   * Parse MacCMS vod_play_from and vod_play_url into structured play lines.
   * Pure function (exported for unit tests).
   */
  function parsePlayUrls(vodPlayFrom, vodPlayUrl, applyRuleFn) {
    var fromStr = String(vodPlayFrom || '').trim();
    var urlStr = String(vodPlayUrl || '').trim();
    if (!urlStr) return [];

    var fromParts = fromStr ? fromStr.split('$$$') : [];
    var urlParts = urlStr.split('$$$');
    var lines = [];

    for (var i = 0; i < urlParts.length; i++) {
      var rawLineName = (fromParts[i] || '').trim() || ('线路 ' + (i + 1));
      var rawEntries = urlParts[i].split('#');
      var episodes = [];
      var m3u8Count = 0;

      for (var j = 0; j < rawEntries.length; j++) {
        var entry = rawEntries[j].trim();
        if (!entry) continue;

        var dollarIdx = entry.indexOf('$');
        var label = '';
        var playUrl = '';
        if (dollarIdx >= 0) {
          label = entry.slice(0, dollarIdx).trim();
          playUrl = entry.slice(dollarIdx + 1).trim();
        } else if (/^https?:\/\//i.test(entry)) {
          playUrl = entry;
        }

        if (!playUrl || !/^https?:\/\//i.test(playUrl)) continue;
        if (typeof applyRuleFn === 'function') {
          playUrl = applyRuleFn(playUrl);
        }

        var epIdx = episodes.length + 1;
        if (!label) {
          label = '第' + epIdx + '集';
        }
        var isM3u8 = /\.m3u8(\?.*)?$/i.test(playUrl);
        if (isM3u8) m3u8Count++;

        episodes.push({
          index: epIdx,
          label: label,
          url: playUrl,
          isM3u8: isM3u8,
        });
      }

      if (episodes.length > 0) {
        lines.push({
          id: rawLineName,
          name: rawLineName,
          isM3u8: m3u8Count > 0,
          episodes: episodes,
        });
      }
    }

    // Prioritize lines whose URLs end with .m3u8
    lines.sort(function (a, b) {
      if (a.isM3u8 && !b.isM3u8) return -1;
      if (!a.isM3u8 && b.isM3u8) return 1;
      return 0;
    });

    return lines;
  }

  function normalizeVodItem(raw, source) {
    var applyRule = TV.net ? TV.net.applyDomainRules : function (u) { return u; };
    var stripHtml = TV.util ? TV.util.stripHtml : function (s) { return String(s || ''); };
    var scoreNum = parseFloat(raw.vod_douban_score || '0');
    var lines = parsePlayUrls(raw.vod_play_from, raw.vod_play_url, applyRule);

    return {
      id: (source ? source.id + ':' : '') + String(raw.vod_id),
      vodId: String(raw.vod_id),
      sourceId: source ? source.id : '',
      sourceName: source ? source.name : '',
      title: String(raw.vod_name || '').trim(),
      subTitle: String(raw.vod_sub || '').trim(),
      pic: applyRule(raw.vod_pic || ''),
      remarks: String(raw.vod_remarks || '').trim(),
      year: String(raw.vod_year || '').trim(),
      region: String(raw.vod_area || '').trim(),
      lang: String(raw.vod_lang || '').trim(),
      genres: String(raw.vod_class || '').split(/[,，/\s]+/).filter(Boolean),
      typeId: Number(raw.type_id) || 0,
      typePid: Number(raw.type_id_1) || 0,
      subCategory: String(raw.type_name || '').trim(),
      director: String(raw.vod_director || '').trim(),
      actors: String(raw.vod_actor || '').split(/[,，/]+/).map(function (s) { return s.trim(); }).filter(Boolean),
      synopsis: stripHtml(raw.vod_content || raw.vod_blurb || ''),
      score: scoreNum > 0 ? scoreNum : undefined,
      updatedAt: String(raw.vod_time || '').trim(),
      lines: lines,
      fromList: false,
    };
  }

  function getOrderedSources() {
    var settings = TV.store.peekSettings();
    var enabled = (settings.sources || []).filter(function (s) { return s && s.enabled && s.url; });
    if (enabled.length === 0) enabled = (settings.sources || []).slice();
    else enabled = enabled.slice();

    var lastId = settings.lastGoodSourceId;
    if (lastId) {
      enabled.sort(function (a, b) {
        if (a.id === lastId) return -1;
        if (b.id === lastId) return 1;
        return 0;
      });
    }
    return enabled;
  }

  function buildApiUrl(baseUrl, query) {
    var clean = String(baseUrl || '').trim();
    if (!clean) return '';
    return clean + (clean.indexOf('?') >= 0 ? '&' : '?') + query;
  }

  function requestWithFailover(query, opts) {
    var sources = getOrderedSources();
    if (sources.length === 0) {
      return Promise.reject(new Error('还没有配置片源：请编辑 sources.js 后重新安装（见 docs/影视片源.md）'));
    }

    var o = opts || {};
    var idx = 0;

    function tryNext(lastErr) {
      if (idx >= sources.length) {
        return Promise.reject(lastErr || new Error('所有资源站均无法连接'));
      }
      var src = sources[idx++];
      var url = buildApiUrl(src.url, query);
      return TV.net.requestJson(url, {
        timeoutMs: o.timeoutMs || 8000,
        retries: o.retries !== undefined ? o.retries : 1,
        cacheKey: o.cacheKey ? (o.cacheKey + '_' + src.id) : '',
        cacheTtl: o.cacheTtl || 0,
        allowStale: Boolean(o.allowStale),
        persistTransform: o.persistTransform,
      }).then(
        function (data) {
          if (!data || (data.code !== 1 && !Array.isArray(data.list))) {
            return tryNext(new Error('资源站返回格式异常'));
          }
          // Remember last working source
          if (TV.store.peekSettings().lastGoodSourceId !== src.id) {
            var settings = TV.store.getSettings();
            settings.lastGoodSourceId = src.id;
            TV.store.saveSettings(settings);
          }
          return { data: data, source: src };
        },
        function (err) {
          return tryNext(err);
        }
      );
    }

    return tryNext(null);
  }

  function requestFromSpecificSource(sourceId, query, opts) {
    var settings = TV.store.peekSettings();
    var target = null;
    for (var i = 0; i < settings.sources.length; i++) {
      if (settings.sources[i].id === sourceId) {
        target = settings.sources[i];
        break;
      }
    }
    if (!target) return requestWithFailover(query, opts);

    var url = buildApiUrl(target.url, query);
    return TV.net.requestJson(url, {
      timeoutMs: (opts && opts.timeoutMs) || 8000,
      retries: 1,
    }).then(
      function (data) {
        return { data: data, source: target };
      },
      function () {
        return requestWithFailover(query, opts);
      }
    );
  }

  function fetchCategories() {
    if (cachedClasses) return Promise.resolve(cachedClasses);
    return requestWithFailover('ac=list', {
      cacheKey: 'maccms_class_tree',
      cacheTtl: 6 * 3600 * 1000,
      allowStale: true,
    }).then(
      function (res) {
        var classes = Array.isArray(res.data.class) ? res.data.class : [];
        cachedClasses = classes;
        return classes;
      },
      function () {
        return [];
      }
    );
  }

  function getSubCategoriesForChannel(channelId, allClasses) {
    if (channelId === 'short') {
      return [{ id: 46, name: '短剧' }];
    }
    var pid = CHANNEL_PID_MAP[channelId];
    if (Array.isArray(allClasses) && allClasses.length > 0 && pid) {
      var list = [];
      for (var i = 0; i < allClasses.length; i++) {
        var c = allClasses[i];
        if (Number(c.type_pid) === pid) {
          list.push({ id: Number(c.type_id), name: String(c.type_name || '') });
        }
      }
      if (list.length > 0) return list;
    }
    return FALLBACK_SUBCATS[channelId] || [];
  }

  /**
   * List responses carry full play URLs and synopses (often 100KB+ per page).
   * Only a slim copy goes to localStorage; detail is re-fetched when opened.
   */
  function slimListResponse(data) {
    if (!data || !Array.isArray(data.list)) return data;
    var out = {};
    var keys = Object.keys(data);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] !== 'list') out[keys[i]] = data[keys[i]];
    }
    out.list = data.list.map(function (r) {
      return {
        vod_id: r.vod_id,
        vod_name: r.vod_name,
        vod_sub: r.vod_sub,
        vod_pic: r.vod_pic,
        vod_remarks: r.vod_remarks,
        vod_year: r.vod_year,
        vod_area: r.vod_area,
        vod_class: r.vod_class,
        type_id: r.type_id,
        type_id_1: r.type_id_1,
        type_name: r.type_name,
        vod_douban_score: r.vod_douban_score,
        vod_time: r.vod_time,
        vod_blurb: String((TV.util ? TV.util.stripHtml(r.vod_blurb || r.vod_content || '') : '')).slice(0, 80),
      };
    });
    return out;
  }

  function fetchListByType(typeId, page) {
    var pg = page || 1;
    var query = 'ac=detail&t=' + encodeURIComponent(typeId) + '&pg=' + encodeURIComponent(pg);
    return requestWithFailover(query, {
      cacheKey: pg === 1 ? ('maccms_t_' + typeId + '_p1') : '',
      cacheTtl: 15 * 60 * 1000,
      allowStale: true,
      persistTransform: slimListResponse,
    }).then(function (res) {
      var list = Array.isArray(res.data.list) ? res.data.list : [];
      return {
        items: list.map(function (r) { return normalizeVodItem(r, res.source); }),
        page: Number(res.data.page) || pg,
        pagecount: Number(res.data.pagecount) || 1,
        total: Number(res.data.total) || list.length,
        source: res.source,
      };
    });
  }

  function fetchRecentUpdates(hours, page) {
    var h = hours || 24;
    var pg = page || 1;
    var query = 'ac=detail&h=' + encodeURIComponent(h) + '&pg=' + encodeURIComponent(pg);
    return requestWithFailover(query, {
      cacheKey: pg === 1 ? ('maccms_h_' + h) : '',
      cacheTtl: 15 * 60 * 1000,
      allowStale: true,
      persistTransform: slimListResponse,
    }).then(function (res) {
      var list = Array.isArray(res.data.list) ? res.data.list : [];
      return {
        items: list.map(function (r) { return normalizeVodItem(r, res.source); }),
        source: res.source,
      };
    });
  }

  function fetchDetail(vodId, sourceId) {
    // Shows only a rankings plugin has (see TV.rankings.fetchDetail)
    if (sourceId === 'rank' && TV.rankingsOn()) return TV.rankings.fetchDetail(vodId);
    var query = 'ac=detail&ids=' + encodeURIComponent(vodId);
    var p = sourceId
      ? requestFromSpecificSource(sourceId, query)
      : requestWithFailover(query);
    return p.then(function (res) {
      var list = Array.isArray(res.data.list) ? res.data.list : [];
      if (list.length === 0) throw new Error('未找到该影片详情');
      return normalizeVodItem(list[0], res.source);
    });
  }

  function groupSources(sources) {
    var map = {};
    var order = [];
    for (var i = 0; i < sources.length; i++) {
      var g = sources[i].group || sources[i].id;
      if (!map[g]) {
        map[g] = [];
        order.push(g);
      }
      map[g].push(sources[i]);
    }
    return order.map(function (g) { return map[g]; });
  }

  function requestInGroup(group, query, opts) {
    var idx = 0;
    function tryNext(lastErr) {
      if (idx >= group.length) return Promise.reject(lastErr || new Error('资源站无法连接'));
      var src = group[idx++];
      return TV.net.requestJson(buildApiUrl(src.url, query), {
        timeoutMs: opts.timeoutMs || 8000,
        retries: 0,
        cacheKey: opts.cacheKey ? opts.cacheKey + '_' + (src.group || src.id) : '',
        cacheTtl: opts.cacheTtl || 0,
        persist: false,
      }).then(
        function (data) {
          if (!data || (data.code !== 1 && !Array.isArray(data.list))) return tryNext(new Error('资源站返回格式异常'));
          return { data: data, source: src };
        },
        tryNext
      );
    }
    return tryNext(null);
  }

  /**
   * Concurrent search across all enabled MacCMS sources, merging same-title & same-year items.
   */
  function searchAllSources(keyword) {
    var kw = String(keyword || '').trim();
    if (!kw) return Promise.resolve([]);
    var sources = getOrderedSources();
    if (sources.length === 0) return Promise.resolve([]);

    // One request per site: mirrors in the same group are only tried on failure
    var promises = groupSources(sources).map(function (group) {
      return requestInGroup(group, 'ac=detail&wd=' + encodeURIComponent(kw), {
        timeoutMs: 8000,
        cacheKey: 'wd_' + kw,
        cacheTtl: 30 * 60 * 1000,
      }).then(
        function (res) {
          var list = res.data && Array.isArray(res.data.list) ? res.data.list : [];
          return list.map(function (r) { return normalizeVodItem(r, res.source); });
        },
        function () {
          return [];
        }
      );
    });

    return Promise.all(promises).then(function (results) {
      var mergedMap = {};
      var mergedList = [];
      for (var i = 0; i < results.length; i++) {
        var arr = results[i];
        for (var j = 0; j < arr.length; j++) {
          var item = arr[j];
          var key = item.title.toLowerCase().replace(/\s+/g, '') + '|' + (item.year || '');
          if (!mergedMap[key]) {
            item.alternates = [{
              vodId: item.vodId,
              sourceId: item.sourceId,
              sourceName: item.sourceName,
              title: item.title,
              year: item.year,
              remarks: item.remarks,
            }];
            item.sourceCount = 1;
            mergedMap[key] = item;
            mergedList.push(item);
          } else {
            var existing = mergedMap[key];
            var dup = false;
            for (var k = 0; k < existing.alternates.length; k++) {
              if (existing.alternates[k].sourceId === item.sourceId && existing.alternates[k].vodId === item.vodId) {
                dup = true;
                break;
              }
            }
            if (!dup) {
              existing.alternates.push({
                vodId: item.vodId,
                sourceId: item.sourceId,
                sourceName: item.sourceName,
                title: item.title,
                year: item.year,
                remarks: item.remarks,
              });
              existing.sourceCount = existing.alternates.length;
            }
          }
        }
      }

      var lkw = kw.toLowerCase();
      function rankTitle(t) {
        var lt = t.toLowerCase();
        if (lt === lkw) return 3;
        if (lt.indexOf(lkw) === 0) return 2;
        if (lt.indexOf(lkw) > 0) return 1;
        return 0;
      }

      mergedList.sort(function (a, b) {
        var diff = rankTitle(b.title) - rankTitle(a.title);
        if (diff !== 0) return diff;
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });

      return mergedList;
    });
  }

  function pingSource(source) {
    var start = Date.now();
    var url = buildApiUrl(source.url, 'ac=list');
    return TV.net.requestJson(url, { timeoutMs: 8000, retries: 0 }).then(
      function (data) {
        var ok = Boolean(data && (data.code === 1 || Array.isArray(data.list)));
        return { ok: ok, latencyMs: Date.now() - start };
      },
      function (err) {
        return { ok: false, latencyMs: null, error: err && err.message ? err.message : '连接失败' };
      }
    );
  }

  /** False until sources.js lists at least one site. */
  function hasSources() {
    return (TV.store.peekSettings().sources || []).length > 0;
  }

  /** Title (+ hint) of a failed-load box: says so when no source is configured. */
  function failureHtml() {
    if (hasSources()) return '<p class="state-title">加载失败</p>';
    return '<p class="state-title">还没有配置片源</p>' +
      '<p class="state-desc">请按 README 在 webos-app/sources.js 里填好片源，再重新打包安装</p>';
  }

  TV.maccms = {
    hasSources: hasSources,
    failureHtml: failureHtml,
    FALLBACK_SUBCATS: FALLBACK_SUBCATS,
    parsePlayUrls: parsePlayUrls,
    normalizeVodItem: normalizeVodItem,
    fetchCategories: fetchCategories,
    getSubCategoriesForChannel: getSubCategoriesForChannel,
    fetchListByType: fetchListByType,
    fetchRecentUpdates: fetchRecentUpdates,
    fetchDetail: fetchDetail,
    searchAllSources: searchAllSources,
    pingSource: pingSource,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parsePlayUrls: parsePlayUrls,
      normalizeVodItem: normalizeVodItem,
    };
  }
})(typeof window !== 'undefined' ? window : global);
