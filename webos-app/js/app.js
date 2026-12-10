(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var activeTab = 'home';
  var navFocused = false;
  var navFocusIdx = 1; // 'home'
  var navHoverTimer = null;
  var currentTabModule = null;

  function getOrderedTabs() {
    var settings = TV.store.peekSettings();
    var map = {};
    var i;
    for (i = 0; i < TV.store.NAV_TABS.length; i++) {
      map[TV.store.NAV_TABS[i].id] = TV.store.NAV_TABS[i];
    }
    var order = Array.isArray(settings.navOrder) && settings.navOrder.length === TV.store.NAV_TABS.length
      ? settings.navOrder
      : TV.store.NAV_TABS.map(function (t) { return t.id; });
    var result = [];
    for (i = 0; i < order.length; i++) {
      if (map[order[i]]) result.push(map[order[i]]);
    }
    return result.length > 0 ? result : TV.store.NAV_TABS;
  }

  function findTabIndex(tabId) {
    var tabs = getOrderedTabs();
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].id === tabId) return i;
    }
    return 1;
  }

  function renderTopNav() {
    var navEl = document.getElementById('top-nav');
    if (!navEl) return;
    var tabs = getOrderedTabs();
    var esc = TV.util.escapeHtml;

    var btnsHtml = '';
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      var isAct = activeTab === t.id;
      var isFoc = navFocused && navFocusIdx === i;
      btnsHtml +=
        '<button type="button" class="top-nav-btn' +
        (isAct ? ' is-active' : '') + (isFoc ? ' is-focused' : '') +
        '" data-focusable="true" data-zone="nav" data-index="' + i + '" data-tab="' + t.id + '">' +
          esc(t.label) +
          (isAct && !isFoc ? '<span class="top-nav-underline"></span>' : '') +
        '</button>';
    }

    navEl.className = 'top-nav' + (navFocused ? ' is-focused' : '');
    navEl.innerHTML =
      '<div class="top-nav-brand">webOS影视</div>' +
      '<div class="top-nav-tabs">' + btnsHtml + '</div>' +
      '<div id="top-nav-clock" class="top-nav-clock tabular-nums">' + TV.util.nowClock() + '</div>';

    var btns = navEl.querySelectorAll('[data-zone="nav"]');
    for (var j = 0; j < btns.length; j++) {
      (function (el, idx) {
        el.onmouseenter = function () {
          navFocused = true;
          navFocusIdx = idx;
          renderTopNav();
        };
        el.onclick = function () {
          switchTab(el.getAttribute('data-tab'));
        };
      })(btns[j], j);
    }
  }

  function focusTopNav() {
    navFocused = true;
    navFocusIdx = findTabIndex(activeTab);
    TV.focus.clearFocus();
    renderTopNav();
  }

  function enterTabContent() {
    navFocused = false;
    renderTopNav();
    if (currentTabModule && typeof currentTabModule.enterFromNav === 'function') {
      currentTabModule.enterFromNav();
    }
  }

  function mountTab(tabId, opts) {
    if (currentTabModule && typeof currentTabModule.unmount === 'function') {
      currentTabModule.unmount();
    }
    var stage = document.getElementById('page-stage');
    if (!stage) return;
    TV.util.resetImages();

    activeTab = tabId;
    navFocusIdx = findTabIndex(tabId);
    renderTopNav();

    var savedFocus = opts && opts.savedFocus ? opts.savedFocus : null;
    if (tabId === 'home') {
      currentTabModule = TV.pages.home;
      TV.pages.home.mount(stage, savedFocus);
    } else if (tabId === 'search') {
      currentTabModule = TV.pages.search;
      TV.pages.search.mount(stage, opts && opts.query ? opts.query : '');
    } else if (tabId === 'history') {
      currentTabModule = TV.pages.history;
      TV.pages.history.mount(stage, savedFocus);
    } else if (tabId === 'settings') {
      currentTabModule = TV.pages.settings;
      TV.pages.settings.mount(stage);
    } else {
      currentTabModule = TV.pages.channel;
      TV.pages.channel.mount(stage, tabId, savedFocus);
    }
  }

  function switchTab(tabId, opts) {
    navFocused = Boolean(opts && opts.keepNavFocus);
    TV.router.replaceTab(tabId);
    mountTab(tabId, opts);
    if (navFocused) {
      TV.focus.clearFocus();
      renderTopNav();
    }
  }

  function openDetailRoute(route) {
    var saved = currentTabModule && currentTabModule.getSavedFocus
      ? currentTabModule.getSavedFocus()
      : null;
    navFocused = false;
    TV.util.resetImages(); // the page underneath is hidden; let the detail page have the network
    TV.router.push({ type: 'detail', data: route }, saved);
    TV.pages.detail.mount(document.getElementById('detail-layer'), route);
  }

  /**
   * Open any MediaItem (either direct MacCMS item or a ranking-plugin list item needing match).
   */
  function openMedia(media) {
    if (!media) return;
    // Ranking items (and favorites saved from them) carry a list id, not a
    // MacCMS vod id: they open through the title match below
    var listId = media.extId || (/^(rank|douban):/.test(String(media.vodId || '')) ? String(media.vodId) : '');
    if (listId && (!media.extId || !media.rankId)) {
      media = Object.assign({}, media, { extId: listId });
      if (!media.rankId && /^rank:\d+$/.test(listId)) media.rankId = listId.slice(5);
    }
    if (!media.fromList && !listId && media.vodId) {
      openDetailRoute({
        vodId: media.vodId,
        sourceId: media.sourceId || '',
        preloadedItem: media.lines && media.lines.length > 0 ? media : null,
      });
      return;
    }

    // List item -> find the same title on the MacCMS source
    TV.toast.show('正在打开《' + media.title + '》');
    TV.match.matchListItem(media).then(
      function (res) {
        if (res.status === 'cached') {
          openDetailRoute({
            vodId: res.vodId,
            sourceId: res.sourceId,
          });
        } else if (res.status === 'auto' && res.item) {
          openDetailRoute({
            vodId: res.item.vodId,
            sourceId: res.item.sourceId,
            preloadedItem: res.item.lines && res.item.lines.length > 0 ? res.item : null,
          });
        } else if (res.status === 'picker' && res.candidates && res.candidates.length > 0 && !media.rankId) {
          // Several close matches and no plugin page to fall back on: let the user pick
          TV.dialog.showVersionPicker(media.title, res.candidates, function (chosen) {
            if (media.extId) {
              TV.store.setMatch(media.extId, {
                vodId: chosen.vodId,
                sourceId: chosen.sourceId,
                title: chosen.title,
              });
            }
            openDetailRoute({
              vodId: chosen.vodId,
              sourceId: chosen.sourceId,
              preloadedItem: chosen.lines && chosen.lines.length > 0 ? chosen : null,
            });
          });
        } else if (media.rankId && TV.rankingsOn()) {
          // Not (clearly) on the resource sites: play it from the plugin's own site
          TV.rankings.fetchDetail(media.rankId).then(function (detail) {
            if (!detail.lines.length) throw new Error('no episodes');
            openDetailRoute({ vodId: detail.vodId, sourceId: 'rank', preloadedItem: detail });
          }).catch(function () {
            TV.dialog.showNotFound(media.title, res.keyword || media.title, function (kw) {
              switchTab('search', { query: kw });
            });
          });
        } else {
          TV.dialog.showNotFound(media.title, res.keyword || media.title, function (kw) {
            switchTab('search', { query: kw });
          });
        }
      },
      function () {
        TV.toast.show('打开失败，请稍后再试');
      }
    );
  }

  function resumeFromHistory(record) {
    if (!record) return;
    TV.toast.show('正在打开《' + record.title + '》');
    TV.maccms.fetchDetail(record.vodId || record.mediaId, record.sourceId).then(
      function (detail) {
        openDetailRoute({
          vodId: detail.vodId,
          sourceId: detail.sourceId,
          preloadedItem: detail,
        });
        openPlayer(detail, record.episodeIndex || 1, record.lineId, record.positionSec || 0);
      },
      function () {
        TV.toast.show('打开失败，请稍后再试');
      }
    );
  }

  function openPlayer(item, episodeIndex, lineId, startSec) {
    var route = {
      type: 'player',
      item: item,
      episodeIndex: episodeIndex || 1,
      lineId: lineId || '',
      startSec: startSec || 0,
    };
    TV.router.push(route);
    TV.pages.player.mount(document.getElementById('player-layer'), route);
  }

  function closePlayer(lastEpIndex) {
    TV.pages.player.unmount();
    TV.router.pop();
    var top = TV.router.current();
    if (top && top.type === 'detail') {
      TV.pages.detail.refreshAfterPlayer(lastEpIndex);
    }
  }

  function goBack() {
    var cur = TV.router.current();
    if (!cur) return;
    if (cur.type === 'player') {
      closePlayer(1);
      return;
    }
    if (cur.type === 'detail') {
      TV.pages.detail.unmount();
      TV.router.pop();
      var prev = TV.router.current();
      if (prev && prev.type === 'tab') {
        navFocused = false;
        renderTopNav();
        // The tab page stayed mounted underneath the detail overlay: just restore
        // its focus and scroll instead of rebuilding it (keeps filters, loaded
        // pages and the search query).
        if (prev.tab === activeTab && currentTabModule && typeof currentTabModule.resume === 'function') {
          currentTabModule.resume(prev.savedFocus);
          TV.util.observeImages(document.getElementById('page-stage'));
        } else {
          mountTab(prev.tab, { savedFocus: prev.savedFocus });
        }
      }
    }
  }

  function handleGlobalKey(action, meta) {
    // 1. Focus-trapped modal dialog takes priority
    if (TV.dialog.isOpen()) {
      return TV.dialog.handleKey(action);
    }

    var route = TV.router.current();

    // 2. The player owns all keys
    if (route && route.type === 'player') {
      return TV.pages.player.handleKey(action, meta);
    }

    // 3. Global color shortcuts (Red = Search, Green = History)
    if (action === 'RED') {
      if (route && route.type === 'detail') TV.pages.detail.unmount();
      switchTab('search');
      return true;
    }
    if (action === 'GREEN') {
      if (route && route.type === 'detail') TV.pages.detail.unmount();
      switchTab('history');
      return true;
    }

    // 4. Detail page
    if (route && route.type === 'detail') {
      return TV.pages.detail.handleKey(action, meta);
    }

    // 5. Top Navigation bar focus
    if (navFocused) {
      var tabs = getOrderedTabs();
      if (action === 'LEFT') {
        if (navFocusIdx > 0) {
          navFocusIdx--;
          renderTopNav();
          scheduleNavAutoSwitch(tabs[navFocusIdx].id);
        } else {
          TV.focus.shake();
        }
        return true;
      }
      if (action === 'RIGHT') {
        if (navFocusIdx < tabs.length - 1) {
          navFocusIdx++;
          renderTopNav();
          scheduleNavAutoSwitch(tabs[navFocusIdx].id);
        }
        return true;
      }
      if (action === 'OK' || action === 'DOWN') {
        if (navHoverTimer) { clearTimeout(navHoverTimer); navHoverTimer = null; }
        var targetTab = tabs[navFocusIdx].id;
        if (targetTab !== activeTab) {
          switchTab(targetTab);
        } else {
          enterTabContent();
        }
        return true;
      }
      if (action === 'BACK') {
        TV.dialog.showExitConfirm();
        return true;
      }
      return true;
    }

    // 6. Active Tab page
    if (currentTabModule && typeof currentTabModule.handleKey === 'function') {
      return currentTabModule.handleKey(action, meta);
    }
    return false;
  }

  function scheduleNavAutoSwitch(tabId) {
    if (navHoverTimer) clearTimeout(navHoverTimer);
    navHoverTimer = setTimeout(function () {
      navHoverTimer = null;
      if (navFocused && tabId !== activeTab) {
        switchTab(tabId, { keepNavFocus: true });
      }
    }, 400);
  }

  function initPreviewScalingIfRequested() {
    if (String(global.location.search || '').indexOf('preview') === -1) return;
    document.body.classList.add('preview-mode');
    var canvas = document.getElementById('tv-canvas');
    function applyScale() {
      var s = Math.min(global.innerWidth / 1920, global.innerHeight / 1080);
      if (canvas) canvas.style.transform = 'scale(' + s + ')';
    }
    applyScale();
    global.addEventListener('resize', applyScale);
  }

  function boot() {
    initPreviewScalingIfRequested();
    TV.keys.init();
    TV.keys.addListener(handleGlobalKey);
    TV.perf.setEnabled(Boolean(TV.store.peekSettings().perfOverlay));

    // While a detail/player overlay covers the screen, hide what is underneath
    // (visibility keeps layout, so focus/scroll can be restored on return).
    var canvasEl = document.getElementById('tv-canvas');
    TV.router.onChange(function (top) {
      var type = top ? top.type : 'tab';
      if (!canvasEl) return;
      canvasEl.classList.toggle('is-covered', type !== 'tab');
      canvasEl.classList.toggle('is-playing', type === 'player');
    });

    // Update top-right clock every 15s
    setInterval(function () {
      var el = document.getElementById('top-nav-clock');
      if (el) el.textContent = TV.util.nowClock();
    }, 15000);

    // Preload MacCMS categories and lazy-load Pinyin dictionary after initial render
    setTimeout(function () {
      TV.maccms.fetchCategories();
      TV.ime.ensureDictLoaded();
    }, 600);

    switchTab('home');
  }

  TV.app = {
    switchTab: switchTab,
    focusTopNav: focusTopNav,
    openMedia: openMedia,
    resumeFromHistory: resumeFromHistory,
    openPlayer: openPlayer,
    closePlayer: closePlayer,
    goBack: goBack,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
