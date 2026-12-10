(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  // 'resource': the MacCMS source's own sub-category lists (newest first);
  // always used without a rankings plugin, and for 短剧 / 体育
  var RESOURCE_RANK = 'resource';

  var container = null;
  var category = 'movie';
  var rank = 'hits_week';  // a TV.rankings sort, or RESOURCE_RANK
  var rankSub = 0;         // plugin sub-type id (0 = the whole category)
  var genre = '全部';
  var year = '全部';
  var subcats = [];
  var selectedSubcatId = 0;

  var items = [];
  var page = 1;
  var hasMore = true;
  var loading = false;
  var errorMsg = '';

  var activeZone = 'filter-0';
  var activeIndex = 0;
  var mounted = false;
  var reqToken = 0;
  var debouncedReload = null;
  var vgrid = null;        // virtual grid (only rows near focus are in the DOM)
  var gridOffsetTop = 0;   // grid offset inside .scroll-content, measured once per grid

  function isResourceOnly() {
    return category === 'short' || category === 'sports';
  }

  function rankType() {
    return TV.rankings.TYPES[category] || null;
  }

  function useMacCmsMode() {
    return isResourceOnly() || rank === RESOURCE_RANK || !TV.rankingsOn() || !rankType();
  }

  function resetFilters() {
    rankSub = 0;
    genre = '全部';
    year = '全部';
  }

  function chipOptions(list) {
    return list.map(function (v) { return { value: v, label: v }; });
  }

  function getFilterRows() {
    if (useMacCmsMode()) {
      return [
        {
          zone: 'filter-0',
          label: '分类',
          options: subcats.map(function (c) { return { value: String(c.id), label: c.name }; }),
          value: String(selectedSubcatId),
          onSelect: function (val) {
            selectedSubcatId = Number(val);
            renderFilters();
            scheduleReload();
          },
        },
      ];
    }

    var rows = [
      {
        zone: 'filter-0',
        label: '榜单',
        options: TV.rankings.SORTS.map(function (o) { return { value: o.value, label: o.label }; }),
        value: rank,
        onSelect: function (val) {
          rank = val;
          resetFilters();
          renderFilters();
          scheduleReload();
        },
      },
    ];

    var type = rankType();
    var extra = [
      {
        label: '分类',
        options: type.subs.map(function (sub, i) { return { value: String(i === 0 ? 0 : sub[0]), label: sub[1] }; }),
        value: String(rankSub),
        set: function (val) { rankSub = Number(val); },
      },
    ];
    var genres = TV.rankings.GENRES[category] || [];
    if (genres.length > 1) {
      extra.push({ label: '类型', options: chipOptions(genres), value: genre, set: function (val) { genre = val; } });
    }
    var years = TV.rankings.YEARS || [];
    if (years.length > 1) {
      extra.push({ label: '年份', options: chipOptions(years), value: year, set: function (val) { year = val; } });
    }
    extra.forEach(function (f, i) {
      rows.push({
        zone: 'filter-' + (i + 1),
        label: f.label,
        options: f.options,
        value: f.value,
        onSelect: function (val) {
          f.set(val);
          renderFilters();
          scheduleReload();
        },
      });
    });
    return rows;
  }

  function renderFilters() {
    if (!container) return;
    var panel = container.querySelector('#channel-filters');
    if (!panel) return;
    var fRows = getFilterRows();
    var esc = TV.util.escapeHtml;
    var html = '';

    for (var i = 0; i < fRows.length; i++) {
      var r = fRows[i];
      var optsHtml = '';
      for (var j = 0; j < r.options.length; j++) {
        var o = r.options[j];
        var sel = String(r.value) === String(o.value);
        optsHtml +=
          '<button type="button" class="filter-chip' + (sel ? ' is-selected' : '') +
          '" data-focusable="true" data-zone="' + r.zone + '" data-index="' + j + '" data-val="' + esc(o.value) + '">' +
          esc(o.label) +
          '</button>';
      }
      html +=
        '<div class="filter-row">' +
          '<div class="filter-label">' + esc(r.label) + '</div>' +
          '<div class="filter-options">' + optsHtml + '</div>' +
        '</div>';
    }
    panel.innerHTML = html;

    // Mouse compatibility
    for (var rIdx = 0; rIdx < fRows.length; rIdx++) {
      (function (rowDef) {
        var btns = panel.querySelectorAll('[data-zone="' + rowDef.zone + '"]');
        for (var b = 0; b < btns.length; b++) {
          (function (el, idx) {
            el.onmouseenter = function () { focusZone(rowDef.zone, idx); };
            el.onclick = function () {
              rowDef.onSelect(el.getAttribute('data-val'));
              focusZone(rowDef.zone, idx);
            };
          })(btns[b], b);
        }
      })(fRows[rIdx]);
    }
  }

  function renderGrid() {
    if (!container) return;
    var wrap = container.querySelector('#channel-grid-wrap');
    if (!wrap) return;

    if (items.length === 0) vgrid = null;

    if (loading && items.length === 0) {
      wrap.innerHTML = '<div class="channel-grid-7">' + TV.ui.renderSkeletonCardsHtml(14) + '</div>';
      return;
    }

    if (errorMsg && items.length === 0) {
      wrap.innerHTML =
        '<div class="state-box">' +
          TV.maccms.failureHtml() +
          '<button type="button" class="primary-btn" style="margin-top:28px;" data-focusable="true" data-zone="grid" data-index="0" data-action="retry">重试</button>' +
        '</div>';
      var retryBtn = wrap.querySelector('[data-action="retry"]');
      if (retryBtn) retryBtn.onclick = function () { loadPage(1); };
      if (activeZone === 'grid') focusZone('grid', 0);
      return;
    }

    if (!loading && items.length === 0) {
      wrap.innerHTML =
        '<div class="state-box">' +
          '<p class="state-title">没有符合条件的影片</p>' +
          '<button type="button" class="primary-btn" style="margin-top:28px;" data-focusable="true" data-zone="grid" data-index="0" data-action="reset">重置筛选</button>' +
        '</div>';
      var resetBtn = wrap.querySelector('[data-action="reset"]');
      if (resetBtn) {
        resetBtn.onclick = function () {
          resetFilters();
          renderFilters();
          loadPage(1);
        };
      }
      if (activeZone === 'grid') focusZone('grid', 0);
      return;
    }

    if (!vgrid || !wrap.querySelector('.channel-grid-7')) {
      vgrid = new TV.ui.VirtualGrid({
        host: wrap,
        cols: 7,
        rowGap: 36,
        gridClass: 'channel-grid-7',
        footerHtml: '<div class="load-status-bar"></div>',
        renderItem: function (i) { return TV.ui.renderPosterCardHtml(items[i], 'grid', i); },
      });
      vgrid.reset(items.length, activeZone === 'grid' ? activeIndex : 0);
      TV.ui.delegate(wrap, 'grid', function (idx) {
        if (idx !== activeIndex || activeZone !== 'grid') focusZone('grid', idx);
      }, function (idx) {
        if (items[idx]) TV.app.openMedia(items[idx]);
      });
      var scroller = container.querySelector('.scroll-content');
      gridOffsetTop = scroller ? TV.ui.offsetWithin(vgrid.gridEl, scroller) : 0;
    } else {
      vgrid.setCount(items.length);
    }
    var bar = wrap.querySelector('.load-status-bar');
    if (bar) bar.textContent = loading ? '正在加载...' : '';

    if (activeZone === 'grid') {
      focusZone('grid', TV.util.clamp(activeIndex, 0, Math.max(0, items.length - 1)));
    }
  }

  function loadPage(targetPage) {
    if (loading && targetPage > 1) return;
    var myToken = ++reqToken;
    loading = true;
    errorMsg = '';
    if (targetPage === 1) {
      items = [];
      page = 1;
      hasMore = true;
      renderGrid();
    } else {
      var bar = container && container.querySelector('.load-status-bar');
      if (bar) bar.textContent = '正在加载...';
    }

    var promise;
    if (useMacCmsMode()) {
      var tid = selectedSubcatId || (subcats[0] ? subcats[0].id : 6);
      promise = TV.maccms.fetchListByType(tid, targetPage).then(function (res) {
        return {
          list: res.items || [],
          more: res.page < res.pagecount,
        };
      });
    } else {
      promise = TV.rankings.fetchList({
        cat: category,
        sort: rank,
        sub: rankSub,
        genre: genre,
        year: year,
        page: targetPage,
      }).then(
        function (res) {
          return { list: res.items || [], more: res.page < res.pagecount };
        },
        function (err) {
          // Plugin unreachable on the first page: fall back to the resource site
          if (targetPage === 1) {
            rank = RESOURCE_RANK;
            renderFilters();
            var fallbackTid = selectedSubcatId || (subcats[0] ? subcats[0].id : 6);
            return TV.maccms.fetchListByType(fallbackTid, 1).then(function (res) {
              return { list: res.items || [], more: res.page < res.pagecount };
            });
          }
          throw err;
        }
      );
    }

    promise.then(
      function (res) {
        if (!mounted || myToken !== reqToken) return;
        loading = false;
        page = targetPage;
        hasMore = Boolean(res.more);
        items = targetPage === 1 ? res.list : items.concat(res.list);
        renderGrid();
      },
      function (err) {
        if (!mounted || myToken !== reqToken) return;
        loading = false;
        errorMsg = err && err.message ? err.message : '网络请求失败';
        renderGrid();
      }
    );
  }

  function scheduleReload() {
    if (!debouncedReload) {
      debouncedReload = TV.util.debounce(function () {
        loadPage(1);
      }, 300);
    }
    debouncedReload();
  }

  function updateScrollForElement(el) {
    if (!container || !el) return;
    var scroller = container.querySelector('.scroll-content');
    if (!scroller) return;
    if (activeZone.indexOf('filter-') === 0) {
      scroller.style.transform = 'translateY(0px)';
      return;
    }
    var rectTop = el.offsetTop;
    var parent = el.offsetParent;
    while (parent && parent !== scroller) {
      rectTop += parent.offsetTop;
      parent = parent.offsetParent;
    }
    var maxScroll = Math.max(0, scroller.scrollHeight - 980);
    var targetY = TV.util.clamp(rectTop - 180, 0, maxScroll);
    scroller.style.transform = 'translateY(' + (-targetY) + 'px)';
  }

  function focusGridCard(idx) {
    var safe = TV.util.clamp(idx || 0, 0, items.length - 1);
    vgrid.ensureVisible(safe);
    var el = vgrid.getEl(safe);
    if (!el) return;
    activeZone = 'grid';
    activeIndex = safe;
    TV.focus.setFocus(el, 'grid', safe);
    var scroller = container.querySelector('.scroll-content');
    if (scroller) {
      // Pure arithmetic: no layout reads while moving focus
      var maxScroll = Math.max(0, gridOffsetTop + vgrid.totalHeight() + 140 - 980);
      var targetY = TV.util.clamp(gridOffsetTop + vgrid.rowTop(safe) - 180, 0, maxScroll);
      scroller.style.transform = 'translateY(' + (-targetY) + 'px)';
    }
    if (hasMore && !loading && safe >= items.length - 14) {
      loadPage(page + 1);
    }
  }

  function focusZone(zone, idx) {
    if (!container) return;
    if (zone === 'grid' && vgrid && items.length > 0) {
      focusGridCard(idx);
      return;
    }
    var els = TV.focus.getZoneItems(container, zone);
    if (els.length === 0) return;
    var safeIdx = TV.util.clamp(idx || 0, 0, els.length - 1);
    activeZone = zone;
    activeIndex = safeIdx;
    TV.focus.setFocus(els[safeIdx], zone, safeIdx);
    updateScrollForElement(els[safeIdx]);

    // Auto load next page when near bottom of grid
    if (zone === 'grid' && hasMore && !loading && items.length > 0 && safeIdx >= items.length - 14) {
      loadPage(page + 1);
    }
  }

  function mount(stageEl, tabId, savedFocus) {
    container = stageEl;
    mounted = true;
    category = tabId;
    rank = 'hits_week';
    resetFilters();
    items = [];
    page = 1;
    hasMore = true;
    errorMsg = '';
    vgrid = null;
    activeZone = 'filter-0';
    activeIndex = 0;

    container.innerHTML =
      '<div class="scroll-viewport">' +
        '<div class="scroll-content">' +
          '<div id="channel-filters" class="filter-panel"></div>' +
          '<div id="channel-grid-wrap"></div>' +
        '</div>' +
      '</div>';

    TV.maccms.fetchCategories().then(function (allClasses) {
      if (!mounted) return;
      subcats = TV.maccms.getSubCategoriesForChannel(category, allClasses);
      selectedSubcatId = subcats[0] ? subcats[0].id : 6;
      renderFilters();
      focusZone('filter-0', 0);
      if (savedFocus && savedFocus.zone === 'grid') {
        // Grid is still empty: renderGrid() moves focus here once cards arrive
        activeZone = 'grid';
        activeIndex = savedFocus.index || 0;
      } else if (savedFocus && savedFocus.zone && savedFocus.zone !== 'nav') {
        focusZone(savedFocus.zone, savedFocus.index || 0);
      }
      loadPage(1);
    });
  }

  function unmount() {
    mounted = false;
    reqToken++;
  }

  function handleKey(action) {
    if (action === 'BACK') {
      TV.app.focusTopNav();
      return true;
    }

    var fRows = getFilterRows();
    var zones = fRows.map(function (r) { return r.zone; });
    zones.push('grid');
    var zIdx = zones.indexOf(activeZone);

    if (activeZone === 'grid') {
      var hasCards = Boolean(vgrid) && items.length > 0;
      var gridEls = hasCards ? null : TV.focus.getZoneItems(container, 'grid');
      var gridCount = hasCards ? items.length : gridEls.length;
      if (gridCount === 0) return false;
      var cur = activeIndex;

      if (action === 'LEFT') {
        if (cur % 7 === 0) TV.focus.shake();
        else focusZone('grid', cur - 1);
        return true;
      }
      if (action === 'RIGHT') {
        if (cur >= gridCount - 1 || cur % 7 === 6) TV.focus.shake();
        else focusZone('grid', cur + 1);
        return true;
      }
      if (action === 'UP') {
        if (cur >= 7) {
          focusZone('grid', cur - 7);
        } else {
          focusZone(zones[zones.length - 2], 0);
        }
        return true;
      }
      if (action === 'DOWN') {
        if (cur + 7 < gridCount) {
          focusZone('grid', cur + 7);
        } else if (cur < gridCount - 1) {
          focusZone('grid', gridCount - 1);
        }
        return true;
      }
      if (action === 'OK') {
        var el = gridEls ? gridEls[cur] : null;
        var act = el && el.getAttribute('data-action');
        if (act === 'retry') {
          loadPage(1);
        } else if (act === 'reset') {
          resetFilters();
          renderFilters();
          loadPage(1);
        } else if (items[cur]) {
          TV.app.openMedia(items[cur]);
        }
        return true;
      }
      if (action === 'OK_LONG' || action === 'YELLOW') {
        if (items[cur]) {
          TV.dialog.showCardActions(items[cur], function (m) { TV.app.openMedia(m); });
        }
        return true;
      }
      return false;
    }

    // Filter rows
    var els = TV.focus.getZoneItems(container, activeZone);
    if (action === 'LEFT') {
      if (activeIndex > 0) focusZone(activeZone, activeIndex - 1);
      else TV.focus.shake();
      return true;
    }
    if (action === 'RIGHT') {
      if (activeIndex < els.length - 1) focusZone(activeZone, activeIndex + 1);
      else TV.focus.shake();
      return true;
    }
    if (action === 'UP') {
      if (zIdx > 0) focusZone(zones[zIdx - 1], 0);
      else TV.app.focusTopNav();
      return true;
    }
    if (action === 'DOWN') {
      if (zIdx >= 0 && zIdx < zones.length - 1) {
        var nextZone = zones[zIdx + 1];
        var nextEls = TV.focus.getZoneItems(container, nextZone);
        if (nextEls.length > 0) focusZone(nextZone, 0);
      }
      return true;
    }
    if (action === 'OK') {
      var rowDef = fRows[zIdx];
      var focusedEl = els[activeIndex];
      if (rowDef && focusedEl) {
        rowDef.onSelect(focusedEl.getAttribute('data-val'));
        focusZone(activeZone, activeIndex);
      }
      return true;
    }
    return false;
  }

  TV.pages = TV.pages || {};
  TV.pages.channel = {
    mount: mount,
    unmount: unmount,
    handleKey: handleKey,
    enterFromNav: function () { focusZone('filter-0', 0); },
    getSavedFocus: function () { return { zone: activeZone, index: activeIndex }; },
    // Back from detail: filters, loaded pages and grid are still in place
    resume: function (saved) {
      var zone = saved && saved.zone && saved.zone !== 'nav' ? saved.zone : activeZone;
      focusZone(zone, saved ? saved.index : activeIndex);
    },
  };
})(window);
