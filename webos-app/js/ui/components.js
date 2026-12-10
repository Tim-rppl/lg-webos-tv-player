(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var ICONS = {
    play: '<polygon points="6 3 20 12 6 21 6 3"></polygon>',
    pause: '<rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect>',
    prev: '<polygon points="19 20 9 12 19 4 19 20"></polygon><line x1="5" y1="19" x2="5" y2="5"></line>',
    next: '<polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19"></line>',
    back: '<line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline>',
    chevronRight: '<polyline points="9 18 15 12 9 6"></polyline>',
    bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline>',
    sort: '<path d="M7 15l5 5 5-5"></path><path d="M7 9l5-5 5 5"></path>',
    search: '<circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>',
    del: '<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"></path><line x1="18" y1="9" x2="12" y2="15"></line><line x1="12" y1="9" x2="18" y2="15"></line>',
    trash: '<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path>',
    keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"></path>',
    list: '<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line>',
    signal: '<path d="M2 20h.01"></path><path d="M7 20v-4"></path><path d="M12 20v-8"></path><path d="M17 20V8"></path><path d="M22 4v16"></path>',
    gauge: '<path d="M12 14l4-4"></path><path d="M3.34 19a10 10 0 1 1 17.32 0"></path>',
    aspect: '<polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line>',
    scissors: '<circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><line x1="20" y1="4" x2="8.12" y2="15.88"></line><line x1="14.47" y1="14.48" x2="20" y2="20"></line><line x1="8.12" y1="8.12" x2="12" y2="12"></line>',
    db: '<ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>',
    refresh: '<polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>',
    globe: '<circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line>',
    drive: '<line x1="22" y1="12" x2="2" y2="12"></line><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>',
    activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>',
  };

  function icon(name, size, fill) {
    return TV.util.createSvg(ICONS[name] || '', size || 22, Boolean(fill));
  }

  function renderPosterCardHtml(item, zone, index, subtitleOverride) {
    var esc = TV.util.escapeHtml;
    var title = esc(item.title || '');
    var pic = item.pic ? TV.net.resolveImageUrl(item.pic) : '';
    var scoreHtml = (item.score !== undefined && item.score !== null && Number(item.score) > 0)
      ? '<div class="poster-score tabular-nums">' + Number(item.score).toFixed(1) + '</div>'
      : '';
    var remarksHtml = item.remarks
      ? '<div class="poster-remarks">' + esc(item.remarks) + '</div>'
      : '';
    var subHtml = subtitleOverride
      ? '<div class="poster-subtitle">' + esc(subtitleOverride) + '</div>'
      : '';
    var imgHtml = pic
      ? '<img class="poster-img" data-src="' + esc(pic) + '" alt="' + title + '" referrerpolicy="no-referrer" decoding="async" style="opacity:0;transition:opacity 180ms ease;">'
      : '';

    return (
      '<div class="poster-card" role="button" tabindex="-1" data-focusable="true" data-zone="' + esc(zone) + '" data-index="' + index + '">' +
        '<div class="poster-card-frame">' +
          '<div class="poster-placeholder">' + title + '</div>' +
          imgHtml +
          scoreHtml +
          remarksHtml +
        '</div>' +
        '<div class="poster-meta">' +
          '<div class="poster-title"><span class="poster-title-text">' + title + '</span></div>' +
          subHtml +
        '</div>' +
      '</div>'
    );
  }

  function renderContinueCardHtml(record, zone, index) {
    var esc = TV.util.escapeHtml;
    var title = esc(record.title || '');
    var pic = record.pic ? TV.net.resolveImageUrl(record.pic) : '';
    var dur = Math.max(1, Number(record.durationSec) || 1);
    var pos = Math.max(0, Number(record.positionSec) || 0);
    var pct = Math.min(100, Math.max(3, Math.round((pos / dur) * 100)));
    var imgHtml = pic
      ? '<img class="poster-img" data-src="' + esc(pic) + '" alt="' + title + '" referrerpolicy="no-referrer" decoding="async" style="opacity:0;transition:opacity 180ms ease;">'
      : '';

    return (
      '<div class="continue-card" role="button" tabindex="-1" data-focusable="true" data-zone="' + esc(zone) + '" data-index="' + index + '">' +
        '<div class="continue-card-frame">' +
          '<div class="poster-placeholder">' + title + '</div>' +
          imgHtml +
          '<div class="continue-badges">' +
            '<span class="continue-ep-badge">' + esc(record.episodeLabel || ('第' + (record.episodeIndex || 1) + '集')) + ' · 看到 ' + TV.util.formatTime(pos) + '</span>' +
            '<span class="continue-pct-badge tabular-nums">' + pct + '%</span>' +
          '</div>' +
          '<div class="continue-progress-track">' +
            '<div class="continue-progress-fill" style="width:' + pct + '%"></div>' +
          '</div>' +
        '</div>' +
        '<div class="continue-title">' + title + '</div>' +
      '</div>'
    );
  }

  function renderViewMoreCardHtml(label, zone, index) {
    var esc = TV.util.escapeHtml;
    return (
      '<div class="viewmore-card" role="button" tabindex="-1" data-focusable="true" data-zone="' + esc(zone) + '" data-index="' + index + '">' +
        '<div class="viewmore-card-frame">' +
          '<div class="viewmore-icon">' + icon('chevronRight', 34) + '</div>' +
          '<div class="viewmore-label">查看更多</div>' +
          '<div class="viewmore-sub">' + esc(label) + '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderSkeletonCardsHtml(count) {
    var html = '';
    for (var i = 0; i < count; i++) {
      html +=
        '<div class="skeleton-card">' +
          '<div class="skeleton-poster"></div>' +
          '<div class="skeleton-line"></div>' +
        '</div>';
    }
    return html;
  }

  /**
   * Windowed grid: only rows near the focused row exist in the DOM; the rest
   * are represented by top/bottom padding. Rows are added/removed at the edges
   * incrementally, so moving focus or appending a page never rebuilds the
   * whole grid.
   *
   * opts: host (element), cols, rowGap (px, must match the CSS row gap),
   *       gridClass, renderItem(index) -> html, footerHtml, rowsBefore, rowsAfter
   */
  function VirtualGrid(opts) {
    this.host = opts.host;
    this.cols = opts.cols;
    this.rowGap = opts.rowGap || 0;
    this.gridClass = opts.gridClass || '';
    this.renderItem = opts.renderItem;
    this.footerHtml = opts.footerHtml || '';
    this.before = opts.rowsBefore !== undefined ? opts.rowsBefore : 3;
    this.after = opts.rowsAfter !== undefined ? opts.rowsAfter : 4;
    this.count = 0;
    this.start = 0;
    this.end = 0;
    this.stride = 0;
    this.focusRow = 0;
    this.gridEl = null;
  }

  VirtualGrid.prototype.totalRows = function () {
    return Math.ceil(this.count / this.cols);
  };

  VirtualGrid.prototype.rowsHtml = function (fromRow, toRow) {
    var html = '';
    var last = Math.min(this.count, toRow * this.cols);
    for (var i = fromRow * this.cols; i < last; i++) html += this.renderItem(i);
    return html;
  };

  VirtualGrid.prototype.reset = function (count, focusIndex) {
    this.count = count;
    this.focusRow = Math.floor((focusIndex || 0) / this.cols);
    this.host.innerHTML = '<div class="' + this.gridClass + '"></div>' + this.footerHtml;
    this.gridEl = this.host.firstChild;
    this.start = 0;
    this.end = 0;
    this.sync(true);
  };

  VirtualGrid.prototype.setCount = function (count) {
    this.count = count;
    this.sync(true);
  };

  VirtualGrid.prototype.ensureVisible = function (index) {
    var row = Math.floor(index / this.cols);
    this.focusRow = row;
    // Only touch the DOM when the focus gets close to a window edge
    if (row - this.start < 1 && this.start > 0) return this.sync(false);
    if (this.end - row < 3 && this.end < this.totalRows()) return this.sync(false);
    if (row < this.start || row >= this.end) return this.sync(false);
  };

  VirtualGrid.prototype.sync = function (force) {
    if (!this.gridEl) return;
    var total = this.totalRows();
    var wantStart = Math.max(0, this.focusRow - this.before);
    var wantEnd = Math.min(total, this.focusRow + this.after + 1);
    if (!force && wantStart === this.start && wantEnd === this.end) return;
    var grid = this.gridEl;
    var cols = this.cols;

    if (this.end <= this.start || wantStart >= this.end || wantEnd <= this.start) {
      grid.innerHTML = this.rowsHtml(wantStart, wantEnd);
    } else {
      // Trim / extend the front
      if (wantStart > this.start) {
        for (var r = (wantStart - this.start) * cols; r > 0 && grid.firstChild; r--) grid.removeChild(grid.firstChild);
      } else if (wantStart < this.start) {
        grid.insertAdjacentHTML('afterbegin', this.rowsHtml(wantStart, this.start));
      }
      // Trim / extend the back (the old last row may have been partial)
      var keepEnd = Math.min(this.end, wantEnd);
      var keepCount = Math.min(this.count, keepEnd * cols) - wantStart * cols;
      while (grid.children.length > keepCount && grid.lastChild) grid.removeChild(grid.lastChild);
      var haveTo = wantStart * cols + grid.children.length;
      var needTo = Math.min(this.count, wantEnd * cols);
      if (needTo > haveTo) {
        var html = '';
        for (var i = haveTo; i < needTo; i++) html += this.renderItem(i);
        grid.insertAdjacentHTML('beforeend', html);
      }
    }
    this.start = wantStart;
    this.end = wantEnd;

    if (!this.stride && grid.firstChild) {
      // One-time measurement per grid
      this.stride = grid.firstChild.offsetHeight + this.rowGap;
    }
    grid.style.paddingTop = (this.start * this.stride) + 'px';
    grid.style.paddingBottom = (Math.max(0, total - this.end) * this.stride) + 'px';
    TV.util.observeImages(grid);
  };

  VirtualGrid.prototype.getEl = function (index) {
    if (!this.gridEl) return null;
    var local = index - this.start * this.cols;
    var el = this.gridEl.children[local];
    return el && Number(el.getAttribute('data-index')) === index ? el : null;
  };

  VirtualGrid.prototype.rowTop = function (index) {
    return Math.floor(index / this.cols) * this.stride;
  };

  VirtualGrid.prototype.totalHeight = function () {
    return Math.max(0, this.totalRows() * this.stride - this.rowGap);
  };

  /** Offset of an element from an ancestor (one-off measurement). */
  function offsetWithin(el, ancestor) {
    var top = 0;
    var node = el;
    while (node && node !== ancestor) {
      top += node.offsetTop;
      node = node.offsetParent;
    }
    return top;
  }

  /** Event delegation for mouse/pointer compatibility on a container. */
  function delegate(host, zone, onHover, onClick) {
    function find(target) {
      var el = target && target.closest ? target.closest('[data-zone="' + zone + '"]') : null;
      return el && host.contains(el) ? el : null;
    }
    host.onmouseover = function (e) {
      var el = find(e.target);
      if (el && onHover) onHover(Number(el.getAttribute('data-index')), el);
    };
    host.onclick = function (e) {
      var el = find(e.target);
      if (el && onClick) onClick(Number(el.getAttribute('data-index')), el);
    };
  }

  TV.ui = {
    VirtualGrid: VirtualGrid,
    offsetWithin: offsetWithin,
    delegate: delegate,
    icon: icon,
    renderPosterCardHtml: renderPosterCardHtml,
    renderContinueCardHtml: renderContinueCardHtml,
    renderViewMoreCardHtml: renderViewMoreCardHtml,
    renderSkeletonCardsHtml: renderSkeletonCardsHtml,
  };
})(window);
