(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var LETTERS_GRID = [
    'A', 'B', 'C', 'D', 'E', 'F',
    'G', 'H', 'I', 'J', 'K', 'L',
    'M', 'N', 'O', 'P', 'Q', 'R',
    'S', 'T', 'U', 'V', 'W', 'X',
    'Y', 'Z', '删除', '清空', '123', '空格',
  ];

  var NUMBERS_GRID = [
    '1', '2', '3', '4', '5', '6',
    '7', '8', '9', '0', '·', '：',
    '第', '季', '集', '部', '年', '版',
    '电', '影', '剧', '新', '高', '分',
    'ABC', '删除', '清空', '空格', '回退', '搜索',
  ];

  var container = null;
  var confirmedQuery = '';
  var pinyinBuffer = '';
  var numMode = false;
  var showSysInput = false;
  var allCandidates = [];
  var candPage = 0;

  var hotTitles = [];
  var searchResults = [];
  var searching = false;
  var searchError = '';
  var searchToken = 0;

  var activeZone = 'keypad';
  var activeIndex = 0;
  var lastKeypadIndex = 0;
  var mounted = false;
  var debouncedSearch = null;

  var knownTitlesCache = null;

  // Built once per mount (and after hot titles arrive), not on every key press
  function getKnownTitles() {
    if (knownTitlesCache) return knownTitlesCache;
    var list = [];
    var hist = TV.store.getSearchHistory();
    var watch = TV.store.getHistory();
    var cached = TV.rankingsOn() ? TV.rankings.getCachedHotTitles() : [];
    var i;
    for (i = 0; i < hist.length; i++) list.push(hist[i]);
    for (i = 0; i < watch.length; i++) if (watch[i].title) list.push(watch[i].title);
    for (i = 0; i < hotTitles.length; i++) list.push(hotTitles[i]);
    for (i = 0; i < cached.length; i++) list.push(cached[i]);
    knownTitlesCache = list;
    return list;
  }

  function updateCandidates() {
    allCandidates = TV.ime.lookupCandidates(pinyinBuffer, confirmedQuery, getKnownTitles());
    candPage = 0;
    renderInputAndCandidates();
  }

  function triggerSearchNow() {
    var kw = confirmedQuery.trim();
    if (!kw) {
      searchResults = [];
      searching = false;
      searchError = '';
      renderRightPanel();
      return;
    }

    var token = ++searchToken;
    searching = true;
    searchError = '';
    renderRightPanel();

    TV.maccms.searchAllSources(kw).then(
      function (list) {
        if (!mounted || token !== searchToken) return;
        searching = false;
        searchResults = list || [];
        TV.store.addSearchHistory(kw);
        renderRightPanel();
      },
      function (err) {
        if (!mounted || token !== searchToken) return;
        searching = false;
        searchError = 'failed';
        renderRightPanel();
      }
    );
  }

  function scheduleSearch() {
    if (!debouncedSearch) {
      debouncedSearch = TV.util.debounce(triggerSearchNow, 400);
    }
    debouncedSearch();
  }

  function renderInputAndCandidates() {
    if (!container) return;
    var esc = TV.util.escapeHtml;
    var inp = container.querySelector('#search-input-display');
    if (inp) {
      if (confirmedQuery || pinyinBuffer) {
        inp.innerHTML =
          TV.ui.icon('search', 24) +
          '<span class="search-confirmed">' + esc(confirmedQuery) + '</span>' +
          (pinyinBuffer ? '<span class="search-pinyin">' + esc(pinyinBuffer) + '</span>' : '');
      } else {
        inp.innerHTML =
          TV.ui.icon('search', 24) +
          '<span class="search-placeholder">输入拼音，如 qing → 庆</span>';
      }
    }

    var candBar = container.querySelector('#search-candidates');
    if (!candBar) return;
    var start = candPage * 8;
    var slice = allCandidates.slice(start, start + 8);

    if (slice.length === 0) {
      candBar.innerHTML =
        '<div style="padding:0 12px;font-size:20px;color:#6B6F78;">' +
          (pinyinBuffer ? '无匹配候选字，请按删除调整拼音' : '点选下方字母输入拼音，按上键选择候选字') +
        '</div>';
      return;
    }

    var html = '<div class="candidates-list">';
    for (var i = 0; i < slice.length; i++) {
      html +=
        '<button type="button" class="cand-btn' + (i === 0 ? ' is-first' : '') +
        '" data-focusable="true" data-zone="candidates" data-index="' + i + '" data-ch="' + esc(slice[i]) + '">' +
          esc(slice[i]) +
        '</button>';
    }
    html += '</div>';
    if (allCandidates.length > 8) {
      var totalPages = Math.ceil(allCandidates.length / 8);
      html += '<span class="cand-page-hint tabular-nums">' + (candPage + 1) + '/' + totalPages + '</span>';
    }
    candBar.innerHTML = html;

    var btns = candBar.querySelectorAll('[data-zone="candidates"]');
    for (var k = 0; k < btns.length; k++) {
      (function (el, idx) {
        el.onmouseenter = function () { focusZone('candidates', idx); };
        el.onclick = function () { selectCandidate(el.getAttribute('data-ch')); };
      })(btns[k], k);
    }
  }

  function renderKeypad() {
    if (!container) return;
    var pad = container.querySelector('#search-keypad');
    if (!pad) return;
    var keys = numMode ? NUMBERS_GRID : LETTERS_GRID;
    var esc = TV.util.escapeHtml;
    var html = '';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var isAct = ['删除', '清空', '123', 'ABC', '空格', '回退', '搜索'].indexOf(k) >= 0;
      html +=
        '<button type="button" class="key-btn' + (isAct ? ' is-action' : '') +
        '" data-focusable="true" data-zone="keypad" data-index="' + i + '" data-key="' + esc(k) + '">' +
          (k === '删除' ? TV.ui.icon('del', 26) : esc(k)) +
        '</button>';
    }
    pad.innerHTML = html;

    var btns = pad.querySelectorAll('[data-zone="keypad"]');
    for (var j = 0; j < btns.length; j++) {
      (function (el, idx) {
        el.onmouseenter = function () { focusZone('keypad', idx); };
        el.onclick = function () { pressKey(el.getAttribute('data-key')); };
      })(btns[j], j);
    }
  }

  function renderRightPanel() {
    if (!container) return;
    var wrap = container.querySelector('#search-right-scroll');
    if (!wrap) return;
    var esc = TV.util.escapeHtml;
    var kw = confirmedQuery.trim();

    if (!kw) {
      var hist = TV.store.getSearchHistory();
      var idxCounter = 0;
      var histHtml = '';
      if (hist.length > 0) {
        histHtml += '<div class="history-chips">';
        for (var i = 0; i < hist.length; i++) {
          histHtml +=
            '<button type="button" class="history-chip-btn" data-focusable="true" data-zone="results" data-index="' + (idxCounter++) + '" data-term="' + esc(hist[i]) + '">' +
              esc(hist[i]) +
            '</button>';
        }
        histHtml +=
          '<button type="button" class="history-chip-btn" style="color:#6B6F78;" data-focusable="true" data-zone="results" data-index="' + (idxCounter++) + '" data-clear-hist="1">' +
            '清空历史' +
          '</button>';
        histHtml += '</div>';
      } else {
        histHtml = '<div style="font-size:22px;color:#6B6F78;">暂无搜索历史</div>';
      }

      var hotHtml = '';
      if (hotTitles.length > 0) {
        hotHtml += '<div class="hot-search-grid">';
        for (var h = 0; h < hotTitles.length; h++) {
          hotHtml +=
            '<button type="button" class="hot-search-btn" data-focusable="true" data-zone="results" data-index="' + (idxCounter++) + '" data-term="' + esc(hotTitles[h]) + '">' +
              '<span class="hot-rank tabular-nums' + (h < 3 ? ' is-top3' : '') + '">' + (h + 1) + '</span>' +
              '<span style="font-size:24px;" class="truncate">' + esc(hotTitles[h]) + '</span>' +
            '</button>';
        }
        hotHtml += '</div>';
      } else {
        hotHtml = '<div style="font-size:22px;color:#6B6F78;">正在加载...</div>';
      }

      wrap.innerHTML =
        '<div style="margin-bottom:44px;">' +
          '<div class="search-section-head"><h2 class="search-section-title">搜索历史</h2></div>' +
          histHtml +
        '</div>' +
        '<div>' +
          '<div class="search-section-head">' +
            '<h2 class="search-section-title">大家都在搜</h2>' +
          '</div>' +
          hotHtml +
        '</div>';

      var quickBtns = wrap.querySelectorAll('[data-zone="results"]');
      for (var q = 0; q < quickBtns.length; q++) {
        (function (el, idx) {
          el.onmouseenter = function () { focusZone('results', idx); };
          el.onclick = function () {
            if (el.getAttribute('data-clear-hist')) {
              TV.store.clearSearchHistory();
              TV.toast.show('已清空搜索历史');
              renderRightPanel();
            } else {
              setQueryAndSearch(el.getAttribute('data-term'));
            }
          };
        })(quickBtns[q], q);
      }
      return;
    }

    // Has query
    var headHtml =
      '<div class="search-section-head">' +
        '<div style="display:flex;align-items:baseline;">' +
          '<h2 class="search-section-title">“' + esc(kw) + '” 的搜索结果</h2>' +
          '<span style="margin-left:16px;font-size:22px;color:#00C060;" class="tabular-nums">' +
            (searching ? '搜索中...' : ('共 ' + searchResults.length + ' 部')) +
          '</span>' +
        '</div>' +
      '</div>';

    if (searching) {
      wrap.innerHTML = headHtml + '<div class="search-results-grid">' + TV.ui.renderSkeletonCardsHtml(8) + '</div>';
      return;
    }

    if (searchError) {
      wrap.innerHTML =
        headHtml +
        '<div class="state-box">' +
          '<p class="state-title">搜索失败</p>' +
          '<button type="button" class="primary-btn" style="margin-top:24px;" data-focusable="true" data-zone="results" data-index="0" data-act="retry">重试</button>' +
        '</div>';
      var rBtn = wrap.querySelector('[data-act="retry"]');
      if (rBtn) rBtn.onclick = triggerSearchNow;
      return;
    }

    if (searchResults.length === 0) {
      wrap.innerHTML =
        headHtml +
        '<div class="state-box">' +
          '<p class="state-title">没有找到 “' + esc(kw) + '”</p>' +
          '<button type="button" class="primary-btn" style="margin-top:24px;" data-focusable="true" data-zone="results" data-index="0" data-act="clear">清空重搜</button>' +
        '</div>';
      var cBtn = wrap.querySelector('[data-act="clear"]');
      if (cBtn) cBtn.onclick = function () { pressKey('清空'); };
      return;
    }

    var cardsHtml = '<div class="search-results-grid">';
    for (var r = 0; r < searchResults.length; r++) {
      var item = searchResults[r];
      var sub = [item.year, item.subCategory].filter(Boolean).join(' · ');
      cardsHtml += TV.ui.renderPosterCardHtml(item, 'results', r, sub);
    }
    cardsHtml += '</div>';
    wrap.innerHTML = headHtml + cardsHtml;
    TV.util.observeImages(wrap);

    var resCards = wrap.querySelectorAll('[data-zone="results"]');
    for (var m = 0; m < resCards.length; m++) {
      (function (el, idx) {
        el.onmouseenter = function () { focusZone('results', idx); };
        el.onclick = function () {
          if (searchResults[idx]) TV.app.openMedia(searchResults[idx]);
        };
      })(resCards[m], m);
    }
  }

  function setQueryAndSearch(term) {
    confirmedQuery = String(term || '').trim();
    pinyinBuffer = '';
    allCandidates = [];
    candPage = 0;
    renderInputAndCandidates();
    var sysInp = container && container.querySelector('#search-sys-input');
    if (sysInp) sysInp.value = confirmedQuery;
    triggerSearchNow();
  }

  function selectCandidate(ch) {
    if (!ch) return;
    confirmedQuery += ch;
    pinyinBuffer = '';
    allCandidates = [];
    candPage = 0;
    renderInputAndCandidates();
    var sysInp = container && container.querySelector('#search-sys-input');
    if (sysInp) sysInp.value = confirmedQuery;
    focusZone('keypad', lastKeypadIndex);
    scheduleSearch();
  }

  function pressKey(k) {
    if (k === '删除' || k === '回退') {
      if (pinyinBuffer.length > 0) {
        pinyinBuffer = pinyinBuffer.slice(0, -1);
        updateCandidates();
      } else if (confirmedQuery.length > 0) {
        confirmedQuery = confirmedQuery.slice(0, -1);
        renderInputAndCandidates();
        scheduleSearch();
      }
      return;
    }
    if (k === '清空') {
      pinyinBuffer = '';
      confirmedQuery = '';
      allCandidates = [];
      candPage = 0;
      renderInputAndCandidates();
      var sysInp = container && container.querySelector('#search-sys-input');
      if (sysInp) sysInp.value = '';
      triggerSearchNow();
      return;
    }
    if (k === '123') {
      numMode = true;
      pinyinBuffer = '';
      allCandidates = [];
      renderInputAndCandidates();
      renderKeypad();
      focusZone('keypad', 0);
      return;
    }
    if (k === 'ABC') {
      numMode = false;
      renderKeypad();
      focusZone('keypad', 0);
      return;
    }
    if (k === '空格') {
      if (allCandidates.length > 0) {
        selectCandidate(allCandidates[candPage * 8] || allCandidates[0]);
      } else if (confirmedQuery) {
        confirmedQuery += ' ';
        renderInputAndCandidates();
      }
      return;
    }
    if (k === '搜索') {
      triggerSearchNow();
      return;
    }

    if (!numMode && /^[A-Z]$/.test(k)) {
      if (pinyinBuffer.length < 10) {
        pinyinBuffer += k.toLowerCase();
        updateCandidates();
      }
    } else {
      confirmedQuery += k;
      renderInputAndCandidates();
      scheduleSearch();
    }
  }

  function updateRightScroll(el) {
    if (!container || !el) return;
    var scroller = container.querySelector('#search-right-scroll');
    if (!scroller) return;
    var top = el.offsetTop;
    var p = el.offsetParent;
    while (p && p !== scroller) {
      top += p.offsetTop;
      p = p.offsetParent;
    }
    var maxScroll = Math.max(0, scroller.scrollHeight - 920);
    var targetY = TV.util.clamp(top - 220, 0, maxScroll);
    scroller.style.transform = 'translateY(' + (-targetY) + 'px)';
  }

  function focusZone(zone, idx) {
    if (!container) return;
    var els = TV.focus.getZoneItems(container, zone);
    if (els.length === 0) return;
    var safe = TV.util.clamp(idx || 0, 0, els.length - 1);
    activeZone = zone;
    activeIndex = safe;
    if (zone === 'keypad') lastKeypadIndex = safe;
    TV.focus.setFocus(els[safe], zone, safe);
    if (zone === 'results') updateRightScroll(els[safe]);
  }

  function loadHotTitles() {
    var cached = TV.rankingsOn() ? TV.rankings.getCachedHotTitles() : [];
    if (cached.length >= 6) {
      hotTitles = cached.slice(0, 12);
      knownTitlesCache = null;
      if (!confirmedQuery.trim()) renderRightPanel();
      return;
    }
    var done = function (titles) {
      if (!mounted) return;
      hotTitles = titles.slice(0, 12);
      knownTitlesCache = null;
      if (!confirmedQuery.trim()) renderRightPanel();
    };
    var fromResource = function () {
      TV.maccms.fetchRecentUpdates(24, 1).then(function (res) {
        done((res.items || []).map(function (m) { return m.title; }));
      }, function () {});
    };
    if (!TV.rankingsOn()) {
      fromResource();
      return;
    }
    Promise.all([
      TV.rankings.fetchList({ cat: 'tv', sort: 'hits_week' }),
      TV.rankings.fetchList({ cat: 'movie', sort: 'hits_week' }),
    ]).then(function () {
      done(TV.rankings.getCachedHotTitles());
    }, fromResource);
  }

  function mount(stageEl, initialQuery) {
    container = stageEl;
    mounted = true;
    numMode = false;
    showSysInput = false;
    pinyinBuffer = '';
    allCandidates = [];
    candPage = 0;
    confirmedQuery = initialQuery ? String(initialQuery).trim() : '';
    knownTitlesCache = null;

    container.innerHTML =
      '<div class="search-layout">' +
        '<div class="search-left">' +
          '<div class="search-input-box">' +
            '<div id="search-input-display" class="search-input-inner"></div>' +
          '</div>' +
          '<div id="search-candidates" class="search-candidates"></div>' +
          '<div id="search-keypad" class="search-keypad"></div>' +
          '<div class="syskey-wrap">' +
            '<button type="button" id="search-syskey-btn" class="syskey-btn" data-focusable="true" data-zone="syskey" data-index="0">' +
              TV.ui.icon('keyboard', 22) + '用系统键盘输入' +
            '</button>' +
            '<input id="search-sys-input" type="text" class="syskey-input hidden" placeholder="输入片名">' +
          '</div>' +
        '</div>' +
        '<div class="search-right">' +
          '<div id="search-right-scroll" class="search-right-scroll"></div>' +
        '</div>' +
      '</div>';

    var sysBtn = container.querySelector('#search-syskey-btn');
    var sysInp = container.querySelector('#search-sys-input');
    sysBtn.onmouseenter = function () { focusZone('syskey', 0); };
    sysBtn.onclick = function () {
      showSysInput = !showSysInput;
      if (showSysInput) {
        sysInp.classList.remove('hidden');
        sysInp.value = confirmedQuery;
        setTimeout(function () { sysInp.focus(); }, 40);
      } else {
        sysInp.classList.add('hidden');
      }
    };
    sysInp.oninput = function () {
      confirmedQuery = sysInp.value;
      pinyinBuffer = '';
      allCandidates = [];
      renderInputAndCandidates();
      scheduleSearch();
    };

    renderInputAndCandidates();
    renderKeypad();
    renderRightPanel();
    focusZone('keypad', 0);

    TV.ime.ensureDictLoaded(function () {
      if (mounted && pinyinBuffer) updateCandidates();
    });
    loadHotTitles();

    if (confirmedQuery) {
      triggerSearchNow();
    }
  }

  function unmount() {
    mounted = false;
    searchToken++;
  }

  function handleKey(action, meta) {
    if (action === 'BACK') {
      if (meta && meta.fromInput) {
        focusZone('syskey', 0);
        return true;
      }
      if (pinyinBuffer.length > 0) {
        pinyinBuffer = pinyinBuffer.slice(0, -1);
        updateCandidates();
        return true;
      }
      if (confirmedQuery.length > 0) {
        confirmedQuery = confirmedQuery.slice(0, -1);
        renderInputAndCandidates();
        scheduleSearch();
        return true;
      }
      TV.app.focusTopNav();
      return true;
    }

    if (activeZone === 'keypad') {
      if (action === 'LEFT') {
        if (activeIndex % 6 === 0) TV.focus.shake();
        else focusZone('keypad', activeIndex - 1);
      } else if (action === 'RIGHT') {
        if (activeIndex % 6 === 5) {
          var resEls = TV.focus.getZoneItems(container, 'results');
          if (resEls.length > 0) focusZone('results', 0);
          else TV.focus.shake();
        } else {
          focusZone('keypad', Math.min(29, activeIndex + 1));
        }
      } else if (action === 'UP') {
        if (activeIndex >= 6) {
          focusZone('keypad', activeIndex - 6);
        } else if (allCandidates.length > 0) {
          focusZone('candidates', 0);
        } else {
          TV.app.focusTopNav();
        }
      } else if (action === 'DOWN') {
        if (activeIndex < 24) focusZone('keypad', activeIndex + 6);
        else focusZone('syskey', 0);
      } else if (action === 'OK') {
        var keys = numMode ? NUMBERS_GRID : LETTERS_GRID;
        pressKey(keys[activeIndex]);
      }
      return true;
    }

    if (activeZone === 'candidates') {
      var candEls = TV.focus.getZoneItems(container, 'candidates');
      if (action === 'LEFT') {
        if (activeIndex > 0) {
          focusZone('candidates', activeIndex - 1);
        } else if (candPage > 0) {
          candPage--;
          renderInputAndCandidates();
          focusZone('candidates', 7);
        } else {
          TV.focus.shake();
        }
      } else if (action === 'RIGHT') {
        if (activeIndex < candEls.length - 1) {
          focusZone('candidates', activeIndex + 1);
        } else if ((candPage + 1) * 8 < allCandidates.length) {
          candPage++;
          renderInputAndCandidates();
          focusZone('candidates', 0);
        } else {
          TV.focus.shake();
        }
      } else if (action === 'UP') {
        TV.app.focusTopNav();
      } else if (action === 'DOWN') {
        focusZone('keypad', lastKeypadIndex);
      } else if (action === 'OK') {
        var el = candEls[activeIndex];
        if (el) selectCandidate(el.getAttribute('data-ch'));
      }
      return true;
    }

    if (activeZone === 'syskey') {
      if (action === 'UP') focusZone('keypad', 24);
      else if (action === 'RIGHT') {
        var rEls = TV.focus.getZoneItems(container, 'results');
        if (rEls.length > 0) focusZone('results', 0);
      } else if (action === 'OK') {
        var btn = container.querySelector('#search-syskey-btn');
        if (btn) btn.click();
      }
      return true;
    }

    if (activeZone === 'results') {
      var items = TV.focus.getZoneItems(container, 'results');
      if (items.length === 0) {
        focusZone('keypad', 5);
        return true;
      }
      var hasQuery = Boolean(confirmedQuery.trim()) && searchResults.length > 0;
      var cols = hasQuery ? 4 : 3;

      if (action === 'LEFT') {
        if (activeIndex === 0 || (hasQuery && activeIndex % 4 === 0)) {
          focusZone('keypad', 5);
        } else {
          focusZone('results', activeIndex - 1);
        }
      } else if (action === 'RIGHT') {
        if (activeIndex < items.length - 1) focusZone('results', activeIndex + 1);
        else TV.focus.shake();
      } else if (action === 'UP') {
        if (activeIndex >= cols) focusZone('results', activeIndex - cols);
        else TV.app.focusTopNav();
      } else if (action === 'DOWN') {
        if (activeIndex + cols < items.length) focusZone('results', activeIndex + cols);
        else if (activeIndex < items.length - 1) focusZone('results', items.length - 1);
      } else if (action === 'OK') {
        var target = items[activeIndex];
        if (target) target.click();
      } else if ((action === 'OK_LONG' || action === 'YELLOW') && hasQuery && searchResults[activeIndex]) {
        TV.dialog.showCardActions(searchResults[activeIndex], function (m) { TV.app.openMedia(m); });
      }
      return true;
    }

    return false;
  }

  TV.pages = TV.pages || {};
  TV.pages.search = {
    mount: mount,
    unmount: unmount,
    handleKey: handleKey,
    enterFromNav: function () { focusZone('keypad', lastKeypadIndex); },
    getSavedFocus: function () { return { zone: activeZone, index: activeIndex }; },
    // Back from detail: query, candidates and results are still on screen
    resume: function (saved) {
      knownTitlesCache = null; // watch history may have changed
      if (saved && saved.zone && saved.zone !== 'nav') focusZone(saved.zone, saved.index || 0);
      else focusZone(activeZone, activeIndex);
    },
  };
})(window);
