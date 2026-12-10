(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var currentEl = null;
  var currentZone = '';
  var currentIndex = 0;
  var zoneMemory = {};

  function estimateTextWidth(text, fontPx) {
    var w = 0;
    for (var i = 0; i < text.length; i++) {
      w += text.charCodeAt(i) > 0xff ? fontPx : fontPx * 0.56;
    }
    return w;
  }

  function updateCardMarquee(el, focused) {
    if (!el || !el.classList || !el.classList.contains('poster-card')) return;
    var span = el.querySelector('.poster-title-text');
    if (!span) return;
    if (focused) {
      // Estimate text width (24px font) instead of reading scrollWidth, which
      // would force a synchronous layout on every focus move.
      if (estimateTextWidth(span.textContent || '', 24) > 220) {
        span.classList.add('tv-title-marquee');
      }
    } else {
      span.classList.remove('tv-title-marquee');
    }
  }

  function clearFocus() {
    if (currentEl) {
      currentEl.classList.remove('is-focused');
      updateCardMarquee(currentEl, false);
      currentEl = null;
    }
  }

  function setFocus(el, zone, index) {
    if (currentEl && currentEl !== el) {
      currentEl.classList.remove('is-focused');
      updateCardMarquee(currentEl, false);
    }
    currentEl = el || null;
    if (zone !== undefined) currentZone = zone;
    if (index !== undefined) currentIndex = index;
    if (zone && index !== undefined) {
      zoneMemory[zone] = index;
    }
    if (currentEl) {
      currentEl.classList.add('is-focused');
      updateCardMarquee(currentEl, true);
    }
  }

  function shake(el) {
    var target = el || currentEl;
    if (!target || !target.classList) return;
    target.classList.remove('tv-edge-shake');
    // Force reflow to restart animation
    void target.offsetWidth;
    target.classList.add('tv-edge-shake');
  }

  function getZoneMemory(zone, fallback) {
    if (zoneMemory[zone] !== undefined) return zoneMemory[zone];
    return fallback || 0;
  }

  function setZoneMemory(zone, index) {
    zoneMemory[zone] = index;
  }

  function getState() {
    return {
      el: currentEl,
      zone: currentZone,
      index: currentIndex,
    };
  }

  function getZoneItems(container, zone) {
    if (!container) return [];
    return Array.prototype.slice.call(
      container.querySelectorAll('[data-focusable="true"][data-zone="' + zone + '"]')
    );
  }

  TV.focus = {
    setFocus: setFocus,
    clearFocus: clearFocus,
    shake: shake,
    getZoneMemory: getZoneMemory,
    setZoneMemory: setZoneMemory,
    getState: getState,
    getZoneItems: getZoneItems,
  };
})(window);
