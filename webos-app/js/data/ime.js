(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var dictLoaded = false;
  var dictLoading = false;
  var charToSyllables = null;

  function buildReverseIndex(dict) {
    var map = {};
    var syllables = Object.keys(dict);
    for (var i = 0; i < syllables.length; i++) {
      var py = syllables[i];
      var chars = dict[py];
      for (var j = 0; j < chars.length; j++) {
        var ch = chars.charAt(j);
        if (!map[ch]) map[ch] = [];
        map[ch].push(py);
      }
    }
    return map;
  }

  function getDict() {
    if (TV.pinyinDict) {
      dictLoaded = true;
      return TV.pinyinDict;
    }
    return null;
  }

  function ensureDictLoaded(callback) {
    if (TV.pinyinDict) {
      dictLoaded = true;
      if (callback) callback(TV.pinyinDict);
      return;
    }
    if (dictLoading || typeof document === 'undefined') return;
    dictLoading = true;
    var s = document.createElement('script');
    s.src = 'js/data/pinyin-dict.js';
    s.async = true;
    s.onload = function () {
      dictLoaded = true;
      dictLoading = false;
      charToSyllables = null;
      if (callback) callback(TV.pinyinDict || {});
    };
    s.onerror = function () {
      dictLoading = false;
      if (callback) callback({});
    };
    document.body.appendChild(s);
  }

  function charMatchesPinyin(ch, pyPrefix, revMap) {
    var list = revMap[ch];
    if (!list) return false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].indexOf(pyPrefix) === 0) return true;
    }
    return false;
  }

  /**
   * Lookup Hanzi candidates for a pinyin prefix, with phrase-context boosting
   * from known titles (search history, watch history, cached ranking hot titles).
   */
  function lookupCandidates(pinyinBuffer, confirmedQuery, knownTitles, customDict) {
    var dict = customDict || getDict();
    if (!dict) return [];

    var py = String(pinyinBuffer || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!py) return [];

    var results = [];
    var seen = {};

    function pushChar(ch) {
      if (ch && !seen[ch]) {
        seen[ch] = true;
        results.push(ch);
      }
    }

    // 1. Phrase continuation priority when previous Hanzi exists
    if (confirmedQuery && confirmedQuery.length > 0 && Array.isArray(knownTitles) && knownTitles.length > 0) {
      if (!charToSyllables || customDict) {
        charToSyllables = buildReverseIndex(dict);
      }
      var lastChar = confirmedQuery.charAt(confirmedQuery.length - 1);
      for (var t = 0; t < knownTitles.length; t++) {
        var title = String(knownTitles[t] || '');
        var pos = title.indexOf(lastChar);
        while (pos >= 0 && pos + 1 < title.length) {
          var nextCh = title.charAt(pos + 1);
          if (charMatchesPinyin(nextCh, py, charToSyllables)) {
            pushChar(nextCh);
          }
          pos = title.indexOf(lastChar, pos + 1);
        }
      }
    }

    // 2. Exact syllable match first
    if (dict[py]) {
      var exact = dict[py];
      for (var i = 0; i < exact.length; i++) {
        pushChar(exact.charAt(i));
      }
    }

    // 3. Prefix matches (e.g. "qi" -> qian, qiang, qiao, qie, qin, qing, qiong, qiu)
    var keys = Object.keys(dict);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      if (key !== py && key.indexOf(py) === 0) {
        var chars = dict[key];
        for (var c = 0; c < chars.length && results.length < 80; c++) {
          pushChar(chars.charAt(c));
        }
      }
    }

    return results.slice(0, 80);
  }

  TV.ime = {
    ensureDictLoaded: ensureDictLoaded,
    lookupCandidates: lookupCandidates,
    isLoaded: function () { return dictLoaded || Boolean(TV.pinyinDict); },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      lookupCandidates: lookupCandidates,
    };
  }
})(typeof window !== 'undefined' ? window : global);
