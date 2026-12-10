(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var container = null;
  var subTab = 'history'; // 'history' | 'favorites'
  var activeZone = 'subtabs';
  var activeIndex = 0;

  var vgrid = null;
  var gridList = [];
  var gridOffsetTop = 0;

  function gridCols() {
    return subTab === 'history' ? 4 : 7;
  }

  function render() {
    if (!container) return;
    var history = TV.store.getHistory();
    var favorites = TV.store.getFavorites();
    gridList = subTab === 'history' ? history : favorites;
    var hasItems = gridList.length > 0;

    var contentHtml;
    if (hasItems) {
      contentHtml = '<div id="history-grid-host" style="padding-top:8px;"></div>';
    } else if (subTab === 'history') {
      contentHtml =
        '<div class="state-box">' +
          '<p class="state-title">暂无观看历史</p>' +
        '</div>';
    } else {
      contentHtml =
        '<div class="state-box">' +
          '<p class="state-title">暂无收藏</p>' +
        '</div>';
    }

    container.innerHTML =
      '<div class="scroll-viewport">' +
        '<div class="scroll-content">' +
          '<div class="subtabs-bar">' +
            '<div class="subtabs-left">' +
              '<button type="button" class="subtab-btn' + (subTab === 'history' ? ' is-active' : '') + '" data-focusable="true" data-zone="subtabs" data-index="0">观看历史（' + history.length + '）</button>' +
              '<button type="button" class="subtab-btn' + (subTab === 'favorites' ? ' is-active' : '') + '" data-focusable="true" data-zone="subtabs" data-index="1">我的收藏（' + favorites.length + '）</button>' +
            '</div>' +
            '<div style="display:flex;align-items:center;">' +
              (hasItems
                ? '<button type="button" class="clear-all-btn" data-focusable="true" data-zone="subtabs" data-index="2">' + TV.ui.icon('trash', 20) + '清空全部</button>'
                : '') +
            '</div>' +
          '</div>' +
          contentHtml +
        '</div>' +
      '</div>';

    var subBtns = container.querySelectorAll('[data-zone="subtabs"]');
    for (var s = 0; s < subBtns.length; s++) {
      (function (idx) {
        subBtns[idx].onmouseenter = function () { focusZone('subtabs', idx); };
        subBtns[idx].onclick = function () { activateSubTab(idx); };
      })(s);
    }

    vgrid = null;
    var host = container.querySelector('#history-grid-host');
    if (host) {
      var isHistory = subTab === 'history';
      vgrid = new TV.ui.VirtualGrid({
        host: host,
        cols: gridCols(),
        rowGap: 36,
        gridClass: isHistory ? 'channel-grid-4' : 'channel-grid-7',
        renderItem: function (i) {
          return isHistory
            ? TV.ui.renderContinueCardHtml(gridList[i], 'grid', i)
            : TV.ui.renderPosterCardHtml(gridList[i], 'grid', i);
        },
      });
      vgrid.reset(gridList.length, activeZone === 'grid' ? activeIndex : 0);
      TV.ui.delegate(host, 'grid', function (idx) {
        if (idx !== activeIndex || activeZone !== 'grid') focusZone('grid', idx);
      }, function (idx) {
        activateGridItem(idx);
      });
      gridOffsetTop = TV.ui.offsetWithin(vgrid.gridEl, container.querySelector('.scroll-content'));
    }
  }

  function activateSubTab(idx) {
    if (idx === 0) {
      subTab = 'history';
      render();
      focusZone('subtabs', 0);
    } else if (idx === 1) {
      subTab = 'favorites';
      render();
      focusZone('subtabs', 1);
    } else if (idx === 2) {
      if (subTab === 'history') {
        TV.store.clearHistory();
        TV.toast.show('已清空全部观看历史');
      } else {
        TV.store.saveFavorites([]);
        TV.toast.show('已清空全部收藏');
      }
      render();
      focusZone('subtabs', subTab === 'history' ? 0 : 1);
    }
  }

  function activateGridItem(idx) {
    if (subTab === 'history') {
      var list = TV.store.getHistory();
      if (list[idx]) TV.app.resumeFromHistory(list[idx]);
    } else {
      var favs = TV.store.getFavorites();
      if (favs[idx]) TV.app.openMedia(favs[idx]);
    }
  }

  function focusZone(zone, idx) {
    if (!container) return;
    var scroller = container.querySelector('.scroll-content');
    if (zone === 'grid') {
      if (!vgrid || gridList.length === 0) return;
      var safeIdx = TV.util.clamp(idx || 0, 0, gridList.length - 1);
      vgrid.ensureVisible(safeIdx);
      var el = vgrid.getEl(safeIdx);
      if (!el) return;
      activeZone = 'grid';
      activeIndex = safeIdx;
      TV.focus.setFocus(el, 'grid', safeIdx);
      if (scroller) {
        var maxScroll = Math.max(0, gridOffsetTop + vgrid.totalHeight() + 100 - 980);
        var targetY = TV.util.clamp(gridOffsetTop + vgrid.rowTop(safeIdx) - 180, 0, maxScroll);
        scroller.style.transform = 'translateY(' + (-targetY) + 'px)';
      }
      return;
    }
    var els = TV.focus.getZoneItems(container, zone);
    if (els.length === 0) return;
    var safe = TV.util.clamp(idx || 0, 0, els.length - 1);
    activeZone = zone;
    activeIndex = safe;
    TV.focus.setFocus(els[safe], zone, safe);
    if (scroller) scroller.style.transform = 'translateY(0px)';
  }

  function mount(stageEl, savedFocus) {
    container = stageEl;
    render();
    if (savedFocus && savedFocus.zone === 'grid' && gridList.length > 0) {
      focusZone('grid', savedFocus.index || 0);
      return;
    }
    focusZone('subtabs', subTab === 'history' ? 0 : 1);
  }

  function unmount() {}

  function handleKey(action) {
    if (action === 'BACK') {
      TV.app.focusTopNav();
      return true;
    }

    if (activeZone === 'subtabs') {
      var subEls = TV.focus.getZoneItems(container, 'subtabs');
      if (action === 'LEFT') {
        if (activeIndex > 0) focusZone('subtabs', activeIndex - 1);
        else TV.focus.shake();
      } else if (action === 'RIGHT') {
        if (activeIndex < subEls.length - 1) focusZone('subtabs', activeIndex + 1);
        else TV.focus.shake();
      } else if (action === 'UP') {
        TV.app.focusTopNav();
      } else if (action === 'DOWN') {
        if (gridList.length > 0) focusZone('grid', 0);
      } else if (action === 'OK') {
        activateSubTab(activeIndex);
      }
      return true;
    }

    if (activeZone === 'grid') {
      var els = gridList; // only .length is used
      var cols = gridCols();
      if (action === 'LEFT') {
        if (activeIndex % cols === 0) TV.focus.shake();
        else focusZone('grid', activeIndex - 1);
      } else if (action === 'RIGHT') {
        if (activeIndex >= els.length - 1 || activeIndex % cols === cols - 1) TV.focus.shake();
        else focusZone('grid', activeIndex + 1);
      } else if (action === 'UP') {
        if (activeIndex >= cols) focusZone('grid', activeIndex - cols);
        else focusZone('subtabs', subTab === 'history' ? 0 : 1);
      } else if (action === 'DOWN') {
        if (activeIndex + cols < els.length) focusZone('grid', activeIndex + cols);
        else if (activeIndex < els.length - 1) focusZone('grid', els.length - 1);
      } else if (action === 'OK') {
        activateGridItem(activeIndex);
      } else if (action === 'OK_LONG' || action === 'YELLOW') {
        if (subTab === 'history') {
          var hist = TV.store.getHistory();
          if (hist[activeIndex]) {
            TV.dialog.showHistoryActions(hist[activeIndex], function () {
              render();
              if (gridList.length > 0) focusZone('grid', Math.min(activeIndex, gridList.length - 1));
              else focusZone('subtabs', 0);
            });
          }
        } else {
          var favs = TV.store.getFavorites();
          if (favs[activeIndex]) {
            TV.dialog.showCardActions(favs[activeIndex], function (m) { TV.app.openMedia(m); });
          }
        }
      }
      return true;
    }

    return false;
  }

  TV.pages = TV.pages || {};
  TV.pages.history = {
    mount: mount,
    unmount: unmount,
    handleKey: handleKey,
    enterFromNav: function () { focusZone('subtabs', subTab === 'history' ? 0 : 1); },
    getSavedFocus: function () { return { zone: activeZone, index: activeIndex }; },
    // Back from detail/player: progress may have changed, so re-render the
    // (virtualized, cheap) grid and restore focus.
    resume: function (saved) {
      var zone = saved && saved.zone ? saved.zone : activeZone;
      var index = saved ? saved.index || 0 : activeIndex;
      activeZone = zone;
      activeIndex = index;
      render();
      if (zone === 'grid' && gridList.length > 0) focusZone('grid', Math.min(index, gridList.length - 1));
      else focusZone('subtabs', subTab === 'history' ? 0 : 1);
    },
  };
})(window);
