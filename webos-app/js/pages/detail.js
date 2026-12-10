(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var layerEl = null;
  var item = null;
  var selectedLineId = '';
  var reverseOrder = false;
  var groupIndex = 0;
  var activeZone = 'actions';
  var activeIndex = 0;
  var digitBuffer = '';
  var digitTimer = null;
  var mounted = false;

  function getHistoryRecord() {
    if (!item) return null;
    var list = TV.store.getHistory();
    for (var i = 0; i < list.length; i++) {
      if (list[i].mediaId === item.id || (list[i].vodId === item.vodId && list[i].sourceId === item.sourceId)) {
        return list[i];
      }
    }
    return null;
  }

  function getActiveLine() {
    if (!item || !item.lines || item.lines.length === 0) return null;
    for (var i = 0; i < item.lines.length; i++) {
      if (item.lines[i].id === selectedLineId) return item.lines[i];
    }
    return item.lines[0];
  }

  function getOrderedEpisodes() {
    var line = getActiveLine();
    if (!line) return [];
    var eps = line.episodes.slice();
    return reverseOrder ? eps.reverse() : eps;
  }

  function getGroups(ordered) {
    if (ordered.length <= 50) return [];
    var groups = [];
    for (var i = 0; i < ordered.length; i += 50) {
      var slice = ordered.slice(i, i + 50);
      var first = slice[0] ? slice[0].index : i + 1;
      var last = slice[slice.length - 1] ? slice[slice.length - 1].index : i + slice.length;
      groups.push({ label: first + '-' + last, start: i, end: Math.min(ordered.length, i + 50) });
    }
    return groups;
  }

  function getDisplayedEpisodes() {
    var ordered = getOrderedEpisodes();
    var groups = getGroups(ordered);
    if (groups.length === 0) return ordered;
    var g = groups[Math.min(groupIndex, groups.length - 1)];
    return ordered.slice(g.start, g.end);
  }

  function resolveResumeTarget() {
    var rec = getHistoryRecord();
    var line = getActiveLine();
    if (!rec || !line) {
      return { epIndex: 1, startSec: 0, label: line && line.episodes.length > 1 ? '播放 第01集' : '立即播放', lineId: line ? line.id : '' };
    }
    var dur = Number(rec.durationSec) || 0;
    var pos = Number(rec.positionSec) || 0;
    // Remaining < 120s counts as watched -> advance to next episode
    if (dur > 180 && dur - pos < 120 && rec.episodeIndex < line.episodes.length) {
      var nextEp = rec.episodeIndex + 1;
      return { epIndex: nextEp, startSec: 0, label: '续播 第' + TV.util.pad2(nextEp) + '集', lineId: rec.lineId || line.id };
    }
    return {
      epIndex: rec.episodeIndex || 1,
      startSec: pos,
      label: '续播 ' + (rec.episodeLabel || ('第' + (rec.episodeIndex || 1) + '集')) + ' ' + TV.util.formatTime(pos),
      lineId: rec.lineId || line.id,
    };
  }

  function renderLoading() {
    if (!layerEl) return;
    layerEl.innerHTML =
      '<div class="detail-root">' +
        '<div class="detail-scroll-content">' +
          '<div class="detail-top-bar">' +
            '<button type="button" class="detail-back-btn is-focused" data-focusable="true" data-zone="actions" data-index="0">' +
              TV.ui.icon('back', 24) + '返回' +
            '</button>' +
          '</div>' +
          '<div class="state-box" style="height:680px;">' +
            '<p class="state-title">正在加载...</p>' +
          '</div>' +
        '</div>' +
      '</div>';
    var backBtn = layerEl.querySelector('.detail-back-btn');
    if (backBtn) {
      backBtn.onclick = function () { TV.app.goBack(); };
      TV.focus.setFocus(backBtn, 'actions', 0);
    }
  }

  function renderError(retryFn) {
    if (!layerEl) return;
    layerEl.innerHTML =
      '<div class="detail-root">' +
        '<div class="detail-scroll-content">' +
          '<div class="state-box" style="height:760px;">' +
            '<p class="state-title">加载失败</p>' +
            '<div style="margin-top:28px;display:flex;">' +
              '<button type="button" class="primary-btn" data-focusable="true" data-zone="actions" data-index="0" data-act="retry">重试</button>' +
              '<button type="button" class="secondary-btn" style="margin-left:16px;" data-focusable="true" data-zone="actions" data-index="1" data-act="back">返回</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    var rBtn = layerEl.querySelector('[data-act="retry"]');
    var bBtn = layerEl.querySelector('[data-act="back"]');
    if (rBtn) rBtn.onclick = retryFn;
    if (bBtn) bBtn.onclick = function () { TV.app.goBack(); };
    focusZone('actions', 0);
  }

  function renderDetail() {
    if (!layerEl || !item) return;
    var esc = TV.util.escapeHtml;
    var line = getActiveLine();
    var ordered = getOrderedEpisodes();
    var groups = getGroups(ordered);
    var displayed = getDisplayedEpisodes();
    var rec = getHistoryRecord();
    var resume = resolveResumeTarget();
    var fav = TV.store.isFavorite(item.id);
    var pic = item.pic ? TV.net.resolveImageUrl(item.pic) : '';

    var metaParts = [item.year, item.region, item.genres && item.genres.join(' / '), item.remarks].filter(Boolean);
    var metaHtml = metaParts.map(function (p, i) {
      return (i > 0 ? '<span class="hero-dot">·</span>' : '') + '<span>' + esc(p) + '</span>';
    }).join('');

    var multiEp = Boolean(line && line.episodes.length > 1);
    var sortBtnHtml = multiEp
      ? '<button type="button" class="line-tab-btn" style="margin:0 0 0 auto;" data-focusable="true" data-zone="sort" data-index="0">' +
          TV.ui.icon('sort', 20) + '<span style="margin-left:8px;">' + (reverseOrder ? '倒序' : '正序') + '</span>' +
        '</button>'
      : '';

    var groupsHtml = '';
    if (groups.length > 0) {
      groupsHtml += '<div class="detail-groups-bar">';
      for (var g = 0; g < groups.length; g++) {
        groupsHtml +=
          '<button type="button" class="group-tab-btn tabular-nums' + (g === groupIndex ? ' is-selected' : '') +
          '" data-focusable="true" data-zone="groups" data-index="' + g + '">' +
            esc(groups[g].label) +
          '</button>';
      }
      groupsHtml += '</div>';
    }

    var epsHtml = '';
    for (var e = 0; e < displayed.length; e++) {
      var ep = displayed[e];
      var isCur = rec && rec.episodeIndex === ep.index;
      var shortLabel = ep.label.replace(/^第0?/, '').replace(/集$/, '') || ep.label;
      epsHtml +=
        '<button type="button" class="episode-btn tabular-nums' + (isCur ? ' is-current' : '') +
        '" data-focusable="true" data-zone="episodes" data-index="' + e + '" data-ep-index="' + ep.index + '">' +
          esc(shortLabel) +
        '</button>';
    }

    layerEl.innerHTML =
      '<div class="detail-root">' +
        '<div class="detail-backdrop">' +
          (pic ? '<img class="detail-backdrop-img" src="' + esc(pic) + '" alt="" referrerpolicy="no-referrer">' : '') +
          '<div class="detail-backdrop-scrim"></div>' +
        '</div>' +
        '<div id="detail-digit-badge" class="detail-digit-badge tabular-nums hidden"></div>' +
        '<div class="scroll-viewport">' +
          '<div class="detail-scroll-content">' +
            '<div class="detail-top-bar">' +
              '<button type="button" class="detail-back-btn" id="detail-back-btn">' + TV.ui.icon('back', 24) + '返回</button>' +
            '</div>' +
            '<div class="detail-hero">' +
              '<div class="detail-poster-box">' +
                '<div class="poster-placeholder">' + esc(item.title) + '</div>' +
                (pic ? '<img class="poster-img" src="' + esc(pic) + '" alt="' + esc(item.title) + '" referrerpolicy="no-referrer" onload="this.previousElementSibling.style.display=\'none\'" onerror="this.style.display=\'none\'">' : '') +
              '</div>' +
              '<div class="detail-info">' +
                '<div class="detail-title-row">' +
                  '<h1 class="detail-title">' + esc(item.title) + '</h1>' +
                  (item.score ? '<span class="detail-score tabular-nums">' + Number(item.score).toFixed(1) + ' 分</span>' : '') +
                '</div>' +
                '<div class="detail-meta-line">' + metaHtml + '</div>' +
                '<div class="detail-fields">' +
                  (item.director ? '<div class="detail-field-row"><span class="detail-field-key">导演</span><span class="detail-field-val">' + esc(item.director) + '</span></div>' : '') +
                  (item.actors && item.actors.length ? '<div class="detail-field-row"><span class="detail-field-key">主演</span><span class="detail-field-val">' + esc(item.actors.slice(0, 8).join(' / ')) + '</span></div>' : '') +
                  '<div class="detail-field-row"><span class="detail-field-key">简介</span><p class="detail-synopsis">' + esc(item.synopsis || '暂无简介') + '</p></div>' +
                '</div>' +
                '<div class="detail-actions">' +
                  '<button type="button" class="detail-action-btn is-primary" data-focusable="true" data-zone="actions" data-index="0">' +
                    TV.ui.icon('play', 24, true) + esc(resume.label) +
                  '</button>' +
                  '<button type="button" class="detail-action-btn ' + (fav ? 'is-fav' : 'is-secondary') + '" data-focusable="true" data-zone="actions" data-index="1">' +
                    TV.ui.icon('bookmark', 22, fav) + (fav ? '已收藏' : '收藏') +
                  '</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            (multiEp
              ? '<div class="detail-episodes-section">' +
                  '<div style="display:flex;align-items:center;margin-bottom:20px;">' +
                    '<h2 class="home-row-title">选集</h2>' +
                    '<span style="margin-left:16px;font-size:20px;color:#6B6F78;" class="tabular-nums">共 ' + line.episodes.length + ' 集</span>' +
                    sortBtnHtml +
                  '</div>' +
                  groupsHtml +
                  '<div class="episodes-grid">' + epsHtml + '</div>' +
                '</div>'
              : '') +
          '</div>' +
        '</div>' +
      '</div>';

    bindEvents();
  }

  function bindEvents() {
    if (!layerEl) return;
    var backBtn = layerEl.querySelector('#detail-back-btn');
    if (backBtn) backBtn.onclick = function () { TV.app.goBack(); };

    var allFocusables = layerEl.querySelectorAll('[data-focusable="true"]');
    for (var i = 0; i < allFocusables.length; i++) {
      (function (el) {
        var z = el.getAttribute('data-zone');
        var idx = Number(el.getAttribute('data-index'));
        el.onmouseenter = function () { focusZone(z, idx); };
        el.onclick = function () {
          focusZone(z, idx);
          activateCurrent();
        };
      })(allFocusables[i]);
    }
  }

  function updateScroll(el) {
    if (!layerEl || !el) return;
    var scroller = layerEl.querySelector('.detail-scroll-content');
    if (!scroller) return;
    if (activeZone === 'actions') {
      scroller.style.transform = 'translateY(0px)';
      return;
    }
    var top = el.offsetTop;
    var p = el.offsetParent;
    while (p && p !== scroller) {
      top += p.offsetTop;
      p = p.offsetParent;
    }
    var maxScroll = Math.max(0, scroller.scrollHeight - 1080);
    var targetY = TV.util.clamp(top - 420, 0, maxScroll);
    scroller.style.transform = 'translateY(' + (-targetY) + 'px)';
  }

  function focusZone(zone, idx) {
    if (!layerEl) return;
    var els = TV.focus.getZoneItems(layerEl, zone);
    if (els.length === 0) return;
    var safe = TV.util.clamp(idx || 0, 0, els.length - 1);
    activeZone = zone;
    activeIndex = safe;
    TV.focus.setFocus(els[safe], zone, safe);
    updateScroll(els[safe]);
  }

  /** Rows below the action buttons, top to bottom (only those on screen). */
  function zonesBelow() {
    return ['sort', 'groups', 'episodes'].filter(function (z) {
      return TV.focus.getZoneItems(layerEl, z).length > 0;
    });
  }

  function moveVertical(dir) {
    var order = ['actions'].concat(zonesBelow());
    var i = order.indexOf(activeZone) + dir;
    if (i < 0 || i >= order.length) {
      TV.focus.shake();
      return;
    }
    focusZone(order[i], 0);
  }

  function activateCurrent() {
    if (!item) return;
    if (activeZone === 'actions') {
      if (activeIndex === 0) {
        var r = resolveResumeTarget();
        TV.app.openPlayer(item, r.epIndex, r.lineId, r.startSec);
      } else if (activeIndex === 1) {
        var nowFav = TV.store.toggleFavorite(item);
        TV.toast.show(nowFav ? '已收藏' : '已取消收藏');
        renderDetail();
        focusZone('actions', 1);
      }
      return;
    }

    if (activeZone === 'sort') {
      reverseOrder = !reverseOrder;
      groupIndex = 0;
      renderDetail();
      focusZone('sort', 0);
      return;
    }

    if (activeZone === 'groups') {
      groupIndex = activeIndex;
      renderDetail();
      focusZone('groups', groupIndex);
      return;
    }

    if (activeZone === 'episodes') {
      var epEls = TV.focus.getZoneItems(layerEl, 'episodes');
      var epEl = epEls[activeIndex];
      if (!epEl) return;
      var epIdx = Number(epEl.getAttribute('data-ep-index')) || 1;
      var rec = getHistoryRecord();
      var startSec = (rec && rec.episodeIndex === epIdx) ? rec.positionSec : 0;
      var line = getActiveLine();
      TV.app.openPlayer(item, epIdx, line ? line.id : '', startSec);
    }
  }

  function handleDigit(d) {
    if (!item) return;
    digitBuffer = (digitBuffer + String(d)).slice(-3);
    var badge = layerEl && layerEl.querySelector('#detail-digit-badge');
    if (badge) {
      badge.innerHTML = '第 <span style="color:#00C060;">' + digitBuffer + '</span> 集';
      badge.classList.remove('hidden');
    }
    if (digitTimer) clearTimeout(digitTimer);
    digitTimer = setTimeout(function () {
      var num = parseInt(digitBuffer, 10);
      digitBuffer = '';
      if (badge) badge.classList.add('hidden');
      var line = getActiveLine();
      if (line && num >= 1 && num <= line.episodes.length) {
        TV.app.openPlayer(item, num, line.id, 0);
      } else {
        TV.toast.show('没有第 ' + num + ' 集');
      }
    }, 900);
  }

  function loadVod(vodId, sourceId) {
    renderLoading();
    TV.maccms.fetchDetail(vodId, sourceId).then(
      function (detail) {
        if (!mounted) return;
        item = detail;
        var rec = getHistoryRecord();
        selectedLineId = (rec && rec.lineId) || (item.lines[0] ? item.lines[0].id : '');
        reverseOrder = false;
        groupIndex = 0;
        renderDetail();
        focusZone('actions', 0);
      },
      function () {
        if (!mounted) return;
        renderError(function () {
          loadVod(vodId, sourceId);
        });
      }
    );
  }

  function mount(el, route) {
    layerEl = el;
    mounted = true;
    layerEl.classList.remove('hidden');
    item = route.preloadedItem || null;

    if (item && item.lines && item.lines.length > 0) {
      var rec = getHistoryRecord();
      selectedLineId = (rec && rec.lineId) || item.lines[0].id;
      reverseOrder = false;
      groupIndex = 0;
      renderDetail();
      focusZone('actions', 0);
    } else {
      loadVod(route.vodId, route.sourceId);
    }
  }

  function refreshAfterPlayer(lastEpIndex) {
    if (!mounted || !item) return;
    renderDetail();
    var displayed = getDisplayedEpisodes();
    var targetIdx = 0;
    for (var i = 0; i < displayed.length; i++) {
      if (displayed[i].index === lastEpIndex) {
        targetIdx = i;
        break;
      }
    }
    if (TV.focus.getZoneItems(layerEl, 'episodes').length > 0) focusZone('episodes', targetIdx);
    else focusZone('actions', 0);
  }

  function unmount() {
    mounted = false;
    if (digitTimer) clearTimeout(digitTimer);
    if (layerEl) {
      layerEl.classList.add('hidden');
      layerEl.innerHTML = '';
    }
  }

  function handleKey(action) {
    if (action === 'BACK') {
      TV.app.goBack();
      return true;
    }
    if (action && action.indexOf('DIGIT_') === 0) {
      handleDigit(action.slice(6));
      return true;
    }

    if (!item) {
      var actEls = TV.focus.getZoneItems(layerEl, 'actions');
      if (action === 'LEFT' && activeIndex > 0) focusZone('actions', activeIndex - 1);
      else if (action === 'RIGHT' && activeIndex < actEls.length - 1) focusZone('actions', activeIndex + 1);
      else if (action === 'OK' && actEls[activeIndex]) actEls[activeIndex].click();
      return true;
    }

    var els = TV.focus.getZoneItems(layerEl, activeZone);

    if (activeZone !== 'episodes') {
      if (action === 'LEFT') {
        if (activeIndex > 0) focusZone(activeZone, activeIndex - 1);
        else TV.focus.shake();
      } else if (action === 'RIGHT') {
        if (activeIndex < els.length - 1) focusZone(activeZone, activeIndex + 1);
        else TV.focus.shake();
      } else if (action === 'UP') {
        moveVertical(-1);
      } else if (action === 'DOWN') {
        moveVertical(1);
      } else if (action === 'OK') {
        activateCurrent();
      }
      return true;
    }

    if (activeZone === 'episodes') {
      if (action === 'LEFT') {
        if (activeIndex % 10 === 0) TV.focus.shake();
        else focusZone('episodes', activeIndex - 1);
      } else if (action === 'RIGHT') {
        if (activeIndex >= els.length - 1 || activeIndex % 10 === 9) TV.focus.shake();
        else focusZone('episodes', activeIndex + 1);
      } else if (action === 'UP') {
        if (activeIndex >= 10) focusZone('episodes', activeIndex - 10);
        else moveVertical(-1);
      } else if (action === 'DOWN') {
        if (activeIndex + 10 < els.length) focusZone('episodes', activeIndex + 10);
        else if (activeIndex < els.length - 1) focusZone('episodes', els.length - 1);
      } else if (action === 'OK') {
        activateCurrent();
      }
      return true;
    }
    return false;
  }

  TV.pages = TV.pages || {};
  TV.pages.detail = {
    mount: mount,
    unmount: unmount,
    handleKey: handleKey,
    refreshAfterPlayer: refreshAfterPlayer,
  };
})(window);
