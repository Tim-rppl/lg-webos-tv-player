(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};
  TV.pages = TV.pages || {};

  /**
   * webOS直播: full-screen live TV.
   *
   * Keys: UP/DOWN (or CH+/CH-) change channel, LEFT/RIGHT change line,
   * OK opens the channel list (its last group holds the settings),
   * digits jump to a channel number, BACK closes the list / leaves the app.
   *
   * Playback: hls.js first (needs CORS on the stream host). When the playlist
   * cannot even be fetched (status 0: CORS or unreachable) the same line is
   * retried with the TV's own player. A line that fails moves on to the next
   * one; what worked is remembered per URL (TV.live.report).
   */

  var LAST_KEY = 'tv.liveLast';
  var START_TIMEOUT = 12000;
  var STALL_MS = 10000;
  var SWITCH_DELAY = 450;      // wait for key presses to settle before loading
  var BANNER_MS = 5000;
  var ROW_H = 76;
  var LIST_VISIBLE = 11;

  var layerEl = null;
  var videoEl = null;
  var ui = {};
  var mounted = false;

  var channels = [];
  var groups = [];             // channel groups that have channels
  var tuneToken = 0;
  var curIdx = 0;              // index into channels
  var lines = [];              // ordered lines of the current channel
  var lineIdx = 0;
  var engine = '';             // 'hlsjs' | 'native'
  var triedNative = false;
  var hls = null;
  var mediaRecovered = false;
  var playToken = 0;

  var startTimer = null;
  var switchTimer = null;
  var bannerTimer = null;
  var numTimer = null;
  var watchTimer = null;
  var numBuffer = '';
  var lastT = -1;
  var lastMove = 0;
  var stallReloads = 0;
  var playingSince = 0;
  var reported = false;
  var adLines = {};            // line index -> true when it was an advert loop (this tune)
  var adTimer = null;          // re-check while every line is an advert
  var adCheckAt = 0;
  var AD_RECHECK_MS = 30000;

  // channel list panel
  var panelOpen = false;
  var loadToken = 0;
  var suspended = false;
  var panelZone = 'list';      // 'groups' | 'list'
  var groupIdx = 0;
  var listIdx = 0;             // index within the group's channels
  var listTop = 0;
  var SETTINGS_GROUP = { id: 'settings', label: '设置' };

  // ---------- helpers ----------

  function esc(s) { return TV.util.escapeHtml(s); }

  function q(sel) { return layerEl ? layerEl.querySelector(sel) : null; }

  function clearTimer(name) {
    if (name === 'start' && startTimer) { clearTimeout(startTimer); startTimer = null; }
    if (name === 'switch' && switchTimer) { clearTimeout(switchTimer); switchTimer = null; }
  }

  function isSettings(gi) {
    return groups[gi] === SETTINGS_GROUP;
  }

  function groupChannels(gi) {
    if (!groups[gi] || isSettings(gi)) return [];
    var gid = groups[gi].id;
    var out = [];
    for (var i = 0; i < channels.length; i++) if (channels[i].group === gid) out.push(i);
    return out;
  }

  function setStatus(text) {
    if (!ui.badge) return;
    if (text) {
      ui.badge.textContent = text;
      ui.badge.classList.remove('hidden');
    } else {
      ui.badge.classList.add('hidden');
    }
  }

  // ---------- banner ----------

  function renderBanner() {
    var ch = channels[curIdx];
    if (!ch || !ui.banner) return;
    ui.banner.innerHTML =
      '<div class="live-banner-num tabular-nums">' + ch.num + '</div>' +
      '<div class="live-banner-body">' +
        '<div class="live-banner-name">' + esc(ch.name) + (ch.sub ? '<span class="live-banner-sub">' + esc(ch.sub) + '</span>' : '') + '</div>' +
      '</div>';
  }

  function showBanner(keep) {
    renderBanner();
    if (ui.banner) ui.banner.classList.remove('hidden');
    if (ui.brand) ui.brand.classList.remove('hidden');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = null;
    if (!keep) {
      bannerTimer = setTimeout(function () {
        bannerTimer = null;
        if (ui.banner) ui.banner.classList.add('hidden');
        if (ui.brand && !panelOpen) ui.brand.classList.add('hidden');
      }, BANNER_MS);
    }
  }

  // ---------- playback ----------

  function destroyHls() {
    if (!hls) return;
    try { hls.destroy(); } catch (e) {}
    hls = null;
  }

  function stopVideo() {
    destroyHls();
    clearTimer('start');
    if (videoEl) {
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch (e) {}
    }
  }

  function canUseHls() {
    return global.Hls && global.Hls.isSupported() && TV.store.peekSettings().playerEngine !== 'native';
  }

  /** Change channel (by index); loading waits until key presses settle. */
  function tuneTo(idx, immediate) {
    if (channels.length === 0) return;
    curIdx = (idx + channels.length) % channels.length;
    lines = TV.live.orderedLines(channels[curIdx]);
    lineIdx = 0;
    adLines = {};
    stopAdRecheck();
    engine = '';
    stopVideo();
    setStatus('');
    showBanner();
    try { global.localStorage.setItem(LAST_KEY, channels[curIdx].key); } catch (e) {}
    clearTimer('switch');
    tuneToken++;
    if (immediate) {
      rankAndStart();
    } else {
      switchTimer = setTimeout(function () { switchTimer = null; rankAndStart(); }, SWITCH_DELAY);
    }
  }

  /** Probe every line at once, then play the fastest real feed. */
  function rankAndStart() {
    var token = tuneToken;
    var ch = channels[curIdx];
    setStatus('正在加载...');
    TV.live.rankLines(ch).then(function (r) {
      if (!mounted || token !== tuneToken) return;
      // Lines that did not even answer are left out (unless nothing answered)
      var usable = r.lines.length - r.unreachable;
      lines = usable > 0 ? r.lines.slice(0, usable) : r.lines;
      lineIdx = 0;
      adLines = {};
      for (var i = 0; i < lines.length; i++) {
        if (r.ads.indexOf(lines[i].url) >= 0) adLines[i] = true;
      }
      renderBanner();
      if (r.reachable === 0 && r.ads.length > 0) {
        stopVideo();
        engine = '';
        showBanner(true);
        setStatus(ch.name + ' 正在播放广告，结束后自动恢复');
        startAdRecheck();
        return;
      }
      startLine();
    });
  }

  function startLine(forceEngine) {
    if (!mounted || !lines[lineIdx]) return;
    var url = lines[lineIdx].url;
    var token = ++playToken;
    stopVideo();
    reported = false;
    stallReloads = 0;
    mediaRecovered = false;
    playingSince = 0;
    lastT = -1;
    lastMove = Date.now();
    if (!forceEngine) triedNative = false;

    var preferred = forceEngine || TV.live.engineFor(url) || (canUseHls() ? 'hlsjs' : 'native');
    if (preferred === 'hlsjs' && !canUseHls()) preferred = 'native';
    engine = preferred;
    if (engine === 'native') triedNative = true;
    renderBanner();
    setStatus('正在加载...');

    startTimer = setTimeout(function () {
      startTimer = null;
      if (token !== playToken) return;
      lineFailed();
    }, START_TIMEOUT);

    adCheckAt = Date.now();
    var chKey = channels[curIdx].key;
    TV.live.checkAdLoop(url, chKey).then(function (isAd) {
      if (isAd && token === playToken && mounted) adFound();
    });

    if (engine === 'hlsjs') {
      var instance = new global.Hls({
        maxBufferLength: 20,
        maxMaxBufferLength: 40,
        backBufferLength: 10,
        liveSyncDurationCount: 3,
        manifestLoadingTimeOut: 8000,
        manifestLoadingMaxRetry: 1,
        levelLoadingMaxRetry: 2,
        fragLoadingMaxRetry: 3,
        enableWorker: true,
      });
      hls = instance;
      instance.on(global.Hls.Events.ERROR, function (evt, data) {
        if (instance !== hls || token !== playToken || !data || !data.fatal) return;
        onHlsFatal(data);
      });
      instance.loadSource(url);
      instance.attachMedia(videoEl);
    } else {
      videoEl.src = url;
    }
    var p = videoEl.play();
    if (p && typeof p.catch === 'function') p.catch(function () {});
  }

  function onHlsFatal(data) {
    var Hls = global.Hls;
    var code = data.response && typeof data.response.code === 'number' ? data.response.code : -1;
    var manifestStage = data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
      data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
      data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR;
    // Status 0 = blocked by CORS or unreachable: the TV's player is not
    // bound by CORS, so give it one try on the same line.
    if (manifestStage && code === 0 && !triedNative) {
      startLine('native');
      return;
    }
    var contentError = data.type === Hls.ErrorTypes.MEDIA_ERROR ||
      data.type === Hls.ErrorTypes.MUX_ERROR ||
      data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR;
    // A decode hiccup during playback: let hls.js recover once
    if (contentError && playingSince && !mediaRecovered) {
      mediaRecovered = true;
      hls.recoverMediaError();
      return;
    }
    // hls.js cannot unpack this stream (e.g. HEVC/4K in TS, which 1.5 does not
    // transmux); the TV's own player decodes it in hardware.
    if (contentError && !triedNative) {
      startLine('native');
      return;
    }
    lineFailed();
  }

  /** The current line is serving an advert loop instead of the channel. */
  function adFound() {
    adLines[lineIdx] = true;
    lineFailed();
  }

  function stopAdRecheck() {
    if (adTimer) { clearInterval(adTimer); adTimer = null; }
  }

  /** Every line was an advert: poll them and resume when one is real again. */
  function startAdRecheck() {
    stopAdRecheck();
    var token = playToken;
    var chKey = channels[curIdx].key;
    adTimer = setInterval(function () {
      if (!mounted || token !== playToken) { stopAdRecheck(); return; }
      var idxs = Object.keys(adLines);
      idxs.forEach(function (k) {
        var i = Number(k);
        TV.live.checkAdLoop(lines[i].url, chKey).then(function (isAd) {
          if (isAd || !mounted || token !== playToken || !adTimer) return;
          stopAdRecheck();
          delete adLines[i];
          lineIdx = i;
          TV.toast.show(channels[curIdx].name + ' 广告结束，恢复播放');
          startLine();
        });
      });
    }, AD_RECHECK_MS);
  }

  function lineFailed() {
    if (!mounted) return;
    var line = lines[lineIdx];
    if (line) TV.live.report(line.url, false);
    if (lineIdx < lines.length - 1) {
      lineIdx++;
      setStatus('正在加载...');
      startLine();
      return;
    }
    stopVideo();
    engine = '';
    renderBanner();
    showBanner(true);
    if (Object.keys(adLines).length > 0) {
      setStatus(channels[curIdx].name + ' 正在播放广告，结束后自动恢复');
      startAdRecheck();
      return;
    }
    setStatus('暂时无法播放，请换台');
  }

  function onPlaying() {
    clearTimer('start');
    setStatus('');
    if (!playingSince) playingSince = Date.now();
    lastMove = Date.now();
  }

  function onVideoError() {
    if (engine !== 'native') return; // hls.js reports its own errors
    lineFailed();
  }

  /** Stalls: reload the same line once, then move to the next line. */
  function watch() {
    if (!mounted || !videoEl) return;
    // The restream may swap to adverts mid-broadcast: re-check every 30s
    if (playingSince && !startTimer && lines[lineIdx] && Date.now() - adCheckAt > AD_RECHECK_MS) {
      adCheckAt = Date.now();
      var token = playToken;
      TV.live.checkAdLoop(lines[lineIdx].url, channels[curIdx].key).then(function (isAd) {
        if (isAd && token === playToken && mounted) adFound();
      });
    }
    if (startTimer || videoEl.paused || !playingSince) return;
    var t = videoEl.currentTime || 0;
    if (Math.abs(t - lastT) > 0.2) {
      lastT = t;
      lastMove = Date.now();
      // Count a line as working after 8s of real playback
      if (!reported && Date.now() - playingSince > 8000) {
        reported = true;
        TV.live.report(lines[lineIdx].url, true, engine);
      }
      return;
    }
    if (Date.now() - lastMove < STALL_MS) return;
    lastMove = Date.now();
    if (stallReloads < 1) {
      stallReloads++;
      setStatus('正在加载...');
      var reloads = stallReloads;
      startLine(engine);
      stallReloads = reloads; // startLine() resets the counter
    } else {
      lineFailed();
    }
  }

  function switchLine(delta) {
    if (lines.length <= 1) {
      TV.toast.show('该频道只有 1 条线路');
      showBanner();
      return;
    }
    lineIdx = (lineIdx + delta + lines.length) % lines.length;
    showBanner();
    startLine();
  }

  // ---------- number entry ----------

  function typeDigit(d) {
    if (numBuffer.length >= 3) numBuffer = '';
    numBuffer += d;
    if (ui.num) {
      ui.num.textContent = numBuffer;
      ui.num.classList.remove('hidden');
    }
    if (numTimer) clearTimeout(numTimer);
    numTimer = setTimeout(commitNumber, 1500);
  }

  function commitNumber() {
    numTimer = null;
    var n = parseInt(numBuffer, 10);
    numBuffer = '';
    if (ui.num) ui.num.classList.add('hidden');
    if (!isFinite(n)) return;
    for (var i = 0; i < channels.length; i++) {
      if (channels[i].num === n) {
        if (panelOpen) closePanel();
        tuneTo(i, true);
        return;
      }
    }
    TV.toast.show('没有 ' + n + ' 号频道');
  }

  // ---------- settings (last group of the channel list) ----------

  function settingRows() {
    var s = TV.store.peekSettings();
    return [
      { act: 'all', label: '频道', value: s.liveShowAll ? '全部' : '常用' },
      { act: 'engine', label: '播放器', value: s.playerEngine === 'native' ? '系统' : '标准' },
      { act: 'reload', label: '刷新频道列表', value: '' },
      { act: 'health', label: '重新检测线路', value: '' },
    ];
  }

  function runSetting(act) {
    var s = TV.store.peekSettings();
    if (act === 'all') {
      TV.store.saveSettings({ liveShowAll: !s.liveShowAll });
      loadChannels(false, true);
    } else if (act === 'engine') {
      TV.store.saveSettings({ playerEngine: s.playerEngine === 'native' ? 'hlsjs' : 'native' });
      renderPanel();
      if (channels.length) tuneTo(curIdx, true);
    } else if (act === 'reload') {
      TV.toast.show('正在刷新...');
      loadChannels(true, true);
    } else if (act === 'health') {
      TV.live.clearHealth();
      TV.toast.show('已清除，下次换台时重新检测');
    }
  }

  // ---------- channel list ----------

  function openPanel() {
    panelOpen = true;
    panelZone = 'list';
    var gid = channels[curIdx] ? channels[curIdx].group : 'cctv';
    groupIdx = 0;
    for (var g = 0; g < groups.length; g++) if (groups[g].id === gid) groupIdx = g;
    var idxs = groupChannels(groupIdx);
    listIdx = Math.max(0, idxs.indexOf(curIdx));
    listTop = Math.max(0, listIdx - Math.floor(LIST_VISIBLE / 2));
    renderPanel();
    ui.panel.classList.remove('hidden');
    if (ui.brand) ui.brand.classList.remove('hidden');
    if (ui.banner) ui.banner.classList.add('hidden');
  }

  function closePanel() {
    panelOpen = false;
    if (ui.panel) ui.panel.classList.add('hidden');
    if (ui.brand && (!ui.banner || ui.banner.classList.contains('hidden'))) ui.brand.classList.add('hidden');
  }

  function renderPanel() {
    if (!ui.panel) return;
    var groupsHtml = '';
    for (var g = 0; g < groups.length; g++) {
      groupsHtml +=
        '<div class="live-group' + (g === groupIdx ? ' is-active' : '') +
        (panelZone === 'groups' && g === groupIdx ? ' is-focused' : '') + '">' +
          esc(groups[g].label) +
          (isSettings(g) ? '' : '<span class="live-group-count tabular-nums">' + groupChannels(g).length + '</span>') +
        '</div>';
    }
    if (isSettings(groupIdx)) {
      var opts = settingRows();
      if (listIdx > opts.length - 1) listIdx = opts.length - 1;
      var optHtml = '';
      for (var o = 0; o < opts.length; o++) {
        optHtml +=
          '<div class="live-row' + (panelZone === 'list' && o === listIdx ? ' is-focused' : '') + '">' +
            '<span class="live-row-name">' + esc(opts[o].label) + '</span>' +
            (opts[o].value ? '<span class="live-row-lines">' + esc(opts[o].value) + '</span>' : '') +
          '</div>';
      }
      ui.panel.innerHTML =
        '<div class="live-groups">' + groupsHtml + '</div>' +
        '<div class="live-list">' + optHtml + '</div>';
      return;
    }
    var idxs = groupChannels(groupIdx);
    if (listIdx > idxs.length - 1) listIdx = Math.max(0, idxs.length - 1);
    if (listIdx < listTop) listTop = listIdx;
    if (listIdx >= listTop + LIST_VISIBLE) listTop = listIdx - LIST_VISIBLE + 1;
    var rows = '';
    var end = Math.min(idxs.length, listTop + LIST_VISIBLE);
    for (var i = listTop; i < end; i++) {
      var ch = channels[idxs[i]];
      var cls = 'live-row';
      if (idxs[i] === curIdx) cls += ' is-current';
      if (panelZone === 'list' && i === listIdx) cls += ' is-focused';
      if (TV.live.looksDead(ch)) cls += ' is-dead';
      rows +=
        '<div class="' + cls + '">' +
          '<span class="live-row-num tabular-nums">' + ch.num + '</span>' +
          '<span class="live-row-name">' + esc(ch.name) + '</span>' +
          (ch.sub ? '<span class="live-row-sub">' + esc(ch.sub) + '</span>' : '') +
          (ch.lines.length > 1 ? '<span class="live-row-lines tabular-nums">' + ch.lines.length + '线</span>' : '') +
        '</div>';
    }
    if (idxs.length === 0) rows = '<div class="live-empty">这个分组没有频道</div>';
    var more = idxs.length > LIST_VISIBLE
      ? '<div class="live-list-pos tabular-nums">' + (listIdx + 1) + ' / ' + idxs.length + '</div>'
      : '';
    ui.panel.innerHTML =
      '<div class="live-groups">' + groupsHtml + '</div>' +
      '<div class="live-list">' + rows + more + '</div>';
  }

  function panelKey(action, meta) {
    var idxs = groupChannels(groupIdx);
    var rowCount = isSettings(groupIdx) ? settingRows().length : idxs.length;
    if (action === 'BACK') { closePanel(); return true; }
    if (panelZone === 'groups') {
      if (action === 'UP' || action === 'DOWN') {
        var ng = groupIdx + (action === 'UP' ? -1 : 1);
        if (ng >= 0 && ng < groups.length) {
          groupIdx = ng;
          listIdx = 0;
          listTop = 0;
          renderPanel();
        }
        return true;
      }
      if (action === 'RIGHT' || action === 'OK') {
        if (rowCount > 0) { panelZone = 'list'; renderPanel(); }
        return true;
      }
      return true;
    }
    if (action === 'UP' || action === 'DOWN') {
      var step = meta && meta.repeat && meta.holdMs > 1500 ? 3 : 1;
      var ni = listIdx + (action === 'UP' ? -step : step);
      listIdx = Math.max(0, Math.min(rowCount - 1, ni));
      renderPanel();
      return true;
    }
    if (action === 'LEFT') { panelZone = 'groups'; renderPanel(); return true; }
    if (action === 'OK' && isSettings(groupIdx)) {
      runSetting(settingRows()[listIdx].act);
      return true;
    }
    if (action === 'OK') {
      if (idxs[listIdx] !== undefined) {
        closePanel();
        if (idxs[listIdx] !== curIdx) tuneTo(idxs[listIdx], true);
        else showBanner();
      }
      return true;
    }
    return true;
  }

  // ---------- lifecycle ----------

  function mount(el) {
    layerEl = el;
    mounted = true;
    panelOpen = false;
    numBuffer = '';
    layerEl.innerHTML =
      '<div class="live-root">' +
        '<video id="live-video" class="player-video" playsinline webkit-playsinline></video>' +
        '<div id="live-brand" class="live-brand">webOS直播</div>' +
        '<div id="live-badge" class="player-center-badge hidden"></div>' +
        '<div id="live-num" class="live-num tabular-nums hidden"></div>' +
        '<div id="live-banner" class="live-banner hidden"></div>' +
        '<div id="live-panel" class="live-panel hidden"></div>' +
      '</div>';
    layerEl.classList.remove('hidden');
    videoEl = q('#live-video');
    ui = {
      brand: q('#live-brand'),
      badge: q('#live-badge'),
      num: q('#live-num'),
      banner: q('#live-banner'),
      panel: q('#live-panel'),
    };
    videoEl.addEventListener('playing', onPlaying);
    videoEl.addEventListener('error', onVideoError);
    watchTimer = setInterval(watch, 1000);

    loadChannels(false, false);
  }

  /**
   * (Re)load the channel list and tune to the last channel watched.
   * keepPanel: called from the settings group, which stays open.
   */
  function loadChannels(force, keepPanel) {
    var token = ++loadToken;
    if (!keepPanel) setStatus('正在加载...');
    TV.live.load(force).then(function (list) {
      if (!mounted || token !== loadToken) return;
      channels = TV.live.visible(list);
      groups = TV.live.GROUPS.filter(function (g) {
        for (var c = 0; c < channels.length; c++) if (channels[c].group === g.id) return true;
        return false;
      });
      groups.push(SETTINGS_GROUP);
      var last = '';
      try { last = global.localStorage.getItem(LAST_KEY) || ''; } catch (e) {}
      var idx = 0;
      for (var i = 0; i < channels.length; i++) if (channels[i].key === last) idx = i;
      if (keepPanel && panelOpen) {
        groupIdx = groups.length - 1;
        renderPanel();
        TV.toast.show('已更新：' + channels.length + ' 个频道');
      }
      if (channels.length) tuneTo(idx, true);
      else setStatus('暂时没有可用的频道');
    }, function () {
      if (!mounted || token !== loadToken) return;
      if (keepPanel) TV.toast.show('刷新失败，请稍后再试');
      else setStatus('频道列表加载失败，请稍后再试');
    });
  }

  /** The app went to the background: stop the stream (and its timers). */
  function suspend() {
    if (!mounted || suspended) return;
    suspended = true;
    playToken++;
    tuneToken++;
    clearTimer('switch');
    stopAdRecheck();
    stopVideo();
  }

  function resume() {
    if (!mounted || !suspended) return;
    suspended = false;
    if (channels.length) tuneTo(curIdx, true);
  }

  function handleKey(action, meta) {
    if (action.indexOf('DIGIT_') === 0) {
      typeDigit(action.slice(6));
      return true;
    }
    if (panelOpen) return panelKey(action, meta);
    if (channels.length === 0) {
      if (action === 'BACK') { TV.liveApp.exit(); return true; }
      if (action === 'OK' && groups.length) { openPanel(); return true; }
      return true;
    }
    if (action === 'UP' || action === 'CH_DOWN') { tuneTo(curIdx - 1); return true; }
    if (action === 'DOWN' || action === 'CH_UP') { tuneTo(curIdx + 1); return true; }
    if (action === 'LEFT') { switchLine(-1); return true; }
    if (action === 'RIGHT') { switchLine(1); return true; }
    if (action === 'OK') { openPanel(); return true; }
    if (action === 'BACK') { TV.liveApp.exit(); return true; }
    if (action === 'YELLOW') { showBanner(); return true; }
    if (action === 'RED') {
      // "This line is showing adverts": remember it and move on
      var line = lines[lineIdx];
      if (line) {
        TV.live.reportAd(line.url);
        TV.toast.show('已跳过广告线路');
        // Not added to adLines: the automatic check could not tell, so it
        // must not "recover" this line by itself
        playToken++;
        if (lineIdx < lines.length - 1) {
          lineIdx++;
          startLine();
        } else {
          stopVideo();
          engine = '';
          showBanner(true);
          if (Object.keys(adLines).length > 0) {
            setStatus(channels[curIdx].name + ' 正在播放广告，结束后自动恢复');
            startAdRecheck();
          } else {
            setStatus(channels[curIdx].name + ' 暂时无法播放，请换台');
          }
        }
      }
      return true;
    }
    return true;
  }

  TV.pages.live = {
    mount: mount,
    handleKey: handleKey,
    suspend: suspend,
    resume: resume,
  };
})(window);
