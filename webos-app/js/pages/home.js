(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var container = null;
  var rows = [];
  var heroSlides = [];
  var heroIndex = 0;
  var heroTimer = null;
  var activeZone = 'hero';
  var activeCol = 0;
  var scrollY = 0;
  var mounted = false;
  // Cached layout: row offsets and content height are measured once and
  // invalidated only when a row's content changes, so moving focus never
  // forces a synchronous layout.
  var rowTopCache = {};
  var contentHeight = -1;
  var scrolledZone = '';

  function isOnScreen() {
    var top = TV.router.current();
    return mounted && (!top || top.type === 'tab');
  }

  function invalidateLayout() {
    rowTopCache = {};
    contentHeight = -1;
    scrolledZone = '';
  }

  function stopHeroTimer() {
    if (heroTimer) {
      clearInterval(heroTimer);
      heroTimer = null;
    }
  }

  function startHeroTimer() {
    stopHeroTimer();
    if (!mounted || heroSlides.length <= 1) return;
    if (activeZone !== 'hero' && activeZone !== 'nav') return;
    heroTimer = setInterval(function () {
      if (!mounted || (activeZone !== 'hero' && activeZone !== 'nav')) {
        stopHeroTimer();
        return;
      }
      // Covered by detail/player: do not rebuild the banner or decode images
      if (!isOnScreen()) return;
      heroIndex = (heroIndex + 1) % heroSlides.length;
      updateHeroDom();
    }, 8000);
  }

  // Posters per row: a TV decodes every loaded poster (~440KB each in
  // memory), so rows stop at 20 and "查看更多" leads to the full list.
  var ROW_ITEMS = 20;

  function listRow(id, title, cat, fallbackTypeId) {
    return {
      id: id,
      title: title,
      kind: 'poster',
      targetTab: cat,
      rankCat: cat,
      fallbackTypeId: fallbackTypeId,
      items: [],
      loaded: false,
    };
  }

  function buildRowDefinitions() {
    var settings = TV.store.peekSettings();
    var history = TV.store.getHistory();
    var list = [];

    if (settings.homeRows.continueWatching && history.length > 0) {
      list.push({
        id: 'row-continue',
        title: '继续观看',
        kind: 'continue',
        items: history.slice(0, 24),
        loaded: true,
      });
    }
    if (settings.homeRows.hotTv) list.push(listRow('row-tv', '热播剧集', 'tv', 13));
    if (settings.homeRows.hotMovies) list.push(listRow('row-movies', '热播电影', 'movie', 6));
    if (settings.homeRows.hotVariety) list.push(listRow('row-variety', '热播综艺', 'variety', 25));
    if (settings.homeRows.hotAnime) list.push(listRow('row-anime', '热播动漫', 'anime', 30));
    if (settings.homeRows.recentUpdates) {
      list.push({
        id: 'row-recent',
        title: '最新更新',
        kind: 'poster',
        targetTab: 'movie',
        isRecent: true,
        items: [],
        loaded: false,
      });
    }
    return list;
  }

  function heroPic(slide) {
    return slide.pic ? TV.net.resolveImageUrl(slide.pic) : '';
  }

  /**
   * A banner poster that fails to load is hidden; a rankings plugin may offer
   * another picture of the same title (TV.rankings.posterFallback).
   */
  function watchHeroImages(heroEl, slide, pic) {
    var imgs = heroEl.querySelectorAll('.hero-bg-img, .hero-poster');
    // Both images show the same picture, so each address is handled once; the
    // plugin may offer a smaller copy first, then another site's poster.
    var handled = {};
    var tries = 0;
    function hideAll() {
      for (var i = 0; i < imgs.length; i++) imgs[i].style.display = 'none';
    }
    function onFail(e) {
      hideAll();
      var failed = (e && e.target && e.target.src) || pic;
      if (handled[failed] || tries >= 2) return;
      handled[failed] = true;
      tries++;
      var plugin = TV.rankings;
      if (!plugin || typeof plugin.posterFallback !== 'function') return;
      plugin.posterFallback(slide.title, failed).then(function (alt) {
        if (!alt || alt === failed || heroSlides[heroIndex] !== slide) return;
        for (var i = 0; i < imgs.length; i++) {
          imgs[i].style.display = '';
          imgs[i].src = alt;
        }
      }, function () {});
    }
    for (var i = 0; i < imgs.length; i++) imgs[i].onerror = onFail;
  }

  function setHeroSlides(items) {
    if (!mounted || heroSlides.length > 0 || !items || items.length === 0) return;
    heroSlides = items.slice(0, 7);
    heroIndex = 0;
    updateHeroDom();
    startHeroTimer();
  }

  /** Banner: a rankings plugin's carousel when one is installed; otherwise the first loaded row fills it. */
  var heroFromRows = false;

  function loadHero() {
    heroFromRows = !TV.rankingsOn() || typeof TV.rankings.fetchFeatured !== 'function';
    if (heroFromRows) return;
    TV.rankings.fetchFeatured().then(function (res) {
      if (res.items && res.items.length) setHeroSlides(res.items);
      else useRowsForHero();
    }, useRowsForHero);
  }

  function useRowsForHero() {
    heroFromRows = true;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].kind === 'poster' && rows[i].items.length > 0) {
        setHeroSlides(rows[i].items);
        return;
      }
    }
  }

  // Landscape covers are ~2074x690 JPEGs: ~5.7MB each once decoded, so at
  // most two are alive (the one on screen and the one fading in), and the
  // next one is decoded off the main thread before it is shown.
  var coverToken = 0;

  function setWideMode(heroEl, wide) {
    var has = heroEl.className.indexOf('hero-banner--wide') >= 0;
    if (has === wide) return;
    if (wide) heroEl.className += ' hero-banner--wide';
    else heroEl.className = heroEl.className.replace(/\s*hero-banner--wide/g, '');
    heroEl.innerHTML = '';
    invalidateLayout(); // banner height changed: rows below moved
  }

  function showCover(stage, url) {
    var last = stage.lastChild;
    if (last && last.getAttribute('data-url') === url) return;
    var token = ++coverToken;
    var img = new Image();
    img.className = 'hero-wide-img';
    img.alt = '';
    img.setAttribute('data-url', url);
    img.src = url;
    var reveal = function () {
      if (token !== coverToken || !mounted || !stage.parentNode) return;
      stage.appendChild(img);
      // next frame: start the cross-fade, then drop the older covers
      requestAnimationFrame(function () {
        img.className += ' is-shown';
        setTimeout(function () {
          while (stage.firstChild && stage.firstChild !== img) stage.removeChild(stage.firstChild);
        }, 450);
      });
    };
    if (typeof img.decode === 'function') img.decode().then(reveal, function () {});
    else img.onload = reveal;
  }

  function renderWideHero(heroEl, slide) {
    var esc = TV.util.escapeHtml;
    setWideMode(heroEl, true);
    if (!heroEl.querySelector('.hero-wide-stage')) {
      heroEl.innerHTML =
        '<div class="hero-wide-stage"></div>' +
        '<div class="hero-wide-shade"></div>' +
        '<ul class="hero-wide-list"></ul>';
    }
    var html = '';
    for (var i = 0; i < heroSlides.length; i++) {
      var s = heroSlides[i];
      var on = i === heroIndex;
      html += '<li class="hero-wide-item' + (on ? ' is-active' : '') + '" data-hero-dot="' + i + '">' +
        '<div class="hero-wide-title">' + esc(s.title) + '</div>' +
        (on && s.caption ? '<div class="hero-wide-caption">' + esc(s.caption) + '</div>' : '') +
        '</li>';
    }
    var list = heroEl.querySelector('.hero-wide-list');
    list.innerHTML = html;
    var items = list.querySelectorAll('[data-hero-dot]');
    for (var d = 0; d < items.length; d++) {
      (function (idx) {
        items[idx].onclick = function (e) {
          e.stopPropagation();
          heroIndex = idx;
          updateHeroDom();
        };
      })(d);
    }
    showCover(heroEl.querySelector('.hero-wide-stage'), TV.net.resolveImageUrl(slide.cover));
    // Warm the HTTP cache for the next slide (not decoded until shown)
    var next = heroSlides[(heroIndex + 1) % heroSlides.length];
    if (next && next.cover && next !== slide) {
      var pre = new Image();
      pre.src = TV.net.resolveImageUrl(next.cover);
    }
  }

  function updateHeroDom() {
    if (!container) return;
    var heroEl = container.querySelector('#home-hero');
    if (!heroEl) return;
    var slide = heroSlides[heroIndex];
    var esc = TV.util.escapeHtml;

    if (slide && slide.cover) {
      renderWideHero(heroEl, slide);
      return;
    }
    if (slide) setWideMode(heroEl, false);

    if (!slide) {
      heroEl.innerHTML =
        '';
      return;
    }

    var pic = heroPic(slide);
    var dotsHtml = '';
    for (var i = 0; i < heroSlides.length; i++) {
      dotsHtml += '<button type="button" class="hero-dot-btn' + (i === heroIndex ? ' is-active' : '') + '" data-hero-dot="' + i + '"></button>';
    }

    var metaHtml = [slide.year, slide.remarks].filter(Boolean).map(function (t) {
      return '<span>' + esc(t) + '</span>';
    }).join('<span class="hero-dot">·</span>');

    heroEl.innerHTML =
      // Posters are only ~270px wide: a faint stretched copy gives the banner
      // its colour, the sharp copy is shown at (near) native size on the right.
      (pic ? '<img class="hero-bg-img" src="' + esc(pic) + '" alt="">' : '') +
      '<div class="hero-scrim"></div>' +
      (pic ? '<img class="hero-poster" src="' + esc(pic) + '" alt="">' : '') +
      '<div class="hero-content">' +
        '<div class="hero-meta-row">' + metaHtml + '</div>' +
        '<h1 class="hero-title">' + esc(slide.title) + '</h1>' +
        (slide.synopsis ? '<p class="hero-tagline">' + esc(slide.synopsis.slice(0, 56)) + '</p>' : '') +
        '<div class="hero-actions">' +
          '<span class="hero-cta-btn">' + TV.ui.icon('play', 22, true) + '立即播放</span>' +
        '</div>' +
      '</div>' +
      '<div class="hero-indicators">' + dotsHtml + '</div>';

    watchHeroImages(heroEl, slide, pic);

    var dots = heroEl.querySelectorAll('[data-hero-dot]');
    for (var d = 0; d < dots.length; d++) {
      (function (idx) {
        dots[idx].onclick = function (e) {
          e.stopPropagation();
          heroIndex = idx;
          updateHeroDom();
        };
      })(d);
    }
  }

  function renderRowContent(row) {
    if (!container) return;
    invalidateLayout();
    var sec = container.querySelector('[data-row-id="' + row.id + '"]');
    if (!sec) return;

    var track = sec.querySelector('.home-row-track');
    if (!track) return;

    if (!row.loaded) {
      track.innerHTML =
        '<div style="display:flex;">' +
        TV.ui.renderSkeletonCardsHtml(7).replace(/class="skeleton-card"/g, 'class="skeleton-card home-row-item"') +
        '</div>';
      return;
    }

    if (row.error && row.items.length === 0) {
      track.innerHTML =
        '<div class="state-box" style="height:260px;width:1760px;">' +
          TV.maccms.failureHtml() +
          '<button type="button" class="primary-btn" style="margin-top:20px;" data-focusable="true" data-zone="' + row.id + '" data-index="0" data-retry-row="' + row.id + '">重试</button>' +
        '</div>';
      bindRowEvents(sec, row);
      if (activeZone === row.id) focusZone(row.id, 0);
      return;
    }

    var html = '';
    for (var i = 0; i < row.items.length; i++) {
      var cardHtml = row.kind === 'continue'
        ? TV.ui.renderContinueCardHtml(row.items[i], row.id, i)
        : TV.ui.renderPosterCardHtml(row.items[i], row.id, i);
      html += '<div class="home-row-item">' + cardHtml + '</div>';
    }
    if (row.targetTab) {
      html += '<div class="home-row-item">' + TV.ui.renderViewMoreCardHtml(row.title, row.id, row.items.length) + '</div>';
    }
    track.innerHTML = html;
    TV.util.observeImages(track);
    bindRowEvents(sec, row);

    if (activeZone === row.id) {
      var maxIdx = Math.max(0, row.items.length + (row.targetTab ? 1 : 0) - 1);
      focusZone(row.id, TV.util.clamp(activeCol, 0, maxIdx));
    } else if (activeZone !== 'hero') {
      // Rows above may have changed height: re-apply the vertical offset once
      updateVerticalScroll(activeZone);
    }
  }

  function bindRowEvents(sec, row) {
    var retryBtn = sec.querySelector('[data-retry-row]');
    if (retryBtn) {
      retryBtn.onclick = function () { loadRowData(row); };
      return;
    }
    var cards = sec.querySelectorAll('[data-focusable="true"]');
    for (var i = 0; i < cards.length; i++) {
      (function (el, idx) {
        el.onmouseenter = function () {
          focusZone(row.id, idx);
        };
        el.onclick = function () {
          activateRowItem(row, idx);
        };
      })(cards[i], i);
    }
  }

  function loadRowData(row) {
    if (row.kind === 'continue') {
      row.items = TV.store.getHistory().slice(0, 24);
      row.loaded = true;
      renderRowContent(row);
      return;
    }

    row.loaded = false;
    row.error = '';
    renderRowContent(row);

    var promise;
    var fromResource = function () {
      return TV.maccms.fetchListByType(row.fallbackTypeId, 1).then(function (res) {
        return { items: res.items.slice(0, ROW_ITEMS) };
      });
    };
    if (row.isRecent) {
      promise = TV.maccms.fetchRecentUpdates(ROW_ITEMS, 1).then(function (res) {
        return { items: res.items.slice(0, ROW_ITEMS) };
      });
    } else if (TV.rankingsOn()) {
      promise = TV.rankings.fetchList({ cat: row.rankCat, sort: 'hits_week' }).then(
        function (res) {
          if (!res.items || res.items.length === 0) throw new Error('榜单为空');
          return { items: res.items.slice(0, ROW_ITEMS) };
        },
        function () {
          // Site down or changed: the resource site's own newest list
          return fromResource();
        }
      );
    } else {
      promise = fromResource();
    }

    promise.then(
      function (res) {
        if (!mounted) return;
        row.items = res.items || [];
        row.loaded = true;
        renderRowContent(row);

        // No banner from a rankings plugin (yet): use the first poster row that arrives
        if (row.kind === 'poster' && heroFromRows) setHeroSlides(row.items);
      },
      function (err) {
        if (!mounted) return;
        row.loaded = true;
        row.error = 'failed';
        renderRowContent(row);
      }
    );
  }

  function updateRowHorizontalOffset(row, col) {
    if (!container) return;
    var sec = container.querySelector('[data-row-id="' + row.id + '"]');
    if (!sec) return;
    var track = sec.querySelector('.home-row-track');
    if (!track) return;

    var step = row.kind === 'continue' ? 384 : 244;
    var visibleSlots = row.kind === 'continue' ? 4 : 7;
    var total = row.items.length + (row.targetTab ? 1 : 0);
    var maxShift = Math.max(0, total - visibleSlots);
    var anchor = row.kind === 'continue' ? 1 : 2;
    var shift = Math.min(maxShift, Math.max(0, col - anchor));
    track.style.transform = 'translateX(' + (-shift * step) + 'px)';
  }

  function updateVerticalScroll(zone) {
    if (!container) return;
    var scroller = container.querySelector('.scroll-content');
    if (!scroller) return;

    if (zone === scrolledZone) return; // horizontal move inside the same row
    scrolledZone = zone;
    if (zone === 'hero' || zone === 'nav') {
      scrollY = 0;
      scroller.style.transform = 'translateY(0px)';
      return;
    }
    if (rowTopCache[zone] === undefined) {
      var sec = container.querySelector('[data-row-id="' + zone + '"]');
      if (!sec) return;
      rowTopCache[zone] = sec.offsetTop;
    }
    if (contentHeight < 0) contentHeight = scroller.scrollHeight;
    var maxScroll = Math.max(0, contentHeight - 980);
    scrollY = TV.util.clamp(rowTopCache[zone] - 40, 0, maxScroll);
    scroller.style.transform = 'translateY(' + (-scrollY) + 'px)';
  }

  function focusZone(zone, col) {
    if (!container) return;
    activeZone = zone;
    if (zone === 'hero') {
      activeCol = heroIndex;
      var heroEl = container.querySelector('#home-hero');
      TV.focus.setFocus(heroEl, 'hero', heroIndex);
      updateVerticalScroll('hero');
      startHeroTimer();
      return;
    }
    stopHeroTimer();

    var row = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === zone) {
        row = rows[i];
        break;
      }
    }
    if (!row) return;

    var items = TV.focus.getZoneItems(container, zone);
    if (items.length === 0) return;
    var safeCol = TV.util.clamp(col || 0, 0, items.length - 1);
    activeCol = safeCol;
    TV.focus.setFocus(items[safeCol], zone, safeCol);
    TV.focus.setZoneMemory(zone, safeCol);
    updateRowHorizontalOffset(row, safeCol);
    updateVerticalScroll(zone);
  }

  function activateRowItem(row, col) {
    if (row.error && row.items.length === 0) {
      loadRowData(row);
      return;
    }
    if (row.targetTab && col === row.items.length) {
      TV.app.switchTab(row.targetTab);
      return;
    }
    var item = row.items[col];
    if (!item) return;
    if (row.kind === 'continue') {
      TV.app.resumeFromHistory(item);
    } else {
      TV.app.openMedia(item);
    }
  }

  function mount(stageEl, savedFocus) {
    container = stageEl;
    mounted = true;
    heroSlides = [];
    heroIndex = 0;
    scrollY = 0;
    invalidateLayout();
    rows = buildRowDefinitions();

    var rowsHtml = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      rowsHtml +=
        '<section class="home-row" data-row-id="' + r.id + '">' +
          '<div class="home-row-head">' +
            '<div class="home-row-title-group">' +
              '<h2 class="home-row-title">' + TV.util.escapeHtml(r.title) + '</h2>' +
            '</div>' +
          '</div>' +
          '<div class="home-row-track-wrap"><div class="home-row-track"></div></div>' +
        '</section>';
    }

    container.innerHTML =
      '<div class="scroll-viewport">' +
        '<div class="scroll-content">' +
          '<section id="home-hero" class="hero-banner' + (TV.rankingsOn() && TV.rankings.wideHero ? ' hero-banner--wide' : '') + '" role="button" tabindex="-1" data-focusable="true" data-zone="hero" data-index="0"></section>' +
          '<div class="home-rows">' + rowsHtml + '</div>' +
        '</div>' +
      '</div>';

    var heroEl = container.querySelector('#home-hero');
    heroEl.onmouseenter = function () { focusZone('hero', heroIndex); };
    heroEl.onclick = function () {
      if (heroSlides[heroIndex]) TV.app.openMedia(heroSlides[heroIndex]);
    };

    updateHeroDom();
    loadHero();
    for (var j = 0; j < rows.length; j++) {
      loadRowData(rows[j]);
    }

    if (savedFocus && savedFocus.zone && savedFocus.zone !== 'nav') {
      focusZone(savedFocus.zone, savedFocus.index || 0);
    } else {
      focusZone('hero', 0);
    }
  }

  function unmount() {
    mounted = false;
    stopHeroTimer();
  }

  function handleKey(action) {
    if (action === 'BACK') {
      TV.app.focusTopNav();
      return true;
    }

    if (activeZone === 'hero') {
      if (action === 'LEFT') {
        if (heroSlides.length > 1) {
          heroIndex = (heroIndex - 1 + heroSlides.length) % heroSlides.length;
          updateHeroDom();
          startHeroTimer();
        }
        return true;
      }
      if (action === 'RIGHT') {
        if (heroSlides.length > 1) {
          heroIndex = (heroIndex + 1) % heroSlides.length;
          updateHeroDom();
          startHeroTimer();
        }
        return true;
      }
      if (action === 'UP') {
        TV.app.focusTopNav();
        return true;
      }
      if (action === 'DOWN' && rows.length > 0) {
        var firstRow = rows[0];
        focusZone(firstRow.id, TV.focus.getZoneMemory(firstRow.id, 0));
        return true;
      }
      if (action === 'OK') {
        if (heroSlides[heroIndex]) TV.app.openMedia(heroSlides[heroIndex]);
        return true;
      }
      return false;
    }

    // Inside one of the poster rows
    var rIdx = -1;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === activeZone) {
        rIdx = i;
        break;
      }
    }
    if (rIdx < 0) return false;
    var row = rows[rIdx];
    var items = TV.focus.getZoneItems(container, row.id);
    var maxCol = Math.max(0, items.length - 1);

    if (action === 'LEFT') {
      if (activeCol > 0) {
        focusZone(row.id, activeCol - 1);
      } else {
        TV.focus.shake();
      }
      return true;
    }
    if (action === 'RIGHT') {
      if (activeCol < maxCol) {
        focusZone(row.id, activeCol + 1);
      } else {
        TV.focus.shake();
      }
      return true;
    }
    if (action === 'UP') {
      if (rIdx === 0) {
        focusZone('hero', heroIndex);
      } else {
        var prev = rows[rIdx - 1];
        var savedPrev = TV.focus.getZoneMemory(prev.id, activeCol);
        focusZone(prev.id, savedPrev);
      }
      return true;
    }
    if (action === 'DOWN') {
      if (rIdx < rows.length - 1) {
        var next = rows[rIdx + 1];
        var savedNext = TV.focus.getZoneMemory(next.id, activeCol);
        focusZone(next.id, savedNext);
      }
      return true;
    }
    if (action === 'OK') {
      activateRowItem(row, activeCol);
      return true;
    }
    if (action === 'OK_LONG' || action === 'YELLOW') {
      var item = row.items[activeCol];
      if (!item) return true;
      if (row.kind === 'continue') {
        TV.dialog.showHistoryActions(item, function () {
          loadRowData(row);
        });
      } else {
        TV.dialog.showCardActions(item, function (m) { TV.app.openMedia(m); });
      }
      return true;
    }
    return false;
  }

  /**
   * Back from the detail page: the home page stayed mounted underneath, so only
   * refresh the local "continue watching" row and restore focus.
   */
  function resume(savedFocus) {
    if (!mounted || !container) return;
    var settings = TV.store.peekSettings();
    var hasHistory = TV.store.getHistory().length > 0;
    var contRow = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].kind === 'continue') contRow = rows[i];
    }
    var wantCont = Boolean(settings.homeRows.continueWatching && hasHistory);
    if (wantCont !== Boolean(contRow)) {
      // Row set changed (first/last history record): rebuild once
      mount(container, savedFocus);
      return;
    }
    if (contRow) loadRowData(contRow);
    invalidateLayout();
    if (savedFocus && savedFocus.zone && savedFocus.zone !== 'nav') {
      focusZone(savedFocus.zone, savedFocus.index || 0);
    } else {
      focusZone(activeZone, activeCol);
    }
  }

  function getSavedFocus() {
    return { zone: activeZone, index: activeCol };
  }

  TV.pages = TV.pages || {};
  TV.pages.home = {
    mount: mount,
    unmount: unmount,
    handleKey: handleKey,
    enterFromNav: function () { focusZone('hero', heroIndex); },
    getSavedFocus: getSavedFocus,
    resume: resume,
  };
})(window);
