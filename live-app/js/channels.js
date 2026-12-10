(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  /**
   * Live TV channel list.
   *
   * Channels come from several public M3U playlists, merged. Entries of the same channel
   * ("CCTV-1 (720p)", "CCTV1综合", "CCTV-1 HD") become one channel with several
   * lines, tried in order of how well they worked before (tv.liveHealth).
   * By default only the usual channels are shown (FAVORITES).
   *
   * Channel = { key, name, sub, group, num, logo, lines: [{ url, label }] }
   */

  // Playlists, usual channels and blocked hosts come from sources.js
  // (window.TV_LIVE_SOURCES), not from the code: see docs/直播片源.md.
  var CONFIG = global.TV_LIVE_SOURCES || {};
  var DEFAULT_PLAYLISTS = (CONFIG.playlists || []).filter(function (u) { return /^https?:\/\//i.test(u); });

  // Shown (in this order, numbered 1..n) unless "show all channels" is on;
  // empty = show every channel
  var FAVORITES = (CONFIG.favorites || []).slice();
  // Parsed channels are cached: bump the version when parsing changes so an
  // update does not keep serving lines the new code would have dropped.
  var CACHE_KEY = 'tv.livePlaylist.v2';
  try { global.localStorage.removeItem('tv.livePlaylist'); } catch (e) {}
  var HEALTH_KEY = 'tv.liveHealth';
  var CACHE_TTL = 12 * 3600 * 1000;
  var MAX_HEALTH = 600;

  var GROUPS = [
    { id: 'cctv', label: '央视' },
    { id: 'ws', label: '卫视' },
    { id: 'hk', label: '港澳' },
    { id: 'tw', label: '台湾' },
    { id: 'other', label: '其他' },
  ];

  var CCTV_NAMES = {
    '1': '综合', '2': '财经', '3': '综艺', '4': '中文国际', '5': '体育', '5+': '体育赛事',
    '6': '电影', '7': '国防军事', '8': '电视剧', '9': '纪录', '10': '科教', '11': '戏曲',
    '12': '社会与法', '13': '新闻', '14': '少儿', '15': '音乐', '16': '奥林匹克', '17': '农业农村',
    '4K': '超高清', '8K': '超高清',
  };

  // Satellite channels, most watched first: [English name pattern, 中文名]
  var SATELLITE = [
    [/^hunan (satellite )?tv$/, '湖南卫视'],
    [/^zhejiang (satellite )?tv$/, '浙江卫视'],
    [/^(dragon|shanghai dragon|oriental) tv( international)?$/, '东方卫视'],
    [/^jiangsu (satellite )?tv$/, '江苏卫视'],
    [/^beijing (satellite )?tv$/, '北京卫视'],
    [/^guangdong (satellite )?tv$/, '广东卫视'],
    [/^shenzhen (satellite )?tv$/, '深圳卫视'],
    [/^anhui (satellite )?tv$/, '安徽卫视'],
    [/^shandong (satellite )?tv$/, '山东卫视'],
    [/^tianjin (satellite )?tv$/, '天津卫视'],
    [/^hubei (satellite )?tv$/, '湖北卫视'],
    [/^henan (satellite )?tv$/, '河南卫视'],
    [/^jiangxi (satellite )?tv$/, '江西卫视'],
    [/^sichuan (satellite )?tv$/, '四川卫视'],
    [/^chongqing (satellite )?tv$/, '重庆卫视'],
    [/^(fujian )?southeast tv$/, '东南卫视'],
    [/^liaoning (satellite )?tv$/, '辽宁卫视'],
    [/^heilongjiang (satellite )?tv$/, '黑龙江卫视'],
    [/^jilin (satellite )?tv$/, '吉林卫视'],
    [/^hebei (satellite )?tv$/, '河北卫视'],
    [/^guangxi (satellite )?tv$/, '广西卫视'],
    [/^yunnan (satellite )?tv$/, '云南卫视'],
    [/^guizhou (satellite )?tv$/, '贵州卫视'],
    [/^hainan (satellite )?tv$/, '海南卫视'],
    [/^shaanxi (satellite )?tv$/, '陕西卫视'],
    [/^shanxi (satellite )?tv$/, '山西卫视'],
    [/^gansu (satellite )?tv$/, '甘肃卫视'],
    [/^qinghai (satellite )?tv$/, '青海卫视'],
    [/^ningxia (satellite )?tv$/, '宁夏卫视'],
    [/^(inner mongolia|nei mongol) (satellite )?tv$/, '内蒙古卫视'],
    [/^xinjiang (satellite )?tv$/, '新疆卫视'],
    [/^(tibet|xizang) (satellite )?tv$/, '西藏卫视'],
    [/^xiamen (satellite )?tv$/, '厦门卫视'],
  ];

  // English names in the iptv-org list -> Chinese, with their group
  var ALIASES = {
    'cctv-billiards': ['CCTV 台球', 'cctv'], 'cctv-culture of quality': ['CCTV 文化精品', 'cctv'],
    'cctv-golf & tennis': ['CCTV 高尔夫网球', 'cctv'], 'cctv-health': ['CCTV 央视健康', 'cctv'],
    'cctv-nostalgia theater': ['CCTV 怀旧剧场', 'cctv'], 'cctv-storm football': ['CCTV 风云足球', 'cctv'],
    'cctv-storm music': ['CCTV 风云音乐', 'cctv'], 'cctv-storm theater': ['CCTV 风云剧场', 'cctv'],
    'cctv-the first theater': ['CCTV 第一剧场', 'cctv'], 'cctv-weapon & technology': ['CCTV 兵器科技', 'cctv'],
    "cctv-women's fashion": ['CCTV 女性时尚', 'cctv'], 'cctv-world geography': ['CCTV 世界地理', 'cctv'],
    'bingtuan satellite tv': ['兵团卫视', 'ws'], 'cetv-1': ['中国教育 1 台', 'other'], 'cetv-2': ['中国教育 2 台', 'other'],
    'chc action': ['CHC 动作电影', 'other'], 'chc home theater': ['CHC 家庭影院', 'other'],
    'china weather channel': ['中国气象', 'other'], 'golden eagle cartoon': ['金鹰卡通', 'other'],
    'hunan economy channel': ['湖南经视', 'other'], 'guangzhou tv': ['广州电视台', 'other'],
  };

  // Hong Kong / Macau / Taiwan channels. The lists spell each one many ways
  // ("凤凰卫视", "凤凰中文台", "鳳凰中文 HD", "Phoenix Chinese Channel",
  // "「HK」翡翠台", "TVBS新聞"): regionalName() reduces a name to one form and
  // this table gives the channel it belongs to, so it gets all their lines.
  var REGIONAL_LIST = [
    // [group, channel name, spellings (after regionalName)]
    ['hk', '凤凰中文', '凤凰卫视 凤凰中文 凤凰卫视中文 phoenixchinesechannel phoenixchinese'],
    ['hk', '凤凰资讯', '凤凰资讯 凤凰卫视资讯 phoenixinfonewschannel phoenixinfonews'],
    ['hk', '凤凰香港', '凤凰香港 凤凰卫视香港 phoenixhongkongchannel phoenixhongkong'],
    ['hk', 'TVB 翡翠台', '翡翠 tvb翡翠 tvbjade jade'],
    ['hk', 'TVB 无线新闻', '无线新闻 tvb无线新闻 tvbnews tvbnewschannel'],
    ['hk', 'TVB 明珠台', '明珠 tvb明珠 tvbpearl pearl'],
    ['hk', 'TVB Plus', 'tvbplus tvb+'],
    ['hk', 'TVB 星河', 'tvb星河 无线星河 tvb无线星河 tvbxinghe 星河'],
    ['hk', 'ViuTV', 'viutv viutv99'],
    ['hk', '港台电视 31', '港台电视31 rthk31 rhk31 rthktv31'],
    ['hk', '港台电视 32', '港台电视32 rthk32 rhk32 rthktv32'],
    ['hk', 'Now 新闻台', 'nownews now新闻'],
    ['hk', '有线新闻', '有线新闻 有线电视新闻 i-cablenews cablenews'],
    ['hk', '澳门资讯', '澳门资讯 澳视资讯'],
    ['hk', '澳门综艺', '澳门综艺 澳视综艺'],
    ['hk', '澳门体育', '澳门体育 澳视体育'],
    ['tw', 'TVBS 新闻台', 'tvbs新闻 tvbsnews'],
    ['tw', 'TVBS 亚洲台', 'tvbs亚洲 tvbs-asia tvbsasia'],
    ['tw', '三立新闻', '三立新闻 setnews'],
    ['tw', '台视新闻', '台视新闻 tw台视新闻 ttvnews'],
    ['tw', '东森新闻', '东森新闻 ebcnews'],
    ['tw', '中天新闻', '中天新闻 ctinews ctitvnews'],
    ['tw', '中视新闻', '中视新闻 ctvnews'],
    ['tw', '华视新闻', '华视新闻 华视新闻资讯 ctsnews'],
    ['tw', '民视新闻', '民视新闻 ftvnews'],
    ['tw', '东森财经新闻', '东森财经新闻 东森财经 ebcfinancialnews'],
    ['tw', '台视财经台', '台视财经'],
    ['tw', '东森超视', '东森超视 ebcsupertv'],
    ['tw', '纬来精采', '纬来精采'],
    ['tw', '中天综合台', '中天综合'],
    ['tw', '中天亚洲台', '中天亚洲'],
    ['tw', '三立台湾台', '三立台湾'],
    ['tw', '三立都会台', '三立都会'],
    ['tw', '三立综合台', '三立综合'],
    ['tw', '三立戏剧台', '三立戏剧'],
    ['tw', '民视第一台', '民视第一 ftvone'],
    ['tw', '民视台湾台', '民视台湾'],
    ['tw', '民视综艺台', '民视综艺'],
    ['tw', '民视影剧台', '民视影剧'],
    ['tw', 'TVBS 欢乐台', 'tvbs欢乐'],
    ['tw', '东森戏剧台', '东森戏剧'],
    ['tw', '东森电影台', '东森电影'],
    ['tw', '东森洋片台', '东森洋片'],
    ['tw', '东森幼幼台', '东森幼幼'],
    ['tw', '台视', '台视 ttv'],
    ['tw', '中视', '中视 ctv'],
    ['tw', '华视', '华视 cts'],
    ['tw', '民视', '民视 ftv'],
    ['tw', '公视', '公视 pts'],
    ['tw', '公视戏剧台', '公视戏剧'],
    ['tw', '公视台语台', '公视台语'],
  ];
  var REGIONAL = {};   // spelling -> [group, channel name, order]
  REGIONAL_LIST.forEach(function (r, i) {
    r[2].split(' ').forEach(function (k) { REGIONAL[k] = [r[0], r[1], i]; });
  });

  // Traditional characters seen in these names -> simplified
  var TRAD = {
    '聞': '闻', '視': '视', '臺': '台', '灣': '湾', '綜': '综', '藝': '艺', '樂': '乐', '東': '东',
    '華': '华', '衛': '卫', '鳳': '凤', '綫': '线', '線': '线', '無': '无', '歡': '欢', '劇': '剧',
    '經': '经', '財': '财', '資': '资', '訊': '讯', '電': '电', '緯': '纬', '來': '来', '亞': '亚',
    '門': '门', '戲': '戏', '體': '体', '語': '语', '會': '会', '採': '采', '偉': '伟', '幼': '幼',
  };

  /** "「HK」鳳凰中文台 HD" -> "凤凰中文", "TVB 翡翠台（备用）" -> "tvb翡翠" */
  function regionalName(base) {
    var s = '';
    for (var i = 0; i < base.length; i++) s += TRAD[base.charAt(i)] || base.charAt(i);
    s = s.replace(/^[「\[【(（]\s*(hk|tw|mo|港|澳|台)\s*[」\]】)）]/i, '');
    s = s.replace(/（备用）|\(备用\)|backup/gi, '').replace(/\s+/g, '').toLowerCase();
    s = s.replace(/(高清|hd|fhd|1080[pi]|720[pi])$/, '');
    return s.replace(/(台|频道|channel)$/, '');
  }

  // Hosts whose lines never show the channel (sources.js blockedHosts)
  var BLOCKED = (CONFIG.blockedHosts || []).map(function (h) { return String(h).toLowerCase(); });
  function isBlocked(url) {
    var m = /^https?:\/\/([^\/?#:]+)/i.exec(url);
    if (!m) return false;
    var host = m[1].toLowerCase();
    for (var i = 0; i < BLOCKED.length; i++) {
      if (host === BLOCKED[i] || host.slice(-BLOCKED[i].length - 1) === '.' + BLOCKED[i]) return true;
    }
    return false;
  }

  var memChannels = null;
  var memUrl = '';
  var health = null;
  var healthTimer = null;

  // ---------- parsing ----------

  function attr(line, name) {
    var m = new RegExp(name + '="([^"]*)"').exec(line);
    return m ? m[1] : '';
  }

  /** "CCTV-1 HD (1080p) [Geo-blocked]" -> { base: 'CCTV-1', res: '1080p', tags: ['Geo-blocked'] } */
  function splitName(raw) {
    var tags = [];
    var res = '';
    var s = String(raw || '').replace(/\[([^\]]*)\]/g, function (m, t) { tags.push(t); return ' '; });
    s = s.replace(/\(([^)]*)\)/g, function (m, t) {
      if (/^\d{3,4}[pi]$/i.test(t)) res = t.toLowerCase();
      return ' ';
    });
    s = s.replace(/\s+(HD|SD|FHD|UHD)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    var q = /(1080[PI]|720[PI]|4K)$/i.exec(s.replace(/\s/g, ''));
    if (q && !res && !/^CCTV/i.test(s)) res = q[1].toLowerCase();
    return { base: s, res: res, tags: tags };
  }

  function cctvNumber(base, url) {
    // Some lists label the 4K/8K feeds "CCTV4"/"CCTV8": trust the address
    var u = /cctv-?([48])k/i.exec(url || '');
    if (u) return u[1] + 'K';
    if (/cctv-?5(p|plus)(?![a-z])/i.test(url || '')) return '5+';
    var compact = base.replace(/[\s_]/g, '').toUpperCase();
    var k = /^CCTV-?([48])K/.exec(compact);
    if (k) return k[1] + 'K';
    var m = /^CCTV-?(\d{1,2})(\+|PLUS)?(?![\dK])/.exec(compact);
    if (!m) return '';
    return m[1].replace(/^0+/, '') + (m[2] ? '+' : '');
  }

  function satelliteOrder(name) {
    for (var i = 0; i < SATELLITE.length; i++) if (SATELLITE[i][1] === name) return i;
    return 100;
  }

  function classify(base, url) {
    var n = cctvNumber(base, url);
    if (n && n !== '0') {
      return {
        key: 'cctv-' + n.toLowerCase(),
        name: 'CCTV-' + n,
        sub: CCTV_NAMES[n] || '',
        group: 'cctv',
        order: n === '4K' ? 50 : n === '8K' ? 51 : parseFloat(n) + (n.indexOf('+') >= 0 ? 0.5 : 0),
      };
    }
    var lower = base.toLowerCase();
    var reg = REGIONAL[regionalName(base)];
    if (reg) {
      return { key: reg[0] + '-' + reg[1], name: reg[1], sub: '', group: reg[0], order: reg[2] };
    }
    var alias = ALIASES[lower];
    if (alias) {
      return { key: 'a-' + lower, name: alias[0], sub: '', group: alias[1], order: alias[1] === 'cctv' ? 100 : 150 };
    }
    for (var i = 0; i < SATELLITE.length; i++) {
      if (SATELLITE[i][0].test(lower)) {
        return { key: 'ws-' + SATELLITE[i][1], name: SATELLITE[i][1], sub: '', group: 'ws', order: i };
      }
    }
    var ws = /^([\u4e00-\u9fa5]{2,4}?)卫视/.exec(base);
    if (ws) {
      var wsName = ws[1] + '卫视';
      return { key: 'ws-' + wsName, name: wsName, sub: '', group: 'ws', order: satelliteOrder(wsName) };
    }
    if (/^CCTV/i.test(base) || /^CGTN/i.test(base) || /^央视/.test(base)) {
      return { key: 'cctvx-' + lower, name: base, sub: '', group: 'cctv', order: 200 };
    }
    return { key: 'o-' + lower, name: base, sub: '', group: 'other', order: 0 };
  }

  function resRank(res) {
    var n = parseInt(res, 10);
    return isFinite(n) ? n : 0;
  }

  /** Parse one or several M3U texts into one merged channel list. */
  function parseM3u(texts) {
    if (!Array.isArray(texts)) texts = [texts];
    var byKey = {};
    var list = [];
    var seenUrl = {};
    for (var t = 0; t < texts.length; t++) parseInto(texts[t], byKey, list, seenUrl);
    return finish(list);
  }

  function parseInto(text, byKey, list, seenUrl) {
    var lines = String(text || '').split(/\r?\n/);
    var info = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.indexOf('#EXTINF') === 0) {
        info = line;
        continue;
      }
      if (line.charAt(0) === '#' || !info) continue;
      if (!/^https?:\/\//i.test(line)) { info = null; continue; }
      var title = info.slice(info.lastIndexOf(',') + 1).trim();
      var parts = splitName(title);
      // Skip list metadata entries ("更新时间", a date as channel name)
      if (!parts.base || /更新时间/.test(attr(info, 'group-title')) || /^\d{4}-\d{2}-\d{2}/.test(parts.base)) {
        info = null;
        continue;
      }
      if (seenUrl[line] || isBlocked(line)) { info = null; continue; }
      seenUrl[line] = true;
      var c = classify(parts.base, line);
      var ch = byKey[c.key];
      if (!ch) {
        ch = byKey[c.key] = {
          key: c.key, name: c.name, sub: c.sub, group: c.group, order: c.order,
          logo: attr(info, 'tvg-logo'), lines: [],
        };
        list.push(ch);
      }
      var geo = parts.tags.join(' ').indexOf('Geo') >= 0;
      ch.lines.push({
        url: line,
        res: parts.res,
        geo: geo,
        part: parts.tags.join(' ').indexOf('Not 24/7') >= 0,
      });
      info = null;
    }
  }

  function finish(list) {
    for (var k = 0; k < list.length; k++) {
      // Static order: not geo-blocked, 24/7, higher resolution first
      list[k].lines.sort(function (a, b) {
        if (a.geo !== b.geo) return a.geo ? 1 : -1;
        if (a.part !== b.part) return a.part ? 1 : -1;
        return resRank(b.res) - resRank(a.res);
      });
    }
    list.sort(function (a, b) {
      var ga = groupIndex(a.group);
      var gb = groupIndex(b.group);
      if (ga !== gb) return ga - gb;
      if (a.order !== b.order) return a.order - b.order;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    for (var n = 0; n < list.length; n++) list[n].num = n + 1;
    return list;
  }

  function groupIndex(id) {
    for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].id === id) return i;
    return GROUPS.length;
  }

  // ---------- line health ----------

  function loadHealth() {
    if (health) return health;
    try { health = JSON.parse(global.localStorage.getItem(HEALTH_KEY) || '{}') || {}; } catch (e) { health = {}; }
    return health;
  }

  function saveHealthSoon() {
    if (healthTimer) return;
    healthTimer = setTimeout(function () {
      healthTimer = null;
      var keys = Object.keys(health);
      if (keys.length > MAX_HEALTH) {
        keys.sort(function (a, b) { return (health[a].ts || 0) - (health[b].ts || 0); });
        for (var i = 0; i < keys.length - MAX_HEALTH; i++) delete health[keys[i]];
      }
      try { global.localStorage.setItem(HEALTH_KEY, JSON.stringify(health)); } catch (e) {}
    }, 2000);
  }

  /** ok: true (played), false (failed). engine: 'hlsjs' | 'native' that worked. */
  function report(url, ok, engine) {
    var h = loadHealth();
    var e = h[url] || {};
    e.ts = Date.now();
    if (ok) {
      e.ok = e.ts;
      e.fails = 0;
      if (engine) e.engine = engine;
    } else {
      e.fail = e.ts;
      e.fails = (e.fails || 0) + 1;
    }
    h[url] = e;
    saveHealthSoon();
  }

  function engineFor(url) {
    var e = loadHealth()[url];
    return e && e.engine ? e.engine : '';
  }

  /** Score for ordering: worked recently > unknown > failed recently. */
  function score(url) {
    var e = loadHealth()[url];
    if (!e) return 0;
    var now = Date.now();
    var s = 0;
    if (e.ok && now - e.ok < 7 * 24 * 3600 * 1000) s += 10;
    if (e.fail && now - e.fail < 24 * 3600 * 1000 && (!e.ok || e.fail > e.ok)) s -= 5 * Math.min(e.fails || 1, 3);
    return s;
  }

  /** Lines of a channel, best first (stable for equal scores). */
  function orderedLines(ch) {
    var arr = ch.lines.map(function (l, i) { return { l: l, i: i, s: score(l.url) }; });
    arr.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    return arr.map(function (x) { return x.l; });
  }

  /**
   * Answers the probe but keeps failing to play: its playlist loads fast, so
   * without this it would be tried first on every visit (CCTV-1, 2026-12:
   * one line had failed 8 times in a row and still ranked second).
   */
  function keepsFailing(url) {
    var e = loadHealth()[url];
    return Boolean(e && e.fail && (e.fails || 0) >= 2 && (!e.ok || e.fail > e.ok) &&
      Date.now() - e.fail < 24 * 3600 * 1000);
  }

  /** True when every line failed recently and none worked since. */
  function looksDead(ch) {
    for (var i = 0; i < ch.lines.length; i++) if (score(ch.lines[i].url) >= 0) return false;
    return true;
  }

  // ---------- loading ----------

  function playlistUrls() {
    return DEFAULT_PLAYLISTS.slice();
  }

  function readCache(key) {
    try {
      var c = JSON.parse(global.localStorage.getItem(CACHE_KEY) || 'null');
      if (c && c.url === key && Array.isArray(c.channels)) return c;
    } catch (e) {}
    return null;
  }

  function fetchAll(urls) {
    // One list failing (GitHub hiccup) must not lose the others
    return Promise.all(urls.map(function (u) {
      return TV.net.fetchWithTimeout(u, 15000).then(function (t) { return t; }, function () { return null; });
    }));
  }

  /** Resolve the full channel list: memory, fresh cache, network, then stale cache. */
  function load(force) {
    var urls = playlistUrls();
    if (!urls.length) return Promise.reject(new Error('还没有配置直播源：请编辑 sources.js 后重新安装'));
    // Blocked hosts change what parsing keeps, so they are part of the cache key
    var key = urls.join('\n') + '\n#' + BLOCKED.join(',');
    if (!force && memChannels && memUrl === key) return Promise.resolve(memChannels);
    var cached = readCache(key);
    if (!force && cached && Date.now() - cached.ts < CACHE_TTL) {
      memChannels = cached.channels;
      memUrl = key;
      return Promise.resolve(memChannels);
    }
    return fetchAll(urls).then(function (texts) {
      var ok = texts.filter(function (t) { return t; });
      var list = ok.length ? parseM3u(ok) : [];
      if (list.length === 0) {
        if (cached) {
          memChannels = cached.channels;
          memUrl = key;
          return memChannels;
        }
        throw new Error(ok.length ? '列表里没有可识别的频道' : '直播源列表都无法下载');
      }
      memChannels = list;
      memUrl = key;
      try {
        global.localStorage.setItem(CACHE_KEY, JSON.stringify({ url: key, ts: Date.now(), channels: list }));
      } catch (e) {}
      return list;
    });
  }

  /**
   * Channels to show: the usual ones (FAVORITES order, numbered 1..n) unless
   * 设置 -> 频道 -> 全部 is chosen.
   */
  function visible(all) {
    if (TV.store.peekSettings().liveShowAll) return all;
    var byKey = {};
    for (var i = 0; i < all.length; i++) byKey[all[i].key] = all[i];
    var out = [];
    for (var f = 0; f < FAVORITES.length; f++) {
      var ch = byKey[FAVORITES[f]];
      if (!ch) continue;
      var copy = {};
      for (var k in ch) copy[k] = ch[k];
      copy.num = out.length + 1;
      out.push(copy);
    }
    return out.length ? out : all;
  }

  function clearHealth() {
    health = {};
    adDirs = {};
    try {
      global.localStorage.removeItem(HEALTH_KEY);
      global.localStorage.removeItem(AD_KEY);
    } catch (e) {}
  }

  // ---------- ad-loop detection ----------
  //
  // Some free restream servers swap channels for advert loops, rotating every
  // few minutes, while the channel URL stays the same. The real feeds keep
  // their segments in a folder named after the channel (cctv3/, sjdl/); the
  // adverts come from shared folders (mkt/, byt/, yss/, 102/, 105/).
  // - seed: those folder names, as the first folder of a relative segment path
  // - learned: a folder that two different channels on one host serve at the
  //   same time (the very same segment) is an advert loop too (tv.liveAdDirs)

  var AD_KEY = 'tv.liveAdDirs';
  var SEED_AD_DIR = /^(mkt|byt|yss|ad|ads|\d{3})$/i;
  var adDirs = null;           // 'host|dir' -> true
  var seenSegs = {};           // 'host|segment path' -> channel key (this session)

  function loadAdDirs() {
    if (adDirs) return adDirs;
    try { adDirs = JSON.parse(global.localStorage.getItem(AD_KEY) || '{}') || {}; } catch (e) { adDirs = {}; }
    return adDirs;
  }

  function hostOf(url) {
    var m = /^https?:\/\/([^\/?#]+)/i.exec(url);
    return m ? m[1].toLowerCase() : '';
  }

  function resolveUrl(base, rel) {
    if (/^https?:\/\//i.test(rel)) return rel;
    if (rel.charAt(0) === '/') {
      var m = /^(https?:\/\/[^\/]+)/i.exec(base);
      return (m ? m[1] : '') + rel;
    }
    return base.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + rel;
  }

  function firstUri(text) {
    var lines = String(text || '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (l && l.charAt(0) !== '#') return l;
    }
    return '';
  }

  /**
   * A finished video, not a broadcast: some lists carry recordings (e.g. an
   * upload on a video CDN) that always start from the same programme.
   */
  function isRecording(playlist) {
    return /#EXT-X-ENDLIST|#EXT-X-PLAYLIST-TYPE:\s*VOD/i.test(playlist);
  }

  /**
   * First segment of a stream (follows one master -> variant hop), and
   * whether the stream is a recording rather than live.
   */
  function firstSegment(url) {
    return TV.net.fetchWithTimeout(url, 5000).then(function (text) {
      if (text.indexOf('#EXT-X-STREAM-INF') >= 0) {
        var variant = resolveUrl(url, firstUri(text));
        return TV.net.fetchWithTimeout(variant, 5000).then(function (t2) {
          return { base: variant, seg: firstUri(t2), recording: isRecording(t2) };
        });
      }
      return { base: url, seg: firstUri(text), recording: isRecording(text) };
    });
  }

  /**
   * Resolves true when the stream is currently an advert loop, false when it
   * looks like the real channel or cannot be judged (fetch blocked, absolute
   * or folder-less segment paths).
   */
  function judgeSegment(info, channelKey) {
    var seg = info.seg;
    if (seg && /^https?:\/\//i.test(seg)) return judgeAbsolute(seg, channelKey);
    if (!seg || seg.charAt(0) === '/' || seg.indexOf('../') === 0) return false;
    var slash = seg.indexOf('/');
    if (slash <= 0) return false;
    var dir = seg.slice(0, slash);
    var key = hostOf(info.base) + '|' + dir;
    var ads = loadAdDirs();
    if (ads[key] || SEED_AD_DIR.test(dir)) return true;
    // Two different channels serving the very same segment = one advert loop
    var segKey = hostOf(info.base) + '|' + seg.replace(/[?#].*$/, '');
    var other = seenSegs[segKey];
    if (other && other !== channelKey) {
      ads[key] = true;
      try { global.localStorage.setItem(AD_KEY, JSON.stringify(ads)); } catch (e) {}
      return true;
    }
    seenSegs[segKey] = channelKey;
    return false;
  }

  /**
   * Segments given as full URLs: an advert relay hands every channel the same
   * clip (4gtv.cnlive.club: ".../static/sailei.0.ts" for all of them), so the
   * same URL under two channels marks that clip as an advert for good.
   */
  function judgeAbsolute(seg, channelKey) {
    // Whole URL, query included: some IPTV relays serve every channel from one
    // path and tell them apart only by the query (".../playurl?...").
    var segKey = seg.replace(/#.*$/, '');
    var ads = loadAdDirs();
    if (ads[segKey]) return true;
    var other = seenSegs[segKey];
    if (other && other !== channelKey) {
      ads[segKey] = true;
      try { global.localStorage.setItem(AD_KEY, JSON.stringify(ads)); } catch (e) {}
      return true;
    }
    seenSegs[segKey] = channelKey;
    return false;
  }

  /**
   * Resolves true when the stream is currently an advert loop, false when it
   * looks like the real channel or cannot be judged (fetch blocked, absolute
   * or folder-less segment paths).
   */
  function checkAdLoop(url, channelKey) {
    return firstSegment(url).then(function (info) {
      // A recording is not the channel either: leave it like an advert loop
      if (info.recording) {
        report(url, false);
        return true;
      }
      return judgeSegment(info, channelKey);
    }, function () {
      return false;
    });
  }

  // ---------- parallel line probe ----------

  var PROBE_TTL = 2 * 60 * 1000;
  var PROBE_BUDGET = 6000;
  var PROBE_SETTLE = 700;
  var probeCache = {};         // url -> { ok, ad, ms, at }

  /** Fetch a line's playlist once: reachable? advert loop? how fast? */
  function probeLine(url, channelKey) {
    var c = probeCache[url];
    if (c && Date.now() - c.at < PROBE_TTL) return Promise.resolve(c);
    var t0 = Date.now();
    return checkAdLoopStrict(url, channelKey).then(function (isAd) {
      var r = { ok: true, ad: isAd, ms: Date.now() - t0, at: Date.now() };
      probeCache[url] = r;
      return r;
    }, function () {
      var r = { ok: false, ad: false, ms: 99999, at: Date.now() };
      probeCache[url] = r;
      return r;
    });
  }

  /**
   * Like checkAdLoop, but a failed fetch rejects (= line unreachable), and so
   * does a recording: it is left out of the channel's lines altogether.
   */
  function checkAdLoopStrict(url, channelKey) {
    return firstSegment(url).then(function (info) {
      if (info.recording) {
        report(url, false);
        throw new Error('recording');
      }
      return judgeSegment(info, channelKey);
    });
  }

  /**
   * Probe all lines of a channel at once (at most PROBE_BUDGET ms) and order
   * them: reachable real feeds by response time, then reachable ones that
   * keep failing to play, then not yet answered, then advert loops, then
   * unreachable. Resolves { lines, ads: [url...] }.
   */
  function rankLines(ch) {
    var base = orderedLines(ch);
    var results = {};
    // Done when every line answered, or PROBE_SETTLE ms after the first real
    // feed answered (time for a faster one to show up), or after the budget.
    var settled = new Promise(function (resolve) {
      var left = base.length;
      var settleTimer = null;
      setTimeout(resolve, PROBE_BUDGET);
      if (left === 0) resolve();
      base.forEach(function (l) {
        probeLine(l.url, ch.key).then(function (r) {
          results[l.url] = r;
          left--;
          if (left === 0) resolve();
          else if (r.ok && !r.ad && !settleTimer && !keepsFailing(l.url)) settleTimer = setTimeout(resolve, PROBE_SETTLE);
        });
      });
    });
    return settled.then(function () {
      function rank(l) {
        var r = results[l.url];
        if (!r) return 1.5;          // still pending
        if (!r.ok) return 3;
        if (r.ad) return 2;
        return keepsFailing(l.url) ? 1 : 0;   // answers but keeps failing to play
      }
      var arr = base.map(function (l, i) { return { l: l, i: i, k: rank(l), ms: results[l.url] ? results[l.url].ms : 0 }; });
      arr.sort(function (a, b) {
        if (a.k !== b.k) return a.k - b.k;
        if (a.k === 0 && Math.abs(a.ms - b.ms) > 300) return a.ms - b.ms;
        return a.i - b.i;
      });
      var ads = [];
      for (var j = 0; j < arr.length; j++) if (arr[j].k === 2) ads.push(arr[j].l.url);
      return {
        lines: arr.map(function (x) { return x.l; }),
        ads: ads,
        reachable: arr.filter(function (x) { return x.k <= 1; }).length,
        unreachable: arr.filter(function (x) { return x.k === 3; }).length,
      };
    });
  }

  /** The user pressed "this is an advert": remember the line as failing. */
  function reportAd(url) {
    var h = loadHealth();
    var e = h[url] || {};
    e.ts = Date.now();
    e.fail = e.ts;
    e.fails = Math.max(3, (e.fails || 0) + 1);
    e.ad = e.ts;
    h[url] = e;
    saveHealthSoon();
  }

  TV.live = {
    clearHealth: clearHealth,
    checkAdLoop: checkAdLoop,
    rankLines: rankLines,
    reportAd: reportAd,
    visible: visible,
    GROUPS: GROUPS,
    load: load,
    parseM3u: parseM3u,
    orderedLines: orderedLines,
    looksDead: looksDead,
    report: report,
    engineFor: engineFor,
  };
})(window);
