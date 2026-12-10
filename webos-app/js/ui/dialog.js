(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var state = {
    open: false,
    layout: 'col', // 'row' or 'col'
    actions: [],
    focusIndex: 0,
    prevFocusEl: null,
    prevZone: '',
    prevIndex: 0,
    onClose: null,
  };

  function getLayer() {
    return document.getElementById('dialog-layer');
  }

  function renderFocus() {
    var layer = getLayer();
    if (!layer) return;
    var btns = layer.querySelectorAll('[data-dialog-idx]');
    for (var i = 0; i < btns.length; i++) {
      if (i === state.focusIndex) {
        btns[i].classList.add('is-focused');
      } else {
        btns[i].classList.remove('is-focused');
      }
    }
  }

  function close() {
    if (!state.open) return;
    var layer = getLayer();
    if (layer) {
      layer.classList.add('hidden');
      layer.innerHTML = '';
    }
    state.open = false;
    state.actions = [];
    var restoreEl = state.prevFocusEl;
    var restoreZone = state.prevZone;
    var restoreIdx = state.prevIndex;
    var cb = state.onClose;
    state.onClose = null;
    if (restoreEl && document.body.contains(restoreEl)) {
      TV.focus.setFocus(restoreEl, restoreZone, restoreIdx);
    }
    if (typeof cb === 'function') cb();
  }

  function open(config) {
    var layer = getLayer();
    if (!layer) return;

    var curFocus = TV.focus.getState();
    state.prevFocusEl = curFocus.el;
    state.prevZone = curFocus.zone;
    state.prevIndex = curFocus.index;
    state.open = true;
    state.layout = config.layout || 'col';
    state.actions = config.buttons || [];
    state.focusIndex = 0;
    state.onClose = config.onClose || null;

    var esc = TV.util.escapeHtml;
    var buttonsHtml = '';

    if (state.layout === 'row') {
      buttonsHtml += '<div class="dialog-actions-row">';
      for (var i = 0; i < state.actions.length; i++) {
        var b = state.actions[i];
        buttonsHtml +=
          '<button type="button" data-dialog-idx="' + i + '" class="' +
          (i === 0 ? 'primary-btn' : 'secondary-btn') +
          '" style="' + (i > 0 ? 'margin-left:16px;' : '') + '">' +
          esc(b.label) +
          '</button>';
      }
      buttonsHtml += '</div>';
    } else {
      buttonsHtml += '<div class="dialog-actions-col">';
      for (var j = 0; j < state.actions.length; j++) {
        var item = state.actions[j];
        var sub = item.sub ? '<div style="margin-top:4px;font-size:20px;opacity:0.75;">' + esc(item.sub) + '</div>' : '';
        var right = item.right ? '<div style="font-size:21px;color:#00C060;font-weight:600;flex-shrink:0;margin-left:16px;">' + esc(item.right) + '</div>' : '';
        buttonsHtml +=
          '<button type="button" data-dialog-idx="' + j + '" class="dialog-item-btn">' +
            '<div style="min-width:0;flex:1;">' +
              '<div class="truncate">' + esc(item.label) + '</div>' +
              sub +
            '</div>' +
            right +
          '</button>';
      }
      buttonsHtml += '</div>';
    }

    layer.innerHTML =
      '<div class="dialog-box">' +
        '<h3 class="dialog-title truncate">' + esc(config.title || '') + '</h3>' +
        (config.desc ? '<p class="dialog-desc">' + esc(config.desc) + '</p>' : '') +
        buttonsHtml +
      '</div>';

    layer.classList.remove('hidden');
    renderFocus();

    // Mouse compatibility
    layer.onclick = function (e) {
      if (e.target === layer) close();
    };
    var btns = layer.querySelectorAll('[data-dialog-idx]');
    for (var k = 0; k < btns.length; k++) {
      (function (idx) {
        btns[idx].onmouseenter = function () {
          state.focusIndex = idx;
          renderFocus();
        };
        btns[idx].onclick = function (e) {
          e.stopPropagation();
          execute(idx);
        };
      })(k);
    }
  }

  function execute(idx) {
    var btn = state.actions[idx];
    close();
    if (btn && typeof btn.onSelect === 'function') {
      btn.onSelect();
    }
  }

  function handleKey(action) {
    if (!state.open) return false;
    var count = state.actions.length;
    if (action === 'BACK') {
      close();
      return true;
    }
    if (action === 'OK') {
      if (count > 0) execute(state.focusIndex);
      return true;
    }
    if (state.layout === 'row') {
      if (action === 'LEFT') {
        state.focusIndex = Math.max(0, state.focusIndex - 1);
        renderFocus();
      } else if (action === 'RIGHT') {
        state.focusIndex = Math.min(count - 1, state.focusIndex + 1);
        renderFocus();
      }
    } else {
      if (action === 'UP') {
        state.focusIndex = Math.max(0, state.focusIndex - 1);
        renderFocus();
      } else if (action === 'DOWN') {
        state.focusIndex = Math.min(count - 1, state.focusIndex + 1);
        renderFocus();
      }
    }
    return true;
  }

  function showExitConfirm() {
    open({
      layout: 'row',
      title: '退出应用？',
      buttons: [
        { label: '继续观看', onSelect: function () {} },
        {
          label: '退出应用',
          onSelect: function () {
            try {
              if (global.webOS && typeof global.webOS.platformBack === 'function') {
                global.webOS.platformBack();
                return;
              }
            } catch (e) {}
            try {
              global.close();
            } catch (e2) {}
            TV.toast.show('请按遥控器主页键退出应用');
          },
        },
      ],
    });
  }

  function showCardActions(media, onOpenDetail) {
    var fav = TV.store.isFavorite(media.id);
    open({
      layout: 'col',
      title: media.title,
      desc: [media.year, media.region, media.remarks].filter(Boolean).join(' · '),
      buttons: [
        {
          label: '查看详情',
          onSelect: function () {
            if (onOpenDetail) onOpenDetail(media);
          },
        },
        {
          label: fav ? '取消收藏' : '收藏',
          onSelect: function () {
            var nowFav = TV.store.toggleFavorite(media);
            TV.toast.show(nowFav ? '已收藏' : '已取消收藏');
          },
        },
        { label: '返回', onSelect: function () {} },
      ],
    });
  }

  function showHistoryActions(record, onRefresh) {
    open({
      layout: 'col',
      title: record.title,
      buttons: [
        {
          label: '删除这条记录',
          onSelect: function () {
            TV.store.removeHistory(record.mediaId);
            TV.toast.show('已删除');
            if (onRefresh) onRefresh();
          },
        },
        {
          label: '清空全部观看历史',
          onSelect: function () {
            TV.store.clearHistory();
            TV.toast.show('已清空全部观看历史');
            if (onRefresh) onRefresh();
          },
        },
        { label: '取消', onSelect: function () {} },
      ],
    });
  }

  function showVersionPicker(title, candidates, onSelectCandidate) {
    var btns = candidates.map(function (c) {
      return {
        label: c.title,
        sub: [c.year, c.subCategory, c.remarks].filter(Boolean).join(' · '),
        onSelect: function () {
          if (onSelectCandidate) onSelectCandidate(c);
        },
      };
    });
    btns.push({ label: '关闭', onSelect: function () {} });

    open({
      layout: 'col',
      title: '选择版本',
      desc: '「' + title + '」有多个版本',
      buttons: btns,
    });
  }

  function showNotFound(title, keyword, onGoSearch) {
    open({
      layout: 'row',
      title: '暂时没有这部影片',
      desc: '可以试试搜索「' + title + '」',
      buttons: [
        {
          label: '去搜索',
          onSelect: function () {
            if (onGoSearch) onGoSearch(keyword || title);
          },
        },
        { label: '返回', onSelect: function () {} },
      ],
    });
  }

  TV.dialog = {
    isOpen: function () { return state.open; },
    open: open,
    close: close,
    handleKey: handleKey,
    showExitConfirm: showExitConfirm,
    showCardActions: showCardActions,
    showHistoryActions: showHistoryActions,
    showVersionPicker: showVersionPicker,
    showNotFound: showNotFound,
  };
})(window);
