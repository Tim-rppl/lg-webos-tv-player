/**
 * Douban rankings plugin (the default TV.rankings, see js/data/plugins.js).
 *
 * Douban gives the lists: home rows, the channel page's ranking / category
 * filters, the search page's hot words and the home banner. Opening a title
 * finds the same show on the resource sites by its name, as before.
 *
 * Lists: movie.douban.com/j/search_subjects (public JSON, no login, no
 * Referer check). Cached 3 hours, older copies are used when offline.
 *
 * Posters: Douban's image hosts answer HTTP 418 to requests without a Douban
 * Referer, which an app cannot send. img1.doubanio.com lets most covers
 * through without one (about 93% when tested in 2026-12), so every cover is
 * rewritten to that host. A poster that fails to load is replaced by the resource site's poster of
 * the same title (posterFallback, called by util.js and the home banner).
 *
 * To turn Douban off: Settings -> 跨域中转 -> 豆瓣榜单, or delete this file's
 * <script> tag in index.html.
 */
(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var API = 'https://movie.douban.com/j/search_subjects';
  var IMG_HOST = 'img1.doubanio.com';
  var PAGE = 30;
  var LIST_TTL = 3 * 3600 * 1000;

  // Channel page "分类" chips per category: the Douban tag each one asks for.
  // The first entry is the category as a whole.
  var CATS = {
    movie: { type: 'movie', mediaType: 'movie', tags: ['热门', '华语', '欧美', '韩国', '日本', '动作', '喜剧', '爱情', '科幻', '悬疑', '恐怖', '治愈'] },
    tv: { type: 'tv', mediaType: 'tv', tags: ['热门', '国产剧', '港剧', '韩剧', '日剧', '美剧', '英剧'] },
    variety: { type: 'tv', mediaType: 'tv', tags: ['综艺'] },
    anime: { type: 'tv', mediaType: 'tv', tags: ['日本动画'] },
  };

  // 'hits_week' is the sort the home rows and search hot words ask for
  var SORT_PARAM = { hits_week: 'recommend', time: 'time', rank: 'rank' };
  var SORTS = [
    { value: 'hits_week', label: '近期热门' },
    { value: 'time', label: '最新' },
    { value: 'rank', label: '高分' },
  ];

  var TYPES = {};
  Object.keys(CATS).forEach(function (cat) {
    TYPES[cat] = {
      subs: CATS[cat].tags.map(function (tag, i) { return [i, i === 0 ? '全部' : tag]; }),
    };
  });

  /** Any Douban cover URL -> the size wanted, on the host that needs no Referer. */
  function coverUrl(url, size) {
    var m = /^https?:\/\/img\d+\.doubanio\.com\/view\/photo\/[a-z_]+\/(public\/[^?#]+)/i.exec(String(url || ''));
    if (!m) return url || '';
    return 'https://' + IMG_HOST + '/view/photo/' + (size || 's_ratio_poster') + '/' + m[1];
  }

  function toItem(s, cat) {
    var id = String(s.id);
    return {
      vodId: 'douban:' + id,
      extId: 'douban:' + id,
      doubanId: id,
      title: s.title || '',
      pic: coverUrl(s.cover),
      cover: '',
      score: parseFloat(s.rate) || 0,
      remarks: s.episodes_info || '',
      year: '',
      mediaType: CATS[cat].mediaType,
      fromList: true,
      sourceId: '',
    };
  }

  function isEnabled() {
    var settings = TV.store && TV.store.peekSettings ? TV.store.peekSettings() : null;
    return !settings || settings.rankingsEnabled !== false;
  }

  /**
   * @param {{cat, sort, sub, page}} opts  cat: movie | tv | variety | anime
   * @returns {Promise<{items, page, pagecount}>}
   */
  function fetchList(opts) {
    var o = opts || {};
    var cat = CATS[o.cat] ? o.cat : 'movie';
    var def = CATS[cat];
    var tag = def.tags[Number(o.sub) || 0] || def.tags[0];
    var sort = SORT_PARAM[o.sort] || 'recommend';
    var page = Math.max(1, Number(o.page) || 1);
    var url = API + '?type=' + def.type + '&tag=' + encodeURIComponent(tag) +
      '&sort=' + sort + '&page_limit=' + PAGE + '&page_start=' + ((page - 1) * PAGE);
    return TV.net.requestJson(url, {
      cacheKey: 'douban.' + def.type + '.' + tag + '.' + sort + '.' + page,
      cacheTtl: LIST_TTL,
      allowStale: true,
      timeoutMs: 10000,
    }).then(function (data) {
      var subjects = (data && data.subjects) || [];
      return {
        items: subjects.map(function (s) { return toItem(s, cat); }),
        page: page,
        // Douban does not say how many pages there are: a full page means more
        pagecount: subjects.length >= PAGE ? page + 1 : page,
      };
    });
  }

  /** Home banner: this week's hot films and shows, with sharper 540x810 covers. */
  function fetchFeatured() {
    return Promise.all([
      fetchList({ cat: 'tv', sort: 'hits_week' }),
      fetchList({ cat: 'movie', sort: 'hits_week' }),
    ]).then(function (res) {
      var out = [];
      for (var i = 0; i < 4; i++) {
        [res[0].items[i], res[1].items[i]].forEach(function (it) {
          if (!it) return;
          var copy = {};
          for (var k in it) copy[k] = it[k];
          copy.pic = coverUrl(it.pic, 'm_ratio_poster');
          out.push(copy);
        });
      }
      return { items: out };
    });
  }

  /** Titles of the hot lists already in the cache (search page hot words). */
  function getCachedHotTitles() {
    var out = [];
    ['tv.热门', 'movie.热门'].forEach(function (k) {
      var e = TV.store.getCacheEntry('douban.' + k + '.recommend.1');
      var list = e && e.data && e.data.subjects;
      if (!list) return;
      for (var i = 0; i < list.length; i++) if (list[i].title && out.indexOf(list[i].title) < 0) out.push(list[i].title);
    });
    return out;
  }

  // ---------- poster fallback ----------

  var POSTER_KEY = 'tv.doubanPoster';
  var FOUND_TTL = 30 * 24 * 3600 * 1000;
  var MISS_TTL = 3 * 24 * 3600 * 1000;
  var MAX_POSTERS = 400;
  var posters = null;
  var queue = [];
  var active = 0;
  var pending = {};   // title -> [resolve...]

  function loadPosters() {
    if (posters) return posters;
    try { posters = JSON.parse(global.localStorage.getItem(POSTER_KEY) || '{}') || {}; } catch (e) { posters = {}; }
    return posters;
  }

  function savePosters() {
    var keys = Object.keys(posters);
    if (keys.length > MAX_POSTERS) {
      keys.sort(function (a, b) { return posters[a].ts - posters[b].ts; });
      for (var i = 0; i < keys.length - MAX_POSTERS; i++) delete posters[keys[i]];
    }
    try { global.localStorage.setItem(POSTER_KEY, JSON.stringify(posters)); } catch (e) {}
  }

  function settle(title, pic) {
    var waiters = pending[title] || [];
    delete pending[title];
    waiters.forEach(function (resolve) { resolve(pic); });
  }

  function lookupNext() {
    while (active < 2 && queue.length) {
      var title = queue.shift();
      active++;
      TV.maccms.searchAllSources(TV.match.extractSearchTitle(title)).then(function (list) {
        var ranked = TV.match.rankCandidates({ title: this.title }, list || []);
        var top = ranked[0];
        // Only an exact (normalized) title match is trusted for the artwork
        var pic = top && top._score >= 100 && top.item.pic ? TV.net.resolveImageUrl(top.item.pic) : '';
        // An empty result may just be the sites being unreachable: not cached
        if (pic || ranked.length) {
          loadPosters()[this.title] = { pic: pic, ts: Date.now() };
          savePosters();
        }
        settle(this.title, pic);
      }.bind({ title: title }), function () {
        settle(this.title, '');     // network failure: not cached, tried again next time
      }.bind({ title: title })).then(function () {
        active--;
        lookupNext();
      });
    }
  }

  /**
   * A Douban poster failed to load: the resource site's poster of the same
   * title, or '' when there is none. At most 2 searches run at a time.
   */
  function posterFallback(title, failedUrl) {
    if (!title || !/doubanio\.com/i.test(String(failedUrl || ''))) return Promise.resolve('');
    // The banner's 540px cover is sometimes refused while the 270px one loads
    if (/\/m_ratio_poster\//.test(failedUrl)) return Promise.resolve(coverUrl(failedUrl, 's_ratio_poster'));
    var e = loadPosters()[title];
    if (e) {
      var age = Date.now() - e.ts;
      if (e.pic && age < FOUND_TTL) return Promise.resolve(e.pic);
      if (!e.pic && age < MISS_TTL) return Promise.resolve('');
    }
    return new Promise(function (resolve) {
      if (pending[title]) {
        pending[title].push(resolve);
        return;
      }
      pending[title] = [resolve];
      queue.push(title);
      lookupNext();
    });
  }

  TV.rankings = {
    name: '豆瓣榜单',
    isEnabled: isEnabled,
    fetchList: fetchList,
    fetchFeatured: fetchFeatured,
    getCachedHotTitles: getCachedHotTitles,
    posterFallback: posterFallback,
    TYPES: TYPES,
    SORTS: SORTS,
    GENRES: {},
    YEARS: [],
    coverUrl: coverUrl,
  };
})(window);
