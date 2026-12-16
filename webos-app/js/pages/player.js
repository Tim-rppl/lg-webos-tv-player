(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  /**
   * Turns a line's episode address into something the player can load.
   * MacCMS sites often add a "share" line whose addresses are web player
   * pages (…/share/<id>); the page names the real, signed m3u8 in
   * `var main = "…"`. Anything else is passed through.
   */
  TV.playerFilters = TV.playerFilters || {
    preprocessUrl: function (url) {
      if (TV.rankingsOn() && TV.rankings.isPlayPage && TV.rankings.isPlayPage(url)) {
        return TV.rankings.resolvePlayPage(url).catch(function () { return url; });
      }
      if (!/\/share\/[0-9a-z]+\/?(?:[?#]|$)/i.test(url)) return Promise.resolve(url);
      return TV.net.fetchWithTimeout(url, 8000).then(function (html) {
        var m = /var\s+main\s*=\s*["']([^"']+\.m3u8[^"']*)["']/.exec(html);
        if (!m) return url;
        var path = m[1].replace(/\\\//g, '/');
        if (/^https?:\/\//i.test(path)) return path;
        var origin = /^(https?:\/\/[^\/]+)/i.exec(url);
        return (origin ? origin[1] : '') + (path.charAt(0) === '/' ? '' : '/') + path;
      }, function () {
        return url;
      });
    },
  };

  var SPEEDS = [0.75, 1, 1.25, 1.5, 2];
  var ASPECTS = [
    { label: '原始', cls: '' },
    { label: '铺满', cls: 'aspect-cover' },
    { label: '16:9', cls: 'aspect-fill' },
    { label: '4:3', cls: 'aspect-4-3' },
  ];

  var layerEl = null;
  var videoEl = null;
  var item = null;      // what is playing (may be another site's copy after failover)
  var homeItem = null;  // what was opened: history and skip settings stay with it
  var lineId = '';
  var episodeIndex = 1;
  var pendingSeekSec = 0;
  // Automatic failover for the current episode: every address that failed is
  // remembered, and candidates are gathered in stages (see nextCandidate)
  var failTried = {};
  var failQueue = [];
  var failStage = 0;
  var failToken = 0;

  var controlsVisible = true;
  var osdFocusZone = 'controls'; // 'seekbar' | 'controls'
  var ctrlIndex = 1; // 0..6
  var activePanel = 'none'; // 'none' | 'episodes' | 'skip'
  var panelFocusIndex = 0;
  var errorVisible = false;
  var errorFocusIndex = 0;

  var speedIdx = 1;
  var aspectIdx = 0;
  var previewSeekSec = null;
  var nextUpDismissed = false;
  var nextUpShown = false;

  var hideTimer = null;
  var startupTimer = null;
  var saveTimer = null;
  var screenSaverTimer = null;
  var mounted = false;
  var ui = {};          // cached DOM references (looked up once per mount)
  var watchdogTimer = null;
  var stallLastTime = -1;
  var stallSince = 0;
  var stallStage = 0;   // 0 ok, 1 nudged, 2 reloaded, 3 gave up
  var stallAt = 0;      // position where the stall started
  var skipCfg = { introSec: 0, outroSec: 0 };
  var hls = null;       // hls.js instance while an m3u8 plays through MSE
  var hlsRetries = { network: 0, media: 0 };
  var currentUrl = '';

  function getActiveLine() {
    if (!item || !item.lines || item.lines.length === 0) return null;
    for (var i = 0; i < item.lines.length; i++) {
      if (item.lines[i].id === lineId) return item.lines[i];
    }
    return item.lines[0];
  }

  function getActiveEpisode() {
    var line = getActiveLine();
    if (!line || !line.episodes || line.episodes.length === 0) return null;
    for (var i = 0; i < line.episodes.length; i++) {
      if (line.episodes[i].index === episodeIndex) return line.episodes[i];
    }
    return line.episodes[0];
  }

  // Cached per show: timeupdate fires several times a second
  function refreshSkipConfig() {
    skipCfg = homeItem ? TV.store.getSkipConfig(homeItem.id) : { introSec: 0, outroSec: 0 };
    return skipCfg;
  }

  function getSkipConfig() {
    return skipCfg;
  }

  function preventScreenSaver() {
    // Best-effort webOS screensaver keep-alive via PalmServiceBridge (待实机确认)
    try {
      if (typeof global.PalmServiceBridge === 'function') {
        var bridge = new global.PalmServiceBridge();
        bridge.call('luna://com.webos.service.tvpower/power/turnOnScreen', JSON.stringify({ standbyMode: 'active' }));
      }
    } catch (e) {}
  }

  function clearTimers() {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    if (startupTimer) { clearTimeout(startupTimer); startupTimer = null; }
    if (saveTimer) { clearInterval(saveTimer); saveTimer = null; }
    if (screenSaverTimer) { clearInterval(screenSaverTimer); screenSaverTimer = null; }
    if (watchdogTimer) { clearInterval(watchdogTimer); watchdogTimer = null; }
  }

  /**
   * Stall watchdog. Native HLS players sometimes freeze at EXT-X-DISCONTINUITY
   * boundaries (the MacCMS streams are full of them) or after a dropped
   * segment, without firing 'error'. When playback should be running but
   * currentTime has not moved:
   *   stuck 8s       -> nudge 0.5s forward (skips a bad boundary/segment)
   *   still, +12s    -> reload the stream just after that position
   *   still, +15s    -> fail over to the next address (failover())
   * Recovery counts as done only after 5s of real progress past the stall.
   */
  function resetStallWatch() {
    stallLastTime = -1;
    stallSince = Date.now();
    stallStage = 0;
  }

  function checkStall() {
    if (!mounted || !videoEl || errorVisible) return;
    // Not expected to advance: paused, ended, scrubbing, or still starting
    // (the 15s startup timer covers the start).
    if (videoEl.paused || videoEl.ended || previewSeekSec !== null) {
      resetStallWatch();
      return;
    }
    // While (re)starting, keep counting once recovery has begun, so a reload
    // that never comes back still escalates to a line switch.
    if ((videoEl.readyState < 1 || startupTimer) && stallStage === 0) {
      resetStallWatch();
      return;
    }
    var t = videoEl.currentTime || 0;
    if (Math.abs(t - stallLastTime) > 0.25) {
      stallLastTime = t;
      stallSince = Date.now();
      // Recovered only after real progress (a reload briefly jumps around)
      if (stallStage > 0 && t > stallAt + 5) {
        stallStage = 0;
        setBuffering(false);
      }
      return;
    }
    var stuck = Date.now() - stallSince;
    if (stallStage === 0 && stuck >= 8000) {
      stallStage = 1;
      stallAt = t;
      stallSince = Date.now();
      try { videoEl.currentTime = t + 0.5; } catch (e) {}
      setBuffering(true);
    } else if (stallStage === 1 && stuck >= 12000) {
      stallStage = 2;
      stallSince = Date.now();
      setBuffering(true);
      reloadAt(Math.max(t, stallAt) + 1);
    } else if (stallStage === 2 && stuck >= 15000) {
      stallStage = 3;
      failover(Math.max(t, stallAt) + 1);
    }
  }

  function reloadAt(sec) {
    if (!videoEl) return;
    if (hls) {
      pendingSeekSec = Math.max(0, sec);
      attachSource(currentUrl, pendingSeekSec);
      return;
    }
    var src = videoEl.currentSrc || videoEl.src;
    if (!src) return;
    pendingSeekSec = Math.max(0, sec);
    try {
      videoEl.src = src;
      videoEl.load();
      var p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }

  /**
   * m3u8 streams play through hls.js (MSE) by default. webOS 5's built-in HLS
   * player hangs - and takes the whole page with it - on the many
   * EXT-X-DISCONTINUITY tags (inserted clips) in MacCMS streams; hls.js
   * handles them in JS and only hands the decoder clean fragments.
   * Settings -> 实机诊断 -> 播放内核 switches back to the system player.
   */
  function useHlsJs(url) {
    if (TV.store.peekSettings().playerEngine === 'native') return false;
    if (!global.Hls || !global.Hls.isSupported()) return false;
    return /\.m3u8(?:[?#]|$)/i.test(url);
  }

  function destroyHls() {
    if (!hls) return;
    try { hls.destroy(); } catch (e) {}
    hls = null;
  }

  function onHlsFatal(data) {
    var Hls = global.Hls;
    var code = data.response && typeof data.response.code === 'number' ? data.response.code : 0;
    var manifestStage = data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
      data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
      data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR ||
      data.details === Hls.ErrorDetails.LEVEL_LOAD_TIMEOUT;
    if (manifestStage && code >= 400 && code < 500) {
      // The address itself is gone or refused: retrying cannot help
      failover();
      return;
    }
    if (manifestStage && hlsRetries.network < 2) {
      // startLoad() does nothing before the playlist has loaded once:
      // load the source again instead
      hlsRetries.network++;
      var retries = hlsRetries;
      attachSource(currentUrl, currentPosition());
      hlsRetries = retries;
      return;
    }
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR && hlsRetries.network < 2) {
      hlsRetries.network++;
      hls.startLoad();
      return;
    }
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && hlsRetries.media < 2) {
      hlsRetries.media++;
      if (hlsRetries.media === 2) hls.swapAudioCodec();
      hls.recoverMediaError();
      return;
    }
    failover();
  }

  function currentPosition() {
    var t = videoEl ? videoEl.currentTime || 0 : 0;
    return Math.max(t, pendingSeekSec || 0);
  }

  function restartStartupTimer() {
    if (startupTimer) clearTimeout(startupTimer);
    startupTimer = setTimeout(function () {
      startupTimer = null;
      if (mounted && videoEl && videoEl.readyState < 2) failover();
    }, 15000);
  }

  function resetFailover() {
    failTried = {};
    failQueue = [];
    failStage = 0;
    failToken++;
  }

  function sameEpisode(line, ep) {
    var eps = line.episodes || [];
    if (ep && ep.label) {
      for (var i = 0; i < eps.length; i++) if (eps[i].label === ep.label) return eps[i];
    }
    for (var j = 0; j < eps.length; j++) if (eps[j].index === episodeIndex) return eps[j];
    return null;
  }

  /**
   * The next address to try for this episode, gathered in stages:
   *   1. the show's other lines
   *   2. backup addresses for missing files (TV.altsrc plugin, if installed)
   *   3. the same show on the other resource sites
   * Resolves null when everything was tried.
   */
  function nextCandidate() {
    while (failQueue.length) {
      var c = failQueue.shift();
      if (!failTried[c.key]) return Promise.resolve(c);
    }
    var ep = getActiveEpisode();
    var token = failToken;
    var stillValid = function () { return mounted && token === failToken; };
    if (failStage === 0) {
      failStage = 1;
      (item.lines || []).forEach(function (l) {
        var e = sameEpisode(l, ep);
        if (e) failQueue.push({ key: TV.net.applyDomainRules(e.url), url: e.url, item: item, lineId: l.id, episodeIndex: e.index });
      });
      return nextCandidate();
    }
    if (failStage === 1) {
      failStage = 2;
      var urls = [currentUrl];
      (item.lines || []).forEach(function (l) {
        var e = sameEpisode(l, ep);
        if (e) urls.push(TV.net.applyDomainRules(e.url));
      });
      var here = { item: item, lineId: lineId, episodeIndex: episodeIndex };
      var alt = TV.altsrc ? TV.altsrc.find(item.title, urls) : Promise.resolve([]);
      return alt.then(function (alts) {
        if (!stillValid()) return null;
        alts.forEach(function (u) {
          failQueue.push({ key: u, url: u, item: here.item, lineId: here.lineId, episodeIndex: here.episodeIndex });
        });
        return nextCandidate();
      });
    }
    if (failStage === 2) {
      failStage = 3;
      var want = TV.match.normalizeTitle(item.title);
      return TV.maccms.searchAllSources(TV.match.extractSearchTitle(item.title)).then(function (list) {
        if (!stillValid()) return null;
        (list || []).forEach(function (other) {
          if (other.id === item.id || TV.match.normalizeTitle(other.title) !== want) return;
          (other.lines || []).forEach(function (l) {
            var e = sameEpisode(l, ep);
            if (e) failQueue.push({ key: TV.net.applyDomainRules(e.url), url: e.url, item: other, lineId: l.id, episodeIndex: e.index });
          });
        });
        return nextCandidate();
      }, function () {
        return stillValid() ? nextCandidate() : null;
      });
    }
    return Promise.resolve(null);
  }

  /** The current address failed: quietly move on to the next one. */
  function failover(resumeAt) {
    if (!mounted || errorVisible) return;
    var at = typeof resumeAt === 'number' ? resumeAt : currentPosition();
    destroyHls();
    failTried[TV.net.applyDomainRules(currentUrl)] = true;
    failTried[currentUrl] = true;
    if (startupTimer) { clearTimeout(startupTimer); startupTimer = null; }
    setBuffering(true);
    var token = failToken;
    nextCandidate().then(function (c) {
      if (!mounted || token !== failToken) return;
      if (!c) {
        showError();
        return;
      }
      failTried[c.key] = true;
      item = c.item;
      lineId = c.lineId;
      episodeIndex = c.episodeIndex;
      updateControlLabels();
      startAddress(c.url, at);
    });
  }

  /** Resolve an episode address (share / plugin play pages) and start it. */
  function startAddress(rawUrl, startSec) {
    var token = failToken;
    restartStartupTimer();
    TV.playerFilters.preprocessUrl(TV.net.applyDomainRules(rawUrl)).then(function (finalUrl) {
      if (!mounted || !videoEl || token !== failToken) return;
      if (finalUrl !== rawUrl && failTried[finalUrl]) {
        currentUrl = finalUrl;
        failover(startSec);
        return;
      }
      failTried[finalUrl] = true;
      pendingSeekSec = Math.max(0, startSec || 0);
      attachSource(finalUrl, pendingSeekSec);
    });
  }

  function attachSource(url, startSec) {
    destroyHls();
    currentUrl = url;
    if (useHlsJs(url)) {
      hlsRetries = { network: 0, media: 0 };
      var instance = new global.Hls({
        // Keep memory low on the TV: ~30s ahead, 30s behind
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        backBufferLength: 30,
        maxBufferSize: 60 * 1000 * 1000,
        startPosition: startSec > 0 ? startSec : -1,
        enableWorker: true,
        manifestLoadingMaxRetry: 2,
        levelLoadingMaxRetry: 3,
        fragLoadingMaxRetry: 4,
      });
      hls = instance;
      instance.on(global.Hls.Events.ERROR, function (evt, data) {
        if (instance !== hls || !mounted || !data || !data.fatal) return;
        onHlsFatal(data);
      });
      instance.loadSource(url);
      instance.attachMedia(videoEl);
    } else {
      videoEl.src = url;
    }
    videoEl.playbackRate = SPEEDS[speedIdx];
    var playPromise = videoEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(function () {
        // Autoplay restriction fallback on desktop browsers
      });
    }
  }

  function resetHideTimer() {
    controlsVisible = true;
    updateOsdVisibility();
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      if (mounted && videoEl && !videoEl.paused && activePanel === 'none' && !errorVisible) {
        controlsVisible = false;
        updateOsdVisibility();
      }
    }, 5000);
  }

  function saveProgressNow() {
    if (!item || !videoEl) return;
    var ep = getActiveEpisode();
    var line = getActiveLine();
    var pos = Math.floor(videoEl.currentTime || 0);
    var dur = isFinite(videoEl.duration) ? Math.floor(videoEl.duration) : 0;
    // Stream never started (or failed): keep the previous resume point
    if (videoEl.readyState < 1 || pos <= 0) return;

    var home = homeItem || item;
    TV.store.upsertHistory({
      mediaId: home.id,
      vodId: home.vodId,
      sourceId: home.sourceId,
      title: home.title,
      pic: home.pic || item.pic || '',
      episodeIndex: ep ? ep.index : episodeIndex,
      episodeLabel: ep ? ep.label : ('第' + episodeIndex + '集'),
      lineId: home === item && line ? line.id : '',
      positionSec: pos,
      durationSec: dur || 1,
      updatedAt: Date.now(),
    });
  }

  function setBuffering(show) {
    if (!layerEl) return;
    var el = layerEl.querySelector('#player-buffering');
    if (!el) return;
    if (show && !errorVisible) {
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  /** Every address of this episode failed. */
  function showError() {
    errorVisible = true;
    errorFocusIndex = 0;
    setBuffering(false);
    destroyHls();
    if (startupTimer) { clearTimeout(startupTimer); startupTimer = null; }
    if (!layerEl) return;
    var ov = layerEl.querySelector('#player-error');
    if (ov) ov.classList.remove('hidden');
    updateErrorFocus();
  }

  function hideError() {
    errorVisible = false;
    var ov = layerEl && layerEl.querySelector('#player-error');
    if (ov) ov.classList.add('hidden');
  }

  function updateErrorFocus() {
    if (!layerEl) return;
    var btns = layerEl.querySelectorAll('#player-error [data-err-idx]');
    for (var i = 0; i < btns.length; i++) {
      if (i === errorFocusIndex) btns[i].classList.add('is-focused');
      else btns[i].classList.remove('is-focused');
    }
  }

  function updateOsdVisibility() {
    if (!layerEl) return;
    var topOsd = layerEl.querySelector('#player-top-osd');
    var botOsd = layerEl.querySelector('#player-bottom-osd');
    if (topOsd) {
      if (controlsVisible) topOsd.classList.remove('is-hidden');
      else topOsd.classList.add('is-hidden');
    }
    if (botOsd) {
      if (controlsVisible && activePanel === 'none') {
        botOsd.classList.remove('is-hidden');
        paintProgress(); // was skipped while hidden
      } else {
        botOsd.classList.add('is-hidden');
      }
    }
  }

  function updateOsdFocus() {
    if (!layerEl) return;
    var track = layerEl.querySelector('#player-track');
    if (track) {
      if (osdFocusZone === 'seekbar') track.classList.add('is-focused');
      else track.classList.remove('is-focused');
    }
    var btns = layerEl.querySelectorAll('#player-controls [data-ctrl-idx]');
    for (var i = 0; i < btns.length; i++) {
      if (osdFocusZone === 'controls' && i === ctrlIndex) btns[i].classList.add('is-focused');
      else btns[i].classList.remove('is-focused');
    }
  }

  var lastCurText = '';
  var lastDurText = '';

  /** Progress bar / time labels: only painted while the bottom OSD is visible. */
  function paintProgress() {
    if (!layerEl || !videoEl || !ui.played) return;
    var dur = isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 0;
    var cur = previewSeekSec !== null ? previewSeekSec : (videoEl.currentTime || 0);
    var playedPct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;

    var bufPct = 0;
    try {
      if (dur > 0 && videoEl.buffered && videoEl.buffered.length > 0) {
        bufPct = Math.min(100, (videoEl.buffered.end(videoEl.buffered.length - 1) / dur) * 100);
      }
    } catch (e) {}

    var curText = TV.util.formatTime(cur);
    var durText = TV.util.formatTime(dur);
    if (curText !== lastCurText) { ui.curTime.textContent = curText; lastCurText = curText; }
    if (durText !== lastDurText) { ui.durTime.textContent = durText; lastDurText = durText; }
    ui.played.style.width = playedPct + '%';
    ui.buffered.style.width = bufPct + '%';
    ui.thumb.style.left = playedPct + '%';
  }

  function updateProgressUi() {
    if (!layerEl || !videoEl) return;
    var dur = isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 0;
    if (controlsVisible && activePanel === 'none') paintProgress();

    // Auto-next countdown & outro skip check
    var settings = TV.store.peekSettings();
    var line = getActiveLine();
    var hasNext = Boolean(line && episodeIndex < line.episodes.length);
    var skip = getSkipConfig();
    var remain = dur > 0 ? (dur - (videoEl.currentTime || 0)) : 9999;

    if (dur > 30 && skip.outroSec > 0 && remain <= skip.outroSec && hasNext && settings.autoPlayNext) {
      TV.toast.show('已跳过片尾');
      switchEpisode(episodeIndex + 1);
      return;
    }

    var nextEl = ui.nextup;
    if (nextEl) {
      if (settings.autoPlayNext && hasNext && !nextUpDismissed && dur > 30 && remain <= 10 && remain > 0) {
        nextUpShown = true;
        ui.nextupTitle.textContent = '即将播放第 ' + (episodeIndex + 1) + ' 集';
        ui.nextupSec.textContent = Math.max(1, Math.ceil(remain)) + ' 秒后自动连播';
        nextEl.classList.remove('hidden');
      } else if (nextUpShown) {
        nextUpShown = false;
        nextEl.classList.add('hidden');
      }
    }
  }

  function updateControlLabels() {
    if (!layerEl) return;
    var line = getActiveLine();
    var ep = getActiveEpisode();
    var titleEl = layerEl.querySelector('#player-title');
    if (titleEl && item) {
      var multi = line && line.episodes.length > 1;
      titleEl.innerHTML = TV.util.escapeHtml(item.title) + (multi && ep
        ? '<span style="margin-left:16px;color:#00C060;font-weight:600;">' + TV.util.escapeHtml(ep.label) + '</span>'
        : '');
    }

    var hasPrev = episodeIndex > 1;
    var hasNext = Boolean(line && episodeIndex < line.episodes.length);
    var isPaused = !videoEl || videoEl.paused;

    var btns = layerEl.querySelectorAll('#player-controls [data-ctrl-idx]');
    if (btns[0]) btns[0].classList.toggle('is-disabled', !hasPrev);
    if (btns[1]) btns[1].innerHTML = TV.ui.icon(isPaused ? 'play' : 'pause', 20, true) + (isPaused ? '播放' : '暂停');
    if (btns[2]) btns[2].classList.toggle('is-disabled', !hasNext);
    if (btns[4]) btns[4].innerHTML = TV.ui.icon('gauge', 20) + '倍速 ' + SPEEDS[speedIdx] + 'x';
    if (btns[5]) btns[5].innerHTML = TV.ui.icon('aspect', 20) + '画面 ' + ASPECTS[aspectIdx].label;
  }

  function loadCurrentStream(startSec) {
    if (!videoEl) return;
    var ep = getActiveEpisode();
    hideError();
    resetStallWatch();
    resetFailover();
    nextUpDismissed = false;
    nextUpShown = false;
    pendingSeekSec = Math.max(0, Number(startSec) || 0);
    setBuffering(true);
    updateControlLabels();
    if (!ep || !ep.url) {
      failover(pendingSeekSec);
      return;
    }
    startAddress(ep.url, pendingSeekSec);
  }

  function switchEpisode(targetEpIndex) {
    var line = getActiveLine();
    if (!line || targetEpIndex < 1 || targetEpIndex > line.episodes.length) return;
    saveProgressNow();
    episodeIndex = targetEpIndex;
    closePanel();
    var skip = getSkipConfig();
    var start = skip.introSec > 0 ? skip.introSec : 0;
    if (start > 0) TV.toast.show('已跳过片头');
    loadCurrentStream(start);
  }

  function openPanel(panelName) {
    activePanel = panelName;
    controlsVisible = true;
    updateOsdVisibility();
    renderPanel();
  }

  function closePanel() {
    activePanel = 'none';
    var drawer = layerEl && layerEl.querySelector('#player-drawer');
    if (drawer) {
      drawer.classList.add('hidden');
      drawer.innerHTML = '';
    }
    updateOsdVisibility();
    updateOsdFocus();
    resetHideTimer();
  }

  function renderPanel() {
    var drawer = layerEl && layerEl.querySelector('#player-drawer');
    if (!drawer) return;
    if (activePanel === 'none') {
      drawer.classList.add('hidden');
      return;
    }

    var esc = TV.util.escapeHtml;
    var html = '';

    if (activePanel === 'episodes') {
      var line = getActiveLine();
      var eps = line ? line.episodes : [];
      panelFocusIndex = 0;
      var chips = '';
      for (var i = 0; i < eps.length; i++) {
        if (eps[i].index === episodeIndex) panelFocusIndex = i;
        chips +=
          '<button type="button" class="player-ep-chip tabular-nums' + (eps[i].index === episodeIndex ? ' is-current' : '') +
          '" data-panel-idx="' + i + '" data-ep="' + eps[i].index + '">' + esc(eps[i].label) + '</button>';
      }
      html =
        '<div class="player-drawer-head">' +
          '<div style="font-size:28px;font-weight:700;color:#FFFFFF;">选集</div>' +
        '</div>' +
        '<div class="player-drawer-list"><div class="player-drawer-track" id="player-drawer-track">' + chips + '</div></div>';
    } else if (activePanel === 'skip') {
      var skip = getSkipConfig();
      var cur = videoEl ? Math.floor(videoEl.currentTime || 0) : 0;
      panelFocusIndex = 0;
      html =
        '<div class="player-drawer-head">' +
          '<div style="font-size:28px;font-weight:700;color:#FFFFFF;">跳过片头片尾</div>' +
          '<div style="font-size:22px;color:#A8ABB3;" class="tabular-nums">' +
            '片头 ' + (skip.introSec ? TV.util.formatTime(skip.introSec) : '不跳过') +
            ' · 片尾 ' + (skip.outroSec ? '最后 ' + TV.util.formatTime(skip.outroSec) : '不跳过') +
          '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;">' +
          '<button type="button" class="player-ep-chip" data-panel-idx="0" data-skip-act="intro">片头到这里结束（' + TV.util.formatTime(cur) + '）</button>' +
          '<button type="button" class="player-ep-chip" data-panel-idx="1" data-skip-act="outro">片尾从这里开始</button>' +
          '<button type="button" class="player-ep-chip" data-panel-idx="2" data-skip-act="reset">不跳过</button>' +
        '</div>';
    }

    drawer.innerHTML = html;
    drawer.classList.remove('hidden');

    var pBtns = drawer.querySelectorAll('[data-panel-idx]');
    for (var k = 0; k < pBtns.length; k++) {
      (function (idx) {
        pBtns[idx].onmouseenter = function () {
          panelFocusIndex = idx;
          updatePanelFocus();
        };
        pBtns[idx].onclick = function () {
          panelFocusIndex = idx;
          activatePanelItem();
        };
      })(k);
    }
    updatePanelFocus();
  }

  function updatePanelFocus() {
    var drawer = layerEl && layerEl.querySelector('#player-drawer');
    if (!drawer) return;
    var btns = drawer.querySelectorAll('[data-panel-idx]');
    for (var i = 0; i < btns.length; i++) {
      if (i === panelFocusIndex) btns[i].classList.add('is-focused');
      else btns[i].classList.remove('is-focused');
    }
    var track = drawer.querySelector('#player-drawer-track');
    if (track && btns[panelFocusIndex]) {
      var shift = Math.max(0, btns[panelFocusIndex].offsetLeft - 600);
      track.style.transform = 'translateX(' + (-shift) + 'px)';
    }
  }

  function activatePanelItem() {
    var drawer = layerEl && layerEl.querySelector('#player-drawer');
    if (!drawer) return;
    var btns = drawer.querySelectorAll('[data-panel-idx]');
    var el = btns[panelFocusIndex];
    if (!el) return;

    if (activePanel === 'episodes') {
      var epIdx = Number(el.getAttribute('data-ep'));
      if (epIdx) switchEpisode(epIdx);
    } else if (activePanel === 'skip') {
      var act = el.getAttribute('data-skip-act');
      var cur = videoEl ? Math.floor(videoEl.currentTime || 0) : 0;
      var dur = videoEl && isFinite(videoEl.duration) ? Math.floor(videoEl.duration) : 0;
      var skip = getSkipConfig();
      if (act === 'intro') {
        TV.store.setSkipConfig(homeItem.id, cur, skip.outroSec);
        refreshSkipConfig();
        TV.toast.show('已设置片头');
      } else if (act === 'outro') {
        var rem = dur > cur ? Math.max(5, dur - cur) : 90;
        TV.store.setSkipConfig(homeItem.id, skip.introSec, rem);
        refreshSkipConfig();
        TV.toast.show('已设置片尾');
      } else {
        TV.store.setSkipConfig(homeItem.id, 0, 0);
        refreshSkipConfig();
        TV.toast.show('已取消跳过');
      }
      renderPanel();
    }
  }

  function stepSeek(direction, holdMs) {
    if (!videoEl) return;
    var dur = isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 0;
    var step = 10;
    if (holdMs >= 3000) step = 60;
    else if (holdMs >= 1000) step = 30;

    var base = previewSeekSec !== null ? previewSeekSec : (videoEl.currentTime || 0);
    var next = base + direction * step;
    if (dur > 0) next = TV.util.clamp(next, 0, dur);
    else next = Math.max(0, next);

    previewSeekSec = next;
    // Keep the seek bar focused so that key-repeat events of a held LEFT/RIGHT
    // keep seeking (and accelerating) instead of moving along the button row.
    if (osdFocusZone !== 'seekbar') {
      osdFocusZone = 'seekbar';
      updateOsdFocus();
    }
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    controlsVisible = true;
    updateOsdVisibility();
    paintProgress();

    var badge = layerEl && layerEl.querySelector('#player-scrub-badge');
    if (badge) {
      badge.innerHTML = TV.util.formatTime(next) + ' <span style="color:#6B6F78;font-weight:400;">/ ' + TV.util.formatTime(dur) + '</span>';
      badge.classList.remove('hidden');
    }
  }

  function commitSeek() {
    if (previewSeekSec === null || !videoEl) return;
    var target = previewSeekSec;
    previewSeekSec = null;
    try {
      videoEl.currentTime = target;
    } catch (e) {}
    var badge = layerEl && layerEl.querySelector('#player-scrub-badge');
    if (badge) badge.classList.add('hidden');
    resetHideTimer();
  }

  function togglePlayPause() {
    if (!videoEl) return;
    if (videoEl.paused) {
      videoEl.play();
    } else {
      videoEl.pause();
      saveProgressNow();
    }
    updateControlLabels();
    resetHideTimer();
  }

  function executeControl(idx) {
    var line = getActiveLine();
    if (idx === 0) {
      if (episodeIndex > 1) switchEpisode(episodeIndex - 1);
    } else if (idx === 1) {
      togglePlayPause();
    } else if (idx === 2) {
      if (line && episodeIndex < line.episodes.length) switchEpisode(episodeIndex + 1);
    } else if (idx === 3) {
      openPanel('episodes');
    } else if (idx === 4) {
      speedIdx = (speedIdx + 1) % SPEEDS.length;
      if (videoEl) videoEl.playbackRate = SPEEDS[speedIdx];
      updateControlLabels();
    } else if (idx === 5) {
      aspectIdx = (aspectIdx + 1) % ASPECTS.length;
      if (videoEl) {
        videoEl.className = 'player-video ' + ASPECTS[aspectIdx].cls;
      }
      updateControlLabels();
    } else if (idx === 6) {
      openPanel('skip');
    }
    resetHideTimer();
  }

  function executeErrorButton(idx) {
    if (idx === 0) loadCurrentStream(currentPosition());
    else exitPlayer();
  }

  function exitPlayer() {
    var lastEp = episodeIndex;
    saveProgressNow();
    TV.app.closePlayer(lastEp);
  }

  function onVisibilityChange() {
    if (document.hidden && mounted && videoEl && !videoEl.paused) {
      videoEl.pause();
      saveProgressNow();
    }
  }

  function mount(el, route) {
    layerEl = el;
    mounted = true;
    item = route.item;
    homeItem = route.item;
    lineId = route.lineId || (item.lines[0] ? item.lines[0].id : '');
    episodeIndex = route.episodeIndex || 1;
    controlsVisible = true;
    osdFocusZone = 'controls';
    ctrlIndex = 1;
    activePanel = 'none';
    errorVisible = false;
    speedIdx = 1;
    aspectIdx = 0;
    previewSeekSec = null;

    var startSec = Number(route.startSec) || 0;
    var skip = refreshSkipConfig();
    lastCurText = '';
    lastDurText = '';
    if (startSec === 0 && skip.introSec > 0) {
      startSec = skip.introSec;
    }

    layerEl.innerHTML =
      '<div class="player-root">' +
        '<div class="player-video-wrap"><video id="tv-video" class="player-video" playsinline webkit-playsinline></video></div>' +
        '<div id="player-buffering" class="player-center-badge hidden">正在加载...</div>' +
        '<div id="player-scrub-badge" class="player-center-badge tabular-nums hidden"></div>' +
        '<div id="player-nextup" class="player-nextup hidden">' +
          '<div>' +
            '<div id="player-nextup-title" style="font-size:24px;font-weight:700;color:#FFFFFF;"></div>' +
            '<div id="player-nextup-sec" style="margin-top:4px;font-size:20px;color:#A8ABB3;" class="tabular-nums"></div>' +
          '</div>' +
        '</div>' +
        '<div id="player-top-osd" class="player-top-osd">' +
          '<div style="display:flex;align-items:center;">' +
            '<button type="button" id="player-exit-btn" class="detail-back-btn">' + TV.ui.icon('back', 24) + '返回</button>' +
            '<div id="player-title" style="margin-left:28px;font-size:32px;font-weight:700;color:#FFFFFF;line-height:1.2;"></div>' +
          '</div>' +
        '</div>' +
        '<div id="player-bottom-osd" class="player-bottom-osd">' +
          '<div class="player-progress-row">' +
            '<span id="player-cur-time" class="player-time-text tabular-nums">00:00</span>' +
            '<div id="player-track" class="player-track-wrap">' +
              '<div id="player-buffered" class="player-track-buffered" style="width:0%"></div>' +
              '<div id="player-played" class="player-track-played" style="width:0%"></div>' +
              '<div id="player-thumb" class="player-track-thumb" style="left:0%"></div>' +
            '</div>' +
            '<span id="player-dur-time" class="player-time-text is-right tabular-nums">00:00</span>' +
          '</div>' +
          '<div id="player-controls" class="player-controls-row">' +
            '<button type="button" class="player-ctrl-btn" data-ctrl-idx="0">' + TV.ui.icon('prev', 20) + '上一集</button>' +
            '<button type="button" class="player-ctrl-btn" data-ctrl-idx="1">' + TV.ui.icon('pause', 20, true) + '暂停</button>' +
            '<button type="button" class="player-ctrl-btn" data-ctrl-idx="2">' + TV.ui.icon('next', 20) + '下一集</button>' +
            '<button type="button" class="player-ctrl-btn" data-ctrl-idx="3">' + TV.ui.icon('list', 20) + '选集</button>' +
            '<button type="button" class="player-ctrl-btn" data-ctrl-idx="4">' + TV.ui.icon('gauge', 20) + '倍速 1x</button>' +
            '<button type="button" class="player-ctrl-btn" data-ctrl-idx="5">' + TV.ui.icon('aspect', 20) + '画面 原始</button>' +
            '<button type="button" class="player-ctrl-btn" data-ctrl-idx="6">' + TV.ui.icon('scissors', 20) + '跳过片头片尾</button>' +
          '</div>' +
        '</div>' +
        '<div id="player-drawer" class="player-drawer hidden"></div>' +
        '<div id="player-error" class="player-error-overlay hidden">' +
          '<div class="player-error-card">' +
            '<h3 style="margin:0;font-size:34px;font-weight:700;color:#FFFFFF;">暂时无法播放</h3>' +
            '<p style="margin:14px 0 0 0;font-size:24px;color:#A8ABB3;">请稍后再试</p>' +
            '<div style="margin-top:36px;display:flex;align-items:center;justify-content:center;">' +
              '<button type="button" class="primary-btn" data-err-idx="0">重试</button>' +
              '<button type="button" class="secondary-btn" style="margin-left:18px;background-color:#262932;" data-err-idx="1">返回</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    layerEl.classList.remove('hidden');
    videoEl = layerEl.querySelector('#tv-video');
    ui = {
      curTime: layerEl.querySelector('#player-cur-time'),
      durTime: layerEl.querySelector('#player-dur-time'),
      played: layerEl.querySelector('#player-played'),
      buffered: layerEl.querySelector('#player-buffered'),
      thumb: layerEl.querySelector('#player-thumb'),
      nextup: layerEl.querySelector('#player-nextup'),
      nextupTitle: layerEl.querySelector('#player-nextup-title'),
      nextupSec: layerEl.querySelector('#player-nextup-sec'),
    };

    // Bind real video events
    videoEl.addEventListener('loadedmetadata', function () {
      if (startupTimer) { clearTimeout(startupTimer); startupTimer = null; }
      if (pendingSeekSec > 0 && isFinite(videoEl.duration) && pendingSeekSec < videoEl.duration - 5) {
        // hls.js already starts there (startPosition)
        if (Math.abs(videoEl.currentTime - pendingSeekSec) > 2) videoEl.currentTime = pendingSeekSec;
      }
      pendingSeekSec = 0;
      updateProgressUi();
    });
    videoEl.addEventListener('playing', function () {
      if (startupTimer) { clearTimeout(startupTimer); startupTimer = null; }
      setBuffering(false);
      updateControlLabels();
      resetHideTimer();
    });
    videoEl.addEventListener('waiting', function () {
      setBuffering(true);
    });
    videoEl.addEventListener('timeupdate', updateProgressUi);
    videoEl.addEventListener('progress', updateProgressUi);
    videoEl.addEventListener('ended', function () {
      saveProgressNow();
      var settings = TV.store.peekSettings();
      var line = getActiveLine();
      if (settings.autoPlayNext && line && episodeIndex < line.episodes.length) {
        switchEpisode(episodeIndex + 1);
      } else {
        controlsVisible = true;
        updateOsdVisibility();
        updateControlLabels();
      }
    });
    videoEl.addEventListener('error', function () {
      if (hls) return; // hls.js reports and recovers media errors itself
      failover();
    });

    // Mouse compatibility
    layerEl.querySelector('#player-exit-btn').onclick = exitPlayer;
    var ctrlBtns = layerEl.querySelectorAll('#player-controls [data-ctrl-idx]');
    for (var i = 0; i < ctrlBtns.length; i++) {
      (function (idx) {
        ctrlBtns[idx].onmouseenter = function () {
          osdFocusZone = 'controls';
          ctrlIndex = idx;
          updateOsdFocus();
        };
        ctrlBtns[idx].onclick = function () { executeControl(idx); };
      })(i);
    }
    var errBtns = layerEl.querySelectorAll('#player-error [data-err-idx]');
    for (var e = 0; e < errBtns.length; e++) {
      (function (idx) {
        errBtns[idx].onmouseenter = function () {
          errorFocusIndex = idx;
          updateErrorFocus();
        };
        errBtns[idx].onclick = function () { executeErrorButton(idx); };
      })(e);
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('webOSRelaunch', onVisibilityChange);

    saveTimer = setInterval(saveProgressNow, 10000);
    screenSaverTimer = setInterval(preventScreenSaver, 60000);
    resetStallWatch();
    watchdogTimer = setInterval(checkStall, 1000);

    updateOsdFocus();
    loadCurrentStream(startSec);
  }

  function unmount() {
    mounted = false;
    clearTimers();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('webOSRelaunch', onVisibilityChange);
    destroyHls();
    currentUrl = '';
    if (videoEl) {
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch (e) {}
      videoEl = null;
    }
    ui = {};
    if (layerEl) {
      layerEl.classList.add('hidden');
      layerEl.innerHTML = '';
    }
  }

  function handleKey(action, meta) {
    var holdMs = (meta && meta.holdMs) || 0;

    // 1. Error overlay traps focus
    if (errorVisible) {
      if (action === 'LEFT') {
        errorFocusIndex = Math.max(0, errorFocusIndex - 1);
        updateErrorFocus();
      } else if (action === 'RIGHT') {
        errorFocusIndex = Math.min(1, errorFocusIndex + 1);
        updateErrorFocus();
      } else if (action === 'OK') {
        executeErrorButton(errorFocusIndex);
      } else if (action === 'BACK') {
        exitPlayer();
      }
      return true;
    }

    // 2. Drawer panel traps focus
    if (activePanel !== 'none') {
      var drawer = layerEl && layerEl.querySelector('#player-drawer');
      var count = drawer ? drawer.querySelectorAll('[data-panel-idx]').length : 0;
      if (action === 'BACK') {
        closePanel();
      } else if (action === 'LEFT') {
        panelFocusIndex = Math.max(0, panelFocusIndex - 1);
        updatePanelFocus();
      } else if (action === 'RIGHT') {
        panelFocusIndex = Math.min(Math.max(0, count - 1), panelFocusIndex + 1);
        updatePanelFocus();
      } else if (action === 'OK') {
        activatePanelItem();
      }
      return true;
    }

    // Dedicated media keys
    if (action === 'PLAY') {
      if (videoEl && videoEl.paused) togglePlayPause();
      return true;
    }
    if (action === 'PAUSE') {
      if (videoEl && !videoEl.paused) togglePlayPause();
      return true;
    }
    if (action === 'STOP') {
      exitPlayer();
      return true;
    }
    if (action === 'RW') {
      stepSeek(-1, holdMs);
      commitSeek();
      return true;
    }
    if (action === 'FF') {
      stepSeek(1, holdMs);
      commitSeek();
      return true;
    }

    // Commit seek when releasing LEFT/RIGHT
    if (action === 'LEFT_UP' || action === 'RIGHT_UP') {
      if (previewSeekSec !== null) commitSeek();
      return true;
    }

    // 3. Controls hidden
    if (!controlsVisible) {
      if (action === 'OK') {
        togglePlayPause();
      } else if (action === 'LEFT') {
        stepSeek(-1, holdMs);
      } else if (action === 'RIGHT') {
        stepSeek(1, holdMs);
      } else if (action === 'UP') {
        osdFocusZone = 'controls';
        updateOsdFocus();
        resetHideTimer();
      } else if (action === 'DOWN') {
        openPanel('episodes');
      } else if (action === 'BACK') {
        exitPlayer();
      }
      return true;
    }

    // 4. Controls visible
    if (action === 'BACK') {
      controlsVisible = false;
      updateOsdVisibility();
      return true;
    }
    if (action === 'UP') {
      osdFocusZone = osdFocusZone === 'controls' ? 'seekbar' : 'controls';
      updateOsdFocus();
      resetHideTimer();
      return true;
    }
    if (action === 'DOWN') {
      osdFocusZone = osdFocusZone === 'seekbar' ? 'controls' : 'seekbar';
      updateOsdFocus();
      resetHideTimer();
      return true;
    }
    if (osdFocusZone === 'seekbar') {
      if (action === 'LEFT') stepSeek(-1, holdMs);
      else if (action === 'RIGHT') stepSeek(1, holdMs);
      else if (action === 'OK') togglePlayPause();
      return true;
    }

    // Control buttons row
    if (action === 'LEFT') {
      ctrlIndex = Math.max(0, ctrlIndex - 1);
      updateOsdFocus();
      resetHideTimer();
    } else if (action === 'RIGHT') {
      ctrlIndex = Math.min(6, ctrlIndex + 1);
      updateOsdFocus();
      resetHideTimer();
    } else if (action === 'OK') {
      executeControl(ctrlIndex);
    }
    return true;
  }

  TV.pages = TV.pages || {};
  TV.pages.player = {
    mount: mount,
    unmount: unmount,
    handleKey: handleKey,
  };
})(window);
